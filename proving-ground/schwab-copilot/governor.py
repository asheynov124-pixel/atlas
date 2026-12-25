#!/usr/bin/env python3
"""Trade Governor: the brakes for an AI trading copilot.

An AI is a gas pedal. This file is the brake pedal. Nobody ships a car with only one of them.

The copilot (or you) PROPOSES an order. The governor checks it against your written constitution
and your account as it stands, then returns APPROVE or BLOCK with every reason. It never talks to
a broker. Same rule as the Deadline Checker in cookbook/: the model suggests, code decides.

No terminal needed: ../apps/trade-governor.html is the same rules as a page you open in a browser.

Run (on a Mac, the command is python3; from the repository root, prefix the path
proving-ground/schwab-copilot/):
  python3 governor.py demo                        # eight sample orders, one verdict each
  python3 governor.py check buy 4 VTI 300         # side, shares, symbol, limit price
  python3 governor.py check buy 1 TSLA 400 ira    # add the account: ira, roth_ira, 401k
  python3 governor.py check sell 5 AAPL           # no price means a market order
  python3 governor.py check '{"symbol":"MSFT","side":"buy","qty":5,"limit_price":410}'
  Options for check: --constitution FILE --account FILE --journal FILE (or - for none)
  To practise on the example files, add  --now 2026-12-07T10:20  to any line above. That sets
  the clock by hand, and says so loudly.

`check` needs your own constitution.json and account.json (git ignores both: this repo is
public). Copy the *.example.json files to start. Only `demo` and practice runs use the examples.

It fails closed. Anything missing, misspelled or unreadable blocks new risk and says why. An order
that only reduces risk still passes, with a warning, unless the unreadable part is one its own
rules need. To switch a rule off, write null; leaving it out blocks.

Every verdict is appended to journal.jsonl (one JSON line each) unless --journal is set to "-".
That journal is the scoreboard: the copilot is graded on what it proposed, what the governor
stopped, and what happened next. It is also how the daily loss stop stays on for the whole day.

Exit codes: 0 approved, 1 blocked, 2 could not judge. Times are New York time; a time with a zone
marker (Z or +00:00) is converted. Nothing here is tax or investment advice; it is a seatbelt.
"""

from __future__ import annotations

import json
import re
import sys
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
WASH_DAYS = 30  # IRC 1091: a buy within 30 days before or after a loss sale.
MAX_AGE_MINUTES = 15  # How old the account numbers may be, unless the constitution says otherwise.
LIMIT = 1e9  # No share count, price or balance here is over a billion. Larger is a typing slip.

# NYSE full holidays and 1 p.m. closes. A year that is not listed blocks new risk: add it here
# and in ../apps/trade-governor.html from nyse.com.
HOLIDAYS = {
    2026: "01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25",
    2027: "01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24",
    2028: "01-17 02-21 04-14 05-29 06-19 07-04 09-04 11-23 12-25",
}
EARLY_CLOSES = {2026: "11-27 12-24", 2027: "11-26", 2028: "07-03 11-24"}

# Every field the governor knows. Any other name blocks, unless it starts with "_" (a note).
ORDER_FIELDS = ("symbol", "side", "qty", "limit_price", "order_type", "instrument", "account",
                "est_price", "thesis", "exit", "wrong_if", "note")
RULE_FIELDS = ("max_order_pct", "max_position_pct", "max_daily_loss_pct", "max_orders_per_day",
               "cooldown_after_loss_minutes", "max_account_age_minutes", "require_limit_orders",
               "cash_account", "wash_sale_guard", "trading_window", "allowed_symbols",
               "restricted_symbols", "allow_short", "allow_options")
ACCOUNT_FIELDS = ("as_of", "equity", "start_of_day_equity", "day_low_equity", "loss_stop_hit_on",
                  "settled_cash", "unsettled_cash", "orders_today", "last_loss_closed_at",
                  "positions", "pending_orders", "recent_loss_sales", "recent_buys")
POSITION_FIELDS = ("qty", "price", "cost_basis", "funds_settle_on")
PENDING_FIELDS = ("symbol", "side", "qty", "limit_price", "account")
LOSS_FIELDS = ("symbol", "date", "loss", "account")
BUY_FIELDS = ("symbol", "date", "account")

# Account names, compared as letters and digits only: "Roth IRA" is "rothira".
TAXABLE = ("taxable", "taxablebrokerage", "brokerage", "individual", "individualbrokerage",
           "joint", "jointbrokerage")
RETIREMENT = ("roth", "401k", "roth401k", "solo401k", "403b", "457", "457b", "tsp", "hsa", "sep")

BLOCK = "BLOCK"
WARN = "WARN"


@dataclass
class Finding:
    level: str  # BLOCK or WARN
    rule: str
    why: str


@dataclass
class Verdict:
    decision: str  # APPROVE or BLOCK
    order: dict
    findings: list[Finding] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"decision": self.decision, "order": self.order,
                "findings": [asdict(f) for f in self.findings]}


# ---------------------------------------------------------------- Reading one value
# Each reader returns None for anything it cannot use. None of them raises.

