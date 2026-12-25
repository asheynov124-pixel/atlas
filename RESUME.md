# Where this branch stands

A working note for `claude/atlas-audit`. Remove it before merging. Work stopped on 25 December 2026 at 05:05 UTC. **Not ready to merge.**

| Part | State |
|---|---|
| Proving Ground, poker coach | done, reviewed |
| Reading app rules (`src/`) | done, reviewed |
| Self-improving agent | complete, tested; last changes not reviewed again |
| Proving Ground, trade governor and page | complete, tested; follow-up from review to do |
| Wayfold | complete, tested; follow-up from review to do |
| Jelly Loop | complete, tested; follow-up from review to do |
| Harbor (Sanctum's Mac half) | complete, tested; not reviewed |
| Switchboard, spending and connections | complete, tested; follow-up from review to do |
| Switchboard, page / scheduled work | complete in parts; the document-saving code of the two has to be combined |
| Switchboard, sign-in and terminal | in progress |
| Sanctum app | in progress; does not build yet; mirror, storage and studio parts only partly here |
| Earshot | early draft of the sign-in part only |
| Atlas Code, Studio | not started |

Commits named "Work in progress, not reviewed" may be incomplete and may not build.

## Running the checks

- `switchboard`: `npm ci && npm test`
- `earshot`: `npm ci && npm test && npm run check`
- `wayfold`: `npm ci && npm test && npm run typecheck`
- `proving-ground`: `python3 -m unittest` in `schwab-copilot` and in `wsop-coach`, then `node proving-ground/apps/parity.mjs`
- `self-improving-agent`: `python3 -m unittest discover -s tests`
- `jelly-loop`: `node --test jelly-loop/tools/*.test.mjs`
- `src`: `node --test "src/**/*.test.mjs"`
- `sanctum`: the "Sanctum iOS" workflow on GitHub (starts by itself on a push)
