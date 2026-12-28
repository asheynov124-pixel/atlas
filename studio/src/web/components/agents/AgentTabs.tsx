import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Play, Plus, Trash2, Search, KeyRound, Copy, RotateCcw, Clock, Send, MessageSquarePlus, FlaskConical, GitCompare, ExternalLink } from 'lucide-react';
import { api, money, timeAgo } from '../../lib/api';
import { useRun } from '../../lib/useRun';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Tabs, Textarea, Toggle, cx, toast, Spinner } from '../ui';
import { Markdown } from '../Markdown';
import { CostHint } from '../CostHint';
import { ModelPicker } from '../ModelPicker';
import { Timeline } from '../Timeline';
import { DiffView, RunViewer, Score, ScoreChart, StatusBadge } from './common';
import { ResearchProgram } from './ResearchProgram';

// ——— Playground ———
export function PlaygroundTab({ agent }: { agent: any }) {
  const researcher = agent.kind === 'researcher';
  const [input, setInput] = useState(researcher ? (agent.config.researcher?.goal ?? '') : '');
  const [model, setModel] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const [runs, setRuns] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const state = useRun(runId);
  const loadRuns = () => api.get(`/agents/${agent.id}/runs`).then(setRuns).catch(() => {});
  useEffect(() => {
    loadRuns();
  }, [agent.id]);
  useEffect(() => {
    if (state.status !== 'running') loadRuns();
  }, [state.status]);

  const start = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/agents/${agent.id}/run`, { input, model: model || undefined });
      setRunId(r.runId);
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-3">
        <Textarea
          rows={researcher ? 3 : 4}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) start();
          }}
          placeholder={researcher ? 'Research question (leave empty to use the default goal)' : 'Give the agent a task…'}
          className="border-0 bg-transparent px-1 focus:ring-0"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <ModelPicker value={model || agent.config.model} onChange={setModel} allowRoles compact />
          {model && (
            <button className="text-xs text-mute hover:text-ink" onClick={() => setModel('')}>
              use agent’s model
            </button>
          )}
          <span className="text-xs text-faint">budget {money(agent.config.budgetUsd)} · {agent.config.maxSteps} steps</span>
          <Button variant="primary" size="sm" className="ml-auto" icon={<Play className="size-3.5" />} loading={busy} onClick={start} disabled={!researcher && !input.trim()}>
            {researcher ? 'Start research program' : 'Run'}
          </Button>
        </div>
        <CostHint className="mt-2 px-1" what="agent" agent={agent.id} model={model || undefined} />
      </Card>

      {runId && (
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2 text-xs">
            <StatusBadge status={state.status === 'idle' ? 'running' : state.status} />
            <span className="text-mute">{money(state.cost)}</span>
            {state.status === 'running' && (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => api.post(`/runs/${runId}/cancel`)}>
                Stop
              </Button>
            )}
          </div>
          {researcher && state.events.some((e) => e.type === 'program_start') ? (
            <ResearchProgram state={state} />
          ) : (
            <Timeline items={state.items.filter((i) => !i.channel || i.channel.startsWith('sub-'))} running={state.status === 'running'} />
          )}
          {state.error && <div className="mt-3 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-xs text-bad">{state.error}</div>}
        </Card>
      )}

      <div>
        <div className="mb-2 text-xs font-medium text-mute">Recent runs</div>
        {runs.length === 0 ? (
          <div className="text-xs text-faint">No runs yet.</div>
        ) : (
          <div className="divide-y divide-line rounded-xl border border-line">
            {runs.map((r) => (
              <button key={r.id} onClick={() => setRunId(r.id)} className={cx('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-panel2', runId === r.id && 'bg-panel2')}>
                <StatusBadge status={r.status} />
                <span className="min-w-0 flex-1 truncate">{(r.title ?? '').replace(/^[^:]+:\s*/, '') || '(no input)'}</span>
                <span className="text-xs text-faint">{money(r.cost)}</span>
                <span className="w-16 text-right text-xs text-faint">{timeAgo(r.started_at)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ——— Chat ———
export function ChatTab({ agent }: { agent: any }) {
  const [threads, setThreads] = useState<any[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<{ role: string; text: string; tools: string[] }[]>([]);
  const [msg, setMsg] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const state = useRun(runId);
  const bottom = useRef<HTMLDivElement>(null);
  const loadThreads = () => api.get(`/agents/${agent.id}/threads`).then(setThreads).catch(() => {});
  const loadThread = (tid: string) => api.get(`/agents/${agent.id}/threads/${tid}`).then((t) => setMessages(t.messages));
  useEffect(() => {
    loadThreads();
  }, [agent.id]);
  useEffect(() => {
    if (threadId) loadThread(threadId);
    else setMessages([]);
  }, [threadId]);
  useEffect(() => {
    if (runId && state.status !== 'running' && state.status !== 'idle' && threadId) {
      loadThread(threadId).then(() => setRunId(null));
      loadThreads();
    }
  }, [state.status]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would try to call as clean-up.
    bottom.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, state.items.length]);

  const send = async () => {
    const text = msg.trim();
    if (!text) return;
    setMsg('');
    setMessages((m) => [...m, { role: 'user', text, tools: [] }]);
    try {
      const r = await api.post(`/agents/${agent.id}/chat`, { threadId, message: text });
      if (!threadId) setThreadId(r.threadId);
      setRunId(r.runId);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };

  return (
    <div className="flex h-full min-h-[60vh] flex-col gap-3 md:flex-row">
      <div className="shrink-0 md:w-48">
        <Button
          size="sm"
          className="mb-2 w-full"
          icon={<MessageSquarePlus className="size-3.5" />}
          onClick={() => {
            setThreadId(null);
            setRunId(null);
          }}
        >
          New chat
        </Button>
        <div className="flex gap-1 overflow-x-auto md:block md:space-y-0.5">
          {threads.map((t) => (
            <button key={t.id} onClick={() => setThreadId(t.id)} className={cx('block shrink-0 truncate rounded-md px-2 py-1.5 text-left text-xs md:w-full', threadId === t.id ? 'bg-panel2 text-ink' : 'text-mute hover:bg-panel2')}>
              {t.title}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-line">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && !runId && <div className="py-10 text-center text-sm text-faint">Chat with {agent.name}. It keeps context across the conversation and uses its tools.</div>}
          {messages.map((m, i) => (
            <div key={i} className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[85%] rounded-2xl px-3.5 py-2', m.role === 'user' ? 'bg-accent/15' : 'border border-line bg-panel')}>
                {m.tools.length > 0 && <div className="mb-1 text-[12px] text-faint">used {m.tools.join(', ')}</div>}
                {m.text && <Markdown>{m.text}</Markdown>}
              </div>
            </div>
          ))}
          {runId && state.status === 'running' && (
            <div className="rounded-2xl border border-line bg-panel px-3.5 py-2">
              <Timeline items={state.items} running />
            </div>
          )}
          {runId && state.error && <div className="text-xs text-bad">{state.error}</div>}
          <div ref={bottom} />
        </div>
        <div className="flex gap-2 border-t border-line p-2">
          <Input
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Message…"
            disabled={state.status === 'running' && !!runId}
          />
          <Button variant="primary" onClick={send} disabled={!msg.trim() || (state.status === 'running' && !!runId)} aria-label="Send">
            <Send className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

// ——— Memory ———
export function MemoryTab({ agent }: { agent: any }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [add, setAdd] = useState({ kind: 'fact', content: '', tags: '' });
  const load = () => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (kind) p.set('kind', kind);
    api.get(`/agents/${agent.id}/memory?${p}`).then(setRows);
  };
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [q, kind, agent.id]);
  const counts = (rows ?? []).reduce((acc: any, r: any) => ((acc[r.kind] = (acc[r.kind] ?? 0) + 1), acc), {});
  return (
    <div className="space-y-4">
      <p className="text-sm text-mute">
        What {agent.name} remembers between runs. <b>Lessons</b> are advice from its past self, <b>facts</b> are things it verified, <b>notes</b> record what it already answered. The most relevant entries are injected into every run.
      </p>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search memory…" className="pl-8" />
        </div>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All kinds</option>
          <option value="lesson">Lessons</option>
          <option value="fact">Facts</option>
          <option value="note">Notes</option>
        </Select>
        <Button
          variant="ghost"
          onClick={async () => {
            if (!confirm('Erase all of this agent’s memory?')) return;
            await api.del(`/agents/${agent.id}/memory`);
            load();
          }}
        >
          Clear all
        </Button>
      </div>
      <Card className="flex flex-wrap items-end gap-2 p-3">
        <Select value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value })}>
          <option value="fact">Fact</option>
          <option value="lesson">Lesson</option>
          <option value="note">Note</option>
        </Select>
        <Input className="min-w-48 flex-[3]" value={add.content} onChange={(e) => setAdd({ ...add, content: e.target.value })} placeholder="Teach it something…" />
        <Input className="min-w-20 flex-1" value={add.tags} onChange={(e) => setAdd({ ...add, tags: e.target.value })} placeholder="tags" />
        <Button
          icon={<Plus className="size-4" />}
          disabled={!add.content.trim()}
          onClick={async () => {
            await api.post(`/agents/${agent.id}/memory`, add);
            setAdd({ ...add, content: '', tags: '' });
            load();
          }}
        >
          Add
        </Button>
      </Card>
      {rows === null ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing remembered yet">Turn on long-term memory and run the agent; lessons and facts will appear here.</EmptyState>
      ) : (
        <>
          <div className="flex gap-2 text-xs text-mute">
            {Object.entries(counts).map(([k, n]) => (
              <Badge key={k}>
                {n as number} {k}s
              </Badge>
            ))}
          </div>
          <div className="divide-y divide-line rounded-xl border border-line">
            {rows.map((r) => (
              <div key={r.id} className="group flex items-start gap-2 px-3 py-2 text-sm">
                <Badge tone={r.kind === 'lesson' ? 'accent' : r.kind === 'fact' ? 'good' : 'default'} className="mt-0.5 shrink-0">
                  {r.kind}
                </Badge>
                <div className="min-w-0 flex-1">
                  <div className="break-words">{r.content}</div>
                  <div className="text-[12px] text-faint">
                    {r.tags && `${r.tags} · `}
                    {timeAgo(r.created_at)}
                  </div>
                </div>
                <button
                  className="inline-flex items-center justify-center text-faint opacity-0 hover:text-bad focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                  onClick={async () => {
                    if (!confirm('Delete this memory?')) return;
                    await api.del(`/agents/${agent.id}/memory/${r.id}`);
                    load();
                  }}
                  aria-label="Delete"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ——— Versions ———
export function VersionsTab({ agent, onRestored }: { agent: any; onRestored: () => void }) {
  const [versions, setVersions] = useState<any[]>([]);
  const [diff, setDiff] = useState<{ a: any; b: any } | null>(null);
  const load = () => api.get(`/agents/${agent.id}/versions`).then(setVersions);
  useEffect(() => {
    load();
  }, [agent.id, agent.version]);
  const scored = [...versions].reverse().filter((v) => v.score != null);
  const cfgText = (c: any) => JSON.stringify({ ...c, system: undefined, researcher: c.researcher ? { ...c.researcher, playbook: undefined } : undefined }, null, 2);
  return (
    <div className="space-y-4">
      {scored.length > 1 && (
        <Card className="p-4">
          <ScoreChart label="Eval score by version" points={scored.map((v) => ({ x: `v${v.version}`, y: v.score, tip: `v${v.version}: ${Math.round(v.score * 100)}% — ${v.note ?? ''}` }))} />
        </Card>
      )}
      <div className="divide-y divide-line rounded-xl border border-line">
        {versions.map((v, i) => (
          <div key={v.version} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
            <Badge tone={v.version === agent.version ? 'accent' : 'default'}>v{v.version}</Badge>
            <span className="min-w-0 flex-1 truncate">{v.note ?? '—'}</span>
            {v.score != null && <Score value={v.score} className="text-xs" />}
            <span className="text-xs text-faint">{timeAgo(v.created_at)}</span>
            {i < versions.length - 1 && (
              <Button size="sm" variant="ghost" icon={<GitCompare className="size-3.5" />} onClick={() => setDiff({ a: versions[i + 1], b: v })}>
                Diff
              </Button>
            )}
            {v.version !== agent.version && (
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw className="size-3.5" />}
                onClick={async () => {
                  await api.post(`/agents/${agent.id}/rollback`, { version: v.version });
                  toast(`Restored v${v.version} as a new version`, 'good');
                  onRestored();
                }}
              >
                Restore
              </Button>
            )}
          </div>
        ))}
      </div>
      <Modal open={!!diff} onClose={() => setDiff(null)} wide title={diff ? `v${diff.a.version} → v${diff.b.version}` : ''}>
        {diff && (
          <div className="space-y-4">
            <div>
              <div className="mb-1 text-xs font-medium text-mute">System prompt</div>
              <DiffView before={diff.a.config.system ?? ''} after={diff.b.config.system ?? ''} />
            </div>
            {(diff.a.config.researcher || diff.b.config.researcher) && (
              <div>
                <div className="mb-1 text-xs font-medium text-mute">Playbook</div>
                <DiffView before={diff.a.config.researcher?.playbook ?? ''} after={diff.b.config.researcher?.playbook ?? ''} />
              </div>
            )}
            <div>
              <div className="mb-1 text-xs font-medium text-mute">Settings</div>
              <DiffView before={cfgText(diff.a.config)} after={cfgText(diff.b.config)} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ——— Deploy ———
const CRON_PRESETS = [
  { label: 'Every weekday 7:30', cron: '30 7 * * 1-5' },
  { label: 'Every day 7:00', cron: '0 7 * * *' },
  { label: 'Every hour', cron: '0 * * * *' },
  { label: 'Every Monday 9:00', cron: '0 9 * * 1' },
  { label: 'Every 15 minutes', cron: '*/15 * * * *' },
];

export function DeployTab({ agent, onChanged }: { agent: any; onChanged: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [lang, setLang] = useState<'curl' | 'js' | 'py'>('curl');
  const [schedules, setSchedules] = useState<any[]>([]);
  const [ns, setNs] = useState({ cron: '30 7 * * 1-5', input: '' });
  const loadS = () => api.get(`/agents/${agent.id}/schedules`).then(setSchedules);
  useEffect(() => {
    loadS();
  }, [agent.id]);
  const origin = typeof location !== 'undefined' ? location.origin : '';
  const url = `${origin}/api/public/agents/${agent.id}/run`;
  const k = key ?? 'YOUR_API_KEY';
  const snippets = {
    curl: `curl -X POST ${url} \\\n  -H "Authorization: Bearer ${k}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"input": "Your task here"}'\n\n# Long jobs: add "mode": "async", then poll\n# curl -H "Authorization: Bearer ${k}" ${origin}/api/public/runs/RUN_ID`,
    js: `const res = await fetch("${url}", {\n  method: "POST",\n  headers: { Authorization: "Bearer ${k}", "Content-Type": "application/json" },\n  body: JSON.stringify({ input: "Your task here" }),\n});\nconst { output, status, runId } = await res.json();`,
    py: `import requests\n\nr = requests.post(\n    "${url}",\n    headers={"Authorization": "Bearer ${k}"},\n    json={"input": "Your task here"},\n    timeout=330,\n)\nprint(r.json()["output"])`,
  };
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-1 flex items-center gap-2 font-semibold">
          <KeyRound className="size-4 text-accent" /> API
        </div>
        <p className="mb-3 text-sm text-mute">Call this agent from anything — Zapier, a shortcut on your phone, another app. Keys are stored only as a hash; you’ll see a new key once.</p>
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {agent.hasKey ? <Badge tone="good">API enabled</Badge> : <Badge>No key</Badge>}
            <Button
              size="sm"
              onClick={async () => {
                if (agent.hasKey && !confirm('Create a new key? The old key stops working.')) return;
                const r = await api.post(`/agents/${agent.id}/key`);
                setKey(r.key);
                onChanged();
              }}
            >
              {agent.hasKey ? 'Rotate key' : 'Create API key'}
            </Button>
            {agent.hasKey && (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await api.del(`/agents/${agent.id}/key`);
                  setKey(null);
                  onChanged();
                }}
              >
                Disable API
              </Button>
            )}
          </div>
          {key && (
            <div className="rounded-lg border border-warn/30 bg-warn/5 p-3 text-sm">
              <div className="mb-1 text-xs text-warn">Copy this now — it won’t be shown again.</div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all font-mono text-xs">{key}</code>
                <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => navigator.clipboard.writeText(key).then(() => toast('Copied', 'good'))}>
                  Copy
                </Button>
              </div>
            </div>
          )}
          <Tabs
            value={lang}
            onChange={setLang}
            tabs={[
              { id: 'curl', label: 'curl' },
              { id: 'js', label: 'JavaScript' },
              { id: 'py', label: 'Python' },
            ]}
          />
          <pre className="overflow-x-auto rounded-lg border border-line bg-panel2 p-3 font-mono text-[12px] leading-relaxed">{snippets[lang]}</pre>
          <p className="text-xs text-faint">Synchronous calls wait up to 120 s (set "wait" up to 300). Reachable from the internet only if this server is exposed, e.g. via Cloudflare Tunnel.</p>
        </Card>
      </section>

      <section>
        <div className="mb-1 flex items-center gap-2 font-semibold">
          <Clock className="size-4 text-accent" /> Schedules
        </div>
        <p className="mb-3 text-sm text-mute">Runs automatically while this server is on. If the machine was asleep, a missed schedule runs once when it wakes — not once per missed slot.</p>
        <Card className="space-y-3 p-4">
          {schedules.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 border-b border-line pb-3 text-sm last:border-0 last:pb-0">
              <Toggle
                checked={s.enabled}
                onChange={async (v) => {
                  await api.patch(`/agents/${agent.id}/schedules/${s.id}`, { enabled: v });
                  loadS();
                }}
              />
              <div className="min-w-0 flex-1">
                <div>
                  {s.summary} <code className="ml-1 font-mono text-[12px] text-faint">{s.cron}</code>
                </div>
                <div className="truncate text-xs text-mute">{s.input || '(empty input)'}</div>
                <div className="text-[12px] text-faint">
                  {s.enabled && s.next_run_at ? `Next: ${new Date(s.next_run_at).toLocaleString()}` : 'Paused'}
                  {s.last_run_at ? ` · last ran ${timeAgo(s.last_run_at)}` : ''}
                </div>
              </div>
              <button
                className="text-faint hover:text-bad"
                aria-label="Delete schedule"
                onClick={async () => {
                  await api.del(`/agents/${agent.id}/schedules/${s.id}`);
                  loadS();
                }}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]">
            <Field label="When (cron)">
              <Input value={ns.cron} onChange={(e) => setNs({ ...ns, cron: e.target.value })} className="font-mono" />
            </Field>
            <Field label="Input for each run">
              <Input value={ns.input} onChange={(e) => setNs({ ...ns, input: e.target.value })} placeholder={agent.kind === 'researcher' ? 'Leave empty to use the default research question' : 'What should it do each time?'} />
            </Field>
            <div className="flex items-end">
              <Button
                icon={<Plus className="size-4" />}
                onClick={async () => {
                  try {
                    await api.post(`/agents/${agent.id}/schedules`, ns);
                    loadS();
                    toast('Schedule added', 'good');
                  } catch (e) {
                    toast((e as Error).message, 'bad');
                  }
                }}
              >
                Add
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((p) => (
              <button key={p.cron} onClick={() => setNs({ ...ns, cron: p.cron })} className="rounded-md border border-line px-2 py-0.5 text-[12px] text-mute hover:text-ink">
                {p.label}
              </button>
            ))}
          </div>
        </Card>
      </section>
    </div>
  );
}

