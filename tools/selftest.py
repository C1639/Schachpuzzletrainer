"""Selbsttest fuer Puzzletrainer - prueft Backend und Auslieferung ohne Browser.

Arbeitet AUSSCHLIESSLICH in einem temporaeren Ordner mit erfundenen Puzzles.
Deine puzzles.db, profiles/ und trainer.db werden weder gelesen noch veraendert.

Mit DEMSELBEN Python starten, das auch uvicorn startet:

    python tools/selftest.py            # alles (dauert wenige Sekunden)
    python tools/selftest.py --schnell  # ohne Endpunkt-Rundlauf

Geprueft wird:
  1. Auslieferung: Routen registriert, StaticFiles-Mount am Ende, alle in
     index.html verlinkten JS/CSS-Dateien vorhanden, Cache-Version wird gesetzt.
  2. Beide Datenmodi (alte trainer.db und puzzles.db + profiles/):
     Start, Import, Puzzle-Auswahl, Versuch speichern.
  3. Elo-Regeln: Pruefung ohne Elo, Wiederholung halb, Mehrfachmotiv geteilt,
     Neuberechnung reproduzierbar und mit Original-Zeitstempeln.
  4. Rundlauf ueber alle Auswertungs-Endpunkte mit verschiedenen Zeitraeumen.
  5. Neue Funktionen: Laufbericht, Planer, Woodpecker, Katalog, Quiz/Leiter,
     Partie-Motive, Transfer, /api/puzzle, Tempo-Norm, no-cache,
     Variante ansagen, Movetrainer -> Planer.
  6. Movetrainer/Minigames/Tagger/Techniken/Kalkulation (nur mit python-chess).
  7. JS-Syntax per "node --check" (nur wenn Node installiert ist).

Exit-Code 0 = alles gruen. Python 3.8-kompatibel.
"""

import csv
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path

def _conda_dlls():
    """Anaconda unter Windows ohne 'conda activate': die SSL-DLLs liegen in
    <anaconda>\\Library\\bin und werden sonst nicht gefunden
    ("DLL load failed while importing _ssl"). Ordner selbst eintragen."""
    if os.name != "nt":
        return
    base = sys.prefix
    dirs = [os.path.join(base, "Library", "bin"), os.path.join(base, "Library", "mingw-w64", "bin"),
            os.path.join(base, "Library", "usr", "bin"), os.path.join(base, "DLLs")]
    dirs = [d for d in dirs if os.path.isdir(d)]
    if not dirs:
        return
    os.environ["PATH"] = os.pathsep.join(dirs + [os.environ.get("PATH", "")])
    for d in dirs:
        try:
            os.add_dll_directory(d)          # Python 3.8+
        except (AttributeError, OSError):
            pass


_conda_dlls()


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

SCHNELL = "--schnell" in sys.argv
RESULTS = []                      # (ok, text)


def check(ok, text):
    RESULTS.append((bool(ok), text))
    print(("  OK    " if ok else "  FEHLER") + "  " + text)
    return bool(ok)


def fehlt(*mods):
    """True, wenn eines der genannten Zusatzmodule in diesem Stand nicht mitgeliefert ist."""
    import importlib.util
    return any(importlib.util.find_spec("backend." + m) is None for m in mods)


def skip(text):
    print("  --      " + text + " - uebersprungen (in diesem Stand nicht enthalten)")


def _ist_fehlend(exc):
    """Fehler, der nur daher kommt, dass ein Zusatzmodul nicht mitgeliefert ist."""
    if isinstance(exc, ImportError) and "backend" in str(exc):
        return True
    if isinstance(exc, AttributeError) and "'function' object" in str(exc):
        return True                                   # Zugriff auf ein Feld des Platzhalters in app.py
    return "noch nicht enthalten" in str(getattr(exc, "detail", ""))



def head(title):
    print("\n" + title)
    print("-" * len(title))


# ------------------------------------------------------------- Umleitung
def redirect_data(db, tmp: Path, split: bool) -> None:
    """Alle Datenpfade in den Temp-Ordner biegen. Der Zustand liegt in
    backend.db.core - nur dort umbiegen, das Paket liest ihn live."""
    core = db.core
    core.BASE_DIR = tmp
    core.LEGACY_DB = tmp / "trainer.db"
    core.PUZZLE_DB = tmp / "puzzles.db"
    core.PROFILE_DIR = tmp / "profiles"
    core.PROFILE_FILE = tmp / "profile.txt"
    core.ACTIVE_PROFILE = "selftest"
    core.DB_PATH = core.PROFILE_DIR / "selftest.db"
    if split:
        import sqlite3
        sqlite3.connect(str(db.PUZZLE_DB)).close()
    # Sicherheitsnetz: niemals echte Daten
    target = db.progress_db_path().resolve()
    if tmp.resolve() not in target.parents:
        raise SystemExit("ABBRUCH: Testpfad zeigt nicht in den Temp-Ordner: %s" % target)


def fake_csv(path: Path, n: int) -> None:
    rnd = random.Random(7)
    themes = ["fork", "pin", "skewer", "deflection", "sacrifice", "hangingPiece",
              "middlegame", "endgame", "short", "crushing", "mateIn2",
              "queenEndgame", "anastasiaMate", "mateIn1"]
    with open(str(path), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity",
                    "NbPlays", "Themes", "GameUrl", "OpeningTags"])
        for i in range(n):
            w.writerow(["T%05d" % i, "r5k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1", "a8a7 d1d8",
                        rnd.randint(600, 2400), 75, 90, 100,
                        " ".join(rnd.sample(themes, rnd.randint(1, 4))), "", ""])


# ------------------------------------------------------------- 1. Auslieferung
def test_delivery(app_mod):
    head("1. Auslieferung")
    import re
    routes = app_mod.app.routes
    api = [r for r in routes if str(getattr(r, "path", "")).startswith("/api/")]
    check(len(api) >= 80, "%d API-Routen registriert" % len(api))
    mounts = [i for i, r in enumerate(routes) if type(r).__name__ == "Mount"]
    check(mounts and mounts[-1] == len(routes) - 1, "StaticFiles-Mount steht am Ende")
    html = app_mod.index()
    body = html.body.decode("utf-8") if isinstance(html.body, bytes) else html.body
    refs = re.findall(r'(?:src|href)="(/(?:js|css)/[^"?]+)\?v=([^"]+)"', body)
    missing = [u for u, _ in refs if not (ROOT / "static" / u.lstrip("/")).exists()]
    check(refs and not missing, "%d JS/CSS-Verweise in index.html, fehlend: %s"
          % (len(refs), missing or "keine"))
    check(all(v != "auto" for _, v in refs), "Cache-Version wird beim Ausliefern gesetzt")
    on_disk = {"/js/" + p.name for p in (ROOT / "static" / "js").glob("*.js")}
    quelltext = "".join(p.read_text(encoding="utf-8", errors="ignore")
                        for p in (ROOT / "static" / "js").glob("*.js"))
    unused = sorted(u for u in on_disk - {u for u, _ in refs}
                    if u.rsplit("/", 1)[1] not in quelltext)
    check(not unused, "jede Datei in static/js ist eingebunden (%s)" % (unused or "ja"))


# ------------------------------------------------------------- 2.-4. Daten
def test_mode(app_mod, db, split: bool):
    name = "puzzles.db + profiles/" if split else "alte trainer.db"
    tmp = Path(tempfile.mkdtemp(prefix="pt_selftest_"))
    try:
        redirect_data(db, tmp, split)
        head("2. Datenmodus: %s" % name)
        check(app_mod.HAS_LIFESPAN, "FastAPI %s mit Lifespan-Start (>= 0.93)"
              % getattr(app_mod._fastapi, "__version__", "?"))
        run_lifespan(app_mod)       # Start ueber den echten Lifespan-Weg
        check(db.split_mode() == split, "Modus erkannt (split=%s)" % split)
        csv_path = tmp / "fake.csv"
        fake_csv(csv_path, 1500)
        n50 = db.import_csv(str(csv_path), limit=50)
        check(n50 == 50, "Import mit --limit 50 -> %d" % n50)
        n = db.import_csv(str(csv_path))
        check(n == 1500, "Import vollstaendig -> %d" % n)
        p = app_mod.next_puzzle(min_rating=0, max_rating=4000, themes=None, collection="lichess",
                                mode=None, tag=None, gate=False, avoid_days=0, exclude=None)
        check(p and p.get("id"), "Puzzle-Auswahl liefert %s" % (p or {}).get("id"))
        test_fair_pick(db)
        test_mistake_archive(db)
        test_rules(db)
        test_recalc(db)
        if not SCHNELL:
            test_endpoints(app_mod, db)
        test_new_features(app_mod, db)
        test_v166(app_mod, db)
        test_codereview(app_mod, db, tmp, split)
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


