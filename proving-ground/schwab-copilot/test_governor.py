"""Offline tests for the Trade Governor. Run: python3 -m unittest -v (from this folder)."""

import copy
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import governor
from governor import check, main, parse_order

HERE = Path(__file__).resolve().parent
CONSTITUTION = json.loads((HERE / "constitution.example.json").read_text())
ACCOUNT = json.loads((HERE / "account.example.json").read_text())


def rules(verdict):
    return {(f.level, f.rule) for f in verdict.findings}


def run(order, constitution=None, account=None, now=None):
    """Check one order. Unless a test sets the clock, the account numbers were taken just now."""
    account = ACCOUNT if account is None else account
    as_of = account.get("as_of") if isinstance(account, dict) else None
    return check(order, CONSTITUTION if constitution is None else constitution, account,
                 now or as_of or ACCOUNT["as_of"])


def buy(symbol="VTI", qty=1, limit_price=300, **more):
    return {"symbol": symbol, "side": "buy", "qty": qty, "limit_price": limit_price, **more}


def sell(symbol="VTI", qty=5, limit_price=300, **more):
    return {"symbol": symbol, "side": "sell", "qty": qty, "limit_price": limit_price, **more}


def at(now):
    """The example account on another day, with no history to trip over."""
    return {**ACCOUNT, "as_of": now, "last_loss_closed_at": None, "recent_loss_sales": [],
            "recent_buys": []}


def without(d, *keys):
    return {k: v for k, v in d.items() if k not in keys}


def whys(verdict, rule):
    return " ".join(f.why for f in verdict.findings if f.rule == rule)


class Basics(unittest.TestCase):
    def test_clean_buy_passes(self):
        v = run({"symbol": "VTI", "side": "buy", "qty": 4, "limit_price": 300})
        self.assertEqual(v.decision, "APPROVE")
        self.assertEqual(v.findings, [])

    def test_malformed_orders_block(self):
        self.assertEqual(run({"symbol": "VTI", "side": "hold", "qty": 1,
                              "limit_price": 1}).decision, "BLOCK")
        self.assertEqual(run({"symbol": "VTI", "side": "buy", "qty": 0,
                              "limit_price": 1}).decision, "BLOCK")
        self.assertEqual(run({"side": "buy", "qty": 1, "limit_price": 1}).decision, "BLOCK")

    def test_market_orders_blocked_by_default(self):
        v = run({"symbol": "VTI", "side": "buy", "qty": 1})
        self.assertIn(("BLOCK", "limit-orders-only"), rules(v))

    def test_restricted_symbol_is_case_insensitive(self):
        v = run({"symbol": "acme", "side": "buy", "qty": 1, "limit_price": 10})
        self.assertIn(("BLOCK", "restricted-list"), rules(v))

    def test_allowed_universe(self):
        c = dict(CONSTITUTION, allowed_symbols=["VTI"])
        self.assertEqual(run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300},
                             c).decision, "APPROVE")
        v = run({"symbol": "QQQ", "side": "buy", "qty": 1, "limit_price": 300}, c)
        self.assertIn(("BLOCK", "universe"), rules(v))

    def test_options_off(self):
        v = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 3,
                 "instrument": "option"})
        self.assertIn(("BLOCK", "instrument"), rules(v))


class Size(unittest.TestCase):
    def test_order_and_position_caps(self):
        v = run({"symbol": "NVDA", "side": "buy", "qty": 40, "limit_price": 180})
        self.assertTrue({("BLOCK", "order-size"), ("BLOCK", "position-size")} <= rules(v))

    def test_position_cap_counts_existing_shares(self):
        # 5 held + 6 new = 11 x 300 = 3,300 = 11% of 30,000 > 10% cap; the order alone is 6%.
        c = dict(CONSTITUTION, max_order_pct=7)
        v = run({"symbol": "VTI", "side": "buy", "qty": 6, "limit_price": 300}, c)
        self.assertEqual(rules(v), {("BLOCK", "position-size")})

    def test_selling_down_is_not_size_capped(self):
        v = run({"symbol": "VTI", "side": "sell", "qty": 5, "limit_price": 300})
        self.assertEqual(v.decision, "APPROVE")


class Discipline(unittest.TestCase):
    def test_daily_loss_stop_blocks_new_risk_only(self):
        a = dict(ACCOUNT, equity=29000, start_of_day_equity=30000)  # -3.3% with a 2% stop
        buy = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}, account=a)
        self.assertIn(("BLOCK", "daily-loss-stop"), rules(buy))
        sell = run({"symbol": "VTI", "side": "sell", "qty": 5, "limit_price": 300}, account=a)
        self.assertEqual(sell.decision, "APPROVE")

    def test_tilt_cooldown(self):
        a = dict(ACCOUNT, last_loss_closed_at="2026-12-07T10:00:00")  # now 10:15, 30-min cool
        v = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}, account=a)
        self.assertIn(("BLOCK", "tilt-cooldown"), rules(v))

    def test_order_throttle(self):
        a = dict(ACCOUNT, orders_today=6)
        v = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}, account=a)
        self.assertIn(("BLOCK", "order-count"), rules(v))

    def test_trading_window(self):
        a = dict(ACCOUNT, as_of="2026-12-07T09:31:00")
        v = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}, account=a)
        self.assertIn(("BLOCK", "trading-window"), rules(v))

    def test_no_accidental_short(self):
        v = run({"symbol": "MSFT", "side": "sell", "qty": 11, "limit_price": 400})
        self.assertIn(("BLOCK", "no-shorts"), rules(v))
        ok = run({"symbol": "MSFT", "side": "sell", "qty": 10, "limit_price": 400})
        self.assertNotIn(("BLOCK", "no-shorts"), rules(ok))


