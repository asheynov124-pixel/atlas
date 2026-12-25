# Balance report: the two-mogul duel, core 1.0.0

For the game's designers. Written by the league's economist.

## In plain English

The core is sound: fair, fast, exact, and good play clearly beats poor play. We found no way to make endless money. But **strong play has one shape**, and that is the thing to fix first.

- Every strong style we found spends everything, spreads slowly, pours money into **Towers, Theatres and Hotels**, and calms trouble early. A style that gives up Towers or Theatres lost every one of 60 matches to it.
- We found **no rock-paper-scissors**. Fifteen different styles line up as a ladder, not a circle.
- Four things on the menu hardly matter to a strong player: **Workshops, Kiosks, building next to the rival, and takeovers**. Buying the rival out is usually a mistake.
- **Depots are good, but the shared planner does not know it**, so they are almost never built.
- The **early district win** is not a cheap trick. It almost never happens between equals; it ends matches that were already lost.
- Between equals the match stays open until about day 30, then closes fast. A 25% deficit on day 30 was never recovered between top styles.
- Changing style during the match beats the best fixed style we have about four times in five. That is the healthiest finding here: there is something to learn.

## What to change first

| | Issue | Smallest step | Tested? |
|---|---|---|---|
| 1 | One best style; Towers and Theatres are compulsory | Rebalance output per type, by a lot, not a little | Yes: small trims fail, a large one opens the race |
| 2 | Takeovers cost the buyer more than they bring | Pay the victim less, or lower the price | Partly: removes most of the loss, does not make buying good |
| 3 | The planner undervalues Depots | Raise one planner constant from 0.05 to about 0.2 | Equivalent setting tested: wins 69% |
| 4 | A quarter-size lead on day 30 is final | Give the trailing mogul something to play for | Not tested |
| 5 | Some of the 16 numbers are switches or do nothing | Make them gradual, or replace them | Not tested |
| 6 | Free renovation makes the opening types into stepping stones | Decide if it is intended; if not, charge cash | Not tested |

## How we measured

- **Styles.** Each is a fixed set of the 16 numbers, tuned by an evolution strategy. "Apex" is the strongest fixed style we found; it came from five rounds of tuning against the previous best.
- **Engine.** Most matches ran on a copy of the league's fast engine with adjustable rules. With its default settings it gave exactly the core's scores, winner and length on 60 random matches. Results marked **(core)** were run on `rival/core` itself.
- **Reading the numbers.** "x1.05" is the average ratio of money collected, first style over second. A win rate from 60 matches is uncertain by about 13 points either way, from 150 by about 8.
- **Limits.** Tuning runs were short (10 to 75 seconds each on a busy machine). Longer tuning may find styles we missed, so "no circle" means we did not find one, not that none exists. All of this is about the shared planner; a human choosing each building may find other lines. Nothing here measures fun; those remarks are our judgement.

---

## 1. There is one best way to play

**What happens.** Tuning from different starts ends in the same corner: no Kiosks, few Homes, maximum Towers, high Hotels, some Theatres, upgrade rather than build, keep no reserve, calm trouble early.

**Evidence.**

*Fifteen styles, all pairs, 30 maps each, 3,150 matches.* Average win rate against the other fourteen:

| Style | Wins | Style | Wins | Style | Wins |
|---|---|---|---|---|---|
| Tower | 93% | Raider | 64% | No-tower | 32% |
| Upgrader | 92% | Theatre | 50% | Market + Workshop | 32% |
| Second | 79% | Café + Workshop | 49% | Impatient | 24% |
| Hotel + Theatre | 73% | Builder | 48% | Steady (all zeros) | 11% |
| Early champion | 71% | No-theatre | 33% | Kiosk + Homes | 1% |

There were 0 cycles of three in this table. Among seven top styles (840 matches) there were also 0.

*Styles tuned specifically to beat Apex while giving something up, 60 maps each:*

| Gives up | Wins v Apex | Money |
|---|---|---|
| Towers (taste at -1) | 0% | x0.65 |
| Theatres (taste at -1) | 0% | x0.66 |
| Slow spreading (build-new at +1) | 7% | x0.78 |

On the core, Apex with its Tower taste at -1 won 0 of 25, and with its Theatre taste at -1 also 0 of 25 **(core)**.

*What Apex earns from at the end:* Theatres 42%, Towers 36%, Hotels 19%, everything else 3%.

**Value of each building type.** Apex, forbidden one type outright, against three strong styles, 60 matches a row. Unrestricted Apex scores 62% and x1.05.

