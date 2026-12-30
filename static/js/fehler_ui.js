/*
 * Puzzletrainer - Fehlertyp, Fehlerprofil "Wo / Warum / Was tun", Coach-Text (v166)
 * ---------------------------------------------------------------------------------
 * Klassisches Skript nach app.js. Benutzt:
 *   GET /api/errors/profile, GET /api/errors/types, GET /api/coach, GET/POST /api/coach/settings
 *   Ereignis "pt:attempt" (app.js, nach jedem gespeicherten Versuch)
 *   Bruecken aus app.js: __pushMessage, __startBlock, __setSessOpt, __showCoachBoard, __busy
 * Faellt dieses Skript aus, laeuft alles andere weiter.
 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const lang = () => (window.__lang === "en" ? "en" : "de");
  const T = (s) => (window.__t ? window.__t(s) : s);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* privat */ } },
  };
  async function getJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    let d = null;
    try { d = await r.json(); } catch (_) { /* leer */ }
    if (!r.ok) throw new Error((d && (d.detail || d.message)) || "HTTP " + r.status);
    return d;
  }

  const TYPE_ORDER = ["zu_schnell", "falsche_idee", "gegenzug", "aufgegeben"];
  const TYPE_COLOR = { zu_schnell: "#e0a050", falsche_idee: "#d66", gegenzug: "#8a7ad6", aufgegeben: "#888" };

  const css = document.createElement("style");
  css.id = "ep-css";
  css.textContent =
    ".ep-box{margin:0 0 10px;font-size:12px;line-height:1.4}" +
    ".ep-spot{font-size:12px}.ep-box .ghost-btn,.ep-box button{font-size:11px}.ep-h{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:8px 0 4px}" +
    ".ep-spot{display:grid;grid-template-columns:1fr auto;gap:2px 10px;align-items:center;padding:7px 0;" +
    "border-top:1px solid color-mix(in srgb,var(--muted) 18%,transparent)}.ep-spot:first-of-type{border-top:0}" +
    ".ep-spot b{font-weight:600}.ep-why{grid-column:1/2;font-size:12px;color:var(--muted)}" +
    ".ep-acts{grid-column:2/3;grid-row:1/3;display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}" +
    ".ep-num{font-family:'JetBrains Mono',monospace;font-size:12px}.ep-low{color:var(--bad)}" +
    ".ep-types{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:4px 0 3px;background:color-mix(in srgb,var(--muted) 15%,transparent)}" +
    ".ep-types i{display:block;height:100%}.ep-leg{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:11px;color:var(--muted)}" +
    ".ep-leg i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px;vertical-align:middle}" +
    ".ep-ex{font-size:11.5px;color:var(--muted);grid-column:1/2}.ep-empty{font-size:12px;color:var(--muted)}" +
    "#ep-raw>summary{cursor:pointer;font-size:12px;color:var(--muted);margin:12px 0 6px}" +
    "#ep-full{padding:4px 2px 0}.coach-show{margin-left:6px}" +
    ".cs-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0;font-size:13px}" +
    "#cs-box{font-size:13px}#cs-box .gen-hint{font-size:12px}.msg .coach-show{font-size:inherit;padding:0 2px}" +
    ".cs-row input,.cs-row select{padding:4px 8px;border-radius:6px;border:1px solid color-mix(in srgb,var(--muted) 35%,transparent);background:transparent;color:inherit}" +
    ".cs-row input[type=text],.cs-row input[type=password]{min-width:160px}";
  document.head.appendChild(css);

  // ------------------------------------------------------------ Fehlerprofil
  let lastProfile = null;

  function typesBar(types, labels) {
    const total = TYPE_ORDER.reduce((a, k) => a + (types[k] || 0), 0);
    if (!total) return "";
    return '<div class="ep-types" title="' + esc(T("Fehlertypen")) + '">' +
      TYPE_ORDER.map((k) => (types[k] ? '<i style="width:' + (100 * types[k] / total).toFixed(1) +
        "%;background:" + TYPE_COLOR[k] + '" title="' + esc(labels[k] || k) + ": " + types[k] + '"></i>' : "")).join("") +
      '</div><div class="ep-leg">' + TYPE_ORDER.filter((k) => types[k]).map((k) =>
        '<span><i style="background:' + TYPE_COLOR[k] + '"></i>' + esc(labels[k] || k) + " " +
        Math.round(100 * types[k] / total) + " %</span>").join("") + "</div>";
  }

  function actionsFor(spot) {
    const a = ['<button type="button" class="ghost-btn small" data-ep-block="' + esc(spot.token) +
      '" title="' + esc(T("10 Puzzles am Stück aus diesem Motiv, um deine Motiv-Elo herum")) + '">' + T("Üben") + "</button>"];
    if (spot.mainType === "zu_schnell") {
      a.push('<button type="button" class="ghost-btn small" data-ep-think="5" title="' +
        esc(T("Brett die ersten 5 Sekunden sperren")) + '">' + T("Erst denken") + "</button>");
    } else if (spot.mainType === "gegenzug") {
      a.push('<button type="button" class="ghost-btn small" data-ep-mini="line" title="' +
        esc(T("Ganze Varianten im Kopf rechnen")) + '">' + T("Variante ansagen") + "</button>");
    }
    return a.join("");
  }

  function spotHtml(s, full) {
    const pct = (x) => Math.round(x * 100) + " %";
    const why = s.mainTypeLabel ? T("meist") + ": <b>" + esc(T(s.mainTypeLabel)) + "</b>" : T("Fehlertyp unbekannt");
    let ex = "";
    if (full && s.examples && s.examples.length) {
      ex = '<div class="ep-ex">' + T("Zuletzt falsch") + ": " + s.examples.map((e) =>
        esc(e.rating) + ' <button class="redo-btn" type="button" data-redo="' + esc(e.puzzleId) +
        '" title="' + esc(T("Nochmal spielen (zählt als Wiederholung)")) + '">↻</button>').join(" · ") + "</div>";
    }
    let fpb = false;   // Vorschau "fpband": Vergleich mit allen Motiven im selben Band
    try { fpb = localStorage.getItem("ui.vorschau.fpband") === "1"; } catch (_) { /* privat */ }
    return '<div class="ep-spot"><div><b>' + esc(T(s.label)) + '</b> <span class="ep-num">' + s.band + "–" + s.bandTo +
      '</span> · <span class="ep-num ep-low">' + pct(s.accuracy) + '</span> <span class="ep-num">(' + (fpb && s.bandAccuracy != null ? T("alle Motive dort") + " " + pct(s.bandAccuracy)
        : T("sonst") + " " + pct(s.motifAccuracy)) + ", " + s.n + "×)</span></div>" +
      '<div class="ep-acts">' + actionsFor(s) + "</div>" +
      '<div class="ep-why">' + why + "</div>" + ex + "</div>";
  }

  function profileHtml(p, full) {
    if (!p || !p.n) return '<p class="ep-empty">' + T("Noch keine Versuche im Zeitraum.") + "</p>";
    const labels = p.labels || {};
    let h = '<div class="ep-h">' + T("Wo verliere ich Punkte?") + "</div>";
    h += p.spots && p.spots.length ? p.spots.map((s) => spotHtml(s, full)).join("")
      : '<p class="ep-empty">' + T("Kein klarer Einbruch – entweder zu wenig Daten je Motiv oder alles im Rahmen.") + "</p>";
    if (full && p.more) h += '<p class="ep-empty">' + T("Weitere Stellen") + ": " + p.more + "</p>";
    const bar = typesBar(p.types || {}, labels);
    if (bar) h += '<div class="ep-h">' + T("Warum? Deine Fehlertypen") + " (" + (p.days || T("gesamt")) + (p.days ? " T" : "") + ")</div>" + bar;
    return h;
  }

  async function loadProfile(target, full) {
    const box = $(target);
    if (!box) return;
    try {
      const p = await getJson("/api/errors/profile?days=" + (full ? 180 : 90) + "&top=" + (full ? 6 : 3));
      if (!full) lastProfile = p;
      box.innerHTML = profileHtml(p, full);
    } catch (err) {
      box.innerHTML = '<p class="ep-empty">' + esc(err.message) + "</p>";
    }
  }

  function mountTeaser() {
    const sec = $("sec-pattern");
    if (!sec || $("ep-box")) return;
    const box = document.createElement("div");
    box.id = "ep-box"; box.className = "ep-box";
    sec.insertBefore(box, sec.firstChild);
    let loaded = false;
    const load = () => { loaded = true; loadProfile("ep-box", false); };
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) load(); }).observe(box);
    } else load();
    let t = null;
    const later = () => { if (!loaded) return; clearTimeout(t); t = setTimeout(load, 1500); };
    window.addEventListener("pt:attempt", later);
    window.addEventListener("pt:generated", later);
  }

  // Vollansicht: oben "Wo / Warum / Was tun", darunter die alte Ansicht als "Rohdaten"
  function mountFull() {
    const ov = $("detail-overlay");
    const body = $("detail-body");
    if (!ov || !body) return;
    let fullEl = null, rawEl = null;
    const wrap = () => {
      if (body.children.length === 2 && body.children[0] === fullEl && body.children[1] === rawEl) return;
      if (!fullEl) { fullEl = document.createElement("div"); fullEl.id = "ep-full"; }
      if (!rawEl) {
        rawEl = document.createElement("details");
        rawEl.id = "ep-raw";
        rawEl.open = store.get("epRawOpen", "0") === "1";
        rawEl.innerHTML = "<summary>" + esc(T("Rohdaten: Kreuztabelle und alle Fehler")) + "</summary>";
        rawEl.addEventListener("toggle", () => store.set("epRawOpen", rawEl.open ? "1" : "0"));
      }
      const rest = [...body.childNodes].filter((n) => n !== fullEl && n !== rawEl);
      if (rest.length) {
        [...rawEl.childNodes].forEach((n) => { if (n.nodeName !== "SUMMARY") n.remove(); });
        rest.forEach((n) => rawEl.appendChild(n));
      }
      body.appendChild(fullEl);
      body.appendChild(rawEl);
    };
    new MutationObserver(() => wrap()).observe(body, { childList: true });
    new MutationObserver(() => {
      if (!ov.hidden) { wrap(); loadProfile("ep-full", true); }   // fullEl haengt jetzt im DOM
    }).observe(ov, { attributes: true, attributeFilter: ["hidden"] });
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ep-block],[data-ep-think],[data-ep-mini],[data-coach-show]");
    if (!b) return;
    if (b.dataset.epBlock) { window.__startBlock && window.__startBlock(b.dataset.epBlock, 10); return; }
    if (b.dataset.epThink) {
      window.__setSessOpt && window.__setSessOpt("thinkFirst", b.dataset.epThink);
      b.disabled = true; b.textContent = T("Erst denken") + " ✓";
      return;
    }
    if (b.dataset.epMini) {
      document.querySelectorAll(".overlay").forEach((o) => { o.hidden = true; });
      document.body.classList.remove("modal-open");
      if (window.__miniStart) window.__miniStart(b.dataset.epMini);
      return;
    }
    if (b.dataset.coachShow) {
      const c = coachCache[b.dataset.coachShow];
      if (c && window.__showCoachBoard && !window.__showCoachBoard(c.fen, c.orientation, c.shapes)) {
        b.disabled = true;
      }
    }
  });

  // ------------------------------------------------------------ Coach-Text
  const coachCache = {};
  window.addEventListener("pt:attempt", async (e) => {
    const d = e.detail || {};
    if (d.correct || !d.attemptId || d.kind === "test" || d.kind === "exam") return;
    if (store.get("coach:on", "1") === "0") return;
    if (window.__busy && window.__busy()) return;
    let c;
    try { c = await getJson("/api/coach?attempt_id=" + d.attemptId + "&lang=" + lang()); } catch (_) { return; }
    if (!c || !c.text) return;
    coachCache[d.attemptId] = c;
    const label = c.errorLabel ? " <span class=\"ep-num\">(" + esc(T(c.errorLabel)) + ")</span>" : "";
    const btn = c.fen && c.shapes && c.shapes.length
      ? ' <button type="button" class="link-btn coach-show" data-coach-show="' + d.attemptId + '">' + T("Stellung zeigen") + "</button>" : "";
    if (window.__pushMessage) window.__pushMessage("<b>Coach:</b> " + esc(c.text) + label + btn, "info", "help");
  });

  // ------------------------------------------------------------ Einstellungen: Coach
  function mountSettings() {
    const ov = $("settings-overlay");
    const modal = ov && ov.querySelector(".modal");
    if (!modal || $("cs-box")) return;
    modal.insertAdjacentHTML("beforeend",
      '<label class="field-label">' + T("Coach-Text nach Fehlern") + '</label><div id="cs-box">' +
      // v172: Schalter-Zeile wie im restlichen Einstellungsfenster (vorher groessere Schrift)
      '<label class="set-row"><span class="set-row-text"><b>' + T("Erklärung nach einem Fehlversuch zeigen") + "</b><small>" +
      T("Richtiger Zug, Widerlegung deines Zugs und Pfeile") + '</small></span><input type="checkbox" class="set-switch" id="cs-on"' +
      (store.get("coach:on", "1") === "1" ? " checked" : "") + "></label>" +
      '<div class="cs-row"><select id="cs-prov"><option value="off">' + T("Nur Regeln (ohne KI)") + "</option>" +
      '<option value="ollama">' + T("Ollama lokal") + '</option><option value="anthropic">' + T("Anthropic-API") + "</option></select>" +
      '<input type="text" id="cs-model" placeholder="' + esc(T("Modell (leer = Standard)")) + '">' +
      '<input type="text" id="cs-url" placeholder="http://127.0.0.1:11434">' +
      '<input type="password" id="cs-key" autocomplete="off" placeholder="' + esc(T("API-Schlüssel")) + '">' +
      '<button type="button" class="ghost-btn small" id="cs-save">' + T("Speichern") + "</button>" +
      '<span class="gen-hint" id="cs-msg"></span></div>' +
      '<p class="gen-hint">' + T("Die KI formuliert nur die Fakten aus der Stellung um. Ohne Zugang bleibt der Regeltext.") + "</p></div>");
    const sync = () => {
      const p = $("cs-prov").value;
      $("cs-url").hidden = p !== "ollama";
      $("cs-key").hidden = p !== "anthropic";
      $("cs-model").hidden = p === "off";
    };
    $("cs-prov").addEventListener("change", sync);
    $("cs-on").addEventListener("change", (e) => store.set("coach:on", e.target.checked ? "1" : "0"));
    $("cs-save").addEventListener("click", async () => {
      const body = { provider: $("cs-prov").value, model: $("cs-model").value, url: $("cs-url").value };
      if ($("cs-key").value) body.key = $("cs-key").value;
      try {
        const r = await fetch("/api/coach/settings", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body) });
        const d = await r.json();
        $("cs-key").value = "";
        $("cs-key").placeholder = d.hasKey ? T("Schlüssel gespeichert") : T("API-Schlüssel");
        $("cs-msg").textContent = T("Gespeichert");
      } catch (err) { $("cs-msg").textContent = String(err.message || err); }
    });
    new MutationObserver(async () => {
      if (ov.hidden) return;
      try {
        const s = await getJson("/api/coach/settings");
        $("cs-prov").value = s.provider || "off";
        $("cs-model").value = s.model || "";
        $("cs-url").value = s.url || "";
        $("cs-key").placeholder = s.hasKey ? T("Schlüssel gespeichert") : T("API-Schlüssel");
        $("cs-msg").textContent = "";
        sync();
      } catch (_) { /* Server alt */ }
    }).observe(ov, { attributes: true, attributeFilter: ["hidden"] });
    sync();
  }

  function init() { mountTeaser(); mountFull(); mountSettings(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
