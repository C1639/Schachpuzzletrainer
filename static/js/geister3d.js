// Geisterfiguren in 3D nach Martys Icon, Fassung für den Puzzletrainer (erzeugt aus dem Modul der 3D-Vorschau
// mit claude/geister/trainer_modul.py; Änderungen an den Figuren dort machen und neu erzeugen).
// Einheit: 1 = ein Brettfeld. Figur steht auf y = 0, Gesicht zeigt nach +Z.
// erzeuge(THREE) liefert { figur(art, seite), bewegen(figur, t), ruhe(figur), wellen(t), HOEHEN }:
// art 'K' König, 'Q' Dame, 'B' Läufer, 'N' Springer, 'R' Turm, 'P' Bauer; seite 'w' oder 'b'; t in Sekunden.
export function erzeuge(THREE) {

const FARBEN = {
  w: { body: 0xf1f1e8, eye: 0x000000, stone: 0xcfcec2, shade: 0xbfbeb0, fuge: 0x8f8e83 },
  b: { body: 0x3c404d, eye: 0xf1f1e8, stone: 0x5a5f6e, shade: 0x23262e, fuge: 0x343843 },
};
const GOLD = 0xe4b63f, GRUEN = 0x769756, SMARAGD = 0x23a56b, STAHL = 0x6c6d6c, HOLZ = 0x7a5a3a, LEDER = 0x443423, ROT = 0xb9473f, PERLE = 0xf7f6ee;
const SOCKEL_R = 0.36;
const SOCKEL_H = 0.108;
const SCHWEBEN = 0.19;
// Filz unter dem Sockel, Maße wie bei den anderen 3D-Sätzen des Trainers (0,012 hoch, 95 % des Sockelradius).
const FILZ_H = 0.012;
const FILZ = 0x2F6B45;

// Material: feste Comic-Abstufung statt Szenenlicht. So sehen die Geister in jeder Beleuchtung des Trainers gleich aus
// (auch mit ausgeschalteter Lampe), und die Farben treffen das Icon (keine Tonwert-Abbildung).
// Beide Materialien sind Unterklassen von MeshBasicMaterial: Ausblenden, Schnittebenen (Zerschmettern) und clone()
// des Trainers arbeiten damit wie bei jedem anderen Material.
const LICHT = '0.33, 0.81, 0.48';   // Richtung zur Sonne des Trainers, passt zum Schattenwurf
class ToonMaterial extends THREE.MeshBasicMaterial {
  constructor(p) {
    super(p);
    this.toneMapped = false;
    this.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGeistN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGeistN = normalize(mat3(modelMatrix) * normal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGeistN;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n{ vec3 gn = normalize(vGeistN); if (!gl_FrontFacing) gn = -gn; float gd = dot(gn, normalize(vec3(' + LICHT + '))); diffuseColor.rgb *= gd > 0.333 ? 1.0 : (gd > -0.333 ? 0.9 : 0.76); }');
    };
  }
  customProgramCacheKey() { return 'geist-toon'; }
}
// Schwarzer Umriss wie im Icon: dieselbe Form, nach außen geschoben, von innen gezeichnet.
class HuelleMaterial extends THREE.MeshBasicMaterial {
  constructor(p) {
    super(Object.assign({ color: 0x000000, side: THREE.BackSide }, p));
    this.toneMapped = false;
    this.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 onormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += onormal * 0.016;');
    };
  }
  customProgramCacheKey() { return 'geist-huelle'; }
}
const TOON = new Map();
function toon(color, side) {
  const k = color + '|' + (side || 0);
  if (!TOON.has(k)) TOON.set(k, new ToonMaterial({ color, side: side || THREE.FrontSide }));
  return TOON.get(k);
}
const schwarz = () => new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
const umrissMaterial = new HuelleMaterial();

// Normalen an gleichen Punkten mitteln: schließt die Naht der Drehkörper und hält den Umriss an Kanten zusammen.
function glaetten(geo, auchNormal) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, map = new Map();
  const key = (i) => Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let v = map.get(k);
    if (!v) { v = [0, 0, 0]; map.set(k, v); }
    v[0] += nor.getX(i); v[1] += nor.getY(i); v[2] += nor.getZ(i);
  }
  const on = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = map.get(key(i)), l = Math.hypot(v[0], v[1], v[2]) || 1;
    on[i * 3] = v[0] / l; on[i * 3 + 1] = v[1] / l; on[i * 3 + 2] = v[2] / l;
  }
  geo.setAttribute('onormal', new THREE.BufferAttribute(on, 3));
  if (auchNormal) geo.setAttribute('normal', new THREE.BufferAttribute(on.slice(), 3));
  return geo;
}

function teil(geo, mat, o) {
  o = o || {};
  glaetten(geo, o.glatt);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  if (o.umriss !== false) {
    const u = new THREE.Mesh(geo, umrissMaterial);
    u.userData.umriss = true;
    m.add(u);
  }
  return m;
}

function drehen(punkte, seg) {
  return new THREE.LatheGeometry(punkte.map((p) => new THREE.Vector2(Math.max(p[0], 1e-4), p[1])), seg || 64);
}

// Grüner Filz unter dem Sockel. Im Stand verdeckt ihn die Standlinie, man sieht ihn, wenn eine Figur kippt.
function filz() {
  const m = teil(new THREE.CylinderGeometry(SOCKEL_R * 0.95, SOCKEL_R * 0.95, FILZ_H, 48), toon(FILZ), { umriss: false });
  m.position.y = FILZ_H / 2;
  return m;
}

function sockelGeo() {
  return drehen([[0, 0], [SOCKEL_R, 0], [SOCKEL_R, 0.078], [SOCKEL_R - 0.008, 0.098], [SOCKEL_R - 0.025, SOCKEL_H], [0, SOCKEL_H]], 72);
}

// ---------------------------------------------------------------- Geisterkörper
// Kuppel oben, leicht ausgestellte Seiten, gewellter Saum unten (offen).
function koerperRadius(R, H, y) {
  if (y > H - R) return Math.sqrt(Math.max(R * R - (y - (H - R)) * (y - (H - R)), 0));
  const e = 1 - Math.min(Math.max(y / (H - R), 0), 1);
  return R + 0.022 * e * e;
}

