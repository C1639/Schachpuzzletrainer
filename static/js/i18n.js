/*
 * Puzzletrainer - Sprache (Deutsch / English), v155
 * -------------------------------------------------
 * Klassisches Script, als ERSTES einbinden (vor msg_texts.js und app.js).
 *
 * - window.__lang         "de" | "en" (localStorage "lang", Standard "de")
 * - window.__themeName(t) Motivname zu einem Lichess-Kuerzel in der aktiven Sprache
 * - window.__t(deText)    deutscher Oberflaechentext -> aktive Sprache
 * - Die Oberflaeche wird beim Laden und bei jeder Aenderung (MutationObserver)
 *   uebersetzt: exakte Texte aus UI_EN, sonst Wort-/Satzregeln (RULES_EN).
 *   Im deutschen Modus werden nur Umlaut-Umschriften des Servers korrigiert
 *   ("Spiess" -> "Spieß") und rohe Motiv-Kuerzel ("advancedPawn") ersetzt.
 * - Meldungstexte uebersetzt msg_texts.js selbst (Feld "en").
 *
 * Neue Texte: unten in UI_EN eintragen ("Deutsch": "English").
 */
(() => {
  "use strict";
  let lang = "de";
  try { lang = localStorage.getItem("lang") === "en" ? "en" : "de"; } catch (e) { /* */ }
  window.__lang = lang;
  document.documentElement.lang = lang;

  // ------------------------------------------------ Motive (Lichess-Kuerzel)
  const THEMES = {
    advancedPawn: ["Vorgerückter Bauer", "Advanced pawn"], advantage: ["Vorteil", "Advantage"],
    anastasiaMate: ["Anastasias Matt", "Anastasia's mate"], arabianMate: ["Arabisches Matt", "Arabian mate"],
    attackingF2F7: ["Angriff auf f2/f7", "Attacking f2 or f7"], attraction: ["Hinlenkung", "Attraction"],
    backRankMate: ["Grundreihenmatt", "Back rank mate"], bishopEndgame: ["Läuferendspiel", "Bishop endgame"],
    bodenMate: ["Bodens Matt", "Boden's mate"], capturingDefender: ["Verteidiger schlagen", "Capture the defender"],
    castling: ["Rochade", "Castling"], clearance: ["Räumung", "Clearance"], crushing: ["Vernichtend", "Crushing"],
    defensiveMove: ["Verteidigungszug", "Defensive move"], deflection: ["Ablenkung", "Deflection"],
    discoveredAttack: ["Abzugsangriff", "Discovered attack"], discoveredCheck: ["Abzugsschach", "Discovered check"],
    doubleBishopMate: ["Läuferpaar-Matt", "Double bishop mate"], doubleCheck: ["Doppelschach", "Double check"],
    dovetailMate: ["Schwalbenschwanz-Matt", "Dovetail mate"], endgame: ["Endspiel", "Endgame"],
    enPassant: ["En passant", "En passant"], equality: ["Ausgleich", "Equality"],
    exposedKing: ["Ungeschützter König", "Exposed king"], fork: ["Gabel", "Fork"],
    hangingPiece: ["Hängende Figur", "Hanging piece"], hookMate: ["Hakenmatt", "Hook mate"],
    interference: ["Interferenz", "Interference"], intermezzo: ["Zwischenzug", "Intermezzo"],
    killBoxMate: ["Kill-Box-Matt", "Kill box mate"], kingsideAttack: ["Königsangriff", "Kingside attack"],
    knightEndgame: ["Springerendspiel", "Knight endgame"], long: ["Lang", "Long puzzle"],
    master: ["Meisterpartie", "Master game"], masterVsMaster: ["Meister gegen Meister", "Master vs master"],
    mate: ["Matt", "Checkmate"], mateIn1: ["Matt in 1", "Mate in 1"], mateIn2: ["Matt in 2", "Mate in 2"],
    mateIn3: ["Matt in 3", "Mate in 3"], mateIn4: ["Matt in 4", "Mate in 4"], mateIn5: ["Matt in 5+", "Mate in 5+"],
    middlegame: ["Mittelspiel", "Middlegame"], oneMove: ["Einzüger", "One-move puzzle"], opening: ["Eröffnung", "Opening"],
    pawnEndgame: ["Bauernendspiel", "Pawn endgame"], pin: ["Fesselung", "Pin"], promotion: ["Umwandlung", "Promotion"],
    queenEndgame: ["Damenendspiel", "Queen endgame"], queenRookEndgame: ["Dame+Turm-Endspiel", "Queen and rook endgame"],
    queensideAttack: ["Damenflügelangriff", "Queenside attack"], quietMove: ["Ruhiger Zug", "Quiet move"],
    rookEndgame: ["Turmendspiel", "Rook endgame"], sacrifice: ["Opfer", "Sacrifice"], short: ["Kurz", "Short puzzle"],
    skewer: ["Spieß", "Skewer"], smotheredMate: ["Ersticktes Matt", "Smothered mate"], superGM: ["Super-GM-Partie", "Super GM game"],
    trappedPiece: ["Gefangene Figur", "Trapped piece"], underPromotion: ["Unterverwandlung", "Underpromotion"],
    veryLong: ["Sehr lang", "Very long puzzle"], vukovicMate: ["Vukovic-Matt", "Vukovic mate"],
    xRayAttack: ["Röntgenangriff", "X-ray attack"], zugzwang: ["Zugzwang", "Zugzwang"], healthyMix: ["Gemischt", "Healthy mix"],
    // v167: seltene Mattbilder + Marker aus eigenen Partien
    operaMate: ["Opernmatt", "Opera mate"], pillsburysMate: ["Pillsbury-Matt", "Pillsbury's mate"],
    balestraMate: ["Balestra-Matt", "Balestra mate"], blindSwineMate: ["Blinde-Schweine-Matt", "Blind swine mate"],
    cornerMate: ["Eckmatt", "Corner mate"], epauletteMate: ["Epaulettenmatt", "Epaulette mate"],
    morphysMate: ["Morphy-Matt", "Morphy's mate"], triangleMate: ["Dreiecksmatt", "Triangle mate"],
    swallowstailMate: ["Schwalbenschwanz-Matt", "Swallow's tail mate"], backRank: ["Grundreihe", "Back rank"],
    fromGames: ["Eigene Partie", "From your games"], mine: ["Deine Chance", "Your chance"],
    opponent: ["Chance des Gegners", "Opponent's chance"], found: ["Damals gefunden", "Found in game"],
    missed: ["Damals verpasst", "Missed in game"], defensive: ["Verteidigung", "Defence"],
  };
  const I = lang === "en" ? 1 : 0;
  window.__themeName = (tok) => (THEMES[tok] ? THEMES[tok][I] : tok);

  // Umschriften des Servers -> richtige Schreibweise (nur ganze Woerter)
  const DE_FIX = {
    Eroeffnung: "Eröffnung", Spiess: "Spieß", Raeumung: "Räumung", Haengende: "Hängende",
    Roentgenangriff: "Röntgenangriff", Koenigsangriff: "Königsangriff", Damenfluegelangriff: "Damenflügelangriff",
    Ungeschuetzter: "Ungeschützter", Koenig: "König", Vorgerueckter: "Vorgerückter", Laeuferendspiel: "Läuferendspiel",
    "Laeuferpaar-Matt": "Läuferpaar-Matt", Alleskoenner: "Alleskönner", Pruefung: "Prüfung", Schwaechen: "Schwächen",
    "Schwaechen-Test": "Schwächen-Test", "Schwaechen-Training": "Schwächen-Training", Schwaechste: "Schwächste",
    schwaechstes: "schwächstes", Staerke: "Stärke", "Puzzle-Staerke": "Puzzle-Stärke", ueber: "über",
    Zuverlaessigkeit: "Zuverlässigkeit", Hoechste: "Höchste", Vergroessern: "Vergrößern", Lautstaerke: "Lautstärke",
    Toene: "Töne", Klaenge: "Klänge", Zuege: "Züge", Mindestzuege: "Mindestzüge", geloest: "gelöst", Geloest: "Gelöst",
    auswaehlen: "auswählen", vorauswaehlen: "vorauswählen", oeffnet: "öffnet", Saetze: "Sätze", ergaenzen: "ergänzen",
    Grossmeister: "Großmeister", Gruen: "Grün", frueh: "früh", Laenge: "Länge", Weiss: "Weiß", Pruefen: "Prüfen", groesser: "größer", laengere: "längere", einzuegige: "einzügige",
    schliessen: "schließen", waehlt: "wählt", Faellig: "Fällig", faellig: "fällig",
    schwaechsten: "schwächsten", "Motivstaerke": "Motivstärke", naechste: "nächste", Naechstes: "Nächstes",
  };
  const DE_FIX_RE = new RegExp("(^|[^\\wÄÖÜäöüß-])(" + Object.keys(DE_FIX).sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[-+]/g, "\\$&")).join("|") + ")(?![\\wÄÖÜäöüß])", "g");
  const TOKENS = new Set(Object.keys(THEMES));

  // ------------------------------------------------------------ English UI
  const UI_EN = {
    "Taktik-Training": "Tactics training", "Puzzletrainer": "Puzzle trainer", "Profil": "Profile",
    "+ Neues Profil ...": "+ New profile ...", "Datenbank": "Database", "☆ Als Standard": "☆ Set default",
    "Diese Datenbank beim Start vorauswaehlen": "Preselect this database at start", "Themen": "Themes", "Alle": "All",
    "Rating": "Rating", "Modus": "Mode", "Eigene Puzzles": "Own puzzles", "Aus meinen Partien": "From my games",
    "Optik": "Look", "Aussehen & Ton": "Look & sound", "Emote testen": "Test emote", "Gegner-Emote testen": "Test opponent emote",
    "Phasen": "Phases", "Motive": "Motifs", "Endspiel-Typen": "Endgame types", "Mattbilder": "Mate patterns",
    "Weitere": "More", "Decke": "Cap", "Am Zug": "To move", "Aufgabe": "Task", "Weiss": "White", "Weiß": "White",
    "Schwarz": "Black", "Nächstes Puzzle": "Next puzzle", "Lösung zeigen": "Show solution", "Analysieren": "Analyse",
    "Test": "Test", "Prüfung": "Exam", "Pruefung": "Exam", "Analyse": "Analysis", "Status": "Status",
    "Langzeitauswertung": "Long-term", "Spalte ausblenden": "Hide column", "Analyse-Spalte ausblenden": "Hide analysis column",
    "▸ Analyse einblenden": "▸ Show analysis", "Trainingsstatus": "Training status", "Aktualisieren": "Refresh",
    "Heute": "Today", "Quote": "Accuracy", "Streak": "Streak", "Elo heute": "Elo today", "im Zielband": "in target band", "zu schwer": "too hard", "zu leicht": "too easy", "Besser geworden": "Improved", "Hakt noch": "Still weak", "Als Nächstes": "Next up",
    "Alle Motive": "All motifs", "Ausführung und Fehlerort": "Execution and failure point", "verglichen mit": "compared with",
    "Noch nichts messbar.": "Nothing measurable yet.", "Keine Ausreißer nach unten.": "No outliers below.",
    "unter Erwartung für deine Elo": "below expectation for your Elo", "über Erwartung für deine Elo": "above expectation for your Elo",
    "Elo seit dem Messpunkt": "Elo since the checkpoint", "Schwächen-Test starten": "Start weakness test",
    "Veränderung je Motiv": "Change per motif", "Insgesamt:": "Overall:",
    "vorlaeufig": "provisional", "vorläufig": "provisional", "roh": "raw", "datenarm": "sparse", "Gerade dran:": "Now on:",
    "Einstufung": "Calibration", "Vermessung": "Measuring", "Mittel-Elo": "Mean Elo", "Schwächen": "Weaknesses",
    "Schwaechen": "Weaknesses", "Elo · ab = Bruchschwelle": "Elo · from = breaking point", "Dossier – alle Motive": "Dossier – all motifs",
    "Übersicht": "Overview", "Fakten": "Facts", "Schwach": "Weak", "Neutral": "Neutral", "Stark": "Strong",
    "Nachrichten": "Messages", "Filter": "Filter", "Ausblenden": "Hide", "Einblenden": "Show", "Verlauf": "History",
    "Ereignisse & Hinweise": "Events & hints", "Noch nichts – gelöste Puzzles und Züge erscheinen hier.": "Nothing yet – solved puzzles and moves appear here.",
    "Keine Hinweise. Meilensteine, UTM-Schritte und Warnungen landen hier.": "No hints. Milestones, mode steps and warnings show up here.",
    "Nachrichten ein-/ausklappen": "Collapse/expand messages", "Welche Nachrichten angezeigt werden": "Which messages are shown",
    "Zug-Feedback": "Move feedback", "Puzzle-Ergebnisse": "Puzzle results", "Meilensteine": "Milestones",
    "Erklärungen": "Explanations", "Hinweise": "Hints", "Endspiel": "Endgame", "Kalkulation": "Calculation",
    "Eröffnung": "Opening", "Eroeffnung": "Opening", "Movetrainer": "Move trainer", "← Puzzle": "← Puzzle",
    "Trainer": "Trainer", "Trainermodus verlassen": "Leave trainer", "Zurück zum Puzzle": "Back to puzzle",
    "Weitere Trainer": "More trainers", "Brett drehen": "Flip board", "⇅ Drehen": "⇅ Flip", "Schließen": "Close",
    "Leistung pro Motiv": "Performance per motif", "Motive & Zeit": "Motifs & time", "Entwicklung": "Progress",
    "Leistung nach Puzzle-Staerke": "Performance by puzzle strength", "Tempo & Sicherheit": "Speed & accuracy",
    "Fehlerprofil": "Error profile", "Fehlerliste": "Mistake list", "Motiv-Kombinationen": "Motif combinations",
    "Zuverlaessigkeit nach Motiv": "Accuracy per motif", "Zuverlässigkeit nach Motiv": "Accuracy per motif",
    "Fehlerprofil öffnen": "Open error profile", "Fehlerprofil schließen": "Close error profile",
    "Das Fehlerprofil oeffnet sich in einer breiten, scrollbaren Analyseansicht.": "The error profile opens in a wide, scrollable view.",
    "Woche": "Week", "Monat": "Month", "Gesamt": "All time", "gesamt": "all time", "Letzte 100": "Last 100",
    "Rang": "Rank", "Performance": "Performance", "Alleskoenner": "All-rounder", "Schnitt ueber alle Motive": "Average over all motifs",
    "Dein aktueller Rang": "Your current rank", "Fortschritt über Zeit": "Progress over time", "Trainingsbericht": "Training report",
    "Bericht öffnen": "Open report", "Bericht exportieren": "Export report", "Vergleich": "Comparison", "Kein Vergleich": "No comparison",
    "Zeitraum": "Period", "Zeitraum des Berichts": "Report period", "Motiv": "Motif", "Motiv-Elo": "Motif Elo", "Richtig": "Correct",
    "Details": "Details", "Vergroessern": "Enlarge", "Alle Fehler": "All mistakes", "Fehlerliste – vollständig": "Mistake list – complete",
    "offen · aktuell": "open · current", "Schwaechste Motive": "Weakest motifs", "Hoechste Stufe": "Highest tier",
    "Bei welcher Puzzle-Staerke sinkt deine Trefferquote?": "At which puzzle strength does your accuracy drop?",
    "Waagerecht = dein Tempo (relativ zu deiner eigenen Norm bei gleicher Schwierigkeit), senkrecht = Trefferquote. Oben links = sicher & schnell, unten rechts = Trainingsbedarf.":
      "Horizontal = your speed (relative to your own norm at the same difficulty), vertical = accuracy. Top left = safe & fast, bottom right = needs training.",
    "Bruchstelle (ab diesem Puzzle-Rating wird es wackelig)": "Breaking point (from this puzzle rating it gets shaky)",
    "Test auswaehlen": "Choose test", "Allround-Test": "All-round test", "Schwaechen-Test": "Weakness test",
    "Testergebnis": "Test result", "Test wiederholen": "Repeat test", "Starten": "Start", "Beenden": "End", "abbrechen": "cancel",
    "Feste Schwierigkeit, Motive quer gemischt. Zeigt, ob du auf diesem Niveau insgesamt bestehst.":
      "Fixed difficulty, motifs mixed. Shows whether you hold up at this level overall.",
    "Zieht gezielt aus deinen schwaechsten Motiven, jeweils um deine aktuelle Motiv-Elo herum. Zeigt, ob sich dort etwas bewegt hat.":
      "Draws from your weakest motifs, each around your current motif Elo. Shows whether anything has moved there.",
    "20 Aufgaben. Der Ratingregler spielt hier keine Rolle - der Test misst, er richtet sich nicht nach deiner Einstellung.":
      "20 tasks. The rating slider doesn't matter here – the test measures, it doesn't follow your setting.",
    "Partien analysieren": "Analyse games", "Anleitung": "Guide", "Kurzanleitung noch einmal zeigen": "Show the short guide again",
    "Lichess-Name": "Lichess name", "Sammlungsname": "Collection name", "Zeitformate": "Time controls", "Nur gewertete Partien": "Rated games only",
    "Partien:": "Games:", "Generierung starten": "Start generating", "Nur Vergleichsstellungen holen": "Fetch comparison positions only",
    "Stockfish-Pfad": "Stockfish path", "Tiefe schnell (Bullet/Blitz):": "Depth fast (bullet/blitz):",
    "Tiefe langsam (Rapid/Classical):": "Depth slow (rapid/classical):", "Mindestzuege:": "Minimum moves:",
    "Auch Taktiken, die ich gefunden habe": "Also tactics I found", "Alle Taktiken der Partie": "All tactics of the game",
    "Game-Review (nur meine Sicht)": "Game review (my side only)", "Herkunft": "Source", "Art": "Type", "Bestand für": "Stock for",
    "Darstellung & Ton": "Look & sound", "Figuren": "Pieces", "3D-Figuren": "3D pieces", "Feldfarben": "Square colours",
    "Rahmen & Stimmung": "Frame & mood", "3D-Ansicht": "3D view", "3D-Ansicht umschalten": "Toggle 3D view",
    "Figuren im Ruhezustand leicht lebendig": "Pieces slightly alive when idle", "Ton": "Sound", "Toene abspielen": "Play sounds",
    "Lautstaerke:": "Volume:", "Wird im Browser gemerkt.": "Saved in the browser.", "Animations-Labor öffnen (Dev)": "Open animation lab (dev)",
    "Meldungs-Labor öffnen (Dev)": "Open message lab (dev)", "Spielt jede Animation auf Knopfdruck ab, auch in Zeitlupe. Kurzbefehl: Strg+Alt+A.":
      "Plays every animation on demand, also in slow motion. Shortcut: Ctrl+Alt+A.",
    "Alle Texte im Nachrichtenfenster ansehen, ändern und ausprobieren. Kurzbefehl: Strg+Alt+M.":
      "View, edit and try all texts of the message window. Shortcut: Ctrl+Alt+M.",
    "Alle paar Sekunden eine kleine Geste: Figuren drehen kurz den Kopf, Bauern hopsen einmal – bevorzugt die Seite am Zug. Zug-, Schlag- und Matt-Animationen laufen immer.":
      "Every few seconds a small gesture: pieces turn their head, pawns hop once – preferably the side to move. Move, capture and mate animations always run.",
    "Puzzle-Analyse": "Puzzle analysis", "Engine": "Engine", "Lichess ↗": "Lichess ↗",
    "Diese Stellung im Lichess-Analysebrett öffnen": "Open this position on the Lichess analysis board",
    "Freie Züge zählen nicht zur Wertung. Pfeiltasten blättern, Klick auf einen Zug springt dorthin.":
      "Free moves don't count. Arrow keys step through, clicking a move jumps there.",
    "Erst nach dem Lösen – sonst wäre es ein Blick in die Lösung": "Only after solving – otherwise it would be a peek at the solution",
    "Zug vor (Pfeil rechts)": "Next move (right arrow)", "Zug zurück (Pfeil links)": "Previous move (left arrow)",
    "Wiederholen": "Review", "Woodpecker": "Woodpecker", "Automatik": "Automatic", "Challenger": "Hard", "UTM": "Ultimate",
    "Feste Sets in Zyklen immer schneller lösen": "Solve fixed sets in cycles, faster each time",
    "Fällige Wiederholungen aus dem Planer (alte Fehler)": "Due reviews from the planner (old mistakes)",
    "Wird geladen …": "Loading …", "nichts": "nothing", "Profil:": "Profile:", "Ansicht": "View",
    "Ab welchem Zug steht man schlechter": "From which move is a side worse", "Abtausch rechnen und besten Zug finden": "Calculate the exchange and find the best move",
    "Eroeffnungsrepertoire als Karteikarten": "Opening repertoire as flashcards", "Forciert mattsetzen, Engine verteidigt optimal": "Force mate, engine defends optimally",
    "Weitere Aufgabenarten": "More task types", "Eisen": "Iron", "Bronze": "Bronze", "Silber": "Silver", "Gold": "Gold", "Platin": "Platinum",
    "Diamant": "Diamond", "Meister": "Master", "Grossmeister": "Grandmaster", "Großmeister": "Grandmaster", "Champion": "Champion",
    "Diaman": "Diamon", "Meiste": "Master", "Grossm": "Grandm", "Champi": "Champi", "Silber ab 1000": "Silver from 1000",
    "Eisen ab 0": "Iron from 0", "Bronze ab 800": "Bronze from 800", "Gold ab 1200": "Gold from 1200", "Platin ab 1400": "Platinum from 1400",
    "Diamant ab 1600": "Diamond from 1600", "Meister ab 1800": "Master from 1800", "Grossmeister ab 2000": "Grandmaster from 2000",
    "Champion ab 2200": "Champion from 2200", "Holz": "Wood", "Holz (klassisch)": "Wood (classic)", "Marmor": "Marble", "Chrom": "Chrome",
    "Wald": "Forest", "Eis": "Ice", "Stahl": "Steel", "Schlicht": "Plain", "Blau": "Blue", "Grau": "Grey", "Gruen": "Green", "Grün": "Green",
    "Braun (Standard)": "Brown (default)", "Klassik (lackiert)": "Classic (lacquered)", "CleanStaunton (Holz)": "CleanStaunton (wood)",
    "Höhe ziehen": "Drag height", "Neben dem Brett ziehen": "Drag beside the board", "Mausrad": "Mouse wheel", "Rechtsklick": "Right-click",
    "aufs Brett: Pfeile ·": "on the board: arrows ·", ": drehen ·": ": rotate ·", ": Zoom": ": zoom", "Ziehen: Analyse schmaler, Brett groesser": "Drag: narrower analysis, bigger board",
    "Neu anlegen": "Create new", "Modus-Erklärung": "Mode guide", "Manuell": "Manual", "Fordernd": "Demanding", "Ultimate": "Ultimate",
    "Hellmode": "Hell mode", "Trainingsart": "Training type", "Welcher Modus passt?": "Which mode fits?",
    // Fehlerprofil (neu)
    "Erkenntnisse": "Insights", "Was dein Spiel ausmacht": "What shapes your play", "Rohdaten & Kreuztabelle": "Raw data & cross table",
    "Beispiele zeigen": "Show examples", "Einzelne Aufgaben": "Single tasks", "auch gelöste Aufgaben zeigen": "also show solved tasks",
    "Zuverlässigkeit": "Reliability", "alle Motive": "all motifs", "weniger": "fewer",
    "frei": "free", "gezielt": "targeted", "schwer": "hard", "gezielt · gründlich": "targeted · thorough",
    "sehr schwer": "very hard", "festigen": "consolidate", "festigen · Tempo": "consolidate · speed", "Wählen": "Choose",
    "Ultimate-Bericht": "Ultimate report", "UTM-Bericht": "Ultimate report",
    "Punkt = deine Quote, Band = wo sie wahrscheinlich wirklich liegt. Breites Band = noch wenige Versuche, schwächste oben.":
      "Dot = your accuracy, band = where it most likely really is. Wide band = few attempts yet, weakest on top.",
    "Gesamt zeigen": "Show all time",
    "D · Beispiele": "Examples", "Datum": "Date", "Laenge": "Length",
    "Länge": "Length", "Zeit": "Time", "Fehlerort": "Mistake at", "Phase": "Phase", "Seite": "Side", "Gespielt": "Played",
    "Beispiele": "Examples", "Gefiltert:": "Filtered:",
    // v160: Analyse & Langzeit kompakt
    "Sitzt": "Solid", "Solide, aber langsam": "Accurate but slow", "Übereilt": "Rushed", "Baustelle": "Needs work",
    "Leistung nach Puzzle-Stärke": "Performance by puzzle strength", "Schwächste Motive": "Weakest motifs",
    "Keine auffälligen Muster.": "No notable patterns.", "Fehlerprofil konnte nicht geladen werden.": "Could not load the error profile.",
    "Wird berechnet ...": "Calculating ...", "Streudiagramm öffnen": "Open scatter plot", "Weniger": "Fewer",
    "Merkmale & Fehlerort": "Features & mistake location", "Nach Abweichung": "By deviation",
    "Woraus der Bericht rechnet": "What the report is based on", "Schwächen-Test": "Weakness test",
    // v163
    "Weiß am Zug": "White to move",
    "Schwarz am Zug": "Black to move",
    "Erst denken": "Think first",
    "Motive verborgen": "Motifs hidden",
    "Motive verbergen": "Hide motifs",
    "Brett die ersten Sekunden gesperrt": "Board locked for the first seconds",
    "Zusatz für jede Sitzung": "Extras for every session",
    "Zusatz pro Training": "Extras per training", "Motiv Blockweise üben": "Practice a motif in blocks",
    "Das Brett bleibt für X Sekunden gesperrt. Automatisch Aktiv bei wiederholtem zu schnell gezogen.": "The board stays locked for X seconds. Switches on by itself if you keep moving too fast.",
    "Motiv-Chips bleiben verborgen auch nicht beim Hovern.": "Motif chips stay hidden, even on hover.",
    "X Puzzle am Stück aus einer Schwäche (momentane Motiv-Elo) - „Alle Schwächen“ wechselt nach X zur nächsten.": "X puzzles in a row from one weakness (current motif Elo) - “All weaknesses” moves on to the next after X.",
    "Das Brett bleibt die ersten Sekunden gesperrt – erst die Stellung lesen, dann ziehen. Nicht bei Woodpecker.": "The board stays locked for the first seconds – read the position first, then move. Not in Woodpecker.",
    "Gemischtes Training: keine Motiv-Chips, auch nicht beim Darüberfahren – erst nach dem Lösen.": "Interleaved training: no motif chips, not even on hover – only after solving.",
    "Blockweise üben = Manuell + oben unter „Themen“ ein einzelnes Motiv wählen.": "Block practice = Manual + pick a single motif under “Themes” above.",
    "aus": "off",
    "Minigames": "Minigames",
    "Hängt was?": "Anything hanging?",
    "Gabelfelder": "Fork squares",
    "Gefesselt?": "Pinned?",
    "Schach · Schlag · Drohung": "Checks · Captures · Threats",
    "Motiv-Quiz": "Motif quiz",
    "Mattbild-Leiter": "Mate-pattern ladder",
    "Storm": "Storm",
    "Alle ungedeckten oder zu schwach gedeckten Figuren finden": "Find all undefended or underdefended pieces",
    "Felder finden, auf denen eine Gabel möglich ist": "Find the squares where a fork is possible",
    "Alle gefesselten Figuren erkennen": "Spot all pinned pieces",
    "Alle forcierenden Züge der Seite am Zug": "All forcing moves of the side to move",
    "Welches Motiv steckt in der Stellung?": "Which motif is in the position?",
    "Ein Mattbild in 5 Stufen bis zur Sicherheit": "One mate pattern in 5 steps until it sticks",
    "3 Minuten, leichte Puzzles, Fehler kosten 10 s": "3 minutes, easy puzzles, mistakes cost 10 s",
    "Markiere alle hängenden Figuren.": "Mark all hanging pieces.",
    "Markiere alle Felder, auf denen eine Gabel möglich ist.": "Mark every square where a fork is possible.",
    "Markiere alle gefesselten Figuren.": "Mark all pinned pieces.",
    "Klicke alle Schachgebote, Schlagzüge und Drohungen an (Figur, dann Zielfeld).": "Click all checks, captures and threats (piece, then target square).",
    "Prüfen": "Check",
    "Auswahl löschen": "Clear selection",
    "Nächste Frage": "Next question",
    "Los": "Go",
    "Neue Runde": "New round",
    "Auswertung": "Results",
    "Stellung": "Position",
    "Gesucht": "Wanted",
    "Gewählt": "Selected",
    "Punkte": "Points",
    "Fragen": "Questions",
    "Serie": "Streak",
    "Gelöst": "Solved",
    "Bestwert": "Best",
    "Perfekt!": "Perfect!",
    "Richtig.": "Correct.",
    "Leider nein.": "Not quite.",
    "Nicht der Zug.": "Not the move.",
    "Wähle oben ein Spiel. Der Ratingbereich oben links gilt auch hier.": "Pick a game above. The rating range at the top left applies here too.",
    "Spiel wählen": "Choose a game",
    "Mattbild wählen": "Choose a mate pattern",
    "Stellung wird geladen …": "Loading position …", "bereit?": "ready?", "Zeit um": "time's up", "Runde fertig": "Round done",
    "Welches Motiv löst die Stellung? Erst überlegen, dann wählen.": "Which motif solves the position? Think first, then choose.",
    "So viele Puzzles wie möglich in 3 Minuten. Ein Fehler kostet 10 Sekunden.": "As many puzzles as possible in 3 minutes. A mistake costs 10 seconds.",
    "Hier gab es nichts – richtig erkannt.": "Nothing here – correctly recognised.",
    // v161
    "Daran ist es gescheitert": "Where it went wrong", "Verpasste Aufgaben": "Missed tasks",
    "Prüfungen zählen nicht in deine Elo – nur bestanden oder nicht.": "Exams don't affect your Elo – only pass or fail.",
    "Die nächste Stufe ist jetzt frei.": "The next level is now unlocked.", "verfügbar": "available",
    "Automatisch (letzter Messpunkt)": "Automatic (last checkpoint)",
    // v164
    "Rechnen & Erkennen": "Calculate & spot", "eigene Statistik": "own statistics", "· eigene Statistik": "· own statistics",
    "Variante ansagen": "Call the line", "Was droht?": "What's the threat?", "Abtauschkette": "Exchange sequence",
    "Kandidaten zuerst": "Candidates first", "Ist hier was?": "Anything here?",
    "Die ganze Lösung im Kopf, Brett bleibt stehen": "The whole solution in your head, the board stays put",
    "Den Drohzug des Gegners finden": "Find the opponent's threat",
    "Was bringt der Abtausch auf dem Feld?": "What does the exchange on that square yield?",
    "2–3 Kandidaten nennen, dann ziehen": "Name 2–3 candidates, then move",
    "Taktik oder nichts Forciertes?": "Tactic or nothing forcing?",
    "Aufgaben": "Tasks", "Tiefe": "Depth", "Nächste Aufgabe": "Next task",
    "Ziehe die ganze Lösung – eigene Züge und die Antworten des Gegners – im Kopf. Das Brett bleibt stehen.": "Play the whole solution – your moves and the opponent's replies – in your head. The board stays put.",
    "Figur anklicken, dann Zielfeld – Zug für Zug, auch die Gegenzüge.": "Click piece, then target – move by move, including the replies.",
    "Zug zurück": "Undo move", "Richtig gerechnet.": "Calculated correctly.", "Zu kurz – die Variante geht weiter.": "Too short – the line goes on.",
    "falsche Gegenantwort.": "wrong defence.", "anders als die Lösung.": "differs from the solution.",
    "Du bist am Zug. Ziehe den Zug, den der Gegner droht.": "It's your move. Play the move the opponent is threatening.",
    "Richtig erkannt.": "Correctly spotted.", "Nicht die Drohung.": "Not the threat.", "Drohung:": "Threat:",
    "Auf dem markierten Feld wird abwechselnd geschlagen, jede Seite darf aufhören. Was gewinnt die Seite am Zug (in Bauerneinheiten)?": "Captures alternate on the marked square; either side may stop. What does the side to move win (in pawns)?",
    "Angreifer": "Attackers", "Verteidiger": "Defenders", "Ergebnis:": "Result:", "Abspielen": "Replay", "Feld": "Square",
    "Markiere bis zu": "Mark up to", "Kandidatenzüge (Figur, dann Ziel) und wähle unten, welchen du spielst.": "candidate moves (piece, then target) and pick below which one you play.",
    "Spielen & prüfen": "Play & check", "Engine prüft …": "Engine checking …", "Guter Zug.": "Good move.",
    "Nicht unter den besten Zügen.": "Not among the best moves.", "Engine:": "Engine:",
    "Noch keine Vergleichsstellungen ohne Taktik vorhanden.": "No quiet comparison positions yet.",
    "Vorrat füllen (20 Stellungen, dauert)": "Fill pool (20 positions, takes a while)", "Wird gefüllt …": "Filling …",
    "Gibt es hier eine forcierende Taktik?": "Is there a forcing tactic here?", "Taktik!": "Tactic!", "Nichts Forciertes": "Nothing forcing",
    "Dann zieh den Zug.": "Then play the move.", "Richtig – Taktik gefunden.": "Correct – tactic found.",
    "Taktik erkannt, aber nicht der beste Zug.": "Tactic spotted, but not the best move.", "Übersehen – hier ging etwas.": "Missed – there was something.",
    "Fehlalarm – hier war nichts Forciertes.": "False alarm – nothing forcing here.", "Richtig – hier war nichts.": "Correct – nothing here.",
    "Bester Zug:": "Best move:", "Nächste Stufe frei: Tiefe": "Next level unlocked: depth", "Zurück auf Tiefe": "Back to depth",
    "Partie gegen Puzzle": "Games vs. puzzles", "eigene Partien": "own games", "Transfer": "Transfer", "26 Wochen": "26 weeks",
    "in Partien": "in games", "gef./verp.": "found/missed", "Puzzle-Elo": "Puzzle Elo",
    "Noch keine Motive aus eigenen Partien – erst Puzzles aus Partien erzeugen.": "No motifs from your own games yet – generate puzzles from games first.",
    "Benutzername": "Username", "Übernehmen": "Apply", "Neu holen": "Refresh",
    "Training (Versuche/Woche)": "Training (attempts/week)", "Noch keine Wochenwerte.": "No weekly values yet.", "keine Partie-Ratings": "no game ratings",
    "Engine & Endspiel-Datenbank": "Engine & endgame tablebase", "bereit": "ready", "nicht gefunden": "not found",
    "lokal": "local", "online (Lichess)": "online (Lichess)",
    // v165
    "Blockweise üben": "Block practice", "alle Schwächen": "all weaknesses", "Puzzles je Block": "Puzzles per block",
    "Gilt nur im Modus Manuell": "Only in Manual mode",
    "Nur im Modus Manuell: N Puzzles am Stück aus einer Schwäche, um deine Motiv-Elo herum. „Alle Schwächen“ wechselt danach zur nächsten.": "Manual mode only: N puzzles in a row from one weakness, around your motif Elo. “All weaknesses” then moves on to the next.",
    // v166
    "Abbrechen": "Cancel",
    "Bricht ab ...": "Cancelling ...",
    "Schon analysierte Partien überspringen": "Skip games already analysed",
    "Bricht ab – speichert das bisher Gefundene ...": "Cancelling – saving what was found so far ...",
    "Abgebrochen – Gefundenes ist gespeichert": "Cancelled – findings are saved",
    "Fehler": "Error",
    "Server antwortet gerade nicht – versuche weiter ...": "Server not responding right now – retrying ...",
    "Wo verliere ich Punkte?": "Where do I lose points?",
    "Warum? Deine Fehlertypen": "Why? Your error types",
    "meist": "mostly",
    "sonst": "otherwise",
    "Üben": "Practise",
    "Zuletzt falsch": "Recently wrong",
    "Weitere Stellen": "More spots",
    "Fehlertyp unbekannt": "error type unknown",
    "Noch keine Versuche im Zeitraum.": "No attempts in this period yet.",
    "Kein klarer Einbruch – entweder zu wenig Daten je Motiv oder alles im Rahmen.": "No clear drop – either too little data per motif or everything within range.",
    "Rohdaten: Kreuztabelle und alle Fehler": "Raw data: cross table and all mistakes",
    "zu schnell gezogen": "moved too fast",
    "falsche Idee": "wrong idea",
    "Gegenzug übersehen": "missed the reply",
    "Lösung angesehen": "looked at the solution",
    "unbekannt": "unknown",
    "Stellung zeigen": "Show position",
    "Coach-Text nach Fehlern": "Coach text after mistakes",
    "Erklärung nach einem Fehlversuch zeigen": "Show an explanation after a failed attempt",
    "Nur Regeln (ohne KI)": "Rules only (no AI)",
    "Ollama lokal": "Ollama (local)",
    "Anthropic-API": "Anthropic API",
    "Modell (leer = Standard)": "Model (empty = default)",
    "API-Schlüssel": "API key",
    "Schlüssel gespeichert": "Key saved",
    "Speichern": "Save",
    "Gespeichert": "Saved",
    "Die KI formuliert nur die Fakten aus der Stellung um. Ohne Zugang bleibt der Regeltext.": "The AI only rephrases the facts from the position. Without access the rule text stays.",
    "10 Puzzles am Stück aus diesem Motiv, um deine Motiv-Elo herum": "10 puzzles in a row from this motif, around your motif Elo",
    "Brett die ersten 5 Sekunden sperren": "Lock the board for the first 5 seconds",
    "Ganze Varianten im Kopf rechnen": "Calculate whole lines in your head",
    "Partien": "Games",
    "Puzzles bearbeiten": "Edit puzzles",
    "Partie wählen": "Choose a game",
    "Gegner": "Opponent",
    "Momente": "Moments",
    "Chance verpasst": "Missed chance",
    "Patzer": "Blunder",
    "Taktik gefunden": "Tactic found",
    "Partie-Durchgang": "Game review",
    "Nächster Moment": "Next moment",
    "Zur Liste": "Back to list",
    "gespielt": "played",
    "Gewinnchance": "Win chance",
    "Neu versuchen": "Try again",
    "Besser war …": "Better was …",
    "Als Puzzle": "As puzzle",
    "Als Puzzle spielen (zählt als Wiederholung)": "Play as puzzle (counts as a repeat)",
    "Was ist hier der beste Zug?": "What is the best move here?",
    "Hier hast du die Taktik gefunden": "You found the tactic here",
    "Dein Zug": "Your move",
    "Gefunden.": "Found.",
    "Richtig – auf Anhieb.": "Correct – first try.",
    "Nicht der beste Zug – noch einmal.": "Not the best move – try again.",
    "Besser": "Better",
    "Noch keine analysierten Partien. Im Dialog „Aus meinen Partien“ generieren – jede analysierte Partie landet hier mit ihren Schlüsselmomenten.": "No analysed games yet. Generate in the “From my games” dialog – every analysed game lands here with its key moments.",
    "Puzzles aus Partien bearbeiten": "Edit puzzles from games",
    "neuer Name": "new name",
    "Umbenennen": "Rename",
    "alle": "all",
    "Ziel-Sammlung": "Target collection",
    "Verschieben": "Move",
    "Kopieren": "Copy",
    "Marker": "Markers",
    "Bilanz": "Record",
    "Keine Puzzles mit diesem Filter.": "No puzzles with this filter.",
    "Noch keine eigenen Sammlungen.": "No own collections yet.",
    "Puzzles wählen und Ziel angeben.": "Select puzzles and enter a target.",
    "Umbenannt": "Renamed",
    "Kopiert": "Copied",
    "Verschoben": "Moved",
    "verpasst": "missed",
    "gefunden": "found",
    "meine Chance": "my chance",
    "Gegner-Chance": "opponent's chance",
    "verhindern": "prevent",
    "mehrzügig": "multi-move",
    "ein Zug": "one move",
    "Eigene Partien mit ihren Schlüsselmomenten durchgehen, Partie-Puzzles bearbeiten": "Go through your games and their key moments, edit game puzzles",
    "Heute empfohlen": "Recommended today",
    "Erkennen": "Spot",
    "Rechnen": "Calculate",
    "Muster & Tempo": "Patterns & speed",
    "Was steht auf dem Brett?": "What is on the board?",
    "Varianten und Abtausch im Kopf": "Lines and exchanges in your head",
    "Motive, Mattbilder, Geschwindigkeit": "Motifs, mating patterns, speed",
    "Zählt nicht in die Puzzle-Elo · Enter = Prüfen/Weiter · Rücktaste = zurück · Esc = Auswahl": "Does not count towards puzzle Elo · Enter = check/next · Backspace = undo · Esc = back to selection",
    "Deine Fehler zuletzt: meist zu schnell gezogen – erst alles Hängende sehen.": "Your recent mistakes: mostly moving too fast – first see everything hanging.",
    "Deine Fehler zuletzt: meist die Antwort des Gegners übersehen.": "Your recent mistakes: mostly missing the opponent's reply.",
    "Deine Fehler zuletzt: meist die falsche Idee – Motive schneller erkennen.": "Your recent mistakes: mostly the wrong idea – recognise motifs faster.",
    "Du schaust oft die Lösung an – Mattbilder Stufe für Stufe festigen.": "You often look at the solution – consolidate mating patterns step by step.",
    "Wähle oben ein Spiel.": "Choose a game above.",
    "Erklärung ein/aus": "Explanation on/off",
    // v172
    "Richtiger Zug, Widerlegung deines Zugs und Pfeile": "Correct move, refutation of your move and arrows",
    "Alle Partien": "All games",
    "Alle Spiele": "All games",
    "Sammlungen": "Collections",
    "Links deine Sammlungen, rechts die Puzzles der gewählten Sammlung.": "Your collections on the left, the puzzles of the selected one on the right.",
    "Puzzle auf einen Ordner ziehen = verschieben": "Drag a puzzle onto a folder = move",
    "mit gedrückter Strg-Taste = kopieren": "hold Ctrl = copy",
    "Mit den Kästchen mehrere auf einmal ziehen. Klick auf ein Puzzle zeigt es auf dem Brett.": "Tick several to drag them together. Clicking a puzzle shows it on the board.",
    "Neuer Ordner – Name, dann hierher ziehen": "New folder – type a name, then drag here",
    "Nach Marker filtern": "Filter by marker",
    "alle wählen": "select all",
    "Ausgewählte": "Selected",
    "in neuen Ordner verschieben": "move to new folder",
    "in neuen Ordner kopieren": "copy to new folder",
    "am Zug": "to move",
    "Lösung": "Solution",
    "Taktik": "Tactics",
    "Erst einen Namen für den neuen Ordner eingeben.": "Enter a name for the new folder first.",
    "Puzzles ankreuzen und links einen Namen für den neuen Ordner eingeben – oder einfach auf einen Ordner ziehen.": "Tick puzzles and enter a new folder name on the left – or just drag them onto a folder.",
    "In den Einstellungen ändern": "Change in settings",
    "6 Monate": "6 months",
    "Training (Versuche/Monat)": "Training (attempts/month)",
    "Noch keine Monatswerte.": "No monthly values yet.",
    "Antworten": "Answer",
    "Eiskugeln für richtige Antworten": "Ice-cream scoops for correct answers",
    "Mit Vorlage starten": "Start from a template",
    "… oder leer anlegen und selbst aufnehmen": "… or start empty and record it yourself",
    "Hauptvariante aufnehmen": "Record main line",
    "Noch keine Gegnerantworten": "No opponent replies yet",
    "Die Hauptvariante bitte auf dem Brett aufnehmen.": "Please record the main line on the board.",
    "Lade Puzzle …": "Loading puzzle …",
    "Übersehen": "Missed",
    "Einzügig": "One-move",
    "Mehrzügig": "Multi-move",
    "Motiv-Kombinationen.": "Motif combinations.",
  };

  // Regeln fuer zusammengesetzte Texte (nur Englisch), nach den Motivnamen angewendet
  const RULES_EN = [
    // v172: Monatsachse im Transfer
    [/\b(Mär|Mai|Okt|Dez) (\d{4})\b/g, (m, a, y) => ({ "Mär": "Mar", "Mai": "May", "Okt": "Oct", "Dez": "Dec" }[a] + " " + y)],
    [/^Alles in Ordnung: Endspiel-Stellungen mit bis zu 7 Steinen werden online bei Lichess nachgeschlagen\./, "All good: endgame positions with up to 7 pieces are looked up online at Lichess."],
    // v160
    [/(\d+) Aufgaben, Puzzles auf Stufe ± (\d+) Elo\. Ab dem (\d+)\. Fehler durchgefallen\. „Lösung zeigen“ ist erlaubt, zählt aber als Fehler\. Prüfungen fließen nicht in deine Elo ein\./g,
     "$1 tasks, puzzles at level ± $2 Elo. Mistake no. $3 means fail. “Show solution” is allowed but counts as a mistake. Exams don't affect your Elo."],
    [/\bErst denken (\d+) s\b/g, "Think first $1 s"], [/(\d+) von (\d+) gefunden\./g, "$1 of $2 found."],
    [/Übersehen:/g, "Missed:"], [/\bFalsch:/g, "Wrong:"], [/\bStufe (\d+) von 5\b/g, "Step $1 of 5"], [/\bStufe (\d+) geschafft\./g, "Step $1 done."],
    [/Lösung:/g, "Solution:"],
    // v164
    [/\bAb Halbzug (\d+):/g, "From ply $1:"], [/(\d+) Halbzüge\b/g, "$1 plies"], [/^Feld ([a-h][1-8])$/g, "Square $1"],
    [/(\d+) eigene Chancen/g, "$1 own chances"], [/(\d+) gefunden\b/g, "$1 found"], [/(\d+) verpasst\b/g, "$1 missed"], [/(\d+) beim Gegner/g, "$1 for the opponent"],
    [/^Stockfish: /g, "Stockfish: "], [/ · bis (\d+) Steine/g, " · up to $1 pieces"], [/ · (\d+) Dateien/g, " · $1 files"],
    [/^Lokal einrichten:/g, "Set up locally:"],
    // v166
    // v168: Reste im Trainingsstatus (vor der allgemeinen "noch N"-Regel)
    [/\bnoch (\d+) Aufgaben bis stabil\b/g, "$1 more tasks until stable"], [/^Gerade dran: /g, "Now on: "],
    [/^(\d+) vorlaeufig$/g, "$1 provisional"], [/^(\d+) vorläufig$/g, "$1 provisional"], [/^(\d+) roh$/g, "$1 raw"],
    [/^(\d+) datenarm$/g, "$1 sparse"],
    // v169: neuer Trainingsbericht
    [/^In den letzten (\d+) Tagen:/g, "In the last $1 days:"], [/^In den letzten 100 Aufgaben:/g, "In the last 100 tasks:"],
    [/^(\d+) Aufgaben$/g, "$1 tasks"], [/^ gelöst, Motiv-Elo $/g, " solved, motif Elo "], [/^ gelöst\.$/g, " solved."],
    [/^, meist nach (\d+) s\.$/g, ", usually after $1 s."], [/: keine messbare Veränderung$/g, ": no measurable change"],
    [/^Seit /g, "Since "], [/ üben \((\d+)\)$/g, " practice ($1)"], [/^Alle (\d+) Schwächen im Block$/g, "All $1 weaknesses as a block"],
    [/^Prüfung (\d+) wiederholen$/g, "Retake exam $1"], [/^Letzte Messungen: /g, "Latest checks: "],
    [/(\d+) · Quote gegen Erwartung/g, "$1 · accuracy vs. expectation"], [/^schwach bei /g, "weak at "],
    [/(\d+) seit dem Messpunkt/g, "$1 since the checkpoint"], [/\bnicht bestanden\b/g, "failed"], [/\bbestanden\b/g, "passed"],
    [/^Coach:/g, "Coach:"], [/(\d+) Partie\(n\) analysiert/g, "$1 game(s) analysed"],
    [/(\d+) schon analysiert und uebersprungen/g, "$1 already analysed and skipped"],
    [/\bPartie (\d+) von (\d+)\b/g, "Game $1 of $2"], [/\bnoch ca\. (\d+) min\b/g, "about $1 min left"],
    [/^Speichert und erkennt Motive \.\.\.$/g, "Saving and detecting motifs ..."], [/^Startet \.\.\.$/g, "Starting ..."],
    [/^Abgebrochen$/g, "Stopped"], [/^Fertig$/g, "Done"],
    [/ · Lösung angesehen/g, " · solution viewed"], [/\bLösung angesehen\b/g, "solution viewed"],
    [/\bZielband 60–80 %:/g, "Target band 60–80 %:"], [/\bBruchkante ab\b/g, "breaking point at"],
    [/\+(\d+) weitere im Fehlerprofil/g, "+$1 more in the error profile"],
    [/\bMuster ab 150 Versuchen \((\d+)\/150\)\./g, "Patterns need 150 attempts ($1/150)."],
    [/\bZu wenige Versuche im Zeitraum \(ab (\d+) je Motiv\)\./g, "Too few attempts in this period (min. $1 per motif)."],
    [/^(\s*)Alle (\d+)(\s*)$/g, "$1All $2$3"], [/\bPrüfung (\d+)\b/g, "Exam $1"], [/\bTempo\b/g, "speed"],
    [/(\d+) Elo bis (\S+)$/g, "$1 Elo to $2"],
    [/\bEinstufung\b/g, "Calibration"], [/\bVermessung\b/g, "Measuring"], [/\bMittel-Elo\b/g, "mean Elo"],
    [/\b(\d+) Schwach\b/g, "$1 weak"], [/\b(\d+) Stark\b/g, "$1 strong"], [/\b(\d+) Neutral\b/g, "$1 neutral"],
    [/\bfrueh\b/g, "early"], [/\bmittel\b/g, "middle"], [/\btief\b/g, "deep"], [/\bsehr lang\b/g, "very long"],
    [/\blang\b/g, "long"], [/\bkurz\b/g, "short"], [/\bsehr schnell\b/g, "very fast"], [/\blangsam\b/g, "slow"],
    [/\balle (\d+) Motive\b/g, "all $1 motifs"],
    [/\bheute (\d+)\/(\d+) \. ([+\-−]?\d+) Elo\b/g, "today $1/$2 · $3 Elo"], [/\bheute noch nichts geloest\b/g, "nothing solved today"],
    [/\bheute noch nichts gelöst\b/g, "nothing solved today"], [/\bNoch (\d+) Elo bis (\S+) \. danach folgen (\d+) weitere Stufen/g, "$1 Elo to $2 · then $3 more tiers"],
    [/\bNoch (\d+) Elo bis ([^.]+)\./g, "$1 Elo to $2."], [/\bnoch (\d+)\b/g, "$1 to go"], [/\bRang = dein schwächstes Motiv\b/g, "Rank = your weakest motif"],
    [/\bKlick: Rangleiter\b/g, "Click: rank ladder"], [/\bBruch ab\b/g, "breaks at"], [/\bStufe stabil\b/g, "stable"], [/\bStufe\b/g, "tier"],
    [/\bbricht ab Puzzle-Rating (\d+) ein\b/g, "breaks down from puzzle rating $1"], [/\bwird gerade trainiert\b/g, "in training right now"],
    [/\bVersuche\b/g, "attempts"], [/\bVersuchen\b/g, "attempts"], [/\bPuzzles bis\b/g, "puzzles up to"], [/\bAufgaben\b/g, "tasks"],
    [/\bFehler\b/g, "mistakes"], [/\bTrefferquote\b/g, "accuracy"], [/\boffene Fehler\b/g, "open mistakes"], [/\bTage\b/g, "days"],
    [/\bMotive\b/g, "motifs"], [/\beingestuft\b/g, "rated"], [/\bjetzt:/g, "now:"], [/\bab (\d+)\b/g, "from $1"], [/\bschwach\b/g, "weak"],
    [/\bstark\b/g, "strong"], [/\bneutral\b/g, "neutral"], [/\bstabil\b/g, "stable"], [/\bHeute fällig: (\d+) Puzzles\b/g, "Due today: $1 puzzles"],
    [/\binsgesamt (\d+) inkl\. Movetrainer\/Techniken\b/g, "$1 in total incl. move trainer/techniques"], [/\bQuote\b/g, "accuracy"],
    [/\bin allen Motiven mindestens so stark\b/g, "at least this strong in every motif"], [/\bSchnitt\b/g, "average"], [/\bBestes\b/g, "best"],
    [/\bdu bist in allen über (\d+) Elo\b/g, "you are above $1 Elo in all"], [/\beingestuftes Motiv\b/g, "rated motif"],
    [/\bPhase Fokus\b/g, "Phase focus"], [/\bPhase Kalibrieren\b/g, "Phase calibrate"], [/\bPhase Vermessen\b/g, "Phase measure"],
    [/\bMedian\b/g, "median"], [/\bunterbrochen\b/g, "interrupted"],
    [/\bWeiss\b/g, "White"], [/\bSchwarz\b/g, "Black"], [/\bWeiß(?![A-Za-zÄÖÜäöüß])/g, "White"] /* v164: \b greift nach ß nicht */, [/\bund\b/g, "and"], [/\boder\b/g, "or"],
  ];
  // Motivnamen (deutsch, auch Server-Umschrift) -> englisch, laengste zuerst
  const THEME_DE_EN = [];
  Object.values(THEMES).forEach(([de, en]) => THEME_DE_EN.push([de, en]));
  Object.entries(DE_FIX).forEach(([ascii, de]) => {
    const t = Object.values(THEMES).find(([d]) => d === de || d.split(" ")[0] === de);
    if (t && t[0] === de) THEME_DE_EN.push([ascii, t[1]]);
  });
  [["Spiess", "Skewer"], ["Raeumung", "Clearance"], ["Haengende Figur", "Hanging piece"], ["Roentgenangriff", "X-ray attack"],
   ["Koenigsangriff", "Kingside attack"], ["Damenfluegelangriff", "Queenside attack"], ["Ungeschuetzter Koenig", "Exposed king"],
   ["Vorgerueckter Bauer", "Advanced pawn"], ["Laeuferendspiel", "Bishop endgame"], ["Laeuferpaar-Matt", "Double bishop mate"],
   ["Eroeffnung", "Opening"], ["Eisen", "Iron"], ["Silber", "Silver"], ["Platin", "Platinum"], ["Diamant", "Diamond"],
   ["Meister", "Master"], ["Grossmeister", "Grandmaster"], ["Großmeister", "Grandmaster"]].forEach((p) => THEME_DE_EN.push(p));
  THEME_DE_EN.sort((a, b) => b[0].length - a[0].length);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const THEME_RE = new RegExp("(^|[^\\wÄÖÜäöüß])(" + THEME_DE_EN.map((p) => esc(p[0])).join("|") + ")(?![\\wÄÖÜäöüß])", "g");
  const THEME_MAP = new Map(THEME_DE_EN);

  function toEn(s) {
    const t = s.trim();
    if (!t) return s;
    if (UI_EN[t] != null) return s.replace(t, UI_EN[t]);
    if (TOKENS.has(t)) return s.replace(t, THEMES[t][1]);
    if (!/[A-Za-zÄÖÜäöüß]/.test(t)) return s;
    let out = s.replace(THEME_RE, (m, pre, w) => pre + (THEME_MAP.get(w) || w));
    for (const [re, rep] of RULES_EN) out = out.replace(re, rep);
    return out;
  }
  function fixDe(s) {
    const t = s.trim();
    if (TOKENS.has(t)) return s.replace(t, THEMES[t][0]);
    return s.replace(DE_FIX_RE, (m, pre, w) => pre + DE_FIX[w]);
  }
  const conv = lang === "en" ? toEn : fixDe;
  window.__t = (s) => (s == null ? s : conv(String(s)));

  // ------------------------------------------------------ DOM uebersetzen
  const SKIP = "script,style,textarea,input,code,pre,.msg-lab,.ml-text,[data-no-i18n]";
  const ATTRS = ["title", "placeholder", "aria-label", "data-empty"];
  function fixOne(c) {
    if (c.nodeType === 3) {
      const v = c.nodeValue, w = conv(v);
      if (w !== v) c.nodeValue = w;
      return;
    }
    for (const a of ATTRS) {
      if (!c.hasAttribute(a)) continue;
      const v = c.getAttribute(a), w = conv(v);
      if (w !== v) c.setAttribute(a, w);
    }
  }
  const FILTER = { acceptNode: (c) => (c.nodeType === 1 && c.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) };
  function doNode(n) {
    const el = n.nodeType === 1 ? n : n.parentElement;
    if (!el || el.closest(SKIP)) return;
    if (n.nodeType === 3) { fixOne(n); return; }
    if (n.nodeType !== 1) return;
    fixOne(n);
    const it = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, FILTER);
    let c;
    while ((c = it.nextNode())) fixOne(c);
  }
  let queue = new Set(), planned = false;
  function flush() {
    planned = false;
    const list = [...queue];
    queue = new Set();
    for (const n of list) if (n.isConnected) doNode(n);
  }
  function plan(n) { queue.add(n); if (!planned) { planned = true; requestAnimationFrame(flush); } }
  function start() {
    doNode(document.body);
    // Bewusst auf ganz body (Code-Pruefung B3): uebersetzt jeden neu erscheinenden Text, auch in
    // Overlays, die direkt an body haengen. Die Arbeit wird je Bild gebuendelt (plan/flush).
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "characterData") plan(m.target);
        else if (m.type === "attributes") plan(m.target);
        else m.addedNodes.forEach(plan);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    addSwitch();
  }

  // ------------------------------------------- Umschalter in "Aussehen & Ton"
  function addSwitch() {
    const modal = document.querySelector("#settings-overlay .modal");
    if (!modal || document.getElementById("lang-select")) return;
    const box = document.createElement("div");
    box.className = "lang-row";
    box.setAttribute("data-no-i18n", "");
    box.innerHTML = '<label class="field-label" for="lang-select">Sprache / Language</label>' +
      '<select id="lang-select" class="select"><option value="de">Deutsch</option><option value="en">English</option></select>';
    const title = modal.querySelector("h2");
    if (title && title.nextSibling) title.parentNode.insertBefore(box, title.nextSibling); else modal.appendChild(box);
    const sel = box.querySelector("select");
    sel.value = lang;
    sel.addEventListener("change", () => {
      try { localStorage.setItem("lang", sel.value); sessionStorage.setItem("reopenSettings", "1"); } catch (e) { /* */ }
      location.reload();                     // v172: Einstellungen oeffnen sich danach wieder
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
