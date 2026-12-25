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
| A Breath on a Window | 120 | x1.5 | 1 | 1.5 s | 0.35 | 240 | even | 0.8 | hairline |
| First Frost | 5,000 | x1.25 | 2.5 | 1.9 s | 0.45 | 15,000 | steps | 0.75 | crackle |
| A Jar of Fog | 100,000 | x1.18 | 10 | 2.3 s | 0.6 | 500,000 | late | 0.7 | still |
| Thunder | 2.00 million | x1.16 | 130 | 2.7 s | 0.8 | 12.0 million | surge | 0.62 | flash3 |
| A Whole August | 40.0 million | x1.15 | 3,100 | 3.1 s | 1.1 | 280 million | early | 0.8 | shimmer |
| Somebody's First Kiss | 1.50 billion | x1.15 | 150,000 | 3.5 s | 1.4 | 12.0 billion | heart | 0.66 | heartbeat |
| A King's Shadow | 120 billion | x1.15 | 16.0 million | 3.9 s | 1.7 | 960 billion | linger | 0.6 | stretch |
| A Birthday | 22.0 trillion | x1.15 | 4.40 billion | 4.3 s | 2 | 180 trillion | song | 0.72 | tune |
| The Colour Blue | 14.0 Fathoms | x1.15 | 4.70 trillion | 4.7 s | 2.3 | 110 Fathoms | even | 0.55 | drain |
| The Sea | 25.0 Tides | x1.15 | 17.0 Fathoms | 5.2 s | 2.6 | 200 Tides | swell | 0.68 | pull |

`grip` is how much of the ware's worth one round trip sells. Climbs: even; steps (rests on each ring); late (slow, then a rush); surge (jumps past each ring); early (rush, then slow); heart (beats twice a ring); linger (stalls between three and four and a half); song (sways); swell (leans in and out).

## Hands, shelf, debt
- A Hand sells `worth x grip x ring copied x crowd` each round trip. It copies the last honest or true pour and never moves the crowd.
- Shelf: opens at act 2, or with a perk that opens it. 3 places, a bottle doubles every 12 s, twice. The stall is fixed when shelved, the crowd is counted when sold.
- Debt: opens with Tam or the Drowned Clerk. A loan gives half this toll and adds three quarters of it to what you owe. What you owe grows x1.5 each stretch. Three loans a stretch. It falls due with the boss's toll.

## Twelve tolls
| | 1 | 2 | 3 | 4 boss | 5 | 6 | 7 | 8 boss | 9 | 10 | 11 | 12 boss |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| toll | 1,600 | 32,000 | 400,000 | 5.00 million | 50.0 million | 630 million | 10.0 billion | 1.00 trillion | 200 trillion | 160 Fathoms | 320 Tides | 160 Winters |
| seconds | 60 | 75 | 80 | 90 | 85 | 90 | 90 | 100 | 90 | 95 | 95 | 110 |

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
- **Sea Fog.** The gold line is hidden, but the brim pays triple.
- **North Wind.** The crowd slowly blows away, but Hands work twice as fast.
- **Flat Calm.** Nothing moves. The glass fills at half speed and every honest pour brings two.
- **Hail.** Bottles crack almost at the brim, but a crack scares nobody.
- **Warm Wind.** Everyone is thirsty: nobody asks for less than three rings.
- **Two Moons.** One of them is lying. The toll is a third lighter and the time is a third shorter.
- **Singing Sand.** Every third sale you make is heard down the beach and pays triple.
- **A Bold Night.** Half the crowd will not name a measure. They only raise an eyebrow.

## Vessels
| vessel | sand | rule |
|---|---|---|
| The Errand Girl | free | A plain bottle and a coin. Six rings, no surprises. |
| The Thimble Boy | 60 | A glass with two rings that fills in a blink. They are worth 2 and 7. |
| The Drowned Clerk | 90 | Starts deep in debt, with a little of it still in his pocket, and may borrow from the first minute. |
| The Bell-Diver | 140 | A great urn with twelve slow rings, eight seconds to the brim. Each is worth half as much again as the last. |
| The Glass-Eater | 200 | The bottle is already cracked. It breaks just past the fifth ring, and a break pays half. |