function geistGeo(R, H, o) {
  o = o || {};
  const pts = [], n = 44, m = 22;
  for (let i = 0; i <= n; i++) { const y = (i / n) * (H - R); pts.push([koerperRadius(R, H, y), y]); }
  for (let i = 1; i <= m; i++) { const a = (i / m) * Math.PI / 2; pts.push([R * Math.cos(a), H - R + R * Math.sin(a)]); }
  const g = drehen(pts, 96), P = g.attributes.position, winkel = new Float32Array(P.count);
  for (let i = 0; i < P.count; i++) winkel[i] = Math.atan2(P.getX(i), P.getZ(i));
  if (o.sx) for (let i = 0; i < P.count; i++) P.setX(i, P.getX(i) * o.sx);
  g.userData = { basis: new Float32Array(P.array), winkel, zone: o.zone || Math.min(0.3, H * 0.5), lappen: o.lappen || 6 };
  // Schwarzer Rand unten am Laken: dort ist der Körper offen, die Umriss-Hülle zeichnet da nichts.
  const rg = drehen([[pts[0][0] + 0.003, -0.024], [pts[0][0] + 0.003, 0.004]], 96), RP = rg.attributes.position, rw = new Float32Array(RP.count);
  for (let i = 0; i < RP.count; i++) { rw[i] = Math.atan2(RP.getX(i), RP.getZ(i)); if (o.sx) RP.setX(i, RP.getX(i) * o.sx); }
  rg.userData = { basis: new Float32Array(RP.array), winkel: rw, zone: g.userData.zone, lappen: g.userData.lappen };
  g.userData.rand = rg;
  saum(g, 0.4);
  g.computeVertexNormals();
  return g;
}

// Saum bewegen: unten wellt der Stoff, die Lappen hängen tiefer.
function saum(g, phase) {
  const P = g.attributes.position, u = g.userData, b = u.basis, w = u.winkel, zone = u.zone, tief = zone * 0.23;
  for (let i = 0; i < P.count; i++) {
    const y0 = b[i * 3 + 1];
    if (y0 >= zone) continue;
    const c = Math.cos(w[i] * u.lappen + phase), f = Math.pow(1 - y0 / zone, 1.6), k = 1 + f * 0.075 * c;
    let y = y0;
    if (y0 < tief) y = y0 - (1 - y0 / tief) * 0.03 * c;
    P.setXYZ(i, b[i * 3] * k, y, b[i * 3 + 2] * k);
  }
  P.needsUpdate = true;
  if (u.rand) saum(u.rand, phase);
}

function saumRand(geo) {
  const m = new THREE.Mesh(geo.userData.rand, schwarz());
  m.userData.umriss = true;
  return m;
}

function auge(farbe, k, sx, sy, sz) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.024 * (k || 1), 20, 14), new THREE.MeshBasicMaterial({ color: farbe }));
  m.scale.set(sx || 1, sy || 2.1, sz || 0.5);
  m.userData.sy = m.scale.y;
  return m;
}

function arm(mat, k) {
  const g = new THREE.SphereGeometry(0.04 * (k || 1), 18, 14);
  g.scale(1, 0.8, 1);
  return teil(g, mat, { glatt: true });
}

// Ein Geist: Körper, zwei Augen, zwei Armstummel.
function geist(c, R, H, o) {
  o = o || {};
  const grp = new THREE.Group(), mat = toon(c.body, THREE.DoubleSide), geo = geistGeo(R, H, o);
  grp.add(teil(geo, mat, { glatt: true }));
  grp.add(saumRand(geo));
  const augen = [], arme = [], ax = R * 0.3;
  for (const s of [-1, 1]) {
    if (o.augeY != null) {
      const a = auge(c.eye, o.klein || 1), x = s * ax, r = koerperRadius(R, H, o.augeY);
      a.position.set(x, o.augeY, Math.sqrt(Math.max(r * r - x * x, 0)) - 0.004);
      grp.add(a);
      augen.push(a);
    }
    const h = arm(mat, o.klein || 1), y = H * 0.34;
    h.position.set(s * (koerperRadius(R, H, y) + 0.012), y, 0.05);
    grp.add(h);
    arme.push(h);
  }
  return { grp, geo, augen, arme, mat };
}

// ---------------------------------------------------------------- Bausteine
// Aufgesetzter Streifen auf einem Drehkörper (Stola, Kreuz), mit schwarzem Rand darunter.
function flicken(rFn, phi0, dphi, y0, y1, ab, farbe, rand) {
  const grp = new THREE.Group();
  const bau = (dp, ya, yb, off, mat) => {
    const nu = 10, nv = Math.max(2, Math.ceil((yb - ya) / 0.02)), pos = [], idx = [];
    for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) {
      const y = ya + (v / nv) * (yb - ya), phi = phi0 + (u / nu - 0.5) * 2 * dp, r = rFn(y) + off;
      pos.push(r * Math.sin(phi), y, r * Math.cos(phi));
    }
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) {
      const a = v * (nu + 1) + u, b = a + 1, c2 = a + nu + 1, d = c2 + 1;
      idx.push(a, b, c2, b, d, c2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  };
  if (rand) {
    const r = bau(dphi + rand / (rFn((y0 + y1) / 2) || 0.1), y0 - rand, y1 + rand, ab - 0.004, schwarz());
    r.userData.umriss = true;
    grp.add(r);
  }
  grp.add(bau(dphi, y0, y1, ab, toon(farbe, THREE.DoubleSide)));
  return grp;
}

