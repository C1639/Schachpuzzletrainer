// ===========================================================================
// board3d.js – 3D-Ansicht fuer das Puzzletrainer-Brett (three.js)
// ---------------------------------------------------------------------------
// Reiner Renderer + Eingabe-Weiterleitung: Die Wahrheit bleibt Chessground.
//  * liest ground.state (pieces, lastMove, selected, dests, check, shapes,
//    orientation) und spiegelt ihn in 3D
//  * Klicks/Drag gehen ueber ground.selectSquare() -> dieselben
//    movable.events.after-Callbacks wie im 2D-Brett (Loesungspruefung,
//    Zurueckschnappen, Promotion usw. bleiben unveraendert in app.js)
//  * Figuren gleiten nach jedem Zug an ihr Zielfeld (Springer huepfen),
//    geschlagene Figuren versinken, Promotionsfiguren wachsen ein
//
// Einbindung (einmalig):
//   app.js     nach  ground = Chessground(...)  ->  window.__ground = ground;
//   index.html <script type="module" src="board3d.js?v=N"></script>
//
// Bedienung 3D: Linksklick/Ziehen = Zug, Rechts-/Mitteltaste ziehen = drehen,
// Mausrad = zoomen, Knopf "⟲" = Ansicht zuruecksetzen. Umschalter 2D/3D oben
// rechts am Brett (Zustand bleibt per localStorage erhalten).
// three.js wird erst beim ersten Umschalten auf 3D geladen.
// ===========================================================================

const THREE_URLS = [
  "three",                       // ueber die Import-Map in index.html (noetig fuer eigene GLB-Modelle)
  "/vendor/three/build/three.module.min.js",   // Vendor 1: lokal, dieselbe Datei wie in der Import-Map
];
const LS_KEY = "b3d.mode";
const LS_SET = "b3d.set";
const SET_HINT = "Gilt f\u00fcr die 3D-Ansicht. Eigene Modelle (GLB/glTF, FBX, OBJ, STL) unter " +
  "static/pieces3d/<name>/ ablegen und den Namen in static/pieces3d/sets.json eintragen (siehe LIESMICH.txt).";
const SETS = {
  classic: { id: "classic", label: "Klassik (lackiert)", kind: "builtin", build: () => buildClassicSet() },
  clean: { id: "clean", label: "CleanStaunton (Holz)", kind: "builtin", build: () => buildCleanSet() },
};
// Vorschau "geister" (29.12.2026): Geister-Figurensatz aus static/js/geister3d.js, nur mit dem Schalter
// ui.vorschau.geister. Ohne Schalter gibt es den Satz nicht; ein gespeicherter Satz "geister" faellt dann
// auf Klassik zurueck (applySet).
try {
  if (localStorage.getItem("ui.vorschau.geister") === "1") {
    SETS.geister = { id: "geister", label: "Geister", kind: "modul", file: "./geister3d.js" };
  }
} catch (e) { /* kein localStorage */ }
const BIG_CHANGE = 4;          // mehr geaenderte Felder -> neue Stellung, ohne Animation
const BOARD_COLORS = { light: "#f0d9b5", dark: "#b58863", frame: "#3b2a1e", coord: "#d9c4a0" };
const BRUSHES = {
  green: "#15781B", red: "#882020", blue: "#003088", yellow: "#e68f00",
  paleBlue: "#003088", paleGreen: "#15781B", paleRed: "#882020", paleGrey: "#4a4a4a",
};
const DEFAULT_POLAR = 0.58;    // Neigung (0 = senkrecht von oben)

// Brett-Stile (Rahmen + Umgebung). Die App setzt window.__boardStyle.
const BOARD_STYLES = {
  wood:   { coord: "#d9c4a0", amb: "" },
  chrome: { coord: "#1f252c", amb: "radial-gradient(ellipse 58% 70% at 50% 56%, rgba(120,150,185,.24), transparent 72%)" },
  forest: { coord: "#dbe8c2", amb: "radial-gradient(ellipse 62% 74% at 50% 58%, rgba(64,112,52,.34), transparent 74%)" },
  marble: { coord: "#3f3c38", amb: "radial-gradient(ellipse 58% 70% at 50% 56%, rgba(225,215,200,.15), transparent 72%)" },
  slate:  { coord: "#8a97a6", amb: "" },
};
function currentStyle() {
  const st = window.__boardStyle;
  return BOARD_STYLES[st] ? st : "wood";
}

// ---------------------------------------------------------------------------
// Reine Helfer (ohne DOM/three, testbar)
// ---------------------------------------------------------------------------
const FILES = "abcdefgh";

export function keyToFR(key) {
  return [FILES.indexOf(key[0]), Number(key[1]) - 1];
}

function sqDist(a, b) {
  const [fa, ra] = keyToFR(a), [fb, rb] = keyToFR(b);
  return Math.hypot(fa - fb, ra - rb);
}

// prev/next: Map<key, {role, color}>. Ergebnis analog zu Chessgrounds anim-Plan.
export function planMoves(prev, next) {
  const keep = [], leaving = [], arriving = [];
  for (const [k, p] of prev) {
    const n = next.get(k);
    if (n && n.role === p.role && n.color === p.color) keep.push(k);
    else leaving.push(k);
  }
  for (const [k, n] of next) {
    const p = prev.get(k);
    if (!(p && p.role === n.role && p.color === n.color)) arriving.push(k);
  }
  const pairs = [];
  for (const to of arriving) {
    const n = next.get(to);
    for (const from of leaving) {
      const p = prev.get(from);
      if (p.role === n.role && p.color === n.color) pairs.push([sqDist(from, to), from, to]);
    }
  }
  pairs.sort((x, y) => x[0] - y[0]);
  const usedFrom = new Set(), usedTo = new Set(), moves = [];
  for (const [, from, to] of pairs) {
    if (usedFrom.has(from) || usedTo.has(to)) continue;
    usedFrom.add(from); usedTo.add(to);
    moves.push([from, to]);
  }
  return {
    keep,
    moves,
    removed: leaving.filter(k => !usedFrom.has(k)),
    added: arriving.filter(k => !usedTo.has(k)),
  };
}

const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutBack = t => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------------------
// Figuren-Geometrie (rein, ohne three.js) – wird in board3d.js eingefuegt
// Feld = 1 Einheit. Profile: Radius x, Hoehe y. Befehle:
//   ["M",x,y] ["L",x,y] ["Q",cx,cy,x,y] ["C",c1x,c1y,c2x,c2y,x,y] ["A",cx,cy,r,grad0,grad1]
// ---------------------------------------------------------------------------
export function samplePath(cmds, quality) {
  const q = quality || 1;
  const out = [];
  let cx = 0, cy = 0;
  const push = (x, y) => {
    const l = out[out.length - 1];
    if (!l || Math.abs(l[0] - x) > 1e-7 || Math.abs(l[1] - y) > 1e-7) out.push([x, y]);
  };
  for (const c of cmds) {
    const k = c[0];
    if (k === "M" || k === "L") { push(c[1], c[2]); cx = c[1]; cy = c[2]; }
    else if (k === "Q") {
      const n = Math.max(4, Math.round(10 * q));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        push(u * u * cx + 2 * u * t * c[1] + t * t * c[3], u * u * cy + 2 * u * t * c[2] + t * t * c[4]);
      }
      cx = c[3]; cy = c[4];
    } else if (k === "C") {
      const n = Math.max(6, Math.round(14 * q));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        push(u * u * u * cx + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5],
             u * u * u * cy + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6]);
      }
      cx = c[5]; cy = c[6];
    } else if (k === "A") {
      const [, ax, ay, r, d0, d1] = c;
      const n = Math.max(3, Math.ceil(Math.abs(d1 - d0) / 9 * q));
      for (let i = 0; i <= n; i++) {
        const a = (d0 + (d1 - d0) * (i / n)) * Math.PI / 180;
        push(Math.max(0, ax + r * Math.cos(a)), ay + r * Math.sin(a));
      }
      const l = out[out.length - 1]; cx = l[0]; cy = l[1];
    }
  }
  return out;
}

// Drehkoerper mit sauberen Normalen: an Knicken (> sharpDeg) werden Ringe
// verdoppelt, damit Kanten hart und Rundungen weich schattiert werden.
export function latheArrays(pts, seg, phi0, phiLen, sharpDeg) {
  seg = seg || 48; phi0 = phi0 || 0; phiLen = phiLen == null ? Math.PI * 2 : phiLen;
  const sharp = Math.cos(((sharpDeg == null ? 32 : sharpDeg) * Math.PI) / 180);
  const n = pts.length;
  const segN = [];                         // Normalen der Profilsegmente (nach aussen)
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1];
    const l = Math.hypot(dx, dy) || 1;
    segN.push([dy / l, -dx / l]);
  }
  // Profil-Vertices (ggf. doppelt an Knicken)
  const pv = [];                           // {x, y, nx, ny, s, brk}
  let len = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const a = i > 0 ? segN[i - 1] : null, b = i < n - 1 ? segN[i] : null;
    if (a && b && a[0] * b[0] + a[1] * b[1] < sharp) {
      pv.push({ x: pts[i][0], y: pts[i][1], nx: a[0], ny: a[1], s: len, brk: true });
      pv.push({ x: pts[i][0], y: pts[i][1], nx: b[0], ny: b[1], s: len, brk: false });
    } else {
      let nx = (a ? a[0] : 0) + (b ? b[0] : 0), ny = (a ? a[1] : 0) + (b ? b[1] : 0);
      const l = Math.hypot(nx, ny) || 1;
      pv.push({ x: pts[i][0], y: pts[i][1], nx: nx / l, ny: ny / l, s: len, brk: false });
    }
  }
  const total = len || 1;
  const pos = [], nor = [], uv = [], idx = [];
  for (let j = 0; j <= seg; j++) {
    const phi = phi0 + phiLen * (j / seg), sn = Math.sin(phi), cs = Math.cos(phi);
    for (const v of pv) {
      pos.push(v.x * sn, v.y, v.x * cs);
      nor.push(v.nx * sn, v.ny, v.nx * cs);
      uv.push(j / seg, v.s / total);
    }
  }
  const m = pv.length;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < m - 1; i++) {
      if (pv[i].brk) continue;              // Doppelring an einer Kante: kein Dreieck
      const a = j * m + i, b = j * m + i + 1, c = (j + 1) * m + i + 1, d = (j + 1) * m + i;
      idx.push(a, d, b, b, d, c);
    }
  }
  const arr = { position: pos, normal: nor, uv, index: idx };
  if (phiLen < Math.PI * 2 - 1e-6) {       // Stirnflaechen bei Teil-Drehkoerpern (Zinnen)
    capLathe(arr, pts, phi0, -1);
    capLathe(arr, pts, phi0 + phiLen, 1);
  }
  return arr;
}

function capLathe(arr, pts, phi, dir) {
  const sn = Math.sin(phi), cs = Math.cos(phi);
  const nx = cs * dir, nz = -sn * dir;     // Tangente d/dphi = (cos, 0, -sin)
  let mx = 0, my = 0;
  for (const p of pts) { mx += p[0]; my += p[1]; }
  mx /= pts.length; my /= pts.length;
  const base = arr.position.length / 3;
  arr.position.push(mx * sn, my, mx * cs); arr.normal.push(nx, 0, nz); arr.uv.push(0.5, 0.5);
  for (const p of pts) {
    arr.position.push(p[0] * sn, p[1], p[0] * cs); arr.normal.push(nx, 0, nz); arr.uv.push(0, 0);
  }
  const k = pts.length;
  for (let i = 0; i < k; i++) {
    const a = base + 1 + i, b = base + 1 + ((i + 1) % k);
    if (dir > 0) arr.index.push(base, b, a); else arr.index.push(base, a, b);
  }
}

export function mergeArrays(list) {
  const out = { position: [], normal: [], uv: [], index: [] };
  for (const a of list) {
    const off = out.position.length / 3;
    out.position.push(...a.position); out.normal.push(...a.normal); out.uv.push(...a.uv);
    for (const i of a.index) out.index.push(i + off);
  }
  return out;
}

// Laeuferkerbe: Vertices nahe einer schraegen Ebene nach innen druecken
// (nur auf der Vorderseite) und Farbe abdunkeln -> eingeschnittene Kerbe.
export function grooveArrays(arr, opt) {
  const { y0, tilt, width, depth, side } = opt;
  const t = (tilt * Math.PI) / 180;
  const nY = Math.cos(t), nS = Math.sin(t);          // Ebenennormale in (Seite, y)
  const [sx, sz] = side;                             // Richtung der Kerbe (Einheitsvektor xz)
  const col = [];
  const P = arr.position;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    const along = x * sx + z * sz;                   // Lage Richtung Kerbseite
    const d = (y - y0) * nY - along * nS;
    let k = 0;
    if (Math.abs(d) < width && along > -0.03) {
      const f = 1 - Math.abs(d) / width;
      k = f * f * Math.min(1, (along + 0.03) / 0.08);
    }
    const r = Math.hypot(x, z);
    if (k > 0 && r > 1e-6) {
      const s = Math.max(0, r - depth * k) / r;
      P[i] = x * s; P[i + 2] = z * s;
    }
    const c = 1 - 0.55 * k;
    col.push(c, c, c);
  }
  arr.color = col;
  arr.smooth = true;                                 // Normalen neu berechnen
  return arr;
}

// --- Profile (Staunton) ----------------------------------------------------
function base(r) {
  return [
    ["M", 0, 0], ["L", r, 0], ["L", r, 0.028],
    ["Q", r + 0.012, 0.05, r - 0.022, 0.066],                 // Fussrand gerundet
    ["L", r - 0.035, 0.074],
    ["Q", r - 0.012, 0.09, r - 0.045, 0.112],                 // Wulst
    ["Q", r - 0.07, 0.128, r - 0.11, 0.142],                  // Kehle
  ];
}

export const PROFILES = {
  pawn: [...base(0.29),
    ["Q", 0.15, 0.17, 0.125, 0.25], ["Q", 0.105, 0.32, 0.098, 0.37],
    ["L", 0.172, 0.392], ["Q", 0.19, 0.402, 0.172, 0.418], ["L", 0.095, 0.432],
    ["A", 0, 0.553, 0.135, -60, 90]],
  rook: [...base(0.34),
    ["Q", 0.215, 0.175, 0.2, 0.25],                           // Fuss laeuft aus
    ["L", 0.214, 0.262], ["Q", 0.224, 0.272, 0.212, 0.282],   // feiner Zierring
    ["Q", 0.184, 0.4, 0.194, 0.532],                          // leicht tailliert
    ["L", 0.238, 0.55], ["Q", 0.256, 0.565, 0.238, 0.582], ["L", 0.204, 0.592],   // Kragen
    ["Q", 0.214, 0.632, 0.27, 0.654],                         // Kelch
    ["L", 0.284, 0.664], ["L", 0.284, 0.682], ["L", 0.276, 0.688],  // Gesims
    ["L", 0.276, 0.722], ["L", 0.212, 0.722], ["L", 0.212, 0.68], ["L", 0, 0.68]],
  bishop: [...base(0.325),
    ["Q", 0.19, 0.18, 0.165, 0.26], ["Q", 0.12, 0.42, 0.11, 0.55],
    ["L", 0.195, 0.574], ["Q", 0.214, 0.588, 0.195, 0.604], ["L", 0.125, 0.616],
    ["L", 0.172, 0.632], ["Q", 0.186, 0.642, 0.168, 0.654], ["L", 0.105, 0.664]],
  bishopMitre: [["M", 0, 0.66], ["L", 0.105, 0.664],
    ["C", 0.2, 0.7, 0.19, 0.83, 0.105, 0.905], ["Q", 0.07, 0.935, 0.034, 0.944],
    ["A", 0, 0.974, 0.04, -50, 90]],
  queen: [...base(0.36),
    ["Q", 0.21, 0.19, 0.185, 0.27], ["Q", 0.13, 0.48, 0.12, 0.64],
    ["L", 0.21, 0.666], ["Q", 0.228, 0.68, 0.21, 0.696], ["L", 0.135, 0.708],
    ["L", 0.185, 0.722], ["Q", 0.2, 0.732, 0.18, 0.744], ["L", 0.12, 0.754],
    ["C", 0.155, 0.84, 0.225, 0.93, 0.243, 0.978], ["L", 0.222, 0.99],
    ["Q", 0.15, 0.99, 0.115, 1.025], ["Q", 0.08, 1.055, 0.04, 1.062],
    ["A", 0, 1.112, 0.055, -65, 90]],
  king: [...base(0.37),
    ["Q", 0.215, 0.19, 0.19, 0.28], ["Q", 0.14, 0.5, 0.128, 0.69],
    ["L", 0.22, 0.716], ["Q", 0.238, 0.73, 0.22, 0.746], ["L", 0.14, 0.758],
    ["L", 0.195, 0.772], ["Q", 0.21, 0.782, 0.19, 0.794], ["L", 0.128, 0.804],
    ["C", 0.16, 0.9, 0.222, 0.985, 0.228, 1.03], ["L", 0.206, 1.044],
    ["Q", 0.14, 1.055, 0.1, 1.085], ["Q", 0.07, 1.104, 0.052, 1.108],
    ["L", 0.052, 1.13], ["L", 0, 1.13]],
  knightBase: [...base(0.34),
    ["Q", 0.19, 0.16, 0.175, 0.19],                           // Taille
    ["L", 0.2, 0.2], ["Q", 0.218, 0.212, 0.2, 0.226],          // Kragenring
    ["L", 0.17, 0.236], ["L", 0, 0.236]],
};

// Turm-Zinnen: 6 Bloecke als Teil-Drehkoerper, oben gefast
export const MERLON = [["M", 0.212, 0.716], ["L", 0.276, 0.716], ["L", 0.276, 0.806], ["L", 0.264, 0.818],
  ["L", 0.224, 0.818], ["L", 0.212, 0.806], ["L", 0.212, 0.716]];

// Kreuz des Koenigs (Umriss, wird extrudiert)
export const CROSS = [[-0.032, 1.115], [0.032, 1.115], [0.032, 1.22], [0.094, 1.22], [0.094, 1.284],
  [0.032, 1.284], [0.032, 1.355], [-0.032, 1.355], [-0.032, 1.284], [-0.094, 1.284],
  [-0.094, 1.22], [-0.032, 1.22]];

// --- Allgemeine Mesh-Helfer --------------------------------------------------
export function smoothNormals(arr) {
  const P = arr.position, I = arr.index, N = new Array(P.length).fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { N[k] += nx; N[k + 1] += ny; N[k + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
  }
  arr.normal = N;
  return arr;
}

// Geschlossenes Mesh: Dreiecke so drehen, dass sie nach aussen zeigen
export function fixWinding(arr) {
  const P = arr.position, I = arr.index;
  let vol = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
    vol += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1])
         - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c])
         + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  if (vol < 0) for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
  return arr;
}

// Drehen (erst um x, dann um z, Bogenmass) und verschieben
export function transformArrays(arr, rx, rz, tx, ty, tz) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cz = Math.cos(rz), sz = Math.sin(rz);
  for (const key of ["position", "normal"]) {
    const A = arr[key], mv = key === "position";
    for (let i = 0; i < A.length; i += 3) {
      let x = A[i], y = A[i + 1], z = A[i + 2];
      const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
      const x2 = x * cz - y1 * sz, y2 = x * sz + y1 * cz;
      A[i] = x2 + (mv ? tx : 0); A[i + 1] = y2 + (mv ? ty : 0); A[i + 2] = z1 + (mv ? tz : 0);
    }
  }
  return arr;
}

// --- Springer: plastisch modellierter Kopf (Blickrichtung +x) ---------------
// Seitenumriss als Ruecken- und Vorderkante ueber der Hoehe; je Hoehenscheibe
// ein ovaler Querschnitt, dessen Breite zum Maul hin abnimmt.
// v150: Umriss nach dem Vorbild eines klassischen Staunton-Springers (Poly Haven
// "chess_set", CC0, als Massvorlage): aufrechter, gewoelbter Hals, schlanker
// Kopf mit langem, schraeg abfallendem Gesicht, flacher Kehle statt Haken-Kinn,
// Kopf oben fast so breit wie unten, Ohren weiter auseinander.
const KN_BACK = [["M", -0.168, 0.235], ["C", -0.215, 0.33, -0.285, 0.45, -0.27, 0.58],
  ["C", -0.255, 0.72, -0.16, 0.86, -0.03, 0.9]];
const KN_FRONT = [["M", 0.178, 0.235], ["Q", 0.225, 0.29, 0.2, 0.37],      // Brust
  ["Q", 0.165, 0.44, 0.125, 0.48],                                          // Kehle
  ["Q", 0.14, 0.5, 0.22, 0.507],                                            // Unterkiefer
  ["Q", 0.29, 0.515, 0.305, 0.56],                                          // Kinn -> Maul
  ["Q", 0.318, 0.6, 0.292, 0.626],                                          // Nase
  ["L", 0.205, 0.745], ["L", 0.13, 0.85],                                   // gerade Stirn
  ["Q", 0.095, 0.897, 0.03, 0.9]];                                          // Schopf
const KN_Y0 = 0.235, KN_Y1 = 0.9;
const KN_W = [[0.235, 0.15], [0.3, 0.165], [0.4, 0.163], [0.5, 0.148], [0.6, 0.134],
  [0.7, 0.128], [0.8, 0.118], [0.86, 0.1], [0.9, 0.06]];
// Augen und Nuestern (Seitenansicht x, y) - fuer beide Saetze
export const KN_EYE = [0.135, 0.725], KN_NOSTRIL = [0.278, 0.572];
const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

function xAtY(poly, y) {
  for (let i = 1; i < poly.length; i++) {
    if (y <= poly[i][1]) {
      const a = poly[i - 1], b = poly[i], d = b[1] - a[1];
      return d < 1e-9 ? b[0] : a[0] + (b[0] - a[0]) * ((y - a[1]) / d);
    }
  }
  return poly[poly.length - 1][0];
}
let knBack = null, knFront = null;
function knSpan(y) {
  if (!knBack) { knBack = samplePath(KN_BACK, 3); knFront = samplePath(KN_FRONT, 3); }
  return [xAtY(knBack, y), xAtY(knFront, y)];
}
function knWidth(x, y) {
  let w = xAtY(KN_W.map(p => [p[1], p[0]]), y);               // Grundbreite ueber der Hoehe
  w *= 1 - 0.5 * sstep(0.05, 0.31, x) * sstep(0.47, 0.53, y);  // Maul schmaler
  w += 0.018 * Math.exp(-((x + 0.03) ** 2 + (y - 0.6) ** 2) / 0.007);    // runde Backe
  w -= 0.012 * Math.exp(-((x - 0.215) ** 2 + (y - 0.6) ** 2) / 0.0014);  // Mulde hinter den Nuestern
  w -= 0.010 * Math.exp(-((x - KN_EYE[0]) ** 2 + (y - KN_EYE[1]) ** 2) / 0.0012);  // Augenhoehle
  w += 0.006 * Math.exp(-((x - KN_EYE[0] + 0.01) ** 2 + (y - KN_EYE[1] - 0.04) ** 2) / 0.0009); // Brauenbogen
  return w;
}
const KN_EXP = 0.62;              // < 1: flachere Seiten, deutlichere Kanten (geschnitzt)
// Oberflaeche des Kopfes: halbe Dicke (z) an der Stelle (x, y)
export function knightSurfaceZ(x, y) {
  const [x0, x1] = knSpan(y), c = (x0 + x1) / 2, a = (x1 - x0) / 2;
  const u = Math.max(-1, Math.min(1, (x - c) / a));
  return knWidth(x, y) * Math.pow(Math.sqrt(1 - u * u), KN_EXP);
}

export function knightHeadArrays(ny, nt) {
  ny = ny || 72; nt = nt || 44;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= ny; j++) {
    const y = KN_Y0 + (KN_Y1 - KN_Y0) * (j / ny);
    const [x0, x1] = knSpan(y), c = (x0 + x1) / 2, a = (x1 - x0) / 2;
    for (let i = 0; i < nt; i++) {
      const th = (i / nt) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
      const x = c + a * cs;
      const z = knWidth(x, y) * Math.sign(sn) * Math.pow(Math.abs(sn), KN_EXP);
      pos.push(x, y, z); uv.push(i / nt, j / ny);
    }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nt; i++) {
    const a = j * nt + i, b = j * nt + (i + 1) % nt, c = (j + 1) * nt + (i + 1) % nt, d = (j + 1) * nt + i;
    idx.push(a, b, c, a, c, d);
  }
  for (const j of [0, ny]) {                               // Deckel unten/oben
    const y = j ? KN_Y1 : KN_Y0, [x0, x1] = knSpan(y), ci = pos.length / 3;
    pos.push((x0 + x1) / 2, y, 0); uv.push(0.5, j ? 1 : 0);
    for (let i = 0; i < nt; i++) {
      const a = j * nt + i, b = j * nt + (i + 1) % nt;
      if (j) idx.push(ci, a, b); else idx.push(ci, b, a);
    }
  }
  return smoothNormals(fixWinding({ position: pos, uv, index: idx }));
}

// Maehne: gezackter Kamm entlang des Nackens bis zum Schopf
export function knightManeArrays() {
  const back = samplePath(KN_BACK, 4);
  const pts = back.filter(p => p[1] >= 0.36 && p[1] <= 0.895);
  let len = 0; const S = [0];
  for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); S.push(len); }
  const inner = [], outer = [];
  const TUFTS = 9;                 // feine Strähnen, kein Zackenkamm
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const nx = -ty, ny = tx;                                // nach aussen (hinten)
    const s = S[i] / len;
    const fade = sstep(0, 0.08, s) * sstep(1, 0.93, s);
    const tuft = Math.pow(Math.abs(Math.sin(s * Math.PI * TUFTS)), 0.6);
    const h = (0.014 + 0.006 * tuft) * fade;
    inner.push([pts[i][0] - nx * 0.03, pts[i][1] - ny * 0.03, 0.05 * (0.4 + 0.6 * fade)]);
    outer.push([pts[i][0] + nx * h, pts[i][1] + ny * h, 0.01]);
  }
  const pos = [], uv = [], idx = [];
  const strip = (A, za, B, zb) => {                         // A[i]/B[i] mit z-Vorzeichen
    const o = pos.length / 3;
    for (let i = 0; i < A.length; i++) {
      pos.push(A[i][0], A[i][1], A[i][2] * za, B[i][0], B[i][1], B[i][2] * zb);
      uv.push(0.9, i / A.length, 1, i / A.length);
    }
    for (let i = 0; i < A.length - 1; i++) {
      const a = o + 2 * i, b = a + 1, c = a + 3, d = a + 2;
      idx.push(a, b, c, a, c, d);
    }
  };
  strip(inner, 1, outer, 1);       // linke Flanke
  strip(outer, 1, outer, -1);      // Kammruecken
  strip(outer, -1, inner, -1);     // rechte Flanke
  strip(inner, -1, inner, 1);      // Innenseite (im Hals verborgen)
  return smoothNormals(fixWinding({ position: pos, uv, index: idx }));
}

// Ohr: spitzer Kegel, leicht nach aussen und vorn geneigt (side = +1 / -1)
export function knightEarArrays(side) {
  const ear = latheArrays(samplePath([["M", 0, 0], ["L", 0.042, 0], ["Q", 0.05, 0.07, 0.004, 0.14], ["L", 0, 0.142]], 2), 20);
  for (let i = 2; i < ear.position.length; i += 3) ear.position[i] *= 0.6;   // Blattform statt Kegel
  return transformArrays(ear, side * 0.32, -0.12, 0.02, 0.855, side * 0.058);
}

// ===========================================================================
// Figurensatz "CleanStaunton": klassischer Holz-Staunton mit schwerem Fuss,
// Glockenprofil, schlankem Schaft und breitem Kragen.
// ===========================================================================
function cbase(r, k, rs) {
  const h = (y) => y * k;
  return [["M", 0, 0], ["L", r - 0.015, 0], ["Q", r, 0, r, h(0.02)], ["L", r, h(0.078)],
    ["Q", r, h(0.1), r - 0.028, h(0.104)], ["L", r - 0.05, h(0.108)], ["L", r - 0.05, h(0.122)],
    ["C", r - 0.045, h(0.2), rs + 0.07, h(0.25), rs + 0.022, h(0.285)],            // Glocke
    ["L", rs + 0.035, h(0.293)], ["Q", rs + 0.05, h(0.306), rs + 0.035, h(0.319)], ["L", rs, h(0.327)]];
}
function ccollar(y, rn, rc) {
  return [["L", rn + 0.03, y + 0.012], ["Q", rn + 0.045, y + 0.022, rn + 0.03, y + 0.033], ["L", rn + 0.012, y + 0.038],
    ["Q", rn + 0.03, y + 0.05, rc, y + 0.062], ["Q", rc + 0.02, y + 0.074, rc, y + 0.087], ["L", rn + 0.035, y + 0.098],
    ["L", rn + 0.045, y + 0.108], ["Q", rn + 0.056, y + 0.118, rn + 0.043, y + 0.128], ["L", rn + 0.012, y + 0.134]];
}

