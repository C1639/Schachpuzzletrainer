// lib/chess.js - aus app.js ausgelagert (C1 Phase 1): zustandsfreie Funktionen.
// Kein globaler Zustand, keine Seiteneffekte beim Import - mit node testbar.

export const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

// ===== FEN / Zuege =======================================================
export function parseFen(fen) {
  const pos = {};
  fen.split(" ")[0].split("/").forEach((row, r) => {
    const rank = 8 - r; let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += parseInt(ch, 10);
      else { pos[FILES[file] + rank] = ch; file += 1; }
    }
  });
  return pos;
}

export function placement(pos) {
  const rows = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = "", empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = pos[FILES[f] + rank];
      if (p) { if (empty) { row += empty; empty = 0; } row += p; } else empty += 1;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join("/");
}

// ===== Zugnotation (vereinfachtes SAN, deutsch) ==========================
export const SAN_LETTER = { k: "K", q: "D", r: "T", b: "L", n: "S", p: "" };

export function toSan(uci, pos) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), promo = uci[4];
  const piece = pos[from];
  if (!piece) return uci;
  const p = piece.toLowerCase();
  if (p === "k" && Math.abs(FILES.indexOf(to[0]) - FILES.indexOf(from[0])) === 2)
    return to[0] === "g" ? "0-0" : "0-0-0";
  const capture = !!pos[to] || (p === "p" && from[0] !== to[0]);
  let s = p === "p"
    ? (capture ? from[0] + "x" : "") + to
    : SAN_LETTER[p] + (capture ? "x" : "") + to;
  if (promo) s += "=" + (SAN_LETTER[promo.toLowerCase()] || promo.toUpperCase());
  return s;
}

// ===== Schacherkennung ===================================================
export const N_OFF = [[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]];

export const K_OFF = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];

export const DIAG = [[1,1],[1,-1],[-1,1],[-1,-1]];

export const ORTHO = [[1,0],[-1,0],[0,1],[0,-1]];

export function sq(f, r) { return (f >= 0 && f < 8 && r >= 1 && r <= 8) ? FILES[f] + r : null; }

export function isWhitePiece(p) { return p === p.toUpperCase(); }

export function findKing(pos, white) {
  const target = white ? "K" : "k";
  for (const k in pos) if (pos[k] === target) return k;
  return null;
}

export function inCheck(pos, white) {
  const ks = findKing(pos, white);
  if (!ks) return false;
  const kf = FILES.indexOf(ks[0]), kr = +ks[1];
  const foe = (p) => p && isWhitePiece(p) !== white;

  for (const [df, dr] of N_OFF) {           // Springer
    const s = sq(kf + df, kr + dr);
    if (s && foe(pos[s]) && pos[s].toLowerCase() === "n") return true;
  }
  for (const [df, dr] of K_OFF) {           // gegnerischer Koenig
    const s = sq(kf + df, kr + dr);
    if (s && foe(pos[s]) && pos[s].toLowerCase() === "k") return true;
  }
  const pr = white ? 1 : -1;                // Bauern
  for (const df of [-1, 1]) {
    const s = sq(kf + df, kr + pr);
    if (s && foe(pos[s]) && pos[s].toLowerCase() === "p") return true;
  }
  const ray = (dirs, kinds) => {            // Linien/Diagonalen
    for (const [df, dr] of dirs) {
      let f = kf + df, r = kr + dr;
      while (true) {
        const s = sq(f, r);
        if (!s) break;
        const p = pos[s];
        if (p) {
          if (foe(p) && kinds.includes(p.toLowerCase())) return true;
          break;
        }
        f += df; r += dr;
      }
    }
    return false;
  };
  return ray(DIAG, ["b", "q"]) || ray(ORTHO, ["r", "q"]);
}

// ===== Zug-Merkmale (Grundlage fuer Glyphen und spaetere Analyse) =========
export const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };

