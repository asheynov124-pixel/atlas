// node build.mjs [data.json] [out.html]  ->  one file, nothing fetched at run time.
// Without arguments: ../league.json if the league has been written, otherwise sample.json, into index.html.
import fs from 'node:fs'; import { createRequire } from 'node:module'; const here = new URL('./', import.meta.url); const require = createRequire(new URL('../../package.json', import.meta.url)); const { buildSync, build } = require('esbuild');
const rd = (f) => fs.readFileSync(new URL(f, here), 'utf8'), b64 = (f) => fs.readFileSync(new URL(f, here)).toString('base64'), has = (f) => fs.existsSync(new URL(f, here));
const src = process.argv[2] ? new URL(process.argv[2], 'file://' + process.cwd() + '/') : new URL(has('../league.json') ? '../league.json' : 'sample.json', here); const data = JSON.parse(fs.readFileSync(src, 'utf8'));
// Sections written by others join in when their file exists and compiles; until then the page works without them.
const good = []; for (const n of ['story', 'history', 'tree', 'play']) { if (!has(`src/${n}.ts`)) { console.log(`(no ${n} section yet)`); continue; } try { buildSync({ entryPoints: [new URL(`src/${n}.ts`, here).pathname], bundle: true, write: false, format: 'esm', logLevel: 'silent' }); good.push(n); } catch (e) { console.log(`section ${n} left out: ${String(e.message).split('\n')[1] ?? e.message}`); } }
const sections = { name: 'sections', setup(b) { b.onResolve({ filter: /^sections$/ }, () => ({ path: 'sections', namespace: 'sections' })); b.onLoad({ filter: /.*/, namespace: 'sections' }, () => ({ contents: good.map((n) => `import * as ${n} from './${n}.ts';`).join('') + `export default {${good.join(',')}};`, resolveDir: new URL('src', here).pathname, loader: 'ts' })); } };
const js = (await build({ entryPoints: [new URL('src/main.ts', here).pathname], bundle: true, minify: true, write: false, format: 'iife', target: ['safari16', 'chrome110'], legalComments: 'none', plugins: [sections] })).outputFiles[0].text;
const extra = fs.readdirSync(new URL('src', here)).filter((f) => f.endsWith('.css') && f !== 'style.css').sort(); // sections may bring their own sheet
const css = ['style.css', ...extra].map((f) => rd('src/' + f)).join('\n').replace('%IMBUE%', b64('fonts/imbue-900.woff2')).replace('%INST%', b64('fonts/instrument.woff2'));
const out = rd('src/page.html').replace('/*CSS*/', () => css).replace('"DATA"', () => JSON.stringify(data).replace(/</g, '\\u003c')).replace('/*JS*/', () => js.replace(/<\/script/g, '<\\/script'));
// the embedded faces carry plain letters only
const plain = out.replace(/é/g, 'e').replace(/É/g, 'E').replace(/\\xe9/g, 'e');
const to = process.argv[3] ? new URL(process.argv[3], 'file://' + process.cwd() + '/') : new URL('index.html', here); fs.writeFileSync(to, plain); console.log(to.pathname, (out.length / 1024).toFixed(0) + ' KB, sections:', good.join(' ') || 'none');
