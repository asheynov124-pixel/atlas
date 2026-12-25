import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const dev = process.argv.includes('--dev')
const r = await build({ entryPoints: ['game/app.ts'], bundle: true, write: false, format: 'iife', target: ['safari15.4', 'chrome100'], minify: !dev, sourcemap: dev ? 'inline' : false, loader: { '.css': 'text', '.svg': 'text', '.glsl': 'text', '.html': 'text', '.json': 'json' }, legalComments: 'none' })
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')
const html = readFileSync('game/index.html', 'utf8').replace('<!--APP-->', () => `<script>${js}</script>`)
mkdirSync('dist', { recursive: true })
writeFileSync('dist/half-the-city.html', html)
console.log('dist/half-the-city.html', (html.length / 1024).toFixed(0) + ' KB')
