# RESUME: where Moonwrack stands
Paused on purpose while it was still being built (25 December, about 05:00 UTC). Nothing is cancelled. Unfinished files were committed as they stood, so some may be half written.

## What it is
A 25-minute roguelite clicker tycoon: hold to fill a bottle, let go to sell, on a seabed market the Moon owns. Read in this order: BRIEF, CONCEPT (binding), STYLE, UI, CONTRACT; PITCH is the source material.

## Done
- Concept contest (7 pitches, 3 judges) and the locked concept.
- Look chosen: the bone-white screenprint. `docs/shots/style-*.jpg` is the approved screen; its source is in `src/art/reference/`. The other studies are in `docs/art-studies/` (open the .html files in a browser). The final judging of all six was cut short; the choice was made by eye from finished phone and Mac screenshots.
- Rules core (`src/core`): seeded, deterministic, saves and loads, runs start to finish; Brack's perks; first tuning pass; simulator (`tools/sim.mjs`).
- Story first version (`src/story`), sound first version (`src/audio`). The critic-and-revise pass on both was running.
- Drawing library (`src/art/ink.js`), touch and key kit (`src/ui/kit.js`), one-file build.

## Being written when paused (check each file: whole, half, or missing)
- Perks: `src/core/perks/{lees,oriel,pimodd,hare,crake,tam,pacts}.js` with tests `test/perks-*.test.mjs`. A stub exports an empty list.
- The playable screen: `src/main.js`, `src/ui/app.js`, `src/ui/stall.js`, `src/art/{stage,bottle,fx}.js`.
- Art: `src/art/backers/*.js`, `wares.js`, `folk.js`, `hands.js`, `bosses.js`, `moments.js`. `charms.js` (one object per perk) was not started.
- Screens: `src/ui/{draft,lane,stop,toll,over,dawn,title,pause}.js`.
- `docs/DESIGN.md`, deeper bosses and stops (core engineer).

## Next five steps, in order
1. Get one whole run playable in the browser: finish `main.js`, `app.js`, `stall.js`, `stage.js`, `bottle.js`, `fx.js`, with a plain fallback for any missing screen. Build, play it, push, open the pull request.
2. Finish the perk files and their tests, then a hostile review of every sentence against what the code does; write `docs/PERKS.md`.
3. Finish the backers, wares, crowd, bosses and all other screens; draw `charms.js`; wire in audio and story.
4. Balance with `tools/sim.mjs`: 20-28 minute runs; random players 0-3% wins, average 30-45%, expert 75%+; at least five of seven backers able to lead a win; no dead perks.
5. Rounds of real play in a browser at phone and Mac size with harsh critics, fix, repeat until nothing serious is found. Then send the single HTML file. It has never been tried on a real iPhone.

## Run and check
```
cd roguelite-tycoon && npm install
node --test test/                 # rules and story
node tools/sim.mjs                # simulated players
node tools/build.mjs              # makes dist/index.html, the whole game in one file (needs src/main.js)
node tools/shot.mjs dist/index.html /tmp/mw 2500   # phone and Mac screenshots, prints page errors
```
Look rule from the sibling game: avoid amber glow on deep blue, and cream cards with serif type.
