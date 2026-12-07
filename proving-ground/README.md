# Proving Ground

**Where Atlas projects leave the screen.**

A flight simulator will let you log a thousand hours without ever leaving the ground. Most AI
projects are flight simulators: impressive output, nothing in the world changes. This folder is
the runway. A project earns a place here only when it can point to a number that lives outside
the screen: dollars after tax, a tournament finish, a closed deal, a race time, a signed client.

"The demo looked great" is not a number.

---

## The Loop

Every mission here has all five parts. If one is missing, the mission is still a notebook.

| Part | The question | Trading copilot | WSOP coach |
|---|---|---|---|
| **Sense** | What real-world data flows in? | positions, balances, fills from Schwab | hand histories, results, a 3-line session note |
| **Decide** | What does the AI do with it? | proposes trades in a fixed format, with the "what proves me wrong" line | reviews flagged hands; finds the leak; sets tomorrow's drill |
| **Act** | How does the decision touch the world? | an order (placed by you, later by the API) | next session's one focus, a daily drill |
| **Score** | What number, outside the screen, says it worked? | after-tax return against plain buy-and-hold | ICM drill error, ROI over 100 tournaments, the 2027 result |
| **Guard** | What stops it doing damage? | [`governor.py`](schwab-copilot/governor.py): code that can say no | post-session only, because of [NRS 465.075](wsop-coach/README.md#the-rule-that-keeps-you-out-of-a-nevada-courtroom) |

The house style is the same as the [Deadline Checker](../cookbook/basic-workflows/): **the model
reads, explains and proposes; code counts, checks and refuses.** A model can talk itself into
anything. A `<=` sign cannot.

## The ladder

Missions climb one rung at a time. A rung is earned with scoreboard weeks, not enthusiasm.

| Level | Name | What it means | To climb |
|---|---|---|---|
| L0 | Notebook | Mission brief written; the Loop is filled in on paper | Sense and Guard exist in code |
| L1 | Shadow | Runs on real data, takes no real action; every decision is journaled next to what you actually did | 4 weeks of journal, no guard breaches |
| L2 | Training wheels | Real stakes, tiny and capped in writing (micro-stakes, 1% of an account) | 8 weeks beating the benchmark, no breaches |
| L3 | Real stakes | Normal size; a human still pulls the trigger | a quarter of clean results |
| L4 | Autopilot | Acts on its own inside the guard | most missions should never get here, and that is fine |

**Any guard breach drops the mission one rung.** No appeal; the governor is the judge.

## Mission board

| # | Mission | Lane | Level | Scoreboard | Next action |
|---|---|---|---|---|---|
| 1 | [Schwab Copilot](schwab-copilot/) | Money | L0 → L1 | after-tax return vs. VTI; breaches = 0 | apply for Schwab API access; write `constitution.json` |
| 2 | [WSOP Coach](wsop-coach/) | Mastery | L1 | ICM drill error < 4 pts; ROI; WSOP 2027 cash | ten minutes of the [ICM Trainer](apps/) drill; start the hand-history habit |
| 3 | [Tax Alpha Desk](MISSIONS.md#3-tax-alpha-desk) | Money | L0 | losses harvested and kept, in dollars | rides on the governor's wash-sale rules |
| 4 | [Hot Bench](MISSIONS.md#4-hot-bench) | Practice | L0 | real arguments delivered; questions answered in under 3 s | script three judges |
| 5 | [The Trenton Oracle](MISSIONS.md#5-the-trenton-oracle) | Practice | L0 | Brier score on published predictions | pick the next 10 argued cases |
| 6 | [Rainmaker Radar](MISSIONS.md#6-rainmaker-radar) | Practice | L0 | conversations held; matters referred in | one CourtListener alert |
| 7 | [Built for Day 7](MISSIONS.md#7-built-for-day-7) | Body | L0 | spring race time; resting HR; sleep before big days | export health data once |
| 8 | [Two-Family Underwriter](MISSIONS.md#8-two-family-underwriter) | Property | L0 | offers made; one closing | underwrite 10 listings by hand with the model |
| 9 | [Ironbound Fluent](MISSIONS.md#9-ironbound-fluent) | Mastery | L0 | an outside rating (ACTFL OPIc); one real intake | 20-minute voice session, daily |
| 10 | [Forecast Book](MISSIONS.md#10-forecast-book) | Money | L0 | Brier score on economic calls | 20 forecasts before any money |

Run **two at a time**: one hot (daily), one warm (weekly). Everything else waits on the board.
Ten half-built missions are worth less than one at L2.

## Start here: the week of December 7, 2026

1. **Apply for Schwab developer access today.** Register an app at developer.schwab.com. Approval
   takes days, so it is the longest pole in the tent. Everything else can happen while you wait.
2. **Write your trading constitution** in the [Trade Governor](apps/) app's *My rules* tab. If
   your firm has a restricted list or a personal-trading pre-clearance policy, the list goes in
   *Restricted symbols*; it stays in your browser.
3. **Open both apps and try every sample.** Tap the eight sample orders in the Trade Governor and
   the four spots in the ICM Trainer, and read every reason. No terminal needed: see
   [apps/](apps/).
4. **Decide the two "shot budgets" in writing**: the most you will put at risk in the copilot's
   first 90 days, and your 2027 WSOP budget. Decided on a calm Sunday, never mid-session.
5. **Book Scoreboard Sunday**: 30 minutes, weekly, recurring. Agenda below.

## Scoreboard Sunday (30 minutes, weekly)

1. Update [SCOREBOARD.md](SCOREBOARD.md) (or your private copy).
2. Re-authorize Schwab. Its refresh token dies every 7 days and only a browser login revives it,
   so the ritual doubles as maintenance.
3. Read the governor's journal: what did it block, and was it right?
4. Name one leak (trading or poker) to fix this week. One.
5. Promote or demote missions per the ladder.

## House rules

1. **This repository is public.** Real numbers, account snapshots, your restricted list, hand
   histories: all stay in git-ignored files (see [`.gitignore`](.gitignore)). Anything named
   `*.private.*` is never committed. A firm restricted list on GitHub would itself disclose who the
   firm's clients are.
2. **Code does the arithmetic.** Wash-sale windows, ICM, position sizes, settlement dates: code.
   The model explains and proposes.
3. **Every action has a kill switch and a journal.** If it can act, it can be stopped, and it
   writes down what it did and why.
4. **Client information never goes into a tool you have not vetted.** The NJ Supreme Court's
   *Preliminary Guidelines on New Jersey Lawyers' Use of Artificial Intelligence* (Jan. 2024) apply
   RPC 1.6(f): check a system's security before entering any non-public client information.
5. **Budgets are set on Sunday.** The middle of a losing session is the worst possible time to
   decide what you can afford to lose. Poker players call it tilt; traders call it averaging down.

## Files

- [`MISSIONS.md`](MISSIONS.md): the full catalog, each mission's Loop and first move
- [`SCOREBOARD.md`](SCOREBOARD.md): the weekly scoreboard template
- [`schwab-copilot/`](schwab-copilot/): mission 1, with the working trade governor
- [`wsop-coach/`](wsop-coach/): mission 2, with the ICM trainer and the coach's instructions

Tests run on GitHub on every push (Actions tab, "Proving ground"), and locally with
`python -m unittest` inside each mission folder. Python 3.10+, standard library only.
