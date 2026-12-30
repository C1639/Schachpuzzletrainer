"""Minigames: Endspiel-Matt, Kalkulation, Eroeffnungsauswertung.

Enthaelt die Logik UND einen fertigen APIRouter (prefix /api/drill),
eingebunden in app.py.

Ergebnisse landen in einer EIGENEN Tabelle (drill_attempts) und fliessen
bewusst NICHT in Motiv-Elo, Ledger oder UTM ein - sonst wuerde ein
Endspiel-Drill die Taktik-Bruchschwellen verwaessern.

Python 3.9-kompatibel.
"""

from __future__ import annotations

import logging
import io
import json
import random
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any

from . import db
from . import engine
from . import drill_positions as DP

_log = logging.getLogger("puzzletrainer.drills")

# FastAPI ist NUR fuer die Endpunkte noetig. Die Logik (Abtausch, Kalkulation,
# Endspiel, Eroeffnung) muss auch ohne laufen, damit der Selbsttest (tools/diagnose.py drills) in
# jedem Interpreter funktioniert - auch in einem, der das Webframework nicht
# installiert hat.
try:
    from fastapi import APIRouter, HTTPException
    from pydantic import BaseModel
    HAVE_FASTAPI = True
except ImportError:                                   # pip install fastapi
    HAVE_FASTAPI = False

    class HTTPException(Exception):
        """Ersatz, damit die Logik dieselben Fehler wirft wie im Webbetrieb."""
        def __init__(self, status_code, detail=""):
            super().__init__("%s: %s" % (status_code, detail))
            self.status_code = status_code
            self.detail = detail

    class BaseModel(object):
        """Platzhalter - im Testbetrieb werden die Modelle nicht benutzt."""
        def __init__(self, **kwargs):
            for k, v in kwargs.items():
                setattr(self, k, v)

    class APIRouter(object):
        """No-op-Router: die Dekoratoren geben die Funktion unveraendert zurueck."""
        def __init__(self, **kwargs):
            pass

        def _deco(self, *args, **kwargs):
            def wrap(fn):
                return fn
            return wrap

        get = post = put = delete = _deco

try:
    import chess
    import chess.pgn
    import chess.polyglot          # muss hier stehen, nicht in der Funktion:
    HAVE_CHESS = True              # ein Import IN analyse_opening macht 'chess'
except ImportError:                # dort lokal -> UnboundLocalError
    HAVE_CHESS = False

router = APIRouter(prefix="/api/drill", tags=["drill"])

# Figurenwerte fuer die Abtauschrechnung (Hundertstelbauern)
PIECE_VALUE = {1: 100, 2: 320, 3: 330, 4: 500, 5: 900, 6: 20000}

# Ab diesem Bewertungsverlust gilt ein Zug als echter Fehler und nicht mehr
# als gleichwertige Alternative. Verhindert das X fuer Zuege, die nur knapp
# ausserhalb der Top 3 liegen.
CALC_TOLERANCE_CP = 30

# Eroeffnung: ab diesem Abfall gilt ein Zug als Bruchstelle
OPENING_DROP_CP = 100


