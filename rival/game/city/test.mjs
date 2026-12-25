// node game/city/test.mjs [build | shot <out.png> <w> <h> <dpr> <query> [js after ready]]   bundles to the scratch folder, never into dist
import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url)), out = process.env.CITY_OUT || '/tmp/half-city-test'
mkdirSync(out, { recursive: true }); await build({ entryPoints: [resolve(here, 'test.ts')], bundle: true, format: 'iife', target: ['safari15.4', 'chrome100'], outfile: out + '/bundle.js', logLevel: 'warning' }); copyFileSync(resolve(here, 'test.html'), out + '/test.html')
const [cmd, png, w = '390', h = '844', dpr = '1', q = '', js = ''] = process.argv.slice(2)
if (cmd === 'shot') {
  const { chromium } = await import('playwright').catch(async () => { const { createRequire } = await import('node:module'); const { execSync } = await import('node:child_process'); return createRequire(execSync('npm root -g').toString().trim() + '/x.js')('playwright') })
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr }); p.on('console', m => { if (m.type() === 'error' || process.env.LOG) console.log(m.text()) }); p.on('pageerror', e => console.log('page', e.message))
  await p.goto('file://' + out + '/test.html?clean=1&hold=1&' + q); await p.waitForFunction('window.ready||window.failed', null, { timeout: 55000 }); const f = await p.evaluate('window.failed'); if (f) { console.log(f); process.exitCode = 1 } else { await p.evaluate('step(400);step(400);step(50)'); if (js) { const r = await p.evaluate(js); if (r !== undefined) console.log(JSON.stringify(r)) } await p.evaluate('step(30)'); console.log(JSON.stringify(await p.evaluate('city.stats()'))); await p.screenshot({ path: png }) } await b.close()
}
