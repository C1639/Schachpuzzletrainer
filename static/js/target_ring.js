/*
 * Puzzletrainer - fertige Ringe der Zielscheibe als "uebernommenes Gebiet"
 * ------------------------------------------------------------------------
 * Tuerkiser Schein, dahinter ziehen kleine Schachfiguren durch und funkeln.
 * Mit jedem fertigen Ring kommen neue Figuren dazu und tauchen dann in ALLEN Ringen auf:
 *   1 Ring (1200) Bauer . 2 (1500) + Springer, Laeufer . 3 (1800) + Turm . 4 (2100) + Dame, Koenig
 *
 * Zeichnet auf zwei Canvas unter und ueber der SVG-Zielscheibe (v188.js, targetSvg),
 * Koordinaten wie dort: 640 x 640. Rechnet nur, wenn die Zielscheibe zu sehen ist.
 * Bei "Animationen aus" (ui-noanim) oder reduzierter Bewegung: Standbild.
 *
 *   window.__targetRing.mount(box, n, { flood, onFlood })
 *     box = .v8-target mit der SVG, n = fertige Ringe,
 *     flood = der letzte Ring laedt sich auf, sobald er zu sehen ist; onFlood = jetzt gestartet
 */
(() => {
  "use strict";
  const R0 = 74, RW = 46, CX = 320, CY = 318, TAU = Math.PI * 2;
  const VX = 15, VY = -11, SIZE = 7.8, STEP = 25, FILL_S = 1.5;
  const px = (a, r) => CX + Math.cos(a) * r, py = (a, r) => CY + Math.sin(a) * r, rnd = (a, b) => a + Math.random() * (b - a);
  const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const smooth = (x) => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };
  const bump = (x) => Math.exp(-x * x);

  // Formen im 24er-Raster, selbst gezeichnet (keine Schriftzeichen, sieht ueberall gleich aus)
  const FORM = {
    bauer: "M12 3a3.7 3.7 0 0 1 2.3 6.6h1.9v1.9h-2.1c.2 3 1.2 4.8 3.2 6.3V21H6.7v-3.2c2-1.5 3-3.3 3.2-6.3H7.8V9.6h1.9A3.7 3.7 0 0 1 12 3z",
    springer: "M7 21.4c-.2-4.2 1.6-6.2 4.1-8.3.6-.5.8-1 .7-1.6-1 .9-2.3 1.2-3.5 1.4L6.5 14.7 3.6 13.3c-.2-1.2.1-2 .7-3L6.7 6.2 6.6 2.2l3.3 2.3C15.6 4.3 20 8 19.6 14.6c-.1 2.5-.4 4.6-.1 6.8zM9.3 7.1a1 1 0 1 0 .01 2 1 1 0 0 0 0-2z",
    laeufer: "M12 2a1.6 1.6 0 0 1 1.1 2.8c2.7 2 4.1 4.4 4.1 6.8 0 1.9-.9 3.3-2.4 4.1l.5 1.9H18V21H6v-3.4h2.7l.5-1.9c-1.5-.8-2.4-2.2-2.4-4.1 0-2.4 1.4-4.8 4.1-6.8A1.6 1.6 0 0 1 12 2z",
    turm: "M5.6 3h3.2v2.4h1.8V3h2.8v2.4h1.8V3h3.2v5.4l-2.2 1.7.6 6.6h1.6V21H5.6v-4.3h1.6l.6-6.6-2.2-1.7z",
    dame: "M3 6.6l4 4.6L8.4 4 12 9.8 15.6 4 17 11.2l4-4.6-2.2 10.6V21H5.2v-3.8z",
    koenig: "M10.8 1.8h2.4v2h2.1v2.2h-2.1v1.8c3.2-2 7.2-.8 7.2 2.7 0 2.4-1.6 4.4-3.2 5.8V21H6.8v-4.7c-1.6-1.4-3.2-3.4-3.2-5.8 0-3.5 4-4.7 7.2-2.7V6H8.7V3.8h2.1z",
  };
  // Welche Figur steht an diesem Platz, wenn `stage` Ringe fertig sind? Aufbauend: wer
  // nicht abgeloest wird, bleibt. So kommen neue Figuren ueberall dazu, ohne dass alles springt.
  function kindAt(i, j, stage) {
    if (stage >= 4) { const h = hash(i + 41, j + 5); if (h < 0.2) return "dame"; if (h < 0.36) return "koenig"; }
    if (stage >= 3 && hash(i + 17, j + 29) < 0.32) return "turm";
    if (stage >= 2) { const h = hash(i + 3, j + 11); if (h < 0.34) return "springer"; if (h < 0.64) return "laeufer"; }
    return "bauer";
  }
  const NEWEST = [["bauer"], ["springer", "laeufer"], ["turm"], ["dame", "koenig"]];   // gross im Hintergrund, fliegen beim Abschluss
  const newestAt = (i, j, stage) => { const a = NEWEST[Math.max(0, stage - 1)]; return a[Math.floor(hash(i + 3, j + 11) * a.length)]; };

  const stamps = {};
  function stamp(kind) {                                           // je Form ein mattes und ein leuchtendes Bild, einmal vorgezeichnet
    if (stamps[kind]) return stamps[kind];
    stamps[kind] = [0, 1].map((hot) => {
      const b = document.createElement("canvas"); b.width = b.height = 96; const c = b.getContext("2d"), p = new Path2D(FORM[kind]);
      c.translate(48, 48); c.scale(2, 2); c.translate(-12, -12); c.fillStyle = hot ? "#f2fffd" : "#a6fff4";
      if (hot) { c.shadowColor = "#7dfff0"; c.shadowBlur = 20; c.fill(p, "evenodd"); }
      c.fill(p, "evenodd");
      return b;
    });
    return stamps[kind];
  }

  function createZone(low, high) {
    const cl = low.getContext("2d"), ch = high.getContext("2d");
    let ctx = cl, rings = [], free = [], waves = [], stage = 0, morph = null;

    function annulus(c, ri, ro) { c.beginPath(); c.arc(CX, CY, ro, 0, TAU); c.arc(CX, CY, ri, 0, TAU, true); c.closePath(); }
    function baseLayer(g) {                                        // Schein: Raender hell, innen satt
      const b = document.createElement("canvas"); b.width = b.height = low.width;
      const c = b.getContext("2d"); c.scale(low.width / 640, low.width / 640); annulus(c, g.ri, g.ro); c.clip();
      const gr = c.createRadialGradient(CX, CY, g.ri, CX, CY, g.ro);
      gr.addColorStop(0, "#35d3c5"); gr.addColorStop(0.16, "#1fa79e"); gr.addColorStop(0.5, "#17928b"); gr.addColorStop(0.82, "#20aaa1"); gr.addColorStop(1, "#3fe0d0");
      c.fillStyle = gr; c.fillRect(0, 0, 640, 640); return b;
    }
    function halo(r) {                                             // weicher Schein um das ganze Gebiet
      const b = document.createElement("canvas"); b.width = b.height = 640; const c = b.getContext("2d");
      const gr = c.createRadialGradient(CX, CY, r - 1, CX, CY, r + 30);
      gr.addColorStop(0, "rgba(63,224,208,.55)"); gr.addColorStop(0.3, "rgba(63,224,208,.20)"); gr.addColorStop(1, "rgba(63,224,208,0)");
      c.fillStyle = gr; c.beginPath(); c.arc(CX, CY, r + 30, 0, TAU); c.arc(CX, CY, r, 0, TAU, true); c.fill(); return b;
    }
    function make(k, level) {
      const g = { k, level, hold: false, flash: 0, ri: R0 + k * RW + 1.5, ro: R0 + (k + 1) * RW - 1.5 };
      g.base = baseLayer(g); g.halo = halo(g.ro); return g;
    }
    function setRings(n) { rings = []; free = []; waves = []; morph = null; stage = n; for (let k = 0; k < n; k++) rings.push(make(k, 1)); }
    // Ring k laedt sich auf; hold = leer stehen bleiben, bis release() kommt
    function flood(k, hold) { setRings(k); stage = Math.max(1, k); const g = make(k, 0); g.hold = !!hold; rings.push(g); }
    function release() { rings.forEach((g) => { g.hold = false; }); }

    function mark(kind, x, y, s, al, L) {                          // s = halbe Kantenlaenge, L = Leuchten 0..1; Form fuellt die halbe Bildkante
      const im = stamp(kind), d = s * 2;
      if (L < 1) { ctx.globalAlpha = al * (1 - L); ctx.drawImage(im[0], x - d, y - d, d * 2, d * 2); }
      if (L > 0.02) { ctx.globalAlpha = Math.min(1, L * Math.min(1, al * 2)); ctx.drawImage(im[1], x - d, y - d, d * 2, d * 2); }
    }
    // Grundwert + eigenes Funkeln + durchlaufender Energiestoss
    function light(i, j, t, sweep, g) {
      const h = hash(i, j), tw = hash(j, i + 7) < 0.5 ? Math.pow(0.5 + 0.5 * Math.sin(t * (0.9 + h * 1.5) + h * 60), 14) * 0.9 : 0;
      return Math.min(1, Math.max(tw, sweep * 0.6, g.flash));
    }
    // Ein Muster hinter allen Ringen, die Ringe sind Fenster darauf: Figuren laufen ueber die Ringlinien hinweg
    function layer(g, t, gap, s, vx, vy, al, small) {
      const ox = t * vx, oy = t * vy, R = g.ro + gap, band = ((t * 120) % 1500) - 450;
      const j0 = Math.floor((-R - oy) / gap), j1 = Math.ceil((R - oy) / gap), i0 = Math.floor((-R - ox) / gap) - 1, i1 = Math.ceil((R - ox) / gap);
      const at = small ? kindAt : newestAt;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i * gap + (j & 1 ? gap / 2 : 0) + ox, y = j * gap + oy, r = Math.hypot(x, y);
        if (r < g.ri - s * 1.4 || r > g.ro + s * 1.4) continue;
        const now = at(i, j, stage); let L = small ? light(i, j, t, bump(((x - y) * 0.707 - band) / 55), g) : 0;
        if (morph) {                                               // neue Figuren breiten sich vom neuen Ring nach innen aus
          const old = at(i, j, morph.from);
          if (old !== now) {
            const p = smooth((morph.t - Math.max(0, morph.r - r) / morph.r * 0.9) / 0.45);
            if (p < 1) { if (small) L = Math.max(L, Math.sin(Math.PI * p)); mark(old, CX + x, CY + y, s, al * (1 - p), L); }
            if (p > 0) mark(now, CX + x, CY + y, s * (1 + 0.22 * L), al * p, L);
            continue;
          }
        }
        mark(now, CX + x, CY + y, s * (1 + 0.22 * L), al, L);
      }
    }
    function finish(g) {                                           // Ring voll: Blitz, Welle, neue Figuren fliegen raus und ziehen ueberall ein
      const from = stage; stage = g.k + 1; g.flash = 1; waves.push({ r: g.ro, p: 0 });
      if (from !== stage) morph = { from, t: 0, r: g.ro };
      const kinds = NEWEST[g.k];
      for (let i = 0; i < 26; i++) { const a = rnd(0, TAU), v = rnd(25, 100); free.push({ x: px(a, g.ro), y: py(a, g.ro), vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: rnd(4.5, 8), kind: kinds[i % kinds.length], life: 0, max: rnd(0.5, 1.1) }); }
    }
    function clear(c, v) { const K = v.width / 640; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, v.width, v.height); c.setTransform(K, 0, 0, K, 0, 0); }
    function draw(t, dt) {
      clear(ch, high); clear(cl, low); ctx = cl;
      if (morph) { morph.t += dt; if (morph.t > 1.5) morph = null; }
      for (const g of rings) {
        if (g.level < 1 && !g.hold) { g.level = Math.min(1, g.level + dt / FILL_S); if (g.level === 1) finish(g); }
        const e = smooth(g.level), a0 = Math.PI / 2 - e * Math.PI, a1 = Math.PI / 2 + e * Math.PI;
        if (g.base.width !== low.width) g.base = baseLayer(g);
        ctx.save();
        if (e < 1) {                                               // Uebernahme: von unten links und rechts hoch
          ctx.fillStyle = "rgba(63,224,208,.10)"; annulus(ctx, g.ri, g.ro); ctx.fill();
          ctx.beginPath(); ctx.arc(CX, CY, g.ro, a0, a1); ctx.arc(CX, CY, g.ri, a1, a0, true); ctx.closePath(); ctx.clip();
        }
        if (e > 0) {
          ctx.drawImage(g.base, 0, 0, 640, 640); annulus(ctx, g.ri, g.ro); ctx.clip();
          layer(g, t, 70, 17, -7, 5, 0.15, false);
          layer(g, t, STEP, SIZE, VX, VY, 0.5, true);
          ctx.globalAlpha = 1;
          if (g.flash > 0) { ctx.fillStyle = "rgba(150,255,243," + 0.55 * g.flash * g.flash + ")"; ctx.fillRect(0, 0, 640, 640); }
        }
        ctx.restore();
        ctx.lineWidth = 1.8; ctx.strokeStyle = "rgba(170,255,246," + (e < 1 ? 0.35 : 0.95) + ")"; ctx.beginPath(); ctx.arc(CX, CY, g.ro, 0, TAU); ctx.stroke();
        ctx.lineWidth = 1.2; ctx.strokeStyle = "rgba(170,255,246," + (e < 1 ? 0.2 : 0.65) + ")"; ctx.beginPath(); ctx.arc(CX, CY, g.ri, 0, TAU); ctx.stroke();
        if (e > 0 && e < 1) for (const a of [a0, a1]) { ctx.strokeStyle = "#f4fffe"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(px(a, g.ri + 1), py(a, g.ri + 1)); ctx.lineTo(px(a, g.ro - 1), py(a, g.ro - 1)); ctx.stroke(); }
        g.flash = Math.max(0, g.flash - dt * 1.5);
      }
      ctx = ch;
      const full = rings.filter((g) => g.level === 1), rim = full[full.length - 1];
      if (rim) { ctx.globalAlpha = Math.min(1, 0.55 + 0.15 * Math.sin(t * 1.4) + 0.4 * rim.flash); ctx.drawImage(rim.halo, 0, 0, 640, 640); }
      waves = waves.filter((w) => { w.p += dt / 0.8; if (w.p >= 1) return false; ctx.globalAlpha = 0.8 * (1 - w.p) * (1 - w.p); ctx.strokeStyle = "#b9fff6"; ctx.lineWidth = 3.5 * (1 - w.p) + 0.8; ctx.beginPath(); ctx.arc(CX, CY, w.r + 46 * (1 - Math.pow(1 - w.p, 3)), 0, TAU); ctx.stroke(); return true; });
      free = free.filter((p) => { p.life += dt; if (p.life >= p.max) return false; p.x += p.vx * dt; p.y += p.vy * dt; ctx.globalAlpha = 1 - p.life / p.max; ctx.drawImage(stamp(p.kind)[1], p.x - p.s * 2, p.y - p.s * 2, p.s * 4, p.s * 4); return true; });
      ctx.globalAlpha = 1;
    }
    return { setRings, flood, release, draw };
  }

  // ------------------------------------------------------------ Einhaengen
  const calm = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false, addEventListener() {} };
  const still = () => calm.matches || document.body.classList.contains("ui-noanim");
  let live = null;                                                 // laufendes Aufladen { n, at }: ueberlebt ein Neuzeichnen der Zielscheibe
  const LIVE_MS = (FILL_S + 1.5) * 1000;
  const views = new Set();

  function css() {
    if (document.getElementById("target-ring-css")) return;
    const st = document.createElement("style"); st.id = "target-ring-css";
    st.textContent = ".v8-target{position:relative}.v8-target>svg{position:relative;z-index:1}" +
      ".v8-target>canvas{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:0}" +
      ".v8-target>canvas.tr-top-layer{z-index:2}";
    document.head.appendChild(st);
  }

  function mount(box, n, opt) {
    const o = opt || {}; css();
    views.forEach((v) => v.check());                               // abgehaengte Ansichten loswerden
    const svg = box && box.querySelector("svg");
    if (!svg || !(n > 0)) return null;
    const low = document.createElement("canvas"), high = document.createElement("canvas");
    low.setAttribute("aria-hidden", "true"); high.setAttribute("aria-hidden", "true"); high.className = "tr-top-layer";
    const zone = createZone(low, high);
    let raf = 0, last = 0, seen = false, wait = 0, dead = false;

    function size() {                                              // Aufloesung an die Anzeige anpassen
      const r = svg.getBoundingClientRect(), css = Math.min(r.width, r.height);
      const want = css ? Math.max(400, Math.min(1280, Math.round(css * (window.devicePixelRatio || 1)))) : 960;
      if (Math.abs(want - low.width) > 24) { low.width = low.height = high.width = high.height = want; return true; }
      return false;
    }
    function loop(ts) {
      raf = 0; if (!check()) return;
      if (!seen || still()) { update(); return; }
      const ms = ts - (last || ts);
      if (!last || ms >= 14) { last = ts; zone.draw(ts / 1000, Math.min(0.05, ms / 1000)); }
      raf = requestAnimationFrame(loop);
    }
    function picture() { zone.draw(still() ? 20 : performance.now() / 1000, 0); }   // Standbild: immer dasselbe Bild
    let flooding = false, frozen = false;
    function begin() { if (!flooding) return; flooding = false; live = { n, at: performance.now() }; zone.release(); if (o.onFlood) o.onFlood(); }
    function update() {
      if (dead) return;
      if (still()) {
        cancelAnimationFrame(raf); raf = 0; clearTimeout(wait); wait = 0;
        if (flooding && seen) { flooding = false; if (o.onFlood) o.onFlood(); }
        if (!frozen) { frozen = true; zone.setRings(n); picture(); }
        return;
      }
      frozen = false;
      if (!seen) { cancelAnimationFrame(raf); raf = 0; return; }
      if (flooding && !wait) wait = setTimeout(() => { wait = 0; if (seen && check()) begin(); }, 450);   // kurz ankommen lassen
      if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
    }
    const io = new IntersectionObserver((es) => { const e = es[es.length - 1]; seen = e.isIntersecting && e.intersectionRatio > 0.2; update(); }, { threshold: [0, 0.2, 0.25] });
    const ro = window.ResizeObserver ? new ResizeObserver(() => { if (!dead && size()) picture(); }) : null;
    function check() {
      if (dead) return false;
      if (box.isConnected && low.isConnected) return true;
      dead = true; cancelAnimationFrame(raf); clearTimeout(wait); io.disconnect(); if (ro) ro.disconnect(); views.delete(view); return false;
    }
    const view = { check, update };

    size();
    const age = live && live.n === n ? performance.now() - live.at : Infinity;
    if (!still() && age < LIVE_MS) {                               // mitten im Aufladen neu gezeichnet: an derselben Stelle weiter
      zone.flood(n - 1); for (let s = age / 1000; s > 0; s -= 0.05) zone.draw(performance.now() / 1000 - s, Math.min(0.05, s));
    } else if (o.flood && !still()) { flooding = true; zone.flood(n - 1, true); } else { zone.setRings(n); if (o.flood) flooding = true; }
    box.prepend(low); box.appendChild(high);
    picture(); views.add(view); io.observe(box); if (ro) ro.observe(svg);
    return view;
  }

  const all = () => views.forEach((v) => { if (v.check()) v.update(); });
  function watch() { new MutationObserver(all).observe(document.body, { attributes: true, attributeFilter: ["class"] }); }
  if (document.body) watch(); else document.addEventListener("DOMContentLoaded", watch, { once: true });
  if (calm.addEventListener) calm.addEventListener("change", all);

  window.__targetRing = { mount, createZone, replay: () => { live = null; } };
})();