# ------------------------------------------------------------- Code-Pruefung 2026-12-19
def test_codereview(app_mod, db, tmp: Path, split: bool):
    """Faelle aus claude/pruefplan_code_review.md (F1-F5, F7, F8, F3)."""
    head("8. Code-Pruefung (%s)" % ("puzzles.db + profiles/" if split else "alte trainer.db"))
    import asyncio
    import json as _json
    import threading
    from types import SimpleNamespace
    from backend import coach, engine, security

    # F1: Herkunftspruefung (reine Funktion + Middleware)
    cr = security.check_request
    check(cr("POST", "/api/attempt", {"host": "127.0.0.1:8000", "origin": "https://example.org"}),
          "F1b: POST mit fremdem Origin abgewiesen")
    check(cr("GET", "/api/transfer", {"host": "127.0.0.1:8000", "sec-fetch-site": "cross-site"}),
          "F9: GET von fremder Seite (Sec-Fetch-Site: cross-site) abgewiesen")
    check(cr("GET", "/api/stats", {"host": "evil.example:8000"}), "F1: fremder Host (DNS-Rebinding) abgewiesen")
    check(cr("POST", "/api/attempt", {"host": "localhost:8000", "origin": "http://localhost:8000",
                                      "sec-fetch-site": "same-origin"}) is None
          and cr("POST", "/api/attempt", {"host": "127.0.0.1:8000"}) is None
          and cr("GET", "/api/lichess/callback", {"host": "127.0.0.1:8000", "sec-fetch-site": "cross-site"}) is None
          and cr("GET", "/js/app.js", {"host": "127.0.0.1:8000", "origin": "https://x.org"}) is None,
          "F1c: eigene Seite, Werkzeuge ohne Origin und Lichess-Rueckkehr erlaubt")

    async def _next(_req):
        return "weiter"
    req = SimpleNamespace(method="POST", url=SimpleNamespace(path="/api/attempt"),
                          headers={"host": "127.0.0.1:8000", "origin": "https://example.org"})
    res = asyncio.run(app_mod._guard_origin(req, _next))
    ok_req = SimpleNamespace(method="POST", url=SimpleNamespace(path="/api/attempt"),
                             headers={"host": "127.0.0.1:8000", "origin": "http://127.0.0.1:8000"})
    check(getattr(res, "status_code", 0) == 403 and asyncio.run(app_mod._guard_origin(ok_req, _next)) == "weiter",
          "F1b: Middleware antwortet 403, eigene Anfragen laufen durch")

    # F1a: Engine-Pfad nur stockfish*, Einstellungsdatei umgebogen
    real_settings = engine.SETTINGS_FILE
    engine.SETTINGS_FILE = tmp / "engine_settings.json"
    try:
        fake = tmp / "notepad.exe"
        fake.write_text("x")
        sf = tmp / "stockfish-test.exe"
        sf.write_text("x")
        bat = tmp / "stockfish.bat"
        bat.write_text("x")
        check(security.valid_engine_path(str(fake)) and security.valid_engine_path(str(bat))
              and security.valid_engine_path(str(tmp / "stockfish-fehlt.exe"))
              and security.valid_engine_path(str(sf)) is None,
              "F1a: nur vorhandene Programme namens stockfish* gelten als Engine")
        try:
            app_mod._engine_for_job(str(fake))
            check(False, "F1a: fremdes Programm als Engine abgewiesen")
        except Exception as exc:  # noqa: BLE001
            check(getattr(exc, "status_code", 0) == 400, "F1a: fremdes Programm als Engine abgewiesen (400)")
        got = app_mod._engine_for_job(str(sf))
        check(got == str(sf) and engine.load_settings().get("path") == str(sf)
              and app_mod._engine_for_job("") == str(sf),
              "F1a: gueltiger Pfad wird hinterlegt, leerer Pfad nimmt den hinterlegten")

        # F7: gleichzeitiges Speichern - Datei bleibt gueltig, nichts geht verloren
        def w_engine(i):
            engine.save_settings(user="nutzer%d" % i)

        def w_coach(i):
            coach.save_llm_settings(model="modell%d" % i)
        ths = [threading.Thread(target=(w_engine if i % 2 else w_coach), args=(i,)) for i in range(20)]
        for th in ths:
            th.start()
        for th in ths:
            th.join()
        data = _json.loads(engine.SETTINGS_FILE.read_text(encoding="utf-8"))
        check(data.get("lichessUser", "").startswith("nutzer")
              and (data.get("coachLlm") or {}).get("model", "").startswith("modell")
              and data.get("path") == str(sf) and not (tmp / "engine_settings.json.tmp").exists(),
              "F7: 20 gleichzeitige Speichervorgaenge -> gueltiges JSON, alle Felder da")

        # F8: Coach-Adresse nur lokal
        try:
            coach.save_llm_settings(url="http://example.org:11434")
            check(False, "F8: fremde Coach-Adresse abgewiesen")
        except ValueError:
            check(True, "F8: fremde Coach-Adresse abgewiesen")
        check(coach.local_url("http://127.0.0.1:11434") and coach.local_url("http://localhost:11434")
              and not coach.local_url("file:///etc/passwd") and not coach.local_url("http://10.0.0.1"),
              "F8: nur http(s) auf diesem Rechner gilt als Coach-Adresse")
    finally:
        engine.SETTINGS_FILE = real_settings

    # F3: Generator-Ende auch wenn der Arbeitsprozess die Leitung offen haelt
    real_cmd, real_wait = app_mod.GEN_CMD, app_mod.GEN_EXIT_WAIT
    dummy = tmp / "dummy_worker.py"
    dummy.write_text("import sys, time\nsys.stdin.readline()\nprint('Partie 1: 3 Puzzles', flush=True)\n"
                     "print('@@R {\"count\": 3, \"stopped\": false}', flush=True)\ntime.sleep(60)\n")
    app_mod.GEN_CMD, app_mod.GEN_EXIT_WAIT = [sys.executable, str(dummy)], 1.0
    try:
        t0 = time.time()
        app_mod._gen_start({"kind": "test"})
        proc = app_mod._GEN["proc"]
        while app_mod.GEN_STATE["running"] and time.time() - t0 < 5:
            time.sleep(0.05)
        done = not app_mod.GEN_STATE["running"] and app_mod.GEN_STATE["count"] == 3
        check(done and app_mod.GEN_STATE["finished"] and not app_mod.GEN_STATE["error"],
              "F3: Generator-Status nach '@@R' sofort fertig (%.1f s)" % (time.time() - t0))
        while proc.poll() is None and time.time() - t0 < 8:
            time.sleep(0.05)
        check(proc.poll() is not None, "F3: haengender Arbeitsprozess wird danach beendet")
    finally:
        app_mod.GEN_CMD, app_mod.GEN_EXIT_WAIT = real_cmd, real_wait

    # F4: keine Altdateien im Paket
    stale = [str(p.relative_to(ROOT)) for p in (ROOT / "backend").rglob("*")
             if p.is_file() and (".bak-" in p.name or p.name == "generate_puzzlesc.py")]
    if (ROOT / "backend" / "db.py").exists():
        stale.append("backend/db.py")
    check(not stale, "F4: keine Altdateien in backend/ (%s)" % (stale or "keine"))

    # F2: doppelt gesendeter Versuch zaehlt einmal
    p = app_mod.next_puzzle(min_rating=0, max_rating=4000, themes=None, collection="lichess",
                            mode=None, tag=None, gate=False, avoid_days=0, exclude=None)
    pid = p["id"]

    def n_attempts(path=None):
        import sqlite3
        c = sqlite3.connect(str(path or db.progress_db_path()))
        try:
            return c.execute("SELECT COUNT(*) FROM attempts").fetchone()[0]
        finally:
            c.close()
    before = n_attempts()
    body = dict(puzzle_id=pid, correct=True, ms=4000, clientId="selftest-doppelt-1")
    r1 = app_mod.post_attempt(app_mod.AttemptIn(**body))
    r2 = app_mod.post_attempt(app_mod.AttemptIn(**body))
    check(n_attempts() == before + 1 and r2.get("duplicate") and r1.get("attemptId") == r2.get("attemptId"),
          "F2: gleiche clientId zweimal gesendet -> 1 Versuch, gleiche Antwort")

    if not split:
        return
    # F5: Profil-Pruefung, Zwischenspeicher, Wechsel waehrend gespeichert wird
    try:
        app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=pid, correct=True, profile="anderes"))
        check(False, "F5: Versuch eines anderen Profils abgewiesen")
    except Exception as exc:  # noqa: BLE001
        check(getattr(exc, "status_code", 0) == 409, "F5: Versuch eines anderen Profils abgewiesen (409)")
    from backend.db import training
    from backend import utm
    training._norm()
    utm._ROT["token"] = "fork"
    app_mod.switch_profile(app_mod.ProfileIn(name="zweit"))
    check(training._NORM_CACHE["norm"] is None and utm._ROT["token"] is None,
          "F5: Profilwechsel leert Tempo-Norm und Fokus-Wechsel")
    app_mod.switch_profile(app_mod.ProfileIn(name="selftest"))
    path_a, path_b = db.PROFILE_DIR / "selftest.db", db.PROFILE_DIR / "zweit.db"
    a0, b0 = n_attempts(path_a), n_attempts(path_b)
    box = {"ok": 0, "abgewiesen": 0}

    def sender():
        for i in range(30):
            try:
                app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=pid, correct=i % 2 == 0, ms=3000,
                                                       profile="selftest", clientId="f5-%d" % i))
                box["ok"] += 1
            except Exception:  # noqa: BLE001 - 409 im fremden Profil
                box["abgewiesen"] += 1
            time.sleep(0.004)
    th = threading.Thread(target=sender)
    th.start()
    for k in range(6):
        time.sleep(0.02)
        app_mod.switch_profile(app_mod.ProfileIn(name="zweit" if k % 2 == 0 else "selftest"))
    th.join()
    app_mod.switch_profile(app_mod.ProfileIn(name="selftest"))
    check(n_attempts(path_a) - a0 == box["ok"] and n_attempts(path_b) == b0
          and box["ok"] + box["abgewiesen"] == 30 and box["ok"] > 0,
          "F5: 30 Versuche waehrend 6 Wechseln: %d gespeichert, %d abgewiesen, keiner im falschen Profil"
          % (box["ok"], box["abgewiesen"]))


