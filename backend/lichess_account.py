"""Lichess-Konto verbinden und vergangene Puzzle-Versuche holen - GETRENNT vom Trainer.

Die Versuche liegen in einer eigenen Tabelle (lichess_attempts) im aktiven Profil. Sie
landen nie in 'attempts' und haben keine Wirkung auf Elo, Raenge, Schwaeche-Score, Fokus,
Zielscheibe oder Tageszaehler.

Anmeldung: OAuth mit PKCE (Recht nur puzzle:read). Der Schluessel liegt in
engine_settings.json unter "lichessAccount" und wird nie ans Frontend gegeben.

    GET  /api/lichess/status       verbunden?, Anzahl, laufender Abruf
    GET  /api/lichess/login        weiter zu lichess.org
    GET  /api/lichess/callback     Rueckkehr von lichess.org
    POST /api/lichess/sync         Neues holen (erster Lauf: alles)
    POST /api/lichess/disconnect   Zugriff widerrufen, Versuche bleiben
    GET  /api/lichess/history      Auswertung je Motiv

Nur Standardbibliothek, Python 3.8-kompatibel, Schema nur additiv.
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from . import db, engine, utm
from .drills import APIRouter, HTTPException
from .paths import SETTINGS_FILE

try:
    from fastapi import Request
    from fastapi.responses import HTMLResponse, RedirectResponse
except ImportError:                     # Testbetrieb ohne FastAPI
    Request = Any                       # type: ignore
    HTMLResponse = RedirectResponse = None  # type: ignore

router = APIRouter(tags=["lichess"])

SITE = "https://lichess.org"
CLIENT_ID = "puzzletrainer.local"       # Lichess kennt keine Registrierung, Name frei waehlbar
SCOPE = "puzzle:read"
LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
LOGIN_TTL = 600                         # Sekunden, so lange gilt ein begonnener Login
BATCH = 200
MIN_N = 5                               # ab so vielen Versuchen erscheint ein Motiv

_logins: Dict[str, Dict[str, Any]] = {}
_lock = threading.Lock()
STATE: Dict[str, Any] = {"running": False, "added": 0, "error": None, "finished": None}


# ---------------------------------------------------------------- Einstellungen
def _account() -> Dict[str, Any]:
    acc = engine.load_settings().get("lichessAccount")
    return acc if isinstance(acc, dict) and acc.get("token") else {}


def _save_account(acc: Optional[Dict[str, Any]]) -> None:
    data = engine.load_settings()
    if acc:
        data["lichessAccount"] = acc
    else:
        data.pop("lichessAccount", None)
    with open(str(SETTINGS_FILE), "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)


# --------------------------------------------------------------------- Datenbank
def init_db() -> None:
    with db.get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS lichess_attempts (
                user TEXT NOT NULL, puzzle_id TEXT NOT NULL, ts_ms INTEGER NOT NULL,
                win INTEGER NOT NULL, rating INTEGER NOT NULL, themes TEXT NOT NULL,
                PRIMARY KEY (user, puzzle_id, ts_ms)
            );
            CREATE INDEX IF NOT EXISTS idx_lichess_attempts_ts ON lichess_attempts(user, ts_ms);
            CREATE TABLE IF NOT EXISTS lichess_meta (
                key TEXT PRIMARY KEY, value TEXT NOT NULL
            );
        """)


def _meta(conn, key: str) -> Optional[str]:
    row = conn.execute("SELECT value FROM lichess_meta WHERE key = ?", (key,)).fetchone()
    return row[0] if row else None


# --------------------------------------------------------------------- Lichess-API
def _request(path: str, token: str = "", form: Optional[dict] = None, method: Optional[str] = None,
             accept: str = "application/json", timeout: int = 30):
    head = {"Accept": accept, "User-Agent": "Puzzletrainer/1.0"}
    if token:
        head["Authorization"] = "Bearer " + token
    body = urllib.parse.urlencode(form).encode("ascii") if form is not None else None
    req = urllib.request.Request(SITE + path, data=body, headers=head, method=method)
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as exc:
        if exc.code == 401:
            raise RuntimeError("Lichess lehnt den Zugriff ab - bitte neu verbinden.") from exc
        if exc.code == 429:
            raise RuntimeError("Lichess bremst gerade - bitte in einer Minute nochmal.") from exc
        raise RuntimeError("Lichess antwortet mit HTTP %d." % exc.code) from exc
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError("Lichess nicht erreichbar: %s" % exc) from exc


def parse_line(line: str) -> Optional[tuple]:
    """Eine NDJSON-Zeile -> (puzzle_id, ts_ms, win, rating, themes) oder None."""
    try:
        d = json.loads(line)
        p = d["puzzle"]
        return (str(p["id"]), int(d["date"]), 1 if d["win"] else 0, int(p.get("rating") or 0),
                " ".join(str(t) for t in p.get("themes") or []))
    except (ValueError, KeyError, TypeError):
        return None


