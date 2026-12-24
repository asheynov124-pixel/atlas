import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowUp, Bot, ChevronsUpDown, FileText, Hammer, Telescope } from 'lucide-react';
import { api, money } from '../lib/api';
import { useShared } from '../lib/store';
import { cx, toast } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { useNews } from '../components/home/news';
import { Waiting } from '../components/home/Waiting';
import { Workflows } from '../components/home/Workflows';
import { Recent } from '../components/home/Recent';

type Intent = 'build' | 'research' | 'doc' | 'agent';

const INTENTS: { id: Intent; label: string; icon: any; placeholder: string }[] = [
  { id: 'build', label: 'Build an app', icon: Hammer, placeholder: 'A client-intake portal for a law firm with a conflicts check, document upload and a dashboard…' },
  { id: 'research', label: 'Deep research', icon: Telescope, placeholder: 'What is the current NJ standard for piercing the corporate veil, and how have courts applied it since 2020?' },
  { id: 'doc', label: 'Make a document', icon: FileText, placeholder: 'A 10-slide deck explaining our litigation budget for Q1, with a chart of spend by matter…' },
  { id: 'agent', label: 'Create an agent', icon: Bot, placeholder: 'An agent that checks new NJ Appellate Division opinions every morning and sums up any on spoliation…' },
];

const DOC_TYPES = [
  { id: 'memo', label: 'Memo / doc' },
  { id: 'slides', label: 'Slides' },
  { id: 'sheet', label: 'Spreadsheet' },
  { id: 'whiteboard', label: 'Whiteboard' },
  { id: 'animation', label: 'Animation' },
];

const PACKS = [
  { id: 'web', label: 'Web' },
  { id: 'legal', label: 'Legal' },
  { id: 'academic', label: 'Academic' },
  { id: 'news', label: 'News' },
  { id: 'code', label: 'Code' },
];

