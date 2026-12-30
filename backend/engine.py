"""Stockfish-Anbindung fuer die Minigames.

Ein einziger, dauerhaft laufender Engine-Prozess. Das ist moeglich, weil laut
Absprache nie Trainer und Minigame gleichzeitig laufen - dadurch reicht eine
simple Sperre statt einer Warteschlange.

WICHTIG (uvicorn ist single-threaded):
    engine.analyse() blockiert. Aus einem FastAPI-Endpunkt heraus NIE direkt
    aufrufen, sondern ueber run_blocking() - das schiebt den Aufruf in einen
    Threadpool, sonst friert die gesamte App fuer die Rechenzeit ein.

Python 3.9-kompatibel (kein "X | None").
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import logging
import threading
from typing import Optional, List, Dict, Any

from . import db
from .paths import SETTINGS_FILE

try:
    import chess
    import chess.engine
    HAVE_CHESS = True
except ImportError:                                   # pip install chess
    HAVE_CHESS = False


DEFAULT_PATH = ""            # kein fester Pfad: install.py holt Stockfish und traegt den Pfad ein

# Zwei Betriebsprofile. Umschaltbar zur Laufzeit, kein Neustart noetig.
# Merke: fuer Analyse bringt Hash mehr als Threads, weil sich die Stellungen
# einer Partie stark ueberlappen.
PROFILES = {
    "spar":    {"Threads": 1, "Hash": 128},
    "vollgas": {"Threads": max(1, (os.cpu_count() or 2) - 1), "Hash": 1024},
}

_log = logging.getLogger("puzzletrainer.engine")
_engine = None                      # chess.engine.SimpleEngine
# RLock, NICHT Lock: set_profile() ruft ueber save_settings() -> shutdown()
# erneut in den gesperrten Bereich. Mit einem einfachen Lock war das ein
# Deadlock - danach hing jede Engine-Anfrage dauerhaft.
_lock = threading.RLock()
_current_profile = "vollgas"


# --------------------------------------------------------------- Einstellungen
def load_settings() -> Dict[str, Any]:
    data = {"path": DEFAULT_PATH, "profile": "vollgas",
            # Lichess Opening Explorer: persoenlicher Token, KEINE Scopes noetig.
            # Anlegen unter https://lichess.org/account/oauth/token
            "lichessToken": "",
            "explorerRatings": "1400,1600,1800",
            "explorerSpeeds": "blitz,rapid",
            # Lichess-Name fuer Transfer-Messung und Partien-Import (oeffentlich)
            "lichessUser": "",
            # Syzygy-Endspieltabellen lokal (leer = Online-Tablebase von Lichess)
            "syzygyPath": ""}
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as fh:
            data.update(json.load(fh))
    except FileNotFoundError:
        pass                        # noch nie gespeichert -> Vorgaben
    except (OSError, ValueError) as e:
        _log.warning("engine_settings.json nicht lesbar (%s) - Vorgaben werden benutzt.", e)
    return data


_settings_lock = threading.RLock()


def update_settings(mutate) -> Dict[str, Any]:
    """Code-Pruefung F7: Einstellungsdatei lesen, aendern, sicher zurueckschreiben.

    mutate(data) aendert das dict. Eine Sperre verhindert, dass sich zwei gleichzeitige
    Speichervorgaenge ueberschreiben; geschrieben wird in eine Nebendatei, die dann mit
    os.replace getauscht wird - ein Absturz mitten im Schreiben laesst die alte Datei heil.
    Darin liegen Stockfish-Pfad, Lichess-Token und Coach-Schluessel."""
    with _settings_lock:
        data = load_settings()
        mutate(data)
        tmp = str(SETTINGS_FILE) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, str(SETTINGS_FILE))
        return data


def save_settings(path: Optional[str] = None,
                  profile: Optional[str] = None,
                  token: Optional[str] = None,
                  ratings: Optional[str] = None,
                  speeds: Optional[str] = None,
                  user: Optional[str] = None,
                  syzygy: Optional[str] = None) -> Dict[str, Any]:
    box = {}

    def mutate(data):
        box["old_path"] = data.get("path")
        if user is not None:
            data["lichessUser"] = user.strip()
        if syzygy is not None:
            data["syzygyPath"] = syzygy.strip()
        if token is not None:
            data["lichessToken"] = token.strip()
        if ratings is not None:
            data["explorerRatings"] = ratings.strip()
        if speeds is not None:
            data["explorerSpeeds"] = speeds.strip()
        if path:
            data["path"] = path
        if profile in PROFILES:
            data["profile"] = profile

    data = update_settings(mutate)
    changed_path = bool(path) and path != box.get("old_path")
    if changed_path:
        shutdown()                  # nur ein neuer Pfad braucht einen Neustart
    return data


# ------------------------------------------------------------------- Lebenszyklus
def _start():
    global _engine, _current_profile
    if not HAVE_CHESS:
        raise RuntimeError("python-chess fehlt. Bitte: pip install chess")
    cfg = load_settings()
    path = cfg.get("path") or DEFAULT_PATH
    if not os.path.exists(path):
        raise RuntimeError("Stockfish nicht gefunden: %s" % (path or "noch nicht eingerichtet (python install.py)"))
    # Windows: uvicorn setzt teils die SelectorEventLoop-Policy. Die kann keine
    # Subprozesse starten -> NotImplementedError ohne Text. Fuer den Start kurz
    # auf Proactor umschalten; die Engine behaelt ihre Schleife danach.
    old_policy = None
    if sys.platform == "win32":
        try:
            old_policy = asyncio.get_event_loop_policy()
            asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())
        except Exception:
            old_policy = None
    try:
        _engine = chess.engine.SimpleEngine.popen_uci(path)
    finally:
        if old_policy is not None:
            asyncio.set_event_loop_policy(old_policy)
    _current_profile = cfg.get("profile", "vollgas")
    _engine.configure(PROFILES.get(_current_profile, PROFILES["vollgas"]))
    return _engine


START_TIMEOUT = 20          # Sekunden, danach gilt der Start als gescheitert


def _start_guarded():
    """Engine starten, aber niemals unbegrenzt warten.

    popen_uci() kann auf Windows haengen bleiben (falsche Event-Loop-Policy,
    blockierte Exe, Virenscanner). Ohne Wecker haengt dann die HTTP-Anfrage
    fuer immer und uvicorn schreibt nicht einmal eine Logzeile, weil erst nach
    der Antwort geloggt wird.
    """
    box = {}

    def run():
        try:
            box["engine"] = _start()
        except BaseException as exc:      # auch NotImplementedError einfangen
            box["error"] = exc

    th = threading.Thread(target=run, daemon=True)
    th.start()
    th.join(START_TIMEOUT)
    if th.is_alive():
        raise RuntimeError(
            "Engine-Start haengt seit %d s. Pfad pruefen und Stockfish einmal "
            "von Hand starten." % START_TIMEOUT)
    if "error" in box:
        raise box["error"]
    return box.get("engine")


def _get():
    global _engine
    if _engine is None:
        _start_guarded()
    return _engine


def shutdown() -> None:
    global _engine
    with _lock:
        if _engine is not None:
            try:
                _engine.quit()
            except Exception as e:  # noqa: BLE001 - Engine haengt: hart beenden
                # "event loop dead"/EngineTerminatedError: Stockfish ist schon weg (unter
                # Windows trifft Strg+C die ganze Prozessgruppe). Das ist kein Fehler.
                gone = "event loop dead" in str(e) or type(e).__name__ == "EngineTerminatedError"
                _log.log(logging.INFO if gone else logging.WARNING,
                         "Stockfish war schon beendet (%s)." if gone else
                         "Stockfish reagiert nicht auf quit (%s) - wird beendet.", e)
                try:
                    _engine.close()
                except Exception:  # noqa: BLE001, S110 - Prozess ist schon weg
                    pass
            _engine = None


def set_profile(name: str) -> None:
    """Zwischen Spar- und Vollgasbetrieb umschalten, ohne Neustart."""
    global _current_profile
    if name not in PROFILES:
        return
    with _lock:
        _current_profile = name
        if _engine is not None:
            _engine.configure(PROFILES[name])
    save_settings(profile=name)      # ausserhalb der Sperre


def status() -> Dict[str, Any]:
    cfg = load_settings()
    ok, name, err = False, None, None
    if not HAVE_CHESS:
        err = "python-chess fehlt (pip install chess)"
    elif not os.path.exists(cfg.get("path", "")):
        err = ("Datei nicht gefunden: %s" % cfg.get("path")) if cfg.get("path") \
            else "Noch nicht eingerichtet: python install.py (Windows: Stockfish_installieren.bat)"
    else:
        try:
            with _lock:
                eng = _get()
                name = eng.id.get("name")
            ok = True
        except Exception as exc:
            err = type(exc).__name__ + ": " + (str(exc) or "(ohne Text)")
    return {"ok": ok, "path": cfg.get("path"), "name": name,
            "profile": cfg.get("profile"), "profiles": list(PROFILES),
            "cores": os.cpu_count(), "error": err}


async def run_blocking(fn, *args, **kwargs):
    """Blockierenden Engine-Aufruf in den Threadpool schieben."""
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, lambda: fn(*args, **kwargs))


# ------------------------------------------------------------------ Bewertungs-Cache
def init_cache() -> None:
    with db.get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS eval_cache (
                fen      TEXT NOT NULL,
                depth    INTEGER NOT NULL,
                multipv  INTEGER NOT NULL,
                payload  TEXT NOT NULL,      -- JSON: Liste der Varianten
                ts       TEXT NOT NULL,
                PRIMARY KEY (fen, depth, multipv)
            );
        """)


