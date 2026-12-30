"""Fehlertyp je Fehlversuch (v166) und das neue Fehlerprofil "Wo / Warum / Was tun".

Einstufung aus Daten, die jeder Versuch schon mitbringt (failed_ply, trace, ms,
revealed) - das Frontend muss nichts Neues schicken:

    aufgegeben          "Loesung zeigen" ohne eigenen Fehlzug
    zu_schnell          Fehler beim ersten eigenen Zug, deutlich schneller als deine Norm
    falsche_idee        Fehler beim ersten eigenen Zug, mit normaler Bedenkzeit
    gegenzug            erster Zug richtig, Fehler nach der Antwort des Gegners (Rechentiefe)
    unbekannt           alter Versuch ohne die noetigen Angaben

Teil des Pakets backend.db (Schicht nach training: liest nur aus den Schichten davor).
"""

from __future__ import annotations

import json
import shutil
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from . import core
from .catalog import META_TOKENS, PHASE_THEMES, THEME_CATALOG
from .core import _add_column, get_conn, progress_db_path
from .stats import norm_ms, speed_norm

ERROR_TYPES = ("zu_schnell", "falsche_idee", "gegenzug", "aufgegeben", "unbekannt")
ERROR_LABELS = {
    "zu_schnell": "zu schnell gezogen",
    "falsche_idee": "falsche Idee",
    "gegenzug": "Gegenzug übersehen",
    "aufgegeben": "Lösung angesehen",
    "unbekannt": "unbekannt",
}
# "zu schnell": erster Fehlzug nach weniger als diesem Anteil deiner Norm-Loesezeit
# (Median deiner Versuche im selben 200er-Band), mindestens aber nach 2,5 s.
FAST_FRACTION = 0.35
FAST_MIN_MS = 2500


def _first_own_ply(firstmove: str) -> int:
    """Lichess-Puzzles beginnen mit dem Gegnerzug (Index 0) - dein erster Zug ist 1."""
    return 0 if (firstmove or "opponent") == "solver" else 1


def _first_wrong_ms(trace: str):
    try:
        steps = json.loads(trace or "[]")
    except (TypeError, ValueError):
        return None
    for s in steps if isinstance(steps, list) else []:
        if isinstance(s, dict) and s.get("ok") is False:
            ms = s.get("ms")
            return int(ms) if isinstance(ms, (int, float)) else None
    return None


def classify(row, norm: dict) -> str | None:
    """Fehlertyp eines Versuchs (sqlite Row oder dict mit den Spalten der Abfrage unten).
    None = richtig geloest (kein Fehler)."""
    if row["correct"]:
        return None
    failed_ply = row["failed_ply"] if row["failed_ply"] is not None else -1
    if failed_ply < 0:
        return "aufgegeben" if row["revealed"] else "unbekannt"
    first = _first_own_ply(row["firstmove"])
    if failed_ply > first:
        return "gegenzug"
    ms = _first_wrong_ms(row["trace"])
    if ms is None:
        ms = row["ms"] or None
    ref = norm_ms(norm, row["rating"]) if norm.get("n") else None
    if ms is not None and ref and ms < max(FAST_MIN_MS, FAST_FRACTION * ref):
        return "zu_schnell"
    if ms is not None and not ref and ms < FAST_MIN_MS:
        return "zu_schnell"
    return "falsche_idee"


_SELECT = ("SELECT a.id, a.correct, a.failed_ply, a.revealed, a.ms, a.trace, a.rating, "
           "COALESCE(p.firstmove, 'opponent') AS firstmove FROM attempts a "
           "LEFT JOIN puzzles p ON p.id = a.puzzle_id")


def set_error_type(attempt_id: int) -> str | None:
    """Fehlertyp fuer einen frisch gespeicherten Versuch setzen (nach record_attempt)."""
    with get_conn() as conn:
        r = conn.execute(_SELECT + " WHERE a.id = ?", (attempt_id,)).fetchone()
        if not r:
            return None
        et = classify(r, speed_norm(conn))
        conn.execute("UPDATE attempts SET error_type = ? WHERE id = ?", (et or "", attempt_id))
    return et


def _backup_before_backfill() -> str | None:
    """Einmalige Sicherung der Profildatei, bevor alte Versuche nachtraeglich eingestuft werden."""
    src = progress_db_path()
    if not src.exists():
        return None
    bdir = core.BASE_DIR / "backups"           # live aus core (Selbsttest biegt das um)
    bdir.mkdir(exist_ok=True)
    dst = bdir / f"{src.stem}_vor_fehlertyp_{datetime.now().strftime('%Y-%m-%d_%H%M')}.db"
    try:
        import sqlite3
        a, b = sqlite3.connect(str(src)), sqlite3.connect(str(dst))
        with b:
            a.backup(b)
        a.close()
        b.close()
    except Exception:  # noqa: BLE001 - notfalls einfache Dateikopie
        shutil.copy2(src, dst)
    return str(dst)


def init_error_types() -> dict:
    """Spalte anlegen und alte Fehlversuche (noch ohne Typ) einstufen. Vor dem ERSTEN
    Nachtrag eines Profils wird die Profildatei gesichert. Schnell bei jedem weiteren Start."""
    with get_conn() as conn:
        cols = {r[1] for r in conn.execute("PRAGMA main.table_info(attempts)")}
        fresh = "error_type" not in cols
        _add_column(conn, "attempts", "error_type", "error_type TEXT")
        todo = conn.execute("SELECT COUNT(*) FROM attempts WHERE error_type IS NULL").fetchone()[0]
    backup = _backup_before_backfill() if (fresh and todo) else None
    n = 0
    if todo:
        with get_conn() as conn:
            norm = speed_norm(conn)
            rows = conn.execute(_SELECT + " WHERE a.error_type IS NULL").fetchall()
            conn.executemany("UPDATE attempts SET error_type = ? WHERE id = ?",
                             [((classify(r, norm) or ""), r["id"]) for r in rows])
            n = len(rows)
    return {"classified": n, "backup": backup}