export default function Home() {
  const nav = useNavigate();
  const { providers, settings } = useShared();
  const [intent, setIntent] = useState<Intent>('build');
  const [text, setText] = useState('');
  const [model, setModel] = useState('default');
  const [docType, setDocType] = useState('memo');
  const [pack, setPack] = useState('web');
  const [depth, setDepth] = useState<'quick' | 'deep'>('deep');
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<any>({});
  const flows = !!settings?.workflows?.enabled;
  const news = useNews(flows);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    Promise.allSettled([api.get('/projects'), api.get('/research'), api.get('/documents'), api.get('/agents'), api.get('/stats')]).then(([p, r, d, a, s]) =>
      setRecent({
        projects: p.status === 'fulfilled' ? p.value : [],
        research: r.status === 'fulfilled' ? r.value : [],
        docs: d.status === 'fulfilled' ? d.value : [],
        agents: a.status === 'fulfilled' ? a.value : [],
        stats: s.status === 'fulfilled' ? s.value : null,
      }),
    );
  }, []);

  const noKeys = providers && !providers.some((p) => p.configured && p.kind !== 'mock' && p.id !== 'ollama');

  const go = async () => {
    const prompt = text.trim();
    if (!prompt) return ta.current?.focus();
    setBusy(true);
    try {
      if (intent === 'build') {
        const p = await api.post('/projects', { prompt, model: model === 'default' ? undefined : model });
        nav(`/build/${p.id}`);
      } else if (intent === 'research') {
        const r = await api.post('/research', { query: prompt, mode: depth, pack, model: model === 'default' ? undefined : model });
        nav(`/research/${r.id}`);
      } else if (intent === 'doc') {
        const d = await api.post('/documents/generate', { type: docType, prompt, model: model === 'default' ? undefined : model });
        nav(`/docs/${d.id}`);
      } else {
        const a = await api.post('/agents/draft', { prompt, model: model === 'default' ? undefined : model });
        nav(`/agents/${a.id}`);
      }
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };

  const cur = INTENTS.find((i) => i.id === intent)!;
  return (
    <div className="mx-auto max-w-3xl md:pt-4">
      <h1 className="font-display -mt-3 text-[min(1.75rem,7.2vw)] leading-tight md:mt-0 md:text-4xl">What should we make today?</h1>
      <p className="mt-1 hidden text-sm text-mute md:block">Apps, verified research, documents and agents, on any model you choose.</p>

      <div className="mt-4 rounded-3xl border border-line bg-panel p-2 focus-within:border-accent md:mt-6">
        <div role="group" aria-label="What to make" className="grid grid-cols-4 gap-1">
          {INTENTS.map((i) => (
            <button
              key={i.id}
              onClick={() => setIntent(i.id)}
              aria-pressed={intent === i.id}
              className={cx('flex flex-col items-center gap-1.5 rounded-2xl py-2 text-[13px] leading-[1.25] outline-accent transition-colors max-[360px]:text-xs focus-visible:outline-2 sm:text-sm', intent === i.id ? 'bg-ink/10 font-medium text-ink' : 'text-mute hover:text-ink')}
            >
              <i.icon className="size-5" strokeWidth={1.75} aria-hidden />
              <Label text={i.label} />
            </button>
          ))}
        </div>
        <textarea
          ref={ta}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go();
          }}
          rows={3}
          aria-label={cur.label}
          placeholder={cur.placeholder}
          className="mt-2 block max-h-72 min-h-[4.875rem] w-full resize-none field-sizing-content bg-transparent px-2 text-base leading-relaxed outline-none placeholder:text-mute"
        />
        {intent === 'doc' && <Pick label="Kind of document" options={DOC_TYPES} value={docType} onChange={setDocType} className="mt-2" />}
        {intent === 'research' && <Pick label="Where to look" options={PACKS} value={pack} onChange={setPack} className="mt-2" />}
        <div className="mt-1 flex items-center gap-1">
          {/* The box sits high on the page, so on wide screens the menu opens downwards. */}
          <ModelPicker value={model} onChange={setModel} allowRoles compact className="min-w-0 [&>button]:border-transparent [&>button]:bg-transparent [&>button]:text-[13px] [&>button]:text-mute md:[&>div]:top-full md:[&>div]:bottom-auto" />
          {intent === 'research' && (
            <button onClick={() => setDepth(depth === 'deep' ? 'quick' : 'deep')} title="Switch between deep and quick" className="ml-auto inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 text-[13px] outline-accent focus-visible:outline-2">
              {depth === 'deep' ? 'Deep' : 'Quick'} <ChevronsUpDown className="size-3.5 text-mute" aria-hidden />
            </button>
          )}
          <button
            onClick={go}
            disabled={busy}
            className={cx('grid size-11 shrink-0 place-items-center rounded-2xl bg-ink text-bg outline-offset-2 outline-accent transition-opacity hover:opacity-85 focus-visible:outline-2 disabled:opacity-50', intent !== 'research' && 'ml-auto')}
            title="Go (⌘↵)"
            aria-label="Go"
          >
            <ArrowUp className="size-5" />
          </button>
        </div>
      </div>

      {noKeys && (
        <div className="mt-4 px-2.5 md:px-3 text-sm">
          Add at least one model key to get started (Anthropic, OpenAI, xAI, Google, Nous or OpenRouter), or run Hermes on your own computer with Ollama.
          <Link to="/settings" className="flex min-h-11 w-fit items-center font-medium text-accent outline-accent focus-visible:outline-2">
            Open Settings
          </Link>
        </div>
      )}
      {flows && <Waiting news={news} />}
      {flows && <Workflows news={news} />}
      <Recent recent={recent} />
      {recent.stats && <p className="mt-6 text-[13px] text-mute">Spent this month: {money(recent.stats.month)}</p>}
    </div>
  );
}

/** "Build an app" on one line, or on a phone "Build" over "an app", so all four fit side by side. */
function Label({ text }: { text: string }) {
  const [first, ...rest] = text.split(' ');
  return (
    <span>
      <span className="max-sm:block">{first}</span> <span className="whitespace-nowrap max-sm:block">{rest.join(' ')}</span>
    </span>
  );
}

/** A short row of words, one of them chosen. */
function Pick<T extends string>({ label, options, value, onChange, className }: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cx('flex flex-wrap max-sm:pl-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={cx('h-9 rounded-xl px-1.5 text-[13px] outline-accent transition-colors focus-visible:outline-2 sm:px-3', value === o.id ? 'bg-ink/10 font-medium text-ink' : 'text-mute hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