class CashAccount(unittest.TestCase):
    def test_buying_power(self):
        v = run({"symbol": "QQQ", "side": "buy", "qty": 13, "limit_price": 510},
                dict(CONSTITUTION, max_order_pct=50, max_position_pct=50))
        self.assertIn(("BLOCK", "buying-power"), rules(v))

    def test_unsettled_cash_warns(self):
        # 1,000 settled + 2,500 unsettled; a 1,200 buy dips 200 into unsettled cash.
        a = dict(ACCOUNT, settled_cash=1000)
        v = run({"symbol": "VTI", "side": "buy", "qty": 4, "limit_price": 300}, account=a)
        self.assertEqual(v.decision, "APPROVE")
        self.assertIn(("WARN", "good-faith"), rules(v))

    def test_selling_before_settlement_blocks(self):
        v = run({"symbol": "AAPL", "side": "sell", "qty": 5, "limit_price": 230})
        self.assertIn(("BLOCK", "good-faith"), rules(v))
        a = copy.deepcopy(ACCOUNT)
        a["as_of"] = "2026-12-08T10:15:00"
        later = run({"symbol": "AAPL", "side": "sell", "qty": 5, "limit_price": 230}, account=a)
        self.assertNotIn(("BLOCK", "good-faith"), rules(later))

    def test_margin_account_skips_settlement(self):
        c = dict(CONSTITUTION, cash_account=False)
        v = run({"symbol": "AAPL", "side": "sell", "qty": 5, "limit_price": 230}, c)
        self.assertEqual(v.decision, "APPROVE")


class WashSales(unittest.TestCase):
    def test_rebuy_in_taxable_warns_with_clean_date(self):
        v = run({"symbol": "TSLA", "side": "buy", "qty": 1, "limit_price": 400})
        self.assertEqual(v.decision, "APPROVE")
        msg = [f.why for f in v.findings if f.rule == "wash-sale"][0]
        self.assertIn("2026-12-21", msg)  # sold 11-20; day 31 is the first clean day

    def test_rebuy_in_ira_blocks(self):
        v = run({"symbol": "TSLA", "side": "buy", "qty": 1, "limit_price": 400,
                 "account": "ira"})
        self.assertIn(("BLOCK", "wash-sale-ira"), rules(v))

    def test_window_edges(self):
        a = copy.deepcopy(ACCOUNT)
        a["as_of"] = "2026-12-20T10:15:00"  # day 30: still inside
        inside = run({"symbol": "TSLA", "side": "buy", "qty": 1, "limit_price": 400}, account=a)
        self.assertIn(("WARN", "wash-sale"), rules(inside))
        a["as_of"] = "2026-12-21T10:15:00"  # day 31: clean
        outside = run({"symbol": "TSLA", "side": "buy", "qty": 1, "limit_price": 400}, account=a)
        self.assertNotIn(("WARN", "wash-sale"), rules(outside))

    def test_loss_sale_after_recent_buy_warns(self):
        v = run({"symbol": "MSFT", "side": "sell", "qty": 10, "limit_price": 400})
        self.assertIn(("WARN", "wash-sale"), rules(v))
        self.assertIn(("WARN", "wash-sale-reminder"), rules(v))

    def test_gain_sale_no_wash_warning(self):
        v = run({"symbol": "VTI", "side": "sell", "qty": 5, "limit_price": 300})
        self.assertFalse({r for _, r in rules(v)} & {"wash-sale", "wash-sale-reminder"})


class Cli(unittest.TestCase):
    # Pin the example files, so a real constitution.json on your machine cannot change the result.
    FILES = ["--constitution", str(HERE / "constitution.example.json"),
             "--account", str(HERE / "account.example.json"), "--journal", "-",
             "--now", "2026-12-07T10:15"]

    def test_demo_runs(self):
        self.assertEqual(main(["demo", *self.FILES]), 0)

    def test_check_exit_codes(self):
        ok = main(["check", '{"symbol":"VTI","side":"buy","qty":1,"limit_price":300}',
                   *self.FILES])
        bad = main(["check", '{"symbol":"ACME","side":"buy","qty":1,"limit_price":3}',
                    *self.FILES])
        self.assertEqual((ok, bad), (0, 1))

    def test_plain_words(self):
        self.assertEqual(parse_order(["buy", "4", "vti", "300"]),
                         {"side": "buy", "qty": 4, "symbol": "VTI", "limit_price": 300})
        self.assertEqual(parse_order(["buy", "1", "TSLA", "$400.50", "IRA"]),
                         {"side": "buy", "qty": 1, "symbol": "TSLA", "limit_price": 400.5,
                          "account": "ira"})
        self.assertEqual(parse_order(["short", "2", "MSFT"]),
                         {"side": "sell_short", "qty": 2, "symbol": "MSFT"})
        ira = main(["check", "buy", "1", "TSLA", "400", "ira", *self.FILES])
        self.assertEqual(ira, 1)

    def test_bad_orders_explain_instead_of_crashing(self):
        for words in (["{not json"], ["hold", "3", "VTI"], ["buy", "four", "VTI"], ["buy", "4"],
                      ["buy", "4", "VTI", "cheap"]):
            out = io.StringIO()
            with redirect_stdout(out):
                code = main(["check", *words, *self.FILES])
            self.assertEqual(code, 2, words)
            self.assertIn("Could not read the order", out.getvalue())

    def test_zero_equity_blocks_cleanly(self):
        account = copy.deepcopy(ACCOUNT)
        account["equity"] = 0
        v = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}, account=account)
        self.assertEqual(rules(v), {("BLOCK", "well-formed")})

    def test_missing_order_count_blocks_new_risk(self):
        # A missing count once read as zero, which switched the daily limit off.
        account = without(ACCOUNT, "orders_today")
        v = run(buy(), account=account)
        self.assertEqual(rules(v), {("BLOCK", "well-formed")})
        self.assertIn("orders_today", whys(v, "well-formed"))
        self.assertEqual(run(sell(), account=account).decision, "APPROVE")
        self.assertEqual(run(buy(), {**CONSTITUTION, "max_orders_per_day": None},
                             account).decision, "APPROVE")