def _number(v, low: float = -LIMIT) -> float | None:
    """A real number from low to a billion. Text, true/false, NaN and infinity are not numbers."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= LIMIT:
        return None
    return float(v) + 0.0  # + 0.0 turns -0.0 into 0.0


def _above_zero(v) -> float | None:
    n = _number(v)
    return n if n is not None and n > 0 else None


def _word(v) -> str:
    return v.strip(" \t\r\n").lower() if isinstance(v, str) else ""


def _ticker(v) -> str | None:
    """One spelling for a stock: ' brk/b ', 'BRK-B' and 'BRK.B' are all BRK.B."""
    if not isinstance(v, str):
        return None
    m = re.fullmatch(r"([A-Za-z]{1,5})(?:[./ -]([A-Za-z]{1,3}))?", v.strip(" \t\r\n"))
    if not m:
        return None
    return (m[1] + ("." + m[2] if m[2] else "")).upper()


def _option_root(v) -> str | None:
    """The stock behind an option contract symbol: 'ACME  270115C00050000' gives ACME."""
    if not isinstance(v, str):
        return None
    m = re.fullmatch(r"\.?([A-Za-z]{1,6})(?=[ -~]*[0-9])[ _0-9][ -~]*", v.strip(" \t\r\n"))
    return m[1].upper() if m else None


def _new_york() -> ZoneInfo | None:
    try:
        return ZoneInfo("America/New_York")
    except Exception:  # no time zone data on this computer
        return None


def new_york_now() -> datetime | None:
    zone = _new_york()
    return datetime.now(zone).replace(tzinfo=None, microsecond=0) if zone else None


def _clock(v) -> datetime | None:
    """A date and time, as New York wall-clock time. A zone marker is converted, never dropped."""
    m = re.fullmatch(r"(20[0-9]{2}-[0-9]{2}-[0-9]{2})[T ]([0-9]{2}:[0-9]{2})(?::([0-9]{2})"
                     r"(?:\.[0-9]+)?)?(?:(Z)|([+-])([0-9]{2}):?([0-9]{2}))?",
                     v if isinstance(v, str) else "")
    if not m:
        return None
    try:
        t = datetime.fromisoformat(f"{m[1]}T{m[2]}:{m[3] or '00'}")
    except ValueError:
        return None
    if not m[4] and not m[5]:
        return t
    hours, minutes, zone = int(m[6] or 0), int(m[7] or 0), _new_york()
    if hours > 23 or minutes > 59 or not zone:
        return None
    ahead = timedelta(hours=hours, minutes=minutes) * (-1 if m[5] == "-" else 1)
    return (t - ahead).replace(tzinfo=timezone.utc).astimezone(zone).replace(tzinfo=None)


def _day(v) -> date | None:
    """A date, or the New York date of a full time."""
    if isinstance(v, str) and re.fullmatch(r"20[0-9]{2}-[0-9]{2}-[0-9]{2}", v):
        v += "T00:00"
    t = _clock(v)
    return t.date() if t else None


def _hhmm(v) -> time | None:
    if not isinstance(v, str) or not re.fullmatch(r"[0-9]{2}:[0-9]{2}(:[0-9]{2})?", v):
        return None
    try:
        return time.fromisoformat(v)
    except ValueError:
        return None


def _account_kind(v) -> str:
    """taxable, retirement or unknown."""
    name = re.sub(r"[^a-z0-9]", "", _word(v))
    if name in TAXABLE:
        return "taxable"
    return "retirement" if name in RETIREMENT or name.endswith("ira") else "unknown"


def _plain(n: float) -> str:
    text = f"{n:.4f}".rstrip("0").rstrip(".")
    return "0" if text == "-0" else text


def _found(v) -> str:
    """How a value that could not be used is named in a reason."""
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, str):
        return f'"{v}"' if re.fullmatch(r"[ -~]{0,40}", v) else "unreadable text"
    if isinstance(v, (int, float)):
        n = _number(v)
        return "a number out of range" if n is None else _plain(n)
    return "a list" if isinstance(v, list) else "an object" if isinstance(v, dict) else "a value"


def _show(v) -> str:
    """A value as typed, for printing: never control characters or anything that cannot print."""
    return str(v) if not isinstance(v, bool) and _number(v) is not None else _found(v).strip('"')


def _strangers(d: dict, known: tuple) -> list[str]:
    """Names in d that the governor does not know."""
    names = sorted(str(k) for k in d if k not in known and not str(k).startswith("_"))
    return [_found(k) for k in names]


# ---------------------------------------------------------------- Reading the three inputs
# One strict pass before any rule runs. A problem goes on one of two lists:
#   stop: no order can be judged without it, so every order blocks.
#   hold: blocks new risk. An order that only reduces risk passes with a warning.

def _read_order(o, stop: list) -> dict | None:
    if not isinstance(o, dict):
        stop.append("The order must be an object with symbol, side, qty and limit_price.")
        return None
    for name in _strangers(o, ORDER_FIELDS):
        stop.append(f"The order has a field the governor does not know: {name}. Remove it, or "
                    "start its name with _ if it is only a note.")
    symbol, root = _ticker(o.get("symbol")), None
    if not symbol:
        root = _option_root(o.get("symbol"))
        if not root:
            stop.append("Order needs a symbol: a plain stock ticker such as VTI or BRK.B "
                        f"(found {_found(o.get('symbol'))}).")
    side = _word(o.get("side"))
    if side not in ("buy", "sell", "sell_short"):
        stop.append("Order needs a side of buy, sell or sell_short "
                    f"(found {_found(o.get('side'))}).")
    qty = _above_zero(o.get("qty"))
    if qty is None:
        stop.append(f"Quantity must be a number above zero (found {_found(o.get('qty'))}).")
    price = None
    if o.get("limit_price") is not None:
        price = _above_zero(o["limit_price"])
        if price is None:
            stop.append("limit_price must be a number above zero "
                        f"(found {_found(o['limit_price'])}).")
    if o.get("est_price") is not None and _above_zero(o["est_price"]) is None:
        stop.append(f"est_price must be a number above zero (found {_found(o['est_price'])}).")
    if o.get("order_type") is not None:
        kind = _word(o["order_type"])
        if kind not in ("limit", "market"):
            stop.append(f"order_type must be limit or market (found {_found(o['order_type'])}).")
        elif (kind == "limit") != (o.get("limit_price") is not None):
            stop.append("order_type and limit_price disagree. A limit order needs a limit_price; "
                        "a market order cannot have one.")
    instrument = _word(o.get("instrument", "stock"))
    if instrument not in ("stock", "option"):
        stop.append(f"Unknown instrument (found {_found(o.get('instrument'))}). "
                    "The governor knows stock.")
    return {"symbol": symbol or root, "side": side, "qty": qty, "price": price,
            "option": instrument == "option" or bool(root),
            "account": _account_kind(o.get("account", "taxable")),
            "account_text": _found(o.get("account")), "account_named": "account" in o}


def _read_rules(c, stop: list, hold: list) -> dict:
    if not isinstance(c, dict):
        stop.append("Your rules cannot be read: they must be one JSON object.")
        return {}
    r: dict = {}

    def missing(key: str, problems: list) -> bool:
        if key in c:
            return False
        problems.append(f"{key} is missing from your rules. Write null if you want that rule off.")
        return True

    for name in _strangers(c, RULE_FIELDS):
        hold.append(f"Your rules have a name the governor does not know: {name}. Check the "
                    "spelling, or start it with _ if it is only a note.")
    r["max_account_age_minutes"] = MAX_AGE_MINUTES
    for key in RULE_FIELDS[:6]:
        if key == "max_account_age_minutes" and key not in c or missing(key, hold):
            continue
        r[key] = _number(c[key], 0)
        whole = key == "max_orders_per_day"
        if c[key] is not None and (r[key] is None or whole and r[key] % 1):
            hold.append(f"{key} must be a {'whole ' if whole else ''}number, 0 or more, or null "
                        f"to switch it off (found {_found(c[key])}).")
    for key, problems in (("require_limit_orders", stop), ("cash_account", stop),
                          ("wash_sale_guard", hold)):
        if not missing(key, problems):
            r[key] = c[key]
            if c[key] is not None and not isinstance(c[key], bool):
                problems.append(f"{key} must be true or false, without quotes "
                                f"(found {_found(c[key])}).")
    if not missing("trading_window", stop) and c["trading_window"] is not None:
        w = c["trading_window"]
        ends = [_hhmm(w.get(k)) for k in ("start", "end")] if isinstance(w, dict) else [None]
        if None in ends or ends[0] >= ends[1] or _strangers(w, ("start", "end")):
            stop.append('trading_window needs a start and a later end, such as {"start": "09:45", '
                        '"end": "15:45"}, or null to switch it off.')
        else:
            r["window"] = ends
            r["window_text"] = (w["start"], w["end"])
    for key in ("allowed_symbols", "restricted_symbols"):
        r[key] = []
        if missing(key, stop) or c[key] is None:
            continue
        if not isinstance(c[key], list):
            stop.append(f'{key} must be a list, such as ["ACME", "XYZ"] '
                        f"(found {_found(c[key])}).")
            continue
        r[key] = [_ticker(s) for s in c[key]]
        for s in c[key]:
            if not _ticker(s):
                stop.append(f"{key} has an entry that is not one plain ticker: {_found(s)}.")
    r["restricted_off"] = "restricted_symbols" in c and c["restricted_symbols"] is None
    r["old_settings"] = [k for k in ("allow_short", "allow_options")
                         if c.get(k) is not None and c[k] is not False]
    return r


def _read_account(a, r: dict, symbol, today: date, stop: list, hold: list) -> dict:
    if not isinstance(a, dict):
        stop.append("The account cannot be read: it must be one JSON object.")
        return {}
    got: dict = {}
    for name in _strangers(a, ACCOUNT_FIELDS):
        hold.append(f"The account has a name the governor does not know: {name}. Check the "
                    "spelling, or start it with _ if it is only a note.")

    got["as_of"] = _clock(a.get("as_of"))
    if not got["as_of"]:
        hold.append("The account does not say when its numbers were true. as_of needs a time such "
                    f"as 2026-12-07T10:15 (found {_found(a.get('as_of'))}).")

    def figure(key: str, needed: bool, low: float, wanted: str, whole: bool = False) -> None:
        v = a.get(key)
        got[key] = _number(v, low)
        if whole and got[key] is not None and got[key] % 1:
            got[key] = None
        if got[key] is None and (needed or v is not None):
            hold.append(f"{key} must be {wanted} (found {_found(v)}). Update the account first.")

    figure("equity", True, 1, "the account value now, at least 1")
    figure("start_of_day_equity", r.get("max_daily_loss_pct") is not None, 1,
           "the account value at today's open, at least 1, for the daily loss stop")
    figure("day_low_equity", False, 0, "the account's low today, 0 or more")
    figure("orders_today", r.get("max_orders_per_day") is not None, 0,
           "the whole number of orders placed today, 0 or more", whole=True)
    cash = r.get("cash_account") is True
    figure("settled_cash", cash, -LIMIT, "a number")
    figure("unsettled_cash", cash, -LIMIT, "a number")

    def moment(key: str, read, needed: bool, wanted: str) -> None:
        v = a.get(key)
        got[key] = None if v is None or v == "" else read(v)
        if got[key] is None and (key not in a and needed or v is not None and v != ""):
            hold.append(f"{key} must be {wanted}, or null for none today "
                        f"(found {_found(v) if key in a else 'nothing'}).")

    moment("last_loss_closed_at", _clock, r.get("cooldown_after_loss_minutes") is not None,
           "a time such as 2026-12-07T09:20")
    moment("loss_stop_hit_on", _day, False, "a date such as 2026-12-07")

    got["held"] = {"qty": 0.0, "price": None, "cost_basis": None, "funds_settle_on": None}
    seen = set()
    positions = a.get("positions")
    if not isinstance(positions, dict):
        stop.append("The account needs its positions, as an object by symbol ({} if you hold "
                    f"nothing; found {_found(positions)}).")
        positions = {}
    for key in sorted(map(str, positions)):
        p, name = positions.get(key), _ticker(key)
        if not name:
            if not _option_root(key) and not key.startswith("_"):
                hold.append(f"A position has a symbol that is not a plain ticker: {_found(key)}. "
                            "Correct it, or start it with _ to leave it out.")
            continue
        mine = stop if name == symbol else hold
        if name in seen:
            mine.append(f"{name} is in your positions twice. Put it on one line.")
        seen.add(name)
        if not isinstance(p, dict):
            mine.append(f"The {name} position must be an object with a qty (found {_found(p)}).")
            continue
        for other in _strangers(p, POSITION_FIELDS):
            hold.append(f"The {name} position has a name the governor does not know: {other}.")
        row = {"qty": _number(p.get("qty"))}
        if row["qty"] is None:
            mine.append(f"The {name} position needs a qty (found {_found(p.get('qty'))}).")
        for k in ("price", "cost_basis"):
            row[k] = _number(p.get(k), 0)
            if row[k] is None and p.get(k) is not None:
                hold.append(f"The {name} {k} must be a number, 0 or more (found {_found(p[k])}).")
        settles = p.get("funds_settle_on")
        row["funds_settle_on"] = None if settles is None or settles == "" else _day(settles)
        if row["funds_settle_on"] is None and settles is not None and settles != "":
            mine.append(f"The {name} funds_settle_on must be a date (found {_found(settles)}).")
        if name == symbol:
            got["held"] = row

    def rows(key: str, needed: bool, label: str, known: tuple) -> list:
        v = a.get(key)
        if not isinstance(v, list):
            if needed or v is not None:
                hold.append(f"{key} must be a list ([] for none; found {_found(v)}).")
            return []
        good = []
        for i, row in enumerate(v, 1):
            if not isinstance(row, dict):
                hold.append(f"{label} {i} must be an object (found {_found(row)}).")
                continue
            for other in _strangers(row, known):
                hold.append(f"{label} {i} has a name the governor does not know: {other}.")
            good.append((f"{label} {i}", row))
        return good

    # Orders already placed that the numbers above do not show yet. Buys take up room and cash.
    # Sells only take shares away: they free nothing until they fill and you update the account.
    got.update(bought=0.0, sold=0.0, spent=0.0, loss_sales=[], buys=[])
    for label, row in rows("pending_orders", False, "Placed order", PENDING_FIELDS):
        name, side, n = _ticker(row.get("symbol")), _word(row.get("side")), _number(row.get("qty"))
        price = _above_zero(row.get("limit_price"))
        buying = side == "buy"
        if not name or side not in ("buy", "sell", "sell_short") or not n or n < 0 \
                or price is None and (buying or row.get("limit_price") is not None):
            (hold if name and name != symbol else stop).append(
                f"{label} cannot be counted: it needs a plain symbol, a side, a qty and a "
                "limit_price. Update your account numbers, then take it off the list.")
            continue
        got["spent"] += n * price if buying else 0
        if name == symbol and buying:
            got["bought"] += n
            got["buys"].append({"on": today, "row": row})
        elif name == symbol:
            got["sold"] += n
            basis = got["held"]["cost_basis"]
            if price is not None and basis is not None and price < basis:
                got["loss_sales"].append({"on": today, "loss": (basis - price) * n})

    guard = r.get("wash_sale_guard") is True
    for key, label, known, into in (
            ("recent_loss_sales", "Loss sale", LOSS_FIELDS, got["loss_sales"]),
            ("recent_buys", "Recent buy", BUY_FIELDS, got["buys"])):
        for name, row in rows(key, guard, label, known):
            stock, on = _ticker(row.get("symbol")), _day(row.get("date"))
            if not stock and not _option_root(row.get("symbol")):
                hold.append(f"{name} needs a symbol (found {_found(row.get('symbol'))}).")
            if not on or on > today:
                hold.append(f"{name} needs its date, not later than today "
                            f"(found {_found(row.get('date'))}).")
            loss = _number(row.get("loss"), 0)
            if loss is None and row.get("loss") is not None:
                hold.append(f"{name} needs its loss as a number, 0 or more "
                            f"(found {_found(row['loss'])}).")
            if stock and stock == symbol and on and on <= today:
                into.append({"on": on, "loss": loss, "row": row})
    return got


def _loss_today(got: dict, today: date) -> float | None:
    """How far down the account is, or was at its low, since today's open. None if not known."""
    opened, now, low = (got.get(k) for k in ("start_of_day_equity", "equity", "day_low_equity"))
    if opened is None or now is None or not got["as_of"] or got["as_of"].date() != today:
        return None
    return (opened - (now if low is None else min(now, low))) / opened


