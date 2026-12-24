import type { AppMatch } from './types.js';

/** Apple's free, public App Store lookup and review feed. `base` is only changed by tests. */
export const apple = { base: 'https://itunes.apple.com' };

export interface Review {
  stars: number | null;
  text: string;
}

const MAX_PAGES = 6;
const MAX_BYTES = 4_000_000;

async function json(path: string, signal: AbortSignal): Promise<any> {
  const res = await fetch(`${apple.base}${path}`, { redirect: 'follow', headers: { accept: 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
  if (!res.ok) throw new Error(`App Store lookup failed (${res.status})`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('App Store reply was too long');
  return JSON.parse(text);
}

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function matches(raw: any): AppMatch[] {
  return (Array.isArray(raw?.results) ? raw.results : []).flatMap((r: any) => {
    const id = String(r?.trackId ?? '');
    const name = line(r?.trackName, 120);
    if (!/^\d{1,15}$/.test(id) || !name) return [];
    const url = line(r.trackViewUrl, 400);
    return [{ id, name, developer: line(r.sellerName ?? r.artistName, 120) || 'Unknown developer', url: url.startsWith('https://apps.apple.com/') ? url : `https://apps.apple.com/us/app/id${id}` }];
  });
}

/** Apps matching a name, best first: an exact name beats Apple's own order. */
export async function searchApps(name: string, signal: AbortSignal): Promise<AppMatch[]> {
  const found = matches(await json(`/search?term=${encodeURIComponent(name.slice(0, 100))}&entity=software&country=us&limit=8`, signal));
  const want = squash(name);
  const rank = (a: AppMatch) => (squash(a.name) === want ? 0 : squash(mainName(a.name)) === want ? 1 : 2);
  return found.sort((a, b) => rank(a) - rank(b));
}

export async function lookupApp(id: string, signal: AbortSignal): Promise<AppMatch | null> {
  return matches(await json(`/lookup?id=${id}&country=us`, signal))[0] ?? null;
}

/** "Duolingo: Language Lessons" is known as "Duolingo". */
export const mainName = (name: string) => name.split(/\s*[:|(,–—]|\s-\s/)[0].trim() || name;

/** The newest reviews. The feed holds up to 50 a page, and sends a bare object instead of a list when there is only one. */
export async function readReviews(id: string, signal: AbortSignal): Promise<Review[]> {
  const out = new Map<string, Review>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    let entry: unknown;
    try {
      entry = (await json(`/us/rss/customerreviews/page=${page}/id=${id}/sortby=mostrecent/json`, signal))?.feed?.entry;
    } catch {
      signal.throwIfAborted();
      break;
    }
    const before = out.size;
    for (const e of (Array.isArray(entry) ? entry : entry ? [entry] : []) as any[]) {
      const stars = Number(e?.['im:rating']?.label);
      // Some feeds start with the app itself, which has no rating.
      if (!(stars >= 1 && stars <= 5)) continue;
      const text = [line(e.title?.label, 200), line(e.content?.label, 2000)].filter(Boolean).join('. ');
      if (text) out.set(String(e.id?.label ?? text), { stars, text });
    }
    if (out.size === before) break;
  }
  return [...out.values()];
}
