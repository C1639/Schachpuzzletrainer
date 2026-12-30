"""Verlauf, Schwierigkeitsprofil, Konsistenz, Korrelationen, Heute, Metalabels.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from .catalog import META_GROUPS, META_TOKENS, PHASE_THEMES, THEME_CATALOG
from .core import get_conn
from .rating import PUZZLE_RD, RELIABLE_N, START_RATING, _g, get_ratings
from .ranks import _since


# ---- Auswertungen ---------------------------------------------------------
SPEED_BAND = 200
SPEED_LEN_MAX = 4      # Loesungslaenge in eigenen Zuegen: 1, 2, 3, 4 und mehr
SPEED_LEN_MIN = 8      # so viele Versuche braucht eine Laengen-Norm, sonst gilt die Band-Norm


def speed_norm(conn=None) -> dict:
    """Deine Norm-Loesezeit je Schwierigkeitsband (Median ms, alle Versuche mit Zeit).
    Grundlage fuer "schnell/langsam" in Test, Pruefung und Laufbericht - statt des
    Medians eines einzelnen Laufs, bei dem immer die Haelfte "langsam" waere."""
    def _calc(c):
        rows = c.execute("SELECT rating, ms, COALESCE(solver_moves, 0) AS sm "
                         "FROM attempts WHERE ms > 0").fetchall()
        bands: dict = defaultdict(list)
        lens: dict = defaultdict(list)
        for r in rows:
            b = (r["rating"] // SPEED_BAND) * SPEED_BAND
            bands[b].append(r["ms"])
            if r["sm"] > 0:                    # gleiche Staerke UND aehnliche Loesungslaenge
                lens["%d|%d" % (b, min(r["sm"], SPEED_LEN_MAX))].append(r["ms"])
        allms = sorted(r["ms"] for r in rows)
        return {"bandSize": SPEED_BAND,
                "bands": {str(b): sorted(v)[len(v) // 2] for b, v in sorted(bands.items())},
                "counts": {str(b): len(v) for b, v in sorted(bands.items())},
                "lenMax": SPEED_LEN_MAX, "lenMin": SPEED_LEN_MIN,
                "lengths": {k: sorted(v)[len(v) // 2] for k, v in sorted(lens.items())},
                "lengthCounts": {k: len(v) for k, v in sorted(lens.items())},
                "global": allms[len(allms) // 2] if allms else None,
                "n": len(allms)}
    if conn is not None:
        return _calc(conn)
    with get_conn() as c:
        return _calc(c)


def norm_ms(norm: dict, rating: int, moves: int = 0):
    """Norm-ms fuer ein Puzzle-Rating; faellt auf den Gesamtmedian zurueck.
    Mit moves (eigene Zuege der Loesung) gilt der Median bei gleicher Staerke und aehnlicher
    Loesungslaenge, sobald dafuer genug Versuche da sind (Marty, 25./27.12.2026)."""
    b = str((int(rating) // norm["bandSize"]) * norm["bandSize"])
    if moves and moves > 0 and norm.get("lengths"):
        k = "%s|%d" % (b, min(int(moves), norm.get("lenMax", SPEED_LEN_MAX)))
        if norm.get("lengthCounts", {}).get(k, 0) >= norm.get("lenMin", SPEED_LEN_MIN):
            return norm["lengths"][k]
    return norm["bands"].get(b) or norm.get("global")


def get_history(theme: str | None = None, days: int = 180, points: int = 200) -> dict:
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    with get_conn() as conn:
        if theme:
            rows = conn.execute(
                "SELECT ts, rating FROM rating_history WHERE key = ? AND ts >= ? ORDER BY ts",
                (theme, since)).fetchall()
            series = [{"ts": r["ts"], "rating": round(r["rating"])} for r in rows]
        else:
            rows = conn.execute(
                "SELECT ts, key, rating FROM rating_history WHERE kind = 'theme' AND ts >= ? ORDER BY ts",
                (since,)).fetchall()
            cur: dict[str, float] = {}
            series = []
            for r in rows:
                cur[r["key"]] = r["rating"]
                # 'motifs' = wie viele Motive im laufenden Mittelwert stecken.
                # Am Anfang ist das 1, der Mittelwert also das Rating eines
                # einzigen Motivs -> der bekannte Ausschlag links. Das Feld
                # erlaubt es dem Frontend, Rangmarker erst ab einer
                # belastbaren Einstufung zu setzen.
                series.append({"ts": r["ts"], "rating": round(sum(cur.values()) / len(cur)),
                               "motifs": len(cur)})
    if len(series) > points:
        step = len(series) / points
        series = [series[int(i * step)] for i in range(points)] + [series[-1]]
    max_motifs = max((p.get("motifs", 0) for p in series), default=0)
    return {"theme": theme, "series": series, "maxMotifs": max_motifs}


def get_difficulty_profile(band: int = 200, days: int | None = None) -> dict:
    since = _since(days)
    with get_conn() as conn:
        if since:
            rows = conn.execute("SELECT rating, correct FROM attempts WHERE ts >= ?", (since,)).fetchall()
        else:
            rows = conn.execute("SELECT rating, correct FROM attempts").fetchall()
    buckets: dict[int, dict] = defaultdict(lambda: {"n": 0, "correct": 0})
    for r in rows:
        b = (r["rating"] // band) * band
        buckets[b]["n"] += 1
        buckets[b]["correct"] += r["correct"]
    out = [{"from": b, "to": b + band - 1, "n": v["n"], "correct": v["correct"],
            "accuracy": round(v["correct"] / v["n"], 3)}
           for b, v in sorted(buckets.items()) if v["n"] > 0]
    return {"band": band, "buckets": out}


def get_consistency(min_attempts: int = 5, days: int | None = None) -> dict:
    since = _since(days)
    with get_conn() as conn:
        if since:
            rows = conn.execute("SELECT themes, correct, rating FROM attempts WHERE ts >= ? ORDER BY ts", (since,)).fetchall()
        else:
            rows = conn.execute("SELECT themes, correct, rating FROM attempts ORDER BY ts").fetchall()
    per: dict[str, list] = defaultdict(list)
    for r in rows:
        for t in (r["themes"] or "").split():
            if t not in PHASE_THEMES and t not in META_TOKENS:
                per[t].append((r["correct"], r["rating"]))
    labels = dict(THEME_CATALOG)
    ratings = get_ratings("theme")
    out = []
    for t, vals in per.items():
        if len(vals) < min_attempts:
            continue
        p = sum(v[0] for v in vals) / len(vals)
        sd = math.sqrt(p * (1 - p))
        flips = sum(1 for i in range(1, len(vals)) if vals[i][0] != vals[i - 1][0])
        out.append({"theme": t, "label": labels.get(t, t), "n": len(vals),
                    "accuracy": round(p, 3), "spread": round(sd, 3),
                    "swings": round(flips / max(1, len(vals) - 1), 3),
                    "elo": ratings.get(t, {}).get("rating")})
    out.sort(key=lambda x: -x["swings"])
    return {"themes": out}


def get_correlations(min_pairs: int = 5, top: int = 12, days: int | None = None) -> dict:
    since = _since(days)
    with get_conn() as conn:
        if since:
            rows = conn.execute("SELECT themes, correct FROM attempts WHERE ts >= ?", (since,)).fetchall()
        else:
            rows = conn.execute("SELECT themes, correct FROM attempts").fetchall()
    solo: dict[str, dict] = defaultdict(lambda: {"n": 0, "correct": 0})
    pair: dict[tuple, dict] = defaultdict(lambda: {"n": 0, "correct": 0})
    for r in rows:
        ts = sorted(t for t in (r["themes"] or "").split()
                    if t not in PHASE_THEMES and t not in META_TOKENS)
        for t in ts:
            solo[t]["n"] += 1; solo[t]["correct"] += r["correct"]
        for i in range(len(ts)):
            for j in range(i + 1, len(ts)):
                k = (ts[i], ts[j])
                pair[k]["n"] += 1; pair[k]["correct"] += r["correct"]
    labels = dict(THEME_CATALOG)
    out = []
    for (a, b), v in pair.items():
        if v["n"] < min_pairs:
            continue
        acc = v["correct"] / v["n"]
        exp = ((solo[a]["correct"] / solo[a]["n"]) + (solo[b]["correct"] / solo[b]["n"])) / 2
        # v167: Kuerzel + Label, damit das Frontend in der aktiven Sprache benennt
        out.append({"a": a, "b": b, "labelA": labels.get(a, a), "labelB": labels.get(b, b),
                    "n": v["n"],
                    "accuracy": round(acc, 3), "expected": round(exp, 3),
                    "delta": round(acc - exp, 3)})
    out.sort(key=lambda x: x["delta"])
    return {"pairs": out[:top]}


def get_today() -> dict:
    """Was ist heute passiert - Menge, Quote, bestes/schwaechstes Motiv, Elo-Bilanz."""
    since = _since(1)
    labels = dict(THEME_CATALOG)
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT themes, correct, rating FROM attempts WHERE ts >= ?", (since,)).fetchall()
        hist = conn.execute(
            "SELECT key, rating, ts FROM rating_history WHERE kind = 'theme' AND ts >= ? ORDER BY ts",
            (since,)).fetchall()
        before = conn.execute(
            "SELECT key, rating FROM rating_history WHERE kind = 'theme' AND ts < ? ORDER BY ts",
            (since,)).fetchall()
    n = len(rows)
    correct = sum(r["correct"] for r in rows)
    per: dict[str, dict] = defaultdict(lambda: {"n": 0, "ok": 0})
    for r in rows:
        for t in (r["themes"] or "").split():
            if t in PHASE_THEMES or t in META_TOKENS:
                continue
            per[t]["n"] += 1
            per[t]["ok"] += r["correct"]

    start: dict[str, float] = {}
    for r in before:
        start[r["key"]] = r["rating"]
    end = dict(start)
    for r in hist:
        end[r["key"]] = r["rating"]
    touched = {h["key"] for h in hist}
    # Motive, die es vorher noch nicht gab, starten beim Grundwert
    gain = sum(round(end[k] - start[k]) for k in touched if k in end and k in start)

    ranked = [{"theme": t, "label": labels.get(t, t), "n": v["n"], "ok": v["ok"],
               "accuracy": round(v["ok"] / v["n"], 3)} for t, v in per.items() if v["n"] >= 2]
    ranked.sort(key=lambda x: -x["accuracy"])
    return {
        "n": n, "correct": correct,
        "accuracy": round(correct / n, 3) if n else 0.0,
        "eloGain": gain,
        "best": ranked[0] if ranked else None,
        "worst": ranked[-1] if ranked else None,
        "themes": len(per),
    }


FEATURE_LABELS = {
    "quiet": "Ruhiger Zug", "backward": "Rueckwaertszug", "sacrifice": "Opfer",
    "long": "Weiter Zug", "pawnEndgame": "Bauernendspiel", "fewPieces": "Wenig Material",
    "greedy": "Zu gierig geschlagen", "checkBlind": "Schach statt Loesung",
    "wrongPiece": "Falsche Figur",
}


def get_repeat_stats() -> dict:
    """Wie viele Fehler sind Wiederholungsfehler (gleicher Zug wie beim letzten Mal)?"""
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT puzzle_id, wrong_moves, ts FROM attempts "
            "WHERE correct = 0 AND COALESCE(wrong_moves,'') <> '' ORDER BY ts").fetchall()
    seen: dict[str, set] = defaultdict(set)
    total, repeats = 0, 0
    for r in rows:
        moves = set(m[:4] for m in (r["wrong_moves"] or "").split())
        if not moves:
            continue
        total += 1
        if moves & seen[r["puzzle_id"]]:
            repeats += 1
        seen[r["puzzle_id"]] |= moves
    return {"failedAttempts": total, "repeatAttempts": repeats,
            "share": round(repeats / total, 3) if total else 0.0}


def _expected_score(solver_elo: float, puzzle_rating: float) -> float:
    """Erwartete Trefferwahrscheinlichkeit (gleiche Logistik wie das Glicko-Update)."""
    g = _g(PUZZLE_RD)
    e = 1.0 / (1.0 + 10 ** (-g * (solver_elo - puzzle_rating) / 400.0))
    return min(max(e, 1e-6), 1 - 1e-6)


def _reference_elo(conn) -> float:
    """Bezugs-Elo fuer den Erwartungswert: Schnitt der eingestuften Motive.
    Meta-Etiketten haben selbst keine Elo, also messen wir gegen dein Motiv-Niveau."""
    rows = conn.execute(
        "SELECT rating FROM ratings WHERE kind = 'theme' AND n >= ?", (RELIABLE_N,)).fetchall()
    if not rows:
        return START_RATING
    return sum(r["rating"] for r in rows) / len(rows)


def get_metalabel_stats(min_n: int = 4) -> dict:
    """Auswertung nach Aufgabentyp (Laenge, Vorteil, Quelle) - ohne Elo, nur Statistik.

    Je Etikett: Trefferquote, Median-Loesezeit, Abweichung vom Erwartungswert
    (deiner Motiv-Elo gegen das Puzzle-Rating) und die Verteilung von failed_ply
    (scheiterst du frueh oder erst in der Tiefe?).
    """
    with get_conn() as conn:
        ref = _reference_elo(conn)
        rows = conn.execute(
            "SELECT themes, correct, rating, ms, failed_ply FROM attempts").fetchall()

    # Rohaggregation je Etikett (ein Versuch kann in mehreren Etiketten zaehlen)
    agg: dict[str, dict] = defaultdict(
        lambda: {"n": 0, "ok": 0, "times": [], "rsum": 0, "exp": 0.0,
                 "ply": defaultdict(int)})
    for r in rows:
        toks = set((r["themes"] or "").split()) & META_TOKENS
        if not toks:
            continue
        exp = _expected_score(ref, float(r["rating"]))
        for tok in toks:
            a = agg[tok]
            a["n"] += 1
            a["ok"] += r["correct"]
            a["rsum"] += r["rating"]
            a["exp"] += exp
            if r["ms"]:
                a["times"].append(r["ms"])
            if not r["correct"] and r["failed_ply"] is not None and r["failed_ply"] >= 0:
                a["ply"][r["failed_ply"]] += 1

    groups = []
    for key, glabel, items in META_GROUPS:
        rows_out = []
        for tok, label in items:
            a = agg.get(tok)
            if not a or a["n"] == 0:
                continue
            times = sorted(a["times"])
            median = round(times[len(times) // 2] / 1000.0, 1) if times else None
            acc = a["ok"] / a["n"]
            exp = a["exp"] / a["n"]
            ply = [{"ply": p, "n": c} for p, c in sorted(a["ply"].items())]
            rows_out.append({
                "token": tok, "label": label, "n": a["n"], "correct": a["ok"],
                "accuracy": round(acc, 3), "expected": round(exp, 3),
                "delta": round(acc - exp, 3), "medianSec": median,
                "avgRating": round(a["rsum"] / a["n"]),
                "reliable": a["n"] >= min_n, "failPly": ply,
            })
        if rows_out:
            groups.append({"key": key, "label": glabel, "rows": rows_out})

    return {"reference": round(ref), "minN": min_n, "groups": groups}