def loss_stop_hit(constitution, account, now: str | None = None) -> bool:
    """True if these numbers are at or past the daily loss stop. Callers save it for the day."""
    at = new_york_now() if now is None else _clock(now)
    r = _read_rules(constitution, [], [])
    if at is None or r.get("max_daily_loss_pct") is None or not isinstance(account, dict):
        return False
    got = _read_account(account, r, None, at.date(), [], [])
    loss = _loss_today(got, at.date())
    return loss is not None and loss >= r["max_daily_loss_pct"] / 100


# ---------------------------------------------------------------- The rules

def check(order: dict, constitution: dict, account: dict, now: str | None = None) -> Verdict:
    """Return the verdict for one proposed order. No files, no network, no exceptions.

    now is the current New York time, as text. Left out, it is read from this computer's clock.
    The account's own as_of only says how old its numbers are.
    """
    out: list[Finding] = []

    def block(rule: str, why: str) -> None:
        out.append(Finding(BLOCK, rule, why))

    def warn(rule: str, why: str) -> None:
        out.append(Finding(WARN, rule, why))

    def verdict() -> Verdict:
        blocked = any(f.level == BLOCK for f in out)
        return Verdict(BLOCK if blocked else "APPROVE", order, out)

    # 0. Can everything be read?
    stop: list[str] = []
    hold: list[str] = []
    at = new_york_now() if now is None else _clock(now)
    if at is None:
        block("well-formed", "The current New York time cannot be read, so no rule about time "
              "can be checked.")
        return verdict()
    today = at.date()
    o = _read_order(order, stop)
    sym = o["symbol"] if o else None
    r = _read_rules(constitution, stop, hold)
    a = _read_account(account, r, sym, today, stop, hold)
    if stop:
        for why in stop + hold:
            block("well-formed", why)
        return verdict()

    side, qty, price = o["side"], o["qty"], o["price"]
    held_qty = a["held"]["qty"]
    can_sell = held_qty - a["sold"]  # shares not already promised to a placed sell
    could_hold = held_qty + a["bought"]
    is_short = side == "sell_short" or (side == "sell" and qty > can_sell + 1e-9)
    is_cover = side == "buy" and could_hold + qty <= 1e-9  # buying back part or all of a short
    adds_risk = is_short or (side == "buy" and not is_cover)
    risk = block if adds_risk else warn  # for rules that never stop an order that reduces risk
    may_go = "" if adds_risk else " This order only reduces risk, so it may go."

    # 1. Restricted list: hard stop, checked first, no override from inside the code.
    if sym in r["restricted_symbols"]:
        block("restricted-list", f"{sym} is on your restricted list (firm clients, adversaries, "
              "anything you may hold inside information about). United States v. O'Hagan, "
              "521 U.S. 642 (1997), was a law-firm partner trading on a firm client's deal. "
              "A bot does not know who your clients are unless you tell it here.")
    if r["restricted_off"]:
        warn("restricted-list", "Your restricted list is switched off (null). If you have no "
             "restricted names, write [] instead.")

    # 2. Universe.
    if r["allowed_symbols"] and sym not in r["allowed_symbols"]:
        block("universe", f"{sym} is outside the allowed list. Add it to the constitution on "
              "purpose, not in the middle of a trade.")

    # 3. Instruments and direction. Options and shorts always block until they can be sized.
    for name in r["old_settings"]:
        warn("old-setting", f"{name} in your rules no longer does anything. The governor cannot "
             "size options or short sales yet, so it always blocks them. Remove it from your "
             "rules.")
    if o["option"]:
        block("instrument", "This is an option. The governor cannot size options yet, so it "
              "always blocks them.")
        return verdict()
    if is_short:
        promised = f", {_plain(a['sold'])} of them already in a placed sell" if a["sold"] else ""
        block("no-shorts", f"This would leave you short {sym} (selling {_plain(qty)}, holding "
              f"{_plain(held_qty)}{promised}). The governor cannot size short sales yet, so it "
              "always blocks them.")
    if o["account"] == "unknown":
        risk("account-type", "The governor does not know this kind of account (found "
             f"{o['account_text']}). Use taxable, ira, roth_ira or 401k. It matters because a "
             f"wash sale into a retirement account loses the tax loss for good.{may_go}")

    # 4. A price to size the order with. The order's own est_price is never trusted for this.
    if price is None:
        if r["require_limit_orders"]:
            block("limit-orders-only", "Market orders are off. Give a limit_price, so a fast "
                  "market cannot fill you somewhere you never agreed to.")
            return verdict()
        price = a["held"]["price"]
        if not price:
            block("well-formed", f"No limit_price, and no price for {sym} in the account to size "
                  "the order with.")
            return verdict()

    for why in hold:
        risk("well-formed", why + may_go)
    if hold and adds_risk:
        return verdict()
    notional = price * qty

    # 5. Old numbers: every rule below is only as good as the account it reads.
    if a["as_of"]:
        age, limit = (at - a["as_of"]).total_seconds(), r["max_account_age_minutes"]
        stamp = f"{a['as_of']:%Y-%m-%d %H:%M}"
        if age < -60:
            risk("account-age", f"The account numbers are dated {stamp}, which is after the "
                 f"current time, {at:%Y-%m-%d %H:%M}. Correct as_of.{may_go}")
        elif a["as_of"].date() != today:
            risk("account-age", f"The account numbers are from {stamp}, not from today. Update "
                 f"them before you take new risk.{may_go}")
        elif limit is not None and age > limit * 60:
            risk("account-age", f"The account numbers are from {stamp}, {int(age // 60)} minutes "
                 f"ago; the limit is {_plain(limit)}. Update them before you take new "
                 f"risk.{may_go}")

    # 6. Size.
    equity = a["equity"]
    max_order = r["max_order_pct"] if adds_risk else None
    if max_order is not None and notional > equity * max_order / 100:
        block("order-size", f"Order is ${notional:,.0f}, {notional / equity:.1%} of equity; the "
              f"cap is {_plain(max_order)}%.")
    max_pos = r["max_position_pct"] if adds_risk and side == "buy" else None
    if max_pos is not None:
        after = (could_hold + qty) * price
        if after > equity * max_pos / 100:
            block("position-size", f"{sym} would be ${after:,.0f}, {after / equity:.1%} of "
                  f"equity; the cap per name is {_plain(max_pos)}%.")

    # 7. Daily loss stop: once hit, only risk-reducing orders pass for the rest of the day.
    max_loss = r.get("max_daily_loss_pct")
    if max_loss is not None:
        loss = _loss_today(a, today)
        rest = may_go or (" Closing or reducing positions is still allowed. New risk waits for "
                          "tomorrow.")
        if loss is not None and loss >= max_loss / 100:
            risk("daily-loss-stop", f"Down {loss:.2%} today; the stop is "
                 f"{_plain(max_loss)}%.{rest}")
        elif a["loss_stop_hit_on"] == today:
            risk("daily-loss-stop", f"The {_plain(max_loss)}% daily loss stop was hit earlier "
                 f"today, and a bounce does not lift it.{rest}")

    # 8. Tilt guard: a cooling-off period after a losing trade closes.
    cool, lost = r.get("cooldown_after_loss_minutes"), a["last_loss_closed_at"]
    if cool and lost and adds_risk and (at - lost).total_seconds() < cool * 60:
        ready = lost + timedelta(seconds=int(cool * 60))
        block("tilt-cooldown", f"A losing trade closed at {lost:%H:%M}. No new "
              f"risk until {ready:%H:%M}. Revenge trading is a poker leak with a ticker.")

    # 9. Throttle.
    max_orders = r["max_orders_per_day"] if adds_risk else None
    if max_orders is not None and a["orders_today"] >= max_orders:
        block("order-count", f"{_plain(a['orders_today'])} orders already today; the cap is "
              f"{_plain(max_orders)}.")

    # 10. Trading window (skip the opening and closing scramble, and days the market is shut).
    if "window" in r:
        start, end = r["window"]
        if today.year not in HOLIDAYS:
            risk("trading-window", f"The governor has no market holidays for {today.year}, so it "
                 f"cannot tell if the market is open. Its holiday table needs updating.{may_go}")
        month_day = f"{today:%m-%d}"
        if today.weekday() >= 5:
            block("trading-window", "It is the weekend and the market is shut. An order placed "
                  "now waits for the opening scramble.")
        elif month_day in HOLIDAYS.get(today.year, ""):
            block("trading-window", f"The market is shut today, {today}, for a holiday. An order "
                  "placed now waits for the opening scramble.")
        elif month_day in EARLY_CLOSES.get(today.year, "") and at.time() >= time(13):
            block("trading-window", f"It is {at:%H:%M}, and the market closed early today, at "
                  "13:00 New York time.")
        elif not (start <= at.time() <= end):
            block("trading-window", f"It is {at:%H:%M}; orders go in between "
                  f"{r['window_text'][0]} and {r['window_text'][1]} New York time.")

    # 11. Cash-account settlement (US stocks settle T+1 since May 28, 2024).
    if r["cash_account"]:
        if side == "buy" and a["settled_cash"] is not None and a["unsettled_cash"] is not None:
            settled = a["settled_cash"] - a["spent"]
            total = settled + a["unsettled_cash"]
            if notional > total:
                risk("buying-power", f"Order needs ${notional:,.0f}; settled plus unsettled cash "
                     f"is ${total:,.0f}.{may_go}")
            elif notional > settled:
                warn("good-faith", f"This buy uses ${min(notional, notional - settled):,.0f} of "
                     f"unsettled cash. Do not sell {sym} until those funds settle, or it is a "
                     "good-faith violation. Repeat violations get a cash account restricted to "
                     "settled funds for 90 days at most brokers; check Schwab's current policy.")
        locked = a["held"]["funds_settle_on"]
        if side == "sell" and locked and today < locked:
            block("good-faith", f"{sym} was bought with funds that settle {locked}. Selling "
                  "before then is a good-faith violation.")

    # 12. Wash sales (IRC 1091). The window is 30 days before, the day itself, and 30 days after.
    if r.get("wash_sale_guard") is True and side == "buy":
        for s in a["loss_sales"]:
            gap = (today - s["on"]).days
            if gap > WASH_DAYS:
                continue
            lost_money = "at a loss" if s["loss"] is None else f"at a ${s['loss']:,.0f} loss"
            if o["account"] == "retirement":
                block("wash-sale-ira", f"You sold {sym} {lost_money} on {s['on']}. Buying it "
                      "back in a retirement account inside 30 days does not defer the loss, it "
                      "deletes it (Rev. Rul. 2008-5, on IRAs).")
            else:
                clean = s["on"] + timedelta(days=WASH_DAYS + 1)
                unnamed = "" if o["account_named"] else (
                    " This assumes a taxable account; in an IRA the loss would be gone for good.")
                warn("wash-sale", f"You sold {sym} {lost_money} on {s['on']}. Rebuying now "
                     f"({gap} days later) disallows that loss and moves it into the new shares' "
                     f"basis. Clean date: {clean}.{unnamed}")
    basis = a["held"]["cost_basis"]
    if r.get("wash_sale_guard") is True and side == "sell" and basis is not None \
            and price < basis and held_qty > 0:
        loss = (basis - price) * min(qty, held_qty)
        told = set()
        for b in a["buys"]:
            gap = (today - b["on"]).days
            kind = _account_kind(b["row"].get("account", "taxable"))
            if gap > WASH_DAYS or kind in told:
                continue
            told.add(kind)  # one warning for each kind of account
            when = "today" if gap == 0 else f"{gap} days ago"
            bought = (f"Selling {sym} at a ~${loss:,.0f} loss, but you bought {sym} on "
                      f"{b['on']} ({when}, account: "
                      f"{_found(b['row'].get('account', 'taxable'))}).")
            if kind == "taxable":
                warn("wash-sale", f"{bought} Part or all of this loss may be washed.")
            else:
                warn("wash-sale-ira", f"{bought} That {'is' if kind == 'retirement' else 'may be'}"
                     " a retirement account. The part of the loss that buy washes is not "
                     "deferred, it is gone for good (Rev. Rul. 2008-5, on IRAs). Think hard "
                     "before you sell at a loss today.")
        warn("wash-sale-reminder", f"If this sells at a loss, do not buy {sym} (or "
             f"anything substantially identical) in ANY account, IRA included, before "
             f"{today + timedelta(days=WASH_DAYS + 1)}.")
    return verdict()


