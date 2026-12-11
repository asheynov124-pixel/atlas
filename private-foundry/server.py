#!/usr/bin/env python3
"""Private Foundry server: the phone's command center, standard library only.

  python3 server.py                     # http://127.0.0.1:8420
  PORT=9000 FOUNDRY_PIN=4831 python3 server.py
  tailscale serve --bg 8420             # then open the https://<mac>.<tailnet>.ts.net link on the phone

Threads, not one loop: the kill switch never waits behind a slow request. That is the whole point
of a fire alarm, and why it is not wired through the toaster.

Environment:
  PORT                    default 8420
  HOST                    default 127.0.0.1 (tailscale serve reaches it there; nothing else can)
  FOUNDRY_PIN             4-digit re-arm PIN, default 2027 (set your own)
  FOUNDRY_DATA_DIR        where foundry.db and FOUNDRY_HALT.lock live, default ./data
  FOUNDRY_GOVERNOR_DIR    the trade governor, default ../proving-ground/schwab-copilot
  FOUNDRY_ALLOWED_HOSTS   extra Host names to accept, comma-separated (*.ts.net and localhost are in)
"""

from __future__ import annotations

import hmac
import importlib.util
import json
import math
import mimetypes
import os
import re
import signal
import subprocess
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote

import db
import make_icons

HERE = Path(__file__).resolve().parent
PUBLIC = HERE / "public"
VERSION = "1.0.0"

PORT = int(os.environ.get("PORT", "8420"))
HOST = os.environ.get("HOST", "127.0.0.1")
PIN = os.environ.get("FOUNDRY_PIN", "2027")
PIN_IS_DEFAULT = "FOUNDRY_PIN" not in os.environ
GOVERNOR_DIR = Path(os.environ.get("FOUNDRY_GOVERNOR_DIR")
                    or HERE.parent / "proving-ground" / "schwab-copilot").resolve()
EXTRA_HOSTS = {h.strip().lower() for h in os.environ.get("FOUNDRY_ALLOWED_HOSTS", "").split(",")
               if h.strip()}

MAX_BODY = 64 * 1024
PIN_MAX_FAILS, PIN_WINDOW, PIN_LOCKOUT = 5, 600, 600
KILL_LOCK = threading.RLock()  # one kill or re-arm at a time; the sweeper takes it too
STOP = threading.Event()
_pin_fails: list[float] = []
_pin_locked_until = 0.0


class Refuse(db.Refusal):
    """An HTTP refusal with a plain-English reason. Commits the transaction it interrupts."""

    def __init__(self, status: int, message: str, **extra):
        super().__init__(message)
        self.status, self.message, self.extra = status, message, extra


# --------------------------------------------------------------------------- the trade governor

_gov_cache: dict = {}


def _governor():
    """Load proving-ground's governor.py, reloading it if the file changes. Its constitution and
    account files are re-read on every check, so a Sunday edit takes effect immediately."""
    path = GOVERNOR_DIR / "governor.py"
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return None
    if _gov_cache.get("mtime") != mtime:
        spec = importlib.util.spec_from_file_location("foundry_governor", path)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod  # dataclasses look their module up here while loading
        spec.loader.exec_module(mod)
        _gov_cache.update(mtime=mtime, mod=mod)
    return _gov_cache["mod"]


def governor_check(order: dict | None, symbols: list[str] | None) -> dict | None:
    """Run proving-ground's governor on a card's order and related tickers. Fails closed: a card
    that names an order or a ticker is refused outright if the governor cannot be loaded."""
    if not order and not symbols:
        return None
    gov = _governor()
    if gov is None:
        raise Refuse(503, f"Trade governor not found at {GOVERNOR_DIR}. A card that names an order "
                          "or a ticker is refused until it is back (fail closed).")
    constitution = gov._load(gov._mine_or_example("constitution"))
    account = gov._load(gov._mine_or_example("account"))
    findings, decision = [], "APPROVE"
    if order:
        verdict = gov.check(order, constitution, account).to_dict()
        findings, decision = verdict["findings"], verdict["decision"]
    restricted = {s.upper() for s in constitution.get("restricted_symbols", [])}
    for sym in symbols or []:
        if sym.upper() in restricted:
            decision = "BLOCK"
            findings.append({"level": "BLOCK", "rule": "restricted-list",
                             "why": f"{sym.upper()} is on your restricted list. A market on the "
                                    "company is still a trade on the company."})
    return {"decision": decision, "findings": findings}


