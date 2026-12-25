"""Offline tests for the ICM trainer. Run: python3 -m unittest -v (from this folder)."""

import io
import unittest
from contextlib import redirect_stdout
from itertools import permutations

from icm import call_threshold, drill, equity, main


class Equity(unittest.TestCase):
    def test_hand_computed_three_way(self):
        # 50/30/20 chips, 70/30 payouts. Player 0: 0.5*70 + (0.3*50/70 + 0.2*50/80)*30.
        eq = equity([50, 30, 20], [70, 30])
        for got, want in zip(eq, [45.178571, 32.25, 22.571429]):
            self.assertAlmostEqual(got, want, places=5)

    def test_prize_pool_is_conserved(self):
        eq = equity([12000, 7000, 3000, 900, 15000], [40, 25, 15, 12, 8])
        self.assertAlmostEqual(sum(eq), 100, places=9)

    def test_equal_stacks_equal_money(self):
        eq = equity([5, 5, 5, 5], [50, 30, 20])
        self.assertTrue(all(abs(e - 25) < 1e-9 for e in eq))

    def test_icm_compresses(self):
        # The big stack's money share is below its chip share; the short stack's is above.
        stacks, pay = [70, 20, 10], [50, 30, 20]
        eq = equity(stacks, pay)
        self.assertLess(eq[0] / 100, 0.70)
        self.assertGreater(eq[2] / 100, 0.10)

    def test_winner_take_all_is_linear(self):
        eq = equity([60, 30, 10], [100])
        for got, want in zip(eq, [60, 30, 10]):
            self.assertAlmostEqual(got, want, places=9)

    def test_busted_players_get_nothing_here(self):
        eq = equity([10, 0, 10], [60, 40])
        self.assertEqual(eq[1], 0.0)
        self.assertAlmostEqual(eq[0], 50, places=9)


class Calls(unittest.TestCase):
    def test_chip_ev_is_pot_odds(self):
        r = call_threshold([5000, 5000], [100], 0, 1, dead=500)
        self.assertAlmostEqual(r["chip_ev_needs"], 5000 / 10500, places=9)

    def test_winner_take_all_icm_equals_chip_ev(self):
        r = call_threshold([5000, 5000, 2000], [100], 0, 1, dead=300)
        self.assertAlmostEqual(r["icm_needs"], r["chip_ev_needs"], places=9)
        self.assertAlmostEqual(r["bubble_factor"], 1.0, places=9)

    def test_bubble_demands_more(self):
        # Four left, three paid; medium stack facing the chip leader's shove.
        r = call_threshold([2000, 9000, 4500, 4500], [50, 30, 20], hero=2, villain=1)
        self.assertGreater(r["icm_needs"], 0.70)
        self.assertGreater(r["bubble_factor"], 2)
        self.assertGreater(r["risk_premium"], 0.2)

    def test_hero_covers_villain(self):
        # Villain is shorter: hero can only lose 1500, and a win busts villain into 3rd.
        r = call_threshold([8000, 1500, 6000], [50, 30, 20], hero=0, villain=1)
        self.assertEqual(r["effective_stack"], 1500)
        self.assertAlmostEqual(r["ev_win"], equity([9500, 6000], [50, 30])[0], places=9)

    def test_hero_busts_on_loss(self):
        r = call_threshold([1500, 8000, 6000], [50, 30, 20], hero=0, villain=1)
        self.assertAlmostEqual(r["ev_lose"], 20, places=9)  # bust in 3rd, still paid

    def test_bad_inputs(self):
        with self.assertRaises(ValueError):
            call_threshold([100, 100], [100], 0, 0)
        with self.assertRaises(ValueError):
            equity([-1, 5], [100])
        with self.assertRaises(ValueError):  # every finish pays the same: nothing to play for
            call_threshold([100, 100, 100, 100], [25, 25, 25, 25], 0, 1)


def by_hand(stacks, payouts):
    """ICM the slow way: every finishing order, with a 0 stack taking the lowest open place."""
    live = [i for i, s in enumerate(stacks) if s > 0]
    out = [0.0] * len(stacks)
    for order in permutations(live):
        chance, left = 1.0, sum(stacks)
        for i in order:
            chance *= stacks[i] / left
            left -= stacks[i]
        for i, prize in zip(order, payouts):
            out[i] += chance * prize
    for i, s in enumerate(stacks):
        if s <= 0 and len(live) < len(payouts):
            out[i] = payouts[len(live)]
    return out


