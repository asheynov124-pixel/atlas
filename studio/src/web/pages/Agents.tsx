import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bot, Brain, Plus, Sparkles, Store, Telescope, Scale, Code2, Sunrise, BarChart3, Mail, Clock, KeyRound, Wand2 } from 'lucide-react';
import { api, money, timeAgo } from '../lib/api';
import { Badge, Button, Card, EmptyState, Field, Modal, PageHeader, Textarea, toast, Spinner } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { CostHint } from '../components/CostHint';
import { KIND_LABEL, StatusBadge } from '../components/agents/common';

const ICONS: Record<string, any> = { telescope: Telescope, scale: Scale, brain: Brain, code: Code2, sunrise: Sunrise, chart: BarChart3, mail: Mail };

export default function Agents() {
  const nav = useNavigate();
  const [agents, setAgents] = useState<any[] | null>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [draftOpen, setDraftOpen] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api.get('/agents').then(setAgents).catch(() => setAgents([]));
    api.get('/agents/templates').then(setTemplates).catch(() => {});
  }, []);

  const useTemplate = async (templateId: string) => {
    setBusy(templateId);
    try {
      const r = await api.post('/agents/from-template', { templateId });
      nav(`/agents/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(null);
    }
  };
  const blank = async (kind: 'standard' | 'researcher') => {
    const a = await api.post('/agents', { name: kind === 'researcher' ? 'New researcher' : 'New agent', kind });
    nav(`/agents/${a.id}`);
  };

  return (
    <div>
      <PageHeader
        title="Agents"
        subtitle="Agents that use tools, remember, run on a schedule, answer over an API — and researchers that improve themselves."
        icon={<Bot className="size-5" />}
        actions={
          <>
            <Button variant="ghost" icon={<Store className="size-4" />} onClick={() => setMarketOpen(true)}>
              From Marketplace
            </Button>
            <Button icon={<Plus className="size-4" />} onClick={() => blank('standard')}>
              Blank
            </Button>
            <Button variant="primary" icon={<Wand2 className="size-4" />} onClick={() => setDraftOpen(true)}>
              Describe an agent
            </Button>
          </>
        }
      />

      {agents === null ? (
        <Spinner />
      ) : agents.length === 0 ? (
        <EmptyState icon={<Bot className="size-8" />} title="No agents yet" action={<Button variant="primary" onClick={() => setDraftOpen(true)}>Describe your first agent</Button>}>
          Describe what you want in plain English, or start from one of the templates below.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {agents.map((a) => (
            <Link key={a.id} to={`/agents/${a.id}`}>
              <Card className="h-full p-4 transition hover:border-faint">
                <div className="flex items-start gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-panel2 text-accent">{a.kind === 'researcher' ? <Brain className="size-4" /> : <Bot className="size-4" />}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{a.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={a.kind === 'researcher' ? 'accent' : 'default'}>{KIND_LABEL[a.kind] ?? a.kind}</Badge>
                      <Badge>v{a.version}</Badge>
                      {a.deployed && (
                        <Badge tone="good">
                          <KeyRound className="size-3" /> API
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                {a.description && <p className="mt-3 line-clamp-2 text-sm text-mute">{a.description}</p>}
                <div className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-xs text-mute">
                  <StatusBadge status={a.lastStatus} />
                  <span>{a.runs} runs</span>
                  <span>· {money(a.cost)}</span>
                  <span className="ml-auto flex items-center gap-1">
                    <Clock className="size-3" />
                    {timeAgo(a.lastRunAt ?? a.updated_at)}
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-10 flex items-center gap-2 font-semibold">
        <Sparkles className="size-4 text-accent" /> Start from a template
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((t) => {
          const Icon = ICONS[t.icon] ?? Bot;
          return (
            <Card key={t.id} className="flex flex-col p-4">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 place-items-center rounded-lg bg-accent/10 text-accent">
                  <Icon className="size-4" />
                </div>
                <div className="font-medium">{t.name}</div>
                {t.kind === 'researcher' && <Badge tone="accent" className="ml-auto whitespace-nowrap">self-improving</Badge>}
              </div>
              <p className="mt-2 flex-1 text-sm text-mute">{t.tagline}</p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {t.tools.map((x: string) => (
                  <Badge key={x}>{x}</Badge>
                ))}
                {t.hasSchedule && <Badge>scheduled</Badge>}
                {t.evalCount > 0 && <Badge>{t.evalCount} evals</Badge>}
                <Button size="sm" className="ml-auto" loading={busy === t.id} onClick={() => useTemplate(t.id)}>
                  Use
                </Button>
              </div>
            </Card>
          );
        })}
        <Card className="flex flex-col justify-center gap-2 border-dashed p-4 text-sm text-mute">
          <div>Want to build one from scratch?</div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => blank('standard')}>
              Blank agent
            </Button>
            <Button size="sm" onClick={() => blank('researcher')} icon={<Brain className="size-3.5" />}>
              Blank researcher
            </Button>
          </div>
        </Card>
      </div>

      <DraftModal open={draftOpen} onClose={() => setDraftOpen(false)} />
      <MarketModal open={marketOpen} onClose={() => setMarketOpen(false)} />
    </div>
  );
}

function DraftModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('default');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post('/agents/draft', { prompt, model: model === 'default' ? undefined : model });
      nav(`/agents/${r.id}`);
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
      title="Describe an agent"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!prompt.trim()} onClick={go} icon={<Wand2 className="size-4" />}>
            Design it
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Textarea
          rows={6}
          autoFocus
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Every weekday at 7:30, check for new open-source tools for home automation, sum up the three best and skip anything I've already seen."
        />
        <Field label="Model that designs the agent">
          <ModelPicker value={model} onChange={setModel} allowRoles />
        </Field>
        <p className="text-xs text-faint">Atlas writes the system prompt, picks the tools and a model, creates starter test cases in the Lab, and suggests a schedule (off until you turn it on).</p>
        <CostHint what="draft" model={model} after="to design it. Each run costs extra." />
      </div>
    </Modal>
  );
}

function MarketModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [items, setItems] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return;
    setItems(null);
    setErr('');
    api
      .get('/marketplace/agent-templates')
      .then((r) => setItems(Array.isArray(r) ? r : (r.items ?? [])))
      .catch((e) => {
        setItems([]);
        setErr(e.status === 404 ? 'The Marketplace doesn’t have agent templates yet.' : (e as Error).message);
      });
  }, [open]);
  const install = async (t: any) => {
    try {
      const tpl = t.template ?? t.meta ?? t.config ? { name: t.name, description: t.description, kind: t.kind, config: t.config ?? t.meta?.config ?? {}, evalCases: t.evalCases ?? t.meta?.evalCases, schedule: t.schedule ?? t.meta?.schedule } : t;
      const r = await api.post('/agents/from-template', { template: t.template ?? tpl });
      nav(`/agents/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Agent templates from the Marketplace" wide>
      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <div className="space-y-3 text-sm text-mute">
          <p>{err || 'No agent templates installed yet.'}</p>
          <Link to="/market" className="tap text-accent">
            Browse the Marketplace →
          </Link>
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {items.map((t, i) => (
            <Card key={t.id ?? i} className="p-3">
              <div className="font-medium">{t.name}</div>
              <p className="mt-1 line-clamp-3 text-xs text-mute">{t.description}</p>
              <Button size="sm" className="mt-2" onClick={() => install(t)}>
                Create agent
              </Button>
            </Card>
          ))}
        </div>
      )}
    </Modal>
  );
}
