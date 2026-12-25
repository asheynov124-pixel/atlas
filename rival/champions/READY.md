# Seven rival moguls, ready to use, provisional

Fits **city core 1.0.0** (`rival/core/READY.md`). If the core's duel rules change, these must be bred again.

```ts
import data from './bots.json'
import { makeBot } from './bots.ts'
const rivals = data.bots.map(makeBot)                 // weakest first, the last one is the boss
const action = rivals[6].act(observe(state, side))    // once a day; 16 numbers in -1..1
```
No dependencies, no memory, only + - * / and comparisons, so it plays the same in Node and Safari. Inputs are clamped, so the
long game may pass anything. `node rival/champions/check.ts` plays them all on the real core.

| step | name | what it measurably does | average win rate against the rest |
|---|---|---|---|
| 1 | Dawn | cafés and workshops, tidy streets, does not raid | 26% |
| 2 | Footlights | theatres above everything | 32% |
| 3 | Stallholder | most kiosks, linked by depots | 39% |
| 4 | The Good Neighbour | homes and towers, does not raid | 63% |
| 5 | Grand Hotel | hotels and towers, spends every coin, does not raid | 72% |
| 6 | Magpie | the raider: about two takeovers a match against a balanced mogul | 78% |
| 7 | **Feral** | depots to hold the tills, theatres and towers to fill them | 88% |

Measured over 100 fresh maps per pairing, so any single win rate can be off by up to about 10 points. Feral beat each of the other six.
All seven beat the core's own `steady` in at least 95% of 100 maps.

## Honestly
- **This is not the finished league.** All seven were bred from random noise by self-play in under three minutes of training
  (about 90,000 matches). The coached bots, the exploiters and the final have not been played. Feral is the best bot so far, not a proven champion.
- Nobody has yet tried hard to beat Feral. There may be an easy way.
- Feral over Magpie (64%) and over Grand Hotel (75%) are the close ones.
- Never tested in the long solo game, only in sixty-day duels. There, treat them as characters and check how they behave.
- Never played against a person.
