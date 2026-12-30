/* Puzzletrainer – Spirit: der kleine Geist mit Sense in seinem Zimmer (nach Martys Icon).
 *
 * Alles ist gezeichnetes SVG und wird je Bild berechnet (keine Bildfolge, keine Bibliothek).
 *
 *   const s = window.Spirit.mount(element, { watch: "#board" });
 *   s.setSolving(true)       Puzzle laeuft: er schaut meist zum Spielbrett (Element aus watch)
 *   s.result(true, 6)        Puzzle-Ergebnis und aktuelle Serie: ab 2 steht die Zahl in der Kerzenflamme,
 *                            bei 5 feiert er, ab 8 brennt das Brett auf dem Tisch; result(false) loescht alles
 *   s.go("tea")              stroll | camera | posters | window | chess | tea | watch
 *   s.play("swing")          swing | drop | twirl | hum | wave | yawn | look | nod | sad ...
 *   s.destroy()
 *
 * Optionen: watch    Element oder Selektor des Spielbretts (Blickrichtung wird daraus berechnet)
 *           posters  zusaetzliche Poster: Bild-URL oder { img, text, bg } oder { fen, arrows, mark, flip, text, bg };
 *                    das erste haengt rechts, alle wechseln sich mit den eingebauten ab
 * Er bewegt sich immer (bewusst unabhaengig von der Einstellung "Animationen aus"),
 * pausiert nur, wenn das Widget nicht sichtbar ist.
 */
