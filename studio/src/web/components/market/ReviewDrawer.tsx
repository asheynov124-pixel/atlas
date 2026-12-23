import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  X,
  ExternalLink,
  ShieldCheck,
  ShieldAlert,
  Shield,
  Download,
  FilePlus2,
  Terminal,
  Globe,
  Settings2,
  MessageSquareText,
  ChevronRight,
  CheckCircle2,
  Hammer,
  Bot,
  AlertTriangle,
  Star,
  BadgeCheck,
  Wrench,
} from 'lucide-react';
import { api, timeAgo } from '../../lib/api';
import { useRun } from '../../lib/useRun';
import { Markdown } from '../Markdown';
import { Badge, Button, Input, Spinner, Toggle, cx, toast } from '../ui';
import { fmtStars, TYPE_LABEL, type MarketItem, type Review } from './types';

const ACTION_ICON: Record<string, any> = {
  download: Download,
  write: FilePlus2,
  run: Terminal,
  network: Globe,
  config: Settings2,
  prompt: MessageSquareText,
};

function Section({ title, children, defaultOpen = true, count }: { title: string; children: React.ReactNode; defaultOpen?: boolean; count?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-line">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm font-medium">
        <ChevronRight className={cx('size-4 text-mute transition', open && 'rotate-90')} />
        {title}
        {count != null && <span className="text-xs font-normal text-faint">({count})</span>}
      </button>
      {open && <div className="border-t border-line px-3.5 py-3">{children}</div>}
    </div>
  );
}

function RiskBox({ risk }: { risk: Review['risk'] }) {
  const tone = { low: 'border-good/30 bg-good/5 text-good', medium: 'border-warn/30 bg-warn/5 text-warn', high: 'border-bad/30 bg-bad/5 text-bad' }[risk.level];
  const Icon = risk.level === 'low' ? ShieldCheck : risk.level === 'medium' ? Shield : ShieldAlert;
  return (
    <div className={cx('rounded-xl border p-3.5', tone)}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4" /> {risk.level === 'low' ? 'Low risk' : risk.level === 'medium' ? 'Review before installing' : 'Runs code on this machine'}
      </div>
      {risk.notes.map((n, i) => (
        <p key={i} className="mt-1.5 text-xs leading-relaxed text-ink/80">
          {n}
        </p>
      ))}
    </div>
  );
}

/**
 * Detail + trust-first install flow: README, exactly what will happen, risk, inputs,
 * per-part selection, consent for code-executing installs, live progress, and next steps.
 */
