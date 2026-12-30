/* lz_v2.js – Langzeitauswertung V2: Kopf in Boxgroesse mit Geist und Laterne, darunter PUZZLES und PARTIEN.
 *
 * Fest eingebaut am 29.12.2026, kein Schalter. Auftrag Marty im Board: Fassung 4 "ja sieht gut aus. darf nach
 * lichess legende absegnung so eingebaut werden", Fassung 5 "ja" mit Aenderungen an der Lichess-Legende
 * (Text "Von Anfang an dabei" weg, Motive moeglichst in einer Reihe, Geist wie geplant).
 *
 * Was es tut (nur in der Spalte; die Gesamtansicht ?lz=voll bleibt, wie sie ist):
 *  - Kopf: Rang, Performance und Trend 90 Tage in einem Kasten, so gross wie sein Inhalt. Daneben laeuft der
 *    Geist ohne Zimmer, eine Laterne schwebt hinter ihm her (Spirit mit Option calm: nur laufen und ab und zu
 *    der Blick in die Kamera).
 *  - PUZZLES: eine Flaeche mit vier Zeilen: Eloentwicklung, Motive, Quote und Fehlerursprung, Lichess Puzzle
 *    Vergleich (mit der kurzen Lichess-Legende). Die Zeilen klappen wie in PARTIEN (gemerkt in ui.pbund.zu,
 *    der Klick wird von partien_bund.js behandelt).
 *  - PARTIEN (partien_bund.js) steht darunter. Die frueheren Kacheln der Spalte sind ausgeblendet; sie stehen
 *    weiter in der Gesamtansicht.
 * Liest nur GET-Adressen. Schreibt nichts ausser der Auswahl ui.lzn.state, falls PARTIEN geschlossen war.
 * Zuruecknehmen: die Skript-Zeile in index.html streichen, oder im Browser localStorage ui.lzv2.off = "1".
 * Laden NACH lz_neu.js, partien_bund.js, spirit.js und motiv_symbole.js.
 */
