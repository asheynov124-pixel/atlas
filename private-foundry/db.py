"""Private Foundry database: schema, seed data, scoring, and the shadow ledger.

One SQLite file (data/foundry.db) in WAL mode. Every write goes through tx(), which takes a
process-wide lock and BEGIN IMMEDIATE, so two thumbs (or one thumb on a stuttering cellular link)
can never both win the same card.

House rule, same as proving-ground/: the model reads, explains and proposes; code counts, checks
and refuses. Nothing in this file guesses.
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import sqlite3
import threading
import time
from collections import defaultdict
from contextlib import contextmanager
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("FOUNDRY_DATA_DIR") or (HERE / "data")).resolve()
DB_PATH = DATA_DIR / "foundry.db"
HALT_PATH = DATA_DIR / "FOUNDRY_HALT.lock"

GATE_BAY_ID = 1  # Bays 3-5 unlock off Bay 1's record, per the unlock rule.
WINDOW_DAYS = 30
DAY = 86400
PASS_REASONS = ("THIN_EDGE", "BAD_TIMING", "BAD_DATA")
LOCK_RULE = "Locked: Complete 30 profitable shadow days in Bay 1 first."

WRITE_LOCK = threading.RLock()
_CHAIN_LOCK = threading.Lock()
_local = threading.local()


class Refusal(Exception):
    """A business refusal (cap hit, card expired, governor block). The transaction it interrupts
    is still committed, so the WARN event explaining the refusal is never rolled back with it."""

SCHEMA = """
CREATE TABLE IF NOT EXISTS bays (
  id                 INTEGER PRIMARY KEY,
  slug               TEXT UNIQUE NOT NULL,
  name               TEXT NOT NULL,
  short_name         TEXT NOT NULL,
  mission            TEXT NOT NULL DEFAULT '',
  mode               TEXT NOT NULL CHECK (mode IN ('LOCKED','SHADOW','LIVE_CAPPED','HALTED')),
  pre_halt_mode      TEXT CHECK (pre_halt_mode IN ('LOCKED','SHADOW','LIVE_CAPPED','HALTED')),
  unlock_rule        TEXT NOT NULL DEFAULT '',
  unit_label         TEXT NOT NULL DEFAULT 'USD' CHECK (unit_label IN ('USD','BB')),
  post_session_only  INTEGER NOT NULL DEFAULT 0,
  shadow_days_passed INTEGER NOT NULL DEFAULT 0,
  shadow_days_target INTEGER NOT NULL DEFAULT 30,
  daily_cap_usd      REAL NOT NULL DEFAULT 250.0,
  daily_used_usd     REAL NOT NULL DEFAULT 0.0,
  sensor_name        TEXT,
  sensor_latency_ms  INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at  INTEGER,
  oauth_label        TEXT,
  oauth_expires_at   INTEGER,
  worker_pid         INTEGER,
  worker_cmd         TEXT
);

CREATE TABLE IF NOT EXISTS approval_cards (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  bay_id                INTEGER NOT NULL REFERENCES bays(id),
  idempotency_key       TEXT UNIQUE NOT NULL,
  title                 TEXT NOT NULL,
  thesis                TEXT NOT NULL,
  deterministic_summary TEXT NOT NULL DEFAULT '',
  side                  TEXT NOT NULL DEFAULT 'BUY' CHECK (side IN ('BUY','SELL')),
  qty                   REAL,
  edge_pct              REAL NOT NULL DEFAULT 0,
  fee_drag_usd          REAL NOT NULL DEFAULT 0,
  risk_usd              REAL NOT NULL DEFAULT 0,
  signal_bid            REAL,
  signal_ask            REAL,
  quote_bid             REAL,
  quote_ask             REAL,
  quote_at              INTEGER,
  decision_bid          REAL,
  decision_ask          REAL,
  quote_source          TEXT,
  unit_label            TEXT NOT NULL DEFAULT 'USD' CHECK (unit_label IN ('USD','BB')),
  order_json            TEXT,
  related_symbols       TEXT,
  governor_json         TEXT,
  session_ended_at      INTEGER,
  is_sample             INTEGER NOT NULL DEFAULT 0,
  status                TEXT NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING','APPROVED','PASSED','EXPIRED','KILLED')),
  pass_reason           TEXT CHECK (pass_reason IN ('THIN_EDGE','BAD_TIMING','BAD_DATA')),
  created_at            INTEGER NOT NULL,
  expires_at            INTEGER NOT NULL,
  decided_at            INTEGER
);
CREATE INDEX IF NOT EXISTS idx_cards_status ON approval_cards(status, expires_at);