def test_v166(app_mod, db):
    """v166: Fehlertyp, Fehlerprofil, Partie-Durchgang (Speicher), Coach-Text, Generator-Status."""
    head("5c. v166: Fehlertyp, Partie-Durchgang, Coach")
    import json as _json
    with db.get_conn() as c:
        c.execute("INSERT OR REPLACE INTO puzzles (id, fen, moves, rating, themes, collection, firstmove) "
                  "VALUES ('V166A', 'r5k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', 'a8a7 d1d8', 1500, "
                  "'backRankMate mateIn1', 'lichess', 'opponent')")
        c.execute("INSERT OR REPLACE INTO puzzles (id, fen, moves, rating, themes, collection, firstmove) "
                  "VALUES ('V166B', 'r5k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', 'a8a7 d1d8 g8h8 d8d7', 1500, "
                  "'fork long', 'lichess', 'opponent')")

    def post(pid, correct, **kw):
        body = dict(puzzle_id=pid, correct=correct, attemptType="new", **kw)
        return app_mod.post_attempt(app_mod.AttemptIn(**body))

    tr = lambda ms: _json.dumps([{"ply": 1, "uci": "d1d7", "ok": False, "ms": ms}])
    r_ok = post("V166A", True, ms=9000)
    r_fast = post("V166A", False, ms=1200, failedPly=1, wrongMoves="d1d7", mistakes=1, trace=tr(1200))
    r_slow = post("V166A", False, ms=60000, failedPly=1, wrongMoves="d1d7", mistakes=1, trace=tr(60000))
    r_deep = post("V166B", False, ms=20000, failedPly=3, wrongMoves="d8e8", mistakes=1)
    r_rev = post("V166A", False, ms=30000, revealed=True)
    got = [r_ok["errorType"], r_fast["errorType"], r_slow["errorType"], r_deep["errorType"],
           r_rev["errorType"]]
    check(got == [None, "zu_schnell", "falsche_idee", "gegenzug", "aufgegeben"],
          "Fehlertyp je Versuch: %s" % got)
    with db.get_conn() as c:
        c.execute("UPDATE attempts SET error_type = NULL WHERE id IN (?, ?)",
                  (r_fast["attemptId"], r_deep["attemptId"]))
    res = db.init_error_types()
    with db.get_conn() as c:
        back = [c.execute("SELECT error_type FROM attempts WHERE id = ?", (i,)).fetchone()[0]
                for i in (r_fast["attemptId"], r_deep["attemptId"])]
    check(res["classified"] >= 2 and back == ["zu_schnell", "gegenzug"],
          "alte Versuche nachtraeglich eingestuft (%s)" % res["classified"])
    prof = app_mod.errors_profile(days=0, top=3)
    check("spots" in prof and prof["types"].get("gegenzug", 0) >= 1 and prof["labels"],
          "Fehlerprofil: Struktur + Fehlertypen")
    ty = app_mod.errors_types(days=30, weeks=4)
    check(sum(ty["total"].values()) >= 4 and ty["weeks"], "Fehlertypen je Woche")
    if fehlt("game_review"):
        skip("Partie-Durchgang und Sammlungen bearbeiten")
    else:
        # Partie-Durchgang: Speicher und "schon analysiert?"
        from backend import game_review as gr
        rec = {"game_key": "lichess:test1234", "mode": "review", "depth": 14, "collection": "X",
               "white": "ich", "black": "du", "result": "1-0", "date": "2026-12-01", "me": "w",
               "moves": "e2e4 e7e5", "start_fen": "", "evals": [0.5, 0.52, 0.5],
               "moments": [{"ply": 1, "kind": "missed", "side": "w"}, {"ply": 0, "kind": "mistake", "side": "w"}],
               "n_puzzles": 1}
        gid = gr.save_game(rec)
        check(gr.known("lichess:test1234", "review", 14) and gr.known("lichess:test1234", "review", 12)
              and not gr.known("lichess:test1234", "review", 18) and not gr.known("lichess:test1234", "tactics", 10),
              "schon analysiert: gleiche/geringere Tiefe ja, tiefer oder anderer Modus nein")
        rec["depth"] = 18
        gid2 = gr.save_game(rec)
        lst = app_mod.games_list(limit=10)["games"]
        check(gid == gid2 and len(lst) == 1 and lst[0]["score"] == 1.0
              and lst[0]["counts"]["missed"] == 1 and lst[0]["depth"] == 18,
              "Partie ersetzt statt doppelt, Liste mit Ergebnis und Momenten")
        g = app_mod.games_review(gid)
        check(g["moves"] == ["e2e4", "e7e5"] and [m["ply"] for m in g["moments"]] == [0, 1],
              "Partie-Durchgang: Zuege + Momente sortiert")
        check(app_mod.games_review_delete(gid)["ok"] and not app_mod.games_list(limit=10)["games"],
              "Partie loeschen")
        # H1: Partie-Puzzles nachtraeglich Sammlungen zuordnen
        with db.get_conn() as c:
            for i in range(3):
                c.execute("INSERT OR REPLACE INTO puzzles (id, fen, moves, rating, themes, collection, "
                          "firstmove, tags) VALUES (?, ?, 'd1d8', 1500, 'fromGames backRankMate', 'MeineV166', "
                          "'solver', ?)", ("MV166_%d" % i, "6k1/5ppp/8/8/8/8/5PPP/3R2K%d w - - 0 1" % (i + 1),
                                           "mine missed" if i else "opponent"))
        lst = app_mod.collection_puzzles(collection="MeineV166", tag="", limit=50)
        lst2 = app_mod.collection_puzzles(collection="MeineV166", tag="missed", limit=50)
        check(lst["total"] == 3 and lst2["total"] == 2, "Sammlung bearbeiten: Liste + Filter nach Marker")
        mv = app_mod.collection_move(app_mod.MoveIn(ids=["MV166_1"], target="Endspiele", action="move"))
        cp = app_mod.collection_move(app_mod.MoveIn(ids=["MV166_2"], target="Endspiele", action="copy"))
        names = {c["name"]: c["count"] for c in db.get_collections()}
        check(mv["moved"] == 1 and cp["copied"] == 1 and names.get("Endspiele") == 2
              and names.get("MeineV166") == 2, "Verschieben (ID bleibt) und Kopieren (neue ID)")
        rn = app_mod.collection_rename(app_mod.RenameIn(old="Endspiele", new="Endspiele neu"))
        try:
            app_mod.collection_rename(app_mod.RenameIn(old="lichess", new="x"))
            bad = False
        except Exception as exc:  # noqa: BLE001
            bad = getattr(exc, "status_code", 0) == 400
        check(rn["renamed"] == 2 and bad, "Umbenennen; Lichess-Datenbank geschuetzt")
    # Coach: Regeltext ohne Engine
    from backend import coach
    t = coach.text_from_facts({"bestSan": "Rd8#", "best_facts": [{"k": "mate"}], "wrong_facts": []})
    check(t == "Rd8# setzt matt.", "Coach-Regeltext: %s" % t)
    ex = app_mod.coach_text(attempt_id=r_slow["attemptId"], lang="de", llm=False)
    try:
        import chess  # noqa: F401
        check("matt" in ex["text"] and any(s.get("brush") == "green" for s in ex["shapes"]),
              "Coach zu echtem Fehlversuch: %s" % ex["text"])
    except ImportError:
        check(ex["text"] == "" and "python-chess" in ex["reason"],
              "Coach ohne python-chess: leer mit Grund")
    st = coach.llm_settings()
    check("key" not in st and st["provider"] in ("off", "ollama", "anthropic"),
          "Coach-LLM-Einstellung ohne Schluessel ausgeliefert")
    # Generator: Status-Felder, Abbruch ohne Lauf
    gs = app_mod.api_generate_status()
    check(all(k in gs for k in ("running", "log", "stopping", "finished")) and
          app_mod.api_generate_cancel(force=False)["ok"] is False,
          "Generator-Status (Prozess) + Abbruch ohne Lauf")


def test_mistake_archive(db):
    """Fehlerliste: aktiv = letzte 90 Tage, Aelteres im Archiv, Geloestes raus."""
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc)
    with db.get_conn() as conn:
        ids = [r[0] for r in conn.execute(
            "SELECT id FROM puzzles WHERE collection = 'lichess' LIMIT 3").fetchall()]
        conn.execute("DELETE FROM attempts")
        rows = [(ids[0], 0, now - timedelta(days=2)),
                (ids[1], 0, now - timedelta(days=120)),
                (ids[2], 0, now - timedelta(days=5)), (ids[2], 1, now - timedelta(days=1))]
        for pid, ok, ts in rows:
            conn.execute("INSERT INTO attempts (puzzle_id, rating, themes, correct, ts, collection, "
                         "wrong_moves) VALUES (?, 1500, 'fork', ?, ?, 'lichess', 'a1a2')",
                         (pid, ok, ts.isoformat()))
    act = [m["puzzle_id"] for m in db.get_mistakes(None, 100)]
    arc = [m["puzzle_id"] for m in db.get_mistakes(None, 100, archived=True)]
    allm = [m["puzzle_id"] for m in db.get_mistakes(None, 100, days=None)]
    cnt = db.mistake_counts()
    check(act == [ids[0]] and arc == [ids[1]] and sorted(allm) == sorted(ids[:2])
          and cnt["active"] == 1 and cnt["archived"] == 1,
          "Fehlerliste: aktiv/Archiv getrennt, geloeste raus (%s | %s)" % (act, arc))
    m = db.get_mistakes(None, 100)[0]
    check(m["fails"] == 1 and m["wrongMoves"] == ["a1a2"], "Fehlerliste: Fehlzahl + Fehlzuege")
    with db.get_conn() as conn:
        conn.execute("DELETE FROM attempts")


def test_fair_pick(db):
    """Zufall gleichverteilt pro Puzzle: der Anteil oberhalb des 90-%-Quantils muss
    beim Ziehen etwa 10 % sein (frueher: duenne Bereiche deutlich zu oft)."""
    with db.get_conn() as conn:
        rs = sorted(r[0] for r in conn.execute(
            "SELECT rating FROM puzzles WHERE collection = 'lichess'").fetchall())
    cut = rs[int(len(rs) * 0.9)]
    want = sum(1 for r in rs if r >= cut) / len(rs)
    n = 800
    got = sum(1 for _ in range(n)
              if db.get_random_puzzle(0, 4000, [], "lichess", gate=False,
                                      avoid_days=0)["rating"] >= cut) / n
    check(abs(got - want) < 0.05, "Zufallsauswahl pro Puzzle gleich verteilt (oben %.0f %% "
          "erwartet, %.0f %% gezogen)" % (want * 100, got * 100))


def run_lifespan(app_mod):
    """Lifespan einmal betreten (= Serverstart) und gleich wieder verlassen."""
    import asyncio

    async def go():
        async with app_mod._lifespan(app_mod.app):
            pass
    asyncio.run(go())


def _ratings(db):
    return {k: round(v["rating"], 6) for k, v in db.get_ratings().items()}


def test_rules(db):
    head("3. Elo-Regeln")
    with db.get_conn() as c:
        row = c.execute("SELECT id, themes FROM puzzles WHERE themes LIKE '%fork%' "
                        "AND themes LIKE '%pin%' LIMIT 1").fetchone()
        exam_id = c.execute("SELECT id FROM puzzles WHERE id <> ? LIMIT 1",
                            (row["id"],)).fetchone()["id"]
    before = _ratings(db)
    r = db.record_attempt(exam_id, True, attempt_type="exam")
    check(r["attemptType"] == "exam" and not r["changes"] and _ratings(db) == before,
          "Pruefung aendert keine Elo")
    r1 = db.record_attempt(row["id"], True)
    motifs = [t for t in row["themes"].split()
              if t not in db.PHASE_THEMES and t not in db.META_TOKENS]
    w = {c["key"]: c["weight"] for c in r1["changes"]}
    check(r1["attemptType"] == "new" and abs(sum(w[m] for m in motifs) - 1) < 1e-3,
          "Mehrfachmotiv: Gewichte %s ergeben zusammen 1" % {m: w[m] for m in motifs})
    r2 = db.record_attempt(row["id"], True)
    check(r2["attemptType"] == "repeat" and
          all(abs(c["weight"] - w[c["key"]] * 0.5) < 1e-3 for c in r2["changes"]),
          "Wiederholung wirkt halb")
    r3 = db.record_attempt(exam_id, False, attempt_type="test", time_status="interrupted",
                           over_limit=True, primary_theme="fork")
    check(r3["attemptType"] == "test" and r3["changes"], "Test wirkt voll")


