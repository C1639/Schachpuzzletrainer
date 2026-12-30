/* Puzzletrainer - Langzeitauswertung, neue Aufteilung (2026-12-20)
 * ---------------------------------------------------------------
 * Ordnet den Reiter "Langzeitauswertung" neu, ohne die vorhandenen Bereiche zu veraendern:
 *   Kopf (vorhanden), darunter frei waehlbare Abschnitte wie im Reiter Status:
 *   jeder Abschnitt hat "Ausblenden" (x) und bleibt offen, bis man ihn schliesst; geschlossene
 *   stehen als einzeilige Kacheln (3 je Zeile). Reine Anzeige-Abschnitte gibt es zusaetzlich
 *   als kleines Widget (halbe Breite). "Gesamtansicht" oeffnet alles in einem neuen Browser-Tab
 *   (gleiche Seite mit ?lz=voll, alle Bereiche mit ihren Reglern).
 * Vorhandene Bereiche werden nur umgehaengt (kein Neuaufbau), neue Kurzfassungen lesen
 * ausschliesslich ueber GET. Keine neuen Einstellungen, nichts wird im Trainer gespeichert
 * (nur Auswahl und Groesse je Browser: localStorage ui.lzn.state / ui.lzn.size).
 * Abschalten ohne Ausbau: localStorage.setItem("ui.lzn.off","1") und neu laden.
 */
