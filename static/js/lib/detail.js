// lib/detail.js - aus app.js ausgelagert (C1 Phase 1): zustandsfreie Funktionen.
// Kein globaler Zustand, keine Seiteneffekte beim Import - mit node testbar.

export const DETAIL_DIMS = [
  { key: "len", label: "Laenge", order: ["1 Zug", "kurz", "lang", "sehr lang"] },
  { key: "speed", label: "Zugzeit", order: ["sehr schnell", "normal", "langsam"] },
  { key: "band", label: "Schwierigkeit", order: null },
  { key: "phase", label: "Phase", order: ["Eroeffnung", "Mittelspiel", "Endspiel"] },
  { key: "plyClass", label: "Fehlerort", order: ["frueh", "mittel", "tief"] },
];

// Zusatzachsen NUR fuer die Kreuztabelle (Zone B). Die Verteilungs-Saetze und
// Zone A bleiben bewusst bei den fuenf Kernfaktoren oben.
export const CROSS_EXTRA_DIMS = [
  { key: "motif", label: "Motiv", order: null },
  { key: "sideLabel", label: "Seite", order: ["Weiss", "Schwarz"] },
  { key: "weekday", label: "Wochentag", order: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] },
];

export const CROSS_DIMS = DETAIL_DIMS.concat(CROSS_EXTRA_DIMS);

export const CROSS_MAX = 8;
export const CELL_MIN = 5;
export const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

// Records um abgeleitete Achsenfelder ergaenzen (Backend bleibt unveraendert).
export function enrichDetailRecords(records) {
  (records || []).forEach((r) => {
    r.sideLabel = r.side === "w" ? "Weiss" : r.side === "b" ? "Schwarz" : null;
    let d = null;
    if (r.ts) { const t = new Date(r.ts); if (!isNaN(t)) d = WEEKDAYS[t.getDay()]; }
    r.weekday = d;
  });
  return records;
}

export function detailGroup(records, key) {
  const m = new Map();
  records.forEach((r) => {
    const v = r[key]; if (v == null) return;
    const e = m.get(v) || [0, 0]; e[0]++; if (!r.correct) e[1]++; m.set(v, e);
  });
  const dim = CROSS_DIMS.find((d) => d.key === key);
  const rows = [...m.entries()].map(([v, [n, f]]) => ({ v, n, fails: f, rate: f / n }));
  if (dim && dim.order) rows.sort((a, b) => dim.order.indexOf(a.v) - dim.order.indexOf(b.v));
  else rows.sort((a, b) => {
    // v154: Zahlenbereiche wie "800-999" numerisch sortieren (sonst landet 800 hinter 1800)
    const na = parseInt(a.v, 10), nb = parseInt(b.v, 10);
    return !isNaN(na) && !isNaN(nb) ? na - nb : (a.v < b.v ? -1 : 1);
  });
  return rows;
}

// ---- Verteilungen als Saetze (statt Balken) ----
export const DIST_MIN = 15;
export const DIM_INTRO = { len: "Aufgabenl\u00e4nge", speed: "Zugzeit", band: "Schwierigkeit",
                    phase: "Partiephase", plyClass: "Fehlerort" };

export function pctFail(r) { return Math.round(r.rate * 100) + " % Fehler"; }

export function zoneOf(rate) { return rate < 0.25 ? "gr\u00fcn" : rate < 0.5 ? "gelb" : "rot"; }