def test_recalc(db):
    head("4. Neuberechnung")
    rnd = random.Random(11)
    with db.get_conn() as c:
        ids = [r[0] for r in c.execute("SELECT id FROM puzzles LIMIT 300")]
    for _ in range(250):
        db.record_attempt(rnd.choice(ids), rnd.random() < 0.6, ms=rnd.randint(2000, 90000),
                          attempt_type=rnd.choice(["", "", "", "test", "exam"]))
    start = datetime.now(timezone.utc) - timedelta(days=120)
    with db.get_conn() as c:
        rows = c.execute("SELECT id FROM attempts ORDER BY id").fetchall()
        for i, (aid,) in enumerate(rows):
            c.execute("UPDATE attempts SET ts=? WHERE id=?",
                      ((start + timedelta(hours=i * 8)).isoformat(), aid))
    db.recalc_ratings()
    a = _ratings(db)
    db.recalc_ratings()
    check(a == _ratings(db) and a, "zweimal neu gerechnet -> identische Werte (%d Dimensionen)"
          % len(a))
    with db.get_conn() as c:
        newest = c.execute("SELECT MAX(ts) FROM rating_history").fetchone()[0]
        last_att = c.execute("SELECT MAX(ts) FROM attempts").fetchone()[0]
        exam_ev = c.execute("SELECT COUNT(*) FROM attempt_rating_events e JOIN attempts a "
                            "ON a.id = e.attempt_id WHERE a.attempt_type='exam'").fetchone()[0]
    check(newest == last_att, "Verlauf behaelt die Versuchszeiten (juengster: %s)" % newest[:10])
    check(exam_ev == 0, "keine Elo-Ereignisse fuer Pruefungen")


def test_endpoints(app_mod, db):
    head("5. Endpunkt-Rundlauf")
    errors, slow = [], []

    def call(_name, _fn, *a, **k):
        t = time.perf_counter()
        try:
            out = _fn(*a, **k)
        except Exception as exc:  # noqa: BLE001
            errors.append("%s: %r" % (_name, exc))
            traceback.print_exc(limit=3)
            return None
        ms = (time.perf_counter() - t) * 1000
        if ms > 500:
            slow.append("%s %.0f ms" % (_name, ms))
        return out

    for d in (None, 0, 1, 7, 30, 365):
        call("stats", app_mod.stats, days=d or 0)
        call("radar", app_mod.radar, days=d or 0)
        call("profile", app_mod.profile, band=200, days=d)
        call("consistency", app_mod.consistency, days=d)
        call("correlations", app_mod.correlations, days=d)
        call("detail", app_mod.error_detail, motif=None, days=d, limit=1000)
        call("findings", app_mod.findings, days=d)
        call("mastery", app_mod.mastery, min_n=5, days=d)
    for th in (None, "fork", "gibtsnicht"):
        call("history", app_mod.history, theme=th, days=180)
    for sc in ("all", "recent", "30"):
        call("report", app_mod.report, scope=sc, recent=100, baseline=None)
    snap = call("snapshot", app_mod.report_snapshot_create, label="selftest")
    if snap and snap.get("id"):
        call("report+baseline", app_mod.report, scope="all", recent=100, baseline=str(snap["id"]))
    for fn in ("today", "metalabels", "repeat_stats", "levels", "ranks", "themes",
               "collections", "exam_status", "exam_last_result", "profiles", "emotes"):
        call(fn, getattr(app_mod, fn))
    call("mistakes", app_mod.mistakes, collection=None, open_only=True, limit=100)
    call("test plan", app_mod.test_plan, collection="lichess", min_rating=0, max_rating=4000)
    for mode in ("auto", "challenger", None):
        for _ in range(10):
            call("next " + str(mode), app_mod.next_puzzle, min_rating=0, max_rating=4000,
                 themes=None, collection="lichess", mode=mode, tag=None, gate=True,
                 avoid_days=30, exclude=None)
    call("next fork,pin", app_mod.next_puzzle, min_rating=800, max_rating=1800,
         themes="fork,pin", collection="lichess", mode=None, tag=None, gate=True,
         avoid_days=30, exclude=None)
    for _ in range(10):
        call("utm next", app_mod.utm_next_ep, collection="lichess")
    call("utm status", app_mod.utm_status_ep, collection="lichess")
    call("utm report", app_mod.utm_report_ep, collection="lichess")
    call("challenger", app_mod.challenger_status, collection="lichess")
    call("test run", app_mod.test_run, app_mod.TestRunIn(
        kind="weakness", target=None,
        results=[{"token": "fork", "correct": True, "ms": 5000, "rating": 1200}]))
    call("test runs", app_mod.test_runs, limit=20)
    check(not errors, "alle Endpunkte ohne Fehler" + ("" if not errors else ": " + "; ".join(errors)))
    check(not slow, "kein Endpunkt langsamer als 500 ms" + ("" if not slow else ": " + ", ".join(slow)))


# ------------------------------------------------------------- 5. chess-Teile
def test_package(db):
    head("1b. Paket backend/db")
    import ast
    defs = {}
    dup = []
    for f in sorted((ROOT / "backend" / "db").glob("*.py")):
        if f.name == "__init__.py":
            continue
        tree = ast.parse(f.read_text(encoding="utf-8"))
        for n in tree.body:
            names = []
            if isinstance(n, (ast.FunctionDef, ast.ClassDef)):
                names = [n.name]
            elif isinstance(n, ast.Assign):
                names = [t.id for t in n.targets if isinstance(t, ast.Name)]
            for nm in names:
                if nm in defs and defs[nm] != f.stem:
                    dup.append("%s (%s/%s)" % (nm, defs[nm], f.stem))
                defs[nm] = f.stem
    check(not dup, "keine doppelten Namen in den db-Modulen" + ("" if not dup else ": " + ", ".join(dup)))
    order = [m.__name__.split(".")[-1] for m in db._MODULES]
    back = []
    for i, m in enumerate(order):
        src = (ROOT / "backend" / "db" / (m + ".py")).read_text(encoding="utf-8")
        for later in order[i + 1:]:
            if ("from .%s import" % later) in src or ("from . import %s" % later) in src:
                back.append("%s -> %s" % (m, later))
    check(not back, "Schichten nur nach unten" + ("" if not back else ": " + ", ".join(back)))
    missing = [nm for nm, mod in defs.items() if not nm.startswith("__") and not hasattr(db, nm)
               and nm not in db._LIVE]
    check(not missing, "alle Namen als db.xyz erreichbar" + ("" if not missing else ": " + ", ".join(missing[:5])))


