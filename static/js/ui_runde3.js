/* UI-Runde 20.12.2026, Paket B (fest eingebaut am 22.12.2026, ohne Schalter)
 *
 *   radarform  Radar "Leistung pro Motiv" in der Analyse groesser, in zwei Formen:
 *              Radar mit Zuwachs-Flaeche (gegen 30/90 Tage oder den Start) und Zeitraffer
 *              (folgt dem Zeitraum oben; bei "Gesamt" mit Anstieg, Einpendeln und Hunderter-Vergleich).
 *   skala      Widget "Heute" im Status: Skala an den Punkten (oben/unten = Rating),
 *              Linie beim Durchschnitt, eine Zeile Erklaerung.
 *
 * Liest nur /api/radar und /api/motif/history (GET), speichert nichts ausser der
 * Ansicht (localStorage ui.r3.view, ui.r3.cmp). Das alte Radar bleibt im DOM
 * und wird nur ausgeblendet; die Grossansicht (Knopf am Titel) bleibt wie sie ist.
 */
(function () {
  "use strict";
  if (window.__uiRunde3) return;
  window.__uiRunde3 = true;
  var ls = function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } };
  var lsSet = function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} };
  var num = function (v) { return Math.round(v).toLocaleString("de-DE"); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  // Gemeinsamer Zwischenspeicher fuer GET-Abrufe (15 s), gleichlautend in lz_neu.js
  var getJson = window.__ptGet = window.__ptGet || (function () {
    var C = {};
    return function (u, ttl) {
      var c = C[u], now = Date.now();
      if (c && now - c.t < (ttl === undefined ? 15000 : ttl)) return c.p;
      var p = fetch(u).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
      C[u] = { t: now, p: p };
      p.catch(function () { if (C[u] && C[u].p === p) delete C[u]; });
      return p;
    };
  })();

  var css = document.createElement("style");
  css.textContent = [
    "#radar.r3-on>svg,#radar.r3-on>p{display:none}",
    "#radar.r3-on{height:auto!important;max-height:none!important}",
    "#radar.r3-on svg.r3-svg{display:block;width:100%!important;height:auto!important;max-height:none!important}",
    "#radar.r3-alt{display:flex;flex-direction:column;height:auto!important;max-height:none!important}",
    "#radar.r3-alt>.r3-box{order:-1}",
    "#radar.r3-alt>svg{align-self:center}",
    ".r3-svg text{font:11.5px 'JetBrains Mono',ui-monospace,monospace;fill:var(--muted,#8a97a6)}",
    ".r3-svg text.lab{font:12px system-ui,sans-serif;fill:var(--text,#e6ebf0)}",
    ".r3-svg .val{font-weight:600;fill:var(--text,#e6ebf0)}",
    ".r3-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 8px;font-size:11.5px;color:var(--muted,#8a97a6)}",
    ".r3-sp{flex:1 1 0}",
    ".r3-seg{display:inline-flex;border:1px solid var(--line,#2c343f);border-radius:6px;overflow:hidden}",
    ".r3-bar button,.r3-note button{height:24px;padding:0 9px;font:inherit;border:1px solid var(--line,#2c343f);background:transparent;color:var(--text,#e6ebf0);border-radius:6px;cursor:pointer}",
    ".r3-seg button{border:0;border-radius:0;color:var(--muted,#8a97a6)}",
    ".r3-seg button+button{border-left:1px solid var(--line,#2c343f)}",
    ".r3-seg button.on{background:color-mix(in srgb,var(--brass,#e0a458) 22%,transparent);color:var(--text,#e6ebf0)}",
    ".r3-bar button:hover,.r3-note button:hover{color:var(--text,#e6ebf0);border-color:var(--brass,#e0a458)}",
    ".r3-bar input[type=range]{flex:1 1 120px;min-width:90px;accent-color:var(--brass,#e0a458)}",
    ".r3-note{margin:6px 0 0;font-size:11.5px;line-height:1.5;color:var(--muted,#8a97a6)}",
    ".r3-note button{margin-left:8px}",
    ".r3-key{display:inline-block;width:9px;height:9px;border-radius:2px;margin:0 4px 0 8px;vertical-align:-1px}",
    ".r3-key:first-child{margin-left:0}",
    ".r3-dash{display:inline-block;width:16px;border-top:1.5px dashed var(--muted,#8a97a6);margin:0 5px 0 8px;vertical-align:3px}",
    ".r3-dash:first-child{margin-left:0}",
    ".r3-tab{width:100%;margin-top:8px;border-collapse:collapse;font-size:11.5px;color:var(--muted,#8a97a6)}",
    ".r3-tab th,.r3-tab td{text-align:left;padding:3px 8px 3px 0;border-top:1px solid var(--line,#2c343f);font-weight:400}",
    ".r3-tab thead th{border-top:0}",
    ".r3-tab tbody th{color:var(--text,#e6ebf0);font-family:'JetBrains Mono',ui-monospace,monospace}",
    ".r3-tab button{height:24px;padding:0 8px;font:inherit;border:1px solid var(--line,#2c343f);background:transparent;color:var(--text,#e6ebf0);border-radius:6px;cursor:pointer}",
    ".r3-tab button:hover{border-color:var(--brass,#e0a458)}",
    ".r3-dots{display:inline-block;width:16px;border-top:2px dotted var(--brass,#e0a458);margin:0 5px 0 2px;vertical-align:3px}",
    ".dw-d.r3-sk{display:flex;gap:5px;align-items:stretch}",
    ".dw-d.r3-sk svg{flex:1 1 0;min-width:0;width:auto}",
    ".r3-ax{display:flex;flex-direction:column;justify-content:space-between;text-align:right;font:11px/1 'JetBrains Mono',ui-monospace,monospace;color:var(--muted,#8a97a6);padding:1px 0}",
    ".r3-cap{grid-column:1/-1;font-size:11px;line-height:1.35;color:var(--muted,#8a97a6)}",
    ".r3-cap{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"
  ].join("\n");
  document.head.appendChild(css);

  /* ---------- Radar: Zuwachs-Flaeche und Zeitraffer ---------- */
  var VIEWS = [["band", "Radar"], ["alt", "Symbole"], ["zeit", "Zeitraffer"]];
  var CMPS = [["30", "30 Tage"], ["90", "90 Tage"], ["start", "Start"]];
  var ZN = 60;
  var rad = null, hist = null, view = /^(zeit|alt)$/.test(ls("ui.r3.view", "band")) ? ls("ui.r3.view", "band") : "band", cmp = ls("ui.r3.cmp", "90"), zi = ZN, playing = 0;
  var GOOD = "var(--good,#63b57e)", BAD = "var(--bad,#d1685f)", ACC = "var(--brass,#e0a458)", MUT = "var(--muted,#8a97a6)", LINE = "var(--line,#2c343f)", PANEL = "var(--panel,#1b2027)";
  // Tuerkis fuer die Form im Radar (Marty, 29.12.2026: "fuer radar die tuerkise farbe uebernehmen"), derselbe Ton
  // wie in der Ansicht "Symbole" (status_analyse.js, TQ). Messing bleibt fuer Knoepfe und die Einpendel-Marke.
  var TQ = "#3fe0d0";
  var uid = 0;

  function axes() { return (rad && rad.axes || []).filter(function (a) { return a.performance !== null && a.performance !== undefined; }); }
  // Der Server schreibt "Spiess"/"Haengende Figur"; i18n.js berichtigt das erst nach dem Zeichnen,
  // im Zeitraffer sprang der Text deshalb bei jedem Bild. Hier gleich richtig schreiben.
  function lab(a) { return typeof window.__t === "function" ? window.__t(a.label) : a.label; }
  function motif(token) { var m = hist && hist.motifs || []; for (var i = 0; i < m.length; i++) if (m[i].token === token) return m[i]; return null; }
  function tStart() { return hist && hist.cutoff ? Date.parse(hist.cutoff) : Date.now() - 182 * 864e5; }
  function tCmp() { return cmp === "start" ? tStart() : Math.max(tStart(), Date.now() - (+cmp) * 864e5); }
  function valueAt(a, t) { // Stand eines Motivs zum Zeitpunkt t
    var m = motif(a.token);
    if (!m || !m.series || !m.series.length) return a.performance;
    var v = m.start;
    for (var i = 0; i < m.series.length; i++) { if (Date.parse(m.series[i][0]) <= t) v = m.series[i][1]; else break; }
    return v === null || v === undefined ? a.performance : v;
  }
  function scale(vals) {
    // ein voller Hunderter Luft nach unten, damit die Form nicht in der Mitte klebt (z. B. 1.600 bis 1.900)
    var lo = (Math.floor(Math.min.apply(null, vals) / 100) - 1) * 100, hi = Math.ceil((Math.max.apply(null, vals) + 10) / 100) * 100;
    if (hi <= lo) hi = lo + 200;
    return [lo, hi];
  }
  function sgn(d) { return (d > 0 ? "+" : d < 0 ? "−" : "±") + num(Math.abs(d)); }
  function dcol(d) { return d > 0 ? GOOD : d < 0 ? BAD : MUT; }
  function cmpText() { return cmp === "start" ? "seit dem Start am " + new Date(tStart()).toLocaleDateString("de-DE") : "gegen den Stand vor " + cmp + " Tagen"; }

  // flaches Radar: cur = heutige bzw. gezeigte Werte, ghost = Vergleichsstand
  function radarSvg(W, ax, cur, ghost, band, opt) {
    var H = Math.round(W * 0.68), n = ax.length, R = Math.min(W * 0.30, H * 0.37), cx = W / 2, cy = H / 2 + 2;
    var op = opt || {}, sc = op.fixed || scale(cur.concat(ghost)), lo = sc[0], hi = sc[1];
    var ang = function (i) { return -Math.PI / 2 + i * 2 * Math.PI / n; };
    var rr = function (v) { return R * Math.max(0, (v - lo) / (hi - lo)); };
    var P = function (i, r) { return [cx + r * Math.cos(ang(i)), cy + r * Math.sin(ang(i))]; };
    var pts = function (arr) { return arr.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" "); };
    var path = function (arr) { return "M" + arr.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("L") + "Z"; };
    var pc = (op.shape || cur).map(function (v, i) { return P(i, rr(v)); }), pg = ghost.map(function (v, i) { return P(i, rr(v)); });
    var id = "r3c" + (++uid);
    var s = '<svg class="r3-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Leistung pro Motiv">';
    var stp = hi - lo <= 500 || op.ring100 ? 100 : 200, lst = hi - lo <= 500 ? 100 : 200;
    // Netz wie im Entwurf AN, Fassung 2 (Marty, 29.12.2026: "die raender bei radar offen lassen"): runde Ringe, von
    // aussen abwechselnd gepunktet und durchgezogen, und die Speichen laufen ueber den aeussersten Ring hinaus.
    var kreis = function (v, attr) { return '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + rr(v).toFixed(1) + '" fill="none" ' + attr + ">"; };
    var ringe = []; for (var g = lo + stp; g <= hi; g += stp) ringe.push(g);
    ringe.forEach(function (gv, gi) {
      s += kreis(gv, 'stroke="' + LINE + '" stroke-width="1"' + ((ringe.length - 1 - gi) % 2 === 0 ? ' stroke-dasharray="2 4"' : "") + "/");
    });
    for (var k = 0; k < n; k++) { var e = P(k, R + 11); s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + e[0].toFixed(1) + '" y2="' + e[1].toFixed(1) + '" stroke="' + LINE + '" stroke-width="1"/>'; }
    if (band) { // Flaeche zwischen den beiden Staenden: gruen = dazugewonnen, rot = verloren
      s += '<clipPath id="' + id + 'a"><path d="' + path(pc) + '"/></clipPath><clipPath id="' + id + 'b"><path d="' + path(pg) + '"/></clipPath>';
      s += '<path d="' + path(pc) + path(pg) + '" fill-rule="evenodd" fill="' + GOOD + '" fill-opacity="0.55" clip-path="url(#' + id + 'a)"/>';
      s += '<path d="' + path(pc) + path(pg) + '" fill-rule="evenodd" fill="' + BAD + '" fill-opacity="0.60" clip-path="url(#' + id + 'b)"/>';
    } else {
      s += '<polygon points="' + pts(pc) + '" fill="' + TQ + '" fill-opacity="0.14"/>';
    }
    if (op.mark) { // Ring, bei dem sich der Schnitt eingependelt hat
      s += kreis(op.mark, 'stroke="' + ACC + '" stroke-width="1.4" stroke-dasharray="2 4" opacity="0.85"/');
    }
    if (op.allRing && op.allRing > lo) { // hoechster Hunderter, ueber dem gerade alle Motive liegen
      s += kreis(op.allRing, 'stroke="' + GOOD + '" stroke-width="1.6" opacity="0.9"') + "<title>Alle Motive liegen über " + num(op.allRing) + "</title></circle>";
    }
    (op.trails || []).forEach(function (tr) { // Stand bei jedem vollen Hunderter
      s += '<polygon points="' + pts(tr.map(function (v, i3) { return P(i3, rr(v)); })) + '" fill="none" stroke="' + MUT + '" stroke-width="1" stroke-linejoin="round" opacity="0.55"/>';
    });
    s += '<polygon points="' + pts(pg) + '" fill="none" stroke="' + MUT + '" stroke-width="1.2" stroke-dasharray="4 3" stroke-linejoin="round"/>';
    s += '<polygon points="' + pts(pc) + '" fill="none" stroke="' + TQ + '" stroke-width="2" stroke-linejoin="round"/>';
    pc.forEach(function (p, i2) {
      s += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.2" fill="' + TQ + '" stroke="' + PANEL + '" stroke-width="1.2"><title>' + esc(lab(ax[i2])) + ": " + num(ghost[i2]) + " → " + num(cur[i2]) + " (" + sgn(cur[i2] - ghost[i2]) + ")</title></circle>";
    });
    for (var g2 = lo + lst; g2 <= hi; g2 += lst) {
      var am = -Math.PI / 2 - Math.PI / n, rl = rr(g2);          // auf dem Ring, mittig zwischen der letzten und der ersten Speiche
      s += '<text x="' + (cx + rl * Math.cos(am)).toFixed(1) + '" y="' + (cy + rl * Math.sin(am) + 4).toFixed(1) + '" text-anchor="middle" paint-order="stroke" stroke="' + PANEL + '" stroke-width="3">' + num(g2) + "</text>";
    }
    for (var m = 0; m < n; m++) {
      var c = Math.cos(ang(m)), sn = Math.sin(ang(m)), o = P(m, R + 15), d = cur[m] - ghost[m];
      var anchor = c > 0.25 ? "start" : c < -0.25 ? "end" : "middle";
      var y = o[1] + (anchor === "middle" ? (sn > 0 ? 14 : -18) : sn * 10 - 3);
      var x = Math.max(4, Math.min(W - 4, o[0] + (anchor === "start" ? 5 : anchor === "end" ? -5 : 0)));
      s += '<text class="lab" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '" paint-order="stroke" stroke="' + PANEL + '" stroke-width="3">' + esc(lab(ax[m])) + "</text>" +
        '<text x="' + x.toFixed(1) + '" y="' + (y + 14).toFixed(1) + '" text-anchor="' + anchor + '" paint-order="stroke" stroke="' + PANEL + '" stroke-width="3"><tspan class="val">' + num(cur[m]) + '</tspan><tspan dx="6" style="fill:' + dcol(d) + '">' + sgn(d) + "</tspan></text>";
    }
    return s + "</svg>";
  }

  function viewBand(W) {
    var ax = axes(), t = tCmp();
    var cur = ax.map(function (a) { return a.performance; }), gh = ax.map(function (a) { return valueAt(a, t); });
    return radarSvg(W, ax, cur, gh, false) +
      '<p class="r3-note r3-vgl"><span class="r3-dash"></span>' + esc(cmpText().replace("gegen den ", "")) + "</p>";
  }

  // Zeitraffer. Zeitraum oben auf "Gesamt": erst der Anstieg (70 % der Laufzeit), dann die Zeit
  // seit dem Einpendeln. Zeitraum 1T/3T/7T/14T: nur diese Tage, gleichmaessig.
  var tl = null, ZA = Math.round(ZN * 0.7);
  function period() { var b = document.querySelector("#v8-period button.on"); var d = b ? parseInt(b.getAttribute("data-d"), 10) : 0; return d > 0 ? d : 0; }
  function timeline() {
    var days = period();
    if (tl && tl.days === days) return tl;
    var ax = axes(), now = Date.now(), ts = days ? Math.max(tStart(), now - days * 864e5) : tStart(), N = 240, means = [], mins = [], vmin = Infinity, vmax = -Infinity;
    var tAt = function (i) { return ts + (now - ts) * i / N; };
    for (var i = 0; i <= N; i++) {
      var sum = 0, lowest = Infinity;
      for (var j = 0; j < ax.length; j++) { var v = i === N ? ax[j].performance : valueAt(ax[j], tAt(i)); sum += v; if (v < lowest) lowest = v; if (v > vmax) vmax = v; }
      if (lowest < vmin) vmin = lowest;
      means.push(sum / ax.length); mins.push(lowest);
    }
    var fin = means[N], si = N, miles = [];
    for (var k = N; k >= 0; k--) { if (Math.abs(means[k] - fin) <= 50) si = k; else break; }  // ab hier bleibt der Schnitt in ±50
    var level = Math.round(fin / 100) * 100;
    var first = function (arr, L) { for (var m = 0; m <= N; m++) if (arr[m] >= L) return m === 0 ? null : tAt(m); return 0; }; // null = schon am Anfang, 0 = noch nicht
    for (var L = Math.ceil((Math.min(means[0], mins[0]) + 1) / 100) * 100; L <= level; L += 100) miles.push({ level: L, mean: first(means, L), all: first(mins, L) });
    tl = { days: days, ts: ts, now: now, settle: tAt(si), rise: !days && si > 0 && si < N, level: level, miles: miles, mins: mins, N: N,
      fixed: scale([vmin, vmax]) };
    return tl;
  }
  function zeitT() {
    var T = timeline();
    if (!T.rise) return T.ts + (T.now - T.ts) * zi / ZN;
    return zi <= ZA ? T.ts + (T.settle - T.ts) * zi / ZA : T.settle + (T.now - T.settle) * (zi - ZA) / (ZN - ZA);
  }
  function ziFor(t) { // Reglerstellung zu einem Zeitpunkt
    var T = timeline(), z;
    if (!T.rise) z = ZN * (t - T.ts) / (T.now - T.ts);
    else z = t <= T.settle ? ZA * (t - T.ts) / (T.settle - T.ts) : ZA + (ZN - ZA) * (t - T.settle) / (T.now - T.settle);
    return Math.max(0, Math.min(ZN, Math.ceil(z)));
  }
  function zeitVals() { var ax = axes(), t = zeitT(); return ax.map(function (a) { return zi >= ZN ? a.performance : valueAt(a, t); }); }
  function allOver() { return Math.floor(Math.min.apply(null, heldVals()) / 100) * 100; } // "ring": der gruene Ring faellt nicht zurueck
  function viewZeit(W) {
    var ax = axes(), T = timeline(), t = zeitT();
    var gh = ax.map(function (a) { return valueAt(a, T.ts); });
    var trails = T.days ? [] : T.miles.filter(function (m) { return m.mean && m.mean <= t; }).map(function (m) { return ax.map(function (a) { return valueAt(a, m.mean); }); });
    return radarSvg(W, ax, zeitVals(), gh, false, { fixed: T.fixed, ring100: true, mark: T.rise ? T.level : 0, trails: trails, allRing: T.days ? 0 : allOver(), shape: heldVals() });
  }
  function zeitLabel() {
    var T = timeline(), c = zeitVals(), mean = c.reduce(function (a, b) { return a + b; }, 0) / c.length;
    var d = zi >= ZN ? "heute" : T.days && T.days <= 3 ? new Date(zeitT()).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : new Date(zeitT()).toLocaleDateString("de-DE");
    return d + " · Schnitt " + num(mean) + " · alle Motive über " + num(allOver()) + (T.rise ? (zeitT() < T.settle ? " · Anstieg" : " · eingependelt") : "");
  }
  function zeitNote() {
    var T = timeline(), d = function (t) { return new Date(t).toLocaleDateString("de-DE"); };
    if (T.days) {
      return '<p class="r3-note"><span class="r3-dash"></span>Stand vor ' + (T.days === 1 ? "einem Tag" : T.days + " Tagen") + " (" + d(T.ts) + ") · Zahl daneben = Veränderung seitdem · „Gesamt“ im Zeitraum oben zeigt den ganzen Weg seit dem Start</p>";
    }
    var cell = function (v) { return v === null ? "von Anfang an" : v === 0 ? "noch nicht" : '<button type="button" data-r3="jump" data-t="' + Math.round(v) + '">' + d(v) + "</button>"; };
    var rows = T.miles.map(function (m) {
      var gap = m.mean && m.all ? Math.round((m.all - m.mean) / 864e5) : null;
      return "<tr><th>" + num(m.level) + "</th><td>" + cell(m.mean) + "</td><td>" + cell(m.all) + "</td><td>" + (gap === null ? "" : gap <= 0 ? "gleichzeitig" : gap + (gap === 1 ? " Tag" : " Tage") + " später") + "</td></tr>";
    }).join("");
    return '<p class="r3-note"><span class="r3-dash"></span>Start am ' + d(T.ts) + " · dünne Linien = Stand bei jedem vollen Hunderter im Schnitt" +
      (T.rise ? ' · <span class="r3-dots"></span>eingependelt bei rund ' + num(T.level) + " seit " + d(T.settle) : "") +
      ' · <span class="r3-key" style="background:' + GOOD + ';height:3px;vertical-align:3px;margin-left:2px"></span>alle Motive darüber</p>' +
      (rows ? '<table class="r3-tab"><thead><tr><th>Hunderter</th><th>im Schnitt erreicht</th><th>mit allen Motiven</th><th>Abstand</th></tr></thead><tbody>' + rows + "</tbody></table>" : "");
  }

  // "Symbole" so gross wie "Radar": gleiche Flaeche, Netz mit gleichem Mittelpunkt und, soweit die
  // Beschriftung Platz hat, gleichem Radius. Gesetzt wird nur am Radar von app.js (Stil und viewBox an
  // der Zeichnung selbst); beim Wechsel auf eine andere Ansicht wird beides wieder entfernt.
  // 27.12.2026: Wird das Radar von app.js neu gezeichnet, baut status_analyse.js die Beschriftung erst im naechsten
  // Bild um (runde Ringe, Symbole). Kam altSize() davor, blieb das Netz in "Symbole" unangepasst. Deshalb: kurz
  // spaeter noch einmal versuchen, hoechstens 20-mal.
  // Ringwerte (1800, 2000 ...) im Radar von app.js: mit "symklein" 11 px gross und links vom Ankerpunkt, damit sie
  // nicht in die naeher gerueckten Namen laufen. k = 0 stellt den Ausgangszustand wieder her.
  function ringText(s, k) {
    [].forEach.call(s.querySelectorAll("text.radar-ring-label"), function (t) {
      if (k > 0) {
        if (!t.hasAttribute("data-r3x")) { t.setAttribute("data-r3x", t.getAttribute("x") || ""); t.setAttribute("data-r3fs", t.style.fontSize || ""); }
        t.style.fontSize = (11 / k).toFixed(2) + "px";
        t.setAttribute("text-anchor", "end");
        t.setAttribute("x", (parseFloat(t.getAttribute("data-r3x")) - 6).toFixed(1));
      } else if (t.hasAttribute("data-r3x")) {
        t.setAttribute("x", t.getAttribute("data-r3x")); t.style.fontSize = t.getAttribute("data-r3fs");
        t.removeAttribute("text-anchor"); t.removeAttribute("data-r3x"); t.removeAttribute("data-r3fs");
      }
    });
  }
  var altTry = 0;
  function altNochmal() {
    if (altTry++ > 20) return;
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (view === "alt") altSize(true); }); });
  }
  function altSize(on) {
    var box = document.getElementById("radar"), s = box && box.querySelector(":scope > svg");
    if (!s) return;
    var P = ["width", "height", "max-width", "max-height"];
    if (!on) {
      if (!s.hasAttribute("data-r3vb")) return;
      if (s.getAttribute("data-r3vb")) s.setAttribute("viewBox", s.getAttribute("data-r3vb")); else s.removeAttribute("viewBox");
      s.removeAttribute("data-r3vb");
      P.forEach(function (p) { s.style.removeProperty(p); });
      [].forEach.call(s.querySelectorAll("g.v8-rl[transform]"), function (g) { g.removeAttribute("transform"); });
      ringText(s, 0);
      return;
    }
    var W = width(), H = Math.round(W * 0.68);
    if (!s.hasAttribute("data-r3vb")) s.setAttribute("data-r3vb", s.getAttribute("viewBox") || "");
    s.style.setProperty("width", W + "px", "important");
    s.style.setProperty("height", H + "px", "important");
    s.style.setProperty("max-width", "none", "important");
    s.style.setProperty("max-height", "none", "important");
    var ro = 0, ox = 0, oy = 0, b = null;
    [].forEach.call(s.querySelectorAll("circle.v8-ring"), function (c) {
      var r = parseFloat(c.getAttribute("r"));
      if (r > ro) { ro = r; ox = parseFloat(c.getAttribute("cx")); oy = parseFloat(c.getAttribute("cy")); }
    });
    // Vorschau "symklein" (27.12.2026): Symbole und Namen kleiner (Namen hoechstens 12 px wie in "Radar", mindestens
    // 9,5 px) und naeher ans Netz, damit das Netz so gross wird wie in "Radar". Aus = Beschriftung waechst mit.
    var klein = false, kz = Math.min(W * 0.30, H * 0.37) / ro, cx = W / 2, cy = H / 2 + 2, m = 3, k = kz; // Mittelpunkt und Radius wie in radarSvg()
    try { klein = localStorage.getItem("ui.vorschau.symklein") === "1"; } catch (_) { /* */ }
    var gs = [].map.call(s.querySelectorAll("g.v8-rl"), function (g) {
      g.removeAttribute("transform");
      var gb = null; try { gb = g.getBBox(); } catch (_) { /* unsichtbar */ }
      return { g: g, mx: gb ? gb.x + gb.width / 2 : 0, my: gb ? gb.y + gb.height / 2 : 0, ok: !!gb && gb.width > 0 };
    });
    function passt() {                                             // groesster Massstab, bei dem alles ins Feld passt
      try { b = s.getBBox(); } catch (_) { b = null; }
      if (!b || !(b.width > 0) || !(b.height > 0)) return 0;
      return Math.min((cx - m) / Math.max(1, ox - b.x, b.x + b.width - ox), (cy - m) / Math.max(1, oy - b.y), (H - cy - m) / Math.max(1, b.y + b.height - oy));
    }
    if (!(ro > 0) || isNaN(ox) || isNaN(oy)) { altNochmal(); return; }   // Beschriftung noch nicht umgebaut: nur die Flaeche, gleich noch einmal
    var kf = passt();
    if (!(kf > 0)) return;                                         // unsichtbar: nur die Flaeche
    if (klein && kf < kz) {
      var f = Math.min(1, 12 / (14.5 * kz)), fmin = Math.min(f, 9.5 / (14.5 * kz));   // 14,5 = Schriftgroesse der Namen in der Zeichnung
      for (var lauf = 0; lauf < 12; lauf++) {
        gs.forEach(function (o) {
          var d = Math.hypot(o.mx - ox, o.my - oy);
          if (!o.ok || !(d > ro)) return;
          var nd = ro + (d - ro) * f, nx = ox + (o.mx - ox) / d * nd, ny = oy + (o.my - oy) / d * nd;   // der Abstand zum Netz schrumpft mit
          o.g.setAttribute("transform", "translate(" + nx.toFixed(2) + " " + ny.toFixed(2) + ") scale(" + f.toFixed(4) + ") translate(" + (-o.mx).toFixed(2) + " " + (-o.my).toFixed(2) + ")");
        });
        kf = passt();
        if (kf >= kz || f <= fmin) break;
        f = Math.max(fmin, f * 0.95);
      }
    }
    k = Math.min(kz, kf);
    altTry = 0;
    ringText(s, klein ? k : 0);
    s.setAttribute("viewBox", [ox - cx / k, oy - cy / k, W / k, H / k].map(function (v) { return v.toFixed(2); }).join(" "));
  }

  function width() { var box = document.getElementById("radar"); return Math.max(420, Math.round(box && box.clientWidth || 560)); }
  function drawView() {
    var box = document.getElementById("radar"), v = box && box.querySelector(".r3-view");
    if (!v || !rad) return;
    if (view === "alt") { v.innerHTML = ""; altSize(true); return; } // "Symbole": das Radar von app.js bleibt stehen
    if (axes().length < 3) { v.innerHTML = '<p class="r3-note">Löse Puzzles verschiedener Motive, dann erscheint hier deine Elo pro Motiv.</p>'; return; }
    var W = width();
    v.innerHTML = view === "zeit" ? viewZeit(W) : viewBand(W);
    var zl = box.querySelector("[data-r3=zlabel]"); if (zl) zl.textContent = zeitLabel();
  }
  function draw() {
    var box = document.getElementById("radar");
    if (!box || !rad) return;
    var host = box.querySelector(".r3-box");
    if (!host) { host = document.createElement("div"); host.className = "r3-box"; box.appendChild(host); }
    box.classList.toggle("r3-on", view !== "alt");
    box.classList.toggle("r3-alt", view === "alt");
    altSize(view === "alt");
    var seg = function (list, cur, attr) {
      return '<span class="r3-seg">' + list.map(function (x) { return '<button type="button" data-r3="' + attr + '" data-v="' + x[0] + '"' + (x[0] === cur ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + ">" + x[1] + "</button>"; }).join("") + "</span>";
    };
    var bar = '<div class="r3-bar">' + seg(VIEWS, view, "view");
    if (view === "zeit") {
      bar += '<button type="button" data-r3="play">' + (playing ? "Stopp" : "Abspielen") + "</button>" +
        '<input type="range" min="0" max="' + ZN + '" step="1" value="' + zi + '" data-r3="zeit" aria-label="Zeitpunkt" title="Zeitpunkt">' +
        '<span data-r3="zlabel" style="flex:1 1 100%"></span>';
    } else {
      if (view !== "alt") bar += '<span class="r3-sp"></span><span>Vergleich</span>' + seg(CMPS, cmp, "cmp");
    }
    host.innerHTML = bar + '</div><div class="r3-view"></div>' + (view === "zeit" ? zeitNote() : "");
    drawView();
    if (grossOffen()) grossDraw();
  }

  // ---- Grossansicht (28.12.2026, Marty): das vergroesserte Fenster kann "Radar" und "Symbole" zeigen.
  // Beim Druck auf den Vergroessern-Knopf uebernimmt es die Ansicht der kleinen Karte (Zeitraffer -> Radar).
  // Das Umschalten im grossen Fenster aendert die kleine Karte nicht. "Symbole" ist die Zeichnung von app.js
  // in #radar-large (mit dem Zeitraum-Schalter daneben), "Radar" die flache Zeichnung von hier mit "Vergleich".
  var gross = "band";
  function grossOffen() { var ov = document.getElementById("radar-overlay"); return !!ov && !ov.hidden; }
  function grossDraw() {
    var ov = document.getElementById("radar-overlay"), big = document.getElementById("radar-large");
    var head = ov && ov.querySelector(".stats-head");
    if (!big || !head) return;
    var sh = document.getElementById("shadow-switch-lg");
    var bar = head.querySelector(".r3-gbar");
    if (!bar) {
      bar = document.createElement("div"); bar.className = "r3-bar r3-gbar"; bar.style.margin = "0";
      head.insertBefore(bar, sh || null);
    }
    var seg = function (list, cur, attr) {
      return '<span class="r3-seg">' + list.map(function (x) { return '<button type="button" data-r3g="' + attr + '" data-v="' + x[0] + '"' + (x[0] === cur ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + ">" + x[1] + "</button>"; }).join("") + "</span>";
    };
    bar.innerHTML = seg(VIEWS.slice(0, 2), gross, "view") + (gross === "band" ? "<span>Vergleich</span>" + seg(CMPS, cmp, "cmp") : "");
    if (sh) sh.style.display = gross === "band" ? "none" : "";
    var host = ov.querySelector(".r3-gview");
    if (!host) { host = document.createElement("div"); host.className = "r3-gview"; big.parentNode.insertBefore(host, big.nextSibling); }
    big.style.display = gross === "band" ? "none" : "";
    host.style.display = gross === "band" ? "" : "none";
    if (gross !== "band") { host.innerHTML = ""; return; }
    if (!rad) { host.innerHTML = '<p class="r3-note">Wird geladen …</p>'; loadRadar(); return; }   // danach ruft draw() wieder hierher
    if (axes().length < 3) { host.innerHTML = '<p class="r3-note">Löse Puzzles verschiedener Motive, dann erscheint hier deine Elo pro Motiv.</p>'; return; }
    var cw = Math.max(520, Math.round(host.clientWidth || big.parentNode.clientWidth || 900));
    host.innerHTML = viewBand(Math.round(cw / 1.3));              // Schrift und Linien 1,3-fach wie das Fenster
    var s = host.querySelector("svg");
    if (s) { s.style.display = "block"; s.style.width = "100%"; s.style.height = "auto"; s.style.maxHeight = "calc(92vh - 150px)"; }
  }
  document.addEventListener("click", function (e) {
    if (!e.target.closest) return;
    if (e.target.closest("#radar-expand")) {                      // app.js oeffnet das Fenster; hier nur die Ansicht uebernehmen
      gross = view === "alt" ? "alt" : "band";
      setTimeout(grossDraw, 0);
      return;
    }
    var b = e.target.closest(".r3-gbar button[data-r3g]");
    if (!b) return;
    var k = b.getAttribute("data-r3g"), v = b.getAttribute("data-v");
    if (k === "view") { gross = v; grossDraw(); }
    else if (k === "cmp") { cmp = v; lsSet("ui.r3.cmp", v); if (rad) draw(); else grossDraw(); }
  });
  var grossT; window.addEventListener("resize", function () { clearTimeout(grossT); grossT = setTimeout(function () { if (grossOffen()) grossDraw(); }, 150); });

  // Vorschau-Schalter "ring" (22.12.): im Zeitraffer faellt die Form nicht mehr unter einen schon erreichten
  // Ring zurueck (nur die Form, die Zahlen am Rand bleiben echt), und "Abspielen" haelt kurz an, wenn der
  // Schnitt einen neuen Hunderter erreicht, mit leisem Ton (nur wenn der Ton eingeschaltet ist).
  var ringAc = null;
  var heldC = null;
  function heldVals() { // hoechster je Motiv schon gezeigter Stand, Bild fuer Bild wie im Zeitraffer
    var ax = axes(), T = timeline(), cur = zeitVals();
    if (!heldC || heldC.T !== T || heldC.n !== ax.length) {
      var keep = zi, run = ax.map(function () { return -Infinity; }), rows = [];
      for (var z = 0; z <= ZN; z++) { zi = z; var v = zeitVals(); run = run.map(function (m, j) { return Math.max(m, v[j]); }); rows.push(run.slice()); }
      zi = keep; heldC = { T: T, n: ax.length, rows: rows };
    }
    var top = heldC.rows[Math.max(0, Math.min(ZN, zi))];
    return cur.map(function (v, j) { return Math.max(v, Math.floor(top[j] / 100) * 100); });
  }
  function ringStops() {
    var out = [];
    timeline().miles.forEach(function (m) { if (m.mean) { var z = ziFor(m.mean); if (z > 0 && z < ZN && out.indexOf(z) < 0) out.push(z); } });
    return out.sort(function (a, b) { return a - b; });
  }
  function ringTone() {
    try {
      if (ls("soundOn", "1") === "0") return;
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      ringAc = ringAc || new C();
      var o = ringAc.createOscillator(), g = ringAc.createGain(), n = ringAc.currentTime;
      var vol = Math.max(0, Math.min(1, parseFloat(ls("soundVol", "0.5")) || 0)) * 0.12;
      o.type = "sine"; o.frequency.setValueAtTime(880, n); o.frequency.exponentialRampToValueAtTime(1320, n + 0.09);
      g.gain.setValueAtTime(0.0001, n); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), n + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, n + 0.22);
      o.connect(g); g.connect(ringAc.destination); o.start(n); o.stop(n + 0.24);
    } catch (_) { /* ohne Ton */ }
  }
  function play() {
    if (playing) { playing = 0; draw(); return; }
    var ok = ls("ui.anim", "on") !== "off" && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!ok) { zi = ZN; draw(); return; }
    var my = playing = Date.now(), t0 = performance.now(), D = 6000, el = 0, last = t0, pauseTo = 0, stops = ringStops(), si = 0;
    zi = 0; draw();
    (function step(t) {
      if (playing !== my) return;
      if (t < pauseTo) { last = t; requestAnimationFrame(step); return; }
      el += t - last; last = t;
      var p = Math.min(1, el / D), z = Math.round(p * ZN);
      if (si < stops.length && z >= stops[si]) { z = stops[si]; p = z / ZN; el = p * D; si++; pauseTo = t + 700; ringTone(); } // neuer Ring erreicht: kurz halten
      if (z !== zi) {
        zi = z; drawView();
        var sl = document.querySelector('#radar [data-r3="zeit"]'); if (sl) sl.value = String(zi);
      }
      if (p < 1) requestAnimationFrame(step); else { playing = 0; draw(); }
    })(t0);
  }

  var loading = false, stale = true;
  function loadRadar() {
    if (loading) return;
    loading = true; stale = false;
    Promise.all([getJson("/api/radar?days=30"), getJson("/api/motif/history?days=182&points=200").catch(function () { return null; })])
      .then(function (r) { rad = r[0]; hist = r[1]; tl = null; draw(); })
      .catch(function () {})
      .then(function () { loading = false; });
  }

  function radarInit() {
    var box = document.getElementById("radar");
    if (!box) return;
    // app.js zeichnet das alte Radar per innerHTML neu -> eigene Ansicht wieder einhaengen
    new MutationObserver(function () {
      if (box.querySelector(".r3-box")) return;
      if (rad) draw();
      if (box.clientWidth > 0) loadRadar(); else stale = true;   // unsichtbar: erst beim Oeffnen der Analyse laden
    }).observe(box, { childList: true });
    box.addEventListener("input", function (e) {
      if (e.target.getAttribute("data-r3") === "zeit") { playing = 0; zi = parseInt(e.target.value, 10); drawView(); }
    });
    box.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-r3]");
      if (!b) return;
      var k = b.getAttribute("data-r3"), v = b.getAttribute("data-v");
      if (k === "view") { view = v; playing = 0; lsSet("ui.r3.view", v); draw(); }
      else if (k === "cmp") { cmp = v; lsSet("ui.r3.cmp", v); draw(); }
      else if (k === "play") play();
      else if (k === "jump") { playing = 0; zi = ziFor(+b.getAttribute("data-t")); draw(); }
    });
    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(drawView, 150); });
    document.addEventListener("click", function (e) { // Zeitraum oben gewechselt: Zeitraffer folgt
      if (e.target.closest && e.target.closest("#v8-period button")) setTimeout(function () { if (view === "zeit") { playing = 0; zi = ZN; draw(); } }, 80);
    });
    document.addEventListener("click", function (e) { // Analyse wird sichtbar: mit echter Breite neu zeichnen
      var b = e.target.closest && e.target.closest('.tab-btn[data-tab="analyse"]');
      if (b) setTimeout(function () { if (rad && !stale) drawView(); else loadRadar(); }, 60);
    });
    if (box.clientWidth > 0) loadRadar();   // sonst erst beim Oeffnen der Analyse (spart 211 kB beim Start)
    if (window.__eventLab && window.__eventLab.add) {
      window.__eventLab.add("Status", "Radar: Zeitraffer (Vorschau)", function () {
        var tb = document.querySelector('.tab-btn[data-tab="analyse"]');
        if (tb) tb.click();
        var n = 0;
        (function go() { if (rad) { view = "zeit"; playing = 0; draw(); play(); } else if (n++ < 30) setTimeout(go, 150); })();
      });
    }
  }

  /* ---------- Skala im Widget "Heute" ---------- */
  function skala(host) {
    var svg = host.querySelector("svg");
    if (!svg || svg.getAttribute("data-r3")) return;
    var cs = [].slice.call(svg.querySelectorAll("circle"));
    var rat = cs.map(function (c) { var t = c.querySelector("title"); var m = t && /^(\d+)/.exec(t.textContent); return m ? +m[1] : null; });
    if (!cs.length || rat.some(function (v) { return v === null; })) return;
    svg.setAttribute("data-r3", "1");
    var lo = Math.min.apply(null, rat), hi = Math.max(Math.max.apply(null, rat), lo + 200), H = 46;
    var avg = rat.reduce(function (a, b) { return a + b; }, 0) / rat.length;
    host.classList.add("r3-sk");
    var ax = document.createElement("div");
    ax.className = "r3-ax";
    ax.title = "Höhe eines Punktes = Rating des Puzzles";
    ax.innerHTML = "<span>" + num(hi) + "</span><span>" + num(lo) + "</span>";
    host.insertBefore(ax, svg);
    var W = Math.max(60, Math.round(svg.getBoundingClientRect().width) || 120), n = cs.length;
    var step = Math.min(12, (W - 10) / Math.max(1, n - 1));
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    cs.forEach(function (c, i) { c.setAttribute("cx", (5 + i * step).toFixed(1)); });
    var y = function (v) { return (H - 5 - (v - lo) / (hi - lo) * (H - 10)).toFixed(1); };
    var NS = "http://www.w3.org/2000/svg";
    var line = function (yy, dash, title) {
      var l = document.createElementNS(NS, "line");
      l.setAttribute("x1", "0"); l.setAttribute("x2", String(W)); l.setAttribute("y1", yy); l.setAttribute("y2", yy);
      l.setAttribute("stroke", dash ? "var(--muted,#8a97a6)" : "var(--line,#2c343f)"); l.setAttribute("stroke-width", "1");
      if (dash) { l.setAttribute("stroke-dasharray", "3 3"); l.setAttribute("opacity", "0.7"); }
      if (title) { var t = document.createElementNS(NS, "title"); t.textContent = title; l.appendChild(t); }
      svg.insertBefore(l, svg.firstChild);
    };
    line(y(avg), true, "Ø Rating " + num(avg));
    line(y(hi), false); line(y(lo), false);
    var grid = host.parentElement;
    if (grid && !grid.querySelector(".r3-cap")) {
      var cap = document.createElement("div");
      cap.className = "r3-cap";
      cap.textContent = "oben = schwerer · links → rechts = Reihenfolge";
      grid.appendChild(cap);
    }
  }
  function skalaInit() {
    var run = function () { [].slice.call(document.querySelectorAll(".dw-d")).forEach(skala); };
    // nur das Widget-Raster beobachten, nicht die ganze Seite
    new MutationObserver(run).observe(document.getElementById("v8-wgrid") || document.body, { childList: true, subtree: true });
    run();
  }

  var start = function () { radarInit(); skalaInit(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
