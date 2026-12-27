// Local service for the Word task pane. It listens on this computer only and reads one matter folder,
// fixed at start-up, so documents never leave the machine.
import { agencyAppealTimeline, checkAppellateBrief } from "./appeal.ts";
import { indexTranscript } from "./depo.ts";
import { spotLimineIssues } from "./limine.ts";
import { readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { checkForm, collectAuthorities, findAuthorities, tableOfAuthorities } from "./authorities.ts";
import { checkBrief } from "./brief.ts";
import { checkDocument, summarize } from "./check.ts";
import { checkAuthority, checkQuotes, citatorReport, liveSource, type AuthoritySource } from "./citator.ts";
import { libraryDir, libraryMeta, librarySource, type LibrarySource } from "./library.ts";
import { citeFor } from "./search.ts";
import { VOICE_NOTE } from "./voice.ts";
import { compareWithModel } from "./compare.ts";
import { searchTranscript } from "./depo.ts";
import { withNumbers } from "./docx.ts";
import { squash, type ModelProvider } from "./model.ts";
import { addHighlights, loadPdf, locate, readMarks, textBoxes } from "./pdfwork.ts";
import { indexMatter, unreadNote } from "./record.ts";
import { chronology } from "./trial.ts";
import type { Finding, Forum, RecordDoc } from "./types.ts";
import { asBlocks, fromDocx, listDrafts, openDraft, saveDraftFile, savePdf, DRAFTS, type Printer } from "./write.ts";
import { audit, tokenVerifier, type FirmUser } from "./auth.ts";

export interface ServerOptions { model?: ModelProvider; source?: AuthoritySource; /** Prints HTML to PDF; the app supplies it. */ print?: Printer; /** When set, every /api call must carry a token from the firm's tenant, and is written to the matter's audit log. */ verify?: (token: string) => Promise<FirmUser> }

// The packaged app keeps the pane and workspace pages elsewhere and says where.
const ADDIN = process.env.LS_ADDIN_DIR ? join(process.env.LS_ADDIN_DIR, "/") : fileURLToPath(new URL("../addin/", import.meta.url));
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".xml": "text/xml", ".png": "image/png" };