def _cache_get(fen: str, depth: int, multipv: int):
    try:
        with db.get_conn() as conn:
            row = conn.execute(
                "SELECT payload FROM eval_cache WHERE fen=? AND depth=? AND multipv=?",
                (fen, depth, multipv)).fetchone()
        return json.loads(row["payload"]) if row else None
    except Exception:
        return None


def _cache_put(fen: str, depth: int, multipv: int, payload) -> None:
    from datetime import datetime, timezone
    try:
        with db.get_conn() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO eval_cache (fen, depth, multipv, payload, ts) "
                "VALUES (?, ?, ?, ?, ?)",
                (fen, depth, multipv, json.dumps(payload),
                 datetime.now(timezone.utc).isoformat()))
    except Exception as e:  # noqa: BLE001 - Cache ist Beiwerk, nie kritisch
        _log.debug("Engine-Cache nicht geschrieben: %s", e)


# ------------------------------------------------------------------- Analyse
def analyse(fen: str, depth: int = 18, multipv: int = 1,
            use_cache: bool = True) -> List[Dict[str, Any]]:
    """Bewertet eine Stellung. Rueckgabe je Variante:

        {"rank", "move" (UCI), "san", "cp", "mate", "pv" [SAN, ...]}

    'cp' immer aus Sicht der Seite am Zug. Bei Matt ist 'mate' gesetzt
    (positiv = Seite am Zug setzt matt) und 'cp' None.
    """
    if use_cache:
        hit = _cache_get(fen, depth, multipv)
        if hit is not None:
            return hit

    board = chess.Board(fen)
    with _lock:
        eng = _get()
        info = eng.analyse(board, chess.engine.Limit(depth=depth), multipv=multipv)
    if isinstance(info, dict):
        info = [info]

    out = []
    for rank, entry in enumerate(info, start=1):
        pov = entry["score"].pov(board.turn)
        pv = entry.get("pv") or []
        san = []
        tmp = board.copy(stack=False)
        for mv in pv[:8]:
            try:
                san.append(tmp.san(mv)); tmp.push(mv)
            except Exception:
                break
        out.append({
            "rank": rank,
            "move": pv[0].uci() if pv else None,
            "san": san[0] if san else None,
            "cp": None if pov.is_mate() else pov.score(),
            "mate": pov.mate() if pov.is_mate() else None,
            "pv": san,
        })
    if use_cache:
        _cache_put(fen, depth, multipv, out)
    return out


def best_reply(fen: str, depth: int = 14) -> Optional[str]:
    """Bester Zug der Engine als UCI - fuer den Gegner im Endspiel-Drill."""
    res = analyse(fen, depth=depth, multipv=1)
    return res[0]["move"] if res else None


def mate_distance(fen: str, depth: int = 20) -> Optional[int]:
    """Zuege bis Matt fuer die Seite am Zug. None = kein forciertes Matt.

    Bei wenig Material liefert Stockfish das sofort exakt - Tablebases sind
    dafuer NICHT noetig (die braeuchte man erst ab 6 Steinen, und 6-Steiner
    sind ~150 GB).
    """
    res = analyse(fen, depth=depth, multipv=1)
    return res[0]["mate"] if res else None