export const CLEAN = {
  baseR: { pawn: 0.285, rook: 0.32, knight: 0.315, bishop: 0.31, queen: 0.345, king: 0.365 },
  pawn: [...cbase(0.285, 0.8, 0.1), ["Q", 0.085, 0.33, 0.08, 0.4],
    ["L", 0.165, 0.425], ["Q", 0.187, 0.437, 0.165, 0.45], ["L", 0.09, 0.462],
    ["A", 0, 0.585, 0.14, -62, 90]],
  rook: [...cbase(0.32, 0.9, 0.19), ["L", 0.172, 0.6],
    ["L", 0.205, 0.612], ["Q", 0.221, 0.625, 0.205, 0.638], ["L", 0.178, 0.646],
    ["Q", 0.19, 0.69, 0.24, 0.708], ["L", 0.248, 0.716], ["L", 0.248, 0.775],
    ["L", 0.186, 0.775], ["L", 0.186, 0.735], ["L", 0, 0.735]],
  merlon: [["M", 0.186, 0.77], ["L", 0.248, 0.77], ["L", 0.248, 0.848], ["L", 0.24, 0.856],
    ["L", 0.194, 0.856], ["L", 0.186, 0.848], ["L", 0.186, 0.77]],
  bishop: [...cbase(0.31, 0.9, 0.105), ["Q", 0.075, 0.4, 0.072, 0.58], ...ccollar(0.58, 0.072, 0.165)],
  bishopMitre: [["M", 0, 0.71], ["L", 0.084, 0.714], ["C", 0.178, 0.76, 0.172, 0.9, 0.085, 0.99],
    ["Q", 0.055, 1.02, 0.03, 1.03], ["A", 0, 1.062, 0.04, -50, 90]],
  queen: [...cbase(0.345, 0.95, 0.12), ["Q", 0.085, 0.42, 0.082, 0.7], ...ccollar(0.7, 0.082, 0.185),
    ["C", 0.105, 0.9, 0.175, 0.99, 0.2, 1.06], ["L", 0.205, 1.075], ["L", 0.188, 1.078],
    ["Q", 0.17, 1.04, 0.14, 1.03], ["Q", 0.09, 1.06, 0.05, 1.085], ["A", 0, 1.125, 0.05, -55, 90]],
  king: [...cbase(0.365, 1, 0.13), ["Q", 0.09, 0.45, 0.088, 0.8], ...ccollar(0.8, 0.088, 0.2),
    ["C", 0.11, 1.0, 0.19, 1.1, 0.212, 1.19], ["Q", 0.22, 1.205, 0.203, 1.212],
    ["Q", 0.12, 1.238, 0.07, 1.262], ["L", 0.05, 1.27], ["L", 0.05, 1.283],
    ["Q", 0.075, 1.295, 0.05, 1.31], ["L", 0, 1.312]],
  knightBase: [["M", 0, 0], ["L", 0.3, 0], ["Q", 0.315, 0, 0.315, 0.02], ["L", 0.315, 0.078],
    ["Q", 0.315, 0.1, 0.287, 0.104], ["L", 0.265, 0.108], ["L", 0.265, 0.122],
    ["C", 0.25, 0.17, 0.19, 0.19, 0.18, 0.212],               // Taille
    ["L", 0.205, 0.222], ["Q", 0.222, 0.234, 0.205, 0.246], ["L", 0.175, 0.254], ["L", 0, 0.254]],
  // Tatzenkreuz (Umriss, sternfoermig um die Mitte)
  cross: [[-0.03, 1.3], [0.03, 1.3], [0.017, 1.375], [0.08, 1.355], [0.08, 1.425], [0.017, 1.405],
    [0.042, 1.472], [-0.042, 1.472], [-0.017, 1.405], [-0.08, 1.425], [-0.08, 1.355], [-0.017, 1.375]],
  crossCenter: [0, 1.39],
  knightScale: 1.08, knightY: 0.252,
};

// Flaches Prisma aus einem um "center" sternfoermigen Umriss (harte Kanten)
export function prismArrays(poly, center, depth) {
  const pos = [], nor = [], uv = [], idx = [], h = depth / 2, n = poly.length;
  const tri = (a, b, c, nx, ny, nz) => {
    const o = pos.length / 3;
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) { nor.push(nx, ny, nz); uv.push(0.5, 0.5); }
    idx.push(o, o + 1, o + 2);
  };
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    tri([center[0], center[1], h], [p[0], p[1], h], [q[0], q[1], h], 0, 0, 1);
    tri([center[0], center[1], -h], [q[0], q[1], -h], [p[0], p[1], -h], 0, 0, -1);
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    const nx = dy / l, ny = -dx / l;
    tri([p[0], p[1], h], [p[0], p[1], -h], [q[0], q[1], -h], nx, ny, 0);
    tri([p[0], p[1], h], [q[0], q[1], -h], [q[0], q[1], h], nx, ny, 0);
  }
  return { position: pos, normal: nor, uv, index: idx };
}

// Kronenzacken der Dame: Rand des Kelchs wellenfoermig anheben
export function scallopArrays(arr, n, amp, y0, y1, r0) {
  const P = arr.position;
  for (let i = 0; i < P.length; i += 3) {
    const r = Math.hypot(P[i], P[i + 2]);
    const w = sstep(y0, y1, P[i + 1]) * sstep(r0 - 0.03, r0, r);
    if (w > 0) {
      const c = Math.cos(n * Math.atan2(P[i], P[i + 2]));
      P[i + 1] += w * amp * c;
      const s = 1 + w * 0.06 * c;                          // Zacken leicht nach aussen
      P[i] *= s; P[i + 2] *= s;
    }
  }
  return smoothNormals(arr);
}

export function scaleArrays(arr, s, y0, yNew) {
  const P = arr.position;
  for (let i = 0; i < P.length; i += 3) { P[i] *= s; P[i + 1] = yNew + (P[i + 1] - y0) * s; P[i + 2] *= s; }
  return arr;
}

// ===========================================================================
// Einzeldatei-Saetze (set.glb / set.gltf): Figuren im Modell erkennen.
// Rein (ohne three.js). Eingabe je "Einheit" (eine Figur aus 1..n Meshes):
//   { names: [..klein..], mats: [..klein..], lum, cx, cz, h, wx, wz, verts }
// ===========================================================================
export const ROLE_WORDS = {
  king: ["king", "koenig", "könig", "konig"],
  queen: ["queen", "dame", "regina", "reine", "dama"],
  rook: ["rook", "turm", "castle", "tower", "torre"],
  bishop: ["bishop", "laeufer", "läufer", "laufer", "alfil", "alfiere"],
  knight: ["knight", "springer", "horse", "pferd", "caballo", "cavallo", "cavalier"],
  pawn: ["pawn", "bauer", "peon", "peón", "pedone"],
};
const WHITE_WORDS = ["white", "weiss", "weiß", "light", "ivory", "blanc", "bianco", "blanco", "hell"];
const BLACK_WORDS = ["black", "schwarz", "dark", "ebony", "noir", "nero", "negro", "dunkel"];
const SKIP_WORDS = ["board", "brett", "table", "tisch", "ground", "floor", "clock", "uhr", "plane", "frame", "square", "feld"];

export function roleFromNames(names, custom) {
  for (const n of names) {
    for (const role of Object.keys(ROLE_WORDS)) {
      const words = custom && custom[role] ? [String(custom[role]).toLowerCase()] : ROLE_WORDS[role];
      if (words.some((w) => n.includes(w))) return role;
    }
  }
  return null;
}

function colorFromWords(list) {
  for (const n of list) {
    // Einzelbuchstaben w/b nur zusammen mit einem Figurennamen ("pawn_w_1")
    const tok = n.split(/[^a-zäöüß]+/), named = !!roleFromNames([n]);
    if (WHITE_WORDS.some((w) => n.includes(w)) || (named && tok.includes("w"))) return "white";
    if (BLACK_WORDS.some((w) => n.includes(w)) || (named && tok.includes("b"))) return "black";
  }
  return null;
}

export function isSkipName(names) {
  return names.some((n) => SKIP_WORDS.some((w) => n.includes(w)));
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// Gleich aussehende Figuren (gleiche Hoehe/Breite/Vertexzahl) zusammenfassen
function signatureGroups(units, idxs) {
  const groups = [];
  for (const i of idxs) {
    const u = units[i];
    const g = groups.find((gr) => {
      const v = units[gr[0]];
      return Math.abs(v.h - u.h) <= 0.02 * Math.max(v.h, u.h) &&
             Math.abs(Math.max(v.wx, v.wz) - Math.max(u.wx, u.wz)) <= 0.04 * Math.max(v.wx, v.wz, u.wx, u.wz) &&
             (!v.verts || !u.verts || v.verts === u.verts);
    });
    if (g) g.push(i); else groups.push([i]);
  }
  return groups;
}

const asym = (u) => Math.abs(u.wx - u.wz) / Math.max(u.wx, u.wz, 1e-9);

// Sechs Gruppen (eine je Figurentyp) per Form zuordnen
function rolesByShape(units, groups) {
  if (groups.length !== 6) return null;
  const rep = (g) => units[g[0]];
  const byH = [...groups].sort((a, b) => rep(b).h - rep(a).h);
  const out = {};
  out.king = byH[0]; out.queen = byH[1];
  const rest = byH.slice(2);
  // Bauer: am haeufigsten, bei Gleichstand der kleinste
  rest.sort((a, b) => b.length - a.length || rep(a).h - rep(b).h);
  if (rest[0].length > rest[1].length) out.pawn = rest.shift();
  else { rest.sort((a, b) => rep(a).h - rep(b).h); out.pawn = rest.shift(); }
  rest.sort((a, b) => asym(rep(b)) - asym(rep(a)));
  if (asym(rep(rest[0])) - asym(rep(rest[1])) > 0.05) {
    out.knight = rest.shift();                 // Springer = deutlich unsymmetrisch
    rest.sort((a, b) => rep(b).h - rep(a).h);
    out.bishop = rest[0]; out.rook = rest[1];
  } else {                                     // nicht erkennbar: Staunton-Hoehen Laeufer > Springer > Turm
    rest.sort((a, b) => rep(b).h - rep(a).h);
    out.bishop = rest[0]; out.knight = rest[1]; out.rook = rest[2];
  }
  return out;
}

export function classifyUnits(units, opt) {
  opt = opt || {};
  // 1) Brett & Co. aussortieren: benanntes Zubehoer, flache Teile (Felder, Rahmen),
  //    dann alles, was viel breiter ist als eine typische Figur
  const foot = units.map((u) => Math.max(u.wx, u.wz));
  const cand = [];
  units.forEach((u, i) => {
    if (isSkipName(u.names) && !roleFromNames(u.names, opt.names)) return;
    if (!(u.h > 0) || u.h < 0.5 * foot[i]) return;
    cand.push(i);
  });
  const med = median(cand.map((i) => foot[i]));
  const live = cand.filter((i) => !(cand.length > 2 && foot[i] > 3 * med));
  // 2) Farbe: Namen/Materialnamen, sonst Helligkeit, sonst Brettseite
  const color = {};
  for (const i of live) color[i] = colorFromWords(units[i].names) || colorFromWords(units[i].mats);
  const unknown = live.filter((i) => !color[i]);
  if (unknown.length) {
    const lums = unknown.map((i) => units[i].lum).filter((x) => x != null);
    if (lums.length >= 2 && Math.max(...lums) - Math.min(...lums) > 0.25) {
      const mid = (Math.max(...lums) + Math.min(...lums)) / 2;
      for (const i of unknown) if (units[i].lum != null) color[i] = units[i].lum >= mid ? "white" : "black";
    }
  }
  // 3) Rolle: Namen
  const role = {};
  for (const i of live) role[i] = roleFromNames(units[i].names, opt.names);
  // 4) Rolle per Form fuer den Rest (je Farbe, sonst gemeinsam)
  const todo = live.filter((i) => !role[i]);
  if (todo.length) {
    const buckets = {};
    for (const i of todo) (buckets[color[i] || "any"] = buckets[color[i] || "any"] || []).push(i);
    let ok = true;
    for (const idxs of Object.values(buckets)) {
      const res = rolesByShape(units, signatureGroups(units, idxs));
      if (!res) { ok = false; continue; }
      for (const [r, g] of Object.entries(res)) for (const i of g) role[i] = r;
    }
    if (!ok) {                                   // getrennt nicht eindeutig -> alle zusammen
      const res = rolesByShape(units, signatureGroups(units, todo));
      if (res) for (const [r, g] of Object.entries(res)) for (const i of g) role[i] = r;
    }
  }
  // 5) Seiten: wo stehen Weiss und Schwarz? -> Blickrichtung
  const cen = (c) => {
    const l = live.filter((i) => color[i] === c);
    if (!l.length) return null;
    return [l.reduce((s, i) => s + units[i].cx, 0) / l.length, l.reduce((s, i) => s + units[i].cz, 0) / l.length];
  };
  let cw = cen("white"), cb = cen("black"), forward = null;
  if (!cw && !cb && live.length >= 16) {          // keine Farbinfo: Bauernreihen trennen
    const pawns = live.filter((i) => role[i] === "pawn");
    if (pawns.length >= 4) {
      const xs = pawns.map((i) => units[i].cx), zs = pawns.map((i) => units[i].cz);
      const axisZ = (Math.max(...zs) - Math.min(...zs)) > (Math.max(...xs) - Math.min(...xs));
      // Reihen liegen quer zur Trennachse
      const key = (i) => (axisZ ? units[i].cx : units[i].cz);
      const mid = (Math.max(...live.map(key)) + Math.min(...live.map(key))) / 2;
      for (const i of live) color[i] = key(i) < mid ? "white" : "black";
      cw = cen("white"); cb = cen("black");
    }
  }
  if (cw && cb) {
    const dx = cb[0] - cw[0], dz = cb[1] - cw[1], l = Math.hypot(dx, dz);
    if (l > 1e-6 && l > 0.5 * med) forward = [dx / l, dz / l];
  }
  // 6) Vorlagen waehlen: je Rolle/Farbe die erste passende Einheit
  const roles = {};
  for (const r of Object.keys(ROLE_WORDS)) {
    const of = (c) => live.find((i) => role[i] === r && color[i] === c);
    const any = live.find((i) => role[i] === r);
    const w = of("white"), b = of("black");
    if (any === undefined) continue;
    roles[r] = { white: w !== undefined ? w : (b === undefined ? any : undefined), black: b };
  }
  const missing = Object.keys(ROLE_WORDS).filter((r) => !roles[r]);
  return { roles, forward, missing, color, role };
}

// ---------------------------------------------------------------------------
// Laufzeit-Zustand (alle Deklarationen VOR boot() -> keine TDZ-Fallen)
// ---------------------------------------------------------------------------
let T = null;                  // three.js-Namespace
let loading = null;
let loadFailed = false;
let active = false;            // Nutzerwunsch 3D
let shown = false;             // 3D tatsaechlich sichtbar (nicht im Trainermodus)
let boardTexKey = null;
const glyphTex = {};
let ground = null, wrap = null;
let layer = null, canvas = null, tools = null, btnToggle = null, btnReset = null;
let renderer = null, scene = null, camera = null;
let boardTex = null, boardTexCanvas = null;
let pieceRoot = null, hlRoot = null, shapeRoot = null, fxRoot = null;
let fx = [];                   // kurze Effekte (Staubring, Splitter, Matt-Puls)
let idleOn = false;            // dezente Ruhe-Animation (Einstellung)
let lastPawnDiag = null;       // fuer zweistufiges En passant
let shake = null;              // (nicht mehr benutzt: Kamera-Beben entfernt)
// Eigene Zuege (Klick/Ziehen am 3D-Brett) werden kurz zurueckgehalten: die App
// prueft den Zug erst einen Takt spaeter und setzt einen falschen Zug sofort
// zurueck. So spielt ein Fehlzug weder Lauf- noch Schlaganimation ab.
let pendingUser = 0;           // Zeitpunkt (Echtzeit) der letzten eigenen Zugeingabe
const USER_HOLD = 90;          // ms
try { idleOn = localStorage.getItem("b3dIdle") === "1"; } catch (e) { /* */ }
let MAT = null, HL = null, curSet = null;
let objs = new Map();          // key -> PieceObj
let dying = [];                // ausblendende Figuren
let lastPiecesSig = null, lastOverlaySig = null;
let hoverKey = null;
let drag = null;               // {obj, key, x0, y0, moved, pendingDeselect, pointerId}
let drawing = null;            // Rechtsklick-Zeichnen: {orig, dest, brush, pointerId}
let hint = null;
let frameMesh = null, styleKey = null;
let orbit = null;              // {x, y, pointerId}
const view = { az: 0, azTarget: 0, azOffset: 0, polar: DEFAULT_POLAR, zoom: 1 };

// ---------------------------------------------------------------------------
// 3D-Umgebung (v3D): Aus | Minimal | Klassisch | Geist. Der Code liegt in
// board3d_scene.js und wird erst geladen, wenn eine Umgebung gewaehlt ist.
// Wahl in "Darstellung & Ton" unter "3D-Ansicht"; wie man spaeter zwischen
// normalem 3D und 3D mit Raum wechselt, ist noch offen (nur diese Stelle anpassen).
// ---------------------------------------------------------------------------
const LS_SCENE = "b3d.scene", SCENE_MODES = ["aus", "minimal", "klassisch", "geist"];
let scenery = null, sceneryLoading = null, sceneMode = readSceneMode(), baseParts = null, sceneToken = 0;
let zoomCache = { key: "", z: 1 };
function readSceneMode() {
  try { const m = localStorage.getItem(LS_SCENE); return SCENE_MODES.includes(m) ? m : "aus"; } catch (e) { return "aus"; }
}
function readFlag(k, def) { try { const v = localStorage.getItem(k); return v === null ? def : v === "1"; } catch (e) { return def; } }
// Lampe (22.12.): Knopf links neben dem Zahnrad. Aus = gleichmaessiges Licht ohne Schatten, Glanzlichter und
// Spiegelungen. Die Werte werden nur fuer das Zeichnen eines Bildes umgestellt und sofort zurueckgesetzt,
// damit die Umgebungen (board3d_scene.js) immer ihre echten Werte sehen.
let flat = readFlag("b3d.flat", false), flatLight = null, flatList = [], flatVals = [], flatEnv = 1, flatScan = -1e9, lampBtn = null;
function flatBegin(now) {
  if (!flat) return false;
  if (!flatLight) { flatLight = new T.HemisphereLight(0xffffff, 0x9d978f, 1); flatLight.visible = false; scene.add(flatLight); }
  if (now - flatScan > 700) { flatScan = now; flatList = []; scene.traverse((o) => { if (o.isLight && o !== flatLight) flatList.push(o); }); }
  flatVals = flatList.map((l) => l.intensity);
  for (const l of flatList) l.intensity = 0;
  flatEnv = scene.environmentIntensity; scene.environmentIntensity = 0;
  flatLight.intensity = renderer.toneMapping === T.ACESFilmicToneMapping ? FLAT_ACES : FLAT_STD;
  flatLight.visible = true;
  return true;
}
function flatEnd() {
  flatList.forEach((l, i) => { l.intensity = flatVals[i]; });
  scene.environmentIntensity = flatEnv;
  flatLight.visible = false;
}
const FLAT_STD = 3.1, FLAT_ACES = 3.8;
function syncLamp() {
  if (!lampBtn) return;
  lampBtn.hidden = !shown;
  lampBtn.classList.toggle("off", flat);
  lampBtn.setAttribute("aria-pressed", flat ? "false" : "true");
  lampBtn.title = flat ? "3D-Beleuchtung einschalten" : "3D-Beleuchtung ausschalten (gleichm\u00e4\u00dfiges Licht ohne Schatten)";
}
function setLamp(on) {
  flat = !on;
  try { localStorage.setItem("b3d.flat", flat ? "1" : "0"); } catch (e) { /* egal */ }
  syncLamp();
}
function setupLamp() {
  const gear = document.getElementById("settings-btn");
  if (!gear || lampBtn) return;
  const st = document.createElement("style");
  st.textContent = "#b3d-lamp{display:inline-grid;place-items:center;box-sizing:border-box;flex:none;align-self:flex-end;width:34px!important;min-width:0!important;height:30px!important;padding:0!important;color:var(--brass,#e0a458)}#b3d-lamp[hidden]{display:none}" +
    ".b3d-lamp-tool{justify-content:flex-end;flex:none;min-width:0!important;width:auto!important}.b3d-lamp-tool:has(#b3d-lamp[hidden]){display:none}" +
    "#b3d-lamp svg{width:16px;height:16px;display:block}#b3d-lamp.off{color:var(--muted,#8a97a6)}#b3d-lamp.off .ray{display:none}";
  document.head.appendChild(st);
  lampBtn = document.createElement("button");
  lampBtn.type = "button"; lampBtn.id = "b3d-lamp"; lampBtn.className = gear.className;
  lampBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M9.5 19h5M10.5 22h3M9 16c0-1-.5-1.7-1.2-2.4a5.6 5.6 0 1 1 8.4 0C15.5 14.3 15 15 15 16z"/><path class="ray" d="M12 1.2v1.3M4.2 4.2l1 1M19.8 4.2l-1 1M1.8 10.5h1.400M20.8 10.5h1.400"/></svg>';
  lampBtn.addEventListener("click", () => setLamp(flat));
  const tool = gear.closest(".tool"), box = document.createElement("div");   // eigenes Feld links vom Zahnrad
  box.className = "tool b3d-lamp-tool"; box.appendChild(lampBtn);
  if (tool && tool.parentNode) tool.parentNode.insertBefore(box, tool); else gear.parentNode.insertBefore(lampBtn, gear);
  syncLamp();
}
function woodOn() { return !!(scenery && scenery.mode() !== "aus"); }                       // neues Holzbrett sichtbar
function sceneOn() { return woodOn() && scenery.mode() !== "brett"; }                        // ... mit Umgebung
function defaultPolar() { return sceneOn() ? 0.8 : DEFAULT_POLAR; }
function fitMargin() { return sceneOn() ? 0.88 : 0.95; }
async function setScenery(mode) {
  if (!SCENE_MODES.includes(mode)) mode = "aus";
  sceneMode = mode;
  try { localStorage.setItem(LS_SCENE, mode); } catch (e) { /* egal */ }
  syncSceneUi();
  if (!renderer || !T) return mode;                 // wird beim Einschalten von 3D angewendet
  const my = ++sceneToken;
  if (!scenery) {   // auch "Aus" nutzt das neue Brett (ohne Umgebung)
    if (!sceneryLoading) {
      const url = new URL("./board3d_scene.js", import.meta.url).href + new URL(import.meta.url).search;
      sceneryLoading = import(url).then((m) => m.createScenery(T, {
        renderer, scene, canvas, base: baseParts,
        createPiece: (r, c) => createPiece(r, c), setId: () => (curSet ? curSet.id : ""),
        ground: () => ground, style: currentStyle, colors: boardColors,
        url: (p) => new URL("../scene3d/" + p, import.meta.url).href,
      }));
    }
    try { scenery = await sceneryLoading; }
    catch (e) {
      console.error("[board3d] 3D-Umgebung nicht ladbar", e);
      sceneryLoading = null; sceneMode = "aus"; syncSceneUi(e && e.message); return "aus";
    }
    scenery.setPult(readFlag("b3d.pult", true)); scenery.setEvalOn(readFlag("b3d.evalbar", true));
  }
  if (scenery && my === sceneToken) {
    try { await scenery.setMode(mode === "aus" ? "brett" : mode); }
    catch (e) { console.error("[board3d] 3D-Umgebung nicht ladbar", e); await scenery.setMode("aus"); sceneMode = "aus"; syncSceneUi(e && e.message); }
  }
  FIT_PTS = null; fitCache.key = ""; zoomCache.key = "";
  view.polar = defaultPolar(); view.zoom = 1; view.azOffset = 0;
  return sceneMode;
}
// Kleinster Zoom (= naechste Kamera), bei dem Brett und Figuren noch ganz im Bild sind
function minZoom(az, polar, f) {
  if (zoomCache.key === fitCache.key) return zoomCache.z;
  let lo = 0.25, hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    placeCamera(f.d * mid, az, polar, f.tx, f.tz);
    const e = extents(), m = Math.max(-e.x0, e.x1, -e.y0, e.y1);
    if (m > 0.985 || !isFinite(m)) lo = mid; else hi = mid;
  }
  zoomCache = { key: fitCache.key, z: hi };
  return hi;
}
function syncSceneUi(err) {
  const sel = document.getElementById("b3d-scene");
  if (sel && sel.value !== sceneMode) sel.value = sceneMode;
  const note = document.getElementById("b3d-scene-note");
  if (note && err) note.textContent = "Umgebung konnte nicht geladen werden: " + err;
}
// Auswahl in den Einstellungen unter "3D-Ansicht" einhaengen (vorlaeufige Bedienung)
function setupSceneUi() {
  if (document.getElementById("b3d-scene")) return;
  const idle = document.getElementById("b3d-idle"), anchor = idle && idle.closest("label");
  if (!anchor) return;
  const box = document.createElement("div");
  box.id = "b3d-scene-box";
  box.innerHTML = '<label class="field-label" for="b3d-scene" style="margin-top:4px">Umgebung</label>' +
    '<select id="b3d-scene" class="select">' +
    '<option value="aus">Aus \u2013 nur das Brett</option>' +
    '<option value="minimal">Minimal \u2013 Brett, Tisch, Figuren</option>' +
    '<option value="klassisch">Klassisch \u2013 heller Raum mit Tisch und Stuhl</option>' +
    '<option value="geist">Geist \u2013 gem\u00fctliches Zimmer</option></select>' +
    '<label class="gen-check"><input type="checkbox" id="b3d-pult"> Pult mit den Z\u00fcgen neben dem Brett</label>' +
    '<label class="gen-check"><input type="checkbox" id="b3d-evalbar"> Bewertungsbalken nach dem L\u00f6sen (Stockfish)</label>' +
    '<p class="gen-hint" id="b3d-scene-note">Nur in der 3D-Ansicht. Klassisch und Minimal laden beim ersten Mal etwa 4 MB. ' +
    'Das Pult gibt es in Klassisch und Geist, den Balken auch in Minimal; geschlagene Figuren stehen neben dem Brett.</p>';
  anchor.parentNode.insertBefore(box, anchor);
  const sel = box.querySelector("#b3d-scene"), pult = box.querySelector("#b3d-pult"), evb = box.querySelector("#b3d-evalbar");
  sel.value = sceneMode;
  pult.checked = readFlag("b3d.pult", true);
  evb.checked = readFlag("b3d.evalbar", true);
  sel.addEventListener("change", () => setScenery(sel.value));
  pult.addEventListener("change", () => { try { localStorage.setItem("b3d.pult", pult.checked ? "1" : "0"); } catch (e) { /* */ } if (scenery) scenery.setPult(pult.checked); });
  evb.addEventListener("change", () => { try { localStorage.setItem("b3d.evalbar", evb.checked ? "1" : "0"); } catch (e) { /* */ } if (scenery) scenery.setEvalOn(evb.checked); });
}
// Event-Labor: Reiter "3D" (Umgebungen, Pult, Bewertungsbalken)
async function labScene(mode) { if (!active) await setActive(true); return setScenery(mode); }
async function labEval(v) {
  if (!active) await setActive(true);
  if (sceneMode === "aus") await setScenery("klassisch");
  if (scenery) scenery.forceEval(v);
}
function registerLab(tries) {
  const L = window.__eventLab;
  if (!L || !L.add) { if ((tries || 0) < 60) setTimeout(() => registerLab((tries || 0) + 1), 500); return; }
  L.add("3D", "Umgebung: Aus", () => labScene("aus")); L.add("3D", "Lampe an/aus", () => setLamp(flat));
  L.add("3D", "Umgebung: Minimal", () => labScene("minimal"));
  L.add("3D", "Umgebung: Klassisch", () => labScene("klassisch"));
  L.add("3D", "Umgebung: Geist", () => labScene("geist"));
  L.add("3D", "Balken +1,5", () => labEval({ cp: 150 }));
  L.add("3D", "Balken \u22123,0", () => labEval({ cp: -300 }));
  L.add("3D", "Balken Matt in 3", () => labEval({ mate: 3 }));
  L.add("3D", "Balken wieder echt", () => labEval(undefined));
  L.add("3D", "Pult ein/aus", () => { if (!scenery) return; const on = !scenery.pult(); scenery.setPult(on); try { localStorage.setItem("b3d.pult", on ? "1" : "0"); } catch (e) { /* */ } const cb = document.getElementById("b3d-pult"); if (cb) cb.checked = on; });
}

let fitCache = { key: "", d: 14, tx: 0, tz: 0 };
let lastSize = [0, 0, 0];
let lastFrame = 0;
// Animationsuhr: laeuft normal mit, im Testlabor auch in Zeitlupe
let vnow = 0, speed = 1;
const clock = () => vnow || performance.now();
let bodyStatic = true;
let tmpV = null, rayc = null, boardPlane = null, tiltAxis = null;

