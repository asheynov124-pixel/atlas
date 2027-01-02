# Saltwater

An idle tycoon: tap, buy, hire, hit milestones, sell up for investors, open new worlds. Its systems follow the classic idle-capitalist loop; the name, businesses, people, pictures, words and screens are its own.

- `core.js` rules and numbers (no drawing), `art.js` pictures, `ui.js` + `style.css` + `page.html` screens
- `node build.js` writes the single file `index.html`
- `node --test test.js` rules, `node sim.js keen|steady|casual 12` pacing for three kinds of player, `node play.mjs <folder>` real taps on phone and Mac sizes
- Festivals run noon Thursday to noon Monday (New York winter time), three themes in turn, set by the clock alone
- Four lasting worlds sit in slots 0 to 3 of a save; the festival is in the slot after them. Saves are version 2, and version 1 is moved over on load
- The Volcano builds pressure for ten minutes, then the player can set off a minute of five times earnings
- Each world has its own bar: a crowd to draw (Shore), a current to steer (Deep), a wind to spin for (Sky), an eruption worth waiting for (Volcano). Passing bursts sit in `S.fx` and never count in a time skip
- From 100 owned a business can be express, deluxe or lucky. Six landmarks per world survive selling up. A voyage restarts all four worlds for shells, which buy charts that last
- World prices: `open` for new games, `mid` and `was` for games begun under older prices (`S.fare` 2 and 1)
- `node more.mjs <folder>` plays all of that with real taps at three sizes
- `tales.js` holds the crew stories: a hello for each of the 38 crew and 19 bigger scenes, with one mystery running through all four worlds. A story stays unlocked after selling up and pays pearls once

## Where a game is saved

Browser storage can be cleared between visits, above all inside a phone app, so it is only the quick copy. `cloud.js` keeps the lasting one in the page's database at `data/users/<viewer>/saltwater`, private to each player. The page must declare `user: {}` and `db` with the rules `{path: "", write: "owner"}` and `{path: "data/users/{self}", write: "interact"}`. Visitors from outside the owner's organization cannot write there, so they get browser storage and a note in Settings. `node saves.mjs` tests all of it against a stand-in database.
