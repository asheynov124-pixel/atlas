import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './styles.css';
import { api } from './lib/api';
import { Layout } from './components/Layout';
import { Spinner, Toaster } from './components/ui';
import Login from './pages/Login';

const Home = lazy(() => import('./pages/Home'));
const Made = lazy(() => import('./pages/Made'));
const Mail = lazy(() => import('./pages/Mail'));
const Settings = lazy(() => import('./pages/Settings'));
const BuildList = lazy(() => import('./pages/BuildList'));
const Builder = lazy(() => import('./pages/Builder'));
const Research = lazy(() => import('./pages/Research'));
const Documents = lazy(() => import('./pages/Documents'));
const DocumentEditor = lazy(() => import('./pages/DocumentEditor'));
const Agents = lazy(() => import('./pages/Agents'));
const AgentEditor = lazy(() => import('./pages/AgentEditor'));
const Lab = lazy(() => import('./pages/Lab'));
const Marketplace = lazy(() => import('./pages/Marketplace'));
const Arcade = lazy(() => import('./pages/Arcade'));
const Factory = lazy(() => import('./pages/Factory'));
const FactoryJob = lazy(() => import('./pages/FactoryJob'));
const Duel = lazy(() => import('./pages/Duel'));
const House = lazy(() => import('./pages/House'));
const HouseJob = lazy(() => import('./pages/HouseJob'));
const Trade = lazy(() => import('./pages/Trade'));
const TradeJob = lazy(() => import('./pages/TradeJob'));

function Loading() {
  return (
    <div className="grid h-full place-items-center">
      <Spinner />
    </div>
  );
}

function App() {
  const [auth, setAuth] = useState<{ authed: boolean; passcodeSet: boolean } | null>(null);
  const check = () =>
    api
      .get('/auth/status')
      .then(setAuth)
      .catch(() => setAuth({ authed: false, passcodeSet: true }));
  useEffect(() => {
    check();
    const h = () => setAuth((a) => (a ? { ...a, authed: false } : a));
    window.addEventListener('atlas:unauthorized', h);
    return () => window.removeEventListener('atlas:unauthorized', h);
  }, []);
  useEffect(() => {
    try {
      if (localStorage.getItem('atlas-theme') === 'light') document.documentElement.classList.add('light');
    } catch {
      /* ignore */
    }
  }, []);

  if (!auth) return <Loading />;
  if (!auth.authed) return <Login setup={!auth.passcodeSet} onDone={check} />;

  const page = (el: React.ReactNode, full = false) => (
    <Layout full={full}>
      <Suspense fallback={<Loading />}>{el}</Suspense>
    </Layout>
  );
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={page(<Home />)} />
        <Route path="/made" element={page(<Made />)} />
        <Route path="/mail" element={page(<Mail />)} />
        <Route path="/build" element={page(<BuildList />)} />
        <Route path="/build/:id" element={page(<Builder />, true)} />
        <Route path="/research" element={page(<Research />, true)} />
        <Route path="/research/:id" element={page(<Research />, true)} />
        <Route path="/docs" element={page(<Documents />)} />
        <Route path="/docs/:id" element={page(<DocumentEditor />, true)} />
        <Route path="/agents" element={page(<Agents />)} />
        <Route path="/agents/:id" element={page(<AgentEditor />, true)} />
        <Route path="/lab" element={page(<Lab />)} />
        <Route path="/lab/:id" element={page(<Lab />)} />
        <Route path="/market" element={page(<Marketplace />)} />
        <Route path="/arcade" element={page(<Arcade room="spin" />, true)} />
        <Route path="/arcade/race" element={page(<Arcade room="garage" />, true)} />
        <Route path="/arcade/race/:id" element={page(<Arcade room="race" />, true)} />
        <Route path="/arcade/practice" element={page(<Arcade room="practice" />, true)} />
        <Route path="/arcade/shelf" element={page(<Arcade room="shelf" />, true)} />
        <Route path="/factory" element={page(<Factory />)} />
        <Route path="/factory/:id" element={page(<FactoryJob />)} />
        <Route path="/duel" element={page(<Duel />)} />
        <Route path="/house" element={page(<House />)} />
        <Route path="/house/:id" element={page(<HouseJob />)} />
        <Route path="/trade" element={page(<Trade />)} />
        <Route path="/trade/:id" element={page(<TradeJob />)} />
        <Route path="/settings" element={page(<Settings />)} />
        <Route path="*" element={page(<div className="text-mute">Not found.</div>)} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