CREATE TABLE IF NOT EXISTS shadow_ledger (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id           INTEGER UNIQUE NOT NULL REFERENCES approval_cards(id),
  bay_id            INTEGER NOT NULL REFERENCES bays(id),
  human_action      TEXT NOT NULL CHECK (human_action IN ('APPROVED','PASSED','EXPIRED','KILLED')),
  side              TEXT NOT NULL,
  worst_fill_price  REAL,
  fee_drag_usd      REAL NOT NULL DEFAULT 0,
  human_latency_sec INTEGER,
  raw_system_delta  REAL NOT NULL,
  approved_delta    REAL NOT NULL,
  quote_source      TEXT,
  unit_label        TEXT NOT NULL,
  outcome_net       REAL,
  settled_at        INTEGER,
  recorded_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_bay ON shadow_ledger(bay_id, recorded_at);

CREATE TABLE IF NOT EXISTS system_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  bay_id     INTEGER,
  severity   TEXT NOT NULL CHECK (severity IN ('INFO','WARN','CRITICAL')),
  event_type TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  prev_hash  TEXT NOT NULL,
  hash       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_bay ON system_events(bay_id, id);

-- The ledger is append-only. The one permitted change is filling in a settlement, once.
CREATE TRIGGER IF NOT EXISTS ledger_append_only BEFORE UPDATE ON shadow_ledger
WHEN NOT (OLD.outcome_net IS NULL AND NEW.outcome_net IS NOT NULL
          AND NEW.card_id IS OLD.card_id AND NEW.bay_id IS OLD.bay_id
          AND NEW.human_action IS OLD.human_action AND NEW.worst_fill_price IS OLD.worst_fill_price
          AND NEW.raw_system_delta IS OLD.raw_system_delta AND NEW.approved_delta IS OLD.approved_delta
          AND NEW.recorded_at IS OLD.recorded_at)
BEGIN SELECT RAISE(ABORT, 'shadow_ledger is append-only'); END;

-- Only sample rows (seed data and simulated cards) may ever be deleted, by Clean Slate.
CREATE TRIGGER IF NOT EXISTS ledger_keep_real_rows BEFORE DELETE ON shadow_ledger
WHEN (SELECT is_sample FROM approval_cards WHERE id = OLD.card_id) IS NOT 1
BEGIN SELECT RAISE(ABORT, 'only sample ledger rows can be deleted'); END;

CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON system_events
BEGIN SELECT RAISE(ABORT, 'system_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON system_events
BEGIN SELECT RAISE(ABORT, 'system_events is append-only'); END;
"""


# --------------------------------------------------------------------------- plumbing

def now() -> int:
    return int(time.time())


def day_start(ts: float | None = None) -> int:
    """Local midnight for the day containing ts (the Mac's clock: New York, for a Newark desk)."""
    lt = time.localtime(time.time() if ts is None else ts)
    return int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1)))


def local_day(ts: float) -> str:
    return time.strftime("%Y-%m-%d", time.localtime(ts))


def connect() -> sqlite3.Connection:
    conn = getattr(_local, "conn", None)
    if conn is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute("PRAGMA synchronous=FULL")  # a decision is on disk before the phone hears OK
        _local.conn = conn
    return conn


@contextmanager
def tx():
    """One atomic write. Serialized in-process, and BEGIN IMMEDIATE against anything else."""
    conn = connect()
    with WRITE_LOCK:
        conn.execute("BEGIN IMMEDIATE")
        try:
            yield conn
        except Refusal:
            conn.execute("COMMIT")
            raise
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        conn.execute("COMMIT")


def halted() -> bool:
    return HALT_PATH.exists()


def read_lock() -> dict | None:
    """The lockfile's contents. A bare `touch` from a terminal counts as a halt too."""
    try:
        raw = HALT_PATH.read_text(encoding="utf-8")
        mtime = int(HALT_PATH.stat().st_mtime)
    except FileNotFoundError:
        return None
    try:
        data = json.loads(raw)
        if isinstance(data, dict) and "halted_at" in data:
            return data
    except ValueError:
        pass
    return {"halted_at": mtime, "reason": "LOCKFILE_PRESENT"}


