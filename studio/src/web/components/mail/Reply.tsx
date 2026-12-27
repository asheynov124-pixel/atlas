import { useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { UNSURE, type MailMessage, type MailStatus, type Outgoing, type SendResponse } from '../../../server/mail/types';
import { api } from '../../lib/api';
import { spendChanged } from '../../lib/store';
import { Button, Field, Input, Modal, Textarea, toast } from '../ui';
import { gaps, newKey, refusedNote, replySubject, zone } from './words';

/** Write a reply, with or without the AI. Sending takes two steps: read it over, then tap Send now. */
export function Reply({ mail: m, status, onSent }: { mail: MailMessage; status: MailStatus; onSent: (note?: string) => void }) {
  const [out, setOut] = useState<Outgoing>({ replyId: m.id, to: m.replyTo, cc: '', subject: replySubject(m.subject), text: '' });
  const [wish, setWish] = useState('');
  const [busy, setBusy] = useState<'draft' | 'save' | 'send' | null>(null);
  const [checking, setChecking] = useState(false);
  // One number for each email written. A second tap, or a retry after a dropped connection, can't send it again.
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState('');
  const set = (p: Partial<Outgoing>) => {
    setOut({ ...out, ...p });
  };
  const run = async (what: 'draft' | 'save' | 'send', f: () => Promise<void>) => {
    setBusy(what);
    setError('');
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const draft = () =>
    run('draft', async () => {
      if (out.text.trim() && !confirm('Replace what you have written with a new draft?')) return;
      const r = await api.post<{ text: string }>(`/mail/messages/${m.id}/draft`, { wish, tz: zone() });
      set({ text: r.text });
      spendChanged();
    });
  const left = gaps(out.text);
  const ready = out.text.trim() && out.to.trim();
  return (
    <section aria-label="Your reply" className="space-y-4">
      <Field label="What do you want to say? (optional)">
        <Input value={wish} onChange={(e) => setWish(e.target.value)} placeholder="Yes, but after 2 pm" className="h-11 text-base" />
      </Field>
      <div>
        <Button size="lg" variant={out.text ? 'outline' : 'primary'} icon={<Sparkles className="size-4" />} loading={busy === 'draft'} disabled={!!busy} onClick={draft}>
          {out.text ? 'Draft it again' : 'Draft it for me'}
        </Button>
        <p className="mt-1.5 text-sm text-mute">This sends the email above to {status.ai}. Or write it yourself below.</p>
      </div>
      <Field label="To">
        <Input value={out.to} onChange={(e) => set({ to: e.target.value })} className="h-11 text-base" />
      </Field>
      <Field label="Cc">
        <Input value={out.cc} onChange={(e) => set({ cc: e.target.value })} className="h-11 text-base" />
      </Field>
      <Field label="Subject">
        <Input value={out.subject} onChange={(e) => set({ subject: e.target.value })} className="h-11 text-base" />
      </Field>
      <Field label="Reply">
        <Textarea rows={10} value={out.text} onChange={(e) => set({ text: e.target.value })} className="text-base leading-relaxed" />
      </Field>
      {left.length > 0 && <p className="text-sm text-warn">Fill in before you send: {left.join(', ')}</p>}
      {error && !checking && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="lg" disabled={!ready || !!busy} onClick={() => (error !== UNSURE && setError(''), setChecking(true))}>
          Check and send
        </Button>
        <Button
          size="lg"
          loading={busy === 'save'}
          disabled={!out.text.trim() || !!busy}
          onClick={() =>
            run('save', async () => {
              await api.post('/mail/drafts', out);
              toast('Saved to your Drafts folder', 'good');
            })
          }
        >
          Save to Drafts
        </Button>
      </div>
      <Modal open={checking} onClose={() => busy !== 'send' && setChecking(false)} title="Send this email?">
        <div className="space-y-3 text-[15px]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {[['From', status.account!.email], ['To', out.to], ['Cc', out.cc], ['Subject', out.subject]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-mute">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="max-h-[45vh] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-line p-3">{out.text}</div>
          {left.length > 0 && <p className="text-sm text-warn">There are still gaps to fill in: {left.join(', ')}</p>}
          {error && (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          )}
          {error === UNSURE && (
            <Button size="lg" onClick={() => (setKey(newKey()), setError(''))}>
              I looked, and it isn’t in Sent
            </Button>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="lg"
              icon={<Send className="size-4" />}
              loading={busy === 'send'}
              disabled={error === UNSURE}
              onClick={() =>
                run('send', async () => {
                  const r = await api.post<SendResponse>('/mail/send', { ...out, key, confirmed: true });
                  if (!r.refused.length) toast(r.filed ? 'Sent' : 'Sent, but a copy couldn’t be put in your Sent folder', 'good');
                  setKey(newKey());
                  setChecking(false);
                  onSent(r.refused.length ? refusedNote(r.refused) : undefined);
                })
              }
            >
              Send now
            </Button>
            <Button size="lg" disabled={busy === 'send'} onClick={() => setChecking(false)}>
              Keep editing
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