// ---------------------------------------------------------------------------
// Boot / UI
// ---------------------------------------------------------------------------
function injectCss() {
  const css = `
.b3d-layer{position:absolute;display:none;overflow:hidden;pointer-events:auto}
.b3d-layer canvas{display:block;width:100%;height:100%;touch-action:none;outline:none}
.b3d-tools{position:absolute;z-index:12;display:none;gap:4px}
.b3d-btn{font:600 11px/1 system-ui,sans-serif;padding:5px 7px;border-radius:4px;cursor:pointer;
  border:1px solid rgba(255,255,255,.22);background:rgba(18,18,18,.6);color:#eee;opacity:.55;
  transition:opacity .15s}
.b3d-btn:hover{opacity:1}
.b3d-btn[disabled]{cursor:not-allowed;opacity:.3}
.cg-wrap.b3d-hide>cg-container{visibility:hidden}
.cg-wrap.b3d-hide{box-shadow:none!important;background:transparent!important}
.b3d-hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);z-index:2;pointer-events:none;
  font:500 11.5px/1.3 Inter,system-ui,sans-serif;color:#dfe6ee;background:rgba(14,17,21,.78);
  border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:6px 14px;white-space:nowrap;
  transition:opacity .8s;opacity:1}
.b3d-hint.out{opacity:0}
.b3d-hint b{color:#e0a458;font-weight:600}`;
  const st = document.createElement("style");
  st.id = "b3d-style";
  st.textContent = css;
  document.head.appendChild(st);
}

function buildUi() {
  layer = document.createElement("div");
  layer.className = "b3d-layer";
  canvas = document.createElement("canvas");
  canvas.tabIndex = -1;
  layer.appendChild(canvas);

  tools = document.createElement("div");
  tools.className = "b3d-tools";
  btnReset = document.createElement("button");
  btnReset.className = "b3d-btn";
  btnReset.textContent = "⟲";
  btnReset.title = "Ansicht zurücksetzen\n\nRechte Maustaste auf dem Brett: Pfeil/Kreis zeichnen" +
    " (Umschalt = rot, Alt = blau, beides = gelb)\nNeben dem Brett ziehen oder mittlere Maustaste: drehen\nMausrad: zoomen";
  btnReset.style.display = "none";
  btnToggle = document.createElement("button");
  btnToggle.className = "b3d-btn";
  btnToggle.textContent = "3D";
  btnToggle.title = "3D-Ansicht umschalten";
  tools.append(btnReset, btnToggle);

  // Einhaengen erfolgt in bindGround() direkt hinter das Chessground-Element,
  // damit spaetere Overlays der App (Emotes, Dialoge) weiterhin darueber liegen.
  btnToggle.addEventListener("click", () => setActive(!active));
  btnReset.addEventListener("click", () => {
    view.azOffset = 0; view.polar = defaultPolar(); view.zoom = 1;
  });

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerleave", () => { if (!drag && !orbit) setHover(null); });
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", e => e.preventDefault());

  // Einmaliger Hinweis zur Bedienung (Pfeile vs. Drehen)
  hint = document.createElement("div");
  hint.className = "b3d-hint";
  hint.innerHTML = "<b>Rechtsklick</b> aufs Brett: Pfeile &middot; <b>Neben dem Brett ziehen</b>: drehen &middot; <b>Mausrad</b>: Zoom";
  hint.hidden = true;
  layer.appendChild(hint);
}

function showHintOnce() {
  try { if (localStorage.getItem("b3dHint") === "1") return; localStorage.setItem("b3dHint", "1"); } catch (e) { return; }
  hint.hidden = false;
  setTimeout(() => hint.classList.add("out"), 6500);
  setTimeout(() => { hint.hidden = true; }, 7300);
}

function readStoredMode() {
  try { return localStorage.getItem(LS_KEY) === "3d"; } catch (e) { return false; }
}
function storeMode(on) {
  try { localStorage.setItem(LS_KEY, on ? "3d" : "2d"); } catch (e) { /* egal */ }
}

async function loadThree() {
  if (T) return T;
  if (!loading) {
    loading = (async () => {
      for (const url of THREE_URLS) {
        try {
          const mod = await import(url);
          if (mod && mod.REVISION && mod.WebGLRenderer) return mod;
        } catch (e) {
          console.warn("[board3d] three.js nicht ladbar:", url, e);
        }
      }
      throw new Error("three.js konnte nicht geladen werden");
    })();
  }
  T = await loading;
  return T;
}

async function setActive(on) {
  if (on && !ground) return;
  if (on) {
    btnToggle.disabled = true;
    try {
      await loadThree();
      if (!renderer) initScene();
      await applySet(storedSet());
      if (!woodOn()) await setScenery(sceneMode);   // v3D
    } catch (e) {
      loadFailed = true;
      btnToggle.disabled = true;
      btnToggle.title = "3D nicht verfügbar (three.js nicht geladen)";
      console.error("[board3d]", e);
      return;
    }
    btnToggle.disabled = false;
  }
  active = on;
  storeMode(on);
  btnToggle.textContent = on ? "2D" : "3D";
  updateShown();
}


function updateShown() {
  if (!loading || T || loadFailed) btnToggle.disabled = loadFailed;
  const want = !!(active && renderer && ground);
  if (want === shown) return;
  shown = want;
  btnReset.style.display = want ? "" : "none"; syncLamp();
  layer.style.display = want ? "block" : "none";
  if (wrap) wrap.classList.toggle("b3d-hide", want);
  if (want) {
    lastPiecesSig = null; lastOverlaySig = null;
    resetPieces();
    snapCamera();
    showHintOnce();
  } else {
    drag = null; orbit = null; drawing = null;
    // Chessground-Geometrie nach Sichtbarkeitswechsel auffrischen
    if (ground) requestAnimationFrame(() => { try { ground.redrawAll(); } catch (e) { /* */ } });
  }
}

function bindGround() {
  const g = window.__ground || null;
  if (g === ground) return;
  if (wrap) wrap.classList.remove("b3d-hide");
  ground = g;
  wrap = g ? (g.state && g.state.dom && g.state.dom.elements && g.state.dom.elements.wrap) ||
             document.querySelector(".cg-wrap") : null;
  if (wrap && wrap.parentElement) {
    wrap.parentElement.insertBefore(tools, wrap.nextSibling);
    wrap.parentElement.insertBefore(layer, wrap.nextSibling);
    const z = getComputedStyle(wrap).zIndex;
    layer.style.zIndex = z && z !== "auto" ? z : "";
  }
  if (wrap && shown) wrap.classList.add("b3d-hide");
  lastPiecesSig = null; lastOverlaySig = null;
  if (shown) resetPieces();
}

// Element (absolut positioniert) ueber ein Viewport-Rechteck legen
function placeAt(el, r) {
  const op = el.offsetParent;
  let left, top;
  if (!op || (op === document.body && bodyStatic)) {
    left = r.left + window.scrollX; top = r.top + window.scrollY;
  } else {
    const o = op.getBoundingClientRect();
    left = r.left - o.left - op.clientLeft + op.scrollLeft;
    top = r.top - o.top - op.clientTop + op.scrollTop;
  }
  const s = el.style, L = Math.round(left) + "px", Tp = Math.round(top) + "px";
  if (s.left !== L) s.left = L;
  if (s.top !== Tp) s.top = Tp;
}

// Ueberlagerung exakt ueber das Chessground-Brett legen
function positionUi() {
  const show = !!(ground && wrap && wrap.isConnected && layer.isConnected);
  tools.style.display = show ? "flex" : "none";
  if (!show) { layer.style.display = "none"; return; }
  layer.style.display = shown ? "block" : "none";
  const r = wrap.getBoundingClientRect();
  const big = layerRect(r);
  const w = Math.round(big.width), h = Math.round(big.height);
  const ext = glassRect(big);   // Glas-Ansicht: Flaeche reicht bis unter die rechte Spalte
  if (shown) {
    const pl = ext || big, pw = Math.round(pl.width), ph = Math.round(pl.height);
    placeAt(layer, pl);
    const s = layer.style;
    if (s.width !== pw + "px") s.width = pw + "px";
    if (s.height !== ph + "px") s.height = ph + "px";
    resizeRenderer(w, h, ext ? { x: Math.round(ext.left - big.left), y: Math.round(ext.top - big.top), w: pw, h: ph } : null);
  }
  const tw = tools.offsetWidth || 60;
  placeAt(tools, { left: r.left + r.width - tw - 4, top: r.top + 4 });
}

// Die 3D-Ansicht darf breiter sein als das 2D-Brett: sie nutzt die freie Breite
// der Brettspalte (perspektivisch ist das Brett breiter als hoch und wird so
// groesser dargestellt). Hoehe bleibt die des 2D-Bretts, damit nichts darueber/
// darunter verdeckt wird; Seitenverhaeltnis hoechstens 1.6:1.
function layerRect(r) {
  const col = wrap.closest(".board-col") || wrap.parentElement;
  if (!col) return r;
  const c = col.getBoundingClientRect();
  const maxW = Math.min(c.width, r.height * (sceneOn() ? 2.3 : 1.6));   // v3D: mit Umgebung breiter (Pult, geschlagene Figuren)
  const w = Math.max(r.width, maxW);
  const cx = r.left + r.width / 2;
  let left = cx - w / 2;
  left = Math.max(c.left, Math.min(left, c.right - w));
  return { left, top: r.top, width: w, height: r.height };
}

// Glas-Ansicht (fest eingebaut am 22.12.2026): Die 3D-Flaeche deckt Brettspalte, rechte Spalte und
// Nachrichten. Die Kamera rechnet weiter mit der alten Flaeche (w x h) und bekommt nur einen
// Bildausschnitt-Versatz, damit das Brett an seinem Platz und in seiner Groesse bleibt.
let viewOff = null, glassOn = false;
function glassRect(big) {
  const col = wrap ? wrap.closest(".board-col") : null, side = document.getElementById("analysis-col");
  const a = shown && woodOn() && col && side ? side.getBoundingClientRect() : null;   // 30.12.: auch bei "Aus - nur das Brett", sonst schneidet die Flaeche das Brett links und rechts ab
  const on = !!a && a.width > 40 && a.height > 40;
  if (on !== glassOn) { glassOn = on; document.body.classList.toggle("b3d-glass", on); }
  if (!on) return null;
  const c = col.getBoundingClientRect(), msg = document.getElementById("messages-panel");
  const m = msg ? msg.getBoundingClientRect() : a;
  const desk = col.closest(".desk"), dl = desk ? desk.getBoundingClientRect().left : c.left;   // 23.12.: auch unter die Reiter links (Glas-Fenster)
  const left = Math.min(big.left, c.left, dl), top = Math.min(big.top, c.top, a.top);
  const right = Math.max(big.left + big.width, a.right, m.right), bottom = Math.max(big.top + big.height, c.bottom, a.bottom, m.bottom);
  return { left, top, width: right - left, height: bottom - top };
}

function resizeRenderer(w, h, off) {
  if (!renderer || w < 2 || h < 2) return;
  const pr = Math.min(window.devicePixelRatio || 1, 2);
  const ok = off ? off.x + "," + off.y + "," + off.w + "," + off.h : "";
  if (lastSize[0] === w && lastSize[1] === h && lastSize[2] === pr && lastSize[3] === ok) return;
  lastSize = [w, h, pr, ok];
  viewOff = off ? { x: off.x, y: off.y, w: off.w, h: off.h, fw: w, fh: h } : null;
  renderer.setPixelRatio(pr);
  renderer.setSize(off ? off.w : w, off ? off.h : h, false);
  camera.aspect = w / h;
  if (off) camera.setViewOffset(w, h, off.x, off.y, off.w, off.h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  fitCache.key = "";
}

// ---------------------------------------------------------------------------
// Szene
// ---------------------------------------------------------------------------
function initScene() {
  renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.NeutralToneMapping !== undefined ? T.NeutralToneMapping : T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  scene = new T.Scene();
  camera = new T.PerspectiveCamera(30, 1, 0.5, 200);
  tmpV = new T.Vector3();
  tiltAxis = new T.Vector3();
  rayc = new T.Raycaster();
  boardPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);

  buildEnvironment();
  const hemi0 = new T.HemisphereLight(0xfff4e6, 0x3a2f25, 0.3);   // v3D: merken, die Umgebung blendet sie aus
  scene.add(hemi0);
  const sun = new T.DirectionalLight(0xfff6ea, 2.2);
  sun.position.set(4.5, 11, 6.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -6.5; sc.right = 6.5; sc.top = 6.5; sc.bottom = -6.5; sc.near = 1; sc.far = 30;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const fill = new T.DirectionalLight(0xbfd0ff, 0.35);
  fill.position.set(-6, 5, -4);
  scene.add(fill);

  // Brett: Holzrahmen + Feldtextur (Koordinaten im Rahmen)
  frameMesh = new T.Mesh(
    new T.BoxGeometry(9, 0.34, 9),
    new T.MeshStandardMaterial({ color: 0x2e2118, roughness: 0.6, envMapIntensity: 0.5 })
  );
  frameMesh.position.y = -0.172;
  frameMesh.receiveShadow = true;
  scene.add(frameMesh);

  boardTexCanvas = document.createElement("canvas");
  boardTexCanvas.width = boardTexCanvas.height = 1152;
  boardTex = new T.CanvasTexture(boardTexCanvas);
  boardTex.colorSpace = T.SRGBColorSpace;
  boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const top = new T.Mesh(
    new T.PlaneGeometry(9, 9).rotateX(-Math.PI / 2),
    new T.MeshStandardMaterial({ map: boardTex, roughness: 0.78, envMapIntensity: 0.3 })
  );
  top.receiveShadow = true;
  scene.add(top);
  baseParts = { hemi: hemi0, sun, fill, frame: frameMesh, top, env: scene.environment };   // v3D

  pieceRoot = new T.Group(); scene.add(pieceRoot);
  hlRoot = new T.Group(); scene.add(hlRoot);
  shapeRoot = new T.Group(); scene.add(shapeRoot);
  fxRoot = new T.Group(); scene.add(fxRoot);

  MAT = buildMaterials();
  HL = buildHighlightAssets();
}

function boardColors() {
  const c = window.__boardColors;
  return c && c.light && c.dark ? c : BOARD_COLORS;
}

function drawBoardTexture(orientation, colors) {
  const c = boardTexCanvas.getContext("2d");
  const S = 128, B = 64, N = 1152;
  const style = currentStyle();
  paintSurface(c, style, N, N, 7, true);
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) {
      c.fillStyle = (f + r) % 2 === 0 ? colors.dark : colors.light;
      c.fillRect(B + f * S, B + (7 - r) * S, S, S);
    }
  }
  if (style === "marble") {
    // feine Aederung auch auf den Feldern
    c.save();
    c.beginPath(); c.rect(B, B, 8 * S, 8 * S); c.clip();
    marbleVeins(c, N, N, 23, 0.12);
    c.restore();
  }
  c.strokeStyle = "rgba(0,0,0,.45)";
  c.lineWidth = 3;
  c.strokeRect(B - 1.5, B - 1.5, 8 * S + 3, 8 * S + 3);
  c.fillStyle = BOARD_STYLES[style].coord;
  c.font = "600 36px system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const flip = orientation === "black";
  const label = (txt, x, y) => {
    c.save(); c.translate(x, y); if (flip) c.rotate(Math.PI); c.fillText(txt, 0, 0); c.restore();
  };
  for (let i = 0; i < 8; i++) {
    const cx = B + i * S + S / 2, cy = B + (7 - i) * S + S / 2;
    if (flip) { label(FILES[i], cx, B / 2); label(String(i + 1), N - B / 2, cy); }
    else { label(FILES[i], cx, N - B / 2); label(String(i + 1), B / 2, cy); }
  }
  boardTex.needsUpdate = true;
}

// --- Brett-Stile: Oberflaechen prozedural malen ------------------------------
function rng(seed) {
  let x = seed || 1;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

function marbleVeins(c, w, h, seed, alpha) {
  const r = rng(seed);
  for (let i = 0; i < 22; i++) {
    let x = r() * w, y = r() * h, a = r() * Math.PI * 2;
    c.strokeStyle = "rgba(70,72,78," + (alpha * (0.5 + r())).toFixed(3) + ")";
    c.lineWidth = 0.8 + r() * 2.6;
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 60; k++) {
      a += (r() - 0.5) * 0.7;
      x += Math.cos(a) * 14; y += Math.sin(a) * 14;
      c.lineTo(x, y);
    }
    c.stroke();
  }
}

// ring=true: nur der Rand der Brett-Textur wird sichtbar (Felder liegen darueber)
function paintSurface(c, style, w, h, seed, ring) {
  const r = rng(seed);
  if (style === "chrome") {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#eef1f4"); g.addColorStop(0.18, "#a9b1ba"); g.addColorStop(0.5, "#dfe4e9");
    g.addColorStop(0.82, "#8f98a2"); g.addColorStop(1, "#e3e7eb");
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    if (ring) {   // Rand von allen Seiten gleich glaenzend
      const g2 = c.createLinearGradient(0, 0, w, 0);
      g2.addColorStop(0, "rgba(255,255,255,.35)"); g2.addColorStop(0.5, "rgba(0,0,0,0)"); g2.addColorStop(1, "rgba(0,0,0,.18)");
      c.fillStyle = g2; c.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < 900; i++) {      // gebuerstete Linien
      const y = r() * h;
      c.strokeStyle = (r() < 0.5 ? "rgba(255,255,255," : "rgba(0,0,0,") + (0.03 + r() * 0.06).toFixed(3) + ")";
      c.lineWidth = 0.6 + r();
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y + (r() - 0.5) * 2); c.stroke();
    }
    return;
  }
  if (style === "marble") {
    c.fillStyle = "#ebe8e3"; c.fillRect(0, 0, w, h);
    const g = c.createRadialGradient(w * 0.3, h * 0.3, 10, w * 0.5, h * 0.5, w * 0.8);
    g.addColorStop(0, "rgba(255,255,255,.5)"); g.addColorStop(1, "rgba(180,175,168,.35)");
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    marbleVeins(c, w, h, seed + 3, 0.42);
    return;
  }
  if (style === "slate") {
    c.fillStyle = "#1e2228"; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      c.fillStyle = "rgba(255,255,255," + (r() * 0.025).toFixed(3) + ")";
      c.fillRect(r() * w, r() * h, 2, 2);
    }
    return;
  }
  // Holz (Standard) und Wald teilen sich die Maserung
  const forest = style === "forest";
  c.fillStyle = forest ? "#27321f" : "#3b2a1e"; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const y0 = r() * h, amp = 2 + r() * 6, f = 1 + Math.floor(r() * 3);
    c.strokeStyle = (r() < 0.6 ? (forest ? "rgba(8,16,6," : "rgba(18,10,5,") : (forest ? "rgba(96,122,70," : "rgba(122,82,48,")) +
      (0.05 + r() * 0.12).toFixed(3) + ")";
    c.lineWidth = 0.6 + r() * 2.2;
    c.beginPath();
    for (let x = 0; x <= w; x += 12) {
      const y = y0 + Math.sin((x / w) * Math.PI * 2 * f + i) * amp;
      if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  if (!forest) return;
  // Moos-Sprenkel und kleine Blaetter
  for (let i = 0; i < 1400; i++) {
    c.fillStyle = "rgba(" + (90 + r() * 50 | 0) + "," + (130 + r() * 50 | 0) + ",70," + (0.05 + r() * 0.12).toFixed(3) + ")";
    c.beginPath(); c.arc(r() * w, r() * h, 1 + r() * 3, 0, Math.PI * 2); c.fill();
  }
  const leaves = ring ? 90 : 26;
  for (let i = 0; i < leaves; i++) {
    let x = r() * w, y = r() * h;
    if (ring) {          // nur auf dem Rand (64 px breit), bevorzugt an den Ecken
      const side = Math.floor(r() * 4), t = Math.pow(r(), 1.6) * 0.5 * (r() < 0.5 ? 1 : -1) + (r() < 0.5 ? 0.02 : 0.98);
      const d = 8 + r() * 48;
      if (side === 0) { x = t * w; y = d; } else if (side === 1) { x = t * w; y = h - d; }
      else if (side === 2) { x = d; y = t * h; } else { x = w - d; y = t * h; }
    }
    const L = 10 + r() * 16, a = r() * Math.PI * 2;
    c.save(); c.translate(x, y); c.rotate(a);
    c.fillStyle = "rgba(" + (70 + r() * 50 | 0) + "," + (120 + r() * 50 | 0) + "," + (45 + r() * 30 | 0) + ",.75)";
    c.beginPath(); c.ellipse(0, 0, L, L * 0.38, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "rgba(20,40,15,.55)"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(-L, 0); c.lineTo(L, 0); c.stroke();
    c.restore();
  }
}

// Rahmenmaterial fuer den gewaehlten Stil
function applyStyle(name) {
  if (!frameMesh) return;
  const cv = document.createElement("canvas");
  cv.width = 1024; cv.height = 256;
  paintSurface(cv.getContext("2d"), name, 1024, 256, 3, false);
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  let mat;
  if (name === "chrome") {
    mat = new T.MeshPhysicalMaterial({ map, color: 0xffffff, metalness: 1, roughness: 0.22, envMapIntensity: 1.5,
      clearcoat: 0.4, clearcoatRoughness: 0.15 });
  } else if (name === "marble") {
    mat = new T.MeshPhysicalMaterial({ map, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.18, envMapIntensity: 0.8 });
  } else if (name === "slate") {
    mat = new T.MeshStandardMaterial({ map, roughness: 0.88, envMapIntensity: 0.3 });
  } else {
    mat = new T.MeshPhysicalMaterial({ map, roughness: name === "forest" ? 0.78 : 0.55, clearcoat: name === "forest" ? 0 : 0.35,
      clearcoatRoughness: 0.4, envMapIntensity: 0.5 });
  }
  const old = frameMesh.material;
  frameMesh.material = mat;
  if (old) { if (old.map) old.map.dispose(); old.dispose(); }
  layer.style.background = BOARD_STYLES[name].amb || "";
}

// --- Umgebung: weiches Studiolicht fuer Reflexionen (Lack/Clearcoat) -------
function buildEnvironment() {
  const env = new T.Scene();
  const room = new T.Mesh(new T.BoxGeometry(24, 14, 24),
    new T.MeshBasicMaterial({ color: new T.Color(0.2, 0.19, 0.18), side: T.BackSide }));
  room.position.y = 5;
  env.add(room);
  const panel = (w, h, x, y, z, rx, ry, k) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color: new T.Color(k, k, k), side: T.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0);
    env.add(m);
  };
  panel(10, 5, 0, 11.5, 1, Math.PI / 2, 0, 5);          // Softbox oben
  panel(5, 8, -11.5, 5, 0, 0, Math.PI / 2, 2.6);        // Streiflicht links
  panel(4, 8, 11.5, 5, -3, 0, -Math.PI / 2, 1.2);       // schwaecher rechts
  panel(12, 3, 0, 3.5, 11.5, 0, Math.PI, 1.0);          // Aufheller vorn
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.04).texture;
  pm.dispose();
}

