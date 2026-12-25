import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const r = await build({ entryPoints: ['game/rough/app.ts'], bundle: true, write: false, format: 'iife', target: ['safari15.4'], minify: true, loader: { '.css': 'text', '.glsl': 'text', '.json': 'json' } })
mkdirSync('dist', { recursive: true })
writeFileSync('dist/half-the-city-rough.html', readFileSync('game/rough/index.html', 'utf8').replace('<!--APP-->', () => `<script>${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`))
