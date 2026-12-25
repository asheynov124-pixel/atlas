# Pacing of the long game

Every number here comes from `core/sim/pace.ts`: simulated players on the real rules, five seeds each.
Times are real days since the first launch. Nobody human has played these numbers yet.

    node sim/pace.ts habits [days] [seeds] [habit]          when each era turns, by habit
    node sim/pace.ts styles [habit] [days] [seeds] [a,b]    the same by way of playing
    node sim/pace.ts first [seeds]                          the first hour, minute by minute
    node sim/pace.ts layout [seeds]                         does the best place to build really move?
    node sim/pace.ts events [seeds]                         what each answer is worth
    node sim/pace.ts one <habit> <style> <seed> [days]      one career in full

Habits: **eager** two hours on day 1, then five sessions a day; **commuter** 3 x 8 min a day; **evening** one 30 min
session; **idler** 2 min twice a day. The players save for the best purchase they can reach within their patience, follow
unlocks, place by the same preview the screen shows, draw loops and rails, set cards, build the night floor, answer
questions, buy what the rival sells, and turn the era when it opens.

## By habit

Target: era 2 on the evening of day 1 (eager) or day 2; era 3 about day 3-4; era 4 about day 7-8;
finale day 9-14 eager, 14-18 evening, by about 18 for a commuter.

### Before (old rules, same new players)

| player | seed | era 2 | era 3 | era 4 | finale | rivals beaten | he leads | longest | fires you/him |
|---|---|---|---|---|---|---|---|---|---|
| eager | 1 | 0.1 | 1.0 | 6.0 | 6.0 | 41 | 20% | 0.0 d | 162/796 |
| eager | 2 | 0.1 | 1.0 | 7.0 | 7.0 | 45 | 31% | 0.0 d | 714/773 |
| eager | 3 | 0.1 | 1.0 | 5.4 | 5.4 | 86 | 17% | 0.0 d | 180/575 |
| eager | 4 | 0.4 | 1.0 | 5.0 | 5.0 | 26 | 4% | 0.0 d | 382/1142 |
| eager | 5 | 0.1 | 1.0 | 6.0 | 6.0 | 36 | 29% | 0.1 d | 116/629 |
| **eager** | median | **0.1** | **1.0** | **6.0** | **6.0** | | 20% | 0.1 d | |
| commuter | 1 | 0.4 | 1.4 | 7.0 | 7.0 | 39 | 31% | 0.0 d | 382/323 |
| commuter | 2 | 0.4 | 1.2 | 6.0 | 6.0 | 53 | 9% | 0.0 d | 83/2074 |
| commuter | 3 | 1.0 | 3.0 | 8.4 | 12.0 | 1 | 4% | 0.0 d | 430/830 |
| commuter | 4 | 0.4 | 1.4 | 7.0 | 7.0 | 20 | 16% | 0.0 d | 305/356 |
| commuter | 5 | 0.4 | 1.4 | 6.4 | 6.4 | 45 | 24% | 0.1 d | 191/519 |
| **commuter** | median | **0.4** | **1.4** | **7.0** | **7.0** | | 17% | 0.1 d | |
| evening | 1 | 1.0 | 2.0 | 5.0 | 5.0 | 38 | 7% | 0.0 d | 60/769 |
| evening | 2 | 1.0 | 2.0 | 5.0 | 5.0 | 38 | 2% | 0.1 d | 95/925 |
| evening | 3 | 1.0 | 2.0 | 5.0 | 5.0 | 20 | 8% | 0.1 d | 493/276 |
| evening | 4 | 1.0 | 2.0 | 5.0 | 5.0 | 33 | 1% | 0.0 d | 198/492 |
| evening | 5 | 1.0 | 2.0 | 4.0 | 4.0 | 39 | 0% | 0.0 d | 42/589 |
| **evening** | median | **1.0** | **2.0** | **5.0** | **5.0** | | 4% | 0.1 d | |
| idler | 1 | 1.5 | 3.0 | 6.0 | 6.0 | 18 | 25% | 1.1 d | 25/687 |
| idler | 2 | 1.0 | 2.0 | 6.0 | 6.0 | 49 | 19% | 0.3 d | 86/525 |
| idler | 3 | 1.0 | 3.0 | 12.0 | 16.8 | 0 | 16% | 0.4 d | 162/938 |
| idler | 4 | 1.5 | 2.5 | 6.5 | 6.5 | 25 | 29% | 1.0 d | 153/766 |
| idler | 5 | 1.5 | 2.5 | 6.0 | 6.0 | 52 | 37% | 1.0 d | 16/777 |
| **idler** | median | **1.5** | **2.5** | **6.0** | **6.0** | | 25% | 1.1 d | |

