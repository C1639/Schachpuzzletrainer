/*
 * Puzzletrainer - UI-Korrekturen v172 (zu den Regeln in claude/ui_regeln.md)
 *
 * Alles hier ist CSS bzw. kleine DOM-Umstellungen, damit index.html und die
 * CSS-Dateien unveraendert bleiben koennen:
 *  - Lade-Springer, Erfolgs-Leuchten
 *  - keine Scrollbalken: Modus-Fenster, Generator-Dialog (zwei Spalten), Bildauswahl in den Einstellungen
 *  - "Groessere Ansicht" 18 px, "?" vor dem Klapp-Pfeil
 *  - Fehlerprofil aus dem Radar kompakt, Rang-Abzeichen, Schwaechen "Uebersicht | Fakten"
 *  - Minispiele verspielter (Farbe je Spiel, Treffer-Blitz, Serie, Regler, Eiskugeln)
 *  - linke Leiste: Bereiche + "Heute empfohlen", Repertoire-Vorlagen
 */
(function () {
  "use strict";
  var CSS = [
    /* ---- Lade-Springer (A2) */
    "#pz-loader{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;",
    "z-index:30;pointer-events:none;background:color-mix(in srgb,var(--bg,#111) 35%,transparent);border-radius:inherit}",
    "#pz-loader .pz-knight{font-size:54px;line-height:1;color:var(--brass,#e0a050);text-shadow:0 2px 12px rgba(0,0,0,.5);",
    "animation:pzHop 1s cubic-bezier(.45,0,.55,1) infinite}",
    "#pz-loader .pz-load-txt{font-size:12px;letter-spacing:.06em;color:var(--text,#ddd);background:rgba(0,0,0,.45);padding:2px 10px;border-radius:10px}",
    "@keyframes pzHop{0%{transform:translate(-14px,0) rotate(-8deg)}30%{transform:translate(-4px,-26px) rotate(0)}",
    "60%{transform:translate(14px,0) rotate(8deg)}80%{transform:translate(4px,-8px)}100%{transform:translate(-14px,0) rotate(-8deg)}}",
    "body.ui-noanim #pz-loader .pz-knight{animation:none}",

    /* ---- Bildauswahl in den Einstellungen: umbrechen statt waagerecht scrollen (A3) */
    ".set-pick{flex-wrap:wrap!important;overflow:visible!important;gap:6px!important}",
    ".set-pick>*{flex:0 0 auto}",
    ".set-pick-piece>*{width:58px!important;min-width:0!important}",
    ".set-pick-board>*{width:64px!important;min-width:0!important}",
    ".set-pick-frame>*{width:84px!important;min-width:0!important}",
    "#settings-overlay .set-modal{max-height:calc(100vh - 40px)}",
    /* Sitzungs-Zusaetze im Reiter Allgemein (B12) */
    "#set-sess .sess-opts{margin:0;padding:0;border:0}",
    "#set-sess .so-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;font-size:13px}",
    "#set-sess .so-row>span:first-child{display:flex;flex-direction:column;min-width:0}",
    "#set-sess .so-row small{font-size:11.5px;color:var(--muted);line-height:1.35}",
    "#set-sess .so-pair{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}",
    "#set-sess .set-lab{margin:0 0 4px}",
    "#cs-box .set-row,#settings-overlay .set-row-text b{font-size:13px}",
    "#settings-overlay .set-row-text{display:flex;flex-direction:column}#settings-overlay .set-row-text small{font-size:11.5px;color:var(--muted)}",

    /* ---- Modus-Fenster ohne Scrollen (A3) */
    "#mode-overlay .modal{max-width:min(1060px,96vw)!important;width:min(1060px,96vw);max-height:none!important;overflow:visible!important}",
    "#mode-overlay .mode-cards{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px!important;max-height:none!important;overflow:visible!important}",
    "#mode-overlay .mode-card{padding:9px 11px!important;margin:0!important}",
    "#mode-overlay .mc-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
    "#mode-overlay .mc-head .ghost-btn{margin-left:auto}",
    "#mode-overlay .mc-text{font-size:12px!important;line-height:1.45!important;margin:5px 0 0!important}",
    "#mode-overlay .mc-sess{font-size:12px;color:var(--muted);margin:10px 0 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    "@media (max-width:900px){#mode-overlay .mode-cards{grid-template-columns:repeat(2,minmax(0,1fr))}}",

    /* ---- Generator-Dialog in zwei Spalten (E22) */
    "#gen-overlay .modal.gen-2col{max-width:min(980px,96vw)!important;width:min(980px,96vw);max-height:calc(100vh - 32px);overflow:visible!important}",
    "#gen-overlay .gen-cols{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}",
    "#gen-overlay .gen-col{display:flex;flex-direction:column;min-width:0}",
    "#gen-overlay .gen-col .field-label{margin-top:6px}",
    "#gen-overlay .gen-col .gen-hint{margin:2px 0 0;font-size:11.5px}",
    "#gen-overlay .gen-foot{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px 16px;margin-top:10px}",
    "#gen-overlay .gen-foot .gen-quiet{flex:1 1 320px;margin:0}",
    "#gen-overlay .gen-foot .gen-quiet .gen-hint{font-size:11.5px}",
    "#gen-overlay .gen-btns{display:flex;gap:8px;align-items:center}",
    "#gen-overlay #gen-progress,#gen-overlay #gen-log{flex:1 1 100%}",
    "#gen-overlay #gen-log{max-height:110px}",
    "#gen-overlay .tour-box{margin-bottom:6px}",
    "@media (max-width:820px){#gen-overlay .gen-cols{grid-template-columns:1fr}}",
    /* Fortschritt im Hintergrund */
    "#gen-float{position:fixed;right:16px;bottom:16px;z-index:900;display:flex;align-items:center;gap:10px;min-width:260px;",
    "padding:8px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--brass,#e0a050) 55%,transparent);",
    "background:var(--panel,#1b1f24);color:var(--text,#ddd);box-shadow:0 8px 24px rgba(0,0,0,.45);cursor:pointer;font:inherit;text-align:left}",
    "#gen-float:hover{border-color:var(--brass,#e0a050)}",
    "#gen-float .gf-ic{font-size:20px;color:var(--brass,#e0a050);animation:pzHop 1.6s ease-in-out infinite;display:inline-block}",
    "#gen-float .gf-main{flex:1;display:flex;flex-direction:column;gap:4px;min-width:0}",
    "#gen-float .gf-a{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#gen-float .gp-track{height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden;display:block}",
    "#gen-float .gp-track i{display:block;height:100%;width:0;background:var(--brass,#e0a050);transition:width .8s ease}",
    "#gen-float .gf-b{font-size:11.5px;color:var(--muted)}",
    "body.ui-noanim #gen-float .gf-ic{animation:none}",

    /* ---- "Groessere Ansicht" 18 px (A4), "?" 16 px vor dem Pfeil (A5) */
    "#radar-expand,#mastery-expand{height:18px!important;min-height:18px!important;padding:0 5px!important;font-size:11px!important;line-height:16px!important;",
    "display:inline-flex;align-items:center;justify-content:center}",
    ".sub-title.collapser .help-btn.moved{float:none!important;margin:0 4px 0 6px;vertical-align:middle}",

    /* ---- Fehlerprofil aus dem Radar: kompakt (D17) */
    "#detail-overlay{align-items:center!important}",
    "#detail-overlay .detail-modal{height:auto!important;max-height:88vh}",
    "#detail-overlay #detail-body{flex:0 1 auto!important}",
    "#detail-overlay .detail-modal.dm-compact{width:min(720px,94vw)!important;max-width:min(720px,94vw)!important}",
    "#detail-overlay .dm-compact #detail-body{font-size:12.5px}",

    /* ---- Rang-Leiter als Abzeichen (D18) */
    "#rank-ladder .ladder-names{display:flex;justify-content:space-between;align-items:flex-end;margin-top:4px}",
    "#rank-ladder .ladder-names>span{display:flex;flex-direction:column;align-items:center;opacity:.55;transition:opacity .2s,transform .2s}",
    "#rank-ladder .ladder-emb{width:24px;height:24px;display:block}",
    "#rank-ladder .ladder-names>span.current{opacity:1;transform:translateY(-1px)}",
    "#rank-ladder .ladder-names>span.current .ladder-emb{width:34px;height:34px;filter:drop-shadow(0 0 6px color-mix(in srgb,var(--brass,#e0a050) 70%,transparent))}",

    /* ---- Schwaechen: Uebersicht | Fakten (D19) */
    ".wv-off{display:none!important}",
    "#level-chips{max-height:none!important;overflow:visible!important}",
    "#weak-view{margin-left:4px}",

    /* ---- Minispiele verspielter (F26) */
    ".mg-pick{position:relative;border-left:3px solid var(--mg-c,var(--brass))!important;transition:transform .12s,box-shadow .12s}",
    ".mg-pick:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(0,0,0,.3)}",
    ".mg-pick .dp-mine{color:var(--mg-c,var(--brass));font-size:1.25em}",
    ".mg-rec .mg-pick{box-shadow:0 0 0 1px var(--mg-c,var(--brass)),0 0 14px color-mix(in srgb,var(--mg-c,var(--brass)) 35%,transparent)}",
    ".dt-card[data-game]{border-top:3px solid var(--mg-c,var(--brass));position:relative}",
    ".dt-card[data-game] .dt-kicker{color:var(--mg-c,var(--brass))}",
    ".mg-back{background:none;border:0;color:var(--brass);cursor:pointer;font-size:12.5px;padding:2px 0;margin:0 0 6px;display:inline-block}",
    ".mg-back:hover{text-decoration:underline}",
    ".mg-flash-good{animation:mgGood .7s ease-out}.mg-flash-bad{animation:mgBad .45s ease-out}",
    "@keyframes mgGood{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--good,#6c6) 70%,transparent)}100%{box-shadow:0 0 0 14px transparent}}",
    "@keyframes mgBad{0%,100%{transform:none}20%{transform:translateX(-5px)}40%{transform:translateX(5px)}60%{transform:translateX(-3px)}80%{transform:translateX(3px)}}",
    "body.ui-noanim .mg-flash-good,body.ui-noanim .mg-flash-bad{animation:none}",
    ".mg-streak{margin-left:auto;font-size:12px;font-weight:600;color:var(--brass);white-space:nowrap}",
    ".mg-streak:empty{display:none}",
    ".ex-wrap{display:flex;align-items:center;gap:12px;margin:8px 0;flex-wrap:wrap}",
    ".ex-cup{font-size:22px;line-height:1;min-width:48px;text-align:center}",
    ".ex-scoops{font-size:15px;white-space:nowrap}",
    ".ex-slide{flex:1 1 200px;display:flex;flex-direction:column}",
    ".ex-slide input[type=range]{width:100%;accent-color:var(--brass)}",
    ".ex-ticks{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted)}",
    ".ex-val{min-width:34px;text-align:center;font-size:18px;font-variant-numeric:tabular-nums}",
    ".ex-val.up{color:var(--good)}.ex-val.down{color:var(--bad)}",

    /* ---- Linke Leiste: Bereiche (F24) */
    ".rail-area.on{border-color:var(--brass)!important;color:var(--brass)!important}",
    ".rail-rec{display:flex;flex-direction:column;align-items:flex-start;gap:1px;line-height:1.25;",
    "border-color:color-mix(in srgb,var(--brass) 50%,transparent)!important;text-align:left}",
    ".rail-rec-k{font-size:9.5px;text-transform:uppercase;letter-spacing:.08em;color:var(--brass)}",

    /* ---- Repertoire (G31/G32) */
    ".rep-tpl-lab{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin:10px 0 5px}",
    ".rep-tpls{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px}",
    ".rep-tpl{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;text-align:left;padding:7px 9px;border-radius:8px;",
    "border:1px solid color-mix(in srgb,var(--muted) 25%,transparent);background:transparent;color:inherit;cursor:pointer;font:inherit}",
    ".rep-tpl:hover{border-color:color-mix(in srgb,var(--brass) 60%,transparent)}",
    ".rep-tpl.on{border-color:var(--brass);background:color-mix(in srgb,var(--brass) 12%,transparent)}",
    ".rep-tpl b{font-size:13px}.rep-tpl small{flex:1 1 100%;font-size:11px;color:var(--muted);font-family:var(--mono,monospace)}",
    ".rep-empty-card{display:flex;gap:12px;align-items:flex-start;padding:10px 12px;margin:8px 0;border-radius:8px;",
    "border:1px dashed color-mix(in srgb,var(--muted) 35%,transparent);background:color-mix(in srgb,var(--muted) 6%,transparent)}",
    ".rep-empty-card .rec-ic{font-size:26px;line-height:1;color:var(--brass)}",
    ".rep-empty-card b{display:block;font-size:13px;margin-bottom:2px}.rep-empty-card span{font-size:12px;color:var(--muted);line-height:1.45}",
    ".rep-arr-blue{display:inline-block;width:16px;height:3px;border-radius:2px;background:#4a8fe0;vertical-align:middle}",
  ].join("");

  function addCss() {
    if (document.getElementById("ui-fixes-v172")) return;
    var st = document.createElement("style");
    st.id = "ui-fixes-v172";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // "?" vor den Klapp-Pfeil (statt float:right am Rand)
  function moveHelp() {
    document.querySelectorAll(".sub-title.collapser .help-btn").forEach(function (b) {
      if (b.classList.contains("moved")) return;
      var ic = b.parentElement.querySelector(".collapse-icon");
      if (!ic) return;
      b.style.float = "";
      b.classList.add("moved");
      b.parentElement.insertBefore(b, ic);
    });
  }

  // Generator-Dialog: Felder in zwei Spalten + Fusszeile umhaengen (IDs bleiben, Listener bleiben)
  function genColumns() {
    var ov = document.getElementById("gen-overlay");
    var modal = ov && ov.querySelector(".modal");
    if (!modal || modal.classList.contains("gen-2col")) return;
    var engine = document.getElementById("gen-engine"), games = document.getElementById("gen-games");
    var start = document.getElementById("gen-start"), log = document.getElementById("gen-log");
    if (!engine || !games || !start || !log) return;          // unbekannter Aufbau: nichts anfassen
    var kids = Array.prototype.slice.call(modal.children);
    var perfLab = document.getElementById("gen-perf-label");
    var iStart = kids.indexOf(start);
    var iMode = kids.findIndex(function (k) { return k.nextElementSibling && k.nextElementSibling.id === "gen-mode"; });
    var iPerf = kids.indexOf(perfLab);
    if (iMode < 0 || iPerf < 0 || iStart < 0 || !(iMode < iPerf && iPerf < iStart)) return;
    var cols = document.createElement("div"); cols.className = "gen-cols";
    var c1 = document.createElement("div"); c1.className = "gen-col";
    var c2 = document.createElement("div"); c2.className = "gen-col";
    cols.appendChild(c1); cols.appendChild(c2);
    var foot = document.createElement("div"); foot.className = "gen-foot";
    var btns = document.createElement("div"); btns.className = "gen-btns";
    modal.insertBefore(cols, kids[iMode]);
    kids.slice(iMode, iPerf).forEach(function (k) { c1.appendChild(k); });
    kids.slice(iPerf, iStart).forEach(function (k) { c2.appendChild(k); });
    cols.after(foot);
    foot.appendChild(btns);
    btns.appendChild(start);
    var cancel = document.getElementById("gen-cancel");
    if (cancel) btns.appendChild(cancel);
    kids.slice(iStart + 1).forEach(function (k) {
      if (k.id === "gen-cancel") return;
      foot.appendChild(k);
    });
    modal.classList.add("gen-2col");
  }

  // Herkunft verfolgen, falls wieder "file:///" auftaucht (A6): Firefox meldet nur die Seite, nicht das Element
  function watchFileLinks() {
    document.addEventListener("error", function (e) {
      var t = e.target;
      var u = t && (t.src || t.href || "");
      if (typeof u === "string" && u.indexOf("file:") === 0) {
        console.warn("[Puzzletrainer] file:-Verweis blockiert in <" + t.tagName.toLowerCase() + (t.id ? "#" + t.id : "") + ">:", u);
      }
    }, true);
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest('a[href^="file:"]');
      if (a) { e.preventDefault(); console.warn("[Puzzletrainer] Link auf lokale Datei:", a.getAttribute("href")); }
    }, true);
  }

  // Linke Leiste: "Taktik"/"Rechnen" nicht markiert lassen, wenn ein anderer Bereich geoeffnet wird
  function railMark() {
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest(".trainer-rail button");
      if (!b || b.id === "drill-mini-btn" || b.classList.contains("rail-area") || b.classList.contains("rail-rec")) return;
      document.querySelectorAll(".rail-area.on").forEach(function (x) { x.classList.remove("on"); });
    }, true);
  }

  function init() {
    addCss();
    railMark();
    moveHelp();
    genColumns();
    watchFileLinks();
    // Spaeter eingefuegte Teile (Reiter, gen-cancel) noch einmal einsammeln
    setTimeout(function () { moveHelp(); genColumns(); }, 800);
    setTimeout(function () { moveHelp(); genColumns(); }, 2500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