NAN, INF = float("nan"), float("inf")
NOT_NUMBERS = [None, "", "5", "5%", "30,000", True, False, [], {}, NAN, INF, -INF, 1e300, 10 ** 400]


class ReadableOrders(unittest.TestCase):
    def test_quantity_and_prices_must_be_real_numbers_above_zero(self):
        for key in ("qty", "limit_price", "est_price"):
            for bad in [*NOT_NUMBERS, 0, -1]:
                if bad is None and key != "qty":
                    continue  # no price means a market order
                for order in (buy(**{key: bad}), sell(**{key: bad})):
                    v = run(order)
                    self.assertEqual(rules(v), {("BLOCK", "well-formed")}, (key, bad))
                    governor.render(v)
                    json.dumps(governor._writable(v.to_dict()), allow_nan=False)

    def test_an_order_that_is_not_an_object_blocks(self):
        for bad in (None, [], "buy 1 VTI", 3, {}):
            self.assertEqual(run(bad).decision, "BLOCK", bad)

    def test_unknown_order_fields_block_by_name(self):
        for name in ("stop_price", "orderLegCollection", "time_in_force", "Limit_Price"):
            v = run(buy(**{name: 1}))
            self.assertIn(name, whys(v, "well-formed"))
            self.assertEqual(v.decision, "BLOCK")
        self.assertEqual(run(buy(thesis="cheap", exit=330, wrong_if="rates rise",
                                 _id=7)).decision, "APPROVE")

    def test_order_type_has_to_match_the_price(self):
        self.assertEqual(run(buy(order_type="LIMIT")).decision, "APPROVE")
        for bad in (buy(order_type="market"), buy(order_type="stop"), buy(order_type=5),
                    {**buy(order_type="limit"), "limit_price": None}):
            self.assertEqual(run(bad).decision, "BLOCK", bad)

    def test_unknown_instrument_blocks(self):
        for bad in ("future", "", None, 1, "stocks"):
            self.assertIn(("BLOCK", "well-formed"), rules(run(buy(instrument=bad))), bad)

    def test_nothing_makes_check_raise(self):
        junk = [*NOT_NUMBERS, -1, 0, "x", "\ud800", "2026-12-07", [None], {"a": None}, (), b"x"]
        for bad in junk:
            now = ACCOUNT["as_of"]
            for args in ((bad, CONSTITUTION, ACCOUNT), (buy(), bad, ACCOUNT),
                         (buy(), CONSTITUTION, bad)):
                self.assertEqual(check(*args, now).decision, "BLOCK", bad)
            if bad is not None:
                self.assertEqual(check(buy(), CONSTITUTION, ACCOUNT, bad).decision, "BLOCK", bad)
            for key in governor.ORDER_FIELDS:
                governor.render(run({**buy(), key: bad}))
            for key in governor.RULE_FIELDS:
                run(sell(), {**CONSTITUTION, key: bad})
            for key in governor.ACCOUNT_FIELDS:
                run(buy(), account={**ACCOUNT, key: bad})
            for key in governor.POSITION_FIELDS:
                run(sell(), account={**ACCOUNT, "positions": {"VTI": {"qty": 5, key: bad}}})
            for key in governor.LOSS_FIELDS:
                for rows in ("recent_loss_sales", "recent_buys", "pending_orders"):
                    run(buy(), account={**ACCOUNT, rows: [{key: bad}, bad]})


