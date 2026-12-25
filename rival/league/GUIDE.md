# The Rival League: rulebook for bot authors

Work from `rival/league/`. Node runs the TypeScript files directly. Four cores are shared by everyone: keep `THREADS=1`, keep any single sweep under about 3 minutes.

## A bot
One plain JavaScript file with no imports. It must define `createBot(info)`:

```js
function createBot(info) {            // info = { seed, obsSize, actionSize }
  // per-match memory lives here
  return { act(obs) { return [op, lot, type, amount]; } };   // obs is a fresh plain array of numbers
}
```
- A new bot object is made for every match. Nothing survives from one match to the next.
- Not available: Date, Math.random, Promise/async, network, files, eval. `Math.sin/exp/log/pow/...` throw because browsers disagree on them; `Math.floor/sqrt/min/max/abs/...` are fine and `DMath.exp/log/tanh/pow` are exact everywhere. For randomness write a small generator from `info.seed`.
- Chess clock: 2 ms of CPU per decision on average over the match (plus 150 ms grace), about 390 ms per match. You may spend it unevenly. Running out loses the match. Stay under half of it.
- A throw counts as doing nothing that day. The words import, require, process, globalThis, async, await, caller, callee and `.constructor` are refused anywhere in the file, comments and strings included.
- Big tables of tuned numbers inside the file are fine (under 1.5 MB).

## Test bench
```
node engine/arena-cli.ts mybot.js other.js 60        # win rate on 60 fresh seeds, both sides, with a 95% interval
node engine/arena-cli.ts gauntlet mybot.js 40        # against bots/public
node engine/arena-cli.ts watch mybot.js other.js 123 # day-by-day account of one match
```
For heavy offline tuning import `engine/sandbox.ts` and `engine/match.ts` (`play(botA, botB, seed)`), or call the arena directly.
Ranked rounds use secret seeds drawn after entries close, both sides of every seed. Do not tune to seeds, only to the rules.

## The rules
Read `engine/core.ts` to see which core is in play, then its source: the rules are public. The stand-in is `arena/index.ts` (observation layout is commented above `observe`; `decodeAction` shows how your numbers become an order). Lots are numbered in YOUR frame: side B sees the city turned 180 degrees, so a bot never needs to know its side.

## Honour code
- Work only in your own folder. Do not open other coaches' folders, `versions/`, `evolved/` or `exploiters/`. You learn about rivals from your REPORT.md and your replays, as a real coach would.
- Found a hole in the league or a broken rule in the economy? Do not use it silently: write it in your NOTES.md under "HOLES" so it gets fixed.
