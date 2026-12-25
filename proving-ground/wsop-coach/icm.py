#!/usr/bin/env python3
"""ICM trainer: what a tournament chip is worth in money, and what that does to your calls.

Cash-game instinct says: call an all-in when your hand wins more often than the pot odds demand.
Tournaments break that instinct. Near the money and at final tables, the chips you can lose are
worth more than the chips you can win, because busting ends your claim on every payout above you.
ICM (the Independent Chip Model, Malmuth-Harville) prices that. This file does the arithmetic so
the coach never has to guess it.

No terminal needed: ../apps/icm-trainer.html is the same model as a page you open in a browser.

Run (on a Mac, the command is python3; from the repository root, prefix the path
proving-ground/wsop-coach/):
  python3 icm.py equity --stacks 50,30,20 --payouts 70,30
  python3 icm.py call   --stacks 2000,9000,4500,4500 --payouts 50,30,20 --hero 2 --villain 1
  python3 icm.py call   --stacks 9000,20000,7500,12000 --payouts 50,30,20 --hero 0 --villain 1 --posted 1000 --dead 500
  python3 icm.py drill  [--n 5] [--seed 7]

  equity  each stack's share of the prize pool in dollars
  call    the win rate you need to call an all-in: chip-EV versus ICM, side by side
  drill   five random final-table spots; you guess the ICM number, it scores you

List every player left in the tournament, at every table, not only yours: leaving some out hides
the bubble and sets the bar too low. If you do not know a stack, use the average. Payouts run from
1st place down. Write amounts without thousands commas: 400000, not 400,000. Players are numbered
from 0 in the order you list them.

Stacks are chips BEHIND (not yet in the pot), except the shover's: list everything they shoved,
including a blind they had posted. --posted is what you already have in the pot yourself: your
blind, or your raise before the shove. --dead is everything else in the middle that nobody has to
match: chips from players who are out of the hand, and all antes, yours too.

Limits, said plainly: ICM ignores skill edges, future blinds, and position. It is the floor of
the analysis, not the ceiling. And it is a study tool: see README.md on using it during play.
"""

from __future__ import annotations

import argparse
import math
import random
import re
import sys
from functools import lru_cache

MOST_PLAYERS = 14  # exact ICM doubles in work with every extra player


def _amount(x: float) -> bool:
    return 0 <= x < math.inf  # also False for nan


def _check(stacks: list[float], payouts: list[float]) -> None:
    if not all(map(_amount, stacks)):
        raise ValueError("stacks must be numbers, zero or more")
    if not any(stacks):
        raise ValueError("no player has chips")
    if sum(s > 0 for s in stacks) > MOST_PLAYERS:
        raise ValueError(f"too many players to price exactly (the limit is {MOST_PLAYERS}). Do not "
                         "list only your own table instead: that hides the bubble and sets the "
                         "bar too low")
    if not all(map(_amount, payouts)):
        raise ValueError("payouts must be numbers, zero or more")
    if not any(payouts):
        raise ValueError("enter the payouts, 1st place first")
    if any(below > above for above, below in zip(payouts, payouts[1:])):
        raise ValueError("payouts must run from 1st place down, and no place can pay more than "
                         "the one above it. Write amounts without thousands commas: 400000, "
                         "not 400,000")


def equity(stacks: list[float], payouts: list[float]) -> list[float]:
    """Malmuth-Harville ICM: expected prize for each stack.

    Each remaining player finishes in the next open place with probability proportional to
    stack size (for 1st), then recursively for the places below. Exact, up to MOST_PLAYERS.
    Players with 0 chips are treated as already out and get 0 here.
    """
    _check(stacks, payouts)
    n = len(stacks)
    live = [i for i in range(n) if stacks[i] > 0]
    pay = list(payouts[: len(live)]) + [0.0] * max(0, len(live) - len(payouts))

    @lru_cache(maxsize=None)
    def rec(mask: int) -> tuple[float, ...]:
        # Expected prize for each live player, given the players in `mask` are still in and
        # places 1..(len(live) - popcount(mask)) are already taken by others.
        members = [k for k in range(len(live)) if mask >> k & 1]
        if not members:
            return tuple(0.0 for _ in live)
        place = len(live) - len(members)
        total = sum(stacks[live[k]] for k in members)
        acc = [0.0] * len(live)
        for k in members:
            p = stacks[live[k]] / total
            acc[k] += p * pay[place]
            sub = rec(mask & ~(1 << k))
            for j in members:
                if j != k:
                    acc[j] += p * sub[j]
        return tuple(acc)

    got = rec((1 << len(live)) - 1)
    result = [0.0] * n
    for k, i in enumerate(live):
        result[i] = got[k]
    return result


def _after_bust(stacks: list[float], payouts: list[float], bust: int) -> list[float]:
    """Equities when player `bust` has just been knocked out: they take the lowest open place."""
    alive = [i for i in range(len(stacks)) if stacks[i] > 0 and i != bust]
    out = [0.0] * len(stacks)
    if bust < len(stacks) and len(alive) + 1 <= len(payouts):
        out[bust] = payouts[len(alive)]
    rest = equity([stacks[i] for i in alive], payouts[: len(alive)])
    for k, i in enumerate(alive):
        out[i] = rest[k]
    return out


