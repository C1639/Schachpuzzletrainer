// lib/charts.js - aus app.js ausgelagert (C1 Phase 1): zustandsfreie Funktionen.
// Kein globaler Zustand, keine Seiteneffekte beim Import - mit node testbar.

import { escHtml } from "./format.js";

export function dossierChart(rep) {
  const list = (rep.dossier || []).filter((m) => m.elo != null || m.breakpoint);
  if (!list.length) return '<p class="gen-hint">Noch keine eingestuften Motive.</p>';
  const mean = rep.meanElo || 1500;
  const vals = [];
  list.forEach((m) => { if (m.elo != null) vals.push(m.elo); if (m.breakpoint) vals.push(m.breakpoint); });
  vals.push(mean);
  const lo = Math.floor((Math.min(...vals) - 40) / 100) * 100;
  const hi = Math.ceil((Math.max(...vals) + 40) / 100) * 100;
  const pos = (v) => ((v - lo) / (hi - lo)) * 100;
  const step = hi - lo > 900 ? 200 : 100;
  let ticks = "";
  for (let v = lo; v <= hi; v += step) ticks += '<span class="dz-tick" style="left:' + pos(v) + '%">' + v + "</span>";

  const groups = [["schwach", "Schwach"], ["neutral", "Neutral"], ["stark", "Stark"]];
  const count = (v) => list.filter((m) => m.verdict === v).length;
  const stufen = {};
  list.forEach((m) => { stufen[m.stufe] = (stufen[m.stufe] || 0) + 1; });
  const summary = '<div class="dz-summary">' +
    groups.map(([k, l]) => '<span class="dz-pill vd-' + k + '"><i></i>' + count(k) + " " + l + "</span>").join("") +
    '<span class="dz-sep"></span>' +
    Object.keys(stufen).map((k) => '<span class="dz-pill plain"><span class="dot st-' + k + '"></span>' +
      stufen[k] + " " + escHtml(k) + "</span>").join("") + "</div>";

  const row = (m) => {
    const tip = m.label + " \u00b7 Elo " + (m.elo == null ? "?" : m.elo) +
      (m.breakpoint ? " \u00b7 Bruch ab " + m.breakpoint : "") + " \u00b7 Stufe " + m.stufe + " \u00b7 " + m.verdict;
    const dot = m.elo != null ? '<i class="dz-dot" style="left:' + pos(m.elo) + '%"></i>' : "";
    const bp = m.breakpoint ? '<i class="dz-bp" style="left:' + pos(m.breakpoint) + '%"></i>' : "";
    const span = (m.elo != null && m.breakpoint)
      ? '<i class="dz-span" style="left:' + Math.min(pos(m.elo), pos(m.breakpoint)) + "%;width:" +
        Math.abs(pos(m.elo) - pos(m.breakpoint)) + '%"></i>' : "";
    return '<div class="dz-row vd-' + m.verdict + '" title="' + escHtml(tip) + '">' +
      '<span class="dz-name"><span class="dot st-' + m.stufe + '"></span>' + escHtml(m.label) + "</span>" +
      '<span class="dz-track">' + span + bp + dot + "</span>" +
      '<span class="dz-val mono">' + (m.elo == null ? "\u2013" : m.elo) + "</span></div>";
  };
  let body = "";
  groups.forEach(([k, l]) => {
    const g = list.filter((m) => m.verdict === k).sort((a, b) => (a.elo || 0) - (b.elo || 0));
    if (!g.length) return;
    body += '<div class="dz-group"><span class="dz-glabel vd-' + k + '">' + l + "</span>" + g.map(row).join("") + "</div>";
  });
  const other = list.filter((m) => !groups.some(([k]) => k === m.verdict));
  if (other.length) body += '<div class="dz-group">' + other.map(row).join("") + "</div>";

  return summary +
    '<div class="dz-chart" style="--dz-mean:' + pos(mean) + '%">' +
      '<div class="dz-axis"><span class="dz-name"></span><span class="dz-track">' + ticks +
        '<span class="dz-meanlabel" style="left:' + pos(mean) + '%">\u00d8 ' + mean + "</span></span><span class=\"dz-val\"></span></div>" +
      body +
    "</div>" +
    '<div class="dz-legend"><span><i class="dz-dot static"></i>Motiv-Elo</span>' +
    '<span><i class="dz-bp static"></i>Bruchstelle (ab diesem Puzzle-Rating wird es wackelig)</span>' +
    '<span><i class="dz-meanline"></i>Mittel-Elo</span></div>';
}

export function barColor(p) { return p < 50 ? "var(--bad)" : p < 75 ? "var(--brass)" : "var(--good)"; }

export function mix(a, b, t) {
  t = Math.max(0, Math.min(1, t));
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
}

