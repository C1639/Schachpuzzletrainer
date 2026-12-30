/* v188: Status- und Analyse-Reiter neu aufgebaut.
 *
 * Status:  Meldungen (Motivkombination, angenommener Fehler, Elo-Gewinn), Widgets
 *          Fokus / Kalender / Kamin (ausblendbar, je Profil gemerkt).
 * Analyse: Zeitraum-Leiste fuer alles, Motiv-Tabelle, Zielscheibe, Detail-Overlay,
 *          Tempo-Streudiagramm, Fehlerprofil kompakt + Erkenntnisse, Fehlerliste neu.
 *
 * v189: Radar im Stil der Zielscheibe (runde Ringe, einheitliche Beschriftung),
 *       Zielscheibe mit Grossansicht und Kuerzeln fuer Matt-Motive.
 * Baut auf vorhandenen Endpunkten auf; neu ist nur GET /api/activity (backend/legend.py).
 * Hoert auf POST /api/attempt (Antwort wird mitgelesen, nichts veraendert).
 */
(function () {
  "use strict";
  if (window.__v188) return;
  window.__v188 = true;

  // ------------------------------------------------------------------ Helfer
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const getJson = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  const nm = (tok, lab) => {
    const n = window.__themeName ? window.__themeName(tok) : null;
    return n && n !== tok ? n : (lab || tok || "");
  };
  const icon = (t, s) => {
    const h = (window.__motifIcon && window.__motifIcon(t)) || "";
    return s && h ? h.replace("<svg", '<svg width="' + s + '" height="' + s + '"') : h;
  };
  const coll = () => (($("collection-select") || {}).value) || "lichess";
  const pct = (x) => Math.round(x * 100);
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* voll/gesperrt */ } };
  const ssGet = (k, d) => { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const ssSet = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* egal */ } };
  const visible = (el) => !!(el && el.offsetParent !== null);
  const G = "#5fae7e", R = "#d8664f", TQ = "#3fe0d0", BL = "#4f9dff", MU = "#8b929b";
  const E = (rp, elo) => 1 / (1 + Math.pow(10, (rp - elo) / 400));

  let PROFILE = "standard";
  let REP = null, REP_TS = 0;
  async function report(force) {
    if (!REP || force || Date.now() - REP_TS > 60000) {
      await window.PT.collectionReady;   // B1
      REP = await getJson("/api/utm/report?collection=" + encodeURIComponent(coll()));
      REP_TS = Date.now();
    }
    return REP;
  }
  const tokenOfLabel = (lab) => { const d = ((REP && REP.dossier) || []).find((x) => x.label === lab); return d ? d.token : null; };
  const tactical = () => new Set(((REP && REP.dossier) || []).map((d) => d.token));

  // ------------------------------------------------------------------ CSS
  const css = document.createElement("style");
  css.id = "v188-css";
  css.textContent = `
/* Status: alte Teile ausblenden */
#status-refresh,#status-body .s-weak,#status-body .s-current,#status-body .s-title-row,#status-body #dossier-host,
#status-body .s-title:has(.gen-hint),#status-body .s-title:has(.gen-hint)+p.gen-hint{display:none!important}
/* Meldungen */
.v8-ml{display:flex;flex-direction:column;gap:7px;margin:10px 0 2px}
.v8-mrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;color:#e8eaed}
.v8-mrow.empty{display:none}
.v8-mrow .lb{opacity:0;transition:opacity .5s}
.v8-mrow .lb.on{opacity:1}
.v8-c{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:4px 11px;border-radius:999px;white-space:nowrap;
  opacity:0;transform:translateX(-6px);transition:opacity .5s,transform .5s}
.v8-c.on{opacity:1;transform:none}
.v8-c svg{width:16px;height:16px}
.v8-c.red{background:#e07a5f22;border:1px solid #e07a5f55;color:#f3b3a3}
.v8-c.green{background:#5fae7e24;border:1px solid #5fae7e66;color:#bfe6cc}
.v8-c .nm{display:inline-block;transition:opacity .5s,max-width .6s;max-width:160px;overflow:hidden}
.v8-c .nm.gone{opacity:0;max-width:0}
.v8-c .elo{font-family:'JetBrains Mono',monospace;font-weight:700;color:#fff;max-width:0;overflow:hidden;display:inline-block;transition:max-width .6s}
.v8-c .elo.on{max-width:60px}
.v8-c .plus{font-family:'JetBrains Mono',monospace;font-weight:700;color:#7fd39b;transition:opacity .4s}
.v8-c.tq{background:${TQ}1f;border:1px solid ${TQ}66;color:#bdf3ec}
.v8-c .ct{font-family:'JetBrains Mono',monospace;font-weight:700;color:#fff}
.v8-mn{display:none;flex-direction:column;gap:4px}
.v8-mn.on{display:flex}
.v8-mn .why{font-size:11.5px;line-height:1.5;color:var(--muted);max-width:560px;opacity:0;transition:opacity .5s}
.v8-mn .why.on{opacity:1}
.v8-mn .mx{border:none;background:transparent;color:var(--muted);cursor:pointer;font-size:12px;padding:0 4px;opacity:0;transition:opacity .15s}
.v8-mn:hover .mx,.v8-mn .mx:focus-visible{opacity:1}
.v8-fi.ms{opacity:1;background:${TQ}1f;box-shadow:0 0 0 1px ${TQ}66}
.v8-fi.ms b{font-family:'JetBrains Mono',monospace;color:#fff}
.v8-then{font-size:11px;color:var(--muted);align-self:center}
/* Widgets */
.v8-wgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.v8-w{position:relative;background:color-mix(in srgb,var(--muted) 7%,transparent);border:1px solid color-mix(in srgb,var(--muted) 18%,transparent);border-radius:10px;padding:8px 10px}
.v8-w.full{grid-column:1/-1}
.v8-w.off{display:none}
.v8-wh{font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:6px;display:flex;align-items:center;gap:6px}
.v8-wh .nav{margin-left:auto;margin-right:18px;display:inline-flex;gap:2px}
.v8-wh .nav button{border:none;background:transparent;color:var(--muted);cursor:pointer;font-size:13px;padding:0 4px}
.v8-x{position:absolute;top:5px;right:7px;width:18px;height:18px;border-radius:50%;border:none;background:transparent;color:var(--muted);font-size:12px;line-height:18px;cursor:pointer;opacity:0;transition:opacity .15s}
.v8-w:hover .v8-x{opacity:1}.v8-x:hover{background:color-mix(in srgb,var(--muted) 20%,transparent);color:#fff}
.v8-focus{display:flex;gap:6px;flex-wrap:wrap}
.v8-fi{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:3px 8px 3px 4px;border-radius:999px;background:color-mix(in srgb,var(--muted) 10%,transparent);opacity:.8;transition:box-shadow .4s,background .4s}
.v8-fi svg{width:16px;height:16px}
.v8-fi.lit{opacity:1;background:${G}33;box-shadow:0 0 0 1px ${G}aa,0 0 12px ${G}88;animation:v8lit 1.4s ease-in-out infinite}
@keyframes v8lit{50%{box-shadow:0 0 0 1px ${G},0 0 18px ${G}cc}}
.v8-cal{display:grid;grid-template-columns:repeat(7,13px);gap:3px;justify-content:start}
.v8-cal i{width:13px;height:13px;border-radius:3px;background:color-mix(in srgb,var(--muted) 12%,transparent)}
.v8-cal i.e{background:transparent}.v8-cal i.t{outline:1.5px solid #fff}.v8-cal i.f{opacity:.35}
.v8-calw{display:flex;gap:12px;align-items:center}
.v8-cals{font-size:11px;color:var(--muted);line-height:1.6}
.v8-cals b{color:#fff;font-family:'JetBrains Mono',monospace;font-size:13px}
.v8-fire{display:flex;align-items:center;gap:10px}
.v8-fire svg{width:74px;height:62px;flex:none}
.v8-fire .txt{font-size:11px;color:var(--muted);line-height:1.5}
.v8-fire .txt b{display:block;color:#ffcf8a;font-size:16px;font-family:'JetBrains Mono',monospace}
.v8-fl1{animation:v8fl 1.1s ease-in-out infinite alternate;transform-origin:50% 100%}
.v8-fl2{animation:v8fl .8s ease-in-out infinite alternate-reverse;transform-origin:50% 100%}
.v8-fl3{animation:v8fl 1.3s ease-in-out infinite alternate;transform-origin:50% 100%}
@keyframes v8fl{0%{transform:scale(1,1) skewX(0)}50%{transform:scale(.92,1.08) skewX(3deg)}100%{transform:scale(1.05,.94) skewX(-3deg)}}
.v8-glow{animation:v8gp 1.6s ease-in-out infinite alternate}@keyframes v8gp{to{opacity:.55}}
.v8-add{margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:11px;color:var(--muted)}
.v8-add button{font-size:11px;padding:3px 9px;border-radius:999px;border:1px dashed color-mix(in srgb,var(--muted) 40%,transparent);background:transparent;color:inherit;cursor:pointer}
/* Radar im Stil der Zielscheibe */
#radar circle.v8-ring,#radar-large circle.v8-ring{fill:rgba(90,168,239,.03);stroke:#2c333d;stroke-width:1}
#radar .radar-spoke,#radar-large .radar-spoke{stroke:#232a33}
#radar .radar-area,#radar-large .radar-area{fill:rgba(63,224,208,.14);stroke:#3fe0d0;stroke-width:1.8;filter:drop-shadow(0 0 6px rgba(63,224,208,.45))}
#radar .radar-shadow,#radar-large .radar-shadow{fill:none;stroke:#fff;stroke-opacity:.6;stroke-dasharray:5 4;stroke-width:1.6}
#radar>svg>circle:not(.v8-ring):not(.v8-rglow),#radar-large>svg>circle:not(.v8-ring):not(.v8-rglow){fill:#3fe0d0;stroke:#14171b;stroke-width:1.5}
#radar .radar-ring-label,#radar-large .radar-ring-label{fill:#8b929b}
#radar .v8-rl:hover text,#radar-large .v8-rl:hover text{fill:#fff}
/* Analyse: alte Teile ausblenden */
#shadow-switch,#analyse-window,#sec-motives>h3:first-of-type,#mz-history,#sec-motives>h3:nth-of-type(2),
.collapsible:has([data-target="mz-correlations"]),.collapsible:has([data-target="mz-consistency"]),
#mastery-body .mq-grid,#mastery-expand,#ep-box,#pattern-teaser,#badge-mistakes,#mz-mistakes>:not(#v8-fl){display:none!important}
.v8-period{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:6px;padding:7px 8px;margin:0 0 8px;border-radius:9px;background:#1b1f25;box-shadow:0 4px 10px #0008}
.v8-period span{font-size:11px;color:var(--muted);margin-right:4px}
.v8-period button{font-size:11px;padding:3px 8px;border-radius:6px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer}
.v8-period button.on{background:color-mix(in srgb,var(--muted) 22%,transparent);border-color:color-mix(in srgb,var(--muted) 35%,transparent)}
.v8-sec{padding:10px 0 12px;border-top:1px solid color-mix(in srgb,var(--muted) 16%,transparent)}
.v8-sec h2{display:flex;align-items:center;gap:8px}
.v8-sec h2 small{font-weight:400;color:var(--muted);font-size:11px;margin-left:auto;font-family:Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none}
.v8-tbl{width:100%;border-collapse:collapse;font-size:12px}
.v8-tbl th{font-size:10px;font-weight:600;color:var(--muted);text-align:right;padding:3px 4px;white-space:nowrap}
.v8-tbl th:first-child,.v8-tbl th.l{text-align:left}
.v8-tbl td{padding:5px 4px;border-top:1px solid color-mix(in srgb,var(--muted) 14%,transparent);text-align:right;white-space:nowrap}
.v8-tbl td:first-child,.v8-tbl td.l{text-align:left}
.v8-trow{cursor:pointer}.v8-trow:hover td{background:color-mix(in srgb,var(--muted) 8%,transparent)}
.v8-mot{display:flex;align-items:center;gap:6px}
.v8-ic svg{width:20px;height:20px;display:block}
.v8-num{font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums}
.v8-rd{color:var(--muted);font-size:10px}
.v8-pill{display:inline-block;font-size:10px;padding:2px 9px;border-radius:999px;font-weight:600}
.v8-pill.s2{background:${R}33;color:#f19a86}.v8-pill.s1{background:#d9a54a2e;color:#e8c07a}.v8-pill.s0{color:var(--muted);font-weight:400}
.v8-more{font-size:11.5px;color:#9db7d6;cursor:pointer;margin-top:6px;display:inline-block;background:none;border:none;padding:0}
.v8-tg{display:inline-flex;gap:3px;margin-left:6px}.v8-tg button{font-size:11px;padding:2px 10px;border-radius:999px;color:#a9b0b8;border:1px solid #2f3742;background:transparent;cursor:pointer;font-family:Inter,system-ui,sans-serif}
.v8-tg button.on{background:#2a323c;color:#fff;border-color:#3a4452}
.v8-lg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:11px;color:#a9b0b8;margin:4px 2px 0}
.v8-lg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.v8-target svg{display:block;width:100%;height:auto}
.v8-target .seg{cursor:pointer}
.v8-target .seg:hover{filter:brightness(1.25)}
/* Tempo */
.v8-tempo svg{display:block;width:100%;height:auto}
.v8-tempo .pt{cursor:pointer}
/* Fehlerprofil */
.v8-fp-row{display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid color-mix(in srgb,var(--muted) 14%,transparent);font-size:12.5px;flex-wrap:wrap}
.v8-fp-row:first-child{border-top:none}
.v8-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 11px 4px 6px;border-radius:999px;background:#262d36;font-size:12px;white-space:nowrap;cursor:pointer}
.v8-chip svg{width:16px;height:16px}
.v8-fp-row .q{font-family:'JetBrains Mono',monospace}.v8-fp-row .q b{color:#f0937c}
.v8-fp-row .band{color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:11.5px}
.v8-ins{list-style:none;margin:10px 0 6px;padding:0;display:flex;flex-direction:column;gap:6px}
.v8-ins li{font-size:12.5px;padding:7px 10px;border-radius:7px;background:color-mix(in srgb,var(--muted) 7%,transparent);border-left:3px solid ${R};line-height:1.45;cursor:pointer}
.v8-ins li.good{border-left-color:${G}}
#detail-open{background:none!important;border:none!important;color:#9db7d6!important;padding:0!important;font-size:11.5px!important}
/* Fehlerliste */
.v8-fl{width:100%;border-collapse:collapse;font-size:12.5px}
.v8-fl th{font-size:10px;color:var(--muted);font-weight:600;text-align:left;padding:4px;letter-spacing:.04em}
.v8-fl td{padding:6px 4px;border-top:1px solid color-mix(in srgb,var(--muted) 14%,transparent);vertical-align:middle}
.v8-fl .id{max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#fff;font-family:'JetBrains Mono',monospace;display:inline-flex;align-items:center;gap:5px;text-decoration:none}
.v8-fl .id svg{width:12px;height:12px;opacity:.7}
.v8-fl .ics{display:inline-flex;gap:5px;align-items:center;color:var(--muted);font-size:11.5px}
.v8-fl .ics svg{width:18px;height:18px}
.v8-fl .r{font-family:'JetBrains Mono',monospace;text-align:right}
.v8-fl .age{color:var(--muted);font-size:11.5px;text-align:right;white-space:nowrap}
.v8-filt{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:#cfd3d8;background:#21303a;border:1px solid #2f4a5a;border-radius:999px;padding:2px 9px 2px 5px;margin:0 0 6px;cursor:pointer}
.v8-filt svg{width:14px;height:14px}
/* Detail-Overlay */
.v8-mbg{position:fixed;inset:0;z-index:300;background:rgba(5,7,9,.55);backdrop-filter:blur(2px);display:flex;align-items:center;justify-content:center}
.v8-modal{width:680px;max-width:94vw;max-height:88vh;overflow:auto;background:#191d23;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:16px 18px;box-shadow:0 20px 60px #000a;font-size:12px}
.v8-mh{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.v8-mh .ic svg{width:44px;height:44px}
.v8-mh h3{margin:0;font-size:18px}
.v8-mh .x{margin-left:auto;font-size:18px;color:var(--muted);cursor:pointer;background:none;border:none}
.v8-kpis{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
.v8-kpi{background:rgba(255,255,255,.05);border-radius:8px;padding:6px 10px}
.v8-kpi span{display:block;font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.v8-kpi b{font-family:'JetBrains Mono',monospace;font-size:14px}
.v8-box{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:10px;padding:10px 12px;margin-bottom:10px}
.v8-box h4{margin:0 0 6px;font-size:12px}
.v8-g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.v8-g2 .v8-box{margin:0}
.v8-modal.v8-tbig{width:min(94vw,860px)}
.v8-tbig .v8-target svg{max-height:74vh}
.v8-mist{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-top:1px solid rgba(255,255,255,.05)}
.v8-mist>.v8-num:first-child{max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;
  document.head.appendChild(css);

  // =================================================================== STATUS
  // ---- Meldungen ----------------------------------------------------------
  const ERR_TXT = { falsche_idee: "Taktisches Motiv nicht erkannt", gegenzug: "Gegenzug übersehen",
    zu_schnell: "Zu schnell gezogen" };
  const KEEP = 3;                     // Puzzles ohne neuen Fehler, bis eine Meldung ausblendet
  let MS = { kombi: null, err: {} };  // kombi: {a,b,left}; err: {typ: left}
  const msKey = () => "v188.msgs." + PROFILE;

  function ensureMsgBox() {
    let box = $("v8-msgs");
    const pulse = $("status-pulse");
    if (!pulse) return null;
    if (!box) {
      box = document.createElement("div");
      box.id = "v8-msgs"; box.className = "v8-ml";
      box.innerHTML =
        '<div class="v8-mrow empty" id="v8-r1"><span class="lb">Probleme mit Motivkombination festgestellt</span></div>' +
        '<div class="v8-mrow empty" id="v8-r2"><span class="lb">Angenommener Fehler</span></div>' +
        '<div class="v8-mn" id="v8-meas"></div>' +
        '<div class="v8-mrow" id="v8-gain"></div>';
      pulse.after(box);
    }
    return box;
  }
  async function showChip(rowId, key, html, animate) {
    const r = $(rowId); if (!r) return;
    let c = r.querySelector('[data-k="' + key + '"]');
    const lb = r.querySelector(".lb");
    if (c) { c.innerHTML = html; return; }
    r.classList.remove("empty");
    if (!lb.classList.contains("on")) {
      if (animate) { await wait(20); lb.classList.add("on"); await wait(450); } else lb.classList.add("on");
    }
    c = document.createElement("span");
    c.className = "v8-c red"; c.dataset.k = key; c.innerHTML = html;
    r.appendChild(c);
    if (animate) { await wait(20); c.classList.add("on"); } else c.classList.add("on");
  }
  async function hideChip(rowId, key) {
    const r = $(rowId); if (!r) return;
    const c = r.querySelector('[data-k="' + key + '"]');
    if (c) { c.classList.remove("on"); await wait(500); c.remove(); }
    if (!r.querySelector(".v8-c")) {
      const lb = r.querySelector(".lb");
      lb.classList.remove("on"); await wait(500);
      if (!r.querySelector(".v8-c")) r.classList.add("empty");
    }
  }
  const kombiHtml = (k) => icon(k.a, 16) + esc(nm(k.a)) + " + " + icon(k.b, 16) + esc(nm(k.b));
  function renderMsgsStatic() {
    if (!ensureMsgBox()) return;
    if (MS.kombi) showChip("v8-r1", "kombi", kombiHtml(MS.kombi), false);
    Object.keys(MS.err).forEach((t) => { if (ERR_TXT[t]) showChip("v8-r2", t, esc(ERR_TXT[t]), false); });
  }

  // gruener Elo-Chip: Motiv +d -> Name blendet aus, Elo zaehlt hoch, +d zaehlt runter
  // (v191: Name 2,5 s, Hochzaehlen ca. 2 s, Ergebnis 6 s sichtbar)
  const gainQueue = [];
  let gainBusy = false;
  async function runGain() {
    if (gainBusy) return;
    gainBusy = true;
    while (gainQueue.length) {
      const g = gainQueue.shift();
      const row = $("v8-gain"); if (!row) break;
      const c = document.createElement("span");
      c.className = "v8-c green";
      c.innerHTML = icon(g.key, 16) + '<span class="nm">' + esc(nm(g.key, g.label)) + '</span><span class="elo">' +
        g.before + '</span><span class="plus">+' + g.delta + "</span>";
      row.appendChild(c);
      await wait(20); c.classList.add("on");
      const nmEl = c.querySelector(".nm"), elo = c.querySelector(".elo"), pl = c.querySelector(".plus");
      await wait(2500);                       // v191: laenger lesbar (vorher 1,2 s)
      nmEl.classList.add("gone"); elo.classList.add("on");
      await wait(900);
      const step = Math.max(70, Math.min(150, 2200 / g.delta));
      for (let k = 1; k <= g.delta; k++) { elo.textContent = g.before + k; pl.textContent = "+" + (g.delta - k); await wait(step); }
      pl.style.opacity = 0;
      await wait(6000);
      c.classList.remove("on"); await wait(550); c.remove();
    }
    gainBusy = false;
  }

  // Motivkombinationen, die dir schwerfallen (aus /api/correlations), 10 Min. zwischengespeichert
  let PAIRS = null, PAIRS_TS = 0;
  async function weakPairs() {
    if (!PAIRS || Date.now() - PAIRS_TS > 600000) {
      try { PAIRS = ((await getJson("/api/correlations?days=90")).pairs || []).filter((p) => p.delta <= -0.05); }
      catch (_) { PAIRS = PAIRS || []; }
      PAIRS_TS = Date.now();
    }
    return PAIRS;
  }

  async function onAttempt(body, res) {
    if (!res || !res.ok) return;
    const kind = (body && body.attemptType) || "";
    if (kind === "exam") return;                         // Pruefung: keine Ablenkung
    const correct = !!(body && body.correct);
    const changes = (res.changes || []).filter((c) => c.kind === "theme");
    try { await report(); } catch (_) { /* ohne Bericht keine Filter */ }
    const tac = tactical();
    const keys = changes.map((c) => c.key).filter((k) => tac.has(k));

    // 1) bestehende Meldungen altern lassen
    const hides = [];
    Object.keys(MS.err).forEach((t) => { MS.err[t] -= 1; if (MS.err[t] <= 0) { delete MS.err[t]; hides.push(["v8-r2", t]); } });
    if (MS.kombi) { MS.kombi.left -= 1; if (MS.kombi.left <= 0) { MS.kombi = null; hides.push(["v8-r1", "kombi"]); } }

    // 2) neuer angenommener Fehler / neue Kombination
    const shows = [];
    if (!correct && res.errorType && ERR_TXT[res.errorType]) {
      MS.err[res.errorType] = KEEP;
      shows.push(["v8-r2", res.errorType, esc(ERR_TXT[res.errorType])]);
    }
    if (!correct && keys.length >= 2) {
      const ps = await weakPairs();
      const hit = ps.find((p) => keys.includes(p.a) && keys.includes(p.b));
      if (hit) {
        MS.kombi = { a: hit.a, b: hit.b, left: KEEP };
        shows.push(["v8-r1", "kombi", kombiHtml(MS.kombi)]);
      }
    }
    ssSet(msKey(), MS);
    ensureMsgBox();
    hides.forEach(([r, k]) => { if (!shows.some((s) => s[0] === r && s[1] === k)) hideChip(r, k); });
    for (const [r, k, h] of shows) await showChip(r, k, h, true);

    // 3) Elo-Gewinn
    if (correct) {
      const best = changes.filter((c) => tac.has(c.key) && c.delta > 0).sort((a, b) => b.delta - a.delta)[0];
      if (best) { gainQueue.push({ key: best.key, label: best.label, before: best.before, delta: Math.min(best.delta, 60) }); runGain(); }
    }
    // 4) Fokus leuchtet, wenn sein Motiv dran war
    litFocus(keys);
    // 5) Kalender/Kamin und Analyse nachziehen
    ACT = null;
    setTimeout(renderWidgets, 400);
    setTimeout(measureAfterAttempt, 1700);  // nach scheduleAnalyse (1500): Bericht ist dann neu
    scheduleAnalyse();
  }

  // POST /api/attempt mitlesen (Antwort wird nur geklont, nichts veraendert)
  const _fetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await _fetch(input, init);
    try {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (/\/api\/attempt(\?|$)/.test(url) && init && String(init.method || "").toUpperCase() === "POST") {
        let body = null;
        try { body = JSON.parse(init.body); } catch (_) { body = null; }
        res.clone().json().then((j) => onAttempt(body, j)).catch(() => {});
      }
    } catch (_) { /* nie den Aufrufer stoeren */ }
    return res;
  };

  // ---- Motiv wird neu vermessen: sagt, warum es wieder offen ist ------------
  // Daten: rep.remeasure (backend/utm.py). Gemerkt je Profil: known = schon einmal vermessen,
  // open = gerade wieder offen, done = eben fertig (3 Puzzles lang), off = weggeklickt.
  const TX = (de, en) => (window.__lang === "en" ? en : de);
  const mnKey = () => "v188.meas." + PROFILE;
  let LABN = null;                     // Event-Labor: erfundener Stand, wird nie gemerkt
  let mnShown = "";
  const mnWhy = (m) => {
    const r = m.band + "\u2013" + (m.band + 299), p = pct(m.acc || 0);
    return TX("Mit Elo " + m.elo + " löst du " + r + " schon zu " + p + " %. Deine Grenze (unter 60 % gelöst) liegt also höher und wird ab " + m.next +
      " neu gemessen. Es " + (m.need === 1 ? "fehlt noch 1 Puzzle" : "fehlen noch " + m.need + " Puzzles") + ", richtig oder falsch. Das Neuvermessen selbst ändert deine Elo nicht.",
      "At Elo " + m.elo + " you already solve " + p + "% of " + r + ". Your limit (below 60% solved) must be higher, so it is measured again from " + m.next +
      ". " + m.need + " more puzzle" + (m.need === 1 ? "" : "s") + " needed, right or wrong. Measuring again does not change your Elo.");
  };
  function measureNote(rep, aged) {
    if (!rep || !Array.isArray(rep.remeasure) || !ensureMsgBox()) return;
    const lab = !!LABN, all = rep.remeasure, isOpen = new Set(all.map((m) => m.token));
    let S = lab ? { known: all.map((m) => m.token), open: all.map((m) => m.token), off: [], done: LABN.done || null } : lsGet(mnKey(), null);
    if (!lab) {
      const ein = (rep.bars || {}).einstufung || {};
      // allererster Lauf: ist sonst alles eingestuft, war ein offenes Motiv schon einmal fertig
      if (!S || !Array.isArray(S.known)) S = { known: ein.total && ein.done === ein.total ? [...isOpen] : [], open: [], off: [], done: null };
      const stabil = (rep.dossier || []).filter((d) => d.stufe === "stabil").map((d) => d.token);
      const closed = new Set(stabil.filter((t) => !isOpen.has(t)));
      if (aged && S.done) { S.done.left -= 1; if (S.done.left <= 0) S.done = null; }
      const fin = S.open.find((t) => closed.has(t));
      if (fin) { const d = rep.dossier.find((x) => x.token === fin); S.done = { token: fin, label: d.label, bp: d.breakpoint, left: KEEP }; }
      const now = all.filter((m) => S.known.includes(m.token)).map((m) => m.token);
      const fresh = now.filter((t) => !S.open.includes(t));
      S.open = S.open.filter((t) => !closed.has(t)).concat(fresh);
      S.off = S.off.filter((t) => S.open.includes(t));
      if (S.done && S.open.includes(S.done.token)) S.done = null;
      closed.forEach((t) => { if (!S.known.includes(t)) S.known.push(t); });
      lsSet(mnKey(), S);
      fresh.forEach((t) => { // steht auch in den Nachrichten, falls der Status-Reiter zu ist
        const m = all.find((x) => x.token === t);
        if (window.__notify) window.__notify("<b>" + esc(nm(m.token, m.label)) + TX(" wird neu vermessen.", " is being measured again.") + "</b> " + esc(mnWhy(m)), "info");
      });
    }
    const box = $("v8-meas"); if (!box) return;
    const list = all.filter((m) => S.open.includes(m.token) && !S.off.includes(m.token)), m = list[0];
    let html = "", sig = "";
    if (m) {
      sig = "o" + m.token;
      html = '<div class="v8-mrow"><span class="lb">' + TX("Motiv wird neu vermessen", "Motif is being measured again") + '</span><span class="v8-c tq">' + icon(m.token, 16) + esc(nm(m.token, m.label)) +
        ' <span class="ct">' + m.have + "/" + m.total + "</span></span>" + (list.length > 1 ? '<span class="v8-then">+' + (list.length - 1) + "</span>" : "") +
        '<button type="button" class="mx" data-off="' + esc(m.token) + '" title="' + TX("Ausblenden", "Hide") + '">✕</button></div><div class="why">' + esc(mnWhy(m)) + "</div>";
    } else if (S.done) {
      sig = "d" + S.done.token;
      html = '<div class="v8-mrow"><span class="lb">' + TX("Motiv ist wieder vermessen", "Motif measured again") + '</span><span class="v8-c green">' + icon(S.done.token, 16) + esc(nm(S.done.token, S.done.label)) +
        (S.done.bp ? ' <span class="ct">' + TX("Grenze ab ", "limit from ") + S.done.bp + "</span>" : "") + "</span></div>";
    }
    const anim = sig !== mnShown; mnShown = sig;
    box.classList.toggle("on", !!html);
    if (box.dataset.h === html) return;
    box.dataset.h = html; box.innerHTML = html;
    const els = [...box.querySelectorAll(".lb,.v8-c,.why")];
    if (!anim) { els.forEach((x) => x.classList.add("on")); return; }
    els.forEach((x, i) => setTimeout(() => x.classList.add("on"), 20 + i * 450)); // erst Text, dann Chip, dann Grund
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("#v8-meas .mx"); if (!b) return;
    if (LABN) LABN = null;
    else { const S = lsGet(mnKey(), null); if (S) { S.off = (S.off || []).concat(b.dataset.off); lsSet(mnKey(), S); } }
    renderFocus();
  });
  async function measureAfterAttempt() { // nach dem Versuch mit frischem Bericht
    try { await report(); } catch (_) { return; }
    if (!LABN) measureNote(REP, true);
    renderFocus();
  }

  // ---- Widgets ------------------------------------------------------------
  const WIDGETS = [["fokus", "Fokus", true], ["kalender", "Kalender", false], ["spirit", "Spirit", false], ["kamin", "Kamin", false], ["tag", "Heute", false]];
  const hideKey = () => "v188.hide." + PROFILE;
  let ACT = null, calOff = 0;

  function ensureWidgets() {
    const sb = $("status-body");
    if (!sb) return null;
    let grid = $("v8-wgrid");
    if (!grid) {
      grid = document.createElement("div");
      grid.id = "v8-wgrid"; grid.className = "v8-wgrid";
      grid.innerHTML = WIDGETS.map(([id, title, full]) =>
        '<div class="v8-w' + (full ? " full" : "") + '" data-w="' + id + '"><button type="button" class="v8-x" title="Ausblenden">✕</button>' +
        '<div class="v8-wh"><span class="t">' + title + "</span></div><div class=\"bd\"></div></div>").join("");
      const add = document.createElement("div");
      add.id = "v8-add"; add.className = "v8-add";
      sb.after(grid); grid.after(add);
      grid.addEventListener("click", (e) => {
        const x = e.target.closest(".v8-x");
        if (x) {
          const id = x.closest(".v8-w").dataset.w;
          const h = lsGet(hideKey(), []); if (!h.includes(id)) h.push(id); lsSet(hideKey(), h);
          applyHidden(); return;
        }
        const nav = e.target.closest("[data-cal]");
        if (nav) { calOff = Math.min(0, calOff + Number(nav.dataset.cal)); renderCalendar(); }
      });
      add.addEventListener("click", (e) => {
        const b = e.target.closest("[data-add]"); if (!b) return;
        lsSet(hideKey(), lsGet(hideKey(), []).filter((x) => x !== b.dataset.add)); applyHidden();
      });
    }
    return grid;
  }
  function applyHidden() {
    const h = lsGet(hideKey(), []);
    document.querySelectorAll("#v8-wgrid .v8-w").forEach((w) => w.classList.toggle("off", h.includes(w.dataset.w)));
    const add = $("v8-add");
    if (add) add.innerHTML = h.length ? "Ausgeblendet: " + h.map((id) => {
      const w = WIDGETS.find((x) => x[0] === id); return w ? '<button type="button" data-add="' + id + '">+ ' + w[1] + "</button>" : "";
    }).join("") : "";
  }
  const wBody = (id) => document.querySelector('#v8-wgrid [data-w="' + id + '"] .bd');
  const wHead = (id) => document.querySelector('#v8-wgrid [data-w="' + id + '"] .v8-wh');

  async function renderFocus() {
    const bd = wBody("fokus"); if (!bd) return;
    let rep; try { rep = await report(); } catch (_) { return; }
    if (LABN) rep = Object.assign({}, rep, LABN);
    measureNote(rep);
    const ms = rep.phase === "vermessen" && (rep.remeasure || [])[0];
    const q = (rep.queue || []).filter((lab) => !ms || lab !== ms.label);
    if (!q.length && !ms) { bd.innerHTML = '<span class="gen-hint">Die Fokus-Runde startet nach Einstufung und Vermessung.</span>'; return; }
    const lit = new Set([...bd.querySelectorAll(".v8-fi.lit")].map((x) => x.dataset.t));
    const mchip = !ms ? "" : '<span class="v8-fi ms" data-t="' + esc(ms.token) + '">' + icon(ms.token, 16) + esc(nm(ms.token, ms.label)) +
      TX(" wird vermessen", " being measured") + " <b>" + ms.have + "/" + ms.total + "</b></span>" + (q.length ? '<span class="v8-then">' + TX("danach", "then") + "</span>" : "");
    bd.innerHTML = '<div class="v8-focus">' + mchip + q.map((lab) => {
      const t = tokenOfLabel(lab) || lab;
      return '<span class="v8-fi' + (lit.has(t) ? " lit" : "") + '" data-t="' + esc(t) + '">' + icon(t, 16) + esc(nm(t, lab)) + "</span>";
    }).join("") + "</div>";
  }
  const litTimers = {};
  function litFocus(keys) {
    const bd = wBody("fokus"); if (!bd) return;
    bd.querySelectorAll(".v8-fi").forEach((el) => {
      if (!keys.includes(el.dataset.t)) return;
      el.classList.add("lit");
      clearTimeout(litTimers[el.dataset.t]);
      litTimers[el.dataset.t] = setTimeout(() => el.classList.remove("lit"), 6000);
    });
  }

  async function activity() {
    if (!ACT) { try { ACT = await getJson("/api/activity?days=400"); } catch (_) { ACT = { days: {} }; } }
    return ACT;
  }
  const dkey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function streakOf(per) {
    const t = new Date(); let n = 0;
    if (!per[dkey(t)]) t.setDate(t.getDate() - 1);   // heute noch nichts: Serie bis gestern zaehlt
    while (per[dkey(t)]) { n++; t.setDate(t.getDate() - 1); }
    return n;
  }
  async function renderCalendar() {
    const bd = wBody("kalender"), hd = wHead("kalender"); if (!bd) return;
    const per = (await activity()).days || {};
    const now = new Date(), base = new Date(now.getFullYear(), now.getMonth() + calOff, 1);
    const y = base.getFullYear(), m = base.getMonth(), nd = new Date(y, m + 1, 0).getDate();
    const off = (new Date(y, m, 1).getDay() + 6) % 7;
    const mx = Math.max(8, ...Object.values(per));
    let cells = "", tdays = 0;
    for (let i = 0; i < off; i++) cells += '<i class="e"></i>';
    for (let d = 1; d <= nd; d++) {
      const dt = new Date(y, m, d), n = per[dkey(dt)] || 0;
      if (n) tdays++;
      const isT = calOff === 0 && d === now.getDate(), fut = dt > now;
      cells += '<i class="' + (isT ? "t" : "") + (fut ? " f" : "") + '" title="' + d + ". · " + n + ' Puzzles"' +
        (n ? ' style="background:color-mix(in srgb,' + G + " " + Math.round((0.3 + 0.7 * Math.min(1, n / mx)) * 100) + '%,transparent)"' : "") + "></i>";
    }
    hd.innerHTML = '<span class="t">' + base.toLocaleDateString("de-DE", { month: "long", year: calOff ? "numeric" : undefined }) +
      '</span><span class="nav"><button type="button" data-cal="-1" title="Vormonat">‹</button>' +
      (calOff < 0 ? '<button type="button" data-cal="1" title="Nächster Monat">›</button>' : "") + "</span>";
    bd.innerHTML = '<div class="v8-calw"><div class="v8-cal">' + cells + '</div><div class="v8-cals"><b>' + tdays +
      "</b> Trainingstage<br><b>" + streakOf(per) + "</b> in Folge</div></div>";
  }
  async function renderFire() {
    const bd = wBody("kamin"); if (!bd) return;
    const s = streakOf((await activity()).days || {});
    const k = s ? Math.min(1.15, 0.65 + s / 20) : 0.25;
    const fire = '<svg viewBox="0 0 74 62"><defs><radialGradient id="v8g" cx="50%" cy="80%" r="60%"><stop offset="0" stop-color="#ffb347" stop-opacity=".55"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient></defs>' +
      '<rect x="2" y="2" width="70" height="58" rx="6" fill="#2a2320" stroke="#4a3b33"/><rect x="10" y="12" width="54" height="42" rx="20" ry="16" fill="#120d0b"/>' +
      (s ? '<ellipse class="v8-glow" cx="37" cy="46" rx="26" ry="16" fill="url(#v8g)"/>' : "") +
      '<g transform="translate(37 50) scale(' + k + ')"><path class="v8-fl1" d="M-13 0 C-16 -10 -8 -14 -9 -24 C-3 -18 -1 -14 0 -8 C2 -16 6 -20 5 -30 C12 -22 15 -12 13 0Z" fill="' + (s ? "#ff7a2f" : "#7a3a20") + '"/>' +
      '<path class="v8-fl2" d="M-8 0 C-10 -7 -4 -10 -4 -17 C0 -12 1 -9 2 -5 C4 -10 7 -13 6 -19 C10 -12 11 -6 8 0Z" fill="' + (s ? "#ffb23f" : "#8a4a26") + '"/>' +
      (s ? '<path class="v8-fl3" d="M-4 0 C-5 -4 -2 -6 -1 -10 C1 -7 2 -5 3 -3 C4 -5 5 -7 5 -9 C7 -5 7 -2 5 0Z" fill="#ffe28a"/>' : "") + "</g>" +
      '<rect x="20" y="49" width="34" height="5" rx="2.5" fill="#6b4226" transform="rotate(-8 37 51)"/><rect x="20" y="49" width="34" height="5" rx="2.5" fill="#7d4e2d" transform="rotate(8 37 51)"/>' +
      '<rect x="6" y="55" width="62" height="4" rx="1" fill="#3a2f29"/></svg>';
    bd.innerHTML = '<div class="v8-fire">' + fire + '<div class="txt"><b>' + s + (s === 1 ? " Tag" : " Tage") + "</b>" +
      (s ? "Serie – das Feuer brennt, solange du jeden Tag trainierst" : "Ein Puzzle heute, und das Feuer brennt wieder") + "</div></div>";
  }
  async function renderWidgets() {
    if (!ensureWidgets()) return;
    applyHidden();
    await Promise.all([renderFocus(), renderCalendar(), renderFire()]);
  }

  // =================================================================== ANALYSE
  const tab = (n) => document.querySelector('.tab-content[data-tab="' + n + '"]');
  const collOf = (t) => { const h = document.querySelector('[data-target="' + t + '"]'); return h ? h.closest(".collapsible") : null; };
  let DAYS = 14;
  const PERIODS = [[1, "1T"], [3, "3T"], [7, "7T"], [14, "14T"], [0, "Gesamt"]];
  const perLabel = () => (PERIODS.find((p) => p[0] === DAYS) || [0, "Gesamt"])[1];
  const stufe = (s) => (s >= 0.12 ? ["ja", "s2"] : s >= 0.08 ? ["leicht", "s1"] : ["–", "s0"]);
  let STATS = {}, MH = null, MIST = null, FL_MODE = "open", FL_ALL = false, FL_FILTER = null;

  function buildAnalyse() {
    const an = tab("analyse"); if (!an || $("v8-period")) return;
    const wnd = $("analyse-window");
    const on = wnd && wnd.querySelector("button.on");
    DAYS = on ? Number(on.dataset.days) : 14;
    const per = document.createElement("div");
    per.id = "v8-period"; per.className = "v8-period";
    per.innerHTML = "<span>Zeitraum</span>" + PERIODS.map(([d, l]) =>
      '<button type="button" data-d="' + d + '"' + (d === DAYS ? ' class="on"' : "") + ">" + l + "</button>").join("");
    an.prepend(per);
    per.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-d]"); if (!b) return;
      DAYS = Number(b.dataset.d);
      per.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      ["shadow-switch", "analyse-window"].forEach((id) => {
        const t = $(id) && $(id).querySelector('[data-days="' + DAYS + '"]');
        if (t && !t.classList.contains("on")) t.click();
      });
      STATS = {};
      renderAnalyse();
    });
    // Motiv-Tabelle + Zielscheibe hinter das Radar
    const hero = an.querySelector(".panel-hero");
    const sec = (id, title, sub) => { const s = document.createElement("section"); s.id = id; s.className = "v8-sec";
      s.innerHTML = '<h2 class="panel-title">' + title + (sub ? "<small>" + sub + "</small>" : "") + '</h2><div class="bd"></div>'; return s; };
    const tbl = sec("v8-mtab", "Motiv-Tabelle", "Klick öffnet Detail");
    const tgt = sec("v8-target", "Zielscheibe", "");
    (hero || per).after(tbl); tbl.after(tgt);
    tbl.addEventListener("click", (e) => { const tr = e.target.closest(".v8-trow"); if (tr) openDetail(tr.dataset.t); });
    tgt.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tsel]");
      if (b) { lsSet("v188.target." + PROFILE, b.dataset.tsel); renderTarget(); return; }
      if (e.target.closest("[data-tbig]")) { openTargetLarge(); return; }
      const sgm = e.target.closest(".seg");
      if (sgm) filterMistakes(sgm.dataset.t);
    });
    // "Motive & Zeit" heisst jetzt nach dem, was es noch zeigt
    const mzHead = document.querySelector('[data-target="sec-motives"] .panel-title');
    if (mzHead && mzHead.firstChild && mzHead.firstChild.nodeType === 3) mzHead.firstChild.textContent = "Leistung nach Puzzle-Stärke ";
    // Tempo: eigenes Streudiagramm unter dem (ausgeblendeten) Raster
    const mb = $("mastery-body");
    if (mb && !$("v8-tempo")) { const d = document.createElement("div"); d.id = "v8-tempo"; d.className = "v8-tempo"; mb.after(d);
      d.addEventListener("click", (e) => { const p = e.target.closest(".pt"); if (p) openDetail(p.dataset.t); }); }
    // Fehlerprofil: kompakte Zeilen + Erkenntnisse
    const sp = $("sec-pattern");
    if (sp && !$("v8-fp")) { const d = document.createElement("div"); d.id = "v8-fp"; sp.prepend(d);
      const ins = document.createElement("ul"); ins.id = "v8-ins"; ins.className = "v8-ins"; d.after(ins);
      d.addEventListener("click", (e) => { const c = e.target.closest(".v8-chip"); if (c) openDetail(c.dataset.t); });
      ins.addEventListener("click", (e) => { if (e.target.closest("li")) { const b = $("detail-open"); if (b) b.click(); } }); }
    // Fehlerliste
    ensureFl();
    const fh = document.querySelector('[data-target="mz-mistakes"]');
    if (fh && !fh.querySelector(".v8-tg")) {
      const tg = document.createElement("span"); tg.className = "v8-tg"; tg.id = "v8-fltg";
      fh.insertBefore(tg, fh.querySelector(".collapse-icon"));
      tg.addEventListener("click", (e) => { e.stopPropagation(); const b = e.target.closest("button[data-m]"); if (!b) return;
        FL_MODE = b.dataset.m; FL_ALL = false; renderMistakes(); });
    }
    // Reihenfolge: Radar, Tabelle, Zielscheibe, Staerke, Tempo, Fehlerprofil, Fehlerliste
    ["sec-motives", "sec-mastery", "sec-pattern", "mz-mistakes"].forEach((t) => { const c = collOf(t); if (c) an.appendChild(c); });
  }
  function filterMistakes(tok) {
    FL_FILTER = tok; FL_ALL = false; renderMistakes();
    const c = collOf("mz-mistakes");
    const head = c && c.querySelector(".collapser"); if (head && head.classList.contains("collapsed")) head.click();
    if (c) c.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function ensureFl() {
    const mz = $("mz-mistakes"); if (!mz) return null;
    let fl = $("v8-fl");
    if (!fl) { fl = document.createElement("div"); fl.id = "v8-fl"; }
    if (fl.parentNode !== mz) mz.appendChild(fl);
    if (!mz.dataset.v8obs) {
      mz.dataset.v8obs = "1";
      new MutationObserver(() => { if ($("v8-fl") && $("v8-fl").parentNode !== mz) mz.appendChild($("v8-fl"));
        else if (!$("v8-fl")) { ensureFl(); renderMistakes(); } }).observe(mz, { childList: true });
    }
    return fl;
  }

  async function stats(days) {
    if (!STATS[days]) {
      const s = await getJson("/api/stats?days=" + days); const m = {};
      (s.themes || []).forEach((t) => { m[t.theme] = t; }); STATS[days] = m;
    }
    return STATS[days];
  }

  // ---- Motiv-Tabelle ------------------------------------------------------
  async function renderTable() {
    const bd = document.querySelector("#v8-mtab .bd"); if (!bd) return;
    const rep = await report(); const st = await stats(DAYS);
    const rows = (rep.dossier || []).filter((d) => d.n > 0).sort((a, b) => (b.score || 0) - (a.score || 0));
    bd.innerHTML = '<table class="v8-tbl"><thead><tr><th>Motiv</th><th class="l">Schwäche</th><th>Elo</th><th>Quote ' +
      perLabel() + "</th></tr></thead><tbody>" + rows.map((d) => {
        const s = st[d.token], [sl, sc] = stufe(d.score || 0);
        return '<tr class="v8-trow" data-t="' + esc(d.token) + '"><td><span class="v8-mot"><span class="v8-ic">' + icon(d.token) + "</span>" +
          esc(nm(d.token, d.label)) + '</span></td><td class="l"><span class="v8-pill ' + sc + '" title="Score ' + (d.score || 0).toFixed(2) + '">' + sl + "</span></td>" +
          '<td class="v8-num">' + (d.elo == null ? "–" : d.elo) + ' <span class="v8-rd">±' + (d.rd == null ? "–" : d.rd) + "</span></td>" +
          '<td class="v8-num">' + (s ? pct(s.accuracy) + ' % <span class="v8-rd">(' + s.n + ")</span>" : '<span class="v8-rd">–</span>') + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  // ---- Zielscheibe ---------------------------------------------------------
  const BANDS = [1200, 1500, 1800, 2100];
  const THR = { 1200: 0.80, 1500: 0.75, 1800: 0.65, 2100: 0.55 };
  const MIN_N = 10;
  const sits = (c, b) => c && c.n >= MIN_N && c.acc >= THR[b];
  window.__v188target = { BANDS, THR, MIN_N }; // theme_ring.js
  const grey = (a) => "hsl(212,16%," + Math.round(18 + Math.max(0, Math.min(1, (a - 0.2) / 0.75)) * 22) + "%)";
  // Matt-Motive teilen sich ein Symbol: kleines Kuerzel daneben macht sie unterscheidbar
  const mateBadge = (t) => { const m = /^mateIn(\d)$/.exec(t); if (m) return m[1];
    return { backRankMate: "G", smotheredMate: "E", arabianMate: "A", anastasiaMate: "An", bodenMate: "B", hookMate: "H",
      dovetailMate: "S", doubleBishopMate: "L", killBoxMate: "K", vukovicMate: "V" }[t] || ""; };
  function badgeSvg(t, x, y, k) {
    const b = mateBadge(t); if (!b) return "";
    const r = 6.5 * k;
    return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="#14171b" stroke="#e8b04a" stroke-width="' + (1.1 * k) + '"/>' +
      '<text x="' + x + '" y="' + (y + 3.2 * k) + '" font-size="' + (b.length > 1 ? 7 : 9) * k + '" font-weight="700" fill="#ffd27a" text-anchor="middle">' + b + "</text>";
  }
  function targetSvg(SEL, names, idp) {
    const N = SEL.length;
    const cellOf = (d, b) => (d.cells || []).find((c) => c.band === b);
    // abgeschlossene Ringe von innen nach aussen
    const done = [];
    for (let k = 0; k < BANDS.length; k++) { if (SEL.every((d) => sits(cellOf(d, BANDS[k]), BANDS[k]))) done.push(k); else break; }
    const active = done.length;
    const W = 640, H = 640, cx = 320, cy = 318, r0 = 74, rw = 46, gap = 0.014;
    const P = (a, r) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
    const arc = (a0, a1, ri, ro) => { const [x0, y0] = P(a0, ro), [x1, y1] = P(a1, ro), [x2, y2] = P(a1, ri), [x3, y3] = P(a0, ri), L = a1 - a0 > Math.PI ? 1 : 0;
      return "M" + x0 + "," + y0 + " A" + ro + "," + ro + " 0 " + L + " 1 " + x1 + "," + y1 + " L" + x2 + "," + y2 + " A" + ri + "," + ri + " 0 " + L + " 0 " + x3 + "," + y3 + "Z"; };
    let s = '<svg data-done="' + active + '" viewBox="0 0 ' + W + " " + H + '"><defs><filter id="'+idp+'gl" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>' +
      '<radialGradient id="'+idp+'cg"><stop offset="0" stop-color="#5aa8ef" stop-opacity=".18"/><stop offset="1" stop-color="#5aa8ef" stop-opacity="0"/></radialGradient></defs>';
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r0 + '" fill="url(#'+idp+'cg)"/>';
    // Fertige Ringe zeichnet target_ring.js (tuerkiser Schein mit Figuren); fehlt es, ein schlichter Ring
    if (!window.__targetRing) done.forEach((k) => { const rm = r0 + (k + 0.5) * rw, sw = rw - 3;
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rm + '" fill="none" stroke="#1fa79e" stroke-width="' + sw + '"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (rm + sw / 2) + '" fill="none" stroke="#aafff6"/>'; });
    let lit = 0;
    SEL.forEach((d, i) => {
      const a0 = i / N * 2 * Math.PI + gap, a1 = (i + 1) / N * 2 * Math.PI - gap;
      BANDS.forEach((b, k) => {
        if (done.includes(k)) return;
        const c = cellOf(d, b), ri = r0 + k * rw + 1.5, ro = r0 + (k + 1) * rw - 1.5, path = arc(a0, a1, ri, ro);
        const tip = esc(nm(d.token, d.label)) + " · " + b + "–" + (b + 299) + ": " + (c ? pct(c.acc) + " % (" + c.n + ")" : "noch keine Versuche");
        if (!c) { s += '<path class="seg" data-t="' + esc(d.token) + '" d="' + path + '" fill="transparent" stroke="' + MU + '" stroke-opacity=".3" stroke-dasharray="2 3"><title>' + tip + "</title></path>"; return; }
        const glow = k === active && sits(c, b);
        if (glow) { lit++; s += '<path d="' + path + '" fill="' + TQ + '" fill-opacity=".55" filter="url(#'+idp+'gl)"/><path class="seg" data-t="' + esc(d.token) + '" d="' + path + '" fill="' + TQ + '" fill-opacity=".85" stroke="#b9fff6" stroke-width="1.2"><title>' + tip + "</title></path>"; }
        else s += '<path class="seg" data-t="' + esc(d.token) + '" d="' + path + '" fill="' + grey(c.acc) + '"><title>' + tip + "</title></path>";
        const dv = c.acc - E(b + 150, d.elo || 1500);
        if (c.n >= 6 && Math.abs(dv) >= 0.15) { const e1 = P(a0 + 0.02, ro - 2.5), e2 = P(a1 - 0.02, ro - 2.5), rr = ro - 2.5;
          s += '<path d="M' + e1[0] + "," + e1[1] + " A" + rr + "," + rr + " 0 0 1 " + e2[0] + "," + e2[1] + '" fill="none" stroke="' + (dv > 0 ? "#9ff0b8" : "#ff9b86") +
            '" stroke-width="3.5" stroke-linecap="round" pointer-events="none"><title>' + (dv > 0 ? "+" : "") + pct(dv) + " gegen Erwartung</title></path>"; }
      });
      const big = idp === "v8L", am = (a0 + a1) / 2, sz = names ? (N > 14 ? (big ? 18 : 16) : 22) : 24, rr = r0 + 4 * rw + (names ? 28 : 24), [ix, iy] = P(am, rr);
      const iy0 = names ? iy - sz / 2 - 5 : iy - sz / 2;
      s += '<g transform="translate(' + (ix - sz / 2) + "," + iy0 + ')"><title>' + esc(nm(d.token, d.label)) + "</title>" + icon(d.token, sz) + "</g>" +
        badgeSvg(d.token, ix + sz / 2, iy0 + sz - 2, sz / 22) +
        (names ? '<text x="' + ix + '" y="' + (iy + (N > 14 ? 14 : 18)) + '" font-size="' + (N > 14 ? (big ? 10.5 : 8.5) : 10) + '" fill="#cfd3d8" text-anchor="middle">' + esc(nm(d.token, d.label)) + "</text>" : "");
    });
    // Motiv-Elo als durchgehende, gestrichelte Linie (weich an der Kreisform)
    const rE = (d) => r0 + (Math.min(2400, Math.max(1200, d.elo || 1200)) - 1200) / 300 * rw;
    const RR = SEL.map(rE), seg = 2 * Math.PI / N, pts = [], sm = (t) => t * t * (3 - 2 * t);
    for (let i = 0; i < N; i++) {
      const rp = RR[(i - 1 + N) % N], rn = RR[(i + 1) % N], ri = RR[i];
      for (let k = 0; k <= 24; k++) { const f = k / 24, a = i * seg + f * seg; let r = ri;
        if (f < 0.22) r = rp + (ri - rp) * sm(0.5 + f / 0.44); else if (f > 0.78) r = ri + (rn - ri) * sm((f - 0.78) / 0.44);
        pts.push(P(a, r)); }
    }
    const pd = "M" + pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" L") + "Z";
    s += '<path d="' + pd + '" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="4" pointer-events="none"/>' +
      '<path d="' + pd + '" fill="none" stroke="#fff" stroke-width="1.8" stroke-dasharray="5 4" pointer-events="none"/>';
    BANDS.forEach((b, k) => { s += '<text x="' + (cx + 4) + '" y="' + (cy - (r0 + k * rw + rw / 2) + 3) + (done.includes(k) ? '" font-size="9.5" fill="#fff" stroke="#03252a" stroke-width="3" stroke-linejoin="round" paint-order="stroke"' : '" font-size="9" fill="#fff" fill-opacity=".75"') + ' font-weight="600" pointer-events="none">' +
      b + ' <tspan fill="' + (done.includes(k) ? "#d8fffa" : TQ) + '" font-weight="400">· ' + pct(THR[b]) + " %</tspan></text>"; });
    const em = document.querySelector("#level-badge svg.emblem-svg");
    if (em) s += '<g transform="translate(' + (cx - 30) + "," + (cy - 46) + ')"><svg width="60" height="60" viewBox="0 0 64 64">' + em.innerHTML + "</svg></g>";
    const lab = active < BANDS.length ? BANDS[active] + " · " + lit + "/" + N : "alles abgeschlossen";
    s += '<text x="' + cx + '" y="' + (cy + 30) + '" font-size="12" font-weight="700" fill="' + TQ + '" text-anchor="middle">' + lab + "</text>";
    if (done.length) s += '<text x="' + cx + '" y="' + (cy + 45) + '" font-size="10" fill="#9fe9df" text-anchor="middle">' + done.map((k) => BANDS[k]).join(", ") + " ✓</text>";
    s += "</svg>";
    return s;
  }
  const TARGET_LEGEND = () => '<div class="v8-lg"><span><i style="background:' + TQ + ";box-shadow:0 0 8px " + TQ + '"></i>sitzt (ab ' + MIN_N + " Versuchen, Schwelle je Ring)</span>" +
      '<span><i style="background:#17928b;box-shadow:inset 0 0 0 1.5px #aafff6"></i>Ring komplett = abgeschlossen</span>' +
      '<span><i style="border-top:2px dashed #fff;height:0;width:14px;border-radius:0"></i>Motiv-Elo</span>' +
      '<span><i style="background:#ff9b86;height:3px"></i><i style="background:#9ff0b8;height:3px;margin-left:-2px"></i>Kante: schlechter / besser als erwartet</span>' +
      '<span><i style="background:hsl(212,16%,18%)"></i><i style="background:hsl(212,16%,40%);margin-left:-2px"></i>dunkel = niedrige Quote, hell = hohe</span></div>' + REGEL_HINWEIS();
  // Vorschau-Schalter "regel" (27.12.2026): die festen Schwellen als Spielregel kennzeichnen, nicht als Messung
  const REGEL_HINWEIS = () => {
    if (String(lsGet("ui.vorschau.regel", "0")) !== "1") return "";
    return '<div class="v8-lg v8-regel"><span style="white-space:normal">Spielregel: Ein Motiv \u201esitzt\u201c in einem Ring ab ' + MIN_N +
      " Versuchen und einer Quote von " + BANDS.map((b, i) => Math.round(THR[b] * 100) + " % (Puzzles " +
        (BANDS[i + 1] ? b + "\u2013" + BANDS[i + 1] : "ab " + b) + ")").join(", ") +
      ". Das sind feste Schwellen des Trainers, keine Messung deiner St\u00e4rke.</span></div>";
  };
  async function targetData() {
    const rep = await report();
    const all = lsGet("v188.target." + PROFILE, "12") === "all";
    let dos = (rep.dossier || []).filter((d) => d.n > 0).sort((a, b) => (b.score || 0) - (a.score || 0));
    if (window.__labDossier) dos = window.__labDossier(dos);     // Event-Labor: erfundener Stand, nur Anzeige
    return { all, dos, SEL: all ? dos : dos.slice(0, 12) };
  }
  // Fertige Ringe beleben. Wird ein Ring zum ersten Mal fertig, laedt er sich einmal auf
  // (Merker je Profil und Auswahl, gesetzt erst wenn es wirklich zu sehen war).
  function liveRings(box, all) {
    const svg = box && box.querySelector("svg"); if (!svg || !window.__targetRing) return;
    const n = Number(svg.dataset.done) || 0, lab = !!window.__labDossier, key = "v188.rings." + PROFILE + (all ? ".all" : ".12");
    const best = lab ? n : lsGet(key, null);
    if (!lab && best == null) lsSet(key, n);
    const fresh = lab ? !!window.__labFlood : best != null && n > best;
    window.__targetRing.mount(box, n, { flood: fresh, onFlood: () => { if (lab) window.__labFlood = false; else lsSet(key, n); } });
  }
  async function renderTarget() {
    const host = $("v8-target"); if (!host) return;
    const bd = host.querySelector(".bd");
    const { all, dos, SEL } = await targetData();
    const h2 = host.querySelector("h2");
    h2.innerHTML = 'Zielscheibe <span class="v8-tg"><button type="button" data-tsel="12"' + (all ? "" : ' class="on"') + '>12 schwächste</button>' +
      '<button type="button" data-tsel="all"' + (all ? ' class="on"' : "") + ">Alle " + dos.length + '</button></span>' +
      '<button type="button" class="ghost-btn" data-tbig="1" title="Großansicht" style="font-size:14px;line-height:1;padding:0 4px;margin-left:4px">&#x26F6;</button>' +
      "<small>Klick filtert die Fehlerliste</small>";
    if (!SEL.length) { bd.innerHTML = '<p class="stat-empty">Noch keine Motive vermessen.</p>'; return; }
    bd.innerHTML = '<div class="v8-target">' + targetSvg(SEL, SEL.length <= 14, "v8t") + "</div>" + TARGET_LEGEND();
    liveRings(bd.querySelector(".v8-target"), all);
  }
  async function openTargetLarge() {
    const { SEL, all } = await targetData();
    if (!SEL.length) return;
    document.querySelectorAll(".v8-mbg").forEach((e) => e.remove());
    const bg = document.createElement("div"); bg.className = "v8-mbg";
    bg.innerHTML = '<div class="v8-modal v8-tbig"><div class="v8-mh"><h3>Zielscheibe</h3><button type="button" class="x" title="Schließen">✕</button></div>' +
      '<div class="v8-target">' + targetSvg(SEL, true, "v8L") + "</div>" + TARGET_LEGEND() + "</div>";
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    bg.addEventListener("click", (e) => {
      if (e.target === bg || e.target.closest(".x")) { close(); return; }
      const sgm = e.target.closest(".seg");
      if (sgm) { close(); filterMistakes(sgm.dataset.t); }
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
    liveRings(bg.querySelector(".v8-target"), all);
  }


  // ---- Tempo & Sicherheit --------------------------------------------------
  async function renderTempo() {
    const host = $("v8-tempo"); if (!host || !visible($("sec-mastery"))) return;
    let d; try { d = await getJson("/api/mastery?days=" + DAYS); } catch (_) { return; }
    const M = (d.motifs || []).filter((m) => m.speed != null);
    if (!M.length) { host.innerHTML = '<p class="stat-empty">Zu wenige Versuche im Zeitraum (ab ' + (d.minN || 5) + " je Motiv).</p>"; return; }
    const W = 572, H = 340, L = 34, B = 30, T = 26, Rr = 12;
    const sx = (v) => L + (1.65 - Math.max(0.3, Math.min(1.65, v))) / 1.35 * (W - L - Rr);
    const sy = (a) => T + (1 - a) * (H - T - B);
    const thr = d.accThreshold || 0.8;
    const xm = sx(1.0), ym = sy(thr);
    let s = '<svg viewBox="0 0 ' + W + " " + H + '">';
    s += '<rect x="' + xm + '" y="' + T + '" width="' + (W - Rr - xm) + '" height="' + (ym - T) + '" fill="' + G + '" fill-opacity=".06"/>' +
      '<rect x="' + L + '" y="' + ym + '" width="' + (xm - L) + '" height="' + (H - B - ym) + '" fill="' + R + '" fill-opacity=".06"/>' +
      '<line x1="' + xm + '" x2="' + xm + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".14" stroke-dasharray="3 4"/>' +
      '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + ym + '" y2="' + ym + '" stroke="#fff" stroke-opacity=".14" stroke-dasharray="3 4"/>';
    const q = (x, y, t, a) => { s += '<text x="' + x + '" y="' + y + '" font-size="10.5" fill="' + MU + '" text-anchor="' + a + '" letter-spacing=".04em">' + t + "</text>"; };
    q(W - Rr - 6, T - 8, "SITZT", "end"); q(L + 6, T - 8, "SOLIDE, ABER LANGSAM", "start"); q(W - Rr - 6, H - B - 8, "ÜBEREILT", "end"); q(L + 6, H - B - 8, "BAUSTELLE", "start");
    [0, 0.5, thr, 1].forEach((a) => { s += '<text x="' + (L - 6) + '" y="' + (sy(a) + 3) + '" font-size="9" fill="#6b727b" text-anchor="end">' + pct(a) + "</text>"; });
    s += '<text x="' + L + '" y="' + (H - 10) + '" font-size="10" fill="#6b727b">langsamer</text><text x="' + (W - Rr) + '" y="' + (H - 10) + '" font-size="10" fill="#6b727b" text-anchor="end">schneller →</text>' +
      '<text x="' + xm + '" y="' + (H - 10) + '" font-size="9" fill="#6b727b" text-anchor="middle">dein Tempo</text>';
    const PT = M.map((m) => ({ t: m.token, a: m.accuracy, sp: m.speed, n: m.n, x: sx(m.speed), y: sy(m.accuracy), r: 10 + Math.min(6, m.n / 3) }));
    for (let it = 0; it < 80; it++) for (let i = 0; i < PT.length; i++) for (let j = i + 1; j < PT.length; j++) {
      const p = PT[i], o = PT[j], dx = o.x - p.x, dy = o.y - p.y, dd = Math.hypot(dx, dy) || 0.01, mn = p.r + o.r + 2;
      if (dd < mn) { const mv = (mn - dd) / 2, ux = dx / dd, uy = dy / dd; p.x -= ux * mv; p.y -= uy * mv; o.x += ux * mv; o.y += uy * mv; }
    }
    PT.forEach((p) => { p.y = Math.max(T + p.r, Math.min(H - B - p.r, p.y)); p.x = Math.max(L + p.r, Math.min(W - Rr - p.r, p.x)); });
    PT.forEach((p) => { s += '<g class="pt" data-t="' + esc(p.t) + '"><circle cx="' + p.x + '" cy="' + p.y + '" r="' + p.r + '" fill="#232a33" stroke="#3a4452"><title>' +
      esc(nm(p.t)) + ": " + pct(p.a) + " % · Tempo " + p.sp.toFixed(2) + "× · " + p.n + " Versuche</title></circle>" +
      '<g transform="translate(' + (p.x - 9) + "," + (p.y - 9) + ')" pointer-events="none">' + icon(p.t, 18) + "</g>" + badgeSvg(p.t, p.x + 9, p.y + 7, 0.75) + "</g>"; });
    host.innerHTML = s + "</svg>";
  }

  // ---- Fehlerprofil -----------------------------------------------------------
  async function renderProfile() {
    const box = $("v8-fp"); if (!box || !visible($("sec-pattern"))) return;
    let p; try { p = await getJson("/api/errors/profile?days=" + DAYS + "&top=3"); } catch (_) { return; }
    const sp = p.spots || [];
    let fpb = false;   // Vorschau "fpband": Vergleich mit allen Motiven im selben Band
    try { fpb = localStorage.getItem("ui.vorschau.fpband") === "1"; } catch (_) { /* privat */ }
    box.innerHTML = sp.length ? sp.map((s) => '<div class="v8-fp-row"><span class="v8-chip" data-t="' + esc(s.token) + '">' + icon(s.token, 16) +
      esc(nm(s.token, s.label)) + '</span><span class="q"><b>' + pct(s.accuracy) + " %</b> statt " + pct(fpb && s.bandAccuracy != null ? s.bandAccuracy : s.motifAccuracy) + " %" +
      (fpb && s.bandAccuracy != null ? " im Band" : "") + "</span>" +
      (s.mainTypeLabel ? '<span class="gen-hint">· meist ' + esc(s.mainTypeLabel) + "</span>" : "") +
      '<span class="band">(' + s.band + "–" + s.bandTo + ")</span></div>").join("")
      : '<p class="stat-empty">Kein klarer Einbruch im Zeitraum ' + perLabel() + ".</p>";
    renderInsights();
  }
  // Erkenntnisse: alle (statt 3) aus insights.js + eigene, wenn die Daten es tragen
  let FIND = null, RECS = null;
  if (typeof window.__errInsights === "function") {
    const orig = window.__errInsights;
    window.__errInsights = function (records) {
      const r = orig.apply(this, arguments);
      try { FIND = (r && r.findings) || []; RECS = records || []; setTimeout(renderInsights, 0); } catch (_) { /* egal */ }
      return r;
    };
  }
  function extraFindings(recs) {
    const out = [];
    if (!recs || recs.length < 150) return out;
    const R = recs.slice().sort((a, b) => (a.ts < b.ts ? -1 : 1));
    const base = R.filter((r) => r.correct).length / R.length;
    const z = (k, n, p) => (k / n - p) / Math.sqrt(p * (1 - p) / n);
    let st = 0, fk = 0, fn = 0, lk = 0, ln = 0;
    R.forEach((r) => {
      if (st >= 3) { fn++; if (r.correct) fk++; }
      st = r.correct ? st + 1 : 0;
      const h = new Date(r.ts).getHours();
      if (h >= 23 || h < 5) { ln++; if (r.correct) lk++; }
    });
    if (fn >= 60 && fk / fn - base >= 0.06 && z(fk, fn, base) >= 2.5)
      out.push({ good: true, html: "<b>Im Flow:</b> nach 3 richtigen in Folge löst du " + pct(fk / fn) + " % statt " + pct(base) + " %." });
    if (ln >= 40 && base - lk / ln >= 0.05 && z(lk, ln, base) <= -2)
      out.push({ good: false, html: "<b>Spät abends</b> (ab 23 Uhr) sinkt deine Quote auf " + pct(lk / ln) + " % statt " + pct(base) + " %." });
    return out;
  }
  function renderInsights() {
    const ul = $("v8-ins"); if (!ul) return;
    if (!FIND) { ul.innerHTML = '<li class="good" style="cursor:default;border-left-color:transparent"><span class="gen-hint">Erkenntnisse werden berechnet …</span></li>'; return; }
    const t = window.__tx || ((k) => k);
    const items = FIND.map((f) => ({ good: !!f.good, html: t(f.key, f.vars) })).concat(extraFindings(RECS));
    ul.innerHTML = items.length ? items.map((x) => '<li class="' + (x.good ? "good" : "") + '">' + x.html + "</li>").join("")
      : '<li class="good" style="cursor:default"><span class="gen-hint">Keine auffälligen Muster.</span></li>';
  }

  // ---- Fehlerliste ------------------------------------------------------------
  const LINK = '<svg viewBox="0 0 16 16"><path d="M9 2h5v5M14 2L7 9M12 9v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const age = (ts) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000));
    return m < 60 ? "vor " + m + " Min" : m < 1440 ? "vor " + Math.round(m / 60) + " Std" : "vor " + Math.round(m / 1440) + (m >= 2880 ? " Tagen" : " Tag"); };
  async function renderMistakes() {
    const fl = ensureFl(); if (!fl) return;
    const tac = tactical();
    let list = [], nOpen = 0, nArc = 0;
    try {
      const a = await getJson("/api/mistakes?limit=200&days=90");
      const cut = DAYS ? Date.now() - DAYS * 86400000 : 0;
      const open = (a.mistakes || []).filter((m) => !cut || Date.parse(m.last) >= cut);
      nOpen = open.length; nArc = a.archived || 0;
      list = FL_MODE === "open" ? open : ((await getJson("/api/mistakes?archived=true&limit=1000&days=90")).mistakes || []);
    } catch (_) { fl.innerHTML = '<p class="stat-empty">Fehlerliste nicht verfügbar.</p>'; return; }
    const tg = $("v8-fltg");
    if (tg) tg.innerHTML = '<button type="button" data-m="open"' + (FL_MODE === "open" ? ' class="on"' : "") + ">Offen " + nOpen + "</button>" +
      '<button type="button" data-m="arc"' + (FL_MODE === "arc" ? ' class="on"' : "") + ">Archiv " + nArc + "</button>";
    if (FL_FILTER) list = list.filter((m) => (m.themes || []).includes(FL_FILTER));
    const shown = FL_ALL ? list : list.slice(0, 7);
    const filt = FL_FILTER ? '<span class="v8-filt" id="v8-filt" title="Filter entfernen">' + icon(FL_FILTER, 14) + esc(nm(FL_FILTER)) + " ✕</span>" : "";
    fl.innerHTML = filt + (shown.length ? '<table class="v8-fl"><thead><tr><th>PUZZLE</th><th>MOTIV</th><th style="text-align:right">RATING</th><th style="text-align:right">WANN</th><th></th></tr></thead><tbody>' +
      shown.map((m) => {
        const ts = (m.themes || []).filter((t) => tac.has(t));
        const lich = /lichess/i.test(m.collection || "lichess");
        const id = lich ? '<a class="id" href="https://lichess.org/training/' + encodeURIComponent(m.puzzle_id) + '" target="_blank" rel="noopener" title="Auf Lichess öffnen">' + esc(m.puzzle_id) + LINK + "</a>"
          : '<span class="id">' + esc(m.puzzle_id) + "</span>";
        return "<tr><td>" + id + '</td><td><span class="ics">' + (ts.length ? ts.map((t) => icon(t, 18)).join("") + esc(ts.map((t) => nm(t)).join(", ")) : "–") + "</span></td>" +
          '<td class="r">' + esc(m.rating) + '</td><td class="age" data-last="' + esc(m.last || "") + '">' + (m.last ? age(m.last) : "") + "</td>" +
          '<td style="text-align:right"><button class="redo-btn" type="button" data-redo="' + esc(m.puzzle_id) + '" title="Nochmal spielen (zählt als Wiederholung)">↻</button></td></tr>';
      }).join("") + "</tbody></table>" : '<p class="stat-empty">' + (FL_FILTER ? "Keine Fehler in diesem Motiv." : FL_MODE === "open" ? "Keine offenen Fehler im Zeitraum – stark." : "Archiv ist leer.") + "</p>") +
      (!FL_ALL && list.length > shown.length ? '<button type="button" class="v8-more" id="v8-flall">Alle ' + list.length + " anzeigen ›</button>" : "");
    const all = $("v8-flall"); if (all) all.onclick = () => { FL_ALL = true; renderMistakes(); };
    const f = $("v8-filt"); if (f) f.onclick = () => { FL_FILTER = null; renderMistakes(); };
  }

  // ---- Detail-Overlay ---------------------------------------------------------
  async function openDetail(tok) {
    const rep = await report();
    const d = (rep.dossier || []).find((x) => x.token === tok); if (!d) return;
    document.querySelectorAll(".v8-mbg").forEach((e) => e.remove());
    const [sl, sc] = stufe(d.score || 0);
    if (!MH) { try { MH = await getJson("/api/motif/history?days=3650&last=30"); } catch (_) { MH = {}; } }
    if (!MIST) { try { MIST = (await getJson("/api/mistakes?days=180&limit=200&open_only=false")).mistakes || []; } catch (_) { MIST = []; } }
    const sts = {}; for (const dd of [7, 14, 30, 0]) { try { sts[dd] = await stats(dd); } catch (_) { sts[dd] = {}; } }
    const mm = (MH.motifs || []).find((x) => x.token === tok);
    const trend = mm && mm.now != null && mm.start != null ? mm.now - mm.start : 0;
    const w = 400, hh = 150, pad = 22, AX0 = 600, AX1 = 2400;
    const XX = (v) => pad + ((v - AX0) / (AX1 - AX0)) * (w - 2 * pad), YY = (a) => 8 + (1 - a) * (hh - 30);
    const accCol = (a) => (a >= 0.75 ? G : a >= 0.55 ? "#9fb86a" : a >= 0.4 ? "#d9a54a" : R);
    const p = (d.cells || []).filter((c) => c.n > 0).map((c) => [XX(c.band + 150), YY(c.acc), c]);
    let svg = '<svg width="100%" viewBox="0 0 ' + w + " " + hh + '">';
    if (d.breakpoint) svg += '<rect x="' + XX(d.breakpoint) + '" y="8" width="' + (XX(AX1) - XX(d.breakpoint)) + '" height="' + (hh - 30) + '" fill="' + R + '" fill-opacity=".1"/>';
    [0, 0.5, 1].forEach((a) => { svg += '<line x1="' + pad + '" x2="' + (w - pad) + '" y1="' + YY(a) + '" y2="' + YY(a) + '" stroke="#fff" stroke-opacity=".07"/><text x="' + (pad - 4) + '" y="' + (YY(a) + 3) + '" font-size="8" fill="#888" text-anchor="end">' + a * 100 + "</text>"; });
    if (p.length) { let s = "M" + p[0][0] + "," + p[0][1];
      for (let i = 1; i < p.length; i++) { const mx = (p[i - 1][0] + p[i][0]) / 2; s += " C" + mx + "," + p[i - 1][1] + " " + mx + "," + p[i][1] + " " + p[i][0] + "," + p[i][1]; }
      svg += '<path d="' + s + " L" + p[p.length - 1][0] + "," + YY(0) + " L" + p[0][0] + "," + YY(0) + 'Z" fill="#9ec6ff" fill-opacity=".08"/><path d="' + s + '" fill="none" stroke="#9ec6ff" stroke-width="2"/>';
      p.forEach(([x, y, c]) => { svg += '<circle cx="' + x + '" cy="' + y + '" r="' + (2 + Math.min(4, c.n / 6)) + '" fill="' + accCol(c.acc) + '"><title>' + c.band + ": " + pct(c.acc) + " % (" + c.n + ")</title></circle>"; }); }
    if (d.elo) svg += '<line x1="' + XX(d.elo) + '" x2="' + XX(d.elo) + '" y1="8" y2="' + (hh - 22) + '" stroke="#fff" stroke-dasharray="3 3" stroke-opacity=".45"/>';
    [600, 1200, 1800, 2400].forEach((v) => { svg += '<text x="' + XX(v) + '" y="' + (hh - 6) + '" font-size="9" fill="#888" text-anchor="middle">' + v + "</text>"; });
    svg += "</svg>";
    const qrow = [[7, "7T"], [14, "14T"], [30, "30T"], [0, "Gesamt"]].map(([k, l]) => { const s = sts[k][tok];
      return '<div class="v8-kpi"><span>' + l + "</span><b>" + (s ? pct(s.accuracy) + " %" : "–") + '</b> <span style="display:inline">' + (s ? "(" + s.n + ")" : "") + "</span></div>"; }).join("");
    const mine = MIST.filter((m) => (m.themes || []).includes(tok));
    const tac = tactical(), co = {};
    mine.forEach((m) => (m.themes || []).forEach((t) => { if (t !== tok && tac.has(t)) co[t] = (co[t] || 0) + 1; }));
    const coTop = Object.entries(co).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const bg = document.createElement("div"); bg.className = "v8-mbg"; bg.dataset.tok = tok;   // Token fuer sicherheit.js
    bg.innerHTML = '<div class="v8-modal" role="dialog" aria-label="' + esc(nm(tok, d.label)) + '"><div class="v8-mh"><span class="ic">' + icon(tok) + "</span><div><h3>" + esc(nm(tok, d.label)) + '</h3><div class="v8-kpis">' +
      '<div class="v8-kpi"><span>Schwäche</span><b><span class="v8-pill ' + sc + '">' + sl + "</span></b></div>" +
      '<div class="v8-kpi"><span>Elo</span><b style="color:' + (trend >= 0 ? G : R) + '">' + (d.elo == null ? "–" : d.elo) + " " + (trend >= 0 ? "▲" : "▼") + '</b> <span class="v8-rd">±' + (d.rd == null ? "–" : d.rd) + "</span></div>" +
      '<div class="v8-kpi"><span>Bruch</span><b>' + (d.breakpoint || "–") + "</b></div>" +
      '<div class="v8-kpi"><span>Versuche</span><b>' + d.n + '</b></div></div></div><button type="button" class="x" title="Schließen">✕</button></div>' +
      '<div class="v8-box"><h4>Quote nach Puzzle-Stärke</h4>' + svg + "</div>" +
      '<div class="v8-box"><h4>Quote nach Zeitraum</h4><div class="v8-kpis">' + qrow + "</div></div>" +
      '<div class="v8-g2"><div class="v8-box"><h4>Deine Fehler <span class="v8-rd">(' + mine.length + ")</span></h4>" +
      (mine.slice(0, 6).map((m) => '<div class="v8-mist"><span class="v8-num">' + esc(m.puzzle_id) + '</span><span class="v8-num">' + esc(m.rating) + '</span><span class="v8-rd">' + (m.solved ? "erledigt" : "offen") +
        '</span><button class="redo-btn" type="button" data-redo="' + esc(m.puzzle_id) + '" title="Nochmal spielen">↻</button></div>').join("") || '<p class="v8-rd">keine</p>') +
      '</div><div class="v8-box"><h4>Fehler treten eher auf mit:</h4>' +
      (coTop.map(([t, n]) => '<div class="v8-mist"><span class="v8-mot"><span class="v8-ic">' + icon(t) + "</span>" + esc(nm(t)) + '</span><span class="v8-num">' + n + "×</span></div>").join("") || '<p class="v8-rd">–</p>') +
      "</div></div></div>";
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest(".x") || e.target.closest(".redo-btn")) setTimeout(close, 0); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
  }
  window.__v188Detail = openDetail;

  // ---- Radar im Stil der Zielscheibe (v189) -----------------------------------
  // app.js zeichnet das Radar; hier werden Ringe rund, die Ringwerte wandern zwischen
  // zwei Achsen und jede Achse bekommt dieselbe Beschriftung: Symbol, Name, Veraenderung.
  const SVGNS = "http://www.w3.org/2000/svg";
  function styleRadar(box) {
    const svg = box && box.querySelector("svg");
    if (!svg || svg.dataset.v8) return;
    const sp = [...svg.querySelectorAll(".radar-spoke")];
    if (!sp.length) return;
    svg.dataset.v8 = "1";
    const big = box.id === "radar-large";
    const cx = Number(sp[0].getAttribute("x1")), cy = Number(sp[0].getAttribute("y1"));
    const R = Math.hypot(Number(sp[0].getAttribute("x2")) - cx, Number(sp[0].getAttribute("y2")) - cy);
    const n = sp.length;
    svg.querySelectorAll("polygon.radar-grid").forEach((p) => {
      const [x, y] = p.getAttribute("points").split(" ")[0].split(",").map(Number);
      const c = document.createElementNS(SVGNS, "circle");
      c.setAttribute("cx", cx); c.setAttribute("cy", cy); c.setAttribute("r", Math.hypot(x - cx, y - cy).toFixed(1));
      c.setAttribute("class", "v8-ring"); p.replaceWith(c);
    });
    const gid = big ? "v8rgL" : "v8rg";
    const defs = document.createElementNS(SVGNS, "defs");
    defs.innerHTML = '<radialGradient id="' + gid + '"><stop offset="0" stop-color="#5aa8ef" stop-opacity=".22"/><stop offset="1" stop-color="#5aa8ef" stop-opacity="0"/></radialGradient>';
    const glow = document.createElementNS(SVGNS, "circle");
    glow.setAttribute("cx", cx); glow.setAttribute("cy", cy); glow.setAttribute("r", (R * 0.35).toFixed(1));
    glow.setAttribute("fill", "url(#" + gid + ")"); glow.setAttribute("class", "v8-rglow");
    svg.prepend(glow); svg.prepend(defs);
    const a = -Math.PI / 2 + Math.PI / n;
    svg.querySelectorAll(".radar-ring-label").forEach((t) => {
      const r = cy - Number(t.getAttribute("y")) - 3;
      t.setAttribute("x", (cx + r * Math.cos(a) + 3).toFixed(1)); t.setAttribute("y", (cy + r * Math.sin(a) + 3).toFixed(1));
    });
    svg.querySelectorAll(".mi-g").forEach((g) => g.remove());
    const fs = big ? 19 : 14.5, fd = big ? 16 : 12.5, is = big ? 30 : 22, off = big ? 64 : 42;
    [...svg.querySelectorAll("text.radar-axis-label")].forEach((t, i) => {
      const tok = t.dataset.token || "", ts = t.querySelectorAll("tspan");
      const name = ts[0] ? ts[0].textContent : t.textContent;
      const dl = ts[1] ? ts[1].textContent : "", up = ts[1] && ts[1].getAttribute("fill") === "#63b57e";
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const x = cx + (R + off) * Math.cos(ang), y = cy + (R + off) * Math.sin(ang);
      const ico = icon(tok, is);
      const h = (ico ? is + 3 : 0) + fs + (dl ? fd + 2 : 0);
      const top = y - h / 2, ty = top + (ico ? is + 3 : 0);
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("class", "v8-rl"); g.setAttribute("data-token", tok); g.style.cursor = "pointer";
      g.innerHTML = (ico ? '<g transform="translate(' + (x - is / 2).toFixed(1) + "," + top.toFixed(1) + ')">' + ico + "</g>" + badgeSvg(tok, x + is / 2, top + is - 2, is / 22) : "") +
        '<text x="' + x.toFixed(1) + '" y="' + (ty + fs * 0.85).toFixed(1) + '" text-anchor="middle" font-size="' + fs + '" fill="#cfd3d8" font-family="Inter,sans-serif">' + esc(name) + "</text>" +
        (dl ? '<text x="' + x.toFixed(1) + '" y="' + (ty + fs + fd * 0.9 + 1).toFixed(1) + '" text-anchor="middle" font-size="' + fd + '" font-family="JetBrains Mono,monospace" fill="' + (up ? "#9ff0b8" : "#ff9b86") + '">' + esc(dl) + "</text>" : "");
      t.replaceWith(g);
    });
  }
  function watchRadar() {
    ["radar", "radar-large"].forEach((id) => {
      const box = $(id); if (!box || box.dataset.v8w) return;
      box.dataset.v8w = "1";
      new MutationObserver(() => requestAnimationFrame(() => styleRadar(box))).observe(box, { childList: true });
      styleRadar(box);
    });
  }

  // ---- Event-Labor (event_lab.js): nur Anzeige, gespeichert wird nichts ---------
  window.__v188lab = {
    target: () => renderTarget(),
    targetLarge: () => openTargetLarge(),
    motifs: async () => ((await report()).dossier || []).filter((d) => d.n > 0).map((d) => ({ token: d.token, label: d.label, elo: d.elo })),
    error: (typ) => { if (ensureMsgBox() && ERR_TXT[typ]) showChip("v8-r2", typ, esc(ERR_TXT[typ]), true); },
    kombi: (a, b) => { if (ensureMsgBox()) showChip("v8-r1", "kombi", kombiHtml({ a, b }), true); },
    gain: (key, label, before, delta) => { if (ensureMsgBox()) { gainQueue.push({ key, label, before, delta }); runGain(); } },
    focus: () => { const bd = wBody("fokus"); if (bd) litFocus([...bd.querySelectorAll(".v8-fi")].map((x) => x.dataset.t)); },
    clear: async () => {                       // Labor-Chips weg, echte Meldungen zurueck
      await Promise.all(["v8-r1", "v8-r2"].flatMap((r) => [...(($(r) || document).querySelectorAll("#" + r + " .v8-c"))].map((c) => hideChip(r, c.dataset.k))));
      LABN = null; renderFocus();
      renderMsgsStatic();
    },
    days: (n) => {                             // Trainingsserie fuer Kamin + Kalender; null = echte Daten
      ACT = null;
      if (n != null) {
        const per = {}, t = new Date();
        for (let i = 0; i < n; i++) { per[dkey(t)] = 12 + (i * 7) % 30; t.setDate(t.getDate() - 1); }
        ACT = { days: per };
      }
      renderFire(); renderCalendar();
    },
  };

  if (window.__eventLab) {
    const show = (f) => async () => {
      const tb = document.querySelector('.tab-btn[data-tab="status"]'); if (tb && !tb.classList.contains("on")) tb.click();
      const D = ((await report()).dossier || []).filter((d) => d.n > 0), d = D.find((x) => x.token === "deflection") || D[0]; if (!d) return;
      mnShown = ""; const b = $("v8-meas"); if (b) b.dataset.h = "";
      LABN = f(d); renderFocus();
    };
    window.__eventLab.add("Status", "Motiv wird neu vermessen", show((d) => ({ phase: "vermessen",
      remeasure: [{ token: d.token, label: d.label, elo: 1841, band: 1800, acc: 0.67, n: 18, next: 2100, have: 2, total: 5, need: 3 }] })));
    window.__eventLab.add("Status", "Motiv wieder vermessen", show((d) => ({ phase: "fokus", remeasure: [], done: { token: d.token, label: d.label, bp: 2100 } })));
  }

  // ---- Ablauf -----------------------------------------------------------------
  let busy = false, again = false;
  async function renderAnalyse() {
    const an = tab("analyse"); if (!an || an.hidden) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      buildAnalyse();
      await report();
      await Promise.all([renderTable(), renderTarget(), renderTempo(), renderProfile(), renderMistakes()].map((p) => p.catch(() => {})));
    } catch (_) { /* naechster Anlauf */ }
    busy = false;
    if (again) { again = false; renderAnalyse(); }
  }
  let aT = null;
  function scheduleAnalyse() { clearTimeout(aT); aT = setTimeout(() => { REP = null; STATS = {}; MH = null; MIST = null; renderAnalyse(); }, 1500); }

  async function init() {
    try { const p = await getJson("/api/profiles"); PROFILE = p.active || "standard"; } catch (_) { /* Standard */ }
    MS = ssGet(msKey(), { kombi: null, err: {} });
    if (!MS || typeof MS !== "object" || !MS.err) MS = { kombi: null, err: {} };
    renderMsgsStatic();
    renderWidgets();
    watchRadar();
    // Status wird von app.js neu gezeichnet: Meldungen/Widgets haengen ausserhalb und bleiben
    document.addEventListener("click", (e) => {
      const tb = e.target.closest(".tab-btn");
      if (tb && tb.dataset.tab === "analyse") setTimeout(renderAnalyse, 60);
      if (tb && tb.dataset.tab === "status") setTimeout(renderWidgets, 60);
      const h = e.target.closest('.collapser[data-target="sec-mastery"],.collapser[data-target="sec-pattern"],.collapser[data-target="mz-mistakes"]');
      if (h) setTimeout(() => { renderTempo(); renderProfile(); renderMistakes(); }, 150);
    }, true);
    const cs = $("collection-select");
    if (cs) cs.addEventListener("change", () => { REP = null; setTimeout(() => { renderWidgets(); renderAnalyse(); }, 300); });
    setTimeout(renderAnalyse, 300);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(init, 200));
  else setTimeout(init, 200);
})();