# --------------------------------------------------------------------------- workers and signals

def _proc(pid: int) -> str | None:
    """The command line of a live process, or None if it is gone (zombies count as gone)."""
    try:
        out = subprocess.run(["ps", "-o", "stat=", "-o", "command=", "-p", str(pid)],
                             capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.SubprocessError):
        return None
    line = out.stdout.strip()
    if out.returncode != 0 or not line:
        return None
    parts = line.split(None, 1)
    if parts[0].startswith("Z"):
        return None
    return parts[1].strip() if len(parts) > 1 else ""


def _forbidden_pid(pid: int) -> str | None:
    if pid <= 1:
        return "PID 1 and below are the operating system"
    if pid in (os.getpid(), os.getppid()):
        return "that PID is the Foundry server itself (or its parent)"
    try:
        if pid == os.getpgid(0):
            return "that PID leads the server's own process group"
    except OSError:
        pass
    return None


def terminate(pid: int, expected_cmd: str | None) -> str:
    """SIGTERM, wait 0.5 s, then SIGKILL. A worker that leads its own process group goes down with
    its children (the solver it spawned), not just the wrapper script."""
    why = _forbidden_pid(pid)
    if why:
        return f"refused: {why}"
    cmd = _proc(pid)
    if cmd is None:
        return "already gone"
    if expected_cmd and cmd != expected_cmd:
        return "skipped: PID now belongs to a different program (recycled)"
    try:  # group kill only for a worker that leads its own group, never the server's group
        group = os.getpgid(pid) == pid and pid != os.getpgid(0)
    except OSError:
        group = False
    send = (lambda s: os.killpg(pid, s)) if group else (lambda s: os.kill(pid, s))
    try:
        send(signal.SIGTERM)
        deadline = time.monotonic() + 0.5
        while time.monotonic() < deadline:
            if _proc(pid) is None:
                return "terminated (SIGTERM)" + (" with its process group" if group else "")
            time.sleep(0.05)
        send(signal.SIGKILL)
        return "killed (SIGKILL after 0.5 s)" + (" with its process group" if group else "")
    except ProcessLookupError:
        return "already gone"
    except PermissionError:
        return "refused: permission denied"


def enforce_halt(source: str, force: bool = False) -> dict | None:
    """Bring the database and the workers in line with the lockfile. Used by the kill button and,
    every second, by the sweeper, so `touch data/FOUNDRY_HALT.lock` over SSH is a full kill too."""
    with KILL_LOCK:
        with db.tx() as conn:
            armed = conn.execute("SELECT COUNT(*) FROM bays WHERE mode NOT IN ('LOCKED','HALTED')"
                                 ).fetchone()[0]
            pending = conn.execute("SELECT COUNT(*) FROM approval_cards WHERE status='PENDING'"
                                   ).fetchone()[0]
            pids = conn.execute("SELECT COUNT(*) FROM bays WHERE worker_pid IS NOT NULL"
                                ).fetchone()[0]
            if not (force or armed or pending or pids):
                return None
            summary = db.halt_db(conn, db.now())
        results = [(w["id"], w["worker_pid"], terminate(w["worker_pid"], w["worker_cmd"]))
                   for w in summary["workers"]]
        with db.tx() as conn:
            for bay_id, pid, outcome in results:
                conn.execute("UPDATE bays SET worker_pid=NULL, worker_cmd=NULL WHERE id=?", (bay_id,))
                db.log_event(conn, bay_id, "CRITICAL" if outcome.startswith(("refused", "skipped"))
                             else "WARN", "WORKER_SIGNAL", f"PID {pid}: {outcome}")
            db.log_event(conn, None, "CRITICAL", "MASTER_KILL",
                         f"{source}: {summary['bays_halted']} bay(s) halted, "
                         f"{summary['cards_killed']} pending card(s) killed, "
                         f"{len(results)} worker(s) signalled.")
        summary["workers"] = [{"bay_id": b, "pid": p, "result": r} for b, p, r in results]
        return summary


def sweeper() -> None:
    """Once a second: expire stale cards, and obey a lockfile however it got there."""
    while not STOP.is_set():
        try:
            with db.tx() as conn:
                db.expire_due(conn, db.now())
            if db.halted():
                enforce_halt("LOCKFILE_DETECTED")
        except Exception:
            traceback.print_exc()
        STOP.wait(1.0)


# --------------------------------------------------------------------------- validation helpers

