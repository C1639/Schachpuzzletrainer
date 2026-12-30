/*
 * promotion.js - Umwandlungsfigur waehlen (halber Donut ueber dem Brett)
 *
 * window.__promo = {
 *   ask({ to, color }, cb)   Auswahl oeffnen; cb("q"|"n"|"r"|"b") oder cb(null) bei Abbruch
 *   close()                  Auswahl still schliessen (neue Stellung, cb wird NICHT gerufen)
 *   needed(to)               true, wenn das Feld am oberen Brettrand liegt (unten zieht der Gegner)
 *   pulse(to)                kurzes Aufleuchten des Umwandlungsfelds
 *   isOpen()
 * }
 * Rein visuell, kein Text. Reihenfolge Dame, Springer, Turm, Laeufer.
 * Tasten: D/S/T/L (auch Q/N/R/B), Pfeile, Enter/Leertaste = angewaehlte Figur, Esc = zurueck.
 * Zweiter Klick auf das Zielfeld = Dame. Klick daneben = Zug zurueck.
 * Liegt als eigene Ebene ueber der Seite: das Layout und --board-size bleiben unberuehrt.
 */
(function () {
  "use strict";
  const ROLES = ["q", "n", "r", "b"];
  const PIECE = { q: "queen", n: "knight", r: "rook", b: "bishop" };
  const NAME = { q: "Dame", n: "Springer", r: "Turm", b: "Läufer" };
  const KEYS = { d: "q", q: "q", s: "n", n: "n", t: "r", r: "r", l: "b", b: "b" };
  const NS = "http://www.w3.org/2000/svg";
  // Masse fuer ein 60-px-Feld, werden mit dem Brett skaliert
  const C = 124, RO = 114, RI = 72, GAP = 0.022, HIT_O = 124, HIT_I = 60, GAP_TOP = 12;

  const ARC = ROLES.map((_, i) => {
    const a0 = -Math.PI / 2 + i * Math.PI / 4 + (i ? GAP : 0);
    const a1 = -Math.PI / 2 + (i + 1) * Math.PI / 4 - (i < 3 ? GAP : 0);
    const P = (a, r) => (C + r * Math.sin(a)).toFixed(1) + "," + (C - r * Math.cos(a)).toFixed(1);
    const ring = (ro, ri) => "M" + P(a0, ro) + " A" + ro + "," + ro + " 0 0 1 " + P(a1, ro) +
      " L" + P(a1, ri) + " A" + ri + "," + ri + " 0 0 0 " + P(a0, ri) + "Z";
    const m = (a0 + a1) / 2, rm = (RO + RI) / 2;
    return { d: ring(RO, RI), hit: ring(HIT_O, HIT_I),
      ox: 4 * Math.sin(m), oy: -4 * Math.cos(m),
      x: C + rm * Math.sin(m) - 22, y: C - rm * Math.cos(m) - 22 };
  });

  let cur = null;        // { root, to, cb, hi, raf, off }
  let cssDone = false;

  function css() {
    if (cssDone) return;
    cssDone = true;
    const st = document.createElement("style");
    st.id = "promo-css";
    st.textContent =
      ".promo{position:fixed;inset:0;z-index:90;pointer-events:none;outline:none}" +
      ".promo-cover,.promo-sq{position:absolute;border:0;padding:0;background:transparent;pointer-events:auto}" +
      ".promo-cover{cursor:default}.promo-sq{cursor:pointer}" +
      ".promo-donut{position:absolute;width:248px;height:124px;transform-origin:0 0}" +
      ".promo-in{position:absolute;inset:0;transform-origin:50% 100%;animation:promo-auf .2s cubic-bezier(.2,.9,.3,1.2)}" +
      // dunkler Hof, damit Kopfleiste und Motiv-Zeile nicht durch die offene Mitte scheinen
      ".promo-in::before{content:'';position:absolute;left:-18px;right:-18px;top:-18px;bottom:-4px;" +
      "border-radius:142px 142px 0 0;background:radial-gradient(circle at 50% 142px,var(--promo-bg) 0 124px,transparent 142px)}" +
      ".promo svg{position:absolute;left:0;top:0;width:248px;height:124px;overflow:visible}" +
      ".promo .seg{fill:#7a8592;stroke:none;stroke-width:1.2;transition:transform .18s ease-out,fill .18s}" +
      ".promo .seg.on{fill:var(--promo-field);stroke:rgba(255,255,255,.75)}" +
      ".promo .glow{fill:var(--promo-field);opacity:0;filter:blur(8px);transition:opacity .18s}" +
      ".promo .glow.on{opacity:.6}" +
      ".promo-hit{position:absolute;inset:0;border:0;padding:0;background:transparent;cursor:pointer;pointer-events:auto}" +
      ".promo-fig{position:absolute;width:44px;height:44px;z-index:1;animation:promo-fig .22s ease-out backwards}" +
      ".promo-fig.on{z-index:2}" +
      ".promo-fig i{display:block;width:44px;height:44px;background-size:contain;background-repeat:no-repeat;" +
      "background-position:center;transition:transform .18s cubic-bezier(.3,1.6,.5,1),filter .18s}" +
      ".promo-fig.on i{filter:drop-shadow(0 3px 4px rgba(0,0,0,.45))}" +
      ".promo-pulse{position:fixed;z-index:89;pointer-events:none;opacity:0;animation:promo-puls .45s ease-out}" +
      "@keyframes promo-auf{from{opacity:0;transform:scale(.82)}}" +
      "@keyframes promo-fig{from{opacity:0;transform:translateY(10px)}}" +
      "@keyframes promo-puls{from{box-shadow:0 0 0 0 rgba(255,255,255,.8);opacity:1}to{box-shadow:0 0 0 16px rgba(255,255,255,0);opacity:0}}" +
      "body.ui-noanim .promo *,body.ui-noanim .promo-pulse{animation:none!important;transition:none!important}" +
      "@media (prefers-reduced-motion:reduce){.promo *,.promo-pulse{animation:none!important;transition:none!important}}";
    document.head.appendChild(st);
  }

  const boardEl = () => document.getElementById("board");
  function orientation() {
    const g = window.__ground;
    return (g && g.state && g.state.orientation) || "white";
  }

  // Bild aus dem gewaehlten Figurensatz: kurz ein unsichtbares <piece> ins Brett
  // haengen und das Hintergrundbild ablesen - passt so zu jedem Satz
  function pieceImage(role, color) {
    const b = boardEl();
    if (!b) return "";
    const el = document.createElement("piece");
    el.className = color + " " + PIECE[role];
    el.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    b.appendChild(el);
    const bg = getComputedStyle(el).backgroundImage;
    el.remove();
    return bg && bg !== "none" ? bg : "";
  }

  // Grundfarbe des Umwandlungsfelds aus dem Brett-Thema
  function fieldColor(to) {
    const c = window.__boardColors || {};
    const light = ("abcdefgh".indexOf(to[0]) + 1 + Number(to[1])) % 2 === 1;
    return light ? (c.light || "#f0d9b5") : (c.dark || "#b58863");
  }

  // Lage des Zielfelds und Platz fuer den Donut (2D und 3D)
  function geometry(to) {
    const b = boardEl();
    const r = b && b.getBoundingClientRect();
    if (!r || r.width < 40) return null;
    const f = "abcdefgh".indexOf(to[0]), n = Number(to[1]);
    const b3 = window.__board3d;
    let sq = r.width / 8, x, y, top = r.top - GAP_TOP, cx;
    let p = null;
    if (b3 && b3.isActive && b3.isActive() && b3._screen) {
      p = b3._screen(to);
      const q = p && b3._screen("abcdefgh"[f < 7 ? f + 1 : f - 1] + to[1]);
      if (p && q) {
        const s3 = Math.max(24, Math.min(sq * 1.3, Math.hypot(p.x - q.x, p.y - q.y)));
        x = p.x - s3 / 2; y = p.y - s3 / 2; cx = p.x;
        // Figuren ragen im 3D-Bild nach oben: Donut darueber ansetzen
        top = p.y - s3 * 1.9;
        sq = s3;
      } else p = null;
    }
    if (!p) {
      const white = orientation() === "white";
      x = r.left + (white ? f : 7 - f) * sq;
      y = r.top + (white ? 8 - n : n - 1) * sq;
      cx = x + sq / 2;
    }
    // so gross wie ein Feld es hergibt, aber nur so hoch, wie ueber dem Brett Platz ist
    const k = Math.max(0.7, Math.min(1.5, (r.width / 8) / 60, (top - 4) / C));
    const half = C * k;
    if (r.width > 2 * half) cx = Math.max(r.left + half, Math.min(r.right - half, cx));
    top = Math.max(top, half + 4);                     // nie oben aus dem Fenster
    return { r, sq, x, y, cx, top, k };
  }

  function px(el, o) { for (const key in o) el.style[key] = o[key] + "px"; }

  function place() {
    if (!cur) return;
    const g = geometry(cur.to);
    if (!g) { cancel(); return; }
    const sig = [g.r.left, g.r.top, g.r.width, g.x, g.y, g.cx, g.top, g.k].map((v) => v.toFixed(1)).join();
    if (sig !== cur.sig) {
      cur.sig = sig;
      px(cur.cover, { left: g.r.left, top: g.r.top, width: g.r.width, height: g.r.height });
      px(cur.square, { left: g.x, top: g.y, width: g.sq, height: g.sq });
      px(cur.donut, { left: g.cx - C * g.k, top: g.top - C * g.k });
      cur.donut.style.transform = "scale(" + g.k.toFixed(3) + ")";
    }
    cur.raf = requestAnimationFrame(place);            // folgt Fenstergroesse und 3D-Kamera
  }

  function highlight(i) {
    if (!cur) return;
    cur.hi = i;
    cur.parts.forEach((p, j) => {
      const on = i === j, a = ARC[j];
      p.seg.classList.toggle("on", on);
      p.glow.classList.toggle("on", on);
      p.fig.classList.toggle("on", on);
      const t = on ? "translate(" + a.ox.toFixed(1) + "px," + a.oy.toFixed(1) + "px)" : "none";
      p.seg.style.transform = t;
      p.img.style.transform = on ? t + " scale(1.36)" : "none";
    });
  }

  function teardown() {
    const c = cur;
    if (!c) return null;
    cur = null;
    cancelAnimationFrame(c.raf);
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onOutside, true);
    c.root.remove();
    return c;
  }
  function close() { teardown(); }
  function cancel() { const c = teardown(); if (c) c.cb(null); }
  function choose(role) { const c = teardown(); if (c) c.cb(role); }

  function onKey(e) {
    if (!cur || e.ctrlKey || e.altKey || e.metaKey) return;
    const el = e.target, tag = (el && el.tagName) || "";
    if (tag === "TEXTAREA" || (tag === "INPUT" && !/^(checkbox|radio|range|button)$/.test(el.type))) return;
    const key = e.key.toLowerCase();
    let hit = true;
    if (KEYS[key]) choose(KEYS[key]);
    else if (key === "escape") cancel();
    else if (key === "enter" || key === " ") { if (!e.repeat) choose(ROLES[cur.hi]); }
    else if (key === "arrowright") highlight((cur.hi + 1) % 4);
    else if (key === "arrowleft") highlight((cur.hi + 3) % 4);
    else hit = false;
    if (hit) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  // Klick ausserhalb von Brett und Donut: Zug zurueck, der Klick selbst wirkt normal weiter
  function onOutside(e) { if (cur && !cur.root.contains(e.target)) cancel(); }

  function button(cls, label) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.tabIndex = -1;
    b.setAttribute("aria-label", label);
    return b;
  }

  function ask(opts, cb) {
    close();
    if (!geometry(opts.to)) { cb("q"); return; }       // Brett nicht sichtbar
    css();
    const root = document.createElement("div");
    root.className = "promo"; root.tabIndex = -1;
    root.setAttribute("role", "dialog");
    root.style.setProperty("--promo-field", fieldColor(opts.to));
    const bg = getComputedStyle(document.body).backgroundColor;
    root.style.setProperty("--promo-bg", /rgba\(.*, 0\)|transparent/.test(bg) ? "#14181d" : bg);

    const cover = button("promo-cover", "Zug zurücknehmen");
    cover.addEventListener("click", cancel);
    cover.addEventListener("contextmenu", (e) => { e.preventDefault(); cancel(); });
    const square = button("promo-sq", NAME.q);
    square.addEventListener("click", () => choose("q"));

    const donut = document.createElement("div"); donut.className = "promo-donut";
    const inner = document.createElement("div"); inner.className = "promo-in";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 248 124"); svg.setAttribute("aria-hidden", "true");
    const path = (cls, d) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("class", cls); p.setAttribute("d", d); svg.appendChild(p); return p;
    };
    const glows = ARC.map((a) => path("glow", a.d)), segs = ARC.map((a) => path("seg", a.d));
    inner.appendChild(svg);
    const parts = ROLES.map((role, i) => {
      const a = ARC[i];
      const hit = button("promo-hit", NAME[role]);
      hit.dataset.role = role;
      hit.style.clipPath = 'path("' + a.hit + '")';
      // erst bei echter Mausbewegung, sonst gewinnt eine zufaellig dort liegende Maus gegen "Dame"
      hit.addEventListener("pointermove", () => { if (cur && cur.hi !== i) highlight(i); });
      hit.addEventListener("click", () => choose(role));
      const fig = document.createElement("div"); fig.className = "promo-fig";
      px(fig, { left: a.x, top: a.y });
      fig.style.animationDelay = 40 + i * 35 + "ms";
      const img = document.createElement("i");
      img.style.backgroundImage = pieceImage(role, opts.color);
      fig.appendChild(img);
      inner.appendChild(fig); inner.appendChild(hit);
      return { seg: segs[i], glow: glows[i], fig, img };
    });
    // Figuren liegen ueber den Klickflaechen, nehmen aber selbst keine Klicks an
    donut.appendChild(inner);
    root.append(cover, square, donut);
    document.body.appendChild(root);
    cur = { root, cover, square, donut, parts, to: opts.to, cb, hi: 0, raf: 0, sig: "" };
    highlight(0);
    place();
    if (!cur) return;
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onOutside, true);
    try { root.focus({ preventScroll: true }); } catch (_) { /* egal */ }
  }

  function pulse(to) {
    const g = geometry(to);
    if (!g) return;
    css();
    const el = document.createElement("div");
    el.className = "promo-pulse";
    px(el, { left: g.x, top: g.y, width: g.sq, height: g.sq });
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 600);
  }

  window.__promo = {
    ask, close, pulse,
    isOpen: () => !!cur,
    needed: (to) => to[1] === (orientation() === "white" ? "8" : "1"),
  };
})();