def test_new_features(app_mod, db):
    head("5b. Neue Funktionen (v149/v150)")
    import asyncio
    errors = []

    def step(name, fn):
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            if _ist_fehlend(exc):
                skip(name)
                return
            traceback.print_exc(limit=3)
            errors.append(name)
            check(False, "%s: %r" % (name, exc))

    def a_block():
        with db.get_conn() as c:
            pid = c.execute("SELECT id FROM puzzles LIMIT 1").fetchone()[0]
        p = app_mod.puzzle_by_id(pid)
        check(p["id"] == pid and "collection" in p, "GET /api/puzzle/{id}")
        try:
            app_mod.puzzle_by_id("gibt-es-nicht")
            check(False, "unbekanntes Puzzle -> 404")
        except Exception as exc:  # noqa: BLE001
            check(getattr(exc, "status_code", 0) == 404, "unbekanntes Puzzle -> 404")
        norm = app_mod.speed_norm()
        check(norm["n"] > 0 and norm["bands"], "Tempo-Norm je Band (%d Baender)" % len(norm["bands"]))
        det = app_mod.error_detail(motif=None, days=None, limit=50)
        check(all("collection" in r for r in det["records"]), "Fehlerdetail liefert Sammlung")

        class _Url:
            def __init__(self, path):
                self.path = path

        class _Req:
            def __init__(self, path):
                self.url = _Url(path)

        class _Resp:
            def __init__(self):
                self.headers = {}

        async def _next(req):
            return _Resp()

        r1 = asyncio.run(app_mod._no_cache_assets(_Req("/js/app.js"), _next))
        r2 = asyncio.run(app_mod._no_cache_assets(_Req("/api/stats"), _next))
        check(r1.headers.get("Cache-Control") == "no-cache" and "Cache-Control" not in r2.headers,
              "no-cache nur fuer /js und /css")

    def b_block():
        with db.get_conn() as c:
            ids = [r[0] for r in c.execute("SELECT id FROM puzzles LIMIT 40")]
        for run in ("test:selftest-1", "test:selftest-2"):
            for i, pid in enumerate(ids[:10] if run.endswith("1") else ids[10:20]):
                app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=pid, correct=i % 3 != 0, ms=6000 + i * 500,
                                                       attemptType="test", runRef=run))
            app_mod.test_run(app_mod.TestRunIn(kind="weakness", target=None,
                                               results=[{"token": "fork", "n": 10, "correct": 7}], runRef=run))
        rep = app_mod.run_report(ref="test:selftest-2")
        check(rep["n"] == 10 and rep["previous"] and rep["previous"]["runRef"] == "test:selftest-1",
              "Laufbericht Test mit Vergleich zum Vorlauf")
        check(all("verdictLabel" in m for m in rep["motifs"]) and rep["failed"],
              "Laufbericht: Urteil je Motiv + falsch geloeste Aufgaben")
        app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=ids[30], correct=True, ms=5000,
                                               runRef="test:selftest-2"))
        check(app_mod.run_report(ref="test:selftest-2")["n"] == 10, "runRef bei normalem Versuch ignoriert")
        for i, pid in enumerate(ids[20:25]):
            app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=pid, correct=i != 2, ms=7000,
                                                   attemptType="exam", runRef="exam:selftest"))
        lvl = db.get_exam_status()["levels"][0]["level"]
        app_mod.exam_result(app_mod.ExamResultIn(level=lvl, correct=4, mistakes=1, total=5,
                                                 passed=False, runRef="exam:selftest"))
        e = app_mod.run_report(ref="exam:selftest")
        check(e["kind"] == "exam" and e["n"] == 5 and app_mod.exam_last_result()["runRef"] == "exam:selftest",
              "Laufbericht Pruefung")
        try:
            app_mod.run_report(ref="gibt:es-nicht")
            check(False, "unbekannter Lauf -> 404")
        except Exception as exc:  # noqa: BLE001
            check(getattr(exc, "status_code", 0) == 404, "unbekannter Lauf -> 404")

    def d_block():
        from datetime import datetime, timedelta, timezone
        now = datetime.now(timezone.utc)
        st, seq = {}, []
        for g in ("again", "good", "good", "good"):
            st = db.review.schedule(st, g, now)
            seq.append(st["interval_days"])
        check(seq[0] == 1.0 and seq[1] == 1.0 and seq[2] == 3.0 and seq[3] > seq[2],
              "Planer: Abstaende wachsen %s" % seq)
        grades = [db.review.grade_from_attempt(*x) for x in
                  [(False,), (True, True), (True, False, 1), (True, False, 0, 2.0),
                   (True, False, 0, 0.4), (True, False, 0, 1.0)]]
        check(grades == ["again", "again", "hard", "hard", "easy", "good"], "Planer: Bewertung aus Versuch")
        with db.get_conn() as c:
            pid = c.execute("SELECT id FROM puzzles WHERE collection='lichess' LIMIT 1 OFFSET 100").fetchone()[0]
        out = app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=pid, correct=False, ms=9000))
        check(out["review"] and out["review"]["last_grade"] == "again", "Fehlversuch -> Planer (morgen)")
        with db.get_conn() as c:
            c.execute("UPDATE review_items SET due = ? WHERE kind='puzzle' AND ref = ?",
                      ((now - timedelta(days=5)).isoformat(), pid))
        check(db.get_mistake_puzzle("lichess")["id"] == pid, "Faelliges kommt im Auto/UTM-Pfad zuerst")
        check(app_mod.review_next(collection="lichess")["id"] == pid, "GET /api/review/next")
        s = app_mod.review_summary()
        check(s["due"]["puzzle"] >= 1 and len(s["upcoming"]) == 7, "Planer-Uebersicht")
        imp = app_mod.review_import(app_mod.ReviewImportIn(kind="opening_line",
                                    items=[{"ref": "Selbsttest|white", "due": 1700000000000}]))
        check(imp["added"] == 1, "Uebernahme aus dem Browser (localStorage)")
        # Woodpecker
        wp = app_mod.wp_create(app_mod.WoodpeckerIn(name="Selbsttest-WP", size=12, minRating=0,
                                                     maxRating=4000, themes=["fork"], seed=3))
        sid = wp["id"]
        app_mod.wp_cycle(sid)
        n = 0
        while n < 50:
            p = app_mod.wp_next(sid)
            if p.get("cycleDone"):
                break
            app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=p["id"], correct=n % 4 != 0, ms=5000,
                                                   runRef=p["woodpecker"]["runRef"]))
            n += 1
        st = app_mod.wp_get(sid)
        c1 = st["cycles"][0]
        check(n == wp["size"] and c1["finished"] and c1["done"] == wp["size"],
              "Woodpecker: Zyklus 1 komplett (%d Puzzles)" % n)
        app_mod.wp_cycle(sid)
        p = app_mod.wp_next(sid)
        r = app_mod.post_attempt(app_mod.AttemptIn(puzzle_id=p["id"], correct=True, ms=3000,
                                                   runRef=p["woodpecker"]["runRef"]))
        check(r["attemptType"] == "repeat" and app_mod.wp_get(sid)["current"]["targetDays"] == 14,
              "Woodpecker: Zyklus 2 = Wiederholung, Ziel 14 Tage")
        check(app_mod.wp_delete(sid)["ok"], "Woodpecker-Set loeschen")

    def e_block():
        db.THEME_COUNT_CACHE.clear()
        cat = app_mod.themes()
        cat = cat.get("themes", cat) if isinstance(cat, dict) else cat
        groups = {t["token"]: t.get("group") for t in cat}
        check(groups.get("queenEndgame") == "endgameType" and groups.get("anastasiaMate") == "matePattern",
              "Katalog: Endspiel-Typen und Mattbilder als eigene Gruppen")
        check(groups.get("fork") == "motif" and groups.get("rookEndgame") == "endgameType",
              "Katalog: Motive/Phasen unveraendert eingeordnet")
        q = app_mod.minigames.quiz(db.get_random_puzzle(0, 4000, ["fork"], "lichess", gate=False,
                                                        avoid_days=0)["id"])
        check(len(q["options"]) == 4 and q["correct"] in [o["token"] for o in q["options"]],
              "Motiv-Quiz: 4 Antworten inkl. richtiger")
        lad = app_mod.minigames.ladder_next("anastasiaMate", 1, "lichess")
        check("anastasiaMate" in lad["themes"] and "mateIn1" in lad["themes"], "Mattbild-Leiter: Stufe 1")
        check("games" in app_mod.minigames.stats(30), "Minigame-Statistik")

    def f_block():
        with db.get_conn() as c:
            c.executemany("INSERT OR REPLACE INTO puzzles (id, fen, moves, rating, themes, collection, "
                          "firstmove, tags) VALUES (?,?,?,1500,?,?,'solver',?)",
                          [("ST_%02d" % i, "8/8/8/8/8/8/8/8 w - - 0 1", "a1a2",
                            "fromGames mine %s fork short" % ("missed" if i % 3 else "found"),
                            "SelbsttestPartien", "mine") for i in range(9)])
        db.index_themes()
        gm = app_mod.game_motifs()
        fork = next((m for m in gm["motifs"] if m["token"] == "fork"), None)
        check(fork and fork["found"] == 3 and fork["missed"] == 6, "Partie-Motive: gefunden/verpasst je Motiv")
        check(db.META_TOKENS >= {"fromGames", "mine", "missed"}, "Partie-Marker sind Meta (keine Elo)")
        rows = app_mod.lichess_api.parse_history(
            [{"name": "Blitz", "points": [[2026, 10, 2, 905], [2026, 10, 9, 930]]},
             {"name": "Correspondence", "points": [[2026, 0, 1, 1500]]}])
        check(len(rows) == 2 and rows[0]["day"] == "2026-11-02", "Lichess-Verlauf lesen (Monat 0-basiert)")
        _ls = app_mod.lichess_api.engine.load_settings          # v176: ohne eingetragenen Namen pruefen
        app_mod.lichess_api.engine.load_settings = lambda: {}
        try:
            t = app_mod.lichess_api.transfer(user="", weeks=52)
        finally:
            app_mod.lichess_api.engine.load_settings = _ls
        check(t["error"] and isinstance(t["training"], list), "Transfer ohne Lichess-Name: Hinweis + Trainingsmenge")
        check("local" in app_mod.tablebase_status(), "Tablebase-Status")

    def g_block():
        calc = app_mod.calc
        add_calc_puzzle(db)
        app_mod.minigames._LADDER_CACHE.clear()
        lp = {x["token"]: x["steps"] for x in app_mod.minigames.ladder_patterns("SelbsttestCalc")}
        check(lp == {"backRankMate": {1: 0, 2: 1, 3: 0, 4: 0, 5: 0}},
              "Mattbild-Leiter: Zaehlung je Stufe (eine Abfrage) %s" % lp)
        t = calc.line_next(2, "SelbsttestCalc")
        check(t["puzzleId"] == "SC_1" and t["plies"] == 3 and t["orientation"] == "white"
              and t["firstMove"] == "b6a4", "Variante ansagen: Aufgabe (3 Halbzuege, Weiss loest)")
        ok = calc.line_check("SC_1", 2, ["d2d8", "c8d8", "d1d8"])
        check(ok["correct"] and ok["matched"] == 3, "Variante ansagen: richtige Linie")
        bad = calc.line_check("SC_1", 2, ["d2d8", "c8c1", "d1d8"])
        check(not bad["correct"] and bad["firstWrong"] == 1 and bad["wrongIsDefence"],
              "Variante ansagen: andere Verteidigung erwartet")
        short = calc.line_check("SC_1", 2, ["d2d8"])
        check(short["tooShort"] and short["matched"] == 1, "Variante ansagen: zu kurz angesagt")
        try:
            calc.line_check("SC_1", 3, [])
            check(False, "Tiefe groesser als Puzzle -> 400")
        except Exception as exc:  # noqa: BLE001
            check(getattr(exc, "status_code", 0) == 400, "Tiefe groesser als Puzzle -> 400")
        lvl = calc.line_level()
        check(lvl["depth"] == 2 and lvl["n"] == 3 and lvl["recommended"] == 2, "Tiefen-Empfehlung %s" % lvl)
        st = calc.stats(30)
        check(st["modes"]["line"]["n"] == 3 and st["pool"] == {}, "Kalkulations-Statistik + leerer Pool")
        want_r = db.get_puzzle("SC_1")["rating"]
        check(st["modes"]["line"]["avgRating"] == want_r and st["modes"]["line"]["avgDepth"] == 2.0,
              "Kalkulation: Schwierigkeitsschnitt %s (Puzzle %s)"
              % (st["modes"]["line"].get("avgRating"), want_r))
        # Movetrainer-Faecher -> Planer (reines SQL, ohne python-chess)
        now = datetime.now(timezone.utc)
        rep = app_mod.repertoire
        with db.get_conn() as c:
            lid = c.execute("INSERT INTO rep_lines (name, color, created) VALUES ('ST','white',?)",
                            (now.isoformat(),)).lastrowid
            mids = [c.execute("INSERT INTO rep_moves (line_id, fenkey, fen, answers, ply) "
                              "VALUES (?,?,?,?,?)", (lid, "k%d" % i, "f%d" % i, "e2e4", i)).lastrowid
                    for i in range(3)]
            c.execute("INSERT INTO rep_progress VALUES (?,3,4,1,?)",
                      (mids[0], (now - timedelta(days=10)).isoformat()))
            c.execute("INSERT INTO rep_progress VALUES (?,1,1,0,?)", (mids[1], now.isoformat()))
        n1, n2 = rep.sync_review(), rep.sync_review()
        check(n1 == 2 and n2 == 0, "Movetrainer-Faecher uebernommen (2), zweiter Lauf idempotent")
        check(rep.line_stats(lid)["faellig"] == 1, "Movetrainer: 1 Karte heute faellig")
        with db.get_conn() as c:
            c.execute("DELETE FROM review_items WHERE kind = 'puzzle'")
            wrong = c.execute("SELECT COUNT(*) FROM attempts WHERE correct = 0").fetchone()[0]
        seeded = db.review_seed_if_empty()
        check(wrong == 0 or seeded > 0,
              "Alte Fehler kommen in den Planer, obwohl Movetrainer-Karten schon da sind (%d)" % seeded)
        rep.rep_delete(lid)
        with db.get_conn() as c:
            left = c.execute("SELECT COUNT(*) FROM review_items WHERE kind='rep_card'").fetchone()[0]
        check(left == 0, "Linie loeschen raeumt den Planer mit auf")
        # Alte gleichnamige Tabelle mit anderem Aufbau (v60-Patch) darf den Start nicht kippen
        import sqlite3
        from backend.db import core as dbcore
        mem = sqlite3.connect(":memory:")
        mem.executescript("CREATE TABLE attempt_rating_events (id INTEGER PRIMARY KEY, "
                          "attempt_id INTEGER, theme TEXT, elo_before REAL); "
                          "CREATE INDEX idx_are_attempt ON attempt_rating_events(attempt_id); "
                          "INSERT INTO attempt_rating_events VALUES (1, 7, 'fork', 1500);")
        moved = dbcore._retire_incompatible(mem, "attempt_rating_events",
                                            ("attempt_id", "key", "ts"))
        mem.executescript("CREATE TABLE IF NOT EXISTS attempt_rating_events (attempt_id INTEGER, "
                          "key TEXT, ts TEXT); CREATE INDEX IF NOT EXISTS idx_are_key ON "
                          "attempt_rating_events(key, ts); CREATE INDEX IF NOT EXISTS "
                          "idx_are_attempt ON attempt_rating_events(attempt_id);")
        kept = mem.execute("SELECT COUNT(*) FROM %s" % moved).fetchone()[0] if moved else 0
        idx = mem.execute("SELECT tbl_name FROM sqlite_master WHERE name='idx_are_attempt'").fetchone()
        again = dbcore._retire_incompatible(mem, "attempt_rating_events", ("attempt_id", "key", "ts"))
        check(moved and kept == 1 and idx and idx[0] == "attempt_rating_events" and again is None,
              "Alte attempt_rating_events (anderer Aufbau) beiseitegelegt, neue angelegt")
        mem.close()
        tt = app_mod.technique_trainer
        real_ready = tt._engine_ready
        tt._engine_ready = lambda: False           # ohne Stockfish
        try:
            tl = tt.technique_list()
        finally:
            tt._engine_ready = real_ready
        avail = {t["token"]: t["available"] for t in tl["techniques"]}
        check(len(avail) == 8 and avail["lucena"] and not avail["durchbruch"],
              "Technik-Training: ohne Stockfish 7 von 8 Techniken (Durchbruch braucht die Engine)")
        try:
            app_mod.api_generate_quiet(app_mod.QuietIn(engine="x", name="lichess", user="u"))
            check(False, "Vergleichsstellungen holen: Lichess-Sammlung abgelehnt")
        except Exception as exc:  # noqa: BLE001
            check(getattr(exc, "status_code", 0) == 400 and not app_mod.GEN_STATE["running"],
                  "Vergleichsstellungen holen: Lichess-Sammlung abgelehnt (400)")
        st = app_mod.calc.calc_pool_status("gibtsnicht")
        check(st == {}, "Pool-Status je Sammlung")
        import asyncio
        try:
            asyncio.run(app_mod.drills.drill_analyse(app_mod.drills.AnalyseIn(fen="kaputt")))
            check(False, "Puzzle-Analyse: ungueltige Stellung abgelehnt")
        except Exception as exc:  # noqa: BLE001
            check(getattr(exc, "status_code", 0) == 400, "Puzzle-Analyse: ungueltige Stellung -> 400")

    for name, fn in (("Block A", a_block), ("Block B", b_block), ("Block D", d_block),
                     ("Block E", e_block), ("Block F", f_block), ("Block G", g_block)):
        step(name, fn)


