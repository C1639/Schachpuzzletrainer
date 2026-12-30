/* Puzzletrainer - Sicherheitsbalken fuer die Motiv-Elo (Vorschau, 2026-12-27)
 * ---------------------------------------------------------------------------
 * Vorschau-Schalter "sicher" im Schaltpult (Strg+Alt+U; localStorage ui.vorschau.sicher = "1").
 * Ist der Schalter aus, tut dieses Skript nichts.
 *
 * Statt "±rd" hinter der Elo stehen fuenf Segmente: je mehr gefuellt, desto sicherer ist die Zahl.
 * Segmente mit Rahmen sind durch eine Pause verloren (bis 30 Tage nichts, danach je 60 Tage eines,
 * hoechstens zwei); das naechste Puzzle des Motivs holt sie zurueck. Gerechnet wird im Backend
 * (GET /api/sicherheit, backend/db/rating.py). Liest nur, speichert nichts, aendert keine Wertung.
 * Stellen: Motiv-Tabelle und Motiv-Fenster (Analyse), Radar-Grossansicht, Karte "Motiv-Elo" in der
 * Langzeitauswertung (Ansicht "Aktuell", auch in der groesseren Ansicht). Ueberall dasselbe Bauteil in
 * derselben Groesse (5 Segmente, je 4 x 11 px). Andere Stellen koennen window.__ptSicher.html(token) nutzen.
 */