def _num(body: dict, key: str, default=None, *, minimum: float | None = None):
    v = body.get(key, default)
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise Refuse(400, f"'{key}' must be a number.")
    if minimum is not None and v < minimum:
        raise Refuse(400, f"'{key}' must be at least {minimum}.")
    return float(v)


def _text(body: dict, key: str, limit: int, required: bool = True) -> str:
    v = body.get(key)
    if v is None and not required:
        return ""
    if not isinstance(v, str) or not v.strip():
        raise Refuse(400, f"'{key}' is required text.")
    if len(v) > limit:
        raise Refuse(400, f"'{key}' is longer than {limit} characters.")
    return v.strip()


def _bay(conn, bay_id: int) -> dict:
    r = conn.execute("SELECT * FROM bays WHERE id=?", (bay_id,)).fetchone()
    if not r:
        raise Refuse(404, f"No bay {bay_id}.")
    return dict(r)


def _require_armed() -> None:
    if db.halted():
        raise Refuse(423, "Foundry is in SAFE HALT. Re-arm with your PIN first.")


# --------------------------------------------------------------------------- API actions

def api_state(_body=None) -> tuple[int, dict]:
    conn = db.connect()
    return 200, db.snapshot(conn, {"version": VERSION, "local_api": f"http://127.0.0.1:{PORT}",
                                   "pin_is_default": PIN_IS_DEFAULT})


def api_card(card_id: int, _body=None) -> tuple[int, dict]:
    conn = db.connect()
    card = db.get_card(conn, card_id)
    if not card:
        raise Refuse(404, f"No card {card_id}.")
    ledger = conn.execute("SELECT * FROM shadow_ledger WHERE card_id=?", (card_id,)).fetchone()
    return 200, {"card": db.card_view(card), "ledger": dict(ledger) if ledger else None}


def create_card(body: dict, *, sample: bool = False) -> tuple[int, dict]:
    _require_armed()
    slug = _text(body, "bay_slug", 64)
    key = _text(body, "idempotency_key", 128)
    title = _text(body, "title", 140)
    thesis = _text(body, "thesis", 700)
    summary = _text(body, "deterministic_summary", 700, required=False)
    edge = _num(body, "edge_pct", 0.0)
    fee = _num(body, "fee_drag_usd", 0.0, minimum=0)
    risk = _num(body, "risk_usd", 0.0, minimum=0)
    bid = _num(body, "signal_bid", minimum=0)
    ask = _num(body, "signal_ask", minimum=0)
    qty = _num(body, "qty", minimum=0)
    if bid is not None and ask is not None and bid > ask:
        raise Refuse(400, "signal_bid is above signal_ask. That is a crossed quote, not a market.")
    ttl = int(_num(body, "ttl_sec", 900.0, minimum=1))
    ttl = min(ttl, 86400)
    order = body.get("order")
    if order is not None and not isinstance(order, dict):
        raise Refuse(400, "'order' must be an object like the governor takes.")
    symbols = body.get("related_symbols")
    if symbols is not None and (not isinstance(symbols, list)
                                or not all(isinstance(s, str) for s in symbols)):
        raise Refuse(400, "'related_symbols' must be a list of tickers.")
    side = str(body.get("side", "BUY")).upper()
    if order:
        side = "SELL" if str(order.get("side", "")).lower().startswith("sell") else "BUY"
    if side not in ("BUY", "SELL"):
        raise Refuse(400, "'side' must be BUY or SELL.")

    t = db.now()
    with db.tx() as conn:
        existing = conn.execute("SELECT * FROM approval_cards WHERE idempotency_key=?",
                                (key,)).fetchone()
        if existing:  # a retried webhook gets the same card back, never a second one
            return 200, {"card": db.card_view(dict(existing)), "duplicate": True}
        r = conn.execute("SELECT * FROM bays WHERE slug=?", (slug,)).fetchone()
        if not r:
            raise Refuse(404, f"No bay with slug '{slug}'.")
        bay = dict(r)
        if bay["mode"] in ("LOCKED", "HALTED"):
            raise Refuse(409, f"{bay['name']} is {bay['mode']}; it takes no cards.")
        unit = str(body.get("unit_label") or bay["unit_label"]).upper()
        if unit not in ("USD", "BB"):
            raise Refuse(400, "'unit_label' must be USD or BB.")
        ended = body.get("session_ended_at")
        if bay["post_session_only"]:
            if not isinstance(ended, (int, float)) or isinstance(ended, bool) or ended > t:
                db.log_event(conn, bay["id"], "WARN", "LIVE_PLAY_REFUSED",
                             f"Refused '{title}': no finished session (post-session only).", t)
                raise Refuse(409, "This bay reviews finished sessions only. Send "
                                  "session_ended_at (unix time, in the past). Using a strategy "
                                  "device during play in Nevada is a felony (NRS 465.075).")
        verdict = governor_check(order, symbols)
        if verdict and verdict["decision"] == "BLOCK":
            rules = ", ".join(sorted({f["rule"] for f in verdict["findings"] if f["level"] == "BLOCK"}))
            db.log_event(conn, bay["id"], "WARN", "GOVERNOR_BLOCK", f"Refused '{title}': {rules}.", t)
            raise Refuse(409, f"The trade governor blocked this card ({rules}).", governor=verdict)
        if unit == "USD":
            used = db.used_today(conn, bay["id"], t)
            if risk + used > bay["daily_cap_usd"]:
                db.log_event(conn, bay["id"], "WARN", "CIRCUIT_BREAKER",
                             f"Refused '{title}': ${risk:,.2f} at risk + ${used:,.2f} used today "
                             f"exceeds the ${bay['daily_cap_usd']:,.2f} cap.", t)
                raise Refuse(422, f"Circuit breaker: ${risk:,.2f} would take today to "
                                  f"${risk + used:,.2f}, over the ${bay['daily_cap_usd']:,.2f} cap.")
        card_id = db.insert_card(conn, {
            "bay_id": bay["id"], "idempotency_key": key, "title": title, "thesis": thesis,
            "deterministic_summary": summary, "side": side, "qty": qty, "edge_pct": edge,
            "fee_drag_usd": fee, "risk_usd": risk, "signal_bid": bid, "signal_ask": ask,
            "unit_label": unit, "order_json": json.dumps(order) if order else None,
            "related_symbols": json.dumps(symbols) if symbols else None,
            "governor_json": json.dumps(verdict) if verdict else None,
            "session_ended_at": int(ended) if isinstance(ended, (int, float)) else None,
            "is_sample": 1 if sample else 0, "created_at": t, "expires_at": t + ttl})
        db.log_event(conn, bay["id"], "INFO", "CARD_INGESTED",
                     f"Card #{card_id} in: {title} ({ttl}s to decide).", t)
        card = db.get_card(conn, card_id)
    return 201, {"card": db.card_view(card)}


