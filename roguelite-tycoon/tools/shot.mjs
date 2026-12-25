// Usage: node tools/shot.mjs <file.html> <outPrefix> [waitMs]   -> <outPrefix>-phone.png, <outPrefix>-mac.png; prints console errors
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const require = createRequire('/');
let pw; try { pw = require('playwright'); } catch { pw = createRequire(import.meta.url)('playwright'); }
const [file, prefix, wait = '2500'] = process.argv.slice(2);
const b = await pw.chromium.launch();
for (const [n, o] of [['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['mac', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }]]) {
  const p = await (await b.newContext(o)).newPage();
  p.on('pageerror', e => console.log(n, 'PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log(n, 'CONSOLE', m.text()));
  await p.goto(pathToFileURL(resolve(file)).href); await p.waitForTimeout(+wait);
  await p.screenshot({ path: `${prefix}-${n}.png` });
}
await b.close();