// Schlauch mit wechselnder Dicke entlang einer Linie in der XY-Ebene (Hals und Kopf, Schweif).
function schwung(punkte, radien, ringe) {
  const kurve = new THREE.CatmullRomCurve3(punkte.map((p) => new THREE.Vector3(p[0], p[1], 0)));
  const N = ringe || 40, M = 22, pos = [], idx = [], k = punkte.length - 1, rund = [0.42, 0.76, 0.94];
  for (let i = 0; i <= N; i++) {
    const t = i / N, P = kurve.getPoint(t), T = kurve.getTangent(t), f = t * k, i0 = Math.min(Math.floor(f), k - 1), u = f - i0, s = u * u * (3 - 2 * u);
    const e = Math.min(i, N - i), q = e < 3 ? rund[e] : 1;
    const a = (radien[i0][0] + (radien[i0 + 1][0] - radien[i0][0]) * s) * q, b = (radien[i0][1] + (radien[i0 + 1][1] - radien[i0][1]) * s) * q;
    for (let j = 0; j < M; j++) {
      const th = (j / M) * 2 * Math.PI, cs = Math.cos(th) * a;
      pos.push(P.x - T.y * cs, P.y + T.x * cs, Math.sin(th) * b);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const j1 = (j + 1) % M, a = i * M + j, b = (i + 1) * M + j, c2 = (i + 1) * M + j1, d = i * M + j1;
    idx.push(a, d, b, b, d, c2);
  }
  const P0 = kurve.getPoint(0), T0 = kurve.getTangent(0), P1 = kurve.getPoint(1), T1 = kurve.getTangent(1), S = pos.length / 3;
  pos.push(P0.x - T0.x * radien[0][0] * 0.3, P0.y - T0.y * radien[0][0] * 0.3, 0, P1.x + T1.x * radien[k][0] * 0.3, P1.y + T1.y * radien[k][0] * 0.3, 0);
  for (let j = 0; j < M; j++) {
    const j1 = (j + 1) % M;
    idx.push(S, j1, j, S + 1, N * M + j, N * M + j1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Flache Platte aus einem Umriss in der XY-Ebene (Sensenblatt, Mähne).
function platte(shape, dicke) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: dicke, bevelEnabled: false, curveSegments: 14 });
  g.translate(0, 0, -dicke / 2);
  return g;
}

// Platte mit eigenem Umriss: dieselbe Form, rundum um d größer (Fase), von innen gesehen. Für Formen mit Kerben,
// an denen die verschobene Hülle Striche über die Fläche ziehen würde.
function platteTeil(shape, dicke, mat, d) {
  const m = teil(platte(shape, dicke), mat, { umriss: false });
  const g = new THREE.ExtrudeGeometry(shape, { depth: dicke, bevelEnabled: true, bevelSize: d || 0.016, bevelThickness: d || 0.016, bevelSegments: 1, curveSegments: 14 });
  g.translate(0, 0, -dicke / 2);
  const u = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide }));
  u.userData.umriss = true;
  m.add(u);
  return m;
}

// Schwarzer Kragen unter dem unteren Reif einer Kopfbedeckung (Reif: Mittenradius rc, Dicke d, Höhe yc): ein flacher
// Kegelstreifen von knapp unter dem Reif bis zum Rand der Umriss-Hülle. Ohne ihn schaut zwischen Reif und Umriss ein
// heller Streifen des Kopfs hervor, weil die Hülle des Reifs dort im Kopf liegt; das sah wie ein zweiter Rand aus.
function kragen(rc, d, yc) {
  const m = new THREE.Mesh(drehen([[rc - 0.03, yc - d + 0.002], [rc + d + 0.016, yc - d - 0.008]], 64), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }));
  m.userData.umriss = true;
  return m;
}

// Kronenreif: Wand mit wechselnder Oberkante. hoehe(a) gibt die Höhe beim Winkel a.
function kranzGeo(ri, dicke, aus, hoehe, seg) {
  const pos = [], idx = [], hRef = 0.15;
  const p = (r, y, a) => pos.push(r * Math.sin(a), y, r * Math.cos(a));
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * 2 * Math.PI, h = hoehe(a), ein = aus * h / hRef;
    p(ri + dicke, 0, a); p(ri + dicke + ein, h, a);      // außen: unten, oben
    p(ri, 0, a); p(ri + ein, h, a);                       // innen: unten, oben
    p(ri + dicke + ein, h, a); p(ri + ein, h, a);         // Oberkante: außen, innen
    p(ri + dicke, 0, a); p(ri, 0, a);                     // Unterkante: außen, innen
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 8, b = a + 8;
    idx.push(a, b, a + 1, b, b + 1, a + 1);                       // außen
    idx.push(a + 2, a + 3, b + 2, b + 2, a + 3, b + 3);           // innen
    idx.push(a + 4, b + 4, a + 5, b + 4, b + 5, a + 5);           // oben
    idx.push(a + 6, a + 7, b + 6, b + 6, a + 7, b + 7);           // unten
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- Was die Geister tragen
// Mitra des Läufers: spitze Kuppel mit Goldrand, Goldkugel, Kerbe und Kreuz.
const MITRA = [[0, 0], [0.045, 0.14], [0.07, 0.265], [0, 0.34]];
function mitraPunkt(rm, t) {
  const u = 1 - t, a = [rm + MITRA[0][0], MITRA[0][1]], b = [rm + MITRA[1][0], MITRA[1][1]], c = MITRA[2], d = MITRA[3];
  return [u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]];
}
function mitraRadius(rm, y) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (mitraPunkt(rm, mid)[1] < y) lo = mid; else hi = mid; }
  return mitraPunkt(rm, (lo + hi) / 2)[0];
}

function mitra(c, rm) {
  const grp = new THREE.Group(), pts = [], rFn = (y) => mitraRadius(rm, y);
  for (let i = 0; i <= 26; i++) pts.push(mitraPunkt(rm, i / 26));
  grp.add(teil(drehen(pts, 56), toon(c.body), { glatt: true }));
  const rand = new THREE.TorusGeometry(rm + 0.004, 0.022, 12, 56);
  rand.rotateX(Math.PI / 2);
  rand.translate(0, 0.012, 0);
  grp.add(teil(rand, toon(GOLD), { glatt: true }));
  grp.add(kragen(rm + 0.004, 0.022, 0.012));
  const kugel = new THREE.SphereGeometry(0.034, 20, 14);
  kugel.translate(0, 0.36, 0);
  grp.add(teil(kugel, toon(GOLD), { glatt: true }));
  // Kerbe wie beim Läufer üblich, als schwarze Linie schräg über die Seite
  const linie = [];
  for (let i = 0; i <= 16; i++) {
    const phi = (28 + (i / 16) * 78) * Math.PI / 180, y = 0.265 - (i / 16) * 0.15, r = rFn(y) * 1.012;
    linie.push(new THREE.Vector3(r * Math.sin(phi), y, r * Math.cos(phi)));
  }
  grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(linie), 32, 0.0095, 8, false), schwarz()));
  // Goldenes Kreuz vorn
  grp.add(flicken(rFn, 0, 0.055, 0.055, 0.215, 0.007, GOLD, 0.006));
  grp.add(flicken(rFn, 0, 0.17, 0.135, 0.168, 0.0075, GOLD, 0.006));
  return grp;
}

