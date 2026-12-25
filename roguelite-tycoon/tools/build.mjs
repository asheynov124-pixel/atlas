// Bundles src/ into one self-contained dist/index.html (fonts inlined, no network).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'dist/index.html');
const common = { bundle: true, minify: true, write: false, target: ['safari15', 'chrome100'], logLevel: 'warning',
  loader: { '.woff2': 'dataurl', '.svg': 'text', '.glsl': 'text' }, legalComments: 'none' };
const js = (await build({ ...common, entryPoints: [join(root, 'src/main.js')], format: 'iife' })).outputFiles[0].text;
const css = (await build({ ...common, entryPoints: [join(root, 'src/style.css')] })).outputFiles[0].text;
const html = readFileSync(join(root, 'src/index.html'), 'utf8')
  .replace('/*CSS*/', () => css).replace('/*JS*/', () => js.replace(/<\/script/gi, '<\\/script'));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB`);