def api_ingest(body: dict) -> tuple[int, dict]:
    return create_card(body)


def api_decide(card_id: int, body: dict) -> tuple[int, dict]:
    _require_armed()
    action = str(body.get("action", "")).upper()
    if action not in ("APPROVE", "PASS"):
        raise Refuse(400, "'action' must be APPROVE or PASS.")
    reason = body.get("pass_reason")
    if reason is not None and reason not in db.PASS_REASONS:
        raise Refuse(400, f"'pass_reason' must be one of {', '.join(db.PASS_REASONS)}.")
    key = body.get("idempotency_key")
    live_bid = _num(body, "live_bid", minimum=0)
    live_ask = _num(body, "live_ask", minimum=0)
    t = db.now()
    with db.tx() as conn:
        card = db.get_card(conn, card_id)
        if not card:
            raise Refuse(404, f"No card {card_id}.")
        if key != card["idempotency_key"]:
            raise Refuse(409, "That idempotency_key belongs to a different card.")
        if card["status"] != "PENDING":
            ledger = conn.execute("SELECT * FROM shadow_ledger WHERE card_id=?", (card_id,)).fetchone()
            return 200, {"card": db.card_view(card), "ledger": dict(ledger) if ledger else None,
                         "idempotent_replay": True}
        if t >= card["expires_at"]:
            db.expire_due(conn, t)
            raise Refuse(410, "Too late: this card expired. It is still graded in the ledger.")
        bay = _bay(conn, card["bay_id"])
        if bay["mode"] not in ("SHADOW", "LIVE_CAPPED"):
            raise Refuse(409, f"{bay['name']} is paused. Resume it to decide cards.")
        if live_bid is not None or live_ask is not None:
            bid, ask, src = live_bid, live_ask, "client-quote"
        else:
            bid = ask = src = None  # close_card falls back to the worker's quote, then the signal
        if action == "APPROVE":
            order = json.loads(card["order_json"]) if card["order_json"] else None
            symbols = json.loads(card["related_symbols"]) if card["related_symbols"] else None
            verdict = governor_check(order, symbols)  # the account may have changed since ingest
            if verdict and verdict["decision"] == "BLOCK":
                raise Refuse(409, "The trade governor blocks this now. Pass on it.", governor=verdict)
            if card["unit_label"] == "USD":
                used = db.used_today(conn, bay["id"], t)
                if used + card["risk_usd"] > bay["daily_cap_usd"]:
                    db.log_event(conn, bay["id"], "WARN", "CIRCUIT_BREAKER",
                                 f"Approval of #{card_id} refused: today's cap is spent.", t)
                    raise Refuse(422, f"Circuit breaker: approving this takes today to "
                                      f"${used + card['risk_usd']:,.2f}, over the "
                                      f"${bay['daily_cap_usd']:,.2f} cap.")
            card = db.close_card(conn, card, "APPROVED", t, bid=bid, ask=ask, source=src)
            db.log_event(conn, bay["id"], "INFO", "CARD_APPROVED",
                         f"Approved #{card_id} after {t - card['created_at']}s: {card['title']}", t)
        else:
            card = db.close_card(conn, card, "PASSED", t, pass_reason=reason, bid=bid, ask=ask,
                                 source=src)
            db.log_event(conn, bay["id"], "INFO", "CARD_PASSED",
                         f"Passed #{card_id} ({(reason or 'no reason').replace('_', ' ').lower()}): "
                         f"{card['title']}", t)
        db.refresh_counters(conn, bay["id"])
        ledger = dict(conn.execute("SELECT * FROM shadow_ledger WHERE card_id=?",
                                   (card_id,)).fetchone())
    return 200, {"card": db.card_view(card), "ledger": ledger}


