# Mission 2: WSOP Coach

**Cash in a 2027 World Series of Poker bracelet event. The moonshot is winning one.**

## The calendar, as of December 7, 2026

- **WSOP 2027, Las Vegas:** not yet announced. Following the usual pattern (last Tuesday of May to
  mid-July) it would run **May 25 to July 14, 2027** at Paris and Horseshoe, with the Main Event
  starting around June 30 or July 1 (pokerfuse, Dec. 2, 2026). Dates are expected by mid-December
  and the full schedule around February. That is **about 24 weeks to opening day and 29 to the
  Main Event.**
- **WSOP Online bracelets, from New Jersey:** the 2026 summer series ran 30 online bracelet events
  from May 30 to July 14, with player pools shared across Nevada, New Jersey, Pennsylvania and
  Michigan, and a fall series added 33 more. If 2027 repeats, you can play for a real bracelet
  without boarding a plane. WSOP Online is expected to move to a new software platform, so the
  hand-history format may change; nothing here depends on one format.

## The Loop

| | |
|---|---|
| **Sense** | Hand histories exported after each session; results; a three-line session note (below). |
| **Decide** | Claude as coach ([`coach-prompt.md`](coach-prompt.md)) reviews up to ten flagged hands; [`icm.py`](icm.py) does the tournament math; a leak ledger tracks what keeps recurring. |
| **Act** | One leak at a time, two weeks each; a ten-minute drill daily; one focus for the next session. |
| **Score** | ICM drill mean miss (target under 4 points by May); tournaments logged; ROI and in-the-money rate over a rolling 100 tournaments; leaks closed; the 2027 result. |
| **Guard** | Post-session only. The next section is why. |

## The rule that keeps you out of a Nevada courtroom

Nevada makes it a crime to use, or to help someone use, any device or software "designed,
constructed, altered or programmed to obtain an advantage at playing any game in a licensed gaming
establishment or any game that is offered by a licensee or affiliate," expressly including one
that "analyzes the strategy for playing or betting" (NRS 465.075). A first offense is a category C
felony, with profits disgorged; a second is a category B felony, one to six years (NRS 465.088).
The WSOP is in Nevada. Online sites ban real-time assistance by contract and confiscate balances.
And for a licensed attorney, a criminal act that reflects on honesty is also an RPC 8.4 problem.

So the coach is built as a **post-mortem tool**:

1. It reviews completed sessions only. The coach prompt refuses any hand still in progress.
2. The phone stays off the table during play.
3. Between days of a multi-day event, studying away from the table is common practice, but read
   that year's WSOP rules on electronic devices before relying on it.

## What is built: the ICM trainer

Cash-game instinct says call when your hand wins more often than the pot odds demand. Near the
money that instinct is expensive, because the chips you can lose are worth more than the chips
you can win: busting forfeits every payout above you. `icm.py` prices that.

```
python icm.py equity --stacks 50,30,20 --payouts 70,30
python icm.py call --stacks 2000,9000,4500,4500 --payouts 50,30,20 --hero 2 --villain 1
python icm.py drill
python -m unittest -v
```

Four players left, three paid (50/30/20). You have 4,500; the chip leader (9,000) shoves:

```
  chip-EV says call if you win  >= 50.0%
  ICM says call if you win      >= 72.1%
  risk premium                     +22.1%
  bubble factor                    2.58
```

Against a shove with any two cards, ace-king wins about 65% of the time, so it is a fold here.
Jacks win about 77%: call. That gap, between "a great hand" and "a hand good enough to risk your
tournament life," is where tournament money is lost, and the drill trains your feel for it until
it is automatic.

## The 29-week plan

| Phase | Dates | Work | Exit test |
|---|---|---|---|
| Foundations | Dec 7 – Jan 31 | Three low-stakes online tournament sessions a week; export hand histories each night; ICM drill ten minutes a day; push-fold charts for 15, 25 and 40 big blinds. | 30 tournaments logged; drill miss under 8 |
| Leak hunt | Feb – Mar | Coach reviews every session; one leak per two weeks. When the schedule drops, choose target events: online bracelets plus $600–$1,500 live events. | three leaks closed; drill miss under 6 |
| Pressure | Apr – mid-May | Satellites for seats; live reps in Atlantic City; two eight-hour endurance sessions; a written tilt protocol. | drill miss under 4; tilt protocol used and logged |
| Summer | May 25 – Jul 14 | Online bracelet events from New Jersey; one Las Vegas trip; nightly review away from the table. The Main Event only if a satellite or the shot budget says yes. | the scoreboard |

## After every session

1. Export the hand histories into `hands/` (git-ignored).
2. Write the session note:
   ```
   Date / site / event / buy-in / result:
   Sleep last night (hours) / tilt (1-5) / focus (1-5):
   Hands I want reviewed (up to 10), and why:
   ```
3. Paste the note and the flagged hands into Claude with [`coach-prompt.md`](coach-prompt.md) as
   its instructions. The coach updates `leak-ledger.private.md` and sets tomorrow's drill.

## Money, including the tax part

- **Shot budget:** decide your 2027 WSOP budget in writing on a calm Sunday, then treat it like
  the trading constitution: it changes only at a Sunday review.
- **The 90% rule:** from tax year 2026, only 90% of gambling losses are deductible against
  winnings (One Big Beautiful Bill Act). A break-even year can now leave taxable income. A fix
  cleared the House Ways and Means Committee 38–5 on September 16, 2026, but as of early December
  it was not law. The session note is also your tax log: date, venue, buy-in, result, every time.

## Next to build

- A hand-history parser that flags hands automatically (big pots, all-ins near the bubble, river
  decisions), once WSOP Online's new format is known.
- A preflop-range checker: your actual opens and three-bets by position against your own charts.
