"""Coach-Text zu Fehlversuchen (v166).

Stufe A (immer): Fakten aus der Stellung mit python-chess -> 1-3 Saetze auf Deutsch
  (oder Englisch) plus Pfeile/Kreise fuer das Brett. Keine Floskeln: jede Aussage nennt
  Felder und Figuren, die es in der Stellung wirklich gibt.
Stufe B (optional, Einstellung "coachLlm"): ein Sprachmodell formuliert NUR die Fakten
  aus Stufe A um. Es bekommt keine Freiheit, Zuege zu erfinden; faellt es aus, bleibt der
  Text aus Stufe A.

python-chess wird erst beim Aufruf geladen - der Server startet auch ohne.
"""

from __future__ import annotations

import logging
import json
import urllib.error
import urllib.request

from . import db

_log = logging.getLogger("puzzletrainer.coach")

VALUE = {1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 100}           # P N B R Q K
NAME_DE = {1: "Bauer", 2: "Springer", 3: "Läufer", 4: "Turm", 5: "Dame", 6: "König"}
ACC_DE = {1: "den Bauern", 2: "den Springer", 3: "den Läufer", 4: "den Turm", 5: "die Dame",
          6: "den König"}
NOM_DE = {1: "der Bauer", 2: "der Springer", 3: "der Läufer", 4: "der Turm", 5: "die Dame",
          6: "der König"}
NAME_EN = {1: "pawn", 2: "knight", 3: "bishop", 4: "rook", 5: "queen", 6: "king"}

LLM_DEFAULTS = {"provider": "off", "model": "", "url": "http://127.0.0.1:11434", "key": ""}
LLM_MODELS = {"anthropic": "claude-haiku-5-5", "ollama": "llama3.1"}


# --------------------------------------------------------------------------- Fakten
def _attempt(attempt_id: int):
    with db.get_conn() as conn:
        return conn.execute(
            "SELECT a.id, a.puzzle_id, a.correct, a.failed_ply, a.wrong_moves, a.revealed, a.ms, "
            "a.rating, COALESCE(a.error_type,'') AS error_type, p.fen, p.moves, p.themes, "
            "COALESCE(p.firstmove,'opponent') AS firstmove FROM attempts a "
            "JOIN puzzles p ON p.id = a.puzzle_id WHERE a.id = ?", (int(attempt_id),)).fetchone()


def _sq(chess, s) -> str:
    return chess.square_name(s)


def _hangs(chess, board, sq) -> bool:
    """Steht die Figur auf sq so, dass die Seite am Zug sie mit Gewinn schlagen kann?"""
    pc = board.piece_at(sq)
    if pc is None or pc.piece_type == chess.KING:
        return False
    att = board.attackers(not pc.color, sq)
    if not att:
        return False
    if not board.attackers(pc.color, sq):
        return True
    low = min(VALUE[board.piece_at(a).piece_type] for a in att)
    return low < VALUE[pc.piece_type]


def _targets(chess, board, sq, color) -> list:
    """Wertvolle gegnerische Figuren, die die Figur auf sq angreift (Gabel-Ziele)."""
    out = []
    for t in board.attacks(sq):
        pc = board.piece_at(t)
        if pc and pc.color != color and (pc.piece_type == chess.KING or VALUE[pc.piece_type] >= 3
                                         or _hangs(chess, board, t)):
            out.append(t)
    return out


