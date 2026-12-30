"""Datenbank-Schicht: Puzzles (mehrere Sammlungen), Versuche, Statistik, Raenge, Radar.

Aufgeteilt in Module (Schichten, nur Abhaengigkeiten nach unten):
    catalog    Motiv-Katalog, Phasen, Meta-Tokens, Raenge (Decken) und Elo-Stufen.
    core       Profile, Datenbankverbindung, Schema/Migrationen. Einziger Ort mit veraenderlichem
    review     Wiederholungsplaner (Spaced Repetition) fuer Puzzles, Karten, Techniken
    rating     Glicko-Bewertung je Motiv/Phase/Tag, Auswertungs-Integritaet (Versuchstypen,
    importer   Themen-Index, Beispiel-Puzzles, Import aus Lichess-CSV und PGN, Sammlungen.
    ranks      Zeitfenster, Motiv-Aggregate, Decken/Rang-Uebersicht, Radar.
    selection  Puzzle-Auswahl: Zufall mit Filtern, Fehler-Wiederholung, Auto, Challenger, Pruefung, Tests.
    stats      Verlauf, Schwierigkeitsprofil, Konsistenz, Korrelationen, Heute, Metalabels.
    report     Pruefungs-/Testlaeufe, Trainingsbericht, Datenbasis, Snapshots und Vergleich.
    analysis   Mastery-Matrix, automatische Auffaelligkeiten, Fehlerdetail, Ledger-Statistik.
    training   Lernmethoden: Planer nach jedem Versuch, Woodpecker-Sets und -Zyklen
    errors     Fehlertyp je Fehlversuch und Fehlerprofil (Wo / Warum / Was tun)

Alle Namen der Module sind als ``db.xyz`` erreichbar (automatisch exportiert,
neue Funktionen muessen hier NICHT eingetragen werden). Veraenderlicher Zustand
(aktives Profil, Datenpfade) wird live aus ``core`` gelesen - siehe __getattr__.
"""

from __future__ import annotations

from types import ModuleType as _ModuleType

from . import catalog, core, review, rating, importer, ranks  # noqa: F401
from . import selection, stats, report, analysis, training, errors  # noqa: F401

_MODULES = (catalog, core, review, rating, importer, ranks, selection, stats, report,
            analysis, training, errors)

# Werte, die sich zur Laufzeit aendern (Profilwechsel) oder im Selbsttest umgebogen
# werden: nicht kopieren, sondern bei jedem Zugriff aus core lesen.
_LIVE = ("ACTIVE_PROFILE", "DB_PATH", "BASE_DIR", "LEGACY_DB", "PUZZLE_DB", "PROFILE_DIR",
         "PROFILE_FILE")

# Oeffentliche (und interne) Namen aller Module hier bereitstellen - Aufrufer
# schreiben weiter db.get_conn(), db.record_attempt() usw. Gleichnamige Definitionen
# in zwei Modulen waeren ein Fehler; das prueft tools/selftest.py.
for _m in _MODULES:
    for _k, _v in vars(_m).items():
        if _k.startswith("__") or _k in _LIVE or isinstance(_v, _ModuleType):
            continue
        globals().setdefault(_k, _v)
del _m, _k, _v


def __getattr__(name):
    if name in _LIVE:
        return getattr(core, name)
    raise AttributeError("module %r has no attribute %r" % (__name__, name))
