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
  python3 icm.py drill  [--n 5] [--seed 7]

  equity  each stack's share of the prize pool in dollars
  call    the win rate you need to call an all-in: chip-EV versus ICM, side by side
  drill   five random final-table spots; you guess the ICM number, it scores you

Stacks are chips BEHIND (not yet in the pot). --dead is chips already in the middle from players
who are out of the hand (blinds, antes). Players are numbered from 0 in the order you list them.

Limits, said plainly: ICM ignores skill edges, future blinds, and position. It is the floor of
the analysis, not the ceiling. And it is a study tool: see README.md on using it during play.
"""

from __future__ import annotations

import random
import sys
from functools import lru_cache


def equity(stacks: list[float], payouts: list[float]) -> list[float]:
    """Malmuth-Harville ICM: expected prize for each stack.

    Each remaining player finishes in the next open place with probability proportional to
    stack size (for 1st), then recursively for the places below. Exact; fine up to ~12 players.
    Players with 0 chips are treated as already out and get 0 here.
    """
    n = len(stacks)
    if any(s < 0 for s in stacks):
        raise ValueError("stacks cannot be negative")
    live = [i for i in range(n) if stacks[i] > 0]
    if len(live) > 14:
        raise ValueError("more than 14 live stacks: exact ICM gets slow; trim to the table")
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
                   dead: float = 0.0) -> dict:
    """Win rate hero needs to call villain's all-in: chip-EV and ICM, plus the bubble factor.

    fold: villain takes the dead money.   call+win: hero takes the effective stack and the dead
    money.   call+lose: villain does. Needed win rate p solves
        p * EV(win) + (1 - p) * EV(lose) = EV(fold).
    """
    if hero == villain:
        raise ValueError("hero and villain must be different players")
    s = list(map(float, stacks))
    eff = min(s[hero], s[villain])
    if eff <= 0:
        raise ValueError("both players need chips")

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
    return [float(x) for x in text.replace(" ", "").split(",") if x]


def _opts(argv: list[str]) -> dict:
    out, i = {}, 0
    while i < len(argv):
        if argv[i].startswith("--") and i + 1 < len(argv):
            out[argv[i][2:]] = argv[i + 1]
            i += 2
        else:
            i += 1
    return out


def _show_equity(stacks, payouts) -> None:
    eq = equity(stacks, payouts)
    total_chips, pool = sum(stacks), sum(payouts[: len(stacks)])
    print(f"{'player':>6} {'chips':>10} {'chip %':>7} {'$ equity':>10} {'$ %':>7}")
    for i, (s, e) in enumerate(zip(stacks, eq)):
        print(f"{i:>6} {s:>10,.0f} {s / total_chips:>7.1%} {e:>10,.2f} {e / pool:>7.1%}")


def _show_call(r: dict, hero: int, villain: int) -> None:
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
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd, o = argv[0], _opts(argv[1:])
    try:
        if cmd == "equity":
            _show_equity(_nums(o["stacks"]), _nums(o["payouts"]))
        elif cmd == "call":
            h, v = int(o["hero"]), int(o["villain"])
            r = call_threshold(_nums(o["stacks"]), _nums(o["payouts"]), h, v,
                               float(o.get("dead", 0)))
            _show_call(r, h, v)
        elif cmd == "drill":
            drill(int(o.get("n", 5)), int(o["seed"]) if "seed" in o else None)
        else:
            print(f"Unknown command '{cmd}'. Try: equity, call, drill")
            return 2
    except KeyError as missing:
        print(f"Missing --{missing.args[0]}. Run with --help for examples.")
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
