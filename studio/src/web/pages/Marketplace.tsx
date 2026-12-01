import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Store, Search, LayoutTemplate, BookOpen, Plug, Puzzle, Bot, PackageCheck, Plus, AlertTriangle, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';
import { Button, EmptyState, PageHeader, Spinner, cx, toast } from '../components/ui';
import { MarketCard } from '../components/market/MarketCard';
import { ReviewDrawer } from '../components/market/ReviewDrawer';
import { InstalledPanel } from '../components/market/InstalledPanel';
import { AddManually } from '../components/market/AddManually';
import type { ItemType, MarketItem } from '../components/market/types';

type Tab = ItemType | 'installed';

const TABS: { id: Tab; label: string; icon: any; blurb: string; placeholder: string }[] = [
  { id: 'template', label: 'Templates & UI', icon: LayoutTemplate, blurb: 'Start an app from a real frontend on GitHub.', placeholder: 'Describe the frontend you want — “dark SaaS dashboard with charts”' },
  { id: 'skill', label: 'Skills', icon: BookOpen, blurb: 'Instructions and scripts that teach agents a craft.', placeholder: 'Search skills — “pdf forms”, “contract review”, “brand guidelines”' },
  { id: 'mcp', label: 'MCP servers', icon: Plug, blurb: 'Give agents new tools: databases, browsers, SaaS apps.', placeholder: 'Search MCP servers — “postgres”, “court rules”, “google drive”' },
  { id: 'plugin', label: 'Plugins', icon: Puzzle, blurb: 'Bundles of skills, sub-agents and MCP servers.', placeholder: 'Search plugins — “code review”, “security”, “documents”' },
  { id: 'agent', label: 'Agents', icon: Bot, blurb: 'Ready-made agents and community sub-agents.', placeholder: 'Search agents — “legal research”, “data analyst”' },
  { id: 'installed', label: 'Installed', icon: PackageCheck, blurb: 'Manage what’s installed.', placeholder: '' },
];

interface Featured {
  templates: MarketItem[];
  skills: MarketItem[];
  mcp: MarketItem[];
  plugins: MarketItem[];
  agents: MarketItem[];
  suggestions: Record<string, string[]>;
  facets: Record<'framework' | 'styling' | 'kind', { id: string; label: string }[]>;
}

const FEATURED_KEY: Record<ItemType, keyof Featured> = { template: 'templates', skill: 'skills', mcp: 'mcp', plugin: 'plugins', agent: 'agents' };

