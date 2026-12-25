# DESIGN: numbers and rules

Short on purpose. Every number lives in `src/core/content.js` (`TUNE`, `WARES`, `LEGS`, `WEATHERS`, `VESSELS`, `TIDES`), `bosses.js`, `stops.js` and `meta.js`; if this file disagrees, the code wins. Perks and pacts are documented by their own files in `src/core/perks/` (56 and 21). How things talk to each other: `docs/CONTRACT.md`.

## The sum
**STALL x RING x CROWD x named multipliers.**
- STALL: sum of `value x count x milestones` over the wares.
- RING: 1 2 4 8 16 32. 320 ms a ring. A let-go under 140 ms is a tap, always one ring. A ring counts 0.1 early.
- CROWD: starts at 1.

## The pour
| let go | is | crowd |
|---|---|---|
| within 0.27 ring of the gold line | HONEST | +1 |
| within 0.095 ring | TRUE | +2 |
| short of the line | UNDER | nothing |
| past the line | GREEDY | 12% leave for each ring past, at least 1 |
| a dare (no line), filled to the brim | TRUE | +2 |
| past the crack | CRACK, no money | 35% leave |

- A greedy pour that reaches the brim is multiplied x3 ("Brim"). An order that asked for the brim is not.
- 85% of the people greed sends off come back, a tenth of them every half second, unless the toll falls first. So greed costs time, and it costs least just before the bell. Rings past the brim bring nobody back.
- In vessels with more than six rings the loss per ring shrinks to match (12% x 6 / rings).
- The glass breaks 0.55 to 0.80 ring past the brim, by ware. The tell starts 420 ms before, always.
- Next bottle: 260 ms. Sweeping up after a crack: 900 ms.
- Lines: mostly 1, 2 and 3, some 4, and a few 5 from the third stretch. Only a dare, a boss or a warm wind brings the brim into it. The first six of a night are 1 3 2 1 4 2. One customer in ten dares you.
- At each toll one in four of the crowd stays.

**What this should feel like:** be honest while the clock is long, then cash the crowd in at the bell.

## Wares
Milestones at 10 25 50 75 100, then every 25 to 200, every 50 to 500, every 100 after. Each doubles that ware.

| ware | first costs | grows | worth | Hand's round trip | grip | Hand costs | climb | room past brim | tell |
|---|---|---|---|---|---|---|---|---|---|
@@WARES@@

`grip` is how much of the ware's worth one round trip sells. Climbs: even; steps (rests on each ring); late (slow, then a rush); surge (jumps past each ring); early (rush, then slow); heart (beats twice a ring); linger (stalls between three and four and a half); song (sways); swell (leans in and out).

## Hands, shelf, debt
- A Hand sells `worth x grip x ring copied x crowd` each round trip. It copies the last honest or true pour and never moves the crowd.
- Shelf: opens at act 2, or with a perk that opens it. 3 places, a bottle doubles every 12 s, twice. The stall is fixed when shelved, the crowd is counted when sold.
- Debt: opens with Tam or the Drowned Clerk. A loan gives half this toll and adds three quarters of it to what you owe. What you owe grows x1.5 each stretch. Three loans a stretch. It falls due with the boss's toll.

## Twelve tolls
| | 1 | 2 | 3 | 4 boss | 5 | 6 | 7 | 8 boss | 9 | 10 | 11 | 12 boss |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
@@LEGS@@

- Pay early: 1 pearl, plus 1 for every whole 10 s left, up to 6.
- Miss: the Moon takes what you hold and a lamp goes out. Three lamps. In the last stretch a lamp buys 40 more seconds instead.
- Pearls: reroll 1, then 2, then 3; gild 5 (3 at the Gilder); 15 more seconds 3, once a stretch. Skipping a table gives 2.

## Bosses
A boss is beaten by paying the toll while it stands there. Everything it does to you is announced 2 to 5 s ahead (`bossTell`).

