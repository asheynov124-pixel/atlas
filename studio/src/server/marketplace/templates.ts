import path from 'node:path';
import { createProjectFromFiles } from '../builder/projects.js';
import { run } from '../db.js';
import { id } from '../util.js';
import { downloadFiles, listTree, rawText, zipball, type TreeEntry } from './github.js';
import { extractZip, filterListing } from './zip.js';
import { MarketError } from './types.js';

/**
 * Importing a frontend template from GitHub into a new Builder project.
 * Picks the app folder in monorepos, detects the framework, and explains preview limits for
 * non-Vite stacks (Next.js, Nuxt, SvelteKit…) — they still import and export fine.
 */
export interface FrameworkInfo {
  framework: string;
  previewable: boolean;
  note?: string;
}

export function detectFramework(pkgJson: string | undefined, files: string[]): FrameworkInfo {
  let deps: Record<string, string> = {};
  try {
    const p = JSON.parse(pkgJson ?? '{}');
    deps = { ...(p.dependencies ?? {}), ...(p.devDependencies ?? {}) };
  } catch {
    /* no package.json */
  }
  const has = (d: string) => d in deps;
  const hasFile = (re: RegExp) => files.some((f) => re.test(f));
  if (has('next')) return { framework: 'Next.js', previewable: false, note: 'Next.js apps use server rendering and file-based routing, which the instant preview can’t run. The code imported fine: ask the builder to “convert this to a Vite React app” for live preview, or export it and run `npm run dev`.' };
  if (has('nuxt')) return { framework: 'Nuxt', previewable: false, note: 'Nuxt apps need their own dev server. Export and run `npm run dev`, or ask the builder to port it to Vite + React.' };
  if (has('@sveltejs/kit')) return { framework: 'SvelteKit', previewable: false, note: 'SvelteKit needs its own dev server; the instant preview supports Vite + React projects.' };
  if (has('astro')) return { framework: 'Astro', previewable: false, note: 'Astro sites build with Astro’s compiler; export and run `npm run dev` to preview.' };
  if (has('@remix-run/react') || has('react-router') && has('@react-router/dev')) return { framework: 'Remix / React Router', previewable: false, note: 'Framework-mode React Router needs its own server; ask the builder to convert to a plain Vite SPA for instant preview.' };
  if (has('vue')) return { framework: 'Vue', previewable: false, note: 'Vue single-file components need the Vue compiler; export to run it, or ask the builder to port it to React.' };
  if (has('svelte')) return { framework: 'Svelte', previewable: false, note: 'Svelte components need the Svelte compiler; export to run it.' };
  if (has('react-scripts')) return { framework: 'Create React App', previewable: true, note: 'Create React App project — it previews if it has an index.html entry; the builder can migrate it to Vite.' };
  if (has('vite') && has('react')) return { framework: 'Vite + React', previewable: true };
  if (has('react')) return { framework: 'React', previewable: true };
  if (hasFile(/^index\.html$/)) return { framework: 'Static HTML', previewable: true };
  return { framework: 'Unknown', previewable: false, note: 'No package.json or index.html found at the app root.' };
}

/** In a monorepo, choose the folder that most looks like the web app. */
export function pickAppDir(paths: string[]): string {
  const set = new Set(paths);
  const dirs = new Set<string>(['']);
  for (const p of paths) {
    if (p.endsWith('package.json') || p.endsWith('index.html')) dirs.add(path.posix.dirname(p) === '.' ? '' : path.posix.dirname(p));
  }
  const score = (d: string) => {
    const pre = d ? `${d}/` : '';
    if (d.split('/').some((s) => ['node_modules', 'examples', 'example', 'test', 'tests', 'docs', '.github'].includes(s))) return -100;
    let s = 0;
    if (set.has(`${pre}package.json`)) s += 3;
    if (set.has(`${pre}index.html`)) s += 5;
    if ([...set].some((p) => p.startsWith(`${pre}vite.config.`))) s += 5;
    if ([...set].some((p) => p.startsWith(`${pre}src/`))) s += 2;
    if (/(^|\/)(web|app|frontend|client|site|www|dashboard)$/.test(d)) s += 2;
    if (d.startsWith('apps/')) s += 1;
    if (d.startsWith('packages/')) s -= 2;
    s -= d.split('/').filter(Boolean).length * 0.5;
    return s;
  };
  let best = '';
  let bestScore = -Infinity;
  for (const d of dirs) {
    const sc = score(d);
    if (sc > bestScore) {
      best = d;
      bestScore = sc;
    }
  }
  return best;
}

