import { useState, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import type { MailStatus, Provider } from '../../../server/mail/types';
import { api } from '../../lib/api';
import { Button, Field, Input, cx } from '../ui';

const HOW: Record<Provider, { label: string; link: string; site: string; steps: string[]; does: string }> = {
  icloud: {
    label: 'iCloud',
    link: 'https://account.apple.com/account/manage',
    site: 'account.apple.com',
    steps: ['Sign in, then tap App-Specific Passwords.', 'Tap Generate, and name it Atlas.', 'Copy the password it shows you and paste it below.'],
    does: 'Covers your iCloud email and calendar.',
  },
  gmail: {
    label: 'Gmail',
    link: 'https://myaccount.google.com/apppasswords',
    site: 'myaccount.google.com',
    steps: ['Turn on 2-Step Verification if you haven’t.', 'Type Atlas as the name, then tap Create.', 'Copy the password it shows you and paste it below.'],
    does: 'Covers email only. Google doesn’t open its calendar this way, so dates are saved as a file you can open.',
  },
};

export function Connect({ onDone }: { onDone: (s: MailStatus) => void }) {
  const [provider, setProvider] = useState<Provider>('icloud');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const how = HOW[provider];
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await api.put<MailStatus>('/mail/account', { provider, email, name, password }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="max-w-xl space-y-5">
      <p className="text-[15px]">Atlas can draft your replies and pull dates out of your emails. It never sends anything until you have read it and tapped Send.</p>
      <div role="group" aria-label="Your email company" className="flex gap-2">
        {(Object.keys(HOW) as Provider[]).map((p) => (
          <button key={p} type="button" aria-pressed={p === provider} onClick={() => setProvider(p)} className={cx('min-h-11 rounded-xl border px-5 text-[15px]', p === provider ? 'border-accent/50 bg-accent/10 font-medium' : 'border-line text-mute hover:text-ink')}>
            {HOW[p].label}
          </button>
        ))}
      </div>
      <p className="text-sm text-mute">{how.does}</p>
      <div>
        <h2 className="font-medium">Get an app password</h2>
        <p className="mt-1 text-sm text-mute">It is a separate password just for Atlas. You can cancel it there at any time, and your main one stays private.</p>
        <a href={how.link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent">
          Open {how.site} <ExternalLink className="size-4" />
        </a>
        <ol className="list-decimal space-y-1 pl-5 text-[15px]">
          {how.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </div>
      <Field label="Your email address">
        <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 text-base" />
      </Field>
      <Field label="Your name, as you sign emails">
        <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base" />
      </Field>
      <Field label="App password">
        <Input type="password" required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!email.trim() || !password.trim()}>
        Connect
      </Button>
      <p className="text-sm text-mute">The password is stored encrypted. When you ask for a draft or for dates, that email goes to your AI company, so leave out a work address that holds client emails unless your firm allows it.</p>
    </form>
  );
}
