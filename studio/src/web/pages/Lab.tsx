import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FlaskConical, Plus, Trash2, Wand2, ClipboardPaste, Play, Swords, Brain, ArrowLeft, Trophy, Eye, X, ChevronRight } from 'lucide-react';
import { api, money, timeAgo } from '../lib/api';
import { useRun } from '../lib/useRun';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, cx, toast, Spinner } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { Markdown } from '../components/Markdown';
import { RunViewer, Score, ScoreChart, StatusBadge, scoreTone } from '../components/agents/common';
import { ExperimentList } from '../components/agents/AgentTabs';

const GRADERS = [
  { id: 'contains', label: 'Contains', hint: 'All listed strings must appear (one per line)' },
  { id: 'exact', label: 'Exact', hint: 'Whole answer equals expected (case/space-insensitive)' },
  { id: 'regex', label: 'Regex', hint: '/pattern/flags' },
  { id: 'json_match', label: 'JSON match', hint: 'Output JSON contains these fields/values' },
  { id: 'llm_judge', label: 'AI judge', hint: 'Verifier model scores against a rubric' },
  { id: 'js', label: 'JavaScript', hint: '(output, testCase) => number | boolean' },
];

export default function Lab() {
  const { id } = useParams();
  if (id) return <SuiteView id={id} />;
  return <LabHome />;
}

function LabHome() {
  const [tab, setTab] = useState<'suites' | 'arena' | 'experiments'>('suites');
  return (
    <div>
      <PageHeader
        title="Lab"
        subtitle="Test agents and models with eval suites, compare them head to head, and watch researchers improve themselves."
        icon={<FlaskConical className="size-5" />}
      />
      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'suites', label: 'Eval suites', icon: <FlaskConical className="size-3.5" /> },
          { id: 'arena', label: 'Prompt arena', icon: <Swords className="size-3.5" /> },
          { id: 'experiments', label: 'Self-improvement', icon: <Brain className="size-3.5" /> },
        ]}
      />
      {tab === 'suites' && <SuiteList />}
      {tab === 'arena' && <Arena />}
      {tab === 'experiments' && <Experiments />}
    </div>
  );
}

