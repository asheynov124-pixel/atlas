// A case-law library kept on this computer. Built once from Free Law Project's public bulk files, filtered to the
// courts this practice appears before, so the citator can read every citing opinion with no request limit and no
// network. Nothing about a matter is sent anywhere: the build only downloads public files.
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { StringDecoder } from "node:string_decoder";
import { officialCite, sentences, shortNames, type AuthoritySource, type Opinion } from "./citator.ts";
import type { Voice } from "./voice.ts";
import { bestPassage, buildIndex, openIndex, toQuery } from "./search.ts";

/** New Jersey Supreme Court, Appellate Division, Superior Court trial divisions, old Court of Chancery and Tax Court; D.N.J.; the Third Circuit; the U.S. Supreme Court. */
export const LIBRARY_COURTS = ["nj", "njsuperctappdiv", "njsuper", "njch", "njtaxct", "njd", "ca3", "scotus"];
export const libraryDir = () => process.env.LS_LIBRARY ?? join(homedir(), ".litigation-suite", "library");
const BULK = "https://storage.courtlistener.com/bulk-data";
export const BULK_FILES = ["courts", "dockets", "opinion-clusters", "citations", "opinions", "citation-map"] as const;
export type BulkFile = (typeof BULK_FILES)[number];

/**
 * Rows of a PostgreSQL CSV export (every value quoted, backslash escapes, newlines inside values). Opinion rows run
 * to megabytes, so a row that is not yet complete is retried only after the buffer has doubled.
 */
export async function* csvRows(stream: AsyncIterable<Buffer | string>): AsyncGenerator<string[]> {
  const dec = new StringDecoder("utf8");
  let buf = "", need = 0;
  const take = function* (final: boolean): Generator<string[]> {
    let pos = 0, bs = -1;
    for (;;) {
      const row: string[] = [];
      let p = pos, done = false;
      while (p <= buf.length) {
        if (buf[p] === '"') {
          let out = "", q = p + 1, closed = false;
          for (;;) {
            // The next backslash is remembered: looking for one from every field would rescan the whole buffer each time.
            if (bs < q) { bs = buf.indexOf("\\", q); if (bs < 0) bs = Infinity; }
            const a = buf.indexOf('"', q);
            const i = Math.min(a < 0 ? buf.length : a, bs);
            if (i >= buf.length) break;
            if (buf[i] === "\\") { if (i + 1 >= buf.length) break; out += buf.slice(q, i) + buf[i + 1]; q = i + 2; continue; }
            out += buf.slice(q, i); p = i + 1; closed = true; break;
          }
          if (!closed) break;
          row.push(out);
        } else {
          let i = p;
          while (i < buf.length && buf[i] !== "," && buf[i] !== "\n") i++;
          if (i >= buf.length && !final) break;
          row.push(buf.slice(p, i)); p = i;
        }
        if (p >= buf.length) { if (final) { done = true; p = buf.length; } break; }
        if (buf[p] === ",") { p++; continue; }
        if (buf[p] === "\n") { p++; done = true; break; }
        if (buf[p] === "\r" && buf[p + 1] === "\n") { p += 2; done = true; break; }
        throw new Error(`The bulk file is not in the expected format near: ${buf.slice(Math.max(0, p - 40), p + 40)}`);
      }
      if (!done) break;
      if (row.length > 1 || row[0] !== "") yield row;
      pos = p;
      if (pos >= buf.length) break;
    }
    need = pos === 0 ? buf.length * 2 : 0;
    buf = buf.slice(pos);
  };
  for await (const chunk of stream) {
    buf += typeof chunk === "string" ? chunk : dec.write(chunk);
    if (buf.length < need) continue;
    yield* take(false);
  }
  buf += dec.end();
  if (buf.length) yield* take(true);
}

/** Rows as objects keyed by the header line. */
async function* records(stream: AsyncIterable<Buffer | string>): AsyncGenerator<Record<string, string>> {
  let head: string[] | undefined;
  for await (const row of csvRows(stream)) {
    if (!head) { head = row; continue; }
    const o: Record<string, string> = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = row[i] ?? "";
    yield o;
  }
}

