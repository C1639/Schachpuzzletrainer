/* Puzzletrainer - Reiter Analyse in einer Flaeche (29.12.2026)
 * ---------------------------------------------------------------
 * Fest eingebaut, kein Schalter. Marty hat die Vorschau "V1 Analyse" in vier Runden im Board kommentiert und
 * am 29.12.2026 abgenommen: "perfekt so einbauen und ist abgenommen".
 *
 * Baut auf status_analyse.js (v188) auf und ordnet dessen Bausteine um. Gerechnet wird hier nichts Neues.
 *   Kopfzeile (klebt):  drei Felder in Boxgroesse (Versuche, Loesequote, Performance mit der Veraenderung im
 *                       Zeitraum darunter), rechts der Zeitraum-Schalter. Auf dem Seitengrund, ohne Schatten.
 *   Eine Flaeche:       Motive | Quote und Fehlerursprung | Fehlerliste | Zielscheibe, nur durch eine Linie
 *                       getrennt. Die vier Ueberschriften sind Martys Wortlaut: nicht umformulieren.
 *   Motiv-Tabelle:      Motiv, Elo, Sicherheit, gegen normal, Quote; senkrechte Trennstriche; nur so breit wie noetig.
 *   Quote und Fehlerursprung: links Leistung nach Puzzle-Staerke, rechts Fehlerarten als Kuchendiagramm (Form wie
 *                       "Gruende fuer Niederlage" in partien_bund.js). Tempo & Sicherheit als vier Felder in
 *                       derselben Lage wie im Streubild, darunter das Streubild ohne den leeren unteren Teil.
 *   Fehlerliste:        "Fehlerliste (Offen n) (Archiv n)" in einer Zeile, darunter "n Fehler (14 Tage)", die drei
 *                       juengsten, Knopf "Wiederholen", darunter "Alle n anzeigen".
 * Braucht die fest eingebauten Pakete sicher, gnwert, fpband, regel (ui_vorschau.js, Liste FEST).
 * Liest nur: GET /api/stats, /api/motif/history, /api/errors/types, /api/mastery. Speichert nichts.
 * Ausbauen: die Skript-Zeile in index.html und diese Datei entfernen. Dann steht der Reiter wieder so da,
 * wie status_analyse.js ihn zeichnet.
 */