def write_lock(reason: str) -> bool:
    """Write the lockfile atomically and fsync it. Returns False if one already exists."""
    if HALT_PATH.exists():
        return False
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"halted_at": now(), "reason": reason}).encode()
    tmp = HALT_PATH.with_name(HALT_PATH.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
    try:
        os.write(fd, payload)
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(tmp, HALT_PATH)
    try:  # make the rename itself durable
        dfd = os.open(DATA_DIR, os.O_RDONLY)
        try:
            os.fsync(dfd)
        finally:
            os.close(dfd)
    except OSError:
        pass
    return True


# --------------------------------------------------------------------------- audit chain

_chain_cache = {"id": 0, "hash": "GENESIS", "ok": True, "broken_at": None}


def _event_hash(prev_hash: str, bay_id, severity, event_type, message, created_at) -> str:
    body = json.dumps([prev_hash, bay_id, severity, event_type, message, created_at],
                      separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(body.encode()).hexdigest()


def log_event(conn, bay_id, severity: str, event_type: str, message: str, at: int | None = None):
    """Append one audit event, chained to the one before it. Call inside tx()."""
    at = now() if at is None else at
    last = conn.execute("SELECT hash FROM system_events ORDER BY id DESC LIMIT 1").fetchone()
    prev = last["hash"] if last else "GENESIS"
    h = _event_hash(prev, bay_id, severity, event_type, message, at)
    conn.execute("INSERT INTO system_events (bay_id, severity, event_type, message, created_at, "
                 "prev_hash, hash) VALUES (?,?,?,?,?,?,?)",
                 (bay_id, severity, event_type, message, at, prev, h))


def verify_chain(conn, full: bool = False) -> dict:
    """Recompute every event's hash. Any edited or deleted middle row breaks the chain.

    Honest limit: deleting the newest rows leaves a shorter chain that still verifies. Catching
    that needs the last hash written down somewhere else (the summary shows it for that reason).
    """
    with _CHAIN_LOCK:
        return _verify_chain(conn, full)


def _verify_chain(conn, full: bool) -> dict:
    c = _chain_cache
    if full or not c["ok"]:
        c.update(id=0, hash="GENESIS", ok=True, broken_at=None)
    rows = conn.execute("SELECT * FROM system_events WHERE id > ? ORDER BY id", (c["id"],))
    for r in rows:
        expect = _event_hash(c["hash"], r["bay_id"], r["severity"], r["event_type"], r["message"],
                             r["created_at"])
        if r["prev_hash"] != c["hash"] or r["hash"] != expect:
            c.update(ok=False, broken_at=r["id"])
            break
        c.update(id=r["id"], hash=r["hash"])
    count = conn.execute("SELECT COUNT(*) FROM system_events").fetchone()[0]
    return {"ok": c["ok"], "events": count, "broken_at": c["broken_at"], "head": c["hash"][:12]}


# --------------------------------------------------------------------------- scoring

def score(card: dict, action: str, at: int) -> dict:
    """Grade one card at the worst side of the spread: buy at the ask, sell at the bid.

    raw_system_delta: what the engine's proposal was worth at the moment it was made.
    approved_delta:   what you captured, after the price moved while you were deciding.
                      Zero for anything you did not approve.
    """
    side = card["side"]
    if side == "BUY":
        sig = card["signal_ask"]
        dec = card["decision_ask"] if card["decision_ask"] is not None else sig
        adverse = (dec - sig) if (sig is not None and dec is not None) else 0.0
    else:
        sig = card["signal_bid"]
        dec = card["decision_bid"] if card["decision_bid"] is not None else sig
        adverse = (sig - dec) if (sig is not None and dec is not None) else 0.0
    raw = card["risk_usd"] * card["edge_pct"] / 100.0 - card["fee_drag_usd"]
    if card["qty"] is not None:
        slip = card["qty"] * adverse
    elif sig:
        slip = card["risk_usd"] * adverse / sig
    else:
        slip = 0.0
    approved = raw - slip if action == "APPROVED" else 0.0
    latency = at - card["created_at"] if action in ("APPROVED", "PASSED") else None
    return {"worst_fill_price": dec, "raw_system_delta": round(raw, 4),
            "approved_delta": round(approved, 4), "human_latency_sec": latency}


def write_ledger(conn, card: dict, action: str, at: int) -> dict:
    s = score(card, action, at)
    conn.execute(
        "INSERT INTO shadow_ledger (card_id, bay_id, human_action, side, worst_fill_price, "
        "fee_drag_usd, human_latency_sec, raw_system_delta, approved_delta, quote_source, "
        "unit_label, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (card["id"], card["bay_id"], action, card["side"], s["worst_fill_price"],
         card["fee_drag_usd"], s["human_latency_sec"], s["raw_system_delta"],
         s["approved_delta"], card["quote_source"], card["unit_label"], at))
    return s


# --------------------------------------------------------------------------- cards

def get_card(conn, card_id: int) -> dict | None:
    r = conn.execute("SELECT * FROM approval_cards WHERE id = ?", (card_id,)).fetchone()
    return dict(r) if r else None


def card_view(card: dict) -> dict:
    c = dict(card)
    for col, key in (("order_json", "order"), ("governor_json", "governor"),
                     ("related_symbols", "related_symbols")):
        v = c.pop(col, None)
        c[key] = json.loads(v) if v else None
    return c


def insert_card(conn, f: dict) -> int:
    cols = ("bay_id", "idempotency_key", "title", "thesis", "deterministic_summary", "side", "qty",
            "edge_pct", "fee_drag_usd", "risk_usd", "signal_bid", "signal_ask", "unit_label",
            "order_json", "related_symbols", "governor_json", "session_ended_at", "is_sample",
            "status", "created_at", "expires_at")
    row = {"deterministic_summary": "", "side": "BUY", "qty": None, "fee_drag_usd": 0.0,
           "signal_bid": None, "signal_ask": None, "order_json": None, "related_symbols": None,
           "governor_json": None, "session_ended_at": None, "is_sample": 0, "status": "PENDING"}
    row.update(f)
    cur = conn.execute(f"INSERT INTO approval_cards ({','.join(cols)}) VALUES "
                       f"({','.join('?' * len(cols))})", tuple(row[c] for c in cols))
    return cur.lastrowid


def close_card(conn, card: dict, status: str, at: int, *, pass_reason=None,
               bid=None, ask=None, source=None) -> dict:
    """Move a PENDING card to its final status and grade it. Every proposal gets a ledger row."""
    if bid is None and ask is None:
        if card["quote_at"] is not None:
            bid, ask, source = card["quote_bid"], card["quote_ask"], "worker-quote"
        else:
            bid, ask, source = card["signal_bid"], card["signal_ask"], "signal-only"
    conn.execute("UPDATE approval_cards SET status=?, pass_reason=?, decided_at=?, decision_bid=?, "
                 "decision_ask=?, quote_source=? WHERE id=? AND status='PENDING'",
                 (status, pass_reason, at, bid, ask, source, card["id"]))
    card = get_card(conn, card["id"])
    action = {"APPROVED": "APPROVED", "PASSED": "PASSED", "EXPIRED": "EXPIRED",
              "KILLED": "KILLED"}[status]
    write_ledger(conn, card, action, at)
    return card


def expire_due(conn, at: int) -> list[int]:
    due = [dict(r) for r in conn.execute(
        "SELECT * FROM approval_cards WHERE status='PENDING' AND expires_at <= ?", (at,))]
    for card in due:
        close_card(conn, card, "EXPIRED", card["expires_at"])
        log_event(conn, card["bay_id"], "INFO", "CARD_EXPIRED",
                  f"Card #{card['id']} expired unanswered; still graded: {card['title']}", at)
    return [c["id"] for c in due]


# --------------------------------------------------------------------------- bays

def used_today(conn, bay_id: int, at: int | None = None) -> float:
    """Dollars approved today. Derived from the cards, so it resets itself at local midnight."""
    start = day_start(at)
    r = conn.execute("SELECT COALESCE(SUM(risk_usd), 0) FROM approval_cards WHERE bay_id=? AND "
                     "status='APPROVED' AND unit_label='USD' AND decided_at >= ?",
                     (bay_id, start)).fetchone()
    return round(float(r[0]), 2)


def profitable_days(conn, bay_id: int) -> int:
    """Days on which your approved, settled shadow trades made money. Estimates do not count."""
    by_day: dict[str, float] = defaultdict(float)
    for r in conn.execute("SELECT recorded_at, outcome_net FROM shadow_ledger WHERE bay_id=? AND "
                          "human_action='APPROVED' AND outcome_net IS NOT NULL", (bay_id,)):
        by_day[local_day(r["recorded_at"])] += r["outcome_net"]
    return sum(1 for v in by_day.values() if v > 0)


def refresh_counters(conn, bay_id: int | None = None) -> None:
    ids = [bay_id] if bay_id else [r[0] for r in conn.execute("SELECT id FROM bays")]
    for i in ids:
        conn.execute("UPDATE bays SET daily_used_usd=?, shadow_days_passed=? WHERE id=?",
                     (used_today(conn, i), profitable_days(conn, i), i))


def halt_db(conn, at: int) -> dict:
    """The database half of the Master Kill. Safe to run twice."""
    bays = conn.execute("UPDATE bays SET pre_halt_mode = COALESCE(pre_halt_mode, mode), "
                        "mode='HALTED' WHERE mode NOT IN ('LOCKED','HALTED')").rowcount
    pending = [dict(r) for r in conn.execute("SELECT * FROM approval_cards WHERE status='PENDING'")]
    for card in pending:
        close_card(conn, card, "KILLED", at)
    workers = [dict(r) for r in conn.execute(
        "SELECT id, worker_pid, worker_cmd FROM bays WHERE worker_pid IS NOT NULL")]
    return {"bays_halted": bays, "cards_killed": len(pending), "workers": workers}


def rearm_db(conn) -> int:
    """Restore what the kill switch halted. Never restores LIVE: you climb back on purpose."""
    return conn.execute("UPDATE bays SET mode = CASE WHEN pre_halt_mode IN ('SHADOW','LIVE_CAPPED') "
                        "THEN 'SHADOW' ELSE pre_halt_mode END, pre_halt_mode = NULL "
                        "WHERE pre_halt_mode IS NOT NULL").rowcount


def clean_slate(conn) -> dict:
    """Delete sample data only (the seed rows and simulated cards). Real rows and the audit trail
    stay. A tap meant to clear the demo can never wipe a month of real shadow history."""
    sample = "SELECT id FROM approval_cards WHERE is_sample = 1"
    ledger = conn.execute(f"DELETE FROM shadow_ledger WHERE card_id IN ({sample})").rowcount
    cards = conn.execute("DELETE FROM approval_cards WHERE is_sample = 1").rowcount
    # The seeded heartbeats and Schwab token clock were sample values too.
    conn.execute("UPDATE bays SET last_heartbeat_at=NULL, sensor_latency_ms=0, oauth_expires_at=NULL "
                 "WHERE worker_pid IS NULL")
    refresh_counters(conn)
    return {"cards_deleted": cards, "ledger_rows_deleted": ledger}


# --------------------------------------------------------------------------- state

def scoreboard(conn, bay_id: int, at: int) -> dict:
    rows = conn.execute("SELECT human_action, raw_system_delta, approved_delta, outcome_net, "
                        "human_latency_sec FROM shadow_ledger WHERE bay_id=? AND recorded_at>=? "
                        "ORDER BY recorded_at, id", (bay_id, at - WINDOW_DAYS * DAY)).fetchall()
    settled = [r for r in rows if r["human_action"] == "APPROVED" and r["outcome_net"] is not None]
    cum = peak = dd = 0.0
    for r in settled:
        cum += r["outcome_net"]
        peak = max(peak, cum)
        dd = max(dd, peak - cum)
    lat = [r["human_latency_sec"] for r in rows
           if r["human_action"] == "APPROVED" and r["human_latency_sec"] is not None]
    counts = {a.lower(): sum(1 for r in rows if r["human_action"] == a)
              for a in ("APPROVED", "PASSED", "EXPIRED", "KILLED")}
    return {
        "window_days": WINDOW_DAYS,
        "proposals": len(rows),
        **counts,
        "net_settled": round(sum(r["outcome_net"] for r in settled), 2),
        "settled": len(settled),
        "win_rate": round(100.0 * sum(1 for r in settled if r["outcome_net"] > 0) / len(settled), 1)
        if settled else None,
        "max_drawdown": round(dd, 2),
        "raw_system_edge": round(sum(r["raw_system_delta"] for r in rows), 2),
        "approved_edge": round(sum(r["approved_delta"] for r in rows), 2),
        # What the cards you passed on or let expire went on to do. Your filter's report card.
        "left_on_table": round(sum(r["outcome_net"] for r in rows if r["human_action"] != "APPROVED"
                                   and r["outcome_net"] is not None), 2),
        "median_latency_sec": sorted(lat)[len(lat) // 2] if lat else None,
    }


def _ledger_rows(conn, where: str, args: tuple, limit: int) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT l.*, c.title FROM shadow_ledger l JOIN approval_cards c ON c.id = l.card_id "
        f"WHERE {where} ORDER BY l.recorded_at DESC, l.id DESC LIMIT ?", (*args, limit))]


