import { publishedHost } from "./probe";
import { requestAuthorized, requestHasBearer } from "./session";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function localRequest(request: Request): Response | null {
  const hostHeader = (request.headers.get("host") ?? "").trim().toLowerCase();
  const host = hostnameOf(hostHeader);
  if (!publishedHost() && !LOCAL_HOSTS.has(host)) {
    return Response.json({ error: "Helm accepts local requests only." }, { status: 403 });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    const blocked = publishedHost() ? publishedWriteBlocked(request) : localWriteBlocked(request, hostHeader);
    if (blocked) return blocked;
  }
  if (!requestAuthorized(request)) {
    return Response.json({ error: "Open Helm in this browser, or send HELM_TOKEN." }, { status: 401 });
  }
  return null;
}

function localWriteBlocked(request: Request, hostHeader: string): Response | null {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() !== hostHeader) {
        return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
      }
    } catch {
      return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
    }
    return null;
  }
  if (!requestHasBearer(request)) {
    return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
  }
  return null;
}

function publishedWriteBlocked(request: Request): Response | null {
  if (requestHasBearer(request)) return null;
  // Published hosting rewrites Host to the provider address, so Origin cannot be compared with it.
  const site = (request.headers.get("sec-fetch-site") ?? "").trim().toLowerCase();
  if (site === "same-origin" || site === "none") return null;
  if (site !== "") {
    return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
  }
  return null;
}

function hostnameOf(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end >= 0 ? trimmed.slice(0, end + 1) : trimmed;
  }
  return trimmed.split(":")[0] ?? "";
}
