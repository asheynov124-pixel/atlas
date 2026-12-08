import { Check, Download, Flag, Pencil, RefreshCw, Search, Users } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { clock, speakerName } from '../../shared/format';
import { LANGUAGES, PROVIDERS } from '../../shared/providers';
import type { KeyState, Note } from '../../shared/types';
import { api, Api, download } from '../lib/api';
import { usePlayer } from './Player';
import { Sheet, Spinner, useLocalState, useToast } from './ui';

export function speakerColor(id: string | undefined, order: string[]) {
  if (!id) return 'var(--muted)';
  const i = order.indexOf(id);
  return `var(--spk-${(i % 6) + 1})`;
}

function highlight(text: string, q: string) {
  if (!q) return text;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'));
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>));
}

export function TranscriptTab({ note, setNote, onRetranscribe }: { note: Note; setNote: (n: Note) => void; onRetranscribe: () => void }) {
  const { seek, time, playing } = usePlayer();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [names, setNames] = useState(false);
  const [exp, setExp] = useState(false);
  const [follow, setFollow] = useLocalState('earshot.follow', true);
  const listRef = useRef<HTMLDivElement>(null);
  const timed = note.kind !== 'text';
  const order = useMemo(() => [...new Set(note.segments.map((g) => g.spk).filter(Boolean))] as string[], [note.segments]);

  const nowIdx = useMemo(() => {
    if (!timed || (!playing && time === 0)) return -1;
    let i = -1;
    for (let k = 0; k < note.segments.length; k++) {
      if (note.segments[k].s <= time + 0.2) i = k;
      else break;
    }
    return i;
  }, [time, playing, note.segments, timed]);

  useEffect(() => {
    if (!follow || !playing || nowIdx < 0 || q) return;
    listRef.current?.querySelector(`[data-i="${nowIdx}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [nowIdx, follow, playing, q]);

  const shown = note.segments.map((g, i) => ({ g, i })).filter(({ g }) => !q || g.t.toLowerCase().includes(q.toLowerCase()) || speakerName(g.spk, note.speakers).toLowerCase().includes(q.toLowerCase()));

  const save = async (i: number) => {
    try {
      await api(`/api/notes/${note.id}/segments/${i}`, { method: 'PATCH', body: { t: draft } });
      const segs = note.segments.slice();
      segs[i] = { ...segs[i], t: draft };
      setNote({ ...note, segments: segs });
      setEditing(null);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  if (!note.segments.length) return <p className="muted">No transcript yet.</p>;

  return (
    <div>
      <div className="row no-print" style={{ marginBottom: 12 }}>
        <div className="search grow">
          <Search size={16} />
          <input className="input" style={{ minHeight: 40 }} type="search" placeholder="Find in transcript" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {order.length > 0 && (
          <button className="icon-btn" onClick={() => setNames(true)} aria-label="Name the speakers" title="Name the speakers">
            <Users size={19} />
          </button>
        )}
        <button className="icon-btn" onClick={() => setExp(true)} aria-label="Export transcript" title="Export">
          <Download size={19} />
        </button>
        {note.hasAudio && (
          <button className="icon-btn" onClick={onRetranscribe} aria-label="Transcribe again" title="Transcribe again">
            <RefreshCw size={18} />
          </button>
        )}
      </div>

      {order.length > 0 && order.every((id) => !note.speakers[id]) && (
        <button className="banner info" style={{ width: '100%', textAlign: 'left', cursor: 'pointer', border: '1px solid var(--line)' }} onClick={() => setNames(true)}>
          <Users size={18} style={{ flex: 'none', marginTop: 2 }} />
          <span className="body">
            <strong>Who is who?</strong> Name the {order.length} speakers so the transcript and documents use real names.
          </span>
        </button>
      )}

      {note.bookmarks.length > 0 && timed && (
        <div className="chips">
          {note.bookmarks.map((b, i) => (
            <button key={i} className="chip" onClick={() => seek(b.at)}>
              <Flag size={13} color="var(--brand)" /> {b.label || 'Marked'} · <span className="mono">{clock(b.at)}</span>
            </button>
          ))}
        </div>
      )}

      {timed && note.hasAudio && (
        <label className="row small muted no-print" style={{ justifyContent: 'flex-end', marginBottom: 4, cursor: 'pointer' }}>
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} style={{ accentColor: 'var(--brand)' }} /> Follow along while playing
        </label>
      )}

      <div ref={listRef}>
        {shown.map(({ g, i }) => (
          <div key={i} data-i={i} className={`seg-line${i === nowIdx ? ' now' : ''}`} style={!timed ? { gridTemplateColumns: '1fr' } : undefined}>
            {timed && (
              <button className="seg-time" onClick={() => seek(g.s)} title="Play from here">
                {clock(g.s)}
              </button>
            )}
            <div>
              {g.spk && (
                <button className="seg-spk" style={{ color: speakerColor(g.spk, order) }} onClick={() => setNames(true)}>
                  {speakerName(g.spk, note.speakers)}
                </button>
              )}
              {editing === i ? (
                <div className="stack" style={{ gap: 6, marginTop: 4 }}>
                  <textarea className="textarea" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
                  <div className="row">
                    <button className="btn small primary" onClick={() => void save(i)}>
                      <Check size={14} /> Save
                    </button>
                    <button className="btn small" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <span className="seg-text">
                  {highlight(g.t, q)}
                  <button
                    className="seg-edit"
                    aria-label="Edit this line"
                    onClick={() => {
                      setDraft(g.t);
                      setEditing(i);
                    }}
                  >
                    <Pencil size={13} />
                  </button>
                </span>
              )}
            </div>
          </div>
        ))}
        {!shown.length && <p className="muted center">Nothing matches “{q}”.</p>}
      </div>

      {names && <SpeakersSheet note={note} order={order} onClose={() => setNames(false)} onSaved={setNote} />}
      {exp && (
        <Sheet title="Export transcript" onClose={() => setExp(false)}>
          <div className="menu">
            {[
              ['txt', 'Plain text (.txt)', 'With times and speaker names'],
              ['md', 'Everything (.md)', 'Documents and transcript together'],
              ['srt', 'Subtitles (.srt)', 'For video editors'],
              ['vtt', 'Web captions (.vtt)', 'For web players'],
            ].map(([f, label, sub]) => (
              <button
                key={f}
                onClick={async () => {
                  await download(`/api/notes/${note.id}/export?format=${f}`).catch((e) => toast(e.message, true));
                  setExp(false);
                }}
              >
                <Download size={19} />
                <span>
                  {label}
                  <br />
                  <span className="hint">{sub}</span>
                </span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function SpeakersSheet({ note, order, onClose, onSaved }: { note: Note; order: string[]; onClose: () => void; onSaved: (n: Note) => void }) {
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(order.map((id) => [id, note.speakers[id] ?? ''])));
  const [busy, setBusy] = useState(false);
  const sample = (id: string) => note.segments.find((g) => g.spk === id && g.t.length > 30)?.t ?? note.segments.find((g) => g.spk === id)?.t ?? '';
  return (
    <Sheet
      title="Name the speakers"
      onClose={onClose}
      foot={
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            onSaved(await Api.patchNote(note.id, { speakers: names }));
            onClose();
          }}
        >
          Save names
        </button>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <p className="muted" style={{ margin: 0 }}>
          New documents and answers will use these names. Documents already written keep the old labels until you rewrite them.
        </p>
        {order.map((id) => (
          <div key={id} className="field">
            <label style={{ color: speakerColor(id, order) }}>Speaker {id}</label>
            <input className="input" placeholder={`e.g. ${id === order[0] ? 'Ms. Orlando' : 'The client'}`} value={names[id] ?? ''} onChange={(e) => setNames({ ...names, [id]: e.target.value })} />
            <span className="hint">“{sample(id).slice(0, 140)}{sample(id).length > 140 ? '…' : ''}”</span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

export function RetranscribeSheet({ note, onClose, onDone }: { note: Note; onClose: () => void; onDone: (n: Note) => void }) {
  const [keys, setKeys] = useState<Record<string, KeyState> | null>(null);
  const [provider, setProvider] = useState('');
  const [language, setLanguage] = useState(note.language ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void Api.settings().then((s) => setKeys(s.keys));
  }, []);
  const options = PROVIDERS.filter((p) => p.transcribes);
  return (
    <Sheet
      title="Transcribe again"
      onClose={onClose}
      foot={
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              onDone(await api<Note>(`/api/notes/${note.id}/retranscribe`, { body: { provider: provider || null, language } }));
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? <Spinner size={16} /> : <RefreshCw size={16} />} Transcribe
        </button>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <p className="muted" style={{ margin: 0 }}>
          Replaces the transcript. Documents already written stay as they are; rewrite them afterwards to use the new transcript.
        </p>
        <div className="field">
          <label htmlFor="rt-p">Service</label>
          <select id="rt-p" className="select" value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">My default (Settings)</option>
            {options.map((p) => (
              <option key={p.id} value={p.id} disabled={keys ? !keys[p.id]?.set : false}>
                {p.name}
                {p.speakers ? ' · speaker labels' : ''}
                {keys && !keys[p.id]?.set ? ' (no key)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rt-l">Language spoken</label>
          <select id="rt-l" className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        </div>
        {error && <div className="banner bad">{error}</div>}
      </div>
    </Sheet>
  );
}