(function () {
  "use strict";
  if (window.Spirit) return;

  const NS = "http://www.w3.org/2000/svg";
  const INK = "#07080a";
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const r1 = (n) => Math.round(n * 10) / 10;
  let uid = 0;

  // ---- Verlaufskurven -------------------------------------------------------
  const EASE = {
    lin: (t) => t,
    in: (t) => t * t,
    out: (t) => 1 - (1 - t) * (1 - t),
    io: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    snap: (t) => 1 - Math.pow(1 - t, 4),
    back: (t) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2),
    hold: () => 0
  };

  // ---- Haltung: Grundwerte, Clips addieren darauf ---------------------------
  // y Hoehe, x Seite, lean Neigung, sq Streckung, sa Sensenwinkel, det Sense geloest (0 Hand, 1 Boden),
  // flat Klinge liegt flach, fly/spin Sense in der Luft, reach Hand nach oben, lidL/lidR Lider, happy frohe Augen, wide grosse Augen,
  // lx/ly Blick, face Gesicht zum Betrachter, blush Wangen, arm rechter Arm, wv Winken, mouth Mund,
  // open Hand offen, duck Bauer duckt sich, hop Bauer huepft, trail Schweif, sip Tasse am Mund, say Gedankenblase
  const KEYS = ["x", "y", "lean", "sq", "sa", "det", "flat", "lidL", "lidR", "happy", "wide",
    "lx", "ly", "face", "blush", "arm", "wv", "mouth", "open", "duck", "hop", "trail", "brow", "sip", "say", "fly", "spin", "reach"];
  const ZERO = () => { const o = {}; for (const k of KEYS) o[k] = 0; return o; };

  // Clip = Dauer + Spuren [[Zeit, Wert, Kurve], ...] + Ereignisse [[Zeit, Name], ...]
  const CLIPS = {
    blink: { d: 0.2, tr: { lidL: [[0, 0], [0.07, 1, "in"], [0.11, 1], [0.2, 0, "out"]], lidR: [[0, 0], [0.07, 1, "in"], [0.11, 1], [0.2, 0, "out"]] } },

    look: { d: 4.2, tr: {
      lx: [[0, 0], [0.25, -0.4, "io"], [1.3, -0.4], [1.55, 0.7, "io"], [2.6, 0.7], [2.9, 0, "io"]],
      face: [[0, 0], [0.35, 0.7, "io"], [1.3, 0.7], [1.65, -0.1, "io"], [2.6, -0.1], [3, 0, "io"]],
      ly: [[1.55, 0], [1.8, -0.8, "io"], [2.6, -0.8], [2.9, 0, "io"]],
      lean: [[0, 0], [0.5, -0.28, "io"], [1.35, -0.28], [1.8, 0.2, "io"], [2.7, 0.2], [3.3, 0, "io"]],
      lidL: [[1.36, 0], [1.43, 1], [1.5, 0]], lidR: [[1.36, 0], [1.43, 1], [1.5, 0]]
    } },

    // summt mit geschlossenen Augen vor sich hin
    hum: { d: 5.4, tr: {
      happy: [[0, 0], [0.25, 1, "io"], [4.9, 1], [5.2, 0, "io"]],
      blush: [[0, 0], [0.8, 1, "io"], [4.6, 1], [5.4, 0, "io"]],
      lean: [[0, 0], [0.6, -0.42, "io"], [1.4, 0.42, "io"], [2.2, -0.42, "io"], [3, 0.42, "io"], [3.8, -0.42, "io"], [4.6, 0.25, "io"], [5.4, 0, "io"]],
      sa: [[0, 0], [0.6, -4, "io"], [1.4, 5, "io"], [2.2, -4, "io"], [3, 5, "io"], [3.8, -4, "io"], [4.6, 2, "io"], [5.4, 0, "io"]],
      y: [[0, 0], [0.3, -12, "io"], [0.6, 0, "io"], [1, -14, "io"], [1.4, 0, "io"], [1.8, -14, "io"], [2.2, 0, "io"], [2.6, -14, "io"], [3, 0, "io"], [3.4, -14, "io"], [3.8, 0, "io"], [4.2, -12, "io"], [4.6, 0, "io"]]
    }, ev: [[0.7, "note"], [2.2, "note"], [3.7, "note"]] },

    wave: { d: 3, tr: {
      arm: [[0, 0], [0.4, 1, "back"], [2.3, 1], [2.75, 0, "io"]],
      wv: [[0.4, 0], [0.6, 1, "io"], [0.85, -1, "io"], [1.1, 1, "io"], [1.35, -1, "io"], [1.6, 1, "io"], [1.85, -1, "io"], [2.1, 0, "io"]],
      face: [[0, 0], [0.4, 0.6, "io"], [2.3, 0.6], [2.8, 0, "io"]],
      happy: [[0.35, 0], [0.5, 1, "io"], [1.9, 1], [2.1, 0, "io"]],
      blush: [[0.2, 0], [0.6, 1, "io"], [2.2, 1], [2.9, 0, "io"]],
      lean: [[0, 0], [0.4, -0.22, "out"], [2.3, -0.22], [2.9, 0, "io"]],
      y: [[0, 0], [0.2, 8, "out"], [0.45, -22, "out"], [0.8, 0, "io"]]
    } },

    yawn: { d: 3.6, tr: {
      mouth: [[0.3, 0], [0.9, 1, "io"], [1.9, 1.15, "io"], [2.4, 0, "io"]],
      lidL: [[0, 0], [0.7, 0.75, "io"], [1, 1, "io"], [2.2, 1], [2.6, 0.45, "io"], [3.1, 0.5], [3.4, 0, "io"]],
      lidR: [[0, 0], [0.7, 0.75, "io"], [1, 1, "io"], [2.2, 1], [2.6, 0.45, "io"], [3.1, 0.5], [3.4, 0, "io"]],
      sq: [[0, 0], [0.5, -0.04, "io"], [1.4, 0.085, "io"], [2, 0.085], [2.6, -0.04, "io"], [3.3, 0, "io"]],
      lean: [[0.3, 0], [1.3, -0.4, "io"], [2, -0.4], [2.9, 0, "io"]],
      arm: [[0.4, 0], [1.1, 0.9, "io"], [2, 0.9], [2.7, 0, "io"]]
    } },

    // ausholen – durchziehen – nachschwingen – stolz schauen
    swing: { d: 3.5, tr: {
      brow: [[0.1, 0], [0.35, -1, "io"], [1, -1], [1.3, 0, "io"]],
      sa: [[0, 0], [0.5, -33, "io"], [0.68, -37, "lin"], [0.88, 50, "io"], [1.05, 58, "out"], [1.3, 53, "io"], [1.95, -9, "io"], [2.3, 3, "io"], [2.6, 0, "io"]],
      lean: [[0, 0], [0.5, -0.75, "io"], [0.68, -0.82], [0.9, 0.85, "io"], [1.3, 0.7, "io"], [2, -0.12, "io"], [2.4, 0, "io"]],
      x: [[0, 0], [0.5, -26, "io"], [0.68, -28], [0.92, 34, "io"], [1.3, 28], [2.1, 0, "io"]],
      sq: [[0, 0], [0.55, -0.075, "io"], [0.8, 0.06, "out"], [1.1, -0.03, "io"], [1.5, 0, "io"]],
      lidL: [[0.1, 0], [0.4, 0.45, "io"], [1, 0.45], [1.3, 0, "io"]],
      lidR: [[0.1, 0], [0.4, 0.45, "io"], [1, 0.45], [1.3, 0, "io"]],
      lx: [[0.1, 0], [0.4, 0.5, "io"], [1.3, 0.5], [1.8, 0, "io"]],
      ly: [[0.1, 0], [0.4, 0.35, "io"], [1.3, 0.35], [1.8, 0, "io"]],
      face: [[1.9, 0], [2.25, 0.7, "io"], [3, 0.7], [3.4, 0, "io"]],
      blush: [[2, 0], [2.4, 1, "io"], [3, 1], [3.5, 0, "io"]],
      trail: [[0.68, 0], [0.74, 1], [0.92, 1], [1.35, 0, "out"]],
      duck: [[0.55, 0], [0.74, 1, "snap"], [1.25, 1], [1.55, -0.14, "io"], [1.75, 0.06, "io"], [1.9, 0, "io"]]
    }, ev: [[0.7, "whoosh"]] },

    // Sense hochwerfen, hinterherschauen, auffangen, freuen
    twirl: { d: 3.3, tr: {
      fly: [[0.42, 0], [0.97, 440, "out"], [1.52, 0, "in"]],
      spin: [[0.42, 0], [0.72, 70, "in"], [1.24, 305, "lin"], [1.52, 360, "out"]],
      sa: [[0, 0], [0.3, 13, "io"], [0.42, -4, "in"], [1.5, 0, "io"], [1.62, 12, "out"], [1.95, -4, "io"], [2.25, 0, "io"]],
      reach: [[0.3, 0], [0.5, 1, "out"], [1.25, 1], [1.52, 0, "io"]],
      open: [[0.4, 0], [0.5, 1, "out"], [1.46, 1], [1.54, 0]],
      arm: [[0.3, 0], [0.55, 1, "out"], [1.4, 1], [1.62, 0, "io"], [2, 0], [2.25, 0.9, "back"], [2.8, 0.9], [3.15, 0, "io"]],
      y: [[0, 0], [0.3, 20, "io"], [0.46, -34, "out"], [0.75, 0, "io"], [1.5, 0], [1.62, 22, "out"], [1.95, -36, "out"], [2.25, 6, "in"], [2.4, 0, "io"]],
      sq: [[0, 0], [0.3, -0.1, "io"], [0.46, 0.1, "out"], [0.8, 0.02, "io"], [1.5, 0.03], [1.62, -0.11, "out"], [1.9, 0.06, "io"], [2.25, -0.04, "io"], [2.45, 0, "io"]],
      lean: [[0, 0], [0.3, 0.18, "io"], [0.5, -0.25, "out"], [1.45, -0.2], [1.62, 0.2, "out"], [2, 0, "io"]],
      ly: [[0.3, 0], [0.55, -2.6, "io"], [1.2, -2.6], [1.55, 0.3, "io"], [1.9, 0, "io"]],
      wide: [[0.4, 0], [0.55, 0.7, "out"], [1.45, 0.7], [1.7, 0, "io"]],
      happy: [[1.75, 0], [1.88, 1, "io"], [2.9, 1], [3.1, 0, "io"]],
      blush: [[1.6, 0], [1.95, 1, "io"], [2.8, 1], [3.3, 0, "io"]],
      hop: [[1.56, 0], [1.76, 0.8, "out"], [1.96, 0, "in"]]
    }, ev: [[1.53, "puff"], [1.86, "spark"]] },

    // doest weg, die Sense rutscht, Schreck, verlegener Blick, aufheben
    drop: { d: 7.8, tr: {
      lidL: [[0, 0], [0.5, 0.5, "io"], [0.8, 0.35, "io"], [1.5, 0.94, "io"], [1.98, 0.97], [2.04, 0, "out"], [3.55, 0], [3.62, 1], [3.72, 0], [3.86, 0], [3.93, 1], [4.03, 0]],
      lidR: [[0, 0], [0.5, 0.5, "io"], [0.8, 0.35, "io"], [1.5, 0.94, "io"], [1.98, 0.97], [2.04, 0, "out"], [3.55, 0], [3.62, 1], [3.72, 0], [3.86, 0], [3.93, 1], [4.03, 0]],
      lean: [[0, 0], [0.6, 0.2, "io"], [0.85, 0.08, "io"], [1.6, 0.55, "io"], [2, 0.55], [2.12, -0.45, "out"], [2.6, 0.12, "io"], [3.1, 0.22, "io"], [3.5, -0.1, "io"], [4.5, -0.1], [5, 0.95, "io"], [5.35, 0.95], [5.8, -0.25, "back"], [6.3, 0, "io"]],
      open: [[1.4, 0], [1.6, 1, "io"], [5.1, 1], [5.3, 0, "io"]],
      sa: [[0, 0], [0.8, 3, "io"], [1.5, 9, "io"], [1.99, 109, "in"], [2.1, 100, "out"], [2.21, 109, "in"], [2.28, 106, "out"], [2.36, 109, "in"], [5.3, 109], [5.85, -13, "io"], [6.15, 4, "io"], [6.4, 0, "io"]],
      det: [[1.48, 0], [1.99, 1, "in"], [5.25, 1], [5.75, 0, "io"]],
      flat: [[1.5, 0], [2, 1, "in"], [5.3, 1], [5.75, 0, "io"]],
      y: [[0, 0], [1.6, 12, "io"], [2.02, 14], [2.24, -78, "out"], [2.5, 8, "in"], [2.64, -10, "out"], [2.8, 0, "io"], [4.5, 0], [5, 26, "io"], [5.35, 26], [5.75, -24, "out"], [6.1, 0, "io"]],
      sq: [[0, 0], [1.6, -0.06, "io"], [2.02, -0.07], [2.14, 0.12, "out"], [2.45, 0.02, "io"], [2.52, -0.08, "out"], [2.75, 0.02, "io"], [2.95, 0, "io"], [4.5, 0], [5, -0.1, "io"], [5.35, -0.1], [5.65, 0.05, "out"], [6, 0, "io"]],
      wide: [[2.02, 0], [2.1, 1, "out"], [2.9, 1], [3.2, 0, "io"]],
      mouth: [[2.04, 0], [2.12, 0.62, "out"], [2.75, 0.5], [3.05, 0, "io"]],
      ly: [[2.5, 0], [2.75, 1.1, "io"], [3.3, 1.1], [3.5, 0, "io"], [4.45, 0], [4.65, 1.1, "io"], [5.4, 1.1], [5.7, 0, "io"]],
      lx: [[2.5, 0], [2.75, 0.5, "io"], [3.3, 0.5], [3.5, 0, "io"], [4.45, 0], [4.65, 0.5, "io"], [5.4, 0.5], [5.7, 0, "io"]],
      face: [[3.3, 0], [3.55, 0.85, "io"], [4.4, 0.85], [4.65, 0, "io"], [6, 0], [6.3, 0.6, "io"], [7.2, 0.6], [7.6, 0, "io"]],
      blush: [[3.3, 0], [3.8, 1.4, "io"], [4.6, 1, "io"], [7, 1], [7.8, 0, "io"]],
      happy: [[6.2, 0], [6.35, 1, "io"], [7.1, 1], [7.25, 0, "io"]],
      arm: [[4.6, 0], [5, 0.25, "io"], [5.6, 0, "io"]],
      hop: [[1.99, 0], [2.16, 1.15, "out"], [2.36, 0, "in"], [2.46, 0.35, "out"], [2.58, 0, "in"]],
      duck: [[2.36, 0], [2.4, 0.3], [2.46, 0], [2.58, 0], [2.62, 0.2], [2.76, 0]]
    }, ev: [[1.99, "clank"], [5.72, "shine"]] },

    // Tee trinken
    sip: { d: 3.4, tr: {
      sip: [[0, 0], [0.8, 1, "io"], [2, 1], [2.8, 0, "io"]],
      lidL: [[0.5, 0], [0.85, 1, "io"], [2.5, 1], [2.8, 0, "io"]], lidR: [[0.5, 0], [0.85, 1, "io"], [2.5, 1], [2.8, 0, "io"]],
      blush: [[0.8, 0], [1.6, 1.3, "io"], [2.8, 1.1], [3.4, 0, "io"]],
      lean: [[0.4, 0], [1, -0.16, "io"], [2, -0.16], [2.8, 0, "io"]],
      sq: [[1.9, 0], [2.3, 0.035, "io"], [2.7, -0.04, "io"], [3.2, 0, "io"]]
    }, ev: [[2.4, "steam"]] },

    // gruebeln: schaut nach oben und murmelt "takes takes ..." (Gedankenblase: say)
    ponder: { d: 4.6, tr: {
      say: [[0.35, 0], [0.6, 1, "back"], [4.05, 1], [4.3, 0, "io"]],
      face: [[0, 0], [0.4, 1, "io"], [3.9, 1], [4.4, 0, "io"]],
      ly: [[0, 0], [0.4, -2.4, "io"], [3.9, -2.4], [4.4, 0, "io"]],
      lx: [[0, 0], [0.4, -0.3, "io"], [1.8, 0.3, "io"], [3.2, -0.3, "io"], [4.2, 0, "io"]],
      lean: [[0, 0], [0.6, -0.26, "io"], [1.9, 0.2, "io"], [3.2, -0.24, "io"], [4.3, 0, "io"]],
      mouth: [[0.65, 0], [0.75, 0.42], [0.95, 0.12], [1.05, 0], [1.45, 0], [1.55, 0.42], [1.75, 0.12], [1.85, 0], [2.35, 0], [2.45, 0.3], [2.65, 0]],
      y: [[0.6, 0], [0.75, -9, "out"], [1, 0, "io"], [1.4, 0], [1.55, -9, "out"], [1.8, 0, "io"]]
    } },

    // auf Zehenspitzen, um besser zu sehen
    tiptoe: { d: 2.8, tr: {
      y: [[0, 0], [0.2, 8, "out"], [0.6, -58, "out"], [2, -52], [2.4, 4, "io"], [2.6, 0]],
      sq: [[0, 0], [0.2, -0.05, "out"], [0.6, 0.07, "io"], [2, 0.07], [2.4, -0.05, "io"], [2.7, 0, "io"]],
      lean: [[0.4, 0], [0.8, 0.35, "io"], [2, 0.35], [2.5, 0, "io"]],
      wide: [[0.4, 0], [0.7, 0.5, "io"], [1.9, 0.5], [2.2, 0, "io"]]
    } },

    tilt: { d: 3, tr: {
      lean: [[0, 0], [0.6, -0.45, "io"], [1.3, -0.45], [1.9, 0.45, "io"], [2.4, 0.45], [3, 0, "io"]],
      lx: [[0, 0], [0.6, -0.3, "io"], [1.3, -0.3], [1.9, 0.4, "io"], [2.4, 0.4], [3, 0, "io"]]
    } },

    // zeigt auf die Figur, die er zieht
    point: { d: 2.2, tr: {
      arm: [[0, 0], [0.45, 0.8, "back"], [1.3, 0.8], [1.8, 0, "io"]],
      lean: [[0, 0], [0.5, 0.28, "io"], [1.3, 0.28], [1.9, 0, "io"]],
      happy: [[1.2, 0], [1.35, 1, "io"], [1.9, 1], [2.1, 0, "io"]],
      blush: [[1.1, 0], [1.4, 1, "io"], [1.8, 1], [2.2, 0, "io"]]
    }, ev: [[0.5, "move"]] },

    nod: { d: 1.5, tr: {
      happy: [[0, 0], [0.15, 1, "io"], [1.1, 1], [1.3, 0, "io"]],
      blush: [[0, 0], [0.3, 0.9, "io"], [1, 0.9], [1.5, 0, "io"]],
      y: [[0, 0], [0.16, 12, "out"], [0.42, -40, "out"], [0.7, 8, "in"], [0.9, 0, "io"]],
      sq: [[0, 0], [0.16, -0.06, "out"], [0.36, 0.06, "out"], [0.7, -0.05, "in"], [0.95, 0, "io"]],
      sa: [[0, 0], [0.4, -7, "out"], [0.75, 5, "io"], [1.1, 0, "io"]]
    }, ev: [[0.3, "spark"]] },

    sad: { d: 2.8, tr: {
      brow: [[0, 0], [0.25, 1, "io"], [1.6, 1], [1.9, 0, "io"]],
      lidL: [[0, 0], [0.3, 0.5, "io"], [1.5, 0.5], [1.9, 0, "io"]], lidR: [[0, 0], [0.3, 0.5, "io"], [1.5, 0.5], [1.9, 0, "io"]],
      ly: [[0, 0], [0.35, 0.9, "io"], [1.5, 0.9], [1.9, 0, "io"]],
      y: [[0, 0], [0.5, 16, "io"], [1.5, 16], [2, 0, "io"]],
      sq: [[0, 0], [0.5, -0.075, "io"], [1.5, -0.075], [2, 0.02, "io"], [2.3, 0, "io"]],
      sa: [[0, 0], [0.5, 13, "io"], [1.5, 13], [2.1, -2, "io"], [2.4, 0, "io"]],
      lean: [[0, 0], [0.5, 0.25, "io"], [1.5, 0.25], [2.1, 0, "io"]],
      face: [[1.6, 0], [2, 0.6, "io"], [2.4, 0.6], [2.8, 0, "io"]]
    } },

    poke: { d: 1.1, tr: {
      sq: [[0, 0], [0.09, -0.15, "out"], [0.26, 0.09, "io"], [0.44, -0.05, "io"], [0.62, 0.02, "io"], [0.8, 0, "io"]],
      happy: [[0, 0], [0.08, 1], [0.8, 1], [0.95, 0, "io"]],
      blush: [[0, 0], [0.15, 1.2, "io"], [0.7, 1], [1.1, 0, "io"]],
      lean: [[0, 0], [0.2, 0.22, "out"], [0.4, -0.2, "io"], [0.6, 0.12, "io"], [0.85, 0, "io"]]
    } },

    wakeup: { d: 1.6, tr: {
      y: [[0, 0], [0.18, -46, "out"], [0.45, 8, "in"], [0.65, 0, "io"]],
      wide: [[0, 0], [0.1, 0.8, "out"], [0.5, 0.8], [0.8, 0, "io"]],
      sq: [[0, 0], [0.14, 0.09, "out"], [0.45, -0.06, "io"], [0.7, 0, "io"]],
      lidL: [[0.85, 0], [0.92, 1], [1.02, 0], [1.14, 0], [1.21, 1], [1.31, 0]], lidR: [[0.85, 0], [0.92, 1], [1.02, 0], [1.14, 0], [1.21, 1], [1.31, 0]]
    } }
  };

  function sample(track, t) {
    if (t <= track[0][0]) return track[0][1];
    for (let i = 1; i < track.length; i++) {
      const b = track[i];
      if (t <= b[0]) {
        const a = track[i - 1], u = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
        return lerp(a[1], b[1], (EASE[b[2]] || EASE.lin)(u));
      }
    }
    return track[track.length - 1][1];
  }

  // ---- Feder (halb-implizit) ------------------------------------------------
  function Spring(k, c) { this.k = k; this.c = c; this.v = 0; this.x = 0; }
  Spring.prototype.step = function (target, dt) {
    this.v += (this.k * (target - this.x) - this.c * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  };

  // ---- Geometrie des Geistes (Koordinaten = Icon auf 1024 px) ---------------
  const CX = 494, HEM = 868, TOP = 310, RAD = 154;
  const HAND = [508, 680], FLOOR = [452, 884], PARK = [176, 772];
  const BLADE = "M340 175C420 115 520 90 620 92C750 95 850 160 933 242C840 205 740 188 640 188C530 188 430 225 365 287Z";
  const BLADE_HI = "M356 246C450 180 545 152 640 152C745 153 850 190 933 242C840 205 740 188 640 188C530 188 430 225 365 287Z";
  const STAFF = "M336 182C340 250 372 345 412 440C450 530 480 595 506 655L550 774";

  // ---- Raum -----------------------------------------------------------------
  // X rechts, Z in die Tiefe, Hoehe nach oben. Augenhoehe CAM, Brennweite FOC, Rueckwand bei WALL.
  // Bildschirm: x = (X - camX) * s, y = (CAM - Hoehe) * s, s = FOC / (FOC + Z).
  const CAM = 480, FOC = 1400, WALL = 1100, TILE = 330;
  const VH = 890, VTOP = -330;
  const sc = (z) => FOC / (FOC + z);
  const SW = sc(WALL);
  const TABLE = [-1000, 520], CHAIR = [1030, 600], SIDE = [600, 610];

  const PIECE = {
    p: "M-27 0C-27 -14 -14 -16 -10 -40C-24 -50 -20 -74 0 -74C20 -74 24 -50 10 -40C14 -16 27 -14 27 0Z",
    r: "M-28 0V-12L-18 -20V-60H-26V-90H-12V-79H-6V-90H6V-79H12V-90H26V-60H18V-20L28 -12V0Z",
    b: "M-27 0C-27 -14 -12 -16 -10 -40C-30 -58 -14 -88 0 -104C14 -88 30 -58 10 -40C12 -16 27 -14 27 0Z",
    n: "M-28 0C-28 -14 -20 -16 -18 -28C-16 -50 -4 -54 -6 -62L-26 -52L-34 -64L-14 -90L-10 -104L4 -94C26 -82 28 -50 24 -14L28 0Z",
    q: "M-29 0C-29 -14 -14 -18 -12 -50L-28 -98L-12 -80L0 -110L12 -80L28 -98L12 -50C14 -18 29 -14 29 0Z",
    k: "M-29 0C-29 -14 -14 -18 -12 -48C-30 -64 -22 -90 -5 -88V-98H-14V-108H-5V-118H5V-108H14V-98H5V-88C22 -90 30 -64 12 -48C14 -18 29 -14 29 0Z"
  };
  const W_ = "#efe9d8", B_ = "#3d444e";
  const piece = (t, x, y, k, col, extra) => '<path ' + (extra || "") + ' d="' + PIECE[t] + '" transform="translate(' + x + " " + y + ") scale(" + k + ')" fill="' + col + '" stroke="' + INK + '" stroke-width="6" stroke-linejoin="round"/>';

  // Feld (0..7, 0..4) auf dem Tischbrett -> Punkt
  const BX = (c, r) => { const u = r / 5; return [(c - 4) * lerp(54, 45, u) - 6, lerp(-280, -342, u)]; };

  // x, y, Groesse, Nummer, leicht schief
  const SLOTS = [[-920, -700, 1, 0, -1.2], [-385, -700, 1, 1, 1], [1745, -838, 0.76, 2, 1.5]];

  // ---- Poster ---------------------------------------------------------------
  // fen nur die Figuren; arrows [von, nach, Farbe]; mark [Feld, Text]; hot markierte Felder; flip = aus Sicht von Schwarz
  const PW = 440, PH = 580, GREEN = "#4f9a4a", GOLD = "#f0b429";
  const POSTERS = [
    { bg: "#2f5d46", fen: "1r4k1/5p1p/2B1pn2/6p1/8/6P1/4PP1P/3R2K1", hot: ["g7", "g5"], text: "Turm im Kreis",
      arrows: [["d1", "d8", GREEN], ["d8", "a8", GREEN], ["a8", "a1", GREEN], ["a1", "d1", GREEN], ["c6", "a8", GREEN], ["c6", "h1", GREEN], ["f6", "g4", GREEN]], rings: "f7 h7 c6 e6 f6 g5 g3 e2 f2 h2" },
    { bg: "#8c3b3b", fen: "rk1q2r1/pp5p/2pN4/3nQ3/2Bn4/P6b/RP1P1PPP/2B2RK1", flip: true, hot: ["c8", "h3"], mark: ["h3", "??"], text: "Lh3??",
      arrows: [["d4", "f3", GREEN], ["c4", "d5", "#5b6f9e"], ["d6", "f5", "#5b6f9e"]] },
    { bg: "#b5702f", fen: "r1b1kb1r/1pp1qppp/p1n5/1B1Qp3/4P3/5N2/PPP2PPP/R1B2RK1", hot: ["a7", "a6"], hotc: "#d1583c", mark: ["a6", "??"], text: "+6,1" },
    { bg: "#23486b", fen: "4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4", arrows: [["b3", "b8", GOLD]], mark: ["b8", "!!"], text: "Paris 1858" },
    { bg: "#5a3f73", fen: "r1bk2nr/p2p1pNp/n2B4/1p1NP2P/6P1/3P1Q2/P1P1K3/q5b1", arrows: [["f3", "f6", GOLD]], mark: ["f6", "!!"], text: "London 1851" },
    { bg: "#1f5f66", fen: "5rk1/pp4pp/4p3/2R3Q1/3n4/2q4r/P1P2PPP/5RK1", flip: true, arrows: [["c3", "g3", GOLD]], mark: ["g3", "!!"], text: "Breslau 1912" },
    { bg: "#7a4a2a", fen: "r3r1k1/pp3pbp/1qp3p1/2B5/2BP2b1/Q1n2N2/P4PPP/3R1K1R", flip: true, arrows: [["g4", "e6", GOLD]], mark: ["e6", "!!"], text: "New York 1956" }
  ];
  const escX = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");

  function posterArt(q) {
    const N = 49, X0 = -4 * N, Y0 = -PH / 2 + 26;
    const font = ' text-anchor="middle" font-family="Space Grotesk,Inter,Arial,sans-serif" font-weight="700"';
    const at = (f) => { let c = f.charCodeAt(0) - 97, r = 8 - Number(f[1]); if (q.flip) { c = 7 - c; r = 7 - r; } return [X0 + (c + 0.5) * N, Y0 + (r + 0.5) * N]; };
    let s = '<rect x="' + -PW / 2 + '" y="' + -PH / 2 + '" width="' + PW + '" height="' + PH + '" fill="' + (q.bg || "#2b313a") + '"/>';
    if (q.img) s += '<rect x="' + (X0 - 8) + '" y="' + (Y0 - 8) + '" width="' + (8 * N + 16) + '" height="' + (8 * N + 16) + '" fill="#f0ead6"/><image x="' + X0 + '" y="' + Y0 + '" width="' + 8 * N + '" height="' + 8 * N + '" preserveAspectRatio="xMidYMid slice" href="' + escX(q.img) + '"/>';
    else {
      let d = "";
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) d += "M" + (X0 + c * N) + " " + (Y0 + r * N) + "h" + N + "v" + N + "h-" + N + "Z";
      s += '<rect x="' + (X0 - 8) + '" y="' + (Y0 - 8) + '" width="' + (8 * N + 16) + '" height="' + (8 * N + 16) + '" fill="#171a1f"/><rect x="' + X0 + '" y="' + Y0 + '" width="' + 8 * N + '" height="' + 8 * N + '" fill="#ecdcba"/><path d="' + d + '" fill="#a9835f"/>';
      for (const f of q.hot || []) { const a = at(f); s += '<rect x="' + (a[0] - N / 2) + '" y="' + (a[1] - N / 2) + '" width="' + N + '" height="' + N + '" fill="' + (q.hotc || "#c3cc4a") + '" opacity=".8"/>'; }
      q.fen.split("/").forEach((l, y) => {
        let x = 0;
        for (const h of l) {
          if (h > "0" && h < "9") { x += Number(h); continue; }
          const a = at("abcdefgh"[x++] + (8 - y));
          s += piece(h.toLowerCase(), a[0], a[1] + N * 0.42, 0.37, h < "a" ? "#fbf7ea" : "#2c3138");
        }
      });
      for (const f of q.rings ? q.rings.split(" ") : []) { const a = at(f); s += '<circle cx="' + a[0] + '" cy="' + a[1] + '" r="' + (N / 2 - 3) + '" fill="none" stroke="' + GREEN + '" stroke-width="5" opacity=".9"/>'; }
      for (const w of q.arrows || []) {
        const a = at(w[0]), b = at(w[1]), l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, e = [b[0] - ux * 26, b[1] - uy * 26];
        s += '<g opacity=".82"><path d="M' + r1(a[0]) + " " + r1(a[1]) + "L" + r1(e[0]) + " " + r1(e[1]) + '" stroke="' + w[2] + '" stroke-width="12" stroke-linecap="round"/><path d="M' + r1(b[0]) + " " + r1(b[1]) + "L" + r1(e[0] - uy * 18) + " " + r1(e[1] + ux * 18) + "L" + r1(e[0] + uy * 18) + " " + r1(e[1] - ux * 18) + 'Z" fill="' + w[2] + '"/></g>';
      }
      if (q.mark) {
        const a = at(q.mark[0]), good = q.mark[1][0] === "!";
        s += '<g transform="translate(' + (a[0] + 20) + " " + (a[1] - 20) + ')"><circle r="23" fill="' + (good ? "#1ba3a3" : "#c8403a") + '" stroke="#fff" stroke-width="4"/><text y="11" font-size="31" fill="#fff"' + font + ">" + q.mark[1] + "</text></g>";
      }
    }
    const y = Y0 + 8 * N, t = q.text || "";
    s += '<text y="' + (y + 88) + '" font-size="' + (t.length > 13 ? 46 : 54) + '" fill="#f7f1df"' + font + ">" + escX(t) + '</text><path d="M-60 ' + (y + 122) + 'H60" stroke="#f7f1df" stroke-width="7" stroke-linecap="round" opacity=".65"/>';
    // Papierkante und Klebestreifen
    s += '<rect x="' + -PW / 2 + '" y="' + -PH / 2 + '" width="' + PW + '" height="' + PH + '" fill="none" stroke="' + INK + '" stroke-width="9"/>';
    for (const c of [-1, 1]) s += '<rect x="-46" y="-15" width="92" height="30" fill="#e9dcae" stroke="' + INK + '" stroke-width="6" transform="translate(' + c * (PW / 2 - 14) + " " + (-PH / 2 + 8) + ") rotate(" + c * 40 + ')"/>';
    return s;
  }

  // Puzzleteil und Schach-Engine (Chip mit Koenig) als kleine Rahmen
  const FRAME = (bg, inner) => '<rect x="-128" y="-128" width="256" height="256" rx="8" fill="' + bg + '" stroke="' + INK + '" stroke-width="36"/><rect x="-128" y="-128" width="256" height="256" rx="8" fill="none" stroke="#a87c4a" stroke-width="18"/>' + inner;
  const JIGSAW = '<path d="M-74 -62H-24C-40 -104 40 -104 24 -62H74V-14C112 -30 112 46 74 30V78H24C40 40 -40 40 -24 78H-74V30C-36 46 -36 -30 -74 -14Z" fill="#8fbf5f" stroke="' + INK + '" stroke-width="10" stroke-linejoin="round"/><path d="M-60 -48H-34" stroke="#c9e6a4" stroke-width="9" stroke-linecap="round"/>';
  const CHIP = (() => {
    let d = "";
    for (const o of [-48, -16, 16, 48]) d += "M" + o + " -98V-70M" + o + " 98V70M-98 " + o + "H-70M98 " + o + "H70";
    return '<path d="' + d + '" stroke="#e0b052" stroke-width="13" stroke-linecap="round"/><rect x="-72" y="-72" width="144" height="144" rx="14" fill="#2b313a" stroke="' + INK + '" stroke-width="10"/><rect data-p="core" x="-54" y="-54" width="108" height="108" rx="8" fill="#1ba3a3"/>' + piece("k", 0, 50, 0.84, "#f7f1df");
  })();

  function wallArt(u) {
    const ol = ' stroke="' + INK + '" stroke-width="10" stroke-linejoin="round"';
    let s = '<rect x="-7000" y="-1800" width="14000" height="1560" fill="#232932"/>';
    // Taefelung und Leiste
    s += '<rect x="-7000" y="-250" width="14000" height="250" fill="#2c2a2b"/>';
    let pl = "";
    for (let x = -3600; x < 3700; x += 240) pl += "M" + x + " -226h196v166h-196Z";
    s += '<path d="' + pl + '" fill="#332f2d"/><rect x="-7000" y="-262" width="14000" height="22" fill="#5a4331"/><rect x="-7000" y="-38" width="14000" height="38" fill="#443224"/>';
    // Fenster
    s += '<g data-go="window" transform="translate(-1180 -1190) scale(1.75)"><g clip-path="' + u("w") + '"><rect x="-300" y="150" width="250" height="380" fill="' + u("n") + '"/><path d="M-300 470Q-240 430 -180 462T-50 440V530H-300Z" fill="#c9d6e6" opacity=".55"/><circle cx="-118" cy="268" r="34" fill="#f3ead0"/><circle cx="-104" cy="258" r="30" fill="#24365a"/><g data-p="snow" fill="#eef3fa"></g></g>' +
      '<path d="M-300 520V300A125 125 0 0 1 -50 300V520ZM-175 175V520M-300 372H-50" fill="none" stroke="#6a4c33" stroke-width="15" stroke-linejoin="round"/><rect x="-328" y="514" width="306" height="22" rx="5" fill="#6a4c33"/></g>';
    // drei Posterplaetze (Inhalt kommt in mount) und zwei kleine Rahmen
    for (const q of SLOTS) s += '<g data-go="posters" data-slot="' + q[3] + '" transform="translate(' + q[0] + " " + q[1] + ") rotate(" + q[4] + ") scale(" + q[2] + ')"><g data-p="poster' + q[3] + '"></g></g>';
    s += '<g data-go="posters" transform="translate(95 -545) scale(.9)">' + FRAME("#2a3f5c", JIGSAW) + '</g><g data-go="posters" transform="translate(415 -690) scale(.9)">' + FRAME("#3b2f3f", CHIP) + "</g>";
    // Wanduhr mit echter Zeit
    let tk = "";
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12; tk += "M" + r1(Math.sin(a) * 74) + " " + r1(-Math.cos(a) * 74) + "L" + r1(Math.sin(a) * 86) + " " + r1(-Math.cos(a) * 86); }
    s += '<g transform="translate(95 -850)"><circle r="106" fill="#f0ead6" stroke="#8a6a3c" stroke-width="20"/><circle r="116" fill="none" stroke="' + INK + '" stroke-width="7"/><path d="' + tk + '" stroke="#4b535e" stroke-width="8" stroke-linecap="round"/><path data-p="hh" d="M0 10V-48" stroke="' + INK + '" stroke-width="14" stroke-linecap="round"/><path data-p="mm" d="M0 14V-72" stroke="' + INK + '" stroke-width="9" stroke-linecap="round"/><circle r="9" fill="#d1685f"/></g>';
    // Regal: Buecher, Pokal, Figuren
    const bk = [[-330, 44, 168, "#6f8f52"], [-284, 36, 190, "#b5654f"], [-246, 50, 158, "#4f6f8f"], [-194, 34, 180, "#e0a458"], [-158, 44, 172, "#5d5478"], [-40, 46, 176, "#b5654f"], [8, 38, 160, "#3a6a72"]];
    s += '<g transform="translate(950 -770)">' + bk.map((b) => '<rect x="' + b[0] + '" y="' + -b[2] + '" width="' + b[1] + '" height="' + b[2] + '" fill="' + b[3] + '"' + ol + '/><path d="M' + (b[0] + 9) + " " + (-b[2] + 32) + "h" + (b[1] - 18) + '" stroke="#f0ead6" stroke-width="7" opacity=".7"/>').join("") +
      piece("n", -80, 0, 1.15, W_) +
      '<path d="M130 -150H222C222 -84 206 -62 188 -58V-28H208V0H144V-28H164V-58C146 -62 130 -84 130 -150ZM130 -132C96 -134 100 -86 142 -88M222 -132C256 -134 252 -86 210 -88" fill="#e0b052"' + ol + '/>' + piece("k", 296, 0, 1.2, B_) +
      '<rect x="-360" y="0" width="720" height="30" fill="#7a5533"' + ol + '/><path d="M-280 34V74M280 34V74" stroke="#5a4331" stroke-width="20" stroke-linecap="round"/></g>';
    return s;
  }

  function tableArt(u) {
    const ol = ' stroke="' + INK + '" stroke-width="9" stroke-linejoin="round"';
    let s = '<ellipse cx="0" cy="-14" rx="430" ry="42" fill="#0b0d10" opacity=".34"/>';
    s += '<path d="M-318 -250L-306 -40H-276L-270 -250ZM318 -250L306 -40H276L270 -250Z" fill="#4d3622"' + ol + '/>';
    s += '<path d="M-372 -236L-356 0H-318L-308 -236ZM372 -236L356 0H318L308 -236Z" fill="#6b4a2c"' + ol + '/>';
    s += '<path d="M-372 -262H372V-206H-372Z" fill="#6b4a2c"' + ol + '/><path d="M-344 -352H344L402 -262H-402Z" fill="#98703f"' + ol + '/><rect x="-402" y="-264" width="804" height="24" rx="5" fill="#7f5a34"' + ol + '/>';
    s += '<path d="M-330 -300H-210M250 -322H318M-120 -272H-30M190 -276H330" stroke="#7f5a34" stroke-width="6" stroke-linecap="round"/>';
    // Brett
    const q = (c, r) => { const p = BX(c, r); return r1(p[0]) + " " + r1(p[1]); };
    s += '<path d="M' + r1(BX(0, 0)[0] - 14) + " -272L" + r1(BX(8, 0)[0] + 14) + " -272L" + r1(BX(8, 5)[0] + 10) + " -348L" + r1(BX(0, 5)[0] - 10) + ' -348Z" fill="#5a3d24"' + ol + '/><path d="M' + q(0, 0) + "L" + q(8, 0) + "L" + q(8, 5) + "L" + q(0, 5) + 'Z" fill="#edebd2"/>';
    let d = "";
    for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 0) d += "M" + q(c, r) + "L" + q(c + 1, r) + "L" + q(c + 1, r + 1) + "L" + q(c, r + 1) + "Z";
    s += '<path d="' + d + '" fill="#779757"/>';
    const at = (t, c, r, col, ex) => { const p = BX(c + 0.5, r + 0.35); return piece(t, r1(p[0]), r1(p[1]), lerp(0.92, 0.78, r / 5), col, ex); };
    // ab 8 in Serie steht das Brett in Flammen: hinten hinter den Figuren, vorne flach davor
    s += '<path data-p="ember" d="M' + q(0, 0) + "L" + q(8, 0) + "L" + q(8, 5) + "L" + q(0, 5) + 'Z" fill="#ff7a2a" opacity="0"/><g data-p="fireB"><path fill="#e85d26"/><path fill="#ff9a3c"/><path fill="#ffe08a"/></g>';
    s += at("r", 0, 4, W_) + at("k", 2, 4, W_) + at("p", 3, 4, W_) + at("q", 6, 4, W_) + at("p", 1, 3, W_) + at("p", 5, 3, W_) +
      '<g data-p="mover"></g>' + at("p", 4, 1, B_) + at("p", 7, 1, B_) + at("r", 1, 0, B_) + at("k", 6, 0, B_) + at("b", 3, 0, B_);
    s += '<g data-p="fireF"><path fill="#f2762e"/><path fill="#ffb347"/></g>';
    // geschlagene Figuren neben dem Brett
    s += piece("p", 262, -318, 0.74, W_) + piece("n", 312, -304, 0.78, B_) + piece("p", 282, -286, 0.8, W_);
    // Kerze: kleiner Halter, die Flamme waechst mit der Serie und traegt ihre Zahl
    s += '<g transform="translate(-300 -292) scale(.72)"><path d="M-54 -6C-54 12 54 12 54 -6L46 -18H-46Z" fill="#c79a4e"' + ol + '/><path d="M-24 -14V-104C-20 -114 22 -114 24 -104V-14C20 -6 -20 -6 -24 -14Z" fill="#efe3c6"' + ol + '/><path d="M-21 -100C-14 -92 -16 -66 -11 -66C-5 -66 -8 -92 0 -94" fill="none" stroke="#cdbb92" stroke-width="5" stroke-linecap="round"/><path d="M0 -110V-124" stroke="' + INK + '" stroke-width="6" stroke-linecap="round"/>' +
      '<g data-p="flame"><path data-p="fl" fill="#ffad42"/><path data-p="fl2" fill="#fff0bd"/><text data-p="num" x="0" y="-127" text-anchor="middle" font-family="Space Grotesk,Inter,Arial,sans-serif" font-weight="700" font-size="34" fill="#5a2408" opacity="0"></text></g></g>';
    return s;
  }

  function chairArt(back) {
    const ol = ' stroke="' + INK + '" stroke-width="9" stroke-linejoin="round"';
    if (back) return '<ellipse cx="0" cy="-8" rx="350" ry="40" fill="#0b0d10" opacity=".34"/><path d="M-238 -120V-560C-238 -690 -150 -730 0 -730C150 -730 238 -690 238 -560V-120Z" fill="#823f3c"' + ol + '/><path d="M-190 -160V-548C-190 -650 -120 -684 0 -684C120 -684 190 -650 190 -548V-160Z" fill="#964b45"/>' +
      '<g fill="#6d3231"><circle cx="-80" cy="-560" r="11"/><circle cx="80" cy="-560" r="11"/><circle cx="0" cy="-620" r="11"/><circle cx="0" cy="-490" r="11"/></g><path d="M-196 -190H196V-120H-196Z" fill="#a85a50"' + ol + '/>';
    return '<path d="M-262 -40L-280 0H-244L-226 -40ZM262 -40L280 0H244L226 -40Z" fill="#4d3622"' + ol + '/><path d="M-204 -176C-120 -200 120 -200 204 -176V-110H-204Z" fill="#b5675a"' + ol + '/><path d="M-210 -118H210V-34H-210Z" fill="#823f3c"' + ol + '/>' +
      '<path d="M-302 -34V-266C-318 -318 -286 -346 -246 -344C-204 -344 -180 -314 -194 -268V-34Z" fill="#8f4642"' + ol + '/><path d="M302 -34V-266C318 -318 286 -346 246 -344C204 -344 180 -314 194 -268V-34Z" fill="#8f4642"' + ol + '/>' +
      '<path d="M-276 -290C-270 -318 -226 -320 -218 -290M276 -290C270 -318 226 -320 218 -290" fill="none" stroke="#6d3231" stroke-width="8" stroke-linecap="round"/>';
  }

  const CUP = '<path d="M26 -34C52 -36 50 -4 22 -8" fill="none" stroke="' + INK + '" stroke-width="15"/><path d="M26 -34C50 -36 48 -6 22 -9" fill="none" stroke="#efe9d8" stroke-width="5"/><path d="M-30 -46H30C30 -14 22 0 12 2H-12C-22 0 -30 -14 -30 -46Z" fill="#efe9d8" stroke="' + INK + '" stroke-width="7" stroke-linejoin="round"/><path d="M-28 -30H28L26 -18H-26Z" fill="#779757"/>';

  function sideArt() {
    const ol = ' stroke="' + INK + '" stroke-width="9" stroke-linejoin="round"';
    return '<ellipse cx="0" cy="-6" rx="130" ry="24" fill="#0b0d10" opacity=".34"/><path d="M-14 -230V-40L-74 0M14 -230V-40L74 0" fill="none" stroke="' + INK + '" stroke-width="30" stroke-linecap="round"/><path d="M-12 -230V-40L-72 -2M12 -230V-40L72 -2" fill="none" stroke="#6b4a2c" stroke-width="15" stroke-linecap="round"/><ellipse cx="0" cy="-232" rx="138" ry="32" fill="#7f5a34"' + ol + '/><ellipse cx="0" cy="-244" rx="138" ry="32" fill="#98703f"' + ol + '/>' +
      // Teekanne
      '<g transform="translate(-42 -248)"><path d="M46 -54C78 -58 70 -96 98 -100" fill="none" stroke="' + INK + '" stroke-width="27" stroke-linecap="round"/><path d="M46 -54C78 -58 70 -96 98 -100" fill="none" stroke="#5f8a93" stroke-width="12" stroke-linecap="round"/><path d="M-46 -82C-92 -92 -88 -20 -44 -26" fill="none" stroke="' + INK + '" stroke-width="22"/><path d="M-46 -82C-90 -92 -86 -22 -44 -27" fill="none" stroke="#5f8a93" stroke-width="8"/><path d="M-56 -50C-56 -96 -30 -108 0 -108C30 -108 56 -96 56 -50C56 -14 36 0 0 0C-36 0 -56 -14 -56 -50Z" fill="#5f8a93"' + ol + '/><path d="M-30 -106C-24 -122 24 -122 30 -106Z" fill="#4c737b"' + ol + '/><circle cy="-128" r="10" fill="#e0a458" stroke="' + INK + '" stroke-width="7"/></g>' +
      '<g data-p="cupT" transform="translate(78 -234)">' + CUP + "</g>";
  }

  const plantArt = () => {
    const ol = ' stroke="' + INK + '" stroke-width="9" stroke-linejoin="round"';
    const leaf = (a, l, c) => '<g transform="translate(0 -170) rotate(' + a + ')"><path d="M0 0C-' + l * 0.28 + " -" + l * 0.4 + " -" + l * 0.2 + " -" + l * 0.8 + " 0 -" + l + "C" + l * 0.2 + " -" + l * 0.8 + " " + l * 0.28 + " -" + l * 0.4 + ' 0 0Z" fill="' + c + '"' + ol + '/><path d="M0 -20V-' + l * 0.8 + '" stroke="#3c5a36" stroke-width="6"/></g>';
    return '<ellipse cx="0" cy="-4" rx="120" ry="22" fill="#0b0d10" opacity=".34"/><g data-p="leaves">' + leaf(-58, 250, "#4f7a48") + leaf(56, 260, "#4f7a48") + leaf(-30, 340, "#5d8c52") + leaf(32, 330, "#5d8c52") + leaf(2, 390, "#6c9c5c") + '</g><path d="M-96 -176H96L74 0H-74Z" fill="#b5654f"' + ol + '/><path d="M-108 -196H108V-160H-108Z" fill="#c4745c"' + ol + "/>";
  };

  function build(svg, id) {
    const u = (n) => "url(#" + id + n + ")";
    const grad = (n, at, stops) => "<" + at[0] + ' id="' + id + n + '" ' + at[1] + ">" + stops.map((q) => '<stop offset="' + q[0] + '" stop-color="' + q[1] + '"' + (q[2] == null ? "" : ' stop-opacity="' + q[2] + '"') + "/>").join("") + "</" + at[0] + ">";
    const lin = "linearGradient", rad = "radialGradient", usr = 'gradientUnits="userSpaceOnUse" ';

    // Schachboden in Perspektive
    let f = "";
    for (let i = -11; i < 11; i++) for (let k = -3; k < 4; k++) {
      if ((i + k) % 2 !== 0) continue;
      const z0 = Math.max(-1120, WALL - (k + 4) * TILE), z1 = z0 + TILE, a = sc(z0), b = sc(z1);
      f += "M" + r1(i * TILE * a) + " " + r1(CAM * a) + "L" + r1((i + 1) * TILE * a) + " " + r1(CAM * a) + "L" + r1((i + 1) * TILE * b) + " " + r1(CAM * b) + "L" + r1(i * TILE * b) + " " + r1(CAM * b) + "Z";
    }
    svg.innerHTML = "<defs>" +
      grad("b", [lin, usr + 'x1="330" y1="0" x2="660" y2="0"'], [[0, "#fff3d9"], [0.45, "#f1f0e8"], [1, "#dcdfe0"]]) +
      grad("b2", [lin, usr + 'x1="330" y1="0" x2="660" y2="0"'], [[0, "#dcdfe0"], [0.55, "#f1f0e8"], [1, "#fff3d9"]]) +
      grad("g", [rad, usr + 'cx="0" cy="0" r="900"'], [[0, "#ffbe6b", 0.46], [0.3, "#ff9d45", 0.17], [1, "#ff9d45", 0]]) +
      grad("f", [lin, 'x1="0" y1="0" x2="0" y2="1"'], [[0, "#0d1014", 0.5], [0.5, "#0d1014", 0.14], [1, "#0d1014", 0.05]]) +
      grad("n", [lin, 'x1="0" y1="0" x2="0" y2="1"'], [[0, "#1c2b4a"], [1, "#4a638a"]]) +
      grad("t", [lin, usr + 'x1="560" y1="100" x2="1080" y2="700"'], [[0, "#e6ebf0", 0.05], [1, "#e6ebf0", 0.6]]) +
      '<clipPath id="' + id + 'w"><path d="M-300 520V300A125 125 0 0 1 -50 300V520Z"/></clipPath><clipPath id="' + id + 'k"><path d="' + BLADE + '"/></clipPath></defs>' +
      '<g data-p="world"><g data-p="wall">' + wallArt(u) + "</g>" +
      '<g data-p="floor"><rect x="-9000" y="' + r1(CAM * SW) + '" width="18000" height="2400" fill="#dcd8bf"/><path d="' + f + '" fill="#6f8f52"/></g>' +
      '<rect x="-4000" y="' + r1(CAM * SW) + '" width="8000" height="420" fill="' + u("f") + '"/>' +
      '<g data-p="glow"><circle r="900" fill="' + u("g") + '"/></g><g data-p="glow2" opacity="0"><circle r="900" fill="' + u("g") + '"/></g><g data-p="dust" fill="#ffd79a"></g>' +
      '<g data-p="objs">' +
      '<g data-p="plant">' + plantArt() + '</g><g data-p="chairB" data-go="tea">' + chairArt(true) + '</g><g data-p="side" data-go="tea">' + sideArt() + '</g><g data-p="table" data-go="chess">' + tableArt(u) + '</g><g data-p="chairF" data-go="tea">' + chairArt(false) + "</g>" +
      '<g data-p="buddy" data-hit="pawn"><ellipse data-p="psh" cx="0" cy="0" rx="66" ry="13" fill="#0b0d10" opacity=".38"/><g data-p="pawn"><path d="M-58 0C-60 -20 -46 -28 -38 -36C-22 -54 -18 -76 -17 -94C-34 -98 -34 -112 -20 -114C-42 -130 -36 -176 0 -176C36 -176 42 -130 20 -114C34 -112 34 -98 17 -94C18 -76 22 -54 38 -36C46 -28 60 -20 58 0C40 9 -40 9 -58 0Z" fill="#4b535e" stroke="' + INK + '" stroke-width="8" stroke-linejoin="round"/><path d="M-20 -146C-18 -158 -10 -163 -2 -164M-42 -12C-38 -20 -28 -27 -22 -38" fill="none" stroke="#8d97a4" stroke-width="7" stroke-linecap="round"/></g></g>' +
      // Geist
      '<g data-p="ghost" data-hit="ghost"><ellipse data-p="sh" cx="494" cy="890" rx="150" ry="20" fill="#0b0d10"/><ellipse data-p="ssh" cx="720" cy="904" rx="250" ry="13" fill="#0b0d10" opacity="0"/>' +
      '<path data-p="body" stroke="' + INK + '" stroke-width="9" stroke-linejoin="round"/>' +
      '<g data-p="faceg"><ellipse data-p="ckL" rx="21" ry="12" fill="#f0a08c"/><ellipse data-p="ckR" rx="18" ry="12" fill="#f0a08c"/><path data-p="eL" fill="' + INK + '"/><path data-p="eR" fill="' + INK + '"/><circle data-p="hL" fill="#fff"/><circle data-p="hR" fill="#fff"/>' +
      '<path data-p="aL" fill="none" stroke="' + INK + '" stroke-width="9" stroke-linecap="round"/><path data-p="aR" fill="none" stroke="' + INK + '" stroke-width="9" stroke-linecap="round"/><ellipse data-p="mo" fill="' + INK + '"/></g>' +
      '<g data-p="cup"><path data-p="stm" fill="none" stroke="#f4efe0" stroke-width="7" stroke-linecap="round" opacity=".6"/>' + CUP + "</g>" +
      '<path data-p="armR" fill="#eceae2" stroke="' + INK + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path data-p="trail" fill="' + u("t") + '"/>' +
      '<g data-p="scy" data-hit="scythe"><g data-p="bl"><path d="' + BLADE + '" fill="#5d5f62"/><path d="' + BLADE_HI + '" fill="#777a7d"/><g clip-path="' + u("k") + '"><path data-p="sheen" d="M520 70L572 70L536 230L484 230Z" fill="#dfe5ea" opacity="0"/></g><path d="' + BLADE + '" fill="none" stroke="' + INK + '" stroke-width="8" stroke-linejoin="round"/></g>' +
      '<path d="' + STAFF + '" fill="none" stroke="#4a4e55" stroke-width="27" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/><path d="' + STAFF + '" fill="none" stroke="' + INK + '" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/></g>' +
      '<path data-p="hand" fill="#f1f0e8" stroke="none"/><path data-p="handS" fill="none" stroke="' + INK + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<g data-p="fx"></g></g></g>' +
      // Gedankenblase: liegt ueber allem, wird nie gespiegelt
      '<g data-p="think" opacity="0"><g fill="#fbf7ea" stroke="' + INK + '" stroke-width="9" stroke-linejoin="round"><circle data-p="th1" r="11"/><circle data-p="th2" r="19"/><path d="M-118 62C-168 60 -178 4 -136 -14C-146 -66 -84 -92 -50 -72C-26 -108 44 -106 64 -72C108 -90 158 -54 142 -12C180 8 166 62 116 62C84 88 -84 88 -118 62Z"/></g>' +
      '<g text-anchor="middle" font-family="Space Grotesk,Inter,Arial,sans-serif" font-weight="700" font-size="66" fill="#1d2229"><text data-p="say1" x="0" y="-6"></text><text data-p="say2" x="0" y="50"></text></g></g></g>';
    const p = {};
    svg.querySelectorAll("[data-p]").forEach((e) => { p[e.getAttribute("data-p")] = e; });
    p.mover.innerHTML = piece("n", 0, 0, 0.86, W_);
    p.u = u;
    return p;
  }

  const HOT = 8, FEIER = 5;                                        // Serie: Brett brennt / er feiert
  const FLAME = (n) => 2.5 + 0.12 * Math.min(n, 10);

  function mount(host, opts) {
    // calm (lz_v2.js, Langzeit-Kopf): stroll laeuft nur waagerecht und ohne Gesten, camera ist nur der Blick nach vorn
    opts = Object.assign({ watch: null, posters: null, manual: false, auto: true, calm: false }, opts || {});
    const id = "spr" + (++uid);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Kleiner Geist mit Sense in seinem Zimmer");
    svg.style.cssText = "display:block;width:100%;height:100%;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent";
    host.appendChild(svg);
    const p = build(svg, id);
    const set = (el, o) => { for (const k in o) el.setAttribute(k, o[k]); };
    const ease = (a, b, r, dt) => a + (b - a) * Math.min(1, r * dt);

    let time = 0, alive = true, raf = 0, last = 0, visible = true;
    let cur = null, curT = 0, evI = 0;
    let carry = null, carryW = 0, blinkT = -1, blinkIn = 2, sleepW = 0, asleep = false, zIn = 0;
    const look = { x: 0, y: 0, tx: 0, ty: 0, on: 0, hit: false };
    const bend = new Spring(95, 9), lag = new Spring(120, 7), hemS = new Spring(60, 6), world = new Spring(420, 16);
    const parts = [], snow = [], dust = [];
    let lastX = 0, lastY = 0, pose = ZERO();

    // ---- Ort im Zimmer -------------------------------------------------------
    const g = { x: -60, z: 120, vx: 0, vz: 0, dir: 1, turn: 1, way: [], speed: 330, walk: 0 };
    let streak = 0, flameK = 1, flare = 0, heat = 0;
    let jump = null, sitting = false, solving = false, frameW = VH * 2.9;
    const cam = { x: 0, zm: 1, cx: 0, cy: VTOP + VH / 2 };
    // dauerhafte Haltung: Ziel T, weich angenaehert in S
    const HOLD = ["sa", "face", "back", "lx", "ly", "lean", "turnout", "sit", "cup", "park", "up"];
    const T = {}, S = {};
    for (const k of HOLD) T[k] = S[k] = 0;
    const hold = (o) => { for (const k of ["sa", "face", "back", "lx", "ly", "lean", "turnout", "up"]) T[k] = (o && o[k]) || 0; };
    const pw = { x: 330, z: 120, hop: null, wait: 1 };
    const mv = { c0: 4, r0: 3, c: 4, r: 3, t: 1, i: 0 };
    const TOUR = [[4, 3], [2, 2], [3, 3], [5, 2]];                 // Springer auf dem Tischbrett

    for (let i = 0; i < 16; i++) {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("r", rnd(3, 6.5).toFixed(1));
      p.snow.appendChild(c);
      snow.push({ c, x: rnd(-300, -50), y: rnd(160, 520), v: rnd(16, 34), ph: rnd(0, TAU) });
    }
    for (let i = 0; i < 8; i++) {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("r", rnd(2.6, 5).toFixed(1));
      p.dust.appendChild(c);
      dust.push({ c, x: rnd(-520, 520), y: rnd(-420, 260), v: rnd(8, 20), ph: rnd(0, TAU) });
    }
    // Poster: drei haengen, der Rest wartet. Gewechselt wird beim Besuch und sonst alle paar Minuten.
    const pool = [], shown = [null, null, null], flip = [null, null, null];
    let swapIn = 110, nextSlot = 1;
    const hang = (i, q) => { shown[i] = q; p["poster" + i].innerHTML = posterArt(q); };
    {
      const own = [], drawn = POSTERS.slice();
      for (const x of opts.posters || []) own.push(typeof x === "string" ? { img: x } : x);
      drawn.slice(0, 2).forEach((q, i) => hang(i, q));
      hang(2, drawn[2]);
      pool.push(...drawn.slice(3).sort(() => Math.random() - 0.5));
      own.forEach((q, i) => {
        const add = () => { if (!i) { pool.push(shown[2]); hang(2, q); } else pool.splice(Math.floor(Math.random() * pool.length), 0, q); };
        if (!q.img) return add();
        const im = new Image(); im.onload = add; im.src = q.img;      // fehlt die Datei, bleibt sie einfach weg
      });
    }
    const turnPoster = (i) => { if (!flip[i] && pool.length) flip[i] = { t: 0, done: false }; };

    // ---- Effekte -----------------------------------------------------------
    function emit(kind, x, y, vx, vy, life, size, extra) {
      const e = document.createElementNS(NS, "path");
      const part = Object.assign({ e, kind, x, y, vx, vy, t: 0, life, size, rot: 0, vr: 0 }, extra || {});
      const line = (d, col, w) => set(e, { d, fill: "none", stroke: col, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round" });
      if (kind === "star") set(e, { d: "M0 -10C1.5 -2.5 2.5 -1.5 10 0C2.5 1.5 1.5 2.5 0 10C-1.5 2.5 -2.5 1.5 -10 0C-2.5 -1.5 -1.5 -2.5 0 -10Z", fill: part.col || "#ffd98a" });
      else if (kind === "puff") set(e, { d: "M-10 0A10 10 0 1 1 10 0A10 10 0 1 1 -10 0Z", fill: "#f4efe0" });
      else if (kind === "z") line("M-8 -9H8L-8 9H8", "#c9d3de", 4.2);
      else if (kind === "note") line("M-3 8A5 4 0 1 1 -3.1 7.9M2 7V-12C4 -6 11 -6 10 1", "#ffd98a", 3.6);
      else line("M0 -11V-27", "#e6ebf0", 3.4);
      p.fx.appendChild(e);
      parts.push(part);
    }
    function fire(ev) {
      if (ev === "spark") {
        for (let i = 0; i < 9; i++) {
          const a = -Math.PI * (0.06 + 0.88 * (i / 8));
          emit("star", 494 + Math.cos(a) * 215, 540 + Math.sin(a) * 285, Math.cos(a) * 190, Math.sin(a) * 170, rnd(0.8, 1.25), rnd(1.8, 3.4), { vr: rnd(-120, 120), g: 150, col: i % 3 ? "#ffd98a" : "#a9c98a" });
        }
      } else if (ev === "puff") {
        for (const s of [-1, 1]) for (let i = 0; i < 2; i++) emit("puff", 494 + s * 130, 886, s * rnd(70, 190), rnd(-40, -10), 0.55, rnd(1.1, 1.8));
      } else if (ev === "clank") {
        world.v += 190; lag.v += 40;
        for (let i = 0; i < 6; i++) emit("puff", rnd(520, 1010), 898, rnd(-120, 120), rnd(-70, -20), rnd(0.45, 0.75), rnd(0.9, 2));
        for (const a of [-42, 0, 42]) emit("tick", 985, 800, 0, 0, 0.4, 2.2, { rot: a });
      } else if (ev === "shine") emit("star", 560, 150, 0, 0, 0.75, 6, { vr: 160, pop: 1 });
      else if (ev === "note") emit("note", 690 + rnd(-20, 30), 400, 34, -62, 2, 2.9, { sway: 1 });
      else if (ev === "shine2") emit("star", 300, 330, 0, 0, 0.7, 7, { vr: 160, pop: 1 });
      else if (ev === "steam") emit("puff", 640, 560, 30, -50, 0.9, 1.6);
      else if (ev === "move") { mv.c0 = mv.c; mv.r0 = mv.r; mv.i = (mv.i + 1) % TOUR.length; mv.c = TOUR[mv.i][0]; mv.r = TOUR[mv.i][1]; mv.t = 0; }
    }

    // ---- Clips ---------------------------------------------------------------
    function start(name) {
      const c = CLIPS[name]; if (!c) return;
      if (cur) { carry = clipPose(); carry.spin %= 360; carryW = 1; }                  // weich aus der laufenden Bewegung heraus
      cur = c; cur.name = name; curT = 0; evI = 0;
    }
    function clipPose() {
      const o = ZERO();
      if (cur) for (const k in cur.tr) o[k] = sample(cur.tr[k], curT);
      if (carry && carryW > 0) for (const k of KEYS) o[k] += carry[k] * carryW;
      return o;
    }

    // ---- Regie: Plaene sind Generatoren. yield Zahl = warten, yield Funktion = bis wahr ------
    const arrived = () => !g.way.length;
    function* act(name) { if (cur) yield () => !cur; start(name); yield () => !cur; }   // laufende Geste (z. B. Freude) erst ausspielen
    // Weg: zwischen vorne und hinten nur durch die Gasse zwischen Schachtisch und Teetisch
    function* walk(x, z, speed) {
      g.speed = speed || rnd(300, 390);
      g.way = [];
      const far = (q) => q > 400;
      if (far(g.z) !== far(z)) {
        const cx = clamp((g.x + x) / 2, -380, 230);
        g.way.push([cx, g.z], [cx, z]);
      }
      g.way.push([x, z]);
      yield arrived;
    }
    function* hopTo(x, z, high, d) {
      jump = { x0: g.x, z0: g.z, x1: x, z1: z, t: 0, d, high };
      yield () => !jump;
    }
    function* up() {
      if (!sitting) return;
      asleep = false; T.cup = 0; yield 0.5;
      T.park = 0; T.sit = 0; yield 0.45;
      yield* hopTo(880, 330, 190, 0.62);
      sitting = false;
    }
    const faceTo = (x) => { if (Math.abs(x - g.x) > 30) g.dir = x > g.x ? 1 : -1; };

    const PLAN = {
      *stroll() {
        hold();
        if (opts.calm) { yield* walk(rnd(-720, 720), g.z, 150); return; }
        yield* walk(rnd(-720, 720), rnd(-260, 330));
        hold({ face: Math.random() < 0.6 ? 0.8 : 0 });
        yield rnd(0.3, 1);
        if (Math.random() < 0.7) yield* act(["look", "hum", "wave", "tilt"][Math.floor(Math.random() * 4)]);
      },
      // ganz nah an die Kamera
      *camera() {
        hold();
        if (opts.calm) { hold({ face: 1, up: 0.5, sa: -9 }); yield 2.4; hold(); return; }
        yield* walk(rnd(-140, 60), -690, 420);
        hold({ face: 1, up: 0.5, sa: -9 });
        yield 0.5;
        yield* act("tilt");
        yield* act(Math.random() < 0.5 ? "wave" : "tiptoe");
        yield 0.4;
        yield* walk(rnd(-600, 600), rnd(0, 300), 360);
      },
      // vor ein Poster stellen, anschauen, umdrehen: ein neues haengt da
      *posters(slot) {
        const i = slot === 0 || slot === 1 ? slot : nextSlot;
        nextSlot = 1 - i;
        hold();
        yield* walk(i ? -70 : -620, 880);
        g.dir = 1;                                                   // Klinge zeigt vom Poster weg
        hold({ back: 1, up: 0.3, lean: -0.2 });
        yield rnd(0.9, 1.4);
        yield* act("tilt");
        fire("shine2"); turnPoster(i);
        yield rnd(1.6, 2.4);
        yield* act("tiptoe");
        hold({ face: 1 });
        yield 0.3;
        yield* act("nod");
      },
      *window() {
        hold();
        yield* walk(-1380, 860);
        hold({ back: 1 });
        yield rnd(1.5, 2.5);
        yield* act("hum");
        yield 0.5;
      },
      // hinter den Schachtisch: gruebeln, ziehen, freuen
      *chess() {
        hold();
        yield* walk(TABLE[0] + 60, 830);
        g.dir = 1;
        hold({ face: 1, ly: 1, up: 1.9 });
        yield 0.6;
        yield* act(streak >= HOT ? "hum" : "ponder");                // brennt das Brett, waermt er sich
        yield rnd(0.2, 0.8);
        yield* act("point");
        yield 0.5;
        if (Math.random() < 0.5) { yield* act("ponder"); yield* act("point"); }
        else yield* act("nod");
      },
      // Sessel und Tee, manchmal ein Nickerchen
      *tea(nap) {
        hold();
        yield* walk(880, 330);
        g.dir = -1;
        yield 0.35;
        sitting = true;
        T.sit = 1; T.park = 1;
        yield* hopTo(CHAIR[0], CHAIR[1], 210, 0.7);
        hold({ face: 0.45 });
        yield 0.5;
        T.cup = 1;
        yield 0.9;
        for (let i = 0, n = 2 + Math.floor(rnd(0, 2)); i < n; i++) {
          yield* act("sip");
          yield rnd(0.6, 1.6);
          if (i === 0) yield* act(Math.random() < 0.5 ? "hum" : "look");
        }
        if (nap === true || Math.random() < 0.35) {
          T.cup = 0; yield 0.5;
          yield* act("yawn");
          asleep = true; yield rnd(12, 20); asleep = false;
          yield* act("wakeup");
        }
        yield* up();
      },
      // zum Spielbrett schauen
      *watch() {
        const d = boardDir();
        hold();
        yield* walk(d.side < 0 ? rnd(-330, -90) : rnd(300, 560), rnd(-140, 120));   // Kerze und Tischbrett bleiben sichtbar
        g.dir = d.side;
        hold({ turnout: 0.5, lx: 0.9, ly: d.y, lean: 0.22 });
        yield 0.5;
        for (let i = 0, n = 2 + Math.floor(rnd(0, 2)); i < n; i++) {
          yield* act(["ponder", "tiptoe", "tilt"][(seen++) % 3]);
          yield rnd(0.7, 1.8);
        }
      },
      *big(name) {
        hold();
        // zum Hochwerfen geht er etwas zurueck, damit die Sense im Bild bleibt
        if (name === "twirl") yield* walk(clamp(g.x, -330, 200), 330, 560);
        else if (g.z > 340 || g.z < -300 || Math.abs(g.x) > 620) yield* walk(clamp(g.x, -420, 420), rnd(-60, 200), 520);
        else { g.way = []; yield 0.15; }
        if (Math.abs(pw.x - g.x) < 250 || Math.sign(pw.x - g.x) !== g.dir) faceTo(pw.x);
        yield 0.2;
        yield* act(name);
      }
    };
    let plan = null, wait = null, seen = 0, lastPlan = "", big = 20;
    function setPlan(gen) {
      const run = function* () { if (busyBig()) yield () => !cur; yield* up(); yield* gen; };   // Sense erst wieder in der Hand
      plan = run(); wait = null; g.way = [];
    }
    function pick() {
      if (big <= 0) {
        big = solving ? rnd(90, 150) : rnd(32, 55);
        return PLAN.big(["swing", "drop", "twirl"][Math.floor(Math.random() * 3)]);
      }
      const bag = solving ? ["watch", "watch", "watch", "watch", "watch", "stroll", "stroll", "chess", "tea", "posters"] : ["stroll", "stroll", "camera", "posters", "window", "chess", "chess", "tea", "tea"];
      let n;
      do n = bag[Math.floor(Math.random() * bag.length)]; while (n === lastPlan && n !== "watch");
      lastPlan = n;
      return PLAN[n]();
    }
    function direct(dt) {
      big -= dt;
      if (!plan) { if (!opts.auto) return; plan = pick(); wait = null; }
      if (typeof wait === "number") { wait -= dt; if (wait > 0) return; } else if (wait && !wait()) return;
      const r = plan.next();
      if (r.done) { plan = null; wait = null; } else wait = r.value;
    }
    // Richtung zum Spielbrett aus Sicht des Widgets
    function boardDir() {
      const el = typeof opts.watch === "string" ? document.querySelector(opts.watch) : opts.watch;
      if (!el) return { side: -1, y: 0 };
      const a = el.getBoundingClientRect(), b = svg.getBoundingClientRect();
      const dx = a.left + a.width / 2 - b.left - b.width / 2, dy = a.top + a.height / 2 - b.top - b.height / 2;
      return { side: dx > 20 ? 1 : -1, y: clamp(dy / Math.max(120, Math.abs(dx)), -1.1, 1.1) };
    }

    // ---- ein Zeitschritt ---------------------------------------------------
    function step(dt) {
      time += dt;
      if (cur) {
        curT += dt;
        while (cur.ev && evI < cur.ev.length && curT >= cur.ev[evI][0]) fire(cur.ev[evI++][1]);
        if (curT >= cur.d) cur = null;
      }
      carryW = Math.max(0, carryW - dt * 4.5);
      if (!carryW) carry = null;
      direct(dt);

      // gehen
      let dx = 0, dz = 0;
      if (g.way.length) {
        const w = g.way[0], ex = w[0] - g.x, ez = w[1] - g.z, dist = Math.hypot(ex, ez);
        const v = g.way.length > 1 ? g.speed : Math.min(g.speed, dist * 2.6 + 30);
        if (dist < (g.way.length > 1 ? 70 : 14)) g.way.shift();
        else { dx = ex / dist * v; dz = ez / dist * v; }
      }
      g.vx = ease(g.vx, dx, 5, dt); g.vz = ease(g.vz, dz, 5, dt);
      if (jump) {
        jump.t += dt;
        const q = clamp(jump.t / jump.d, 0, 1), e = EASE.io(q);
        g.x = lerp(jump.x0, jump.x1, e); g.z = lerp(jump.z0, jump.z1, e); g.vx = g.vz = 0;
        jump.y = -jump.high * 4 * q * (1 - q);
        if (q >= 1) jump = null;
      } else { g.x += g.vx * dt; g.z += g.vz * dt; }
      const sp = Math.hypot(g.vx, g.vz), fr = clamp(sp / 330, 0, 1.3);
      g.walk += dt * (3 + 4.5 * fr);
      const moving = g.way.length > 0 && sp > 60;
      if (moving && Math.abs(g.vx) > 70) g.dir = g.vx > 0 ? 1 : -1;
      g.turn = clamp(g.turn + (g.dir > g.turn ? 1 : -1) * dt * 5.5 * (Math.abs(g.dir - g.turn) > 1e-3 ? 1 : 0), -1, 1);
      const away = moving && g.vz > Math.abs(g.vx) * 1.1, toward = moving && -g.vz > Math.abs(g.vx) * 0.9;
      for (const k of HOLD) {
        let t = T[k];
        if (k === "back" && moving) t = away ? 1 : 0;
        if (k === "face" && moving) t = toward ? 0.95 : 0;
        S[k] = ease(S[k], t, k === "back" || k === "face" ? 6 : 5, dt);
      }

      blinkIn -= dt;
      if (cur && (cur.tr.lidR || cur.tr.happy)) blinkIn = Math.max(blinkIn, 0.6);
      if (blinkIn <= 0 && sleepW < 0.2) { blinkT = 0; blinkIn = Math.random() < 0.2 ? 0.32 : rnd(2.4, 6); }
      sleepW += ((asleep ? 1 : 0) - sleepW) * Math.min(1, dt * (asleep ? 0.9 : 7));

      const o = clipPose(), s = sleepW, st = S.sit;
      o.face += S.face; o.back = S.back; o.lx += S.lx; o.ly += S.ly; o.turnout = S.turnout;
      // Grundbewegung: schweben, atmen, schwanken; beim Gehen wippen und nach vorn lehnen
      o.y += Math.sin(time * 1.55) * lerp(11, 4, Math.max(s, st)) - 10 - Math.abs(Math.sin(g.walk)) * 22 * fr + (jump && jump.y || 0) - 78 * st - 62 * S.up;
      o.sq += Math.sin(time * lerp(1.9, 1.15, s)) * lerp(0.011, 0.026, s) - 0.03 * s + Math.sin(g.walk * 2) * 0.018 * fr;
      const fwd = clamp(Math.abs(g.vx) / 330, 0, 1.2);
      o.lean += Math.sin(time * 0.83 + 1) * 0.09 * (1 - s * 0.6) + S.lean + 0.36 * fwd + Math.sin(g.walk) * 0.07 * fr + 0.35 * s;
      o.sa += Math.sin(g.walk) * 2.5 * fr + 9 * s + S.sa;
      o.lidL += s; o.lidR += s; o.ly += 0.4 * s;
      o.open = Math.max(o.open, S.park); o.park = S.park; o.cup = S.cup;
      o.off = o.sip * S.cup;
      if (blinkT >= 0) {
        blinkT += dt;
        if (blinkT > CLIPS.blink.d) blinkT = -1;
        else { const b = sample(CLIPS.blink.tr.lidL, blinkT); o.lidL = Math.max(o.lidL, b); o.lidR = Math.max(o.lidR, b); }
      }
      // Blick folgt der Maus nur ueber dem Widget
      look.on = ease(look.on, look.hit && !cur && !asleep && !moving ? 1 : 0, 6, dt);
      look.x = ease(look.x, look.tx * g.dir, 9, dt); look.y = ease(look.y, look.ty, 9, dt);
      o.lx = lerp(o.lx, look.x, look.on); o.ly = lerp(o.ly, look.y, look.on);
      o.face += clamp(0.35 - look.x, 0, 1) * 0.7 * look.on * (1 - clamp(o.face, 0, 1));

      const vx = (o.x - lastX) / Math.max(dt, 1e-3), vy = (o.y - lastY) / Math.max(dt, 1e-3);
      lastX = o.x; lastY = o.y;
      bend.step(o.lean - clamp(vx * 0.0008, -0.3, 0.3), dt);
      lag.step(bend.v * 1.15 + clamp(vy * 0.008, -7, 7), dt);
      hemS.step(clamp(-bend.v * 0.22 - vx * 0.0012 - fwd * 0.75, -1.2, 1), dt);
      world.step(0, dt);
      pose = o;

      // Bauer huepft hinterher, immer ein Feld weit
      if (pw.hop) {
        pw.hop.t += dt;
        const q = clamp(pw.hop.t / 0.4, 0, 1);
        pw.x = lerp(pw.hop.x0, pw.hop.x1, q); pw.z = lerp(pw.hop.z0, pw.hop.z1, q); pw.y = 4 * q * (1 - q) * 90;
        if (q >= 1) { pw.hop = null; pw.y = 0; pw.wait = rnd(0.12, 0.5); pw.sq = 1; }
      } else {
        pw.sq = ease(pw.sq || 0, 0, 9, dt);
        pw.wait -= dt;
        if (pw.wait <= 0 && !(cur && (cur.name === "swing" || cur.name === "drop" || cur.name === "twirl"))) {
          const tx = clamp(g.x + g.dir * 370, -880, sitting ? 620 : 880), tz = clamp(g.z, -190, 300), d = Math.hypot(tx - pw.x, tz - pw.z);
          if (d > 230) { const k = Math.min(1, TILE * 0.75 / d); pw.hop = { x0: pw.x, z0: pw.z, x1: lerp(pw.x, tx, k), z1: lerp(pw.z, tz, k), t: 0 }; }
          else pw.wait = 0.4;
        }
      }
      mv.t = Math.min(1, mv.t + dt * 1.6);
      swapIn -= dt;
      if (swapIn <= 0) { swapIn = rnd(100, 170); turnPoster(Math.floor(Math.random() * 3)); }
      for (let i = 0; i < 3; i++) if (flip[i]) {
        const f = flip[i];
        f.t += dt / 0.7;
        if (f.t >= 0.5 && !f.done) { f.done = true; const old = shown[i]; hang(i, pool.shift()); pool.push(old); }
        set(p["poster" + i], { transform: f.t >= 1 ? "" : "scale(" + Math.max(0.02, Math.abs(Math.cos(f.t * Math.PI))).toFixed(3) + " 1)" });
        if (f.t >= 1) flip[i] = null;
      }

      // Kamera: folgt sanft, geht mit, wenn er hinten im Zimmer ist
      const ar = frameW / VH, follow = lerp(1, 0.42, clamp((ar - 1) / 1.9, 0, 1));
      cam.x = ease(cam.x, g.x * follow, 1.9, dt);
      const gs = sc(g.z);
      cam.zm = ease(cam.zm, cur && cur.name === "twirl" ? 1 : 1 + 0.45 * clamp((g.z - 260) / 600, 0, 1) + 0.12 * st, 1.5, dt);
      flameK = ease(flameK, streak < 2 ? 1 : FLAME(streak), 4, dt); flare = ease(flare, 0, 3, dt); heat = ease(heat, streak >= HOT ? 1 : 0, streak >= HOT ? 1.6 : 3.5, dt);
      const hx = frameW / 2 * (1 - 1 / cam.zm), hy = VH / 2 * (1 - 1 / cam.zm), mid = VTOP + VH / 2;
      cam.cx = ease(cam.cx, clamp((g.x - cam.x) * gs, -hx, hx), 2.2, dt);
      cam.cy = ease(cam.cy, clamp((CAM - 330) * gs - 60 * st - 120 * S.back, mid - hy, mid + hy), 2.2, dt);
      cam.cx = clamp(cam.cx, -hx, hx); cam.cy = clamp(cam.cy, mid - hy, mid + hy);

      for (const q of snow) { q.y += q.v * dt; if (q.y > 530) { q.y = 165; q.x = rnd(-300, -50); } }
      for (const q of dust) { q.y -= q.v * dt; if (q.y < -440) { q.y = 260; q.x = rnd(-520, 520); } }
      if (s > 0.85) { zIn -= dt; if (zIn <= 0) { zIn = 1.7; emit("z", 655, 385 + 10 * st, 34, -52, 3, 2.6, { sway: 1, grow: 1 }); } }
      for (let i = parts.length - 1; i >= 0; i--) {
        const q = parts[i];
        q.t += dt; q.vy += (q.g || 0) * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt;
        if (q.kind === "puff") q.vx *= 1 - 2.5 * dt;
        if (q.t >= q.life) { q.e.remove(); parts.splice(i, 1); }
      }
    }

    // ---- zeichnen ----------------------------------------------------------
    // Feuerzungen entlang einer Brettkante (r = Reihe), k Breite, h Hoehe
    function fireD(n, r, k, h, ph) {
      const a = BX(0, r), b = BX(8, r); let d = "";
      for (let i = 0; i <= n; i++) {
        const x = lerp(a[0], b[0], i / n), y = a[1] + 6, w = 30 * k;
        const t = time * 5 + i * 1.9 + ph, hh = heat * h * (100 + 38 * Math.sin(t) + 26 * Math.sin(t * 1.7 + i)), s = Math.sin(t * 0.8) * 11 * h;
        d += "M" + r1(x - w) + " " + r1(y) + "C" + r1(x - w * 1.1) + " " + r1(y - hh * 0.45) + " " + r1(x - w * 0.2 + s) + " " + r1(y - hh * 0.6) + " " + r1(x + s * 1.6) + " " + r1(y - hh) + "C" + r1(x + w * 0.5 + s) + " " + r1(y - hh * 0.6) + " " + r1(x + w * 1.2) + " " + r1(y - hh * 0.4) + " " + r1(x + w) + " " + r1(y) + "Z";
      }
      return d;
    }
    let order = "", minute = -1;
    const place = (el, x, z, k) => { const s = sc(z); set(el, { transform: "translate(" + r1((x - cam.x) * s) + " " + r1(CAM * s) + ") scale(" + (s * (k || 1)).toFixed(4) + ")" }); };
    function drawRoom() {
      const o = pose;
      set(p.wall, { transform: "translate(" + r1(-cam.x * SW) + " " + r1(CAM * SW) + ") scale(" + SW + ")" });
      set(p.floor, { transform: "matrix(1 0 " + (-cam.x / CAM).toFixed(4) + " 1 0 0)" });
      place(p.table, TABLE[0], TABLE[1]); place(p.side, SIDE[0], SIDE[1]);
      place(p.chairB, CHAIR[0], CHAIR[1] + 40); place(p.chairF, CHAIR[0], CHAIR[1] - 60);
      place(p.plant, 1720, 860, 1.25);
      set(p.leaves, { transform: "rotate(" + r1(Math.sin(time * 0.7) * 1.4) + " 0 -170)" });

      // Bauer
      const du = o.duck, ho = Math.max(0, o.hop), sqz = (pw.sq || 0) * 0.16;
      place(p.buddy, pw.x, pw.z);
      set(p.pawn, { transform: "translate(0 " + r1(-ho * 70 - (pw.y || 0)) + ") rotate(" + r1(ho * 7 + (pw.hop ? (pw.hop.x1 > pw.hop.x0 ? 7 : -7) : 0)) + ") scale(" + (1 + du * 0.24 + sqz * 0.6).toFixed(3) + " " + (1 - du * 0.46 - sqz).toFixed(3) + ")" });
      set(p.psh, { rx: r1(66 + du * 14 - ho * 18 - (pw.y || 0) * 0.2) });

      // Tiefensortierung
      const list = [["plant", 860], ["table", TABLE[1]], ["side", SIDE[1]], ["chairB", CHAIR[1] + 40], ["chairF", CHAIR[1] - 60], ["buddy", pw.z], ["ghost", g.z]].sort((a, b) => b[1] - a[1]);
      const key = list.map((q) => q[0]).join();
      if (key !== order) { order = key; for (const q of list) p.objs.appendChild(p[q[0]]); }

      // Springer auf dem Tischbrett
      const a = BX(mv.c0 + 0.5, mv.r0 + 0.35), b = BX(mv.c + 0.5, mv.r + 0.35), q = EASE.io(mv.t);
      set(p.mover, { transform: "translate(" + r1(lerp(a[0], b[0], q)) + " " + r1(lerp(a[1], b[1], q) - 110 * q * (1 - q) * 4 * 0.6) + ")" });
      set(p.cupT, { opacity: o.cup > 0.3 ? 0 : 1 });

      // Kerze und Schein
      const fk = Math.sin(time * 9.1) * 0.5 + Math.sin(time * 14.7 + 2) * 0.3 + Math.sin(time * 23.3) * 0.2;
      const near = clamp(1 - Math.hypot(g.x - TABLE[0], (g.z - 700)) / 500, 0, 1), fxx = fk * 4 + clamp(bend.v * 1.1, -9, 14) * near;
      set(p.fl, { d: "M0 -112C-24 -116 -22 -148 -8 -164C-3 -172 " + r1(fxx - 4) + " -184 " + r1(fxx) + " " + r1(-196 - fk * 8) + "C" + r1(fxx + 6) + " -176 24 -152 21 -134C19 -118 10 -112 0 -112Z" });
      set(p.fl2, { d: "M0 -114C-11 -117 -11 -134 -3 -144C0 -149 " + r1(fxx * 0.5) + " -154 " + r1(fxx * 0.6) + " " + r1(-160 - fk * 5) + "C" + r1(fxx * 0.5 + 4) + " -148 12 -136 10 -126C9 -117 5 -114 0 -114Z" });
      const fs = flameK * (1 + flare * 0.35);
      set(p.flame, { transform: "translate(0 -112) scale(" + r1(fs * 100) / 100 + ") translate(0 112)" });
      set(p.num, { opacity: streak >= 2 ? 1 : 0, x: r1(fxx * 0.35) });
      if (heat > 0.01 || drawRoom.f) {
        drawRoom.f = heat > 0.01;
        const kids = p.fireB.children, kf = p.fireF.children;
        kids[0].setAttribute("d", fireD(10, 5, 1, 1, 0)); kids[1].setAttribute("d", fireD(10, 5, 0.7, 0.72, 0)); kids[2].setAttribute("d", fireD(10, 5, 0.4, 0.42, 0));
        kf[0].setAttribute("d", fireD(9, 0, 0.62, 0.42, 3)); kf[1].setAttribute("d", fireD(9, 0, 0.36, 0.25, 3));
        set(p.ember, { opacity: (heat * (0.5 + fk * 0.1)).toFixed(2) });
      }
      const ts = sc(TABLE[1]), gx = (TABLE[0] - 300 - cam.x) * ts, gy = (CAM - 410) * ts;
      set(p.glow, { transform: "translate(" + r1(gx) + " " + r1(gy) + ") scale(" + (1 + fk * 0.02).toFixed(3) + ")", opacity: (0.92 + fk * 0.08).toFixed(3) });
      set(p.glow2, { transform: "translate(" + r1((TABLE[0] - cam.x) * ts) + " " + r1((CAM - 400) * ts) + ") scale(" + (0.9 + fk * 0.04).toFixed(3) + ")", opacity: (heat * 0.95).toFixed(2) });
      set(p.dust, { transform: "translate(" + r1(gx) + " " + r1(gy) + ")" });
      for (const d of snow) set(d.c, { cx: r1(d.x + Math.sin(time * 0.9 + d.ph) * 12), cy: r1(d.y) });
      for (const d of dust) set(d.c, { cx: r1(d.x + Math.sin(time * 0.6 + d.ph) * 26), cy: r1(d.y), opacity: (0.4 * Math.max(0, Math.sin(clamp((d.y + 440) / 700, 0, 1) * Math.PI))).toFixed(2) });

      const now = new Date(), m = now.getMinutes();
      if (m !== minute) { minute = m; set(p.mm, { transform: "rotate(" + m * 6 + ")" }); set(p.hh, { transform: "rotate(" + (now.getHours() % 12 * 30 + m / 2) + ")" }); }
      set(p.core, { opacity: (0.75 + 0.25 * Math.sin(time * 2.1)).toFixed(2) });
      const z = cam.zm;
      set(p.world, { transform: "translate(" + r1(-z * cam.cx) + " " + r1(VTOP + VH / 2 - z * cam.cy + world.x) + ") scale(" + z.toFixed(4) + ")" });
    }

    function drawGhost() {
      const o = pose, b = bend.x;
      const sy = 1 + o.sq, sx = 1 - o.sq * 0.6, droop = hemS.x;
      const gs = sc(g.z), flip = (g.turn < 0 ? -1 : 1) * (0.74 + 0.26 * Math.abs(g.turn));
      set(p.ghost, { transform: "translate(" + r1((g.x - cam.x) * gs) + " " + r1(CAM * gs) + ") scale(" + (gs * flip).toFixed(4) + " " + gs.toFixed(4) + ") translate(-494 -884)" });
      p.body.setAttribute("fill", p.u(g.turn < 0 ? "b2" : "b"));     // Kerzenseite bleibt warm, auch gespiegelt
      const behind = o.back > 0.5;
      if (behind !== drawGhost.b) { drawGhost.b = behind; p.ghost.insertBefore(p.scy, behind ? p.body : p.hand); }

      // Verformung: Punkt der Ruhelage -> Punkt der aktuellen Haltung
      const W = (x, y) => {
        const h = clamp((HEM - y) / (HEM - TOP), -0.1, 1.15);       // 0 Saum, 1 Scheitel
        const bx = b * 96 * Math.pow(Math.max(0, h), 1.55);
        const lagx = droop * 60 * Math.pow(Math.max(0, 1 - h), 2);
        return [CX + (x - CX) * sx * (1 + 0.02 * Math.sin(time * 1.3) * (1 - h)) + bx + lagx + o.x,
          HEM - (HEM - y) * sy + o.y + Math.abs(b) * 10 * h + b * (x - CX) * 0.2 * h];
      };
      const P = (x, y) => { const q = W(x, y); return r1(q[0]) + " " + r1(q[1]); };
      const tilt = (h) => b * 96 * 1.55 * Math.pow(h, 0.55) / (HEM - TOP) * 57.3;

      // Koerper mit wandernder Saumwelle
      const wv0 = time * 2.5 + g.walk * 0.9;
      const hy = (x, base, amp) => base + Math.sin(wv0 - x * 0.021) * amp;
      const h1 = hy(408, 854, 8), h2 = hy(472, 884, 9), h3 = hy(520, 866, 8), h4 = hy(562, 876, 8), h5 = hy(602, 857, 7);
      const hl = hy(345, 868, 5), hr = hy(630, 856, 5);
      set(p.body, { d: "M" + P(336, hl - 22) + "C" + P(344, 760) + " " + P(342, 640) + " " + P(341, 500) +
        "C" + P(341, 375) + " " + P(402, 311) + " " + P(494, 310) + "C" + P(590, 310) + " " + P(647, 378) + " " + P(648, 468) +
        "C" + P(649, 600) + " " + P(645, 740) + " " + P(637, hr - 16) + "C" + P(635, hr + 4) + " " + P(626, hr + 3) + " " + P(602, h5) +
        "C" + P(588, h5) + " " + P(580, h4) + " " + P(560, h4) + "C" + P(543, h4) + " " + P(536, h3) + " " + P(519, h3) +
        "C" + P(500, h3) + " " + P(492, h2) + " " + P(472, h2) + "C" + P(448, h2 - 4) + " " + P(438, h1) + " " + P(408, h1) +
        "C" + P(384, h1) + " " + P(368, hl + 4) + " " + P(350, hl + 3) + "C" + P(336, hl + 2) + " " + P(334, hl - 8) + " " + P(336, hl - 22) + "Z" });

      const air = clamp((-o.y + 12) / 130, 0, 1);
      set(p.sh, { cx: r1(CX + o.x), rx: r1(152 - air * 44), opacity: ((0.42 - air * 0.2) * (1 - S.sit)).toFixed(3) });

      // Gesicht sitzt wie auf einem Zylinder: 0 Grad = zur Kamera, 32 = wie im Icon, ueber 90 = Ruecken
      const deg = 32 * Math.abs(g.turn) - lerp(17, 30, clamp(Math.max(o.park, o.det), 0, 1)) * clamp(o.face, -0.2, 1.05) * Math.abs(g.turn) + 24 * o.turnout + 108 * o.back + 5 * o.lx;
      const ph = deg / 57.3, squeeze = clamp(Math.cos(ph) / 0.85, 0.02, 1.15);
      const gap = 39, fy = 15 * o.ly;
      const eyeC = W(494 + RAD * Math.sin(Math.min(ph, 1.5)), 502 + fy), rot = tilt(0.65);
      set(p.faceg, { transform: "translate(" + r1(eyeC[0]) + " " + r1(eyeC[1]) + ") rotate(" + r1(rot) + ") scale(" + (sx * squeeze).toFixed(3) + " " + sy.toFixed(3) + ")", opacity: deg > 78 ? 0 : 1 });
      const happy = clamp(o.happy, 0, 1), wide = clamp(o.wide, 0, 1.2);
      // Auge = Ellipse, das Lid schneidet sie von oben ab (schraeg bei brow: + traurig, - entschlossen)
      const eye = (e, arc, hi, x, lid, side) => {
        lid = clamp(lid, 0, 1);
        const open = (1 - lid) * (1 - happy), line = open < 0.12;
        const rx = lerp(11, 14, wide) * (1 + lid * 0.2), ry = Math.max(1, 32 * (1 - happy) * (1 + wide * 0.2));
        const cut = lerp(-ry, ry * 0.8, lid), sl = -o.brow * 8 * side * Math.min(1, lid * 2.5);
        const yl = clamp(cut - sl, -ry * 0.999, ry * 0.95), yr = clamp(cut + sl, -ry * 0.999, ry * 0.95);
        const half = (y) => rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry)));
        set(e, { d: lid < 0.02
          ? "M" + r1(x - rx) + " 0A" + r1(rx) + " " + r1(ry) + " 0 1 0 " + r1(x + rx) + " 0A" + r1(rx) + " " + r1(ry) + " 0 1 0 " + r1(x - rx) + " 0Z"
          : "M" + r1(x - half(yl)) + " " + r1(yl) + "A" + r1(rx) + " " + r1(ry) + " 0 " + (yl + yr < 0 ? 1 : 0) + " 0 " + r1(x + half(yr)) + " " + r1(yr) + "Z", opacity: line ? 0 : 1 });
        const c = lerp(11, -19, happy), yb = lerp(17, 8, happy);
        set(arc, { d: "M" + r1(x - 18) + " " + r1(yb - c * 0.5) + "Q" + r1(x) + " " + r1(yb + c) + " " + r1(x + 18) + " " + r1(yb - c * 0.5), opacity: line ? 1 : 0 });
        set(hi, { cx: r1(x + 3), cy: -14, r: r1(clamp(2.6 + wide * 2.4, 0, 6)), opacity: lid < 0.15 && happy < 0.2 ? 0.9 : 0 });
      };
      eye(p.eL, p.aL, p.hL, -gap, o.lidL, 1);
      eye(p.eR, p.aR, p.hR, gap, o.lidR, -1);
      const bl = clamp(o.blush * 0.5 + sleepW * 0.28, 0, 0.75);
      set(p.ckL, { cx: r1(-gap - 12), cy: 48, opacity: bl.toFixed(2) });
      set(p.ckR, { cx: r1(gap + 8), cy: 48, opacity: bl.toFixed(2) });
      const m = clamp(o.mouth, 0, 1.3);
      set(p.mo, { cx: 1, cy: r1(54 + m * 8), rx: r1(5 + 9 * m), ry: r1(2 + 18 * m), opacity: m > 0.06 ? 1 : 0 });

      // rechte Hand: Ruhe <-> erhoben, mit Tasse oder am Kinn verschoben
      const a = o.arm, wv = o.wv * 11 * clamp(a, 0, 1), off = clamp(o.off, 0, 1), hx = lerp(0, -34, Math.max(off, o.cup)), hyy = lerp(0, -92, off);
      const A = (x0, y0, x1, y1, k) => P(lerp(x0, x1, a) + wv * (k || 0) + hx, lerp(y0, y1, a) - Math.abs(wv) * 0.25 * (k || 0) + hyy);
      set(p.armR, { d: "M" + A(625, 650, 632, 706, 0) + "C" + A(618, 680, 690, 704, 0.2) + " " + A(608, 702, 738, 640, 0.8) + " " + A(616, 709, 742, 596, 1.4) +
        "C" + A(628, 717, 745, 566, 1.7) + " " + A(656, 692, 711, 562, 1.7) + " " + A(657, 664, 704, 590, 1.3) +
        "C" + A(657, 652, 694, 620, 0.8) + " " + A(654, 645, 668, 636, 0.2) + " " + A(648, 640, 641, 640, 0), opacity: behind ? 0 : 1 });
      const cp = W(566 + 14 * off, 700 - 104 * off), cu = clamp(o.cup, 0, 1);
      set(p.cup, { transform: "translate(" + r1(cp[0]) + " " + r1(cp[1]) + ") rotate(" + r1(-16 * off) + ") scale(" + (1.3 * EASE.out(cu)).toFixed(3) + ")", opacity: cu > 0.04 ? 1 : 0 });
      const w1 = Math.sin(time * 2.2) * 6, w2 = Math.cos(time * 1.9) * 6;
      set(p.stm, { d: "M-10 -58C" + r1(-22 + w1) + " -72 " + r1(2 + w1) + " -80 " + r1(-10 + w2) + " -98M12 -58C" + r1(0 + w2) + " -74 " + r1(24 + w2) + " -84 " + r1(12 + w1) + " -108" });

      // Sense: in der Hand, auf dem Boden (det) oder neben dem Sessel angelehnt (park)
      const hand = W(HAND[0], HAND[1]);
      const det = clamp(o.det, 0, 1.05), pk = EASE.io(clamp(o.park, 0, 1));
      let px = lerp(hand[0], FLOOR[0], det), py = lerp(hand[1], FLOOR[1], det);
      px = lerp(px, PARK[0], pk); py = lerp(py, PARK[1], pk);
      const ang = lerp(o.sa + (tilt(0.34) * 0.8 + lag.x) * (1 - clamp(det, 0, 1)), 7, pk);
      // Wurf: steigt um fly und dreht sich um die eigene Mitte
      set(p.scy, { transform: "translate(" + r1(o.fly * 0.42) + " " + r1(-o.fly) + ") translate(" + r1(px) + " " + r1(py) + ") rotate(" + r1(ang) + ") translate(" + -HAND[0] + " " + -HAND[1] + ")" + (o.spin ? " rotate(" + r1(o.spin) + " 470 420)" : "") });
      const c = lerp(lerp(1, 0.18, clamp(o.flat, 0, 1)), -0.92, pk);
      set(p.bl, { transform: "translate(352 230) rotate(-14) scale(" + c.toFixed(3) + " 1) rotate(14) translate(-352 -230)" });
      const sweep = ((time * 0.16) % 1) * 5 - 0.6;                   // ab und zu ein Lichtstreif auf der Klinge
      set(p.sheen, { opacity: sweep > 0 && sweep < 1 ? (0.5 * Math.sin(sweep * Math.PI)).toFixed(2) : 0, transform: "translate(" + r1(clamp(sweep, 0, 1) * 420 - 190) + " " + r1(Math.pow(clamp(sweep, 0, 1) - 0.4, 2) * 160) + ")" });
      set(p.ssh, { opacity: (clamp(det * 1.6 - 0.6, 0, 1) * 0.35).toFixed(2) });

      // Schweif: Weg der Klinge in den letzten 0,2 s, laeuft nach hinten spitz zu
      if (o.trail > 0.02 && cur && cur.tr.sa) {
        const at = (x, y, dg) => {
          const rd = dg / 57.3, co = Math.cos(rd), si = Math.sin(rd);
          return [px + (x - HAND[0]) * co - (y - HAND[1]) * si, py + (x - HAND[0]) * si + (y - HAND[1]) * co];
        };
        const outer = [], inner = [], extra = ang - o.sa, N = 16;
        for (let i = 0; i <= N; i++) {
          const u = i / N, dg = sample(cur.tr.sa, curT - u * 0.2) + extra;
          outer.push(at(930, 240, dg)); inner.push(at(lerp(640, 930, u), lerp(188, 240, u), dg));
        }
        const f = (q) => r1(q[0]) + " " + r1(q[1]);
        set(p.trail, { d: "M" + outer.map(f).join("L") + "L" + inner.reverse().map(f).join("L") + "Z", opacity: (o.trail * 0.9).toFixed(2) });
      } else p.trail.setAttribute("opacity", 0);

      // linke Hand um den Stiel, offen wenn die Sense weg ist
      const op = clamp(o.open, 0, 1);
      const H = (x, y, ox, oy) => P(x + (ox || 0) * op, y + (oy || 0) * op - 95 * o.reach);
      const hd = "M" + H(475, 645) + "C" + H(502, 655, 4, -4) + " " + H(531, 660, 12, 0) + " " + H(531, 676, 14, 6) + "C" + H(530, 692, 10, 8) + " " + H(506, 702, 0, 6) + " " + H(492, 715, -6, 0);
      set(p.hand, { d: hd + "C" + P(474, 700) + " " + P(468, 668 - 95 * o.reach) + " " + H(475, 645) + "Z", opacity: behind ? 0 : 1 });
      set(p.handS, { d: hd, opacity: behind ? 0 : 1 });

      const mir = g.turn < 0 ? -1 : 1;
      for (const q of parts) {
        const u = q.t / q.life, text = q.kind === "z" || q.kind === "note";
        let size = q.size, al = 1 - u * u;
        if (q.kind === "puff") { size *= 0.7 + 1.3 * EASE.out(u); al = 0.55 * (1 - u); }
        if (q.kind === "star") size *= q.pop ? Math.sin(u * Math.PI) : Math.min(1, u * 6) * (1 - u * 0.5);
        if (text) { al = Math.min(1, u * 5) * (1 - Math.pow(u, 3)); if (q.grow) size *= 0.6 + u * 0.75; }
        const xx = q.x + (q.sway ? Math.sin(q.t * 2.4) * 14 : 0);
        set(q.e, { transform: "translate(" + r1(xx) + " " + r1(q.y) + ") rotate(" + r1(q.rot) + ") scale(" + (size * (text ? mir : 1)).toFixed(2) + " " + size.toFixed(2) + ")" + (q.kind === "tick" ? " translate(0 " + r1(-12 * EASE.out(u)) + ")" : ""), opacity: clamp(al, 0, 1).toFixed(2) });
      }
    }
    // Gedankenblase ueber der Schulter, auf der Seite ohne Klinge, immer gleich gross im Bild
    function drawThought() {
      const v = clamp(pose.say, 0, 1.2);
      if (v < 0.02) { if (drawThought.on) { drawThought.on = false; set(p.think, { opacity: 0 }); } return; }
      drawThought.on = true;
      const t = cur && cur.name === "ponder" ? curT : 9;
      p.say1.textContent = t > 0.65 ? "takes" : "";
      p.say2.textContent = t > 2.95 ? "takes \u2026" : t > 2.65 ? "takes .." : t > 2.35 ? "takes ." : t > 1.45 ? "takes" : "";
      const gs = sc(g.z), z = cam.zm, side = -g.dir, mid = VTOP + VH / 2;
      // Kopfkante in Bildeinheiten
      const hx = ((g.x - cam.x) * gs + side * 120 * gs - cam.cx) * z, hy = ((CAM - 540) * gs + pose.y * gs - cam.cy) * z + mid;
      const bx = clamp(hx + side * 235, -frameW / 2 + 190, frameW / 2 - 190), by = clamp(hy - 60, VTOP + 125, VTOP + VH - 200) + Math.sin(time * 1.8) * 5;
      set(p.think, { opacity: clamp(v * 1.4, 0, 1).toFixed(2), transform: "translate(" + r1(bx / z + cam.cx) + " " + r1((by - mid) / z + cam.cy) + ") scale(" + (v / z).toFixed(4) + ")" });
      const dx = hx - bx, dy = hy - by;
      set(p.th1, { cx: r1(dx * 0.95), cy: r1(dy + 62) }); set(p.th2, { cx: r1(dx * 0.82), cy: r1(dy + 26) });
    }
    const draw = () => { drawRoom(); drawGhost(); drawThought(); };

    // ---- Rahmen ------------------------------------------------------------
    function fit() {
      const r = host.getBoundingClientRect();
      frameW = VH * clamp((r.width || 2.9) / (r.height || 1), 0.9, 5);
      set(svg, { viewBox: r1(-frameW / 2) + " " + VTOP + " " + r1(frameW) + " " + VH, preserveAspectRatio: "xMidYMid slice" });
    }
    function loop(ts) {
      raf = 0;
      if (!alive || !visible || document.hidden) { last = 0; return; }
      let dt = last ? (ts - last) / 1000 : 0.016;
      last = ts;
      dt = Math.min(dt, 0.1);
      while (dt > 0) { const d = Math.min(dt, 0.017); step(d); dt -= d; }
      draw();
      raf = requestAnimationFrame(loop);
    }
    function kick() { if (!raf && alive && !opts.manual) { last = 0; raf = requestAnimationFrame(loop); } }

    // ---- von aussen ----------------------------------------------------------
    const BIG = ["swing", "drop", "twirl"];
    const busyBig = () => !!cur && BIG.includes(cur.name);
    function play(name) {
      if (!CLIPS[name]) return false;
      if (BIG.includes(name)) setPlan(PLAN.big(name)); else if (!busyBig()) start(name);
      return true;
    }
    function go(name, arg) {
      if (!PLAN[name] || name === "big") return false;
      if (name === "tea" && sitting && !asleep) { start("sip"); return true; }
      lastPlan = name; setPlan(PLAN[name](arg));
      return true;
    }
    function react(kind) {
      if (busyBig()) return;                                         // die Sense nicht mitten im Aufheben wegreissen
      if (kind === "correct") start("nod");
      else if (kind === "wrong") start("sad");
      else if (kind === "streak") { if (sitting) start("nod"); else setPlan(PLAN.big(Math.random() < 0.6 ? "twirl" : "swing")); }
    }
    // Serie: Zahl in der Kerzenflamme, ab HOT brennt das Brett
    function setStreak(n) {
      n = Math.max(0, n | 0);
      if (n === streak) return;
      if (n > streak) flare = 1;
      streak = n;
      if (n >= 2) p.num.textContent = n;
      set(p.num, { "font-size": n > 99 ? 21 : n > 9 ? 31 : 41 });
      svg.setAttribute("aria-label", "Kleiner Geist mit Sense in seinem Zimmer" + (n >= 2 ? ", Serie " + n : ""));
    }
    // ein Aufruf je Puzzle: Ergebnis und aktuelle Serie
    function result(correct, n) {
      setStreak(correct ? n : 0);
      if (!correct) react("wrong");
      else react(n === FEIER || n === HOT || (n > HOT && n % 5 === 0) ? "streak" : "correct");
    }
    function setSolving(v) {
      v = !!v;
      if (v === solving) return;
      solving = v;
      if (v && !sitting && !busyBig() && lastPlan !== "watch") go("watch");
    }

    const onMove = (e) => {
      const r = svg.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      look.hit = u > 0 && u < 1 && v > 0 && v < 1;
      if (!look.hit) return;
      const s = sc(g.z) * cam.zm, sx = 0.5 + ((g.x - cam.x) * sc(g.z) - cam.cx) * cam.zm / frameW;
      const sy = 0.5 + ((CAM - 366) * sc(g.z) - cam.cy) * cam.zm / VH;
      look.tx = clamp((u - sx) * frameW / (500 * s), -1, 1); look.ty = clamp((v - sy) * VH / (400 * s), -1, 1);
    };
    const onClick = (e) => {
      const el = e.target.closest && e.target.closest("[data-hit],[data-go]");
      if (!el || busyBig()) return;
      const hit = el.getAttribute("data-hit"), to = el.getAttribute("data-go");
      if (hit === "scythe") play(sitting ? "poke" : "swing");
      else if (hit === "ghost") play("poke");
      else if (hit === "pawn") { pw.wait = 0; pw.hop = pw.hop || { x0: pw.x, z0: pw.z, x1: pw.x, z1: pw.z, t: 0 }; }
      else if (to === "posters") { const n = el.getAttribute("data-slot"); if (n === "2") turnPoster(2); else go(to, n === null ? undefined : Number(n)); }
      else if (to) go(to);
    };
    svg.addEventListener("click", onClick);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("visibilitychange", kick);
    const ro = new ResizeObserver(fit); ro.observe(host);
    const io = new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; kick(); });
    io.observe(host);

    fit();
    { const a = opts.auto; opts.auto = false; for (let i = 0; i < 60; i++) step(0.016); opts.auto = a; }   // Federn einschwingen lassen
    draw(); kick();

    return {
      svg, play, go, react, result, setStreak, setSolving,
      state: () => ({ x: Math.round(g.x), z: Math.round(g.z), gx: g.x, plan: lastPlan, clip: cur ? cur.name : "", sitting, asleep }),
      tick(dt) { while (dt > 1e-6) { const d = Math.min(dt, 0.016); step(d); dt -= d; } draw(); },
      destroy() {
        alive = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
        window.removeEventListener("pointermove", onMove); document.removeEventListener("visibilitychange", kick);
        svg.remove();
      }
    };
  }

  window.Spirit = { mount, actions: Object.keys(CLIPS) };
})();
