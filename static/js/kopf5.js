/* Puzzletrainer - Kopfleiste K5 (28.12.2026)
 * ---------------------------------------------------------------
 * Vorschau-Schalter "kopf5" im Schaltpult (Strg+Alt+U; localStorage ui.vorschau.kopf5 = "1"), wirkt nach dem Neuladen.
 * Titelblock oben links, Entscheidung Marty 28.12.: klein, kein Rahmen, Schrift Inter.
 *   - Rangzeile und Performance-Zeile in Inter 12,5 px statt JetBrains Mono 10 bis 11,5 px, Zahlen gleich breit.
 *   - Performance nur noch als kleines Wappen, Wort und Zahl: der Stufenname hinter der Zahl entfaellt.
 *   - Von "heute 3/6 . +3 Elo" bleibt nur "3/6" (seit 29.12.2026, vorher "heute 3/6"); kein Punkt davor.
 * Aendert nur die Anzeige: app.js fuellt #brand-perf und #brand-today wie bisher, dieses Skript kuerzt den Text danach.
 * Liest und speichert nichts. Zuruecknehmen: Schalter aus. Ausbauen: Skript-Zeile in index.html, Eintrag "kopf5" in
 * ui_vorschau.js und diese Datei entfernen.
 */
(function () {
  "use strict";
  if (window.__kopf5) return;
  try { if (localStorage.getItem("ui.vorschau.kopf5") !== "1") return; } catch (_) { return; }
  window.__kopf5 = { version: 1 };

  var F = 'font-family:"Inter",system-ui,sans-serif!important;font-size:12.5px!important;font-variant-numeric:tabular-nums;letter-spacing:0!important';
  var st = document.createElement("style");
  st.id = "kopf5-css";
  st.textContent = [
    "body.kopf5 .brand .brand-rank,body.kopf5 .brand .brand-rank .brand-next,body.kopf5 .brand #brand-perf,body.kopf5 .brand #brand-perf b,body.kopf5 .brand #brand-today{" + F + "}",
    "body.kopf5 .brand .brand-rank .brand-next{color:var(--muted);font-weight:400}",
    "body.kopf5 .brand #brand-perf{gap:6px}",
    "body.kopf5 .brand #brand-perf .mini-emblem,body.kopf5 .brand #brand-perf .mini-emblem svg{width:17px!important;height:17px!important}",
    "body.kopf5 .brand #brand-today{color:var(--muted)}",
    // 29.12.2026 (Marty im Board): kein Punkt vor der Tageszahl
    "body.kopf5 .brand .uiv-brand-line>#brand-today::before{content:none!important}"
  ].join("\n");
  document.head.appendChild(st);

  // Performance: Wappen, Wort, Zahl. Der Stufenname steht als Text hinter dem <b> und wird geleert.
  function perf() {
    var p = document.getElementById("brand-perf"), b = p && p.querySelector("b");
    if (!b) return;
    for (var n = b.nextSibling; n; n = n.nextSibling) if (n.nodeType === 3 && n.textContent.trim()) n.textContent = "";
  }
  // Heute: "heute 3/6 . +3 Elo" -> "3/6" (29.12.2026, Marty im Board: ohne "heute" und ohne Punkt davor,
  // "so uebernehmen und fest als neuer Stand"). Die Bedeutung steht im Tooltip.
  function heute() {
    var t = document.getElementById("brand-today");
    if (!t) return;
    var m = /^(?:heute\s+)?(\d+\/\d+)/.exec(t.textContent || "");
    if (m && t.textContent !== m[1]) t.textContent = m[1];
    if (m && t.title !== "Heute gel\u00f6st von versucht") t.title = "Heute gel\u00f6st von versucht";
  }
  function watch(id, fn) {
    var e = document.getElementById(id);
    if (!e) return;
    new MutationObserver(fn).observe(e, { childList: true, characterData: true, subtree: true });
    fn();
  }
  function start() {
    document.body.classList.add("kopf5");
    watch("brand-perf", perf);
    watch("brand-today", heute);
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