def api_quote(card_id: int, body: dict) -> tuple[int, dict]:
    """A worker refreshes a pending card's market, so approval is scored at the price you
    actually faced, not the one the engine saw minutes earlier."""
    bid, ask = _num(body, "bid", minimum=0), _num(body, "ask", minimum=0)
    if bid is None or ask is None or bid > ask:
        raise Refuse(400, "Send a real two-sided quote: bid <= ask.")
    with db.tx() as conn:
        card = db.get_card(conn, card_id)
        if not card:
            raise Refuse(404, f"No card {card_id}.")
        if card["status"] != "PENDING":
            raise Refuse(409, f"Card {card_id} is {card['status']}.")
        conn.execute("UPDATE approval_cards SET quote_bid=?, quote_ask=?, quote_at=? WHERE id=?",
                     (bid, ask, db.now(), card_id))
    return 200, {"ok": True}


def api_heartbeat(bay_id: int, body: dict) -> tuple[int, dict]:
    latency = _num(body, "sensor_latency_ms", minimum=0)
    pid = body.get("worker_pid")
    oauth = _num(body, "oauth_expires_at", minimum=0)
    cmd = None
    if pid is not None:
        if isinstance(pid, bool) or not isinstance(pid, int):
            raise Refuse(400, "'worker_pid' must be an integer.")
        why = _forbidden_pid(pid)
        if why:
            raise Refuse(400, f"Will not register PID {pid}: {why}.")
        cmd = _proc(pid)
        if cmd is None:
            raise Refuse(422, f"PID {pid} is not running.")
    t = db.now()
    with db.tx() as conn:
        bay = _bay(conn, bay_id)
        if bay["mode"] == "LOCKED":
            raise Refuse(409, f"{bay['name']} is locked; it should not have a worker yet.")
        sets, args = ["last_heartbeat_at=?"], [t]
        if latency is not None:
            sets.append("sensor_latency_ms=?")
            args.append(int(latency))
        if pid is not None:
            sets += ["worker_pid=?", "worker_cmd=?"]
            args += [pid, cmd]
        if oauth is not None:
            sets.append("oauth_expires_at=?")
            args.append(int(oauth))
        conn.execute(f"UPDATE bays SET {', '.join(sets)} WHERE id=?", (*args, bay_id))
        if pid is not None and pid != bay["worker_pid"]:
            db.log_event(conn, bay_id, "INFO", "WORKER_REGISTERED", f"Worker PID {pid} reporting.", t)
    halted = db.halted()
    if halted and pid is not None:
        # A worker alive during a halt is exactly what the kill switch exists to stop.
        enforce_halt("WORKER_DURING_HALT")
    return 200, {"ok": True, "halted": halted, "mode": "HALTED" if halted else bay["mode"]}


