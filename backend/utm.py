"""Ultimativer Trainingsmodus (UTM).

Eigenstaendiges Modul, das sich in db.py einklinkt. Kein bestehender Code wird
geaendert; UTM liest nur (attempts + ratings) und nutzt db.get_random_puzzle
zum Ziehen. Ablauf: Kalibrieren -> Vermessen -> Fokus. Jedes taktische Motiv
wird am Ende in eine Datenlage-Stufe eingestuft, sodass der Bericht vollstaendig
ist. 3.9-kompatibel (typing.Optional, kein 'X | None' zur Laufzeit).

Endpunkte: /api/utm/next, /api/utm/status, /api/utm/report (in app.py).
"""

from __future__ import annotations

import math
import random
from collections import defaultdict
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from . import db

# ---- Konstanten (bei Bedarf hier justieren) -------------------------------
N_STABLE, N_MIN = 12, 6          # Versuche fuer 'stabil' bzw. Mindestmenge
RD_STABLE, RD_ROUGH = 80.0, 110.0  # Glicko-Unsicherheit: Grenzen der Stufen
BAND_W = 300                     # Ratingband-Breite fuer Bruchschwelle
TARGET_LOW = 0.60                # unter dieser Bandquote gilt ein Band als 'gebrochen'
BAND_MIN = 5                     # so viele Versuche muss ein Band haben, um zu zaehlen
REOPEN = 0.65                    # erst ab dieser Quote im obersten Band wird ein Motiv neu vermessen
PROBE_STEP, PROBE_WINDOW = 150, 250  # Vermessen: Schritt / Fensterbreite nach oben
FOCUS_WINDOW = 250               # Fokus: Fensterbreite an der Trainingskante
W_ELO, W_BAND, W_RECENT = 0.5, 0.4, 0.1
PRELIM_FACTOR = 0.7              # 'vorlaeufig' wird im Score gedaempft
REPEAT_P = 0.25                  # Anteil Fehler-Wiederholungen in der Fokusphase
RECENT_K = 60                    # Fenster fuer den Aktualitaets-Bonus
WEAK_MIN_SCORE = 0.15            # ab diesem Score gilt ein Motiv als Schwaeche
# v184: Elo-Defizit relativ zur eigenen Streuung (statt fester 400 Punkte)
SD_MIN = 30.0                    # Untergrenze der Streuung (sonst kippt der Massstab bei wenigen Motiven)
SD_FULL = 1.5                    # volles Defizit ab 1,5 Standardabweichungen unter dem Schnitt
RD_SHARE = 0.5                   # so viel der Messunsicherheit (RD) wird vom Abstand abgezogen
# v184: Fokus im Wechsel statt "nur der Spitzenreiter"
ROT_MIN = 0.08                   # ab diesem Score kommt ein Motiv in den Wechsel
ROT_MAX = 4                      # hoechstens so viele Motive im Wechsel
ROT_BLOCK = 5                    # so viele Puzzles am Stueck je Motiv
# Fokus-Bremse: ein Motiv kommt nur in den Fokus, wenn es AUCH seltener geloest wird,
# als es bei gleich schweren Puzzles fuer dich normal ist. Reine Auswahl, keine Elo-Wirkung.
NORMAL_MIN = 150                 # so viele Versuche braucht die Loesekurve, sonst keine Bremse
NORMAL_GAP = 0.01                # mindestens 1 Punkt unter normal
# Rueckfall: offene Motive des innersten offenen Zielscheiben-Rings (wie static/js/v188.js)
RING_THR = {1200: 0.80, 1500: 0.75, 1800: 0.65, 2100: 0.55}
RING_MIN_N = 10
RING_SHOW = 6                    # so viele zeigt/uebt der Fokus gleichzeitig

STUFE_ORDER = {"datenarm": 0, "leer": 1, "roh": 2, "vorlaeufig": 3, "stabil": 4}


# ---- Grunddaten -----------------------------------------------------------
def _tactical() -> List[Tuple[str, str]]:
    return [(t, l) for t, l in db.THEME_CATALOG
            if t not in db.PHASE_THEMES and t not in db.META_TOKENS]


_AVAIL_CACHE: dict = {}


def invalidate_stock_cache() -> None:
    """Nach einem Import aufrufen - der Puzzlebestand hat sich geaendert."""
    _AVAIL_CACHE.clear()