// A value cut out of a download buffer keeps that whole buffer alive; anything kept across rows is copied out first.
const own = (s: string) => Buffer.from(s, "utf8").toString("utf8");
const strip = (html: string) => html.replace(/<(?:br|\/p|\/div|\/h\d|\/li|\/blockquote)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/&#8220;|&ldquo;/g, "“").replace(/&#8221;|&rdquo;/g, "”").replace(/&sect;|&#167;/g, "§").replace(/&nbsp;|&#160;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ");
const textOf = (o: Record<string, string>) => o.plain_text?.trim() ? o.plain_text : strip(o.html_with_citations || o.html || o.html_lawbox || o.html_columbia || o.xml_harvard || o.html_anon_2020 || "");

/**
 * The public bulk file, decompressed as it arrives; nothing but the kept opinions stays on disk. The largest file is
 * 55 GB and a single connection that long gets dropped, so it is fetched in pieces, each retried on its own, and a
 * download that still fails stops the build rather than passing for a complete file.
 */
export function openBulk(snapshot: string, tmpDir = libraryDir()): (file: BulkFile) => AsyncIterable<Buffer> {
  return async function* (file) {
    const url = `${BULK}/${file}-${snapshot}.csv.bz2`, part = join(tmpDir, `download-${file}.part`);
    await mkdir(tmpDir, { recursive: true });
    const script = `set -o pipefail
size=$(curl -sIL "$URL" | tr -d '\\r' | awk 'tolower($1)=="content-length:"{n=$2} END{print n}')
[ -n "$size" ] || { echo "could not read the size of $URL" >&2; exit 8; }
fetch() { off=0; step=268435456
  while [ "$off" -lt "$size" ]; do end=$((off+step-1)); n=0
    until curl -sSfL -r "$off-$end" -o "$PART" "$URL"; do n=$((n+1)); [ "$n" -ge 20 ] && exit 9; sleep 15; done
    cat "$PART"; off=$((end+1)); done; rm -f "$PART"; }
fetch | $(command -v lbzip2 || command -v pbzip2 || echo bzip2) -dc`;
    const sh = spawn("bash", ["-c", script], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, URL: url, PART: part } });
    const exit = new Promise<number>((ok) => sh.on("close", (code) => ok(code ?? 1)));
    yield* sh.stdout as AsyncIterable<Buffer>;
    const code = await exit;
    if (code) throw new Error(`Downloading ${file} stopped before the end (exit ${code}). Run the build again; finished steps are kept.`);
  };
}

/** The newest month-end snapshot Free Law Project has published, found by asking for the courts file. */
export async function latestSnapshot(fetchFn: typeof fetch = fetch, today = new Date()): Promise<string> {
  for (let back = 0; back < 14; back++) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 0)).toISOString().slice(0, 10);
    const r = await fetchFn(`${BULK}/courts-${d}.csv.bz2`, { method: "HEAD" });
    if (r.ok) return d;
  }
  throw new Error("Could not find a bulk snapshot at storage.courtlistener.com. Check the network connection.");
}

/** The snapshot a build should read: the one an unfinished build started with, so its finished steps still count; otherwise the newest. */
export async function snapshotToBuild(dir = libraryDir(), newest: () => Promise<string> = latestSnapshot): Promise<string> {
  const pending = await readFile(join(dir, NEXT, "building.json"), "utf8").then((t) => JSON.parse(t) as { snapshot: string }).catch(() => undefined);
  return pending?.snapshot ?? newest();
}
const NEXT = "next";
const LIBRARY_FILES = ["texts.dat", "spans.json", "clusters.jsonl", "citing.jsonl", "step-courts.json", "search.db"];
/** Puts a finished build in place of the old library. meta.json goes first and comes back last: a swap cut short leaves no library rather than half of each, and the next build completes it. */
async function swapIn(dir: string): Promise<LibraryMeta> {
  const next = join(dir, NEXT);
  await rm(join(dir, "meta.json"), { force: true });
  for (const f of LIBRARY_FILES) if (existsSync(join(next, f))) await rename(join(next, f), join(dir, f));
  await rename(join(next, "meta.json"), join(dir, "meta.json"));
  await rm(next, { recursive: true, force: true });
  return (await libraryMeta(dir))!;
}