// Bischofsstab: Holzschaft mit goldener Spitze, Knauf und einer großen Krümme, die sich nach innen einrollt und dünner wird.
function stab(hoehe) {
  const grp = new THREE.Group(), gold = toon(GOLD);
  const s = new THREE.CylinderGeometry(0.017, 0.019, hoehe - 0.04, 16);
  s.translate(0, (hoehe - 0.04) / 2 + 0.04, 0);
  grp.add(teil(s, toon(HOLZ), { glatt: true }));
  const spitze = new THREE.ConeGeometry(0.022, 0.065, 14);
  spitze.rotateX(Math.PI);
  spitze.translate(0, 0.03, 0);
  grp.add(teil(spitze, gold, { glatt: true }));
  const knauf = new THREE.SphereGeometry(0.043, 18, 14);
  knauf.scale(1, 0.72, 1);
  knauf.translate(0, hoehe, 0);
  grp.add(teil(knauf, gold, { glatt: true }));
  for (const dy of [-0.047, 0.042]) {
    const ring = new THREE.TorusGeometry(0.024, 0.009, 8, 24);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, hoehe + dy, 0);
    grp.add(teil(ring, gold, { glatt: true }));
  }
  const pts = [[0, 0.03], [0, 0.1]], rad = [[0.021, 0.021], [0.021, 0.021]], r0 = 0.095, n = 26;
  for (let i = 1; i <= n; i++) {
    const t = i / n, th = t * 2.6 * Math.PI, r = r0 * (1 - 0.7 * t);
    pts.push([-r0 + r * Math.cos(th), 0.1 + r * Math.sin(th)]);
    rad.push([0.021 - 0.011 * t, 0.021 - 0.011 * t]);
  }
  const kr = schwung(pts, rad, 120);
  kr.translate(0, hoehe, 0);
  grp.add(teil(kr, gold, { glatt: true }));
  const e = pts[pts.length - 1], perle = new THREE.SphereGeometry(0.024, 14, 10);
  perle.translate(e[0], e[1] + hoehe, 0);
  grp.add(teil(perle, gold, { glatt: true }));
  return grp;
}

// Zinnenkranz des Turms: Mauerring mit sechs Zinnen und dezenten Mauerfugen, der Kopf des Geists schaut oben heraus.
function zinnen(c, ri) {
  const grp = new THREE.Group(), h = 0.2, t = 0.055, aus = 0.03, mat = toon(c.stone);
  grp.add(teil(drehen([[ri, 0], [ri + t, 0], [ri + t + aus, h], [ri + 0.012, h], [ri, 0]], 64), mat, { glatt: true }));
  const n = 6, breite = 34 * Math.PI / 180, ro = ri + t + aus + 0.003, rin = ri + 0.012;
  for (let k = 0; k < n; k++) {
    const mitte = -Math.PI / 2 + k * 2 * Math.PI / n, a0 = mitte - breite / 2, a1 = mitte + breite / 2;
    const s = new THREE.Shape();
    s.absarc(0, 0, ro, a0, a1, false);
    s.absarc(0, 0, rin, a1, a0, true);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.078, bevelEnabled: false, curveSegments: 8 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, h - 0.004, 0);
    grp.add(teil(g, mat));
  }
  // Mauerfugen, dezent: drei Lagen Steine, die Stoßfugen von Lage zu Lage versetzt
  const fuge = new THREE.MeshBasicMaterial({ color: c.fuge }), ra = (y) => ri + t + aus * y / h, lagen = [0, 0.068, 0.134, 0.196], steine = 12;
  for (const y of lagen.slice(1)) {
    const ring = new THREE.TorusGeometry(ra(y), 0.0042, 6, 72);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, y, 0);
    grp.add(new THREE.Mesh(ring, fuge));
  }
  const neig = Math.atan2(aus, h);
  for (let l = 0; l < 3; l++) for (let k = 0; k < steine; k++) {
    const a = (k + (l % 2) * 0.5) * 2 * Math.PI / steine, y0 = lagen[l] + 0.004, y1 = lagen[l + 1], ym = (y0 + y1) / 2;
    const stoss = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, (y1 - y0) / Math.cos(neig), 5), fuge);
    stoss.rotation.order = 'YXZ';
    stoss.rotation.set(neig, a, 0);
    stoss.position.set(ra(ym) * Math.sin(a), ym, ra(ym) * Math.cos(a));
    grp.add(stoss);
  }
  return grp;
}

// Krone der Dame: acht Zacken im Wechsel hoch und kurz, Perlen auf den hohen, Edelsteine auf dem Reif, zwei Zierringe.
function zackenkrone(ri) {
  const grp = new THREE.Group(), gold = toon(GOLD), n = 8, tief = 0.062, hoch = 0.235, kurz = 0.165, aus = 0.03, dicke = 0.024;
  const spitze = (k) => (k % 2 ? kurz : hoch);
  const h = (a) => { const q = a * n / (2 * Math.PI) + 0.5, f = q % 1, k = Math.floor(q) % n; return tief + (spitze(k) - tief) * (1 - Math.abs(2 * f - 1)); };
  grp.add(teil(kranzGeo(ri, dicke, aus, h, 96), gold));
  grp.add(kragen(ri + dicke / 2 + 0.002, 0.018, 0.01));
  for (const [y, r, d] of [[0.01, ri + dicke / 2 + 0.002, 0.018], [0.058, ri + dicke + 0.008, 0.008]]) {
    const ring = new THREE.TorusGeometry(r, d, 10, 64);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, y, 0);
    grp.add(teil(ring, gold, { glatt: true }));
  }
  for (let k = 0; k < n; k++) {
    const a = k * 2 * Math.PI / n, top = spitze(k), r = ri + dicke / 2 + aus * top / 0.15, gross = k % 2 === 0;
    const kugel = new THREE.SphereGeometry(gross ? 0.031 : 0.021, 16, 12);
    kugel.translate(r * Math.sin(a), top + (gross ? 0.02 : 0.012), r * Math.cos(a));
    grp.add(teil(kugel, gross ? toon(PERLE) : gold, { glatt: true }));
    const stein = new THREE.SphereGeometry(0.024, 14, 10), rs = ri + dicke + aus * 0.034 / 0.15 + 0.003;
    stein.scale(1, 1.2, 0.55);
    stein.rotateY(a);
    stein.translate(rs * Math.sin(a), 0.034, rs * Math.cos(a));
    grp.add(teil(stein, toon(gross ? GRUEN : ROT), { glatt: true }));
  }
  return grp;
}

