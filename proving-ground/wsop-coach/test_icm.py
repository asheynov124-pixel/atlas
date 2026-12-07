"""Offline tests for the ICM trainer. Run: python3 -m unittest -v (from this folder)."""

import io
import unittest
from contextlib import redirect_stdout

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


class Cli(unittest.TestCase):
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
