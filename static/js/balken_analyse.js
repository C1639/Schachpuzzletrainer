/* Puzzletrainer - Bewertungsbalken und Puzzle-Analyse neu (Vorschau, 2026-12-22)
 * Zwei Schalter im Schaltpult (ui_vorschau.js), Standard aus: "balken" und "pzana".
 * Ohne Schalter tut diese Datei nichts. Sie speichert und sendet keine Trainingsdaten.
 * balken: #ev-bar (v177.js) bekommt Schiene, Marken, Teiler und ein mitfahrendes Wertschild, dazu
 *         Animationen: Gleiten / Federn / Zaehlwerk (Wahl in localStorage ui.balken.stil),
 *         Kippen, Aufdecken, Rechnen, Matt. Ausloeser im Event-Labor, Reiter "Balken".
 * pzana:  #pz-ana zeigt Urteil, Varianten und Zugliste neu. Die Original-Elemente bleiben im DOM
 *         (unsichtbar) und sind Quelle der Wahrheit; Klicks werden an sie weitergereicht.
 * Regel: In den Beobachtern wird nie in den beobachteten Teilbaum geschrieben.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* voll/privat */ } };
  const on = (id) => lsGet("ui.vorschau." + id, "0") === "1";
  const BAR = on("balken"), ANA = on("pzana");
  if (!BAR && !ANA) return;

  const K = 0.00368208; // Gewinnchance aus Hundertstel Bauern, wie v177.js und Lichess
  const wp = (cp) => 1 / (1 + Math.exp(-K * cp));
  const still = () => document.body.classList.contains("ui-noanim") ||
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const fmt = (cp) => {
    const a = Math.abs(cp) / 100;
    return a < 0.05 ? "0,0" : (cp < 0 ? "\u2212" : "+") + a.toFixed(1).replace(".", ",");
  };
  const onUi = (fn) => { if (window.PT && window.PT.onUiChange) window.PT.onUiChange(fn); else setInterval(fn, 1000); };
  const el = (tag, id, cls) => { const e = document.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; return e; };
  const addCss = (id, css) => { if ($(id)) return; const s = el("style", id); s.textContent = css; document.head.appendChild(s); };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // "+1.2", "-0.4", "#3", "#-2" (Sicht von Weiss) -> Wert, Text, Seite
  function parseEval(t) {
    t = String(t || "").trim();
    const m = /^#(-?)(\d+)$/.exec(t);
    if (m) return { mate: true, cp: m[1] ? -10000 : 10000, text: "#" + m[2] };
    const v = parseFloat(t);
    if (isNaN(v)) return null;
    const cp = Math.round(v * 100);
    return { mate: false, cp: cp, text: fmt(cp) };
  }
  const leadOf = (cp) => (cp > 30 ? "w" : cp < -30 ? "b" : "n");

  // ============================================================ Balken
  const MOVE = { gleiten: ".35s ease", federn: ".55s cubic-bezier(.3,1.6,.5,1)", zaehlwerk: ".6s cubic-bezier(.3,1.6,.5,1)" };
  const stil = () => { const s = lsGet("ui.balken.stil", "zaehlwerk"); return MOVE[s] ? s : "zaehlwerk"; };
  const bx = { bar: null, obs: null, lobs: null, rail: null, over: null, prev: null, raf: 0, cnt: 0, timers: [] };
  let demoStil = "", demoCalc = false;

  const BAR_CSS = [
    // Marty, 27.12.2026: der Balken darf die Warnung und das Wiederholungs-Zeichen nicht verdecken
    "body.evx-on:has(#evx-rail:not([hidden])) .board-side{left:auto;right:calc(100% + 54px);top:2px}",
    "body.evx-on #ev-bar:not(.b3d){left:-41px;width:16px;border-radius:3px;background:#0e1114;border:0;box-shadow:0 0 0 1px rgba(0,0,0,.55);z-index:31;transition:opacity .3s ease}",
    "body.evx-on #ev-bar:not(.b3d)::after,body.evx-on #ev-bar:not(.b3d) span{display:none}",
    "body.evx-on #ev-bar:not(.b3d) i{background:#efe9dc;transition:height var(--evx-move,.35s ease)}",
    "#evx-rail{position:absolute;left:-48px;width:30px;top:-9px;bottom:-9px;border-radius:8px;background-color:#4a3524;",
    "box-shadow:inset 0 0 0 1px rgba(255,255,255,.07),0 8px 22px rgba(0,0,0,.45);z-index:30;pointer-events:none}",
    "#evx-rail[hidden],#evx-over[hidden],#evx-ghost[hidden],#evx-gtag[hidden]{display:none}",
    "#evx-rail b{position:absolute;width:4px;height:1px;background:rgba(255,255,255,.45)}#evx-rail b.mid{width:7px;background:rgba(255,255,255,.85)}",
    "#evx-over{position:absolute;left:-48px;width:30px;top:0;bottom:0;z-index:32;pointer-events:none;font:600 13px/1 'JetBrains Mono',monospace}",
    "#evx-clip{position:absolute;left:7px;width:16px;top:0;bottom:0;overflow:hidden;border-radius:3px}",
    "#evx-shine{position:absolute;left:0;right:0;top:0;height:40px;opacity:0;background:linear-gradient(to bottom,rgba(255,255,255,0),rgba(255,255,255,.75),rgba(255,255,255,0))}",
    "#evx-div{position:absolute;left:4px;right:4px;height:2px;margin-top:-1px;background:var(--brass,#c9c6c0);transition:top var(--evx-move,.35s ease)}",
    "#evx-tag{position:absolute;right:38px;display:flex;align-items:center;transform:translateY(-50%);transition:top var(--evx-move,.35s ease)}",
    "#evx-val{min-width:46px;height:24px;box-sizing:border-box;padding:0 6px;border-radius:5px;border:1px solid var(--brass,#c9c6c0);background:#222933;color:#e6ebf0;",
    "display:flex;align-items:center;justify-content:center;white-space:nowrap;transition:box-shadow .25s ease}",
    "#evx-tag[data-lead=w] #evx-val{background:#efe9dc;color:#14181d}#evx-tag[data-lead=b] #evx-val{background:#0e1114}",
    "#evx-tag em{width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-left:6px solid var(--brass,#c9c6c0)}",
    "#evx-ghost{position:absolute;left:2px;right:2px;margin-top:-1px;border-top:2px dashed #e6ebf0}",
    "#evx-gtag{position:absolute;right:44px;transform:translateY(-50%);min-width:46px;height:22px;box-sizing:border-box;padding:0 6px;border-radius:5px;",
    "border:1px dashed #8a97a6;background:#14181d;color:#e6ebf0;font-weight:400;font-size:12px;display:flex;align-items:center;justify-content:center}",
    "#evx-delta{position:absolute;right:6px;top:calc(100% + 4px);display:none;height:20px;box-sizing:border-box;padding:0 6px;border-radius:5px;white-space:nowrap;",
    "background:#14181d;border:1px solid currentColor;font-size:12px;align-items:center}",
    ".evx-kipp #evx-delta:not(:empty){display:flex;animation:evxDelta 1.4s ease both}#evx-tag.up #evx-delta{top:auto;bottom:calc(100% + 4px)}",
    ".evx-kipp[data-evx-kipp=gut] #evx-delta{color:#7fcf99}.evx-kipp[data-evx-kipp=schlecht] #evx-delta{color:#e59a93}",
    ".evx-kipp[data-evx-kipp=gut] #evx-val{box-shadow:0 0 0 4px rgba(99,181,126,.6)}.evx-kipp[data-evx-kipp=schlecht] #evx-val{box-shadow:0 0 0 4px rgba(209,104,95,.6)}",
    ".evx-calc #ev-bar:not(.b3d){opacity:.5}.evx-calc #evx-div{animation:evxPulse .9s ease-in-out infinite}",
    ".evx-open #ev-bar:not(.b3d){animation:evxFade .3s ease both}",
    ".evx-open #ev-bar:not(.b3d) i{animation:evxOpenI .7s cubic-bezier(.22,.61,.36,1) .15s both}",
    ".evx-open #evx-div,.evx-open #evx-tag{animation:evxOpenT .7s cubic-bezier(.22,.61,.36,1) .15s both}",
    ".evx-mate #evx-shine{animation:evxShine .8s ease-out both}",
    "@keyframes evxFade{from{opacity:0}}@keyframes evxOpenI{from{height:50%}}@keyframes evxOpenT{from{top:50%;opacity:0}}",
    "@keyframes evxPulse{0%,100%{opacity:1}50%{opacity:.2}}",
    "@keyframes evxShine{from{top:100%;opacity:.9}to{top:-40px;opacity:0}}",
    "@keyframes evxDelta{0%{opacity:0}15%{opacity:1}80%{opacity:1}100%{opacity:0}}",
    "body.ui-noanim #ev-bar i,body.ui-noanim #evx-div,body.ui-noanim #evx-tag{transition:none!important}body.ui-noanim .evx-calc #evx-div{animation:none}",
    "@media (prefers-reduced-motion:reduce){#ev-bar i,#evx-div,#evx-tag{transition:none!important}.evx-calc #evx-div{animation:none}}",
  ].join("");

  function ensure() {
    const bar = $("ev-bar");
    if (!bar) return null;
    const frame = bar.parentElement;
    if (bx.bar !== bar) {
      if (bx.obs) bx.obs.disconnect();
      bx.bar = bar; bx.prev = null;
      bx.obs = new MutationObserver(sync);
      bx.obs.observe(bar, { attributes: true, childList: true, subtree: true, characterData: true });
    }
    if (!bx.rail || bx.rail.parentElement !== frame) {
      ["evx-rail", "evx-over"].forEach((id) => { const o = $(id); if (o) o.remove(); });
      const rail = el("div", "evx-rail");
      [-500, -300, -100, 0, 100, 300, 500].forEach((cp) => {
        ["left", "right"].forEach((side) => {
          const t = el("b", "", cp ? "" : "mid");
          t.style.top = "calc(9px + (100% - 18px) * " + wp(cp).toFixed(4) + ")";
          t.style[side] = "0";
          rail.appendChild(t);
        });
      });
      const over = el("div", "evx-over");
      over.innerHTML = '<div id="evx-clip"><i id="evx-shine"></i></div><div id="evx-div"></div><div id="evx-ghost" hidden></div>' +
        '<div id="evx-tag"><span id="evx-val"></span><em></em><div id="evx-delta"></div></div><div id="evx-gtag" hidden></div>';
      rail.hidden = over.hidden = true;
      frame.appendChild(rail);
      frame.appendChild(over);
      bx.rail = rail; bx.over = over;
    }
    const box = $("pz-ana-lines");
    if (box && !bx.lobs) { bx.lobs = new MutationObserver(sync); bx.lobs.observe(box, { childList: true, subtree: true }); }
    return bar;
  }
  // Stand des Balkens aus v177.js lesen: Hoehe von <i> = Anteil Weiss, <span> = Betrag, Klasse neg = Schwarz vorn
  function read() {
    const bar = bx.bar;
    if (!bar || bar.hidden || bar.classList.contains("b3d")) return null;
    const i = bar.querySelector("i"), sp = bar.querySelector("span");
    const share = Math.max(0, Math.min(100, parseFloat((i && i.style.height) || "50") || 0));
    const flip = bar.classList.contains("flip"), neg = bar.classList.contains("neg");
    const t = ((sp && sp.textContent) || "").trim();
    const mate = /^(M|#)/.test(t);
    const p = parseFloat(t.replace(",", "."));
    const cp = mate ? (neg ? -10000 : 10000) : (isNaN(p) ? 0 : (neg ? -1 : 1) * Math.round(p * 100));
    const text = mate ? "#" + t.replace(/^(M|#)/, "") : fmt(cp);
    return { share: share, flip: flip, mate: mate, cp: cp, text: text, top: flip ? share : 100 - share };
  }
  const isCalc = () => {
    if (demoCalc) return true;
    const box = $("pz-ana-lines");
    return !!(box && box.offsetParent && !box.querySelector(".ana-line") && /rechnet/.test(box.textContent || ""));
  };
  function setVal(t, lead) {
    const tag = $("evx-tag"), val = $("evx-val");
    if (!tag || !val) return;
    if (val.textContent !== t) val.textContent = t;
    tag.dataset.lead = lead;
  }
  function count(a, b, text) {
    const t0 = performance.now(), my = ++bx.cnt;
    const step = (now) => {
      if (my !== bx.cnt) return;
      const k = Math.min(1, (now - t0) / 600), e = 1 - Math.pow(1 - k, 3);
      if (k >= 1) { setVal(text, leadOf(b)); return; }
      const x = Math.round(a + (b - a) * e);
      setVal(fmt(x), leadOf(x));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function flag(frame, cls, ms) {
    frame.classList.remove(cls);
    void frame.offsetWidth; // Animation neu starten
    frame.classList.add(cls);
    bx.timers.push(setTimeout(() => frame.classList.remove(cls), ms));
  }
  function sync() { if (!bx.raf) bx.raf = requestAnimationFrame(apply); }
  function apply() {
    bx.raf = 0;
    const bar = ensure();
    if (!bar) return;
    const frame = bar.parentElement, cur = read(), prev = bx.prev;
    bx.rail.hidden = bx.over.hidden = !cur;
    if (!cur) { bx.prev = null; ++bx.cnt; frame.classList.remove("evx-calc"); return; }
    const st = demoStil || stil(), quiet = still(), calc = isCalc();
    const look = getComputedStyle(frame, "::before").backgroundImage; // Schiene im Holz des gewaehlten Rahmens
    if (look && look !== "none" && bx.rail.style.backgroundImage !== look) bx.rail.style.backgroundImage = look;
    frame.style.setProperty("--evx-move", MOVE[st]);
    frame.classList.toggle("evx-calc", calc);
    $("evx-div").style.top = cur.top + "%";
    $("evx-tag").style.top = Math.max(2, Math.min(98, cur.top)) + "%";
    const moved = !prev || prev.cp !== cur.cp || prev.text !== cur.text;
    if (calc) { ++bx.cnt; setVal("\u2026", "n"); }
    else if (!quiet && st === "zaehlwerk" && prev && moved && !prev.mate && !cur.mate) count(prev.cp, cur.cp, cur.text);
    else if (moved || $("evx-val").textContent === "\u2026") { ++bx.cnt; setVal(cur.text, leadOf(cur.cp)); }
    if (!quiet && !prev) flag(frame, "evx-open", 900);
    if (!quiet && prev && cur.mate && !prev.mate) flag(frame, "evx-mate", 900);
    if (!quiet && prev && !calc && Math.abs(cur.cp - prev.cp) >= 300) {
      // gut = der Sprung geht zur Seite, die unten sitzt
      frame.dataset.evxKipp = (cur.flip ? cur.cp < prev.cp : cur.cp > prev.cp) ? "gut" : "schlecht";
      const d = $("evx-delta");
      d.textContent = "";      // Marty, 27.12.2026: keine +/- Zahl unter dem Schild, der Wert zaehlt nur hoch und runter
      $("evx-tag").classList.toggle("up", cur.top > 85);
      flag(frame, "evx-kipp", 1400);
    }
    if (!calc) bx.prev = cur;
  }
  // Vorschau-Marke: wohin eine Variante fuehrt (cp aus Sicht von Weiss), null = weg
  function ghost(cp, text) {
    const g = $("evx-ghost"), gt = $("evx-gtag"), cur = bx.prev;
    if (!g || !gt) return;
    if (!cur || cp == null || Math.abs(cp - cur.cp) < 60) { g.hidden = gt.hidden = true; return; }
    const share = wp(cp) * 100, top = cur.flip ? share : 100 - share;
    g.style.top = top + "%";
    gt.style.top = Math.max(2, Math.min(98, top)) + "%";
    gt.textContent = text;
    g.hidden = gt.hidden = false;
  }
  function labEntries() {
    const L = window.__eventLab;
    if (!L || !L.add) return;
    const send = (v) => window.dispatchEvent(new CustomEvent("pt:eval", { detail: { v: v, src: "lab" } }));
    const seq = (st, steps) => {
      bx.timers.forEach(clearTimeout); bx.timers = [];
      demoStil = st; demoCalc = false;
      let t = 0;
      steps.forEach((s) => { t += s[0]; bx.timers.push(setTimeout(s[1], t)); });
      bx.timers.push(setTimeout(() => { demoStil = ""; demoCalc = false; send(null); }, t + 2200));
    };
    // Werte so, dass sich alles im oberen Teil des Balkens abspielt (unten liegt oft das Labor-Fenster): up = Seite, die unten sitzt
    const up = () => { try { return window.__ground.state.orientation === "black" ? -1 : 1; } catch (_) { return 1; } };
    const hi = () => send(wp(790 * up())), mid = () => send(wp(-100 * up()));
    const swing = (st) => () => seq(st, [[0, mid], [1000, hi], [1300, mid]]);
    L.add("Balken", "Gleiten", swing("gleiten"));
    L.add("Balken", "Federn", swing("federn"));
    L.add("Balken", "Z\u00e4hlwerk mit Federn (Standard)", swing("zaehlwerk"));
    L.add("Balken", "Kippen (gro\u00dfer Sprung)", () => seq("", [[0, mid], [1000, hi]]));
    L.add("Balken", "Aufdecken", () => seq("", [[0, () => send(null)], [300, hi]]));
    L.add("Balken", "Rechnen", () => seq("", [[0, hi], [900, () => { demoCalc = true; sync(); }],
      [1800, () => { demoCalc = false; send(wp(820 * up())); }]]));
    L.add("Balken", "Matt", () => seq("", [[0, hi], [1000, () => send(up() > 0 ? 1 : 0)]]));
    ["gleiten", "federn", "zaehlwerk"].forEach((s) => L.add("Balken", "Stil merken: " + s, () => {
      lsSet("ui.balken.stil", s);
      if (window.PT && window.PT.toast) window.PT.toast("Balken-Stil: " + s);
      sync();
    }));
  }
  if (BAR) {
    addCss("evx-css", BAR_CSS);
    document.body.classList.add("evx-on");
    onUi(() => { ensure(); sync(); });
    document.addEventListener("mouseover", (e) => {
      const l = e.target.closest && e.target.closest("#pz-ana-lines .ana-line");
      const ev = l && parseEval((l.querySelector(".ana-eval") || {}).textContent);
      if (ev) ghost(ev.cp, ev.text);
    });
    document.addEventListener("mouseout", (e) => { if (e.target.closest && e.target.closest("#pz-ana-lines .ana-line")) ghost(null); });
    window.__evx = { ghost: ghost, sync: sync };
    labEntries();
  }

  // ============================================================ Puzzle-Analyse
  const NOT = { de: { K: "K", Q: "D", R: "T", B: "L", N: "S" }, fig: { K: "\u2654", Q: "\u2655", R: "\u2656", B: "\u2657", N: "\u2658" } };
  const san = (t) => {
    const map = NOT[lsGet("ui.notation", "de")];
    t = String(t || "");
    return map ? t.replace(/^[KQRBN]/, (c) => map[c]).replace(/=([QRBN])/, (m, c) => "=" + map[c]) : t;
  };
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const ax = { root: null, raf: 0, cache: {}, lines: [], open: false };

  const ANA_CSS = [
    "body.pzx-on #pz-ana{position:relative;padding:12px 16px}",
    "body.pzx-on #pz-ana>.analysis-head,body.pzx-on #pz-ana>#pz-ana-lines,body.pzx-on #pz-ana>#pz-ana-moves,body.pzx-on #pz-ana>p.gen-hint{",
    "position:absolute!important;left:0;top:0;width:1px;height:1px;min-height:0;margin:0;padding:0;overflow:hidden;opacity:0;pointer-events:none;clip-path:inset(50%)}",
    "#pzx{display:flex;flex-direction:column;gap:10px;color:var(--text,#e6ebf0);font-size:12.5px}",
    "#pzx button{font-family:inherit}",
    ".pzx-head{display:flex;align-items:center;gap:8px;height:24px}",
    ".pzx-chip{font-size:12px;background:var(--panel-2,#222933);border:1px solid var(--line,#2c343f);border-radius:999px;padding:2px 9px;white-space:nowrap}",
    ".pzx-chip b{font:600 12px 'JetBrains Mono',monospace}.pzx-sp{flex:1}",
    ".pzx-eng{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0;background:none;border:0;color:inherit;font-size:12px;cursor:pointer}",
    ".pzx-eng i{position:relative;width:30px;height:16px;border-radius:999px;background:var(--line,#2c343f)}",
    ".pzx-eng i::after{content:'';position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:var(--muted,#8a97a6);transition:left .15s}",
    ".pzx-eng[aria-checked=true] i{background:var(--brass,#c9c6c0)}.pzx-eng[aria-checked=true] i::after{left:16px;background:#14181d}",
    ".pzx-v{display:flex;align-items:center;gap:12px;height:48px}",
    ".pzx-big{flex:0 0 auto;min-width:78px;height:48px;box-sizing:border-box;padding:0 8px;border-radius:8px;border:1px solid var(--line,#2c343f);background:var(--panel-2,#222933);",
    "font:600 21px/1 'JetBrains Mono',monospace;display:flex;align-items:center;justify-content:center}",
    ".pzx-big[data-lead=w],.pzx-pill[data-lead=w]{background:#efe9dc;color:#14181d}.pzx-big[data-lead=b],.pzx-pill[data-lead=b]{background:#0e1114;color:#e6ebf0}",
    ".pzx-vt{min-width:0;display:flex;flex-direction:column;gap:3px}",
    ".pzx-vt h4{margin:0;font:700 18px/22px 'Space Grotesk',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".pzx-vt p{margin:0;height:22px;font-size:12.5px;line-height:22px;color:#a7b2bf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".pzx-lines{display:flex;flex-direction:column;gap:3px}",
    ".pzx-line{display:grid;grid-template-columns:52px 56px minmax(0,1fr) 40px;column-gap:10px;align-items:center;height:28px;box-sizing:border-box;padding:0 8px;border:0;border-radius:6px;",
    "background:none;color:inherit;text-align:left;font-size:12.5px}",
    "button.pzx-line{cursor:pointer}button.pzx-line.best{background:rgba(99,181,126,.13)}button.pzx-line:hover{background:#2a3340}",
    ".pzx-pill{height:20px;box-sizing:border-box;border-radius:5px;border:1px solid var(--line,#2c343f);background:var(--panel-2,#222933);font:600 12px/1 'JetBrains Mono',monospace;",
    "display:flex;align-items:center;justify-content:center}",
    ".pzx-mv{font:700 14px 'Space Grotesk',sans-serif;white-space:nowrap}",
    ".pzx-pv{font:12px 'JetBrains Mono',monospace;color:#a7b2bf;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".pzx-note{font-size:11px;font-weight:700;color:#7fcf99;text-align:right}",
    ".pzx-line.wait .pzx-pill{border-style:dashed;background:none}.pzx-line.wait .pzx-pv{height:8px;width:280px;max-width:100%;border-radius:3px;background:#262e39}",
    ".pzx-moves{display:flex;align-items:center;flex-wrap:wrap;gap:4px;border-top:1px solid var(--line,#2c343f);padding-top:10px;max-height:60px;overflow-y:auto;scrollbar-width:none}",
    ".pzx-moves button{height:28px;box-sizing:border-box;padding:0 7px;border:1px solid var(--line,#2c343f);border-radius:6px;background:none;color:inherit;display:inline-flex;",
    "align-items:center;gap:6px;cursor:pointer;font-size:12.5px}",
    ".pzx-moves button b{font:700 13px 'Space Grotesk',sans-serif}.pzx-moves button span{font:11px 'JetBrains Mono',monospace;color:#a7b2bf}",
    ".pzx-moves button.cur{background:var(--brass,#c9c6c0);color:#14181d;border-color:transparent}.pzx-moves button.cur span{color:#14181d}",
    ".pzx-moves button.own b{font-style:italic}.pzx-moves button.nav{width:26px;padding:0;justify-content:center;font-size:11px}",
    ".pzx-moves .no{font:11px 'JetBrains Mono',monospace;color:var(--muted,#8a97a6);margin-left:4px}",
    // Marty, 27.12.2026: aufgeraeumt - Angaben im Kopf als Text statt Knopf, Zugliste als Notation, Wert nur am aktuellen Zug
    ".pzx-info{font-size:12px;color:var(--muted,#8a97a6);white-space:nowrap}.pzx-info b{color:var(--text,#e6ebf0);font:600 12px 'JetBrains Mono',monospace}",
    ".pzx-tf{display:inline-flex;flex-direction:column;gap:1px;margin:0 6px 0 -4px}",
    ".pzx-tf button{width:18px;height:11px;padding:0;border:1px solid var(--line,#2c343f);border-radius:3px;background:var(--panel-2,#222933);color:var(--muted,#8a97a6);font-size:7px;line-height:1;cursor:pointer}",
    ".pzx-tf button:hover{color:var(--text,#e6ebf0);border-color:var(--muted,#8a97a6)}",
    ".pzx-maia{font-size:12px;color:var(--muted,#8a97a6);padding:6px 2px 0}.pzx-maia b{color:var(--text,#e6ebf0)}",
    ".pzx-maia.rot b,.pzx-maia.rot em{color:#e0655f;font-style:normal;font-weight:700}",
    ".pzx-note{color:var(--muted,#8a97a6);font-weight:500;white-space:nowrap}",
    ".pzx-moves{gap:2px}.pzx-moves button:not(.nav){height:22px;padding:0 5px;border:0;border-radius:4px;gap:5px}",
    ".pzx-moves button:not(.nav):not(.cur) span{display:none}.pzx-moves button:not(.nav):hover{background:var(--panel-2,#222933)}",
    ".pzx-moves button.cur:hover{background:var(--brass,#c9c6c0)}.pzx-moves .no{margin-left:6px}",
  ].join("");

  function material(fen) {
    let d = 0;
    (fen.split(" ")[0] || "").replace(/[a-z]/gi, (c) => { const v = VAL[c.toLowerCase()] || 0; d += c === c.toLowerCase() ? -v : v; return c; });
    return d > 0 ? "Wei\u00df +" + d : d < 0 ? "Schwarz +" + (-d) : "gleich";
  }
  function verdict(lines, white, status) {
    if (!lines.length || !lines[0].ev) return { h: status || "Engine aus", s: "", ev: null };
    const sg = white ? 1 : -1, me = white ? "Wei\u00df" : "Schwarz", opp = white ? "Schwarz" : "Wei\u00df";
    const s = lines.map((l) => (l.ev ? l.ev.cp * sg : 0));
    const a = lines[0], name = san(a.pv[0]), gap = s.length > 1 ? s[0] - s[1] : 0;
    let h;
    if (a.ev.mate) h = s[0] > 0 ? "Matt in " + a.ev.text.slice(1) + " mit " + name : opp + " setzt matt in " + a.ev.text.slice(1);
    else if (s[0] >= 150) {
      const k = s.filter((x) => x >= 150 && s[0] - x <= 100).length;
      h = s.length < 2 ? name + " gewinnt" : k === 1 ? "Nur " + name + " gewinnt" : (k === 2 ? "Zwei" : "Drei") + " Z\u00fcge gewinnen";
    } else if (s[0] > 50) h = "Leichter Vorteil f\u00fcr " + me;
    else if (s[0] >= -50) h = gap >= 150 ? "Nur " + name + " h\u00e4lt die Stellung" : "Ausgeglichen";
    else if (s[0] > -150) h = "Leichter Vorteil f\u00fcr " + opp;
    else h = gap >= 150 ? name + " ist die beste Verteidigung" : opp + " steht auf Gewinn";
    let sub = "";
    const b = lines[1], z = lines[lines.length - 1];
    if (b && b.ev) {
      if (Math.abs(gap) >= 50) {
        sub = "Zweitbester Zug " + san(b.pv[0]) + ": " + b.ev.text;
        if (!a.ev.mate && !b.ev.mate) sub += " \u00b7 Abstand " + (Math.abs(gap) / 100).toFixed(1).replace(".", ",");
      } else if (z.ev) sub = "Die besten Z\u00fcge liegen zwischen " + a.ev.text + " und " + z.ev.text;
    }
    return { h: h, s: sub, ev: a.ev };
  }
  function shapes(h) {
    const g = window.__ground, L = ax.lines;
    if (!g || !g.setAutoShapes || !L.length || !L[0].uci) return;
    const sh = [{ orig: L[0].uci.slice(0, 2), dest: L[0].uci.slice(2, 4), brush: "green" }];
    if (h > 0 && L[h] && L[h].uci) sh.push({ orig: L[h].uci.slice(0, 2), dest: L[h].uci.slice(2, 4), brush: "paleGrey" });
    try { g.setAutoShapes(sh); } catch (_) { /* Brett gerade nicht bereit */ }
  }
  function plan() { if (!ax.raf) ax.raf = requestAnimationFrame(render); }
  // Maia in der Analyse (nur mit dem Schalter "maia"): wie oft spielen Spieler der eigenen Staerke den Zug
  const MAIA_AN = lsGet("ui.vorschau.maia", "0") === "1", maiaMerk = {};
  const tiefe = () => Math.max(8, Math.min(26, parseInt(lsGet("ana.tiefe", "16"), 10) || 16));
  // Haeufigster Zug auf dem eigenen Niveau. Patzer = kostet mindestens 30 Punkte Gewinnchance (wie bei Lichess).
  const maiaTop = {};
  function maiaZeile(mz, lines, fen, white) {
    if (!mz || !mz.zuege) return "";
    let uci = "", p = 0;
    Object.keys(mz.zuege).forEach((u) => { if (mz.zuege[u] > p) { p = mz.zuege[u]; uci = u; } });
    if (!uci) return "";
    const key = fen + "|" + uci;
    let t = maiaTop[key];
    const n = lines.findIndex((l) => l.uci === uci);
    if (n >= 0 && lines[0].ev && lines[n].ev) {       // steht unter den drei Varianten: Wert ist schon da
      const s = white ? 1 : -1;
      t = { san: lines[n].pv[0], patzer: wp(s * lines[0].ev.cp) - wp(s * lines[n].ev.cp) >= 0.3, beste: n === 0 };
    } else if (!t) {
      t = maiaTop[key] = { san: "", patzer: null };
      fetch("/api/kurs/bewertung?fen=" + encodeURIComponent(fen) + "&uci=" + uci).then((r) => (r.ok ? r.json() : null)).then((d) => {
        if (!d) return;
        t.san = d.san || "";
        if (d.cp != null && d.bestCp != null) { t.patzer = wp(d.bestCp) - wp(d.cp) >= 0.3; t.beste = d.cp >= d.bestCp; }
        plan();
      }).catch(() => { /* ohne Stockfish: nur der Zug */ });
    }
    const rot = t.patzer === true;
    return '<div class="pzx-maia' + (rot ? " rot" : "") + '" title="Maia-' + mz.netz + ": der Zug, den Spieler deiner St\u00e4rke hier am h\u00e4ufigsten spielen. Rot = Patzer (kostet mindestens 30 Punkte Gewinnchance).\">" +
      "Lichess " + mz.netz + ": <b>" + esc(t.san ? san(t.san) : uci) + "</b> " + maiaPct(p) +
      (rot ? " \u2013 <em>Blunder</em>" : (t.beste ? " \u2013 bester" : "")) + "</div>";
  }
  const maiaPct = (p) => (p == null || p < 0.01 ? "<1 %" : Math.round(p * 100) + " %");
  function maiaFuer(fen) {
    if (!MAIA_AN || !fen) return null;
    if (maiaMerk[fen]) return maiaMerk[fen].d;
    maiaMerk[fen] = { d: null };
    fetch("/api/maia/zuege?fen=" + encodeURIComponent(fen)).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && d.zuege) { maiaMerk[fen].d = d; plan(); } }).catch(() => { /* ohne Maia: keine Angabe */ });
    return null;
  }
  function render() {
    ax.raf = 0;
    const pz = $("pz-ana"), box = $("pz-ana-lines"), mvb = $("pz-ana-moves");
    if (!pz || !box || !mvb || !ax.root) return;
    if (pz.hidden) { ax.open = false; return; }
    if (!ax.open) { ax.open = true; ax.cache = {}; } // neues Puzzle: Werte der Zugliste verwerfen
    const li = $("pz-ana-lichess"), eng = $("pz-ana-engine");
    const href = (li && li.getAttribute("href")) || "";
    let fen = "";
    try { fen = decodeURIComponent(href.split("/analysis/")[1] || "").replace(/_/g, " "); } catch (_) { fen = ""; }
    const white = (fen.split(" ")[1] || "w") === "w";
    const lines = [].slice.call(box.querySelectorAll(".ana-line")).map((l) => ({
      uci: l.dataset.uci || "",
      ev: parseEval((l.querySelector(".ana-eval") || {}).textContent),
      pv: ((l.querySelector(".ana-pv") || {}).textContent || "").trim().split(/\s+/).filter(Boolean),
    }));
    ax.lines = lines;
    const status = ((box.querySelector(".stat-empty") || {}).textContent || "").trim();
    const waiting = !lines.length && /rechnet/.test(status);
    const dm = /Tiefe\s+(\d+)/.exec(box.textContent || "");
    const engOn = !eng || eng.checked;

    // Zugliste: Schluessel je Zug = Weg dorthin, damit Werte beim Verzweigen stimmen
    const items = [];
    let path = "", curKey = "";
    [].slice.call(mvb.children).forEach((c) => {
      if (c.classList.contains("no")) { items.push({ no: c.textContent }); return; }
      if (!c.classList.contains("mv")) return;
      const i = c.dataset.i || "0";
      if (i !== "0") path += " " + c.textContent;
      const it = { i: i, text: i === "0" ? "Start" : san(c.textContent), key: path, cur: c.classList.contains("cur"), own: c.classList.contains("own") };
      if (it.cur) curKey = path;
      items.push(it);
    });
    if (lines.length && lines[0].ev) ax.cache[curKey] = lines[0].ev.text;

    const v = verdict(lines, white, status);
    const chip = lines.length ? (dm ? "Tiefe " + dm[1] : "") : (waiting ? "rechnet \u2026" : (engOn ? "" : "Engine aus"));
    let html = '<div class="pzx-head"><span class="analysis-title">Puzzle-Analyse</span>' +
      '<span class="pzx-info">' + (chip && !dm ? esc(chip) + " \u00b7 " : "") + "Tiefe <b>" + tiefe() + "</b></span>" +
      '<span class="pzx-tf"><button type="button" data-act="tief+" title="Tiefer rechnen (+2)" aria-label="Tiefe erh\u00f6hen">\u25b2</button>' +
      '<button type="button" data-act="tief-" title="Weniger tief rechnen (\u22122)" aria-label="Tiefe verringern">\u25bc</button></span>' +
      (fen ? '<span class="pzx-info">Material ' + esc(material(fen)) + "</span>" : "") +
      '<span class="pzx-sp"></span>' +
      '<button type="button" class="pzx-eng" role="switch" aria-checked="' + (engOn ? "true" : "false") + '" data-act="eng"><i></i>Engine</button>' +
      '<a class="ghost-btn small" target="_blank" rel="noopener" href="' + esc(href) + '" title="Diese Stellung im Lichess-Analysebrett \u00f6ffnen">Lichess \u2197</a>' +
      '<button type="button" class="help-btn" title="Freie Z\u00fcge z\u00e4hlen nicht zur Wertung. Pfeiltasten bl\u00e4ttern, ein Klick auf eine Variante f\u00fchrt den Zug aus, ein Klick auf einen Zug springt dorthin.">?</button></div>';
    // Marty, 27.12.2026: der Kopf mit grossem Wert und Urteilssatz entfaellt
    const mz = maiaFuer(fen);
    html += '<div class="pzx-lines">';
    for (let n = 0; n < 3; n++) {
      const l = lines[n];
      if (l) {
        html += '<button type="button" class="pzx-line' + (n ? "" : " best") + '" data-n="' + n + '" title="Zug ausf\u00fchren">' +
          '<span class="pzx-pill" data-lead="' + (l.ev ? leadOf(l.ev.cp) : "n") + '">' + esc(l.ev ? l.ev.text : "?") + "</span>" +
          '<span class="pzx-mv">' + esc(san(l.pv[0])) + '</span><span class="pzx-pv">' + esc(l.pv.slice(1).map(san).join(" ")) + "</span>" +
          '<span class="pzx-note"' + (mz ? ' title="So oft spielen Spieler um ' + mz.netz + ' diesen Zug (Maia). Nur Einordnung, keine Bewertung."' : "") + ">" +
          (mz && l.uci ? "Maia " + maiaPct(mz.zuege[l.uci]) : "") + "</span></button>";
      } else {
        html += '<div class="pzx-line' + (waiting ? " wait" : "") + '">' + (waiting ? '<span class="pzx-pill"></span><span></span><span class="pzx-pv"></span>' : "") + "</div>";
      }
    }
    html += "</div>" + maiaZeile(mz, lines, fen, white) + '<div class="pzx-moves"><button type="button" class="nav" data-act="prev" aria-label="Zug zur\u00fcck">\u25c0</button>' +
      '<button type="button" class="nav" data-act="next" aria-label="Zug vor">\u25b6</button>';
    items.forEach((it) => {
      if (it.no) { html += '<span class="no">' + esc(it.no) + "</span>"; return; }
      const ev = ax.cache[it.key];
      html += '<button type="button" class="' + (it.cur ? "cur" : "") + (it.own ? " own" : "") + '" data-i="' + esc(it.i) + '"' +
        (ev ? ' title="Bewertung ' + esc(ev) + '"' : "") + "><b>" + esc(it.text) + "</b>" +
        (ev ? "<span>" + esc(ev) + "</span>" : "") + "</button>";
    });
    html += "</div>";
    ax.root.innerHTML = html;
    const cur = ax.root.querySelector(".pzx-moves .cur"), mv = ax.root.querySelector(".pzx-moves");
    if (cur && mv && cur.offsetTop + cur.offsetHeight > mv.scrollTop + mv.clientHeight) mv.scrollTop = cur.offsetTop;
    if (window.__evx) window.__evx.ghost(null);
    if (engOn) shapes(-1);
  }
  function anaSetup() {
    const pz = $("pz-ana"), box = $("pz-ana-lines"), mvb = $("pz-ana-moves");
    if (!pz || !box || !mvb) return;
    if (!ax.root) {
      ax.root = el("div", "pzx");
      pz.appendChild(ax.root);
      const mo = new MutationObserver(plan);
      mo.observe(box, { childList: true, subtree: true, characterData: true });
      mo.observe(mvb, { childList: true, subtree: true, characterData: true });
      mo.observe(pz, { attributes: true, attributeFilter: ["hidden"] });
      const li = $("pz-ana-lichess"), eng = $("pz-ana-engine");
      if (li) mo.observe(li, { attributes: true, attributeFilter: ["href"] });
      if (eng) eng.addEventListener("change", plan);
      const pick = (sel, n) => { const o = $(sel); return o ? o.querySelectorAll(n) : []; };
      ax.root.addEventListener("click", (e) => {
        const t = e.target.closest("[data-n],[data-i],[data-act]");
        if (!t) return;
        if (t.dataset.act === "tief+" || t.dataset.act === "tief-") {      // Analyse-Tiefe verstellen, app.js rechnet neu
          lsSet("ana.tiefe", String(Math.max(8, Math.min(26, tiefe() + (t.dataset.act === "tief+" ? 2 : -2)))));
          window.dispatchEvent(new Event("pt-ana-tiefe"));
          plan();
          return;
        }
        let o = null;
        if (t.dataset.n != null) o = pick("pz-ana-lines", ".ana-line")[+t.dataset.n];
        else if (t.dataset.i != null) o = pick("pz-ana-moves", '.mv[data-i="' + t.dataset.i + '"]')[0];
        else if (t.dataset.act === "eng") o = $("pz-ana-engine");
        else if (t.dataset.act === "prev") o = $("ana-prev");
        else if (t.dataset.act === "next") o = $("ana-next");
        if (o) o.click();
      });
      ax.root.addEventListener("mouseover", (e) => {
        const t = e.target.closest(".pzx-line[data-n]");
        if (!t) return;
        const n = +t.dataset.n, l = ax.lines[n];
        shapes(n);
        if (window.__evx && l && l.ev) window.__evx.ghost(l.ev.cp, l.ev.text);
      });
      ax.root.addEventListener("mouseout", (e) => {
        const t = e.target.closest(".pzx-line[data-n]");
        if (!t || (e.relatedTarget && t.contains(e.relatedTarget))) return;
        shapes(-1);
        if (window.__evx) window.__evx.ghost(null);
      });
    }
    plan();
  }
  if (ANA) {
    addCss("pzx-css", ANA_CSS);
    document.body.classList.add("pzx-on");
    onUi(anaSetup);
  }
})();