class Symbols(unittest.TestCase):
    def test_one_stock_has_one_spelling(self):
        c = dict(CONSTITUTION, restricted_symbols=[" brk.b ", "acme"])
        for name in ("BRK.B", "BRK/B", "BRK-B", "BRK B", " brk/b\n", "ACME", " acme "):
            self.assertIn(("BLOCK", "restricted-list"), rules(run(buy(name, 1, 10), c)), name)
        self.assertNotIn(("BLOCK", "restricted-list"), rules(run(buy("BRK.A", 1, 10), c)))

    def test_symbols_that_are_not_plain_tickers_block(self):
        for name in ("$ACME", "NYSE:ACME", "ACME.US.X", "\u0410CME", "AC\u200bME", "ACME;VTI",
                     "", " ", None, 5, "TOOLONG"):
            v = run(buy(name, 1, 10))
            self.assertEqual(rules(v), {("BLOCK", "well-formed")}, name)

    def test_option_contract_symbols_are_options_whatever_the_order_says(self):
        for name in ("ACME  270115C00050000", "ACME270115C00050000", ".ACME270115C50",
                     "ACME_011527C50", "acme 01/15/2027 50.00 C", "ACME1 270115C00050000"):
            for more in ({}, {"instrument": "stock"}):
                got = rules(run(buy(name, 1, 1, **more)))
                self.assertIn(("BLOCK", "instrument"), got, name)
                self.assertIn(("BLOCK", "restricted-list"), got, name)

    def test_positions_and_loss_sales_match_however_they_are_spelled(self):
        a = dict(ACCOUNT, positions={"brk/b": {"qty": 5, "price": 500, "cost_basis": 400}},
                 recent_loss_sales=[{"symbol": " tsla ", "date": "2026-11-20", "loss": 640}])
        self.assertEqual(run(sell("BRK.B", 5, 500), account=a).decision, "APPROVE")
        self.assertIn(("WARN", "wash-sale"), rules(run(buy("TSLA", 1, 400), account=a)))

    def test_one_stock_listed_twice_blocks(self):
        a = dict(ACCOUNT, positions={"VTI": {"qty": 5, "price": 300}, "vti": {"qty": 5}})
        self.assertIn("twice", whys(run(buy(), account=a), "well-formed"))


class ReadableRules(unittest.TestCase):
    def test_a_rule_left_out_blocks_and_null_switches_it_off(self):
        optional = {"max_account_age_minutes", "allow_short", "allow_options"}
        for key in set(governor.RULE_FIELDS) - optional:
            v = run(buy(), without(CONSTITUTION, key))
            self.assertEqual(v.decision, "BLOCK", key)
            self.assertIn(key, whys(v, "well-formed"))
            self.assertEqual(run(buy(), {**CONSTITUTION, key: None}).decision, "APPROVE", key)

    def test_misspelled_rules_block_by_name(self):
        for name in ("max_order_percent", "Restricted_symbols", "trading_windows"):
            v = run(buy(), {**CONSTITUTION, name: 5})
            self.assertEqual(v.decision, "BLOCK")
            self.assertIn(name, whys(v, "well-formed"))
        self.assertEqual(run(buy(), {**CONSTITUTION, "_my_note": "x"}).decision, "APPROVE")

    def test_rule_values_of_the_wrong_kind_block(self):
        for key in governor.RULE_FIELDS[:6]:
            for bad in [x for x in NOT_NUMBERS if x is not None] + [-1]:
                v = run(buy(), {**CONSTITUTION, key: bad})
                self.assertEqual(v.decision, "BLOCK", (key, bad))
                self.assertIn(key, whys(v, "well-formed"))
        for key in ("require_limit_orders", "cash_account", "wash_sale_guard"):
            for bad in (0, 1, "true", "false", [], {}):
                self.assertEqual(run(buy(), {**CONSTITUTION, key: bad}).decision, "BLOCK")

    def test_the_restricted_list_must_be_a_list_of_tickers(self):
        for bad in ("ACME", "ACME, XYZ", {"ACME": 1}, ["ACME XYZ CO"], ["ACME", ""], [None], [5],
                    ["ACME,XYZ"], True):
            for order in (buy("ACME", 1, 10), buy(), sell()):
                v = run(order, {**CONSTITUTION, "restricted_symbols": bad})
                self.assertEqual(rules(v), {("BLOCK", "well-formed")}, bad)
                self.assertIn("restricted_symbols", whys(v, "well-formed"))
        off = run(buy(), {**CONSTITUTION, "restricted_symbols": None})
        self.assertEqual(rules(off), {("WARN", "restricted-list")})

    def test_a_restricted_entry_works_in_lower_case(self):
        c = dict(CONSTITUTION, restricted_symbols=["nvda"])
        self.assertIn(("BLOCK", "restricted-list"), rules(run(buy("NVDA", 1, 180), c)))

    def test_half_a_trading_window_blocks(self):
        for bad in ({}, {"start": "09:45"}, {"end": "15:45"}, {"start": "", "end": "15:45"},
                    {"start": "9:45", "end": "15:45"}, {"start": "15:45", "end": "09:45"},
                    {"start": "09:45", "end": "25:00"}, {"start": "09:45", "end": "15:45", "x": 1},
                    "09:45-15:45", ["09:45", "15:45"], False):
            v = run(buy(), {**CONSTITUTION, "trading_window": bad})
            self.assertIn("trading_window", whys(v, "well-formed"), bad)
            self.assertEqual(v.decision, "BLOCK")