def facts_for(fen: str, moves: list, ply: int, wrong: str = "") -> dict:
    """Fakten zur Stellung vor moves[ply] (Loeser am Zug): was der Fehlzug anrichtet und was
    der richtige Zug leistet. Alles in Feldern/Figuren, damit Text und Pfeile passen."""
    import chess
    board = chess.Board(fen)
    for m in moves[:ply]:
        board.push_uci(m)
    me = board.turn
    f = {"fen": board.fen(), "ply": ply, "side": "w" if me == chess.WHITE else "b",
         "best": moves[ply] if ply < len(moves) else "", "wrong": wrong or "",
         "bestSan": "", "wrongSan": "", "best_facts": [], "wrong_facts": [], "shapes": [],
         "prevOpp": "", "prevOppSan": ""}
    if ply > 0:
        prev = chess.Board(fen)
        for m in moves[:ply - 1]:
            prev.push_uci(m)
        try:
            f["prevOpp"] = moves[ply - 1]
            f["prevOppSan"] = prev.san(chess.Move.from_uci(moves[ply - 1]))
        except Exception as e:  # noqa: BLE001
            _log.debug("Coach-Detail fehlt: %s", e)
            pass

    # --- richtiger Zug
    if f["best"]:
        bm = chess.Move.from_uci(f["best"])
        if bm in board.legal_moves:
            f["bestSan"] = board.san(bm)
            f["shapes"].append({"orig": f["best"][:2], "dest": f["best"][2:4], "brush": "green"})
            cap = board.piece_at(bm.to_square)
            if board.is_en_passant(bm):
                cap = chess.Piece(chess.PAWN, not me)
            mover0 = board.piece_at(bm.from_square)
            after = board.copy()
            after.push(bm)
            if after.is_checkmate():
                f["best_facts"].append({"k": "mate"})
            elif after.is_check():
                f["best_facts"].append({"k": "check"})
            if cap is not None:
                defended = bool(board.attackers(not me, bm.to_square))
                gain = mover0 is not None and VALUE[cap.piece_type] > VALUE[mover0.piece_type]
                f["best_facts"].append({"k": "capture", "piece": cap.piece_type,
                                        "sq": _sq(chess, bm.to_square),
                                        "free": not defended, "gain": bool(gain)})
            mover = after.piece_at(bm.to_square)
            if mover is not None and not after.is_checkmate():
                tg = [t for t in _targets(chess, after, bm.to_square, me) if t != bm.to_square]
                if len(tg) >= 2:
                    f["best_facts"].append({"k": "fork", "piece": mover.piece_type,
                                            "sq": _sq(chess, bm.to_square),
                                            "targets": [[after.piece_at(t).piece_type, _sq(chess, t)]
                                                        for t in tg[:3]]})
                    f["shapes"] += [{"orig": _sq(chess, t), "brush": "red"} for t in tg[:3]]
            # Fesselung: gegnerische Figur jetzt an den Koenig gefesselt (vorher nicht)
            for s in chess.SQUARES:
                pc = after.piece_at(s)
                if pc and pc.color != me and pc.piece_type != chess.KING and after.is_pinned(not me, s) \
                        and not board.is_pinned(not me, s):
                    f["best_facts"].append({"k": "pin", "piece": pc.piece_type, "sq": _sq(chess, s)})
                    f["shapes"].append({"orig": _sq(chess, s), "brush": "yellow"})
                    break
            # Abzug: eine ANDERE eigene Figur greift nach dem Zug etwas Wertvolles neu an
            for s in chess.SQUARES:
                pc = after.piece_at(s)
                if not pc or pc.color != me or s == bm.to_square:
                    continue
                new = set(after.attacks(s)) - set(board.attacks(s))
                hit = [t for t in new if after.piece_at(t) and after.piece_at(t).color != me
                       and (after.piece_at(t).piece_type == chess.KING
                            or VALUE[after.piece_at(t).piece_type] >= 5)]
                if hit:
                    f["best_facts"].append({"k": "discovered", "piece": pc.piece_type,
                                            "sq": _sq(chess, s),
                                            "target": [after.piece_at(hit[0]).piece_type,
                                                       _sq(chess, hit[0])]})
                    break
            # Nichts Greifbares: was droht danach (naechster eigener Zug der Loesung)?
            if not f["best_facts"] and ply + 2 < len(moves):
                try:
                    after.push_uci(moves[ply + 1])
                    nm = chess.Move.from_uci(moves[ply + 2])
                    f["best_facts"].append({"k": "followup", "oppSan": "", "san": after.san(nm)})
                except Exception as e:  # noqa: BLE001
                    _log.debug("Coach-Detail fehlt: %s", e)
                    pass

    # --- Fehlzug
    if wrong:
        try:
            wm = chess.Move.from_uci(wrong[:5] if len(wrong) > 4 else wrong)
        except ValueError:
            wm = None
        if wm is not None and wm in board.legal_moves:
            f["wrongSan"] = board.san(wm)
            f["shapes"].append({"orig": wrong[:2], "dest": wrong[2:4], "brush": "red"})
            aft = board.copy()
            aft.push(wm)
            if _hangs(chess, aft, wm.to_square):
                f["wrong_facts"].append({"k": "hangs", "piece": aft.piece_at(wm.to_square).piece_type,
                                         "sq": _sq(chess, wm.to_square)})
            else:
                for s in chess.SQUARES:          # vorher gedeckte Figur jetzt ungedeckt?
                    pc = aft.piece_at(s)
                    if pc and pc.color == me and s != wm.to_square and _hangs(chess, aft, s) \
                            and not _hangs(chess, board, s) and VALUE[pc.piece_type] >= 3:
                        f["wrong_facts"].append({"k": "leaves", "piece": pc.piece_type,
                                                 "sq": _sq(chess, s)})
                        f["shapes"].append({"orig": _sq(chess, s), "brush": "red"})
                        break
            if aft.is_check():
                f["wrong_facts"].append({"k": "checkOnly"})
    return f