def snapshot(conn, extra: dict | None = None) -> dict:
    at = now()
    bays = []
    for r in conn.execute("SELECT * FROM bays ORDER BY id"):
        b = dict(r)
        b.pop("worker_cmd", None)
        b["daily_used_usd"] = used_today(conn, b["id"], at)
        b["shadow_days_passed"] = profitable_days(conn, b["id"])
        b["scoreboard"] = scoreboard(conn, b["id"], at)
        b["recent_ledger"] = _ledger_rows(conn, "l.bay_id = ?", (b["id"],), 8)
        b["recent_events"] = [dict(e) for e in conn.execute(
            "SELECT id, severity, event_type, message, created_at FROM system_events "
            "WHERE bay_id = ? ORDER BY id DESC LIMIT 10", (b["id"],))]
        bays.append(b)
    gate = next((b for b in bays if b["id"] == GATE_BAY_ID), None)
    return {
        "global_halted": halted(),
        "halt": read_lock(),
        "server_time": at,
        "bays": bays,
        "gate": {"bay_id": GATE_BAY_ID,
                 "days": gate["shadow_days_passed"] if gate else 0,
                 "target": gate["shadow_days_target"] if gate else 30},
        "pending_cards": [card_view(dict(r)) for r in conn.execute(
            "SELECT * FROM approval_cards WHERE status='PENDING' ORDER BY expires_at, id")],
        "recent_ledger": _ledger_rows(conn, "1 = 1", (), 15),
        "recent_events": [dict(e) for e in conn.execute(
            "SELECT id, bay_id, severity, event_type, message, created_at FROM system_events "
            "ORDER BY id DESC LIMIT 15")],
        "audit": verify_chain(conn),
        **(extra or {}),
    }


