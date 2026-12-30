"""Lernmethoden ueber den einzelnen Versuch hinaus:
- Wiederholungsplaner fuettern (nach jedem Versuch, Uebernahme alter Fehler)
- Woodpecker: feste Sets, Zyklen mit kuerzer werdendem Zeitziel

Oberste Schicht des Pakets backend.db - darf alles darunter benutzen.
"""

from __future__ import annotations

import json
import random
import time
from datetime import datetime, timedelta, timezone

from . import review
from .core import get_conn, on_profile_change
from .selection import get_mistakes, get_puzzle
from .stats import norm_ms, speed_norm

# ---------------------------------------------------------- Planer + Versuch
_NORM_CACHE = {"t": 0.0, "norm": None}
NORM_TTL = 300.0           # Tempo-Norm hoechstens alle 5 Minuten neu rechnen


def _reset_norm() -> None:
    _NORM_CACHE["t"], _NORM_CACHE["norm"] = 0.0, None


on_profile_change(_reset_norm)      # F5: Tempo-Norm gehoert zum Profil


def _norm() -> dict:
    if _NORM_CACHE["norm"] is None or time.time() - _NORM_CACHE["t"] > NORM_TTL:
        _NORM_CACHE["norm"] = speed_norm()
        _NORM_CACHE["t"] = time.time()
    return _NORM_CACHE["norm"]


def review_after_attempt(puzzle_id: str, correct: bool, ms: int = 0, revealed: bool = False,
                         mistakes: int = 0, rating: int = None,
                         time_status: str = "") -> dict | None:
    """Nach jedem Puzzle-Versuch: Planer-Eintrag anlegen (bei Fehler) bzw.
    weiterplanen (wenn es schon einen gibt). Richtig geloeste neue Puzzles
    landen NICHT im Planer - sonst waere er nach einer Woche voll."""
    rel = None
    if ms and time_status != "interrupted" and rating is not None:
        ref = norm_ms(_norm(), rating)
        rel = (ms / ref) if ref else None
    grade = review.grade_from_attempt(correct, revealed, mistakes, rel)
    create = grade == "again"
    out = review.apply_grade("puzzle", puzzle_id, grade, create=create, source="attempt")
    if out:
        out["relSpeed"] = round(rel, 2) if rel is not None else None
    return out


def review_seed_from_mistakes(spread_days: int = 7) -> int:
    """Einmalige Uebernahme: offene Fehler in den Planer, auf N Tage verteilt
    (sonst waere am ersten Tag alles auf einmal faellig)."""
    items = get_mistakes(None, limit=100000, days=None)
    now = datetime.now(timezone.utc)
    added = 0
    with get_conn() as conn:
        for i, m in enumerate(items):
            due = now + timedelta(days=(i % max(1, spread_days)))
            added += review.add_item("puzzle", m["puzzle_id"], due=due,
                                     source="uebernahme", conn=conn)
    return added


def review_seed_if_empty() -> int:
    """Beim Start: wenn der Planer noch keine Puzzles hat, aber Fehler existieren,
    uebernehmen. Nur kind='puzzle' zaehlt - Movetrainer-Karten (rep_card), die beim
    Start schon uebernommen werden, duerfen das nicht verhindern."""
    with get_conn() as conn:
        has = conn.execute("SELECT 1 FROM review_items WHERE kind = 'puzzle' LIMIT 1").fetchone()
    return 0 if has else review_seed_from_mistakes()


def review_next_puzzle(collection: str = "lichess") -> dict | None:
    """Naechstes faelliges Puzzle (fuer den Lernmodus "Wiederholen")."""
    for ref in review.due_refs("puzzle", limit=5, collection=collection):
        p = get_puzzle(ref)
        if p:
            p.update({"repeat": True, "reviewDue": True})
            return p
    return None


# ---------------------------------------------------------------- Woodpecker
# Zeitziel je Zyklus in Tagen (Methode nach Smith/Tikkanen: halbieren)
WP_TARGET_DAYS = [28, 14, 7, 4, 2, 1]
WP_MAX_SIZE = 1000
WP_MIN_SIZE = 10


def _wp_ref(set_id: int, cycle: int) -> str:
    return "wp:%d:%d" % (set_id, cycle)


def _target_days(cycle: int) -> int:
    return WP_TARGET_DAYS[min(cycle - 1, len(WP_TARGET_DAYS) - 1)]


