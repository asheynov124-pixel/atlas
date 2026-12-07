# Atlas Code

A control plane for coding agents: one fast web, desktop and mobile interface for Claude Code,
Codex, OpenCode and other agents running on your own machine.

> **Unofficial fork.** Atlas Code is based on the T3 Code source code
> ([pingdotgg/t3code](https://github.com/pingdotgg/t3code), commit `4cf5a219`). It is not
> affiliated with, endorsed by, or maintained by T3 Tools, Inc. See [NOTICE.md](./NOTICE.md).

## Run it from source

Needs Node.js 22.16+ (upstream pins 26.13.1 for development) and pnpm 12.

```bash
cd atlas-code
pnpm install
pnpm exec vp run --filter t3 build
node apps/server/dist/bin.mjs serve --port 3773 --host 127.0.0.1
```

Then open the URL it prints. You also need one coding agent installed and signed in, for
example Claude Code (`claude auth login`) or Codex (`codex login`).

## What changed from upstream

- **Branding:** the product name and the logo glyph are Atlas Code's. Internal identifiers
  (`@t3tools/*` packages, `T3CODE_*` variables, the `t3` command) are unchanged for now.
- **Telemetry is off.** Upstream sends usage analytics to T3's servers by default. This fork
  sends nothing unless you set `T3CODE_TELEMETRY_ENABLED=true` with your own
  `T3CODE_TELEMETRY_KEY` and `T3CODE_TELEMETRY_HOST`.
- **Removed:** upstream's vendored `.repos/` reference checkouts (regenerate with
  `vp run sync:repos`) and its git history.

## Still pointing at T3

These still use T3's hosted services or branding. Change them before distributing a build:

- T3 Connect relay, hosted web app (`app.t3.codes`), update and install URLs (`t3.codes`).
- Desktop auto-update and "Open releases" (point at upstream GitHub releases).
- Raster app icons (`.icns`, store screenshots) and `apps/marketing`, T3's website.
- Bundle IDs, the `t3` CLI name and npm package names.

## License

MIT, see [LICENSE](./LICENSE). T3 Tools, Inc.'s copyright notice is kept as the license
requires.