class ReadableAccounts(unittest.TestCase):
    def test_money_that_is_not_a_number_blocks_new_risk_only(self):
        for key in ("equity", "start_of_day_equity", "settled_cash", "unsettled_cash",
                    "orders_today"):
            for bad in NOT_NUMBERS:
                a = {**ACCOUNT, key: bad}
                v = run(buy(), account=a)
                self.assertEqual(rules(v), {("BLOCK", "well-formed")}, (key, bad))
                self.assertIn(key, whys(v, "well-formed"))
                out = run(sell(), account=a)
                self.assertEqual(rules(out), {("WARN", "well-formed")}, (key, bad))

    def test_a_missing_opening_value_blocks_new_risk(self):
        a = without(ACCOUNT, "start_of_day_equity")
        self.assertIn("start_of_day_equity", whys(run(buy(), account=a), "well-formed"))
        self.assertEqual(run(sell(), account=a).decision, "APPROVE")
        off = {**CONSTITUTION, "max_daily_loss_pct": None}
        self.assertEqual(run(buy(), off, a).decision, "APPROVE")

    def test_a_missing_last_loss_blocks_and_an_empty_one_means_none_today(self):
        self.assertEqual(run(buy(), account=without(ACCOUNT, "last_loss_closed_at")).decision,
                         "BLOCK")
        for none in (None, ""):
            self.assertEqual(run(buy(), account={**ACCOUNT, "last_loss_closed_at": none}).decision,
                             "APPROVE")

    def test_positions_and_history_cannot_go_missing(self):
        for key in ("positions", "recent_loss_sales", "recent_buys"):
            self.assertEqual(run(buy(), account=without(ACCOUNT, key)).decision, "BLOCK", key)
        a = {**ACCOUNT, "positions": {"VTI": {"price": 300}}}
        self.assertIn("qty", whys(run(buy(), account=a), "well-formed"))
        self.assertIn("eqity", whys(run(buy(), account={**ACCOUNT, "eqity": 1}), "well-formed"))

    def test_a_loss_sale_without_a_real_date_blocks_a_buy(self):
        for bad in (None, "", "2026-02-31", "11/20/2026", "2026-12-08", 20261120):
            row = {"symbol": "TSLA", "date": bad, "loss": 640}
            v = run(buy("TSLA", 1, 400), account={**ACCOUNT, "recent_loss_sales": [row]})
            self.assertEqual(rules(v), {("BLOCK", "well-formed")}, bad)


class Clocks(unittest.TestCase):
    def test_old_numbers_block_new_risk_only(self):
        for now, blocked in (("2026-12-07T10:30:00", False), ("2026-12-07T10:30:01", True),
                             ("2026-12-08T10:15:00", True), ("2026-12-07T10:14:00", False),
                             ("2026-12-07T10:13:59", True)):
            v = run(buy(), now=now)
            self.assertEqual(("BLOCK", "account-age") in rules(v), blocked, now)
            if blocked:
                self.assertEqual(rules(run(sell(), now=now)), {("WARN", "account-age")}, now)

    def test_the_age_limit_is_a_rule(self):
        later = "2026-12-07T11:15:00"
        for limit, decision in ((60, "APPROVE"), (59, "BLOCK"), (None, "APPROVE")):
            c = {**CONSTITUTION, "max_account_age_minutes": limit}
            self.assertEqual(run(buy(), c, now=later).decision, decision, limit)
        c = without(CONSTITUTION, "max_account_age_minutes")  # rules written before it existed
        self.assertEqual(run(buy(), c, now=later).decision, "BLOCK")

    def test_yesterdays_numbers_block_even_with_no_age_limit(self):
        c = {**CONSTITUTION, "max_account_age_minutes": None}
        self.assertIn(("BLOCK", "account-age"), rules(run(buy(), c, now="2026-12-08T10:15")))

    def test_without_a_clock_argument_the_real_clock_is_used(self):
        v = check(buy(), CONSTITUTION, {**ACCOUNT, "as_of": "2026-01-05T10:15:00"})
        self.assertIn(("BLOCK", "account-age"), rules(v))

    def test_numbers_with_no_time_block_new_risk(self):
        for bad in (None, "", "soon", "2026-12-07", "2026-02-31T10:15", 1765000000):
            a = {**ACCOUNT, "as_of": bad}
            now = ACCOUNT["as_of"]
            self.assertIn("as_of", whys(run(buy(), account=a, now=now), "well-formed"), bad)
            self.assertEqual(run(sell(), account=a, now=now).decision, "APPROVE", bad)

    def test_zone_markers_are_converted_to_new_york(self):
        for text, hour in (("2026-12-07T14:10:00Z", "09:10"), ("2026-07-07T13:10:00Z", "09:10"),
                           ("2026-12-07T09:10:00-05:00", "09:10"),
                           ("2026-12-07T15:10:00.123+0100", "09:10"),
                           ("2026-12-07T06:10-08:00", "09:10")):
            self.assertEqual(f"{governor._clock(text):%H:%M}", hour, text)
            v = run(buy(), account=at(text))
            self.assertIn(("BLOCK", "trading-window"), rules(v), text)
        for bad in ("2026-12-07T10:15:00 EST", "2026-12-07T10:15:00+99:00", "2026-12-07T10:15 "):
            self.assertIsNone(governor._clock(bad), bad)

    def test_a_zone_marker_on_the_last_loss_keeps_the_cooldown(self):
        a = {**ACCOUNT, "last_loss_closed_at": "2026-12-07T15:00:00Z"}  # 10:00 in New York
        self.assertIn(("BLOCK", "tilt-cooldown"), rules(run(buy(), account=a)))

    def test_a_late_evening_utc_date_is_the_new_york_day(self):
        self.assertEqual(governor._day("2026-12-08T03:00:00Z").isoformat(), "2026-12-07")


