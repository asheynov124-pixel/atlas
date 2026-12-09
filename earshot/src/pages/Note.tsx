import { AudioLines, ChevronLeft, Download, Ellipsis, FileDown, FolderInput, Lock, LockOpen, MessageSquare, NotebookPen, RefreshCw, Settings as Gear, Star, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { duration } from '../../shared/format';
import { languageName, providerById } from '../../shared/providers';
import type { Folder, Note } from '../../shared/types';
import { AskTab } from '../components/AskTab';
import { DocsTab } from '../components/DocsTab';
import { PlayerProvider } from '../components/Player';
import { RetranscribeSheet, TranscriptTab } from '../components/TranscriptTab';
import { Sheet, Spinner, useConfirm, useToast } from '../components/ui';
import { api, Api, download, downloadAudio } from '../lib/api';

const STEPS: Record<string, { stage: string; label: string }[]> = {
  recording: [
    { stage: 'prepare', label: 'Preparing the audio' },
    { stage: 'transcribe', label: 'Transcribing' },
    { stage: 'title', label: 'Naming it' },
    { stage: 'document', label: 'Writing the document' },
  ],
  import: [
    { stage: 'download', label: 'Downloading' },
    { stage: 'prepare', label: 'Preparing the audio' },
    { stage: 'transcribe', label: 'Transcribing' },
    { stage: 'title', label: 'Naming it' },
    { stage: 'document', label: 'Writing the document' },
  ],
  text: [
    { stage: 'title', label: 'Naming it' },
    { stage: 'document', label: 'Writing the document' },
  ],
};

type Tab = 'docs' | 'transcript' | 'ask';

export default function NotePage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('docs');
  const [menu, setMenu] = useState(false);
  const [retranscribe, setRetranscribe] = useState(false);
  const [title, setTitle] = useState('');
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      const n = await Api.note(id);
      setNote(n);
      setError('');
      return n;
    } catch (err) {
      setError((err as Error).message);
      return null;
    }
  }, [id]);

  useEffect(() => {
    setNote(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (note) setTitle(note.title);
  }, [note?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll while the server is working on it.
  const busy = note?.status === 'processing';
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(load, 2500);
    return () => window.clearInterval(t);
  }, [busy, load]);

  // Start on the transcript when there is nothing written yet.
  const firstTab = useRef(false);
  useEffect(() => {
    if (!note || firstTab.current) return;
    firstTab.current = true;
    if (!note.docs.length && note.status === 'ready' && note.segments.length) setTab('transcript');
  }, [note]);

  useEffect(() => {
    const el = titleRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [title]);

  if (error && !note) {
    return (
      <div className="page">
        <header className="topbar">
          <button className="icon-btn" onClick={() => nav('/')} aria-label="Back">
            <ChevronLeft size={22} />
          </button>
        </header>
        <div className="empty">
          <p>{error}</p>
          <Link className="btn" to="/">
            Back to recordings
          </Link>
        </div>
      </div>
    );
  }
  if (!note) {
    return (
      <div className="page">
        <div className="empty">
          <Spinner size={22} />
        </div>
      </div>
    );
  }

  const saveTitle = async () => {
    if (title.trim() === note.title) return;
    try {
      setNote(await Api.patchNote(note.id, { title: title.trim() }));
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const steps = STEPS[note.kind] ?? STEPS.recording;
  const at = steps.findIndex((s) => s.stage === note.stage);
  const engine = note.engine ? providerById(note.engine.split(':')[0])?.name : null;

  return (
    <PlayerProvider src={note.hasAudio ? `/api/notes/${note.id}/audio` : null} duration={note.durationSec}>
      <div className="page wide" style={{ paddingBottom: note.hasAudio ? 'calc(var(--safe-b) + 150px)' : undefined }}>
        <header className="topbar">
          <button className="icon-btn" onClick={() => nav('/')} aria-label="Back">
            <ChevronLeft size={22} />
          </button>
          <span className="spacer" />
          <button
            className={`icon-btn${note.starred ? ' on' : ''}`}
            aria-label={note.starred ? 'Unstar' : 'Star'}
            onClick={async () => setNote(await Api.patchNote(note.id, { starred: !note.starred }))}
          >
            <Star size={20} fill={note.starred ? 'currentColor' : 'none'} />
          </button>
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="More">
            <Ellipsis size={21} />
          </button>
        </header>

        <textarea
          ref={titleRef}
          className="note-title"
          rows={1}
          value={title}
          placeholder={busy ? 'Naming it…' : 'Untitled'}
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
          onBlur={() => void saveTitle()}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLTextAreaElement).blur()}
          aria-label="Title"
        />
        <div className="note-meta">
          <span>{new Date(note.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
          {note.durationSec > 0 && note.kind !== 'text' && <span>{duration(note.durationSec)}</span>}
          {engine && <span>Transcribed by {engine}</span>}
          {note.language && <span>{languageName(note.language)}</span>}
          {note.hasAudio && note.audioHold && (
            <span title="This audio is never deleted automatically">
              <Lock size={12} style={{ verticalAlign: -1 }} /> Audio kept
            </span>
          )}
          {!note.hasAudio && note.audioRemovedAt && note.kind !== 'text' && (
            <span title="The transcript and documents were kept">Audio deleted {new Date(note.audioRemovedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
          )}
        </div>

        {busy && (
          <div className="progress">
            <div className="row">
              <Spinner size={16} />
              <strong>{steps[at]?.label ?? 'Working'}…</strong>
            </div>
            <div className="steps">
              {steps.map((s, i) => (
                <span key={s.stage} className={i < at ? 'done' : i === at ? 'now' : ''} />
              ))}
            </div>
            <span className="hint">You can leave this page. Earshot keeps working and the note will be here when you come back.</span>
          </div>
        )}

        {note.status === 'error' && (
          <div className="banner bad">
            <div className="body">
              <strong>{note.stage === 'transcribe' ? 'Transcription failed.' : note.stage === 'prepare' ? 'The audio could not be prepared.' : 'Something went wrong.'}</strong>
              <div style={{ marginTop: 4 }}>{note.error}</div>
              <div className="row wrap" style={{ marginTop: 10 }}>
                <button
                  className="btn small primary"
                  onClick={async () => {
                    await api(`/api/notes/${note.id}/retry`, { method: 'POST' });
                    void load();
                  }}
                >
                  <RefreshCw size={14} /> Try again
                </button>
                {note.hasAudio && (
                  <button className="btn small" onClick={() => setRetranscribe(true)}>
                    Use another service
                  </button>
                )}
                <Link className="btn small ghost" to="/settings">
                  <Gear size={14} /> Settings
                </Link>
              </div>
            </div>
          </div>
        )}

        {note.status === 'recording' && (
          <div className="banner warn">
            <div className="body">
              <strong>This recording was never finished.</strong>
              <div>If it was recorded on another device, finish it there. Or process the audio that reached the server.</div>
              <div className="row" style={{ marginTop: 10 }}>
                <button
                  className="btn small primary"
                  onClick={async () => {
                    try {
                      await api(`/api/notes/${note.id}/finish`, { body: { force: true } });
                      void load();
                    } catch (err) {
                      toast((err as Error).message, true);
                    }
                  }}
                >
                  Process what arrived
                </button>
              </div>
            </div>
          </div>
        )}

        {(note.segments.length > 0 || note.docs.length > 0) && (
          <>
            <nav className="tabs no-print" role="tablist">
              <button className={tab === 'docs' ? 'on' : ''} onClick={() => setTab('docs')} role="tab">
                <NotebookPen size={16} /> Documents {note.docs.length > 0 && <span className="count">{note.docs.length}</span>}
              </button>
              <button className={tab === 'transcript' ? 'on' : ''} onClick={() => setTab('transcript')} role="tab">
                <AudioLines size={16} /> Transcript
              </button>
              <button className={tab === 'ask' ? 'on' : ''} onClick={() => setTab('ask')} role="tab">
                <MessageSquare size={16} /> Ask
              </button>
            </nav>
            {tab === 'docs' && <DocsTab note={note} reload={load} />}
            {tab === 'transcript' && <TranscriptTab note={note} setNote={setNote} onRetranscribe={() => setRetranscribe(true)} />}
            {tab === 'ask' && <AskTab note={note} />}
          </>
        )}
      </div>

      {menu && <NoteMenu note={note} setNote={setNote} onClose={() => setMenu(false)} onRetranscribe={() => setRetranscribe(true)} />}
      {retranscribe && (
        <RetranscribeSheet
          note={note}
          onClose={() => setRetranscribe(false)}
          onDone={(n) => {
            setNote(n);
            setRetranscribe(false);
            setTab('transcript');
          }}
        />
      )}
    </PlayerProvider>
  );
}

function NoteMenu({ note, setNote, onClose, onRetranscribe }: { note: Note; setNote: (n: Note) => void; onClose: () => void; onRetranscribe: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [view, setView] = useState<'main' | 'move' | 'context'>('main');
  const [folders, setFolders] = useState<Folder[]>([]);
  const [context, setContext] = useState(note.context);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (view === 'move') void Api.folders().then(setFolders);
  }, [view]);

  const name = note.title || 'Earshot recording';
  return (
    <Sheet title={view === 'move' ? 'Move to folder' : view === 'context' ? 'About this recording' : name} onClose={onClose}>
      {view === 'main' && (
        <div className="menu">
          <button onClick={() => setView('context')}>
            <NotebookPen size={19} /> About this recording
          </button>
          <button onClick={() => setView('move')}>
            <FolderInput size={19} /> Move to folder
          </button>
          <button
            onClick={async () => {
              setBusy('md');
              await download(`/api/notes/${note.id}/export?format=md`).catch((e) => toast(e.message, true));
              setBusy('');
            }}
          >
            <FileDown size={19} /> Download everything (Markdown) {busy === 'md' && <Spinner size={14} />}
          </button>
          {note.hasAudio && (
            <button
              onClick={async () => {
                setBusy('audio');
                await downloadAudio(note.id, `${name.replace(/[^\w\s.-]+/g, '').trim() || 'Earshot'}.mp3`).catch((e) => toast(e.message, true));
                setBusy('');
              }}
            >
              <Download size={19} /> Download audio (MP3) {busy === 'audio' && <Spinner size={14} />}
            </button>
          )}
          {note.hasAudio && (
            <button
              onClick={async () => {
                setNote(await Api.patchNote(note.id, { audioHold: !note.audioHold }));
                toast(note.audioHold ? 'Your delete-audio rule applies to this recording again.' : 'This audio will be kept, whatever the delete-audio rule says.');
              }}
            >
              {note.audioHold ? <LockOpen size={19} /> : <Lock size={19} />} {note.audioHold ? 'Stop keeping this audio' : 'Keep audio (never delete automatically)'}
            </button>
          )}
          {note.hasAudio && (
            <button
              onClick={() => {
                onClose();
                onRetranscribe();
              }}
            >
              <RefreshCw size={19} /> Transcribe again
            </button>
          )}
          {note.hasAudio && (
            <button
              className="danger"
              onClick={async () => {
                if (!(await confirm('Delete the audio only?', { body: 'The transcript and documents stay. You will not be able to play or re-transcribe this recording.', ok: 'Delete audio', danger: true }))) return;
                setNote(await api<Note>(`/api/notes/${note.id}/audio`, { method: 'DELETE' }));
                onClose();
                toast('Audio deleted');
              }}
            >
              <X size={19} /> Delete audio, keep text
            </button>
          )}
          <button
            className="danger"
            onClick={async () => {
              await Api.trash(note.id);
              toast('Moved to trash');
              nav('/');
            }}
          >
            <Trash2 size={19} /> Move to trash
          </button>
        </div>
      )}
      {view === 'move' && (
        <div className="menu">
          <button
            onClick={async () => {
              setNote(await Api.patchNote(note.id, { folderId: null }));
              onClose();
            }}
          >
            <X size={19} /> No folder
          </button>
          {folders.map((f) => (
            <button
              key={f.id}
              onClick={async () => {
                setNote(await Api.patchNote(note.id, { folderId: f.id }));
                toast(`Moved to ${f.name}`);
                onClose();
              }}
            >
              <FolderInput size={19} /> {f.name}
            </button>
          ))}
        </div>
      )}
      {view === 'context' && (
        <div className="stack">
          <p className="muted" style={{ margin: 0 }}>
            Who is speaking, the matter, names and how they are spelled. Earshot gives this to the AI with every document and answer.
          </p>
          <textarea className="textarea" rows={5} value={context} onChange={(e) => setContext(e.target.value)} placeholder="e.g. Deposition of Daniel Kemp (defendant driver). Examining: A. Orlando for plaintiff Maria Ruiz." />
          <button
            className="btn primary"
            onClick={async () => {
              setNote(await Api.patchNote(note.id, { context }));
              toast('Saved');
              onClose();
            }}
          >
            Save
          </button>
        </div>
      )}
    </Sheet>
  );
}
