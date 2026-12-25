import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { readFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
export const ROOT = fileURLToPath(new URL('../../', import.meta.url)), SHOTS = ROOT + '.shots/'
mkdirSync(SHOTS, { recursive: true })
export const SIZES = { phone: { width: 390, height: 844 }, mac: { width: 1280, height: 800 } }
export const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
/** The one file, served from memory so storage behaves as it does on a site. */
export async function serve(file = ROOT + 'dist/half-the-city.html') { const s = http.createServer((q, r) => { if (q.url.split('?')[0] !== '/') { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(readFileSync(file)) }); await new Promise(r => s.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() } }
export function listen(page, name, errors) {
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|GL Driver|software WebGL|AudioContext/i.test(m.text()))) errors.push(name + ' ' + m.type() + ': ' + m.text().slice(0, 500)) })
  page.on('pageerror', e => errors.push(name + ' threw: ' + (e.stack || e.message).slice(0, 700)))
  page.on('request', q => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:|about:)/.test(q.url())) errors.push(name + ' asked the network for ' + q.url()) })
}
export const ready = p => p.waitForFunction(() => window.__hc && window.__hc.ui && !window.__veil, null, { timeout: 60000 })
export function checker() { let bad = 0; return { ok(x, what, more = '') { console.log((x ? 'ok   ' : 'FAIL ') + what + (more !== '' ? '  ' + more : '')); if (!x) bad++ ; return x }, get bad() { return bad } } }