interface ClusterRow { id: number; name: string; date: string; court: string; cites: string[]; ops: [number, number][] }
export interface LibraryMeta { snapshot: string; courts: string[]; built: string; clusters: number; opinions: number; edges: number }

/**
 * Build the library. Each step writes a file and is skipped next time if that file exists, so a dropped connection
 * during the long opinions download costs only that step. The work happens in a folder of its own: the library in use
 * stays whole until the new one is finished, and steps read from one snapshot are never mixed with another's, because
 * a library that says it runs through December while holding September's decisions would hide an overruling.
 */
export async function buildLibrary(opts: { dir?: string; snapshot: string; courts?: string[]; open: (file: BulkFile) => AsyncIterable<Buffer | string>; log?: (line: string) => void }): Promise<LibraryMeta> {
  const home = opts.dir ?? libraryDir(), dir = join(home, NEXT), courts = new Set(opts.courts ?? LIBRARY_COURTS), log = opts.log ?? (() => {});
  const plan = JSON.stringify({ snapshot: opts.snapshot, courts: [...courts].sort() }), planFile = join(dir, "building.json");
  if ((await readFile(planFile, "utf8").catch(() => plan)) !== plan) { log("An unfinished build from other files was found; starting fresh."); await rm(dir, { recursive: true, force: true }); }
  if (existsSync(join(dir, "meta.json"))) return swapIn(home);
  const have = await libraryMeta(home);
  if (have && JSON.stringify({ snapshot: have.snapshot, courts: [...have.courts].sort() }) === plan) {
    log(`The library already holds the ${have.snapshot} files.`);
    if (!existsSync(join(home, "search.db"))) await indexLibrary(home, log);
    return have;
  }
  await mkdir(dir, { recursive: true });
  await writeFile(planFile, plan);
  const step = async <T>(name: string, make: () => Promise<T>): Promise<T> => {
    const file = join(dir, `step-${name}.json`);
    if (existsSync(file)) return JSON.parse(await readFile(file, "utf8")) as T;
    log(`${name}: reading…`);
    const v = await make();
    await writeFile(`${file}.tmp`, JSON.stringify(v)); await rename(`${file}.tmp`, file);
    return v;
  };
  const courtNames = await step("courts", async () => { const m: Record<string, string> = {}; for await (const r of records(opts.open("courts"))) if (courts.has(r.id)) m[own(r.id)] = own(r.citation_string || r.short_name || r.id); return m; });
  const dockets = new Map<number, string>(await step("dockets", async () => { const out: [number, string][] = []; let n = 0; for await (const r of records(opts.open("dockets"))) { if (++n % 2e6 === 0) log(`dockets: ${n / 1e6}M read, ${out.length} kept`); if (courts.has(r.court_id)) out.push([+r.id, own(r.court_id)]); } return out; }));
  // Decisions marked "blocked" are kept: the mark only asks search engines not to index them, and they include about
  // half of the unpublished Appellate Division opinions.
  const clusters = new Map<number, ClusterRow>((await step("clusters", async () => { const out: ClusterRow[] = []; for await (const r of records(opts.open("opinion-clusters"))) { const court = dockets.get(+r.docket_id); if (court) out.push({ id: +r.id, name: own(r.case_name || r.case_name_short || r.case_name_full || "Unnamed"), date: own(r.date_filed), court, cites: [], ops: [] }); } return out; })).map((c) => [c.id, c]));
  dockets.clear();
  log(`${clusters.size} decisions from ${[...courts].join(", ")}`);
  for (const [id, cites] of await step("citations", async () => { const m = new Map<number, string[]>(); for await (const r of records(opts.open("citations"))) { const c = +r.cluster_id; if (clusters.has(c)) (m.get(c) ?? m.set(c, []).get(c)!).push(own(`${r.volume} ${r.reporter} ${r.page}`)); } return [...m]; })) clusters.get(id)!.cites = cites;
  // Opinion texts go into one file; each decision remembers where its opinions sit in it.
  const opToCluster = new Map<number, number>(await step("opinions", async () => {
    const out: [number, number][] = [], spans: [number, number, number][] = [];
    const w = createWriteStream(join(dir, "texts.dat.tmp"));
    let off = 0, n = 0;
    for await (const r of records(opts.open("opinions"))) {
      if (++n % 5e5 === 0) log(`opinions: ${n / 1e6}M read, ${out.length} kept`);
      const c = +r.cluster_id;
      if (!clusters.has(c)) continue;
      const b = Buffer.from(textOf(r), "utf8");
      if (!b.length) continue;
      if (!w.write(b)) await new Promise<void>((ok) => w.once("drain", () => ok()));
      out.push([+r.id, c]); spans.push([c, off, b.length]); off += b.length;
    }
    await new Promise<void>((ok, bad) => { w.on("error", bad); w.end(() => ok()); });
    await rename(join(dir, "texts.dat.tmp"), join(dir, "texts.dat"));
    await writeFile(join(dir, "spans.json"), JSON.stringify(spans));
    return out;
  }));
  for (const [c, off, len] of JSON.parse(await readFile(join(dir, "spans.json"), "utf8")) as [number, number, number][]) clusters.get(c)?.ops.push([off, len]);
  const edges = await step("citing", async () => {
    const m = new Map<number, Set<number>>();
    for await (const r of records(opts.open("citation-map"))) { const cited = opToCluster.get(+r.cited_opinion_id), citing = opToCluster.get(+r.citing_opinion_id); if (cited && citing && cited !== citing) (m.get(cited) ?? m.set(cited, new Set()).get(cited)!).add(citing); }
    return [...m].map(([k, v]) => [k, [...v]] as [number, number[]]);
  });
  const kept = [...clusters.values()].filter((c) => c.ops.length);
  const out = createWriteStream(join(dir, "clusters.jsonl.tmp"));
  for (const c of kept) out.write(JSON.stringify({ ...c, court: courtNames[c.court] ?? c.court }) + "\n");
  await new Promise<void>((ok) => out.end(() => ok()));
  await rename(join(dir, "clusters.jsonl.tmp"), join(dir, "clusters.jsonl"));
  const cw = createWriteStream(join(dir, "citing.jsonl.tmp"));
  for (const e of edges) cw.write(JSON.stringify(e) + "\n");
  await new Promise<void>((ok) => cw.end(() => ok()));
  await rename(join(dir, "citing.jsonl.tmp"), join(dir, "citing.jsonl"));
  const meta: LibraryMeta = { snapshot: opts.snapshot, courts: [...courts], built: new Date().toISOString(), clusters: kept.length, opinions: opToCluster.size, edges: edges.reduce((n, e) => n + e[1].length, 0) };
  await indexLibrary(dir, log);
  await writeFile(join(dir, "meta.json"), JSON.stringify(meta, null, 2));
  return swapIn(home);
}