def _available_motifs(collection: str) -> set:
    """Motive, fuer die es im Bestand ueberhaupt Puzzles gibt.

    Frueher ein DISTINCT-JOIN ueber die gesamte puzzle_themes-Tabelle: bei
    881k Puzzles rund 5,7 s - und das bei JEDER Puzzle-Anfrage, weil
    pick_next() -> _classify() hier durchlaeuft. Gefragt ist aber nur ein
    Ja/Nein je Motiv, dafuer reicht die erste Fundstelle (LIMIT 1).
    Ergebnis wird zusaetzlich gecacht; der Bestand aendert sich nur beim Import.
    """
    toks = [t for t, _ in _tactical()]
    if not toks:
        return set()
    key = (collection, tuple(toks))
    hit = _AVAIL_CACHE.get(key)
    if hit is not None:
        return hit
    found = set()
    with db.get_conn() as conn:
        for t in toks:
            row = conn.execute(
                "SELECT 1 FROM puzzle_themes pt JOIN puzzles p ON p.id = pt.puzzle_id "
                "WHERE pt.theme = ? AND p.collection = ? LIMIT 1",
                (t, collection)).fetchone()
            if row:
                found.add(t)
    _AVAIL_CACHE[key] = found
    return found


def _attempt_bands():
    """Ein Durchlauf: pro Motiv die Ratingband-Zellen + Gesamt-Bandbasislinie.

    Profilweit, NICHT nach Sammlung gefiltert: die Bruchschwelle eines Motivs
    ist eine Eigenschaft des Spielers, nicht der Puzzledatenbank. Vorher lief
    das hier ueber 'WHERE collection = ?', waehrend db.get_ratings() (Elo/RD/n)
    schon immer profilweit war - dadurch blieb die Einstufung stehen, die
    Vermessung fiel beim Sammlungswechsel aber auf einen Bruchteil zurueck.
    """
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT themes, rating, correct FROM attempts").fetchall()
    motif_band: Dict[Tuple[str, int], List[int]] = defaultdict(lambda: [0, 0])  # n, ok
    all_band: Dict[int, List[int]] = defaultdict(lambda: [0, 0])
    tac = {t for t, _ in _tactical()}
    for r in rows:
        b = (int(r["rating"]) // BAND_W) * BAND_W
        all_band[b][0] += 1
        all_band[b][1] += int(r["correct"])
        for t in (r["themes"] or "").split():
            if t in tac:
                c = motif_band[(t, b)]
                c[0] += 1
                c[1] += int(r["correct"])
    return motif_band, all_band


def _mean_elo(ratings: dict) -> float:
    vals = [v["rating"] for v in ratings.values()
            if v.get("kind") == "theme" and v.get("n", 0) >= db.RELIABLE_N]
    return sum(vals) / len(vals) if vals else db.START_RATING


def _recent_wrong():
    """Letzte K Versuche: Gesamt-Fehlerquote + Fehlerquote je Motiv.

    Ebenfalls profilweit - sonst waere der Aktualitaets-Bonus nach einem
    Sammlungswechsel leer und alle Scores wuerden springen.
    """
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT themes, correct FROM attempts "
            "ORDER BY id DESC LIMIT ?", (RECENT_K,)).fetchall()
    tac = {t for t, _ in _tactical()}
    n = len(rows)
    ov_wrong = sum(1 for r in rows if not r["correct"]) / n if n else 0.0
    per: Dict[str, List[int]] = defaultdict(lambda: [0, 0])  # n, wrong
    for r in rows:
        for t in (r["themes"] or "").split():
            if t in tac:
                per[t][0] += 1
                per[t][1] += 0 if r["correct"] else 1
    return ov_wrong, per


# ---- Normalwert: eigene Loesequote nach Puzzle-Staerke ---------------------
_NORMAL: dict = {"key": None, "curve": None, "motifs": {}}


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, x))))


def _fit_curve(data: List[Tuple[int, int]]):
    """Logistische Kurve: Loesechance nach Rating (a + b*z, leicht gedaempft)."""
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
        da, dbb = (ga * hbb - gb * hab) / det, (gb * haa - ga * hab) / det
        da, dbb = max(-1.0, min(1.0, da)), max(-1.0, min(1.0, dbb))   # sonst kippt es bei schiefen Daten
        a += da
        b += dbb
        if abs(da) + abs(dbb) < 1e-6:
            break
    return lambda rating: _sigmoid(a + b * (rating - 1700) / 400.0)


