# -*- coding: utf-8 -*-
"""
Puzzletrainer - Installer

Installiert die benoetigten Python-Pakete UND holt Stockfish.

WICHTIG: Die Pakete landen in genau der Python-Umgebung, aus der dieses
Skript gestartet wird. Starte es deshalb mit demselben Python, das auch
den Server fuehrt, z.B.:

    C:\\Users\\<Name>\\anaconda3\\python.exe install.py

Aufrufe:
    install.py                      zeigt zuerst, was da ist und was fehlt, und fragt EINMAL,
                                    was eingerichtet werden soll:
                                      1 noetige Bibliotheken (fastapi, uvicorn, chess)
                                      2 Zusatz-Bibliotheken (requests, zstandard)
                                      3 Stockfish (optional, Download 40-80 MB)
                                    Danach laeuft alles Gewaehlte ohne weitere Rueckfragen.
    install.py --yes                alles (Pakete + Stockfish), keine Rueckfragen, kein Menue
    install.py --nur-pakete         nur pip, kein Download
    install.py --nur-stockfish      nur Stockfish
    install.py --stockfish-update   neuere Stockfish-Version suchen und auf Wunsch holen
    install.py --stockfish "D:\\pfad\\stockfish.exe"   vorhandene exe eintragen
    install.py --cpu avx2|sse41|basis                  CPU-Variante erzwingen
    install.py --pruefen            nichts aendern, nur Lage melden
    install.py --syzygy             Endspieltabellen 3-5 Steine laden (~1 GB, optional)
    install.py --syzygy-pfad "D:\\syzygy"   vorhandene Tabellen eintragen
"""

import json
import os
import platform
import re
import sys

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

import ssl  # noqa: E402 - erst nach _conda_dlls()
import subprocess
import tarfile
import time
import urllib.request
import zipfile

PROJ = os.path.dirname(os.path.abspath(__file__))
SETTINGS = os.path.join(PROJ, "engine_settings.json")
SF_DIR = os.path.join(PROJ, "stockfish")
SYZYGY_DIR = os.path.join(PROJ, "syzygy")
# Lichess spiegelt die Syzygy-Tabellen; 3-4-5 Steine sind ~1 GB (WDL + DTZ)
SYZYGY_URL = "https://tablebase.lichess.ovh/tables/standard/3-4-5/"

# importname -> pip-name (mit Mindestversion, gleich wie requirements.txt)
PFLICHT = [
    ("fastapi", "fastapi>=0.93"),          # Lifespan-Start
    ("uvicorn", "uvicorn[standard]>=0.20"),
    ("chess", "chess>=1.10,<2"),           # 2.x liest PGN-Kommentare anders, der Trainer ist auf 1.x gebaut
]
OPTIONAL = [
    ("zstandard", "zstandard"),            # Lichess .csv.zst importieren
    ("requests", "requests"),              # Lichess: Partien, Opening Explorer, Transfer
    # bewusst ohne Mindestversion: requests gehoert in Anaconda auch zu conda selbst,
    # ein unnoetiges pip-Update dort kann conda stoeren.
]
# Paketname fuer die Versionsabfrage, wenn er vom Importnamen abweicht
DIST_NAME = {"chess": "chess"}

RELEASE_API = "https://api.github.com/repos/official-stockfish/Stockfish/releases/latest"
UA = {"User-Agent": "puzzletrainer-installer"}


# ---------------------------------------------------------------- Hilfsmittel

def kopf(text):
    print("")
    print("=" * 64)
    print(text)
    print("=" * 64)


def frage(text, auto):
    if auto:
        print(text + " -> ja (--yes)")
        return True
    try:
        a = input(text + " [J/n] ").strip().lower()
    except EOFError:
        return False
    return a in ("", "j", "ja", "y", "yes")


def vorhanden(modul):
    try:
        __import__(modul)
        return True
    except Exception:
        return False


def _vt(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "")[:3])


def version_von(modul):
    """Installierte Version (Text) oder None."""
    try:
        from importlib import metadata          # Python 3.8+
        return metadata.version(DIST_NAME.get(modul, modul))
    except Exception:
        try:
            return getattr(__import__(modul), "__version__", None)
        except Exception:
            return None


def mindest(pip_name):
    """'fastapi>=0.93' -> '0.93' (oder None)."""
    m = re.search(r">=\s*([\d.]+)", pip_name)
    return m.group(1) if m else None


def hoechst(pip_name):
    """'chess>=1.10,<2' -> '2' (oder None)."""
    m = re.search(r"<\s*([\d.]+)", pip_name)
    return m.group(1) if m else None


