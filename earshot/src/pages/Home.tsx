import { AlertTriangle, AudioLines, Ellipsis, FileText, FolderInput, FolderPlus, Library, Link2, Mic, RotateCcw, Search, Settings, Star, Trash2, Type, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { clock, duration } from '../../shared/format';
import type { Folder, NoteSummary } from '../../shared/types';
import { relativeDay, Sheet, Spinner, timeOf, useConfirm, useLocalState, useToast } from '../components/ui';
import { api, Api } from '../lib/api';
import type { LocalRec } from '../lib/local';
import { local } from '../lib/local';
import { finishLocal, recorder, unfinished, uploadFile } from '../lib/recorder';

const STAGE_LABEL: Record<string, string> = {
  download: 'Downloading',
  prepare: 'Preparing audio',
  transcribe: 'Transcribing',
  title: 'Naming',
  document: 'Writing document',
};

export function useRecorder() {
  return useSyncExternalStore(
    (f) => recorder.subscribe(f),
    () => `${recorder.state}:${recorder.rec?.parts ?? 0}:${recorder.uploadedCount}:${recorder.offline}:${recorder.rec?.bookmarks.length ?? 0}`,
  );
}

export default function Home() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  useRecorder();
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [view, setView] = useLocalState<string>('earshot.view', 'all');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [rescue, setRescue] = useState<LocalRec[]>([]);
  const [menu, setMenu] = useState<NoteSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [rescuing, setRescuing] = useState<string | null>(null);
  const timer = useRef<number>(0);

  const load = useCallback(async () => {
    try {
      const params = view === 'trash' ? { trash: true } : view === 'starred' ? { starred: true } : view === 'all' ? {} : { folder: view };
      const [list, fl] = await Promise.all([Api.notes({ ...params, q }), Api.folders()]);
      setNotes(list);
      setFolders(fl);
      setError('');
      if (view !== 'all' && view !== 'starred' && view !== 'trash' && !fl.some((f) => f.id === view)) setView('all');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [view, q, setView]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useEffect(() => {
    void unfinished().then(setRescue);
  }, []);

  // Refresh while anything is processing.
  useEffect(() => {
    window.clearInterval(timer.current);
    if (notes?.some((n) => n.status === 'processing')) timer.current = window.setInterval(load, 4000);
    return () => window.clearInterval(timer.current);
  }, [notes, load]);

  const startRecording = async () => {
    nav('/record');
    await recorder.start();
  };

  const groups = useMemo(() => {
    const out: { day: string; items: NoteSummary[] }[] = [];
    for (const n of notes ?? []) {
      const day = relativeDay(n.createdAt);
      const g = out.at(-1);
      if (g && g.day === day) g.items.push(n);
      else out.push({ day, items: [n] });
    }
    return out;
  }, [notes]);

  const newFolder = async () => {
    const name = window.prompt('Folder name');
    if (!name?.trim()) return;
    try {
      const f = await api<Folder>('/api/folders', { body: { name } });
      setView(f.id);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const rescueOne = async (r: LocalRec) => {
    setRescuing(r.recId);
    try {
      const id = await finishLocal(r);
      setRescue((x) => x.filter((y) => y.recId !== r.recId));
      nav(`/n/${id}`);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setRescuing(null);
    }
  };

  const folderName = folders.find((f) => f.id === view)?.name;

  return (
    <div className="page">
      <header className="topbar">
        <div className="wordmark">
          <span className="dot" />
          Earshot
        </div>
        <Link className="icon-btn" to="/templates" aria-label="Templates" title="Templates">
          <Library size={21} />
        </Link>
        <Link className="icon-btn" to="/settings" aria-label="Settings" title="Settings">
          <Settings size={21} />
        </Link>
      </header>

      <div className="search" style={{ margin: '6px 0 12px' }}>
        <Search size={17} />
        <input className="input" type="search" placeholder="Search recordings and documents" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="chips">
        <button className={`chip${view === 'all' ? ' on' : ''}`} onClick={() => setView('all')}>
          All
        </button>
        <button className={`chip${view === 'starred' ? ' on' : ''}`} onClick={() => setView('starred')}>
          <Star size={14} /> Starred
        </button>
        {folders.map((f) => (
          <button key={f.id} className={`chip${view === f.id ? ' on' : ''}`} onClick={() => setView(f.id)}>
            {f.name} <span className="count">{f.count}</span>
          </button>
        ))}
        <button className="chip" onClick={newFolder} aria-label="New folder">
          <FolderPlus size={15} />
        </button>
        <button className={`chip${view === 'trash' ? ' on' : ''}`} onClick={() => setView('trash')}>
          <Trash2 size={14} /> Trash
        </button>
      </div>

      {recorder.active && (
        <Link to="/record" className="banner info" style={{ textDecoration: 'none' }}>
          <span className="live" style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--brand)', marginTop: 6 }} />
          <span className="body">
            <strong>Recording in progress</strong> · {clock(recorder.elapsed)}
            <br />
            <span className="muted small">Tap to return to it.</span>
          </span>
        </Link>
      )}

      {rescue.map((r) => (
        <div key={r.recId} className="banner warn">
          <AlertTriangle size={19} style={{ flex: 'none', marginTop: 1 }} />
          <div className="body">
            <strong>A recording from {relativeDay(r.startedAt).toLowerCase()} at {timeOf(r.startedAt)} was not finished.</strong>
            <div className="small muted">
              {duration(r.durationSec)} saved on this device. Upload it to get the transcript.
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn small primary" disabled={rescuing === r.recId} onClick={() => void rescueOne(r)}>
                {rescuing === r.recId ? <Spinner size={14} /> : <Upload size={15} />} Upload now
              </button>
              <button
                className="btn small ghost"
                onClick={async () => {
                  if (!(await confirm('Discard this recording?', { body: 'It will be deleted from this device. This cannot be undone.', ok: 'Discard', danger: true }))) return;
                  await local.drop(r.recId);
                  setRescue((x) => x.filter((y) => y.recId !== r.recId));
                }}
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      ))}

      {view === 'trash' && notes && notes.length > 0 && (
        <div className="row" style={{ margin: '4px 0 12px' }}>
          <span className="muted small grow">Items in the trash stay until you empty it.</span>
          <button
            className="btn small danger"
            onClick={async () => {
              if (!(await confirm('Empty the trash?', { body: 'Everything in the trash, with its audio and documents, will be deleted for good.', ok: 'Empty trash', danger: true }))) return;
              await api('/api/trash', { method: 'DELETE' });
              void load();
            }}
          >
            Empty trash
          </button>
        </div>
      )}

      {error && (
        <div className="banner bad">
          <div className="body">{error}</div>
          <button className="btn small" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {notes === null && !error && (
        <div className="empty">
          <Spinner size={22} />
        </div>
      )}

      {notes && notes.length === 0 && (
        <div className="empty">
          {q ? (
            <p>Nothing matches “{q}”.</p>
          ) : view === 'trash' ? (
            <p>The trash is empty.</p>
          ) : view === 'all' ? (
            <>
              <div className="big">Press record. Get the document.</div>
              <p style={{ maxWidth: 420, margin: '0 auto' }}>
                Record a meeting, a call, a client consult or a hearing. Earshot transcribes it, names it, and writes the document you need, with every point linked to the moment it was said.
              </p>
            </>
          ) : (
            <p>Nothing here yet{folderName ? ` in ${folderName}` : ''}.</p>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.day}>
          <div className="section-title">{g.day}</div>
          <div className="list">
            {g.items.map((n) => (
              <NoteRow key={n.id} n={n} onMenu={() => setMenu(n)} />
            ))}
          </div>
        </section>
      ))}

      <div className="dock">
        <button className="side-btn" onClick={() => setImporting(true)} aria-label="Import a file, link or text" title="Import">
          <Upload size={21} />
        </button>
        {recorder.active ? (
          <button className="rec-btn" onClick={() => nav('/record')} aria-label="Back to the recording">
            <AudioLines size={30} />
          </button>
        ) : (
          <button className="rec-btn" onClick={() => void startRecording()} aria-label="Start recording">
            <Mic size={32} />
          </button>
        )}
        <Link className="side-btn" to="/templates" aria-label="Templates" title="Templates">
          <FileText size={21} />
        </Link>
      </div>

      {menu && <RowMenu n={menu} folders={folders} trash={view === 'trash'} onClose={() => setMenu(null)} onChange={() => void load()} />}
      {importing && <ImportSheet folderId={folders.some((f) => f.id === view) ? view : null} onClose={() => setImporting(false)} />}
    </div>
  );
}

function NoteRow({ n, onMenu }: { n: NoteSummary; onMenu: () => void }) {
  const busy = n.status === 'processing' || n.status === 'recording';
  return (
    <div className="note-row" style={{ position: 'relative' }}>
      <Link to={`/n/${n.id}`} className="row grow" style={{ alignItems: 'flex-start', gap: 12, textDecoration: 'none', color: 'inherit' }}>
        <span className={`note-icon${busy ? ' live' : ''}`}>{n.kind === 'text' ? <Type size={18} /> : n.kind === 'import' ? <FileText size={18} /> : <Mic size={18} />}</span>
        <span className="grow">
          <span className="title">
            {n.starred && <Star size={13} fill="var(--brand)" color="var(--brand)" style={{ marginRight: 5, verticalAlign: -1 }} />}
            {n.title || (busy ? 'New recording' : 'Untitled')}
          </span>
          {n.preview && n.status === 'ready' && <span className="preview">{n.preview}</span>}
          <span className="meta">
            <span>{timeOf(n.createdAt)}</span>
            {n.durationSec > 0 && n.kind !== 'text' && <span>{duration(n.durationSec)}</span>}
            {n.docCount > 0 && (
              <span>
                {n.docCount} document{n.docCount > 1 ? 's' : ''}
              </span>
            )}
            {n.status === 'processing' && (
              <span className="pill brand">
                <Spinner size={11} /> {STAGE_LABEL[n.stage ?? ''] ?? 'Working'}
              </span>
            )}
            {n.status === 'recording' && <span className="pill warn">Not finished</span>}
            {n.status === 'error' && <span className="pill bad">Needs attention</span>}
          </span>
        </span>
      </Link>
      <button className="icon-btn" onClick={onMenu} aria-label="More">
        <Ellipsis size={19} />
      </button>
    </div>
  );
}

function RowMenu({ n, folders, trash, onClose, onChange }: { n: NoteSummary; folders: Folder[]; trash: boolean; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [moving, setMoving] = useState(false);
  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      if (msg) toast(msg);
      onChange();
      onClose();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  return (
    <Sheet title={n.title || 'Recording'} onClose={onClose}>
      {moving ? (
        <div className="menu">
          <button onClick={() => void act(() => Api.patchNote(n.id, { folderId: null }), 'Moved out of folders')}>
            <X size={19} /> No folder
          </button>
          {folders.map((f) => (
            <button key={f.id} onClick={() => void act(() => Api.patchNote(n.id, { folderId: f.id }), `Moved to ${f.name}`)}>
              <FolderInput size={19} /> {f.name}
            </button>
          ))}
          {!folders.length && <p className="muted small">No folders yet. Create one with the + chip on the home screen.</p>}
        </div>
      ) : trash ? (
        <div className="menu">
          <button onClick={() => void act(() => Api.restore(n.id), 'Restored')}>
            <RotateCcw size={19} /> Restore
          </button>
          <button
            className="danger"
            onClick={async () => {
              if (await confirm('Delete for good?', { body: 'The audio, transcript and documents will be gone.', ok: 'Delete', danger: true })) await act(() => Api.trash(n.id, true), 'Deleted');
            }}
          >
            <Trash2 size={19} /> Delete for good
          </button>
        </div>
      ) : (
        <div className="menu">
          <button onClick={() => void act(() => Api.patchNote(n.id, { starred: !n.starred }))}>
            <Star size={19} /> {n.starred ? 'Unstar' : 'Star'}
          </button>
          <button onClick={() => setMoving(true)}>
            <FolderInput size={19} /> Move to folder
          </button>
          <button className="danger" onClick={() => void act(() => Api.trash(n.id), 'Moved to trash')}>
            <Trash2 size={19} /> Move to trash
          </button>
        </div>
      )}
    </Sheet>
  );
}

const MAX_FILE = 400 * 1024 * 1024;

function ImportSheet({ folderId, onClose }: { folderId: string | null; onClose: () => void }) {
  const nav = useNavigate();
  const [tab, setTab] = useState<'file' | 'link' | 'text'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const go = async () => {
    setError('');
    try {
      if (tab === 'file') {
        if (!file) return;
        if (file.size > MAX_FILE) return setError('That file is larger than 400 MB. Export just the audio (for example as M4A or MP3) and import that.');
        setProgress(0);
        const id = await uploadFile(file, { title, context, folderId }, setProgress);
        nav(`/n/${id}`);
      } else if (tab === 'link') {
        setProgress(0);
        const n = await api<{ id: string }>('/api/import/url', { body: { url, title, context, folderId } });
        nav(`/n/${n.id}`);
      } else {
        setProgress(0);
        const n = await api<{ id: string }>('/api/notes', { body: { kind: 'text', text, title, context, folderId } });
        nav(`/n/${n.id}`);
      }
    } catch (err) {
      setError((err as Error).message);
      setProgress(null);
    }
  };

  const ready = tab === 'file' ? Boolean(file) : tab === 'link' ? /^https?:\/\//.test(url) : text.trim().length >= 20;

  return (
    <Sheet
      title="Import"
      onClose={onClose}
      foot={
        <button className="btn primary block" style={{ minHeight: 46 }} disabled={!ready || progress !== null} onClick={() => void go()}>
          {progress !== null ? (
            <>
              <Spinner size={16} /> {tab === 'file' ? `Uploading ${Math.round(progress * 100)}%` : 'Starting…'}
            </>
          ) : (
            'Import'
          )}
        </button>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          <button className={tab === 'file' ? 'on' : ''} onClick={() => setTab('file')}>
            <Upload size={14} /> File
          </button>
          <button className={tab === 'link' ? 'on' : ''} onClick={() => setTab('link')}>
            <Link2 size={14} /> Link
          </button>
          <button className={tab === 'text' ? 'on' : ''} onClick={() => setTab('text')}>
            <Type size={14} /> Text
          </button>
        </div>
        {tab === 'file' && (
          <label className="card" style={{ display: 'block', textAlign: 'center', cursor: 'pointer', borderStyle: 'dashed' }}>
            <input type="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.webm,.ogg,.oga,.opus,.aac,.flac,.mp4,.mov,.m4v,.amr,.3gp,.wma" style={{ display: 'none' }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Upload size={24} className="muted" />
            <div style={{ fontWeight: 600, marginTop: 6 }}>{file ? file.name : 'Choose an audio or video file'}</div>
            <div className="hint">{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : 'Voice memos, Zoom or Teams recordings, phone calls, dictation. Up to 400 MB.'}</div>
          </label>
        )}
        {tab === 'link' && (
          <div className="field">
            <label htmlFor="imp-url">Link to an audio or video file</label>
            <input id="imp-url" className="input" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
            <span className="hint">A direct download link, or a Dropbox or Google Drive share link. YouTube and similar sites are not supported.</span>
          </div>
        )}
        {tab === 'text' && (
          <div className="field">
            <label htmlFor="imp-text">Transcript or notes</label>
            <textarea id="imp-text" className="textarea" rows={8} placeholder={'Paste a transcript, deposition, or notes.\nLines like "Name: what they said" become speakers.'} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        <div className="field">
          <label htmlFor="imp-title">Title (optional)</label>
          <input id="imp-title" className="input" placeholder="Earshot names it for you" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="imp-ctx">What is this? (optional)</label>
          <input id="imp-ctx" className="input" placeholder="e.g. Deposition of the defendant driver, Ruiz v. Kemp" value={context} onChange={(e) => setContext(e.target.value)} />
          <span className="hint">Helps with names, spelling and choosing the right document.</span>
        </div>
        {error && <div className="banner bad">{error}</div>}
      </div>
    </Sheet>
  );
}
