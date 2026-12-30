"""Puzzle-Auswahl: Zufall mit Filtern, Fehler-Wiederholung, Auto, Challenger, Pruefung, Tests.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import random
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from .catalog import PHASE_THEMES, THEME_CATALOG
from .core import _HIST_CACHE, _HIST_TTL, _ID_ALPHABET, get_conn
from . import review
from .rating import RELIABLE_N, START_RATING, get_levels, get_ratings
from .ranks import get_theme_ceilings


def _recent_ids(conn, days: int) -> set:
    """Puzzle-IDs, die in den letzten N Tagen dran waren."""
    if not days:
        return set()
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    rows = conn.execute("SELECT DISTINCT puzzle_id FROM attempts WHERE ts >= ?", (since,)).fetchall()
    return {r[0] for r in rows}


def _rating_histogram(conn, collection: str, themes: list, tag) -> list:
    """[(rating, anzahl)] fuer Sammlung/Themen/Tag ohne Ratinggrenzen, gecacht.
    Mit Themen von puzzle_themes aus gezaehlt (Index theme, puzzle_id) - so wird nur
    der passende Teil gelesen statt jedes Puzzles der Sammlung."""
    import time
    key = (collection, tuple(sorted(themes)), tag or "")
    hit = _HIST_CACHE.get(key)
    if hit and time.time() - hit[0] < _HIST_TTL:
        return hit[1]
    where, params = ["p.collection = ?"], [collection]
    if tag:
        where.append("(' ' || COALESCE(p.tags,'') || ' ') LIKE ?")
        params.append(f"% {tag} %")
    if themes:
        marks = ",".join("?" for _ in themes)
        sql = ("SELECT p.rating, COUNT(DISTINCT p.id) FROM puzzle_themes pt "
               "JOIN puzzles p ON p.id = pt.puzzle_id "
               f"WHERE pt.theme IN ({marks}) AND " + " AND ".join(where) +
               " GROUP BY p.rating ORDER BY p.rating")
        params = list(themes) + params
    else:
        sql = ("SELECT p.rating, COUNT(*) FROM puzzles p WHERE " + " AND ".join(where) +
               " GROUP BY p.rating ORDER BY p.rating")
    hist = [(r[0], r[1]) for r in conn.execute(sql, params).fetchall()]
    if len(_HIST_CACHE) > 64:
        _HIST_CACHE.clear()
    _HIST_CACHE[key] = (time.time(), hist)
    return hist


def get_random_puzzle(min_rating: int = 0, max_rating: int = 4000,
                      themes: list | None = None, collection: str = "lichess",
                      tag: str | None = None, gate: bool = True,
                      avoid_days: int = 30, exclude: list | None = None) -> dict | None:
    """Zufaelliges Puzzle ueber einen Zufallsanker im Index.

    Frueher: 'SELECT DISTINCT ... ORDER BY RANDOM() LIMIT 30'. Das zwingt SQLite,
    fuer JEDE Treffzeile im Ratingband eine Zufallszahl zu ziehen und alle zu
    sortieren (bei 881k Puzzles rund 165k Zeilen im Band -> ~1 s), plus einen
    zweiten Temp-B-Baum fuer DISTINCT.

    Jetzt: an einer zufaelligen Stelle in den bereits sortierten Index springen
    (rating, id) und 30 Zeilen mitnehmen. Keine Sortierung, kein Dedupe-Baum.
    Der ID-Anteil des Ankers ist noetig - ein reiner Rating-Anker liefert bei
    gleichem Rating immer dieselben ersten Zeilen und macht so nur einen
    Bruchteil des Bestands erreichbar.

    avoid_days: Puzzles, die zuletzt so kurz dran waren, werden uebersprungen.
    exclude:    zusaetzliche IDs, die nicht kommen sollen (z. B. laufender Test).
    """
    themes = [t for t in (themes or []) if t]
    cols = ("p.id, p.fen, p.moves, p.rating, p.themes, p.firstmove, p.tags")
    with get_conn() as conn:
        base = ["p.collection = ?"]
        base_params: list = [collection]
        hi = max_rating

        if themes:
            marks = ",".join("?" for _ in themes)
            # EXISTS statt JOIN: keine Duplikate -> kein SELECT DISTINCT noetig.
            base.append("EXISTS (SELECT 1 FROM puzzle_themes pt "
                        f"WHERE pt.puzzle_id = p.id AND pt.theme IN ({marks}))")
            base_params.extend(themes)
            if gate:
                ceilings = get_theme_ceilings()
                caps = [ceilings.get(t) for t in themes if t not in PHASE_THEMES]
                caps = [c for c in caps if c]
                if caps:
                    hi = min(hi, max(caps))
        if tag:
            base.append("(' ' || COALESCE(p.tags,'') || ' ') LIKE ?")
            base_params.append(f"% {tag} %")

        lo = min_rating
        if hi < lo:
            return None
        skip = set(exclude or []) | _recent_ids(conn, avoid_days)

        def window(rlo, rhi, anchor_id=None, limit=30):
            where = list(base)
            params = [collection] + base_params[1:]
            where.insert(1, "p.rating BETWEEN ? AND ?")
            params.insert(1, rlo)
            params.insert(2, rhi)
            if anchor_id is not None:
                where.append("(p.rating > ? OR p.id >= ?)")
                params.extend([rlo, anchor_id])
            sql = (f"SELECT {cols} FROM puzzles p WHERE " + " AND ".join(where) +
                   f" ORDER BY p.rating, p.id LIMIT {limit}")
            return conn.execute(sql, params).fetchall()

        # Gleichverteilt pro PUZZLE, nicht pro Ratingwert: erst ein Rating nach seiner
        # Haeufigkeit ziehen (Histogramm, gecacht), dann darin zufaellig springen.
        # Frueher wurde der Anker gleichverteilt ueber lo..hi gezogen - Puzzles in
        # duenn besetzten Ratingbereichen kamen dadurch deutlich oefter dran.
        hist = [(r, n) for r, n in _rating_histogram(conn, collection, themes, tag)
                if lo <= r <= hi]
        row = None
        if hist:
            total = sum(n for _, n in hist)
            for _attempt in range(6):
                pick = random.randrange(total)
                for r_val, n in hist:
                    if pick < n:
                        break
                    pick -= n
                anchor_id = "".join(random.choices(_ID_ALPHABET, k=5))
                rows = list(window(r_val, r_val, anchor_id, limit=12))
                if len(rows) < 12:             # Wrap-around innerhalb des Ratings
                    rows += list(window(r_val, r_val, None, limit=12 - len(rows)))
                random.shuffle(rows)
                row = next((x for x in rows if x["id"] not in skip), None)
                if row is not None:
                    break
        if row is None:              # alles kuerzlich gesehen: einmal breit suchen
            fallback = list(window(lo, hi, None, limit=200))
            random.shuffle(fallback)
            row = next((r for r in fallback if r["id"] not in skip),
                       fallback[0] if fallback else None)
        if row is None:
            return None
        past = get_past_wrong_moves(row["id"])
        failed_before = _was_failed(conn, row["id"])
    return {"id": row["id"], "fen": row["fen"], "moves": row["moves"].split(),
            "rating": row["rating"], "themes": row["themes"].split(),
            "firstmove": row["firstmove"] or "opponent",
            "tags": (row["tags"] or "").split(),
            "pastWrongMoves": past,
            "failedBefore": failed_before}


def get_puzzle(puzzle_id: str) -> dict | None:
    """Ein bestimmtes Puzzle (fuer "Nochmal" aus Beispielen/Fehlerliste/Laufbericht).
    Gleiche Form wie get_random_puzzle; ob es eine Wiederholung ist, entscheidet
    beim Speichern des Versuchs das Backend selbst."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, fen, moves, rating, themes, firstmove, tags, collection "
            "FROM puzzles WHERE id = ?", (puzzle_id,)).fetchone()
        if row is None:
            return None
        failed_before = _was_failed(conn, row["id"])
    return {"id": row["id"], "fen": row["fen"], "moves": row["moves"].split(),
            "rating": row["rating"], "themes": row["themes"].split(),
            "firstmove": row["firstmove"] or "opponent",
            "tags": (row["tags"] or "").split(),
            "collection": row["collection"] or "lichess",
            "pastWrongMoves": get_past_wrong_moves(row["id"]),
            "failedBefore": failed_before}


