import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUp, Copy, FileText, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api, timeAgo } from '../lib/api';
import { Button, Card, EmptyState, Input, Modal, PageHeader, cx, toast } from '../components/ui';
import { ModelPicker } from '../components/ModelPicker';
import { CostHint } from '../components/CostHint';
import { DOC_META, DOC_TYPES, type DocType } from '../components/docs/meta';

interface DocItem {
  id: string;
  type: DocType;
  title: string;
  created_at: number;
  updated_at: number;
}

export default function Documents() {
  const nav = useNavigate();
  const [docs, setDocs] = useState<DocItem[] | null>(null);
  const [filter, setFilter] = useState<DocType | 'all'>('all');
  const [q, setQ] = useState('');
  const [type, setType] = useState<DocType>('memo');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('docs');
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<DocItem | null>(null);
  const [deleting, setDeleting] = useState<DocItem | null>(null);
  const [menu, setMenu] = useState<string | null>(null);

  const load = () =>
    api
      .get<DocItem[]>('/documents')
      .then(setDocs)
      .catch((e) => toast(e.message, 'bad'));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!menu) return;
    const h = () => setMenu(null);
    window.addEventListener('click', h);
    return () => window.removeEventListener('click', h);
  }, [menu]);

  const shown = useMemo(
    () => (docs ?? []).filter((d) => (filter === 'all' || d.type === filter) && (!q || d.title.toLowerCase().includes(q.toLowerCase()))),
    [docs, filter, q],
  );

  const generate = async () => {
    if (!prompt.trim()) return;
    setBusy(true);
    try {
      const r = await api.post('/documents/generate', { type, prompt, model: model === 'docs' ? undefined : model });
      nav(`/docs/${r.id}`);
    } catch (e) {
      toast((e as Error).message, 'bad');
      setBusy(false);
    }
  };
  const blank = async (t: DocType) => {
    const d = await api.post('/documents', { type: t, title: `Untitled ${DOC_META[t].label.toLowerCase()}` });
    nav(`/docs/${d.id}`);
  };

  return (
    <div>
      <PageHeader title="Documents" subtitle="Memos, slide decks, spreadsheets, whiteboards and animations — written by AI, edited by you." icon={<FileText className="size-5" />} />

      <Card className="mb-6 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {DOC_TYPES.map((t) => {
            const M = DOC_META[t];
            return (
              <button
                key={t}
                onClick={() => setType(t)}
                className={cx('inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition', type === t ? 'border-accent/50 bg-accent/10 text-ink' : 'border-line text-mute hover:text-ink')}
              >
                <M.icon className={cx('size-3.5', M.color)} /> {M.label}
              </button>
            );
          })}
        </div>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate();
          }}
          rows={2}
          placeholder={DOC_META[type].placeholder}
          className="w-full resize-none bg-transparent px-1 py-1 text-sm outline-none placeholder:text-faint"
        />
        <div className="flex items-center gap-2">
          <ModelPicker value={model} onChange={setModel} allowRoles compact />
          <span className="hidden text-xs text-faint sm:inline">{DOC_META[type].blurb}</span>
          <Button variant="primary" size="sm" className="ml-auto" loading={busy} onClick={generate} disabled={!prompt.trim()} icon={<ArrowUp className="size-3.5" />}>
            Create
          </Button>
        </div>
        <CostHint className="mt-2 px-1" what="doc" model={model} type={type} />
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {(['all', ...DOC_TYPES] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilter(t)}
              className={cx('rounded-full px-2.5 py-1 text-xs transition', filter === t ? 'bg-panel2 font-medium text-ink' : 'text-mute hover:text-ink')}
            >
              {t === 'all' ? 'All' : DOC_META[t].label}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-60">
          <Search className="absolute left-2.5 top-2.5 size-4 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles" className="pl-8" />
        </div>
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        {DOC_TYPES.map((t) => {
          const M = DOC_META[t];
          return (
            <Button key={t} size="sm" variant="outline" onClick={() => blank(t)} icon={<Plus className="size-3.5" />}>
              Blank {M.label.toLowerCase()}
            </Button>
          );
        })}
      </div>

      {docs && !shown.length ? (
        <EmptyState icon={<FileText className="size-8" />} title={docs.length ? 'Nothing matches' : 'No documents yet'}>
          {docs.length ? 'Try another filter or search.' : 'Describe what you need above — a memo, a deck, a model, a diagram — and Atlas drafts it in seconds.'}
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((d) => {
            const M = DOC_META[d.type] ?? DOC_META.memo;
            return (
              <Card key={d.id} className="group relative p-0 transition hover:border-faint">
                <Link to={`/docs/${d.id}`} className="block p-4">
                  <div className="mb-3 grid size-10 place-items-center rounded-xl border border-line bg-panel2">
                    <M.icon className={cx('size-5', M.color)} />
                  </div>
                  <div className="line-clamp-2 pr-6 text-sm font-medium">{d.title}</div>
                  <div className="mt-1 text-xs text-faint">
                    {M.label} · edited {timeAgo(d.updated_at)}
                  </div>
                </Link>
                <button
                  className="absolute right-2 top-2 rounded-md p-1.5 text-faint opacity-60 hover:bg-panel2 hover:text-ink group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenu(menu === d.id ? null : d.id);
                  }}
                  aria-label="More"
                >
                  <MoreHorizontal className="size-4" />
                </button>
                {menu === d.id && (
                  <div className="absolute right-2 top-10 z-20 w-40 rounded-lg border border-line bg-panel p-1 shadow-xl" onClick={(e) => e.stopPropagation()}>
                    <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => (setRenaming(d), setMenu(null))}>
                      Rename
                    </MenuItem>
                    <MenuItem
                      icon={<Copy className="size-3.5" />}
                      onClick={async () => {
                        setMenu(null);
                        await api.post(`/documents/${d.id}/duplicate`);
                        load();
                        toast('Duplicated', 'good');
                      }}
                    >
                      Duplicate
                    </MenuItem>
                    <MenuItem icon={<Trash2 className="size-3.5" />} danger onClick={() => (setDeleting(d), setMenu(null))}>
                      Delete
                    </MenuItem>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <RenameModal
        doc={renaming}
        onClose={() => setRenaming(null)}
        onSaved={() => {
          setRenaming(null);
          load();
        }}
      />
      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete document?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await api.del(`/documents/${deleting!.id}`);
                setDeleting(null);
                load();
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-mute">“{deleting?.title}” and its version history will be permanently deleted.</p>
      </Modal>
    </div>
  );
}

function MenuItem({ children, icon, onClick, danger }: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-panel2', danger ? 'text-bad' : 'text-ink')}>
      {icon}
      {children}
    </button>
  );
}

function RenameModal({ doc, onClose, onSaved }: { doc: DocItem | null; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState('');
  useEffect(() => setV(doc?.title ?? ''), [doc]);
  const save = async () => {
    await api.put(`/documents/${doc!.id}`, { title: v });
    onSaved();
  };
  return (
    <Modal
      open={!!doc}
      onClose={onClose}
      title="Rename"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={!v.trim()}>
            Save
          </Button>
        </>
      }
    >
      <Input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && save()} />
    </Modal>
  );
}
