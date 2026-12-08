import { Clipboard, Search, Sparkles, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LANGUAGES } from '../../shared/providers';
import { CATEGORIES, TEMPLATES, type Template } from '../../shared/templates';
import type { DocOptions, Length, Recommendation } from '../../shared/types';
import { api, Api } from '../lib/api';
import { copyText, Sheet, Spinner, useToast } from './ui';

// ---- shared template list ----------------------------------------------------------

let cache: { custom: Template[]; favorites: string[] } | null = null;
const subs = new Set<() => void>();

export async function refreshTemplates() {
  cache = await Api.templates();
  subs.forEach((f) => f());
}

export function useTemplates() {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((x) => x + 1);
    subs.add(f);
    if (!cache) void refreshTemplates().catch(() => undefined);
    return () => void subs.delete(f);
  }, []);
  const custom = cache?.custom ?? [];
  const favorites = cache?.favorites ?? [];
  const all = useMemo(() => [...custom, ...TEMPLATES], [custom]);
  const byId = (id: string) => all.find((t) => t.id === id);
  const toggleFav = async (id: string) => {
    const on = !favorites.includes(id);
    cache = { custom, favorites: on ? [...favorites, id] : favorites.filter((f) => f !== id) };
    subs.forEach((f) => f());
    await api(`/api/templates/${id}/favorite`, { body: { on } }).catch(() => refreshTemplates());
  };
  return { all, custom, favorites, byId, toggleFav };
}

export function TemplateCard({ t, on, why, fav, onFav, onClick }: { t: Template; on?: boolean; why?: string; fav?: boolean; onFav?: () => void; onClick: () => void }) {
  return (
    <div className={`tcard${on ? ' on' : ''}`} role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => e.key === 'Enter' && onClick()}>
      <span className="emoji">{t.emoji}</span>
      <span className="name">{t.name}</span>
      <span className="tag">{t.tagline}</span>
      {why && <span className="why">{why}</span>}
      {onFav && (
        <button
          className={`icon-btn fav${fav ? ' on' : ''}`}
          aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
          onClick={(e) => {
            e.stopPropagation();
            onFav();
          }}
        >
          <Star size={16} fill={fav ? 'currentColor' : 'none'} />
        </button>
      )}
    </div>
  );
}

function Browser({ selected, onSelect, recs, recsLoading }: { selected: string | null; onSelect: (id: string) => void; recs?: Recommendation[]; recsLoading?: boolean }) {
  const { all, favorites, byId, toggleFav } = useTemplates();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((t) => (!cat || t.category === cat || (cat === 'mine' && t.custom)) && (!needle || `${t.name} ${t.tagline} ${t.whenToUse}`.toLowerCase().includes(needle)));
  }, [all, q, cat]);
  const card = (t: Template, why?: string) => (
    <TemplateCard key={t.id + (why ? '-r' : '')} t={t} why={why} on={selected === t.id} fav={favorites.includes(t.id)} onFav={() => void toggleFav(t.id)} onClick={() => onSelect(t.id)} />
  );
  return (
    <div className="stack">
      <div className="search">
        <Search size={17} />
        <input className="input" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!q && (recsLoading || recs?.length) ? (
        <div>
          <div className="section-title" style={{ marginTop: 4 }}>
            <Sparkles size={13} style={{ verticalAlign: -2 }} /> Suggested for this recording
          </div>
          {recsLoading ? (
            <div className="row muted small">
              <Spinner size={15} /> Reading the transcript…
            </div>
          ) : (
            <div className="tgrid">{recs!.map((r) => byId(r.id) && card(byId(r.id)!, r.why))}</div>
          )}
        </div>
      ) : null}
      {!q && favorites.length > 0 && (
        <div>
          <div className="section-title" style={{ marginTop: 4 }}>
            Favorites
          </div>
          <div className="tgrid">{favorites.map((id) => byId(id) && card(byId(id)!))}</div>
        </div>
      )}
      <div className="chips" style={{ marginTop: 6 }}>
        <button className={`chip${!cat ? ' on' : ''}`} onClick={() => setCat('')}>
          All
        </button>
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
      <div className="tgrid">{shown.map((t) => card(t))}</div>
      {!shown.length && <p className="muted center">No templates match.</p>}
    </div>
  );
}

