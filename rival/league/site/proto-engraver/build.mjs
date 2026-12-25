// node build.mjs  ->  index.html, one file, nothing fetched at run time
import fs from 'node:fs'; import { createRequire } from 'node:module'; const here = new URL('./', import.meta.url); const require = createRequire(new URL('../../package.json', import.meta.url)); const { buildSync } = require('esbuild');
const rd = (f) => fs.readFileSync(new URL(f, here), 'utf8'), b64 = (f) => fs.readFileSync(new URL(f, here)).toString('base64');
const data = JSON.parse(rd(process.argv[2] ?? '../sample.json')); const proof = JSON.parse(rd('exhibition.json')); data.matches.push(proof);
const js = buildSync({ entryPoints: [new URL('src/main.ts', here).pathname], bundle: true, minify: true, write: false, format: 'iife', target: ['safari16', 'chrome110'], legalComments: 'none' }).outputFiles[0].text;
const css = rd('src/style.css').replace('%IMBUE%', b64('fonts/imbue-900.woff2')).replace('%INST%', b64('fonts/instrument.woff2'));
const out = rd('src/page.html').replace('/*CSS*/', () => css).replace('"DATA"', () => JSON.stringify(data).replace(/</g, '\\u003c')).replace('/*JS*/', () => js.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(new URL('index.html', here), out); console.log('index.html', (out.length / 1024).toFixed(0) + ' KB');
