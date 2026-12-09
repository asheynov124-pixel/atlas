export type Provider = "exa" | "courtlistener" | "anthropic" | "resend" | "supabase";
export type ProviderErrorKind = "out_of_credit" | "spend_limit" | "rate_limited" | "auth" | "not_found" | "bad_request" | "http" | "network";

/** A vendor call failed. `kind` drives provider-state banners (§11); the message never contains credentials. */
export class ProviderError extends Error {
  constructor(
    public readonly provider: Provider,
    public readonly kind: ProviderErrorKind,
    message: string,
    public readonly status?: number,
    public readonly retryAfterMs?: number,
  ) {
    super(`${provider}: ${message}`);
    this.name = "ProviderError";
  }
}

export function isOutOfCredit(e: unknown): e is ProviderError {
  return e instanceof ProviderError && (e.kind === "out_of_credit" || e.kind === "spend_limit");
}