def _was_failed(conn, puzzle_id: str) -> bool:
    r = conn.execute(
        "SELECT 1 FROM attempts WHERE puzzle_id = ? AND correct = 0 LIMIT 1", (puzzle_id,)).fetchone()
    return bool(r)


# ---- Fehler & Wiederholung ------------------------------------------------
def get_past_wrong_moves(puzzle_id: str) -> list:
    """Fehlzuege, die bei frueheren Versuchen dieses Puzzles gespielt wurden."""
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT wrong_moves FROM attempts WHERE puzzle_id = ? AND COALESCE(wrong_moves,'') <> '' "
            "ORDER BY ts DESC LIMIT 10", (puzzle_id,)).fetchall()
    seen, out = set(), []
    for r in rows:
        for mv in (r["wrong_moves"] or "").split():
            if mv not in seen:
                seen.add(mv); out.append(mv)
    return out


# Fehlerliste: aktiv = offene Fehler der letzten MISTAKE_DAYS Tage, hoechstens
# MISTAKE_ACTIVE_MAX. Alles Aeltere liegt im Archiv - nichts wird geloescht, der
# Wiederholungsplaner arbeitet unabhaengig davon weiter.
MISTAKE_DAYS = 90
MISTAKE_ACTIVE_MAX = 200


def _open_mistakes(collection: str | None, only_open: bool) -> list:
    """Alle (offenen) Fehler, neueste zuerst. Aggregiert in SQL statt alle
    Versuche nach Python zu laden - bleibt auch bei 100 000 Versuchen schnell."""
    where, params = "", []
    if collection:
        where, params = "WHERE COALESCE(collection, 'lichess') = ?", [collection]
    sql = f"""
        SELECT a.puzzle_id, a.rating, a.themes, COALESCE(a.collection, 'lichess') AS coll,
               a.ts AS last, a.correct AS last_correct, g.fails
        FROM (SELECT puzzle_id, MAX(id) AS last_id,
                     SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END) AS fails
                FROM attempts {where} GROUP BY puzzle_id) g
        JOIN attempts a ON a.id = g.last_id
        WHERE g.fails > 0 {"AND a.correct = 0" if only_open else ""}
        ORDER BY a.ts DESC"""
    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [{"puzzle_id": r["puzzle_id"], "rating": r["rating"],
             "themes": (r["themes"] or "").split(), "collection": r["coll"],
             "fails": r["fails"], "solved": bool(r["last_correct"]), "last": r["last"],
             "wrongMoves": [], "revealed": False}
            for r in rows]


