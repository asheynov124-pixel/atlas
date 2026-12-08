// Packs the Earshot source into a compact, deploy-ready tree (TS -> minified ESM JS).
//   node scripts/pack.mjs <source dir> <output dir> [--with-dev]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const SRC = path.resolve(process.argv[2] ?? '.');
const OUT = path.resolve(process.argv[3] ?? 'deploy');
const withDev = process.argv.includes('--with-dev');
const require = createRequire(path.join(SRC, 'package.json'));
const esbuild = require('esbuild');
fs.rmSync(OUT, { recursive: true, force: true });
const dirs = ['api', 'server', 'shared', 'src', 'public'];
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(path.join(SRC, d), { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } };
dirs.forEach(walk);
files.push('index.html', 'vite.config.ts', path.join('scripts', 'icons.mjs'));
for (const rel of files) {
  if (rel === path.join('server', 'dev.ts') && !withDev) continue;
  if (rel.startsWith('public' + path.sep) && rel.endsWith('.png')) continue; // drawn at build time by scripts/icons.mjs
  const abs = path.join(SRC, rel);
  let outRel = rel, data = fs.readFileSync(abs);
  if (/\.tsx?$/.test(rel)) {
    const r = esbuild.transformSync(data.toString(), { loader: rel.endsWith('x') ? 'tsx' : 'ts', format: 'esm', jsx: 'automatic', target: 'es2022', minify: true, keepNames: true, legalComments: 'none' });
    data = Buffer.from(r.code.replace(/\\u([0-9A-Fa-f]{4})/g, (m, x) => String.fromCharCode(parseInt(x, 16)))); outRel = rel.replace(/\.tsx?$/, '.js');
  } else if (rel.endsWith('.css')) {
    data = Buffer.from(esbuild.transformSync(data.toString(), { loader: 'css', minify: true }).code);
  } else if (rel === 'index.html') {
    data = Buffer.from(data.toString().replace('/src/main.tsx', '/src/main.js'));
  }
  fs.mkdirSync(path.dirname(path.join(OUT, outRel)), { recursive: true });
  fs.writeFileSync(path.join(OUT, outRel), data);
}
const vercel = JSON.parse(fs.readFileSync(path.join(SRC, 'vercel.json'), 'utf8'));
vercel.functions = { 'api/index.js': vercel.functions['api/index.ts'] };
fs.writeFileSync(path.join(OUT, 'vercel.json'), JSON.stringify(vercel));
const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
pkg.scripts = { build: pkg.scripts.build };
pkg.devDependencies = { '@vitejs/plugin-react': pkg.devDependencies['@vitejs/plugin-react'], vite: pkg.devDependencies.vite };
fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify(pkg, null, 1));
let total = 0; const list = [];
const walk2 = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk2(p); else { const s = fs.statSync(p).size; total += s; list.push([path.relative(OUT, p), s]); } } };
walk2(OUT);
console.log(list.length, 'files,', total, 'bytes');