// Holzmaserung (vertikal entlang der Figur), dezent
function grainTexture() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 512;
  const c = cv.getContext("2d");
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 512, 512);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 170; i++) {
    const x0 = rnd() * 512, a = 0.02 + rnd() * 0.06, amp = 2 + rnd() * 7, f = 1 + Math.floor(rnd() * 3);
    c.strokeStyle = "rgba(110,72,36," + a.toFixed(3) + ")";
    c.lineWidth = 0.6 + rnd() * 2.4;
    c.beginPath();
    for (let y = 0; y <= 512; y += 8) {
      const x = x0 + Math.sin((y / 512) * Math.PI * 2 * f + i) * amp;
      if (y === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  const t = new T.CanvasTexture(cv);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function woodPair(grain, w, b) {
  const m = {
    white: new T.MeshPhysicalMaterial(Object.assign({ map: grain }, w)),
    black: new T.MeshPhysicalMaterial(Object.assign({ map: grain }, b)),
  };
  m.whiteGroove = m.white.clone(); m.whiteGroove.vertexColors = true;
  m.blackGroove = m.black.clone(); m.blackGroove.vertexColors = true;
  return m;
}

function buildMaterials() {
  return {
    grain: grainTexture(),
    felt: new T.MeshStandardMaterial({ color: 0x1d3d29, roughness: 1, envMapIntensity: 0.25 }),
    eye: new T.MeshPhysicalMaterial({ color: 0x0c0a09, roughness: 0.25, clearcoat: 1 }),
  };
}

// --- Figuren-Geometrie -------------------------------------------------------
const FELT = 0.012;
const ROLES = ["king", "queen", "rook", "bishop", "knight", "pawn"];

function toGeo(arr) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(arr.position, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(arr.uv, 2));
  if (arr.color) g.setAttribute("color", new T.Float32BufferAttribute(arr.color, 3));
  g.setIndex(arr.index);
  if (arr.smooth) g.computeVertexNormals();
  else g.setAttribute("normal", new T.Float32BufferAttribute(arr.normal, 3));
  g.computeBoundingSphere();
  return g;
}

function feltGeos(baseR) {
  const felt = {};
  for (const [role, r] of Object.entries(baseR)) felt[role] = new T.CylinderGeometry(r * 0.95, r * 0.95, FELT, 40);
  return felt;
}

function knightHeadMerged() {
  return mergeArrays([knightHeadArrays(), knightManeArrays(), knightEarArrays(1), knightEarArrays(-1)]);
}

// Teil: [geometrie, x, y, z, rotY, material]  (material: body|groove|eye)
// Satz 1: "Klassik" - lackierter Staunton
function buildClassicSet() {
  const lathe = (cmds, seg, q) => latheArrays(samplePath(cmds, q || 1), seg || 56);
  const parts = {};
  parts.pawn = [[toGeo(lathe(PROFILES.pawn)), 0, 0, 0, 0, "body"]];

  const merl = [];
  for (let i = 0; i < 6; i++) merl.push(latheArrays(samplePath(MERLON), 6, i * Math.PI / 3, Math.PI / 5));
  parts.rook = [[toGeo(mergeArrays([lathe(PROFILES.rook), ...merl])), 0, 0, 0, 0, "body"]];

  const mitre = latheArrays(samplePath(PROFILES.bishopMitre, 3), 72);
  grooveArrays(mitre, { y0: 0.8, tilt: 38, width: 0.022, depth: 0.05, side: [-Math.SQRT1_2, Math.SQRT1_2] });
  parts.bishop = [[toGeo(lathe(PROFILES.bishop)), 0, 0, 0, 0, "body"],
                  [toGeo(mitre), 0, 0, 0, "bishop", "groove"]];

  const ball = new T.SphereGeometry(0.034, 14, 10);
  parts.queen = [[toGeo(lathe(PROFILES.queen, 64)), 0, 0, 0, 0, "body"]];
  for (let i = 0; i < 9; i++) {
    const a = (i * 2 * Math.PI) / 9;
    parts.queen.push([ball, 0.222 * Math.sin(a), 0.998, 0.222 * Math.cos(a), 0, "body"]);
  }

  const cross = toGeo(prismArrays(CROSS, [0, 1.25], 0.05));
  parts.king = [[toGeo(lathe(PROFILES.king, 64)), 0, 0, 0, 0, "body"], [cross, 0, 0, 0, 0, "body"]];

  const eye = new T.SphereGeometry(0.02, 14, 10), nostril = new T.SphereGeometry(0.012, 10, 8);
  // Kopf etwas groesser als frueher (wie beim Holzsatz), damit er zum breiten Fuss passt
  const ks = 1.06, ky = 0.234;
  const mark = (x, y, inset) => [x * ks, ky + (y - 0.235) * ks, (knightSurfaceZ(x, y) - inset) * ks];
  const e = mark(KN_EYE[0], KN_EYE[1], 0.006), n = mark(KN_NOSTRIL[0], KN_NOSTRIL[1], 0.004);
  parts.knight = [[toGeo(lathe(PROFILES.knightBase)), 0, 0, 0, 0, "body"],
                  [toGeo(scaleArrays(knightHeadMerged(), ks, 0.235, ky)), 0, 0, 0, "knight", "body"],
                  [eye, e[0], e[1], e[2], "knight", "eye"], [eye, e[0], e[1], -e[2], "knight", "eye"],
                  [nostril, n[0], n[1], n[2], "knight", "eye"], [nostril, n[0], n[1], -n[2], "knight", "eye"]];
  return {
    parts,
    felt: feltGeos({ pawn: 0.29, rook: 0.34, knight: 0.34, bishop: 0.325, queen: 0.36, king: 0.37 }),
    heights: { king: 1.42, queen: 1.2, bishop: 1.04, knight: 1.02, rook: 0.84, pawn: 0.72 },
    mat: woodPair(MAT.grain,
      { color: 0xf2e3c4, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.24, envMapIntensity: 0.75 },
      { color: 0x2a211c, roughness: 0.34, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }),
  };
}

// Satz 2: "CleanStaunton" - Turnierholz (Buchsbaum / dunkles Palisander)
function buildCleanSet() {
  const C = CLEAN;
  const lathe = (cmds, seg, q) => latheArrays(samplePath(cmds, q || 1), seg || 56);
  const parts = {};
  parts.pawn = [[toGeo(lathe(C.pawn)), 0, 0, 0, 0, "body"]];

  const merl = [];
  for (let i = 0; i < 6; i++) merl.push(latheArrays(samplePath(C.merlon), 8, i * Math.PI / 3, (46 * Math.PI) / 180));
  parts.rook = [[toGeo(mergeArrays([lathe(C.rook), ...merl])), 0, 0, 0, 0, "body"]];

  const mitre = latheArrays(samplePath(C.bishopMitre, 3), 80);
  grooveArrays(mitre, { y0: 0.9, tilt: 50, width: 0.034, depth: 0.1, side: [-Math.SQRT1_2, Math.SQRT1_2] });
  parts.bishop = [[toGeo(lathe(C.bishop)), 0, 0, 0, 0, "body"], [toGeo(mitre), 0, 0, 0, "bishop", "groove"]];

  parts.queen = [[toGeo(scallopArrays(lathe(C.queen, 96, 2), 8, 0.035, 1.0, 1.06, 0.18)), 0, 0, 0, 0, "body"]];
  parts.king = [[toGeo(lathe(C.king, 64)), 0, 0, 0, 0, "body"],
                [toGeo(prismArrays(C.cross, C.crossCenter, 0.04)), 0, 0, 0, 0, "body"]];

  const ks = C.knightScale, ky = C.knightY - 0.012;
  const head = scaleArrays(knightHeadMerged(), ks, 0.235, ky);
  const eye = new T.SphereGeometry(0.02 * ks, 14, 10), nostril = new T.SphereGeometry(0.012 * ks, 10, 8);
  const mark = (x, y, inset) => [x * ks, ky + (y - 0.235) * ks, (knightSurfaceZ(x, y) - inset) * ks];
  const e = mark(KN_EYE[0], KN_EYE[1], 0.006), n = mark(KN_NOSTRIL[0], KN_NOSTRIL[1], 0.004);
  parts.knight = [[toGeo(lathe(C.knightBase)), 0, 0, 0, 0, "body"],
                  [toGeo(head), 0, 0, 0, "knight", "body"],
                  [eye, e[0], e[1], e[2], "knight", "eye"], [eye, e[0], e[1], -e[2], "knight", "eye"],
                  [nostril, n[0], n[1], n[2], "knight", "eye"], [nostril, n[0], n[1], -n[2], "knight", "eye"]];
  return {
    parts,
    felt: feltGeos(C.baseR),
    heights: { king: 1.5, queen: 1.2, bishop: 1.12, knight: 1.06, rook: 0.87, pawn: 0.74 },
    mat: woodPair(MAT.grain,
      { color: 0xe2b26c, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35, envMapIntensity: 0.6 },
      { color: 0x3b271a, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3, envMapIntensity: 0.7 }),
  };
}

// --- Eigene Modelle (glTF/GLB) ------------------------------------------------
// static/pieces3d/<name>/ enthaelt ENTWEDER
//   a) eine Datei mit dem ganzen Satz: set.glb oder set.gltf (oder "file" in set.json)
//   b) sechs Dateien: king.glb, queen.glb, rook.glb, bishop.glb, knight.glb, pawn.glb
// optional set.json: { "label", "file", "scale", "materials": "wood"|"own", "yaw",
//   "knightYaw", "zUp", "white", "black", "names": { "king": "Objektname", ... } }
function matInfo(mesh) {
  const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!m) return { name: "", lum: null };
  const c = m.color;
  const lum = c && !m.map ? 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b : null;
  return { name: (m.name || "").toLowerCase(), lum };
}

// Ganzen Satz aus einer Szene in Einzelfiguren zerlegen
function extractPieces(scene, cfg) {
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((n) => { if (n.isMesh) meshes.push(n); });
  const box = new T.Box3(), v = new T.Vector3(), sz = new T.Vector3();
  const names = (n) => { const out = []; for (let p = n; p && p !== scene; p = p.parent) if (p.name) out.push(p.name.toLowerCase()); return out; };
  // Einheiten: oberster Knoten mit Figurennamen, sonst raeumlich zusammenliegende Meshes
  const units = [];
  for (const m of meshes) {
    let top = null;
    for (let p = m; p && p !== scene; p = p.parent) if (p.name && roleFromNames([p.name.toLowerCase()], cfg.names)) top = p;
    box.setFromObject(m); box.getCenter(v); box.getSize(sz);
    const e = { cx: v.x, cz: v.z, fp: Math.max(sz.x, sz.z), x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z };
    // gleiche Figur = gleicher benannter Knoten (bzw. keiner) UND gleiche Stelle:
    // Grundflaechen ueberlappen deutlich (Springerkopf ueber dem Sockel, Kreuz auf
    // dem Koenig) oder die Mittelpunkte liegen dicht beieinander.
    // Ein Sammelobjekt "pawns" mit 8 Bauern wird so wieder in 8 Figuren getrennt.
    const overlap = (x) => {
      const ix = Math.min(x.x1, e.x1) - Math.max(x.x0, e.x0), iz = Math.min(x.z1, e.z1) - Math.max(x.z0, e.z0);
      if (ix <= 0 || iz <= 0) return 0;
      const a = (x.x1 - x.x0) * (x.z1 - x.z0), b = (e.x1 - e.x0) * (e.z1 - e.z0);
      return (ix * iz) / Math.max(1e-12, Math.min(a, b));
    };
    // Flache Teile (Brett, Felder, Rahmen) bleiben immer fuer sich - sonst
    // "schluckt" das Brett alle Figuren, die auf ihm stehen.
    const flat = sz.y < 0.25 * e.fp;
    let u = null, best = 0;
    if (!flat) {
      for (const x of units) {
        if (x.top !== top || x.flat) continue;
        if (Math.max(x.fp, e.fp) > 8 * Math.min(x.fp, e.fp)) continue;
        const near = Math.hypot(x.cx - e.cx, x.cz - e.cz) < 0.35 * Math.max(x.fp, e.fp) ? 1 : 0;
        const sc = Math.max(near, overlap(x) > 0.3 ? overlap(x) : 0);
        if (sc > best) { best = sc; u = x; }
      }
    }
    if (!u) {
      u = { top, flat, meshes: [], cx: e.cx, cz: e.cz, fp: e.fp, x0: e.x0, x1: e.x1, z0: e.z0, z1: e.z1 };
      units.push(u);
    } else if (e.fp > u.fp) {                     // Sockel bestimmt Lage und Grundflaeche
      Object.assign(u, { cx: e.cx, cz: e.cz, fp: e.fp, x0: e.x0, x1: e.x1, z0: e.z0, z1: e.z1 });
    }
    u.meshes.push(m);
  }
  const data = units.map((u) => {
    box.makeEmpty();
    for (const m of u.meshes) box.expandByObject(m);
    box.getCenter(v); box.getSize(sz);
    const nm = new Set(), mats = new Set();
    let lum = null, verts = 0;
    for (const m of u.meshes) {
      names(m).forEach((x) => nm.add(x));
      const mi = matInfo(m);
      if (mi.name) mats.add(mi.name);
      if (mi.lum != null) lum = lum == null ? mi.lum : Math.max(lum, mi.lum);
      verts += m.geometry && m.geometry.attributes.position ? m.geometry.attributes.position.count : 0;
    }
    return { names: [...nm], mats: [...mats], lum, cx: v.x, cz: v.z, h: sz.y, wx: sz.x, wz: sz.z, verts };
  });
  const res = classifyUnits(data, { names: cfg.names });
  const build = (idx) => {
    if (idx === undefined) return null;
    const g = new T.Group();
    g.name = units[idx].meshes[0].name;
    for (const m of units[idx].meshes) {
      const c = m.clone(false);
      m.matrixWorld.decompose(c.position, c.quaternion, c.scale);
      g.add(c);
    }
    return g;
  };
  const label = (i) => { const n = data[i].names; return n.find((x) => roleFromNames([x], cfg.names)) || n[0] || "(ohne Namen)"; };
  const white = {}, black = {}, report = {};
  for (const [role, pick] of Object.entries(res.roles)) {
    white[role] = build(pick.white !== undefined ? pick.white : pick.black);
    black[role] = pick.white !== undefined && pick.black !== undefined ? build(pick.black) : null;
    report[role] = label(pick.white !== undefined ? pick.white : pick.black) +
      (pick.black !== undefined && pick.white !== undefined ? " / " + label(pick.black) : "");
  }
  return { white, black, forward: res.forward, missing: res.missing, report,
           found: data.map((d, i) => label(i)) };
}

// --- Datei-Formate: glTF/GLB, FBX, OBJ(+MTL), STL, DAE, PLY -----------------
const MODEL_EXT = ["glb", "gltf", "fbx", "obj", "stl"];
const SET_FILES = ["set.glb", "set.gltf", "set.fbx", "set.obj", "set.stl"];
const THREE_CDN = "/vendor/three/examples/jsm/libs/";   // Vendor 1: lokal (Name bleibt)
const loaderMods = {};
function loaderMod(name) {
  if (!loaderMods[name]) loaderMods[name] = import("three/addons/loaders/" + name + ".js");
  return loaderMods[name];
}

// Phong/Lambert (FBX, OBJ, DAE) -> PBR, damit Licht und Reflexionen passen
function toStandard(m) {
  if (!m || m.isMeshStandardMaterial) return m;
  const s = new T.MeshStandardMaterial({
    name: m.name || "", color: m.color && m.color.clone ? m.color.clone() : new T.Color(0xcccccc),
    map: m.map || null, normalMap: m.normalMap || null, transparent: !!m.transparent,
    opacity: m.opacity == null ? 1 : m.opacity, vertexColors: !!m.vertexColors, side: m.side,
    roughness: m.shininess != null ? Math.max(0.15, Math.min(0.9, 1 - Math.sqrt(m.shininess / 100))) : 0.55,
    metalness: 0,
  });
  return s;
}

async function loadModel(url) {
  const ext = (url.split("?")[0].split(".").pop() || "").toLowerCase();
  let root;
  if (ext === "glb" || ext === "gltf") {
    const m = await loaderMod("GLTFLoader");
    const gl = new m.GLTFLoader();
    // komprimierte Dateien (Draco-Geometrie, Meshopt, KTX2-Texturen)
    try {
      const d = await loaderMod("DRACOLoader");
      const draco = new d.DRACOLoader();
      draco.setDecoderPath(THREE_CDN + "draco/gltf/");
      gl.setDRACOLoader(draco);
    } catch (e) { /* ohne Draco */ }
    try {
      const k = await loaderMod("KTX2Loader");
      if (renderer) gl.setKTX2Loader(new k.KTX2Loader().setTranscoderPath(THREE_CDN + "basis/").detectSupport(renderer));
    } catch (e) { /* ohne KTX2 */ }
    try {
      const mo = await import("three/addons/libs/meshopt_decoder.module.js");
      gl.setMeshoptDecoder(mo.MeshoptDecoder);
    } catch (e) { /* ohne Meshopt */ }
    root = (await gl.loadAsync(url)).scene;
  } else if (ext === "fbx") {
    const m = await loaderMod("FBXLoader");
    try { root = await new m.FBXLoader().loadAsync(url); }
    catch (e) {
      if (e && /404|Not Found|fetch/i.test(String(e.message || e))) throw e;
      throw new Error("FBX nicht lesbar (" + (e && e.message ? e.message : e) +
        "). Sehr alte FBX-Versionen und FBX-ASCII gehen nicht - in Blender als .glb exportieren.");
    }
  } else if (ext === "obj") {
    const m = await loaderMod("OBJLoader");
    const loader = new m.OBJLoader();
    try {                                          // gleichnamige .mtl, falls vorhanden
      const mm = await loaderMod("MTLLoader");
      const mats = await new mm.MTLLoader().loadAsync(url.replace(/\.obj$/i, ".mtl"));
      mats.preload();
      loader.setMaterials(mats);
    } catch (e) { /* ohne Materialien */ }
    root = await loader.loadAsync(url);
  } else if (ext === "stl") {
    const m = await loaderMod("STLLoader");
    let geo = await new m.STLLoader().loadAsync(url);
    // STL hat nur Flaechennormalen -> weich schattieren, Kanten ueber 35 Grad bleiben hart
    try {
      const u = await import("three/addons/utils/BufferGeometryUtils.js");
      geo = u.toCreasedNormals(geo, (35 * Math.PI) / 180);
    } catch (e) { if (!geo.getAttribute("normal")) geo.computeVertexNormals(); }
    root = new T.Group();
    const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.5,
      vertexColors: !!geo.getAttribute("color") }));
    mesh.name = url.split("/").pop().replace(/\.[^.]+$/, "");
    root.add(mesh);
  } else {
    throw new Error("Format ." + ext + " wird nicht unterstuetzt (moeglich: " + MODEL_EXT.join(", ") + ")");
  }
  root.traverse((n) => {
    if (!n.isMesh) return;
    n.material = Array.isArray(n.material) ? n.material.map(toStandard) : toStandard(n.material);
  });
  return root;
}

// InstancedMesh (eine Figur, mehrfach platziert) -> einzelne Meshes
function expandInstances(root) {
  const list = [];
  root.traverse((n) => { if (n.isInstancedMesh) list.push(n); });
  const mi = new T.Matrix4();
  for (const im of list) {
    const g = new T.Group();
    g.name = im.name;
    g.position.copy(im.position); g.quaternion.copy(im.quaternion); g.scale.copy(im.scale);
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, mi);
      const m = new T.Mesh(im.geometry, im.material);
      mi.decompose(m.position, m.quaternion, m.scale);
      g.add(m);
    }
    im.parent.add(g);
    im.parent.remove(im);
  }
}

// Ein Mesh in zusammenhaengende Teile zerlegen (Dreiecke, die Ecken teilen)
function splitComponents(mesh) {
  const g = mesh.geometry, pos = g.getAttribute("position");
  if (!pos) return null;
  const idx = g.index ? g.index.array : null;
  const nTri = Math.floor((idx ? idx.length : pos.count) / 3);
  if (nTri < 2 || nTri > 3e6) return null;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox;
  const q = 1 / (Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 1e-9) * 2e-6);
  // gleiche Position = gleicher Punkt (STL/OBJ haben doppelte Vertices)
  const pid = new Int32Array(pos.count), keys = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = Math.round(pos.getX(i) * q) + "," + Math.round(pos.getY(i) * q) + "," + Math.round(pos.getZ(i) * q);
    let id = keys.get(k);
    if (id === undefined) { id = keys.size; keys.set(k, id); }
    pid[i] = id;
  }
  const par = new Int32Array(keys.size);
  for (let i = 0; i < par.length; i++) par[i] = i;
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const vi = (t, c) => (idx ? idx[3 * t + c] : 3 * t + c);
  for (let t = 0; t < nTri; t++) {
    const a = find(pid[vi(t, 0)]), b = find(pid[vi(t, 1)]);
    if (a !== b) par[b] = a;
    const r = find(a), c = find(pid[vi(t, 2)]);
    if (r !== c) par[c] = r;
  }
  const comp = new Map();
  for (let t = 0; t < nTri; t++) {
    const r = find(pid[vi(t, 0)]);
    let l = comp.get(r);
    if (!l) { l = []; comp.set(r, l); }
    l.push(t);
  }
  if (comp.size < 2 || comp.size > 4000) return null;
  // Materialgruppe je Dreieck (Mehrfachmaterial, z. B. OBJ mit usemtl)
  const groups = g.groups || [];
  const matOf = (t) => {
    for (const gr of groups) if (3 * t >= gr.start && 3 * t < gr.start + gr.count) return gr.materialIndex || 0;
    return 0;
  };
  const attrs = Object.keys(g.attributes);
  const out = [];
  for (const tris of comp.values()) {
    if (groups.length) tris.sort((x, y) => matOf(x) - matOf(y));
    const ng = new T.BufferGeometry();
    for (const name of attrs) {
      const A = g.getAttribute(name), n = A.itemSize;
      if (A.isInterleavedBufferAttribute) continue;
      const arr = new Float32Array(tris.length * 3 * n);
      let o = 0;
      for (const t of tris) for (let c = 0; c < 3; c++) {
        const v = vi(t, c);
        for (let k = 0; k < n; k++) arr[o++] = A.array[v * n + k];
      }
      ng.setAttribute(name, new T.BufferAttribute(arr, n, A.normalized));
    }
    if (groups.length) {
      let start = 0, cur = matOf(tris[0]);
      tris.forEach((t, i) => {
        const mIdx = matOf(t);
        if (mIdx !== cur) { ng.addGroup(start * 3, (i - start) * 3, cur); start = i; cur = mIdx; }
      });
      ng.addGroup(start * 3, (tris.length - start) * 3, cur);
    }
    if (!ng.getAttribute("normal")) ng.computeVertexNormals();
    const m = new T.Mesh(ng, mesh.material);
    m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
    out.push(m);
  }
  return out;
}

// Ganzer Satz in wenigen Meshes (STL/OBJ als ein Objekt, "pawns"-Sammelobjekt):
// solche Meshes in Einzelteile zerlegen, unter einer Gruppe mit dem alten Namen
function splitMerged(root) {
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((n) => { if (n.isMesh) meshes.push(n); });
  const box = new T.Box3(), sz = new T.Vector3();
  const size = meshes.map((m) => { box.setFromObject(m); box.getSize(sz); return Math.max(sz.x, sz.y, sz.z); });
  const med = median(size);
  for (let i = 0; i < meshes.length; i++) {
    if (!(meshes.length < 6 || size[i] > 2.5 * med)) continue;
    const m = meshes[i], parts = splitComponents(m);
    if (!parts) continue;
    const grp = new T.Group();
    grp.name = m.name;
    for (const p of parts) grp.add(p);
    m.parent.add(grp);
    m.parent.remove(m);
  }
}

// Welche Achse zeigt nach oben? Schachfiguren sind (bis auf den Springer) rund
// um ihre Hochachse: die beiden anderen Ausdehnungen sind gleich. Das gilt auch
// fuer gedrungene Figuren, bei denen "laengste Achse" versagt. Auch ein flaches
// Brett (8 x 8 x duenn) stimmt so fuer die richtige Achse.
export function upVote(sx, sy, sz) {
  const d = (a, b) => Math.abs(a - b) / Math.max(a, b, 1e-12);
  const c = [["y", d(sx, sz)], ["z", d(sx, sy)], ["x", d(sy, sz)]].sort((p, q) => p[1] - q[1]);
  if (c[0][1] > 0.08 || c[1][1] - c[0][1] < 0.05) return null;   // nicht eindeutig (z. B. Wuerfel)
  return c[0][0];
}

function detectUp(roots) {
  const box = new T.Box3(), sz = new T.Vector3(), vote = { x: 0, y: 0, z: 0 };
  for (const r of roots) {
    r.updateMatrixWorld(true);
    r.traverse((n) => {
      if (!n.isMesh) return;
      box.setFromObject(n); box.getSize(sz);
      const ax = upVote(sz.x, sz.y, sz.z);
      if (ax) vote[ax]++;
    });
  }
  return vote.z > vote.y && vote.z >= vote.x ? "z" : vote.x > vote.y && vote.x > vote.z ? "x" : "y";
}

function applyUp(root, up) {
  if (up === "z") root.rotation.x = -Math.PI / 2;      // Z -> Y
  else if (up === "-z") root.rotation.x = Math.PI / 2;
  else if (up === "x") root.rotation.z = Math.PI / 2;  // X -> Y
  else if (up === "-y") root.rotation.x = Math.PI;
  root.updateMatrixWorld(true);
}

function upFromCfg(cfg) {
  if (cfg.up) return String(cfg.up).toLowerCase();
  if (cfg.zUp === true) return "z";
  if (cfg.zUp === false) return "y";
  return null;                                         // automatisch
}

// Material-Kennung (fuer: sind Weiss und Schwarz verschieden eingefaerbt?)
function matKeys(obj) {
  const out = new Set();
  obj.traverse((n) => {
    if (!n.isMesh) return;
    for (const m of [].concat(n.material)) {
      out.add((m.map ? "t" + m.map.uuid : "") + "|" + (m.color ? m.color.getHexString() : "") + "|" + (m.name || ""));
    }
  });
  return out;
}

async function loadGltfSet(set) {
  let cfg = {};
  try { const r = await fetch(set.path + "set.json"); if (r.ok) cfg = await r.json(); } catch (e) { /* optional */ }
  const raw = {}, rawBlack = {};
  let oriented = false, single = null, both = false, ownOk = false, lastErr = null;
  const cfgUp = upFromCfg(cfg);
  const singles = cfg.file ? [cfg.file] : (cfg.ext ? [] : SET_FILES);
  for (const f of singles) {
    try { single = await loadModel(set.path + f); break; }
    catch (e) { lastErr = e; }
  }
  if (single) {
    expandInstances(single);
    splitMerged(single);
    applyUp(single, cfgUp || detectUp([single]));
    const ex = extractPieces(single, cfg);
    set.report = ex.report;
    console.info("[board3d] Satz '" + set.id + "' erkannt: " + JSON.stringify(ex.report), ex.forward ? "Blickrichtung erkannt" : "Blickrichtung unbekannt");
    if (ex.missing.length) {
      throw new Error("Figuren nicht erkannt: " + ex.missing.join(", ") + ". Gefundene Objekte: " +
        ex.found.join(", ") + ". Tipp: in set.json \"names\": {\"king\": \"<Objektname>\", ...} eintragen.");
    }
    const yaw0 = ex.forward ? Math.PI - Math.atan2(ex.forward[0], ex.forward[1]) : 0;
    oriented = !!ex.forward;
    both = ROLES.every((r) => ex.black[r]);
    if (both) {                                        // eigene Materialien nur, wenn sich Weiss/Schwarz unterscheiden
      const w = new Set(), b = new Set();
      for (const r of ROLES) { matKeys(ex.white[r]).forEach((k) => w.add(k)); matKeys(ex.black[r]).forEach((k) => b.add(k)); }
      ownOk = [...w].every((k) => !b.has(k));
    }
    for (const role of ROLES) {
      raw[role] = ex.white[role]; raw[role].rotation.y = yaw0;
      if (ex.black[role]) { rawBlack[role] = ex.black[role]; rawBlack[role].rotation.y = yaw0; }
    }
  } else {
    if (cfg.file) throw lastErr || new Error("Datei " + cfg.file + " nicht ladbar");
    // sechs Einzeldateien: Format an king.* erkennen (oder "ext" in set.json)
    let ext = cfg.ext ? String(cfg.ext).replace(/^\./, "").toLowerCase() : null;
    if (!ext) {
      for (const e of MODEL_EXT) {
        try { raw.king = await loadModel(set.path + "king." + e); ext = e; break; } catch (err) { lastErr = err; }
      }
      if (!ext) throw new Error("Weder set.glb/.gltf/.fbx/.obj/.stl noch king.<" + MODEL_EXT.join("|") +
        "> gefunden" + (lastErr ? " (" + lastErr.message + ")" : ""));
    }
    await Promise.all(ROLES.filter((r) => !raw[r]).map(async (role) => {
      raw[role] = await loadModel(set.path + role + "." + ext);
    }));
    const up = cfgUp || detectUp(ROLES.map((r) => raw[r]));
    for (const role of ROLES) applyUp(raw[role], up);
  }
  const box = new T.Box3(), size = new T.Vector3(), ctr = new T.Vector3();
  const measure = (o) => {
    o.updateMatrixWorld(true);
    box.setFromObject(o); box.getSize(size); box.getCenter(ctr);
    return { h: size.y, w: Math.max(size.x, size.z), cx: ctr.x, cz: ctr.z, y0: box.min.y };
  };
  const dims = {};
  for (const role of ROLES) dims[role] = measure(raw[role]);
  // Einheitlicher Massstab: Koenig ~1,4 Felder hoch, keine Figur breiter als 0,8 Feld
  let scale = Number(cfg.scale) || 0;
  if (!(scale > 0)) scale = Math.min(1.4 / dims.king.h, 0.8 / Math.max(...ROLES.map((r) => dims[r].w)));
  const holder = (m, d) => {
    m.position.x -= d.cx; m.position.y -= d.y0; m.position.z -= d.cz;   // mittig, Fuss auf dem Brett
    const h = new T.Group();
    h.add(m);
    h.scale.setScalar(scale);
    h.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    return h;
  };
  set.tpl = {}; set.tplBlack = {}; set.heights = {};
  for (const role of ROLES) {
    set.tpl[role] = holder(raw[role], dims[role]);
    if (rawBlack[role]) set.tplBlack[role] = holder(rawBlack[role], measure(rawBlack[role]));
    set.heights[role] = dims[role].h * scale;
  }
  const rad = (x) => ((Number(x) || 0) * Math.PI) / 180;
  const own = cfg.materials ? cfg.materials === "own" : (single ? ownOk : false);
  set.cfg = { own, yaw: rad(cfg.yaw), knightYaw: rad(cfg.knightYaw), oriented };
  if (cfg.label) set.label = String(cfg.label);
  set.mat = woodPair(MAT.grain,
    { color: new T.Color(cfg.white || "#e2b26c"), roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35, envMapIntensity: 0.6 },
    { color: new T.Color(cfg.black || "#3b271a"), roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3, envMapIntensity: 0.7 });
  set.dark = new Map();
}

function createGltfPiece(set, role, color) {
  const g = new T.Group();
  const tb = color === "black" ? set.tplBlack[role] : null;
  const inst = (tb || set.tpl[role] || set.tpl.pawn).clone(true);
  let rot = set.cfg.yaw + (role === "knight" ? set.cfg.knightYaw : 0);
  if (set.cfg.oriented) { if (color === "black" && !tb) rot += Math.PI; }   // Satz schaut schon richtig
  else if (color === "white") rot += Math.PI;                                // Vorderseite = +Z
  inst.rotation.y = rot;
  inst.traverse((n) => {
    if (!n.isMesh) return;
    if (!set.cfg.own) n.material = set.mat[color];
    else if (color === "black" && !tb) {        // keine schwarze Vorlage: abgedunkelte Kopie
      let dm = set.dark.get(n.material);
      if (!dm) {
        dm = n.material.clone();
        if (dm.color && dm.color.multiplyScalar) dm.color.multiplyScalar(0.2);
        set.dark.set(n.material, dm);
      }
      n.material = dm;
    }
  });
  g.add(inst);
  return g;
}

// --- Satz-Verwaltung -----------------------------------------------------------
async function ensureSet(set) {
  if (set.ready) return;
  if (set.kind === "gltf") await loadGltfSet(set);
  else if (set.kind === "modul") await loadModulSet(set);
  else Object.assign(set, set.build());
  set.ready = true;
}

// Vorschau "geister": Figurensatz als eigenes Modul. Das Modul baut seine Figuren selbst (eigene
// Materialien, Umriss, Schweben ueber dem Sockel); hier wird es nur eingehaengt: Hoehen, eine Figur je
// Feld und die Bewegung je Bild. Die Bewegung folgt der Einstellung "Figuren im Ruhezustand leicht
// lebendig" (idleOn).
const MODUL_ROLLE = { king: "K", queen: "Q", bishop: "B", knight: "N", rook: "R", pawn: "P" };
async function loadModulSet(set) {
  const url = new URL(set.file, import.meta.url).href + new URL(import.meta.url).search;
  const mod = await import(url);
  const G = mod.erzeuge(T);
  const figuren = new WeakMap();                      // Huelle (o.group) -> Figur des Moduls
  set.heights = G.HOEHEN;
  set.create = (role, color) => {
    const g = new T.Group();
    const f = G.figur(MODUL_ROLLE[role] || "P", color === "black" ? "b" : "w");
    if (color === "white") f.rotation.y = Math.PI;    // Vorderseite des Moduls = +z; Weiss schaut zu Reihe 8 (-z)
    g.add(f);
    figuren.set(g, f);
    return g;
  };
  let ruht = true;
  set.tick = (t) => {
    if (idleOn) {
      G.wellen(t);
      for (const o of objs.values()) { const f = figuren.get(o.group); if (f) G.bewegen(f, t); }
      ruht = false;
    } else if (!ruht) {
      G.wellen(null);
      for (const o of objs.values()) { const f = figuren.get(o.group); if (f) G.ruhe(f); }
      ruht = true;
    }
  };
}

// v180: eigene Saetze (sets.json) werden erst nach dem Start gefunden. Wartet applySet nicht darauf,
// faellt ein gespeicherter eigener Satz beim Neuladen auf "Klassik" zurueck, waehrend die Auswahl
// ihn weiter anzeigt.
let setsReady = null;
async function applySet(id) {
  if (!SETS[id] && setsReady) { try { await setsReady; } catch (e) { /* egal */ } }
  let set = SETS[id] || SETS.classic;
  try { await ensureSet(set); }
  catch (e) {
    console.error("[board3d] Figurensatz '" + set.id + "' nicht ladbar – nehme Klassik.", e);
    setNote("Satz „" + set.label + "“ konnte nicht geladen werden: " + (e && e.message ? e.message : e));
    set = SETS.classic;
    await ensureSet(set);
    try { localStorage.setItem(LS_SET, "classic"); } catch (e2) { /* egal */ }
    fillSetSelect();
  }
  curSet = set;
  lastOverlaySig = null;
  if (shown) resetPieces();
}

function storedSet() {
  try { return localStorage.getItem(LS_SET) || "classic"; } catch (e) { return "classic"; }
}

function setNote(txt) {
  const n = document.getElementById("b3d-set-note");
  if (n) n.textContent = txt || SET_HINT;
}