def _normal() -> dict:
    """{curve, motifs: {token: (geloest, normal, n)}} - nur lesend, je Versuchsstand gemerkt.
    Gezaehlt wird der erste Versuch je Puzzle; Partie-Puzzles haben keine echte Wertung."""
    with db.get_conn() as conn:
        top = conn.execute("SELECT COUNT(*), MAX(id) FROM attempts").fetchone()
        key = (str(getattr(db, "ACTIVE_PROFILE", "")), top[0], top[1])
        if _NORMAL["key"] == key:
            return _NORMAL
        rows = conn.execute(
            "SELECT puzzle_id, rating, themes, correct FROM attempts ORDER BY id").fetchall()
    seen, data = set(), []
    for r in rows:
        themes = (r["themes"] or "").split()
        if r["puzzle_id"] in seen or "fromGames" in themes or not r["rating"]:
            continue
        seen.add(r["puzzle_id"])
        data.append((int(r["rating"]), int(r["correct"]), themes))
    curve, motifs = None, {}
    if len(data) >= NORMAL_MIN:
        curve = _fit_curve([(r, ok) for r, ok, _ in data])
        acc: Dict[str, List[float]] = defaultdict(lambda: [0, 0.0, 0])
        for rating, ok, themes in data:
            exp = curve(rating)
            for t in themes:
                c = acc[t]
                c[0] += ok
                c[1] += exp
                c[2] += 1
        motifs = {t: (c[0] / c[2], c[1] / c[2], c[2]) for t, c in acc.items()}
    _NORMAL.update(key=key, curve=curve, motifs=motifs)
    return _NORMAL


def solve_curve():
    """Loesechance nach Puzzle-Rating oder None (zu wenige Versuche)."""
    return _normal()["curve"]


def _below_normal(m: dict) -> bool:
    """Bremse: ohne Normalwert (zu wenige Daten) bleibt alles wie bisher."""
    return m.get("normal") is None or m["solved"] - m["normal"] <= -NORMAL_GAP


def ring_open(cls: dict) -> Tuple[Optional[int], List[dict]]:
    """Innerster Zielscheiben-Ring, der noch nicht abgeschlossen ist, und seine offenen
    Motive (Quote unter der Schwelle oder zu wenig Versuche), wenigste Versuche zuerst."""
    motifs = [v for k, v in cls.items() if k != "_meta" and v["stufe"] != "datenarm"]
    for band in sorted(RING_THR):
        offen = []
        for m in motifs:
            c = next((x for x in m["cells"] if x["band"] == band), None)
            n, acc = (c["n"], c["acc"]) if c else (0, 0.0)
            if n < RING_MIN_N or acc < RING_THR[band]:
                offen.append((n, m["label"], m))
        if offen:
            offen.sort(key=lambda x: (x[0], x[1]))
            return band, [x[2] for x in offen]
    return None, []


# ---- Einstufung + Bruchschwelle ------------------------------------------
def _stufe(n: int, available: bool) -> str:
    # Einstufung rein ueber die Datenmenge. Glicko-RD taugt hier NICHT als Gate:
    # sie waechst bei Inaktivitaet und wuerde gut gesampelte Motive faelschlich
    # als 'roh' abstempeln. RD bleibt nur informativ im Dossier.
    if not available:
        return "datenarm"
    if n <= 0:
        return "leer"
    if n < N_MIN:
        return "roh"
    if n < N_STABLE:
        return "vorlaeufig"
    return "stabil"


def _breakpoint(token: str, motif_band):
    """Niedrigstes Band, in dem die Quote unter TARGET_LOW faellt (n>=BAND_MIN).
    Rueckgabe: (B oder None, top_probed_band oder None, cells)."""
    cells = sorted((b, c[0], c[1]) for (t, b), c in motif_band.items() if t == token)
    bp = None
    for b, n, ok in cells:
        if n >= BAND_MIN and ok / n < TARGET_LOW:
            bp = b
            break
    top_probed = None
    for b, n, ok in cells:
        if n >= BAND_MIN:
            top_probed = b
    return bp, top_probed, cells


