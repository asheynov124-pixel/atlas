import { ChevronDown, ChevronLeft, CircleCheck, CloudOff, Flag, Mic, Pause, Play, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clock } from '../../shared/format';
import { ChooseTemplateSheet, templateLabel, useTemplates } from '../components/TemplatePicker';
import { Spinner, useConfirm } from '../components/ui';
import { recorder } from '../lib/recorder';
import { useRecorder } from './Home';

const BARS = 64;

function Wave({ paused }: { paused: boolean }) {
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0.04));
  useEffect(() => {
    const t = window.setInterval(() => setLevels((l) => [...l.slice(1), Math.max(0.04, recorder.level)]), 90);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className={`wave${paused ? ' paused' : ''}`} aria-hidden>
      {levels.map((v, i) => (
        <span key={i} style={{ height: `${Math.round(v * 92) + 4}px` }} />
      ))}
    </div>
  );
}

function Timer() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((x) => x + 1), 250);
    return () => window.clearInterval(t);
  }, []);
  return <div className="timer">{clock(recorder.elapsed)}</div>;
}

export default function Record() {
  useRecorder();
  const nav = useNavigate();
  const confirm = useConfirm();
  const { byId } = useTemplates();
  const [showDetails, setShowDetails] = useState(false);
  const [title, setTitle] = useState(recorder.rec?.title ?? '');
  const [context, setContext] = useState(recorder.rec?.context ?? '');
  const [template, setTemplate] = useState<string | undefined>(recorder.rec?.template);
  const [choosing, setChoosing] = useState(false);
  const stopping = useRef(false);
  const s = recorder.state;
  const live = s === 'recording' || s === 'paused';

  useEffect(() => {
    if (!recorder.active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [s]);

  const saveMeta = (m: { title?: string; context?: string; template?: string }) => recorder.setMeta(m);

  const stop = async () => {
    if (stopping.current) return;
    stopping.current = true;
    saveMeta({ title, context, ...(template !== undefined ? { template } : {}) });
    const id = await recorder.stop();
    stopping.current = false;
    if (id) nav(`/n/${id}`, { replace: true });
  };

  const discard = async () => {
    if (!(await confirm('Discard this recording?', { body: 'The audio will be deleted and cannot be recovered.', ok: 'Discard', danger: true }))) return;
    await recorder.discard();
    nav('/', { replace: true });
  };

  const rec = recorder.rec;
  const parts = rec?.parts ?? 0;
  const up = recorder.uploadedCount;

  return (
    <div className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => nav('/')} aria-label="Back">
          <ChevronLeft size={22} />
        </button>
        <h1>{live ? 'Recording' : s === 'finishing' ? 'Finishing' : 'New recording'}</h1>
        {live && (
          <button className="icon-btn" onClick={() => void discard()} aria-label="Discard recording" title="Discard">
            <Trash2 size={19} />
          </button>
        )}
      </header>

      <div className="recorder">
        {s === 'idle' || s === 'error' ? (
          <div className="stack center" style={{ marginTop: '12vh', alignItems: 'center', maxWidth: 420 }}>
            {s === 'error' && (
              <div className="banner bad">
                <div className="body">
                  {recorder.error}
                  <div style={{ marginTop: 8 }}>
                    <button className="btn small" onClick={() => { recorder.reset(); nav('/'); }}>
                      Back to recordings
                    </button>
                  </div>
                </div>
              </div>
            )}
            <button className="rec-btn" style={{ width: 96, height: 96 }} onClick={() => void recorder.start({ title, context, ...(template !== undefined ? { template } : {}) })} aria-label="Start recording">
              <Mic size={40} />
            </button>
            <p className="muted">Tap to start. Keep this screen open while recording; Earshot keeps it awake.</p>
          </div>
        ) : s === 'starting' ? (
          <div className="stack center" style={{ marginTop: '20vh', alignItems: 'center' }}>
            <Spinner size={28} />
            <p className="muted">Starting the microphone…</p>
          </div>
        ) : (
          <>
            <div className="rec-state">
              {s === 'recording' ? <span className="live" /> : s === 'paused' ? <Pause size={14} /> : <Spinner size={14} />}
              {s === 'recording' ? 'RECORDING' : s === 'paused' ? 'PAUSED' : 'SAVING'}
            </div>
            <Timer />
            <div className="safe-line">
              {recorder.offline ? (
                <>
                  <CloudOff size={15} /> Offline. Saved on this device; it will upload when you reconnect.
                </>
              ) : parts === 0 ? (
                'Saving as you go'
              ) : up >= parts ? (
                <>
                  <CircleCheck size={15} color="var(--ok)" /> Safe: saved and uploaded as you go
                </>
              ) : (
                <>
                  <Spinner size={13} /> Uploading ({up} of {parts})
                </>
              )}
            </div>
            <Wave paused={s !== 'recording'} />

            {s === 'finishing' ? (
              <div className="stack center" style={{ alignItems: 'center', marginTop: 24 }}>
                <Spinner size={24} />
                <p className="muted">Uploading the last of the audio…</p>
              </div>
            ) : (
              <div style={{ width: '100%', maxWidth: 520 }}>
                <button className="btn ghost small" style={{ margin: '0 auto', display: 'flex' }} onClick={() => setShowDetails((x) => !x)}>
                  Add details <ChevronDown size={15} style={{ transform: showDetails ? 'rotate(180deg)' : undefined }} />
                </button>
                {showDetails && (
                  <div className="stack card" style={{ marginTop: 10 }}>
                    <div className="field">
                      <label htmlFor="r-title">Title</label>
                      <input id="r-title" className="input" placeholder="Earshot names it for you" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => saveMeta({ title })} />
                    </div>
                    <div className="field">
                      <label htmlFor="r-ctx">What is this?</label>
                      <textarea
                        id="r-ctx"
                        className="textarea"
                        rows={2}
                        placeholder="e.g. Initial consult, Maria Ruiz, rear-end crash on Route 22. Opposing driver: Daniel Kemp."
                        value={context}
                        onChange={(e) => setContext(e.target.value)}
                        onBlur={() => saveMeta({ context })}
                      />
                      <span className="hint">Names and spellings here make the transcript and documents more accurate.</span>
                    </div>
                    <div className="field">
                      <span className="label">Document to write afterwards</span>
                      <button className="btn" style={{ justifyContent: 'space-between' }} onClick={() => setChoosing(true)}>
                        {template === undefined ? 'Use my default' : templateLabel(template, byId)} <ChevronDown size={15} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {live && (
              <div className="rec-controls">
                <div>
                  <button className="round" onClick={() => recorder.mark()} aria-label="Mark this moment">
                    <Flag size={22} />
                    {(rec?.bookmarks.length ?? 0) > 0 && <span className="badge">{rec!.bookmarks.length}</span>}
                  </button>
                  <div className="round-label">Mark</div>
                </div>
                <div>
                  <button className="stop-btn" onClick={() => void stop()} aria-label="Stop and transcribe">
                    <Square size={30} fill="currentColor" />
                  </button>
                  <div className="round-label">Done</div>
                </div>
                <div>
                  <button className="round" onClick={() => (s === 'paused' ? recorder.resume() : recorder.pause())} aria-label={s === 'paused' ? 'Resume' : 'Pause'}>
                    {s === 'paused' ? <Play size={22} fill="currentColor" /> : <Pause size={22} fill="currentColor" />}
                  </button>
                  <div className="round-label">{s === 'paused' ? 'Resume' : 'Pause'}</div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {choosing && (
        <ChooseTemplateSheet
          value={template ?? 'auto'}
          onClose={() => setChoosing(false)}
          onChoose={(id) => {
            setTemplate(id);
            saveMeta({ template: id });
            setChoosing(false);
          }}
        />
      )}
    </div>
  );
}
