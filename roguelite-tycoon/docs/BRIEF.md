# Brief: a roguelite tycoon

**Promise:** from one coin to an empire in about twenty-five minutes, never the same way twice, and always one more run.
Mix the squeeze-and-release satisfaction of a clicker (AdVenture Capitalist) with the pull of a run-based game (Hades).

## Must have
1. Runs of 20-30 minutes, from tapping for single coins to absurd wealth. The first minute must feel wonderful.
2. Choices that build a style. Perks come from a cast of **backers** with strong personalities, each pushing a different way to get rich. At least 60 perks with real RULE CHANGES (not percentage bonuses), combining into wild, sometimes broken, always readable combinations.
3. A route through the run: branching deals, markets, gambles, crises. Some of what lies ahead is visible; the player chooses their risk.
4. Bosses made of money, not monsters: a crash, a strike, a hostile takeover, a rival who copies your build. Each attacks HOW you earn and is beaten by changing how you play.
5. Losing moves things forward: permanent unlocks, new starting characters, a story told between runs by people who remember what you did last time, rising difficulty for masters.
6. Real skill: a good player wins far more often than a random one; several different builds must be able to win.
7. One thumb on an iPhone; mouse or keys on a Mac. Saving that cannot lose progress; a run can be left halfway and resumed.

## Look and sound
- Something a real studio would ship, with one deliberate art direction that code renders superbly (canvas 2D / WebGL / SVG, no image generators, no external assets except embedded open-licence fonts).
- BANNED: cubes, toy low-poly, blocky children's-game look, emoji icons, stock mobile-game buttons, purple gradients, generic dark-mode-dashboard cards, generic AI-app look.
- Characters need faces or silhouettes with presence.
- Music and sound are synthesised in code (WebAudio) and build with your wealth.
- Every big moment has weight: numbers, light, motion and sound together.
- Must never be mistaken for our sibling game, a long incremental tycoon about a growing CITY and a rival mogul. So: no city skylines, no city-building, no modern corporate mogul setting.

## Hard constraints
- One self-contained HTML file, offline, opens on iPhone Safari and Mac browsers. 60fps on a phone.
- Rules live in a separate, seeded, deterministic core with no DOM, so thousands of runs can be simulated.
- No law or courtroom themes. No real people or brands. No secrets or personal details (public repository).
- No paid services. Work only inside `roguelite-tycoon/`.