def _equity_at(stacks: list[float], payouts: list[float]) -> list[float]:
    busted = [i for i, s in enumerate(stacks) if s <= 0]
    if not busted:
        return equity(stacks, payouts)
    if len(busted) > 1:
        raise ValueError("only one player can bust in a two-way all-in")
    return _after_bust(stacks, payouts, busted[0])


def call_threshold(stacks: list[float], payouts: list[float], hero: int, villain: int,
                   dead: float = 0.0, posted: float = 0.0) -> dict:
    """Win rate hero needs to call villain's all-in: chip-EV and ICM, plus the bubble factor.

    fold: villain takes the dead money.   call+win: hero takes the effective stack and the dead
    money.   call+lose: villain does. Needed win rate p solves
        p * EV(win) + (1 - p) * EV(lose) = EV(fold).

    `posted` is what hero already has in the pot (not in `stacks`); villain's stack is their whole
    shove. Hero's posted chips and the part of the shove that matches them are no longer at risk,
    so both count as dead money. Players with 0 chips are already out and change nothing.
    """
    if hero == villain:
        raise ValueError("hero and villain must be different players")
    if not (0 <= hero < len(stacks) and 0 <= villain < len(stacks)):
        raise IndexError("no such seat")
    _check(stacks, payouts)
    if not _amount(dead):
        raise ValueError("dead money must be a number, zero or more")
    if not _amount(posted):
        raise ValueError("the chips you already have in the pot must be a number, zero or more")
    if not (stacks[hero] > 0 and stacks[villain] > 0):
        raise ValueError("both players need chips")
    if posted >= stacks[villain]:
        raise ValueError("you already have the whole shove covered in the pot, so there is nothing "
                         "to decide")
    seats = [i for i in range(len(stacks)) if stacks[i] > 0]
    s = [float(stacks[i]) for i in seats]
    hero, villain = seats.index(hero), seats.index(villain)
    s[villain] -= posted
    dead += 2 * posted
    eff = min(s[hero], s[villain])

    fold = s.copy(); fold[villain] += dead
    win = s.copy(); win[hero] += eff + dead; win[villain] -= eff
    lose = s.copy(); lose[hero] -= eff; lose[villain] += eff + dead

    ev_f = _equity_at(fold, payouts)[hero]
    ev_w = _equity_at(win, payouts)[hero]
    ev_l = _equity_at(lose, payouts)[hero]
    if abs(ev_w - ev_l) <= 1e-9 * max(1.0, abs(ev_w)):
        raise ValueError("nothing to play for: winning and losing this pot pay the same")
    icm_need = (ev_f - ev_l) / (ev_w - ev_l)
    chip_need = eff / (2 * eff + dead)
    # Bubble factor: dollars lost per chip lost, over dollars won per chip won.
    # 1.0 means chips are linear in money (chip-EV is right); above 1, survival is worth paying for.
    gain, risk = ev_w - ev_f, ev_f - ev_l
    premium = icm_need - chip_need
    return {
        "effective_stack": eff,
        "chip_ev_needs": chip_need,
        "icm_needs": icm_need,
        "risk_premium": 0.0 if abs(premium) < 1e-9 else premium,
        "bubble_factor": (risk / eff) / (gain / (eff + dead)) if gain > 0 else float("inf"),
        "ev_fold": ev_f, "ev_win": ev_w, "ev_lose": ev_l,
    }


def _nums(text: str) -> list[float]:
    """Read a list split by commas, semicolons or spaces. Refuses thousands separators."""
    parts = re.split(r"([\s,;]+)", text.strip())
    words, gaps, kinds = parts[::2], parts[1::2], set()
    cut = glued = False
    for left, gap, right in zip(words, gaps, words[1:]):
        if left and right:
            blank = not re.search("[,;]", gap)
            kinds.add(";" if ";" in gap else gap if blank or gap == "," else ", ")
            if (blank or gap == ",") and re.fullmatch(r"[0-9]{1,3}", left) \
                    and re.fullmatch(r"[0-9]{3}(\.[0-9]*)?", right):
                cut = True
                # A no-break or thin space holds one number together.
                glued = glued or bool(re.search(r"[^,\x00-\x20]", gap))
    # "400,000, 247,000" splits its numbers one way and its list another; "000" is half a number.
    if glued or (cut and len(kinds) > 1) or any(re.match(r"0[0-9]", w) for w in words):
        raise ValueError("write amounts without thousands commas or spaces (400000, not 400,000), "
                         "and separate the whole list the same way: 500, 300, 200")
    for w in words:
        if w and not re.fullmatch(r"[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?", w):
            raise ValueError(f'"{w}" is not a number')
    return [float(w) for w in words if w]


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        raise argparse.ArgumentError(None, message)