// Krone des Königs: schmaler Reif mit fünf Smaragden, aus dem rundum zehn feine, stark verzweigte Geweihsprossen wachsen,
// hoch und kurz im Wechsel, leicht nach außen geneigt. Die Umrisse der Sprossen (Fuß bei y = 0) stammen aus claude/geister/zweige.py.
const ZWEIG = {
  A: [[-0.0692, 0.1516], [-0.0656, 0.1527], [-0.0649, 0.1558], [-0.0729, 0.1755], [-0.0769, 0.1897], [-0.0783, 0.1992], [-0.0761, 0.2006], [-0.0738, 0.1994], [-0.0691, 0.1842], [-0.0638, 0.1712], [-0.0569, 0.1586], [-0.0553, 0.1573], [-0.0532, 0.1571], [-0.0486, 0.1603], [-0.0451, 0.1642], [-0.0398, 0.1746], [-0.0363, 0.193], [-0.0362, 0.2124], [-0.035, 0.214], [-0.0333, 0.2141], [-0.0318, 0.2124], [-0.0308, 0.1973], [-0.0323, 0.1761], [-0.0368, 0.1625], [-0.0419, 0.1547], [-0.0468, 0.1498], [-0.0474, 0.1471], [-0.0399, 0.1391], [-0.0311, 0.1331], [-0.0183, 0.1276], [-0.0163, 0.128], [-0.0148, 0.1295], [-0.0082, 0.177], [-0.0007, 0.2141], [-0.0012, 0.2161], [-0.0087, 0.2261], [-0.0133, 0.2362], [-0.0171, 0.2513], [-0.018, 0.2581], [-0.0169, 0.2598], [-0.0142, 0.2589], [-0.0093, 0.2408], [-0.0046, 0.2315], [-0.0011, 0.2277], [0.001, 0.2277], [0.0031, 0.2295], [0.0096, 0.2517], [0.0125, 0.253], [0.0149, 0.2509], [0.009, 0.2194], [0.0099, 0.2144], [0.0075, 0.2099], [0.0047, 0.1905], [0.0049, 0.1871], [0.0068, 0.1853], [0.0104, 0.1858], [0.0199, 0.1916], [0.0309, 0.2029], [0.0387, 0.2176], [0.0447, 0.238], [0.0471, 0.2381], [0.0484, 0.2359], [0.0459, 0.2203], [0.0426, 0.2092], [0.0428, 0.2071], [0.0442, 0.2055], [0.047, 0.2052], [0.0523, 0.2083], [0.06, 0.2149], [0.0667, 0.2235], [0.0684, 0.224], [0.0698, 0.2229], [0.0698, 0.221], [0.0652, 0.2137], [0.0558, 0.2037], [0.047, 0.1978], [0.0338, 0.1927], [0.0225, 0.1816], [0.015, 0.1764], [0.0041, 0.1713], [0.0025, 0.1692], [0.0007, 0.1458], [-0.0002, 0.115], [0.0006, 0.075], [0.0023, 0.0721], [0.0043, 0.0716], [0.0102, 0.0733], [0.0249, 0.0802], [0.0339, 0.087], [0.0422, 0.0955], [0.0498, 0.1059], [0.0566, 0.1183], [0.0626, 0.1328], [0.0676, 0.1489], [0.0688, 0.1503], [0.0717, 0.15], [0.0725, 0.1473], [0.0662, 0.123], [0.0568, 0.1006], [0.0579, 0.0968], [0.0605, 0.096], [0.0635, 0.0969], [0.0738, 0.1018], [0.0856, 0.1118], [0.0947, 0.1235], [0.0969, 0.1238], [0.098, 0.1221], [0.0938, 0.1145], [0.0874, 0.1059], [0.075, 0.0946], [0.0634, 0.0886], [0.0472, 0.0852], [0.0371, 0.0747], [0.027, 0.0668], [0.0149, 0.0602], [0.0037, 0.0562], [0.0023, 0.0548], [0.0051, 0.0208], [0.0125, -0.0299], [0.0108, -0.0363], [0.0077, -0.0398], [0.0047, -0.0416], [-0.0001, -0.0425], [-0.0061, -0.0409], [-0.0098, -0.0377], [-0.012, -0.0333], [-0.0155, 0.0016], [-0.0176, 0.035], [-0.0344, 0.0456], [-0.0454, 0.0571], [-0.0539, 0.0719], [-0.0602, 0.0896], [-0.0587, 0.0921], [-0.0562, 0.0912], [-0.0487, 0.0744], [-0.0444, 0.0677], [-0.0374, 0.0593], [-0.0266, 0.0511], [-0.022, 0.0489], [-0.02, 0.0491], [-0.0184, 0.0504], [-0.0178, 0.0523], [-0.0165, 0.1122], [-0.0377, 0.1236], [-0.0467, 0.1311], [-0.0555, 0.1405], [-0.0727, 0.1449], [-0.0873, 0.1533], [-0.0989, 0.1652], [-0.1043, 0.1741], [-0.106, 0.1776], [-0.1057, 0.1791], [-0.1041, 0.18], [-0.1027, 0.1795], [-0.095, 0.1683], [-0.0863, 0.1601], [-0.0785, 0.1553]],
  B: [[-0.0493, 0.0871], [-0.0461, 0.0881], [-0.0451, 0.0907], [-0.05, 0.1038], [-0.0531, 0.1153], [-0.0544, 0.1222], [-0.0522, 0.1244], [-0.0498, 0.123], [-0.0462, 0.1111], [-0.0397, 0.0965], [-0.0313, 0.0844], [-0.0217, 0.0755], [-0.0142, 0.0709], [-0.0049, 0.0672], [-0.0028, 0.0676], [-0.0014, 0.0692], [-0.0015, 0.0978], [-0.0048, 0.1352], [-0.0154, 0.1445], [-0.0227, 0.1546], [-0.0286, 0.1698], [-0.03, 0.1759], [-0.0289, 0.1778], [-0.0263, 0.1771], [-0.0204, 0.1617], [-0.0153, 0.1539], [-0.012, 0.1512], [-0.0094, 0.1516], [-0.0077, 0.1545], [-0.0109, 0.1729], [-0.0085, 0.175], [-0.0055, 0.1736], [0.0031, 0.142], [0.008, 0.117], [0.0107, 0.1148], [0.0141, 0.1157], [0.0218, 0.121], [0.0256, 0.1251], [0.0269, 0.1305], [0.0316, 0.1336], [0.0364, 0.1451], [0.0407, 0.16], [0.0431, 0.1601], [0.0444, 0.1582], [0.0409, 0.1387], [0.0418, 0.1361], [0.0436, 0.135], [0.0486, 0.1365], [0.0556, 0.1414], [0.0603, 0.1466], [0.0649, 0.1537], [0.0664, 0.154], [0.0678, 0.1529], [0.0678, 0.1512], [0.0642, 0.144], [0.056, 0.1344], [0.0469, 0.1285], [0.0352, 0.1245], [0.0252, 0.1121], [0.0188, 0.1071], [0.0118, 0.1032], [0.0106, 0.1014], [0.0129, 0.0764], [0.0144, 0.0459], [0.0161, 0.043], [0.0188, 0.0426], [0.0247, 0.0447], [0.0352, 0.0512], [0.0401, 0.056], [0.0464, 0.0642], [0.0543, 0.0794], [0.0567, 0.0801], [0.0582, 0.0779], [0.0514, 0.0614], [0.0424, 0.0485], [0.0314, 0.0389], [0.025, 0.0354], [0.0166, 0.0323], [0.0148, 0.0305], [0.0132, -0.0058], [0.0109, -0.0315], [0.0088, -0.0366], [0.0043, -0.0401], [-0.0013, -0.0409], [-0.0056, -0.0395], [-0.0095, -0.0356], [-0.0109, -0.0313], [-0.004, 0.0192], [-0.0021, 0.0524], [-0.0034, 0.0537], [-0.0157, 0.0591], [-0.024, 0.0645], [-0.0374, 0.0778], [-0.0518, 0.0807], [-0.0645, 0.0871], [-0.0748, 0.0972], [-0.0798, 0.105], [-0.0797, 0.1071], [-0.0784, 0.108], [-0.0767, 0.1075], [-0.0711, 0.1001], [-0.0633, 0.0932], [-0.0568, 0.0896]],
};
function zweigkrone(ri) {
  const grp = new THREE.Group(), gold = toon(GOLD), n = 10, dicke = 0.024, rm = ri + dicke / 2;
  grp.add(teil(kranzGeo(ri, dicke, 0.008, () => 0.05, 80), gold));
  grp.add(kragen(rm, 0.016, 0.008));
  for (const [y, r, d] of [[0.008, rm, 0.016], [0.05, rm + 0.003, 0.012]]) {
    const ring = new THREE.TorusGeometry(r, d, 10, 64);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, y, 0);
    grp.add(teil(ring, gold, { glatt: true }));
  }
  for (let k = 0; k < n; k++) {
    const a = k * 2 * Math.PI / n, sp = k % 4 < 2 ? 1 : -1, f = new THREE.Shape();
    (k % 2 ? ZWEIG.B : ZWEIG.A).forEach((p, i) => (i ? f.lineTo(p[0] * sp, p[1]) : f.moveTo(p[0] * sp, p[1])));
    const m = platteTeil(f, 0.02, gold, 0.008);
    m.rotation.order = 'YXZ';
    m.rotation.set(0.22, a, (k % 3 - 1) * 0.1);
    m.position.set(rm * Math.sin(a), 0.035, rm * Math.cos(a));
    grp.add(m);
    if (k % 2) continue;   // ein Smaragd unter jeder hohen Sprosse
    const stein = new THREE.SphereGeometry(0.023, 14, 10), rs = rm + dicke / 2 + 0.004;
    stein.scale(1, 1.15, 0.55);
    stein.rotateY(a);
    stein.translate(rs * Math.sin(a), 0.029, rs * Math.cos(a));
    grp.add(teil(stein, toon(SMARAGD), { glatt: true }));
  }
  return grp;
}

