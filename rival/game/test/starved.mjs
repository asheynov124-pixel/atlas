// node game/test/starved.mjs [chromium|webkit] [file]: opens the built game on machines that are short of everything.
// Chromium comes with Playwright; WebKit is Debian's WebKitGTK (packages webkit2gtk-driver and xvfb).
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), engine = process.argv[2] || 'chromium', file = resolve(root, process.argv[3] || 'dist/half-the-city.html')
const shots = process.env.SHOTS || ''; if (shots) mkdirSync(shots, { recursive: true })
const html = readFileSync(file, 'utf8'), wait = ms => new Promise(r => setTimeout(r, ms))
const COARSE = `var mm=window.matchMedia.bind(window);window.matchMedia=function(q){return /pointer: coarse/.test(q)?{matches:true,media:q,addEventListener:function(){},removeEventListener:function(){},addListener:function(){},removeListener:function(){}}:mm(q)};`
const WATCH = `window.__err=[];addEventListener('error',function(e){__err.push(String(e.message))});addEventListener('unhandledrejection',function(e){__err.push('rejected '+(e.reason&&e.reason.message||e.reason))});
var G=HTMLCanvasElement.prototype.getContext,T0=performance.now();window.__gl=[];var R=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=function(f){return R(function(t){f(t);window.__after&&window.__after()})};`
const wrap = body => `HTMLCanvasElement.prototype.getContext=function(k){var t=performance.now()-T0;${body};var g=G.apply(this,arguments);if(k==='webgl2'&&g&&__gl.indexOf(g)<0)__gl.push(g);return g};`
/** name, what is taken away, what must be true in the end: 'city' or 'note' */
const cases = [
  ['plain', wrap(''), 'city'],
  ['no 2d surfaces at first', wrap(`if(k==='2d'&&t<2500)return null`), 'city'],
  ['no 2d surfaces ever', wrap(`if(k==='2d')return null`), 'city'],
  ['webgl refused at first', wrap(`if(k==='webgl2'&&t<1500)return null`), 'city'],
  ['webgl always refused', wrap(`if(k==='webgl2')return null`), 'note'],
  ['no webgl2 at all', wrap(`if(k==='webgl2')return null`) + `delete window.WebGL2RenderingContext;`, 'note'],
  ['surface taken while opening', wrap('') + `var cut=setInterval(function(){if(__gl[0]){clearInterval(cut);setTimeout(function(){var x=__gl[0].getExtension('WEBGL_lose_context');x&&x.loseContext()},350)}},20);`, 'city'],
  ['surface taken later, never returned', wrap(''), 'city', `(function(){var g=__gl[__gl.length-1],x=g.getExtension('WEBGL_lose_context');x.loseContext();return 1})()`],
  ['surface taken later and handed back', wrap(''), 'city', `(function(){var g=__gl[__gl.length-1],x=g.getExtension('WEBGL_lose_context');x.loseContext();setTimeout(function(){x.restoreContext()},500);return 1})()`],
  ['no size at first', wrap(''), 'city', '', true],
  ['no storage', `['localStorage','sessionStorage','indexedDB'].forEach(function(k){Object.defineProperty(window,k,{get:function(){throw new DOMException('no','SecurityError')}})});` + wrap(''), 'city'],
]
const only = process.env.ONLY, list = only ? cases.filter(c => c[0].includes(only)) : cases
const server = createServer((q, s) => {
  const m = /^\/(host|game)\/(\d+)/.exec(q.url); s.setHeader('content-type', 'text/html; charset=utf-8'); if (!m) { s.statusCode = 404; return s.end() }
  const c = list[+m[2]]
  if (m[1] === 'game') return s.end(html.replace('<head>', () => `<head><script>${COARSE + WATCH + c[1]}</script>`))
  // the game lives in a frame, as it does on its page; here the frame may have no size for a while
  s.end(`<!DOCTYPE html><body style="margin:0;background:#000"><iframe id="f" src="/game/${m[2]}" style="border:0;width:390px;height:${c[4] ? 0 : 844}px;${c[4] ? 'width:0' : ''}"></iframe>${c[4] ? `<script>setTimeout(function(){f.style.width='390px';f.style.height='844px'},1800)</script>` : ''}`)
}).listen(0, '127.0.0.1')
await new Promise(r => server.once('listening', r)); const base = 'http://127.0.0.1:' + server.address().port