# --------------------------------------------------------------------------- seed data

BAYS = [
    dict(id=1, slug="wsop-dojo", name="WSOP Bracelet Dojo", short_name="Dojo", mode="SHADOW",
         mission="Post-session hand review. TexasSolver finds the leak; you decide whether the fix "
                 "goes in tomorrow's drill. Never at the table: NRS 465.075.",
         unit_label="BB", post_session_only=1, sensor_name="Voice + TexasSolver CLI",
         sensor_latency_ms=38),
    dict(id=2, slug="schwab-desk", name="Schwab Event-Mispricing Desk", short_name="Schwab",
         mode="SHADOW", unit_label="USD", sensor_name="SEC EDGAR + Kalshi WS",
         sensor_latency_ms=112, oauth_label="Schwab 7-Day Refresh Token",
         mission="SEC filings against market-implied odds: a shadow order book graded at the worst "
                 "side of the spread, checked by the trade governor."),
    dict(id=3, slug="bid-dissector", name="Contractor Bid Dissector", short_name="Bids",
         mode="LOCKED", unlock_rule=LOCK_RULE,
         mission="Tears a contractor's bid apart line by line against regional cost data."),
    dict(id=4, slug="piano-coach", name="By-Ear Piano Coach", short_name="Piano", mode="LOCKED",
         unlock_rule=LOCK_RULE,
         mission="Listens to a practice take and names the one interval you keep missing."),
    dict(id=5, slug="parcel-radar", name="Distressed Parcel Radar", short_name="Parcels",
         mode="LOCKED", unlock_rule=LOCK_RULE,
         mission="Watches tax-lien and lis pendens filings for parcels worth a drive-by."),
]

