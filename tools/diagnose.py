"""Diagnose fuer Puzzletrainer - fasst check_routes.py, probe_engine.py und
drills_selftest.py zusammen. Aus dem Projektordner und mit DEMSELBEN Python
aufrufen, das auch uvicorn startet (z. B. C:\\Users\\<Name>\\anaconda3\\python.exe):

    python tools/diagnose.py routes            # welche API-Routen sind registriert?
    python tools/diagnose.py engine            # startet Stockfish und zeigt den Status
    python tools/diagnose.py drills            # Selbsttest der Minigames (dauert)
    python tools/diagnose.py drills --schnell  # ohne Eroeffnungsanalyse
    python tools/diagnose.py themes            # alle Themen im Bestand + ob der Katalog sie kennt

Python 3.9-kompatibel.
"""

import argparse
import sys
import time
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


# ---------------------------------------------------------------- routes
def cmd_routes() -> int:
    """405 bei POST und 404 bei GET auf denselben Pfad heisst: die Anfrage ist bis
    zum StaticFiles-Mount durchgefallen - Router fehlt oder steht hinter dem Mount."""
    print("Interpreter:", sys.executable)
    try:
        import app as appmod
    except Exception:
        print("\nFEHLER beim Import von app.py:")
        traceback.print_exc()
        return 1
    routes = appmod.app.routes
    api = [r for r in routes if str(getattr(r, "path", "")).startswith("/api/")]
    print("\n%d Routen insgesamt, davon %d unter /api/.\n" % (len(routes), len(api)))
    groups = {}
    for r in api:
        parts = r.path.split("/")
        key = "/".join(parts[:3]) if len(parts) > 3 and parts[2] in ("rep", "drill", "utm") else "/api"
        groups.setdefault(key, []).append(r)
    for key in sorted(groups):
        print("=== %s (%d) ===" % (key, len(groups[key])))
        for r in groups[key]:
            print("   %-38s %s" % (r.path, ",".join(sorted(getattr(r, "methods", []) or []))))
        print()
    mounts = [i for i, r in enumerate(routes) if type(r).__name__ == "Mount"]
    if not mounts:
        print("BEFUND: Kein StaticFiles-Mount - das Frontend wird nicht ausgeliefert.")
        return 2
    if max(mounts) != len(routes) - 1:
        print("BEFUND: Der Mount auf '/' steht NICHT am Ende - Routen dahinter liefern 404/405.")
        print("        include_router(...) muss oberhalb von app.mount(...) stehen.")
        return 3
    print("BEFUND: Alles registriert, Mount steht am Ende.")
    print("        Falls trotzdem 404/405: uvicorn komplett neu starten (nicht nur --reload).")
    return 0


# ---------------------------------------------------------------- engine
def cmd_engine() -> int:
    from backend import engine
    try:
        print("Engine:", engine._start().id)
    except Exception:  # noqa: BLE001
        traceback.print_exc()
    print(engine.status())
    return 0


# ---------------------------------------------------------------- themes
def cmd_themes() -> int:
    """Liest nur. Zeigt, welche Lichess-Themen im Bestand vorkommen und wie der
    Katalog sie einordnet - Grundlage, um EXTRA_THEMES zu pflegen."""
    from backend import db
    db.THEME_COUNT_CACHE.clear()
    counts = {k: v for k, v in db.theme_counts().items() if not k.startswith("__")}
    if not counts:
        print("Kein Themen-Index gefunden (Server einmal starten, dann erneut).")
        return 1
    core = dict(db.THEME_CATALOG)
    extra = {t: (l, g) for t, l, g in db.EXTRA_THEMES}
    print("%-22s %9s  %s" % ("Thema", "Puzzles", "Einordnung"))
    unknown = 0
    for t, n in sorted(counts.items(), key=lambda x: -x[1]):
        if t in core:
            where = ("Phase" if t in db.PHASE_THEMES else "Motiv") + " - " + core[t]
        elif t in extra:
            where = "Zusatz/%s - %s" % (extra[t][1], extra[t][0])
        elif t in db.META_TOKENS:
            where = "Meta (keine Elo)"
        else:
            where = "UNBEKANNT - noch nicht im Katalog"
            unknown += 1
        print("%-22s %9d  %s" % (t, n, where))
    print("\n%d Themen, davon %d dem Katalog unbekannt." % (len(counts), unknown))
    return 0


# ---------------------------------------------------------------- drills
def head(title):
    print("\n" + "=" * 62)
    print(title)
    print("=" * 62)