async function chromium() {
  const { chromium } = createRequire(import.meta.url)('playwright'), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  return { open: async url => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage(); await p.goto(url); return { run: js => p.evaluate(js), shot: f => p.screenshot({ path: f }), tap: (x, y) => p.mouse.click(x, y), end: () => c.close() } }, end: () => b.close(), lanes: 3 }
}
async function webkit() {
  const kids = [], port = 4500 + (process.pid % 400), disp = ':' + (90 + process.pid % 9), x = spawn('Xvfb', [disp, '-screen', '0', '1500x1000x24'], { stdio: 'ignore' }); kids.push(x); await wait(700)
  const d = spawn('WebKitWebDriver', ['--port=' + port], { stdio: 'ignore', env: { ...process.env, DISPLAY: disp, LIBGL_ALWAYS_SOFTWARE: '1', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', no_proxy: '*' } }); kids.push(d); await wait(900)
  const call = async (m, p, b) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: m, body: b === undefined ? undefined : JSON.stringify(b) }), j = await r.json(); if (j.value && j.value.error) throw new Error(j.value.error + ': ' + j.value.message); return j.value }
  return { open: async url => {
    const o = await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } }), s = '/session/' + o.sessionId
    await call('POST', s + '/window/rect', { width: 460, height: 960 }).catch(() => 0); await call('POST', s + '/url', { url })
    return { run: js => call('POST', s + '/execute/sync', { script: 'return ' + js, args: [] }), shot: async f => writeFileSync(f, Buffer.from(await call('GET', s + '/screenshot'), 'base64')), tap: (a, b) => call('POST', s + '/actions', { actions: [{ type: 'pointer', id: 'p', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: a, y: b, duration: 0 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }), end: () => call('DELETE', s) }
  }, end: () => kids.forEach(k => k.kill()), lanes: 1 }
}
const drv = await (engine === 'webkit' ? webkit() : chromium())
// Is there a picture? Read the canvas in the same breath as a frame, before the browser may clear it.
const LOOK = `(function(){var w=document.getElementById('f').contentWindow,d=w.document,n=d.getElementById('trouble'),c=d.getElementById('city'),v=d.getElementById('veil');if(!w.__peek){w.__peek={lit:0};w.__after=function(){try{var c=d.getElementById('city'),g=w.__gl[w.__gl.length-1];if(!g||g.isContextLost()||g.canvas!==c){w.__peek.lit=-1;return}var W=g.drawingBufferWidth,H=g.drawingBufferHeight,b=new w.Uint8Array(4),s=0;g.bindFramebuffer(g.FRAMEBUFFER,null);for(var i=0;i<24;i++){g.readPixels((W*(i%6+.5)/6)|0,(H*((i/6|0)+.5)/4)|0,1,1,g.RGBA,g.UNSIGNED_BYTE,b);s+=(b[0]+b[1]+b[2])>14}w.__peek.lit=s;w.__peek.size=W+'x'+H}catch(e){w.__peek.lit=-2}}}return {note:n&&!n.hidden?n.querySelector('p').textContent:'',veil:!!(v&&!v.classList.contains('gone')),lit:w.__peek.lit,size:w.__peek.size,err:w.__err||[],gl:(w.__gl||[]).length}})()`
let bad = 0, at = 0
async function lane() {
  while (at < list.length) {
    const i = at++, [name, , want, later] = list[i], t0 = Date.now(); let p, o = {}, ok = false, after = !later, seen = 0
    try {
      p = await drv.open(base + '/host/' + i)
      while (Date.now() - t0 < 45000) {
        await wait(700); o = await p.run(LOOK)
        ok = want === 'note' ? o.note.length > 30 : !o.note && !o.veil && o.lit > 8; if (!ok) { seen = 0; continue }
        if (!after) { after = true; await p.run(later.replace(/__gl/g, `document.getElementById('f').contentWindow.__gl`)); await wait(200); ok = false; continue }
        if (++seen > 2) break; ok = false
      }
      if (shots) await p.shot(`${shots}/${engine}-${name.replace(/\W+/g, '-')}.png`)
    } catch (e) { o.err = [...(o.err || []), 'TEST ' + e.message.slice(0, 200)] }
    const faults = (o.err || []).filter(e => want === 'city' || !/WebGL|surface|offered/i.test(e)); if (!ok || faults.length) bad++
    console.log(ok && !faults.length ? 'ok  ' : 'FAIL', engine, name.padEnd(36), ((Date.now() - t0) / 1000).toFixed(1) + 's', o.size || '-', o.note ? JSON.stringify(o.note) : '', faults.length ? faults.join(' | ') : '', ok ? '' : JSON.stringify(o)); await p?.end().catch(() => 0)
  }
}
await Promise.all(Array.from({ length: drv.lanes }, lane)); await drv.end(); server.close(); console.log(bad ? bad + ' of ' + list.length + ' failed' : 'all ' + list.length + ' pass'); process.exit(bad ? 1 : 0)