def paket_zustand(modul, pip_name):
    """'ok' | 'fehlt' | 'alt' | 'neu' und die gefundene Version."""
    if not vorhanden(modul):
        return "fehlt", None
    ver = version_von(modul)
    need = mindest(pip_name)
    if need and ver and _vt(ver) < _vt(need):
        return "alt", ver
    top = hoechst(pip_name)
    if top and ver and _vt(ver) >= _vt(top):
        return "neu", ver
    return "ok", ver


def _opener():
    ctx = ssl.create_default_context()
    return urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx))


def hole(url, ziel=None):
    """Laedt url. Ohne ziel -> bytes, mit ziel -> Datei, gibt Pfad zurueck."""
    req = urllib.request.Request(url, headers=UA)
    op = _opener()
    with op.open(req, timeout=60) as r:
        if ziel is None:
            return r.read()
        gesamt = r.headers.get("Content-Length")
        gesamt = int(gesamt) if gesamt else 0
        getan = 0
        letzte = 0.0
        with open(ziel, "wb") as f:
            while True:
                stueck = r.read(65536)
                if not stueck:
                    break
                f.write(stueck)
                getan += len(stueck)
                jetzt = time.time()
                if jetzt - letzte > 0.5:
                    letzte = jetzt
                    if gesamt:
                        print("\r  %5.1f MB von %5.1f MB" %
                              (getan / 1048576.0, gesamt / 1048576.0), end="")
                    else:
                        print("\r  %5.1f MB" % (getan / 1048576.0), end="")
        print("\r  %5.1f MB fertig            " % (getan / 1048576.0))
    return ziel


# ------------------------------------------------------------------- Umgebung

def umgebung_zeigen():
    kopf("Umgebung")
    print("Python      : %s" % sys.version.split()[0])
    print("Interpreter : %s" % sys.executable)
    print("System      : %s %s" % (platform.system(), platform.machine()))
    print("Projekt     : %s" % PROJ)
    print("")
    print("Die Pakete werden in DIESE Umgebung installiert.")
    print("Der Server muss mit demselben Interpreter starten, sonst")
    print("findet uvicorn die Pakete nicht.")
    if sys.version_info < (3, 8):
        print("")
        print("WARNUNG: Python ist aelter als 3.8. Das Projekt braucht 3.8+.")
    start_py = start_bat_python()
    if start_py and os.path.normcase(os.path.abspath(start_py)) != \
            os.path.normcase(os.path.abspath(sys.executable)):
        print("")
        print("ACHTUNG: start.bat startet den Server mit einem ANDEREN Python:")
        print("  %s" % start_py)
        print("Was hier installiert oder geprueft wird, gilt nicht fuer den Server.")
        print("Stattdessen ausfuehren (PowerShell bzw. Eingabeaufforderung):")
        print('  & "%s" install.py' % start_py)
        print('  "%s" install.py' % start_py)


def start_bat_python():
    """Das Python, das start.bat nehmen wuerde (gleiche Reihenfolge), sonst None."""
    if platform.system() != "Windows":
        return None
    kandidaten = [os.path.join(os.environ.get("USERPROFILE", ""), "anaconda3", "python.exe"),
                  os.path.join(os.environ.get("LOCALAPPDATA", ""), "anaconda3", "python.exe"),
                  os.path.join(os.environ.get("ProgramData", ""), "anaconda3", "python.exe")]
    for k in kandidaten:
        if os.path.isfile(k):
            return k
    return None


def pakete_pruefen():
    """Fehlende ODER zu alte Pakete (zu alt = wird aktualisiert)."""
    kopf("Pakete")
    fehlt_p, fehlt_o = [], []
    for liste, art, ziel in ((PFLICHT, "Pflicht", fehlt_p), (OPTIONAL, "optional", fehlt_o)):
        for modul, pip_name in liste:
            zustand, ver = paket_zustand(modul, pip_name)
            marke = {"ok": "x", "alt": "!", "neu": "!", "fehlt": " "}[zustand]
            info = ver or "-"
            if zustand == "alt":
                info += "  -> zu alt, mind. %s" % mindest(pip_name)
            if zustand == "neu":
                info += "  -> zu neu, der Trainer braucht eine Fassung unter %s" % hoechst(pip_name)
            print("  [%s] %-12s %-9s %s" % (marke, modul, "(" + art + ")", info))
            if zustand != "ok":
                ziel.append(pip_name)
    if sys.version_info < (3, 10):
        print("")
        print("  Hinweis: Python %d.%d - pip nimmt automatisch die neueste FastAPI-Version, die"
              % sys.version_info[:2])
        print("  dazu passt (die neuesten brauchen Python 3.10). Das reicht fuer den Trainer.")
    return fehlt_p, fehlt_o