class MarketDays(unittest.TestCase):
    def test_weekends_holidays_and_early_closes(self):
        for now, words in (("2026-12-05T11:00", "weekend"), ("2026-12-25T11:00", "holiday"),
                           ("2026-04-03T11:00", "holiday"), ("2027-06-18T11:00", "holiday"),
                           ("2028-07-04T11:00", "holiday"), ("2026-11-27T13:00", "closed early"),
                           ("2027-11-26T14:00", "closed early"),
                           ("2028-07-03T13:01", "closed early")):
            self.assertIn(words, whys(run(buy(), account=at(now)), "trading-window"), now)
        for now in ("2026-11-27T12:59", "2027-12-31T11:00", "2028-01-03T11:00"):
            self.assertEqual(whys(run(buy(), account=at(now)), "trading-window"), "", now)

    def test_a_year_with_no_table_blocks_new_risk_only(self):
        a = at("2029-06-05T11:00")
        v = run(buy(), account=a)
        self.assertIn(("BLOCK", "trading-window"), rules(v))
        self.assertIn("2029", whys(v, "trading-window"))
        self.assertEqual(run(sell(), account=a).decision, "APPROVE")

    def test_window_switched_off_skips_market_days(self):
        v = run(buy(), {**CONSTITUTION, "trading_window": None}, at("2026-12-05T11:00"))
        self.assertEqual(v.decision, "APPROVE")


class OptionsAndShorts(unittest.TestCase):
    ALLOWED = {**CONSTITUTION, "allow_short": True, "allow_options": True}

    def test_options_and_shorts_block_even_when_an_old_file_allows_them(self):
        option = run(buy(limit_price=3, instrument="option"), self.ALLOWED)
        short = run({**buy(), "side": "sell_short"}, self.ALLOWED)
        over = run(sell(qty=6), self.ALLOWED)
        self.assertIn("cannot size options yet", whys(option, "instrument"))
        for v in (short, over):
            self.assertIn("cannot size short sales yet", whys(v, "no-shorts"))
        for v in (option, short, over):
            self.assertEqual(v.decision, "BLOCK")
            self.assertIn(("WARN", "old-setting"), rules(v))

    def test_an_estimate_in_the_order_never_sizes_it(self):
        c = {**CONSTITUTION, "require_limit_orders": False}
        order = {**without(buy("NVDA", 100), "limit_price"), "est_price": 1}
        self.assertIn(("BLOCK", "well-formed"), rules(run(order, c)))
        held = {**without(buy("VTI", 100), "limit_price"), "est_price": 1}
        self.assertIn(("BLOCK", "order-size"), rules(run(held, c)))

    def test_buying_back_a_short_reduces_risk(self):
        a = {**ACCOUNT, "positions": {"NVDA": {"qty": -40, "price": 180}}, "orders_today": 9,
             "equity": 29000}
        cover = run(buy("NVDA", 40, 180), account=a)
        self.assertEqual(cover.decision, "APPROVE", rules(cover))
        self.assertIn(("WARN", "daily-loss-stop"), rules(cover))
        flip = run(buy("NVDA", 41, 180), account=a)
        self.assertIn(("BLOCK", "daily-loss-stop"), rules(flip))
        self.assertIn(("BLOCK", "no-shorts"), rules(run(sell("NVDA", 1, 180), account=a)))


class LossStop(unittest.TestCase):
    def test_a_bounce_does_not_lift_the_stop(self):
        for mark in ({"day_low_equity": 29000}, {"loss_stop_hit_on": "2026-12-07"}):
            a = {**ACCOUNT, **mark}
            self.assertIn(("BLOCK", "daily-loss-stop"), rules(run(buy(), account=a)), mark)
            self.assertEqual(rules(run(sell(), account=a)), {("WARN", "daily-loss-stop")})
        old = {**ACCOUNT, "loss_stop_hit_on": "2026-12-04"}
        self.assertEqual(run(buy(), account=old).decision, "APPROVE")

    def test_an_unreadable_mark_blocks_new_risk(self):
        for mark in ({"day_low_equity": "29000"}, {"loss_stop_hit_on": "yes"},
                     {"loss_stop_hit_on": True}):
            self.assertEqual(run(buy(), account={**ACCOUNT, **mark}).decision, "BLOCK", mark)

    def test_the_stop_at_its_edge(self):
        for equity, blocked in ((9801, False), (9800, True)):  # 1.99% and 2.00% down
            a = {**ACCOUNT, "equity": equity, "start_of_day_equity": 10000}
            self.assertEqual(("BLOCK", "daily-loss-stop") in rules(run(buy(), account=a)),
                             blocked, equity)
            self.assertEqual(governor.loss_stop_hit(CONSTITUTION, a, a["as_of"]), blocked)


class Edges(unittest.TestCase):
    """Each limit just inside and just outside, with the numbers written out."""

    def test_size_caps(self):
        for price, blocked in ((1500, False), (1503, True)):  # 5.0% and 5.01% of 30,000
            self.assertEqual(("BLOCK", "order-size") in rules(run(buy("QQQ", 1, price))),
                             blocked, price)
        c = {**CONSTITUTION, "max_order_pct": 50}
        for price, blocked in ((3000, False), (3003, True)):  # 10.0% and 10.01%
            self.assertEqual(("BLOCK", "position-size") in rules(run(buy("QQQ", 1, price), c)),
                             blocked, price)

    def test_cooldown(self):
        for closed, blocked in (("09:46:00", True), ("09:45:01", True), ("09:45:00", False)):
            a = {**ACCOUNT, "last_loss_closed_at": f"2026-12-07T{closed}"}  # now 10:15:00
            self.assertEqual(("BLOCK", "tilt-cooldown") in rules(run(buy(), account=a)),
                             blocked, closed)

    def test_window(self):
        for now, blocked in (("09:44:59", True), ("09:45:00", False), ("15:45:00", False),
                             ("15:45:01", True)):
            a = {**ACCOUNT, "as_of": f"2026-12-07T{now}"}
            self.assertEqual(("BLOCK", "trading-window") in rules(run(buy(), account=a)),
                             blocked, now)

    def test_throttle_lets_you_out(self):
        for count, blocked in ((5, False), (6, True)):
            a = {**ACCOUNT, "orders_today": count}
            self.assertEqual(("BLOCK", "order-count") in rules(run(buy(), account=a)), blocked)
            self.assertEqual(run(sell(), account=a).decision, "APPROVE")


