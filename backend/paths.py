"""Zentrale Pfade. Daten und Einstellungen liegen IMMER im Projektstamm,
unabhaengig davon, in welchem Unterordner der Code liegt.

Nur Standardbibliothek - darf auch von Werkzeugen ohne FastAPI importiert werden.
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

STATIC_DIR = ROOT / "static"
LEGACY_DB = ROOT / "trainer.db"            # alte Einzeldatei (alles zusammen)
PUZZLE_DB = ROOT / "puzzles.db"            # Puzzle-Bestand, von allen Profilen geteilt
PROFILE_DIR = ROOT / "profiles"            # je Profil eine Fortschrittsdatei
PROFILE_FILE = ROOT / "profile.txt"        # Name des aktiven Profils
SETTINGS_FILE = ROOT / "engine_settings.json"
BACKUP_DIR = ROOT / "backups"
MAIA_DIR = ROOT / "maia"                   # lc0 + Maia-1-Netze (optionaler Zusatz, nie mitliefern)
KURS_DIR = ROOT / "kurse_privat"           # eigene Kursdateien samt Uebersetzung (<Name>.de.json), nie mitliefern
