# HALF THE CITY: where this build stands

A long tycoon game: one lasting night city, a river through the middle, you and a rival mogul. Lit windows are income.
Read `game/CONTRACT.md` (how the pieces fit), `core/READY.md` (duel rules, frozen at 1.0.0), `art/JURY.md` (binding art notes).

Build: `cd rival && npm i && node build.mjs` gives `dist/half-the-city.html`. Tests: `node --test core/test/*.test.ts`.

## Works
- `core/`: the economy, the duel (mirrored bit for bit), the long game with four eras, seven rivals, events, secrets, saves;
  time away equals time played, bit for bit. `core/sim/pace.ts` simulates players.
- `art/night/index.html`: the approved look as a standalone demo.
## In progress when this was written (look at git log for newer)
- `game/city/` the WebGL city on the real map; `game/ui/` the interface; `game/ui/moments/` title, homecoming, eras, finale;
  `game/app.ts` loop and saving; `game/voices.ts` dialogue; `game/audio.ts` score; pacing in `core/solo.ts`.
## Next five steps
1. Get `node build.mjs` playable end to end at phone and Mac size; fix console errors (`game/test/play.mjs`).
2. Art pass against `art/JURY.md`: exposure, roofs, HUD contrast, fire, floor-by-floor raises, light through the day.
3. Playtest rounds by agents who play through the browser and look at the screen; fix until a round finds nothing serious.
4. Pacing tables in `core/sim/PACING.md`: every habit reaches each era on time, no dominant strategy.
5. When `rival/champions/READY.md` appears on `claude/rival-league`, bring the bots in as the last mogul and the Club;
   until then the hand-made champion in `game/champions.ts` fills the slot. Then the pull request.
