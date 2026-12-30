"""Stockfish aktualisieren (Knopf im Dialog "Partien analysieren").

Quelle sind ausschliesslich die offiziellen Releases auf GitHub
(github.com/official-stockfish/Stockfish). Dort gibt es zwei Reihen:
  * feste Versionen ("Stockfish 19"), wenige Male im Jahr
  * den laufenden Entwicklungsstand ("Stockfish dev-JJJJMMTT-xxxxxxxx"), als
    Vorab-Release bei jeder Aenderung neu gebaut
Genommen wird, was zuletzt veroeffentlicht wurde - in der Regel der Entwicklungsstand.

Seit Stockfish 19 gibt es je System nur noch EINE Datei ("universal", waehlt die
Befehlssatz-Erweiterung selbst), z. B. stockfish-windows-x86-64-universal.zip. Aeltere
Releases hatten je Bauart eine Datei (…-avx2, …-bmi2). Gesucht wird deshalb zuerst die
installierte Bauart, sonst die Universal-Datei des Systems.

Ablauf (laeuft in einem eigenen Thread, Fortschritt ueber /status):
  1. Release-Liste lesen, passende Datei suchen (siehe oben).
  2. In einen NEUEN Ordner neben der bisherigen Engine laden. Die alte Datei bleibt.
  3. Pruefsumme vergleichen, wenn GitHub eine liefert (sha256).
  4. Die neue Datei einmal starten ("uci") - nur wenn sie antwortet, wird der Pfad
     in engine_settings.json umgestellt.

Nur Standardbibliothek. Python 3.8-kompatibel.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException

from . import engine, security
from .paths import ROOT

router = APIRouter()
_log = logging.getLogger("puzzletrainer.engine_update")

API_RELEASES = "https://api.github.com/repos/official-stockfish/Stockfish/releases?per_page=15"
DOWNLOAD_PREFIX = "https://github.com/official-stockfish/Stockfish/releases/download/"
USER_AGENT = "Puzzletrainer (lokal; Stockfish-Update)"
MAX_BYTES = 400 * 1024 * 1024          # groesser ist keine Stockfish-Datei
HTTP_TIMEOUT = 30
UCI_TIMEOUT = 25
ARCHIVE_EXTS = (".zip", ".tar", ".tar.gz", ".tgz")

_STATE: Dict[str, Any] = {"running": False, "phase": "", "done": 0, "total": 0,
                          "error": None, "result": None, "started": None, "finished": None}
_LOCK = threading.Lock()


# ------------------------------------------------------------------------ Hilfen
def _http(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT,
                                               "Accept": "application/vnd.github+json"})
    return urllib.request.urlopen(req, timeout=HTTP_TIMEOUT)  # noqa: S310 - feste https-Adresse


def _releases() -> List[dict]:
    try:
        with _http(API_RELEASES) as r:
            data = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):
            raise RuntimeError("GitHub nimmt gerade keine Abfragen an (Limit erreicht). "
                               "In einer Stunde noch einmal versuchen.")
        raise RuntimeError("GitHub antwortet mit Fehler %s." % e.code)
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise RuntimeError("GitHub nicht erreichbar: %s" % e)
    if not isinstance(data, list):
        raise RuntimeError("Unerwartete Antwort von GitHub.")
    return [r for r in data if isinstance(r, dict) and not r.get("draft")]


def platform_universal() -> str:
    """Name der Universal-Datei fuer dieses System (Releases ab Stockfish 19)."""
    arm = platform.machine().lower() in ("arm64", "aarch64")
    if sys.platform == "win32":
        return "stockfish-windows-arm64-universal" if arm else "stockfish-windows-x86-64-universal"
    if sys.platform == "darwin":
        return "stockfish-macos-universal"
    return "stockfish-linux-arm64-universal" if arm else "stockfish-linux-x86-64-universal"


def current_variant() -> List[str]:
    """Gesuchte Dateinamen in dieser Reihenfolge: die Bauart der installierten Engine
    (aus dem Dateinamen, z. B. 'stockfish-windows-x86-64-avx2'), dann die Universal-Datei."""
    path = (engine.load_settings().get("path") or "").strip()
    stem = os.path.splitext(os.path.basename(path))[0].lower()
    out = []
    if re.match(r"^stockfish-(windows|ubuntu|linux|macos|android)-[a-z0-9-]+$", stem):
        out.append(stem)
    uni = platform_universal()
    if uni not in out:
        out.append(uni)
    return out


def _stem(asset_name: str) -> str:
    low = asset_name.lower()
    for e in sorted(ARCHIVE_EXTS + (".exe",), key=len, reverse=True):
        if low.endswith(e):
            return low[:-len(e)]
    return low


def _asset_for(release: dict, variant: List[str]) -> Optional[dict]:
    assets = [a for a in (release.get("assets") or [])
              # nur Dateien aus dem offiziellen Projekt
              if str(a.get("browser_download_url") or "").startswith(DOWNLOAD_PREFIX)]
    for want in variant:
        for a in assets:
            low = str(a.get("name") or "").lower()
            if low in (want, want + ".exe") or any(low == want + e for e in ARCHIVE_EXTS):
                return a
    return None


def _norm(name: Optional[str]) -> str:
    return re.sub(r"\s+", " ", (name or "").strip().lower())


def _brief(release: Optional[dict], variant: str) -> Optional[dict]:
    if not release:
        return None
    a = _asset_for(release, variant)
    return {"tag": release.get("tag_name"), "name": release.get("name") or release.get("tag_name"),
            "published": release.get("published_at"), "prerelease": bool(release.get("prerelease")),
            "asset": a.get("name") if a else None, "size": a.get("size") if a else None}


def _pick(releases: List[dict], variant: str):
    """(neuester Release mit passender Datei, neueste feste Version mit passender Datei)."""
    usable = [r for r in releases if _asset_for(r, variant)]
    usable.sort(key=lambda r: str(r.get("published_at") or ""), reverse=True)
    newest = usable[0] if usable else None
    stable = next((r for r in usable if not r.get("prerelease")), None)
    return newest, stable


def check() -> Dict[str, Any]:
    variant = current_variant()
    st = engine.status()
    newest, stable = _pick(_releases(), variant)
    cur_name = st.get("name")
    up_to_date = bool(newest and cur_name and _norm(newest.get("name")) == _norm(cur_name))
    asset = (_asset_for(newest, variant) if newest else None) or {}
    return {"variant": _stem(str(asset.get("name") or variant[0])),
            "installedVariant": variant[0],
            "current": {"path": st.get("path"), "name": cur_name, "ok": st.get("ok"),
                        "error": st.get("error")},
            "latest": _brief(newest, variant), "stable": _brief(stable, variant),
            "upToDate": up_to_date,
            "source": "github.com/official-stockfish/Stockfish (offizielle Releases)"}


def _target_dir(tag: str) -> str:
    """Neuer Ordner neben der bisherigen Engine (<Ordner>/stockfish/x.exe ->
    <Ordner>/<tag>/). Nicht beschreibbar oder unbekannt: <Projekt>/engines/<tag>."""
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", tag or "stockfish")
    cur = (engine.load_settings().get("path") or "").strip()
    bases = []
    if cur and os.path.isfile(cur):
        parent = os.path.dirname(os.path.dirname(os.path.abspath(cur)))
        if parent and os.path.dirname(parent) != parent:      # nicht direkt ins Laufwerk
            bases.append(parent)
    bases.append(str(ROOT / "engines"))
    last = None
    for base in bases:
        d = os.path.join(base, safe)
        try:
            os.makedirs(d, exist_ok=True)
            probe = os.path.join(d, ".schreibtest")
            with open(probe, "w") as fh:
                fh.write("x")
            os.remove(probe)
            return d
        except OSError as e:
            last = e
    raise RuntimeError("Kein beschreibbarer Ordner fuer die neue Engine (%s)." % last)


def _download(url: str, dest: str, total: int) -> str:
    """Laedt nach dest, liefert die sha256-Pruefsumme."""
    if not url.startswith(DOWNLOAD_PREFIX):
        raise RuntimeError("Adresse gehoert nicht zum offiziellen Stockfish-Projekt.")
    h = hashlib.sha256()
    done = 0
    with _http(url) as r, open(dest, "wb") as fh:
        while True:
            chunk = r.read(256 * 1024)
            if not chunk:
                break
            done += len(chunk)
            if done > MAX_BYTES:
                raise RuntimeError("Datei ist groesser als erwartet - abgebrochen.")
            h.update(chunk)
            fh.write(chunk)
            _STATE.update(done=done, total=total or done)
    return h.hexdigest()


_NOT_ENGINE = (".txt", ".md", ".nnue", ".pdf", ".html", ".json", ".sh", ".bat", ".cmd", ".ps1",
               ".dll", ".so", ".dylib", ".cpp", ".h", ".py")


def _pick_member(members, stem: str):
    """members: [(Name im Archiv, Groesse)]. Die Engine ist eine Datei, deren Name mit
    'stockfish' beginnt und die kein Text/Skript ist; bevorzugt genau der Name der
    geladenen Datei, sonst die groesste (das Netz steckt in der Engine)."""
    cand = []
    for name, size in members:
        base = os.path.basename(name)
        low = base.lower()
        root, ext = os.path.splitext(low)
        if not low.startswith("stockfish") or ext in _NOT_ENGINE or not re.match(r"^[a-z0-9._-]+$", low):
            continue
        if sys.platform == "win32" and ext != ".exe":
            continue
        if sys.platform != "win32" and ext == ".exe":
            continue
        cand.append((0 if (root if ext == ".exe" else low) == stem else 1, -int(size or 0), name))
    cand.sort()
    return cand[0][2] if cand else None


def _unpack(archive: str, kind: str, folder: str) -> str:
    """Holt genau EINE Datei (die Engine) aus dem Archiv nach folder und liefert ihren Pfad.
    Kein extractall: Pfade aus dem Archiv werden nie als Zielpfad benutzt, nur der reine
    Dateiname. kind = Name der Datei bei GitHub (die geladene Datei selbst heisst *.part)."""
    stem = _stem(kind)
    if kind.lower().endswith(".zip"):
        with zipfile.ZipFile(archive) as z:
            name = _pick_member([(i.filename, i.file_size) for i in z.infolist() if not i.is_dir()], stem)
            if not name:
                raise RuntimeError("Im Archiv %s liegt keine Stockfish-Programmdatei." % kind)
            out_path = os.path.join(folder, os.path.basename(name))
            with z.open(name) as src, open(out_path, "wb") as dst:
                shutil.copyfileobj(src, dst)
    else:
        with tarfile.open(archive) as t:
            files = [m for m in t.getmembers() if m.isfile()]
            name = _pick_member([(m.name, m.size) for m in files], stem)
            if not name:
                raise RuntimeError("Im Archiv %s liegt keine Stockfish-Programmdatei." % kind)
            out_path = os.path.join(folder, os.path.basename(name))
            src = t.extractfile(next(m for m in files if m.name == name))
            with open(out_path, "wb") as dst:
                shutil.copyfileobj(src, dst)
    return out_path


def _uci_name(path: str) -> str:
    """Startet die Datei einmal und liefert den Namen aus 'id name ...'. Ohne 'uciok'
    gilt sie als unbrauchbar (falsche Bauart fuer diesen Prozessor, blockiert, defekt)."""
    kw: Dict[str, Any] = {}
    if sys.platform == "win32":
        kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        p = subprocess.run([path], input="uci\nquit\n", capture_output=True, text=True,  # noqa: S603
                           timeout=UCI_TIMEOUT, **kw)
    except subprocess.TimeoutExpired:
        raise RuntimeError("Die neue Engine antwortet nicht (%d s)." % UCI_TIMEOUT)
    except OSError as e:
        raise RuntimeError("Die neue Engine laesst sich nicht starten: %s" % e)
    out = p.stdout or ""
    if "uciok" not in out:
        raise RuntimeError("Die neue Engine meldet sich nicht als UCI-Programm "
                           "(passt %s zu diesem Prozessor?)." % os.path.basename(path))
    m = re.search(r"^id name (.+)$", out, re.M)
    return m.group(1).strip() if m else "Stockfish"


def _install() -> Dict[str, Any]:
    variant = current_variant()
    _STATE.update(phase="Releases lesen")
    newest, _stable = _pick(_releases(), variant)
    if not newest:
        raise RuntimeError("Kein Release mit einer Datei fuer %s gefunden." % " oder ".join(variant))
    asset = _asset_for(newest, variant)
    tag = str(newest.get("tag_name") or "stockfish")
    old = engine.status()
    folder = _target_dir(tag)
    name = str(asset.get("name"))
    part = os.path.join(folder, name + ".part")

    _STATE.update(phase="Laden: " + name, done=0, total=int(asset.get("size") or 0))
    try:
        digest = _download(str(asset.get("browser_download_url")), part, int(asset.get("size") or 0))
        want = str(asset.get("digest") or "")
        checked = False
        if want.lower().startswith("sha256:"):
            checked = True
            if want.split(":", 1)[1].strip().lower() != digest:
                raise RuntimeError("Pruefsumme stimmt nicht - Datei verworfen.")
        _STATE.update(phase="Entpacken")
        if any(name.lower().endswith(e) for e in ARCHIVE_EXTS):
            exe = _unpack(part, name, folder)
        else:
            exe = os.path.join(folder, name)
            shutil.copyfile(part, exe)
    finally:
        try:
            os.remove(part)
        except OSError:
            pass
    if sys.platform != "win32":
        os.chmod(exe, 0o755)

    _STATE.update(phase="Neue Engine pruefen")
    new_name = _uci_name(exe)
    err = security.valid_engine_path(exe)
    if err:
        raise RuntimeError(err)
    _STATE.update(phase="Pfad umstellen")
    engine.save_settings(path=exe)          # beendet die laufende Engine, startet bei Bedarf neu
    _log.info("Stockfish aktualisiert: %s -> %s (%s)", old.get("name"), new_name, exe)
    return {"old": {"path": old.get("path"), "name": old.get("name")},
            "new": {"path": exe, "name": new_name}, "tag": tag,
            "prerelease": bool(newest.get("prerelease")), "published": newest.get("published_at"),
            "checksum": "geprueft" if checked else "von GitHub nicht geliefert"}


def _job() -> None:
    try:
        res = _install()
        _STATE.update(result=res, error=None, phase="Fertig")
    except Exception as e:  # noqa: BLE001 - jede Ursache soll im Dialog stehen
        _log.warning("Stockfish-Update gescheitert: %s", e)
        _STATE.update(error=str(e) or type(e).__name__, phase="Abgebrochen")
    finally:
        _STATE.update(running=False, finished=time.time())


# ---------------------------------------------------------------------- Endpunkte
@router.get("/api/engine/update/check")
def update_check():
    """Installierte und neueste Version nebeneinander. Laedt nichts herunter."""
    try:
        return check()
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


@router.post("/api/engine/update")
def update_start():
    """Startet das Laden der neuesten Version im Hintergrund."""
    with _LOCK:
        if _STATE["running"]:
            raise HTTPException(status_code=409, detail="Das Update laeuft schon.")
        _STATE.update(running=True, phase="Start", done=0, total=0, error=None, result=None,
                      started=time.time(), finished=None)
        threading.Thread(target=_job, name="stockfish-update", daemon=True).start()
    return dict(_STATE)


@router.get("/api/engine/update/status")
def update_status():
    return dict(_STATE)
