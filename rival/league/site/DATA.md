# league.json: what the broadcast is given
```
{ core, generatedAt, totals:{ rankedGames, trainingGames, rounds, versions, minutes },
  champion:{ id, real:boolean, margin, pTop, line },                // real=false means "too close to call": say so on screen
  contenders:[{ id, name, title, kind:'coach'|'evolved'|'exploiter'|'house', creed, elo, lo, hi, games, wins, draws,
     history:[{round, elo, lo, hi, version, note}],
     profile:{ headline, text, traits:[{label, value(0..1), text}], mix:{shop,housing,factory,tower} },
     vs:{ otherId:[rate, lo, hi, pairs] }, signature: matchId, nemesis:id, prey:id }],
  matches:[{ id, title, blurb, tags:[..], round, a, b, seed, winner(0|1|-1), score:[..], reason, turnDay, turnText, days, hash, acts:[[a4,b4]...] }],
  tree:{ nodes:[{ id, parents:[..], gen, island, fit, kind, mix, name? }], champion:id },
  archive:[{ id, name, text, matchId, traits }],
  story:[{ at, round, title, text, matchId? }] }
```
Replays: `start(seed)` then `advance(state, acts[d][0], acts[d][1])` for each day; `view(state)` gives the picture; at the end `hash(state)` must equal `match.hash` (show it as verified, quietly).
Fighting the champion: the bot source is embedded; the page calls its createBot with numbers from `observe(state, 1)`; the person plays side 0.
