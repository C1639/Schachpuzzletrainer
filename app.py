"""FastAPI-Backend fuer den Puzzletrainer.

Start:
    uvicorn app:app --reload
Dann http://127.0.0.1:8000 im Browser oeffnen.
"""

import importlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import logging
import threading
from contextlib import asynccontextmanager
from typing import Optional

import fastapi as _fastapi
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend import coach, db, engine, utm


class _Fehlt:
    """Platzhalter fuer ein Zusatzmodul, das in diesem Stand nicht mitgeliefert wird:
    init_db() tut nichts, einen Router gibt es nicht, jeder andere Aufruf antwortet mit 404."""
    router = None

    def __init__(self, name):
        self._name = name

    def __bool__(self):
        return False

    def init_db(self, *args, **kwargs):
        return None

    def __getattr__(self, attr):
        def _nicht_enthalten(*args, **kwargs):
            raise HTTPException(status_code=404,
                                detail="In dieser Version noch nicht enthalten (%s)." % self._name)
        return _nicht_enthalten


def _zusatz(name):
    """Zusatzmodul laden, wenn seine Datei mitgeliefert ist (siehe /api/features)."""
    if importlib.util.find_spec("backend." + name) is None:
        return _Fehlt(name)
    return importlib.import_module("backend." + name)


def _melde(text, exc):
    """Start-Meldung zu einem Zusatzmodul. Fehlt nur seine Datei, ist das kein Fehler."""
    if isinstance(exc, ImportError) and "cannot import name" in str(exc):
        return
    print(text, exc)


calc = _zusatz("calc")
drills = _zusatz("drills")
game_review = _zusatz("game_review")
lichess_api = _zusatz("lichess_api")
minigames = _zusatz("minigames")
partie_motive = _zusatz("partie_motive")
repertoire = _zusatz("repertoire")
tablebase = _zusatz("tablebase")
technique_trainer = _zusatz("technique_trainer")
from backend.paths import ROOT, STATIC_DIR
from backend import security

@asynccontextmanager
async def _lifespan(_app):
    """Start/Ende des Servers (Lifespan statt des veralteten Startup-Events, FastAPI >= 0.93)."""
    _startup()
    try:
        yield
    finally:
        _shutdown()


