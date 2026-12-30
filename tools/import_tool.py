"""Import-Werkzeug fuer Puzzletrainer - alle Quellen unter einem Befehl.

Aus dem Projektordner aufrufen:

    python tools/import_tool.py info   irgendeine.db
    python tools/import_tool.py csv    lichess_db_puzzle.csv.zst
    python tools/import_tool.py csv    lichess_db_puzzle.csv --limit 50000
    python tools/import_tool.py sqlite puzzles_high_quality.db LichessHQ
    python tools/import_tool.py sqlite puzzles_high_quality.db LichessHQ --min-plays 100 --min-popularity 90
    python tools/import_tool.py pgn    taktik.pgn MeinSet
    python tools/import_tool.py pgn    tools/sample_set.pgn Beispiel   # Test-Set
    python tools/import_tool.py retag  MeineFehler     # Partie-Puzzles mit Motiven versehen

Voraussetzungen je nach Unterbefehl:
    csv mit .zst  ->  pip install zstandard
    pgn           ->  pip install chess

Gleicher Sammlungsname ersetzt die vorherige Sammlung.
Danach die Sammlung oben in der Kopfleiste bei "Datenbank" auswaehlen.

Python 3.9-kompatibel.
"""

import argparse
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend import db  # noqa: E402

BATCH = 5000


# ------------------------------------------------------------------ info
def cmd_info(args) -> int:
    """Schaut in eine unbekannte Datei: SQLite-Datenbank oder doch Text/PGN?"""
    path = Path(args.path)
    if not path.exists():
        print("Datei nicht gefunden: %s" % path)
        return 1
    print("Datei: %s  (%.1f MB)\n" % (path, path.stat().st_size / 1_048_576))

    head = path.open("rb").read(16)
    if not head.startswith(b"SQLite format 3"):
        print("Das ist KEINE SQLite-Datenbank. Anfang der Datei:\n")
        try:
            print(path.open(encoding="utf-8", errors="replace").read(600))
        except Exception as exc:
            print("Konnte nicht als Text lesen:", exc)
        print('\n-> Steht dort [Event "..."], ist es PGN: in .pgn umbenennen und'
              " mit  python tools/import_tool.py pgn <datei> <name>  importieren.")
        return 0

    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    tables = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
    print("Tabellen:", tables, "\n")
    for t in tables:
        try:
            n = conn.execute("SELECT COUNT(*) FROM [%s]" % t).fetchone()[0]
            cur = conn.execute("SELECT * FROM [%s] LIMIT 2" % t)
            cols = [d[0] for d in cur.description]
            rows = cur.fetchall()
            print("--- %s  (%d Zeilen)" % (t, n))
            print("Spalten:", cols)
            for r in rows:
                vals = {c: (str(r[c])[:60] if r[c] is not None else None) for c in cols}
                print("  Beispiel:", vals)
            print()
        except Exception as exc:
            print("--- %s: Fehler beim Lesen: %s\n" % (t, exc))
    conn.close()
    return 0


# ------------------------------------------------------------------- csv
def cmd_csv(args) -> int:
    """Lichess-Puzzle-CSV (auch .csv.zst) importieren."""
    if not Path(args.path).exists():
        print("Datei nicht gefunden: %s" % args.path)
        return 1
    n = db.import_csv(args.path, limit=args.limit)
    print("%d Puzzles importiert." % n)
    return 0


# ------------------------------------------------------------------- pgn
def cmd_pgn(args) -> int:
    """PGN-Set als eigene Sammlung importieren (braucht python-chess)."""
    if not Path(args.path).exists():
        print("Datei nicht gefunden: %s" % args.path)
        return 1
    n = db.import_pgn(args.path, args.name)
    print('%d Puzzles in Sammlung "%s" importiert.' % (n, args.name))
    return 0


# ---------------------------------------------------------------- sqlite
def cmd_retag(args) -> int:
    """Partie-Sammlung (generate_puzzles) nachtraeglich mit Motiven versehen."""
    try:
        from backend.generate_puzzles import retag
    except ImportError as e:
        if "generate_puzzles" in str(e):
            print("retag gehoert zu den Puzzles aus eigenen Partien und ist in dieser Version noch nicht enthalten.")
            return 1
        print("Fehlt: %s  ->  pip install chess" % e)
        return 1
    db.init_db()
    n = retag(args.collection)
    print("%d Puzzles in '%s' neu verschlagwortet." % (n, args.collection))
    return 0 if n else 1