(function () {
  "use strict";
  if (window.__lzv2) return;
  if (/[?&]lz=voll\b/.test(location.search)) return;
  try { if (localStorage.getItem("ui.lzn.off") === "1" || localStorage.getItem("ui.lzv2.off") === "1") return; } catch (_) { /* privat */ }
  const API = window.__lzv2 = { version: 1 };

  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const de = (n) => Math.round(n).toLocaleString("de-DE");
  const sgn = (n) => { n = Math.round(n); return (n > 0 ? "+" : n < 0 ? "\u2212" : "\u00b1") + Math.abs(n).toLocaleString("de-DE"); };
  const pkt = (v) => { const r = Math.round(v * 1000) / 10; return (r > 0 ? "+" : r < 0 ? "\u2212" : "\u00b1") + Math.abs(r).toFixed(1).replace(".", ","); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const T = (s) => (typeof window.__t === "function" ? window.__t(s) : s);
  const ico = (tok) => { const h = (typeof window.__motifIcon === "function" && window.__motifIcon(tok)) || ""; return h ? '<span class="v2-mi">' + h + "</span>" : ""; };
  const get = (u) => { const g = window.__ptGet; return (g ? g(u) : fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })).catch(() => null); };
  const ms = (ts) => new Date(ts).getTime();
  const NEU = '<svg class="v2-neu" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M5 2.2H2.6a.6.6 0 0 0-.6.6v6.6a.6.6 0 0 0 .6.6h6.6a.6.6 0 0 0 .6-.6V7M7.2 2h2.8v2.8M10 2L5.6 6.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const NEU_MASKE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M5 2.2H2.6a.6.6 0 0 0-.6.6v6.6a.6.6 0 0 0 .6.6h6.6a.6.6 0 0 0 .6-.6V7M7.2 2h2.8v2.8M10 2L5.6 6.4' fill='none' stroke='%23000' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";
  const CHEV = '<svg class="lzn-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // Namen fuer Motive, die nur die Legende kennt (dort ohne Umlaute)
  const EXTRA = { advancedPawn: "Vorger\u00fcckter Bauer", exposedKing: "Ungesch\u00fctzter K\u00f6nig", defensiveMove: "Verteidigungszug", discoveredCheck: "Abzugsschach", operaMate: "Opernmatt", pillsburysMate: "Pillsbury-Matt" };

  const CSS = [
    // die frueheren Kacheln der Spalte und der alte Kopf sind ausgeblendet
    '#lzn.lz-v2 .lzn-grid>.lzn-sec:not(.v2-sec):not([data-lzn="pbund"]){display:none!important}',
    "#lzn.lz-v2 .lzn-tiles{display:none!important}",
    ".lz-v2-on>#telemetry{display:none!important}",
    '#lzn.lz-v2 [data-lzn="pbund"]>.lzn-h .lzn-ib{display:none!important}',
    '#lzn.lz-v2 [data-lzn="pbund"]>.lzn-h,#lzn .lzn-sec.v2-sec>.lzn-h{padding:0 14px}',
    // Zeichen "oeffnet einen neuen Tab" auch an "Bericht oeffnen" (der Knopf gehoert partien_bund.js)
    '#lzn.lz-v2 .pb-bericht::after{content:"";display:inline-block;width:11px;height:11px;margin-left:6px;vertical-align:-1px;opacity:.85;background:currentColor;' +
      "-webkit-mask:" + NEU_MASKE + " center/contain no-repeat;mask:" + NEU_MASKE + " center/contain no-repeat}",
    // Kopf
    "#lzn .v2-kopf{display:flex;align-items:flex-start;gap:12px;grid-column:1/-1;margin:0 0 2px;min-width:0}",
    "#lzn .v2-tel{display:inline-flex;flex:none;background:var(--panel);border:1px solid var(--line);border-radius:8px;overflow:hidden}",
    "#lzn .v2-tel .tel-cell{padding:7px 14px 7px 12px;background:none;border:0;min-width:0}",
    "#lzn .v2-tel .tel-cell+.tel-cell{border-left:1px solid var(--line)}",
    "#lzn .v2-tel .tel-label,#lzn .v2-tel .tel-value,#lzn .v2-tel .tel-sub{white-space:nowrap}",
    "#lzn .v2-geist{position:relative;flex:1 1 auto;min-width:0;overflow:visible}",
    "#lzn .v2-geist.v2-ohne{display:none}",
    "#lzn .v2-g-box{position:absolute;left:0;top:0;height:100%;will-change:transform}",
    "#lzn .v2-g-box svg{display:block;width:100%;height:100%;overflow:visible;pointer-events:none}",
    "#lzn .v2-g-lat{position:absolute;left:0;top:50%;width:48px;height:48px;margin:-22px 0 0 -24px;will-change:transform;pointer-events:none}",
    "#lzn .v2-g-lat svg{display:block;width:48px;height:48px;overflow:visible}",
    // Sektion PUZZLES
    "#lzn .lzn-sec.v2-sec{grid-column:1/-1;background:none;border:0;padding:0;margin-top:4px}",
    "#lzn .lzn-sec.v2-sec>.lzn-h{gap:10px}",
    '#lzn .lzn-sec.v2-sec>.lzn-h b{font-family:"Space Grotesk",Inter,sans-serif;font-size:13px;letter-spacing:.1em;text-transform:uppercase;color:var(--brass,#c9c6c0);flex:none}',
    "#lzn .lzn-sec.v2-sec>.lzn-h small{flex:1 1 auto;display:flex;align-items:center;gap:10px;font-size:11px;min-width:0;white-space:nowrap}",
    '#lzn .lzn-sec.v2-sec>.lzn-h small::before{content:"";flex:1 1 auto;height:1px;background:var(--line)}',
    "#lzn .lzn-sec.v2-sec>.lzn-h .lzn-ctl{margin-left:0}",
    "#lzn .lzn-more .v2-neu{margin-left:6px;vertical-align:-1px;opacity:.85}",
    "#lzn .v2-root{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:0 14px;min-width:0}",
    "#lzn .v2-root .v2-mi{display:inline-block;width:16px;height:16px;flex:none;vertical-align:middle}#lzn .v2-root .v2-mi svg{display:block;width:16px;height:16px}",
    "#lzn .v2-elo{display:grid;grid-template-columns:130px minmax(0,1fr);gap:10px 20px;align-items:center}",
    "#lzn .v2-elo.l{grid-template-columns:170px minmax(0,1fr)}",
    "#lzn .v2-elo .pb-zl{gap:5px}",
    "#lzn .v2-elo .v2-kurve{max-width:520px;min-width:0}",
    "#lzn .v2-leg{display:flex;gap:14px;font-size:11px;color:var(--muted);margin:0 0 2px}",
    "#lzn .v2-leg i{display:inline-block;vertical-align:middle;margin-right:5px}",
    "#lzn .v2-zwei{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 26px;align-items:start}",
    "#lzn.v2-eng .v2-zwei,#lzn.v2-eng .v2-elo,#lzn.v2-eng .v2-elo.l{grid-template-columns:minmax(0,1fr)}",
    "#lzn .v2-tw{overflow-x:auto;min-width:0}",
    "#lzn .v2-tbl{border-collapse:collapse;width:100%;font-size:12px}",
    "#lzn .v2-tbl th{font-size:10.5px;font-weight:500;color:var(--muted);text-align:center;padding:0 8px 4px;white-space:nowrap;line-height:1.15}",
    "#lzn .v2-tbl th:first-child{text-align:left;padding-left:0}",
    '#lzn .v2-tbl td{padding:4px 8px;border-top:1px solid var(--line);text-align:center;white-space:nowrap;font:12px "JetBrains Mono",monospace;font-variant-numeric:tabular-nums}',
    "#lzn .v2-tbl td:first-child{text-align:left;padding-left:0;font:12px Inter,system-ui,sans-serif;width:99%}",
    "#lzn .v2-tbl td+td,#lzn .v2-tbl th+th{border-left:1px solid var(--line)}",
    "#lzn .v2-tbl td.elo{font-weight:600;font-size:13.5px;color:var(--text)}",
    "#lzn .v2-tbl .mot{display:inline-flex;align-items:center;gap:6px}",
    "#lzn .v2-tbl .up{color:var(--good)}#lzn .v2-tbl .dn{color:var(--bad)}#lzn .v2-tbl .mu{color:var(--muted)}",
    "#lzn .v2-sub{font-size:12px;font-weight:600;margin:0 0 6px;display:flex;align-items:baseline;gap:8px;min-width:0}",
    "#lzn .v2-sub small{font-weight:400;font-size:11px;color:var(--muted)}#lzn .v2-sub small.r{margin-left:auto;flex:none}",
    "#lzn .v2-knopf{display:flex;gap:8px;margin-top:10px}",
    "#lzn .v2-lm{display:flex;align-items:center;gap:7px;padding:2.5px 0}",
    "#lzn .v2-lm .n{flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    '#lzn .v2-lm b{font:600 12px "JetBrains Mono",monospace}#lzn .v2-lm .z{font-size:11px;color:var(--muted);white-space:nowrap}',
    "#lzn .v2-root .pb-ku{max-width:none}",
    // kurze Lichess-Legende
    "#lzn .lk-a p{margin:0 0 5px;font-size:12.5px;line-height:1.5;color:var(--muted)}#lzn .lk-a p b{color:var(--text);font-weight:600}#lzn .lk-a p:last-child{margin:0}",
    "#lzn .lk-a p.lk-1{white-space:nowrap;overflow:hidden}#lzn .lk-a p.lk-1 .it.weg{display:none}",
    "#lzn .lk-a p.lk-w b.a{color:var(--brass)}",
    "#lzn .lk-r{display:flex;align-items:stretch;margin-top:10px;min-width:0}",
    "#lzn .lk-p{padding:5px 9px 4px;min-width:0}",
    "#lzn .lk-p.da{flex:0 1 auto;background:color-mix(in srgb,var(--brass) 7%,transparent);border-right:1.5px solid var(--brass);border-radius:4px 0 0 4px}",
    "#lzn .lk-p.sp{flex:none}",
    "#lzn .lk-cap{display:flex;justify-content:space-between;gap:14px;font-size:10.5px;color:var(--muted);margin-bottom:6px;white-space:nowrap}",
    '#lzn .lk-cap b{font:600 10px "JetBrains Mono",monospace;color:var(--brass)}',
    "#lzn .lk-gr{display:flex;flex-wrap:wrap;gap:6px 9px;align-items:flex-end}",
    "#lzn .lk-g{display:inline-flex;flex-direction:column;align-items:center;gap:2px}",
    "#lzn .lk-g .ic{display:flex;align-items:center;gap:2px;height:16px}",
    "#lzn .lk-g .ic .v2-mi{display:block}",
    "#lzn .lk-g .ic i{display:block;width:5px;height:5px;margin:0 1px;border-radius:50%;background:var(--muted);opacity:.55}",
    '#lzn .lk-g .e{font:9px "JetBrains Mono",monospace;color:var(--muted)}',
    "#lzn .lk-p.sp .lk-g{opacity:.45}"
  ].join("");

  // ------------------------------------------------------------------ Daten
  let D = null, loading = null, lastLoad = 0, stale = true;
  let alleMotive = false, alleLichess = false;
  function load() {
    if (loading) return loading;
    lastLoad = Date.now(); stale = false;
    loading = Promise.all([
      get("/api/motif/history?days=182&points=200"),   // dieselbe Adresse wie lz_neu.js (ein Abruf)
      get("/api/motif/history?days=90&points=8"),      // je Motiv: Stand vor 90 Tagen und jetzt
      get("/api/weakness"), get("/api/report"), get("/api/profile"), get("/api/errors/types"), get("/api/activity"),
      get("/api/levels"), get("/api/legend"), get("/api/lichess/history?days=3650")
    ]).then((r) => {
      loading = null;
      D = { mh: r[0], h90: r[1], weak: r[2], rep: r[3], prof: r[4], et: r[5], act: r[6], lev: r[7], leg: r[8], lic: r[9] };
      render();
    }, () => { loading = null; });
    return loading;
  }
  function names() {
    const n = {};
    ((D.weak && D.weak.motifs) || []).forEach((m) => { n[m.token] = T(m.label); });
    ((D.lev && D.lev.themes) || []).forEach((t) => { if (!n[t.token]) n[t.token] = T(t.label); });
    Object.keys(EXTRA).forEach((k) => { if (!n[k]) n[k] = EXTRA[k]; });
    return n;
  }
  function delta(series, days) {                 // wie histDelta() in lz_neu.js, hier immer mit der Performance
    if (!series || !series.length) return 0;
    const cur = series[series.length - 1][1], lim = Date.now() - days * 864e5; let v = series[0][1];
    for (let i = 0; i < series.length; i++) { if (ms(series[i][0]) <= lim) v = series[i][1]; else break; }
    return cur - v;
  }
  function zu() { try { const v = JSON.parse(localStorage.getItem("ui.pbund.zu") || "[]"); return Array.isArray(v) ? v : []; } catch (_) { return []; } }
  function blk(key, titel, innen) {
    const istZu = zu().indexOf(key) >= 0;
    return '<div class="pb-blk' + (istZu ? " pb-zu" : "") + '" data-pb="' + key + '"><button type="button" class="pb-kopf" aria-expanded="' + (istZu ? "false" : "true") + '">' + CHEV +
      "<b>" + titel + '</b></button><div class="pb-innen">' + innen + "</div></div>";
  }
  const kv = (l, v, cls) => '<div class="pb-kv"><span>' + l + "</span><b" + (cls ? ' style="color:var(--' + cls + ')"' : "") + ">" + v + "</b></div>";
  const LEER = '<div class="pb-m">Noch keine Daten.</div>';

  // ------------------------------------------------------------------ Zeile 1: Eloentwicklung
  function aktiv() {
    const d = (D.act && D.act.days) || {}, keys = Object.keys(d).sort(); if (!keys.length) return { days: 0, perWeek: 0, wk: {} };
    const mon = (t) => { const m = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m; };
    const key = (t) => t.getFullYear() + "-" + ("0" + (t.getMonth() + 1)).slice(-2) + "-" + ("0" + t.getDate()).slice(-2);
    let total = 0; const wk = {};
    keys.forEach((k) => { total += d[k]; const m = key(mon(new Date(k + "T12:00:00"))); wk[m] = (wk[m] || 0) + d[k]; });
    const span = Math.max(1, Math.round((mon(new Date()) - mon(new Date(keys[0] + "T12:00:00"))) / 6048e5) + 1);
    return { days: keys.length, perWeek: Math.round(total / span), wk: wk };
  }
  function zeileElo(a) {
    const mh = D.mh, rep = D.rep, lev = D.lev;
    if (!mh || !mh.meanSeries || !mh.meanSeries.length) return LEER;
    const s = mh.meanSeries.map((p) => [ms(p[0]), p[1]]);
    const t0 = s[0][0], t1 = Math.max(Date.now(), t0 + 864e5), W = 440, X0 = 6, X1 = 346, x = (t) => X0 + (t - t0) / (t1 - t0) * (X1 - X0);
    const vals = s.map((p) => p[1]), cur = vals[vals.length - 1], vMin = Math.min.apply(null, vals) - 30, vMax = Math.max.apply(null, vals.concat([cur + 1])) + 60;
    const y = (v) => 112 - (v - vMin) / (vMax - vMin) * 100;
    const pts = s.map((p) => x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join(" L") + " L" + x(t1).toFixed(1) + " " + y(cur).toFixed(1);
    const tiers = ((lev && lev.tiers) || []).filter((t) => t.min > vMin + 20 && t.min < vMax + 40);
    const wMax = Math.max.apply(null, Object.keys(a.wk).map((k) => a.wk[k]).concat([1])), wW = Math.max(2, (X1 - X0) / Math.max(1, (t1 - t0) / 6048e5) * 0.72);
    const bars = Object.keys(a.wk).map((k) => {
      const tx = ms(k + "T12:00:00"); if (tx < t0 - 6048e5 || tx > t1) return "";
      const h = Math.max(1.5, a.wk[k] / wMax * 30);
      return '<rect x="' + x(Math.max(tx, t0)).toFixed(1) + '" y="' + (158 - h).toFixed(1) + '" width="' + wW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5" fill="#5b6676"/>';
    }).join("");
    const MON = ["Jan", "Feb", "M\u00e4r", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"]; let months = "";
    const step = Math.max(1, Math.ceil((t1 - t0) / (2592e6 * 7)));
    for (let dt = new Date(new Date(t0).getFullYear(), new Date(t0).getMonth() + 1, 1), i = 0; dt.getTime() < t1; dt.setMonth(dt.getMonth() + 1), i++) {
      if (i % step === 0) months += '<text x="' + x(dt.getTime()).toFixed(1) + '" y="172" font-size="9.5" fill="var(--muted)" font-family="JetBrains Mono,monospace">' + MON[dt.getMonth()] + "</text>";
    }
    const mono = 'font-family="JetBrains Mono,monospace"';
    const svg = '<svg viewBox="0 0 ' + W + ' 176" style="display:block;width:100%;height:auto" role="img" aria-label="Performance \u00fcber Zeit und Puzzles je Woche">' +
      tiers.map((t) => '<line x1="' + X0 + '" x2="' + X1 + '" y1="' + y(t.min).toFixed(1) + '" y2="' + y(t.min).toFixed(1) + '" stroke="var(--line)" stroke-dasharray="3 3"/><text x="' + (W - 2) + '" y="' + (y(t.min) + 3).toFixed(1) +
        '" text-anchor="end" font-size="9.5" ' + mono + ' fill="' + esc(t.color || "var(--muted)") + '">' + esc(T(String(t.name).replace("Grossmeister", "Gro\u00dfmeister"))) + " " + de(t.min) + "</text>").join("") +
      '<path d="M' + pts + '" fill="none" stroke="#35d0b3" stroke-width="2" stroke-linejoin="round"/><circle cx="' + x(t1).toFixed(1) + '" cy="' + y(cur).toFixed(1) + '" r="3" fill="#35d0b3"/>' +
      '<text x="' + (x(t0) + 8).toFixed(1) + '" y="' + (y(vals[0]) - 2).toFixed(1) + '" font-size="9.5" ' + mono + ' fill="var(--muted)">' + de(vals[0]) + "</text>" +
      '<text x="' + (x(t1) - 2).toFixed(1) + '" y="' + (y(cur) - 9).toFixed(1) + '" text-anchor="end" font-size="10.5" font-weight="600" ' + mono + ' fill="#35d0b3">' + de(cur) + "</text>" +
      '<line x1="' + X0 + '" x2="' + X1 + '" y1="158.5" y2="158.5" stroke="var(--line)"/>' + bars + months + "</svg>";
    const seit = (mh.meanNow || cur) - (mh.meanStart || vals[0]);
    return '<div class="v2-elo"><div class="pb-zl">' + kv("seit Start", sgn(seit), seit > 0 ? "good" : seit < 0 ? "bad" : "") +
      (rep && rep.n ? kv("gel\u00f6st", Math.round(rep.accuracy * 100) + " %") + (rep.medianSec ? kv("Median", Math.round(rep.medianSec) + " s") : "") : "") + kv("je Woche", de(a.perWeek)) + '</div><div class="v2-kurve">' +
      '<div class="v2-leg"><span><i style="width:14px;height:2px;background:#35d0b3"></i>Performance</span><span><i style="width:9px;height:9px;border-radius:2px;background:#5b6676"></i>Puzzles je Woche</span></div>' + svg + "</div></div>";
  }

  // ------------------------------------------------------------------ Zeile 2: Motive
  function zeileMotive(name) {
    const weak = D.weak, mot = (weak && weak.motifs) || []; if (!mot.length) return LEER;
    const elo = {}; ((D.lev && D.lev.themes) || []).forEach((t) => { elo[t.token] = t.rating; });
    const d90 = {}; let up = 0, dn = 0, eq = 0;
    ((D.h90 && D.h90.motifs) || []).forEach((m) => { const dl = Math.round(m.now - m.start); d90[m.token] = dl; if (dl > 0) up++; else if (dl < 0) dn++; else eq++; });
    const zeile = (m) => '<tr><td><span class="mot">' + ico(m.token) + esc(name[m.token] || T(m.label)) + '</span></td><td class="elo">' + (elo[m.token] ? de(elo[m.token]) : '<span class="mu">\u2013</span>') +
      '</td><td class="' + (d90[m.token] > 0 ? "up" : d90[m.token] < 0 ? "dn" : "mu") + '">' + (m.token in d90 ? sgn(d90[m.token]) : "\u2013") + '</td><td class="' + (m.diff < 0 ? "dn" : "up") + '">' + pkt(m.diff) + "</td></tr>";
    const tab = (titel, list) => '<div><div class="pb-sub">' + titel + "</div>" + (list.length ? '<div class="v2-tw"><table class="v2-tbl"><thead><tr><th>Motiv</th><th>Elo</th><th>90 Tage</th><th>gegen<br>normal</th></tr></thead><tbody>' + list.map(zeile).join("") + "</tbody></table></div>" : '<div class="pb-m">keins</div>') + "</div>";
    const kand = mot.filter((m) => alleMotive || m.n >= 20).sort((a, b) => a.diff - b.diff);
    const unter = kand.filter((m) => m.diff < 0), ueber = kand.filter((m) => m.diff >= 0).reverse();
    const amp = window.__lzn && typeof window.__lzn.ampel === "function" ? window.__lzn.ampel() : "";
    return (up + dn + eq ? '<div class="pb-m" style="margin-bottom:8px">Elo in 90 Tagen: <b>' + up + "</b> gestiegen \u00b7 <b>" + dn + "</b> gefallen \u00b7 <b>" + eq + "</b> unver\u00e4ndert</div>" : "") +
      (amp ? '<div class="v2-sub">Gegen normal je Bereich</div>' + amp : "") +
      '<div class="v2-zwei" style="margin-top:14px">' + tab(alleMotive ? "unter normal" : "am weitesten unter normal", alleMotive ? unter : unter.slice(0, 4)) +
      tab(alleMotive ? "\u00fcber normal" : "am weitesten \u00fcber normal", alleMotive ? ueber : ueber.slice(0, 4)) + "</div>" +
      '<div class="v2-knopf"><button type="button" class="lzn-more" data-v2="motive">' + (alleMotive ? "Weniger" : "Alle " + mot.length + " Motive") + "</button></div>";
  }

  // ------------------------------------------------------------------ Zeile 3: Quote und Fehlerursprung
  function zeileQuote() {
    const prof = D.prof, et = D.et;
    const col = (p) => (p < 50 ? "var(--bad)" : p < 75 ? "var(--brass)" : "var(--good)");
    const bs = ((prof && prof.buckets) || []).filter((b) => b.n > 0 && b.from <= 2400);
    let links = LEER;
    if (bs.length) {
      const solid = bs.filter((b) => b.n >= 10), band = solid.filter((b) => b.accuracy >= 0.6 && b.accuracy <= 0.8), edge = solid.find((b) => b.accuracy < 0.6), bits = [];
      if (band.length) bits.push("Zielband 60\u201380 %: <b>" + band[0].from + "\u2013" + band[band.length - 1].to + "</b>");
      if (edge) bits.push("Bruchkante ab <b>" + edge.from + "</b> (" + Math.round(edge.accuracy * 100) + " %)");
      links = '<div class="hs-strip">' + bs.map((b) => { const p = Math.round(b.accuracy * 100), c = col(p);
        return '<div class="hs-cell' + (b.n < 10 ? " thin" : "") + '" title="' + b.from + "\u2013" + b.to + ": " + p + " % von " + b.n + '"><span class="hs-pct" style="color:' + c + ";background:color-mix(in srgb, " + c + ' 22%, transparent)">' + p + '</span><span class="hs-lbl">' + b.from + "</span></div>"; }).join("") +
        "</div>" + (bits.length ? '<p class="hs-note">' + bits.join(" \u00b7 ") + "</p>" : "");
    }
    const ERR = [["falsche_idee", "#f08a5d"], ["gegenzug", "#e6c35c"], ["zu_schnell", "#8fb4ff"]];
    const tot = (et && et.total) || {}, ges = ERR.reduce((a, e) => a + (tot[e[0]] || 0), 0);
    let rechts = '<div class="pb-m">Keine Fehler im Zeitraum.</div>';
    if (ges > 0) {
      let wa = -Math.PI / 2, ps = ""; const pp = (a) => (46 + 45 * Math.cos(a)).toFixed(2) + " " + (46 + 45 * Math.sin(a)).toFixed(2);
      ERR.forEach((e) => { const n = tot[e[0]] || 0; if (!n) return; const da = n / ges * 2 * Math.PI;
        ps += n === ges ? '<circle cx="46" cy="46" r="45" fill="' + e[1] + '"/>' : '<path d="M46 46L' + pp(wa) + "A45 45 0 " + (da > Math.PI ? 1 : 0) + " 1 " + pp(wa + da) + 'Z" fill="' + e[1] + '" stroke="var(--panel)" stroke-width="1.5" stroke-linejoin="round"/>'; wa += da; });
      rechts = '<div class="pb-ku"><svg viewBox="0 0 92 92" role="img" aria-label="Fehlerarten">' + ps + '</svg><div class="pb-leg">' +
        ERR.map((e) => '<div><i style="background:' + e[1] + '"></i><span>' + esc(T((et.labels && et.labels[e[0]]) || e[0])) + '</span><b class="lzn-num">' + Math.round((tot[e[0]] || 0) / ges * 100) + " %</b></div>").join("") + "</div></div>";
    }
    return '<div class="v2-zwei"><div><div class="v2-sub">Leistung nach Puzzle-St\u00e4rke</div>' + links + '</div><div><div class="v2-sub">Fehlerarten' +
      (ges > 0 ? '<small class="r">' + (et.days ? "letzte " + et.days + " Tage \u00b7 " : "") + ges + " Fehler</small>" : "") + "</div>" + rechts + "</div></div>";
  }

  // ------------------------------------------------------------------ Zeile 4: Lichess Puzzle Vergleich + kurze Legende
  function legendeKurz(name) {
    const leg = D.leg, lev = D.lev;
    if (!leg || !leg.bands || !leg.motifs || !lev || !lev.average) return "";
    const B = leg.bands, THR = 2, du = lev.average, NIV = Math.round(du / 100) * 100;
    let bi = B.indexOf(NIV); if (bi < 0) bi = du < B[0] ? 0 : B.length - 1;
    const ok = (i) => !leg.bandCounts || leg.bandCounts[i] >= (leg.minBand || 0);
    const L = leg.motifs.map((m) => { let e = null; for (let i = 0; i < B.length; i++) if (ok(i) && m.shares[i] >= THR) { e = B[i]; break; } return { t: m.token, l: name[m.token] || T(m.label), entry: e, at: m.shares[bi] || 0 }; });
    const top = L.filter((r) => r.at >= THR).sort((a, b) => b.at - a.at).slice(0, 5);
    const neu = L.filter((r) => r.entry === NIV), sp = L.filter((r) => r.entry && r.entry > du).sort((a, b) => a.entry - b.entry);
    const liste = (a) => a.map((r) => "<b>" + esc(r.l) + "</b>").join(", ");
    // Satz 1 in einer Zeile: "Auf 1.800 am haeufigsten: ..." (kuerzen() blendet hinten aus, was nicht mehr passt)
    const s1 = top.length ? '<p class="lk-1">Auf ' + de(B[bi]) + " am h\u00e4ufigsten: " + top.map((r, i) => '<span class="it">' + (i ? ", " : "") + "<b>" + esc(r.l) + "</b> " + Math.round(r.at) + " %</span>").join("") + ".</p>" : "";
    const s2 = (neu.length ? "Neu auf " + de(NIV) + ": " + liste(neu) + ". " : "") + (sp.length ? "Ab " + de(sp[0].entry) + " dazu: " + liste(sp.filter((r) => r.entry === sp[0].entry)) + "." : "");
    // Warnung: ein Motiv, in dem man deutlich unter normal liegt, wird in den naechsten 200 Punkten haeufiger.
    // Schwaeche wie im Status: belegt (Hinweis/gesichert) oder deutlich (z <= -1), ab 20 Versuchen.
    // Haeufiger: Anteil 200 Punkte weiter mindestens 15 % und 0,5 Prozentpunkte hoeher.
    const wk = {}; ((D.weak && D.weak.motifs) || []).forEach((m) => { wk[m.token] = m; });
    const bj = Math.min(B.length - 1, bi + 2);
    const warn = bj > bi && ok(bj) ? leg.motifs.map((m) => {
      const k = wk[m.token]; if (!k || !(k.diff < 0) || !(k.n >= 20)) return null;
      if (!(k.level === "hinweis" || k.level === "gesichert" || (typeof k.z === "number" && k.z <= -1))) return null;
      const a = m.shares[bi] || 0, b = m.shares[bj] || 0; if (b < a * 1.15 || b - a < 0.5) return null;
      return { l: name[m.token] || T(m.label), a: a, b: b, d: k.diff };
    }).filter(Boolean).sort((x, y) => (y.b - y.a) - (x.b - x.a)).slice(0, 2) : [];
    const s3 = warn.length ? '<p class="lk-w"><b class="a">Achtung:</b> ' + warn.map((r, i) => (i ? "Ebenso " : "") + "<b>" + esc(r.l) + "</b>" + (i ? "" : " liegt bei dir unter normal (" + pkt(r.d) + ") und wird bis " + de(B[bj]) + " h\u00e4ufiger") +
      " (" + Math.round(r.a) + " \u2192 " + Math.round(r.b) + " %).").join(" ") + "</p>" : "";
    // Motive nach Einstiegs-Elo in einer Reihe: links bis zum eigenen Niveau, rechts was erst darueber kommt
    const stufen = {}; L.forEach((r) => { if (r.entry) (stufen[r.entry] = stufen[r.entry] || []).push(r); });
    const gruppe = (e) => { const rs = stufen[e].slice().sort((a, b) => (ico(b.t) ? 1 : 0) - (ico(a.t) ? 1 : 0));
      return '<span class="lk-g" title="ab ' + de(e) + ": " + esc(rs.map((r) => r.l).join(", ")) + '"><span class="ic">' + rs.map((r) => ico(r.t) || "<i></i>").join("") + '</span><span class="e">' + e + "</span></span>"; };
    const es = Object.keys(stufen).map(Number).sort((a, b) => a - b), da = es.filter((e) => e <= du), spE = es.filter((e) => e > du);
    const reihe = es.length ? '<div class="lk-r"><div class="lk-p da"><div class="lk-cap"><span>kommt schon vor</span><b>du ' + de(du) + '</b></div><div class="lk-gr">' + da.map(gruppe).join("") + "</div></div>" +
      (spE.length ? '<div class="lk-p sp"><div class="lk-cap"><span>kommt sp\u00e4ter</span></div><div class="lk-gr">' + spE.map(gruppe).join("") + "</div></div>" : "") + "</div>" : "";
    return '<div class="v2-sub" style="margin:18px 0 6px">Lichess-Legende<small>ab welcher Puzzle-Elo welche Motive vorkommen</small><small class="r"><button type="button" class="lzn-more" data-v2="legende" title="\u00d6ffnet die ganze Legende in einem neuen Tab">Ganze Legende' + NEU + "</button></small></div>" +
      '<div class="lk-a">' + s1 + (s2 ? "<p>" + s2 + "</p>" : "") + s3 + "</div>" + reihe;
  }
  function zeileLichess(name) {
    const lic = D.lic; let oben;
    if (lic && lic.n) {
      const all = (lic.motifs || []).filter((m) => m.n >= (alleLichess ? 10 : 40)).sort((a, b) => Math.abs(b.acc - b.normal) - Math.abs(a.acc - a.normal));
      const lt = alleLichess ? all : all.slice(0, 4);
      oben = '<div class="v2-elo l"><div class="pb-zl">' + kv("Versuche", de(lic.n)) + kv("gel\u00f6st", Math.round(lic.acc * 100) + " %") + (lic.normal != null ? kv("normal im Trainer", Math.round(lic.normal * 100) + " %") : "") +
        '</div><div><div class="pb-sub">' + (alleLichess ? "Abstand je Motiv" : "gr\u00f6\u00dfter Abstand je Motiv") + "</div>" +
        lt.map((m) => '<div class="v2-lm">' + ico(m.token) + '<span class="n">' + esc(name[m.token] || T(m.label)) + '</span><b style="color:var(--' + (m.acc >= m.normal ? "good" : "bad") + ')">' + Math.round(m.acc * 100) +
          ' %</b><span class="z">statt ' + Math.round(m.normal * 100) + " % \u00b7 " + de(m.n) + " Versuche</span></div>").join("") +
        (all.length > 4 || alleLichess ? '<div class="v2-knopf"><button type="button" class="lzn-more" data-v2="lichess">' + (alleLichess ? "Weniger" : "Alle Motive") + "</button></div>" : "") + "</div></div>";
    } else oben = '<div class="pb-m">Keine Lichess-Versuche geladen. Die Anbindung ist freiwillig.</div>';
    return oben + legendeKurz(name);
  }

  // ------------------------------------------------------------------ Kopf: Kasten in Boxgroesse, daneben der Geist
  function kopf(grid) {
    let k = $(".v2-kopf", grid);
    if (!k) { k = document.createElement("div"); k.className = "v2-kopf"; k.innerHTML = '<div class="v2-tel"></div><div class="v2-geist" aria-hidden="true"></div>'; grid.insertBefore(k, grid.firstChild); }
    else if (grid.firstChild !== k) grid.insertBefore(k, grid.firstChild);
    const tel = $("#telemetry"), box = $(".v2-tel", k); let html = "";
    [].slice.call(tel ? tel.children : []).filter((c) => c.classList.contains("tel-cell") && !c.classList.contains("lzn-cell")).slice(0, 2).forEach((c) => {
      const n = c.cloneNode(true); n.className = "tel-cell"; n.removeAttribute("id"); [].forEach.call(n.querySelectorAll("[id]"), (e) => e.removeAttribute("id"));
      const v = n.querySelector(".tel-value");
      if (v && /^\d{4,5}$/.test(v.textContent.trim())) { const span = v.querySelector("span"); (span || v).textContent = de(Number(v.textContent.trim())); }
      html += n.outerHTML;
    });
    const s = D && D.mh && D.mh.meanSeries;
    if (s && s.length) { const d90 = Math.round(delta(s, 90));
      html += '<div class="tel-cell"><div class="tel-label">Trend 90 Tage</div><div class="tel-value' + (d90 > 0 ? " up" : d90 < 0 ? " down" : "") + '">' + sgn(d90) + '</div><div class="tel-sub">30 Tage: ' + sgn(delta(s, 30)) + "</div></div>"; }
    if (box.__h !== html) { box.innerHTML = html; box.__h = html; }
    const g = $(".v2-geist", k), h = box.offsetHeight;
    if (h) { g.style.height = h + "px"; geistStart(g); geistMass(); }
  }

  // ------------------------------------------------------------------ Geist ohne Zimmer, die Laterne schwebt hinter ihm her
  const WIN = { hw: 500, top: 860, bot: 24 };     // Fenster um den Fusspunkt des Geists, in seinen eigenen Einheiten (gemessen 29.12.2026)
  const LATERNE = '<svg viewBox="-340 -340 680 680" aria-hidden="true"><defs><radialGradient id="v2-lat-glow"><stop offset="0" stop-color="#ffd27a" stop-opacity=".55"/><stop offset=".45" stop-color="#ffb84d" stop-opacity=".22"/><stop offset="1" stop-color="#ffb84d" stop-opacity="0"/></radialGradient></defs>' +
    '<circle r="340" fill="url(#v2-lat-glow)"/><g transform="translate(0 30) rotate(-6) scale(1.15)" stroke="#2a2118" stroke-width="14" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M0 -215a34 34 0 1 1 .1 0" fill="none" stroke="#b98a3a" stroke-width="16"/><path d="M-70 -120L-46 -170H46L70 -120Z" fill="#8a6427"/><rect x="-78" y="-122" width="156" height="26" rx="8" fill="#b98a3a"/>' +
    '<rect x="-62" y="-96" width="124" height="176" rx="14" fill="#ffd77a"/><path d="M0 -40c26 30 30 52 0 84c-30 -32 -26 -54 0 -84z" fill="#ff9a2e" stroke="none"/><path d="M0 -6c12 16 14 28 0 44c-14 -16 -12 -28 0 -44z" fill="#fff1bf" stroke="none"/>' +
    '<path d="M-22 -96V80M22 -96V80" fill="none" stroke-width="9" opacity=".55"/><rect x="-78" y="78" width="156" height="28" rx="8" fill="#b98a3a"/><path d="M-40 106h80l-14 26h-52z" fill="#8a6427"/></g></svg>';
  const RUHIG = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  let G = null;
  function geistStart(host) {
    if (G || !window.Spirit || typeof window.Spirit.mount !== "function") return;
    host.innerHTML = '<div class="v2-g-lat">' + LATERNE + '</div><div class="v2-g-box"></div>';
    const box = $(".v2-g-box", host), lat = $(".v2-g-lat", host);
    let sp = null; try { sp = window.Spirit.mount(box, { auto: false, manual: true, calm: true }); } catch (_) { sp = null; }
    const svg = sp && sp.svg, gh = svg && svg.querySelector('g[data-p="ghost"]'), world = svg && svg.querySelector('g[data-p="world"]');
    if (!gh || !world) { if (sp) sp.destroy(); host.textContent = ""; host.classList.add("v2-ohne"); G = { tot: true }; return; }
    // Zimmer ausblenden: alle Geschwister entlang der Kette vom Geist bis zur Zeichnung (der Geist selbst bleibt unberuehrt)
    for (let k = gh; k && k !== svg; k = k.parentNode) [].forEach.call(k.parentNode.children, (c) => { if (c !== k && !/^defs$/i.test(c.tagName)) c.style.display = "none"; });
    svg.setAttribute("aria-label", "Kleiner Geist mit Sense, eine Laterne schwebt hinter ihm her");
    G = { sp: sp, host: host, box: box, lat: lat, svg: svg, gh: gh, world: world, px: null, lx: null, dir: 1, next: 1.2, plan: "", t: 0, last: 0, raf: 0, W: 0, bw: 0 };
    if (window.IntersectionObserver) new IntersectionObserver(geistKick).observe(host);
    document.addEventListener("visibilitychange", geistKick);
  }
  function geistMass() {                          // Groesse des Streifens: Kasten des Geists im Seitenverhaeltnis seines Fensters
    const g = G; if (!g || g.tot) return;
    const h = g.host.clientHeight, W = g.host.clientWidth;
    g.bw = Math.round(h * 2 * WIN.hw / (WIN.top + WIN.bot)); g.W = W;
    g.box.style.width = g.bw + "px";
    g.host.classList.toggle("v2-leer", W < g.bw + 110);
    g.box.style.visibility = g.lat.style.visibility = W < g.bw + 110 ? "hidden" : "";
    // nur bei geaenderter Groesse sofort neu zeichnen: sonst kaeme bei jedem Neuzeichnen des Kopfs ein Extra-Schritt in die Bewegung
    if (g.mW !== W || g.mH !== h) { g.mW = W; g.mH = h; geistBild(0); }
    geistKick();
  }
  function geistBild(dt) {
    const g = G; if (!g || g.tot || !g.W) return;
    g.sp.tick(dt);
    const re = /translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)\s*scale\(([-\d.e]+)/;
    const mg = re.exec(g.gh.getAttribute("transform") || ""), mw = re.exec(g.world.getAttribute("transform") || "");
    if (!mg || !mw) return;
    const z = +mw[3], s = Math.abs(+mg[3]) * z, ax = +mw[1] + z * +mg[1], ay = +mw[2] + z * +mg[2];
    // der Ausschnitt folgt dem Geist und haelt ihn gleich gross: die Sense ist immer ganz zu sehen
    g.svg.setAttribute("viewBox", (ax - WIN.hw * s).toFixed(1) + " " + (ay - WIN.top * s).toFixed(1) + " " + (2 * WIN.hw * s).toFixed(1) + " " + ((WIN.top + WIN.bot) * s).toFixed(1));
    g.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    // sein Platz im Zimmer (x von -720 bis 720) wird zum Platz im Streifen
    // ungerundeter Platz (gx) und Bruchteile von Pixeln: mit gerundeten Werten ruckelten Geist und Laterne von Bild zu Bild
    const st = g.sp.state(), wx = typeof st.gx === "number" ? st.gx : st.x;
    const rand = 48, x = rand + clamp((wx + 720) / 1440, 0, 1) * Math.max(0, g.W - g.bw - 2 * rand);
    if (g.px != null && Math.abs(x - g.px) > 0.02) g.dir = x > g.px ? 1 : -1;
    g.px = x;
    g.box.style.transform = "translate3d(" + x.toFixed(3) + "px,0,0)";
    const ziel = x + g.bw / 2 - g.dir * 36;       // die Laterne haelt sich auf der Seite, von der er kommt
    g.lx = g.lx == null ? ziel : g.lx + (ziel - g.lx) * (1 - Math.exp(-dt * 2.4));   // unabhaengig von der Bildrate
    g.t += dt;
    g.lat.style.transform = "translate3d(" + g.lx.toFixed(3) + "px," + (Math.sin(g.t * 1.7) * 2).toFixed(3) + "px,0)";
    g.next -= dt;
    if (g.next <= 0) {                            // nur laufen, ab und zu der Blick in die Kamera
      const cam = g.plan !== "camera" && Math.random() < 0.15;
      g.plan = cam ? "camera" : "stroll"; g.sp.go(g.plan);
      g.next = cam ? 4.5 + Math.random() * 2 : 6 + Math.random() * 8;
    }
  }
  function geistLauf(ts) {
    const g = G; if (!g || g.tot) return; g.raf = 0;
    if (RUHIG || document.hidden || g.host.offsetParent === null || !g.W || g.box.style.visibility === "hidden") { g.last = 0; return; }
    const dt = g.last ? Math.min(0.1, (ts - g.last) / 1000) : 0.016; g.last = ts;
    geistBild(dt);
    g.raf = requestAnimationFrame(geistLauf);
  }
  function geistKick() { const g = G; if (g && !g.tot && !g.raf) { g.last = 0; g.raf = requestAnimationFrame(geistLauf); } }
  API.geist = (name) => { const g = G; if (!g || g.tot) return false; g.plan = name; g.next = name === "camera" ? 5 : 7; const ok = g.sp.go(name); geistKick(); return ok; };   // Event-Labor
  API.geistBild = (dt) => geistBild(dt || 0.016);   // Pruefung ohne sichtbares Fenster

  // ------------------------------------------------------------------ Aufbau
  let tab = null, lzn = null, grid = null, oeffnet = false, eng = null;
  function partien() {
    if ($('.lzn-sec[data-lzn="pbund"]', grid)) return;
    if (oeffnet || !window.__lzn || !window.__lzn.refresh) return;
    oeffnet = true;                               // PARTIEN war geschlossen: ohne die Kacheln gaebe es keinen Weg zurueck
    try {
      let st = JSON.parse(localStorage.getItem("ui.lzn.state") || "null");
      if (!st || typeof st !== "object" || Array.isArray(st)) st = {};
      if (st.pbund !== "L") { st.pbund = "L"; localStorage.setItem("ui.lzn.state", JSON.stringify(st)); window.__lzn.refresh(); }
    } catch (_) { /* privat */ }
  }
  function render() {
    if (!grid || !D) return;
    const name = names(), a = aktiv();
    kopf(grid);
    let sec = $(".v2-puzzles", grid);
    if (!sec) {
      sec = document.createElement("section"); sec.className = "lzn-sec v2-sec v2-puzzles lzn-L";
      sec.innerHTML = '<div class="lzn-h"><b>Puzzles</b><small></small><span class="lzn-ctl"><button type="button" class="lzn-more" data-v2="voll" title="Komplette Langzeitauswertung in einem neuen Browser-Tab">Gesamtansicht' + NEU + '</button></span></div><div class="lzn-body"><div class="v2-root"></div></div>';
      sec.addEventListener("click", klick);
    }
    const k = $(".v2-kopf", grid); if (k.nextSibling !== sec) grid.insertBefore(sec, k.nextSibling);
    $(".lzn-h small", sec).textContent = (D.rep && D.rep.n ? de(D.rep.n) + " Versuche \u00b7 " : "") + a.days + " aktive Tage";
    const html = blk("v2-elo", "Eloentwicklung", zeileElo(a)) + blk("v2-motive", "Motive", zeileMotive(name)) + blk("v2-quote", "Quote und Fehlerursprung", zeileQuote()) + blk("v2-lichess", "Lichess Puzzle Vergleich", zeileLichess(name));
    const root = $(".v2-root", sec); if (root.__h !== html) { root.innerHTML = html; root.__h = html; }
    kuerzen();
    partien();
  }
  function kuerzen() {                            // Satz 1 der Legende bleibt einzeilig: hinten so viele Motive ausblenden, bis er passt (mindestens 3 bleiben)
    const p = grid && $(".lk-a p.lk-1", grid); if (!p || !p.clientWidth) return;
    const its = [].slice.call(p.querySelectorAll(".it")); its.forEach((e) => e.classList.remove("weg"));
    for (let i = its.length - 1; i >= 3 && p.scrollWidth > p.clientWidth + 1; i--) its[i].classList.add("weg");
  }
  function klick(ev) {
    const b = ev.target && ev.target.closest ? ev.target.closest("[data-v2]") : null; if (!b) return;
    const w = b.getAttribute("data-v2");
    if (w === "voll") window.open(location.pathname + "?lz=voll", "_blank");
    else if (w === "legende") window.open(location.pathname + "?lz=voll#legende", "_blank");
    else if (w === "motive") { alleMotive = !alleMotive; render(); }
    else if (w === "lichess") { alleLichess = !alleLichess; render(); }
  }
  const sichtbar = () => !!tab && tab.offsetParent !== null;
  let warte = 0;
  const bald = (f) => { clearTimeout(warte); warte = setTimeout(f, 80); };
  function start() {
    lzn = $("#lzn"); grid = lzn && $(".lzn-grid", lzn); tab = lzn && lzn.parentNode;
    if (!grid || !tab || !$("#telemetry")) return false;
    const st = document.createElement("style"); st.id = "lzv2-style"; st.textContent = CSS; document.head.appendChild(st);
    lzn.classList.add("lz-v2"); tab.classList.add("lz-v2-on");
    const mass = () => { const w = lzn.clientWidth; if (!w) return; const e = w < 560; if (e !== eng) { eng = e; lzn.classList.toggle("v2-eng", e); } geistMass(); kuerzen(); };
    if (window.ResizeObserver) new ResizeObserver(mass).observe(lzn); else window.addEventListener("resize", mass);
    if (window.MutationObserver) {
      new MutationObserver(() => bald(() => { if (D) { partien(); kopf(grid); } })).observe(grid, { childList: true });
      new MutationObserver(() => bald(() => { if (D) kopf(grid); })).observe($("#telemetry"), { childList: true, subtree: true, characterData: true });
    }
    document.addEventListener("click", (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest('.tab-btn[data-tab="overview"]') : null;
      if (b) setTimeout(() => { mass(); if (!D || stale || Date.now() - lastLoad > 30000) load(); else geistKick(); }, 60);
    });
    window.addEventListener("pt:attempt", () => { stale = true; });
    setInterval(() => { if (sichtbar() && (stale || Date.now() - lastLoad > 120000)) load(); }, 20000);
    mass();
    if (sichtbar()) load();                       // sonst erst beim Oeffnen des Reiters
    API.reload = load;
    return true;
  }
  let n = 0; const timer = setInterval(() => { n++; if (start() || n > 80) clearInterval(timer); }, 500);
})();
