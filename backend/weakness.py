"""Motiv-Analyse "Punkte gegen normal" (Plan: claude/plan_schwaechen_analyse.md, 2026-12-19).

Nur lesend und noch NICHT mit dem Fokus verbunden: liefert Zahlen fuer
tools/analyse_check.py und den Selbsttest. Reine Funktionen auf einer Liste von
Versuchen - dadurch mit erfundenen Loesern pruefbar.

Rechnung (Plan-Nummern in Klammern):
  - erster Versuch je Puzzle, ohne Partie-Puzzles und Pruefungen (1)
  - Puzzle mit k Motiven zaehlt je Motiv 1/k (2)
  - Erwartung aus der eigenen Loesekurve; fuer jedes Motiv ohne dessen Versuche (4, 5)
  - Abstand gedaempft mit n / (n + SHRINK_K) (7)
  - "gesichert" nur ueber der Wuerfel-Schwelle: staerker als der groesste Ausschlag in
    95 % von PERM_RUNS gewuerfelten Durchlaeufen, und mindestens MIN_SURE Versuche (8)
  - Familien als zweite Ebene (9)
Python-3.8-kompatibel.
"""

import math
import random
import threading
from collections import defaultdict
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

MIN_CURVE = 150        # so viele Versuche braucht eine Loesekurve
SHRINK_K = 50          # Daempfung kleiner Mengen
MIN_SURE = 70          # Mindestmenge fuer "gesichert"
MIN_HINT = 30          # Mindestmenge fuer "Hinweis"
HINT_Z = 2.0           # Hinweis ab so vielen Standardfehlern (1,5 gab ~4 Fehl-Hinweise je Lauf)
PERM_RUNS = 300
EXTRA_MOTIFS = ("defensiveMove",)    # wird mit ausgewertet, ist (noch) kein Fokus-Motiv
# Partiequelle (Lichess-Etiketten): Puzzles aus Partien von Titeltraegern. Kein Motiv -
# wird als eigene Zeile "Quelle" gemessen und bekommt, wenn es messbar anders liegt,
# einen eigenen Normalwert (UI-Pruefung 2026-12-19, Punkt D).
SOURCE_TOKENS = ("master", "masterVsMaster", "superGM")
SOURCE_KEY = "src:master"
SOURCE_LABEL = "Quelle: Meisterpartien"
SRC_MIN_N = 100        # Mindestmenge fuer einen eigenen Normalwert
SRC_MIN_GAP = 0.05     # ... und so weit muss die Quelle vom Normalwert abweichen

# Vorschlag fuer Motiv-Familien - vorab festgelegt, nicht aus den Daten gebildet.
FAMILIES = {
    "matt": ("Mattbilder", ("mateIn1", "mateIn2", "mateIn3", "backRankMate", "smotheredMate")),
    "doppelangriff": ("Doppelangriff und Linien",
                      ("fork", "pin", "skewer", "xRayAttack", "discoveredAttack", "doubleCheck")),
    "lenkung": ("Lenken und Raeumen",
                ("deflection", "attraction", "clearance", "interference", "capturingDefender",
                 "sacrifice")),
    "still": ("Stille Zuege", ("intermezzo", "quietMove", "zugzwang", "defensiveMove")),
    "material": ("Loses Material", ("hangingPiece", "trappedPiece")),
    "angriff": ("Angriff und Bauern",
                ("kingsideAttack", "queensideAttack", "promotion", "enPassant")),
}

Row = Tuple[int, int, Tuple[str, ...]]     # (Puzzle-Rating, geloest 0/1, Motive)


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, x))))


def fit_curve(data: Sequence[Tuple[int, int]]):
    """Logistische Loesekurve nach Puzzle-Rating (wie utm._fit_curve, leicht gedaempft)."""
    a, b = 0.8, -1.4
    for _ in range(60):
        ga, gb, haa, hab, hbb = -0.05 * (a - 0.8), -(b + 1.4), 0.05, 0.0, 1.0
        for rating, ok in data:
            z = (rating - 1700) / 400.0
            p = _sigmoid(a + b * z)
            v = p * (1 - p)
            ga += ok - p
            gb += (ok - p) * z
            haa += v
            hab += v * z
            hbb += v * z * z
        det = haa * hbb - hab * hab
        da, db_ = (ga * hbb - gb * hab) / det, (gb * haa - ga * hab) / det
        da, db_ = max(-1.0, min(1.0, da)), max(-1.0, min(1.0, db_))
        a += da
        b += db_
        if abs(da) + abs(db_) < 1e-6:
            break
    return lambda rating: _sigmoid(a + b * (rating - 1700) / 400.0)


