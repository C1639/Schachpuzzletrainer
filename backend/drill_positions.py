"""Beispielstellungen fuer die drei Minigames - je zwei zum Anschauen.

Zur Lizenzspalte: FEN-Stellungen und Eroeffnungsnamen sind Sachinformation und
frei verwendbar. Geschuetzt waeren nur uebernommene Erklaertexte aus Buechern -
die Texte hier sind daher selbst geschrieben. Die Spalte wird trotzdem von
Anfang an gefuehrt, damit spaeter nachvollziehbar bleibt, was woher stammt.
"""

# ---------------------------------------------------------------- Endspiel
# Ziel: forciert mattsetzen, die Engine verteidigt optimal.
# 'par' = Mattdistanz der Ausgangsstellung; wird beim Import von Stockfish
# geprueft und ueberschrieben, die Zahl hier ist nur ein Startwert.
ENDGAME = [
    {
        "id": "EG_KQK_01",
        "name": "Dame gegen Koenig",
        "fen": "8/8/8/4k3/8/8/8/3QK3 w - - 0 1",
        "par": 10,
        "explanation": (
            "Das Grundmuster: die Dame verkleinert den Kaefig Zug um Zug, der "
            "eigene Koenig kommt nach. Achte auf Patt - der gegnerische Koenig "
            "braucht bis zum letzten Zug ein Feld."
        ),
        "source": "Grundstellung", "license": "gemeinfrei",
    },
    {
        "id": "EG_KRK_01",
        "name": "Turm gegen Koenig",
        "fen": "8/8/8/3k4/8/8/8/R3K3 w - - 0 1",
        "par": 16,
        "explanation": (
            "Treppenmatt: Turm und Koenig draengen den gegnerischen Koenig an "
            "den Rand. Ohne den eigenen Koenig geht es nicht - der Turm allein "
            "kann den Gegner nur begrenzen, nicht mattsetzen."
        ),
        "source": "Grundstellung", "license": "gemeinfrei",
    },
    {
        "id": "EG_KBBK_01",
        "name": "Zwei Laeufer gegen Koenig",
        "fen": "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1",
        "par": 18,
        "explanation": (
            "Die beiden Laeufer bilden eine Diagonalsperre, die der Koenig "
            "nicht ueberschreiten kann. Die Sperre Feld um Feld vorschieben, "
            "der eigene Koenig deckt dabei die Luecke."
        ),
        "source": "Grundstellung", "license": "gemeinfrei",
    },
    {
        "id": "EG_KRK_02",
        "name": "Turm gegen Koenig - Koenig schon am Rand",
        "fen": "4k3/8/8/8/8/8/6R1/4K3 w - - 0 1",
        "par": 12,
        "explanation": (
            "Hier steht der gegnerische Koenig bereits auf der Grundreihe. "
            "Jetzt zaehlt nur noch die Opposition: der eigene Koenig "
            "gegenueber, dann setzt der Turm matt."
        ),
        "source": "Grundstellung", "license": "gemeinfrei",
    },
    {
        "id": "EG_KQK_02",
        "name": "Dame gegen Koenig - Koenig in der Ecke",
        "fen": "7k/8/8/8/8/8/8/K5Q1 w - - 0 1",
        "par": 9,
        "explanation": (
            "Die Ecke ist die groesste Pattgefahr im ganzen Endspiel. Den "
            "eigenen Koenig heranfuehren und erst im letzten Moment das "
            "Mattfeld besetzen - nie vorher dem Gegner alle Felder nehmen."
        ),
        "source": "Grundstellung", "license": "gemeinfrei",
    },
    {
        "id": "EG_KBNK_01",
        "name": "Laeufer und Springer (schwer)",
        "fen": "8/8/8/4k3/8/8/8/2B1KN2 w - - 0 1",
        "par": 33,
        "explanation": (
            "Das schwerste Grundmatt. Der Koenig muss in die Ecke der "
            "Laeuferfarbe getrieben werden - in die falsche Ecke geht es "
            "nicht. Rechne mit deutlich ueber 30 Zuegen."
        ),
        "source": "Grundstellung", "license": "gemeinfrei",
    },
]

