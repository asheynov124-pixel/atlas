// Word task pane: sends the open document's paragraphs to the local service and lists what it finds.
interface Finding { para: number; num?: string; severity: "error" | "warn" | "info"; code: string; message: string; cite?: string; passage?: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let shown: Finding[] = [];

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
    if (f.passage) {
      const q = document.createElement("div");
      q.className = "passage";
      q.textContent = `Record: "${f.passage.length > 300 ? f.passage.slice(0, 300) + "…" : f.passage}"`;
      el.append(q);
    }
    el.addEventListener("click", () => void goTo(f.para));
    box.append(el);
  }
}

async function run() {
  const status = $("status");
  $<HTMLButtonElement>("run").disabled = true;
  status.textContent = "Checking…";
  try {
    const paragraphs = await readParagraphs();
    const res = await fetch("/api/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paragraphs, mode: $<HTMLSelectElement>("mode").value, forum: $<HTMLSelectElement>("forum").value }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? res.statusText);
    shown = (data.findings as Finding[]).filter((f) => f.code !== "PASSAGE");
    render(shown);
    status.textContent = `${data.summary.citesVerified} record cites located, ${data.summary.errors} errors, ${data.summary.warnings} to check by eye.`;
    $<HTMLButtonElement>("comment").disabled = shown.length === 0;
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
    for (const f of shown) paras.items[f.para]?.getRange().insertComment(`[Record Check] ${f.message}${f.passage ? `\nRecord: "${f.passage.slice(0, 500)}"` : ""}`);
    await ctx.sync();
  });
  $("status").textContent = `${shown.length} comments added. Delete them before filing.`;
}

Office.onReady(() => {
  $("run").addEventListener("click", () => void run());
  $("comment").addEventListener("click", () => void addComments());
});