export interface TemplatePlan {
  subdir: string;
  files: TreeEntry[];
  skipped: number;
  total: number;
  framework: FrameworkInfo;
}

export async function planTemplate(owner: string, repo: string, ref: string, subdir?: string): Promise<TemplatePlan> {
  const tree = await listTree(owner, repo, ref);
  const dir = subdir ?? pickAppDir(tree.map((t) => t.path));
  const { keep, skipped, total } = filterListing(tree, { subdir: dir || undefined });
  let pkg: string | undefined;
  try {
    pkg = await rawText(owner, repo, ref, `${dir ? `${dir}/` : ''}package.json`);
  } catch {
    /* no package.json */
  }
  const rel = keep.map((k) => (dir ? k.path.slice(dir.length + 1) : k.path));
  return { subdir: dir, files: keep, skipped: skipped.length, total, framework: detectFramework(pkg, rel) };
}

export async function installTemplate(opts: { owner: string; repo: string; ref: string; name?: string; description?: string; subdir?: string; onProgress?: (msg: string) => void }) {
  const { owner, repo, ref } = opts;
  const say = opts.onProgress ?? (() => {});
  say('Planning import…');
  const plan = await planTemplate(owner, repo, ref, opts.subdir);
  if (!plan.files.length) throw new MarketError('Nothing to import — the repository has no usable files.');
  let files: Record<string, Buffer | Uint8Array> = {};
  let via = 'archive';
  say(`Downloading ${owner}/${repo} archive…`);
  const zip = await zipball(owner, repo, ref).catch(() => null);
  if (zip) {
    const r = extractZip(new Uint8Array(zip), { stripTop: true, subdir: plan.subdir || undefined });
    if (r.rejected.length) say(`Rejected ${r.rejected.length} unsafe path(s) in the archive.`);
    files = r.files;
  } else {
    via = 'file-by-file';
    say(`Archive unavailable — downloading ${plan.files.length} files individually…`);
    const got = await downloadFiles(owner, repo, ref, plan.files.map((f) => f.path), (d, t) => {
      if (d % 10 === 0 || d === t) say(`Downloaded ${d}/${t} files`);
    });
    for (const [p, b] of Object.entries(got)) files[plan.subdir ? p.slice(plan.subdir.length + 1) : p] = b;
  }
  if (!Object.keys(files).length) throw new MarketError('Download produced no files.');
  say(`Creating project with ${Object.keys(files).length} files…`);
  const project = createProjectFromFiles(
    opts.name || repo,
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)])),
    { description: opts.description, template: `github:${owner}/${repo}`, source: `https://github.com/${owner}/${repo}${plan.subdir ? `/tree/${ref}/${plan.subdir}` : ''}` },
  );
  run(
    'INSERT INTO installs (id, kind, name, source, meta, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    id('ins_'),
    'template',
    `${owner}/${repo}`,
    `https://github.com/${owner}/${repo}`,
    JSON.stringify({ projectId: project.id, framework: plan.framework.framework, files: Object.keys(files).length, via, subdir: plan.subdir }),
    Date.now(),
  );
  return { projectId: project.id, files: Object.keys(files).length, framework: plan.framework.framework, note: plan.framework.note, via, subdir: plan.subdir };
}
