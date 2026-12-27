// Gets the browser that Atlas tests apps with (about 200 MB on disk). Run once per machine: npm run install-browser
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const cli = path.join(path.dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js');
const root = process.platform === 'linux' && process.getuid?.() === 0;
// Where Atlas runs as root, the browser runs as "nobody", who can't look inside root's own folder.
if (root) process.env.PLAYWRIGHT_BROWSERS_PATH ??= process.env.ATLAS_BROWSER_DIR ?? '/opt/atlas-browser';
const r = spawnSync(process.execPath, [cli, 'install', '--only-shell', ...(root ? ['--with-deps'] : []), 'chromium'], { stdio: 'inherit' });
process.exit(r.status ?? 1);
