/* UI-Runde 20.12.2026, Paket C, Fassung 2 (fest eingebaut am 22.12.2026, ohne Schalter)
 *
 *   gen1      "Partien analysieren" als breiter Dialog: Quelle, Analyse und Erweitert stehen
 *             nebeneinander auf einer Seite, ohne Reiter. Dazu der Knopf "Stockfish
 *             aktualisieren" beim Stockfish-Pfad: fragt erst nach, laedt auf "Jetzt laden"
 *             die neueste Version von den offiziellen GitHub-Releases (Backend-Paket
 *             apply_backend1.py noetig). Baut auf dem Schalter "gen" auf; ist der aus,
 *             werden die zwei alten Spalten nur auf drei verteilt.
 *
 * Fassung 2: ohne MutationObserver. Die erste Fassung hat den Dialog beobachtet und dabei
 * selbst wieder eine Aenderung ausgeloest (classList.add meldet auch ohne neue Klasse eine
 * Aenderung) - das lief endlos und hat die Seite eingefroren. Jetzt haengen alle Stile an
 * einer Klasse am <html>, und der Knopf wird nur nach einem Klick nachgesehen.
 */
(function () {
  "use strict";
  if (window.__uiRunde4) return;
  window.__uiRunde4 = true;
  var root = document.documentElement, G = "html.r4-gen-on #gen-overlay .modal";

  var css = document.createElement("style");
  css.textContent = [
    G + "{width:min(1340px,96vw)!important;max-width:min(1340px,96vw)!important}",
    G + " .uiv-gen-tabs{display:none!important}",
    G + " .uiv-gen-body{display:grid!important;grid-template-columns:minmax(0,1.15fr) minmax(0,1.15fr) minmax(0,0.9fr);gap:0 30px;align-items:start}",
    G + " .uiv-gen-pane," + G + " .uiv-gen-pane[hidden]{display:block!important;min-width:0}",
    G + " .uiv-gen-pane+.uiv-gen-pane{border-left:1px solid var(--line,#2c343f);padding-left:30px}",
    G + " .uiv-gen-pane::before{display:block;margin:0 0 10px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--brass,#e0a458)}",
    G + " .uiv-gen-pane:nth-child(1)::before{content:'Quelle'}",
    G + " .uiv-gen-pane:nth-child(2)::before{content:'Analyse'}",
    G + " .uiv-gen-pane:nth-child(3)::before{content:'Erweitert'}",
    G + " .uiv-gen-pane>.uiv-col+.uiv-col{margin-top:12px}",
    G + ":not(.uiv-gen) .gen-cols{display:block!important;column-count:3;column-gap:30px}",
    G + ":not(.uiv-gen) .gen-col{display:contents}",
    G + ":not(.uiv-gen) .gen-col>*{break-inside:avoid}",
    "@media (max-width:1100px){" + G + " .uiv-gen-body{grid-template-columns:1fr 1fr}" + G + " .uiv-gen-pane:nth-child(3){grid-column:1/-1;border-left:0;padding-left:0}" + G + ":not(.uiv-gen) .gen-cols{column-count:2}}",
    ".r4-sf{margin-top:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
    ".r4-sf button{height:28px;padding:0 12px;font:inherit;font-size:12px;border:1px solid var(--line,#2c343f);background:transparent;color:var(--text,#e6ebf0);border-radius:6px;cursor:pointer}",
    ".r4-sf button:hover{border-color:var(--brass,#e0a458)}",
    ".r4-sf button[disabled]{opacity:.5;cursor:default}",
    ".r4-sf button[hidden]{display:none}",
    ".r4-sf span{flex:1 1 100%}",
    ".r4-sf span{font-size:11.5px;color:var(--muted,#8a97a6)}"
  ].join("\n");
  document.head.appendChild(css);
  root.classList.add("r4-gen-on");

  // Knopf beim Stockfish-Pfad: einmal einsetzen, sobald der Dialog offen ist.
  // Ablauf: "Stockfish aktualisieren" fragt nur nach (GET /api/engine/update/check) und zeigt
  // installierte und neueste Version. Erst "Jetzt laden" startet das Herunterladen.
  function getJ(u, opt) {
    return fetch(u, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(r.status === 404 ? "Im Backend fehlt der Endpunkt. Bitte apply_backend1.py einspielen und den Server neu starten." : (j && j.detail) || ("Fehler " + r.status)); throw e; }
        return j;
      });
    });
  }
  function datum(iso) { var d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString("de-DE") : ""; }
  function mb(n) { return n ? " (" + Math.round(n / 1048576) + " MB)" : ""; }
  function sfButton() {
    var ov = document.getElementById("gen-overlay"), m = ov && ov.querySelector(".modal");
    if (!m || m.querySelector(".r4-sf") || !m.getBoundingClientRect().height) return;
    var inputs = m.querySelectorAll("input[type=text]"), path = null;
    for (var k = 0; k < inputs.length; k++) { if (/stockfish/i.test(inputs[k].value + " " + inputs[k].id + " " + inputs[k].placeholder)) { path = inputs[k]; break; } }
    var host = path && (path.closest(".uiv-g") || path.parentElement);
    if (!host) return;
    var box = document.createElement("div");
    box.className = "r4-sf";
    box.innerHTML = '<button type="button" data-r4="check">Stockfish aktualisieren</button><button type="button" data-r4="load" hidden>Jetzt laden</button><span></span>';
    var bCheck = box.querySelector('[data-r4="check"]'), bLoad = box.querySelector('[data-r4="load"]'), out = box.querySelector("span");
    var say = function (t) { out.textContent = t; };
    var busy = function (on) { bCheck.disabled = on; bLoad.disabled = on; };
    bCheck.addEventListener("click", function () {
      busy(true); bLoad.hidden = true; say("Frage GitHub …");
      getJ("/api/engine/update/check").then(function (c) {
        var cur = (c.current && c.current.name) || "unbekannt", L = c.latest;
        if (!L) { say("Installiert: " + cur + ". Für die Bauart " + c.variant + " gibt es bei GitHub keine Datei."); return; }
        var art = L.prerelease ? "Entwicklungsstand" : "feste Version";
        if (c.upToDate) { say("Schon aktuell: " + cur + " (" + art + " vom " + datum(L.published) + ")."); return; }
        say("Installiert: " + cur + ". Neueste: " + L.name + " vom " + datum(L.published) + ", " + art +
          (L.prerelease && c.stable ? "; letzte feste Version: " + c.stable.name : "") + ". Quelle: offizielle GitHub-Releases.");
        bLoad.textContent = "Jetzt laden" + mb(L.size); bLoad.hidden = false;
      }).catch(function (e) { say(e.message); }).then(function () { busy(false); });
    });
    bLoad.addEventListener("click", function () {
      busy(true); say("Starte …");
      var poll = function () {
        getJ("/api/engine/update/status").then(function (s) {
          if (s.running) {
            say(s.phase + (s.total ? " " + Math.round(100 * s.done / s.total) + " %" : ""));
            setTimeout(poll, 700); return;
          }
          busy(false);
          if (s.error) { say("Nicht aktualisiert: " + s.error + " Die bisherige Engine bleibt eingestellt."); return; }
          var r = s.result || {};
          bLoad.hidden = true;
          say("Fertig: " + (r.new && r.new.name) + " ist eingestellt. Die alte Datei bleibt liegen (" + (r.old && r.old.path) + "). Prüfsumme: " + r.checksum + ".");
          if (r.new && r.new.path && path) {      // Feld im Dialog mitziehen, sonst stellt der naechste Lauf zurueck
            path.value = r.new.path;
            path.dispatchEvent(new Event("input", { bubbles: true }));
            path.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }).catch(function (e) { busy(false); say(e.message); });
      };
      getJ("/api/engine/update", { method: "POST" }).then(function () { setTimeout(poll, 400); })
        .catch(function (e) { busy(false); say(e.message); });
    });
    host.appendChild(box);
  }
  document.addEventListener("click", function () { setTimeout(sfButton, 150); setTimeout(sfButton, 600); });
})();