def _writable(v):
    """NaN and infinity are not JSON, so the journal keeps them as text."""
    if isinstance(v, dict):
        return {str(k): _writable(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_writable(x) for x in v]
    return str(v) if isinstance(v, float) and (v != v or abs(v) == float("inf")) else v


def journal(verdict: Verdict, path: Path, as_of: str, **more) -> None:
    line = {"logged_for": as_of, **more, **verdict.to_dict()}
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(_writable(line), allow_nan=False) + "\n")


def render(v: Verdict) -> str:
    o = v.order if isinstance(v.order, dict) else {}
    price = o.get("limit_price")
    head = (f"{v.decision:<7}  {_show(o.get('side', '?'))} {_show(o.get('qty', '?'))} "
            f"{_show(o.get('symbol', '?')).upper()} @ {'MKT' if price is None else _show(price)}")
    lines = [head]
    for f in v.findings:
        lines.append(f"   [{f.level}] {f.rule}: {f.why}")
    if not v.findings:
        lines.append("   clean: no rule touched")
    return "\n".join(lines)


DEMO_ORDERS = [
    ("A plain, sized buy", {"symbol": "VTI", "side": "buy", "qty": 4, "limit_price": 300}),
    ("Too big", {"symbol": "NVDA", "side": "buy", "qty": 40, "limit_price": 180}),
    ("Restricted name", {"symbol": "ACME", "side": "buy", "qty": 2, "limit_price": 50}),
    ("Market order", {"symbol": "VTI", "side": "buy", "qty": 1}),
    ("Rebuy after a loss (taxable)", {"symbol": "TSLA", "side": "buy", "qty": 1,
                                      "limit_price": 400}),
    ("Rebuy after a loss (IRA)", {"symbol": "TSLA", "side": "buy", "qty": 1,
                                  "limit_price": 400, "account": "ira"}),
    ("Sell before funds settle", {"symbol": "AAPL", "side": "sell", "qty": 5,
                                  "limit_price": 230}),
    ("Accidental short", {"symbol": "MSFT", "side": "sell", "qty": 20, "limit_price": 400}),
]