def api_toggle(bay_id: int, _body: dict) -> tuple[int, dict]:
    _require_armed()
    t = db.now()
    with db.tx() as conn:
        bay = _bay(conn, bay_id)
        if bay["mode"] == "LOCKED":
            gate = db.profitable_days(conn, db.GATE_BAY_ID)
            target = _bay(conn, db.GATE_BAY_ID)["shadow_days_target"]
            if gate < target:
                raise Refuse(409, f"{bay['unlock_rule']} (Bay 1 is at {gate}/{target}.)")
            new, msg = "SHADOW", "Unlocked into SHADOW: the gate is met."
        elif bay["mode"] == "HALTED":
            new, msg = "SHADOW", "Resumed in SHADOW."
        else:
            new, msg = "HALTED", "Paused by its circuit breaker."
            for card in [dict(r) for r in conn.execute(
                    "SELECT * FROM approval_cards WHERE bay_id=? AND status='PENDING'", (bay_id,))]:
                db.close_card(conn, card, "KILLED", t)
        conn.execute("UPDATE bays SET mode=?, pre_halt_mode=NULL WHERE id=?", (new, bay_id))
        db.log_event(conn, bay_id, "WARN" if new == "HALTED" else "INFO", "BAY_TOGGLE", msg, t)
    return 200, {"bay_id": bay_id, "mode": new}


def api_settle(ledger_id: int, body: dict) -> tuple[int, dict]:
    """Record what a shadow trade actually made once the market or event resolved. For a passed
    or expired card this is the counterfactual: what it would have made. Once only."""
    outcome = _num(body, "outcome_net")
    if outcome is None:
        raise Refuse(400, "'outcome_net' is required.")
    t = db.now()
    with db.tx() as conn:
        row = conn.execute("SELECT * FROM shadow_ledger WHERE id=?", (ledger_id,)).fetchone()
        if not row:
            raise Refuse(404, f"No ledger row {ledger_id}.")
        if row["outcome_net"] is not None:
            raise Refuse(409, "Already settled. The ledger is append-only.")
        conn.execute("UPDATE shadow_ledger SET outcome_net=?, settled_at=? WHERE id=?",
                     (outcome, t, ledger_id))
        db.log_event(conn, row["bay_id"], "INFO", "LEDGER_SETTLED",
                     f"Ledger #{ledger_id} settled at {outcome:+.2f} {row['unit_label']}.", t)
        db.refresh_counters(conn, row["bay_id"])
    return 200, {"ok": True, "ledger_id": ledger_id, "outcome_net": outcome}


def api_kill(_body: dict) -> tuple[int, dict]:
    with KILL_LOCK:
        first = db.write_lock("MANUAL_MASTER_KILL")
        summary = enforce_halt("MANUAL_MASTER_KILL", force=True)
    return 200, {"halted": True, "first_kill": first, "lock": db.read_lock(), **(summary or {})}


def api_rearm(body: dict) -> tuple[int, dict]:
    global _pin_locked_until
    pin = body.get("pin")
    t = time.time()
    with KILL_LOCK:
        if not db.halted():
            raise Refuse(409, "Not halted; nothing to re-arm.")
        if t < _pin_locked_until:
            raise Refuse(429, "Too many wrong PINs. Re-arm is locked for a few minutes.",
                         retry_after=int(_pin_locked_until - t))
        if not isinstance(pin, str) or not hmac.compare_digest(pin.encode(), PIN.encode()):
            _pin_fails[:] = [f for f in _pin_fails if t - f < PIN_WINDOW] + [t]
            left = PIN_MAX_FAILS - len(_pin_fails)
            if left <= 0:
                _pin_locked_until = t + PIN_LOCKOUT
                _pin_fails.clear()
            with db.tx() as conn:
                db.log_event(conn, None, "WARN", "REARM_DENIED",
                             "Wrong re-arm PIN." + (" Re-arm locked for 10 minutes." if left <= 0
                                                    else ""))
            raise Refuse(403, "Wrong PIN.", attempts_left=max(left, 0))
        _pin_fails.clear()
        with db.tx() as conn:
            restored = db.rearm_db(conn)
            db.log_event(conn, None, "INFO", "REARMED",
                         f"Re-armed with PIN; {restored} bay(s) restored to SHADOW.")
        db.HALT_PATH.unlink(missing_ok=True)
    return 200, {"halted": False, "bays_restored": restored}


