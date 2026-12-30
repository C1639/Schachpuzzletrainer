"""Mastery-Matrix, automatische Auffaelligkeiten, Fehlerdetail, Ledger-Statistik.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import math
from collections import defaultdict

from .catalog import META_TOKENS, PHASE_THEMES, THEME_CATALOG
from .core import get_conn
from .rating import get_ratings, tier_for
from .ranks import _performance, _since, _theme_aggregate


MASTERY_ACC = 0.80     # ab dieser Quote gilt ein Motiv als "sitzt"
MASTERY_BAND = 200     # Breite fuer die tempo-faire Normierung


def get_mastery(min_n: int = 5, days: int | None = None) -> dict:
    """4-Felder-Sicht je Motiv: schnell/langsam (relativ zu DEINEM Tempo bei gleicher
    Schwierigkeit) x richtig/falsch (Quote >= 80%).
    - schnell + richtig  -> automatisiert (koennte seltener trainiert werden)
    - langsam + richtig  -> verstanden, aber noch nicht automatisch (weiter ueben)
    - schnell + falsch   -> impulsiv (zu schnell, Fehler)
    - langsam + falsch   -> echte Luecke (Fokus)
    """
    labels = dict(THEME_CATALOG)
    since = _since(days)
    with get_conn() as conn:
        if since:
            rows = conn.execute(
                "SELECT themes, correct, rating, ms FROM attempts WHERE ms > 0 AND ts >= ?", (since,)).fetchall()
        else:
            rows = conn.execute(
                "SELECT themes, correct, rating, ms FROM attempts WHERE ms > 0").fetchall()
    if not rows:
        return {"motifs": [], "minN": min_n, "accThreshold": MASTERY_ACC,
                "counts": {"automated": 0, "understood": 0, "impulsive": 0, "gap": 0}}

    # Tempo-Normierung: dein Median-ms je Schwierigkeitsband (fair ueber Motive hinweg)
    band_ms: dict[int, list] = defaultdict(list)
    for r in rows:
        band_ms[(r["rating"] // MASTERY_BAND) * MASTERY_BAND].append(r["ms"])
    band_med = {b: sorted(v)[len(v) // 2] for b, v in band_ms.items()}
    all_ms = sorted(r["ms"] for r in rows)
    global_med = all_ms[len(all_ms) // 2] or 1

    agg: dict[str, dict] = defaultdict(lambda: {"n": 0, "ok": 0, "rel": []})
    for r in rows:
        ref = band_med.get((r["rating"] // MASTERY_BAND) * MASTERY_BAND, global_med) or global_med
        rel = r["ms"] / ref                       # <1 = schneller als deine Norm hier
        for t in set((r["themes"] or "").split()):
            if t in PHASE_THEMES or t in META_TOKENS or t not in labels:
                continue
            a = agg[t]
            a["n"] += 1
            a["ok"] += r["correct"]
            a["rel"].append(rel)

    QUAD = {"gap": 0, "impulsive": 1, "understood": 2, "automated": 3}
    out = []
    for t, a in agg.items():
        if a["n"] < min_n:
            continue
        acc = a["ok"] / a["n"]
        rels = sorted(a["rel"])
        medrel = rels[len(rels) // 2]
        fast = medrel < 1.0
        strong = acc >= MASTERY_ACC
        quad = ("automated" if fast and strong else "understood" if strong
                else "impulsive" if fast else "gap")
        out.append({"token": t, "label": labels.get(t, t), "n": a["n"],
                    "accuracy": round(acc, 3), "speed": round(medrel, 2),
                    "fast": fast, "strong": strong, "quadrant": quad})

    out.sort(key=lambda x: (QUAD[x["quadrant"]], -x["n"]))   # Luecken zuerst
    counts = {q: sum(1 for m in out if m["quadrant"] == q) for q in QUAD}
    return {"motifs": out, "minN": min_n, "accThreshold": MASTERY_ACC, "counts": counts}


LEN_TOKENS = [("oneMove", "1 Zug"), ("short", "kurz"), ("long", "lang"),
              ("veryLong", "sehr lang")]
PHASE_LABEL = {"opening": "Eroeffnung", "middlegame": "Mittelspiel", "endgame": "Endspiel",
               "rookEndgame": "Endspiel", "pawnEndgame": "Endspiel"}


def _speed_class(rel):
    if rel is None:
        return None
    if rel < 0.6:
        return "sehr schnell"
    if rel < 1.4:
        return "normal"
    return "langsam"


# ---- Auffaelligkeiten: automatische Klartext-Meldungen ueber Muster ----------
FIND_MIN_N = 8          # Mindest-Fallzahl je Bucket, bevor eine Aussage gemacht wird
FIND_BAND = 200
FIND_ACC_DROP = 0.12    # >= 12 Prozentpunkte Einbruch gilt als auffaellig
FIND_ACC_BAD = 0.65     # absolute Schwelle fuer "Problem mit Motiv"
FIND_TIME_RISE = 0.30   # >= 30 % Zeitanstieg gilt als auffaellig
FIND_MOTIF_MIN_N = 30  # Motiv-Meldung erst ab so vielen Versuchen
FIND_MOTIF_GAP = 0.08  # mindestens so weit unter dem Normalwert
FIND_MOTIF_Z = 2.0     # und so viele Standardfehler


def _fmedian(vals):
    v = sorted(vals)
    return v[len(v) // 2] if v else None


def get_findings(days: int | None = None) -> dict:
    """Durchsucht die Versuche selbststaendig nach Mustern und liefert sie als
    lesbare Meldungen (statt Achsen-Explorer). Jede Meldung hat eine Schwere
    (Ranking) und die Stuetzzahlen. Nur mit genug Fallzahl (FIND_MIN_N)."""
    since = _since(days) if days else None
    with get_conn() as conn:
        sql = "SELECT themes, correct, rating, ms FROM attempts"
        params: list = []
        if since:
            sql += " WHERE ts >= ?"
            params.append(since)
        rows = conn.execute(sql, params).fetchall()

    n = len(rows)
    if n < FIND_MIN_N:
        return {"findings": [], "n": n}
    overall = sum(r["correct"] for r in rows) / n
    motifs = [(t, l) for t, l in THEME_CATALOG if t not in PHASE_THEMES and t not in META_TOKENS]
    findings = []

    # G1: Schwierigkeits-Schwelle, ab der die Gesamt-Quote einbricht
    # Schwelle der Gesamtquote. Gewaehlt wird der deutlichste Unterschied zwischen "darunter"
    # und "ab hier" (Abstand in Standardfehlern) - die alte Formel bevorzugte die niedrigste
    # Schwelle, weil dort die meisten Versuche liegen ("Ab 600 ..." = Gesamtquote).
    bands = sorted({(r["rating"] // FIND_BAND) * FIND_BAND for r in rows})
    best = None
    for t in bands:
        below = [r for r in rows if r["rating"] < t]
        above = [r for r in rows if r["rating"] >= t]
        if len(below) < FIND_MIN_N or len(above) < FIND_MIN_N:
            continue
        ab = sum(r["correct"] for r in below) / len(below)
        aa = sum(r["correct"] for r in above) / len(above)
        if ab - aa >= FIND_ACC_DROP:
            se = math.sqrt(max(1e-9, overall * (1 - overall)) * (1 / len(below) + 1 / len(above)))
            sev = (ab - aa) / se
            if not best or sev > best[0]:
                best = (sev, t, aa, len(above), ab)
    if best:
        sev, t, aa, na, ab = best
        findings.append({"kind": "acc_threshold", "severity": round(sev, 3),
                         "message": f"Ab {t} fällt deine Lösungsquote auf {round(aa * 100)} % "
                                    f"(darunter {round(ab * 100)} %).",
                         "detail": {"threshold": t, "accuracy": round(aa, 3), "n": na,
                                    "below": round(ab, 3)}})

    # Motive unter dem eigenen Normalwert: verglichen wird mit der Quote ALLER Versuche im
    # selben Ratingband. Die Rohquote allein haengt davon ab, wie schwer die Puzzles waren
    # (Roentgenangriff: viele Versuche ab 2100 -> wirkte viel schwaecher als er ist).
    band_all: dict = defaultdict(lambda: [0, 0])
    for r in rows:
        c = band_all[(r["rating"] // FIND_BAND) * FIND_BAND]
        c[0] += 1
        c[1] += r["correct"]
    base = {b: c[1] / c[0] for b, c in band_all.items()}
    weak = []
    for tok, label in motifs:
        mrows = [r for r in rows if tok in (r["themes"] or "").split()]
        if len(mrows) < FIND_MOTIF_MIN_N:
            continue
        exp = [base[(r["rating"] // FIND_BAND) * FIND_BAND] for r in mrows]
        acc = sum(r["correct"] for r in mrows) / len(mrows)
        normal = sum(exp) / len(exp)
        se = math.sqrt(sum(e * (1 - e) for e in exp)) / len(exp)
        z = (acc - normal) / se if se else 0.0
        if normal - acc >= FIND_MOTIF_GAP and z <= -FIND_MOTIF_Z:
            weak.append((-z, tok, label, acc, normal, len(mrows)))
    for sev, tok, label, acc, normal, na in sorted(weak, key=lambda x: -x[0])[:2]:
        findings.append({"kind": "motif_weak", "severity": round(sev, 3),
                         "message": f"{label}: {round(acc * 100)} % gelöst, bei gleicher Schwierigkeit "
                                    f"sonst {round(normal * 100)} % ({na} Versuche).",
                         "detail": {"motif": tok, "threshold": 0, "accuracy": round(acc, 3),
                                    "normal": round(normal, 3), "n": na}})

    trise = []
    for tok, label in motifs:
        mrows = [r for r in rows if r["ms"] and tok in (r["themes"] or "").split()]
        if len(mrows) < FIND_MIN_N:
            continue
        bt: dict = defaultdict(list)
        for r in mrows:
            bt[(r["rating"] // FIND_BAND) * FIND_BAND].append(r["ms"])
        bands = sorted(b for b, v in bt.items() if len(v) >= max(3, FIND_MIN_N // 2))
        if len(bands) < 2:
            continue
        base = _fmedian([m for b in bands[:-1] for m in bt[b]])
        for b in bands[1:]:
            med = _fmedian(bt[b])
            if base and med >= base * (1 + FIND_TIME_RISE):
                rise = med / base - 1
                trise.append((rise * math.sqrt(len(bt[b])), tok, label, b, rise, med, len(bt[b])))
                break
    for sev, tok, label, b, rise, med, na in sorted(trise, key=lambda x: -x[0])[:2]:
        findings.append({"kind": "time_rise", "severity": round(sev, 3),
                         "message": f"Deine Zeit für {label} steigt ab {b} um {round(rise * 100)} % auf {round(med / 1000)} s.",
                         "detail": {"motif": tok, "threshold": b, "rise": round(rise, 2),
                                    "medianSec": round(med / 1000, 1), "n": na}})

    # G4: impulsiv - deutlich schneller als deine Norm -> mehr Fehler
    ms_rows = [r for r in rows if r["ms"]]
    if len(ms_rows) >= FIND_MIN_N:
        bt = defaultdict(list)
        for r in ms_rows:
            bt[(r["rating"] // FIND_BAND) * FIND_BAND].append(r["ms"])
        band_med = {b: _fmedian(v) for b, v in bt.items()}
        fast = [r for r in ms_rows
                if band_med.get((r["rating"] // FIND_BAND) * FIND_BAND)
                and r["ms"] < 0.6 * band_med[(r["rating"] // FIND_BAND) * FIND_BAND]]
        if len(fast) >= FIND_MIN_N:
            fa = sum(r["correct"] for r in fast) / len(fast)
            if overall - fa >= FIND_ACC_DROP:
                findings.append({"kind": "impulsive", "severity": round((overall - fa) * math.sqrt(len(fast)), 3),
                                 "message": f"Wenn du deutlich schneller als sonst spielst, fällt deine Quote auf {round(fa * 100)} %.",
                                 "detail": {"accuracy": round(fa, 3), "n": len(fast)}})

    # G5: eine Staerke (positiv, damit es nicht nur Negatives ist)
    strong = []
    for tok, label in motifs:
        mrows = [r for r in rows if tok in (r["themes"] or "").split()]
        if len(mrows) >= FIND_MIN_N:
            strong.append((sum(r["correct"] for r in mrows) / len(mrows), label, len(mrows)))
    if strong:
        acc, label, na = max(strong, key=lambda x: x[0])
        if acc >= 0.85:
            findings.append({"kind": "strength", "severity": 0.1,
                             "message": f"Stark: {label} sitzt sicher ({round(acc * 100)} %).",
                             "detail": {"accuracy": round(acc, 3), "n": na}})

    findings.sort(key=lambda f: -f["severity"])
    return {"findings": findings[:6], "n": n, "overall": round(overall, 3)}


def get_error_detail(motif: str | None = None, days: int | None = None,
                     limit: int = 1000) -> dict:
    """Faceted Versuche fuer die Detailansicht: pro Versuch Laenge, Tempo (relativ zu
    deiner Norm je Schwierigkeit), Schwierigkeit, Phase, Fehlerort, Seite. Damit baut
    das Frontend Verteilungen (Zone A), Kreuz-Heatmap (Zone B) und Fehlerliste (Zone C)."""
    labels = dict(THEME_CATALOG)
    lenmap = dict(LEN_TOKENS)
    since = _since(days) if days else None
    with get_conn() as conn:
        grows = conn.execute("SELECT rating, ms FROM attempts WHERE ms > 0").fetchall()
        band_ms: dict[int, list] = defaultdict(list)
        for r in grows:
            band_ms[(r["rating"] // 200) * 200].append(r["ms"])
        band_med = {b: sorted(v)[len(v) // 2] for b, v in band_ms.items()}
        allms = sorted(r["ms"] for r in grows)
        gmed = allms[len(allms) // 2] if allms else 1

        sql = ("SELECT id, puzzle_id, ts, themes, correct, rating, ms, failed_ply, side, "
               "wrong_moves, COALESCE(collection,'lichess') AS collection FROM attempts WHERE 1=1")
        params: list = []
        if motif:
            sql += " AND (' ' || themes || ' ') LIKE ?"
            params.append(f"% {motif} %")
        if since:
            sql += " AND ts >= ?"
            params.append(since)
        sql += " ORDER BY id DESC LIMIT ?"
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()

    records = []
    for r in rows:
        toks = (r["themes"] or "").split()
        tset = set(toks)
        prim = next((t for t in toks if t in labels and t not in PHASE_THEMES
                     and t not in META_TOKENS), None)
        lentok = next((t for t, _ in LEN_TOKENS if t in tset), None)
        phase = next((PHASE_LABEL[t] for t in toks if t in PHASE_LABEL), None)
        band = (r["rating"] // 200) * 200
        ms = r["ms"] or 0
        rel = (ms / (band_med.get(band, gmed) or gmed)) if ms else None
        fp = r["failed_ply"]
        ply_class = None
        if not r["correct"] and fp is not None and fp >= 0:
            ply_class = "frueh" if fp <= 1 else "mittel" if fp <= 3 else "tief"
        records.append({
            "id": r["id"], "puzzleId": r["puzzle_id"], "ts": r["ts"],
            "collection": r["collection"],
            "motif": labels.get(prim, prim) if prim else "-",
            "rating": r["rating"], "band": f"{band}-{band + 199}",
            "sec": round(ms / 1000, 1) if ms else None,
            "speed": _speed_class(rel),
            "len": lenmap.get(lentok) if lentok else None,
            "phase": phase,
            "ply": fp if (fp is not None and fp >= 0) else None,
            "plyClass": ply_class,
            "side": r["side"] or "",
            "correct": bool(r["correct"]),
            "played": (r["wrong_moves"] or "").split(" ")[0] if r["wrong_moves"] else "",
        })

    n = len(records)
    fails = sum(1 for x in records if not x["correct"])
    times = sorted(x["sec"] for x in records if x["sec"])
    summary = {"n": n, "fails": fails,
               "accuracy": round((n - fails) / n, 3) if n else 0.0,
               "medianSec": times[len(times) // 2] if times else None}
    return {"motif": motif, "motifLabel": labels.get(motif, motif) if motif else None,
            "days": days, "records": records, "summary": summary}


def get_stats(days: int = 30, min_attempts: int = 3) -> dict:
    agg = _theme_aggregate(days)
    ratings = get_ratings()
    since = _since(days)
    with get_conn() as conn:
        rows = (conn.execute("SELECT correct FROM attempts WHERE ts >= ?", (since,)).fetchall()
                if since else conn.execute("SELECT correct FROM attempts").fetchall())
    total = len(rows)
    total_correct = sum(r["correct"] for r in rows)
    themes = []
    for t, a in agg.items():
        if a["n"] < min_attempts:
            continue
        r = ratings.get(t)
        themes.append({"theme": t, "n": a["n"], "correct": a["correct"],
                       "accuracy": round(a["correct"] / a["n"], 3),
                       "performance": _performance(a),
                       "elo": r["rating"] if r else None,
                       "rd": r["rd"] if r else None,
                       "tier": tier_for(r["rating"]) if r else None})
    themes.sort(key=lambda x: (x["accuracy"], -x["n"]))
    return {"days": days,
            "overall": {"n": total, "correct": total_correct,
                        "accuracy": round(total_correct / total, 3) if total else 0.0},
            "themes": themes}


# ---- Partien gegen Puzzles (F2) ---------------------------------------------
def get_game_motifs() -> dict:
    """Je Motiv: wie oft hattest du die Taktik in DEINEN Partien - gefunden oder
    verpasst - neben deiner Puzzle-Elo fuer dasselbe Motiv. Zeigt, wo Puzzle-
    Koennen nicht in der Partie ankommt. Quelle: Sammlungen aus generate_puzzles
    im Review-Modus (Marker mine/found/missed), Motive per motif_tagger."""
    labels = dict(THEME_CATALOG)
    with get_conn() as conn:
        # ueber den Themen-Index statt Textvergleich in allen Puzzles
        rows = conn.execute(
            "SELECT p.themes FROM puzzle_themes t JOIN puzzles p ON p.id = t.puzzle_id "
            "WHERE t.theme = 'fromGames'"
        ).fetchall()
    ratings = get_ratings("theme")
    agg: dict = defaultdict(lambda: {"found": 0, "missed": 0})
    totals = {"mine": 0, "found": 0, "missed": 0, "opponent": 0, "untagged": 0}
    for r in rows:
        toks = set((r["themes"] or "").split())
        if "opponent" in toks:
            totals["opponent"] += 1
            continue
        if "mine" not in toks:
            continue
        totals["mine"] += 1
        key = "found" if "found" in toks else "missed" if "missed" in toks else None
        if key:
            totals[key] += 1
        motifs = [t for t in toks if t in labels and t not in PHASE_THEMES]
        if not motifs:
            totals["untagged"] += 1
        for t in motifs:
            if key:
                agg[t][key] += 1
    out = []
    for t, a in agg.items():
        n = a["found"] + a["missed"]
        r = ratings.get(t)
        out.append({"token": t, "label": labels.get(t, t), "found": a["found"],
                    "missed": a["missed"], "n": n,
                    "gameHitRate": round(a["found"] / n, 3) if n else None,
                    "puzzleElo": round(r["rating"]) if r else None,
                    "puzzleN": r["n"] if r else 0})
    out.sort(key=lambda x: (-x["missed"], x["token"]))
    return {"motifs": out, "totals": totals,
            "hint": None if totals["mine"] else
            "Noch keine Partie-Puzzles im Review-Modus (Generator: Modus 'Review')."}