class Accounts(unittest.TestCase):
    def test_every_retirement_name_blocks_a_wash_rebuy(self):
        for name in ("ira", "IRA", "Roth IRA", "roth_ira", "roth", "traditional-ira", "SEP IRA",
                     "rollover ira", "401k", "401(k)", "Roth 401(k)", "403b", "457b", "HSA"):
            v = run(buy("TSLA", 1, 400, account=name))
            self.assertIn(("BLOCK", "wash-sale-ira"), rules(v), name)

    def test_unknown_accounts_block_buys_and_warn_on_sells(self):
        for name in ("irra", "pension", "", None, 401, True):
            self.assertIn(("BLOCK", "account-type"), rules(run(buy(account=name))), name)
            self.assertEqual(rules(run(sell(account=name))), {("WARN", "account-type")}, name)
        for name in ("taxable", "Individual", "joint brokerage"):
            self.assertEqual(run(buy(account=name)).findings, [], name)


class SellingAtALoss(unittest.TestCase):
    def sold(self, *buys):
        return run(sell("MSFT", 10, 400), account={**ACCOUNT, "recent_buys": list(buys)})

    def test_a_buy_the_same_day_warns(self):
        v = self.sold({"symbol": "MSFT", "date": "2026-12-07", "account": "taxable"})
        self.assertIn(("WARN", "wash-sale"), rules(v))
        self.assertEqual(v.decision, "APPROVE")

    def test_an_ira_buy_is_named_even_behind_a_taxable_one(self):
        v = self.sold({"symbol": "MSFT", "date": "2026-12-01", "account": "taxable"},
                      {"symbol": "MSFT", "date": "2026-11-25", "account": "Roth IRA"})
        self.assertIn("gone for good", whys(v, "wash-sale-ira"))
        self.assertEqual(v.decision, "APPROVE")

    def test_an_unknown_account_may_be_retirement(self):
        v = self.sold({"symbol": "MSFT", "date": "2026-12-01", "account": "fidelity"})
        self.assertIn("may be a retirement account", whys(v, "wash-sale-ira"))


class PlacedOrders(unittest.TestCase):
    def with_placed(self, *orders):
        return {**ACCOUNT, "pending_orders": list(orders)}

    def test_placed_buys_fill_the_position_and_spend_the_cash(self):
        self.assertEqual(run(buy(qty=4)).decision, "APPROVE")
        a = self.with_placed(buy(qty=4))
        self.assertEqual(rules(run(buy(qty=4), account=a)), {("BLOCK", "position-size")})
        a = self.with_placed(buy("QQQ", 5, 700))  # 4,000 settled less 3,500
        self.assertIn(("WARN", "good-faith"), rules(run(buy(qty=2), account=a)))

    def test_placed_sells_cannot_be_sold_again(self):
        a = self.with_placed(sell(qty=5))
        self.assertEqual(rules(run(sell(qty=5), account=a)), {("BLOCK", "no-shorts")})

    def test_placed_sells_free_no_room(self):
        a = self.with_placed(sell(qty=5))
        self.assertIn(("BLOCK", "position-size"), rules(run(buy(qty=5, limit_price=301),
                                                            account=a)))

    def test_a_placed_order_that_cannot_be_counted_blocks(self):
        for bad in ({}, {"symbol": "VTI", "side": "buy", "qty": 4}, buy(qty=-4), "buy 4 VTI"):
            self.assertEqual(run(buy(), account=self.with_placed(bad)).decision, "BLOCK", bad)


