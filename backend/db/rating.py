"""Glicko-Bewertung je Motiv/Phase/Tag, Auswertungs-Integritaet (Versuchstypen,
Gewichte, attempt_rating_events), Versuch speichern, Neuberechnung.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import math
from datetime import datetime, timezone

from .catalog import META_TOKENS, PHASE_THEMES, THEME_CATALOG, THEME_LABELS
from .core import get_conn


# ---- Bewertung pro Motiv/Tag: Glicko -------------------------------------
# Jede Kategorie hat rating + RD (Unsicherheit). Das Puzzle ist der "Gegner".
START_RATING, START_RD = 1200.0, 250.0
MIN_RD, MAX_RD = 40.0, 250.0
MAX_STEP = 110.0        # groesste Elo-Aenderung pro Versuch
STEP_CAP_MARGIN = 350.0 # gegen ein Puzzle mit R kommt man nicht ueber R + Marge
PUZZLE_RD = 80.0          # angenommene Unsicherheit eines Puzzle-Ratings
Q = math.log(10) / 400.0

# Stufen: Schwelle, Name, Farbe (rot -> tuerkis, wie eine Zug-Bewertung)
TIERS = [
    (0,    "Eisen",        "#7d848c"),
    (800,  "Bronze",       "#b0763c"),
    (1000, "Silber",       "#9fb0c0"),
    (1200, "Gold",         "#e0b341"),
    (1400, "Platin",       "#43b8a8"),
    (1600, "Diamant",      "#5aa8ef"),
    (1800, "Meister",      "#a06fd8"),
    (2000, "Grossmeister", "#e0654f"),
    (2200, "Champion",     "#37d4f0"),
]


def tier_for(rating) -> dict:
    name, color, idx = TIERS[0][1], TIERS[0][2], 0
    for i, (thr, n, c) in enumerate(TIERS):
        if rating is not None and rating >= thr:
            name, color, idx = n, c, i
    nxt = TIERS[idx + 1][0] if idx + 1 < len(TIERS) else None
    return {"name": name, "color": color, "level": idx, "next": nxt}


def _g(rd: float) -> float:
    return 1.0 / math.sqrt(1.0 + 3.0 * Q * Q * rd * rd / (math.pi ** 2))


def glicko_update(rating: float, rd: float, puzzle_rating: float, won: bool):
    """Ein Versuch gegen ein Puzzle -> neues rating/rd."""
    rd = min(MAX_RD, max(MIN_RD, rd))
    g = _g(PUZZLE_RD)
    e = 1.0 / (1.0 + 10 ** (-g * (rating - puzzle_rating) / 400.0))
    e = min(max(e, 1e-6), 1 - 1e-6)
    d2 = 1.0 / (Q * Q * g * g * e * (1 - e))
    denom = 1.0 / (rd * rd) + 1.0 / d2
    new_rating = rating + (Q / denom) * g * ((1.0 if won else 0.0) - e)
    new_rd = math.sqrt(1.0 / denom)
    return (max(400.0, min(3000.0, new_rating)), min(MAX_RD, max(MIN_RD, new_rd)))


NEW_THEME_OFFSET = 100.0   # neue Motive starten etwas unter deinem Schnitt
RELIABLE_N = 3             # ab so vielen Versuchen gilt ein Motiv als eingestuft
EARLY_BOOST = 1.35         # leichter Schub am Anfang (frueher 2.2 - viel zu stark)
EARLY_UNTIL = 5            # ... bis so viele Versuche erreicht sind


def _start_rating(conn) -> float:
    """Startwert fuer ein noch unbekanntes Motiv: Schnitt der eingestuften minus Puffer."""
    rows = conn.execute(
        "SELECT rating FROM ratings WHERE kind = 'theme' AND n >= ?", (RELIABLE_N,)).fetchall()
    if not rows:
        return START_RATING
    avg = sum(r["rating"] for r in rows) / len(rows)
    return max(600.0, min(2400.0, avg - NEW_THEME_OFFSET))


# --------------------------------------------------- Auswertungs-Integritaet
# Wie stark ein Versuch auf die Motiv-Elo wirkt (AI-4). Pruefungen messen nur,
# Wiederholungen sind leichter, weil man die Loesung schon kennen kann.
ATTEMPT_TYPES = ("new", "repeat", "test", "exam")
TYPE_WEIGHT = {"new": 1.0, "repeat": 0.5, "test": 1.0, "exam": 0.0}


def _expected(rating: float, puzzle_rating: float) -> float:
    """Erwartete Loesewahrscheinlichkeit vor dem Versuch (Glicko-Erwartung)."""
    g = _g(PUZZLE_RD)
    return 1.0 / (1.0 + 10 ** (-g * (rating - puzzle_rating) / 400.0))


def _attempt_type(conn, puzzle_id: str, sent: str, before_id=None) -> str:
    """Typ eines Versuchs. Test/Pruefung meldet das Frontend; ob ein Puzzle neu
    oder eine Wiederholung ist, entscheidet die Historie (vor diesem Versuch)."""
    if sent in ("test", "exam"):
        return sent
    if before_id is None:
        seen = conn.execute("SELECT 1 FROM attempts WHERE puzzle_id = ? LIMIT 1",
                            (puzzle_id,)).fetchone()
    else:
        seen = conn.execute("SELECT 1 FROM attempts WHERE puzzle_id = ? AND id < ? LIMIT 1",
                            (puzzle_id, before_id)).fetchone()
    return "repeat" if (seen or sent == "repeat") else "new"


def _rating_targets(themes: str, tags: str, type_weight: float) -> list:
    """(key, kind, gewicht) je Dimension. Taktische Motive teilen sich das
    Gewicht EINES Versuchs (AI-7); Phase und Sammlungs-Tags sind eigene
    Dimensionen und bekommen das volle Typgewicht."""
    toks = [t for t in dict.fromkeys((themes or "").split()) if t not in META_TOKENS]
    motifs = [t for t in toks if t not in PHASE_THEMES]
    out = []
    for t in toks:
        if t in PHASE_THEMES:
            out.append((t, "phase", type_weight))
        else:
            out.append((t, "theme", type_weight / len(motifs)))
    for tg in dict.fromkeys((tags or "").split()):
        if tg in META_TOKENS:   # v167: Partie-Marker (mine/found/short ...) sind keine Faehigkeit
            continue
        out.append((tg, "tag", type_weight))
    return out


def _apply_rating(conn, key: str, kind: str, puzzle_rating: int, won: bool,
                  weight: float = 1.0, ts: str = None) -> dict:
    """Eine Dimension aktualisieren. weight skaliert die Aenderung (0..1),
    ts ist der Zeitpunkt des Versuchs (wichtig fuer die Neuberechnung)."""
    ts = ts or datetime.now(timezone.utc).isoformat()
    row = conn.execute("SELECT rating, rd, n FROM ratings WHERE key = ?", (key,)).fetchone()
    if row:
        rating, rd, n = row["rating"], row["rd"], row["n"]
    else:
        rating, rd, n = (_start_rating(conn) if kind == "theme" else START_RATING), START_RD, 0
    before = rating
    rd_before = min(MAX_RD, max(MIN_RD, rd))
    expected = _expected(before, float(puzzle_rating))
    rating, rd = glicko_update(rating, rd, float(puzzle_rating), won)
    if n < EARLY_UNTIL:   # anfangs etwas staerker ausschlagen lassen
        factor = 1.0 + (EARLY_BOOST - 1.0) * (1.0 - n / EARLY_UNTIL)
        rating = before + (rating - before) * factor

    # Deckel 1: ein 1300er Puzzle darf niemanden auf 1990 heben
    pr = float(puzzle_rating)
    if won:
        rating = min(rating, max(before, pr + STEP_CAP_MARGIN))
    else:
        rating = max(rating, min(before, pr - STEP_CAP_MARGIN))
    # Deckel 2: Schrittweite begrenzen
    rating = before + max(-MAX_STEP, min(MAX_STEP, rating - before))
    rating = max(400.0, min(3000.0, rating))
    # Gewicht: Mehrfachmotiv / Wiederholung wirken anteilig
    w = max(0.0, min(1.0, float(weight)))
    rating = before + w * (rating - before)
    rd = rd_before + w * (rd - rd_before)
    conn.execute(
        "INSERT INTO ratings (key, kind, rating, rd, n, updated) VALUES (?, ?, ?, ?, ?, ?) "
        "ON CONFLICT(key) DO UPDATE SET rating=excluded.rating, rd=excluded.rd, "
        "n=excluded.n, updated=excluded.updated",
        (key, kind, rating, rd, n + 1, ts))
    conn.execute(
        "INSERT INTO rating_history (key, kind, rating, rd, n, ts) VALUES (?, ?, ?, ?, ?, ?)",
        (key, kind, rating, rd, n + 1, ts))
    return {"key": key, "kind": kind, "before": round(before), "after": round(rating),
            "delta": round(rating) - round(before), "n": n + 1,
            "expected": round(expected, 4), "weight": round(w, 4),
            "_before": before, "_after": rating}


def _log_rating_event(conn, attempt_id: int, ch: dict, puzzle_rating: int, ts: str) -> None:
    """AI-1: Elo vor dem Versuch, Erwartung und Gewicht je Dimension festhalten."""
    conn.execute(
        "INSERT INTO attempt_rating_events (attempt_id, key, kind, puzzle_rating, "
        "before, after, expected, weight, ts) VALUES (?,?,?,?,?,?,?,?,?)",
        (attempt_id, ch["key"], ch["kind"], puzzle_rating, ch["_before"], ch["_after"],
         ch["expected"], ch["weight"], ts))


def _rate_attempt(conn, attempt_id: int, att_type: str, themes: str, tags: str,
                  puzzle_rating: int, won: bool, ts: str) -> list:
    """Alle Dimensionen eines Versuchs nach den Integritaetsregeln bewerten."""
    tw = TYPE_WEIGHT.get(att_type, 1.0)
    if tw <= 0:
        return []                      # Pruefung: misst nur, aendert keine Elo
    changes = []
    for key, kind, w in _rating_targets(themes, tags, tw):
        ch = _apply_rating(conn, key, kind, puzzle_rating, won, weight=w, ts=ts)
        _log_rating_event(conn, attempt_id, ch, puzzle_rating, ts)
        changes.append(ch)
    return changes


def recalc_ratings(progress=None) -> int:
    """Rechnet alle Bewertungen aus der Versuchshistorie neu.
    Noetig, wenn sich die Formel geaendert hat."""
    log = progress or (lambda m: None)
    with get_conn() as conn:
        conn.execute("DELETE FROM ratings")
        conn.execute("DELETE FROM rating_history")
        conn.execute("DELETE FROM attempt_rating_events")
        rows = conn.execute(
            "SELECT a.id, a.puzzle_id, a.rating, a.themes, a.correct, a.ts, "
            "COALESCE(a.attempt_type,'') AS attempt_type, "
            "COALESCE(p.tags,'') AS ptags FROM attempts a "
            "LEFT JOIN puzzles p ON p.id = a.puzzle_id ORDER BY a.ts, a.id").fetchall()
        n = 0
        seen = set()
        for r in rows:
            # Alte Versuche ohne Typ: neu/Wiederholung aus der Reihenfolge ableiten
            t = r["attempt_type"]
            if t not in ATTEMPT_TYPES:
                t = "repeat" if r["puzzle_id"] in seen else "new"
            seen.add(r["puzzle_id"])
            # Originalzeit (AI-2) - sonst landet der ganze Verlauf auf "jetzt"
            _rate_attempt(conn, r["id"], t, r["themes"], r["ptags"],
                          r["rating"], bool(r["correct"]), r["ts"])
            n += 1
            if n % 200 == 0:
                log(f"  {n} Versuche neu gerechnet ...")
    log(f"{n} Versuche neu gerechnet.")
    return n


def get_ratings(kind: str | None = None) -> dict:
    with get_conn() as conn:
        q = "SELECT key, kind, rating, rd, n FROM ratings"
        rows = conn.execute(q + (" WHERE kind = ?" if kind else ""),
                            (kind,) if kind else ()).fetchall()
    return {r["key"]: {"rating": round(r["rating"]), "rd": round(r["rd"]),
                       "n": r["n"], "kind": r["kind"]} for r in rows}


# ---- Sicherheit der Motiv-Elo als Segmente (Marty, 25./26.12.2026) --------
# Fuenf Segmente aus der Glicko-Unsicherheit (rd). Die rd waechst in diesem Trainer bei Pausen
# nicht von selbst, deshalb eine eigene Pausenregel: bis 30 Tage ohne Puzzle des Motivs keine
# Aenderung, danach je weitere 60 Tage ein Segment weniger, durch Pause hoechstens zwei.
# Das naechste Puzzle des Motivs hebt den Abzug wieder auf. Nur Anzeige, keine Wirkung auf die Elo.
SICHER_STUFEN = (200.0, 150.0, 100.0, 70.0, 50.0)   # rd hoechstens ... -> 1 bis 5 Segmente
SICHER_PAUSE_FREI = 30
SICHER_PAUSE_SCHRITT = 60
SICHER_PAUSE_MAX = 2


def sicher_segmente(rd, tage=None) -> dict:
    """Segmente (0..5) fuer eine Unsicherheit rd und die Tage seit dem letzten Puzzle."""
    voll = sum(1 for g in SICHER_STUFEN if rd is not None and rd <= g)
    abzug = 0
    if tage is not None and tage > SICHER_PAUSE_FREI:
        abzug = min(SICHER_PAUSE_MAX, int((tage - SICHER_PAUSE_FREI) // SICHER_PAUSE_SCHRITT))
    abzug = min(abzug, voll)
    return {"segmente": voll - abzug, "ohnePause": voll, "pause": abzug}


def get_sicherheit() -> dict:
    """Je taktischem Motiv: Segmente, rd, Versuche und Tage seit dem letzten Puzzle."""
    now = datetime.now(timezone.utc)
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT key, rating, rd, n, updated FROM ratings WHERE kind = 'theme'").fetchall()
    out = {}
    for r in rows:
        tage = None
        try:
            ts = datetime.fromisoformat(str(r["updated"]).replace("Z", "+00:00"))
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            tage = max(0, (now - ts).days)
        except (TypeError, ValueError):
            pass
        s = sicher_segmente(r["rd"], tage)
        s.update(rd=round(r["rd"]), n=r["n"], tage=tage, elo=round(r["rating"]))
        out[r["key"]] = s
    return {"motive": out, "max": len(SICHER_STUFEN),
            "regel": {"stufen": list(SICHER_STUFEN), "pauseFrei": SICHER_PAUSE_FREI,
                      "pauseSchritt": SICHER_PAUSE_SCHRITT, "pauseMax": SICHER_PAUSE_MAX}}


def get_levels(min_attempts: int = 3) -> dict:
    """Stufen-Uebersicht: pro Motiv + Gesamtmarker (Untergrenze ueber alle Motive)."""
    ratings = get_ratings()
    items = []
    for token, label in THEME_CATALOG:
        if token in PHASE_THEMES:
            continue
        r = ratings.get(token)
        if not r:
            items.append({"token": token, "label": label, "rating": None, "rd": None,
                          "n": 0, "tier": tier_for(None), "reliable": False})
            continue
        items.append({"token": token, "label": label, "rating": r["rating"], "rd": r["rd"],
                      "n": r["n"], "tier": tier_for(r["rating"]),
                      "reliable": r["n"] >= min_attempts})
    tags = [{"tag": k, "rating": v["rating"], "rd": v["rd"], "n": v["n"],
             "tier": tier_for(v["rating"])}
            for k, v in ratings.items() if v["kind"] == "tag"]

    solid = [i for i in items if i["reliable"]]
    floor = min((i["rating"] for i in solid), default=None)
    avg = round(sum(i["rating"] for i in solid) / len(solid)) if solid else None
    peak = max((i["rating"] for i in solid), default=None)
    weakest = min(solid, key=lambda i: i["rating"])["label"] if solid else None
    covered = len(solid)
    return {
        "themes": sorted(items, key=lambda i: (i["rating"] is None, i["rating"] or 0)),
        "tags": sorted(tags, key=lambda t: -t["rating"]),
        "floor": floor,
        "floorTier": tier_for(floor) if floor is not None else None,
        "average": avg,
        "averageTier": tier_for(avg) if avg is not None else None,
        "peak": peak,
        "peakTier": tier_for(peak) if peak is not None else None,
        "weakest": weakest,
        "covered": covered,
        "total": len([1 for t, _ in THEME_CATALOG if t not in PHASE_THEMES]),
        "tiers": [{"min": t[0], "name": t[1], "color": t[2]} for t in TIERS],
    }


def record_attempt(puzzle_id: str, correct: bool, mistakes: int = 0,
                   wrong_moves: str = "", revealed: bool = False,
                   ms: int = 0, features: str = "", failed_ply: int = -1,
                   glyph: str = "", trace: str = "", side: str = "",
                   solver_moves: int = 0, capture_version: int = 0,
                   attempt_type: str = "", time_status: str = "",
                   over_limit: bool = False, primary_theme: str = "",
                   run_ref: str = "") -> dict:
    ts = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        p = conn.execute("SELECT rating, themes, collection, tags FROM puzzles WHERE id = ?",
                         (puzzle_id,)).fetchone()
        if not p:
            return {"changes": []}
        att_type = _attempt_type(conn, puzzle_id, (attempt_type or "").strip().lower())
        cur = conn.execute(
            "INSERT INTO attempts (puzzle_id, rating, themes, correct, ts, collection, "
            "mistakes, wrong_moves, revealed, ms, features, failed_ply, glyph, "
            "trace, side, solver_moves, capture_version, "
            "attempt_type, time_status, over_limit, primary_theme, run_ref) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (puzzle_id, p["rating"], p["themes"], 1 if correct else 0,
             ts, p["collection"] or "lichess",
             int(mistakes), (wrong_moves or "")[:200], 1 if revealed else 0,
             int(ms or 0), (features or "")[:120], int(failed_ply), (glyph or "")[:4],
             (trace or "")[:4000], (side or "")[:1], int(solver_moves or 0),
             int(capture_version or 0),
             att_type, (time_status or "")[:12], 1 if over_limit else 0,
             (primary_theme or "")[:40],
             (run_ref or "")[:40] if (att_type in ("test", "exam")
                                      or (run_ref or "").startswith("wp:")) else ""),
        )
        attempt_id = cur.lastrowid
        changes = _rate_attempt(conn, attempt_id, att_type, p["themes"], p["tags"],
                                p["rating"], bool(correct), ts)
    labels = THEME_LABELS              # inkl. Phasen, Endspiel-Typen, Mattbilder, Weitere
    changes.sort(key=lambda c: -abs(c["delta"]))
    for c in changes:
        c.pop("_before", None)
        c.pop("_after", None)
        c["label"] = labels.get(c["key"], c["key"])
        c["tier"] = tier_for(c["after"])
    return {"changes": changes, "attemptType": att_type, "rating": p["rating"],
            "attemptId": attempt_id}
