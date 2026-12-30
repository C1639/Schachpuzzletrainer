/*
 * Puzzletrainer v177
 *  - Bewertungsbalken neben dem Brett (Partie-Durchgang und Puzzle-Analyse)
 *  - Taktik-Legende: "Größere Ansicht" als Overlay (lesbar auch bei schmaler Analysespalte)
 *  - Rang-Ring ums Wappen in richtiger Groesse
 *  - 3D-Brett: Lade-Anzeige ohne 2D-Springer (Glow-Anpassung steckt in app.js)
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const T = (s) => (typeof window.__t === "function" ? window.__t(s) : s);

  const css = document.createElement("style");
  css.id = "v177-css";
  css.textContent = [
    // Rang-Ring: ".brand-emblem svg" (100 %) war spezifischer
    "#brand-emblem svg.brand-ring{width:calc(100% + 12px);height:calc(100% + 12px);max-width:none}",
    // Bewertungsbalken
    "#ev-bar{position:absolute;top:0;bottom:0;left:-24px;width:15px;border-radius:5px;overflow:hidden;z-index:30;",
    "background:#2b2e33;border:1px solid rgba(255,255,255,.10);box-shadow:0 2px 8px rgba(0,0,0,.35);pointer-events:auto}",
    "#ev-bar.b3d{top:6%;bottom:6%}",
    "#ev-bar[hidden]{display:none}",
    "#ev-bar i{position:absolute;left:0;right:0;bottom:0;background:#eeeae2;transition:height .45s cubic-bezier(.3,.7,.3,1)}",
    "#ev-bar.flip i{bottom:auto;top:0}",
    "#ev-bar::after{content:'';position:absolute;left:-1px;right:-1px;top:50%;height:2px;margin-top:-1px;background:var(--brass,#e0a050);opacity:.75;z-index:2}",
    "#ev-bar span{position:absolute;left:0;right:0;text-align:center;font:600 9px/1 'JetBrains Mono',monospace;",
    "letter-spacing:-.04em;bottom:4px;color:#3a3a3a;z-index:3}",
    "#ev-bar.neg span{bottom:auto;top:3px;color:#eee}",
    "#ev-bar.flip span{bottom:auto;top:3px}#ev-bar.flip.neg span{top:auto;bottom:3px}",
    "body.ui-noanim #ev-bar i{transition:none}",
    // Legende gross
    ".tl-big-btn{margin-left:auto;font-size:11px;padding:2px 8px}",
    "#tl-big{position:fixed;inset:0;z-index:960;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)}",
    "#tl-big .tl-big-box{width:min(94vw,1080px);max-height:92vh;background:var(--panel,#1b1f24);border:1px solid var(--line,#333);",
    "border-radius:10px;padding:14px 18px 12px;box-shadow:0 18px 50px rgba(0,0,0,.5);display:flex;flex-direction:column;overflow:hidden}",
    "#tl-big .tl-big-head{display:flex;align-items:center;gap:10px;margin-bottom:2px}",
    "#tl-big .tl-big-head h3{margin:0;font-size:15px}#tl-big .tl-big-head button{margin-left:auto}",
    "#tl-big #tl-chart svg{display:block;width:100%;max-height:calc(92vh - 190px)}",
    // 3D: Lade-Anzeige als ruhiger Ring statt huepfendem 2D-Springer
    "#pz-loader.pz-3d{background:transparent}",
    "#pz-loader.pz-3d .pz-knight{display:none}",
    "#pz-loader.pz-3d::before{content:'';width:40px;height:40px;border-radius:50%;border:3px solid rgba(224,160,80,.22);",
    "border-top-color:var(--brass,#e0a050);animation:pzSpin .8s linear infinite;filter:drop-shadow(0 2px 6px rgba(0,0,0,.5))}",
    "@keyframes pzSpin{to{transform:rotate(360deg)}}",
    "body.ui-noanim #pz-loader.pz-3d::before{animation:none}",
    ".b3d-glow{position:absolute;inset:0;pointer-events:none;z-index:4;opacity:0;",
    "background:radial-gradient(ellipse 60% 55% at 50% 58%,rgba(99,181,126,.42),rgba(99,181,126,.12) 55%,transparent 75%)}",
  ].join("");
  document.head.appendChild(css);

  // ================================================================== Bewertungsbalken
  let evSrc = null;
  const wpOfCp = (cp) => 1 / (1 + Math.exp(-0.00368208 * cp));
  function bar() {
    let b = $("ev-bar");
    const frame = document.querySelector(".board-frame") || ($("board") && $("board").parentElement);
    if (!frame) return null;
    if (!b || b.parentElement !== frame) {
      if (b) b.remove();
      b = document.createElement("div");
      b.id = "ev-bar"; b.hidden = true;
      b.innerHTML = "<i></i><span></span>";
      if (getComputedStyle(frame).position === "static") frame.style.position = "relative";
      frame.appendChild(b);
    }
    return b;
  }
  function setEval(v, label, src) {
    const b = bar(); if (!b) return;
    if (v == null || isNaN(v)) { if (!src || src === evSrc) { b.hidden = true; evSrc = null; } return; }
    evSrc = src;
    let flip = false;
    try { flip = window.__ground && window.__ground.state.orientation === "black"; } catch (_) { /* */ }
    b.hidden = false;
    b.classList.toggle("flip", !!flip);
    b.classList.toggle("neg", v < 0.5);
    b.querySelector("i").style.height = (Math.max(0, Math.min(1, v)) * 100).toFixed(1) + "%";
    b.querySelector("span").textContent = label;
    b.title = T("Bewertung aus Sicht von Weiß") + ": " + label;
  }
  function labelOfWp(v) {
    if (v >= 0.999) return "#"; if (v <= 0.001) return "#";
    const cp = Math.log(v / (1 - v)) / 0.00368208;
    const p = Math.abs(cp / 100);
    return p < 0.05 ? "0.0" : (p >= 10 ? Math.round(p) : p.toFixed(1));
  }
  // Partie-Durchgang (games_ui.js meldet pt:eval mit Gewinnchance Weiss 0..1)
  window.addEventListener("pt:eval", (e) => {
    const d = e.detail || {};
    if (d.v == null) { setEval(null, "", d.src); return; }
    setEval(d.v, labelOfWp(d.v), d.src || "game");
  });
  // Puzzle-Analyse: erste Engine-Zeile lesen ("+1.2", "#3", "#-2")
  function readAna() {
    const box = $("pz-ana-lines");
    if (!box) return;
    const el = box.querySelector(".ana-eval");
    if (!el) return;
    const t = el.textContent.trim();
    let v = null, lab = t.replace(/^\+/, "");
    if (/^#-/.test(t)) { v = 0; lab = "M" + t.slice(2); }
    else if (/^#/.test(t)) { v = 1; lab = "M" + t.slice(1); }
    else if (!isNaN(parseFloat(t))) { v = wpOfCp(parseFloat(t) * 100); lab = Math.abs(parseFloat(t)).toFixed(1); }
    if (v != null) setEval(v, lab, "ana");
  }
  let anaObs = null;
  window.PT.onUiChange(() => {                 // B3: statt alle 500 ms
    const box = $("pz-ana-lines");
    if (box && !anaObs) { anaObs = new MutationObserver(readAna); anaObs.observe(box, { childList: true, subtree: true }); }
    // Quelle weg -> Balken weg
    if (evSrc === "game" && !$("gm-graph")) setEval(null, "", "game");
    if (evSrc === "ana" && (!box || !box.offsetParent)) setEval(null, "", "ana");
    const evb = $("ev-bar");
    if (evb) {
      const layer = document.querySelector(".cg-wrap.b3d-hide") && document.querySelector(".board-frame .b3d-layer");
      if (layer) {
        const fr = evb.parentElement.getBoundingClientRect(), lr = layer.getBoundingClientRect();
        evb.style.left = Math.round(lr.left - fr.left + lr.width * 0.07) + "px";
        evb.classList.add("b3d");
      } else if (evb.classList.contains("b3d")) { evb.style.left = ""; evb.classList.remove("b3d"); }
    }
    if (evSrc && $("ev-bar")) {
      let flip = false;
      try { flip = window.__ground && window.__ground.state.orientation === "black"; } catch (_) { /* */ }
      $("ev-bar").classList.toggle("flip", !!flip);
    }
  });

  // ================================================================== Legende gross
  function addBigBtn() {
    const ctrl = document.querySelector("#tl-card .tl-ctrl");
    if (!ctrl || ctrl.querySelector(".tl-big-btn")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "ghost-btn small tl-big-btn";
    b.textContent = "⤢ " + T("Größere Ansicht");
    ctrl.appendChild(b);
    b.addEventListener("click", openBig);
  }
  function openBig() {
    const card = $("tl-card"), body = card && card.querySelector(".tl-body");
    if (!body || $("tl-big")) return;
    const ov = document.createElement("div");
    ov.id = "tl-big";
    ov.innerHTML = '<div class="tl-big-box"><div class="tl-big-head"><h3>' + T("Lichess Taktik-Legende") +
      '</h3><button type="button" class="ghost-btn small" id="tl-big-x">' + T("Schließen") + " ✕</button></div></div>";
    document.body.appendChild(ov);
    const btn = body.querySelector(".tl-big-btn"); if (btn) btn.hidden = true;
    ov.firstChild.appendChild(body);
    const back = () => {
      if (btn) btn.hidden = false;
      card.appendChild(body);
      ov.remove();
      document.removeEventListener("keydown", esc, true);
    };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); back(); } };
    document.addEventListener("keydown", esc, true);
    ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("#tl-big-x")) back(); });
    ov.addEventListener("mousemove", (e) => {
      const r = e.target.closest("rect[data-m]"); const tip = $("tl-tip"); if (!r || !tip) return;
      tip.textContent = r.dataset.m + " " + r.dataset.b + "–" + (+r.dataset.b + 99) + ": " + String(r.dataset.v).replace(".", ",") + " % " + T("der Puzzles");
    });
    // Karte war zu? Dann Daten jetzt laden
    if (card.classList.contains("tl-closed")) { const h = card.querySelector(".tl-head"); if (h) h.click(); }
  }
  window.PT.onUiChange(addBigBtn);             // B3: statt alle 800 ms
})();