def _classify(collection: str) -> dict:
    ratings = db.get_ratings()
    theme_r = {k: v for k, v in ratings.items() if v.get("kind") == "theme"}
    # 'collection' zaehlt hier NUR noch fuer den Puzzlebestand (was ist in
    # dieser Sammlung ueberhaupt trainierbar -> Stufe 'datenarm').
    # Leistungsdaten sind profilweit.
    available = _available_motifs(collection)
    motif_band, all_band = _attempt_bands()
    mean_elo = _mean_elo(ratings)
    ov_wrong, recent = _recent_wrong()

    all_acc = {b: (c[1] / c[0] if c[0] else None) for b, c in all_band.items()}
    normal = _normal()["motifs"]

    # v184: Streuung der eigenen Motiv-Elos (nur eingestufte Motive)
    spread_vals = [v["rating"] for v in theme_r.values() if v.get("n", 0) >= N_MIN]
    if len(spread_vals) >= 3:
        mu = sum(spread_vals) / len(spread_vals)
        sd = (sum((x - mu) ** 2 for x in spread_vals) / (len(spread_vals) - 1)) ** 0.5
    else:
        sd = 0.0
    sd = max(SD_MIN, sd)

    out = {}
    for token, label in _tactical():
        r = theme_r.get(token)
        n = r["n"] if r else 0
        rd = r["rd"] if r else db.MAX_RD
        elo = r["rating"] if r else None
        stufe = _stufe(n, token in available)
        bp, top_probed, cells = _breakpoint(token, motif_band)

        # eloDefizit
        # v184: Abstand zum Schnitt minus Messunsicherheit, gemessen in eigenen
        # Standardabweichungen. Frueher: (Schnitt - Elo) / 400 -> bei eng
        # beieinanderliegenden Motiven fast immer 0.
        elo_def = 0.0
        if elo is not None:
            gap = (mean_elo - elo) - RD_SHARE * (rd if r else 0.0)
            elo_def = max(0.0, min(1.0, gap / (SD_FULL * sd)))

        # bandDefizit: wie stark liegst du in diesem Motiv unter deinem eigenen
        # Bandschnitt (trennt echte Motivschwaeche vom reinen Rating-Effekt).
        # Zwei Muster, je Maximum: (a) gleichmaessige Schwaeche = Mittel ueber
        # alle Baender; (b) Klippe = Lücke im obersten belastbaren Band (sonst
        # wuerde ein 'unten perfekt, oben Absturz'-Motiv weggemittelt).
        num = den = 0.0
        for b, bn, bok in cells:
            base = all_acc.get(b)
            if bn >= 3 and base is not None:
                num += (base - bok / bn) * bn
                den += bn
        avg_def = max(0.0, min(1.0, (num / den) / 0.4)) if den else 0.0
        top_def = 0.0
        rel = [(b, bn, bok) for b, bn, bok in cells if bn >= BAND_MIN]
        if rel:
            b, bn, bok = rel[-1]
            base = all_acc.get(b)
            if base is not None:
                top_def = max(0.0, min(1.0, (base - bok / bn) / 0.4))
        band_def = max(avg_def, top_def)

        # Aktualitaet
        rn, rw = recent.get(token, [0, 0])
        akt = 0.0
        if rn >= 3:
            akt = max(0.0, min(1.0, ((rw / rn) - ov_wrong) / 0.5))

        score = W_ELO * elo_def + W_BAND * band_def + W_RECENT * akt
        if stufe == "vorlaeufig":
            score *= PRELIM_FACTOR
        if stufe in ("leer", "roh", "datenarm"):
            score = 0.0  # nicht als Schwaeche werten, bis Daten reichen

        out[token] = {
            "token": token, "label": label, "stufe": stufe,
            "elo": round(elo) if elo is not None else None,
            "rd": round(rd) if r else None, "n": n,
            "breakpoint": bp, "topProbed": top_probed,
            "eloDef": round(elo_def, 2), "bandDef": round(band_def, 2),
            "akt": round(akt, 2), "score": round(score, 3),
            "solved": round(normal[token][0], 3) if token in normal else None,
            "normal": round(normal[token][1], 3) if token in normal else None,
            "cells": [{"band": b, "n": bn, "acc": round(bok / bn, 2)}
                      for b, bn, bok in cells],
        }
    out["_meta"] = {"meanElo": round(mean_elo), "eloSpread": round(sd), "bandBaseline": {
        b: round(a, 2) for b, a in all_acc.items() if a is not None}}
    return out