# Legales Mini-Puzzle: 1...Sa4 2.Td8+ Txd8 3.Txd8# (Grundreihe)
CALC_FEN = "2r3k1/5ppp/1n6/8/8/8/3R1PPP/3R2K1 b - - 0 1"


def add_calc_puzzle(db):
    with db.get_conn() as c:
        c.execute("INSERT OR REPLACE INTO puzzles (id, fen, moves, rating, themes, collection, "
                  "firstmove, tags) VALUES ('SC_1', ?, 'b6a4 d2d8 c8d8 d1d8', 1500, "
                  "'short backRankMate mateIn2', 'SelbsttestCalc', 'opponent', '')", (CALC_FEN,))
    db.index_themes()


def test_chess_logic(db):
    """Neue Brett-Logik (v149) an Stellungen mit bekannter Loesung pruefen."""
    head("6b. Brett-Logik: Minigames, Motiv-Tagger, Techniken")
    try:
        import chess  # noqa: F401
    except ImportError:
        print("  --      python-chess fehlt in diesem Python - uebersprungen")
        return
    # Eigene Test-Datenbank: minigames.check speichert ueber drills.record. Ohne das
    # zeigte der Pfad noch in den Temp-Ordner von test_chess_parts, der da schon
    # geloescht ist (fiel frueher nur nicht auf, weil offene Verbindungen unter
    # Windows das Loeschen verhinderten - seit F6 werden sie geschlossen).
    tmp = Path(tempfile.mkdtemp(prefix="pt_selftest_"))
    try:
        redirect_data(db, tmp, split=False)
        from backend import drills, minigames, motif_tagger, techniques
        db.init_db()
        drills.init_db()
        sol = minigames.solution
        check(sol("hanging", "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1") == ["d5"], "Haengt was?: ungedeckte Dame")
        check(sol("forks", "2r1k3/8/8/8/4N3/8/8/4K3 w - - 0 1") == ["d6"], "Gabelfelder: Sd6 (Koenig + Turm)")
        check(sol("pins", "4k3/4r3/8/8/8/8/8/4R1K1 b - - 0 1") == ["e7"], "Gefesselt?: Turm e7 am Koenig")
        cct = sol("cct", "4k3/8/8/8/8/8/8/R3K3 w - - 0 1")
        check(cct["checks"] == ["a1a8"] and not cct["captures"], "CCT: einziges Schach Ta8")
        promo = sol("cct", "7k/4P3/8/8/8/8/8/K7 w - - 0 1")
        allp = [u for v in promo.values() for u in v if u.startswith("e7e8")]
        check(allp == ["e7e8q"] and promo["checks"] == ["e7e8q"],
              "CCT/A5b: Umwandlung zaehlt einmal je Feldpaar (Dame zuerst)")
        knight = sol("cct", "8/4P1k1/8/8/8/8/8/K7 w - - 0 1")
        from backend import minigames as _mg
        _rec = _mg.drills.record
        _mg.drills.record = lambda *a, **k: None          # nichts speichern
        try:
            res = _mg.check("cct", "8/4P1k1/8/8/8/8/8/K7 w - - 0 1", ["e7e8q"])
        finally:
            _mg.drills.record = _rec
        check("e7e8n" in knight["checks"] and "e7e8n" in res["hits"] and not res["wrong"],
              "CCT/A5b: Springer-Umwandlung mit Schach, Brett schickt e7e8q -> Treffer")
        res = minigames.check("hanging", "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", ["d5", "e8"])
        check(res["hits"] == ["d5"] and res["wrong"] == ["e8"] and not res["perfect"], "Minigame-Auswertung")
        t1 = motif_tagger.tag("2r1k3/8/8/8/4N3/8/8/4K3 w - - 0 1", ["e4d6", "e8e7", "d6c8"])
        check("fork" in t1, "Tagger: Gabel erkannt %s" % t1)
        t2 = motif_tagger.tag("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", ["a1a8"])
        check({"mateIn1", "backRankMate"} <= set(t2), "Tagger: Grundreihenmatt in 1 %s" % t2)
        c1 = dict(techniques.classify("1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", ["c1c4"]))
        check("lucena" in c1, "Technik: Lucena erkannt %s" % c1)
        c2 = dict(techniques.classify("8/8/8/4k3/8/4K3/4P3/8 w - - 0 1", ["e3d3"]))
        check("opposition" in c2, "Technik: Opposition erkannt %s" % c2)
    except Exception as exc:  # noqa: BLE001
        if _ist_fehlend(exc):
            skip("Brett-Logik")
        else:
            traceback.print_exc(limit=3)
            check(False, "Brett-Logik: %r" % exc)
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


def test_chess_parts(db):
    head("6. Movetrainer / Minigames")
    try:
        import chess  # noqa: F401
    except ImportError:
        print("  --      python-chess fehlt in diesem Python - uebersprungen")
        return
    tmp = Path(tempfile.mkdtemp(prefix="pt_selftest_"))
    try:
        redirect_data(db, tmp, split=False)
        from backend import drills, repertoire
        from backend import drill_positions as DP
        db.init_db()
        drills.init_db()
        repertoire.init_db()
        p = DP.CALC[0]
        res = [drills.evaluate_see(p["fen"], p["square"], a)["correct"] for a in ("schlagen", "nicht")]
        check(res.count(True) == 1, "Abtauschrechnung: genau eine Antwort richtig")
        out = repertoire.import_pgn("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3... Nf6 4. O-O) 4. Ba4 *",
                                    "Selbsttest", "white")
        line_id = out.get("lineId")
        tree = repertoire.build_tree(line_id) if line_id else None
        check(tree and tree.get("root"), "Repertoire-Import + Variantenbaum")
        card = repertoire.next_card(line_id, "learn")
        a = repertoire.answer(card["moveId"], "a1a1")
        with db.get_conn() as c:
            r = c.execute("SELECT last_grade FROM review_items WHERE kind='rep_card' AND ref=?",
                          (str(card["moveId"]),)).fetchone()
        check(not a["correct"] and r and r[0] == "again", "Movetrainer-Antwort -> Planer (again)")
        with db.get_conn() as c:
            c.execute("UPDATE review_items SET due='2000-01-01' WHERE kind='rep_card'")
        due = repertoire.next_card(line_id, "due")
        check(due and due["moveId"] == card["moveId"], "Movetrainer-Modus 'due'")
        test_calc_chess(db)
        test_quiet_from_games(db)
        test_technique_chess(db)
    except Exception as exc:  # noqa: BLE001
        if _ist_fehlend(exc):
            skip("Movetrainer/Minigames")
        else:
            traceback.print_exc(limit=3)
            check(False, "Movetrainer/Minigames: %r" % exc)
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