ACCOUNTS = ("taxable", "ira", "roth", "roth_ira", "401k")


def parse_order(words: list[str]) -> dict:
    """Read an order from JSON, or from plain words: buy 4 VTI 300 [ira] [option]."""
    if len(words) == 1 and words[0].lstrip().startswith("{"):
        try:
            return json.loads(words[0], object_pairs_hook=_one_of_each)
        except json.JSONDecodeError as e:
            raise ValueError(f"that order is not valid JSON ({e.msg}). Plain words work too: "
                             "check buy 4 VTI 300") from None
        except RecursionError:
            raise ValueError("that order is nested too deeply") from None
    if not words or words[0].lower() not in ("buy", "sell", "sell_short", "short"):
        raise ValueError("start with the side: check buy 4 VTI 300, or check sell 5 AAPL 230")
    side = "sell_short" if words[0].lower() == "short" else words[0].lower()
    rest = words[1:]
    try:
        qty = float(rest[0])
    except (IndexError, ValueError):
        raise ValueError("after the side comes the number of shares: check buy 4 VTI 300") from None
    order: dict = {"side": side, "qty": int(qty) if qty.is_integer() else qty}
    if len(rest) < 2:
        raise ValueError("after the shares comes the symbol: check buy 4 VTI 300")
    order["symbol"] = rest[1].upper()
    for w in rest[2:]:
        lw = w.lower().lstrip("$")
        if lw in ACCOUNTS:
            order["account"] = lw
        elif lw in ("stock", "option"):
            order["instrument"] = lw
        else:
            try:
                px = float(lw)
                order["limit_price"] = int(px) if px.is_integer() else px
            except ValueError:
                raise ValueError(f"did not understand '{w}'. Expected a limit price or an "
                                 f"account ({', '.join(ACCOUNTS)})") from None
    return order