class Posted(unittest.TestCase):
    """Chips the hero already has in the pot, such as a big blind."""

    PAY = [50, 30, 20]

    def test_big_blind_facing_a_shove(self):
        # 500/1,000 blinds. Hero posted 1,000 and has 9,000 behind; the small blind folded.
        r = call_threshold([9000, 20000, 7500, 12000], self.PAY, 0, 1, dead=500, posted=1000)
        self.assertAlmostEqual(r["chip_ev_needs"], 9000 / 20500, places=9)
        self.assertAlmostEqual(r["icm_needs"], 0.636, places=3)
        self.assertEqual(r["effective_stack"], 9000)

    def test_every_branch_matches_the_stacks_after_the_hand(self):
        # hero behind, posted, shover's whole stack, dead money. The last two: hero covers.
        for h, b, v, dead in [(9000, 1000, 20000, 500), (5000, 1000, 20000, 500),
                              (7500, 2500, 20000, 1500), (20000, 1000, 6000, 500),
                              (20000, 2500, 3000, 0)]:
            rest = [7500, 12000]
            r = call_threshold([h, v] + rest, self.PAY, 0, 1, dead=dead, posted=b)
            stake = min(h + b, v)
            after = {
                "ev_fold": [h, v + b + dead],
                "ev_win": [h + b + stake + dead, v - stake],
                "ev_lose": [h + b - stake, v + stake + dead],
            }
            for branch, two in after.items():
                self.assertAlmostEqual(r[branch], by_hand(two + rest, self.PAY)[0], places=9,
                                       msg=f"{branch} {h, b, v, dead}")

    def test_winner_take_all_with_posted_chips_equals_chip_ev(self):
        r = call_threshold([5000, 6000, 2000], [100], 0, 1, dead=300, posted=800)
        self.assertAlmostEqual(r["icm_needs"], r["chip_ev_needs"], places=9)
        self.assertAlmostEqual(r["bubble_factor"], 1.0, places=9)

    def test_no_decision_left_when_the_shove_is_already_covered(self):
        for shove in (600, 1000):
            with self.assertRaises(ValueError):
                call_threshold([9000, shove, 5000], self.PAY, 0, 1, posted=1000)

    def test_pot_sizes_must_be_real_amounts(self):
        for bad in (-1500, float("nan"), float("inf")):
            with self.assertRaises(ValueError):
                call_threshold([5000, 9000, 4000], self.PAY, 0, 1, dead=bad)
            with self.assertRaises(ValueError):
                call_threshold([5000, 9000, 4000], self.PAY, 0, 1, posted=bad)


class Inputs(unittest.TestCase):
    def test_payouts_run_from_first_place_down(self):
        for bad in ([400, 0, 247, 0], [1, 500, 900, 600], [50, 30, 31], [50, -1],
                    [float("nan"), 1], [float("inf"), 1], [0, 0], []):
            with self.assertRaises(ValueError, msg=bad):
                equity([4000, 3000, 2000, 1000], bad)
            with self.assertRaises(ValueError, msg=bad):
                call_threshold([4000, 3000, 2000, 1000], bad, 0, 1)

    def test_equal_payouts_and_trailing_zeros_are_fine(self):
        self.assertEqual(equity([4000, 3000, 2000], [50, 30, 20, 0]),
                         equity([4000, 3000, 2000], [50, 30, 20]))
        call_threshold([9000, 7000, 5000, 3000, 1000], [1, 1, 1, 1], 1, 0)

    def test_stacks_must_be_real_amounts(self):
        for bad in ([5000, float("nan")], [5000, float("inf")], [0, 0], []):
            with self.assertRaises(ValueError, msg=bad):
                equity(bad, [60, 40])

    def test_a_seat_number_below_zero_is_not_a_seat(self):
        with self.assertRaises(IndexError):
            call_threshold([2000, 9000, 4500], [50, 30], -1, 1)

    def test_an_empty_seat_changes_nothing(self):
        plain = call_threshold([2000, 9000, 4500, 4500], [50, 30, 20], 2, 1, dead=600)
        self.assertEqual(call_threshold([2000, 9000, 4500, 4500, 0], [50, 30, 20], 2, 1, dead=600),
                         plain)
        self.assertEqual(call_threshold([0, 2000, 0, 9000, 4500, 4500], [50, 30, 20], 4, 3,
                                        dead=600), plain)
        for hero, villain in ((0, 1), (1, 0)):
            with self.assertRaisesRegex(ValueError, "both players need chips"):
                call_threshold([0, 9000, 4500], [50, 30], hero, villain)

    def test_a_field_too_big_to_price_is_refused_without_a_shortcut(self):
        for price in (lambda s: equity(s, [50, 30, 20]),
                      lambda s: call_threshold(s, [50, 30, 20], 0, 1)):
            with self.assertRaises(ValueError) as why:
                price([5000] * 15)
            self.assertNotIn("trim", str(why.exception))
            self.assertIn("limit is 14", str(why.exception))
            self.assertIn("only your own table", str(why.exception))
        self.assertAlmostEqual(equity([5000] * 14, [70, 30])[0], 100 / 14, places=9)


