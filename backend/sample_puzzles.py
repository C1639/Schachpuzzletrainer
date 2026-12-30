"""Eingebaute Beispiel-Puzzles, damit die App sofort ohne CSV-Download laeuft.

Format wie im Lichess-Dump:
- fen: Stellung VOR dem ersten Zug
- moves: UCI-Zuege. moves[0] ist der Gegnerzug (wird automatisch gespielt),
  danach spielt der Loeser die ungeraden Indizes (1, 3, 5, ...).
"""

SAMPLE_PUZZLES = [
    {
        # Weiss am Zug (nach Gegnerzug): Grundreihenmatt Td8#
        "id": "SAMPLE01",
        "fen": "r5k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1",
        "moves": "a8a7 d1d8",
        "rating": 900,
        "themes": "mateIn1 backRankMate endgame short",
    },
    {
        # Schwarz am Zug (nach Gegnerzug): Grundreihenmatt Td1#
        "id": "SAMPLE02",
        "fen": "3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",
        "moves": "a1a2 d8d1",
        "rating": 950,
        "themes": "mateIn1 backRankMate rookEndgame short",
    },
]