def _one_of_each(pairs: list) -> dict:
    d = dict(pairs)
    if len(d) != len(pairs):
        names = [k for k, _ in pairs]
        raise ValueError(f"{_found(next(k for k in names if names.count(k) > 1))} is in it twice")
    return d


def _load(path: Path):
    """Read one JSON file, or raise ValueError with a plain reason."""
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=_one_of_each)
    except json.JSONDecodeError as e:
        raise ValueError(f"{path} is not valid JSON ({e.msg}, line {e.lineno})") from None
    except OSError as e:
        raise ValueError(f"{path} cannot be read ({e.strerror})") from None
    except (ValueError, RecursionError) as e:
        raise ValueError(f"{path} cannot be used: {e}") from None


def _own_file(name: str) -> Path:
    """Your own constitution.json or account.json. A real order is never judged by the example."""
    mine = HERE / f"{name}.json"
    if mine.exists():
        return mine
    near = [p.name for p in sorted(HERE.glob(f"{name}*")) if p.name != f"{name}.example.json"]
    hint = f" There is a file called {near[0]}: rename it to {name}.json." if near else ""
    raise ValueError(f"there is no {name}.json in {HERE}, and a real order is never judged by the "
                     f"example. Copy {name}.example.json to {name}.json and put your own numbers "
                     f"in it, or name a file with --{name}. To practise on the examples, add "
                     f"--now 2026-12-07T10:20.{hint}")


