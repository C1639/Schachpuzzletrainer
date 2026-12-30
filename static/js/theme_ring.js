/* Themen-Menue, Ansicht "Zielscheibe": Motive eines Elo-Rings ueben, die noch nicht sitzen.
 *
 * - Ringe, Schwellen und Mindestzahl kommen aus v188.js (window.__v188target), Zahlen aus
 *   /api/utm/report - also genau das, was die Zielscheibe im Analyse-Reiter zeigt.
 * - Offen heisst: Quote unter der Schwelle ODER zu wenig Versuche.
 * - app.js fragt vor jedem Puzzle window.__ringPick(): ein Motiv im Wechsel, damit haeufige
 *   Motive seltene nicht verdraengen. Ohne Rang-Sperre, sonst bliebe Ring 2100 leer.
 * - Sitzt ein Motiv, faellt es aus der Auswahl; ist keins mehr offen, endet der Ring.
 */
(function () {
  "use strict";
  if (window.__themeRing) return;
  window.__themeRing = true;

  const T = () => window.__v188target || { BANDS: [1200, 1500, 1800, 2100], THR: { 1200: 0.8, 1500: 0.75, 1800: 0.65, 2100: 0.55 }, MIN_N: 10 };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const nm = (d) => { const n = window.__themeName ? window.__themeName(d.token) : null; return n && n !== d.token ? n : d.label; };
  const icon = (t) => (window.__motifIcon && window.__motifIcon(t)) || "";
  const busy = () => !!(window.__busy && window.__busy());
  const coll = () => ($("collection-select") || {}).value || "lichess";
  const pct = (x) => Math.round(x * 100);

  let view = "liste", band = null, kinds = { quote: true, daten: true }, off = new Set();
  let dossier = null, loading = null, served = {};
  let active = null; // { band, kinds, off }

  const css = document.createElement("style");
  css.id = "ring-css";
  css.textContent = `
#theme-panel.ring-view{width:380px;max-width:94vw;max-height:calc(100vh - 100px);overflow-y:auto}
#theme-panel.ring-view>.theme-opt,#theme-panel.ring-view>.theme-group-title{display:none}
.tr-seg{display:flex;gap:3px;padding:3px;margin:0 0 8px;border-radius:8px;background:color-mix(in srgb,var(--muted) 12%,transparent)}
.tr-seg button{flex:1;font:inherit;font-size:12px;padding:5px 0;border:none;border-radius:6px;background:transparent;color:var(--muted);cursor:pointer}
.tr-seg button.on{background:color-mix(in srgb,var(--muted) 28%,transparent);color:#fff}
.tr-top{display:flex;gap:14px;align-items:center}
.tr-top svg{width:150px;height:150px;flex:none}
.tr-ring{cursor:pointer}.tr-ring:hover .hit{fill:rgba(255,255,255,.06)}
.tr-info b.h{display:block;font-size:15px;color:#fff}.tr-info p{margin:3px 0 8px;font-size:12px;color:var(--muted);line-height:1.45}
.tr-k{display:flex;flex-direction:column;gap:5px}
.tr-k label{display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer}
.tr-k input{accent-color:var(--brass);width:15px;height:15px;margin:0}
.tr-k i{font-style:normal;color:var(--muted);margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:11.5px}
.tr-list{display:grid;grid-template-columns:1fr 1fr;gap:3px 8px;margin:10px 0}
.tr-m{display:flex;align-items:center;gap:6px;min-width:0;font:inherit;font-size:11.5px;padding:3px 6px;border:none;border-radius:6px;background:color-mix(in srgb,var(--muted) 10%,transparent);color:inherit;cursor:pointer;text-align:left}
.tr-m.off{opacity:.38;background:transparent}
.tr-m svg{width:16px;height:16px;flex:none}
.tr-m span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tr-m em{font-style:normal;margin-left:auto;color:var(--muted);font-family:'JetBrains Mono',monospace;font-size:10.5px;white-space:nowrap}
.tr-go{display:flex;gap:8px}
.tr-go button{flex:1;font:inherit;font-size:12.5px;font-weight:600;padding:8px;border-radius:8px;border:1px solid transparent;background:var(--brass);color:#14181d;cursor:pointer}
.tr-go button.sec{flex:none;background:transparent;border-color:color-mix(in srgb,var(--muted) 45%,transparent);color:inherit;font-weight:500}
.tr-go button:disabled{opacity:.45;cursor:default}
body.ring-on #rec-flash{display:none!important}`;
  document.head.appendChild(css);

  // ---- Daten ---------------------------------------------------------------
  const cell = (d, b) => { const c = (d.cells || []).find((x) => x.band === b); return c ? { n: c.n, acc: c.acc } : { n: 0, acc: 0 }; };
  function state(d, b) {
    const c = cell(d, b), t = T(), thr = t.THR[b];
    const kind = c.n < t.MIN_N ? "daten" : c.acc >= thr ? "sitzt" : "quote";
    const ok = Math.round(c.acc * c.n);
    // so viele richtige am Stueck fehlen mindestens
    const need = kind === "sitzt" ? 0 : Math.max(t.MIN_N - c.n, Math.ceil((thr * c.n - ok) / (1 - thr) - 1e-9), 1);
    return { kind, n: c.n, acc: c.acc, need };
  }
  const isDone = (b) => dossier.every((d) => state(d, b).kind === "sitzt");
  const firstOpen = () => T().BANDS.find((b) => !isDone(b)) || T().BANDS[T().BANDS.length - 1];
  const open = (b, k, o) => dossier.map((d) => ({ d, s: state(d, b) })).filter((x) => k[x.s.kind] && !(o && o.has(x.d.token)));
  function load(force) {
    if (loading) return loading;
    if (dossier && !force) return Promise.resolve();
    loading = window.PT.collectionReady.then(() => fetch("/api/utm/report?collection=" + encodeURIComponent(coll()), { cache: "no-store" }))
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((j) => {
        dossier = (j.dossier || []).slice();
        if (window.__labDossier) dossier = window.__labDossier(dossier);   // Event-Labor, nur Anzeige
        if (band == null && dossier.length) band = firstOpen();
      })
      .finally(() => { loading = null; });
    return loading;
  }

  // ---- Auswahl fuer app.js ---------------------------------------------------
  window.__ringPick = function () {
    if (!active || !dossier) return null;
    const list = open(active.band, active.kinds, active.off);
    if (!list.length) return null;
    list.sort((x, y) => (served[x.d.token] || 0) - (served[y.d.token] || 0) || x.s.n - y.s.n);
    const tok = list[0].d.token;
    served[tok] = (served[tok] || 0) + 1;
    return { token: tok, lo: active.band, hi: active.band + 299 };
  };
  function slider() {
    const a = $("r-min"), b = $("r-max"); if (!active || !a || !b) return;
    if (+a.value === active.band && +b.value === active.band + 300) return;
    a.value = String(active.band); b.value = String(active.band + 300);
    a.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function label() {
    const l = $("theme-btn-label"); if (!l) return;
    if (active) l.textContent = "Ring " + active.band + " · " + open(active.band, active.kinds, active.off).length;
    else if (window.__themeButton) window.__themeButton();
  }
  function start() {
    if (busy() || !dossier || !open(band, kinds, off).length) return;
    active = { band, kinds: Object.assign({}, kinds), off: new Set(off) }; served = {};
    document.body.classList.add("ring-on");
    slider(); label(); $("theme-panel").hidden = true;
    const man = document.querySelector('#mode-pick [data-mode="manual"]');
    if (man && !man.classList.contains("on")) man.click(); // laedt selbst
    else if (window.__loadPuzzle) window.__loadPuzzle();
  }
  function stop(reload) {
    if (!active) return;
    active = null; document.body.classList.remove("ring-on"); label(); draw();
    if (reload && !busy() && window.__loadPuzzle) window.__loadPuzzle();
  }

  // ---- Anzeige ---------------------------------------------------------------
  function target() {
    const B = T().BANDS, N = dossier.length, C = 75, r0 = 17, w = 14;
    const P = (a, r) => (C + r * Math.sin(a)).toFixed(2) + "," + (C - r * Math.cos(a)).toFixed(2);
    const g = N > 1 ? 0.02 : 0;
    let s = '<svg viewBox="0 0 150 150">';
    B.forEach((b, k) => {
      const ri = r0 + k * w + 1, ro = r0 + (k + 1) * w - 1, done = isDone(b), sel = b === band;
      s += '<g class="tr-ring" data-band="' + b + '"><title>Ring ' + b + "–" + (b + 299) + "</title>";
      dossier.forEach((d, i) => {
        const a0 = i / N * 2 * Math.PI + g, a1 = (i + 1) / N * 2 * Math.PI - g, L = a1 - a0 > Math.PI ? 1 : 0, st = state(d, b).kind;
        const f = done ? "#1a9a92" : st === "sitzt" ? "#3fe0d0" : st === "quote" ? "#59636f" : "#262d36";
        s += '<path d="M' + P(a0, ro) + " A" + ro + "," + ro + " 0 " + L + " 1 " + P(a1, ro) + " L" + P(a1, ri) + " A" + ri + "," + ri + " 0 " + L + " 0 " + P(a0, ri) +
          'Z" fill="' + f + '" fill-opacity="' + (sel ? 1 : 0.4) + '"/>';
      });
      if (done) s += [ro, ri].map((r) => '<circle cx="75" cy="75" r="' + r + '" fill="none" stroke="#8ff5e9" stroke-width=".8" stroke-opacity="' + (sel ? 1 : 0.5) + '"/>').join("");
      s += '<path class="hit" fill="transparent" fill-rule="evenodd" d="M' + C + "," + (C - ro - 1) + "a" + (ro + 1) + "," + (ro + 1) + " 0 1 1 -.01,0ZM" + C + "," + (C - ri + 1) + "a" + (ri - 1) + "," + (ri - 1) + ' 0 1 1 -.01,0Z"/>' +
        (sel ? '<circle cx="75" cy="75" r="' + (ro + 1) + '" fill="none" stroke="#fff" stroke-width="1.4"/>' : "") + "</g>";
    });
    return s + '<text x="75" y="79" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">' + band + "</text></svg>";
  }
  function draw() {
    const panel = $("theme-panel"); if (!panel) return;
    let host = panel.querySelector(".tr-host");
    if (!host) { host = document.createElement("div"); host.className = "tr-host"; panel.prepend(host); }
    panel.classList.toggle("ring-view", view === "ring");
    const seg = '<div class="tr-seg">' + [["liste", "Liste"], ["ring", "Zielscheibe"]].map(([k, l]) =>
      '<button type="button" data-trv="' + k + '"' + (k === view ? ' class="on"' : "") + ">" + l + "</button>").join("") + "</div>";
    if (view !== "ring") {
      host.innerHTML = seg + (active ? '<div class="tr-go" style="margin-bottom:8px"><button type="button" class="sec" style="flex:1" data-trstop="1">Ring ' + active.band + " läuft – beenden</button></div>" : "");
      return;
    }
    if (!dossier) {
      host.innerHTML = seg + '<p class="gen-hint">Lädt …</p>';
      load().then(draw).catch(() => { host.innerHTML = seg + '<p class="gen-hint">Zielscheibe konnte nicht geladen werden.</p>'; });
      return;
    }
    if (!dossier.length) { host.innerHTML = seg + '<p class="gen-hint">Noch keine Motive vermessen.</p>'; return; }
    const all = open(band, { quote: true, daten: true }), nq = all.filter((x) => x.s.kind === "quote").length, nd = all.length - nq;
    const list = open(band, kinds).sort((x, y) => x.s.need - y.s.need), cnt = list.filter((x) => !off.has(x.d.token)).length;
    const thr = pct(T().THR[band]), running = active && active.band === band;
    host.innerHTML = seg + '<div class="tr-top">' + target() + '<div class="tr-info"><b class="h">Ring ' + band + "–" + (band + 299) + "</b>" +
      "<p>" + (dossier.length - all.length) + " von " + dossier.length + " Motiven sitzen.<br>Ziel: " + thr + " % bei mind. " + T().MIN_N + " Versuchen.</p>" +
      '<div class="tr-k"><label><input type="checkbox" data-trk="quote"' + (kinds.quote ? " checked" : "") + ">Quote zu niedrig<i>" + nq + "</i></label>" +
      '<label><input type="checkbox" data-trk="daten"' + (kinds.daten ? " checked" : "") + ">Zu wenig Daten<i>" + nd + "</i></label></div></div></div>" +
      '<div class="tr-list">' + list.map((x) => '<button type="button" class="tr-m' + (off.has(x.d.token) ? " off" : "") + '" data-trm="' + esc(x.d.token) +
        '" title="' + esc(nm(x.d)) + ": " + (x.s.n ? pct(x.s.acc) + " % aus " + x.s.n + " Versuchen" : "noch keine Versuche") + ". Mindestens " + x.s.need + ' richtige in Folge bis zum Abschluss.">' +
        icon(x.d.token) + "<span>" + esc(nm(x.d)) + "</span><em>" + (x.s.kind === "quote" ? pct(x.s.acc) + " %" : x.s.n + "/" + T().MIN_N) + "</em></button>").join("") + "</div>" +
      (all.length ? "" : '<p class="gen-hint">Dieser Ring ist abgeschlossen.</p>') +
      '<div class="tr-go"><button type="button" data-trgo="1"' + (cnt && !busy() ? "" : " disabled") + ">" +
      (busy() ? "Während Test/Prüfung gesperrt" : running ? "Auswahl übernehmen (" + cnt + ")" : cnt + (cnt === 1 ? " Motiv üben" : " Motive im Wechsel üben")) + "</button>" +
      (active ? '<button type="button" class="sec" data-trstop="1">Beenden</button>' : "") + "</div>";
  }
  window.__themePanelHook = function () { draw(); if (active) label(); }; // app.js zeichnet die Liste nach jedem Versuch neu
  // Event-Labor: Zahlen neu holen (echt oder erfunden); show = gleich als Zielscheibe zeigen
  window.__themeRingReload = function (show) {
    if (show) view = "ring";
    if (!active) band = null;
    return load(true).then(() => { draw(); if (active) label(); }).catch(() => {});
  };

  document.addEventListener("click", (e) => {
    const p = e.target.closest("#theme-panel");
    if (p) {
      const g = (s) => e.target.closest(s);
      let b;
      if ((b = g("[data-trv]"))) { view = b.dataset.trv; e.stopPropagation(); draw(); if (view === "ring" && dossier) load(true).then(draw).catch(() => {}); }
      else if ((b = g(".tr-ring"))) { band = Number(b.dataset.band); off = new Set(); e.stopPropagation(); draw(); }
      else if ((b = g("[data-trm]"))) { const t = b.dataset.trm; if (off.has(t)) off.delete(t); else off.add(t); e.stopPropagation(); draw(); }
      else if (g("[data-trstop]")) { e.stopPropagation(); stop(true); $("theme-panel").hidden = true; }
      else if (g("[data-trgo]")) { e.stopPropagation(); start(); }
      return;
    }
    const m = e.target.closest("#mode-pick [data-mode]");
    if (m && m.dataset.mode !== "manual" && e.isTrusted) stop(false);
  }, true);
  document.addEventListener("change", (e) => {
    const k = e.target.closest && e.target.closest("[data-trk]");
    if (k) { e.stopPropagation(); kinds[k.dataset.trk] = k.checked; draw(); return; }
    if (active && e.target.closest && e.target.closest("#theme-panel .theme-opt")) stop(false); // Liste benutzt -> Ring aus
    if (active && e.target.id === "collection-select") { stop(false); }
    if (e.target.id === "collection-select") { dossier = null; band = null; }
  }, true);
  document.addEventListener("input", (e) => {
    if (!active || (e.target.id !== "r-min" && e.target.id !== "r-max")) return;
    if (e.isTrusted) stop(false); else slider(); // Empfehlung aus v183 soll den Ring nicht verstellen
  });
  window.addEventListener("pt:attempt", () => {
    if (!active && view !== "ring") { dossier = null; return; }
    load(true).then(() => {
      if (active && !open(active.band, active.kinds, active.off).length) {
        if (window.__notify) window.__notify("Ring " + active.band + ": Alle ausgewählten Motive sitzen.", "good");
        stop(false);
      }
      label(); draw();
    }).catch(() => {});
  });
})();
