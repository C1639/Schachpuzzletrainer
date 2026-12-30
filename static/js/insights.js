/*
 * Puzzletrainer - Fehler-Erkenntnisse (v155)
 * ------------------------------------------
 * Sucht in den Versuchen des Fehlerprofils nach Mustern, die deine Elo NICHT
 * erklaert: Je Versuch wird aus Puzzle-Rating und deiner Motiv-Elo die
 * erwartete Fehlerwahrscheinlichkeit berechnet. Eine Gruppe (z. B. "nachts",
 * "nach einem Fehler", "Endspiel") gilt nur dann als auffaellig, wenn dort
 * deutlich mehr Fehler passieren als erwartet (z-Wert, Mindestanzahl).
 * So taucht "schwere Aufgaben = mehr Fehler" nicht als Muster auf.
 *
 * window.__errInsights(records) -> { html, findings }
 * Texte: msg_texts.js (Gruppe "Fehler-Erkenntnisse"), Sprache ueber tx().
 * Klassisches Script, nach app.js einbinden.
 */
(() => {
  "use strict";
  const EN = () => window.__lang === "en";
  const tx = (k, v) => (window.__tx ? window.__tx(k, v) : k);
  const pc = (x) => Math.round(x * 100);
  const TOD = [
    { from: 0, to: 5, de: "Nachts (0–5 Uhr)", deS: "nachts", en: "At night (0–5)", enS: "at night" },
    { from: 6, to: 11, de: "Morgens (6–11 Uhr)", deS: "morgens", en: "In the morning (6–11)", enS: "in the morning" },
    { from: 12, to: 17, de: "Nachmittags (12–17 Uhr)", deS: "nachmittags", en: "In the afternoon (12–17)", enS: "in the afternoon" },
    { from: 18, to: 23, de: "Abends (18–23 Uhr)", deS: "abends", en: "In the evening (18–23)", enS: "in the evening" },
  ];
  const DAYS = { Mo: ["Montag", "Monday"], Di: ["Dienstag", "Tuesday"], Mi: ["Mittwoch", "Wednesday"], Do: ["Donnerstag", "Thursday"],
                 Fr: ["Freitag", "Friday"], Sa: ["Samstag", "Saturday"], So: ["Sonntag", "Sunday"] };
  const PHASE = { Endspiel: ["Endspiel", "endgame"], Mittelspiel: ["Mittelspiel", "middlegame"], Eroeffnung: ["Eröffnungs", "opening"] };
  const SIDE = { Weiss: ["Weiß", "White"], Schwarz: ["Schwarz", "Black"] };
  const LEN = { "sehr lang": ["sehr lang", "very long"], lang: ["lang", "long"] };
  const L = (pair) => pair[EN() ? 1 : 0];

  // Abgeleitete Felder anhaengen (auch fuer den Beispiel-Filter des Fehlerprofils)
  function enrich(recs) {
    const elo = window.__motifElo ? window.__motifElo() : {};
    const vals = Object.values(elo);
    const base = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 1500;
    const sorted = [...recs].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    let prev = null, pos = 0;
    const now = Date.now();
    for (const r of sorted) {
      const t = new Date(r.ts);
      const h = t.getHours();
      const tod = TOD.find((x) => h >= x.from && h <= x.to);
      r.tod = tod ? L([tod.de, tod.en]) : null;
      r._todS = tod ? L([tod.deS, tod.enS]) : null;
      const gap = prev ? (t - new Date(prev.ts)) / 60000 : Infinity;
      pos = gap > 30 ? 1 : pos + 1;
      r._pos = pos;
      r._afterFail = !!(prev && gap <= 30 && !prev.correct);
      r.afterFail = r._afterFail ? L(["nach einem Fehler", "after a mistake"]) : null;
      r.recent = now - t < 7 * 86400000 ? L(["letzte 7 Tage", "last 7 days"]) : L(["davor", "before"]);
      const e = elo[r.motif] != null ? elo[r.motif] : base;
      const p = 1 / (1 + Math.pow(10, ((r.rating || e) - e) / 400));     // Chance, richtig zu loesen
      r._q0 = Math.min(0.95, Math.max(0.05, 1 - p));                    // erwartete Fehlerchance (heutige Elo)
      r._month = String(r.ts).slice(0, 7);
      prev = r;
    }
    // Die Elo ist von heute, die Versuche reichen Monate zurueck. Damit Fortschritt
    // nicht als "Muster" auftaucht, wird die Erwartung je Monat auf deine tatsaechliche
    // Fehlerzahl geeicht (Verschiebung auf der Logit-Skala). Uebrig bleibt nur, was
    // innerhalb eines Monats von deinem Niveau abweicht.
    const byMonth = {};
    sorted.forEach((r) => { (byMonth[r._month] = byMonth[r._month] || []).push(r); });
    const calib = (list) => {
      const O = list.filter((r) => !r.correct).length;
      let lo = -4, hi = 4;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        const E = list.reduce((a, r) => a + shift(r._q0, mid), 0);
        if (E > O) hi = mid; else lo = mid;
      }
      return (lo + hi) / 2;
    };
    const dAll = calib(sorted);
    Object.values(byMonth).forEach((list) => {
      const d = list.length >= 40 ? calib(list) : dAll;
      list.forEach((r) => { r._q = shift(r._q0, d); });
    });
  }
  function shift(q, d) {
    const l = Math.log(q / (1 - q)) + d;
    return Math.min(0.97, Math.max(0.03, 1 / (1 + Math.exp(-l))));
  }

  function stat(list) {
    let n = 0, O = 0, E = 0, V = 0;
    for (const r of list) { n++; if (!r.correct) O++; E += r._q; V += r._q * (1 - r._q); }
    const z = V > 0 ? (O - E) / Math.sqrt(V) : 0;
    return { n, O, E, z, rate: n ? O / n : 0, exp: n ? E / n : 0 };
  }
  const bad = (s, n, z, d) => s.n >= n && s.z >= z && s.rate - s.exp >= d;
  const good = (s, n, z, d) => s.n >= n && s.z <= -z && s.exp - s.rate >= d;

  function find(recs) {
    const out = [];
    const push = (key, vars, s, filter, isGood) => out.push({ key, vars, s, filter, good: !!isGood, score: Math.abs(s.z) });
    // Tageszeit
    let bestGood = null;
    for (const t of TOD) {
      const lab = L([t.de, t.en]);
      const s = stat(recs.filter((r) => r.tod === lab));
      if (bad(s, 20, 2.2, 0.06)) push("ins.tod", { zeit: lab }, s, [{ dim: "tod", val: lab }]);
      else if (good(s, 30, 2.2, 0.06) && (!bestGood || s.z < bestGood.s.z)) bestGood = { lab, s };
    }
    if (bestGood) push("ins.todGood", { zeit: bestGood.lab }, bestGood.s, [{ dim: "tod", val: bestGood.lab }], true);
    // Wochentag + Tageszeit, sonst Wochentag allein
    for (const d of Object.keys(DAYS)) {
      const dayRecs = recs.filter((r) => r.weekday === d);
      let hit = false;
      for (const t of TOD) {
        const lab = L([t.de, t.en]);
        const s = stat(dayRecs.filter((r) => r.tod === lab));
        if (bad(s, 12, 2.5, 0.12)) {
          push("ins.dayTod", { tag: L(DAYS[d]), zeit: L([t.deS, t.enS]) }, s, [{ dim: "weekday", val: d }, { dim: "tod", val: lab }]);
          hit = true;
        }
      }
      if (!hit) {
        const s = stat(dayRecs);
        if (bad(s, 20, 2.2, 0.06)) push("ins.day", { tag: L(DAYS[d]) }, s, [{ dim: "weekday", val: d }]);
      }
    }
    // Muedigkeit: ab dem wievielten Puzzle einer Sitzung
    for (const t of [20, 30, 40, 50, 70]) {
      const s = stat(recs.filter((r) => r._pos > t));
      if (bad(s, 20, 2, 0.08)) {
        const lab = L(["ab Puzzle " + (t + 1), "from puzzle " + (t + 1)]);
        recs.forEach((r) => { r.sessBand = r._pos > t ? lab : null; });
        push("ins.fatigue", { ab: t + 1 }, s, [{ dim: "sessBand", val: lab }]);
        break;
      }
    }
    // Nach einem Fehler
    { const s = stat(recs.filter((r) => r._afterFail));
      if (bad(s, 20, 2, 0.08)) push("ins.tilt", {}, s, [{ dim: "afterFail", val: L(["nach einem Fehler", "after a mistake"]) }]); }
    // Tempo
    { const s = stat(recs.filter((r) => r.speed === "sehr schnell"));
      if (bad(s, 15, 2, 0.06)) push("ins.fast", {}, s, [{ dim: "speed", val: "sehr schnell" }]);
      else if (good(s, 30, 2.5, 0.05)) push("ins.fastGood", {}, s, [{ dim: "speed", val: "sehr schnell" }], true); }
    { const s = stat(recs.filter((r) => r.speed === "langsam"));
      if (bad(s, 20, 2.2, 0.06)) push("ins.slow", {}, s, [{ dim: "speed", val: "langsam" }]); }
    // Partiephase
    for (const ph of Object.keys(PHASE)) {
      const s = stat(recs.filter((r) => r.phase === ph));
      if (bad(s, 20, 2, 0.05)) push("ins.phase", { phase: L(PHASE[ph]) }, s, [{ dim: "phase", val: ph }]);
    }
    // Farbe
    for (const sd of Object.keys(SIDE)) {
      const s = stat(recs.filter((r) => r.sideLabel === sd));
      if (bad(s, 30, 2.2, 0.05)) push("ins.side", { farbe: L(SIDE[sd]) }, s, [{ dim: "sideLabel", val: sd }]);
    }
    // Laenge der Loesung
    for (const ln of ["sehr lang", "lang"]) {
      const s = stat(recs.filter((r) => r.len === ln));
      if (bad(s, 20, 2, 0.08)) { push("ins.long", { laenge: L(LEN[ln]) }, s, [{ dim: "len", val: ln }]); break; }
    }
    // Fehlerort: erster Zug richtig, spaeter daneben
    { const fails = recs.filter((r) => !r.correct && r.plyClass);
      const late = fails.filter((r) => r.plyClass !== "frueh").length;
      if (fails.length >= 20 && late / fails.length >= 0.45) {
        out.push({ key: "ins.deep", vars: { anteil: pc(late / fails.length) },
                   s: { n: fails.length, rate: late / fails.length, exp: null, z: 0 }, filter: null, good: false, score: 2 + late / fails.length }); } }
    // Trend: letzte 7 Tage gegen davor
    { const recLab = L(["letzte 7 Tage", "last 7 days"]);
      const a = recs.filter((r) => r.recent === recLab), b = recs.filter((r) => r.recent !== recLab);
      if (a.length >= 25 && b.length >= 25) {
        const s = stat(a);
        if (bad(s, 25, 2, 0.07)) push("ins.trend", {}, s, [{ dim: "recent", val: recLab }]);
        else if (good(s, 25, 2, 0.07)) push("ins.trendGood", {}, s, [{ dim: "recent", val: recLab }], true);
      } }
    const bads = out.filter((f) => !f.good).sort((x, y) => y.score - x.score).slice(0, 5);
    const goods = out.filter((f) => f.good).sort((x, y) => y.score - x.score).slice(0, 2);
    return bads.concat(goods);
  }

  function card(f, i) {
    const ev = f.s.exp == null
      ? L(["bei " + f.s.n + " Fehlern", "in " + f.s.n + " mistakes"])
      : tx("ins.evidence", { rate: pc(f.s.rate), n: f.s.n, exp: pc(f.s.exp) });
    const bar = f.s.exp == null ? "" :
      '<span class="ins-bar" title="' + L(["Balken: deine Fehlerquote, Strich: erwartet", "Bar: your error rate, line: expected"]) + '">' +
      '<i class="obs" style="width:' + pc(f.s.rate) + '%"></i><i class="exp" style="left:' + pc(f.s.exp) + '%"></i></span>';
    return '<div class="ins-card ' + (f.good ? "good" : "bad") + '">' +
      '<span class="ins-ic">' + (f.good ? "✓" : "!") + "</span>" +
      '<div class="ins-main"><p class="ins-text">' + tx(f.key, f.vars) + "</p>" +
      '<p class="ins-ev">' + bar + "<span>" + ev + "</span></p></div>" +
      (f.filter ? '<button type="button" class="ghost-btn small" data-ins="' + i + '">' +
        L(["Beispiele", "Examples"]) + "</button>" : "") + "</div>";
  }

  let lastFindings = [];
  window.__errInsights = function (records) {
    const recs = (records || []).filter((r) => r && r.ts);
    enrich(recs);
    const all = stat(recs);
    const head = '<p class="ins-sum">' + tx("ins.summary", { n: all.n, fails: all.O, quote: pc(all.rate), exp: pc(all.exp) }) + "</p>";
    if (recs.length < 150) {
      lastFindings = [];
      return { html: head + '<p class="ins-thin">' + tx("ins.thin", { n: recs.length }) +
        ' <button type="button" class="ghost-btn small" data-ins-all>' + L(["Gesamt zeigen", "Show all time"]) + "</button></p>", findings: [] };
    }
    lastFindings = find(recs);
    return { html: head + (lastFindings.length
      ? '<div class="ins-list">' + lastFindings.map(card).join("") + "</div>"
      : '<p class="ins-none">' + tx("ins.none") + "</p>"), findings: lastFindings };
  };
  // Klicks im Fehlerprofil
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ins]");
    if (b) {
      const f = lastFindings[+b.dataset.ins];
      if (f && f.filter && typeof window.__setDetailFilter === "function") {
        window.__setDetailFilter(f.filter);
        const d = document.querySelector('.detail-section-d');
        if (d) d.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }
    if (e.target.closest("[data-ins-all]")) {
      const g = document.querySelector('#detail-days button[data-days=""]');
      if (g) g.click();
    }
  });
})();