/** Build the topic-search index for a library already on disk. Safe to run again; the old index stays until the new one is whole. */
export async function indexLibrary(dir = libraryDir(), log: (s: string) => void = () => {}): Promise<number> {
  const rows: ClusterRow[] = [];
  for await (const line of createInterface({ input: createReadStream(join(dir, "clusters.jsonl")) })) if (line) rows.push(JSON.parse(line) as ClusterRow);
  // Read the text file front to back: decisions in the order their first opinion sits in it.
  rows.sort((a, b) => (a.ops[0]?.[0] ?? 0) - (b.ops[0]?.[0] ?? 0));
  const fh = await open(join(dir, "texts.dat"), "r");
  try {
    return await buildIndex(dir, (async function* () {
      for (const c of rows) yield [c.id, `${c.name}\n${(await Promise.all(c.ops.map(async ([off, len]) => (await fh.read(Buffer.alloc(len), 0, len, off)).buffer.toString("utf8")))).join("\n\n")}`] as [number, string];
    })(), log);
  } finally { await fh.close(); }
}

export async function libraryMeta(dir = libraryDir()): Promise<LibraryMeta | undefined> {
  return existsSync(join(dir, "meta.json")) ? JSON.parse(await readFile(join(dir, "meta.json"), "utf8")) : undefined;
}

