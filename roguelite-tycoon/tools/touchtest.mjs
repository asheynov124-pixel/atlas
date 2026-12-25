// Real taps, holds and keys with no debug flags. node tools/touchtest.mjs <html> <outPrefix>
import { createRequire } from 'node:module'; import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const pw = createRequire('/')('playwright'); const [file, out] = process.argv.slice(2); const b = await pw.chromium.launch();
async function go(name, o, mac) {
  const ctx = await b.newContext(o), p = await ctx.newPage(); let errs = 0; p.on('pageerror', e => { errs++; console.log(name, 'PAGEERROR', e.message) });
  const url = pathToFileURL(resolve(file)).href, W = o.viewport.width, H = o.viewport.height; await p.goto(url); await p.waitForTimeout(1800); await p.screenshot({ path: `${out}-${name}-0title.png` });
  const st = () => p.evaluate(() => { const a = window.__mw && window.__mw.app, v = a && a.v; return v ? { ph: v.phase, money: Math.round(v.money), pours: v.stats && v.stats.pours, sales: v.stats && v.stats.sales, crowd: v.crowd, leg: v.leg && v.leg.i + 1, left: v.leg && Math.round(v.leg.left / 1000), n: v.wares && v.wares.map(w => w.count).slice(0, 4) } : null });
  const down = (x, y) => p.mouse.move(x, y).then(() => p.mouse.down()), up = () => p.mouse.up();
  for (let i = 0; i < 6; i++) { const s = await st(); if (s && s.ph === 'stall') break; await down(W * .5, H * .45); await p.waitForTimeout(60); await up(); await p.waitForTimeout(1200) } console.log(name, 'entered', JSON.stringify(await st()));
  await p.screenshot({ path: `${out}-${name}-1start.png` });
  for (let i = 0; i < 16; i++) { if (mac) await p.keyboard.down('Space'); else await down(W * .42, H * .6); for (let k = 0; k < 60; k++) { await p.waitForTimeout(16); if (await p.evaluate(() => { const v = window.__mw.app.v; return v.phase !== 'stall' || (v.bottle.pos >= (v.customer && v.customer.trueLo || 1.02)) })) break } if (mac) await p.keyboard.up('Space'); else await up(); await p.waitForTimeout(260); if (mac && i % 4 === 3) await p.keyboard.press('Digit1'); if (!mac && i % 4 === 3) { await down(W * .15, H * .91); await p.waitForTimeout(60); await up(); await p.waitForTimeout(150) } }
  const a = await st(); console.log(name, 'after 16 pours', JSON.stringify(a)); await p.screenshot({ path: `${out}-${name}-2play.png` });
  await p.waitForTimeout(400); await p.reload(); await p.waitForTimeout(1800); await p.screenshot({ path: `${out}-${name}-3reload.png` }); console.log(name, 'after reload', JSON.stringify(await st()), 'errors', errs); await ctx.close();
}
await Promise.all([go('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, false), go('mac', { viewport: { width: 1440, height: 900 } }, true)]); await b.close();
