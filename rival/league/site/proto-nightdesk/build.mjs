// node build.mjs -> index.html (one file, no network)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const here = path.dirname(fileURLToPath(import.meta.url)); const require = createRequire(path.join(here, '../../package.json')); const esbuild = require('esbuild');
const data = process.argv[2] || path.join(here, 'src/pinned-sample.json');
const js = (await esbuild.build({ entryPoints: [path.join(here, 'src/main.ts')], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, legalComments: 'none' })).outputFiles[0].text;
const css = (await esbuild.transform(fs.readFileSync(path.join(here, 'src/style.css'), 'utf8'), { loader: 'css', minify: true })).code.replace('FONT64', fs.readFileSync(path.join(here, 'fonts/archivo-subset.woff2')).toString('base64'));
const json = JSON.stringify(JSON.parse(fs.readFileSync(data, 'utf8'))).replace(/</g, '\\u003c');
const html = fs.readFileSync(path.join(here, 'src/page.html'), 'utf8').replace('/*CSS*/', () => css).replace('/*DATA*/', () => json).replace('/*JS*/', () => js.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(path.join(here, 'index.html'), html); console.log('index.html', (html.length / 1024).toFixed(0) + ' KB');
