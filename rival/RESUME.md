# HALF THE CITY: where this build stands

A long tycoon game: one lasting night city, a river through the middle, you and a rival mogul. Lit windows are income.
Read `game/CONTRACT.md` (how the pieces fit), `core/READY.md` (duel rules, frozen at 1.0.0), `art/JURY.md` (binding art notes).

Build: `cd rival && npm i && node build.mjs` gives `dist/half-the-city.html`. Tests: `node --test core/test/*.test.ts`.

## Works (04:59 UTC, 25 December)
- `dist/half-the-city.html`: opens, draws the real city on the real map, tap, build, runners, saving. Seen at phone size in
  headless Chromium only; never on a real iPhone. `dist/half-the-city-rough.html` (`node build-rough.mjs`) is a smaller fallback.
- `core/`: economy, mirrored duel (frozen 1.0.0), long game with four eras, seven rivals, events, secrets, exact time away, saves.
- `game/voices.ts` (dialogue), `game/audio.ts` (score), `game/fallback-champion.json` (stand-in last mogul).
## Half done
- Art: opening view is too dark and shows only one small light; the river is flat; roofs repeat. See `art/JURY.md`.
- The great moments (`game/ui/moments/`) exist but are barely tested together. Pacing in `core/solo.ts` is still being tuned.
## The live page
Private artifact, slug `aa6e567d-b78f-4954-8cd7-0748e0fab822`. Update it (never a new one) after the smoke test passes:
build, copy `dist/half-the-city.html` to `dist/page/index.html`, publish that file as `index.html` with the live version as base.
Never rename the save keys (`hc.*` in localStorage, IndexedDB `half-the-city`) without converting old saves.
League bots are in `rival/champions/` (owned by the league team; boss `mirror.ts` has a memory: one per game, saved with it).

## Next five steps
1. Get `node build.mjs` playable end to end at phone and Mac size; fix console errors (`game/test/play.mjs`).
2. Art pass against `art/JURY.md`: exposure, roofs, HUD contrast, fire, floor-by-floor raises, light through the day.
3. Playtest rounds by agents who play through the browser and look at the screen; fix until a round finds nothing serious.
4. Pacing tables in `core/sim/PACING.md`: every habit reaches each era on time, no dominant strategy.
5. When `rival/champions/READY.md` appears on `claude/rival-league`, bring the bots in as the last mogul and the Club;
   until then the hand-made champion in `game/champions.ts` fills the slot. Then the pull request.
