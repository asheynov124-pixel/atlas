import { getSecret } from '../secrets.js';
import { getSettings } from '../settings.js';
import { parseHTML } from 'linkedom';

/**
 * Search backends. Research quality is mostly retrieval quality, so we fan out across
 * several engines plus specialised primary sources (case law, papers, code), dedupe by
 * canonical URL, and keep track of which engine found what.
 */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string; // engine id
  published?: string;
  content?: string; // some engines return page text
  kind?: 'web' | 'paper' | 'case' | 'code' | 'news' | 'encyclopedia';
}

export interface SearchOpts {
  max?: number;
  signal?: AbortSignal;
  recencyDays?: number;
}

type Engine = {
  id: string;
  label: string;
  needsKey?: string;
  available(): boolean;
  search(q: string, o: SearchOpts): Promise<SearchResult[]>;
};

async function json(url: string, init: RequestInit & { signal?: AbortSignal } = {}) {
  const ctrl = AbortSignal.timeout(20_000);
  const res = await fetch(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, ctrl]) : ctrl });
  if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`);
  return res.json() as Promise<any>;
}

const UA = { 'user-agent': 'AtlasStudio/0.1 (research)' };

/** The free search often asks cloud machines to prove they are a person. That is its answer, so it isn't worked around. */
export const TURNED_AWAY = 'the free web search turned this computer away; a search key in Settings fixes that';

export const ENGINES: Engine[] = [
  {
    id: 'tavily',
    label: 'Tavily',
    needsKey: 'tavily',
    available: () => !!getSecret('tavily'),
    async search(q, o) {
      const j = await json('https://api.tavily.com/search', {
        method: 'POST',
        signal: o.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${getSecret('tavily')}` },
        body: JSON.stringify({
          query: q,
          max_results: o.max ?? 8,
          search_depth: 'advanced',
          ...(o.recencyDays ? { days: o.recencyDays, topic: 'news' } : {}),
        }),
      });
      return (j.results ?? []).map((r: any) => ({ title: r.title, url: r.url, snippet: r.content ?? '', source: 'tavily', published: r.published_date }));
    },
  },
  {
    id: 'exa',
    label: 'Exa',
    needsKey: 'exa',
    available: () => !!getSecret('exa'),
    async search(q, o) {
      const j = await json('https://api.exa.ai/search', {
        method: 'POST',
        signal: o.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': getSecret('exa')! },
        body: JSON.stringify({
          query: q,
          numResults: o.max ?? 8,
          type: 'auto',
          contents: { text: { maxCharacters: 4000 } },
          ...(o.recencyDays ? { startPublishedDate: new Date(Date.now() - o.recencyDays * 864e5).toISOString() } : {}),
        }),
      });
      return (j.results ?? []).map((r: any) => ({
        title: r.title ?? r.url,
        url: r.url,
        snippet: (r.text ?? '').slice(0, 400),
        content: r.text,
        source: 'exa',
        published: r.publishedDate,
      }));
    },
  },
  {
    id: 'brave',
    label: 'Brave Search',
    needsKey: 'brave',
    available: () => !!getSecret('brave'),
    async search(q, o) {
      const u = new URL('https://api.search.brave.com/res/v1/web/search');
      u.searchParams.set('q', q);
      u.searchParams.set('count', String(Math.min(o.max ?? 10, 20)));
      if (o.recencyDays) u.searchParams.set('freshness', o.recencyDays <= 7 ? 'pw' : o.recencyDays <= 31 ? 'pm' : 'py');
      const j = await json(u.toString(), { signal: o.signal, headers: { accept: 'application/json', 'X-Subscription-Token': getSecret('brave')! } });
      return (j.web?.results ?? []).map((r: any) => ({ title: r.title, url: r.url, snippet: stripTags(r.description ?? ''), source: 'brave', published: r.page_age ?? r.age }));
    },
  },
  {
    id: 'serper',
    label: 'Serper (Google)',
    needsKey: 'serper',
    available: () => !!getSecret('serper'),
    async search(q, o) {
      const j = await json('https://google.serper.dev/search', {
        method: 'POST',
        signal: o.signal,
        headers: { 'content-type': 'application/json', 'X-API-KEY': getSecret('serper')! },
        body: JSON.stringify({ q, num: o.max ?? 10, ...(o.recencyDays ? { tbs: `qdr:${o.recencyDays <= 7 ? 'w' : o.recencyDays <= 31 ? 'm' : 'y'}` } : {}) }),
      });
      return (j.organic ?? []).map((r: any) => ({ title: r.title, url: r.link, snippet: r.snippet ?? '', source: 'serper', published: r.date }));
    },
  },
  {
    id: 'searxng',
    label: 'SearXNG (self-hosted)',
    available: () => !!(getSettings() as any).research?.searxngUrl,
    async search(q, o) {
      const base = (getSettings() as any).research.searxngUrl.replace(/\/$/, '');
      const j = await json(`${base}/search?format=json&q=${encodeURIComponent(q)}`, { signal: o.signal, headers: UA });
      return (j.results ?? []).slice(0, o.max ?? 10).map((r: any) => ({ title: r.title, url: r.url, snippet: r.content ?? '', source: 'searxng', published: r.publishedDate }));
    },
  },
  {
    id: 'duckduckgo',
    label: 'DuckDuckGo (no key, best-effort)',
    available: () => true,
    async search(q, o) {
      const res = await fetch('https://html.duckduckgo.com/html/', {
        method: 'POST',
        signal: o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/120 Safari/537.36' },
        body: `q=${encodeURIComponent(q)}`,
      });
      const html = await res.text();
      if ([202, 403, 429].includes(res.status) || /anomaly-modal|bots use DuckDuckGo/i.test(html)) throw new Error(TURNED_AWAY);
      if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`);
      const { document } = parseHTML(html);
      const out: SearchResult[] = [];
      document.querySelectorAll('.result').forEach((el: any) => {
        const a = el.querySelector('a.result__a');
        if (!a) return;
        let href = a.getAttribute('href') ?? '';
        const m = href.match(/uddg=([^&]+)/);
        if (m) href = decodeURIComponent(m[1]);
        if (href.startsWith('//')) href = `https:${href}`;
        if (!/^https?:/.test(href) || href.includes('duckduckgo.com/y.js')) return;
        out.push({ title: a.textContent.trim(), url: href, snippet: el.querySelector('.result__snippet')?.textContent?.trim() ?? '', source: 'duckduckgo' });
      });
      return out.slice(0, o.max ?? 10);
    },
  },
  // ——— Specialised primary sources ———
  {
    id: 'wikipedia',
    label: 'Wikipedia',
    available: () => true,
    async search(q, o) {
      const j = await json(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${o.max ?? 5}&srsearch=${encodeURIComponent(q)}`,
        { signal: o.signal, headers: UA },
      );
      return (j.query?.search ?? []).map((r: any) => ({
        title: r.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
        snippet: stripTags(r.snippet),
        source: 'wikipedia',
        kind: 'encyclopedia',
      }));
    },
  },
  {
    id: 'arxiv',
    label: 'arXiv',
    available: () => true,
    async search(q, o) {
      const res = await fetch(`https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&max_results=${o.max ?? 6}&sortBy=relevance`, {
        signal: o.signal ?? AbortSignal.timeout(20000),
      });
      const xml = await res.text();
      const { document } = parseHTML(xml);
      const out: SearchResult[] = [];
      document.querySelectorAll('entry').forEach((e: any) => {
        const url = e.querySelector('id')?.textContent?.trim();
        if (!url) return;
        out.push({
          title: e.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim() ?? url,
          url: url.replace('http://', 'https://'),
          snippet: e.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 600) ?? '',
          source: 'arxiv',
          published: e.querySelector('published')?.textContent,
          kind: 'paper',
        });
      });
      return out;
    },
  },
  {
    id: 'semanticscholar',
    label: 'Semantic Scholar',
    available: () => true,
    async search(q, o) {
      const j = await json(
        `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}&limit=${o.max ?? 6}&fields=title,url,abstract,year,citationCount,venue,openAccessPdf`,
        { signal: o.signal, headers: UA },
      );
      return (j.data ?? []).map((p: any) => ({
        title: `${p.title}${p.year ? ` (${p.year})` : ''}`,
        url: p.openAccessPdf?.url ?? p.url,
        snippet: `${p.venue ? p.venue + ' · ' : ''}${p.citationCount ?? 0} citations. ${(p.abstract ?? '').slice(0, 500)}`,
        source: 'semanticscholar',
        published: p.year ? String(p.year) : undefined,
        kind: 'paper',
      }));
    },
  },
  {
    id: 'pubmed',
    label: 'PubMed',
    available: () => true,
    async search(q, o) {
      const s = await json(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=${o.max ?? 6}&term=${encodeURIComponent(q)}`, { signal: o.signal });
      const ids: string[] = s.esearchresult?.idlist ?? [];
      if (!ids.length) return [];
      const sum = await json(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`, { signal: o.signal });
      return ids.map((id) => {
        const r = sum.result?.[id] ?? {};
        return { title: r.title ?? `PMID ${id}`, url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`, snippet: `${r.fulljournalname ?? ''} ${r.pubdate ?? ''}`.trim(), source: 'pubmed', published: r.pubdate, kind: 'paper' as const };
      });
    },
  },
  {
    id: 'courtlistener',
    label: 'CourtListener (case law — needs free token)',
    needsKey: 'courtlistener',
    available: () => !!getSecret('courtlistener'),
    async search(q, o) {
      const token = getSecret('courtlistener');
      const j = await json(`https://www.courtlistener.com/api/rest/v4/search/?type=o&q=${encodeURIComponent(q)}`, {
        signal: o.signal,
        headers: { ...UA, ...(token ? { authorization: `Token ${token}` } : {}) },
      });
      return (j.results ?? []).slice(0, o.max ?? 8).map((r: any) => ({
        title: `${r.caseName}${r.citation?.length ? `, ${r.citation[0]}` : ''} (${r.court ?? ''} ${r.dateFiled?.slice(0, 4) ?? ''})`.trim(),
        url: `https://www.courtlistener.com${r.absolute_url}`,
        snippet: stripTags((r.opinions?.[0]?.snippet ?? r.snippet ?? '').toString()).slice(0, 500),
        source: 'courtlistener',
        published: r.dateFiled,
        kind: 'case' as const,
      }));
    },
  },
  {
    id: 'github',
    label: 'GitHub',
    available: () => true,
    async search(q, o) {
      const token = getSecret('github');
      const url = `https://api.github.com/search/repositories?per_page=${o.max ?? 6}&q=${encodeURIComponent(q)}`;
      const headers = { ...UA, accept: 'application/vnd.github+json' };
      let j: any;
      try {
        j = await json(url, { signal: o.signal, headers: token ? { ...headers, authorization: `Bearer ${token}` } : headers });
      } catch (e) {
        // A stale or narrowly-scoped token gets 401 even for public search; retry anonymously.
        if (!token || !/HTTP 401/.test(String((e as Error).message))) throw e;
        j = await json(url, { signal: o.signal, headers });
      }
      return (j.items ?? []).map((r: any) => ({
        title: `${r.full_name} ★${r.stargazers_count}`,
        url: r.html_url,
        snippet: r.description ?? '',
        source: 'github',
        published: r.pushed_at,
        kind: 'code' as const,
      }));
    },
  },
  {
    id: 'hackernews',
    label: 'Hacker News',
    available: () => true,
    async search(q, o) {
      const j = await json(`https://hn.algolia.com/api/v1/search?hitsPerPage=${o.max ?? 6}&query=${encodeURIComponent(q)}`, { signal: o.signal });
      return (j.hits ?? [])
        .filter((h: any) => h.url)
        .map((h: any) => ({ title: h.title, url: h.url, snippet: `${h.points} points · ${h.num_comments} comments`, source: 'hackernews', published: h.created_at, kind: 'news' as const }));
    },
  },
];

