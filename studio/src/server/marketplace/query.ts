/**
 * Turns what a person types ("dark SaaS dashboard with charts") into a few GitHub search
 * queries. One literal query misses too much and one loose query returns junk, so we run
 * 2–3 variants and merge them, ranking by stars × how many of the user's words match.
 */
export interface TemplateFacets {
  framework?: string; // react | next | vue | svelte | astro | html
  styling?: string; // tailwind | shadcn
  kind?: string; // landing | dashboard | portfolio | ecommerce | admin | blog | docs | saas
}

const STOP = new Set(
  'a an the and or with for to of in on my our i we want need make build create some something like that this using use please app apps website site web page template templates starter boilerplate kit simple nice good beautiful modern cool'.split(
    ' ',
  ),
);

export const FRAMEWORKS: Record<string, { label: string; terms: string[]; language?: string }> = {
  react: { label: 'React', terms: ['react'] },
  next: { label: 'Next.js', terms: ['nextjs'] },
  vue: { label: 'Vue', terms: ['vue'] },
  svelte: { label: 'Svelte', terms: ['svelte'] },
  astro: { label: 'Astro', terms: ['astro'] },
  html: { label: 'HTML/CSS', terms: ['html'], language: 'HTML' },
};
export const STYLING: Record<string, { label: string; terms: string[] }> = {
  tailwind: { label: 'Tailwind', terms: ['tailwind'] },
  shadcn: { label: 'shadcn/ui', terms: ['shadcn'] },
};
export const KINDS: Record<string, { label: string; terms: string[] }> = {
  landing: { label: 'Landing page', terms: ['landing'] },
  dashboard: { label: 'Dashboard', terms: ['dashboard'] },
  admin: { label: 'Admin panel', terms: ['admin'] },
  saas: { label: 'SaaS', terms: ['saas'] },
  portfolio: { label: 'Portfolio', terms: ['portfolio'] },
  ecommerce: { label: 'E-commerce', terms: ['ecommerce'] },
  blog: { label: 'Blog', terms: ['blog'] },
  docs: { label: 'Docs site', terms: ['documentation'] },
};

export function keywords(q: string): string[] {
  const seen = new Set<string>();
  return q
    .toLowerCase()
    .replace(/[^a-z0-9+#.\- ]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .filter((w) => (seen.has(w) ? false : (seen.add(w), true)))
    .slice(0, 6);
}

function facetTerms(f: TemplateFacets): string[] {
  return [
    ...(f.framework ? (FRAMEWORKS[f.framework]?.terms ?? []) : []),
    ...(f.styling ? (STYLING[f.styling]?.terms ?? []) : []),
    ...(f.kind ? (KINDS[f.kind]?.terms ?? []) : []),
  ];
}

const BASE = 'archived:false fork:false';

export function buildTemplateQueries(q: string, f: TemplateFacets = {}): string[] {
  const words = keywords(q);
  const facet = facetTerms(f).filter((t) => !words.includes(t));
  const lang = f.framework ? FRAMEWORKS[f.framework]?.language : undefined;
  const langQ = lang ? ` language:${lang}` : '';
  const all = [...words, ...facet];
  if (!all.length) return [`template stars:>200 ${BASE}${langQ}`];
  const queries = [
    // 1. Everything, matched in name/description/topics, reasonably popular.
    `${all.join(' ')} in:name,description,topics stars:>20 ${BASE}${langQ}`,
    // 2. Explicit "template" intent, searched in the README too.
    `${[...all, 'template'].join(' ')} in:name,description,readme stars:>5 ${BASE}${langQ}`,
  ];
  // 3. Topic-driven: the strongest facet as a topic (repos tag themselves "dashboard-template").
  const kindTerm = f.kind ? KINDS[f.kind]?.terms[0] : words.find((w) => Object.values(KINDS).some((k) => k.terms.includes(w)));
  if (kindTerm) queries.push(`${[...all.filter((w) => w !== kindTerm)].join(' ')} topic:${kindTerm}-template ${BASE}${langQ}`.trim());
  return [...new Set(queries.map((s) => s.replace(/\s+/g, ' ').trim()))];
}

/** Rank merged results: popularity (log stars), word coverage, freshness. */
export function rankRepos<T extends { name?: string; description?: string; topics?: string[]; stars?: number; updatedAt?: string }>(items: T[], q: string): T[] {
  const words = keywords(q);
  const score = (r: T) => {
    const hay = `${r.name ?? ''} ${r.description ?? ''} ${(r.topics ?? []).join(' ')}`.toLowerCase();
    const cover = words.length ? words.filter((w) => hay.includes(w)).length / words.length : 0.5;
    const stars = Math.log10(1 + (r.stars ?? 0));
    const ageDays = r.updatedAt ? (Date.now() - Date.parse(r.updatedAt)) / 864e5 : 999;
    const fresh = ageDays < 90 ? 1 : ageDays < 365 ? 0.85 : ageDays < 730 ? 0.65 : 0.4;
    return (0.4 + cover) * (1 + stars) * fresh;
  };
  return [...items].map((r) => ({ r, s: score(r) })).sort((a, b) => b.s - a.s).map((x) => x.r);
}

export const SUGGESTIONS: Record<string, string[]> = {
  template: ['neo-brutalist landing page', 'admin dashboard with shadcn', 'SaaS starter with pricing page', 'minimal portfolio', 'e-commerce storefront', 'documentation site'],
  skill: ['pdf forms', 'brand guidelines', 'legal contract review', 'spreadsheet analysis', 'frontend design', 'test-driven development'],
  mcp: ['legal research', 'github', 'postgres', 'browser automation', 'google drive', 'filesystem'],
  plugin: ['code review', 'security', 'documents', 'deployment', 'database'],
  agent: ['legal research', 'code reviewer', 'recursive researcher', 'news monitor', 'data analyst'],
};