def api_clean_slate(_body: dict) -> tuple[int, dict]:
    with db.tx() as conn:
        result = db.clean_slate(conn)
        db.log_event(conn, None, "WARN", "CLEAN_SLATE",
                     f"Sample data cleared: {result['cards_deleted']} card(s), "
                     f"{result['ledger_rows_deleted']} ledger row(s). Real rows untouched.")
    return 200, result


def api_simulate(body: dict) -> tuple[int, dict]:
    _require_armed()
    conn = db.connect()
    bay_id = body.get("bay_id")
    if bay_id is None:
        r = conn.execute("SELECT * FROM bays WHERE mode IN ('SHADOW','LIVE_CAPPED') ORDER BY id"
                         ).fetchone()
        if not r:
            raise Refuse(409, "No armed bay to simulate in.")
    else:
        r = conn.execute("SELECT * FROM bays WHERE id=?", (bay_id,)).fetchone()
        if not r:
            raise Refuse(404, f"No bay {bay_id}.")
    bay = dict(r)
    card = db.sample_card(bay, db.now())
    card.update(bay_slug=bay["slug"], ttl_sec=300)
    return create_card(card, sample=True)


def api_audit(_body=None) -> tuple[int, dict]:
    return 200, db.verify_chain(db.connect(), full=True)


ROUTES = [
    ("GET", r"/api/state", api_state),
    ("GET", r"/api/health", lambda _b=None: (200, {"ok": True, "halted": db.halted()})),
    ("GET", r"/api/audit/verify", api_audit),
    ("GET", r"/api/cards/(\d+)", api_card),
    ("POST", r"/api/cards/ingest", api_ingest),
    ("POST", r"/api/cards/(\d+)/decide", api_decide),
    ("POST", r"/api/cards/(\d+)/quote", api_quote),
    ("POST", r"/api/bays/(\d+)/heartbeat", api_heartbeat),
    ("POST", r"/api/bays/(\d+)/toggle", api_toggle),
    ("POST", r"/api/ledger/(\d+)/settle", api_settle),
    ("POST", r"/api/kill", api_kill),
    ("POST", r"/api/rearm", api_rearm),
    ("POST", r"/api/admin/clean-slate", api_clean_slate),
    ("POST", r"/api/admin/simulate-card", api_simulate),
]
ROUTES = [(m, re.compile(p + r"/?$"), fn) for m, p, fn in ROUTES]

MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml",
        ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8"}
CSP = ("default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
       "connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; "
       "form-action 'none'; frame-ancestors 'none'")


def _hostname(value: str) -> str:
    value = value.strip().lower()
    if value.startswith("["):
        return value[1:value.find("]")] if "]" in value else value
    return value.rsplit(":", 1)[0] if value.count(":") == 1 else value


def host_allowed(host: str) -> bool:
    h = _hostname(host)
    return (h in ("localhost", "127.0.0.1", "::1") or h.endswith(".ts.net") or h in EXTRA_HOSTS
            or (HOST not in ("127.0.0.1", "localhost", "::1") and h == _hostname(HOST)))


