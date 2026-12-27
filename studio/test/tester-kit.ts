/** Shared by the tester's tests, which are in two files so they run side by side. */
import { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-testkit-'));
// Its own temporary folder, so what is left behind can be checked while other tests run. The browser's own user must be able to get in.
fs.chmodSync(dir, 0o755);
process.env.TMPDIR = dir;
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
const browser = '/opt/pw-browsers/chromium';
process.env.ATLAS_CHROMIUM = fs.existsSync(browser) ? browser : 'off';
export const skip = fs.existsSync(browser) ? false : 'no browser on this machine';
const { ensureDirs } = await import('../src/server/config.ts');
ensureDirs();
const { app } = await import('../src/server/index.ts');
const { createProjectFromFiles } = await import('../src/server/builder/projects.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** No libraries, so nothing has to come from the web. */
export const make = (name: string, body: string, script: string, style = '') =>
  createProjectFromFiles(name, { 'index.html': `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>button{min-height:44px}${style}</style></head><body>${body}<script type="module" src="/src/main.ts"></script></body></html>`, 'src/main.ts': script }).id;
export const call = async (method: string, url: string) => {
  const r = await app.request(`/api${url}`, { method, headers: { 'x-atlas': '1' } });
  return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer() } as { status: number; body: any };
};
export const tested = async (pid: string) => {
  const s = await call('POST', `/tests/app/${pid}`);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  for (;;) {
    const t = (await call('GET', `/tests/app/${pid}`)).body.tests[0];
    if (t.status !== 'working') return t;
    await new Promise((r) => setTimeout(r, 200));
  }
};
