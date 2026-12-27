// The research and checking tools. They work on whatever document they are given: Word's, through the task pane, or the
// draft on the app's own Write screen. Only the host knows how to read, select and insert.
export interface Finding { para: number; num?: string; severity: "error" | "warn" | "info"; code: string; message: string; cite?: string; passage?: string }
export interface Mark { para: number; text: string; long: string; category: number }

/** The document beside the tools. */
export interface Host {
  paragraphs(): Promise<{ text: string; num?: string }[]>;
  goTo(index: number): Promise<void>;
  selection(): Promise<string>;
  /** Put a citation after the selection, as a citation sentence of its own. */
  insertCite(cite: string): Promise<void>;
  /** Put paragraphs after the one the selection is in. */
  insertAfter(paragraphs: string[]): Promise<void>;
  /** Word only: margin comments, and Word's own table-of-authorities fields. Returns the status line. */
  comment?(findings: Finding[]): Promise<string>;
  insertTable?(marks: Mark[]): Promise<string>;
  /** Word only: the signed-in user's token, when the service asks for a firm sign-in. */
  token?(): Promise<string>;
}
let host: Host;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const checked = (id: string) => $<HTMLInputElement>(id).checked;
let shown: Finding[] = [];
let marks: Mark[] = [];

function render(findings: Finding[]) {
  const box = $("findings");
  box.replaceChildren();
  for (const f of findings) {
    const el = document.createElement("div");
    el.className = `finding ${f.severity}`;
    const where = document.createElement("div");
    where.className = "where";
    where.textContent = f.num ? `¶ ${f.num}` : `Paragraph ${f.para + 1}`;
    const msg = document.createElement("div");
    msg.textContent = f.message;
    el.append(where, msg);
    if (f.passage && !f.code.startsWith("AI_")) {
      const q = document.createElement("div");
      q.className = "passage";
      q.textContent = `${f.code.endsWith("TREATMENT") ? "Later opinion" : "Record"}: "${f.passage.length > 400 ? f.passage.slice(0, 400) + "…" : f.passage}"`;
      el.append(q);
    }
    el.addEventListener("click", () => void host.goTo(f.para));
    box.append(el);
  }
}

// When the service requires a firm sign-in, Word supplies the signed-in user's token (Office single sign-on).
let needSignIn = false;
const bearer = async (): Promise<Record<string, string>> => needSignIn && host.token ? { authorization: `Bearer ${await host.token()}` } : {};
const post = async (path: string, body: unknown) => {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json", ...await bearer() }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
};

async function run() {
  const status = $("status");
  const mode = $<HTMLSelectElement>("mode").value;
  $<HTMLButtonElement>("run").disabled = true;
  status.textContent = "Checking…";
  try {
    const paragraphs = await host.paragraphs();
    const forum = $<HTMLSelectElement>("forum").value;
    if (mode === "authorities") {
      const data = await post("/api/authorities", { paragraphs, forum, citator: checked("citator") });
      shown = (data.findings as Finding[]).filter((f) => f.severity !== "info" || checked("minor"));
      marks = data.marks as Mark[];
      status.textContent = `${marks.length} authorities. ${data.summary.errors} errors, ${data.summary.warnings} to check.${data.citator ? ` Checked against ${data.citator}.` : " Citation form only: the citator is off."}`;
    } else if (mode.startsWith("structure")) {
      const data = mode === "structure-appeal" ? await post("/api/appeal", { paragraphs }) : await post("/api/brief", { paragraphs, forum, reply: mode === "structure-reply" });
      shown = (data.findings as Finding[]).filter((f) => f.severity !== "info" || checked("minor"));
      marks = [];
      status.textContent = `${data.summary.errors} errors, ${data.summary.warnings} to check.`;
    } else {
      const data = await post("/api/check", { paragraphs, mode, forum, ai: checked("ai") });
      shown = (data.findings as Finding[]).filter((f) => f.code !== "PASSAGE" && (f.code !== "AI_SUPPORTS" || checked("minor")));
      marks = [];
      status.textContent = `${data.summary.citesVerified} record cites located, ${data.summary.errors} errors, ${data.summary.warnings} to check by eye.${data.ai ? ` Read by ${data.ai}.` : ""}`;
    }
    render(shown);
    $<HTMLButtonElement>("comment").disabled = shown.length === 0;
    $<HTMLButtonElement>("toa").disabled = marks.length === 0;
  } catch (e) {
    status.textContent = `Could not run the check: ${(e as Error).message}`;
  } finally {
    $<HTMLButtonElement>("run").disabled = false;
  }
}

export interface Hit { name: string; cite: string; court: string; year: number; published: boolean; passage: string; note?: string; url?: string; citing?: number; treatment?: { kind: string; signal: string; by: string; quote: string } }

