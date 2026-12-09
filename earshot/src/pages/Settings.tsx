import { Archive, Check, ChevronDown, ChevronLeft, ExternalLink, KeyRound, LogOut, Monitor, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LANGUAGES, PROVIDERS, providerById, type Provider } from '../../shared/providers';
import { bytes } from '../../shared/format';
import type { Health, KeyState, Length, RetentionReport, Settings } from '../../shared/types';
import { ChooseTemplateSheet, templateLabel, useTemplates } from '../components/TemplatePicker';
import { Spinner, useConfirm, useToast } from '../components/ui';
import { api, Api, type Resolved } from '../lib/api';
import { applyTheme, type Theme } from '../lib/theme';

interface Data {
  settings: Settings;
  keys: Record<string, KeyState>;
  resolved: Resolved;
  cloud: boolean;
  passcodeResetOn: boolean;
}

export default function SettingsPage({ onSignedOut }: { onSignedOut: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await Api.settings());
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
    void api<Health>('/api/health').then(setHealth).catch(() => undefined);
  }, [load]);

  const patch = async (p: Partial<Settings>) => {
    if (!data) return;
    setData({ ...data, settings: { ...data.settings, ...p, stt: { ...data.settings.stt, ...(p.stt ?? {}) }, llm: { ...data.settings.llm, ...(p.llm ?? {}) } } });
    try {
      await api('/api/settings', { method: 'PATCH', body: p });
      setData(await Api.settings());
    } catch (err) {
      toast((err as Error).message, true);
      void load();
    }
  };

  return (
    <div className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => nav('/')} aria-label="Back">
          <ChevronLeft size={22} />
        </button>
        <h1>Settings</h1>
      </header>
      {error && <div className="banner bad">{error}</div>}
      {data?.passcodeResetOn && (
        <div className="banner info">
          <div className="body">
            <strong>Passcode reset is switched on in Vercel.</strong>
            <div className="small">
              It has done its job: each new passcode set there is used once. To tidy up, delete EARSHOT_NEW_PASSCODE in Vercel → earshot → Settings → Environment
              Variables. Or change your passcode below; the variable then no longer matches anything.
            </div>
          </div>
        </div>
      )}
      {!data ? (
        <div className="empty">
          <Spinner size={22} />
        </div>
      ) : (
        <>
          <Engines data={data} patch={patch} />
          <Keys data={data} onChange={(keys, resolved) => setData({ ...data, keys, resolved })} patch={patch} />
          <Documents s={data.settings} patch={patch} />
          <AboutYou s={data.settings} patch={patch} />
          <Recordings days={data.settings.audioRetentionDays} onSaved={(settings) => setData({ ...data, settings })} />
          <Appearance />
          <Security health={health} onSignedOut={onSignedOut} />
        </>
      )}
    </div>
  );
}

// ---- engines ---------------------------------------------------------------------