export interface Found { decision: Opinion; passage: string; /** Set when the passage is not the court speaking for itself. */ voice?: Voice; score: number; published: boolean; date: string }
export type LibrarySource = AuthoritySource & {
  search(q: string, o: { courts?: string[]; limit?: number }): Promise<Opinion[]>;
  /** Ranked decisions on a question or a terms-and-connectors search, each with the passage that answers it. */
  find(q: string, o?: { courts?: string[]; limit?: number; after?: number }): Promise<{ results: Found[]; total: number; matched: "all" | "any" | "connectors"; query: string }>;
  mentions(needle: string): Promise<{ decision: Opinion; court: string; date: string; count: number }[]>;
  meta: LibraryMeta;
  searchable: boolean;
};

const COURT_WEIGHT: [RegExp, number][] = [[/^N\.J\.$/, 1.5], [/^(?:SCOTUS|U\.S\.)$/, 1.4], [/App\. Div\./, 1.2], [/3r?d Cir/, 1.15]];
const HARSH = /\b(?:overrul|overturn|abrogat|supersed|disapprov|repudiat|no longer|declin\w+ to follow|abandon)/i;

/**
 * The library as a case-law source. Lookups and citing opinions are answered from disk. A citation the library does
 * not hold (a court outside it, or a decision newer than its snapshot) goes to `fallback` when one is given.
 */
