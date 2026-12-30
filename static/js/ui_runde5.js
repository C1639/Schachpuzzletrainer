/* UI-Runde 20.12.2026, Paket D (fest eingebaut am 22.12.2026, ohne Schalter)
 *
 *   glas  Bei 3D-Brett mit Umgebung (Minimal, Klassisch, Geist) reicht die 3D-Flaeche bis unter
 *         die rechte Spalte und die Nachrichten; Spalte, Nachrichten und die Zeilen ueber und
 *         unter dem Brett liegen als Glas darueber. Das Brett bleibt an seinem Platz und in
 *         seiner Groesse. In 2D und bei 3D ohne Umgebung aendert sich nichts.
 *
 * Diese Datei liefert die Stile und den Regler fuer die Transparenz. Die Flaeche selbst rechnet
 * board3d.js (apply_runde5.py ergaenzt dort glassRect/resizeRenderer/extents) und setzt die Klasse
 * "b3d-glass" am <body>, solange die Glas-Ansicht wirklich aktiv ist.
 *
 * Transparenz (23.12.2026, Wunsch Marty): Regler "Transparenz der Glas-Flaechen" in den Einstellungen,
 * Reiter Darstellung, Kasten 3D-Ansicht. 0 % = deckend, 30 % = bisheriger Stand (Vorgabe), 80 % = fast klar.
 * Gemerkt je Browser in localStorage "b3d.glas". Zwei Werte haengen daran:
 *   --b3d-glass     Kaesten in der Spalte und das Nachrichtenfeld   (bei 30 %: 74 % deckend)
 *   --b3d-glass-bg  Grund der Spalte, Leisten ueber/unter dem Brett (bei 30 %: 66 % deckend)
 */
