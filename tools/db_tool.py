"""Datenpflege fuer Puzzletrainer - Sichern, Zurueckspielen, Neu rechnen, Export.

Fasst die frueheren Skripte backup.py, recalc.py und export_attempts.py zusammen.
Aus dem Projektordner aufrufen:

    python tools/db_tool.py backup                 # Fortschritt aller Profile sichern
    python tools/db_tool.py backup --mit-puzzles   # zusaetzlich puzzles.db (gross)
    python tools/db_tool.py restore backups/2026-12-01_0300          # ganzer Sicherungsordner
    python tools/db_tool.py restore backups/2026-12-01_0300/profiles/standard.db
    python tools/db_tool.py recalc [--backup]      # Motiv-Elo aus den Versuchen neu rechnen
    python tools/db_tool.py export [--all | --file X.db]   # Versuche als CSV

Sicherungen landen in backups/<datum_uhrzeit>/. Vor jedem Zurueckspielen wird
die aktuelle Datei nach backups/vor_restore_<zeit>/ gesichert.

Getrennter Bestand (puzzles.db + profiles/): der Fortschritt steckt komplett in
profiles/*.db - genau das sichert "backup". Alt-Modus (nur trainer.db): "backup"
kopiert trainer.db, "backup --nur-fortschritt" nur die Tabellen ohne Puzzles.

Nur Standardbibliothek, Python 3.9-kompatibel.
"""

import argparse
import csv
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend import db  # noqa: E402
from backend.paths import (BACKUP_DIR, LEGACY_DB, PROFILE_DIR,  # noqa: E402
                           PROFILE_FILE, PUZZLE_DB, ROOT, SETTINGS_FILE)

# Tabellen, die NICHT zum Fortschritt gehoeren (Bestand bzw. Caches)
PUZZLE_TABLES = {"puzzles", "puzzle_themes"}
CACHE_TABLES = {"eval_cache", "explorer_cache"}


def stamp() -> str:
    return datetime.now().strftime("%Y-%m-%d_%H%M")


