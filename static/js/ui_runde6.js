/* ui_runde6.js - Runde vom 22.12.2026
 *
 * 1. Knoepfe: "Loesung zeigen", "Analysieren" und "Naechstes Puzzle" stehen rechts in der Zeile
 *    ueber dem Brett (bei schmalem Brett weiter darunter). Test und Pruefung stehen in der Kopfleiste.
 * 2. Schalter "Auto": nach dem Loesen kommt das naechste Puzzle von selbst. Dann gibt es statt
 *    "Analysieren" den Knopf "Analysiere letztes Puzzle" (app.js: window.__ptAnaLast).
 * 3. "Partien analysieren": gleiche Gruppen-Kaesten und kleine Zeilen wie "Darstellung & Ton".
 * 4. (22.12. nachts) Zahnrad, Stern und Lampe mittig; Titelblock oben links; Kamin-Feuer lebendiger.
 * 5. Vorschau-Schalter "knopf": Knoepfe wieder unter dem Brett, gleich gross, in der Reihenfolge
 *    Weiter (auch Enter) / Loesung zeigen / Analysieren / Schalter "Automatisch naechstes Puzzle".
 * Die vorhandenen Knoepfe und Felder werden nur umgehaengt (IDs und Handler bleiben).
 */
(function () {
  "use strict";
  if (window.__uiRunde6) return;
  window.__uiRunde6 = true;
  var $ = function (id) { return document.getElementById(id); };
  var ls = function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } };
  var lsSet = function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} };
  var mk = function (tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  var GRUPPE = 460;                   // Kastenbreite im Dialog
  var SW = "appearance:none;-webkit-appearance:none;flex:none;position:relative;margin:0;width:30px;height:16px;border-radius:999px;cursor:pointer;background:var(--panel-2);border:1px solid var(--line)";
  var G = "html.r4-gen-on #gen-overlay.r6g .modal";
  var K = "body.r6-knopf #r6-acts";

  var css = document.createElement("style");
  css.id = "ui-runde6-css";
  css.textContent = [
    /* ---- Knoepfe am Brett */
    "#r6-acts{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto;height:28px}",
    "#r6-acts button{width:auto;height:24px;min-height:0;margin:0;padding:0 10px;font-size:12px;line-height:1;white-space:nowrap}",
    "#r6-acts #next-btn{height:28px;padding:0 12px;font-size:12.5px}",
    ".r6-auto{display:flex;align-items:center;gap:6px;margin:0;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);cursor:pointer;white-space:nowrap}",
    ".r6-auto input{" + SW + "}",
    ".r6-auto input::before{content:'';position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:var(--muted)}",
    ".r6-auto input:checked{background:var(--brass);border-color:var(--brass)}.r6-auto input:checked::before{transform:translateX(14px);background:#1c150b}",
    "body.r6-auto-on #r6-acts #next-btn,body.r6-auto-on #r6-acts #ana-btn,body:not(.r6-auto-on) #r6-last,#r6-last[hidden]{display:none}",
    "#r6-acts .ana-ctl{display:none}#r6-acts.ana-on .ana-ctl{display:inline-flex;align-items:center;gap:6px}#r6-acts.ana-on>:not(.ana-ctl){display:none}",
    "body:not(.r6-top) .action-row>.btn-row{display:none}body:not(.r6-top) #r6-acts{margin-left:0;flex-wrap:wrap;height:auto}",
    ".pz-ana.ana-last .analysis-title::after{content:' \\00b7  letztes Puzzle';color:var(--brass)}",
    /* ---- Vorschau "knopf": unten, gleich gross, alte Reihenfolge */
    K + "{margin:0;gap:8px;height:auto;flex-wrap:wrap}",
    K + " button," + K + " #next-btn{box-sizing:border-box;height:28px;min-width:118px;padding:0 12px;font-size:12.5px}",
    "body.r6-knopf.r6-auto-on #r6-acts #next-btn{display:inline-block}",
    "body.r6-knopf.r6-auto-on #r6-last[hidden]{display:inline-block;opacity:.45;pointer-events:none}",
    K + " .r6-auto{margin-left:6px;font-size:12.5px;letter-spacing:0;text-transform:none;color:var(--text)}",
    ".r6-key{display:inline-block;margin-left:6px;padding:0 4px;border:1px solid currentColor;border-radius:3px;font:600 11px/15px Inter,system-ui,sans-serif;opacity:.75;vertical-align:1px}",
    /* ---- Kopfleiste: Zahnrad, Stern und Lampe mittig in ihrem Feld */
    "#db-default,#settings-btn,#b3d-lamp{display:inline-grid!important;place-items:center!important;padding:0!important;line-height:1!important;text-indent:0!important}",
    "#db-default[hidden],#settings-btn[hidden],#b3d-lamp[hidden]{display:none!important}",
    "#db-default{box-sizing:border-box;width:34px!important;min-width:34px!important}",
    "#settings-btn svg,#b3d-lamp svg{display:block;margin:0}",
    /* ---- Titelblock oben links: dritte Zeile sauber nebeneinander, Abzeichen ueberdeckt den Text nicht */
    ".brand .uiv-brand-line{display:flex!important;align-items:center;gap:10px;min-width:0;white-space:nowrap;overflow:hidden;line-height:1.3}",
    ".brand #brand-perf{display:inline-flex!important;align-items:center;gap:5px;flex:none;position:static}",
    ".brand #brand-perf .mini-emblem{position:static!important;display:inline-flex;flex:none;width:15px;height:15px;margin:0!important;transform:none!important}",
    ".brand #brand-perf .mini-emblem svg{display:block;width:15px;height:15px}",
    ".brand #brand-today{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}",
    /* ---- Kamin: Flammen wiegen sich einzeln, Glut pulsiert, Funken steigen */
    ".v8-fire .v8-fl1,.v8-fire .v8-fl2,.v8-fire .v8-fl3{transform-box:fill-box;transform-origin:50% 100%;animation:r6Flame 2.1s ease-in-out infinite alternate}",
    ".v8-fire .v8-fl1{fill:url(#r6f1)}.v8-fire .v8-fl2{fill:url(#r6f2);animation-duration:1.45s;animation-delay:-.5s}.v8-fire .v8-fl3{fill:#fff1bf;animation-duration:.95s;animation-delay:-.8s}",
    "@keyframes r6Flame{0%{transform:scale(1,.96) skewX(3deg)}30%{transform:scale(.93,1.09) skewX(-4deg)}55%{transform:scale(1.05,.98) skewX(2deg)}80%{transform:scale(.96,1.12) skewX(-2deg)}100%{transform:scale(1.02,1.02) skewX(4deg)}}",
    ".v8-fire .v8-glow{transform-box:fill-box;transform-origin:50% 70%;animation:r6Glow 2.6s ease-in-out infinite alternate}",
    "@keyframes r6Glow{0%{opacity:.65;transform:scale(.94)}100%{opacity:1;transform:scale(1.1)}}",
    ".v8-fire .r6-spark{fill:#ffd98a;opacity:0;animation:r6Spark 2.8s linear infinite}",
    "@keyframes r6Spark{0%{transform:translate(0,0);opacity:0}12%{opacity:.95}70%{opacity:.5}100%{transform:translate(var(--dx,2px),-26px);opacity:0}}",
    ".v8-fire .r6-ember{animation:r6Ember 1.7s ease-in-out infinite alternate}@keyframes r6Ember{0%{opacity:.35}100%{opacity:.9}}",
    /* ---- Test und Pruefung in der Kopfleiste */
    ".r6-measure .btn-group{display:flex;gap:6px;margin:0;padding:0;border:0}",
    ".r6-measure .btn-group button{height:28px;min-height:0;margin:0}",
    /* ---- Partien analysieren */
    G + "{width:min(1500px,calc(100vw - 32px))!important;max-width:none!important}",
    G + " .uiv-gen-body{display:flex!important;flex-wrap:wrap;align-items:flex-start;gap:14px}",
    G + " .uiv-gen-pane.r6-old{display:none!important}",
    G + " .r6-col{flex:none;width:" + GRUPPE + "px;max-width:100%;display:flex;flex-direction:column;gap:14px}",
    G + " .r6-box{box-sizing:border-box;width:100%;padding:9px 12px 10px;border:1px solid var(--line);border-radius:8px;background:color-mix(in srgb,var(--ink,#14181d) 45%,transparent)}",
    G + " .r6-lab," + G + " .r6-box>.uiv-g>div>.field-label:first-child{display:block;margin:0 0 5px;font:600 11px/1.3 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--brass)}",
    G + " .r6-box .uiv-g{display:flex!important;flex-direction:row!important;align-items:center;justify-content:space-between;gap:12px;min-height:26px;margin:0;padding:2px 0;border:0}",
    G + " .r6-box .uiv-g.r6-stack{display:block!important}",
    G + " .r6-box .uiv-g>.field-label .help-btn{margin-left:6px;vertical-align:middle}",
    G + " .r6-box .uiv-g>.field-label{margin:0;font:500 12.5px/1.35 Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none;color:var(--text)}",
    G + " .r6-box .gen-check{display:flex;flex-direction:row;align-items:center;gap:6px;width:100%;margin:0;padding:0;font-size:12.5px;line-height:1.35;color:var(--text);cursor:pointer}",
    
    G + " .r6-box .gen-check input[type=checkbox]{" + SW + ";order:9;margin-left:auto}",
    G + " .r6-box .gen-check input[type=checkbox]::before{content:'';position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:var(--muted)}",
    G + " .r6-box .gen-check input[type=checkbox]:checked{background:var(--brass);border-color:var(--brass)}",
    G + " .r6-box .gen-check input[type=checkbox]:checked::before{transform:translateX(14px);background:#1c150b}",
    G + " .r6-box select," + G + " .r6-box input[type=text]{box-sizing:border-box;flex:none;width:200px;height:24px;min-height:0;margin:0;padding:0 8px;font-size:12px;border-radius:6px}",
    G + " .r6-box select{width:240px;padding-right:22px}",
    G + " .r6-box .r6-stack input[type=text]{width:100%}",
    G + " .r6-box input[type=range]{flex:none;width:200px;height:14px;margin:0;accent-color:var(--brass)}",
    G + " .r6-box .gen-perf{display:flex;gap:4px;margin:0}",
    G + " .r6-box .gen-perf label{display:inline-flex;align-items:center;height:22px;margin:0;padding:0 9px;border:1px solid var(--line);border-radius:999px;font-size:12px;color:var(--muted);cursor:pointer}",
    G + " .r6-box .gen-perf label:has(input:checked){border-color:var(--brass);color:var(--text);background:color-mix(in srgb,var(--brass) 13%,transparent)}",
    G + " .r6-box .gen-perf input{position:absolute;opacity:0;pointer-events:none}",
    G + " .r6-box .gen-hint," + G + " .r6-box .pgp-est{margin:2px 0 4px;font-size:11px;line-height:1.4;color:var(--muted)}",
    G + " .r6-box .ghost-btn," + G + " .r6-box .r4-sf button{height:24px;min-height:0;padding:0 9px;font-size:11.5px;line-height:1;width:auto}",
    G + " .r6-box .r4-sf{margin-top:6px}",
    G + " .r6-box .pgp-dlg," + G + " .r6-box .gen-quiet{margin:0;padding:0;border:0;width:100%}",
    G + " .r6-box .pgp-dlg .field-label:not(:first-child){margin:6px 0 3px;font:500 12.5px/1.35 Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none;color:var(--text)}",
    G + " .r6-box .pgp-opt{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px}" + G + " .r6-box .pgp-dlg .pgp-opt .field-label{flex:1 1 auto;margin:0;font:500 12.5px/1.35 Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none;color:var(--text)}" + G + " .r6-box .pgp-est{flex:1 1 100%}",
    G + " .gen-foot{margin-top:14px}"
  ].join("\n");
  document.head.appendChild(css);

  /* ------------------------------------------------------------ Knoepfe am Brett */
  var acts = null, next = null, lastBtn = null, autoCb = null, autoOn = ls("sess:autoNext", "0") === "1", timer = 0, revealed = false, wasReady = false;

  function sync() {
    var A = window.__ptAnaLast, can = false;
    try { can = !!(A && A.can()); } catch (_) { can = false; }
    if (lastBtn && lastBtn.hidden === can) lastBtn.hidden = !can;
  }
  function soon() { [250, 900, 1800, 3200].forEach(function (ms) { setTimeout(sync, ms); }); }
  function place() {
    var meta = document.querySelector("#puzzle-top .puzzle-meta"), row = document.querySelector(".action-row");
    if (!acts || !meta || !row) return;
    if (acts.parentNode !== row) row.appendChild(acts);      // Knoepfe stehen unter dem Brett (Entscheidung 22.12.2026)
  }
  function setAuto(v) {
    autoOn = !!v;
    lsSet("sess:autoNext", autoOn ? "1" : "0");
    document.body.classList.toggle("r6-auto-on", autoOn);
    if (autoCb) autoCb.checked = autoOn;
    clearTimeout(timer);
    if (autoOn && next && next.classList.contains("ready")) schedule();
    sync();
  }
  // Naechstes Puzzle von selbst: kurz stehen lassen (nach "Loesung zeigen" laenger), 3D-Animationen abwarten
  function schedule() {
    clearTimeout(timer);
    if (!autoOn) return;
    timer = setTimeout(function () {
      var go = function () { if (autoOn && next.classList.contains("ready") && !next.disabled && !acts.classList.contains("ana-on")) next.click(); };
      var b = window.__board3d;
      if (b && b.isActive && b.isActive() && b.whenIdle) b.whenIdle(go); else go();
    }, revealed ? 2600 : 1100);
  }
  function build() {
    var row = document.querySelector(".action-row"), meta = document.querySelector("#puzzle-top .puzzle-meta");
    var rev = $("reveal-btn"), ana = $("ana-btn"), ctl = row && row.querySelector(".ana-ctl");
    next = $("next-btn");
    if (acts || !row || !meta || !next || !rev || !ana) return;
    acts = mk("div"); acts.id = "r6-acts";
    var lab = mk("label", "r6-auto", '<input type="checkbox" id="r6-auto"> ' + "Automatisch n\u00e4chstes Puzzle");
    lab.title = "Nach dem L\u00f6sen kommt das n\u00e4chste Puzzle von selbst";
    autoCb = lab.firstChild;
    lastBtn = mk("button", "ghost-btn", "Analysiere letztes Puzzle");
    lastBtn.type = "button"; lastBtn.id = "r6-last"; lastBtn.hidden = true;
    lastBtn.title = "Das eben gel\u00f6ste Puzzle frei weiterspielen und mit der Engine pr\u00fcfen. Die Uhr des neuen Puzzles steht solange.";
    [next, rev, ana, lastBtn, lab].forEach(function (e) { acts.appendChild(e); });
    document.body.classList.add("r6-knopf");
    next.innerHTML = 'Weiter <span class="r6-key" aria-hidden="true">\u21b5</span>';
    next.title = "N\u00e4chstes Puzzle (Enter)";
    // Enter = Weiter. Nicht in Eingabefeldern, nicht bei offenem Dialog; fremde Knoepfe behalten ihr Enter.
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) return;
      var t = e.target, tag = (t && t.tagName) || "";
      if (/^(INPUT|TEXTAREA|SELECT|A)$/.test(tag) || (t && t.isContentEditable) || t === next) return;
      if (tag === "BUTTON" && !(t.closest && t.closest("#r6-acts"))) return;
      if (document.querySelector(".overlay:not([hidden])") || !next.offsetParent || next.disabled) return;
      e.preventDefault();
      next.click();
    });
    if (ctl) acts.appendChild(ctl);
    autoCb.addEventListener("change", function () { setAuto(autoCb.checked); });
    lastBtn.addEventListener("click", function () { var A = window.__ptAnaLast; if (A) A.go(); sync(); });
    rev.addEventListener("click", function () { revealed = true; }, true);
    // "ready" am Knopf = Puzzle fertig; faellt weg = neues Puzzle da. Hier wird nur gelesen, nichts am Knopf geaendert.
    new MutationObserver(function () {
      var r = next.classList.contains("ready");
      if (r && !wasReady) { schedule(); sync(); }
      if (!r && wasReady) { revealed = false; clearTimeout(timer); soon(); }
      wasReady = r;
    }).observe(next, { attributes: true, attributeFilter: ["class"] });
    new MutationObserver(function () {
      var on = row.classList.contains("ana-on");
      if (acts.classList.contains("ana-on") !== on) acts.classList.toggle("ana-on", on);
      sync();
    }).observe(row, { attributes: true, attributeFilter: ["class"] });
    // Test und Pruefung in die Kopfleiste, hinter den Modus
    var grp = $("test-btn") && $("test-btn").closest(".btn-group"), mode = document.querySelector(".toolbar .tool-auto");
    if (grp && mode) {
      var tool = mk("div", "tool r6-measure", '<label class="tool-label">Messung</label>');
      tool.appendChild(grp);
      mode.parentNode.insertBefore(tool, mode.nextSibling);
    }
    setAuto(autoOn);
    place();
    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(place, 120); });
    setTimeout(place, 600); setTimeout(place, 2000);
    if (window.PT && window.PT.onUiChange) window.PT.onUiChange(sync);
    soon();
  }

  /* ------------------------------------------------------------ Partien analysieren */
  function genLayout() {
    var ov = $("gen-overlay"), m = ov && ov.querySelector(".modal"), body = m && m.querySelector(".uiv-gen-body");
    if (!body || body.dataset.r6) return;
    var rowOf = function (id) { var e = $(id); return e ? e.closest(".uiv-g") : null; };
    var ids = ["gen-user", "gen-name", "gen-perf-label", "gen-rated", "gen-games", "gen-minmoves", "gen-mode", "gen-found", "gen-skip", "gen-depth", "gen-depths", "gen-engine"];
    var R = {}, ok = true;
    ids.forEach(function (id) { R[id] = rowOf(id); if (!R[id]) ok = false; });
    if (!ok) return;                                   // unbekannter Aufbau: nichts anfassen
    body.dataset.r6 = "1";
    ov.classList.add("r6g");
    var old = Array.prototype.slice.call(body.querySelectorAll(".uiv-gen-pane"));
    var box = function (title, rows) {
      var b = mk("div", "r6-box");
      if (title) b.appendChild(mk("div", "r6-lab", title));
      rows.forEach(function (r) { if (r) b.appendChild(r); });
      return b;
    };
    var pgp = rowOf("pgp-dlg"), quiet = rowOf("gen-quiet-box");
    R["gen-engine"].classList.add("r6-stack");
    var boxes = [
      [box("Partien holen", [R["gen-user"], R["gen-name"], R["gen-perf-label"], R["gen-rated"], R["gen-games"], R["gen-minmoves"]])],
      [box("Auswertung", [R["gen-mode"], R["gen-found"], R["gen-skip"], R["gen-depth"], R["gen-depths"]]), pgp ? box(null, [pgp]) : null],
      [box("Stockfish", [R["gen-engine"]]), quiet ? box(null, [quiet]) : null]
    ];
    // Hilfe-Knoepfe, die ohne ihr Feld im Dialog standen, wieder an die Beschriftung haengen
    var HELP = [[/^Review/, "gen-mode"], [/^Leer lassen/, "gen-engine"], [/^1 = /, "gen-minmoves"]];
    old.forEach(function (p) {
      Array.prototype.forEach.call(p.querySelectorAll(".uiv-col > .help-btn"), function (h) {
        HELP.forEach(function (x) { var l = x[0].test(h.title || "") && R[x[1]].querySelector(".field-label"); if (l) l.appendChild(h); });
      });
    });
    var rest = [];
    old.forEach(function (p) { Array.prototype.forEach.call(p.querySelectorAll(".uiv-g"), function (r) { rest.push(r); }); });
    if (rest.length) boxes[2].push(box("Weitere", rest));
    boxes.forEach(function (list) {
      var c = mk("div", "r6-col");
      list.forEach(function (b) { if (b) c.appendChild(b); });
      body.appendChild(c);
    });
    old.forEach(function (p) { p.classList.add("r6-old"); });
  }

  /* ------------------------------------------------------------ Kamin */
  function kamin() {
    var svg = document.querySelector(".v8-fire svg");
    if (!svg || svg.getAttribute("data-r6")) return;
    svg.setAttribute("data-r6", "1");
    var NS = "http://www.w3.org/2000/svg", defs = svg.querySelector("defs"), logs = svg.querySelector("rect[transform]");
    if (!defs || !logs) return;
    defs.insertAdjacentHTML("beforeend",
      '<linearGradient id="r6f1" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff4d1a"/><stop offset=".65" stop-color="#ff8a2a"/><stop offset="1" stop-color="#ffc24d"/></linearGradient>' +
      '<linearGradient id="r6f2" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff9a2e"/><stop offset="1" stop-color="#ffe07a"/></linearGradient>');
    [[30, -5, 0], [37, 3, 0.9], [43, 6, 1.7], [34, -2, 2.3]].forEach(function (s) {
      var c = document.createElementNS(NS, "circle");
      c.setAttribute("class", "r6-spark"); c.setAttribute("cx", s[0]); c.setAttribute("cy", "40"); c.setAttribute("r", "0.9");
      c.style.setProperty("--dx", s[1] + "px"); c.style.animationDelay = "-" + s[2] + "s";
      svg.insertBefore(c, logs);
    });
    var e = document.createElementNS(NS, "ellipse");               // Glut unter den Scheiten
    e.setAttribute("class", "r6-ember"); e.setAttribute("cx", "37"); e.setAttribute("cy", "53"); e.setAttribute("rx", "13"); e.setAttribute("ry", "2.2"); e.setAttribute("fill", "#ff6a2a");
    svg.insertBefore(e, logs);
  }

  function start() {
    build();
    kamin(); [600, 2000, 5000].forEach(function (ms) { setTimeout(kamin, ms); });
    if (window.PT && window.PT.onUiChange) window.PT.onUiChange(kamin);
    if (!acts) setTimeout(build, 800);
    document.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("#gen-open")) [80, 300, 900].forEach(function (ms) { setTimeout(genLayout, ms); });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