/** Pick a template and options, then write it (or copy the prompt). */
export function NewDocSheet({ noteId, defaults, onClose, onCreate }: { noteId: string; defaults: { length: Length; citations: boolean; language: string }; onClose: () => void; onCreate: (templateId: string, o: DocOptions) => Promise<void> }) {
  const [sel, setSel] = useState<string | null>(null);
  const [recs, setRecs] = useState<Recommendation[] | undefined>();
  const [loading, setLoading] = useState(true);
  const [length, setLength] = useState<Length>(defaults.length);
  const [citations, setCitations] = useState(defaults.citations);
  const [language, setLanguage] = useState(defaults.language);
  const [instructions, setInstructions] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { byId } = useTemplates();

  useEffect(() => {
    let live = true;
    Api.recommend(noteId)
      .then((r) => live && setRecs(r))
      .catch(() => live && setRecs([]))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [noteId]);

  const opts: DocOptions = { length, citations, language, ...(instructions.trim() ? { instructions } : {}) };

  const copyPrompt = async () => {
    if (!sel) return;
    try {
      const p = new URLSearchParams({ template: sel, length, citations: citations ? '1' : '0', language, instructions });
      const { text } = await api<{ text: string }>(`/api/notes/${noteId}/prompt?${p}`);
      await copyText(text);
      toast('Prompt copied. Paste it into Claude, ChatGPT or any assistant.');
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  return (
    <Sheet
      title={sel ? `${byId(sel)?.emoji ?? ''} ${byId(sel)?.name ?? 'New document'}` : 'New document'}
      onClose={onClose}
      wide
      foot={
        sel ? (
          <>
            <button className="btn" onClick={() => setSel(null)}>
              Back
            </button>
            <button className="btn ghost" onClick={copyPrompt} title="Copy the full prompt to use in another AI">
              <Clipboard size={16} /> Copy prompt
            </button>
            <span className="spacer" />
            <button
              className="btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onCreate(sel, opts);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? <Spinner size={16} /> : <Sparkles size={16} />} Write it
            </button>
          </>
        ) : undefined
      }
    >
      {!sel ? (
        <Browser selected={sel} onSelect={setSel} recs={recs} recsLoading={loading} />
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <p className="muted" style={{ margin: 0 }}>
            {byId(sel)?.whenToUse}
          </p>
          <div className="field">
            <span className="label">Length</span>
            <div className="seg">
              {(['brief', 'standard', 'detailed'] as Length[]).map((l) => (
                <button key={l} className={length === l ? 'on' : ''} onClick={() => setLength(l)}>
                  {l[0].toUpperCase() + l.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <label className="toggle" style={{ padding: 0 }}>
            <span>
              <span className="label">Timestamps</span>
              <br />
              <span className="hint">Link each point to the moment it was said.</span>
            </span>
            <input type="checkbox" checked={citations} onChange={(e) => setCitations(e.target.checked)} />
          </label>
          <div className="field">
            <label htmlFor="doc-lang">Language</label>
            <select id="doc-lang" className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="">Same as the recording</option>
              {LANGUAGES.filter(([c]) => c).map(([c, n]) => (
                <option key={c} value={c}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="doc-instr">Anything else? (optional)</label>
            <textarea id="doc-instr" className="textarea" rows={3} placeholder="e.g. Focus on the damages discussion. Address it to the client." value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          </div>
          <details>
            <summary className="small muted" style={{ cursor: 'pointer' }}>
              What this document contains
            </summary>
            <ul className="small muted">
              {byId(sel)?.sections.map((s) => (
                <li key={s.title}>
                  <strong>{s.title}.</strong> {s.instruction}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </Sheet>
  );
}

/** Choose a template only (for the automatic document setting). */
export function ChooseTemplateSheet({ value, onClose, onChoose, allowAuto = true }: { value: string; onClose: () => void; onChoose: (id: string) => void; allowAuto?: boolean }) {
  return (
    <Sheet title="Document after each recording" onClose={onClose} wide>
      <div className="stack">
        {allowAuto && (
          <div className="tgrid">
            <div className={`tcard${value === 'auto' ? ' on' : ''}`} role="button" tabIndex={0} onClick={() => onChoose('auto')}>
              <span className="emoji">✨</span>
              <span className="name">Choose automatically</span>
              <span className="tag">Earshot reads the transcript and picks the best fit.</span>
            </div>
            <div className={`tcard${value === '' ? ' on' : ''}`} role="button" tabIndex={0} onClick={() => onChoose('')}>
              <span className="emoji">⏸️</span>
              <span className="name">None</span>
              <span className="tag">Just the transcript. Write documents when you want them.</span>
            </div>
          </div>
        )}
        <Browser selected={value} onSelect={onChoose} />
      </div>
    </Sheet>
  );
}

export function templateLabel(id: string, byId: (id: string) => Template | undefined) {
  if (id === 'auto') return '✨ Choose automatically';
  if (!id) return 'None';
  const t = byId(id);
  return t ? `${t.emoji} ${t.name}` : id;
}
