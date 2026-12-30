/* Spirit-Widget: setzt den Geist (spirit.js) in die Widget-Leiste aus v188.js.
 *
 * - Serie zaehlt genau wie "Streak" oben im Status (app.js, Ereignis pt:attempt).
 * - Pruefung: keine Reaktion, der Stand wird danach still nachgezogen.
 * - Laeuft ein Puzzle, schaut er meist zum Brett.
 * - Eigene Poster: unten in POSTERS ergaenzen, Bilder nach static/img/spirit/ legen.
 *   Auch Stellungen gehen: { fen: "...", arrows: [["e2", "e4", "#f0b429"]], mark: ["e4", "!!"], text: "..." }
 */
(function () {
  "use strict";
  if (window.__spiritWidget) return;
  window.__spiritWidget = true;

  const POSTERS = [];

  const css = document.createElement("style");
  css.id = "spirit-css";
  css.textContent =
    '.v8-w[data-w="spirit"]{min-height:116px;padding:0;overflow:hidden;background:#20252d}' +
    '.v8-w[data-w="spirit"] .v8-wh{display:none}' +
    '.v8-w[data-w="spirit"] .bd{position:absolute;inset:0}' +
    '.v8-w[data-w="spirit"] .v8-x{z-index:2;background:rgba(20,24,29,.75);color:#fff}';
  document.head.appendChild(css);

  let ghost = null, streak = 0, pending = false;

  // Ereignis aus app.js: genau einmal je beendetem Puzzle
  window.addEventListener("pt:attempt", (e) => {
    const d = (e && e.detail) || {};
    streak = d.correct ? streak + 1 : 0;
    if (!ghost) return;
    if (d.kind === "exam") { pending = true; return; }
    pending = false;
    ghost.setSolving(false);
    ghost.result(!!d.correct, streak);
  });

  window.__spiritReal = () => { if (ghost) ghost.setStreak(streak); };   // Event-Labor: echte Serie zurueck

  function mount(bd) {
    ghost = window.Spirit.mount(bd, { watch: ".board-frame", posters: POSTERS });
    ghost.setStreak(streak);
    window.__spirit = ghost;                                         // zum Ausprobieren in der Konsole
    // Neues Puzzle: app.js schreibt das Rating neu
    const rating = document.getElementById("puzzle-rating");
    if (rating) {
      new MutationObserver(() => {
        const exam = document.getElementById("exam-bar");
        if (pending && (!exam || exam.hidden)) { pending = false; ghost.setStreak(streak); }
        ghost.setSolving(true);
      }).observe(rating, { childList: true, characterData: true, subtree: true });
      if (/\d/.test(rating.textContent)) ghost.setSolving(true);
    }
  }

  // v188 legt die Widget-Leiste kurz nach dem Laden an
  let tries = 0;
  (function wait() {
    const bd = document.querySelector('#v8-wgrid [data-w="spirit"] .bd');
    if (bd && window.Spirit) { mount(bd); return; }
    if (++tries < 150) setTimeout(wait, 200);
  })();
})();