# --------------------------------------------------------------------------- Text
def _p(t, lang="de"):
    return (ACC_DE if lang == "de" else NAME_EN)[t]


def text_from_facts(f: dict, error_type: str = "", ms: int = 0, norm_ms=None, lang: str = "de") -> str:
    """Satzvorlagen. Reihenfolge: was am Fehlzug falsch war, dann warum der richtige Zug geht."""
    de = lang == "de"
    out = []
    best = f.get("bestSan") or f.get("best")
    wrong = f.get("wrongSan") or f.get("wrong")
    if error_type == "gegenzug" and f.get("prevOppSan") and wrong:
        out.append(f"Der erste Zug stimmte – nach …{f['prevOppSan']} war aber {best} richtig, nicht {wrong}."
                   if de else f"Your first move was right – but after …{f['prevOppSan']} the move was "
                   f"{best}, not {wrong}.")
    elif error_type == "zu_schnell" and ms:
        sec = round(ms / 1000)
        ref = f" (deine Norm hier: {round(norm_ms / 1000)} s)" if norm_ms else ""
        out.append(f"Nach {sec} s gezogen{ref} – hier hätte sich ein zweiter Blick gelohnt."
                   if de else f"Moved after {sec} s{ref} – a second look would have paid off.")
    for w in f.get("wrong_facts", []):
        if w["k"] == "hangs":
            out.append(f"Nach {wrong} hängt {NOM_DE[w['piece']]} auf {w['sq']}." if de else
                       f"After {wrong} your {_p(w['piece'], lang)} on {w['sq']} hangs.")
            break
        if w["k"] == "leaves":
            out.append(f"{wrong} lässt {_p(w['piece'], lang)} auf {w['sq']} ungedeckt." if de else
                       f"{wrong} leaves your {_p(w['piece'], lang)} on {w['sq']} undefended.")
            break
    if not any(w["k"] in ("hangs", "leaves") for w in f.get("wrong_facts", [])):
        rt = _refute_text(f, lang)      # v169: Widerlegung per Engine
        if rt:
            out.append(rt)
    bf = f.get("best_facts", [])
    kinds = {b["k"]: b for b in bf}
    if "mate" in kinds:
        out.append(f"{best} setzt matt." if de else f"{best} is mate.")
    elif "fork" in kinds:
        b = kinds["fork"]
        tg = " und ".join(f"{_p(t, lang)} auf {s}" for t, s in b["targets"]) if de else \
            " and ".join(f"the {_p(t, lang)} on {s}" for t, s in b["targets"])
        out.append(f"{best} greift {tg} gleichzeitig an (Gabel)." if de else
                   f"{best} attacks {tg} at once (fork).")
    elif "discovered" in kinds:
        b = kinds["discovered"]
        out.append(f"{best} gibt die Linie frei: {NOM_DE[b['piece']]}"
                   f" auf {b['sq']} greift jetzt {_p(b['target'][0], lang)} auf {b['target'][1]} an (Abzug)."
                   if de else f"{best} opens the line: the {_p(b['piece'], lang)} on {b['sq']} now attacks "
                   f"the {_p(b['target'][0], lang)} on {b['target'][1]} (discovered attack).")
    elif "pin" in kinds:
        b = kinds["pin"]
        out.append(f"{best} fesselt {_p(b['piece'], lang)} auf {b['sq']} an den König." if de else
                   f"{best} pins the {_p(b['piece'], lang)} on {b['sq']} to the king.")
    elif "capture" in kinds and (kinds["capture"].get("free") or kinds["capture"].get("gain")):
        b = kinds["capture"]
        if b.get("free"):
            out.append(f"{best} gewinnt {_p(b['piece'], lang)} auf {b['sq']} – ungedeckt." if de else
                       f"{best} wins the undefended {_p(b['piece'], lang)} on {b['sq']}.")
        else:
            out.append(f"{best} schlägt {_p(b['piece'], lang)} auf {b['sq']} mit Materialgewinn." if de else
                       f"{best} takes the {_p(b['piece'], lang)} on {b['sq']} and wins material.")
    elif "check" in kinds:
        out.append(f"{best} mit Schach erzwingt die Antwort des Gegners." if de else
                   f"{best} with check forces the reply.")
    elif "followup" in kinds:
        out.append(f"{best} bereitet {kinds['followup']['san']} vor." if de else
                   f"{best} prepares {kinds['followup']['san']}.")
    elif best and not any(s.startswith(("Der erste", "Your first")) for s in out):
        out.append(f"Richtig war {best}." if de else f"The move was {best}.")
    return " ".join(out[:3])