def _copy_db(src: Path, dst: Path) -> None:
    """Konsistente Kopie per SQLite-Backup-API - sicher auch bei laufendem Server."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    a = sqlite3.connect(str(src))
    b = sqlite3.connect(str(dst))
    with b:
        a.backup(b)
    a.close()
    b.close()


def _copy_progress_tables(src: Path, dst: Path) -> None:
    """Alt-Modus: alle Tabellen ausser Puzzle-Bestand und Caches kopieren."""
    if dst.exists():
        dst.unlink()
    s = sqlite3.connect(str(src))
    s.row_factory = sqlite3.Row
    d = sqlite3.connect(str(dst))
    tables = s.execute("SELECT name, sql FROM sqlite_master WHERE type='table' "
                       "AND name NOT LIKE 'sqlite_%' ORDER BY name").fetchall()
    for t in tables:
        name = t["name"]
        if name in PUZZLE_TABLES or name in CACHE_TABLES or not t["sql"]:
            continue
        d.execute(t["sql"])
        cur = s.execute("SELECT * FROM [%s]" % name)
        rows = cur.fetchall()
        if rows:
            marks = ",".join("?" for _ in cur.description)
            d.executemany("INSERT INTO [%s] VALUES (%s)" % (name, marks), [tuple(r) for r in rows])
        print("  %-24s %6d Zeilen" % (name, len(rows)))
    d.commit()
    s.close()
    d.close()


def _size(path: Path) -> str:
    total = sum(f.stat().st_size for f in path.rglob("*") if f.is_file()) if path.is_dir() \
        else path.stat().st_size
    return "%.1f MB" % (total / 1_048_576)


# ---------------------------------------------------------------- backup
def cmd_backup(args) -> int:
    target = BACKUP_DIR / stamp()
    if target.exists():
        target = BACKUP_DIR / (stamp() + datetime.now().strftime("%S"))

    if db.split_mode():
        profiles = sorted(PROFILE_DIR.glob("*.db"))
        if not profiles:
            print("Keine Profile in profiles/ gefunden - nichts zu sichern.")
            return 1
        for f in profiles:
            _copy_db(f, target / "profiles" / f.name)
            print("  Profil %-16s gesichert" % f.stem)
        if args.mit_puzzles:
            print("  puzzles.db wird kopiert (kann dauern) ...")
            _copy_db(PUZZLE_DB, target / PUZZLE_DB.name)
    else:
        if not LEGACY_DB.exists():
            print("Keine Datenbank gefunden (weder puzzles.db noch trainer.db).")
            return 1
        if args.nur_fortschritt:
            target.mkdir(parents=True, exist_ok=True)
            _copy_progress_tables(LEGACY_DB, target / "fortschritt.db")
        else:
            _copy_db(LEGACY_DB, target / LEGACY_DB.name)

    for f in (PROFILE_FILE, SETTINGS_FILE):        # klein, aber beim Neuaufsetzen noetig
        if f.exists():
            target.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(f), str(target / f.name))
    print("\nGesichert: %s  (%s)" % (target, _size(target)))
    return 0


# --------------------------------------------------------------- restore
def _restore_file(src: Path, dst: Path) -> None:
    if dst.exists():
        # NICHT neben die Datei legen: profiles/*.db wuerde sonst als Profil erscheinen.
        # Per Backup-API kopieren, damit auch Daten aus der -wal-Datei mitkommen.
        safety = BACKUP_DIR / ("vor_restore_" + stamp()) / dst.relative_to(ROOT)
        _copy_db(dst, safety)
        print("  Sicherheitskopie: %s" % safety.relative_to(ROOT))
    # Reste des WAL-Modus entfernen - sonst spielt SQLite alte Seiten in die
    # zurueckgespielte Datei ein.
    for suffix in ("-wal", "-shm"):
        side = Path(str(dst) + suffix)
        if side.exists():
            side.unlink()
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(str(src), str(dst))
    print("  wiederhergestellt: %s" % dst.relative_to(ROOT))


def cmd_restore(args) -> int:
    src = Path(args.path)
    if not src.exists():
        print("Nicht gefunden: %s" % src)
        return 1
    print("Server vorher beenden (Strg+C), sonst ueberschreibt er ggf. die Datei.\n")
    if src.is_dir():
        found = False
        for f in sorted((src / "profiles").glob("*.db")):
            _restore_file(f, PROFILE_DIR / f.name)
            found = True
        for name in (PUZZLE_DB.name, LEGACY_DB.name):
            if (src / name).exists():
                _restore_file(src / name, ROOT / name)
                found = True
        if not found:
            print("Im Ordner liegt keine bekannte Datenbank.")
            return 1
        return 0
    # Einzeldatei: in die Fortschrittsdatei des aktiven Profils
    _restore_file(src, db.progress_db_path())
    return 0


# ---------------------------------------------------------------- recalc
def cmd_recalc(args) -> int:
    if not db.progress_db_path().exists():
        print("Keine Fortschrittsdatei gefunden: %s" % db.progress_db_path())
        return 1
    if args.backup:
        ns = argparse.Namespace(mit_puzzles=False, nur_fortschritt=False)
        if cmd_backup(ns) != 0:
            return 1
    db.init_db()
    with db.get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM attempts").fetchone()[0]
    print("%d Versuche gefunden. Rechne neu ..." % total)

    db.recalc_ratings(progress=print)

    ratings = db.get_ratings("theme")
    if ratings:
        top = sorted(ratings.items(), key=lambda x: -x[1]["rating"])[:5]
        print("\nHoechste Werte danach:")
        for k, v in top:
            print("  %-22s %5s  (RD %s, %s Versuche)" % (k, v["rating"], v["rd"], v["n"]))
    lv = db.get_levels()
    print("\nRang (schwaechstes Motiv): %s  |  Performance (Schnitt): %s"
          % (lv["floor"], lv["average"]))
    return 0


# ---------------------------------------------------------------- export
EXPORT_COLS = ["rating", "themes", "correct", "ts", "ms", "mistakes", "revealed", "collection"]


def _count_attempts(path: Path) -> int:
    try:
        c = sqlite3.connect(str(path))
        n = c.execute("SELECT COUNT(*) FROM sqlite_master "
                      "WHERE type='table' AND name='attempts'").fetchone()[0]
        cnt = c.execute("SELECT COUNT(*) FROM attempts").fetchone()[0] if n else 0
        c.close()
        return cnt
    except Exception:  # noqa: BLE001
        return 0


def cmd_export(args) -> int:
    """Liest nur - legt nichts an und aendert nichts."""
    out = Path(args.out)
    found = [(p.stem, p) for p in sorted(PROFILE_DIR.glob("*.db"))] if PROFILE_DIR.exists() else []
    if LEGACY_DB.exists():
        found.append(("legacy", LEGACY_DB))
    print("Gefundene Versuchs-DBs:")
    if not found:
        print("  (keine profiles/*.db und keine trainer.db gefunden)")
    for name, path in found:
        print("  %-12s %6d Versuche   %s" % (name, _count_attempts(path), path.name))

    if args.file:
        chosen = [("datei", Path(args.file))]
    elif args.all:
        chosen = found
    else:
        p = db.progress_db_path()
        chosen = [(db.ACTIVE_PROFILE if db.split_mode() else "legacy", p)] if p.exists() else []
        print("\nAktives Profil: %s" % db.ACTIVE_PROFILE)
    if not chosen:
        print("\nNichts zu exportieren gefunden.")
        return 1

    total = 0
    with open(str(out), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["profile"] + EXPORT_COLS)
        for name, path in chosen:
            if not path.exists():
                print("  uebersprungen (fehlt): %s" % path)
                continue
            con = sqlite3.connect(str(path))
            con.row_factory = sqlite3.Row
            cols = [r[1] for r in con.execute("PRAGMA table_info(attempts)")]
            use = [c for c in EXPORT_COLS if c in cols]
            for r in con.execute("SELECT %s FROM attempts ORDER BY ts" % ", ".join(use)):
                w.writerow([name] + [(r[c] if c in use else "") for c in EXPORT_COLS])
                total += 1
            con.close()
    print("\n%d Versuche exportiert aus [%s]" % (total, ", ".join(n for n, _ in chosen)))
    print("Datei: %s" % out)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Puzzletrainer - Datenpflege")
    sub = ap.add_subparsers(dest="cmd", required=True)

    b = sub.add_parser("backup", help="Fortschritt sichern")
    b.add_argument("--mit-puzzles", action="store_true", help="auch puzzles.db sichern")
    b.add_argument("--nur-fortschritt", action="store_true",
                   help="Alt-Modus: nur Tabellen ohne Puzzle-Bestand")
    b.set_defaults(fn=cmd_backup)

    r = sub.add_parser("restore", help="Sicherung zurueckspielen (Ordner oder .db)")
    r.add_argument("path")
    r.set_defaults(fn=cmd_restore)

    rc = sub.add_parser("recalc", help="Motiv-Elo aus den Versuchen neu berechnen")
    rc.add_argument("--backup", action="store_true", help="vorher sichern")
    rc.set_defaults(fn=cmd_recalc)

    e = sub.add_parser("export", help="Versuche als CSV exportieren")
    e.add_argument("--all", action="store_true", help="alle Profile + Legacy")
    e.add_argument("--file", help="genau diese .db exportieren")
    e.add_argument("--out", default=str(ROOT / "export_attempts.csv"))
    e.set_defaults(fn=cmd_export)

    args = ap.parse_args()
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