export function createHandler(matterDir: string, opts: ServerOptions = {}) {
  let record: Promise<RecordDoc[]> | undefined;
  const load = () => (record ??= indexMatter(matterDir));
  const find = async (label: string | null) => (await load()).find((d) => d.label === (label ?? "").toUpperCase());
  // Marks are written to a working copy in marked/ so the original exhibit is never altered.
  const marked = (d: RecordDoc) => join(matterDir, "marked", basename(d.file));
  const working = async (d: RecordDoc) => loadPdf(marked(d)).catch(() => loadPdf(d.file));
  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const readBody = async () => { let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > 20e6) throw new Error("Document too large"); } return JSON.parse(raw) as unknown; };
    try {
      // Only this computer's own pages may call the service: refuse other sites' scripts and rebound host names.
      const host = (req.headers.host ?? "").replace(/:\d+$/, "");
      const origin = req.headers.origin;
      if (!["localhost", "127.0.0.1"].includes(host) || (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) return send(403, { error: "Forbidden" });
      const url = new URL(req.url ?? "/", "http://localhost");
      if (opts.verify && url.pathname.startsWith("/api/") && url.pathname !== "/api/capabilities") {
        const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
        const user = token ? await opts.verify(token).catch(() => undefined) : undefined;
        if (!user) return send(401, { error: "Sign in with your firm account." });
        await audit(join(matterDir, "audit.log"), user, `${req.method} ${url.pathname}`);
      }
      if (req.method === "GET" && url.pathname === "/api/record") {
        if (url.searchParams.has("refresh")) record = undefined;
        return send(200, (await load()).map((d) => ({ label: d.label, title: d.title, kind: d.kind, pages: d.pages.length, unread: d.unread ? unreadNote(`Ex. ${d.label}`, d.unread) : undefined })));
      }
      if (req.method === "POST" && url.pathname === "/api/check") {
        const body = (await readBody()) as { paragraphs: { text: string; num?: string }[]; forum?: Forum; mode?: "sumf" | "brief"; ai?: boolean };
        // Trust Word's own list numbers when the pane supplies them; otherwise read leading "12." from the text.
        const paras = withNumbers(body.paragraphs.map((p) => ({ text: p.text }))).map((p, i) => ({ ...p, num: body.paragraphs[i].num || p.num }));
        let findings = checkDocument(paras, await load(), { forum: body.forum === "dnj" ? "dnj" : "nj-state", mode: body.mode === "brief" ? "brief" : "sumf" });
        if (body.ai && opts.model) findings = [...findings, ...await compareWithModel(paras, findings, opts.model)];
        return send(200, { summary: summarize(findings), findings, ai: body.ai && opts.model ? opts.model.name : null });
      }
      if (req.method === "POST" && url.pathname === "/api/brief") {
        const body = (await readBody()) as { paragraphs: { text: string }[]; forum?: Forum; reply?: boolean };
        const findings = checkBrief(body.paragraphs.map((p, index) => ({ index, text: p.text })), await load(), body.forum === "dnj" ? "dnj" : "nj-state", { reply: !!body.reply });
        return send(200, { summary: summarize(findings), findings });
      }
      if (req.method === "POST" && url.pathname === "/api/appeal") {
        const body = (await readBody()) as { paragraphs: { text: string }[] };
        const findings = checkAppellateBrief(body.paragraphs.map((p, index) => ({ index, text: p.text })));
        return send(200, { summary: summarize(findings), findings });
      }
      // Trial preparation, read off the record: where each deposition's fights were, and passages worth a motion in limine.
      if (req.method === "GET" && url.pathname === "/api/trial") {
        const record = await load();
        const depositions = record.filter((d) => d.kind === "transcript").map((d) => ({ label: d.label, title: d.title, ...indexTranscript(d) }));
        return send(200, { depositions, limine: spotLimineIssues(record) });
      }
      // Deposition preparation for one witness: the exhibits that name the witness, what others said, and the elements to cover.
      if (req.method === "GET" && url.pathname === "/api/depo-prep") {
        const witness = (url.searchParams.get("witness") ?? "").trim();
        if (witness.length < 2) return send(400, { error: "Give the witness's name." });
        const record = await load(), forum: Forum = url.searchParams.get("forum") === "dnj" ? "dnj" : "nj-state";
        const { prepareWitness } = await import("./depoprep.ts");
        return send(200, await prepareWitness(matterDir, witness, record, forum));
      }
      if (req.method === "GET" && url.pathname === "/api/appeal-timeline") {
        const served = url.searchParams.get("served") ?? "", filed = url.searchParams.get("filed") || undefined;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(served) || (filed && !/^\d{4}-\d{2}-\d{2}$/.test(filed))) return send(400, { error: "Give the date the decision was served." });
        return send(200, agencyAppealTimeline({ served, filed }));
      }
      if (req.method === "GET" && url.pathname === "/api/capabilities")
        return send(200, { ai: opts.model?.name ?? null, citator: opts.source?.name ?? null, find: !!(opts.source as Partial<LibrarySource> | undefined)?.searchable, signIn: !!opts.verify, pdf: !!opts.print });
      if (req.method === "POST" && url.pathname === "/api/authorities") {
        const body = (await readBody()) as { paragraphs: { text: string }[]; forum?: Forum; citator?: boolean };
        const forum: Forum = body.forum === "dnj" ? "dnj" : "nj-state";
        const units = body.paragraphs.map((p, i) => ({ ref: i, text: p.text }));
        const auths = collectAuthorities(units);
        const findings: Finding[] = checkForm(units, forum);
        if (body.citator && opts.source) {
          for (const a of auths.filter((x) => x.kind === "case")) {
            const e = await checkAuthority(a, opts.source, { model: opts.model });
            const para = a.refs[0];
            if (!e.found) findings.push({ para, severity: "error", code: "AUTHORITY_NOT_FOUND", cite: a.display, message: `No opinion was found at ${a.key}. Check the citation before filing.` });
            if (e.nameMismatch) findings.push({ para, severity: "error", code: "NAME_MISMATCH", cite: a.display, message: `The opinion at ${a.key} is "${e.nameMismatch}", not "${a.name}".` });
            for (const t of e.treatments.filter((x) => x.kind === "negative" || x.kind === "caution").slice(0, 3))
              findings.push({ para, severity: t.kind === "negative" ? "error" : "warn", code: t.kind === "negative" ? "NEGATIVE_TREATMENT" : "CAUTION_TREATMENT", cite: a.display, message: `${a.name ?? a.key}: ${t.signal} by ${t.by.name} (${t.by.court} ${t.by.year ?? ""}).${t.reviewed ? "" : " Unreviewed signal: read the sentence."}`, passage: t.quote });
          }
          for (const [i, u] of units.entries()) for (const q of await checkQuotes(u.text, opts.source))
            if (q.result === "not-in-opinion") findings.push({ para: i, severity: "error", code: "QUOTE_NOT_FOUND", cite: q.key, message: `This quotation is not in ${q.name ?? q.key}: "${q.quote.slice(0, 120)}${q.quote.length > 120 ? "…" : ""}"` });
        }
        // `marks` tells the pane where each first citation sits so it can insert Word's own table-of-authorities fields.
        const seen = new Set<string>();
        const marks = units.flatMap((u) => findAuthorities(u.text).filter((a) => !a.short && a.kind !== "unpublished" && !seen.has(a.key) && seen.add(a.key)).map((a) => ({ para: u.ref, text: u.text.slice(a.start, a.end), long: a.display, category: a.kind === "case" ? 1 : a.kind === "statute" ? 2 : a.kind === "rule" ? 4 : 6 })));
        return send(200, { summary: summarize(findings), findings, table: tableOfAuthorities(auths, "Paragraph"), marks, citator: body.citator && opts.source ? opts.source.name : null });
      }
      // Draft an argument section under the selected point heading, from checked authorities and the record only.
      if (req.method === "POST" && url.pathname === "/api/draft") {
        const body = (await readBody()) as { heading: string; forum?: Forum; side?: string; ai?: boolean };
        if (!body.heading?.trim()) return send(400, { error: "Select the point heading to draft under, or type it." });
        const forum: Forum = body.forum === "dnj" ? "dnj" : "nj-state";
        const { draftSection, recordFacts } = await import("./draft.ts");
        const lib = opts.source as Partial<LibrarySource> | undefined, authorities = [];
        if (lib?.find && lib.searchable) {
          const r = await lib.find(body.heading.slice(0, 1200), { limit: 18 });
          for (const x of r.results.filter((y) => y.published && !y.voice).slice(0, 6)) {
            const d = x.decision, m = d.cite?.match(/^(\d+)\s+(.+?)\s+(\d+)$/);
            if (!m) continue;
            const e = await checkAuthority({ kind: "case", key: d.cite!, display: d.cite!, name: d.name, volume: +m[1], reporter: m[2], page: +m[3], refs: [], pinpoints: [] }, opts.source!);
            if (e.status === "negative") continue; // a case later courts have rejected does not go in a draft
            authorities.push({ id: `A${authorities.length + 1}`, kind: "authority" as const, cite: citeFor(d, x.date), text: x.passage, note: e.status === "caution" ? `Caution: ${e.treatments[0]?.signal ?? "questioned"} by ${e.treatments[0]?.by.name ?? "a later decision"}. Read before relying on it.` : undefined });
          }
        }
        const facts = recordFacts(body.heading, await load());
        const section = await draftSection(body.heading, forum, body.side?.trim() || "the moving party", authorities, facts, body.ai ? opts.model : undefined);
        return send(200, { ...section, library: !!(lib?.find && lib.searchable) });
      }
      if (req.method === "POST" && url.pathname === "/api/find") {
        // "Find me authority": the sentence selected in the brief, or the lawyer's own terms, against the library on this computer.
        const body = (await readBody()) as { text: string; forum?: Forum; limit?: number; since?: number; published?: boolean };
        const lib = opts.source as Partial<LibrarySource> | undefined;
        if (!lib?.find || !lib.searchable) return send(409, { error: "Finding authority needs the case-law library on this computer. In the Litigation Suite app, choose Library > Build the Case-Law Library." });
        if (!body.text?.trim()) return send(400, { error: "Select the sentence that needs authority, or type what to look for." });
        // A bare citation is a different question: not "find me a case" but "is this one still good?"
        const cited = body.text.length < 160 ? collectAuthorities([{ ref: 0, text: /\bv\.?\s/.test(body.text) ? body.text : `See Case v. Case, ${body.text.trim().replace(/[.;,]+$/, "")} (2000).` }]).filter((x) => x.kind === "case") : [];
        if (cited.length === 1) {
          const named = /\bv\.?\s/.test(body.text);
          const e = await checkAuthority(named ? cited[0] : { ...cited[0], name: undefined }, opts.source!);
          return send(200, { report: citatorReport(e, opts.source!.name, 5), status: e.status, results: [], total: 0, matched: "connectors", source: opts.source!.name });
        }
        const r = await lib.find(body.text.slice(0, 1200), { limit: Math.min(body.limit ?? 8, 25) * (body.published ? 3 : 1), after: body.since });
        const results = [];
        for (const x of r.results.filter((y) => !body.published || y.published).slice(0, Math.min(body.limit ?? 8, 25))) {
          const d = x.decision, m = x.published && d.cite?.match(/^(\d+)\s+(.+?)\s+(\d+)$/);
          const e = m ? await checkAuthority({ kind: "case", key: d.cite!, display: d.cite!, name: d.name, volume: +m[1], reporter: m[2], page: +m[3], refs: [], pinpoints: [] }, opts.source!) : undefined;
          const t = e && (e.status === "negative" || e.status === "caution") ? e.treatments[0] : undefined;
          results.push({ name: d.name, cite: citeFor(d, x.date), court: d.court, year: +x.date.slice(0, 4), published: x.published, passage: x.passage, note: x.voice && VOICE_NOTE[x.voice], url: d.url,
            treatment: t ? { kind: t.kind, signal: t.signal, by: `${t.by.name} (${[t.by.court, t.by.year].filter(Boolean).join(" ")})`, quote: t.quote.slice(0, 400) } : undefined,
            citing: e?.citingRead });
        }
        return send(200, { results, total: r.total, matched: r.matched, source: opts.source!.name });
      }
      if (req.method === "GET" && url.pathname === "/api/page") {
        const d = await find(url.searchParams.get("label")); const n = +(url.searchParams.get("n") ?? 0);
        const page = d?.pages.find((p) => p.n === n) ?? d?.pages[0];
        if (!d || !page) return send(404, { error: "No such exhibit or page" });
        return send(200, { label: d.label, title: d.title, kind: d.kind, n: page.n, pages: d.pages.map((p) => p.n), lines: page.lines ?? null, text: page.text });
      }
      if (req.method === "GET" && url.pathname === "/api/search") {
        const q = url.searchParams.get("q") ?? ""; const want = squash(q);
        if (want.length < 2) return send(200, []);
        const hits = (await load()).flatMap((d) => d.kind === "transcript"
          ? searchTranscript(d, q).map((h) => ({ label: d.label, title: d.title, page: h.page, line: h.line as number | null, text: h.text }))
          : d.pages.flatMap((p) => p.text.split(/\n/).filter((l) => squash(l).includes(want)).map((text) => ({ label: d.label, title: d.title, page: p.n, line: null as number | null, text }))));
        return send(200, hits.slice(0, 200));
      }
      if (req.method === "GET" && url.pathname === "/api/chronology") return send(200, chronology(await load()));
      if (req.method === "GET" && url.pathname === "/api/file") {
        const d = await find(url.searchParams.get("label"));
        if (!d || !d.file.toLowerCase().endsWith(".pdf")) return send(404, { error: "No PDF for that exhibit" });
        res.writeHead(200, { "content-type": "application/pdf", "cache-control": "no-store" });
        return res.end(await working(d));
      }
      if (req.method === "GET" && url.pathname === "/api/marks") {
        const d = await find(url.searchParams.get("label"));
        if (!d || !d.file.toLowerCase().endsWith(".pdf")) return send(200, { highlights: [], bookmarks: [] });
        return send(200, await readMarks(await working(d)));
      }
      if (req.method === "POST" && url.pathname === "/api/highlight") {
        const body = (await readBody()) as { label: string; page: number; passage: string; note: string };
        const d = await find(body.label);
        if (!d || !d.file.toLowerCase().endsWith(".pdf")) return send(404, { error: "Highlights can be added to PDF exhibits only" });
        const data = await working(d);
        const phys = d.pages.findIndex((p) => p.n === body.page) + 1;
        const rects = phys ? locate(await textBoxes(data), phys, body.passage) : [];
        if (!rects.length) return send(422, { error: "That text was not found on that page" });
        await mkdir(join(matterDir, "marked"), { recursive: true });
        await writeFile(marked(d), await addHighlights(data, [{ page: phys, rects, note: String(body.note ?? "").slice(0, 2000) }]));
        return send(200, { saved: `marked/${basename(d.file)}`, lines: rects.length });
      }
      // The Write screen: drafts live in the matter's Drafts folder as ordinary Word files.
      if (req.method === "GET" && url.pathname === "/api/drafts") return send(200, await listDrafts(matterDir));
      if (req.method === "GET" && url.pathname === "/api/drafts/open") return send(200, await openDraft(matterDir, url.searchParams.get("name") ?? ""));
      if (req.method === "GET" && url.pathname === "/api/drafts/pdf") {
        const data = await readFile(join(matterDir, DRAFTS, basename(url.searchParams.get("file") ?? "").replace(/\.pdf$/i, "") + ".pdf")).catch(() => undefined);
        if (!data) return send(404, { error: "No such PDF" });
        res.writeHead(200, { "content-type": "application/pdf", "cache-control": "no-store" });
        return res.end(data);
      }
      if (req.method === "POST" && url.pathname === "/api/drafts/import") {
        const parts: Buffer[] = []; let size = 0;
        for await (const c of req) { size += (c as Buffer).length; if (size > 50e6) throw new Error("That file is too large to open here."); parts.push(c as Buffer); }
        return send(200, await fromDocx(Buffer.concat(parts)));
      }
      if (req.method === "POST" && url.pathname === "/api/drafts/save") {
        const body = (await readBody()) as { name: string; was?: string; blocks: unknown };
        return send(200, await saveDraftFile(matterDir, body.name, asBlocks(body.blocks), body.was));
      }
      if (req.method === "POST" && url.pathname === "/api/drafts/pdf") {
        if (!opts.print) return send(409, { error: "Making a PDF needs the Litigation Suite app." });
        const body = (await readBody()) as { name: string; blocks: unknown; tables?: boolean };
        return send(200, await savePdf(matterDir, body.name, asBlocks(body.blocks), opts.print, body.tables !== false));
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

if (!process.versions.electron && process.argv[1] === fileURLToPath(import.meta.url)) {
  const matter = process.env.MATTER_DIR ?? process.argv[2];
  if (!matter) { console.error("Usage: MATTER_DIR=<matter folder> npm run serve   (Word needs HTTPS: also set TLS_CERT and TLS_KEY)"); process.exit(2); }
  const port = +(process.env.PORT ?? 3443);
  const { providerFromEnv } = await import("./model.ts");
  const model = await providerFromEnv();
  const live = process.env.COURTLISTENER_TOKEN ? liveSource(process.env.COURTLISTENER_TOKEN) : undefined;
  // The library on this computer answers first; the live service covers what it does not hold.
  const source: AuthoritySource | undefined = (await libraryMeta()) ? await librarySource(libraryDir(), live) : live;
  // Shared use: set LS_TENANT and LS_CLIENT_ID to require a firm sign-in on every request.
  const { LS_TENANT, LS_CLIENT_ID } = process.env;
  const verify = LS_TENANT && LS_CLIENT_ID ? tokenVerifier({ tenant: LS_TENANT, clientId: LS_CLIENT_ID }) : undefined;
  const handler = createHandler(matter, { model, source, verify });
  console.log(`Sign-in: ${verify ? "firm accounts required; requests logged to audit.log" : "off (single user on this computer)"}.`);
  console.log(`AI model: ${model?.name ?? "off (deterministic checks only)"}. Case-law source: ${source?.name ?? "off"}.`);
  const { TLS_CERT, TLS_KEY } = process.env;
  const server = TLS_CERT && TLS_KEY ? https.createServer({ cert: await readFile(TLS_CERT), key: await readFile(TLS_KEY) }, handler) : http.createServer(handler);
  server.listen(port, "127.0.0.1", () => console.log(`Serving ${matter} on ${TLS_CERT ? "https" : "http"}://localhost:${port}`));
}
