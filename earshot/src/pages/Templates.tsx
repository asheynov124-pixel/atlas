import { ArrowDown, ArrowUp, ChevronLeft, Copy, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CATEGORIES, FORMAT_GUIDE, type SectionFormat, type Template } from '../../shared/templates';
import { refreshTemplates, TemplateCard, useTemplates } from '../components/TemplatePicker';
import { Sheet, Spinner, useConfirm, useToast } from '../components/ui';
import { api } from '../lib/api';

const FORMAT_NAMES: Record<SectionFormat, string> = {
  prose: 'Paragraphs',
  bullets: 'Bullets',
  numbered: 'Numbered list',
  table: 'Table',
  keyvalue: 'Label: value',
  checklist: 'Checklist',
  quotes: 'Exact quotes',
  timeline: 'Timeline',
};

export default function Templates() {
  const nav = useNavigate();
  const { all, favorites, toggleFav } = useTemplates();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState<Template | null>(null);
  const [editing, setEditing] = useState<Template | null>(null);
  const [creating, setCreating] = useState(false);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter(
      (t) =>
        (!cat || t.category === cat || (cat === 'mine' && t.custom) || (cat === 'fav' && favorites.includes(t.id))) &&
        (!needle || `${t.name} ${t.tagline} ${t.whenToUse}`.toLowerCase().includes(needle)),
    );
  }, [all, q, cat, favorites]);

  return (
    <div className="page wide">
      <header className="topbar">
        <button className="icon-btn" onClick={() => nav('/')} aria-label="Back">
          <ChevronLeft size={22} />
        </button>
        <h1>Templates</h1>
        <button className="btn small primary" onClick={() => setCreating(true)}>
          <Plus size={15} /> New
        </button>
      </header>
      <p className="muted" style={{ margin: '4px 0 14px' }}>
        {all.length} document types. Star the ones you use; they show first when you write a document.
      </p>
      <div className="search" style={{ marginBottom: 10 }}>
        <Search size={17} />
        <input className="input" type="search" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips" style={{ marginBottom: 10 }}>
        <button className={`chip${!cat ? ' on' : ''}`} onClick={() => setCat('')}>
          All
        </button>
        {favorites.length > 0 && (
          <button className={`chip${cat === 'fav' ? ' on' : ''}`} onClick={() => setCat('fav')}>
            ★ Favorites
          </button>
        )}
        {all.some((t) => t.custom) && (
          <button className={`chip${cat === 'mine' ? ' on' : ''}`} onClick={() => setCat('mine')}>
            Mine
          </button>
        )}
        {CATEGORIES.map((c) => (
          <button key={c.id} className={`chip${cat === c.id ? ' on' : ''}`} onClick={() => setCat(c.id)}>
            {c.emoji} {c.name}
          </button>
        ))}
      </div>
      <div className="tgrid">
        {shown.map((t) => (
          <TemplateCard key={t.id} t={t} fav={favorites.includes(t.id)} onFav={() => void toggleFav(t.id)} onClick={() => setOpen(t)} />
        ))}
      </div>

      {open && (
        <TemplateDetail
          t={open}
          onClose={() => setOpen(null)}
          onEdit={(t) => {
            setOpen(null);
            setEditing(t);
          }}
        />
      )}
      {creating && (
        <CreateSheet
          onClose={() => setCreating(false)}
          onDraft={(t) => {
            setCreating(false);
            setEditing(t);
          }}
        />
      )}
      {editing && <Editor initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TemplateDetail({ t, onClose, onEdit }: { t: Template; onClose: () => void; onEdit: (t: Template) => void }) {
  const confirm = useConfirm();
  const toast = useToast();
  return (
    <Sheet
      title={`${t.emoji} ${t.name}`}
      onClose={onClose}
      foot={
        <>
          {t.custom ? (
            <>
              <button
                className="btn danger"
                onClick={async () => {
                  if (!(await confirm(`Delete “${t.name}”?`, { ok: 'Delete', danger: true }))) return;
                  await api(`/api/templates/${t.id}`, { method: 'DELETE' });
                  await refreshTemplates();
                  toast('Template deleted');
                  onClose();
                }}
              >
                <Trash2 size={15} /> Delete
              </button>
              <span className="spacer" />
              <button className="btn primary" onClick={() => onEdit(t)}>
                <Pencil size={15} /> Edit
              </button>
            </>
          ) : (
            <button className="btn primary block" onClick={() => onEdit({ ...t, id: '', name: `${t.name} (my version)`, custom: true })}>
              <Copy size={15} /> Make my own version
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        <p style={{ margin: 0 }}>{t.whenToUse}</p>
        <div className="card">
          <div className="label">Written as</div>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            {t.role}
          </p>
        </div>
        <div>
          <div className="section-title" style={{ marginTop: 6 }}>
            Sections
          </div>
          <ol style={{ paddingLeft: 20, margin: 0 }}>
            {t.sections.map((s) => (
              <li key={s.title} style={{ marginBottom: 8 }}>
                <strong>{s.title}</strong> <span className="pill">{FORMAT_NAMES[s.format]}</span>
                <div className="muted small">{s.instruction}</div>
              </li>
            ))}
          </ol>
        </div>
        {t.rules?.length ? (
          <div>
            <div className="section-title" style={{ marginTop: 6 }}>
              Special rules
            </div>
            <ul className="small muted" style={{ paddingLeft: 20, margin: 0 }}>
              {t.rules.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}

function CreateSheet({ onClose, onDraft }: { onClose: () => void; onDraft: (t: Template) => void }) {
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Sheet title="New template" onClose={onClose}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="field">
          <label htmlFor="ct-d">Describe the document you want</label>
          <textarea
            id="ct-d"
            className="textarea"
            rows={4}
            placeholder="e.g. After an arbitration hearing: the arbitrator's rulings, each witness's key testimony, exhibits admitted, and what we must submit with deadlines."
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </div>
        {error && <div className="banner bad">{error}</div>}
        <button
          className="btn primary"
          disabled={busy || desc.trim().length < 10}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              onDraft(await api<Template>('/api/templates/generate', { body: { description: desc } }));
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? <Spinner size={16} /> : <Sparkles size={16} />} Draft it for me
        </button>
        <div className="center muted small">or</div>
        <button
          className="btn"
          onClick={() =>
            onDraft({ id: '', name: '', emoji: '📄', category: 'everyday', tagline: '', whenToUse: '', role: '', goal: '', sections: [{ title: '', format: 'bullets', instruction: '' }], custom: true })
          }
        >
          Start from scratch
        </button>
      </div>
    </Sheet>
  );
}

function Editor({ initial, onClose }: { initial: Template; onClose: () => void }) {
  const toast = useToast();
  const [t, setT] = useState<Template>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<Template>) => setT((x) => ({ ...x, ...patch }));
  const setSection = (i: number, patch: Partial<Template['sections'][number]>) => set({ sections: t.sections.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: number) => {
    const s = t.sections.slice();
    const [x] = s.splice(i, 1);
    s.splice(i + d, 0, x);
    set({ sections: s });
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (t.id && t.id.startsWith('my-')) await api(`/api/templates/${t.id}`, { method: 'PUT', body: t });
      else await api('/api/templates', { body: { ...t, id: undefined } });
      await refreshTemplates();
      toast('Template saved');
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={t.id ? 'Edit template' : 'New template'}
      onClose={onClose}
      wide
      foot={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy && <Spinner size={15} />} Save template
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ width: 70 }}>
            <label htmlFor="te-e">Icon</label>
            <input id="te-e" className="input center" value={t.emoji} onChange={(e) => set({ emoji: e.target.value })} />
          </div>
          <div className="field grow">
            <label htmlFor="te-n">Name</label>
            <input id="te-n" className="input" value={t.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="te-c">Category</label>
          <select id="te-c" className="select" value={t.category} onChange={(e) => set({ category: e.target.value as Template['category'] })}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.emoji} {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="te-t">One-line description</label>
          <input id="te-t" className="input" value={t.tagline} onChange={(e) => set({ tagline: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="te-w">When to use it</label>
          <textarea id="te-w" className="textarea" rows={2} value={t.whenToUse} onChange={(e) => set({ whenToUse: e.target.value })} />
          <span className="hint">Also used when Earshot picks a document automatically.</span>
        </div>
        <div className="field">
          <label htmlFor="te-r">Who writes it</label>
          <textarea id="te-r" className="textarea" rows={2} placeholder="e.g. A senior litigator who notices every concession and deadline." value={t.role} onChange={(e) => set({ role: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="te-g">What the reader needs from it</label>
          <textarea id="te-g" className="textarea" rows={2} value={t.goal} onChange={(e) => set({ goal: e.target.value })} />
        </div>
        <div>
          <div className="section-title" style={{ marginTop: 6 }}>
            Sections, in order
          </div>
          <div className="stack">
            {t.sections.map((s, i) => (
              <div key={i} className="card stack" style={{ gap: 10 }}>
                <div className="row">
                  <input className="input grow" placeholder="Section heading" value={s.title} onChange={(e) => setSection(i, { title: e.target.value })} />
                  <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                    <ArrowUp size={17} />
                  </button>
                  <button className="icon-btn" disabled={i === t.sections.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                    <ArrowDown size={17} />
                  </button>
                  <button className="icon-btn" disabled={t.sections.length === 1} onClick={() => set({ sections: t.sections.filter((_, k) => k !== i) })} aria-label="Remove section">
                    <X size={17} />
                  </button>
                </div>
                <select className="select" value={s.format} onChange={(e) => setSection(i, { format: e.target.value as SectionFormat })}>
                  {(Object.keys(FORMAT_GUIDE) as SectionFormat[]).map((f) => (
                    <option key={f} value={f}>
                      {FORMAT_NAMES[f]}
                    </option>
                  ))}
                </select>
                <textarea className="textarea" rows={2} placeholder="What goes in this section" value={s.instruction} onChange={(e) => setSection(i, { instruction: e.target.value })} />
              </div>
            ))}
            <button className="btn" onClick={() => set({ sections: [...t.sections, { title: '', format: 'bullets', instruction: '' }] })}>
              <Plus size={15} /> Add section
            </button>
          </div>
        </div>
        {error && <div className="banner bad">{error}</div>}
      </div>
    </Sheet>
  );
}