# ---- Phasen-Automat -------------------------------------------------------
def _phase(cls: dict):
    """(phase, target_token). Kalibrieren -> Vermessen -> Fokus."""
    motifs = [v for k, v in cls.items() if k != "_meta"]

    # Kalibrieren nur fuer echt datenarme Motive (n < N_MIN). 'vorlaeufig' ist
    # bereits nutzbar (gedaempfter Score) und blockiert die Fokusphase nicht -
    # sonst blieben bekannte Schwaechen untrainiert, bis alle 26 Motive n>=12
    # haben. Der Feinschliff auf 'stabil' passiert im Fokus von selbst.
    calib = [m for m in motifs if m["stufe"] in ("leer", "roh")]
    if calib:
        calib.sort(key=lambda m: (m["n"], -(m["rd"] or 0)))
        return "kalibrieren", calib[0]["token"]

    # 'stabil'-Motive, deren Verhalten nach oben noch nicht vermessen ist:
    # Bruchschwelle unbekannt UND oberhalb der Elo noch kein belastbares Band.
    measure = _unmeasured(cls)
    if measure:
        return "vermessen", measure[0]["token"]

    # Fokus: hoechster Schwaeche-Score
    weak = [m for m in motifs if m["score"] >= WEAK_MIN_SCORE
            and m["stufe"] in ("stabil", "vorlaeufig") and _below_normal(m)]
    weak.sort(key=lambda m: -m["score"])
    if weak:
        return "fokus", weak[0]["token"]
    pool, _ring = focus_pool(cls)
    if pool:
        return "fokus", pool[0]["token"]
    # alle Ringe fertig und nichts schwach -> schwaechste Elo als Dauer-Feinschliff
    stabil = [m for m in motifs if m["stufe"] == "stabil"]
    if stabil:
        stabil.sort(key=lambda m: (m["elo"] or 9999))
        return "fokus", stabil[0]["token"]
    return "fokus", None


def _last_target() -> Optional[set]:
    """Motive des letzten Versuchs - profilweit, damit der Anti-Tunnel-Schutz
    beim Sammlungswechsel nicht ins Leere greift."""
    with db.get_conn() as conn:
        r = conn.execute(
            "SELECT themes FROM attempts ORDER BY id DESC LIMIT 1").fetchone()
    return set((r["themes"] or "").split()) if r else None


def _window(phase: str, m: dict):
    elo = m["elo"] or db.START_RATING
    if phase == "kalibrieren":
        return int(elo - 130), int(elo + 130)
    if phase == "vermessen":
        base = m["topProbed"]
        lo = int((base + BAND_W) if base is not None else elo)
        lo = max(lo, int(elo))
        return lo, lo + PROBE_WINDOW
    # fokus: an der Trainingskante
    if m["breakpoint"] is not None:
        lo = int(m["breakpoint"])
    else:
        lo = int(elo + db.ELO_GATE_WINDOW - FOCUS_WINDOW)
    return lo, lo + FOCUS_WINDOW


# ---- v184: Wechsel der Fokus-Motive --------------------------------------
_ROT: dict = {"token": None, "left": 0}


def _reset_profile_state() -> None:
    """F5: Fokus-Wechsel und Normalwert gehoeren zum Profil."""
    _ROT["token"], _ROT["left"] = None, 0
    _NORMAL.update(key=None, curve=None, motifs={})


db.core.on_profile_change(_reset_profile_state)


def rotation_pool(cls: dict) -> List[dict]:
    """Motive im Wechsel: Score >= ROT_MIN, hoechstens ROT_MAX, staerkster zuerst."""
    pool = [v for k, v in cls.items() if k != "_meta"
            and v["stufe"] in ("stabil", "vorlaeufig") and v["score"] >= ROT_MIN
            and _below_normal(v)]
    pool.sort(key=lambda m: -m["score"])
    return pool[:ROT_MAX]


def focus_pool(cls: dict) -> Tuple[List[dict], Optional[int]]:
    """(Motive, Ring). Schwaechen zuerst; gibt es keine, die offenen Motive des Rings."""
    weak = rotation_pool(cls)
    if weak:
        return weak, None
    band, offen = ring_open(cls)
    return offen[:RING_SHOW], band


def _rotate_ring(pool: List[dict]) -> str:
    """Ring-Motive reihum: zufaellig, nie zweimal hintereinander dasselbe."""
    cand = [m["token"] for m in pool if m["token"] != _ROT["token"]] or [pool[0]["token"]]
    pick = random.choice(cand)
    _ROT.update(token=pick, left=0)
    return pick