def _wp_store(name: str, source: str, ids: list, params: dict) -> dict:
    name = (name or "").strip()[:60]
    if not name:
        raise ValueError("Name fehlt.")
    ids = list(dict.fromkeys(ids))[:WP_MAX_SIZE]
    if len(ids) < WP_MIN_SIZE:
        raise ValueError("Zu wenige Puzzles fuer ein Set (%d, mindestens %d)."
                         % (len(ids), WP_MIN_SIZE))
    with get_conn() as conn:
        if conn.execute("SELECT 1 FROM woodpecker_sets WHERE name = ?", (name,)).fetchone():
            raise ValueError("Ein Set mit diesem Namen gibt es schon.")
        cur = conn.execute(
            "INSERT INTO woodpecker_sets (name, source, created, size, params) VALUES (?,?,?,?,?)",
            (name, source, datetime.now(timezone.utc).isoformat(), len(ids), json.dumps(params)))
        sid = cur.lastrowid
        conn.executemany("INSERT INTO woodpecker_items (set_id, pos, puzzle_id) VALUES (?,?,?)",
                         [(sid, i, pid) for i, pid in enumerate(ids)])
    return wp_status(sid)


def wp_create_selection(name: str, size: int = 150, min_rating: int = 0,
                        max_rating: int = 4000, themes: list | None = None,
                        collection: str = "lichess", seed: int | None = None,
                        exclude_seen: bool = True) -> dict:
    """Set aus dem Bestand ziehen: Groesse, Ratingbereich, Motive (ODER-verknuepft).
    Mit seed reproduzierbar. Bereits gesehene Puzzles werden standardmaessig
    ausgelassen - Zyklus 1 soll echtes Loesen sein, kein Wiedererkennen."""
    size = max(WP_MIN_SIZE, min(WP_MAX_SIZE, int(size)))
    seed = seed if seed is not None else random.randrange(1 << 30)
    themes = [t for t in (themes or []) if t]
    with get_conn() as conn:
        if themes:
            marks = ",".join("?" for _ in themes)
            rows = conn.execute(
                "SELECT DISTINCT p.id FROM puzzle_themes t JOIN puzzles p ON p.id = t.puzzle_id "
                "WHERE t.theme IN (%s) AND p.collection = ? AND p.rating BETWEEN ? AND ?" % marks,
                (*themes, collection, min_rating, max_rating)).fetchall()
        else:
            rows = conn.execute("SELECT id FROM puzzles WHERE collection = ? AND rating BETWEEN ? "
                                "AND ?", (collection, min_rating, max_rating)).fetchall()
        ids = sorted(r[0] for r in rows)
        if exclude_seen:
            seen = {r[0] for r in conn.execute("SELECT DISTINCT puzzle_id FROM attempts")}
            ids = [i for i in ids if i not in seen]
    rnd = random.Random(seed)
    pick = rnd.sample(ids, min(size, len(ids)))
    # nach Rating sortiert: leichter Einstieg, wie im Buch
    rating = {}
    with get_conn() as conn:
        for i in range(0, len(pick), 500):      # SQLite-Parametergrenze (aeltere Versionen 999)
            chunk = pick[i:i + 500]
            rating.update(dict(conn.execute(
                "SELECT id, rating FROM puzzles WHERE id IN (%s)" % ",".join("?" for _ in chunk),
                chunk).fetchall()))
    pick.sort(key=lambda i: (rating.get(i, 0), i))
    return _wp_store(name, "auswahl", pick,
                     {"size": size, "minRating": min_rating, "maxRating": max_rating,
                      "themes": themes, "collection": collection, "seed": seed,
                      "excludeSeen": exclude_seen})


def wp_create_from_mistakes(name: str, size: int = 150, collection: str | None = None) -> dict:
    """Set aus deinen offenen Fehlern (neueste zuerst)."""
    ids = [m["puzzle_id"] for m in get_mistakes(collection, limit=WP_MAX_SIZE, days=None)][:size]
    return _wp_store(name, "fehler", ids, {"size": size, "collection": collection})


def wp_create_from_collection(name: str, collection: str, limit: int = WP_MAX_SIZE) -> dict:
    """Importiertes Set: eine vorhandene Sammlung (z. B. per import_tool pgn) einfrieren."""
    with get_conn() as conn:
        ids = [r[0] for r in conn.execute(
            "SELECT id FROM puzzles WHERE collection = ? ORDER BY rating, id LIMIT ?",
            (collection, int(limit)))]
    return _wp_store(name, "import", ids, {"collection": collection})


def _cycle_progress(conn, set_id: int, cyc) -> dict:
    ref = _wp_ref(set_id, cyc["cycle"])
    total = conn.execute("SELECT COUNT(*) FROM woodpecker_items WHERE set_id = ?",
                         (set_id,)).fetchone()[0]
    agg = conn.execute(
        "SELECT COUNT(DISTINCT puzzle_id) AS done, "
        "SUM(correct) AS ok, SUM(ms) AS ms FROM attempts WHERE run_ref = ?", (ref,)).fetchone()
    started = datetime.fromisoformat(cyc["started"])
    end = datetime.fromisoformat(cyc["finished"]) if cyc["finished"] else datetime.now(timezone.utc)
    return {"cycle": cyc["cycle"], "runRef": ref, "started": cyc["started"],
            "finished": cyc["finished"] or None, "total": total, "done": agg["done"] or 0,
            "correct": agg["ok"] or 0, "totalMs": agg["ms"] or 0,
            "days": round((end - started).total_seconds() / 86400.0, 1),
            "targetDays": cyc["target_days"]}


