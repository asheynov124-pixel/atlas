import { useState } from 'react';
import { api } from '../lib/api';
import { Button, Input } from '../components/ui';
import { Logo } from '../components/Layout';

export default function Login({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (setup && pass !== confirm) return setErr('Passcodes don’t match.');
    setBusy(true);
    try {
      await api.post(setup ? '/auth/setup' : '/auth/login', { passcode: pass });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-full place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-line bg-panel p-7 shadow-2xl">
        <Logo className="mb-5 size-10" />
        <h1 className="text-lg font-semibold">{setup ? 'Welcome to Atlas Studio' : 'Sign in'}</h1>
        <p className="mt-1 text-sm text-mute">
          {setup
            ? 'Choose a passcode. It protects this server — including your API keys — when it’s reachable from the internet.'
            : 'Enter your passcode.'}
        </p>
        <div className="mt-5 space-y-3">
          <Input type="password" autoFocus placeholder="Passcode (8+ characters)" value={pass} onChange={(e) => setPass(e.target.value)} />
          {setup && <Input type="password" placeholder="Confirm passcode" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
          {err && <div className="text-sm text-bad">{err}</div>}
          <Button variant="primary" className="w-full" loading={busy} type="submit">
            {setup ? 'Set passcode & continue' : 'Sign in'}
          </Button>
        </div>
      </form>
    </div>
  );
}