def _add_fail_details(items: list) -> list:
    """Fehlzuege + 'Loesung angesehen' des letzten Fehlversuchs - nur fuer die
    Eintraege, die wirklich ausgeliefert werden."""
    with get_conn() as conn:
        for m in items:
            r = conn.execute(
                "SELECT wrong_moves, revealed FROM attempts WHERE puzzle_id = ? AND correct = 0 "
                "ORDER BY id DESC LIMIT 1", (m["puzzle_id"],)).fetchone()
            if r:
                m["revealed"] = bool(r["revealed"])
                wm = r["wrong_moves"] or ""
                if not wm:   # letzter Fehlversuch ohne Zuege (z. B. aufgedeckt): frueheren nehmen
                    w = conn.execute(
                        "SELECT wrong_moves FROM attempts WHERE puzzle_id = ? AND correct = 0 "
                        "AND COALESCE(wrong_moves, '') <> '' ORDER BY id DESC LIMIT 1",
                        (m["puzzle_id"],)).fetchone()
                    wm = (w and w[0]) or ""
                m["wrongMoves"] = wm.split()
    return items


def _split_mistakes(items: list, days: int) -> tuple:
    """(aktiv, archiv). days = 0 -> kein Zeitfenster, nur die Hoechstzahl."""
    if days:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        recent = [m for m in items if (m["last"] or "") >= cutoff]
        old = [m for m in items if (m["last"] or "") < cutoff]
    else:
        recent, old = list(items), []
    return recent[:MISTAKE_ACTIVE_MAX], recent[MISTAKE_ACTIVE_MAX:] + old