function fillSetSelect() {
  const sel = document.getElementById("b3d-set");
  if (!sel) return;
  sel.innerHTML = "";
  for (const set of Object.values(SETS)) {
    const o = document.createElement("option");
    o.value = set.id;
    o.textContent = set.label;
    sel.appendChild(o);
  }
  const cur = storedSet();
  sel.value = SETS[cur] ? cur : "classic";
}

// Auswahl "3D-Figuren" in "Aussehen & Ton" einhaengen und eigene Saetze suchen
async function setupSetUi() {
  const anchor = document.getElementById("board-theme");
  if (anchor && !document.getElementById("b3d-set")) {
    const lab = document.createElement("label");
    lab.className = "field-label"; lab.textContent = "3D-Figuren";
    const sel = document.createElement("select");
    sel.id = "b3d-set"; sel.className = "select";
    const note = document.createElement("p");
    note.id = "b3d-set-note"; note.className = "gen-hint"; note.textContent = SET_HINT;
    anchor.after(lab, sel, note);
    sel.addEventListener("change", async () => {
      try { localStorage.setItem(LS_SET, sel.value); } catch (e) { /* egal */ }
      setNote("");
      if (renderer) await applySet(sel.value);
    });
  }
  fillSetSelect();
  let done;
  setsReady = new Promise((res) => { done = res; });
  try {
    // 29.12.2026: zusaetzlich sets_privat.json (optional). Dort stehen Saetze mit fremdem Design, die nur privat
    // benutzt werden duerfen; beta_build.py liefert weder diese Datei noch die dort genannten Ordner mit aus.
    const liste = [];
    const r = await fetch("/pieces3d/sets.json", { cache: "no-store" });
    if (r.ok) liste.push(...(await r.json()));
    try { const rp = await fetch("/pieces3d/sets_privat.json", { cache: "no-store" }); if (rp.ok) liste.push(...(await rp.json())); } catch (e) { /* keine privaten Saetze */ }
    if (liste.length) {
      for (const it of liste) {
        const name = typeof it === "string" ? it : it && it.id;
        if (!name || !/^[\w-]+$/.test(name) || SETS[name]) continue;
        // 29.12.2026 (Marty: "Martys Set ... wird ein default 3d set fuer den export"): Ein Eintrag mit "standard": true
        // gehoert zum Trainer und steht ohne "Eigene:" in der Auswahl, z. B. { "id": "martys_set", "label": "Martys Set", "standard": true }.
        SETS[name] = { id: name, label: (it && it.standard ? "" : "Eigene: ") + ((it && it.label) || name), kind: "gltf",
                       path: "/pieces3d/" + name + "/" };
      }
      fillSetSelect();
    }
  } catch (e) { /* keine eigenen Saetze */ }
  done();
  // schon mit dem Ersatzsatz gestartet? Dann jetzt den gespeicherten Satz laden
  const want = storedSet();
  if (renderer && SETS[want] && curSet && curSet.id !== want) await applySet(want);
}

function createPiece(role, color) {
  const set = curSet;
  if (set.kind === "gltf") return createGltfPiece(set, role, color);
  if (set.kind === "modul") return set.create(role, color);
  const g = new T.Group();
  const body = new T.Group();
  body.position.y = FELT;
  g.add(body);
  const parts = set.parts[role] || set.parts.pawn;
  // Springer schauen aus Sicht ihres Besitzers nach links; Laeuferkerbe zeigt schraeg nach vorn
  const turn = { knight: color === "white" ? Math.PI : 0, bishop: color === "white" ? 0 : Math.PI };
  for (const [geo, x, y, z, ry, mk] of parts) {
    const mat = mk === "eye" ? MAT.eye : mk === "groove" ? set.mat[color + "Groove"] : set.mat[color];
    const m = new T.Mesh(geo, mat);
    if (typeof ry === "string") {
      const a = turn[ry] || 0;           // Teil um die Figurenachse drehen
      m.position.set(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a));
      m.rotation.y = a;
    } else {
      m.position.set(x, y, z);
      m.rotation.y = ry;
    }
    m.castShadow = mk !== "eye";
    m.receiveShadow = true;
    body.add(m);
  }
  const f = new T.Mesh(set.felt[role] || set.felt.pawn, MAT.felt);
  f.position.y = FELT / 2;
  f.receiveShadow = true;
  g.add(f);
  return g;
}

function buildHighlightAssets() {
  const plane = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const dot = new T.CircleGeometry(0.15, 28).rotateX(-Math.PI / 2);
  const ring = new T.RingGeometry(0.39, 0.48, 40).rotateX(-Math.PI / 2);
  const shapeRing = new T.RingGeometry(0.41, 0.47, 40).rotateX(-Math.PI / 2);
  const mk = (hex, opacity, order) => new T.MeshBasicMaterial({
    color: hex, transparent: true, opacity, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2 - order, polygonOffsetUnits: -2 - order,
  });
  // Schach: roter radialer Schein wie bei Lichess
  const cc = document.createElement("canvas");
  cc.width = cc.height = 128;
  const ctx = cc.getContext("2d");
  const grd = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,0,0,1)");
  grd.addColorStop(0.25, "rgba(231,0,0,1)");
  grd.addColorStop(0.89, "rgba(169,0,0,0)");
  grd.addColorStop(1, "rgba(158,0,0,0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 128, 128);
  const checkTex = new T.CanvasTexture(cc);
  checkTex.colorSpace = T.SRGBColorSpace;
  const checkMat = new T.MeshBasicMaterial({ map: checkTex, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const shapeMats = {};
  for (const [k, hex] of Object.entries(BRUSHES)) {
    shapeMats[k] = new T.MeshBasicMaterial({
      color: hex, transparent: true, opacity: k.startsWith("pale") ? 0.45 : 0.8,
      depthWrite: false, depthTest: false, toneMapped: false,
    });
  }
  return {
    plane, dot, ring, shapeRing,
    lastMove: mk(0x9bc700, 0.41, 0),
    selected: mk(0x14551e, 0.5, 1),
    dest: mk(0x14551e, 0.5, 2),
    hover: mk(0xffffff, 0.16, 1),
    check: checkMat,
    shapeMats,
  };
}

// ---------------------------------------------------------------------------
// Koordinaten / Picking
// ---------------------------------------------------------------------------
function keyX(key) { return FILES.indexOf(key[0]) - 3.5; }
function keyZ(key) { return 3.5 - (Number(key[1]) - 1); }

function xzToKey(x, z) {
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return FILES[f] + (r + 1);
}

function eventNdc(e) {
  const r = canvas.getBoundingClientRect();
  return new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}

function boardPoint(e) {
  rayc.setFromCamera(eventNdc(e), camera);
  const p = new T.Vector3();
  return rayc.ray.intersectPlane(boardPlane, p) ? p : null;
}

function pickKey(e, exclude) {
  rayc.setFromCamera(eventNdc(e), camera);
  const targets = [];
  for (const o of objs.values()) if (o !== exclude) targets.push(o.group);
  const hits = rayc.intersectObjects(targets, true);
  for (const h of hits) {
    let n = h.object;
    while (n && !n.userData.b3dKey) n = n.parent;
    if (n) return n.userData.b3dKey;
  }
  const p = new T.Vector3();
  if (!rayc.ray.intersectPlane(boardPlane, p)) return null;
  return xzToKey(p.x, p.z);
}

// ---------------------------------------------------------------------------
// Zustand spiegeln
// ---------------------------------------------------------------------------
function piecesSig(st) {
  let s = "";
  for (const [k, p] of st.pieces) s += k + p.color[0] + p.role.slice(0, 2);
  return s;
}

function overlaySig(st) {
  const sel = st.selected || "";
  const dests = sel && st.movable && st.movable.dests ? (st.movable.dests.get(sel) || []).join("") : "";
  const shapes = [...(st.drawable.shapes || []), ...(st.drawable.autoShapes || [])]
    .map(s => (s.orig || "") + (s.dest || "") + (s.brush || "") + (s.customSvg ? "svg" : "")).join(",");
  const cols = boardColors();
  return [st.orientation, cols.light + cols.dark, (st.lastMove || []).join(""), sel, dests, st.check || "", shapes,
    hoverKey || "", drag && drag.moved ? "d" : "", drawing ? drawing.orig + drawing.dest + drawing.brush : "",
    currentStyle()].join("|");
}

function currentPieces(st) {
  const m = new Map();
  for (const [k, p] of st.pieces) m.set(k, { role: p.role, color: p.color });
  return m;
}

// Weicher Kontaktschatten unter jeder Figur: wird groesser und blasser, je hoeher
// die Figur springt oder schwebt (der echte Schatten bleibt zusaetzlich bestehen)
let blobTex = null, blobGeo = null;
function blobAssets() {
  if (blobTex) return;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.45, "rgba(0,0,0,.55)"); g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  blobTex = new T.CanvasTexture(c);
  blobGeo = new T.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2);
}
function makeBlob() {
  blobAssets();
  const m = new T.Mesh(blobGeo, new T.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.26,
    depthWrite: false, toneMapped: false }));
  m.renderOrder = 1;
  if (fxRoot) fxRoot.add(m);
  return m;
}
function updateBlob(o, fade) {
  if (!o.blob) return;
  const g = o.group, h = Math.max(0, g.position.y);
  o.blob.position.set(g.position.x, 0.004, g.position.z);
  o.blob.scale.setScalar(Math.max(0.001, (1 + h * 1.3) * Math.min(1, g.scale.x * 1.05)));
  o.blob.material.opacity = 0.26 / (1 + h * 5) * (1 - (fade || 0));
}
function dropBlob(o) {
  if (!o.blob) return;
  if (o.blob.parent) o.blob.parent.remove(o.blob);
  o.blob.material.dispose();
  o.blob = null;
}

function newObj(key, piece) {
  const group = createPiece(piece.role, piece.color);
  group.userData.b3dKey = key;
  const o = {
    group, key, role: piece.role, color: piece.color,
    base: new T.Vector3(keyX(key), 0, keyZ(key)), lift: 0, anim: null, grow: null, settle: null,
  };
  group.position.copy(o.base);
  pieceRoot.add(group);
  o.blob = makeBlob();
  return o;
}

// Blickrichtung einer Figur in Ruhe: Weiss schaut zu Reihe 8 (-z), Schwarz zu Reihe 1
function facing(o) { return o.color === "white" ? [0, -1] : [0, 1]; }
// Drehwinkel um die Hochachse, der die Blickrichtung auf (dx,dz) dreht
function yawTo(o, dx, dz) {
  const [fx, fz] = facing(o);
  return Math.atan2(fz * dx - fx * dz, fx * dx + fz * dz);
}

function resetPieces(animate) {
  if (!pieceRoot) return;
  if (fxRoot) clearFx();
  idleActor = null;
  for (const o of objs.values()) { pieceRoot.remove(o.group); dropBlob(o); }
  for (const d of dying) disposeDying(d);
  objs = new Map(); dying = [];
  if (!ground) return;
  const now = clock();
  for (const [k, p] of currentPieces(ground.state)) {
    const o = newObj(k, p);
    if (animate !== false) {
      // leicht gestaffelt von hinten nach vorn (aus Sicht des Spielers)
      const rank = +k[1], back = ground.state.orientation === "black" ? rank - 1 : 8 - rank;
      o.grow = { t0: now + back * 14 + ((k.charCodeAt(0) - 97) % 2) * 6, dur: 230, drop: 0.45 };
      o.group.scale.setScalar(0.001);
    }
    objs.set(k, o);
  }
  lastPiecesSig = piecesSig(ground.state);
  prewarmFade();
}

function syncPieces(now) {
  const st = ground.state;
  const sig = piecesSig(st);
  if (pendingUser) {
    const age = performance.now() - pendingUser;
    if (sig === lastPiecesSig) {
      // zurueckgesetzt (Fehlzug) -> abgelegte/angehobene Figuren gleiten heim
      if (age > USER_HOLD) { pendingUser = 0; realign(now); }
      return false;
    }
    if (age < USER_HOLD) return false;     // noch auf das Urteil der App warten
    pendingUser = 0;
  }
  if (sig === lastPiecesSig) return false;
  lastPiecesSig = sig;
  // noch laufende Umwandlungen sofort abschliessen (der Bauer ist dann schon weg)
  for (const [k, o] of objs) if (k.startsWith("promo:")) { pieceRoot.remove(o.group); dropBlob(o); objs.delete(k); }
  const prev = new Map();
  for (const [k, o] of objs) prev.set(k, { role: o.role, color: o.color });
  const next = currentPieces(st);
  const plan = planMoves(prev, next);
  const changes = plan.moves.length + plan.removed.length + plan.added.length;
  if (changes > BIG_CHANGE) { resetPieces(true); snapUntil = now + 400; return true; }

  const nextObjs = new Map();
  for (const k of plan.keep) nextObjs.set(k, objs.get(k));
  for (const o of objs.values()) o.mate = null;      // neue Stellung: Matt-Pose aufheben
  const arriveDelay = {}, hitDir = {}, attackerRole = {}, attackerObj = {};
  const removedSet = new Set(plan.removed);
  const file = (k) => k.charCodeAt(0);

  // --- Sonderzuege erkennen ---
  // Umwandlung: Bauer verschwindet auf der 7./2. Reihe, neue Figur erscheint auf der 8./1.
  const promos = [];
  for (const to of plan.added) {
    const n = next.get(to);
    if (!n || n.role === "pawn" || (to[1] !== "8" && to[1] !== "1")) continue;
    const fromRank = to[1] === "8" ? "7" : "2";
    const from = plan.removed.find((k) => k[1] === fromRank && Math.abs(file(k) - file(to)) <= 1 &&
      prev.get(k).role === "pawn" && prev.get(k).color === n.color && !promos.some((q) => q.from === k));
    if (from) promos.push({ from, to, piece: n });
  }
  const promoFrom = new Set(promos.map((q) => q.from)), promoTo = new Set(promos.map((q) => q.to));
  // ... und zweistufiges En passant: erst der schraege Bauernzug, kurz danach verschwindet
  // der geschlagene Bauer daneben
  const lateEp = {};
  if (lastPawnDiag && now - lastPawnDiag.t < 1500 && plan.moves.length === 0 && plan.added.length === 0) {
    const L = lastPawnDiag, v = L.to[0] + L.from[1];
    if (plan.removed.length === 1 && plan.removed[0] === v && prev.get(v).role === "pawn") lateEp[v] = L;
  }
  lastPawnDiag = null;
  // Rochade: Koenig zieht zwei Felder, Turm derselben Farbe auf derselben Reihe
  let castle = null;
  for (const [f, t] of plan.moves) {
    const p = prev.get(f);
    if (p.role === "king" && f[1] === t[1] && Math.abs(file(f) - file(t)) === 2) castle = { kf: f, kt: t, color: p.color };
  }
  if (castle) {
    const r = plan.moves.find(([f, t]) => prev.get(f).role === "rook" && prev.get(f).color === castle.color &&
      f[1] === castle.kf[1] && t[1] === castle.kf[1]);
    if (r) { castle.rf = r[0]; castle.rt = r[1]; } else castle = null;
  }
  // Umwandlung in zwei Schritten (Eingabe am Brett): erst steht der Bauer auf der
  // 8./1. Reihe, dann ersetzt die App ihn durch die neue Figur - gleiches Feld
  for (const to of plan.added) {
    const n = next.get(to), p = prev.get(to);
    if (!n || n.role === "pawn" || !p || p.role !== "pawn" || p.color !== n.color) continue;
    if ((to[1] !== "8" && to[1] !== "1") || promos.some((q) => q.to === to)) continue;
    promos.push({ from: to, to, piece: n, inPlace: true });
  }
  for (const q of promos) if (q.inPlace) { promoFrom.add(q.from); promoTo.add(q.to); }
  // En passant: Bauer zieht schraeg auf ein leeres Feld, geschlagen wird daneben
  const epVictim = {};
  for (const [f, t] of plan.moves) {
    const p = prev.get(f);
    if (p.role !== "pawn" || f[0] === t[0] || removedSet.has(t)) continue;
    const v = t[0] + f[1];
    if (removedSet.has(v) && prev.get(v).role === "pawn" && prev.get(v).color !== p.color) epVictim[t] = v;
    else if (prev.get(v) && prev.get(v).role === "pawn" && prev.get(v).color !== p.color) lastPawnDiag = { from: f, to: t, t: now };
  }
  for (const v in lateEp) {
    // Angreifer laeuft schon - Seitenhieb nachtraeglich einbauen, Opfer zum passenden Zeitpunkt wegstossen
    const L = lateEp[v], atk = objs.get(L.to);
    const vx = keyX(v) - keyX(L.from), vz = keyZ(v) - keyZ(L.from), l = Math.hypot(vx, vz) || 1;
    hitDir[v] = [vx / l, vz / l];
    let at = 60;
    if (atk && atk.anim) {
      const a = atk.anim;
      a.capture = true;
      a.epSide = (a.dx * (vz / l) - a.dz * (vx / l)) > 0 ? -1 : 1;
      at = Math.max(40, a.t0 + a.dur * 0.55 - now);
    }
    arriveDelay[v] = at;
    addRing(keyX(v), keyZ(v), 0x8fb3e6, now + at, 600, 0.45, 1.35, 0.5);
  }

  // --- Bewegungen ---
  const KING_CASTLE_DUR = 700;
  const startMove = (o, from, to, mapKey, styleOverride, delay) => {
    const to3 = new T.Vector3(keyX(to), 0, keyZ(to));
    const dist = Math.hypot(to3.x - o.base.x, to3.z - o.base.z);
    const fromHand = !!(drag && drag.obj === o);
    const capture = removedSet.has(to) || !!epVictim[to];
    // Jede Figurenart bewegt sich auf ihre Art - unabhaengig vom Modellset
    const ms = styleOverride || MOVE_STYLE[o.role] || MOVE_STYLE.pawn;
    const dur = fromHand ? 200 : ms.dur(dist);
    const d0 = fromHand ? 0 : (delay != null ? delay : 70);
    o.anim = { from: o.base.clone(), to: to3, t0: now + d0, dur, capture,
      kind: fromHand ? "drop" : ms.kind, style: ms,
      steps: Math.max(2, Math.round(dist * (ms.stepsPer || 1.6))), hop: fromHand ? 0.04 : ms.hop,
      dx: dist > 1e-6 ? (to3.x - o.base.x) / dist : 0, dz: dist > 1e-6 ? (to3.z - o.base.z) / dist : 1 };
    // Blick zum Ziel: vor dem Losgehen in Zugrichtung drehen, nach der Ankunft zurueck
    if (!fromHand && dist > 1e-6) {
      o.anim.yaw = yawTo(o, o.anim.dx, o.anim.dz);
      o.yawBack = null;
    }
    o.key = to;
    o.group.userData.b3dKey = mapKey === to ? to : null;
    nextObjs.set(mapKey, o);
    // Kontakt: sobald der Angreifer ~0,7 Felder vor dem Ziel ist (Springer: im Abstieg)
    arriveDelay[to] = d0 + dur * contactT(o.anim.kind, dist, o.anim.kind === "jump" ? 0.45 : 0.7);
    hitDir[to] = [o.anim.dx, o.anim.dz];
    attackerRole[to] = o.role;
    attackerObj[to] = o;
    return o.anim;
  };
  for (const [from, to] of plan.moves) {
    const o = objs.get(from);
    if (castle && from === castle.kf) {
      // Rochade: der Koenig schreitet feierlich zur Seite ...
      startMove(o, from, to, to, { kind: "walk", hop: 0.045, stepsPer: 1.3, roll: 0.05, dur: () => KING_CASTLE_DUR });
      addRing(o.base.x, o.base.z, 0xe0a458, now + 70, 700, 0.55, 1.35, 0.45);
    } else if (castle && from === castle.rf) {
      // ... und der Turm springt in hohem Bogen ueber ihn hinweg
      const a = startMove(o, from, to, to, { kind: "jump", hop: 1.05, dur: (d) => clamp(470 + 40 * d, 520, 640) },
        70 + KING_CASTLE_DUR * 0.38);
      a.vault = true;
      const kt = castle.kt;
      addRing(keyX(kt), keyZ(kt), 0xe0a458, now + a.t0 - now + a.dur, 620, 0.5, 1.6, 0.55);
      addSparks(keyX(kt), keyZ(kt), now + (a.t0 - now) + a.dur, 10, 0xe0a458);
    } else {
      const a = startMove(o, from, to, to);
      const v = epVictim[to];
      if (v) {
        // En passant: der geschlagene Bauer steht NEBEN dem Ziel. Der Angreifer
        // wischt im Vorbeigehen zur Seite, der Bauer fliegt seitlich weg.
        const vx = keyX(v) - keyX(from), vz = keyZ(v) - keyZ(from), l = Math.hypot(vx, vz) || 1;
        hitDir[v] = [vx / l, vz / l];
        arriveDelay[v] = (a.t0 - now) + a.dur * 0.55;
        a.epSide = (a.dx * (vz / l) - a.dz * (vx / l)) > 0 ? -1 : 1;     // links oder rechts
        addRing(keyX(v), keyZ(v), 0x8fb3e6, now + arriveDelay[v], 600, 0.45, 1.35, 0.5);
      }
    }
  }
  // Umwandlung: der Bauer laeuft noch hin (eigener Schluessel), dann wird er abgeloest
  for (const q of promos) {
    const o = objs.get(q.from);
    if (q.inPlace) {
      o.group.userData.b3dKey = null;
      if (o.anim) {                                   // laeuft noch hin
        o.promo = { mapKey: "promo:" + q.to };
        nextObjs.set("promo:" + q.to, o);
        q.arrive = Math.max(0, o.anim.t0 + o.anim.dur - now);
      } else {                                        // steht schon dort
        startPromoOut(o, now);
        q.arrive = 0;
      }
      continue;
    }
    const a = startMove(o, q.from, q.to, "promo:" + q.to);
    o.promo = { mapKey: "promo:" + q.to };
    q.arrive = (a.t0 - now) + a.dur;
  }
  for (const k of plan.removed) {
    if (promoFrom.has(k)) continue;
    const o = objs.get(k);
    startDying(o, now + (arriveDelay[k] !== undefined ? arriveDelay[k] : 120), hitDir[k], attackerRole[k], attackerObj[k]);
  }
  for (const k of plan.added) {
    const o = newObj(k, next.get(k));
    if (promoTo.has(k)) {
      const q = promos.find((x) => x.to === k);
      const t0 = now + q.arrive + 200;
      o.grow = { t0, dur: 620, promo: true };
      o.spin = { t0, dur: 620 };
      addRing(o.base.x, o.base.z, 0xe0a458, now + q.arrive, 700, 0.5, 1.5, 0.6);
      addRing(o.base.x, o.base.z, 0xe0a458, now + q.arrive + 240, 700, 0.5, 1.8, 0.35);
      addSparks(o.base.x, o.base.z, now + q.arrive + 120, 14, 0xf0c27a);
    } else {
      o.grow = { t0: now + 140, dur: 260 };
    }
    o.group.scale.setScalar(0.001);
    nextObjs.set(k, o);
  }
  objs = nextObjs;
  return true;
}

// Bewegungsstile: dezent, aber unterscheidbar. Dauer in ms je Entfernung (Felder).
const MOVE_STYLE = {
  pawn:   { kind: "walk",  hop: 0.06,  stepsPer: 1.8, roll: 0.085, dur: (d) => clamp(320 + 70 * d, 380, 640) },
  king:   { kind: "walk",  hop: 0.028, stepsPer: 1.1, roll: 0.05,  dur: (d) => clamp(440 + 80 * d, 500, 760) },
  rook:   { kind: "slide", dur: (d) => clamp(380 + 62 * d, 440, 860) },
  bishop: { kind: "glide", float: 0.03, sway: 0.075, dur: (d) => clamp(360 + 60 * d, 420, 800) },
  queen:  { kind: "glide", float: 0.07, sway: 0.035, dur: (d) => clamp(350 + 55 * d, 420, 780) },
  knight: { kind: "jump",  hop: 0.62,  dur: (d) => clamp(430 + 45 * d, 480, 620) },
};

// --- kleine Effekte ----------------------------------------------------------
let fxGeo = null;
function fxAssets() {
  if (fxGeo) return fxGeo;
  fxGeo = {
    ring: new T.RingGeometry(0.40, 0.48, 48).rotateX(-Math.PI / 2),
    dot: new T.CircleGeometry(0.045, 10).rotateX(-Math.PI / 2),
  };
  return fxGeo;
}
function fxMat(color, opacity) {
  return new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
}
// Ring, der sich auf dem Brett ausbreitet und verblasst
function addRing(x, z, color, t0, dur, from, to, alpha) {
  const m = new T.Mesh(fxAssets().ring, fxMat(color, 0));
  m.position.set(x, 0.016, z); m.renderOrder = 6; m.visible = false;
  fxRoot.add(m);
  fx.push({ m, t0, dur, step: (t) => {
    m.visible = true;
    const e = 1 - Math.pow(1 - t, 3);
    m.scale.setScalar(from + (to - from) * e);
    m.material.opacity = alpha * (1 - t);
  } });
}
// ein paar Staubkoerner, die nach aussen rollen
function addDust(x, z, t0, n, dirx, dirz) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    let vx = Math.cos(a), vz = Math.sin(a);
    if (dirx || dirz) { vx += dirx * 0.8; vz += dirz * 0.8; }
    const sp = 0.35 + Math.random() * 0.35;
    const m = new T.Mesh(fxAssets().dot, fxMat(0xd9d2c4, 0));
    m.position.set(x, 0.02, z); m.renderOrder = 6; m.visible = false;
    fxRoot.add(m);
    fx.push({ m, t0, dur: 420 + Math.random() * 180, step: (t) => {
      m.visible = true;
      const e = 1 - Math.pow(1 - t, 2);
      m.position.set(x + vx * sp * e, 0.02 + Math.sin(Math.PI * t) * 0.05, z + vz * sp * e);
      m.scale.setScalar(1 - 0.5 * t);
      m.material.opacity = 0.55 * (1 - t);
    } });
  }
}
// kleine Funken, die aufsteigen (Umwandlung, Rochade)
let sparkGeo = null;
function addSparks(x, z, t0, n, color) {
  if (!sparkGeo) sparkGeo = new T.IcosahedronGeometry(0.028, 0);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.12 + Math.random() * 0.3;
    const h = 0.6 + Math.random() * 0.7, drift = 0.15 + Math.random() * 0.2;
    const m = new T.Mesh(sparkGeo, fxMat(color, 0));
    m.renderOrder = 7; m.visible = false;
    fxRoot.add(m);
    fx.push({ m, t0: t0 + Math.random() * 160, dur: 650 + Math.random() * 300, step: (t) => {
      m.visible = true;
      const e = 1 - Math.pow(1 - t, 2);
      m.position.set(x + Math.cos(a) * (r + drift * e), 0.05 + h * e, z + Math.sin(a) * (r + drift * e));
      m.scale.setScalar(1.2 - 0.8 * t);
      m.material.opacity = 0.9 * (1 - t * t);
    } });
  }
}

// Splitter: kleine Brocken in Figurfarbe fliegen nach vorn/aussen, fallen, prallen einmal auf
let shardGeo = null;
function addShards(x, z, t0, h, srcMat, dx, dz, n) {
  if (!shardGeo) shardGeo = new T.IcosahedronGeometry(1, 0);
  for (let i = 0; i < n; i++) {
    const mat = srcMat && srcMat.clone ? srcMat.clone() : new T.MeshStandardMaterial({ color: 0x888888, roughness: 0.55 });
    mat.transparent = true; mat.opacity = 1; mat.clippingPlanes = null;
    const m = new T.Mesh(shardGeo, mat);
    const sz = 0.045 + Math.random() * 0.06;
    m.scale.setScalar(sz); m.visible = false; m.castShadow = true;
    fxRoot.add(m);
    const a = Math.random() * Math.PI * 2, y0 = 0.05 + Math.random() * h * 0.9;
    const out = 0.6 + Math.random() * 1.1, fwd = 0.8 + Math.random() * 1.4;
    const vx = Math.cos(a) * out + dx * fwd, vz = Math.sin(a) * out + dz * fwd, vy = 1.2 + Math.random() * 2.2;
    const sx = (Math.random() - 0.5) * 14, sy = (Math.random() - 0.5) * 14;
    const px = x + Math.cos(a) * 0.12, pz = z + Math.sin(a) * 0.12;
    const dur = 1100 + Math.random() * 400;
    fx.push({ m, t0, dur, step: (t) => {
      m.visible = true;
      const s = t * dur / 1000, G = 9.5;
      let y = y0 + vy * s - 0.5 * G * s * s, k = 1;
      const tHit = (vy + Math.sqrt(vy * vy + 2 * G * (y0 - sz))) / G;   // Aufprall auf dem Brett
      if (s > tHit) {
        const s2 = s - tHit, vb = 0.3 * G * tHit - 0.3 * vy;          // kleiner Rueckprall
        y = sz + Math.max(0, vb * s2 - 0.5 * G * s2 * s2);
        k = 0.35;                                                     // Reibung: deutlich langsamer
      }
      const sh = s > tHit ? tHit + (s - tHit) * k : s;
      m.position.set(px + vx * sh, Math.max(sz, y), pz + vz * sh);
      m.rotation.set(sx * sh, sy * sh, 0);
      m.material.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    } });
  }
}

