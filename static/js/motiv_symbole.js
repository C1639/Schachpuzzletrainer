/*
 * Puzzletrainer v181 - Motiv-Symbole (Platzhalter, spaeter grafisch ausarbeiten)
 * Setzt kleine Symbole vor/neben Motivnamen: Motiv-Chips, Ledger-Tabellen, Themen-Auswahl,
 * Radar, Lichess Taktik-Legende und "Motive lernen". Rein dekorativ, aendert keine Daten.
 */
(function () {
  "use strict";
  const A = "#c9a24a", R = "#d1685f", G = "#8a8f98", D = "#6b7078", B = "#5aa9e6", L = "#a3a8b0";
  const st = (c, w) => ' fill="none" stroke="' + c + '" stroke-width="' + (w || 4.5) + '" stroke-linecap="round" stroke-linejoin="round"';
  const ICONS = {
    fork: '<path d="M30 57V31"' + st(A) + '/><path d="M18 5V20Q18 31 30 31Q42 31 42 20V5"' + st(A) + '/><path d="M26 5V22M34 5V22"' + st(A, 4) + "/>",
    pin: '<circle cx="16" cy="39" r="11"' + st(A) + '/><circle cx="44" cy="39" r="11"' + st(A) + '/><rect x="10" y="22" width="12" height="6" rx="1" fill="' + A +
      '"/><rect x="38" y="22" width="12" height="6" rx="1" fill="' + A + '"/><path d="M17 22Q30 6 43 22"' + st(G, 3.5) + "/>",
    skewer: '<g transform="translate(30 30) rotate(-40) scale(.8) translate(-31 -32)"><rect x="-6" y="27" width="12" height="10" rx="2" fill="' + D +
      '"/><path d="M12 25L70 32L12 39Z" fill="' + A + '"/><ellipse cx="11" cy="32" rx="4.5" ry="13" fill="' + G + '"/></g>',
    discoveredAttack: '<path d="M40 22L58 4"' + st(A, 3.5) + ' stroke-dasharray="4 5"/><path d="M5 40L-1 32M30 40L36 32" stroke="#dfe3e8" stroke-width="4" stroke-linecap="round"/>' +
      '<rect x="4" y="54" width="26" height="6" rx="2" fill="' + D + '"/><path d="M8 54Q10 45 12 40H22Q24 45 26 54Z" fill="' + D + '"/><ellipse cx="17" cy="29" rx="8" ry="10" fill="' + D +
      '"/><circle cx="17" cy="16" r="3" fill="' + D + '"/><circle cx="37" cy="18" r="6" fill="' + L + '"/><path d="M30 38L33 25H41L44 38Z" fill="' + L + '"/>',
    deflection: '<path d="M0 34H4L9 26H20L25 34H28V43H0Z" fill="' + A + '"/><circle cx="7" cy="44" r="4" fill="' + D + '"/><circle cx="22" cy="44" r="4" fill="' + D +
      '"/><g transform="rotate(14 46 38)"><path d="M32 32H36L41 24H52L57 32H60V41H32Z" fill="' + D + '"/><circle cx="39" cy="42" r="4" fill="' + G +
      '"/><circle cx="54" cy="42" r="4" fill="' + G + '"/></g><path d="M29 27L33 23M29 36H34"' + st(R, 3) + "/>",
    attraction: '<path d="M16 22V36A14 14 0 0 0 44 36V22" fill="none" stroke="' + A + '" stroke-width="10"/><rect x="11" y="12" width="10" height="10" fill="' + R +
      '"/><rect x="39" y="12" width="10" height="10" fill="' + G + '"/>',
    intermezzo: '<circle cx="30" cy="30" r="25"' + st(A) + '/><circle cx="21" cy="25" r="4" fill="' + A + '"/><path d="M34 26Q39 20 44 26"' + st(A) + '/><path d="M18 38Q30 48 42 37"' + st(A) + "/>",
    overloading: '<path d="M6 48A24 24 0 0 1 54 48"' + st(G, 4) + '/><path d="M45 30A24 24 0 0 1 54 48"' + st(R, 6) + '/><path d="M30 48L47 34"' + st(A) +
      '/><circle cx="30" cy="48" r="5" fill="' + A + '"/><path d="M40 16Q44 11 40 6M48 18Q52 13 48 8"' + st(R, 3) + "/>",
    clearance: '<path d="M6 22L30 31L54 22L30 13Z"' + st(A, 4) + '/><path d="M6 22V45L30 56L54 45V22M30 31V56"' + st(A, 4) + '/><path d="M18 17L42 26V37"' + st(R, 3) + "/>",
    hangingPiece: '<text x="30" y="46" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="44" font-weight="800" fill="' + R + '">??</text>',
    sacrifice: '<path d="M2 58H30V52H26L24 30H28V16H23V21H18V16H14V21H9V16H4V30H8L6 52H2Z" fill="' + D +
      '"/><text x="45" y="28" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="30" font-weight="800" fill="' + B + '">!!</text>',
    mate: '<g transform="rotate(28 44 50)"><path d="M14 46V24L23 32L32 18L41 32L50 24V46Z"' + st(A, 4) + ' fill="rgba(201,162,74,.25)"/></g><path d="M4 58H56"' + st(G, 3) + "/>",
  };
  // v186: restliche Motive (Entwuerfe vom 14.12.). Figuren in Brettform: wenn moeglich als Bild aus dem
  // gewaehlten Figurensatz, sonst die cburnett-Form (Standard-Satz von Lichess).
  const CB = {
    wK: '<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M22.5 11.63V6M20 8h5"/><path fill="#fff" d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path fill="#fff" d="M12.5 37c5.5 3.5 14.5 3.5 20 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7"/><path d="M12.5 30c5.5-3 14.5-3 20 0m-20 3.5c5.5-3 14.5-3 20 0m-20 3.5c5.5-3 14.5-3 20 0"/></g>',
    bK: '<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M22.5 11.63V6M20 8h5"/><path fill="#000" d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path fill="#000" d="M12.5 37c5.5 3.5 14.5 3.5 20 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7"/><path stroke="#fff" d="M32 29.5s8.5-4 6.03-9.65C34.15 14 25 18 22.5 24.5v2.1-2.1C20 18 10.85 14 6.97 19.85 4.5 25.5 13 29.5 13 29.5M12.5 30c5.5-3 14.5-3 20 0m-20 3.5c5.5-3 14.5-3 20 0m-20 3.5c5.5-3 14.5-3 20 0"/></g>',
    wQ: '<g fill="#fff" stroke="#000" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM24.5 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path fill="none" d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0"/></g>',
    wR: '<g fill="#fff" stroke="#000" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path fill="none" d="M11 14h23"/></g>',
    bR: '<g fill="#000" stroke="#000" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M9 39h27v-3H9v3zM12.5 32l1.5-2.5h17l1.5 2.5h-20zM12 36v-4h21v4H12z"/><path d="M14 29.5v-13h17v13H14z"/><path d="M14 16.5L11 14h23l-3 2.5H14zM11 14V9h4v2h5V9h5v2h5V9h4v5H11z"/><path fill="none" stroke="#fff" stroke-width="1" d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23"/></g>',
    bN: '<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path fill="#000" d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path fill="#000" d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><path fill="#fff" stroke="#fff" d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zm5.433-9.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z"/></g>',
  };
  const SQ = '<path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM24.5 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/>';
  const SN = '<path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/>';
  const XR = '<g fill="none" stroke="#9fd0f5" stroke-width="2" stroke-dasharray="3 2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/></g>';
  const PAWN = '<circle cx="9" cy="6" r="5.5" fill="' + A + '"/><rect x="4" y="11" width="10" height="3" rx="1" fill="#e3c378"/><path d="M5 14C5 20 3 24 2 28H16C15 24 13 20 13 14Z" fill="' + A + '"/><rect x="0" y="28" width="18" height="4" rx="1.5" fill="#b08b3c"/>';
  let setCss = "", setMap = {};
  function setUrl(code) {
    const el = document.getElementById("piece-style");
    const css = el ? el.textContent : "";
    if (css !== setCss) {
      setCss = css; setMap = {};
      const re = /piece\.(white|black)\.(king|queen|rook|bishop|knight|pawn)\{background-image:url\("([^"]+)"\)/g;
      let m;
      while ((m = re.exec(css))) setMap[(m[1] === "white" ? "w" : "b") + { king: "K", queen: "Q", rook: "R", bishop: "B", knight: "N", pawn: "P" }[m[2]]] = m[3];
    }
    return setMap[code] || null;
  }
  // Figur in Brettform an (x|y), Groesse s (Kantenlaenge in Icon-Einheiten), optional gedreht
  function pc(code, x, y, s, rot) {
    const u = setUrl(code);
    const inner = u ? '<image href="' + u + '" x="0" y="0" width="45" height="45"/>' : CB[code];
    return '<g transform="translate(' + x + " " + y + ")" + (rot ? " rotate(" + rot + " " + s / 2 + " " + s / 2 + ")" : "") + " scale(" + (s / 45).toFixed(4) + ')">' + inner + "</g>";
  }
  const ARROWS = '<g stroke="' + A + '" stroke-width="3.5" stroke-linecap="round" fill="' + A + '"><path d="M2 10L19 22" fill="none"/><path d="M0 31H19" fill="none"/><path d="M2 52L19 40" fill="none"/><path d="M15 16L23 25L12 25Z" stroke="none"/><path d="M17 26L26 31L17 36Z" stroke="none"/><path d="M12 37L23 37L15 46Z" stroke="none"/></g>';
  const DYN = {
    kingsideAttack: () => pc("wK", 22, 9, 40) + ARROWS,
    queensideAttack: () => pc("wQ", 22, 9, 40) + ARROWS,
    zugzwang: () => '<path d="M6 12L16 5L52 7L57 18L53 56L10 58L3 51Z" fill="#bfe3f7" fill-opacity=".3" stroke="#9fd0f5" stroke-width="2"/>' +
      pc("wK", 9, 13, 42) + '<path d="M6 12L16 5L52 7L57 18L53 56L10 58L3 51Z" fill="#bfe3f7" fill-opacity=".14"/>' +
      '<path d="M10 18L16 14M11 24L20 18M47 22L52 19" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".8"/>' +
      '<path d="M16 58L18 63L20 58M36 57L38 62L40 57" fill="#cfeeff" stroke="#9fd0f5" stroke-width=".8"/>',
    xRayAttack: () => '<path d="M6 33H58" stroke="#5aa9e6" stroke-width="2.4" stroke-dasharray="4 3"/>' + pc("wR", -3, 12, 26) +
      '<circle cx="30" cy="27" r="11" fill="#5aa9e6" opacity=".14"/><g transform="translate(17 12) scale(' + (26 / 45).toFixed(4) + ')">' + XR + "</g>" + pc("bK", 37, 12, 26),
    interference: () => pc("bR", -3, 16, 24) + pc("bN", 39, 16, 24) + '<path d="M17 30H22M38 30H43" stroke="#5aa9e6" stroke-width="2" stroke-dasharray="2 2"/>' +
      '<g stroke="#1b1f24" stroke-width=".8"><rect x="22" y="8" width="16" height="44" fill="#8a6d2f"/><rect x="22" y="8" width="8" height="7" fill="' + A + '"/><rect x="30" y="8" width="8" height="7" fill="#b08b3c"/>' +
      '<rect x="22" y="15" width="4" height="7" fill="#b08b3c"/><rect x="26" y="15" width="8" height="7" fill="' + A + '"/><rect x="34" y="15" width="4" height="7" fill="' + A + '"/>' +
      '<rect x="22" y="22" width="8" height="7" fill="' + A + '"/><rect x="30" y="22" width="8" height="7" fill="#b08b3c"/><rect x="22" y="29" width="4" height="7" fill="' + A + '"/>' +
      '<rect x="26" y="29" width="8" height="7" fill="#b08b3c"/><rect x="34" y="29" width="4" height="7" fill="#b08b3c"/><rect x="22" y="36" width="8" height="7" fill="#b08b3c"/>' +
      '<rect x="30" y="36" width="8" height="7" fill="' + A + '"/><rect x="22" y="43" width="16" height="9" fill="#6e5236"/></g>',
    trappedPiece: () => '<path d="M1 54L13 26H55L59 54Z" fill="#b58863"/><path d="M7 40H57M21 26L17 54M37 26L37 54" stroke="#8a6a45" stroke-width=".8"/>' +
      '<path d="M20 44L24 34H44L45 44Z" fill="#0d0f12"/><path d="M24 34L44 34L47 18L28 17Z" fill="#8a6a45" stroke="#4e3a26" stroke-width="1"/>' + pc("wR", 24, 22, 20, -24),
    doubleCheck: () => '<g fill="#0b0c0e" stroke="' + R + '" stroke-width="1.1" stroke-opacity=".85"><g transform="scale(.75)">' + SQ + '</g><g transform="translate(25 -1) scale(.75)">' + SN + "</g></g>" +
      '<path d="M10.2 20L14.2 22M19.5 22L23.6 20M35.4 9.8L39 8.5" stroke="' + R + '" stroke-width="1.3" stroke-linecap="round"/>' +
      '<circle cx="12.2" cy="22.4" r="1.7" fill="#ff4a3d"/><circle cx="21.5" cy="22.4" r="1.7" fill="#ff4a3d"/><circle cx="37.2" cy="11.2" r="1.5" fill="#ff4a3d"/>' + pc("wK", 17, 29, 30, -6),
    promotion: () => '<g transform="translate(3 0) scale(1.2)" fill="#a3a8b0" fill-opacity=".3">' + SQ + '</g><g transform="translate(19 20) scale(1.25)">' + PAWN + "</g>",
    capturingDefender: () => '<path d="M6 6H27L23 22L29 30L22 46L27 56Q10 50 6 34Z" fill="none" stroke="' + A + '" stroke-width="3" stroke-linejoin="round"/>' +
      '<g transform="translate(4 4) rotate(8 44 30)"><path d="M33 8H54V34Q50 50 36 56L31 46L37 30L30 22Z" fill="none" stroke="' + A + '" stroke-width="3" stroke-linejoin="round"/></g>' +
      '<path d="M28 4L24 20L31 30L24 46L29 58"' + st(R, 3) + "/>",
    enPassant: () => '<g transform="translate(0 16)">' + PAWN + "</g>" +
      '<g transform="translate(36 10) rotate(-12 12 20)"><path d="M5 8A6 6 0 0 1 12 3L10 18H6L3 36H11Z" fill="' + D + '"/></g>' +
      '<g transform="translate(40 18) rotate(14 12 20)"><path d="M13 3A6 6 0 0 1 17 12L14 18L18 36H12Z" fill="' + D + '"/></g>' +
      '<path d="M16 50Q36 30 58 4" fill="none" stroke="#dfe3e8" stroke-width="2.6" stroke-linecap="round"/><path d="M12 54L18 48" stroke="' + A + '" stroke-width="4" stroke-linecap="round"/>',
    quietMove: () => '<circle cx="26" cy="32" r="20"' + st(A, 3) + '/><path d="M15 24Q19 21 23 24M30 22Q34 18 38 21"' + st(A, 3) +
      '/><circle cx="19" cy="28" r="2.4" fill="' + A + '"/><circle cx="35" cy="27" r="2.4" fill="' + A + '"/><path d="M18 40Q28 44 36 36"' + st(A, 3) +
      '/><circle cx="51" cy="12" r="2.5" fill="' + G + '"/><circle cx="57" cy="5" r="3.5" fill="' + G + '"/><circle cx="46" cy="17" r="1.6" fill="' + G + '"/>',
  };
  Object.keys(DYN).forEach((k) => { ICONS[k] = DYN[k]; });
  if (window.__motifIconsNew) Object.keys(window.__motifIconsNew).forEach((k) => { ICONS[k] = window.__motifIconsNew[k]; }); // motif_icons.js
  const MATE = /^(mate|mateIn\d|backRankMate|smotheredMate|anastasiaMate|arabianMate|hookMate|bodenMate|doubleBishopMate|dovetailMate|killBoxMate|vukovicMate|cornerMate|epauletteMate|balestraMate|blindSwineMate|morphysMate|operaMate|pillsburysMate|swallowstailMate|triangleMate|hookMate)$/;
  const LABELS = {
    fork: ["Gabel", "Fork"], pin: ["Fesselung", "Pin"], skewer: ["Spieß", "Spiess", "Skewer"],
    discoveredAttack: ["Abzugsangriff", "Abzug", "Discovered attack"], doubleCheck: ["Doppelschach", "Double check"],
    deflection: ["Ablenkung", "Deflection"], attraction: ["Hinlenkung", "Attraction"], intermezzo: ["Zwischenzug", "Intermezzo"],
    overloading: ["Überlastung", "Ueberlastung", "Overloading"], clearance: ["Räumung", "Raeumung", "Clearance"],
    hangingPiece: ["Hängende Figur", "Haengende Figur", "Hanging piece"], sacrifice: ["Opfer", "Sacrifice"],
    kingsideAttack: ["Königsangriff", "Koenigsangriff", "Kingside attack"], queensideAttack: ["Damenflügelangriff", "Damenfluegelangriff", "Queenside attack"],
    zugzwang: ["Zugzwang"], xRayAttack: ["Röntgenangriff", "Roentgenangriff", "X-ray attack"], interference: ["Interferenz", "Interference"],
    trappedPiece: ["Gefangene Figur", "Trapped piece"], promotion: ["Umwandlung", "Promotion"], capturingDefender: ["Verteidiger schlagen", "Capture the defender"],
    enPassant: ["En passant"], quietMove: ["Ruhiger Zug", "Quiet move"],
  };
  const BY_LABEL = {};
  Object.entries(LABELS).forEach(([tok, arr]) => arr.forEach((l) => { BY_LABEL[l.toLowerCase()] = tok; }));
  function tokOf(tokenOrLabel) {
    if (!tokenOrLabel) return null;
    const s = String(tokenOrLabel).trim();
    if (ICONS[s]) return s;
    if (MATE.test(s)) return "mate";
    const k = s.replace(/\s*[✓✔].*$/, "").trim().toLowerCase();
    if (BY_LABEL[k]) return BY_LABEL[k];
    if (/^(matt\b|mate\b)|matt$|\bmate$/i.test(k)) return "mate";
    return null;
  }
  const body = (tok) => (typeof ICONS[tok] === "function" ? ICONS[tok]() : ICONS[tok]);
  const svgOf = (tok) => '<svg viewBox="0 0 60 60" aria-hidden="true">' + body(tok) + "</svg>";
  window.__motifIcon = (t) => { const tok = tokOf(t); return tok ? svgOf(tok) : ""; };

  const css = document.createElement("style");
  css.id = "v181-css";
  css.textContent = ".mi{display:inline-flex;vertical-align:-0.22em;margin-right:5px;flex:none}" +
    ".mi svg{width:1.2em;height:1.2em;display:block;overflow:visible}" +
    ".chip .mi{margin-right:4px}.lt-theme{display:flex;align-items:center}" +
    ".mg-lrow>span:first-child{display:inline-flex;align-items:center}";
  document.head.appendChild(css);

  function decoHtml(el, tok) {
    if (!el || !tok || !ICONS[tok]) return;
    const first = el.firstElementChild;
    if (first && first.classList.contains("mi")) {
      if (first.dataset.tok === tok) return;
      first.remove();
    }
    el.insertAdjacentHTML("afterbegin", '<span class="mi" data-tok="' + tok + '">' + svgOf(tok) + "</span>");
  }
  function labelText(el) {
    let t = "";
    el.childNodes.forEach((n) => { if (n.nodeType === 3) t += n.nodeValue; });
    return t.trim() || el.textContent.trim();
  }
  const NS = "http://www.w3.org/2000/svg";
  function decoSvgText(t, tok) {
    if (!t || !tok || !ICONS[tok] || !t.isConnected) return;
    const prev = t.previousElementSibling;
    if (prev && prev.classList && prev.classList.contains("mi-g") && prev.dataset.tok === tok && prev.dataset.for === t.textContent) return;
    if (prev && prev.classList && prev.classList.contains("mi-g")) prev.remove();
    const first = t.querySelector("tspan") || t;
    const n = (first.textContent || "").length;
    if (!n) return;
    let x0, x1, y;
    try {
      const a = t.getStartPositionOfChar(0), b = t.getEndPositionOfChar(n - 1);
      x0 = Math.min(a.x, b.x); x1 = Math.max(a.x, b.x); y = a.y;
    } catch (_) { return; }
    const fs = parseFloat(getComputedStyle(t).fontSize) || 11;
    const size = fs * 1.15;
    const anchor = t.getAttribute("text-anchor") || "start";
    const x = anchor === "end" ? x0 - size - 3 : x1 + 3;
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "mi-g");
    g.dataset.tok = tok; g.dataset.for = t.textContent;
    g.setAttribute("transform", "translate(" + x.toFixed(1) + " " + (y - size * 0.85).toFixed(1) + ") scale(" + (size / 60).toFixed(4) + ")");
    g.setAttribute("pointer-events", "none");
    g.innerHTML = body(tok);
    t.parentNode.insertBefore(g, t);
  }

  function run() {
    document.querySelectorAll("#theme-chips .chip").forEach((el) => decoHtml(el, tokOf(labelText(el))));
    document.querySelectorAll(".lt-theme").forEach((el) => decoHtml(el, tokOf(labelText(el))));
    document.querySelectorAll(".ledger-table td:first-child").forEach((el) => {
      if (el.querySelector(".lt-theme")) return;
      const tok = tokOf(labelText(el));
      if (tok) decoHtml(el, tok);
    });
    document.querySelectorAll(".theme-opt[data-token] .opt-label").forEach((el) => decoHtml(el, tokOf(el.parentElement.dataset.token)));
    document.querySelectorAll(".mg-lrow[data-motif] > span:first-child").forEach((el) => decoHtml(el, tokOf(el.parentElement.dataset.motif)));
    document.querySelectorAll("text.radar-axis-label").forEach((t) => decoSvgText(t, tokOf(t.dataset.token)));
    document.querySelectorAll("#tl-chart text").forEach((t) => decoSvgText(t, tokOf(t.textContent)));
  }
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; try { run(); } catch (e) { /* rein dekorativ */ } });
  };
  const moMi = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.target && m.target.closest && m.target.closest(".mi, .mi-g")) continue;
      schedule(); return;
    }
  });
  // B3: nicht mehr auf ganz body - nur dort, wo Motive stehen, plus neue Overlays
  const watchMi = (el) => { if (el) moMi.observe(el, { childList: true, subtree: true, characterData: true }); };
  [".topbar", "#puzzle-top", "#analysis-col", "body > .overlay"].forEach((sel) =>
    document.querySelectorAll(sel).forEach(watchMi));
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((nd) => {
    if (nd.nodeType === 1) { watchMi(nd); schedule(); }
  }))).observe(document.body, { childList: true });
  schedule();
})();