def get_mistakes(collection: str | None = None, limit: int = 100,
                 only_open: bool = True, days: int | None = MISTAKE_DAYS,
                 archived: bool = False) -> list:
    """Falsch geloeste Puzzles, neueste zuerst. only_open blendet die aus, die danach
    sassen. days=None -> alle (ohne Archiv-Trennung, fuer Planer/Woodpecker);
    archived=True -> nur das Archiv (aelter als 'days' oder ueber der Hoechstzahl)."""
    items = _open_mistakes(collection, only_open)
    if days is None:
        return _add_fail_details(items[:limit])
    active, archive = _split_mistakes(items, days)
    return _add_fail_details((archive if archived else active)[:limit])


def mistake_counts(collection: str | None = None, days: int = MISTAKE_DAYS) -> dict:
    active, archive = _split_mistakes(_open_mistakes(collection, True), days)
    return {"active": len(active), "archived": len(archive), "days": days,
            "activeMax": MISTAKE_ACTIVE_MAX}


def get_mistake_puzzle(collection: str = "lichess") -> dict | None:
    """Ein Fehler-Puzzle zum Wiederholen. Zuerst, was laut Wiederholungsplaner
    faellig ist (am laengsten ueberfaellig zuerst), sonst ein offener Fehler."""
    due = review.due_refs("puzzle", limit=1, collection=collection)
    if due:
        p = get_puzzle(due[0])
        if p:
            p.update({"repeat": True, "reviewDue": True})
            return p
    open_ids = [m["puzzle_id"] for m in get_mistakes(collection, limit=50)]
    if not open_ids:
        return None
    random.shuffle(open_ids)
    with get_conn() as conn:
        for pid in open_ids:
            row = conn.execute(
                "SELECT id, fen, moves, rating, themes, firstmove, tags FROM puzzles WHERE id = ?",
                (pid,)).fetchone()
            if row:
                return {"id": row["id"], "fen": row["fen"], "moves": row["moves"].split(),
                        "rating": row["rating"], "themes": row["themes"].split(),
                        "firstmove": row["firstmove"] or "opponent",
                        "tags": (row["tags"] or "").split(), "repeat": True,
                        "pastWrongMoves": get_past_wrong_moves(pid),
                        "failedBefore": True}
    return None


# ---- Auto-Training --------------------------------------------------------
def get_test_themes(collection: str = "lichess",
                    min_rating: int = 0, max_rating: int = 4000) -> list:
    """Taktische Motive, fuer die es Puzzles gibt (jetzt ueber den Themen-Index)."""
    ratings = get_ratings("theme")
    out = []
    with get_conn() as conn:
        for token, label in THEME_CATALOG:
            if token in PHASE_THEMES:
                continue
            row = conn.execute(
                "SELECT 1 FROM puzzle_themes pt JOIN puzzles p ON p.id = pt.puzzle_id "
                "WHERE pt.theme = ? AND p.collection = ? AND p.rating BETWEEN ? AND ? LIMIT 1",
                (token, collection, min_rating, max_rating)).fetchone()
            if row:
                r = ratings.get(token)
                out.append({"token": token, "label": label,
                            "rating": r["rating"] if r else None,
                            "n": r["n"] if r else 0})
    return out