(function () {
  "use strict";
  if (window.__lzn) return;
  try { localStorage.removeItem("ui.vorschau.settings"); } catch (_) { /* Einstellungen bleiben bei 3 Reitern (Marty, 20.12.2026) */ }
  try { if (localStorage.getItem("ui.lzn.off") === "1") return; } catch (_) { /* privat */ }
  window.__lzn = { version: 1 };

  var WIDE = 860, FULL = /[?&]lz=voll\b/.test(location.search);
  var TIERS = ["Eisen", "Bronze", "Silber", "Gold", "Platin", "Diamant", "Meister", "Gro\u00dfmeister", "Champion"];
  var NOTE = '<div class="lzn-note">Noch keine Daten.</div>';
  var tab = null, root = null, grid = null, tiles = null, wide = false;
  var D = {}, lastLoad = 0, secs = [];
  // Vorschau "fortperf": Zahl, Kurve und Trend zeigen die Performance (Schnitt der taktischen Motiv-Elos,
  // dieselbe Zahl wie im Kopf) statt des Schnitts aller Themen aus /api/history.
  var FORTP = false; try { FORTP = localStorage.getItem("ui.vorschau.fortperf") === "1"; } catch (_) { /* privat */ }
  function serie() {
    var m = FORTP && D.mh && D.mh.meanSeries;
    if (m && m.length) return m.map(function (p) { return { ts: p[0], rating: p[1], motifs: 99 }; });
    return (D.hist && D.hist.series) || [];
  }

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var num = function (n) { return Math.round(n).toLocaleString("de-DE"); };
  var sgn = function (n, d) { var v = Math.abs(n).toFixed(d || 0).replace(".", ","); return (n > 0 ? "+" : n < 0 ? "\u2212" : "\u00b1") + v; };
  // Gemeinsamer Zwischenspeicher fuer GET-Abrufe (15 s): mehrere Skripte, die dieselbe Adresse
  // brauchen, loesen nur einen Abruf aus. Steht gleichlautend in ui_runde3.js.
  var ptGet = window.__ptGet = window.__ptGet || (function () {
    var C = {};
    return function (u, ttl) {
      var c = C[u], now = Date.now();
      if (c && now - c.t < (ttl === undefined ? 15000 : ttl)) return c.p;
      var p = fetch(u).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
      C[u] = { t: now, p: p };
      p.catch(function () { if (C[u] && C[u].p === p) delete C[u]; });
      return p;
    };
  })();
  var get = function (u) { return ptGet(u).catch(function () { return null; }); };
  var lsGet = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
  var lsSet = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* voll */ } };
  var day = function (d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };
  var monday = function (d) { var t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return t; };
  var isoMonday = function (key) {            // "2026-W31" -> Montag dieser Woche
    var m = /^(\d{4})-W(\d{1,2})$/.exec(key || ""); if (!m) return null;
    var j4 = new Date(+m[1], 0, 4, 12), w1 = monday(j4); w1.setDate(w1.getDate() + (+m[2] - 1) * 7); return w1;
  };
  var mark = function (level) { return level === "gesichert" ? "\u25cf" : level === "hinweis" ? "\u25cb" : "\u00b7"; };
  var CHEV = '<svg class="lzn-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var CSS = [
    ".lzn-on>*:not(#lzn):not(#telemetry){display:none!important}",
    "#lzn{display:flex;flex-direction:column;gap:8px;margin-top:8px;font-size:12px;line-height:1.35}",
    "#lzn .lzn-top{display:flex;align-items:center;gap:8px;justify-content:flex-end}",
    "#lzn .lzn-top b{font-size:15px;font-weight:600;margin-right:auto}",
    "#lzn .lzn-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-items:start;grid-auto-flow:dense}",
    "#lzn.lzn-wide .lzn-grid{grid-template-columns:repeat(4,minmax(0,1fr))}",
    "#lzn .lzn-L{grid-column:span 2}",
    "#lzn .lzn-grid:empty,#lzn .lzn-tiles:empty{display:none}",
    "#lzn .lzn-sec{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 12px;min-width:0;box-sizing:border-box}",
    "#lzn .lzn-h{display:flex;align-items:center;gap:6px;min-height:24px}",
    "#lzn .lzn-h b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}",
    "#lzn .lzn-h small{color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto}",
    "#lzn .lzn-S>.lzn-h small{display:none}",
    "#lzn .lzn-ctl{margin-left:auto;display:flex;gap:4px;flex:none}",
    "#lzn .lzn-more{height:24px;padding:0 8px;border:1px solid var(--line);border-radius:5px;background:none;color:var(--muted);font:inherit;font-size:11px;cursor:pointer}",
    "#lzn .lzn-ib{width:24px;height:24px;padding:0;border:1px solid var(--line);border-radius:5px;background:none;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}",
    "#lzn .lzn-ib svg{width:12px;height:12px}",
    "#lzn .lzn-more:hover,#lzn .lzn-ib:hover{color:var(--text);border-color:var(--muted)}",
    "#lzn .lzn-sm{display:flex;align-items:baseline;gap:8px}#lzn .lzn-big{font-size:18px;font-weight:700}",
    "#lzn .lzn-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}",
    "#lzn .lzn-rank{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;align-items:end}",
    "#lzn .lzn-rk{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:11px;color:var(--muted);min-width:0;white-space:nowrap}",
    "#lzn .lzn-rk svg{width:28px;height:28px;opacity:.7}#lzn .lzn-rk.on svg{width:40px;height:40px;opacity:1}#lzn .lzn-rk.on b{font-size:13px}",
    "#lzn .lzn-chip{height:26px;display:flex;align-items:center;justify-content:center;gap:4px;border:1px solid var(--line);border-radius:6px;font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;min-width:0}",
    "#lzn .lzn-chip.on{font-size:12px;font-weight:600}#lzn .lzn-chip.off{border-style:dashed;opacity:.4}#lzn .lzn-chip i{font-style:normal;font-weight:400}",
    "#lzn .lzn-chev{width:12px;height:12px;flex:none;color:var(--muted)}#lzn .lzn-tile .lzn-chev{transform:rotate(-90deg)}",
    "#lzn .lzn-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}",
    "#lzn .lzn-tile{display:flex;align-items:center;gap:6px;height:34px;padding:0 10px;border:1px solid var(--line);border-radius:6px;background:var(--panel);color:inherit;font:inherit;font-size:12px;text-align:left;cursor:pointer;min-width:0;overflow:hidden}",
    "#lzn .lzn-tile:hover{border-color:var(--muted)}",
    "#lzn .lzn-tile b{font-weight:600;white-space:nowrap;flex:0 0 auto}",
    "#lzn .lzn-tile small{flex:1 1 0;min-width:0;text-align:right;color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#lzn .lzn-body{margin-top:6px;min-width:0}",
    "#lzn .lzn-body>.panel,#lzn .lzn-body>.collapsible{border:0!important;background:none!important;padding:0!important;margin:0!important;box-shadow:none!important}",
    "#lzn .lzn-body>.collapsible>.collapser-head:not(:has(.period-switch)),#lzn .lzn-body>.collapsible>h3.sub-title,#lzn .lzn-body>.panel>.status-head>.analysis-title,#lzn .lzn-body>.panel>.stats-head>.panel-title{display:none!important}",
    "#lzn .lzn-row{display:flex;align-items:center;gap:6px;height:19px}",
    "#lzn .lzn-row .n{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#lzn .lzn-row .c{width:28px;text-align:right;font-size:11px;color:var(--muted)}",
    "#lzn .lzn-row .v{width:40px;text-align:right;font-weight:600}",
    "#lzn .lzn-row .m{width:12px;text-align:center;color:var(--muted)}",
    "#lzn .lzn-num{font-variant-numeric:tabular-nums}",
    "#lzn .lzn-foot{margin-top:6px;padding-top:6px;border-top:1px solid var(--line);font-size:11px;color:var(--muted)}",
    "#lzn .lzn-foot div+div{color:var(--text)}",
    "#lzn .lzn-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}",
    "#lzn .lzn-leg{display:flex;flex-wrap:wrap;gap:4px 18px;align-items:baseline}",
    "#lzn .lzn-leg i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}",
    "#lzn .lzn-leg b{font-size:14px;margin-left:4px}#lzn .lzn-leg em{font-style:normal;font-size:11px;color:var(--muted);margin-left:4px}",
    "#lzn svg.lzn-chart{display:block;width:100%;height:auto;margin:4px 0}",
    "#telemetry.lzn-5{grid-template-columns:repeat(3,1fr) auto}#telemetry .lzn-go{display:flex;align-items:center;padding:0 10px}",
    "#lzn .lzn-kpi{border:1px solid var(--line);border-radius:6px;padding:4px 8px}",
    "#lzn .lzn-kpi span{display:block;font-size:11px}#lzn .lzn-kpi b{font-size:14px}#lzn .lzn-kpi i{font-style:normal;font-size:11px;color:var(--muted);font-weight:400}",
    "#lzn .lzn-lab{font-size:11px;color:var(--muted);margin-bottom:2px}",
    "#lzn .lzn-note{color:var(--muted)}",
    "#lzn .lzn-bars{display:flex;align-items:flex-end;gap:3px;height:70px;border-bottom:1px solid var(--line)}",
    "#lzn .lzn-bars i{flex:1;min-width:0;background:var(--good);opacity:.8;border-radius:2px 2px 0 0}",
    "#lzn .lzn-stack{display:flex;gap:2px;flex:1;height:12px}#lzn .lzn-stack i{border-radius:2px;min-width:0}",
    "#lzn svg.lzn-line{display:block;width:100%;height:64px}",
    "#telemetry .lzn-old{display:none!important}",
    "html:has(body.lzn-full),body.lzn-full{overflow:auto!important;height:auto!important}",
    "body.lzn-full header.topbar,body.lzn-full nav.trainer-rail,body.lzn-full .board-col,body.lzn-full #splitter,body.lzn-full #messages-panel,body.lzn-full #notice,body.lzn-full #tab-bar,body.lzn-full #analysis-normal>.analysis-head{display:none!important}",
    "body.lzn-full main.desk{display:block!important;height:auto!important;padding:12px 16px!important}",
    "body.lzn-full #analysis-col{display:block!important;width:auto!important;max-width:none!important;height:auto!important;max-height:none!important;overflow:visible!important}",
    "body.lzn-full #analysis-normal,body.lzn-full #analysis-normal>.tab-content[data-tab=overview]{height:auto!important;max-height:none!important;overflow:visible!important}",
    "body.lzn-full #analysis-col{max-width:1180px!important;margin:0 auto!important}",
    "body.lzn-full #lzn{gap:14px;font-size:13px}",
    "body.lzn-full #lzn .lzn-top b{font-size:22px;margin-right:0}body.lzn-full #lzn .lzn-top small{margin-right:auto;color:var(--muted);font-size:12px}",
    "body.lzn-full #lzn .lzn-grid{display:block}",
    "body.lzn-full #lzn .lzn-sec{border:0;background:none;padding:0;border-radius:0;margin:0 0 30px}",
    "body.lzn-full #lzn .lzn-h{border-bottom:1px solid var(--line);padding-bottom:6px;margin-bottom:10px}",
    "body.lzn-full #lzn .lzn-h b{font-size:16px}",
    "body.lzn-full #lzn .lzn-row{max-width:640px}body.lzn-full #lzn svg.lzn-line{height:110px}body.lzn-full #lzn .lzn-bars{height:120px}"
  ].join("\n");

  // ---------------------------------------------------------------- Kurzfassungen
  // Fest seit 28.12.2026 (Marty: Entwurf 3c mit einem Wort, "bau es so ein"). Kachel "Gegen normal":
  // je Motiv-Familie eine Zeile mit drei Feldern (schwaecher, wie sonst, staerker), einem Wort, den Versuchen
  // und darunter den Motiven der Familie. Gefuellte Felder = wo der Wert liegen kann.
  //   belegt    (Hinweis oder gesichert): nur das Feld der Richtung, farbig
  //   geschaetzt: grau; die Mitte, dazu ein Seitenfeld, wenn die Spanne mindestens AMP_WEIT in diese Richtung reicht
  //   offen     : alle drei Felder grau
  // Die Spanne ist wie in der uebrigen Anzeige zwei Standardfehler nach jeder Seite. Nur Anzeige aus /api/weakness.
  // Der Streubereich je Einzelmotiv steht weiter hinter "Details".
  var AMPEL = true;                             // zuruecknehmen: false (dann die fruehere Kachel mit Balken)
  var AMP_MITTE = 0.025, AMP_WEIT = 0.05;
  var AMP_NAME = { matt: "Mattbilder", doppelangriff: "Doppelangriff und Linien", lenkung: "Lenken und R\u00e4umen", still: "Stille Z\u00fcge",
    material: "Loses Material", angriff: "Angriff und Bauern" };
  var AMP_FAM = { matt: ["mateIn1", "mateIn2", "mateIn3", "backRankMate", "smotheredMate"],       // wie FAMILIES in backend/weakness.py
    doppelangriff: ["fork", "pin", "skewer", "xRayAttack", "discoveredAttack", "doubleCheck"],
    lenkung: ["deflection", "attraction", "clearance", "interference", "capturingDefender", "sacrifice"],
    still: ["intermezzo", "quietMove", "zugzwang", "defensiveMove"], material: ["hangingPiece", "trappedPiece"],
    angriff: ["kingsideAttack", "queensideAttack", "promotion", "enPassant"] };
  // Eine Regel fuer Ampel (kleine Ansicht) und Bericht: welche Felder gefuellt sind und welches Wort dasteht.
  function ampRegel(x) {
    var b = x.z ? Math.abs(x.diff / x.z) * 2 : 0, lo = x.diff - b, hi = x.diff + b;
    var belegt = x.level === "hinweis" || x.level === "gesichert";
    var L, M, R, cls = "", wort;
    if (belegt) { L = x.diff < 0; R = !L; M = false; cls = L ? " bad" : " good"; wort = "belegt"; }
    else if (!b) { L = R = false; M = true; wort = "gesch\u00e4tzt"; }
    else {
      M = lo < AMP_MITTE && hi > -AMP_MITTE;
      L = lo <= -AMP_WEIT || hi <= -AMP_MITTE;
      R = hi >= AMP_WEIT || lo >= AMP_MITTE;
      wort = L && M && R ? "offen" : "gesch\u00e4tzt";
    }
    return { L: L, M: M, R: R, cls: cls, wort: wort, lo: lo, hi: hi, b: b };
  }
  // Fest seit 28.12.2026 (Marty: Streubereich je Einzelmotiv gehoert in den langen Bericht).
  // Nur in der Gesamtansicht (?lz=voll): eigener Abschnitt "Gegen normal je Motiv" direkt nach "Gegen normal".
  // Je Familie eine fette Zeile, darunter ihre Motive: Versuche, geloest, ueblich, Abstand, Spanne, Felder, Wort.
  // Dieselbe Regel und dieselben Woerter wie die Ampel (ampRegel). Unter BER_MIN Versuchen: "zu wenig", keine Felder.
  var GNBER = true;                             // zuruecknehmen: false (dann fehlt der Abschnitt in der Gesamtansicht)
  var BER_MIN = 20;
  function berichtGegen() {
    var w = D.weak;
    if (!w || !w.motifs || !w.motifs.length) {
      return '<div class="lzn-note">' + esc((w && w.reason) || "Noch nicht verf\u00fcgbar (braucht die Rechnung \u201egegen normal\u201c und mindestens 150 Versuche).") + "</div>";
    }
    if (!document.getElementById("lzn-gnb-css")) {
      var st = document.createElement("style"); st.id = "lzn-gnb-css";
      st.textContent = "#lzn .lzn-gnb{display:grid;grid-template-columns:minmax(150px,1.5fr) 62px 56px 56px 62px 136px 114px 92px;gap:0 12px;align-items:center;min-height:23px;max-width:880px}" +
        "#lzn .lzn-gnb.kopf{font-size:11px;color:var(--muted);border-bottom:1px solid var(--line);min-height:20px}" +
        "#lzn .lzn-gnb.fam{font-weight:600;border-top:1px solid var(--line);margin-top:6px;padding-top:4px}" +
        "#lzn .lzn-gnb.kopf+.lzn-gnb.fam{border-top:0;margin-top:0}" +
        "#lzn .lzn-gnb.kind .n{padding-left:14px}" +
        "#lzn .lzn-gnb .n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
        "#lzn .lzn-gnb .z{text-align:right;white-space:nowrap}" +
        "#lzn .lzn-gnb .f{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}" +
        "#lzn .lzn-gnb.kopf .f{display:flex;justify-content:space-between}" +
        "#lzn .lzn-gnb .f i{height:10px;border-radius:3px;box-shadow:inset 0 0 0 1px var(--line)}" +
        "#lzn .lzn-gnb .f i.an{background:var(--muted);box-shadow:none}" +
        "#lzn .lzn-gnb.bad .f i.an{background:var(--bad)}#lzn .lzn-gnb.good .f i.an{background:var(--good)}" +
        "#lzn .lzn-gnb .w{font-size:12px;font-weight:400;color:var(--muted)}#lzn .lzn-gnb.bad .w{color:var(--bad)}#lzn .lzn-gnb.good .w{color:var(--good)}" +
        "#lzn .lzn-gnb.wenig{color:var(--muted)}" +
        "#lzn .lzn-gnb-sum{margin:0 0 8px}#lzn .lzn-gnb-fuss{margin-top:10px;max-width:880px;font-size:12px;line-height:1.5;color:var(--muted)}#lzn .lzn-gnb-fuss b{color:var(--text);font-weight:600}";
      document.head.appendChild(st);
    }
    var T = function (s) { return typeof window.__t === "function" ? window.__t(s) : s; };
    var pkt = function (v) { var r = Math.round(v * 1000) / 10; return (r > 0 ? "+" : r < 0 ? "\u2212" : "\u00b1") + Math.abs(r).toFixed(1).replace(".", ","); };
    var pz = function (v) { return v == null ? "\u2013" : Math.round(v * 100) + " %"; };
    var zahl = { belegt: 0, "gesch\u00e4tzt": 0, offen: 0, wenig: 0 };
    var zeile = function (x, name, art) {
      var wenig = x.n < BER_MIN, a = ampRegel(x);
      if (art === "kind") zahl[wenig ? "wenig" : a.wort]++;
      var feld = function (an) { return "<i" + (an && !wenig ? ' class="an"' : "") + "></i>"; };
      return '<div class="lzn-gnb ' + art + (wenig ? " wenig" : a.cls) + '">' +
        '<span class="n">' + esc(name) + "</span>" +
        '<span class="z lzn-num">' + Math.round(x.n) + "</span>" +
        '<span class="z lzn-num">' + pz(x.solved) + "</span>" +
        '<span class="z lzn-num">' + pz(x.normal) + "</span>" +
        '<span class="z lzn-num">' + pkt(x.diff) + "</span>" +
        '<span class="z lzn-num">' + (a.b ? pkt(a.lo) + " bis " + pkt(a.hi) : "\u2013") + "</span>" +
        '<span class="f">' + feld(a.L) + feld(a.M) + feld(a.R) + "</span>" +
        '<span class="w">' + (wenig ? "zu wenig" : a.wort + (x.level === "gesichert" ? " \u25cf" : "")) + "</span></div>";
    };
    var byTok = {}, drin = {};
    w.motifs.forEach(function (m) { byTok[m.token] = m; });
    var out = [];
    (w.families || []).filter(function (f) { return f.n > 0; }).sort(function (a, b) { return a.diff - b.diff; }).forEach(function (f) {
      out.push(zeile(f, AMP_NAME[f.token] || T(f.label), "fam"));
      (f.mitglieder || AMP_FAM[f.token] || []).map(function (t) { return byTok[t]; }).filter(Boolean)
        .sort(function (a, b) { return a.diff - b.diff; })
        .forEach(function (m) { drin[m.token] = 1; out.push(zeile(m, T(m.label), "kind")); });
    });
    var rest = w.motifs.filter(function (m) { return !drin[m.token]; }).sort(function (a, b) { return a.diff - b.diff; });
    if (rest.length) {
      out.push('<div class="lzn-gnb fam"><span class="n">Ohne Familie</span></div>');
      rest.forEach(function (m) { out.push(zeile(m, T(m.label), "kind")); });
    }
    var kopf = '<div class="lzn-gnb kopf"><span>Motiv</span><span class="z">Versuche</span><span class="z">gel\u00f6st</span><span class="z">\u00fcblich</span>' +
      '<span class="z">Abstand</span><span class="z">Spanne</span><span class="f"><span>schw\u00e4cher</span><span>st\u00e4rker</span></span><span></span></div>';
    var sum = '<div class="lzn-gnb-sum">' + w.motifs.length + " Motive: <b>" + zahl.belegt + "</b> belegt \u00b7 <b>" + zahl["gesch\u00e4tzt"] + "</b> gesch\u00e4tzt \u00b7 <b>" +
      zahl.offen + "</b> offen" + (zahl.wenig ? " \u00b7 <b>" + zahl.wenig + "</b> mit zu wenigen Versuchen" : "") + "</div>";
    var fuss = '<div class="lzn-gnb-fuss">' +
      "<div><b>gel\u00f6st</b> = deine L\u00f6sequote im Motiv. <b>\u00fcblich</b> = was du bei gleich schweren Puzzles sonst l\u00f6st. <b>Abstand</b> = der Unterschied in Punkten.</div>" +
      "<div><b>Spanne</b> = der Bereich, in dem dein wahrer Abstand mit rund 95 % Sicherheit liegt (zwei Standardfehler nach jeder Seite). Je mehr Versuche, desto enger.</div>" +
      "<div><b>belegt</b> = die Spanne liegt ganz auf einer Seite (Hinweis ab 30 Versuchen; \u25cf = gesichert, ab 70 Versuchen und strengerer Pr\u00fcfung). " +
      "<b>gesch\u00e4tzt</b> = die Spanne reicht \u00fcber die Mitte, die Richtung ist nicht sicher. <b>offen</b> = die Spanne reicht weit nach beiden Seiten. " +
      "<b>zu wenig</b> = unter " + BER_MIN + " Versuche, keine Aussage.</div></div>";
    return sum + kopf + out.join("") + fuss;
  }
  function ampelGegen(w) {
    if (!document.getElementById("lzn-ampel-css")) {
      var st = document.createElement("style"); st.id = "lzn-ampel-css";
      st.textContent = "#lzn .lzn-amp{display:grid;grid-template-columns:minmax(0,1fr) 114px 62px 30px;gap:1px 8px;align-items:center;padding:4px 0}" +
        "#lzn .lzn-amp+.lzn-amp{border-top:1px solid var(--line)}" +
        "#lzn .lzn-amp .n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}" +
        "#lzn .lzn-amp .f{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}" +
        "#lzn .lzn-amp .f i{height:11px;border-radius:3px;box-shadow:inset 0 0 0 1px var(--line)}" +
        "#lzn .lzn-amp .f i.an{background:var(--muted);box-shadow:none}" +
        "#lzn .lzn-amp.bad .f i.an{background:var(--bad)}#lzn .lzn-amp.good .f i.an{background:var(--good)}" +
        "#lzn .lzn-amp .w{font-size:11.5px;color:var(--muted)}#lzn .lzn-amp.bad .w{color:var(--bad)}#lzn .lzn-amp.good .w{color:var(--good)}" +
        "#lzn .lzn-amp .c{text-align:right;font-size:11px;color:var(--muted)}" +
        "#lzn .lzn-amp small{grid-column:1/-1;font-size:11px;line-height:1.35;color:var(--muted)}" +
        "#lzn .lzn-amp.kopf{padding:0 0 2px;font-size:11px;color:var(--muted)}#lzn .lzn-amp.kopf .f{display:flex;justify-content:space-between}";
      document.head.appendChild(st);
    }
    var T = function (s) { return typeof window.__t === "function" ? window.__t(s) : s; };
    var lab = {};
    (w.motifs || []).forEach(function (m) { lab[m.token] = T(m.label); });
    var proz = function (v) { var r = Math.round(v * 1000) / 10; return (r > 0 ? "+" : r < 0 ? "\u2212" : "\u00b1") + Math.abs(r).toFixed(1).replace(".", ","); };
    var rows = w.families.filter(function (f) { return f.n > 0; }).sort(function (a, b) { return a.diff - b.diff; }).map(function (f) {
      var a = ampRegel(f), lo = a.lo, hi = a.hi, L = a.L, M = a.M, Rr = a.R, cls = a.cls, wort = a.wort;
      var mit = (f.mitglieder || AMP_FAM[f.token] || []).map(function (t) { return lab[t]; }).filter(Boolean).join(", ");
      var tip = "Spanne " + proz(lo) + " bis " + proz(hi) + " Punkte L\u00f6sequote gegen deine \u00fcbliche \u00b7 " + Math.round(f.n) + " Versuche";
      var feld = function (an) { return "<i" + (an ? ' class="an"' : "") + "></i>"; };
      return '<div class="lzn-amp' + cls + '" title="' + esc(tip) + '"><span class="n">' + esc(AMP_NAME[f.token] || T(f.label)) + "</span>" +
        '<span class="f">' + feld(L) + feld(M) + feld(Rr) + '</span><span class="w">' + wort + '</span><span class="c lzn-num">' + Math.round(f.n) + "</span>" +
        (mit ? "<small>" + esc(mit) + "</small>" : "") + "</div>";
    });
    return '<div class="lzn-amp kopf"><span></span><span class="f"><span>schw\u00e4cher</span><span>st\u00e4rker</span></span><span></span><span class="c">Vers.</span></div>' +
      rows.join("") +
      '<div class="lzn-foot"><div>Gef\u00fcllte Felder = wo dein Wert liegen kann. Farbig = belegt, grau = gesch\u00e4tzt, alle drei = offen.</div>' +
      "<div>Jedes Motiv einzeln mit Spanne: Gesamtansicht.</div></div>";
  }
  function renderGegen() {
    var w = D.weak;
    if (AMPEL && w && w.families && w.families.length) return ampelGegen(w);
    if (!w || !w.motifs || !w.motifs.length) {
      return '<div class="lzn-note">' + esc((w && w.reason) || "Noch nicht verf\u00fcgbar (braucht die Rechnung \u201egegen normal\u201c und mindestens 150 Versuche).") + "</div>";
    }
    var ms = w.motifs.slice().sort(function (a, b) { return (a.z || 0) - (b.z || 0); });
    var low = ms.filter(function (m) { return m.diff < 0; }).slice(0, 4);
    var high = ms.filter(function (m) { return m.diff > 0; }).slice(-4);
    var row = function (m) {
      var pts = m.diff * 100, se = m.z ? Math.abs(pts / m.z) * 2 : 0, px = Math.max(-58, Math.min(58, pts * 2.8));
      var end = 60 + px, w1 = Math.max(1, end - se * 2.8), w2 = Math.min(119, end + se * 2.8);
      return '<div class="lzn-row"><span class="n">' + esc(m.label) + '</span><span class="c lzn-num">' + m.n + "</span>" +
        '<svg width="120" height="14" viewBox="0 0 120 14" aria-hidden="true"><line x1="60" x2="60" y1="0" y2="14" stroke="var(--line)"/>' +
        '<rect x="' + Math.min(60, end).toFixed(1) + '" y="3" width="' + Math.abs(px).toFixed(1) + '" height="8" rx="2" fill="var(' + (pts < 0 ? "--bad" : "--good") + ')"/>' +
        '<line x1="' + w1.toFixed(1) + '" x2="' + w2.toFixed(1) + '" y1="7" y2="7" stroke="var(--text)"/></svg>' +
        '<span class="v lzn-num">' + sgn(pts, 1) + '</span><span class="m">' + mark(m.level) + "</span></div>";
    };
    var sure = w.motifs.filter(function (m) { return m.level === "gesichert"; }).length;
    var fam = (w.families || []).slice().sort(function (a, b) { return a.diff - b.diff; });
    var famTxt = fam.length ? [fam[0], fam[fam.length - 1]].filter(function (f, i, a) { return a.indexOf(f) === i; }).map(function (f) {
      return esc(f.label) + " " + sgn(f.diff * 100, 1) + (f.level === "offen" ? "" : " " + mark(f.level));
    }).join(" \u00b7 ") : "";
    return low.map(row).join("") + high.map(row).join("") +
      '<div class="lzn-foot"><div>\u25cf gesichert \u00a0 \u25cb Hinweis \u00a0 \u00b7 offen \u00a0\u2013\u00a0 ' + Math.max(0, w.motifs.length - low.length - high.length) + " weitere Motive unauff\u00e4llig</div>" +
      "<div>" + (sure ? sure + " Motiv" + (sure > 1 ? "e" : "") + " gesichert." : "Kein Motiv gesichert.") + (famTxt ? " Familien: " + famTxt : "") + "</div></div>";
  }
  function smallGegen() {
    var w = D.weak; if (!w || !w.motifs || !w.motifs.length) return NOTE;
    var ms = w.motifs.slice().sort(function (a, b) { return (a.z || 0) - (b.z || 0); });
    var line = function (m) {
      return '<div class="lzn-row"><span class="n">' + esc(m.label) + '</span><span class="lzn-num" style="font-weight:600;color:var(' + (m.diff < 0 ? "--bad" : "--good") + ')">' + sgn(m.diff * 100, 1) + '</span><span class="m">' + mark(m.level) + "</span></div>";
    };
    return line(ms[0]) + line(ms[ms.length - 1]) + '<div class="lzn-note" style="font-size:11px">' + esc(subGegen()) + "</div>";
  }
  function subGegen() {
    var w = D.weak; if (!w || !w.motifs) return "";
    var s = w.motifs.filter(function (m) { return m.level === "gesichert"; }).length; return s ? s + " gesichert" : "nichts gesichert";
  }

  function histWeekly() {                       // letzter Wert je Woche, fortgeschrieben
    var s = serie(); if (!s.length) return null;
    var first = monday(new Date(s[0].ts)), now = monday(new Date()), n = Math.round((now - first) / 6048e5) + 1, out = [], i = 0, last = s[0].rating;
    for (var k = 0; k < n; k++) {
      var end = new Date(first); end.setDate(end.getDate() + k * 7 + 7);
      while (i < s.length && new Date(s[i].ts) < end) { last = s[i].rating; i++; }
      out.push(last);
    }
    return { first: first, vals: out };
  }
  function histDelta(days) {
    var s = serie(); if (!s.length) return 0;
    var cur = s[s.length - 1].rating, lim = Date.now() - days * 864e5, v = s[0].rating;
    for (var i = 0; i < s.length; i++) { if (new Date(s[i].ts).getTime() <= lim) v = s[i].rating; else break; }
    return cur - v;
  }
  function smallFort() {
    var hw = histWeekly(); if (!hw) return NOTE;
    var v = hw.vals, min = Math.min.apply(null, v), max = Math.max.apply(null, v), span = Math.max(1, max - min);
    var d = v.map(function (x, i) { return (i ? "L" : "M") + (i * 100 / Math.max(1, v.length - 1)).toFixed(1) + " " + (33 - (x - min) / span * 30).toFixed(1); }).join("");
    return '<div class="lzn-sm"><b class="lzn-big lzn-num">' + num(v[v.length - 1]) + '</b><span class="lzn-note">30 Tage ' + sgn(histDelta(30)) + "</span></div>" +
      '<svg class="lzn-line" style="height:36px" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="none" stroke="var(--good)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>';
  }
  function puzzleBase() {                       // Stand, sobald 80 % der Motive eingestuft sind
    var h = D.hist; if (!h || !h.series || !h.series.length) return null;
    var need = (h.maxMotifs || 0) * 0.8, s = h.series;
    for (var i = 0; i < s.length; i++) if ((s[i].motifs || 0) >= need) return s[i].rating;
    return s[0].rating;
  }
  var MON = ["Jan", "Feb", "M\u00e4r", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  function demoOn() { try { return localStorage.getItem("ui.lzn.demo") === "1"; } catch (_) { return false; } }
  function transferInfo() {
    var N = 26, now = monday(new Date()), first = new Date(now), list = []; first.setDate(first.getDate() - (N - 1) * 7);
    var wk = function (d) { return Math.round((monday(d) - first) / 6048e5); };
    if (demoOn()) {                               // Testdaten nur fuer die Darstellung (localStorage ui.lzn.demo = "1")
      var mk = function (name, start, gain, wob, color, from, to) { var pts = []; for (var i = from; i <= to; i++) { var f = (i - from) / Math.max(1, to - from); pts.push([i, Math.round(gain * Math.sqrt(f) + Math.sin(i * 1.7) * wob)]); } return { name: name, cur: start + pts[pts.length - 1][1], delta: pts[pts.length - 1][1], color: color, pts: pts, game: name !== "Puzzle" }; };
      return { list: [mk("Puzzle", 1310, 510, 6, "#35d0ba", 2, 25), mk("Rapid", 1556, 210, 22, "#5b9bff", 3, 25), mk("Blitz", 1420, 90, 28, "#c58fff", 5, 24)], weeks: N, first: first, demo: true };
    }
    var ms = (D.mh && D.mh.meanSeries) || ((D.hist && D.hist.series) || []).map(function (p) { return [p.ts, p.rating]; });
    var base = null, i0 = 0, vals = {};            // wie "Transfer 6 Monate": Startwert = erster Messpunkt im Zeitraum
    ms.forEach(function (p) { var i = wk(new Date(p[0])); if (i < 0 || i >= N) return; if (base == null) { base = p[1]; i0 = i; } vals[i] = p[1]; });
    if (base != null) {
      var pts = [], cur = base; for (var i = i0; i < N; i++) { if (vals[i] != null) cur = vals[i]; pts.push([i, cur - base]); }
      list.push({ name: "Puzzle", cur: cur, delta: cur - base, color: "#35d0ba", pts: pts });
    }
    var t = D.transfer;
    if (t && t.perfs) {
      Object.keys(t.perfs).slice(0, 2).forEach(function (k, idx) {
        var a = t.perfs[k] || []; if (!a.length) return;
        var st = t.start && t.start[k] != null ? t.start[k] : a[0].rating, end = a[a.length - 1].rating;
        list.push({ name: k, cur: end, delta: end - st, color: idx ? "#c58fff" : "#5b9bff", game: true, played: t.played && t.played[k] && t.played[k].last,
          pts: a.map(function (p) { var m = isoMonday(p.week), i = m ? Math.round((m - first) / 6048e5) : -1; return i >= 0 && i < N ? [i, p.rating - st] : null; }).filter(Boolean) });
      });
    }
    return { list: list, weeks: N, first: first, demo: false };
  }
  function legend(L) {
    return '<div class="lzn-leg">' + L.map(function (x) { return '<span><i style="background:' + x.color + '"></i>' + esc(x.name) + '<b class="lzn-num">' + num(x.cur) + '</b><em class="lzn-num">' + sgn(x.delta) + "</em></span>"; }).join("") + "</div>";
  }
  function smallTransfer() { var L = transferInfo().list; return L.length ? legend(L) : NOTE; }
  function renderTransfer() {
    var info = transferInfo(), L = info.list, N = info.weeks;
    if (!L.length) return NOTE;
    var W = 560, H = 160, l = 40, r = 46, t = 8, b = 22, max = 0, min = 0;
    L.forEach(function (x) { x.pts.forEach(function (p) { max = Math.max(max, p[1]); min = Math.min(min, p[1]); }); });
    var step = max - min <= 400 ? 100 : max - min <= 1000 ? 250 : 500;
    max = Math.max(step, Math.ceil(max / step) * step); min = Math.floor(min / step) * step;
    var X = function (i) { return l + i * (W - l - r) / (N - 1); }, Y = function (v) { return t + (max - v) / (max - min) * (H - t - b); };
    var s = "", v, pm = -1;
    for (v = min; v <= max; v += step) {
      s += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="var(--line)"' + (v === 0 ? "" : ' stroke-dasharray="2 4"') + "/>" +
        '<text x="' + (l - 6) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end" font-size="11" style="fill:var(--muted)">' + (v === 0 ? "0" : sgn(v)) + "</text>";
    }
    for (var i = 0; i < N; i++) {
      var d = new Date(info.first); d.setDate(d.getDate() + i * 7);
      if (d.getMonth() !== pm) { if (pm >= 0 || i === 0) s += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" font-size="11" style="fill:var(--muted)">' + MON[d.getMonth()] + "</text>"; pm = d.getMonth(); }
    }
    L.forEach(function (x) {
      if (!x.pts.length) return;
      var path = x.pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(""), e = x.pts[x.pts.length - 1];
      s += '<path d="' + path + '" fill="none" stroke="' + x.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      if (x.game) {
        s += x.pts.map(function (p) { return '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="2.5" fill="' + x.color + '"/>'; }).join("");
        if (e[0] < N - 1) s += '<line x1="' + X(e[0]).toFixed(1) + '" x2="' + X(N - 1).toFixed(1) + '" y1="' + Y(e[1]).toFixed(1) + '" y2="' + Y(e[1]).toFixed(1) + '" stroke="' + x.color + '" stroke-width="1.5" stroke-dasharray="2 4" opacity=".7"/>';
      }
      s += '<text x="' + (X(N - 1) + 5).toFixed(1) + '" y="' + (Y(e[1]) + 4).toFixed(1) + '" font-size="11" font-weight="600" fill="' + x.color + '">' + sgn(e[1]) + "</text>";
    });
    var g = L[1], txt = "Noch keine Partie-Wertung zum Vergleich (Lichess-Name in den Einstellungen hinterlegen).";
    if (g) {
      txt = esc(g.name) + " " + sgn(g.delta) + ", Puzzle " + sgn(L[0].delta) + " im selben Zeitraum.";
      if (g.played && (Date.now() - new Date(g.played).getTime()) > 30 * 864e5) { var p = g.played.split("-"); txt += " Letzte " + esc(g.name) + "-Partie am " + p[2] + "." + p[1] + "., die gepunktete Linie h\u00e4lt den letzten Stand."; }
    }
    if (info.demo) txt = "Testdaten zur Ansicht, nicht deine Werte.";
    return legend(L) + '<svg class="lzn-chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Ver\u00e4nderung seit Beginn, letzte 26 Wochen">' + s + "</svg><div>" + txt + "</div>";
  }
  function subTransfer() { var L = transferInfo().list; return L[1] ? L[1].name + " " + sgn(L[1].delta) : ""; }

  function wall() {
    var f = D.find && D.find.findings ? D.find.findings.filter(function (x) { return x.kind === "acc_threshold"; })[0] : null;
    return f && f.detail ? f : null;
  }
  function berichtHead() {
    var r = D.report, f = wall();
    return f ? "Ab " + num(f.detail.threshold) + " f\u00e4llt deine L\u00f6sequote von " + Math.round(f.detail.below * 100) + " % auf " + Math.round(f.detail.accuracy * 100) + " %."
      : num(r.n) + " Aufgaben, " + Math.round(r.accuracy * 100) + " % gel\u00f6st.";
  }
  function smallBericht() {
    var r = D.report; if (!r) return NOTE;
    var days = D.act && D.act.days ? Object.keys(D.act.days).length : 0;
    return "<div>" + berichtHead() + '</div><div class="lzn-note lzn-num" style="font-size:11px;margin-top:4px">' + num(r.n) + " Versuche \u00b7 " + Math.round(r.accuracy * 100) + " % gel\u00f6st</div>";
  }
  function renderBericht() {
    var r = D.report, b = (D.profile && D.profile.buckets) || [], f = wall();
    if (!r) return '<div class="lzn-note">Noch keine Daten.</div>';
    var days = D.act && D.act.days ? Object.keys(D.act.days).length : 0;
    var band = function (x) { return "Band " + num(x.from) + ": " + Math.round(x.accuracy * 100) + " %"; };
    var ok = b.filter(function (x) { return x.n >= 20; });
    var strong = ok.filter(function (x) { return x.accuracy >= 0.8; }).slice(-1).map(band);
    (r.strengths || []).slice(0, 2).forEach(function (s) { strong.push(esc(s.label) + ": " + sgn(s.delta * 100, 1)); });
    var open = ok.filter(function (x) { return x.accuracy < 0.6; }).slice(0, 2).map(band);
    var fam = D.weak && D.weak.families ? D.weak.families.slice().sort(function (a, c) { return a.diff - c.diff; })[0] : null;
    if (fam && fam.diff < 0) open.push(esc(fam.label) + ": " + sgn(fam.diff * 100, 1) + (fam.level === "offen" ? "" : " " + mark(fam.level)));
    var col = function (t, a) { return '<div><div class="lzn-lab">' + t + "</div>" + (a.length ? a.map(function (x) { return '<div class="lzn-num">' + x + "</div>"; }).join("") : '<div class="lzn-note">\u2013</div>') + "</div>"; };
    return '<div style="margin-bottom:6px">' + berichtHead() + '</div><div class="lzn-g3">' +
      col("Trainiert", [num(r.n) + " Versuche", Math.round(r.accuracy * 100) + " % gel\u00f6st", Math.round(r.medianSec) + " s im Median"]) + col("Stark", strong) + col("Noch offen", open) + "</div>";
  }
  function subBericht() { var f = wall(); return f ? "Wand ab " + num(f.detail.threshold) : ""; }

  var ERR = [["falsche_idee", "#f08a5d"], ["gegenzug", "#e6c35c"], ["zu_schnell", "#8fb4ff"]];
  function renderFehler() {
    var e = D.err; if (!e || !e.weeks || !e.weeks.length) return '<div class="lzn-note">Noch keine eingestuften Fehler.</div>';
    var lab = e.labels || {}, tot = e.total || {}, sum = ERR.reduce(function (a, k) { return a + (tot[k[0]] || 0); }, 0) || 1;
    var rows = e.weeks.slice(-5).map(function (wk) {
      var n = ERR.reduce(function (a, k) { return a + (wk[k[0]] || 0); }, 0) || 1, p = wk.week.split("-");
      return '<div class="lzn-row"><span class="c" style="width:38px;text-align:left">' + (+p[2]) + "." + (+p[1]) + '.</span><span class="lzn-stack">' +
        ERR.map(function (k) { return wk[k[0]] ? '<i style="flex:' + wk[k[0]] + " 1 0;background:" + k[1] + '"></i>' : ""; }).join("") +
        '</span><span class="c lzn-num" style="width:64px">' + n + " Fehler</span></div>";
    }).join("");
    var leg = ERR.map(function (k) { return '<span style="color:' + k[1] + '">' + esc(lab[k[0]] || k[0]) + " " + Math.round((tot[k[0]] || 0) / sum * 100) + " %</span>"; }).join(" \u00a0 ");
    return rows + '<div class="lzn-foot"><div>' + leg + " \u00a0\u2013\u00a0 je Woche, letzte " + (e.days || 30) + " Tage</div></div>";
  }
  function smallFehler() {
    var e = D.err; if (!e || !e.total) return NOTE;
    var tot = e.total, lab = e.labels || {}, sum = ERR.reduce(function (a, k) { return a + (tot[k[0]] || 0); }, 0); if (!sum) return NOTE;
    return '<div class="lzn-stack" style="height:10px">' + ERR.map(function (k) { return tot[k[0]] ? '<i style="flex:' + tot[k[0]] + " 1 0;background:" + k[1] + '"></i>' : ""; }).join("") +
      '</div><div style="font-size:11px;margin-top:4px">' + ERR.map(function (k) { return '<span style="color:' + k[1] + '">' + esc(lab[k[0]] || k[0]) + " " + Math.round((tot[k[0]] || 0) / sum * 100) + " %</span>"; }).join(" \u00b7 ") + "</div>";
  }
  function subFehler() {
    var e = D.err; if (!e || !e.total) return "";
    var best = ERR.slice().sort(function (a, b) { return (e.total[b[0]] || 0) - (e.total[a[0]] || 0); })[0], sum = ERR.reduce(function (a, k) { return a + (e.total[k[0]] || 0); }, 0);
    return sum ? ((e.labels || {})[best[0]] || best[0]) + " " + Math.round((e.total[best[0]] || 0) / sum * 100) + " %" : "";
  }

  function actInfo() {
    var d = (D.act && D.act.days) || {}, keys = Object.keys(d).sort(); if (!keys.length) return null;
    var now = monday(new Date()), weeks = [], total = 0;
    for (var k = 21; k >= 0; k--) { var m = new Date(now); m.setDate(m.getDate() - k * 7); var s = 0; for (var j = 0; j < 7; j++) { var t = new Date(m); t.setDate(t.getDate() + j); s += d[day(t)] || 0; } weeks.push(s); }
    keys.forEach(function (x) { total += d[x]; });
    var t0 = new Date(), streak = 0; if (!d[day(t0)]) t0.setDate(t0.getDate() - 1);
    while (d[day(t0)]) { streak++; t0.setDate(t0.getDate() - 1); }
    var span = Math.max(1, Math.round((now - monday(new Date(keys[0] + "T12:00:00"))) / 6048e5) + 1);
    return { weeks: weeks, days: keys.length, streak: streak, perWeek: Math.round(total / span) };
  }
  function renderAktiv() {
    var a = actInfo(); if (!a) return '<div class="lzn-note">Noch keine Daten.</div>';
    var max = Math.max.apply(null, a.weeks) || 1;
    return '<div class="lzn-bars" title="Puzzles je Woche, letzte 22 Wochen">' + a.weeks.map(function (v) { return '<i style="height:' + (v ? Math.max(3, v / max * 100) : 0).toFixed(0) + '%"></i>'; }).join("") +
      '</div><div class="lzn-g3" style="margin-top:6px"><div><b class="lzn-num">' + a.days + '</b> <span class="lzn-note">aktive Tage</span></div><div><b class="lzn-num">' + a.streak +
      '</b> <span class="lzn-note">Tage Serie</span></div><div><b class="lzn-num">' + a.perWeek + '</b> <span class="lzn-note">je Woche</span></div></div>';
  }
  function smallAktiv() {
    var a = actInfo(); if (!a) return NOTE;
    var max = Math.max.apply(null, a.weeks) || 1;
    return '<div class="lzn-bars" style="height:36px" title="Puzzles je Woche, letzte 22 Wochen">' + a.weeks.map(function (v) { return '<i style="height:' + (v ? Math.max(6, v / max * 100) : 0).toFixed(0) + '%"></i>'; }).join("") +
      '</div><div class="lzn-note lzn-num" style="font-size:11px;margin-top:4px">' + a.perWeek + " je Woche \u00b7 Serie " + a.streak + " \u00b7 " + a.days + " Tage</div>";
  }
  function rankInfo() {
    var names = [], svgs = [], cur = -1;
    [].forEach.call(document.querySelectorAll("#rank-ladder .ladder-names > *"), function (e, i) {
      names.push((e.title || e.getAttribute("aria-label") || e.textContent || "").split("\u00b7")[0].trim());
      var g = e.querySelector("svg"); svgs.push(g ? g.outerHTML : "");
      if (e.classList.contains("current")) cur = i;
    });
    var t = D.report && D.report.rankTier;
    if (cur < 0 && t && t.level != null) { names = TIERS; cur = t.level; }
    return { names: names, svgs: svgs, cur: cur, tier: t };
  }
  function smallRang() {
    var k = rankInfo(), r = D.report; if (k.cur < 0) return NOTE;
    var chip = function (i, on) {
      var n = k.names[i]; if (!n) return '<span class="lzn-rk"></span>';
      var txt = on ? '<b class="lzn-num"' + (k.tier && k.tier.color ? ' style="color:' + esc(k.tier.color) + '"' : "") + ">" + (r && r.rank ? num(r.rank) : esc(n)) + "</b>"
        : (i > k.cur && k.tier && k.tier.next ? "ab " + num(k.tier.next) : esc(n));
      return '<span class="lzn-rk' + (on ? " on" : "") + '" title="' + esc(n) + '">' + (k.svgs[i] || "") + '<span class="lzn-num">' + txt + "</span></span>";
    };
    var sub = (($("#rank-ladder .ladder-sub") || {}).textContent || "").split(/\s[.\u00b7]\s/)[0].trim();
    return '<div class="lzn-rank">' + chip(k.cur - 1) + chip(k.cur, true) + chip(k.cur + 1) + '</div><div class="lzn-note" style="font-size:11px;margin-top:4px">' + esc(sub) + "</div>";
  }
  function subRang() { var k = rankInfo(); return k.cur >= 0 ? k.names[k.cur] : ""; }
  function subAktiv() { var a = actInfo(); return a ? a.perWeek + " je Woche" : ""; }

  var report = function () { var b = $("#sec-training"); return b ? b.parentElement : null; };
  var DEF = [
    { id: "fort", title: "Fortschritt \u00fcber Zeit", orig: "#lz-mini", small: smallFort },
    { id: "gegen", title: "Gegen normal", hint: AMPEL ? "je Bereich: schw\u00e4cher, wie sonst oder st\u00e4rker" : "Punkte L\u00f6sequote, Strich = Streubereich", render: renderGegen, small: smallGegen, sub: subGegen, detail: "#progress-panel", detailTitle: "Schw\u00e4chen" },
    { id: "transfer", title: "Transfer in die Partie", hint: "Ver\u00e4nderung seit Beginn", render: renderTransfer, small: smallTransfer, sub: subTransfer, detail: "#lzx-transfer", detailTitle: "Transfer 6 Monate" },
    { id: "bericht", title: "Trainingsbericht", render: renderBericht, small: smallBericht, sub: subBericht, detail: report, detailTitle: "Trainingsbericht, vollst\u00e4ndig" },
    { id: "rang", title: "Rangleiter", orig: "#rank-panel", small: smallRang, sub: subRang },
    { id: "fehler", title: "Fehlertypen", render: renderFehler, small: smallFehler, sub: subFehler, detail: "#lz-verlauf", detailTitle: "Fehlerliste gesamt" },
    { id: "aktiv", title: "Aktivit\u00e4t", hint: "Puzzles je Woche", render: renderAktiv, small: smallAktiv, sub: subAktiv },
    { id: "motivelo", title: "Motiv-Elo", orig: "#me-card" },
    { id: "legende", title: "Lichess-Legende", orig: "#tl-card" },
    { id: "partie", title: "Partie gegen Puzzle", orig: "#lzx-games" },
    { id: "lichess", title: "Lichess-Versuche", orig: "#lic-card" }
  ];
  if (FULL) {                                   // Gesamtansicht: Kurzfassung und vollstaendiger Bereich nebeneinander
    DEF = DEF.reduce(function (a, d) {
      if (d.detail) { a.push({ id: d.id, title: d.title, hint: d.hint, render: d.render }); a.push({ id: d.id + "_voll", title: d.detailTitle, orig: d.detail }); }
      else a.push({ id: d.id, title: d.title, hint: d.hint, orig: d.orig, render: d.render });
      return a;
    }, []);
  }

  if (FULL && GNBER) {                          // Abschnitt "Gegen normal je Motiv" direkt nach "Gegen normal"
    var gnI = -1; DEF.forEach(function (d, i) { if (d.id === "gegen") gnI = i; });
    DEF.splice(gnI < 0 ? DEF.length : gnI + 1, 0, { id: "gegen_motive", title: "Gegen normal je Motiv", hint: "Spanne und Sicherheit f\u00fcr jedes einzelne Motiv", render: berichtGegen });
  }

  // Abschnitte aus anderen Skripten, die vor dieser Datei geladen wurden (z. B. partien_lz.js)
  (window.__lznExtra || []).forEach(function (d) { if (d && d.id && d.title && (d.render || d.orig)) DEF.push(d); });
  // pbund: Skripte koennen Abschnitte ausblenden, die sie ersetzen (window.__lznHide = ["transfer", ...])
  if (window.__lznHide && window.__lznHide.length) DEF = DEF.filter(function (d) { return window.__lznHide.indexOf(d.id) < 0; });

  // ---------------------------------------------------------------- Umhaengen vorhandener Bereiche
  function node(sel) { return typeof sel === "function" ? sel() : $(sel); }
  function mount(sel, body) {
    var n = node(sel); if (!n) return false;
    if (!n.__lznHome) { var ph = document.createComment("lzn"); n.parentNode.insertBefore(ph, n); n.__lznHome = ph; }
    n.classList.remove("uiv-acc", "uiv-tile", "uiv-closed");
    if (n.parentNode !== body) body.appendChild(n);
    var head = n.querySelector(":scope > .collapser-head, :scope > h3.sub-title");
    if (head && (head.classList.contains("collapsed") || /\b(me|tl)-closed\b/.test(n.className))) head.click();
    return true;
  }
  function unmount(sel) {
    var n = node(sel);
    if (n && n.__lznHome && n.__lznHome.parentNode && n.parentNode !== n.__lznHome.parentNode) n.__lznHome.parentNode.insertBefore(n, n.__lznHome);
  }

  var ICON = {
    small: '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor"/><rect x="1.5" y="6" width="4.5" height="4.5" fill="currentColor"/></svg>',
    large: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7 1.5h3.5V5M10.5 1.5L6.8 5.2M5 10.5H1.5V7M1.5 10.5l3.7-3.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
  };
  function ib(title) { var b = document.createElement("button"); b.type = "button"; b.className = "lzn-ib"; b.title = title; b.setAttribute("aria-label", title); return b; }
  function makeSec(def) {
    if (def.orig && !node(def.orig)) return null;
    var el = document.createElement("section"); el.className = "lzn-sec"; el.setAttribute("data-lzn", def.id);
    var h = document.createElement("div"); h.className = "lzn-h";
    h.innerHTML = "<b>" + esc(def.title) + "</b>" + (def.hint ? "<small>" + esc(def.hint) + "</small>" : "");
    var ctl = document.createElement("span"); ctl.className = "lzn-ctl"; h.appendChild(ctl);
    var body = document.createElement("div"); body.className = "lzn-body";
    el.appendChild(h); el.appendChild(body);
    var s = { def: def, el: el, body: body, mode: null, detailOn: false, more: null, size: null };
    if (!FULL) {
      if (def.detail && node(def.detail)) {
        s.more = document.createElement("button"); s.more.type = "button"; s.more.className = "lzn-more";
        s.more.addEventListener("click", function () { s.detailOn = !s.detailOn; fill(s); });
        ctl.appendChild(s.more);
      }
      if (def.small) {
        s.size = ib("");
        s.size.addEventListener("click", function () { setState(def.id, s.mode === "S" ? "L" : "S"); });
        ctl.appendChild(s.size);
      }
      var x = ib("Ausblenden"); x.innerHTML = ICON.close;
      x.addEventListener("click", function () { setState(def.id, null); });
      ctl.appendChild(x);
    }
    return s;
  }
  function release(s) { if (s.def.orig) unmount(s.def.orig); if (s.def.detail) unmount(s.def.detail); }
  function fill(s) {
    var d = s.def;
    release(s);                                  // vorhandene Bereiche zuerst zurueckhaengen, nie ueberschreiben
    if (s.mode === "S") { s.body.innerHTML = d.small(); }
    else if (d.orig) { s.body.textContent = ""; mount(d.orig, s.body); }
    else if (s.detailOn && d.detail) { s.body.textContent = ""; mount(d.detail, s.body); }
    else { s.body.innerHTML = d.render(); }
    if (s.more) { s.more.style.display = s.mode === "L" ? "" : "none"; s.more.textContent = s.detailOn ? "Kurz" : "Details"; }
    if (s.size) { var big = s.mode === "S"; s.size.innerHTML = big ? ICON.large : ICON.small; s.size.title = big ? "Gro\u00df anzeigen" : "Klein anzeigen"; s.size.setAttribute("aria-label", s.size.title); }
    try { window.dispatchEvent(new Event("resize")); } catch (_) { /* alt */ }
  }

  // ---------------------------------------------------------------- Auswahl (bleibt, bis man schliesst)
  function state() {
    if (FULL) { var all = {}; secs.forEach(function (s) { all[s.def.id] = "L"; }); return all; }
    var v = lsGet("ui.lzn.state");
    if (!v || typeof v !== "object" || Array.isArray(v)) v = { fort: "S", gegen: "S", transfer: "S", bericht: "S", rang: "S", fehler: "S", aktiv: "S" };
    return v;
  }
  function setState(id, val) {
    if (FULL) return;
    var v = state(), size = lsGet("ui.lzn.size") || {};
    if (val) { v[id] = val; size[id] = val; lsSet("ui.lzn.size", size); } else delete v[id];
    lsSet("ui.lzn.state", v); layout();
  }
  function layout() {
    if (!root) return;
    var st = state(), size = lsGet("ui.lzn.size") || {};
    root.classList.toggle("lzn-wide", !!wide);
    tiles.textContent = "";
    secs.forEach(function (s) {
      var m = st[s.def.id] || null; if (m && (m !== "S" || !s.def.small)) m = "L";
      if (m) {
        if (s.el.parentNode !== grid) grid.appendChild(s.el);
        if (s.mode !== m) { s.mode = m; s.detailOn = false; s.el.className = "lzn-sec lzn-" + m; fill(s); }
      } else {
        if (s.mode) { release(s); s.mode = null; s.body.textContent = ""; }
        if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
        var t = document.createElement("button"); t.type = "button"; t.className = "lzn-tile";
        var sub = s.def.sub ? s.def.sub() : "";
        t.innerHTML = CHEV + "<b>" + esc(s.def.title) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "");
        t.addEventListener("click", function () { setState(s.def.id, size[s.def.id] === "S" && s.def.small ? "S" : "L"); });
        tiles.appendChild(t);
      }
    });
    secs.forEach(function (s) { if (s.mode) grid.appendChild(s.el); });   // feste Reihenfolge
  }
  function refresh() {
    secs.forEach(function (s) {
      if (s.mode === "S") s.body.innerHTML = s.def.small();
      else if (s.mode === "L" && !s.def.orig && !s.detailOn) s.body.innerHTML = s.def.render();
    });
    layout(); head();
  }

  // ---------------------------------------------------------------- Kopf: Schnitt und Trend statt "Heute"
  function head() {
    var tel = $("#telemetry"), s = serie(); if (!tel || !s.length) return;
    var cur = s[s.length - 1].rating, at = histDelta;
    var cells = [].slice.call(tel.children).filter(function (c) { return !c.classList.contains("lzn-cell"); });
    cells.forEach(function (c, i) { c.classList.toggle("lzn-old", i >= 2); });
    [].slice.call(tel.querySelectorAll(".lzn-cell")).forEach(function (c) { c.remove(); });
    var cell = function (l, v, sub, cls) { var c = document.createElement("div"); c.className = "tel-cell lzn-cell"; c.innerHTML = '<div class="tel-label">' + l + '</div><div class="tel-value' + (cls ? " " + cls : "") + '">' + v + '</div><div class="tel-sub">' + sub + "</div>"; return c; };
    var d90 = at(90);
    tel.appendChild(cell("Trend 90 Tage", sgn(d90), (FORTP ? "Performance" : "Schnitt aller Themen") + " \u00b7 30 Tage: " + sgn(at(30)), d90 > 0 ? "up" : d90 < 0 ? "down" : ""));
    if (!FULL) {                                  // Knopf "Gesamtansicht" im Kopf neben dem Trend
      var go = document.createElement("div"); go.className = "lzn-cell lzn-go";
      var fb = document.createElement("button"); fb.type = "button"; fb.className = "ghost-btn small"; fb.textContent = "Gesamtansicht";
      fb.title = "Komplette Langzeitauswertung in einem neuen Browser-Tab";
      fb.addEventListener("click", function () { window.open(location.pathname + "?lz=voll", "_blank"); });
      go.appendChild(fb); tel.appendChild(go); tel.classList.add("lzn-5");
    }
  }

  // ---------------------------------------------------------------- Laden und Start
  function load() {
    lastLoad = Date.now();
    return Promise.all([get("/api/history"), get("/api/weakness"), get("/api/transfer"), get("/api/report"), get("/api/profile"), get("/api/findings"), get("/api/errors/types"), get("/api/activity"), get("/api/motif/history?days=182&points=200")]).then(function (r) {
      D = { hist: r[0], weak: r[1], transfer: r[2], report: r[3], profile: r[4], find: r[5], err: r[6], act: r[7], mh: r[8] };
      refresh();
      if (FULL) [600, 2500].forEach(function (ms) { setTimeout(function () { [].forEach.call(root.querySelectorAll("details"), function (d) { d.open = true; }); }, ms); });
      if (FULL && location.hash && !window.__lzn.hashDone) {   // lz_v2.js: Knoepfe oeffnen die Gesamtansicht an einer Stelle (?lz=voll#legende)
        window.__lzn.hashDone = true;
        var hashStopp = false;                               // sobald man selbst scrollt, nicht mehr springen
        ["wheel", "touchstart", "keydown", "mousedown"].forEach(function (e) { window.addEventListener(e, function () { hashStopp = true; }, { once: true, passive: true }); });
        [1200, 3200, 6000].forEach(function (ms) {           // mehrmals: die Bereiche darueber aendern ihre Hoehe noch
          setTimeout(function () { if (hashStopp) return; var z = root.querySelector('[data-lzn="' + location.hash.slice(1).replace(/[^\w-]/g, "") + '"]'); if (z) z.scrollIntoView({ block: "start" }); }, ms);
        });
      }
    });
  }
  function visible() { return tab && tab.offsetParent !== null; }
  function start() {
    tab = $('#analysis-normal > .tab-content[data-tab="overview"]') || $('.tab-content[data-tab="overview"]');
    if (!tab || !$("#telemetry") || !$("#lz-mini")) return false;
    var st = document.createElement("style"); st.id = "lzn-style"; st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement("div"); root.id = "lzn";
    var top = document.createElement("div"); top.className = "lzn-top";
    if (FULL) {
      document.body.classList.add("lzn-full"); document.title = "Langzeitauswertung \u2013 Puzzletrainer";
      var pn = ""; try { pn = localStorage.getItem("pt.profile") || ""; } catch (_) { /* privat */ }
      top.innerHTML = "<b>Langzeitauswertung</b><small>" + esc((pn ? "Profil " + pn + " \u00b7 " : "") + "Stand " + new Date().toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })) + "</small>";
      var tb = $('.tab-btn[data-tab="overview"]'); if (tb) tb.click();
      var rb = document.createElement("button"); rb.type = "button"; rb.className = "ghost-btn small"; rb.textContent = "Aktualisieren";
      rb.addEventListener("click", function () { load(); }); top.appendChild(rb);
    }
    grid = document.createElement("div"); grid.className = "lzn-grid";
    tiles = document.createElement("div"); tiles.className = "lzn-tiles";
    if (FULL) root.appendChild(top);
    root.appendChild(grid); root.appendChild(tiles);
    var tel = $("#telemetry"); tel.parentNode.insertBefore(root, tel.nextSibling);
    secs = DEF.map(makeSec).filter(Boolean);
    tab.classList.add("lzn-on");
    var measure = function () { var w = tab.clientWidth; if (!w) return; var now = w >= WIDE; if (now !== wide) { wide = now; layout(); } };
    wide = tab.clientWidth ? tab.clientWidth >= WIDE : false; layout();
    if (window.ResizeObserver) new ResizeObserver(measure).observe(tab); else window.addEventListener("resize", measure);
    if (window.MutationObserver) new MutationObserver(function () { if (!$("#telemetry .lzn-cell")) head(); }).observe(tel, { childList: true });
    document.addEventListener("click", function (ev) { var b = ev.target && ev.target.closest ? ev.target.closest('.tab-btn[data-tab="overview"]') : null; if (b) setTimeout(function () { measure(); if (Date.now() - lastLoad > 30000) load(); }, 50); });
    setInterval(function () { if (visible() && Date.now() - lastLoad > 120000) load(); }, 20000);
    if (FULL || visible()) load();   // sonst erst beim Oeffnen des Reiters (spart neun Abrufe beim Start)
    window.__lzn.reload = load;
    window.__lzn.refresh = refresh;
    window.__lzn.transferInfo = transferInfo;   // pbund: dieselben Reihen wie im Abschnitt Transfer
    window.__lzn.ampel = function () { return D.weak && D.weak.families ? ampelGegen(D.weak) : ""; };   // lz_v2.js: dieselbe Ampel in der Zeile "Motive"
    return true;
  }
  var tries = 0, timer = setInterval(function () { tries++; if (start() || tries > 60) clearInterval(timer); }, 500);
})();