def cmd_sqlite(args) -> int:
    """Lichess-Puzzle-Datenbank im SQLite-Format als Sammlung importieren.

    Erwartet die ueblichen Lichess-Spalten:
    PuzzleId, FEN, Moves, Rating, RatingDeviation, Popularity, NbPlays, Themes
    """
    src_path = Path(args.path)
    if not src_path.exists():
        print("Datei nicht gefunden: %s" % src_path)
        return 1

    src = sqlite3.connect(src_path)
    src.row_factory = sqlite3.Row

    table = args.table
    if not table:
        tables = [r[0] for r in src.execute(
            "SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
        if not tables:
            print("Keine Tabelle in der Datei gefunden.")
            return 1
        table = "puzzles" if "puzzles" in tables else tables[0]
    print('Lese Tabelle "%s" aus %s ...' % (table, src_path.name))

    where, params = [], []
    if args.min_rating is not None:
        where.append("CAST(Rating AS INTEGER) >= ?"); params.append(args.min_rating)
    if args.max_rating is not None:
        where.append("CAST(Rating AS INTEGER) <= ?"); params.append(args.max_rating)
    if args.min_plays is not None:
        where.append("CAST(NbPlays AS INTEGER) >= ?"); params.append(args.min_plays)
    if args.min_popularity is not None:
        where.append("CAST(Popularity AS INTEGER) >= ?"); params.append(args.min_popularity)
    sql = "SELECT PuzzleId, FEN, Moves, Rating, Themes FROM [%s]" % table
    if where:
        sql += " WHERE " + " AND ".join(where)

    db.init_db()
    inserted, skipped, batch = 0, 0, []
    ins = ("INSERT OR REPLACE INTO puzzles "
           "(id, fen, moves, rating, themes, collection, firstmove, tags) "
           "VALUES (?, ?, ?, ?, ?, ?, 'opponent', '')")

    with db.get_conn() as out:
        out.execute("DELETE FROM puzzles WHERE collection = ?", (args.name,))
        for row in src.execute(sql, params):
            try:
                rating = int(row["Rating"])
            except (TypeError, ValueError):
                skipped += 1
                continue
            if not row["FEN"] or not row["Moves"]:
                skipped += 1
                continue
            batch.append((row["PuzzleId"], row["FEN"], row["Moves"], rating,
                          row["Themes"] or "", args.name))
            if len(batch) >= BATCH:
                out.executemany(ins, batch)
                inserted += len(batch)
                batch.clear()
                print("  %d importiert ..." % inserted, end="\r")
                if args.limit and inserted >= args.limit:
                    break
        if batch and not (args.limit and inserted >= args.limit):
            out.executemany(ins, batch)
            inserted += len(batch)

    src.close()
    # Bestandscache verwerfen, damit UTM den neuen Bestand sieht
    try:
        db._invalidate_stock_caches()
    except AttributeError:
        pass
    print('\n%d Puzzles in Sammlung "%s" importiert.%s'
          % (inserted, args.name, (" (%d uebersprungen)" % skipped) if skipped else ""))
    return 0


# ------------------------------------------------------------------ CLI
def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Puzzles aus CSV, SQLite oder PGN importieren.")
    sub = p.add_subparsers(dest="cmd")

    s = sub.add_parser("info", help="Dateityp und Tabellen einer Datei anzeigen")
    s.add_argument("path")
    s.set_defaults(func=cmd_info)

    s = sub.add_parser("csv", help="Lichess-CSV oder .csv.zst importieren")
    s.add_argument("path", help="Pfad zur .csv oder .csv.zst")
    s.add_argument("--limit", type=int, default=None,
                   help="Nur die ersten N Puzzles importieren")
    s.set_defaults(func=cmd_csv)

    s = sub.add_parser("sqlite", help="Puzzle-Datenbank im SQLite-Format importieren")
    s.add_argument("path", help="Pfad zur .db-Datei")
    s.add_argument("name", help="Name der Sammlung (z. B. LichessHQ)")
    s.add_argument("--table", default=None, help="Tabellenname (Standard: automatisch)")
    s.add_argument("--limit", type=int, default=None, help="nur die ersten N Puzzles")
    s.add_argument("--min-rating", type=int, default=None, help="Puzzles ab diesem Rating")
    s.add_argument("--max-rating", type=int, default=None, help="Puzzles bis zu diesem Rating")
    s.add_argument("--min-plays", type=int, default=None, help="mind. so oft gespielt")
    s.add_argument("--min-popularity", type=int, default=None,
                   help="mind. diese Popularitaet")
    s.set_defaults(func=cmd_sqlite)

    s = sub.add_parser("retag", help="Partie-Puzzles nachtraeglich mit Motiven versehen")
    s.add_argument("collection", help="Name der Sammlung, z. B. MeineFehler")
    s.set_defaults(func=cmd_retag)

    s = sub.add_parser("pgn", help="PGN-Set als eigene Sammlung importieren")
    s.add_argument("path", help="Pfad zur .pgn-Datei")
    s.add_argument("name", help="Name der Sammlung (z. B. MeinSet)")
    s.set_defaults(func=cmd_pgn)

    return p


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if not getattr(args, "func", None):
        parser.print_help()
        return 1
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
