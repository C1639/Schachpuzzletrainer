/*
 * Puzzletrainer - Langzeit-Zusaetze + Engine-Status (v164)
 * --------------------------------------------------------
 *  - Langzeitauswertung: Karte "Partie gegen Puzzle"  (GET /api/games/motifs)
 *  - Langzeitauswertung: Karte "Transfer"             (GET /api/transfer?weeks=26)
 *  - Einstellungen: Engine- und Endspiel-Datenbank-Status
 *      (GET /api/tablebase/status, GET /api/drill/status)
 * Klassisches Skript, laeuft vor app.js (Modul) und haengt sich nur in vorhandene
 * Container. Antwortformate werden defensiv gelesen (Felder koennen fehlen).
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (...xs) => { for (const x of xs) if (typeof x === "number" && isFinite(x)) return x; return null; };
  const str = (...xs) => { for (const x of xs) if (typeof x === "string" && x) return x; return ""; };
  async function getJson(url) {
    const r = await fetch(url);
    let d = null;
    try { d = await r.json(); } catch (_) { /* leer */ }
    if (!r.ok) { const e = new Error((d && (d.detail || d.message)) || "HTTP " + r.status); e.status = r.status; e.data = d; throw e; }
    return d;
  }
  // Themen-Namen deutsch, wenn app.js sie bereitstellt
  const label = (t) => { const n = typeof window.__themeName === "function" ? window.__themeName(t) : null; return n || t; };

  // ------------------------------------------------------------ Styles
  const css = document.createElement("style");
  css.id = "lzx-css";
  css.textContent =
    ".lzx-head{cursor:pointer}.lzx-body{padding-top:6px}" +
    ".lzx-tbl{width:100%;border-collapse:collapse;font-size:12px}" +
    ".lzx-tbl th{font-weight:600;text-align:left;color:var(--muted);padding:3px 4px;font-size:11px}" +
    ".lzx-tbl td{padding:3px 4px;border-top:1px solid color-mix(in srgb,var(--muted) 18%,transparent)}" +
    ".lzx-tbl td.n{text-align:right;font-family:'JetBrains Mono',monospace;white-space:nowrap}" +
    ".lzx-bar{display:flex;height:8px;border-radius:4px;overflow:hidden;min-width:80px;background:color-mix(in srgb,var(--muted) 15%,transparent)}" +
    ".lzx-bar i{display:block;height:100%}.lzx-bar .f{background:var(--good)}.lzx-bar .m{background:var(--bad)}" +
    ".lzx-sum{font-size:12px;color:var(--muted);margin:4px 0 8px}.lzx-sum b{color:inherit}" +
    ".lzx-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 8px}" +
    ".lzx-row input{padding:4px 8px;border-radius:6px;border:1px solid color-mix(in srgb,var(--muted) 35%,transparent);background:transparent;color:inherit;min-width:140px}" +
    ".lzx-chart{width:100%;height:auto;display:block}.lzx-chart text{font-size:10px;fill:var(--muted)}" +
    ".lzx-leg{display:flex;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--muted)}.lzx-leg i{display:inline-block;width:10px;height:3px;border-radius:2px;margin-right:4px;vertical-align:middle}" +
    ".lzx-st{font-size:12px;margin:4px 0}.lzx-st b.ok{color:var(--good)}.lzx-st b.no{color:var(--bad)}";
  document.head.appendChild(css);

  // ------------------------------------------------------- Langzeit-Karten
  function card(id, title, badge) {
    const sec = document.createElement("div");
    sec.className = "collapsible";
    sec.id = id;
    sec.innerHTML =
      '<div class="collapser-head lzx-head collapsed" data-lzx="' + id + '">' +
      '<h2 class="panel-title" style="margin:0">' + title + (badge ? ' <span class="scope-badge">' + badge + "</span>" : "") +
      '</h2><span class="collapse-icon">&#9660;</span></div>' +
      '<div class="collapse-body lzx-body hidden" id="' + id + '-body"><p class="stat-empty">Wird geladen …</p></div>';
    return sec;
  }
  const LOADERS = {};
  function mountCards() {
    const anchor = $("lz-verlauf");
    if (!anchor || $("lzx-games")) return;
    const a = card("lzx-games", "Partie gegen Puzzle", "eigene Partien");
    const b = card("lzx-transfer", "Transfer", "6 Monate");
    anchor.parentNode.insertBefore(a, anchor.nextSibling);
    a.parentNode.insertBefore(b, a.nextSibling);
    LOADERS["lzx-games"] = loadGames;
    LOADERS["lzx-transfer"] = loadTransfer;
    document.addEventListener("click", (e) => {
      const h = e.target.closest(".lzx-head");
      if (!h) return;
      const body = $(h.dataset.lzx + "-body");
      if (!body) return;
      const open = body.classList.contains("hidden");
      body.classList.toggle("hidden", !open);
      h.classList.toggle("collapsed", !open);
      if (open && !h._loaded) { h._loaded = true; LOADERS[h.dataset.lzx](); }
    });
  }

  // ---- Partie gegen Puzzle
  async function loadGames() {
    const box = $("lzx-games-body");
    if (typeof window.__pgpRender === "function") return window.__pgpRender(box);   // v191: neue Karte
    let d;
    try { d = await getJson("/api/games/motifs"); }
    catch (err) { box.innerHTML = '<p class="stat-empty">' + esc(err.message) + "</p>"; return; }
    const list = (Array.isArray(d) ? d : (d && (d.motifs || d.items || d.rows)) || []).map((m) => {
      const found = num(m.found, m.gefunden, m.hits) || 0;
      const missed = num(m.missed, m.verpasst, m.misses) || 0;
      return {
        theme: str(m.theme, m.motif, m.name, m.key),
        name: str(m.label, m.name_de, m.title),
        found, missed, total: found + missed,
        elo: num(m.puzzleElo, m.elo, m.puzzle_elo, m.rating),
        gap: num(m.gap, m.luecke),
      };
    }).filter((m) => m.theme || m.name);
    list.forEach((m) => { if (m.gap == null) m.gap = m.total ? m.missed / m.total : 0; });
    list.sort((x, y) => y.gap - x.gap || y.total - x.total);
    const t = (d && d.totals) || {};
    const sumParts = [];
    if (num(t.mine) != null) sumParts.push("<b>" + t.mine + "</b> eigene Chancen");
    if (num(t.found) != null) sumParts.push("<b>" + t.found + "</b> gefunden");
    if (num(t.missed) != null) sumParts.push("<b>" + t.missed + "</b> verpasst");
    if (num(t.opponent) != null) sumParts.push("<b>" + t.opponent + "</b> beim Gegner");
    const hint = d && (d.hint || d.message);
    if (!list.length) {
      box.innerHTML = (sumParts.length ? '<p class="lzx-sum">' + sumParts.join(" · ") + "</p>" : "") +
        '<p class="stat-empty">' + esc(hint || "Noch keine Motive aus eigenen Partien – erst Puzzles aus Partien erzeugen.") + "</p>";
      return;
    }
    box.innerHTML = (sumParts.length ? '<p class="lzx-sum">' + sumParts.join(" · ") + "</p>" : "") +
      '<table class="lzx-tbl"><thead><tr><th>Motiv</th><th>in Partien</th><th class="n">gef./verp.</th><th class="n">Puzzle-Elo</th></tr></thead><tbody>' +
      list.map((m) => {
        const f = m.total ? (m.found / m.total) * 100 : 0;
        return "<tr><td>" + esc(m.name || label(m.theme)) + "</td>" +
          '<td><div class="lzx-bar" title="' + Math.round(f) + ' % gefunden"><i class="f" style="width:' + f.toFixed(1) + '%"></i>' +
          '<i class="m" style="width:' + (m.total ? (100 - f).toFixed(1) : 0) + '%"></i></div></td>' +
          '<td class="n">' + m.found + " / " + m.missed + "</td>" +
          '<td class="n">' + (m.elo != null ? Math.round(m.elo) : "–") + "</td></tr>";
      }).join("") + "</tbody></table>" +
      (hint ? '<p class="gen-hint">' + esc(hint) + "</p>" : "");
  }

  // ---- Transfer (v190: neue Optik - Veraenderung seit Beginn auf einer Achse)
  const TQ = "#3fe0d0", BL = "#4f9dff", WH = "#e6e9ee", MU = "#8b929b";
  const GAME_COL = [BL, WH];
  const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const DE = { Rapid: "Rapid", Blitz: "Blitz", Bullet: "Bullet", Classical: "Klassisch" };
  (function () {
    const st = document.createElement("style");
    st.id = "lzt-css";
    st.textContent =
      ".lzt-acct{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:" + MU + ";margin:2px 0 12px}" +
      ".lzt-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:#222831;color:#cfd3d8}" +
      ".lzt-pill i{width:7px;height:7px;border-radius:50%}" +
      ".lzt-acct a{color:#9db7d6;text-decoration:none;cursor:pointer}.lzt-acct a:hover{text-decoration:underline}" +
      ".lzt-edit{display:none;gap:6px;align-items:center}.lzt-acct.ed .lzt-edit{display:inline-flex}" +
      ".lzt-edit input{padding:3px 8px;border-radius:6px;border:1px solid #2f3742;background:transparent;color:inherit;width:140px;font-size:12px}" +
      ".lzt-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}" +
      ".lzt-kpi{background:#1c2128;border:1px solid #262c34;border-radius:10px;padding:8px 10px;min-width:0}" +
      ".lzt-kpi .l{font-size:10px;color:" + MU + ";text-transform:uppercase;letter-spacing:.06em;display:flex;align-items:center;gap:6px}" +
      ".lzt-kpi .l i{width:10px;height:3px;border-radius:2px;display:inline-block}" +
      ".lzt-kpi .v{font-family:'JetBrains Mono',monospace;font-size:20px;font-weight:700;margin-top:2px;color:#dfe2e6}" +
      ".lzt-kpi .v.mu{color:" + MU + "}.lzt-kpi .d{font-size:12px;margin-left:6px}" +
      ".lzt-kpi .s{font-size:10.5px;color:" + MU + ";margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".lzt-up{color:#9ff0b8}.lzt-dn{color:#ff9b86}.lzt-0{color:" + MU + "}" +
      ".lzt-wrap{position:relative}.lzt-svg{width:100%;height:auto;display:block}" +
      ".lzt-tip{position:absolute;pointer-events:none;background:#0f1216f0;border:1px solid #2f3742;border-radius:8px;padding:6px 9px;font-size:11.5px;color:#dfe2e6;white-space:nowrap;display:none;z-index:5}" +
      ".lzt-tip b{font-family:'JetBrains Mono',monospace}.lzt-tip .h{color:" + MU + ";margin-bottom:3px}" +
      ".lzt-tip i{display:inline-block;width:9px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}" +
      ".lzt-lg{display:flex;gap:14px;font-size:11px;color:#a9b0b8;margin:6px 2px 0;flex-wrap:wrap}" +
      ".lzt-lg i{display:inline-block;width:14px;height:0;border-top:2px solid;margin-right:5px;vertical-align:3px}" +
      ".lzt-lg i.bar{width:9px;height:9px;border:none;border-radius:2px;vertical-align:-1px}" +
      ".lzt-verdict{margin:10px 2px 0;font-size:12.5px;padding:8px 10px;border-radius:8px;background:#1c2128;border-left:3px solid " + TQ + ";color:#dfe2e6}" +
      ".lzt-empty{font-size:12px;color:" + MU + ";padding:10px 12px;border:1px dashed #2f3742;border-radius:8px;margin-top:10px;line-height:1.5}" +
      ".lzt-empty b{color:#cfd3d8}";
    document.head.appendChild(st);
  })();
  function isoWeek(d) {                       // wie Python: "%Y-W%02d"
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dn = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - dn);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return t.getUTCFullYear() + "-W" + String(Math.ceil(((t - y0) / 864e5 + 1) / 7)).padStart(2, "0");
  }
  function weekAxis(n) {                      // n+1 Wochen bis heute, je {k, thu}
    const out = [], now = new Date();
    for (let i = n; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7);
      const thu = new Date(d); thu.setDate(d.getDate() + 4 - (d.getDay() || 7));
      out.push({ k: isoWeek(d), thu });
    }
    return out;
  }
  const sgn = (v) => (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(Math.round(v));
  const cls = (v) => (v > 0 ? "lzt-up" : v < 0 ? "lzt-dn" : "lzt-0");
  const fmtDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? (+m[3]) + ". " + MON[+m[2] - 1] : ""; };
  // Reihe je Woche mit Fortschreibung: [{v, own}] (own = Wert aus dieser Woche)
  function fill(axis, byWeek, start) {
    let cur = start == null ? null : start;
    return axis.map((w) => {
      if (byWeek[w.k] != null) { cur = byWeek[w.k]; return { v: cur, own: true }; }
      return { v: cur, own: false };
    });
  }
  function spark(vals, c) {
    const v = vals.filter((x) => x != null);
    if (v.length < 2) return "";
    const lo = Math.min(...v), hi = Math.max(...v);
    return '<svg viewBox="0 0 100 22" preserveAspectRatio="none" style="width:100%;height:22px;margin-top:4px;display:block"><polyline points="' +
      v.map((x, i) => (i / (v.length - 1) * 100).toFixed(1) + "," + (20 - (x - lo) / Math.max(1, hi - lo) * 18).toFixed(1)).join(" ") +
      '" fill="none" stroke="' + c + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>';
  }
  function tChart(axis, lines, train) {
    const W = 612, H1 = 170, H2 = 58, L = 40, R = 10, T = 10, gap = 16, n = axis.length;
    const X = (i) => L + i * (W - L - R) / (n - 1);
    const all = [0];
    lines.forEach((l) => l.s.forEach((p) => { if (p.v != null) all.push(p.v - l.base); }));
    const span = Math.max(...all) - Math.min(...all);
    const step = span > 400 ? 100 : span > 160 ? 50 : 25;
    let lo = Math.floor(Math.min(...all) / step) * step, hi = Math.ceil(Math.max(...all) / step) * step;
    if (hi === lo) hi = lo + step;
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H1 - T);
    let s = '<svg class="lzt-svg" viewBox="0 0 ' + W + " " + (H1 + gap + H2 + 22) + '" role="img" aria-label="Veränderung seit Beginn">';
    for (let v = lo; v <= hi; v += step) {
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#fff" stroke-opacity="' + (v === 0 ? 0.25 : 0.06) + '"' + (v === 0 ? ' stroke-dasharray="3 3"' : "") + "/>" +
        '<text x="' + (L - 6) + '" y="' + (Y(v) + 3) + '" font-size="9.5" fill="' + MU + '" text-anchor="end" font-family="JetBrains Mono,monospace">' + (v > 0 ? "+" : "") + v + "</text>";
    }
    lines.forEach((l) => {
      // durchgezogen bis zur letzten eigenen Woche, danach fortgeschrieben (blass)
      let lastOwn = -1;
      l.s.forEach((p, i) => { if (p.own) lastOwn = i; });
      const pts = l.s.map((p, i) => (p.v == null ? null : [X(i), Y(p.v - l.base), i]));
      const solid = pts.filter((p) => p && p[2] <= lastOwn), tail = pts.filter((p) => p && p[2] >= lastOwn);
      const poly = (arr) => arr.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
      if (solid.length > 1) {
        if (l.glow) s += '<polyline points="' + poly(solid) + '" fill="none" stroke="' + l.c + '" stroke-width="5" stroke-opacity=".25" stroke-linejoin="round"/>';
        s += '<polyline points="' + poly(solid) + '" fill="none" stroke="' + l.c + '" stroke-width="2" stroke-linejoin="round"' + (l.dash ? ' stroke-dasharray="5 4"' : "") + "/>";
      }
      if (lastOwn >= 0 && tail.length > 1) s += '<polyline points="' + poly(tail) + '" fill="none" stroke="' + l.c + '" stroke-width="1.5" stroke-opacity=".35" stroke-dasharray="2 4"/>';
      if (lastOwn >= 0 && pts[lastOwn]) s += '<circle cx="' + pts[lastOwn][0].toFixed(1) + '" cy="' + pts[lastOwn][1].toFixed(1) + '" r="3.5" fill="' + l.c + '" stroke="#171b21" stroke-width="1.5"/>';
    });
    const y0 = H1 + gap, mx = Math.max(1, ...train.map((t) => t.attempts)), bw = (W - L - R) / n * 0.62;
    train.forEach((t, i) => {
      if (!t.attempts) { s += '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + (y0 + H2 - 2) + '" width="' + bw.toFixed(1) + '" height="2" rx="1" fill="#2a313b"/>'; return; }
      const h = Math.max(3, t.attempts / mx * H2), q = t.correct / t.attempts;
      s += '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + (y0 + H2 - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" fill="hsl(212,16%,' + Math.round(22 + q * 26) + '%)"/>';
    });
    s += '<text x="' + (L - 6) + '" y="' + (y0 + 8) + '" font-size="9.5" fill="' + MU + '" text-anchor="end" font-family="JetBrains Mono,monospace">' + mx + "</text>";
    let pm = -1;
    axis.forEach((w, i) => {
      const m = w.thu.getMonth();
      if (m !== pm) { if (pm !== -1 || i < 2) s += '<text x="' + X(i).toFixed(1) + '" y="' + (y0 + H2 + 16) + '" font-size="10" fill="' + MU + '" text-anchor="' + (i === 0 ? "start" : "middle") + '">' + MON[m] + "</text>"; pm = m; }
    });
    s += '<line class="lzt-x" x1="0" x2="0" y1="' + T + '" y2="' + (y0 + H2) + '" stroke="#fff" stroke-opacity=".3" visibility="hidden"/>';
    s += '<rect class="lzt-hit" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + (y0 + H2) + '" fill="transparent"/>';
    return { svg: s + "</svg>", X, W, n };
  }
  function verdict(pz, g) {
    if (!pz || pz.d == null) return "";
    if (!g) return "";
    let t;
    if (pz.d <= 0) t = "Puzzle-Elo ohne Zuwachs im Zeitraum – noch nichts zu übertragen.";
    else if (g.d <= 0) t = g.name + " bewegt sich nicht mit (" + sgn(g.d) + ") trotz Puzzle-Elo " + sgn(pz.d) + " – der Transfer in die Partie ist der Engpass.";
    else if (g.d >= pz.d * 0.5) t = g.name + " steigt mit (" + sgn(g.d) + ") – das Training kommt in der Partie an.";
    else t = g.name + " steigt mit (" + sgn(g.d) + "), aber deutlich langsamer als die Puzzle-Elo (" + sgn(pz.d) + "). Training wirkt – der Transfer in die Partie ist der Engpass.";
    if (g.last && (Date.now() - new Date(g.last + "T12:00:00")) / 864e5 > 28) t += " Seit " + fmtDay(g.last) + " keine gewertete Partie.";
    return t;
  }
  async function loadTransfer(refresh) {
    const box = $("lzx-transfer-body");
    box.innerHTML = '<p class="stat-empty">Wird geladen …</p>';
    let d = null, err = null, mh = null;
    try {
      [d, mh] = await Promise.all([
        getJson("/api/transfer?weeks=26" + (refresh ? "&refresh=true" : "")),
        getJson("/api/motif/history?days=182&points=200").catch(() => null)]);
    } catch (e) { err = e; }
    const user = str(d && d.user, err && err.data && err.data.user);
    if (err || !d) { box.innerHTML = acctRow(user, false) + '<div class="lzt-empty">' + esc(err ? err.message : "Keine Daten.") + "</div>"; return; }
    const axis = weekAxis(26);
    const idx = {}; axis.forEach((w, i) => { idx[w.k] = i; });
    // Puzzle-Elo (Schnitt aller Motive): letzter Wert je Woche
    const pzW = {};
    let pzBase = null;
    ((mh && mh.meanSeries) || []).forEach(([ts, v]) => {
      const k = isoWeek(new Date(ts));
      if (!(k in idx)) return;
      if (pzBase == null) pzBase = v;                 // Startwert = erster Messpunkt, nicht Wochenende
      pzW[k] = v;
    });
    const first = axis.findIndex((w) => pzW[w.k] != null);
    if (first > 0 && pzBase != null) pzW[axis[first - 1].k] = pzBase;   // Linie startet sichtbar bei 0
    const pzS = fill(axis, pzW, null);
    const pzVals = pzS.map((p) => p.v).filter((v) => v != null);
    const pz = pzVals.length ? { s: pzS, base: pzBase, now: pzVals[pzVals.length - 1] } : null;
    if (pz) pz.d = pz.now - pz.base;
    // Partie-Ratings: bis 2 Spielarten, meiste Spieltage zuerst; sonst Rapid/Blitz als Platzhalter
    const perfs = d.perfs || {}, played = d.played || {}, start = d.start || {};
    const kinds = Object.keys(perfs).filter((k) => k !== "Puzzles" && (perfs[k] || []).length)
      .sort((a, b) => ((played[b] || {}).days || 0) - ((played[a] || {}).days || 0)).slice(0, 2);
    ["Rapid", "Blitz"].forEach((k) => { if (kinds.length < 2 && !kinds.includes(k)) kinds.push(k); });
    const games = kinds.map((k, i) => {
      const byW = {}; (perfs[k] || []).forEach((p) => { if (p.week in idx) byW[p.week] = p.rating; });
      const s = fill(axis, byW, start[k] != null ? start[k] : null);
      const own = (perfs[k] || []).filter((p) => p.week in idx);
      if (!own.length) return { k, name: DE[k] || k, c: GAME_COL[i], none: true };
      const base = start[k] != null ? start[k] : own[0].rating, now = own[own.length - 1].rating;
      return { k, name: DE[k] || k, c: GAME_COL[i], s, base, now, d: now - base, last: (played[k] || {}).last, days: (played[k] || {}).days };
    });
    const tr = {}; (d.training || []).forEach((t) => { tr[t.week] = t; });
    const train = axis.map((w) => tr[w.k] || { attempts: 0, correct: 0 });
    const hasGames = games.some((g) => !g.none);
    // Kacheln
    const kpi = (c, lab, v, dlt, sub, sp) => '<div class="lzt-kpi"><div class="l"><i style="background:' + c + '"></i>' + lab + "</div>" +
      (v == null ? '<div class="v mu">–</div>' : '<div class="v">' + Math.round(v) + '<span class="d ' + cls(dlt) + '">' + sgn(dlt) + "</span></div>") +
      (sub ? '<div class="s">' + sub + "</div>" : "") + (sp || "") + "</div>";
    let html = acctRow(user, hasGames, d.error) + '<div class="lzt-kpis">' +
      kpi(TQ, "Puzzle-Elo", pz ? pz.now : null, pz ? pz.d : 0, pz ? "" : "noch keine Daten", pz ? spark(pzS.map((p) => p.v), TQ) : "") +
      games.map((g) => kpi(g.c, g.name, g.none ? null : g.now, g.d, g.none ? "keine Partien im Zeitraum" : "", g.none ? "" : spark(g.s.map((p) => p.v), g.c))).join("") + "</div>";
    const lines = [];
    if (pz) lines.push({ s: pz.s, base: pz.base, c: TQ, glow: true });
    games.forEach((g, i) => { if (!g.none) lines.push({ s: g.s, base: g.base, c: g.c, dash: i === 1 }); });
    const ch = tChart(axis, lines, train);
    html += '<div class="lzt-wrap">' + ch.svg + '<div class="lzt-tip"></div></div>';
    html += '<div class="lzt-lg"><span><i style="border-color:' + TQ + '"></i>Puzzle-Elo</span>' +
      games.filter((g) => !g.none).map((g, i) => '<span><i style="border-color:' + g.c + (i === 1 ? ";border-top-style:dashed" : "") + '"></i>' + g.name + "</span>").join("") +
      '<span><i class="bar" style="background:hsl(212,16%,40%)"></i>Puzzles je Woche · heller = höhere Quote</span></div>';
    const main = games.find((g) => !g.none);
    if (main) { const v = verdict(pz, main); if (v) html += '<div class="lzt-verdict">' + esc(v) + "</div>"; }
    else if (user && !d.error) html += '<div class="lzt-empty">Für den Vergleich fehlen <b>gewertete Partien</b> in den letzten 6 Monaten.</div>';
    else if (!user) html += '<div class="lzt-empty">Trag deinen <b>Lichess-Namen</b> ein, dann kommen deine Partie-Ratings dazu.</div>';
    box.innerHTML = html;
    // Hover: Fadenkreuz + Werte der Woche
    const svg = box.querySelector(".lzt-svg"), tip = box.querySelector(".lzt-tip"), xl = box.querySelector(".lzt-x");
    const row = (c, lab, v, base) => '<div><i style="background:' + c + '"></i>' + lab + " <b>" + Math.round(v) + '</b> <span class="' + cls(v - base) + '">' + sgn(v - base) + "</span></div>";
    svg.addEventListener("mousemove", (ev) => {
      const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * ch.W / r.width;
      const i = Math.max(0, Math.min(ch.n - 1, Math.round((x - ch.X(0)) / (ch.X(1) - ch.X(0)))));
      xl.setAttribute("x1", ch.X(i)); xl.setAttribute("x2", ch.X(i)); xl.setAttribute("visibility", "visible");
      const w = axis[i], t = train[i];
      let h = '<div class="h">KW ' + (+w.k.slice(-2)) + " · " + MON[w.thu.getMonth()] + "</div>";
      if (pz && pz.s[i].v != null) h += row(TQ, "Puzzle-Elo", pz.s[i].v, pz.base);
      games.forEach((g) => { if (!g.none && g.s[i].v != null) h += row(g.c, g.name + (g.s[i].own ? "" : " (keine Partie)"), g.s[i].v, g.base); });
      h += "<div>" + (t.attempts ? t.attempts + " Puzzles · " + Math.round(t.correct / t.attempts * 100) + " %" : "kein Training") + "</div>";
      tip.innerHTML = h; tip.style.display = "block";
      const px = ch.X(i) / ch.W * r.width, tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(r.width - tw, px + 12 + tw > r.width ? px - tw - 12 : px + 12)) + "px";
      tip.style.top = "8px";
    });
    svg.addEventListener("mouseleave", () => { tip.style.display = "none"; xl.setAttribute("visibility", "hidden"); });
  }
  function acctRow(user, ok, error) {
    return '<div class="lzt-acct" id="lzt-acct">Konto: ' +
      (user ? '<span class="lzt-pill"><i style="background:' + (ok ? TQ : MU) + '"></i>Lichess · ' + esc(user) + "</span>" : "") +
      '<a id="lzt-chg">' + (user ? "ändern" : "Lichess-Name eintragen") + "</a>" +
      (user ? ' · <a id="lzx-refresh" title="Sonst 1× am Tag">neu holen</a>' : "") +
      '<span class="lzt-edit"><input id="lzx-user" type="text" spellcheck="false" autocomplete="off" value="' + esc(user) + '" placeholder="Benutzername">' +
      '<button type="button" class="ghost-btn small" id="lzx-user-save">Übernehmen</button></span>' +
      (error ? '<span class="lzt-dn">' + esc(error) + "</span>" : "") + "</div>";
  }
  document.addEventListener("click", async (e) => {
    if (e.target.id === "lzt-chg") { const a = $("lzt-acct"); if (a) { a.classList.toggle("ed"); const i = $("lzx-user"); if (i) i.focus(); } return; }
    if (e.target.id === "lzx-refresh") { loadTransfer(true); return; }
    if (e.target.id !== "lzx-user-save") return;
    const u = ($("lzx-user") || {}).value.trim();
    if (!u) return;
    e.target.disabled = true;
    try {
      const r = await fetch("/api/settings/lichess-user", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: u }) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      loadTransfer(true);
    } catch (err) {
      e.target.disabled = false;
      const a = $("lzt-acct");
      if (a) a.insertAdjacentHTML("beforeend", '<span class="lzt-dn">' + esc(err.message) + "</span>");
    }
  });

  // ------------------------------------------------ Einstellungen: Status
  function mountStatus() {
    const ov = $("settings-overlay");
    const modal = ov && ov.querySelector(".modal");
    if (!modal || $("lzx-status")) return;
    modal.insertAdjacentHTML("beforeend",
      '<label class="field-label">Engine &amp; Endspiel-Datenbank</label><div id="lzx-status"><p class="gen-hint">…</p></div>');
    new MutationObserver(() => { if (!ov.hidden) loadStatus(); }).observe(ov, { attributes: true, attributeFilter: ["hidden"] });
  }
  const yes = (v, t, f) => '<b class="' + (v ? "ok" : "no") + '">' + (v ? t : f) + "</b>";
  async function loadStatus() {
    const box = $("lzx-status");
    if (!box) return;
    const [tb, dr] = await Promise.all([
      getJson("/api/tablebase/status").catch((e) => ({ __err: e.message })),
      getJson("/api/drill/status").catch((e) => ({ __err: e.message })),
    ]);
    let h = "";
    // Stockfish
    if (dr.__err) h += '<p class="lzx-st">Stockfish: <span class="gen-hint">' + esc(dr.__err) + "</span></p>";
    else {
      const ok = !!(dr.engine === true || dr.engineOk || dr.ok || dr.available || (dr.engine && dr.engine.ok) || dr.stockfish === true || (dr.stockfish && dr.stockfish.ok));
      const path = str(dr.path, dr.enginePath, dr.engine && dr.engine.path, dr.stockfish && dr.stockfish.path);
      const extra = [num(dr.threads, dr.engine && dr.engine.threads) != null ? num(dr.threads, dr.engine && dr.engine.threads) + " Threads" : "",
        num(dr.hash, dr.engine && dr.engine.hash) != null ? num(dr.hash, dr.engine && dr.engine.hash) + " MB Hash" : ""].filter(Boolean).join(", ");
      h += '<p class="lzx-st">Stockfish: ' + yes(ok, "bereit", "nicht gefunden") + (extra ? " · " + esc(extra) : "") +
        (path ? '<br><span class="mono gen-hint">' + esc(path) + "</span>" : "") +
        (!ok && str(dr.reason, dr.error) ? '<br><span class="gen-hint">' + esc(str(dr.reason, dr.error)) + "</span>" : "") + "</p>";
    }
    // Syzygy
    if (tb.__err) h += '<p class="lzx-st">Syzygy: <span class="gen-hint">' + esc(tb.__err) + "</span></p>";
    else {
      const local = !!(tb.local === true || tb.available === true || tb.ok === true || tb.mode === "local" || tb.source === "local");
      const pieces = num(tb.pieces, tb.maxPieces, tb.men, tb.max_pieces);
      const files = num(tb.files, tb.fileCount, tb.count);
      const path = str(tb.path, tb.dir, tb.directory);
      const why = str(tb.reason, tb.why, tb.message);
      h += '<p class="lzx-st">Syzygy: ' + yes(local, "lokal", "online (Lichess)") +
        (pieces != null ? " · bis " + pieces + " Steine" : "") + (files != null ? " · " + files + " Dateien" : "") +
        (path ? '<br><span class="mono gen-hint">' + esc(path) + "</span>" : "") +
        "</p>";
      // v172: freundlicher Text statt "kein syzygyPath eingetragen"
      if (!local) {
        h += '<p class="gen-hint">Alles in Ordnung: Endspiel-Stellungen mit bis zu 7 Steinen werden online bei Lichess ' +
          'nachgeschlagen. Nur wenn du ohne Internet trainieren willst, lohnen sich lokale Tabellen ' +
          '(<span class="mono">python install.py --syzygy</span>, ca. 1 GB für bis zu 5 Steine).</p>';
        if (why && !/syzygyPath/i.test(why)) h += '<p class="gen-hint">' + esc(why) + "</p>";
      }
    }
    box.innerHTML = h;
  }

  function init() { mountCards(); mountStatus(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
