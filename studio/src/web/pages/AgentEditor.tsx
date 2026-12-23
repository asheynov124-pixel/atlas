import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CodeMirror from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import { ArrowLeft, Bot, Brain, Copy, Save, Trash2, Wand2, Play, MessagesSquare, Database, History, Rocket, FlaskConical, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api';
import { useShared } from '../lib/store';
import { Badge, Button, Card, Field, Input, Modal, Select, Tabs, Textarea, Toggle, cx, toast, Spinner } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { Markdown } from '../components/Markdown';
import { DiffView } from '../components/agents/common';
import { PlaygroundTab, ChatTab, MemoryTab, VersionsTab, DeployTab, EvalsTab } from '../components/agents/AgentTabs';

type Tab = 'play' | 'chat' | 'memory' | 'versions' | 'deploy' | 'evals';

export default function AgentEditor() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [agent, setAgent] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('play');
  const [saving, setSaving] = useState(false);
  const [improve, setImprove] = useState(false);
  const [mobilePane, setMobilePane] = useState<'config' | 'work'>('work');

  const load = async () => {
    const a = await api.get(`/agents/${id}`);
    setAgent(a);
    setDraft({ name: a.name, description: a.description ?? '', kind: a.kind, config: a.config });
  };
  useEffect(() => {
    setAgent(null);
    load().catch((e) => toast((e as Error).message, 'bad'));
  }, [id]);

  const dirty = useMemo(() => agent && draft && JSON.stringify({ name: agent.name, description: agent.description ?? '', kind: agent.kind, config: agent.config }) !== JSON.stringify(draft), [agent, draft]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        if (dirty) save();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const save = async (note?: string, override?: any) => {
    const body = override ?? draft;
    setSaving(true);
    try {
      const r = await api.put(`/agents/${id}`, { ...body, note });
      setAgent(r);
      setDraft({ name: r.name, description: r.description ?? '', kind: r.kind, config: r.config });
      toast(r.newVersion ? `Saved as version ${r.version}` : 'Saved', 'good');
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setSaving(false);
    }
  };

  if (!agent || !draft) return <div className="grid h-full place-items-center"><Spinner /></div>;
  const setCfg = (patch: any) => setDraft((d: any) => ({ ...d, config: { ...d.config, ...patch } }));

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <Link to="/agents" className="tap text-mute hover:text-ink" aria-label="Back">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="grid size-7 place-items-center rounded-lg bg-accent/10 text-accent">{draft.kind === 'researcher' ? <Brain className="size-4" /> : <Bot className="size-4" />}</div>
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-w-40 max-w-xs flex-1 bg-transparent font-semibold outline-none" aria-label="Agent name" />
        <Badge>v{agent.version}</Badge>
        {dirty && <Badge tone="warn">unsaved</Badge>}
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="ghost" icon={<Wand2 className="size-3.5" />} onClick={() => setImprove(true)}>
            <span className="hidden sm:inline">Improve with AI</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Duplicate"
            onClick={async () => {
              const r = await api.post(`/agents/${id}/duplicate`);
              nav(`/agents/${r.id}`);
            }}
          >
            <Copy className="size-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Delete"
            onClick={async () => {
              if (!confirm(`Delete "${agent.name}", its memory, versions and schedules?`)) return;
              await api.del(`/agents/${id}`);
              nav('/agents');
            }}
          >
            <Trash2 className="size-3.5" />
          </Button>
          <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} disabled={!dirty} loading={saving} onClick={() => save()}>
            Save
          </Button>
        </div>
      </div>

      <div className="flex border-b border-line px-4 py-1.5 lg:hidden">
        <Tabs
          value={mobilePane}
          onChange={setMobilePane}
          tabs={[
            { id: 'work', label: 'Run & test' },
            { id: 'config', label: 'Configure' },
          ]}
        />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className={cx('min-h-0 overflow-y-auto border-r border-line p-4 md:p-5', mobilePane === 'config' ? 'block' : 'hidden lg:block')}>
          <ConfigForm draft={draft} setDraft={setDraft} setCfg={setCfg} />
        </div>
        <div className={cx('flex min-h-0 flex-col', mobilePane === 'work' ? 'flex' : 'hidden lg:flex')}>
          <div className="overflow-x-auto border-b border-line px-4 py-2">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'play', label: 'Playground', icon: <Play className="size-3.5" /> },
                { id: 'chat', label: 'Chat', icon: <MessagesSquare className="size-3.5" /> },
                { id: 'memory', label: 'Memory', icon: <Database className="size-3.5" /> },
                { id: 'versions', label: 'Versions', icon: <History className="size-3.5" /> },
                { id: 'deploy', label: 'Deploy', icon: <Rocket className="size-3.5" /> },
                { id: 'evals', label: 'Evals', icon: <FlaskConical className="size-3.5" /> },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
            {dirty && (tab === 'play' || tab === 'chat') && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">
                <AlertTriangle className="size-3.5" /> Runs use the saved version (v{agent.version}). Save to test your changes.
              </div>
            )}
            {tab === 'play' && <PlaygroundTab agent={agent} />}
            {tab === 'chat' && <ChatTab agent={agent} />}
            {tab === 'memory' && <MemoryTab agent={agent} />}
            {tab === 'versions' && <VersionsTab agent={agent} onRestored={load} />}
            {tab === 'deploy' && <DeployTab agent={agent} onChanged={load} />}
            {tab === 'evals' && <EvalsTab agent={agent} />}
          </div>
        </div>
      </div>

      <ImproveModal
        open={improve}
        onClose={() => setImprove(false)}
        agentId={id}
        onAccept={async (proposed) => {
          const next = { ...draft, config: proposed };
          setDraft(next);
          await save('Improvement suggested by AI', next);
          setImprove(false);
        }}
      />
    </div>
  );
}