In 18 of 20 careers the finale opened the moment era 4 began and 18 to 86 rivals fell within a week. In the other two (commuter 3, idler 3)
one rival or none ever fell and the player had to outgrow the city instead.

### After

| player | seed | era 2 | era 3 | era 4 | finale | rivals beaten | he leads | longest | fires you/him |
|---|---|---|---|---|---|---|---|---|---|
| eager | 1 | 0.4 | 3.0 | 7.0 | 12.2 | 7 | 18% | 0.3 d | 318/272 |
| eager | 2 | 0.4 | 2.5 | 7.0 | 13.0 | 7 | 17% | 0.3 d | 348/305 |
| eager | 3 | 0.4 | 3.0 | 6.5 | 11.4 | 8 | 13% | 0.3 d | 404/489 |
| eager | 4 | 0.3 | 3.0 | 7.4 | 13.3 | 7 | 14% | 0.3 d | 334/273 |
| eager | 5 | 0.4 | 3.0 | 7.1 | 12.5 | 8 | 17% | 0.3 d | 269/401 |
| **eager** | median | **0.4** | **3.0** | **7.0** | **12.5** | | 16% | 0.3 d | |
| commuter | 1 | 1.0 | 3.2 | 8.0 | 13.0 | 7 | 17% | 0.4 d | 365/298 |
| commuter | 2 | 1.0 | 3.0 | 7.0 | 11.3 | 8 | 12% | 0.4 d | 474/595 |
| commuter | 3 | 1.0 | 3.0 | 7.2 | 12.5 | 9 | 34% | 0.4 d | 538/588 |
| commuter | 4 | 1.0 | 3.0 | 6.4 | 11.1 | 8 | 14% | 0.4 d | 230/312 |
| commuter | 5 | 1.0 | 3.2 | 7.2 | 12.2 | 9 | 32% | 0.4 d | 434/386 |
| **commuter** | median | **1.0** | **3.0** | **7.2** | **12.2** | | 22% | 0.4 d | |
| evening | 1 | 1.0 | 4.0 | 9.0 | 14.3 | 7 | 27% | 0.8 d | 288/309 |
| evening | 2 | 1.0 | 4.0 | 8.0 | 13.2 | 8 | 29% | 0.5 d | 372/401 |
| evening | 3 | 1.0 | 4.0 | 9.0 | 14.0 | 9 | 26% | 0.5 d | 462/812 |
| evening | 4 | 1.0 | 4.0 | 8.0 | 12.8 | 7 | 23% | 0.4 d | 204/338 |
| evening | 5 | 1.0 | 4.0 | 9.0 | 14.4 | 12 | 32% | 0.8 d | 310/504 |
| **evening** | median | **1.0** | **4.0** | **9.0** | **14.0** | | 27% | 0.8 d | |
| idler | 1 | 1.5 | 3.5 | 8.5 | 14.5 | 8 | 48% | 0.4 d | 217/404 |
| idler | 2 | 1.5 | 4.0 | 9.0 | 15.3 | 11 | 47% | 0.4 d | 80/528 |
| idler | 3 | 1.0 | 4.0 | 10.0 | 16.9 | 10 | 47% | 0.4 d | 118/456 |
| idler | 4 | 1.0 | 4.5 | 10.5 | 17.5 | 10 | 46% | 0.4 d | 412/583 |
| idler | 5 | 1.5 | 4.0 | 9.0 | 15.0 | 9 | 43% | 0.5 d | 231/637 |
| **idler** | median | **1.5** | **4.0** | **9.0** | **15.3** | | 47% | 0.5 d | |

## By way of playing (evening player, 28 days, medians of five seeds)

