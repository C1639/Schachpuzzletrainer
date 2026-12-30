"""Pruefungs-/Testlaeufe, Trainingsbericht, Datenbasis, Snapshots und Vergleich.

Teil des Pakets backend.db (frueher eine einzige db.py).
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone

from .catalog import META_TOKENS, PHASE_THEMES, THEME_CATALOG
from .core import get_conn
from .rating import ATTEMPT_TYPES, START_RATING, get_levels, get_ratings, tier_for
from .ranks import _performance, _ratings_as_of, _since
from .selection import get_exam_status, mistake_counts
from .stats import (FEATURE_LABELS, _expected_score, get_metalabel_stats, get_repeat_stats,
                    norm_ms, speed_norm)


def save_exam(level: int, correct: int, mistakes: int, total: int, passed: bool,
              run_ref: str = "") -> dict:
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO exams (level, ts, correct, mistakes, total, passed, run_ref) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (level, datetime.now(timezone.utc).isoformat(), correct, mistakes, total,
             1 if passed else 0, (run_ref or "")[:40]))
    save_report_snapshot(label="Pruefung Stufe " + str(level), scope="all", kind="exam")
    return get_exam_status()


def get_last_exam() -> dict | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT level, ts, correct, mistakes, total, passed, "
            "COALESCE(run_ref,'') AS run_ref FROM exams ORDER BY ts DESC LIMIT 1"
        ).fetchone()
    if not row:
        return None
    return {"level": row["level"], "ts": row["ts"], "correct": row["correct"],
            "mistakes": row["mistakes"], "total": row["total"], "passed": bool(row["passed"]),
            "runRef": row["run_ref"]}


# ---- Testlaeufe -----------------------------------------------------------
def save_test_run(kind: str, target, results: list, run_ref: str = "") -> int:
    import json
    n = sum(r.get("n", 0) for r in results)
    correct = sum(r.get("correct", 0) for r in results)
    elos = [r.get("elo") for r in results if r.get("elo")]
    avg = round(sum(elos) / len(elos)) if elos else None
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO test_runs (ts, kind, target, n, correct, avg_elo, detail, run_ref) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (datetime.now(timezone.utc).isoformat(), kind, target, n, correct, avg,
             json.dumps(results), (run_ref or "")[:40]))
        rid = cur.lastrowid
    save_report_snapshot(label="Test: " + str(target), scope="all", kind="test")
    return rid


def get_test_runs(limit: int = 20) -> list:
    import json
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, ts, kind, target, n, correct, avg_elo, detail, "
            "COALESCE(run_ref,'') AS run_ref FROM test_runs "
            "ORDER BY ts DESC LIMIT ?", (limit,)).fetchall()
    out = []
    for r in rows:
        try:
            detail = json.loads(r["detail"])
        except Exception:  # noqa: BLE001
            detail = []
        out.append({"id": r["id"], "ts": r["ts"], "kind": r["kind"], "target": r["target"],
                    "n": r["n"], "correct": r["correct"], "avgElo": r["avg_elo"], "detail": detail,
                    "runRef": r["run_ref"]})
    return out


# ---- Laufbericht (ein Test / eine Pruefung) -------------------------------
RUN_VERDICT_ACC = 0.80      # wie VERDICT_ACC im Frontend / Mastery-Matrix
RUN_PRIOR_WEIGHT = 2        # Daempfung der Lauf-Performance (virtuelle Partien)
RUN_VERDICTS = {
    "automated": "Sitzt", "understood": "solide, aber langsam",
    "impulsive": "schnell gel\u00f6st, aber falsch", "gap": "Baustelle",
}


def _exp(r: float, opp: float) -> float:
    return 1.0 / (1.0 + 10 ** ((opp - r) / 400.0))


def _run_performance(ratings: list, results: list, prior) -> dict:
    """Elo, die die Ergebnisse gegen die Puzzle-Ratings am besten erklaert -
    gedaempft Richtung Vor-Elo (gleiche Rechnung wie runPerformance im Frontend)."""
    p = prior if prior is not None else START_RATING
    target = sum(1 for x in results if x) + RUN_PRIOR_WEIGHT * 0.5
    lo, hi = 400.0, 3000.0
    for _ in range(40):
        mid = (lo + hi) / 2
        f = sum(_exp(mid, r) for r in ratings) + RUN_PRIOR_WEIGHT * _exp(mid, p)
        lo, hi = (mid, hi) if f < target else (lo, mid)
    n = len(ratings)
    return {"elo": round((lo + hi) / 2), "n": n,
            "ci": round(min(400, 400 / ((n + RUN_PRIOR_WEIGHT) ** 0.5))), "reliable": n >= 3}


def _verdict(acc: float, rel):
    solid = acc >= RUN_VERDICT_ACC
    if rel is None:                       # Tempo unbekannt: nur nach Quote urteilen
        key = "automated" if solid else "gap"
        return key, RUN_VERDICTS[key] + " (Tempo unbekannt)"
    fast = rel < 1.0
    key = ("automated" if fast else "understood") if solid else ("impulsive" if fast else "gap")
    return key, RUN_VERDICTS[key]


def _run_meta(conn, run_ref: str) -> dict:
    kind = run_ref.split(":", 1)[0]
    if kind == "exam":
        row = conn.execute("SELECT level, passed, mistakes, total FROM exams WHERE run_ref = ? "
                           "ORDER BY id DESC LIMIT 1", (run_ref,)).fetchone()
        return ({"kind": "exam", "level": row["level"], "passed": bool(row["passed"]),
                 "mistakes": row["mistakes"]} if row else {"kind": "exam"})
    row = conn.execute("SELECT kind, target FROM test_runs WHERE run_ref = ? "
                       "ORDER BY id DESC LIMIT 1", (run_ref,)).fetchone()
    return ({"kind": "test", "testKind": row["kind"], "target": row["target"]}
            if row else {"kind": "test"})


def _previous_run(conn, meta: dict, before_ts: str):
    """Vorheriger Lauf gleicher Art (gleiche Pruefungsstufe bzw. Testart/-ziel)."""
    if meta["kind"] == "exam" and "level" in meta:
        row = conn.execute("SELECT run_ref FROM exams WHERE level = ? AND ts < ? AND "
                           "COALESCE(run_ref,'') <> '' ORDER BY ts DESC LIMIT 1",
                           (meta["level"], before_ts)).fetchone()
    elif meta["kind"] == "test" and "testKind" in meta:
        row = conn.execute("SELECT run_ref FROM test_runs WHERE kind = ? AND "
                           "COALESCE(target,-1) = COALESCE(?,-1) AND ts < ? AND "
                           "COALESCE(run_ref,'') <> '' ORDER BY ts DESC LIMIT 1",
                           (meta["testKind"], meta.get("target"), before_ts)).fetchone()
    else:
        row = None
    return row["run_ref"] if row else None


def get_run_report(run_ref: str, _with_previous: bool = True) -> dict | None:
    """Bericht zu genau einem Test bzw. einer Pruefung (ueber attempts.run_ref)."""
    labels = dict(THEME_CATALOG)
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, puzzle_id, ts, themes, correct, rating, ms, wrong_moves, revealed, "
            "mistakes, COALESCE(collection,'lichess') AS collection, "
            "COALESCE(time_status,'') AS time_status, COALESCE(solver_moves, 0) AS solver_moves "
            "FROM attempts WHERE run_ref = ? ORDER BY id", (run_ref,)).fetchall()
        if not rows:
            return None
        start = rows[0]["ts"]
        # Elo je Motiv unmittelbar VOR dem Lauf
        before = {}
        for h in conn.execute("SELECT key, rating FROM rating_history WHERE ts < ? "
                              "ORDER BY ts", (start,)):
            before[h["key"]] = h["rating"]
        norm = speed_norm(conn)
        meta = _run_meta(conn, run_ref)
        prev_ref = _previous_run(conn, meta, start) if _with_previous else None

    def rel_of(r):
        # v166: Zeit bis "Loesung zeigen" ist keine Loesezeit -> nicht ins Tempo
        if not r["ms"] or r["time_status"] == "interrupted" or r["revealed"]:
            return None
        ref = norm_ms(norm, r["rating"], r["solver_moves"])
        return (r["ms"] / ref) if ref else None

    agg = defaultdict(lambda: {"n": 0, "ok": 0, "ratings": [], "res": [], "rel": []})
    failed, all_rel = [], []
    for r in rows:
        toks = [t for t in (r["themes"] or "").split()
                if t in labels and t not in PHASE_THEMES and t not in META_TOKENS]
        rel = rel_of(r)
        if rel is not None:
            all_rel.append(rel)
        for t in toks:
            a = agg[t]
            a["n"] += 1
            a["ok"] += r["correct"]
            a["ratings"].append(r["rating"])
            a["res"].append(bool(r["correct"]))
            if rel is not None:
                a["rel"].append(rel)
        if not r["correct"]:
            failed.append({"puzzleId": r["puzzle_id"], "rating": r["rating"],
                           "collection": r["collection"],
                           "motifs": [labels.get(t, t) for t in toks],
                           "played": (r["wrong_moves"] or "").split(" ")[0],
                           "revealed": bool(r["revealed"]),
                           "sec": round(r["ms"] / 1000, 1) if r["ms"] else None})

    def med(v):
        v = sorted(v)
        return round(v[len(v) // 2], 2) if v else None

    motifs = []
    for t, a in agg.items():
        acc = a["ok"] / a["n"]
        rel = med(a["rel"])
        key, label = _verdict(acc, rel)
        prior = before.get(t)
        motifs.append({
            "token": t, "label": labels.get(t, t), "n": a["n"], "correct": a["ok"],
            "accuracy": round(acc, 3), "eloBefore": round(prior) if prior else None,
            "expected": round(sum(_exp(prior or START_RATING, x) for x in a["ratings"])
                              / a["n"], 3),
            "performance": _run_performance(a["ratings"], a["res"], prior),
            "relSpeed": rel, "verdict": key, "verdictLabel": label})
    motifs.sort(key=lambda m: (m["accuracy"], -m["n"]))

    n = len(rows)
    ok = sum(r["correct"] for r in rows)
    priors = [before[t] for t in agg if t in before]
    out = {
        "runRef": run_ref, **meta, "start": start, "end": rows[-1]["ts"],
        "n": n, "correct": ok, "accuracy": round(ok / n, 3),
        "medianSec": _median_sec([r["ms"] for r in rows if r["ms"] and not r["revealed"]]),
        "relSpeed": med(all_rel),
        "speedBasis": "Bandnorm" if norm["n"] >= 30 else "zu wenig Daten fuer eine Tempo-Norm",
        "performance": _run_performance([r["rating"] for r in rows],
                                        [bool(r["correct"]) for r in rows],
                                        sum(priors) / len(priors) if priors else None),
        "motifs": motifs, "failed": failed, "previous": None,
    }
    if prev_ref:
        prev = get_run_report(prev_ref, _with_previous=False)
        if prev:
            out["previous"] = {
                "runRef": prev_ref, "start": prev["start"], "n": prev["n"],
                "accuracy": prev["accuracy"], "performance": prev["performance"]["elo"],
                "deltaAccuracy": round(out["accuracy"] - prev["accuracy"], 3),
                "deltaPerformance": out["performance"]["elo"] - prev["performance"]["elo"]}
    return out


REPORT_VERSION = 1   # Schema-Version der eingefrorenen Bericht-Kennzahlen


def _median_sec(ms_list) -> float | None:
    vals = sorted(v for v in ms_list if v)
    return round(vals[len(vals) // 2] / 1000.0, 1) if vals else None


def _scope_rows(conn, scope: str, recent: int):
    """(Versuche im Umfang, aeltere davor) fuer Trend und Bericht.
       scope: 'recent'=letzte N, 'all'=alles, Zahl=Tage."""
    cols = ("themes, correct, rating, ms, features, failed_ply, ts, id, puzzle_id, "
            "COALESCE(attempt_type,'') AS attempt_type, COALESCE(time_status,'') AS time_status, "
            "COALESCE(over_limit,0) AS over_limit")
    if scope == "recent":
        cur = conn.execute(
            f"SELECT {cols} FROM attempts ORDER BY id DESC LIMIT ?", (recent,)).fetchall()
        rows = list(reversed(cur))
        older = (conn.execute(f"SELECT {cols} FROM attempts WHERE id < ?",
                              (min(r["id"] for r in rows),)).fetchall() if rows else [])
    else:
        try:
            days = int(scope)
            since = _since(days)
            rows = conn.execute(f"SELECT {cols} FROM attempts WHERE ts >= ?", (since,)).fetchall()
            older = conn.execute(f"SELECT {cols} FROM attempts WHERE ts < ?", (since,)).fetchall()
        except (TypeError, ValueError):
            rows = conn.execute(f"SELECT {cols} FROM attempts").fetchall()
            older = []
    return rows, older


# Datenbasis-Schwellen fuer den Bericht
OVER_LIMIT_MS = 120_000     # laenger als 2 min an einer Aufgabe
INTERRUPT_MS = 600_000      # laenger als 10 min = vermutlich Pause/Tab offen


def _datenbasis(conn, rows) -> dict:
    """Zusammensetzung der ausgewerteten Versuche.

    Ersetzt die frueher im Frontend erwarteten, aber nie gelieferten Felder
    attemptTypes / motifMultiplicity / timeQuality.
    """
    labels = dict(THEME_CATALOG)
    first_seen = {r["puzzle_id"]: r["first_ts"] for r in conn.execute(
        "SELECT puzzle_id, MIN(ts) AS first_ts FROM attempts GROUP BY puzzle_id")}

    def bucket():
        return {"n": 0, "correct": 0}

    types = {t: bucket() for t in ATTEMPT_TYPES}
    single_b, multi_b = bucket(), bucket()
    over_limit = interrupted = 0

    for r in rows:
        t = r["attempt_type"]
        if t not in types:            # alte Versuche ohne Typ: aus der Historie
            t = "new" if first_seen.get(r["puzzle_id"]) == r["ts"] else "repeat"
        b = types[t]
        b["n"] += 1
        b["correct"] += r["correct"]

        motifs = [t for t in set((r["themes"] or "").split())
                  if t not in PHASE_THEMES and t not in META_TOKENS and t in labels]
        m = single_b if len(motifs) <= 1 else multi_b
        m["n"] += 1
        m["correct"] += r["correct"]

        # Das Frontend kappt ms bei 120 s und meldet den Zustand separat (AI-6)
        ms = r["ms"] or 0
        if r["over_limit"] or ms > OVER_LIMIT_MS:
            over_limit += 1
        if r["time_status"] == "interrupted" or ms > INTERRUPT_MS:
            interrupted += 1

    def out(b):
        return {"n": b["n"], "correct": b["correct"],
                "accuracy": round(b["correct"] / b["n"], 3) if b["n"] else 0.0}

    return {
        # Test/Pruefung erst ab Einfuehrung von attempt_type unterscheidbar;
        # aeltere Versuche zaehlen als neu bzw. Wiederholung.
        "attemptTypes": {t: out(types[t]) for t in ATTEMPT_TYPES},
        "motifMultiplicity": {"single": out(single_b), "multi": out(multi_b)},
        "timeQuality": {"overLimit": over_limit, "interrupted": interrupted,
                        "limitSec": OVER_LIMIT_MS // 1000},
    }


def _compute_report_metrics(scope: str = "all", recent: int = 100) -> dict:
    """Alle Bericht-Kennzahlen fuer einen Umfang - dieselbe Funktion speist den
    Live-Bericht UND den eingefrorenen Snapshot, damit beide vergleichbar sind."""
    ratings = get_ratings()
    labels = dict(THEME_CATALOG)
    levels = get_levels()
    avg_elo = levels["average"] or START_RATING
    with get_conn() as conn:
        rows, older = _scope_rows(conn, scope, recent)
        basis = _datenbasis(conn, rows)

    n = len(rows)
    correct = sum(r["correct"] for r in rows)
    sum_rating = sum(r["rating"] for r in rows)
    accuracy = round(correct / n, 3) if n else 0.0
    period_perf = _performance({"n": n, "correct": correct, "sum": sum_rating}) if n else None

    # Motive: Quote vs. Erwartungswert (aktuelle Motiv-Elo gegen Puzzle-Rating)
    motif = defaultdict(lambda: {"n": 0, "ok": 0, "exp": 0.0, "times": []})
    for r in rows:
        for t in set((r["themes"] or "").split()):
            if t in PHASE_THEMES or t in META_TOKENS or t not in labels:
                continue
            m = motif[t]
            m["n"] += 1; m["ok"] += r["correct"]
            elo = ratings[t]["rating"] if t in ratings else avg_elo
            m["exp"] += _expected_score(elo, float(r["rating"]))
            if r["ms"]:
                m["times"].append(r["ms"])
    weak, strong = [], []
    for t, m in motif.items():
        if m["n"] < 3:
            continue
        acc, exp = m["ok"] / m["n"], m["exp"] / m["n"]
        row = {"token": t, "label": labels.get(t, t),
               "elo": round(ratings[t]["rating"]) if t in ratings else None,
               "accuracy": round(acc, 3), "expected": round(exp, 3),
               "delta": round(acc - exp, 3), "medianSec": _median_sec(m["times"]), "n": m["n"]}
        (weak if row["delta"] < 0 else strong).append(row)
    weak.sort(key=lambda x: x["delta"])
    strong.sort(key=lambda x: -x["delta"])

    # Merkmale im Umfang
    fagg = defaultdict(lambda: {"n": 0, "ok": 0, "times": []})
    for r in rows:
        for f in (r["features"] or "").split():
            a = fagg[f]; a["n"] += 1; a["ok"] += r["correct"]
            if r["ms"]:
                a["times"].append(r["ms"])
    features = [{"feature": f, "label": FEATURE_LABELS.get(f, f), "n": a["n"],
                 "accuracy": round(a["ok"] / a["n"], 3), "medianSec": _median_sec(a["times"])}
                for f, a in fagg.items() if a["n"] >= 3]
    features.sort(key=lambda x: x["accuracy"])

    # Tempo je Motiv im Umfang
    sagg = defaultdict(list)
    for r in rows:
        if not r["ms"]:
            continue
        for t in (r["themes"] or "").split():
            if t not in PHASE_THEMES and t not in META_TOKENS and t in labels:
                sagg[t].append((r["ms"], r["correct"], r["rating"]))
    speed = []
    for t, vals in sagg.items():
        if len(vals) < 3:
            continue
        times = sorted(v[0] for v in vals); rs = sorted(v[2] for v in vals)
        avg_r = round(sum(rs) / len(rs))
        speed.append({"theme": t, "label": labels.get(t, t), "n": len(vals),
                      "medianSec": round(times[len(times) // 2] / 1000.0, 1),
                      "accuracy": round(sum(v[1] for v in vals) / len(vals), 3),
                      "avgRating": avg_r, "minRating": rs[0], "maxRating": rs[-1],
                      "band": (avg_r // 200) * 200})
    speed.sort(key=lambda x: -x["medianSec"])

    # Wo es scheitert (Verteilung failed_ply)
    pagg = defaultdict(int)
    for r in rows:
        if r["failed_ply"] is not None and r["failed_ply"] >= 0:
            pagg[r["failed_ply"]] += 1
    fail_ply = [{"ply": p, "n": c} for p, c in sorted(pagg.items())]

    # Trend gegen die Zeit davor
    trend = None
    if older:
        acc_old = sum(r["correct"] for r in older) / len(older)
        trend = {"olderN": len(older), "delta": round(accuracy - acc_old, 3)}

    # Elo-Aenderung: fuer numerische Tage sauber rekonstruierbar
    elo_end, elo_start = levels["average"], None
    try:
        days = int(scope)
        past = _ratings_as_of(days)
        vals = [past[t] for t, _ in THEME_CATALOG if t not in PHASE_THEMES and t in past]
        elo_start = round(sum(vals) / len(vals)) if vals else None
    except (TypeError, ValueError):
        if scope == "30":
            past = _ratings_as_of(30)
            vals = [past[t] for t, _ in THEME_CATALOG if t not in PHASE_THEMES and t in past]
            elo_start = round(sum(vals) / len(vals)) if vals else None
    elo_delta = (round(elo_end - elo_start)
                 if (elo_end is not None and elo_start is not None) else None)

    mcount = mistake_counts()
    return {
        "scope": scope, "reportVersion": REPORT_VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "n": n, "accuracy": accuracy, "medianSec": _median_sec([r["ms"] for r in rows]),
        "periodPerformance": period_perf,
        "periodTier": tier_for(period_perf) if period_perf is not None else None,
        "eloStart": elo_start, "eloEnd": elo_end, "eloDelta": elo_delta,
        "rank": levels["floor"], "rankTier": levels["floorTier"],
        "performance": levels["average"], "performanceTier": levels["averageTier"],
        "covered": levels["covered"], "total": levels["total"],
        "trend": trend,
        "weaknesses": weak[:12], "strengths": strong[:12],
        "features": features, "speed": speed, "failPly": fail_ply,
        "repeat": get_repeat_stats(),
        "openMistakes": mcount["active"],
        "archivedMistakes": mcount["archived"],
        "metalabels": get_metalabel_stats(),
        **basis,
    }


def save_report_snapshot(label: str = "", scope: str = "all", kind: str = "manual") -> dict:
    """Friert die aktuellen Kennzahlen als Rohdaten-Snapshot ein (zum spaeteren Vergleich)."""
    import json
    metrics = _compute_report_metrics(scope)
    ts = datetime.now(timezone.utc).isoformat()
    lbl = label or (kind + " " + ts[:16].replace("T", " "))
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO report_snapshots (ts, label, scope, kind, report_version, data) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (ts, lbl, scope, kind, REPORT_VERSION, json.dumps(metrics)))
        sid = cur.lastrowid
    return {"id": sid, "ts": ts, "label": lbl, "scope": scope, "kind": kind}


def list_report_snapshots(limit: int = 50) -> list:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, ts, label, scope, kind, report_version FROM report_snapshots "
            "ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [{"id": r["id"], "ts": r["ts"], "label": r["label"], "scope": r["scope"],
             "kind": r["kind"], "reportVersion": r["report_version"]} for r in rows]


def get_report_snapshot(snap_id: int):
    import json
    with get_conn() as conn:
        row = conn.execute("SELECT data FROM report_snapshots WHERE id = ?",
                           (snap_id,)).fetchone()
    return json.loads(row["data"]) if row else None


def _report_compare(cur: dict, base: dict) -> dict:
    def d(a, b, r=3):
        return round(a - b, r) if (a is not None and b is not None) else None
    cur_m = {w["token"]: w for w in (cur["weaknesses"] + cur["strengths"])}
    base_m = {w["token"]: w for w in (base.get("weaknesses", []) + base.get("strengths", []))}
    motifs = {}
    for tok, w in cur_m.items():
        b = base_m.get(tok)
        if not b:
            continue
        motifs[tok] = {
            "label": w["label"],
            "accuracyDelta": d(w["accuracy"], b["accuracy"]),
            "eloDelta": (round(w["elo"] - b["elo"]) if (w.get("elo") and b.get("elo")) else None),
        }
    return {
        "overall": {
            "accuracyDelta": d(cur["accuracy"], base.get("accuracy")),
            "medianDelta": d(cur["medianSec"], base.get("medianSec"), 1),
            "performanceDelta": (round(cur["periodPerformance"] - base["periodPerformance"])
                                 if (cur["periodPerformance"] and base.get("periodPerformance"))
                                 else None),
            "eloAverageDelta": (round(cur["eloEnd"] - base["eloEnd"])
                                if (cur["eloEnd"] is not None and base.get("eloEnd") is not None)
                                else None),
        },
        "motifs": motifs,
    }


def build_report(scope: str = "all", recent: int = 100, baseline=None) -> dict:
    """Live-Bericht fuer den Umfang + Vergleich gegen einen Snapshot (Standard: juengster)."""
    metrics = _compute_report_metrics(scope, recent)
    snaps = list_report_snapshots()
    metrics["snapshots"] = snaps

    base_id = None
    if baseline not in (None, "", "none", 0, "0"):
        try:
            base_id = int(baseline)
        except (TypeError, ValueError):
            base_id = None
    elif snaps:
        base_id = snaps[0]["id"]

    base = get_report_snapshot(base_id) if base_id else None
    if base:
        meta = next((s for s in snaps if s["id"] == base_id), {})
        metrics["compare"] = {"baselineId": base_id, "baselineTs": meta.get("ts"),
                              "baselineLabel": meta.get("label"), **_report_compare(metrics, base)}
    else:
        metrics["compare"] = None
    return metrics
