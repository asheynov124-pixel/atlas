// The iPhone failure of the first build: the phone refuses pictures while the page opens. The game must still come up.
// node tools/starved.mjs [file] [shot.png]
import { createRequire } from 'module'; const { chromium } = createRequire('/')('playwright');
const file = process.argv[2] || new URL('../dist/index.html', import.meta.url).pathname, b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 395, height: 859 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; window.__refused = 0; HTMLCanvasElement.prototype.getContext = function (...a) { if (performance.now() < 900 && this.width > 100 && !this.id) { window.__refused++; return null } return g.apply(this, a) } });
await p.goto('file://' + file); await p.waitForTimeout(2200); await p.touchscreen.tap(197, 390); await p.waitForTimeout(2500);
const r = await p.evaluate(() => { const c = document.getElementById('main'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return { refused: window.__refused, phase: window.__mw.app.state.phase, drawn: 4 * n / d.length } });
if (process.argv[3]) await p.screenshot({ path: process.argv[3] }); await b.close(); const ok = r.refused > 0 && r.phase === 'stall' && r.drawn > .4 && !errs.length; console.log(ok ? 'ok' : 'FAILED', r, errs.slice(0, 3)); process.exit(ok ? 0 : 1);