def _rotate(cls: dict, fallback: Optional[str]) -> Tuple[Optional[str], bool]:
    """Naechstes Fokus-Motiv. Bleibt ROT_BLOCK Puzzles beim selben Motiv, dann
    neue Wahl - gewichtet nach Score, nicht zweimal hintereinander dasselbe.
    Rueckgabe: (token, rotiert?)."""
    pool = rotation_pool(cls)
    if len(pool) < 2:
        _ROT.update(token=None, left=0)
        return fallback, False
    toks = [m["token"] for m in pool]
    if _ROT["token"] in toks and _ROT["left"] > 0:
        _ROT["left"] -= 1
        return _ROT["token"], True
    cand = [m for m in pool if m["token"] != _ROT["token"]] or pool
    total = sum(m["score"] for m in cand)
    x = random.random() * total
    pick = cand[-1]["token"]
    for m in cand:
        x -= m["score"]
        if x <= 0:
            pick = m["token"]
            break
    _ROT.update(token=pick, left=ROT_BLOCK - 1)
    return pick, True


# ---- Oeffentliche API -----------------------------------------------------
def pick_mess(collection: str = "lichess") -> Optional[dict]:
    """Messpuzzle fuer einen Schwaeche-Kandidaten (weakness.messpuzzle), nur in der Fokusphase.
    Traegt dieselben Felder wie ein normales Fokus-Puzzle; der Fokus selbst bleibt unberuehrt."""
    cls = _classify(collection)
    phase, token = _phase(cls)
    if phase != "fokus":
        return None
    from . import weakness
    p = weakness.messpuzzle(collection)
    if not p:
        return None
    p.update({"utmPhase": phase, "utmMotif": token, "utmRepeat": False,
              "utmFrom": p["mess"]["von"], "utmTo": p["mess"]["bis"],
              "utmProgress": _progress(cls), "utmBars": _snapshot(cls, phase, token)})
    return p


def pick_next(collection: str = "lichess") -> Optional[dict]:
    cls = _classify(collection)
    phase, token = _phase(cls)
    rotated, ring = False, None
    if phase == "fokus":
        pool, ring = focus_pool(cls)
        if ring is not None:
            token, rotated = _rotate_ring(pool), True
        else:
            token, rotated = _rotate(cls, token)

    # Fehler-Wiederholung in der Fokusphase
    if phase == "fokus" and random.random() < REPEAT_P:
        rep = db.get_mistake_puzzle(collection)
        if rep:
            rep.update({"utmPhase": "fokus", "utmMotif": token,
                        "utmRepeat": True, "utmFrom": None, "utmTo": None,
                        "utmProgress": _progress(cls),
                        "utmBars": _snapshot(cls, phase, token)})
            return rep

    if token is None:
        p = db.get_random_puzzle(0, 4000, None, collection, gate=False)
        if p:
            p.update({"utmPhase": phase, "utmMotif": None, "utmRepeat": False,
                      "utmProgress": _progress(cls),
                      "utmBars": _snapshot(cls, phase, None)})
        return p

    m = cls[token]
    lo, hi = _window(phase, m) if ring is None else (ring, ring + BAND_W - 1)
    lo = max(400, lo)
    hi = min(3200, max(hi, lo + 100))

    # Anti-Tunnel: gleiches Motiv wie letzter Versuch + enger Zweitplatzierter -> tauschen
    # (v184: nur noch ohne Wechsel - der Wechsel bleibt absichtlich ein paar Puzzles beim Motiv)
    if phase == "fokus" and not rotated:
        last = _last_target()
        if last and token in last:
            ranked = sorted(
                (v for k, v in cls.items() if k != "_meta"
                 and v["stufe"] in ("stabil", "vorlaeufig") and _below_normal(v)),
                key=lambda x: -x["score"])
            if len(ranked) >= 2 and ranked[0]["token"] == token \
                    and ranked[1]["score"] >= ranked[0]["score"] - 0.05:
                token = ranked[1]["token"]
                m = cls[token]
                lo, hi = _window(phase, m)
                lo = max(400, lo); hi = min(3200, max(hi, lo + 100))

    p = db.get_random_puzzle(lo, hi, [token], collection, gate=False)
    if not p:                                   # Fenster leer -> Motiv ohne Ratinggrenze
        p = db.get_random_puzzle(0, 4000, [token], collection, gate=False)
    if not p:                                   # Motiv gar nicht ziehbar -> irgendein Puzzle
        p = db.get_random_puzzle(0, 4000, None, collection, gate=False)
    if p:
        p.update({"utmPhase": phase, "utmMotif": token, "utmRepeat": False,
                  "utmFrom": lo, "utmTo": hi, "utmProgress": _progress(cls),
                  "utmBars": _snapshot(cls, phase, token)})
    return p


