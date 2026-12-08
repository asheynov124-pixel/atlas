import { useState } from 'react';
import { Spinner } from '../components/ui';
import { api } from '../lib/api';

export default function Lock({ setup, problem, onDone }: { setup: boolean; problem?: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState(problem ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (setup && code !== again) return setError('The two passcodes do not match.');
    setBusy(true);
    try {
      await api(setup ? '/api/auth/setup' : '/api/auth/login', { body: { passcode: code } });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="lock">
      <form className="lock-card stack" onSubmit={submit}>
        <img className="logo" src="/icon.svg" alt="" />
        <div>
          <h1>Earshot</h1>
          <p className="muted" style={{ margin: 0 }}>
            {setup ? 'Choose a passcode. You will use it to open Earshot on any device.' : 'Record anything. Get the document you need.'}
          </p>
        </div>
        <input className="input center" type="password" autoComplete={setup ? 'new-password' : 'current-password'} placeholder="Passcode" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        {setup && <input className="input center" type="password" autoComplete="new-password" placeholder="Passcode again" value={again} onChange={(e) => setAgain(e.target.value)} />}
        {error && <p style={{ color: 'var(--bad)', margin: 0 }} className="small">{error}</p>}
        <button className="btn primary block" style={{ minHeight: 48 }} disabled={busy || code.length < 4 || Boolean(problem)}>
          {busy ? <Spinner size={18} /> : setup ? 'Set passcode' : 'Open'}
        </button>
      </form>
    </div>
  );
}