function ModelPicker({ provider, kind, value, onChange }: { provider: string; kind: 'stt' | 'llm'; value: string; onChange: (m: string) => void }) {
  const p = providerById(provider);
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const def = kind === 'stt' ? p?.defaultSttModel : p?.defaultModel;
  const listId = `models-${kind}`;
  useEffect(() => {
    setModels(kind === 'stt' && p?.sttModels ? p.sttModels : null);
    setNote('');
  }, [provider, kind, p?.sttModels]);
  const loadModels = async () => {
    setBusy(true);
    try {
      const r = await api<{ models: string[]; error?: string }>(`/api/models?provider=${provider}&kind=${kind}`);
      setModels(r.models);
      setNote(r.error ?? `${r.models.length} models available.`);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field">
      <label htmlFor={`m-${kind}`}>Model</label>
      <div className="row">
        <input id={`m-${kind}`} className="input grow mono" list={listId} placeholder={def ? `${def} (recommended)` : 'Model name'} value={value} onChange={(e) => onChange(e.target.value.trim())} />
        <button className="btn small" onClick={() => void loadModels()} disabled={busy}>
          {busy ? <Spinner size={14} /> : 'List'}
        </button>
      </div>
      <datalist id={listId}>{models?.map((m) => <option key={m} value={m} />)}</datalist>
      <span className="hint">{note || (def ? 'Leave empty for the recommended model.' : 'Type a model name, or tap List to see what your key offers.')}</span>
    </div>
  );
}

function Engines({ data, patch }: { data: Data; patch: (p: Partial<Settings>) => Promise<void> }) {
  const s = data.settings;
  const [stt, setStt] = useState(s.stt.model);
  const [llm, setLlm] = useState(s.llm.model);
  useEffect(() => setStt(s.stt.model), [s.stt.model]);
  useEffect(() => setLlm(s.llm.model), [s.llm.model]);
  const name = (id: string | null) => (id ? (providerById(id)?.name ?? id) : '');
  const keyed = (p: Provider) => data.keys[p.id]?.set || (p.id === 'custom' && Boolean(s.customBaseUrl));
  const now = (r: Resolved['stt']) =>
    r.provider ? (
      <span className="pill ok">
        <Check size={12} /> Using {name(r.provider)} · {r.model}
      </span>
    ) : (
      <span className="pill bad">{r.error ?? 'Not set up'}</span>
    );

  return (
    <>
      <div className="section-title">Transcription</div>
      <div className="card stack">
        <div className="field">
          <label htmlFor="stt-p">Service</label>
          <select id="stt-p" className="select" value={s.stt.provider} onChange={(e) => void patch({ stt: { ...s.stt, provider: e.target.value, model: '' } })}>
            <option value="auto">Automatic</option>
            {PROVIDERS.filter((p) => p.transcribes).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.speakers ? ' · speaker labels' : ''}
                {keyed(p) ? '' : ' (no key)'}
              </option>
            ))}
          </select>
          <div>{now(data.resolved.stt)}</div>
        </div>
        {s.stt.provider !== 'auto' && <ModelPicker provider={s.stt.provider} kind="stt" value={stt} onChange={(m) => (setStt(m), void patch({ stt: { ...s.stt, model: m } }))} />}
        <div className="field">
          <label htmlFor="stt-l">Language spoken</label>
          <select id="stt-l" className="select" value={s.stt.language} onChange={(e) => void patch({ stt: { ...s.stt, language: e.target.value } })}>
            {LANGUAGES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
          <span className="hint">Setting it improves accuracy for non-English recordings.</span>
        </div>
      </div>

      <div className="section-title">Writing</div>
      <div className="card stack">
        <div className="field">
          <label htmlFor="llm-p">Service</label>
          <select id="llm-p" className="select" value={s.llm.provider} onChange={(e) => void patch({ llm: { provider: e.target.value, model: '' } })}>
            <option value="auto">Automatic</option>
            {PROVIDERS.filter((p) => p.writes).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {keyed(p) ? '' : ' (no key)'}
              </option>
            ))}
          </select>
          <div>{now(data.resolved.llm)}</div>
        </div>
        {s.llm.provider !== 'auto' && <ModelPicker provider={s.llm.provider} kind="llm" value={llm} onChange={(m) => (setLlm(m), void patch({ llm: { ...s.llm, model: m } }))} />}
      </div>
    </>
  );
}

// ---- keys ---------------------------------------------------------------------------

function Keys({ data, onChange, patch }: { data: Data; onChange: (k: Record<string, KeyState>, r: Resolved) => void; patch: (p: Partial<Settings>) => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  const order = [...PROVIDERS].sort((a, b) => Number(Boolean(data.keys[b.id]?.set)) - Number(Boolean(data.keys[a.id]?.set)));
  return (
    <>
      <div className="section-title">API keys</div>
      <div className="card" style={{ paddingTop: 4, paddingBottom: 4 }}>
        <p className="hint" style={{ margin: '10px 0 4px' }}>
          Keys are encrypted before they are stored and are never shown again. Add any you have; Automatic uses the best one for each job.
        </p>
        {order.map((p) => (
          <KeyRow key={p.id} p={p} state={data.keys[p.id]} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} onChange={onChange} baseUrl={data.settings.customBaseUrl} patch={patch} cloud={data.cloud} />
        ))}
      </div>
    </>
  );
}