function SuiteList() {
  const nav = useNavigate();
  const [suites, setSuites] = useState<any[] | null>(null);
  useEffect(() => {
    api.get('/lab/suites').then(setSuites);
  }, []);
  const create = async () => {
    const s = await api.post('/lab/suites', { name: 'New eval suite' });
    nav(`/lab/${s.id}`);
  };
  if (!suites) return <Spinner />;
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>
          New suite
        </Button>
      </div>
      {suites.length === 0 ? (
        <EmptyState icon={<FlaskConical className="size-8" />} title="No eval suites yet" action={<Button variant="primary" onClick={create}>Create your first suite</Button>}>
          A suite is a list of inputs with a way to grade each answer. Run it whenever you change a prompt or a model, and you’ll know — not guess — whether it got better.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {suites.map((s) => (
            <Link key={s.id} to={`/lab/${s.id}`}>
              <Card className="h-full p-4 hover:border-faint">
                <div className="font-medium">{s.name}</div>
                {s.description && <p className="mt-1 line-clamp-2 text-sm text-mute">{s.description}</p>}
                <div className="mt-3 flex items-center gap-2 text-xs text-mute">
                  <Badge>{s.caseCount} cases</Badge>
                  {s.lastScore != null && (
                    <span>
                      last <Score value={s.lastScore} />
                    </span>
                  )}
                  <span className="ml-auto">{timeAgo(s.lastRunAt ?? s.updated_at)}</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// ——— Suite view ———
function SuiteView({ id }: { id: string }) {
  const nav = useNavigate();
  const [suite, setSuite] = useState<any>(null);
  const [cases, setCases] = useState<any[]>([]);
  const [meta, setMeta] = useState({ name: '', description: '' });
  const [dirty, setDirty] = useState(false);
  const [batches, setBatches] = useState<any[]>([]);
  const [activeBatch, setActiveBatch] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  const [gen, setGen] = useState(false);

  const load = async () => {
    const s = await api.get(`/lab/suites/${id}`);
    setSuite(s);
    setCases(s.cases);
    setMeta({ name: s.name, description: s.description ?? '' });
    setDirty(false);
  };
  const loadBatches = () =>
    api.get(`/lab/suites/${id}/runs`).then((b) => {
      setBatches(b);
      setActiveBatch((cur) => cur ?? b[0]?.runId ?? null);
    });
  useEffect(() => {
    load().catch((e) => toast(e.message, 'bad'));
    loadBatches();
  }, [id]);

  const save = async () => {
    const s = await api.put(`/lab/suites/${id}`, { ...meta, cases });
    setSuite(s);
    setCases(s.cases);
    setDirty(false);
    toast('Suite saved', 'good');
  };
  const edit = (i: number, patch: any) => {
    setCases((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
    setDirty(true);
  };

  const trend = useMemo(() => {
    const byTarget = new Map<string, { x: string; y: number | null }[]>();
    [...batches].reverse().forEach((b, i) =>
      b.targets.forEach((t: any) => {
        const arr = byTarget.get(t.label) ?? [];
        arr.push({ x: `#${i + 1}`, y: t.score });
        byTarget.set(t.label, arr);
      }),
    );
    const main = [...byTarget.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    return main ? { label: main[0], points: main[1] } : null;
  }, [batches]);

  if (!suite) return <Spinner />;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => nav('/lab')} className="text-mute hover:text-ink" aria-label="Back">
          <ArrowLeft className="size-4" />
        </button>
        <input
          value={meta.name}
          onChange={(e) => {
            setMeta({ ...meta, name: e.target.value });
            setDirty(true);
          }}
          className="min-w-0 flex-1 bg-transparent text-xl font-semibold outline-none"
        />
        {dirty && <Badge tone="warn">unsaved</Badge>}
        <Button variant="primary" disabled={!dirty} onClick={save}>
          Save
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            if (!confirm('Delete this suite and its run history?')) return;
            await api.del(`/lab/suites/${id}`);
            nav('/lab');
          }}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      <Textarea
        rows={2}
        value={meta.description}
        onChange={(e) => {
          setMeta({ ...meta, description: e.target.value });
          setDirty(true);
        }}
        placeholder="What does this suite test? (Also used when generating cases with AI.)"
      />

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Cases ({cases.length})</h2>
          <div className="ml-auto flex flex-wrap gap-1.5">
            <Button size="sm" icon={<ClipboardPaste className="size-3.5" />} onClick={() => setBulk(true)}>
              Paste many
            </Button>
            <Button size="sm" icon={<Wand2 className="size-3.5" />} onClick={() => setGen(true)}>
              Generate with AI
            </Button>
            <Button
              size="sm"
              icon={<Plus className="size-3.5" />}
              onClick={() => {
                setCases((cs) => [...cs, { id: `case_${Date.now().toString(36)}`, input: '', grader: 'llm_judge', weight: 1 }]);
                setDirty(true);
              }}
            >
              Add case
            </Button>
          </div>
        </div>
        {cases.length === 0 ? (
          <EmptyState title="No cases yet">Add a few by hand, paste a list, or let AI draft them from the description.</EmptyState>
        ) : (
          <div className="space-y-2">
            {cases.map((c, i) => (
              <CaseRow key={c.id} c={c} n={i + 1} onChange={(p) => edit(i, p)} onDelete={() => (setCases((cs) => cs.filter((_, j) => j !== i)), setDirty(true))} />
            ))}
          </div>
        )}
      </section>

      <RunPanel
        suiteId={id}
        disabled={dirty || !cases.length}
        onStarted={(runId) => {
          setActiveBatch(runId);
          loadBatches();
        }}
      />

      {trend && trend.points.length > 1 && (
        <Card className="p-4">
          <ScoreChart label={`Score over runs — ${trend.label}`} points={trend.points} />
        </Card>
      )}

      {batches.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Runs</h2>
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
            {batches.map((b) => (
              <button key={b.runId} onClick={() => setActiveBatch(b.runId)} className={cx('shrink-0 rounded-lg border px-3 py-2 text-left text-xs', activeBatch === b.runId ? 'border-accent/50 bg-accent/5' : 'border-line hover:border-faint')}>
                <div className="text-faint">{timeAgo(b.created_at)}</div>
                {b.targets.map((t: any) => (
                  <div key={t.evalRunId} className="flex items-center gap-2">
                    <span className="max-w-[140px] truncate">{t.label}</span>
                    {t.status === 'running' ? <Badge tone="accent">running</Badge> : <Score value={t.score} />}
                  </div>
                ))}
              </button>
            ))}
          </div>
          {activeBatch && <BatchView key={activeBatch} runId={activeBatch} onDone={loadBatches} />}
        </section>
      )}

      <BulkModal
        open={bulk}
        onClose={() => setBulk(false)}
        onAdd={(more) => {
          setCases((cs) => [...cs, ...more]);
          setDirty(true);
        }}
      />
      <GenerateModal
        open={gen}
        onClose={() => setGen(false)}
        suiteId={id}
        description={meta.description || meta.name}
        onAdd={(more) => {
          setCases((cs) => [...cs, ...more]);
          setDirty(true);
        }}
      />
    </div>
  );
}

function CaseRow({ c, n, onChange, onDelete }: { c: any; n: number; onChange: (p: any) => void; onDelete: () => void }) {
  const g = GRADERS.find((x) => x.id === c.grader);
  const argLabel = c.grader === 'llm_judge' ? 'Rubric' : c.grader === 'js' ? 'Grader function' : c.grader === 'json_match' ? 'Expected JSON' : c.grader === 'regex' ? 'Pattern' : 'Expected';
  const argValue = c.grader === 'llm_judge' ? (c.rubric ?? '') : c.grader === 'json_match' || c.grader === 'exact' ? (typeof c.expected === 'string' ? c.expected : c.expected ? JSON.stringify(c.expected) : (c.graderArg ?? '')) : (c.graderArg ?? c.expected ?? '');
  const setArg = (v: string) => {
    if (c.grader === 'llm_judge') onChange({ rubric: v });
    else if (c.grader === 'json_match' || c.grader === 'exact') onChange({ expected: v, graderArg: undefined });
    else onChange({ graderArg: v });
  };
  return (
    <Card className="grid gap-2 p-3 md:grid-cols-[24px_minmax(0,1.4fr)_150px_minmax(0,1fr)_60px_24px]">
      <div className="pt-2 text-xs text-faint">{n}</div>
      <Textarea rows={2} value={c.input} onChange={(e) => onChange({ input: e.target.value })} placeholder="Input / task" className="text-[13px]" />
      <div>
        <Select value={c.grader} onChange={(e) => onChange({ grader: e.target.value })} className="w-full">
          {GRADERS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </Select>
        <div className="mt-1 text-[12px] leading-tight text-faint">{g?.hint}</div>
      </div>
      <Textarea rows={2} value={argValue} onChange={(e) => setArg(e.target.value)} placeholder={argLabel} className={cx('text-[13px]', c.grader === 'js' && 'font-mono text-[12px]')} />
      <Input type="number" min={0} step={0.5} value={c.weight ?? 1} onChange={(e) => onChange({ weight: Number(e.target.value) })} title="Weight" />
      <button onClick={onDelete} className="pt-2 text-faint hover:text-bad" aria-label="Delete case">
        <Trash2 className="size-4" />
      </button>
    </Card>
  );
}

function BulkModal({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (c: any[]) => void }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<any[]>([]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!text.trim()) return setPreview([]);
      api.post('/lab/parse-cases', { text }).then((r) => setPreview(r.cases)).catch(() => setPreview([]));
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Paste many cases"
      footer={
        <Button
          variant="primary"
          disabled={!preview.length}
          onClick={() => {
            onAdd(preview);
            setText('');
            onClose();
          }}
        >
          Add {preview.length} cases
        </Button>
      }
    >
      <p className="mb-2 text-sm text-mute">One input per line · or <code>input⇥expected</code> · or CSV with a header row (input, expected, grader, rubric, graderArg, weight) · or a JSON array.</p>
      <Textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-xs" placeholder={'input,expected,grader\nWhat is 2+2?,4,contains\nCapital of France?,Paris,exact'} />
      {preview.length > 0 && (
        <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-line text-xs">
          {preview.map((c, i) => (
            <div key={i} className="flex gap-2 border-b border-line px-2 py-1 last:border-0">
              <Badge>{c.grader}</Badge>
              <span className="truncate">{c.input}</span>
              {c.expected && <span className="ml-auto shrink-0 text-faint">→ {String(c.expected).slice(0, 40)}</span>}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function GenerateModal({ open, onClose, suiteId, description, onAdd }: { open: boolean; onClose: () => void; suiteId: string; description: string; onAdd: (c: any[]) => void }) {
  const [desc, setDesc] = useState(description);
  const [count, setCount] = useState(8);
  const [model, setModel] = useState('default');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setDesc(description);
  }, [open]);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/lab/suites/${suiteId}/generate`, { description: desc, count, model: model === 'default' ? undefined : model });
      onAdd(r.cases);
      toast(`Added ${r.cases.length} cases — review, then Save`, 'good');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Generate cases with AI"
      footer={
        <Button variant="primary" loading={busy} disabled={!desc.trim()} onClick={go} icon={<Wand2 className="size-4" />}>
          Generate
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="What should these cases test?">
          <Textarea rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="An agent that summarises NJ appellate opinions: correct holding, docket number, published vs unpublished, no hallucinated cases." />
        </Field>
        <div className="flex gap-3">
          <Field label="How many">
            <Input type="number" min={1} max={40} value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-24" />
          </Field>
          <Field label="Model">
            <ModelPicker value={model} onChange={setModel} allowRoles />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

type TargetDraft = { type: 'agent'; agentId: string; version?: number } | { type: 'model'; model: string; system?: string };

function RunPanel({ suiteId, disabled, onStarted }: { suiteId: string; disabled: boolean; onStarted: (runId: string) => void }) {
  const [agents, setAgents] = useState<any[]>([]);
  const [targets, setTargets] = useState<TargetDraft[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/lab/targets').then((a) => {
      setAgents(a);
      if (a.length) setTargets([{ type: 'agent', agentId: a[0].id }]);
      else setTargets([{ type: 'model', model: 'default' }]);
    });
  }, []);
  const set = (i: number, t: TargetDraft) => setTargets((ts) => ts.map((x, j) => (j === i ? t : x)));
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/lab/suites/${suiteId}/run`, { targets });
      onStarted(r.runId);
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="font-semibold">Run</h2>
        <span className="text-xs text-mute">{targets.length > 1 ? 'A/B — targets run side by side on every case' : 'Add a second target to compare head to head'}</span>
      </div>
      <div className="space-y-2">
        {targets.map((t, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
            <Badge>{String.fromCharCode(65 + i)}</Badge>
            <Select value={t.type} onChange={(e) => set(i, e.target.value === 'agent' ? { type: 'agent', agentId: agents[0]?.id ?? '' } : { type: 'model', model: 'default' })}>
              <option value="agent" disabled={!agents.length}>
                Agent
              </option>
              <option value="model">Model + prompt</option>
            </Select>
            {t.type === 'agent' ? (
              <>
                <Select value={t.agentId} onChange={(e) => set(i, { type: 'agent', agentId: e.target.value })} className="min-w-0 flex-1">
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
                <Select value={t.version ?? ''} onChange={(e) => set(i, { ...t, version: e.target.value ? Number(e.target.value) : undefined })}>
                  <option value="">current</option>
                  {agents
                    .find((a) => a.id === t.agentId)
                    ?.versions.map((v: any) => (
                      <option key={v.version} value={v.version}>
                        v{v.version}
                        {v.score != null ? ` · ${Math.round(v.score * 100)}%` : ''}
                      </option>
                    ))}
                </Select>
              </>
            ) : (
              <>
                <ModelPicker value={t.model} onChange={(m) => set(i, { ...t, model: m })} allowRoles />
                <Input className="min-w-0 flex-1" value={t.system ?? ''} onChange={(e) => set(i, { ...t, system: e.target.value })} placeholder="System prompt (optional)" />
              </>
            )}
            {targets.length > 1 && (
              <button onClick={() => setTargets((ts) => ts.filter((_, j) => j !== i))} className="text-faint hover:text-bad" aria-label="Remove target">
                <X className="size-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {targets.length < 6 && (
          <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setTargets((ts) => [...ts, agents.length ? { type: 'agent', agentId: agents[0].id } : { type: 'model', model: 'default' }])}>
            Add target
          </Button>
        )}
        {disabled && <span className="text-xs text-warn">Save the suite first.</span>}
        <Button variant="primary" className="ml-auto" icon={<Play className="size-4" />} loading={busy} disabled={disabled || !targets.length} onClick={run}>
          Run suite
        </Button>
      </div>
    </Card>
  );
}

function BatchView({ runId, onDone }: { runId: string; onDone: () => void }) {
  const [detail, setDetail] = useState<any>(null);
  const [trace, setTrace] = useState<string | null>(null);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const load = () => api.get(`/lab/batches/${runId}`).then(setDetail).catch(() => {});
  const state = useRun(runId, (ev) => {
    if (ev.type === 'case_result' && !ev.live) load();
  });
  useEffect(() => {
    load();
  }, [runId]);
  useEffect(() => {
    if (state.status === 'done' || state.status === 'error' || state.status === 'cancelled') {
      load();
      onDone();
    }
  }, [state.status]);
  const progress = [...state.events].reverse().find((e) => e.type === 'case_result')?.progress;
  if (!detail) return <Spinner />;
  const T = detail.targets;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3 text-xs">
        <StatusBadge status={state.status === 'idle' ? 'running' : state.status} />
        {progress && state.status === 'running' && (
          <span className="text-mute">
            {progress.done}/{progress.total} graded
          </span>
        )}
        <span className="text-mute">{money(state.cost)}</span>
        {state.status === 'running' && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => api.post(`/runs/${runId}/cancel`)}>
            Stop
          </Button>
        )}
      </div>
      <div className={cx('grid gap-px bg-line', T.length === 2 && 'sm:grid-cols-2', T.length === 4 && 'sm:grid-cols-2', (T.length === 3 || T.length > 4) && 'sm:grid-cols-2 lg:grid-cols-3')}>
        {T.map((t: any, i: number) => (
          <div key={t.evalRunId} className="bg-panel p-3">
            <div className="flex items-center gap-2">
              <Badge>{String.fromCharCode(65 + i)}</Badge>
              <span className="truncate text-sm font-medium">{t.label}</span>
              {T.length > 1 && t.wins === Math.max(...T.map((x: any) => x.wins)) && t.wins > 0 && <Trophy className="size-3.5 text-warn" />}
            </div>
            <div className="mt-2 flex items-end gap-4 text-xs text-mute">
              <div>
                <div className={cx('text-2xl font-semibold', scoreTone(t.score))}>{t.score == null ? '—' : `${Math.round(t.score * 100)}%`}</div>
                score
              </div>
              {T.length > 1 && (
                <div>
                  <div className="text-base font-semibold text-ink">{t.wins}</div>
                  wins
                </div>
              )}
              <div>
                <div className="text-base font-semibold text-ink">{money(t.cost)}</div>
                cost
              </div>
              <div>
                <div className="text-base font-semibold text-ink">{(t.avgLatencyMs / 1000).toFixed(1)}s</div>
                avg time
              </div>
            </div>
          </div>
        ))}
      </div>
      {T.length > 1 && <div className="border-t border-line px-3 py-1.5 text-[12px] text-faint">{detail.ties} tied case(s)</div>}
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full text-sm">
          <thead className="bg-panel2 text-left text-xs text-mute">
            <tr>
              <th className="px-3 py-2">Case</th>
              {T.map((t: any, i: number) => (
                <th key={i} className="px-3 py-2 text-center">
                  {String.fromCharCode(65 + i)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {detail.cases.map((c: any) => {
              const rs = T.map((t: any) => t.results.find((r: any) => r.caseId === c.id));
              const best = Math.max(...rs.map((r: any) => r?.score ?? -1));
              return (
                <Fragment key={c.id}>
                  <tr className="cursor-pointer border-t border-line hover:bg-panel2/50" onClick={() => setOpenCase(openCase === c.id ? null : c.id)}>
                    <td className="max-w-[320px] px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <ChevronRight className={cx('size-3.5 shrink-0 text-faint transition', openCase === c.id && 'rotate-90')} />
                        <span className="truncate">{c.input}</span>
                      </div>
                    </td>
                    {rs.map((r: any, i: number) => (
                      <td key={i} className="px-3 py-2 text-center">
                        {r ? (
                          <span className={cx('inline-block min-w-[44px] rounded-md px-1.5 py-0.5 text-xs', T.length > 1 && r.score === best && best >= 0 && rs.filter((x: any) => x?.score === best).length === 1 && 'bg-good/10')}>
                            <Score value={r.score} />
                          </span>
                        ) : (
                          <span className="text-faint">…</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  {openCase === c.id && (
                    <tr className="border-t border-line bg-panel2/30">
                      <td colSpan={T.length + 1} className="p-3">
                        <div className={cx('grid gap-3', T.length > 1 && 'md:grid-cols-2')}>
                          {rs.map((r: any, i: number) => (
                            <div key={i} className="min-w-0 rounded-lg border border-line bg-panel p-3">
                              <div className="mb-1 flex items-center gap-2 text-xs">
                                <Badge>{String.fromCharCode(65 + i)}</Badge>
                                {r && <Score value={r.score} />}
                                {r?.runId && (
                                  <button className="ml-auto inline-flex items-center gap-1 text-accent2" onClick={() => setTrace(r.runId)}>
                                    <Eye className="size-3" /> trace
                                  </button>
                                )}
                              </div>
                              {r ? (
                                <>
                                  <div className="mb-2 text-xs text-mute">{r.reason}</div>
                                  {r.error && <div className="mb-2 text-xs text-bad">{r.error}</div>}
                                  <div className="max-h-64 overflow-y-auto text-sm">
                                    <Markdown>{r.output || '_(empty)_'}</Markdown>
                                  </div>
                                </>
                              ) : (
                                <Spinner />
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Modal open={!!trace} onClose={() => setTrace(null)} wide title="Trace">
        {trace && <RunViewer runId={trace} />}
      </Modal>
    </Card>
  );
}

// ——— Arena ———
function Arena() {
  const [prompt, setPrompt] = useState('');
  const [system, setSystem] = useState('');
  const [models, setModels] = useState<string[]>(['default', 'fast']);
  const [arena, setArena] = useState<{ arenaId: string; runId: string; slots: number } | null>(null);
  const [reveal, setReveal] = useState<{ models: string[]; winner: number | null } | null>(null);
  const [board, setBoard] = useState<any[]>([]);
  const state = useRun(arena?.runId);
  const loadBoard = () => api.get('/lab/arena/leaderboard').then(setBoard).catch(() => {});
  useEffect(() => {
    loadBoard();
  }, []);
  const go = async () => {
    try {
      setReveal(null);
      const r = await api.post('/lab/arena', { prompt, system, models });
      setArena(r);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };
  const vote = async (w: number | null) => {
    const r = await api.post(`/lab/arena/${arena!.arenaId}/vote`, { winner: w });
    setReveal(r);
    loadBoard();
  };
  const slotText = (i: number) => state.items.filter((it) => it.kind === 'text' && it.channel === `slot-${i}`).map((it) => it.text).join('');
  const slotDone = (i: number) => state.events.find((e) => (e.type === 'slot_done' || e.type === 'slot_error') && e.slot === i);
  const allDone = arena && Array.from({ length: arena.slots }).every((_, i) => slotDone(i));
  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <p className="text-sm text-mute">One prompt, several models, answers side by side with the names hidden. Vote for the best — your votes build a personal leaderboard.</p>
        <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Draft a one-paragraph opening for a motion to compel discovery responses that are 60 days overdue." />
        <Input value={system} onChange={(e) => setSystem(e.target.value)} placeholder="System prompt (optional)" />
        <div className="flex flex-wrap items-center gap-2">
          {models.map((m, i) => (
            <div key={i} className="flex items-center gap-1">
              <ModelPicker value={m} onChange={(v) => setModels((ms) => ms.map((x, j) => (j === i ? v : x)))} allowRoles compact />
              {models.length > 2 && (
                <button onClick={() => setModels((ms) => ms.filter((_, j) => j !== i))} className="text-faint hover:text-bad" aria-label="Remove model">
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          {models.length < 4 && (
            <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setModels((ms) => [...ms, 'default'])}>
              Model
            </Button>
          )}
          <Button variant="primary" className="ml-auto" icon={<Swords className="size-4" />} disabled={!prompt.trim()} onClick={go}>
            Battle
          </Button>
        </div>
      </Card>

      {arena && (
        <>
          <div className={cx('grid gap-3', arena.slots === 2 ? 'md:grid-cols-2' : arena.slots === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2 xl:grid-cols-4')}>
            {Array.from({ length: arena.slots }).map((_, i) => {
              const d = slotDone(i);
              return (
                <Card key={i} className={cx('flex flex-col p-4', reveal?.winner === i && 'border-good/60')}>
                  <div className="mb-2 flex items-center gap-2">
                    <Badge tone="accent">Model {String.fromCharCode(65 + i)}</Badge>
                    {reveal && <span className="truncate text-xs text-mute">{reveal.models[i]}</span>}
                    {reveal?.winner === i && <Trophy className="size-4 text-warn" />}
                    {d?.type === 'slot_done' && <span className="ml-auto text-[12px] text-faint">{(d.ms / 1000).toFixed(1)}s</span>}
                  </div>
                  <div className="min-h-[120px] flex-1 text-sm">{d?.type === 'slot_error' ? <div className="text-bad">{d.error}</div> : <Markdown>{slotText(i) || '…'}</Markdown>}</div>
                  {allDone && !reveal && (
                    <Button size="sm" className="mt-3" onClick={() => vote(i)}>
                      {String.fromCharCode(65 + i)} is better
                    </Button>
                  )}
                </Card>
              );
            })}
          </div>
          {allDone && !reveal && (
            <div className="text-center">
              <Button size="sm" variant="ghost" onClick={() => vote(null)}>
                It’s a tie / all bad
              </Button>
            </div>
          )}
        </>
      )}

      {board.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 font-semibold">
            <Trophy className="size-4 text-warn" /> Your blind leaderboard
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-faint">
              <tr>
                <th className="py-1">Model</th>
                <th>Wins</th>
                <th>Battles</th>
                <th className="text-right">Win rate</th>
              </tr>
            </thead>
            <tbody>
              {board.map((r) => (
                <tr key={r.model} className="border-t border-line">
                  <td className="py-1.5">{r.model}</td>
                  <td>{r.wins}</td>
                  <td>{r.appearances}</td>
                  <td className="text-right">{Math.round((r.wins / Math.max(1, r.appearances)) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function Experiments() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api.get('/lab/experiments').then(setRows);
  }, []);
  if (!rows) return <Spinner />;
  const promoted = rows.filter((r) => r.promoted).length;
  return (
    <div className="space-y-3">
      <p className="text-sm text-mute">
        Every time a recursive researcher proposes a change to its own playbook, it’s tested against the incumbent on its eval suite and adopted only if it wins. {rows.length > 0 && `${promoted} of ${rows.length} proposals promoted.`}
      </p>
      {rows.length === 0 ? (
        <EmptyState icon={<Brain className="size-8" />} title="No self-improvement attempts yet" action={<Link to="/agents" className="tap"><Button>Create a researcher</Button></Link>}>
          Start a Recursive AI Researcher from the Agents templates, link an eval suite, and run it.
        </EmptyState>
      ) : (
        <ExperimentList rows={rows} showAgent />
      )}
    </div>
  );
}
