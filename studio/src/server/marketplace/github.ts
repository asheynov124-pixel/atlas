import { getSecret } from '../secrets.js';
import { mapLimit } from '../util.js';
import { MarketError, type MarketItem } from './types.js';

/**
 * GitHub access for the Marketplace, built to keep working when parts of GitHub are
 * unreachable or rate limited:
 *   metadata  → REST /repos  → search `repo:o/r`  → ungh.cc
 *   file list → git trees API → jsDelivr data API
 *   file body → raw.githubusercontent.com → jsDelivr CDN
 *   archives  → REST zipball → codeload → (per-file download via the above)
 * Responses are cached in memory for 10 minutes; rate-limit headers are tracked so the UI
 * can say exactly when search becomes available again.
 */
const API = 'https://api.github.com';
const UA = 'AtlasStudio-Marketplace/0.1';
const TTL = 10 * 60_000;
const MAX = 300;

const cache = new Map<string, { at: number; value: unknown }>();
function cacheGet<T>(k: string): T | undefined {
  const e = cache.get(k);
  if (!e) return undefined;
  if (Date.now() - e.at > TTL) {
    cache.delete(k);
    return undefined;
  }
  cache.delete(k);
  cache.set(k, e); // LRU bump
  return e.value as T;
}
function cacheSet(k: string, value: unknown) {
  cache.set(k, { at: Date.now(), value });
  while (cache.size > MAX) cache.delete(cache.keys().next().value!);
}
export function clearGithubCache() {
  cache.clear();
}

export const rateLimits: Record<string, { limit: number; remaining: number; reset: number }> = {};

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
export function validRepo(owner: string, repo: string) {
  return NAME.test(owner) && NAME.test(repo) && !['.', '..'].includes(owner) && !['.', '..'].includes(repo);
}

export interface RepoRef {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}

/** Accepts github.com URLs (repo, /tree/<ref>/<path>, /blob/…), "owner/repo", or git URLs. */
export function parseRepoUrl(input: string): RepoRef {
  let s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  s = s.replace(/^git@github\.com:/, 'https://github.com/');
  let m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/]+)\/([^/#?]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?/i);
  if (!m) m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/) as RegExpMatchArray | null;
  if (!m) throw new MarketError('Paste a GitHub URL like https://github.com/owner/repo');
  const [, owner, repo, ref, path] = m;
  if (!validRepo(owner, repo)) throw new MarketError('That does not look like a valid GitHub repository name');
  const cleanPath = path ? decodeURIComponent(path).replace(/^\/+/, '') : undefined;
  if (cleanPath && cleanPath.split('/').some((p) => p === '..')) throw new MarketError('Invalid path');
  return { owner, repo, ref: ref ? decodeURIComponent(ref) : undefined, path: cleanPath };
}

/** When the saved token is rejected we fall back to anonymous access for a while. */
export const tokenState = { rejectedAt: 0 };
function usableToken() {
  const t = getSecret('github');
  if (!t || Date.now() - tokenState.rejectedAt < 10 * 60_000) return undefined;
  return t;
}

