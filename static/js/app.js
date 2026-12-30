// Frontend: Lichess-Brett (chessground), Themen-Dropdown, Doppel-Slider, Radar.
import { Chessground } from "/vendor/chessground/chessground.js?v=10.5.0";   // Vendor 1: lokal
import {
  FILES, afterBoard, inCheck, mistakeFeatures, moveFeatures, parseFen, placement, toSan,
} from "./lib/chess.js";
import {
  barColor, deltaColor, dossierChart, drawMasteryMatrix, heatColor, sparkline,
} from "./lib/charts.js";
import {
  VERDICT_ACC, relSpeedFrom, relSpeedNorm, runPerformance, verdictChip, verdictFor,
} from "./lib/rating.js";
import {
  CELL_MIN, CROSS_DIMS, CROSS_MAX, DIST_MIN, bestCrossPair, crossAxis, crossCells, distributionProse, enrichDetailRecords,
} from "./lib/detail.js";
import {
  emoteSvg, escHtml, filterByWindow, isLichessId, niceSnapLabel, snapshotTypeInfo, windowLabel,
} from "./lib/format.js";

// Code-Pruefung A4: Laden mit Statuspruefung. Antwortet der Server mit Fehler, landet
// das als Warnung in der Konsole und als Ausnahme im catch-Zweig - statt dass mit der
// Fehlerantwort weitergerechnet wird.
async function getJSON(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) {
    let d = null;
    try { d = await r.json(); } catch (_) { /* leerer Koerper */ }
    const err = new Error((d && d.detail) || ("HTTP " + r.status));
    err.status = r.status;
    console.warn("[api]", url, err.message);
    throw err;
  }
  return r.json();
}

// ---- Sounds (best effort) ----
const SOUND_BASE = "https://cdn.jsdelivr.net/gh/lichess-org/lila@3780969d3963b849001e09d28c403aa509d0464c/public/sound/standard/";
const SOUND_FILES = {
  move: "Move.mp3", capture: "Capture.mp3", check: "Check.mp3",
  solved: "Victory.mp3", brilliant: "Victory.mp3", fail: "Defeat.mp3",
};
const SOUNDS = {};
let soundOn = localStorage.getItem("soundOn") !== "0";
let soundVol = Math.min(1, Math.max(0, parseFloat(localStorage.getItem("soundVol") || "0.6")));

// Assets 1: Schalter aus app.py (Datei online_inhalte.txt im Projektordner). Ohne ihn nur freie,
// lokale Inhalte: Toene aus /sounds/frei/ (Lichess-Satz "sfx", AGPLv3+), fuenf freie Figurensaetze.
const ONLINE_ASSETS = window.__PT_ONLINE === true;
const SOUND_FREI = "/sounds/frei/";
const SOUND_FREI_NAME = { "Victory.mp3": "GenericNotify.mp3", "Defeat.mp3": "GenericNotify.mp3" };
function loadSounds(base) {
  Object.keys(SOUND_FILES).forEach((k) => {
    const frei = SOUND_FREI + (SOUND_FREI_NAME[SOUND_FILES[k]] || SOUND_FILES[k]);
    try {
      if (base) { SOUNDS[k] = new Audio(base + SOUND_FILES[k]); return; }
      if (!ONLINE_ASSETS) { SOUNDS[k] = new Audio(frei); return; }
      /* bei Lichess sind diese drei nur Verweise, das CDN liefert dafuer keinen Ton */
      SOUNDS[k] = new Audio(SOUND_BASE + ({ "Victory.mp3": "GenericNotify.mp3", "Defeat.mp3": "GenericNotify.mp3", "Check.mp3": "Move.mp3" }[SOUND_FILES[k]] || SOUND_FILES[k]));
      SOUNDS[k].addEventListener("error", () => { SOUNDS[k] = new Audio(frei); }, { once: true });   // ohne Netz: freie Toene
    } catch {}
  });
}
loadSounds();

// v172: kurzer Erfolgston (zwei Toene, WebAudio) + gruenes Leuchten hinter dem Brett
let chimeCtx = null;
function successChime() {
  if (!soundOn) return;
  try {
    chimeCtx = chimeCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = chimeCtx.currentTime;
    [[784, 0], [1175, 0.09]].forEach(([f, d]) => {
      const o = chimeCtx.createOscillator(), g = chimeCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.22 * soundVol + 0.0001, t0 + d + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.32);
      o.connect(g).connect(chimeCtx.destination);
      o.start(t0 + d); o.stop(t0 + d + 0.34);
    });
  } catch (_) { playSound("solved"); }
}
window.__chime = successChime;
// v177: 3D-Brett - weicher Lichtschein auf dem Brett statt rechteckigem Rahmen-Leuchten
function glow3d(layer) {
  const g = document.createElement("div");
  g.className = "b3d-glow";
  layer.appendChild(g);
  if (document.body.classList.contains("ui-noanim") || !g.animate) {
    g.style.opacity = "1";
    setTimeout(() => g.remove(), 900);
    return;
  }
  const a = g.animate([{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: 1500, easing: "ease-out" });
  a.onfinish = () => g.remove();
}
function solvedGlow() {
  const l3 = document.querySelector(".cg-wrap.b3d-hide") && document.querySelector(".b3d-layer");
  if (l3) { glow3d(l3); return; }
  const b = document.getElementById("board");
  const host = b && (b.closest(".board-wrap, .board-frame") || b);
  if (!host) return;
  if (document.body.classList.contains("ui-noanim") || !host.animate) {
    // Animationen aus: trotzdem kurz sichtbar abschliessen, nur ohne Uebergang
    host.style.boxShadow = "0 0 40px 10px rgba(99,181,126,.5)";
    setTimeout(() => { host.style.boxShadow = ""; }, 900);
    return;
  }
  host.animate([
    { boxShadow: "0 0 0 0 rgba(99,181,126,0)" },
    { boxShadow: "0 0 46px 12px rgba(99,181,126,.55)", offset: 0.3 },
    { boxShadow: "0 0 0 0 rgba(99,181,126,0)" },
  ], { duration: 1500, easing: "ease-out" });
}
// v172: Lade-Springer - erscheint nur, wenn das Laden laenger als 200 ms dauert
let loaderTimer = null;
function showLoader() {
  clearTimeout(loaderTimer);
  loaderTimer = setTimeout(() => {
    const b = document.getElementById("board");
    if (!b || document.getElementById("pz-loader")) return;
    const el = document.createElement("div");
    el.id = "pz-loader";
    if (document.querySelector(".cg-wrap.b3d-hide")) el.className = "pz-3d";   // v177
    el.innerHTML = '<span class="pz-knight" aria-hidden="true">\u265E\uFE0E</span><span class="pz-load-txt">' + tx("status.loading") + "</span>";
    (b.parentElement || b).appendChild(el);
  }, 200);
}
// v172: Motive des vorigen (geloesten) Puzzles verdecken, solange das naechste laedt
function coverChips() {
  const ch = document.getElementById("theme-chips");
  if (!ch) return;
  ch.classList.add("blurred");
  if (testMode || examMode || sessOpt("hideMotifs") === "1") ch.classList.add("no-peek");
}
function hideLoader() {
  clearTimeout(loaderTimer);
  const el = document.getElementById("pz-loader");
  if (el) el.remove();
}
function playSound(t) {
  if (!soundOn) return;
  const a = SOUNDS[t];
  if (!a) return;
  try { a.volume = soundVol; a.currentTime = 0; a.play().catch(() => {}); } catch {}
}

// Zugton mit Schacherkennung
function playMoveSound(wasCapture, moverWhite) {
  if (inCheck(position, !moverWhite)) playSound("check");
  else playSound(wasCapture ? "capture" : "move");
}

// ---- Zustand Puzzle ----
let ground = null, puzzle = null, position = {}, solverColor = "w";
let orientation = "white", ply = 0, awaitingUser = false, failed = false, lastMove = null;
let done = false, revealing = false;
let mistakeCount = 0, wrongMoves = [], revealedUsed = false;
let timerStart = 0, timerAcc = 0, timerRunning = false, timerInterrupted = false, failedPly = -1;
let solutionFeatures = [], mistakePatterns = [], earnedGlyph = "";
let themeElo = {};   // Motiv -> deine Elo (fuer die Glyphen-Schwelle)
const MAX_SOLVE_MS = 120000;   // exakter Wert darueber ist fuer die Analyse nicht noetig
const CAPTURE_VERSION = 2;     // Schema-Version der Rohaufzeichnung (trace)
const MAX_TRACE = 60;          // Sicherung gegen aufgeblaehte Traces

// Rohaufzeichnung: je Loeser-Entscheidung ein Eintrag {ply, uci, ok, ms}
let trace = [], lastTraceRaw = 0, solverMovesCount = 0;

function timerReset() { timerStart = 0; timerAcc = 0; timerRunning = false; timerInterrupted = false; }
function timerGo() { if (!timerRunning) { timerStart = Date.now(); timerRunning = true; } }
function timerStop() {
  if (timerRunning) { timerAcc += Date.now() - timerStart; timerRunning = false; }
}
function timerRaw() {   // aktive Zeit OHNE Deckel; Pausen (Tab-/Fensterwechsel) bleiben ausgespart
  return timerAcc + (timerRunning ? Date.now() - timerStart : 0);
}
function timerResult() {
  const raw = Math.max(0, Math.round(timerRaw()));
  return {
    ms: Math.min(raw, MAX_SOLVE_MS),
    timeStatus: timerInterrupted ? "interrupted" : (raw ? "normal" : "missing"),
    timeOverLimit: raw > MAX_SOLVE_MS,
  };
}
function timerMs() { return timerResult().ms; }
// Startpunkt der naechsten Entscheidung setzen (Gegnerzug/Animation zaehlt nicht mit)
function traceStart() { lastTraceRaw = timerRaw(); }
function traceDecision(p, uci, ok) {
  const now = timerRaw();
  if (trace.length < MAX_TRACE) {
    trace.push({ ply: p, uci: (uci || "").slice(0, 5), ok: ok,
                 ms: Math.max(0, Math.round(now - lastTraceRaw)) });
  }
  lastTraceRaw = now;   // Uhr fuer die naechste Entscheidung laeuft ab jetzt
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (awaitingUser && !done) timerInterrupted = true;
    timerStop();
  } else if (awaitingUser && !done) timerGo();
});
window.addEventListener("blur", () => {
  if (awaitingUser && !done) timerInterrupted = true;
  timerStop();
});
window.addEventListener("focus", () => { if (awaitingUser && !done) timerGo(); });
let repeatMoves = [];   // Fehlzuege, die schon frueher bei diesem Puzzle kamen

// ---- Zustand Filter ----
const selectedThemes = new Set();
let themeCatalog = [];

const feedbackEl = document.getElementById("feedback");
const colorWord = (c) => (c === "w" ? "white" : "black");

function applyUci(uci) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), promo = uci.length > 4 ? uci[4] : null;
  const piece = position[from]; if (!piece) return;
  const isPawn = piece.toLowerCase() === "p", isKing = piece.toLowerCase() === "k";
  const ff = from[0], tf = to[0];
  if (isKing && Math.abs(FILES.indexOf(tf) - FILES.indexOf(ff)) === 2) {
    const rk = from[1];
    if (tf === "g") { position["f" + rk] = position["h" + rk]; delete position["h" + rk]; }
    if (tf === "c") { position["d" + rk] = position["a" + rk]; delete position["a" + rk]; }
  }
  if (isPawn && ff !== tf && !position[to]) delete position[tf + from[1]];
  position[to] = promo ? (piece === piece.toUpperCase() ? promo.toUpperCase() : promo.toLowerCase()) : piece;
  delete position[from];
  lastMove = [from, to];
  rulesPlay(uci);
}

// ===== Glyphen: Auszeichnung fuer starke Loesungen =======================
const GLYPH_MIN_RATING = 1900;   // ab hier gibt es "!"
const GLYPH_ABOVE_ELO = 200;     // so weit ueber der eigenen Motiv-Elo fuer "!!"

function decideGlyph(feats, rating, themeElo, clean) {
  if (!clean) return "";
  const hard = feats.includes("quiet") || feats.includes("backward") ||
               feats.includes("pawnEndgame") || feats.includes("fewPieces");
  const sac = feats.includes("sacrifice");
  if (sac) return "!!";
  if (hard && rating >= GLYPH_MIN_RATING) {
    if (themeElo != null && rating >= themeElo + GLYPH_ABOVE_ELO) return "!!";
    return "!";
  }
  return "";
}

function showGlyph(square, glyph) {
  if (!square || !glyph || !ground) return;
  const color = glyph === "!!" ? "#37d4f0" : "#63b57e";
  const svg =
    '<g transform="translate(0.62,0.06) scale(0.4)">' +
    '<circle cx="0.5" cy="0.5" r="0.5" fill="' + color + '"/>' +
    '<text x="0.5" y="0.72" text-anchor="middle" font-size="0.8" font-weight="700" ' +
    'font-family="Space Grotesk, sans-serif" fill="#14181d">' + glyph + "</text></g>";
  try {
    ground.setShapes([{ orig: square, customSvg: { html: svg } }]);
  } catch {
    try { ground.setShapes([{ orig: square, customSvg: svg }]); } catch {}
  }
}

// ===== Regelwerk: legale Zuege (chessops, mit Rueckfallebene) ============
let RULES = null, rulesPos = null;

async function initRules() {
  try {
    const [chess, fen, compat, util, san] = await Promise.all([
      import("/vendor/chessops/chess.js?v=0.15.2"),      // Vendor 1: lokal
      import("/vendor/chessops/fen.js?v=0.15.2"),
      import("/vendor/chessops/compat.js?v=0.15.2"),
      import("/vendor/chessops/util.js?v=0.15.2"),
      import("/vendor/chessops/san.js?v=0.15.2"),
    ]);
    RULES = { Chess: chess.Chess, parseFen: fen.parseFen, makeFen: fen.makeFen,
              dests: compat.chessgroundDests, parseUci: util.parseUci, makeUci: util.makeUci,
              parseSan: san.parseSan, makeSan: san.makeSan };
    window.__rules = RULES;     // fuer die Minigames (Eroeffnung lernen)
  } catch (e) {
    RULES = null;   // ohne Regelwerk bleibt es beim freien Ziehen
    console.warn("Regelmodul nicht geladen - Zuege werden nicht auf Legalitaet geprueft.", e);
  }
}

function rulesInit(fenStr) {
  rulesPos = null;
  if (!RULES) return;
  try { rulesPos = RULES.Chess.fromSetup(RULES.parseFen(fenStr).unwrap()).unwrap(); }
  catch { rulesPos = null; }
}

function rulesPlay(uci) {
  if (!rulesPos || !RULES) return;
  try {
    const m = RULES.parseUci(uci);
    if (m) rulesPos.play(m); else rulesPos = null;
  } catch { rulesPos = null; }
}

// Prueft, ob ein Zug mattsetzt (fuer alternative Mattzuege)
function isMateAfter(uci) {
  if (!rulesPos || !RULES) return false;
  try {
    const m = RULES.parseUci(uci);
    if (!m) return false;
    const test = rulesPos.clone();
    test.play(m);
    return typeof test.isCheckmate === "function" ? test.isCheckmate() : false;
  } catch { return false; }
}

function rulesDests() {
  if (!rulesPos || !RULES) return null;
  try { return RULES.dests(rulesPos); } catch { return null; }
}

// ===== Umwandlung: Figur waehlen (promotion.js) ==========================
// Zuege samt Umwandlungsfigur vergleichen; fehlt der Buchstabe, gilt Dame
function sameUci(a, b) {
  a = a || ""; b = b || "";
  return a.slice(0, 4) === b.slice(0, 4) && (a[4] || "q") === (b[4] || "q");
}
window.__sameUci = sameUci;

// cb("") kein Umwandlungszug, cb("q"|"n"|"r"|"b") Figur, cb(null) Zug zurueckgenommen.
// Am unteren Brettrand wandelt der Gegner um -> immer Dame, keine Auswahl (ausser force).
function withPromo(dest, piece, force, cb) {
  if (!piece || piece.role !== "pawn" || (dest[1] !== "8" && dest[1] !== "1")) { cb(""); return; }
  const P = window.__promo;
  if (!P || !(force || P.needed(dest))) { cb("q"); return; }
  P.ask({ to: dest, color: piece.color }, cb);
}
window.__withPromo = withPromo;
function closePromo() { if (window.__promo) window.__promo.close(); }

// ===== chessground =======================================================
function cgSet(userToMove) {
  closePromo();                 // neue Stellung: offene Figurenauswahl schliessen
  ground.set({
    fen: placement(position),
    orientation,
    turnColor: colorWord(userToMove ? solverColor : (solverColor === "w" ? "b" : "w")),
    lastMove: lastMove ? [lastMove[0], lastMove[1]] : undefined,
    animation: { enabled: true, duration: 200 },
    highlight: { lastMove: true, check: true },
    check: inCheck(position, true) ? "white" : (inCheck(position, false) ? "black" : undefined),
    draggable: { enabled: userToMove },
    movable: {
      free: !rulesDests(),                        // ohne Regelmodul weiterhin frei
      dests: userToMove ? (rulesDests() || undefined) : undefined,
      color: userToMove ? colorWord(solverColor) : undefined,
      showDests: true,
      events: { after: onUserMove },
    },
  });
}
function onUserMove(orig, dest) {
  if (!awaitingUser) return;
  const rw = document.getElementById("repeat-warn");   // Banner beim ersten Zug schliessen
  if (rw && !rw.hidden) rw.hidden = true;
  const piece = position[orig], pz = puzzle, at = ply;
  withPromo(dest, piece && { role: piece.toLowerCase() === "p" ? "pawn" : "",
                             color: piece === piece.toUpperCase() ? "white" : "black" }, true, (promo) => {
    if (puzzle !== pz || ply !== at || !awaitingUser) return;   // inzwischen andere Stellung
    if (promo === null) { cgSet(true); return; }                // abgebrochen: zaehlt nicht
    playUserMove(orig, dest, orig + dest + promo);
  });
}
function playUserMove(orig, dest, uci) {
  const expected = puzzle.moves[ply];

  // Anderer Zug, der ebenfalls mattsetzt -> zaehlt als geloest (wie bei Lichess)
  if (!sameUci(uci, expected) && isMateAfter(uci)) {
    const wasCap = !!position[dest];
    traceDecision(ply, uci, true);
    applyUci(uci); ply = puzzle.moves.length;
    playMoveSound(wasCap, solverColor === "w");
    cgSet(false);
    pushMessage(tx("move.altMate"), "good", "move");
    finishPuzzle();
    return;
  }

  if (!sameUci(uci, expected)) {
    failed = true;
    traceDecision(ply, uci, false);          // jeder Fehlversuch, mit eigener Zeit
    const already = wrongMoves.some((m) => sameUci(m, uci));
    const past = (puzzle.pastWrongMoves || []).some((m) => sameUci(m, uci));
    if (!already) {
      wrongMoves.push(uci);
      mistakeCount += 1;                       // nur NEUE Fehlzuege zaehlen
      if (past) repeatMoves.push(uci);
      if (failedPly < 0) failedPly = ply;      // wo ist es gescheitert?
      mistakePatterns = [...new Set(mistakePatterns.concat(
        mistakeFeatures(position, uci, expected, solverColor === "w")))];
    }
    renderMistakeMarks();
    const san = toSan(uci, position);
    const reason = tx(already ? "move.wrongAgain" : past ? "move.wrongRepeat" : "move.wrong", { zug: san });
    const missIcon = document.getElementById("mistake-icon");   // Meldung LINKS, nicht unter dem Brett
    if (missIcon) {
      missIcon.hidden = false;
      missIcon.textContent = "\u2717" + (mistakeCount > 1 ? " " + mistakeCount : "");
      missIcon.title = reason;
    }
    pushMessage(reason, "bad", "move");
    if (examMode) {                          // v172: in der Pruefung kein Weiterprobieren
      cgSet(false);
      setTimeout(() => { if (examMode && !done) finishPuzzle(); }, 700);
      return;
    }
    cgSet(true);
    // 3D: die Figur schuettelt kurz den Kopf (Zug wurde zurueckgenommen)
    if (window.__board3d && window.__board3d.reject) window.__board3d.reject(orig);
    return;
  }
  const wasCapture = !!position[dest];
  traceDecision(ply, expected, true);
  applyUci(expected); ply += 1; playMoveSound(wasCapture, solverColor === "w");
  if (expected.length > 4 && window.__promo) window.__promo.pulse(dest);
  if (ply >= puzzle.moves.length) { cgSet(false); finishPuzzle(); return; }
  awaitingUser = false; cgSet(false);
  const pzNow = puzzle;
  afterBoard(() => {
    if (puzzle !== pzNow || done) return;            // inzwischen anderes Puzzle geladen
    const opp = puzzle.moves[ply], capO = !!position[opp.slice(2, 4)];
    const oppSan = toSan(opp, position);              // SAN vor dem Ausfuehren bilden
    applyUci(opp); ply += 1; playMoveSound(capO, solverColor !== "w");
    if (ply >= puzzle.moves.length) { cgSet(false); finishPuzzle(); }
    else {
      awaitingUser = true; cgSet(true);
      pushMessage(tx("move.correctOpp", { zug: oppSan }), "good", "move");
      traceStart();
    }
  }, 500);
}

window.__afterBoard = afterBoard;
function showMarkers() {
  const block = document.getElementById("marker-block");
  const box = document.getElementById("marker-chips");
  const tags = (puzzle && puzzle.tags) || [];
  if (!tags.length) { block.hidden = true; return; }
  box.innerHTML = "";
  const order = ["mine", "opponent", "defensive", "found", "missed", "long", "short"];
  order.filter((t) => tags.includes(t)).forEach((t) => {
    const el = document.createElement("span");
    el.className = "marker " + t;
    el.textContent = TAG_LABEL[t] || t;
    box.appendChild(el);
  });
  if (tags.includes("opponent")) {
    const el = document.createElement("span");
    el.className = "marker missed";
    el.textContent = "hättest du verhindern können";
    box.appendChild(el);
  }
  block.hidden = false;
}

function finishPuzzle() {
  if (done) return;
  done = true;
  lastDone = { puzzle, solverColor, orientation }; // fuer "Analysiere letztes Puzzle"
  awaitingUser = false;
  showMarkers();
  document.getElementById("reveal-btn").disabled = true;
  document.getElementById("theme-chips").classList.remove("blurred");
  document.getElementById("next-btn").classList.add("ready");
  updateAnaBtn();

  // --- Pruefung: eigene Wertung, KEIN Einfluss auf Elo/Statistik
  if (examMode) {
    examSeen += 1;
    examLog.push({ id: puzzle.id, rating: puzzle.rating,
                   themes: puzzle.themes || [], correct: !failed,
                   ms: timerMs(),                       // fuer die Tempo-Einordnung
                   moves: solverMovesCount,             // Loesungslaenge fuer die Tempo-Norm
                   revealed: revealedUsed, mistakes: mistakeCount });
    if (failed) examMistakes += 1; else examCorrect += 1;
    updateExamBar();
    timerStop();
    sendAttempt(puzzle.id, !failed, "exam");
    const examMsg = failed
      ? tx("result.examFail", { n: examMistakes, max: examMax + 1 })
      : tx("result.examOk");
    pushMessage(examMsg, failed ? "bad" : "good", "milestone");
    setFeedback("", null);
    if (examMistakes > examMax) { setTimeout(() => finishExam(false), 900); return; }
    setTimeout(() => { if (examMode) loadPuzzle(); }, 900);
    return;
  }

  timerStop();
  const clean = !failed && !revealedUsed && mistakeCount === 0;
  const elos = (puzzle.themes || []).map((t) => themeElo[t]).filter((x) => x != null);
  const base = elos.length ? Math.round(elos.reduce((a, b) => a + b, 0) / elos.length) : null;
  earnedGlyph = decideGlyph(solutionFeatures, puzzle.rating, base, clean);
  if (earnedGlyph && lastMove) {
    showGlyph(lastMove[1], earnedGlyph);
    playSound(earnedGlyph === "!!" ? "brilliant" : "solved");
  } else if (!failed) successChime();
  else playSound("fail");
  if (!failed) solvedGlow();                 // v172: sichtbarer Abschluss
  const resultMsg = failed ? tx("result.failed")
    : (earnedGlyph ? tx("result.glyph", { glyph: earnedGlyph, grund: glyphReason() }) : tx("result.ok"));
  pushMessage(resultMsg, failed ? "bad" : "good", "milestone");
  setFeedback("", null);
  // Endet das Puzzle im Matt: kurze Matt-Animation (nicht im Test - dort kommt sofort das naechste)
  if (!testMode && rulesPos && typeof rulesPos.isCheckmate === "function") {
    try { if (rulesPos.isCheckmate()) setTimeout(() => window.__mateFx(), 150); } catch (_) { /* */ }
  }

  if (testMode && testCurrent) {
    testResults.push({ token: testCurrent.token, label: testCurrent.label,
                       rating: puzzle.rating, correct: !failed,
                       ms: timerMs(),                 // fuer die Tempo-Einordnung
                       moves: solverMovesCount,       // Loesungslaenge fuer die Tempo-Norm
                       before: testCurrent.rating || null });
    setTimeout(() => { if (testMode) loadPuzzle(); }, 900);
  }
  sendAttempt(puzzle.id, !failed);
}

function glyphReason() {
  const f = solutionFeatures;
  for (const k of ["sacrifice", "pawnEndgame", "backward", "quiet", "fewPieces"]) {
    if (f.includes(k)) return tx("glyph." + k);
  }
  return tx("glyph.default");
}

function renderMistakeMarks() {
  const box = document.getElementById("mistake-marks");
  if (!box) return;
  if (!mistakeCount) { box.innerHTML = ""; box.hidden = true; return; }
  box.hidden = false;
  const marks = wrongMoves.slice(0, 12).map((m) => {
    const rep = repeatMoves.includes(m);
    return '<span class="mm-x' + (rep ? " repeat" : "") + '" title="' + m +
      (rep ? " - schon beim letzten Mal gespielt" : "") + '">&#10007;</span>';
  }).join("");
  box.innerHTML = '<span class="mm-label">Fehlversuche</span>' + marks +
    (mistakeCount > 12 ? '<span class="mm-x">+' + (mistakeCount - 12) + "</span>" : "") +
    (repeatMoves.length ? '<span class="mm-note">' + repeatMoves.length + " Folgefehler</span>" : "");
}
function revealSolution() {
  if (!puzzle || done || revealing) return;
  revealing = true; revealedUsed = true;
  failed = true; awaitingUser = false;
  const step = () => {
    if (ply >= puzzle.moves.length) { revealing = false; finishPuzzle(); return; }
    const mv = puzzle.moves[ply], cap = !!position[mv.slice(2, 4)];
    applyUci(mv); ply += 1; playMoveSound(cap, ply % 2 === 1 ? solverColor !== "w" : solverColor === "w");
    cgSet(false);
    const pzNow = puzzle;
    afterBoard(() => { if (puzzle === pzNow) step(); }, 550);
  };
  step();
}

// ===== Puzzle-Analyse nach dem Loesen ===================================
// Engine an/aus und freie Zuege ab jeder Stellung der Loesung. Zaehlt nicht zur
// Wertung, deshalb erst nach dem Puzzle und nie in Test/Pruefung.
let ana = null;      // { line: [{fen, uci, san, own}], idx, req }
const ANA_DEPTH = 16;
// Analyse-Tiefe (Marty, 28.12.2026): Standard 16, im Analyse-Fenster mit den Pfeilen verstellbar (8 bis 26)
function anaDepth() {
  let v = ANA_DEPTH;
  try { v = parseInt(localStorage.getItem("ana.tiefe"), 10) || ANA_DEPTH; } catch (_) { /* privat */ }
  return Math.max(8, Math.min(26, v));
}
window.addEventListener("pt-ana-tiefe", () => { if (typeof ana !== "undefined" && ana) anaEngine(); });

function anaAvailable() {
  return !!(puzzle && done && !revealing && !testMode && !examMode && RULES);
}

function updateAnaBtn() {
  const b = document.getElementById("ana-btn");
  if (!b) return;
  b.hidden = !!(testMode || examMode);
  b.disabled = !anaAvailable();
  b.title = !RULES ? "Regelmodul nicht geladen – Analyse nicht möglich"
    : (done ? "Stellung frei weiterspielen und mit der Engine prüfen"
      : "Erst nach dem Lösen – sonst wäre es ein Blick in die Lösung");
}

function anaPos(fen) {
  return RULES.Chess.fromSetup(RULES.parseFen(fen).unwrap()).unwrap();
}

function anaStart() {
  if (!anaAvailable()) return;
  const pos = anaPos(puzzle.fen);
  const line = [{ fen: puzzle.fen, uci: null, san: null, own: false }];
  for (const u of puzzle.moves) {
    const m = RULES.parseUci(u);
    if (!m) break;
    const san = RULES.makeSan(pos, m);
    pos.play(m);
    line.push({ fen: RULES.makeFen(pos.toSetup()), uci: u, san, own: false });
  }
  // Start dort, wo du zum ersten Mal am Zug warst: dann lassen sich eigene
  // Ideen sofort ausprobieren (am Ende ist meist der Gegner dran oder es ist matt)
  const solverWhite = solverColor === "w";
  let start = line.findIndex((e) => fenParts(e.fen).white === solverWhite);
  if (start < 0) start = line.length - 1;
  ana = { line, idx: start, req: 0 };
  try { ground.setShapes([]); } catch {}
  document.querySelector(".action-row").classList.add("ana-on");
  document.getElementById("pz-ana").hidden = false;
  const eng = document.getElementById("pz-ana-engine");
  eng.checked = localStorage.getItem("anaEngine") !== "0";
  anaRender();
}

// "Analysiere letztes Puzzle" (Auto-Weiter, ui_runde6.js): das zuletzt geloeste Puzzle analysieren, waehrend das
// neue schon auf dem Brett steht. Das laufende Puzzle wird solange geparkt, seine Uhr steht.
let lastDone = null, anaHold = null;
function anaLastCan() {
  return !!(lastDone && puzzle && lastDone.puzzle !== puzzle && !ana && !done && !revealing && awaitingUser && !testMode && !examMode && RULES);
}
function anaLast() {
  if (!anaLastCan()) return;
  anaHold = { puzzle, solverColor, orientation, run: timerRunning };
  timerStop();
  puzzle = lastDone.puzzle; solverColor = lastDone.solverColor; orientation = lastDone.orientation; done = true;
  anaStart();
  if (ana) document.getElementById("pz-ana").classList.add("ana-last"); else anaRelease();
}
function anaRelease() {
  if (!anaHold) return false;
  const h = anaHold; anaHold = null;
  puzzle = h.puzzle; solverColor = h.solverColor; orientation = h.orientation; done = false;
  document.getElementById("pz-ana").classList.remove("ana-last");
  if (h.run) timerGo();
  return true;
}
window.__ptAnaLast = { can: anaLastCan, go: anaLast };

function anaStop(restore) {
  if (!ana) return;
  closePromo();
  ana = null;
  const held = anaRelease(); // war es das letzte Puzzle: zurueck zum laufenden
  document.querySelector(".action-row").classList.remove("ana-on");
  document.getElementById("pz-ana").hidden = true;
  try { ground.setAutoShapes([]); } catch {}
  const stm = document.getElementById("side-to-move");
  if (stm && puzzle) stm.textContent = solverColor === "w" ? "Weiss" : "Schwarz";
  if (restore !== false && puzzle) cgSet(held ? awaitingUser : false);       // Endstellung des Puzzles
  updateAnaBtn();
}

function anaRender() {
  if (!ana) return;
  closePromo();
  const cur = ana.line[ana.idx];
  const pos = anaPos(cur.fen);
  const turn = pos.turn;                                // "white" | "black"
  ground.set({
    fen: cur.fen.split(" ")[0],
    orientation,
    turnColor: turn,
    lastMove: cur.uci ? [cur.uci.slice(0, 2), cur.uci.slice(2, 4)] : undefined,
    check: pos.isCheck() ? turn : undefined,
    animation: { enabled: true, duration: 150 },
    draggable: { enabled: true },
    selectable: { enabled: true },
    movable: { free: false, color: turn, dests: RULES.dests(pos), showDests: true,
               events: { after: anaMove } },
  });
  ground.setAutoShapes([]);
  // "Am Zug" zeigt in der Analyse die echte Seite am Zug (sonst fest die Loeser-Farbe)
  const stm = document.getElementById("side-to-move");
  if (stm) stm.textContent = turn === "white" ? "Weiss" : "Schwarz";
  document.getElementById("pz-ana-lichess").href =
    "https://lichess.org/analysis/" + cur.fen.replace(/ /g, "_");
  anaMovesHtml();
  anaEngine();
}

// Rochade kommt als e1g1 (Brett/Lichess) oder e1h1 (chessops) - fuer Vergleiche
// beide auf dieselbe Form bringen.
function anaNorm(pos, uci) {
  let m = RULES.parseUci(uci);
  if (m && typeof pos.normalizeMove === "function") m = pos.normalizeMove(m);
  return m ? RULES.makeUci(m) : uci;
}

// promo: Umwandlungsfigur, falls bekannt (Engine-Zug); vom Brett: Auswahl,
// am unteren Rand (Gegner) immer Dame
function anaMove(orig, dest, promo) {
  if (!ana) return;
  // Chessground ruft after(orig, dest, metadata) - das dritte Argument ist dann ein
  // Objekt, keine Umwandlungsfigur. Nur echte Figurbuchstaben (Engine-Zeile) zaehlen.
  if (typeof promo === "string") { anaPlay(orig + dest + (/^[qrbn]$/.test(promo) ? promo : "")); return; }
  const run = ana, at = ana.idx;
  withPromo(dest, ground.state.pieces.get(dest) || ground.state.pieces.get(orig), false, (p) => {
    if (ana !== run || ana.idx !== at) return;
    if (p === null) { anaRender(); return; }
    anaPlay(orig + dest + p);
  });
}
function anaPlay(uci) {
  const pos = anaPos(ana.line[ana.idx].fen);
  let m = RULES.parseUci(uci);
  if (m && typeof pos.normalizeMove === "function") m = pos.normalizeMove(m);
  if (!m || !pos.isLegal(m)) { anaRender(); return; }
  const norm = RULES.makeUci(m);
  const next = ana.line[ana.idx + 1];
  if (next && anaNorm(pos, next.uci) === norm) {
    ana.idx += 1;                                     // gleicher Zug wie in der Linie
  } else {
    const wasCap = !!pos.board.get(m.to);
    const san = RULES.makeSan(pos, m);
    pos.play(m);
    ana.line = ana.line.slice(0, ana.idx + 1);
    ana.line.push({ fen: RULES.makeFen(pos.toSetup()), uci, san, own: true });
    ana.idx += 1;
    playMoveSound(wasCap, pos.turn === "black");
  }
  anaRender();
}

function anaGo(i) {
  if (!ana) return;
  const n = Math.max(0, Math.min(ana.line.length - 1, i));
  if (n === ana.idx) return;
  ana.idx = n;
  anaRender();
}

function anaMovesHtml() {
  const box = document.getElementById("pz-ana-moves");
  const parts = fenParts(ana.line[0].fen);
  let moveNo = parts.full, white = parts.white;
  let html = "";
  ana.line.forEach((e, i) => {
    if (!i) return;
    if (white) html += '<span class="no">' + moveNo + ".</span>";
    else if (i === 1) html += '<span class="no">' + moveNo + "…</span>";
    html += '<span class="mv' + (i === ana.idx ? " cur" : "") + (e.own ? " own" : "") +
      '" data-i="' + i + '">' + escHtml(e.san || e.uci) + "</span>";
    if (!white) moveNo += 1;
    white = !white;
  });
  box.innerHTML = '<span class="mv' + (ana.idx === 0 ? " cur" : "") + '" data-i="0">Start</span>' + html;
  const cur = box.querySelector(".mv.cur");
  if (cur) cur.scrollIntoView({ block: "nearest" });
}

function fenParts(fen) {
  const f = fen.trim().split(/\s+/);
  return { white: (f[1] || "w") === "w", full: parseInt(f[5] || "1", 10) || 1 };
}

function fmtEvalWhite(l) {
  if (l.mateWhite != null) return (l.mateWhite > 0 ? "#" : "#-") + Math.abs(l.mateWhite);
  if (l.cpWhite == null) return "?";
  const v = l.cpWhite / 100;
  return (v > 0 ? "+" : "") + v.toFixed(1);
}

async function anaEngine() {
  const box = document.getElementById("pz-ana-lines");
  if (!ana) return;
  const on = document.getElementById("pz-ana-engine").checked;
  if (!on) { box.innerHTML = '<p class="stat-empty">Engine aus</p>'; ground.setAutoShapes([]); return; }
  const fen = ana.line[ana.idx].fen;
  const req = ++ana.req;
  box.innerHTML = '<p class="stat-empty">Stockfish rechnet …</p>';
  let r;
  try {
    const res = await fetch("/api/drill/analyse", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fen, depth: anaDepth(), multipv: 3 }) });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.detail || ("HTTP " + res.status));
    }
    r = await res.json();
  } catch (e) {
    if (ana && req === ana.req) box.innerHTML = '<p class="stat-empty">' + escHtml(String(e.message || e)) + "</p>";
    return;
  }
  if (!ana || req !== ana.req) return;               // inzwischen weitergeblaettert
  window.__ptEval = { fen, lines: r.lines || [], over: !!r.over, result: r.result || "" };   // v3D: Bewertungsbalken nimmt diesen Wert
  if (r.over) { box.innerHTML = '<p class="stat-empty">Partie zu Ende (' + escHtml(r.result || "") + ")</p>"; return; }
  box.innerHTML = (r.lines || []).map((l, i) =>
    '<div class="ana-line" data-uci="' + escHtml(l.move) + '" title="Zug ausführen"><span class="ana-eval">' +
    fmtEvalWhite(l) + '</span><span class="ana-pv">' + escHtml((l.pv && l.pv.length ? l.pv : [l.san]).join(" ")) +
    "</span></div>").join("") + '<p class="gen-hint">Tiefe ' + r.depth + " · Bewertung aus Sicht von Weiß</p>";
  ground.setAutoShapes((r.lines || []).slice(0, 3).map((l, i) => ({
    orig: l.move.slice(0, 2), dest: l.move.slice(2, 4), brush: i === 0 ? "paleBlue" : "paleGrey" })));
}

function setupPuzzleAnalysis() {
  document.getElementById("ana-btn").addEventListener("click", anaStart);
  document.getElementById("ana-exit").addEventListener("click", () => anaStop(true));
  document.getElementById("ana-prev").addEventListener("click", () => ana && anaGo(ana.idx - 1));
  document.getElementById("ana-next").addEventListener("click", () => ana && anaGo(ana.idx + 1));
  document.getElementById("pz-ana-moves").addEventListener("click", (e) => {
    const t = e.target.closest("[data-i]");
    if (t && ana) anaGo(parseInt(t.dataset.i, 10));
  });
  document.getElementById("pz-ana-lines").addEventListener("click", (e) => {
    const t = e.target.closest("[data-uci]");
    if (t && ana) anaMove(t.dataset.uci.slice(0, 2), t.dataset.uci.slice(2, 4), t.dataset.uci.slice(4, 5));
  });
  document.getElementById("pz-ana-engine").addEventListener("change", (e) => {
    localStorage.setItem("anaEngine", e.target.checked ? "1" : "0");
    anaEngine();
  });
  document.addEventListener("keydown", (e) => {
    if (!ana || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowLeft") { anaGo(ana.idx - 1); e.preventDefault(); }
    else if (e.key === "ArrowRight") { anaGo(ana.idx + 1); e.preventDefault(); }
    else if (e.key === "Home") { anaGo(0); e.preventDefault(); }
    else if (e.key === "End") { anaGo(ana.line.length - 1); e.preventDefault(); }
  });
  updateAnaBtn();
}

// ===== Puzzle laden ======================================================
// v170: zwei gleichzeitige Ladevorgaenge (z. B. Moduswechsel + "Naechstes Puzzle") -
// nur der zuletzt gestartete darf das Brett belegen
let loadSeq = 0;
async function loadPuzzle() {
  const mySeq = ++loadSeq;
  // --- Pruefung: Puzzles kommen aus der vorab geladenen Liste
  if (examMode) {
    if (!examQueue.length) { finishExam(true); return; }
    setupPuzzle(examQueue.shift());
    updateExamBar();
    return;
  }

  const params = new URLSearchParams({ collection: activeCollection });

  if (testMode) {
    if (!testQueue.length || testResults.length >= testTotal) { finishTest(); return; }
    testCurrent = testQueue.shift();
    params.set("gate", "false");
    params.set("avoid_days", "0");
    if (testKind === "allround") {
      params.set("min_rating", testTarget - 200);
      params.set("max_rating", testTarget + 200);
      if (testCurrent.token) params.set("themes", testCurrent.token);
    } else {
      // Schwaechen-Test: um deine Motiv-Elo herum, Slider spielt keine Rolle
      params.set("themes", testCurrent.token);
      const base = testCurrent.rating || 1200;
      const w = (testCurrent.n || 0) >= 5 ? 125 : 250;
      params.set("min_rating", Math.max(400, base - w));
      params.set("max_rating", Math.min(3000, base + w));
    }
    updateTestBar();
  } else if (autoMode) {
    params.set("mode", "auto");
  } else if (challengerMode) {
    params.set("mode", "challenger");
  } else if (utmMode) {
    // UTM hat einen eigenen Endpunkt; die URL wird unten gesetzt
  } else if (reviewMode) {
    // Wiederholen: naechstes faelliges Puzzle aus dem Planer (URL unten)
  } else if (wpSetId) {
    // Woodpecker: naechstes Puzzle des Sets (URL unten)
  } else {
    const ring = !hellMode && window.__ringPick ? window.__ringPick() : null; // theme_ring.js
    const bs = hellMode || ring ? null : await blockPlan();
    if (bs) {                             // v165: Blockweise ueben
      const per = parseInt(sessOpt("blockN") || "10", 10);
      if (bs.n >= per) { bs.n = 0; bs.i = (bs.i + 1) % bs.list.length; }
      const cur = bs.list[bs.i];
      bs.n += 1;
      params.set("themes", cur.token);
      const base = cur.rating || themeElo[cur.token] || 1200;
      params.set("min_rating", Math.max(400, Math.round(base - 150)));
      params.set("max_rating", Math.min(3000, Math.round(base + 150)));
      renderModeFlags();
    } else {
      params.set("min_rating", document.getElementById("r-min").value);
      params.set("max_rating", document.getElementById("r-max").value);
      if (selectedThemes.size) params.set("themes", [...selectedThemes].join(","));
    }
    if (ring) { // ein Motiv im Wechsel; ohne Rang-Sperre, sonst bliebe Ring 2100 leer
      params.set("themes", ring.token);
      params.set("min_rating", ring.lo);
      params.set("max_rating", ring.hi);
      params.set("gate", "false");
    }
    if (activeTag) params.set("tag", activeTag);
  }

  setFeedback(tx("status.loading"), null);
  showLoader();
  coverChips();
  pushMessage(tx("move.loading"), null, "move");
  let url = "/api/next?" + params.toString();
  // Vorschau "fehlermaia": Sammlungen aus eigenen Partien in der Reihenfolge nach Maia (das Backend
  // beachtet es nur dort, ohne Modus und ohne Themenfilter; sonst normale Auswahl)
  try { if (localStorage.getItem("ui.vorschau.fehlermaia") === "1") url += "&order=maia"; } catch (_) { /* */ }
  if (utmMode) {
    url = "/api/utm/next?collection=" + encodeURIComponent(activeCollection);
    // Vorschau "mess": im Fokus etwa jedes fuenfte Puzzle als Messpuzzle fuer einen Schwaeche-Kandidaten
    try { if (localStorage.getItem("ui.vorschau.mess") === "1") url += "&mess=1"; } catch (_) { /* */ }
  }
  if (reviewMode) url = "/api/review/next?collection=" + encodeURIComponent(activeCollection);
  if (wpSetId) url = "/api/wp/sets/" + wpSetId + "/next";
  if (hellMode) url = await hellUrl();
  let res;
  try { res = await fetch(url); }
  catch { setFeedback(tx("status.offline"), "bad"); return; }
  if (!res.ok) {
    if (testMode) {                       // Motiv nicht verfuegbar -> vermerken, weiter
      testSkipped.push(testCurrent.label);
      loadPuzzle();
      return;
    }
    if (reviewMode) {                     // nichts mehr faellig -> normal weiter
      setReviewMode(false);
      pushMessage(tx("event.reviewDone"), "good", "event");
      showToast(tx("toast.reviewDone"), "good");
      loadPuzzle();
      return;
    }
    setFeedback(tx("status.noPuzzle"), "bad");
    return;
  }
  const p = await res.json();
  if (mySeq !== loadSeq) return;          // v170: inzwischen neueres Laden gestartet
  if (p.mess) pushMessage("Messpuzzle f\u00fcr einen Schw\u00e4che-Kandidaten (z\u00e4hlt wie jedes Puzzle)", null, "event");
  if (p.maia) pushMessage("Aus deinen Partien, Reihenfolge nach Maia: " + p.maia.name + " \u00b7 noch " + p.maia.offen + " von " + p.maia.anzahl + " offen", null, "event");

  if (hellMode && hellInfo) {
    if (hellInfo.kind === "repeat") p.repeat = true;
    const st = document.getElementById("auto-status-text");
    if (st) st.textContent = hellInfo.kind === "repeat"
      ? tx("status.hellRepeat", { fails: hellInfo.fails })
      : tx("status.hellHard", { from: hellInfo.from, to: hellInfo.to });
  }

  if (wpSetId) {
    if (p.cycleDone) { finishWoodpeckerCycle(p.status); return; }
    const st = document.getElementById("auto-status-text");
    const pr = p.woodpecker && p.woodpecker.progress;
    if (st && pr) {
      st.textContent = "Woodpecker \u00b7 " + p.woodpecker.name + " \u00b7 Zyklus " + pr.cycle +
        " \u00b7 " + pr.done + "/" + pr.total + " \u00b7 Tag " + (Math.floor(pr.days) + 1) + " von " + pr.targetDays;
    }
  }

  if (autoMode && p.autoPhase) {
    const st = document.getElementById("auto-status-text");
    st.textContent = p.autoPhase === "calibration"
      ? "Einstufen . " + p.seen + "/" + p.total + " Motive eingestuft"
      : (p.autoPhase === "repeat" ? "Wiederholung: alter Fehler" : "Schwaechen-Training");
    const ba = document.getElementById("brand-auto");
    if (ba) {
      if (p.autoPhase === "calibration") {
        ba.hidden = false;
        document.getElementById("brand-auto-text").textContent = "Einstufen: " + p.seen + "/" + p.total;
        const fill = document.getElementById("brand-auto-fill");
        if (fill) fill.style.width = (p.total > 0 ? (p.seen / p.total) * 100 : 0) + "%";
      } else {
        ba.hidden = true;
      }
    }
    if (p.autoPhase !== "calibration" && lastAutoPhase === "calibration") {
      pushMessage(tx("milestone.calibrated"), "good", "milestone");
      showToast(tx("toast.calibrated"), "good");
      showNotice("<b>Einstufung abgeschlossen.</b> Alle taktischen Motive haben jetzt eine belastbare Elo - " +
                 "ab sofort laeuft das <b>Schwaechen-Training</b>: du bekommst immer dein schwaechstes Motiv, " +
                 "und etwa jedes dritte Puzzle wiederholt einen alten Fehler.");
    }
    lastAutoPhase = p.autoPhase;
  }
  if (challengerMode && p.chPhase) {
    const st = document.getElementById("auto-status-text");
    if (st) st.textContent = challengerStatusText(p);
  }
  if (utmMode && p.utmPhase) {
    const st = document.getElementById("auto-status-text");
    if (st) st.textContent = utmStatusText(p);
    renderUtmBars(p.utmBars);
    const stc = document.querySelector('.tab-content[data-tab="status"]');
    if (stc && !stc.hidden) renderStatusTab();
    utmMilestones(p);
  }
  setupPuzzle(p);
  maybeTaunt(p);
}

function utmPhaseLabel(p) {
  return p === "kalibrieren" ? "Kalibrieren"
    : p === "vermessen" ? "Vermessen" : "Fokus";
}

async function renderStatusTab() {
  renderPulse();
  const host = document.getElementById("status-body");
  if (!host) return;
  let rep;
  await window.PT.collectionReady;            // B1: sonst einmal mit der Vorgabe "lichess"
  try {
    rep = await getJSON("/api/utm/report?collection=" +
      encodeURIComponent(activeCollection));
  } catch { host.innerHTML = '<p class="gen-hint">Status nicht verfuegbar.</p>'; return; }

  const bars = rep.bars || {};
  const bar = (cls, label, o) => {
    const done = (o && o.done) || 0, total = (o && o.total) || 0;
    const pct = total > 0 ? (done / total) * 100 : 0;
    return '<div class="sbar-row ' + cls + '"><span>' + label +
      '</span><span class="bar"><i style="width:' + pct + '%"></i></span>' +
      '<span class="num mono">' + done + "/" + total + "</span></div>";
  };
  // v154: kompakter - fertige Balken als eine Zeile, Schwaechen als Chips,
  // das gerade trainierte Motiv markiert (statt "Aktuell: X - Schwaeche wird trainiert")
  const curLabel = bars.current ? bars.current.label : null;
  const weak = (rep.weaknesses || []).length
    ? '<div class="s-weak">' + rep.weaknesses.map((w) => {
        const on = curLabel && w.label === curLabel;
        return '<span class="s-chip' + (on ? " on" : "") + '" title="' + escHtml(w.label) + ": Elo " +
          (w.elo == null ? "?" : w.elo) + (w.breakpoint ? ", bricht ab Puzzle-Rating " + w.breakpoint + " ein" : "") +
          " (Score " + w.score + ")" + (on ? " – wird gerade trainiert" : "") + '">' +
          (on ? "\u25B6 " : "") + escHtml(w.label) + " <b>" + (w.elo == null ? "?" : w.elo) + "</b>" +
          (w.breakpoint ? "<small>ab " + w.breakpoint + "</small>" : "") + "</span>";
      }).join("") + "</div>"
    : '<p class="gen-hint">Noch keine \u2013 erst mehr kalibrieren.</p>';
  const cur = curLabel && !(rep.weaknesses || []).some((w) => w.label === curLabel)
    ? '<div class="s-current">Gerade dran: <b>' + escHtml(curLabel) + "</b> <span class=\"gen-hint\">" +
      escHtml(bars.current.eta || "") + "</span></div>"
    : "";
  const fin = (o) => o && o.total > 0 && o.done >= o.total;

  const mean = rep.meanElo || 1500;
  lastStatusRep = rep;
  const rows = (rep.dossier || []).map((m) => {
    const st = "st-" + m.stufe;
    const vd = "vd-" + m.verdict;
    const eloCls = m.elo == null ? "" :
      (m.elo >= mean + 80 ? " vd-stark" : (m.elo <= mean - 80 ? " vd-schwach" : ""));
    return "<tr><td>" + escHtml(m.label) + "</td>" +
      '<td><span class="dot ' + st + '"></span>' + m.stufe + "</td>" +
      '<td class="num' + eloCls + '">' + (m.elo == null ? "\u2013" : m.elo) + "</td>" +
      '<td class="num">' + (m.breakpoint ? m.breakpoint : "\u2013") + "</td>" +
      '<td class="' + vd + '">' + m.verdict + "</td></tr>";
  }).join("");

  host.innerHTML =
    (fin(bars.einstufung) && fin(bars.vermessung)
      ? '<div class="s-done">\u2713 Einstufung ' + bars.einstufung.done + "/" + bars.einstufung.total +
        " \u00b7 \u2713 Vermessung " + bars.vermessung.done + "/" + bars.vermessung.total + "</div>"
      : bar("cal", "Einstufung", bars.einstufung) + bar("mea", "Vermessung", bars.vermessung)) +
    '<div class="s-title">Phase ' + utmPhaseLabel(rep.phase) +
      " \u00b7 Mittel-Elo " + rep.meanElo + "</div>" +
    '<div class="s-title">Schwächen <span class="gen-hint">Elo · ab = Bruchschwelle</span></div>' + weak + cur +
    '<div class="s-title s-title-row">Dossier \u2013 alle Motive' +
      '<span class="seg-switch" id="dossier-view">' +
      '<button type="button" data-dv="chart"' + (dossierView === "chart" ? ' class="on"' : "") + ">\u00dcbersicht</button>" +
      '<button type="button" data-dv="table"' + (dossierView === "table" ? ' class="on"' : "") + ">Fakten</button>" +
      "</span></div>" +
    '<div id="dossier-host">' + (dossierView === "chart"
      ? dossierChart(rep)
      : '<table class="dossier"><thead><tr><th>Motiv</th><th>Stufe</th>' +
        '<th class="num">Elo</th><th class="num">Bruch</th><th>Verdikt</th></tr></thead>' +
        "<tbody>" + rows + "</tbody></table>") + "</div>";
  if (!host.dataset.dvBound) {
    host.dataset.dvBound = "1";
    host.addEventListener("click", (e) => {
      const b = e.target.closest("[data-dv]");
      if (!b || b.dataset.dv === dossierView) return;
      dossierView = b.dataset.dv;
      localStorage.setItem("dossierView", dossierView);
      if (lastStatusRep) renderStatusTab();
    });
  }
}

// ---- v154: Quote je Motiv mit Sicherheitsband (Zuverlaessigkeit) ----
const THEME_DE_FALLBACK = {
  advancedPawn: "Vorgerückter Bauer", discoveredCheck: "Abzugsschach", doubleCheck: "Doppelschach",
  attackingF2F7: "Angriff auf f2/f7", exposedKing: "Offener König", trappedPiece: "Gefangene Figur",
  defensiveMove: "Verteidigungszug", intermezzo: "Zwischenzug", xRayAttack: "Röntgenangriff",
};
function themeLabelDe(token, label) {
  // v155: Namen kommen aus i18n.js (Deutsch oder Englisch, je nach Sprache)
  const n = window.__themeName ? window.__themeName(token) : null;
  if (n && n !== token) return n;
  if (label && label !== token) return label;
  const c = (typeof themeCatalog !== "undefined" ? themeCatalog : []).find((x) => x.token === token);
  return (c && c.label) || THEME_DE_FALLBACK[token] || token || "-";
}
let relShowAll = false, relLast = [];
// Motiv-Elo nach Anzeigename (fuer die Fehler-Erkenntnisse)
window.__motifElo = () => {
  const m = {};
  (themeCatalog || []).forEach((t) => { if (themeElo[t.token] != null) { m[t.label] = themeElo[t.token]; m[t.token] = themeElo[t.token]; } });
  return m;
};
function reliabilityChart(list) {
  relLast = list;
  if (!list.length) return '<p class="stat-empty">Noch zu wenig Daten pro Motiv.</p>';
  const z = 1.2816;                                     // 80 %
  const rows = list.map((t) => {
    const n = t.n || 0, p = t.accuracy || 0;
    const d = 1 + (z * z) / Math.max(1, n);
    const c = (p + (z * z) / (2 * Math.max(1, n))) / d;
    const h = n ? (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d : 0.5;
    return { label: themeLabelDe(t.theme, t.label), n, p, lo: Math.max(0, c - h), hi: Math.min(1, c + h), swings: t.swings };
  }).sort((a, b) => a.p - b.p || b.n - a.n);
  const tot = rows.reduce((a, r) => a + r.n, 0);
  const mean = tot ? rows.reduce((a, r) => a + r.p * r.n, 0) / tot : 0;
  const shown = relShowAll ? rows : rows.slice(0, 8);
  const pc = (x) => Math.round(x * 100);
  const html = shown.map((r) => {
    const col = barColor(pc(r.p));
    const tip = r.label + ": " + pc(r.p) + " % aus " + r.n + " Versuchen – wahrscheinlich zwischen " +
      pc(r.lo) + " und " + pc(r.hi) + " %" + (r.swings != null ? " · Wechsel richtig/falsch: " + pc(r.swings) + " %" : "");
    return '<div class="rq-row" title="' + escHtml(tip) + '"><span class="rq-name">' + escHtml(r.label) + "</span>" +
      '<span class="rq-track"><i class="rq-band" style="left:' + pc(r.lo) + "%;width:" + Math.max(1, pc(r.hi) - pc(r.lo)) +
      "%;background:" + col + '"></i><i class="rq-dot" style="left:' + pc(r.p) + "%;background:" + col + '"></i></span>' +
      '<span class="rq-val mono">' + pc(r.p) + " %<small>" + r.n + "×</small></span></div>";
  }).join("");
  return '<div class="rq-chart" style="--rq-mean:' + pc(mean) + '%">' +
    '<div class="rq-axis"><span></span><span class="rq-ticks"><i style="left:0">0</i><i style="left:50%">50</i>' +
    '<i style="left:100%">100 %</i><b style="left:' + pc(mean) + '%">Ø ' + pc(mean) + "</b></span><span></span></div>" +
    html + "</div>" +
    (rows.length > 8 ? '<button type="button" class="ghost-btn small rq-more">' +
      (relShowAll ? "weniger" : "alle " + rows.length + " Motive") + "</button>" : "") +
    '<p class="gen-hint rq-note">Punkt = deine Quote, Band = wo sie wahrscheinlich wirklich liegt. ' +
    "Breites Band = noch wenige Versuche, schwächste oben.</p>";
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".rq-more");
  if (!b) return;
  relShowAll = !relShowAll;
  const box = document.getElementById("mz-consistency");
  if (box) box.innerHTML = reliabilityChart(relLast);
});

// ---- Dossier als Grafik: jede Zeile ein Motiv auf derselben Elo-Achse ----
// Punkt = Motiv-Elo, Raute = Bruchstelle (ab diesem Puzzle-Rating kippt es),
// senkrechte Linie = Mittel-Elo. Gruppiert nach Verdikt, schwaechstes oben.
let dossierView = localStorage.getItem("dossierView") || "chart";
let lastStatusRep = null;

function mistakeTable(list) {
  return '<table class="ledger-table"><thead><tr><th>Puzzle</th><th class="num">Rating</th>' +
    '<th class="num">Fehler</th></tr></thead><tbody>' +
    list.map((m) => {
      const link = isLichessId(m.puzzle_id)
        ? '<a href="https://lichess.org/training/' + m.puzzle_id +
          '" target="_blank" rel="noopener">' + m.puzzle_id + "</a>"
        : m.puzzle_id;
      // deutsche Namen aus dem Katalog; Meta-Marker (advantage, long, …) weglassen
      const names = (m.themes || []).map((t) => (themeCatalog.find((c) => c.token === t) || {}).label)
        .filter(Boolean);
      const themesTxt = (names.length ? names : (m.themes || [])).slice(0, 3).join(" · ");
      return "<tr><td>" + link + " " + redoBtn(m.puzzle_id) + '<div class="rank-sub">' + escHtml(themesTxt) +
        '</div></td><td class="num">' + m.rating + '</td><td class="num">' + m.fails + "</td></tr>";
    }).join("") + "</tbody></table>";
}

// meta = Antwort von /api/mistakes ({archived, days, activeMax}): aktiv sind nur die
// offenen Fehler der letzten 'days' Tage (max. activeMax), der Rest liegt im Archiv.
function renderMistakePreview(el, ms, n, meta) {
  if (!el) return;
  const archived = (meta && meta.archived) || 0;
  const days = (meta && meta.days) || 90;
  if (!ms || !ms.length) {
    el.innerHTML = '<p class="stat-empty">' + (archived
      ? "Keine offenen Fehler der letzten " + days + " Tage."
      : "Keine offenen Fehler.") + "</p>";
  } else {
    n = n || 5;
    el.innerHTML = mistakeTable(ms.slice(0, n));
    if (ms.length > n) {
      const btn = document.createElement("button");
      btn.className = "ghost-btn small";
      btn.textContent = "Alle " + ms.length + " anzeigen";
      btn.addEventListener("click", () => openMistakeOverlay(ms, mistakeTable, "Offene Fehler (letzte " + days + " Tage)"));
      el.appendChild(btn);
    }
  }
  if (archived) {
    const arc = document.createElement("button");
    arc.className = "ghost-btn small";
    arc.textContent = "Archiv (" + archived + ")";
    arc.title = "Offene Fehler, die länger als " + days + " Tage zurückliegen. Der Wiederholungsplaner holt sie weiterhin zurück.";
    arc.addEventListener("click", async () => {
      try {
        const r = await getJSON("/api/mistakes?archived=true&limit=1000&days=" + days);
        openMistakeOverlay(r.mistakes || [], mistakeTable, "Archiv – älter als " + days + " Tage");
      } catch {}
    });
    el.appendChild(arc);
  }
}

async function loadLangzeit() {
  // "Motiv-Elo ueber Zeit" ist entfallen - es war dieselbe /api/history-Reihe
  // wie "Fortschritt ueber Zeit", nur ohne Rang-Schwellen. Damit faellt hier
  // auch der zweite History-Request weg.
  const get = async (u) => { try { return await getJSON(u); } catch { return null; } };
  const mis = await get("/api/mistakes?limit=200");
  const ms = (mis && mis.mistakes) || [];
  renderMistakePreview(document.getElementById("lz-mistakes"), ms, 5, mis);
}

function renderUtmBars(bars) {
  if (!bars) return;
  const set = (barId, numId, o) => {
    const done = (o && o.done) || 0, total = (o && o.total) || 0;
    const bi = document.getElementById(barId);
    if (bi) bi.style.width = (total > 0 ? (done / total) * 100 : 0) + "%";
    const ni = document.getElementById(numId);
    if (ni) ni.textContent = done + "/" + total;
  };
  set("utm-bar-cal", "utm-num-cal", bars.einstufung);
  set("utm-bar-mea", "utm-num-mea", bars.vermessung);
  const cur = document.getElementById("utm-current");
  if (cur) {
    cur.innerHTML = bars.current
      ? 'Aktuell: <span class="mono">' + escHtml(bars.current.label) +
        "</span> \u2013 " + escHtml(bars.current.eta)
      : "";
  }
}

function utmStatusText(p) {
  const prog = p.utmProgress || {};
  const phase = p.utmPhase === "kalibrieren" ? "Kalibrieren"
    : p.utmPhase === "vermessen" ? "Vermessen" : "Fokus";
  const motif = p.utmMotif ? " \u2013 " + p.utmMotif : "";
  const rep = p.utmRepeat ? " [Wiederholung]" : "";
  return "Ultimate " + phase + motif + " \u00b7 " +
    (prog.stabil || 0) + "/" + (prog.total || 0) + " stabil" + rep;
}

function challengerStatusText(p) {
  const range = p.chFrom + "\u2013" + p.chTo;                 // z. B. 1400–1599
  const acc = p.chAcc != null ? Math.round(p.chAcc * 100) + "%" : "-";
  if (p.chPhase === "coldstart")
    return "Fordernd " + range + " . sammle erst ein paar Aufgaben hier";
  if (p.chPhase === "pushup")
    return "Fordernd " + range + " . drunter alles ueber 80% - eine Stufe hoeher";
  if (p.chPhase === "easedown")
    return "Fordernd " + range + " . noch unter 60% (" + acc + ") - etwas leichter";
  return "Fordernd " + range + " . deine Quote hier " + acc + " (Ziel 60-80%)";
}

// Stellung aufbauen und Ablauf starten - gemeinsam fuer Training, Test und Pruefung
function setupPuzzle(p) {
  anaStop(false);
  try { ground.setAutoShapes([]); ground.setShapes([]); } catch (_) { /* v172: Pfeile weg */ }
  hideLoader();
  puzzle = p;
  position = parseFen(p.fen);
  rulesInit(p.fen);
  const turn = p.fen.split(" ")[1];
  const solverFirst = p.firstmove === "solver";
  solverColor = solverFirst ? turn : (turn === "w" ? "b" : "w");
  orientation = solverColor === "w" ? "white" : "black";
  ply = 0; failed = false; lastMove = null; done = false; revealing = false;
  updateAnaBtn();
  mistakeCount = 0; wrongMoves = []; revealedUsed = false; repeatMoves = [];
  renderMistakeMarks();
  document.getElementById("reveal-btn").disabled = false;
  document.getElementById("next-btn").classList.remove("ready");
  document.getElementById("marker-block").hidden = true;
  const ef = document.getElementById("elo-feed");
  if (ef) { ef.hidden = true; ef.innerHTML = ""; }

  // "Schon mal falsch" als Icon links neben dem Brett; Fehler-Icon zuruecksetzen
  const warnIcon = document.getElementById("warn-icon");
  if (warnIcon) warnIcon.hidden = !(!examMode && (p.failedBefore || p.repeat));
  if (warnIcon && !warnIcon.hidden) pushMessage(tx("event.seenBefore"), "warn", "event");
  const missIconReset = document.getElementById("mistake-icon");
  if (missIconReset) { missIconReset.hidden = true; missIconReset.textContent = ""; missIconReset.title = ""; }

  document.getElementById("puzzle-rating").textContent = p.rating;
  document.getElementById("side-to-move").textContent = solverColor === "w" ? "Weiss" : "Schwarz";
  const chips = document.getElementById("theme-chips"); chips.innerHTML = "";
  chips.classList.add("blurred");
  // v163: Motive ganz verbergen; v172: im Test und in der Pruefung immer (Spoilerschutz)
  chips.classList.toggle("no-peek", sessOpt("hideMotifs") === "1" || testMode || examMode);
  // v167: Partie-Marker (fromGames, mine, found ...) stehen schon unter "Herkunft"
  const META_CHIP = new Set(["fromGames", "mine", "opponent", "found", "missed", "defensive"]);
  (p.themes || []).filter((t) => !META_CHIP.has(t)).slice(0, 5).forEach((t) => {
    const found = themeCatalog.find((x) => x.token === t || x.label === t);
    const c = document.createElement("span"); c.className = "chip"; c.textContent = found ? found.label : themeLabelDe(t); chips.appendChild(c);
  });

  timerReset(); failedPly = -1; solutionFeatures = []; mistakePatterns = []; earnedGlyph = "";
  trace = []; lastTraceRaw = 0;
  solverMovesCount = solverFirst
    ? Math.ceil(p.moves.length / 2) : Math.floor(p.moves.length / 2);

  const prompt = tx("move.prompt", { seite: solverColor === "w" ? "Weiß" : "Schwarz" });
  if (solverFirst) {
    solutionFeatures = moveFeatures(position, p.moves[0], solverColor === "w");
    awaitingUser = true; thinkGate(p); setFeedback("", null); pushMessage(prompt, null, "move"); timerGo(); traceStart();
  } else {
    awaitingUser = false; cgSet(false);
    setTimeout(() => {
      const opp = p.moves[0], cap = !!position[opp.slice(2, 4)];
      applyUci(opp); ply = 1; playMoveSound(cap, solverColor !== "w");
      solutionFeatures = moveFeatures(position, p.moves[1] || "", solverColor === "w");
      awaitingUser = true; thinkGate(p); setFeedback("", null); pushMessage(prompt, null, "move"); timerGo(); traceStart();
    }, 500);
  }
}

// ---- v163: Sitzungs-Optionen "Erst denken" und "Motive verbergen" -------------------
function sessOpt(k) { try { return localStorage.getItem("sess:" + k) || ""; } catch { return ""; } }
function setSessOpt(k, v) { try { localStorage.setItem("sess:" + k, v); } catch {} renderModeFlags(); }
let thinkTimer = null;
// v176: automatische Denkpause nach Fehlertyp "zu schnell" - 2 Puzzles, bei Wiederholung 3
const AUTO_THINK_SECS = 3;
const autoThink = { left: 0, last: null };
function noteErrorType(et) {
  if (et !== "zu_schnell" || testMode || examMode || parseInt(sessOpt("thinkFirst") || "0", 10)) return;
  const again = autoThink.left > 0 || autoThink.recent;
  autoThink.left = again ? 3 : 2;
  autoThink.recent = true;
  pushMessage(T_("Zu schnell gezogen – bei den nächsten ") + autoThink.left +
    T_(" Puzzles ist das Brett kurz gesperrt."), null, "event");
}
// Brett die ersten N Sekunden sperren (Woodpecker ausgenommen: dort zaehlt Tempo).
// Die Loesezeit laeuft dabei mit - Nachdenken gehoert zum Loesen.
function thinkGate(p) {
  clearInterval(thinkTimer);
  const frame = document.querySelector(".board-frame");
  let ov = document.getElementById("think-gate");
  if (p && p.lab) { if (ov) ov.hidden = true; cgSet(true); return; }   // Event-Labor: ohne Wartezeit
  let secs = parseInt(sessOpt("thinkFirst") || "0", 10);
  // v176: nach "zu schnell gezogen" automatisch kurz sperren (nicht in Test/Pruefung)
  let auto = false;
  if (!secs && autoThink.left > 0 && !testMode && !examMode && !wpSetId && !window.__trainerActive && p && p !== autoThink.last) {
    autoThink.left -= 1; autoThink.last = p; secs = AUTO_THINK_SECS; auto = true;
  }
  if (!secs || wpSetId || window.__trainerActive) { if (ov) ov.hidden = true; cgSet(true); return; }
  if (!ov && frame) {
    ov = document.createElement("div");
    ov.id = "think-gate"; ov.className = "think-gate";
    frame.appendChild(ov);
  }
  cgSet(false);
  let left = secs;
  const paint = () => { if (ov) { ov.hidden = false; ov.innerHTML = "<b>" + left + "</b><span>" + T_(auto ? "Kurz nachdenken" : "Erst denken") + "</span>"; } };
  paint();
  thinkTimer = setInterval(() => {
    if (puzzle !== p || done || !awaitingUser) { clearInterval(thinkTimer); if (ov) ov.hidden = true; return; }
    left -= 1;
    if (left > 0) { paint(); return; }
    clearInterval(thinkTimer);
    if (ov) ov.hidden = true;
    cgSet(true);
  }, 1000);
}
// ---- v165: Blockweise ueben (Schwaechen gezielt, nur im normalen Training) ----------
// sess:block = "" (aus) | "all" (alle Schwaechen) | <Motiv-Token>; sess:blockN = Puzzles je Block
let blockState = null;
async function blockPlan() {
  const mode = sessOpt("block");
  if (!mode) { blockState = null; return null; }
  if (blockState && blockState.mode === mode && blockState.coll === activeCollection) return blockState;
  let themes = [];
  try {
    themes = (await getJSON("/api/test/plan?" + new URLSearchParams({ collection: activeCollection,
      min_rating: 400, max_rating: 3000 }).toString())).themes || [];
  } catch {}
  let list = [];
  if (mode === "all") {
    let weak = [];
    try {
      weak = ((await getJSON("/api/utm/report?collection=" + encodeURIComponent(activeCollection)))
        .weaknesses || []).map((w) => w.label);
    } catch {}
    list = themes.filter((t) => weak.includes(t.label) || weak.includes(t.token));
    // Noch keine eingestuften Schwaechen: die 5 Motive mit der niedrigsten Elo
    if (!list.length) list = themes.slice().sort((a, b) => (a.rating || 1200) - (b.rating || 1200)).slice(0, 5);
  } else {
    list = themes.filter((t) => t.token === mode);
    if (!list.length) list = [{ token: mode, label: themeLabelDe(mode), rating: themeElo[mode] || null }];
  }
  blockState = list.length ? { mode, coll: activeCollection, list, i: 0, n: 0 } : null;
  return blockState;
}
function blockLabel() {
  if (!blockState) return "";
  const cur = blockState.list[blockState.i];
  const per = parseInt(sessOpt("blockN") || "10", 10);
  return T_("Block") + ": " + themeLabelDe(cur.token, cur.label) + " " + blockState.n + "/" + per +
    (blockState.list.length > 1 ? " · " + (blockState.i + 1) + "/" + blockState.list.length : "");
}
function renderModeFlags() {
  const box = document.getElementById("mode-flags");
  if (!box) return;
  const t = parseInt(sessOpt("thinkFirst") || "0", 10), h = sessOpt("hideMotifs") === "1";
  const bl = sessOpt("block") ? (blockLabel() || T_("Block") + ": " + (sessOpt("block") === "all" ? T_("alle Schwächen") : themeLabelDe(sessOpt("block")))) : "";
  box.innerHTML = (t ? '<span class="mf-chip" title="' + T_("Brett die ersten Sekunden gesperrt") + '">' + T_("Erst denken") + " " + t + " s</span>" : "") +
    (h ? '<span class="mf-chip">' + T_("Motive verborgen") + "</span>" : "") +
    (bl ? '<span class="mf-chip" title="' + T_("Gilt nur im Modus Manuell") + '">' + escHtml(bl) + "</span>" : "");
  box.hidden = !(t || h || bl);
}
function sessOptionsHtml() {
  const t = sessOpt("thinkFirst") || "0", h = sessOpt("hideMotifs") === "1";
  return '<div class="sess-opts"><h3 class="sub-title">' + T_("Zusatz pro Training") + "</h3>" +
    '<label class="so-row"><span><b>' + T_("Erst denken") + "</b><small>" +
    T_("Das Brett bleibt für X Sekunden gesperrt. Automatisch Aktiv bei wiederholtem zu schnell gezogen.") +
    '</small></span><select id="so-think" class="pill-select">' +
    [["0", "aus"], ["3", "3 s"], ["5", "5 s"], ["10", "10 s"], ["15", "15 s"]].map(([v, l]) =>
      '<option value="' + v + '"' + (v === t ? " selected" : "") + ">" + T_(l) + "</option>").join("") + "</select></label>" +
    '<label class="so-row"><span><b>' + T_("Motive verbergen") + "</b><small>" +
    T_("Motiv-Chips bleiben verborgen auch nicht beim Hovern.") +
    '</small></span><input type="checkbox" id="so-hide"' + (h ? " checked" : "") + "></label>" +
    blockOptionsHtml() + "</div>";
}

function blockOptionsHtml() {
  const b = sessOpt("block"), n = sessOpt("blockN") || "10";
  const mot = (themeCatalog || []).filter((t) => themeElo[t.token] != null)
    .sort((x, y) => themeElo[x.token] - themeElo[y.token]);
  return '<label class="so-row"><span><b>' + T_("Motiv Blockweise üben") + "</b><small>" +
    T_("X Puzzle am Stück aus einer Schwäche (momentane Motiv-Elo) - „Alle Schwächen“ wechselt nach X zur nächsten.") +
    '</small></span><span class="so-pair"><select id="so-block" class="pill-select">' +
    '<option value=""' + (b ? "" : " selected") + ">" + T_("aus") + "</option>" +
    '<option value="all"' + (b === "all" ? " selected" : "") + ">" + T_("alle Schwächen") + "</option>" +
    mot.map((t) => '<option value="' + escHtml(t.token) + '"' + (b === t.token ? " selected" : "") + ">" +
      escHtml(themeLabelDe(t.token, t.label)) + " (" + Math.round(themeElo[t.token]) + ")</option>").join("") +
    '</select><select id="so-blockn" class="pill-select" title="' + T_("Puzzles je Block") + '">' +
    ["5", "10", "15", "20"].map((v) => '<option value="' + v + '"' + (v === n ? " selected" : "") + ">" + v + "</option>").join("") +
    "</select></span></label>";
}

let activeCollection = "lichess";
let collectionsInited = false;
let autoMode = false;
let challengerMode = false;
let hellMode = false, perfElo = null;      // v155: Hellmode, Performance (Schnitt) fuer dessen Bereich
let utmMode = false;
let lastAutoPhase = null;
let activeTag = "";
let testMode = false, testQueue = [], testResults = [], testTotal = 20, testCurrent = null;
let testKind = "weakness", testTarget = 1500, testSkipped = [];
let examMode = false, examQueue = [], examLevel = null, examTotal = 30;
// Kennung des laufenden Tests/der Pruefung: verbindet Versuche mit dem Lauf
// (Grundlage fuer den Laufbericht GET /api/run/{runRef}).
let runRef = "";
let lastTestRef = "", lastExamRef = "";   // fuer "Bericht oeffnen" (Laufbericht)
let reviewMode = false;                  // Lernmodus "Wiederholen" (Planer)
let wpSetId = null;                      // laufender Woodpecker-Zyklus (Set-ID)
let examCorrect = 0, examMistakes = 0, examMax = 3, examSeen = 0;
let examLog = [];

const TAG_LABEL = {
  mine: "Meine Chance", opponent: "Gegner-Taktik", found: "Gefunden",
  missed: "Übersehen", defensive: "Defensive", short: "Einzügig", long: "Mehrzügig",
};

async function loadTags() {
  const wrap = document.getElementById("tag-filter-wrap");
  const sel = document.getElementById("tag-filter");
  let data;
  try { data = await getJSON("/api/tags?collection=" + encodeURIComponent(activeCollection)); }
  catch { wrap.hidden = true; return; }
  const tags = data.tags || [];
  if (!tags.length) { wrap.hidden = true; activeTag = ""; return; }
  wrap.hidden = false;
  sel.innerHTML = '<option value="">Alle Aufgaben</option>';
  tags.forEach((t) => {
    const o = document.createElement("option");
    o.value = t.tag;
    o.textContent = (TAG_LABEL[t.tag] || t.tag) + " (" + t.count + ")";
    sel.appendChild(o);
  });
  if (![...sel.options].some((o) => o.value === activeTag)) activeTag = "";
  sel.value = activeTag;
}
async function loadCollections() {
  let data;
  try { data = await getJSON("/api/collections"); } catch { return; }
  const sel = document.getElementById("collection-select");
  sel.innerHTML = "";
  const def = localStorage.getItem("defaultCollection");
  const nice = { lichess: "Lichess" };
  data.collections.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.name;
    opt.textContent = (c.name === def ? "\u2605 " : "") +
      (nice[c.name] || c.name) + " (" + c.count + ")";
    sel.appendChild(opt);
  });
  // Standard-DB nur beim ersten Laden vorwaehlen (spaetere Wechsel respektieren)
  if (!collectionsInited && def && [...sel.options].some((o) => o.value === def))
    activeCollection = def;
  collectionsInited = true;
  if (![...sel.options].some((o) => o.value === activeCollection))
    activeCollection = sel.options.length ? sel.options[0].value : "lichess";
  sel.value = activeCollection;
  updateDbDefaultBtn();
}

function updateDbDefaultBtn() {
  const btn = document.getElementById("db-default");
  if (!btn) return;
  const isDef = localStorage.getItem("defaultCollection") === activeCollection;
  btn.classList.toggle("is-default", isDef);
  btn.innerHTML = (isDef ? "\u2605 Standard" : "\u2606 Als Standard");
}

// ===== Themen-Dropdown ===================================================
async function loadThemes() {
  try { themeCatalog = (await getJSON("/api/themes")).themes; } catch { return; }
  renderThemePanel();
}

function updateThemeButton() {
  const label = document.getElementById("theme-btn-label");
  if (!selectedThemes.size) { label.textContent = "Alle Themen"; return; }
  if (selectedThemes.size === 1) {
    const t = themeCatalog.find((x) => x.token === [...selectedThemes][0]);
    label.textContent = t ? t.label : "1 Thema";
  } else label.textContent = selectedThemes.size + " Themen";
}

function renderThemePanel() {
  const panel = document.getElementById("theme-panel");
  if (!panel || !themeCatalog.length) return;
  const GROUPS = [
    ["phase", "Phasen"],
    ["motif", "Motive"],
    ["endgameType", "Endspiel-Typen"],
    ["matePattern", "Mattbilder"],
    ["special", "Weitere Aufgabenarten"],
    ["technique", "Endspiel-Technik"],
  ];
  const GROUP_ORDER = {
    phase: ["opening", "middlegame", "endgame"],
    endgameType: ["pawnEndgame", "rookEndgame", "bishopEndgame", "knightEndgame",
                  "queenEndgame", "queenRookEndgame"],
  };
  const groups = {};
  for (const t of themeCatalog) {
    const g = t.group || (t.tactic ? "motif" : "phase");
    if (!groups[g]) groups[g] = [];
    groups[g].push(t);
  }
  const frag = [];
  for (const [gk, gl] of GROUPS) {
    const items = (groups[gk] || []).slice();
    if (!items.length) continue;
    const order = GROUP_ORDER[gk];
    if (order) {
      const orderIndex = (token) => {
        const idx = order.indexOf(token);
        return idx === -1 ? order.length : idx;
      };
      items.sort((a, b) => orderIndex(a.token) - orderIndex(b.token));
    }
    frag.push('<div class="theme-group-title">' + gl + "</div>");
    for (const t of items) {
      const checked = selectedThemes.has(t.token) ? " checked" : "";
      const rank = t.correct != null ? ' <b>' + t.correct + "</b>/" + t.band : "";
      frag.push(
        '<label class="theme-opt" data-token="' + t.token + '">' +
          '<input type="checkbox"' + checked + " />" +
          '<span class="opt-label">' + escHtml(t.label) + "</span>" +
          (t.ceiling ? '<span class="opt-rank">Decke' + rank + "</span>" : "") +
        "</label>"
      );
    }
  }
  panel.innerHTML = frag.join("");
  if (window.__themePanelHook) window.__themePanelHook(); // theme_ring.js
  panel.onchange = ((e) => { // onchange statt addEventListener: wird nach jedem Versuch neu gesetzt
    const label = e.target.closest(".theme-opt");
    if (!label) return;
    const tok = label.dataset.token;
    if (e.target.checked) selectedThemes.add(tok); else selectedThemes.delete(tok);
    updateThemeButton();
    loadPuzzle();
  });
}

// ===== Doppel-Slider =====================================================
function setupRange() {
  const rMin = document.getElementById("r-min"), rMax = document.getElementById("r-max");
  const fill = document.getElementById("range-fill");
  const minLbl = document.getElementById("r-min-val"), maxLbl = document.getElementById("r-max-val");
  const lo = +rMin.min, hi = +rMin.max, gap = 50;
  function clamp(src) {
    let a = +rMin.value, b = +rMax.value;
    if (a > b - gap) {
      if (src === "min") { a = b - gap; rMin.value = a; }
      else if (src === "max") { b = a + gap; rMax.value = b; }
    }
    const p1 = ((a - lo) / (hi - lo)) * 100, p2 = ((b - lo) / (hi - lo)) * 100;
    fill.style.left = p1 + "%"; fill.style.right = (100 - p2) + "%";
    minLbl.textContent = a; maxLbl.textContent = b;
  }
  rMin.addEventListener("input", () => clamp("min"));
  rMax.addEventListener("input", () => clamp("max"));
  clamp();
}

// ===== Radar =============================================================
let shadowDays = 14;
let statsDays = 14;

async function loadRadar() {
  let data;
  try { data = await getJSON("/api/radar?days=" + shadowDays); } catch { return; }
  drawRadar(data.axes);
  const note = document.getElementById("radar-note");
  if (note) note.textContent = data.hasShadow
    ? "Heller Bereich = dein Stand " + (shadowDays === 0 ? "zu Beginn (gesamt)"
        : "vor " + (shadowDays === 1 ? "einem Tag" : shadowDays + " Tagen")) + "."
    : (shadowDays === 0 ? "Noch kein Vergleichswert - der Schatten erscheint spaeter."
        : "Noch kein Vergleichswert fuer " + shadowDays + " Tage - der Schatten erscheint spaeter.");
}

function setupRadarOverlay() {
  const ov = document.getElementById("radar-overlay");
  const btn = document.getElementById("radar-expand");
  if (!ov || !btn) return;

  async function loadLargeRadar() {
    let data;
    try { data = await getJSON("/api/radar?days=" + shadowDays); } catch { return; }
    if (data.axes) drawRadar(data.axes, "radar-large");
  }

  btn.addEventListener("click", () => {
    shadowDays = 14;
    document.querySelectorAll("#shadow-switch-lg button").forEach((b) => b.classList.toggle("on", +b.dataset.days === shadowDays));
    loadLargeRadar();
    ov.hidden = false;
  });

  document.getElementById("shadow-switch-lg")?.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    shadowDays = +b.dataset.days;
    document.querySelectorAll("#shadow-switch-lg button").forEach((x) => x.classList.toggle("on", x === b));
    loadLargeRadar();
  });
  document.getElementById("radar-close").addEventListener("click", () => { ov.hidden = true; });
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.hidden = true; });
}

function setupShadowSwitch() {
  const box = document.getElementById("shadow-switch");
  if (!box) return;
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    shadowDays = +b.dataset.days;
    [...box.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
    loadRadar();
  });
}

function drawRadar(axes, into) {
  const box = document.getElementById(into || "radar");
  const vals = axes.map((a) => a.performance).filter((v) => v != null)
    .concat(axes.map((a) => a.past).filter((v) => v != null));
  if (!vals.length) {
    box.innerHTML = '<p class="radar-empty">Loese Puzzles verschiedener Motive, dann erscheint hier deine Elo pro Motiv.</p>';
    return;
  }
  let lo = Math.floor((Math.min(...vals) - 100) / 50) * 50;
  let hi = Math.ceil((Math.max(...vals) + 100) / 50) * 50;
  if (hi <= lo) hi = lo + 200;

  // v167: Mini-Ansicht enger zugeschnitten (weniger Leerraum -> groessere Schrift),
  // Platz links/rechts fuer lange Namen wie "Grundreihenmatt"
  const mini = !into;
  const W = into ? 960 : 540, H = into ? 800 : 390;
  const cx = W / 2, cy = H / 2 + (mini ? 4 : 6), R = into ? 280 : 122, n = axes.length, rings = 4;
  const fsRing = mini ? ' style="font-size:11.5px"' : "";
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i, rr) => [cx + rr * Math.cos(ang(i)), cy + rr * Math.sin(ang(i))];
  let svg = `<svg viewBox="0 0 ${W} ${H}">`;

  for (let r = 1; r <= rings; r++) {
    const rr = (R * r) / rings;
    const poly = axes.map((_, i) => pt(i, rr).join(",")).join(" ");
    svg += `<polygon class="radar-grid" points="${poly}"/>`;
    const val = Math.round(lo + ((hi - lo) * r) / rings);
    if (mini && r % 2) continue;   // v167: in der Mini-Ansicht nur jeder zweite Ring beschriftet
    svg += `<text class="radar-ring-label" x="${cx + 4}" y="${cy - rr - 3}"${fsRing} ` +
           `paint-order="stroke" stroke="var(--panel, #161a20)" stroke-width="3">${val}</text>`;
  }
  axes.forEach((_, i) => { const [x, y] = pt(i, R); svg += `<line class="radar-spoke" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`; });

  // Schatten: Stand von vor N Tagen
  if (axes.some((a) => a.past != null)) {
    const shadow = axes.map((a, i) => {
      const v = a.past == null ? (a.performance == null ? lo : a.performance) : a.past;
      const frac = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
      return pt(i, R * frac).join(",");
    }).join(" ");
    svg += `<polygon class="radar-shadow" points="${shadow}"/>`;
  }

  const area = axes.map((a, i) => {
    const v = a.performance == null ? lo : a.performance;
    const frac = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    return pt(i, R * frac).join(",");
  }).join(" ");
  svg += `<polygon class="radar-area" points="${area}"/>`;
  axes.forEach((a, i) => {
    if (a.performance == null) return;
    const frac = Math.max(0, Math.min(1, (a.performance - lo) / (hi - lo)));
    const [x, y] = pt(i, R * frac);
    const dotR = into ? 5 : 2.5;
    const tc = tierColor(a.performance);
    svg += `<circle cx="${x}" cy="${y}" r="${dotR}" fill="${tc}"/>`;
  });
  axes.forEach((a, i) => {
    const [x, y] = pt(i, R + 24);
    const angle = ang(i);
    const anchor = Math.abs(x - cx) < 10 ? "middle" : x < cx ? "end" : "start";
    const tc = tierColor(a.performance);
    let t = `<text class="radar-axis-label" x="${x}" y="${y + 3}" text-anchor="${anchor}" ` +
            `data-token="${a.token}" fill="${tc}" style="cursor:pointer${mini ? ";font-size:15px" : ""}">` +
            `<tspan x="${x}">${escHtml(a.label)}</tspan>`;
    if (a.delta != null && a.delta !== 0) {
      if (mini) {
        // v167: Delta direkt unter dem Namen, gleiche Ausrichtung, gut lesbar
        t += `<tspan x="${x}" dy="15" fill="${a.delta > 0 ? "#63b57e" : "#d1685f"}" ` +
             `style="font-size:12px;font-family:'JetBrains Mono',monospace">${a.delta > 0 ? "+" : "\u2212"}${Math.abs(a.delta)}</tspan>`;
      } else {
        const dOff = 30;
        const dx = Math.round(Math.cos(angle) * dOff);
        const dy = Math.round(Math.sin(angle) * dOff);
        t += `<tspan x="${x + dx}" dy="${dy < 0 ? dy - 4 : dy + 16}" fill="${a.delta > 0 ? "#63b57e" : "#d1685f"}" ` +
             `font-size="16">${a.delta > 0 ? "+" : ""}${a.delta}</tspan>`;
      }
    }
    svg += t + `</text>`;
  });
  svg += `</svg>`;
  box.innerHTML = svg;
}

// ===== Statistik / Ledger ================================================
function renderEloFeed(changes, correct) {
  if (correct) sessionStreak++; else sessionStreak = 0;
  if (correct && tauntArmed) { tauntArmed = false; setTimeout(() => showEmote(null, "shock"), 450); }
  renderPulseIfVisible();
  const box = document.getElementById("elo-feed");
  if (box) { box.innerHTML = ""; box.hidden = true; }   // nicht mehr unter dem Brett
  if (!changes || !changes.length) return;
  // v167: Partie-Marker nicht als Elo zeigen, Kuerzel uebersetzen
  const META_FEED = new Set(["fromGames", "mine", "opponent", "found", "missed", "defensive", "short", "long", "oneMove", "veryLong"]);
  const shown = changes.filter((c) => !(c.kind === "tag" && META_FEED.has(c.key)));
  if (!shown.length) return;
  const line = shown.slice(0, 8)
    .map((c) => (c.label && c.label !== c.key ? c.label : themeLabelDe(c.key, c.label)) + " " + (c.delta >= 0 ? "+" : "") + c.delta).join(", ") + " Elo";
  pushMessage(tx(correct ? "result.eloOk" : "result.eloBad", { elo: line.replace(/ Elo$/, "") }), correct ? "good" : "bad", "result");
}

function attemptKind() {
  if (examMode) return "exam";
  if (testMode) return "test";
  if (puzzle && (puzzle.repeat || puzzle.autoPhase === "repeat")) return "repeat";
  return "new";
}
// Laufender Versuch: "Naechstes Puzzle" wartet darauf, damit Woodpecker/Planer
// den Versuch schon kennen, wenn das naechste Puzzle geholt wird.
let attemptInFlight = Promise.resolve();
function sendAttempt(id, correct, forcedType) {
  const p = sendAttemptNow(id, correct, forcedType);
  attemptInFlight = p.catch(() => {});
  return p;
}
async function sendAttemptNow(id, correct, forcedType) {
  if (puzzle && puzzle.lab) {                           // Event-Labor: nichts speichern
    pushMessage("Labor-Puzzle – nicht gewertet.", "info", "event", true);
    return;
  }
  let res = null;
  const kindNow = forcedType || attemptKind();          // v166: fuer das Ereignis unten
  try {
    const timing = timerResult();
    // A1/F2: mit Kennung senden; klappt es nicht, wartet der Versuch (pt_core.js)
    res = await window.PT.sendAttempt({
        puzzle_id: id, correct,
        mistakes: mistakeCount,
        wrongMoves: wrongMoves.join(" "),
        revealed: revealedUsed,
        ms: timing.ms,
        timeStatus: timing.timeStatus,
        timeOverLimit: timing.timeOverLimit,
        attemptType: forcedType || attemptKind(),
        runRef: ["test", "exam"].includes(forcedType || attemptKind()) ? runRef
          : (puzzle && puzzle.woodpecker ? puzzle.woodpecker.runRef : ""),
        primaryTheme: testMode && testCurrent ? testCurrent.token : "",
        features: [...solutionFeatures, ...mistakePatterns].join(" "),
        failedPly: failedPly,
        glyph: earnedGlyph,
        trace: JSON.stringify(trace),
        side: solverColor || "",
        solverMoves: solverMovesCount,
        captureVersion: CAPTURE_VERSION,
    });
  } catch (e) { console.warn("[attempt]", e); }
  renderEloFeed(res && res.changes, correct);
  if (res && res.review) reviewFeed(res.review);
  if (res && res.errorType) noteErrorType(res.errorType);
  else if (correct && autoThink.left === 0) autoThink.recent = false;
  // v166: Coach-Text / Fehlerprofil (fehler_ui.js) hoeren hier zu
  try {
    window.dispatchEvent(new CustomEvent("pt:attempt", { detail: {
      attemptId: res && res.attemptId, puzzleId: id, correct: !!correct, kind: kindNow,
      errorType: res && res.errorType, errorLabel: res && res.errorLabel } }));
  } catch (_) { /* aeltere Browser */ }
  refreshReviewDue();
  // B1: Kopfzeile sofort, Reiter-Inhalte erst wenn der Reiter sichtbar ist
  loadThemes(); loadLevels(); loadTelemetry();
  whenShown("overview", loadStats, loadMiniCharts);
  whenShown("analyse", loadRadar);
  whenShown(["analyse", "overview"], refreshMistakes); // Raenge/Stufen koennen sich geaendert haben
}
// ---- B1: Laden erst, wenn ein Reiter sichtbar ist --------------------------------
function tabShown(tab) {
  const el = document.querySelector('.tab-content[data-tab="' + tab + '"]');
  return !!(el && !el.hidden && el.getClientRects().length);
}
const pendingByTab = {};
function whenShown(tabs, ...fns) {
  const list = Array.isArray(tabs) ? tabs : [tabs];
  if (list.some(tabShown)) { fns.forEach((fn) => fn()); return; }
  list.forEach((t) => { pendingByTab[t] = pendingByTab[t] || new Set(); fns.forEach((fn) => pendingByTab[t].add(fn)); });
  watchTabs();
}
function deferTo(tab, fn) { whenShown(tab, fn); return null; }
let tabWatch = null;
function flushTabs() {
  const run = new Set();
  Object.keys(pendingByTab).forEach((t) => {
    if (!pendingByTab[t].size || !tabShown(t)) return;
    pendingByTab[t].forEach((fn) => run.add(fn));
    pendingByTab[t].clear();
  });
  if (run.size) Object.keys(pendingByTab).forEach((t) => run.forEach((fn) => pendingByTab[t].delete(fn)));
  run.forEach((fn) => { try { fn(); } catch (e) { console.warn("[whenShown]", e); } });
}
function watchTabs() {
  if (tabWatch) return;
  tabWatch = new MutationObserver(flushTabs);
  document.querySelectorAll(".tab-content").forEach((el) =>
    tabWatch.observe(el, { attributes: true, attributeFilter: ["hidden", "class", "style"] }));
  const col = document.getElementById("analysis-col");
  if (col) tabWatch.observe(col, { attributes: true, attributeFilter: ["hidden", "class", "style"] });
  tabWatch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

async function loadStats() {
  let data;
  try { data = await getJSON("/api/stats?days=" + statsDays); } catch { return; }
  const o = data.overall;
  const scope = statsDays === 1 ? "heute" : (statsDays === 0 ? "gesamt" : statsDays + " Tage");
  document.getElementById("overall").textContent =
    o.n ? Math.round(o.accuracy * 100) + "% . " + o.n + " Versuche (" + scope + ")"
        : "keine Daten (" + scope + ")";
  if (statsDays === 1) loadToday(); else document.getElementById("today-summary").hidden = true;
  const ledger = document.getElementById("ledger");
  if (!data.themes.length) {
    ledger.innerHTML = '<p class="ledger-empty">Loese ein paar Puzzles, dann erscheinen hier deine schwaechsten Motive.</p>';
    return;
  }
  const mkRow = (t) => {
    const pct = Math.round(t.accuracy * 100);
    return '<tr><td><div class="lt-theme">' + escHtml(t.label || t.theme) + '</div>' +
      '<div class="lt-bar"><div class="lt-bar-fill" style="width:' + pct + '%;background:' + barColor(pct) + '"></div></div></td>' +
      '<td class="num lt-elo">' + (t.elo != null
        ? '<i style="background:' + tierColor(t.elo) + '"></i>' + t.elo : "-") + '</td>' +
      '<td class="num">' + pct + '%</td><td class="num">' + t.correct + '/' + t.n + '</td></tr>';
  };
  renderQuests(data.themes);
  const head = '<table class="ledger-table"><thead><tr><th>Motiv</th><th class="num">Elo</th>' +
    '<th class="num">Quote</th><th class="num">Richtig</th></tr></thead><tbody>';
  ledger.innerHTML = head + data.themes.slice(0, 5).map(mkRow).join("") + "</tbody></table>";

  const rest = document.getElementById("ledger-rest");
  const btn = document.getElementById("ledger-toggle");
  const others = data.themes.slice(5);
  if (rest) rest.innerHTML = others.length ? head + others.map(mkRow).join("") + "</tbody></table>" : "";
  if (btn) {
    btn.hidden = others.length === 0;
    btn.dataset.total = data.themes.length;
    btn.textContent = rest && !rest.hidden ? "Weniger" : "Alle " + data.themes.length;
  }
}
let sessionStreak = 0;
function showToast(text, kind) {
  const host = document.getElementById("toast-host");
  if (!host) return;
  const t = document.createElement("div");
  t.className = "toast" + (kind ? " toast-" + kind : "");
  t.textContent = String(text).replace(/<[^>]*>/g, "");
  host.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 3200);
}
async function renderPulse() {
  const host = document.getElementById("status-pulse");
  if (!host) return;
  const chip = (label, val, extra) =>
    '<span class="pulse-chip"><span class="pulse-label">' + label + '</span>' +
    '<span class="pulse-val' + (extra ? " " + extra : "") + '">' + val + "</span></span>";
  let d;
  try { d = await getJSON("/api/today"); } catch { host.innerHTML = ""; return; }
  if (!d || !d.n) { host.innerHTML = chip("Heute", "0") + chip("Streak", sessionStreak); return; }
  const acc = d.accuracy;
  const band = acc >= 0.6 && acc <= 0.8 ? "band-ok" : (acc < 0.6 ? "band-hard" : "band-easy");
  const bandTxt = acc >= 0.6 && acc <= 0.8 ? "im Zielband" : (acc < 0.6 ? "zu schwer" : "zu leicht");
  host.innerHTML =
    chip("Heute", d.correct + "/" + d.n) +
    chip("Quote", Math.round(acc * 100) + "%") +
    chip("Streak", sessionStreak) +
    chip("Elo", (d.eloGain >= 0 ? "+" : "") + d.eloGain, d.eloGain >= 0 ? "up" : "down") +
    '<span class="pulse-chip"><span class="pulse-dot ' + band + '"></span>' + bandTxt + "</span>";
}
function renderPulseIfVisible() {
  const stc = document.querySelector('.tab-content[data-tab="status"]');
  if (stc && !stc.hidden) renderPulse();
}
function setFeedback(text, kind) {
  if (text !== tx("status.loading")) hideLoader();   // v172: Lade-Springer nie haengen lassen
  if (!feedbackEl) return;                       // Element entfernt: Text steht in den Nachrichten
  feedbackEl.textContent = text;
  feedbackEl.className = "feedback" + (kind ? " " + kind : "");
}

// ===== Init ==============================================================
// ===== Test: jedes Motiv einmal =========================================
function updateExtraRows() {
  const t = document.getElementById("test-bar"), e = document.getElementById("exam-bar");
  let extra = 0;   // repeat-warn liegt jetzt als Overlay ueberm Brett -> keine Zeilenhoehe
  if (t && !t.hidden) extra += 42;
  if (e && !e.hidden) extra += 42;
  document.documentElement.style.setProperty("--board-extra", extra + "px");
}

// Waehrend eines Testlaufs oder einer Pruefung darf nicht uebersprungen werden -
// sonst waere der Lauf nicht vergleichbar bzw. die Pruefung zu leicht. Gilt fuer
// die gesamte Dauer, erst nach Abschluss oder Abbruch ist der Knopf wieder frei.
function updateNextLock() {
  const b = document.getElementById("next-btn");
  if (!b) return;
  const locked = !!(testMode || examMode);
  b.disabled = locked;
  b.classList.toggle("locked", locked);
  b.title = locked ? "In Test/Pruefung nicht verfuegbar - kein Ueberspringen" : "";
  updateAnaBtn();
}

function updateTestBar() {
  const bar = document.getElementById("test-bar");
  bar.hidden = !testMode;
  updateExtraRows();
  updateNextLock();
  if (!testMode) return;
  const doneN = testResults.length;
  document.getElementById("test-progress").textContent =
    (testKind === "allround" ? "Allround " + testTarget : "Schwaechen-Test") +
    " . " + Math.min(doneN + 1, testTotal) + "/" + testTotal;   // Motiv bleibt verborgen
  document.getElementById("test-fill").style.width =
    (testTotal ? (doneN / testTotal) * 100 : 0) + "%";
}

// Tempo-Norm (Median-ms je Ratingband) fuer das Urteil in Test und Pruefung.
// Erst ab 30 eigenen Messungen belastbar, sonst bleibt es beim Laufmedian.
let speedNorm = null;
async function loadSpeedNorm() {
  try {
    const n = await getJSON("/api/speed-norm");
    speedNorm = n && n.n >= 30 ? n : null;
  } catch { speedNorm = null; }
}
function relSpeedOf(items, msList, allMs) {
  return speedNorm ? relSpeedNorm(items, speedNorm) : relSpeedFrom(msList, allMs);
}
function speedBasisText(where) {
  return speedNorm ? "Tempo gegen deine Norm bei gleicher Schwierigkeit"
                   : "Tempo relativ zum Median " + where;
}

async function startTest(kind, target) {
  loadSpeedNorm();
  testKind = kind || "weakness";
  testTarget = target || 1500;
  const p = new URLSearchParams({ collection: activeCollection,
                                  min_rating: 400, max_rating: 3000 });   // Slider zaehlt hier nicht
  setFeedback(tx("status.testPrep"), null);
  testMode = true; coverChips(); showLoader(); testMode = false;   // v172: alte Motive nicht zeigen, Springer waehrend der Planung
  let data;
  try { data = await getJSON("/api/test/plan?" + p.toString()); }
  catch { setFeedback(tx("status.offline"), "bad"); return; }
  let themes = data.themes || [];
  if (!themes.length) { setFeedback(tx("status.noThemes"), "bad"); return; }

  if (testKind === "weakness") {
    themes = themes.slice().sort((a, b) => (a.rating || 1200) - (b.rating || 1200));
  } else {
    themes = themes.slice().sort(() => Math.random() - 0.5);
  }
  // auf feste Laenge bringen (Motive ggf. mehrfach)
  const queue = [];
  while (queue.length < testTotal) queue.push(themes[queue.length % themes.length]);

  runRef = "test:" + new Date().toISOString();
  lastTestRef = runRef;
  testMode = true; testQueue = queue; testResults = []; testSkipped = []; testCurrent = null;
  document.getElementById("test-overlay").hidden = true;
  document.getElementById("test-chooser").hidden = true;
  updateTestBar();
  loadPuzzle();
}

function abortTest(showResult) {
  testMode = false; testQueue = []; testCurrent = null;
  document.getElementById("test-bar").hidden = true;
  updateExtraRows();
  updateNextLock();                     // Sperre wieder aufheben
  if (showResult && testResults.length) renderTestResult();
}

function finishTest() { abortTest(true); loadLevels(); }

   // Staerke der Daempfung zur Vor-Elo (in "virtuellen Partien")

function renderTestResult() {
  // je Motiv zusammenfassen (mehrere Aufgaben moeglich)
  const byTheme = {};
  testResults.forEach((r) => {
    const e = byTheme[r.token] || (byTheme[r.token] =
      { token: r.token, label: r.label, n: 0, ok: 0, before: r.before, puzzles: [], ms: [], items: [] });
    e.n += 1; e.ok += r.correct ? 1 : 0;
    e.puzzles.push({ rating: r.rating, correct: r.correct });
    e.items.push({ rating: r.rating, ms: r.ms, moves: r.moves });
    if (r.ms) e.ms.push(r.ms);
  });
  const allMs = testResults.map((r) => r.ms).filter(Boolean);
  const rows = Object.values(byTheme).map((e) => {
    const perf = runPerformance(e.puzzles, e.before);
    const acc = e.n ? e.ok / e.n : 0;
    const rel = relSpeedOf(e.items, e.ms, allMs);
    return { token: e.token, label: e.label, n: e.n, ok: e.ok,
             before: e.before, puzzles: e.puzzles,
             correct: e.ok, total: e.n, accuracy: acc, relSpeed: rel,
             verdict: verdictFor(acc, rel).label,
             elo: perf.elo, ci: perf.ci, reliable: perf.reliable,
             delta: e.before != null ? perf.elo - e.before : null };
  });
  if (!rows.length) return;

  const ok = testResults.filter((r) => r.correct).length;
  const best = rows.reduce((a, b) => (b.elo > a.elo ? b : a), rows[0]);
  const avg = Math.round(rows.reduce((s, r) => s + r.elo, 0) / rows.length);

  const quota = Math.round((ok / testResults.length) * 100);
  const gains = rows.filter((r) => r.delta != null);
  const up = gains.filter((r) => r.delta > 0).length;
  document.getElementById("test-summary").innerHTML =
    "<b>" + (testKind === "allround" ? "Allround-Test auf " + testTarget + " Elo" : "Schwaechen-Test") +
    "</b>" +
    (testSkipped.length ? " <span style='color:var(--muted)'>. " + testSkipped.length +
      " Motive uebersprungen</span>" : "") +
    '<div class="result-grid">' +
      '<div class="result-card good"><div class="rc-label">Geloest</div><div class="rc-value">' +
        ok + "/" + testResults.length + "</div></div>" +
      '<div class="result-card"><div class="rc-label">Quote</div><div class="rc-value">' +
        quota + "%</div></div>" +
      '<div class="result-card"><div class="rc-label">Schnitt Lauf</div><div class="rc-value">' +
        avg + "</div></div>" +
      (gains.length
        ? '<div class="result-card ' + (up >= gains.length / 2 ? "good" : "bad") +
          '"><div class="rc-label">Verbessert</div><div class="rc-value">' + up + "/" +
          gains.length + "</div></div>"
        : "") +
    "</div>" +
    // Platz fuer den Vergleich mit dem vorigen Lauf (fuellt compareWithLastRun).
    // Vorher stand hier "+ compareWithLastRun(avg)" -> "[object Promise]" im Ergebnis.
    '<div id="test-compare" class="gen-hint"></div>';

  // absolute Elo-Skala, damit Laeufe vergleichbar sind
  const lo = 600, hi = 2600;
  const scale = TIERS.length
    ? '<div class="tscale">' + TIERS.map((t) => '<span style="background:' + t.color + '"></span>').join("") +
      '</div><div class="tscale-labels"><span>' + lo + "</span><span>" + hi + "</span></div>"
    : "";

  const chart = [...rows].sort((a, b) => b.elo - a.elo).map((r) => {
    const pct = Math.max(3, Math.min(100, Math.round(((r.elo - lo) / (hi - lo)) * 100)));
    const isBest = r.token === best.token;
    const col = tierColor(r.elo);
    const d = r.delta != null
      ? ' <span style="color:' + (r.delta >= 0 ? "var(--good)" : "var(--bad)") + '">' +
        (r.delta >= 0 ? "+" : "") + r.delta + "</span>" : "";
    return '<div class="trow' + (isBest ? " best" : "") + '">' +
      '<span class="tname">' + (isBest ? '<span class="tcrown">&#128081;</span>' : "") + escHtml(r.label) +
      ' <b style="color:' + col + ';font-weight:500;font-size:11px">' + tierName(r.elo) + "</b></span>" +
      '<span class="televo">' + (r.before != null ? '<span style="color:var(--muted)">' + r.before + " &rarr; </span>" : "") +
      '<span style="color:' + col + '">' + r.elo + "</span>" +
      '<span class="tci"> &plusmn;' + r.ci + "</span>" + d +
      (r.reliable ? "" : ' <span class="tlow" title="wenige Aufgaben - grobe Schaetzung">~</span>') +
      "</span>" +
      '<span class="tbar"><span style="width:' + pct + "%;background:" + col + '"></span></span></div>';
  }).join("");
  document.getElementById("test-chart").innerHTML = scale + '<div class="tchart">' + chart + "</div>";

  const led = [...rows].sort((a, b) => a.elo - b.elo).map((r) =>
    '<tr><td><div class="lt-theme">' + escHtml(r.label) + "</div></td>" +
    '<td class="num">' + (r.before != null ? r.before : "-") + "</td>" +
    '<td class="num lt-elo"><i style="background:' + tierColor(r.elo) + '"></i>' + r.elo +
      '<span class="tci"> &plusmn;' + r.ci + "</span></td>" +
    '<td class="num">' + r.ok + "/" + r.n + "</td>" +
    "<td>" + verdictChip(r.accuracy, r.relSpeed) + "</td></tr>").join("");
  document.getElementById("test-ledger").innerHTML =
    '<h2 class="panel-title" style="margin-top:8px">Motive in diesem Lauf</h2>' +
    '<table class="ledger-table"><thead><tr><th>Motiv</th><th class="num">Bestand</th>' +
    '<th class="num">Dieser Lauf</th><th class="num">Richtig</th>' +
    "<th>Einordnung</th></tr></thead><tbody>" +
    led + "</tbody></table>" +
    '<p class="gen-hint">Einordnung aus Trefferquote (ab ' + Math.round(VERDICT_ACC * 100) +
    ' % gilt ein Motiv als sicher) und ' + speedBasisText("dieses Laufs") + ' \u2013 ' +
    "dieselben vier Felder wie in der Mastery-Matrix.</p>";

  // Erst den vorigen Lauf zum Vergleich holen, dann diesen speichern - sonst
  // vergleicht sich der Lauf mit sich selbst.
  compareWithLastRun(avg).finally(() =>
    fetch("/api/test/run", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: testKind, target: testKind === "allround" ? testTarget : null,
                             results: rows, runRef }) }).catch(() => {}));

  document.getElementById("test-overlay").hidden = false;
}

async function compareWithLastRun(avg) {
  const el = document.getElementById("test-compare");
  if (!el) return;
  let d;
  try { d = await getJSON("/api/test/runs?limit=5"); } catch { return; }
  const prev = (d.runs || []).find((r) => r.kind === testKind && r.avgElo != null &&
    (testKind !== "allround" || r.target === testTarget));
  if (!prev) { el.innerHTML = "Erster Lauf dieser Art - ab dem naechsten siehst du hier den Vergleich."; return; }
  const diff = avg - prev.avgElo;
  const when = new Date(prev.ts).toLocaleDateString("de-DE");
  el.innerHTML = "Letzter Lauf am " + when + ": <b>" + prev.avgElo + "</b> Elo . Veraenderung " +
    "<b style='color:" + (diff >= 0 ? "var(--good)" : "var(--bad)") + "'>" +
    (diff >= 0 ? "+" : "") + diff + "</b>";
}

// ===== Pruefung ==========================================================
function updateExamBar() {
  const bar = document.getElementById("exam-bar");
  if (!bar) return;
  bar.hidden = !examMode;
  updateExtraRows();
  updateNextLock();
  if (!examMode) return;
  document.getElementById("exam-progress").textContent =
    "Pruefung " + examLevel + " . Aufgabe " + Math.min(examSeen + 1, examTotal) + "/" + examTotal;
  document.getElementById("exam-fill").style.width = (examSeen / examTotal) * 100 + "%";
  const hearts = document.getElementById("exam-lives");
  const left = Math.max(0, examMax + 1 - examMistakes);
  hearts.innerHTML = Array.from({ length: examMax + 1 },
    (_, i) => '<span class="life' + (i < left ? "" : " lost") + '">&#9679;</span>').join("");
}

// Vorschau-Schalter "pruefhart" (27.12.2026): Pruefung mit Puzzles von der Stufe bis 2 x Band darueber
function examHart() { try { return localStorage.getItem("ui.vorschau.pruefhart") === "1"; } catch (_) { return false; } }
async function startExam(level) {
  loadSpeedNorm();
  let data;
  try {
    const r = await fetch("/api/exam/puzzles?level=" + level +
                          "&collection=" + encodeURIComponent(activeCollection) + (examHart() ? "&hart=1" : ""));
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      window.PT.alert(d.detail || "Pruefung konnte nicht gestartet werden.");
      return;
    }
    data = await r.json();
  } catch { window.PT.alert("Server nicht erreichbar."); return; }

  runRef = "exam:" + new Date().toISOString();
  lastExamRef = runRef;
  examMode = true; examLevel = level; examQueue = data.puzzles.slice();
  examTotal = Math.min(data.total, examQueue.length);
  examMax = data.maxMistakes; examCorrect = 0; examMistakes = 0; examSeen = 0; examLog = [];
  testMode = false; autoMode = false; challengerMode = false; utmMode = false; hellMode = false; wpSetId = null; setReviewMode(false);
  const ba = document.getElementById("brand-auto");
  if (ba) ba.hidden = true;
  ["auto-mode", "challenger-mode", "utm-mode"].forEach((id) => {
    const cb = document.getElementById(id); if (cb) cb.checked = false;
  });
  document.getElementById("exam-overlay").hidden = true;
  document.getElementById("auto-status").hidden = true;
  document.getElementById("test-bar").hidden = true;
  updateExamBar();
  loadPuzzle();
}

async function finishExam(completed) {
  const passed = completed && examMistakes <= examMax;
  examMode = false;
  document.getElementById("exam-bar").hidden = true;
  updateNextLock();
  try {
    await fetch("/api/exam/result", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ level: examLevel, correct: examCorrect,
                             mistakes: examMistakes, total: examSeen, passed, runRef }) });
  } catch {}
  const box = document.getElementById("exam-result");

  // Auswertung: Motive, an denen es gescheitert ist. Nur echte Motive (keine Phasen,
  // Endspiel-Typen oder Etiketten wie "short"/"advantage") und mit deutschem Namen.
  const NO_MOTIF = new Set(["phase", "endgameType", "technique"]);
  const motifOf = (t) => themeCatalog.find((c) => c.token === t && !NO_MOTIF.has(c.group));
  const perTheme = {};
  examLog.forEach((e) => {
    (e.themes || []).filter(motifOf).forEach((t) => {
      const x = perTheme[t] || (perTheme[t] = { theme: motifOf(t).label, n: 0, ok: 0, ms: [], items: [] });
      // v161: Zeit bis "Loesung zeigen" ist kein Loesetempo -> nicht ins Tempo
      if (!e.revealed) x.items.push({ rating: e.rating, ms: e.ms, moves: e.moves });
      x.n += 1; x.ok += e.correct ? 1 : 0;
      if (e.ms && !e.revealed) x.ms.push(e.ms);
    });
  });
  const examAllMs = examLog.filter((e) => !e.revealed).map((e) => e.ms).filter(Boolean);
  const graded = Object.values(perTheme)
    .filter((x) => x.n >= 2)
    .map((x) => ({ ...x, accuracy: x.ok / x.n, relSpeed: relSpeedOf(x.items, x.ms, examAllMs) }))
    .sort((a, b) => a.accuracy - b.accuracy);
  // v161: alle Motive der verpassten Aufgaben (auch mit nur 1 Aufgabe), meiste Fehler zuerst
  const weak = Object.values(perTheme).filter((x) => x.ok < x.n)
    .sort((a, b) => (b.n - b.ok) - (a.n - a.ok) || a.ok / a.n - b.ok / b.n).slice(0, 6);
  const missed = examLog.filter((e) => !e.correct);
  const quota = examSeen ? Math.round((examCorrect / examSeen) * 100) : 0;

  box.innerHTML =
    '<div class="exam-verdict ' + (passed ? "pass" : "fail") + '">' +
    (passed ? "Bestanden" : "Nicht bestanden") + "</div>" +
    '<p class="modal-note">Stufe ' + examLevel + " Elo . " +
    (passed ? "Die n\u00e4chste Stufe ist jetzt frei."
            : "Ab dem " + (examMax + 1) + ". Fehler ist Schluss - du kannst sofort wiederholen.") +
    "</p>" +
    '<div class="result-grid">' +
      '<div class="result-card good"><div class="rc-label">Richtig</div><div class="rc-value">' +
        examCorrect + "</div></div>" +
      '<div class="result-card bad"><div class="rc-label">Fehler</div><div class="rc-value">' +
        examMistakes + "/" + (examMax + 1) + "</div></div>" +
      '<div class="result-card"><div class="rc-label">Quote</div><div class="rc-value">' +
        quota + "%</div></div>" +
      '<div class="result-card"><div class="rc-label">Aufgaben</div><div class="rc-value">' +
        examSeen + "/" + examTotal + "</div></div>" +
    "</div>" +
    (weak.length
      ? '<h3 class="sub-title">Daran ist es gescheitert</h3><ul class="miss-list">' +
        weak.map((w) => "<li><span>" + w.theme + "</span><span class='mono'>" +
          w.ok + "/" + w.n + "</span></li>").join("") + "</ul>"
      : "") +
    (graded.length
      ? '<h3 class="sub-title">Einordnung je Motiv</h3>' +
        '<table class="ledger-table"><thead><tr><th>Motiv</th><th class="num">Richtig</th>' +
        "<th>Einordnung</th></tr></thead><tbody>" +
        graded.map((g) => "<tr><td>" + g.theme + '</td><td class="num">' + g.ok + "/" + g.n +
          "</td><td>" + verdictChip(g.accuracy, g.relSpeed) + "</td></tr>").join("") +
        "</tbody></table>" +
        '<p class="gen-hint">Trefferquote x ' + speedBasisText("dieser Pr\u00fcfung") + ' \u2013 ' +
        "dieselben vier Felder wie in der Mastery-Matrix. Ab 2 Aufgaben je Motiv.</p>"
      : "") +
    (missed.length
      ? '<h3 class="sub-title">Verpasste Aufgaben</h3><ul class="miss-list">' +
        missed.slice(0, 8).map((m) =>
          "<li>" + (isLichessId(m.id)
            ? "<a href='https://lichess.org/training/" + m.id + "' target='_blank' rel='noopener'>" +
              m.id + "</a>"
            : escHtml(String(m.id))) +
          " " + redoBtn(m.id) + "<span class='mono'>" + m.rating + (m.revealed ? " \u00b7 L\u00f6sung angesehen" : "") +
          "</span></li>").join("") + "</ul>"
      : "") +
    '<p class="gen-hint">Pr\u00fcfungen z\u00e4hlen nicht in deine Elo \u2013 nur bestanden oder nicht.</p>';
  box.hidden = false;
  document.getElementById("exam-overlay").hidden = false;
  loadExamStatus();
  // v172: kein neues Puzzle im Hintergrund laden - "Naechstes Puzzle" macht weiter
}

async function loadExamStatus() {
  let d;
  try { d = await getJSON("/api/exam/status"); } catch { return; }
  const box = document.getElementById("exam-levels");
  if (!box) return;
  box.innerHTML = (d.levels || []).map((l) => {
    const state = l.passed ? "passed" : (l.unlocked ? "open" : "locked");
    const label = l.passed ? "bestanden" : (l.unlocked ? "verf\u00fcgbar" : "gesperrt");
    return '<div class="exam-level ' + state + '">' +
      '<span class="exam-lvl-name">' + l.level + " Elo</span>" +
      '<span class="exam-lvl-state">' + label + (l.tries ? " . " + l.tries + " Versuche" : "") + "</span>" +
      (l.unlocked && !l.passed
        ? '<button class="primary-btn small" data-level="' + l.level + '">Starten</button>'
        : (l.passed ? '<button class="ghost-btn small" data-level="' + l.level + '">Nochmal</button>'
                    : '<span class="exam-lock">&#128274;</span>')) +
      "</div>";
  }).join("") +
  '<p class="gen-hint">' + d.total + " Aufgaben, Puzzles " +
  (examHart() ? "von der Stufe bis " + 2 * d.band + " Elo dar\u00fcber" : "auf Stufe \u00b1 " + d.band + " Elo") +
  ". Ab dem " + (d.maxMistakes + 1) + ". Fehler durchgefallen. " +
  "\u201eL\u00f6sung zeigen\u201c ist erlaubt, z\u00e4hlt aber als Fehler. Pr\u00fcfungen flie\u00dfen nicht in deine Elo ein.</p>";
  box.querySelectorAll("button[data-level]").forEach((b) =>
    b.addEventListener("click", () => startExam(+b.dataset.level)));
}

let TIERS = [];

function tierColor(elo) {
  if (elo == null || !TIERS.length) return "var(--muted)";
  let c = TIERS[0].color;
  TIERS.forEach((t) => { if (elo >= t.min) c = t.color; });
  return c;
}
function tierName(elo) {
  if (elo == null || !TIERS.length) return "-";
  let n = TIERS[0].name;
  TIERS.forEach((t) => { if (elo >= t.min) n = t.name; });
  return n;
}

async function loadLevels() {
  let d, ranks;
  try { d = await getJSON("/api/levels"); } catch { return; }
  // B1: Rang-Uebersicht steht in der Langzeitauswertung - nur laden, wenn sie offen ist
  if (tabShown("overview")) { try { ranks = await getJSON("/api/ranks"); } catch { ranks = null; } }
  else { ranks = null; deferTo("overview", loadLevels); }
  TIERS = d.tiers || [];

  const cov = document.getElementById("level-coverage");
  if (cov) cov.textContent = d.covered + "/" + d.total + " eingestuft";

  const badge = document.getElementById("level-badge");
  if (d.floor == null) {
    badge.style.removeProperty("--tier-color");
    badge.innerHTML = '<span class="badge-main"><span class="badge-name">Noch kein Rang</span>' +
      '<span class="badge-sub">Loese je Motiv ein paar Puzzles - dann erscheint hier dein Rang.</span></span>';
  } else {
    const t = d.floorTier;
    badge.style.setProperty("--tier-color", t.color);
    const span = t.next ? Math.max(1, t.next - findTierMin(d.floor)) : 1;
    const prog = t.next ? Math.min(100, Math.round(((d.floor - findTierMin(d.floor)) / span) * 100)) : 100;
    badge.innerHTML =
      '<div class="emblem-wrap">' + tierEmblem(t) + "</div>" +
      '<span class="badge-main"><span class="badge-name">' + t.name + "</span>" +
      '<span class="badge-sub">Rang = dein <b>schwaechstes</b> eingestuftes Motiv' +
      (d.weakest ? " (" + d.weakest + ")" : "") + " - du bist in allen ueber " + d.floor + " Elo. " +
      (d.average ? "Schnitt " + d.average : "") + (d.peak ? " . Bestes " + d.peak : "") + "</span>" +
      '<span class="badge-next"><i style="width:' + prog + '%"></i></span></span>' +
      '<span class="badge-elo" style="color:' + t.color + '">' + d.floor + "</span>";
  }

  // Zwei Werte: Alleskoenner (Untergrenze) und Performance (Schnitt)
  const duo = document.getElementById("rank-duo");
  if (duo) {
    if (d.floor == null) { duo.innerHTML = ""; }
    else {
      const card = (label, val, tier, hint) =>
        '<div class="duo-card" style="--c:' + tier.color + '">' +
        '<div class="duo-label">' + label + "</div>" +
        '<div class="duo-value">' + val + "</div>" +
        '<div class="duo-tier">' + tier.name + "</div>" +
        '<div class="duo-hint">' + hint + "</div></div>";
      duo.innerHTML =
        card("Alleskoenner", d.floor, d.floorTier,
             "in allen Motiven mindestens so stark" + (d.weakest ? " (" + d.weakest + ")" : "")) +
        (d.average != null
          ? card("Performance", d.average, d.averageTier || d.floorTier, "Schnitt ueber alle Motive")
          : "");
    }
  }

  // Wappen oben links neben dem Titel
  const be = document.getElementById("brand-emblem");
  const br = document.getElementById("brand-rank");
  if (be && d.floorTier) {
    be.innerHTML = tierEmblem(d.floorTier);
    if (br) {
      // v154: Rang mit Fortschritt bis zur naechsten Stufe
      const t = d.floorTier, lo = findTierMin(d.floor);
      const prog = t.next ? Math.min(100, Math.round(((d.floor - lo) / Math.max(1, t.next - lo)) * 100)) : 100;
      const nxt = t.next ? TIERS.find((x) => x.min === t.next) : null;
      // v176: Fortschritt als Ring um das Wappen statt Balken + "noch N"
      const R = 15.5, C = 2 * Math.PI * R;
      be.insertAdjacentHTML("beforeend", '<svg class="brand-ring" viewBox="0 0 36 36" aria-hidden="true">' +
        '<circle cx="18" cy="18" r="' + R + '" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="2"/>' +
        '<circle cx="18" cy="18" r="' + R + '" fill="none" stroke="' + t.color + '" stroke-width="2.4" stroke-linecap="round" ' +
        'stroke-dasharray="' + (C * prog / 100).toFixed(1) + " " + C.toFixed(1) + '" transform="rotate(-90 18 18)"/></svg>');
      br.innerHTML = '<span class="brand-tier" style="color:' + t.color + '">' + t.name + "</span>" +
        '<span class="brand-next">' + (nxt ? prog + " %" : "max") + "</span>";
      br.title = "Rang = dein schwächstes Motiv" + (d.weakest ? " (" + d.weakest + ": " + d.floor + ")" : "") +
        (nxt ? ". Noch " + (t.next - d.floor) + " Elo bis " + nxt.name + "." : ". Höchste Stufe.") +
        " Klick: Rangleiter";
    }
    const bp = document.getElementById("brand-perf");
    if (bp) {
      if (d.average != null && d.averageTier) {
        bp.innerHTML = '<span class="mini-emblem">' + tierEmblem(d.averageTier) + "</span>" +
          'Performance <b style="color:' + d.averageTier.color + '">' + d.average + "</b> " +
          d.averageTier.name;
      } else bp.innerHTML = "";
    }
  } else if (be) { be.innerHTML = ""; if (br) br.textContent = ""; }
  checkRankUp(d);
  perfElo = d.average != null ? d.average : perfElo;

  (d.themes || []).forEach((t) => { if (t.rating != null) themeElo[t.token] = t.rating; });

  renderLadder(d.floor);
  if (lastQuestThemes) renderQuests(lastQuestThemes);
  const rl = document.getElementById("rank-line");
  if (rl) rl.innerHTML = d.floor != null && d.floorTier
    ? '<b style="color:' + d.floorTier.color + '">' + d.floorTier.name + " " + d.floor + "</b>" +
      (d.weakest ? ' <span class="rl-sub">(' + escHtml(d.weakest) + ")</span>" : "") +
      (d.average != null ? ' <span class="rl-sub">\u00b7 \u00d8 ' + d.average + "</span>" : "")
    : "";

  const chips = document.getElementById("level-chips");
  chips.innerHTML = "";
  const ceilByToken = {};
  if (ranks) (ranks.themes || []).forEach((r) => { ceilByToken[r.token] = r.ceiling; });
  (d.themes || []).filter((t) => t.rating != null)
    .sort((a, b) => b.rating - a.rating).forEach((t) => {
      const el = document.createElement("span");
      el.className = "level-chip" + (t.reliable ? "" : " unsure");
      el.style.setProperty("--c", t.tier.color);
      el.title = t.label + ": " + t.rating + " Elo (" + t.tier.name + ", " + t.n + " Versuche" +
        (ceilByToken[t.token] ? ", Puzzles bis " + ceilByToken[t.token] : "") +
        (t.reliable ? "" : ", noch unsicher") + ")";
      el.innerHTML = t.label + ' <b>' + t.rating + "</b>" +
        '<span class="tier-mini">' + t.tier.name + "</span>";
      chips.appendChild(el);
    });
}

// ---- v154: Rang-Aufstieg feiern (Feuerwerk) ----
// Gemerkt wird je Profil die zuletzt gesehene Stufe von Rang (schwaechstes Motiv)
// und Performance (Schnitt). Steigt eine davon, gibt es Feuerwerk + Meldung.
function checkRankUp(d) {
  if (!d || d.floor == null || !d.floorTier || !TIERS.length) return;
  const prof = (document.getElementById("profile-select") || {}).value || "";
  const key = "rankSeen:" + prof;
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(key) || "null"); } catch { seen = null; }
  const now = { floor: findTierMin(d.floor), avg: d.average != null ? findTierMin(d.average) : null };
  try { localStorage.setItem(key, JSON.stringify(now)); } catch { /* */ }
  if (!seen) return;                                   // erster Besuch: nur merken
  if (now.floor > seen.floor) {
    celebrateRank(d.floorTier.color, tx("rank.up", { rang: d.floorTier.name, elo: now.floor }),
      tx("toast.rankUp", { rang: d.floorTier.name }));
  } else if (now.avg != null && seen.avg != null && now.avg > seen.avg && d.averageTier) {
    celebrateRank(d.averageTier.color, tx("rank.perfUp", { rang: d.averageTier.name, elo: d.average }),
      tx("toast.perfUp", { rang: d.averageTier.name }));
  }
}
function celebrateRank(color, msg, toast) {
  pushMessage(msg, "good", "milestone");
  showToast(toast, "good");
  playSound("brilliant");
  window.__fireworks(color);
  const be = document.getElementById("brand-emblem");
  if (be) { be.classList.remove("rank-glow"); void be.offsetWidth; be.classList.add("rank-glow"); }
}
// Feuerwerk als Overlay (stoert nichts, Klicks gehen durch). Auch fuers Labor.
window.__fireworks = function (color) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = document.createElement("canvas");
  cv.className = "fireworks";
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth, H = window.innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  document.body.appendChild(cv);
  const c = cv.getContext("2d");
  c.scale(dpr, dpr);
  const cols = [color || "#e0a458", "#f2d27a", "#ffffff", color || "#e0a458", "#8fb3e6"];
  const parts = [], rockets = [];
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) {
    rockets.push({ x: W * (0.2 + 0.6 * Math.random()), y: H, tx: H * (0.18 + 0.25 * Math.random()),
                   at: t0 + i * 320 + Math.random() * 160, vy: -(H * 0.0016 + Math.random() * 0.4), boomed: false,
                   col: cols[i % cols.length] });
  }
  let last = t0;
  const step = (now) => {
    const dt = Math.min(40, now - last); last = now;
    c.clearRect(0, 0, W, H);
    c.globalCompositeOperation = "lighter";
    for (const r of rockets) {
      if (r.boomed || now < r.at) continue;
      r.y += r.vy * dt;
      c.fillStyle = "rgba(255,240,210,.9)";
      c.beginPath(); c.arc(r.x, r.y, 2, 0, Math.PI * 2); c.fill();
      if (r.y <= r.tx) {
        r.boomed = true;
        const n = 46 + Math.floor(Math.random() * 18);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.2, v = 0.12 + Math.random() * 0.2;
          parts.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1,
                       col: Math.random() < 0.75 ? r.col : "#ffffff", s: 1.4 + Math.random() * 1.4 });
        }
      }
    }
    for (const p of parts) {
      p.vy += 0.00018 * dt; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.life -= dt / 1500;
      if (p.life <= 0) continue;
      c.globalAlpha = Math.max(0, p.life);
      c.fillStyle = p.col;
      c.beginPath(); c.arc(p.x, p.y, p.s, 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 1;
    const alive = parts.some((p) => p.life > 0) || rockets.some((r) => !r.boomed);
    if (alive && now - t0 < 6000) requestAnimationFrame(step);
    else cv.remove();
  };
  requestAnimationFrame(step);
};

let emblemSeq = 0;

// v167 (Zeile 63): Rang-Abzeichen mit Schachfiguren. Stufe -> Figur (+ I/II):
// Eisen Bauer . Bronze/Silber Springer I/II . Gold/Platin Laeufer I/II .
// Diamant/Meister Turm I/II . Grossmeister Dame . Champion Koenig
const TIER_PIECE = [
  ["\u265F", ""], ["\u265E", "I"], ["\u265E", "II"], ["\u265D", "I"], ["\u265D", "II"],
  ["\u265C", "I"], ["\u265C", "II"], ["\u265B", ""], ["\u265A", ""],
];
const TIER_PIECE_NAME = ["Bauer", "Springer", "Springer", "Läufer", "Läufer", "Turm", "Turm", "Dame", "König"];
function tierPiece(level) {
  const i = Math.max(0, Math.min(TIER_PIECE.length - 1, level | 0));
  return { glyph: TIER_PIECE[i][0] + "\uFE0E", num: TIER_PIECE[i][1], name: TIER_PIECE_NAME[i] };
}
window.__tierPiece = tierPiece;

function tierEmblem(tier) {
  const c = tier.color;
  const id = "eg" + (++emblemSeq);
  const pc = tierPiece(tier.level);
  const num = pc.num
    ? `<text x="32" y="55" text-anchor="middle" font-family="Inter,sans-serif" font-size="8.5" font-weight="700" fill="${c}" letter-spacing=".5">${pc.num}</text>`
    : "";
  return `<svg class="emblem-svg" viewBox="0 0 64 64" aria-hidden="true">
    <title>${tier.name} \u00b7 ${pc.name}${pc.num ? " " + pc.num : ""}</title>
    <defs>
      <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${c}" stop-opacity=".55"/>
        <stop offset="1" stop-color="${c}" stop-opacity=".08"/>
      </linearGradient>
    </defs>
    <path d="M32 3 L57 13 V32 C57 46 45 57 32 61 C19 57 7 46 7 32 V13 Z"
          fill="url(#${id})" stroke="${c}" stroke-width="2.2"/>
    <path d="M32 9 L51 16 V32 C51 43 42 51 32 54 C22 51 13 43 13 32 V16 Z"
          fill="rgba(0,0,0,.38)" stroke="${c}" stroke-width=".8" opacity=".5"/>
    <text x="32" y="${pc.num ? 44 : 46}" text-anchor="middle"
          font-family="'Segoe UI Symbol','DejaVu Sans','Noto Sans Symbols2',serif" font-size="${pc.num ? 27 : 30}"
          fill="${c}" stroke="rgba(0,0,0,.45)" stroke-width=".6">${pc.glyph}</text>
    ${num}
  </svg>`;
}

function renderLadder(elo) {
  const box = document.getElementById("rank-ladder");
  if (!box || !TIERS.length) return;
  const curMin = elo == null ? -1 : findTierMin(elo);
  const segs = TIERS.map((t) => {
    const cls = elo == null ? "" : (t.min === curMin ? "reached current" : (elo >= t.min ? "reached" : ""));
    return '<span class="' + cls + '" style="background:' + t.color + '" title="' +
      t.name + " ab " + t.min + '"></span>';
  }).join("");
  const names = TIERS.map((t, i) => {
    const pc = tierPiece(i);
    return '<span class="' + (t.min === curMin ? "current" : "") + '" title="' + t.name + " \u00b7 " + pc.name +
      (pc.num ? " " + pc.num : "") + '">' + tierEmblem(Object.assign({}, t, { level: i })).replace('class="emblem-svg"', 'class="emblem-svg ladder-emb"') +
      "</span>";   // v172: Abzeichen statt kleiner Figur, aktuelle Stufe hervorgehoben (CSS)
  }).join("");
  const idx = TIERS.findIndex((t) => t.min === curMin);
  const nxt = idx >= 0 && idx + 1 < TIERS.length ? TIERS[idx + 1] : null;
  const sub = elo == null
    ? "Noch nicht eingestuft."
    : (nxt ? "Noch " + (nxt.min - elo) + " Elo bis " + nxt.name + " . danach folgen " +
             (TIERS.length - idx - 2) + " weitere Stufen"
           : "Hoechste Stufe erreicht.");
  box.innerHTML = '<div class="ladder-bar">' + segs + '</div><div class="ladder-names">' + names +
    '</div><p class="ladder-sub">' + sub + "</p>";
}

function findTierMin(elo) {
  let m = 0;
  TIERS.forEach((t) => { if (elo >= t.min) m = t.min; });
  return m;
}

// ===== Auswertung ========================================================
// Punkt eines Historienverlaufs gilt erst als belastbar, wenn genug Motive im
// laufenden Mittelwert stecken (siehe Gating in sparkline()).
function histReady(series) {
  const maxMotifs = Math.max(0, ...(series || []).map((p) => p.motifs || 0));
  const minMotifs = maxMotifs ? Math.max(5, Math.ceil(maxMotifs * 0.5)) : 0;
  return (p) => !minMotifs || (p.motifs || 0) >= minMotifs;
}

// ---- Responsive Kurven ---------------------------------------------------
// sparkline() zeichnet in ein festes Koordinatensystem. Steht im CSS eine
// max-height, laesst preserveAspectRatio die Grafik mittig klein stehen statt
// mitzuwachsen. Darum messen wir die Containerbreite und zeichnen 1:1 neu.
const SPARK_MOUNTS = new Map();
let sparkObserver = null;

function drawSpark(elId) {
  const el = document.getElementById(elId);
  const m = SPARK_MOUNTS.get(elId);
  if (!el || !m) return;
  const w = Math.max(240, Math.round(el.clientWidth || 0) || 240);
  const o = m.opts || {};
  const ratio = o.ratio != null ? o.ratio : 0.30;
  const h = Math.min(o.max != null ? o.max : 260,
                     Math.max(o.min != null ? o.min : 110, Math.round(w * ratio)));
  el.innerHTML = sparkline(m.series, w, h, m.thresholds, m.lineColor);
}

function mountSpark(elId, series, thresholds, lineColor, opts) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!series || series.length < 2) {
    SPARK_MOUNTS.delete(elId);
    el.innerHTML = '<p class="stat-empty">Noch zu wenig Daten fuer eine Kurve.</p>';
    return;
  }
  SPARK_MOUNTS.set(elId, { series: series, thresholds: thresholds || null,
                           lineColor: lineColor || null, opts: opts || {} });
  if (window.ResizeObserver) {
    if (!sparkObserver) {
      let queued = false;
      sparkObserver = new ResizeObserver((entries) => {
        if (queued) return;
        queued = true;
        const ids = entries.map((e) => e.target.id).filter(Boolean);
        requestAnimationFrame(() => { queued = false; ids.forEach(drawSpark); });
      });
    }
    if (!el._sparkObserved) { sparkObserver.observe(el); el._sparkObserved = true; }
  }
  drawSpark(elId);
}

async function loadMotives() {
  const get = async (u) => { try { return await getJSON(u); } catch { return null; } };
  const dq = analyseDays === "0" ? "0" : analyseDays;
  const [hist, prof, cons, corr, mis] = await Promise.all([
    get("/api/history?days=" + (analyseDays === "0" ? 3650 : analyseDays)),
    get("/api/profile?days=" + dq),
    get("/api/consistency?days=" + dq),
    get("/api/correlations?days=" + dq),
    get("/api/mistakes?limit=200")
  ]);
  const hBox = document.getElementById("mz-history");
  if (hBox) {
    let thr = [], lineColor = null;
    if (hist && hist.series && TIERS.length) {
      const rdy = histReady(hist.series);
      const achieved = TIERS.filter((t) => t.min > 0 && hist.series.some((p) => p.rating >= t.min && rdy(p)));
      const lastTwo = achieved.slice(-2);
      thr = lastTwo.map((t) => ({ value: t.min, label: t.name, color: t.color }));
      if (achieved.length) lineColor = achieved[achieved.length - 1].color;
    }
    mountSpark("mz-history", hist && hist.series, thr.length ? thr : null, lineColor,
               { ratio: 0.17, min: 84, max: 140 });
  }
  const pBox = document.getElementById("mz-profile");
  if (pBox) pBox.innerHTML = strengthStrip((prof && prof.buckets) || []);
  // v154: Quote je Motiv mit Sicherheitsband statt "Streuung" (die war nur
  // sqrt(p*(1-p)) und damit allein aus der Quote ablesbar). Das Band ist ein
  // 80-%-Wilson-Intervall: breit = noch wenige Versuche, die Quote ist unsicher.
  document.getElementById("mz-consistency").innerHTML = reliabilityChart((cons && cons.themes) || []);
  const ps = (corr && corr.pairs) || [];
  document.getElementById("mz-correlations").innerHTML = ps.length
    ? '<table class="ledger-table"><thead><tr><th>Kombination</th><th class="num">Quote</th>' +
      '<th class="num">Differenz</th></tr></thead><tbody>' +
      ps.map((p) => "<tr><td>" + escHtml(themeLabelDe(p.a, p.labelA)) + " + " + escHtml(themeLabelDe(p.b, p.labelB)) + '</td><td class="num">' +
        Math.round(p.accuracy * 100) + '%</td><td class="num" style="color:' +
        (p.delta < 0 ? "var(--bad)" : "var(--good)") + '">' +
        (p.delta > 0 ? "+" : "") + Math.round(p.delta * 100) + "%</td></tr>").join("") +
      "</tbody></table>"
    : '<p class="stat-empty">Noch zu wenige gemeinsame Motive.</p>';
  const ms = (mis && mis.mistakes) || [];
  const mz = document.getElementById("mz-mistakes");
  if (!mz) return;
  if (!ms.length && !(mis && mis.archived)) {
    mz.innerHTML = '<p class="stat-empty">Keine offenen Fehler - stark.</p>';
    return;
  }
  mz.innerHTML = "";
  renderMistakePreview(mz, filterByWindow(ms, analyseDays), 5, mis);
}

async function refreshMistakes() {
  const sec = document.getElementById("sec-motives");
  if (!sec || sec.classList.contains("hidden")) return;
  try {
    const mis = await getJSON("/api/mistakes?limit=200");
    const ms = (mis && mis.mistakes) || [];
    const mz = document.getElementById("mz-mistakes");
    if (!mz) return;
    if (!ms.length && !(mis && mis.archived)) {
      mz.innerHTML = '<p class="stat-empty">Keine offenen Fehler - stark.</p>';
      return;
    }
    renderMistakePreview(mz, filterByWindow(ms, analyseDays), 5, mis);
  } catch {}
}

function openMistakeOverlay(all, buildTable, title) {
  const overlay = document.getElementById("mistake-overlay");
  if (!overlay) return;
  const h = overlay.querySelector(".panel-title");
  if (h) h.textContent = title || "Alle Fehler";
  document.getElementById("mistake-table").innerHTML = buildTable(all);
  overlay.hidden = false;
}

async function loadToday() {
  const box = document.getElementById("today-summary");
  if (!box) return;
  let d;
  try { d = await getJSON("/api/today"); } catch { box.hidden = true; return; }
  if (!d.n) {
    box.hidden = false;
    box.innerHTML = '<span class="today-label">Heute noch keine Puzzles geloest.</span>';
    return;
  }
  const item = (label, val, cls) =>
    '<span class="today-item"><span class="today-label">' + label + '</span>' +
    '<span class="today-val' + (cls ? " " + cls : "") + '">' + val + "</span></span>";
  box.hidden = false;
  box.innerHTML =
    item("Geloest", d.correct + "/" + d.n) +
    item("Quote", Math.round(d.accuracy * 100) + "%") +
    item("Elo-Bilanz", (d.eloGain >= 0 ? "+" : "") + d.eloGain, d.eloGain >= 0 ? "up" : "down") +
    (d.best ? item("Bestes", d.best.label + " " + Math.round(d.best.accuracy * 100) + "%") : "") +
    (d.worst && d.worst.theme !== (d.best || {}).theme
      ? item("Schwaechstes", d.worst.label + " " + Math.round(d.worst.accuracy * 100) + "%") : "");
}

function setupPeriodSwitch() {
  const box = document.getElementById("period-switch");
  if (!box) return;
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    statsDays = +b.dataset.days;
    [...box.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
    loadStats();
  });
}

// ===== Erklaerungen ======================================================
const HELP = {
  radar: "<b>Leistung pro Motiv.</b> Jede Achse ist ein Motiv, der Wert deine Elo darin. " +
    "Die Elo wird nach dem Glicko-Verfahren gerechnet: Jedes Puzzle ist ein Gegner mit " +
    "eigenem Rating - loest du eins ueber deinem Niveau, steigst du staerker, umgekehrt faellst du " +
    "staerker. Am Anfang schwankt der Wert stark (hohe Unsicherheit) und beruhigt sich mit jedem " +
    "Versuch. Der helle Bereich zeigt deinen Stand vor 7/30/90 Tagen.",
  ledger: "<b>Schwaechen.</b> Deine Motive, sortiert nach Trefferquote - schwaechstes zuerst. " +
    "Elo ist der Bestandswert, Quote und Richtig beziehen sich auf den gewaehlten Zeitraum. " +
    "Umschalten zwischen heute, den letzten 30 Tagen und gesamt.",
  rank: "<b>Rang.</b> Zwei Werte: <b>Alleskoenner</b> ist dein schwaechstes eingestuftes Motiv - " +
    "du bist in ALLEN Motiven mindestens so stark. <b>Performance</b> ist der Schnitt ueber alle " +
    "Motive. Ein Motiv gilt ab 3 Versuchen als eingestuft. Die Stufen reichen von Eisen bis " +
    "Champion; welche Puzzles du bekommst, richtet sich nach deiner Motiv-Elo plus 200.",
  stats: "<b>Auswertung.</b> Fortschritt zeigt den Schnitt deiner Motiv-Elo ueber die Zeit. " +
    "Das Schwierigkeitsprofil verraet, ab welchem Puzzle-Rating deine Quote einbricht - dort " +
    "liegt deine Decke. Konsistenz misst, wie stark deine Ergebnisse schwanken. " +
    "Kombinationen zeigen Motivpaare, bei denen du schlechter bist als bei den Motiven einzeln.",
  training: "<b>Trainingsbericht.</b> Fasst deine Leistung der letzten 100 Puzzles (oder des gesamten " +
    "Zeitraums) zusammen: Performance-Karten, die Staerke deiner Motive sortiert, und ein " +
    "Vergleich mit deinem letzten Test bzw. deiner letzten Pruefung.",
  motives: "<b>Motive &amp; Zeit.</b> Die Entwicklung deiner Motiv-Elo ueber das letzte Jahr, " +
    "deine Trefferquote nach Puzzle-Staerke (Schwierigkeitsprofil), sowie Zuverlaessigkeit, " +
    "Motiv-Kombinationen und eine Liste offener Fehler.",
  pattern: "<b>Fehlermuster.</b> Detail-Analyse deiner Fehler nach Zuglaenge, Zugzeit, " +
    "Schwierigkeit, Phase und Fehlerort. Mit Kreuz-Heatmap und filterbarer Fehlerliste.",
  speed: "<b>Tempo &amp; Sicherheit.</b> Die Mastery-Matrix zeigt jedes Motiv als Punkt: " +
    "waagerecht dein Tempo (schnell vs. langsam), senkrecht deine Trefferquote. " +
    "Oben links = sicher &amp; schnell (automatisiert), unten rechts = Trainingsbedarf. " +
    "Die Liste darunter sortiert die Motive nach Quadrant.",
  correlations: "<b>Motiv-Kombinationen.</b> Manche Puzzles enthalten zwei Motive zugleich, etwa Gabel und " +
    "Fesselung. Hier stehen die Paare, bei denen deine Quote deutlich unter dem liegt, was deine Quoten " +
    "für die beiden Motive einzeln erwarten lassen. Solche Paare sind ein Hinweis: Einzeln erkennst du " +
    "die Motive, zusammen übersiehst du eins davon. Gezählt werden nur Paare mit genug Versuchen.",
};

function setupHelp() {
  document.querySelectorAll(".help-btn").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = b.dataset.help;
      // v159: Hilfetexte kommen aus msg_texts.js ("help.<key>", zweisprachig, im Meldungs-Labor pflegbar)
      const t = tx("help." + key);
      if (t && t !== "help." + key) pushMessage(t, null, "help");
      else if (HELP[key]) pushMessage(HELP[key], null, "help");
    });
  });
}

function telCell(label, value, sub, cls) {
  return '<div class="tel-cell"><div class="tel-label">' + label + "</div>" +
    '<div class="tel-value' + (cls ? " " + cls : "") + '">' + value + "</div>" +
    '<div class="tel-sub">' + (sub || "&nbsp;") + "</div></div>";
}

async function loadTelemetry() {
  const box = document.getElementById("telemetry");
  if (!box) return;
  // sofort etwas anzeigen, damit die Leiste nie leer bleibt
  if (!box.dataset.filled) {
    box.innerHTML = telCell("Rang", "-", "laedt") + telCell("Performance", "-", "laedt") +
                    telCell("Heute", "-", "laedt") + telCell("Elo heute", "-", "laedt");
  }
  const get = async (u) => { try { return await getJSON(u); } catch { return null; } };
  try {
    const [lv, today, mis] = await Promise.all([
      get("/api/levels"), get("/api/today"),
      tabShown("overview") ? get("/api/mistakes?limit=200") : deferTo("overview", loadTelemetry),
    ]);
    const rank = lv && lv.floor != null && lv.floorTier
      ? '<span style="color:' + lv.floorTier.color + '">' + lv.floor + "</span>" : "-";
    const perf = lv && lv.average != null ? lv.average : "-";
    const n = today && today.n ? today.n : 0;
    const gain = today && today.eloGain != null ? today.eloGain : 0;
    const open = mis ? (mis.active != null ? mis.active : (mis.mistakes || []).length) : 0;
    box.innerHTML =
      telCell("Rang", rank, lv && lv.floorTier ? lv.floorTier.name : "nicht eingestuft") +
      telCell("Performance", perf, lv ? lv.covered + "/" + lv.total + " Motive" : "") +
      telCell("Heute", n ? today.correct + "/" + n : "0",
              n ? Math.round(today.accuracy * 100) + "% Quote" : "noch nichts") +
      telCell("Elo heute", (gain >= 0 ? "+" : "") + gain, open + " offene Fehler",
              gain >= 0 ? "up" : "down");
    box.dataset.filled = "1";
    const bt = document.getElementById("brand-today");
    if (bt) bt.textContent = n
      ? "heute " + today.correct + "/" + n + " . " + (gain >= 0 ? "+" : "") + gain + " Elo"
      : "heute noch nichts geloest";
  } catch (e) {
    console.warn("Telemetrie konnte nicht geladen werden:", e);
  }
}

const ANALYSIS_MIN = 260;
const analysisMax = () => Math.round(window.innerWidth * 0.5);   // Mitte = Start und Grenze

function applyAnalysisWidth(px) {
  const w = Math.max(ANALYSIS_MIN, Math.min(analysisMax(), Math.round(px)));
  document.documentElement.style.setProperty("--analysis-w", w + "px");
  const col = document.getElementById("analysis-col");
  if (col) col.classList.toggle("minimal", w < 340);
  localStorage.setItem("analysisWidth", String(w));
  return w;
}

function setupAnalysisToggle() {
  const btn = document.getElementById("analysis-collapse");
  if (!btn) return;
  const show = document.createElement("button");
  show.id = "analysis-show";
  show.className = "ghost-btn small";
  show.textContent = "\u25B8 Analyse einblenden";
  show.hidden = true;
  document.body.appendChild(show);

  const setHidden = (h) => {
    document.body.classList.toggle("analysis-hidden", h);
    show.hidden = !h;
    localStorage.setItem("analysisHidden", h ? "1" : "0");
  };
  btn.addEventListener("click", () => setHidden(true));
  show.addEventListener("click", () => setHidden(false));
  if (localStorage.getItem("analysisHidden") === "1") setHidden(true);
}

function setupSplitter() {
  const sp = document.getElementById("splitter");
  if (!sp) return;
  const saved = parseInt(localStorage.getItem("analysisWidth") || "0", 10);
  applyAnalysisWidth(saved || analysisMax());
  window.addEventListener("resize", () => applyAnalysisWidth(
    parseInt(localStorage.getItem("analysisWidth") || "0", 10) || analysisMax()));
  let dragging = false;
  const move = (e) => {
    if (!dragging) return;
    const x = e.touches ? e.touches[0].clientX : e.clientX;
    applyAnalysisWidth(window.innerWidth - x - 20);   // nur nach rechts: Analyse wird schmaler
  };
  const stop = () => { dragging = false; sp.classList.remove("dragging"); document.body.style.cursor = ""; };
  sp.addEventListener("mousedown", (e) => {
    dragging = true; sp.classList.add("dragging"); document.body.style.cursor = "col-resize"; e.preventDefault();
  });
  sp.addEventListener("touchstart", () => { dragging = true; sp.classList.add("dragging"); }, { passive: true });
  window.addEventListener("mousemove", move);
  window.addEventListener("touchmove", move, { passive: true });
  window.addEventListener("mouseup", stop);
  window.addEventListener("touchend", stop);
  sp.addEventListener("dblclick", () => applyAnalysisWidth(analysisMax()));
}

async function loadMiniCharts() {
  const get = async (u) => { try { return await getJSON(u); } catch { return null; } };
  let [hist, prof] = await Promise.all([get("/api/history?days=365"), get("/api/profile")]);
  try {   // Vorschau "fortperf": Kurve zeigt die Performance (Schnitt der taktischen Motiv-Elos)
    if (localStorage.getItem("ui.vorschau.fortperf") === "1") {
      const mh = await get("/api/motif/history?days=365&points=200");
      if (mh && mh.meanSeries && mh.meanSeries.length) {
        hist = { series: mh.meanSeries.map((p) => ({ ts: p[0], rating: p[1], motifs: 99 })), maxMotifs: 99 };
      }
    }
  } catch (_) { /* bleibt bei /api/history */ }

  const h = document.getElementById("mini-history");
  if (h) {
    const thr = [];
    if (hist && hist.series && TIERS.length) {
      const rdy2 = histReady(hist.series);
      TIERS.forEach((t) => {
        if (t.min > 0 && hist.series.some((p) => p.rating >= t.min && rdy2(p)))
          thr.push({ value: t.min, label: t.name, color: t.color });
      });
    }
    mountSpark("mini-history", hist && hist.series, thr.length ? thr : null,
               thr.length ? thr[thr.length - 1].color : null,
               { ratio: 0.2, min: 96, max: 150 });
  }
  const p = document.getElementById("mini-profile");
  if (p) {
    const b = (prof && prof.buckets) || [];
    p.innerHTML = b.length
      ? b.map((x) => {
          const pct = Math.round(x.accuracy * 100);
          return '<div class="prof-row"><span class="prof-label">' + x.from + "-" + x.to + "</span>" +
            '<span class="prof-bar"><i style="width:' + Math.max(3, pct) + "%;background:" +
            barColor(pct) + '"></i></span>' +
            '<span class="prof-val">' + pct + "% (" + x.n + ")</span></div>";
        }).join("")
      : '<p class="stat-empty">noch keine Versuche</p>';
  }
}

// ===== Ziele: Schwaechen spielerisch =====================================
function nextTierFor(elo) {
  if (elo == null || !TIERS.length) return null;
  return TIERS.find((t) => t.min > elo) || null;
}
function renderQuests(themes) {
  const box = document.getElementById("quest-list");
  if (!box) return;
  if (!themes || !themes.length) {
    box.innerHTML = '<p class="stat-empty">Loese Puzzles - dann erscheinen hier deine naechsten Ziele.</p>';
    return;
  }
  lastQuestThemes = themes;
  // v160: eine Zeile je Motiv (Quote als Balken), die ersten 5 sichtbar,
  // "Alle N" klappt den Rest in derselben Form auf (keine zweite Tabelle mehr)
  box.innerHTML = themes.map((t, i) => {
    const elo = t.elo;
    const col = tierColor(elo);
    const nxt = TIERS.length && elo != null ? nextTierFor(elo) : null;
    const pct = Math.round(t.accuracy * 100);
    const tip = nxt ? (nxt.min - elo) + " Elo bis " + nxt.name : "";
    return '<div class="q-row' + (i >= 5 ? " q-more" : "") + '"' + (tip ? ' title="' + tip + '"' : "") + ">" +
      '<i class="q-dot" style="background:' + col + '"></i>' +
      '<span class="q-name">' + escHtml(t.label || t.theme) + "</span>" +
      '<span class="q-bar"><i style="width:' + Math.max(3, pct) + "%;background:" + barColor(pct) + '"></i></span>' +
      '<span class="q-acc mono">' + pct + "%</span>" +
      '<span class="q-n mono">' + t.correct + "/" + t.n + "</span>" +
      '<span class="q-elo mono" style="color:' + col + '">' + (elo != null ? elo : "-") + "</span></div>";
  }).join("");
}
let lastQuestThemes = null;

function setupCollapsibles() {
  const pairs = [["ledger-toggle", "ledger"], ["rank-toggle", "level-chips"]];
  pairs.forEach(([bId, tId]) => {
    const b = document.getElementById(bId), t = document.getElementById(tId);
    if (!b || !t) return;
    if (tId === "level-chips" || tId === "ledger") t.hidden = true;
    if (bId === "rank-toggle") {
      ["level-badge", "rank-duo"].forEach((x) => {
        const el = document.getElementById(x);
        if (el) el.hidden = true;
      });
      // v172: statt "Details" ein Umschalter wie im Status-Reiter: Übersicht (grafisch, Standard) | Fakten
      const sw = document.createElement("span");
      sw.className = "seg-switch"; sw.id = "weak-view";
      sw.innerHTML = '<button type="button" data-wv="chart" class="on">Übersicht</button><button type="button" data-wv="facts">Fakten</button>';
      b.hidden = true;
      b.after(sw);
      sw.addEventListener("click", (e) => {
        const x = e.target.closest("button[data-wv]");
        if (!x) return;
        const facts = x.dataset.wv === "facts";
        sw.querySelectorAll("button").forEach((y) => y.classList.toggle("on", y === x));
        t.hidden = !facts;
        ["level-badge", "rank-duo"].forEach((id) => { const el = document.getElementById(id); if (el) el.hidden = !facts; });
        ["quest-list", "ledger-toggle", "ledger-rest"].forEach((id) => {
          const el = document.getElementById(id); if (el) el.classList.toggle("wv-off", facts);
        });
        try { localStorage.setItem("weakView", facts ? "facts" : "chart"); } catch (_) { /* */ }
      });
      let wv = "chart";
      try { wv = localStorage.getItem("weakView") || "chart"; } catch (_) { /* */ }
      if (wv === "facts") setTimeout(() => sw.querySelector('[data-wv="facts"]').click(), 0);
      return;
    }
    b.addEventListener("click", () => {
      t.hidden = !t.hidden;
      if (bId === "rank-toggle") {
        ["level-badge", "rank-duo"].forEach((x) => {
          const el = document.getElementById(x);
          if (el) el.hidden = t.hidden;
        });
        b.textContent = t.hidden ? "Details" : "Weniger";
      } else {
        const rest = document.getElementById("ledger-rest");
        if (rest) rest.hidden = t.hidden;
        document.getElementById("quest-list")?.classList.toggle("all", !t.hidden);
        b.textContent = t.hidden ? "Alle " + (b.dataset.total || "") : "Weniger";
      }
    });
  });
}

function switchTab(name) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  document.querySelectorAll(".tab-content").forEach((c) => c.hidden = c.dataset.tab !== name);
}

function setupTabs() {
  const bar = document.getElementById("tab-bar");
  if (!bar) return;
  bar.addEventListener("click", (e) => {
    const btn = e.target.closest(".tab-btn");
    if (!btn) return;
    switchTab(btn.dataset.tab);
    if (btn.dataset.tab === "analyse") { applyAnalyseWindow(); loadRadar(); }
    if (btn.dataset.tab === "status") renderStatusTab();
    if (btn.dataset.tab === "overview") { loadLangzeit(); loadReport(); }
  });
  const aw = document.getElementById("analyse-window");
  if (aw) aw.addEventListener("click", (e) => {
    e.stopPropagation();                       // Kopfzeile nicht ein-/ausklappen
    const b = e.target.closest("button[data-days]");
    if (!b) return;
    analyseDays = b.dataset.days;
    [...aw.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
    applyAnalyseWindow();
  });
  const rf = document.getElementById("status-refresh");
  if (rf) rf.addEventListener("click", renderStatusTab);
  renderStatusTab();   // Status ist der Default-Tab -> gleich fuellen
}

function setupCollapsers() {
  const LOAD_FN = { loadReport, openPattern, loadMastery, loadPatternTeaser };
  document.querySelectorAll(".collapser").forEach((h) => {
    h.addEventListener("click", () => {
      const target = document.getElementById(h.dataset.target);
      if (!target) return;
      const wasHidden = target.classList.contains("hidden");
      target.classList.toggle("hidden");
      h.classList.toggle("collapsed");
      if (wasHidden && h.dataset.load) {
        const fn = LOAD_FN[h.dataset.load];
        if (typeof fn === "function") fn();
      }
    });
  });
  // Motive & Zeit: beim ersten Aufklappen Daten laden
  const mzHead = document.querySelector('.collapser[data-target="sec-motives"]');
  if (mzHead && !mzHead._mzLoaded) {
    mzHead.addEventListener("click", () => {
      if (!mzHead._mzLoaded && !document.getElementById("sec-motives").classList.contains("hidden")) {
        mzHead._mzLoaded = true;
        loadMotives();
      }
    });
  }
}

function showNotice(html) {
  const box = document.getElementById("notice");
  const el = document.getElementById("notice-text");
  if (!box || !el) return;
  el.innerHTML = html;
  box.hidden = false;
}

function renderModeHint(show) {
  const html = tx(utmMode ? "mode.utm" : autoMode ? "mode.auto" : challengerMode ? "mode.challenger" : "mode.manual");
  // Kein eigenes Fenster mehr - die Erklaerung landet in den Nachrichten.
  if (show) pushMessage(html, null, "help");
}

function setupTest() {
  const chooser = document.getElementById("test-chooser");
  document.getElementById("test-btn").addEventListener("click", () => { chooser.hidden = false; });
  document.getElementById("chooser-close").addEventListener("click", () => { chooser.hidden = true; });
  chooser.addEventListener("click", (e) => { if (e.target === chooser) chooser.hidden = true; });

  let allroundElo = 1500;
  const lv = document.getElementById("allround-levels");
  lv.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-elo]");
    if (!b) return;
    allroundElo = +b.dataset.elo;
    [...lv.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
  });
  document.querySelector("#choice-weakness .primary-btn").addEventListener("click", () => startTest("weakness"));
  document.querySelector("#choice-allround .primary-btn").addEventListener("click", () => startTest("allround", allroundElo));

  document.getElementById("test-abort").addEventListener("click", () => abortTest(true));
  document.getElementById("test-close").addEventListener("click", () => {
    document.getElementById("test-overlay").hidden = true;
  });
  document.getElementById("test-again").addEventListener("click", () => startTest(testKind, testTarget));
  document.getElementById("test-overlay").addEventListener("click", (e) => {
    if (e.target.id === "test-overlay") e.target.hidden = true;
  });
}

// ===== Aussehen: Figuren und Brett =======================================
const PIECE_BASE = "https://cdn.jsdelivr.net/gh/lichess-org/lila@3780969d3963b849001e09d28c403aa509d0464c/public/piece/";
const PIECE_SETS = [
  ["cburnett", "cburnett (Standard)"], ["merida", "Merida"], ["alpha", "Alpha"],
  ["maestro", "Maestro"], ["staunty", "Staunty"], ["fantasy", "Fantasy"],
  ["california", "California"], ["horsey", "Horsey"], ["letter", "Letter"],
  ["pixel", "Pixel"], ["cardinal", "Cardinal"], ["gioco", "Gioco"],
];
// Assets 1: diese Saetze sind frei lizenziert und liegen lokal unter /pieces/<name>/
// (static/pieces/LIZENZEN.txt). Die uebrigen gibt es nur mit online_inhalte.txt, aus dem Netz.
const FREIE_FIGUREN = ["cburnett", "merida", "fantasy", "letter", "pixel"];
window.__ptFreieFiguren = FREIE_FIGUREN;
// Vorschau "geister" (29.12.2026): eigener Satz unter /pieces/geister/, nur mit dem Schalter
// ui.vorschau.geister. Ohne Schalter faellt ein gespeicherter Satz "geister" auf cburnett zurueck.
try {
  if (localStorage.getItem("ui.vorschau.geister") === "1") {
    PIECE_SETS.push(["geister", "Geister"]);
    FREIE_FIGUREN.push("geister");
  }
} catch (e) { /* kein localStorage */ }
if (!ONLINE_ASSETS) {
  for (let i = PIECE_SETS.length - 1; i >= 0; i--) {
    if (!FREIE_FIGUREN.includes(PIECE_SETS[i][0])) PIECE_SETS.splice(i, 1);
  }
}
const BOARD_THEMES = [
  ["brown", "Braun (Standard)", "#f0d9b5", "#b58863"],
  ["blue", "Blau", "#dee3e6", "#8ca2ad"],
  ["green", "Gruen", "#ffffdd", "#86a666"],
  ["grey", "Grau", "#dcdcdc", "#8f8f8f"],
  ["wood", "Holz", "#e6c99f", "#9a6b45"],
  ["ice", "Eis", "#e6f0f5", "#7fa9c4"],
  ["steel", "Stahl", "#e2e7ec", "#8796a5"],
  ["forest", "Wald", "#dfe8cc", "#6e8f55"],
  ["marble", "Marmor", "#efece7", "#a9a49c"],
];
// Rahmen & Stimmung - unabhaengig von den Feldfarben. Beim Wechsel wird die
// passende Farbpalette vorgeschlagen (danach frei aenderbar).
const BOARD_STYLES = [
  ["wood", "Holz (klassisch)", "brown"],
  ["chrome", "Chrom", "steel"],
  ["forest", "Wald", "forest"],
  ["marble", "Marmor", "marble"],
  ["slate", "Schlicht", null],
];

function applyPieceSet(name) {
  let el = document.getElementById("piece-style");
  if (!el) { el = document.createElement("style"); el.id = "piece-style"; document.head.appendChild(el); }
  const base = name.startsWith("local:") ? "/pieces/" + name.slice(6) + "/"
    : FREIE_FIGUREN.includes(name) ? "/pieces/" + name + "/" : PIECE_BASE + name + "/";
  const colors = [["white", "w"], ["black", "b"]];
  const kinds = [["king", "K"], ["queen", "Q"], ["rook", "R"], ["bishop", "B"],
                 ["knight", "N"], ["pawn", "P"]];
  let css = "";
  colors.forEach(([cName, cLetter]) => kinds.forEach(([kName, kLetter]) => {
    css += `#board piece.${cName}.${kName}{background-image:url("${base}${cLetter}${kLetter}.svg")!important;}\n`;
  }));
  // Vendor 1: cburnett steckt im lokalen chessground-CSS und braucht kein Netz
  el.textContent = name === "cburnett" ? "" : css;
  localStorage.setItem("pieceSet", name);
}

function applyBoardTheme(name) {
  const t = BOARD_THEMES.find((x) => x[0] === name) || BOARD_THEMES[0];
  let el = document.getElementById("board-style");
  if (!el) { el = document.createElement("style"); el.id = "board-style"; document.head.appendChild(el); }
  el.textContent =
    `#board cg-board{background-color:${t[2]}!important;` +
    `background-image:repeating-conic-gradient(${t[3]} 0% 25%, ${t[2]} 0% 50%)!important;` +
    `background-size:25% 25%!important;}`;
  localStorage.setItem("boardTheme", name);
  window.__boardColors = { light: t[2], dark: t[3] };   // 3D-Brett uebernimmt das Thema
}

function applyBoardStyle(name) {
  const t = BOARD_STYLES.find((x) => x[0] === name) || BOARD_STYLES[0];
  document.body.dataset.boardStyle = t[0];   // 2D-Rahmen per CSS
  window.__boardStyle = t[0];                 // 3D-Rahmen und Umgebung
  localStorage.setItem("boardStyle", t[0]);
  return t;
}

function setupSettings() {
  const ov = document.getElementById("settings-overlay");
  const ps = document.getElementById("piece-set");
  const bt = document.getElementById("board-theme");
  const bs = document.getElementById("frame-style");
  const idle = document.getElementById("b3d-idle");
  if (idle) {
    try { idle.checked = localStorage.getItem("b3dIdle") === "1"; } catch (_) { /* */ }
    idle.addEventListener("change", () => {
      if (window.__board3d && window.__board3d.setIdle) window.__board3d.setIdle(idle.checked);
      else localStorage.setItem("b3dIdle", idle.checked ? "1" : "0");
    });
  }
  const on = document.getElementById("sound-on");
  const vol = document.getElementById("sound-vol");
  const volVal = document.getElementById("vol-val");
  if (!ov || !ps) return;

  ps.innerHTML = PIECE_SETS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  bt.innerHTML = BOARD_THEMES.map((t) => `<option value="${t[0]}">${t[1]}</option>`).join("");
  if (bs) {
    bs.innerHTML = BOARD_STYLES.map((t) => `<option value="${t[0]}">${t[1]}</option>`).join("");
    bs.value = applyBoardStyle(localStorage.getItem("boardStyle") || "wood")[0];
    bs.addEventListener("change", () => {
      const t = applyBoardStyle(bs.value);
      if (t[2]) { bt.value = t[2]; applyBoardTheme(t[2]); }
    });
  } else {
    applyBoardStyle(localStorage.getItem("boardStyle") || "wood");
  }

  let savedPiece = localStorage.getItem("pieceSet") || "cburnett";
  if (!savedPiece.startsWith("local:") && !PIECE_SETS.some((x) => x[0] === savedPiece)) savedPiece = "cburnett";
  const savedBoard = localStorage.getItem("boardTheme") || "brown";
  ps.value = savedPiece; bt.value = savedBoard;
  applyPieceSet(savedPiece); applyBoardTheme(savedBoard);
  on.checked = soundOn;
  vol.value = Math.round(soundVol * 100); volVal.textContent = vol.value;

  ps.addEventListener("change", () => applyPieceSet(ps.value));
  bt.addEventListener("change", () => applyBoardTheme(bt.value));
  on.addEventListener("change", () => {
    soundOn = on.checked; localStorage.setItem("soundOn", soundOn ? "1" : "0");
    if (soundOn) playSound("move");
  });
  vol.addEventListener("input", () => {
    soundVol = vol.value / 100; volVal.textContent = vol.value;
    localStorage.setItem("soundVol", String(soundVol));
  });
  vol.addEventListener("change", () => playSound("move"));

  document.getElementById("settings-btn").addEventListener("click", () => { ov.hidden = false; mountSessSettings(); });
  document.getElementById("settings-close").addEventListener("click", () => { ov.hidden = true; });
  // v172: nur schliessen, wenn der Klick auch AUSSERHALB begann - vorher schloss z. B. das Ziehen des
  // Lautstaerke-Reglers, wenn die Maus ausserhalb des Fensters losgelassen wurde
  let downOnOverlay = false;
  ov.addEventListener("pointerdown", (e) => { downOnOverlay = e.target === ov; });
  ov.addEventListener("click", (e) => { if (e.target === ov && downOnOverlay) ov.hidden = true; downOnOverlay = false; });
  // nach einem Sprachwechsel (Seite laedt neu) das Fenster wieder oeffnen
  try {
    if (sessionStorage.getItem("reopenSettings") === "1") {
      sessionStorage.removeItem("reopenSettings");
      setTimeout(() => { ov.hidden = false; mountSessSettings(); }, 600);
    }
  } catch (_) { /* */ }
}

// v172: "Zusatz fuer jede Sitzung" auch in den Einstellungen (Reiter Allgemein), nicht nur hinter dem i
function applySessOpt(id, el) {
  const k = id.replace(/^s[ox]-/, "");
  if (k === "think") setSessOpt("thinkFirst", el.value);
  else if (k === "block") { blockState = null; setSessOpt("block", el.value); }
  else if (k === "blockn") setSessOpt("blockN", el.value);
  else if (k === "hide") {
    setSessOpt("hideMotifs", el.checked ? "1" : "0");
    const ch = document.getElementById("theme-chips");
    if (ch) ch.classList.toggle("no-peek", el.checked || testMode || examMode);
  }
}
function mountSessSettings() {
  const pane = document.querySelector('#settings-overlay .set-pane[data-i="0"]');
  if (!pane) return;
  let box = document.getElementById("set-sess");
  if (!box) {
    box = document.createElement("div");
    box.id = "set-sess"; box.className = "set-block";
    pane.appendChild(box);
    box.addEventListener("change", (e) => { if (e.target.id) applySessOpt(e.target.id, e.target); });
  }
  box.innerHTML = sessOptionsHtml().replace(/id="so-/g, 'id="sx-').replace('<h3 class="sub-title">', '<h3 class="field-label set-lab">')
    .replace('type="checkbox" id="sx-hide"', 'type="checkbox" class="set-switch" id="sx-hide"');
}

// ===== Profile ===========================================================
async function loadProfiles() {
  const sel = document.getElementById("profile-select");
  if (!sel) return;
  let d;
  try { d = await getJSON("/api/profiles"); } catch { return; }
  sel.innerHTML = (d.profiles || []).map((p) =>
    '<option value="' + escHtml(p.name) + '"' + (p.active ? " selected" : "") + ">" +
    escHtml(p.name) + " (" + p.attempts + ")</option>").join("") +
    '<option value="__new">+ Neues Profil ...</option>';
  sel.dataset.split = d.split ? "1" : "0";
}

function setupProfiles() {
  const sel = document.getElementById("profile-select");
  if (!sel) return;
  sel.addEventListener("change", async () => {
    let name = sel.value;
    if (name === "__new") {
      name = ((await window.PT.prompt("Name des neuen Profils:")) || "").trim();
      if (!name) { loadProfiles(); return; }
    }
    let res;
    try {
      res = await fetch("/api/profile", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    } catch { return; }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      window.PT.alert(d.detail || "Profil konnte nicht gewechselt werden.");
      loadProfiles();
      return;
    }
    window.PT.setProfile(name);  // B2: Lernstaende im Browser gehoeren zum neuen Profil
    location.reload();          // sauberer Neustart mit dem neuen Fortschritt
  });
  loadProfiles();
}

// ===== Bericht ===========================================================
let reportScope = "all";   // Snapshots (Vergleich) gibt es nur fuer "Gesamt"
let analyseDays = "14";
function updateAnalyseBadges() {
  const w = windowLabel(analyseDays);
  const bh = document.getElementById("badge-history"); if (bh) bh.textContent = w;
  const bm = document.getElementById("badge-mistakes"); if (bm) bm.textContent = "offen \u00b7 " + w;
  const bp = document.getElementById("badge-profile"); if (bp) bp.textContent = w;
}
function applyAnalyseWindow() {
  updateAnalyseBadges();
  loadMotives();
  // v160: Tempo & Fehlerprofil sind jetzt standardmaessig offen
  const tab = document.querySelector('.tab-content[data-tab="analyse"]');
  if (!tab || tab.hidden) return;
  const open = (id) => { const b = document.getElementById(id); return b && !b.classList.contains("hidden"); };
  if (open("sec-mastery")) loadMastery();
  if (open("sec-pattern")) loadPatternTeaser();
}
let reportBaseline = "";
let reportSnapGroup = "week";
let lastReport = null;

// v169 (Zeile 64): Trainingsbericht neu - ein Fazit-Satz statt Kastenreihen, drei Spalten
// (Besser geworden / Hakt noch / Als Naechstes mit Knoepfen), Messungen als eine Zeile,
// Details eingeklappt. Zeitraum + Vergleich stehen in einer Zeile (Kopf wird umgehaengt).
function reportStyles() {
  if (document.getElementById("rp-v169-css")) return;
  const st = document.createElement("style");
  st.id = "rp-v169-css";
  st.textContent =
    "#sec-training #report-summary{display:none}" +
    "#sec-training .report-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-bottom:8px}" +
    "#sec-training .report-head .report-snap-row{display:flex;align-items:center;gap:6px;margin:0;flex:1 1 auto}" +
    "#sec-training .report-head .snap-label{font-size:11px;color:var(--muted);text-transform:none;letter-spacing:0}" +
    "#sec-training .report-head .snap-select{max-width:220px;font-size:12px}" +
    "#sec-training #report-save{margin-left:auto}" +
    ".rp-hero{padding:8px 0 10px;border-top:1px solid color-mix(in srgb,var(--muted) 18%,transparent);" +
    "border-bottom:1px solid color-mix(in srgb,var(--muted) 18%,transparent)}" +
    ".rp-hero-main{font-size:14px;line-height:1.55}.rp-hero-main b{font-weight:600}" +
    ".rp-hero-sub{font-size:12px;color:var(--muted);margin-top:2px}.rp-hero-sub .up{color:var(--good)}.rp-hero-sub .down{color:var(--bad)}" +
    ".rp3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:10px 0 6px}" +
    "@media (max-width:1500px){.rp3{grid-template-columns:1fr 1fr}.rp3 .rp-col-act{grid-column:1/-1}}" +
    ".rp-col h4{margin:0 0 5px;font-size:12px;font-weight:600}.rp-col.good h4{color:var(--good)}.rp-col.bad h4{color:var(--bad)}" +
    ".rp-li{display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:2px 0}" +
    ".rp-li span:last-child{font-family:'JetBrains Mono',monospace;font-size:11.5px}" +
    ".rp-col.good .rp-li span:last-child{color:var(--good)}.rp-col.bad .rp-li span:last-child{color:var(--bad)}" +
    ".rp-none{font-size:11.5px;color:var(--muted)}" +
    ".rp-col-act .ghost-btn{display:block;width:100%;text-align:left;margin:0 0 5px;font-size:12px}" +
    ".rp-meas{font-size:11.5px;color:var(--muted);margin:6px 0 4px}.rp-meas .bad{color:var(--bad)}.rp-meas .good{color:var(--good)}" +
    ".rp-det{border-top:1px solid color-mix(in srgb,var(--muted) 18%,transparent)}" +
    ".rp-det>summary{display:flex;justify-content:space-between;align-items:center;gap:8px;cursor:pointer;padding:7px 0;font-size:12.5px;list-style:none}" +
    ".rp-det>summary::-webkit-details-marker{display:none}" +
    ".rp-det>summary small{color:var(--muted);font-size:11px;margin-left:6px}" +
    ".rp-det>summary::after{content:'';width:6px;height:6px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);" +
    "transform:rotate(45deg);transition:transform .15s;margin-right:4px}.rp-det[open]>summary::after{transform:rotate(-135deg)}" +
    ".rp-det>.rp-body{padding:0 0 8px}";
  document.head.appendChild(st);
  // Vergleichszeile in den Kopf neben den Zeitraum haengen (IDs und Listener bleiben)
  const head = document.querySelector("#sec-training .report-head");
  const snap = document.querySelector("#sec-training .report-snap-row");
  const save = document.getElementById("report-save");
  if (head && snap && snap.parentElement !== head) {
    head.insertBefore(snap, save && save.parentElement === head ? save : null);
    const lbl = snap.querySelector(".snap-label");
    if (lbl) lbl.textContent = "verglichen mit";
  }
}

function renderReport(r, lastTest, lastExam) {
  lastReport = r;
  const box = document.getElementById("report-body");
  const sum = document.getElementById("report-summary");
  if (!box) return;
  reportStyles();
  if (sum) sum.innerHTML = "";
  const esc = escHtml;
  const scopeName = r.scope === "recent" ? "In den letzten 100 Aufgaben"
    : (r.scope === "all" || r.scope === "0" ? "Insgesamt" : "In den letzten " + r.scope + " Tagen");
  const sign = (v, unit) => (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v) + (unit || "");

  // ---- 1. Fazit
  if (!r.n) {                              // v170: leerer Zeitraum - kein "undefined Aufgaben"
    box.innerHTML = '<p class="stat-empty">Im gew\u00e4hlten Zeitraum gibt es noch keine Versuche.</p>';
    return;
  }
  let main = scopeName + ": <b>" + r.n + " Aufgaben</b>, <b>" + Math.round((r.accuracy || 0) * 100) + " %</b> gelöst";
  if (r.eloEnd != null) {
    main += ", Motiv-Elo <b>" + r.eloEnd + "</b>" +
      (r.eloDelta != null && r.eloDelta !== 0 ? " (" + sign(r.eloDelta) + ")" : "");
  }
  if (r.medianSec != null) main += ", meist nach " + r.medianSec + " s";
  main += ".";
  const c = r.compare;
  const parts = [];
  if (c && c.overall) {
    const o = c.overall;
    const cls = (v, inv) => (v === 0 ? "" : ((inv ? v < 0 : v > 0) ? "up" : "down"));
    const push = (label, v, unit, inv) => { if (v != null && v !== 0) parts.push('<span class="' + cls(v, inv) + '">' + label + " " + sign(v, unit) + "</span>"); };
    push("Leistung", o.performanceDelta);
    if (o.accuracyDelta != null) push("Quote", Math.round(o.accuracyDelta * 1000) / 10, " %");
    push("Ø Motiv-Elo", o.eloAverageDelta);
    push("Zeit", o.medianDelta, " s", true);
  }
  let sub = "";
  if (c && c.baselineLabel) {
    const when = c.baselineTs ? new Date(c.baselineTs).toLocaleDateString("de-DE") : "";
    sub = "Seit " + esc(niceSnapLabel(c.baselineLabel)) + (when ? " (" + when + ")" : "") + ": " +
      (parts.length ? parts.join(" · ") : "keine messbare Veränderung");
  } else if (r.trend) {
    sub = "Gegenüber den " + r.trend.olderN + " Versuchen davor: <span class=\"" + (r.trend.delta >= 0 ? "up" : "down") + "\">Quote " +
      sign(Math.round(r.trend.delta * 100), " %") + "</span>";
  }
  let html = '<div class="rp-hero"><div class="rp-hero-main">' + main + "</div>" +
    (sub ? '<div class="rp-hero-sub">' + sub + "</div>" : "") + "</div>";

  // ---- 2. Drei Spalten
  const weak = (r.weaknesses || []).filter((t) => t.delta < 0).sort((a, b) => a.delta - b.delta);
  let better = [];
  if (c && c.motifs) {
    better = Object.values(c.motifs).filter((m) => m && m.eloDelta > 0)
      .sort((a, b) => b.eloDelta - a.eloDelta).slice(0, 4).map((m) => [m.label || m.token || "?", "+" + m.eloDelta + " Elo"]);
  }
  if (!better.length) {
    better = (r.strengths || []).filter((t) => t.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 3)
      .map((t) => [t.label, "+" + Math.round(t.delta * 100) + " %"]);
  }
  const li = (rows, empty) => rows.length
    ? rows.map((x) => '<div class="rp-li"><span>' + esc(x[0]) + "</span><span>" + esc(x[1]) + "</span></div>").join("")
    : '<p class="rp-none">' + empty + "</p>";
  const betterNote = c && c.motifs ? "Elo seit dem Messpunkt" : "über Erwartung für deine Elo";
  const acts = [];
  if (weak[0]) acts.push('<button type="button" class="ghost-btn small" data-rp="block" data-tok="' + esc(weak[0].token) + '">' +
    esc(weak[0].label) + " üben (10)</button>");
  if (weak.length > 1) acts.push('<button type="button" class="ghost-btn small" data-rp="block" data-tok="">Alle ' +
    Math.min(weak.length, 12) + " Schwächen im Block</button>");
  if (lastExam && !lastExam.passed) acts.push('<button type="button" class="ghost-btn small" data-rp="exam" data-level="' +
    lastExam.level + '">Prüfung ' + lastExam.level + " wiederholen</button>");
  else acts.push('<button type="button" class="ghost-btn small" data-rp="test">Schwächen-Test starten</button>');
  html += '<div class="rp3">' +
    '<div class="rp-col good"><h4>Besser geworden</h4>' + li(better, "Noch nichts messbar.") +
      (better.length ? '<p class="rp-none">' + betterNote + "</p>" : "") + "</div>" +
    '<div class="rp-col bad"><h4>Hakt noch</h4>' +
      li(weak.slice(0, 3).map((t) => [t.label, sign(Math.round(t.delta * 100), " %")]), "Keine Ausreißer nach unten.") +
      (weak.length ? '<p class="rp-none">unter Erwartung für deine Elo</p>' : "") + "</div>" +
    '<div class="rp-col rp-col-act"><h4>Als Nächstes</h4>' + acts.join("") + "</div></div>";

  // ---- 3. Messungen
  const meas = [];
  if (lastTest) {
    const pct = Math.round((lastTest.correct / lastTest.n) * 100);
    meas.push((lastTest.kind === "weakness" ? "Schwächen-Test" : "Allround-Test") + " " + lastTest.correct + "/" + lastTest.n +
      " (" + pct + " %, Ø " + lastTest.avgElo + ")");
  }
  if (lastExam) {
    meas.push('<span class="' + (lastExam.passed ? "good" : "bad") + '">Prüfung ' + lastExam.level + ": " +
      lastExam.correct + "/" + lastExam.total + ", " + (lastExam.passed ? "bestanden" : "nicht bestanden") + "</span>");
  }
  if (meas.length) html += '<p class="rp-meas">Letzte Messungen: ' + meas.join(" · ") + "</p>";

  // ---- 4. Details
  const det = (title, small, body) => '<details class="rp-det"><summary><span>' + title +
    (small ? "<small>" + small + "</small>" : "") + '</span></summary><div class="rp-body">' + body + "</div></details>";
  const items = (r.weaknesses || []).concat(r.strengths || []);
  if (items.length) {
    const tbl = '<table class="ledger-table"><thead><tr><th>Motiv</th><th class="num">Elo</th>' +
      '<th class="num">Quote</th><th class="num">Erw.</th><th class="num">Diff.</th><th></th></tr></thead><tbody>' +
      items.map((t) => {
        const d = Math.round(t.delta * 100), col = d >= 0 ? "var(--good)" : "var(--bad)";
        return "<tr><td class='lt-theme'>" + esc(t.label) + '</td><td class="num">' + (t.elo || "-") + "</td>" +
          '<td class="num">' + Math.round(t.accuracy * 100) + '%</td><td class="num">' + Math.round(t.expected * 100) +
          '%</td><td class="num" style="color:' + col + ';font-weight:600">' + (d >= 0 ? "+" : "") + d +
          '%</td><td style="width:70px"><div class="lt-bar"><div class="lt-bar-fill" style="width:' + Math.min(Math.abs(d), 100) +
          "%;background:" + col + '"></div></div></td></tr>';
      }).join("") + "</tbody></table>";
    html += det("Alle Motive", items.length + " · Quote gegen Erwartung", tbl);
  }
  if (c && c.motifs) {
    const mv = Object.values(c.motifs).filter((m) => m && m.eloDelta != null &&
        (m.eloDelta !== 0 || Math.round((m.accuracyDelta || 0) * 100) !== 0))
      .sort((a, b) => Math.abs(b.eloDelta) - Math.abs(a.eloDelta));
    if (mv.length) {
      html += det("Veränderung je Motiv", mv.length + " seit dem Messpunkt",
        '<table class="ledger-table"><thead><tr><th>Motiv</th><th class="num">Elo</th><th class="num">Quote</th></tr></thead><tbody>' +
        mv.map((m) => {
          const ad = Math.round((m.accuracyDelta || 0) * 100);
          return "<tr><td class='lt-theme'>" + esc(m.label || m.token || "?") + '</td><td class="num" style="color:' +
            (m.eloDelta >= 0 ? "var(--good)" : "var(--bad)") + ';font-weight:600">' + (m.eloDelta >= 0 ? "+" : "") + m.eloDelta +
            '</td><td class="num">' + (ad >= 0 ? "+" : "") + ad + "%</td></tr>";
        }).join("") + "</tbody></table>");
    }
  }
  const feats = r.features || [];
  const plyLine = (r.failPly || []).length
    ? '<p class="rp-inline">' + r.failPly.map((p) => '<span class="elo-item">Zug ' + Math.ceil((p.ply + 1) / 2) + ": " + p.n + "</span>").join(" ") + "</p>"
    : "";
  if (feats.length || plyLine) {
    const ft = feats.length
      ? '<table class="ledger-table"><thead><tr><th>Merkmal</th><th class="num">Fälle</th><th class="num">Quote</th><th class="num">Zeit</th></tr></thead><tbody>' +
        feats.map((f) => "<tr><td>" + esc(f.label) + '</td><td class="num">' + f.n + '</td><td class="num">' + Math.round(f.accuracy * 100) +
          '%</td><td class="num">' + (f.medianSec != null ? f.medianSec + "s" : "-") + "</td></tr>").join("") + "</tbody></table>"
      : "";
    const worst = feats.slice().sort((a, b) => a.accuracy - b.accuracy)[0];
    html += det("Ausführung und Fehlerort", worst ? "schwach bei " + esc(worst.label) : "",
      ft + (plyLine ? '<h4 class="rp-sub">Wo es scheitert</h4>' + plyLine : ""));
  }
  const at = r.attemptTypes || {}, tq = r.timeQuality || {}, mm = r.motifMultiplicity || {};
  const ts = (x) => ((x && x.n) || 0) + " (" + Math.round(((x && x.accuracy) || 0) * 100) + "%)";
  const rows = [
    ["Neue Aufgaben", ts(at.new)], ["Wiederholungen", ts(at.repeat)], ["Tests", ts(at.test)],
    ["Prüfungen (ohne Elo)", ts(at.exam)], ["Einzelmotiv", ts(mm.single)], ["Mehrfachmotiv", ts(mm.multi)],
    ["Über " + (tq.limitSec || 120) + " s", String(tq.overLimit || 0)], ["Vermutlich unterbrochen", String(tq.interrupted || 0)],
    ["Wiederholungsfehler", r.repeat ? r.repeat.repeatAttempts + " von " + r.repeat.failedAttempts : "0"],
    ["Offene Fehler", String(r.openMistakes || 0)],
  ].filter((x) => !/^0( \(0%\))?$/.test(x[1]) && !/^0 von /.test(x[1]));
  const short = [["neu", at.new], ["Wdh.", at.repeat], ["Test", at.test], ["Prüfung", at.exam]]
    .filter((x) => x[1] && x[1].n).map((x) => x[1].n + " " + x[0]).join(" · ");
  html += det("Datenbasis", short, rows.length
    ? '<div class="rp-basis-grid">' + rows.map((x) => "<span><i>" + x[0] + "</i><b>" + x[1] + "</b></span>").join("") + "</div>"
    : '<p class="stat-empty">Noch keine Versuche im Zeitraum.</p>');
  if (!document.getElementById("rp-v167-css")) {
    const st = document.createElement("style");
    st.id = "rp-v167-css";
    st.textContent = ".rp-basis-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px 14px;" +
      "font-size:11.5px;margin:2px 0 4px}.rp-basis-grid span{display:flex;justify-content:space-between;gap:8px;" +
      "padding:3px 0;border-bottom:1px solid color-mix(in srgb,var(--muted) 15%,transparent)}" +
      ".rp-basis-grid span i{font-style:normal;color:var(--muted)}.rp-basis-grid span b{font-weight:600;" +
      "font-family:'JetBrains Mono',monospace;font-size:11px}";
    document.head.appendChild(st);
  }
  box.innerHTML = html;
  box.querySelectorAll("[data-rp]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.rp;
    if (k === "block") { if (window.__startBlock) window.__startBlock(b.dataset.tok || null, 10); }
    else if (k === "exam") startExam(+b.dataset.level);
    else if (k === "test") startTest("weakness");
  }));
}

async function loadReport() {
  const box = document.getElementById("report-body");
  const sum = document.getElementById("report-summary");
  if (box) box.innerHTML = '<p class="stat-empty">Lade ...</p>';
  if (sum) sum.innerHTML = "";
  try {
    const baseParam = reportBaseline && reportBaseline !== "none" ? "&baseline=" + reportBaseline : "";
    const url = "/api/report?scope=" + reportScope + baseParam;
    let [r, testRuns, examLast, snaps] = await Promise.all([
      (await fetch(url)).json(),
      (await fetch("/api/test/runs?limit=1")).json().catch(() => ({ runs: [] })),
      (await fetch("/api/exam/last-result")).json().catch(() => ({})),
      (await fetch("/api/report/snapshots")).json().catch(() => [])
    ]);
    const lastTest = (testRuns && testRuns.runs && testRuns.runs[0]) || null;
    const lastExam = (examLast && examLast.level) ? examLast : null;
    const note = document.getElementById("report-compare-note");
    if (note) {
      const parts = [];
      if (lastTest) {
        const pct = Math.round((lastTest.correct / lastTest.n) * 100);
        parts.push("Letzter Test: " + pct + " %, Ø " + lastTest.avgElo);
      }
      if (lastExam) {
        const epct = Math.round((lastExam.correct / lastExam.total) * 100);
        parts.push("Prüfung " + lastExam.level + ": " + epct + " %" + (lastExam.passed ? " ✓" : " ✗"));
      }
      if (r.compare && r.compare.baselineLabel) {
        parts.push("Vergleich: " + niceSnapLabel(r.compare.baselineLabel));
      }
      note.textContent = "";   // v160: steht jetzt als Chip-Zeile im Bericht
      note.hidden = true;
    }
    const compatibleSnaps = (snaps || []).filter((s) =>
      s.scope === r.scope && s.reportVersion === r.reportVersion);
    // v161: automatischer Vergleich nicht gegen einen Messpunkt von eben (z. B. direkt nach
    // einer Pruefung - dann waeren alle Unterschiede 0), sondern gegen den davor
    if (reportBaseline === "none") r.compare = null;
    else if (!reportBaseline && r.compare && r.compare.baselineTs &&
             Date.now() - new Date(r.compare.baselineTs).getTime() < 15 * 60000) {
      const older = compatibleSnaps
        .filter((s) => s.id !== r.compare.baselineId && Date.now() - new Date(s.ts).getTime() >= 15 * 60000)
        .sort((a, b) => new Date(b.ts) - new Date(a.ts))[0];
      if (older) {
        try { r = await getJSON(url + "&baseline=" + older.id); } catch { r.compare = null; }
      } else r.compare = null;
    }
    populateSnapshotSelect(compatibleSnaps);
    renderReport(r, lastTest, lastExam);
  } catch {
    if (box) box.innerHTML = '<p class="stat-empty">Bericht konnte nicht geladen werden.</p>';
  }
}

function populateSnapshotSelect(snaps) {
  const sel = document.getElementById("snapshot-select");
  if (!sel) return;
  const cur = sel.value;
  const groupBy = reportSnapGroup === "month" ? "month" : "week";
  const periods = {};
  for (const s of snaps) {
    const d = new Date(s.ts);
    let key, label;
    if (groupBy === "month") {
      key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      const months = ["Jan", "Feb", "Mrz", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
      label = months[d.getMonth()] + " " + d.getFullYear();
    } else {
      const wk = Math.ceil((d - new Date(d.getFullYear(), 0, 1)) / 86400000 / 7);
      key = d.getFullYear() + "-W" + String(wk).padStart(2, "0");
      label = "KW " + wk + ", " + d.getFullYear();
    }
    if (!periods[key]) periods[key] = { label: label, types: {} };
    const info = snapshotTypeInfo(s);
    if (!periods[key].types[info.key] || s.id > periods[key].types[info.key].id) {
      periods[key].types[info.key] = { id: s.id, display: info.display };
    }
  }
  let html = '<option value="">Automatisch (letzter Messpunkt)</option><option value="none">Kein Vergleich</option>';
  const sorted = Object.keys(periods).sort().reverse();
  for (const key of sorted) {
    const p = periods[key];
    const entries = Object.values(p.types);
    if (!entries.length) continue;
    html += '<optgroup label="' + escHtml(p.label) + '">';
    for (const e of entries) {
      html += '<option value="' + e.id + '"' + (cur == e.id ? " selected" : "") + ">" + e.display + "</option>";
    }
    html += "</optgroup>";
  }
  sel.innerHTML = html;
  // Vergleichs-Snapshots speichert das Backend nur fuer den Zeitraum "Gesamt"
  const none = !snaps.length;
  sel.disabled = none;
  sel.title = none ? (reportScope === "all" ? "Noch kein Test/Pruefung gespeichert"
    : "Vergleich nur im Zeitraum Gesamt") : "";
  if (none && reportScope !== "all") sel.innerHTML = '<option value="">nur bei Gesamt</option>';
}

function openReport() {
  // Der Trainingsbericht liegt im Tab "overview" (Langzeitauswertung), nicht
  // in "analyse". Vorher wurde der falsche Tab geoeffnet -> kein Bericht.
  switchTab("overview");
  const sec = document.getElementById("sec-training");
  const h = document.querySelector('.collapser[data-target="sec-training"]');
  if (sec && sec.classList.contains("hidden")) {
    sec.classList.remove("hidden");
    if (h) h.classList.remove("collapsed");
  }
  loadReport();
  if (sec && sec.scrollIntoView) {
    requestAnimationFrame(() => sec.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
}

// ---- Meldungstexte (v154): Vorlagen aus msg_texts.js, Aenderungen aus dem Meldungs-Labor ----
function tx(key, vars) {
  const en = window.__lang === "en";
  let t = null;
  try { t = localStorage.getItem("msgText:" + (en ? "en:" : "") + key); } catch { /* */ }
  if (t == null) {
    const e = (window.__MSG_TEXTS || {})[key];
    t = e ? (en && e.en ? e.en : e.text) : key;
  }
  return String(t).replace(/\{(\w+)\}/g, (m, n) => (vars && vars[n] != null ? String(vars[n]) : m));
}
window.__tx = tx;

// ---- Nachrichtenfenster ----
const MSG_CATS = {
  move:      { label: "Zug-Feedback",      def: false },
  result:    { label: "Puzzle-Ergebnisse", def: true },
  milestone: { label: "Meilensteine",      def: true },
  utm:       { label: "UTM",               def: true },
  help:      { label: "Erklärungen",       def: true },
  event:     { label: "Hinweise",           def: true },
};
// Linke Spalte: was gerade am Brett passiert. Rechte Spalte: Ereignisse,
// Meilensteine, Hinweise und Warnungen (auch fuer kuenftige Meldungen).
const MSG_EVENT_CATS = { milestone: 1, utm: 1, help: 1, event: 1 };
const MSG_ICONS = { good: "\u2713", bad: "\u2715", warn: "!", info: "i" };
function msgEnabled(cat) {
  const v = localStorage.getItem("msgCat:" + cat);
  if (v === null) return MSG_CATS[cat] ? MSG_CATS[cat].def : true;
  return v === "1";
}
function pushMessage(text, kind, cat, force) {
  cat = cat || "move";
  if (!force && !msgEnabled(cat)) return;          // keine Zeile mehr unter dem Brett
  const toEvents = !!MSG_EVENT_CATS[cat];
  const box = document.getElementById(toEvents ? "msg-events" : "messages") ||
    document.getElementById("messages");
  if (!box || !text) return;
  const el = document.createElement("div");
  const k = kind || (cat === "milestone" ? "star" : cat === "help" ? "info" : "");
  el.className = "msg" + (k ? " msg-" + k : "") + " cat-" + cat;
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const ic = k === "star" ? "\u2605" : (MSG_ICONS[k] || "\u00b7");
  el.innerHTML = '<span class="msg-ic" aria-hidden="true">' + ic + '</span>' +
    '<span class="msg-time">' + time + '</span><span class="msg-text">' + text + "</span>";
  box.prepend(el);
  while (box.children.length > 40) box.lastChild.remove();
  const cnt = document.getElementById(toEvents ? "msg-events-count" : "msg-count");
  if (cnt) cnt.textContent = box.children.length;
}
// ===== Matt-Animation =====================================================
// 3D: board3d laesst den Koenig umkippen. 2D: der Koenig kippt per CSS, das
// Schachfeld leuchtet ohnehin rot. In beiden Faellen ein kurzer Schriftzug.
// Aufruf ohne Argumente nimmt den Koenig der Seite am Zug (= mattgesetzt).
window.__mateFx = function (opts) {
  opts = opts || {};
  const st = ground && ground.state;
  if (!st) return;
  let king = opts.king;
  if (!king) {
    for (const [k, p] of st.pieces) if (p.role === "king" && p.color === st.turnColor) king = k;
  }
  if (!king) return;
  const attacker = opts.attacker || (st.lastMove || [])[1];
  const b3 = window.__board3d;
  const in3d = !!(b3 && b3.isActive && b3.isActive() && b3.mate && b3.mate(king, attacker));
  if (!in3d) mate2d(king, attacker);
  showMateBadge(in3d ? 700 : 450);
};

function mate2d(king, attacker) {
  const boardEl = st2dBoard();
  if (!boardEl) return;
  let el = null;
  for (const n of boardEl.querySelectorAll("piece")) if (n.cgKey === king) el = n;
  if (!el) return;
  const kf = king.charCodeAt(0), af = attacker ? attacker.charCodeAt(0) : kf - 1;
  const flip = ground.state.orientation === "black";
  const right = (kf >= af) !== flip;                    // weg von der mattsetzenden Figur
  // v172: nie rotate/scale einzeln auf cg-board piece (dreht die Chessground-Verschiebung mit ->
  // Koenig fliegt). Drehung kommt HINTER das translate von Chessground, also um das eigene Feld.
  const deg = right ? 65 : -65;
  let anim = null;
  setTimeout(() => {
    const base = el.style.transform || "";
    if (!el.animate || !/translate/.test(base)) return;
    anim = el.animate([{ transform: base }, { transform: base + " rotate(" + deg + "deg)" }],
      { duration: 520, easing: "cubic-bezier(.3,.7,.4,1)", fill: "forwards" });
  }, 380);
  // aufraeumen, sobald sich die Stellung aendert (Chessground verwendet Elemente wieder)
  const sig = () => [...ground.state.pieces.keys()].join("");
  const s0 = sig();
  const iv = setInterval(() => {
    if (sig() !== s0) {
      if (anim) { try { anim.cancel(); } catch (_) { /* */ } }
      clearInterval(iv);
    }
  }, 250);
}

function st2dBoard() {
  const st = ground && ground.state;
  return st && st.dom && st.dom.elements ? st.dom.elements.board : document.querySelector("#board cg-board");
}

// Patt: in 3D zucken beide Koenige mit den Schultern, dazu ein ruhiger Schriftzug
window.__stalemateFx = function () {
  const b3 = window.__board3d;
  // 3D: Patt-Geste (und Hinweis) erst, wenn alle Figurenanimationen fertig sind
  if (b3 && b3.isActive && b3.isActive() && b3.stalemate &&
      b3.stalemate(() => showMateBadge(250, "Patt", "\u00bd", "draw"))) return;
  showMateBadge(500, "Patt", "\u00bd", "draw");
};

function showMateBadge(delay, text, sym, cls) {
  const frame = document.querySelector(".board-frame");
  if (!frame) return;
  const old = frame.querySelector(".mate-badge");
  if (old) old.remove();
  const b = document.createElement("div");
  b.className = "mate-badge" + (cls ? " " + cls : "");
  b.innerHTML = '<span class="mb-hash">' + (sym || "#") + "</span>" + (text || "Schachmatt");
  frame.appendChild(b);
  setTimeout(() => b.classList.add("on"), delay || 400);
  setTimeout(() => b.classList.add("off"), (delay || 400) + 1700);
  setTimeout(() => b.remove(), (delay || 400) + 2400);
}

// Fuer andere Skripte (Trainer, Backend-Hinweise): window.__notify("Text", "warn")
window.__notify = (text, kind) => pushMessage(text, kind || "info", "event");
// Meldungs-Labor: Texte im echten Fenster bzw. als Toast ausprobieren
window.__msgTest = (text, kind, cat, asToast) => {
  if (asToast) showToast(text, kind || null);
  else if (cat === "status") setFeedback(text, kind || null);
  else pushMessage(text, kind || null, cat || "event", true);
};

// Event-Labor (event_lab.js): echte Ereignisse ausloesen, ohne etwas zu werten.
// Labor-Puzzles tragen lab: true und werden nie an den Server gemeldet.
window.__evt = {
  tiers: () => TIERS.slice(),
  rankUp: (i, perf) => {
    const t = TIERS[i];
    if (!t) return;
    celebrateRank(t.color, tx(perf ? "rank.perfUp" : "rank.up", { rang: t.name, elo: t.min }) + " (Labor)",
      tx(perf ? "toast.perfUp" : "toast.rankUp", { rang: t.name }));
  },
  glow: () => solvedGlow(),
  chime: () => successChime(),
  sound: (name) => playSound(name),
  glyph: (square, g) => showGlyph(square, g),
  loader: (ms) => { showLoader(); setTimeout(hideLoader, (ms || 2500) + 200); },
  puzzle: (p) => {
    if (testMode || examMode || !ground) return false;
    loadSeq += 1;                              // laufendes Laden verwerfen
    setupPuzzle({ rating: 1500, themes: [], tags: [], firstmove: "solver", ...p, id: "labor", lab: true });
    return true;
  },
  isLab: () => !!(puzzle && puzzle.lab),
};

function renderMsgFilters() {
  const host = document.getElementById("msg-filters");
  if (!host) return;
  host.innerHTML = Object.keys(MSG_CATS).map((c) =>
    '<label class="msg-filter"><input type="checkbox" data-cat="' + c + '"' +
    (msgEnabled(c) ? " checked" : "") + "> " + MSG_CATS[c].label + "</label>").join("");
  host.querySelectorAll("input[data-cat]").forEach((cb) =>
    cb.addEventListener("change", (e) =>
      localStorage.setItem("msgCat:" + e.target.dataset.cat, e.target.checked ? "1" : "0")));
}

function syncMessageWidth() {
  // Frueher endete die Liste am rechten Brettrand. Jetzt nutzen zwei Spalten
  // (Verlauf / Ereignisse) die ganze Breite - nur noch die Hoehe begrenzen.
  const box = document.getElementById("messages");
  if (box) box.style.width = "";
  clampMessageHeight();
}

// Das Nachrichtenfenster darf nicht ueber die Knoepfe unter dem Brett wachsen.
// Rechts (Normalfall) begrenzt die Analyse-Spalte: sie behaelt mind. 220 px.
function msgHeightLimit(curH) {
  const panel = document.getElementById("messages-panel");
  const col = document.querySelector(".board-col");
  if (!panel || !col) return 420;
  const ana = document.getElementById("analysis-col");
  if (ana && !document.body.classList.contains("analysis-hidden") && ana.offsetParent) {
    const room = ana.getBoundingClientRect().height - 220;
    return Math.max(60, Math.min(420, Math.round(curH + room)));
  }
  let bottom = 0;
  col.querySelectorAll(":scope > *").forEach((el) => {
    if (el.hidden || !el.offsetParent) return;
    const r = el.getBoundingClientRect();
    if (r.height > 0) bottom = Math.max(bottom, r.bottom);
  });
  const top = panel.getBoundingClientRect().top;
  return Math.max(60, Math.min(420, Math.round(curH + (top - bottom - 10))));
}

function setMsgHeight(h) {
  const panel = document.getElementById("messages-panel");
  if (panel) panel.style.setProperty("--msg-h", h + "px");
}

function clampMessageHeight() {
  const panel = document.getElementById("messages-panel");
  if (!panel) return;
  const cur = parseInt(getComputedStyle(panel).getPropertyValue("--msg-h"), 10) || 82;
  const lim = msgHeightLimit(cur);
  if (cur > lim) setMsgHeight(lim);
}

function setupMessageResize() {
  const grip = document.getElementById("msg-resize");
  const box = document.getElementById("messages");
  if (!grip || !box) return;
  let startY = 0, startH = 0, max = 420, active = false;
  const MIN = 60;
  grip.addEventListener("pointerdown", (e) => {
    active = true; startY = e.clientY;
    startH = box.getBoundingClientRect().height;
    max = msgHeightLimit(startH);         // einmal pro Ziehen messen
    grip.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!active) return;
    const h = Math.round(Math.max(MIN, Math.min(max, startH + (startY - e.clientY))));
    setMsgHeight(h);
    localStorage.setItem("msgHeight", String(h));
  });
  const stop = () => { active = false; };
  grip.addEventListener("pointerup", stop);
  grip.addEventListener("pointercancel", stop);
  const saved = parseInt(localStorage.getItem("msgHeight") || "0", 10);
  if (saved >= MIN && saved <= 420) setMsgHeight(saved);
  requestAnimationFrame(clampMessageHeight);
}

// Hoehen aus dem echten Layout: Kopfleiste (kann umbrechen) und - bei ausgeblendeter
// Analyse - die Nachrichten unter dem Brett. Daraus rechnet das CSS die Brettgroesse.
function fitLayout() {
  const desk = document.querySelector("main.desk");
  if (!desk) return;
  const root = document.documentElement.style;
  root.setProperty("--desk-top", Math.round(desk.getBoundingClientRect().top + window.scrollY) + "px");
  const panel = document.getElementById("messages-panel");
  const below = document.body.classList.contains("analysis-hidden") && panel && panel.offsetParent;
  root.setProperty("--msg-reserve", below ? (panel.getBoundingClientRect().height + 8) + "px" : "0px");
  requestAnimationFrame(fitBoardColumn);
}

// Zusaetzliche Zeilen unter dem Brett (Auto-/UTM-Statuszeile, Warnungen ...) kennt die
// Formel nicht: tatsaechlichen Ueberstand der linken Spalte messen und das Brett genau
// um so viel verkleinern (bzw. wieder vergroessern, wenn die Zeile verschwindet).
let boardFit = 0;
function fitBoardColumn() {
  const desk = document.querySelector("main.desk");
  const col = document.querySelector(".board-col");
  if (!desk || !col || !col.offsetParent) return;
  const limit = desk.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(desk).paddingBottom) || 0);
  let bottom = 0;
  for (const el of col.children) {
    if (el.hidden || !el.offsetParent) continue;
    bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
  }
  const next = Math.max(0, Math.round(boardFit + bottom - limit));
  if (Math.abs(next - boardFit) > 1) {
    boardFit = next;
    document.documentElement.style.setProperty("--board-fit", boardFit + "px");
  }
}

function setupLayoutFit() {
  fitLayout();
  window.addEventListener("resize", fitLayout);
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => requestAnimationFrame(fitLayout));
    const desk = document.querySelector("main.desk");
    for (let el = desk && desk.previousElementSibling; el; el = el.previousElementSibling) ro.observe(el);
    const panel = document.getElementById("messages-panel");
    if (panel) ro.observe(panel);
    // Zeilen unter/ueber dem Brett kommen und gehen (Statuszeile, Test-Leiste ...)
    const col = document.querySelector(".board-col");
    if (col) for (const el of col.children) if (el.id !== "board") ro.observe(el);
  }
  // Analyse ein-/ausblenden aendert, wo die Nachrichten liegen
  new MutationObserver(() => requestAnimationFrame(() => { fitLayout(); clampMessageHeight(); }))
    .observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

function setupMessageTabs() {
  const panel = document.getElementById("messages-panel");
  if (!panel) return;
  const setTab = (ev) => {
    panel.classList.toggle("tab-events", ev);
    localStorage.setItem("msgTab", ev ? "events" : "log");
  };
  const heads = panel.querySelectorAll(".msg-col-head");
  if (heads[0]) heads[0].addEventListener("click", () => setTab(false));
  if (heads[1]) heads[1].addEventListener("click", () => setTab(true));
  setTab(localStorage.getItem("msgTab") === "events");
  const ft = document.getElementById("msg-filter-toggle");
  if (ft) ft.addEventListener("click", () => panel.classList.toggle("show-filters"));
}

function setupMessages() {
  setupLayoutFit();
  setupMessageTabs();
  renderMsgFilters();
  syncMessageWidth();
  setupMessageResize();
  window.addEventListener("resize", syncMessageWidth);
  const board = document.getElementById("board");
  if (board && window.ResizeObserver) new ResizeObserver(syncMessageWidth).observe(board);
  const t = document.getElementById("messages-toggle");
  const panel = document.getElementById("messages-panel");
  if (t && panel) {
    const apply = (off) => {
      panel.classList.toggle("collapsed", off);
      t.textContent = off ? "Einblenden" : "Ausblenden";
      localStorage.setItem("msgCollapsed", off ? "1" : "0");
    };
    apply(localStorage.getItem("msgCollapsed") === "1");
    t.addEventListener("click", () => apply(!panel.classList.contains("collapsed")));
  }
}

let utmPrev = null;
function utmMilestones(p) {
  const b = p.utmBars || {};
  const cur = { ein: (b.einstufung || {}).done || 0,
                mea: (b.vermessung || {}).done || 0, phase: p.utmPhase };
  if (utmPrev) {
    if (cur.ein > utmPrev.ein) {
      pushMessage(tx("utm.stable", { n: cur.ein }), "good", "utm");
      showToast(tx("toast.utmStable", { n: cur.ein }), "good");
    }
    if (cur.mea > utmPrev.mea)
      pushMessage(tx("utm.breakpoint"), null, "utm");
    if (cur.phase !== utmPrev.phase) {
      pushMessage(tx("utm.phase", { phase: utmPhaseLabel(cur.phase) }), null, "utm");
      showToast(tx("toast.utmPhase", { phase: utmPhaseLabel(cur.phase) }), null);
    }
  }
  utmPrev = cur;
}

// ---- Fehlerprofil (A Insight / B Faktoren / C Kombinationen / D Beispiele) ----
let detailData = null, detailMotif = null, detailDays = null;   // v155: Standard "Gesamt" (Muster brauchen Masse)
let detailRawOpen = false;
document.addEventListener("toggle", (e) => {
  if (e.target && e.target.classList && e.target.classList.contains("detail-raw")) detailRawOpen = e.target.open;
}, true);
let detailFilter = [], detailShowAll = false, detailSort = { key: "ts", dir: -1 };
let detailCrossX = "len", detailCrossY = "speed";
const DETAIL_ROW_LIMIT = 50;

                      // max. Auspraegungen je Achse
                       // ab so vielen Faellen ist eine Zelle belastbar

// Kreuztabelle: Absolutwert oder Abweichung von der eigenen Grundlinie.
let detailCrossMode = "abs";              // "abs" | "delta"
let detailCrossAuto = true;               // bis der Nutzer selbst Achsen waehlt

                       // ab so vielen Faellen ist eine Auspraegung belastbar

function dimSelect(id, cur) {
  return `<select class="db-sel" id="${id}">` +
    CROSS_DIMS.map((d) => `<option value="${d.key}"${d.key === cur ? " selected" : ""}>${d.label}</option>`).join("") +
    `</select>`;
}

function zoneB(records) {
  const ax = crossAxis(records, detailCrossX), ay = crossAxis(records, detailCrossY);
  const xs = ax.vals, ys = ay.vals;
  const { cell, base } = crossCells(records, detailCrossX, detailCrossY);
  const modeSwitch =
    `<div class="shadow-switch db-mode" id="db-mode">` +
    `<button type="button" data-mode="abs"${detailCrossMode === "abs" ? ' class="on"' : ""}>Absolut</button>` +
    `<button type="button" data-mode="delta"${detailCrossMode === "delta" ? ' class="on"' : ""}>Abweichung</button>` +
    `</div>`;
  let html = `<div class="db-controls">${dimSelect("db-x", detailCrossX)} &times; ` +
             `${dimSelect("db-y", detailCrossY)}${modeSwitch}</div>`;
  if (detailCrossX === detailCrossY) {
    return html + `<p class="stat-empty">Bitte zwei verschiedene Faktoren waehlen.</p>`;
  }
  if (!xs.length || !ys.length) {
    return html + `<p class="stat-empty">Fuer diese Kombination liegen keine Daten vor.</p>`;
  }
  // Punkt 3 (Teil): korrekte Beschriftung auch fuer Motiv/Seite/Wochentag.
  const xLabel = (CROSS_DIMS.find((d) => d.key === detailCrossX) || {}).label || "";
  const yLabel = (CROSS_DIMS.find((d) => d.key === detailCrossY) || {}).label || "";
  const selX = (detailFilter.find((f) => f.dim === detailCrossX) || {}).val;
  const selY = (detailFilter.find((f) => f.dim === detailCrossY) || {}).val;

  html += `<table class="db-grid"><thead><tr>` +
    `<th class="db-corner"><span class="cx">${xLabel} \u2192</span>` +
    `<span class="cy">\u2193 ${yLabel}</span></th>` +
    xs.map((x) => `<th class="db-col"><span>${x}</span></th>`).join("") + `</tr></thead><tbody>`;
  let thinCount = 0;
  ys.forEach((y) => {
    html += `<tr><th class="db-row">${y}</th>` + xs.map((x) => {
      const e = cell[x + "|" + y];
      const on = (x === selX && y === selY) ? " sel" : "";
      if (!e) return `<td class="db-cell empty">-</td>`;
      const rate = e[1] / e[0];
      // Punkt 3: zu duenne Zellen werden nicht eingefaerbt, sondern schraffiert.
      if (e[0] < CELL_MIN) {
        thinCount++;
        return `<td class="db-cell db-thin${on}" data-x="${x}" data-y="${y}" ` +
          `title="${e[1]}/${e[0]} Fehler \u2013 zu wenige Faelle">` +
          `${Math.round(rate * 100)}%<em>${e[0]}</em></td>`;
      }
      const d = rate - base;
      const bg = detailCrossMode === "delta" ? deltaColor(d) : heatColor(rate);
      const txt = detailCrossMode === "delta"
        ? (d >= 0 ? "+" : "\u2212") + Math.round(Math.abs(d) * 100)
        : Math.round(rate * 100) + "%";
      const tip = `${e[1]}/${e[0]} Fehler \u00b7 ${Math.round(rate * 100)} % \u00b7 ` +
        `Grundlinie ${Math.round(base * 100)} %`;
      return `<td class="db-cell${on}" data-x="${x}" data-y="${y}" ` +
        `style="background:${bg};color:#12151a;font-weight:600" title="${tip}">${txt}<em>${e[0]}</em></td>`;
    }).join("") + `</tr>`;
  });
  html += `</tbody></table>`;

  const hid = ax.hidden + ay.hidden;
  const legend = detailCrossMode === "delta"
    ? `Zahl = <b>Abweichung</b> in Prozentpunkten von deiner Grundlinie ` +
      `(${Math.round(base * 100)} % Fehler). Rot = schlechter als du im Schnitt, blau = besser.`
    : `Zahl = <b>Fehlerquote</b>, klein = Anzahl Versuche. Gruen wenig, rot viele Fehler.`;
  html += `<p class="db-legend">${legend}` +
          (thinCount ? ` ${thinCount} Zelle${thinCount === 1 ? "" : "n"} ausgegraut ` +
                       `(unter ${CELL_MIN} F\u00e4llen nicht belastbar).` : "") +
          (hid ? ` ${hid} seltene Auspraegung${hid === 1 ? "" : "en"} ausgeblendet ` +
                 `(nur die ${CROSS_MAX} haeufigsten je Achse).` : "") +
          ` Klick auf eine Zelle filtert die Abschnitte darunter.</p>`;
  return html;
}

// Zentrale Filterung - wird von renderDetail einmal angewandt und an alle
// nachgelagerten Abschnitte weitergereicht.
function applyDetailFilter(records) {
  let recs = records || [];
  detailFilter.forEach((f) => { recs = recs.filter((r) => r[f.dim] === f.val); });
  return recs;
}

function zoneC(records) {
  let recs = (records || []).filter((r) => (detailShowAll ? true : !r.correct));
  if (!recs.length) {
    return '<p class="stat-empty">Keine Aufgaben in dieser Auswahl.</p>';
  }
  const sk = detailSort.key, dir = detailSort.dir;
  recs = recs.slice().sort((a, b) => {
    let x = a[sk], y = b[sk]; if (x == null) x = ""; if (y == null) y = "";
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
  const cols = [["ts", "Datum"], ["motif", "Motiv"], ["len", "Laenge"], ["rating", "Elo"],
                ["sec", "Zeit"], ["ply", "Fehlerort"], ["phase", "Phase"], ["side", "Seite"], ["played", "Gespielt"]];
  const head = cols.map(([k, l]) =>
    `<th data-sort="${k}">${l}${detailSort.key === k ? (dir < 0 ? " \u25be" : " \u25b4") : ""}</th>`).join("");
  const body = recs.slice(0, DETAIL_ROW_LIMIT).map((r) => {
    const sec = r.secLabel || (r.sec != null ? r.sec + "s" : "-");
    const ply = r.ply != null ? (r.plyClass + " (" + r.ply + ")") : "-";
    const side = r.side === "w" ? "Weiss" : r.side === "b" ? "Schwarz" : "-";
    // Lichess-Link nur fuer Lichess-Puzzles - eigene Sammlungen gibt es dort nicht
    const link = isLichessId(r.puzzleId) ? `<a href="https://lichess.org/training/${r.puzzleId}" target="_blank" rel="noopener" title="Auf Lichess ansehen">\u2197</a>` : "";
    return `<tr class="${r.correct ? "" : "dc-fail"}"><td>${(r.ts || "").slice(0, 10)}</td><td>${r.motif}</td>` +
      `<td>${r.len || "-"}</td><td class="num">${r.rating}</td><td class="num">${sec}</td><td>${ply}</td>` +
      `<td>${r.phase || "-"}</td><td>${side}</td><td>${r.played || "-"}</td><td class="dc-act">${link}${redoBtn(r.puzzleId)}</td></tr>`;
  }).join("");
  return `<table class="dc-table"><thead><tr>${head}<th></th></tr></thead><tbody>${body}</tbody></table>` +
    (recs.length > DETAIL_ROW_LIMIT
      ? `<p class="stat-empty">${DETAIL_ROW_LIMIT} von ${recs.length} angezeigt.</p>` : "");
}

function renderDetail() {
  const box = document.getElementById("detail-body");
  if (!box || !detailData) return;
  const recs = detailData.records || [];
  const title = document.getElementById("detail-title");
  if (title) {
    title.textContent = "Fehlerprofil" +
      (detailData.motifLabel ? " · " + detailData.motifLabel : " · alle Motive");
  }
  if (!recs.length) {
    box.innerHTML = '<div class="detail-stack"><section class="detail-section"><p class="stat-empty">Keine Daten im gewählten Zeitraum.</p></section></div>';
    return;
  }
  const s = detailData.summary || {};
  const overLimit = s.overLimit || 0;
  const interrupted = s.interrupted || 0;
  const timeQuality = overLimit
    ? ` · ${overLimit} &gt; 120 s${interrupted ? ` · ${interrupted} unterbrochen` : ""}`
    : (interrupted ? ` · ${interrupted} unterbrochen` : "");
  // Punkt 1: Der Filter wirkt jetzt wirklich. Die Kreuztabelle bleibt bewusst
  // auf der vollen Menge - sie ist das Navigationsmittel und wuerde sonst auf
  // die eine angeklickte Zelle zusammenschrumpfen. Alles darunter ist gefiltert.
  const view = applyDetailFilter(recs);
  const filterInfo = detailFilter.length
    ? `<div class="dc-filterbar"><span class="dc-filter-tags">Gefiltert: ` +
      detailFilter.map((f) => {
        const dim = CROSS_DIMS.find((d) => d.key === f.dim);
        return `<b>${dim ? dim.label : f.dim}: ${f.val}</b>`;
      }).join(" \u00d7 ") +
      ` \u2013 ${view.length} von ${recs.length} Aufgaben</span>` +
      `<button class="ghost-btn small" id="dc-clear" type="button">Filter zurücksetzen</button></div>`
    : "";

  const vFails = view.filter((r) => !r.correct).length;
  const vAcc = view.length ? 1 - vFails / view.length : 0;
  const filteredLine = detailFilter.length
    ? `<p class="detail-summary detail-summary-sub">In der Auswahl: ${view.length} Aufgaben · ` +
      `<b>${vFails} Fehler</b> · Trefferquote ${Math.round(vAcc * 100)} %</p>`
    : "";

  // v155: oben die automatischen Erkenntnisse (insights.js), Rohdaten eingeklappt
  const ins = typeof window.__errInsights === "function" ? window.__errInsights(recs) : null;
  box.innerHTML =
    `<div class="detail-stack">` +
      `<section class="detail-section detail-section-a" data-zone="A">` +
        `<div class="detail-section-head"><span class="detail-zone-label">Erkenntnisse</span>` +
          `<h3 class="sub-title">Was dein Spiel ausmacht</h3></div>` +
        (ins ? ins.html : "") +
        `<p class="gen-hint">Median ${s.medianSec != null ? s.medianSec + " s" : "–"}${timeQuality}</p>` +
        filteredLine +
      `</section>` +
      `<details class="detail-raw"${detailRawOpen ? " open" : ""}><summary>Rohdaten & Kreuztabelle</summary>` +
      `<section class="detail-section detail-section-b" data-zone="B">` +
        `<div class="detail-section-head"><span class="detail-zone-label">B · Faktoren</span>` +
          `<h3 class="sub-title">Verteilungen</h3></div>` +
        `<div class="detail-section-body">` +
          `<h4 class="dist-heat-title">Kreuztabelle \u2013 wo sich zwei Faktoren treffen</h4>` +
          `<div class="dist-heat">${zoneB(recs)}</div>${filterInfo}` +
          `<h4 class="dist-heat-title">Einzelfaktoren</h4>${distributionProse(view)}</div>` +
      `</section>` +
      `<section class="detail-section detail-section-c" data-zone="C">` +
        `<div class="detail-section-head"><span class="detail-zone-label">C · Auffälligkeiten</span>` +
          `<h3 class="sub-title">Was auffällt</h3></div>` +
        `<p class="gen-hint detail-section-note">Automatisch erkannte Muster (ab ${DIST_MIN} Fällen).</p>` +
        `<div class="detail-section-body"><div id="detail-findings" class="findings-list"><p class="stat-empty">Auffälligkeiten werden gesucht …</p></div></div>` +
      `</section>` +
      `</details>` +
      // Punkt 2: Zone D - die konkreten Aufgaben hinter dem Muster.
      `<section class="detail-section detail-section-d" data-zone="D">` +
        `<div class="detail-section-head"><span class="detail-zone-label">D · Beispiele</span>` +
          `<h3 class="sub-title">Einzelne Aufgaben</h3></div>` +
        `<div class="detail-section-body">` +
          `<label class="dc-toggle"><input type="checkbox" id="dc-all"${detailShowAll ? " checked" : ""}> ` +
          `auch gelöste Aufgaben zeigen</label>` +
          zoneC(view) +
        `</div>` +
      `</section>` +
    `</div>`;
  // Automatische Auswertung (detail_insights.js) einhaengen
  window.__detailRecords = recs;
  // Bruecke: app.js ist ein ES-Modul, seine Funktionen sind nicht global.
  // Ein Klick auf eine Erkenntnis setzt damit denselben Filter wie ein
  // Klick auf eine Zelle der Kreuztabelle.
  window.__setDetailFilter = (filter) => {
    if (!Array.isArray(filter) || !filter.length) return;
    const same = detailFilter.length === filter.length &&
      filter.every((f) => detailFilter.some((g) => g.dim === f.dim && g.val === f.val));
    detailFilter = same ? [] : filter.filter((f) => f && f.dim && f.val != null);
    // Achsen der Kreuztabelle auf den Befund stellen, damit man ihn dort sieht.
    if (!same && filter.length === 2) {
      detailCrossX = filter[0].dim;
      detailCrossY = filter[1].dim;
      detailCrossAuto = false;
    }
    renderDetail();
  };
  if (typeof window.__detailInsights === "function") {
    try { window.__detailInsights(recs); } catch (e) { console.warn(e); }
  }
  loadFindings();
}
// ---- FD-4: Auffaelligkeiten (automatische Meldungen, GET /api/findings) ----
let detailFindingsCache = {};
function renderFindings(list) {
  const solid = (list || []).filter((f) => f.detail && f.detail.n >= DIST_MIN);
  if (!solid.length) return "";   // nichts Belastbares: Bereich bleibt versteckt (syncFindingsZone)
  const col = { acc_threshold: "#d05a5a", motif_weak: "#d05a5a", time_rise: "#d98b4a",
                impulsive: "#d98b4a", strength: "#63b57e" };
  return '<div class="findings-list">' + solid.map((f) => {
    const c = col[f.kind] || "#8aa0b4";
    const n = (f.detail && f.detail.n) ? ` <span class="find-n">${f.detail.n} Fälle</span>` : "";
    return `<div class="find-card find-${f.kind}" style="--fc:${c}"><span class="find-dot"></span>` +
           `<span class="find-msg">${f.message}${n}</span></div>`;
  }).join("") + '</div>';
}
// Zone C nur zeigen, wenn dort etwas steht: Auffaelligkeiten oder der Block aus
// detail_insights.js. Kommt spaeter etwas dazu, erscheint der Bereich wieder.
function syncFindingsZone() {
  const box = document.getElementById("detail-findings");
  if (!box) return;
  const empty = !box.innerHTML.trim();
  box.style.display = empty ? "none" : "";
  const sec = box.closest(".detail-section-c");
  if (!sec) return;
  const others = [...box.parentElement.children].some((el) => el !== box && !el.hidden && el.style.display !== "none");
  sec.style.display = empty && !others ? "none" : "";
}
if (window.PT && window.PT.onUiChange) window.PT.onUiChange(syncFindingsZone);
async function loadFindings() {
  const box = document.getElementById("detail-findings");
  if (!box) return;
  const d = document.querySelector("#detail-days button.on")?.dataset.days || "";
  if (detailFindingsCache[d]) { box.innerHTML = renderFindings(detailFindingsCache[d]); syncFindingsZone(); return; }
  try {
    const data = await getJSON("/api/findings" + (d ? "?days=" + d : ""));
    detailFindingsCache[d] = data.findings || [];
    box.innerHTML = renderFindings(detailFindingsCache[d]); syncFindingsZone();
  } catch {
    box.innerHTML = '<p class="stat-empty">Auffälligkeiten konnten nicht geladen werden.</p>';
  }
}

async function loadDetail() {
  const box = document.getElementById("detail-body");
  if (box) box.innerHTML = '<p class="stat-empty">Wird berechnet ...</p>';
  const q = new URLSearchParams();
  if (detailMotif) q.set("motif", detailMotif);
  if (detailDays) q.set("days", detailDays);
  try {
    detailData = await getJSON("/api/detail?" + q.toString());
    enrichDetailRecords(detailData.records);
    // Punkt 5: Achsen mit der groessten belastbaren Spreizung vorwaehlen,
    // solange der Nutzer nicht selbst gewaehlt hat.
    if (detailCrossAuto) {
      const best = bestCrossPair(detailData.records || []);
      if (best) { detailCrossX = best.kx; detailCrossY = best.ky; }
    }
    renderDetail();
  } catch {
    if (box) box.innerHTML = '<p class="stat-empty">Detail konnte nicht geladen werden.</p>';
  }
}

function openDetail(motif) {
  detailMotif = motif || null;
  detailFilter = [];
  const overlay = document.getElementById("detail-overlay");
  if (overlay) {
    const m = overlay.querySelector(".modal");
    if (m) m.classList.toggle("dm-compact", !!motif);   // v172: Radar-Achse -> kompaktes Fenster
    overlay.hidden = false;
    document.body.classList.add("modal-open");
  }
  loadDetail();
}

function closeDetail() {
  const overlay = document.getElementById("detail-overlay");
  if (overlay) overlay.hidden = true;
  document.body.classList.remove("modal-open");
}
function openPattern() { openDetail(null); }

function setupDetail() {
  document.getElementById("detail-open")?.addEventListener("click", () => openDetail(null));
  document.getElementById("detail-close")?.addEventListener("click", closeDetail);
  const overlay = document.getElementById("detail-overlay");
  overlay?.addEventListener("click", (e) => {
    if (e.target === overlay) closeDetail();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay && !overlay.hidden) closeDetail();
  });

  const ds = document.getElementById("detail-days");
  ds?.querySelectorAll("button").forEach((x) => x.classList.toggle("on", (x.dataset.days || "") === ""));
  ds?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-days]");
    if (!b) return;
    detailDays = b.dataset.days ? +b.dataset.days : null;
    [...ds.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
    loadDetail();
  });

  const body = document.getElementById("detail-body");
  body?.addEventListener("click", (e) => {
    const row = e.target.closest(".da-row");
    if (row) {
      detailFilter = [{ dim: row.dataset.dim, val: row.dataset.val }];
      renderDetail();
      return;
    }
    const mode = e.target.closest("#db-mode button[data-mode]");
    if (mode) {
      detailCrossMode = mode.dataset.mode;
      renderDetail();
      return;
    }
    const cell = e.target.closest(".db-cell[data-x]");
    if (cell) {
      // Klick auf die bereits gewaehlte Zelle hebt den Filter wieder auf.
      const same = detailFilter.length === 2 &&
        detailFilter.some((f) => f.dim === detailCrossX && f.val === cell.dataset.x) &&
        detailFilter.some((f) => f.dim === detailCrossY && f.val === cell.dataset.y);
      detailFilter = same ? [] : [
        { dim: detailCrossX, val: cell.dataset.x },
        { dim: detailCrossY, val: cell.dataset.y },
      ];
      renderDetail();
      return;
    }
    if (e.target.closest("#dc-clear")) {
      detailFilter = [];
      renderDetail();
      return;
    }
    const th = e.target.closest("th[data-sort]");
    if (th) {
      const k = th.dataset.sort;
      detailSort = { key: k, dir: detailSort.key === k ? -detailSort.dir : -1 };
      renderDetail();
    }
  });
  body?.addEventListener("change", (e) => {
    if (e.target.id === "db-x") {
      detailCrossX = e.target.value;
      detailCrossAuto = false;      // eigene Wahl schlaegt die Automatik
      renderDetail();
    } else if (e.target.id === "db-y") {
      detailCrossY = e.target.value;
      detailCrossAuto = false;
      renderDetail();
    } else if (e.target.id === "dc-all") {
      detailShowAll = e.target.checked;
      renderDetail();
    }
  });

  // Klick auf eine Radar-Achse öffnet das Fehlerprofil für dieses Motiv.
  document.getElementById("radar")?.addEventListener("click", (e) => {
    const t = e.target.closest("[data-token]");
    if (t && t.dataset.token) openDetail(t.dataset.token);
  });
}

// ===== v160: kompakte Analyse-Widgets ======================================
// Puzzle-Staerke als ein Streifen: je Ratingband eine Zelle mit der Quote.
// Darunter in einer Zeile das Zielband (60-80 %, "Fordernd") und die
// Bruchkante (erstes belastbares Band unter 60 %).
function strengthStrip(buckets) {
  const bs = (buckets || []).filter((b) => b && b.n > 0);
  if (!bs.length) return '<p class="stat-empty">Noch keine Versuche.</p>';
  const MIN = 10;
  const cells = bs.map((b) => {
    const pct = Math.round(b.accuracy * 100);
    const col = barColor(pct);
    return '<div class="hs-cell' + (b.n < MIN ? " thin" : "") + '" title="' + b.from + "–" + b.to + ": " +
      pct + " % (" + b.correct + "/" + b.n + ')">' +
      '<span class="hs-pct" style="color:' + col + ";background:color-mix(in srgb, " + col + ' 22%, transparent)">' +
      pct + "</span>" + '<span class="hs-lbl">' + b.from + "</span></div>";
  }).join("");
  const solid = bs.filter((b) => b.n >= MIN);
  const band = solid.filter((b) => b.accuracy >= 0.6 && b.accuracy <= 0.8);
  const edge = solid.find((b) => b.accuracy < 0.6);
  const bits = [];
  if (band.length) bits.push("Zielband 60–80 %: <b>" + band[0].from + "–" + band[band.length - 1].to + "</b>");
  if (edge) bits.push("Bruchkante ab <b>" + edge.from + "</b> (" + Math.round(edge.accuracy * 100) + " %)");
  return '<div class="hs-strip">' + cells + "</div>" + (bits.length ? '<p class="hs-note">' + bits.join(" · ") + "</p>" : "");
}

// Tempo & Sicherheit: vier Felder mit den Motiven statt Streudiagramm
// (das grosse Diagramm bleibt hinter dem Vergroessern-Knopf).
function renderMasteryCompact(d) {
  const box = document.getElementById("mastery-body");
  if (!box) return;
  const ms = (d && d.motifs) || [];
  if (!ms.length) {
    box.innerHTML = '<p class="stat-empty">Zu wenige Versuche im Zeitraum (ab ' + ((d && d.minN) || 5) + " je Motiv).</p>";
    return;
  }
  const Q = [["automated", "Sitzt", "good"], ["understood", "Solide, aber langsam", "info"],
             ["impulsive", "Übereilt", "warn"], ["gap", "Baustelle", "bad"]];
  box.innerHTML = '<div class="mq-grid">' + Q.map(([k, name, cls]) => {
    const list = ms.filter((m) => m.quadrant === k).sort((a, b) => a.accuracy - b.accuracy);
    const chips = list.length
      ? list.map((m) => '<span class="mq-chip" title="' + Math.round(m.accuracy * 100) + " % · Tempo " +
          (m.speed != null ? m.speed.toFixed(2) + "×" : "-") + " · " + m.n + ' Versuche">' +
          escHtml(themeLabelDe(m.token, m.label)) + "</span>").join("")
      : '<span class="mq-none">–</span>';
    return '<div class="mq-cell mq-' + cls + '"><div class="mq-head"><span>' + name + "</span><b>" +
      list.length + '</b></div><div class="mq-chips">' + chips + "</div></div>";
  }).join("") + "</div>";
}

// Fehlerprofil: die wichtigsten automatischen Erkenntnisse direkt im Reiter,
// das volle Profil per Knopf/Klick.
let patternTeaserTs = 0;
async function loadPatternTeaser() {
  const box = document.getElementById("pattern-teaser");
  if (!box) return;
  if (box.dataset.ok && Date.now() - patternTeaserTs < 60000) return;
  if (!box.dataset.ok) box.innerHTML = '<p class="stat-empty">Wird berechnet ...</p>';
  try {
    const d = await getJSON("/api/detail");
    const recs = (d && d.records) || [];
    enrichDetailRecords(recs);
    const ins = typeof window.__errInsights === "function" ? window.__errInsights(recs) : null;
    const f = (ins && ins.findings) || [];
    const t = window.__tx || ((k) => k);
    box.innerHTML = f.length
      ? '<ul class="pt-list">' + f.slice(0, 3).map((x) =>
          '<li class="' + (x.good ? "good" : "bad") + '"><span class="pt-ic">' + (x.good ? "✓" : "!") +
          "</span><span>" + t(x.key, x.vars) + "</span></li>").join("") + "</ul>" +
        (f.length > 3 ? '<p class="pt-more">+' + (f.length - 3) + " weitere im Fehlerprofil</p>" : "")
      : '<p class="stat-empty">' + (recs.length < 150
          ? "Muster ab 150 Versuchen (" + recs.length + "/150)."
          : "Keine auffälligen Muster.") + "</p>";
    box.dataset.ok = "1";
    patternTeaserTs = Date.now();
  } catch {
    box.innerHTML = '<p class="stat-empty">Fehlerprofil konnte nicht geladen werden.</p>';
  }
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#pattern-teaser li")) openDetail(null);
});

async function loadMastery() {
  const box = document.getElementById("mastery-body");
  if (box) box.innerHTML = '<p class="stat-empty">Wird berechnet ...</p>';
  try {
    const d = await getJSON("/api/mastery?days=" + (analyseDays === "0" ? 0 : analyseDays) + "");
    lastMastery = d;
    renderMasteryCompact(d);
  } catch {
    if (box) box.innerHTML = '<p class="stat-empty">Mastery konnte nicht geladen werden.</p>';
  }
}

let lastMastery = null;

function setupMasteryOverlay() {
  const ov = document.getElementById("mastery-overlay");
  const btn = document.getElementById("mastery-expand");
  const cl = document.getElementById("mastery-close");
  if (!ov || !btn) return;
  btn.addEventListener("click", async (ev) => {
    ev.stopPropagation();   // Kopfzeile ist jetzt ein Collapser - nicht mit-togglen
    ov.hidden = false;
    if (!lastMastery) {
      try {
        lastMastery = await getJSON("/api/mastery?days=" +
          (analyseDays === "0" ? 0 : analyseDays));
      } catch { return; }
    }
    drawMasteryMatrix(lastMastery, "mastery-large");
  });
  if (cl) cl.addEventListener("click", () => { ov.hidden = true; });
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.hidden = true; });
}

function setupMastery() {
  document.getElementById("mastery-load")?.addEventListener("click", (e) => {
    e.target.hidden = true; loadMastery();
  });
  document.getElementById("mastery-open")?.addEventListener("click", () => {
    switchTab("analyse");
    loadMastery();
  });
}

// v172: Export als lesbare HTML-Datei (im Browser oeffnen/drucken) statt Markdown-Tabellen,
// die in einem Texteditor verrutschen
function saveReport() {
  if (!lastReport) return;
  const r = lastReport;
  const e = (x) => escHtml(String(x == null ? "–" : x));
  const pct = (x) => (x == null ? "–" : Math.round(x * 100) + " %");
  const diff = (d) => {
    const v = Math.round((d || 0) * 100);
    return '<td class="n ' + (v >= 0 ? "up" : "down") + '">' + (v > 0 ? "+" : "") + v + " %</td>";
  };
  const motifTable = (rows) => rows && rows.length
    ? "<table><thead><tr><th>Motiv</th><th class=n>Elo</th><th class=n>Quote</th><th class=n>Erwartet</th><th class=n>Differenz</th></tr></thead><tbody>" +
      rows.map((t) => "<tr><td>" + e(t.label) + '</td><td class="n">' + e(t.elo || "–") + '</td><td class="n">' + pct(t.accuracy) +
        '</td><td class="n">' + pct(t.expected) + "</td>" + diff(t.delta) + "</tr>").join("") + "</tbody></table>"
    : '<p class="muted">Keine Einträge.</p>';
  const feats = r.features || [], speed = r.speed || [];
  const html = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Puzzletrainer – Bericht</title><style>' +
    "body{font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d232b;max-width:860px;margin:32px auto;padding:0 20px}" +
    "h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 8px;padding-bottom:4px;border-bottom:2px solid #c9a24a}" +
    ".meta{color:#5d6670;font-size:13px}.kpis{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}" +
    ".kpi{border:1px solid #dde2e7;border-radius:8px;padding:8px 14px;min-width:110px}.kpi b{display:block;font-size:20px}" +
    ".kpi span{font-size:11px;color:#5d6670;text-transform:uppercase;letter-spacing:.05em}" +
    "table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;font-size:11px;text-transform:uppercase;" +
    "letter-spacing:.05em;color:#5d6670;border-bottom:1px solid #c8ced5;padding:6px 8px}td{padding:6px 8px;border-bottom:1px solid #edf0f3}" +
    "tbody tr:nth-child(even) td{background:#f7f8fa}.n{text-align:right;font-variant-numeric:tabular-nums}" +
    ".up{color:#2f8a46;font-weight:600}.down{color:#c0392b;font-weight:600}.muted{color:#5d6670}" +
    "@media print{body{margin:0}h2{break-after:avoid}tr{break-inside:avoid}}" +
    "</style></head><body>" +
    "<h1>Stärken &amp; Schwächen</h1><div class=meta>Puzzletrainer · erstellt am " + e(new Date().toLocaleString("de-DE")) +
    " · Umfang: " + e(r.scope) + "</div>" +
    '<div class="kpis"><div class=kpi><span>Versuche</span><b>' + e(r.n) + '</b></div><div class=kpi><span>Quote</span><b>' + pct(r.accuracy) +
    '</b></div><div class=kpi><span>Rang</span><b>' + e(r.rank) + '</b></div><div class=kpi><span>Performance</span><b>' + e(r.performance) + "</b></div></div>" +
    "<h2>Schwächen</h2>" + motifTable(r.weaknesses) +
    "<h2>Stärken</h2>" + motifTable(r.strengths) +
    (feats.length ? "<h2>Merkmale</h2><table><thead><tr><th>Merkmal</th><th class=n>Fälle</th><th class=n>Quote</th><th class=n>Median</th></tr></thead><tbody>" +
      feats.map((f) => "<tr><td>" + e(f.label) + '</td><td class="n">' + e(f.n) + '</td><td class="n">' + pct(f.accuracy) +
        '</td><td class="n">' + (f.medianSec ? e(f.medianSec) + " s" : "–") + "</td></tr>").join("") + "</tbody></table>" : "") +
    (speed.length ? "<h2>Tempo</h2><table><thead><tr><th>Motiv</th><th class=n>Rating</th><th class=n>Median</th><th class=n>Quote</th></tr></thead><tbody>" +
      speed.map((x) => "<tr><td>" + e(x.label) + '</td><td class="n">' + e(x.band) + "–" + e(x.band + 199) + '</td><td class="n">' +
        e(x.medianSec) + ' s</td><td class="n">' + pct(x.accuracy) + "</td></tr>").join("") + "</tbody></table>" : "") +
    "</body></html>";
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "bericht_" + new Date().toISOString().slice(0, 10) + ".html";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function setupReport() {
  document.getElementById("report-open")?.addEventListener("click", openReport);
  document.getElementById("report-save")?.addEventListener("click", saveReport);
  const sc = document.getElementById("report-scope");
  sc?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-scope]");
    if (!b) return;
    reportScope = b.dataset.scope;
    reportBaseline = "";
    [...sc.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
    loadReport();
  });
  const tr = document.getElementById("test-report");
  if (tr) tr.addEventListener("click", () => {
    document.getElementById("test-overlay").hidden = true; openRunReport(lastTestRef, "test");
  });
  const ss = document.getElementById("snapshot-select");
  ss?.addEventListener("change", () => {
    reportBaseline = ss.value;
    loadReport();
  });
  const sg = document.getElementById("snap-grouping");
  sg?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-group]");
    if (!b) return;
    reportSnapGroup = b.dataset.group;
    [...sg.querySelectorAll("button")].forEach((x) => x.classList.toggle("on", x === b));
    loadReport();
  });
  const er = document.getElementById("exam-report");
  if (er) er.addEventListener("click", () => {
    document.getElementById("exam-overlay").hidden = true; openRunReport(lastExamRef, "exam");
  });
}

function setupMistakeOverlay() {
  const ov = document.getElementById("mistake-overlay");
  if (!ov) return;
  document.getElementById("mistake-close").addEventListener("click", () => { ov.hidden = true; });
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.hidden = true; });
}

function setupExam() {
  const ov = document.getElementById("exam-overlay");
  document.getElementById("exam-btn").addEventListener("click", () => {
    document.getElementById("exam-result").hidden = true;
    ov.hidden = false; loadExamStatus();
  });
  document.getElementById("exam-close").addEventListener("click", () => { ov.hidden = true; });
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.hidden = true; });
  document.getElementById("exam-abort").addEventListener("click", () => {
    if (!examMode) return;
    examMode = false;
    document.getElementById("exam-bar").hidden = true;
    updateNextLock();
    loadPuzzle();
  });
}

function setupGenerator() {
  const $ = (id) => document.getElementById(id);
  const overlay = $("gen-overlay");
  $("gen-engine").value = localStorage.getItem("stockfishPath") || "";
  // Leer? Dann den Pfad nehmen, den der Server schon kennt (engine_settings.json)
  if (!$("gen-engine").value) {
    fetch("/api/drill/status").then((r) => r.json()).then((st) => {
      if (st && st.ok && st.path && !$("gen-engine").value) $("gen-engine").value = st.path;
    }).catch(() => {});
  }

  const bind = (id, valId) => { const el = $(id); el.addEventListener("input", () => { $(valId).textContent = el.value; }); };
  bind("gen-games", "gen-games-val");
  bind("gen-depth", "gen-depth-val");
  bind("gen-depths", "gen-depths-val");
  bind("gen-minmoves", "gen-minmoves-val");

  const syncMode = () => {
    $("gen-found-wrap").style.display = $("gen-mode").value === "review" ? "" : "none";
  };
  $("gen-mode").addEventListener("change", syncMode);
  syncMode();

  $("gen-open").addEventListener("click", () => { overlay.hidden = false; });   // + Anleitung, s. u.
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") overlay.hidden = true; });
  $("gen-close").addEventListener("click", () => { overlay.hidden = true; });
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.hidden = true; });

  // Kurzanleitung: beim ersten Oeffnen von selbst, jederzeit ueber "Anleitung",
  // "Ueberspringen" merkt sich der Browser.
  const tour = makeTour($("gen-tour"), "tourGenerator", [
    { title: "Wofür ist das?", target: null,
      text: "Hier werden aus deinen eigenen Lichess-Partien Übungsaufgaben: Stockfish sucht die " +
        "Momente, in denen eine Taktik möglich war. So trainierst du genau die Stellungen, die " +
        "in deinen Partien vorkommen. Alles läuft lokal auf deinem Rechner." },
    { title: "Modus wählen", target: "gen-mode",
      text: "Game-Review nimmt nur deine Sicht: Chancen, die du verpasst (oder gefunden) hast, und " +
        "Züge, mit denen du dem Gegner eine Taktik erlaubt hast. „Alle Taktiken“ nimmt jeden " +
        "Patzer der Partie, egal von wem." },
    { title: "Stockfish und Lichess-Name", target: "gen-user",
      text: "Den Stockfish-Pfad merkt sich der Browser. Der Lichess-Name holt deine öffentlichen " +
        "Partien. Der Sammlungsname wird später oben bei „Datenbank“ auswählbar." },
    { title: "Menge und Tiefe", target: "gen-games",
      text: "Mit wenigen Partien anfangen (20) – jede Partie dauert je nach Tiefe 20–60 s. Rapid/" +
        "Classical werden tiefer gerechnet, weil dort genauer gespielt wird." },
    { title: "Danach", target: "gen-quiet",
      text: "Verpasste Chancen landen automatisch im Wiederholungsplaner. Neue Sammlungen bekommen " +
        "auch Vergleichsstellungen ohne Taktik für „Ist hier was?“. Für ältere Sammlungen holt " +
        "dieser Knopf sie nach, ohne die Puzzles neu zu erzeugen." },
  ]);
  $("gen-tour-open").addEventListener("click", () => tour.start(true));
  $("gen-open").addEventListener("click", async () => {
    tour.start(false); refreshQuiet();
    try {   // v162: laeuft noch ein Lauf (Dialog zwischendurch geschlossen)? Dann weiter anzeigen
      const s = await getJSON("/api/generate/status", { cache: "no-store" });
      if (s && s.running) {
        $("gen-log").hidden = false; genButtons(true, !!s.stopping);
        follow();
      } else if (s && s.finished && (s.log || []).length) {
        renderGen(s);            // v166: letztes Ergebnis zeigen (Dialog war zu oder Seite neu geladen)
      }
    } catch {}
  });

  async function refreshQuiet() {
    const name = $("gen-name").value.trim() || "MeineFehler";
    $("gen-quiet-name").textContent = name;
    try {
      const st = await getJSON("/api/calc/pool/status?collection=" + encodeURIComponent(name));
      $("gen-quiet-count").textContent = (st && st.quiet) ? st.quiet + " Stellungen" : "noch keine";
    } catch { $("gen-quiet-count").textContent = "–"; }
  }
  $("gen-name").addEventListener("change", refreshQuiet);

  let poll = null;
  // v162: Fortschrittsbalken aus den "@@P {...}"-Zeilen des Generators
  function genProgress(lines, running, error, st) {
    let box = $("gen-progress");
    if (!box) {
      if (!document.getElementById("gen-progress-css")) {
        const st = document.createElement("style");
        st.id = "gen-progress-css";
        st.textContent = ".gen-progress{margin:8px 0 6px}.gp-track{height:8px;border-radius:4px;" +
          "background:rgba(255,255,255,.08);overflow:hidden}.gp-track i{display:block;height:100%;width:0;" +
          "background:var(--brass,#e0a050);transition:width .8s ease}.gen-progress.done .gp-track i{background:var(--good,#6c6)}" +
          ".gen-progress.err .gp-track i{background:var(--bad,#d66)}.gp-text{display:flex;justify-content:space-between;" +
          "gap:8px;font-size:11.5px;color:var(--muted,#999);margin-top:4px}";
        document.head.appendChild(st);
      }
      box = document.createElement("div");
      box.id = "gen-progress";
      box.className = "gen-progress";
      box.innerHTML = '<div class="gp-track"><i></i></div><div class="gp-text"><span class="gp-a"></span>' +
        '<span class="gp-b mono"></span></div>';
      $("gen-log").before(box);
    }
    box.hidden = false;
    let last = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].startsWith("@@P ")) { try { last = JSON.parse(lines[i].slice(4)); } catch {} break; }
    }
    if (!last) {     // v163: aeltere generate_puzzles.py ohne @@P -> aus "Partie N [...]" schaetzen
      let g = 0;
      lines.forEach((l) => { const m = /^Partie (\d+) \[/.exec(l); if (m) g = Math.max(g, +m[1]); });
      const tot = lines.map((l) => /^(\d+) Partie\(n\) gefunden/.exec(l)).filter(Boolean).pop();
      const G = tot ? +tot[1] : +(($("gen-games") || {}).value || 0);
      if (g && G) last = { g: g, G: Math.max(G, g), p: 0, P: 1, t: 0 };
    }
    const saving = lines.some((l) => l.startsWith("Speichere "));
    let f = 0;
    if (last) f = Math.min(1, (last.g - 1 + Math.min(1, last.p / last.P)) / last.G);
    if (!running && !error) f = 1;
    box.classList.toggle("done", !running && !error);
    box.classList.toggle("err", !!error);
    box.querySelector(".gp-track i").style.width = Math.round((running && saving ? 0.99 : f) * 100) + "%";
    let a = "Startet ...", b = "";
    if (!running) a = error ? "Fehler" : (st && st.stopped ? "Abgebrochen – Gefundenes ist gespeichert" : "Fertig");
    else if (st && st.stopping) a = "Bricht ab – speichert das bisher Gefundene ...";
    else if (saving) a = "Speichert und erkennt Motive ...";
    else if (last) {
      a = "Partie " + last.g + " von " + last.G;
      b = Math.round(f * 100) + " %";
      if (f >= 0.03 && last.t >= 15) {
        const rest = Math.round((last.t * (1 - f)) / f / 60);
        b += " \u00b7 noch ca. " + (rest < 1 ? "1" : rest) + " min";
      }
    }
    box.querySelector(".gp-a").textContent = a;
    box.querySelector(".gp-b").textContent = b;
  }
  // v166: Nachfragen ohne Ueberlappung, mit Zeitlimit; der Server kann waehrend eines
  // Laufs kurz traege sein - dann weiter versuchen statt still stehen zu bleiben.
  let pollT = null, pollFails = 0;
  function genButtons(running, stopping) {
    $("gen-start").disabled = running; $("gen-quiet").disabled = running;
    const c = $("gen-cancel");
    if (c) { c.hidden = !running; c.disabled = !!stopping; c.textContent = stopping ? "Bricht ab ..." : "Abbrechen"; }
  }
  function renderGen(s) {
    const log = $("gen-log");
    const lines = s.log || [];
    genProgress(lines, s.running, s.error, s);
    log.hidden = false;
    log.textContent = lines.filter((l) => !l.startsWith("@@P ")).join("\n") || (s.running ? "Laeuft ..." : "");
    if (s.error) log.textContent += "\n\nFehler: " + s.error;
    log.scrollTop = log.scrollHeight;
    genButtons(!!s.running, !!s.stopping);
    lastGen = s;
    genFloat(s);
  }
  let lastGen = null;
  try {
    new MutationObserver(() => genFloat(lastGen)).observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
  } catch (_) { /* */ }
  setTimeout(() => { if (window.__genFloatSync) window.__genFloatSync(); }, 1500);
  // v172: laeuft der Generator mit geschlossenem Dialog weiter, zeigt ein kleiner Balken unten rechts
  // den Fortschritt; Klick oeffnet den Dialog wieder.
  function genFloat(s) {
    let fl = $("gen-float");
    const box = $("gen-progress");
    const ov = $("gen-overlay");
    const show = !!(s && s.running) && ov && ov.hidden;
    if (!fl) {
      if (!show) return;
      fl = document.createElement("button");
      fl.id = "gen-float"; fl.type = "button";
      fl.title = "Partien-Analyse läuft – klicken zum Öffnen";
      fl.innerHTML = '<span class="gf-ic">\u265E</span><span class="gf-main"><span class="gf-a"></span>' +
        '<span class="gp-track"><i></i></span></span><span class="gf-b mono"></span>';
      document.body.appendChild(fl);
      fl.addEventListener("click", () => { if (ov) ov.hidden = false; fl.hidden = true; });
    }
    fl.hidden = !show;
    if (!show || !box) return;
    fl.querySelector(".gf-a").textContent = box.querySelector(".gp-a").textContent;
    fl.querySelector(".gf-b").textContent = box.querySelector(".gp-b").textContent.split(" \u00b7 ")[0];
    fl.querySelector(".gp-track i").style.width = box.querySelector(".gp-track i").style.width;
  }
  window.__genFloatSync = () => { fetch("/api/generate/status", { cache: "no-store" }).then((r) => r.json()).then((s) => { if (s && s.running) { renderGen(s); if (!pollT) follow(); } }).catch(() => {}); };
  function follow(btn) {
    if (pollT) clearTimeout(pollT);
    pollFails = 0;
    const tick = async () => {
      let s = null;
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      const to = ac ? setTimeout(() => ac.abort(), 8000) : null;
      try {
        s = await getJSON("/api/generate/status", { cache: "no-store", signal: ac ? ac.signal : undefined });
        pollFails = 0;
      } catch { pollFails += 1; }
      if (to) clearTimeout(to);
      if (!s) {
        const box = $("gen-progress");
        if (pollFails >= 3 && box) box.querySelector(".gp-a").textContent = "Server antwortet gerade nicht – versuche weiter ...";
        pollT = setTimeout(tick, 2500);
        return;
      }
      renderGen(s);
      if (s.running) { pollT = setTimeout(tick, 1500); return; }
      pollT = null;
      if (btn) btn.disabled = false;
      loadCollections().then(loadTags);
      refreshQuiet();
      try { window.dispatchEvent(new CustomEvent("pt:generated", { detail: s })); } catch (_) {}
    };
    tick();
  }
  // Abbrechen-Knopf und "schon analysierte Partien ueberspringen" (in den Dialog eingesetzt,
  // damit index.html unveraendert bleiben kann)
  (function genExtras() {
    const start = $("gen-start");
    if (start && !$("gen-cancel")) {
      const c = document.createElement("button");
      c.id = "gen-cancel"; c.type = "button"; c.className = "ghost-btn"; c.hidden = true;
      c.textContent = "Abbrechen";
      c.title = "Laufende Partie wird verworfen, alles davor ist schon gespeichert";
      start.after(c);
      c.addEventListener("click", async () => {
        c.disabled = true; c.textContent = "Bricht ab ...";
        try { await fetch("/api/generate/cancel", { method: "POST" }); } catch {}
      });
    }
    const fw = $("gen-found-wrap");
    if (fw && !$("gen-skip")) {
      const l = document.createElement("label");
      l.className = "gen-check"; l.id = "gen-skip-wrap";
      let on = true;
      try { on = localStorage.getItem("genSkipKnown") !== "0"; } catch {}
      l.innerHTML = '<input type="checkbox" id="gen-skip"' + (on ? " checked" : "") + "> Schon analysierte Partien überspringen";
      l.title = "Partien, die schon mit gleicher oder höherer Tiefe analysiert wurden, werden übersprungen";
      fw.after(l);
      $("gen-skip").addEventListener("change", (e) => {
        try { localStorage.setItem("genSkipKnown", e.target.checked ? "1" : "0"); } catch {}
      });
    }
  })();

  $("gen-quiet").addEventListener("click", async () => {
    const perf = [...document.querySelectorAll(".gen-perf input:checked")].map((c) => c.value).join(",");
    const body = {
      engine: $("gen-engine").value.trim(), user: $("gen-user").value.trim(),
      name: $("gen-name").value.trim(), perf, rated: $("gen-rated").checked,
      maxGames: +$("gen-games").value, depth: Math.min(+$("gen-depth").value, 18),
    };
    if (!body.user || !body.name) {             // F1: leerer Pfad = hinterlegter Pfad
      window.PT.alert("Lichess-Name und Sammlungsname nötig."); return;
    }
    if (body.engine) localStorage.setItem("stockfishPath", body.engine);
    const log = $("gen-log");
    log.hidden = false; log.textContent = "Starte ...";
    $("gen-quiet").disabled = true; $("gen-start").disabled = true;
    let res;
    try {
      res = await fetch("/api/generate/quiet", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch { log.textContent = "Server nicht erreichbar."; $("gen-quiet").disabled = false; $("gen-start").disabled = false; return; }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      log.textContent = "Fehler: " + (d.detail || res.status);
      $("gen-quiet").disabled = false; $("gen-start").disabled = false; return;
    }
    follow();
  });

  $("gen-start").addEventListener("click", async () => {
    const perf = [...document.querySelectorAll(".gen-perf input:checked")].map((c) => c.value).join(",");
    const body = {
      engine: $("gen-engine").value.trim(),
      user: $("gen-user").value.trim(),
      name: $("gen-name").value.trim() || "MeineFehler",
      perf, rated: $("gen-rated").checked,
      maxGames: +$("gen-games").value, depth: +$("gen-depth").value,
      depthSlow: +$("gen-depths").value, minMoves: +$("gen-minmoves").value,
      mode: $("gen-mode").value, includeFound: $("gen-found").checked,
      skipKnown: !$("gen-skip") || $("gen-skip").checked,
    };
    if (!body.user) { window.PT.alert("Lichess-Name nötig."); return; }   // F1: Pfad optional
    if (body.engine) localStorage.setItem("stockfishPath", body.engine);

    const log = $("gen-log");
    log.hidden = false; log.textContent = "Starte ...";
    $("gen-start").disabled = true;
    let res;
    try {
      res = await fetch("/api/generate", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch { log.textContent = "Server nicht erreichbar."; $("gen-start").disabled = false; return; }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      log.textContent = "Fehler: " + (d.detail || res.status); $("gen-start").disabled = false; return;
    }
    genButtons(true, false);
    follow();
  });
}

// Kleine, ueberspringbare Schritt-fuer-Schritt-Anleitung in einem Overlay.
// steps: [{title, text, target: Element-ID zum Hervorheben | null}]. key: localStorage.
function makeTour(box, key, steps) {
  let i = 0;
  const clear = () => document.querySelectorAll(".tour-hl").forEach((el) => el.classList.remove("tour-hl"));
  const done = (remember) => {
    clear();
    box.hidden = true;
    if (remember) { try { localStorage.setItem(key, "1"); } catch {} }
  };
  const show = () => {
    clear();
    const st = steps[i];
    box.hidden = false;
    box.innerHTML =
      '<div class="tour-step">Kurzanleitung · ' + (i + 1) + " / " + steps.length + "</div>" +
      '<div class="tour-title">' + escHtml(st.title) + "</div>" +
      '<div class="tour-text">' + escHtml(st.text) + "</div>" +
      '<div class="tour-nav">' +
      (i > 0 ? '<button type="button" class="ghost-btn small" data-t="back">Zurück</button>' : "") +
      '<button type="button" class="primary-btn small" data-t="next">' +
      (i < steps.length - 1 ? "Weiter" : "Fertig") + "</button>" +
      '<button type="button" class="ghost-btn small tour-skip" data-t="skip">Überspringen</button></div>';
    const tgt = st.target && document.getElementById(st.target);
    if (tgt) {
      tgt.classList.add("tour-hl");
      if (i > 0) tgt.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  };
  box.addEventListener("click", (e) => {
    const t = e.target.closest("[data-t]");
    if (!t) return;
    const a = t.dataset.t;
    if (a === "skip") return done(true);
    if (a === "back") { i = Math.max(0, i - 1); return show(); }
    if (i >= steps.length - 1) return done(true);
    i += 1;
    show();
  });
  return {
    start(force) {
      let seen = false;
      try { seen = localStorage.getItem(key) === "1"; } catch {}
      if (seen && !force) { box.hidden = true; return; }
      i = 0;
      show();
    },
  };
}

ground = Chessground(document.getElementById("board"), {
  coordinates: true,
  animation: { enabled: true, duration: 200 },
});
window.__ground = ground;   // Hook fuer board3d.js (3D-Ansicht spiegelt diesen Zustand)
// v3D: Lesezugriff fuer die 3D-Umgebung (Pult mit Zuegen, Bewertungsbalken). Aendert nichts.
window.__ptState = (() => {
  let cache = null;
  return () => {
    if (!puzzle) return null;
    try {
      const key = puzzle.id + "|" + puzzle.fen + "|" + puzzle.moves.join(" ") + "|" + !!RULES;
      if (!cache || cache.key !== key) {
        const c = { key, sans: [], fens: [puzzle.fen] };
        if (RULES) {
          const pos = anaPos(puzzle.fen);
          for (const u of puzzle.moves) {
            const m = RULES.parseUci(u);
            if (!m) break;
            c.sans.push(RULES.makeSan(pos, m)); pos.play(m); c.fens.push(RULES.makeFen(pos.toSetup()));
          }
        }
        cache = c;
      }
      return { id: puzzle.id, fen0: puzzle.fen, sans: cache.sans, fens: cache.fens, ply, done, failed,
        revealed: !!revealedUsed, solverFirst: puzzle.firstmove === "solver",
        ana: ana ? { sans: ana.line.map((e) => e.san), own: ana.line.map((e) => !!e.own), idx: ana.idx, fen: ana.line[ana.idx].fen } : null };
    } catch (e) { return null; }
  };
})();

// --- Brett-Geometrie frisch halten ---------------------------------------
// Chessground merkt sich die Brettmasse (state.dom.bounds). Jede Layout-
// verschiebung (Metazeile, Test-/Pruefungsleiste, spaet geladenes CSS, Scroll)
// macht sie ungueltig -> Klicks landen auf dem falschen Feld. Nach jeder
// Aenderung im naechsten Frame neu zeichnen.
(function setupBoardBounds() {
  let pending = false;
  function invalidateBoardBounds() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (ground && typeof ground.redrawAll === "function") ground.redrawAll();
    });
  }
  window.__invalidateBoardBounds = invalidateBoardBounds;

  if (window.ResizeObserver) {
    const ro = new ResizeObserver(invalidateBoardBounds);
    [
      document.getElementById("board"),
      document.querySelector(".board-frame"),
      document.querySelector(".board-col"),
      document.querySelector(".puzzle-meta"),
      document.getElementById("exam-bar"),
      document.getElementById("test-bar"),
    ].forEach((el) => { if (el) ro.observe(el); });
  }
  // capture: erwischt auch innere Scrollcontainer (Analysespalte, Overlays)
  document.addEventListener("scroll", invalidateBoardBounds, { passive: true, capture: true });
  window.addEventListener("resize", invalidateBoardBounds);
})();

// ===== Trainer-Bruecke (Endspiel, Kalkulation, Eroeffnung, Movetrainer) =====
// drills_ui.js und rep_ui.js sind klassische Skripte und kommen an die
// Modul-Variablen nicht heran. Sie benutzen das Puzzle-Brett ueber diese Hooks.
// Beim Betreten wird das laufende Puzzle eingefroren (Uhr stoppt, kein Zug wird
// mehr angenommen); beim Verlassen kommt ein frisches Puzzle, damit keine halbe
// Aufgabe gewertet wird.
(function setupTrainerBridge() {
  const $id = (id) => document.getElementById(id);
  const setHidden = (id, h) => { const el = $id(id); if (el) el.hidden = h; };
  const TRAINER_IDS = ["trainer-panel", "trainer-head", "trainer-turn", "trainer-exit", "trainer-active"];

  // Prueft eine FEN; liefert "" wenn sie brauchbar ist, sonst den Grund
  function fenProblem(fen) {
    if (typeof fen !== "string" || !fen.trim()) return "leer";
    const parts = fen.trim().split(/\s+/);
    const rows = parts[0].split("/");
    if (rows.length !== 8) return rows.length + " statt 8 Reihen";
    let wk = 0, bk = 0;
    for (const row of rows) {
      let n = 0;
      for (const ch of row) {
        if (/[1-8]/.test(ch)) n += +ch;
        else if (/[prnbqkPRNBQK]/.test(ch)) { n += 1; if (ch === "K") wk++; if (ch === "k") bk++; }
        else return "unbekanntes Zeichen " + ch;
      }
      if (n !== 8) return "Reihe mit " + n + " Feldern";
    }
    if (wk !== 1 || bk !== 1) return "Koenige weiss/schwarz: " + wk + "/" + bk;
    if (parts[1] && !/^[wb]$/.test(parts[1])) return "Zugrecht " + parts[1];
    return "";
  }

  // Pfeilfarben wie in der Movetrainer-Legende (.ar-dot rep/eng/both)
  const ARROW_BRUSH = { repertoire: "trRep", engine: "trEng", beides: "trBoth" };
  ground.set({ drawable: { brushes: Object.assign({}, ground.state.drawable.brushes, {
    trRep: { key: "trRep", color: "#e6963c", opacity: 0.8, lineWidth: 10 },
    trEng: { key: "trEng", color: "#508cdc", opacity: 0.8, lineWidth: 10 },
    trBoth: { key: "trBoth", color: "#5ab46e", opacity: 0.85, lineWidth: 12 },
  }) } });

  window.__chessground = Chessground;          // fuer die Mini-Bretter im Movetrainer
  // v166: Bruecken fuer fehler_ui.js / games_ui.js (klassische Skripte ohne Modulzugriff)
  window.__pushMessage = (html, kind, cat) => pushMessage(html, kind, cat || "help", true);
  window.__busy = () => !!(testMode || examMode);
  window.__loadPuzzle = () => loadPuzzle();          // theme_ring.js
  window.__themeButton = () => updateThemeButton();  // theme_ring.js
  window.__puzzleDone = () => !!(puzzle && done);
  window.__startBlock = (token, n) => {          // "Was tun?" -> Blockweise ueben
    if (testMode || examMode) { showToast(tx("toast.lockedRedo"), "bad"); return false; }
    document.querySelectorAll(".overlay").forEach((o) => { o.hidden = true; });
    document.body.classList.remove("modal-open");
    const exit = document.getElementById("trainer-exit");
    if (exit && !exit.hidden) exit.click();
    setSessOpt("block", token || "all");
    setSessOpt("blockN", String(n || 10));
    blockState = null;
    if (currentMode() !== "manual") setTrainMode("manual"); else { renderModeFlags(); loadPuzzle(); }
    return true;
  };
  window.__setSessOpt = (k, v) => { setSessOpt(k, v); renderModeFlags(); };
  window.__reloadCollections = () => loadCollections().then(loadTags);
  window.__showCoachBoard = (fen, orientation, shapes) => {   // Fehlerstellung mit Pfeilen
    if (!puzzle || !done || window.__trainerActive) return false;
    ground.set({ fen: (fen || "").split(" ")[0], orientation: orientation || ground.state.orientation,
                 lastMove: undefined, check: undefined, movable: { color: undefined, dests: new Map() } });
    ground.setAutoShapes((shapes || []).map((x) => (x.dest ? { orig: x.orig, dest: x.dest, brush: x.brush || "green" }
      : { orig: x.orig, brush: x.brush || "green" })));
    return true;
  };
  window.__fenOk = fenProblem;                 // "" = in Ordnung, sonst Grund
  window.__trainerActive = false;
  window.__trainerOrientation = null;          // gesetzt durch "Drehen", sonst automatisch

  window.__trainerEnter = function () {
    // Pfeile des vorigen Trainers (z. B. Movetrainer) nicht in den naechsten mitnehmen
    try { ground.setAutoShapes([]); ground.setShapes([]); } catch (_) {}
    ["trainer-engine", "trainer-task"].forEach((id) => { const el = $id(id); if (el) el.innerHTML = ""; });
    if (window.__trainerActive) return true;
    if (testMode || examMode) {
      showToast(tx("toast.lockedTrainer"), "bad");
      return false;
    }
    window.__trainerActive = true;
    // Eingeklappte Analyse-Spalte wuerde den Trainerbereich mit ausblenden
    window.__analysisWasHidden = document.body.classList.contains("analysis-hidden");
    document.body.classList.remove("analysis-hidden");
    setHidden("analysis-show", true);
    document.body.classList.add("trainer-on");
    try { timerStop(); } catch (_) {}
    awaitingUser = false;                        // kein Puzzlezug mehr annehmen
    setHidden("puzzle-top", true);
    setHidden("puzzle-bottom", true);
    setHidden("analysis-normal", true);
    TRAINER_IDS.forEach((id) => setHidden(id, false));
    window.__invalidateBoardBounds && window.__invalidateBoardBounds();
    return true;
  };

  window.__trainerExit = function () {
    if (!window.__trainerActive) return;
    closePromo();
    window.__trainerActive = false;
    window.__trainerOrientation = null;
    // Auch selbst gezeichnete Pfeile weg, sonst landen sie auf dem naechsten Puzzle
    try { ground.setAutoShapes([]); ground.setShapes([]); } catch (_) {}
    ground.set({ animation: { enabled: true, duration: 200 } });
    document.body.classList.remove("trainer-on");
    if (window.__analysisWasHidden) {
      document.body.classList.add("analysis-hidden");
      setHidden("analysis-show", false);
    }
    setHidden("puzzle-top", false);
    setHidden("puzzle-bottom", false);
    setHidden("analysis-normal", false);
    TRAINER_IDS.forEach((id) => setHidden(id, true));
    window.__invalidateBoardBounds && window.__invalidateBoardBounds();
    loadPuzzle();                                // frisches Puzzle, sauberer Zustand
  };

  // Brett fuer einen Trainer setzen. onMove(orig, dest, uci, meta);
  // opts.dests = { "e2": ["e3", "e4"], ... } fuer legale Zuege, opts.animate
  window.__trainerBoard = function (fen, orientation, onMove, lastMove, opts) {
    opts = opts || {};
    closePromo();
    const bad = fenProblem(fen);
    if (bad) {
      if (typeof window.__trainerFenError === "function") window.__trainerFenError(bad, fen);
      else console.error("Trainer-Stellung fehlerhaft:", bad, fen);
      return;
    }
    const turn = (fen.trim().split(/\s+/)[1] || "w") === "w" ? "white" : "black";
    const wrap = (orig, dest, meta) => {
      const piece = ground.state.pieces.get(dest);           // nach dem Zug steht sie auf dest
      // von Hand gedrehtes Brett: auch am unteren Rand fragen
      withPromo(dest, piece, !!window.__trainerOrientation, (promo) => {
        if (promo === null) { window.__trainerBoard(fen, orientation, onMove, lastMove, opts); return; }
        if (typeof onMove === "function") onMove(orig, dest, orig + dest + promo, meta);
      });
    };
    let dests;
    if (opts.dests) {
      dests = new Map();
      Object.keys(opts.dests).forEach((k) => dests.set(k, opts.dests[k]));
    }
    const animate = opts.animate === true;
    ground.set({
      animation: { enabled: animate, duration: animate ? 180 : 0 },
      fen: fen.trim().split(/\s+/)[0],
      turnColor: turn,
      orientation: window.__trainerOrientation || orientation || ground.state.orientation,
      lastMove: lastMove || undefined,
      check: undefined,
      selected: undefined,
      draggable: { enabled: true },
      selectable: { enabled: true },
      movable: { free: !dests, color: turn, dests: dests, showDests: !!dests, events: { after: wrap } },
    });
    const t = $id("trainer-turn");
    if (t) t.textContent = turn === "white" ? "Weiß am Zug" : "Schwarz am Zug";
    window.__invalidateBoardBounds && window.__invalidateBoardBounds();
  };

  window.__trainerFlip = function () {
    const o = ground.state.orientation === "white" ? "black" : "white";
    window.__trainerOrientation = o;
    ground.set({ orientation: o });
    window.__invalidateBoardBounds && window.__invalidateBoardBounds();
  };

  // Pfeile: [{ uci: "e2e4", typ: "repertoire" | "engine" | "beides" }]
  // Zusaetzlich (PGN-Kommentare): { uci, brush: "green" } und Kreise { sq: "d4", brush }
  window.__trainerArrows = function (list) {
    // Spaete Antworten (z. B. Movetrainer-Engine) nach dem Verlassen ignorieren
    if (!window.__trainerActive) return;
    const shapes = (list || [])
      .filter((a) => a && ((typeof a.uci === "string" && a.uci.length >= 4) ||
                           (typeof a.sq === "string" && a.sq.length === 2)))
      .map((a) => a.sq
        ? { orig: a.sq, brush: a.brush || "green" }
        : { orig: a.uci.slice(0, 2), dest: a.uci.slice(2, 4), brush: a.brush || ARROW_BRUSH[a.typ] || "trRep" });
    ground.setAutoShapes(shapes);
  };
})();

const dd = document.getElementById("theme-dropdown");
document.getElementById("theme-btn").addEventListener("click", () => {
  document.getElementById("theme-panel").hidden = !document.getElementById("theme-panel").hidden;
});
document.addEventListener("click", (e) => { if (!dd.contains(e.target)) document.getElementById("theme-panel").hidden = true; });

document.getElementById("next-btn").addEventListener("click", () => {
  const b = document.getElementById("next-btn");
  if (b.disabled) return;                       // gegen Mehrfachklick bei traeger DB
  if (testMode || examMode) return;             // in Test/Pruefung gesperrt
  // Weiter waehrend "Loesung zeigen" noch abspielt: den Versuch trotzdem werten
  // (sonst ginge er verloren und Woodpecker/Planer zeigten dasselbe Puzzle erneut)
  if (puzzle && revealing && !done) { revealing = false; finishPuzzle(); }
  b.disabled = true;
  Promise.resolve(attemptInFlight).then(() => loadPuzzle()).finally(() => setTimeout(() => {
    if (!testMode && !examMode) b.disabled = false;   // Sperre nicht versehentlich loesen
  }, 300));
});
document.getElementById("reveal-btn").addEventListener("click", revealSolution);
document.getElementById("collection-select").addEventListener("change", async (e) => {
  // Wechsel wuerde in Test/Pruefung das laufende Puzzle still ueberspringen
  if (testMode || examMode) {
    e.target.value = activeCollection;
    showToast(tx("toast.lockedCollection"), "bad");
    return;
  }
  activeCollection = e.target.value; activeTag = "";
  updateDbDefaultBtn();
  await loadTags(); loadPuzzle();
});
(function () {
  const b = document.getElementById("db-default");
  if (b) b.addEventListener("click", () => {
    const cur = localStorage.getItem("defaultCollection");
    if (cur === activeCollection) localStorage.removeItem("defaultCollection");
    else localStorage.setItem("defaultCollection", activeCollection);
    loadCollections();   // Stern + Buttonzustand neu zeichnen
  });
})();
document.getElementById("tag-filter").addEventListener("change", (e) => {
  activeTag = e.target.value; loadPuzzle();
});
function applyModeUI() {
  const active = autoMode || challengerMode || utmMode || reviewMode || hellMode || !!wpSetId;
  const rb = document.getElementById("utm-report-btn");
  if (rb) rb.hidden = false;                 // v172: immer erreichbar (war nur im Modus Ultimate sichtbar)
  const us = document.getElementById("utm-status");
  if (us) us.hidden = !utmMode;
  const acAuto = document.getElementById("auto-status");
  if (acAuto) acAuto.hidden = !(autoMode || challengerMode || hellMode || wpSetId);
  const wpb = document.getElementById("wp-open");
  if (wpb) wpb.classList.toggle("active", !!wpSetId);
  ["tool-themes", "tool-rating"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("disabled", active);
  });
  syncModePicker();
}

// ---- v155: Modus-Waehler statt Schalter (die Checkboxen bleiben unsichtbar als Zustand) ----
const MODES = [
  { id: "manual", label: "Manuell", tag: "frei", key: "mode.manual" },
  // v157: Automatik nicht mehr im Waehler - Ultimate enthaelt sie (Einstufen + Schwaechen, dazu Bruchschwellen)
  { id: "hard", label: "Fordernd", tag: "schwer", key: "mode.challenger", cb: "challenger-mode" },
  { id: "ultimate", label: "Ultimate", tag: "gezielt · gründlich", key: "mode.utm", cb: "utm-mode" },
  { id: "hell", label: "Hellmode", tag: "sehr schwer", key: "mode.hell" },
  { id: "review", label: "Wiederholen", tag: "festigen", key: "mode.review", cb: "review-mode" },
  { id: "wp", label: "Woodpecker", tag: "festigen · Tempo", key: "mode.woodpecker" },
];
const T_ = (s) => (window.__t ? window.__t(s) : s);
function currentMode() {
  return wpSetId ? "wp" : hellMode ? "hell" : reviewMode ? "review" : utmMode ? "ultimate"
    : challengerMode ? "hard" : autoMode ? "auto" : "manual";
}
function syncModePicker() {
  const box = document.getElementById("mode-pick");
  if (!box) return;
  const cur = currentMode();
  box.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === cur));
}
function setTrainMode(id) {
  if (testMode || examMode) { showToast(tx("toast.lockedRedo"), "bad"); return; }
  if (id === "wp") { openWoodpecker(); return; }
  const m = MODES.find((x) => x.id === id);
  if (!m || id === currentMode()) return;
  if (m.cb) {
    hellMode = false;
    if (wpSetId) stopWoodpecker();
    const cb = document.getElementById(m.cb);
    if (cb) { cb.checked = true; cb.dispatchEvent(new Event("change")); }
    if (id === "review") pushMessage(tx("mode.review"), null, "help");
    return;
  }
  autoMode = false; challengerMode = false; utmMode = false; wpSetId = null;
  ["auto-mode", "challenger-mode", "utm-mode"].forEach((x) => { const c = document.getElementById(x); if (c) c.checked = false; });
  reviewMode = false;
  const rv = document.getElementById("review-mode"); if (rv) rv.checked = false;
  const ba = document.getElementById("brand-auto"); if (ba) ba.hidden = true;
  hellMode = id === "hell";
  hellPool = null; hellUsed = new Set();
  applyModeUI();
  pushMessage(tx(m.key), null, "help");
  loadPuzzle();
}
function openModeGuide() {
  let ov = document.getElementById("mode-overlay");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "mode-overlay"; ov.className = "overlay"; ov.hidden = true;
    ov.innerHTML = '<div class="modal modal-wide"><button class="modal-close" type="button" data-mg="close">&times;</button>' +
      '<h2 class="panel-title">' + T_("Welcher Modus passt?") + '</h2><div class="mode-cards"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener("change", (e) => {
      if (e.target.id === "so-think") setSessOpt("thinkFirst", e.target.value);
      if (e.target.id === "so-block") { blockState = null; setSessOpt("block", e.target.value); }
      if (e.target.id === "so-blockn") setSessOpt("blockN", e.target.value);
      if (e.target.id === "so-hide") {
        setSessOpt("hideMotifs", e.target.checked ? "1" : "0");
        const ch = document.getElementById("theme-chips");
        if (ch) ch.classList.toggle("no-peek", e.target.checked);
      }
    });
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.closest("[data-mg='close']")) { ov.hidden = true; return; }
      if (e.target.closest("[data-mg='sess']")) {
        ov.hidden = true;
        const sb = document.getElementById("settings-btn");
        if (sb) sb.click();
        const t0 = document.querySelector('#settings-overlay .set-tab');
        if (t0) t0.click();
        setTimeout(() => { const x = document.getElementById("set-sess"); if (x) x.scrollIntoView({ block: "nearest" }); }, 50);
        return;
      }
      const b = e.target.closest("[data-pick]");
      if (b) { ov.hidden = true; setTrainMode(b.dataset.pick); }
    });
  }
  const cur = currentMode();
  ov.querySelector(".mode-cards").innerHTML = MODES.map((m) =>
    '<div class="mode-card' + (m.id === cur ? " on" : "") + '"><div class="mc-head"><b>' + T_(m.label) + "</b>" +
    '<span class="mc-tag">' + T_(m.tag) + "</span>" +
    '<button type="button" class="ghost-btn small" data-pick="' + m.id + '">' + (m.id === cur ? "\u2713" : T_("Wählen")) + "</button></div>" +
    '<p class="mc-text">' + tx(m.key) + "</p></div>").join("");
  // v172: Sitzungs-Zusaetze stehen jetzt in den Einstellungen (Allgemein) - hier nur ein Hinweis,
  // damit das Fenster ohne Scrollen auskommt
  let hint = ov.querySelector(".mc-sess");
  if (!hint) {
    hint = document.createElement("p");
    hint.className = "mc-sess";
    ov.querySelector(".modal").appendChild(hint);
  }
  const on = [sessOpt("thinkFirst") && sessOpt("thinkFirst") !== "0" ? T_("Erst denken") : "",
    sessOpt("hideMotifs") === "1" ? T_("Motive verbergen") : "", sessOpt("block") ? T_("Blockweise üben") : ""].filter(Boolean);
  hint.innerHTML = "<b>" + T_("Zusatz für jede Sitzung") + ":</b> " + (on.length ? on.join(", ") : T_("aus")) +
    ' <button type="button" class="ghost-btn small" data-mg="sess">' + T_("In den Einstellungen ändern") + "</button>";
  ov.hidden = false;
}
function setupModePicker() {
  const tool = document.querySelector(".tool-auto");
  if (!tool || document.getElementById("mode-pick")) return;
  tool.classList.add("has-picker");
  const box = document.createElement("div");
  box.id = "mode-pick"; box.className = "mode-pick";
  box.innerHTML = MODES.map((m) => '<button type="button" data-mode="' + m.id + '" title="' + T_(m.tag) + '">' +
    T_(m.label) + "</button>").join("") +
    '<button type="button" class="mode-info" title="' + T_("Modus-Erklärung") + '">i</button>' +
    '<span id="mode-flags" class="mode-flags" hidden></span>';
  const row = tool.querySelector(".switch-row");
  tool.insertBefore(box, row);
  const due = document.getElementById("review-due");               // Faellig-Zaehler mitnehmen
  const rb = box.querySelector('[data-mode="review"]');
  if (due && rb) rb.appendChild(due);
  const rep = document.getElementById("utm-report-btn");
  if (rep) { rep.textContent = T_("Ultimate-Bericht"); box.appendChild(rep); }
  box.addEventListener("click", (e) => {
    if (e.target.closest(".mode-info") || e.target.closest("#mode-flags")) { openModeGuide(); return; }
    const b = e.target.closest("[data-mode]");
    if (b) setTrainMode(b.dataset.mode);
  });
  syncModePicker();
  renderModeFlags();
  if (!document.getElementById("sess-css")) {
    const st = document.createElement("style");
    st.id = "sess-css";
    st.textContent = "#theme-chips.no-peek.blurred{visibility:hidden}" +
      ".think-gate{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;" +
      "gap:4px;pointer-events:none;z-index:5}.think-gate b{font:700 54px/1 'Space Grotesk',sans-serif;color:#fff;" +
      "text-shadow:0 2px 12px rgba(0,0,0,.6)}.think-gate span{font-size:13px;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,.7);" +
      "letter-spacing:.06em;text-transform:uppercase}.board-frame{position:relative}" +
      ".mode-flags{display:inline-flex;gap:4px;cursor:pointer}.mf-chip{font-size:10.5px;padding:2px 7px;border-radius:9px;" +
      "border:1px solid var(--brass,#e0a050);color:var(--brass,#e0a050)}" +
      ".sess-opts{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}.so-row{display:flex;justify-content:space-between;" +
      "align-items:center;gap:14px;padding:6px 0}.so-row small{display:block;color:var(--muted);font-size:11.5px;margin-top:2px}" +
      ".so-note{font-size:11.5px;color:var(--muted);margin:6px 0 0}.so-pair{display:inline-flex;gap:6px;flex-shrink:0}" +
      "#so-block{max-width:220px}";
    document.head.appendChild(st);
  }
}

// ---- v155: Hellmode - abwechselnd oft/ueberdurchschnittlich falsche Puzzles und neue, sehr schwere ----
let hellPool = null, hellUsed = new Set(), hellFlip = false, hellInfo = null;
async function hellUrl() {
  const base = Math.round(perfElo || 1500);
  if (!hellPool) {
    hellPool = [];
    try {
      const [a, b] = await Promise.all([
        fetch("/api/mistakes?limit=1000").then((r) => r.json()),
        fetch("/api/mistakes?archived=true&limit=1000").then((r) => r.json())]);
      const seen = new Set();
      hellPool = [...(a.mistakes || []), ...(b.mistakes || [])]
        .filter((m) => m.puzzle_id && !seen.has(m.puzzle_id) && seen.add(m.puzzle_id))
        .filter((m) => (m.fails || 0) >= 2 || (m.rating || 0) >= base + 200)
        .sort((x, y) => (y.fails || 0) - (x.fails || 0) || (y.rating || 0) - (x.rating || 0));
    } catch { hellPool = []; }
  }
  hellFlip = !hellFlip;
  const cand = hellPool.filter((m) => !hellUsed.has(m.puzzle_id));
  if (hellFlip && cand.length) {
    const m = cand[Math.floor(Math.random() * Math.min(cand.length, 25))];
    hellUsed.add(m.puzzle_id);
    hellInfo = { kind: "repeat", fails: m.fails || 1 };
    return "/api/puzzle/" + encodeURIComponent(m.puzzle_id);
  }
  const from = base + 250, to = base + 550;
  hellInfo = { kind: "hard", from, to };
  return "/api/next?" + new URLSearchParams({ collection: activeCollection, min_rating: from, max_rating: to, gate: "false" }).toString();
}
document.getElementById("auto-mode").addEventListener("change", (e) => {
  autoMode = e.target.checked;
  if (autoMode) hellMode = false;
  if (autoMode) {
    wpSetId = null;
    setReviewMode(false);
    challengerMode = false;
    const cb = document.getElementById("challenger-mode"); if (cb) cb.checked = false;
    utmMode = false;
    const cu = document.getElementById("utm-mode"); if (cu) cu.checked = false;
  }
  applyModeUI();
  renderModeHint(true);
  loadPuzzle();
});
const chToggle = document.getElementById("challenger-mode");
if (chToggle) chToggle.addEventListener("change", (e) => {
  challengerMode = e.target.checked;
  if (challengerMode) hellMode = false;
  if (challengerMode) {
    wpSetId = null;
    setReviewMode(false);
    autoMode = false;
    const ba2 = document.getElementById("brand-auto");
    if (ba2) ba2.hidden = true;
    const cb = document.getElementById("auto-mode"); if (cb) cb.checked = false;
    utmMode = false;
    const cu = document.getElementById("utm-mode"); if (cu) cu.checked = false;
  }
  applyModeUI();
  renderModeHint(true);
  loadPuzzle();
});

const utmToggle = document.getElementById("utm-mode");
if (utmToggle) utmToggle.addEventListener("change", (e) => {
  utmMode = e.target.checked;
  if (utmMode) hellMode = false;
  if (utmMode) {
    wpSetId = null;
    setReviewMode(false);
    autoMode = false;
    challengerMode = false;
    const ba3 = document.getElementById("brand-auto"); if (ba3) ba3.hidden = true;
    const ca = document.getElementById("auto-mode"); if (ca) ca.checked = false;
    const cc = document.getElementById("challenger-mode"); if (cc) cc.checked = false;
  }
  applyModeUI();
  renderModeHint(true);
  loadPuzzle();
});

const utmReportBtn = document.getElementById("utm-report-btn");
if (utmReportBtn) utmReportBtn.addEventListener("click", async () => {
  let rep;
  try {
    rep = await getJSON("/api/utm/report?collection=" +
      encodeURIComponent(activeCollection));
  } catch { openUtmModal("Bericht konnte nicht geladen werden.", ""); return; }

  const phase = rep.phase === "kalibrieren" ? "Kalibrieren"
    : rep.phase === "vermessen" ? "Vermessen" : "Fokus";
  const prog = rep.progress || {};
  const sub = "Phase " + phase + " \u00b7 " + (prog.stabil || 0) + "/" +
    (prog.total || 0) + " Motive stabil \u00b7 Mittel-Elo " + rep.meanElo;

  const weak = (rep.weaknesses || []).map((w) =>
    "<li><b>" + escHtml(w.label) + "</b> \u2013 Elo " + (w.elo == null ? "?" : w.elo) +
    (w.breakpoint ? ", bricht ab <span class=\"mono\">" + w.breakpoint + "</span> ein" : "") +
    " <span class=\"mono\">(Score " + w.score + ", n=" + w.n + ")</span></li>"
  ).join("");
  const queue = (rep.queue || []).map(escHtml).join(" \u203a ");

  const body =
    '<div class="sec-title">Schwaechen (schwaechste zuerst)</div>' +
    (weak ? "<ul>" + weak + "</ul>"
          : "<p><i>Noch keine \u2013 erst mehr kalibrieren.</i></p>") +
    '<div class="sec-title">Trainingswarteschlange</div>' +
    "<p>" + (queue || "\u2013") + "</p>" +
    '<div class="legend">' +
      "<b>Was heisst was?</b><br>" +
      "<b>Elo</b> \u2013 deine gemessene Staerke in diesem Motiv (hoeher = besser).<br>" +
      "<b>Bruchschwelle</b> \u2013 Puzzle-Rating, ab dem deine Trefferquote im " +
        "Motiv unter 60% faellt; darunter sitzt du sicher, darueber wird's brenzlig.<br>" +
      "<b>Score</b> \u2013 Schwaeche-Kennzahl 0\u20131 (hoeher = dringender): mischt, " +
        "wie weit dein Motiv-Elo unter deinem Schnitt liegt, wie stark du im Vergleich " +
        "zu deinem Rating-Niveau einbrichst und wie frisch die Fehler sind.<br>" +
      "<b>n</b> \u2013 Anzahl deiner Versuche im Motiv (Datenbasis).<br>" +
      "<b>Stufen</b> \u2013 leer \u2192 roh (1\u20135) \u2192 vorlaeufig (6\u201311) " +
        "\u2192 stabil (ab 12). Erst ab <i>stabil</i> gilt die Einstufung als belastbar." +
    "</div>";
  openUtmModal(body, sub);
});

function openUtmModal(bodyHtml, sub) {
  const box = document.getElementById("utm-modal");
  if (!box) return;
  document.getElementById("utm-modal-sub").textContent = sub || "";
  document.getElementById("utm-modal-body").innerHTML = bodyHtml;
  box.hidden = false;
}
function closeUtmModal() {
  const box = document.getElementById("utm-modal");
  if (box) box.hidden = true;
}
(function () {
  const x = document.getElementById("utm-modal-close");
  if (x) x.addEventListener("click", closeUtmModal);
  const bd = document.getElementById("utm-modal");
  if (bd) bd.addEventListener("click", (e) => { if (e.target === bd) closeUtmModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeUtmModal(); });
})();

["notice-close", "auto-status-close"].forEach((id) => {
  const b = document.getElementById(id);
  if (b) b.addEventListener("click", () => { b.parentElement.hidden = true; });
});

async function applyAutoDefault() {
  await initRules();
  try {
    const d = await getJSON("/api/levels");
    if (d && d.covered < d.total) {          // noch nicht alles eingestuft -> Ultimate an (stuft zuerst ein)
      utmMode = true;
      const cb = document.getElementById("utm-mode");
      if (cb) cb.checked = true;
      applyModeUI();
    }
  } catch {}
  renderModeHint(false);
  loadPuzzle();
}

setupRange();
setupSplitter();
setupAnalysisToggle();
setupPeriodSwitch();
setupHelp();
setupCollapsibles();
renderModeHint(false);
setupShadowSwitch();
setupTabs();
setupModePicker();
// v154: Klick auf Wappen oder Rang oben links oeffnet die Rangleiter
["brand-emblem", "brand-rank"].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.style.cursor = "pointer";
  el.addEventListener("click", () => {
    const rp = document.getElementById("rank-panel");
    const tc = rp && rp.closest(".tab-content");
    if (document.body.classList.contains("analysis-hidden")) {
      const t = document.getElementById("analysis-show");
      if (t) t.click();
    }
    if (tc && tc.dataset.tab) switchTab(tc.dataset.tab);
    if (rp) rp.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});
setupCollapsers();
setupTest();
setupExam();
setupSettings();
setupMistakeOverlay();
setupRadarOverlay();
setupProfiles();
setupReport();
setupMastery(); setupMasteryOverlay();
setupDetail();
setupMessages();
setupPuzzleAnalysis();
setupGenerator();
loadCollections().then(loadTags);
loadLevels();
loadTelemetry();
loadMiniCharts();
loadThemes();
loadRadar();
loadStats();
applyAutoDefault();

// ===== Gegner-Emote (Mini-Popup mit Bild + Ton, schliesst selbst) =========
const EMOTES = [
  { text: "Matt in vier? Viel Spass.", face: "smug",  hue: 28 },
  { text: "Das findest du nie.",       face: "grin",  hue: 350 },
  { text: "Nimm dir ruhig Zeit \u2026", face: "bored", hue: 205 },
  { text: "Zu tief fuer dich?",        face: "smug",  hue: 275 },
];

const EMOTES_SHOCK = [
  { text: "Das \u2026 hast du gesehen?!", face: "shock", hue: 200 },
  { text: "Unmoeglich!",                   face: "shock", hue: 145 },
  { text: "Wie hast du das gefunden?",     face: "shock", hue: 320 },
];
let tauntArmed = false;      // harte Matt-Aufgabe laeuft gerade
let EMOTE_FILES = { taunt: [], shock: [], sounds: {} };

async function loadEmoteFiles() {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw 0; return r.json(); };
  try { EMOTE_FILES = await get("/api/emotes"); }
  catch {
    // Fallback ohne Backend: static/emotes/emotes.json
    try { EMOTE_FILES = await get("/emotes/emotes.json"); } catch { /* bleibt bei SVG */ }
  }
  EMOTE_FILES.taunt = EMOTE_FILES.taunt || [];
  EMOTE_FILES.shock = EMOTE_FILES.shock || [];
  EMOTE_FILES.sounds = EMOTE_FILES.sounds || {};
}
loadEmoteFiles();

let emoteAudio = null;
function playEmoteSound(kind) {
  const key = kind === "shock" ? "shock" : "taunt";
  const url = (EMOTE_FILES.sounds || {})[key];
  if (url) {                                   // eigener Ton aus static/emotes/
    try { const a = new Audio(url); a.volume = 0.7; a.play(); return; } catch { /* weiter mit Synth */ }
  }
  try {
    emoteAudio = emoteAudio || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = emoteAudio;
    if (ctx.state === "suspended") ctx.resume();
    const t0 = ctx.currentTime;
    // spoettisch = absteigend, erschrocken = aufsteigend/hektisch
    const notes = kind === "shock"
      ? [[440, 0], [620, 0.12], [740, 0.24], [980, 0.36], [1240, 0.52]]
      : [[880, 0], [740, 0.16], [620, 0.32], [520, 0.48], [440, 0.7]];
    notes.forEach(([f, dt]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle"; o.frequency.setValueAtTime(f, t0 + dt);
      o.frequency.exponentialRampToValueAtTime(f * 0.94, t0 + dt + 0.22);
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.16, t0 + dt + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.34);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0 + dt); o.stop(t0 + dt + 0.36);
    });
    // tiefer Abschluss-Ton
    const o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o2.type = "sine";
    o2.frequency.setValueAtTime(kind === "shock" ? 300 : 220, t0 + 0.9);
    o2.frequency.exponentialRampToValueAtTime(kind === "shock" ? 900 : 150, t0 + 1.6);
    g2.gain.setValueAtTime(0.0001, t0 + 0.9);
    g2.gain.exponentialRampToValueAtTime(0.13, t0 + 0.98);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
    o2.connect(g2); g2.connect(ctx.destination);
    o2.start(t0 + 0.9); o2.stop(t0 + 1.65);
  } catch (e) { /* Ton ist optional */ }
}

function showEmote(custom, kind) {
  const host = document.getElementById("emote-host");
  if (!host) return;
  const key = kind === "shock" ? "shock" : "taunt";
  const pool = kind === "shock" ? EMOTES_SHOCK : EMOTES;
  const e = custom || pool[Math.floor(Math.random() * pool.length)];
  const files = (EMOTE_FILES[key] || []);
  const art = files.length
    ? '<img class="emote-img" src="' + files[Math.floor(Math.random() * files.length)] + '" alt="">'
    : emoteSvg(e);
  host.innerHTML = '<div class="emote-card">' + art +
    '<div class="emote-bubble">' + escHtml(e.text) + "</div></div>";
  host.classList.toggle("emote-shake", kind === "shock");
  host.hidden = false;
  // Ausserhalb des Bretts, aber buendig mit seiner rechten Kante:
  // bevorzugt oberhalb, sonst unterhalb.
  const board = document.getElementById("board");
  if (board) {
    const r = board.getBoundingClientRect();
    const c = host.getBoundingClientRect();
    const w = c.width || 240, h = c.height || 74;
    host.style.left = Math.round(Math.max(8, r.right - w)) + "px";
    host.style.top = (r.top - h - 10 >= 8)
      ? Math.round(r.top - h - 10) + "px"
      : Math.round(r.bottom + 10) + "px";
  }
  requestAnimationFrame(() => host.classList.add("show"));
  playEmoteSound(kind);
  clearTimeout(showEmote._t);
  showEmote._t = setTimeout(() => {
    host.classList.remove("show");
    setTimeout(() => { host.hidden = true; }, 320);
  }, 4200);
}

// Ausloeser: harte Aufgabe (>1900) mit Matt in 4 oder mehr
function maybeTaunt(p) {
  tauntArmed = false;
  if (!p || !p.rating || p.rating <= 1900) return;
  const th = p.themes || [];
  const deep = th.some((t) => /^mateIn([4-9]|\d{2})$/.test(t));
  tauntArmed = deep;
  if (deep) setTimeout(() => showEmote(), 900);
}

(function setupEmoteTest() {
  const b = document.getElementById("emote-test");
  let alt = false;
  if (b) b.addEventListener("click", () => {
    alt = !alt;                        // abwechselnd Spott und Schreck testen
    showEmote(null, alt ? "shock" : null);
  });
})();

// =====================================================================
// v150: Nochmal, Wiederholungsplaner, Laufbericht
// =====================================================================

// ---- "Nochmal": ein bestimmtes Puzzle erneut spielen (zaehlt als Wiederholung, ½ Gewicht)
function redoBtn(id) {
  return id ? '<button class="redo-btn" type="button" data-redo="' + escHtml(String(id)) +
    '" title="Nochmal spielen (zählt als Wiederholung)">↻</button>' : "";
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest && e.target.closest(".redo-btn");
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  if (testMode || examMode) {
    showToast(tx("toast.lockedRedo"), "bad");
    return;
  }
  let p;
  try {
    const r = await fetch("/api/puzzle/" + encodeURIComponent(b.dataset.redo));
    if (!r.ok) throw new Error(String(r.status));
    p = await r.json();
  } catch {
    showToast(tx("toast.puzzleNotFound"), "bad");
    return;
  }
  document.querySelectorAll(".overlay").forEach((o) => { o.hidden = true; });
  const exit = document.getElementById("trainer-exit");
  if (exit && !exit.hidden) exit.click();          // aus Drills/Movetrainer zurueck zum Puzzle
  p.repeat = true;
  setupPuzzle(p);
  pushMessage(tx("event.redo", { id: escHtml(p.id), rating: p.rating }), null, "event");
});

// ---- Wiederholungsplaner: Modus "Wiederholen" + "Heute faellig"
function setReviewMode(on) {
  if (on) wpSetId = null;
  reviewMode = !!on;
  const cb = document.getElementById("review-mode");
  if (cb) cb.checked = reviewMode;
  applyModeUI();
}
async function refreshReviewDue() {
  let d;
  try { d = await getJSON("/api/review/summary"); } catch { return; }
  const n = (d.due && d.due.puzzle) || 0;
  const el = document.getElementById("review-due");
  if (el) {
    el.textContent = n ? String(n) : "";
    el.hidden = !n;
    el.title = "Heute fällig: " + n + " Puzzles" +
      (d.dueTotal > n ? " (insgesamt " + d.dueTotal + " inkl. Movetrainer/Techniken)" : "");
  }
}
function reviewFeed(rv) {
  if (!rv || !rv.due) return;
  const days = Math.max(0, Math.round((new Date(rv.due) - Date.now()) / 86400000));
  const when = days <= 0 ? tx("review.today") : days === 1 ? tx("review.tomorrow") : tx("review.days", { n: days });
  const grade = { again: "nochmal", hard: "schwer", good: "gut", easy: "leicht" }[rv.last_grade] || rv.last_grade;
  pushMessage(tx("event.reviewNext", { wann: when, note: grade }), null, "event");
}
(function setupReviewMode() {
  const cb = document.getElementById("review-mode");
  if (cb) cb.addEventListener("change", (e) => {
    reviewMode = e.target.checked;
    if (reviewMode) hellMode = false;
    if (reviewMode) {
      autoMode = false; challengerMode = false; utmMode = false; hellMode = false; wpSetId = null;
      ["auto-mode", "challenger-mode", "utm-mode"].forEach((id) => {
        const x = document.getElementById(id); if (x) x.checked = false;
      });
      const ba = document.getElementById("brand-auto"); if (ba) ba.hidden = true;
    }
    applyModeUI();
    loadPuzzle();
  });
  refreshReviewDue();
})();

// ---- Laufbericht je Test / Pruefung (GET /api/run?ref=)
// A5a: letzter Lauf mit Kennung vom Server (Test bzw. Pruefung)
async function lastRunRef(kind) {
  try {
    if (kind === "exam") return ((await getJSON("/api/exam/last-result")) || {}).runRef || "";
    const d = await getJSON("/api/test/runs?limit=10");
    const r = ((d && d.runs) || []).find((x) => x.runRef);
    return r ? r.runRef : "";
  } catch { return ""; }
}
function runMissingHtml(msg) {
  return '<h2 class="panel-title">Laufbericht</h2><p class="modal-note">' + escHtml(msg) + "</p>" +
    '<p class="modal-actions"><button id="run-full" class="ghost-btn" type="button">Gesamtbericht &ouml;ffnen</button></p>';
}
async function openRunReport(ref, kind) {
  if (!ref) ref = await lastRunRef(kind);          // A5a: z. B. nach dem Neuladen
  if (!ref) { openReport(); return; }
  let rep;
  try {
    const r = await fetch("/api/run?ref=" + encodeURIComponent(ref));
    if (!r.ok) {                                 // Lauf vor v149 o. ae.: Hinweis statt stillem Wechsel
      const d = await r.json().catch(() => ({}));
      rep = { __missing: d.detail || ("Kein Bericht (HTTP " + r.status + ").") };
    } else rep = await r.json();
  } catch { openReport(); return; }
  let ov = document.getElementById("run-overlay");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "run-overlay";
    ov.className = "overlay";
    ov.innerHTML = '<div class="modal modal-wide"><button class="modal-close" type="button" ' +
      'id="run-close">&times;</button><div id="run-body"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.id === "run-close") ov.hidden = true;
      if (e.target.id === "run-full") { ov.hidden = true; openReport(); }
    });
  }
  let html;
  try { html = rep.__missing ? runMissingHtml(rep.__missing) : runReportHtml(rep); }
  catch (e) { console.error("[Laufbericht]", e); html = runMissingHtml("Bericht konnte nicht angezeigt werden: " + e.message); }
  document.getElementById("run-body").innerHTML = html;
  ov.hidden = false;
}

function runReportHtml(rep) {
  const pct = (x) => (x == null ? "-" : Math.round(x * 100) + " %");
  const title = rep.kind === "exam"
    ? "Prüfung " + (rep.level || "") + (rep.passed == null ? "" : rep.passed ? " · bestanden" : " · nicht bestanden")
    : (rep.testKind === "allround" ? "Allround-Test " + (rep.target || "") : "Schwächen-Test");
  const when = rep.start ? new Date(rep.start).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "";
  const perf = rep.performance || {};
  const card = (label, val, cls) => '<div class="result-card' + (cls ? " " + cls : "") +
    '"><div class="rc-label">' + label + '</div><div class="rc-value">' + val + "</div></div>";
  let html = '<h2 class="panel-title">Laufbericht</h2>' +
    '<p class="modal-note"><b>' + escHtml(title) + "</b> · " + escHtml(when) + "</p>" +
    '<div class="result-grid">' +
      card("Aufgaben", rep.n) + card("Quote", pct(rep.accuracy)) +
      card("Median", rep.medianSec != null ? rep.medianSec + " s" : "-") +
      card("Performance", (perf.elo || "-") + (perf.ci ? '<span class="tci"> ±' + perf.ci + "</span>" : "")) +
    "</div>";
  const prev = rep.previous;
  if (prev) {
    const dAcc = prev.deltaAccuracy != null ? Math.round(prev.deltaAccuracy * 100) : null;
    const dPerf = prev.deltaPerformance != null ? prev.deltaPerformance : null;
    const sgn = (v) => (v > 0 ? "+" : "") + v;
    const col = (v) => (v > 0 ? "var(--good)" : v < 0 ? "var(--bad)" : "var(--muted)");
    html += '<p class="gen-hint">Vergleich zum vorigen Lauf' +
      (prev.start ? " vom " + new Date(prev.start).toLocaleDateString("de-DE") : "") + ": " +
      (dAcc != null ? 'Quote <b style="color:' + col(dAcc) + '">' + sgn(dAcc) + " Pkt.</b>" : "") +
      (dPerf != null ? ' · Performance <b style="color:' + col(dPerf) + '">' + sgn(dPerf) + "</b>" : "") + "</p>";
  }
  const motifs = rep.motifs || [];
  if (motifs.length) {
    html += '<h3 class="sub-title">Je Motiv</h3><table class="ledger-table run-table"><thead><tr><th>Motiv</th>' +
      '<th class="num">Richtig</th><th class="num">Elo vorher</th><th class="num">Erwartet</th>' +
      '<th class="num">Leistung</th><th>Einordnung</th></tr></thead><tbody>' +
      motifs.map((m) => {
        const vcls = { automated: "vd-good", understood: "vd-ok", impulsive: "vd-warn", gap: "vd-bad" }[m.verdict] || "";
        return "<tr><td>" + escHtml(m.label) + '</td><td class="num">' + m.correct + "/" + m.n +
          '</td><td class="num">' + (m.eloBefore != null ? m.eloBefore : "-") +
          '</td><td class="num">' + pct(m.expected) +
          '</td><td class="num">' + (m.performance && m.performance.elo != null ? m.performance.elo : "-") +
          '</td><td><span class="verdict ' + vcls + '">' + escHtml(m.verdictLabel || "") + "</span></td></tr>";
      }).join("") + "</tbody></table>" +
      '<p class="gen-hint">' + (rep.speedBasis === "Bandnorm"
        ? "Tempo gegen deine Norm bei gleicher Schwierigkeit."
        : "Tempo: " + escHtml(rep.speedBasis || "unbekannt") + ".") +
      " Erwartet = Trefferwahrscheinlichkeit mit deiner Elo vor dem Lauf.</p>";
  }
  const failed = rep.failed || [];
  if (failed.length) {
    html += '<h3 class="sub-title">Falsch gelöst (' + failed.length + ")</h3>" +
      '<table class="ledger-table run-table"><thead><tr><th>Puzzle</th><th class="num">Rating</th><th>Motive</th>' +
      '<th>Gespielt</th><th class="num">Zeit</th><th></th></tr></thead><tbody>' +
      failed.map((f) => {
        const id = isLichessId(f.puzzleId)
          ? '<a href="https://lichess.org/training/' + f.puzzleId + '" target="_blank" rel="noopener">' + f.puzzleId + "</a>"
          : escHtml(f.puzzleId);
        return "<tr><td>" + id + '</td><td class="num">' + f.rating + "</td><td>" +
          escHtml((f.motifs || []).join(", ")) + "</td><td>" +
          (f.revealed ? "Lösung angesehen" : escHtml(f.played || "-")) + '</td><td class="num">' +
          (f.sec != null ? f.sec + " s" : "-") + "</td><td>" + redoBtn(f.puzzleId) + "</td></tr>";
      }).join("") + "</tbody></table>";
  }
  html += '<div class="modal-actions"><button id="run-full" class="ghost-btn" type="button">' +
    "Zum Gesamtbericht</button></div>";
  return html;
}

// ---- Woodpecker: feste Sets in Zyklen (28 -> 14 -> 7 -> 4 -> 2 -> 1 Tage)
function wpOverlay() {
  let ov = document.getElementById("wp-overlay");
  if (ov) return ov;
  ov = document.createElement("div");
  ov.id = "wp-overlay";
  ov.className = "overlay";
  ov.hidden = true;
  ov.innerHTML = '<div class="modal modal-wide"><button class="modal-close" type="button" id="wp-close">&times;</button>' +
    '<h2 class="panel-title">Woodpecker</h2><div id="wp-body"></div></div>';
  document.body.appendChild(ov);
  ov.addEventListener("click", wpClick);
  return ov;
}
function fmtDur(ms) {
  if (!ms) return "-";
  if (ms < 60000) return Math.round(ms / 1000) + " s";
  const m = Math.round(ms / 60000);
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min";
}
async function openWoodpecker() {
  const ov = wpOverlay();
  ov.hidden = false;
  const body = document.getElementById("wp-body");
  body.innerHTML = '<p class="stat-empty">Wird geladen …</p>';
  let d;
  try { d = await getJSON("/api/wp/sets"); } catch { body.innerHTML = '<p class="stat-empty">Nicht erreichbar.</p>'; return; }
  const sets = d.sets || [];
  const setHtml = sets.map((s) => {
    const cyc = (s.cycles || []).map((c) =>
      "<tr><td>" + c.cycle + '</td><td class="num">' + c.done + "/" + c.total + '</td><td class="num">' +
      (c.accuracy == null ? "-" : Math.round(c.accuracy * 100) + " %") + '</td><td class="num">' +
      fmtDur(c.totalMs) + '</td><td class="num">' + (c.finished
        ? (Math.round(c.days * 10) / 10).toLocaleString("de-DE") + " von " + c.targetDays + " Tagen"
        : "Tag " + (Math.floor(c.days) + 1) + " von " + c.targetDays) +
      "</td><td>" + (c.finished ? (c.onTarget ? '<span class="verdict vd-good">im Ziel</span>' : '<span class="verdict vd-warn">über Ziel</span>')
        : '<span class="verdict vd-ok">läuft</span>') + "</td></tr>").join("");
    const running = !!s.current;
    const act = running
      ? '<button class="primary-btn small" data-wp-go="' + s.id + '">Weiter lösen (' + s.current.done + "/" + s.current.total + ")</button>"
      : '<button class="primary-btn small" data-wp-start="' + s.id + '">Zyklus ' + ((s.cycles || []).length + 1) +
        " starten (Ziel " + s.nextTargetDays + " Tage)</button>";
    return '<section class="wp-set"><div class="wp-head"><b>' + escHtml(s.name) + "</b>" +
      '<span class="mono">' + s.size + " Puzzles · " + escHtml({ auswahl: "Auswahl", fehler: "aus Fehlern", import: "Sammlung" }[s.source] || s.source) +
      "</span>" + act + '<button class="ghost-btn small" data-wp-del="' + s.id + '" title="Set löschen">Löschen</button></div>' +
      (cyc ? '<table class="ledger-table run-table"><thead><tr><th>Zyklus</th><th class="num">Gelöst</th><th class="num">Quote</th>' +
        '<th class="num">Zeit</th><th class="num">Zeitraum</th><th></th></tr></thead><tbody>' + cyc + "</tbody></table>" : "") +
      "</section>";
  }).join("");
  const rmin = document.getElementById("r-min"), rmax = document.getElementById("r-max");
  body.innerHTML =
    '<p class="modal-note">Ein festes Set immer wieder lösen, jeder Durchgang in der halben Zeit: ' +
    "28 → 14 → 7 → 4 → 2 → 1 Tage. Ziel: die Muster so automatisieren, dass du sie in Partien siehst.</p>" +
    (setHtml || '<p class="stat-empty">Noch kein Set.</p>') +
    '<h3 class="sub-title">Neues Set</h3><div class="wp-form">' +
      '<label>Name <input id="wp-name" type="text" value="Set ' + (sets.length + 1) + '"></label>' +
      '<label>Quelle <select id="wp-source"><option value="auswahl">Auswahl (Rating, Themen)</option>' +
      '<option value="fehler">Aus meinen Fehlern</option><option value="import">Ganze Sammlung</option></select></label>' +
      '<label>Anzahl <input id="wp-size" type="number" min="10" max="1000" value="150"></label>' +
      '<label>Rating <input id="wp-min" type="number" value="' + (rmin ? rmin.value : 1200) + '"> – ' +
      '<input id="wp-max" type="number" value="' + (rmax ? rmax.value : 1800) + '"></label>' +
      '<p class="gen-hint">Datenbank: <b>' + escHtml(activeCollection) + "</b>" +
      (selectedThemes.size ? " · Themen: " + escHtml([...selectedThemes].join(", ")) : " · alle Themen") +
      " (wie oben eingestellt). Bereits gelöste Puzzles werden bei „Auswahl“ ausgelassen.</p>" +
      '<button class="primary-btn" id="wp-create">Set anlegen</button></div>';
}
async function wpClick(e) {
  const ov = document.getElementById("wp-overlay");
  if (e.target === ov || e.target.id === "wp-close") { ov.hidden = true; return; }
  const t = e.target.closest("button");
  if (!t) return;
  const post = (u, b) => fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) });
  if (t.id === "wp-create") {
    const src = document.getElementById("wp-source").value;
    const body = {
      source: src, name: document.getElementById("wp-name").value || "Set",
      size: parseInt(document.getElementById("wp-size").value, 10) || 150,
      minRating: parseInt(document.getElementById("wp-min").value, 10) || 0,
      maxRating: parseInt(document.getElementById("wp-max").value, 10) || 4000,
      themes: src === "auswahl" ? [...selectedThemes] : [], collection: activeCollection,
    };
    t.disabled = true;
    const r = await post("/api/wp/sets", body);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { showToast(j.detail || tx("toast.wpCreateFail"), "bad"); t.disabled = false; return; }
    showToast(tx("toast.wpCreated", { n: j.size || "" }), "good");
    openWoodpecker();
    return;
  }
  if (t.dataset.wpStart) {
    const r = await post("/api/wp/sets/" + t.dataset.wpStart + "/cycle");
    if (!r.ok) { const j = await r.json().catch(() => ({})); showToast(j.detail || tx("toast.wpStartFail"), "bad"); return; }
    startWoodpecker(parseInt(t.dataset.wpStart, 10));
    return;
  }
  if (t.dataset.wpGo) { startWoodpecker(parseInt(t.dataset.wpGo, 10)); return; }
  if (t.dataset.wpDel) {
    if (!(await window.PT.confirm("Set wirklich löschen? Die Versuche bleiben in deiner Statistik."))) return;
    await fetch("/api/wp/sets/" + t.dataset.wpDel, { method: "DELETE" });
    if (wpSetId === parseInt(t.dataset.wpDel, 10)) stopWoodpecker();
    openWoodpecker();
  }
}
function startWoodpecker(id) {
  if (testMode || examMode) { showToast(tx("toast.wpBusy"), "bad"); return; }
  autoMode = false; challengerMode = false; utmMode = false; hellMode = false; setReviewMode(false);
  ["auto-mode", "challenger-mode", "utm-mode"].forEach((x) => { const c = document.getElementById(x); if (c) c.checked = false; });
  wpSetId = id;
  applyModeUI();
  document.getElementById("wp-overlay").hidden = true;
  const exit = document.getElementById("trainer-exit");
  if (exit && !exit.hidden) exit.click();
  pushMessage(tx("event.wpRunning"), null, "event");
  loadPuzzle();
}
function stopWoodpecker() {
  wpSetId = null;
  applyModeUI();
}
function finishWoodpeckerCycle(st) {
  stopWoodpecker();
  const c = st && st.cycles && st.cycles[st.cycles.length - 1];
  const txt = c
    ? "Zyklus " + c.cycle + " fertig: " + Math.round((c.accuracy || 0) * 100) + " % in " + fmtDur(c.totalMs) +
      ", " + (Math.round(c.days * 10) / 10).toLocaleString("de-DE") + " von " + c.targetDays + " Tagen" + (c.onTarget ? " – im Ziel." : ".")
    : "Zyklus fertig.";
  pushMessage(tx("milestone.wpCycle", { text: escHtml(txt) }), "good", "milestone");
  showToast(tx("toast.wpCycle"), "good");
  openWoodpecker();
  loadPuzzle();
}
document.getElementById("wp-open")?.addEventListener("click", openWoodpecker);

// v168: Layout-Schutz bei schmalen Fenstern (1366 px): "Naechstes Puzzle" nicht umbrechen,
// Kopf ueber dem Brett nicht unter die Trainer-Leiste links schieben.
(function layoutGuard() {
  const st = document.createElement("style");
  st.id = "layout-guard-v168";
  // v170: Aufklapp-Pfeile ueberall als gezeichneter Winkel, 12 px (ui_regeln.md) statt Schriftzeichen
  st.textContent = "#next-btn{white-space:nowrap}" +
    ".collapse-icon{font-size:0 !important;width:12px;height:12px;display:inline-flex !important;align-items:center;" +
    "justify-content:center;transition:transform .15s;flex:0 0 12px;vertical-align:middle}" +
    ".collapse-icon::before{content:'';width:6px;height:6px;border-right:1.5px solid currentColor;" +
    "border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg)}" +
    ".collapsed .collapse-icon{transform:rotate(-90deg)}";
  document.head.appendChild(st);
  const fix = () => {
    // v172: Kopfzeile ("Am Zug / Rating / Motive") so breit wie das Brett und buendig darueber -
    // vorher zentriert mit Textbreite, dadurch rutschte sie je nach Inhalt zur Mitte
    const top = document.getElementById("puzzle-top");
    const board = document.getElementById("board");
    if (!top || !board) return;
    const w = Math.round(board.getBoundingClientRect().width);
    if (w > 200) { top.style.width = w + "px"; top.style.maxWidth = "100%"; top.style.paddingLeft = ""; }
  };
  try { new ResizeObserver(() => requestAnimationFrame(fix)).observe(document.getElementById("board")); } catch (_) { /* */ }
  window.addEventListener("resize", () => requestAnimationFrame(fix));
  setTimeout(fix, 300); setTimeout(fix, 1500);
})();