| Forbidden | Wins | Money | Reading |
|---|---|---|---|
| Theatre | 0% | x0.66 | compulsory |
| Tower | 0% | x0.68 | compulsory |
| Café | 13% | x0.88 | useful early, then converted |
| Homes | 28% | x0.93 | useful early, and as filler |
| Market | 32% | x0.93 | useful bridge |
| Hotel | 38% | x0.95 | helpful |
| Depot | 62% | x1.05 | never chosen, see issue 3 |
| Kiosk | 63% | x1.05 | no value after the first |
| Workshop | 67% | x1.06 | no value |

**Why.** `engine.ts:10`, `TILT`, with the neighbour bonuses in `neighbours()`. By construction, the same money put into any type gives roughly the same output before `TILT`, neighbours and crowd are applied. So those three decide everything once money is plentiful. A Tower needs no walkers at all (`NEED` is 0) and gains up to x1.8 from varied neighbours. A Theatre has a high tilt and also gains from variety. A Workshop has a tilt of 0.9, no bonus of its own, makes trouble, and spoils Homes. This reading of the cause is our inference; the results above are measured.

**What we tried.** After each rule change we re-tuned the best style and the two abstaining styles, then played 60 maps.

| Trial rule | No-Tower v best | No-Theatre v best |
|---|---|---|
| Shipped | 0% | 0% |
| Tower 0.75, Theatre 1.05, Market 1.7, Café 1.4 | 3% | 7% |
| Same-type neighbour penalty 0.35 instead of 0.15 | 2% | 2% |
| Crowd need grows half as fast with level | 0% | 0% |
| **Tower 0.55, Theatre 0.9, Market 1.8, Café 1.6, Workshop 1.3** | **43%** | **75%** |

**Suggested smallest fix.** Start from the last row: five numbers in `TILT`. Under it, Markets, Workshops, Towers and Hotels all earn real shares.

**Side effects.** The last row is a direction, not a finished balance. The style without Theatres beat the "best" one there, so Theatres are now probably too weak and Markets (40-52% of income) may become the new favourite. It needs longer tuning. More Workshops and Markets also means more trouble. All existing champions would need retraining.

## 2. Takeovers usually hurt the buyer

**What happens.** The boldest move in the game is one a strong player should skip.

**Evidence.** The same style on both sides, one buying at full appetite, the other never. 150 maps a row.

| Style | Rule | Buyer wins | Money | Bought per match |
|---|---|---|---|---|
| Raider | shipped | 37% | x0.960 | 6.1 |
| Raider | price x1, victim gets half | 48% | x0.981 | 6.1 |
| Raider | price x0.5, victim gets all | 48% | x0.988 | 6.2 |
| Early champion | shipped | 34% | x0.962 | 4.4 |
| Early champion | price x1, victim gets half | 44% | x0.971 | 4.4 |
| Early champion | price x0.5, victim gets all | 50% | x0.979 | 4.3 |

On the core the Raider pair gave 26.5 of 60, x0.974 **(core)**: the same direction, though too few matches to prove it alone. It is not true of every style: for the Builder, buying was roughly neutral (28 of 50, x1.004).

Top styles leave almost nothing to buy: Apex against itself saw 0.08 purchases a match, and turning its takeover number from -1 to +1 changed nothing (25.5 of 50 **(core)**).

**Why.** `engine.ts:194`, `takePrice` is 1.5 times everything invested, and `engine.ts:439` hands all of it to the rival. The buyer pays 50% over cost for a troubled or unvisited building; the victim swaps a neglected one for cash and reinvests it. The till is also emptied.

**Suggested smallest fix.** Pay the victim half (`+ pay1 * 0.5` and `+ pay0 * 0.5` on line 439) and set the multiplier on line 194 to 1.

**Side effects.** This only brings buying close to neutral. To make it attractive the building also needs to be worth more to the new owner, for example arriving calmed. Going far the other way would make neglect ruinous and give the leader another way to pull ahead, so move in small steps.

## 3. Depots are worth building, but the planner does not see it

**What happens.** Across the 3,150-match table the average number of Depots built was 0.0. Turn the Depot number up to its limit and the planner builds about one, and wins.

**Evidence.** Apex with Depot taste +1 against Apex: 69% of 150 maps, x1.045; and 37 of 50, x1.046 **(core)**. Income lost to full tills fell from 19.9% to 17.0%. When we switched off the extra till space but left the rest, the gain vanished (46% of 80, x0.994), so the gain comes from storage. The number does nothing at all between -1 and +0.5 for Apex.