## Spring Tides (each keeps all those before it)
1. **The Glance.** Halfway through each stretch the Moon takes a tenth of what you are holding.
2. **Thin Glass.** The glass breaks sooner past the brim.
3. **Two Lamps.** You begin with two lamps.
4. **Good Manners.** Nobody dares you any more. Everyone has a measure.
5. **Homesick.** Nine in ten go home at each toll.
6. **Squalls.** Every boss brings its own weather.
7. **Tired Hands.** Hands stop when you have not poured an honest one for ten seconds.
8. **Short Sight.** You can see only one row down the lane.
9. **Mean Tables.** Backers lay out two perks, not three.
10. **Mumblers.** Every fifth customer mumbles, and you cannot see their line.
11. **Bad Company.** The third boss brings the first one back with it.
12. **The Moon Counts.** In the last twenty seconds of a boss, only what your own thumb sells is paid.

## Between runs
Sand for a night: 3 a stretch, 2 a lamp left, 30 for dawn, and 15% more for each tide. A lost night is worth about 20, a won one about 70.

| for sale | sand | |
|---|---|---|
| Crake's card | 20 | He has seen you drop things. He would like to see more. |
| A blank card | 40 | Tam Nobody will find you now. You may owe the Moon. |
| A bent card | 60 | The Hare agrees to be seen with you. |
| The Thimble Boy | 60 | A glass with two rings that fills in a blink. They are worth 2 and 7. |
| The Drowned Clerk | 90 | Starts deep in debt, with a little of it still in his pocket, and may borrow from the first minute. |
| The Bell-Diver | 140 | A great urn with twelve slow rings, eight seconds to the brim. Each is worth half as much again as the last. |
| The Glass-Eater | 200 | The bottle is already cracked. It breaks just past the fifth ring, and a break pays half. |
| A Pocket | 50 | Begin each night with two pearls. |
| A Fourth Hook | 160 | Hang a fourth lamp. |
| A Long Rope | 70 | The perk in your lost stall comes back gilded. |
| A receipt | 15 | One whistle, slightly used. Sold. |
| A second receipt | 30 | One temper, hot. Buyer to collect. |
| A torn receipt | 60 | Paid in full: one coin. |

Brack, Pim and Odd and Oriel are there from the first night. Lees comes when you have used the shelf. A win returns one lot of her; after six, Oriel looks at your coin; the seventh comes back the night you do not spend it.

## Where the balance stands
`node tools/sim.mjs --n 120 --perks`. A bot is timing (standard deviation of the thumb: clumsy 120 ms, human 62, sharp 34) and choice.

All 56 perks and 21 pacts in play, 200 nights each. Money held at each toll as powers of ten, medians of those still alive.

| bot | hands / head | wins | minutes (won) | 1 | 4 | 8 | 12 |
|---|---|---|---|---|---|---|---|
| random | clumsy / none | 0% | | 2.5 | 4.0 | | |
| greedy | human / always spends, mostly brims | 1% | 22 | 3.4 | 5.2 | 12.1 | 23.1 |
| novice | clumsy / sensible | 16% | 19.5 | 3.5 | 6.4 | 10.9 | 24.6 |
| average | human / sensible | 47% | 19 | 4.0 | 6.8 | 12.2 | 24.2 |
| thumb | sharp / sensible | 69% | 18 | 4.3 | 7.2 | 13.3 | 23.9 |
| head | human / expert | 53% | 18 | 4.6 | 7.1 | 12.7 | 24.6 |
| expert | sharp / expert | 70% | 16.5 | 5.1 | 8.2 | 13.8 | 24.9 |

- Average: thumb 31%, shelf 32%, Hands 26% of income. Without any perk an expert wins about one night in eight (measured before the last toll change).
- Honest or greedy: always the brim wins 7 to 9%. Always honest and mixing are level for ordinary hands (48 and 50%). For sharp hands that never pay early, honest pours with brims in the last 12 s earn slightly more than honest alone; brimming every short order earns far less.
- Tides, average / expert wins: 2: 40/70, 4: 24/60, 6: 21/66, 8: 18/66, 10: 16/51, 12: 18/43.
- Vessels, average / expert: thimble 44/89, clerk 48/70, diver 54/64.
- Boss tolls missed, average / expert: glut 2/2, folded 7/0, damp 5/0, calling 5/2 (clerk), opposite 39/17, buyer 18/16.

Known gaps: money at 60 s is far above the thousand we aimed for (an average night has earned about 100,000 by then, and holds 1,000 near 20 s). Won nights run 16 to 20 minutes, not 20 to 28; bots read faster than people. Bots draft almost blindly, so perk win rates are rough and strong combinations are not measured. Bots never borrow by hand.