// ——— Evals ———
export function EvalsTab({ agent }: { agent: any }) {
  const nav = useNavigate();
  const [suites, setSuites] = useState<any[]>([]);
  const [exps, setExps] = useState<any[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api.get('/lab/suites').then(setSuites).catch(() => {});
    api.get(`/agents/experiments?agent=${agent.id}`).then(setExps).catch(() => {});
  }, [agent.id]);
  const run = async (sid: string) => {
    setBusy(sid);
    try {
      await api.post(`/lab/suites/${sid}/run`, { targets: [{ type: 'agent', agentId: agent.id }] });
      nav(`/lab/${sid}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(null);
    }
  };
  const newSuite = async () => {
    const s = await api.post('/lab/suites', { name: `${agent.name} evals`, description: agent.description ?? '' });
    nav(`/lab/${s.id}`);
  };
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <div className="font-semibold">Test this agent</div>
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={newSuite}>
            New suite
          </Button>
        </div>
        {suites.length === 0 ? (
          <EmptyState icon={<FlaskConical className="size-7" />} title="No eval suites yet" action={<Button onClick={newSuite}>Create a suite</Button>}>
            A suite is a set of test inputs with graders. Run it after every change to know whether the agent actually got better.
          </EmptyState>
        ) : (
          <div className="divide-y divide-line rounded-xl border border-line">
            {suites.map((s) => (
              <div key={s.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <Link to={`/lab/${s.id}`} className="tap min-w-0 flex-1 truncate hover:text-accent">
                  {s.name}
                </Link>
                <span className="text-xs text-faint">{s.caseCount} cases</span>
                <Button size="sm" loading={busy === s.id} onClick={() => run(s.id)} icon={<Play className="size-3.5" />}>
                  Run on v{agent.version}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
      {agent.kind === 'researcher' && (
        <section>
          <div className="mb-2 font-semibold">Self-improvement log</div>
          {exps.length === 0 ? (
            <div className="text-sm text-faint">No playbook proposals yet. They appear after research runs with self-improvement on.</div>
          ) : (
            <ExperimentList rows={exps} />
          )}
        </section>
      )}
    </div>
  );
}

export function ExperimentList({ rows, showAgent }: { rows: any[]; showAgent?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="divide-y divide-line rounded-xl border border-line">
      {rows.map((e) => (
        <div key={e.id} className="px-3 py-2.5 text-sm">
          <button className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpen(open === e.id ? null : e.id)}>
            {e.promoted ? <Badge tone="good">promoted{e.version ? ` → v${e.version}` : ''}</Badge> : <Badge>{e.candidate_score == null ? 'recorded' : 'rejected'}</Badge>}
            {showAgent && <span className="font-medium">{e.agent_name}</span>}
            <span className="text-xs text-mute">cycle {e.cycle ?? '—'}</span>
            {e.candidate_score != null && (
              <span className="text-xs">
                candidate <Score value={e.candidate_score} /> vs incumbent <Score value={e.incumbent_score} />
              </span>
            )}
            <span className="ml-auto text-xs text-faint">{timeAgo(e.created_at)}</span>
          </button>
          {open === e.id && (
            <div className="mt-2 space-y-2">
              {e.rationale && <div className="text-xs text-mute">{e.rationale}</div>}
              {e.note && <div className="text-xs text-faint">{e.note}</div>}
              <DiffView before={e.before ?? ''} after={e.after ?? ''} />
              {e.run_id && (
                <Link to={`/agents/${e.agent_id}`} className="inline-flex items-center gap-1 text-xs text-accent2">
                  Open agent <ExternalLink className="size-3" />
                </Link>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export { RunViewer };