def _store(user: str, rows: List[tuple], meta: Optional[Dict[str, str]] = None) -> int:
    with db.get_conn() as conn:
        before = conn.total_changes
        conn.executemany("INSERT OR IGNORE INTO lichess_attempts "
                         "(user, puzzle_id, ts_ms, win, rating, themes) VALUES (?,?,?,?,?,?)",
                         [(user,) + r for r in rows])
        added = conn.total_changes - before
        for k, v in (meta or {}).items():
            conn.execute("INSERT OR REPLACE INTO lichess_meta (key, value) VALUES (?, ?)", (k, v))
    return added


def _stream(token: str, params: Dict[str, int]):
    q = ("?" + urllib.parse.urlencode(params)) if params else ""
    with _request("/api/puzzle/activity" + q, token, accept="application/x-ndjson", timeout=60) as res:
        for raw in res:
            row = parse_line(raw.decode("utf-8", "replace").strip())
            if row:
                yield row


def sync(user: str, token: str) -> int:
    """Neues holen. Lichess liefert das Juengste zuerst; bricht der erste Lauf ab,
    macht der naechste beim aeltesten vorhandenen Versuch weiter."""
    init_db()
    total = 0
    full = "activity_full:" + user
    with db.get_conn() as conn:
        newest, oldest = conn.execute(
            "SELECT MAX(ts_ms), MIN(ts_ms) FROM lichess_attempts WHERE user = ?", (user,)).fetchone()
        done = _meta(conn, full) == "1"
    if newest:                                  # alles seit dem letzten Abruf, in EINEM Schritt
        rows = list(_stream(token, {"since": newest + 1}))
        total += _store(user, rows)
        STATE["added"] = total
    while not done:                             # (Rest der) Vergangenheit, stueckweise gesichert
        buf: List[tuple] = []
        got = 0
        for row in _stream(token, {"before": oldest} if oldest else {}):
            got += 1
            oldest = row[1] if not oldest else min(oldest, row[1])
            buf.append(row)
            if len(buf) >= BATCH:
                total += _store(user, buf)
                STATE["added"] = total
                buf = []
        # Fertig erst, wenn vor dem aeltesten Versuch wirklich nichts mehr kommt - eine still
        # abgerissene Verbindung saehe sonst wie das Ende der Liste aus.
        done = got == 0
        total += _store(user, buf, {full: "1"} if done else None)
        STATE["added"] = total
    _store(user, [], {"activity_fetched:" + user: datetime.now(timezone.utc).isoformat()})
    return total


def _sync_job(user: str, token: str) -> None:
    try:
        sync(user, token)
    except Exception as exc:  # noqa: BLE001
        STATE["error"] = str(exc) or exc.__class__.__name__
    finally:
        STATE.update(running=False, finished=datetime.now(timezone.utc).isoformat())


def start_sync() -> bool:
    acc = _account()
    if not acc:
        raise HTTPException(status_code=400, detail="Nicht mit Lichess verbunden.")
    with _lock:
        if STATE["running"]:
            return False
        STATE.update(running=True, added=0, error=None, finished=None)
    threading.Thread(target=_sync_job, args=(acc["user"], acc["token"]), daemon=True).start()
    return True


# ----------------------------------------------------------------------- Endpunkte
def _known_user() -> str:
    """Verbundener Name, sonst der zuletzt abgerufene (nach dem Trennen weiter sichtbar)."""
    acc = _account()
    if acc:
        return acc["user"]
    with db.get_conn() as conn:
        row = conn.execute("SELECT user FROM lichess_attempts ORDER BY ts_ms DESC LIMIT 1").fetchone()
    return row[0] if row else ""


@router.get("/api/lichess/status")
def status() -> Dict[str, Any]:
    init_db()
    user = _known_user()
    with db.get_conn() as conn:
        n = conn.execute("SELECT COUNT(*) FROM lichess_attempts WHERE user = ?", (user,)).fetchone()[0]
        fetched = _meta(conn, "activity_fetched:" + user)
        full = _meta(conn, "activity_full:" + user) == "1"
    return dict(STATE, connected=bool(_account()), user=user, count=n, fetched=fetched, complete=full)


def make_login(base_url: str) -> str:
    """Login beginnen: merkt sich state + Pruefcode, liefert die Adresse bei lichess.org."""
    now = time.time()
    for k in [k for k, v in _logins.items() if now - v["t"] > LOGIN_TTL]:
        _logins.pop(k, None)
    state, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(64)
    redirect = base_url.rstrip("/") + "/api/lichess/callback"
    _logins[state] = {"v": verifier, "r": redirect, "t": now}
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=")
    return SITE + "/oauth?" + urllib.parse.urlencode({
        "response_type": "code", "client_id": CLIENT_ID, "redirect_uri": redirect, "scope": SCOPE,
        "state": state, "code_challenge_method": "S256", "code_challenge": challenge.decode("ascii")})


