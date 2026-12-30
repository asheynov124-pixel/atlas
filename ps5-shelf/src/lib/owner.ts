import { requireIdentity } from "../../cursor/identity";

export async function requireOwner(request: Request): Promise<string | Response> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return identity.stage === "preview" ? `preview:${identity.sub}` : identity.sub;
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

export async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
  try {
    const body = (await request.json()) as unknown;
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Send a JSON object." }, 400);
    }
    return body as Record<string, unknown>;
  } catch {
    return json({ error: "Send a JSON object." }, 400);
  }
}