def motif_tokens() -> List[Tuple[str, str]]:
    """Taktische Motive plus die zusaetzlich ausgewerteten (Verteidigungszug)."""
    from . import db, utm
    labels = dict((t[0], t[1]) for t in db.THEME_CATALOG)
    out = list(utm._tactical())
    have = {t for t, _ in out}
    for tok in EXTRA_MOTIFS:
        if tok not in have:
            out.append((tok, labels.get(tok, "Verteidigungszug" if tok == "defensiveMove" else tok)))
    return out


def load_rows(since: str = "", limit_id: Optional[int] = None, conn=None, with_ts: bool = False):
    """Zaehlbasis: erster Versuch je Puzzle, in zeitlicher Folge. Ohne conn wird das
    aktive Profil gelesen; Werkzeuge uebergeben eine eigene Nur-Lese-Verbindung."""
    from . import db
    wanted = {t for t, _ in motif_tokens()}

    def fetch(c):
        cols = {r[1] for r in c.execute("PRAGMA table_info(attempts)")}
        at = "COALESCE(attempt_type,'')" if "attempt_type" in cols else "''"
        return c.execute("SELECT id, puzzle_id, rating, themes, correct, ts, %s AS at "
                         "FROM attempts ORDER BY id" % at).fetchall()

    if conn is not None:
        rows = fetch(conn)
    else:
        with db.get_conn() as own:
            rows = fetch(own)
    seen, out = set(), []
    for rid, puzzle_id, rating, themes_s, correct, ts, at in rows:
        themes = (themes_s or "").split()
        if puzzle_id in seen:
            continue
        seen.add(puzzle_id)               # auch uebersprungene zaehlen als "schon gesehen"
        if "fromGames" in themes or at == "exam" or not rating:
            continue
        if limit_id is not None and rid > limit_id:
            continue
        if since and (ts or "") < since:
            continue
        ms = tuple(t for t in themes if t in wanted)
        if any(s in themes for s in SOURCE_TOKENS):
            ms = ms + (SOURCE_KEY,)
        row = (int(rating), 1 if correct else 0, ms)
        out.append((row, ts or "") if with_ts else row)
    return out


def _groups(rows: Sequence[Row], member: Dict[str, str]) -> List[Dict[str, float]]:
    """Je Versuch: {Gruppe: Gewicht}. member bildet Motiv -> Gruppe ab (Motiv selbst oder Familie)."""
    out = []
    for _rating, _ok, motifs in rows:
        k = sum(1 for m in motifs if not m.startswith("src:")) or 1
        w: Dict[str, float] = defaultdict(float)
        for m in motifs:
            g = member.get(m)
            if g:
                w[g] += 1.0 if m.startswith("src:") else 1.0 / k
        out.append(dict(w))
    return out


def _logit(p: float) -> float:
    p = min(0.999, max(0.001, p))
    return math.log(p / (1 - p))