def _progress(cls: dict) -> dict:
    motifs = [v for k, v in cls.items() if k != "_meta"]
    total = sum(1 for m in motifs if m["stufe"] != "datenarm")
    stabil = sum(1 for m in motifs if m["stufe"] == "stabil")
    return {"stabil": stabil, "total": total}


def _resolved(m: dict) -> bool:
    """Bruchschwelle eines Motivs gilt als bestimmt, wenn ein Band unter
    TARGET_LOW gefunden wurde ODER oberhalb der Elo belastbar gemessen ist."""
    if m["stufe"] != "stabil":
        return False
    if m["breakpoint"] is not None:
        return True
    elo = m["elo"] or db.START_RATING
    if m["topProbed"] is None:
        return False
    if m["topProbed"] >= elo:
        return True
    # 60 bis 65 % im obersten Band: die Grenze liegt praktisch hier. Sonst oeffnet ein
    # einziges richtiges Puzzle ein fertiges Motiv wieder (Ablenkung, 8/14 -> 9/15).
    top = [c for c in m["cells"] if c["band"] == m["topProbed"]]
    return bool(top) and top[0]["acc"] < REOPEN


def _unmeasured(cls: dict) -> list:
    """Eingestufte Motive, deren Grenze (noch oder wieder) unbekannt ist, hoechste Elo zuerst."""
    out = [m for k, m in cls.items()
           if k != "_meta" and m["stufe"] == "stabil" and not _resolved(m)]
    out.sort(key=lambda m: -(m["elo"] or 0))
    return out