class Cli(unittest.TestCase):
    CALL = ["call", "--stacks", "2000,9000,4500,4500", "--payouts", "50,30,20",
            "--hero", "2", "--villain", "1"]

    def run_main(self, *argv):
        out = io.StringIO()
        with redirect_stdout(out):
            code = main(list(argv))
        return code, out.getvalue()

    def quiet(self, fn, *a, **k):
        with redirect_stdout(io.StringIO()):
            return fn(*a, **k)

    def test_drill_scores_guesses(self):
        mean = self.quiet(drill, 3, 7, ask=lambda _prompt: "50")
        self.assertGreaterEqual(mean, 0)
        self.assertLess(mean, 1)

    def test_drill_is_repeatable_with_seed(self):
        a = self.quiet(drill, 4, 11, ask=lambda _p: "60")
        b = self.quiet(drill, 4, 11, ask=lambda _p: "60")
        self.assertEqual(a, b)

    def test_commands(self):
        self.assertEqual(self.quiet(main, ["equity", "--stacks", "50,30,20",
                                           "--payouts", "70,30"]), 0)
        self.assertEqual(self.quiet(main, ["call", "--stacks", "2000,9000,4500,4500",
                                           "--payouts", "50,30,20", "--hero", "2",
                                           "--villain", "1"]), 0)
        self.assertEqual(self.quiet(main, ["call", "--stacks", "1,2"]), 2)
        self.assertEqual(self.quiet(main, ["nope"]), 2)
        self.assertEqual(self.quiet(main, ["call", "--stacks", "1,2", "--payouts", "65,35",
                                           "--hero", "0", "--villain", "5"]), 2)

    def test_lists_typed_with_thousands_commas_are_refused(self):
        for text in ("400,000, 247,000, 178,000", "1,500, 900, 600", "900,500, 400,300, 200,100",
                     "1,500; 900; 600", "1,500 900 600", "900 500, 400 300", "400,000,247,000",
                     "400,000", "1,500,900,600", "50, 30, x", "900  500, 400  300",
                     "900 500\t400 300", "900 500  400 300", "900\u00a0500, 400\u00a0300",
                     "900\u202f500, 400\u202f300", "900\u2009500 400\u2009300", "900\u00a0500"):
            code, said = self.run_main("equity", "--stacks", "50,30,20,10", "--payouts", text)
            self.assertEqual(code, 2, (text, said))
            code, said = self.run_main("call", "--stacks", "2000,9000,4500,4500", "--payouts", text,
                                       "--hero", "2", "--villain", "1")
            self.assertEqual(code, 2, (text, said))
        self.assertEqual(self.run_main("equity", "--stacks", "9,000, 7,000",
                                       "--payouts", "65,35")[0], 2)

    def test_an_unevenly_spaced_list_is_told_the_remedy(self):
        for text in ("500,300, 200", "500, 300,200", "500 300, 200"):
            code, said = self.run_main("equity", "--stacks", "5000,3000,2000", "--payouts", text)
            self.assertEqual(code, 2, (text, said))
            self.assertIn("separate the whole list the same way: 500, 300, 200", said)

    def test_lists_that_can_only_be_read_one_way_are_read(self):
        want = self.run_main("equity", "--stacks", "5000,3000,2000", "--payouts", "500,300,200")
        self.assertEqual(want[0], 0)
        for stacks, pay in (("5000, 3000, 2000", "500, 300, 200"), ("5000 3000 2000", "500;300;200"),
                            ("5000,3000, 2000,", " 500 300 200 "), ("5e3,3000.0,2000", "500,300,200"),
                            ("5000  3000 2000", "500  300  200"), ("5000,\u00a03000,\u00a02000", "500\t300\t200")):
            self.assertEqual(self.run_main("equity", "--stacks", stacks, "--payouts", pay), want)

    def test_options_are_used_or_refused(self):
        code, want = self.run_main(*self.CALL, "--dead", "1500")
        self.assertEqual(code, 0)
        self.assertIn("67.8%", want)
        self.assertEqual(self.run_main(*self.CALL, "--dead=1500"), (0, want))
        self.assertEqual(self.run_main(*self.CALL[:1], "--dead=1500", *self.CALL[1:]), (0, want))
        for extra in (["--dead-money", "1500"], ["--pot", "1500"], ["--pot=1500"], ["--dea", "1500"],
                      ["1500"], ["--dead"], ["--dead", "1,500"], ["--dead", "nan"],
                      ["--dead", "-1500"], ["--posted", "nan"], ["--posted=9000"]):
            code, said = self.run_main(*self.CALL, *extra)
            self.assertEqual(code, 2, (extra, said))
            self.assertNotIn("ICM says", said)
        self.assertEqual(self.run_main("equity", "--stacks", "50,", "30,", "20",
                                       "--payouts", "70,", "30")[0], 2)
        self.assertEqual(self.run_main("drill", "--count", "3")[0], 2)

    def test_the_answer_shows_the_spot_it_priced(self):
        code, said = self.run_main("call", "--stacks", "9000,20000,7500,12000", "--payouts",
                                   "400000,247000,100000", "--hero", "0", "--villain", "1",
                                   "--dead", "500", "--posted", "1000")
        self.assertEqual(code, 0)
        for shown in ("9,000 / 20,000 / 7,500 / 12,000", "400,000 / 247,000 / 100,000",
                      "dead money 500", "1,000", "43.9%"):
            self.assertIn(shown, said)
        code, said = self.run_main("equity", "--stacks", "9000,7000,5000",
                                   "--payouts", "900,500,400,300")
        self.assertEqual(code, 0)
        self.assertIn("Payouts from 1st: 900 / 500 / 400 / 300\n", said)

    def test_readme_example_and_help(self):
        code, said = self.run_main(*self.CALL)
        self.assertEqual(code, 0)
        for shown in ("50.0%", "72.1%", "+22.1%", "2.58"):
            self.assertIn(shown, said)
        for argv in ([], ["-h"], ["--help"], ["call", "--help"]):
            code, said = self.run_main(*argv)
            self.assertEqual(code, 0)
            self.assertIn("--posted", said)

    def test_an_empty_seat_on_the_command_line(self):
        code, said = self.run_main("call", "--stacks", "2000,9000,4500,4500,0", *self.CALL[3:])
        self.assertEqual(code, 0)
        self.assertIn("72.1%", said)
        self.assertIn("Hero (player 2) facing an all-in from player 1", said)
        code, said = self.run_main("equity", "--stacks", "10,0,10", "--payouts", "60,40,20")
        self.assertEqual(code, 0)
        self.assertEqual([line.split()[-1] for line in said.splitlines()[2:]],
                         ["50.0%", "0.0%", "50.0%"])

    def test_nothing_to_share_is_refused(self):
        self.assertEqual(self.run_main("equity", "--stacks", "0,0", "--payouts", "60,40")[0], 2)
        self.assertEqual(self.run_main("equity", "--stacks", "5,5", "--payouts", "0,0")[0], 2)
        self.assertEqual(self.run_main(*self.CALL[:5], "--hero", "-1", "--villain", "1")[0], 2)

    def test_drill_stops_cleanly_without_input(self):
        def no_input(_prompt):
            raise EOFError
        self.assertIsNone(self.quiet(drill, 3, 7, ask=no_input))
        answers = iter(["40", "55"])

        def two_then_stop(_prompt):
            try:
                return next(answers)
            except StopIteration:
                raise EOFError from None
        self.assertIsNotNone(self.quiet(drill, 5, 7, ask=two_then_stop))


if __name__ == "__main__":
    unittest.main()
