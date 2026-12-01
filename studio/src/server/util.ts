import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const now = () => Date.now();

/** Short, sortable, URL-safe ids: time prefix + randomness. */
export function id(prefix = '') {
  const t = Date.now().toString(36);
  const r = crypto.randomBytes(6).toString('base64url');
  return `${prefix}${t}${r}`.replace(/[-_]/g, 'x');
}

export function slugify(s: string, max = 48) {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'untitled'
  );
}

export function truncate(s: string, max: number, note = '…[truncated]') {
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.7);
  const tail = max - head;
  return `${s.slice(0, head)}\n${note} (${s.length - max} chars omitted)\n${s.slice(-tail)}`;
}

export function safeJson<T = unknown>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/**
 * Pulls the first JSON value out of a model reply. Models wrap JSON in prose or code fences
 * often enough that every structured call goes through this.
 */
export function extractJson<T = any>(text: string): T {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidates = [fence?.[1], text];
  for (const c of candidates) {
    if (!c) continue;
    const trimmed = c.trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      /* fall through */
    }
    const start = trimmed.search(/[[{]/);
    if (start === -1) continue;
    const open = trimmed[start];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(trimmed.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  throw new Error('Model did not return valid JSON');
}

/**
 * Resolves a model-supplied path inside `root`, refusing anything that escapes it —
 * including through symlinks. Model output is untrusted input.
 */
export function resolveInside(root: string, rel: string): string {
  const cleaned = rel.replace(/^[/\\]+/, '');
  const abs = path.resolve(root, cleaned);
  const rootReal = fs.realpathSync(root);
  const relToRoot = path.relative(root, abs);
  if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
    throw new Error(`Path escapes the workspace: ${rel}`);
  }
  // Walk up to the nearest existing ancestor and make sure its real path stays inside.
  let probe = abs;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw new Error(`Path escapes the workspace via a link: ${rel}`);
  }
  return abs;
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function hash(s: string) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

/** Run async work over items with bounded concurrency, preserving order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