(function () {
  "use strict";
  try { if (localStorage.getItem("ui.vorschau.sicher") !== "1") return; } catch (_) { return; }

  var ALT = 60 * 1000, daten = null, geholt = 0, laeuft = null;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  var css = document.createElement("style");
  css.id = "sb-css";
  css.textContent =
    ".sb{display:inline-flex;gap:2px;vertical-align:middle;margin-left:6px}" +
    ".sb i{display:block;width:4px;height:11px;border-radius:1px;background:var(--line,#2c343f)}" +
    ".sb i.an{background:var(--brass,#c9c6c0)}" +
    ".sb i.pause{background:none;box-shadow:inset 0 0 0 1px var(--muted,#8a97a6)}" +
    // Langzeit, Karte Motiv-Elo: die Wertspalte braucht Platz fuer die Segmente (74 px + 34 px)
    "body .me-row,body .me-axis{grid-template-columns:minmax(90px,150px) 1fr 108px}" +
    "body .me-val .sb i{margin-left:0;font-size:0}" +
    ".v8-kpi span.sb{display:inline-flex}" +              // im Motiv-Fenster sind <span> sonst Bloecke     // die Karte gibt jedem <i> in der Wertspalte einen Abstand
    // Radar-Grossansicht: dieselben Segmente als SVG
    ".sb-svg rect{fill:var(--line,#2c343f)}.sb-svg rect.an{fill:var(--brass,#c9c6c0)}" +
    ".sb-svg rect.pause{fill:none;stroke:var(--muted,#8a97a6)}";
  document.head.appendChild(css);

  function hole() {
    if (daten && Date.now() - geholt < ALT) return Promise.resolve(daten);
    if (laeuft) return laeuft;
    laeuft = fetch("/api/sicherheit").then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { laeuft = null; if (d && d.motive) { daten = d; geholt = Date.now(); } return daten; })
      .catch(function () { laeuft = null; return daten; });
    return laeuft;
  }

  function tipp(m, max) {
    if (!m) return "Sicherheit: noch kein Puzzle dieses Motivs";
    var t = "Sicherheit " + m.segmente + " von " + max + " · " + m.n + " Versuche";
    if (m.tage != null) t += " · letztes Puzzle " + (m.tage === 0 ? "heute" : "vor " + m.tage + (m.tage === 1 ? " Tag" : " Tagen"));
    if (m.pause) t += " · " + m.pause + (m.pause === 1 ? " Segment" : " Segmente") + " durch die Pause verloren, das nächste Puzzle holt " +
      (m.pause === 1 ? "es" : "sie") + " zurück";
    return t;
  }

  function html(token) {
    if (!daten) return "";
    var m = daten.motive[token], max = daten.max || 5, s = "";
    for (var i = 0; i < max; i++) {
      var k = m && i < m.segmente ? "an" : (m && i < m.ohnePause ? "pause" : "");
      s += '<i' + (k ? ' class="' + k + '"' : "") + "></i>";
    }
    return '<span class="sb" title="' + esc(tipp(m, max)) + '">' + s + "</span>";
  }
  window.__ptSicher = { html: html, hole: hole };

  // Motiv-Tabelle: "±rd" hinter der Elo durch die Segmente ersetzen
  function tabelle() {
    var bd = document.querySelector("#v8-mtab .bd");
    if (!bd) return;
    hole().then(function (d) {
      if (!d) return;
      bd.querySelectorAll("tr.v8-trow").forEach(function (tr) {
        var rd = tr.querySelector("td:nth-child(3) .v8-rd");
        if (!rd || !tr.dataset.t) return;
        var h = document.createElement("span");
        h.innerHTML = html(tr.dataset.t);
        if (h.firstChild) rd.replaceWith(h.firstChild);
      });
    });
  }

  // ---- Langzeit: Karte "Motiv-Elo", Ansicht "Aktuell" (auch in der groesseren Ansicht) ----
  function motivElo() {
    var offen = document.querySelectorAll(".me-row[data-tok] .me-val:not([data-sb])");
    if (!offen.length) return;
    hole().then(function (d) {
      if (!d) return;
      offen.forEach(function (v) {
        if (v.dataset.sb) return;
        v.dataset.sb = "1";
        var h = document.createElement("span");
        h.innerHTML = html(v.parentNode.dataset.tok);
        if (h.firstChild) v.appendChild(h.firstChild);
      });
    });
  }

  // ---- Radar-Grossansicht: Segmente neben der Veraenderung jeder Achse ----
  var SVGNS = "http://www.w3.org/2000/svg";
  function radarGross() {
    var box = document.getElementById("radar-large"), svg = box && box.querySelector("svg");
    if (!svg || !svg.dataset.v8) return;                       // erst wenn die Beschriftung umgebaut ist
    var gs = svg.querySelectorAll("g.v8-rl[data-token]:not([data-sb])");
    if (!gs.length) return;
    hole().then(function (d) {
      if (!d || !svg.isConnected) return;
      var vb = svg.viewBox && svg.viewBox.baseVal, breit = svg.getBoundingClientRect().width;
      var k = vb && vb.width && breit ? vb.width / breit : 1;   // 1 Bildschirm-Pixel in Einheiten der Zeichnung
      var max = d.max || 5, w = 4 * k, h = 11 * k, luecke = 2 * k, ges = max * w + (max - 1) * luecke, ab = 6 * k;
      gs.forEach(function (g) {
        if (g.dataset.sb) return;
        g.dataset.sb = "1";
        var m = d.motive[g.dataset.token];
        var ts = g.querySelectorAll(":scope > text"), t = ts[ts.length - 1];   // letzte Zeile: Veraenderung, sonst der Name
        if (!t) return;
        var bb; try { bb = t.getBBox(); } catch (_) { return; }
        var x0, y0;
        if (ts.length > 1) {                                   // neben die Veraenderung, beides zusammen mittig
          var ver = (ges + ab) / 2;
          t.setAttribute("x", (Number(t.getAttribute("x")) - ver).toFixed(1));
          x0 = bb.x - ver + bb.width + ab; y0 = bb.y + (bb.height - h) / 2;
        } else {                                               // ohne Veraenderung: mittig unter den Namen
          x0 = bb.x + (bb.width - ges) / 2; y0 = bb.y + bb.height + 3 * k;
        }
        var s = document.createElementNS(SVGNS, "g");
        s.setAttribute("class", "sb-svg");
        var inner = "<title>" + esc(tipp(m, max)) + "</title>";
        for (var i = 0; i < max; i++) {
          var kl = m && i < m.segmente ? "an" : (m && i < m.ohnePause ? "pause" : "");
          inner += '<rect x="' + (x0 + i * (w + luecke)).toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + w.toFixed(1) +
            '" height="' + h.toFixed(1) + '" rx="' + k.toFixed(1) + '"' + (kl ? ' class="' + kl + '"' : "") +
            (kl === "pause" ? ' stroke-width="' + k.toFixed(1) + '"' : "") + "/>";
        }
        s.innerHTML = inner;
        g.appendChild(s);
      });
    });
  }

  // Beobachter: gezielt an den drei Stellen, mit Bremse (ein Lauf je Bild)
  function beobachte(el, fn, tief) {
    if (!el || el.dataset.sbObs) return;
    el.dataset.sbObs = "1";
    var wartet = false;
    new MutationObserver(function () {
      if (wartet) return;
      wartet = true;
      requestAnimationFrame(function () { requestAnimationFrame(function () { wartet = false; fn(); }); });
    }).observe(el, { childList: true, subtree: !!tief });
    fn();
  }
  function weitere() {
    beobachte(document.getElementById("me-card"), motivElo, true);
    beobachte(document.getElementById("radar-large"), radarGross, true);
    var big = document.getElementById("me-big");
    if (big) beobachte(big, motivElo, true);
  }
  // Motiv-Fenster und groessere Ansicht haengen direkt an <body>
  new MutationObserver(function (ms) {
    for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) {
      var n = ms[i].addedNodes[j];
      if (n.nodeType !== 1) continue;
      if (n.id === "me-big") beobachte(n, motivElo, true);
      else if (n.classList && n.classList.contains("v8-mbg")) fensterVon(n);
    }
  }).observe(document.body, { childList: true });
  function fensterVon(bg) {
    var rd = bg.querySelector(".v8-kpis .v8-rd"), tok = bg.dataset.tok || "";
    if (!rd || !tok || rd.textContent.charAt(0) !== "\u00b1") return;
    hole().then(function (d) {
      if (!d || !rd.parentNode) return;
      var h = document.createElement("span");
      h.innerHTML = html(tok);
      if (h.firstChild) rd.replaceWith(h.firstChild);
    });
  }

  function start() {
    var bd = document.querySelector("#v8-mtab .bd");
    if (!bd) return false;
    if (!bd.dataset.sbObs) {
      bd.dataset.sbObs = "1";
      // nur direkte Kinder beobachten: geschrieben wird tiefer (in die Zellen), das loest hier nichts aus
      new MutationObserver(tabelle).observe(bd, { childList: true });
    }
    tabelle();
    return true;
  }
  var versuche = 0, t = setInterval(function () {
    var a = start();
    weitere();
    var alle = a && (document.getElementById("me-card") || {}).dataset && document.getElementById("me-card").dataset.sbObs &&
      document.getElementById("radar-large") && document.getElementById("radar-large").dataset.sbObs;
    if (alle || ++versuche > 240) clearInterval(t);
  }, 500);
  // nach einem geloesten Puzzle neu holen
  if (window.PT && window.PT.onUiChange) window.PT.onUiChange(function () { if (Date.now() - geholt > ALT) tabelle(); });
})();
