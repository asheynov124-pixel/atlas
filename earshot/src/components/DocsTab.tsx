import { Clipboard, Copy, FileDown, Languages, Pencil, Plus, Printer, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fileName } from '../../shared/format';
import { LANGUAGES } from '../../shared/providers';
import type { Doc, DocOptions, Length, Note } from '../../shared/types';
import { api, Api, events, saveBlob } from '../lib/api';
import { Markdown, plainText } from './Markdown';
import { usePlayer } from './Player';
import { NewDocSheet, useTemplates } from './TemplatePicker';
import { copyText, Sheet, Spinner, useConfirm, useToast } from './ui';

let defaultsCache: { length: Length; citations: boolean; language: string } | null = null;
function useDocDefaults() {
  const [d, setD] = useState(defaultsCache ?? { length: 'standard' as Length, citations: true, language: '' });
  useEffect(() => {
    if (defaultsCache) return;
    void Api.settings()
      .then((s) => {
        defaultsCache = { length: s.settings.length, citations: s.settings.citations, language: s.settings.docLanguage };
        setD(defaultsCache);
      })
      .catch(() => undefined);
  }, []);
  return d;
}

const QUICK = ['summary', 'action-items', 'key-facts', 'legal-consult', 'deadlines'];

export function DocsTab({ note, reload }: { note: Note; reload: () => Promise<Note | null> }) {
  const [active, setActive] = useState<string | null>(note.docs.at(-1)?.id ?? null);
  const [picking, setPicking] = useState(false);
  const defaults = useDocDefaults();
  const toast = useToast();
  const { all, byId } = useTemplates();

  useEffect(() => {
    if (!note.docs.some((d) => d.id === active)) setActive(note.docs.at(-1)?.id ?? null);
  }, [note.docs, active]);

  const create = async (templateId: string, options: DocOptions) => {
    try {
      const d = await Api.createDoc(note.id, templateId, options);
      await reload();
      setActive(d.id);
      setPicking(false);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const doc = note.docs.find((d) => d.id === active);
  const canWrite = note.segments.length > 0;

  return (
    <div>
      {note.docs.length > 0 && (
        <div className="chips no-print" style={{ marginBottom: 8 }}>
          {note.docs.map((d) => (
            <button key={d.id} className={`chip${d.id === active ? ' on' : ''}`} onClick={() => setActive(d.id)}>
              {byId(d.templateId)?.emoji ?? '📄'} {d.title}
              {d.status === 'writing' && <Spinner size={12} />}
            </button>
          ))}
          {canWrite && (
            <button className="chip" onClick={() => setPicking(true)}>
              <Plus size={15} /> New
            </button>
          )}
        </div>
      )}

      {doc ? (
        <DocView key={doc.id} doc={doc} note={note} reload={reload} onSelect={setActive} />
      ) : note.status === 'processing' ? (
        <p className="muted">The document will appear here once the transcript is ready.</p>
      ) : canWrite ? (
        <div className="card center" style={{ padding: '28px 18px' }}>
          <div style={{ fontFamily: 'var(--font-read)', fontSize: 23, marginBottom: 6 }}>Turn this into a document</div>
          <p className="muted" style={{ marginTop: 0 }}>
            Pick from {all.length} templates, from a quick summary to a deposition digest. Earshot can suggest the best fit.
          </p>
          <button className="btn primary" onClick={() => setPicking(true)}>
            <Sparkles size={16} /> Choose a document
          </button>
          <div className="row wrap" style={{ justifyContent: 'center', marginTop: 14 }}>
            {QUICK.map((id) => {
              const t = byId(id);
              return t ? (
                <button key={id} className="chip" onClick={() => void create(id, {})}>
                  {t.emoji} {t.name}
                </button>
              ) : null;
            })}
          </div>
        </div>
      ) : null}

      {picking && <NewDocSheet noteId={note.id} defaults={defaults} onClose={() => setPicking(false)} onCreate={create} />}
    </div>
  );
}

function DocView({ doc, note, reload, onSelect }: { doc: Doc; note: Note; reload: () => Promise<Note | null>; onSelect: (id: string) => void }) {
  const { seek } = usePlayer();
  const toast = useToast();
  const confirm = useConfirm();
  const [body, setBody] = useState(doc.body);
  const [status, setStatus] = useState(doc.status);
  const [error, setError] = useState(doc.error);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [sheet, setSheet] = useState<'' | 'translate' | 'redo'>('');
  const ref = useRef<HTMLDivElement>(null);
  const streaming = useRef(false);

  // Write (or follow) the document while it is being written.
  useEffect(() => {
    if (doc.status !== 'writing' || streaming.current) return;
    streaming.current = true;
    const ctrl = new AbortController();
    setBody('');
    setStatus('writing');
    (async () => {
      let text = '';
      try {
        for await (const ev of events(`/api/docs/${doc.id}/stream`, { signal: ctrl.signal })) {
          if (ev.type === 'delta') {
            text += ev.text;
            setBody(text);
          } else if (ev.type === 'body') {
            text = ev.body;
            setBody(text);
          } else if (ev.type === 'done') {
            setBody(ev.doc.body);
            setStatus(ev.doc.status);
            setError(ev.doc.error);
          } else if (ev.type === 'error') {
            setStatus('error');
            setError(ev.message);
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setStatus('error');
          setError((err as Error).message);
        }
      } finally {
        streaming.current = false;
        if (!ctrl.signal.aborted) void reload();
      }
    })();
    return () => {
      streaming.current = false;
      ctrl.abort();
    };
  }, [doc.id, doc.status, reload]);

  useEffect(() => {
    if (doc.status !== 'writing') {
      setBody(doc.body);
      setStatus(doc.status);
      setError(doc.error);
    }
  }, [doc.body, doc.status, doc.error]);

  const html = () => {
    const el = ref.current?.cloneNode(true) as HTMLElement | undefined;
    if (!el) return '';
    el.querySelectorAll('.caret').forEach((c) => c.remove());
    el.querySelectorAll('button.ts').forEach((b) => b.replaceWith(document.createTextNode(`[${b.textContent}]`)));
    return `<h1>${escapeHtml(doc.title)}</h1><p><em>${escapeHtml(note.title)}</em></p>${el.innerHTML}`;
  };

  const copy = async () => {
    try {
      await copyText(plainText(body), html());
      toast('Copied. Paste it into Word, Outlook or anywhere.');
    } catch {
      toast('Could not copy. Select the text instead.', true);
    }
  };

  const word = () => {
    const page = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escapeHtml(doc.title)}</title><style>body{font-family:Georgia,serif;font-size:12pt;line-height:1.45}h1{font-size:18pt}h2{font-size:13pt;text-transform:uppercase;letter-spacing:.04em;margin-top:18pt}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4pt 6pt;vertical-align:top}blockquote{border-left:3px solid #e94b32;margin-left:0;padding-left:10pt;font-style:italic}</style></head><body>${html()}</body></html>`;
    saveBlob(new Blob(['﻿', page], { type: 'application/msword' }), fileName(`${note.title || 'Earshot'} - ${doc.title}`, 'doc'));
  };

  const regenerate = async (options?: DocOptions) => {
    await api(`/api/docs/${doc.id}/regenerate`, { body: { options } });
    setSheet('');
    await reload();
  };

  const writing = status === 'writing';

  return (
    <article>
      {error && status === 'error' && (
        <div className="banner bad">
          <div className="body">
            <strong>The document could not be written.</strong>
            <div>{error}</div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn small primary" onClick={() => void regenerate()}>
                <RefreshCw size={14} /> Try again
              </button>
            </div>
          </div>
        </div>
      )}
      {editing ? (
        <div className="stack">
          <textarea className="textarea mono" style={{ minHeight: '60vh', fontSize: 14 }} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="row">
            <button
              className="btn primary"
              onClick={async () => {
                await api(`/api/docs/${doc.id}`, { method: 'PATCH', body: { body: draft } });
                setEditing(false);
                await reload();
              }}
            >
              Save
            </button>
            <button className="btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div ref={ref}>
          {writing && !body && (
            <p className="muted row">
              <Spinner size={15} /> Writing {doc.title}…
            </p>
          )}
          <Markdown text={body} onSeek={(s) => seek(s)} streaming={writing && Boolean(body)} />
        </div>
      )}

      {!writing && !editing && body && (
        <div className="doc-bar no-print">
          <button className="btn small" onClick={() => void copy()}>
            <Copy size={15} /> Copy
          </button>
          <button className="btn small" onClick={word}>
            <FileDown size={15} /> Word
          </button>
          <button className="btn small" onClick={() => window.print()}>
            <Printer size={15} /> Print or PDF
          </button>
          <button className="btn small" onClick={() => setSheet('translate')}>
            <Languages size={15} /> Translate
          </button>
          <button className="btn small" onClick={() => setSheet('redo')}>
            <RefreshCw size={15} /> Rewrite
          </button>
          <button
            className="btn small ghost"
            onClick={() => {
              setDraft(body);
              setEditing(true);
            }}
          >
            <Pencil size={15} /> Edit
          </button>
          <button
            className="btn small ghost danger"
            onClick={async () => {
              if (!(await confirm(`Delete “${doc.title}”?`, { ok: 'Delete', danger: true }))) return;
              await api(`/api/docs/${doc.id}`, { method: 'DELETE' });
              await reload();
            }}
          >
            <Trash2 size={15} /> Delete
          </button>
        </div>
      )}
      {!writing && doc.model && doc.model !== '…' && <p className="tiny faint no-print">Written by {doc.model.replace(':', ' · ')}</p>}

      {sheet === 'translate' && (
        <TranslateSheet
          onClose={() => setSheet('')}
          onPick={async (language) => {
            const d = await api<Doc>(`/api/docs/${doc.id}/translate`, { body: { language } });
            setSheet('');
            await reload();
            onSelect(d.id);
          }}
        />
      )}
      {sheet === 'redo' && <RewriteSheet doc={doc} onClose={() => setSheet('')} onGo={regenerate} />}
    </article>
  );
}

function TranslateSheet({ onClose, onPick }: { onClose: () => void; onPick: (lang: string) => Promise<void> }) {
  const [busy, setBusy] = useState('');
  return (
    <Sheet title="Translate into" onClose={onClose}>
      <div className="menu">
        {LANGUAGES.filter(([c]) => c).map(([c, n]) => (
          <button
            key={c}
            disabled={Boolean(busy)}
            onClick={async () => {
              setBusy(c);
              await onPick(c);
            }}
          >
            {n} {busy === c && <Spinner size={14} />}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function RewriteSheet({ doc, onClose, onGo }: { doc: Doc; onClose: () => void; onGo: (o: DocOptions) => Promise<void> }) {
  const [length, setLength] = useState<Length>(doc.options.length ?? 'standard');
  const [instructions, setInstructions] = useState(doc.options.instructions ?? '');
  const [citations, setCitations] = useState(doc.options.citations ?? true);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      title={`Rewrite ${doc.title}`}
      onClose={onClose}
      foot={
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onGo({ length, citations, instructions });
          }}
        >
          {busy ? <Spinner size={16} /> : <RefreshCw size={16} />} Rewrite
        </button>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          {(['brief', 'standard', 'detailed'] as Length[]).map((l) => (
            <button key={l} className={length === l ? 'on' : ''} onClick={() => setLength(l)}>
              {l[0].toUpperCase() + l.slice(1)}
            </button>
          ))}
        </div>
        <label className="toggle" style={{ padding: 0 }}>
          <span className="label">Timestamps</span>
          <input type="checkbox" checked={citations} onChange={(e) => setCitations(e.target.checked)} />
        </label>
        <div className="field">
          <label htmlFor="rw-i">What should change?</label>
          <textarea id="rw-i" className="textarea" rows={3} placeholder="e.g. Shorter. Lead with the settlement numbers. Write it for the client." value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </div>
        <p className="hint" style={{ margin: 0 }}>
          <Clipboard size={12} style={{ verticalAlign: -1 }} /> The current version will be replaced.
        </p>
      </div>
    </Sheet>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
