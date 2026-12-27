import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, Archive, CheckCircle2, CircleDashed, ExternalLink, KeyRound, RefreshCw, Plus, Trash2, Zap, Settings as Cog, Shield, Search, Cpu, Wallet, Workflow } from 'lucide-react';
import { api, dollars, money, readDollars, timeAgo } from '../lib/api';
import { loadShared, setSharedSettings, spendChanged, useShared, type ProviderInfo } from '../lib/store';
import { MonthSpend } from '../components/made/MonthSpend';
import { Badge, Button, Card, Field, Input, PageHeader, Select, Toggle, toast } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';

function KeyField({ name, status, onSaved, placeholder }: { name: string; status?: { set: boolean; hint?: string; fromEnv?: boolean }; onSaved: () => void; placeholder?: string }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (value: string | null) => {
    setBusy(true);
    try {
      await api.put(`/secrets/${name}`, { value });
      setV('');
      onSaved();
      toast(value ? 'Key saved (encrypted)' : 'Key removed', 'good');
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-2">
      <Input type="password" value={v} onChange={(e) => setV(e.target.value)} placeholder={status?.set ? `Saved ${status.hint ?? ''}${status.fromEnv ? ' (from env)' : ''}` : (placeholder ?? 'Paste API key')} autoComplete="off" />
      <Button size="md" onClick={() => save(v)} disabled={!v} loading={busy}>
        Save
      </Button>
      {status?.set && !status.fromEnv && (
        <Button size="md" variant="ghost" onClick={() => save(null)} title="Remove key">
          <Trash2 className="size-4" />
        </Button>
      )}
    </div>
  );
}

const HEALTH = {
  works: { tone: 'good', icon: CheckCircle2, text: 'Works' },
  refused: { tone: 'bad', icon: AlertTriangle, text: 'Key refused' },
  no_credit: { tone: 'warn', icon: AlertTriangle, text: 'No credit' },
  untested: { tone: 'default', icon: CircleDashed, text: 'Saved, not tested' },
  missing: { tone: 'default', icon: CircleDashed, text: 'Not set up' },
} as const;

function HealthBadge({ p }: { p: ProviderInfo }) {
  if (!p.keyName) return <Badge tone="accent">local</Badge>;
  const h = HEALTH[p.configured ? p.health : 'missing'];
  return (
    <Badge tone={h.tone}>
      <h.icon className="size-3" /> {h.text}
    </Badge>
  );
}

function ProviderCard({ p, secrets, reload }: { p: ProviderInfo; secrets: any; reload: () => void }) {
  const [testing, setTesting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const test = async () => {
    setTesting(true);
    try {
      const r = await api.post(`/providers/${p.id}/test`);
      toast(r.ok ? `${p.label}: ${r.model} replied “${r.message}”` : r.message, r.ok ? 'good' : 'bad');
      reload();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setTesting(false);
    }
  };
  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = await api.post(`/providers/${p.id}/refresh`);
      toast(`${r.models.length} models found`, 'good');
      reload();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{p.family}</span>
            <span className="text-xs text-faint">{p.label}</span>
            <HealthBadge p={p} />
          </div>
          <p className="mt-1 text-xs text-mute">{p.blurb}</p>
        </div>
        {p.keyUrl && (
          <a href={p.keyUrl} target="_blank" rel="noreferrer" className="tap inline-flex shrink-0 items-center gap-1 text-xs text-accent2">
            Get a key <ExternalLink className="size-3" />
          </a>
        )}
      </div>
      {p.keyName && (
        <div className="mt-3">
          <KeyField name={p.keyName} status={secrets[p.keyName]} onSaved={reload} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={test} loading={testing} disabled={!p.configured} icon={<Zap className="size-3.5" />}>
          Test
        </Button>
        <Button size="sm" variant="outline" onClick={refresh} loading={refreshing} disabled={!p.configured} icon={<RefreshCw className="size-3.5" />}>
          Refresh models
        </Button>
        <span className="text-xs text-faint">{p.models.length} models</span>
      </div>
    </Card>
  );
}

const LIMITS = [50, 100, 150, 200];

function SpendLimitSetting({ on, usd, patch }: { on: boolean; usd: number; patch: (p: any) => Promise<void> }) {
  const [draft, setDraft] = useState(String(usd));
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(String(usd)), [usd]);
  const save = async (p: any, message: string) => {
    setBusy(true);
    try {
      await patch(p);
      spendChanged();
      toast(message, 'good');
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const wanted = readDollars(draft);
  const setLimit = (n: number) => save({ monthlyBudgetUsd: n }, `Monthly limit set to ${dollars(n)}`);
  return (
    <div className="space-y-2">
      <div className="flex min-h-11 items-center">
        <Toggle checked={on} onChange={(v) => save({ monthlyBudgetOn: v }, v ? 'Monthly limit is on' : 'Monthly limit is off')} label="Pause AI work at a monthly limit" />
      </div>
      {on && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (wanted && wanted !== usd) setLimit(wanted);
          }}
          className="space-y-2"
        >
          <div role="group" aria-label="Monthly limit" className="flex flex-wrap gap-2">
            {LIMITS.map((n) => (
              <button key={n} type="button" aria-pressed={n === usd} disabled={busy} onClick={() => n !== usd && setLimit(n)} className={`min-h-11 rounded-xl border px-4 text-sm ${n === usd ? 'border-accent/50 bg-accent/10 font-medium' : 'border-line text-mute hover:text-ink'}`}>
                ${n}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2 whitespace-nowrap">
              Or $
              {/* Plain text, so a phone lets you clear it and type "$1,000" without the number being thrown away. */}
              <Input inputMode="decimal" aria-label="Monthly limit in dollars" className="h-11 w-28 text-base" value={draft} onChange={(e) => setDraft(e.target.value)} />
              a month
            </label>
            <Button type="submit" variant="primary" className="h-11" loading={busy} disabled={!wanted || wanted === usd}>
              Save
            </Button>
          </div>
          {draft.trim() !== '' && !wanted && <p className="text-xs text-bad">Type an amount above $0, like 75.</p>}
        </form>
      )}
      <p className="text-xs text-mute">
        Amounts are estimates. A job already under way (especially a Codex build) can go over, and paid search services aren’t counted, so also set a limit with each AI provider.
      </p>
    </div>
  );
}

interface BackupStatus {
  auto: boolean;
  keep: number;
  dir: string;
  last: { at: number; size: number } | null;
  count: number;
  totalSize: number;
  error: { at: number; message: string } | null;
}

const fileSize = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);

function BackupSettings({ patch }: { patch: (p: any) => Promise<void> }) {
  const [b, setB] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api
      .get('/backups')
      .then(setB)
      .catch((e) => toast(e.message, 'bad'));
  useEffect(() => {
    load();
  }, []);
  if (!b) return null;
  const save = async (p: any, message: string) => {
    try {
      await patch({ backups: p });
      toast(message, 'good');
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
    load();
  };
  const now = async () => {
    setBusy(true);
    try {
      setB(await api.post('/backups'));
      toast('Backup saved', 'good');
    } catch (e) {
      toast((e as Error).message, 'bad');
      load();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3 p-4">
      <div className="flex min-h-11 items-center">
        <Toggle checked={b.auto} onChange={(v) => save({ auto: v }, v ? 'Nightly backups are on' : 'Nightly backups are off')} label="Back up every night at 3 AM" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-sm">
          {b.last ? `Last backup: ${timeAgo(b.last.at)} (${fileSize(b.last.size)})` : 'No backup yet'}
          {b.count > 0 && <div className="text-xs text-mute">{b.count === 1 ? '1 backup' : `${b.count} backups`}, {fileSize(b.totalSize)} in total</div>}
        </div>
        <Button onClick={now} loading={busy} icon={<Archive className="size-4" />}>
          Back up now
        </Button>
      </div>
      {b.error && (
        <p role="alert" className="rounded-lg border border-bad/30 bg-bad/10 p-3 text-sm">
          The last try didn’t work ({timeAgo(b.error.at)}): {b.error.message}
        </p>
      )}
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Keep
        <span className="w-44">
          <Select
            value={String(b.keep)}
            onChange={(e) => {
              const keep = Number(e.target.value);
              if (keep && !confirm(`Keep only the newest ${keep} backups? From the next backup on, older ones are deleted for good.`)) return;
              save({ keep }, keep ? `Keeping the newest ${keep} backups` : 'Keeping every backup');
            }}
          >
            <option value="0">every backup</option>
            {[14, 30, 90].concat(b.keep && ![14, 30, 90].includes(b.keep) ? [b.keep] : []).map((n) => (
              <option key={n} value={n}>
                the newest {n}
              </option>
            ))}
          </Select>
        </span>
      </label>
      <p className="break-words text-xs text-mute">
        Saved in {b.dir} on this computer. Backups include your saved AI keys, so keep them private. They won’t help if this computer is lost or its disk fails, so copy them to another drive now and then.
      </p>
    </Card>
  );
}

export default function Settings() {
  const shared = useShared();
  const [secrets, setSecrets] = useState<any>({});
  const [engines, setEngines] = useState<any[]>([]);
  const [usage, setUsage] = useState<any>(null);
  const [custom, setCustom] = useState({ label: '', baseURL: '', models: '' });
  const [pass, setPass] = useState({ current: '', next: '' });
  const s = shared.settings;

  const reload = async () => {
    const [sec, eng, u] = await Promise.all([api.get('/secrets'), api.get('/search-engines'), api.get('/usage')]);
    setSecrets(sec);
    setEngines(eng);
    setUsage(u);
    await loadShared(true);
  };
  useEffect(() => {
    reload();
  }, []);

  const patch = async (p: any) => {
    const next = await api.patch('/settings', p);
    setSharedSettings(next);
    await loadShared(true);
  };

  // Opened from the "Change limit" link: bring the Spend section into view once it's drawn.
  const spendRef = useRef<HTMLElement>(null);
  const backupsRef = useRef<HTMLElement>(null);
  const loc = useLocation();
  useEffect(() => {
    if (s && usage && loc.hash === '#spend') spendRef.current?.scrollIntoView();
    if (s && usage && loc.hash === '#backups') backupsRef.current?.scrollIntoView();
  }, [!!s, !!usage, loc.key]);

  if (!s) return null;
  const searchKeys = [
    { id: 'tavily', label: 'Tavily', url: 'https://app.tavily.com' },
    { id: 'exa', label: 'Exa', url: 'https://dashboard.exa.ai' },
    { id: 'brave', label: 'Brave Search', url: 'https://api-dashboard.search.brave.com' },
    { id: 'serper', label: 'Serper (Google)', url: 'https://serper.dev' },
  ];

  return (
    <div className="space-y-10">
      <PageHeader title="Settings" subtitle="Keys are encrypted at rest on this machine and never sent anywhere except the provider they belong to." icon={<Cog className="size-5" />} />

      <section>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Cpu className="size-4 text-accent" /> Model providers
        </h2>
        <p className="mb-4 text-sm text-mute">Add a key for any provider you want to use. Hermes can run free on this machine through Ollama.</p>
        <div className="grid gap-3 md:grid-cols-2">
          {shared.providers?.map((p) => <ProviderCard key={p.id} p={p} secrets={secrets} reload={reload} />)}
        </div>
        <Card className="mt-3 p-4">
          <div className="mb-2 text-sm font-medium">Add an OpenAI-compatible endpoint</div>
          <div className="grid gap-2 md:grid-cols-[1fr_1.5fr_1.5fr_auto]">
            <Input placeholder="Name (e.g. LM Studio)" value={custom.label} onChange={(e) => setCustom({ ...custom, label: e.target.value })} />
            <Input placeholder="Base URL (http://127.0.0.1:1234/v1)" value={custom.baseURL} onChange={(e) => setCustom({ ...custom, baseURL: e.target.value })} />
            <Input placeholder="Models, comma separated" value={custom.models} onChange={(e) => setCustom({ ...custom, models: e.target.value })} />
            <Button
              icon={<Plus className="size-4" />}
              disabled={!custom.label || !custom.baseURL}
              onClick={async () => {
                const pid = custom.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                await patch({ customProviders: [...s.customProviders.filter((c: any) => c.id !== pid), { id: pid, label: custom.label, baseURL: custom.baseURL, keyName: pid, models: custom.models.split(',').map((m) => m.trim()).filter(Boolean) }] });
                setCustom({ label: '', baseURL: '', models: '' });
                toast('Endpoint added. Add its key above if it needs one.', 'good');
              }}
            >
              Add
            </Button>
          </div>
          {s.customProviders.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {s.customProviders.map((c: any) => (
                <Badge key={c.id}>
                  {c.label}
                  <button onClick={() => patch({ customProviders: s.customProviders.filter((x: any) => x.id !== c.id) })}>
                    <Trash2 className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </Card>
      </section>

      <section>
        <h2 className="mb-1 font-semibold">Default models</h2>
        <p className="mb-4 text-sm text-mute">
          Each feature uses a role. Tip: make <b>Verifier</b> a different family from <b>Research</b> — a second model checking the first catches far more errors than a model checking itself.
        </p>
        <Card className="grid gap-4 p-4 md:grid-cols-2">
          {(
            [
              ['default', 'Default', 'Chat and anything unspecified'],
              ['build', 'Build', 'Writes code in the App Builder'],
              ['plan', 'Plan', 'Plan mode'],
              ['fast', 'Fast', 'Titles, extraction, small jobs'],
              ['research', 'Research', 'Plans searches and writes reports'],
              ['verifier', 'Verifier', 'Independently checks every cited claim'],
              ['docs', 'Documents', 'Slides, sheets, memos, whiteboards'],
            ] as const
          ).map(([k, label, hint]) => (
            <Field key={k} label={label} hint={shared.standIns?.[k] ? <span className="text-warn">{shared.standIns[k]}</span> : hint}>
              <ModelPicker value={s.models[k]} onChange={(v) => patch({ models: { [k]: v } })} />
            </Field>
          ))}
          <div className="border-t border-line pt-3 md:col-span-2">
            <div className="flex min-h-11 items-center">
              <Toggle checked={s.autoSwitch} onChange={(v) => patch({ autoSwitch: v })} label="If a company refuses your key, let another one do the work" />
            </div>
            <p className="text-xs text-mute">Your choices above stay as they are and are used again as soon as the key works.</p>
          </div>
        </Card>
      </section>

      <section>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Workflow className="size-4 text-accent" /> Workflows
        </h2>
        <Card className="p-4">
          <div className="flex min-h-11 items-center">
            <Toggle checked={s.workflows.enabled} onChange={(v) => patch({ workflows: { enabled: v } })} label="Show App factory, Clone and beat, Forecast duel, Buy a house or walk away, and Kill my trade" />
          </div>
          <p className="text-xs text-mute">Nothing starts, repeats or spends money until you tap it.</p>
        </Card>
      </section>

      <section>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Search className="size-4 text-accent" /> Research sources
        </h2>
        <p className="mb-4 text-sm text-mute">
          Research works without keys (DuckDuckGo, Wikipedia, arXiv, Semantic Scholar, PubMed, CourtListener, GitHub), but a paid search API makes it markedly better. Exa and Tavily are the strongest for deep research. On a cloud machine the free web search is usually turned away, so add one there.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {searchKeys.map((k) => (
            <Card key={k.id} className="p-4">
              <div className="mb-2 flex items-center justify-between text-sm font-medium">
                {k.label}
                <a href={k.url} target="_blank" rel="noreferrer" className="tap inline-flex items-center gap-1 text-xs font-normal text-accent2">
                  Get a key <ExternalLink className="size-3" />
                </a>
              </div>
              <KeyField name={k.id} status={secrets[k.id]} onSaved={reload} />
            </Card>
          ))}
          <Card className="p-4">
            <div className="mb-2 text-sm font-medium">SearXNG (self-hosted, free)</div>
            <Input defaultValue={s.research.searxngUrl ?? ''} placeholder="http://127.0.0.1:8888" onBlur={(e) => patch({ research: { searxngUrl: e.target.value } })} />
          </Card>
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between text-sm font-medium">
              CourtListener token
              <a href="https://www.courtlistener.com/profile/api-token/" target="_blank" rel="noreferrer" className="tap inline-flex items-center gap-1 text-xs font-normal text-accent2">
                Get one free <ExternalLink className="size-3" />
              </a>
            </div>
            <p className="mb-2 text-xs text-mute">Needed to check that the cases in an answer exist. Without it, every case shows as “unchecked”.</p>
            <KeyField name="courtlistener" status={secrets.courtlistener} onSaved={reload} placeholder="Token" />
          </Card>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {engines.map((e) => (
            <Badge key={e.id} tone={e.available ? 'good' : 'default'}>
              {e.label}
            </Badge>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-6">
          <Toggle checked={s.research.verifyClaims} onChange={(v) => patch({ research: { verifyClaims: v } })} label="Verify every cited claim with the Verifier model" />
          <label className="flex items-center gap-2 text-sm">
            Max sources per report
            <Input type="number" className="w-20" defaultValue={s.research.maxSources} onBlur={(e) => patch({ research: { maxSources: Number(e.target.value) || 24 } })} />
          </label>
        </div>
      </section>

      <section>
        <h2 className="mb-1 font-semibold">Builder & agents</h2>
        <Card className="space-y-4 p-4">
          <Field label="Default build engine" hint="Atlas works with any model. Claude Code and Codex run the vendor’s own coding agent inside your project folder.">
            <Select value={s.builder.engine} onChange={(e) => patch({ builder: { engine: e.target.value } })}>
              <option value="atlas">Atlas (any model)</option>
              <option value="claude-code" disabled={!shared.engines?.['claude-code']?.available}>
                Claude Code {shared.engines?.['claude-code']?.available ? '' : `— ${shared.engines?.['claude-code']?.reason ?? ''}`}
              </option>
              <option value="codex" disabled={!shared.engines?.codex?.available}>
                Codex {shared.engines?.codex?.available ? '' : `— ${shared.engines?.codex?.reason ?? ''}`}
              </option>
            </Select>
          </Field>
          <Toggle checked={s.builder.allowShell} onChange={(v) => patch({ builder: { allowShell: v } })} label="Builder may run shell commands in project folders (npm, tests, builds)" />
          <Toggle checked={s.agents.allowCodeExec} onChange={(v) => patch({ agents: { allowCodeExec: v } })} label="Agents may execute JavaScript/Python snippets" />
          <Toggle checked={s.agents.allowShell} onChange={(v) => patch({ agents: { allowShell: v } })} label="Agents may run shell commands in their workspace" />
          <p className="text-xs text-faint">On macOS, commands run under a sandbox profile that blocks writes outside the workspace. API keys are stripped from every child process.</p>
          <Field label="GitHub token (optional — raises Marketplace search limits, enables code search)">
            <KeyField name="github" status={secrets.github} onSaved={reload} placeholder="ghp_…" />
          </Field>
          <Field label="Cloudflare API token (optional — one-click deploy of built apps to Cloudflare Pages)">
            <KeyField name="cloudflare" status={secrets.cloudflare} onSaved={reload} placeholder="Token with Pages:Edit" />
          </Field>
        </Card>
      </section>

      <section ref={spendRef}>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Wallet className="size-4 text-accent" /> Spend
        </h2>
        <Card className="p-4">
          <div className="flex flex-wrap items-end gap-6">
            <div>
              <div className="text-xs text-mute">This month</div>
              <div className="text-2xl font-semibold">{money(usage?.month ?? 0)}</div>
            </div>
            <Field label="Default per-run agent budget (USD)">
              <Input type="number" className="w-32" defaultValue={s.agents.defaultBudgetUsd} onBlur={(e) => patch({ agents: { defaultBudgetUsd: Number(e.target.value) || 0 } })} />
            </Field>
          </div>
          <div className="mt-4 border-t border-line pt-3">
            <SpendLimitSetting on={s.monthlyBudgetOn} usd={s.monthlyBudgetUsd} patch={patch} />
          </div>
          <div className="mt-4 border-t border-line pt-4">
            <MonthSpend />
          </div>
          {usage?.byModel?.length > 0 && (
            <details className="mt-3 border-t border-line pt-1">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm text-mute">Which AI got paid</summary>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr>
                  <th className="py-1">Model (30 days)</th>
                  <th>Calls</th>
                  <th>Tokens in / out</th>
                  <th className="text-right">Cost</th>
                </tr>
              </thead>
              <tbody>
                {usage.byModel.map((r: any) => (
                  <tr key={r.provider + r.model} className="border-t border-line">
                    <td className="py-1.5">
                      {r.provider}:{r.model}
                    </td>
                    <td>{r.calls}</td>
                    <td className="text-mute">
                      {Math.round(r.input / 1000)}k / {Math.round(r.output / 1000)}k
                    </td>
                    <td className="text-right">{money(r.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </details>
          )}
        </Card>
      </section>

      <section ref={backupsRef}>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Archive className="size-4 text-accent" /> Backups
        </h2>
        <BackupSettings patch={patch} />
      </section>

      <section>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Shield className="size-4 text-accent" /> Security
        </h2>
        <Card className="flex flex-wrap items-end gap-2 p-4">
          <Field label="Current passcode">
            <Input type="password" value={pass.current} onChange={(e) => setPass({ ...pass, current: e.target.value })} />
          </Field>
          <Field label="New passcode">
            <Input type="password" value={pass.next} onChange={(e) => setPass({ ...pass, next: e.target.value })} />
          </Field>
          <Button
            icon={<KeyRound className="size-4" />}
            onClick={async () => {
              try {
                await api.post('/account/passcode', pass);
                setPass({ current: '', next: '' });
                toast('Passcode changed. Other devices were signed out.', 'good');
              } catch (e) {
                toast((e as Error).message, 'bad');
              }
            }}
          >
            Change passcode
          </Button>
        </Card>
      </section>
    </div>
  );
}