// Sense aus dem Icon. Ursprung = oberes Stielende, Blatt und Stiel liegen in der XY-Ebene.
function sense(dx, dy) {
  const grp = new THREE.Group(), s = new THREE.Shape();
  s.moveTo(-0.01, 0.012);
  s.quadraticCurveTo(0.365, 0.19, 0.75, -0.09);
  s.quadraticCurveTo(0.38, 0.035, 0.037, -0.14);
  s.lineTo(-0.01, 0.012);
  grp.add(teil(platte(s, 0.018), toon(STAHL)));
  const L = Math.hypot(dx, dy) + 0.03, stiel = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, L, 10), schwarz());
  stiel.rotation.z = Math.atan2(dx, -dy);
  stiel.position.set(dx / 2 - 0.005, dy / 2 + 0.014, 0);
  stiel.castShadow = true;
  grp.add(stiel);
  return grp;
}

// ---------------------------------------------------------------- Pferd des Springers
// Pferdekopf mit Hals: Blick nach +X, Ursprung am Halsansatz. Langer Kopf mit Ganasche und Maul, Augen oben seitlich
// (von vorn und von der Seite zu sehen), Nüstern, Ohren, Stirnschopf und Mähne dunkler, goldenes Nasenband.
function pferdekopf(c, mat, dunkel, u) {
  const grp = new THREE.Group(), ms = new THREE.Shape();
  // legt ein flaches Teil auf die Kopfoberfläche: Schnitt bei (px, py), n = Richtung „oben“ im Schnitt, a/b = Halbachsen, phi = Winkel von oben zur Seite s
  const setz = (m, px, py, nx, ny, a, b, phi, s, tief) => {
    const co = Math.cos(phi), si = Math.sin(phi);
    const N = new THREE.Vector3(nx * co / a, ny * co / a, s * si / b).normalize();
    const X = new THREE.Vector3().crossVectors(new THREE.Vector3(nx * si * a, ny * si * a, -s * co * b), N).normalize();
    m.setRotationFromMatrix(new THREE.Matrix4().makeBasis(X, new THREE.Vector3().crossVectors(N, X), N));
    m.position.set(px + nx * a * co, py + ny * a * co, s * b * si).addScaledVector(N, -(tief || 0));
    return m;
  };
  const punkt = (px, py, nx, ny, a, b, phi, s) => new THREE.Vector3(px + nx * a * Math.cos(phi), py + ny * a * Math.cos(phi), s * b * Math.sin(phi));
  [[-0.02, 0], [0.01, 0.15], [0.04, 0.29], [0.055, 0.4], [0.04, 0.445], [-0.005, 0.478], [-0.03, 0.41], [-0.085, 0.395],
    [-0.055, 0.34], [-0.11, 0.305], [-0.075, 0.26], [-0.13, 0.21], [-0.095, 0.17], [-0.15, 0.105], [-0.115, 0.075], [-0.155, 0]]
    .forEach((p, i) => (i ? ms.lineTo(p[0], p[1]) : ms.moveTo(p[0], p[1])));
  grp.add(teil(platte(ms, 0.05), dunkel));
  grp.add(teil(schwung([[0, 0], [0.028, 0.15], [0.055, 0.29], [0.075, 0.38]], [[0.11, 0.092], [0.094, 0.082], [0.082, 0.074], [0.074, 0.07]]), mat, { glatt: true }));
  grp.add(teil(schwung([[0.04, 0.4], [0.108, 0.4], [0.19, 0.368], [0.26, 0.332], [0.315, 0.305], [0.352, 0.287]],
    [[0.07, 0.07], [0.092, 0.086], [0.08, 0.072], [0.064, 0.058], [0.068, 0.064], [0.056, 0.056]], 56), mat, { glatt: true }));
  const backe = new THREE.SphereGeometry(0.074, 20, 14);
  backe.translate(0.118, 0.352, 0);
  grp.add(teil(backe, mat, { glatt: true }));
  grp.add(teil(schwung([[0.05, 0.478], [0.115, 0.488], [0.17, 0.452], [0.195, 0.41]], [[0.028, 0.038], [0.036, 0.045], [0.03, 0.036], [0.01, 0.012]], 28), dunkel, { glatt: true }));
  const versatz = 0.4 + Math.random() * 0.2;   // Anteil der Blinzel-Periode:   // das Pferd blinzelt nie zugleich mit dem Reiter, sondern etwa in der Mitte dazwischen
  for (const s of [-1, 1]) {
    const ohr = new THREE.ConeGeometry(0.04, 0.14, 12);
    ohr.rotateX(s * 0.3);
    ohr.rotateZ(-0.12);
    ohr.translate(0.075, 0.5, s * 0.048);
    grp.add(teil(ohr, mat, { glatt: true }));
    const a = setz(auge(c.eye, 1.05, 1, 1.75, 0.75), 0.2, 0.364, 0.408, 0.913, 0.08, 0.072, 1.02, s, 0.006);
    a.userData.versatz = versatz;
    grp.add(a);
    u.augen.push(a);
    grp.add(setz(auge(c.eye, 0.5, 1, 1.25, 0.5), 0.338, 0.294, 0.439, 0.898, 0.06, 0.058, 0.75, s, 0.002));
    // Maul: kurze Linie seitlich an der Schnauze, nach hinten leicht ansteigend
    const maul = new THREE.CatmullRomCurve3([punkt(0.348, 0.289, 0.439, 0.898, 0.058, 0.056, 2.0, s), punkt(0.325, 0.3, 0.439, 0.898, 0.066, 0.063, 1.9, s), punkt(0.302, 0.3115, 0.439, 0.898, 0.068, 0.063, 1.72, s)]);
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(maul, 12, 0.0055, 6, false), new THREE.MeshBasicMaterial({ color: 0x000000 })));
  }
  const band = new THREE.TorusGeometry(0.066, 0.011, 10, 36);
  band.rotateY(Math.PI / 2);
  band.scale(1, 1, 0.92);
  band.rotateZ(-0.455);
  band.translate(0.275, 0.3245, 0);
  grp.add(teil(band, toon(GOLD), { glatt: true }));
  return grp;
}

