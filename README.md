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

### Brett und Figuren

<p align="center">
  <img src="docs/bilder/brett3d.jpg" alt="3D-Brett mit dem Figurensatz „Martys Set“">
</p>

- 2D-Brett mit [chessground](https://github.com/lichess-org/chessground), dem Brett von Lichess
- 3D-Brett mit [three.js](https://threejs.org), frei drehbar, mit wählbarer Umgebung:
  [Klassisch](docs/bilder/umgebung_klassisch.jpg) (heller Raum mit Tisch und Stuhl) oder
  [Geist](docs/bilder/geister.jpg) (gemütliches Zimmer), auf Wunsch mit Pult für die Züge
- [Figurensätze in 2D](docs/bilder/figuren_2d.jpg): cburnett, Merida, Fantasy, Letter, Pixel und die Geister dieses Projekts
- [Figurensätze in 3D](docs/bilder/figuren_3d.jpg): Klassik, CleanStaunton, Geister, Poly Haven Marmor und „Martys Set“
- Eigene 2D- und 3D-Sätze lassen sich als Ordner dazulegen

**Die Sätze in 2D**

![Figurensätze in 2D: cburnett, Merida, Fantasy, Letter, Pixel, Geister](docs/bilder/figuren_2d.jpg)

**Die Sätze in 3D**

![Figurensätze in 3D: Martys Set, Geister, Klassik, CleanStaunton, Poly Haven Marmor](docs/bilder/figuren_3d.jpg)

| Umgebung „Klassisch“ | Umgebung „Geist“ |
|---|---|
| ![3D-Brett in der Umgebung Klassisch](docs/bilder/umgebung_klassisch.jpg) | ![Geister-Figuren in der Umgebung Geist](docs/bilder/geister.jpg) |

### Training

- Trainingsmodi: Manuell, Fordernd, Ultimate, Hellmode, Wiederholen, Woodpecker
- Ultimate stuft erst jedes Motiv ein, vermisst es dann und trainiert danach die Schwächen
  ([Trainingsstatus im Bild](docs/bilder/training.jpg))
- Test und Prüfung als feste Messungen
- Fehler kommen in einen Wiederholungsplan mit wachsenden Abständen
- Nach einem Fehlversuch erklärt ein kurzer Text den richtigen Zug
- Nach dem Lösen: [freie Analyse mit Stockfish](docs/bilder/puzzle_analyse.jpg) mit den besten Zügen,
  Pfeilen und Bewertungsbalken

![Puzzle-Analyse mit Engine, Pfeil und Bewertungsbalken](docs/bilder/puzzle_analyse.jpg)

### Auswertung

Jeder Versuch zählt für die Motive des Puzzles. Daraus rechnet der Trainer eine Elo je Motiv und zeigt sie
in drei Reitern neben dem Brett: Status, Analyse und Langzeitauswertung.

![Reiter Analyse mit dem Radar je Motiv](docs/bilder/analyse.jpg)

**Analyse** – die wichtigsten Anzeigen, jede mit Bild:

- [Leistung pro Motiv als Radar](docs/bilder/analyse_radar.png): Elo je Motiv und die Veränderung gegen den
  Stand vor 30 oder 90 Tagen oder gegen den Start. Dieselben Daten gibt es [mit Motiv-Symbolen](docs/bilder/analyse_symbole.png)
  und als Zeitraffer.
- [Motiv-Tabelle](docs/bilder/analyse_motiv_tabelle.png): alle Motive mit Elo, Sicherheit des Werts,
  Abstand zu „normal“ und Quote der letzten 14 Tage
- [Zielscheibe](docs/bilder/analyse_zielscheibe.png): ein Ring je Puzzle-Stärke. Ein Motiv „sitzt“ in einem
  Ring, sobald genug Versuche da sind und die Quote über der Schwelle liegt.
- [Tempo & Sicherheit](docs/bilder/analyse_tempo_sicherheit.png): ordnet jedes Motiv nach Lösezeit und Quote
  ein – sitzt, solide aber langsam, übereilt oder Baustelle
- [Leistung nach Puzzle-Stärke und Fehlerarten](docs/bilder/analyse_quote_fehlerarten.png): Quote je
  Rating-Band mit Zielband und Bruchkante; dazu, ob die Idee falsch war, der Gegenzug übersehen oder zu
  schnell gezogen wurde
- [Fehlerprofil](docs/bilder/analyse_fehlerprofil.png): Motive, die im eigenen Band unter dem Schnitt
  liegen, und auffällige Muster
- [Fehlerliste](docs/bilder/analyse_fehlerliste.png): offene Fehler zum Wiederholen, dazu ein Archiv

| Radar je Motiv | Zielscheibe |
|---|---|
| [![Radar je Motiv](docs/bilder/analyse_radar.png)](docs/bilder/analyse_radar.png) | [![Zielscheibe](docs/bilder/analyse_zielscheibe.png)](docs/bilder/analyse_zielscheibe.png) |
| **Motiv-Tabelle** | **Tempo & Sicherheit** |
| [![Motiv-Tabelle](docs/bilder/analyse_motiv_tabelle.png)](docs/bilder/analyse_motiv_tabelle.png) | [![Tempo und Sicherheit](docs/bilder/analyse_tempo_sicherheit.png)](docs/bilder/analyse_tempo_sicherheit.png) |

**Status** – Fokus-Motive, Trainingstage, Stand von heute ([Bild](docs/bilder/training.jpg))

**Langzeitauswertung** – Eloentwicklung, Motive gegen normal, Leistung nach Puzzle-Stärke; freiwillig der
Vergleich mit den eigenen Lichess-Puzzle-Versuchen

![Reiter Langzeitauswertung mit der Eloentwicklung](docs/bilder/langzeit.jpg)

### Drumherum

- Mehrere Profile, jedes mit eigenem Fortschritt
- 31.248 Start-Puzzles aus der Lichess-Datenbank, quer durch alle Stärken und Motive
- Import der vollen Lichess-Datenbank und eigener PGN-Sets
- Optional Stockfish für die freie Analyse nach dem Lösen und den Bewertungsbalken

## Features in Planung

Diese Teile gibt es schon in der Entwicklung, sie kommen in späteren Versionen dazu:

- **Minigames:** Endspiel gegen die Engine, Kalkulation, Eröffnung
- **Movetrainer und Kurse:** Eröffnungsrepertoire als Karteikarten, eigene Kurs-PGNs
  ([Vorschau](docs/bilder/movetrainer%20upcoming.png), [Varianten als Bretter](docs/bilder/Movetrainer%20Board%20View.png))
- **Eigene Partien:** Partien von Lichess und chess.com analysieren, Puzzles aus den eigenen Fehlern
  ([Vorschau](docs/bilder/Partien%20Analyse%20upcoming.png))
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
