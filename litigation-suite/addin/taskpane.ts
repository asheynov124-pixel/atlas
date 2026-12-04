// Word task pane: sends the open document's paragraphs to the local service and lists what it finds.
export {};
interface Finding { para: number; num?: string; severity: "error" | "warn" | "info"; code: string; message: string; cite?: string; passage?: string }
interface Mark { para: number; text: string; long: string; category: number }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const checked = (id: string) => $<HTMLInputElement>(id).checked;
let shown: Finding[] = [];
let marks: Mark[] = [];

async function readParagraphs(): Promise<{ text: string; num?: string }[]> {
  return Word.run(async (ctx) => {
    const paras = ctx.document.body.paragraphs;
    paras.load("items/text,items/isListItem");
    await ctx.sync();
    const lists = paras.items.map((p) => (p.isListItem ? p.listItemOrNullObject : undefined));
    lists.forEach((l) => l?.load("listString"));
    await ctx.sync();
    return paras.items.map((p, i) => {
      const s = lists[i] && !lists[i]!.isNullObject ? lists[i]!.listString : "";
      return { text: p.text, num: /^\d+\.?$/.test(s.trim()) ? s.trim().replace(/\.$/, "") : undefined };
    });
  });
}

async function goTo(index: number) {
  await Word.run(async (ctx) => {
    const paras = ctx.document.body.paragraphs;
    paras.load("items");
    await ctx.sync();
    paras.items[index]?.select();
    await ctx.sync();
  });
}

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
    el.addEventListener("click", () => void goTo(f.para));
    box.append(el);
  }
}

// When the service requires a firm sign-in, Word supplies the signed-in user's token (Office single sign-on).
let needSignIn = false;
const bearer = async (): Promise<Record<string, string>> => needSignIn ? { authorization: `Bearer ${await Office.auth.getAccessToken({ allowSignInPrompt: true })}` } : {};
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
    const paragraphs = await readParagraphs();
    const forum = $<HTMLSelectElement>("forum").value;
    if (mode === "authorities") {
      const data = await post("/api/authorities", { paragraphs, forum, citator: checked("citator") });
      shown = (data.findings as Finding[]).filter((f) => f.severity !== "info" || checked("minor"));
      marks = data.marks as Mark[];
      status.textContent = `${marks.length} authorities. ${data.summary.errors} errors, ${data.summary.warnings} to check.${data.citator ? ` Checked against ${data.citator}.` : " Citation form only: the citator is off."}`;
    } else if (mode.startsWith("structure")) {
      const data = await post("/api/brief", { paragraphs, forum, reply: mode === "structure-reply" });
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

async function addComments() {
  await Word.run(async (ctx) => {
    const paras = ctx.document.body.paragraphs;
    paras.load("items");
    await ctx.sync();
    for (const f of shown) paras.items[f.para]?.getRange().insertComment(`[Litigation Suite] ${f.message}${f.passage ? `\n"${f.passage.slice(0, 500)}"` : ""}`);
    await ctx.sync();
  });
  $("status").textContent = `${shown.length} comments added. Delete them before filing.`;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const field = (code: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${xml(code)} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const pkg = (body: string) => `<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage"><pkg:part pkg:name="/_rels/.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships></pkg:xmlData></pkg:part><pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document></pkg:xmlData></pkg:part></pkg:package>`;
const CATEGORIES: [number, string][] = [[1, "Cases"], [2, "Statutes"], [4, "Rules"], [6, "Regulations"]];

/** Mark each authority's first citation with Word's own TA field, then insert Word's table of authorities at the cursor. Word fills in the page numbers. */
async function insertTable() {
  await Word.run(async (ctx) => {
    const paras = ctx.document.body.paragraphs;
    paras.load("items");
    await ctx.sync();
    const found = marks.map((m) => ({ m, hits: paras.items[m.para]?.search(m.text, { matchCase: true }) }));
    found.forEach((f) => f.hits?.load("items"));
    await ctx.sync();
    let done = 0;
    for (const f of found) {
      const hit = f.hits?.items[0];
      if (!hit) continue;
      hit.insertOoxml(pkg(`<w:p>${field(`TA \\l "${f.m.long.replace(/"/g, "'")}" \\c ${f.m.category}`)}</w:p>`), "End");
      done++;
    }
    const cats = CATEGORIES.filter(([c]) => marks.some((m) => m.category === c));
    ctx.document.getSelection().insertOoxml(pkg(cats.map(([c, name]) => `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${name}</w:t></w:r></w:p><w:p>${field(`TOA \\h \\c "${c}" \\p`)}</w:p>`).join("")), "Replace");
    await ctx.sync();
    $("status").textContent = `${done} citations marked and the table inserted at the cursor. Press F9 in the table to update page numbers.`;
  });
}

Office.onReady(async () => {
  $("run").addEventListener("click", () => void run());
  $("comment").addEventListener("click", () => void addComments());
  $("toa").addEventListener("click", () => void insertTable().catch((e) => { $("status").textContent = `Could not insert the table: ${(e as Error).message}`; }));
  const sync = () => { const m = $<HTMLSelectElement>("mode").value, auth = m === "authorities"; $("row-ai").hidden = auth || m.startsWith("structure"); $("row-citator").hidden = !auth; $("toa").hidden = !auth; };
  $("mode").addEventListener("change", sync);
  sync();
  try {
    const caps = await (await fetch("/api/capabilities")).json();
    needSignIn = !!caps.signIn;
    $<HTMLInputElement>("ai").disabled = !caps.ai; $("ai-label").textContent = caps.ai ? `Read each statement against its passage (${caps.ai})` : "AI reading is off: no model is configured in the firm's cloud";
    $<HTMLInputElement>("citator").disabled = !caps.citator; $("citator-label").textContent = caps.citator ? `Check existence, quotations and later treatment (${caps.citator})` : "Citator is off: no case-law source is configured";
  } catch { /* the service will report the problem when a check is run */ }
});
