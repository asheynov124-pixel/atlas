// node build.mjs [--dev]: everything into one file, dist/half-the-city.html. No network, no other files.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs'
import { dirname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = dirname(fileURLToPath(import.meta.url)), dev = process.argv.includes('--dev'), strict = process.argv.includes('--strict')
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) || 'dist/half-the-city.html'
const stood = []
/** Is a piece finished enough to bundle: does everything it imports by path exist? */
const gaps = (file, seen = new Set()) => {
  if (seen.has(file)) return []
  seen.add(file)
  if (!existsSync(file)) return [relative(root, file)]
  if (!file.endsWith('.ts')) return []
  return [...readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\b(?!\s+type\b)[^'"\n]*?(?:from\s*)?['"](\.[^'"]+)['"]/gm)].flatMap(m => gaps(resolve(dirname(file), m[1]), seen))
}
const pieces = {
  name: 'pieces',
  setup(b) {
    // League bots, when that team's folder is there: rival/champions/index.ts (or .js, .mjs) exporting `league` or `champions`.
    b.onResolve({ filter: /^virtual:league$/ }, () => ({ path: 'league', namespace: 'league' }))
    b.onLoad({ filter: /.*/, namespace: 'league' }, () => {
      const f = ['index.ts', 'index.js', 'index.mjs'].map(x => resolve(root, 'champions', x)).find(existsSync)
      if (!f) return { contents: 'export const league = []', loader: 'js' }
      return { contents: `import * as m from ${JSON.stringify(f)}; const x = m.league || m.champions || m.default || []; export const league = Array.isArray(x) ? x : Object.entries(x).map(([id, b]) => ({ id, ...b }))`, loader: 'js', resolveDir: root }
    })
    // While a lead's piece is not there yet, a stub from game/test/ stands in, loudly.
    b.onResolve({ filter: /^\.\/(city\/city|ui\/ui|audio|fallback-champion)\.(ts|json)$/ }, a => {
      const want = resolve(a.resolveDir, a.path)
      const missing = gaps(want)
      if (!missing.length) return null
      const stub = resolve(root, 'game/test/stub-' + a.path.split('/').pop())
      stood.push(relative(root, want) + (missing[0] === relative(root, want) ? '' : ' (waits for ' + missing.join(', ') + ')')); return { path: stub }
    })
  },
}
const r = await build({
  absWorkingDir: root, entryPoints: ['game/app.ts'], bundle: true, write: false, format: 'iife', target: ['safari15.4', 'chrome100'], minify: !dev, sourcemap: dev ? 'inline' : false, charset: 'utf8', metafile: true,
  loader: { '.css': 'text', '.svg': 'text', '.glsl': 'text', '.vert': 'text', '.frag': 'text', '.html': 'text', '.json': 'json', '.woff2': 'dataurl', '.png': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' }, legalComments: 'none', plugins: [pieces], logLevel: 'warning',
})
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
const page = readFileSync(resolve(root, 'game/index.html'), 'utf8')
if (!page.includes('<!--APP-->')) throw new Error('game/index.html has lost its <!--APP--> mark')
// The waiting screen carries the title mark with its lights off, drawn by the interface's own lettering, in the title's own place.
let front = page
const letters = resolve(root, 'game/ui/moments/lettering.ts')
if (existsSync(letters)) {
  try {
    const m = await build({ entryPoints: [letters], bundle: true, write: false, format: 'esm', target: 'es2022' })
    const { titleMark } = await import('data:text/javascript;base64,' + Buffer.from(m.outputFiles[0].text).toString('base64'))
    front = page.replace(/<!--MARK-->[\s\S]*?<!--\/MARK-->/, () => '<div class="mark">' + titleMark({ plain: '#5d7296' }) + '</div>')
  } catch (e) { console.warn('the waiting screen keeps its plain title:', e.message) }
}
const icon = resolve(root, 'game/icon.png')
if (existsSync(icon)) front = front.replace('<!--ICON-->', () => `<link rel="apple-touch-icon" href="data:image/png;base64,${readFileSync(icon).toString('base64')}">`)
const html = front.replace('<!--APP-->', () => `<script>${js}</script>`)
const outside = html.match(/\b(?:src|href)\s*=\s*["']?https?:|url\(\s*["']?https?:|@import|\bfetch\(|XMLHttpRequest/g)
if (outside) { console.error('reaches outside itself:', [...new Set(outside)].join('  ')); process.exitCode = 1 }
const file = resolve(root, out)
mkdirSync(dirname(file), { recursive: true })
writeFileSync(file + '.tmp', html); renameSync(file + '.tmp', file)
const big = {}
for (const o of Object.values(r.metafile.outputs)) for (const [k, v] of Object.entries(o.inputs)) { const d = k.split('/').slice(0, k.startsWith('game/') ? 2 : 1).join('/'); big[d] = (big[d] || 0) + v.bytesInOutput }
console.log(relative(root, file), (html.length / 1024).toFixed(0) + ' KB  ', Object.entries(big).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + ' ' + (v / 1024).toFixed(0)).join(', '))
if (stood.length) { console.warn('STAND-INS USED for ' + stood.join(', ')); if (strict) process.exitCode = 2 }
