# Where this branch stands

A working note for `claude/atlas-audit`. Remove it before merging.

| Part | State |
|---|---|
| Proving Ground, poker coach | done, reviewed |
| Reading app rules (`src/`) | done, reviewed |
| Self-improving agent | done, tested |
| Proving Ground, trade governor and page | in progress |
| Wayfold, Jelly Loop, Atlas Code | in progress |
| Switchboard (4 parts), Sanctum (6 parts) | in progress |
| Earshot | early draft, stopped |
| Studio | not started |

Commits named "Work in progress, not reviewed" may be incomplete and may not build. Their tests arrive with the finished version.

## Running the checks

- `studio`: `npm ci && npm test && npm run typecheck`
- `switchboard`: `npm ci && npm test`
- `earshot`: `npm ci && npm test && npm run check`
- `wayfold`: `npm ci && npm test && npm run typecheck`
- `proving-ground`: `python3 -m unittest` in `schwab-copilot` and in `wsop-coach`, then `node proving-ground/apps/parity.mjs`
- `self-improving-agent`: `python3 -m unittest discover -s tests`
- `src`: `node --test "src/**/*.test.mjs"`
- `sanctum`: the "Sanctum iOS" workflow on GitHub (starts by itself on a push)
