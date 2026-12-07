// Copies the browser libraries the front end uses out of node_modules into
// public/vendor, so the app serves everything itself and never loads code
// from another site. Run with `npm run vendor` after updating them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'public', 'vendor');

const files = [
  ['@xterm/xterm/lib/xterm.js', 'xterm.js'],
  ['@xterm/xterm/css/xterm.css', 'xterm.css'],
  ['@xterm/addon-fit/lib/addon-fit.js', 'addon-fit.js'],
  ['marked/lib/marked.umd.js', 'marked.js'],
  ['dompurify/dist/purify.min.js', 'purify.js'],
];

fs.mkdirSync(out, { recursive: true });
const versions = {};
for (const [from, to] of files) {
  const source = path.join(root, 'node_modules', from);
  let text = fs.readFileSync(source, 'utf8');
  // Source maps are not shipped; drop the pointers so browsers do not ask.
  text = text.replace(/\n\/\/# sourceMappingURL=.*$/gm, '').replace(/\n\/\*# sourceMappingURL=.*\*\/$/gm, '');
  fs.writeFileSync(path.join(out, to), text);
  const pkgName = from.startsWith('@') ? from.split('/').slice(0, 2).join('/') : from.split('/')[0];
  versions[pkgName] = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', pkgName, 'package.json'), 'utf8')).version;
  console.log(`  ${to}  <-  ${pkgName}@${versions[pkgName]}`);
}
fs.writeFileSync(path.join(out, 'VERSIONS.json'), JSON.stringify(versions, null, 2) + '\n');
