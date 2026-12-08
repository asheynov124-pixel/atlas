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

It reads constitution.json and account.json if you have made them (git ignores both: this repo
is public), and the committed *.example.json files otherwise.

Every verdict is appended to journal.jsonl (one JSON line each) unless --journal is set to "-".
That journal is the scoreboard: the copilot is graded on what it proposed, what the governor
stopped, and what happened next.

Times are New York time. Nothing here is tax or investment advice; it is a seatbelt.
"""

from __future__ import annotations

import json
import sys
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, time, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
WASH_DAYS = 30  # IRC 1091: a buy within 30 days before or after a loss sale.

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


def _day(s: str) -> date:
    return date.fromisoformat(s[:10])


def _clock(s: str) -> datetime:
    # Keep the wall-clock time as written (New York time); ignore any offset.
    return datetime.fromisoformat(s[:19])


def _hhmm(s: str) -> time:
    return time.fromisoformat(s)


def check(order: dict, constitution: dict, account: dict) -> Verdict:
    """Return the verdict for one proposed order. Pure function: no files, no network."""
    c, a = constitution, account
    out: list[Finding] = []

    def block(rule: str, why: str) -> None:
        out.append(Finding(BLOCK, rule, why))

    def warn(rule: str, why: str) -> None:
        out.append(Finding(WARN, rule, why))

    sym = str(order.get("symbol", "")).upper().strip()
    side = str(order.get("side", "")).lower()
    qty = order.get("qty")
    price = order.get("limit_price")
    instrument = str(order.get("instrument", "stock")).lower()
    now = _clock(a["as_of"])
    today = now.date()
    equity = float(a["equity"])
    positions = {k.upper(): v for k, v in a.get("positions", {}).items()}
    held = positions.get(sym, {})
    held_qty = float(held.get("qty", 0))

    # 0. Is it even a well-formed order?
    if not sym or side not in ("buy", "sell", "sell_short"):
        block("well-formed", "Order needs a symbol and a side of buy, sell or sell_short.")
        return Verdict(BLOCK, order, out)
    if not isinstance(qty, (int, float)) or qty <= 0:
        block("well-formed", "Quantity must be a positive number.")
        return Verdict(BLOCK, order, out)
    if not equity > 0:
        block("well-formed", "Account equity must be above zero. Update the account snapshot first.")
        return Verdict(BLOCK, order, out)
    if price is None:
        if c.get("require_limit_orders", True):
            block("limit-orders-only", "Market orders are off. Give a limit_price, so a fast "
                  "market cannot fill you somewhere you never agreed to.")
            return Verdict(BLOCK, order, out)
        price = held.get("price") or order.get("est_price")
        if price is None:
            block("well-formed", "No limit_price and no current price to size the order.")
            return Verdict(BLOCK, order, out)
    price = float(price)
    notional = price * float(qty)
    is_short = side == "sell_short" or (side == "sell" and qty > held_qty)
    adds_risk = side == "buy" or is_short

    # 1. Restricted list: hard stop, checked first, no override from inside the code.
    restricted = {s.upper() for s in c.get("restricted_symbols", [])}
    if sym in restricted:
        block("restricted-list", f"{sym} is on your restricted list (firm clients, adversaries, "
              "anything you may hold inside information about). United States v. O'Hagan, "
              "521 U.S. 642 (1997), was a law-firm partner trading on a firm client's deal. "
              "A bot does not know who your clients are unless you tell it here.")

    # 2. Universe.
    allowed = {s.upper() for s in (c.get("allowed_symbols") or [])}
    if allowed and sym not in allowed:
        block("universe", f"{sym} is outside the allowed list. Add it to the constitution on "
              "purpose, not in the middle of a trade.")

    # 3. Instruments and direction.
    if instrument == "option" and not c.get("allow_options", False):
        block("instrument", "Options are off in this constitution.")
    elif instrument not in ("stock", "option"):
        block("instrument", f"Unknown instrument '{instrument}'.")
    if is_short and not c.get("allow_short", False):
        block("no-shorts", f"This would leave you short {sym} (selling {qty:g}, holding "
              f"{held_qty:g}). Shorting is off.")

    # 4. Size.
    max_order = c.get("max_order_pct")
    if max_order is not None and adds_risk and notional > equity * max_order / 100:
        block("order-size", f"Order is ${notional:,.0f}, {notional / equity:.1%} of equity; the "
              f"cap is {max_order}%.")
    max_pos = c.get("max_position_pct")
    if max_pos is not None and side == "buy":
        after = (held_qty + qty) * price
        if after > equity * max_pos / 100:
            block("position-size", f"{sym} would be ${after:,.0f}, {after / equity:.1%} of "
                  f"equity; the cap per name is {max_pos}%.")

    # 5. Daily loss kill switch: once hit, only risk-reducing orders pass for the rest of the day.
    sod = float(a.get("start_of_day_equity", equity))
    max_loss = c.get("max_daily_loss_pct")
    if max_loss is not None and sod > 0:
        day_pnl = (equity - sod) / sod
        if day_pnl <= -max_loss / 100 and adds_risk:
            block("daily-loss-stop", f"Down {-day_pnl:.2%} today; the stop is {max_loss}%. "
                  "Closing or reducing positions is still allowed. New risk waits for tomorrow.")

    # 6. Tilt guard: a cooling-off period after a losing trade closes.
    cool = c.get("cooldown_after_loss_minutes")
    last_loss = a.get("last_loss_closed_at")
    if cool and last_loss and adds_risk:
        ready = _clock(last_loss) + timedelta(minutes=cool)
        if now < ready:
            block("tilt-cooldown", f"A losing trade closed at {_clock(last_loss):%H:%M}. No new "
                  f"risk until {ready:%H:%M}. Revenge trading is a poker leak with a ticker.")

    # 7. Throttle.
    max_orders = c.get("max_orders_per_day")
    done = int(a.get("orders_today", 0))
    if max_orders is not None and done >= max_orders and adds_risk:
        block("order-count", f"{done} orders already today; the cap is {max_orders}.")

    # 8. Trading window (skip the opening and closing scramble).
    window = c.get("trading_window")
    if window:
        start, end = _hhmm(window["start"]), _hhmm(window["end"])
        if not (start <= now.time() <= end):
            block("trading-window", f"It is {now:%H:%M}; orders go in between {window['start']} "
                  f"and {window['end']} New York time.")

    # 9. Cash-account settlement (US stocks settle T+1 since May 28, 2024).
    if c.get("cash_account", False):
        settled = float(a.get("settled_cash", 0))
        unsettled = float(a.get("unsettled_cash", 0))
        if side == "buy":
            if notional > settled + unsettled:
                block("buying-power", f"Order needs ${notional:,.0f}; settled plus unsettled cash "
                      f"is ${settled + unsettled:,.0f}.")
            elif notional > settled:
                warn("good-faith", f"This buy uses ${notional - settled:,.0f} of unsettled cash. "
                     f"Do not sell {sym} until those funds settle, or it is a good-faith "
                     "violation. Repeat violations get a cash account restricted to settled "
                     "funds for 90 days at most brokers; check Schwab's current policy.")
        if side == "sell":
            locked = held.get("funds_settle_on")
            if locked and today < _day(locked):
                block("good-faith", f"{sym} was bought with funds that settle {locked}. Selling "
                      "before then is a good-faith violation.")

    # 10. Wash sales (IRC 1091). Warn, and escalate the IRA trap.
    if c.get("wash_sale_guard", True):
        if side == "buy":
            for s in a.get("recent_loss_sales", []):
                if s["symbol"].upper() != sym:
                    continue
                gap = (today - _day(s["date"])).days
                if 0 <= gap <= WASH_DAYS:
                    acct = order.get("account", "taxable")
                    loss = float(s.get("loss", 0))
                    if acct.lower() in ("ira", "roth", "roth_ira", "401k"):
                        block("wash-sale-ira", f"You sold {sym} at a ${loss:,.0f} loss on "
                              f"{s['date']}. Buying it back in a retirement account inside 30 "
                              "days does not defer the loss, it deletes it (Rev. Rul. 2008-5).")
                    else:
                        warn("wash-sale", f"Loss sale of {sym} on {s['date']} (${loss:,.0f}). "
                             f"Rebuying now ({gap} days later) disallows that loss and moves it "
                             f"into the new shares' basis. Clean date: "
                             f"{_day(s['date']) + timedelta(days=WASH_DAYS + 1)}.")
        if side == "sell" and held.get("cost_basis") is not None:
            basis = float(held["cost_basis"])
            if price < basis:
                loss = (basis - price) * min(qty, held_qty)
                for b in a.get("recent_buys", []):
                    gap = (today - _day(b["date"])).days
                    if b["symbol"].upper() == sym and 0 < gap <= WASH_DAYS:
                        warn("wash-sale", f"Selling {sym} at a ~${loss:,.0f} loss, but you "
                             f"bought {sym} on {b['date']} ({gap} days ago, account: "
                             f"{b.get('account', 'taxable')}). Part or all of this loss may be "
                             "washed.")
                        break
                warn("wash-sale-reminder", f"If this sells at a loss, do not buy {sym} (or "
                     f"anything substantially identical) in ANY account, IRA included, before "
                     f"{today + timedelta(days=WASH_DAYS + 1)}.")

    decision = BLOCK if any(f.level == BLOCK for f in out) else "APPROVE"
    return Verdict(decision, order, out)


def journal(verdict: Verdict, path: Path, as_of: str) -> None:
    line = {"logged_for": as_of, **verdict.to_dict()}
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(line) + "\n")


def render(v: Verdict) -> str:
    o = v.order
    head = (f"{v.decision:<7}  {o.get('side', '?')} {o.get('qty', '?')} "
            f"{str(o.get('symbol', '?')).upper()} @ {o.get('limit_price', 'MKT')}")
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
            return json.loads(words[0])
        except json.JSONDecodeError as e:
            raise ValueError(f"that order is not valid JSON ({e.msg}). Plain words work too: "
                             "check buy 4 VTI 300") from None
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


def _mine_or_example(name: str) -> Path:
    mine = HERE / f"{name}.json"
    return mine if mine.exists() else HERE / f"{name}.example.json"


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd, rest = argv[0], argv[1:]
    # Your real files (git-ignored) win over the committed examples when both exist.
    opts = {"--constitution": _mine_or_example("constitution"),
            "--account": _mine_or_example("account"),
            "--journal": HERE / "journal.jsonl"}
    args = []
    i = 0
    while i < len(rest):
        if rest[i] in opts and i + 1 < len(rest):
            opts[rest[i]] = Path(rest[i + 1]) if rest[i + 1] != "-" else None
            i += 2
        else:
            args.append(rest[i])
            i += 1
    constitution, account = _load(opts["--constitution"]), _load(opts["--account"])

    if cmd == "demo":
        print(f"Account as of {account['as_of']}: equity ${account['equity']:,.0f}\n")
        for label, order in DEMO_ORDERS:
            print(f"-- {label}")
            print(render(check(order, constitution, account)))
            print()
        return 0
    if cmd == "check":
        if not args:
            print("check needs an order, e.g.  check buy 4 VTI 300")
            return 2
        try:
            order = parse_order(args)
        except ValueError as why:
            print(f"Could not read the order: {why}.")
            return 2
        v = check(order, constitution, account)
        print(render(v))
        if opts["--journal"] is not None:
            journal(v, opts["--journal"], account["as_of"])
        return 0 if v.decision == "APPROVE" else 1
    print(f"Unknown command '{cmd}'. Try: demo, check")
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
