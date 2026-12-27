/**
 * Tiny API client. Every request carries `x-atlas: 1` (the server's CSRF guard) and the
 * session cookie. A 401 from Atlas's own sign-in check bounces to the login screen.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown, opts: { raw?: boolean } = {}): Promise<T> {
  const res = await fetch(url.startsWith('/api') ? url : `/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: {
      'x-atlas': '1',
      ...(body !== undefined && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  if (res.status === 401 && res.headers.get('x-atlas-signed-out')) {
    window.dispatchEvent(new CustomEvent('atlas:unauthorized'));
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = j.error ?? msg;
    } catch {
      /* not json */
    }
    throw new ApiError(msg, res.status);
  }
  if (opts.raw) return res as unknown as T;
  const ct = res.headers.get('content-type') ?? '';
  return (ct.includes('json') ? res.json() : res.text()) as Promise<T>;
}

export const api = {
  get: <T = any>(url: string) => request<T>('GET', url),
  post: <T = any>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T = any>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T = any>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  del: <T = any>(url: string) => request<T>('DELETE', url),
  raw: (method: string, url: string, body?: unknown) => request<Response>(method, url, body, { raw: true }),
};

/** Trigger a browser download for an API endpoint that returns a file. */
export async function download(url: string, fallbackName = 'download', method = 'GET', body?: unknown) {
  const res = await api.raw(method, url, body);
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const name = decodeURIComponent(cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/)?.[1] ?? fallbackName);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function timeAgo(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function money(n: number | null | undefined) {
  if (n == null) return '—';
  if (n === 0) return '$0';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

/** "75", "$1,000" or "99.50" as a number above 0, or null. */
export function readDollars(s: string): number | null {
  const t = s.replace(/[\s,$]/g, '');
  const n = /^\d*\.?\d+$|^\d+\.$/.test(t) ? Math.round(Number(t) * 100) / 100 : 0;
  return n > 0 && n <= 100_000 ? n : null;
}

/** A round amount without cents: $50, $49.50. */
export function dollars(n: number) {
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}