| boss | comes when | rule | answers |
|---|---|---|---|
| **The Glut** | nothing below fits | Your best ware floods. Price x0.9 for each step of heat (0 to 24, starts at 6, floor a tenth). Selling it adds 1; it cools 1 a second; every 25 s a tide of crates adds 8. | Pour a humbler ware: x2 for one step down, up to x3. Leave the best alone for 12 s and the next three pay x3. Burn the crates for 6% of the toll. |
| **The Folded Hands** | Hands earned over 25% of the act | All Hands stop. Every other customer is a Hand with its own measure. Every 18 s the proudest sits down again. | Pour a Hand its measure: one comes back, two if dead centre. All back: 20 s of double speed. While any is folded your brims pay x2. Or pay one 5% of the toll. |
| **The Damp** | the shelf earned over 25% | Every 7 s, quickening to 4.4, the oldest bottle loses a year. With none left to lose, it is gone. The drip hangs for 2 s first. | Sell the bottle under the drip: x2. Each empty place adds half again to your pours. Dead centre dries the shelf 6 s. A stove, 6% of the toll, 15 s. |
| **The Calling-In** | you owe more than a twentieth of the toll | Eight creditors join the queue, and take 2% of your money each every 20 s, off the debt. | Serve one honestly: x2, and a sixth of the debt is gone. Greed to a creditor brings two more. All served, or all repaid: 20 people stay. |
| **The Stall Opposite** | act 2 | It copies your pours 8 s late, for 1.15 times as much, and from the second look your Hands too. Every 25 s the Moon looks: if its till is richer it takes 40% of your money; if yours is, you take half its till. | Break a bottle: 8 s later it breaks one, sweeps for 5 s, and you pay x3. It never learns the shelf. What you pour in the last 8 s before a look, it has not copied yet. |
| **The Buyer** | act 3 | Every 9 s he buys the next piece of your stall (a third of a ware, a Hand, half the crowd, the shelf, a perk) and pays for it. Ten pieces and half of every sale is his. | Choose what goes first. Buy lanterns, 1.5% of the toll and half again each time: each slows him by 2 s. Six and he leaves, and the toll is a quarter lighter. |

## Stops
| stop | rule |
|---|---|
| A Table | one more draft |
| Two at One Table | draft from one; the other cools a whole level and misses your next toll |
| Strange Weather | the next stretch has that weather, plus 1 pearl |
| The Crooked Path | the next toll is doubled and so is the table after it. Never before a boss |
| The Pawn-Stall | a perk for half the next toll. The ticket is good on a later night: 3 pearls |
| The Swap | one of yours for a mystery by the same backer, already gilded |
| The Drowned Bell | save one: the crowd (doubles), the pearls (+4), the Hands (double speed next stretch) or a stranger (a draft). The rest is lost |
| Two Waves | 60%: +3 pearls or -1. 40%: a perk or half the crowd. 25%: a gilded perk and 4 pearls, or a lamp |
| The Rock Pool | relight a lamp, gild a perk of its choosing, or 3 pearls. Common after bosses |
| The Gilder | gild for 3 |
| Under the Plank | a Hand for 2 pearls, a ware to its next doubling for 3, a map of the whole lane for 1 |
| A Lost Stall | yours, from the last night you lost: its last perk, or its lamp |

## Weathers
@@WEATHERS@@

## Vessels
| vessel | sand | rule |
|---|---|---|
@@VESSELS@@

## Spring Tides (each keeps all those before it)
@@TIDES@@

## Between runs
Sand for a night: 3 a stretch, 2 a lamp left, 30 for dawn, and 15% more for each tide. A lost night is worth about 20, a won one about 70.

| for sale | sand | |
|---|---|---|
@@UNLOCKS@@

Brack, Pim and Odd and Oriel are there from the first night. Lees comes when you have used the shelf. A win returns one lot of her; after six, Oriel looks at your coin; the seventh comes back the night you do not spend it.

## Where the balance stands
`node tools/sim.mjs --n 120 --perks`. A bot is timing (standard deviation of the thumb: clumsy 120 ms, human 62, sharp 34) and choice.

@@SIM@@