def cmd_drills(schnell: bool) -> int:
    head("1. Voraussetzungen")
    import os
    print("  Interpreter    :", sys.executable)
    print("  Python         :", sys.version.split()[0])
    print("  Arbeitsordner  :", os.getcwd())
    try:
        import chess
        print("  python-chess   :", chess.__version__)
    except ImportError:
        print("  FEHLT: python-chess  ->  pip install chess")
        return 1
    try:
        import fastapi
        print("  fastapi        :", fastapi.__version__, "(Endpunkte verfuegbar)")
    except ImportError:
        print("  fastapi        : fehlt in DIESEM Interpreter.")
        print("                   Fuer den Selbsttest egal - die Logik laeuft ohne.")
        print("                   ABER: der Interpreter, mit dem du uvicorn startest,")
        print("                   braucht python-chess, sonst hat die App keine Drills.")

    from backend import engine
    st = engine.status()
    print("  Stockfish-Pfad :", st["path"])
    print("  gefunden       :", st["ok"])
    if st.get("name"):
        print("  Version        :", st["name"])
    print("  Profil         :", st["profile"], "| Kerne:", st["cores"])
    if not st["ok"]:
        print("  FEHLER:", st["error"])
        print("  Pfad anpassen:  python install.py --stockfish \"D:\\pfad\\stockfish.exe\"")
        return 1

    from backend import drills
    from backend import drill_positions as DP
    drills.init_db()
    print("  Tabellen + Beispiele angelegt.")

    # ---------------------------------------------------------------- 2
    head("2. Abtauschrechnung (ohne Engine)")
    p = DP.CALC[0]
    for answer in ("schlagen", "nicht"):
        t = time.perf_counter()
        res = drills.evaluate_see(p["fen"], p["square"], answer)
        ms = (time.perf_counter() - t) * 1000
        print(f"  Antwort '{answer:<9}' -> richtig={res['correct']!s:<5} "
              f"SEE={res['see']:>5}  empfohlen: {res['should']}  ({ms:.1f} ms)")
    print("  erster Schlagzug:", res["firstCapture"])
    print("  Merke: genau eine der beiden Antworten muss richtig sein.")

    # ---------------------------------------------------------------- 3
    head("3. Kalkulation - bester Zug (Top-3 + Toleranz)")
    p = DP.CALC[1]
    lines = engine.analyse(p["fen"], depth=16, multipv=3)
    print("  Engine-Top-3:")
    for l in lines:
        val = ("Matt in %s" % l["mate"]) if l["mate"] is not None else ("%+d" % (l["cp"] or 0))
        print(f"    {l['rank']}. {l['san']:<7} {val:>10}   {' '.join(l['pv'][:5])}")
    probe = lines[0]["move"]
    t = time.perf_counter()
    res = drills.evaluate_best(p["fen"], probe, depth=16)
    print(f"\n  Testzug {res['playedSan']}: {res['verdict']} "
          f"(Rang {res['rank']}, Verlust {res['lossCp']}) "
          f"[{(time.perf_counter()-t):.1f} s]")
    assert res["correct"], "Der beste Zug muss als richtig gelten!"
    print("  OK - der beste Zug wird als richtig erkannt.")

    # ---------------------------------------------------------------- 4
    head("4. Endspiel - forciertes Matt")
    for p in DP.ENDGAME:
        fen = p["fen"]
        d = engine.mate_distance(fen, depth=20)
        print(f"\n  {p['name']}: Stockfish sagt Matt in {d} (hinterlegt: {p['par']})")
        if d is None:
            print("    WARNUNG: kein forciertes Matt gefunden.")
            continue
        # Fuenf optimale Zuege spielen und die Distanz mitlaufen lassen
        cur, moves = fen, []
        for i in range(5):
            best = engine.best_reply(cur, depth=18)
            if best is None:
                break
            step = drills.endgame_step(cur, best, depth=18)
            moves.append(step["playedSan"])
            print(f"    {i+1}. {step['playedSan']:<7} Antwort {str(step['reply']):<7} "
                  f"-> {step['note']}")
            if step.get("mated") or step.get("stalemate"):
                break
            cur = step["fen"]
            if step["lost"] not in (0, None):
                print("    WARNUNG: optimaler Zug verliert Distanz -"
                      " Vorzeichenlogik pruefen.")

    # ---------------------------------------------------------------- 5
    if schnell:
        head("5. Eroeffnung - uebersprungen (--schnell)")
        print("  Ohne --schnell wird eine ganze Partie durchgerechnet.")
        return 0

    head("5. Eroeffnung - Bruchstelle finden")
    for p in DP.OPENING:
        print(f"\n  {p['name']}")
        t = time.perf_counter()
        res = drills.analyse_opening(p["pgn"], depth=14)
        secs = time.perf_counter() - t
        print(f"    {len(res['moves'])} Halbzuege in {secs:.1f} s "
              f"({secs/max(1,len(res['moves'])):.2f} s je Halbzug)")
        fb = res["firstBreak"]
        if fb:
            seite = "Weiss" if fb["white"] else "Schwarz"
            print(f"    Erste Bruchstelle: {fb['moveNo']}. {fb['san']} ({seite}), "
                  f"Abfall {fb['drop']} Hundertstel")
            for f in fb["features"]:
                print("      -", f)
        else:
            print("    Keine Bruchstelle ueber der Schwelle - alle Zuege im Rahmen.")
    return 0



def main() -> int:
    ap = argparse.ArgumentParser(description="Puzzletrainer - Diagnose")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("routes", help="registrierte API-Routen pruefen")
    sub.add_parser("engine", help="Stockfish starten und Status zeigen")
    sub.add_parser("themes", help="Themen im Bestand gegen den Katalog pruefen")
    d = sub.add_parser("drills", help="Selbsttest der Minigames")
    d.add_argument("--schnell", action="store_true", help="ohne Eroeffnungsanalyse")
    args = ap.parse_args()
    if args.cmd == "routes":
        return cmd_routes()
    if args.cmd == "engine":
        return cmd_engine()
    if args.cmd == "themes":
        return cmd_themes()
    return cmd_drills(args.schnell)


if __name__ == "__main__":
    sys.exit(main())
