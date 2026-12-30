/* Puzzletrainer - UI-Pakete aus der UI-Pruefung vom 19.12.2026
 * -------------------------------------------------------------
 * Fest eingebaut (22.12.2026): ein Scrollbereich rechts, Aufklapp-Uebersicht, "Aus meinen Partien" in Reitern
 * und lesbarer, Motiv-Chips ohne Ueberlauf, Nachrichten ohne Scrollleiste, flache Kopfleiste, Schrift
 * mindestens 11 px, einheitliche Knopfhoehen. Die Liste FEST unten nennt alle fest eingebauten Pakete,
 * auch die aus ui_runde2.js bis ui_runde6.js.
 * Fest seit 27.12.2026: Bewertungsbalken neu ("balken"), Puzzle-Analyse neu ("pzana"), Eigene Partien in der
 * Langzeitauswertung ("partien").
 * Noch Vorschau mit Schalter: was in PKG unten steht und nicht in FEST (Stand 27.12.: Schwaechen gegen
 * normal, "wk"). Schaltpult: Einstellungen -> Entwickler -> "UI-Vorschau" oder Strg+Alt+U; ein Schalter wirkt
 * nach dem Neuladen (localStorage ui.vorschau.<id>).
 * Keine neuen Einstellungen, keine Speicherung von Trainingsdaten.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* voll/privat */ } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* egal */ } },
  };
  const onUi = (fn) => { if (window.PT && window.PT.onUiChange) window.PT.onUiChange(fn); else setInterval(fn, 1500); };
  const fire = () => { try { window.dispatchEvent(new Event("resize")); } catch (_) { /* alt */ } };

  // ------------------------------------------------------------------ Pakete
  const PKG = [
    { id: "berichtdicht", name: "Bericht dicht, zwei Bahnen (Entwurf D)", what: "Gesamtansicht der Langzeitauswertung, f\u00fcr den ganzen Bildschirm: Die Bereiche stehen oben rechts im Kopf neben den Kacheln. Links Eloentwicklung, Quote und Fehlerursprung, Lichess Puzzle Vergleich und PARTIEN, rechts alles zu den Motiven. Kurve halbe Breite, Aktivit\u00e4t kleiner, Abst\u00e4nde enger. Nichts ist gek\u00fcrzt, die Abschnitte sind nur umgeh\u00e4ngt. Zwei Bahnen ab 1740 px Breite, darunter eine. Ist dieser Schalter an, gilt er; die Entw\u00fcrfe A und B ruhen dann. In der Spalte \u00e4ndert sich nichts." },
    { id: "berichtber", name: "Bericht in Bereichen (Entwurf A)", what: "Gesamtansicht der Langzeitauswertung: Alle Abschnitte stehen in Bereichen auf einer Fl\u00e4che, in zwei Spalten (ab 1750 px Breite drei). PUZZLES mit Eloentwicklung, Motive, Quote und Fehlerursprung, Lichess Puzzle Vergleich, darunter PARTIEN. Eine Leiste oben springt zum Bereich. Nichts ist gek\u00fcrzt, die Abschnitte sind nur umgeh\u00e4ngt. In der Spalte \u00e4ndert sich nichts." },
    { id: "berichtein", name: "Bericht: Bereiche einzeln (Entwurf B)", what: "Wie \u201eBericht in Bereichen\u201c, aber die Leiste schaltet um: Zu sehen ist immer nur ein Bereich. Wirkt auch allein; sind beide Schalter an, gilt diese Fassung." },
    { id: "geister", name: "Figurensatz Geister (2D und 3D)", what: "Aussehen & Ton: bei \u201eFiguren\u201c und bei \u201e3D-Figuren\u201c steht zus\u00e4tzlich der Satz \u201eGeister\u201c zur Wahl, gezeichnet nach dem Programm-Icon. In 3D schweben die Figuren \u00fcber ihrem Sockel; Saum, Schweben und Blinzeln laufen nur mit der Einstellung \u201eFiguren im Ruhezustand leicht lebendig\u201c. Ohne den Schalter fallen beide Auswahlen auf den Standard zur\u00fcck. Speichert nichts au\u00dfer der Auswahl." },
    { id: "chesscom", name: "Partien analysieren: chess.com als Quelle", what: "Dialog \u201ePartien analysieren\u201c: Die Beschriftung \u201eLichess-Name\u201c wird zur Auswahl Lichess-Name / chess.com-Name. Mit chess.com-Name holt der Trainer die Partien \u00fcber die \u00f6ffentliche Schnittstelle von chess.com (Rapid, Blitz, Bullet nach den Zeitformaten im Dialog) und analysiert sie wie Lichess-Partien. \u201ePr\u00fcfen\u201c z\u00e4hlt nur und speichert nichts." },
    { id: "berichtalles", name: "Bericht: was dahinter steckt", what: "Gesamtansicht der Langzeitauswertung: am Ende acht neue Abschnitte (in welchem Zug der Fehler f\u00e4llt, falscher erster Zug, womit die L\u00f6sung beginnt, Tageszeit, in der Sitzung, Art der Stellung, L\u00e4nge der L\u00f6sung, R\u00fcckblick-Test). Noch unsortiert. In der Spalte \u00e4ndert sich nichts. Liest nur /api/bericht/befunde." },
    { id: "fpband", name: "Fehlerprofil: Vergleich im selben Band", what: "Analyse \u2192 Fehlerprofil und das Fenster \u201eFehlerprofil \u00f6ffnen\u201c: die Vergleichszahl ist deine L\u00f6sequote \u00fcber alle Motive im selben Rating-Band (danach w\u00e4hlt die Rechnung die Stellen schon aus), nicht mehr die Gesamtquote des Motivs. Beispiel: \u201e10 % (alle Motive dort 28 %, 20\u00d7)\u201c statt \u201e(sonst 45 %, 20\u00d7)\u201c." },
    { id: "gnwert", name: "Gegen normal: \u00fcberall derselbe Wert", what: "Analyse \u2192 Motiv-Tabelle, Langzeit \u2192 Schw\u00e4chen (\u00dcbersicht) und das Motiv-Fenster zeigen den unged\u00e4mpften Abstand, also dieselbe Zahl wie Langzeit \u2192 Gegen normal (Zwischenzug \u22129 statt \u22125). Motive mit weniger als 20 Versuchen stehen in der Tabelle blasser." },
    { id: "fortperf", name: "Fortschritt \u00fcber Zeit zeigt die Performance", what: "Langzeit \u2192 Fortschritt \u00fcber Zeit (klein und gro\u00df) und der Trend im Kopf rechnen mit der Performance (Schnitt der taktischen Motiv-Elos, dieselbe Zahl wie im Kopf) statt mit dem Schnitt aller Themen." },
    { id: "balken", name: "Bewertungsbalken neu", what: "Balken als Schiene im Holz des Brettrahmens: Marken, Teiler in Akzentfarbe, mitfahrendes Wertschild mit Vorzeichen (Matt als #). Animationen: Gleiten, Kippen bei gro\u00dfen Spr\u00fcngen, Aufdecken, Rechnen, Matt. Federn und Z\u00e4hlwerk zum Ausprobieren im Event-Labor, Reiter \u201eBalken\u201c. Nur in 2D." },
    { id: "pzana", name: "Puzzle-Analyse neu", what: "Fenster am alten Platz \u00fcber der Spalte: Urteil mit gro\u00dfem Wert, drei Varianten mit Wert-Schild, beste als gr\u00fcner Pfeil, Zugliste mit Wert je Zug. Feste H\u00f6he." },
    { id: "mtengine", name: "Movetrainer: Engine-Zeilen in Varianten", what: "Reiter Varianten: unter der Legende die drei besten Z\u00fcge von Stockfish mit Bewertung f\u00fcr die Stellung auf dem Brett, dazu der Bewertungsbalken neben dem Brett - wie in der Puzzle-Analyse. An und aus mit dem Knopf \u201eEngine\u201c (bisher \u201eEngine-Pfeile\u201c). Klick auf eine Zeile spielt den Zug." },
    { id: "mtpfad", name: "Movetrainer: Varianten als Pfad", what: "Reiter Varianten neu geordnet: oben der Pfad bis zur aktuellen Stelle (anklickbar), darunter nur die Antworten an dieser Stelle - als Bretter oder als Liste - und unten eine einzige Aktionsleiste. Ersetzt die \u00dcberschriften \u201eNach \u2026\u201c und die mehrfachen Kn\u00f6pfe." },
    { id: "kurs", name: "Kurs-PGN im Movetrainer", what: "Neues Repertoire \u2192 \u201ePGN w\u00e4hlen\u201c: Kursdatei einlesen, Repertoire oder Aufgabensammlung. Im Training wird der Gegnerzug gespielt, Kurstexte und Kommentare bleiben stehen, bis du weiterklickst." },
    { id: "strafe", name: "Fehler bestrafen", what: "Movetrainer: ab und zu greift der Gegner daneben, ohne Ank\u00fcndigung. Eigene Z\u00e4hlung, keine Taktik-Elo. Zeile \u201eGegnerfehler\u201c im Training." },
    { id: "partien", name: "Eigene Partien in der Langzeitauswertung", what: "Langzeitauswertung: neuer Abschnitt \u201eEigene Partien\u201c (zuerst als Kachel unten, Klick \u00f6ffnet ihn): woran Niederlagen kippen, der gr\u00f6\u00dfte Hebel, Uhr und Verlauf in je einem Satz, dazu der Knopf zum vollen Bericht. Liest nur, speichert nichts." },
    { id: "regel", name: "Feste Schwellen als Spielregel kennzeichnen", what: "Analyse \u2192 Zielscheibe: eine Zeile unter der Legende nennt die festen Schwellen (ab 10 Versuchen, 80/75/65/55 % je Ring) und sagt, dass sie eine Spielregel sind und keine Messung." },
    { id: "explorer", name: "Gegnerfehler aus dem Explorer", what: "Movetrainer, Zeile \u201eGegnerfehler\u201c: Knopf \u201eVom Explorer holen\u201c sucht im ganzen Repertoire Z\u00fcge, die Spieler deiner St\u00e4rke h\u00e4ufig spielen (ab 3 % und 50 Partien) und die laut Stockfish ein Fehler sind. Sie kommen in denselben Topf wie die Kursfehler; nach der Antwort steht die H\u00e4ufigkeit dabei. Braucht Lichess-Token und Stockfish." },
    { id: "maia", name: "Maia: Taktik in eigenen Partien einordnen", what: "Langzeitauswertung: neuer Abschnitt mit zwei S\u00e4tzen je Taktik-Moment aus deinen Partien: wie naheliegend der Zug f\u00fcr Spieler deiner St\u00e4rke ist und auf welche St\u00e4rke Maia die Taktik sch\u00e4tzt (nur 1100 bis 1900, grob). Braucht den Ordner maia. Nur Analyse." },
    { id: "pruefhart", name: "Pr\u00fcfung h\u00e4rter", what: "Pr\u00fcfung: die 30 Puzzles kommen von der Stufe bis 100 Elo dar\u00fcber statt Stufe \u00b1 50. Fehlergrenze bleibt. \u00dcben und Tests bleiben wie sie sind, die Elo-Rechnung auch." },
    { id: "abgleich", name: "Abgleich beim Start", what: "Kurz nach dem Laden werden neue eigene Lichess-Partien im Hintergrund geholt (ohne Stockfish), h\u00f6chstens alle 6 Stunden. Meldung in den Nachrichten nur, wenn es neue Partien gab. Eine Analyse startet nie von selbst." },
    { id: "pgnkurs", name: "PGN-Import \u00fcber die Kurs-Auswertung", what: "Movetrainer \u2192 Aufnehmen \u2192 PGN: Die eingef\u00fcgte PGN wird wie eine Kursdatei ausgewertet. Ein Zug mit ?, ?? oder ?! z\u00e4hlt als Fehler, mit der Begr\u00fcndung aus der Datei. Kommentare kommen auch an Gegnerz\u00fcgen, [%eval] steht nicht mehr roh im Text. In \u201eZ\u00fcge des Kurses\u201c steht neben dem Wert der Datei der von Stockfish. Ein neues Repertoire l\u00e4sst sich direkt aus einer PGN anlegen. Braucht einen Neustart des Servers." },
    { id: "legende", name: "Lichess-Legende gruppiert", what: "Langzeit \u2192 Lichess-Legende: Zeilen mit derselben Einstiegs-Elo stehen als Gruppe zusammen. Die Zahl steht einmal je Gruppe vor einer Klammer (10 Zahlen statt 24), zwischen den Gruppen ist ein kleiner Abstand." },
    { id: "symklein", name: "Radar \u201eSymbole\u201c: kleinere Schrift, gr\u00f6\u00dferes Netz", what: "Analyse \u2192 Radar, Ansicht \u201eSymbole\u201c: Namen h\u00f6chstens 12 px (mindestens 9,5 px), Symbole kleiner und n\u00e4her am Netz. Das Netz wird dadurch so gro\u00df wie in \u201eRadar\u201c." },
    { id: "fehlermaia", name: "\u201eMeine Fehler\u201c nach Maia geordnet", what: "Sammlungen aus eigenen Partien: Beim \u00dcben (Modus Manuell, ohne Themenfilter) kommen offene Aufgaben in der Reihenfolge Aussetzer, machbar, schwer zu sehen. Die Liste \u201eAus meinen Partien\u201c zeigt Stufe und Reihenfolge. Braucht Maia (Ordner maia/) und einen Neustart des Servers. Keine Wertung, nur die Reihenfolge." },
    { id: "mess", name: "Messpuzzles f\u00fcr Schw\u00e4che-Kandidaten", what: "Im Fokus kommt etwa jedes f\u00fcnfte Puzzle aus einem Motiv, das unter normal liegt, aber noch nicht gesichert ist, bei 50 bis 70 % L\u00f6sechance. So wird das Urteil schneller belastbar. Der Fokus rechnet weiter wie bisher, ein Messpuzzle z\u00e4hlt wie jedes Puzzle. Braucht einen Neustart des Servers." },
    { id: "sicher", name: "Sicherheitsbalken an der Motiv-Elo", what: "Analyse \u2192 Motiv-Tabelle und Motiv-Fenster, Radar-Gro\u00dfansicht, Langzeit \u2192 Motiv-Elo: statt \u00b1-Zahl f\u00fcnf Segmente an der Elo, \u00fcberall gleich gro\u00df. Je mehr gef\u00fcllt, desto sicherer die Zahl. Nach 30 Tagen ohne Puzzle des Motivs geht je 60 Tage ein Segment verloren (h\u00f6chstens zwei), das n\u00e4chste Puzzle holt sie zur\u00fcck. Nur Anzeige." },
    { id: "gezeigt", name: "Movetrainer: gezeigte L\u00f6sung z\u00e4hlt nicht", what: "Nach einem Fehler steht der richtige Zug da. Spielst du ihn sofort nach, wird das nicht als richtig gewertet; die Karte kommt wieder und z\u00e4hlt dann normal. Bei \u201eDer Reihe nach\u201c kommt sie direkt noch einmal." },
    { id: "stueck", name: "Movetrainer: Variante am St\u00fcck", what: "Lernen: Nach einer richtigen Antwort geht es in derselben Variante weiter, solange dort Karten offen sind. Begonnen wird vorn statt bei den tiefsten Karten." },
    { id: "kopf5", name: "Kopfleiste: Performance schlicht (K5)", what: "Titelblock oben links: Rang und Performance in Inter (12,5 px) statt Schreibmaschinen-Schrift. Performance nur noch als kleines Wappen, Wort und Zahl; der Stufenname dahinter und die Elo des Tages entfallen, \u201eheute 3/6\u201c bleibt. Wirkt nach dem Neuladen." },
    { id: "pbund", name: "Partien als eine Anzeige mit Trenner", what: "Langzeitauswertung: unter dem Trenner \u201ePartien\u201c steht eine einzige Anzeige statt der vier bisherigen (Transfer, Partie gegen Puzzle, Eigene Partien, Maia). Drei Zeilen zum Auf- und Zuklappen mit deinen \u00dcberschriften: Transfer (die Original-Karte mit Konto, Kurve und Puzzles je Woche, ohne Rahmen), Transferleistung (Verlust je Zug und Patzer pro Partie: letzte 30 Partien gegen die 30 davor; taktische Chancen genutzt; rechts Verlust je Zug als Durchschnitt pro Jahr), Eigene Partien (verpasste Chancen mit Link, Gr\u00fcnde f\u00fcr Niederlage als Kuchendiagramm, Uhr). Am Trenner steht das Lichess-Logo. Liest nur, speichert nichts. In der Gesamtansicht bleiben die vollst\u00e4ndigen Bereiche stehen." },
    { id: "wk", name: "Schw\u00e4chen \u201egegen normal\u201c", what: "Langzeit \u2192 Schw\u00e4chen (\u00dcbersicht) und Analyse \u2192 Motiv-Tabelle zeigen Punkte gegen deinen Normalwert bei gleicher Schwierigkeit statt Rohquote / ja-leicht. Braucht /api/weakness." },
  ];
  // Fest eingebaut (Marty, 22.12.2026): diese Pakete haben keinen Schalter mehr und laufen immer.
  // Entfallen: "setbreit" (ersetzt durch settings_gruppen.js), "settings" (20.12.) und "anaw" (abgelehnt 22.12.).
  const FEST = ["mtbrett", "kurs", "strafe", "mtpfad", "mtengine", "scroll", "devedit", "glas", "gen1", "radarform", "skala", "modus", "klein", "gen", "genread", "header", "buttons",
                "knopf", "ring", "acc", "chips", "msgs", "fonts",
                // Fest seit 27.12.2026 (Marty: einbauen; stoert etwas davon, wieder entfernen). Entfernen = hier
                // streichen und die id unten in die Loesch-Liste (bei "setbreit", "settings", "anaw") setzen.
                "balken", "pzana", "partien",
                // Fest seit 27.12.2026, abends (Marty, 25.12.: Variante A, alle Ansichten zeigen "gegen normal").
                // Wirkt in: Langzeit -> Schwaechen (Uebersicht), Analyse -> Motiv-Tabelle, Motiv-Fenster.
                // Der Fokus rechnet weiter mit der bisherigen Rechnung. Zuruecknehmen = "wk" hier streichen.
                "wk",
                // Fest seit 29.12.2026 (Marty im Board: Kopfleiste "Mit Update" ja, "Jetzt" nein, "inter schriftart").
                // Kopfleiste K5: Rang und Performance in Inter, Performance nur als Wappen, Wort und Zahl, dahinter
                // "heute x/y" (kopf5.js liest den Merker selbst). Zuruecknehmen = "kopf5" hier streichen und in die
                // Loesch-Liste darunter setzen.
                "kopf5",
                // Fest seit 29.12.2026 (Marty: "perfekt so einbauen und ist abgenommen", Vorschau V1 Analyse im Board).
                // Die abgenommene Analyse (analyse_flaeche.js) zeigt diese vier: Sicherheitsbalken an der Motiv-Elo,
                // "gegen normal" als derselbe Wert wie in der Langzeitauswertung, Fehlerprofil mit dem Vergleich im
                // selben Band, Spielregel-Zeile unter der Zielscheibe. Zuruecknehmen = hier streichen und die id in
                // die Loesch-Liste darunter setzen.
                "sicher", "gnwert", "fpband", "regel",
                // Fest seit 29.12.2026, 17:56 (Marty: "ja uebernehmen", nach dem Vergleichsbild): Radar-Ansicht "Symbole"
                // mit kleineren Namen und groesserem Netz. Der Code steht in ui_runde3.js und liest den Merker selbst.
                // Damit ist kein Schalter mehr offen, der den Reiter Analyse aendert.
                "symklein",
                // Langzeitauswertung V2 (Marty, Board 29.12.2026, 18:45 und 19:00): PARTIEN als eine Anzeige gehoert fest
                // dazu (partien_bund.js liest den Merker selbst). Zuruecknehmen = "pbund" hier streichen und in die
                // Loesch-Liste darunter setzen.
                "pbund",
                // Fest seit 29.12.2026, 19:09 (Marty: "sockelboden noch mit gruenem filz austatten danach abgenommen"):
                // Geister-Figurensatz in 2D und 3D. board3d.js und app.js lesen den Merker selbst und bieten den Satz
                // "Geister" damit immer an. Zuruecknehmen = "geister" hier streichen und in die Loesch-Liste darunter setzen.
                "geister",
                // Marty, 29.12.2026, 19:47: "die Schalter entfernen, die abgenommenen Aenderungen richtig einbauen".
                // Beide gehoerten zur abgenommenen Langzeitauswertung V2 (Performance statt Schnitt aller Themen,
                // Lichess-Legende gruppiert) und wirken jetzt in der Gesamtansicht. lz_neu.js, app.js und
                // taktik_legende.js lesen den Merker selbst. Zuruecknehmen wie oben.
                "fortperf", "legende"];
  // Fest seit 28.12.2026 (Marty: "bau es so ein"), ohne Eintrag hier, weil lz_neu.js es selbst schaltet:
  // Ampel je Motiv-Familie in Langzeit -> Gegen normal und der Abschnitt "Gegen normal je Motiv" in der
  // Gesamtansicht. Zuruecknehmen = in lz_neu.js AMPEL bzw. GNBER auf false setzen.
  // Der Merker im Browser bleibt auf "1": Skripte ausserhalb dieser Datei (z. B. der Movetrainer fuer "mtbrett")
  // lesen ihn selbst. Die Merker der entfallenen Pakete werden entfernt.
  FEST.forEach((id) => { if (ls.get("ui.vorschau." + id, "") !== "1") ls.set("ui.vorschau." + id, "1"); });
  ["setbreit", "settings", "anaw", "gnliste", "gnampel", "gnbericht"].forEach((id) => ls.del("ui.vorschau." + id));
  ls.del("ui.gn.ansicht");                           // gehoerte zur entfernten Liste "gnliste"
  // "anaw" hatte die gespeicherte Breite der Analyse-Spalte beiseitegelegt: einmalig zurueckgeben
  (function () {
    const bak = ls.get("ui.vorschau.anaBackup", null);
    if (bak === null) return;
    if (bak) ls.set("analysisWidth", bak); else ls.del("analysisWidth");
    ls.del("ui.vorschau.anaBackup");
  })();
  // fest eingebaute Pakete stehen nie im Schaltpult, auch wenn ein spaeteres Paket sie nur in FEST nachtraegt
  for (let i = PKG.length - 1; i >= 0; i--) if (FEST.includes(PKG[i].id)) PKG.splice(i, 1);
  const on = (id) => FEST.includes(id) || ls.get("ui.vorschau." + id, "0") === "1";

  // ------------------------------------------------------------------ Gestaltung je Paket
  const CSS = {
    scroll: `@media (min-width:1201px){
      .desk>.analysis-col{overflow:hidden!important;display:flex!important;flex-direction:column;gap:10px;padding-right:0}
      .desk>.analysis-col>#analysis-normal:not([hidden]){display:flex;flex-direction:column;flex:1 1 0;min-height:0}
      #analysis-normal>.tab-content{flex:1 1 auto;min-height:0!important;max-height:none!important;overflow-y:auto;scrollbar-width:thin}
      .desk>.analysis-col>#trainer-panel:not([hidden]){flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:thin}
      .desk>.analysis-col>#pz-ana:not([hidden]){flex:0 0 auto;max-height:calc(100% - 140px);min-height:0;overflow:auto}
      #analysis-normal>.tab-content[data-tab="analyse"]>:not(.panel):not(#v8-period){padding-left:11px;padding-right:11px;box-sizing:border-box}
      #analysis-normal>.tab-content[data-tab="status"]>*{padding-left:11px;padding-right:11px;box-sizing:border-box}}`,
    acc: `.uiv-acc-head{cursor:pointer;user-select:none;position:relative;padding-right:22px}
      .uiv-acc-head::after{content:"";position:absolute;right:6px;top:50%;width:7px;height:7px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:translateY(-70%) rotate(45deg);opacity:.6;transition:transform .15s}
      .uiv-acc.uiv-closed>.uiv-acc-head::after{transform:translateY(-40%) rotate(-45deg)}
      .uiv-acc.uiv-closed>:not(.uiv-acc-head){display:none!important}
      .uiv-acc.uiv-closed{padding-bottom:0!important;min-height:0!important}
      #v8-target .v8-target{width:min(100%,var(--uiv-tgt,520px))!important;height:auto!important;aspect-ratio:1/1;margin:0 auto}
      #v8-mtab .uiv-split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 18px}
      #v8-mtab .v8-tbl tr.v8-trow{height:22px}#v8-mtab .v8-tbl td,#v8-mtab .v8-tbl th{padding-top:2px;padding-bottom:2px}
      #analysis-normal>.tab-content.uiv-acc-on{display:flex!important;flex-wrap:wrap;align-content:flex-start;gap:4px 6px}
      #analysis-normal>.tab-content.uiv-acc-on[hidden]{display:none!important}
      #analysis-normal>.tab-content.uiv-acc-on>*{flex:1 1 100%;min-width:0;box-sizing:border-box}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile{flex:1 1 calc(33.3% - 6px);min-width:180px}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile *{white-space:nowrap}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile>:first-child{overflow:hidden;text-overflow:ellipsis;margin:0!important;padding-top:0!important;padding-bottom:0!important}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile>:not(:first-child){display:none!important}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile{height:34px;margin:0!important;padding:0 12px!important;display:flex;flex-direction:column;justify-content:center;overflow:hidden;
        background:rgb(27,32,39)!important;border:1px solid rgb(44,52,63)!important;border-radius:8px!important;cursor:pointer}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile:hover{border-color:rgb(70,82,98)!important}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile>:first-child{border:0!important;background:none!important}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile #period-switch,#analysis-normal>.tab-content.uiv-acc-on>.uiv-tile #v8-period,
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile [data-days],#analysis-normal>.tab-content.uiv-acc-on>.uiv-tile [data-d]{display:none!important}
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile .me-sub,#analysis-normal>.tab-content.uiv-acc-on>.uiv-tile .tl-sub,
      #analysis-normal>.tab-content.uiv-acc-on>.uiv-tile h3 small,#analysis-normal>.tab-content.uiv-acc-on>.uiv-tile h3 span:not(.collapse-icon):not(.help-btn){display:none}
      #analysis-normal>.tab-content>.uiv-acc{margin-top:0!important;margin-bottom:0!important}
      #analysis-normal>.tab-content>.uiv-acc.uiv-closed{padding-top:6px!important;padding-bottom:6px!important}
      #analysis-normal>.tab-content>.collapsible>.collapser-head,#analysis-normal>.tab-content>.collapsible>h3.collapser{padding-top:7px!important;padding-bottom:7px!important}`,
    gen: `#gen-overlay{overflow:hidden!important;align-items:center!important}
      #gen-overlay .modal.uiv-gen{display:flex!important;flex-direction:column;max-height:calc(100vh - 32px)!important;overflow:hidden!important;margin:16px auto}
      #gen-overlay .uiv-gen .gen-cols{display:none!important}
      #gen-overlay .uiv-gen-tabs{flex:0 0 auto;display:flex;gap:4px;margin:6px 0 10px}
      #gen-overlay .uiv-gen-tabs button{flex:0 0 auto;min-width:110px}
      #gen-overlay .uiv-gen-body{flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:none}
      #gen-overlay .uiv-gen-pane{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 28px;align-content:start}
      #gen-overlay .uiv-gen-pane[hidden]{display:none}
      #gen-overlay .uiv-gen-pane>.uiv-col{display:flex;flex-direction:column;gap:10px;min-width:0}
      #gen-overlay .uiv-g{display:flex;flex-direction:column;gap:4px;min-width:0}
      #gen-overlay .uiv-g>.field-label{margin-top:0!important}
      #gen-overlay .gen-foot{flex:0 0 auto;margin-top:10px!important}
      #gen-overlay #gen-log{max-height:96px}`,
    genread: `#gen-overlay .gen-hint{font-size:12.5px!important;line-height:1.45}
      #gen-overlay .field-label{font-size:12px!important;letter-spacing:.03em}
      #gen-overlay .gen-check,#gen-overlay .gen-perf label{font-size:13.5px}
      #gen-overlay .modal-note{font-size:12.5px}
      #gen-overlay .uiv-hint-off{display:none!important}
      #gen-overlay .uiv-help{margin-left:6px;vertical-align:middle}`,
    chips: `#theme-chips{overflow:hidden!important;scrollbar-width:none}
      #theme-chips .chip{flex:0 0 auto;white-space:nowrap}
      #theme-chips .chip.uiv-off{display:none!important}
      #theme-chips .chip.uiv-more{opacity:.8;cursor:help}
      .puzzle-meta>.meta-block{flex:0 0 auto}
      .puzzle-meta>.meta-block:has(#theme-chips){flex:1 1 auto;min-width:0}`,
    msgs: `#messages-panel #messages,#messages-panel #msg-events{scrollbar-width:none}
      #messages-panel #messages::-webkit-scrollbar,#messages-panel #msg-events::-webkit-scrollbar{display:none}
      #messages-panel .uiv-more{-webkit-mask-image:linear-gradient(#000 calc(100% - 14px),transparent);mask-image:linear-gradient(#000 calc(100% - 14px),transparent)}
      @media (max-height:760px){#messages-panel #messages,#messages-panel #msg-events{max-height:40px!important;min-height:0!important}}`,
    header: `.topbar{height:76px!important;min-height:0!important;align-items:center}
      .brand .eyebrow{display:none}
      .brand .brand-text{line-height:1.25}
      .brand .brand-text h1{margin:0;line-height:1.1}
      .uiv-brand-line{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .uiv-brand-line>*{display:inline!important}
      .uiv-brand-line>*+*::before{content:" \\00b7 ";opacity:.6}`,
    fonts: `.eyebrow,.tool-label,.msg-col-head,.tab-btn,.analysis-title,.pulse-label,.msg-box-title,.msg-time,#brand-perf,#brand-today,.brand-next,#review-due,.rf-k{font-size:11px!important}`,
    buttons: `button.ghost-btn,button.tool-select,select.tool-select,button.drill-btn,button.measure-btn{height:28px;padding-top:0;padding-bottom:0;box-sizing:border-box}
      button.ghost-btn.small,button.tab-btn,.uiv-gen-tabs button{height:24px}`,
  };
  const PANEL_CSS = `#uiv-panel{position:fixed;left:12px;bottom:12px;z-index:9000;width:380px;max-height:calc(100vh - 24px);display:flex;flex-direction:column;
      background:var(--panel,#1b2027);color:var(--text,#e6ebf0);border:1px solid var(--line,#2c333d);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.45);font-size:12.5px}
    #uiv-panel[hidden]{display:none}
    #uiv-panel header{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line,#2c333d)}
    #uiv-panel header b{flex:1}
    #uiv-panel .uiv-list{overflow:auto;padding:4px 10px;scrollbar-width:thin}
    #uiv-panel label{display:grid;grid-template-columns:18px 1fr;gap:2px 8px;padding:5px 0;border-bottom:1px solid rgba(128,128,128,.15);cursor:pointer}
    #uiv-panel label small{grid-column:2;opacity:.75;line-height:1.35}
    #uiv-panel footer{display:flex;gap:6px;padding:8px 10px;border-top:1px solid var(--line,#2c333d)}
    #uiv-badge{position:fixed;left:12px;bottom:12px;z-index:8999;font-size:11px;padding:3px 8px;border-radius:999px;background:#c9a23f;color:#1b2027;cursor:pointer;font-weight:600}`;

  function addStyle(id, css) {
    if ($(id)) return;
    const st = document.createElement("style");
    st.id = id;
    st.textContent = css;
    document.head.appendChild(st);
  }

  // ------------------------------------------------------------------ Paket: Aufklapp-Uebersicht
  // Abschnitte mit eigenem Aufklapp-Mechanismus (.collapser) werden ueber dessen Kopf bedient;
  // die anderen bekommen einen Kopf (ihre Titelzeile) und werden per Klasse zugeklappt.
  const ACC_KEEP = (el) => el.id === "telemetry" || el.id === "v8-period" || el.id === "today-summary" || el.hidden;
  const accOrder = {};

  function headOf(el) {
    // Eigener Aufklapp-Mechanismus nur, wenn es wirklich einen Koerper gibt, den er ein-/ausblendet
    const native = el.querySelector(":scope > .collapser-head, :scope > h3.collapser, :scope > .me-head, :scope > .tl-head");
    if (native && el.querySelector(":scope > .collapse-body, :scope > .me-body, :scope > .tl-body")) return { head: native, native: true };
    if (native) return { head: native, native: false };
    const h = el.querySelector(":scope > .status-head, :scope > .stats-head, :scope > .hd, :scope > .v8-hd, :scope > h2, :scope > h3, :scope > .panel-head");
    return h ? { head: h, native: false } : null;
  }
  const isOpen = (el, info) => info.native
    ? !(info.head.classList.contains("collapsed") || el.classList.contains("me-closed") || el.classList.contains("tl-closed"))
    : !el.classList.contains("uiv-closed");
  function setOpen(el, info, open) {
    if (isOpen(el, info) === open) return;
    if (info.native) info.head.click();
    else el.classList.toggle("uiv-closed", !open);
  }

  function accSetup(tc) {
    const tab = tc.dataset.tab;
    if (tab !== "overview") return; // Reiter Analyse ist kein Widget-Reiter (Marty 22.12.2026), siehe anaOpen
    tc.classList.add("uiv-acc-on");
    const saved = (ls.get("ui.vorschau.open." + tab, "") || "").split(",").filter(Boolean);
    const first = !ls.get("ui.vorschau.open." + tab, "");
    let firstOpen = 0;
    [...tc.children].forEach((el) => {
      if (ACC_KEEP(el) || el.dataset.uivAcc) return;
      const info = headOf(el);
      if (!info) return;
      el.dataset.uivAcc = "1";
      const key = el.id || (info.head.textContent || "").replace(/\s+/g, " ").trim().slice(0, 24);
      el.dataset.uivKey = key;
      el.classList.add("uiv-acc");
      if (!info.native) info.head.classList.add("uiv-acc-head");
      // Erster Start: die ersten zwei eigenen Abschnitte offen, die vorhandenen Aufklapp-Bloecke wie bisher
      const wantOpen = first ? (!info.native && firstOpen++ < 2) : saved.indexOf(key) >= 0;
      if (!info.native || !first) setOpen(el, info, wantOpen);
      info.head.addEventListener("click", (e) => {
        const ctl = e.target.closest("button, a, input, select, label");
        if (ctl && ctl !== info.head) return;          // Knoepfe im Kopf (Zeitraum, ?, Vollbild) behalten ihre Wirkung
        if (!info.native) el.classList.toggle("uiv-closed");
        tc.uivLast = el;                                 // sofort merken: das Nachmessen darf ihn nicht zuklappen
        accOrder[tab] = (accOrder[tab] || []).filter((x) => x !== el).concat([el]);
        markTiles(tc);                                   // Kachel sofort aufloesen, kein kurzes Zucken
        requestAnimationFrame(() => requestAnimationFrame(() => accAfter(tc, el)));
      });
    });
    if (first) accSave(tc);
    accFit(tc, tc.uivLast || null);
    // Inhalt, der spaeter nachlaedt (Diagramme, Listen), darf das Passen nicht kaputt machen
    if (!tc.dataset.uivRo && window.ResizeObserver) {
      tc.dataset.uivRo = "1";
      let t0 = 0;
      const ro = new ResizeObserver(() => {
        if (t0) return;
        t0 = requestAnimationFrame(() => {
          t0 = 0;
          if (!tc.offsetParent) return;
          accFit(tc, tc.uivLast || null);
        });
      });
      [...tc.children].forEach((el) => { if (el.dataset.uivAcc) ro.observe(el); });
    }
  }
  // Zugeklappte Abschnitte als Kacheln (3 je Zeile) - so bleibt alles auf einen Blick sichtbar
  function markTiles(tc) {
    [...tc.children].forEach((el) => { if (el.dataset.uivAcc) el.classList.toggle("uiv-tile", !isOpen(el, headOf(el))); });
  }
  function accSave(tc) {
    const keys = [...tc.children].filter((el) => el.dataset.uivAcc && isOpen(el, headOf(el))).map((el) => el.dataset.uivKey);
    ls.set("ui.vorschau.open." + tc.dataset.tab, keys.join(",") || "-");
  }
  function accAfter(tc, el) {
    const info = headOf(el);
    if (info && isOpen(el, info) && el.id === "v8-mtab") splitTable();
    accFit(tc, el);
    accSave(tc);
    fire();
  }
  // Passt es nicht, zuerst die am laengsten offenen anderen Abschnitte zuklappen
  function accFit(tc, keep) {
    if (!tc.classList.contains("uiv-acc-on")) return; // nur Reiter mit Aufklapp-Uebersicht, nicht Analyse
    markTiles(tc);
    if (tc.clientHeight < 100) return;
    if (!keep || keep.id !== "v8-target") tc.style.setProperty("--uiv-tgt", Math.max(240, tc.clientHeight - 120) + "px");
    const openEls = () => [...tc.children].filter((el) => el.dataset.uivAcc && el !== keep && isOpen(el, headOf(el)));
    const order = accOrder[tc.dataset.tab] || [];
    const all = [...tc.children];
    // Reihenfolge beim Zuklappen: zuerst, was du in dieser Sitzung nicht selbst geoeffnet hast
    // (vorhandene Aufklapp-Bloecke vor den Uebersichts-Abschnitten, untere vor oberen),
    // dann das am laengsten offene.
    const rank = (el) => {
      const o = order.indexOf(el);
      if (o >= 0) return 1000 + o;
      return (headOf(el).native ? 0 : 500) + (all.length - all.indexOf(el));
    };
    let guard = 20;
    while (tc.scrollHeight > tc.clientHeight + 2 && guard-- > 0) {
      const cand = openEls().sort((a, b) => rank(a) - rank(b));
      if (!cand.length) break;
      setOpen(cand[0], headOf(cand[0]), false);
      markTiles(tc);
    }
    // Zielscheibe: so gross, wie neben den zugeklappten Zeilen Platz ist
    const tg = $("v8-target");
    if (tg && tg.parentElement === tc && !tg.classList.contains("uiv-closed")) {
      const over = tc.scrollHeight - tc.clientHeight;
      const cur = parseFloat(getComputedStyle(tc).getPropertyValue("--uiv-tgt")) || 520;
      if (over > 2) tc.style.setProperty("--uiv-tgt", Math.max(220, cur - over - 4) + "px");
    }
  }
  function splitTable() {
    const bd = document.querySelector("#v8-mtab .bd");
    if (!bd || bd.querySelector(":scope > .uiv-split")) return;
    const t1 = bd.querySelector(":scope > table.v8-tbl");
    // 29.12.2026: Die Motiv-Tabelle hat seit analyse_flaeche.js feste Spalten (rund 460 px); zwei nebeneinander
    // brauchen 960 px (vorher 700).
    if (!t1 || !t1.tBodies[0] || bd.clientWidth < 960) return;
    const rows = [...t1.tBodies[0].rows];
    if (rows.length < 15) return;
    const t2 = t1.cloneNode(false);
    t2.appendChild(t1.tHead.cloneNode(true));
    const b2 = document.createElement("tbody");
    t2.appendChild(b2);
    rows.slice(Math.ceil(rows.length / 2)).forEach((r) => b2.appendChild(r));
    const w = document.createElement("div");
    w.className = "uiv-split";
    bd.insertBefore(w, t1);
    w.append(t1, t2);
  }

  // ------------------------------------------------------------------ Paket: Dialog in Reitern / lesbarer
  const GEN_TABS = [
    { name: "Quelle", ids: ["gen-mode", "gen-found-wrap", "gen-skip-wrap", "gen-user", "gen-name",
                            "gen-perf-label", "gen-rated", "gen-games", "gen-minmoves"], split: 5 },
    { name: "Analyse", ids: ["gen-depth", "gen-depths", "pgp-dlg"], split: 2 },
    { name: "Erweitert", ids: ["gen-engine", "gen-quiet-box"], split: 1 },
  ];
  function groupFor(id) {
    let el = $(id);
    if (!el) return null;
    if (id === "gen-perf-label") {
      const box = el.nextElementSibling;
      return [el].concat(box && box.classList.contains("gen-perf") ? [box] : []);
    }
    if (el.tagName === "INPUT" && el.type === "checkbox" && el.closest("label")) el = el.closest("label");
    const parts = [el];
    const prev = el.previousElementSibling;
    if (prev && prev.classList.contains("field-label") && prev.id !== "gen-perf-label") parts.unshift(prev);
    let next = el.nextElementSibling;
    while (next && next.classList.contains("gen-hint") && !next.id) { parts.push(next); next = next.nextElementSibling; }
    return parts;
  }
  function buildGen() {
    const modal = document.querySelector("#gen-overlay .modal");
    if (!modal || modal.classList.contains("uiv-gen") || !$("pgp-dlg") || !$("gen-start")) return;
    const foot = modal.querySelector(".gen-foot");
    const tabs = document.createElement("div");
    tabs.className = "shadow-switch uiv-gen-tabs";
    const body = document.createElement("div");
    body.className = "uiv-gen-body";
    const panes = GEN_TABS.map((t, i) => {
      const pane = document.createElement("section");
      pane.className = "uiv-gen-pane";
      pane.dataset.i = String(i);
      const c1 = document.createElement("div"), c2 = document.createElement("div");
      c1.className = c2.className = "uiv-col";
      pane.append(c1, c2);
      t.ids.forEach((id, k) => {
        const parts = groupFor(id);
        if (!parts) return;
        const g = document.createElement("div");
        g.className = "uiv-g";
        (k < t.split ? c1 : c2).appendChild(g);
        parts.forEach((p) => g.appendChild(p));
      });
      body.appendChild(pane);
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t.name;
      b.dataset.i = String(i);
      b.addEventListener("click", () => showGen(i));
      tabs.appendChild(b);
      return pane;
    });
    modal.querySelectorAll(".gen-cols .gen-col > *").forEach((el) => panes[1].lastElementChild.appendChild(el));
    const anchor = modal.querySelector(".gen-cols") || foot;
    modal.insertBefore(tabs, anchor);
    modal.insertBefore(body, anchor);
    modal.classList.add("uiv-gen");
    showGen(parseInt(ls.get("ui.vorschau.genTab", "0"), 10) || 0);
    new MutationObserver(() => {
      const hl = body.querySelector(".tour-hl");
      const pane = hl && hl.closest(".uiv-gen-pane");
      if (pane && pane.hidden) showGen(Number(pane.dataset.i));
    }).observe(body, { attributes: true, subtree: true, attributeFilter: ["class"] });
  }
  function showGen(i) {
    const modal = document.querySelector("#gen-overlay .modal.uiv-gen");
    if (!modal) return;
    modal.querySelectorAll(".uiv-gen-pane").forEach((p) => { p.hidden = Number(p.dataset.i) !== i; });
    modal.querySelectorAll(".uiv-gen-tabs button").forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i));
    ls.set("ui.vorschau.genTab", String(i));
  }
  function genHints() {
    const modal = document.querySelector("#gen-overlay .modal");
    if (!modal) return;
    modal.querySelectorAll(".gen-hint:not([id])").forEach((p) => {
      if (p.dataset.uivHelp || p.textContent.trim().length <= 60) return;
      let target = p.previousElementSibling;
      while (target && target.classList.contains("gen-hint")) target = target.previousElementSibling;
      if (!target) return;
      p.dataset.uivHelp = "1";
      p.classList.add("uiv-hint-off");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "help-btn uiv-help";
      b.textContent = "?";
      b.title = p.textContent.replace(/\s+/g, " ").trim();
      b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); p.classList.toggle("uiv-hint-off"); });
      if (target.tagName === "LABEL") target.appendChild(b);
      else target.insertAdjacentElement("afterend", b);
    });
  }

  // ------------------------------------------------------------------ Paket: Chips
  const SRC_RE = /^(Meisterpartie|Meister( vs\.? Meister)?|Super-?GM|Masters?)$/i;
  function fixChips() {
    const box = $("theme-chips");
    if (!box) return;
    const chips = [...box.querySelectorAll(":scope > .chip:not(.uiv-more)")];
    chips.forEach((c) => c.classList.remove("uiv-off"));
    let more = box.querySelector(".uiv-more");
    if (more) more.remove();
    if (box.scrollWidth <= box.clientWidth + 1) return;
    const normal = chips.filter((c) => !SRC_RE.test(c.textContent.trim()));
    more = document.createElement("span");
    more.className = "chip uiv-more";
    const src = chips.find((c) => SRC_RE.test(c.textContent.trim()));
    box.insertBefore(more, src || null);
    const hidden = [];
    for (let k = normal.length - 1; k > 0 && box.scrollWidth > box.clientWidth + 1; k--) {
      normal[k].classList.add("uiv-off");
      hidden.unshift(normal[k].textContent.trim());
      more.textContent = "+" + hidden.length;
      more.title = hidden.join(", ");
    }
    if (!hidden.length) more.remove();
  }

  // ------------------------------------------------------------------ Paket: Nachrichten
  function fixMessages() {
    ["messages", "msg-events"].forEach((id) => {
      const el = $(id);
      if (!el) return;
      const more = el.scrollHeight > el.clientHeight + 2 && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      el.classList.toggle("uiv-more", more);
      if (!el.dataset.uivScroll) { el.dataset.uivScroll = "1"; el.addEventListener("scroll", fixMessages, { passive: true }); }
    });
  }

  // ------------------------------------------------------------------ Paket: Titelblock
  function fixBrand() {
    const perf = $("brand-perf"), today = $("brand-today");
    if (!perf || !today || perf.parentElement.classList.contains("uiv-brand-line")) return;
    const line = document.createElement("span");
    line.className = "uiv-brand-line";
    perf.parentElement.insertBefore(line, perf);
    line.append(perf, today);
    const sync = () => { line.title = line.textContent.replace(/\s+/g, " ").trim(); };
    new MutationObserver(sync).observe(line, { childList: true, subtree: true, characterData: true });
    sync();
    fire();
  }

  // ------------------------------------------------------------------ Paket: Schwaechen gegen normal
  const WK = {};
  async function weak(days) {
    if (!WK[days]) {
      WK[days] = fetch("/api/weakness?days=" + days).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      setTimeout(() => { delete WK[days]; }, 60000);
    }
    return WK[days];
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pts = (v) => (v >= 0 ? "+" : "\u2212") + Math.abs(Math.round(v * 100));
  let questBusy = false;
  async function wkQuests() {
    const box = $("quest-list");
    if (!box || questBusy || box.dataset.uivWk === "1") return;
    const btn = document.querySelector("#period-switch button.on");
    const days = btn ? Number(btn.dataset.days || 0) : 0;
    questBusy = true;
    const d = await weak(days);
    questBusy = false;
    if (!d || !d.motifs || !d.motifs.length) return;
    const old = {};
    box.querySelectorAll(".q-row").forEach((r) => {
      const n = r.querySelector(".q-name"), dot = r.querySelector(".q-dot"), elo = r.querySelector(".q-elo");
      if (n) old[n.textContent.trim()] = { dot: dot ? dot.getAttribute("style") : "", elo: elo ? elo.outerHTML : "" };
    });
    const rows = d.motifs.filter((m) => m.n > 0).concat((d.sources || []).filter((m) => m.n > 0));
    box.dataset.uivWk = "1";
    box.innerHTML = rows.map((m, i) => {
      const o = old[m.label] || {};
      const v = on("gnwert") ? m.diff : m.shrunk, w = Math.min(100, Math.max(3, Math.abs(v) * 500));
      const lvl = m.level && m.level !== "offen" ? m.level : "";
      const tip = Math.round(m.solved * 100) + " % gel\u00f6st, normal " + Math.round(m.normal * 100) +
        " % bei gleicher Schwierigkeit \u00b7 " + (lvl || "noch nicht belastbar");
      return '<div class="q-row' + (i >= 5 ? " q-more" : "") + '" title="' + esc(tip) + '">' +
        '<i class="q-dot" style="' + esc(o.dot || "background:#8a97a6") + '"></i>' +
        '<span class="q-name">' + esc(m.label) + "</span>" +
        '<span class="q-bar"><i style="width:' + w + "%;background:" + (v < 0 ? "#d05a5a" : "#63b57e") + '"></i></span>' +
        '<span class="q-acc mono" title="Punkte gegen normal">' + pts(v) + (lvl ? (lvl === "gesichert" ? " \u25cf" : " \u25cb") : "") + "</span>" +
        '<span class="q-n mono">' + m.n + "</span>" + (o.elo || '<span class="q-elo mono">-</span>') + "</div>";
    }).join("") + messZeile(d);
  }
  // Ab so vielen Versuchen gilt ein Motiv als auswertbar (Anzeige "gnwert" unten). Die Liste "gnliste" ist seit
  // 28.12.2026 entfernt (Marty: Ampel und Bericht fest einbauen, konkurrierende Anzeigen raus); Sicherung in
  // backups/gnfest_20261228_*. Ampel und Spanne je Motiv stehen in lz_neu.js (ampelGegen, berichtGegen).
  const GN_MIN = 20;
  // Vorschau "mess": unter der Liste steht, fuer welche Motive gerade Messpuzzles kommen
  function messZeile(d) {
    if (!on("mess") || !d || !("kandidaten" in d)) return "";      // ohne das Feld: Server noch nicht neu gestartet
    const k = d.kandidaten || [], b = d.messband;
    if (!k.length || !b) return '<p class="gen-hint uiv-mess" style="margin:6px 0 0">Messpuzzles: zurzeit kein Kandidat.</p>';
    return '<p class="gen-hint uiv-mess" style="margin:6px 0 0" title="' + esc(k.map((x) => x.label + ": " + x.grund + ", " + x.n + " Versuche").join(" \u00b7 ")) +
      '">Messpuzzles im Fokus (etwa jedes f\u00fcnfte) f\u00fcr: ' + esc(k.map((x) => x.label).join(", ")) + " \u00b7 Wertung " + b[0] + "\u2013" + b[1] + "</p>";
  }
  // Motiv-Fenster (Klick auf ein Motiv): Feld "Schwaeche" zeigt ebenfalls die Punkte gegen normal
  async function wkModal(bg) {
    const tok = bg && bg.dataset ? bg.dataset.tok : "";
    if (!tok) return;
    const kpi = [...bg.querySelectorAll(".v8-kpi")].find((k) => k.firstElementChild && /^Schw\u00e4che$/.test(k.firstElementChild.textContent.trim()));
    const pill = kpi && kpi.querySelector(".v8-pill");
    if (!pill) return;
    const b = document.querySelector("#v8-period button.on");
    const d = await weak(b ? Number(b.dataset.d || 0) : 14);
    if (!d || !d.motifs || !d.motifs.length || !pill.isConnected) return;
    const m = d.motifs.find((x) => x.token === tok);
    kpi.firstElementChild.textContent = "Gegen normal";
    if (!m || !m.n) { pill.textContent = "\u2013"; pill.className = "v8-pill s0"; return; }
    pill.textContent = pts(on("gnwert") ? m.diff : m.shrunk) + (m.level === "gesichert" ? " \u25cf" : (m.level === "hinweis" ? " \u25cb" : ""));
    pill.className = "v8-pill " + (m.diff < 0 && m.level === "gesichert" ? "s2" : (m.diff < 0 && m.level === "hinweis" ? "s1" : "s0"));
    kpi.title = Math.round(m.solved * 100) + " % gel\u00f6st, normal " + Math.round(m.normal * 100) + " % bei gleicher Schwierigkeit \u00b7 " +
      m.n + " Versuche \u00b7 " + (m.level !== "offen" ? m.level : "noch nicht belastbar");
  }
  let tableBusy = false;
  async function wkTable() {
    const bd = document.querySelector("#v8-mtab .bd");
    const t = bd && bd.querySelector("table.v8-tbl");
    if (!t || tableBusy || bd.dataset.uivWk === "1") return;
    const b = document.querySelector("#v8-period button.on");
    const days = b ? Number(b.dataset.d || 0) : 14;
    tableBusy = true;
    const d = await weak(days);
    tableBusy = false;
    if (!d || !d.motifs || !d.motifs.length) return;
    const map = {};
    d.motifs.forEach((m) => { map[m.token] = m; });
    bd.dataset.uivWk = "1";
    bd.querySelectorAll("thead th.l").forEach((th) => { th.textContent = "gegen normal"; th.title = "Punkte gegen deinen Normalwert bei gleicher Schwierigkeit"; });
    const gk = on("gnwert") ? "diff" : "shrunk";   // Vorschau "gnwert": derselbe Wert wie Langzeit -> Gegen normal
    const rows = [...bd.querySelectorAll("tr.v8-trow")];
    rows.forEach((r) => {
      const m = map[r.dataset.t], pill = r.querySelector(".v8-pill");
      if (!pill) return;
      if (!m || !m.n) { pill.textContent = "\u2013"; pill.className = "v8-pill s0"; return; }
      pill.textContent = pts(m[gk]);
      pill.style.opacity = gk === "diff" && m.n < GN_MIN ? ".55" : "";
      pill.className = "v8-pill " + (m.diff < 0 && m.level === "gesichert" ? "s2" : (m.diff < 0 && m.level === "hinweis" ? "s1" : "s0"));
      pill.title = "gegen normal " + (m.diff * 100).toFixed(1) + " Punkte (ged\u00e4mpft " + (m.shrunk * 100).toFixed(1) + "), " +
        m.n + " Versuche, z " + m.z.toFixed(2) + (m.level !== "offen" ? ", " + m.level : "");
    });
    const tb = rows.length && rows[0].parentNode;
    if (tb) rows.sort((a, c) => ((map[a.dataset.t] || {})[gk] || 0) - ((map[c.dataset.t] || {})[gk] || 0)).forEach((r) => tb.appendChild(r));
    if (on("acc")) splitTable();
  }
  function watchWk() {
    if (!document.body.dataset.uivWkM) {
      document.body.dataset.uivWkM = "1";
      new MutationObserver((ms) => ms.forEach((mu) => mu.addedNodes.forEach((n) => {
        if (n.nodeType === 1 && n.classList.contains("v8-mbg")) wkModal(n);
      }))).observe(document.body, { childList: true });
    }
    const box = $("quest-list");
    if (box && !box.dataset.uivObs) {
      box.dataset.uivObs = "1";
      new MutationObserver(() => { if (box.dataset.uivWk === "1" && box.querySelector(".q-row .q-acc:not([title])")) box.dataset.uivWk = ""; if (box.dataset.uivWk !== "1") wkQuests(); })
        .observe(box, { childList: true });
      wkQuests();
    }
    const bd = document.querySelector("#v8-mtab .bd");
    if (bd && !bd.dataset.uivObs) {
      bd.dataset.uivObs = "1";
      new MutationObserver(() => { if (!bd.querySelector(".v8-pill[title^='gegen normal']") && bd.querySelector("table")) { bd.dataset.uivWk = ""; wkTable(); } })
        .observe(bd, { childList: true });
      wkTable();
    }
  }

  // ------------------------------------------------------------------ Schaltpult
  function panel() {
    addStyle("uiv-panel-css", PANEL_CSS);
    let p = $("uiv-panel");
    if (p) return p;
    p = document.createElement("div");
    p.id = "uiv-panel";
    p.hidden = true;
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", "UI-Vorschau");
    p.innerHTML = '<header><b>UI-Vorschau</b><span class="gen-hint">wirkt nach Neuladen</span>' +
      '<button type="button" class="ghost-btn small" id="uiv-close">\u00d7</button></header>' +
      '<div class="uiv-list">' + PKG.map((k) =>
        '<label><input type="checkbox" data-k="' + k.id + '"' + (on(k.id) ? " checked" : "") + '><span><b>' + esc(k.name) + "</b></span>" +
        "<small>" + esc(k.what) + "</small></label>").join("") + "</div>" +
      '<footer><button type="button" class="ghost-btn small" id="uiv-all">Alle an</button>' +
      '<button type="button" class="ghost-btn small" id="uiv-none">Alle aus</button>' +
      '<span style="flex:1"></span><button type="button" class="primary-btn small" id="uiv-reload">Neu laden</button></footer>';
    document.body.appendChild(p);
    let dirty = false;
    p.querySelectorAll("input[data-k]").forEach((cb) => cb.addEventListener("change", () => {
      ls.set("ui.vorschau." + cb.dataset.k, cb.checked ? "1" : "0");
      dirty = true;
    }));
    const all = (v) => p.querySelectorAll("input[data-k]").forEach((cb) => { if (cb.checked !== v) { cb.checked = v; cb.dispatchEvent(new Event("change")); } });
    $("uiv-all").addEventListener("click", () => all(true));
    $("uiv-none").addEventListener("click", () => all(false));
    $("uiv-reload").addEventListener("click", () => location.reload());
    $("uiv-close").addEventListener("click", () => { p.hidden = true; ls.set("ui.vorschau.panel", "0"); if (dirty) location.reload(); });
    return p;
  }
  function openPanel() { panel().hidden = false; ls.set("ui.vorschau.panel", "1"); }
  function badge() {
    const n = PKG.filter((k) => on(k.id)).length;
    let b = $("uiv-badge");
    if (!n) { if (b) b.remove(); return; }
    addStyle("uiv-panel-css", PANEL_CSS);
    if (!b) {
      b = document.createElement("span");
      b.id = "uiv-badge";
      b.title = "UI-Vorschau: aktive Pakete ansehen oder abschalten";
      b.addEventListener("click", openPanel);
      document.body.appendChild(b);
    }
    b.textContent = "Vorschau: " + n + " an";
  }
  function mountDevButton() {
    if ($("uiv-open")) return;
    const dev = document.querySelector("#settings-overlay .set-dev");
    if (!dev) return;
    const b = document.createElement("button");
    b.type = "button";
    b.id = "uiv-open";
    b.className = "ghost-btn small";
    b.title = "Aenderungen aus der UI-Pruefung einzeln an- und abschalten. Kurzbefehl: Strg+Alt+U.";
    b.textContent = "UI-Vorschau (Dev)";
    b.addEventListener("click", openPanel);
    dev.insertBefore(b, dev.firstChild);
  }

  // ------------------------------------------------------------------ Reiter Analyse: immer offen
  // Marty 22.12.2026: Der Reiter Analyse verhaelt sich nicht wie ein Widget (nur Status und Langzeitauswertung).
  // Keine Kacheln, nichts klappt zu: eingeklappte Abschnitte werden einmal geoeffnet (dabei laden sie ihre
  // Daten), danach haelt die Stilregel sie offen.
  const ANA_OFFEN_CSS = '#analysis-normal>.tab-content[data-tab="analyse"]>.collapsible>.hidden{display:block!important}' +
    '#analysis-normal>.tab-content[data-tab="analyse"] .collapser{cursor:default}' +
    '#analysis-normal>.tab-content[data-tab="analyse"] .collapser .collapse-icon{display:none!important}';
  function anaOpen() {
    addStyle("uiv-css-anaoffen", ANA_OFFEN_CSS);
    const tc = document.querySelector('#analysis-normal > .tab-content[data-tab="analyse"]');
    if (!tc || !tc.offsetParent) return;
    tc.querySelectorAll(":scope > .collapsible > .collapser.collapsed").forEach((h) => { if (h.offsetParent) h.click(); });
  }

  // ------------------------------------------------------------------ Start
  Object.keys(CSS).forEach((k) => { if (on(k)) addStyle("uiv-css-" + k, CSS[k]); });
  function tick() {
    mountDevButton();
    badge();
    anaOpen();
    if (on("acc")) document.querySelectorAll("#analysis-normal > .tab-content").forEach(accSetup);
    if (on("gen")) buildGen();
    if (on("genread")) genHints();
    if (on("chips")) fixChips();
    if (on("msgs")) fixMessages();
    if (on("header")) fixBrand();
    if (on("wk")) watchWk();
  }
  onUi(tick);
  if (on("chips")) {
    const cb = $("theme-chips");
    if (cb) new MutationObserver(() => requestAnimationFrame(fixChips)).observe(cb, { childList: true });
    window.addEventListener("resize", () => requestAnimationFrame(fixChips));
  }
  if (on("msgs")) ["messages", "msg-events"].forEach((id) => { const el = $(id); if (el) new MutationObserver(fixMessages).observe(el, { childList: true }); });
  if (on("acc")) {
    window.addEventListener("resize", () => requestAnimationFrame(() =>
      document.querySelectorAll("#analysis-normal > .tab-content").forEach((tc) => { if (tc.offsetParent) accFit(tc, tc.uivLast || null); })));
    document.addEventListener("click", (e) => {
      const tb = e.target.closest(".tab-btn");
      if (tb) setTimeout(() => document.querySelectorAll("#analysis-normal > .tab-content").forEach((tc) => { if (tc.offsetParent) { accSetup(tc); accFit(tc, tc.uivLast || null); } }), 400);
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.altKey && (e.key === "u" || e.key === "U")) { e.preventDefault(); const p = panel(); if (p.hidden) openPanel(); else p.hidden = true; }
  });
  if (ls.get("ui.vorschau.panel", "0") === "1") setTimeout(openPanel, 300);
  window.PTUiVorschau = { open: openPanel, tick: tick };
})();
