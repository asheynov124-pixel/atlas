# UI architecture (canvas 2D, one file per concern)
Rules live in src/core (docs/CONTRACT.md). UI reads `view(state)` and events, sends actions. Never edit another team's file; ask by leaving a line in docs/NOTES-<yourteam>.md.

- `src/main.js` starts everything. `src/ui/app.js` owns the loop: input unlock, `step/act/view/drainEvents`, routing phase -> screen, saves (localStorage, double-buffered with checksum: run + profile), pause, settings, audio update, story picks. It exposes one object to all screens:
  `app = { state, v (this frame's view), profile, act(action), events (this frame's array), audio, story, go(name, params), settings, runInfo, toast(text) }`
- `src/ui/kit.js` canvas, units, touch regions, keys, tweens. READ IT, it is short. All drawing in design units (`kit.L`): portrait W=390+, landscape H=900 (W 1100+). Both must be composed, not just scaled.
- A **screen** is `export default { enter(app, params){}, leave(app){}, draw(app, c, L, t, dt){}, key(app, code, down, ev){ return true if used } }`. `draw` paints and registers `region(...)`s each frame. Overlays (draft, toll result, stop) are drawn over the stall stage: call `stage.drawBackdrop(app, c, L, t)` first.

| file | exports |
|---|---|
| src/art/ink.js | drawing library (done) |
| src/art/stage.js | `stage`: paper, moon (with toll), held-back sea (closer as time runs out), sand, crowd queue, plank, per act print; `stage.draw(app,c,L,t,layer)`, `stage.drawBackdrop` |
| src/art/fx.js | `fx`: coin bursts, numbers that slam, stamps, ink splats, shake, inversion, glass shards, confetti of paper; `fx.on(event, app)`, `fx.draw(c, L, t, dt)` |
| src/art/bottle.js | glass, ring marks, gold line, tell cracks, `drawBottle(c, v, t, {ware})`; calls wares contents |
| src/art/wares.js | `WARE_ART[id] = { icon(c), contents(c, fillY, t, slosh, g), silhouette(c) }` for all ten wares. icon box 0..100 square. contents drawn inside the glass's inner clip in bottle-local units (see reference/d_things.js drawStorm) |
| src/art/backers/<id>.js | `export default { id, w, h, bake(scale), draw(c, t, {mood, talk, gust}), bust(c) }`. mood: 'idle' 'pleased' 'sour' 'laugh'. Origin bottom right corner of the figure; faces LEFT; local box about 420 wide x 620 tall, plus `drawSmall` for a head-only medallion in a 100x100 box |
| src/art/charms.js | `drawCharm(c, perkId, t, {jerk, gilded})` in a 76x94 box hung from (35,0): one distinct object per perk |
| src/art/bosses.js | `BOSS_ART[id] = { bake(scale), draw(c, L, t, view.boss, phase), poster(c) }` full-screen presence |
| src/art/folk.js | the crowd: 16+ customers, sprites at three sizes, `patron` close-ups |
| src/ui/stall.js draft.js lane.js stop.js toll.js over.js dawn.js title.js pause.js | screens |
| src/audio/index.js | `createAudio()` (composer) |
| src/story/ | lines and selector (writers) |

Looking at your work: `node tools/build.mjs /tmp/x.html` then `node tools/shot.mjs /tmp/x.html /tmp/prefix 2500` and Read both PNGs. For a single module make your own small harness html in the scratchpad with esbuild (loader .woff2=dataurl). URL flags for app.js: `?seed=x&auto=1&speed=4&phase=draft&leg=5&perks=a,b&boss=glut&screen=dawn&act=3` jump straight to a situation for screenshots and tests.
Git: commit only your own paths: `git add <paths> && git commit -m "Moonwrack: ..." -- <paths> && git push origin claude/roguelite-tycoon`. On index.lock or a rejected push, wait and retry (`git pull --no-rebase --no-edit` if behind). Never stash, reset, checkout, rebase or `git add -A`. Every commit message ends with:
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01AaaLXXJyGMfrxnWzupVTeJ
