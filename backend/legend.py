"""Lichess Taktik-Legende und Motiv-Leiter (v176).

Legende: Anteil der Puzzles je Motiv und 100er-Rating-Stufe (reine Anzeige).
    GET /api/legend?collection=LichessHQ
    Ergebnis wird je Sammlung zwischengespeichert (Tabelle legend_cache im Profil),
    neu berechnet, wenn sich die Puzzle-Anzahl der Sammlung geaendert hat.

Motiv-Leiter: 3 Stufen je Motiv (Zeigen -> Ueben -> Festigen).
    GET  /api/motif/progress           Fortschritt aller Motive
    POST /api/motif/progress           {token, stage, ok, n}
    GET  /api/motif/explain?puzzle_id  Satz je eigenem Zug (aus den Coach-Fakten)

Python 3.8-kompatibel. Schema nur additiv.
"""

from __future__ import annotations

import logging
import json
import time
from typing import Any, Dict, List

from . import coach, db
from .drills import APIRouter, BaseModel, HTTPException

_log = logging.getLogger("puzzletrainer.legend")

router = APIRouter(tags=["legend"])

LO, HI, STEP = 500, 2800, 100
MIN_BAND = 200            # Stufen mit weniger Puzzles zaehlen nicht
NOT_MOTIFS = {"short", "long", "veryLong", "oneMove", "opening", "middlegame", "endgame",
              "rookEndgame", "pawnEndgame", "bishopEndgame", "knightEndgame", "queenEndgame",
              "queenRookEndgame", "advantage", "crushing", "equality", "mate", "master",
              "masterVsMaster", "superGM", "fromGames", "mine", "opponent", "defensive",
              "found", "missed", "kingsideAttack", "queensideAttack"}


