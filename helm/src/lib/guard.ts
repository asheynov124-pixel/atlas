import { requestAuthorized } from "./session";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function localRequest(request: Request): Response | null {
  const host = hostnameOf(request.headers.get("host") ?? "");
  if (!LOCAL_HOSTS.has(host)) {
    return Response.json({ error: "Helm accepts local requests only." }, { status: 403 });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (origin) {
      try {
        const originHost = hostnameOf(new URL(origin).host);
        if (!LOCAL_HOSTS.has(originHost)) {
          return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
        }
      } catch {
        return Response.json({ error: "Cross-origin request blocked." }, { status: 403 });
      }
    }
  }
  if (!requestAuthorized(request)) {
    return Response.json({ error: "Open Helm in this browser, or send HELM_TOKEN." }, { status: 401 });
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