// Welche gegnerischen Figuren greifen dieses Feld an? (Werte, kleinster zuerst)
export function attackerValues(pos, square, byWhite) {
  const f = FILES.indexOf(square[0]), r = +square[1];
  const vals = [];
  const mine = (p) => p && isWhitePiece(p) === byWhite;
  for (const [df, dr] of N_OFF) {
    const s = sq(f + df, r + dr);
    if (s && mine(pos[s]) && pos[s].toLowerCase() === "n") vals.push(3);
  }
  for (const [df, dr] of K_OFF) {
    const s = sq(f + df, r + dr);
    if (s && mine(pos[s]) && pos[s].toLowerCase() === "k") vals.push(99);
  }
  const pr = byWhite ? -1 : 1;          // Bauern schlagen in Zugrichtung
  for (const df of [-1, 1]) {
    const s = sq(f + df, r + pr);
    if (s && mine(pos[s]) && pos[s].toLowerCase() === "p") vals.push(1);
  }
  const ray = (dirs, kinds) => {
    for (const [df, dr] of dirs) {
      let ff = f + df, rr = r + dr;
      while (true) {
        const s = sq(ff, rr);
        if (!s) break;
        const p = pos[s];
        if (p) {
          if (mine(p) && kinds.includes(p.toLowerCase())) vals.push(PIECE_VALUE[p.toLowerCase()]);
          break;
        }
        ff += df; rr += dr;
      }
    }
  };
  ray(DIAG, ["b", "q"]);
  ray(ORTHO, ["r", "q"]);
  return vals.sort((a, b) => a - b);
}

export function countPieces(pos) {
  let total = 0, heavy = 0;
  for (const k in pos) {
    total += 1;
    const p = pos[k].toLowerCase();
    if (p !== "k" && p !== "p") heavy += 1;
  }
  return { total, heavy };
}

// Merkmale des Loesungszugs in der aktuellen Stellung
export function moveFeatures(pos, uci, solverWhite) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4);
  const piece = pos[from];
  const out = [];
  if (!piece) return out;
  const captured = pos[to];
  const isCapture = !!captured || (piece.toLowerCase() === "p" && from[0] !== to[0]);

  // Probestellung nach dem Zug
  const after = Object.assign({}, pos);
  after[to] = piece; delete after[from];
  const givesCheck = inCheck(after, !solverWhite);

  if (!isCapture && !givesCheck) out.push("quiet");

  const dir = (+to[1]) - (+from[1]);
  if ((solverWhite && dir < 0) || (!solverWhite && dir > 0)) out.push("backward");

  const dist = Math.max(Math.abs(FILES.indexOf(to[0]) - FILES.indexOf(from[0])),
                        Math.abs(dir));
  if (dist >= 4) out.push("long");

  // Opfer: eigener Wert steht auf einem Feld, das billiger angegriffen wird
  const myVal = PIECE_VALUE[piece.toLowerCase()] || 0;
  const gained = captured ? (PIECE_VALUE[captured.toLowerCase()] || 0) : 0;
  const atk = attackerValues(after, to, !solverWhite);
  if (atk.length && atk[0] <= myVal && myVal - gained >= 2) out.push("sacrifice");

  const { total, heavy } = countPieces(pos);
  if (heavy === 0) out.push("pawnEndgame");
  if (total <= 7) out.push("fewPieces");
  return out;
}

// Fehlermuster aus dem Vergleich Fehlzug <-> Loesungszug
export function mistakeFeatures(pos, wrongUci, solutionUci, solverWhite) {
  const out = [];
  if (!wrongUci || !solutionUci) return out;
  const wp = pos[wrongUci.slice(0, 2)], sp = pos[solutionUci.slice(0, 2)];
  if (!wp || !sp) return out;
  const wTo = wrongUci.slice(2, 4), sTo = solutionUci.slice(2, 4);
  const wCap = !!pos[wTo] || (wp.toLowerCase() === "p" && wrongUci[0] !== wTo[0]);
  const sCap = !!pos[sTo] || (sp.toLowerCase() === "p" && solutionUci[0] !== sTo[0]);
  if (wCap && !sCap) out.push("greedy");

  const afterW = Object.assign({}, pos);
  afterW[wTo] = wp; delete afterW[wrongUci.slice(0, 2)];
  const afterS = Object.assign({}, pos);
  afterS[sTo] = sp; delete afterS[solutionUci.slice(0, 2)];
  if (inCheck(afterW, !solverWhite) && !inCheck(afterS, !solverWhite)) out.push("checkBlind");
  if (wp.toLowerCase() !== sp.toLowerCase()) out.push("wrongPiece");
  return out;
}

// fn nach mindestens `ms` ausfuehren - im 3D-Modus zusaetzlich erst, wenn die
// Figurenanimationen (Zug, Schlag, Sterben) durchgelaufen sind
export function afterBoard(fn, ms) {
  const b3 = window.__board3d;
  if (!(b3 && b3.isActive && b3.isActive() && b3.whenIdle)) { setTimeout(fn, ms); return; }
  let timeOk = false, boardOk = false, fired = false;
  const go = () => { if (timeOk && boardOk && !fired) { fired = true; fn(); } };
  setTimeout(() => { timeOk = true; go(); }, ms);
  b3.whenIdle(() => { boardOk = true; go(); });
}