export const SOURCE_PACKS: Record<string, { label: string; engines: string[]; hint?: string }> = {
  web: { label: 'Web', engines: ['__web__'] },
  academic: { label: 'Academic', engines: ['semanticscholar', 'arxiv', 'pubmed', '__web__'], hint: 'Prefer peer-reviewed papers and primary data.' },
  legal: {
    label: 'Legal',
    engines: ['courtlistener', '__legalweb__', '__web__'],
    hint: 'Prefer primary authority: opinions, statutes, court rules. Note jurisdiction, court level, date and subsequent history.',
  },
  news: { label: 'News', engines: ['__web__', 'hackernews'], hint: 'Prefer recent reporting; note publication dates.' },
  code: { label: 'Code', engines: ['github', '__web__'], hint: 'Prefer official docs and repositories.' },
  encyclopedic: { label: 'Background', engines: ['wikipedia', '__web__'] },
};

/** Authoritative free legal sources (opinions, statutes, court rules). */
export const LEGAL_SITES = ['njcourts.gov', 'law.justia.com', 'courtlistener.com', 'law.cornell.edu', 'casetext.com', 'nj.gov', 'pub.njleg.gov', 'supremecourt.gov', 'uscourts.gov', 'govinfo.gov'];

function stripTags(s: string) {
  return s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

export function canonicalUrl(u: string) {
  try {
    const x = new URL(u);
    x.hash = '';
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|fbclid|gclid)/.test(k)) x.searchParams.delete(k);
    return `${x.host.replace(/^www\./, '')}${x.pathname.replace(/\/$/, '')}${x.search}`;
  } catch {
    return u;
  }
}