function KeyRow({
  p,
  state,
  open,
  onToggle,
  onChange,
  baseUrl,
  patch,
  cloud,
}: {
  p: Provider;
  state?: KeyState;
  open: boolean;
  onToggle: () => void;
  onChange: (k: Record<string, KeyState>, r: Resolved) => void;
  baseUrl: string;
  patch: (p: Partial<Settings>) => Promise<void>;
  cloud: boolean;
}) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [url, setUrl] = useState(baseUrl);
  const status = !state?.set
    ? p.id === 'gateway' && cloud
      ? 'Not available'
      : 'No key'
    : state.source === 'saved'
      ? `Saved ${state.hint}`
      : state.source === 'env'
        ? `From server settings ${state.hint}`
        : 'Built in on Vercel';

  const save = async (value: string | null) => {
    setBusy(value === null ? 'remove' : 'save');
    setResult(null);
    try {
      const r = await api<{ keys: Record<string, KeyState>; resolved: Resolved }>('/api/settings/keys', { method: 'PUT', body: { provider: p.id, key: value } });
      onChange(r.keys, r.resolved);
      setKey('');
      if (value) await test();
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message });
    } finally {
      setBusy('');
    }
  };

  const test = async (kind?: 'stt' | 'llm') => {
    setBusy(kind ? `test-${kind}` : 'test');
    try {
      setResult(await api('/api/settings/test', { body: { provider: p.id, kind: kind ?? (p.writes ? 'llm' : 'stt') } }));
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message });
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="provider">
      <button className="row" style={{ width: '100%', border: 0, background: 'none', padding: 0, textAlign: 'left' }} onClick={onToggle} aria-expanded={open}>
        <span className="grow">
          <span className="name">{p.name}</span>
          <span className="badges">
            {p.writes && <span className="pill">Writes</span>}
            {p.transcribes && <span className="pill">Transcribes</span>}
            {p.speakers && <span className="pill">Speaker labels</span>}
          </span>
        </span>
        <span className={`pill ${state?.set ? 'ok' : ''}`}>
          {state?.set && <Check size={12} />} {status}
        </span>
        <ChevronDown size={17} className="muted" style={{ transform: open ? 'rotate(180deg)' : undefined, flex: 'none' }} />
      </button>
      {open && (
        <div className="stack" style={{ marginTop: 10, gap: 10 }}>
          <span className="hint">{p.blurb}</span>
          {p.id === 'custom' && (
            <div className="field">
              <label htmlFor="cu-url">Server address</label>
              <div className="row">
                <input id="cu-url" className="input mono grow" placeholder="https://api.together.xyz/v1" value={url} onChange={(e) => setUrl(e.target.value)} />
                <button className="btn small" onClick={() => void patch({ customBaseUrl: url })}>
                  Save
                </button>
              </div>
              <span className="hint">The OpenAI-compatible base URL, ending in /v1. Then choose “Other” under Writing and type the model name.</span>
            </div>
          )}
          {p.id === 'gateway' && cloud && state?.source === 'platform' && (
            <span className="hint">
              Earshot is running on Vercel, so the Gateway works without a key, billed to your Vercel account. It needs AI Gateway billing turned on (a card on file) before the first use. Without speaker labels, prefer Deepgram, ElevenLabs or AssemblyAI for transcription.
            </span>
          )}
          <form
            className="key-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) void save(key.trim());
            }}
          >
            <input className="input grow" type="password" autoComplete="off" spellCheck={false} placeholder={state?.source === 'saved' ? 'Paste a new key to replace it' : 'Paste API key'} value={key} onChange={(e) => setKey(e.target.value)} aria-label={`${p.name} API key`} />
            <button className="btn primary" disabled={!key.trim() || Boolean(busy)}>
              {busy === 'save' ? <Spinner size={15} /> : 'Save'}
            </button>
          </form>
          <div className="row wrap">
            {(state?.set || p.id === 'custom') &&
              (p.writes && p.transcribes ? (
                <>
                  <button className="btn small" disabled={Boolean(busy)} onClick={() => void test('llm')}>
                    {busy === 'test-llm' ? <Spinner size={14} /> : null} Test writing
                  </button>
                  <button className="btn small" disabled={Boolean(busy)} onClick={() => void test('stt')}>
                    {busy === 'test-stt' ? <Spinner size={14} /> : null} Test transcription
                  </button>
                </>
              ) : (
                <button className="btn small" disabled={Boolean(busy)} onClick={() => void test()}>
                  {busy === 'test' ? <Spinner size={14} /> : null} Test
                </button>
              ))}
            {state?.source === 'saved' && (
              <button className="btn small ghost danger" disabled={Boolean(busy)} onClick={() => void save(null)}>
                Remove key
              </button>
            )}
            {p.keyUrl && (
              <a className="btn small ghost" href={p.keyUrl} target="_blank" rel="noreferrer">
                Get a key <ExternalLink size={13} />
              </a>
            )}
          </div>
          {result && <div className={`test-result ${result.ok ? 'ok' : 'bad'}`}>{result.message}</div>}
        </div>
      )}
    </div>
  );
}