def wp_status(set_id: int) -> dict | None:
    with get_conn() as conn:
        s = conn.execute("SELECT * FROM woodpecker_sets WHERE id = ?", (set_id,)).fetchone()
        if not s:
            return None
        cycles = conn.execute("SELECT * FROM woodpecker_cycles WHERE set_id = ? ORDER BY cycle",
                              (set_id,)).fetchall()
        prog = [_cycle_progress(conn, set_id, c) for c in cycles]
    for p in prog:
        p["accuracy"] = round(p["correct"] / p["done"], 3) if p["done"] else None
        p["onTarget"] = p["days"] <= p["targetDays"] if p["finished"] else None
    current = next((p for p in prog if not p["finished"]), None)
    return {"id": s["id"], "name": s["name"], "source": s["source"], "created": s["created"],
            "size": s["size"], "params": json.loads(s["params"] or "{}"),
            "cycles": prog, "current": current,
            "nextTargetDays": _target_days(len(prog) + 1)}


def wp_list() -> list:
    with get_conn() as conn:
        ids = [r[0] for r in conn.execute("SELECT id FROM woodpecker_sets ORDER BY created DESC")]
    return [wp_status(i) for i in ids]


def wp_start_cycle(set_id: int) -> dict:
    st = wp_status(set_id)
    if st is None:
        raise KeyError(set_id)
    if st["current"]:
        raise ValueError("Zyklus %d laeuft noch." % st["current"]["cycle"])
    cyc = len(st["cycles"]) + 1
    with get_conn() as conn:
        conn.execute("INSERT INTO woodpecker_cycles (set_id, cycle, started, target_days) "
                     "VALUES (?,?,?,?)",
                     (set_id, cyc, datetime.now(timezone.utc).isoformat(), _target_days(cyc)))
    return wp_status(set_id)


def _wp_finish(conn, set_id: int, cyc_row) -> None:
    p = _cycle_progress(conn, set_id, cyc_row)
    conn.execute("UPDATE woodpecker_cycles SET finished = ?, solved = ?, correct = ?, total_ms = ? "
                 "WHERE id = ?", (datetime.now(timezone.utc).isoformat(), p["done"],
                                  p["correct"], p["totalMs"], cyc_row["id"]))


def wp_next(set_id: int) -> dict:
    """Naechstes Puzzle im laufenden Zyklus (in Set-Reihenfolge). Ist alles geloest,
    wird der Zyklus abgeschlossen und {"cycleDone": True, ...} geliefert."""
    with get_conn() as conn:
        cyc = conn.execute("SELECT * FROM woodpecker_cycles WHERE set_id = ? AND finished = '' "
                           "ORDER BY cycle DESC LIMIT 1", (set_id,)).fetchone()
        if not cyc:
            raise ValueError("Kein laufender Zyklus - erst einen starten.")
        ref = _wp_ref(set_id, cyc["cycle"])
        row = conn.execute(
            "SELECT i.puzzle_id, i.pos FROM woodpecker_items i WHERE i.set_id = ? AND NOT EXISTS "
            "(SELECT 1 FROM attempts a WHERE a.run_ref = ? AND a.puzzle_id = i.puzzle_id) "
            "ORDER BY i.pos LIMIT 1", (set_id, ref)).fetchone()
        if row is None:
            _wp_finish(conn, set_id, cyc)
    if row is None:
        return {"cycleDone": True, "status": wp_status(set_id)}
    p = get_puzzle(row["puzzle_id"])
    if p is None:                 # Puzzle verschwunden (Sammlung geloescht)
        raise ValueError("Puzzle %s fehlt im Bestand." % row["puzzle_id"])
    st = wp_status(set_id)
    p.update({"woodpecker": {"setId": set_id, "name": st["name"], "runRef": ref,
                             "pos": row["pos"], "progress": st["current"]}})
    return p


def wp_delete(set_id: int) -> bool:
    with get_conn() as conn:
        n = conn.execute("DELETE FROM woodpecker_sets WHERE id = ?", (set_id,)).rowcount
        conn.execute("DELETE FROM woodpecker_items WHERE set_id = ?", (set_id,))
        conn.execute("DELETE FROM woodpecker_cycles WHERE set_id = ?", (set_id,))
    return n > 0
