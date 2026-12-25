# HALF THE CITY: where this build stands

A long tycoon game: one lasting night city, a river through the middle, you and a rival mogul. Lit windows are income.
Read `game/CONTRACT.md` (how the pieces fit), `core/READY.md` (duel rules, frozen at 1.0.0), `art/JURY.md` (binding art notes).

Build: `cd rival && npm i && node build.mjs` gives `dist/half-the-city.html`. Tests: `node --test core/test/*.test.ts`.

## State when paused (05:10 UTC, 25 December): stopped on request, do not restart without a go-ahead
All helpers were stopped mid-task, so any file in `game/` or `core/solo.ts` may be half a thought. After stopping: 24 core tests
pass and `node build.mjs` builds. That newest build has NOT been played; the live page holds the last tested one (05:01 UTC).
- Works: `core/` (economy, duel frozen at 1.0.0, long game, eras, saves, exact time away), tapping, building, raising, saving.
- Half done: city art against `art/JURY.md` (dark opening view, flat river, repeated roofs); interface (`game/ui/`); the great moments
  (`game/ui/moments/`) barely tested together; app end-to-end script (`game/test/`); pacing (`core/sim/PACING.md`, tables may be unfinished).
- Never done: the economy-breaker review, playtest rounds, a real iPhone, listening to the score.

## The live page
Private artifact, slug `aa6e567d-b78f-4954-8cd7-0748e0fab822`. Update it (never a new one) after the smoke test passes:
build, copy `dist/half-the-city.html` to `dist/page/index.html`, publish that file as `index.html` with the live version as base.
Never rename the save keys (`hc.*` in localStorage, IndexedDB `half-the-city`) without converting old saves.
League bots are in `rival/champions/` (owned by the league team; boss `mirror.ts` has a memory: one per game, saved with it).

## Next five steps
1. Play the newest build at phone and Mac size, fix what the interruption broke, update the live page once it passes.
2. Wire in the league: `rival/champions/` has seven bots (`bots.json`, `makeBot`) and the boss Mirror (`makeMirror`, eight numbers of memory,
   a fresh one per duel and saved with it, so replays stay exact). `build.mjs` looks for `champions/index.ts`, which does not exist:
   write the adapter in `game/`, not in the league's folder. Mirror takes the last duel; the stand-in becomes a Club opponent.
3. Finish and check pacing (`node core/sim/pace.ts`), then the adversarial economy pass.
4. Art pass against `art/JURY.md`, then the first ten minutes and the great moments, looking at every screen.
5. Playtest rounds by agents who play through the browser until one finds nothing serious; then open the pull request (do not merge).