export async function librarySource(dir = libraryDir(), fallback?: AuthoritySource & { search?: (q: string, o: { courts?: string[]; limit?: number }) => Promise<Opinion[]> }): Promise<LibrarySource> {
  const meta = await libraryMeta(dir);
  if (!meta) throw new Error("No case-law library on this computer yet. Run: library build");
  const byId = new Map<number, ClusterRow>(), byCite = new Map<string, number[]>();
  const norm = (c: string) => c.replace(/[.\s]+/g, "").toLowerCase();
  for await (const line of createInterface({ input: createReadStream(join(dir, "clusters.jsonl")) })) {
    if (!line) continue;
    const c = JSON.parse(line) as ClusterRow;
    byId.set(c.id, c);
    for (const cite of c.cites) (byCite.get(norm(cite)) ?? byCite.set(norm(cite), []).get(norm(cite))!).push(c.id);
  }
  let citingMap: Map<number, number[]> | undefined;
  const citers = async (id: number) => {
    if (!citingMap) { citingMap = new Map(); for await (const line of createInterface({ input: createReadStream(join(dir, "citing.jsonl")) })) if (line) { const [k, v] = JSON.parse(line) as [number, number[]]; citingMap.set(k, v); } }
    return citingMap.get(id) ?? [];
  };
  const index = await openIndex(dir);
  const courtName: Record<string, string> = existsSync(join(dir, "step-courts.json")) ? JSON.parse(await readFile(join(dir, "step-courts.json"), "utf8")) : {};
  const fh = await open(join(dir, "texts.dat"), "r");
  const text = async (c: ClusterRow) => (await Promise.all(c.ops.map(async ([off, len]) => (await fh.read(Buffer.alloc(len), 0, len, off)).buffer.toString("utf8")))).join("\n\n");
  const opinion = async (c: ClusterRow, cite?: string): Promise<Opinion> => ({ id: String(c.id), name: c.name, cite: cite ?? officialCite(c.cites), court: c.court, year: c.date ? +c.date.slice(0, 4) : undefined, text: await text(c), url: `https://www.courtlistener.com/opinion/${c.id}/opinion/` });
  const lib: LibrarySource = {
    name: `library on this computer (${meta.clusters.toLocaleString()} decisions through ${meta.snapshot})${fallback ? `, then ${fallback.name}` : ""}`,
    meta,
    async lookup(volume, reporter, page) {
      const ids = byCite.get(norm(`${volume} ${reporter} ${page}`)) ?? [];
      if (ids.length) return Promise.all(ids.map((id) => opinion(byId.get(id)!, `${volume} ${reporter} ${page}`)));
      return fallback ? fallback.lookup(volume, reporter, page) : [];
    },
    defaultLimit: 300,
    async citing(op, limit) {
      const c = byId.get(+op.id);
      if (!c) return fallback ? fallback.citing(op, limit) : [];
      // Every citing decision is on disk, so read them all (newest first) and put first the ones that use the words
      // courts use when they retire a case, near its name. The rest of the room goes to the most recent.
      const all = (await citers(c.id)).map((id) => byId.get(id)!).filter(Boolean).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      const short = shortNames(c.name)[0];
      const harsh: Opinion[] = [], recent: Opinion[] = [];
      for (const k of all.slice(0, 4000)) {
        if (harsh.length >= Math.ceil(limit / 2) && recent.length >= limit) break;
        const o = await opinion(k);
        const near = short ? [...o.text.matchAll(new RegExp(`\\b${short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"))].some((m) => HARSH.test(o.text.slice(Math.max(0, m.index! - 300), m.index! + 300))) : HARSH.test(o.text);
        if (near && harsh.length < Math.ceil(limit / 2)) harsh.push(o);
        else if (recent.length < limit) recent.push(o);
      }
      return [...harsh, ...recent].slice(0, limit);
    },
    /** Every decision whose text contains `needle`, with how many times. One pass over the text file; no index needed. */
    async mentions(needle: string): Promise<{ decision: Opinion; court: string; date: string; count: number }[]> {
      const spans = [...byId.values()].flatMap((c) => c.ops.map(([off, len]) => ({ off, end: off + len, c }))).sort((a, b) => a.off - b.off);
      const counts = new Map<ClusterRow, number>();
      const nb = Buffer.from(needle, "utf8"), size = 32 << 20, chunk = Buffer.alloc(size + nb.length);
      let at = 0, i = 0;
      for (;;) {
        const { bytesRead } = await fh.read(chunk, 0, chunk.length, at);
        if (!bytesRead) break;
        for (let p = chunk.indexOf(nb); p >= 0 && p < bytesRead; p = chunk.indexOf(nb, p + 1)) {
          if (p >= size && bytesRead === chunk.length) break; // belongs to the next read
          const abs = at + p;
          while (i < spans.length && spans[i].end <= abs) i++;
          if (i < spans.length && spans[i].off <= abs) counts.set(spans[i].c, (counts.get(spans[i].c) ?? 0) + 1);
        }
        if (bytesRead < chunk.length) break;
        at += size;
      }
      return Promise.all([...counts].map(async ([c, count]) => ({ decision: await opinion(c), court: c.court, date: c.date, count })));
    },
    searchable: !!index,
    async find(q, o = {}) {
      if (!index) throw new Error("This library has no search index yet. Run: library index");
      const query = toQuery(q), limit = o.limit ?? 12;
      const want = o.courts?.length ? new Set(o.courts.map((id) => courtName[id] ?? id)) : undefined;
      const { hits, matched, total } = index.find(query, 400);
      const now = +meta.snapshot.slice(0, 4);
      const ranked = hits.map((h) => ({ h, c: byId.get(h.id)! })).filter(({ c }) => c && (!want || want.has(c.court)) && (!o.after || +(c.date ?? "0").slice(0, 4) >= o.after)).map(({ h, c }) => {
        const published = c.cites.some((x) => /^\d+ (?:N\.J\.(?: Super\.| Tax)?|U\.S\.|S\. ?Ct\.|F\.(?:2d|3d|4th)?|F\. ?Supp\.(?: 2d| 3d)?|A\.(?:2d|3d)?) \d+$/.test(x));
        const age = Math.max(0, now - +(c.date ?? "1900").slice(0, 4));
        // Relevance first. A Supreme Court decision outranks an equally relevant trial-court one; a published decision
        // outranks an unpublished one (R. 1:36-3); and thirty years of age costs about a fifth.
        const weight = (COURT_WEIGHT.find(([re]) => re.test(c.court))?.[1] ?? 1) * (published ? 1.25 : 1) * (1 - Math.min(age, 60) / 150);
        return { c, published, score: h.score * weight };
      }).sort((a, b) => b.score - a.score).slice(0, limit);
      const results = await Promise.all(ranked.map(async ({ c, published, score }) => { const decision = await opinion(c); const best = bestPassage(decision.text, query.terms, sentences); return { decision, passage: best.text, voice: best.voice, score, published, date: c.date }; }));
      return { results, total, matched, query: query.match };
    },
    async search(q, o) {
      if (index) return (await lib.find(q, o)).results.map((r) => r.decision);
      if (fallback?.search) return fallback.search(q, o);
      throw new Error("This library has no search index yet. Run: library index");
    },
  };
  return lib;
}