# --------------------------------------------------------------------------- LLM
def llm_settings(public: bool = True) -> dict:
    from .engine import load_settings
    cfg = dict(LLM_DEFAULTS, **(load_settings().get("coachLlm") or {}))
    if public:
        cfg = {k: v for k, v in cfg.items() if k != "key"}
        cfg["hasKey"] = bool((load_settings().get("coachLlm") or {}).get("key"))
    return cfg


def local_url(url: str) -> bool:
    """Code-Pruefung F8: Die Ollama-Adresse darf nur auf diesen Rechner zeigen -
    sonst liesse sich der Server dazu bringen, Anfragen an beliebige Adressen zu schicken."""
    from urllib.parse import urlparse
    from .security import is_local
    try:
        u = urlparse((url or "").strip())
    except ValueError:
        return False
    return u.scheme in ("http", "https") and bool(u.hostname) and is_local(u.hostname)


def save_llm_settings(provider=None, model=None, url=None, key=None) -> dict:
    from .engine import update_settings
    if url is not None and url.strip() and not local_url(url):
        raise ValueError("Die Adresse muss auf diesen Rechner zeigen "
                         "(http://127.0.0.1:... oder http://localhost:...).")

    def mutate(data):
        cur = dict(LLM_DEFAULTS, **(data.get("coachLlm") or {}))
        if provider is not None:
            cur["provider"] = provider if provider in ("off", "ollama", "anthropic") else "off"
        if model is not None:
            cur["model"] = model.strip()
        if url is not None:
            cur["url"] = url.strip() or LLM_DEFAULTS["url"]
        if key is not None:
            cur["key"] = key.strip()
        data["coachLlm"] = cur

    update_settings(mutate)
    return llm_settings()


