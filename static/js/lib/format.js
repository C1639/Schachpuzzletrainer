// lib/format.js - aus app.js ausgelagert (C1 Phase 1): zustandsfreie Funktionen.
// Kein globaler Zustand, keine Seiteneffekte beim Import - mit node testbar.

export function escHtml(s) {
  return String(s).replace(/[&<>]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}

export function windowLabel(d) { return d === "0" ? "gesamt" : (d === "1" ? "1 Tag" : d + " Tage"); }

export function filterByWindow(list, days) {
  if (!days || days === "0") return list;
  const cutoff = Date.now() - (+days) * 86400000;
  return list.filter((m) => {
    const t = Date.parse(m.last || m.ts || "");
    return isNaN(t) ? true : t >= cutoff;
  });
}

// Snapshot-Beschriftung: das Backend speichert "Test: None" (Schwaechen-Test,
// ohne Zielstufe), "Test: 1000" (Allround) und "Pruefung Stufe 1700".
export function niceSnapLabel(label) {
  const l = String(label || "");
  if (/none/i.test(l) || /weakness/i.test(l)) return "Schwächen-Test";
  let m = l.match(/^Test:?\s*(\d+)/i);
  if (m) return "Allround-Test " + m[1];
  m = l.match(/Stufe\s+(\d+)/);
  if (m) return "Prüfung " + m[1];
  return l.replace(/Pruefung/g, "Prüfung");
}

export function snapshotTypeInfo(s) {
  const label = s.label || "";
  if (s.kind === "exam") {
    const m = label.match(/Stufe\s+(\d+)/);
    if (m) return { key: "exam:" + m[1], display: "Prüfung " + m[1] };
    return { key: "exam:", display: "Prüfung" };
  }
  const nice = niceSnapLabel(label);
  return { key: "test:" + nice, display: nice };
}

export function emoteSvg(e) {
  const c = `hsl(${e.hue} 55% 58%)`, d = `hsl(${e.hue} 45% 34%)`;
  const mouth = e.face === "grin"
    ? '<path d="M32 62 q18 16 36 0" stroke="#1a1d22" stroke-width="4" fill="none" stroke-linecap="round"/>'
    : e.face === "bored"
    ? '<line x1="36" y1="64" x2="64" y2="64" stroke="#1a1d22" stroke-width="4" stroke-linecap="round"/>'
    : e.face === "shock"
    ? '<ellipse cx="50" cy="68" rx="9" ry="12" fill="#1a1d22"/>'
    : '<path d="M34 66 q16 8 32 -6" stroke="#1a1d22" stroke-width="4" fill="none" stroke-linecap="round"/>';
  const eyes = e.face === "bored"
    ? '<line x1="30" y1="44" x2="42" y2="44" stroke="#1a1d22" stroke-width="4" stroke-linecap="round"/>' +
      '<line x1="58" y1="44" x2="70" y2="44" stroke="#1a1d22" stroke-width="4" stroke-linecap="round"/>'
    : e.face === "shock"
    ? '<circle cx="35" cy="45" r="9" fill="#fff"/><circle cx="65" cy="45" r="9" fill="#fff"/>' +
      '<circle cx="35" cy="46" r="4" fill="#1a1d22"/><circle cx="65" cy="46" r="4" fill="#1a1d22"/>' +
      '<path d="M25 30 q10 -7 20 -2" stroke="#1a1d22" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M75 30 q-10 -7 -20 -2" stroke="#1a1d22" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M14 40 l-8 -6 M16 52 l-9 1 M86 40 l8 -6 M84 52 l9 1" stroke="' + d + '" stroke-width="3" stroke-linecap="round"/>'
    : '<circle cx="36" cy="44" r="5" fill="#1a1d22"/><circle cx="64" cy="44" r="5" fill="#1a1d22"/>' +
      '<path d="M28 34 l16 5" stroke="#1a1d22" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M72 34 l-16 5" stroke="#1a1d22" stroke-width="3" stroke-linecap="round"/>';
  return '<svg viewBox="0 0 100 100" class="emote-face" xmlns="http://www.w3.org/2000/svg">' +
    `<circle cx="50" cy="52" r="40" fill="${c}" stroke="${d}" stroke-width="4"/>` +
    '<path d="M34 16 l6 -10 4 8 6 -12 6 12 4 -8 6 10 z" fill="' + d + '"/>' +
    eyes + mouth + '</svg>';
}

// Echte Lichess-Puzzle-IDs sind 5 Zeichen [A-Za-z0-9]. Eigene Sammlungen (PGN, Partien)
// heissen "<Sammlung>_00001" - fuer die gibt es keine Lichess-Seite. Bewusst ueber die ID
// statt ueber den Sammlungsnamen: Lichess-Importe unter eigenem Namen (z. B. LichessHQ)
// sollen den Link behalten.
export function isLichessId(id) {
  return typeof id === "string" && /^[A-Za-z0-9]{5}$/.test(id);
}
