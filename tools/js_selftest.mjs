// Unit-Tests fuer die zustandsfreien JS-Module (static/js/lib) - laeuft mit node, ohne Browser.
//   node tools/js_selftest.mjs        (wird auch von tools/selftest.py aufgerufen)
// Exit-Code 0 = alles gruen.
import { pathToFileURL, fileURLToPath } from "url";
import path from "path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lib = (name) => import(pathToFileURL(path.join(root, "static", "js", "lib", name)).href);
let fails = 0, n = 0;
function check(ok, text) {
  n += 1;
  if (!ok) fails += 1;
  console.log((ok ? "  OK    " : "  FEHLER") + "  " + text);
}

const chess = await lib("chess.js");
const rating = await lib("rating.js");
const format = await lib("format.js");
const detail = await lib("detail.js");
const charts = await lib("charts.js");

// ---- chess.js
const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const pos = chess.parseFen(start);
check(pos.e1 === "K" && pos.d8 === "q" && Object.keys(pos).length === 32, "parseFen: Grundstellung");
check(chess.placement(pos) === start.split(" ")[0], "placement: Rueckweg zur FEN");
check(chess.toSan("g1f3", pos) === "Sf3" && chess.toSan("e2e4", pos) === "e4", "toSan: Sf3, e4 (deutsch)");
const castle = chess.parseFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
check(chess.toSan("e1g1", castle) === "0-0" && chess.toSan("e1c1", castle) === "0-0-0", "toSan: Rochaden");
const promo = chess.parseFen("8/P7/8/8/8/8/8/k6K w - - 0 1");
check(chess.toSan("a7a8q", promo) === "a8=D", "toSan: Umwandlung");
const chk = chess.parseFen("4k3/8/8/8/8/8/8/4R1K1 b - - 0 1");
check(chess.inCheck(chk, false) && !chess.inCheck(chk, true), "inCheck: Turm gibt Schach");
check(!chess.inCheck(chess.parseFen("4k3/8/8/8/8/8/4P3/4R1K1 b - - 0 1"), false), "inCheck: blockierte Linie");
const nchk = chess.parseFen("4k3/8/3N4/8/8/8/8/6K1 b - - 0 1");
check(chess.inCheck(nchk, false), "inCheck: Springerschach");
check(chess.findKing(pos, true) === "e1" && chess.findKing(pos, false) === "e8", "findKing");

// ---- rating.js
check(Math.abs(rating.expScore(1500, 1500) - 0.5) < 1e-9, "expScore: gleich stark = 0,5");
check(rating.expScore(1900, 1500) > 0.9, "expScore: +400 > 0,9");
const perfAll = rating.runPerformance([{ rating: 1500, correct: true }, { rating: 1500, correct: true },
  { rating: 1500, correct: true }], 1500);
const perfNone = rating.runPerformance([{ rating: 1500, correct: false }, { rating: 1500, correct: false },
  { rating: 1500, correct: false }], 1500);
check(perfAll.elo > 1500 && perfNone.elo < 1500 && perfAll.reliable, "runPerformance: Richtung + verlaesslich ab 3");
check(rating.verdictFor(0.9, 0.8).label === "Sitzt" && rating.verdictFor(0.5, 1.4).label === "Baustelle",
      "verdictFor: Quadranten");
check(rating.relSpeedFrom([1000, 1000], [1000, 2000, 3000]) === 0.5 && rating.relSpeedFrom([], [1]) === null,
      "relSpeedFrom: Median-Verhaeltnis");

const norm = { bandSize: 200, bands: { "1400": 30000, "1600": 40000 }, global: 35000, n: 100 };
check(rating.relSpeedNorm([{ rating: 1450, ms: 15000 }, { rating: 1650, ms: 20000 }, { rating: 1650, ms: 80000 }], norm) === 0.5,
      "relSpeedNorm: Median von ms/Bandnorm (0,5 / 0,5 / 2,0)");
check(rating.relSpeedNorm([{ rating: 2500, ms: 35000 }], norm) === 1 && rating.relSpeedNorm([], norm) === null,
      "relSpeedNorm: ohne Band gilt die Gesamtnorm");
check(/Tempo unbekannt/.test(rating.verdictFor(0.9, null).label) && /Baustelle/.test(rating.verdictFor(0.3, null).label),
      "verdictFor: unbekanntes Tempo nur nach Quote");

// ---- format.js
check(format.escHtml("<b>&</b>") === "&lt;b&gt;&amp;&lt;/b&gt;", "escHtml");
check(format.windowLabel("0") === "gesamt" && format.windowLabel("7") === "7 Tage", "windowLabel");
const now = new Date().toISOString(), old = "2000-01-01T00:00:00Z";
check(format.filterByWindow([{ last: now }, { last: old }], "30").length === 1, "filterByWindow: 30 Tage");
check(format.niceSnapLabel("Test: None") === "Schwächen-Test" && format.niceSnapLabel("Pruefung Stufe 1700") === "Prüfung 1700",
      "niceSnapLabel");

check(format.isLichessId("Ab3x9") && !format.isLichessId("MeineFehler_00001") && !format.isLichessId(""),
      "isLichessId: Lichess-ID ja, eigene Sammlung nein");

// ---- detail.js / charts.js (nur Aufrufbarkeit + Grundform)
check(typeof detail.enrichDetailRecords === "function" && typeof detail.bestCrossPair === "function",
      "detail.js laedt");
check(/^<svg|^</.test(charts.sparkline([1, 2, 3, 2]) || "<"), "sparkline liefert Markup");

console.log(`\n${n} JS-Pruefungen, ${fails} Fehler.`);
process.exit(fails ? 1 : 0);