**Why.** `engine.ts:222` values a Depot at 5% of nearby income. At the maximum taste that is multiplied by four, to 20%.

**Suggested smallest fix.** Change `near * 0.05` to about `near * 0.2`.

**Side effects.** Depots become common and full tills rarer. They also calm neighbours, so trouble drops a little further. The Depot number would then need its upper half checked, because +1 may overbuild.

## 4. After day 30 the leader is safe

**What happens.** Between equals the first two weeks decide little. From about day 30 a modest lead is close to final, with half the match left.

**Evidence.** How often the mogul with more money collected went on to win:

| Day | All 15 styles (3,150) | Seven top styles (840) | Correlation of lead with final margin, top styles |
|---|---|---|---|
| 10 | 74% | 61% | 0.33 |
| 20 | 84% | 73% | 0.63 |
| 30 | 89% | 80% | 0.78 |
| 40 | 93% | 85% | 0.89 |
| 50 | 96% | 92% | 0.97 |

How often the trailing top style came back:

| Leader ahead by | From day 20 | From day 30 | From day 40 |
|---|---|---|---|
| under 10% | 41% | 34% | 30% |
| 10-25% | 25% | 16% | 2% |
| 25-50% | 8% (of 159) | 0% (of 156) | 0% (of 120) |
| over 50% | 0% (of 34) | 0% (of 23) | 0% (of 9) |

Top matches are close (median final margin 9%) and the lead changes hands 2.4 times on average. So the problem is not that leads are large, but that small ones stick.

**Why.** Growth slows sharply. Median money collected by both sides grew almost tenfold from day 10 to 20 but only about 1.5 times from day 50 to 60. Score is the running total (`duel.ts:25`), so late income cannot outweigh it. The brakes on the leader are weak: land gets dearer with size (`engine.ts:24`), and takeovers, the natural catch-up tool, do not pay (issue 2).

**Suggested smallest fix.** Fix takeovers first and measure again. If more is needed, a visible late event with something at stake, such as a festival that moves between districts from day 35, would suit the city better than a hidden handicap. The engine already has festivals.

**Side effects.** Anything that helps the trailing mogul makes early play matter less. Keep it small: 61% for the day-10 leader is a good number.

## 5. Several of the 16 numbers are switches, and one is dead

**Evidence.** Each number moved alone from Apex, against three strong styles, 60 matches a cell. Win rate:

| Number | -1 | -0.5 | 0 | +0.5 | +1 | Reading |
|---|---|---|---|---|---|---|
| Kiosk | 62 | 42 | 3 | 0 | 0 | best at the floor |
| Homes | 67 | 55 | 57 | 10 | 3 | low |
| Café | 47 | 63 | 28 | 5 | 0 | low, real choice |
| Workshop | 65 | 50 | 17 | 10 | 3 | best at the floor |
| Market | 32 | 33 | 60 | 3 | 0 | real choice |
| Theatre | 0 | 0 | 10 | 58 | 10 | real choice, sharp |
| Depot | 62 | 62 | 62 | 62 | 77 | dead until +0.5 or more |
| Hotel | 38 | 42 | 40 | 62 | 63 | high |
| Tower | 0 | 0 | 0 | 15 | 68 | best at the ceiling |
| Build new | 62 | 55 | 12 | 3 | 0 | best at the floor |
| Reserve | 62 | 55 | 52 | 57 | 28 | nearly flat, then harmful |
| Patience | 0 | 30 | 68 | 18 | 2 | **real choice, matters a lot** |
| Beside my plots | 2 | 23 | 65 | 53 | 40 | real choice |
| Beside the rival | 57 | 57 | 67 | 60 | 70 | no measurable effect |
| Calm early | 30 | 30 | 30 | 62 | 62 | an on/off switch |
| Takeovers | 62 | 62 | 63 | 65 | 65 | no measurable effect here |

**Why.**
- *Calm early* is only tested for being above 0 (`engine.ts:374`).
- *Reserve* has no reward: apart from the small price of calming, nothing punishes an empty purse, so keeping cash only delays growth.
- *Tower*, *Kiosk*, *Workshop* and *Build new* sit at their limits because of issue 1.

**Suggested smallest fix.** Let the calm number set the threshold itself, for example calm at `20 - 10a`, limited to 5-30. Give the reserve a reason to exist, such as a sudden bill or a one-day bargain that needs cash.

**Side effects.** Both change every existing bot's behaviour. A bargain rewards hoarding, so keep it small or the hoarder becomes the new best style.