(function () {
  "use strict";
  if (window.__uiRunde5) return;
  window.__uiRunde5 = true;
  var LS = "b3d.glas", VORGABE = 30, MAX = 80, SCHRITT = 5;

  var css = document.createElement("style");
  css.textContent = [
    "body.b3d-glass{--b3d-glass:74%;--b3d-glass-bg:66%}",
    /* ueber die 3D-Ebene heben (die Ebene hat z-index 1) */
    "body.b3d-glass #puzzle-top,body.b3d-glass #puzzle-bottom,body.b3d-glass #trainer-head,body.b3d-glass #trainer-turn,body.b3d-glass #splitter,body.b3d-glass #analysis-col,body.b3d-glass #messages-panel,body.b3d-glass #analysis-show{position:relative;z-index:3}",
    /* Flaechen in der Spalte durchscheinend: die Farbvariablen gelten nur hier */
    "body.b3d-glass #analysis-col,body.b3d-glass #messages-panel{--panel:color-mix(in srgb,#1b2027 var(--b3d-glass),transparent);--panel-2:color-mix(in srgb,#222933 var(--b3d-glass),transparent);--ink:color-mix(in srgb,#14181d var(--b3d-glass),transparent);border-radius:10px}",
    "body.b3d-glass #analysis-col{background:color-mix(in srgb,#14181d var(--b3d-glass-bg),transparent);-webkit-backdrop-filter:blur(16px) saturate(1.1);backdrop-filter:blur(16px) saturate(1.1)}",
    "body.b3d-glass #messages-panel{background:color-mix(in srgb,#1b2027 var(--b3d-glass),transparent)!important;-webkit-backdrop-filter:blur(14px) saturate(1.1);backdrop-filter:blur(14px) saturate(1.1)}",
    /* Reiter links (Minigames, Movetrainer ...) als eigenes Glas-Fenster; die 3D-Flaeche reicht darunter (glassRect in board3d.js) */
    "body.b3d-glass nav.trainer-rail{box-sizing:border-box;width:125px;padding:8px;border-right:0;border-radius:10px;background:color-mix(in srgb,#14181d var(--b3d-glass-bg),transparent);-webkit-backdrop-filter:blur(16px) saturate(1.1);backdrop-filter:blur(16px) saturate(1.1)}",
    ":where(body.b3d-glass nav.trainer-rail) .drill-btn{background:color-mix(in srgb,#1b2027 var(--b3d-glass),transparent)}",
    /* schmale Glasleisten ueber und unter dem Brett */
    "body.b3d-glass #puzzle-top,body.b3d-glass #puzzle-bottom{background:color-mix(in srgb,#14181d var(--b3d-glass-bg),transparent);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-radius:8px}",
    /* 29.12.2026: Innenabstand der beiden Leisten ringsum gleich (6 px). Die obere bleibt 56 px hoch (5 + 48 + 3), damit das Brett nicht wandert. */
    "body.b3d-glass #puzzle-top{padding:5px 6px 0}",
    "body.b3d-glass #puzzle-top .puzzle-meta,body.b3d-glass #puzzle-top .test-bar{width:100%!important}",
    "body.b3d-glass #puzzle-top .puzzle-meta{margin-bottom:3px}",
    "body.b3d-glass #puzzle-top .test-bar{margin:5px 0 6px}",
    "body.b3d-glass #puzzle-bottom{padding:6px;margin:10px 0 12px}",
    "body.b3d-glass #puzzle-bottom .action-row{margin-top:0;min-height:0}"
  ].join("\n");
  document.head.appendChild(css);

  // ---------------------------------------------------------------- Transparenz-Regler
  var werte = document.createElement("style");
  werte.id = "b3d-glas-werte";
  document.head.appendChild(werte);

  function lesen() {
    var v = NaN;
    try { v = parseFloat(localStorage.getItem(LS)); } catch (_) { /* privat */ }
    if (!isFinite(v)) v = VORGABE;
    return Math.max(0, Math.min(MAX, Math.round(v / SCHRITT) * SCHRITT));
  }
  // 30 % Transparenz ist genau der bisherige Stand (74 % und 66 % deckend); beide Werte laufen linear mit
  function setzen(t) {
    var flaeche = Math.max(0, 100 - t * 26 / VORGABE), grund = Math.max(0, 100 - t * 34 / VORGABE);
    werte.textContent = "body.b3d-glass{--b3d-glass:" + flaeche.toFixed(1) + "%;--b3d-glass-bg:" + grund.toFixed(1) + "%}";
  }
  setzen(lesen());

  // Zeile im Kasten "3D-Ansicht" (Einstellungen, Reiter Darstellung), unter den Schaltern der Umgebung.
  // board3d.js legt den Kasten an (#b3d-scene-box); bis dahin wird nichts eingehaengt.
  function einhaengen() {
    if (document.getElementById("b3d-glas")) return;
    var box = document.getElementById("b3d-scene-box");
    if (!box) return;
    var row = document.createElement("div");
    row.className = "sg-row"; row.id = "b3d-glas-row";
    row.title = "Wie stark die 3D-Umgebung durch die rechte Spalte, die Reiter links, die Nachrichten und die Leisten am Brett scheint. Wirkt nur in der 3D-Ansicht mit Umgebung.";
    var lab = document.createElement("label");
    lab.className = "field-label"; lab.htmlFor = "b3d-glas";
    lab.appendChild(document.createTextNode("Transparenz der Glas-Flächen "));
    var val = document.createElement("span"); val.id = "b3d-glas-val"; val.className = "mono";
    lab.appendChild(val); lab.appendChild(document.createTextNode(" %"));
    var inp = document.createElement("input");
    inp.type = "range"; inp.id = "b3d-glas"; inp.min = "0"; inp.max = String(MAX); inp.step = String(SCHRITT);
    inp.value = String(lesen()); val.textContent = inp.value;
    inp.addEventListener("input", function () {
      var t = Math.max(0, Math.min(MAX, parseFloat(inp.value) || 0));
      val.textContent = String(t); setzen(t);
      try { localStorage.setItem(LS, String(t)); } catch (_) { /* voll oder privat */ }
    });
    row.appendChild(lab); row.appendChild(inp);
    var note = document.getElementById("b3d-scene-note");
    if (note && note.parentNode === box) box.insertBefore(row, note); else box.appendChild(row);
  }
  function spaeter() { einhaengen(); setTimeout(einhaengen, 300); setTimeout(einhaengen, 1200); }
  if (window.PT && window.PT.onUiChange) window.PT.onUiChange(einhaengen);   // laeuft u. a. nach dem Klick aufs Zahnrad
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", spaeter); else spaeter();
  setTimeout(einhaengen, 3000);
  // andere Tabs desselben Browsers ziehen mit
  window.addEventListener("storage", function (e) {
    if (e.key !== LS) return;
    var t = lesen(), inp = document.getElementById("b3d-glas"), val = document.getElementById("b3d-glas-val");
    setzen(t); if (inp) inp.value = String(t); if (val) val.textContent = String(t);
  });
})();
