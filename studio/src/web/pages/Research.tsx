import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Telescope, Scale, GraduationCap, Newspaper, Code2, BookOpen, ArrowUp, ShieldCheck, ShieldAlert, Shield, CheckCircle2, CircleDot, Loader2, XCircle, AlertTriangle, HelpCircle, ExternalLink, Download, Trash2, Copy, Square, Plus, Gavel, FileSearch, Quote, Search, History } from 'lucide-react';
import { api, download, money, timeAgo } from '../lib/api';
import { useRun } from '../lib/useRun';
import { Badge, Button, Card, Spinner, Tabs, cx, toast } from '../components/ui';
import { Markdown } from '../components/Markdown';
import { ModelPicker } from '../components/ModelPicker';
import { CostHint } from '../components/CostHint';

const PACKS = [
  { id: 'web', label: 'Web', icon: Telescope },
  { id: 'legal', label: 'Legal', icon: Scale },
  { id: 'academic', label: 'Academic', icon: GraduationCap },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'encyclopedic', label: 'Background', icon: BookOpen },
];

const STAGES = [
  ['plan', 'Plan'],
  ['search', 'Search'],
  ['read', 'Read sources'],
  ['reflect', 'Find gaps'],
  ['write', 'Write'],
  ['verify', 'Verify claims'],
  ['revise', 'Correct'],
  ['citations', 'Check case cites'],
] as const;

const VERDICT: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' | 'default'; icon: any }> = {
  supported: { label: 'Supported', tone: 'good', icon: CheckCircle2 },
  partial: { label: 'Partly supported', tone: 'warn', icon: AlertTriangle },
  unsupported: { label: 'Not supported', tone: 'bad', icon: XCircle },
  contradicted: { label: 'Contradicted', tone: 'bad', icon: XCircle },
  unchecked: { label: 'Unchecked', tone: 'default', icon: HelpCircle },
};

const TIER: Record<string, { tone: 'good' | 'accent' | 'default' | 'warn'; label: string }> = {
  A: { tone: 'good', label: 'A · primary' },
  B: { tone: 'accent', label: 'B · established' },
  C: { tone: 'default', label: 'C · general web' },
  D: { tone: 'warn', label: 'D · user-generated' },
};

function Favicon({ domain }: { domain: string }) {
  return <img src={`https://icons.duckduckgo.com/ip3/${domain}.ico`} alt="" className="size-4 shrink-0 rounded-sm" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />;
}

export default function Research() {
  const { id } = useParams();
  const nav = useNavigate();
  const [list, setList] = useState<any[]>([]);
  const [sideOpen, setSideOpen] = useState(false);
  const loadList = () => api.get('/research').then(setList);
  useEffect(() => {
    loadList();
  }, [id]);

  return (
    <div className="flex h-full">
      <aside className={cx('w-72 shrink-0 flex-col border-r border-line bg-panel', sideOpen ? 'fixed inset-y-0 left-0 z-40 flex shadow-2xl' : 'hidden lg:flex')}>
        <div className="flex items-center justify-between p-3">
          <div className="text-sm font-semibold">Research</div>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => (nav('/research'), setSideOpen(false))}>
            New
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {list
            .filter((r) => !r.parent)
            .map((r) => (
              <Link
                key={r.id}
                to={`/research/${r.id}`}
                onClick={() => setSideOpen(false)}
                className={cx('mb-0.5 block rounded-lg px-2.5 py-2 text-sm', id === r.id ? 'bg-panel2 text-ink' : 'text-mute hover:bg-panel2/60 hover:text-ink')}
              >
                <div className="line-clamp-2">{r.query}</div>
                <div className="mt-0.5 flex items-center gap-2 text-[12px] text-faint">
                  {r.status === 'running' ? <Loader2 className="size-3 animate-spin" /> : r.trust != null ? <span>trust {r.trust}</span> : <span>{r.status}</span>}
                  <span>{r.mode}</span>
                  <span className="ml-auto">{timeAgo(r.created_at)}</span>
                </div>
              </Link>
            ))}
          {!list.length && <div className="px-2 py-4 text-xs text-faint">Your research appears here.</div>}
        </div>
      </aside>
      {sideOpen && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setSideOpen(false)} />}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <Button size="sm" className="m-3 lg:hidden" icon={<History className="size-3.5" />} onClick={() => setSideOpen(true)}>
          Past research
        </Button>
        {id ? <ReportView key={id} id={id} onChanged={loadList} /> : <NewResearch />}
      </div>
    </div>
  );
}

