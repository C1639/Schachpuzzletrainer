/* Puzzletrainer - UI-Runde 2, Paket A (2026-12-20)
 * ------------------------------------------------
 * Fest eingebaut (22.12.2026), ohne Schalter:
 *   modus   Modus-Auswahl als Auswahlfeld statt Knopfreihe (die Knoepfe bleiben im DOM und werden weiter geklickt)
 *   klein   Kleinigkeiten: "Standard" neben der Datenbank nur noch als Stern, Zahnrad mittig,
 *           Schliessen-Knopf der Einstellungen ohne Drehung, "Analyse einblenden" oben rechts statt ueber den Nachrichten
 * Nur Darstellung: keine neuen Einstellungen, nichts wird gespeichert.
 */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function addStyle(id, css) { if (document.getElementById(id)) return; var st = document.createElement("style"); st.id = id; st.textContent = css; document.head.appendChild(st); }

  // ---------------------------------------------------------------- Modus als Auswahlfeld
  function modus() {
    var tool = $(".tool-auto"); if (!tool) return false;
    var btns = [].slice.call(tool.querySelectorAll("button[data-mode]")); if (!btns.length) return false;
    if ($("#r2-mode")) return true;
    var like = $(".tool-profile select"), sel = document.createElement("select");
    sel.id = "r2-mode"; sel.className = like ? like.className : "tool-select"; sel.setAttribute("aria-label", "Modus");
    var name = function (b) {                     // Beschriftung ohne Zaehler, Zaehler in Klammern
      var txt = "", cnt = "";
      [].forEach.call(b.childNodes, function (n) { if (n.nodeType === 3) txt += n.textContent; else cnt += n.textContent; });
      txt = txt.trim() || b.textContent.trim(); cnt = cnt.trim();
      return cnt && cnt !== txt ? txt + " (" + cnt + ")" : txt;
    };
    var sync = function () {
      btns.forEach(function (b, i) { if (sel.options[i]) sel.options[i].textContent = name(b); });
      var i = btns.findIndex(function (b) { return b.classList.contains("on"); }); if (i >= 0) sel.selectedIndex = i;
    };
    btns.forEach(function (b) { var o = document.createElement("option"); o.value = b.dataset.mode; o.title = b.title || ""; sel.appendChild(o); });
    sel.addEventListener("change", function () { var b = btns[sel.selectedIndex]; if (b) b.click(); setTimeout(sync, 60); });
    btns[0].parentNode.insertBefore(sel, btns[0]);
    addStyle("r2-mode-css", ".tool-auto button[data-mode]{display:none!important}#r2-mode{min-width:150px}");
    if (window.MutationObserver) btns.forEach(function (b) { new MutationObserver(sync).observe(b, { attributes: true, attributeFilter: ["class"], childList: true, characterData: true, subtree: true }); });
    sync();
    return true;
  }

  // ---------------------------------------------------------------- Kleinigkeiten
  function klein() {
    addStyle("r2-klein-css", [
      "#settings-btn{display:grid!important;place-items:center;padding:0!important;line-height:1}",
      ".set-modal .modal-close:hover{transform:none!important}",
      "#analysis-show{top:var(--r2-top,116px)!important;bottom:auto!important}"
    ].join("\n"));
    var head = $("header.topbar");
    var place = function () { if (head) document.documentElement.style.setProperty("--r2-top", Math.round(head.getBoundingClientRect().bottom + 8) + "px"); };
    place(); window.addEventListener("resize", place);
    var star = $("#db-default"); if (!star) return false;
    var trim = function () {                      // "★ Standard" -> "★" (Bedeutung bleibt im Tooltip)
      var t = star.textContent.trim(), first = t.split(/\s+/)[0];
      if (first && first !== t && first.length <= 2) star.textContent = first;
    };
    trim();
    if (window.MutationObserver) new MutationObserver(trim).observe(star, { childList: true, characterData: true, subtree: true });
    return true;
  }

  function run(fn) { var n = 0, t = setInterval(function () { n++; if (fn() || n > 40) clearInterval(t); }, 300); }
  run(modus); run(klein);
})();
