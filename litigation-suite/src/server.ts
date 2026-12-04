// Local service for the Word task pane. It listens on this computer only and reads one matter folder,
// fixed at start-up, so documents never leave the machine.
import { readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { checkDocument, summarize } from "./check.ts";
import { withNumbers } from "./docx.ts";
import { indexMatter } from "./record.ts";
import type { Forum, RecordDoc } from "./types.ts";

const ADDIN = fileURLToPath(new URL("../addin/", import.meta.url));
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".xml": "text/xml", ".png": "image/png" };

export function createHandler(matterDir: string) {
  let record: Promise<RecordDoc[]> | undefined;
  const load = () => (record ??= indexMatter(matterDir));
  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/api/record") {
        if (url.searchParams.has("refresh")) record = undefined;
        return send(200, (await load()).map((d) => ({ label: d.label, title: d.title, kind: d.kind, pages: d.pages.length })));
      }
      if (req.method === "POST" && url.pathname === "/api/check") {
        let raw = "";
        for await (const chunk of req) { raw += chunk; if (raw.length > 20e6) return send(413, { error: "Document too large" }); }
        const body = JSON.parse(raw) as { paragraphs: { text: string; num?: string }[]; forum?: Forum; mode?: "sumf" | "brief" };
        // Trust Word's own list numbers when the pane supplies them; otherwise read leading "12." from the text.
        const paras = withNumbers(body.paragraphs.map((p) => ({ text: p.text }))).map((p, i) => ({ ...p, num: body.paragraphs[i].num || p.num }));
        const findings = checkDocument(paras, await load(), { forum: body.forum === "dnj" ? "dnj" : "nj-state", mode: body.mode === "brief" ? "brief" : "sumf" });
        return send(200, { summary: summarize(findings), findings });
      }
      if (req.method === "GET") {
        const rel = normalize(url.pathname === "/" ? "/taskpane.html" : url.pathname).replace(/^(\.\.[/\\])+/, "");
        const file = join(ADDIN, rel);
        if (!file.startsWith(ADDIN)) return send(403, { error: "Forbidden" });
        const data = await readFile(file).catch(() => undefined);
        if (!data) return send(404, { error: "Not found" });
        res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
        return res.end(data);
      }
      send(404, { error: "Not found" });
    } catch (e) { send(500, { error: (e as Error).message }); }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const matter = process.env.MATTER_DIR ?? process.argv[2];
  if (!matter) { console.error("Usage: MATTER_DIR=<matter folder> npm run serve   (Word needs HTTPS: also set TLS_CERT and TLS_KEY)"); process.exit(2); }
  const port = +(process.env.PORT ?? 3443);
  const handler = createHandler(matter);
  const { TLS_CERT, TLS_KEY } = process.env;
  const server = TLS_CERT && TLS_KEY ? https.createServer({ cert: await readFile(TLS_CERT), key: await readFile(TLS_KEY) }, handler) : http.createServer(handler);
  server.listen(port, "127.0.0.1", () => console.log(`Serving ${matter} on ${TLS_CERT ? "https" : "http"}://localhost:${port}`));
}