def pick_next_auto(collection: str = "lichess", min_rating: int = 0, max_rating: int = 4000):
    """1) Einstufen bis je RELIABLE_N Versuche, 2) danach schwaechste Elo + Fehler-Wiederholung."""
    tactic = [t for t, _ in THEME_CATALOG if t not in PHASE_THEMES]
    ratings = get_ratings("theme")
    seen = [t for t in tactic if ratings.get(t, {}).get("n", 0) >= RELIABLE_N]
    unseen = [t for t in tactic if ratings.get(t, {}).get("n", 0) < RELIABLE_N]
    total = len(tactic)
    if unseen:
        phase = "calibration"
        candidates = sorted(unseen, key=lambda t: ratings.get(t, {}).get("n", 0))[:6]
        random.shuffle(candidates)
    else:
        phase = "weakness"
        if random.random() < 0.34:
            rep = get_mistake_puzzle(collection)
            if rep:
                rep.update({"autoTheme": None, "autoPhase": "repeat",
                            "seen": len(seen), "total": total})
                return rep
        candidates = sorted(tactic, key=lambda t: ratings.get(t, {}).get("rating", START_RATING))
    puzzle, used = None, None
    for t in candidates:
        p = get_random_puzzle(min_rating, max_rating, [t], collection)
        if p:
            puzzle, used = p, t
            break
    if not puzzle:
        puzzle = get_random_puzzle(min_rating, max_rating, None, collection)
    if puzzle:
        puzzle.update({"autoTheme": used, "autoPhase": phase, "seen": len(seen), "total": total})
    return puzzle


# ---- Challenger: trainiere den Elo-Bereich, in dem du gemessen 60-80% schaffst ----
CH_LO, CH_HI = 0.60, 0.80     # Ziel-Fenster der GEMESSENEN Trefferquote
CH_MIN_N = 5                  # ab so vielen Versuchen gilt ein Band als verlaesslich
CH_BAND = 200                 # Breite einer Schwierigkeitsklasse
CH_RECENT = 400              # Challenger schaut auf die letzten N Versuche (adaptiv)


def _challenger_bands(conn, collection):
    rows = conn.execute(
        "SELECT rating, correct FROM attempts WHERE collection = ? ORDER BY id DESC LIMIT ?",
        (collection, CH_RECENT)).fetchall()
    agg = defaultdict(lambda: {"n": 0, "ok": 0})
    for r in rows:
        b = (r["rating"] // CH_BAND) * CH_BAND
        agg[b]["n"] += 1
        agg[b]["ok"] += r["correct"]
    return [{"from": b, "to": b + CH_BAND - 1, "n": v["n"],
             "accuracy": round(v["ok"] / v["n"], 3)}
            for b, v in sorted(agg.items()) if v["n"] > 0]


def _challenger_window(collection: str = "lichess") -> dict:
    """Das Elo-Fenster, in dem du gemessen 60-80% schaffst - dein 'Frontlinien-Band'.
    Steigst du dort ueber 80%, rueckt das Fenster automatisch eine Stufe hoch."""
    with get_conn() as conn:
        bands = _challenger_bands(conn, collection)
    reliable = sorted((b for b in bands if b["n"] >= CH_MIN_N), key=lambda b: b["from"])
    avg = get_levels()["average"] or START_RATING

    if not reliable:                                   # zu wenig Daten -> knapp ueber dein Niveau
        lo = int(max(400, round(avg / CH_BAND) * CH_BAND))
        return {"from": lo, "to": lo + CH_BAND - 1, "accuracy": None, "n": 0,
                "phase": "coldstart", "band": CH_BAND}

    frontier = None                                    # hoechstes Band mit noch >= 60%
    for b in reliable:
        if b["accuracy"] >= CH_LO:
            frontier = b
    if frontier is None:                               # selbst das leichteste Band < 60% -> abfangen
        b = reliable[0]
        return {"from": b["from"], "to": b["to"], "accuracy": b["accuracy"],
                "n": b["n"], "phase": "easedown", "band": CH_BAND}
    if frontier["accuracy"] > CH_HI:                   # Frontlinie sitzt -> eine Stufe hoeher
        lo = int(min(2800, frontier["to"] + 1))
        return {"from": lo, "to": lo + CH_BAND - 1, "accuracy": frontier["accuracy"],
                "n": frontier["n"], "phase": "pushup", "band": CH_BAND}
    return {"from": frontier["from"], "to": frontier["to"], "accuracy": frontier["accuracy"],
            "n": frontier["n"], "phase": "sweetspot", "band": CH_BAND}


def challenger_status(collection: str = "lichess") -> dict:
    return _challenger_window(collection)


def pick_next_challenger(collection: str = "lichess"):
    w = _challenger_window(collection)
    p = get_random_puzzle(w["from"], w["to"], None, collection, gate=False)
    if not p:                                          # Fenster leer -> ganze Sammlung
        p = get_random_puzzle(0, 4000, None, collection, gate=False)
    if p:
        p.update({"chFrom": w["from"], "chTo": w["to"], "chAcc": w["accuracy"],
                  "chN": w["n"], "chPhase": w["phase"]})
    return p


# ---- Pruefungen -----------------------------------------------------------
EXAM_LEVELS = [1000, 1500, 1700, 1900]
EXAM_TOTAL = 30
EXAM_MAX_MISTAKES = 3
EXAM_BAND = 50


def get_exam_status() -> dict:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT level, MAX(passed) AS passed, COUNT(*) AS tries, MAX(ts) AS last "
            "FROM exams GROUP BY level").fetchall()
    by_level = {r["level"]: r for r in rows}
    out, unlocked = [], True
    for lvl in EXAM_LEVELS:
        r = by_level.get(lvl)
        passed = bool(r and r["passed"])
        out.append({"level": lvl, "passed": passed, "unlocked": unlocked,
                    "tries": r["tries"] if r else 0, "last": r["last"] if r else None})
        unlocked = passed
    return {"levels": out, "total": EXAM_TOTAL, "maxMistakes": EXAM_MAX_MISTAKES, "band": EXAM_BAND}