def _post_json(url, body, headers, timeout=20):
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def llm_rephrase(rule_text: str, facts: dict, lang: str = "de"):
    """Stufe B: Fakten freundlich umformulieren. None, wenn aus/kein Zugang/Fehler."""
    cfg = llm_settings(public=False)
    prov = cfg.get("provider")
    if prov not in ("ollama", "anthropic") or not rule_text:
        return None
    sprache = "Deutsch" if lang == "de" else "English"
    slim = {k: facts.get(k) for k in ("bestSan", "wrongSan", "prevOppSan", "best_facts", "wrong_facts", "refute")}
    prompt = (f"Du bist ein knapper Schachtrainer. Formuliere den folgenden Hinweis zu einem "
              f"Fehler in einem Taktik-Puzzle in höchstens zwei Sätzen auf {sprache} neu. "
              f"Nutze NUR die Fakten unten, nenne keine anderen Züge oder Felder, keine Floskeln, "
              f"kein Lob.\nHinweis: {rule_text}\nFakten (JSON): {json.dumps(slim, ensure_ascii=False)}")
    try:
        if prov == "anthropic":
            if not cfg.get("key"):
                return None
            d = _post_json("https://api.anthropic.com/v1/messages",
                           {"model": cfg.get("model") or LLM_MODELS["anthropic"], "max_tokens": 180,
                            "messages": [{"role": "user", "content": prompt}]},
                           {"x-api-key": cfg["key"], "anthropic-version": "2023-06-01"})
            txt = "".join(b.get("text", "") for b in d.get("content", []) if b.get("type") == "text")
        else:
            if not local_url(cfg.get("url", LLM_DEFAULTS["url"])):   # F8: alte Einstellung
                return None
            d = _post_json(cfg.get("url", LLM_DEFAULTS["url"]).rstrip("/") + "/api/generate",
                           {"model": cfg.get("model") or LLM_MODELS["ollama"], "prompt": prompt,
                            "stream": False}, {})
            txt = d.get("response", "")
    except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
        print("Coach-LLM:", e)
        return None
    txt = (txt or "").strip()
    # Sicherheitsnetz: der LLM-Text muss den richtigen Zug nennen, sonst Regeltext behalten
    if not txt or (facts.get("bestSan") and facts["bestSan"].rstrip("+#") not in txt):
        return None
    return txt[:400]


# --------------------------------------------------------------------------- Widerlegung (v169)
REFUTE_DEPTH = 12


def _add_refutation(f: dict, wrong: str) -> None:
    """Kurz mit Stockfish rechnen: Was antwortet der Gegner auf den Fehlzug, und was kostet es?
    v172: Zugnummer + "gewinnt deine Dame" statt einer nackten Zugliste. Ohne Engine: nichts."""
    if not wrong or not f.get("wrongSan") or not f.get("fen"):
        return
    try:
        import chess
        from . import engine
        board = chess.Board(f["fen"])
        me = board.turn
        num = board.fullmove_number
        board.push(chess.Move.from_uci(wrong[:5] if len(wrong) > 4 else wrong))
        if board.is_game_over():
            return
        lines = engine.analyse(board.fen(), depth=REFUTE_DEPTH, multipv=1)
    except Exception:  # noqa: BLE001 - Engine fehlt/haengt: kein Zusatzsatz
        return
    if not lines:
        return
    ln = lines[0]
    reply = ln.get("move") or ""
    if len(reply) < 4:
        return
    # Materialbilanz ueber die ersten Zuege der Hauptlinie (Gegner zuerst)
    VAL = {1: 1, 2: 3, 3: 3, 4: 5, 5: 9}
    lost = []                    # eigene Figuren, die der Gegner schlaegt
    net = 0
    try:
        b2 = board.copy()
        for san_mv in (ln.get("pv") or [])[:4]:
            mv = b2.parse_san(san_mv)
            cap = b2.piece_at(mv.to_square)
            if cap is None and b2.is_en_passant(mv):
                cap = chess.Piece(chess.PAWN, not b2.turn)
            if cap is not None:
                if cap.color == me:
                    net -= VAL.get(cap.piece_type, 0)
                    lost.append(cap.piece_type)
                else:
                    net += VAL.get(cap.piece_type, 0)
            b2.push(mv)
    except Exception:  # noqa: BLE001
        lost, net = [], 0
    # Zugnummer: eigener Fehlzug "37...Kd3" (Schwarz) bzw. "37.Kd3"; Antwort entsprechend
    if me == chess.WHITE:
        f["wrongNo"], replyNo = f"{num}.", f"{num}..."
    else:
        f["wrongNo"], replyNo = f"{num}...", f"{num + 1}."
    f["refute"] = {"san": ln.get("san") or reply, "no": replyNo, "pv": (ln.get("pv") or [])[:3],
                   "mate": ln.get("mate"), "cp": ln.get("cp"),
                   "lost": (max(lost, key=lambda t: VAL.get(t, 0)) if lost and net <= -3 else None)}
    f["shapes"].append({"orig": reply[:2], "dest": reply[2:4], "brush": "blue"})