// ---------------------------------------------------------------- Die sechs Figuren
const BAU = {
  P(c, sch, u) {
    const g = geist(c, 0.16, 0.5, { augeY: 0.335 });
    sch.add(g.grp); u.saeume.push(g.geo); u.augen.push(...g.augen);
  },

  R(c, sch, u) {
    const R = 0.225, H = 0.63, g = geist(c, R, H, { augeY: 0.335 });
    sch.add(g.grp); u.saeume.push(g.geo); u.augen.push(...g.augen);
    const hut = zinnen(c, R + 0.006);
    hut.position.y = 0.4275;
    sch.add(hut);
  },

  B(c, sch, u) {
    const R = 0.19, H = 0.66, hutY = 0.5175, g = geist(c, R, H, { augeY: 0.405 }), rFn = (y) => koerperRadius(R, H, y);
    sch.add(g.grp); u.saeume.push(g.geo); u.augen.push(...g.augen);
    const hut = mitra(c, R + 0.012);
    hut.position.y = hutY;
    sch.add(hut);
    // Zwei grüne Bänder mit goldenen Enden hängen hinten von der Mitra herunter, unten leicht abstehend
    const hang = (y) => rFn(y) + (hutY - y) * 0.07;
    for (const s of [-1, 1]) {
      sch.add(flicken(hang, Math.PI + s * 0.27, 0.105, 0.2, hutY - 0.012, 0.008, GRUEN, 0.006));
      sch.add(flicken(hang, Math.PI + s * 0.27, 0.105, 0.2, 0.25, 0.0095, GOLD, 0));
    }
    // Priesterstab in der Hand
    const st = stab(0.76);
    st.position.set(R + 0.075, 0, 0.085);
    st.rotation.z = -0.04;
    sch.add(st);
    g.arme[1].position.set(R + 0.045, 0.3, 0.078);
  },

  Q(c, sch, u) {
    const R = 0.205, H = 0.84, g = geist(c, R, H, { augeY: 0.56 });
    sch.add(g.grp); u.saeume.push(g.geo); u.augen.push(...g.augen);
    const hut = zackenkrone(R * 0.925 + 0.004);
    hut.position.y = H - R + 0.38 * R;
    sch.add(hut);
  },

  K(c, sch, u) {
    const R = 0.23, H = 0.94, g = geist(c, R, H, { augeY: 0.63 });
    sch.add(g.grp); u.saeume.push(g.geo); u.augen.push(...g.augen);
    // Krone sitzt leicht schief: um die Mitte der Kopfkuppel gekippt, so liegt sie weiter am Kopf an
    const kipp = new THREE.Group(), hut = zweigkrone(R * 0.925 + 0.004);
    kipp.position.y = H - R;
    kipp.rotation.set(0.06, 0, -0.24);
    hut.position.y = 0.38 * R;
    kipp.add(hut);
    sch.add(kipp);
    // Sense: der lange Stiel läuft steil an der linken Körperseite entlang bis kurz über den Saum, die linke Hand hält ihn,
    // das Blatt liegt über der Krone.
    const oben = H + 0.36, griff = 0.42, unten = 0.1, x0 = -0.4, xGriff = -0.265, z = 0.15, steig = (xGriff - x0) / (oben - griff);
    const se = sense(steig * (oben - unten), unten - oben), rg = Math.hypot(xGriff, z), rh = 0.28;
    se.position.set(x0, oben, z);
    sch.add(se);
    g.arme[0].position.set(xGriff / rg * rh, griff, z / rg * rh);
    g.arme[0].scale.setScalar(1.2);
  },

  // Kleiner Geist reitet auf einem Geisterpferd (Laken statt Beine). Von Kopf bis Schweif knapp ein Feld lang.
  N(c, sch, u) {
    const lage = new THREE.Group(), pf = new THREE.Group(), mat = toon(c.body, THREE.DoubleSide), dunkel = toon(c.shade);
    lage.rotation.y = -Math.PI / 2;
    lage.scale.setScalar(1.05);
    pf.position.x = 0.009;   // Maul und Schweif gleich weit von der Feldmitte
    lage.add(pf);
    sch.add(lage);
    const rumpf = geistGeo(0.17, 0.44, { sx: 1.6, lappen: 8 }), rm = teil(rumpf, mat, { glatt: true }), rr = saumRand(rumpf);
    rm.position.x = rr.position.x = -0.1;
    pf.add(rm, rr);
    u.saeume.push(rumpf);
    const kopf = pferdekopf(c, mat, dunkel, u);
    kopf.position.set(0.05, 0.2, 0);
    kopf.scale.setScalar(1.05);
    pf.add(kopf);
    const schweif = new THREE.Group();
    schweif.add(teil(schwung([[0, 0], [-0.045, 0.04], [-0.075, -0.02], [-0.08, -0.13]], [[0.055, 0.055], [0.058, 0.055], [0.045, 0.045], [0.012, 0.012]]), dunkel, { glatt: true }));
    schweif.position.set(-0.335, 0.33, 0);
    pf.add(schweif);
    const r = geist(c, 0.135, 0.48, { augeY: 0.345, klein: 0.85, zone: 0.16 });
    r.grp.position.set(-0.14, 0.41, 0);
    r.grp.rotation.y = Math.PI / 2;
    r.arme[0].position.set(-0.105, 0.21, 0.085);
    r.arme[1].position.set(0.105, 0.21, 0.085);
    pf.add(r.grp);
    u.saeume.push(r.geo);
    u.augen.push(...r.augen);
    for (const s of [-1, 1]) {
      const linie = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.05, 0.62, s * 0.105), new THREE.Vector3(0.15, 0.5, s * 0.1), new THREE.Vector3(0.337, 0.543, s * 0.066)]);
      pf.add(new THREE.Mesh(new THREE.TubeGeometry(linie, 20, 0.008, 6, false), toon(LEDER)));
    }
    u.extra.push({ o: r.grp, art: 'wippen', y: 0.41 }, { o: schweif, art: 'pendeln' });
  },
};