// ---- documents ---------------------------------------------------------------------

function Documents({ s, patch }: { s: Settings; patch: (p: Partial<Settings>) => Promise<void> }) {
  const [choosing, setChoosing] = useState(false);
  const { byId } = useTemplates();
  return (
    <>
      <div className="section-title">Documents</div>
      <div className="card stack" style={{ gap: 4 }}>
        <div className="field" style={{ paddingBottom: 8 }}>
          <span className="label">After each recording, write</span>
          <button className="btn" style={{ justifyContent: 'space-between' }} onClick={() => setChoosing(true)}>
            {templateLabel(s.autoTemplate, byId)} <ChevronDown size={15} />
          </button>
        </div>
        <label className="toggle">
          <span>
            Name recordings automatically
            <br />
            <span className="hint">A short, specific title from the content.</span>
          </span>
          <input type="checkbox" checked={s.autoTitle} onChange={(e) => void patch({ autoTitle: e.target.checked })} />
        </label>
        <label className="toggle">
          <span>
            Timestamps in documents
            <br />
            <span className="hint">Each point links to the moment it was said.</span>
          </span>
          <input type="checkbox" checked={s.citations} onChange={(e) => void patch({ citations: e.target.checked })} />
        </label>
        <div className="field" style={{ padding: '8px 0' }}>
          <span className="label">Default length</span>
          <div className="seg" style={{ alignSelf: 'flex-start' }}>
            {(['brief', 'standard', 'detailed'] as Length[]).map((l) => (
              <button key={l} className={s.length === l ? 'on' : ''} onClick={() => void patch({ length: l })}>
                {l[0].toUpperCase() + l.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="field" style={{ padding: '8px 0' }}>
          <label htmlFor="doc-l">Write documents in</label>
          <select id="doc-l" className="select" value={s.docLanguage} onChange={(e) => void patch({ docLanguage: e.target.value })}>
            <option value="">The language of the recording</option>
            {LANGUAGES.filter(([c]) => c).map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </div>
      {choosing && (
        <ChooseTemplateSheet
          value={s.autoTemplate}
          onClose={() => setChoosing(false)}
          onChoose={(id) => {
            void patch({ autoTemplate: id });
            setChoosing(false);
          }}
        />
      )}
    </>
  );
}

function AboutYou({ s, patch }: { s: Settings; patch: (p: Partial<Settings>) => Promise<void> }) {
  const [text, setText] = useState(s.aboutMe);
  const toast = useToast();
  return (
    <>
      <div className="section-title">About you</div>
      <div className="card stack">
        <span className="hint">Earshot tells the AI this with every document and answer, so the writing fits your work.</span>
        <textarea
          className="textarea"
          rows={4}
          placeholder="e.g. I am a litigation associate at a New Jersey firm. Most recordings are client consults, depositions and calls with opposing counsel. Write for a lawyer: precise, plain English, no fluff."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className="btn small"
          style={{ alignSelf: 'flex-start' }}
          disabled={text === s.aboutMe}
          onClick={async () => {
            await patch({ aboutMe: text });
            toast('Saved');
          }}
        >
          Save
        </button>
      </div>
    </>
  );
}

// ---- recordings --------------------------------------------------------------------

const KEEP_CHOICES: [days: number, label: string, phrase: string][] = [
  [0, 'Never (keep all audio)', ''],
  [30, 'After 30 days', '30 days'],
  [90, 'After 90 days', '90 days'],
  [180, 'After 6 months', '6 months'],
  [365, 'After 1 year', 'a year'],
];

function Recordings({ days, onSaved }: { days: number; onSaved: (s: Settings) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [report, setReport] = useState<RetentionReport | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Api.retention(days).then(setReport).catch(() => undefined);
  }, [days]);

  const choose = async (next: number) => {
    if (next === days) return;
    setBusy(true);
    try {
      if (next > 0) {
        const preview = await Api.retention(next);
        const n = preview.wouldDelete.count;
        if (n > 0) {
          const phrase = KEEP_CHOICES.find(([d]) => d === next)?.[2] ?? `${next} days`;
          const ok = await confirm(`Delete the audio of ${n} recording${n === 1 ? '' : 's'} now?`, {
            body: `They are older than ${phrase} (${bytes(preview.wouldDelete.bytes)} of audio). Their transcripts and documents stay. Recordings marked Keep audio are skipped. This cannot be undone.`,
            ok: 'Delete audio',
            danger: true,
          });
          if (!ok) return;
        }
      }
      const res = await Api.setRetention(next);
      onSaved(res.settings);
      setReport(res.report);
      toast(res.removed.count ? `Saved. Deleted the audio of ${res.removed.count} recording${res.removed.count === 1 ? '' : 's'} (${bytes(res.removed.bytes)}).` : 'Saved.');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="section-title">Recordings</div>
      <div className="card stack">
        <div className="field" style={{ padding: '8px 0' }}>
          <label htmlFor="keep-audio">Delete audio automatically</label>
          <select id="keep-audio" className="select" value={days} disabled={busy} onChange={(e) => void choose(Number(e.target.value))}>
            {KEEP_CHOICES.map(([d, label]) => (
              <option key={d} value={d}>
                {label}
              </option>
            ))}
          </select>
          <span className="hint">
            Transcripts and documents are always kept. A recording marked <strong>Keep audio</strong> is never deleted, so mark anything under a litigation hold.
          </span>
        </div>
        {report && (
          <p className="small muted" style={{ margin: 0 }}>
            <Archive size={13} style={{ verticalAlign: -2 }} /> {report.total.count ? `Audio uses ${bytes(report.total.bytes)} for ${report.total.count} recording${report.total.count === 1 ? '' : 's'}` : 'No audio stored yet'}
            {report.held.count ? `, ${report.held.count} marked Keep audio.` : '.'}
          </p>
        )}
      </div>
    </>
  );
}

function Appearance() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('earshot.theme') as Theme) || 'system');
  const pick = (t: Theme) => {
    setTheme(t);
    localStorage.setItem('earshot.theme', t);
    applyTheme(t);
  };
  return (
    <>
      <div className="section-title">Appearance</div>
      <div className="seg">
        <button className={theme === 'system' ? 'on' : ''} onClick={() => pick('system')}>
          <Monitor size={14} /> Auto
        </button>
        <button className={theme === 'light' ? 'on' : ''} onClick={() => pick('light')}>
          <Sun size={14} /> Light
        </button>
        <button className={theme === 'dark' ? 'on' : ''} onClick={() => pick('dark')}>
          <Moon size={14} /> Dark
        </button>
      </div>
    </>
  );
}

function Security({ health, onSignedOut }: { health: Health | null; onSignedOut: () => void }) {
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="section-title">Passcode and security</div>
      <div className="card stack">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api('/api/auth/passcode', { body: { current: cur, next } });
              setCur('');
              setNext('');
              toast('Passcode changed. Other devices are signed out.');
            } catch (err) {
              toast((err as Error).message, true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <span className="label">
            <KeyRound size={14} style={{ verticalAlign: -2 }} /> Change passcode
          </span>
          <input className="input" type="password" autoComplete="current-password" placeholder="Current passcode" value={cur} onChange={(e) => setCur(e.target.value)} />
          <input className="input" type="password" autoComplete="new-password" placeholder="New passcode (4 or more characters)" value={next} onChange={(e) => setNext(e.target.value)} />
          <button className="btn small" style={{ alignSelf: 'flex-start' }} disabled={busy || next.length < 4}>
            Change passcode
          </button>
        </form>
        <button
          className="btn small ghost"
          style={{ alignSelf: 'flex-start' }}
          onClick={async () => {
            await api('/api/auth/logout', { method: 'POST' });
            onSignedOut();
          }}
        >
          <LogOut size={15} /> Sign out on this device
        </button>
      </div>
      {health && (
        <p className="tiny faint" style={{ margin: '14px 2px' }}>
          <ShieldCheck size={12} style={{ verticalAlign: -2 }} /> Earshot {health.version} · Database {health.database ? 'connected' : 'not connected'} · Audio converter {health.ffmpeg ? 'ready' : 'missing'} · Keys sealed with{' '}
          {health.sealedWithEnvSecret ? 'the server secret' : 'a key kept in the database (set EARSHOT_SECRET in Vercel for extra protection)'}
        </p>
      )}
    </>
  );
}
