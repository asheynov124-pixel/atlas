# The Bridge: where it was left

Paused on December 25, 2026 (UTC), before any of the four versions was built. There is no page to open yet.

## What exists

Only the shared groundwork in `core/`:

- `snapshot.json`: the repository's public state (67 pull requests, 52 branches), read on December 25 at 04:17 UTC. `snapshot.mjs` takes a new one.
- `bridge.js`: turns that into a list of builds, says why each needs you or is stuck, suggests what to do next, drafts instructions to copy, remembers what you set aside or ranked, and refreshes from GitHub. The rules are written in words at the top of the file.
- `bridge.test.mjs`: six tests, all passing. Run `npm install`, then `npm test`.
- `build.mjs`: meant to bundle a version into one HTML file. Never run, because there was no version to bundle.

A live refresh worked once from the build machine, but through its signed-in connection. It has not been tried from a browser or without a sign-in.

## The four teams

No team was started, so none had decided anything or produced any work. These are only the starting points from the brief:

| Team | Starting point | Progress |
|---|---|---|
| 1. A place | A 3D command deck where each build is a vessel and its motion shows its health | Not started |
| 2. A presence | Almost no screen; speaks, listens, shows one thing at a time; best on a phone | Not started |
| 3. A paper of record | A typeset morning edition about the fleet, with actions in the margins | Not started |
| 4. A machine | One physical-feeling instrument with dials, switches and lamps | Not started |

## What the snapshot showed under these rules

19 open pull requests: 8 need a decision, 16 are stuck (some are both), and 11 branches hold work that never got a pull request.

## Picking it up

1. Take a fresh snapshot (`node core/snapshot.mjs`, needs the `gh` tool).
2. Some builds still get poor names taken from their branch, such as "Clever Turing" for Proving Ground. Fix them in `NAMES` in `bridge.js`.
3. Give each team its own folder (`bridge/<version>/src/`), keep the teams blind to each other, then judge, revise and compare.
