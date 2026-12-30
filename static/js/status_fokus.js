/* Puzzletrainer - Status: Fokus nach Deutlichkeit, mit Akzent (29.12.2026)
 * ---------------------------------------------------------------
 * Fest eingebaut, kein Schalter. Marty im Board (29.12.): "nach deutlichkeit ordnen? Nicht das layout aendern
 * eher mit akzenten arbeiten", Fassung 2 abgenommen, im Chat: "status als fertig gebaut".
 * STAND 29.12.2026: Das ist der abgenommene Stand des Reiters Status. Nicht aendern, bis Marty es ausdruecklich sagt.
 *
 * Das Fokus-Feld bleibt, wie status_analyse.js es zeichnet (eine Reihe Schildchen). Dieses Skript
 *   - ordnet die Schildchen nach Deutlichkeit: das Motiv, das am deutlichsten unter normal liegt, steht vorn
 *     (z aus /api/weakness, dieselben Werte wie Langzeit -> Gegen normal),
 *   - setzt je Schildchen einen Akzent:
 *       belegt   (Stufe Hinweis oder gesichert und unter normal): roter Rand, rote Fuellung, fett
 *       deutlich (z <= -1):                                        Messing-Rand, Messing-Fuellung, fett
 *       knapp:                                                     unveraendert
 *       kaum     (z > -0,25, praktisch auf normal):                blasser
 *   - schreibt die Zahlen in den Tooltip ("Zwischenzug: -9,0 Punkte gegen normal . 71 Versuche . deutlich").
 * Das Schildchen "wird vermessen" und das Aufleuchten nach einem geloesten Puzzle (.lit) bleiben unberuehrt.
 * Nur Anzeige: Welche Motive im Fokus stehen, bestimmt weiter der Trainer (utm.rotation_pool).
 * Liest nur GET /api/weakness, speichert nichts. Ausbauen: Skript-Zeile in index.html und diese Datei entfernen.
 */
(function () {
  "use strict";
  if (window.__statusFokus) return;
  window.__statusFokus = { version: 1 };

  var DEUTLICH = -1, KAUM = -0.25, FRISCH_MS = 120000;
  var daten = null, geholt = 0, laeuft = null;

  var st = document.createElement("style");
  st.id = "status-fokus-css";
  st.textContent =
    ".v8-fi.fk-belegt:not(.lit):not(.ms){background:color-mix(in srgb,var(--bad,#d1685f) 20%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--bad,#d1685f) 75%,transparent);font-weight:600}" +
    ".v8-fi.fk-deutlich:not(.lit):not(.ms){background:color-mix(in srgb,var(--brass,#e0a458) 16%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--brass,#e0a458) 70%,transparent);font-weight:600}" +
    ".v8-fi.fk-kaum:not(.lit):not(.ms){opacity:.55}";
  document.head.appendChild(st);

  function hole() {
    if (daten && Date.now() - geholt < FRISCH_MS) return Promise.resolve(daten);
    if (laeuft) return laeuft;
    laeuft = fetch("/api/weakness").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (d) {
        laeuft = null;
        if (d && d.motifs && d.motifs.length) {
          var m = {}; d.motifs.forEach(function (x) { m[x.token] = x; });
          daten = m; geholt = Date.now();
        }
        return daten;
      });
    return laeuft;
  }
  function stufe(m) {
    if (!m || !m.z) return "knapp";
    if ((m.level === "hinweis" || m.level === "gesichert") && m.diff < 0) return "belegt";
    if (m.z <= DEUTLICH) return "deutlich";
    if (m.z > KAUM) return "kaum";
    return "knapp";
  }
  function pkt(v) {
    var r = Math.round(v * 1000) / 10;
    return (r > 0 ? "+" : r < 0 ? "\u2212" : "\u00b1") + Math.abs(r).toFixed(1).replace(".", ",");
  }
  function ordne(box, m) {
    if (!box || !m || box.dataset.fk === "1") return;
    var chips = [].slice.call(box.querySelectorAll(".v8-fi:not(.ms)"));
    if (!chips.length) return;
    box.dataset.fk = "1";
    var z = function (c) { var x = m[c.dataset.t]; return x && x.z ? x.z : 0; };
    chips.map(function (c, i) { return { c: c, i: i, z: z(c) }; })
      .sort(function (a, b) { return a.z - b.z || a.i - b.i; })
      .forEach(function (o) {
        var x = m[o.c.dataset.t], s = stufe(x);
        o.c.classList.remove("fk-belegt", "fk-deutlich", "fk-kaum");
        if (s !== "knapp") o.c.classList.add("fk-" + s);
        if (x) {
          o.c.title = (o.c.textContent || "").trim() + ": " + pkt(x.diff) + " Punkte gegen normal \u00b7 " + Math.round(x.n) +
            " Versuche \u00b7 " + (s === "kaum" ? "kaum unter normal" : s);
        }
        box.appendChild(o.c);                     // haengt in neuer Reihenfolge hinten an; "wird vermessen" bleibt vorn
      });
  }
  function pruefe() {
    var bd = document.querySelector('#v8-wgrid [data-w="fokus"] .bd');
    if (!bd) return;
    if (!bd.__fk && window.MutationObserver) {    // status_analyse.js ersetzt den Inhalt von .bd bei jedem Neuzeichnen
      bd.__fk = new MutationObserver(function () { pruefe(); });
      bd.__fk.observe(bd, { childList: true });
    }
    var box = bd.querySelector(".v8-focus");
    if (!box || box.dataset.fk === "1") return;
    hole().then(function (m) { ordne(bd.querySelector(".v8-focus"), m); });
  }
  setInterval(pruefe, 2000);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pruefe); else pruefe();
})();