function headers(accept = 'application/vnd.github+json', anonymous = false): Record<string, string> {
  const token = anonymous ? undefined : usableToken();
  return { accept, 'user-agent': UA, 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

function noteRate(res: Response) {
  const resource = res.headers.get('x-ratelimit-resource');
  if (!resource) return;
  rateLimits[resource] = {
    limit: Number(res.headers.get('x-ratelimit-limit') ?? 0),
    remaining: Number(res.headers.get('x-ratelimit-remaining') ?? 0),
    reset: Number(res.headers.get('x-ratelimit-reset') ?? 0) * 1000,
  };
}

export class GithubBlocked extends Error {}

export async function gh<T = any>(path: string, opts: { accept?: string; cache?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const key = `gh:${opts.accept ?? ''}:${path}`;
  if (opts.cache !== false) {
    const hit = cacheGet<T>(key);
    if (hit !== undefined) return hit;
  }
  let res = await fetch(`${API}${path}`, { headers: headers(opts.accept), signal: opts.signal ?? AbortSignal.timeout(25_000) });
  if (res.status === 401 && usableToken()) {
    // Expired or invalid token: remember that, and retry anonymously.
    tokenState.rejectedAt = Date.now();
    res = await fetch(`${API}${path}`, { headers: headers(opts.accept, true), signal: opts.signal ?? AbortSignal.timeout(25_000) });
  }
  noteRate(res);
  if (!res.ok) {
    let msg = '';
    try {
      msg = ((await res.json()) as any)?.message ?? '';
    } catch {
      /* ignore */
    }
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(res.headers.get('x-ratelimit-reset') ?? 0) * 1000;
      const secs = Math.max(1, Math.round((reset - Date.now()) / 1000));
      throw new MarketError(
        `GitHub rate limit reached — try again in ${secs}s.${getSecret('github') ? '' : ' Add a GitHub token in Settings to raise the limit (10 → 30 searches/min, 60 → 5,000 requests/hour).'}`,
        429,
      );
    }
    if (res.status === 404) throw new MarketError(`Not found on GitHub: ${path.split('?')[0]}`, 404);
    if (res.status === 401)
      throw new MarketError(
        tokenState.rejectedAt && Date.now() - tokenState.rejectedAt < 10 * 60_000
          ? 'GitHub rejected the saved token, and this request needs one (code search). Update the GitHub token in Settings.'
          : 'This GitHub search needs a token — add a GitHub token in Settings.',
        401,
      );
    if (res.status === 403) throw new GithubBlocked(msg || `GitHub refused ${path} (403)`);
    if (res.status === 422) throw new MarketError(`GitHub could not run that search: ${msg}`, 422);
    throw new MarketError(`GitHub error ${res.status}: ${msg}`, 502);
  }
  const ct = res.headers.get('content-type') ?? '';
  const value = (ct.includes('json') ? await res.json() : await res.text()) as T;
  if (opts.cache !== false) cacheSet(key, value);
  return value;
}

export function repoToItem(r: any, type: MarketItem['type'] = 'template'): MarketItem {
  const [owner, repo] = String(r.full_name).split('/');
  return {
    id: `gh:${r.full_name}`,
    type,
    name: r.name,
    description: r.description ?? '',
    owner,
    repo,
    ref: r.default_branch,
    url: r.html_url ?? `https://github.com/${r.full_name}`,
    homepage: r.homepage || undefined,
    stars: r.stargazers_count,
    license: r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : (r.license?.name ?? undefined),
    updatedAt: r.pushed_at ?? r.updated_at,
    topics: r.topics ?? [],
    language: r.language ?? undefined,
    image: `https://opengraph.githubassets.com/1/${r.full_name}`,
    avatar: r.owner?.avatar_url,
  };
}

/** Repository metadata with fallbacks. */
export async function repoInfo(owner: string, repo: string): Promise<MarketItem> {
  if (!validRepo(owner, repo)) throw new MarketError('Invalid repository');
  try {
    return repoToItem(await gh(`/repos/${owner}/${repo}`));
  } catch (e) {
    if (e instanceof MarketError && e.status === 404) throw e;
    // blocked / rate limited / network: fall through to the alternatives
  }
  try {
    const s = await gh(`/search/repositories?q=${encodeURIComponent(`repo:${owner}/${repo}`)}`);
    if (s.items?.[0]) return repoToItem(s.items[0]);
  } catch {
    /* fall through */
  }
  const u = await fetch(`https://ungh.cc/repos/${owner}/${repo}`, { signal: AbortSignal.timeout(15_000) });
  if (!u.ok) throw new MarketError(`Could not reach GitHub for ${owner}/${repo}`, 502);
  const j: any = (await u.json()).repo;
  return {
    id: `gh:${owner}/${repo}`,
    type: 'template',
    name: repo,
    description: j?.description ?? '',
    owner,
    repo,
    ref: j?.defaultBranch ?? 'main',
    url: `https://github.com/${owner}/${repo}`,
    stars: j?.stars,
    updatedAt: j?.pushedAt,
    image: `https://opengraph.githubassets.com/1/${owner}/${repo}`,
  };
}

export interface TreeEntry {
  path: string;
  size: number;
}

/** Every file (blob) in the repo at `ref`. */
export async function listTree(owner: string, repo: string, ref: string): Promise<TreeEntry[]> {
  const key = `tree:${owner}/${repo}@${ref}`;
  const hit = cacheGet<TreeEntry[]>(key);
  if (hit) return hit;
  let out: TreeEntry[] | null = null;
  try {
    const t = await gh(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { cache: false });
    out = (t.tree ?? []).filter((e: any) => e.type === 'blob').map((e: any) => ({ path: e.path, size: e.size ?? 0 }));
  } catch (e) {
    if (e instanceof MarketError && e.status === 404) throw e;
  }
  if (!out) {
    const res = await fetch(`https://data.jsdelivr.com/v1/packages/gh/${owner}/${repo}@${encodeURIComponent(ref)}?structure=flat`, {
      signal: AbortSignal.timeout(30_000),
      headers: { 'user-agent': UA },
    });
    if (!res.ok) throw new MarketError(`Could not list files of ${owner}/${repo} (${res.status})`, 502);
    const j: any = await res.json();
    out = (j.files ?? []).map((f: any) => ({ path: String(f.name).replace(/^\//, ''), size: f.size ?? 0 }));
  }
  cacheSet(key, out);
  return out!;
}

/** One file's bytes. */
export async function rawFile(owner: string, repo: string, ref: string, path: string): Promise<Buffer> {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  const urls = [
    `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${enc}`,
    `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${encodeURIComponent(ref)}/${enc}`,
  ];
  let last = '';
  for (const u of urls) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': UA } });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      last = `${res.status}`;
      if (res.status === 404) continue;
    } catch (e) {
      last = (e as Error).message;
    }
  }
  throw new MarketError(`Could not download ${path} (${last})`, 502);
}

export async function rawText(owner: string, repo: string, ref: string, path: string) {
  const key = `raw:${owner}/${repo}@${ref}/${path}`;
  const hit = cacheGet<string>(key);
  if (hit !== undefined) return hit;
  const t = (await rawFile(owner, repo, ref, path)).toString('utf8');
  cacheSet(key, t);
  return t;
}

/** Download the repository as a zip archive. Returns null when archives are unavailable. */
export async function zipball(owner: string, repo: string, ref: string): Promise<Buffer | null> {
  const attempts = [`${API}/repos/${owner}/${repo}/zipball/${encodeURIComponent(ref)}`, `https://codeload.github.com/${owner}/${repo}/zip/${encodeURIComponent(ref)}`];
  for (const u of attempts) {
    try {
      const res = await fetch(u, { headers: u.startsWith(API) ? headers() : { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(120_000) });
      if (!res.ok) continue;
      const len = Number(res.headers.get('content-length') ?? 0);
      if (len > 150 * 1024 * 1024) throw new MarketError('Repository archive is larger than 150 MB', 413);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (e instanceof MarketError) throw e;
    }
  }
  return null;
}

/** Download a set of files one by one (fallback when archives are blocked). */
export async function downloadFiles(owner: string, repo: string, ref: string, paths: string[], onProgress?: (done: number, total: number) => void) {
  let done = 0;
  const out: Record<string, Buffer> = {};
  await mapLimit(paths, 8, async (p) => {
    out[p] = await rawFile(owner, repo, ref, p);
    onProgress?.(++done, paths.length);
  });
  return out;
}

export async function readme(owner: string, repo: string, ref?: string, dir?: string): Promise<string> {
  try {
    const path = dir ? `/repos/${owner}/${repo}/readme/${dir}` : `/repos/${owner}/${repo}/readme`;
    return await gh<string>(`${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, { accept: 'application/vnd.github.raw+json' });
  } catch {
    const base = dir ? `${dir.replace(/\/$/, '')}/` : '';
    for (const name of ['README.md', 'readme.md', 'Readme.md', 'README.MD', 'README']) {
      try {
        return await rawText(owner, repo, ref ?? 'main', `${base}${name}`);
      } catch {
        /* try next */
      }
    }
    return '';
  }
}

export function searchRepos(q: string, opts: { page?: number; perPage?: number; sort?: 'stars' | 'updated' } = {}) {
  const params = new URLSearchParams({ q, per_page: String(opts.perPage ?? 30), page: String(opts.page ?? 1) });
  if (opts.sort) params.set('sort', opts.sort);
  return gh<{ total_count: number; items: any[] }>(`/search/repositories?${params}`);
}

export function searchCode(q: string, opts: { page?: number; perPage?: number } = {}) {
  const params = new URLSearchParams({ q, per_page: String(opts.perPage ?? 50), page: String(opts.page ?? 1) });
  return gh<{ total_count: number; items: any[] }>(`/search/code?${params}`);
}