(function () {
  "use strict";
  if (window.__anaFlaeche) return;
  window.__anaFlaeche = { version: 1 };

  const $ = (id) => document.getElementById(id);
  const q = (s, r) => (r || document).querySelector(s);
  const qa = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TX = (de, en) => (window.__lang === "en" ? en : de);
  const zahl = (n) => Math.round(n).toLocaleString(window.__lang === "en" ? "en-US" : "de-DE");
  const motivName = (tok, lab) => {
    const n = typeof window.__themeName === "function" ? window.__themeName(tok) : null;
    return n && n !== tok ? n : (lab || tok || "");
  };
  const motivBild = (tok) => (typeof window.__motifIcon === "function" && window.__motifIcon(tok)) || "";
  const holen = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  const tage = () => { const b = q("#v8-period button.on"); const d = b ? Number(b.dataset.d || 0) : 14; return d > 0 ? d : 0; };
  const tageText = (d) => (d === 0 ? TX("gesamt", "all time") : d === 1 ? TX("1 Tag", "1 day") : d + TX(" Tage", " days"));
  const SVGNS = "http://www.w3.org/2000/svg";
  const KURZ = 3;                 // so viele Fehler zeigt die Fehlerliste, bis "Alle anzeigen" gedrueckt wird
  const ENG = 560;                // unter dieser Breite stehen die zwei Spalten untereinander

  // ------------------------------------------------------------------ Gestaltung
  function css() {
    if ($("af-css")) return;
    const st = document.createElement("style");
    st.id = "af-css";
    st.textContent = [
      // Kopfzeile: Felder in Boxgroesse, Zeitraum rechts; auf dem Seitengrund, ohne Schatten
      "#v8-period.af-per{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;padding:6px 0 8px;margin:0;border-radius:0;background:var(--ink,#14181d);box-shadow:none}",
      "#v8-period.af-per .af-zr{margin-left:auto;display:flex;align-items:center;gap:6px;flex:none}",
      ".af-kopf{display:inline-grid;grid-template-columns:repeat(3,max-content);gap:1px;flex:none;background:var(--line);border:1px solid var(--line);border-radius:8px;overflow:hidden}",
      ".af-kopf:empty{display:none}",
      ".af-kz{background:var(--panel);padding:5px 16px 5px 10px;min-height:46px}",
      ".af-kl{font-size:8.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}",
      ".af-kw{font-family:'JetBrains Mono',monospace;font-size:15px;font-weight:600;line-height:1.25}",
      ".af-ks{font-size:9.5px;color:var(--muted);font-family:'JetBrains Mono',monospace}",
      ".af-ks.auf{color:var(--good)}.af-ks.ab{color:var(--bad)}",
      // eine Flaeche, vier Abschnitte
      "#af-flaeche{padding:0 13px 2px;margin:0 0 10px;border-radius:8px}",
      "#af-flaeche .af-sek{padding:13px 0 14px}",
      "#af-flaeche .af-sek+.af-sek{border-top:1px solid var(--line)}",
      "#af-flaeche .af-sh{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;font:600 16px/1.2 'Space Grotesk',Inter,system-ui,sans-serif;color:var(--text);margin:0 0 4px;letter-spacing:0;text-transform:none}",
      "#af-flaeche .af-sh .v8-tg{margin-left:0}",
      "#af-flaeche .af-weg{display:none!important}",
      // die Teile stehen ohne eigenen Rahmen und ohne eigenen Grund in der Flaeche
      "#af-flaeche .panel-hero{background:none!important;border:0!important;border-radius:0!important;padding:6px 0 0!important;margin:0!important}",
      "#af-flaeche #v8-mtab,#af-flaeche #v8-target,#af-flaeche .collapsible,#af-flaeche .v8-sec{background:none!important;border:0!important;padding-left:0!important;padding-right:0!important}",
      "#af-flaeche .collapsible>.hidden{display:block!important}",
      "#af-flaeche .collapse-body{border-top:0!important}",
      "#af-flaeche .collapser-head,#af-flaeche .sub-title,#af-flaeche .panel-title{border-bottom:0!important}",
      "#af-flaeche #v8-ins li{background:none!important}",
      // Motiv-Tabelle: Motiv | Elo | Sicherheit | gegen normal | Quote
      "#af-flaeche #v8-mtab table.v8-tbl{width:auto;border-collapse:collapse}",
      "#af-flaeche .v8-tbl th,#af-flaeche .v8-tbl td{white-space:nowrap;padding-right:20px;text-align:left}",
      "#af-flaeche .v8-tbl th{vertical-align:bottom}",
      "#af-flaeche .v8-tbl .af-elo{text-align:right;padding-left:18px;padding-right:14px}",
      "#af-flaeche .v8-tbl td.af-elo{font:700 14.5px 'JetBrains Mono',monospace;color:var(--text)}",
      "#af-flaeche .v8-tbl .af-sich,#af-flaeche .v8-tbl .af-gn{border-left:1px solid var(--line);padding-left:12px;padding-right:12px;text-align:center}",
      "#af-flaeche .v8-tbl td.af-sich .sb{margin:0}",
      "#af-flaeche .v8-tbl .af-quote{border-left:1px solid var(--line);padding-left:14px;padding-right:2px;text-align:right}",
      ".af-2z{display:inline-block;width:44px;white-space:normal;line-height:1.15}",
      ".af-nz{display:inline-block;min-width:35px;text-align:right}",
      // Quote und Fehlerursprung: zwei Spalten
      ".af-zwei{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:26px;align-items:stretch;margin-top:4px}",
      ".af-zwei>*{min-width:0;margin:0!important;padding-top:4px!important;padding-bottom:6px!important;box-sizing:border-box}",
      ".af-ku{display:flex;align-items:center;gap:14px;min-width:0;margin-top:8px}",
      ".af-ku svg{flex:none;width:92px;height:92px;display:block}",
      ".af-kleg{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:3px;font-size:12.5px}",
      ".af-kleg div{display:flex;align-items:center;gap:7px;min-width:0}",
      ".af-kleg i{flex:none;width:9px;height:9px;border-radius:2px}",
      ".af-kleg span{flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".af-kleg b{flex:none;font:600 12.5px 'JetBrains Mono',monospace}",
      // Tempo & Sicherheit: vier Felder in der Lage des Streubilds (oben ab Schwelle, rechts schnell)
      ".af-felder{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:1fr;gap:0;margin-top:6px}",
      ".af-felder:empty{display:none}",
      ".af-feld{padding:9px 12px 12px;min-width:0}",
      ".af-feld:nth-child(odd){border-right:1px solid var(--line);padding-left:0}",
      ".af-feld:nth-child(even){padding-right:0}",
      ".af-feld:nth-child(-n+2){border-bottom:1px solid var(--line);padding-top:4px}",
      ".af-feld h4{margin:0 0 7px;font:600 11px Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);display:flex;justify-content:space-between;gap:8px}",
      ".af-feld h4 span{font:400 11px 'JetBrains Mono',monospace;letter-spacing:0;text-transform:none;color:var(--muted);white-space:nowrap}",
      ".af-feld.af-hot h4{color:var(--brass,#e0a458)}",
      ".af-chips{display:flex;flex-wrap:wrap;gap:5px}",
      ".af-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 9px 2px 6px;border-radius:999px;background:var(--panel-2,#222933);border:1px solid var(--line);font-size:12px;white-space:nowrap;cursor:pointer}",
      ".af-chip svg{width:16px;height:16px;flex:none}",
      "#af-flaeche #v8-tempo{height:auto;margin-top:10px}",
      "#af-flaeche #v8-tempo svg{height:auto;width:100%;display:block}",
      // Fehlerliste
      ".af-flzahl{font-size:12.5px;color:var(--muted);margin:4px 0 6px}",
      ".af-flzahl b{font:700 18px 'Space Grotesk',Inter,system-ui,sans-serif;color:var(--text);margin-right:5px}",
      "#af-flaeche table.v8-fl{width:100%;border-collapse:collapse;font-size:12.5px}",
      "#af-flaeche .v8-fl th{font-size:11px;font-weight:400;color:var(--muted);text-align:left;padding:3px 10px 5px 0;letter-spacing:0;border-bottom:1px solid var(--line)}",
      "#af-flaeche .v8-fl td{padding:7px 10px 7px 0;border-top:0;border-bottom:1px solid color-mix(in srgb,var(--muted) 14%,transparent);vertical-align:middle}",
      "#af-flaeche .v8-fl .id{font:600 12.5px 'JetBrains Mono',monospace;max-width:none}",
      "#af-flaeche .v8-fl .ics{color:var(--text);font-size:12.5px}",
      "#af-flaeche .v8-fl .ics svg{width:16px;height:16px}",
      "#af-flaeche .v8-fl td.r{font:600 12.5px 'JetBrains Mono',monospace;text-align:left}",
      "#af-flaeche .v8-fl td.age{color:var(--muted);font:12px 'JetBrains Mono',monospace;text-align:left}",
      "#af-flaeche .v8-fl td:last-child{text-align:right;padding-right:0}",
      "#af-flaeche .v8-fl .redo-btn{width:auto;height:24px;padding:0 10px;background:var(--panel-2,#222933);border:1px solid var(--line);border-radius:4px;color:var(--text);font:inherit;font-size:11.5px;line-height:1;cursor:pointer}",
      "#af-flaeche .v8-fl .redo-btn:hover{color:var(--brass);border-color:var(--brass)}",
      "#af-flaeche #v8-fl.af-kurz table.v8-fl tbody tr:nth-child(n+" + (KURZ + 1) + "){display:none}",
      "#af-flaeche #v8-fl .v8-more{display:none}",          // "Alle anzeigen" der Grundlage: steht in der Fusszeile
      ".af-flfuss{font-size:11px;color:var(--muted);margin:6px 2px 0}",
      ".af-flfuss:empty{display:none}",
      ".af-link{background:none;border:0;padding:0;font:inherit;color:#6fb0ff;cursor:pointer}",
      // schmale Spalte: untereinander statt nebeneinander, Tabelle enger
      "#af-flaeche.af-eng .af-zwei{grid-template-columns:minmax(0,1fr);gap:4px}",
      "#af-flaeche.af-eng #v8-mtab .bd{overflow-x:auto}",
      "#af-flaeche.af-eng .v8-tbl th,#af-flaeche.af-eng .v8-tbl td{padding-right:10px}",
      "#af-flaeche.af-eng .v8-tbl .af-elo{padding-left:6px;padding-right:6px}",
      "#af-flaeche.af-eng .v8-tbl .af-sich,#af-flaeche.af-eng .v8-tbl .af-gn{padding-left:5px;padding-right:5px}",
      "#af-flaeche.af-eng .v8-tbl .af-quote{padding-left:8px;padding-right:0}",
      "#af-flaeche.af-eng .v8-tbl .af-quote .v8-rd{display:none}",          // Anzahl der Versuche: nur in der breiten Spalte
      "#af-flaeche.af-eng .af-feld{padding-left:8px;padding-right:8px}",
      "#af-flaeche.af-eng .af-feld:nth-child(odd){padding-left:0}",
      "#af-flaeche.af-eng .af-feld:nth-child(even){padding-right:0}",
      "#af-flaeche.af-eng .af-feld h4{flex-direction:column;gap:1px}",
      "#af-flaeche.af-eng .af-feld h4 span{white-space:normal}",
      "#af-flaeche.af-eng .af-chip{max-width:100%;overflow:hidden;box-sizing:border-box}",
      "#af-flaeche.af-eng #v8-fl{overflow-x:auto}",
      "#af-flaeche.af-eng .v8-fl th,#af-flaeche.af-eng .v8-fl td{padding-right:6px}",
      "#af-flaeche.af-eng .v8-fl .id{font-size:11.5px}",
      "#af-flaeche.af-eng .v8-fl .ics{white-space:nowrap}",
      "#af-flaeche.af-eng .v8-fl .redo-btn{font-size:0;width:26px;padding:0}",   // schmal: wieder das Zeichen statt des Wortes
      "#af-flaeche.af-eng .v8-fl .redo-btn::before{content:'\\21BB';font-size:13px}",
    ].join("\n");
    document.head.appendChild(st);
  }

  // ------------------------------------------------------------------ Aufbau (einmal)
  function teile() {
    const tc = q('.tab-content[data-tab="analyse"]');
    if (!tc) return null;
    const koll = (id) => { const e = $(id); return e ? e.closest(".collapsible") : null; };
    const t = { tc: tc, per: $("v8-period"), mtab: $("v8-mtab"), ziel: $("v8-target"), hero: q(".panel-hero", tc),
      staerke: koll("sec-motives"), tempo: koll("sec-mastery"), profil: koll("sec-pattern"), liste: koll("mz-mistakes") };
    for (const k in t) if (!t[k]) return null;
    return $("v8-tempo") && $("mz-mistakes") ? t : null;
  }

  function bau() {
    if ($("af-flaeche")) return true;
    const t = teile();
    if (!t) return false;                           // status_analyse.js hat den Reiter noch nicht aufgebaut
    css();
    // Kopfzeile: Felder links, der bisherige Inhalt (Wort "Zeitraum" und die Knoepfe) rechts
    if (!t.per.classList.contains("af-per")) {
      const zr = document.createElement("div");
      zr.className = "af-zr";
      while (t.per.firstChild) zr.appendChild(t.per.firstChild);
      const kopf = document.createElement("div");
      kopf.id = "af-kopf"; kopf.className = "af-kopf";
      t.per.append(kopf, zr);
      t.per.classList.add("af-per");
    }
    // die Flaeche
    const fl = document.createElement("div");
    fl.id = "af-flaeche"; fl.className = "panel af-flaeche";
    const sek = function (id, titel) {
      const s = document.createElement("div");
      s.className = "af-sek"; s.id = id;
      const h = document.createElement("h3");
      h.className = "af-sh"; h.textContent = titel;
      s.appendChild(h);
      for (let i = 2; i < arguments.length; i++) s.appendChild(arguments[i]);
      fl.appendChild(s);
      return s;
    };
    const arten = document.createElement("section");
    arten.id = "af-arten"; arten.className = "v8-sec";
    arten.innerHTML = '<h2 class="panel-title">' + TX("Fehlerarten", "Error types") + '<small></small></h2><div class="bd"></div>';
    const zwei = document.createElement("div");
    zwei.className = "af-zwei";
    zwei.append(t.staerke, arten);
    const felder = document.createElement("div");
    felder.id = "af-felder"; felder.className = "af-felder";
    $("v8-tempo").before(felder);
    // Ueberschriften im Wortlaut von Marty (27.12. und 28.12.2026): nicht umformulieren
    sek("af-s-motive", TX("Motive", "Motifs"), t.hero, t.mtab);
    sek("af-s-quote", TX("Quote und Fehlerursprung", "Solve rate and error source"), zwei, t.tempo, t.profil);
    const sl = sek("af-s-liste", TX("Fehlerliste", "Mistakes"), t.liste);
    sek("af-s-ziel", TX("Zielscheibe", "Target"), t.ziel);
    t.per.after(fl);
    // Der Reiter Analyse klappt nicht (Marty 22.12.2026): Eingeklapptes einmal oeffnen, dabei laedt es seine Daten
    qa(".collapser.collapsed", fl).forEach((h) => { try { h.click(); } catch (_) { /* egal */ } });
    // Fehlerliste: "Fehlerliste (Offen n) (Archiv n)" in einer Zeile, darunter die Zahl, unter der Liste die Fusszeile
    const alt = q('.collapser[data-target="mz-mistakes"]', t.liste), tg = $("v8-fltg"), mz = $("mz-mistakes");
    if (tg) q(".af-sh", sl).appendChild(tg);
    if (alt) alt.classList.add("af-weg");
    const zz = document.createElement("div");
    zz.id = "af-flzahl"; zz.className = "af-flzahl";
    mz.before(zz);
    const fuss = document.createElement("div");
    fuss.id = "af-flfuss"; fuss.className = "af-flfuss";
    mz.after(fuss);
    fuss.addEventListener("click", (e) => {
      const b = e.target.closest("[data-af]");
      if (!b) return;
      alle = b.dataset.af === "alle";
      liste();
    });
    // Schildchen in den vier Feldern oeffnen das Motiv-Fenster, wie die Zeile der Motiv-Tabelle
    felder.addEventListener("click", (e) => {
      const c = e.target.closest(".af-chip");
      const tr = c && qa("#v8-mtab tr.v8-trow").find((r) => r.dataset.t === c.dataset.t);
      if (tr) tr.click();
    });
    beobachte();
    tabelle(); achse(); liste(); zielTitel(); daten();
    return true;
  }

  // ------------------------------------------------------------------ nach jedem Neuzeichnen der Grundlage
  const geplant = {};
  function plane(key, fn, ms) {
    if (geplant[key]) return;
    geplant[key] = true;
    let fertig = false;
    const lauf = () => { if (fertig) return; fertig = true; geplant[key] = false; try { fn(); } catch (_) { /* naechster Anlauf */ } };
    if (ms) { setTimeout(lauf, ms); return; }
    requestAnimationFrame(lauf);                    // vor dem naechsten Bild, damit nichts Unfertiges zu sehen ist
    setTimeout(lauf, 80);                           // und sicher auch dann, wenn gerade kein Bild gezeichnet wird
  }
  function beobachte() {
    const sehe = (el, fn, tief, key) => {
      if (!el || el.dataset["afObs" + key]) return;
      el.dataset["afObs" + key] = "1";
      new MutationObserver(() => plane(key, fn)).observe(el, { childList: true, subtree: !!tief });
    };
    sehe(q("#v8-mtab .bd"), tabelle, true, "Tab");
    sehe($("v8-tempo"), achse, false, "Achse");
    sehe($("mz-mistakes"), liste, true, "Liste");
    sehe($("v8-fltg"), liste, false, "Knopf");
    sehe(q("#v8-target > h2"), zielTitel, false, "Ziel");
    const fl = $("af-flaeche"), per = $("v8-period");
    if (fl && window.ResizeObserver && !fl.dataset.afBreite) {
      fl.dataset.afBreite = "1";
      new ResizeObserver(() => { const eng = fl.clientWidth > 0 && fl.clientWidth < ENG; fl.classList.toggle("af-eng", eng); if (per) per.classList.toggle("af-eng", eng); }).observe(fl);
    }
  }

  // Motiv-Tabelle: Spalten umhaengen. Laeuft nach jedem Neuzeichnen und nach den Paketen "wk" (gegen normal)
  // und "sicher" (Balken); jeder Lauf ist fuer sich vollstaendig und aendert nichts, wenn schon alles stimmt.
  function tabelle() {
    const bd = q("#v8-mtab .bd");
    if (!bd) return;
    const offen = [];
    qa("table.v8-tbl", bd).forEach((t) => {
      const hr = t.tHead && t.tHead.rows[0];
      if (hr && !hr.dataset.af && hr.cells.length >= 4) {
        const thM = hr.cells[0], thG = q("th.l", hr) || hr.cells[1], thE = hr.cells[2], thQ = hr.cells[3];
        const thS = document.createElement("th");
        thS.className = "af-sich"; thS.textContent = TX("Sicherheit", "Certainty");
        thE.classList.add("af-elo"); thG.classList.add("af-gn"); thQ.classList.add("af-quote");
        hr.append(thM, thE, thS, thG, thQ);
        hr.dataset.af = "1";
      }
      const thG = hr && q("th.af-gn", hr);         // "gegen normal" zweizeilig, damit die Spalte schmal bleibt
      if (thG && !q(".af-2z", thG) && thG.textContent.trim()) {
        const sp = document.createElement("span");
        sp.className = "af-2z"; sp.textContent = thG.textContent.trim();
        thG.textContent = ""; thG.appendChild(sp);
      }
      qa("tr.v8-trow", t).forEach((tr) => {
        if (!tr.dataset.af) {
          const nums = qa("td.v8-num", tr), tdG = q("td.l", tr);
          if (nums.length < 2 || !tdG) return;
          const tdS = document.createElement("td");
          tdS.className = "af-sich";
          nums[0].classList.add("af-elo"); tdG.classList.add("af-gn"); nums[1].classList.add("af-quote");
          tr.append(tr.cells[0], nums[0], tdS, tdG, nums[1]);
          tr.dataset.af = "1";
        }
        const tdE = q("td.af-elo", tr), tdS = q("td.af-sich", tr), tdG = q("td.af-gn", tr);
        if (!tdE || !tdS || !tdG) return;
        const sb = q(".sb", tdE), rd = q(".v8-rd", tdE);
        if (sb) { tdS.textContent = ""; tdS.appendChild(sb); }          // sicherheit.js war schneller
        if (rd) {
          if (window.__ptSicher) rd.remove();                           // der Balken ersetzt die Zahl mit dem Plusminus
          else { tdS.textContent = ""; tdS.appendChild(rd); }           // ohne das Paket "sicher": die Zahl in die Spalte
        }
        if (window.__ptSicher && !q(".sb", tdS)) offen.push([tr.dataset.t, tdS]);
        if (tdE.firstChild && tdE.firstChild.nodeType === 3 && /\s$/.test(tdE.firstChild.nodeValue)) tdE.firstChild.nodeValue = tdE.firstChild.nodeValue.trim();
        if (!q(".af-nz", tdG) && tdG.firstChild) {                      // Zahl rechtsbuendig in einem festen Block
          const z = document.createElement("span");
          z.className = "af-nz";
          while (tdG.firstChild) z.appendChild(tdG.firstChild);
          tdG.appendChild(z);
        }
      });
      if (!t.dataset.afDaten) { t.dataset.afDaten = "1"; plane("daten", daten, 60); }   // neue Tabelle = neu gezeichnet
    });
    if (offen.length && window.__ptSicher && window.__ptSicher.hole) {
      window.__ptSicher.hole().then((d) => {
        if (!d) return;
        offen.forEach((o) => { if (o[1].isConnected && !q(".sb", o[1])) o[1].innerHTML = window.__ptSicher.html(o[0]); });
      }).catch(() => { /* naechster Anlauf */ });
    }
  }

  // Streubild: Achse unten kuerzen, wenn dort nichts liegt (Marty 29.12.2026: "entferne den leeren space")
  function achse() {
    const svg = q("#v8-tempo svg");
    if (!svg || svg.dataset.af) return;
    svg.dataset.af = "1";
    const W = 572, H = 340, L = 34, B = 30, T = 26, Rr = 12;            // Masse aus renderTempo in status_analyse.js
    if ((svg.getAttribute("viewBox") || "") !== "0 0 " + W + " " + H) return;
    const y = (a) => T + (1 - a) * (H - T - B);
    let tief = 1, unten = 0;
    qa("g.pt > circle", svg).forEach((c) => {
      const ti = q("title", c), m = ti ? /(\d+) % · Tempo/.exec(ti.textContent) : null;
      if (m) tief = Math.min(tief, Number(m[1]) / 100);
      unten = Math.max(unten, Number(c.getAttribute("cy")) + Number(c.getAttribute("r")));
    });
    let ab = 0;                                                          // Untergrenze: hoechstens 50 %, in Zehnern
    for (let k = 5; k >= 1; k--) if (k / 10 <= tief - 0.05 && y(k / 10) >= unten + 3) { ab = k / 10; break; }
    if (!ab) return;
    const yc = Math.round(y(ab));
    qa(":scope > text", svg).forEach((t) => {
      const s = t.textContent.trim(), ty = Number(t.getAttribute("y"));
      if (s === "ÜBEREILT" || s === "BAUSTELLE") t.setAttribute("y", yc - 8);
      else if (ty === H - 10) t.setAttribute("y", yc + 22);             // langsamer, dein Tempo, schneller
      else if (t.getAttribute("text-anchor") === "end" && /^\d+$/.test(s) && Number(s) / 100 < ab) t.remove();
    });
    if (!qa(":scope > text", svg).some((t) => t.textContent.trim() === String(Math.round(ab * 100)))) {
      const t = document.createElementNS(SVGNS, "text");
      t.setAttribute("x", L - 6); t.setAttribute("y", yc + 3); t.setAttribute("font-size", "9");
      t.setAttribute("fill", "#6b727b"); t.setAttribute("text-anchor", "end");
      t.textContent = String(Math.round(ab * 100));
      svg.appendChild(t);
    }
    const rects = qa(":scope > rect", svg), lines = qa(":scope > line", svg);
    if (rects[1]) rects[1].setAttribute("height", Math.max(0, yc - Number(rects[1].getAttribute("y"))));
    if (lines[0]) lines[0].setAttribute("y2", yc);
    const bl = document.createElementNS(SVGNS, "line");
    bl.setAttribute("x1", L); bl.setAttribute("x2", W - Rr); bl.setAttribute("y1", yc); bl.setAttribute("y2", yc);
    bl.setAttribute("stroke", "#3a4452");
    svg.insertBefore(bl, q(":scope > text", svg));
    svg.setAttribute("viewBox", "0 0 " + W + " " + (yc + 32));
  }

  // Zielscheibe: der Abschnitt hat die Ueberschrift schon, die Knoepfe daneben bleiben
  function zielTitel() {
    const h2 = q("#v8-target > h2"), n = h2 && h2.firstChild;
    if (n && n.nodeType === 3 && n.nodeValue.trim()) n.nodeValue = "";
  }

  // Fehlerliste: die drei juengsten, "Wiederholen" als Wort, Datum, Zahl darueber, Fusszeile darunter
  let alle = false;
  function liste() {
    const fl = $("v8-fl"), zz = $("af-flzahl"), fuss = $("af-flfuss");
    if (!fl || !zz || !fuss) return;
    const mehr = $("v8-flall");                     // die Grundlage soll alle Zeilen zeichnen; gekuerzt wird hier
    if (mehr && !mehr.dataset.afKlick) { mehr.dataset.afKlick = "1"; mehr.click(); }
    const t = q("table.v8-fl", fl);
    if (t && !t.dataset.af) {
      t.dataset.af = "1";
      const ths = t.tHead ? t.tHead.rows[0].cells : [];
      ["Puzzle", TX("Motiv", "Motif"), "Rating", TX("wann", "when")].forEach((x, i) => {
        if (ths[i]) { ths[i].textContent = x; ths[i].removeAttribute("style"); }
      });
      qa("tbody tr", t).forEach((tr) => {
        const id = q(".id", tr), n = id && id.firstChild;
        const m = n && n.nodeType === 3 ? /^(.+)_([0-9a-f]{8,})$/i.exec(n.nodeValue.trim()) : null;
        if (m) { id.title = n.nodeValue.trim(); n.nodeValue = m[1] + " · " + m[2].slice(0, 6); }   // Sammlung und Kurzkennung
        const r = q("td.r", tr), v = r ? Number(r.textContent) : NaN;
        if (r && isFinite(v) && v > 0) r.textContent = zahl(v);
        const age = q("td.age", tr), d = age && age.dataset.last ? new Date(age.dataset.last) : null;
        if (d && !isNaN(d)) {
          age.title = age.textContent;
          age.textContent = String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + ".";
        }
        const b = q(".redo-btn", tr);
        if (b) b.textContent = TX("Wiederholen", "Retry");
      });
    }
    const zeilen = t ? t.tBodies[0].rows.length : 0;
    fl.classList.toggle("af-kurz", !alle);
    const an = q("#v8-fltg button.on"), archiv = !!an && an.dataset.m === "arc";
    const m = an && !$("v8-filt") ? /(\d+)\s*$/.exec(an.textContent) : null;
    const n = m ? Number(m[1]) : zeilen;            // Zahl aus dem gedrueckten Knopf; mit Motiv-Filter die Zeilen
    const neuZ = "<b>" + zahl(n) + "</b>" + TX("Fehler", n === 1 ? "mistake" : "mistakes") + " (" + (archiv ? TX("Archiv", "archive") : tageText(tage())) + ")";
    if (zz.dataset.inhalt !== neuZ) { zz.dataset.inhalt = neuZ; zz.innerHTML = neuZ; }
    const neuF = n <= KURZ ? ""
      : alle ? '<button type="button" class="af-link" data-af="kurz">' + TX("Weniger anzeigen", "Show fewer") + " ‹</button>"
        : TX("die drei jüngsten von ", "latest three of ") + zahl(n) + ' · <button type="button" class="af-link" data-af="alle">' +
          TX("Alle " + zahl(n) + " anzeigen", "Show all " + zahl(n)) + " ›</button>";
    if (fuss.dataset.inhalt !== neuF) { fuss.dataset.inhalt = neuF; fuss.innerHTML = neuF; }
  }

  // ------------------------------------------------------------------ eigene Zahlen: Kopf, Fehlerarten, vier Felder
  let lauf = 0;
  function daten() {
    const D = tage(), mein = ++lauf;
    const frisch = () => mein === lauf;
    kopf(D, frisch); arten(D, frisch); felder(D, frisch);
  }

  function kopf(D, frisch) {
    const box = $("af-kopf");
    if (!box) return;
    Promise.all([holen("/api/stats?days=" + D), holen("/api/motif/history").catch(() => null)]).then((r) => {
      if (!frisch()) return;
      const o = (r[0] && r[0].overall) || {}, n = o.n || 0, c = o.correct || 0, h = r[1];
      let p1 = null, p0 = null;
      const ser = ((h && h.meanSeries) || []).map((p) => [Date.parse(p[0]), Number(p[1])]).filter((p) => isFinite(p[0]) && isFinite(p[1]));
      if (ser.length) {
        p1 = h.meanNow != null ? Number(h.meanNow) : ser[ser.length - 1][1];
        p0 = ser[0][1];
        if (D) {
          // dasselbe Fenster wie /api/stats (backend/db/ranks.py, _since): 1 Tag = seit Mitternacht, sonst jetzt minus D Tage.
          // Ausgangswert ist der letzte Stand vor dem Fenster.
          const cut = D === 1 ? new Date().setHours(0, 0, 0, 0) : Date.now() - D * 86400000;
          for (let i = 0; i < ser.length && ser[i][0] < cut; i++) p0 = ser[i][1];
        }
        else if (h.meanStart != null) p0 = Number(h.meanStart);
      }
      const dl = p1 == null || p0 == null ? null : Math.round(p1 - p0);
      const feld = (l, w, s, kl) => '<div class="af-kz"><div class="af-kl">' + l + '</div><div class="af-kw">' + w +
        '</div><div class="af-ks' + (kl ? " " + kl : "") + '">' + s + "</div></div>";
      box.innerHTML =
        feld(TX("Versuche", "Attempts"), zahl(n), esc(tageText(D))) +
        feld(TX("Lösequote", "Solve rate"), n ? Math.round(100 * c / n) + " %" : "–", zahl(c) + TX(" gelöst", " solved")) +
        feld("Performance", p1 == null ? "–" : zahl(p1),
          dl == null ? "" : dl > 0 ? "+" + zahl(dl) : dl < 0 ? "−" + zahl(-dl) : "±0", dl > 0 ? "auf" : dl < 0 ? "ab" : "");
      box.title = dl == null ? "" : TX("Performance: Veränderung im Zeitraum, von ", "Performance: change in the period, from ") + zahl(p0) + TX(" auf ", " to ") + zahl(p1);
    }).catch(() => { /* alte Anzeige bleibt */ });
  }

  // Fehlerarten als Kuchendiagramm, dieselbe Form wie "Gruende fuer Niederlage" (partien_bund.js, kuchen)
  const ARTEN = [["falsche_idee", "#f08a5d"], ["gegenzug", "#e6c35c"], ["zu_schnell", "#8fb4ff"]];
  function arten(D, frisch) {
    const sec = $("af-arten");
    if (!sec) return;
    holen("/api/errors/types?days=" + (D || 3650)).then((d) => {
      if (!frisch()) return;
      const T = d.total || {}, Lb = d.labels || {};
      const st = ARTEN.map((a) => ({ n: T[a[0]] || 0, farbe: a[1], name: Lb[a[0]] || a[0] }));
      const ges = st.reduce((a, x) => a + x.n, 0);
      q("h2 small", sec).textContent = zahl(ges) + TX(" Fehler", ges === 1 ? " mistake" : " mistakes");
      const bd = q(".bd", sec);
      if (!ges) { bd.innerHTML = '<p class="stat-empty">' + TX("Keine Fehler im Zeitraum.", "No mistakes in this period.") + "</p>"; return; }
      const G = 92, cx = G / 2, r = G / 2 - 1;
      const pkt = (a) => (cx + r * Math.cos(a)).toFixed(2) + " " + (cx + r * Math.sin(a)).toFixed(2);
      let w = -Math.PI / 2, s = "";
      st.forEach((x) => {
        if (!x.n) return;
        const dw = x.n / ges * 2 * Math.PI, tip = "<title>" + esc(x.name) + ": " + x.n + TX(" von ", " of ") + ges + "</title>";
        s += x.n === ges ? '<circle cx="' + cx + '" cy="' + cx + '" r="' + r + '" fill="' + x.farbe + '">' + tip + "</circle>"
          : '<path d="M' + cx + " " + cx + "L" + pkt(w) + "A" + r + " " + r + " 0 " + (dw > Math.PI ? 1 : 0) + " 1 " + pkt(w + dw) +
            'Z" fill="' + x.farbe + '" stroke="var(--panel)" stroke-width="1.5" stroke-linejoin="round">' + tip + "</path>";
        w += dw;
      });
      const text = TX("Fehlerarten, ", "Error types, ") + ges + ": " + st.map((x) => x.name + " " + x.n).join(", ");
      bd.innerHTML = '<div class="af-ku"><svg viewBox="0 0 ' + G + " " + G + '" role="img" aria-label="' + esc(text) + '">' + s +
        '</svg><div class="af-kleg">' + st.map((x) => '<div title="' + x.n + TX(" von ", " of ") + ges + '"><i style="background:' + x.farbe +
          '"></i><span>' + esc(x.name) + "</span><b>" + Math.round(100 * x.n / ges) + " %</b></div>").join("") + "</div></div>";
    }).catch(() => { /* alte Anzeige bleibt */ });
  }

  // Tempo & Sicherheit: vier Felder, gleiche Lage wie im Streubild darunter
  function felder(D, frisch) {
    const box = $("af-felder");
    if (!box) return;
    holen("/api/mastery?days=" + D).then((d) => {
      if (!frisch()) return;
      const M = (d.motifs || []).filter((m) => m.quadrant && m.speed != null);
      if (!M.length) { box.innerHTML = ""; return; }
      const thr = Math.round((d.accThreshold || 0.8) * 100) + " %";
      const F = [
        ["understood", TX("Solide, aber langsam", "Solid but slow"), TX("langsam, ab ", "slow, from ") + thr],
        ["automated", TX("Sitzt", "Mastered"), TX("schnell, ab ", "fast, from ") + thr],
        ["gap", TX("Baustelle", "Needs work"), TX("langsam, unter ", "slow, below ") + thr],
        ["impulsive", TX("Übereilt", "Rushed"), TX("schnell, unter ", "fast, below ") + thr, 1]];
      box.innerHTML = F.map((f) => {
        const ms = M.filter((m) => m.quadrant === f[0]).sort((a, b) => a.accuracy - b.accuracy);
        return '<div class="af-feld' + (f[3] ? " af-hot" : "") + '"><h4>' + f[1] + "<span>" + ms.length + " · " + f[2] + '</span></h4><div class="af-chips">' +
          ms.map((m) => '<span class="af-chip" data-t="' + esc(m.token) + '" title="' + Math.round(m.accuracy * 100) + " % · " + m.n +
            TX(" Versuche", " attempts") + '">' + motivBild(m.token) + esc(motivName(m.token, m.label)) + "</span>").join("") + "</div></div>";
      }).join("");
    }).catch(() => { /* alte Anzeige bleibt */ });
  }

  // ------------------------------------------------------------------ Start
  function pruefe() { try { return bau(); } catch (_) { return false; } }
  document.addEventListener("click", (e) => {
    const tb = e.target.closest && e.target.closest(".tab-btn");
    if (tb && tb.dataset.tab === "analyse") [120, 500, 1200].forEach((ms) => setTimeout(pruefe, ms));
    // anderer Zeitraum, andere Liste oder ein Filter: die Fehlerliste zeigt wieder die drei juengsten
    if (e.target.closest && e.target.closest("#v8-period button[data-d],#v8-fltg button,#v8-target .seg,#v8-filt")) alle = false;
    if (e.target.closest && e.target.closest("#v8-period button[data-d]")) plane("daten", daten, 80);
  }, true);
  if (window.PT && window.PT.onUiChange) window.PT.onUiChange(pruefe);
  let versuche = 0;
  const takt = setInterval(() => { if (pruefe() || ++versuche > 900) clearInterval(takt); }, 400);
  window.__anaFlaeche.neu = () => { pruefe(); tabelle(); achse(); liste(); daten(); };
})();
