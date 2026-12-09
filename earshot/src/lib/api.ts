// Talking to the Earshot server.
import type { ChatMessage, Doc, Folder, KeyState, Note, NoteSummary, Recommendation, RetentionReport, Settings } from '../../shared/types';
import type { Template } from '../../shared/templates';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data?: any,
  ) {
    super(message);
  }
}

export const SIGNED_OUT = 'earshot:signed-out';

interface Opts {
  method?: string;
  body?: unknown;
  raw?: BodyInit;
  signal?: AbortSignal;
}

export async function api<T = any>(path: string, o: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-earshot': '1' };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(path, {
      method: o.method ?? (o.body !== undefined || o.raw ? 'POST' : 'GET'),
      headers,
      body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
      signal: o.signal,
      credentials: 'same-origin',
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event(SIGNED_OUT));
  if (!res.ok) throw new ApiError(data?.error ?? `The server answered ${res.status}.`, res.status, data);
  return data as T;
}

/** Reads a server-sent event stream; yields each JSON event. */
export async function* events(path: string, o: Opts = {}): AsyncGenerator<any> {
  const headers: Record<string, string> = { 'x-earshot': '1', accept: 'text/event-stream' };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method: o.method ?? (o.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    signal: o.signal,
    credentials: 'same-origin',
  });
  if (!res.ok || !res.body) {
    let msg = `The server answered ${res.status}.`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
      /* ignore */
    }
    throw new ApiError(msg, res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      try {
        yield JSON.parse(line.slice(5));
      } catch {
        /* skip */
      }
    }
  }
}

// ---- typed helpers ----------------------------------------------------------------

export const Api = {
  notes: (p: { q?: string; folder?: string | null; trash?: boolean; starred?: boolean } = {}) => {
    const s = new URLSearchParams();
    if (p.q) s.set('q', p.q);
    if (p.folder) s.set('folder', p.folder);
    if (p.trash) s.set('trash', '1');
    if (p.starred) s.set('starred', '1');
    return api<NoteSummary[]>(`/api/notes?${s}`);
  },
  note: (id: string) => api<Note>(`/api/notes/${id}`),
  patchNote: (id: string, body: Partial<Pick<Note, 'title' | 'context' | 'starred' | 'folderId' | 'speakers' | 'bookmarks' | 'audioHold'>>) =>
    api<Note>(`/api/notes/${id}`, { method: 'PATCH', body }),
  trash: (id: string, forever = false) => api(`/api/notes/${id}${forever ? '?forever=1' : ''}`, { method: 'DELETE' }),
  restore: (id: string) => api<Note>(`/api/notes/${id}/restore`, { method: 'POST' }),
  folders: () => api<Folder[]>('/api/folders'),
  templates: () => api<{ custom: Template[]; favorites: string[] }>('/api/templates'),
  recommend: (id: string) => api<Recommendation[]>(`/api/notes/${id}/recommend`),
  createDoc: (noteId: string, templateId: string, options: Doc['options']) => api<Doc>(`/api/notes/${noteId}/docs`, { body: { templateId, options } }),
  chat: (id: string) => api<ChatMessage[]>(`/api/notes/${id}/chat`),
  settings: () => api<{ settings: Settings; keys: Record<string, KeyState>; resolved: Resolved; cloud: boolean; passcodeResetOn: boolean }>('/api/settings'),
  retention: (days: number) => api<RetentionReport>(`/api/retention?days=${days}`),
  setRetention: (days: number) =>
    api<{ settings: Settings; removed: { count: number; bytes: number }; report: RetentionReport }>('/api/retention', { body: { days } }),
};

export interface Resolved {
  stt: { provider: string | null; model: string | null; error?: string };
  llm: { provider: string | null; model: string | null; error?: string };
}

/** Saves a file from a URL or text without leaving the app. */
export async function download(url: string, fallbackName = 'earshot') {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError('Download failed.', res.status);
  const cd = res.headers.get('content-disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(cd)?.[1] ?? fallbackName;
  saveBlob(await res.blob(), name);
}

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Downloads the recording in 2 MB ranges, so long files never hit a size limit. */
export async function downloadAudio(noteId: string, name: string, onProgress?: (f: number) => void) {
  const parts: Blob[] = [];
  let start = 0;
  let total = Infinity;
  while (start < total) {
    const res = await fetch(`/api/notes/${noteId}/audio`, { headers: { range: `bytes=${start}-` }, credentials: 'same-origin' });
    if (res.status !== 206 && res.status !== 200) throw new ApiError('Download failed.', res.status);
    const blob = await res.blob();
    parts.push(blob);
    if (res.status === 200) break;
    total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] ?? blob.size);
    start += blob.size;
    onProgress?.(Math.min(1, start / total));
  }
  saveBlob(new Blob(parts, { type: 'audio/mpeg' }), name);
}