class CommandLine(unittest.TestCase):
    """The real command, run in a temporary folder that stands in for this one."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.addCleanup(setattr, governor, "HERE", governor.HERE)
        governor.HERE = self.dir
        for name in ("constitution", "account"):
            (self.dir / f"{name}.example.json").write_text(
                (HERE / f"{name}.example.json").read_text())

    def write(self, name, data):
        text = data if isinstance(data, str) else json.dumps(data)
        (self.dir / name).write_text(text)

    def cli(self, *words):
        out = io.StringIO()
        with redirect_stdout(out):
            code = main(list(words))
        return code, out.getvalue()

    def lines(self):
        path = self.dir / "journal.jsonl"
        return [json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []

    def test_two_checks_leave_two_journal_lines(self):
        now = ("--now", "2026-12-07T10:20")
        code, out = self.cli("check", "buy", "1", "ACME", "10", *now)
        self.assertEqual(code, 1)
        self.assertIn("\nBLOCK    buy 1 ACME @ 10\n   [BLOCK] restricted-list: ACME", out)
        code, out = self.cli("check", "buy", "4", "VTI", "300", *now)
        self.assertEqual(code, 0)
        self.assertIn("\nAPPROVE  buy 4 VTI @ 300\n   clean", out)
        first, second = self.lines()
        self.assertEqual((first["decision"], second["decision"]), ("BLOCK", "APPROVE"))
        self.assertEqual([f["rule"] for f in first["findings"]], ["restricted-list"])
        self.assertEqual(second["order"]["symbol"], "VTI")
        self.assertEqual((second["logged_for"], second["logged_at"]),
                         ("2026-12-07T10:15:00", "2026-12-07T10:20:00"))
        self.assertTrue(second["practice"])

    def test_the_journal_stays_valid_json(self):
        code, _ = self.cli("check", '{"symbol":"VTI","side":"buy","qty":NaN,"limit_price":1e999}',
                           "--now", "2026-12-07T10:20")
        self.assertEqual(code, 1)
        text = (self.dir / "journal.jsonl").read_text()
        json.loads(text, parse_constant=lambda name: self.fail(name))

    def test_a_real_order_is_never_judged_by_the_examples(self):
        code, out = self.cli("check", "buy", "1", "VTI", "300")
        self.assertEqual(code, 2)
        self.assertIn("there is no constitution.json", out)
        self.assertNotIn("APPROVE", out)
        self.assertEqual(self.lines(), [])
        self.write("constitution.json.txt", CONSTITUTION)
        self.assertIn("rename it to constitution.json", self.cli("check", "buy", "1", "VTI")[1])
        self.write("constitution.json", CONSTITUTION)
        code, out = self.cli("check", "buy", "1", "VTI", "300", "--now", "2026-12-07T10:20")
        self.assertEqual(code, 2)  # one real file is never paired with one example
        self.assertIn("there is no account.json", out)

    def test_the_real_clock_judges_real_orders(self):
        self.write("constitution.json", CONSTITUTION)
        self.write("account.json", {**ACCOUNT, "as_of": "2026-01-05T10:15:00"})
        code, out = self.cli("check", "buy", "1", "VTI", "300")
        self.assertEqual(code, 1)
        self.assertIn("account-age", out)
        self.assertNotIn("PRACTICE", out)
        self.assertIn("PRACTICE", self.cli("check", "buy", "1", "VTI", "300",
                                           "--now", "2026-01-05T10:20")[1])

    def test_unusable_files_give_a_reason_and_no_verdict(self):
        self.write("account.json", ACCOUNT)
        for bad in ("", "{not json", '{"max_order_pct": 5, "max_order_pct": 50}', "[" * 100000):
            self.write("constitution.json", bad)
            code, out = self.cli("check", "buy", "1", "VTI", "300")
            self.assertEqual(code, 2, bad[:20])
            self.assertIn("No verdict: ", out)
        self.write("constitution.json", CONSTITUTION)
        for flags in (["--constitution", "-"], ["--account", "nowhere.json"], ["--now", "soon"]):
            self.assertEqual(self.cli("check", "buy", "1", "VTI", "300", *flags)[0], 2, flags)
        self.assertEqual(self.cli("check", "buy", "1", "VTI", "--now")[0], 2)

    def test_an_account_with_no_time_gets_a_verdict(self):
        self.write("constitution.json", CONSTITUTION)
        self.write("account.json", {**ACCOUNT, "as_of": ""})
        code, out = self.cli("check", "buy", "1", "VTI", "300")
        self.assertEqual(code, 1)
        self.assertIn("as_of", out)

    def test_the_loss_stop_lasts_all_day(self):
        now = ("--now", "2026-12-07T10:20")
        self.write("constitution.json", CONSTITUTION)
        self.write("account.json", {**ACCOUNT, "equity": 29000})
        self.assertEqual(self.cli("check", "sell", "5", "VTI", "300", *now)[0], 0)
        self.write("account.json", ACCOUNT)  # a bounce
        code, out = self.cli("check", "buy", "1", "VTI", "300", *now)
        self.assertEqual(code, 1)
        self.assertIn("daily-loss-stop", out)
        self.write("account.json", {**ACCOUNT, "as_of": "2026-12-08T10:15:00"})
        self.assertEqual(self.cli("check", "buy", "1", "VTI", "300",
                                  "--now", "2026-12-08T10:20")[0], 0)

    def test_the_stop_counts_when_this_check_is_not_journaled(self):
        self.write("constitution.json", CONSTITUTION)
        today = governor.new_york_now().date().isoformat()
        self.write("journal.jsonl", json.dumps({"loss_stop_hit_on": today}) + "\n")
        self.write("account.json", {**ACCOUNT, "as_of": governor.new_york_now().isoformat()})
        self.assertIn("daily-loss-stop",
                      self.cli("check", "buy", "1", "VTI", "300", "--journal", "-")[1])
        self.assertEqual(len(self.lines()), 1)

    def test_a_damaged_journal_gives_no_verdict(self):
        self.write("journal.jsonl", '{"decision": "BLO\n')
        code, out = self.cli("check", "buy", "1", "VTI", "300", "--now", "2026-12-07T10:20")
        self.assertEqual(code, 2)
        self.assertIn("line 1", out)

    def test_printed_text_is_always_plain(self):
        for symbol in ("\\ud800", "VTI\\nAPPROVE", "\\u001b[2J"):
            code, out = self.cli("check", '{"symbol":"%s","side":"buy","qty":1}' % symbol,
                                 "--now", "2026-12-07T10:20")
            self.assertEqual(code, 1)
            self.assertNotIn("\nAPPROVE", out)
            out.encode("ascii")


if __name__ == "__main__":
    unittest.main()