## 6. Renovation is free, and strong play leans on it

**What happens.** A renovation costs no cash. It turns a plot into another type at a level worth 70% of what was put in. The planner is offered one every three days and takes most of them.

**Evidence.** 15.9 renovations a match, of a possible 20 or so, on 12.2 different plots **(core, 30 matches)**. Commonest: Theatre to Tower 3.0 a match, Café to Homes 2.4, Homes to Hotel 1.5. Without renovating, Apex wins 20% instead of 62% against the three strong styles.

**It is not a money loop.** Each step loses 30% of the invested value, and plots returned to an earlier type only 0.03 times a match.

**One oddity.** The price of land counts as investment (`engine.ts:267`), so renovation turns 70% of it into building levels. Land was 52% of the money spent opening plots **(core)**. It looks like an exploit but made no measurable difference: with land excluded, never renovating was just as costly (x0.816 against x0.817, 60 maps each).

**Why.** `engine.ts:280` and `engine.ts:294`: the only cost is the 0.7.

**Suggested smallest fix.** If stepping stones are intended, change nothing and tell the player clearly. If not, charge cash, for example 10% of the plot's invested value.

**Side effects.** A charge slows the middle of the match and makes early types more permanent, which would raise the value of placing them well. It may also strengthen Towers bought directly.

---

## Early district wins: not a problem

- **How often.** 137 of 3,150 matches (4.3%). Between styles that are close in strength, 3 of 630 (0.5%). Between top styles, 1 of 840.
- **How early.** Day 15, the first day allowed, is the earliest.
- **Do they steal matches?** We replayed all 137 without the rule. The same side won on day 60 in 133 of them.
- **Can they be forced?** We tuned a district rusher for this alone. Early wins: 0 of 60 against Apex, 2 of 60 against a middling style, 20 of 60 against Steady. It won only 3 of 60 matches against Apex in total.
- **Can they be stopped?** Yes: the defender only has to lead two districts, and Apex was never caught this way.

Our judgement: this is a mercy rule. It is useful, but no one will plan around it. If you want it to be a real second path to victory, it needs to be easier, not harder. If the day-15 endings feel abrupt, asking for 5 days instead of 3 kept 101 of the 137, and starting at day 25 kept 96.

## Luck of the map

- Across all fifteen styles, the map explains about 17% of the difference in final margin and style about 83%. Skill rules.
- Among the seven top styles it is the reverse, about 96% map, because those styles are nearly the same.
- The map is the same for both sides, and swapping seats swaps the result, so this is never an unfair start. It means "this city suited his style". Judge close opponents over many maps, not one.

## Money loops we looked for

| Idea | Verdict |
|---|---|
| Renovate back and forth | No. Loses 30% each time |
| Sell neglected plots to the rival at 1.5x | Real, but small, and the rival must agree by buying. Never buying ends it |
| Pile up tills | No. Tills cap at two minutes; 20-25% of income is lost to full tills in normal play |
| Endless patience, or none | No. Both ends lose badly: 0% and 2% |
| Let trouble burn | No. Never calming costs a third of the money (x0.66), 0 of 60 |

## What is healthy

- **Changing style pays.** A plan in three phases (to day 15, to day 38, to the end) beat Apex in 121 of 150 matches, x1.093, and 49 of 60, x1.097 **(core)**. So the best fixed style we have can be beaten by one that changes. The plan was tuned against Apex alone, and we did not look for a fixed style that beats the plan.
- **Skill shows.** Apex beat Steady 50 of 50 with twice the money, and the early champion 47 of 50 **(core)**.
- **Patience, clustering and the mix of Theatres and Markets are real decisions**, with a best value in the middle and a cost on both sides.
- **Trouble matters.** It must be managed. It is just managed by one obvious setting.
- **The opening is open.** Between top styles the day-10 leader wins only 61%.
- **The seats are fair**, and contested plots are rare enough not to frustrate (under one a match).

## Repeating this

Everything is in `rival/league/test/balance/`. `patch.py` makes the adjustable engine and `check.ts` compares it with the core. `table.ts` and `anal.py` give the ladder, timing and comebacks; `sweep.ts` the numbers and types; `rules.ts`, `fixes.ts`, `fixes2.ts` and `fixes3.ts` the rule trials; `rush.ts` the early wins; `corecheck.ts` and `core2.ts` the repeats on the real core. The raw match table is not kept; `table.ts` rebuilds it in under a minute, and `fixes.ts` and `anal.py` need it. Tuning uses fresh random maps, so exact figures will move a little.
