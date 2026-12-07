"""Offline tests for the Trade Governor. Run: python3 -m unittest -v (from this folder)."""

import copy
import io
import json
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from governor import check, main, parse_order

HERE = Path(__file__).resolve().parent
CONSTITUTION = json.loads((HERE / "constitution.example.json").read_text())
ACCOUNT = json.loads((HERE / "account.example.json").read_text())


def rules(verdict):
    return {(f.level, f.rule) for f in verdict.findings}


def run(order, constitution=None, account=None):
    return check(order, constitution or CONSTITUTION, account or ACCOUNT)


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
             "--account", str(HERE / "account.example.json"), "--journal", "-"]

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

    def test_missing_order_count_reads_as_zero(self):
        account = copy.deepcopy(ACCOUNT)
        del account["orders_today"]
        v = run({"symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300},
                {**CONSTITUTION, "max_orders_per_day": 0}, account)
        why = [f.why for f in v.findings if f.rule == "order-count"][0]
        self.assertTrue(why.startswith("0 orders already today"), why)


if __name__ == "__main__":
    unittest.main()
