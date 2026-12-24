import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { hash } from '../util.js';

/**
 * Instant previews without `npm install`: esbuild bundles the project's own source in
 * milliseconds, and every npm package is left as a bare import that an import map resolves
 * to esm.sh at the versions in package.json. React and react-dom are marked external inside
 * every CDN package, so the whole page shares one React instance (the classic "two Reacts,
 * hooks break" trap).
 *
 * Tailwind v4 is handled by the official browser build, which processes the project's CSS
 * (including @theme, @apply, @utility) in a <style type="text/tailwindcss"> block.
 */
export const CDN = (process.env.ATLAS_ESM_CDN ?? 'https://esm.sh').replace(/\/$/, '');
export const TAILWIND_BROWSER = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5';
const SHARED = ['react', 'react-dom'];
const NODE_BUILTINS = new Set(['fs', 'path', 'os', 'child_process', 'crypto', 'http', 'https', 'net', 'tls', 'zlib', 'stream', 'worker_threads', 'module', 'vm', 'dns', 'cluster']);

export interface BundleResult {
  ok: boolean;
  js: string;
  css: string;
  tailwind: boolean;
  importMap: { imports: Record<string, string> };
  cssLinks: string[];
  errors: { text: string; file?: string; line?: number; column?: number; lineText?: string }[];
  warnings: string[];
  missingDeps: string[];
  entry: string;
  ms: number;
  hash: string;
}

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function pkgName(spec: string) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function cleanVersion(v: string | undefined): string | undefined {
  if (!v) return undefined;
  if (/^(workspace:|file:|link:|git|http)/.test(v)) return undefined;
  const m = v.match(/\d+(\.\d+){0,2}(-[\w.]+)?/);
  if (!m) return v === 'latest' ? undefined : undefined;
  // `^1.2.3` → `^1.2.3` is a valid esm.sh semver range; keep caret/tilde semantics.
  return v.trim().replace(/\s+/g, '');
}

export function findEntry(dir: string): string {
  const html = path.join(dir, 'index.html');
  if (fs.existsSync(html)) {
    const m = fs.readFileSync(html, 'utf8').match(/<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/i);
    if (m && !/^https?:/.test(m[1])) {
      const rel = m[1].replace(/^\.?\//, '');
      if (fs.existsSync(path.join(dir, rel))) return rel;
    }
  }
  for (const c of ['src/main.tsx', 'src/main.jsx', 'src/main.ts', 'src/main.js', 'src/index.tsx', 'src/index.jsx', 'main.tsx', 'main.jsx', 'index.jsx', 'index.tsx', 'src/App.tsx']) {
    if (fs.existsSync(path.join(dir, c))) return c;
  }
  return '';
}

const cache = new Map<string, { key: string; result: BundleResult }>();

/** Cheap fingerprint of the source tree so unchanged projects skip rebuilding. */
function fingerprint(dir: string): string {
  const parts: string[] = [];
  const visit = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) visit(abs);
      else {
        const st = fs.statSync(abs);
        parts.push(`${abs}:${st.size}:${st.mtimeMs}`);
      }
    }
  };
  visit(dir);
  return hash(parts.join('|'));
}