// Turm zerbricht in Bruchstuecke des echten Modells: die Figur wird mehrfach geklont,
// jeder Klon zeigt per Schnittebenen nur ein Stueck (4 Lagen x 2 Haelften). Funktioniert
// mit jedem Figurenset, weil nichts am Modell selbst vorbereitet sein muss.
function shatterModel(d, t0) {
  const src = d.o.group;
  if (!renderer || !T.Plane || !T.Matrix4) return false;
  renderer.localClippingEnabled = true;
  src.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(src);
  const y0 = Math.max(0, box.min.y), y1 = box.max.y, H = y1 - y0;
  if (!(H > 0.05)) return false;
  const cx = d.o.base.x, cz = d.o.base.z, [dx, dz] = d.dir;
  const px = -dz, pz = dx;                                         // quer zur Stossrichtung
  const L = 4, cuts = [0, 0.3, 0.52, 0.74, 1];                     // Lagen von unten nach oben
  for (let li = 0; li < L; li++) {
    const ya = y0 + H * cuts[li], yb = y0 + H * cuts[li + 1];
    for (let si = -1; si <= 1; si += 2) {
      const worldPlanes = [
        new T.Plane(new T.Vector3(0, 1, 0), -ya),
        new T.Plane(new T.Vector3(0, -1, 0), yb),
        new T.Plane(new T.Vector3(px * si, 0, pz * si), -(px * cx + pz * cz) * si),
      ];
      const pivot = new T.Group();
      const ccy = (ya + yb) / 2, ccx = cx + px * si * 0.12, ccz = cz + pz * si * 0.12;
      pivot.position.set(ccx, ccy, ccz);
      const piece = src.clone(true);
      piece.visible = true;
      // Klon relativ zum Drehpunkt platzieren (gleiche Weltlage wie das Original)
      piece.position.set(src.position.x - ccx, src.position.y - ccy, src.position.z - ccz);
      piece.quaternion.copy(src.quaternion); piece.scale.copy(src.scale);
      pivot.add(piece);
      fxRoot.add(pivot);
      pivot.updateMatrixWorld(true);
      const inv = new T.Matrix4().copy(piece.matrixWorld).invert();
      const local = worldPlanes.map((pl) => pl.clone().applyMatrix4(inv));
      const live = worldPlanes.map((pl) => pl.clone());
      const mats = [];
      piece.traverse((n) => {
        if (!n.isMesh) return;
        if (n.userData.umriss) { n.visible = false; return; }   // Vorschau "geister": Umriss-Huelle weglassen
        const m0 = Array.isArray(n.material) ? n.material[0] : n.material;
        const m = m0.clone();
        m.clippingPlanes = live; m.side = T.DoubleSide; m.transparent = true; m.opacity = 1;
        n.material = m; n.castShadow = false;        // kein eigener Schatten-Shader noetig
        mats.push(m);
      });
      pivot.visible = true;            // sofort sichtbar: nahtloser Wechsel vom ganzen Turm zu den Stuecken
      const ox = px * si * 0.04 + dx * 0.01 * (li - 1.5), oz = pz * si * 0.04 + dz * 0.01 * (li - 1.5), oy = 0.012 * li;
      // Flugbahn: oben mehr Schwung (das "Gebaeude" kippt nach vorn weg), Haelften auseinander
      const k = (li + 0.5) / L;
      const vf = 1.3 + 1.6 * k + Math.random() * 0.6, vs = 0.45 + Math.random() * 0.5;
      const vx = dx * vf + px * si * vs, vz = dz * vf + pz * si * vs, vy = 0.6 + 2.2 * k + Math.random() * 0.8;
      const ax = new T.Vector3(px + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.5, pz + (Math.random() - 0.5) * 0.6).normalize();
      const spin = (3 + 5 * k + Math.random() * 3) * (Math.random() < 0.85 ? 1 : -1);
      const half = (yb - ya) / 2, dur = 1300 + Math.random() * 300;
      const q0 = pivot.quaternion.clone(), qd = new T.Quaternion();
      fx.push({ m: pivot, t0, dur, dispose: () => { fxRoot.remove(pivot); for (const m of mats) m.dispose(); },
        step: (t) => {
          pivot.visible = true;
          // erst kurz anreissen (Risse oeffnen sich, der Turm bebt), dann auseinanderfliegen
          const CR = 0.11, raw = t * dur / 1000;
          if (raw < CR) {
            const c = raw / CR, e = c * c * (3 - 2 * c), j = 0.03 * Math.sin(raw * 90) * (1 - c * 0.5);
            pivot.position.set(ccx + ox * e, ccy + oy * e, ccz + oz * e);
            qd.setFromAxisAngle(ax, j);
            pivot.quaternion.copy(q0).multiply(qd);
            pivot.updateMatrixWorld(true);
            for (let i = 0; i < 3; i++) live[i].copy(local[i]).applyMatrix4(piece.matrixWorld);
            return;
          }
          const sT = raw - CR, G = 9.5, floor = Math.max(0.06, half * 0.6);
          const tHit = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0, ccy - floor))) / G;
          let y, sh, rs;
          if (sT <= tHit) { y = ccy + vy * sT - 0.5 * G * sT * sT; sh = sT; rs = sT; }
          else {
            const s2 = sT - tHit, vb = 0.25 * (G * tHit - vy);
            y = floor + Math.max(0, vb * s2 - 0.5 * G * s2 * s2);
            sh = tHit + s2 * 0.3 * Math.exp(-s2 * 2); rs = tHit + s2 * 0.35;
          }
          pivot.position.set(ccx + ox + vx * sh, Math.max(floor, y + oy), ccz + oz + vz * sh);
          qd.setFromAxisAngle(ax, spin * rs * (sT <= tHit ? 1 : 1));
          pivot.quaternion.copy(q0).multiply(qd);
          pivot.updateMatrixWorld(true);
          for (let i = 0; i < 3; i++) live[i].copy(local[i]).applyMatrix4(piece.matrixWorld);
          const op = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
          for (const m of mats) m.opacity = op;
        } });
    }
  }
  return true;
}

function stepFx(now) {
  if (!fx.length) return;
  fx = fx.filter((f) => {
    const t = (now - f.t0) / f.dur;
    if (t < 0) return true;
    if (t >= 1) { if (f.dispose) f.dispose(); else { fxRoot.remove(f.m); f.m.material.dispose(); } return false; }
    f.step(t);
    return true;
  });
}
function clearFx() {
  for (const f of fx) { if (f.dispose) f.dispose(); else { fxRoot.remove(f.m); f.m.material.dispose(); } }
  fx = [];
  shake = null;
}

// --- Matt: der Koenig zittert kurz und kippt dann um (bleibt liegen) ---------
function startMate(kingKey, attackerKey) {
  if (!ground || !objs.size) return false;
  let key = kingKey;
  if (!key || !objs.get(key)) {
    const col = ground.state.turnColor;
    for (const o of objs.values()) if (o.role === "king" && o.color === col) key = o.key;
  }
  const o = key && objs.get(key);
  if (!o) return false;
  const now = clock();
  // erst wenn der letzte Zug angekommen ist
  let ready = now;
  for (const p of objs.values()) if (p.anim) ready = Math.max(ready, p.anim.t0 + p.anim.dur);
  const t0 = ready + 120;
  // Kipprichtung: weg von der mattsetzenden Figur
  let dx = 1, dz = 0;
  const atk = attackerKey || (ground.state.lastMove || [])[1];
  if (atk && atk !== key) {
    const ax = keyX(atk), az = keyZ(atk);
    const vx = o.base.x - ax, vz = o.base.z - az, l = Math.hypot(vx, vz) || 1;
    dx = vx / l; dz = vz / l;
  } else {
    const r = Math.random() * Math.PI * 2; dx = Math.cos(r); dz = Math.sin(r);
  }
  o.mate = { t0, dx, dz, dusted: false };
  addRing(o.base.x, o.base.z, 0xd1685f, t0, 650, 0.6, 1.5, 0.75);
  addRing(o.base.x, o.base.z, 0xd1685f, t0 + 260, 650, 0.6, 1.7, 0.45);
  const a = atk && objs.get(atk);
  if (a && a !== o) a.cheer = { t0: t0 + 60 };
  return true;
}

function startPromoOut(o, now) {
  o.group.userData.b3dKey = null;
  makeFadeable(o.group);
  dying.push({ o, t0: now, dur: 520, dir: null, p0: null, promo: true });
}

// Material erst zum Verblassen auf transparent umstellen: vorher behaelt die
// Figur ihren Schatten (sonst "ploppt" er beim Zugbeginn weg)
function makeFadeable(g) {
  g.traverse(n => {
    if (n.isMesh && !n.userData.fadeClone) {
      n.material = n.material.clone();
      n.material.transparent = true;
      n.userData.fadeClone = true;
    }
  });
}

// Shader fuer transparente Varianten vorab bauen - sonst stockt der erste
// Schlag kurz, weil WebGL das Programm erst dann kompiliert
let prewarmedFor = null;
// Shader-Varianten fuer Ausblenden und Zerschmettern vorab bauen und die Materialien
// behalten: ein entsorgtes Material gibt sein Shaderprogramm frei, dann wuerde es beim
// naechsten Schlag erneut kompiliert (sichtbares Stocken).
let warmKeep = [];
function prewarmFade() {
  if (!renderer || !camera || !objs.size || prewarmedFor === curSet) return;
  prewarmedFor = curSet;
  for (const m of warmKeep) m.dispose();
  warmKeep = [];
  renderer.localClippingEnabled = true;
  const planes = [new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Plane(new T.Vector3(0, -1, 0), 1), new T.Plane(new T.Vector3(1, 0, 0), 0)];
  const tmp = new T.Group();
  const seen = new Set();
  for (const o of objs.values()) {
    o.group.traverse(n => {
      if (!n.isMesh || seen.has(n.material)) return;
      seen.add(n.material);
      const m = n.material.clone(); m.transparent = true; m.opacity = 0.5;
      const mesh = new T.Mesh(n.geometry, m); mesh.position.set(0, -50, 0);
      tmp.add(mesh); warmKeep.push(m);
    });
  }
  // Zerschmettern: Turm-Materialien beider Farben mit Schnittebenen (auch wenn gerade kein Turm steht)
  const seenClip = new Set(), clipTmp = new T.Group();
  for (const col of ["white", "black"]) {
    let rg = null;
    try { rg = createPiece("rook", col); } catch (e) { rg = null; }
    if (!rg) continue;
    rg.traverse(n => {
      if (!n.isMesh || !n.material || seenClip.has(n.material)) return;
      seenClip.add(n.material);
      const c = n.material.clone();
      c.clippingPlanes = planes; c.side = T.DoubleSide; c.transparent = true; c.opacity = 0.5;
      // compile() kennt die Schnittebenen nicht -> einmal unsichtbar winzig mitten im Bild rendern
      c.opacity = 0; c.depthWrite = false;
      const cm = new T.Mesh(n.geometry, c); cm.position.set(0, 0.3, 0); cm.scale.setScalar(0.0005);
      cm.frustumCulled = false;
      clipTmp.add(cm); warmKeep.push(c);
    });
  }
  scene.add(tmp);
  try { renderer.compile(scene, camera); } catch (e) { /* nur Optimierung */ }
  scene.remove(tmp);
  if (clipTmp.children.length) {
    scene.add(clipTmp);
    try { renderer.render(scene, camera); } catch (e) { /* nur Optimierung */ }
    scene.remove(clipTmp);
  }
}

// Zeitanteil der Zugbewegung, ab dem der Angreifer nur noch `gap` Felder vom Ziel entfernt ist
function contactT(kind, dist, gap) {
  if (dist <= gap) return 0.05;
  const ease = kind === "jump" ? (t) => t * t * (3 - 2 * t)
    : kind === "slide" ? (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
    : (t) => easeInOut(t);
  const want = 1 - gap / dist;
  for (let i = 1; i <= 60; i++) { const t = i / 60; if (ease(t) >= want) return t; }
  return 0.86;
}

// Ankunft mit Gewicht: Turm/Dame setzen spuerbar auf (Druckwelle, Staub, leichtes
// Beben der Kamera), der Koenig hinterlaesst einen ruhigen Staubring.
function landing(o, a, now) {
  const x = a.to.x, z = a.to.z;
  if (o.role === "rook" || o.role === "queen") {
    const k = a.capture ? 1.35 : 1;
    addRing(x, z, 0xe8dcc6, now, 420, 0.45, 1.15 * k, 0.42);
    addRing(x, z, 0xe8dcc6, now + 90, 620, 0.5, 1.6 * k, 0.2);
    addDust(x, z, now, 6, 0, 0);
    // (kein Kamera-Beben mehr - nur Druckwelle und Staub)
  } else if (o.role === "king") {
    addRing(x, z, 0xe8dcc6, now, 900, 0.5, 1.05, 0.3);
    addDust(x, z, now + 40, 4, 0, 0);
  }
}

// --- Schach: der Koenig zuckt weg, die angreifende Figur lehnt sich vor ---------
let lastCheckSig = "";
function watchCheck(now) {
  const st = ground.state;
  const sig = st.check ? st.check + "|" + lastPiecesSig : "";
  if (sig === lastCheckSig) return;
  lastCheckSig = sig;
  if (!st.check) return;
  const k = objs.get(st.check);
  if (!k) return;
  let ready = now;
  for (const p of objs.values()) if (p.anim) ready = Math.max(ready, p.anim.t0 + p.anim.dur);
  const atkKey = (st.lastMove || [])[1];
  const atk = atkKey && atkKey !== st.check ? objs.get(atkKey) : null;
  let dx = 0, dz = 1;
  if (atk) {
    const vx = k.base.x - keyX(atkKey), vz = k.base.z - keyZ(atkKey), l = Math.hypot(vx, vz) || 1;
    dx = vx / l; dz = vz / l;
    atk.threat = { t0: ready + 40, dur: 620, dx: -dx, dz: -dz };
  }
  k.flinch = { t0: ready + 60, dur: 560, dx, dz };
  addRing(k.base.x, k.base.z, 0xd1685f, ready + 60, 560, 0.55, 1.25, 0.55);
}

// --- Patt: beide Koenige zucken mit den Schultern ------------------------------
// Figuren, die nicht auf ihrem Feld stehen (z. B. nach abgelehntem Ziehen), zurueckgleiten lassen
function realign(now) {
  for (const [k, o] of objs) {
    if (k.startsWith("promo:") || o.anim) continue;
    const x = keyX(k), z = keyZ(k);
    if (Math.abs(o.base.x - x) + Math.abs(o.base.z - z) > 0.02) {
      o.anim = { from: o.base.clone(), to: new T.Vector3(x, 0, z), t0: now, dur: 240, hop: 0, kind: "drop", dx: 0, dz: 1 };
    }
  }
}

// Falscher Zug: Figur schuettelt den Kopf (Drehung hin und her)
function startNope(key) {
  const o = key && objs.get(key);
  if (!o) return false;
  o.nope = { t0: clock() + 60, dur: 620 };
  return true;
}

let staleWait = null;
function requestStalemate(cb) {
  let kings = 0;
  for (const o of objs.values()) if (o.role === "king") kings++;
  if (!kings && !pendingUser) return false;
  staleWait = { t: clock() + 140, real: performance.now(), cb };
  return true;
}
// wartet, bis alle Zug-, Schlag- und Sterbeanimationen fertig sind
function pollStalemate(now) {
  if (!staleWait || now < staleWait.t) return;
  let busy = !!pendingUser || dying.length > 0;
  for (const o of objs.values()) if (o.anim || o.grow || (o.settle && now - o.settle.t0 < 350)) busy = true;
  if (busy && performance.now() - staleWait.real < 5000) return;
  const cb = staleWait.cb; staleWait = null;
  if (startStalemate() && typeof cb === "function") cb();
}

function startStalemate() {
  if (!objs.size) return false;
  let ready = clock();
  for (const p of objs.values()) if (p.anim) ready = Math.max(ready, p.anim.t0 + p.anim.dur);
  let n = 0;
  for (const o of objs.values()) {
    if (o.role !== "king") continue;
    o.shrug = { t0: ready + 150 + n * 180, dur: 1000 };
    addRing(o.base.x, o.base.z, 0x9aa5b1, ready + 150 + n * 180, 800, 0.55, 1.3, 0.35);
    n++;
  }
  return n > 0;
}

// Sterbe-Animation: haengt von der geschlagenen Figur ab - schlaegt ein Turm,
// wird sie vom Brett gekickt.
const DEATH_DUR = { pawn: 760, knight: 980, bishop: 1050, rook: 950, queen: 650, king: 950, kick: 1050, shatter: 160, sink: 620 };
// ungefaehrer Radius je Figur (Springerkopf ragt nach vorn) - Summe = Beruehrabstand
const TOUCH_R = { pawn: 0.27, knight: 0.37, bishop: 0.29, rook: 0.31, queen: 0.32, king: 0.33 };
const touchDist = (a, b) => (TOUCH_R[a] || 0.3) + (TOUCH_R[b] || 0.3);
function startDying(o, t0, dir, attacker, attObj) {
  o.group.userData.b3dKey = null;
  if (!dir) { dying.push({ o, t0, dur: 520, dir: null, p0: null }); return; }
  const style = attacker === "rook" ? "kick" : attacker === "queen" && o.role === "rook" ? "shatter" : attacker === "king" ? "sink"
    : (DEATH_DUR[o.role] ? o.role : "pawn");
  const d = { o, t0, dur: DEATH_DUR[style], dir, p0: null, style, att: attObj || null, spin: Math.random() < 0.5 ? -1 : 1,
    push: 0, touch: touchDist(attObj ? attObj.role : "pawn", o.role) };
  // Kontakt erst, wenn der Angreifer das Opfer wirklich erreicht (Abstand), spaetestens kurz nach der Rechnung
  if (d.att) { d.tLate = t0 + 220; d.t0 = Infinity; }
  if (style === "bishop" || style === "shatter") {
    const box = new T.Box3().setFromObject(o.group);
    d.hc = Math.max(0.2, (box.max.y - box.min.y) * 0.5);
  }
  if (style === "sink") d.reach = 0.6;     // Koenig: Opfer versinkt schon, waehrend er herankommt
  if (style === "shatter") {
    // Material der Figur (inkl. Textur) fuer Truemmer und Splitter
    o.group.traverse((n) => { if (!d.mat && n.isMesh && n.material && !n.userData.umriss) d.mat = Array.isArray(n.material) ? n.material[0] : n.material; });
  }
  if (style === "kick") {
    // Strecke bis ueber den Brettrand hinaus
    const x = o.base.x, z = o.base.z;
    const tx = dir[0] > 1e-3 ? (4.6 - x) / dir[0] : dir[0] < -1e-3 ? (-4.6 - x) / dir[0] : 99;
    const tz = dir[1] > 1e-3 ? (4.6 - z) / dir[1] : dir[1] < -1e-3 ? (-4.6 - z) / dir[1] : 99;
    d.reach = Math.min(tx, tz) + 1.4;
  }
  dying.push(d);
  if (!d.att) deathFx(d, t0);
}
function deathFx(d, t0) {
  const o = d.o, dir = d.dir, style = d.style;
  if (fxRoot) {
    addRing(o.base.x, o.base.z, 0xe8dcc6, t0, 520, 0.5, style === "kick" ? 1.5 : 1.25, 0.5);
    addDust(o.base.x, o.base.z, t0, style === "kick" ? 10 : 7, dir[0], dir[1]);
    if (style === "rook" || style === "king") {
      // Aufschlag des umfallenden Turms: Staub dort, wo die Spitze aufs Brett trifft
      const ti = t0 + 0.6 * d.dur, hx = o.base.x + dir[0] * 0.85, hz = o.base.z + dir[1] * 0.85;
      addDust(hx, hz, ti, 11, dir[0], dir[1]);
      addRing(hx, hz, 0xe8dcc6, ti, 480, 0.35, 1.1, 0.45);
    }
    if (style === "queen") addSparks(o.base.x, o.base.z, t0 + 80, 8, 0xd9d2c4);
    if (style === "shatter") {
      let ok = false;
      try { ok = shatterModel(d, t0); } catch (err) { console.warn("[board3d] Zerschmettern:", err); }
      addShards(o.base.x, o.base.z, t0, d.hc * 2, d.mat, dir[0], dir[1], ok ? 10 : 20);
      addSparks(o.base.x, o.base.z, t0, 10, 0xfff1d0);
      addRing(o.base.x, o.base.z, 0xfff1d0, t0, 380, 0.3, 1.6, 0.6);
    }
    if (style === "sink") {
      addRing(o.base.x, o.base.z, 0xd9b45a, t0, 900, 0.25, 0.9, 0.55);
      addRing(o.base.x, o.base.z, 0xd9b45a, t0 + 260, 900, 0.2, 0.7, 0.4);
    }
  }
}

// Pose der sterbenden Figur zum Zeitpunkt t (0..1). Liefert Verschiebung, Kippen,
// Drehung um die Hochachse, Skalierung und ab wann sie verblasst.
const sm = (t) => t * t * (3 - 2 * t);
const outQ = (u) => 1 - Math.pow(1 - u, 3) * (1 + 3 * u);      // Start/Ende ohne Ruck
function deathPose(d, t) {
  const r = { slide: 0, lift: 0, pitch: 0, roll: 0, yaw: 0, sx: 1, sy: 1, fadeAt: 0.6 };
  const hit = t < 0.07 ? Math.sin((t / 0.07) * Math.PI) : 0;    // kurzer Kontakt-Stauch
  r.sx = 1 + 0.05 * hit; r.sy = 1 - 0.08 * hit;
  switch (d.style) {
    case "kick": {                                               // Turm kickt: im hohen Bogen vom Brett
      const e = outQ(clamp(t / 0.92, 0, 1));
      r.slide = d.reach * e;
      r.lift = 1.25 * Math.sin(Math.PI * e) + (e > 0.85 ? -0.6 * (e - 0.85) / 0.15 : 0);
      r.pitch = e * Math.PI * 3.2;                               // ueberschlaegt sich
      r.yaw = d.spin * e * 2.2;
      r.fadeAt = 0.8;
      break;
    }
    case "shatter": {                                            // Dame faehrt hindurch: Figur zerspringt sofort in Splitter
      r.fadeAt = 0; r.hide = true;
      break;
    }
    case "sink": {                                               // Koenig: Opfer versinkt erhaben im Brett
      const e = t * t * (3 - 2 * t);
      r.lift = -1.25 * e;
      r.yaw = d.spin * 0.7 * e;
      r.fadeAt = 0.9;
      break;
    }
    case "knight": {                                             // stolpert zwei Hopser rueckwaerts, kippt dann seitlich um
      const hop = (t0, t1, h) => { const u = clamp((t - t0) / (t1 - t0), 0, 1); return h * Math.sin(Math.PI * u); };
      const step = (t0, t1) => sm(clamp((t - t0) / (t1 - t0), 0, 1));
      // erster Satz sofort beim Kontakt (ohne Anlauf), dann noch einer
      r.slide = 0.5 * outQ(clamp(t / 0.26, 0, 1)) + 0.25 * step(0.3, 0.52) + 0.12 * step(0.56, 0.85);
      r.lift = hop(0, 0.28, 0.14) + hop(0.32, 0.54, 0.08);
      // seitlich umkippen: beschleunigt wie ein fallender Koerper, kurzer Aufprall, liegt dann
      const fu = clamp((t - 0.52) / 0.2, 0, 1);
      let fall = Math.pow(fu, 2.2);
      if (t > 0.72) { const b = clamp((t - 0.72) / 0.14, 0, 1); fall = 1 - 0.07 * Math.sin(Math.PI * b) * (1 - b); }
      // beim Stolpern lehnt er sich zurueck (Oberteil bleibt hinten)
      r.pitch = 0.32 * Math.sin(Math.PI * clamp(t / 0.55, 0, 1)) * (1 - fu) + 0.15 * fu;
      r.roll = d.spin * 1.55 * fall;
      r.lift += 0.15 * Math.sin(1.55 * fall);                    // kippt ueber den Fussrand, sinkt nicht ins Brett
      r.fadeAt = 0.84;
      break;
    }
    case "bishop": {                                             // Laeufer: wird weggeschleudert und schlaegt ein Rad
      const e = outQ(clamp(t / 0.88, 0, 1));
      r.slide = 1.85 * e;
      r.lift = 0.75 * Math.sin(Math.PI * e);
      r.pitch = (Math.PI * 2 + 1.55) * clamp(e * 1.02, 0, 1);
      r.pivot = Math.sin(Math.PI * e);                          // mitten im Flug um die Mitte, Landung auf der Seite
      r.fadeAt = 0.7;
      break;
    }
    case "rook":
    case "king": {                                               // faellt starr wie ein Baum, federt beim Aufschlag nach
      const u = clamp((t - 0.03) / 0.57, 0, 1);
      let p = 1.55 * Math.pow(u, 2.2);                           // beschleunigt wie unter Schwerkraft
      if (t > 0.6) {
        const b = clamp((t - 0.6) / 0.25, 0, 1);
        p = 1.55 - 0.14 * Math.abs(Math.sin(Math.PI * 2 * b)) * (1 - b);
      }
      r.pitch = p;
      r.slide = 0.06 * sm(clamp(t / 0.3, 0, 1));
      r.fadeAt = 0.74;
      break;
    }
    case "queen": {                                              // faellt sofort, mit Vierteldrehung nach hinten
      const e = outQ(clamp(t / 0.9, 0, 1));
      r.slide = 0.55 * e;
      r.lift = 0.14 * Math.sin(Math.PI * clamp(e * 1.2, 0, 1));
      r.pitch = 1.55 * clamp(e * 1.3, 0, 1);
      r.yaw = d.spin * (Math.PI / 2) * e;
      r.fadeAt = 0.62;
      break;
    }
    default: {                                                   // Bauer: weggestossen, kippt um, rollt aus
      const e = outQ(clamp(t / 0.9, 0, 1));
      r.slide = 0.8 * e;
      r.lift = 0.2 * Math.sin(Math.PI * clamp(e * 1.3, 0, 1));
      r.pitch = 1.55 * clamp(e * 1.4, 0, 1);
      r.roll = 0.25 * d.spin * clamp((e - 0.6) / 0.4, 0, 1);
      r.fadeAt = 0.6;
    }
  }
  return r;
}

function disposeDying(d) {
  dropBlob(d.o);
  pieceRoot.remove(d.o.group);
  d.o.group.traverse(n => { if (n.isMesh) n.material.dispose(); });
}

// Neigung einer Figur: pitch = nach vorn (in Laufrichtung dx/dz), roll = seitlich
function setTilt(group, dx, dz, pitch, roll) {
  // Drehvektor = pitch * (Achse quer zur Richtung) + roll * (Richtung)
  const vx = pitch * dz + roll * dx, vz = -pitch * dx + roll * dz;
  const ang = Math.hypot(vx, vz);
  if (ang < 1e-5) { group.quaternion.set(0, 0, 0, 1); return; }
  tiltAxis.set(vx / ang, 0, vz / ang);
  group.quaternion.setFromAxisAngle(tiltAxis, ang);
}

// Ruhe-Gesten: hoechstens eine Figur gleichzeitig, bevorzugt die Seite am Zug,
// alle 5-11 s. Springer/Laeufer/Dame/Koenig drehen den Kopf, Bauern hopsen kurz.
let idleActor = null, idleNext = 0;
const IDLE_GESTURE = {
  knight: { kind: "look", amp: 0.42, dur: 2200, alt: [{ kind: "paw", dur: 1300 }, { kind: "gallop", dur: 1500 }] },
  // v152: Laeufer kreiselt wie eine Muenze auf dem Fussrand bzw. macht einen kurzen Dash
  bishop: { kind: "look", amp: 0.3, dur: 2400, alt: [{ kind: "wobble", dur: 2900 }, { kind: "dash", dur: 1400 }] },
  // v152: Dame richtet sich auf und blickt ueber das Brett, goldener Hof am Fuss
  queen:  { kind: "look", amp: 0.26, dur: 2600, alt: [{ kind: "regal", dur: 3400 }] },
  // v159: Turm stampft schwer auf (Staubring) - passend zu seinem Gewicht
  rook:   { kind: "look", amp: 0.14, dur: 2600, alt: [{ kind: "stomp", dur: 1500 }] },
  // v152: Koenig gruebelt (Gedankenwolke) - nicht zufaellig, sondern erst nach
  // langer Ruhe ohne jede Eingabe (THINK_MS), spaeter schlaeft er ein (SLEEP_MS)
  king:   { kind: "think", dur: 3600 },
};
// Bauern bleiben ruhig

// --- v152: Hilfen fuer die neuen Gesten ------------------------------------
// Bildschirm-Rechts der Kamera auf dem Brett (fuer Sprechblase/Zzz)
function camRight() {
  if (!camera) return [1, 0];
  const e = camera.matrixWorld.elements, L = Math.hypot(e[0], e[2]) || 1;
  return [e[0] / L, e[2] / L];
}
// Dash-Richtung: eine der vier Diagonalen, bevorzugt zu einem freien Feld auf dem Brett
function dashDir(o) {
  const f = o.key.charCodeAt(0), r = +o.key[1], pcs = ground && ground.state.pieces;
  const opts = [];
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nf = f + a, nr = r + b;
    if (nf < 97 || nf > 104 || nr < 1 || nr > 8) continue;
    const nk = String.fromCharCode(nf) + nr;
    opts.push({ nk, free: !(pcs && pcs.has(nk)) });
  }
  const free = opts.filter((x) => x.free), pool = free.length ? free : opts;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  if (!pick) return [Math.SQRT1_2, Math.SQRT1_2];
  const vx = keyX(pick.nk) - keyX(o.key), vz = keyZ(pick.nk) - keyZ(o.key), L = Math.hypot(vx, vz) || 1;
  return [vx / L, vz / L];
}
// Gedankenwolke ueber dem Koenig: Punkte erscheinen nacheinander (manchmal "?")
function thinkBubble(o, A, t0) {
  const cv = document.createElement("canvas");
  cv.width = 160; cv.height = 128;
  const c = cv.getContext("2d");
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  const mat = new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false, opacity: 0 });
  const sp = new T.Sprite(mat);
  sp.renderOrder = 21; sp.visible = false;
  fxRoot.add(sp);
  const ask = Math.random() < 0.25;
  let drawn = -1;
  const draw = (dots) => {
    c.clearRect(0, 0, 160, 128);
    c.fillStyle = "rgba(244, 240, 232, 0.96)";
    c.strokeStyle = "rgba(20, 24, 29, 0.55)";
    c.lineWidth = 4;
    const blobs = [[72, 50, 30], [106, 46, 26], [46, 56, 22], [88, 28, 22], [128, 60, 18], [86, 70, 24]];
    c.beginPath();
    for (const [x, y, r] of blobs) { c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2); }
    c.stroke(); c.fill();                      // erst Rand, dann Fuellung -> nur Aussenkontur
    for (const [x, y, r] of [[34, 96, 9], [18, 116, 6]]) {
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke(); c.fill();
    }
    c.fillStyle = "#2a2f36";
    if (ask) {
      c.font = "700 46px 'Space Grotesk', system-ui, sans-serif";
      c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText("?", 86, 52);
    } else {
      for (let i = 0; i < dots; i++) { c.beginPath(); c.arc(64 + i * 22, 52, 6.5, 0, Math.PI * 2); c.fill(); }
    }
    tex.needsUpdate = true;
  };
  const h = (curSet && curSet.heights.king) || 1.4;
  fx.push({ m: sp, t0, dur: A.dur, step: (t) => {
    const gone = o.idleAct !== A;                // Geste abgebrochen (Zug, Ziehen ...)
    sp.visible = true;
    const dots = ask ? 0 : 1 + (Math.floor((t * A.dur) / 420) % 3);
    if (dots !== drawn) { drawn = dots; draw(dots); }
    const [rx, rz] = camRight(), p = o.group.position;
    sp.position.set(p.x + rx * 0.42, p.y + h + 0.3, p.z + rz * 0.42);
    const pop = t < 0.14 ? easeOutBack(t / 0.14) : 1;
    sp.scale.set(0.66 * pop, 0.53 * pop, 1);
    const a = Math.min(1, t / 0.1) * Math.min(1, (1 - t) / 0.12);
    mat.opacity = gone ? Math.max(0, mat.opacity - 0.15) : a;
  }, dispose: () => { fxRoot.remove(sp); mat.dispose(); tex.dispose(); } });
}

