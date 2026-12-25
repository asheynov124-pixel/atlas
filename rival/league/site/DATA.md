# league.json: what the broadcast is given
```
{ core, generatedAt, totals:{ rankedGames, trainingGames, rounds, versions, minutes, practiceGames },
  champion:{ id, real:boolean, margin, pTop, line },                // real=false means "too close to call": say so on screen
  contenders:[{ id, name, title, kind:'coach'|'evolved'|'exploiter'|'house', creed, elo, lo, hi, games, wins, draws,
     history:[{round, elo, lo, hi, version, note}],
     profile:{ headline, text, traits:[{label, value(0..1), text}], mix:[9 shares, by building type] },
     vs:{ otherId:[rate, lo, hi, pairs] }, signature: matchId, nemesis:id, prey:id, source: bot code (only for bots the person can fight) }],
  matches:[{ id, title, blurb, tags:[..], round, a, b, seed, winner(0|1|-1), score:[..], reason, turnDay, turnText, days, hash, curve:[[earnedA,earnedB]...per day], acts:[[a16,b16]...] (orders kept at full precision) }],
  tree:{ nodes:[{ id, parents:[..], gen, island, fit, kind, mix, name? }], champion:id },
  archive:[{ id, name, text, matchId, traits }],
  story:[{ at, round, title, text, matchId? }] }
```
Replays: `start(seed)` then `advance(state, acts[d][0], acts[d][1])` for each day (it returns that day's news); `view(state)` is the picture; at the end `hash(state)` must equal `match.hash` (show it as checked, quietly).
Fighting a bot: the page builds it with `createBot({seed, obsSize:184, actionSize:16})` inside a small wrapper that supplies `DMath` (see engine/sandbox.ts), and calls `act(observe(state, 1))` once a day; the person is side 0.
The winner is whoever has COLLECTED most money after 60 days, or leads 7 of 8 districts for 3 days running from day 15.

Built by `node site/compile.ts` from the league's records (`LEAGUE_DATA=<folder>` builds a rehearsal, `LEAGUE_OUT=<file>` writes elsewhere); checked by `node --test test/compile.test.ts`.
Also there, beyond the shape above:
- `rehearsal: true` at the top level: made from test rounds, not the season. Show a small honest note. Absent when the records are real.
- `champion.line` is ready to print. `champion.final` (or null): `{ number, at, maps, ids, winner, duels:[{ id, wins, losses, games, rate, lo, hi }] }`. `real` turns false again if newer bots arrive after the final. `margin` is rating points to the next contender.
- `contenders[].id` is the family; `version` is the one playing now and the one every number describes. `history[]` also has `rank`, `of`; all its ratings are on today's scale, so they compare across rounds. `nemesisText`, `preyText` are ready to print (nemesis is the hardest opponent, even for a bot nobody beats). `profile.mix` is the share of buildings opened. `traits[]` also has `number`, `rank`, `of`; the six labels are the same for everyone. `source` and `signature` can be null.
- `matches[].a`, `b` are families; print `aName`, `bName`, which say so when it was an older version. `winner` is a side. `turnDay` is the last day the winner had collected less than the loser: 0 means never behind, and it can be the last day in a win by districts. Tags in use: comeback, lead changes, photo finish, upset, district win, fire, takeovers, best day, worst day, strangest style, top of the table, bred against taught, signature.
- `tree.nodes[]`: `parents` are always in the list; `skip` = births left out between a node and its first parent; `line` = on the champion's own line; `hall` = hall of fame; `fit` and `mix` can be null. `tree.islands[]` has `id, name, text`; also `hall`, `generations`, `recorded`, `born`, `everyBirth` (false when the champion's line was too long to draw whole). `tree` can be null.
- `archive[]` also has `title`, `mix`; `matchId` is often null (most strays play no ranked games).
- `story[].at` is null when no exact time is on record; the order of the list is the order of the night. `round` 0 is before the season.
- `facts` lists are the sources of the numbers in the text, for the tests. Do not show them.
