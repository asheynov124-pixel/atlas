# CONTRACT: how everything talks to `src/core`

Version 1. The core is pure: no DOM, no `Date`, no `Math.random`. State is plain JSON. Same seed + same inputs = same run.
Numbers and content live in `docs/DESIGN.md`. If this file and the code disagree, the code in `src/core` wins and this file is a bug.

```js
import {
  newRun, step, act, drainEvents, view, serialize, deserialize, fmt,
  WARES, BACKERS, PERKS, PACTS, BOSSES, STOPS, WEATHERS, VESSELS, TIDES, UNLOCKS, LEGS,
  meta,            // namespace: src/core/meta.js (between-run profile)
} from './core/index.js';
```

## 1. Functions

| call | does |
|---|---|
| `newRun({seed, vessel='errand', tide=0, meta=null})` | returns a new state in phase `coin`. `seed` is a string or integer. `meta` is the object from `meta.forRun(profile)`; `null` means everything unlocked (tests, sims). |
| `step(state, ms)` | moves the clock. Any `ms >= 0`; internally ticks at 50 ms and keeps the remainder, so frame rate does not change the run. The clock only matters in `coin` and `stall`; in other phases it is ignored. Mutates state. A single call is capped at 5000 ms (a tab left asleep does not lose you a lamp). |
| `act(state, action)` | performs an action at the present instant. Returns `{ok:true}` or `{ok:false, why}`. `why` is a short plain sentence fit to show. Never throws on bad input. |
| `drainEvents(state)` | returns the events since last call, oldest first, and empties the queue (kept to the newest 600). |
| `view(state)` | a fresh plain object with everything needed to draw a frame. Never mutates. Cheap: call each frame. |
| `serialize(state)` / `deserialize(text)` | string and back. Events are dropped, a bottle in the hand is dropped (no loss). `deserialize` returns `null` if the text is broken or from a newer version; older versions are migrated. |
| `fmt(n, {plain=false, short=false})` | money text. `1,234`, `1.23 million`, `4.50 Tides`. `short` gives `4.50 Td`. `plain` gives `4.50e18`. |

### Fair timing
The run clock is `state.t` (exact, fractional ms). For every pointer event do this:

```js
step(state, eventTimeMs - lastTimeMs); lastTimeMs = eventTimeMs;   // event.timeStamp
act(state, {type:'release'});
```
A pour is judged at the exact instant of the act, never rounded to a tick. If you cannot step first, pass `at`: an offset in ms between -80 and 0 meaning "it really happened this long ago".

## 2. Phases

```
coin -> stall -> tollResult -> draft -> lane -> (stop) -> stall ...  -> over
```
| phase | clock | what is on screen | legal actions (besides `perk`, `gild` where stated) |
|---|---|---|---|
| `coin` | runs (only counts waiting) | the lone coin | `coin` |
| `stall` | runs | trading, bosses included | `press release shelve cancel gesture fill sellShelf buy hire payToll borrow repay mercy gather bossAction perk` |
| `tollResult` | stopped | Moon's face, what was paid or lost, pearls won | `next` |
| `draft` | stopped | one backer, up to three perks | `pickPerk reroll skipDraft gild` |
| `lane` | stopped | the map | `chooseStop` |
| `stop` | stopped | a stop with options | `stopChoice` |
| `over` | stopped | dawn or the sea | none |

After `tollResult` of leg 12 (or no lamps left) comes `over`. Some stops have nothing to choose and go straight to `stall`. A stop can put you in `draft` (an extra table); when that draft ends the run goes on to `stall`.
There is no confirm step for entering `stall`: the leg clock starts running with the first `press` or after 3 s, whichever is first (`view.leg.waiting` is true until then).

## 3. Actions
Every action is `{type, ...}`. `at` (optional) is allowed on `press`, `release`, `shelve`, `gesture`.