def test_calc_chess(db):
    """Kalkulationsmodi mit Brett-Logik; Engine durch feste Antworten ersetzt."""
    from backend import calc, engine
    import chess
    calc.init_db()
    add_calc_puzzle(db)
    # Was droht?
    t = calc.threat_next("SelbsttestCalc")
    check(t["orientation"] == "black" and t["fen"].split()[1] == "b", "Was droht?: Verteidiger am Zug")
    r1, r2 = calc.threat_check("SC_1", "d2d8"), calc.threat_check("SC_1", "g1f1")
    check(r1["correct"] and r1["threatSan"] == "Rd8+" and not r2["correct"] and r2["legal"],
          "Was droht?: Drohung Td8+ erkannt, anderer Zug falsch")
    # Variante ansagen mit Brett: SAN der Loesung
    ok = calc.line_check("SC_1", 2, ["d2d8", "c8d8", "d1d8"])
    check(ok["solutionSan"] == ["Rd8+", "Rxd8", "Rxd8#"], "Variante ansagen: Loesung als SAN")
    # Abtauschkette
    b = chess.Board("8/8/4k3/3p4/8/8/8/3RK3 w - - 0 1")
    v, seq = calc.exchange_line(b, chess.D5)
    check(v == -4 and [m.uci() for m in seq] == ["d1d5", "e6d5"], "Abtauschkette: Txd5 Kxd5 = -4")
    v2, _ = calc.exchange_line(chess.Board("4k3/8/8/3p4/8/8/8/3RK3 w - - 0 1"), chess.D5)
    check(v2 == 1, "Abtauschkette: ungedeckter Bauer = +1")
    ex = calc.exchange_check("8/8/4k3/3p4/8/8/8/3RK3 w - - 0 1", "d5", "-4")
    check(ex["correct"] and ex["sequence"] == ["Rxd5", "Kxd5"], "Abtauschkette: Auswertung")
    # Engine-Teile mit fester Antwort
    real = engine.analyse

    def fake(fen, depth=18, multipv=1, use_cache=True):
        lines = [{"rank": 1, "move": "a1a2", "san": "x", "cp": 30, "mate": None, "pv": []},
                 {"rank": 2, "move": "a1a3", "san": "y", "cp": 10, "mate": None, "pv": []}]
        board = chess.Board(fen)
        legal = [m.uci() for m in board.legal_moves][:multipv]
        out = []
        for i, u in enumerate(legal):
            out.append({"rank": i + 1, "move": u, "san": board.san(chess.Move.from_uci(u)),
                        "cp": 30 - 10 * i, "mate": None, "pv": []})
        return out or lines[:multipv]
    engine.analyse = fake
    try:
        res = calc.fill_pool(1, 8, "SelbsttestCalc")
        check(res["added"] == 1 and calc.pool_status()["quiet"] == 1, "Pool: ruhige Stellung aufgenommen")
        neg, pos = calc.spot_next("SelbsttestCalc", share=0.0), calc.spot_next("SelbsttestCalc", share=1.0)
        check(neg["taskId"].startswith("pool:") and pos["taskId"] == "pz:SC_1",
              "Ist hier was?: Positiv- und Negativaufgabe")
        a = calc.spot_check(neg["taskId"], "no")
        b2 = calc.spot_check(pos["taskId"], "yes", "d2d8")
        c3 = calc.spot_check(pos["taskId"], "no")
        check(a["outcome"] == "correctReject" and b2["outcome"] == "hit" and c3["outcome"] == "miss",
              "Ist hier was?: richtig abgelehnt / Treffer / uebersehen")
        st = calc.stats(30)["modes"]["spot"]
        check(st["recognized"] == 0.5 and st["falseAlarm"] == 0.0, "Ist hier was?: Erkennungsquote")
        fen = chess.Board(CALC_FEN)
        fen.push(chess.Move.from_uci("b6a4"))
        legal = [m.uci() for m in fen.legal_moves]
        cc = calc.candidates_check(fen.fen(), legal[:2] + [legal[-1]], legal[0], 8)
        check(cc["correct"] and len(cc["hits"]) == 2 and cc["score"] == 4,
              "Kandidaten zuerst: 2 Treffer + bester Zug")
    finally:
        engine.analyse = real


def test_quiet_from_games(db):
    """Vergleichsstellungen ohne Taktik aus eigenen Partien (Generator + Ist hier was?)."""
    import io
    import chess
    import chess.engine
    import chess.pgn
    from backend import calc
    from backend import generate_puzzles as gen
    pgn = ("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Re1 a6 "
           "8. a4 h6 9. Nbd2 Be6 10. Bxe6 fxe6 11. b4 Ba7 12. a5 Qe8 13. Bb2 Qg6 "
           "14. Nf1 Nh5 15. Ng3 Nf4 16. Kh1 Rf7 17. Qd2 Raf8 18. Rf1 Kh8 *")
    game = chess.pgn.read_game(io.StringIO(pgn))

    class FakeEngine:     # immer: bester Zug +0,3, zweitbester +0,1 -> ruhig
        def analyse(self, board, limit, multipv=1):
            legal = list(board.legal_moves)[:max(1, multipv)]
            out = [{"score": chess.engine.PovScore(chess.engine.Cp(30 - 20 * i), board.turn),
                    "pv": [m]} for i, m in enumerate(legal)]
            return out if multipv > 1 else out[0]

    items = gen.quiet_from_game(FakeEngine(), game, chess.engine.Limit(depth=1), chess.WHITE)
    fens = [chess.Board(q["fen"]) for q in items]
    check(0 < len(items) <= gen.QUIET_PER_GAME and all(b.turn == chess.WHITE and
          b.fullmove_number >= gen.QUIET_MIN_MOVE for b in fens),
          "Partie: %d ruhige Stellungen, nur eigene Zuege ab Zug %d"
          % (len(items), gen.QUIET_MIN_MOVE))
    n = gen.store_quiet("SelbsttestPartie", items, 1)
    check(n == len(items) and calc.pool_status("SelbsttestPartie").get("quiet") == n,
          "Partie: Vergleichsstellungen gespeichert (%d)" % n)
    task = calc.spot_next("SelbsttestPartie", 1400, 1600, share=0.0)
    res = calc.spot_check(task["taskId"], "no")
    st = calc.stats(30)["modes"]["spot"]["bySource"].get("SelbsttestPartie", {})
    check(res["outcome"] == "correctReject" and st.get("n") == 1,
          "Ist hier was? mit eigener Partie-Stellung, getrennt ausgewertet")
    gen.store_quiet("SelbsttestPartie", [], 1)
    check(not calc.pool_status("SelbsttestPartie"), "Partie: Neu-Erzeugen ersetzt den Bestand")
    # Puzzle-Analyse: Bewertung fuer Weiss umgerechnet (Schwarz am Zug -> Vorzeichen)
    import asyncio
    from backend import drills, engine as eng
    real = eng.analyse
    eng.analyse = lambda fen, depth=16, multipv=1, use_cache=True: [
        {"rank": 1, "move": "e7e5", "san": "e5", "cp": 40, "mate": None, "pv": ["e5"]}]
    try:
        r = asyncio.run(drills.drill_analyse(drills.AnalyseIn(
            fen="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", multipv=3)))
        check(r["lines"][0]["cpWhite"] == -40 and r["depth"] == 16,
              "Puzzle-Analyse: Bewertung aus Sicht von Weiss")
    finally:
        eng.analyse = real


def test_technique_chess(db):
    """Technik-Generator + Spiel gegen die Tablebase, Tablebase durch feste Antworten ersetzt."""
    from backend import technique_trainer as tt
    import chess
    tt.init_db()
    mode = {"v": "gen"}

    def fake_tb(fen, online=True):
        b = chess.Board(fen)
        legal = [m.uci() for m in b.legal_moves]
        wdl = {"gen": 2, "keep": -2, "lose": 0}[mode["v"]]
        moves = [{"uci": u, "san": u, "wdl": 2 if i == 0 else -2} for i, u in enumerate(legal)]
        return {"wdl": wdl, "moves": moves, "source": "test"}

    real = tt.tb_eval
    tt.tb_eval = fake_tb
    try:
        res = tt.generate("lucena", 1, online=True, rng=random.Random(3))
        check(res["added"] == 1, "Technik-Generator: Lucena-Stellung erzeugt (%d Versuche)" % res["tried"])
        pos = tt.get_position(res["ids"][0])
        board = chess.Board(pos["fen"])
        check(pos["goal"] == "win" and dict(tt.techniques.classify(pos["fen"], [
            next(iter(board.legal_moves)).uci()])).get("lucena"), "Technik-Generator: Muster = Lucena")
        mv = None
        for m in board.legal_moves:
            b2 = board.copy()
            b2.push(m)
            if not m.promotion and not b2.is_game_over():
                mv = m.uci()
                break
        mode["v"] = "keep"
        r1 = tt.play_move(pos["id"], pos["fen"], mv, 0)
        check(r1["status"] == "continue" and r1.get("reply") and r1["ply"] == 1,
              "Technik-Training: Zug haelt Gewinn, Tablebase antwortet")
        mode["v"] = "lose"
        r2 = tt.play_move(pos["id"], pos["fen"], mv, 0)
        check(r2["status"] == "failed" and r2["goodMoves"] and r2["review"]["intervalDays"] == 1.0,
              "Technik-Training: Gewinn verschenkt -> gute Zuege + Planer morgen")
        lst = {t["token"]: t for t in tt.technique_list()["techniques"]}
        check(lst["lucena"]["stored"] == 1, "Technik-Training: Bestand je Technik")
    finally:
        tt.tb_eval = real
    test_breakthrough(tt)


def test_breakthrough(tt):
    """Durchbruch: Stockfish statt Tablebase (Engine durch feste Antworten ersetzt)."""
    import chess
    state = {"mode": "gen", "me": chess.WHITE}

    def fake_analyse(fen, depth=18, multipv=1, use_cache=True):
        b = chess.Board(fen)
        legal = list(b.legal_moves)
        br = [m for m in legal if tt._is_breakthrough_move(b, m)]
        order = br + [m for m in legal if m not in br]
        out = []
        for i, m in enumerate(order[:max(1, multipv)]):
            if b.turn == state["me"] or state["mode"] == "gen":
                cp = 900 if (i == 0 and br) else 0
            else:
                cp = -900 if state["mode"] == "keep" else 0
            out.append({"rank": i + 1, "move": m.uci(), "san": b.san(m), "cp": cp,
                        "mate": None, "pv": []})
        return out

    real_an, real_ready = tt.engine.analyse, tt._engine_ready
    tt.engine.analyse, tt._engine_ready = fake_analyse, (lambda: True)
    try:
        res = tt.generate("durchbruch", 1, rng=random.Random(5))
        check(res["added"] == 1, "Durchbruch: Stellung per Engine erzeugt (%d Versuche)" % res["tried"])
        pos = tt.get_position(res["ids"][0])
        board = chess.Board(pos["fen"])
        state["me"] = board.turn
        brk = [m for m in board.legal_moves if tt._is_breakthrough_move(board, m)]
        check(pos["source"] == "engine" and brk and len(board.pieces(chess.PAWN, board.turn)) >= 2,
              "Durchbruch: Bauernstellung mit Durchbruchzug (%s)" % board.san(brk[0]) if brk else "-")
        state["mode"] = "keep"
        r1 = tt.play_move(pos["id"], pos["fen"], brk[0].uci(), 0)
        check(r1["status"] == "continue" and r1.get("reply"), "Durchbruch: richtiger Zug, Engine antwortet")
        other = next(m for m in board.legal_moves if m not in brk)
        state["mode"] = "lose"
        r2 = tt.play_move(pos["id"], pos["fen"], other.uci(), 0)
        check(r2["status"] == "failed" and board.san(brk[0]) in r2["goodMoves"],
              "Durchbruch: falscher Zug -> Durchbruch als guter Zug gezeigt")
        lst = {t["token"]: t for t in tt.technique_list()["techniques"]}
        check(lst["durchbruch"]["available"] and lst["durchbruch"]["via"] == "engine",
              "Durchbruch: in der Technikliste verfuegbar (Engine)")
    finally:
        tt.engine.analyse, tt._engine_ready = real_an, real_ready