function NewResearch() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [pack, setPack] = useState('web');
  const [mode, setMode] = useState<'quick' | 'deep'>('deep');
  const [model, setModel] = useState('research');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      const r = await api.post('/research', { query: q.trim(), pack, mode, model: model === 'research' ? undefined : model });
      nav(`/research/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 md:pt-20">
      <div className="mb-2 flex items-center gap-2 text-accent">
        <Telescope className="size-5" />
        <span className="text-sm font-medium">Deep research</span>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Ask a hard question. Get an answer you can check.</h1>
      <p className="mt-2 text-sm text-mute">
        Atlas searches several engines and primary sources, reads the full pages and PDFs, writes a cited answer, then has a <b>second model</b> verify every cited sentence against the exact passage — and confirms the
        quoted words really appear in the source. Case citations are checked against CourtListener.
      </p>
      <Card className="mt-6 p-3 focus-within:border-accent/50">
        <textarea
          autoFocus
          rows={4}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && go()}
          placeholder="e.g. Are heat pumps worth it in a cold climate? Compare real running costs, comfort and rebates."
          className="w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed outline-none placeholder:text-faint"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {PACKS.map((p) => (
            <button key={p.id} onClick={() => setPack(p.id)} className={cx('inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs', pack === p.id ? 'border-accent/50 bg-accent/10' : 'border-line text-mute hover:text-ink')}>
              <p.icon className="size-3.5" /> {p.label}
            </button>
          ))}
          <Tabs value={mode} onChange={setMode} tabs={[{ id: 'quick', label: 'Quick' }, { id: 'deep', label: 'Deep' }]} className="ml-1" />
          <ModelPicker value={model} onChange={setModel} allowRoles compact />
          <button onClick={go} disabled={busy || !q.trim()} className="ml-auto grid size-9 place-items-center rounded-xl grad-bg text-white disabled:opacity-40">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </button>
        </div>
      </Card>
      <CostHint className="mt-2 px-1" what="research" model={model} mode={mode} />
      <div className="mt-4 grid gap-2 text-xs text-mute sm:grid-cols-3">
        <div className="rounded-lg border border-line p-3">
          <b className="text-ink">Quick</b> — ~1 minute, 6–10 sources. Good for “what is…”, “how do I…”.
        </div>
        <div className="rounded-lg border border-line p-3">
          <b className="text-ink">Deep</b> — 3–8 minutes, up to 40 sources, finds and fills gaps. For anything you’ll rely on.
        </div>
        <div className="rounded-lg border border-line p-3">
          <b className="text-ink">Legal pack</b> — prioritises opinions, statutes and court rules; flags citations that don’t exist.
        </div>
      </div>
    </div>
  );
}

function TrustBadge({ trust }: { trust: any }) {
  const [open, setOpen] = useState(false);
  if (!trust) return null;
  const Icon = trust.label === 'High' ? ShieldCheck : trust.label === 'Moderate' ? Shield : ShieldAlert;
  const tone = trust.label === 'High' ? 'text-good border-good/30 bg-good/10' : trust.label === 'Moderate' ? 'text-warn border-warn/30 bg-warn/10' : 'text-bad border-bad/30 bg-bad/10';
  const labels: Record<string, string> = { claimSupport: 'Claims supported by evidence', sourceQuality: 'Source quality', sourceDiversity: 'Independent sources', citationCoverage: 'Sentences with citations' };
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className={cx('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm font-medium', tone)}>
        <Icon className="size-4" /> Trust {trust.score}/100 · {trust.label}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-2 w-80 rounded-xl max-md:left-0 max-md:right-auto border border-line bg-panel p-4 text-sm shadow-2xl" onMouseLeave={() => setOpen(false)}>
          <div className="mb-2 font-medium">How this score is built</div>
          {Object.entries(trust.breakdown).map(([k, v]: any) => (
            <div key={k} className="mb-1.5">
              <div className="flex justify-between text-xs text-mute">
                <span>{labels[k] ?? k}</span>
                <span>{v}%</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-panel2">
                <div className="h-full rounded-full grad-bg" style={{ width: `${v}%` }} />
              </div>
            </div>
          ))}
          {trust.notes?.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-mute">
              {trust.notes.map((n: string, i: number) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ReportView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const nav = useNavigate();
  const [row, setRow] = useState<any>(null);
  const [tab, setTab] = useState<'answer' | 'verification' | 'sources'>('answer');
  const [openSource, setOpenSource] = useState<number | null>(null);
  const [follow, setFollow] = useState('');
  const load = () => api.get(`/research/${id}`).then(setRow);
  useEffect(() => {
    load();
  }, [id]);
  const running = row?.status === 'running';
  const live = useRun(running ? row.run_id : null);
  useEffect(() => {
    if (running && live.status !== 'running' && live.status !== 'idle') {
      load();
      onChanged();
    }
  }, [live.status]);

  const stageState = useMemo(() => {
    const seen = live.events.filter((e) => e.type === 'stage').map((e) => e.stage);
    return { seen, current: seen[seen.length - 1] };
  }, [live.events]);
  const plan = live.events.find((e) => e.type === 'plan');
  const liveSources = live.events.filter((e) => e.type === 'source').map((e) => e.source);
  const liveClaims = live.events.filter((e) => e.type === 'claim').map((e) => e.claim);
  const draft = live.items.filter((i) => i.kind === 'text').map((i) => i.text).join('');

  if (!row) return <div className="grid h-full place-items-center"><Spinner /></div>;
  const r = row.report ?? {};

  const askFollow = async (q: string) => {
    if (!q.trim()) return;
    try {
      const res = await api.post(`/research/${id}/followup`, { query: q.trim() });
      nav(`/research/${res.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  // ——— Running view ———
  if (running || row.status === 'error' || row.status === 'cancelled') {
    return (
      <div className="mx-auto max-w-4xl px-4 py-6 md:px-8">
        <h1 className="text-xl font-semibold tracking-tight">{row.query}</h1>
        {row.status !== 'running' && (
          <Card className="mt-4 border-bad/30 bg-bad/5 p-4 text-sm">
            {row.status === 'cancelled' ? 'Research was stopped.' : `Research failed: ${r.error ?? 'unknown error'}`}
          </Card>
        )}
        {running && (
          <>
            <div className="mt-5 flex flex-wrap gap-2">
              {STAGES.filter(([s]) => s !== 'reflect' || row.mode === 'deep').map(([s, label]) => {
                const done = stageState.seen.includes(s) && stageState.current !== s;
                const cur = stageState.current === s;
                return (
                  <div key={s} className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs', cur ? 'border-accent/50 bg-accent/10 text-ink' : done ? 'border-good/30 text-good' : 'border-line text-faint')}>
                    {cur ? <Loader2 className="size-3 animate-spin" /> : done ? <CheckCircle2 className="size-3" /> : <CircleDot className="size-3" />}
                    {label}
                  </div>
                );
              })}
              <Button size="sm" variant="ghost" className="ml-auto" icon={<Square className="size-3" />} onClick={() => api.post(`/research/${id}/cancel`)}>
                Stop
              </Button>
            </div>
            {live.cost > 0 && <div className="mt-2 text-xs text-faint">Spent so far: {money(live.cost)}</div>}
            {plan && (
              <Card className="mt-5 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-faint">Plan</div>
                <p className="mt-1 text-sm">{plan.interpretation}</p>
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-mute">
                  {plan.subQuestions.map((q: string, i: number) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-1">
                  {live.events
                    .filter((e) => e.type === 'search')
                    .map((e, i) => (
                      <Badge key={i} tone={e.error ? 'bad' : 'default'}>
                        <Search className="size-3" /> {e.query} · {e.count}
                      </Badge>
                    ))}
                </div>
              </Card>
            )}
            {liveSources.length > 0 && (
              <Card className="mt-4 p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">Reading {liveSources.length} sources</div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {liveSources.map((s: any) => (
                    <div key={s.n + s.url} className="flex items-center gap-2 text-xs">
                      <Favicon domain={s.domain} />
                      <span className="truncate">{s.title}</span>
                      <Badge tone={TIER[s.tier]?.tone} className="ml-auto shrink-0">
                        {s.tier}
                      </Badge>
                      {!s.read && <span className="shrink-0 text-faint">snippet</span>}
                    </div>
                  ))}
                </div>
              </Card>
            )}
            {draft && (
              <Card className="mt-4 p-5">
                <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-faint">
                  Draft {stageState.current === 'write' && <Loader2 className="size-3 animate-spin" />}
                </div>
                <Markdown>{draft.replace(/\[E(\d+)\]/g, '⟨$1⟩')}</Markdown>
              </Card>
            )}
            {liveClaims.length > 0 && (
              <Card className="mt-4 p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">Verification</div>
                <div className="space-y-1">
                  {liveClaims.map((c: any) => {
                    const v = VERDICT[c.verdict] ?? VERDICT.unchecked;
                    return (
                      <div key={c.id + c.verdict} className="flex items-start gap-2 text-xs">
                        <v.icon className={cx('mt-0.5 size-3.5 shrink-0', v.tone === 'good' ? 'text-good' : v.tone === 'warn' ? 'text-warn' : v.tone === 'bad' ? 'text-bad' : 'text-faint')} />
                        <span className="text-mute">{c.text}</span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </>
        )}
      </div>
    );
  }

  // ——— Finished report ———
  const cited = (r.sources ?? []).filter((s: any) => s.cited);
  const problems = (r.claims ?? []).filter((c: any) => c.verdict !== 'supported');
  const badCites = (r.citations ?? []).filter((c: any) => c.status === 'not_found' || c.status === 'name_mismatch');
  const src = openSource != null ? r.sources?.find((s: any) => s.n === openSource) : null;

  return (
    <div className="flex min-h-full">
      <div className="mx-auto min-w-0 max-w-3xl flex-1 px-4 py-6 md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight">{row.query}</h1>
          <TrustBadge trust={r.trust} />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
          <span>{r.mode} · {r.pack}</span>
          <span>{r.stats?.searches} searches</span>
          <span>{r.stats?.pagesRead} pages read</span>
          <span>{r.claims?.length ?? 0} claims checked</span>
          <span>{money(r.stats?.costUsd)}</span>
          <span>{Math.round((r.stats?.ms ?? 0) / 1000)}s</span>
          <span title="Writer → verifier">
            {r.stats?.models?.writer?.split(':')[1]} → {r.stats?.models?.verifier?.split(':')[1]}
          </span>
        </div>

        {(badCites.length > 0 || problems.some((p: any) => p.verdict === 'unsupported' || p.verdict === 'contradicted')) && (
          <Card className="mt-4 flex items-start gap-3 border-bad/30 bg-bad/5 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" />
            <div>
              {badCites.length > 0 && (
                <div>
                  <b>{badCites.length} case citation{badCites.length > 1 ? 's' : ''} could not be matched</b> — do not rely on {badCites.length > 1 ? 'them' : 'it'} without checking by hand.
                </div>
              )}
              {problems.filter((p: any) => p.verdict === 'unsupported' || p.verdict === 'contradicted').length > 0 && <div>Some statements lack support — see Verification.</div>}
            </div>
          </Card>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'answer', label: 'Answer' },
              { id: 'verification', label: `Verification${problems.length ? ` · ${problems.length} to review` : ''}` },
              { id: 'sources', label: `Sources · ${cited.length}` },
            ]}
          />
          <div className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" title="Copy" onClick={() => (navigator.clipboard.writeText(r.answer ?? ''), toast('Copied', 'good'))}>
              <Copy className="size-3.5" />
            </Button>
            <Button size="sm" variant="ghost" title="Export Markdown" onClick={() => download(`/research/${id}/export`, 'research.md')}>
              <Download className="size-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Delete"
              onClick={async () => {
                if (!confirm('Delete this research?')) return;
                await api.del(`/research/${id}`);
                onChanged();
                nav('/research');
              }}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>

        {tab === 'answer' && (
          <div className="mt-5">
            <Markdown onCite={(n) => setOpenSource(n)}>{r.answer ?? ''}</Markdown>
            {r.citations?.length > 0 && (
              <Card className="mt-6 p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Gavel className="size-4 text-accent" /> Case citations
                </div>
                <div className="space-y-1.5">
                  {r.citations.map((c: any, i: number) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone={c.status === 'verified' ? 'good' : c.status === 'unchecked' || c.status === 'ambiguous' ? 'default' : 'bad'}>{c.status.replace('_', ' ')}</Badge>
                      <span>
                        {c.claimedName ? <i>{c.claimedName}</i> : null}
                        {c.claimedName ? ', ' : ''}
                        {c.citation}
                      </span>
                      {c.url && (
                        <a href={c.url} target="_blank" rel="noreferrer" className="tap text-accent2" aria-label="Open source">
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      {c.note && <span className="w-full text-xs text-mute">{c.note}</span>}
                    </div>
                  ))}
                </div>
              </Card>
            )}
            {r.followUps?.length > 0 && (
              <div className="mt-6">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">Follow up</div>
                <div className="flex flex-wrap gap-2">
                  {r.followUps.map((q: string) => (
                    <button key={q} onClick={() => askFollow(q)} className="rounded-xl border border-line px-3 py-1.5 text-left text-sm text-mute hover:border-accent/40 hover:text-ink">
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {row.thread?.length > 0 && (
              <div className="mt-6 space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-faint">In this thread</div>
                {row.thread.map((t: any) => (
                  <Link key={t.id} to={`/research/${t.id}`} className="tap block text-sm text-accent2 hover:underline">
                    {t.query}
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <input value={follow} onChange={(e) => setFollow(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && askFollow(follow)} placeholder="Ask a follow-up…" className="h-10 flex-1 rounded-xl border border-line bg-panel2 px-3 text-sm outline-none focus:border-accent/50" />
              <Button variant="primary" onClick={() => askFollow(follow)}>
                Ask
              </Button>
            </div>
          </div>
        )}

        {tab === 'verification' && <VerificationTab report={r} onSource={setOpenSource} />}

        {tab === 'sources' && (
          <div className="mt-5 space-y-2">
            {(r.sources ?? []).map((s: any) => (
              <SourceRow key={s.n} s={s} onOpen={() => setOpenSource(s.n)} />
            ))}
          </div>
        )}
      </div>

      {src && <SourcePanel s={src} report={r} onClose={() => setOpenSource(null)} />}
    </div>
  );
}

function SourceRow({ s, onOpen }: { s: any; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className={cx('flex w-full items-start gap-3 rounded-xl border border-line p-3 text-left hover:border-faint', !s.cited && 'opacity-60')}>
      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-panel2 text-xs font-semibold">{s.n}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Favicon domain={s.domain} />
          <span className="truncate text-sm font-medium">{s.title}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-faint">
          <span>{s.domain}</span>
          {s.published && <span>{String(s.published).slice(0, 10)}</span>}
          <Badge tone={TIER[s.tier]?.tone}>{TIER[s.tier]?.label}</Badge>
          {!s.read && <span>read from search snippet only</span>}
          {!s.cited && <span>not cited</span>}
        </div>
      </div>
    </button>
  );
}

function VerificationTab({ report: r, onSource }: { report: any; onSource: (n: number) => void }) {
  const [only, setOnly] = useState(false);
  const claims = (r.claims ?? []).filter((c: any) => !only || c.verdict !== 'supported');
  const counts = (r.claims ?? []).reduce((a: any, c: any) => ((a[c.verdict] = (a[c.verdict] ?? 0) + 1), a), {});
  return (
    <div className="mt-5">
      <p className="text-sm text-mute">
        Each cited statement was re-checked by <b>{r.stats?.models?.verifier?.split(':')[1]}</b> against only the passages it cites. The checker must quote the source; Atlas then confirms that quote appears word-for-word
        in the page. A statement whose quote can’t be found is downgraded.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {Object.entries(counts).map(([k, n]: any) => (
          <Badge key={k} tone={VERDICT[k]?.tone}>
            {VERDICT[k]?.label}: {n}
          </Badge>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-mute max-md:min-h-11 pointer-coarse:min-h-11">
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only show items to review
        </label>
      </div>
      <div className="mt-4 space-y-2">
        {claims.map((c: any) => {
          const v = VERDICT[c.verdict] ?? VERDICT.unchecked;
          return (
            <Card key={c.id} className={cx('p-3.5', (c.verdict === 'unsupported' || c.verdict === 'contradicted') && 'border-bad/30')}>
              <div className="flex items-start gap-2.5">
                <v.icon className={cx('mt-0.5 size-4 shrink-0', v.tone === 'good' ? 'text-good' : v.tone === 'warn' ? 'text-warn' : v.tone === 'bad' ? 'text-bad' : 'text-faint')} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm">{c.text}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone={v.tone}>{v.label}</Badge>
                    {c.revised && <Badge tone="accent">corrected</Badge>}
                    {c.sources.map((n: number) => (
                      <button key={n} onClick={() => onSource(n)} className="rounded-md bg-accent/15 px-1.5 text-[12px] font-semibold text-accent">
                        {n}
                      </button>
                    ))}
                  </div>
                  {c.quote && (
                    <div className="mt-2 flex gap-2 rounded-lg bg-panel2 p-2 text-xs">
                      <Quote className="size-3.5 shrink-0 text-faint" />
                      <span className="text-mute">{c.quote}</span>
                      <span className={cx('ml-auto shrink-0', c.quoteVerified ? 'text-good' : 'text-warn')} title={c.quoteVerified ? 'Found word-for-word in the source' : 'Not found verbatim in the source'}>
                        {c.quoteVerified ? <FileSearch className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
                      </span>
                    </div>
                  )}
                  {c.note && <div className="mt-1.5 text-xs text-mute">{c.note}</div>}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function SourcePanel({ s, report, onClose }: { s: any; report: any; onClose: () => void }) {
  const ev = (report.evidence ?? []).filter((e: any) => e.n === s.n);
  const claims = (report.claims ?? []).filter((c: any) => c.sources.includes(s.n));
  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full max-w-md overflow-y-auto border-l border-line bg-panel p-5 shadow-2xl xl:sticky xl:top-0 xl:h-screen xl:shadow-none">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-md bg-accent/15 text-xs font-semibold text-accent">{s.n}</span>
          <Favicon domain={s.domain} />
          <span className="text-xs text-mute">{s.domain}</span>
        </div>
        <button onClick={onClose} aria-label="Close" className="text-mute hover:text-ink">
          <XCircle className="size-5" />
        </button>
      </div>
      <a href={s.url} target="_blank" rel="noreferrer" className="mt-2 block font-medium leading-snug hover:underline">
        {s.title} <ExternalLink className="inline size-3.5" />
      </a>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Badge tone={TIER[s.tier]?.tone}>{TIER[s.tier]?.label}</Badge>
        {s.published && <Badge>{String(s.published).slice(0, 10)}</Badge>}
        {s.engines?.map((e: string) => (
          <Badge key={e}>found by {e}</Badge>
        ))}
      </div>
      <div className="mt-1 text-xs text-faint">{s.tierReason}</div>
      {claims.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">Statements citing this source</div>
          <div className="space-y-2">
            {claims.map((c: any) => {
              const v = VERDICT[c.verdict] ?? VERDICT.unchecked;
              return (
                <div key={c.id} className="text-sm">
                  <Badge tone={v.tone} className="mr-1.5">
                    {v.label}
                  </Badge>
                  {c.text}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="mt-5">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">Passages used as evidence</div>
        <div className="space-y-2">
          {ev.map((e: any) => (
            <div key={e.id} className="whitespace-pre-wrap rounded-lg border border-line bg-panel2 p-3 text-xs leading-relaxed text-mute">
              {e.text}
            </div>
          ))}
          {!ev.length && <div className="text-xs text-faint">No passages from this source were used.</div>}
        </div>
      </div>
    </aside>
  );
}