def _measure_info(m: dict) -> dict:
    """Warum offen und was fehlt: oberstes gemessenes Band, naechstes Band, Versuche dort."""
    cells = {c["band"]: c for c in m["cells"]}
    top = cells.get(m["topProbed"]) or {}
    nxt = (_window("vermessen", m)[0] // BAND_W) * BAND_W
    have = (cells.get(nxt) or {}).get("n", 0)
    return {"token": m["token"], "label": m["label"], "elo": m["elo"],
            "band": m["topProbed"], "acc": top.get("acc"), "n": top.get("n"),
            "next": nxt, "have": have, "total": BAND_MIN, "need": max(1, BAND_MIN - have)}


def _snapshot(cls: dict, phase: str, token: Optional[str]) -> dict:
    """Zwei Fortschrittsbalken + Detail zum aktuellen Motiv (fuer die UI)."""
    motifs = [v for k, v in cls.items() if k != "_meta"]
    avail = [m for m in motifs if m["stufe"] != "datenarm"]
    total = len(avail)
    stabil = [m for m in avail if m["stufe"] == "stabil"]
    mea_done = sum(1 for m in stabil if _resolved(m))

    cur = None
    if token and token in cls:
        m = cls[token]
        if phase == "kalibrieren":
            need = max(0, N_STABLE - m["n"])
            eta = ("noch %d Aufgaben bis stabil" % need) if need else "gleich stabil"
        elif phase == "vermessen":
            eta = "Bruchschwelle wird bestimmt \u2013 spaetestens nach %d " \
                  "Aufgaben im naechsten Bereich" % BAND_MIN
        else:
            eta = "Schwaeche wird trainiert"
        cur = {"label": m["label"], "stufe": m["stufe"], "n": m["n"], "eta": eta}

    return {
        "einstufung": {"done": len(stabil), "total": total},
        "vermessung": {"done": mea_done, "total": len(stabil)},
        "current": cur,
    }


def status(collection: str = "lichess") -> dict:
    cls = _classify(collection)
    phase, token = _phase(cls)
    label = cls[token]["label"] if token and token in cls else None
    counts = defaultdict(int)
    for k, v in cls.items():
        if k != "_meta":
            counts[v["stufe"]] += 1
    return {"phase": phase, "targetMotif": token, "targetLabel": label,
            "meanElo": cls["_meta"]["meanElo"], "counts": dict(counts),
            "scope": "profil",
            "progress": _progress(cls), "bars": _snapshot(cls, phase, token)}


def _verdict(m: dict, mean_elo: float) -> str:
    if m["stufe"] == "datenarm":
        return "datenarm"
    if m["stufe"] in ("leer", "roh"):
        return "unklar"
    if m["score"] >= WEAK_MIN_SCORE:
        return "schwach"
    if m["elo"] is not None and m["elo"] >= mean_elo + 120 and m["stufe"] == "stabil":
        return "stark"
    return "neutral"


def build_report(collection: str = "lichess") -> dict:
    cls = _classify(collection)
    mean_elo = cls["_meta"]["meanElo"]
    phase, token = _phase(cls)

    motifs = []
    for k, v in cls.items():
        if k == "_meta":
            continue
        v = dict(v)
        v["verdict"] = _verdict(v, mean_elo)
        motifs.append(v)

    # Sortierung fuers Dossier: Schwaechen zuerst (Score), dann nach Elo
    rank = {"schwach": 0, "unklar": 1, "neutral": 2, "stark": 3, "datenarm": 4}
    motifs.sort(key=lambda m: (rank[m["verdict"]], -m["score"],
                               (m["elo"] if m["elo"] is not None else 9999)))

    weaknesses = [
        {"token": m["token"], "label": m["label"], "elo": m["elo"],
         "breakpoint": m["breakpoint"], "stufe": m["stufe"],
         "score": m["score"], "n": m["n"]}
        for m in motifs if m["verdict"] == "schwach"]

    # Trainingswarteschlange: was Fokus als naechstes ansteuert (v184: die Motive im Wechsel)
    # Fokus-Bremse: nur Schwaechen unter dem Normalwert, sonst der offene Zielscheiben-Ring
    pool = rotation_pool(cls) if phase in ("fokus", "vermessen") else []
    ring = None
    if len(pool) >= 2:
        queue = [m["label"] for m in pool]
    else:
        queue = [w["label"] for w in weaknesses if _below_normal(cls[w["token"]])][:6] \
            or [m["label"] for m in pool]
    if not queue:
        ring, offen = ring_open(cls)
        queue = [m["label"] for m in offen[:RING_SHOW]]
    if not queue:
        stabil = sorted((m for m in motifs if m["stufe"] == "stabil"),
                        key=lambda m: (m["elo"] or 9999))
        queue = [m["label"] for m in stabil[:6]]

    return {
        "ts": datetime.now(timezone.utc).isoformat(),
        "collection": collection,
        "scope": "profil",   # Leistungsdaten profilweit, nur Puzzlebestand je Sammlung
        "meanElo": mean_elo,
        "phase": phase,
        "targetMotif": token,
        "progress": _progress(cls),
        "bars": _snapshot(cls, phase, token),
        "remeasure": [_measure_info(m) for m in _unmeasured(cls)],
        "dossier": [
            {"token": m["token"], "label": m["label"], "stufe": m["stufe"],
             "elo": m["elo"], "rd": m["rd"], "n": m["n"],
             "breakpoint": m["breakpoint"], "verdict": m["verdict"],
             "score": m["score"], "solved": m["solved"], "normal": m["normal"],
             "cells": m["cells"]}
            for m in motifs],
        "weaknesses": weaknesses,
        "queue": queue,
        "queueRing": ring,   # Zahl = Fokus kommt aus diesem Zielscheiben-Ring, sonst None
    }


# ---- Selbsttest (ohne Frontend): python utm.py ---------------------------
if __name__ == "__main__":
    coll = "lichess"
    st = status(coll)
    print("UTM Status:", st["phase"], "->", st["targetLabel"],
          "| meanElo", st["meanElo"], "| Stufen", st["counts"],
          "| stabil %d/%d" % (st["progress"]["stabil"], st["progress"]["total"]))

    rep = build_report(coll)
    print("\nSchwaechen (%d):" % len(rep["weaknesses"]))
    for w in rep["weaknesses"]:
        bp = ("ab %d" % w["breakpoint"]) if w["breakpoint"] else "keine Schwelle"
        print("  %-22s Elo %-5s %-10s Score %.2f  n=%d  Stufe %s"
              % (w["label"], w["elo"], bp, w["score"], w["n"], w["stufe"]))

    print("\nDossier (Auszug, Schwaechen zuerst):")
    for m in rep["dossier"][:14]:
        print("  %-22s %-10s Elo %-5s n=%-3d %s"
              % (m["label"], m["stufe"], m["elo"], m["n"], m["verdict"]))

    print("\nTrainingswarteschlange:", " > ".join(rep["queue"]))

    print("\nProbelauf pick_next (5x, ohne Speichern):")
    for _ in range(5):
        p = pick_next(coll)
        if not p:
            print("  (kein Puzzle)")
            continue
        print("  Phase %-11s Motiv %-16s Fenster %s-%s  Rating %-4d id %s%s"
              % (p.get("utmPhase"), p.get("utmMotif"),
                 p.get("utmFrom"), p.get("utmTo"), p["rating"], p["id"],
                 "  [Wiederholung]" if p.get("utmRepeat") else ""))
