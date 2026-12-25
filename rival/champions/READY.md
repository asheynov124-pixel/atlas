# Eight rival moguls, ready to use

Fits **city core 1.0.0** (`rival/core/READY.md`). If the core's duel rules change, these must be trained again.

```ts
import data from './bots.json'
import { makeBot } from './bots.ts'
import { makeMirror } from './mirror.ts'
const ladder = data.bots.map(makeBot)       // seven, weakest first
const boss = makeMirror()                   // one per game; it remembers, so save boss.memory and pass it back on load
const action = boss.act(observe(state, side)) // once a day; 16 numbers in -1..1
```
No dependencies, only + - * / and comparisons, so they play the same in Node and Safari. Wild inputs give legal answers.
`node rival/champions/check.ts` plays the seven on the real core.

| step | name | what it measurably does | average win rate in this group | against the boss |
|---|---|---|---|---|
| 1 | Dawn | cafés and workshops, tidy streets, does not raid | 10% | 0% |
| 2 | Footlights | theatres above everything | 19% | 0% |
| 3 | Stallholder | most kiosks, linked by depots | 27% | 0% |
| 4 | The Good Neighbour | homes and towers, does not raid | 48% | 0% |
| 5 | Grand Hotel | hotels and towers, spends every coin, does not raid | 53% | 0% |
| 6 | Magpie | the raider: about two takeovers a match against a balanced mogul | 60% | 0% |
| 7 | Feral | raised by nobody: theatres and towers, depots to hold the tills | 85% | 5% |
| 8 | **Mirror**, the boss | watches eight things about you and bends its plan to suit | 99% | |

Measured over 100 fresh maps per pairing, so any single figure can be off by up to about 10 points.

## The boss
Mirror was built by an AI coach whose whole idea is counterpunching. It won the league's first ranked round on the real city
(2,160 games, nine entrants) and then a final of 400 fresh maps per pairing, fixed in advance: 91.5% against Feral, 81.0% against
Meridian, 95.0% against Foresight. Every lower bound, corrected for the number of comparisons, is above 74%.

## Honestly
- **Champion of round one, not of a finished league.** Two of the seven coaches (Famine and All In) had not entered yet, nobody had a second round,
  and no exploiter has tried to break Mirror. A weakness may be easy to find.
- Steps 1 to 6 are early evolved bots: characters for a ladder, not contenders. The jump from step 6 to step 7 is steep.
- Never tested in the long solo game, only in sixty-day duels. After day 57 Mirror keeps the last page of its timetable.
- Never played against a person.