export function proseForDim(d, records) {
  const rows = detailGroup(records, d.key).filter((r) => r.n > 0);
  if (!rows.length) return "";
  const label = DIM_INTRO[d.key] || d.label;
  const total = rows.reduce((a, r) => a + r.n, 0);
  const overall = rows.reduce((a, r) => a + r.fails, 0) / total;
  const solid = rows.filter((r) => r.n >= DIST_MIN);
  if (!solid.length) {
    const max = Math.max(...rows.map((r) => r.n));
    return `<p class="dist-line dist-thin"><b>${label}:</b> noch zu wenige F\u00e4lle ` +
      `(max. ${max} statt ${DIST_MIN}) f\u00fcr eine belastbare Aussage.</p>`;
  }
  if (solid.length === 1) {
    const r = solid[0];
    return `<p class="dist-line"><b>${label}:</b> genug Daten bisher nur f\u00fcr ` +
      `\u201e${r.v}\u201c (${pctFail(r)}).</p>`;
  }
  const best = solid.reduce((a, b) => (b.rate < a.rate ? b : a));
  const worst = solid.reduce((a, b) => (b.rate > a.rate ? b : a));
  if (worst.rate - best.rate < 0.08) {
    return `<p class="dist-line"><b>${label}:</b> \u00fcber alle Auspr\u00e4gungen \u00e4hnlich ` +
      `(~${Math.round(overall * 100)} % Fehler), kein klarer Schwachpunkt.</p>`;
  }
  let s = `<b>${label}:</b> am sichersten bei \u201e${best.v}\u201c (${pctFail(best)}), ` +
          `am fehleranf\u00e4lligsten bei \u201e${worst.v}\u201c (${pctFail(worst)}).`;
  const hints = [];
  if (best.rate > 0 && worst.rate >= 2 * best.rate) hints.push("dort verdoppelt sich deine Fehlerquote");
  else if (best.rate > 0 && worst.rate >= 1.7 * best.rate) hints.push("dort steigt deine Fehlerquote deutlich");
  const zb = zoneOf(best.rate), zw = zoneOf(worst.rate);
  if (zb !== zw) hints.push(`vom ${zb}en in den ${zw}en Bereich`);
  const cls = zw === "rot" ? " dist-bad" : zw === "gelb" ? " dist-warn" : "";
  if (hints.length) s += ` <span class="dist-hint">\u2013 ${hints.join("; ")}.</span>`;
  return `<p class="dist-line${cls}">${s}</p>`;
}

export function distributionProse(records) {
  return '<div class="dist-prose">' +
    DETAIL_DIMS.map((d) => proseForDim(d, records)).filter(Boolean).join("") + "</div>";
}

// Achse auf die CROSS_MAX haeufigsten Auspraegungen kuerzen, Reihenfolge bleibt.
export function crossAxis(records, key) {
  const rows = detailGroup(records, key);
  if (rows.length <= CROSS_MAX) return { vals: rows.map((r) => r.v), hidden: 0 };
  const keep = new Set([...rows].sort((a, b) => b.n - a.n).slice(0, CROSS_MAX).map((r) => r.v));
  return { vals: rows.filter((r) => keep.has(r.v)).map((r) => r.v),
           hidden: rows.length - keep.size };
}

// Zellraster einer Achsenkombination inkl. Kennzahlen zur Bewertung.
export function crossCells(records, kx, ky) {
  const cell = {};
  let n = 0, fails = 0;
  records.forEach((r) => {
    const a = r[kx], b = r[ky];
    if (a == null || b == null) return;
    const k = a + "|" + b;
    const e = cell[k] || [0, 0];
    e[0]++; n++;
    if (!r.correct) { e[1]++; fails++; }
    cell[k] = e;
  });
  return { cell: cell, base: n ? fails / n : 0, n: n };
}

// Punkt 5: die Achsenkombination mit der groessten belastbaren Spreizung.
export function bestCrossPair(records) {
  let best = null;
  for (let i = 0; i < CROSS_DIMS.length; i++) {
    for (let j = 0; j < CROSS_DIMS.length; j++) {
      if (i === j) continue;
      const kx = CROSS_DIMS[i].key, ky = CROSS_DIMS[j].key;
      const { cell } = crossCells(records, kx, ky);
      const rates = Object.keys(cell)
        .filter((k) => cell[k][0] >= CELL_MIN)
        .map((k) => cell[k][1] / cell[k][0]);
      if (rates.length < 4) continue;      // zu duenn fuer eine Aussage
      const spread = Math.max(...rates) - Math.min(...rates);
      if (!best || spread > best.spread) best = { kx: kx, ky: ky, spread: spread };
    }
  }
  return best;
}