export function ReviewDrawer({ item, onClose, onInstalled, onOpenItem }: { item: MarketItem; onClose: () => void; onInstalled: () => void; onOpenItem: (i: MarketItem) => void }) {
  const nav = useNavigate();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState('');
  const [readme, setReadme] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [skills, setSkills] = useState<string[]>([]);
  const [agents, setAgents] = useState<string[]>([]);
  const [mcpSel, setMcpSel] = useState<string[]>([]);
  const [manual, setManual] = useState({ command: '', args: '', url: '' });
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [testAfter, setTestAfter] = useState(true);
  const [runId, setRunId] = useState<string | null>(null);
  const [progress, setProgress] = useState<string[]>([]);
  const [result, setResult] = useState<any>(null);
  const run = useRun(runId, (ev) => {
    if (ev.type === 'progress') setProgress((p) => [...p.slice(-30), ev.message]);
    if (ev.type === 'result') setResult(ev.result);
  });

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  useEffect(() => {
    setReview(null);
    setError('');
    api
      .post<Review>('/marketplace/inspect', { item, type: item.type })
      .then((r) => {
        setReview(r);
        setSkills(r.skills?.length === 1 ? [r.skills[0].dir] : item.path && r.skills?.some((s) => s.dir === item.path) ? [item.path] : (r.skills?.map((s) => s.dir) ?? []));
        setAgents((r.agents?.length ?? 0) <= 6 ? (r.agents ?? []).map((a) => a.name) : []);
        setMcpSel((r.mcpServers ?? []).map((m) => m.name));
        const defaults: Record<string, string> = {};
        for (const i of r.inputs ?? []) if (i.default) defaults[i.name] = i.default;
        setValues(defaults);
        if (r.readme) setReadme(r.readme);
      })
      .catch((e) => setError(e.message));
    if (item.owner && item.repo && item.type !== 'agent') {
      const q = new URLSearchParams({ owner: item.owner, repo: item.repo, ...(item.ref ? { ref: item.ref } : {}), ...(item.path ? { path: item.path } : {}) });
      api
        .get(`/marketplace/readme?${q}`)
        .then((r) => setReadme((cur) => cur ?? r.markdown))
        .catch(() => setReadme(''));
    }
  }, [item]);

  const inputs = review?.inputs ?? [];
  const missing = inputs.filter((i) => i.required && !values[i.name]);
  const needsConsent = review?.risk.level === 'high';
  const isMarketplace = !!review?.plugins;
  const isManual = review?.mcp?.derivedFrom === 'manual';
  const canInstall =
    !!review &&
    !isMarketplace &&
    !runId &&
    !missing.length &&
    (!needsConsent || consent) &&
    (review.type !== 'skill' || skills.length > 0) &&
    (!isManual || !!(manual.command || manual.url));

  const install = async () => {
    if (!review) return;
    const options: any = { values, test: testAfter };
    if (name.trim()) options.name = name.trim();
    if (review.skills) options.skills = skills;
    if (review.agents && review.type !== 'agent') options.agents = agents;
    if (review.type === 'agent' && !review.item.agent) options.agents = agents;
    if (review.mcpServers) options.mcp = mcpSel;
    if (review.subdir) options.subdir = review.subdir;
    if (review.type === 'mcp' && review.mcp) {
      options.config = isManual
        ? manual.url
          ? { transport: 'http', url: manual.url, headers: {}, inputs: [], summary: manual.url, derivedFrom: 'manual' }
          : { transport: 'stdio', command: manual.command, args: manual.args.split(/\s+/).filter(Boolean), env: {}, inputs: [], summary: `${manual.command} ${manual.args}`, derivedFrom: 'manual' }
        : review.mcp;
    }
    try {
      const r = await api.post('/marketplace/install', { type: review.type, item: review.item, options });
      setProgress([]);
      setResult(null);
      setRunId(r.runId);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  useEffect(() => {
    if (run.status === 'done' && result) {
      onInstalled();
      toast(`${TYPE_LABEL[item.type]} installed`, 'good');
    }
    if (run.status === 'error') toast(run.error ?? 'Install failed', 'bad');
  }, [run.status, result]); // eslint-disable-line react-hooks/exhaustive-deps

  const it = review?.item ?? item;
  const repoUrl = it.url ?? (it.owner ? `https://github.com/${it.owner}/${it.repo}` : undefined);

  const body = useMemo(() => {
    if (error)
      return (
        <div className="rounded-xl border border-bad/30 bg-bad/5 p-4 text-sm text-bad">
          <AlertTriangle className="mb-1 size-4" />
          {error}
        </div>
      );
    if (!review)
      return (
        <div className="flex items-center gap-2 py-10 text-sm text-mute">
          <Spinner /> Inspecting… (reading the repository so you can see exactly what will be installed)
        </div>
      );
    return null;
  }, [error, review]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]" onMouseDown={onClose}>
      <aside className="flex h-full w-full max-w-2xl flex-col border-l border-line bg-panel shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-start gap-3 border-b border-line p-4">
          {it.avatar ? <img src={it.avatar} alt="" className="size-10 rounded-xl border border-line bg-panel2" /> : <div className="grid size-10 place-items-center rounded-xl border border-line bg-panel2 text-accent">{it.type === 'agent' ? <Bot className="size-5" /> : <Wrench className="size-5" />}</div>}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-base font-semibold">{it.name}</h2>
              {it.official && (
                <Badge tone="accent">
                  <BadgeCheck className="size-3" /> Official
                </Badge>
              )}
              <Badge>{TYPE_LABEL[review?.type ?? it.type]}</Badge>
              {it.installed && <Badge tone="good">Installed</Badge>}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-faint">
              {it.owner && (
                <span>
                  {it.owner}/{it.repo}
                  {it.path ? `/${it.path}` : ''}
                </span>
              )}
              {it.stars != null && (
                <span className="inline-flex items-center gap-0.5">
                  <Star className="size-3" /> {fmtStars(it.stars)}
                </span>
              )}
              {it.license && <span>{it.license}</span>}
              {it.updatedAt && <span>updated {timeAgo(Date.parse(it.updatedAt))}</span>}
              {repoUrl && (
                <a href={repoUrl} target="_blank" rel="noreferrer" className="tap inline-flex items-center gap-0.5 text-accent2">
                  Source <ExternalLink className="size-3" />
                </a>
              )}
              {it.homepage && (
                <a href={it.homepage} target="_blank" rel="noreferrer" className="tap inline-flex items-center gap-0.5 text-accent2">
                  Live demo <ExternalLink className="size-3" />
                </a>
              )}
            </div>
          </div>
          <button onClick={onClose} className="text-mute hover:text-ink" aria-label="Close">
            <X className="size-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {it.description && <p className="text-sm leading-relaxed text-ink/90">{it.description}</p>}
          {body}

          {review && isMarketplace && (
            <div className="space-y-2">
              <div className="rounded-xl border border-line bg-panel2 p-3 text-sm text-mute">{review.note}</div>
              <div className="grid gap-2">
                {review.plugins!.slice(0, 200).map((p) => (
                  <button key={p.id} onClick={() => onOpenItem(p)} className="flex items-start gap-2 rounded-lg border border-line p-2.5 text-left hover:border-faint">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        {p.name}
                        {p.category && <Badge>{p.category}</Badge>}
                        {p.installed && <Badge tone="good">Installed</Badge>}
                      </div>
                      <div className="line-clamp-2 text-xs text-mute">{p.description}</div>
                    </div>
                    <ChevronRight className="mt-1 size-4 text-faint" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {review && !isMarketplace && (
            <>
              <div className="rounded-xl border border-line bg-panel2/50 p-3.5">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">What will happen</div>
                <ul className="space-y-1.5">
                  {review.actions.map((a, i) => {
                    const Icon = ACTION_ICON[a.kind] ?? Settings2;
                    return (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <Icon className="mt-0.5 size-4 shrink-0 text-mute" />
                        <span className="break-words">{a.text}</span>
                      </li>
                    );
                  })}
                </ul>
                {review.framework && (
                  <div className="mt-3 text-xs text-mute">
                    Detected: <b className="text-ink">{review.framework}</b>
                    {review.subdir ? ` in ${review.subdir}/` : ''}
                  </div>
                )}
                {review.note && <div className="mt-2 rounded-lg border border-warn/30 bg-warn/5 p-2.5 text-xs leading-relaxed text-ink/90">{review.note}</div>}
              </div>

              <RiskBox risk={review.risk} />

              {review.type === 'mcp' && review.mcp && !isManual && (
                <div className="rounded-xl border border-line p-3.5">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-faint">{review.mcp.transport === 'http' ? 'Endpoint' : 'Command'}</div>
                  <code className="block break-all rounded-lg bg-panel2 px-2.5 py-2 font-mono text-xs">{review.mcp.transport === 'http' ? review.mcp.url : review.mcp.summary}</code>
                  <div className="mt-2 text-[12px] text-faint">Config source: {review.mcp.derivedFrom.replace('-', ' ')}</div>
                </div>
              )}

              {isManual && (
                <div className="space-y-2 rounded-xl border border-line p-3.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-faint">How to run this server</div>
                  <Input placeholder="Command (e.g. npx)" value={manual.command} onChange={(e) => setManual({ ...manual, command: e.target.value })} />
                  <Input placeholder="Arguments (e.g. -y some-mcp-server)" value={manual.args} onChange={(e) => setManual({ ...manual, args: e.target.value })} />
                  <div className="text-center text-xs text-faint">— or —</div>
                  <Input placeholder="Remote URL (https://…/mcp)" value={manual.url} onChange={(e) => setManual({ ...manual, url: e.target.value })} />
                </div>
              )}

              {(review.type === 'mcp' || review.type === 'template') && (
                <label className="block">
                  <div className="mb-1 text-xs font-medium text-mute">{review.type === 'template' ? 'Project name' : 'Server name'} (optional)</div>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={review.type === 'template' ? it.repo : it.name} />
                </label>
              )}

              {inputs.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-line p-3.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-faint">Settings this needs</div>
                  {inputs.map((i) => (
                    <label key={i.name} className="block">
                      <div className="mb-1 flex items-center gap-1.5 text-xs">
                        <code className="font-mono text-ink">{i.name}</code>
                        {i.required && <Badge tone="warn">required</Badge>}
                        {i.secret && <Badge>secret · stored encrypted</Badge>}
                      </div>
                      <Input type={i.secret ? 'password' : 'text'} autoComplete="off" placeholder={i.description ?? i.default ?? ''} value={values[i.name] ?? ''} onChange={(e) => setValues({ ...values, [i.name]: e.target.value })} />
                      {i.description && <div className="mt-0.5 text-[12px] text-faint">{i.description}</div>}
                    </label>
                  ))}
                </div>
              )}

              {review.skills && review.skills.length > 0 && (
                <Section title="Skills" count={review.skills.length}>
                  {review.skills.length > 1 && (
                    <div className="mb-2 flex gap-3 text-xs">
                      <button className="text-accent" onClick={() => setSkills(review.skills!.map((s) => s.dir))}>
                        Select all
                      </button>
                      <button className="text-mute" onClick={() => setSkills([])}>
                        None
                      </button>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {review.skills.map((s) => (
                      <label key={s.dir} className="flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 hover:bg-panel2">
                        <input type="checkbox" className="mt-1 accent-[var(--c-accent)]" checked={skills.includes(s.dir)} onChange={(e) => setSkills(e.target.checked ? [...skills, s.dir] : skills.filter((x) => x !== s.dir))} />
                        <span className="min-w-0">
                          <span className="text-sm font-medium">{s.name}</span> <span className="text-[12px] text-faint">{s.files} files</span>
                          <span className="line-clamp-2 block text-xs text-mute">{s.description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </Section>
              )}

              {review.mcpServers && review.mcpServers.length > 0 && (
                <Section title="MCP servers" count={review.mcpServers.length}>
                  {review.mcpServers.map((m) => (
                    <label key={m.name} className="flex items-start gap-2.5 p-1.5 max-md:min-h-11 pointer-coarse:min-h-11">
                      <input type="checkbox" className="mt-1 accent-[var(--c-accent)]" checked={mcpSel.includes(m.name)} onChange={(e) => setMcpSel(e.target.checked ? [...mcpSel, m.name] : mcpSel.filter((x) => x !== m.name))} />
                      <span className="min-w-0 text-sm">
                        {m.name}
                        <code className="block break-all font-mono text-[12px] text-mute">{m.config.summary}</code>
                      </span>
                    </label>
                  ))}
                </Section>
              )}

              {review.agents && review.agents.length > 0 && (
                <Section title={review.type === 'agent' && review.item.agent ? 'System prompt' : 'Agents'} count={review.item.agent ? undefined : review.agents.length} defaultOpen={review.agents.length <= 3}>
                  <div className="space-y-2">
                    {review.agents.map((a) => (
                      <div key={a.name} className="rounded-lg border border-line p-2.5">
                        <label className="flex items-start gap-2 max-md:min-h-11 pointer-coarse:min-h-11">
                          {!review.item.agent && (
                            <input type="checkbox" className="mt-1 accent-[var(--c-accent)]" checked={agents.includes(a.name)} onChange={(e) => setAgents(e.target.checked ? [...agents, a.name] : agents.filter((x) => x !== a.name))} />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="text-sm font-medium">{a.name}</span>
                            <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
                              {a.tools.map((t) => (
                                <Badge key={t}>{t}</Badge>
                              ))}
                            </span>
                            <span className="line-clamp-2 block text-xs text-mute">{a.description}</span>
                          </span>
                        </label>
                        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-panel2 p-2 font-mono text-[12px] text-mute">{a.system}</pre>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {review.commands && review.commands.length > 0 && (
                <Section title="Slash commands (listed, not installed)" count={review.commands.length} defaultOpen={false}>
                  <div className="flex flex-wrap gap-1">
                    {review.commands.map((c) => (
                      <code key={c} className="rounded bg-panel2 px-1.5 py-0.5 font-mono text-[12px]">
                        {c}
                      </code>
                    ))}
                  </div>
                </Section>
              )}

              {review.skillMd && (
                <Section title="SKILL.md — read before installing" defaultOpen={review.risk.level !== 'low'}>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-ink/85">{review.skillMd}</pre>
                </Section>
              )}

              {review.files && review.files.length > 0 && (
                <Section title="Files" count={review.files.length} defaultOpen={false}>
                  <div className="max-h-72 overflow-auto font-mono text-[12px] text-mute">
                    {review.files.map((f) => (
                      <div key={f.path} className="flex justify-between gap-3">
                        <span className="truncate">{f.path}</span>
                        {f.size != null && <span className="shrink-0 text-faint">{f.size > 1024 ? `${Math.round(f.size / 1024)} KB` : `${f.size} B`}</span>}
                      </div>
                    ))}
                  </div>
                </Section>
              )}
            </>
          )}

          {readme != null && readme && (
            <Section title="README" defaultOpen={!review || isMarketplace || review.risk.level === 'low'}>
              <Markdown className="max-w-none [&_img]:inline-block [&_img]:max-w-full">{readme.slice(0, 40_000)}</Markdown>
            </Section>
          )}

          {(runId || result) && (
            <div className="rounded-xl border border-line p-3.5">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                {run.status === 'running' ? <Spinner /> : run.status === 'done' ? <CheckCircle2 className="size-4 text-good" /> : <AlertTriangle className="size-4 text-bad" />}
                {run.status === 'running' ? 'Installing…' : run.status === 'done' ? 'Installed' : 'Install failed'}
              </div>
              <div className="max-h-40 space-y-0.5 overflow-auto font-mono text-[12px] text-mute">
                {progress.map((p, i) => (
                  <div key={i}>{p}</div>
                ))}
              </div>
              {run.status === 'error' && <div className="mt-2 text-sm text-bad">{run.error}</div>}
              {result && <InstallResult result={result} onNav={(to) => nav(to)} />}
            </div>
          )}
        </div>

        {review && !isMarketplace && (
          <footer className="space-y-2 border-t border-line p-4">
            {needsConsent && !runId && (
              <label className="flex items-start gap-2 text-xs text-mute max-md:min-h-11 pointer-coarse:min-h-11">
                <input type="checkbox" className="mt-0.5 accent-[var(--c-accent)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                I’ve reviewed this and trust it to run on this machine.
              </label>
            )}
            {review.type === 'mcp' && !runId && <Toggle checked={testAfter} onChange={setTestAfter} label={<span className="text-xs text-mute">Start the server after installing to list its tools</span>} />}
            <div className="flex items-center gap-2">
              {missing.length > 0 && <span className="text-xs text-warn">Fill in {missing.map((m) => m.name).join(', ')}</span>}
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" onClick={onClose}>
                  {result ? 'Close' : 'Cancel'}
                </Button>
                {!result && (
                  <Button variant="primary" onClick={install} disabled={!canInstall} loading={run.status === 'running'} icon={<Download className="size-4" />}>
                    {it.installed ? 'Reinstall' : review.type === 'template' ? 'Import as new app' : 'Install'}
                  </Button>
                )}
              </div>
            </div>
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}

function InstallResult({ result, onNav }: { result: any; onNav: (to: string) => void }) {
  if (result.type === 'template')
    return (
      <div className="mt-3 space-y-2">
        <div className="text-sm">
          Imported {result.files} files ({result.framework}).
        </div>
        {result.note && <div className="rounded-lg border border-warn/30 bg-warn/5 p-2.5 text-xs">{result.note}</div>}
        <Button variant="primary" icon={<Hammer className="size-4" />} onClick={() => onNav(`/build/${result.projectId}`)}>
          Open in Builder
        </Button>
      </div>
    );
  if (result.type === 'mcp')
    return (
      <div className="mt-3 space-y-2 text-sm">
        {result.testError ? (
          <div className="rounded-lg border border-warn/30 bg-warn/5 p-2.5 text-xs">
            Saved, but the test start failed: {result.testError}. Check the settings and use “Test” in the Installed tab.
          </div>
        ) : result.tools?.length ? (
          <>
            <div>
              <b>{result.name}</b> is ready with {result.tools.length} tools. Add it to an agent in the Agent Builder.
            </div>
            <div className="flex flex-wrap gap-1">
              {result.tools.slice(0, 40).map((t: any) => (
                <code key={t.name} title={t.description} className="rounded bg-panel2 px-1.5 py-0.5 font-mono text-[12px]">
                  {t.name}
                </code>
              ))}
            </div>
          </>
        ) : (
          <div>Saved as “{result.name}”.</div>
        )}
      </div>
    );
  if (result.type === 'skill')
    return (
      <div className="mt-3 text-sm">
        Installed {result.skills.map((s: any) => s.name).join(', ')}. Agents with the Skills tool can use {result.skills.length > 1 ? 'them' : 'it'} now.
        {result.skills.some((s: any) => s.missing?.length) && <div className="mt-1 text-xs text-warn">Some supporting files were unavailable from the mirror and were skipped.</div>}
      </div>
    );
  if (result.type === 'plugin')
    return (
      <div className="mt-3 text-sm">
        Installed {result.skills?.length ?? 0} skill(s), {result.mcp?.length ?? 0} MCP server(s), {result.agents?.length ?? 0} agent template(s).
        {result.agentIds?.[0] && (
          <Button className="mt-2" icon={<Bot className="size-4" />} onClick={() => onNav(`/agents/${result.agentIds[0]}`)}>
            Open agent
          </Button>
        )}
      </div>
    );
  if (result.type === 'agent') {
    const first = result.agents?.find((a: any) => a.agentId);
    return (
      <div className="mt-3 space-y-2 text-sm">
        <div>Added {result.agents.map((a: any) => a.name).join(', ')}.</div>
        <Button variant="primary" icon={<Bot className="size-4" />} onClick={() => onNav(first ? `/agents/${first.agentId}` : '/agents')}>
          {first ? 'Open agent' : 'Go to Agents'}
        </Button>
      </div>
    );
  }
  return null;
}