// ---------------------------------------------------------------- Vorlagen und Exemplare
// Jede Figur wird je Farbe einmal gebaut (Vorlage). Auf dem Brett stehen Kopien, die Geometrie und Material mit der
// Vorlage teilen: eine neue Stellung kostet fast nichts, und es bleibt kein Grafikspeicher liegen (der Trainer gibt
// Geometrien nicht frei). Der Zustand je Figur steht in ZUSTAND, nicht in userData: der Trainer klont Figuren mit
// clone(true), und das kopiert userData über JSON.
const VORLAGEN = new Map(), ZUSTAND = new WeakMap();
const HOEHEN = { king: 1.5, queen: 1.3, bishop: 1.25, knight: 1.25, rook: 1.0, pawn: 0.8 };

function vorlage(art, seite) {
  const key = art + seite;
  let v = VORLAGEN.get(key);
  if (v) return v;
  const c = FARBEN[seite], grp = new THREE.Group();
  if (!BAU[art]) throw new Error('Figur unbekannt: ' + art);
  grp.add(filz());
  const sockel = teil(sockelGeo(), toon(c.body), { glatt: true });
  sockel.position.y = FILZ_H;
  grp.add(sockel);
  // Schwarze Standlinie rund um den Sockel, wie der Umriss im Icon. Sie liegt um die Unterkante des Sockels
  // und ragt über den Filz hinaus.
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(SOCKEL_R + 0.017, SOCKEL_R + 0.017, 0.006, 72), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  stand.position.y = FILZ_H;
  stand.userData.umriss = true;
  grp.add(stand);
  const sch = new THREE.Group();
  sch.position.y = FILZ_H + SOCKEL_H + SCHWEBEN;
  grp.add(sch);
  const u = { geist: sch, ruheY: sch.position.y, saeume: [], augen: [], extra: [] };
  BAU[art](c, sch, u);
  v = { grp, u, teile: [] };
  grp.traverse((o) => { v.teile.push(o); if (o.isMesh && o.material) o.material.toneMapped = false; });
  VORLAGEN.set(key, v);
  return v;
}

function figur(art, seite) {
  const v = vorlage(art, seite), grp = v.grp.clone(true), neu = [];
  grp.traverse((o) => neu.push(o));
  const zu = (o) => neu[v.teile.indexOf(o)];
  ZUSTAND.set(grp, {
    geist: zu(v.u.geist), ruheY: v.u.ruheY, takt: Math.random() * 6.28, zwinkern: 2.5 + Math.random() * 4,
    augen: v.u.augen.map(zu), extra: v.u.extra.map((e) => Object.assign({}, e, { o: zu(e.o) })),
  });
  return grp;
}

// Leben einer Figur: schweben, leicht wiegen, ab und zu blinzeln (das Pferd versetzt zum Reiter). t in Sekunden.
function bewegen(grp, t) {
  const z = ZUSTAND.get(grp);
  if (!z) return;
  const tt = t + z.takt;
  z.geist.position.y = z.ruheY + Math.sin(tt * 1.7) * 0.022;
  z.geist.rotation.z = Math.sin(tt * 1.1) * 0.03;
  for (const a of z.augen) a.scale.y = a.userData.sy * ((tt + (a.userData.versatz || 0) * z.zwinkern) % z.zwinkern < 0.13 ? 0.12 : 1);
  for (const e of z.extra) {
    if (e.art === 'wippen') e.o.position.y = e.y + Math.sin(tt * 3.4) * 0.012;
    else if (e.art === 'pendeln') e.o.rotation.z = Math.sin(tt * 2.3) * 0.25;
  }
}

function ruhe(grp) {
  const z = ZUSTAND.get(grp);
  if (!z) return;
  z.geist.position.y = z.ruheY;
  z.geist.rotation.z = 0;
  for (const a of z.augen) a.scale.y = a.userData.sy;
  for (const e of z.extra) {
    if (e.art === 'wippen') e.o.position.y = e.y;
    else if (e.art === 'pendeln') e.o.rotation.z = 0;
  }
}

// Der Saum wellt je Vorlage einmal für alle Kopien (geteilte Geometrie). t in Sekunden, null = Ruhelage.
function wellen(t) {
  for (const v of VORLAGEN.values()) v.u.saeume.forEach((g, i) => saum(g, t === null ? 0.4 : 0.4 + t * 2.2 + i));
}

return { figur, bewegen, ruhe, wellen, HOEHEN, FARBEN };
}
