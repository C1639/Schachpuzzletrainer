/*
 * Puzzletrainer v183
 *  - Langzeitauswertung: Karte "Motiv-Elo" mit zwei Ansichten
 *      Aktuell   : je Motiv Stand zu Beginn des Zeitraums -> jetzt (Hantel), sortiert nach Elo
 *      Verlauf   : kleine Verlaufskurven je Motiv, gemeinsame Skala, Linie = Schnitt
 *    Zeitraum 30 T / 90 T / 180 T / 1 Jahr / Alles, "Größere Ansicht" als Overlay.
 *  - Manuell-Modus: empfohlene Puzzle-Stärke (Motiv-Elo −70 … +130) am Rating-Regler,
 *    Regler stellt sich bei Modus-/Themenwechsel darauf ein.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const T = (s) => (typeof window.__t === "function" ? window.__t(s) : s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const UP = "#63b57e", DOWN = "#d1685f", FLAT = "#8a8f98", BRASS = "var(--brass,#e0a050)";
  const ico = (tok, px) => (typeof window.__motifIcon === "function" ? window.__motifIcon(tok) : "")
    .replace("<svg ", '<svg width="' + px + '" height="' + px + '" ');

  const css = document.createElement("style");
  css.id = "v183-css";
  css.textContent = [
    "#me-card{margin-top:10px}",
    "#me-card .me-head{display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none}",
    "#me-card .me-head .collapse-icon{margin-left:auto}",
    "#me-card.me-closed .me-body{display:none}",
    "#me-card:not(.me-closed) .collapse-icon{transform:rotate(180deg)}",
    ".me-ctrl{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:6px 0 8px}",
    ".me-seg{display:inline-flex;gap:3px}.me-seg .on{border-color:var(--brass);color:var(--brass)}",
    ".me-big{margin-left:auto}",
    ".me-nbox{display:inline-flex;align-items:center;gap:4px;cursor:pointer}",
    ".me-nbox input{width:46px;background:transparent;border:1px solid var(--line,#333);border-radius:4px;color:inherit;font:inherit;text-align:center;padding:0 2px}",
    ".me-sum{font-size:12px;color:var(--muted);margin-bottom:6px}",
    ".me-sum b{color:var(--text,#e8e6e3);font-family:'JetBrains Mono',monospace;font-weight:600}",
    // Hantel
    ".me-rows{display:flex;flex-direction:column;gap:1px}",
    ".me-row{display:grid;grid-template-columns:minmax(90px,150px) 1fr 74px;align-items:center;gap:8px;font-size:12px;min-height:19px;padding:0 2px;border-radius:3px}",
    ".me-row:hover{background:rgba(255,255,255,.04)}",
    ".me-name{display:flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".me-name svg{flex:none}",
    ".me-track{position:relative;height:14px}",
    ".me-track .me-mean{position:absolute;top:-2px;bottom:-2px;width:0;border-left:1px dashed rgba(224,160,80,.55)}",
    ".me-track .me-bar{position:absolute;top:6px;height:2px;border-radius:1px}",
    ".me-track .me-a,.me-track .me-b{position:absolute;top:2px;width:10px;height:10px;margin-left:-5px;border-radius:50%}",
    ".me-track .me-a{border:2px solid #8a8f98;background:var(--panel,#1b1f24);width:8px;height:8px;top:3px;margin-left:-4px}",
    ".me-val{font-family:'JetBrains Mono',monospace;font-size:11.5px;text-align:right;white-space:nowrap}",
    ".me-val i{font-style:normal;font-size:10.5px;margin-left:4px}",
    ".me-axis{display:grid;grid-template-columns:minmax(90px,150px) 1fr 74px;gap:8px;font-size:10px;color:var(--muted);margin-top:3px}",
    ".me-axis .me-ticks{position:relative;height:12px}.me-axis .me-ticks span{position:absolute;transform:translateX(-50%)}",
    // Kleine Vielfache
    ".me-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}",
    ".me-cell{border:1px solid var(--line,#2c3036);border-radius:6px;padding:5px 7px 3px}",
    ".me-cell-h{display:flex;align-items:center;gap:4px;font-size:11.5px;white-space:nowrap;overflow:hidden}",
    ".me-cell-h .me-n{overflow:hidden;text-overflow:ellipsis}",
    ".me-cell-h .me-v{margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:11px}",
    ".me-cell svg.me-sp{display:block;width:100%;height:36px;overflow:visible}",
    ".me-tip{position:fixed;z-index:990;pointer-events:none;background:#111417;border:1px solid #333;border-radius:5px;padding:4px 7px;font-size:11.5px;color:#ddd;display:none;white-space:nowrap}",
    ".me-legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11px;color:var(--muted);margin-top:6px}",
    ".me-legend span{display:inline-flex;align-items:center;gap:5px}",
    ".me-legend .k-a{width:8px;height:8px;border:2px solid #8a8f98;border-radius:50%}",
    ".me-legend .k-b{width:10px;height:10px;border-radius:50%;background:" + UP + "}",
    ".me-legend .k-m{width:0;height:12px;border-left:1px dashed rgba(224,160,80,.8)}",
    // Overlay
    "#me-big{position:fixed;inset:0;z-index:960;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)}",
    "#me-big .me-big-box{width:min(94vw,1100px);max-height:94vh;background:var(--panel,#1b1f24);border:1px solid var(--line,#333);border-radius:10px;",
    "padding:12px 18px;box-shadow:0 18px 50px rgba(0,0,0,.5);display:flex;flex-direction:column;overflow:hidden}",
    "#me-big .me-big-head{display:flex;align-items:center;gap:10px}#me-big .me-big-head h3{margin:0;font-size:15px}#me-big .me-big-head button{margin-left:auto}",
    "#me-big .me-stock{max-width:900px}",
    "#me-big .me-row{min-height:17px}",
    // Empfehlung am Rating-Regler
    "#rec-flash{position:absolute;left:50%;top:50%;transform:translate(-50%,-44%);z-index:40;pointer-events:none;opacity:0;",
    "display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 18px;border-radius:10px;",
    "background:rgba(16,19,23,.55);backdrop-filter:blur(2px);border:1px solid rgba(224,160,80,.35);box-shadow:0 8px 24px rgba(0,0,0,.25);transition:opacity .35s,transform .35s}",
    "#rec-flash.in{opacity:1;transform:translate(-50%,-50%)}#rec-flash.out{opacity:0;transform:translate(-50%,-56%)}",
    "#rec-flash .rf-k{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    "#rec-flash b{font:700 22px/1.15 'JetBrains Mono',monospace;color:var(--brass,#e0a050)}",
    "#rec-flash .rf-s{font-size:11px;color:var(--muted)}",
    "body.ui-noanim #rec-flash{transition:none}",
    // Aktien-Ansicht
    ".me-stock-h{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin:2px 0 4px}",
    ".me-stock-h select{max-width:220px}",
    ".me-tick{display:flex;align-items:baseline;gap:8px;margin-left:auto}",
    ".me-tick b{font:700 20px/1 'JetBrains Mono',monospace}",
    ".me-tick .chg{font:600 13px 'JetBrains Mono',monospace}",
    ".me-stock{position:relative}",
    ".me-stock svg{display:block;width:100%;height:auto;overflow:visible}",
    ".me-stock .me-gap{fill:transparent;cursor:help}.me-stock .me-gap:hover{fill:rgba(255,255,255,.08)}",
    ".me-stock .ax{font-size:10px;fill:var(--muted,#8a8f98);font-family:'JetBrains Mono',monospace}",
    ".me-hl{display:flex;gap:14px;font-size:11px;color:var(--muted);margin-top:4px}",
    ".me-hl b{color:var(--text,#e8e6e3);font-family:'JetBrains Mono',monospace;font-weight:600}",
    ".me-row{cursor:pointer}",
  ].join("");
  document.head.appendChild(css);

  // ================================================================== Motiv-Elo
  // v185: Standard = je Motiv die letzten N Versuche (N frei waehlbar, Start 30).
  // X-Achse = Versuche statt Kalendertage: Pausen fallen weg, man sieht die Entwicklung.
  let AUTO_N = 30;
  let view = "now", days = 0, data = null, loading = false;
  try {
    view = localStorage.getItem("me.view") || "now"; days = +(localStorage.getItem("me.days2") || 0);
    AUTO_N = Math.max(5, Math.min(500, +(localStorage.getItem("me.lastN") || 30) || 30));
  } catch (_) { /* */ }
  const PERIODS = [[30, "30 T"], [90, "90 T"], [180, "180 T"], [365, "1 Jahr"], [3650, "Alles"]];

  function mount() {
    const tab = document.querySelector('.tab-content[data-tab="overview"]');
    if (!tab || $("me-card")) return;
    const card = document.createElement("div");
    card.id = "me-card"; card.className = "collapsible me-closed";
    card.innerHTML = '<h3 class="sub-title me-head">' + T("Motiv-Elo") +
      ' <span class="gen-hint" style="font-weight:400">' + T("Stand und Entwicklung je Motiv") + '</span><span class="collapse-icon"></span></h3>' +
      '<div class="me-body"><div class="me-ctrl"><span class="me-seg" id="me-view">' +
      '<button type="button" class="ghost-btn small" data-v="now">' + T("Aktuell") + '</button>' +
      '<button type="button" class="ghost-btn small" data-v="trend">' + T("Verlauf") + "</button></span>" +
      '<span class="me-seg" id="me-days"><span class="ghost-btn small me-nbox" data-d="0" title="' + T("Je Motiv die letzten N Versuche – Zahl frei wählbar") + '">' +
      T("Letzte") + ' <input type="number" id="me-n" min="5" max="500" step="5" value="' + AUTO_N + '"> ' + T("Versuche") + "</span>" + PERIODS.map(([d, l]) => '<button type="button" class="ghost-btn small" data-d="' + d + '">' + T(l) + "</button>").join("") +
      '</span><button type="button" class="ghost-btn small me-big" id="me-bigbtn">⤢ ' + T("Größere Ansicht") + "</button></div>" +
      '<div id="me-out"><p class="gen-hint">' + T("Wird geladen …") + "</p></div></div>";
    const tl = $("tl-card");
    if (tl && tl.parentElement === tab) tab.insertBefore(card, tl);
    else {
      const fl = [...tab.querySelectorAll("h3, .lzx-head, .collapser-head")].find((h) => /Fehlerliste|Mistake/i.test(h.textContent));
      const anchor = fl ? (fl.closest(".collapsible, .lzx-card, section") || fl) : null;
      if (anchor && anchor.parentElement === tab) tab.insertBefore(card, anchor); else tab.appendChild(card);
    }
    card.querySelector(".me-head").addEventListener("click", () => {
      card.classList.toggle("me-closed");
      if (!card.classList.contains("me-closed")) load();
    });
    card.addEventListener("click", onCtrl);
    card.addEventListener("change", onN);
    marks();
  }
  function onN(e) {
    if (!e.target || e.target.id !== "me-n") return;
    AUTO_N = Math.max(5, Math.min(500, Math.round(+e.target.value || 30)));
    e.target.value = AUTO_N;
    try { localStorage.setItem("me.lastN", String(AUTO_N)); localStorage.setItem("me.days2", "0"); } catch (_) { /* */ }
    days = 0; marks(); load();
  }
  function marks() {
    document.querySelectorAll("#me-view [data-v]").forEach((b) => b.classList.toggle("on", b.dataset.v === view));
    document.querySelectorAll("#me-days [data-d]").forEach((b) => b.classList.toggle("on", +b.dataset.d === days));
  }
  function onCtrl(e) {
    const v = e.target.closest("[data-v]"), d = e.target.closest("[data-d]");
    if (v) { view = v.dataset.v; try { localStorage.setItem("me.view", view); } catch (_) { /* */ } marks(); draw(); return; }
    if (d && e.target.id === "me-n") return;
    if (d) { days = +d.dataset.d; try { localStorage.setItem("me.days2", String(days)); } catch (_) { /* */ } marks(); load(); return; }
    if (e.target.closest("#me-bigbtn")) openBig();
  }
  async function load() {
    if (loading) return;
    loading = true;
    try {
      const q = days ? "days=" + days : "last=" + AUTO_N;
      const r = await fetch("/api/motif/history?" + q + "&points=150", { cache: "no-store" });
      data = r.ok ? await r.json() : null;
    } catch (_) { data = null; }
    loading = false;
    draw();
  }
  const fmtD = (iso) => { try { const d = new Date(iso); return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" }); } catch (_) { return iso; } };
  const sign = (d) => (d > 0 ? "+" : d < 0 ? "−" : "±") + Math.abs(d);
  const colorOf = (d) => (d >= 10 ? UP : d <= -10 ? DOWN : FLAT);

  function draw() {
    const out = $("me-out");
    if (!out) return;
    if (!data || !data.motifs) { out.innerHTML = '<p class="gen-hint">' + T("Keine Daten.") + "</p>"; return; }
    const ms = data.motifs.filter((m) => m.now != null && m.n > 0);
    if (!ms.length) { out.innerHTML = '<p class="gen-hint">' + T("Noch keine Motiv-Elo – löse ein paar Puzzles.") + "</p>"; return; }
    const up = ms.filter((m) => m.now - m.start >= 10).length, dn = ms.filter((m) => m.now - m.start <= -10).length;
    const dm = (data.meanNow || 0) - (data.meanStart || 0);
    const sum = '<div class="me-sum">' + T("Schnitt") + " <b>" + data.meanNow + '</b> <span style="color:' + colorOf(dm) + '">' + sign(dm) + "</span> · " +
      up + " " + T("gestiegen") + ", " + dn + " " + T("gefallen") + " · " + (days ? T("seit") + " " + fmtD(data.cutoff) : T("je Motiv die letzten") + " " + AUTO_N + " " + T("Versuche")) + "</div>";
    out.innerHTML = sum + (view === "trend" ? drawTrend(ms) : drawNow(ms));
    out.querySelectorAll("[data-tip]").forEach((el) => {
      el.addEventListener("mouseenter", (e) => tip(e, el.dataset.tip));
      el.addEventListener("mousemove", (e) => tip(e));
      el.addEventListener("mouseleave", () => tip(null));
    });
    out.querySelectorAll(".me-row[data-tok]").forEach((row) => row.addEventListener("click", () => {
      pick = row.dataset.tok; view = "trend";
      try { localStorage.setItem("me.pick", pick); localStorage.setItem("me.view", view); } catch (_) { /* */ }
      tip(null); marks(); draw();
    }));
  }
  function drawNow(ms) {
    const rows = ms.slice().sort((a, b) => b.now - a.now);
    const all = rows.flatMap((m) => [m.start, m.now]).concat([data.meanNow]);
    const lo = Math.floor((Math.min(...all) - 20) / 50) * 50, hi = Math.ceil((Math.max(...all) + 20) / 50) * 50;
    const X = (v) => ((v - lo) / (hi - lo)) * 100;
    const mean = '<span class="me-mean" style="left:' + X(data.meanNow) + '%"></span>';
    const html = rows.map((m) => {
      const d = m.now - m.start, c = colorOf(d);
      const a = X(m.start), b = X(m.now);
      return '<div class="me-row" data-tok="' + m.token + '" data-tip="' + esc(m.label + ": " + m.start + " → " + m.now + " (" + sign(d) + ") · " + m.n + " " + T("Versuche")) + '">' +
        '<span class="me-name">' + ico(m.token, 13) + esc(T(m.label)) + "</span>" +
        '<span class="me-track">' + mean + '<span class="me-bar" style="left:' + Math.min(a, b) + "%;width:" + Math.abs(b - a) + "%;background:" + c + '"></span>' +
        '<span class="me-a" style="left:' + a + '%"></span><span class="me-b" style="left:' + b + "%;background:" + c + '"></span></span>' +
        '<span class="me-val">' + m.now + '<i style="color:' + c + '">' + sign(d) + "</i></span></div>";
    }).join("");
    const ticks = [];
    for (let v = lo; v <= hi; v += (hi - lo) > 600 ? 200 : 100) ticks.push('<span style="left:' + X(v) + '%">' + v + "</span>");
    return '<div class="me-rows">' + html + '</div><div class="me-axis"><span></span><span class="me-ticks">' + ticks.join("") + "</span><span></span></div>" +
      '<div class="me-legend"><span><i class="k-a"></i>' + (days ? T("Stand am") + " " + fmtD(data.cutoff) : T("Stand vor") + " " + AUTO_N + " " + T("Versuchen")) + '</span><span><i class="k-b"></i>' + T("jetzt") +
      '</span><span><i class="k-m"></i>' + T("Schnitt aller Motive") + "</span><span>" + T("Zeile anklicken = Verlauf") + "</span></div>";
  }
  // v184: Verlauf wie ein Aktienkurs - ein grosses Diagramm fuer ein Motiv (oder den Schnitt),
  // eigene Skala, Zeitachse, Fadenkreuz. Auswahl per Liste oder Klick auf eine Zeile in "Aktuell".
  let pick = "_mean";
  try { pick = localStorage.getItem("me.pick") || "_mean"; } catch (_) { /* */ }
  function seriesOf(ms) {
    if (pick === "_mean") return { label: T("Schnitt aller Motive"), start: data.meanStart, now: data.meanNow, series: data.meanSeries || [], token: null };
    return ms.find((m) => m.token === pick) || null;
  }
  function drawTrend(ms) {
    let m = seriesOf(ms);
    if (!m) { pick = "_mean"; m = seriesOf(ms); }
    const opts = '<option value="_mean"' + (pick === "_mean" ? " selected" : "") + ">" + T("Schnitt aller Motive") + "</option>" +
      ms.slice().sort((a, b) => String(a.label).localeCompare(String(b.label), "de")).map((x) =>
        '<option value="' + x.token + '"' + (x.token === pick ? " selected" : "") + ">" + esc(T(x.label)) + "</option>").join("");
    // Punkte = Elo nach jedem Versuch, gleichmaessig verteilt (Pausen ausgeblendet)
    let pts = (m.series || []).map((p) => [p[0], p[1]]);
    if (!pts.length) pts = [[data.cutoff, m.start]];
    if (pts[pts.length - 1][1] !== m.now) pts.push([new Date().toISOString(), m.now]);
    if (pts.length === 1) pts.push([new Date().toISOString(), m.now]);
    // v187: Versuche ohne Elo-Aenderung zusammenfassen - nur die Entwicklung bleibt
    pts = pts.filter((p, i) => i === 0 || i === pts.length - 1 || p[1] !== pts[i - 1][1]);
    const n = pts.length, vals = pts.map((p) => p[1]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max(10, (hi - lo) * 0.12); lo -= pad; hi += pad;
    const W = 640, H = 230, L = 8, R = 46, TP = 10, B = 22;
    const X = (i) => L + (i / Math.max(1, n - 1)) * (W - L - R);
    const Y = (v) => TP + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - TP - B);
    const start = pts[0][1], d = m.now - start, c = colorOf(d);
    const pct = start ? ((d / start) * 100).toFixed(1).replace(".", ",") : "0";
    const line = pts.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(p[1]).toFixed(1)).join(" ");
    const area = line + " L" + X(n - 1).toFixed(1) + " " + (H - B) + " L" + X(0).toFixed(1) + " " + (H - B) + " Z";
    const step = (hi - lo) > 400 ? 100 : (hi - lo) > 160 ? 50 : (hi - lo) > 60 ? 20 : 10;
    let grid = "";
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="rgba(255,255,255,.06)"/>' +
        '<text class="ax" x="' + (W - R + 6) + '" y="' + (Y(v) + 3.5).toFixed(1) + '">' + v + "</text>";
    }
    let xt = "";
    const ks = n < 5 ? [...Array(n).keys()] : [0, 1, 2, 3, 4].map((k) => Math.round((k * (n - 1)) / 4));
    let prevLbl = "";
    ks.forEach((i, k) => {
      if (fmtD(pts[i][0]) === prevLbl && k !== ks.length - 1) return;
      prevLbl = fmtD(pts[i][0]);
      xt += '<text class="ax" x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (k === 0 ? "start" : k === ks.length - 1 ? "end" : "middle") + '">' + fmtD(pts[i][0]) + "</text>";
    });
    // v187: Pausen sind herausgeschnitten - markiert als gestrichelte Bruchlinie mit Dauer
    const GAP_DAYS = 7;
    const gaps = [];
    for (let i = 1; i < n; i++) {
      const dd = (new Date(pts[i][0]).getTime() - new Date(pts[i - 1][0]).getTime()) / 86400000;
      if (dd >= GAP_DAYS) gaps.push([i, Math.round(dd)]);
    }
    // Dauer nur beim Darueberfahren (Tooltip), keine Beschriftung im Diagramm
    let brk = "", gapHits = "";
    gaps.forEach(([i, dd]) => {
      const x = (X(i - 1) + X(i)) / 2;
      brk += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + TP + '" y2="' + (H - B) + '" stroke="rgba(255,255,255,.28)" stroke-dasharray="2 3"/>' +
        '<path d="M' + (x - 4).toFixed(1) + " " + (H - B + 3) + " l3 -6 M" + (x + 1).toFixed(1) + " " + (H - B + 3) + ' l3 -6" stroke="rgba(255,255,255,.45)" stroke-width="1.2"/>';
      gapHits += '<rect class="me-gap" x="' + (x - 5).toFixed(1) + '" y="' + TP + '" width="10" height="' + (H - B - TP + 6) + '" data-tip="' +
        esc(T("Pause") + " " + dd + " " + (dd === 1 ? T("Tag") : T("Tage")) + " · " + fmtD(pts[i - 1][0]) + " – " + fmtD(pts[i][0])) + '"/>';
    });
    const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
    const mk = (i, txt, dy) => {
      const x = X(i), right = x > W - R - 40, left = x < L + 30;
      return '<circle cx="' + x.toFixed(1) + '" cy="' + Y(vals[i]).toFixed(1) + '" r="2.5" fill="' + c + '"/>' +
        '<text class="ax" x="' + (right ? x - 6 : left ? x + 6 : x).toFixed(1) + '" y="' + (Y(vals[i]) + (right || left ? 3.5 : dy)).toFixed(1) +
        '" text-anchor="' + (right ? "end" : left ? "start" : "middle") + '">' + txt + "</text>";
    };
    const gid = "meg" + Math.random().toString(36).slice(2, 7);
    const svg = '<svg viewBox="0 0 ' + W + " " + H + '">' +
      '<defs><linearGradient id="' + gid + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + c + '" stop-opacity=".28"/><stop offset="1" stop-color="' + c + '" stop-opacity="0"/></linearGradient></defs>' +
      grid + xt + brk +
      '<path d="' + area + '" fill="url(#' + gid + ')"/>' +
      '<path d="' + line + '" fill="none" stroke="' + c + '" stroke-width="2" stroke-linejoin="round"/>' +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(start).toFixed(1) + '" y2="' + Y(start).toFixed(1) + '" stroke="rgba(255,255,255,.22)" stroke-dasharray="2 4"/>' +
      (iMax !== iMin ? mk(iMax, Math.max(...vals), -6) + mk(iMin, Math.min(...vals), 13) : "") +
      '<circle cx="' + X(n - 1).toFixed(1) + '" cy="' + Y(m.now).toFixed(1) + '" r="3.5" fill="' + c + '" stroke="#1b1f24" stroke-width="1.5"/>' +
      '<g class="me-x" style="display:none"><line y1="' + TP + '" y2="' + (H - B) + '" stroke="rgba(255,255,255,.35)"/><circle r="3.5" fill="' + c + '" stroke="#1b1f24" stroke-width="1.5"/></g>' +
      '<rect class="me-hit" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + (H - B) + '" fill="transparent"/>' + gapHits + "</svg>";
    const tries = pick === "_mean" ? n - 1 : (m.changes != null ? m.changes : n - 1);
    const html = '<div class="me-stock-h"><select class="select" id="me-pick">' + opts + "</select>" +
      '<span class="me-tick">' + (m.token ? ico(m.token, 16) : "") + "<b>" + m.now + '</b><span class="chg" style="color:' + c + '">' + (d >= 0 ? "▲ " : "▼ ") + sign(d) +
      " (" + (d > 0 ? "+" : "") + pct + " %)</span></span></div>" +
      '<div class="me-stock" data-pts="' + esc(JSON.stringify(pts)) + '" data-lo="' + lo + '" data-hi="' + hi + '">' + svg + "</div>" +
      '<div class="me-hl"><span>' + sign(d) + " " + T("in") + " " + tries + " " + T("Versuchen") + "</span><span>" + T("Start") + " <b>" + start + "</b></span><span>" + T("Hoch") +
      " <b>" + Math.max(...vals) + "</b></span><span>" + T("Tief") + " <b>" + Math.min(...vals) + "</b></span>" +
      (pick !== "_mean" ? "<span>" + T("Schnitt aller Motive") + " <b>" + data.meanNow + "</b></span>" : "") +
      "<span>" + T("x-Achse: Versuche, Pausen ausgeblendet") + (gaps.length ? " (" + gaps.length + " " + T("Pausen ab") + " " + GAP_DAYS + " " + T("Tagen markiert") + ")" : "") + "</span></div>";
    setTimeout(() => wireStock(W, L, R, TP, B, H), 0);
    return html;
  }
  function wireStock(W, L, R, TP, B, H) {
    const box = document.querySelector("#me-out .me-stock"), sel = $("me-pick");
    if (sel) sel.addEventListener("change", () => { pick = sel.value; try { localStorage.setItem("me.pick", pick); } catch (_) { /* */ } draw(); });
    if (!box) return;
    const svg = box.querySelector("svg"), xg = svg.querySelector(".me-x"), hit = svg.querySelector(".me-hit");
    let pts; try { pts = JSON.parse(box.dataset.pts); } catch (_) { return; }
    const lo = +box.dataset.lo, hi = +box.dataset.hi, n = pts.length;
    const X = (i) => L + (i / Math.max(1, n - 1)) * (W - L - R);
    const Y = (v) => TP + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - TP - B);
    hit.addEventListener("mousemove", (e) => {
      const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(n - 1, Math.round(((x - L) / (W - L - R)) * (n - 1))));
      xg.style.display = "";
      xg.querySelector("line").setAttribute("x1", X(i)); xg.querySelector("line").setAttribute("x2", X(i));
      xg.querySelector("circle").setAttribute("cx", X(i)); xg.querySelector("circle").setAttribute("cy", Y(pts[i][1]));
      tip(e, (i ? T("Versuch") + " " + i + " · " : T("Start") + " · ") + fmtD(pts[i][0]) + ": " + pts[i][1]);
    });
    hit.addEventListener("mouseleave", () => { xg.style.display = "none"; tip(null); });
    svg.querySelectorAll(".me-gap").forEach((g) => {
      g.addEventListener("mouseenter", (e) => { xg.style.display = "none"; tip(e, g.dataset.tip); });
      g.addEventListener("mousemove", (e) => tip(e));
      g.addEventListener("mouseleave", () => tip(null));
    });
  }
  let tipEl = null;
  function tip(e, text) {
    if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "me-tip"; document.body.appendChild(tipEl); }
    if (!e) { tipEl.style.display = "none"; return; }
    if (text != null) tipEl.textContent = text;
    tipEl.style.display = "block";
    tipEl.style.left = Math.min(window.innerWidth - tipEl.offsetWidth - 8, e.clientX + 12) + "px";
    tipEl.style.top = (e.clientY + 14) + "px";
  }
  function openBig() {
    const card = $("me-card"), body = card && card.querySelector(".me-body");
    if (!body || $("me-big")) return;
    const ov = document.createElement("div");
    ov.id = "me-big";
    ov.innerHTML = '<div class="me-big-box"><div class="me-big-head"><h3>' + T("Motiv-Elo") + '</h3><button type="button" class="ghost-btn small" id="me-big-x">' +
      T("Schließen") + " ✕</button></div></div>";
    document.body.appendChild(ov);
    const btn = body.querySelector("#me-bigbtn"); if (btn) btn.hidden = true;
    ov.firstChild.appendChild(body);
    body.addEventListener("click", onCtrl);
    body.addEventListener("change", onN);
    const back = () => {
      body.removeEventListener("click", onCtrl); body.removeEventListener("change", onN);
      if (btn) btn.hidden = false;
      card.appendChild(body); ov.remove(); tip(null);
      document.removeEventListener("keydown", escK, true);
    };
    const escK = (e) => { if (e.key === "Escape") { e.stopPropagation(); back(); } };
    document.addEventListener("keydown", escK, true);
    ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("#me-big-x")) back(); });
    if (!data) load();
  }
  window.PT.onUiChange(mount);                 // B3: statt alle 800 ms

  // ================================================================== Empfehlung Rating-Regler
  // v184: Bereich vom Server (/api/rec-range): Elo der gewaehlten Motive, sonst derselbe Schnitt
  // wie die Schwaecheauswertung, -70 ... +130. Anzeige nur kurz eingeblendet ueber dem Brett,
  // nicht dauerhaft im Kopf. Der Regler stellt sich beim Wechsel auf "Manuell" und bei jeder
  // Themenaenderung ein; danach bleibt eine eigene Einstellung bis zum naechsten Wechsel.
  let lastSig = null, rec = null;
  const isManual = () => !!document.querySelector('#mode-pick [data-mode="manual"].on');
  const selThemes = () => [...document.querySelectorAll(".theme-opt[data-token] input:checked")].map((i) => i.closest(".theme-opt").dataset.token);
  async function fetchRec(themes) {
    try {
      const r = await fetch("/api/rec-range?themes=" + encodeURIComponent(themes.join(",")), { cache: "no-store" });
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }
  function applyRec() {
    const rMin = $("r-min"), rMax = $("r-max");
    if (!rec || !rMin || !rMax) return;
    rMin.step = "10"; rMax.step = "10";
    rMax.value = String(rec.hi); rMin.value = String(rec.lo);
    ["input", "change"].forEach((ev) => { rMin.dispatchEvent(new Event(ev, { bubbles: true })); rMax.dispatchEvent(new Event(ev, { bubbles: true })); });
  }
  function flashRec() {
    const host = document.querySelector(".board-frame") || document.querySelector(".board-col") || document.body;
    let el = $("rec-flash");
    if (!el) {
      el = document.createElement("div"); el.id = "rec-flash";
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      host.appendChild(el);
    }
    el.innerHTML = '<span class="rf-k">' + T("Empfohlene Puzzle-Stärke") + '</span><b>' + rec.lo + "–" + rec.hi + "</b>" +
      '<span class="rf-s">' + (rec.source === "motive" ? T("aus der Elo der gewählten Motive") : T("aus deinem Motiv-Schnitt")) + " · " + T("Regler eingestellt") + "</span>";
    el.classList.remove("out"); el.classList.add("in");
    clearTimeout(flashRec.t);
    flashRec.t = setTimeout(() => { el.classList.remove("in"); el.classList.add("out"); }, 4200);
  }
  async function tick() {
    if (!$("r-min")) return;
    const manual = isManual(), themes = selThemes();
    const sig = (manual ? "m" : "x") + "|" + themes.sort().join(",");
    if (sig === lastSig) return;
    lastSig = sig;
    if (!manual) return;
    rec = await fetchRec(themes);
    if (rec) { applyRec(); flashRec(); }
  }
  window.PT.onUiChange(tick);                  // B3: statt alle 700 ms
})();