// --- v152: Koenig schlaeft nach laengerer Ruhe ein (Zzz) -------------------
// Wer an einer Aufgabe gruebelt, soll nicht gehetzt werden: erst nach langer
// Zeit ganz ohne Eingabe (Zug, Klick, Taste, Mausbewegung, Mausrad)
const THINK_MS = 180000;             // 3 min: Koenig gruebelt (danach alle ~70 s wieder)
const SLEEP_MS = 360000;             // 6 min: Koenig schlaeft ein
let lastAct = 0, sleeper = null, sleepForced = false, zTex = null, thinkNext = 0;
function wakeUp(now) {
  lastAct = now;
  thinkNext = 0;
  if (!sleeper) return;
  const o = sleeper;
  sleeper = null; sleepForced = false;
  if (o.sleep) { o.sleep = null; if (objs.get(o.key) === o) o.cheer = { t0: now }; }   // kurz aufschrecken
}
function zTexture() {
  if (zTex) return zTex;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const c = cv.getContext("2d");
  c.font = "800 50px 'Space Grotesk', system-ui, sans-serif";
  c.textAlign = "center"; c.textBaseline = "middle";
  c.lineWidth = 6; c.strokeStyle = "rgba(20, 24, 29, 0.85)";
  c.strokeText("Z", 32, 35);
  c.fillStyle = "#cfe0f7";
  c.fillText("Z", 32, 35);
  zTex = new T.CanvasTexture(cv);
  zTex.colorSpace = T.SRGBColorSpace;
  return zTex;
}
function addZzz(o, t0, n) {
  const h = (curSet && curSet.heights.king) || 1.4;
  const mat = new T.SpriteMaterial({ map: zTexture(), transparent: true, depthTest: false, toneMapped: false, opacity: 0 });
  const sp = new T.Sprite(mat);
  sp.renderOrder = 21; sp.visible = false;
  fxRoot.add(sp);
  const wig = n % 2 ? 1 : -1, s0 = 0.13 + (n % 3) * 0.035;
  fx.push({ m: sp, t0, dur: 2700, step: (t) => {
    sp.visible = true;
    const [rx, rz] = camRight(), p = o.group.position;
    const side = 0.16 + 0.3 * t + 0.07 * Math.sin(t * Math.PI * 2) * wig;   // schraeg nach oben rechts
    sp.position.set(p.x + rx * side, p.y + h + 0.02 + 0.6 * t, p.z + rz * side);
    sp.scale.setScalar(s0 + 0.17 * t);
    mat.rotation = 0.3 * wig * t;
    mat.opacity = Math.min(1, t * 5) * (1 - t) * 0.95;
  }, dispose: () => { fxRoot.remove(sp); mat.dispose(); } });
}
function pollSleep(now) {
  if (drag) { wakeUp(now); return; }
  for (const o of objs.values()) if (o.anim || o.mate || o.grow) { wakeUp(now); return; }
  if (!lastAct) lastAct = now;
  if (!sleeper) {
    if (!(idleOn || sleepForced) || idleActor) return;
    if (!sleepForced && now - lastAct < SLEEP_MS) {
      if (idleOn && now - lastAct >= THINK_MS && now >= thinkNext) {
        thinkNext = now + 70000;
        const turn = ground && ground.state.turnColor;
        const k = [...objs.values()].find((x) => x.role === "king" && x.color === turn);
        if (k && !k.anim) {
          k.idleAct = { t0: now, kind: "think", amp: 0, dur: IDLE_GESTURE.king.dur, side: Math.random() < 0.5 ? -1 : 1 };
          idleActor = k;
        }
      }
      return;
    }
    const turn = ground && ground.state.turnColor, all = [...objs.values()];
    const o = all.find((x) => x.role === "king" && x.color === turn) || all.find((x) => x.role === "king");
    if (!o) return;
    sleeper = o;
    o.sleep = { t0: now, nextZ: now + 900, n: 0 };
    return;
  }
  const o = sleeper;
  if (objs.get(o.key) !== o || !o.sleep) { sleeper = null; return; }
  if (now >= o.sleep.nextZ) { addZzz(o, now, o.sleep.n++); o.sleep.nextZ = now + 1150 + Math.random() * 350; }
}
// Testlabor: bestimmte Geste an einer bestimmten Figur ausloesen
function forceGesture(key, kind) {
  const o = key ? objs.get(key) : null;
  if (!o) return false;
  const base = IDLE_GESTURE[o.role];
  if (!base) return false;
  const g = kind ? [base, ...(base.alt || [])].find((x) => x.kind === kind) || base : base;
  if (idleActor && idleActor !== o) idleActor.idleAct = null;
  o.idleAct = { t0: clock(), kind: g.kind, amp: g.amp || 0, dur: g.dur, side: Math.random() < 0.5 ? -1 : 1 };
  idleActor = o;
  idleNext = clock() + g.dur + 4000;
  return true;
}

function pickIdle(now) {
  if (!idleOn || idleActor || sleeper || now < idleNext || drag) return;
  for (const o of objs.values()) if (o.anim || o.settle || o.mate || o.grow) { idleNext = now + 1500; return; }
  const turn = ground && ground.state.turnColor;
  const all = [...objs.values()].filter(o => IDLE_GESTURE[o.role] && o.role !== "king");
  let pool = all.filter(o => o.color === turn);
  if (!pool.length || Math.random() < 0.25) pool = all;
  const o = pool[Math.floor(Math.random() * pool.length)];
  if (!o) return;
  let g = IDLE_GESTURE[o.role];
  if (!g) return;
  if (g.alt && Math.random() < 0.66) g = g.alt[Math.floor(Math.random() * g.alt.length)];
  o.idleAct = { t0: now, kind: g.kind, amp: g.amp || 0, dur: g.dur, side: Math.random() < 0.5 ? -1 : 1 };
  idleActor = o;
  idleNext = now + g.dur + 5000 + Math.random() * 6000;
}

function stepPieces(now, dt) {
  pollSleep(now);
  pickIdle(now);
  pollStalemate(now);
  watchCheck(now);
  const st = ground.state;
  const k = 1 - Math.exp(-dt / 70);
  const kp = 1 - Math.exp(-dt / 30);
  for (const o of objs.values()) {
    let pitch = 0, roll = 0, sq = 0, dx = 0, dz = 1;
    if (drag && drag.obj === o && drag.moved) {
      o.anim = null; o.settle = null;
    } else if (o.anim) {
      const a = o.anim;
      const t = clamp((now - a.t0) / a.dur, 0, 1);
      dx = a.dx; dz = a.dz;
      if (now < a.t0) {
        // Anlauf: kurz in die Knie / leicht zuruecklehnen, bevor es losgeht
        const p = 1 - (a.t0 - now) / 70;
        sq = -0.05 * p; pitch = -0.05 * p;
      } else if (a.kind === "jump") {
        const e = t * t * (3 - 2 * t);
        o.base.lerpVectors(a.from, a.to, e);
        o.base.y = Math.sin(Math.PI * t) * a.hop;
        pitch = 0.3 * Math.cos(Math.PI * t);            // vorn hoch beim Absprung, vorn runter beim Landen
        sq = 0.07 * Math.sin(Math.PI * t);              // im Flug gestreckt
        if (a.vault) {                                   // Rochade-Turm: kurzer Anlauf-Knicks, Rolle in der Luft
          pitch = 0.45 * Math.sin(Math.PI * t) - 0.15 * Math.cos(Math.PI * t);
          roll = 0.25 * Math.sin(2 * Math.PI * t);
          sq = 0.1 * Math.sin(Math.PI * t);
        }
      } else if (a.kind === "walk") {
        const e = easeInOut(t);
        o.base.lerpVectors(a.from, a.to, e);
        const ph = e * a.steps * Math.PI;               // Schrittphase
        const env = Math.sin(Math.PI * t);              // an Start/Ziel ruhig
        const sp = Math.sin(ph);
        o.base.y = sp * sp * a.hop * (0.35 + 0.65 * env);   // sin^2: weich ohne Knick am Boden
        roll = Math.sin(ph) * (a.style && a.style.roll || 0.085) * (0.3 + 0.7 * env);  // Wiegen
        pitch = 0.13 * Math.sin(2 * Math.PI * t);       // vorlehnen beim Anlaufen, zurueck beim Bremsen
      } else if (a.kind === "slide") {
        // Turm: schwer - langsamer Anlauf, kein Huepfen, leichtes Rattern, Nachfedern beim Bremsen
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        o.base.lerpVectors(a.from, a.to, e);
        o.base.y = 0;
        const env = Math.sin(Math.PI * t);
        pitch = -0.07 * Math.sin(2 * Math.PI * t);      // stemmt sich zurueck, dann nach vorn
        roll = 0.012 * Math.sin(now * 0.09) * env;      // Rattern auf dem Brett
        sq = -0.025 * env;
      } else if (a.kind === "glide") {
        // Laeufer/Dame: heben leicht ab und gleiten; Laeufer wiegt sich, Dame schwebt
        const e = easeInOut(t);
        o.base.lerpVectors(a.from, a.to, e);
        const env = Math.sin(Math.PI * t);
        o.base.y = (a.style.float || 0.04) * env;
        pitch = 0.07 * env;
        roll = (a.style.sway || 0.05) * Math.sin(2 * Math.PI * t);
        sq = 0.02 * env;
      } else {
        o.base.lerpVectors(a.from, a.to, easeInOut(t));
        o.base.y = Math.sin(Math.PI * t) * a.hop;
      }
      if (a.epSide && now >= a.t0) {
        // En passant: im Vorbeigehen seitlich zum geschlagenen Bauern ausholen
        const s = clamp((t - 0.3) / 0.45, 0, 1);
        roll += a.epSide * 0.24 * Math.pow(Math.sin(Math.PI * s), 2);
      }
      if (a.capture && now >= a.t0 && a.kind !== "drop" && !a.epSide) {
        // Schlagen: kurz vor dem Ziel nach vorn stossen
        const s = clamp((t - 0.6) / 0.4, 0, 1);
        pitch += 0.2 * Math.pow(Math.sin(Math.PI * s), 2);           // weich rein, weich raus
        if (t < 0.32) pitch -= 0.07 * Math.pow(Math.sin(Math.PI * t / 0.32), 2);   // ausholen   // ausholen
      }
      if (t >= 1 && o.promo) {
        // Umwandlung: der Bauer dreht sich nach oben weg, die neue Figur waechst nach
        o.base.copy(a.to);
        o.anim = null;
        objs.delete(o.promo.mapKey);
        startPromoOut(o, now);
        continue;
      }
      if (t >= 1) {
        o.base.copy(a.to);
        if (a.yaw) o.yawBack = { ang: a.yaw, t0: now + 120, dur: 420 };
        if (a.kind !== "drop") landing(o, a, now);
        if (a.kind !== "drop") {
          const amp = (a.kind === "jump" ? (a.vault ? 2.2 : 1.6) : a.kind === "slide" ? 1.3 : 1) * (a.capture ? 1.5 : 1);
          o.settle = { t0: now, dx, dz, amp };
          if (a.kind === "jump" || a.kind === "slide") addRing(a.to.x, a.to.z, 0xe8dcc6, now, 380, 0.55, 0.95, a.capture ? 0.32 : 0.2);
        }
        o.anim = null;
      }
    }
    if (!o.anim && o.settle) {
      // Ausschwingen nach der Ankunft: kurz stauchen und nachwippen
      const u = (now - o.settle.t0) / 1000;
      const d = Math.exp(-u * 9) * o.settle.amp;
      dx = o.settle.dx; dz = o.settle.dz;
      // beginnt bei 0 (sin) - sonst springt die Pose im Moment der Ankunft
      pitch = 0.07 * d * Math.sin(u * 26);
      sq = -0.06 * d * Math.sin(u * 30);
      if (u > 0.55) o.settle = null;
    }
    // Ruhe-Geste (optional): Drehung um die eigene Achse bzw. kleiner Hopser - kein Kippen
    let idleYaw = 0, idleY = 0, idleX = 0, idleZ = 0;
    if (o.idleAct) {
      const A = o.idleAct, u = (now - A.t0) / A.dur;
      // unterbrochen (Zug, Matt, Ziehen): Geste in 160 ms ausklingen lassen statt abrupt abzubrechen
      if (!A.cancelAt && (o.anim || o.mate || (drag && drag.obj === o))) A.cancelAt = now;
      const kc = A.cancelAt ? 1 - (now - A.cancelAt) / 160 : 1;
      if (u >= 1 || kc <= 0) { o.idleAct = null; if (idleActor === o) idleActor = null; }
      else if (u > 0) {
        const pB = pitch, sB = sq, dxB = dx, dzB = dz;
        const bell = Math.pow(Math.sin(Math.PI * u), 2);   // weich hin und zurueck
        if (A.kind === "hop") {
          const h = u < 0.2 ? 0 : Math.pow(Math.sin(Math.PI * (u - 0.2) / 0.8), 2);
          idleY = 0.045 * h;
          sq += u < 0.2 ? -0.03 * Math.sin(Math.PI * u / 0.2) : 0.02 * h;
        } else if (A.kind === "paw") {
          // Springer scharrt: zweimal kurz vorn aufstampfen, dabei leicht zur Seite gedreht
          const [fx, fz] = facing(o);
          dx = fx; dz = fz;
          const tap = u < 0.7 ? Math.max(0, Math.sin(u / 0.7 * Math.PI * 2)) : 0;
          pitch += 0.11 * tap * tap;
          idleYaw = 0.18 * A.side * bell;
          if (!A.dusted && u > 0.16) { A.dusted = true; addDust(o.base.x + fx * 0.3, o.base.z + fz * 0.3, now, 3, fx, fz); }
          if (!A.dusted2 && u > 0.5) { A.dusted2 = true; addDust(o.base.x + fx * 0.3, o.base.z + fz * 0.3, now, 3, fx, fz); }
        } else if (A.kind === "breathe") {
          // Bauer atmet zweimal tief durch: heben/strecken und leicht nach vorn nicken
          const [fx, fz] = facing(o);
          dx = fx; dz = fz;
          const br = Math.pow(Math.sin(u * Math.PI * 2), 2);      // zwei Atemzuege
          sq += 0.03 * br;
          pitch += 0.06 * br * (u < 0.5 ? 1 : 0.7);
          idleY = 0.008 * br;
          idleYaw = 0.07 * A.side * bell;
        } else if (A.kind === "gallop") {
          // Springer galoppiert auf seinem Feld in einem kleinen L: vor, vor, seitlich, zurueck
          const [fx, fz] = facing(o);
          const sx = -fz * A.side, sz = fx * A.side;             // seitlich
          const P = [[0, 0], [0.14, 0], [0.28, 0], [0.28, 0.16], [0, 0]];   // [vor, seit]
          const n = P.length - 1, f = u * n, i = Math.min(n - 1, Math.floor(f)), v = f - i;
          const e = v * v * (3 - 2 * v);
          const fw = P[i][0] + (P[i + 1][0] - P[i][0]) * e, sd = P[i][1] + (P[i + 1][1] - P[i][1]) * e;
          idleX = fx * fw + sx * sd; idleZ = fz * fw + sz * sd;
          const hop = Math.sin(Math.PI * v);
          idleY = 0.09 * hop * (i === n - 1 ? 0.7 : 1);
          // Galopp-Wippen: beim Absprung vorn hoch, bei der Landung vorn runter
          dx = fx; dz = fz;
          pitch += -0.12 * Math.sin(Math.PI * 2 * v) * Math.sin(Math.PI * u);
          sq += v < 0.12 || v > 0.88 ? -0.02 * hop : 0.015 * hop;
          idleYaw = 0.22 * A.side * Math.sin(Math.PI * clamp((u - 0.45) / 0.4, 0, 1));
          if (!A.dust || A.dust < i) { A.dust = i; if (i > 0) addDust(o.base.x + idleX, o.base.z + idleZ, now, 2, fx, fz); }
        } else if (A.kind === "bounce") {
          // Springer huepft zweimal leicht auf der Stelle
          const h = Math.abs(Math.sin(u * Math.PI * 2));
          idleY = 0.05 * h * h * (1 - u * 0.4);
          sq += 0.025 * h - 0.02 * (1 - h) * bell;
        } else if (A.kind === "stomp") {
          // Turm: duckt sich, hebt sich schwer ein Stueck an und stampft auf;
          // beim Aufsetzen Staubring und ein kurzes Nachfedern
          let h = 0;
          if (u < 0.28) { const c = u / 0.28; sq -= 0.05 * Math.sin(c * Math.PI / 2); }
          else if (u < 0.52) {
            const c = (u - 0.28) / 0.24;
            sq += (-0.05 + 0.09 * c) * (1 - c) + 0.03 * Math.sin(c * Math.PI);
            h = 0.1 * Math.sin(c * Math.PI);
          } else if (u < 0.7) {
            const c = (u - 0.52) / 0.18;
            sq -= 0.08 * Math.sin(c * Math.PI);
            if (!A.dusted) {
              A.dusted = true;
              addRing(o.base.x, o.base.z, 0xcbbfa8, now, 560, 0.35, 1.0, 0.35);
              addDust(o.base.x, o.base.z, now, 7, 0, 0);
            }
          } else {
            const c = (u - 0.7) / 0.3;
            sq += 0.02 * Math.sin(c * Math.PI * 2) * (1 - c);
          }
          idleY = h;
        } else if (A.kind === "wobble") {
          // Laeufer kippt auf den Fussrand und kreiselt wie eine Muenze (Euler-Scheibe):
          // Neigung klingt ab, das Kreiseln wird zum Schluss schneller
          if (A.ph0 === undefined) A.ph0 = Math.random() * Math.PI * 2;
          const env = u < 0.18 ? Math.sin((u / 0.18) * Math.PI / 2) : Math.pow(1 - (u - 0.18) / 0.82, 0.9);
          const tilt = 0.17 * env;
          const ph = A.ph0 + A.side * Math.PI * 2 * (0.9 * u + 2.2 * u * u * u);
          dx = Math.cos(ph); dz = Math.sin(ph);
          pitch += tilt;
          idleY = 0.21 * Math.sin(tilt);              // Rand bleibt auf dem Brett
          idleYaw = 0.5 * A.side * Math.sin(Math.PI * u);
          if (!A.clack && u > 0.95) { A.clack = true; addRing(o.base.x, o.base.z, 0xe8dcc6, now, 320, 0.5, 0.8, 0.18); }
        } else if (A.kind === "dash") {
          // Laeufer: kurz ducken, schneller Satz diagonal, abbremsen, gemuetlich zurueck
          if (!A.dir) A.dir = dashDir(o);
          const [ux, uz] = A.dir;
          dx = ux; dz = uz;
          let d = 0;
          if (u < 0.14) {
            const c = u / 0.14;
            sq -= 0.05 * Math.sin(c * Math.PI / 2); pitch -= 0.05 * c;
          } else if (u < 0.32) {
            const c = (u - 0.14) / 0.18;
            d = 1 - Math.pow(1 - c, 3);
            sq -= 0.05 * (1 - c); pitch += 0.14 * Math.sin(Math.PI * c);
            if (!A.dusted) { A.dusted = true; addDust(o.base.x, o.base.z, now, 4, -ux, -uz); }
          } else if (u < 0.55) {
            const c = (u - 0.32) / 0.23;
            d = 1 + 0.05 * Math.sin(Math.PI * c); pitch -= 0.07 * Math.sin(Math.PI * c);
          } else {
            const c = (u - 0.55) / 0.45;
            d = 1 - c * c * (3 - 2 * c);
          }
          idleX = ux * 0.24 * d; idleZ = uz * 0.24 * d;
        } else if (A.kind === "regal") {
          // Dame: richtet sich langsam auf, schwebt kaum merklich und blickt ueber
          // das Brett; zu ihren Fuessen breitet sich ein goldener Hof aus
          const up = Math.pow(Math.sin(Math.PI * u), 2);
          idleY = 0.03 * up;
          sq += 0.018 * up;
          idleYaw = 0.45 * A.side * Math.sin(Math.PI * u);
          if (!A.halo && u > 0.28) {
            A.halo = true;
            addRing(o.base.x, o.base.z, 0xe9c46a, now, 1600, 0.45, 1.3, 0.3);
            addSparks(o.base.x, o.base.z, now, 4, 0xf2d27a);
          }
        } else if (A.kind === "think") {
          // Koenig gruebelt: Kopf leicht schraeg, Blick nach oben, Gedankenwolke
          const [fx, fz] = facing(o);
          dx = fx; dz = fz;
          roll += 0.07 * A.side * bell;
          pitch -= 0.045 * bell;
          idleYaw = 0.12 * A.side * bell;
          if (!A.bubble) { A.bubble = true; thinkBubble(o, A, now); }
        } else {
          // zweimal schauen: hin, kurz verharren, zurueck
          idleYaw = A.amp * A.side * bell;
        }
        if (kc < 1) {
          pitch = pB + (pitch - pB) * kc; sq = sB + (sq - sB) * kc;
          idleYaw *= kc; idleY *= kc; idleX *= kc; idleZ *= kc;
          if (o.anim) { dx = dxB; dz = dzB; }
        }
      }
    }
    // v152: schlafender Koenig - Kopf sinkt nach vorn, atmet langsam
    if (o.sleep && !o.anim) {
      const e = clamp((now - o.sleep.t0) / 1500, 0, 1), ee = e * e * (3 - 2 * e);
      const [fx, fz] = facing(o);
      dx = fx; dz = fz;
      const br = 0.5 - 0.5 * Math.cos(2 * Math.PI * (now - o.sleep.t0) / 3400);
      pitch += (0.09 + 0.025 * br) * ee;
      sq += (-0.02 + 0.03 * br) * ee;
    }
    // Schach: Koenig zuckt vom Angreifer weg und faengt sich wieder
    if (o.flinch) {
      const u = (now - o.flinch.t0) / o.flinch.dur;
      if (u >= 1) o.flinch = null;
      else if (u > 0) {
        dx = o.flinch.dx; dz = o.flinch.dz;
        const kick = u < 0.18 ? Math.sin((u / 0.18) * Math.PI / 2) : Math.exp(-(u - 0.18) * 5) * Math.cos((u - 0.18) * 14);
        pitch += 0.16 * kick;
        sq -= 0.03 * Math.max(0, kick);
      }
    }
    // ... und der Angreifer lehnt sich drohend vor
    if (o.threat) {
      const u = (now - o.threat.t0) / o.threat.dur;
      if (u >= 1) o.threat = null;
      else if (u > 0) { dx = o.threat.dx; dz = o.threat.dz; pitch += 0.13 * Math.pow(Math.sin(Math.PI * u), 2); }
    }
    // Patt: Schulterzucken (kurz hoch, links-rechts, wieder runter)
    let shrugY = 0;
    if (o.shrug) {
      const u = (now - o.shrug.t0) / o.shrug.dur;
      if (u >= 1) o.shrug = null;
      else if (u > 0) {
        const up = Math.pow(Math.sin(Math.PI * Math.min(1, u / 0.85)), 2);
        shrugY = 0.05 * up;
        sq += 0.03 * up;
        const [fx, fz] = facing(o);
        dx = -fz; dz = fx;                               // quer zur Blickrichtung
        roll += 0.07 * Math.sin(u * Math.PI * 4) * up;
      }
    }
    let mateOff = null;
    if (o.mate && now >= o.mate.t0) {
      const u = now - o.mate.t0;
      dx = o.mate.dx; dz = o.mate.dz;
      if (u < 320) {                                   // Zittern
        roll = 0.045 * Math.sin(u * 0.07) * (1 - u / 320);
      } else {                                         // Umkippen mit kleinem Nachfedern
        const tt = Math.min(1, (u - 320) / 900);
        let ang;
        if (tt < 0.7) ang = 1.48 * Math.pow(tt / 0.7, 2);
        else { const sb = (tt - 0.7) / 0.3; ang = 1.48 - 0.13 * Math.sin(Math.PI * sb); }
        pitch = ang; roll = 0;
        const R = 0.24;                                // Drehpunkt an der Fusskante
        mateOff = [dx * R * (1 - Math.cos(ang)), R * Math.sin(ang) * 0.9];
        if (tt >= 0.7 && !o.mate.dusted) {
          o.mate.dusted = true;
          addDust(o.base.x + dx * 0.55, o.base.z + dz * 0.55, now, 8, dx, dz);
          addRing(o.base.x + dx * 0.55, o.base.z + dz * 0.55, 0xe8dcc6, now, 520, 0.5, 1.2, 0.4);
        }
      }
    }
    let cheerY = 0;
    if (o.cheer) {
      const u = (now - o.cheer.t0) / 420;
      if (u >= 1) o.cheer = null;
      else if (u > 0) cheerY = 0.09 * Math.sin(Math.PI * u);
    }
    const want = drag && drag.obj === o && drag.moved ? 0.35 : (st.selected === o.key && !o.anim ? 0.12 : 0);
    o.lift += (want - o.lift) * k;
    // Pose weich nachfuehren: die Phasen (Anlauf, Gehen, Ausschwingen) setzen
    // Neigung/Stauchung sonst mit kleinen Spruengen an. ~30 ms Glaettung
    // entfernt die Spruenge, ohne die Bewegung sichtbar zu verzoegern.
    if (o.pose === undefined) o.pose = { pitch: 0, roll: 0, sq: 0, dx: 0, dz: 1 };
    const P = o.pose;
    if (drag && drag.obj === o && drag.moved) { P.pitch = P.roll = P.sq = 0; }
    else {
      P.pitch += (pitch - P.pitch) * kp; P.roll += (roll - P.roll) * kp; P.sq += (sq - P.sq) * kp;
      if (dx || dz !== 1 || o.anim || o.settle || o.mate) { P.dx = dx; P.dz = dz; }
      if (mateOff) { P.pitch = pitch; P.roll = 0; }    // Matt-Pose ohne Glaettung (sonst traege)
    }
    let gy = 0;
    if (o.grow) {
      const t = clamp((now - o.grow.t0) / o.grow.dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      gy = (o.grow.drop || 0) * (1 - e) * (1 - e);
      o.group.scale.setScalar(Math.max(0.001, o.grow.drop ? e : easeOutBack(t)));
      if (o.grow.promo) gy = -0.15 * (1 - e);
      if (t >= 1) { o.group.scale.setScalar(1); o.grow = null; gy = 0; }
    } else {
      o.group.scale.set(1 - P.sq * 0.5, 1 + P.sq, 1 - P.sq * 0.5);   // Stauchen/Strecken, volumenneutral
    }
    const mx = mateOff ? mateOff[0] : 0, my = mateOff ? mateOff[1] : 0;
    o.group.position.set(o.base.x + mx * (mateOff ? 1 : 0), o.base.y + o.lift + gy + my + cheerY,
      o.base.z + (mateOff ? P.dz * 0.24 * (1 - Math.cos(P.pitch)) : 0));
    setTilt(o.group, P.dx, P.dz, P.pitch, P.roll);
    // Blick zum Ziel: beim Losgehen eindrehen, nach der Ankunft zurueckdrehen
    let yaw = 0;
    if (o.anim && o.anim.yaw) {
      const a = o.anim, lead = 90;
      const u = clamp((now - (a.t0 - lead)) / (lead + a.dur * 0.22), 0, 1);
      yaw = a.yaw * u * u * (3 - 2 * u);
    } else if (o.yawBack) {
      const u = (now - o.yawBack.t0) / o.yawBack.dur;
      if (u >= 1) o.yawBack = null;
      else yaw = o.yawBack.ang * (1 - (u <= 0 ? 0 : u * u * (3 - 2 * u)));
    }
    if (o.nope) {
      const u = (now - o.nope.t0) / o.nope.dur;
      if (u >= 1) o.nope = null;
      else if (u > 0) idleYaw += 0.32 * Math.sin(u * Math.PI * 3) * Math.pow(1 - u, 1.5);
    }
    if (yaw + idleYaw) o.group.rotateY(yaw + idleYaw);
    if (idleY + shrugY) o.group.position.y += idleY + shrugY;
    if (idleX || idleZ) { o.group.position.x += idleX; o.group.position.z += idleZ; }
    if (o.spin) {                                      // neue Figur nach Umwandlung: eine Drehung beim Erscheinen
      const u = (now - o.spin.t0) / o.spin.dur;
      if (u >= 1) o.spin = null;
      else if (u > 0) o.group.rotateY((1 - (1 - Math.pow(1 - u, 3))) * Math.PI * 2);
      if (u > 0 && u < 1) o.group.position.y += 0.18 * Math.sin(Math.PI * u);
    }
    updateBlob(o, 0);
  }
  stepFx(now);
  dying = dying.filter(d => {
    const t = clamp((now - d.t0) / d.dur, 0, 1);
    const g = d.o.group;
    if (!d.p0) d.p0 = g.position.clone();
    if (d.dir && d.att && d.t0 === Infinity) {
      const ap = d.att.group.position;
      const dist = Math.hypot(ap.x - d.p0.x, ap.z - d.p0.z);
      if (dist <= d.touch + 0.14 + (d.reach && d.style === "sink" ? d.reach : d.style === "shatter" ? 0.25 : 0) || now >= d.tLate || !d.att.anim) { d.t0 = now; deathFx(d, now); }
    }
    if (d.promo) {
      // Bauer schraubt sich nach oben, wird kleiner und verblasst
      const e = 1 - Math.pow(1 - t, 2);
      g.position.set(d.p0.x, d.p0.y + 0.55 * e, d.p0.z);
      g.quaternion.set(0, 0, 0, 1);
      g.rotateY(e * Math.PI * 3);
      g.scale.setScalar(Math.max(0.001, 1 - 0.85 * e));
      const f = clamp((t - 0.35) / 0.65, 0, 1);
      g.traverse(n => { if (n.isMesh) n.material.opacity = 1 - f; });
      updateBlob(d.o, f);
      if (t >= 1) { disposeDying(d); return false; }
      return true;
    }
    let fadeAt = 0.45;
    if (d.dir && now >= d.t0) {
      const r = deathPose(d, t);
      // Der Angreifer schiebt: die Modelle beruehren sich, durchdringen sich aber nicht.
      // (begrenzte Schubgeschwindigkeit, damit nichts springt)
      if (d.att && d.att.group && r.slide < 3 && d.style !== "shatter" && d.style !== "sink") {
        const ap = d.att.group.position;
        const proj = (ap.x - d.p0.x) * d.dir[0] + (ap.z - d.p0.z) * d.dir[1];
        const need = proj + d.touch;
        const dtp = Math.max(0, Math.min(64, now - (d.lastNow || now)));
        if (need > d.push) d.push = Math.min(need, d.push + dtp * 0.011);
        if (d.push > r.slide) r.slide = d.push;
      }
      d.lastNow = now;
      g.position.set(d.p0.x + d.dir[0] * r.slide, d.p0.y + r.lift, d.p0.z + d.dir[1] * r.slide);
      const td = r.tdir || d.dir;
      setTilt(g, td[0], td[1], r.pitch, r.roll);
      if (r.yaw) g.rotateY(r.yaw);
      if (r.pivot && d.hc) {
        // um die Figurenmitte drehen statt um den Fuss (Rad schlagen ohne den Angreifer zu streifen)
        const v = d.pv || (d.pv = new T.Vector3());
        v.set(0, d.hc, 0).applyQuaternion(g.quaternion);
        g.position.x -= r.pivot * v.x; g.position.y += r.pivot * (d.hc - v.y); g.position.z -= r.pivot * v.z;
      }
      g.scale.set(r.sx, r.sy, r.sx);
      if (r.hide) g.visible = false;
      fadeAt = r.fadeAt;
    } else if (!d.dir) {
      g.position.y = d.p0.y - 0.25 * t;
    }
    // Ausblenden in Echtzeit-Mindestdauer: die Endpose bleibt stehen, bis die Figur weg ist
    const fadeLen = d.style === "shatter" ? 60 : Math.max(420, (1 - fadeAt) * d.dur);
    const fade = d.dir ? (now >= d.t0 ? clamp((now - d.t0 - fadeAt * d.dur) / fadeLen, 0, 1) : 0)
                       : clamp((t - 0.45) / 0.55, 0, 1);
    if (fade > 0) {
      if (!d.faded) { d.faded = true; makeFadeable(g); g.traverse(n => { if (n.isMesh) n.castShadow = false; }); }
      g.traverse(n => { if (n.isMesh) n.material.opacity = 1 - fade * fade * (3 - 2 * fade); });
    }
    updateBlob(d.o, fade);
    if (d.dir ? fade >= 1 : t >= 1) { disposeDying(d); return false; }
    return true;
  });
  pollIdle(now);
}

// Warten, bis die Figuren fertig animiert sind (z. B. bevor der Gegner antwortet)
let idleWaiters = [];
function boardBusy(now) {
  if (pendingUser) return true;
  for (const o of objs.values()) if (o.anim || o.grow) return true;
  for (const d of dying) {
    if (d.t0 === Infinity) return true;
    if (d.dir && now - d.t0 < d.dur * 0.75) return true;      // Sterben ueberwiegend abgelaufen
  }
  return false;
}
function pollIdle(now) {
  if (!idleWaiters.length) return;
  const real = performance.now();
  if (boardBusy(now)) { for (const w of idleWaiters) w.quiet = 0; return; }
  const keep = [];
  for (const w of idleWaiters) {
    if (real - w.since < 160) { keep.push(w); continue; }      // erst die neue Stellung uebernehmen lassen
    if (!w.quiet) w.quiet = real;
    if (real - w.quiet >= 60) w.cb(); else keep.push(w);
  }
  idleWaiters = keep;
}
function whenIdle(cb) {
  if (!active || !shown) { cb(); return; }
  const w = { cb, since: performance.now(), quiet: 0 };
  let done = false;
  w.cb = () => { if (!done) { done = true; cb(); } };
  idleWaiters.push(w);
  setTimeout(() => { idleWaiters = idleWaiters.filter(x => x !== w); w.cb(); }, 3500);   // Sicherheitsnetz
}

function addHl(geo, mat, key, y) {
  const m = new T.Mesh(geo, mat);
  m.position.set(keyX(key), y, keyZ(key));
  m.renderOrder = 1;
  hlRoot.add(m);
}

function syncOverlays() {
  const st = ground.state;
  const sig = overlaySig(st);
  if (sig === lastOverlaySig) return;
  lastOverlaySig = sig;
  const cols = boardColors();
  const sk = currentStyle();
  if (sk !== styleKey) { applyStyle(sk); styleKey = sk; }
  const tk = st.orientation + cols.light + cols.dark + sk;
  if (boardTexKey !== tk) { drawBoardTexture(st.orientation, cols); boardTexKey = tk; }
  view.azTarget = st.orientation === "black" ? Math.PI : 0;

  hlRoot.clear();
  for (const k of st.lastMove || []) addHl(HL.plane, HL.lastMove, k, 0.002);
  if (st.check) addHl(HL.plane, HL.check, st.check, 0.004);
  const sel = st.selected;
  if (sel) {
    addHl(HL.plane, HL.selected, sel, 0.003);
    const dests = (st.movable && st.movable.showDests !== false && st.movable.dests &&
      st.movable.dests.get(sel)) || [];
    for (const d of dests) {
      if (st.pieces.has(d)) addHl(HL.ring, HL.dest, d, 0.005);
      else addHl(HL.dot, HL.dest, d, 0.005);
    }
  }
  if (hoverKey && hoverKey !== sel && isInteresting(hoverKey)) addHl(HL.plane, HL.hover, hoverKey, 0.0035);

  for (const c of shapeRoot.children) c.traverse(n => { if (n.isMesh && n.geometry !== HL.shapeRing) n.geometry.dispose(); });
  shapeRoot.clear();
  for (const s of [...(st.drawable.shapes || []), ...(st.drawable.autoShapes || [])]) {
    if (!s.orig) continue;
    if (s.customSvg) {
      const g = glyphSprite(s.customSvg, s.orig);
      if (g) shapeRoot.add(g);
      continue;
    }
    addShape(s.orig, s.dest, shapeMat(s.brush, st));
  }
  // Vorschau waehrend des Zeichnens
  if (drawing) addShape(drawing.orig, drawing.dest, shapeMat(drawing.brush, st));
}

function addShape(orig, dest, mat) {
  if (dest && dest !== orig) { shapeRoot.add(arrowMesh(orig, dest, mat)); return; }
  const m = new T.Mesh(HL.shapeRing, mat);
  m.position.set(keyX(orig), 0.02, keyZ(orig));
  m.renderOrder = 10;
  shapeRoot.add(m);
}

// Pinsel, die nur die App kennt (z. B. Movetrainer-Pfeile), aus Chessground uebernehmen
function shapeMat(brush, st) {
  if (HL.shapeMats[brush]) return HL.shapeMats[brush];
  const b = st && st.drawable && st.drawable.brushes && st.drawable.brushes[brush];
  if (!b || !b.color) return HL.shapeMats.green;
  HL.shapeMats[brush] = new T.MeshBasicMaterial({
    color: b.color, transparent: true, opacity: b.opacity != null ? Math.min(0.9, b.opacity) : 0.8,
    depthWrite: false, depthTest: false, toneMapped: false,
  });
  return HL.shapeMats[brush];
}

// "!"/"!!" aus app.js showGlyph(): Text + Farbe aus dem SVG lesen
function glyphSprite(svg, key) {
  const html = typeof svg === "string" ? svg : (svg && svg.html) || "";
  const txt = (html.match(/>([^<>]{1,3})<\/text>/) || [])[1];
  if (!txt) return null;
  const col = (html.match(/fill="(#[0-9a-fA-F]{3,8})"/) || [])[1] || "#63b57e";
  const ck = txt + col;
  if (!glyphTex[ck]) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const c = cv.getContext("2d");
    c.fillStyle = col;
    c.beginPath(); c.arc(64, 64, 60, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#14181d";
    c.font = "700 72px 'Space Grotesk', system-ui, sans-serif";
    c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(txt, 64, 70);
    const tex = new T.CanvasTexture(cv);
    tex.colorSpace = T.SRGBColorSpace;
    glyphTex[ck] = new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false });
  }
  const sp = new T.Sprite(glyphTex[ck]);
  const p = objs.get(key);
  const h = p ? ((curSet && curSet.heights[p.role]) || 0.8) : 0.3;
  sp.position.set(keyX(key) + 0.28, h + 0.12, keyZ(key));
  sp.scale.set(0.42, 0.42, 1);
  sp.renderOrder = 20;
  return sp;
}