def init_db() -> None:
    with db.get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS legend_cache (
                collection TEXT PRIMARY KEY, n INTEGER NOT NULL, payload TEXT NOT NULL, ts REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS motif_progress (
                token TEXT PRIMARY KEY, stage INTEGER NOT NULL DEFAULT 0,
                basics INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0,
                ts REAL NOT NULL DEFAULT 0
            );
        """)


def _labels() -> Dict[str, str]:
    try:
        from .db.catalog import THEME_LABELS
        return dict(THEME_LABELS)
    except Exception:  # noqa: BLE001
        return {}


def compute_legend(collection: str) -> Dict[str, Any]:
    n_all = db.core.stock_cached(("legend-n", collection), lambda c: c.execute(
        "SELECT COUNT(*) FROM puzzles WHERE collection = ?", (collection,)).fetchone()[0])
    with db.get_conn() as conn:
        if not n_all:
            return {"collection": collection, "n": 0, "bands": [], "motifs": []}
        row = conn.execute("SELECT n, payload FROM legend_cache WHERE collection = ?", (collection,)).fetchone()
        if row and row["n"] == n_all:
            return json.loads(row["payload"])
        bands = {r[0]: r[1] for r in conn.execute(
            "SELECT CAST(rating / ? AS INTEGER) * ? AS b, COUNT(*) FROM puzzles "
            "WHERE collection = ? AND rating BETWEEN ? AND ? GROUP BY b", (STEP, STEP, collection, LO, HI - 1))}
        cells = conn.execute(
            "SELECT t.theme, CAST(p.rating / ? AS INTEGER) * ? AS b, COUNT(*) FROM puzzle_themes t "
            "JOIN puzzles p ON p.id = t.puzzle_id WHERE p.collection = ? AND p.rating BETWEEN ? AND ? "
            "GROUP BY t.theme, b", (STEP, STEP, collection, LO, HI - 1)).fetchall()
    labels = _labels()
    per: Dict[str, Dict[int, float]] = {}
    for theme, b, c in cells:
        if theme in NOT_MOTIFS or theme.startswith("tech:"):
            continue
        tot = bands.get(b, 0)
        if tot < MIN_BAND:
            continue
        per.setdefault(theme, {})[int(b)] = round(100.0 * c / tot, 2)
    band_list = list(range(LO, HI, STEP))
    motifs = []
    for theme, d in per.items():
        shares = [d.get(b, 0.0) for b in band_list]
        if max(shares) < 0.5:
            continue
        motifs.append({"token": theme, "label": labels.get(theme, theme), "shares": shares})
    out = {"collection": collection, "n": n_all, "bands": band_list,
           "bandCounts": [bands.get(b, 0) for b in band_list], "motifs": motifs, "minBand": MIN_BAND}
    with db.get_conn() as conn:
        conn.execute("INSERT OR REPLACE INTO legend_cache (collection, n, payload, ts) VALUES (?,?,?,?)",
                     (collection, n_all, json.dumps(out), time.time()))
    return out


@router.get("/api/legend")
def legend(collection: str = "LichessHQ"):
    init_db()
    res = compute_legend(collection)
    if not res["motifs"] and collection == "LichessHQ":
        res = compute_legend("lichess")
    return res


# --------------------------------------------------------------------------- Motiv-Leiter
def get_progress() -> Dict[str, Any]:
    init_db()
    with db.get_conn() as conn:
        rows = conn.execute("SELECT token, stage, basics, done, ts FROM motif_progress").fetchall()
    return {"motifs": {r["token"]: {"stage": r["stage"], "basics": bool(r["basics"]), "done": bool(r["done"]),
                                    "ts": r["ts"]} for r in rows}}


class ProgressIn(BaseModel):
    token: str
    stage: int          # 1 Zeigen, 2 Ueben, 3 Festigen
    ok: int = 0
    n: int = 0


def save_progress(token: str, stage: int, ok: int, n: int) -> Dict[str, Any]:
    init_db()
    # v179: Stufe 1 nur mit mindestens einer der 2 leichten Aufgaben richtig
    passed = (n >= 1 and ok >= 1) if stage == 1 else (n >= 5 and ok >= 4)
    with db.get_conn() as conn:
        cur = conn.execute("SELECT stage, basics, done FROM motif_progress WHERE token = ?", (token,)).fetchone()
        st, basics, done = (cur["stage"], cur["basics"], cur["done"]) if cur else (0, 0, 0)
        if passed:
            st = max(st, stage)
            if stage >= 2:
                basics = 1
            if stage >= 3:
                done = 1
        conn.execute("INSERT OR REPLACE INTO motif_progress (token, stage, basics, done, ts) VALUES (?,?,?,?,?)",
                     (token, st, basics, done, time.time()))
    return {"token": token, "stage": st, "basics": bool(basics), "done": bool(done), "passed": passed}


@router.get("/api/motif/progress")
def motif_progress():
    return get_progress()


@router.post("/api/motif/progress")
def motif_progress_save(body: ProgressIn):
    if body.stage not in (1, 2, 3):
        raise HTTPException(400, "Stufe 1-3")
    return save_progress(body.token, body.stage, body.ok, body.n)


def explain_puzzle(puzzle_id: str, lang: str = "de") -> Dict[str, Any]:
    """Je eigenem Zug: SAN, ein Satz aus den Coach-Fakten, Pfeile."""
    with db.get_conn() as conn:
        p = conn.execute("SELECT id, fen, moves, rating, themes, COALESCE(firstmove,'opponent') AS fm "
                         "FROM puzzles WHERE id = ?", (puzzle_id,)).fetchone()
    if not p:
        raise HTTPException(404, "Puzzle nicht gefunden")
    moves = (p["moves"] or "").split()
    first_own = 0 if p["fm"] == "solver" else 1
    steps: List[Dict[str, Any]] = []
    try:
        import chess
    except ImportError:
        return {"id": p["id"], "steps": [], "reason": "python-chess fehlt"}
    board = chess.Board(p["fen"])
    for i, mv in enumerate(moves):
        m = chess.Move.from_uci(mv)
        if m not in board.legal_moves:
            break
        san = board.san(m)
        own = i >= first_own and (i - first_own) % 2 == 0
        item: Dict[str, Any] = {"ply": i, "uci": mv, "san": san, "own": own, "fen": board.fen(), "text": "",
                                "shapes": [{"orig": mv[:2], "dest": mv[2:4], "brush": "green" if own else "blue"}]}
        if own:
            try:
                f = coach.facts_for(p["fen"], moves, i, "")
                item["text"] = _sentence(f, lang)
                item["shapes"] = f.get("shapes") or item["shapes"]
            except Exception as e:  # noqa: BLE001
                _log.debug("Legenden-Text fehlt: %s", e)
                pass
        else:
            item["text"] = ("Der Gegner spielt " + san + ".") if lang == "de" else ("The opponent plays " + san + ".")
        steps.append(item)
        board.push(m)
    return {"id": p["id"], "rating": p["rating"], "themes": (p["themes"] or "").split(),
            "fenStart": p["fen"], "firstOwn": first_own, "steps": steps}


def _sentence(f: Dict[str, Any], lang: str) -> str:
    de = lang == "de"
    best = f.get("bestSan") or f.get("best")
    kinds = {b["k"]: b for b in f.get("best_facts", [])}
    P = coach.ACC_DE if de else {k: "the " + v for k, v in coach.NAME_EN.items()}
    if "mate" in kinds:
        return f"{best} setzt matt." if de else f"{best} is mate."
    if "fork" in kinds:
        tg = (" und " if de else " and ").join(f"{P[t]} auf {s}" if de else f"{P[t]} on {s}"
                                               for t, s in kinds["fork"]["targets"])
        return f"{best} greift {tg} gleichzeitig an – eine Gabel." if de else f"{best} attacks {tg} at once – a fork."
    if "discovered" in kinds:
        b = kinds["discovered"]
        return (f"{best} gibt die Linie frei: {coach.NOM_DE[b['piece']]} auf {b['sq']} greift jetzt an (Abzug)."
                if de else f"{best} opens the line for the piece on {b['sq']} (discovered attack).")
    if "pin" in kinds:
        b = kinds["pin"]
        return (f"{best} fesselt {P[b['piece']]} auf {b['sq']} an den König." if de
                else f"{best} pins {P[b['piece']]} on {b['sq']} to the king.")
    if "capture" in kinds:
        b = kinds["capture"]
        if b.get("free"):
            return f"{best} gewinnt {P[b['piece']]} auf {b['sq']} – er ist ungedeckt." if de else \
                f"{best} wins the undefended piece on {b['sq']}."
        return f"{best} schlägt {P[b['piece']]} auf {b['sq']}." if de else f"{best} takes on {b['sq']}."
    if "check" in kinds:
        return f"{best} mit Schach – der Gegner muss antworten." if de else f"{best} with check forces a reply."
    if "followup" in kinds:
        return f"{best} bereitet {kinds['followup']['san']} vor." if de else f"{best} prepares {kinds['followup']['san']}."
    return f"Der Schlüsselzug ist {best}." if de else f"The key move is {best}."


@router.get("/api/motif/explain")
def motif_explain(puzzle_id: str, lang: str = "de"):
    return explain_puzzle(puzzle_id, lang)


# ---- v183: Motiv-Elo-Entwicklung -------------------------------------------
def _label_de(label: str) -> str:
    for a, b in (("Spiess", "Spieß"), ("Raeumung", "Räumung"), ("Haengende", "Hängende"),
                 ("Roentgen", "Röntgen"), ("Ueber", "Über"), ("fluegel", "flügel"),
                 ("Koenig", "König"), ("Laeufer", "Läufer")):
        label = label.replace(a, b)
    return label


@router.get("/api/motif/history")
def motif_history(days: int = 180, points: int = 48, last: int = 0) -> Dict[str, Any]:
    """Elo je Taktikmotiv: Stand zu Beginn, jetzt und Verlauf.

    Quelle ist rating_history (ein Eintrag je Rating-Aenderung, also je Versuch).
    days: Zeitraum in Tagen. last > 0 (v185): stattdessen je Motiv die letzten
    `last` Aenderungen - Pausen fallen weg, jedes Motiv zeigt seine juengste Entwicklung.
    Stand zu Beginn = letzter Eintrag vor dem Fenster, sonst der erste im Fenster.
    """
    from datetime import datetime, timedelta, timezone
    days = max(7, min(3650, int(days)))
    points = max(8, min(200, int(points)))
    last = max(0, min(500, int(last)))
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    tactical = [(t, lab) for t, lab in db.THEME_CATALOG
                if t not in db.PHASE_THEMES and t not in getattr(db, "META_TOKENS", set())]
    tac_set = {t for t, _ in tactical}
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT key, rating, ts FROM rating_history WHERE kind = 'theme' ORDER BY ts").fetchall()
    allser: Dict[str, List] = {}
    for r in rows:
        if r["key"] in tac_set:
            allser.setdefault(r["key"], []).append((r["ts"], r["rating"]))
    cur = db.get_ratings("theme")
    out = []
    firsts = []
    for tok, lab in tactical:
        full = allser.get(tok, [])
        if last:
            win = full[-last:]
            start = full[-last - 1][1] if len(full) > last else (win[0][1] if win else None)
            pre = full[-last - 1] if len(full) > last else None
        else:
            win = [x for x in full if x[0] >= cutoff]
            prev = [x for x in full if x[0] < cutoff]
            pre = prev[-1] if prev else None
            start = pre[1] if pre else (win[0][1] if win else None)
        now = cur.get(tok, {}).get("rating")
        if now is None and win:
            now = win[-1][1]
        if start is None:
            start = now
        ser = list(win)
        if len(ser) > points:
            step = len(ser) / points
            ser = [ser[int(i * step)] for i in range(points)] + [ser[-1]]
        if pre is not None:
            ser = [pre] + ser
        if ser:
            firsts.append(ser[0][0])
        out.append({"token": tok, "label": _label_de(lab), "n": cur.get(tok, {}).get("n", 0),
                    "changes": len(win),
                    "start": round(start) if start is not None else None,
                    "now": round(now) if now is not None else None,
                    "since": ser[0][0] if ser else None,
                    "series": [[ts, round(v)] for ts, v in ser]})
    # tatsaechlicher Beginn der Daten (nicht "vor 10 Jahren" bei "Alles")
    since = min(firsts) if firsts else cutoff
    eff = since if (last or since > cutoff) else cutoff
    state: Dict[str, float] = {}
    mean_ser: List = []
    for r in rows:
        if r["key"] not in tac_set:
            continue
        state[r["key"]] = r["rating"]
        if r["ts"] >= eff and state:
            mean_ser.append((r["ts"], sum(state.values()) / len(state)))
    if len(mean_ser) > points:
        step = len(mean_ser) / points
        mean_ser = [mean_ser[int(i * step)] for i in range(points)] + [mean_ser[-1]]
    have = [m for m in out if m["now"] is not None]
    mean_now = round(sum(m["now"] for m in have) / len(have)) if have else None
    have_s = [m for m in out if m["start"] is not None]
    mean_start = round(sum(m["start"] for m in have_s) / len(have_s)) if have_s else None
    if mean_ser:
        mean_start = round(mean_ser[0][1])
    return {"days": days, "last": last, "cutoff": eff, "meanNow": mean_now, "meanStart": mean_start,
            "motifs": out, "meanSeries": [[ts, round(v)] for ts, v in mean_ser]}


# ---- v184: empfohlene Puzzle-Staerke (Modus Manuell) -----------------------
REC_LO, REC_HI = 70, 130


@router.get("/api/rec-range")
def rec_range(themes: str = "") -> Dict[str, Any]:
    """Empfohlener Rating-Bereich: Elo der gewaehlten Motive (sonst derselbe Schnitt wie
    die Schwaecheauswertung) -70 ... +130, auf 10 gerundet."""
    from . import utm
    ratings = db.get_ratings()
    toks = [t for t in (themes or "").split(",") if t]
    vals = [ratings[t]["rating"] for t in toks
            if t in ratings and ratings[t].get("kind") == "theme" and ratings[t].get("n", 0) >= db.RELIABLE_N]
    if vals:
        base, src = sum(vals) / len(vals), "motive"
    else:
        base, src = utm._mean_elo(ratings), "schnitt"
    lo = max(400, int(round((base - REC_LO) / 10.0)) * 10)
    hi = min(3000, int(round((base + REC_HI) / 10.0)) * 10)
    return {"lo": lo, "hi": hi, "base": round(base), "source": src, "n": len(vals)}


# ---- v188: Trainingstage fuer den Status-Kalender ---------------------------
@router.get("/api/activity")
def activity(days: int = 400) -> Dict[str, Any]:
    """Anzahl Versuche je Kalendertag (Ortszeit des Rechners), fuer Kalender und Serie."""
    from datetime import datetime, timedelta, timezone
    days = max(1, min(3660, int(days)))
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    with db.get_conn() as conn:
        rows = conn.execute("SELECT ts FROM attempts WHERE ts >= ?", (since,)).fetchall()
    out: Dict[str, int] = {}
    for r in rows:
        try:
            dt = datetime.fromisoformat(str(r[0]))
        except ValueError:
            continue
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        key = dt.astimezone().date().isoformat()
        out[key] = out.get(key, 0) + 1
    return {"days": out, "today": datetime.now().date().isoformat()}