function ConfigForm({ draft, setDraft, setCfg }: { draft: any; setDraft: (d: any) => void; setCfg: (p: any) => void }) {
  const shared = useShared();
  const [catalog, setCatalog] = useState<{ groups: any[]; skills: any[] }>({ groups: [], skills: [] });
  const [mcp, setMcp] = useState<any[]>([]);
  const [suites, setSuites] = useState<any[]>([]);
  const light = typeof document !== 'undefined' && document.documentElement.classList.contains('light');
  useEffect(() => {
    api.get('/tool-catalog').then(setCatalog).catch(() => {});
    api.get('/agents/meta/mcp').then(setMcp).catch(() => {});
    api.get('/lab/suites').then(setSuites).catch(() => {});
  }, []);
  const c = draft.config;
  const s = shared.settings;
  const toggleIn = (key: 'tools' | 'mcpServers' | 'skills', v: string) => {
    const cur: string[] = c[key] ?? [];
    setCfg({ [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const r = c.researcher;
  const setR = (p: any) => setCfg({ researcher: { ...r, ...p } });

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <Field label="Description">
          <Input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="What this agent is for" />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Type">
            <Tabs
              value={draft.kind}
              onChange={(k) => setDraft({ ...draft, kind: k })}
              tabs={[
                { id: 'standard', label: 'Agent', icon: <Bot className="size-3.5" /> },
                { id: 'researcher', label: 'Recursive researcher', icon: <Brain className="size-3.5" /> },
              ]}
            />
          </Field>
          <Field label="Model">
            <ModelPicker value={c.model} onChange={(v) => setCfg({ model: v })} allowRoles />
          </Field>
        </div>
      </section>

      <section>
        <div className="mb-1.5 text-xs font-medium text-mute">System prompt</div>
        <div className="overflow-hidden rounded-lg border border-line text-[13px]">
          <CodeMirror value={c.system} height="340px" theme={light ? 'light' : oneDark} extensions={[markdown(), EditorView.lineWrapping]} basicSetup={{ lineNumbers: false, foldGutter: false }} onChange={(v) => setCfg({ system: v })} />
        </div>
        <div className="mt-1 text-xs text-faint">{c.system.split(/\s+/).filter(Boolean).length} words. Memory recall, skills and the date are appended automatically at run time.</div>
      </section>

      <section>
        <div className="mb-2 text-xs font-medium text-mute">Tools</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {catalog.groups.map((g) => {
            const on = c.tools.includes(g.id);
            const blocked = (g.id === 'shell' && s && !s.agents.allowShell) || (g.id === 'code' && s && !s.agents.allowCodeExec);
            return (
              <button key={g.id} onClick={() => toggleIn('tools', g.id)} className={cx('rounded-lg border p-2.5 text-left transition', on ? 'border-accent/50 bg-accent/5' : 'border-line hover:border-faint')}>
                <div className="flex items-center justify-between text-sm font-medium">
                  {g.label}
                  <span className={cx('size-3.5 rounded-full border-2', on ? 'border-accent bg-accent' : 'border-line')} />
                </div>
                <div className="mt-0.5 text-xs text-mute">{g.description}</div>
                {on && blocked && <div className="mt-1 text-[12px] text-warn">Disabled in Settings — the agent won’t get this tool.</div>}
              </button>
            );
          })}
        </div>
        {c.tools.includes('skills') && catalog.skills.length > 0 && (
          <div className="mt-3">
            <div className="mb-1 text-xs text-mute">Skills {!(c.skills?.length) && <span className="text-faint">(none selected = all enabled skills)</span>}</div>
            <div className="flex flex-wrap gap-1.5">
              {catalog.skills.map((sk) => (
                <button key={sk.dir} title={sk.description} onClick={() => toggleIn('skills', sk.dir)} className={cx('rounded-md border px-2 py-1 text-xs', c.skills?.includes(sk.dir) ? 'border-accent/50 bg-accent/10' : 'border-line text-mute')}>
                  {sk.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="mt-3">
          <div className="mb-1 text-xs text-mute">MCP servers</div>
          {mcp.length === 0 ? (
            <div className="text-xs text-faint">
              None installed. <Link to="/market" className="text-accent">Find MCP servers in the Marketplace →</Link>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {mcp.map((m) => (
                <button key={m.id} onClick={() => toggleIn('mcpServers', m.name)} disabled={!m.enabled} className={cx('rounded-md border px-2 py-1 text-xs disabled:opacity-40', c.mcpServers.includes(m.name) ? 'border-accent/50 bg-accent/10' : 'border-line text-mute')}>
                  {m.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <Field label="Max steps per run" hint="Model turns before it must stop.">
          <Input type="number" min={1} max={200} value={c.maxSteps} onChange={(e) => setCfg({ maxSteps: Number(e.target.value) })} />
        </Field>
        <Field label="Budget per run (USD)" hint="Hard stop, shared with sub-agents. 0 = none.">
          <Input type="number" min={0} step={0.5} value={c.budgetUsd} onChange={(e) => setCfg({ budgetUsd: Number(e.target.value) })} />
        </Field>
        <Field label="Effort" hint="Reasoning depth where supported.">
          <Select value={c.effort ?? ''} onChange={(e) => setCfg({ effort: e.target.value || undefined })} className="w-full">
            <option value="">Model default</option>
            {['low', 'medium', 'high', 'xhigh', 'max'].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </Select>
        </Field>
        {c.tools.includes('subagents') && (
          <Field label="Max sub-agent depth" hint="How deep delegation may recurse.">
            <Input type="number" min={0} max={5} value={c.maxDepth} onChange={(e) => setCfg({ maxDepth: Number(e.target.value) })} />
          </Field>
        )}
        <Field label="Output">
          <Select value={c.outputFormat ?? 'text'} onChange={(e) => setCfg({ outputFormat: e.target.value })} className="w-full">
            <option value="text">Text / Markdown</option>
            <option value="json">JSON only</option>
          </Select>
        </Field>
        <div className="flex items-end pb-2">
          <Toggle checked={c.memory} onChange={(v) => setCfg({ memory: v })} label="Long-term memory" />
        </div>
      </section>

      {draft.kind === 'researcher' && r && (
        <section className="space-y-3 rounded-xl border border-accent/30 bg-accent/5 p-4">
          <div className="flex items-center gap-2 font-semibold">
            <Brain className="size-4 text-accent" /> Research program
          </div>
          <p className="text-xs text-mute">
            Each run: recall → hypotheses → investigate (with sub-researchers and experiments) → independent evaluation → lessons to memory → propose a better playbook, adopted only if it beats the current one on the linked eval suite.
          </p>
          <Field label="Default research question (used by schedules and empty runs)">
            <Textarea rows={2} value={r.goal ?? ''} onChange={(e) => setR({ goal: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Cycles">
              <Input type="number" min={1} max={20} value={r.cycles} onChange={(e) => setR({ cycles: Number(e.target.value) })} />
            </Field>
            <Field label="Hypotheses per cycle">
              <Input type="number" min={1} max={8} value={r.hypothesesPerCycle} onChange={(e) => setR({ hypothesesPerCycle: Number(e.target.value) })} />
            </Field>
            <Field label="Stop after N flat cycles">
              <Input type="number" min={1} max={10} value={r.plateau} onChange={(e) => setR({ plateau: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label="Evaluation rubric (scored by your Verifier model)">
            <Textarea rows={3} value={r.metric} onChange={(e) => setR({ metric: e.target.value })} />
          </Field>
          <Field label="Playbook — the part of its prompt the agent may rewrite">
            <Textarea rows={6} className="font-mono text-xs" value={r.playbook} onChange={(e) => setR({ playbook: e.target.value })} />
          </Field>
          <Toggle checked={r.selfImprove} onChange={(v) => setR({ selfImprove: v })} label="Self-improvement (propose playbook edits each cycle)" />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Eval suite for promotion" hint={!r.evalSuiteId ? 'Without a suite, proposals are recorded but never applied.' : undefined}>
              <Select value={r.evalSuiteId ?? ''} onChange={(e) => setR({ evalSuiteId: e.target.value || undefined })} className="w-full">
                <option value="">— none —</option>
                {suites.map((su) => (
                  <option key={su.id} value={su.id}>
                    {su.name} ({su.caseCount})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Minimum gain to promote" hint="e.g. 0.02 = 2 points">
              <Input type="number" step={0.01} min={0} max={0.5} value={r.minGain} onChange={(e) => setR({ minGain: Number(e.target.value) })} />
            </Field>
            <Field label="Cases per promotion check" hint="Cost control.">
              <Input type="number" min={1} max={50} value={r.promotionCases} onChange={(e) => setR({ promotionCases: Number(e.target.value) })} />
            </Field>
          </div>
        </section>
      )}
    </div>
  );
}

function ImproveModal({ open, onClose, agentId, onAccept }: { open: boolean; onClose: () => void; agentId: string; onAccept: (proposed: any) => void }) {
  const [model, setModel] = useState('default');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  useEffect(() => {
    if (open) setRes(null);
  }, [open]);
  const run = async () => {
    setBusy(true);
    try {
      setRes(await api.post(`/agents/${agentId}/improve`, { model: model === 'default' ? undefined : model }));
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const fieldChanges = res
    ? (['tools', 'model', 'maxSteps', 'budgetUsd', 'memory', 'outputFormat'] as const).filter((k) => JSON.stringify(res.current[k]) !== JSON.stringify(res.proposed[k]))
    : [];
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Improve this agent with AI"
      footer={
        res ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Reject
            </Button>
            <Button variant="primary" onClick={() => onAccept(res.proposed)}>
              Accept & save new version
            </Button>
          </>
        ) : (
          <Button variant="primary" loading={busy} onClick={run} icon={<Wand2 className="size-4" />}>
            Review my agent
          </Button>
        )
      }
    >
      {!res ? (
        <div className="space-y-3 text-sm text-mute">
          <p>A model reviews the configuration and the last few runs (inputs, outputs, errors, eval scores) and proposes a better version. Nothing changes until you accept.</p>
          <Field label="Reviewer model">
            <ModelPicker value={model} onChange={setModel} allowRoles />
          </Field>
        </div>
      ) : (
        <div className="space-y-4">
          <Card className="p-4">
            <Markdown>{res.critique || '_No critique returned._'}</Markdown>
            {res.rationale && <p className="mt-2 text-sm text-mute">{res.rationale}</p>}
          </Card>
          {fieldChanges.length > 0 && (
            <div className="text-sm">
              {fieldChanges.map((k) => (
                <div key={k} className="flex gap-2">
                  <span className="w-28 text-mute">{k}</span>
                  <span className="text-bad line-through">{JSON.stringify(res.current[k])}</span>
                  <span>→</span>
                  <span className="text-good">{JSON.stringify(res.proposed[k])}</span>
                </div>
              ))}
            </div>
          )}
          <div>
            <div className="mb-1 text-xs font-medium text-mute">System prompt</div>
            <DiffView before={res.current.system} after={res.proposed.system} />
          </div>
        </div>
      )}
    </Modal>
  );
}
