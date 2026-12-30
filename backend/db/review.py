"""Gemeinsamer Wiederholungsplaner (Spaced Repetition) fuer alles, was sitzen soll:
Puzzles, Movetrainer-Karten, Eroeffnungslinien, Endspiel-Techniken.

Ein Eintrag je (kind, ref). Bewertet wird ohne Extra-Klick aus dem Versuch:
    again  falsch oder Loesung gezeigt     -> morgen wieder, Ease sinkt
    hard   richtig, aber mit Fehlzug/langsam -> kurzer Abstand, Ease sinkt leicht
    good   richtig im Normtempo             -> Abstand x Ease
    easy   richtig und deutlich schneller   -> grosser Abstand, Ease steigt
SM-2-artig. Bewusst einfach - FSRS lohnt sich erst mit viel mehr Daten.

Teil des Pakets backend.db. Haengt nur von core ab, damit selection (Auto-Modus,
UTM) faellige Puzzles bevorzugen kann.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .core import get_conn

KINDS = ("puzzle", "rep_card", "opening_line", "technique")
GRADES = ("again", "hard", "good", "easy")
EASE_START, EASE_MIN, EASE_MAX = 2.5, 1.3, 3.0
MAX_INTERVAL = 180.0           # Tage
FIRST_INTERVALS = {"again": 1.0, "hard": 1.0, "good": 1.0, "easy": 3.0}
SECOND_INTERVALS = {"again": 1.0, "hard": 2.0, "good": 3.0, "easy": 6.0}
# Tempo-Grenzen relativ zur Bandnorm (ms / Norm-ms)
FAST_REL, SLOW_REL = 0.6, 1.5


def _now() -> datetime:
    return datetime.now(timezone.utc)


def grade_from_attempt(correct: bool, revealed: bool = False, mistakes: int = 0,
                       rel_speed=None) -> str:
    """Bewertung aus einem Versuch. rel_speed = ms / Norm-ms (None = unbekannt)."""
    if not correct or revealed:
        return "again"
    if mistakes or (rel_speed is not None and rel_speed > SLOW_REL):
        return "hard"
    if rel_speed is not None and rel_speed < FAST_REL:
        return "easy"
    return "good"


def schedule(state: dict, grade: str, now: datetime = None) -> dict:
    """Neuer Zustand nach einer Bewertung (reine Funktion, gut testbar)."""
    if grade not in GRADES:
        raise ValueError("unbekannte Bewertung: %s" % grade)
    now = now or _now()
    ease = float(state.get("ease") or EASE_START)
    interval = float(state.get("interval_days") or 0.0)
    reps = int(state.get("reps") or 0)
    lapses = int(state.get("lapses") or 0)
    if grade == "again":
        lapses += 1
        reps = 0
        interval = 1.0
        ease = max(EASE_MIN, ease - 0.2)
    else:
        if reps == 0:
            interval = FIRST_INTERVALS[grade]
        elif reps == 1:
            interval = SECOND_INTERVALS[grade]
        elif grade == "hard":
            interval = max(interval + 1.0, interval * 1.2)
        elif grade == "good":
            interval = interval * ease
        else:
            interval = interval * ease * 1.3
        reps += 1
        if grade == "hard":
            ease = max(EASE_MIN, ease - 0.15)
        elif grade == "easy":
            ease = min(EASE_MAX, ease + 0.15)
    interval = min(MAX_INTERVAL, interval)
    return {"ease": round(ease, 3), "interval_days": round(interval, 2), "reps": reps,
            "lapses": lapses, "last_grade": grade, "last_ts": now.isoformat(),
            "due": (now + timedelta(days=interval)).isoformat()}


def _row(conn, kind: str, ref: str):
    return conn.execute("SELECT * FROM review_items WHERE kind = ? AND ref = ?",
                        (kind, ref)).fetchone()


def apply_grade(kind: str, ref: str, grade: str, *, create: bool = True,
                source: str = "", now: datetime = None, conn=None) -> dict | None:
    """Bewertung anwenden. create=False: nur vorhandene Eintraege aktualisieren."""
    if kind not in KINDS:
        raise ValueError("unbekannte Art: %s" % kind)

    def _do(c):
        row = _row(c, kind, ref)
        if row is None and not create:
            return None
        state = dict(row) if row else {}
        new = schedule(state, grade, now)
        if row is None:
            c.execute(
                "INSERT INTO review_items (kind, ref, due, interval_days, ease, reps, lapses, "
                "last_grade, last_ts, created, source) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (kind, ref, new["due"], new["interval_days"], new["ease"], new["reps"],
                 new["lapses"], new["last_grade"], new["last_ts"], new["last_ts"], source))
        else:
            c.execute(
                "UPDATE review_items SET due=?, interval_days=?, ease=?, reps=?, lapses=?, "
                "last_grade=?, last_ts=? WHERE id=?",
                (new["due"], new["interval_days"], new["ease"], new["reps"], new["lapses"],
                 new["last_grade"], new["last_ts"], row["id"]))
        return dict(new, kind=kind, ref=ref)

    if conn is not None:
        return _do(conn)
    with get_conn() as c:
        return _do(c)


def add_item(kind: str, ref: str, due: datetime = None, source: str = "", conn=None) -> bool:
    """Eintrag ohne Bewertung anlegen (z. B. Uebernahme alter Fehler). False = gab es schon."""
    now = _now()
    due = due or now

    def _do(c):
        cur = c.execute(
            "INSERT OR IGNORE INTO review_items (kind, ref, due, created, source) "
            "VALUES (?,?,?,?,?)", (kind, ref, due.isoformat(), now.isoformat(), source))
        return cur.rowcount > 0

    if conn is not None:
        return _do(conn)
    with get_conn() as c:
        return _do(c)


def due_refs(kind: str = "puzzle", limit: int = 50, collection: str | None = None,
             now: datetime = None) -> list:
    """Faellige Eintraege, am laengsten ueberfaellige zuerst."""
    now = (now or _now()).isoformat()
    with get_conn() as conn:
        if kind == "puzzle" and collection:
            rows = conn.execute(
                "SELECT r.ref FROM review_items r JOIN puzzles p ON p.id = r.ref "
                "WHERE r.kind = 'puzzle' AND r.suspended = 0 AND r.due <= ? "
                "AND p.collection = ? ORDER BY r.due LIMIT ?",
                (now, collection, limit)).fetchall()
        else:
            rows = conn.execute(
                "SELECT ref FROM review_items WHERE kind = ? AND suspended = 0 AND due <= ? "
                "ORDER BY due LIMIT ?", (kind, now, limit)).fetchall()
    return [r[0] for r in rows]


def summary(now: datetime = None) -> dict:
    """Faellig je Art, Vorschau 7 Tage, Gesamtbestand."""
    now = now or _now()
    with get_conn() as conn:
        rows = conn.execute("SELECT kind, due, reps, interval_days FROM review_items "
                            "WHERE suspended = 0").fetchall()
    due = {k: 0 for k in KINDS}
    total = {k: 0 for k in KINDS}
    mature = {k: 0 for k in KINDS}
    upcoming = [0] * 7
    nowiso = now.isoformat()
    for r in rows:
        total[r["kind"]] = total.get(r["kind"], 0) + 1
        if r["interval_days"] >= 21:
            mature[r["kind"]] = mature.get(r["kind"], 0) + 1
        if r["due"] <= nowiso:
            due[r["kind"]] = due.get(r["kind"], 0) + 1
        else:
            try:
                d = (datetime.fromisoformat(r["due"]) - now).days
            except ValueError:
                continue
            if 0 <= d < 7:
                upcoming[d] += 1
    return {"due": due, "dueTotal": sum(due.values()), "total": total,
            "mature": mature, "upcoming": upcoming}


def list_items(kind: str | None = None, limit: int = 200) -> list:
    with get_conn() as conn:
        if kind:
            rows = conn.execute("SELECT * FROM review_items WHERE kind = ? ORDER BY due "
                                "LIMIT ?", (kind, limit)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM review_items ORDER BY due LIMIT ?",
                                (limit,)).fetchall()
    return [dict(r) for r in rows]


def set_suspended(kind: str, ref: str, suspended: bool) -> bool:
    with get_conn() as conn:
        cur = conn.execute("UPDATE review_items SET suspended = ? WHERE kind = ? AND ref = ?",
                           (1 if suspended else 0, kind, ref))
        return cur.rowcount > 0