# (bay, days_ago, hour, action, latency_s, outcome, card fields). Every company here is fictional.
HISTORY = [
    (1, 9, 22, "APPROVED", 52, 1.10, dict(title="Hand 31: 24bb CO open-jam vs. 45bb BB",
        edge_pct=4.5, risk_usd=24)),
    (1, 7, 23, "APPROVED", 38, 0.60, dict(title="Hand 77: river bluff-catch in a 3-bet pot",
        edge_pct=3.0, risk_usd=30)),
    (1, 5, 21, "APPROVED", 64, -0.90, dict(title="Hand 112: SB complete vs. aggressive BB",
        edge_pct=2.5, risk_usd=20)),
    (1, 5, 22, "PASSED", 21, 0.70, dict(title="Hand 119: 12bb BTN fold vs. CO jam",
        edge_pct=3.5, risk_usd=12, pass_reason="THIN_EDGE")),
    (1, 3, 22, "APPROVED", 47, 2.30, dict(title="Hand 140: bubble overcall with AJo",
        edge_pct=6.0, risk_usd=35)),
    (1, 1, 23, "APPROVED", 33, 0.40, dict(title="Hand 151: turn barrel on a paired board",
        edge_pct=2.0, risk_usd=22)),
    (2, 4, 10, "APPROVED", 74, 14.20, dict(
        title="10-Q going-concern note vs. ARDF Ch. 11 market at 61¢", side="BUY", qty=200,
        signal_bid=0.60, signal_ask=0.61, decision_bid=0.60, decision_ask=0.62, edge_pct=10.0,
        risk_usd=124.0, fee_drag_usd=1.40)),
    (2, 3, 11, "EXPIRED", None, 11.00, dict(
        title="8-K CFO exit vs. QNTR guidance-raise market", side="SELL", qty=150,
        signal_bid=0.52, signal_ask=0.54, edge_pct=7.0, risk_usd=72.0, fee_drag_usd=1.05)),
    (2, 2, 14, "APPROVED", 29, 9.60, dict(
        title="S-4 vote math vs. MRDN deal-closes market at 34¢", side="BUY", qty=300,
        signal_bid=0.33, signal_ask=0.34, decision_bid=0.33, decision_ask=0.34, edge_pct=9.0,
        risk_usd=102.0, fee_drag_usd=1.80)),
    (2, 1, 15, "APPROVED", 112, -6.80, dict(
        title="Index-add rumor vs. TLVX inclusion market at 70¢", side="SELL", qty=100,
        signal_bid=0.70, signal_ask=0.72, decision_bid=0.69, decision_ask=0.71, edge_pct=6.0,
        risk_usd=30.0, fee_drag_usd=0.70)),
]


