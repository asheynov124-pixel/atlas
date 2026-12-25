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