def _version_tuple(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", v or "0")[:3])


# Aeltere FastAPI (< 0.93) kennt "lifespan" nicht und wuerde es STILL ignorieren -
# dann liefe der Start nie. Darum dort auf die alten Startup-Handler ausweichen.
HAS_LIFESPAN = _version_tuple(getattr(_fastapi, "__version__", "0")) >= (0, 93)
if HAS_LIFESPAN:
    app = FastAPI(title="Puzzletrainer", lifespan=_lifespan)
else:
    print("Hinweis: FastAPI %s ist alt - bitte 'python install.py' ausfuehren "
          "(aktualisiert auf >= 0.93)." % getattr(_fastapi, "__version__", "?"))
    app = FastAPI(title="Puzzletrainer")


# JS/CSS immer neu pruefen lassen (ETag/Last-Modified -> unveraendert = 304).
# Noetig, weil per "import" nachgeladene ES-Module kein ?v= bekommen.
NO_CACHE_PREFIXES = ("/js/", "/css/", "/vendor/")


_log = logging.getLogger("puzzletrainer")


@app.middleware("http")
async def _guard_origin(request, call_next):
    """Code-Pruefung F1/F9: fremde Webseiten duerfen die lokale API nicht benutzen."""
    reason = security.check_request(request.method, request.url.path, request.headers)
    if reason:
        _log.warning("Abgewiesen: %s %s - %s", request.method, request.url.path, reason)
        return JSONResponse({"detail": reason}, status_code=403)
    return await call_next(request)


@app.middleware("http")
async def _no_cache_assets(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(NO_CACHE_PREFIXES):
        response.headers["Cache-Control"] = "no-cache"
    return response


def _init_feature_tables() -> None:
    """Tabellen der Zusatzmodule im AKTIVEN Profil anlegen. Auch nach einem
    Profilwechsel noetig - sonst fehlen drill_attempts, rep_* usw. im neuen Profil
    bis zum naechsten Serverstart."""
    drills.init_db()
    repertoire.init_db()
    lichess_api.init_db()
    calc.init_db()
    technique_trainer.init_db()
    game_review.init_db()
    try:
        r = db.init_error_types()      # v166: Fehlertyp je Fehlversuch (alte einmalig nachtragen)
        if r.get("classified"):
            print(f"Fehlertyp: {r['classified']} Versuche eingestuft"
                  + (f" (Sicherung vorher: {r['backup']})" if r.get("backup") else ""))
    except Exception as e:  # noqa: BLE001
        print("Fehlertyp konnte nicht nachgetragen werden:", e)
    try:
        n = repertoire.sync_review() if repertoire else 0   # Movetrainer-Faecher in den gemeinsamen Planer
        if n:
            print(f"Wiederholungsplaner: {n} Movetrainer-Karten uebernommen")
    except Exception as e:  # noqa: BLE001
        print("Movetrainer-Karten konnten nicht uebernommen werden:", e)


def _startup() -> None:
    db.init_db()
    db.seed_samples()
    _init_feature_tables()
    try:
        n = db.review_seed_if_empty()  # alte offene Fehler einmalig in den Planer
        if n:
            print(f"Wiederholungsplaner: {n} offene Fehler uebernommen")
    except Exception as e:  # noqa: BLE001
        print("Wiederholungsplaner konnte nicht befuellt werden:", e)

    try:
        n = db.index_themes()          # Motivsuche schnell machen (einmalig, dann inkrementell)
        if n:
            print(f"Themen-Index ergaenzt: {n} Puzzles")
    except Exception as e:  # noqa: BLE001
        print("Themen-Index konnte nicht gebaut werden:", e)


def _shutdown() -> None:
    # Stockfish sauber beenden, statt den Prozess beim Neustart haengen zu lassen
    try:
        engine.shutdown()
    except Exception as e:  # noqa: BLE001
        _log.warning("Stockfish beim Beenden: %s", e)
    _gen_stop()        # laufende Generierung: sauber abbrechen, Gefundenes wird gespeichert


if not HAS_LIFESPAN:             # Rueckfall fuer FastAPI < 0.93
    app.add_event_handler("startup", _startup)
    app.add_event_handler("shutdown", _shutdown)


@app.get("/api/next")
def next_puzzle(min_rating: int = 0, max_rating: int = 4000,
                themes: Optional[str] = None, collection: str = "lichess",
                mode: Optional[str] = None, tag: Optional[str] = None,
                gate: bool = True, avoid_days: int = 30, exclude: Optional[str] = None,
                order: Optional[str] = None):
    # order=maia (Vorschau "fehlermaia"): Sammlung aus eigenen Partien in der Reihenfolge Aussetzer,
    # machbar, schwer. Nur ohne Modus, Themen- und Tag-Filter; ohne Maia oder ohne offene Aufgabe
    # laeuft die Auswahl weiter wie bisher.
    if order == "maia" and not mode and not themes and not tag:
        try:
            from backend import maia as _maia
            if _maia.ist_partie_sammlung(collection) and _maia.status().get("vorhanden"):
                try:
                    wahl = _maia.fehler_naechstes(collection, [x for x in (exclude or "").split(",") if x])
                finally:
                    _maia.shutdown()
                puzzle = db.get_puzzle(wahl["id"]) if wahl else None
                if puzzle:
                    puzzle["maia"] = wahl
                    return puzzle
        except Exception:  # noqa: BLE001 - Maia ist ein Zusatz: bei jedem Fehler normale Auswahl
            pass
    if mode == "auto":
        puzzle = db.pick_next_auto(collection)
    elif mode == "challenger":
        puzzle = db.pick_next_challenger(collection)
    else:
        theme_list = [t.strip() for t in themes.split(",")] if themes else []
        skip = [x for x in (exclude or "").split(",") if x]
        puzzle = db.get_random_puzzle(min_rating, max_rating, theme_list, collection,
                                      tag=tag or None, gate=gate,
                                      avoid_days=avoid_days, exclude=skip)
    if not puzzle:
        raise HTTPException(status_code=404, detail="Kein Puzzle fuer diese Auswahl gefunden.")
    return puzzle


@app.get("/api/challenger/status")
def challenger_status(collection: str = "lichess"):
    return db.challenger_status(collection)


@app.get("/api/collections")
def collections():
    return {"collections": db.get_collections()}


@app.get("/api/test/plan")
def test_plan(collection: str = "lichess", min_rating: int = 0, max_rating: int = 4000):
    return {"themes": db.get_test_themes(collection, min_rating, max_rating)}


@app.get("/api/ranks")
def ranks():
    return db.get_rank_overview()


@app.get("/api/mistakes")
def mistakes(collection: Optional[str] = None, open_only: bool = True, limit: int = 100,
             days: int = 90, archived: bool = False):
    """Aktive Fehlerliste (letzte 'days' Tage, max. 200) oder mit archived=true das Archiv."""
    return {"mistakes": db.get_mistakes(collection, limit=limit, only_open=open_only,
                                        days=days, archived=archived),
            **db.mistake_counts(collection, days)}


@app.get("/api/history")
def history(theme: Optional[str] = None, days: int = 180):
    return db.get_history(theme or None, days)


@app.get("/api/profile")
def profile(band: int = 200, days: Optional[int] = None):
    return db.get_difficulty_profile(band, days)


@app.get("/api/consistency")
def consistency(days: Optional[int] = None):
    return db.get_consistency(days=days)


@app.get("/api/correlations")
def correlations(days: Optional[int] = None):
    return db.get_correlations(days=days)


@app.get("/api/exam/status")
def exam_status():
    return db.get_exam_status()


@app.get("/api/exam/puzzles")
def exam_puzzles(level: int, collection: str = "lichess", hart: int = 0):
    st = db.get_exam_status()
    lvl = next((l for l in st["levels"] if l["level"] == level), None)
    if not lvl:
        raise HTTPException(status_code=400, detail="Unbekannte Stufe.")
    if not lvl["unlocked"]:
        raise HTTPException(status_code=403, detail="Diese Stufe ist noch nicht freigeschaltet.")
    puzzles = db.get_exam_puzzles(level, collection=collection, hart=bool(hart))
    if len(puzzles) < 5:
        raise HTTPException(status_code=404,
                            detail=f"Zu wenige Puzzles um {level} Elo in dieser Datenbank.")
    return {"level": level, "puzzles": puzzles, "total": st["total"],
            "maxMistakes": st["maxMistakes"], "hart": bool(hart)}


class ExamResultIn(BaseModel):
    level: int
    correct: int
    mistakes: int
    total: int
    passed: bool
    runRef: str = ""


@app.post("/api/exam/result")
def exam_result(res: ExamResultIn):
    return db.save_exam(res.level, res.correct, res.mistakes, res.total, res.passed,
                        res.runRef)


@app.get("/api/run")
def run_report(ref: str):
    """Bericht zu einem Test/einer Pruefung (ref = runRef aus test/runs bzw. exam/last)."""
    rep = db.get_run_report(ref)
    if not rep:
        raise HTTPException(status_code=404,
                            detail="Zu diesem Lauf gibt es keine zugeordneten Versuche "
                                   "(Laeufe vor v149 haben keine Zuordnung).")
    return rep


class TestRunIn(BaseModel):
    kind: str = "weakness"
    target: Optional[int] = None
    results: list = []
    runRef: str = ""


@app.post("/api/test/run")
def test_run(run: TestRunIn):
    rid = db.save_test_run(run.kind, run.target, run.results, run.runRef)
    return {"ok": True, "id": rid}


@app.get("/api/test/runs")
def test_runs(limit: int = 20):
    return {"runs": db.get_test_runs(limit)}


@app.get("/api/exam/last-result")
def exam_last_result():
    return db.get_last_exam() or {}


@app.get("/api/detail")
def error_detail(motif: Optional[str] = None, days: Optional[int] = None, limit: int = 1000):
    return db.get_error_detail(motif, days, limit)


@app.get("/api/findings")
def findings(days: Optional[int] = None):
    return db.get_findings(days)


@app.get("/api/today")
def today():
    return db.get_today()


@app.get("/api/mastery")
def mastery(min_n: int = 5, days: Optional[int] = None):
    return db.get_mastery(min_n, days)


@app.get("/api/speed-norm")
def speed_norm():
    """Norm-Loesezeit je 200er-Band - Tempo-Referenz fuer Test/Pruefung."""
    return db.speed_norm()


@app.get("/api/puzzle/{puzzle_id}")
def puzzle_by_id(puzzle_id: str):
    p = db.get_puzzle(puzzle_id)
    if not p:
        raise HTTPException(status_code=404, detail="Puzzle nicht gefunden.")
    return p


@app.get("/api/metalabels")
def metalabels():
    return db.get_metalabel_stats()


@app.get("/api/report")
def report(scope: str = "all", recent: int = 100, baseline: Optional[str] = None):
    return db.build_report(scope, recent, baseline)


@app.get("/api/report/snapshots")
def report_snapshots():
    return db.list_report_snapshots()


@app.get("/api/report/snapshot/{snap_id}")
def report_snapshot(snap_id: int):
    snap = db.get_report_snapshot(snap_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="Snapshot nicht gefunden.")
    return snap


@app.post("/api/report/snapshot")
def report_snapshot_create(label: str = ""):
    return db.save_report_snapshot(label=label, scope="all", kind="manual")


@app.get("/api/profiles")
def profiles():
    return {"profiles": db.list_profiles(), "active": db.ACTIVE_PROFILE,
            "split": db.split_mode()}


class ProfileIn(BaseModel):
    name: str


@app.post("/api/profile")
def switch_profile(p: ProfileIn):
    if not db.split_mode():
        raise HTTPException(
            status_code=400,
            detail="Profile brauchen den getrennten Bestand "
                   "(puzzles.db + profiles/ im Projektordner).")
    with db.PROFILE_LOCK:                 # F5: kein Versuch landet mitten im Wechsel
        active = db.set_profile(p.name)
        _init_feature_tables()
    return {"active": active}


@app.get("/api/repeat-stats")
def repeat_stats():
    return db.get_repeat_stats()


@app.get("/api/levels")
def levels():
    return db.get_levels()


@app.get("/api/sicherheit")
def sicherheit():
    """Sicherheit der Motiv-Elo als Segmente (nur Anzeige)."""
    return db.get_sicherheit()


@app.get("/api/tags")
def tags(collection: str = "lichess"):
    return {"tags": db.get_collection_tags(collection)}


# --- Puzzles aus eigenen Partien (Generator) --------------------------------
# v166: Der Generator laeuft als EIGENER PROZESS (backend/gen_worker.py). Als Thread im
# Server konnte er den Server waehrend des Laufs blockieren; am Ende kam dann im Dialog
# keine Meldung. Abbruch per "stop" auf stdin - bereits gefundene Puzzles bleiben.
GEN_STATE = {"running": False, "log": [], "count": None, "error": None, "stopping": False,
             "stopped": False, "started": None, "finished": None, "kind": None}
GEN_LOG_MAX = 1500
GEN_CMD = [sys.executable, "-u", "-m", "backend.gen_worker"]     # im Selbsttest ersetzbar
_GEN = {"proc": None, "lock": threading.Lock()}


def _now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def _gen_log(line: str) -> None:
    log = GEN_STATE["log"]
    if line.startswith("@@P ") and log and log[-1].startswith("@@P "):
        log[-1] = line                      # nur den letzten Fortschritt behalten
    else:
        log.append(line)
        if len(log) > GEN_LOG_MAX:
            del log[: len(log) - GEN_LOG_MAX]


def _gen_start(job: dict) -> None:
    with _GEN["lock"]:
        if GEN_STATE["running"]:
            raise HTTPException(status_code=409, detail="Es laeuft bereits eine Generierung.")
        GEN_STATE.update(running=True, log=[], count=None, error=None, stopping=False,
                         stopped=False, started=_now_iso(), finished=None, kind=job.get("kind"))
        env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
        flags = 0x08000000 if sys.platform == "win32" else 0      # CREATE_NO_WINDOW
        try:
            proc = subprocess.Popen(
                list(GEN_CMD), cwd=str(ROOT),
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True, encoding="utf-8", errors="replace", bufsize=1, env=env,
                creationflags=flags)
            proc.stdin.write(json.dumps(job) + "\n")
            proc.stdin.flush()
        except Exception as e:  # noqa: BLE001
            GEN_STATE.update(running=False, error=f"Generator konnte nicht starten: {e}",
                             finished=_now_iso())
            raise HTTPException(status_code=500, detail=GEN_STATE["error"]) from e
        _GEN["proc"] = proc
    threading.Thread(target=_gen_reader, args=(proc,), daemon=True).start()


GEN_EXIT_WAIT = 10.0    # Sekunden, die der Arbeitsprozess nach "@@R"/"@@E" zum Beenden hat


def _gen_reader(proc) -> None:
    """Liest das Protokoll des Generators.

    Code-Pruefung F3: Fertig ist der Lauf mit der Ergebniszeile ("@@R"/"@@E"), nicht
    erst, wenn die Leitung zugeht. Haelt ein haengengebliebenes Stockfish die Leitung
    offen, blieb der Dialog sonst fuer immer auf "laeuft". Danach bekommt der Prozess
    GEN_EXIT_WAIT Sekunden, sonst wird er beendet."""
    result, final = None, False
    try:
        for raw in proc.stdout:
            line = raw.rstrip("\r\n")
            if not line:
                continue
            if line.startswith("@@R "):
                try:
                    result = json.loads(line[4:])
                except ValueError:
                    result = {}
                final = True
                break
            if line.startswith("@@E "):
                GEN_STATE["error"] = line[4:] or "Unbekannter Fehler"
                final = True
                break
            _gen_log(line)
    except Exception as e:  # noqa: BLE001
        GEN_STATE["error"] = GEN_STATE["error"] or f"Verbindung zum Generator verloren: {e}"
    if result is not None:
        GEN_STATE["count"] = result.get("count")
        GEN_STATE["stopped"] = bool(result.get("stopped"))
    with _GEN["lock"]:                    # Dialog sofort auf "fertig"
        _GEN["proc"] = None
        GEN_STATE.update(running=False, stopping=False, finished=_now_iso())
    rc = None
    try:
        rc = proc.wait(timeout=GEN_EXIT_WAIT)
    except subprocess.TimeoutExpired:
        _log.warning("Generator beendet sich nicht von selbst - wird beendet.")
        proc.kill()
        try:
            rc = proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            _log.warning("Generator-Prozess reagiert nicht auf kill().")
    if not final and not GEN_STATE["error"]:
        GEN_STATE["error"] = ("Generator unerwartet beendet (Code %s) - Ausgabe siehe Protokoll."
                              % rc)
    for stream in (proc.stdin, proc.stdout):
        try:
            stream.close()
        except Exception:  # noqa: BLE001 - Leitung ist schon zu
            _log.debug("Generator-Leitung war schon geschlossen")


def _gen_stop(force: bool = False) -> bool:
    proc = _GEN["proc"]
    if proc is None or proc.poll() is not None:
        return False
    if force:
        proc.kill()
        _gen_log("Generator hart beendet - die laufende Partie ist verloren.")
        return True
    try:
        proc.stdin.write("stop\n")
        proc.stdin.flush()
    except Exception:  # noqa: BLE001
        proc.terminate()
    GEN_STATE["stopping"] = True
    _gen_log("Abbruch angefordert - bisher gefundene Puzzles werden gespeichert ...")
    return True


def _engine_for_job(requested: str) -> str:
    """Code-Pruefung F1: Stockfish-Pfad fuer Generator und Partie-Motive.

    Leer = der hinterlegte Pfad (engine_settings.json). Ein neuer Pfad wird nur
    angenommen, wenn es eine vorhandene Datei namens stockfish* ist; er wird dann
    hinterlegt, damit alle Bereiche dieselbe Engine benutzen."""
    saved = (engine.load_settings().get("path") or "").strip()
    want = (requested or "").strip().strip('"') or saved
    err = security.valid_engine_path(want)
    if err:
        raise HTTPException(status_code=400, detail=err)
    if want != saved:
        engine.save_settings(path=want)
    return want


class GenIn(BaseModel):
    engine: str = ""
    name: str = "MeineFehler"
    user: str = ""
    pgn: str = ""
    perf: str = ""
    rated: bool = False
    maxGames: int = 20
    depth: int = 16
    depthSlow: int = 20
    minMoves: int = 1
    maxPuzzles: int = 200
    mode: str = "tactics"
    includeFound: bool = True
    skipKnown: bool = True            # v166: schon analysierte Partien ueberspringen
    motive: bool = False              # v191: danach Partie-Motive erfassen
    motiveExact: bool = True          # analytisch (Grenzfaelle tief nachrechnen) statt grob
    motiveAnalytisch: int = 30        # ... fuer die neuesten N Partien


@app.post("/api/generate")
def api_generate(cfg: GenIn):
    if not cfg.user and not cfg.pgn:
        raise HTTPException(status_code=400, detail="Benutzername (oder PGN) noetig.")
    # F1: PGN kommt aus dem Dialog nur als Text, nie als Dateipfad auf dem Server
    job = {"kind": "generate", **cfg.dict(), "engine": _engine_for_job(cfg.engine),
           "pgnTextOnly": True}
    _gen_start(job)
    return {"ok": True}


class QuietIn(BaseModel):
    engine: str = ""
    name: str
    user: str = ""
    perf: str = ""
    rated: bool = False
    maxGames: int = 30
    depth: int = 14


@app.post("/api/generate/quiet")
def api_generate_quiet(cfg: QuietIn):
    """Nur Vergleichsstellungen fuer "Ist hier was?" aus deinen Partien holen
    (vorhandene Sammlung, Puzzles bleiben). Gleicher Status wie /api/generate."""
    if not cfg.user or not cfg.name or cfg.name == "lichess":
        raise HTTPException(status_code=400,
                            detail="Lichess-Name und eigene Sammlung noetig.")
    job = {"kind": "quiet", **cfg.dict(), "engine": _engine_for_job(cfg.engine),
           "maxGames": max(1, min(300, cfg.maxGames)),
           "depth": max(8, min(24, cfg.depth))}
    _gen_start(job)
    return {"ok": True}


@app.post("/api/generate/cancel")
def api_generate_cancel(force: bool = False):
    """Laufende Generierung abbrechen. Ohne force: die aktuelle Partie wird verworfen,
    alles davor ist schon gespeichert. force=true beendet den Prozess sofort."""
    return {"ok": _gen_stop(force=force), "running": GEN_STATE["running"]}


class MotiveIn(BaseModel):
    engine: str = ""
    user: str = ""
    perf: str = ""
    rated: bool = True
    maxGames: int = 0                 # 0 = alle gespeicherten Partien
    depth: int = 16
    motiveExact: bool = True
    motiveAnalytisch: int = 30
    quelle: str = "gespeichert"       # "gespeichert" (ohne Lichess-Abruf) oder "lichess"


@app.post("/api/partie-motive/start")
def api_partie_motive_start(cfg: MotiveIn):
    """v191: Partie-Motive erfassen - laeuft im Generator-Prozess, gleicher Status wie
    /api/generate (Fortschritt, Abbrechen, Protokoll im Dialog)."""
    if cfg.quelle == "lichess" and not cfg.user:
        raise HTTPException(status_code=400, detail="Lichess-Name noetig.")
    job = {"kind": "motive", **cfg.dict(), "engine": _engine_for_job(cfg.engine),
           "maxGames": max(0, min(500, cfg.maxGames)),
           "motiveDepth": max(10, min(24, cfg.depth)),
           "motiveAnalytisch": max(0, min(500, cfg.motiveAnalytisch))}
    _gen_start(job)
    return {"ok": True}


@app.get("/api/partie-motive")
def api_partie_motive():
    """v191: Karte "Partie gegen Puzzle" - Momente je Art und je Motiv, Puzzle-Elo."""
    return partie_motive.summary()


@app.get("/api/partie-motive/offen")
def api_partie_motive_offen():
    """v191: gespeicherte Partien ohne erfasste Motive (fuer "nach-erfassen")."""
    return partie_motive.open_count()


@app.get("/api/generate/status")
def api_generate_status():
    return GEN_STATE


# --- Partie-Durchgang (v166) ---------------------------------------------------
@app.get("/api/games/list")
def games_list(limit: int = 100):
    return {"games": game_review.list_games(limit), "labels": game_review.KIND_LABELS}


@app.get("/api/games/review/{game_id}")
def games_review(game_id: int):
    g = game_review.get_game(game_id)
    if not g:
        raise HTTPException(status_code=404, detail="Partie nicht gefunden.")
    return g


@app.delete("/api/games/review/{game_id}")
def games_review_delete(game_id: int):
    return {"ok": game_review.delete_game(game_id)}


# --- H1: Partie-Puzzles nachtraeglich Sammlungen zuordnen (v166) --------------
@app.get("/api/collection/puzzles")
def collection_puzzles(collection: str, tag: str = "", limit: int = 500):
    try:
        return game_review.list_collection_puzzles(collection, tag, max(1, min(2000, limit)))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


class MoveIn(BaseModel):
    ids: list
    target: str
    action: str = "move"        # move | copy  ("copy" als Feldname wuerde BaseModel.copy verdecken)


@app.post("/api/collection/move")
def collection_move(body: MoveIn):
    try:
        return game_review.move_puzzles(body.ids, body.target, copy=body.action == "copy")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


class RenameIn(BaseModel):
    old: str
    new: str


@app.post("/api/collection/rename")
def collection_rename(body: RenameIn):
    try:
        return game_review.rename_collection(body.old, body.new)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@app.delete("/api/collection")
def collection_delete(name: str, confirm: str = ""):
    """v168: Sammlung aus eigenen Partien loeschen. confirm muss den Namen wiederholen."""
    if confirm != name:
        raise HTTPException(status_code=400, detail="Zum Loeschen den Namen bestaetigen.")
    try:
        return game_review.delete_collection(name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


# --- Coach-Text (v166) ----------------------------------------------------------
@app.get("/api/coach")
def coach_text(attempt_id: int, lang: str = "de", llm: bool = True):
    """Erklaerung zu einem Fehlversuch: Text + Pfeile. Regelbasiert, optional per LLM umformuliert."""
    return coach.explain_attempt(attempt_id, lang="en" if lang == "en" else "de", use_llm=llm)


class CoachSettingsIn(BaseModel):
    provider: Optional[str] = None      # off | ollama | anthropic
    model: Optional[str] = None
    url: Optional[str] = None
    key: Optional[str] = None           # wird gespeichert, nie zurueckgegeben


@app.get("/api/coach/settings")
def coach_settings():
    return coach.llm_settings()


@app.post("/api/coach/settings")
def coach_settings_save(body: CoachSettingsIn):
    try:
        return coach.save_llm_settings(body.provider, body.model, body.url, body.key)
    except ValueError as e:                  # F8: Adresse nicht lokal
        raise HTTPException(status_code=400, detail=str(e)) from e


# --- Fehlertyp + Fehlerprofil (v166) ------------------------------------------
@app.get("/api/errors/profile")
def errors_profile(days: int = 90, top: int = 3):
    return db.get_error_profile(days=days, top=max(1, min(10, top)))


@app.get("/api/errors/types")
def errors_types(days: int = 30, weeks: int = 12):
    return db.get_error_types(days=days, weeks=weeks)


class AttemptIn(BaseModel):
    puzzle_id: str
    correct: bool
    mistakes: int = 0
    wrongMoves: str = ""
    revealed: bool = False
    ms: int = 0
    features: str = ""
    failedPly: int = -1
    glyph: str = ""
    trace: str = ""
    side: str = ""
    solverMoves: int = 0
    captureVersion: int = 0
    attemptType: str = ""        # new | repeat | test | exam (neu/Wdh. prueft das Backend)
    timeStatus: str = ""         # normal | interrupted | missing
    timeOverLimit: bool = False  # ms ist bei 120 s gekappt, das hier sagt "war laenger"
    primaryTheme: str = ""       # Zielmotiv im Schwaechen-Test
    runRef: str = ""             # Kennung des Tests/der Pruefung (Laufbericht)
    clientId: str = ""           # F2: Kennung aus dem Browser - doppelt gesendet zaehlt einmal
    profile: str = ""            # F5: Profil, in dem der Versuch entstand (leer = aktives)


@app.post("/api/attempt")
def post_attempt(attempt: AttemptIn):
    """Versuch speichern. Code-Pruefung F2/F5: mit clientId wird ein erneut gesendeter
    Versuch erkannt (gleiche Antwort, keine zweite Wertung). Mit profile wird ein Versuch
    abgewiesen (409), wenn inzwischen ein anderes Profil aktiv ist - der Browser behaelt
    ihn dann in seiner Warteschlange."""
    with db.PROFILE_LOCK:
        if attempt.profile and attempt.profile != db.ACTIVE_PROFILE:
            raise HTTPException(status_code=409,
                                detail="Versuch gehoert zu Profil %s, aktiv ist %s."
                                       % (attempt.profile, db.ACTIVE_PROFILE))
        cid = (attempt.clientId or "").strip()[:64]
        if cid:
            known = db.attempt_client_get(cid)
            if known is not None:
                return dict(known, duplicate=True)
        out = _post_attempt(attempt)
        if cid:
            db.attempt_client_put(cid, out)
        return out


def _post_attempt(attempt: AttemptIn) -> dict:
    res = db.record_attempt(attempt.puzzle_id, attempt.correct, mistakes=attempt.mistakes,
                            wrong_moves=attempt.wrongMoves, revealed=attempt.revealed,
                            ms=attempt.ms, features=attempt.features,
                            failed_ply=attempt.failedPly, glyph=attempt.glyph,
                            trace=attempt.trace, side=attempt.side,
                            solver_moves=attempt.solverMoves,
                            capture_version=attempt.captureVersion,
                            attempt_type=attempt.attemptType, time_status=attempt.timeStatus,
                            over_limit=attempt.timeOverLimit,
                            primary_theme=attempt.primaryTheme,
                            run_ref=attempt.runRef)
    error_type = None
    if res and res.get("attemptId") and not attempt.correct:
        try:
            error_type = db.set_error_type(res["attemptId"])
        except Exception as e:  # noqa: BLE001 - darf das Speichern nie blockieren
            _log.warning("Fehlertyp nicht gesetzt: %s", e)
    elif res and res.get("attemptId"):
        try:
            db.set_error_type(res["attemptId"])     # richtig -> leerer Typ (nicht NULL)
        except Exception as e:  # noqa: BLE001
            _log.warning("Fehlertyp (leer) nicht gesetzt: %s", e)
    review = None
    if res and res.get("rating") is not None:
        try:
            review = db.review_after_attempt(
                attempt.puzzle_id, attempt.correct, ms=attempt.ms, revealed=attempt.revealed,
                mistakes=attempt.mistakes, rating=res["rating"], time_status=attempt.timeStatus)
        except Exception as e:  # noqa: BLE001 - Planer darf das Speichern nie blockieren
            _log.warning("Planer nach Versuch: %s", e)
    return {"ok": True, "changes": (res or {}).get("changes", []),
            "attemptType": (res or {}).get("attemptType", ""), "review": review,
            "attemptId": (res or {}).get("attemptId"), "errorType": error_type,
            "errorLabel": db.ERROR_LABELS.get(error_type or "", "")}


# --- Wiederholungsplaner -----------------------------------------------------
class ReviewGradeIn(BaseModel):
    kind: str
    ref: str
    grade: str                  # again | hard | good | easy
    create: bool = True


@app.get("/api/review/summary")
def review_summary():
    return db.review.summary()


@app.get("/api/review/next")
def review_next(collection: str = "lichess"):
    p = db.review_next_puzzle(collection)
    if not p:
        raise HTTPException(status_code=404, detail="Heute ist nichts mehr faellig.")
    return p


@app.get("/api/review/items")
def review_items(kind: Optional[str] = None, limit: int = 200):
    return {"items": db.review.list_items(kind, limit)}


@app.post("/api/review/grade")
def review_grade(body: ReviewGradeIn):
    try:
        return db.review.apply_grade(body.kind, body.ref, body.grade, create=body.create,
                                     source="manuell") or {}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


class ReviewSuspendIn(BaseModel):
    kind: str
    ref: str
    suspended: bool = True


@app.post("/api/review/suspend")
def review_suspend(body: ReviewSuspendIn):
    return {"ok": db.review.set_suspended(body.kind, body.ref, body.suspended)}


class ReviewImportIn(BaseModel):
    kind: str = "opening_line"
    items: list = []            # [{ref, due (ms seit 1970), box}] aus localStorage


@app.post("/api/review/import")
def review_import(body: ReviewImportIn):
    """Einmalige Uebernahme aus dem Browser (Eroeffnungs-Lernen lag in localStorage)."""
    from datetime import datetime, timezone
    added = 0
    for it in body.items:
        ref = str(it.get("ref") or "").strip()
        if not ref:
            continue
        due = None
        if it.get("due"):
            try:
                due = datetime.fromtimestamp(float(it["due"]) / 1000.0, tz=timezone.utc)
            except (TypeError, ValueError, OSError):
                due = None
        try:
            added += db.review.add_item(body.kind, ref[:200], due=due, source="browser")
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
    return {"added": added}


# --- Transfer: kommt das Training in Partien an? (F4) ---------------------------
@app.get("/api/transfer")
def transfer(weeks: int = 26, refresh: bool = False, user: Optional[str] = None):
    return lichess_api.transfer(user, weeks, force=refresh)


class LichessUserIn(BaseModel):
    user: str


@app.post("/api/settings/lichess-user")
def set_lichess_user(body: LichessUserIn):
    engine.save_settings(user=body.user)
    return {"user": body.user.strip()}


@app.get("/api/games/motifs")
def game_motifs():
    """Partie-Trefferquote je Motiv neben der Puzzle-Elo (F2)."""
    return db.get_game_motifs()


# --- Tablebase: lokal (Syzygy) oder online --------------------------------------
@app.get("/api/tablebase/status")
def tablebase_status():
    return tablebase.status()


@app.get("/api/tablebase/probe")
def tablebase_probe(fen: str):
    """Lokal, falls Syzygy eingerichtet. 404 heisst: online fragen (Frontend-Rueckfall)."""
    try:
        res = tablebase.probe(fen)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Ungueltige FEN.") from exc
    if res is None:
        raise HTTPException(status_code=404, detail="Lokal nicht verfuegbar.")
    return res


# --- Woodpecker ----------------------------------------------------------------
class WoodpeckerIn(BaseModel):
    source: str = "auswahl"     # auswahl | fehler | import
    name: str
    size: int = 150
    minRating: int = 0
    maxRating: int = 4000
    themes: list = []
    collection: Optional[str] = "lichess"
    seed: Optional[int] = None
    excludeSeen: bool = True


@app.get("/api/wp/sets")
def wp_sets():
    return {"sets": db.wp_list(), "targetDays": db.WP_TARGET_DAYS}


@app.post("/api/wp/sets")
def wp_create(body: WoodpeckerIn):
    try:
        if body.source == "fehler":
            return db.wp_create_from_mistakes(body.name, body.size, body.collection)
        if body.source == "import":
            if not body.collection:
                raise ValueError("Fuer ein importiertes Set die Sammlung angeben.")
            return db.wp_create_from_collection(body.name, body.collection, body.size)
        return db.wp_create_selection(body.name, body.size, body.minRating, body.maxRating,
                                      body.themes, body.collection or "lichess", body.seed,
                                      body.excludeSeen)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@app.get("/api/wp/sets/{set_id}")
def wp_get(set_id: int):
    st = db.wp_status(set_id)
    if not st:
        raise HTTPException(status_code=404, detail="Set nicht gefunden.")
    return st


@app.post("/api/wp/sets/{set_id}/cycle")
def wp_cycle(set_id: int):
    try:
        return db.wp_start_cycle(set_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Set nicht gefunden.") from exc
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@app.get("/api/wp/sets/{set_id}/next")
def wp_next(set_id: int):
    try:
        return db.wp_next(set_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@app.delete("/api/wp/sets/{set_id}")
def wp_delete(set_id: int):
    return {"ok": db.wp_delete(set_id)}


@app.get("/api/stats")
def stats(days: int = 30):
    return db.get_stats(days)


@app.get("/api/themes")
def themes():
    return {"themes": db.get_theme_catalog()}


@app.get("/api/radar")
def radar(days: int = 30):
    return db.get_radar(days)


@app.get("/api/emotes")
def emotes():
    """Listet die Bilder/Toene in static/emotes/ auf.

    Konvention: Dateiname beginnt mit "shock" -> erschrockene Variante,
    alles andere zaehlt als Spott ("taunt"). Bilder: png/gif/webp/jpg/svg,
    Toene: mp3/ogg/wav (jeweils die erste passende Datei wird genutzt).
    """
    folder = STATIC_DIR / "emotes"
    out = {"taunt": [], "shock": [], "sounds": {}}
    if folder.is_dir():
        for f in sorted(folder.iterdir()):
            if not f.is_file():
                continue
            name = f.name.lower()
            kind = "shock" if name.startswith("shock") else "taunt"
            if name.endswith((".png", ".gif", ".webp", ".jpg", ".jpeg", ".svg")):
                out[kind].append("/emotes/" + f.name)
            elif name.endswith((".mp3", ".ogg", ".wav")):
                out["sounds"].setdefault(kind, "/emotes/" + f.name)
    return out


# Cache-Version automatisch: "?v=..." an /js/- und /css/-Dateien wird beim
# Ausliefern durch den juengsten Aenderungszeitpunkt ersetzt. Kein manuelles
# Hochzaehlen mehr - geaenderte Dateien laedt der Browser von selbst neu.
_ASSET_VERSION = re.compile(r'(\.(?:js|css))\?v=[^"\']*')


def _asset_version() -> str:
    newest = 0.0
    for sub in ("js", "css"):
        for f in (STATIC_DIR / sub).iterdir():
            if f.is_file():
                newest = max(newest, f.stat().st_mtime)
    return str(int(newest))


@app.get("/")
def index():
    html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
    ver = _asset_version()
    html = _ASSET_VERSION.sub(lambda m: m.group(1) + "?v=" + ver, html)
    # Assets 1: ohne die Datei online_inhalte.txt nur frei lizenzierte, lokale Figuren und Toene
    online = "true" if (ROOT / "online_inhalte.txt").exists() else "false"
    html = html.replace("<head>", "<head>\n  <script>window.__PT_ONLINE = %s;</script>" % online, 1)
    ohne = " ".join("ohne-" + k for k, da in sorted(_features().items()) if not da)
    if ohne:
        html = html.replace("<html", '<html class="%s"' % ohne, 1)
    return HTMLResponse(html, headers={"Cache-Control": "no-cache"})


# --- UTM (Ultimativer Trainingsmodus) ---

@app.get("/api/utm/next")
def utm_next_ep(collection: str = "lichess", mess: int = 0):
    # mess=1 (Vorschau "mess"): im Fokus etwa jedes fuenfte Puzzle als Messpuzzle fuer einen
    # Schwaeche-Kandidaten (backend/weakness.py). Gibt es keinen, laeuft alles wie bisher.
    puzzle = None
    if mess:
        try:
            import random as _random
            from backend import weakness as _weakness
            if _random.random() < _weakness.MESS_ANTEIL:
                puzzle = utm.pick_mess(collection)
        except Exception:  # noqa: BLE001 - Messpuzzles sind ein Zusatz
            puzzle = None
    if not puzzle:
        puzzle = utm.pick_next(collection)
    if not puzzle:
        raise HTTPException(status_code=404, detail="Kein UTM-Puzzle gefunden.")
    return puzzle


@app.get("/api/utm/status")
def utm_status_ep(collection: str = "lichess"):
    return utm.status(collection)


@app.get("/api/utm/report")
def utm_report_ep(collection: str = "lichess"):
    return utm.build_report(collection)


@app.get("/api/weakness")
def weakness_ep(days: int = 0):
    """Motive 'gegen normal' (backend/weakness.py) fuer Schwaechen-Liste und Motiv-Tabelle."""
    from backend import weakness
    return weakness.report(max(0, int(days or 0)))


@app.get("/api/dev/rechnung")
def dev_rechnung(collection: str = "lichess"):
    """Entwickler-Ansicht: Formeln, Konstanten und Zwischenwerte (nur lesend)."""
    if importlib.util.find_spec("backend.dev_explain") is None:
        raise HTTPException(status_code=404, detail="Entwickler-Ansicht ist nicht enthalten.")
    from backend import dev_explain
    return dev_explain.build(collection)
# --- Ende UTM ---

for _m in (drills, repertoire, minigames, calc, technique_trainer):
    if _m.router is not None:
        app.include_router(_m.router)
try:                                       # v176: Taktik-Legende + Motiv-Leiter
    from backend import legend as _legend
    app.include_router(_legend.router)
except Exception as _e:  # noqa: BLE001
    _melde("Legende nicht geladen:", _e)
try:                                       # Stockfish aktualisieren (offizielle GitHub-Releases)
    from backend import engine_update as _engine_update
    app.include_router(_engine_update.router)
except Exception as _e:  # noqa: BLE001
    _melde("Stockfish-Update nicht geladen:", _e)
try:                                       # Lichess-Versuche, getrennt vom Trainer
    from backend import lichess_account as _lichess_account
    app.include_router(_lichess_account.router)
except Exception as _e:  # noqa: BLE001
    _melde("Lichess-Konto nicht geladen:", _e)

try:                                       # Partien 1: Zug-Auswertung, Zusatzdaten
    from backend import partie_api as _partie_api
    app.include_router(_partie_api.router)
except Exception as _e:  # noqa: BLE001
    _melde("Partie-Auswertung nicht geladen:", _e)

try:                                       # Maia-1 ueber lc0 (optionaler Zusatz, 27.12.2026)
    from backend import maia as _maia
    app.include_router(_maia.router)
except Exception as _e:  # noqa: BLE001
    _melde("Maia nicht geladen:", _e)

try:                                       # Kurs-PGN im Movetrainer (Vorschau)
    from backend import kurs as _kurs
    app.include_router(_kurs.router)
except Exception as _e:  # noqa: BLE001
    _melde("Kurs-Import nicht geladen:", _e)

try:                                       # chess.com-Partien fuer den Partien-Analyser (Vorschau, 29.12.2026)
    from backend import chesscom as _chesscom
    if _chesscom.router is not None:
        app.include_router(_chesscom.router)
except Exception as _e:  # noqa: BLE001
    _melde("chess.com-Abruf nicht geladen:", _e)

try:                                       # Bericht der Langzeitauswertung: was dahinter steckt (Vorschau, 28.12.2026)
    from backend import bericht_befunde as _bericht_befunde
    app.include_router(_bericht_befunde.router)
except Exception as _e:  # noqa: BLE001
    _melde("Bericht-Befunde nicht geladen:", _e)

# Was dieser Stand mitbringt. Fehlt ein Zusatzmodul, blendet die Oberflaeche seine
# Einstiege aus (Klassen "ohne-<name>" an <html>, Regeln in css/features.css).
ZUSATZ = {
    "minigames": ("minigames", "calc", "technique_trainer"),
    "movetrainer": ("repertoire",),
    "partien": ("generate_puzzles", "game_review", "partie_motive", "partie_api"),
    "maia": ("maia",),
    "dev": ("dev_explain",),
}
# Teile, deren Code schon mitkommt (andere Teile brauchen ihn), die aber noch nicht freigegeben sind
NOCH_NICHT_FREI = ("coachki",)


def _features() -> dict:
    out = {name: all(importlib.util.find_spec("backend." + m) is not None for m in mods)
           for name, mods in ZUSATZ.items()}
    out.update({name: False for name in NOCH_NICHT_FREI})
    return out


@app.get("/api/version")
def api_version():
    """Stand dieses Pakets (Datei VERSION im Projektordner)."""
    try:
        return {"version": (ROOT / "VERSION").read_text(encoding="utf-8").strip()}
    except OSError:
        return {"version": ""}


@app.get("/api/features")
def api_features():
    """Welche Zusatzmodule in diesem Stand enthalten sind."""
    return _features()


app.mount("/", StaticFiles(directory=STATIC_DIR), name="static")