def _shift_for(ps: Sequence[float], target: float) -> float:
    """Verschiebung d (Logit), sodass Mittel(sigmoid(logit(p) + d)) = target."""
    lo, hi = -4.0, 4.0
    for _ in range(50):
        mid = (lo + hi) / 2
        m = sum(_sigmoid(_logit(p) + mid) for p in ps) / len(ps)
        if m < target:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _stats(rows, weights, expect, keys: Iterable[str]) -> Dict[str, dict]:
    acc = {k: [0, 0.0, 0.0, 0.0, 0.0] for k in keys}     # n, w, w*ok, w*p, w^2*p(1-p)
    for i, (_rating, ok, _m) in enumerate(rows):
        for g, w in weights[i].items():
            p = expect[g][i]
            c = acc[g]
            c[0] += 1
            c[1] += w
            c[2] += w * ok
            c[3] += w * p
            c[4] += w * w * p * (1 - p)
    out = {}
    for g, (n, w, wok, wp, var) in acc.items():
        if not n or w <= 0:
            out[g] = {"n": 0, "solved": None, "normal": None, "diff": 0.0, "z": 0.0, "shrunk": 0.0}
            continue
        diff = (wok - wp) / w
        se = math.sqrt(var) / w if var > 0 else 0.0
        out[g] = {"n": n, "solved": wok / w, "normal": wp / w, "diff": diff,
                  "z": diff / se if se else 0.0, "shrunk": diff * n / (n + SHRINK_K)}
    return out


def _threshold(rows, weights, base_p, keys, runs: int, rng: random.Random) -> float:
    """Wuerfel-Schwelle: 95-%-Wert des groessten |z| ueber alle Gruppen, wenn es KEINE
    Schwaechen gibt (Ergebnisse nur nach der Loesekurve gewuerfelt)."""
    if runs <= 0:
        return 2.9
    per = [[(g, w) for g, w in weights[i].items()] for i in range(len(rows))]
    den = {k: 0.0 for k in keys}
    for i, items in enumerate(per):
        v = base_p[i] * (1 - base_p[i])
        for g, w in items:
            den[g] += w * w * v
    maxima = []
    for _ in range(runs):
        num = {k: 0.0 for k in keys}
        for i, items in enumerate(per):
            if not items:
                continue
            d = (1.0 if rng.random() < base_p[i] else 0.0) - base_p[i]
            for g, w in items:
                num[g] += w * d
        maxima.append(max((abs(num[k]) / math.sqrt(den[k]) for k in keys if den[k] > 0), default=0.0))
    maxima.sort()
    return maxima[min(len(maxima) - 1, int(0.95 * len(maxima)))]


def _level(n: int, z: float, thr: float) -> str:
    if n >= MIN_SURE and abs(z) >= thr:
        return "gesichert"
    if n >= MIN_HINT and abs(z) >= HINT_Z:
        return "hinweis"
    return "offen"