| style | era 2 | era 3 | era 4 | finale | he leads | longest |
|---|---|---|---|---|---|---|
| mixed | 1.0 | 4.0 | 9.0 | 14.0 | 27% | 0.8 d |
| sprawl (many small places) | 1.0 | 4.0 | 9.0 | 14.3 | 28% | 0.8 d |
| takeover hunter | 1.0 | 4.0 | 9.0 | 14.6 | 31% | 0.8 d |
| towers | 1.0 | 4.0 | 11.0 | 18.0 | 57% | 1.6 d |
| tall (few big places) | 1.0 | 5.0 | 12.0 | 19.1 | 51% | 0.8 d |
| magpie (buys the first thing it can afford) | 2.0 | 5.0 | 12.0 | 19.6 | 64% | 2.0 d |
| shops only | 2.0 | 6.0 | 13.0 | 21.9 | 69% | 1.7 d |
| homes and cafes | 1.0 | 6.0 | 13.0 | 22.5 | 71% | 2.4 d |
| tapper (draws no routes) | 2.0 | 7.0 | 14.0 | 22.8 | 67% | 0.9 d |

## The first hour (mixed, never leaves)

Before:

| seed | bought in 30 s | nothing worth buying (0-3 / 3-10 / 10-60 min) | longest pause between purchases (same spans) | longest without news, first 10 min |
|---|---|---|---|---|
| 1 | 3 | 4/2/5 | 24 / 92 / 70 | 122 |
| 2 | 4 | 4/2/5 | 24 / 87 / 90 | 128 |
| 3 | 4 | 4/2/5 | 20 / 89 / 90 | 190 |
| 4 | 4 | 4/0/5 | 30 / 87 / 90 | 120 |
| 5 | 3 | 4/0/0 | 26 / 66 / 90 | 118 |

After:

| seed | bought in 30 s | nothing worth buying (0-3 / 3-10 / 10-60 min) | longest pause between purchases (same spans) | longest without news, first 10 min |
|---|---|---|---|---|
| 1 | 5 | 2/2/0 | 24 / 34 / 90 | 58 |
| 2 | 5 | 2/0/5 | 18 / 34 / 90 | 70 |
| 3 | 6 | 2/2/5 | 18 / 38 / 90 | 70 |
| 4 | 4 | 4/0/0 | 18 / 38 / 90 | 70 |
| 5 | 4 | 4/2/5 | 24 / 36 / 90 | 70 |

"Nothing worth buying" is the target measure (20 / 45 / 180 s); the old rules met it too. What changed is the news and the long pauses. The pause column is a player choosing to save although
something was affordable. The target of 75 s without news holds on 11 of 12 seeds checked; the twelfth has 76 s.

## Do night and procession change where to build?

Value of a fresh shop on every plot of a five-day-old city, eight seeds:

| change | best 12 plots that stay the same | plots whose best kind of shop changes | loss if you keep the old layout |
|---|---|---|---|
| day to night | 57% | 13% | 6% |
| day to procession | 56% | 13% | 5% |
| one procession to the next | 40% | 9% | 14% |
| day to festival | 69% | 3% | 2% |

Before the two river rows became the busy ones after dark, day to night was 75% and 2% (five seeds). The procession already moved the best
plots that much, but every eight minutes, too fast to build for; it now stays six hours and is announced (`crowdNext`).

## What the questions are worth

Minutes of ordinary income won or lost over the time given, nobody playing, six seeds, median (range):

| question | over | answer 0 | answer 1 |
|---|---|---|---|
| festival (host it / take the fee) | 8 h | 12 (-11..23) | 9 (6..10) |
| roadworks (your street / pay, his street) | 8 h | -4 (-12..-2) | -4 (-7..4) |
| walkout (let them / pay) | 8 h | -9 (-18..-2) | -3 (-4..-2) |
| estate offer (pass / buy his place) | 24 h | 0 | 5 (-18..24) |
| vault (empty it / open it) | 72 h | 126 (97..142) | 117 (61..169) |
| flood (let it come / sandbags) | 24 h | -47 (-75..-16) | -5 |

## What was fixed