def finish_login(code: str, state: str) -> str:
    """Code gegen Schluessel tauschen, Namen holen, speichern. Liefert den Namen."""
    login = _logins.pop(state, None)
    if not login or time.time() - login["t"] > LOGIN_TTL:
        raise RuntimeError("Anmeldung abgelaufen - bitte nochmal auf „Mit Lichess verbinden“ klicken.")
    with _request("/api/token", form={
            "grant_type": "authorization_code", "code": code, "code_verifier": login["v"],
            "redirect_uri": login["r"], "client_id": CLIENT_ID}) as res:
        tok = json.loads(res.read().decode("utf-8"))
    with _request("/api/account", tok["access_token"]) as res:
        user = json.loads(res.read().decode("utf-8"))["username"]
    _save_account({"token": tok["access_token"], "user": user,
                   "expires": int(time.time() + int(tok.get("expires_in") or 0))})
    return user


@router.get("/api/lichess/login")
def login(request: Request):
    if request.url.hostname not in LOCAL_HOSTS:
        raise HTTPException(status_code=400, detail="Verbinden geht nur am eigenen Rechner.")
    return RedirectResponse(make_login(str(request.base_url)), status_code=302)


@router.get("/api/lichess/callback")
def callback(code: str = "", state: str = "", error: str = ""):
    try:
        if error or not code:
            raise RuntimeError("Die Verbindung wurde bei Lichess abgebrochen.")
        finish_login(code, state)
        start_sync()
    except Exception as exc:  # noqa: BLE001
        return HTMLResponse("<!DOCTYPE html><meta charset='utf-8'><body style='font:16px system-ui;background:#14181d;"
                            "color:#e6ebf0;padding:40px'><p>" + html.escape(str(exc)) +
                            "</p><p><a style='color:#9db7d6' href='/'>Zurück zum Trainer</a></p>", status_code=400)
    return RedirectResponse("/?lichess=verbunden", status_code=302)


@router.post("/api/lichess/sync")
def sync_now() -> Dict[str, Any]:
    return {"started": start_sync()}


@router.post("/api/lichess/disconnect")
def disconnect() -> Dict[str, Any]:
    acc = _account()
    revoked = False
    if acc:
        try:
            _request("/api/token", acc["token"], method="DELETE").close()
            revoked = True
        except RuntimeError:
            pass                                # lokal trotzdem vergessen
        _save_account(None)
    return {"ok": True, "revoked": revoked}


@router.get("/api/lichess/history")
def history(days: int = 0) -> Dict[str, Any]:
    """Lichess-Quote je Motiv neben dem, was bei dieser Puzzle-Staerke im Trainer normal waere."""
    init_db()
    user = _known_user()
    since = int((time.time() - days * 86400) * 1000) if days > 0 else 0
    with db.get_conn() as conn:
        rows = [dict(r) for r in conn.execute(
            "SELECT puzzle_id, ts_ms, win, rating, themes FROM lichess_attempts "
            "WHERE user = ? AND ts_ms >= ? ORDER BY ts_ms", (user, since))]
    curve = utm.solve_curve()
    labels = dict(db.THEME_CATALOG)
    per: Dict[str, List[float]] = defaultdict(lambda: [0, 0, 0.0, 0])      # n, ok, normal, rating
    months: Dict[str, List[int]] = defaultdict(lambda: [0, 0])
    normal = 0.0
    last: Dict[str, dict] = {}
    for r in rows:
        exp = curve(r["rating"]) if curve else 0.0
        normal += exp
        m = months[datetime.fromtimestamp(r["ts_ms"] / 1000.0).strftime("%Y-%m")]
        m[0] += 1
        m[1] += r["win"]
        last[r["puzzle_id"]] = r
        for t in r["themes"].split():
            if t in labels and t not in db.PHASE_THEMES and t not in db.META_TOKENS:
                c = per[t]
                c[0] += 1
                c[1] += r["win"]
                c[2] += exp
                c[3] += r["rating"]
    n, ok = len(rows), sum(r["win"] for r in rows)
    motifs = [{"token": t, "label": labels[t], "n": c[0], "acc": round(c[1] / c[0], 3),
               "normal": round(c[2] / c[0], 3) if curve else None, "rating": round(c[3] / c[0])}
              for t, c in per.items() if c[0] >= MIN_N]
    motifs.sort(key=lambda x: (x["acc"] - x["normal"]) if curve else x["acc"])
    missed = sorted((r for r in last.values() if not r["win"]), key=lambda r: -r["ts_ms"])
    return {"user": user, "days": days, "n": n, "acc": round(ok / n, 3) if n else None,
            "normal": round(normal / n, 3) if n and curve else None,
            "rating": round(sum(r["rating"] for r in rows) / n) if n else None,
            "first": rows[0]["ts_ms"] if rows else None, "last": rows[-1]["ts_ms"] if rows else None,
            "motifs": motifs, "months": [{"m": k, "n": v[0], "ok": v[1]} for k, v in sorted(months.items())],
            "missedTotal": len(missed),
            "missed": [{"id": r["puzzle_id"], "rating": r["rating"], "ts": r["ts_ms"]} for r in missed[:12]]}