export default function Marketplace() {
  const [tab, setTab] = useState<Tab>(() => {
    try {
      return (sessionStorage.getItem('atlas-market-tab') as Tab) || 'template';
    } catch {
      return 'template';
    }
  });
  const [featured, setFeatured] = useState<Featured | null>(null);
  const [featuredErr, setFeaturedErr] = useState('');
  const [q, setQ] = useState('');
  const [facets, setFacets] = useState<{ framework?: string; styling?: string; kind?: string }>({});
  const [results, setResults] = useState<MarketItem[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<MarketItem | null>(null);
  const [manual, setManual] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const lastQuery = useRef('');

  const loadFeatured = useCallback(() => {
    api
      .get<Featured>('/marketplace/featured')
      .then(setFeatured)
      .catch((e) => setFeaturedErr(e.message));
  }, []);
  useEffect(loadFeatured, [loadFeatured]);
  useEffect(() => {
    try {
      sessionStorage.setItem('atlas-market-tab', tab);
    } catch {
      /* ignore */
    }
    setResults(null);
    setNotes([]);
    setPage(1);
    setQ('');
    setFacets({});
  }, [tab]);

  const runSearch = async (query = q, f = facets, p = 1) => {
    if (tab === 'installed') return;
    if (!query.trim() && !Object.values(f).some(Boolean)) {
      setResults(null);
      setNotes([]);
      return;
    }
    setLoading(true);
    lastQuery.current = query;
    try {
      const params = new URLSearchParams({ type: tab, q: query, page: String(p) });
      for (const [k, v] of Object.entries(f)) if (v) params.set(k, v);
      const r = await api.get(`/marketplace/search?${params}`);
      setResults((prev) => (p > 1 && prev ? [...prev, ...r.items.filter((i: MarketItem) => !prev.some((x) => x.id === i.id))] : r.items));
      setNotes(r.notes ?? []);
      setPage(p);
    } catch (e) {
      setNotes([(e as Error).message]);
      if (p === 1) setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const setFacet = (k: 'framework' | 'styling' | 'kind', v: string) => {
    const next = { ...facets, [k]: facets[k] === v ? undefined : v };
    setFacets(next);
    runSearch(q, next);
  };

  const meta = TABS.find((t) => t.id === tab)!;
  const items = useMemo(() => {
    if (tab === 'installed') return [];
    if (results) return results;
    return featured ? (featured[FEATURED_KEY[tab as ItemType]] as MarketItem[]) : [];
  }, [tab, results, featured]);

  const onInstalled = () => {
    setRefreshKey((k) => k + 1);
    loadFeatured();
    if (results) runSearch(lastQuery.current, facets);
  };

  return (
    <div>
      <PageHeader
        title="Marketplace"
        subtitle="One-click installs from GitHub and the MCP registry — with a clear review of what each install does first."
        icon={<Store className="size-5" />}
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setManual(true)}>
            Add from URL
          </Button>
        }
      />

      <div className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cx('inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition', tab === t.id ? 'border-accent/50 bg-accent/10 text-ink' : 'border-line text-mute hover:text-ink')}
          >
            <t.icon className="size-4" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'installed' ? (
        <InstalledPanel refreshKey={refreshKey} onChanged={onInstalled} />
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
            className="flex items-center gap-2 rounded-xl border border-line bg-panel px-3 focus-within:border-accent/50"
          >
            <Search className="size-4 shrink-0 text-mute" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={meta.placeholder} className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
            {q && (
              <button type="button" onClick={() => (setQ(''), setResults(null), setNotes([]))} className="text-faint hover:text-ink" aria-label="Clear">
                <X className="size-4" />
              </button>
            )}
            <Button type="submit" size="sm" variant="primary" loading={loading}>
              Search
            </Button>
          </form>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
            <Sparkles className="size-3.5 text-accent" />
            <span className="text-faint">Try:</span>
            {(featured?.suggestions[tab] ?? []).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setQ(s);
                  runSearch(s);
                }}
                className="rounded-full border border-line px-2 py-0.5 text-mute hover:border-faint hover:text-ink"
              >
                {s}
              </button>
            ))}
          </div>

          {tab === 'template' && featured && (
            <div className="mt-3 space-y-1.5">
              {(['framework', 'styling', 'kind'] as const).map((k) => (
                <div key={k} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-20 shrink-0 text-[11px] uppercase tracking-wider text-faint">{k === 'kind' ? 'Type' : k}</span>
                  {featured.facets[k].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setFacet(k, f.id)}
                      className={cx('rounded-md border px-2 py-0.5 text-xs transition', facets[k] === f.id ? 'border-accent/50 bg-accent/10 text-ink' : 'border-line text-mute hover:text-ink')}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {notes.length > 0 && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/5 p-3 text-xs text-ink/90">
              <AlertTriangle className="mt-px size-4 shrink-0 text-warn" />
              <div className="space-y-0.5">
                {notes.map((n, i) => (
                  <div key={i}>{n}</div>
                ))}
              </div>
            </div>
          )}

          <div className="mb-3 mt-6 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">{results ? `${results.length} result${results.length === 1 ? '' : 's'}` : `Featured ${meta.label.toLowerCase()}`}</h2>
            <span className="text-xs text-faint">{meta.blurb}</span>
          </div>

          {!featured && !featuredErr && !results ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-56 animate-pulse rounded-xl border border-line bg-panel" />
              ))}
            </div>
          ) : featuredErr && !results ? (
            <EmptyState icon={<AlertTriangle className="size-8" />} title="Couldn’t load the featured list">
              {featuredErr}
            </EmptyState>
          ) : items.length === 0 ? (
            <EmptyState icon={<Search className="size-8" />} title={loading ? 'Searching…' : 'No matches'}>
              {loading ? <Spinner /> : 'Try different words, remove a filter, or paste a GitHub URL with “Add from URL”.'}
            </EmptyState>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((it) => (
                  <MarketCard key={it.id} item={it} onOpen={() => setOpen(it)} />
                ))}
              </div>
              {results && results.length >= 20 && (tab === 'template' || tab === 'skill' || tab === 'mcp') && (
                <div className="mt-5 flex justify-center">
                  <Button variant="outline" loading={loading} onClick={() => runSearch(lastQuery.current, facets, page + 1)}>
                    Load more
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {open && <ReviewDrawer key={open.id} item={open} onClose={() => setOpen(null)} onInstalled={onInstalled} onOpenItem={(i) => setOpen(i)} />}
      <AddManually
        open={manual}
        onClose={() => setManual(false)}
        onInspect={(i) => setOpen(i)}
        onAdded={() => {
          setRefreshKey((k) => k + 1);
          if (tab !== 'installed') toast('Added — see the Installed tab', 'good');
        }}
      />
    </div>
  );
}