def get_exam_puzzles(level: int, count: int = EXAM_TOTAL, collection: str = "lichess",
                     hart: bool = False) -> list:
    # Gleiche Technik wie in get_random_puzzle: Zufallsanker im Index statt
    # ORDER BY RANDOM() ueber das ganze Band (sonst ~1 s beim Pruefungsstart).
    # hart (Marty, 27.12.2026: "Pruefung haerter"): Puzzles von der Stufe bis 2 x EXAM_BAND
    # darueber statt Stufe +- EXAM_BAND. Fehlergrenze und Zahl der Aufgaben bleiben gleich.
    lo, hi = level - EXAM_BAND, level + EXAM_BAND
    if hart:
        lo, hi = level, level + 2 * EXAM_BAND
    with get_conn() as conn:
        anchor_rating = random.randint(lo, hi)
        anchor_id = "".join(random.choices(_ID_ALPHABET, k=5))
        sql = ("SELECT id, fen, moves, rating, themes, firstmove, tags FROM puzzles "
               "WHERE collection = ? AND rating BETWEEN ? AND ? "
               "AND (rating > ? OR id >= ?) ORDER BY rating, id LIMIT ?")
        rows = list(conn.execute(
            sql, (collection, anchor_rating, hi, anchor_rating, anchor_id, count * 3)))
        if len(rows) < count:                      # Wrap-around an den Bandanfang
            rows += list(conn.execute(
                "SELECT id, fen, moves, rating, themes, firstmove, tags FROM puzzles "
                "WHERE collection = ? AND rating BETWEEN ? AND ? ORDER BY rating, id LIMIT ?",
                (collection, lo, anchor_rating, count * 3)))
    seen, uniq = set(), []
    for r in rows:
        if r["id"] in seen:
            continue
        seen.add(r["id"]); uniq.append(r)
    random.shuffle(uniq)
    rows = uniq[:count]
    return [{"id": r["id"], "fen": r["fen"], "moves": r["moves"].split(),
             "rating": r["rating"], "themes": r["themes"].split(),
             "firstmove": r["firstmove"] or "opponent",
             "tags": (r["tags"] or "").split()} for r in rows]