| type | payload | notes |
|---|---|---|
| `coin` | | spend the coin. Phase becomes `stall`. |
| `press` | `at?` | start to fill. Refused while the next bottle slides in (`view.bottle.ready < 1`); if refused, the press is remembered and the pour starts by itself the instant the bottle is ready, and a `release` that comes first is remembered too: that bottle is tapped as soon as it lands, so mashing works. |
| `release` | `at?` | let go: sells. A release under 140 ms after the press is a tap: always ring 1 at least. |
| `shelve` | `at?` | let go upwards: puts the bottle by. Needs an open shelf place, else it acts as `release`. |
| `cancel` | | drop the pour with no result (pointer lost, app hidden). Always call it on `pointercancel`. |
| `gesture` | `kind:'side'`, `at?` | thumb slid sideways while holding. Only does something if a perk listens. |
| `fill` | `ware` | choose which ware goes in the bottle (its climb and tell). Index into WARES; must be owned. |
| `sellShelf` | `slot` | sell the bottle in that place. |
| `buy` | `ware, n` | `n` is `1`, `10`, `'next'` (to the next milestone) or `'max'`. |
| `hire` | `ware` | give that ware a Hand. |
| `payToll` | | pay the Moon now. Only when `view.toll.canPay`. |
| `borrow` / `repay` | | only when `view.debt.open`. `repay` pays as much as you can. |
| `mercy` | | spend pearls for 15 more seconds, once a leg. |
| `gather` | `ids:[...]` | the thumb was dragged through things lying on the sand (`view.field`), in that order, in ONE stroke. |
| `bossAction` | `id, arg?` | one of `view.boss.actions`. |
| `perk` | `id, arg?` | press a perk's own button (`view.perks[i].button`). Any phase the button is lit. |
| `next` | | leave `tollResult`. |
| `pickPerk` | `i` | index into `view.draft.cards`. |
| `reroll` | | costs `view.draft.rerollCost` pearls. |
| `skipDraft` | | take pearls instead (`view.draft.skipPearls`). |
| `gild` | `id` | gild an owned perk for `view.draft.gildCost` pearls (draft phase only). |
| `chooseStop` | `node` | node id from `view.lane.choices`. |
| `stopChoice` | `id` | option id from `view.stop.options`. |

## 4. Events
All have `e` (name) and `t` (run clock ms). Money amounts are numbers; format them yourself.

