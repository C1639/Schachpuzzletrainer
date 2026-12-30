/* settings_gruppen.js - "Darstellung & Ton" klein und in Gruppen (22.12.2026)
 *
 * Fenster 1500 x 800 (Martys Masse aus dem Fenster-Editor). Jede Option ist eine kleine Zeile:
 * links die Bezeichnung, rechts das Bedienelement; zusammengehoerige Optionen stehen in einem
 * Kasten. Alle Kaesten sind gleich breit (GRUPPE). Es bleibt bei den drei Reitern, keine Option
 * wechselt den Reiter. Die Original-Elemente werden nur umgehaengt (IDs und Handler bleiben).
 * Steht in index.html VOR dev_edit.js, damit der Editor danach weiter alles ueberstimmen kann.
 */
(function () {
  "use strict";
  if (window.__settingsGruppen) return;
  window.__settingsGruppen = true;
  var GRUPPE = 460, BREITE = 1500, HOEHE = 800;
  var $ = function (id) { return document.getElementById(id); };

  // Einmalig: Groessen und Texte dieses Fensters aus dem Fenster-Editor sind jetzt fest eingebaut.
  // Dort entfernen (sonst zoegen die alten Einzelbreiten alles wieder gross), vorher sichern.
  (function () {
    try {
      if (localStorage.getItem("dev.edit.vor_gruppen") !== null) return;
      var r = localStorage.getItem("dev.edit.rules"), t = localStorage.getItem("dev.edit.texts");
      var mine = /^(#settings-overlay|#set-sess|#sound-vol|#b3d-|#lzx-status|#pgp-tempo)/;
      var rest = function (s) { var o = JSON.parse(s || "{}"); Object.keys(o).forEach(function (k) { if (mine.test(k)) delete o[k]; }); return JSON.stringify(o); };
      var r2 = rest(r), t2 = rest(t);
      localStorage.setItem("dev.edit.vor_gruppen", JSON.stringify({ rules: r, texts: t }));
      if (r !== null) localStorage.setItem("dev.edit.rules", r2);
      if (t !== null) localStorage.setItem("dev.edit.texts", t2);
    } catch (e) { /* ohne Speicher: nichts zu tun */ }
  })();

  var O = "#settings-overlay.sg ";
  var css = document.createElement("style");
  css.id = "settings-gruppen-css";
  css.textContent = [
    O + ".set-modal{width:min(" + BREITE + "px,calc(100vw - 32px));max-width:none;height:min(" + HOEHE + "px,calc(100vh - 32px));max-height:none}",
    O + ".set-body{padding:14px 22px 16px;flex:1 1 auto}",
    O + ".set-pane:not([hidden]){display:flex;flex-wrap:wrap;align-items:flex-start;gap:14px}",
    O + ".sg-col{flex:none;width:" + GRUPPE + "px;max-width:100%;display:flex;flex-direction:column;gap:14px}",
    // Kasten
    O + ".set-block{box-sizing:border-box;width:100%;padding:9px 12px 10px;border:1px solid var(--line);border-radius:8px;background:color-mix(in srgb,var(--ink,#14181d) 45%,transparent)}",
    O + ".set-block[hidden]{display:none}",
    O + ".set-block>.set-lab," + O + "#set-sess .set-lab{margin:0 0 5px!important;font:600 11px/1.3 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--brass);height:auto}",
    // Zeile
    O + ".set-row," + O + ".set-block .gen-check," + O + "#set-sess .so-row," + O + ".sg-row," + O + ".set-vol," + O + ".pgp-dev{display:flex;align-items:center;justify-content:space-between;gap:12px;box-sizing:border-box;width:100%;min-height:26px;margin:0;padding:2px 0;font-size:12.5px;line-height:1.35;color:var(--text);cursor:pointer}",
    O + ".set-checkrow," + O + ".set-block .gen-check{flex-direction:row-reverse}",
    O + ".sg-row .field-label," + O + ".set-vol .set-vol-lab," + O + ".pgp-dev span{margin:0!important;font:500 12.5px/1.35 Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none;color:var(--text)}",
    O + ".set-row-text b," + O + "#set-sess .so-row b{font-size:12.5px;font-weight:500}",
    O + ".set-row-text small," + O + "#set-sess .so-row small," + O + ".pgp-dev small," + O + ".gen-hint," + O + ".set-sub{font-size:11px;line-height:1.4;color:var(--muted)}",
    O + ".gen-hint{margin:1px 0 4px}" + O + ".set-sub{margin:0 0 6px}",
    // Bedienelemente: ueberall dieselbe Groesse
    O + "input[type=checkbox].set-switch{width:30px;height:16px}",
    O + "input[type=checkbox].set-switch::before{top:2px;left:2px;width:10px;height:10px}",
    O + "input[type=checkbox].set-switch:checked::before{transform:translateX(14px)}",
    O + "select," + O + "#cs-box input:not([type=checkbox]){box-sizing:border-box;flex:none;width:200px;height:24px;min-height:0;margin:0;padding:0 22px 0 8px;font-size:12px;border-radius:6px}",
    O + "#not-sel{background-color:var(--panel-2);color:var(--text);border:1px solid var(--line)}",
    O + "#sx-think," + O + "#sx-blockn{width:56px}" + O + "#sx-block{width:112px}" + O + "#set-sess .so-pair{flex:none;flex-wrap:nowrap;gap:4px}",
    O + "input[type=range]{flex:none;width:200px;height:14px;margin:0;accent-color:var(--brass)}",
    O + ".ghost-btn.small{height:24px;min-height:0;padding:0 9px;font-size:11.5px;line-height:1;margin:0;width:auto}",
    O + ".set-seg{padding:2px;border-radius:7px;gap:2px}" + O + ".set-seg button{min-height:22px;font-size:12px;border-radius:5px}",
    // Sprache, Akzentfarbe, Vorschau
    O + ".set-langs{gap:6px}" + O + ".set-lang{min-height:26px;padding:0 10px 0 7px;gap:7px;font-size:12.5px;border-width:1px;border-radius:6px}" + O + ".set-lang svg{width:18px;height:12px;border-radius:2px}",
    O + ".set-acc{gap:6px;flex-wrap:nowrap}" + O + ".set-acc button{min-height:24px;padding:0 10px 0 8px;gap:6px;font-size:12px;border-width:1px;white-space:nowrap}" + O + ".set-acc button i{width:10px;height:10px}",
    O + ".set-preview{gap:10px;margin-top:8px;padding:6px 10px;border-radius:6px;flex-wrap:nowrap}",
    O + ".set-preview .primary-btn{padding:4px 10px;font-size:12px;min-height:0;line-height:1.35}" + O + ".set-seg.mini button{min-height:20px;padding:0 8px;font-size:11.5px}",
    // Bilder im Reiter Brett: eine Groesse fuer alle drei Auswahlen (6 je Zeile)
    O + ".set-pick{gap:6px!important;padding:0}",
    O + ".set-pick>.set-opt{box-sizing:border-box;width:67px!important;min-width:0!important;padding:5px 3px 4px;gap:4px;border-width:1px;border-radius:7px;font-size:11px}",
    O + ".set-opt .nm{max-width:100%}",
    O + ".set-opt>.sw-board," + O + ".sw-frame," + O + ".sw-piece{width:30px;height:30px;border-radius:4px}" + O + ".sw-frame .sw-board{width:20px;height:20px}" + O + ".sw-piece img{width:27px;height:27px}" + O + ".sw-piece .fb{font-size:21px}",
    // Coach, Engine, Entwickler
    O + "#cs-box .cs-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0}" + O + "#cs-box [hidden]{display:none}",
    O + "#lzx-status p{margin:0 0 4px;font-size:12.5px;line-height:1.4}" + O + "#lzx-status .gen-hint{font-size:11px}" + O + "#lzx-status .mono{font-size:11px;overflow-wrap:anywhere}",
    O + ".set-dev{gap:6px}" + O + ".set-dev>.gen-hint{order:2;flex:1 1 100%;margin:2px 0 0}" + O + ".set-dev>.pgp-dev{order:3;flex:1 1 100%;display:grid;grid-template-columns:minmax(0,1fr) 120px 36px;gap:2px 10px;border-top:1px solid var(--line);padding-top:6px}",
    O + ".pgp-dev b{margin:0;min-width:0}" + O + "#pgp-tempo{width:120px;min-width:0;max-width:120px}" + O + ".pgp-dev b{font-size:12px;width:32px;text-align:right}" + O + ".pgp-dev small{grid-column:1/-1}"
  ].join("\n");
  document.head.appendChild(css);

  function mk(cls) { var d = document.createElement("div"); d.className = cls; return d; }
  function blockOf(el) { return el ? el.closest(".set-block") : null; }
  // in genau dieser Reihenfolge an den Anfang der Spalte; nur anfassen, wenn etwas falsch steht
  function putAll(col, list) {
    list.filter(Boolean).forEach(function (el, i) { if (col.children[i] !== el) col.insertBefore(el, col.children[i] || null); });
  }

  // Bloecke eines Reiters auf die festen Spalten verteilen; Unbekanntes landet in der letzten
  function cols(pane, plan) {
    var c = Array.prototype.filter.call(pane.children, function (x) { return x.classList.contains("sg-col"); });
    while (c.length < plan.length) { var n = mk("sg-col"); pane.appendChild(n); c.push(n); }
    plan.forEach(function (list, i) { putAll(c[i], list); });
    Array.prototype.slice.call(pane.children).forEach(function (x) { if (!x.classList.contains("sg-col")) c[c.length - 1].appendChild(x); });
  }
  // Eigener Kasten aus Beschriftung + Inhalt, die bisher unter "Weitere" standen
  function own(id, el) {
    if (!el) return null;
    var b = $(id);
    if (!b) {
      b = mk("set-block"); b.id = id;
      var l = el.previousElementSibling;
      if (l && l.classList.contains("field-label")) { l.classList.add("set-lab"); b.appendChild(l); }
      b.appendChild(el);
    }
    return b;
  }

  function group() {
    var ov = $("settings-overlay");
    if (!ov || !ov.dataset.enh) return;
    var p = ov.querySelectorAll(".set-pane");
    if (p.length !== 3) return;                       // unbekannter Aufbau: nichts anfassen
    if (!ov.classList.contains("sg")) ov.classList.add("sg");
    var q = function (s) { return ov.querySelector(s); };

    /* Allgemein */
    var bSound = blockOf($("sound-on")), bAnim = null;
    Array.prototype.forEach.call(p[0].querySelectorAll(".set-block"), function (b) {
      if (b !== bSound && b.id !== "set-sess" && b.querySelector(".set-row .set-switch")) bAnim = b;
    });
    cols(p[0], [[blockOf(q(".set-langs")), bSound, bAnim], [$("set-sess")]]);

    /* Brett */
    cols(p[1], [[blockOf($("frame-style")), blockOf(p[1].querySelector(".set-seg"))], [blockOf($("board-theme"))], [blockOf($("piece-set"))]]);
    Array.prototype.forEach.call(p[1].querySelectorAll(".set-opt .nm"), function (n) {
      var s = n.textContent.replace(/\s*\([^)]*\)\s*$/, "");   // "Holz (klassisch)" -> "Holz"; voller Name im Tooltip
      if (s && s !== n.textContent) n.textContent = s;
    });

    /* Darstellung */
    var idle = $("b3d-idle"), b3 = blockOf(idle), set = $("b3d-set"), scene = $("b3d-scene-box");
    var more = null;
    if (b3 && set && !set.closest(".sg-row")) {
      more = blockOf(set);
      var row = mk("sg-row"), lab = set.previousElementSibling, note = $("b3d-set-note"), last = idle.closest("label");
      if (lab && lab.classList.contains("field-label")) row.appendChild(lab);
      row.appendChild(set);
      b3.insertBefore(row, last);
      if (note) b3.insertBefore(note, last);
    }
    if (b3 && scene && scene.parentNode !== b3) {
      var l3 = scene.previousElementSibling;
      if (l3 && l3.classList.contains("field-label")) l3.classList.add("set-hidden");   // "3D-Ansicht" steht schon ueber dem Kasten
      b3.insertBefore(scene, idle.closest("label"));
      var ss = $("b3d-scene"), sl = ss && ss.previousElementSibling, r2 = mk("sg-row");
      if (ss) { scene.insertBefore(r2, sl || ss); if (sl) { sl.style.marginTop = ""; r2.appendChild(sl); } r2.appendChild(ss); }
      Array.prototype.forEach.call(scene.querySelectorAll("input[type=checkbox]"), function (i) { i.classList.add("set-switch"); });
    }
    var eng = own("sg-engine", $("lzx-status")), coach = own("sg-coach", $("cs-box"));
    cols(p[2], [[blockOf(q(".set-acc")), $("set-notation"), coach], [b3], [eng, blockOf(q(".set-dev"))]]);
    // "Weitere" nur zeigen, wenn dort noch etwas uebrig ist
    Array.prototype.forEach.call(p[2].querySelectorAll(".set-block"), function (b) {
      var full = Array.prototype.some.call(b.children, function (c) { return !c.classList.contains("set-lab") && !c.classList.contains("set-hidden"); });
      if (b.hidden === full) b.hidden = !full;
    });
  }

  function later() { group(); setTimeout(group, 250); setTimeout(group, 900); }
  function start() {
    later(); setTimeout(group, 2500);
    var ov = $("settings-overlay");
    // Nur auf Oeffnen/Schliessen achten; group() aendert "hidden" am Fenster nie
    if (ov) new MutationObserver(function () { if (!ov.hidden) later(); }).observe(ov, { attributes: true, attributeFilter: ["hidden"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
