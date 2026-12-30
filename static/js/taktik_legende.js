/*
 * Puzzletrainer v176
 *  - Lichess Taktik-Legende (Karte in der Langzeitauswertung, reine Anzeige)
 *  - Mini-Brett beim Darueberfahren ueber Puzzle-Links (Fehlerliste, Laufbericht, Pruefung)
 *  - Elo-Aenderung zaehlt sichtbar hoch
 *  - Zugnotation: deutsche Buchstaben (Standard) oder Figurensymbole, Einstellung unter Darstellung
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const noAnim = () => document.body.classList.contains("ui-noanim");
  const T = (s) => (typeof window.__t === "function" ? window.__t(s) : s);

  // ------------------------------------------------------------------ CSS
  const css = document.createElement("style");
  css.id = "v176-css";
  css.textContent = [
    "#tl-card{margin-top:10px}",
    "#tl-card .tl-head{display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none}",
    "#tl-card .tl-head .collapse-icon{margin-left:auto}",
    "#tl-card.tl-closed .tl-body{display:none}",
    "#tl-card:not(.tl-closed) .collapse-icon{transform:rotate(180deg)}",
    ".tl-ctrl{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;font-size:12px;color:var(--muted);margin:8px 0 6px}",
    ".tl-ctrl input[type=range]{flex:1;min-width:140px;accent-color:var(--brass)}",
    ".tl-ctrl .tl-lv{font-weight:600;color:var(--text,inherit);min-width:36px;font-variant-numeric:tabular-nums}",
    ".tl-seg button{font-size:11px;padding:2px 8px}.tl-seg button.on{border-color:var(--brass);color:var(--brass)}",
    ".tl-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;font-size:11px;color:var(--muted);margin-bottom:4px}",
    ".tl-scale{display:inline-flex;border-radius:3px;overflow:hidden}.tl-scale i{width:14px;height:8px;display:block}",
    ".tl-dot{width:9px;height:9px;border-radius:50%;background:#f47230;display:inline-block}",
    ".tl-tip{font-size:11.5px;color:var(--muted);min-height:16px}",
    ".tl-note{font-size:11px;color:var(--muted);margin-top:4px;line-height:1.4}",
    "#pz-hover{position:fixed;z-index:950;width:168px;height:168px;pointer-events:none;border-radius:6px;overflow:hidden;",
    "box-shadow:0 8px 22px rgba(0,0,0,.45);border:1px solid color-mix(in srgb,var(--brass,#e0a050) 50%,transparent);background:var(--panel,#1b1f24)}",
    "#pz-hover .cg-wrap{width:168px;height:168px}",
    "#brand-emblem{position:relative}",
    ".brand-ring{position:absolute;left:50%;top:50%;width:calc(100% + 10px);height:calc(100% + 10px);transform:translate(-50%,-50%);pointer-events:none}",
    ".elo-roll{font-variant-numeric:tabular-nums}",
  ].join("");
  document.head.appendChild(css);

  // ================================================================== Legende
  const RAMP = ["#B5D4F4", "#85B7EB", "#378ADD", "#185FA5", "#0C447C"];
  const CUTS = [3, 5, 8, 12];
  const col = (v) => RAMP[CUTS.filter((c) => v >= c).length];
  let LG = null, LV = null, thr = 2, level = 1800;

  function mountLegend() {
    const tab = document.querySelector('.tab-content[data-tab="overview"]');
    if (!tab || $("tl-card")) return;
    const card = document.createElement("div");
    card.id = "tl-card"; card.className = "collapsible tl-closed";
    card.innerHTML =
      '<h3 class="sub-title tl-head">' + T("Lichess Taktik-Legende") +
      ' <span class="gen-hint" style="font-weight:400">' + T("ab welcher Puzzle-Elo welche Motive vorkommen") + "</span>" +
      '<span class="collapse-icon"></span></h3>' +
      '<div class="tl-body"><div class="tl-ctrl"><span>Elo</span><input type="range" id="tl-lv" min="500" max="2700" step="100" value="1800">' +
      '<span class="tl-lv" id="tl-lvv">1800</span><span class="tl-seg" id="tl-thr">' + T("Mindestanteil") +
      ' <button type="button" class="ghost-btn small" data-t="1">1 %</button><button type="button" class="ghost-btn small on" data-t="2">2 %</button>' +
      '<button type="button" class="ghost-btn small" data-t="4">4 %</button></span></div>' +
      '<div class="tl-legend"><span>' + T("Anteil der Puzzles") + ' <span class="tl-scale">' + RAMP.map((c) => '<i style="background:' + c + '"></i>').join("") +
      '</span> 2 · 3 · 5 · 8 · 12 %+</span><span><span class="tl-dot"></span> ' + T("deine Motiv-Elo") + "</span></div>" +
      '<div id="tl-chart"><p class="gen-hint">' + T("Wird berechnet …") + "</p></div>" +
      '<div class="tl-tip" id="tl-tip"></div>' +
      '<p class="tl-note">' + T("Das Puzzle-Rating sagt, wie schwer Lichess-Spieler die Aufgabe fanden – nicht, ab welcher Spielstärke das Motiv in Partien vorkommt. Die Motive vergibt Lichess automatisch. Stufen mit weniger als 200 Puzzles zählen nicht.") + "</p></div>";
    // vor "Fehlerliste" einhaengen, sonst ans Ende
    const fl = [...tab.querySelectorAll("h3, .lzx-head, .collapser-head")].find((h) => /Fehlerliste|Mistake/i.test(h.textContent));
    const anchor = fl ? (fl.closest(".collapsible, .lzx-card, section") || fl) : null;
    if (anchor && anchor.parentElement === tab) tab.insertBefore(card, anchor); else tab.appendChild(card);
    card.querySelector(".tl-head").addEventListener("click", () => {
      card.classList.toggle("tl-closed");
      if (!card.classList.contains("tl-closed")) loadLegend();
    });
    card.querySelector("#tl-lv").addEventListener("input", (e) => { level = +e.target.value; $("tl-lvv").textContent = level; draw(); });
    card.querySelector("#tl-thr").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-t]"); if (!b) return;
      thr = +b.dataset.t; card.querySelectorAll("#tl-thr button").forEach((x) => x.classList.toggle("on", x === b)); draw();
    });
    card.addEventListener("mousemove", (e) => {
      const r = e.target.closest("rect[data-m]"); if (!r) return;
      $("tl-tip").textContent = r.dataset.m + " " + r.dataset.b + "–" + (+r.dataset.b + 99) + ": " + String(r.dataset.v).replace(".", ",") + " % " + T("der Puzzles");
    });
  }

  async function loadLegend() {
    if (LG) { draw(); return; }
    try {
      const [a, b] = await Promise.all([fetch("/api/legend").then((r) => r.json()), fetch("/api/levels").then((r) => r.json()).catch(() => null)]);
      LG = a; LV = {};
      ((b && b.themes) || []).forEach((t) => { if (t.rating != null) LV[t.token] = t.rating; });
    } catch (err) {
      $("tl-chart").innerHTML = '<p class="gen-hint">' + T("Legende nicht verfügbar") + "</p>"; return;
    }
    draw();
  }

  function draw() {
    const box = $("tl-chart"); if (!box || !LG) return;
    if (!LG.motifs || !LG.motifs.length) { box.innerHTML = '<p class="stat-empty">' + T("Zu wenige Lichess-Puzzles für eine Legende.") + "</p>"; return; }
    const B = LG.bands, X0 = B[0], X1 = B[B.length - 1] + 100, W = 640, L = 6, R = 6, RH = 21, BH = 11, TOP = 4;
    const sx = (e) => L + (e - X0) / (X1 - X0) * (W - L - R);
    const rows = LG.motifs.map((m) => {
      let a = -1, b = -1;
      m.shares.forEach((v, k) => { if (v >= thr) { if (a < 0) a = k; b = k; } });
      return { m, a, b };
    }).filter((r) => r.a >= 0).sort((p, q) => p.a - q.a || q.b - p.b);
    const li = Math.round((level - X0) / 100);
    // Vorschau "legende" (27.12.2026): Zeilen mit derselben Einstiegs-Elo bilden eine Gruppe. Die Zahl steht
    // einmal je Gruppe vor einer Klammer, zwischen den Gruppen ist ein kleiner Abstand. Aus = jede Zeile mit Zahl.
    let GRP = false;
    try { GRP = localStorage.getItem("ui.vorschau.legende") === "1"; } catch (_) { /* */ }
    const GG = GRP ? 6 : 0, grp = [];                 // grp: [erste Zeile, letzte Zeile] je Gruppe
    rows.forEach((r, i) => { if (i && rows[i - 1].a === r.a) grp[grp.length - 1][1] = i; else grp.push([i, i]); });
    const gOf = rows.map((_, i) => grp.findIndex((g) => i >= g[0] && i <= g[1]));
    const yOf = (i) => TOP + i * RH + gOf[i] * GG + (RH - BH) / 2;
    const H = TOP + rows.length * RH + (grp.length - 1) * GG + 20;
    const dark = !document.documentElement.classList.contains("light");
    const grid = dark ? "#2f3338" : "#e2e2e2", pill = dark ? "#1f2328" : "#ffffff", ink = dark ? "#e8e8e8" : "#1a1a1a";
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="Lichess Taktik-Legende"><defs>';
    rows.forEach((r, i) => {
      const y = yOf(i);
      s += '<clipPath id="tlc' + i + '"><rect x="' + sx(B[r.a]) + '" y="' + y + '" width="' + (sx(B[r.b] + 100) - sx(B[r.a])) + '" height="' + BH + '" rx="' + BH / 2 + '"/></clipPath>';
    });
    s += "</defs>";
    for (let e = 500; e <= X1; e += 500) {
      if (e < X0) continue;
      s += '<line x1="' + sx(e) + '" x2="' + sx(e) + '" y1="0" y2="' + (H - 16) + '" stroke="' + grid + '"/><text x="' + sx(e) + '" y="' + (H - 3) +
        '" text-anchor="middle" font-size="10.5" fill="currentColor" opacity=".6">' + e + "</text>";
    }
    s += '<rect x="' + sx(level) + '" y="0" width="' + (sx(level + 100) - sx(level)) + '" height="' + (H - 16) + '" fill="currentColor" opacity=".06"/>';
    const xl = sx(level + 50);
    rows.forEach((r, i) => {
      const y = yOf(i), cy = y + BH / 2, act = li >= r.a && li <= r.b;
      s += '<g clip-path="url(#tlc' + i + ')" opacity="' + (act ? 1 : 0.32) + '">';
      for (let k = r.a; k <= r.b; k++) {
        const v = r.m.shares[k];
        s += '<rect data-m="' + esc(r.m.label) + '" data-b="' + B[k] + '" data-v="' + v + '" x="' + sx(B[k]) + '" y="' + y + '" width="' +
          (sx(B[k] + 100) - sx(B[k]) + 0.6) + '" height="' + BH + '" fill="' + (v >= thr ? col(v) : RAMP[0]) + '"/>';
      }
      s += "</g>";
      if (!GRP) s += '<text x="' + (sx(B[r.a]) - 4) + '" y="' + (cy + 3.5) + '" text-anchor="end" font-size="10" fill="#d28e05" opacity="' + (act ? 1 : 0.5) + '">' + B[r.a] + "</text>";
      const me = LV && LV[r.m.token];
      if (me) s += '<circle cx="' + sx(Math.max(X0, Math.min(X1, me))) + '" cy="' + cy + '" r="4.5" fill="#f47230" stroke="' + pill + '" stroke-width="1.6" opacity="' + (act ? 1 : 0.5) +
        '"><title>' + esc(r.m.label) + ": " + T("deine Motiv-Elo") + " " + me + "</title></circle>";
      if (act) {
        // 28.12.2026: motiv_symbole.js haengt hinter den Namen ein Symbol (rund 16 px). Das Schild war dafuer
        // zu kurz, das Symbol ragte heraus und lag halb auf dem Balken. Jetzt ist der Platz eingerechnet.
        const ic = typeof window.__motifIcon === "function" && window.__motifIcon(r.m.token) ? 17 : 0;
        const w = r.m.label.length * 6.4 + 14 + ic, right = xl < W - 150 - ic, tx = right ? xl + 8 : xl - 8, bx = right ? tx - 3 : tx - w + 3;
        s += '<rect x="' + bx + '" y="' + (cy - 8.5) + '" width="' + w + '" height="17" rx="8.5" fill="' + pill + '" stroke="' + grid + '"/>' +
          '<text x="' + (right ? tx + 4 : tx - 4) + '" y="' + (cy + 4) + '" text-anchor="' + (right ? "start" : "end") + '" font-size="11.5" fill="' + ink + '">' + esc(r.m.label) + "</text>";
      }
    });
    if (GRP) grp.forEach((g) => {                     // Zahl einmal je Gruppe, Klammer ueber die Zeilen
      const a = rows[g[0]].a, x = sx(B[a]), y0 = yOf(g[0]), y1 = yOf(g[1]) + BH, mehr = g[1] > g[0];
      const act = li >= a && rows.slice(g[0], g[1] + 1).some((r) => li <= r.b), op = act ? 1 : 0.5;
      if (mehr) s += '<path class="tl-grp" d="M' + (x - 2) + " " + y0 + "H" + (x - 5) + "V" + y1 + "H" + (x - 2) + '" fill="none" stroke="#d28e05" stroke-width="1" opacity="' + op * 0.7 + '"/>';
      s += '<text class="tl-grpn" x="' + (x - (mehr ? 8 : 4)) + '" y="' + ((y0 + y1) / 2 + 3.5) + '" text-anchor="end" font-size="10" fill="#d28e05" opacity="' + op + '">' + B[a] + "</text>";
    });
    s += '<line x1="' + xl + '" x2="' + xl + '" y1="0" y2="' + (H - 16) + '" stroke="currentColor" stroke-opacity=".55" stroke-width="1.3" stroke-dasharray="5 4"/></svg>';
    box.innerHTML = s;
  }

  // ================================================================== Mini-Brett beim Darueberfahren
  const pzCache = new Map();
  let hov = null, hovCg = null, hovId = "", hovT = null;
  function idFrom(el) {
    const a = el.closest('a[href*="lichess.org/training/"]');
    if (a) { const m = /training\/([A-Za-z0-9_]+)/.exec(a.getAttribute("href") || ""); if (m) return m[1]; }
    const d = el.closest("[data-redo],[data-pz],[data-puzzle-id]");
    if (d) return d.dataset.redo || d.dataset.puzzleId || (d.closest("#gp-list") ? null : d.dataset.pz);
    return null;
  }
  async function showHover(id, x, y) {
    const CG = window.__chessground; if (typeof CG !== "function") return;
    let p = pzCache.get(id);
    if (!p) {
      try { const r = await fetch("/api/puzzle/" + encodeURIComponent(id)); if (!r.ok) return; p = await r.json(); pzCache.set(id, p); } catch (_) { return; }
    }
    if (hovId !== id) return;
    const fen = p.fen;
    const mv = Array.isArray(p.moves) ? p.moves : String(p.moves || "").split(" ");
    const oppFirst = (p.firstmove || "opponent") === "opponent";
    const turn = fen.split(" ")[1];
    // Lichess-Konvention: in der FEN ist der Gegner am Zug -> Brett aus Sicht des Loesers
    const orient = (oppFirst ? turn === "w" : turn === "b") ? "black" : "white";
    const last = oppFirst && mv[0] ? null : null;
    if (!hov) { hov = document.createElement("div"); hov.id = "pz-hover"; document.body.appendChild(hov); }
    hov.hidden = false;
    if (hovCg) { try { hovCg.destroy(); } catch (_) { /* */ } }
    hov.innerHTML = '<div class="cg-host" style="width:168px;height:168px"></div>';
    hovCg = CG(hov.firstChild, { fen: fen.split(" ")[0], orientation: orient, coordinates: false, viewOnly: true,
      lastMove: last || undefined, drawable: { enabled: false }, animation: { enabled: false } });
    placeHover(x, y);
  }
  function placeHover(x, y) {
    if (!hov) return;
    const w = 176, h = 176;
    let left = x + 16, top = y + 16;
    if (left + w > innerWidth) left = x - w - 8;
    if (top + h > innerHeight) top = y - h - 8;
    hov.style.left = left + "px"; hov.style.top = top + "px";
  }
  function hideHover() { hovId = ""; clearTimeout(hovT); if (hov) hov.hidden = true; }
  document.addEventListener("mouseover", (e) => {
    const t = e.target; if (!t || !t.closest) return;
    if (!t.closest("#lz-mistakes, #mistake-list, #exam-overlay, #test-overlay, #report-box, .report-run, .tab-content, #drill-panel, .modal")) return;
    const id = idFrom(t);
    if (!id) { if (hovId) hideHover(); return; }
    if (id === hovId) return;
    hovId = id; clearTimeout(hovT);
    hovT = setTimeout(() => showHover(id, e.clientX, e.clientY), 250);
  });
  document.addEventListener("mousemove", (e) => { if (hovId && hov && !hov.hidden) placeHover(e.clientX, e.clientY); });
  document.addEventListener("scroll", hideHover, true);
  document.addEventListener("click", hideHover, true);

  // ================================================================== Elo-Animation
  function rollIn(el) {
    if (noAnim()) return;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n; const hits = [];
    while ((n = walk.nextNode())) if (/[+−-]\d+\s*Elo/.test(n.nodeValue)) hits.push(n);
    hits.forEach((node) => {
      const m = /([+−-])(\d+)(\s*Elo)/.exec(node.nodeValue); if (!m) return;
      const before = node.nodeValue.slice(0, m.index), after = node.nodeValue.slice(m.index + m[0].length);
      const span = document.createElement("span"); span.className = "elo-roll";
      const frag = document.createDocumentFragment();
      if (before) frag.appendChild(document.createTextNode(before));
      frag.appendChild(span);
      frag.appendChild(document.createTextNode(m[3] + after));
      node.parentNode.replaceChild(frag, node);
      const target = +m[2], sign = m[1], t0 = performance.now(), dur = 600;
      const step = (t) => {
        const k = Math.min(1, (t - t0) / dur), v = Math.round(target * (1 - Math.pow(1 - k, 3)));
        span.textContent = sign + v;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  // ================================================================== Zugnotation
  const NOT_KEY = "ui.notation";
  const getNot = () => { try { return localStorage.getItem(NOT_KEY) || "de"; } catch (_) { return "de"; } };
  const DE = { K: "K", Q: "D", R: "T", B: "L", N: "S" };
  const FIG = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };
  const SAN_RE = /(^|[\s(.……])([KQRBN])([a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?=$|[\s.,;:)!?–-])/g;
  function convText(s) {
    const mode = getNot();
    if (mode === "en") return s;
    const map = mode === "fig" ? FIG : DE;
    return s.replace(SAN_RE, (all, pre, p, rest) => pre + map[p] + rest.replace(/=([QRBN])/, (x, q) => "=" + map[q]));
  }
  function convEl(el) {
    if (!el || getNot() === "en") return;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n; while ((n = walk.nextNode())) { const v = convText(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; }
  }
  window.__notation = convText;
  function mountNotationSetting() {
    const pane = document.querySelector('#settings-overlay .set-pane[data-i="2"]') || document.querySelector('#settings-overlay .set-pane:last-child');
    if (!pane || $("set-notation")) return;
    const row = document.createElement("div");
    row.className = "set-block"; row.id = "set-notation";
    row.innerHTML = '<div class="field-label set-lab">' + T("Zugnotation") + "</div>" +
      '<label class="set-row"><span class="set-row-text"><b>' + T("Figuren in Zuglisten und Texten") + "</b><small>" +
      T("Gilt für Coach-Texte, Meldungen, Partie- und Lösungszüge") + '</small></span><select id="not-sel">' +
      '<option value="de">' + T("Buchstaben (K D T L S)") + '</option><option value="fig">' + T("Figurensymbole (♘f3)") +
      '</option><option value="en">' + T("Englisch (K Q R B N)") + "</option></select></label>";
    pane.appendChild(row);
    const sel = row.querySelector("#not-sel"); sel.value = getNot();
    sel.addEventListener("change", () => { try { localStorage.setItem(NOT_KEY, sel.value); } catch (_) { /* */ } convAll(); });
  }
  function convAll() {
    document.querySelectorAll(".msg, .gm-moves, .dt-card .mono, #rep-panel .rl-moves, .tn-move").forEach(convEl);
  }

  // ================================================================== Beobachter
  const mo = new MutationObserver((list) => {
    list.forEach((m) => m.addedNodes.forEach((nd) => {
      if (nd.nodeType !== 1) return;
      if (nd.classList && nd.classList.contains("msg")) { convEl(nd); if ((Date.now() - (window.__lastAttemptTs || 0)) < 4000) rollIn(nd); }
      else if (nd.querySelectorAll) nd.querySelectorAll(".msg, .gm-moves, .tn-move").forEach(convEl);
    }));
  });
  window.addEventListener("pt:attempt", () => { window.__lastAttemptTs = Date.now(); });

  function init() {
    mountLegend();
    // B3: nicht mehr auf ganz body - nur Nachrichten, Analyse-/Trainerspalte und Overlays
    ["messages", "msg-events", "analysis-col"].forEach((id) => {
      const el = $(id);
      if (el) mo.observe(el, { childList: true, subtree: true });
    });
    document.querySelectorAll("body > .overlay").forEach((el) => mo.observe(el, { childList: true, subtree: true }));
    new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((nd) => {
      if (nd.nodeType !== 1) return;
      mo.observe(nd, { childList: true, subtree: true });   // neues Overlay: darin weiter beobachten
      if (nd.querySelectorAll) nd.querySelectorAll(".msg, .gm-moves, .tn-move").forEach(convEl);
    }))).observe(document.body, { childList: true });
    convAll();
    const sb = $("settings-btn");
    if (sb) sb.addEventListener("click", () => setTimeout(mountNotationSetting, 50));
    setTimeout(mountLegend, 1500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true }); else init();
})();