# --------------------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = f"Foundry/{VERSION}"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # quiet: the phone polls every 2 seconds
        if os.environ.get("FOUNDRY_ACCESS_LOG"):
            sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None,
              head_only: bool = False) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", CSP)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if not head_only:
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True  # e.g. a worker the kill switch just stopped

    def _json(self, status: int, obj: dict) -> None:
        self._send(status, json.dumps(obj).encode(), "application/json; charset=utf-8",
                   {"Cache-Control": "no-store"})

    def _refuse(self, status: int, message: str, **extra) -> None:
        self._json(status, {"error": message, **extra})

    def _host_ok(self) -> bool:
        if host_allowed(self.headers.get("Host", "")):
            return True
        self.close_connection = True
        self._refuse(403, "Unknown Host header (DNS-rebinding guard). Add it to "
                          "FOUNDRY_ALLOWED_HOSTS if it is really yours.")
        return False

    def _cross_site(self) -> str | None:
        """CSRF guard. The tailnet hostname sits in public Certificate Transparency logs, so any web
        page your phone opens could aim a form at it. Browser requests must be same-origin."""
        site = self.headers.get("Sec-Fetch-Site")
        if site and site not in ("same-origin", "none"):
            return f"cross-site request refused (Sec-Fetch-Site: {site})"
        origin = self.headers.get("Origin")
        if origin and origin != "null":
            ohost = _hostname(urlsplit(origin).netloc)
            hosts = {_hostname(self.headers.get("Host", "")),
                     _hostname(self.headers.get("X-Forwarded-Host", ""))}
            if ohost not in hosts:
                return f"cross-origin request refused (Origin: {origin})"
        elif origin == "null":
            return "cross-origin request refused (Origin: null)"
        return None

    def do_OPTIONS(self):  # no CORS, on purpose: other origins get nothing
        self.close_connection = True
        self._send(405, b"", "text/plain", {"Allow": "GET, HEAD, POST"})

    def do_HEAD(self):
        self.do_GET(head_only=True)

    def do_GET(self, head_only: bool = False):
        if not self._host_ok():
            return
        path = unquote(urlsplit(self.path).path)
        if path.startswith("/api/"):
            return self._dispatch("GET", path, None)
        self._static(path, head_only)

    def do_POST(self):
        if not self._host_ok():
            return
        length = self.headers.get("Content-Length")
        try:
            n = int(length or 0)
        except ValueError:
            n = -1
        if n < 0 or n > MAX_BODY:
            self.close_connection = True
            return self._refuse(413, "Body too large or unreadable.")
        raw = self.rfile.read(n) if n else b""
        why = self._cross_site()
        if why:
            return self._refuse(403, why)
        ctype = self.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if ctype != "application/json":
            return self._refuse(415, "Send Content-Type: application/json. (A plain form post from "
                                     "another site cannot set it, which is the point.)")
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            return self._refuse(400, "Body is not valid JSON.")
        if not isinstance(body, dict):
            return self._refuse(400, "Body must be a JSON object.")
        self._dispatch("POST", unquote(urlsplit(self.path).path), body)

    def _dispatch(self, method: str, path: str, body: dict | None) -> None:
        for m, rx, fn in ROUTES:
            match = rx.match(path)
            if match and m == method:
                try:
                    args = [int(g) for g in match.groups()]
                    status, obj = fn(*args, body) if args else fn(body)
                    return self._json(status, obj)
                except Refuse as r:
                    return self._refuse(r.status, r.message, **r.extra)
                except Exception:
                    traceback.print_exc()
                    return self._refuse(500, "Server error; see foundry.log.")
        if any(rx.match(path) for _, rx, _ in ROUTES):
            return self._refuse(405, f"{method} is not allowed here.")
        self._refuse(404, f"No API route {path}.")

    def _static(self, path: str, head_only: bool) -> None:
        if path in ("", "/"):
            path = "/index.html"
        target = (PUBLIC / path.lstrip("/")).resolve()
        if PUBLIC not in target.parents or not target.is_file():
            return self._send(404, b"Not found", "text/plain; charset=utf-8", head_only=head_only)
        ctype = MIME.get(target.suffix) or mimetypes.guess_type(target.name)[0] or \
            "application/octet-stream"
        self._send(200, target.read_bytes(), ctype, {"Cache-Control": "no-cache"}, head_only)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> int:
    if not re.fullmatch(r"\d{4}", PIN):
        print("FOUNDRY_PIN must be exactly 4 digits.", file=sys.stderr)
        return 2
    make_icons.ensure()
    db.init()
    with db.tx() as conn:
        db.log_event(conn, None, "INFO", "BOOT", f"Server {VERSION} started on {HOST}:{PORT}.")
    if db.halted():
        enforce_halt("LOCKFILE_AT_BOOT")
    chain = db.verify_chain(db.connect(), full=True)
    httpd = Server((HOST, PORT), Handler)
    threading.Thread(target=sweeper, name="sweeper", daemon=True).start()

    def stop(*_):
        STOP.set()
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print(f"Private Foundry {VERSION} on http://{HOST}:{PORT}  (data: {db.DATA_DIR})", flush=True)
    print(f"  halted: {db.halted()}  ·  audit chain: {'intact' if chain['ok'] else 'BROKEN'} "
          f"({chain['events']} events)  ·  governor: "
          f"{'found' if (GOVERNOR_DIR / 'governor.py').exists() else 'MISSING (fails closed)'}",
          flush=True)
    if PIN_IS_DEFAULT:
        print("  re-arm PIN is the public default 2027. Set FOUNDRY_PIN to your own.", flush=True)
    print(f"  phone: tailscale serve --bg {PORT}   then open the https://…ts.net link in Safari",
          flush=True)
    httpd.serve_forever(poll_interval=0.25)
    httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