def analyse(rows: Sequence[Row], motifs: Sequence[Tuple[str, str]], runs: int = PERM_RUNS,
            seed: int = 1, leave_out: bool = True, curve=None, adjust_sources: bool = False) -> dict:
    """Auswertung je Motiv und je Familie.

    Rueckgabe: {n, curve, threshold, motifs: [..], families: [..]}; jede Zeile hat
    token, label, n, solved, normal, diff (Punkte gegen normal, 0..1), shrunk, z, level."""
    n = len(rows)
    given = curve is not None
    if (not given and n < MIN_CURVE) or n == 0:
        return {"n": n, "curve": None, "threshold": None, "motifs": [], "families": [], "sources": [],
                "reason": "Zu wenige Versuche fuer eine Loesekurve (%d von %d)." % (n, MIN_CURVE)}
    rng = random.Random(seed)
    if not given:
        curve = fit_curve([(r, ok) for r, ok, _ in rows])
    else:
        leave_out = False                 # Kurve kommt aus dem Gesamtbestand
    base_p = [curve(r) for r, _ok, _m in rows]
    labels = dict(motifs)
    keys = [t for t, _ in motifs]

    # Quelle (Meisterpartien) zuerst gegen die reine Kurve messen
    s_member = {SOURCE_KEY: SOURCE_KEY}
    s_weights = _groups(rows, s_member)
    s_stat = _stats(rows, s_weights, {SOURCE_KEY: base_p}, [SOURCE_KEY])[SOURCE_KEY]
    src_rows = [i for i, w in enumerate(s_weights) if w]
    src_set = set(src_rows)
    shift = 0.0
    if (adjust_sources and s_stat["n"] >= SRC_MIN_N and abs(s_stat["diff"]) >= SRC_MIN_GAP):
        # Die Kurve beschreibt dann nur die normalen Puzzles (sonst zieht die Quelle sie mit),
        # die Quelle bekommt eine feste Verschiebung dazu.
        if not given:
            plain = [(r, ok) for i, (r, ok, _m) in enumerate(rows) if i not in src_set]
            if len(plain) >= MIN_CURVE:
                curve = fit_curve(plain)
                base_p = [curve(r) for r, _ok, _m in rows]
                s_stat = _stats(rows, s_weights, {SOURCE_KEY: base_p}, [SOURCE_KEY])[SOURCE_KEY]
        shift = _shift_for([base_p[i] for i in src_rows], s_stat["solved"])

    def adjusted(ps: List[float]) -> List[float]:
        if not shift:
            return ps
        return [_sigmoid(_logit(p) + shift) if i in src_set else p for i, p in enumerate(ps)]

    base_adj = adjusted(base_p)

    def expectations(member: Dict[str, str], groups: Sequence[str]) -> Dict[str, List[float]]:
        exp = {}
        for g in groups:
            if leave_out:
                rest = [(r, ok) for i, (r, ok, ms) in enumerate(rows)
                        if not any(member.get(m) == g for m in ms) and not (shift and i in src_set)]
                if MIN_CURVE <= len(rest) < n:
                    c = fit_curve(rest)
                    exp[g] = adjusted([c(r) for r, _ok, _m in rows])
                    continue
            exp[g] = base_adj
        return exp

    def table(member, groups, names, thr):
        weights = _groups(rows, member)
        st = _stats(rows, weights, expectations(member, groups), groups)
        out = []
        for g in groups:
            s = st[g]
            out.append({"token": g, "label": names.get(g, g), "n": s["n"],
                        "solved": s["solved"], "normal": s["normal"], "diff": s["diff"],
                        "shrunk": s["shrunk"], "z": s["z"], "level": _level(s["n"], s["z"], thr)})
        out.sort(key=lambda x: x["shrunk"])
        return out

    m_member = {k: k for k in keys}
    thr = _threshold(rows, _groups(rows, m_member), base_adj, keys, runs, rng)
    f_member = {m: f for f, (_name, ms) in FAMILIES.items() for m in ms if m in labels}
    f_keys = [f for f in FAMILIES if any(v == f for v in f_member.values())]
    f_thr = _threshold(rows, _groups(rows, f_member), base_adj, f_keys, runs, rng)
    src = {"token": SOURCE_KEY, "label": SOURCE_LABEL, "n": s_stat["n"], "solved": s_stat["solved"],
           "normal": s_stat["normal"], "diff": s_stat["diff"], "shrunk": s_stat["shrunk"],
           "z": s_stat["z"], "level": _level(s_stat["n"], s_stat["z"], thr),
           "adjusted": bool(shift), "shift": shift}
    return {"n": n, "curve": curve, "threshold": thr, "familyThreshold": f_thr,
            "motifs": table(m_member, keys, labels, thr),
            "families": table(f_member, f_keys, {f: FAMILIES[f][0] for f in f_keys}, f_thr),
            "sources": [src] if s_stat["n"] else []}


# ----------------------------------------------------------------- fuer die Oberflaeche
# Eintraege je Datenstand (Profil, Anzahl, hoechste Versuch-Nummer) und Zeitraum. Frueher
# hielt der Speicher nur EINEN Eintrag: zwei Abrufer mit verschiedenem Zeitraum verdraengten
# sich gegenseitig, jeder Abruf rechnete neu. Die Sperre sorgt dafuer, dass gleichzeitige
# Abrufe nicht doppelt rechnen (die Rechnung haelt sonst alle anderen Endpunkte auf).
_CACHE: Dict[tuple, dict] = {}
_CACHE_STAND: list = [None]
_CACHE_LOCK = threading.Lock()


def _cache_put(stand: tuple, key: tuple, out: dict) -> dict:
    if _CACHE_STAND[0] != stand:
        _CACHE.clear()
        _CACHE_STAND[0] = stand
    _CACHE[key] = out
    return out