# ---------------------------------------------------------------- Kalkulation
# Modus "see": Abtauschrechnung auf einem Feld. Antwort rein rechnerisch,
#              eindeutig richtig oder falsch, ohne Engine.
# Modus "best": besten Zug finden, Bewertung ueber Top-3 + Toleranz.
CALC = [
    {
        "id": "CA_SEE_01",
        "kind": "see",
        "name": "Lohnt der Abtausch?",
        # Weisser Springer auf e5 wird von d6 und f6 gedeckt; Weiss hat Turm
        # und Dame auf der e-Linie. Frage: auf e5 schlagen oder nicht?
        "fen": "r2q1rk1/pp1nbppp/2p1pn2/3pN3/3P4/2NBP3/PPQ2PPP/R4RK1 b - - 0 1",
        "square": "e5",
        "explanation": (
            "Zaehle nicht die Figuren, sondern die Reihenfolge: der billigste "
            "Angreifer schlaegt zuerst, und nach jedem Schlagfall darf die "
            "Gegenseite abbrechen. Genau das rechnet die Abtauschbewertung aus."
        ),
        "source": "eigene Konstruktion", "license": "eigen",
    },
    {
        "id": "CA_BEST_01",
        "kind": "best",
        "name": "Bester Zug",
        "fen": "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
        "explanation": (
            "Zwei Figuren zielen auf f7. Rechne die Fortsetzung zu Ende, bevor "
            "du zuschlaegst - der erste zwingend aussehende Zug ist hier nicht "
            "automatisch der beste."
        ),
        "source": "eigene Konstruktion", "license": "eigen",
    },
]

# ---------------------------------------------------------------- Eroeffnung
# Zwei kurze Partien zum Durchrechnen. Der Drill sucht den ersten Zug, ab dem
# es dauerhaft bergab geht, und benennt Engine-Fakten plus Merkmale dazu.
OPENING = [
    {
        "id": "OP_01",
        "name": "Damenausflug im Italiener",
        "pgn": "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#",
        "explanation": (
            "Klassisches Schaefermatt-Muster - hier aus Sicht der schwarzen "
            "Seite lehrreich: 3...Nf6?? uebersieht die Deckung von f7."
        ),
        "source": "Lehrbeispiel", "license": "gemeinfrei",
    },
    {
        "id": "OP_02",
        "name": "Frueher Bauernraub",
        "pgn": "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Nxe4 "
               "6. d4 b5 7. Bb3 d5 8. dxe5 Be6 9. c3 Bc5 10. Nbd2 O-O",
        "explanation": (
            "Offene Spanische Verteidigung. Hier ist der Bauernraub Theorie und "
            "kein Fehler - gut geeignet, um zu sehen, dass ein Bewertungsausschlag "
            "allein noch keinen schlechten Zug beweist."
        ),
        "source": "Eroeffnungstheorie (Sachinformation)", "license": "frei",
    },
    {
        "id": "OP_03",
        "name": "Legalls Matt-Muster",
        "pgn": "1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 "
               "6. Bxf7+ Ke7 7. Nd5#",
        "explanation": (
            "Der Damenverlust ist hier gar keiner. Gut geeignet, um zu sehen, "
            "dass ein Bewertungssturz nach 5...Bxd1 in Wahrheit der Fehler von "
            "Schwarz ist - die Engine benennt den Schuldigen, nicht der Augenschein."
        ),
        "source": "Lehrbeispiel", "license": "gemeinfrei",
    },
    {
        "id": "OP_04",
        "name": "Franzoesisch - der eingeklemmte Laeufer",
        "pgn": "1. e4 e6 2. d4 d5 3. Nc3 Nf6 4. Bg5 Be7 5. e5 Nfd7 "
               "6. Bxe7 Qxe7 7. f4 O-O 8. Nf3 c5 9. Qd2 Nc6 10. O-O-O",
        "explanation": (
            "Ruhige Hauptvariante ohne groben Fehler. Der Nutzen liegt genau "
            "darin: Die Kurve bleibt flach, es gibt keine Bruchstelle - so "
            "siehst du, wie eine solide Eroeffnung im Verlauf aussieht."
        ),
        "source": "Eroeffnungstheorie (Sachinformation)", "license": "frei",
    },
]