| e | payload | when |
|---|---|---|
| `phase` | `from, to` | any phase change |
| `coin` | | the coin is spent |
| `customer` | `line, kind, seq` | next customer steps up. `kind`: `plain`, `dare` (no line), or one a boss/perk made. `smash` (Crake's Broken to Order, no line): wants the bottle broken, pays nothing for a whole one |
| `press` | `ware` | a pour begins |
| `ring` | `ring, value` | the fill passes a ring (also rings past the brim) |
| `tell` | `ms, style` | the glass begins to complain; it breaks in `ms` |
| `sale` | `src, ware, ring, verdict, over, total, sum, crowdDelta, seq` | EVERY sale. `src`: `thumb`, `hand`, `shelf`, `echo`, `perk`, `boss`. `sum` is a Sum (section 5) |
| `honest` `true` `greedy` `under` | `ring, line, off, crowdDelta, streak` | sent just before the thumb `sale` it belongs to. A dare filled to the brim is `true` (three people come), short of it `under`. `off` is signed ms from dead centre |
| `crack` | `ring, value, crowdDelta, free` | the glass broke. `value` is what was lost |
| `crowd` | `from, to, why` | any crowd change. `why`: `honest true greedy crack home back perk boss weather stop` (`back`: people who left over greed trickling in again) |
| `copy` | `ring, verdict` | the Hands have a new pour to copy |
| `handSale` | `ware, total` | sent just before the Hand's `sale` |
| `buy` | `ware, n, cost, count, first` | `first` true when it is a new ware |
| `milestone` | `ware, at, x` | the ware's worth just multiplied by `x` |
| `hire` | `ware, cost` | |
| `newDigit` | `digits` | money held has one more digit than ever before this run |
| `shelved` | `slot, value` | |
| `shelfTick` | `slot, age, value` | a shelved bottle doubled |
| `shelfSold` | `slot, age, total` | before its `sale` |
| `borrow` `repay` `debtGrew` | `amount, debt` | |
| `tollSoon` | `left` | at 20, 10, 5, 4, 3, 2, 1 seconds left |
| `tollAfford` | | the first moment in a leg you hold enough |
| `tollPaid` | `amount, early, pearls` | `early` = seconds left |
| `tollMissed` | `amount, had, taken` | |
| `lampOut` / `lampLit` | `lamps` | |
| `extraTime` | `ms, why` | `mercy`, `perk`, or `lamp` (last leg only: a lamp buys 40 s). `ms` is negative when time is burned (Pawned Watch) |
| `pearls` | `delta, pearls, why` | |
| `perkTaken` `perkLost` `perkGilded` | `id` | |
| `bell` | `every` | Pim and Odd's handbell rings (perk On the Bell), every `every` ms; letting go within 140 ms of it pays |
| `perkFired` | `id, note?, x?` | a perk's rule did something. Jerk its string. `note` is a few words fit to float up |
| `draft` | `backer, cards:[ids]` | |
| `field` | `added:[ids]` or `gone:[ids]` | things on the sand |
| `weather` | `id` | a leg starts under it |
| `bossNamed` | `id, act` | the act's boss is known |
| `bossStart` `bossPhase` `bossBeaten` `bossLost` | `id, phase?, note?` | |
| `bossTell` | `id, what, ms` | a boss will do `what` in `ms` |
| `bossAct` | `id, what, data?` | it did it |
| `stop` | `kind, choice?, result?` | `result` is a short sentence |
| `gamble` | `won, odds, stake` | |
| `favour` | `backer, level` | a backer warms to you or cools |
| `say` | `who, line` | a short line to put in somebody's mouth |
| `over` | `won, why, leg` | `why`: `dawn` or `sea` |

## 5. `view(state)`

```js
{
  phase, t, seed, vessel, tide, act: 1..3,
  money, best,                       // held now, most ever held
  rate,                              // money per second over the last 5 s
  stall, ringBase, crowd, away,   // away: sent off, still likely to come back
            // the three words of the sum, right now
  leg: { i: 0..11, n: 12, boss: bool, left: ms, dur: ms, waiting: bool },
  toll: { due, have, share: 0..1, canPay, left: ms, pearlsIfNow, mercyCost, canMercy },
  lamps, lampsMax, pearls,

  bottle: {                          // the thing under the thumb
    ware, climb, tellStyle, rings,   // rings = how many this vessel has (6)
    holding, heldMs, ready: 0..1,    // ready: next bottle sliding in
    pos,                             // exact fill in rings, 0 = empty, 6 = brim
    height,                          // the same as 0..1 of the glass (pos / (rings+1))
    ring, ringValue, price,          // what letting go right now would count as and pay
    verdict,                         // what letting go right now would be: 'under' 'honest' 'true' 'greedy' 'cracked' 'dare'
    marks: [{ring, height, value}],
    crackPos, crackHeight,           // Infinity never appears: null when it cannot crack
    tell: 0..1,                      // 0 calm; rises to 1 at the break
    msToRing, msToLine, msToCrack,   // from now if you keep holding; null if past or not holding
  },
  customer: { seq, kind, line, hidden, lineHeight, lo, hi, trueLo, trueHi, face },  // lo..hi in rings; face 0..999 for variety
  next: [ {kind,line}, ... ],        // customers you can see coming (usually 1, perks show more)
  copy: { ring, value, verdict },    // what the Hands copy

  wares: [{ i, id, name, owned, count, worth, share,        // worth = value*count*milestones; share of stall
            state: 'owned'|'open'|'shadow'|'hidden',        // open = affordable to look at, shadow = silhouette with price
            cost: {one, ten, next, max}, n: {next, max},    // next = cost to reach next milestone
            can: {one, ten, next, max},                     // booleans
            milestone: {from, at, share: 0..1, x},          // next milestone, progress to it
            hand: {has, cost, can, cycle: ms, share: 0..1, pays} }],

  shelf: { open, places, doublesIn: ms, cap, slots: [null | {ware, ring, age, maxAge, share: 0..1, value}] },
  debt:  { open, owed, canBorrow, offer, costs, dueLeg },   // borrow gives `offer`, adds `costs`
  field: [{ id, kind, x: 0..1, y: 0..1, value, left: ms }], // shards and other things to drag through
  streak,                                                    // honest in a row

  perks: [{ id, name, backer, text, gilded, gildText, pact: bool, counter: null|{n, max?, label}, button: null|{label, ready} }],
  favour: { brack: 0..3, ... },
  sum: null | Sum,                   // the last sale, for the readout
  bigSum: null | Sum,                // the best of the last 4 s
  ledger: [{src, share, total}],     // where this act's money came from
  forecast: null | {id, name, tell}, // the coming boss as things stand

  weather: null | {id, name, text},
  boss: null | { id, name, text, phase, phases, share: 0..1, warn: null|{what, ms}, tips:[..], actions:[{id,label,can}], data:{...} },

  draft: null | { backer, line, cards:[{id,name,backer,text,gildText,rarity,pact,gilded}], rerollCost, canReroll, skipPearls, gildCost, gildable:[ids], extra },
  lane:  null | { row, rows:[[node]], choices:[ids], at },   // node: {id,row,col,kind,name,text,colour,backer,backer2,weather,clear,to:[ids]}
  stop:  null | { kind, name, text, who, options:[{id,label,sub,odds,cost,can}] },
  result:null | { paid, due, had, early, pearls, lamps, taken, beaten },
  over:  null | { won, why, leg, t, best, earned, perks:[ids], pours:{honest,true,greedy,under,crack}, bigSale, sand, missing },
  stats: { pours counts as above, sales, earned, bySrc:{...}, legTimes:[..] },
}
```
`Sum` (the sentence the game hangs on):
```js
{ src, ware, verdict, stall, ring, ringN, crowd, mults: [{id, label, x}], total }
// total = stall * ring * crowd * product(mults).  Show the three words first, then slam each named multiplier.
```
Farther lane nodes have `clear:false` and only `kind:null, colour`. `lane.rows` holds all 11 rows so the whole string of lanterns can be drawn.

## 6. The perk system
A perk is data plus small functions. Files: `src/core/perks/<backer>.js` for `brack lees pimodd crake tam oriel hare`, and `pacts.js`. Each exports a default array. Copy `brack.js`.

```js
{
  id: 'brack.no_stopper',            // '<backer>.<snake>' or 'pact.<snake>'
  backer: 'brack',                   // pacts: backers: ['brack','oriel']
  name: 'No Stopper',
  rarity: 0,                         // 0 any time, 1 needs favour 1, 2 needs favour 2
  text: 'One plain sentence.',
  gild: 'One plain sentence, the same rule pushed further.',
  opens: 'shelf',                    // optional: opens 'shelf' or 'debt' when taken
  needs: s => true,                  // optional: is it worth offering now?
  init: { n: 0 },                    // optional: starting local store (JSON, cloned)
  counter: c => ({ n: c.me.n, max: 7, label: 'shards' }),   // optional, live
  button: c => ({ label: 'Forget', ready: true }),          // optional; pressing calls hooks.onAct
  hooks: { crackAt(c, e) { e.at = Infinity; } },
}
```
Every hook is `(c, e)`. Change `e`, or use the helpers. Never keep anything outside `c.me`, never use `Math.random`.

`c` = `{ s: state, me: local JSON store, g: gilded (bool), id, h: helpers }`

### Order (fixed, so combinations are predictable)
Rules run source by source: **tide, vessel, weather, boss, then perks in the order they were taken** (left to right on the rail). Each hook sees what earlier ones did to `e`.

A sale is always worked out in this order, whoever makes it:

1. `judgeRelease` (thumb only): the verdict and the ring.
2. `saleRings`: change `e.ringN` (which ring it counts as; may go past the brim).
3. `saleAdd`: add to the three words: `e.stall += x`, `e.ring += x`, `e.crowd += x`.
4. `saleMult`: `e.mult(x, label)` puts a named multiplier on the sum.
5. `salePrice`: last word on `e.total` (caps, swaps). Use rarely.
6. money is paid, `sale` event.
7. crowd changes: `crowdGain` or `crowdLoss`, then `onCrowd`.
8. the Hands' copy: `handCopy`.
9. `afterSale`: extra sales, counters. Extra sales go through all steps again with `depth+1`. At depth 3 `h.sell` does nothing, so nothing runs for ever.

### Hooks
"Value" hooks must be quick and must NOT change state or call `h.emit` (they also run for previews: `e.preview` is true then).

| hook | kind | `e` |
|---|---|---|
| `ringRate` | value | `{rate, ware, start}` fill speed multiplier, read once at the press. Change `ware` to put something else in the bottle (its climb, tell and picture) |
| `crackAt` | value | `{at, rings, ware}` in rings. `Infinity` = cannot crack by itself |
| `lineFor` | value, may use `h.rng` | `{line, kind, window, trueWindow, hidden, seq}` a new customer. `line:null` = a dare. Not run for previews |
| `judgeRelease` | value | `{pos, ring, line, kind, off, verdict, over, tap, shelve, heldMs}`. `over` = rings past the line |
| `saleRings` | value | `{src, ware, ringN, verdict, over, line, tap, depth, data}` |
| `saleAdd` `saleMult` `salePrice` | value | same `e` plus `stall, ring, crowd, mults, total` and `mult(x,label)` |
| `crowdGain` | value | `{n, why, sale?}` |
| `crowdLoss` | value | `{n, share, why, over, sale?}` `n` people about to leave |
| `handCopy` | value | `{ring, verdict, keep}` set `keep=true` to refuse the new copy |
| `handCycle` | value | `{ms, ware}` |
| `shelfRate` `shelfCap` `shelfPlaces` | value | `{ms, stop?}` per doubling (`stop=true`: no ageing right now), `{cap}` doublings, `{n}` |
| `buyCost` | value | `{cost, ware, n}` |
| `credit` | value | `{n}` how much more than your money you may spend; the shortfall goes on the debt (`onBuy`, `onHire` then carry `short`) |
| `milestoneX` | value | `{x, ware, at}` |
| `tollDue` | value | `{due, leg}` |
| `debtTerms` | value | `{offer, costs, growth}` |
| `goHome` | value | `{stay}` share of the crowd that stays after a toll (0.25) |
| `draftCards` | value, may use `h.rng` | `{n, backer, pool}` |
| `mayPress` | value | `{why}` set `why` to a short plain sentence to refuse the press |
| `onPress` | event | `{ware}` |
| `onRing` | event | `{ring}` the fill passed a ring while held |
| `onGesture` | event | `{kind, pos, ring, t}` |
| `onWalkOn` | event | `{back}` a stop is done. Set `back=true` to return to the lane for another stop in the same row |
| `afterSale` | event | the finished sale: `{src, ware, ringN, ring, verdict, over, stall, crowd, total, crowdDelta, depth, data, tap, off, msToCrack}` |
| `onCrack` | event | `{pos, ringN, value, ware, share, free, held, smash?, fell?}` set `share` (of the crowd that leaves) or `free=true` before the crowd reacts. `smash`: broken on purpose by `h.smash()`. `fell`: a bottle already sold, broken by `h.alsoBreak()`. `held`: the thumb is still down |
| `onHandSale` | event | same as `afterSale`, only `src:'hand'`, run just before it |
| `onShelve` `onShelfTick` `onShelfSell` | event | `{slot, bottle, value?}` bottle = `{ware, stall, ringN, age, ms}`. In `onShelfSell` you may set `e.x` (extra multiplier) |
| `onCrowd` | event | `{from, to, why}` |
| `onBuy` `onMilestone` `onHire` | event | `{ware, n, cost, first}` / `{ware, at, x}` / `{ware, cost}` |
| `onBorrow` `onRepay` | event | `{amount}` |
| `onLegStart` `onLegEnd` | event | `{leg}` / `{leg, paid}` |
| `onTollDue` | event | `{due, have, forgiven}` the clock ran out and you cannot pay. Set `forgiven=true` to be let off |
| `onTollPaid` `onTollMissed` | event | `{due, early, pearls}` (change `pearls` freely) / `{due, had}` |
| `onTick` | event | `{ms:50}` stall phase only. Keep it tiny |
| `onTake` `onDrop` | event | `{}` this perk was just taken / is about to go |
| `onGather` | event | `{items:[field items in order]}` one stroke |
| `onAct` | event | `{arg}` its own button |

### Helpers `c.h`
| helper | does |
|---|---|
| `rng()` `int(a,b)` `pick(arr)` `chance(p)` | seeded random (a stream only for perks) |
| `emit(e, data)` | raw event |
| `fire(note?, x?)` | `perkFired` for this perk. Call it whenever the rule visibly does something |
| `sell({ware, ringN, src='echo', stall?, x?, label?, data?})` | a whole extra sale. No verdict, no crowd change. `stall` defaults to the whole stall |
| `money(n, src='perk')` | pay plain money (counted in the ledger) |
| `crowd(n, why='perk')` | add or remove people (never below 1). Goes through `crowdGain`/`crowdLoss` |
| `stall()` `ringValue(n)` `price(ringN)` | worth now; what ring n multiplies by; plain price of a pour at ring n now |
| `age(years, past=0, slot=-1)` | age every bottle (or one) by whole years at once, up to the cap plus `past`. Returns how many changed |
| `lose(slot)` `shelve({ware, ringN, stall?, age?})` (never past the brim) `sellShelf(slot, {x?, label?})` | shelf work. `shelve` returns the slot or -1 |
| `places()` `free()` `cap()` | places on the shelf, the first empty one or -1, how many years a bottle reaches by itself |
| `setCopy(ringN, verdict?)` | give the Hands something to copy |
| `handGo(ware)` | that Hand sells right now |
| `handSell(ware, {ringN?, x?, label?, data?})` | that Hand sells right now, at a ring or multiplier of your choosing |
| `cellar()` | `{places, ms, cap, full}` the shelf as every rule leaves it |
| `tollBase()` | this leg's toll before discounts and debt |
| `gain(ware, n)` | put `n` more of a ware on the stall for nothing, milestones included |
| `debt(n)` | add to (or take from) what is owed |
| `pearls(n)` `lamp(n)` `time(ms)` | tokens, lamps, leg time |
| `has(id)` `perk(id)` | do you own it / its `{id, gilded, me}` |
| `drop(kind, {value, ttl, data})` | put a thing on the sand; returns its id |
| `newCustomer({line, kind})` | replace the present customer |
| `after(ms, data)` | calls this perk's `hooks.onTimer(c, data)` later in stall time |
| `smash()` | break the bottle in the hand, now, wherever it has filled to |
| `hang(from, to, ware?)` | in `onCrack` with `e.held`: the pour goes on in the air from ring `from` and falls at `to` (`s.pour.air` is set; `view.bottle` works as usual) |
| `alsoBreak({ringN, ware, value})` | a sold bottle breaks after all: all `onCrack` rules run, nobody leaves, but there is sweeping up |
| `serve(t?)` | sell what is in the held bottle to this customer and go on filling for the next one, thumb still down |
| `left()` `toll()` | ms left in the leg; what the Moon wants now |
| `isHolding()` `idleMs()` | thumb on the glass? ms since it last was |

Rules for authors: one sentence; no plain percentage; the multiplier's limit is in the sentence; it must change what the thumb does, when you let go, what you buy, or what counts as success. Text never has an em dash. Always call `h.fire` when something happens. Add nothing to state except `c.me`.

A **pact** is the same thing with `backers:[a,b]`. It joins the cards when you own at least one perk from each and is offered by either.

`WEATHERS`, `TIDES`, `VESSELS` and `BOSSES` entries can carry `hooks` with exactly the same shape.

## 7. Bosses: `src/core/bosses.js`
```js
{ id, act: 1|2|3, name, text, tell, tips:[..], phases, against: 'thumb'|'hand'|'shelf'|'debt',
  hooks: { ...same hooks... , onLegStart(c,e){ set up c.me } },
  view(c) { return { phase, share, warn, data, actions } },
  onAction(c, id, arg) { return {ok:true} } }   // or {ok:false, why}
```
A boss is a rule that lasts one leg; its store is `state.boss.me`. It is beaten by paying the toll while it stands there (`bossBeaten`); a missed toll is `bossLost`. `act` is the act number, the method is `onAction`.
`view.boss.actions` items are `{id, arg?, label, sub, cost, can}`. What each boss puts in `view.boss.data`, and its `bossAct` notes:

| boss | data | `bossAct.what` |
|---|---|---|
| `glut` | `{ware, heat 0..24, wanted}` (`share` = what the flooded ware still pays) | `crates burn wanted forgotten` |
| `folded` | `{folded:[wares], all, keenMs}`; customers of kind `hand` | `fold unfold keen` |
| `damp` | `{drip: slot or -1, dryMs}` | `drip rot saved dry` |
| `calling` | `{left}`; customers of kind `creditor` | `settled angered collect clear` |
| `opposite` | `{till, mine, lookMs, sweeping, sweepMs, queue:[{ms, ring, crack}]}` | `pour cracked look` |
| `buyer` | `{queue:[{id, kind, ware?, perk?}], lanterns, sold, done}` | `bought lantern leaves owns` |

## 8. Stops: `src/core/stops.js`
```js
{ id, name, text, colour, who?, weight(s,row), setup(s, node, h){ return {options:[...], data} | null }, choose(s, id, h){ return {ok, result} } }
```
`setup` returning `null` means nothing to choose. `h` has the same helpers as perks plus `h.draft(backer, {extra:true})`, `h.gild(id)`, `h.losePerk(id)`, `h.givePerk(id)`, `h.next({tollX, weather, perks})` (rules for the coming leg).

## 9. Between runs: `src/core/meta.js` (pure)
| call | does |
|---|---|
| `newProfile()` | `{v, sand, runs, wins, best, bestLeg, vessels:[ids], backers:[ids], tide, lots, rules:[ids], flags:{}, pawn:[], lost:null, seen:{perks:{},stops:{},bosses:{}}, memory:[]}` |
| `forRun(profile)` | the `meta` for `newRun` |
| `finishRun(profile, state)` | returns `{profile, sand, news:[{kind, id, text}], memory}`. `memory` = `{won, why, leg, boss, build, snubbed, crackedLast, pawned, topPerk}` for the tea stall writers |
| `shop(profile)` | `[{id, kind, name, text, cost, can, owned}]` |
| `buyUnlock(profile, id)` | `{ok, profile}` |
| `serializeProfile` / `parseProfile` | string and back, versioned, returns a new profile when broken |

True ending: when `profile.flags.knowsCoin`, waiting 40 s in phase `coin` without tapping begins the run with `state.refused = true` and event `say`.

## 10. Do and don't
- UI, art and audio read `view` and events only. Never write to state. If you need a number that is not in `view`, ask for it.
- Save with `serialize` on every phase change, every 5 s of trading, and on `visibilitychange`. Save the profile right after `finishRun`.
- When the page hides: `act(cancel)` then stop stepping. Trading pauses with the page.
