/**
 * Starter for every new app: a standard Vite + React + Tailwind v4 project. The same files
 * preview instantly in Atlas (bundled on the fly, npm packages from a CDN) and also build
 * with real Vite after export — no lock-in.
 */
export const TEMPLATE_VERSIONS = {
  react: '19.3.1',
  'react-dom': '19.3.1',
  'lucide-react': '1.85.0',
};

export function reactTemplate(name: string): Record<string, string> {
  const pkg = {
    name: name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'atlas-app',
    private: true,
    version: '0.1.0',
    type: 'module',
    scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
    dependencies: {
      react: `^${TEMPLATE_VERSIONS.react}`,
      'react-dom': `^${TEMPLATE_VERSIONS['react-dom']}`,
      'lucide-react': `^${TEMPLATE_VERSIONS['lucide-react']}`,
    },
    devDependencies: {
      '@tailwindcss/vite': '^4.3.5',
      '@vitejs/plugin-react': '^6.3.0',
      tailwindcss: '^4.3.5',
      typescript: '^5.9.0',
      vite: '^8.4.0',
      '@types/react': '^19.2.0',
      '@types/react-dom': '^19.2.0',
    },
  };
  return {
    'package.json': JSON.stringify(pkg, null, 2) + '\n',
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name.replace(/</g, '')}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    'vite.config.ts': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({ plugins: [react(), tailwindcss()] });
`,
    'tsconfig.json': JSON.stringify(
      { compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true, skipLibCheck: true, noEmit: true, lib: ['ES2022', 'DOM'] }, include: ['src'] },
      null,
      2,
    ) + '\n',
    'src/main.tsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
    'src/index.css': `@import "tailwindcss";

:root {
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
}
`,
    'src/App.tsx': `import { Sparkles } from 'lucide-react';

export default function App() {
  return (
    <main className="min-h-screen grid place-items-center bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white">
      <div className="text-center">
        <Sparkles className="mx-auto mb-4 size-10 text-indigo-300" />
        <h1 className="text-3xl font-semibold tracking-tight">Your app starts here</h1>
        <p className="mt-2 text-slate-400">Describe what you want in the chat and Atlas will build it.</p>
      </div>
    </main>
  );
}
`,
    'src/lib/atlas.ts': ATLAS_SDK,
    'AGENTS.md': `# Project notes for AI builders

- Vite + React 19 + TypeScript + Tailwind CSS v4 (utility classes; \`@import "tailwindcss"\` in src/index.css).
- Add npm packages to package.json "dependencies" — the Atlas preview loads them from a CDN automatically.
- Persist data with \`src/lib/atlas.ts\` (\`db\`), not localStorage. Call AI with \`ai.chat\`.
- Entry: index.html → src/main.tsx → src/App.tsx.
`,
  };
}

/**
 * The in-app SDK: a tiny Base44-style backend for every generated app.
 *  - db: per-app document collections (list/get/create/update/remove), stored on the Atlas server
 *  - ai: call a model through the Atlas server (keys never reach the browser)
 *  - kv: simple key/value
 * In the Atlas preview it talks to the server that hosts it; after export, set VITE_ATLAS_URL
 * and VITE_ATLAS_APP to point at your Atlas server.
 */
export const ATLAS_SDK = `// Atlas app SDK — persistent data and AI for this app.
// Usage:
//   import { db, ai } from './lib/atlas';
//   const todos = db.collection<Todo>('todos');
//   await todos.create({ title: 'Ship it', done: false });
//   const all = await todos.list();            // newest first
//   const open = await todos.list({ where: { done: false } });
//   await todos.update(id, { done: true });
//   await todos.remove(id);
//   const reply = await ai.chat('Summarise: ' + text);

type Runtime = { base: string; token: string };
declare global {
  interface Window { __ATLAS__?: Runtime }
}

function runtime(): Runtime {
  if (typeof window !== 'undefined' && window.__ATLAS__) return window.__ATLAS__;
  const env = (import.meta as any).env ?? {};
  return { base: \`\${env.VITE_ATLAS_URL ?? ''}/api/app-runtime/\${env.VITE_ATLAS_APP ?? ''}\`, token: env.VITE_ATLAS_TOKEN ?? '' };
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const rt = runtime();
  const res = await fetch(rt.base + path, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-atlas-app-token': rt.token, ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(\`Atlas \${res.status}: \${await res.text()}\`);
  return res.json();
}

export type Doc<T> = T & { id: string; created_at: number; updated_at: number };

export const db = {
  collection<T extends Record<string, any>>(name: string) {
    const base = \`/db/\${encodeURIComponent(name)}\`;
    return {
      list: (opts: { where?: Partial<T>; limit?: number } = {}) =>
        call<Doc<T>[]>(\`\${base}?\${new URLSearchParams({ where: JSON.stringify(opts.where ?? {}), limit: String(opts.limit ?? 500) })}\`),
      get: (id: string) => call<Doc<T>>(\`\${base}/\${id}\`),
      create: (data: T) => call<Doc<T>>(base, { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, patch: Partial<T>) => call<Doc<T>>(\`\${base}/\${id}\`, { method: 'PATCH', body: JSON.stringify(patch) }),
      remove: (id: string) => call<{ ok: true }>(\`\${base}/\${id}\`, { method: 'DELETE' }),
    };
  },
};

export const kv = {
  get: <T = unknown>(key: string) => call<{ value: T | null }>(\`/kv/\${encodeURIComponent(key)}\`).then((r) => r.value),
  set: (key: string, value: unknown) => call(\`/kv/\${encodeURIComponent(key)}\`, { method: 'PUT', body: JSON.stringify({ value }) }),
};

export const ai = {
  /** One-shot completion. Returns text. Optionally ask for JSON. */
  chat: (prompt: string, opts: { system?: string; json?: boolean } = {}) =>
    call<{ text: string; data?: any }>('/ai', { method: 'POST', body: JSON.stringify({ prompt, ...opts }) }).then((r) => (opts.json ? r.data : r.text)),
};
`;
