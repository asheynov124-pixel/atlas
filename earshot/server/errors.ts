// Turns a provider's HTTP error into one sentence a person can act on.

export class ProviderError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

/** Thrown when a long job is still running at the provider; the pipeline resumes it later. */
export class StillWorking extends Error {
  constructor() {
    super('Still transcribing.');
  }
}

function detail(body: string): string {
  try {
    const j = JSON.parse(body);
    const m =
      j?.error?.message ??
      j?.error?.detail ??
      (typeof j?.error === 'string' ? j.error : undefined) ??
      j?.message ??
      j?.detail?.message ??
      (typeof j?.detail === 'string' ? j.detail : undefined) ??
      j?.err_msg;
    if (m) return String(m);
  } catch {
    /* not JSON */
  }
  return body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function providerError(name: string, status: number, body: string, model?: string): ProviderError {
  const said = detail(body).slice(0, 280);
  const low = said.toLowerCase();
  if (name.includes('Gateway') && (status === 402 || status === 403 || /billing|credit card|payment|free tier|top.?up/.test(low))) {
    return new ProviderError(
      'Vercel AI Gateway needs billing turned on before it will run (Vercel dashboard, AI Gateway). Or add a key for another service in Settings.',
      status,
    );
  }
  if (status === 401 || (status === 403 && /key|auth|token|permission|unauthori/.test(low))) {
    return new ProviderError(`${name} did not accept the API key. Check it in Settings.`, status);
  }
  if (status === 402 || /insufficient|quota|credit|balance/.test(low)) {
    return new ProviderError(`${name} says the account is out of credit. Top it up or use another service.`, status);
  }
  if (status === 404 || /model.*(not found|does not exist|not supported|unknown)|no such model/.test(low)) {
    return new ProviderError(`${name} does not offer the model "${model ?? '?'}". Pick another one in Settings.`, status);
  }
  if (status === 413) return new ProviderError(`The audio is too large for ${name}.`, status);
  if (status === 429) return new ProviderError(`${name} is busy or rate-limiting this key. Wait a minute and try again.`, status);
  if (status >= 500) return new ProviderError(`${name} had a problem on its side (${status}). Try again in a moment.`, status);
  return new ProviderError(`${name}: ${said || `error ${status}`}`, status);
}

/** fetch with a timeout and friendly errors. */
export async function call(name: string, url: string, init: RequestInit & { timeoutMs?: number; model?: string }): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(init.timeoutMs ?? 280_000) });
  } catch (err) {
    const e = err as Error;
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new ProviderError(`${name} took too long to answer.`);
    throw new ProviderError(`Could not reach ${name} (${e.message}).`);
  }
  if (!res.ok) throw providerError(name, res.status, await res.text().catch(() => ''), init.model);
  return res;
}