1. **Players.** The old autopilot bought whatever it could; its tables said little about people.
2. **The rival.** He has a lease and a bank. While the lease runs the bank lends until he is a match for you and he cannot be
   driven out. Afterwards the bank takes a growing share of his tills, he sells places one at a time, and he falls when you hold
   five districts, or his income is under 0.3 of yours, for three days. Each place you take shortens the lease.
3. **Fires.** Any number of unruly neighbours add one point of trouble a day, not two each; a place visited within a day never burns;
   a burnt place starts calm; far from anyone's eye trouble grows by one a day at most.
4. **Stalls.** New gates; people move in with each era; the owner's eye rewards coming back; the bar comes down when an era drags on.
5. **Free money.** Renovating the night floor could spend what had gone into the day floor. Closed.
6. **Events for ever.** A festival, roadworks or flood running when the era turned would never have ended. They end now.
7. **Chatter.** Lines such as `he-bids` came up hundreds of times. They have rests now.

## What an adversary found

Player commands only, scripts instead of patience. The medians above moved by at most 0.2 days (commuter, finale 12.4), except the
tapper, who is now faster: 6.0 / 13.0 / 21.7.

Closed, each with a test in `core/test/solo.test.ts`:

- **The empty first return.** Leaving after 30 or 60 seconds brought "0 taken" and 390,000 to 770,000 lost after eight hours. Until a runner
  has walked, a neighbour now empties the tills every two minutes while you are out (`MINDED`), and after two hours the first runner sets out by himself
  as before. Two seeds: leaving at 0.5 min brings 11-17 million, at 1 min 12-42, at 2 min 112-136, at 4 min 300-370, at 10 min 1,200-2,100.
- **Loops left empty** earned nothing for ever. After two hours without a word the first runner now finds his own way.
- **Turning into era 4 after dark** swapped the day and night floors for good. Cities that already did it keep their floors as they are.
- **Free sandbags.** Prices of questions followed the floor now open: nothing at all on the first, empty night. They follow the whole day now.
- **An estate already yours** could still be paid for, at twice its cost. Refused now, like a walkout at a place no longer yours.
- **Small change.** Spending the last penny could leave -0.000000000000004; a free lot built on by a runner stayed on offer.

Tried, and not worth it: turning late for a bigger name (waiting for 10x saves an evening player two days, 11.9 against 14.0; for 100x costs
three or four); turning every place into a Tower just before the turn (two days slower); a clicker that buys on sight day and night (14.7 against 13.8
for a planner with half an hour a day; the planner's own bot, awake day and night, needs 7-9). A city cut down to its home district with no money and
everything on strike reaches the finale from every era (5 to 22 days). 12,000 random commands: nothing negative or infinite, time in pieces equal to time in one piece.

Left open:

- **Bait.** He pays 1.5 times what you put in, and in era 3 he may hold a day of your income. A script that builds what he will buy sold him
  0 to 3 places in eight hours, 14 in one first-era city; cash ended between a third above and a tenth below plain tapping.
- **Redrawing a rail line** still costs 300 s of the floor now open, so it is free on the first empty night. The screen works the price out by itself; change both together.
- **Thirty days away** take 1.1 to 1.9 s of computing (2.5 s with the machine busy; no slower than before), nearly all in the frozen engine. The app does it in slices.
- **Saves** stay near 45-57 KB; only the list of beaten rivals grows, by about one line a day.

## What is still weak

- **Evening players reach era 4 on day 8-9**, a day later than planned; they can only turn an era once a day.
- **More play buys little.** Commuters (12.2 days) finish level with eager players (12.5), who play several times as long. The likely
  reason is that leases and quiet days between rivals run on the calendar; this was not isolated. Three short visits also beat one long one.
- **Mixed wins by little.** Sprawl and the takeover hunter are within half a day, inside the noise between seeds.
- **One-sided ways take about 1.6 times as long** (22-23 days), and get there partly because the bar comes down.
- **The rival leads a two-minute player nearly half the time**, and one-sided players about 70%. They still beat him.
- **Sandbags are nearly always right** if you can pay; the gardens the flood leaves do not make up for it within a day.
  Paying off a walkout is usually right too. Roadworks hardly matter.
- **The era 4 middle is long**: about five days with one mogul after another and no new rule beyond the moving procession.
- **Not tested here**: sessions with random length, players who stop for days, more than 12 seeds, real people.