def report(days: int = 0) -> dict:
    """Kompakte Auswertung fuer /api/weakness. Kurve und Quellen-Korrektur aus ALLEN ersten
    Versuchen; ausgewertet werden die der letzten `days` Tage (0 = alle).
    Nur die UI-Vorschau (Schalter "gegen normal") fragt das ab; analyse() rechnet ohne
    Quellen-Korrektur, solange sie nicht ausdruecklich verlangt wird."""
    from datetime import datetime, timedelta, timezone
    from . import db
    with _CACHE_LOCK:
        return _report_locked(db, int(days or 0), datetime, timedelta, timezone)


def _report_locked(db, days, datetime, timedelta, timezone) -> dict:
    with db.get_conn() as conn:
        top = conn.execute("SELECT COUNT(*), MAX(id) FROM attempts").fetchone()
        stand = (str(getattr(db, "ACTIVE_PROFILE", "")), top[0], top[1])
        key = stand + (int(days or 0),)
        if _CACHE_STAND[0] == stand and key in _CACHE:
            return _CACHE[key]                 # Treffer: Versuche gar nicht erst laden
        rows_ts = load_rows(conn=conn, with_ts=True)
    motifs = motif_tokens()
    rows = [r for r, _ts in rows_ts]
    out = {"days": int(days or 0), "n": 0, "minCurve": MIN_CURVE, "motifs": [], "families": [],
           "sources": [], "threshold": None, "reason": ""}
    if len(rows) < MIN_CURVE:
        out["reason"] = "Noch zu wenige Versuche (%d von %d)." % (len(rows), MIN_CURVE)
        return _cache_put(stand, key, out)
    full = analyse(rows, motifs, runs=200, adjust_sources=True)
    res = full
    if days:
        since = (datetime.now(timezone.utc) - timedelta(days=int(days))).isoformat()
        sub = [r for r, ts in rows_ts if ts >= since]
        res = analyse(sub, motifs, runs=200, curve=full["curve"], adjust_sources=True) if sub else {"n": 0, "motifs": [], "families": [], "sources": [], "threshold": full["threshold"]}

    def slim(r):
        return {k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items()}
    out.update(n=res["n"], threshold=round(res.get("threshold") or full["threshold"], 3),
               motifs=[slim(r) for r in res["motifs"]], families=[slim(r) for r in res["families"]],
               sources=[slim(r) for r in res.get("sources", [])], total=full["n"])
    for f in out["families"]:                    # fuer die nach Bereichen gruppierte Liste (Vorschau "gnliste")
        f["mitglieder"] = list(FAMILIES.get(f["token"], ("", ()))[1])
    out["messband"] = mess_band(full["curve"])
    out["kandidaten"] = mess_kandidaten(out)
    return _cache_put(stand, key, out)


# ----------------------------------------------------------------- Messpuzzles (Plan 11, Schritt E)
# Steht ein Motiv oder eine Familie auf "Hinweis" (unter normal, noch nicht gesichert), kommt im
# Fokus-Training etwa jedes fuenfte Puzzle gezielt daraus: bei 50 bis 70 % Loesechance laut eigener
# Kurve (dort sagt ein Versuch am meisten aus) und gleichmaessig ueber diesen Wertungsbereich
# verteilt. So kommt das Urteil schneller. Der Fokus selbst rechnet weiter wie bisher; ein
# Messpuzzle zaehlt wie jedes andere Puzzle. Vorschau-Schalter "mess" (Marty, 25.12.2026: Variante A).
MESS_ANTEIL = 0.2
MESS_LO, MESS_HI = 0.50, 0.70
# Steht nichts auf Hinweis, kaeme nie ein Messpuzzle (Stand marty 27.12.2026: alle Motive "offen").
# Deshalb zaehlen zusaetzlich die Motive, die am deutlichsten unter normal liegen: mindestens
# MESS_Z Standardfehler, mindestens MESS_MIN_N Versuche, zusammen hoechstens MESS_MAX Kandidaten.
# Das ist eine Setzung (im Plan stand nur "auf Hinweis").
MESS_Z = 1.0
MESS_MIN_N = 20
MESS_MAX = 3


def mess_band(curve) -> Optional[List[int]]:
    """Wertungsbereich [von, bis], in dem die Loesechance laut Kurve zwischen 50 und 70 % liegt."""
    if curve is None:
        return None
    treffer = [r for r in range(600, 2801, 20) if MESS_LO <= curve(r) <= MESS_HI]
    if not treffer:
        return None
    return [treffer[0], treffer[-1]]


