import { unzipSync } from 'fflate';
import path from 'node:path';

/**
 * Safe archive extraction for imported repositories.
 * Never trusts entry names: traversal (`../`), absolute paths and drive letters are rejected.
 * Skips dependency folders, build output, lockfiles and large binaries, and caps totals so a
 * hostile or gigantic repo cannot fill the disk.
 */
export const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.svelte-kit', '.turbo', '.vercel', '.output', 'coverage', '.cache', '__pycache__', '.venv', 'venv', '.idea', '.vscode']);
export const SKIP_FILES = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|\.DS_Store|Thumbs\.db)$/;
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|svgz|mp4|mov|webm|mp3|wav|ogg|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|rar|7z|exe|dll|so|dylib|wasm|psd|ai|sketch|fig)$/i;

export interface ExtractOptions {
  stripTop?: boolean;
  /** Only keep entries under this sub-directory (after stripping), re-rooted to it. */
  subdir?: string;
  maxFiles?: number;
  maxTotal?: number;
  maxBinary?: number;
  maxText?: number;
}

export interface ExtractResult {
  files: Record<string, Uint8Array>;
  skipped: string[];
  rejected: string[];
  total: number;
  truncated: boolean;
}

export function safeEntryPath(name: string): string | null {
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) return null;
  const parts = n.split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) return null;
  const norm = path.posix.normalize(parts.join('/'));
  if (norm.startsWith('..') || path.posix.isAbsolute(norm)) return null;
  return norm;
}

export function shouldSkip(rel: string, size: number, opts: Required<Pick<ExtractOptions, 'maxBinary' | 'maxText'>>): string | null {
  const segs = rel.split('/');
  if (segs.slice(0, -1).some((s) => SKIP_DIRS.has(s))) return 'dependency/build folder';
  if (SKIP_FILES.test(rel)) return 'lockfile';
  if (BINARY.test(rel) && size > opts.maxBinary) return 'large binary';
  if (!BINARY.test(rel) && size > opts.maxText) return 'large file';
  return null;
}

export function extractZip(buf: Uint8Array, opts: ExtractOptions = {}): ExtractResult {
  const o = { stripTop: true, maxFiles: 1500, maxTotal: 30 * 1024 * 1024, maxBinary: 1024 * 1024, maxText: 600 * 1024, ...opts };
  const skipped: string[] = [];
  const rejected: string[] = [];
  let total = 0;
  let count = 0;
  let truncated = false;

  // Determine the common top folder (GitHub zipballs wrap everything in "owner-repo-sha/").
  let top: string | null = null;
  if (o.stripTop) {
    const names: string[] = [];
    unzipSync(buf, {
      filter: (f) => {
        names.push(f.name);
        return false;
      },
    });
    const firsts = new Set(names.map((n) => n.replace(/\\/g, '/').split('/')[0]));
    if (firsts.size === 1 && names.every((n) => n.includes('/'))) top = [...firsts][0];
  }
  const sub = o.subdir ? safeEntryPath(o.subdir) : null;

  const mapName = (name: string): string | null => {
    let n = name.replace(/\\/g, '/');
    if (top && n.startsWith(`${top}/`)) n = n.slice(top.length + 1);
    if (!n || n.endsWith('/')) return '';
    const safe = safeEntryPath(n);
    if (safe === null) return null;
    if (sub) {
      if (!safe.startsWith(`${sub}/`)) return '';
      return safe.slice(sub.length + 1);
    }
    return safe;
  };

  const out = unzipSync(buf, {
    filter: (f) => {
      const rel = mapName(f.name);
      if (rel === null) {
        rejected.push(f.name);
        return false;
      }
      if (!rel) return false;
      const why = shouldSkip(rel, f.originalSize, o);
      if (why) {
        skipped.push(`${rel} (${why})`);
        return false;
      }
      if (count >= o.maxFiles || total + f.originalSize > o.maxTotal) {
        truncated = true;
        skipped.push(`${rel} (limit reached)`);
        return false;
      }
      count++;
      total += f.originalSize;
      return true;
    },
  });
  const files: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(out)) {
    const rel = mapName(name);
    if (rel) files[rel] = data;
  }
  return { files, skipped, rejected, total, truncated };
}

/** Apply the same skip rules to a file listing (used when downloading file-by-file). */
export function filterListing(entries: { path: string; size: number }[], opts: ExtractOptions = {}) {
  const o = { maxFiles: 1500, maxTotal: 30 * 1024 * 1024, maxBinary: 1024 * 1024, maxText: 600 * 1024, ...opts };
  const keep: { path: string; size: number }[] = [];
  const skipped: string[] = [];
  const sub = o.subdir ? safeEntryPath(o.subdir) : null;
  let total = 0;
  let truncated = false;
  for (const e of entries) {
    const safe = safeEntryPath(e.path);
    if (!safe) continue;
    if (sub && !safe.startsWith(`${sub}/`)) continue;
    const rel = sub ? safe.slice(sub.length + 1) : safe;
    const why = shouldSkip(rel, e.size, o);
    if (why) {
      skipped.push(`${rel} (${why})`);
      continue;
    }
    if (keep.length >= o.maxFiles || total + e.size > o.maxTotal) {
      truncated = true;
      continue;
    }
    total += e.size;
    keep.push({ path: safe, size: e.size });
  }
  return { keep, skipped, total, truncated };
}
