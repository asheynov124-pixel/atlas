# The Rival League: rulebook for bot authors

Work from `rival/league/`. Node runs the TypeScript files directly. Four cores are shared by everyone: keep `THREADS=1`, keep any single sweep under about 3 minutes.

## A bot
One plain JavaScript file with no imports. It must define `createBot(info)`:

```js
function createBot(info) {            // info = { seed, obsSize, actionSize }
  // per-match memory lives here
  return { act(obs) { return [/* 16 numbers in -1..1 */]; } };   // obs is a fresh plain array of 184 numbers, once a day, 60 days
}
```
- A new bot object is made for every match. Nothing survives from one match to the next.
- Not available: Date, Math.random, Promise/async, network, files, eval. `Math.sin/exp/log/pow/...` throw because browsers disagree on them; `Math.floor/sqrt/min/max/abs/...` are fine and `DMath.exp/log/tanh/pow` are exact everywhere. For randomness write a small generator from `info.seed`.
- Chess clock: 1 ms of CPU per day on average over the match (plus 100 ms grace), 160 ms per match. You may spend it unevenly. Running out loses the match. Stay under half of it.
- A throw counts as doing nothing that day. The words import, require, process, globalThis, async, await, caller, callee and `.constructor` are refused anywhere in the file, comments and strings included.
- Big tables of tuned numbers inside the file are fine (under 1.5 MB).

## Test bench
```
node engine/arena-cli.ts mybot.js other.js 100       # win rate on 100 fresh maps, with a 95% interval
node engine/arena-cli.ts gauntlet mybot.js 60        # against bots/public (steady, reader, dice)
node engine/arena-cli.ts watch mybot.js other.js 123 # day-by-day account of one match, with everyone's orders
```
`fast/lab.ts` is the tuning kit: `load(file)`, `match(A, B, seed)`, `versus(bot, foes, maps)` and `evolve({make, x0, foes, minutes, penalty})`, an evolution strategy over any parameter vector. It runs on `fast/city.wasm`, a copy of the core proven identical by hash (`fast/check.ts`), at about 4 ms of CPU a match.
Seats are proven identical bit for bit, so a map is played from one seat only.
Ranked rounds use secret maps drawn after entries close. Never tune on a fixed set of maps.

## The rules
`../core/READY.md` first, then `../core/engine.ts` and `../core/duel.ts`. Your 16 numbers are a management style for the day; a shared planner carries it out. So the art is: the right style for each phase of the match, for this city, and against this rival. Worth knowing before you start: wealth grows exponentially, so score is decided by growth rate and by when you stop investing (only money COLLECTED counts, so spending never lowers your score); leading 7 of 8 districts for 3 days from day 15 ends the match at once, which is a second way to win and to lose; a neglected or troubled plot can be bought out from under you.

## Honour code
- Work only in your own folder. Do not open other coaches' folders, `versions/`, `evolved/`, `practice/` or `exploiters/`. You learn about rivals from your REPORT.md and your replays, as a real coach would.
- Found a hole in the league, or a strategy that breaks the economy? Write it in your NOTES.md under "HOLES" or "BALANCE" with numbers, so it gets fixed or reported to the game studio.
- Helper scripts, logs and parameter dumps stay in your folder's `lab/` subfolder. Leave no process running when you finish.
