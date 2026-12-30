/*
 * Puzzletrainer – automatische Erkenntnisse für das Fehlermuster-Overlay
 * ----------------------------------------------------------------------
 * Einbindung NACH app.js:
 *   <script src="/js/detail_insights.js?v=auto"></script>
 *
 * Keine Backend-Aenderung erforderlich. Das Skript verwendet detailData.records,
 * die vom bestehenden /api/detail-Endpunkt bereits geladen werden.
 */
(() => {
  "use strict";

  const MIN_GROUP = 12;
  const MIN_CROSS = 8;
  const SIGNIFICANT_GAP = 0.08;


  const VALUES = {
    "Eroeffnung": "Eroeffnung",
    "Mittelspiel": "Mittelspiel",
    "Endspiel": "Endspiel",
    "sehr schnell": "sehr kurzer Bedenkzeit",
    "normal": "normaler Bedenkzeit",
    "langsam": "langer Bedenkzeit",
    "frueh": "fruehen Zuegen der Kombination",
    "mittel": "mittleren Zuegen der Kombination",
    "tief": "spaeten Zuegen der Kombination",
    "1 Zug": "einzuegigen Aufgaben",
    "kurz": "kurzen Kombinationen",
    "lang": "langen Kombinationen",
    "sehr lang": "sehr langen Kombinationen",
  };

  function pct(value) {
    return `${Math.round(value * 100)}%`;
  }

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function group(records, key) {
    const map = new Map();
    records.forEach((record) => {
      const value = record[key];
      if (value == null || value === "") return;
      const item = map.get(value) || { value, n: 0, fails: 0 };
      item.n += 1;
      if (!record.correct) item.fails += 1;
      map.set(value, item);
    });
    return [...map.values()].map((item) => ({
      ...item,
      rate: item.n ? item.fails / item.n : 0,
    }));
  }

  function eligibleGroups(records, key, min = MIN_GROUP) {
    return group(records, key).filter((item) => item.n >= min);
  }

  function baseline(records) {
    if (!records.length) return 0;
    return records.filter((record) => !record.correct).length / records.length;
  }

  function valueText(value) {
    return VALUES[value] || value;
  }

  function bandStart(value) {
    const match = String(value).match(/\d+/);
    return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
  }

  function confidence(n) {
    if (n >= 80) return "hoch";
    if (n >= 30) return "mittel";
    return "vorlaeufig";
  }

  function insight(kind, title, text, meta, priority = 0, extra = {}) {
    // n     = Fallzahl (steuert Sortierung nach Aussagekraft und Daempfung)
    // filter= [{dim, val}, ...] -> Klick setzt genau diesen Filter im Overlay
    return { kind, title, text, meta, priority, n: extra.n || 0,
             filter: extra.filter || null };
  }

  // Reihenfolge der Aussagekraft: erst was belastbar ist, dann der Rest.
  const CONF_RANK = { hoch: 3, mittel: 2, vorlaeufig: 1 };

  function difficultyInsight(records, overall) {
    const rows = eligibleGroups(records, "band")
      .sort((a, b) => bandStart(a.value) - bandStart(b.value));
    if (rows.length < 2) return null;

    const firstBad = rows.find((row, index) => {
      if (index === 0) return false;
      const previous = rows.slice(0, index);
      const previousN = previous.reduce((sum, item) => sum + item.n, 0);
      const previousFails = previous.reduce((sum, item) => sum + item.fails, 0);
      const previousRate = previousN ? previousFails / previousN : overall;
      return row.rate >= previousRate + SIGNIFICANT_GAP;
    });

    const worst = [...rows].sort((a, b) => b.rate - a.rate || b.n - a.n)[0];
    const target = firstBad || worst;
    const start = bandStart(target.value);
    const phrase = Number.isFinite(start)
      ? `Ab einer Puzzle-Staerke von etwa ${start}`
      : `Im Bereich ${target.value}`;

    return insight(
      "difficulty",
      "Schwierigkeit",
      `${phrase} faellt deine Leistung auf ${pct(1 - target.rate)} Trefferquote.`,
      `${target.n} Aufgaben · Aussagekraft: ${confidence(target.n)}`,
      target.rate - overall + 0.05,
      { n: target.n, filter: [{ dim: "band", val: target.value }] },
    );
  }

  function worstDimensionInsight(records, overall, key, title, formatter) {
    const rows = eligibleGroups(records, key);
    if (rows.length < 2) return null;
    const worst = [...rows].sort((a, b) => b.rate - a.rate || b.n - a.n)[0];
    const best = [...rows].sort((a, b) => a.rate - b.rate || b.n - a.n)[0];
    const gap = worst.rate - best.rate;
    if (gap < 0.05 && worst.rate < overall + 0.05) return null;

    return insight(
      key,
      title,
      formatter(worst, best, gap),
      `${worst.fails} Fehler bei ${worst.n} Aufgaben · Aussagekraft: ${confidence(worst.n)}`,
      Math.max(gap, worst.rate - overall),
      { n: worst.n, filter: [{ dim: key, val: worst.value }] },
    );
  }

  function overlapInsight(records, overall) {
    const dimensions = ["len", "speed", "band", "phase", "plyClass"];
    const candidates = [];

    for (let i = 0; i < dimensions.length; i += 1) {
      for (let j = i + 1; j < dimensions.length; j += 1) {
        const a = dimensions[i];
        const b = dimensions[j];
        const map = new Map();
        records.forEach((record) => {
          if (record[a] == null || record[b] == null) return;
          const key = `${record[a]}\u0000${record[b]}`;
          const item = map.get(key) || {
            a,
            b,
            av: record[a],
            bv: record[b],
            n: 0,
            fails: 0,
          };
          item.n += 1;
          if (!record.correct) item.fails += 1;
          map.set(key, item);
        });
        map.forEach((item) => {
          if (item.n < MIN_CROSS) return;
          item.rate = item.fails / item.n;
          item.uplift = item.rate - overall;
          if (item.uplift >= SIGNIFICANT_GAP) candidates.push(item);
        });
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => b.uplift - a.uplift || b.n - a.n);
    const best = candidates[0];
    return insight(
      "overlap",
      "Auffaellige Kombination",
      `Besonders viele Fehler entstehen bei ${valueText(best.av)} zusammen mit ${valueText(best.bv)}: ${pct(best.rate)} Fehlerquote.`,
      `${best.fails} Fehler bei ${best.n} Aufgaben · ${Math.round(best.uplift * 100)} Prozentpunkte ueber deinem Durchschnitt`,
      best.uplift + 0.08,
      { n: best.n, filter: [{ dim: best.a, val: best.av }, { dim: best.b, val: best.bv }] },
    );
  }

  function positiveInsight(records, overall) {
    const candidates = [];
    ["phase", "speed", "len", "band"].forEach((key) => {
      eligibleGroups(records, key).forEach((row) => {
        const improvement = overall - row.rate;
        if (improvement >= SIGNIFICANT_GAP) candidates.push({ ...row, key, improvement });
      });
    });
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.improvement - a.improvement || b.n - a.n);
    const best = candidates[0];
    return insight(
      "strength",
      "Stabiler Bereich",
      `Bei ${valueText(best.value)} erzielst du ${pct(1 - best.rate)} Trefferquote.`,
      `${best.n} Aufgaben · ${Math.round(best.improvement * 100)} Prozentpunkte besser als dein Durchschnitt`,
      best.improvement - 0.02,
      { n: best.n, filter: [{ dim: best.key, val: best.value }] },
    );
  }

  function buildInsights(records) {
    if (!Array.isArray(records) || records.length < 8) return [];
    const overall = baseline(records);
    const items = [];

    items.push(difficultyInsight(records, overall));
    items.push(worstDimensionInsight(
      records,
      overall,
      "phase",
      "Partiephase",
      (worst) => `Die meisten Fehler haeufen sich im ${worst.value}: Dort liegt deine Fehlerquote bei ${pct(worst.rate)}.`,
    ));
    items.push(worstDimensionInsight(
      records,
      overall,
      "speed",
      "Bedenkzeit",
      (worst, best, gap) => {
        const direction = worst.value === "sehr schnell"
          ? "Sehr schnelle Entscheidungen kosten dich besonders oft Punkte."
          : worst.value === "langsam"
            ? "Laengeres Rechnen fuehrt in diesen Daten nicht automatisch zu besseren Ergebnissen."
            : "Bei normaler Bedenkzeit treten aktuell die meisten Fehler auf.";
        return `${direction} Die Fehlerquote betraegt ${pct(worst.rate)} und liegt ${Math.round(gap * 100)} Prozentpunkte ueber deinem besten Zeitbereich.`;
      },
    ));
    items.push(worstDimensionInsight(
      records,
      overall,
      "plyClass",
      "Zugfolge",
      (worst) => `Fehler entstehen am haeufigsten bei ${valueText(worst.value)}. Die Fehlerquote liegt dort bei ${pct(worst.rate)}.`,
    ));
    items.push(worstDimensionInsight(
      records,
      overall,
      "len",
      "Kombinationslaenge",
      (worst) => `Bei ${valueText(worst.value)} sinkt deine Trefferquote auf ${pct(1 - worst.rate)}.`,
    ));
    items.push(overlapInsight(records, overall));
    items.push(positiveInsight(records, overall));

    return items
      .filter(Boolean)
      .map((item) => ({ ...item, conf: confidence(item.n) }))
      .sort((a, b) => (CONF_RANK[b.conf] - CONF_RANK[a.conf]) || (b.priority - a.priority))
      .slice(0, 5);
  }

  function injectStyles() {
    if (document.getElementById("detail-insights-style")) return;
    const style = document.createElement("style");
    style.id = "detail-insights-style";
    style.textContent = `
      .detail-insights { margin: 0; }
      .detail-insights-head {
        display: flex; align-items: baseline; justify-content: space-between;
        gap: 12px; margin-bottom: 6px;
      }
      .detail-insights-head span { color: var(--muted, #a9adb7); font-size: .72rem; }
      .detail-insights-list { display: flex; flex-direction: column; gap: 2px; }
      .di-row {
        display: grid;
        grid-template-columns: 8px minmax(0, 1fr) auto;
        align-items: baseline;
        gap: 9px;
        width: 100%;
        padding: 7px 8px;
        border: 0;
        border-left: 2px solid transparent;
        border-radius: 5px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .di-row:hover { background: rgba(255,255,255,.045); }
      .di-row.is-active { background: rgba(224,164,88,.10); border-left-color: var(--brass, #e0a458); }
      .di-row[data-conf="vorlaeufig"] { opacity: .58; }
      .di-dot {
        width: 7px; height: 7px; border-radius: 50%;
        background: rgba(226,177,66,.85); align-self: center;
      }
      .di-row[data-kind="strength"] .di-dot { background: rgba(96,184,116,.9); }
      .di-row[data-kind="overlap"] .di-dot { background: rgba(218,104,83,.9); }
      .di-text { min-width: 0; line-height: 1.4; font-size: .84rem; }
      .di-text b { font-weight: 600; }
      .di-meta {
        color: var(--muted, #a9adb7); font-size: .72rem;
        font-family: "JetBrains Mono", monospace; white-space: nowrap;
      }
      .di-more {
        margin-top: 4px; align-self: flex-start;
        background: none; border: 0; padding: 4px 8px;
        color: var(--muted, #a9adb7); font-size: .74rem; cursor: pointer;
      }
      .di-more:hover { color: var(--brass, #e0a458); }
      .detail-insights-empty { margin: 0; color: var(--muted, #a9adb7); }
      @media (max-width: 680px) {
        .di-row { grid-template-columns: 8px minmax(0, 1fr); }
        .di-meta { grid-column: 2; }
      }
    `;
    document.head.appendChild(style);
  }

  const VISIBLE = 3;   // Rest hinter "mehr anzeigen"
  let expanded = false;

  function rowHtml(item, index) {
    const hidden = !expanded && index >= VISIBLE;
    const filterAttr = item.filter
      ? ` data-filter="${esc(JSON.stringify(item.filter))}"` : "";
    return `
      <button type="button" class="di-row" data-kind="${esc(item.kind)}"
              data-conf="${esc(item.conf)}"${filterAttr}
              ${hidden ? 'hidden' : ''}
              title="${item.filter ? "Klick filtert die Abschnitte darunter" : ""}">
        <span class="di-dot"></span>
        <span class="di-text"><b>${esc(item.title)}:</b> ${esc(item.text)}</span>
        <span class="di-meta">${esc(item.meta)}</span>
      </button>`;
  }

  function renderInsights(records) {
    const body = document.getElementById("detail-body");
    if (!body) return;
    body.querySelector(".detail-insights")?.remove();

    const insights = buildInsights(records);
    const section = document.createElement("section");
    section.className = "detail-insights";
    section.setAttribute("aria-label", "Automatische Auswertung");

    if (!insights.length) {
      section.innerHTML =
        '<p class="detail-insights-empty">Noch zu wenige vergleichbare Aufgaben fuer verlaessliche Aussagen.</p>';
    } else {
      const rest = Math.max(0, insights.length - VISIBLE);
      section.innerHTML = `
        <div class="detail-insights-head">
          <span>Nach Aussagekraft sortiert \u00b7 Klick filtert</span>
        </div>
        <div class="detail-insights-list">
          ${insights.map(rowHtml).join("")}
          ${rest ? `<button type="button" class="di-more">${expanded
              ? "weniger anzeigen" : `${rest} weitere anzeigen`}</button>` : ""}
        </div>`;

      section.addEventListener("click", (event) => {
        const more = event.target.closest(".di-more");
        if (more) {
          expanded = !expanded;
          renderInsights(records);
          return;
        }
        const row = event.target.closest(".di-row[data-filter]");
        if (!row) return;
        try {
          const filter = JSON.parse(row.dataset.filter);
          // Bruecke nach app.js (ES-Modul -> keine globalen Funktionen).
          if (typeof window.__setDetailFilter === "function") {
            window.__setDetailFilter(filter);
          }
        } catch (error) {
          console.warn("Filter konnte nicht gesetzt werden:", error);
        }
      });
    }

    // Zone C ("Was faellt auf") ist der vorgesehene Platz. Fallback: ans Ende.
    const zoneC = body.querySelector('.detail-section-c .detail-section-body');
    if (zoneC) {
      const findings = zoneC.querySelector("#detail-findings");
      if (findings) findings.insertAdjacentElement("beforebegin", section);
      else zoneC.prepend(section);
    } else {
      body.querySelector(".detail-stack")?.appendChild(section) || body.appendChild(section);
    }
  }

  function install() {
    injectStyles();

    // app.js laeuft als ES-Modul: seine Funktionen sind NICHT global. Darum
    // registrieren wir einen Hook, den renderDetail() in app.js selbst aufruft.
    window.__detailInsights = renderInsights;

    // Falls das Overlay beim Nachladen des Skripts bereits geoeffnet ist.
    try {
      if (window.__detailRecords) renderInsights(window.__detailRecords);
    } catch (_) {
      // Kein Fehler: es liegen noch keine Daten vor.
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", install, { once: true });
  } else {
    install();
  }
})();
