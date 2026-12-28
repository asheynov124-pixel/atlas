import { CostHint } from '../components/CostHint';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Hammer, Plus, Store, Globe, Trash2, Copy } from 'lucide-react';
import { api, timeAgo } from '../lib/api';
import { Badge, Button, Card, EmptyState, Input, PageHeader, toast } from '../components/ui';

const IDEAS = [
  'A family calendar that keeps birthdays, school dates and chores in one place, with reminders',
  'A personal finance tracker with categories, monthly charts and CSV import',
  'A sign-up page for a neighborhood bake sale that saves who is bringing what',
  'A flashcard app that generates cards from pasted notes with AI',
];

export default function BuildList() {
  const nav = useNavigate();
  const [items, setItems] = useState<any[] | null>(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/projects').then(setItems);
  useEffect(() => {
    load();
  }, []);
  const create = async (text: string, mode: 'build' | 'plan' = 'build') => {
    setBusy(true);
    try {
      const r = await api.post('/projects', text ? { prompt: text, mode } : { name: 'Untitled app' });
      nav(`/build/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };
  return (
    <div>
      <PageHeader
        title="Build"
        subtitle="Describe an app; Atlas plans it, builds it, and keeps it running on your server."
        icon={<Hammer className="size-5" />}
        actions={
          <>
            <Link to="/market?tab=templates">
              <Button icon={<Store className="size-4" />}>Start from a template</Button>
            </Link>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => create('')} loading={busy}>
              Blank app
            </Button>
          </>
        }
      />
      <Card className="mb-8 p-3">
        <div className="flex flex-col gap-2 md:flex-row">
          <Input className="h-11 text-[15px]" placeholder="What do you want to build?" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && prompt.trim() && create(prompt)} />
          <div className="flex gap-2">
            <Button size="lg" onClick={() => prompt.trim() && create(prompt, 'plan')} disabled={!prompt.trim() || busy}>
              Plan first
            </Button>
            <Button size="lg" variant="primary" onClick={() => prompt.trim() && create(prompt)} disabled={!prompt.trim()} loading={busy}>
              Build
            </Button>
          </div>
        </div>
        <CostHint className="mt-2 px-1" what="build" label="Build" />
        <CostHint className="px-1" what="plan" label="Plan first" />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {IDEAS.map((i) => (
            <button key={i} onClick={() => setPrompt(i)} className="rounded-full border border-line px-2.5 py-1 text-left text-xs text-mute hover:text-ink">
              {i.length > 60 ? i.slice(0, 58) + '…' : i}
            </button>
          ))}
        </div>
      </Card>
      {items && !items.length ? (
        <EmptyState icon={<Hammer className="size-8" />} title="No apps yet">
          Type an idea above. Plan first if you want to review the approach before any code is written.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items?.map((p) => (
            <Card key={p.id} className="group overflow-hidden" onClick={() => nav(`/build/${p.id}`)}>
              <div className="relative h-28 overflow-hidden border-b border-line bg-gradient-to-br from-accent/20 via-panel2 to-accent2/10">
                <div className="absolute inset-0 grid place-items-center text-4xl font-semibold text-ink/10">{p.name.slice(0, 2).toUpperCase()}</div>
              </div>
              <div className="p-3.5">
                <div className="flex items-center gap-2">
                  <div className="truncate font-medium">{p.name}</div>
                  {p.published_at && (
                    <Badge tone="good">
                      <Globe className="size-3" /> live
                    </Badge>
                  )}
                </div>
                <div className="mt-0.5 line-clamp-2 min-h-[2.5em] text-xs text-mute">{p.description || 'No description'}</div>
                <div className="mt-2 flex items-center justify-between text-xs text-faint">
                  <span>{timeAgo(p.updated_at)}</span>
                  <span className="flex gap-1 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                    <button
                      title="Duplicate"
                      className="rounded p-1 hover:bg-panel2 hover:text-ink"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await api.post(`/projects/${p.id}/duplicate`);
                        load();
                      }}
                    >
                      <Copy className="size-3.5" />
                    </button>
                    <button
                      title="Delete"
                      className="rounded p-1 hover:bg-panel2 hover:text-bad"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!confirm(`Delete “${p.name}”? Its files and data are removed.`)) return;
                        try {
                          await api.del(`/projects/${p.id}`);
                        } catch (err) {
                          return toast((err as Error).message, 'bad');
                        }
                        load();
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
