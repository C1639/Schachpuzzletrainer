"""Schutz der lokalen API vor fremden Webseiten (Code-Pruefung F1/F9, 2026-12-19).

Der Server lauscht auf 127.0.0.1. Jede Webseite, die im selben Browser offen ist,
kann trotzdem Anfragen an http://127.0.0.1:8000 schicken. Ohne Pruefung koennte sie
so z. B. die Generierung mit einem beliebigen Programm als "Stockfish" starten.

Regeln fuer /api/... (reine Funktion, ohne FastAPI testbar):
  1. Host muss lokal sein (127.0.0.1, localhost, ::1) - schuetzt vor DNS-Rebinding.
  2. Schickt der Browser einen Origin mit, muss auch der lokal sein.
  3. "Sec-Fetch-Site: cross-site" wird abgewiesen, auch bei GET (manche GETs
     veraendern Daten oder starten die Engine).
Ausnahme: die Rueckkehr vom Lichess-Login (kommt von lichess.org, durch "state" geschuetzt).
Werkzeuge ohne Browser (curl, Skripte) senden weder Origin noch Sec-Fetch-Site und
funktionieren weiter.
"""

from typing import Mapping, Optional

LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1", "[::1]")
EXEMPT_PATHS = ("/api/lichess/callback",)


def _hostname(value: str) -> str:
    """'127.0.0.1:8000' -> '127.0.0.1', '[::1]:8000' -> '::1', 'http://x:1/' -> 'x'."""
    v = (value or "").strip().lower()
    if "://" in v:
        v = v.split("://", 1)[1]
    v = v.split("/", 1)[0]
    if v.startswith("["):
        return v[1:].split("]", 1)[0]
    return v.rsplit(":", 1)[0] if v.count(":") == 1 else v


def is_local(value: str) -> bool:
    return _hostname(value) in LOCAL_HOSTS


def check_request(method: str, path: str, headers: Mapping[str, str]) -> Optional[str]:
    """None = erlaubt, sonst der Grund der Ablehnung (Text fuer die 403-Antwort)."""
    if not path.startswith("/api/") or path in EXEMPT_PATHS:
        return None
    h = {str(k).lower(): str(v) for k, v in headers.items()}
    host = h.get("host", "")
    if host and not is_local(host):
        return "Host nicht erlaubt: %s" % host
    origin = h.get("origin", "")
    if origin and (origin == "null" or not is_local(origin)):
        return "Anfrage von fremder Seite abgewiesen (%s)" % origin
    if h.get("sec-fetch-site", "") == "cross-site":
        return "Anfrage von fremder Seite abgewiesen (cross-site)"
    return None


ENGINE_EXTS = ("", ".exe")


def valid_engine_path(path: str) -> Optional[str]:
    """Pruefung fuer einen Stockfish-Pfad. None = in Ordnung, sonst Fehlertext.

    Erlaubt nur vorhandene Dateien, deren Name mit "stockfish" beginnt und die keine
    Skripte sind - so laesst sich ueber die API kein beliebiges Programm starten."""
    import os
    p = (path or "").strip().strip('"')
    if not p:
        return "Kein Stockfish-Pfad angegeben."
    if not os.path.isfile(p):
        return "Stockfish nicht gefunden: %s" % p
    base = os.path.basename(p).lower()
    stem, ext = os.path.splitext(base)
    if not stem.startswith("stockfish") or ext not in ENGINE_EXTS:
        return ("Das ist kein Stockfish-Programm: %s (der Dateiname muss mit 'stockfish' "
                "beginnen)." % os.path.basename(p))
    return None