PIECE_ACC_DE = {1: "einen Bauern", 2: "deinen Springer", 3: "deinen Läufer", 4: "deinen Turm", 5: "deine Dame"}
PIECE_EN = {1: "a pawn", 2: "your knight", 3: "your bishop", 4: "your rook", 5: "your queen"}


def _refute_text(f: dict, lang: str = "de") -> str:
    r = f.get("refute")
    wrong = f.get("wrongSan")
    if not r or not wrong:
        return ""
    de = lang == "de"
    mate, cp, lost = r.get("mate"), r.get("cp"), r.get("lost")
    if mate is not None and mate > 0:
        tail = (f" und setzt in {mate} {'Zug' if mate == 1 else 'Zügen'} matt" if de
                else f" and mates in {mate}")
    elif lost:
        tail = (f" und gewinnt {PIECE_ACC_DE.get(lost, 'Material')}" if de
                else f" and wins {PIECE_EN.get(lost, 'material')}")
    elif cp is not None and cp >= 150:
        tail = " und steht danach klar besser" if de else " and is clearly better afterwards"
    elif cp is not None and cp >= -50:
        tail = " \u2013 dein Vorteil ist weg" if de else " \u2013 your advantage is gone"
    else:
        tail = ""
    w = f"{f.get('wrongNo', '')}{wrong}"
    rep = f"{r.get('no', '')}{r['san']}"
    return (f"Auf {w} antwortet der Gegner {rep}{tail}." if de
            else f"After {w} the opponent plays {rep}{tail}.")


# --------------------------------------------------------------------------- Einstieg
def explain_attempt(attempt_id: int, lang: str = "de", use_llm: bool = True) -> dict:
    a = _attempt(attempt_id)
    if not a:
        return {"text": "", "shapes": [], "reason": "Versuch nicht gefunden"}
    if a["correct"]:
        return {"text": "", "shapes": [], "reason": "richtig gelöst"}
    moves = (a["moves"] or "").split()
    first_own = 0 if a["firstmove"] == "solver" else 1
    ply = a["failed_ply"] if a["failed_ply"] is not None and a["failed_ply"] >= 0 else first_own
    wrong = (a["wrong_moves"] or "").split(" ")[0] if a["failed_ply"] is not None and a["failed_ply"] >= 0 else ""
    try:
        f = facts_for(a["fen"], moves, ply, wrong)
    except ImportError:
        return {"text": "", "shapes": [], "reason": "python-chess fehlt (pip install chess)"}
    except Exception as e:  # noqa: BLE001 - lieber kein Text als ein falscher
        return {"text": "", "shapes": [], "reason": f"{type(e).__name__}: {e}"}
    norm = None
    try:
        norm = db.norm_ms(db.speed_norm(), a["rating"])
    except Exception as e:  # noqa: BLE001
        _log.debug("Coach-Detail fehlt: %s", e)
        pass
    _add_refutation(f, wrong)
    rule = text_from_facts(f, a["error_type"], a["ms"] or 0, norm, lang)
    text, source = rule, "regeln"
    if use_llm:
        alt = llm_rephrase(rule, f, lang)
        if alt:
            text, source = alt, "llm"
    return {"text": text, "ruleText": rule, "source": source, "shapes": f["shapes"],
            "errorType": a["error_type"], "errorLabel": db.ERROR_LABELS.get(a["error_type"], ""),
            "ply": ply, "fen": f["fen"], "orientation": "white" if f["side"] == "w" else "black",
            "facts": {k: f.get(k) for k in ("bestSan", "wrongSan", "best_facts", "wrong_facts", "refute")}}