def mess_kandidaten(rep: dict) -> List[dict]:
    """Motive fuer Messpuzzles: selbst auf Hinweis und unter normal, oder Mitglied einer Familie,
    die auf Hinweis und unter normal steht (dann ohne die Motive, die schon gesichert sind)."""
    zeile = {m["token"]: m for m in rep.get("motifs", [])}
    out: Dict[str, dict] = {}
    for m in rep.get("motifs", []):
        if m.get("level") == "hinweis" and m.get("diff", 0) < 0:
            out[m["token"]] = {"token": m["token"], "label": m["label"], "n": m["n"], "grund": "Motiv auf Hinweis"}
    for f in rep.get("families", []):
        if f.get("level") != "hinweis" or f.get("diff", 0) >= 0:
            continue
        for tok in FAMILIES.get(f["token"], ("", ()))[1]:
            m = zeile.get(tok)
            if m is None or m.get("level") == "gesichert" or tok in out:
                continue
            out[tok] = {"token": tok, "label": m["label"], "n": m["n"],
                        "grund": "Familie %s auf Hinweis" % f["label"]}
    offen = sorted((m for m in rep.get("motifs", [])
                    if m["token"] not in out and m.get("level") == "offen" and m.get("diff", 0) < 0
                    and m.get("z", 0) <= -MESS_Z and m.get("n", 0) >= MESS_MIN_N), key=lambda m: m["z"])
    for m in offen[:max(0, MESS_MAX - len(out))]:
        out[m["token"]] = {"token": m["token"], "label": m["label"], "n": m["n"],
                           "grund": "am deutlichsten unter normal, noch offen"}
    return sorted(out.values(), key=lambda x: (x["n"], x["token"]))


def messpuzzle(collection: str = "lichess", rng: Optional[random.Random] = None) -> Optional[dict]:
    """Ein Puzzle fuer den Kandidaten mit den wenigsten Versuchen (unter den drei mit den wenigsten
    wird gewuerfelt), Wertung gleichverteilt im Messband. None, wenn es nichts zu messen gibt."""
    from . import db
    rng = rng or random
    rep = report(0)
    band, kand = rep.get("messband"), rep.get("kandidaten") or []
    if not band or not kand:
        return None
    k = rng.choice(kand[:3])
    mitte = rng.randint(band[0], band[1])
    p = db.get_random_puzzle(max(band[0], mitte - 40), min(band[1], mitte + 40), [k["token"]],
                             collection, gate=False)
    if not p:
        p = db.get_random_puzzle(band[0], band[1], [k["token"]], collection, gate=False)
    if not p:
        return None
    p["mess"] = {"token": k["token"], "label": k["label"], "grund": k["grund"], "von": band[0], "bis": band[1]}
    return p


# ----------------------------------------------------------------- erfundene Loeser
def simulate(n: int, motifs: Sequence[str], weak: Optional[Dict[str, float]] = None,
             seed: int = 1, elo: float = 1750.0, pool: Optional[Sequence[Row]] = None) -> List[Row]:
    """Erfundener Loeser mit bekannter Schwaeche: weak = {Motiv: Punkte unter normal (0..1)}.
    pool = echte Versuche als Vorlage fuer Rating und Motiv-Mischung (sonst gewuerfelt)."""
    rng = random.Random(seed)
    weak = weak or {}
    out = []
    for _ in range(n):
        if pool:
            rating, _ok, ms = pool[rng.randrange(len(pool))]
        else:
            rating = int(max(600, min(2700, rng.gauss(elo - 100, 320))))
            ms = tuple(rng.sample(list(motifs), rng.choice((1, 1, 2, 2, 3))))
        p = _sigmoid((elo - rating) / 400.0 * 1.4 + 0.2)
        p -= max((weak.get(m, 0.0) for m in ms), default=0.0)
        out.append((rating, 1 if rng.random() < max(0.02, min(0.98, p)) else 0, tuple(ms)))
    return out