def pip_install(namen):
    befehl = [sys.executable, "-m", "pip", "install", "--upgrade"] + list(namen)
    print("")
    print("  " + " ".join(befehl))
    print("")
    try:
        r = subprocess.run(befehl)
    except Exception as e:
        print("  pip konnte nicht gestartet werden: %s" % e)
        return False
    return r.returncode == 0


def pakete_installieren(auto):
    fehlt_p, fehlt_o = pakete_pruefen()
    if not fehlt_p and not fehlt_o:
        print("")
        print("  Alles da.")
        return True
    ok = True
    if fehlt_p:
        print("")
        print("Fehlende oder zu alte Pflichtpakete: %s" % ", ".join(fehlt_p))
        if frage("Jetzt installieren?", auto):
            ok = pip_install(fehlt_p) and ok
        else:
            print("  Uebersprungen - der Server startet so nicht.")
            ok = False
    if fehlt_o:
        print("")
        print("Fehlende optionale Pakete: %s" % ", ".join(fehlt_o))
        print("  zstandard = Lichess-Datenbank (.csv.zst) importieren")
        print("  requests  = Lichess: Partien laden, Opening Explorer, Transfer")
        if frage("Auch installieren?", auto):
            ok = pip_install(fehlt_o) and ok
    return ok


# ------------------------------------------------------------ Auswahl am Anfang

