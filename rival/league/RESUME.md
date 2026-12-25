# Where the league stands

**Status: pausing on request.** Do not restart until told to. Times are UTC, December 25.

## What works
- `engine/`: sealed sandbox, chess clock, worker pool, Bradley-Terry ratings with intervals, ranked rounds on secret maps, reports for coaches, replays checked on the real core.
- `fast/`: WebAssembly copy of core 1.0.0, proven identical by hash (`node fast/check.ts 100`), about 4 ms of CPU a match. **If `rival/core` changes, port the change to `city.c`, run `sh fast/build.sh`, and run the check before trusting anything.**
- `train/evolve.ts`: the wild population, resumes from `evolved/state.json`. `train/export.ts` runs a playoff and writes `evolved/feral.js`; `train/ship.ts` writes `../champions/bots.json`.
- `../champions/`: seven evolved rivals (`bots.json`) and Mirror, the boss for now (`mirror.ts`). `train/ship2.ts` rebuilds and measures them.
- `practice/`: the practice season on a small stand-in city (576 games, won by Meridian). History only.

## Half done (see git log for the last saved state)
- Coaches' first bots for the real city: `coaches/<id>/bot.js` and `NOTES.md`, where present. Round one was played at 04:57 (2,160 games): Mirror 2353, Feral 2008, Meridian 1995, Foresight 1954, Hearth 1750, Actuary 1661. Final 1: Mirror is really ahead of all three finalists. Famine and All In had not entered.
- **Round two (05:07, all seven coaches in): no champion.** Actuary 2213, Meridian 2138, Famine 2082, Mirror 2054, Feral 1893, Hearth 1729, Foresight 1694, All In 1689. Final 2: Actuary and Meridian tie; Meridian really beats Mirror, Actuary really beats Famine, the other pairs are ties. No exploiter has played.
- Audits: `test/` (security, ratings, fairness, balance), `engine/final.ts`, `../champions/BALANCE.md`, where present. Engine edits from the security audit may be unfinished: run the tests first.
- The broadcast: engraved design chosen, being ported to the real city in `site/app/`; data compiler `site/compile.ts`; pages for history, family tree, story and the playable duel. It may not build. The two rejected designs were not kept.

## Next five steps
1. `node --test test/*.test.ts` and `node fast/check.ts 100`; repair whatever the pause cut short.
2. Package Actuary and Meridian for the game the way `mirror.ts` was done, so the boss is the strongest bot.
3. Exploiters: agents whose only job is to beat the leader (`node engine/spar.ts mybot.js <leaderId> 100`), then more coaches' rounds from their REPORT.md, with the wild population breeding alongside.
4. A fixed-size final on fresh maps; name a champion only if the lead is real; replace the provisional files in `../champions/`.
5. Finish the site: `node site/compile.ts && node site/app/build.mjs`, watch every replay, open the pull request.

## How to run a season
```
npm install                                             # esbuild, for the site only
node train/evolve.ts --threads 2 --hours 4 &            # wild population; kill -TERM to stop, it saves first
node train/export.ts                                    # its best bot enters as evolved/feral.js
THREADS=3 node engine/season.ts round 60                # everyone plays everyone; records in data/<core>/
```
