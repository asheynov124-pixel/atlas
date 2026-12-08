import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/jetbrains-mono';
import './styles/app.css';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ConfirmProvider, Spinner, ToastProvider } from './components/ui';
import { api, SIGNED_OUT } from './lib/api';
import { applyTheme } from './lib/theme';
import Home from './pages/Home';
import Lock from './pages/Lock';
import NotePage from './pages/Note';
import Record from './pages/Record';
import SettingsPage from './pages/Settings';
import Templates from './pages/Templates';

applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());

interface Status {
  signedIn: boolean;
  needsSetup: boolean;
  error?: string;
}

function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState('');
  const check = useCallback(async () => {
    try {
      setStatus(await api<Status>('/api/auth/status'));
      setFailed('');
    } catch (err) {
      setFailed((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void check();
    const out = () => setStatus((s) => (s ? { ...s, signedIn: false } : s));
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, [check]);

  if (failed && !status) {
    return (
      <div className="lock">
        <div className="lock-card stack">
          <p className="muted">{failed}</p>
          <button className="btn" onClick={() => void check()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!status) {
    return (
      <div className="lock">
        <Spinner size={26} />
      </div>
    );
  }
  if (!status.signedIn) return <Lock setup={status.needsSetup} problem={status.error} onDone={() => void check()} />;
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/record" element={<Record />} />
      <Route path="/n/:id" element={<NotePage />} />
      <Route path="/templates" element={<Templates />} />
      <Route path="/settings" element={<SettingsPage onSignedOut={() => void check()} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