def pflicht_laeuft():
    """Laesst sich alles Noetige in einem frischen Python laden? (nach pip install verlaesslicher als hier)"""
    try:
        r = subprocess.run([sys.executable, "-c", "import " + ", ".join(m for m, _p in PFLICHT)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return r.returncode == 0
    except Exception:
        return False


def stockfish_stand():
    """(Text, eingerichtet?) - liest nur, aendert nichts."""
    exe = settings_lesen().get("path") or ""
    if exe and os.path.isfile(exe):
        return "eingerichtet (3 holt die neueste Fassung neu)", True
    lokal = stockfish_finden(SF_DIR) if os.path.isdir(SF_DIR) else None
    if lokal:
        return "liegt im Projekt, ist aber noch nicht eingetragen", False
    if exe:
        return "eingetragen, aber auf diesem Rechner nicht vorhanden", False
    return "nicht eingerichtet", False


def auswahl(fehlt_p, fehlt_o, sf_text, sf_da):
    """Eine Frage am Anfang: was soll eingerichtet werden? Liefert eine Menge aus 1, 2, 3 (leer = nichts)."""
    def stand(fehlt, liste):
        if not fehlt:
            return "alles da"
        return "%d von %d %s" % (len(fehlt), len(liste), "fehlt oder passt nicht" if len(fehlt) == 1
                                 else "fehlen oder passen nicht")
    vorschlag = set()
    if fehlt_p:
        vorschlag.add(1)
    if fehlt_o:
        vorschlag.add(2)
    kopf("Was soll eingerichtet werden?")
    print("  [1] Noetige Bibliotheken   %-28s %s" % (", ".join(m for m, _p in PFLICHT), stand(fehlt_p, PFLICHT)))
    print("      ohne sie startet der Trainer nicht")
    print("  [2] Zusatz-Bibliotheken    %-28s %s" % (", ".join(m for m, _p in OPTIONAL), stand(fehlt_o, OPTIONAL)))
    print("      requests = Lichess (Partien, Explorer, Transfer), zstandard = Lichess-Datenbank importieren")
    print("  [3] Stockfish (optional)   %-28s %s" % ("Download 40-80 MB", sf_text))
    print("      fuer Analyse, Bewertungsbalken, Minigames und Partie-Auswertung; Puzzles laufen auch ohne")
    print("")
    vor_text = " ".join(str(n) for n in sorted(vorschlag)) or "nichts"
    print("  Eingabe: Nummern, z. B.  1 3   |   a = alles   |   n = nichts   |   Enter = Vorschlag (%s)" % vor_text)
    for _versuch in range(3):
        try:
            a = input("Auswahl: ").strip().lower()
        except EOFError:
            print("")
            print("  Keine Eingabe moeglich - nehme den Vorschlag (%s)." % vor_text)
            return vorschlag
        if a == "":
            return vorschlag
        if a in ("a", "alles", "all"):
            return {1, 2, 3}
        if a in ("n", "nichts", "0", "q", "nein"):
            return set()
        ziffern = re.findall(r"\d", a)
        if ziffern and all(z in "123" for z in ziffern) and not re.search(r"[^\d\s,;+]", a):
            return set(int(z) for z in ziffern)
        print("  Nicht verstanden. Bitte Nummern aus 1, 2, 3 eingeben, a, n oder nur Enter.")
    return vorschlag


# ------------------------------------------------------------------ Stockfish

def cpu_stufen(erzwungen=None):
    """Liste von Kennungen, beste zuerst."""
    if erzwungen == "avx2":
        return ["avx2", "sse41-popcnt", "x86-64"]
    if erzwungen == "sse41":
        return ["sse41-popcnt", "x86-64"]
    if erzwungen == "basis":
        return ["x86-64"]
    # automatisch: Flags aus der CPU lesen, wo das billig geht
    flags = ""
    try:
        if platform.system() == "Linux":
            with open("/proc/cpuinfo", "r") as f:
                flags = f.read().lower()
        elif platform.system() == "Windows":
            # kein verlaesslicher Weg ohne Zusatzpaket -> avx2 versuchen,
            # der Test am Ende faellt sonst auf die naechste Stufe zurueck
            return ["avx2", "sse41-popcnt", "x86-64"]
    except Exception:
        flags = ""
    if not flags:
        return ["avx2", "sse41-popcnt", "x86-64", "apple-silicon"]
    stufen = []
    if "avx2" in flags:
        stufen.append("avx2")
    if "sse4_1" in flags or "sse41" in flags:
        stufen.append("sse41-popcnt")
    stufen.append("x86-64")
    return stufen


def _stammname(name):
    """Dateiendungen abschneiden: stockfish-windows-x86-64-avx2.zip -> ...-avx2"""
    n = name.lower()
    for _ in range(3):
        for e in (".zip", ".tar", ".gz", ".xz", ".7z", ".bz2"):
            if n.endswith(e):
                n = n[: -len(e)]
                break
        else:
            break
    return n


def _stufe_von(name):
    """Kennung aus dem Dateinamen: 'universal', 'avx2', 'sse41-popcnt', 'x86-64'."""
    n = _stammname(name)
    for arch in ("x86-64-", "arm64-", "armv7-", "riscv64-"):
        if arch in n:
            return n.split(arch, 1)[1]
    for arch in ("x86-64", "arm64"):
        if n.endswith(arch):
            return arch
    if "universal" in n:            # z.B. stockfish-macos-universal
        return "universal"
    if "apple-silicon" in n or "-m1" in n:
        return "apple-silicon"
    return ""


def asset_waehlen(assets, stufen):
    """Passendes Release-Asset finden. assets = Liste (name, url)."""
    sys_name = platform.system()
    if sys_name == "Windows":
        plat = ["windows"]
    elif sys_name == "Darwin":
        plat = ["macos", "darwin"]
    else:
        plat = ["ubuntu", "linux"]

    mach = platform.machine().lower()
    if mach in ("arm64", "aarch64"):
        arch = ["arm64", "aarch64", "apple-silicon", "universal"]
    else:
        arch = ["x86-64", "x86_64", "amd64", "universal"]

    kandidaten = []
    for name, url in assets:
        n = _stammname(name)
        if "source" in n or "nnue" in n or "attestation" in n:
            continue
        if "android" in n or "riscv" in n or "armv7" in n:
            continue
        if not any(p in n for p in plat):
            continue
        # falsche Architektur ausschliessen (macos-universal hat keine Angabe)
        if not any(a in n for a in arch) and "macos" not in n:
            continue
        if mach not in ("arm64", "aarch64") and "arm64" in n:
            continue
        kandidaten.append((name, url, _stufe_von(name)))

    # 'universal' zuerst: ab Stockfish 19 der einzige Build, er waehlt die
    # CPU-Variante selbst. Danach die klassischen Stufen (SF 17/18 und aelter).
    reihe = ["universal"]
    if mach in ("arm64", "aarch64"):
        reihe += ["apple-silicon", "arm64"]
    reihe += list(stufen)
    for gesucht in reihe:
        for name, url, stufe in kandidaten:
            if stufe == gesucht:
                return name, url
    if len(kandidaten) == 1:
        return kandidaten[0][0], kandidaten[0][1]
    return None, None


def entpacken(archiv, ziel):
    if not os.path.isdir(ziel):
        os.makedirs(ziel)
    low = archiv.lower()
    if low.endswith(".zip"):
        with zipfile.ZipFile(archiv) as z:
            z.extractall(ziel)
    else:
        with tarfile.open(archiv) as t:
            try:
                t.extractall(ziel, filter="data")   # Python 3.12+
            except TypeError:
                t.extractall(ziel)


def stockfish_finden(wurzel):
    """Groesste ausfuehrbare Datei mit 'stockfish' im Namen."""
    treffer = []
    for ordner, _dirs, dateien in os.walk(wurzel):
        for d in dateien:
            n = d.lower()
            if "stockfish" not in n:
                continue
            if n.endswith((".txt", ".md", ".nnue", ".json", ".zip", ".tar")):
                continue
            if platform.system() == "Windows" and not n.endswith(".exe"):
                continue
            p = os.path.join(ordner, d)
            try:
                treffer.append((os.path.getsize(p), p))
            except OSError:
                pass
    if not treffer:
        return None
    treffer.sort(reverse=True)
    return treffer[0][1]


def stockfish_holen(auto, erzwungen):
    kopf("Stockfish")
    print("Release-Liste von GitHub holen ...")
    try:
        rohdaten = hole(RELEASE_API)
        daten = json.loads(rohdaten.decode("utf-8", "replace"))
    except Exception as e:
        print("  Fehlgeschlagen: %s" % e)
        print("  Lade Stockfish manuell von https://stockfishchess.org/download/")
        print("  und trage den Pfad ein:  install.py --stockfish \"D:\\...\\stockfish.exe\"")
        return None

    tag = daten.get("tag_name") or "?"
    assets = [(a.get("name") or "", a.get("browser_download_url") or "")
              for a in daten.get("assets") or []]
    assets = [a for a in assets if a[0] and a[1]]
    print("  Version: %s, %d Dateien im Release" % (tag, len(assets)))

    stufen = cpu_stufen(erzwungen)
    name, url = asset_waehlen(assets, stufen)
    if not url:
        print("  Keine passende Datei gefunden (System %s)." % platform.system())
        for n, _ in assets[:12]:
            print("    - %s" % n)
        return None
    print("  Auswahl: %s" % name)

    if not frage("Herunterladen (ca. 40-80 MB)?", auto):
        return None

    if not os.path.isdir(SF_DIR):
        os.makedirs(SF_DIR)
    archiv = os.path.join(SF_DIR, os.path.basename(name))
    try:
        hole(url, archiv)
    except Exception as e:
        print("  Download fehlgeschlagen: %s" % e)
        return None

    print("  Entpacken ...")
    try:
        entpacken(archiv, SF_DIR)
    except Exception as e:
        print("  Entpacken fehlgeschlagen: %s" % e)
        return None
    try:
        os.remove(archiv)
    except OSError:
        pass

    exe = stockfish_finden(SF_DIR)
    if not exe:
        print("  Im Archiv war keine Stockfish-Datei zu finden.")
        return None
    if platform.system() != "Windows":
        try:
            os.chmod(exe, 0o755)
        except OSError:
            pass
    print("  Gefunden: %s" % exe)
    return exe


def stockfish_testen(exe):
    """UCI-Handshake. Gibt den Engine-Namen zurueck oder None."""
    if not exe or not os.path.isfile(exe):
        return None
    try:
        p = subprocess.Popen(
            [exe],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
    except Exception as e:
        print("  Start fehlgeschlagen: %s" % e)
        return None
    try:
        aus, _ = p.communicate(b"uci\nquit\n", timeout=25)
    except Exception as e:
        try:
            p.kill()
        except Exception:
            pass
        print("  Keine Antwort: %s" % e)
        return None
    text = aus.decode("utf-8", "replace")
    name = None
    for zeile in text.splitlines():
        if zeile.startswith("id name"):
            name = zeile[len("id name"):].strip()
            break
    if "uciok" not in text:
        print("  Engine antwortet nicht mit uciok.")
        return None
    return name or "Stockfish"


# ----------------------------------------------------------------- Einstellen

def settings_lesen():
    if os.path.isfile(SETTINGS):
        try:
            with open(SETTINGS, "r", encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                return d
        except Exception as e:
            print("  engine_settings.json nicht lesbar (%s), wird neu angelegt." % e)
    return {}


def pfad_eintragen(exe):
    """Nur 'path' setzen, alles andere unberuehrt lassen."""
    d = settings_lesen()
    alt = d.get("path")
    d["path"] = exe
    d.setdefault("profile", "spar")
    d.setdefault("lichessToken", "")
    d.setdefault("explorerRatings", ["1200", "1400", "1600", "1800"])
    d.setdefault("explorerSpeeds", ["blitz", "rapid", "classical"])
    try:
        with open(SETTINGS, "w", encoding="utf-8") as f:
            json.dump(d, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print("  engine_settings.json konnte nicht geschrieben werden: %s" % e)
        return False
    if alt and alt != exe:
        print("  Pfad ersetzt (vorher: %s)" % alt)
    print("  In engine_settings.json eingetragen.")
    return True


# ------------------------------------------------------------------- Syzygy

def syzygy_eintragen(pfad):
    d = settings_lesen()
    d["syzygyPath"] = pfad
    try:
        with open(SETTINGS, "w", encoding="utf-8") as f:
            json.dump(d, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print("  engine_settings.json konnte nicht geschrieben werden: %s" % e)
        return False
    print("  syzygyPath eingetragen: %s" % pfad)
    return True


def syzygy_zaehlen(pfad):
    if not os.path.isdir(pfad):
        return 0
    return sum(1 for n in os.listdir(pfad) if n.endswith((".rtbw", ".rtbz")))


def syzygy_holen(auto):
    """3-4-5-Steine-Tabellen laden. Bereits vorhandene Dateien werden uebersprungen,
    ein Abbruch kann also einfach neu gestartet werden."""
    kopf("Syzygy-Endspieltabellen (3-5 Steine)")
    print("  Quelle: %s" % SYZYGY_URL)
    print("  Ziel  : %s" % SYZYGY_DIR)
    print("  Groesse etwa 1 GB. Nur fuer Technik-Generator/-Pruefung noetig;")
    print("  ohne lokale Tabellen nutzt der Trainer weiter die Online-Tablebase.")
    if not frage("Herunterladen?", auto):
        return None
    try:
        liste = hole(SYZYGY_URL).decode("utf-8", "replace")
    except Exception as e:
        print("  Verzeichnis nicht abrufbar (%s)." % e)
        print("  Manuell: Dateien *.rtbw/*.rtbz von %s in einen Ordner laden und" % SYZYGY_URL)
        print('  dann  install.py --syzygy-pfad "<ordner>"')
        return None
    namen = sorted(set(re.findall(r'href="([A-Za-z]+v[A-Za-z]+\.rtb[wz])"', liste)))
    if not namen:
        print("  Keine Tabellen in der Liste gefunden - Seitenaufbau geaendert?")
        return None
    os.makedirs(SYZYGY_DIR, exist_ok=True)
    print("  %d Dateien" % len(namen))
    for i, n in enumerate(namen, 1):
        ziel = os.path.join(SYZYGY_DIR, n)
        if os.path.isfile(ziel) and os.path.getsize(ziel) > 0:
            continue
        print("  [%d/%d] %s" % (i, len(namen), n))
        teil = ziel + ".teil"
        try:
            hole(SYZYGY_URL + n, teil)
            os.replace(teil, ziel)
        except Exception as e:
            print("  Fehler bei %s: %s - erneut starten setzt fort." % (n, e))
            return None
    return SYZYGY_DIR


# ----------------------------------------------------------------------- Lauf

def _sf_nummer(text):
    """'Stockfish 18' / 'sf_19' / 'stockfish-18.1' -> (18,) bzw. (19,); None = unbekannt
    (z. B. Entwicklerversion 'Stockfish dev-20260101-...')."""
    if not text or "dev" in text.lower():
        return None
    m = re.search(r"(\d+)(?:\.(\d+))?", text)
    if not m:
        return None
    return (int(m.group(1)), int(m.group(2) or 0))


def sf_neueste():
    """Neuestes Release-Tag von GitHub (z. B. 'sf_19') oder None (offline)."""
    try:
        daten = json.loads(hole(RELEASE_API).decode("utf-8", "replace"))
        return daten.get("tag_name") or None
    except Exception:
        return None


def sf_update_hinweis(name):
    """Vergleicht die eingetragene Engine mit dem neuesten Release. True = Update da."""
    tag = sf_neueste()
    if not tag:
        print("  Update-Pruefung: GitHub nicht erreichbar.")
        return False
    have, new = _sf_nummer(name), _sf_nummer(tag)
    if have is None or new is None:
        print("  Neuestes Release: %s (eigene Version nicht vergleichbar: %s)" % (tag, name))
        return False
    if new > have:
        txt = str(new[0]) if not new[1] else "%d.%d" % new
        print("  NEUER: Stockfish %s ist erschienen (du hast %s)." % (txt, name))
        print("  Aktualisieren:  install.py --stockfish-update")
        return True
    print("  Aktuell (neuestes Release: %s)." % tag)
    return False


def pruefen_nur():
    umgebung_zeigen()
    pakete_pruefen()
    kopf("Stockfish")
    d = settings_lesen()
    exe = d.get("path") or ""
    if exe and os.path.isfile(exe):
        print("  Eingetragen: %s" % exe)
        name = stockfish_testen(exe)
        print("  Test: %s" % (name if name else "keine Antwort"))
        if name:
            sf_update_hinweis(name)
    elif exe:
        print("  Eingetragen, aber nicht vorhanden: %s" % exe)
    else:
        lokal = stockfish_finden(SF_DIR) if os.path.isdir(SF_DIR) else None
        if lokal:
            print("  Nicht eingetragen, aber gefunden: %s" % lokal)
        else:
            print("  Kein Stockfish.")
    kopf("Daten")
    for name in ("puzzles.db", "profiles", "trainer.db"):
        p = os.path.join(PROJ, name)
        print("  %-12s %s" % (name, "vorhanden" if os.path.exists(p) else "fehlt"))
    print("")
    print("Nur geprueft, nichts geaendert.")


def main(argv):
    auto = "--yes" in argv or "-y" in argv
    nur_pakete = "--nur-pakete" in argv
    nur_sf = "--nur-stockfish" in argv

    erzwungen = None
    if "--cpu" in argv:
        i = argv.index("--cpu")
        if i + 1 < len(argv):
            erzwungen = argv[i + 1].strip().lower()

    eigener = None
    if "--stockfish" in argv:
        i = argv.index("--stockfish")
        if i + 1 < len(argv):
            eigener = argv[i + 1]

    if "--pruefen" in argv:
        pruefen_nur()
        return 0

    if "--stockfish-update" in argv:
        kopf("Stockfish aktualisieren")
        d = settings_lesen()
        alt = d.get("path") or ""
        name = stockfish_testen(alt) if alt and os.path.isfile(alt) else None
        print("  Eingetragen: %s (%s)" % (alt or "-", name or "laeuft nicht"))
        if name and not sf_update_hinweis(name) and "--erzwingen" not in argv:
            return 0
        exe = stockfish_holen(auto, erzwungen)      # landet in <Projekt>/stockfish
        if not exe:
            return 1
        neu = stockfish_testen(exe)
        if not neu:
            print("  Neue Engine laeuft nicht - alter Pfad bleibt eingetragen.")
            if not erzwungen:
                print("  Versuch:  install.py --stockfish-update --cpu sse41")
            return 1
        print("  Antwort: %s" % neu)
        pfad_eintragen(exe)
        print("  Die alte Datei bleibt liegen: %s" % (alt or "-"))
        print("  Server neu starten, damit er die neue Engine nimmt.")
        return 0

    if "--syzygy-pfad" in argv:
        i = argv.index("--syzygy-pfad")
        pfad = argv[i + 1] if i + 1 < len(argv) else ""
        n = syzygy_zaehlen(pfad)
        if not n:
            print("Keine *.rtbw/*.rtbz-Dateien in: %s" % pfad)
            return 1
        print("%d Tabellendateien gefunden." % n)
        return 0 if syzygy_eintragen(os.path.abspath(pfad)) else 1

    if "--syzygy" in argv:
        ziel = syzygy_holen(auto)
        if ziel and syzygy_zaehlen(ziel):
            syzygy_eintragen(ziel)
            return 0
        return 1

    umgebung_zeigen()
    # Ohne Schalter: eine Auswahl am Anfang, danach keine Rueckfragen mehr. Mit --yes, --nur-pakete,
    # --nur-stockfish oder --stockfish bleibt der bisherige Ablauf.
    menue = not (auto or nur_pakete or nur_sf or eigener)
    wahl, sf_da, sf_vorher = set(), False, ""
    if menue:
        fehlt_p, fehlt_o = pakete_pruefen()
        sf_text, sf_da = stockfish_stand()
        sf_vorher = (settings_lesen().get("path") or "") if sf_da else ""
        wahl = auswahl(fehlt_p, fehlt_o, sf_text, sf_da)
        if not wahl:
            print("")
            print("Alles Noetige ist da - nichts geaendert." if not (fehlt_p or fehlt_o)
                  else "Nichts ausgewaehlt - nichts geaendert.")
            if fehlt_p:
                print("Achtung: Ohne die noetigen Bibliotheken startet der Trainer nicht.")
            return 1 if fehlt_p else 0
    elif not auto and not frage("\nWeiter?", auto):
        print("Abgebrochen.")
        return 1

    pakete_ok = True
    if menue:
        namen = (fehlt_p if 1 in wahl else []) + (fehlt_o if 2 in wahl else [])
        if namen:
            kopf("Bibliotheken installieren")
            pakete_ok = pip_install(namen)
        elif 1 in wahl or 2 in wahl:
            print("")
            print("  Bibliotheken: nichts zu tun, alles Gewaehlte ist da.")
        if fehlt_p:
            pakete_ok = (1 in wahl) and pakete_ok and pflicht_laeuft()
            if 1 not in wahl:
                print("")
                print("  Achtung: Noetige Bibliotheken fehlen und wurden nicht gewaehlt - der Server startet so nicht.")
    elif not nur_sf:
        pakete_ok = pakete_installieren(auto)

    exe = None
    if menue and 3 in wahl:
        lokal = stockfish_finden(SF_DIR) if os.path.isdir(SF_DIR) else None
        if lokal and not sf_da:
            kopf("Stockfish")
            print("  Im Projekt gefunden, kein Download noetig: %s" % lokal)
            exe = lokal
        else:
            exe = stockfish_holen(True, erzwungen)
    if not menue and not nur_pakete:
        if eigener:
            kopf("Stockfish")
            if os.path.isfile(eigener):
                exe = eigener
                print("  Pfad uebernommen: %s" % exe)
            else:
                print("  Datei nicht gefunden: %s" % eigener)
        else:
            d = settings_lesen()
            schon = d.get("path") or ""
            if schon and os.path.isfile(schon):
                kopf("Stockfish")
                print("  Bereits eingetragen: %s" % schon)
                if frage("Trotzdem neu herunterladen?", False):
                    exe = stockfish_holen(auto, erzwungen)
                else:
                    exe = schon
            else:
                lokal = stockfish_finden(SF_DIR) if os.path.isdir(SF_DIR) else None
                if lokal:
                    kopf("Stockfish")
                    print("  Im Projekt gefunden: %s" % lokal)
                    exe = lokal
                else:
                    exe = stockfish_holen(auto, erzwungen)

    if exe:
        print("  Teste Engine ...")
        name = stockfish_testen(exe)
        if name:
            print("  Antwort: %s" % name)
            pfad_eintragen(exe)
        else:
            print("  Engine laeuft nicht. Pfad wird nicht eingetragen.")
            if not erzwungen:
                print("  Versuch:  install.py --nur-stockfish --cpu sse41")
            exe = None
    if menue and 3 not in wahl and sf_da:
        exe = sf_vorher                       # war schon eingerichtet und bleibt, wie es ist

    kopf("Ergebnis")
    if nur_sf:
        print("  Pakete    : nicht geprueft (--nur-stockfish)")
    else:
        print("  Pakete    : %s" % ("ok" if pakete_ok else "unvollstaendig"))
    print("  Stockfish : %s" % (exe if exe else ("nicht eingerichtet (nicht gewaehlt)" if menue and 3 not in wahl
                                               else "nicht eingerichtet")))
    print("")
    print("  Server starten (mit DIESEM Interpreter):")
    print('    "%s" -m uvicorn app:app --reload' % sys.executable)
    print("    dann http://127.0.0.1:8000")
    print("")
    if not exe:
        print("  Ohne Stockfish laufen Puzzles, Movetrainer und Statistik.")
        print("  Die Minigames (Kalkulation, Endspiel, Eroeffnung) und die")
        print("  Varianten-Bewertung brauchen die Engine.")
        print("")
    print("  Puzzle-Datenbank (optional, CC0):")
    print("    https://database.lichess.org/lichess_db_puzzle.csv.zst")
    print("    python tools/import_tool.py csv lichess_db_puzzle.csv.zst --limit 50000")
    print("")
    print("  Lichess-Token (optional, nur fuer 'Haeufige Fehler der Gegner'):")
    print("    https://lichess.org/account/oauth/token - keine Rechte anhaken.")
    print("    Danach lokal in engine_settings.json unter \"lichessToken\" eintragen.")
    print("")
    print("  trainer.db und profiles/ wurden nicht angetastet.")
    return 0 if pakete_ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        print("")
        print("Abgebrochen.")
        sys.exit(1)
