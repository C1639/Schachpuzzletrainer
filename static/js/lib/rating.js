// lib/rating.js - aus app.js ausgelagert (C1 Phase 1): zustandsfreie Funktionen.
// Kein globaler Zustand, keine Seiteneffekte beim Import - mit node testbar.

// Erwartete Trefferwahrscheinlichkeit: Loeser R gegen Puzzle opp (Elo-Logistik)
export function expScore(R, opp) { return 1 / (1 + Math.pow(10, (opp - R) / 400)); }

// Lauf-Performance je Motiv: die Rating-Hoehe, die deine Ergebnisse gegen die
// gefragten Puzzle-Ratings am besten erklaert - gedaempft Richtung deiner
// gespeicherten Elo ueber "virtuelle Remispartien", damit wenige Aufgaben nicht
// wild springen. Liefert Elo, Konfidenzspanne (+-) und Fallzahl.
export const PRIOR_WEIGHT = 2;
export function runPerformance(puzzles, prior) {
  const p = prior != null ? prior : 1200;
  const target = puzzles.reduce((s, x) => s + (x.correct ? 1 : 0), 0) + PRIOR_WEIGHT * 0.5;
  const f = (R) => puzzles.reduce((s, x) => s + expScore(R, x.rating), 0) +
                   PRIOR_WEIGHT * expScore(R, p);
  let lo = 400, hi = 3000;
  for (let i = 0; i < 40; i++) {          // Bisektion: f(R) ist monoton steigend
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid; else hi = mid;
  }
  const nEff = puzzles.length;
  return {
    elo: Math.round((lo + hi) / 2),
    n: nEff,
    ci: Math.round(Math.min(400, 400 / Math.sqrt(nEff + PRIOR_WEIGHT))),
    reliable: nEff >= 3,
  };
}

// ---- Einordnung je Motiv: Trefferquote x Geschwindigkeit -----------------
// Dieselben vier Quadranten wie die Mastery-Matrix, nur als Text.
// Tempo relativ zur eigenen Norm: rel < 1 = schneller als der eigene Median
// bei vergleichbarer Schwierigkeit.
export const VERDICT_ACC = 0.80;

export const VERDICTS = {
  automated:  { label: "Sitzt",                     cls: "vd-good" },
  understood: { label: "solide, aber langsam",      cls: "vd-ok" },
  impulsive:  { label: "schnell gel\u00f6st, aber falsch", cls: "vd-warn" },
  gap:        { label: "Baustelle",                 cls: "vd-bad" },
};

export function verdictFor(accuracy, relSpeed) {
  const solid = accuracy >= VERDICT_ACC;
  // Tempo unbekannt: nur nach Quote urteilen (frueher galt "unbekannt" als schnell)
  if (relSpeed == null) {
    const v = solid ? VERDICTS.automated : VERDICTS.gap;
    return { label: v.label + " (Tempo unbekannt)", cls: v.cls };
  }
  const fast = relSpeed < 1.0;
  if (solid && fast) return VERDICTS.automated;
  if (solid && !fast) return VERDICTS.understood;
  if (!solid && fast) return VERDICTS.impulsive;
  return VERDICTS.gap;
}

export function verdictChip(accuracy, relSpeed) {
  const v = verdictFor(accuracy, relSpeed);
  return '<span class="verdict ' + v.cls + '">' + v.label + "</span>";
}

// Relatives Tempo eines Motivs innerhalb eines Laufs: Median der eigenen
// Loesungszeiten des Motivs gegen den Median des gesamten Laufs.
export function relSpeedFrom(msList, allMs) {
  if (!msList || !msList.length || !allMs || !allMs.length) return null;
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const ref = med(allMs);
  return ref ? med(msList) / ref : null;
}

// Tempo gegen DEINE Norm (GET /api/speed-norm: Median-ms je 200er-Ratingband),
// nicht gegen den Median desselben Laufs - sonst gilt immer ~die Haelfte als
// "langsam", egal wie schnell du warst. items: [{ms, rating, moves?}]. Median der
// Verhaeltnisse ms / Bandnorm; fehlt das Band, gilt die Gesamtnorm. Mit moves (eigene Zuege der
// Loesung) gilt die Norm bei gleicher Staerke und aehnlicher Loesungslaenge, wenn sie belegt ist.
export function relSpeedNorm(items, norm) {
  if (!norm || !norm.bands || !items || !items.length) return null;
  const band = norm.bandSize || 200;
  const rel = [];
  for (const x of items) {
    if (!x || !(x.ms > 0) || x.rating == null) continue;
    const b = String(Math.floor(x.rating / band) * band);
    let ref = norm.bands[b] || norm.global;
    if (x.moves > 0 && norm.lengths) {
      const k = b + "|" + Math.min(x.moves, norm.lenMax || 4);
      if ((norm.lengthCounts || {})[k] >= (norm.lenMin || 8) && norm.lengths[k]) ref = norm.lengths[k];
    }
    if (ref) rel.push(x.ms / ref);
  }
  if (!rel.length) return null;
  rel.sort((a, b) => a - b);
  return rel[Math.floor(rel.length / 2)];
}
