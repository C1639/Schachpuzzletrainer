/*
 * Puzzletrainer – gemeinsamer Unterbau (Code-Pruefung 2026-12-19)
 *
 * Wird als ERSTES Skript geladen (index.html, vor i18n.js). Stellt bereit:
 *   B2  Profil-Speicher: Lernstaende im Browser gelten je Profil (localStorage-Schluessel
 *       aus PROFILE_KEYS bekommen intern "pt@<profil>:" vorangestellt).
 *   B1  Abruf-Buendelung: gleiche GET-Anfragen an /api/ laufen nur einmal; ausgewaehlte
 *       Adressen werden kurz (CACHE_MS) gemerkt. Jede schreibende Anfrage leert den Speicher.
 *   B3  PT.onUiChange(fn): statt setInterval-Abfragen. Laeuft nach Klicks, Eingaben,
 *       Tastendruck, Groessenaenderung, geladenen Daten und nach jedem Puzzle.
 *   B6  PT.alert / PT.confirm / PT.prompt: eigene Fenster statt der Systemdialoge.
 *   C3  api(url, opts, timeoutMs): EIN gemeinsamer Helfer fuer alle Module.
 *   A1  PT.sendAttempt(body): Versuch mit Kennung (clientId) und Profil senden; klappt es
 *       nicht, bleibt er in einer Warteschlange und wird spaeter nachgeschickt.
 *   D   Beschriftungen fuer Eingabefelder ohne Label (Bildschirmleser).
 *   B4  Chessground legt den Filter "cg-filter-blur" doppelt an - der zweite wird entfernt.
 *
 * Reines Skript ohne Abhaengigkeiten. Bei Fehlern hier faellt alles auf das alte
 * Verhalten zurueck (Speicher, fetch und Dialoge bleiben benutzbar).
 */