# ------------------------------------------------------------- 6. JS
def test_weakness(db):
    """Schwaechen-Analyse (Plan 2026-12-19): erfundene Loeser mit bekannter Schwaeche."""
    head("9. Schwaechen-Analyse gegen normal")
    import random
    from backend import weakness as W
    tmp = Path(tempfile.mkdtemp(prefix="pt_selftest_"))
    try:
        redirect_data(db, tmp, split=False)
        db.init_db()
        motifs = W.motif_tokens()
        keys = [k for k, _ in motifs]
        check("defensiveMove" in keys and len(keys) >= 27, "Verteidigungszug wird mit ausgewertet (%d Motive)" % len(keys))
        res = W.analyse(W.simulate(100, keys, seed=1), motifs)
        check(res["curve"] is None and bool(res.get("reason")), "unter %d Versuchen: kein Urteil" % W.MIN_CURVE)
        clean = W.analyse(W.simulate(1500, keys, seed=11), motifs, runs=150)
        check(not [m for m in clean["motifs"] if m["level"] == "gesichert"],
              "Loeser ohne Schwaeche: nichts 'gesichert' (Schwelle %.2f)" % clean["threshold"])
        weak = W.analyse(W.simulate(1500, keys, {"intermezzo": 0.25}, seed=12), motifs, runs=150)
        top = weak["motifs"][0]
        check(top["token"] == "intermezzo" and top["level"] == "gesichert" and top["diff"] < -0.12,
              "eingebaute Schwaeche (25 Punkte) erkannt: %s %+.0f Punkte, %s"
              % (top["label"], 100 * top["diff"], top["level"]))
        others = [m for m in weak["motifs"][1:] if m["level"] == "gesichert" and m["diff"] < 0]
        check(not others, "kein anderes Motiv faelschlich als Schwaeche gesichert")
        m2 = {m["token"]: m for m in weak["motifs"]}
        check(all(abs(m["shrunk"]) <= abs(m["diff"]) + 1e-9 for m in m2.values()),
              "Daempfung zieht kleine Mengen zum Normalwert")
        # Zaehlbasis + Auffaelligkeiten aus der Datenbank: Roentgen nur bei schweren Puzzles
        # (wie nach der Vermessung) darf nicht als Schwaeche gemeldet werden.
        rng = random.Random(2)
        sim = W.simulate(1600, keys, {"intermezzo": 0.25}, seed=7)
        with db.get_conn() as c:
            for i, (r, ok, ms) in enumerate(sim):
                if "xRayAttack" in ms:
                    r, ok = 2150, (1 if rng.random() < 0.2 else 0)
                c.execute("INSERT INTO attempts (puzzle_id, rating, themes, correct, ts, ms) "
                          "VALUES (?,?,?,?,datetime('now'),20000)", ("W%d" % i, r, " ".join(ms), ok))
            c.execute("INSERT INTO attempts (puzzle_id, rating, themes, correct, ts) "
                      "VALUES ('W1', 1500, 'fork', 0, datetime('now'))")
            c.execute("INSERT INTO attempts (puzzle_id, rating, themes, correct, ts) "
                      "VALUES ('G1', 1500, 'fork fromGames', 0, datetime('now'))")
        rows = W.load_rows()
        check(len(rows) == 1600, "Zaehlbasis: erste Versuche ohne Wiederholung und Partie-Puzzles (%d)" % len(rows))
        f = db.get_findings()["findings"]
        mw = [x for x in f if x["kind"] == "motif_weak"]
        thr = [x for x in f if x["kind"] == "acc_threshold"]
        check(any(x["detail"]["motif"] == "intermezzo" for x in mw)
              and not any(x["detail"]["motif"] == "xRayAttack" for x in mw),
              "Auffaelligkeiten: Zwischenzug gemeldet, Roentgen (nur schwere Puzzles) nicht")
        check(thr and thr[0]["detail"]["threshold"] >= 1400,
              "Auffaelligkeiten: Schwelle der Gesamtquote sinnvoll (ab %s)" % (thr[0]["detail"]["threshold"] if thr else "-"))
        db.init_error_types()
        spots = db.get_error_profile()["spots"]
        # Quelle Meisterpartien (UI-Vorschau "gegen normal"): deutlich schwerer -> eigener Normalwert,
        # dadurch wird kein Motiv nur wegen seiner Meister-Puzzles zur Schwaeche
        rng2 = random.Random(5)
        src_rows = []
        for r, ok, ms in W.simulate(1500, keys, seed=31):
            if rng2.random() < 0.15:
                src_rows.append((r, 1 if rng2.random() < 0.3 else 0, ms + (W.SOURCE_KEY,)))
            else:
                src_rows.append((r, ok, ms))
        sres = W.analyse(src_rows, motifs, runs=100, adjust_sources=True)
        src = (sres.get("sources") or [{}])[0]
        false_weak = [m["label"] for m in sres["motifs"] if m["level"] == "gesichert" and m["diff"] < 0]
        check(src.get("adjusted") and src.get("diff", 0) < -0.1 and not false_weak,
              "Meisterpartien: eigener Normalwert (%+.0f Punkte, %s Puzzles), kein Motiv faelschlich schwach %s"
              % (100 * src.get("diff", 0), src.get("n"), false_weak or ""))
        rep0 = W.report(0)
        rep7 = W.report(7)
        check(rep0["n"] == 1600 and len(rep0["motifs"]) == len(keys) and rep7["n"] <= rep0["n"],
              "/api/weakness: Bericht gesamt (%d) und 7 Tage (%d)" % (rep0["n"], rep7["n"]))
        if not fehlt("dev_explain"):
            from backend import dev_explain
            dev = dev_explain.build("lichess")
            broken = [s["title"] for s in dev["sections"] if str(s.get("info", "")).startswith("Fehler:")]
            check(len(dev["sections"]) == 6 and not broken and all(s["formula"] for s in dev["sections"])
                  and len(dev["sections"][0]["rows"]) >= 20,
                  "Entwickler-Ansicht 'So wird gerechnet': 6 Abschnitte mit Formeln und Werten%s"
                  % ("" if not broken else " - Fehler in " + ", ".join(broken)))
        check(all("bandAccuracy" in s and s["accuracy"] < s["bandAccuracy"] for s in spots),
              "Fehlerprofil vergleicht mit dem Band aller Motive (%d Stellen)" % len(spots))
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc(limit=3)
        check(False, "Schwaechen-Analyse: %r" % exc)
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


def test_js():
    head("7. JavaScript-Syntax")
    node = shutil.which("node")
    if not node:
        print("  --      Node nicht gefunden - uebersprungen")
        return
    js = ROOT / "static" / "js"
    for f in sorted(js.rglob("*.js")):
        r = subprocess.run([node, "--check", str(f)], capture_output=True, text=True)
        name = f.relative_to(js).as_posix()
        check(r.returncode == 0, "node --check %s%s" % (name, "" if r.returncode == 0
                                                     else ": " + r.stderr.strip()[:200]))
    # Module unter js/lib: Importierbarkeit + Unit-Tests der reinen Funktionen
    r = subprocess.run([node, str(ROOT / "tools" / "js_selftest.mjs")], capture_output=True, text=True)
    last = (r.stdout.strip().splitlines() or ["(keine Ausgabe)"])[-1]
    check(r.returncode == 0, "JS-Modultests (tools/js_selftest.mjs): %s%s"
          % (last, "" if r.returncode == 0 else "\n" + (r.stdout + r.stderr)[-600:]))
    test_eslint()


def test_eslint():
    """C6: ESLint (no-undef, == und leere catch). Laeuft nur, wenn eslint im Projekt
    installiert ist (npm install --save-dev eslint globals). Vorerst nur als Hinweis:
    die Liste der projektweiten Namen in tools/eslint.config.mjs ist noch nicht an einem
    echten Lauf abgeglichen - erst danach wird no-undef zum Fehler gemacht."""
    node = shutil.which("node")
    cli = ROOT / "node_modules" / "eslint" / "bin" / "eslint.js"
    if not node or not cli.exists():
        print("  --      ESLint nicht installiert (npm install --save-dev eslint globals) - uebersprungen")
        return
    r = subprocess.run([node, str(cli), "-c", str(ROOT / "tools" / "eslint.config.mjs"), "--format", "json",
                        str(ROOT / "static" / "js")], capture_output=True, text=True, cwd=str(ROOT))
    try:
        files = json.loads(r.stdout)
    except ValueError:
        print("  --      ESLint lief nicht durch: %s" % (r.stderr or r.stdout).strip()[:300])
        return
    errs, warns = [], 0
    for f in files:
        for m in f.get("messages", []):
            if m.get("severity") == 2:
                errs.append("%s:%s %s" % (os.path.basename(f.get("filePath", "")), m.get("line"), m.get("message")))
            else:
                warns += 1
    print("  HINWEIS ESLint: %d x no-undef, %d Warnungen (== / leere catch)" % (len(errs), warns))
    for e in errs[:15]:
        print("            " + e)


def main() -> int:
    print("Puzzletrainer-Selbsttest")
    print("Python:", sys.executable)
    try:
        import fastapi  # noqa: F401
    except ImportError as exc:
        # Den echten Grund zeigen: "fehlt" ist oft nur eine kaputte Abhaengigkeit
        traceback.print_exc()
        print("\nfastapi laesst sich in DIESEM Python nicht importieren (%s: %s)."
              % (type(exc).__name__, exc))
        print("Ist es installiert, liegt es an einer Abhaengigkeit (siehe Meldung oben).")
        print("Sonst mit dem Python starten, das auch uvicorn startet, z. B."
              "  C:\\Users\\<Name>\\anaconda3\\python.exe tools/selftest.py")
        return 2
    import app as app_mod
    from backend import db
    test_delivery(app_mod)
    test_package(db)
    test_mode(app_mod, db, split=False)
    test_mode(app_mod, db, split=True)
    test_chess_parts(db)
    test_chess_logic(db)
    test_weakness(db)
    test_js()
    bad = [t for ok, t in RESULTS if not ok]
    print("\n%d Pruefungen, %d Fehler." % (len(RESULTS), len(bad)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
