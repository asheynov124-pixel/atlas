# HALF THE CITY: how the pieces fit

One persistent city, two moguls, a river between them. Real seconds are game seconds. A game day is 240 s.
The core (`rival/core`) is the only truth. Nothing in `game/` keeps rules of its own.

```
core/solo.ts      Game, commands (tap build upgrade calm renovate bid setRunner drawRail turnEra setCharter answer),
                  preview, leak, loopBeats, advance, fastForward -> Report with frames, pack/unpack
core/finale.ts    createFinale / advanceFinale: the last duel as a Game
game/types.ts     shared types (below)              owner: lead
game/city/*       WebGL2 city, class City           owner: city team
game/ui/*         DOM interface over the canvas     owner: interface team
game/voices.ts    every word a character says       owner: writer
game/audio.ts     CityAudio                         owner: composer
game/app.ts       loop, clock, saving, wiring       owner: app lead
build.mjs         bundles to rival/dist/half-the-city.html (one file, no network)
```

## Art direction, held everywhere
Seen from an aircraft at blue hour. **Lit windows are income.** Yours are warm amber, the rival's cold mercury blue,
the ordinary city is dark slate with a few sleepy windows. Money is a thread of light running home along the streets.
Paper things (deeds, photographs, telegrams, a newspaper, a tear-off stub) lie on top of the night: cream stock,
oxblood ink, dark type. Serif display: Didot / "Bodoni 72" / "Hoefler Text" / "Noto Serif Display" / Georgia.
Words, not icons, wherever a word fits; drawn glyphs where it does not. Never emoji, never glassy cards, never pills
in rows, never a default control, no purple, no neon cyberpunk. Money reads "48.3 million". Text at least 13 px on a phone,
tap targets at least 44 px, safe-area insets respected, prefers-reduced-motion respected.

See `art/JURY.md` for what the jury demanded; it is binding.

## Rules for code
TypeScript, erasable syntax, no dependencies, bundled by esbuild. No Math.random or Date in anything that affects the core.
60 fps on an iPhone: no per-frame allocation storms, no layout thrash; the interface updates text at most 5 times a second
except the money figure. Only edit files you own; ask the lead by saying so in your report.