export async function bundleProject(dir: string, opts: { env?: Record<string, string>; noCache?: boolean } = {}): Promise<BundleResult> {
  const key = fingerprint(dir);
  const hit = cache.get(dir);
  if (!opts.noCache && hit && hit.key === key) return hit.result;

  const t0 = Date.now();
  const entry = findEntry(dir);
  const pkg = readJson(path.join(dir, 'package.json')) ?? {};
  const deps: Record<string, string> = { ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) };
  const tsconfig = readJson(path.join(dir, 'tsconfig.json')) ?? readJson(path.join(dir, 'tsconfig.app.json'));
  const aliasPaths: Record<string, string[]> = tsconfig?.compilerOptions?.paths ?? {};

  const result: BundleResult = {
    ok: false,
    js: '',
    css: '',
    tailwind: false,
    importMap: { imports: {} },
    cssLinks: [],
    errors: [],
    warnings: [],
    missingDeps: [],
    entry,
    ms: 0,
    hash: key,
  };
  if (!entry) {
    result.errors.push({ text: 'No entry file found. Add index.html with <script type="module" src="/src/main.tsx"> or create src/main.tsx.' });
    return result;
  }

  const realDir = fs.realpathSync(dir);
  const externals = new Set<string>();
  const atlasPlugin: esbuild.Plugin = {
    name: 'atlas-preview',
    setup(build) {
      // "@/…" alias (shadcn and friends) and any tsconfig paths.
      build.onResolve({ filter: /^@\// }, (args) => {
        const target = (aliasPaths['@/*']?.[0] ?? 'src/*').replace(/\*$/, '');
        return build.resolve(`./${target}${args.path.slice(2)}`, { resolveDir: dir, kind: args.kind });
      });
      // Root-absolute imports ("/src/App.tsx").
      build.onResolve({ filter: /^\// }, (args) => {
        if (args.kind === 'entry-point' || args.path.startsWith(dir)) return undefined;
        if (args.kind === 'url-token') return { path: args.path, external: true };
        return build.resolve(`.${args.path}`, { resolveDir: dir, kind: args.kind });
      });
      // CSS @import "tailwindcss" → handled by the browser build.
      build.onResolve({ filter: /^tailwindcss($|\/)/ }, (args) => {
        if (args.kind === 'import-rule') {
          result.tailwind = true;
          return { path: 'tailwind', namespace: 'atlas-empty' };
        }
        return undefined;
      });
      // Bare package imports.
      build.onResolve({ filter: /^[^./]/ }, (args) => {
        if (args.path.startsWith('node:') || NODE_BUILTINS.has(args.path)) {
          return { errors: [{ text: `"${args.path}" is a Node.js module and can't run in the browser. Use the Atlas SDK (src/lib/atlas.ts) for data and AI instead.` }] };
        }
        const name = pkgName(args.path);
        if (args.path.endsWith('.css') || args.kind === 'import-rule') {
          const ver = cleanVersion(deps[name]);
          result.cssLinks.push(`https://cdn.jsdelivr.net/npm/${name}${ver ? `@${ver.replace(/^[\^~]/, '')}` : ''}${args.path.slice(name.length)}`);
          return { path: args.path, namespace: 'atlas-empty' };
        }
        if (!deps[name] && !SHARED.includes(name)) result.missingDeps.push(name);
        externals.add(args.path);
        return { path: args.path, external: true };
      });
      // An app may only pull in its own files, never something else on this machine.
      build.onLoad({ filter: /.*/, namespace: 'file' }, (args) => {
        const rel = path.relative(realDir, fs.realpathSync(args.path));
        if (!rel.startsWith('..') && !path.isAbsolute(rel)) return undefined;
        return { errors: [{ text: 'This file imports something outside the project folder, which is not allowed.' }] };
      });
      build.onLoad({ filter: /.*/, namespace: 'atlas-empty' }, () => ({ contents: '', loader: 'css' }));
    },
  };

  // Only the settings that change how code is read. Left to find tsconfig.json by itself, esbuild follows
  // "extends" to any file on this machine and quotes it in its errors.
  const { jsx, jsxImportSource, jsxFactory, jsxFragmentFactory, experimentalDecorators, useDefineForClassFields } = tsconfig?.compilerOptions ?? {};
  const compilerOptions = JSON.parse(JSON.stringify({ jsx, jsxImportSource, jsxFactory, jsxFragmentFactory, experimentalDecorators, useDefineForClassFields }));

  const envObj: Record<string, string | boolean> = { MODE: 'development', DEV: true, PROD: false, BASE_URL: '/' };
  for (const [k, v] of Object.entries(opts.env ?? {})) envObj[k] = v;

  try {
    const out = await esbuild.build({
      absWorkingDir: dir,
      entryPoints: [path.join(dir, entry)],
      bundle: true,
      write: false,
      outdir: '/__out',
      format: 'esm',
      target: 'es2022',
      jsx: 'automatic',
      jsxImportSource: 'react',
      // With source maps on, a sourceMappingURL comment can name any file on this machine and have it copied into the page.
      sourcemap: false,
      tsconfigRaw: { compilerOptions },
      logLevel: 'silent',
      metafile: false,
      loader: {
        '.png': 'dataurl',
        '.jpg': 'dataurl',
        '.jpeg': 'dataurl',
        '.gif': 'dataurl',
        '.webp': 'dataurl',
        '.avif': 'dataurl',
        '.svg': 'dataurl',
        '.woff': 'dataurl',
        '.woff2': 'dataurl',
        '.ttf': 'dataurl',
        '.mp3': 'dataurl',
        '.wav': 'dataurl',
        '.md': 'text',
        '.txt': 'text',
        '.csv': 'text',
      },
      define: {
        'import.meta.env': JSON.stringify(envObj),
        'process.env.NODE_ENV': '"development"',
      },
      plugins: [atlasPlugin],
    });
    for (const f of out.outputFiles) {
      if (f.path.endsWith('.js')) result.js = f.text;
      else if (f.path.endsWith('.css')) result.css = f.text;
    }
    result.warnings = out.warnings.slice(0, 20).map((w) => `${w.location?.file ?? ''}:${w.location?.line ?? ''} ${w.text}`);
    result.ok = true;
  } catch (e: any) {
    const errs: esbuild.Message[] = e?.errors ?? [];
    result.errors = errs.length
      ? errs.slice(0, 20).map((m) => ({ text: m.text, file: m.location?.file, line: m.location?.line, column: m.location?.column, lineText: m.location?.lineText }))
      : [{ text: String(e?.message ?? e) }];
  }

  // Import map: exact entries for every bare specifier the app uses.
  const sharedVer = (n: string) => cleanVersion(deps[n]) ?? '19';
  const reactVer = sharedVer('react').replace(/^[\^~]/, '');
  const reactDomVer = (cleanVersion(deps['react-dom']) ?? reactVer).replace(/^[\^~]/, '');
  const imports: Record<string, string> = {
    react: `${CDN}/react@${reactVer}`,
    'react/': `${CDN}/react@${reactVer}/`,
    'react-dom': `${CDN}/react-dom@${reactDomVer}?external=react`,
    'react-dom/client': `${CDN}/react-dom@${reactDomVer}/client?external=react`,
  };
  for (const spec of externals) {
    const name = pkgName(spec);
    if (SHARED.includes(name)) {
      if (spec === 'react/jsx-runtime' || spec === 'react/jsx-dev-runtime') imports[spec] = `${CDN}/react@${reactVer}/${spec.split('/')[1]}`;
      else if (spec.startsWith('react-dom/')) imports[spec] = `${CDN}/react-dom@${reactDomVer}/${spec.slice('react-dom/'.length)}?external=react`;
      continue;
    }
    const ver = cleanVersion(deps[name]);
    const sub = spec.slice(name.length);
    imports[spec] = `${CDN}/${name}${ver ? `@${ver}` : ''}${sub}?external=react,react-dom`;
  }
  result.importMap = { imports };
  result.missingDeps = [...new Set(result.missingDeps)];
  result.cssLinks = [...new Set(result.cssLinks)];
  result.ms = Date.now() - t0;
  cache.set(dir, { key, result });
  return result;
}

export function formatErrors(r: BundleResult): string {
  return r.errors
    .map((e) => `${e.file ? `${e.file}:${e.line}:${e.column} ` : ''}${e.text}${e.lineText ? `\n    ${e.lineText}` : ''}`)
    .join('\n');
}
