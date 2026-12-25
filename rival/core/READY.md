# The city core, version 1.0.0

Two moguls, one city, sixty days. Plain TypeScript, no dependencies; Node 22 runs it directly:
`import * as C from './rival/core/index.ts'`.

```ts
const s = C.createMatch(seed)                 // equal start: one kiosk and 500 each
while (!s.over) C.step(s, [vecA, vecB])       // one day per call, 60 calls; mutates and returns s
C.observe(s, side)                            // Float64Array(184), always from that mogul's own view
C.decodeAction(numbers)                       // 16 numbers, clamped to -1..1; missing or bad ones are 0
C.result(s)                                   // { over, winner: 0|1|-1, day, score:[a,b], share, byDistricts }
C.hashState(s)                                // 16 hex digits
```

About 8-12 ms a match on one busy core. Every action is legal. Swapping seats swaps the result **bit for bit**
(tested), so one bot plays both sides; still play both seats per seed. `s.logOn = false` turns the story log off.

## Winning
Most money **collected** (`s.earn`, not cash) after 60 days, or out-earning the rival in 7 of 8 districts for
3 days running, any time from day 15.

## The city
120 plots, 12 x 10, rows 0-4 and 5-9 split by a river with four bridges. The map looks the same turned half
round: plot `p` for one side is `119-p` for the other, district `d` is `7-d`. Homes are plots 25 and 94.
- **People** live on plots; Homes, Hotels and Theatres send more. Shops within two streets share them,
  **yours and his together**, by size. Every shop you open can starve another.
- **Neighbours**: same type side by side -15%. Cafés and Markets want Workshops, Cafés and Hotels want Theatres,
  Theatres want variety, Towers want tall, different neighbours. Workshops spoil Homes.
- **Levels** cost x1.12 each; output doubles every ten.
- **Tills** hold two minutes of income (six near a Depot), then stop. Runners walk loops of up to ten stops,
  empty tills and upgrade or calm where they stand. One runner, plus one per eight plots, at most five.
- **Trouble** 0-30 grows at Workshops, Markets and Theatres: -20% at 10, -50% at 20 and it spreads, fire at 30.
- **Takeover**: more of its neighbours are yours than his, and it is troubled or unvisited for a day, and it is
  outside his home district. Costs 1.5x what he put in, paid to him, announced a day ahead.

Types: 0 Kiosk, 1 Homes, 2 Café, 3 Workshop, 4 Market, 5 Theatre, 6 Depot, 7 Hotel, 8 Tower.

## Action: 16 numbers in -1..1, a style of management for the day
A shared planner makes three hand moves a day, lays the runners' loops, and renovates; the numbers steer it.

|i|meaning|
|---|---|
|0-8|taste for each type: build score x 4^a, upgrade score x 2^a|
|9|build new rather than upgrade: x 3^a|
|10|reserve: hand moves spend at most 1 - 0.2(a+1) of cash|
|11|patience: runners upgrade only when cash is over 10^(a+1.5) times the price|
|12|build beside my own plots: x (1 + 0.2 a) per neighbour|
|13|build beside the rival's plots: same|
|14|above 0: runners calm trouble at 10, otherwise at 20|
|15|takeovers: none at or below -0.5, else spend up to 0.5 + 0.5a of cash|

All zeros is a sensible, balanced mogul (`C.steady`); start evolution there.

## Observation: 184 numbers, roughly 0..1
`lg(x) = ln(1+x)/20` for money. Districts come in your own order (yours first by position, not by strength).
- `d*20 + 0..7`, mine in district d: plots/15, lg income, lg invested, walkers won/100, people sent/100,
  mean trouble/30, plots unvisited a day/15, plots the other could take/15. `+8..15`: the same for the rival.
- `d*20 + 16..19`: empty plots/15, residents/45, walkers nobody wins/100, distance from my home/15.
- `160` day/60; `161,162` lg cash mine, his; `163,164` lg income; `165,166` lg collected; `167,168` plots/60;
  `169,170` districts led/8; `171,172` open bid; `173` my takeover is cooling down; `174-182` my share of
  investment per type; `183` my share of all money collected.

Fair: both see the same public city. The rival's standing orders are never shown.

## Telling the story
`s.log` holds `{day, kind, side, p, type, amount}`: 0 built, 1 grew a tier, 2 takeover, 3 fire, 4 renovated,
5 bid announced, 6 contested plot locked, 8 result.

## Bots
`steady` (zeros), `reader` (uses the observation, beats steady), `showman` (theatres, lets them burn), `miser`
(hoards), `random(seed)`. Matches between single-type specialists and `steady` go to `steady`.

## What the game needs back
In `rival/champions/`: for each bot a name, a one-line style, and either a fixed 16-vector or a small network
from observation to action as JSON plus a dependency-free `act(obs) -> number[16]`. In the long game bots are
also asked once a game day, with day/60 allowed to pass 1, much larger sums, and more than one map rule changed,
so please clamp inputs.

The long solo game (`createGame`) is being added beside this in `solo.ts`; it does not change duel rules.
