import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Lock, RefreshCw, Send } from 'lucide-react';
import type { ShareView } from '../../server/builder/shares';
import { api, timeAgo } from '../lib/api';
import { Badge, Button, Input, Select, Spinner, Toggle, cx, toast } from './ui';

const DAY = 864e5;
/** So the guest's page names the same last day as yours does. */
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const LENGTHS = [
  { id: '1', label: '1 day' },
  { id: '7', label: '1 week' },
  { id: '30', label: '1 month' },
  { id: '90', label: '3 months' },
  { id: 'date', label: 'Until a date…' },
];
const dayWords = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
/** The end of that day where you are. */
const endOf = (date: string) => new Date(`${date}T23:59:59`).getTime();
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Private links to one app: who has one, until when, and a form for a new one. */
export function ShareApp({ projectId, appName, isPublic }: { projectId: string; appName: string; isPublic: boolean }) {
  const base = `/projects/${projectId}/shares`;
  const [shares, setShares] = useState<ShareView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [length, setLength] = useState('30');
  const [date, setDate] = useState(inDays(30));
  const [pass, setPass] = useState('');
  const [ownData, setOwnData] = useState(true);
  const [ai, setAi] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () =>
    api.get<{ shares: ShareView[]; suggested: string }>(base).then(
      (r) => {
        setShares(r.shares);
        // Never over a passcode being typed: the list also reloads when another link changes.
        setPass((p) => p || r.suggested);
        setFailed(false);
      },
      () => setFailed(true),
    );
  useEffect(() => void load(), [base]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const s = await api.post<ShareView>(base, { name, passcode: pass, ownData, ai, tz: ZONE, endsAt: length === 'date' ? endOf(date) : Date.now() + Number(length) * DAY });
      setFresh(s.id);
      setAdding(false);
      setName('');
      setPass('');
      await load();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (failed)
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-mute">
        Your private links couldn’t be loaded.
        <Button size="sm" onClick={load}>
          Try again
        </Button>
      </div>
    );
  if (!shares) return <Spinner />;
  const form = adding || !shares.length;
  return (
    <section>
      <h3 className="mb-1 flex items-center gap-2 font-medium">
        <Lock className="size-4" aria-hidden /> Share privately
      </h3>
      <p className="mb-3 text-mute">Each person gets their own link and passcode, and it stops working on the day you choose.</p>
      {isPublic && <p className="mb-3 text-warn">This app is also public, so anyone with its public address can open it without a passcode. Unpublish it below to keep it private.</p>}

      {shares.length > 0 && (
        <ul className="mb-3 divide-y divide-line border-y border-line">
          {shares.map((s) => (
            <Row key={s.id} share={s} appName={appName} base={base} fresh={s.id === fresh} onChange={load} />
          ))}
        </ul>
      )}

      {form ? (
        <form onSubmit={create} className="space-y-3">
          <label className="block">
            <span className="mb-1 block font-medium">Who is it for?</span>
            <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} placeholder="Mom" maxLength={60} required />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-medium">Works for</span>
              <Select className="h-11 w-full" value={length} onChange={(e) => setLength(e.target.value)}>
                {LENGTHS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </label>
            {length === 'date' && (
              <label className="block">
                <span className="mb-1 block font-medium">Last day</span>
                <Input className="h-11" type="date" value={date} min={inDays(0)} max={inDays(365)} onChange={(e) => setDate(e.target.value)} required />
              </label>
            )}
            <div>
              <label className="mb-1 block font-medium" htmlFor="share-pass">
                Passcode
              </label>
              <div className="flex gap-2">
                <Input id="share-pass" className="h-11" value={pass} onChange={(e) => setPass(e.target.value)} minLength={6} maxLength={100} required autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                <Button type="button" className="h-11 shrink-0" aria-label="Suggest another passcode" onClick={() => api.get(base).then((r) => setPass(r.suggested), () => {})}>
                  <RefreshCw className="size-4" />
                </Button>
              </div>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 font-medium">What will they see?</legend>
            <Choice checked={ownData} onChange={() => setOwnData(true)} title="Their own empty copy" text="They never see what you have put in the app." />
            <Choice checked={!ownData} onChange={() => setOwnData(false)} title="The same information as you" text="Anything either of you adds, changes or deletes shows up for both. Good for a shared list." />
          </fieldset>
          <div>
            <Toggle checked={ai} onChange={setAi} label="They can use the app’s AI" />
            <p className="mt-1 text-mute">{ai ? 'Up to 20 requests a day. You pay for them, from your monthly limit.' : 'Off, so this link can’t spend your money. Parts of the app that need AI won’t work for them.'}</p>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" variant="primary" size="lg" loading={busy} className="max-sm:w-full">
              Make the link
            </Button>
            {shares.length > 0 && (
              <Button type="button" variant="ghost" size="lg" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : (
        <Button size="lg" className="max-sm:w-full" onClick={() => setAdding(true)}>
          Share with someone else
        </Button>
      )}
    </section>
  );
}

function Choice({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) {
  return (
    <label className={cx('flex cursor-pointer gap-3 rounded-xl border p-3 transition', checked ? 'border-accent bg-accent/10' : 'border-line hover:border-faint')}>
      <input type="radio" name="share-data" checked={checked} onChange={onChange} className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]" />
      <span>
        <span className="block font-medium">{title}</span>
        <span className="block text-mute">{text}</span>
      </span>
    </label>
  );
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done, 'good');
  } catch {
    toast('Copying didn’t work. Press and hold the text to copy it.', 'bad');
  }
}

function Row({ share: s, appName, base, fresh, onChange }: { share: ShareView; appName: string; base: string; fresh: boolean; onChange: () => Promise<unknown> }) {
  const [open, setOpen] = useState(fresh);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = `${location.origin}${s.path}`;
  const on = s.state === 'on';
  const change = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast(done, 'good');
      await onChange();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const month = Date.now() + 30 * DAY;
  const send = async () => {
    const text = `Here’s ${appName}: ${url}\nPasscode: ${s.passcode}\nIt works until ${dayWords(s.endsAt)}.`;
    if (!navigator.share) return copy(text, 'Copied. Paste it into a message.');
    try {
      await navigator.share({ text });
    } catch (e) {
      // Closing the share sheet isn't a problem.
      if ((e as Error).name !== 'AbortError') await copy(text, 'Copied. Paste it into a message.');
    }
  };
  return (
    <li className="py-1">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-12 w-full items-center gap-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{s.name}</span>
          <span className="block text-mute">
            {on ? `Until ${dayWords(s.endsAt)}` : s.state === 'off' ? 'Turned off' : `Ended ${dayWords(s.endsAt)}`} · {s.lastOpenedAt ? `last opened ${timeAgo(s.lastOpenedAt)}` : 'not opened yet'}
          </span>
        </span>
        <Badge tone={on ? 'good' : 'default'}>{on ? 'On' : s.state === 'off' ? 'Off' : 'Ended'}</Badge>
      </button>
      {open && (
        <div className="space-y-3 pb-3">
          {on && (
            <>
              <dl className="space-y-2">
                {[
                  { k: 'Link', v: url, done: 'Link copied' },
                  { k: 'Passcode', v: s.passcode, done: 'Passcode copied' },
                ].map((x) => (
                  <div key={x.k} className="flex items-center gap-2 rounded-xl border border-line bg-panel2 py-1 pl-3 pr-1">
                    <div className="min-w-0 flex-1">
                      <dt className="text-xs text-mute">{x.k}</dt>
                      <dd className="select-all truncate">{x.v || 'Can’t be shown. Make a new one.'}</dd>
                    </div>
                    <Button variant="ghost" className="h-11 w-11 shrink-0 px-0" aria-label={`Copy the ${x.k.toLowerCase()}`} onClick={() => copy(x.v, x.done)}>
                      <Copy className="size-4" />
                    </Button>
                  </div>
                ))}
              </dl>
              <p className="flex items-start gap-2 text-mute">
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                {s.ownData ? 'They have their own copy and never see your information.' : 'They see and change the same information as you.'} {s.ai ? 'They can use the app’s AI, up to 20 times a day.' : 'They can’t use the app’s AI.'}
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {on && (
              <Button variant="primary" size="lg" icon={<Send className="size-4" />} onClick={send} className="max-sm:w-full">
                Send link and passcode
              </Button>
            )}
            {on ? (
              <>
                <Button size="lg" disabled={busy} onClick={() => change(() => api.patch(`${base}/${s.id}`, { passcode: '' }), 'New passcode made. The old one no longer works.')}>
                  New passcode
                </Button>
                <Button size="lg" disabled={busy} onClick={() => change(() => api.patch(`${base}/${s.id}`, { on: false }), 'Turned off. Nobody can open this link now.')}>
                  Turn off
                </Button>
              </>
            ) : (
              <Button size="lg" disabled={busy} onClick={() => change(() => api.patch(`${base}/${s.id}`, { on: true, tz: ZONE, endsAt: Math.max(s.endsAt, month) }), 'Turned back on')}>
                Turn on again until {dayWords(Math.max(s.endsAt, month))}
              </Button>
            )}
            <Button size="lg" variant={sure ? 'danger' : 'ghost'} disabled={busy} onClick={() => (sure ? change(() => api.del(`${base}/${s.id}`), 'Deleted') : setSure(true))}>
              {!sure ? 'Delete' : s.ownData ? 'Delete the link and their copy for good' : 'Delete the link for good'}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
