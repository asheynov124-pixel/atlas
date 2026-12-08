import { ArrowUp, Copy, Eraser } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, Note } from '../../shared/types';
import { api, Api, events } from '../lib/api';
import { Markdown, plainText } from './Markdown';
import { usePlayer } from './Player';
import { copyText, Spinner, useConfirm, useToast } from './ui';

const LEGAL = ['What did each side agree to?', 'List every date and deadline mentioned', 'Where did the witness contradict themselves?', 'Draft a follow-up email to the client'];
const GENERAL = ['What are the three most important points?', 'What did we agree to do, and by when?', 'What questions were left open?', 'Draft a follow-up email'];

export function AskTab({ note }: { note: Note }) {
  const { seek } = usePlayer();
  const toast = useToast();
  const confirm = useConfirm();
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void Api.chat(note.id)
      .then(setMsgs)
      .catch(() => setMsgs([]));
  }, [note.id]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [msgs?.length, answer]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setText('');
    setBusy(true);
    setMsgs((m) => [...(m ?? []), { id: `u${Date.now()}`, role: 'user', content: question, createdAt: new Date().toISOString() }]);
    setAnswer('');
    let out = '';
    try {
      for await (const ev of events(`/api/notes/${note.id}/chat`, { body: { message: question } })) {
        if (ev.type === 'delta') {
          out += ev.text;
          setAnswer(out);
        } else if (ev.type === 'error') throw new Error(ev.message);
      }
      setMsgs((m) => [...(m ?? []), { id: `a${Date.now()}`, role: 'assistant', content: out, createdAt: new Date().toISOString() }]);
    } catch (err) {
      toast((err as Error).message, true);
      if (out) setMsgs((m) => [...(m ?? []), { id: `a${Date.now()}`, role: 'assistant', content: out, createdAt: new Date().toISOString() }]);
    } finally {
      setAnswer(null);
      setBusy(false);
    }
  };

  const legal = /legal|depo|court|counsel|witness|client|attorney|judge|hearing/i.test(`${note.context} ${note.title} ${note.docs.map((d) => d.templateId).join(' ')}`);
  const suggestions = legal ? LEGAL : GENERAL;

  return (
    <div>
      {msgs === null ? (
        <Spinner />
      ) : (
        <div className="chat">
          {msgs.length === 0 && answer === null && (
            <div>
              <p className="muted" style={{ marginTop: 0 }}>
                Ask anything about this recording. Answers come from the transcript, with links to the moments they rest on.
              </p>
              <div className="suggest">
                {suggestions.map((s) => (
                  <button key={s} className="chip" onClick={() => void ask(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="msg user">
                {m.content}
              </div>
            ) : (
              <div key={m.id} className="msg assistant">
                <Markdown text={m.content} onSeek={(s) => seek(s)} />
                <button
                  className="btn small ghost"
                  style={{ marginTop: 2 }}
                  onClick={async () => {
                    await copyText(plainText(m.content));
                    toast('Copied');
                  }}
                >
                  <Copy size={14} /> Copy
                </button>
              </div>
            ),
          )}
          {answer !== null && (
            <div className="msg assistant">
              {answer ? (
                <Markdown text={answer} onSeek={(s) => seek(s)} streaming />
              ) : (
                <span className="muted row">
                  <Spinner size={15} /> Reading the transcript…
                </span>
              )}
            </div>
          )}
          <div ref={end} />
        </div>
      )}

      <form
        className="composer no-print"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        {msgs && msgs.length > 0 && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear conversation"
            title="Clear conversation"
            onClick={async () => {
              if (!(await confirm('Clear this conversation?', { ok: 'Clear' }))) return;
              await api(`/api/notes/${note.id}/chat`, { method: 'DELETE' });
              setMsgs([]);
            }}
          >
            <Eraser size={18} />
          </button>
        )}
        <textarea
          ref={box}
          rows={1}
          placeholder="Ask about this recording"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void ask(text);
            }
          }}
        />
        <button type="submit" className="play-btn" style={{ width: 40, height: 40, background: text.trim() ? 'var(--brand)' : 'var(--line-2)' }} disabled={!text.trim() || busy} aria-label="Ask">
          {busy ? <Spinner size={17} /> : <ArrowUp size={19} />}
        </button>
      </form>
    </div>
  );
}