def _seed(conn) -> None:
    t = now()
    for b in BAYS:
        row = {"pre_halt_mode": None, "unlock_rule": "", "unit_label": "USD", "post_session_only": 0,
               "sensor_name": None, "sensor_latency_ms": 0, "last_heartbeat_at": None,
               "oauth_label": None, "oauth_expires_at": None, **b}
        if row["mode"] != "LOCKED":
            row["last_heartbeat_at"] = t
        if row["oauth_label"]:
            row["oauth_expires_at"] = t + 5 * DAY + 14 * 3600
        cols = list(row)
        conn.execute(f"INSERT INTO bays ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
                     tuple(row[c] for c in cols))

    today = day_start(t)
    for n, (bay, days_ago, hour, action, latency, outcome, f) in enumerate(HISTORY, 1):
        created = today - days_ago * DAY + hour * 3600
        decided = created + (latency if latency is not None else 900)
        unit = "BB" if bay == 1 else "USD"
        card_id = insert_card(conn, {
            "bay_id": bay, "idempotency_key": f"seed-{n:02d}", "title": f["title"],
            "thesis": "Seeded history so the scoreboard has real arithmetic on day one.",
            "deterministic_summary": "", "side": f.get("side", "BUY"), "qty": f.get("qty"),
            "edge_pct": f["edge_pct"], "fee_drag_usd": f.get("fee_drag_usd", 0.0),
            "risk_usd": f["risk_usd"], "signal_bid": f.get("signal_bid"),
            "signal_ask": f.get("signal_ask"), "unit_label": unit, "is_sample": 1,
            "session_ended_at": created - 600 if bay == 1 else None,
            "created_at": created, "expires_at": created + 900})
        card = get_card(conn, card_id)
        bid, ask = f.get("decision_bid"), f.get("decision_ask")
        close_card(conn, card, action, decided, pass_reason=f.get("pass_reason"),
                   bid=bid, ask=ask, source="seed" if bid is not None else None)
        conn.execute("UPDATE shadow_ledger SET outcome_net=?, settled_at=? WHERE card_id=?",
                     (outcome, decided + DAY // 2, card_id))

    # Two live cards, fifteen minutes on the clock.
    insert_card(conn, {
        "bay_id": 1, "idempotency_key": "seed-live-dojo",
        "title": "Review · Day 1, hand 142: 18bb button vs. sticky BB",
        "thesis": "You limped 18bb on the button into a big blind who defends 70% and almost never "
                  "folds. Solver plus ICM says jam the top half of your range here; the limp gave "
                  "back most of a big blind.",
        "deterministic_summary": "TexasSolver, 18bb eff., ICM 30 left / 27 paid: jam +0.92bb, "
                                 "limp +0.03bb, fold 0.00bb.",
        "edge_pct": 5.0, "risk_usd": 18.0, "unit_label": "BB", "is_sample": 1,
        "session_ended_at": today - 3600, "created_at": t, "expires_at": t + 900})
    insert_card(conn, {
        "bay_id": 2, "idempotency_key": "seed-live-schwab",
        "title": "8-K clinical hold vs. HLVN 'approval by Q2' at 43¢",
        "thesis": "A 7:02 a.m. 8-K discloses an FDA clinical hold, yet the 'approved by Q2' contract "
                  "still bids 43¢. The filing supports a fair value near 38¢, so the trade "
                  "is to sell YES at the bid.",
        "deterministic_summary": "Model fair 0.38 · sell 280 YES at bid 0.43 · "
                                 "gross EV $14.00 · fees $1.12.",
        "side": "SELL", "qty": 280, "edge_pct": 8.8, "fee_drag_usd": 1.12, "risk_usd": 159.60,
        "signal_bid": 0.43, "signal_ask": 0.45, "unit_label": "USD", "is_sample": 1,
        "related_symbols": json.dumps(["HLVN"]), "created_at": t, "expires_at": t + 900})

    log_event(conn, None, "INFO", "BOOT_SEED",
              "First boot: 5 bays, 10 settled history rows and 2 live sample cards created.", t)


def init() -> None:
    """Create the schema and, on first boot, the seed data."""
    conn = connect()
    with WRITE_LOCK:
        conn.executescript(SCHEMA)
    with tx() as conn:
        if conn.execute("SELECT COUNT(*) FROM bays").fetchone()[0] == 0:
            _seed(conn)
        refresh_counters(conn)


# --------------------------------------------------------------------------- simulated cards

def sample_card(bay: dict, at: int) -> dict:
    """A fresh, realistic test card for the press-and-hold flow (Settings > Simulate)."""
    rng = random.Random()
    key = f"sim-{at}-{rng.randrange(16**6):06x}"
    if bay["unit_label"] == "BB":
        stack = rng.choice([12, 15, 18, 22, 25])
        hand = rng.randrange(20, 240)
        jam, alt = round(rng.uniform(0.3, 1.4), 2), round(rng.uniform(-0.2, 0.2), 2)
        return {"idempotency_key": key, "unit_label": "BB", "edge_pct": round(rng.uniform(2, 7), 1),
                "risk_usd": float(stack), "fee_drag_usd": 0.0, "session_ended_at": at - 1800,
                "title": f"Review · hand {hand}: {stack}bb {rng.choice(['BTN', 'CO', 'SB'])} spot",
                "thesis": f"At {stack}bb you took the passive line. The solver prefers the jam "
                          "against this opponent profile; the gap is worth drilling.",
                "deterministic_summary": f"Solver EV: jam {jam:+.2f}bb vs. your line {alt:+.2f}bb."}
    side = rng.choice(["BUY", "SELL"])
    bid = round(rng.uniform(0.25, 0.70), 2)
    ask = round(bid + rng.choice([0.01, 0.02, 0.03]), 2)
    qty = rng.choice([50, 100, 150])
    px = ask if side == "BUY" else 1 - bid
    risk = round(qty * px, 2)
    edge = round(rng.uniform(4, 12), 1)
    fees = round(qty * 0.007, 2)
    return {"idempotency_key": key, "unit_label": "USD", "side": side, "qty": qty,
            "signal_bid": bid, "signal_ask": ask, "edge_pct": edge, "risk_usd": risk,
            "fee_drag_usd": fees,
            "title": f"Simulated: {'buy' if side == 'BUY' else 'sell'} {qty} at "
                     f"{(ask if side == 'BUY' else bid):.2f}",
            "thesis": "A simulated filing-versus-price divergence, here so you can test the hold "
                      "button and the ledger without a live engine.",
            "deterministic_summary": f"Edge {edge}% on ${risk:.2f} at risk · fees ${fees:.2f} "
                                     f"· spread {ask - bid:.2f}."}
