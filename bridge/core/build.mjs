// node bridge/core/build.mjs <version>   bundles bridge/<version>/src/{index.html,main.js,style.css} into one file, bridge/<version>/index.html
import { build } from 'esbuild'; import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), v = process.argv[2], src = join(root, v, 'src');
const r = await build({ entryPoints: [join(src, 'main.js'), ...(existsSync(join(src, 'style.css')) ? [join(src, 'style.css')] : [])], outdir: '/out', write: false, bundle: true, minify: true, format: 'iife', target: 'es2022', loader: { '.woff2': 'dataurl', '.woff': 'dataurl', '.png': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl', '.svg': 'text', '.glsl': 'text', '.mp3': 'dataurl' }, legalComments: 'none' });
const of = e => r.outputFiles.filter(f => f.path.endsWith(e)).map(f => f.text).join('\n');
const html = readFileSync(join(src, 'index.html'), 'utf8').replace('</head>', () => `<style>${of('.css')}</style></head>`).replace('</body>', () => `<script>${of('.js').replace(/<\/script/gi, '<\\/script')}</script></body>`);
writeFileSync(join(root, v, 'index.html'), html); console.log(v, (html.length / 1024).toFixed(0) + ' KB');
