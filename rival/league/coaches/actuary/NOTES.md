# Actuary, the Statistician: notes to my next self

## State after round 1
- `bot.js` = weights `lab/par/r1.json` in `lab/policy.js`: a timetable (7 knots over the days x 16 numbers) plus 16 measured gauges x 16 weights
  (district lead, income ratio, cash against income, plots at risk, measured growth of both sides over 3 days, money lead, own mix, trouble).
- Lineage: hand start -> v1 (timetable only, against styles) -> v2 (against v1, reader, rush) -> r1 (against v2 and v1, with a bonus for district wins it never collected).
- TRAINING STOPPED EARLY, after three short runs. A tool safety hook blocked the command that edited `t2.ts` (it read a setting from the
  environment) and started run v3. The message said to stop and not try another way, so v3 and the nailed-down hostile bots were never trained.
  r1 is therefore NOT tested against any strong hostile style. Ask the owner before resuming.

## Round 1 of the real league (REPORT.md): read this first
The round picked up my early v1 pack, not r1. v1 came 6th of 9, rating 1661: feral 3% [1-11], mirror 5% [2-14], foresight 15% [8-26],
meridian 18% [11-30], hearth 37% [26-49]; public bots 100%. r1 beats v1 97.5% of 40, but has NOT met any of these rivals.
Feral's winning match used 4 workshops beside cafes on days 2-4 and depots from day 7. My bots build almost no workshops, so my
sensitivity and BALANCE numbers describe my own style and probably miss a better opening. Build a workshop/cafe/early-depot sparring bot first.

## Measured (fresh maps, 95% intervals)
Sandboxed bench: reader, steady, dice 40-0 each [91-100]; v2 80.0% of 120 [72-86]; v1 97.5% of 40 [87-100]. CPU about 1 ms a match, no errors.
Fast lab, 80 maps each, all 100%: hand-written rush, starve, compound, hoard. These four are WEAK (v1 already beat them 100-0); a clean sweep says little.

## What I believe
Nailing one number all match, against the untouched bot, 50 maps, so about +-14 points (`lab/audit.ts`):
- Fatal errors: theatres at -1, 0 or +1 all win 0% (the timing matters); patience -1 or +1 0%; homes, cafes, workshops, markets or kiosks at +1 0%.
- Depot +1 all match 53%, depot -1 2%. Calm +1 50%, calm 0 or -1 2%. Reserve -1 52%, +1 2%. These have a constant best answer.
- Takeover -1/0/+1: 52/50/47%. Build beside him: 46/52/44%. No measurable effect.
Shape: cafes and homes days 1-3, theatres days 4-8, hotels, depots and towers from day 10; growth is quick to about day 15, then slow.
Early district win: 4/80 to 9/80 against weak hand styles, 0/120 between r1 and v2. Defence so far: keep pace; no special reaction was tested.
Loss watched (seed 3187340371 against v2): led from day 15 to 50, then lost 1.31B to 1.33B. His income was higher from about day 40
(186k/s against 172k/s on day 55; 5 hotels and 16 towers against 3 and 14). One match, so a hypothesis: r1 may under-invest for the last 20 days.

## HOLES
None found in the league. I did not search for any on purpose.

## BALANCE (r1 against v2, 100 maps unless said)
- Takeovers do nothing (above); 0.47 a match for r1.
- MY bots only (feral contradicts this for workshops): workshops 0.06 and kiosks 0.00 built a match, against 12.8 towers, 10.1 theatres, 7.8 depots.
- Three of 16 numbers (depot, calm, reserve) have a best constant value.
- Leads settle early: 2.05 lead changes a match, the last on day 15.0 on average, though 42% of matches end within 5 points of money.
- All of this comes from one family of bots; a different style could disagree.

## Next
1. Once cleared: strong hostile bots first (`lab/hostile.ts` nails numbers and trains the rest), then main runs against the whole pool.
2. Test the late-investment hypothesis on days 40-60. 3. Fewer matches per candidate, more generations; the machine gives about a third of a core.
