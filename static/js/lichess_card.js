/* Langzeitauswertung: Karte "Lichess-Versuche" (backend/lichess_account.py).
 * Eigene Tabelle, eigene Karte - wirkt nicht auf Elo, Fokus oder Zielscheibe. */
(function () {
  "use strict";
  if (window.__lichessCard) return;
  window.__lichessCard = true;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = (x) => Math.round(x * 100);
  const nf = (x) => Number(x).toLocaleString("de-DE");
  const nm = (m) => { const n = window.__themeName ? window.__themeName(m.token) : null; return n && n !== m.token ? n : m.label; };
  // C3: gemeinsamer api() aus pt_core.js
  let days = 0, all = false, open = false, timer = null, msg = "";

  const css = document.createElement("style");
  css.textContent = `
.lic{font-size:12.5px;padding-top:6px}.lic p{margin:4px 0 8px;line-height:1.45}
.lic-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 8px}.lic-row .sp{margin-left:auto}
.lic a.ghost-btn{text-decoration:none;display:inline-block}
.lic table{width:100%;border-collapse:collapse;font-size:12px}
.lic th{font-weight:600;text-align:right;color:var(--muted);padding:3px 4px;font-size:11px}.lic th:first-child{text-align:left}
.lic td{padding:3px 4px;border-top:1px solid color-mix(in srgb,var(--muted) 18%,transparent);text-align:right;font-family:'JetBrains Mono',monospace;white-space:nowrap}
.lic td:first-child{text-align:left;font-family:inherit;white-space:normal}
.lic td.up{color:#7fd39b}.lic td.down{color:#f0937c}
.lic-miss{display:flex;flex-wrap:wrap;gap:5px;margin:4px 0}.lic-miss span{display:inline-flex;align-items:center;gap:4px;padding:2px 4px 2px 8px;border-radius:7px;background:color-mix(in srgb,var(--muted) 12%,transparent);font-size:11.5px}
.lic-miss a{color:inherit}`;
  document.head.appendChild(css);

  function mount() {
    const anchor = $("lzx-transfer") || $("lz-verlauf");
    if (!anchor || $("lic-card")) return !!anchor;
    const d = document.createElement("div");
    d.className = "collapsible"; d.id = "lic-card";
    d.innerHTML = '<div class="collapser-head collapsed" id="lic-head" style="cursor:pointer"><h2 class="panel-title" style="margin:0">Lichess-Versuche ' +
      '<span class="scope-badge">getrennt vom Trainer</span></h2><span class="collapse-icon">&#9660;</span></div>' +
      '<div class="collapse-body lic hidden" id="lic-body"></div>';
    anchor.parentNode.insertBefore(d, anchor.nextSibling);
    $("lic-head").addEventListener("click", () => toggle(!open));
    return true;
  }
  function toggle(v) {
    open = v;
    $("lic-body").classList.toggle("hidden", !v);
    $("lic-head").classList.toggle("collapsed", !v);
    if (v) render();
  }

  async function render() {
    clearTimeout(timer);
    const box = $("lic-body"); if (!box || !open) return;
    let s, h = null;
    try { s = await api("/api/lichess/status"); if (s.count) h = await api("/api/lichess/history?days=" + days); }
    catch (e) { box.innerHTML = '<p class="stat-empty">' + esc(e.message) + "</p>"; return; }
    const login = '<a class="ghost-btn small" href="/api/lichess/login">Mit Lichess verbinden</a>';
    let out = "";
    if (!s.connected && !s.count) {
      box.innerHTML = "<p>Holt deine vergangenen Puzzle-Versuche von lichess.org. Sie bleiben getrennt: Elo, Fokus und Zielscheibe ändern sich nicht.</p>" +
        '<div class="lic-row">' + login + '</div><p class="gen-hint">Du bestätigst einmal auf lichess.org. Der Trainer darf danach nur deine Puzzle-Daten lesen.</p>';
      return;
    }
    out += '<div class="lic-row"><b>' + esc(s.user) + "</b><span class=\"gen-hint\">" + nf(s.count) + " Versuche" + (s.connected ? "" : " · getrennt") + "</span>" +
      (s.connected ? '<button type="button" class="ghost-btn small sp" data-lic="sync"' + (s.running ? " disabled" : "") + ">Neues holen</button>" +
        '<button type="button" class="ghost-btn small" data-lic="off">Trennen</button>' : '<span class="sp"></span>' + login) + "</div>";
    if (s.running) out += '<p class="gen-hint">Holt Versuche von Lichess … ' + nf(s.added) + " neu</p>";
    else if (s.error) out += '<p class="gen-hint">' + esc(s.error) + (s.complete ? "" : " „Neues holen“ macht dort weiter.") + "</p>";
    else if (msg) out += '<p class="gen-hint">' + esc(msg) + "</p>";
    if (h && h.n) out += table(h);
    else if (!s.running) out += '<p class="stat-empty">' + (s.count ? "Keine Versuche in diesem Zeitraum." : "Noch keine Versuche auf Lichess gefunden.") + "</p>" + (s.count ? seg() : "");
    box.innerHTML = out;
    if (s.running) timer = setTimeout(render, 2000);
  }
  const seg = () => '<div class="lic-row"><span class="seg-switch">' + [[90, "90 Tage"], [365, "1 Jahr"], [0, "Alles"]].map(([d, l]) =>
    '<button type="button" data-licd="' + d + '"' + (d === days ? ' class="on"' : "") + ">" + l + "</button>").join("") + "</span></div>";
  function table(h) {
    const diff = (a, b) => { const d = pct(a) - pct(b); return '<td class="' + (d <= -5 ? "down" : d >= 5 ? "up" : "") + '">' + (d > 0 ? "+" : d < 0 ? "−" : "±") + Math.abs(d) + "</td>"; };
    const list = all ? h.motifs : h.motifs.slice(0, 8);
    return seg() + "<p><b>" + pct(h.acc) + " %</b> gelöst" + (h.normal != null ? ", normal für dich im Trainer wären <b>" + pct(h.normal) + " %</b>" : "") +
      ' <span class="gen-hint">(' + nf(h.n) + " Versuche, Ø Rating " + h.rating + ", seit " + new Date(h.first).toLocaleDateString("de-DE") + ")</span></p>" +
      (list.length ? "<table><thead><tr><th>Motiv</th><th>Versuche</th><th>Gelöst</th>" + (h.normal != null ? "<th>Normal</th><th>Abstand</th>" : "") + "</tr></thead><tbody>" +
        list.map((m) => "<tr><td>" + esc(nm(m)) + "</td><td>" + m.n + "</td><td>" + pct(m.acc) + " %</td>" +
          (m.normal != null ? "<td>" + pct(m.normal) + " %</td>" + diff(m.acc, m.normal) : "") + "</tr>").join("") + "</tbody></table>" : "") +
      (h.motifs.length > 8 ? '<div class="lic-row"><button type="button" class="ghost-btn small" data-lic="all">' + (all ? "Weniger" : "Alle " + h.motifs.length + " Motive") + "</button></div>" : "") +
      '<p class="gen-hint">Normal = deine Lösequote im Trainer bei gleicher Puzzle-Stärke.</p>' +
      (h.missed.length ? "<p><b>Zuletzt verpasst</b> <span class=\"gen-hint\">(" + nf(h.missedTotal) + " insgesamt)</span></p><div class=\"lic-miss\">" + h.missed.map((p) =>
        '<span><a href="https://lichess.org/training/' + esc(p.id) + '" target="_blank" rel="noopener">' + esc(p.id) + "</a> " + p.rating +
        ' <button type="button" class="redo-btn" data-redo="' + esc(p.id) + '" title="Im Trainer lösen (zählt dort als normaler Versuch)">↻</button></span>').join("") + "</div>" : "");
  }

  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-lic],[data-licd]");
    if (!b) return;
    if (b.dataset.licd != null) { days = Number(b.dataset.licd); render(); return; }
    if (b.dataset.lic === "all") { all = !all; render(); return; }
    b.disabled = true; msg = "";
    try {
      if (b.dataset.lic === "sync") await api("/api/lichess/sync", { method: "POST" });
      else { const r = await api("/api/lichess/disconnect", { method: "POST" }); msg = r.revoked ? "Getrennt, Zugriff bei Lichess widerrufen. Deine Versuche bleiben gespeichert." : "Getrennt. Lichess war nicht erreichbar – den Zugriff bitte dort unter lichess.org/account/oauth/token selbst löschen."; }
    } catch (err) { msg = err.message; }
    render();
  });
  let tries = 0;
  (function wait() {
    if (!mount()) { if (++tries < 100) setTimeout(wait, 200); return; }
    if (new URLSearchParams(location.search).get("lichess") !== "verbunden") return;
    history.replaceState(null, "", location.pathname);   // zurueck von lichess.org: Karte zeigen
    setTimeout(() => {
      const t = document.querySelector('.tab-btn[data-tab="overview"]'); if (t) t.click();
      toggle(true); $("lic-card").scrollIntoView({ block: "center" });
    }, 600);
  })();
})();
