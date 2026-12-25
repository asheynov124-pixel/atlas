# Half the City: where it stands

A long tycoon game in one night city. One file: `dist/half-the-city.html` (`node build.mjs`). Kept live as a private page; keep updating the same page.

## Works and is checked
- Core rules, four ages, seven rivals, saves, homecoming: `node --test core/test/*.test.ts` (31), `node game/test/unit.ts`.
- Pacing on simulated players: `node core/sim/pace.ts`, targets and results in `core/sim/PACING.md`, including what an adversary found.
- The league's bots (`game/league.ts`): seven Club members and Mirror as the last opponent. Mirror is a strong boss, not a league champion. Every duel, resume and replay gets a Mirror with an empty memory, so replays are exact.
- Phones short of memory: `node game/test/starved.mjs chromium|webkit` (11 cases). WebKit is Debian's WebKitGTK (`webkit2gtk-driver`, `xvfb`), not iOS.
- The whole evening with real taps: `node game/test/play.mjs phone|mac <steps>`. Do not pick `begin` by name; it is already pressed. No graphics card here, so frame rates mean nothing.

## Not done or not known
- Never opened on a real iPhone. Nobody has listened to the score. No person has played it for days.
- Art notes still open in `art/JURY.md`: rain or snow, fire engines and crowds, headquarters flag.
- Emptying a till always opens its deed. Replay markers are narrow for a thumb. Long event answers wrap.
- Away for 30 days takes 1 to 2.5 s to work out, in slices.
- Stronger league bots (Actuary, Meridian) are not packaged yet; when they are, add them in `game/league.ts`.
