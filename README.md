<p align="center">
  <img src="docs/bilder/icon.png" width="120" alt="Puzzletrainer">
</p>

<h1 align="center">Puzzletrainer</h1>

<p align="center">
  Schach-Taktik lokal im Browser trainieren: Puzzles lösen, Schwächen je Motiv sehen, gezielt daran arbeiten.
</p>

<p align="center">
  <img src="docs/bilder/training.jpg" alt="Puzzletrainer: Brett, Trainingsstatus und Nachrichten">
</p>

Der Puzzletrainer läuft auf dem eigenen Rechner. Er nimmt Puzzles aus der offenen
[Lichess-Puzzle-Datenbank](https://database.lichess.org/#puzzles), merkt sich jeden Versuch und rechnet daraus
für jedes taktische Motiv eine eigene Elo. So sieht man, wo man wirklich steht, und der Trainer legt die
nächsten Puzzles dorthin, wo es hakt. Es wird nichts ins Internet hochgeladen.

**Stand:** Version 0.1.0, der erste öffentliche Stand mit dem Kern. Die Oberfläche ist deutsch, Englisch lässt
sich in den Einstellungen umschalten.

> **English:** A local chess tactics trainer (FastAPI + SQLite, plain JavaScript, no build step). It serves
> Lichess puzzles on a real chessground board, tracks every attempt, rates you per tactical motif and picks
> the next puzzles where you are weakest. Start with `START.bat` (Windows) or `./start.sh` (Linux, macOS).
> The interface is German with an English switch in the settings.

## Was drin ist

| | |
|---|---|
| ![Analyse](docs/bilder/analyse.jpg) | ![Langzeitauswertung](docs/bilder/langzeit.jpg) |
| ![3D-Brett](docs/bilder/brett3d.jpg) | ![Geister-Figuren](docs/bilder/geister.jpg) |

**Brett und Figuren**
- 2D-Brett mit [chessground](https://github.com/lichess-org/chessground), dem Brett von Lichess
- 3D-Brett mit [three.js](https://threejs.org), mit wählbarer Umgebung
- Figurensätze in 2D: cburnett, Merida, Fantasy, Letter, Pixel und die Geister dieses Projekts
- Figurensätze in 3D: Klassik, CleanStaunton, Geister, Poly Haven Marmor und „Martys Set“
- Eigene 2D- und 3D-Sätze lassen sich als Ordner dazulegen

**Training**
- Trainingsmodi: Manuell, Fordernd, Ultimate, Hellmode, Wiederholen, Woodpecker
- Ultimate stuft erst jedes Motiv ein, vermisst es dann und trainiert danach die Schwächen
- Test und Prüfung als feste Messungen
- Fehler kommen in einen Wiederholungsplan mit wachsenden Abständen
- Nach einem Fehlversuch erklärt ein kurzer Text den richtigen Zug

**Auswertung**
- Elo je Motiv mit Angabe, wie sicher der Wert ist
- Status: Fokus-Motive, Trainingstage, Stand von heute
- Analyse: Radar je Motiv, Quote, Fehlerarten, Fehlerliste, Zielscheibe
- Langzeitauswertung: Eloentwicklung, Motive gegen normal, Leistung nach Puzzle-Stärke
- Freiwillig: Vergleich mit den eigenen Lichess-Puzzle-Versuchen

**Drumherum**
- Mehrere Profile, jedes mit eigenem Fortschritt
- 31.248 Start-Puzzles aus der Lichess-Datenbank, quer durch alle Stärken und Motive
- Import der vollen Lichess-Datenbank und eigener PGN-Sets
- Optional Stockfish für die freie Analyse nach dem Lösen und den Bewertungsbalken

## Features in Planung

Diese Teile gibt es schon in der Entwicklung, sie kommen in späteren Versionen dazu:

- **Minigames:** Endspiel gegen die Engine, Kalkulation, Eröffnung
- **Movetrainer und Kurse:** Eröffnungsrepertoire als Karteikarten, eigene Kurs-PGNs
- **Eigene Partien:** Partien von Lichess und chess.com analysieren, Puzzles aus den eigenen Fehlern
- **Maia:** Einordnung, ob eine verpasste Taktik auf dem eigenen Niveau zu finden war
- **Coach mit Sprachmodell:** die Erklärtexte auf Wunsch von einem Sprachmodell formulieren lassen
- **Bericht:** die Gesamtansicht der Langzeitauswertung in neuer Anordnung
- **Starter für macOS** per Doppelklick

## Schnellstart

Gebraucht wird Python 3.8 oder neuer.

**Windows:** Doppelklick auf `START.bat`.

**Linux und macOS:**
```
./start.sh
```

Beim ersten Start wird alles eingerichtet (ein bis drei Minuten, mit Internet): eine eigene Python-Umgebung
im Ordner `.venv`, die Bibliotheken und die Start-Puzzles. Danach öffnet sich der Browser mit
http://127.0.0.1:8000. Unter Windows liegt anschließend die Verknüpfung „Puzzletrainer“ auf dem Desktop.

**Von Hand:**
```
python -m pip install -r requirements.txt
python -c "import sqlite3; sqlite3.connect('puzzles.db').close()"
python tools/import_tool.py csv starter_puzzles.csv
python -m uvicorn app:app
```

### Mehr Puzzles

Die volle Lichess-Datenbank (rund 250 MB) von https://database.lichess.org/lichess_db_puzzle.csv.zst laden,
in den Projektordner legen und einlesen:
```
python tools/import_tool.py csv lichess_db_puzzle.csv.zst --limit 300000
```
Ein eigenes PGN-Set wird als Sammlung eingelesen:
```
python tools/import_tool.py pgn mein_set.pgn MeinName
```

### Stockfish (optional)

Für die freie Analyse nach dem Lösen und den Bewertungsbalken. Unter Windows `Stockfish_installieren.bat`,
sonst:
```
python install.py
```
Die Puzzles selbst laufen ohne Engine.

## Deine Daten

Alles bleibt im Projektordner und steht in `.gitignore`:

- `puzzles.db`: der Puzzle-Bestand
- `profiles/`: der Fortschritt je Profil
- `engine_settings.json`: lokale Einstellungen

Für ein Update diese drei in den neuen Ordner kopieren. Eine Sicherung legt
`python tools/db_tool.py backup` an.

## Aufbau

```
app.py              Einstieg und Endpunkte
backend/            Logik: Auswahl, Elo je Motiv, Ränge, Trainingsmodi, Auswertungen
backend/db/         Datenbank-Schichten (Schema, Import, Auswahl, Statistik, Bericht)
static/             Oberfläche: index.html, js/, css/, Figuren, Töne, 3D
tools/              Kommandozeile: Import, Sicherung, Diagnose, Selbsttest
```

Kein Build-Schritt: Die Dateien unter `static/` werden so ausgeliefert, wie sie sind. Bibliotheken liegen
unter `static/vendor/`, zur Laufzeit wird nichts aus dem Netz geladen.

Zusatzmodule, die noch nicht mitkommen, meldet `/api/features`. Die Oberfläche blendet ihre Einstiege dann
aus (`static/css/features.css`).

**Selbsttest** (arbeitet nur in einem temporären Ordner, nie mit den eigenen Daten):
```
python tools/selftest.py
```

## Lizenz

Der Code steht unter der [GNU General Public License v3.0](LICENSE).

Mitgelieferte Teile anderer Urheber behalten ihre Lizenz:

| Teil | Urheber | Lizenz |
|---|---|---|
| chessground, chessops | Lichess | GPL-3.0 (`static/vendor/*/LICENSE.txt`) |
| three.js | three.js authors | MIT (`static/vendor/three/LICENSE.txt`) |
| Schriften Inter, JetBrains Mono, Space Grotesk | jeweilige Urheber | OFL (`static/vendor/fonts/`) |
| Figuren cburnett, Merida | Colin M.L. Burnett, Armando Hernandez Marroquin | GPLv2+ |
| Figuren Fantasy | Maurizio Monge | MIT |
| Figuren Letter, Pixel | usolando, therealqtpi | AGPLv3+ |
| Töne | Enigmahack (Lichess-Tonsatz „sfx“) | AGPLv3+ |
| 3D-Satz „Poly Haven Marmor“, Umgebung „Klassisch“ | Poly Haven | CC0 (`static/scene3d/QUELLEN.txt`) |
| Start-Puzzles | Lichess-Puzzle-Datenbank | CC0 |

Einzelheiten zu den Figuren stehen in `static/pieces/LIZENZEN.txt`, zu den Tönen in
`static/sounds/frei/LIZENZ.txt`.

Das Programm-Icon mit dem Geist ist urheberrechtlich geschützt und darf außerhalb dieses Projekts nicht ohne
Zustimmung verwendet werden (siehe `static/pieces/LIZENZEN.txt`).