export function heatColor(rate) {
  const g = [99, 181, 126], am = [224, 164, 88], r = [209, 104, 95];
  const c = rate < 0.5 ? mix(g, am, rate / 0.5) : mix(am, r, (rate - 0.5) / 0.5);
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function sparkline(series, w, h, thresholds, lineColor) {
  if (series.length < 2) return '<p class="stat-empty">Noch zu wenig Daten.</p>';
  const vals = series.map((p) => p.rating);
  const lo = Math.min(...vals) - 20, hi = Math.max(...vals) + 20;
  const x = (i) => (i / (series.length - 1)) * (w - 44) + 38;
  const y = (v) => h - 18 - ((v - lo) / (hi - lo)) * (h - 32);
  const pts = series.map((p, i) => x(i) + "," + y(p.rating)).join(" ");
  const area = "38," + (h - 18) + " " + pts + " " + (w - 6) + "," + (h - 18);
  let lines = "";
  if (thresholds) {
    // Rangmarker erst ab einer belastbaren Einstufung. Zu Beginn mittelt die
    // Historie ueber sehr wenige Motive, springt dadurch hoch und wuerde sonst
    // gleich mehrere Rangschwellen scheinbar auf einmal reissen.
    const maxMotifs = Math.max(0, ...series.map((p) => p.motifs || 0));
    const minMotifs = maxMotifs ? Math.max(5, Math.ceil(maxMotifs * 0.5)) : 0;
    const ready = (p) => !minMotifs || (p.motifs || 0) >= minMotifs;
    thresholds.forEach((t) => {
      const idx = series.findIndex((p) => p.rating >= t.value && ready(p));
      if (idx >= 0) {
        const tx = x(idx);
        const tc = t.color || "var(--muted)";
        lines += '<line class="spark-thr" x1="' + tx + '" y1="0" x2="' + tx + '" y2="' + (h - 18) + '" style="stroke:' + tc + '"/>';
        if (t.label) {
          const ty = y(t.value);
          lines += '<text class="spark-thr-label" fill="' + tc + '" x="' + (tx + 6) + '" y="' + Math.max(12, ty) + '" text-anchor="start">' + t.label + "</text>";
        }
      }
    });
  }
  const lineStyle = lineColor ? ' style="stroke:' + lineColor + '"' : "";
  const areaStyle = lineColor ? ' style="fill:' + lineColor + "26" + '"' : "";
  return '<svg viewBox="0 0 ' + w + " " + h + '">' +
    '<polygon class="spark-area" points="' + area + '"' + areaStyle + "/>" +
    '<polyline class="spark-line" points="' + pts + '"' + lineStyle + "/>" + lines +
    '<line class="spark-axis" x1="38" y1="' + (h - 18) + '" x2="' + (w - 6) + '" y2="' + (h - 18) + '"/>' +
    '<text class="spark-label" x="2" y="14">' + Math.round(hi) + "</text>" +
    '<text class="spark-label" x="2" y="' + (h - 14) + '">' + Math.round(lo) + "</text>" +
    '<text class="spark-label" x="' + (w - 6) + '" y="' + (h - 4) + '" text-anchor="end">jetzt: ' +
    vals[vals.length - 1] + "</text></svg>";
}

// Farbskala fuer den Abweichungs-Modus: blau = besser als die eigene
// Grundlinie, rot = schlechter. +-20 Punkte decken die Skala aus.
export function deltaColor(d) {
  const t = Math.max(-1, Math.min(1, d / 0.20));
  const neutral = [150, 158, 168], good = [92, 148, 200], bad = [209, 104, 95];
  const c = t < 0 ? mix(neutral, good, -t) : mix(neutral, bad, t);
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function drawMasteryMatrix(data, into) {
  const box = document.getElementById(into || "mastery-body");
  if (!box) return;
  const motifs = data.motifs || [];
  if (!motifs.length) {
    box.innerHTML = '<p class="stat-empty">Noch zu wenig Aufgaben mit Zeitmessung. ' +
      'Loese ein paar Puzzles (ab ?v=37), dann erscheint hier die Automatisierungs-Karte.</p>';
    return;
  }
  const W = 700, H = 470, mL = 150, mR = 150, mT = 34, mB = 34;
  const x0 = mL, x1 = W - mR, y0 = mT, y1 = H - mB, midX = (x0 + x1) / 2;
  const accThr = data.accThreshold || 0.8;
  const yThr = y1 - accThr * (y1 - y0);
  const sx = (rel) => {
    const l = Math.max(-1.5, Math.min(1.5, Math.log2(rel || 1)));
    return midX + (l / 1.5) * ((x1 - x0) / 2);
  };
  const sy = (acc) => y1 - Math.max(0, Math.min(1, acc)) * (y1 - y0);
  const rect = (xa, xb, ya, yb, col) =>
    `<rect x="${xa}" y="${ya}" width="${xb - xa}" height="${yb - ya}" fill="${col}"/>`;
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="mastery-svg">`;
  svg += rect(x0, midX, y0, yThr, "rgba(99,181,126,.10)");
  svg += rect(midX, x1, y0, yThr, "rgba(90,140,210,.10)");
  svg += rect(x0, midX, yThr, y1, "rgba(217,139,74,.10)");
  svg += rect(midX, x1, yThr, y1, "rgba(200,80,80,.12)");
  svg += `<line x1="${midX}" y1="${y0}" x2="${midX}" y2="${y1}" class="mx-axis"/>`;
  svg += `<line x1="${x0}" y1="${yThr}" x2="${x1}" y2="${yThr}" class="mx-axis"/>`;
  svg += `<text class="mx-quad" x="${(x0 + midX) / 2}" y="${y0 + 13}" text-anchor="middle">Sitzt</text>`;
  svg += `<text class="mx-quad" x="${(midX + x1) / 2}" y="${y0 + 13}" text-anchor="middle">Solide, aber langsam</text>`;
  svg += `<text class="mx-quad" x="${(x0 + midX) / 2}" y="${y1 - 5}" text-anchor="middle">Uebereilt</text>`;
  svg += `<text class="mx-quad" x="${(midX + x1) / 2}" y="${y1 - 5}" text-anchor="middle">Baustelle</text>`;
  svg += `<text class="mx-ax" x="${x0}" y="${H - 8}">schneller</text>`;
  svg += `<text class="mx-ax" x="${x1}" y="${H - 8}" text-anchor="end">langsamer</text>`;
  svg += `<text class="mx-ax" x="${(x0 + x1) / 2}" y="${H - 8}" text-anchor="middle">Tempo &rarr;</text>`;
  svg += `<text class="mx-ax" x="4" y="${y0 - 3}">Trefferquote</text>`;
  svg += `<text class="mx-ax" x="4" y="${y1 + 12}">niedrig</text>`;
  const colOf = { automated: "#63b57e", understood: "#5a8cd2", impulsive: "#d98b4a", gap: "#c85050" };
  // Beschriftung am Rand des Quadrats + Fuehrungslinie zum Punkt (keine Ueberlappung)
  const pts = motifs.map((m) => ({
    m, x: sx(m.speed), y: sy(m.accuracy), c: colOf[m.quadrant] || "#999"
  }));
  const GAP = 14;
  // Beschriftung bereichsweise trennen: je Seite ein Block oberhalb und einer
  // unterhalb der Quotenschwelle -> die vier Felder bleiben optisch getrennt.
  const place = (list, side, top, bottom) => {
    if (!list.length) return;
    list.sort((a, b) => a.y - b.y);
    let last = top - GAP;
    list.forEach((p) => { p.ly = Math.max(p.y, last + GAP); last = p.ly; });
    let over = list[list.length - 1].ly - bottom;
    if (over > 0) for (let i = list.length - 1; i >= 0; i--) {
      list[i].ly -= over;
      if (i > 0 && list[i - 1].ly > list[i].ly - GAP) over = list[i - 1].ly - (list[i].ly - GAP);
      else break;
    }
    list.forEach((p) => { p.lx = side === "l" ? 6 : W - 6; p.side = side; });
  };
  const BAND = 40;                       // Luecke zwischen oberem und unterem Block
  ["l", "r"].forEach((side) => {
    const half = pts.filter((p) => (side === "l" ? p.x <= midX : p.x > midX));
    place(half.filter((p) => p.y <= yThr), side, y0 + 6, yThr - BAND);
    place(half.filter((p) => p.y > yThr), side, yThr + BAND, H - 8);
  });
  pts.forEach((p) => {
    const elbow = p.side === "l" ? p.lx + 44 : p.lx - 44;
    svg += `<polyline class="mx-lead" points="${p.lx + (p.side === "l" ? 2 : -2)},${p.ly} ${elbow},${p.ly} ${p.x},${p.y}" ` +
           `fill="none" stroke="${p.c}"/>`;
    svg += `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${p.c}"/>`;
    svg += `<text class="mx-dot" x="${p.lx}" y="${p.ly + 3}" fill="${p.c}" ` +
           `text-anchor="${p.side === "l" ? "start" : "end"}">${p.m.label}</text>`;
  });
  svg += `</svg>`;
  const c = data.counts || {};
  const quadrants = [
    { key: "automated", label: "Sitzt", color: "#63b57e" },
    { key: "understood", label: "Solide, aber langsam", color: "#5a8cd2" },
    { key: "impulsive", label: "Uebereilt", color: "#d98b4a" },
    { key: "gap", label: "Baustelle", color: "#c85050" }
  ];
  box.innerHTML = svg +
    '<div class="mx-legend">' +
    quadrants.map((q) =>
      '<span style="color:' + q.color + '">' + q.label + ' ' + (c[q.key] || 0) + '</span>'
    ).join("") +
    '</div>';
}