def _opts(cmd: str, argv: list[str]) -> argparse.Namespace:
    p = _Parser(add_help=False, allow_abbrev=False)
    if cmd == "drill":
        p.add_argument("--n", type=int, default=5)
        p.add_argument("--seed", type=int)
    else:
        p.add_argument("--stacks", required=True)
        p.add_argument("--payouts", required=True)
    if cmd == "call":
        p.add_argument("--hero", type=int, required=True)
        p.add_argument("--villain", type=int, required=True)
        p.add_argument("--dead", type=float, default=0.0)
        p.add_argument("--posted", type=float, default=0.0)
    return p.parse_args(argv)


def _list(xs) -> str:
    return " / ".join(f"{x:,.10g}" for x in xs)


def _show_equity(stacks, payouts) -> None:
    eq = equity(stacks, payouts)
    print(f"Payouts from 1st: {_list(payouts)}")
    total_chips, pool = sum(stacks), sum(payouts[: sum(s > 0 for s in stacks)])
    print(f"{'player':>6} {'chips':>10} {'chip %':>7} {'$ equity':>10} {'$ %':>7}")
    for i, (s, e) in enumerate(zip(stacks, eq)):
        print(f"{i:>6} {s:>10,.0f} {s / total_chips:>7.1%} {e:>10,.2f} {e / pool:>7.1%}")


def _show_call(r: dict, o: argparse.Namespace, stacks, payouts) -> None:
    hero, villain = o.hero, o.villain
    print(f"Players left in the whole tournament: {sum(s > 0 for s in stacks)}. "
          f"Chips: {_list(stacks)}")
    print(f"Payouts from 1st: {_list(payouts)}")
    print(f"In the pot before the call: dead money {_list([o.dead])}, "
          f"posted by you {_list([o.posted])}")
    print(f"Hero (player {hero}) facing an all-in from player {villain}; "
          f"effective stack {r['effective_stack']:,.0f}")
    print(f"  chip-EV says call if you win  >= {r['chip_ev_needs']:.1%}")
    print(f"  ICM says call if you win      >= {r['icm_needs']:.1%}")
    print(f"  risk premium                     {r['risk_premium']:+.1%}")
    print(f"  bubble factor                    {r['bubble_factor']:.2f}  "
          "(a chip you lose costs this many times what a chip you win is worth)")


def drill(n: int = 5, seed: int | None = None, ask=input) -> float:
    """Random final-table all-in spots. You guess the ICM win rate needed; returns mean error."""
    rng = random.Random(seed)
    errors = []
    for q in range(1, n + 1):
        players = rng.choice([3, 4, 5, 6])
        stacks = [rng.choice(range(5, 61)) * 500 for _ in range(players)]
        top = rng.choice([[50, 30, 20], [40, 25, 20, 15], [45, 27, 18, 10], [65, 35]])
        payouts = top[: players - 1] if len(top) >= players else top
        hero, villain = rng.sample(range(players), 2)
        dead = rng.choice([0, 0, 300, 600, 900])
        r = call_threshold(stacks, payouts, hero, villain, dead)
        print(f"\nSpot {q}/{n}. Payouts (top {len(payouts)}): {payouts}. Dead money: {dead}.")
        _show_equity(stacks, payouts)
        print(f"Player {villain} shoves; you are player {hero}. "
              f"Chip-EV needs {r['chip_ev_needs']:.0%}.")
        try:
            raw = ask("Your guess: what win % does ICM require? ").strip().rstrip("%")
        except (EOFError, KeyboardInterrupt):
            print("\nDrill stopped.")
            break
        try:
            guess = float(raw) / 100
        except ValueError:
            guess = r["chip_ev_needs"]
            print("  (no number: scored as if you guessed the chip-EV answer)")
        err = abs(guess - r["icm_needs"])
        errors.append(err)
        print(f"  ICM needs {r['icm_needs']:.1%}. You were off by {err * 100:.1f} points. "
              f"Bubble factor {r['bubble_factor']:.2f}.")
    if not errors:
        return None
    mean = sum(errors) / len(errors)
    print(f"\nMean miss: {mean * 100:.1f} points over {len(errors)} spots. "
          "Target before the summer: under 4.")
    return mean


def main(argv: list[str]) -> int:
    if not argv or "-h" in argv or "--help" in argv:
        print(__doc__)
        return 0
    cmd = argv[0]
    if cmd not in ("equity", "call", "drill"):
        print(f"Unknown command '{cmd}'. Try: equity, call, drill")
        return 2
    try:
        o = _opts(cmd, argv[1:])
        if cmd == "drill":
            drill(o.n, o.seed)
            return 0
        stacks, payouts = _nums(o.stacks), _nums(o.payouts)
        if cmd == "equity":
            _show_equity(stacks, payouts)
        else:
            _show_call(call_threshold(stacks, payouts, o.hero, o.villain, o.dead, o.posted),
                       o, stacks, payouts)
    except argparse.ArgumentError as why:
        print(f"Can't read that command: {why}. Run with --help for examples.")
        return 2
    except IndexError:
        print("--hero and --villain are seat numbers counted from 0, so they must be smaller "
              "than the number of stacks.")
        return 2
    except ValueError as why:
        print(f"Can't price that spot: {why}.")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