# --------------------------------------------------------------------------
#  Fehlerprofil: Wo verliere ich Punkte / Warum / Was tun
# --------------------------------------------------------------------------
EP_BAND = 200
EP_MIN_N = 6              # so viele Versuche braucht ein Motiv-Band, um zu zaehlen


def _motif_tokens(themes: str) -> list:
    labels = dict(THEME_CATALOG)
    return [t for t in (themes or "").split()
            if t in labels and t not in PHASE_THEMES and t not in META_TOKENS]


def get_error_profile(days: int = 90, top: int = 3) -> dict:
    """Die Motiv-Rating-Baender, in denen deine Quote am staerksten einbricht, mit dem
    haeufigsten Fehlertyp dort und je zwei Beispiel-Puzzles.

    Einbruch = Quote im Band deutlich unter deiner Quote ALLER Motive im selben Band
    (gleiche Schwierigkeit); gewichtet nach Anzahl Fehlern (wo kostet es am meisten).
    Frueher wurde mit der Quote des Motivs insgesamt verglichen - ein schwereres Band
    liegt dort immer darunter, auch ohne Schwaeche."""
    labels = dict(THEME_CATALOG)
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat() if days else ""
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT puzzle_id, rating, themes, correct, COALESCE(error_type,'') AS et, ts, "
            "COALESCE(collection,'lichess') AS collection, COALESCE(attempt_type,'') AS at "
            "FROM attempts WHERE ts >= ? ORDER BY ts", (since,)).fetchall()
    rows = [r for r in rows if r["at"] != "exam"]
    if not rows:
        return {"days": days, "n": 0, "spots": [], "types": {}, "labels": ERROR_LABELS}
    overall = sum(r["correct"] for r in rows) / len(rows)
    by_motif = defaultdict(lambda: [0, 0])
    band_all = defaultdict(lambda: [0, 0])
    for r in rows:
        ba = band_all[(r["rating"] // EP_BAND) * EP_BAND]
        ba[0] += 1
        ba[1] += r["correct"]
    cells = defaultdict(lambda: {"n": 0, "ok": 0, "types": defaultdict(int), "fails": []})
    types_all = defaultdict(int)
    for r in rows:
        if not r["correct"] and r["et"]:
            types_all[r["et"]] += 1
        for t in _motif_tokens(r["themes"]):
            by_motif[t][0] += 1
            by_motif[t][1] += r["correct"]
            c = cells[(t, (r["rating"] // EP_BAND) * EP_BAND)]
            c["n"] += 1
            c["ok"] += r["correct"]
            if not r["correct"]:
                if r["et"]:
                    c["types"][r["et"]] += 1
                c["fails"].append({"puzzleId": r["puzzle_id"], "rating": r["rating"],
                                   "collection": r["collection"], "type": r["et"], "ts": r["ts"]})
    spots = []
    for (t, band), c in cells.items():
        if c["n"] < EP_MIN_N:
            continue
        acc = c["ok"] / c["n"]
        n_m, ok_m = by_motif[t]
        acc_m = ok_m / n_m if n_m else acc
        acc_b = band_all[band][1] / band_all[band][0]
        drop = acc_b - acc
        if drop < 0.08:
            continue
        fails = c["n"] - c["ok"]
        main_type = max(c["types"].items(), key=lambda kv: kv[1])[0] if c["types"] else ""
        spots.append({
            "token": t, "label": labels.get(t, t), "band": band, "bandTo": band + EP_BAND - 1,
            "n": c["n"], "correct": c["ok"], "accuracy": round(acc, 3),
            "motifAccuracy": round(acc_m, 3), "bandAccuracy": round(acc_b, 3),
            "drop": round(drop, 3), "fails": fails,
            "mainType": main_type, "mainTypeLabel": ERROR_LABELS.get(main_type, ""),
            "types": dict(c["types"]),
            "examples": list(reversed(c["fails"]))[:2],
            "score": round(drop * fails, 3)})
    spots.sort(key=lambda s: -s["score"])
    return {"days": days, "n": len(rows), "overall": round(overall, 3),
            "spots": spots[:top], "more": max(0, len(spots) - top),
            "types": dict(types_all), "labels": ERROR_LABELS}


def get_error_types(days: int = 30, weeks: int = 12) -> dict:
    """Fehlertypen gesamt und je Woche (fuer spaetere Langzeit-Auswertungen)."""
    since = (datetime.now(timezone.utc) - timedelta(days=max(days, weeks * 7))).isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT ts, error_type FROM attempts WHERE correct = 0 AND ts >= ? "
            "AND COALESCE(error_type,'') <> '' AND COALESCE(attempt_type,'') <> 'exam'",
            (since,)).fetchall()
    cut = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    total = defaultdict(int)
    weekly = defaultdict(lambda: defaultdict(int))
    for r in rows:
        if r["ts"] >= cut:
            total[r["error_type"]] += 1
        try:
            d = datetime.fromisoformat(r["ts"].replace("Z", "+00:00"))
        except ValueError:
            continue
        monday = (d - timedelta(days=d.weekday())).date().isoformat()
        weekly[monday][r["error_type"]] += 1
    return {"days": days, "total": dict(total), "labels": ERROR_LABELS,
            "weeks": [{"week": w, **dict(v)} for w, v in sorted(weekly.items())]}
