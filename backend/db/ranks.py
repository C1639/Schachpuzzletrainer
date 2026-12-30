"""Zeitfenster, Motiv-Aggregate, Decken/Rang-Uebersicht, Radar.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from .catalog import (
    BAND,
    ENDGAME_TYPES,
    EXTRA_THEMES,
    NEEDED,
    PHASE_THEMES,
    RADAR_THEMES,
    THEME_CATALOG,
    THEME_COUNT_CACHE,
    ceiling_for,
)
from .core import get_conn
from .rating import RELIABLE_N, _start_rating, get_ratings, tier_for


def _since(days: int | None) -> str | None:
    """None/0 = gesamt, sonst Startzeit. days=1 bedeutet 'heute' (ab Mitternacht)."""
    if not days:
        return None
    now = datetime.now(timezone.utc)
    if days == 1:
        # Mitternacht der Ortszeit (vorher UTC: der Tag begann erst um 1 bzw. 2 Uhr)
        return (datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
                .astimezone(timezone.utc).isoformat())
    return (now - timedelta(days=days)).isoformat()


def _theme_aggregate(days: int | None = None) -> dict:
    q = "SELECT themes, correct, rating FROM attempts"
    params: list = []
    since = _since(days)
    if since:
        q += " WHERE ts >= ?"
        params.append(since)
    with get_conn() as conn:
        rows = conn.execute(q, params).fetchall()
    agg = defaultdict(lambda: {"n": 0, "correct": 0, "sum": 0})
    for r in rows:
        for t in r["themes"].split():
            a = agg[t]; a["n"] += 1; a["correct"] += r["correct"]; a["sum"] += r["rating"]
    return agg


def _performance(a: dict) -> int | None:
    if not a["n"]:
        return None
    perf = round(a["sum"] / a["n"] + 400 * (2 * a["correct"] - a["n"]) / a["n"])
    return max(400, min(3000, perf))


ELO_GATE_WINDOW = 200   # bis wie weit ueber deiner Motiv-Elo Puzzles kommen duerfen


def get_theme_ceilings() -> dict:
    """Obergrenze pro Motiv - jetzt aus der Elo (alte Raenge nur noch als Benchmark)."""
    ratings = get_ratings("theme")
    out = {}
    with get_conn() as conn:
        base = _start_rating(conn)
    for token, _ in THEME_CATALOG:
        if token in PHASE_THEMES:
            continue
        r = ratings.get(token)
        out[token] = round((r["rating"] if r else base) + ELO_GATE_WINDOW)
    return out


def get_rank_overview() -> dict:
    """Was darf ich aktuell bekommen - global und pro Motiv."""
    ceil = get_theme_ceilings()
    ratings = get_ratings("theme")
    agg = _theme_aggregate()
    items = []
    for token, label in THEME_CATALOG:
        if token in PHASE_THEMES:
            continue
        r = ratings.get(token)
        correct = agg[token]["correct"] if token in agg else 0
        items.append({
            "token": token, "label": label,
            "elo": r["rating"] if r else None,
            "n": r["n"] if r else 0,
            "ceiling": ceil.get(token),
            "reliable": bool(r and r["n"] >= RELIABLE_N),
            # alter Rang bleibt als sichtbarer Meilenstein erhalten
            "benchmark": ceiling_for(correct),
            "benchmarkNext": NEEDED - (correct % NEEDED),
            "benchmarkProgress": correct % NEEDED,
            "benchmarkNeeded": NEEDED,
        })
    vals = [i["ceiling"] for i in items if i["ceiling"] is not None]
    return {"themes": items,
            "globalCeiling": max(vals) if vals else None,
            "lowestCeiling": min(vals) if vals else None,
            "window": ELO_GATE_WINDOW}


def theme_counts() -> dict:
    """Puzzles je Thema im Bestand (zwischengespeichert bis zum naechsten Import)."""
    # Zusaetzlich nach 10 Minuten neu zaehlen: Werkzeuge (Import, Technik-Erkennung)
    # laufen in eigenen Prozessen und koennen den Cache des Servers nicht leeren.
    if THEME_COUNT_CACHE and time.time() - THEME_COUNT_CACHE.get("__ts__", 0) > 600:
        THEME_COUNT_CACHE.clear()
    if not THEME_COUNT_CACHE:
        with get_conn() as conn:
            try:
                rows = conn.execute("SELECT theme, COUNT(*) FROM puzzle_themes "
                                    "GROUP BY theme").fetchall()
            except Exception:  # noqa: BLE001 - Index fehlt noch
                rows = []
        THEME_COUNT_CACHE.update({r[0]: r[1] for r in rows})
        THEME_COUNT_CACHE["__ts__"] = time.time()
    return THEME_COUNT_CACHE


def get_theme_catalog() -> list:
    agg = _theme_aggregate()
    counts = theme_counts()
    out = []
    for token, label in THEME_CATALOG:
        correct = agg[token]["correct"] if token in agg else 0
        tactic = token not in PHASE_THEMES
        out.append({
            "token": token, "label": label, "tactic": tactic, "correct": correct,
            "ceiling": ceiling_for(correct) if tactic else None,
            "toNext": (NEEDED - (correct % NEEDED)) if tactic else None,
            "progress": (correct % NEEDED) if tactic else None,
            "needed": NEEDED, "band": BAND,
            "group": ("endgameType" if token in ENDGAME_TYPES
                      else "phase" if token in PHASE_THEMES else "motif"),
            "count": counts.get(token, 0),
        })
    # Zusatzthemen nur, wenn es Puzzles dazu gibt
    for token, label, group in EXTRA_THEMES:
        n = counts.get(token, 0)
        if not n:
            continue
        out.append({"token": token, "label": label, "tactic": False,
                    "correct": agg[token]["correct"] if token in agg else 0,
                    "ceiling": None, "toNext": None, "progress": None,
                    "needed": NEEDED, "band": BAND, "group": group, "count": n,
                    "extra": True})
    return out


def _ratings_as_of(days: int) -> dict:
    """Stand der Bewertungen vor N Tagen (fuer den Schatten im Radar)."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT key, rating FROM rating_history WHERE ts < ? ORDER BY ts", (cutoff,)).fetchall()
    out = {}
    for r in rows:
        out[r["key"]] = r["rating"]      # letzter Wert vor dem Stichtag gewinnt
    return out


def get_radar(shadow_days: int = 30) -> dict:
    """Radar auf Basis der Glicko-Bewertung, mit Vergleichswert von vor N Tagen."""
    agg = _theme_aggregate()
    ratings = get_ratings()
    past = _ratings_as_of(shadow_days)
    axes = []
    for t, l in RADAR_THEMES:
        r = ratings.get(t)
        val = r["rating"] if r else (_performance(agg[t]) if t in agg else None)
        old = round(past[t]) if t in past else None
        axes.append({"token": t, "label": l, "performance": val,
                     "past": old,
                     "delta": (val - old) if (val is not None and old is not None) else None,
                     "rd": r["rd"] if r else None,
                     "tier": tier_for(val) if val is not None else None})
    has_shadow = any(a["past"] is not None for a in axes)
    return {"axes": axes, "shadowDays": shadow_days, "hasShadow": has_shadow}