(function () {
  "use strict";
  if (window.PT && window.PT.core) return;
  const PT = (window.PT = window.PT || {});
  PT.core = 1;

  // ================================================================ B2 Profil-Speicher
  // Nur Lernstaende/Fortschritt. Einstellungen (Ton, Figuren, Layout) bleiben gemeinsam.
  const PROFILE_KEYS = ["miniBest", "miniSeen", "miniLadder", "mixLast", "calcTypeStats",
                        "openingLearn", "openingLearn_migriert"];
  const PROFILE_KEY = "pt.profile";          // zuletzt aktives Profil (ohne Praefix)
  const MIGRATED = "pt.profileMigrated";      // alte, profilfreie Werte einmalig uebernommen
  const S = Storage.prototype;
  const nGet = S.getItem, nSet = S.setItem, nRemove = S.removeItem;
  let ls = null;
  try { ls = window.localStorage; } catch (_) { ls = null; }   // privat/gesperrt
  const rawGet = (k) => { try { return ls ? nGet.call(ls, k) : null; } catch (_) { return null; } };
  const rawSet = (k, v) => { try { if (ls) nSet.call(ls, k, v); } catch (_) { /* voll/privat */ } };
  const rawRemove = (k) => { try { if (ls) nRemove.call(ls, k); } catch (_) { /* privat */ } };
  let profile = rawGet(PROFILE_KEY) || "";
  const scoped = (k) => (profile ? "pt@" + profile + ":" + k : k);
  const isProfileKey = (k) => PROFILE_KEYS.indexOf(k) >= 0;

  function migrate() {
    if (!profile || rawGet(MIGRATED)) return;
    PROFILE_KEYS.forEach((k) => {
      const v = rawGet(k);
      if (v !== null && rawGet(scoped(k)) === null) rawSet(scoped(k), v);
      rawRemove(k);
    });
    rawSet(MIGRATED, profile);
  }
  if (ls) {
    migrate();
    S.getItem = function (k) {
      return nGet.call(this, this === ls && isProfileKey(String(k)) ? scoped(String(k)) : k);
    };
    S.setItem = function (k, v) {
      return nSet.call(this, this === ls && isProfileKey(String(k)) ? scoped(String(k)) : k, v);
    };
    S.removeItem = function (k) {
      return nRemove.call(this, this === ls && isProfileKey(String(k)) ? scoped(String(k)) : k);
    };
  }
  PT.profile = () => profile;
  PT.setProfile = function (name) {          // vor location.reload() beim Profilwechsel
    profile = String(name || "");
    rawSet(PROFILE_KEY, profile);
    migrate();
  };
  PT.profileKeys = PROFILE_KEYS.slice();

  // ================================================================ B3 Ereignis-Takt
  const subs = [];
  let planned = false, lateA = 0, lateB = 0;
  function runSubs() {
    planned = false;
    for (const fn of subs.slice()) {
      try { fn(); } catch (e) { console.warn("[PT.onUiChange]", e); }
    }
  }
  function uiChanged() {
    if (!planned) { planned = true; requestAnimationFrame(runSubs); }
    clearTimeout(lateA); clearTimeout(lateB);
    lateA = setTimeout(runSubs, 250);         // spaete Renderer (await-Ketten, Animationen)
    lateB = setTimeout(runSubs, 900);
  }
  PT.onUiChange = function (fn) {
    if (typeof fn !== "function") return;
    subs.push(fn);
    uiChanged();
  };
  PT.uiChanged = uiChanged;
  ["click", "change", "input", "keyup"].forEach((t) =>
    document.addEventListener(t, uiChanged, { capture: true, passive: true }));
  window.addEventListener("resize", uiChanged, { passive: true });
  window.addEventListener("pt:attempt", uiChanged);

  // ================================================================ B1 Abruf-Buendelung
  const CACHE_MS = 1500;
  // kurz merken: Daten, die beim Start und nach jedem Puzzle mehrfach geholt werden
  const CACHEABLE = /^\/api\/(levels|today|profiles|activity|utm\/report|ranks|themes|stats|radar|history|mistakes|review\/summary|detail|tags|collections|emotes|speed-norm|rec-range|mastery|partie-motive\/offen)(\?|$)/;
  // nie buendeln: Zufall und laufende Statusabfragen
  const NO_SHARE = /\/(next|quiz|status)(\?|$)|\/generate\//;
  const nFetch = window.fetch ? window.fetch.bind(window) : null;
  const inflight = new Map(), cache = new Map();
  const apiPath = (u) => {
    if (typeof u !== "string") return "";
    if (u.indexOf(location.origin) === 0) u = u.slice(location.origin.length);
    return u.indexOf("/api/") === 0 ? u : "";
  };
  if (nFetch) {
    window.fetch = function (input, init) {
      const url = apiPath(typeof input === "string" ? input : (input && input.href) || "");
      const method = String((init && init.method) || "GET").toUpperCase();
      if (!url) return nFetch(input, init);
      if (method !== "GET") {
        cache.clear();                       // Daten aendern sich
        return nFetch(input, init).then((r) => { cache.clear(); uiChanged(); return r; });
      }
      if ((init && init.signal) || NO_SHARE.test(url)) {
        return nFetch(input, init).then((r) => { uiChanged(); return r; });
      }
      const now = Date.now();
      const hit = cache.get(url);
      if (hit && now - hit.t < CACHE_MS) return Promise.resolve(hit.res.clone());
      let p = inflight.get(url);
      if (!p) {
        p = nFetch(input, init).then((r) => {
          inflight.delete(url);
          if (r.ok && CACHEABLE.test(url)) {
            cache.set(url, { t: Date.now(), res: r });
            cache.forEach((v, k) => { if (Date.now() - v.t > CACHE_MS) cache.delete(k); });
          }
          uiChanged();
          return r;
        }, (e) => { inflight.delete(url); throw e; });
        inflight.set(url, p);
      }
      return p.then((r) => r.clone());
    };
  }
  PT.clearApiCache = () => cache.clear();

  // ================================================================ C3 gemeinsamer api()
  function errText(data, status) {
    const d = data && (data.detail != null ? data.detail : data.message);
    if (typeof d === "string" && d) return d;
    if (Array.isArray(d)) {
      return d.map((x) => (x && (x.msg || x.message))
        ? (x.loc ? x.loc.slice(-1)[0] + ": " : "") + (x.msg || x.message) : String(x)).join("; ");
    }
    return "HTTP " + status;
  }
  PT.errText = errText;
  /**
   * JSON-Anfrage mit Zeitlimit und Statuspruefung. Wirft Error(detail) bei HTTP-Fehler,
   * Error("Zeitüberschreitung …") nach timeoutMs (Standard 30 s).
   */
  async function api(url, opts, timeoutMs) {
    const o = Object.assign({}, opts || {});
    const method = String(o.method || "GET").toUpperCase();
    if (method === "GET" && !o.cache) o.cache = "no-store";
    let ctrl = null, timer = 0;
    if (!o.signal && typeof AbortController === "function") {
      ctrl = new AbortController();
      o.signal = ctrl.signal;
      timer = setTimeout(() => ctrl.abort(), timeoutMs || 30000);
    }
    let res;
    try {
      res = await fetch(url, o);
    } catch (err) {
      clearTimeout(timer);
      throw new Error(err && err.name === "AbortError"
        ? "Zeitüberschreitung – Backend antwortet nicht." : (err && err.message) || String(err));
    }
    clearTimeout(timer);
    let data = null;
    try { data = await res.json(); } catch (_) { /* leerer Koerper */ }
    if (!res.ok) {
      const e = new Error(errText(data, res.status));
      e.status = res.status;
      e.data = data;
      throw e;
    }
    return data;
  }
  window.api = api;                          // global: drills_ui, rep_ui, minigames, games_ui ...
  PT.api = api;
  PT.postJSON = (url, body, timeoutMs) => api(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}) }, timeoutMs);
  PT.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ================================================================ B6 eigene Dialoge
  function dialog(kind, text, def) {
    return new Promise((resolve) => {
      const ov = document.createElement("div");
      ov.className = "overlay pt-dialog";
      ov.setAttribute("role", kind === "alert" ? "alertdialog" : "dialog");
      ov.setAttribute("aria-modal", "true");
      const box = document.createElement("div");
      box.className = "modal";
      box.style.maxWidth = "420px";
      const p = document.createElement("p");
      p.className = "modal-note";
      p.style.whiteSpace = "pre-line";
      p.textContent = String(text == null ? "" : text);
      p.id = "pt-dlg-text-" + Date.now();
      ov.setAttribute("aria-labelledby", p.id);
      box.appendChild(p);
      let input = null;
      if (kind === "prompt") {
        input = document.createElement("input");
        input.type = "text";
        input.className = "select";
        input.value = def == null ? "" : String(def);
        input.setAttribute("aria-label", String(text || "Eingabe"));
        input.style.width = "100%";
        box.appendChild(input);
      }
      const row = document.createElement("div");
      row.className = "modal-actions";
      row.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:14px";
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "primary-btn";
      ok.style.cssText = "margin:0;width:auto";
      ok.textContent = "OK";
      let cancel = null;
      if (kind !== "alert") {
        cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "ghost-btn";
        cancel.textContent = "Abbrechen";
        row.appendChild(cancel);
      }
      row.appendChild(ok);
      box.appendChild(row);
      ov.appendChild(box);
      ov.style.zIndex = "13000";
      const prev = document.activeElement;
      const done = (val) => {
        document.removeEventListener("keydown", onKey, true);
        ov.remove();
        try { if (prev && prev.focus) prev.focus(); } catch (_) { /* weg */ }
        resolve(val);
      };
      const yes = () => done(kind === "prompt" ? input.value : (kind === "confirm" ? true : undefined));
      const no = () => done(kind === "prompt" ? null : (kind === "confirm" ? false : undefined));
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); no(); }
        else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); yes(); }
      };
      ok.addEventListener("click", yes);
      if (cancel) cancel.addEventListener("click", no);
      ov.addEventListener("click", (e) => { if (e.target === ov) no(); });
      document.addEventListener("keydown", onKey, true);
      document.body.appendChild(ov);
      setTimeout(() => (input || ok).focus(), 0);
    });
  }
  PT.alert = (t) => dialog("alert", t);
  PT.confirm = (t) => dialog("confirm", t);
  PT.prompt = (t, d) => dialog("prompt", t, d);

  PT.toast = function (text, kind) {
    const host = document.getElementById("toast-host");
    if (!host) return;
    const t = document.createElement("div");
    t.className = "toast" + (kind ? " toast-" + kind : "");
    t.textContent = String(text);
    host.appendChild(t);
    requestAnimationFrame(() => t.classList.add("show"));
    setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 4200);
  };

  // ================================================================ A1 Versuche sicher senden
  const QUEUE_KEY = "pt.attemptQueue";
  const readQ = () => { try { return JSON.parse(rawGet(QUEUE_KEY) || "[]") || []; } catch (_) { return []; } };
  const writeQ = (q) => { if (q.length) rawSet(QUEUE_KEY, JSON.stringify(q.slice(-200))); else rawRemove(QUEUE_KEY); };
  const newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID()
    : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10));
  let flushing = null;

  async function postAttempt(body) {
    const r = await (nFetch || fetch)("/api/attempt", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    cache.clear();
    let data = null;
    try { data = await r.json(); } catch (_) { /* leer */ }
    if (!r.ok) {
      const e = new Error(errText(data, r.status));
      e.status = r.status;
      throw e;
    }
    return data;
  }
  // Nur Netzfehler und Serverfehler (5xx) werden nachgeschickt; 4xx sind endgueltig
  // (Ausnahme 409: anderes Profil aktiv - der Versuch wartet, bis sein Profil wieder aktiv ist).
  const retryable = (e) => !e.status || e.status >= 500 || e.status === 409;

  async function flushQueue() {
    if (flushing) return flushing;
    flushing = (async () => {
      const done = new Set();                 // gesendet oder endgueltig abgelehnt
      let sent = 0;
      for (const item of readQ()) {
        if (item.profile && profile && item.profile !== profile) continue;   // wartet auf sein Profil
        try { await postAttempt(item); done.add(item.clientId); sent += 1; }
        catch (e) {
          if (!retryable(e)) { done.add(item.clientId); console.warn("[attempt] verworfen:", e.message, item.puzzle_id); }
          else if (!e.status || e.status >= 500) break;                       // Server weg: spaeter
        }
      }
      writeQ(readQ().filter((x) => !done.has(x.clientId)));   // neu Hinzugekommenes bleibt
      if (sent) {
        PT.toast(sent === 1 ? "1 gespeicherter Versuch nachgetragen." : sent + " Versuche nachgetragen.", "good");
        uiChanged();
      }
      return sent;
    })().finally(() => { flushing = null; });
    return flushing;
  }

  PT.pendingAttempts = () => readQ().length;
  PT.flushAttempts = flushQueue;
  /**
   * Versuch senden. Liefert die Serverantwort oder null, wenn er in der Warteschlange
   * gelandet ist (dann erscheint eine Meldung). Gleiche clientId = keine Doppelwertung.
   */
  PT.sendAttempt = async function (body) {
    const item = Object.assign({}, body, { clientId: (body && body.clientId) || newId(),
                                           profile: (body && body.profile) || profile || "" });
    if (readQ().length) await flushQueue();
    try {
      const res = await postAttempt(item);
      if (readQ().length) flushQueue();
      return res;
    } catch (e) {
      if (!retryable(e)) { console.warn("[attempt] abgelehnt:", e.message); throw e; }
      writeQ(readQ().concat([item]));
      console.warn("[attempt] nicht gespeichert, wartet:", e.message || e);
      PT.toast("Versuch nicht gespeichert – wird nachgetragen, sobald der Server antwortet.", "bad");
      return null;
    }
  };
  window.addEventListener("online", () => { if (readQ().length) flushQueue(); });

  // Profil beim Start pruefen: stimmt das gemerkte Profil nicht (anderer Browser-Tab,
  // Wechsel per Werkzeug), einmal neu laden - sonst wuerden Lernstaende falsch zugeordnet.
  PT.profileReady = (async () => {
    let d = null;
    try {                                    // ohne Zeitlimit-Signal: teilt den Abruf mit app.js (B1)
      const r = await fetch("/api/profiles");
      if (!r.ok) return profile;
      d = await r.json();
    } catch (_) { return profile; }
    const active = (d && d.active) || "";
    if (active && active !== profile) {
      // Erster Start nach dem Einspielen: die Module haben die alten Werte gelesen, die
      // gerade in genau dieses Profil uebernommen werden - kein Neuladen noetig.
      const first = !profile;
      PT.setProfile(active);
      let again = false;
      try { again = sessionStorage.getItem("pt.profileReload") === active; } catch (_) { /* */ }
      if (!first && !again) {
        try { sessionStorage.setItem("pt.profileReload", active); } catch (_) { /* */ }
        location.reload();
      }
    }
    if (readQ().length) flushQueue();
    return profile;
  })();

  // Sammlungsauswahl befuellt? (Abrufe mit ?collection= sonst mit der Vorgabe "lichess")
  PT.collectionReady = new Promise((resolve) => {
    const ready = () => {
      const s = document.getElementById("collection-select");
      return s && s.options.length > 0;
    };
    const start = () => {
      if (ready()) return resolve();
      const s = document.getElementById("collection-select");
      if (!s) return resolve();
      const mo = new MutationObserver(() => { if (ready()) { mo.disconnect(); resolve(); } });
      mo.observe(s, { childList: true });
      setTimeout(() => { mo.disconnect(); resolve(); }, 4000);   // nie ewig warten
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  });

  // ================================================================ D Beschriftungen
  const LABELS = {
    "profile-select": "Profil", "collection-select": "Datenbank", "tag-filter": "Art",
    "r-min": "Rating von", "r-max": "Rating bis", "snapshot-select": "Vergleich",
    "me-n": "Anzahl letzte Versuche", "tl-lv": "Elo", "gen-mode": "Modus",
    "gen-engine": "Stockfish-Pfad", "gen-user": "Lichess-Name", "gen-name": "Sammlungsname",
    "gen-games": "Anzahl Partien", "gen-depth": "Tiefe schnell", "gen-depths": "Tiefe langsam",
    "gen-minmoves": "Mindestzüge", "pgp-an": "Analytisch für die neuesten Partien",
    "sound-vol": "Lautstärke", "frame-style": "Rahmen und Stimmung", "board-theme": "Feldfarben",
    "piece-set": "Figuren", "b3d-set": "3D-Figuren", "cs-prov": "Coach-Anbieter",
    "cs-model": "Coach-Modell", "cs-url": "Ollama-Adresse", "cs-key": "API-Schlüssel",
  };
  function labelFields() {
    document.querySelectorAll("input:not([type=hidden]),select,textarea").forEach((el) => {
      if (el.getAttribute("aria-label") || el.title || (el.labels && el.labels.length)) return;
      let name = el.id && LABELS[el.id];
      if (!name) {
        const near = el.closest("label, .tool, .set-row, .gen-check");
        const lab = near && near.querySelector(".tool-label, .field-label, .set-label, .snap-label");
        name = (lab && lab.textContent) || el.placeholder ||
               (el.parentElement && el.parentElement.textContent) || "";
        name = name.replace(/\s+/g, " ").replace(/[:：].*$/, "").trim().slice(0, 60);
      }
      if (name) el.setAttribute("aria-label", name);
    });
  }
  PT.onUiChange(labelFields);

  // ================================================================ B4 doppelter Filter
  function fixBlurFilter() {
    const f = document.querySelectorAll("#board #cg-filter-blur");
    for (let i = 1; i < f.length; i++) f[i].remove();    // url(#cg-filter-blur) findet den ersten
  }
  PT.onUiChange(function () {
    const g = window.__ground;
    if (g && !g.__ptBlur && typeof g.redrawAll === "function") {
      const orig = g.redrawAll.bind(g);
      g.redrawAll = function () { const r = orig.apply(null, arguments); fixBlurFilter(); return r; };
      g.__ptBlur = true;
    }
    fixBlurFilter();
  });
})();
