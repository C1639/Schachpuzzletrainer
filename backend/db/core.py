"""Profile, Datenbankverbindung, Schema/Migrationen. Einziger Ort mit veraenderlichem
Zustand (ACTIVE_PROFILE, DB_PATH) - andere Module lesen ihn nur ueber Funktionen.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

import json
import sqlite3
import string
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Optional

from ..paths import LEGACY_DB, PROFILE_DIR, PROFILE_FILE, PUZZLE_DB, ROOT
from .catalog import META_TOKENS, THEME_COUNT_CACHE


BASE_DIR = ROOT                          # Projektstamm (Daten liegen dort, nicht in backend/)
DEFAULT_PROFILE = "standard"


def _read_active_profile() -> str:
    f = PROFILE_FILE
    if f.exists():
        name = f.read_text(encoding="utf-8").strip()
        if name:
            return name
    return DEFAULT_PROFILE


ACTIVE_PROFILE = _read_active_profile()
DB_PATH = PROFILE_DIR / f"{ACTIVE_PROFILE}.db"   # Fortschritt des aktiven Profils

# Zeichenvorrat der Lichess-Puzzle-IDs - Basis fuer den Zufallsanker
_ID_ALPHABET = string.ascii_letters + string.digits


def split_mode() -> bool:
    """True, sobald der Puzzle-Bestand ausgelagert ist."""
    return PUZZLE_DB.exists()


def progress_db_path() -> Path:
    """Datei mit dem Fortschritt des aktiven Profils (Versuche, Ratings, ...).

    Getrennter Bestand: profiles/<profil>.db - sonst die alte trainer.db.
    Werkzeuge (Sicherung, Neuberechnung) muessen DIESE Datei pruefen, nicht
    pauschal DB_PATH: im Alt-Modus existiert DB_PATH gar nicht.
    """
    return DB_PATH if split_mode() else LEGACY_DB


# Rating-Histogramme der Zufallsauswahl (selection._rating_histogram). Liegt hier
# unten, damit auch der Import (importer) den Cache leeren darf.
_HIST_CACHE: dict = {}
_HIST_TTL = 600          # Sekunden; jeder Themen-Index-Lauf leert den Cache zusaetzlich


def clear_histogram_cache() -> None:
    _HIST_CACHE.clear()


# Zaehlungen ueber den ganzen Bestand (Sammlungen, Legende) zwischenspeichern.
# Die Signatur kostet vier Nachschlagevorgaenge und aendert sich bei Import, Loeschen
# und Themen-Index. Aenderungen an vorhandenen Zeilen (z. B. Sammlung umbenannt) sieht
# sie nicht - deshalb gilt ein Eintrag hoechstens STOCK_MEMO_TTL Sekunden.
_STOCK_MEMO: dict = {}
STOCK_MEMO_TTL = 600


def stock_signature(conn) -> tuple:
    pz = "pz." if split_mode() else ""

    def one(sql):
        try:
            row = conn.execute(sql).fetchone()
            return row[0] if row else None
        except sqlite3.Error:
            return None

    return (one("SELECT MAX(rowid) FROM puzzles"), one("SELECT MAX(rowid) FROM puzzle_themes"),
            one(f"PRAGMA {pz}page_count"), one(f"PRAGMA {pz}freelist_count"))


def stock_cached(key, compute):
    """compute(conn) hoechstens einmal je Bestandsstand ausfuehren (siehe oben)."""
    now = time.time()
    with get_conn() as conn:
        sig = stock_signature(conn)
        hit = _STOCK_MEMO.get(key)
        if hit and hit[0] == sig and now - hit[1] < STOCK_MEMO_TTL:
            return hit[2]
        val = compute(conn)
    _STOCK_MEMO[key] = (sig, now, val)
    return val


# Code-Pruefung F5: Profilwechsel und Speichern eines Versuchs schliessen sich aus.
# RLock: set_profile() kann innerhalb eines bereits gesperrten Bereichs laufen.
PROFILE_LOCK = threading.RLock()
_PROFILE_HOOKS: list = []


def on_profile_change(fn) -> None:
    """fn() wird nach jedem Profilwechsel aufgerufen - fuer Zwischenspeicher, die
    Werte des aktiven Profils enthalten (Tempo-Norm, Fokus-Wechsel, ...)."""
    if fn not in _PROFILE_HOOKS:
        _PROFILE_HOOKS.append(fn)


def set_profile(name: str) -> str:
    """Wechselt das Profil (Fortschrittsdatei). Puzzles bleiben gemeinsam."""
    global ACTIVE_PROFILE, DB_PATH
    name = "".join(c for c in name if c.isalnum() or c in "-_ ").strip() or DEFAULT_PROFILE
    with PROFILE_LOCK:
        ACTIVE_PROFILE = name
        PROFILE_DIR.mkdir(exist_ok=True)
        DB_PATH = PROFILE_DIR / f"{name}.db"
        PROFILE_FILE.write_text(name, encoding="utf-8")
        init_db()
        for fn in list(_PROFILE_HOOKS):
            fn()
    return name


def list_profiles() -> list:
    PROFILE_DIR.mkdir(exist_ok=True)
    names = sorted(p.stem for p in PROFILE_DIR.glob("*.db"))
    if ACTIVE_PROFILE not in names:
        names.append(ACTIVE_PROFILE)
    out = []
    for n in names:
        f = PROFILE_DIR / f"{n}.db"
        attempts = 0
        if f.exists():
            c = None
            try:
                c = sqlite3.connect(f)
                attempts = c.execute("SELECT COUNT(*) FROM attempts").fetchone()[0]
            except sqlite3.Error:
                attempts = 0                   # leere oder fremde Datei: als 0 zeigen
            finally:
                if c is not None:
                    c.close()
        out.append({"name": n, "attempts": attempts, "active": n == ACTIVE_PROFILE})
    return out


DB_TIMEOUT = 15.0


class _ClosingConnection(sqlite3.Connection):
    """Code-Pruefung F6: "with get_conn() as conn:" bestaetigt die Transaktion UND
    schliesst die Verbindung am Blockende (sqlite3 allein schliesst dort nicht)."""

    def __exit__(self, exc_type, exc, tb):
        try:
            return super().__exit__(exc_type, exc, tb)
        finally:
            self.close()


def get_conn() -> sqlite3.Connection:
    """Verbindung zum aktiven Profil. Ist der Bestand ausgelagert, wird puzzles.db
    dazugehaengt - unqualifizierte Tabellennamen finden ihn dann automatisch."""
    # timeout: bei parallelem Schreiben (Generierung/Import im Hintergrund) bis zu
    # 15 s warten statt sofort "database is locked" zu melden.
    if not split_mode():
        conn = sqlite3.connect(LEGACY_DB, timeout=DB_TIMEOUT,  # Alt-Modus: eine Datei
                               factory=_ClosingConnection)
    else:
        PROFILE_DIR.mkdir(exist_ok=True)
        conn = sqlite3.connect(DB_PATH, timeout=DB_TIMEOUT, factory=_ClosingConnection)
        conn.execute("ATTACH DATABASE ? AS pz", (str(PUZZLE_DB),))
    conn.row_factory = sqlite3.Row
    return conn


# --------------------------------------------- F2: Versuch-Kennung (Doppel-Schutz)
CLIENT_KEEP_DAYS = 30


def _client_table(conn) -> None:
    conn.execute("CREATE TABLE IF NOT EXISTS attempt_client ("
                 "client_id TEXT PRIMARY KEY, response TEXT NOT NULL, ts REAL NOT NULL)")


def attempt_client_get(client_id: str):
    """Gespeicherte Antwort zu einer Versuch-Kennung oder None."""
    with get_conn() as conn:
        _client_table(conn)
        row = conn.execute("SELECT response FROM attempt_client WHERE client_id = ?",
                           (client_id,)).fetchone()
    return json.loads(row[0]) if row else None


def attempt_client_put(client_id: str, response: dict) -> None:
    """Antwort zur Kennung merken (alte Eintraege nach CLIENT_KEEP_DAYS weg)."""
    now = time.time()
    with get_conn() as conn:
        _client_table(conn)
        conn.execute("INSERT OR REPLACE INTO attempt_client (client_id, response, ts) "
                     "VALUES (?,?,?)", (client_id, json.dumps(response, default=str), now))
        conn.execute("DELETE FROM attempt_client WHERE ts < ?",
                     (now - CLIENT_KEEP_DAYS * 86400,))


def _add_column(conn, table, coldef_name, coldef_sql):
    try:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {coldef_sql}")
    except sqlite3.OperationalError:
        pass  # Spalte existiert schon


def _retire_incompatible(conn, table: str, required) -> Optional[str]:
    """Gibt es `table` schon mit anderem Aufbau (aus einer frueheren Version), wird
    sie umbenannt statt geloescht (Daten bleiben erhalten), damit CREATE TABLE die
    aktuelle Form anlegen kann. Indizes der alten Tabelle werden entfernt, sonst
    verhindern gleichnamige Indizes das Anlegen der neuen. Rueckgabe: neuer Name."""
    cols = {r[1] for r in conn.execute(f"PRAGMA main.table_info({table})")}
    if not cols or set(required) <= cols:
        return None
    base = f"{table}_alt_{datetime.now().strftime('%Y%m%d')}"
    new, i = base, 1
    while conn.execute("SELECT 1 FROM main.sqlite_master WHERE name = ?", (new,)).fetchone():
        i += 1
        new = f"{base}_{i}"
    conn.execute(f"ALTER TABLE main.{table} RENAME TO {new}")
    for (idx,) in conn.execute("SELECT name FROM main.sqlite_master WHERE type = 'index' "
                               "AND tbl_name = ? AND sql IS NOT NULL", (new,)).fetchall():
        conn.execute(f'DROP INDEX main."{idx}"')
    print(f"Hinweis: alte Tabelle {table} (anderer Aufbau) als {new} aufbewahrt; "
          f"neu befuellen mit: python tools/db_tool.py recalc --backup")
    return new


def init_db() -> None:
    pz = "pz." if split_mode() else ""
    with get_conn() as conn:
        # WAL: Lesen und Schreiben blockieren sich nicht gegenseitig (Training
        # waehrend Generierung/Import). Einstellung bleibt in der Datei gespeichert.
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            if pz:
                conn.execute("PRAGMA pz.journal_mode=WAL")
        except sqlite3.OperationalError:
            pass                               # z. B. Netzlaufwerk - dann ohne WAL
        # --- Puzzle-Bestand (geteilt) ---
        conn.executescript(f"""
            CREATE TABLE IF NOT EXISTS {pz}puzzles (
                id TEXT PRIMARY KEY, fen TEXT NOT NULL, moves TEXT NOT NULL,
                rating INTEGER NOT NULL, themes TEXT NOT NULL,
                collection TEXT DEFAULT 'lichess', firstmove TEXT DEFAULT 'opponent',
                tags TEXT DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS {pz}idx_puzzles_rating ON puzzles(rating);
            CREATE INDEX IF NOT EXISTS {pz}idx_puzzles_collection ON puzzles(collection);
            CREATE INDEX IF NOT EXISTS {pz}idx_puzzles_coll_rating ON puzzles(collection, rating);

            CREATE TABLE IF NOT EXISTS {pz}puzzle_themes (
                puzzle_id TEXT NOT NULL,
                theme     TEXT NOT NULL,
                PRIMARY KEY (puzzle_id, theme)
            );
            CREATE INDEX IF NOT EXISTS {pz}idx_pt_theme ON puzzle_themes(theme);
            -- Fuer den Zufallsanker in get_random_puzzle: der Index liefert die
            -- Reihenfolge (rating, id) fertig sortiert, dadurch entfaellt der
            -- Sortierbaum. Das (theme, puzzle_id)-Paar macht die EXISTS-Pruefung
            -- zu einem reinen Index-Zugriff ohne Tabellenlookup.
            CREATE INDEX IF NOT EXISTS {pz}idx_pz_coll_rating_id
                ON puzzles(collection, rating, id);
            CREATE INDEX IF NOT EXISTS {pz}idx_pt_theme_pid
                ON puzzle_themes(theme, puzzle_id);

            -- Endspiel-Techniken (tools/classify_techniques.py). Quelle der Wahrheit;
            -- zusaetzlich als Thema "tech:<name>" in puzzle_themes fuer die Auswahl.
            CREATE TABLE IF NOT EXISTS {pz}puzzle_techniques (
                puzzle_id  TEXT NOT NULL,
                technique  TEXT NOT NULL,
                confidence TEXT NOT NULL,          -- hoch | mittel
                verified   INTEGER,                -- 1/0 per Syzygy, NULL = ungeprueft
                PRIMARY KEY (puzzle_id, technique)
            );
        """)

        # --- Fortschritt (je Profil) ---
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                puzzle_id TEXT NOT NULL, rating INTEGER NOT NULL, themes TEXT NOT NULL,
                correct INTEGER NOT NULL, ts TEXT NOT NULL, collection TEXT DEFAULT 'lichess',
                mistakes INTEGER DEFAULT 0,
                wrong_moves TEXT DEFAULT '',
                revealed INTEGER DEFAULT 0,
                ms INTEGER DEFAULT 0,
                features TEXT DEFAULT '',
                failed_ply INTEGER DEFAULT -1,
                glyph TEXT DEFAULT '',
                trace TEXT DEFAULT '',           -- JSON: voller Loeserverlauf inkl. Zeit/Zug
                side TEXT DEFAULT '',            -- 'w'/'b': mit welcher Farbe geloest
                solver_moves INTEGER DEFAULT 0,  -- Laenge der Loesung in eigenen Zuegen
                capture_version INTEGER DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_attempts_ts ON attempts(ts);
            CREATE INDEX IF NOT EXISTS idx_attempts_puzzle ON attempts(puzzle_id, ts);

            CREATE TABLE IF NOT EXISTS exams (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                level INTEGER NOT NULL, ts TEXT NOT NULL, correct INTEGER NOT NULL,
                mistakes INTEGER NOT NULL, total INTEGER NOT NULL, passed INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_exams_level ON exams(level, ts);

            CREATE TABLE IF NOT EXISTS test_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts TEXT NOT NULL, kind TEXT NOT NULL, target INTEGER,
                n INTEGER NOT NULL, correct INTEGER NOT NULL, avg_elo INTEGER,
                detail TEXT NOT NULL
            );

            -- Gemeinsamer Wiederholungsplaner (Puzzles, Movetrainer-Karten,
            -- Eroeffnungslinien, Techniken) - siehe db/review.py
            CREATE TABLE IF NOT EXISTS review_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL, ref TEXT NOT NULL,
                due TEXT NOT NULL, interval_days REAL NOT NULL DEFAULT 0,
                ease REAL NOT NULL DEFAULT 2.5, reps INTEGER NOT NULL DEFAULT 0,
                lapses INTEGER NOT NULL DEFAULT 0, last_grade TEXT DEFAULT '',
                last_ts TEXT DEFAULT '', created TEXT NOT NULL, source TEXT DEFAULT '',
                suspended INTEGER NOT NULL DEFAULT 0,
                UNIQUE(kind, ref)
            );
            CREATE INDEX IF NOT EXISTS idx_review_due ON review_items(kind, suspended, due);

            -- Woodpecker: feste Sets, die in Zyklen immer schneller geloest werden
            CREATE TABLE IF NOT EXISTS woodpecker_sets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE, source TEXT NOT NULL,
                created TEXT NOT NULL, size INTEGER NOT NULL, params TEXT DEFAULT '{}'
            );
            CREATE TABLE IF NOT EXISTS woodpecker_items (
                set_id INTEGER NOT NULL, pos INTEGER NOT NULL, puzzle_id TEXT NOT NULL,
                PRIMARY KEY (set_id, pos)
            );
            CREATE TABLE IF NOT EXISTS woodpecker_cycles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                set_id INTEGER NOT NULL, cycle INTEGER NOT NULL,
                started TEXT NOT NULL, finished TEXT DEFAULT '',
                target_days INTEGER NOT NULL,
                solved INTEGER DEFAULT 0, correct INTEGER DEFAULT 0, total_ms INTEGER DEFAULT 0,
                UNIQUE(set_id, cycle)
            );

            CREATE TABLE IF NOT EXISTS report_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts TEXT NOT NULL,
                label TEXT NOT NULL,
                scope TEXT NOT NULL,
                kind TEXT NOT NULL,             -- 'test' | 'exam' | 'manual'
                report_version INTEGER NOT NULL,
                data TEXT NOT NULL              -- eingefrorene Kennzahlen als JSON
            );

            CREATE TABLE IF NOT EXISTS rating_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT NOT NULL, kind TEXT NOT NULL, rating REAL NOT NULL,
                rd REAL NOT NULL, n INTEGER NOT NULL, ts TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_hist_key ON rating_history(key, ts);

            CREATE TABLE IF NOT EXISTS ratings (
                key TEXT PRIMARY KEY, kind TEXT NOT NULL, rating REAL NOT NULL,
                rd REAL NOT NULL, n INTEGER NOT NULL DEFAULT 0, updated TEXT
            );
        """)

        # Migration alter Dateien
        for col, ddl in [("collection", "collection TEXT DEFAULT 'lichess'"),
                         ("firstmove", "firstmove TEXT DEFAULT 'opponent'"),
                         ("tags", "tags TEXT DEFAULT ''")]:
            _add_column(conn, f"{pz}puzzles", col, ddl)
        for col, ddl in [("collection", "collection TEXT DEFAULT 'lichess'"),
                         ("mistakes", "mistakes INTEGER DEFAULT 0"),
                         ("wrong_moves", "wrong_moves TEXT DEFAULT ''"),
                         ("revealed", "revealed INTEGER DEFAULT 0"),
                         ("ms", "ms INTEGER DEFAULT 0"),
                         ("features", "features TEXT DEFAULT ''"),
                         ("failed_ply", "failed_ply INTEGER DEFAULT -1"),
                         ("glyph", "glyph TEXT DEFAULT ''"),
                         ("trace", "trace TEXT DEFAULT ''"),
                         ("side", "side TEXT DEFAULT ''"),
                         ("solver_moves", "solver_moves INTEGER DEFAULT 0"),
                         ("capture_version", "capture_version INTEGER DEFAULT 0"),
                         # Auswertungs-Integritaet (AI-4/AI-6)
                         ("attempt_type", "attempt_type TEXT DEFAULT ''"),
                         ("time_status", "time_status TEXT DEFAULT ''"),
                         ("over_limit", "over_limit INTEGER DEFAULT 0"),
                         ("primary_theme", "primary_theme TEXT DEFAULT ''"),
                         # Laufbericht: Versuch gehoert zu Test/Pruefung <run_ref>
                         ("run_ref", "run_ref TEXT DEFAULT ''")]:
            _add_column(conn, "attempts", col, ddl)
        _add_column(conn, "test_runs", "run_ref", "run_ref TEXT DEFAULT ''")
        _add_column(conn, "exams", "run_ref", "run_ref TEXT DEFAULT ''")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_attempts_run ON attempts(run_ref)"
                     " WHERE run_ref <> ''")
        # Tags-Filter (/api/tags): nur Puzzles MIT Tag stehen im Index. Ohne ihn liest die
        # Abfrage das Feld tags aller Puzzles der Sammlung (881.000 Zeilen fuer eine leere Liste).
        try:
            conn.execute(f"CREATE INDEX IF NOT EXISTS {pz}idx_puzzles_tagged "
                         "ON puzzles(collection) WHERE tags <> ''")
        except sqlite3.OperationalError:
            pass                               # Bestand schreibgeschuetzt: dann ohne Index
        # AI-1: Elo-Erwartung je Versuch und Dimension. Eine fruehere Version legte
        # eine gleichnamige Tabelle mit anderen Spalten an -> erst beiseitelegen.
        _retire_incompatible(conn, "attempt_rating_events",
                             ("attempt_id", "key", "kind", "puzzle_rating", "before",
                              "after", "expected", "weight", "ts"))
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS attempt_rating_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                attempt_id INTEGER NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL,
                puzzle_rating INTEGER NOT NULL, before REAL NOT NULL, after REAL NOT NULL,
                expected REAL NOT NULL, weight REAL NOT NULL, ts TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_are_attempt ON attempt_rating_events(attempt_id);
            CREATE INDEX IF NOT EXISTS idx_are_key ON attempt_rating_events(key, ts);
        """)

        # Meta-Etiketten (master/masterVsMaster/superGM, short/long, crushing ...) sind
        # reine Herkunfts-/Typ-Info und bekommen KEINE Elo. Alte Rating-Zeilen aus
        # frueheren Versionen hier automatisch entfernen (sonst zeigt z. B. "master" Elo).
        if META_TOKENS:
            marks = ",".join("?" * len(META_TOKENS))
            toks = tuple(META_TOKENS)
            conn.execute(f"DELETE FROM ratings WHERE key IN ({marks})", toks)
            conn.execute(f"DELETE FROM rating_history WHERE key IN ({marks})", toks)


def _invalidate_stock_caches() -> None:
    """Nach einem Import: zwischengespeicherte Bestandsinfos verwerfen."""
    THEME_COUNT_CACHE.clear()
    _HIST_CACHE.clear()
    _STOCK_MEMO.clear()
    try:
        from .. import utm
        utm.invalidate_stock_cache()
    except ImportError:
        pass          # utm ist optional, Import darf daran nicht scheitern