async function findAuthority() {
  const status = $("find-status"), box = $("hits");
  $<HTMLButtonElement>("find").disabled = true;
  try {
    const typed = $<HTMLInputElement>("terms").value.trim();
    const selected = typed ? "" : (await host.selection()).trim();
    if (!typed && !selected) { status.textContent = "Select the sentence that needs authority, or type what to look for."; return; }
    status.textContent = "Searching the library…";
    const data = await post("/api/find", { text: typed || selected, forum: $<HTMLSelectElement>("forum").value, published: checked("published") });
    box.replaceChildren();
    if (data.report) {
      // The selection was a citation: show how later courts have treated it.
      const el = document.createElement("div");
      el.className = `hit ${data.status === "negative" ? "negative" : data.status === "caution" ? "caution" : ""}`;
      el.style.whiteSpace = "pre-wrap";
      el.textContent = data.report as string;
      box.append(el);
      status.textContent = `Treatment report from ${data.source}.`;
      return;
    }
    for (const h of data.results as Hit[]) {
      const el = document.createElement("div");
      el.className = `hit ${h.treatment?.kind ?? ""}`;
      const cite = document.createElement("div"); cite.className = "cite"; cite.textContent = h.cite;
      if (!h.published) { const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = "  unpublished: not precedent, R. 1:36-3"; cite.append(tag); }
      const passage = document.createElement("div"); passage.className = "passage"; passage.textContent = `"${h.passage}"`;
      el.append(cite, passage);
      if (h.note) { const n = document.createElement("div"); n.className = "flag"; n.textContent = h.note; el.append(n); }
      if (h.treatment) { const flag = document.createElement("div"); flag.className = "flag"; flag.textContent = `${h.treatment.kind === "negative" ? "Negative treatment" : "Caution"}: ${h.treatment.signal} — ${h.treatment.by}. "${h.treatment.quote}"`; el.append(flag); }
      else if (h.citing !== undefined) { const ok = document.createElement("div"); ok.className = "tag"; ok.textContent = `No negative treatment in the ${h.citing} citing decisions read.`; el.append(ok); }
      const ins = document.createElement("button"); ins.textContent = "Insert cite"; ins.addEventListener("click", () => void host.insertCite(h.cite).then(() => { status.textContent = `Inserted: ${h.cite}. Read the case and add the pin cite before filing.`; }).catch((e) => { status.textContent = `Could not insert: ${(e as Error).message}`; }));
      el.append(ins);
      if (h.url) { const a = document.createElement("a"); a.href = h.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Read the opinion"; el.append(a); }
      box.append(el);
    }
    status.textContent = data.results.length ? `${Number(data.total).toLocaleString()} decisions match${data.matched === "any" ? " at least one term (too few had them all)" : ""}. Best ${data.results.length}, highest courts and published decisions first.` : "No decision in the library matches. Try fewer words, or connectors: notice /s pothole.";
  } catch (e) {
    status.textContent = `Could not search: ${(e as Error).message}`;
  } finally {
    $<HTMLButtonElement>("find").disabled = false;
  }
}

/** Draft an argument section under the selected point heading and put it in the document after the selection. */
async function draftSection() {
  const status = $("draft-status"), notes = $("draft-notes");
  $<HTMLButtonElement>("draft").disabled = true;
  try {
    const typed = $<HTMLInputElement>("heading").value.trim();
    const selected = typed ? "" : (await host.selection()).trim();
    if (!typed && !selected) { status.textContent = "Select the point heading to draft under, or type it."; return; }
    status.textContent = "Reading the library and the record…";
    const d = await post("/api/draft", { heading: typed || selected, forum: $<HTMLSelectElement>("forum").value, side: $<HTMLInputElement>("side").value.replace(/^writing for:\s*/i, ""), ai: checked("draft-ai") }) as { paragraphs: string[]; authorities: unknown[]; facts: unknown[]; unsupported: string[]; dropped: { text: string; why: string }[]; ai: string | null; library: boolean };
    notes.replaceChildren();
    if (!d.paragraphs.length) { status.textContent = d.library ? "Nothing in the library or the record matched that heading. Try the heading's key terms." : "No case-law library on this computer and nothing in the record matched. In the Litigation Suite app, choose Library > Build the Case-Law Library."; return; }
    await host.insertAfter(d.paragraphs);
    for (const x of d.dropped) { const el = document.createElement("div"); el.className = "hit caution"; el.textContent = `Left out: "${x.text}" Because ${x.why}.`; notes.append(el); }
    status.textContent = `${d.ai ? "Drafted" : "Set out the sources"}: ${d.paragraphs.length} paragraph${d.paragraphs.length === 1 ? "" : "s"} from ${d.authorities.length} authorit${d.authorities.length === 1 ? "y" : "ies"} and ${d.facts.length} record passage${d.facts.length === 1 ? "" : "s"}.${d.unsupported.length ? ` ${d.unsupported.length} sentence${d.unsupported.length === 1 ? " is" : "s are"} marked [SUPPORT NEEDED].` : ""}${d.dropped.length ? ` ${d.dropped.length} left out; see below.` : ""} Read every case, check each quotation against the reporter (library text can carry scanning errors) and add pin cites before filing.`;
  } catch (e) {
    status.textContent = `Could not draft: ${(e as Error).message}`;
  } finally {
    $<HTMLButtonElement>("draft").disabled = false;
  }
}

export const TOOLS = `
  <fieldset id="find-box">
    <legend>Find me authority · check a cite</legend>
    <input id="terms" placeholder='Select a sentence or a cite, or type: pothole /p "palpably unreasonable"' aria-label="Search terms" />
    <div class="row">
      <button id="find">Find authority</button>
      <label class="opt"><input type="checkbox" id="published" checked /> Published only</label>
    </div>
    <div id="find-status" class="opt">Reads the case-law library on this computer. Nothing leaves it.</div>
    <div id="hits"></div>
  </fieldset>
  <fieldset id="draft-box">
    <legend>Draft a section</legend>
    <input id="heading" placeholder="Select the point heading in the brief, or type it here" aria-label="Point heading" />
    <input id="side" placeholder="Writing for: the defendant Township" aria-label="Writing for" />
    <div class="row">
      <button id="draft">Draft under this heading</button>
      <label class="opt"><input type="checkbox" id="draft-ai" disabled /> <span id="draft-ai-label">Write prose (AI is off)</span></label>
    </div>
    <div id="draft-status" class="opt">Uses only authorities the citator has read and facts in the matter folder, each with its cite.</div>
    <div id="draft-notes"></div>
  </fieldset>
  <div class="row">
    <select id="mode" aria-label="Check"><option value="sumf">Record cites: statement of facts</option><option value="brief">Record cites: brief</option><option value="authorities">Authorities: cases, statutes, rules</option><option value="structure">Brief structure and support</option><option value="structure-reply">Reply brief structure and support</option><option value="structure-appeal">Appellate Division brief: point headings and parts</option></select>
    <select id="forum" aria-label="Court"><option value="nj-state">NJ Superior Court</option><option value="dnj">D.N.J.</option></select>
  </div>
  <div class="row">
    <button id="run">Run check</button>
    <button id="comment" class="secondary" disabled>Add as comments</button>
    <button id="toa" class="secondary" disabled hidden>Insert table of authorities</button>
  </div>
  <div class="opt" id="row-ai"><label><input type="checkbox" id="ai" disabled /> <span id="ai-label">AI reading is off</span></label></div>
  <div class="opt" id="row-citator" hidden><label><input type="checkbox" id="citator" disabled /> <span id="citator-label">Citator is off</span></label></div>
  <div class="opt"><label><input type="checkbox" id="minor" /> Show minor points</label></div>
  <div id="status">Checks this document against the matter's exhibits and the authorities it cites.</div>
  <div id="findings"></div>`;

export async function startTools(h: Host) {
  host = h;
  $("tools").innerHTML = TOOLS; // fixed markup, nothing from a document
  $("comment").hidden = !host.comment;
  $("find").addEventListener("click", () => void findAuthority());
  $("draft").addEventListener("click", () => void draftSection());
  $("terms").addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") void findAuthority(); });
  $("run").addEventListener("click", () => void run());
  $("comment").addEventListener("click", () => void host.comment?.(shown).then((s) => { $("status").textContent = s; }).catch((e) => { $("status").textContent = `Could not add comments: ${(e as Error).message}`; }));
  $("toa").addEventListener("click", () => void host.insertTable?.(marks).then((s) => { $("status").textContent = s; }).catch((e) => { $("status").textContent = `Could not insert the table: ${(e as Error).message}`; }));
  const sync = () => { const m = $<HTMLSelectElement>("mode").value, auth = m === "authorities"; $("row-ai").hidden = auth || m.startsWith("structure"); $("row-citator").hidden = !auth; $("toa").hidden = !auth || !host.insertTable; };
  $("mode").addEventListener("change", sync);
  sync();
  try {
    const caps = await (await fetch("/api/capabilities")).json();
    needSignIn = !!caps.signIn;
    if (!caps.find) { $<HTMLButtonElement>("find").disabled = true; $("find-status").textContent = "Finding authority needs the case-law library on this computer. In the Litigation Suite app, choose Library > Build the Case-Law Library."; }
    $<HTMLInputElement>("draft-ai").disabled = !caps.ai; $<HTMLInputElement>("draft-ai").checked = !!caps.ai; $("draft-ai-label").textContent = caps.ai ? `Write prose (${caps.ai})` : "Sources only: no model is configured, so the draft is the quotations themselves";
    $<HTMLInputElement>("ai").disabled = !caps.ai; $("ai-label").textContent = caps.ai ? `Read each statement against its passage (${caps.ai})` : "AI reading is off: no model is configured in the firm's cloud";
    $<HTMLInputElement>("citator").disabled = !caps.citator; $("citator-label").textContent = caps.citator ? `Check existence, quotations and later treatment (${caps.citator})` : "Citator is off: no case-law source is configured";
  } catch { /* the service will report the problem when a check is run */ }
}