function arrowMesh(orig, dest, mat) {
  const ax = keyX(orig), az = keyZ(orig), dx = keyX(dest) - ax, dz = keyZ(dest) - az;
  const L = Math.hypot(dx, dz), tip = L - 0.08, hw = 0.075, hh = 0.21, hl = 0.36;
  const sh = new T.Shape();
  sh.moveTo(0, -hw); sh.lineTo(tip - hl, -hw); sh.lineTo(tip - hl, -hh); sh.lineTo(tip, 0);
  sh.lineTo(tip - hl, hh); sh.lineTo(tip - hl, hw); sh.lineTo(0, hw); sh.closePath();
  const geo = new T.ShapeGeometry(sh);
  geo.rotateX(-Math.PI / 2);
  const m = new T.Mesh(geo, mat);
  m.position.set(ax, 0.02, az);
  m.rotation.y = Math.atan2(-dz, dx);
  m.renderOrder = 10;
  return m;
}

function isInteresting(key) {
  if (!ground) return false;
  const st = ground.state;
  const sel = st.selected;
  if (sel && st.movable && st.movable.dests && (st.movable.dests.get(sel) || []).includes(key)) return true;
  const p = st.pieces.get(key);
  if (!p) return false;
  const mc = st.movable && st.movable.color;
  return mc === "both" || mc === p.color;
}

// ---------------------------------------------------------------------------
// Kamera
// ---------------------------------------------------------------------------
let FIT_PTS = null;
function fitPoints() {
  if (FIT_PTS) return FIT_PTS;
  FIT_PTS = [];
  const fa = woodOn() ? 4.85 : 4.5, fy = woodOn() ? -0.5 : -0.34;   // v3D: Holzrahmen der Umgebung ist breiter
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    FIT_PTS.push(new T.Vector3(fa * sx, 0, fa * sz));
    FIT_PTS.push(new T.Vector3(fa * sx, fy, fa * sz));
    FIT_PTS.push(new T.Vector3(3.5 * sx, 1.4, 3.5 * sz));
  }
  return FIT_PTS;
}

function placeCamera(d, az, polar, tx, tz) {
  const sp = Math.sin(polar);
  camera.position.set(tx + d * sp * Math.sin(az), d * Math.cos(polar), tz + d * sp * Math.cos(az));
  camera.lookAt(tx, 0, tz);
  camera.updateMatrixWorld();
}

function extents() {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of fitPoints()) {
    tmpV.copy(p).project(camera);
    if (viewOff) {   // Glas-Ansicht: auf die Grundflaeche ohne Erweiterung zurueckrechnen
      tmpV.x = ((tmpV.x + 1) / 2 * viewOff.w + viewOff.x) / viewOff.fw * 2 - 1;
      tmpV.y = 1 - ((1 - tmpV.y) / 2 * viewOff.h + viewOff.y) / viewOff.fh * 2;
    }
    x0 = Math.min(x0, tmpV.x); x1 = Math.max(x1, tmpV.x);
    y0 = Math.min(y0, tmpV.y); y1 = Math.max(y1, tmpV.y);
  }
  return { x0, x1, y0, y1 };
}

// Abstand so waehlen, dass Brett + hohe Figuren genau ins (quadratische) Bild passen,
// und das Bild vertikal mittig ausrichten.
function fit(az, polar) {
  const key = az.toFixed(3) + "|" + polar.toFixed(3) + "|" + camera.aspect.toFixed(3) + "|" + (sceneOn() ? 1 : woodOn() ? 2 : 0);
  if (fitCache.key === key) return fitCache;
  let tx = 0, tz = 0, d = 14;
  for (let it = 0; it < 4; it++) {
    let lo = 3, hi = 90;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      placeCamera(mid, az, polar, tx, tz);
      const e = extents();
      const m = Math.max(-e.x0, e.x1, -e.y0, e.y1);
      if (m > fitMargin() || !isFinite(m)) lo = mid; else hi = mid;
    }
    d = hi;
    placeCamera(d, az, polar, tx, tz);
    const e = extents();
    const ymid = (e.y0 + e.y1) / 2;
    tx = clamp(tx - Math.sin(az) * ymid * 2.2, -1.5, 1.5);
    tz = clamp(tz - Math.cos(az) * ymid * 2.2, -1.5, 1.5);
  }
  fitCache = { key, d, tx, tz };
  return fitCache;
}

let snapUntil = 0;   // bis zu diesem Zeitpunkt springt die Kamera statt zu drehen

function snapCamera() {
  if (!ground) return;
  view.azTarget = ground.state.orientation === "black" ? Math.PI : 0;
  view.az = view.azTarget;
}

function updateCamera(dt) {
  // kuerzester Drehweg zum Ziel-Azimut (Brettorientierung)
  if (clock() < snapUntil) view.az = view.azTarget;
  let diff = view.azTarget - view.az;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  view.az += diff * (1 - Math.exp(-dt / 120));
  if (Math.abs(diff) < 1e-4) view.az = view.azTarget;
  const az = view.az + view.azOffset;
  const f = fit(az, view.polar);
  const zMin = minZoom(az, view.polar, f);          // v3D: beim Reinzoomen bleibt das ganze Brett im Bild
  if (view.zoom < zMin * 0.45) view.zoom = zMin * 0.45;   // 22.12.: mehr Zoom, das Brett darf dabei angeschnitten sein
  placeCamera(f.d * view.zoom, az, view.polar, f.tx, f.tz);
  if (shake) {
    const u = (clock() - shake.t0) / shake.dur;
    if (u >= 1 || u < 0) { if (u >= 1) shake = null; }
    else {
      const k = shake.amp * Math.pow(1 - u, 2) * f.d * view.zoom * 0.1;
      camera.position.y += Math.sin(u * 55) * k;
      camera.position.x += Math.sin(u * 41 + 1) * k * 0.5;
      camera.updateMatrixWorld();
    }
  }
}

// ---------------------------------------------------------------------------
// Eingabe
// ---------------------------------------------------------------------------
function setHover(key) {
  if (key === hoverKey) return;
  hoverKey = key;
  canvas.style.cursor = key && isInteresting(key) ? "pointer" : "default";
}

function inputBlocked() {
  return !ground || ground.state.viewOnly;
}

// Pinsel wie auf Lichess: normal gruen, Umschalt rot, Alt/Strg blau, beides gelb
function brushFor(e) {
  const m = (e.shiftKey ? 1 : 0) + (e.altKey || e.ctrlKey || e.metaKey ? 2 : 0);
  return ["green", "red", "blue", "yellow"][m];
}

function finishDrawing() {
  const d = drawing;
  drawing = null;
  lastOverlaySig = null;
  if (!d || !ground) return;
  const dest = d.dest && d.dest !== d.orig ? d.dest : undefined;
  const shapes = (ground.state.drawable.shapes || []).slice();
  const i = shapes.findIndex((s) => s.orig === d.orig && (s.dest && s.dest !== s.orig ? s.dest : undefined) === dest);
  if (i >= 0) {
    const old = shapes.splice(i, 1)[0];
    if (old.brush !== d.brush) shapes.push({ orig: d.orig, dest, brush: d.brush });   // Farbe wechseln
  } else {
    shapes.push({ orig: d.orig, dest, brush: d.brush });
  }
  ground.setShapes(shapes);
}

function onPointerDown(e) {
  if (!renderer || !ground) return;
  // Rechte Maustaste auf einem Feld: Pfeil/Kreis zeichnen. Daneben: drehen.
  if (e.button === 2 && ground.state.drawable && ground.state.drawable.enabled !== false) {
    const p = boardPoint(e);
    const k = p ? xzToKey(p.x, p.z) : null;
    if (k) {
      e.preventDefault();
      drawing = { orig: k, dest: k, brush: brushFor(e), pointerId: e.pointerId };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* egal */ }
      lastOverlaySig = null;
      return;
    }
  }
  const key = e.button === 0 ? pickKey(e) : null;
  if (e.button !== 0 || !key || inputBlocked()) {
    if (e.button === 0 && key) return;   // viewOnly: nichts tun
    orbit = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
    e.preventDefault();
    return;
  }
  e.preventDefault();
  const st = ground.state;
  // Linksklick aufs Brett loescht gezeichnete Pfeile (wie im 2D-Brett)
  if (st.drawable && st.drawable.eraseOnClick !== false && (st.drawable.shapes || []).length) ground.setShapes([]);
  const pendingDeselect = st.selected === key;
  if (!pendingDeselect) {
    const before = lastPiecesSig;
    ground.selectSquare(key);
    if (piecesSig(ground.state) !== before) pendingUser = performance.now();   // Klick-Zug ausgefuehrt
  }
  syncPieces(clock());
  const sel = ground.state.selected;
  drag = {
    obj: sel === key ? objs.get(key) || null : null,
    key, x0: e.clientX, y0: e.clientY, moved: false, pendingDeselect, pointerId: e.pointerId,
  };
  canvas.setPointerCapture(e.pointerId);
}

function onPointerMove(e) {
  if (!renderer) return;
  if (drawing && e.pointerId === drawing.pointerId) {
    const p = boardPoint(e);
    const k = p ? xzToKey(p.x, p.z) : null;
    if (k && k !== drawing.dest) { drawing.dest = k; lastOverlaySig = null; }
    return;
  }
  if (orbit && e.pointerId === orbit.pointerId) {
    const dx = e.clientX - orbit.x, dy = e.clientY - orbit.y;
    orbit.x = e.clientX; orbit.y = e.clientY;
    view.azOffset -= dx * 0.008;
    view.polar = clamp(view.polar - dy * 0.006, 0.04, 1.2);
    return;
  }
  if (drag && e.pointerId === drag.pointerId) {
    if (!drag.moved && drag.obj && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) {
      drag.moved = true;
      drag.pendingDeselect = false;
    }
    if (drag.moved && drag.obj) {
      const p = boardPoint(e);
      if (p) { drag.obj.base.set(clamp(p.x, -4.3, 4.3), 0, clamp(p.z, -4.3, 4.3)); }
      setHover(xzToKey(drag.obj.base.x, drag.obj.base.z));
    }
    return;
  }
  setHover(inputBlocked() ? null : pickKey(e));
}

function onPointerUp(e) {
  if (drawing && e.pointerId === drawing.pointerId) { finishDrawing(); return; }
  if (orbit && e.pointerId === orbit.pointerId) {
    orbit = null;
    canvas.style.cursor = "default";
    return;
  }
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag;
  const now = clock();
  if (d.moved && d.obj) {
    const target = xzToKey(d.obj.base.x, d.obj.base.z);
    if (target && target !== d.key) {
      const before = lastPiecesSig;
      ground.selectSquare(target);
      if (piecesSig(ground.state) !== before) pendingUser = performance.now();
    }
    syncPieces(now);          // noch mit drag gesetzt -> kein Huepfer aus der Hand
    drag = null;
    // Zug nicht ausgefuehrt -> Figur gleitet zurueck (bei wartendem Urteil entscheidet realign)
    if (!pendingUser && objs.get(d.key) === d.obj && !d.obj.anim) {
      d.obj.anim = { from: d.obj.base.clone(), to: new T.Vector3(keyX(d.key), 0, keyZ(d.key)),
        t0: now, dur: 220, hop: 0, kind: "drop", dx: 0, dz: 1 };
    }
  } else {
    drag = null;
    if (d.pendingDeselect) ground.selectSquare(null);
  }
}

function onPointerCancel(e) {
  if (drawing && e.pointerId === drawing.pointerId) { drawing = null; lastOverlaySig = null; }
  if (orbit && e.pointerId === orbit.pointerId) orbit = null;
  if (drag && e.pointerId === drag.pointerId) {
    const o = drag.obj, k = drag.key;
    drag = null;
    if (o && objs.get(k) === o) {
      o.anim = { from: o.base.clone(), to: new T.Vector3(keyX(k), 0, keyZ(k)), t0: clock(), dur: 200, hop: 0, kind: "drop", dx: 0, dz: 1 };
    }
  }
}

function onWheel(e) {
  e.preventDefault();
  view.zoom = clamp(view.zoom * Math.exp(e.deltaY * 0.0012), 0.2, 1.8);
}

// ---------------------------------------------------------------------------
// Hauptschleife
// ---------------------------------------------------------------------------
function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = Math.min(64, now - (lastFrame || now));
  lastFrame = now;
  if (!vnow) vnow = now;
  const dt = dtReal * speed;
  vnow += dt;
  try {
    bindGround();
    positionUi();
    updateShown();
    if (!shown) return;
    syncPieces(vnow);
    stepPieces(vnow, dt || 16);
    if (curSet && curSet.tick) curSet.tick(vnow / 1000);   // Vorschau "geister": Schweben, Saum, Blinzeln
    syncOverlays();
    updateCamera(dtReal || 16);
    if (scenery) scenery.update(dtReal || 16, camera, now);   // v3D
    const fl = flatBegin(now); try { renderer.render(scene, camera); } finally { if (fl) flatEnd(); }
  } catch (err) {
    console.error("[board3d] Fehler – zurueck auf 2D", err);
    setActive(false);
  }
}

function boot() {
  // v152: jede Eingabe weckt einen schlafenden Koenig und startet die Ruhezeit neu
  ["pointerdown", "pointermove", "keydown", "wheel"].forEach((ev) =>
    window.addEventListener(ev, () => wakeUp(clock()), { capture: true, passive: true }));
  injectCss();
  buildUi(); setupLamp();
  setupSetUi();
  setupSceneUi();   // v3D
  registerLab();    // v3D
  bodyStatic = getComputedStyle(document.body).position === "static";
  window.__board3d = {
    toggle: () => setActive(!active),
    // v3D: Umgebung "aus" | "minimal" | "klassisch" | "geist"; Pult; Bewertungsbalken (Labor: forceEval({cp}|{mate}|null|undefined))
    setScenery: (m) => setScenery(m), scenery: () => sceneMode,
    setPult: (on) => { if (scenery) scenery.setPult(!!on); },
    forceEval: (v) => labEval(v),
    set: on => setActive(!!on), setLamp: (on) => setLamp(!!on), lamp: () => !flat,
    isActive: () => active,
    // Matt-Effekt: Koenig (Feld) kippt um; ohne Feld wird der Koenig der Seite am Zug genommen
    mate: (kingKey, attackerKey) => (active && shown ? startMate(kingKey, attackerKey) : false),
    setIdle: (on) => { idleOn = !!on; idleNext = 0; try { localStorage.setItem("b3dIdle", idleOn ? "1" : "0"); } catch (e) { /* */ } },
    // Testlabor: Zeitlupe (0.1 .. 1)
    setSpeed: (x) => { speed = clamp(+x || 1, 0.05, 2); },
    speed: () => speed,
    idleNow: () => { idleNext = 0; idleActor = null; },
    // v152 Testlabor: Koenig sofort einschlafen lassen (Klick/Taste weckt ihn)
    sleepNow: () => { sleepForced = true; },
    gesture: (key, kind) => (active && shown ? forceGesture(key, kind) : false),
    stalemate: (cb) => (active && shown ? requestStalemate(cb) : false),
    // falscher Zug (von der App gemeldet): Kopfschuetteln der Figur auf `key`
    // Rueckruf, sobald alle Zug- und Schlaganimationen (weitgehend) fertig sind
    whenIdle: (cb) => whenIdle(cb),
    reject: (key) => (active && shown ? startNope(key) : false),
    idle: () => idleOn,
    setPieceSet: (id) => { try { localStorage.setItem(LS_SET, id); } catch (e) { /* */ } fillSetSelect(); return renderer ? applySet(id) : null; },
    sets: () => Object.values(SETS).map((x) => x.id),
    // Diagnose (Konsole): __board3d.debug()
    debug: () => ({ active, shown, set: curSet && curSet.id, three: T ? T.REVISION : null, pieces: objs.size, dying: dying.length,
      animating: [...objs.values()].filter(o => o.anim).length, view: { ...view } }),
    _screen: (key) => {
      if (!camera) return null;
      const v = new T.Vector3(keyX(key), 0, keyZ(key)).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    },
    _dying: () => dying.map(d => [d.o.group.position.x, d.o.group.position.y, d.o.group.position.z, d.t0, d.tLate, d.style, clock()]),
    _hold: () => { pendingUser = performance.now(); },
    _objPos: (key) => { const o = objs.get(key); return o ? [o.group.position.x, o.group.position.y, o.group.position.z] : null; },
  };
  const wantOn = readStoredMode();
  requestAnimationFrame(frame);
  if (wantOn) {
    // warten bis app.js das Brett angelegt hat
    const t0 = performance.now();
    const tryOn = () => {
      bindGround();
      if (ground) setActive(true);
      else if (performance.now() - t0 < 10000) setTimeout(tryOn, 100);
    };
    tryOn();
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
