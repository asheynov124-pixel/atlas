// A tiny router on web-standard Request/Response, so the same code runs as a
// Vercel function and under the local Node server.

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Ctx {
  req: Request;
  url: URL;
  params: Record<string, string>;
  body<T = any>(): Promise<T>;
}

type Handler = (ctx: Ctx) => Promise<Response> | Response;
interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
  open: boolean;
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export class Router {
  private routes: Route[] = [];

  /** `open` routes skip the sign-in check. */
  on(method: string, path: string, handler: Handler, open = false) {
    const keys: string[] = [];
    const re = new RegExp(
      '^' +
        path.replace(/:(\w+)/g, (_, k: string) => {
          keys.push(k);
          return '([^/]+)';
        }) +
        '/?$',
    );
    this.routes.push({ method, re, keys, handler, open });
    return this;
  }

  match(method: string, pathname: string) {
    for (const r of this.routes) {
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) continue;
      const m = r.re.exec(pathname);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { route: r, params };
    }
    return null;
  }
}

export function makeCtx(req: Request, params: Record<string, string>): Ctx {
  return {
    req,
    url: new URL(req.url),
    params,
    async body() {
      try {
        return await req.json();
      } catch {
        throw new HttpError(400, 'That request was not valid JSON.');
      }
    },
  };
}

/** Server-sent events from an async generator of objects. Keeps going if the client leaves. */
export function sse(run: (send: (event: unknown) => void) => Promise<void>, keepAlive?: (p: Promise<void>) => void): Response {
  const enc = new TextEncoder();
  let open = true;
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c;
    },
    cancel() {
      open = false;
    },
  });
  const send = (event: unknown) => {
    if (!open) return;
    try {
      ctrl.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`));
    } catch {
      open = false;
    }
  };
  const job = run(send)
    .catch((err) => send({ type: 'error', message: err instanceof Error ? err.message : String(err) }))
    .finally(() => {
      if (open) {
        open = false;
        try {
          ctrl.close();
        } catch {
          /* already closed */
        }
      }
    });
  keepAlive?.(job);
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