/** The best available general web engine(s), in the user's preferred order. */
export function webEngines(): Engine[] {
  const pref = getSettings().research.searchProviders;
  const ordered = pref.map((id) => ENGINES.find((e) => e.id === id)).filter((e): e is Engine => !!e && e.available());
  return ordered.length ? ordered : [ENGINES.find((e) => e.id === 'duckduckgo')!];
}

export function engineStatus() {
  return ENGINES.map((e) => ({ id: e.id, label: e.label, needsKey: e.needsKey, available: e.available() }));
}

/**
 * Search using a source pack. Uses up to two web engines (diversity beats depth for recall)
 * plus the pack's specialised engines; results are merged and deduplicated.
 */
export async function search(q: string, pack = 'web', o: SearchOpts = {}): Promise<SearchResult[]> {
  const spec = SOURCE_PACKS[pack] ?? SOURCE_PACKS.web;
  const engines: Engine[] = [];
  for (const id of spec.engines) {
    if (id === '__web__') engines.push(...webEngines().slice(0, 2));
    else if (id === '__legalweb__') {
      const w = webEngines()[0];
      engines.push({ ...w, id: `${w.id}-legal`, search: (qq, oo) => w.search(`${qq} (${LEGAL_SITES.map((s) => `site:${s}`).join(' OR ')})`, oo).then((rs) => rs.map((r) => ({ ...r, source: `${w.id}:legal` }))) });
    }
    else {
      const e = ENGINES.find((x) => x.id === id);
      if (e?.available()) engines.push(e);
    }
  }
  const settled = await Promise.allSettled(engines.map((e) => e.search(q, o)));
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  // Interleave engines so one engine's tail doesn't crowd out another's head.
  const lists = settled.map((s) => (s.status === 'fulfilled' ? s.value : []));
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) {
    for (const l of lists) {
      const r = l[i];
      if (!r?.url) continue;
      const key = canonicalUrl(r.url);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
  }
  if (!out.length) {
    const errors = settled.filter((s): s is PromiseRejectedResult => s.status === 'rejected').map((s) => String(s.reason?.message ?? s.reason));
    if (errors.length) throw new Error(`Search failed: ${errors.join('; ')}`);
  }
  return out;
}