# ============================================================ Datenmodell
def init_db() -> None:
    engine.init_cache()
    with db.get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS drill_positions (
                id          TEXT PRIMARY KEY,
                kind        TEXT NOT NULL,      -- endgame | calc | opening
                subkind     TEXT DEFAULT '',    -- see | best | ''
                name        TEXT NOT NULL,
                fen         TEXT DEFAULT '',
                pgn         TEXT DEFAULT '',
                square      TEXT DEFAULT '',
                par         INTEGER,
                explanation TEXT DEFAULT '',
                source      TEXT DEFAULT '',
                license     TEXT DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_drillpos_kind ON drill_positions(kind);

            CREATE TABLE IF NOT EXISTS drill_attempts (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                ts          TEXT NOT NULL,
                kind        TEXT NOT NULL,
                position_id TEXT NOT NULL,
                correct     INTEGER NOT NULL,
                detail      TEXT DEFAULT ''     -- JSON
            );
            CREATE INDEX IF NOT EXISTS idx_drillatt_kind ON drill_attempts(kind, ts);
        """)
    seed_examples()


def seed_examples() -> None:
    """Legt die Beispielstellungen an.

    INSERT OR IGNORE statt "nur wenn Tabelle leer": so tauchen spaeter
    ergaenzte Beispiele auch in bestehenden Installationen auf, ohne dass
    eigene Stellungen ueberschrieben werden.
    """
    with db.get_conn() as conn:
        rows = []
        for p in DP.ENDGAME:
            rows.append((p["id"], "endgame", "", p["name"], p["fen"], "", "",
                         p.get("par"), p["explanation"], p["source"], p["license"]))
        for p in DP.CALC:
            rows.append((p["id"], "calc", p["kind"], p["name"], p["fen"], "",
                         p.get("square", ""), None, p["explanation"],
                         p["source"], p["license"]))
        for p in DP.OPENING:
            rows.append((p["id"], "opening", "", p["name"], "", p["pgn"], "",
                         None, p["explanation"], p["source"], p["license"]))
        conn.executemany(
            "INSERT OR IGNORE INTO drill_positions "
            "(id, kind, subkind, name, fen, pgn, square, par, explanation, source, license) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)", rows)


def record(kind: str, position_id: str, correct: bool, detail: Any = None) -> None:
    with db.get_conn() as conn:
        conn.execute(
            "INSERT INTO drill_attempts (ts, kind, position_id, correct, detail) "
            "VALUES (?,?,?,?,?)",
            (datetime.now(timezone.utc).isoformat(), kind, position_id,
             1 if correct else 0, json.dumps(detail or {})))


def _pos(position_id: str) -> Dict[str, Any]:
    with db.get_conn() as conn:
        row = conn.execute("SELECT * FROM drill_positions WHERE id=?",
                           (position_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Stellung nicht gefunden: %s" % position_id)
    return dict(row)


# ==================================================== 1) Abtauschrechnung (SEE)
# Braucht KEINE Engine - reine Rechnung, dadurch eindeutig und sofort.
def least_valuable_attacker(board, square: int, color: bool):
    """Billigster legaler Schlagzug auf 'square' fuer 'color'."""
    best, best_val = None, None
    for src in board.attackers(color, square):
        piece = board.piece_at(src)
        if piece is None:
            continue
        val = PIECE_VALUE[piece.piece_type]
        if best_val is not None and val >= best_val:
            continue
        move = chess.Move(src, square)
        if piece.piece_type == chess.PAWN and chess.square_rank(square) in (0, 7):
            move = chess.Move(src, square, promotion=chess.QUEEN)
        if move in board.legal_moves:
            best, best_val = move, val
    return best


def see(board, square: int) -> int:
    """Statische Abtauschbewertung auf 'square' aus Sicht der Seite am Zug.

    Rekursiv nach dem Standardverfahren: billigster Angreifer schlaegt, danach
    darf die Gegenseite abbrechen (deshalb max(0, ...)). Roentgenangriffe
    ergeben sich automatisch, weil auf einer Brettkopie wirklich gezogen wird.
    """
    target = board.piece_at(square)
    if target is None:
        return 0
    move = least_valuable_attacker(board, square, board.turn)
    if move is None:
        return 0
    gain = PIECE_VALUE[target.piece_type]
    nxt = board.copy(stack=False)
    nxt.push(move)
    return max(0, gain - see(nxt, square))


def evaluate_see(fen: str, square_name: str, answer: str) -> Dict[str, Any]:
    """answer: 'schlagen' oder 'nicht'. Bewertung rein rechnerisch."""
    board = chess.Board(fen)
    square = chess.parse_square(square_name)
    value = see(board, square)
    should = value > 0
    chose = str(answer).lower().startswith("s")
    first = least_valuable_attacker(board, square, board.turn)
    san_first = board.san(first) if first else None
    if should:
        note = ("Mit %s beginnen - der Abtausch gewinnt %d Hundertstelbauern."
                % (san_first, value))
    else:
        note = ("Der billigste Angreifer waere %s, aber der Abtausch bringt "
                "materiell nichts ein." % san_first)
    return {
        "correct": chose == should,
        "see": value,
        "should": "schlagen" if should else "nicht schlagen",
        # Achtung: das ist der BILLIGSTE ANGREIFER, keine Empfehlung. Bei
        # "nicht schlagen" ist es der Zug, den man gerade NICHT machen soll.
        "firstCapture": san_first,
        "recommended": should,
        # Die Abtauschrechnung zaehlt nur Material. Schach, Fesselung oder
        # Mattdrohung fliessen NICHT ein - dafuer ist die Bestzug-Aufgabe da.
        "materialOnly": True,
        "note": note,
    }


# -------------------------------------------------- Zufallsaufgabe Kalkulation
def _see_candidates(board) -> List[int]:
    """Felder, auf denen ein Abtausch ueberhaupt eine Frage ist.

    Nur gegnerische Steine, die angegriffen UND gedeckt sind - ungedeckte
    Figuren sind keine Rechenaufgabe, sondern geschenkt.
    """
    out = []
    for sq in chess.SQUARES:
        piece = board.piece_at(sq)
        if piece is None or piece.color == board.turn:
            continue
        if not board.attackers(board.turn, sq):
            continue
        if not board.attackers(not board.turn, sq):
            continue
        if least_valuable_attacker(board, sq, board.turn) is None:
            continue
        out.append(sq)
    return out


def pick_calc_task(collection: str = "lichess", min_rating: int = 0,
                   max_rating: int = 4000, tries: int = 12,
                   kind: str = "auto") -> Dict[str, Any]:
    """Zufaellige Aufgabe aus dem Puzzlebestand.

    kind="see"  -> gezielt nach einer Abtauschstellung suchen (mehr Versuche,
                   weil nicht jede Stellung ein umkaempftes Feld hat)
    kind="best" -> immer nach dem besten Zug fragen
    kind="auto" -> Muenzwurf, wenn ein umkaempftes Feld vorhanden ist
    """
    if kind == "see":
        tries = max(tries, 40)
    # Stille Zuege: Lichess markiert sie mit dem Thema "quietMove". Das sind
    # die Aufgaben, bei denen kein Schlagen und kein Schach die Loesung ist -
    # erfahrungsgemaess die groesste Luecke beim Rechnen.
    themes = ["quietMove"] if kind == "quiet" else []
    for _ in range(tries):
        pz = db.get_random_puzzle(min_rating, max_rating, themes, collection,
                                  gate=False, avoid_days=0)
        if not pz:
            continue
        board = chess.Board(pz["fen"])
        moves = pz["moves"]
        if (pz.get("firstmove") or "opponent") == "opponent" and moves:
            try:
                board.push(chess.Move.from_uci(moves[0]))
            except Exception as e:  # noqa: BLE001
                _log.debug("Zug/Stellung uebersprungen: %s", e)
                continue
        if board.is_game_over():
            continue
        cands = _see_candidates(board)
        if kind == "see" and not cands:
            continue                     # weitersuchen, bis eine passt
        if cands and (kind == "see" or (kind == "auto" and random.random() < 0.5)):
            sq = random.choice(cands)
            att = sorted(chess.square_name(a)
                         for a in board.attackers(board.turn, sq))
            deff = sorted(chess.square_name(d)
                          for d in board.attackers(not board.turn, sq))
            return {"kind": "see", "fen": board.fen(),
                    "square": chess.square_name(sq), "puzzleId": pz["id"],
                    "rating": pz["rating"],
                    "attackers": att, "defenders": deff}
        if kind == "see":
            continue                     # bei "see" niemals auf best ausweichen
        return {"kind": "best", "fen": board.fen(), "square": None,
                "quiet": kind == "quiet",
                "puzzleId": pz["id"], "rating": pz["rating"]}
    if kind == "see":
        # Nichts gefunden: lieber eine Bestzug-Aufgabe als gar keine
        return pick_calc_task(collection, min_rating, max_rating, 12, "best")
    raise HTTPException(404, "Keine passende Stellung gefunden.")


# -------------------------------------------------- Widerlegung finden
# Ein Zug, der plausibel aussieht (steht in den Top 5 der Engine), aber
# deutlich verliert. Er wird auf dem Brett gespielt - gesucht ist die
# Widerlegung, also der beste Zug in der entstandenen Stellung.
REFUTE_GAP = 200        # so viel muss der Scheinzug schlechter sein
REFUTE_UNIQUE = 150     # so eindeutig muss die Widerlegung sein


def pick_refutation_task(collection: str = "lichess", min_rating: int = 0,
                         max_rating: int = 4000, depth: int = 14,
                         tries: int = 8) -> Dict[str, Any]:
    for _ in range(tries):
        pz = db.get_random_puzzle(min_rating, max_rating, [], collection,
                                  gate=False, avoid_days=0)
        if not pz:
            continue
        board = chess.Board(pz["fen"])
        moves = pz["moves"]
        if (pz.get("firstmove") or "opponent") == "opponent" and moves:
            try:
                board.push(chess.Move.from_uci(moves[0]))
            except Exception as e:  # noqa: BLE001
                _log.debug("Zug/Stellung uebersprungen: %s", e)
                continue
        if board.is_game_over():
            continue

        lines = engine.analyse(board.fen(), depth=depth, multipv=5)
        if len(lines) < 2 or lines[0].get("cp") is None:
            continue
        best_cp = lines[0]["cp"]

        # schlechtester Zug aus den Top 5, der deutlich genug abfaellt
        trap = None
        for line in reversed(lines[1:]):
            if line.get("cp") is None or not line.get("move"):
                continue
            if best_cp - line["cp"] >= REFUTE_GAP:
                trap = line
                break
        if trap is None:
            continue

        after = board.copy(stack=False)
        try:
            trap_move = chess.Move.from_uci(trap["move"])
            trap_san = after.san(trap_move)
            after.push(trap_move)
        except Exception as e:  # noqa: BLE001
            _log.debug("Zug/Stellung uebersprungen: %s", e)
            continue
        if after.is_game_over():
            continue

        # Die Widerlegung muss eindeutig sein, sonst ist es keine Aufgabe
        rep = engine.analyse(after.fen(), depth=depth, multipv=2)
        if not rep or not rep[0].get("move"):
            continue
        if (len(rep) > 1 and rep[0].get("cp") is not None
                and rep[1].get("cp") is not None
                and rep[0]["cp"] - rep[1]["cp"] < REFUTE_UNIQUE):
            continue

        return {"kind": "refute", "fen": after.fen(),
                "fenBefore": board.fen(),
                "trapSan": trap_san, "trapUci": trap["move"],
                "puzzleId": pz["id"], "rating": pz["rating"]}
    raise HTTPException(404, "Keine passende Stellung gefunden.")


# ==================================================== 2) Kalkulation: bester Zug
def evaluate_best(fen: str, move_uci: str, depth: int = 18,
                  reveal: bool = False) -> Dict[str, Any]:
    """Top-3 der Engine plus Toleranz.

    Der Rang allein waere irrefuehrend: in ruhigen Stellungen liegen Platz 1
    und 4 oft nur Hundertstel auseinander. Deshalb zusaetzlich der
    Bewertungsverlust - unter CALC_TOLERANCE_CP gilt der Zug als gleichwertig.
    """
    lines = engine.analyse(fen, depth=depth, multipv=3)
    if not lines:
        raise HTTPException(503, "Engine lieferte keine Bewertung.")

    board = chess.Board(fen)
    try:
        move = chess.Move.from_uci(move_uci)
    except ValueError as exc:
        raise HTTPException(400, "Ungueltiger Zug: %s" % move_uci) from exc
    if move not in board.legal_moves:
        raise HTTPException(400, "Zug ist in dieser Stellung nicht legal.")

    rank = next((l["rank"] for l in lines if l["move"] == move_uci), None)
    best = lines[0]

    # Bewertung des gespielten Zuges: eine Ebene tiefer nachschlagen
    after = board.copy(stack=False)
    after.push(move)
    sub = engine.analyse(after.fen(), depth=depth, multipv=1)
    played_cp = None
    if sub and sub[0]["cp"] is not None:
        played_cp = -sub[0]["cp"]        # Vorzeichen zurueck auf unsere Sicht
    loss = None
    if played_cp is not None and best["cp"] is not None:
        loss = max(0, best["cp"] - played_cp)

    if rank == 1:
        verdict, ok = "bester Zug", True
    elif rank in (2, 3):
        verdict, ok = "Top %d" % rank, True
    elif loss is not None and loss <= CALC_TOLERANCE_CP:
        verdict, ok = "gleichwertig", True
    else:
        verdict, ok = "X", False

    out = {
        "correct": ok, "verdict": verdict, "rank": rank,
        "inTop3": rank in (1, 2, 3),
        "lossCp": loss, "playedSan": board.san(move),
        "evalAfter": played_cp,
    }
    if reveal:
        # Varianten erst auf ausdrueckliche Anfrage - sonst waere die naechste
        # Aufgabe derselben Stellung geloest, bevor sie gestellt wurde.
        out["best"] = {"san": best["san"], "pv": best["pv"],
                       "cp": best["cp"], "mate": best["mate"]}
        out["top3"] = [{"rank": l["rank"], "san": l["san"], "cp": l["cp"],
                        "mate": l["mate"]} for l in lines]
    return out


# ==================================================== 3) Endspiel: forciertes Matt
def endgame_step(fen: str, move_uci: str, depth: int = 18) -> Dict[str, Any]:
    """Ein Halbzug des Spielers, danach die beste Verteidigung der Engine.

    Rueckmeldung ist die Veraenderung der Mattdistanz - objektiv und ohne
    Interpretationsspielraum.
    """
    board = chess.Board(fen)
    before = engine.mate_distance(fen, depth=depth)

    try:
        move = chess.Move.from_uci(move_uci)
    except ValueError as exc:
        raise HTTPException(400, "Ungueltiger Zug: %s" % move_uci) from exc
    if move not in board.legal_moves:
        raise HTTPException(400, "Zug ist in dieser Stellung nicht legal.")
    played_san = board.san(move)
    board.push(move)

    if board.is_checkmate():
        return {"fen": board.fen(), "playedSan": played_san, "mated": True,
                "reply": None, "mateBefore": before, "mateAfter": 0,
                "lost": 0, "note": "Matt."}
    if board.is_stalemate():
        return {"fen": board.fen(), "playedSan": played_san, "mated": False,
                "stalemate": True, "reply": None, "mateBefore": before,
                "mateAfter": None, "lost": None,
                "note": "Patt - der gegnerische Koenig braucht bis zuletzt ein Feld."}

    reply_uci = engine.best_reply(board.fen(), depth=depth)
    reply_san = None
    if reply_uci:
        rmove = chess.Move.from_uci(reply_uci)
        if rmove in board.legal_moves:
            reply_san = board.san(rmove)
            board.push(rmove)

    after = engine.mate_distance(board.fen(), depth=depth)
    lost = None
    if before is not None and after is not None:
        # before zaehlt Zuege vor unserem Zug, after nach Zug und Antwort
        lost = max(0, after - (before - 1))

    if lost is None:
        note = "Kein forciertes Matt mehr in Sicht."
    elif lost == 0:
        note = "Optimal - Matt in %s." % after
    else:
        note = "Matt in %s statt %s: %d Zug(e) verloren." % (after, before - 1, lost)

    return {"fen": board.fen(), "playedSan": played_san, "mated": False,
            "reply": reply_san, "mateBefore": before, "mateAfter": after,
            "lost": lost, "note": note}


# ==================================================== 4) Eroeffnung: Bruchstelle
def _features_after(board_before, move, board_after) -> List[str]:
    """Merkmalsheuristik - erklaert das 'warum' in eigenen Worten.

    Bewusst nur Dinge, die python-chess sicher feststellen kann. Keine
    uebernommenen Buchtexte.
    """
    out = []
    mover = board_before.piece_at(move.from_square)
    us = board_before.turn
    them = not us

    # Steht die gezogene Figur danach angegriffen und ungedeckt?
    attackers = board_after.attackers(them, move.to_square)
    defenders = board_after.attackers(us, move.to_square)
    if attackers and not defenders:
        out.append("Die gezogene Figur steht danach angegriffen und ungedeckt.")
    elif attackers and mover and len(attackers) > len(defenders):
        out.append("Auf dem Zielfeld stehen mehr Angreifer als Verteidiger.")

    # Koenigssicherheit: Angreifer im Umfeld des eigenen Koenigs
    ksq = board_after.king(us)
    if ksq is not None:
        ring = [s for s in chess.SQUARES
                if chess.square_distance(s, ksq) <= 1]
        near = sum(1 for s in ring if board_after.attackers(them, s))
        if near >= 3:
            out.append("Das Umfeld des eigenen Koenigs ist stark unter Kontrolle des Gegners.")

    # Frueher Damenausflug
    if mover and mover.piece_type == chess.QUEEN and board_before.fullmove_number <= 6:
        out.append("Frueher Damenausflug - die Dame wird mit Tempo vertrieben.")

    # Wiederholtes Ziehen derselben Figur in der Eroeffnung
    if board_before.fullmove_number <= 10 and mover and mover.piece_type != chess.PAWN:
        out.append("In der Eroeffnung kostet ein zweiter Zug mit derselben Figur Entwicklung.")

    return out


def analyse_opening(pgn_text: str, depth: int = 16,
                    book_path: Optional[str] = None) -> Dict[str, Any]:
    """Bewertet eine Partie Zug fuer Zug und sucht die erste Bruchstelle.

    ACHTUNG Laufzeit: pro Halbzug eine Analyse. 20 Zuege bei Tiefe 16 sind
    grob eine Minute. Aus einem Endpunkt heraus nur ueber run_blocking.
    """
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        raise HTTPException(400, "PGN konnte nicht gelesen werden.")

    board = game.board()
    moves = []
    prev_cp = None
    book_exit = None

    reader = None
    if book_path:
        try:
            reader = chess.polyglot.open_reader(book_path)
        except Exception:
            reader = None

    for move in game.mainline_moves():
        mover_white = board.turn == chess.WHITE
        san = board.san(move)
        num = board.fullmove_number

        # Theorieabbruch - braucht keine Engine, nur ein Polyglot-Buch
        if reader is not None and book_exit is None:
            try:
                in_book = any(e.move == move for e in reader.find_all(board))
            except Exception:
                in_book = False
            if not in_book:
                book_exit = {"moveNo": num, "white": mover_white, "san": san}

        before = board.copy(stack=False)
        board.push(move)

        res = engine.analyse(board.fen(), depth=depth, multipv=1)
        cp = None
        if res and res[0]["cp"] is not None:
            cp = -res[0]["cp"]          # auf Sicht des Ziehenden drehen
        elif res and res[0]["mate"] is not None:
            cp = -10000 if res[0]["mate"] > 0 else 10000

        drop = None
        if cp is not None and prev_cp is not None:
            drop = prev_cp - cp
        moves.append({
            "moveNo": num, "white": mover_white, "san": san,
            "fen": board.fen(),          # Stellung NACH dem Zug - fuers Brett
            "cp": cp, "drop": drop,
            "features": _features_after(before, move, board) if (drop or 0) >= OPENING_DROP_CP else [],
        })
        prev_cp = -cp if cp is not None else None

    if reader is not None:
        reader.close()

    breaks = [m for m in moves if (m["drop"] or 0) >= OPENING_DROP_CP]
    first = breaks[0] if breaks else None
    return {"moves": moves, "bookExit": book_exit, "firstBreak": first,
            "breaks": breaks[:5], "startFen": game.board().fen()}


# ============================================================ Endpunkte
@router.get("/status")
def drill_status():
    return engine.status()


class ProfileIn(BaseModel):
    profile: str


@router.post("/profile")
def drill_profile(body: ProfileIn):
    engine.set_profile(body.profile)
    return engine.status()


@router.get("/list")
def drill_list(kind: Optional[str] = None):
    sql = "SELECT id, kind, subkind, name, explanation, source, license FROM drill_positions"
    args: list = []
    if kind:
        sql += " WHERE kind=?"
        args.append(kind)
    with db.get_conn() as conn:
        return [dict(r) for r in conn.execute(sql, args)]


@router.get("/position/{position_id}")
def drill_position(position_id: str):
    return _pos(position_id)


@router.get("/calc/next")
async def drill_calc_next(collection: str = "lichess", min_rating: int = 0,
                          max_rating: int = 4000, kind: str = "auto"):
    """Zufaellige Kalkulationsaufgabe aus dem Puzzlebestand."""
    return await engine.run_blocking(pick_calc_task, collection, min_rating,
                                     max_rating, 12, kind)


@router.get("/calc/refute")
async def drill_calc_refute(collection: str = "lichess", min_rating: int = 0,
                            max_rating: int = 4000, depth: int = 14):
    """Aufgabe "Widerlegung finden"."""
    return await engine.run_blocking(pick_refutation_task, collection,
                                     min_rating, max_rating, depth)


class SeeIn(BaseModel):
    answer: str                          # "schlagen" | "nicht"
    position_id: Optional[str] = None    # kuratierte Stellung ...
    fen: Optional[str] = None            # ... oder Zufallsaufgabe
    square: Optional[str] = None
    puzzle_id: Optional[str] = None


@router.post("/calc/see")
async def drill_see(body: SeeIn):
    if body.position_id:
        p = _pos(body.position_id)
        fen, square, pid, note = p["fen"], p["square"], p["id"], p["explanation"]
    else:
        if not body.fen or not body.square:
            raise HTTPException(400, "fen und square noetig.")
        fen, square, pid, note = body.fen, body.square, (body.puzzle_id or "zufall"), ""
    res = await engine.run_blocking(evaluate_see, fen, square, body.answer)
    record("calc", pid, res["correct"], res)
    if note:
        res["explanation"] = note
    return res


class BestIn(BaseModel):
    move: str                            # UCI
    depth: int = 16
    reveal: bool = False                 # Varianten mitschicken?
    position_id: Optional[str] = None
    fen: Optional[str] = None
    puzzle_id: Optional[str] = None


@router.post("/calc/best")
async def drill_best(body: BestIn):
    if body.position_id:
        p = _pos(body.position_id)
        fen, pid, note = p["fen"], p["id"], p["explanation"]
    else:
        if not body.fen:
            raise HTTPException(400, "fen noetig.")
        fen, pid, note = body.fen, (body.puzzle_id or "zufall"), ""
    res = await engine.run_blocking(evaluate_best, fen, body.move, body.depth,
                                    body.reveal)
    if not body.reveal:                  # nur der erste Versuch wird gewertet
        record("calc", pid, res["correct"], res)
    if note:
        res["explanation"] = note
    return res


@router.get("/endgame/info")
async def drill_endgame_info(position_id: str, depth: int = 20):
    """Mattdistanz der Ausgangsstellung - prueft zugleich, ob die hinterlegte
    Stellung ueberhaupt ein forciertes Matt hergibt."""
    p = _pos(position_id)
    d = await engine.run_blocking(engine.mate_distance, p["fen"], depth)
    return {"mate": d, "par": p.get("par"), "fen": p["fen"],
            "ok": d is not None}


class EndgameIn(BaseModel):
    position_id: str
    fen: str                        # aktuelle Stellung (Drill laeuft mehrzuegig)
    move: str
    depth: int = 18


@router.post("/endgame/move")
async def drill_endgame(body: EndgameIn):
    p = _pos(body.position_id)
    res = await engine.run_blocking(endgame_step, body.fen, body.move, body.depth)
    if res.get("mated"):
        record("endgame", p["id"], True, res)
    return res


class OpeningIn(BaseModel):
    pgn: str
    depth: int = 16
    book_path: Optional[str] = None


@router.post("/opening/analyse")
async def drill_opening(body: OpeningIn):
    # Laeuft lange - deshalb zwingend ueber run_blocking, sonst steht die App.
    return await engine.run_blocking(analyse_opening, body.pgn, body.depth,
                                     body.book_path)


# Gaengige Eroeffnungen zum Aufbauen. Zuege in SAN; die Stellung rechnet der
# Server aus, damit hier keine fehleranfaelligen FENs stehen.
OPENING_SETUPS = [
    ("Spanisch (Ruy Lopez)",      "e4 e5 Nf3 Nc6 Bb5"),
    ("Spanisch - Berliner",       "e4 e5 Nf3 Nc6 Bb5 Nf6"),
    ("Italienisch",               "e4 e5 Nf3 Nc6 Bc4 Bc5"),
    ("Schottisch",                "e4 e5 Nf3 Nc6 d4 exd4 Nxd4"),
    ("Vierspringerspiel",         "e4 e5 Nf3 Nc6 Nc3 Nf6"),
    ("Wiener Partie",             "e4 e5 Nc3"),
    ("Sizilianisch - Najdorf",    "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"),
    ("Sizilianisch - Drache",     "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6"),
    ("Sizilianisch - Sweschnikow", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5"),
    ("Franzoesisch",              "e4 e6 d4 d5"),
    ("Caro-Kann",                 "e4 c6 d4 d5"),
    ("Skandinavisch",             "e4 d5 exd5 Qxd5 Nc3"),
    ("Pirc-Verteidigung",         "e4 d6 d4 Nf6 Nc3 g6"),
    ("Damengambit angenommen",    "d4 d5 c4 dxc4"),
    ("Damengambit abgelehnt",     "d4 d5 c4 e6"),
    ("Slawische Verteidigung",    "d4 d5 c4 c6"),
    ("Nimzoindisch",              "d4 Nf6 c4 e6 Nc3 Bb4"),
    ("Damenindisch",              "d4 Nf6 c4 e6 Nf3 b6"),
    ("Koenigsindisch",            "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6"),
    ("Gruenfeld-Indisch",         "d4 Nf6 c4 g6 Nc3 d5"),
    ("Londoner System",           "d4 d5 Bf4"),
    ("Katalanisch",               "d4 Nf6 c4 e6 g3"),
    ("Englische Eroeffnung",      "c4 e5"),
    ("Hollaendisch",              "d4 f5"),
    ("Budapester Gambit",         "d4 Nf6 c4 e5"),
]


@router.get("/openings")
def drill_openings():
    """Liste der aufbaubaren Eroeffnungen."""
    return {"openings": [{"name": n, "moves": m} for n, m in OPENING_SETUPS]}


class SetupIn(BaseModel):
    name: str = ""
    moves: str = ""          # alternativ eigene SAN-Zugfolge


@router.post("/opening/setup")
def drill_opening_setup(body: SetupIn):
    """Stellung einer Eroeffnung aufbauen - liefert FEN samt legalen Zuegen."""
    san = body.moves.strip()
    if not san and body.name:
        hit = next((m for n, m in OPENING_SETUPS if n == body.name), None)
        if hit is None:
            raise HTTPException(404, "Eroeffnung nicht gefunden.")
        san = hit
    if not san:
        raise HTTPException(400, "Weder Name noch Zugfolge angegeben.")

    board = chess.Board()
    played = []
    for token in san.split():
        token = token.strip()
        if not token or token[0].isdigit() and "." in token:
            continue                      # Zugnummern ueberspringen
        try:
            mv = board.parse_san(token)
        except Exception as exc:
            raise HTTPException(400, "Zug nicht lesbar: %s" % token) from exc
        played.append(board.san(mv))
        board.push(mv)

    dests: Dict[str, List[str]] = {}
    for m in board.legal_moves:
        dests.setdefault(chess.square_name(m.from_square), []).append(
            chess.square_name(m.to_square))
    return {"fen": board.fen(), "moves": played, "dests": dests,
            "turn": "white" if board.turn == chess.WHITE else "black",
            "name": body.name or "Eigene Zugfolge"}


class OpeningSaveIn(BaseModel):
    name: str
    pgn: str
    explanation: str = ""


@router.post("/opening/save")
def drill_opening_save(body: OpeningSaveIn):
    """Eigene Partie als Eroeffnungsbeispiel ablegen."""
    name = body.name.strip() or "Eigene Partie"
    if not body.pgn.strip():
        raise HTTPException(400, "PGN fehlt.")
    with db.get_conn() as conn:
        n = conn.execute(
            "SELECT COUNT(*) FROM drill_positions WHERE kind='opening' "
            "AND id LIKE 'OP_USER_%'").fetchone()[0]
        pid = "OP_USER_%02d" % (n + 1)
        conn.execute(
            "INSERT OR REPLACE INTO drill_positions "
            "(id, kind, subkind, name, fen, pgn, square, par, explanation, source, license) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (pid, "opening", "", name, "", body.pgn, "", None,
             body.explanation, "eigene Partie", "eigen"))
    return {"ok": True, "id": pid, "name": name}


@router.delete("/opening/{position_id}")
def drill_opening_delete(position_id: str):
    if not position_id.startswith("OP_USER_"):
        raise HTTPException(400, "Nur eigene Beispiele koennen geloescht werden.")
    with db.get_conn() as conn:
        conn.execute("DELETE FROM drill_positions WHERE id=?", (position_id,))
    return {"ok": True}


class PlayIn(BaseModel):
    fen: str
    move: str
    depth: int = 14


def play_vs_engine(fen: str, move_uci: str, depth: int = 14) -> Dict[str, Any]:
    """Einen Zug spielen, die Engine antwortet. Fuer freies Weiterspielen
    aus einer Eroeffnungsstellung heraus."""
    board = chess.Board(fen)
    try:
        mv = chess.Move.from_uci(move_uci)
    except Exception as exc:
        raise HTTPException(400, "Ungueltiges Zugformat.") from exc
    if mv not in board.legal_moves:
        alt = chess.Move(mv.from_square, mv.to_square, promotion=chess.QUEEN)
        if alt in board.legal_moves:
            mv = alt
        else:
            raise HTTPException(400, "Zug ist in dieser Stellung nicht legal.")
    played = board.san(mv)
    board.push(mv)

    if board.is_game_over():
        return {"fen": board.fen(), "playedSan": played, "reply": None,
                "over": True, "result": board.result(), "cp": None,
                "dests": {}}

    reply_uci = engine.best_reply(board.fen(), depth=depth)
    reply_san = None
    if reply_uci:
        rmv = chess.Move.from_uci(reply_uci)
        if rmv in board.legal_moves:
            reply_san = board.san(rmv)
            board.push(rmv)

    info = engine.analyse(board.fen(), depth=depth, multipv=1)
    cp = None
    if info and info[0]["cp"] is not None:
        # aus Sicht von Weiss angeben, damit die Zahl stabil lesbar ist
        cp = info[0]["cp"] if board.turn == chess.WHITE else -info[0]["cp"]

    dests = {}
    for m in board.legal_moves:
        dests.setdefault(chess.square_name(m.from_square), []).append(
            chess.square_name(m.to_square))

    return {"fen": board.fen(), "playedSan": played, "reply": reply_san,
            "replyUci": reply_uci, "over": board.is_game_over(),
            "result": board.result() if board.is_game_over() else None,
            "cp": cp, "dests": dests}


@router.post("/play")
async def drill_play(body: PlayIn):
    return await engine.run_blocking(play_vs_engine, body.fen, body.move, body.depth)


class AnalyseIn(BaseModel):
    fen: str
    depth: int = 16
    multipv: int = 3


@router.post("/analyse")
async def drill_analyse(body: AnalyseIn):
    """Freie Analyse einer beliebigen Stellung (Puzzle-Analyse nach dem Loesen).
    Bewertung je Variante aus Sicht der Seite am Zug, dazu fuer Weiss ('cpWhite',
    'mateWhite'), damit das Frontend nicht umrechnen muss."""
    try:
        board = chess.Board(body.fen)
    except Exception as exc:
        raise HTTPException(400, "Ungueltige Stellung.") from exc
    if board.is_game_over():
        return {"fen": body.fen, "depth": 0, "lines": [],
                "over": True, "result": board.result()}
    depth = max(6, min(24, body.depth))
    multipv = max(1, min(5, body.multipv, board.legal_moves.count()))
    try:
        lines = await engine.run_blocking(engine.analyse, body.fen, depth, multipv)
    except Exception as exc:  # noqa: BLE001 - Engine fehlt/abgestuerzt
        raise HTTPException(503, "Engine nicht bereit: %s" % (str(exc) or type(exc).__name__)) from exc
    sign = 1 if board.turn == chess.WHITE else -1
    for line in lines:
        line["cpWhite"] = None if line.get("cp") is None else sign * line["cp"]
        line["mateWhite"] = None if line.get("mate") is None else sign * line["mate"]
    return {"fen": body.fen, "depth": depth, "lines": lines, "over": False}


@router.get("/dests")
def drill_dests(fen: str):
    """Legale Zuege zu einer Stellung - fuer das freie Spiel."""
    try:
        board = chess.Board(fen)
    except Exception as exc:
        raise HTTPException(400, "Ungueltige Stellung.") from exc
    out: Dict[str, List[str]] = {}
    for m in board.legal_moves:
        out.setdefault(chess.square_name(m.from_square), []).append(
            chess.square_name(m.to_square))
    return {"fen": fen, "dests": out,
            "turn": "white" if board.turn == chess.WHITE else "black"}


@router.get("/stats")
def drill_stats(days: int = 30):
    from datetime import timedelta
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT kind, COUNT(*) n, SUM(correct) ok FROM drill_attempts "
            "WHERE ts >= ? GROUP BY kind", (since,)).fetchall()
    return {"days": days, "kinds": [
        {"kind": r["kind"], "n": r["n"], "correct": r["ok"] or 0,
         "accuracy": round((r["ok"] or 0) / r["n"], 3) if r["n"] else 0.0}
        for r in rows]}
