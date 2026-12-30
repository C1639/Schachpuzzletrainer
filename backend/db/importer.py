"""Themen-Index, Beispiel-Puzzles, Import aus Lichess-CSV und PGN, Sammlungen.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import sqlite3
import csv
from collections import defaultdict
from pathlib import Path

from ..sample_puzzles import SAMPLE_PUZZLES
from .catalog import TECHNIQUE_PREFIX, THEME_COUNT_CACHE
from .core import (_invalidate_stock_caches, clear_histogram_cache, get_conn, init_db,
                   stock_cached)


def index_themes(conn=None, only_missing: bool = True) -> int:
    """Fuellt die Themen-Zuordnungstabelle (macht die Motivsuche schnell)."""
    clear_histogram_cache()   # neue Puzzles -> neue Ratingverteilung
    own = conn is None
    conn = conn or get_conn()
    try:
        if only_missing:
            rows = conn.execute(
                "SELECT id, themes FROM puzzles WHERE id NOT IN "
                "(SELECT DISTINCT puzzle_id FROM puzzle_themes)").fetchall()
        else:
            conn.execute("DELETE FROM puzzle_themes")
            rows = conn.execute("SELECT id, themes FROM puzzles").fetchall()
        batch = []
        for r in rows:
            for t in (r["themes"] or "").split():
                batch.append((r["id"], t))
            if len(batch) >= 20000:
                conn.executemany(
                    "INSERT OR IGNORE INTO puzzle_themes (puzzle_id, theme) VALUES (?, ?)", batch)
                batch.clear()
        if batch:
            conn.executemany(
                "INSERT OR IGNORE INTO puzzle_themes (puzzle_id, theme) VALUES (?, ?)", batch)
        if not only_missing:
            # Techniken stehen nicht in puzzles.themes - nach Vollaufbau wieder herstellen
            try:
                conn.execute("INSERT OR IGNORE INTO puzzle_themes (puzzle_id, theme) "
                             "SELECT puzzle_id, ? || technique FROM puzzle_techniques",
                             (TECHNIQUE_PREFIX,))
            except sqlite3.OperationalError:  # Tabelle fehlt in sehr alten DBs
                pass
        if own:
            conn.commit()
        if rows:
            THEME_COUNT_CACHE.clear()          # neue Themen -> Zaehlung neu
        return len(rows)
    finally:
        if own:
            conn.close()


def seed_samples() -> None:
    with get_conn() as conn:
        if conn.execute("SELECT COUNT(*) FROM puzzles").fetchone()[0]:
            return
        conn.executemany(
            "INSERT OR IGNORE INTO puzzles (id, fen, moves, rating, themes) VALUES (?, ?, ?, ?, ?)",
            [(p["id"], p["fen"], p["moves"], p["rating"], p["themes"]) for p in SAMPLE_PUZZLES],
        )
        index_themes(conn)


def import_csv(path: str | Path, limit: int | None = None) -> int:
    path = Path(path)
    init_db()
    if path.suffix == ".zst":
        import io
        import zstandard
        fh = zstandard.ZstdDecompressor().stream_reader(open(path, "rb"))
        text = io.TextIOWrapper(fh, encoding="utf-8")
    else:
        text = open(path, encoding="utf-8")

    inserted, batch = 0, []
    sql = ("INSERT OR REPLACE INTO puzzles (id, fen, moves, rating, themes, collection, firstmove) "
           "VALUES (?, ?, ?, ?, ?, 'lichess', 'opponent')")
    with text, get_conn() as conn:
        for row in csv.DictReader(text):
            if limit and inserted + len(batch) >= limit:
                break                          # genau 'limit' Zeilen, nicht 5000er-Schritte
            batch.append((row["PuzzleId"], row["FEN"], row["Moves"], int(row["Rating"]), row["Themes"]))
            if len(batch) >= 5000:
                conn.executemany(sql, batch); inserted += len(batch); batch.clear()
        if batch:
            conn.executemany(sql, batch); inserted += len(batch)
        index_themes(conn)
    _invalidate_stock_caches()
    return inserted


def import_pgn(path: str | Path, name: str) -> int:
    """Importiert eine PGN-Sammlung als eigene Puzzle-Datenbank.

    Jede Partie = ein Puzzle: Startstellung aus dem FEN-Header, Hauptvariante = Loesung.
    Der Loeser ist am Zug (firstmove='solver'). Braucht python-chess.
    """
    import chess
    import chess.pgn

    init_db()
    inserted = 0
    with get_conn() as conn:
        conn.execute("DELETE FROM puzzles WHERE collection = ?", (name,))
        with open(path, encoding="utf-8", errors="replace") as f:
            i = 0
            while True:
                game = chess.pgn.read_game(f)
                if game is None:
                    break
                board = game.board()  # beachtet [FEN]/[SetUp]-Header
                moves = [m.uci() for m in game.mainline_moves()]
                if not moves:
                    continue
                try:
                    rating = int(game.headers.get("Rating", "1500"))
                except (ValueError, TypeError):
                    rating = 1500
                conn.execute(
                    "INSERT OR REPLACE INTO puzzles "
                    "(id, fen, moves, rating, themes, collection, firstmove) "
                    "VALUES (?, ?, ?, ?, 'custom', ?, 'solver')",
                    (f"{name}_{i:05d}", board.fen(), " ".join(moves), rating, name),
                )
                i += 1; inserted += 1
        index_themes(conn)
    _invalidate_stock_caches()
    return inserted


def get_collections() -> list:
    # Zaehlt alle Puzzles je Sammlung - je Bestandsstand nur einmal (core.stock_cached).
    def compute(conn):
        rows = conn.execute(
            "SELECT collection, COUNT(*) AS c FROM puzzles GROUP BY collection ORDER BY collection"
        ).fetchall()
        return [(r["collection"] or "lichess", r["c"]) for r in rows]

    return [{"name": n, "count": c} for n, c in stock_cached("collections", compute)]


def get_collection_tags(collection: str) -> list:
    """Vorhandene Tags einer Sammlung mit Anzahl (fuer den Filter im Frontend)."""
    with get_conn() as conn:
        rows = conn.execute(
            # genau diese Bedingung nutzt den Teil-Index idx_puzzles_tagged (core.init_db);
            # NULL faellt bei "<> ''" ebenfalls heraus, das Ergebnis ist dasselbe wie vorher
            "SELECT tags FROM puzzles WHERE collection = ? AND tags <> ''",
            (collection,)).fetchall()
    counts: dict[str, int] = defaultdict(int)
    for r in rows:
        for t in (r["tags"] or "").split():
            counts[t] += 1
    return [{"tag": t, "count": c} for t, c in sorted(counts.items(), key=lambda x: -x[1])]