def _stop_already_hit(path: Path | None, today: str, practice: bool) -> bool:
    """Did an earlier check today record the daily loss stop? Practice runs count apart."""
    if path is None or not path.exists():
        return False
    for i, text in enumerate(path.read_text(encoding="utf-8", errors="replace").split("\n"), 1):
        if not text.strip():
            continue
        try:
            line = json.loads(text)
        except json.JSONDecodeError:
            line = None
        if not isinstance(line, dict):
            raise ValueError(f"line {i} of {path} is damaged, so the governor cannot tell if "
                             "today's loss stop was hit. Repair or delete that line")
        if line.get("loss_stop_hit_on") == today and bool(line.get("practice")) == practice:
            return True
    return False


def _demo(rules: Path, account_file: Path, now: str | None) -> int:
    constitution, account = _load(rules), _load(account_file)
    as_of = account.get("as_of") if isinstance(account, dict) else None
    print(f"Practice, with the clock set to the account's own time: {now or as_of}. "
          f"Rules: {rules.name}. Account: {account_file.name}.\n")
    for label, order in DEMO_ORDERS:
        print(f"-- {label}")
        print(render(check(order, constitution, account, now or as_of or "")))
        print()
    return 0


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd, rest = argv[0], argv[1:]
    if cmd not in ("demo", "check"):
        print(f"Unknown command '{cmd}'. Try: demo, check")
        return 2
    opts = {"--constitution": None, "--account": None, "--now": None,
            "--journal": str(HERE / "journal.jsonl")}
    args = []
    i = 0
    while i < len(rest):
        if rest[i] in opts:
            if i + 1 == len(rest):
                print(f"{rest[i]} needs a value after it.")
                return 2
            opts[rest[i]] = rest[i + 1]
            i += 2
        else:
            args.append(rest[i])
            i += 1
    now, practice = opts["--now"], opts["--now"] is not None
    log = None if opts["--journal"] == "-" else Path(opts["--journal"])
    named = [opts["--constitution"], opts["--account"]]
    examples = [HERE / "constitution.example.json", HERE / "account.example.json"]
    own = [HERE / "constitution.json", HERE / "account.json"]

    if cmd == "demo":
        try:
            return _demo(*(Path(n) if n else e for n, e in zip(named, examples)), now)
        except ValueError as why:
            print(f"The demo cannot run: {why}.")
            return 2
    if not args:
        print("check needs an order, e.g.  check buy 4 VTI 300")
        return 2
    try:
        order = parse_order(args)
    except ValueError as why:
        print(f"Could not read the order: {why}.")
        return 2
    try:
        if practice and _clock(now) is None:
            raise ValueError("--now needs a New York time such as 2026-12-07T10:20")
        if practice and not any(named) and not any(p.exists() for p in own):
            files = examples  # both or neither: never a real file next to a made-up one
        else:
            files = [Path(n) if n else _own_file(name)
                     for n, name in zip(named, ("constitution", "account"))]
        constitution, account = _load(files[0]), _load(files[1])
        at = _clock(now) if practice else new_york_now()
        if at is None:
            raise ValueError("this computer has no New York time zone data")
        clock, today = at.isoformat(), at.date().isoformat()
        hit = loss_stop_hit(constitution, account, clock)
        record = log if log or practice else HERE / "journal.jsonl"  # "-" writes nothing, but
        # a stop that was hit earlier today still counts
        if isinstance(account, dict) and _stop_already_hit(record, today, practice):
            hit, account = True, {**account, "loss_stop_hit_on": today}
    except (ValueError, OSError) as why:
        print(f"No verdict: {str(why).rstrip('.')}.")
        return 2
    as_of = account.get("as_of") if isinstance(account, dict) else None
    if practice:
        print(f"*** PRACTICE. The clock is set by hand to {clock}. It is not the real time, so do "
              "not place an order on this verdict. ***")
    print(f"Rules: {files[0].name}. Account: {files[1].name}, numbers from {_show(as_of)}. "
          f"Checked at {clock} New York time.")
    v = check(order, constitution, account, clock)
    print(render(v))
    if log is not None:
        more = {"logged_at": clock, "rules_file": files[0].name, "account_file": files[1].name}
        if practice:
            more["practice"] = True
        if hit:
            more["loss_stop_hit_on"] = today
        try:
            journal(v, log, as_of, **more)
        except OSError as why:
            print(f"This check could not be written to the journal: {why}.")
    return 0 if v.decision == "APPROVE" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
