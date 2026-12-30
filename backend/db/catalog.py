"""Motiv-Katalog, Phasen, Meta-Tokens, Raenge (Decken) und Elo-Stufen.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations


THEME_CATALOG = [
    ("fork", "Gabel"), ("pin", "Fesselung"), ("skewer", "Spiess"),
    ("discoveredAttack", "Abzugsangriff"), ("doubleCheck", "Doppelschach"),
    ("sacrifice", "Opfer"), ("deflection", "Ablenkung"), ("attraction", "Hinlenkung"),
    ("interference", "Interferenz"), ("intermezzo", "Zwischenzug"),
    ("quietMove", "Ruhiger Zug"), ("xRayAttack", "Roentgenangriff"),
    ("clearance", "Raeumung"), ("hangingPiece", "Haengende Figur"),
    ("trappedPiece", "Gefangene Figur"), ("capturingDefender", "Verteidiger schlagen"),
    ("backRankMate", "Grundreihenmatt"), ("smotheredMate", "Ersticktes Matt"),
    ("mateIn1", "Matt in 1"), ("mateIn2", "Matt in 2"), ("mateIn3", "Matt in 3"),
    ("endgame", "Endspiel"), ("rookEndgame", "Turmendspiel"),
    ("pawnEndgame", "Bauernendspiel"), ("promotion", "Umwandlung"),
    ("enPassant", "En passant"), ("kingsideAttack", "Koenigsangriff"),
    ("queensideAttack", "Damenfluegelangriff"), ("zugzwang", "Zugzwang"),
    ("middlegame", "Mittelspiel"), ("opening", "Eroeffnung"),
]

RADAR_THEMES = [
    ("fork", "Gabel"), ("pin", "Fesselung"), ("skewer", "Spiess"),
    ("discoveredAttack", "Abzugsangriff"), ("deflection", "Ablenkung"),
    ("attraction", "Hinlenkung"), ("sacrifice", "Opfer"),
    ("hangingPiece", "Haengende Figur"), ("backRankMate", "Grundreihenmatt"),
    ("promotion", "Umwandlung"), ("intermezzo", "Zwischenzug"),
]

# Endspiel-Typen zaehlen wie Phasen: keine Rang-Sperre, eigene Dimension statt
# Motiv-Gewicht (sonst wuerde "Laeuferendspiel" ein taktisches Motiv verwaessern).
ENDGAME_TYPES = ["pawnEndgame", "rookEndgame", "bishopEndgame", "knightEndgame",
                 "queenEndgame", "queenRookEndgame"]
PHASE_THEMES = {"opening", "middlegame", "endgame", *ENDGAME_TYPES}

# Zusaetzlich waehlbare Lichess-Themen (E1). Sie sind KEINE Kernmotive: nicht in
# Auto-Kalibrierung, UTM, Rang-System oder Radar - nur Filter + eigene Statistik.
# Im Dropdown erscheinen nur Themen, die im Bestand tatsaechlich vorkommen
# (tools/diagnose.py themes zeigt die echte Liste deiner Datenbank).
EXTRA_THEMES = [
    # Endspiel-Typen (Gruppe endgameType)
    ("bishopEndgame", "Laeuferendspiel", "endgameType"),
    ("knightEndgame", "Springerendspiel", "endgameType"),
    ("queenEndgame", "Damenendspiel", "endgameType"),
    ("queenRookEndgame", "Dame+Turm-Endspiel", "endgameType"),
    # Mattbilder
    ("anastasiaMate", "Anastasias Matt", "matePattern"),
    ("arabianMate", "Arabisches Matt", "matePattern"),
    ("bodenMate", "Bodens Matt", "matePattern"),
    ("doubleBishopMate", "Laeuferpaar-Matt", "matePattern"),
    ("dovetailMate", "Schwalbenschwanz-Matt", "matePattern"),
    ("hookMate", "Hakenmatt", "matePattern"),
    ("killBoxMate", "Kill-Box-Matt", "matePattern"),
    ("vukovicMate", "Vukovic-Matt", "matePattern"),
    ("mateIn4", "Matt in 4", "matePattern"),
    ("mateIn5", "Matt in 5+", "matePattern"),
    # Weitere Aufgabenarten
    ("defensiveMove", "Verteidigungszug", "special"),
    ("exposedKing", "Ungeschuetzter Koenig", "special"),
    ("advancedPawn", "Vorgerueckter Bauer", "special"),
    ("discoveredCheck", "Abzugsschach", "special"),
    ("attackingF2F7", "Angriff auf f2/f7", "special"),
    ("underPromotion", "Unterverwandlung", "special"),
    ("castling", "Rochade", "special"),
]
# Endspiel-Techniken (E2): erkannt von backend/techniques.py, gespeichert in
# puzzle_techniques und als Thema "tech:<token>" im Themen-Index (nicht in
# puzzles.themes -> keine Elo, nur Auswahl).
TECHNIQUE_PREFIX = "tech:"
TECHNIQUES = [
    ("quadrat", "Quadratregel / Wettlauf"),
    ("opposition", "Opposition"),
    ("schluesselfeld", "Schluesselfelder"),
    ("entfernterFreibauer", "Entfernter Freibauer"),
    ("durchbruch", "Bauerndurchbruch"),
    ("lucena", "Lucena (Brueckenbau)"),
    ("philidor", "Philidor-Verteidigung"),
    ("turmHinterFreibauer", "Turm hinter den Freibauern"),
]
EXTRA_THEMES += [(TECHNIQUE_PREFIX + t, lbl, "technique") for t, lbl in TECHNIQUES]

THEME_GROUP_LABELS = {"phase": "Phasen", "motif": "Motive", "endgameType": "Endspiel-Typen",
                      "matePattern": "Mattbilder", "special": "Weitere Aufgabenarten",
                      "technique": "Endspiel-Technik"}

# Anzahl Puzzles je Thema (fuer "nur zeigen, was es gibt"). Wird nach einem
# Import von core._invalidate_stock_caches geleert.
THEME_COUNT_CACHE: dict = {}

# Meta-Etiketten sind KEINE Motive: sie bekommen KEINE Elo und zaehlen nicht als
# Motiv, bleiben aber als Auswertungsdimension ("Aufgabentyp") erhalten - siehe
# get_metalabel_stats(). Laufen laengere / defensivere / hochwertigere Aufgaben
# schlechter? Genau diese Frage sollen sie beantworten.
META_GROUPS = [
    ("length", "Laenge der Aufgabe",
     [("oneMove", "Ein Zug"), ("short", "Kurz"),
      ("long", "Lang"), ("veryLong", "Sehr lang")]),
    ("advantage", "Art des Vorteils",
     [("mate", "Matt"), ("crushing", "Klar gewonnen"),
      ("advantage", "Kleiner Vorteil"), ("equality", "Verteidigen/Halten")]),
    ("source", "Partiequelle",
     [("master", "Meister"), ("masterVsMaster", "Meister vs. Meister"),
      ("superGM", "Super-GM")]),
    # Marker aus eigenen Partien (generate_puzzles.py, Review-Modus). Frueher als
    # "Motiv" gezaehlt -> bekamen Elo und verduennten das Mehrfachmotiv-Gewicht.
    ("game", "Aus eigenen Partien",
     [("fromGames", "Eigene Partie"), ("mine", "Deine Chance"),
      ("opponent", "Chance des Gegners"), ("found", "Damals gefunden"),
      ("missed", "Damals verpasst"), ("defensive", "Verteidigung")]),
]
META_TOKENS = {tok for _, _, items in META_GROUPS for tok, _ in items}

# Token -> deutsches Label (fuer den Elo-Feed nach dem Loesen etc.)
THEME_LABELS = dict(THEME_CATALOG)
for _tok, _lbl in [("opening", "Eroeffnung"), ("middlegame", "Mittelspiel"),
                   ("endgame", "Endspiel"), ("rookEndgame", "Turmendspiel"),
                   ("pawnEndgame", "Bauernendspiel")]:
    THEME_LABELS.setdefault(_tok, _lbl)
for _tok, _lbl, _grp in EXTRA_THEMES:
    THEME_LABELS.setdefault(_tok, _lbl)


BASE_CEILING, BAND, NEEDED, MAX_CEILING = 1000, 200, 5, 2600


def ceiling_for(correct: int) -> int:
    return min(MAX_CEILING, BASE_CEILING + BAND * (correct // NEEDED))
