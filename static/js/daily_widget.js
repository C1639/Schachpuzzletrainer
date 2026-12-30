/* Widget "Heute" im Status: Leistung des Tages bzw. der laufenden Sitzung.
 *
 * Die Quote allein sagt wenig (leichte Puzzles -> 90 %). Darum wird aus den letzten 90 Tagen
 * gerechnet, wie viele dieser Puzzles du sonst geloest haettest, und damit verglichen.
 * Nutzt nur vorhandene Endpunkte (/api/detail, /api/speed-norm), speichert nichts.
 * Platz und Ausblenden kommen aus v188.js (WIDGETS, Eintrag "tag").
 */
(function () {
  "use strict";
  if (window.__dailyWidget) return;
  window.__dailyWidget = true;

  const PAUSE = 30 * 60000;  // laengere Pause = neue Sitzung
  const MIN = 8;             // darunter kein Urteil
  const G = "#5fae7e", R = "#d8664f";
  const getJson = async (u) => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  const lsGet = () => { try { return localStorage.getItem("daily.mode") || "tag"; } catch (_) { return "tag"; } };
  const lsSet = (v) => { try { localStorage.setItem("daily.mode", v); } catch (_) { /* gesperrt */ } };
  let mode = lsGet(), recent = null, base = null, norm = null, seq = 0;

  const css = document.createElement("style");
  css.id = "daily-css";
  css.textContent = `
.v8-w[data-w="tag"] .v8-wh .dw-t{margin-left:auto;margin-right:18px;display:inline-flex;gap:2px}
.dw-t button{font:inherit;letter-spacing:.04em;border:none;background:transparent;color:var(--muted);cursor:pointer;padding:1px 7px;border-radius:99px;text-transform:none}
.dw-t button.on{background:color-mix(in srgb,var(--muted) 22%,transparent);color:#fff}
.dw{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 14px;align-items:center}
.dw-n{font:700 22px/1.1 'JetBrains Mono',monospace;color:#e6ebf0;white-space:nowrap}
.dw-n.up{color:#7fd39b}.dw-n.down{color:#f0937c}
.dw-l{font-size:11px;color:var(--muted);line-height:1.35}
.dw-d{min-width:0;height:46px}.dw svg{display:block;width:100%;height:46px}
.dw-f{grid-column:1/-1;font-size:11px;color:var(--muted);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dw-f b{color:#e6ebf0;font-weight:500}`;
  document.head.appendChild(css);

  const dayKey = (d) => d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  // Eigene Loesekurve: Chance in Abhaengigkeit vom Puzzle-Rating (zwei Werte, Newton-Schritte)
  function curve(recs) {
    let a = 0.8, b = -1.4;
    for (let k = 0; k < 60; k++) {
      let ga = 0, gb = 0, haa = 1e-6, hab = 0, hbb = 1; // hbb=1: leichte Daempfung bei wenig Daten
      gb -= (b + 1.4);
      for (const r of recs) {
        const z = (r.rating - 1700) / 400, p = sig(a + b * z), e = (r.correct ? 1 : 0) - p, v = p * (1 - p);
        ga += e; gb += e * z; haa += v; hab += v * z; hbb += v * z * z;
      }
      const det = haa * hbb - hab * hab, cut = (x) => Math.max(-1, Math.min(1, x)); // sonst kippt es bei schiefen Daten
      const da = cut((ga * hbb - gb * hab) / det), db = cut((gb * haa - ga * hab) / det);
      a += da; b += db;
      if (Math.abs(da) + Math.abs(db) < 1e-6) break;
    }
    return (rating) => sig(a + b * (rating - 1700) / 400);
  }

  function pick(recs) { // aelteste zuerst
    if (mode === "tag") { const k = dayKey(new Date()); return recs.filter((r) => dayKey(r.d) === k); }
    const out = [];
    for (let i = recs.length - 1; i >= 0; i--) {
      if (out.length && out[0].d - recs[i].d > PAUSE) break;
      out.unshift(recs[i]);
    }
    return out;
  }
  const prep = (j) => (j.records || []).filter((r) => r.rating && r.ts).map((r) => Object.assign(r, { d: new Date(r.ts) })).sort((x, y) => x.id - y.id);

  function dots(sel, W) { // W = echte Breite, damit die Punkte nicht mitschrumpfen
    const H = 46, n = sel.length;
    const lo = Math.min(...sel.map((r) => r.rating)), hi = Math.max(...sel.map((r) => r.rating), lo + 200);
    const step = Math.min(12, (W - 10) / Math.max(1, n - 1)), rad = n > 60 ? 2 : n > 30 ? 2.5 : 3.2;
    return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMinYMid meet">' + sel.map((r, i) =>
      '<circle cx="' + (5 + i * step).toFixed(1) + '" cy="' + (H - 5 - (r.rating - lo) / (hi - lo) * (H - 10)).toFixed(1) + '" r="' + rad +
      '" fill="' + (r.correct ? G : R) + '"><title>' + r.rating + (r.correct ? " gelöst" : " verpasst") + (r.sec ? " · " + Math.round(r.sec) + " s" : "") + "</title></circle>").join("") + "</svg>";
  }

  function tempo(sel) {
    if (!norm || !norm.bands) return "";
    const q = sel.filter((r) => r.correct && r.sec).map((r) => r.sec * 1000 / norm.bands[Math.floor(r.rating / norm.bandSize) * norm.bandSize]).filter((x) => isFinite(x));
    if (q.length < 5) return "";
    const p = Math.round((median(q) - 1) * 100);
    if (p >= 100) return "<b>" + (p / 100 + 1).toFixed(1).replace(".", ",") + "×</b> so lange wie sonst";
    return Math.abs(p) < 10 ? "Tempo wie sonst" : "<b>" + Math.abs(p) + " %</b> " + (p < 0 ? "schneller" : "langsamer") + " als sonst";
  }

  async function render(reload) {
    const w = document.querySelector('#v8-wgrid [data-w="tag"]');
    if (!w) return;
    const my = ++seq;
    if (reload || !recent) {
      let j; try { j = await getJson("/api/detail?days=2&limit=800"); } catch (_) { return; }
      if (my !== seq) return;
      recent = prep(j);
    }
    if (!base) {
      try {
        const [b, n] = await Promise.all([getJson("/api/detail?days=90&limit=3000"), getJson("/api/speed-norm")]);
        base = prep(b); norm = n;
        if (base.length < 80) base = prep(await getJson("/api/detail?days=0&limit=3000"));
      } catch (_) { base = []; }
      if (my !== seq) return;
    }
    w.querySelector(".v8-wh").innerHTML = '<span class="t">' + (mode === "tag" ? "Heute" : "Sitzung") + '</span><span class="dw-t">' +
      [["tag", "Tag"], ["sitzung", "Sitzung"]].map(([k, l]) => '<button type="button" data-dw="' + k + '"' + (k === mode ? ' class="on"' : "") + ">" + l + "</button>").join("") + "</span>";
    const bd = w.querySelector(".bd"), sel = window.__labDaily ? window.__labDaily(base) : pick(recent);
    if (!sel.length) { bd.innerHTML = '<span class="gen-hint">' + (mode === "tag" ? "Heute noch kein Puzzle." : "Noch keine Sitzung in den letzten zwei Tagen.") + "</span>"; return; }
    const ids = new Set(sel.map((r) => r.id)), ref = base.filter((r) => !ids.has(r.id));
    const ok = sel.filter((r) => r.correct).length, n = sel.length;
    let num = ok + "/" + n, cls = "", txt = "gelöst", tip = "";
    if (n >= MIN && ref.length >= 50) {
      const P = curve(ref), ps = sel.map((r) => P(r.rating)), ex = ps.reduce((s, p) => s + p, 0);
      const sd = Math.sqrt(ps.reduce((s, p) => s + p * (1 - p), 0)) || 1, d = ok - ex, rd = Math.round(d);
      num = (rd > 0 ? "+" : rd < 0 ? "−" : "±") + Math.abs(rd);
      cls = d > sd ? " up" : d < -sd ? " down" : "";
      txt = (cls === " up" ? "besser als sonst" : cls === " down" ? "schwächer als sonst" : "etwa wie sonst") + "<br>" + ok + " gelöst, normal " + Math.round(ex);
      tip = "Verglichen mit deiner eigenen Lösequote bei gleich schweren Puzzles (letzte 90 Tage). Farbig nur, wenn der Abstand größer ist als die übliche Schwankung (±" + Math.round(sd) + ").";
    } else if (n < MIN) txt = "gelöst<br>Vergleich ab " + MIN + " Puzzles";
    const mins = Math.round((sel[n - 1].d - sel[0].d) / 60000), tp = tempo(sel);
    bd.innerHTML = '<div class="dw" title="' + tip + '"><div><div class="dw-n' + cls + '">' + num + '</div><div class="dw-l">' + txt + "</div></div><div class=\"dw-d\"></div>" +
      '<div class="dw-f">Ø Rating <b>' + Math.round(sel.reduce((s, r) => s + r.rating, 0) / n) + "</b>" +
      (mode === "sitzung" && mins > 0 ? " · " + mins + " min" : "") + (tp ? " · " + tp : "") + "</div></div>";
    const host = bd.querySelector(".dw-d");
    host.innerHTML = dots(sel, Math.max(60, host.clientWidth || 120));
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dw]");
    if (b) { mode = b.dataset.dw; lsSet(mode); render(false); return; }
    const tb = e.target.closest(".tab-btn");
    if (tb && tb.dataset.tab === "status") setTimeout(() => render(true), 80);
  });
  window.addEventListener("pt:attempt", () => setTimeout(() => render(true), 350));
  window.__dailyRender = () => render(false);              // Event-Labor
  let tries = 0;
  (function wait() {
    if (document.querySelector('#v8-wgrid [data-w="tag"]')) { render(true); return; }
    if (++tries < 150) setTimeout(wait, 200);
  })();
})();
