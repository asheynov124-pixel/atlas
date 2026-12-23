// Companion PDF workspace: browse the record, search it, cite it, and write highlights Acrobat can read.
export {};
interface Exhibit { label: string; title: string; kind: string; pages: number; unread?: string }
interface Page { label: string; title: string; kind: string; n: number; pages: number[]; lines: Record<string, string> | null; text: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const api = async <T>(path: string, init?: RequestInit): Promise<T> => { const r = await fetch(path, init); const d = await r.json(); if (!r.ok) throw new Error(d.error ?? r.statusText); return d as T; };
const el = (tag: string, cls: string, text = "") => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
let current: Page | undefined;

async function open(label: string, n?: number) {
  current = await api<Page>(`/api/page?label=${encodeURIComponent(label)}${n ? `&n=${n}` : ""}`);
  $("title").textContent = `Ex. ${current.label}: ${current.title}`;
  document.querySelectorAll(".ex").forEach((b) => b.setAttribute("aria-current", String((b as HTMLElement).dataset.label === label)));
  const sel = $<HTMLSelectElement>("page");
  sel.replaceChildren(...current.pages.map((p) => { const o = document.createElement("option"); o.value = String(p); o.textContent = String(p); o.selected = p === current!.n; return o; }));
  show();
  void marks();
}

function show() {
  if (!current) return;
  const asText = $<HTMLInputElement>("astext").checked;
  const view = $<HTMLIFrameElement>("view"), text = $("text");
  view.style.display = asText ? "none" : "block";
  text.style.display = asText ? "block" : "none";
  if (!asText) { view.src = `/api/file?label=${encodeURIComponent(current.label)}#page=${current.pages.indexOf(current.n) + 1}`; return; }
  text.replaceChildren();
  const rows = current.lines ? Object.entries(current.lines) : current.text.split("\n").map((t, i) => [String(i + 1), t] as [string, string]);
  for (const [l, t] of rows) {
    const row = el("div", "row");
    row.append(el("span", "ln", current.lines ? l : ""), document.createTextNode(t));
    row.title = "Click to copy the cite and use this line as the passage";
    row.addEventListener("click", () => {
      const cite = current!.lines ? `Ex. ${current!.label} at ${current!.n}:${l}` : `Ex. ${current!.label} at ${current!.n}`;
      $<HTMLTextAreaElement>("passage").value = t;
      void navigator.clipboard?.writeText(cite).catch(() => undefined);
      $("status").textContent = `Copied ${cite}`;
      tab("mark");
    });
    text.append(row);
  }
}

async function marks() {
  if (!current) return;
  const m = await api<{ highlights: { page: number; note: string }[]; bookmarks: string[] }>(`/api/marks?label=${encodeURIComponent(current.label)}`);
  $("marks").replaceChildren(...(m.highlights.length || m.bookmarks.length ? [...m.bookmarks.map((b) => el("div", "hit", `Bookmark: ${b}`)), ...m.highlights.map((h) => el("div", "hit", `PDF page ${h.page}: ${h.note}`))] : [el("div", "", "None yet.")]));
}

function tab(name: "search" | "mark" | "chron" | "trial") {
  for (const t of ["search", "mark", "chron", "trial"]) { $(`pane-${t}`).hidden = t !== name; $(`tab-${t}`).setAttribute("aria-selected", String(t === name)); }
  if (name === "chron") void chron();
  if (name === "trial") void trial();
}

type Spot = { page: number; line: number; text?: string; exhibit?: string };
async function trial() {
  const t = await api<{ depositions: { label: string; title: string; objections: Spot[]; instructions: Spot[]; exhibitsMarked: Spot[] }[]; limine: { issue: string; rule: string; note: string; cite: string; text: string }[] }>("/api/trial");
  const row = (label: string, s: Spot, kind: string) => { const d = el("div", "hit"); d.append(el("b", "", `${kind}  ${s.page}:${s.line}`), document.createTextNode(s.text ?? s.exhibit ?? "")); d.addEventListener("click", () => void open(label, s.page)); return d; };
  $("depos").replaceChildren(...(t.depositions.length ? t.depositions.flatMap((d) => [el("b", "", `Ex. ${d.label}: ${d.title} (${d.instructions.length} instructions not to answer, ${d.objections.length} objections, ${d.exhibitsMarked.length} exhibits marked)`), ...d.instructions.map((s) => row(d.label, s, "Instruction")), ...d.objections.map((s) => row(d.label, s, "Objection")), ...d.exhibitsMarked.map((s) => row(d.label, s, "Marked"))]) : [el("div", "", "No transcripts in this matter folder.")]));
  $("limine").replaceChildren(...(t.limine.length ? t.limine.map((x) => { const d = el("div", "hit"); d.append(el("b", "", `${x.issue} (${x.rule})  [${x.cite}]`), document.createTextNode(`${x.text} ${x.note}`)); const m = x.cite.match(/Ex\. (\w+) at (\d+)/); if (m) d.addEventListener("click", () => void open(m[1], +m[2])); return d; }) : [el("div", "", "Nothing in the record tripped the issue spotter.")]));
}

async function prep() {
  const witness = ($("witness") as HTMLInputElement).value.trim();
  if (!witness) return;
  $("prep-out").replaceChildren(el("div", "", "Reading the record…"));
  try {
    const w = await api<{ witness: string; file: string; own?: string; kept?: string; complaint?: string; exhibits: { label: string; title: string; pages: number[]; passages: { page: number; text: string }[] }[]; said: { cite: string; text: string }[]; topics: { claim: string; element: string; passages: { cite: string; text: string }[] }[] }>(`/api/depo-prep?witness=${encodeURIComponent(witness)}`);
    const rows: HTMLElement[] = [el("b", "", `Saved in the matter folder as "${w.file}". ${w.exhibits.length} exhibit${w.exhibits.length === 1 ? " names" : "s name"} ${w.witness}; ${w.topics.length} element${w.topics.length === 1 ? "" : "s"} to cover${w.complaint ? "" : " (no complaint in the folder, so no elements)"}.${w.kept ? ` You had edited the last one; it is kept as "${w.kept}".` : ""}`)];
    for (const x of w.exhibits) for (const q of x.passages) { const d = el("div", "hit"); d.append(el("b", "", `Ex. ${x.label} at ${q.page}`), document.createTextNode(q.text)); d.addEventListener("click", () => void open(x.label, q.page)); rows.push(d); }
    for (const s of w.said) { const d = el("div", "hit"); d.append(el("b", "", s.cite), document.createTextNode(s.text)); rows.push(d); }
    $("prep-out").replaceChildren(...rows);
  } catch (e) { $("prep-out").replaceChildren(el("div", "", String((e as Error).message ?? e))); }
}

async function appeal() {
  const served = ($("served") as HTMLInputElement).value, filed = ($("filed") as HTMLInputElement).value;
  if (!served) { $("appeal-out").textContent = "Enter the date the decision was served."; return; }
  const f = await api<{ severity: string; message: string }[]>(`/api/appeal-timeline?served=${served}${filed ? `&filed=${filed}` : ""}`);
  $("appeal-out").replaceChildren(...f.map((x) => { const d = el("div", "hit"); d.append(el("b", "", x.severity === "error" ? "Late: " : x.severity === "warn" ? "Deadline: " : ""), document.createTextNode(x.message)); return d; }));
}

async function chron() {
  const ev = await api<{ date: string; text: string; cite: string }[]>("/api/chronology");
  $("chron").replaceChildren(...ev.map((e) => { const d = el("div", "hit"); d.append(el("b", "", `${e.date}  [${e.cite}]`), document.createTextNode(e.text)); const m = e.cite.match(/Ex\. (\w+) at (\d+)/); if (m) d.addEventListener("click", () => void open(m[1], +m[2])); return d; }));
}

let timer: number | undefined;
function search() {
  window.clearTimeout(timer);
  timer = window.setTimeout(async () => {
    const hits = await api<{ label: string; title: string; page: number; line: number | null; text: string }[]>(`/api/search?q=${encodeURIComponent($<HTMLInputElement>("q").value)}`);
    $("hits").replaceChildren(...hits.map((h) => { const d = el("div", "hit"); d.append(el("b", "", `Ex. ${h.label} at ${h.page}${h.line ? `:${h.line}` : ""}`), document.createTextNode(h.text)); d.addEventListener("click", () => void open(h.label, h.page)); return d; }));
    if (!hits.length) $("hits").textContent = "No matches.";
  }, 200);
}

async function save() {
  if (!current) return;
  try {
    const r = await api<{ saved: string }>("/api/highlight", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: current.label, page: current.n, passage: $<HTMLTextAreaElement>("passage").value, note: $<HTMLTextAreaElement>("note").value }) });
    $("status").textContent = `Saved to ${r.saved}`;
    await marks();
    if (!$<HTMLInputElement>("astext").checked) show();
  } catch (e) { $("status").textContent = (e as Error).message; }
}

void (async () => {
  const list = await api<Exhibit[]>("/api/record");
  $("exhibits").replaceChildren(...list.map((x) => { const b = el("button", "ex", `Ex. ${x.label}  ${x.title}`) as HTMLButtonElement; b.dataset.label = x.label; b.addEventListener("click", () => void open(x.label).then(() => { if (x.unread) $("status").textContent = x.unread; })); if (x.unread) { b.title = x.unread; b.textContent += "  (some pages not read)"; } return b; }));
  $("page").addEventListener("change", () => current && void open(current.label, +$<HTMLSelectElement>("page").value));
  $("astext").addEventListener("change", show);
  $("q").addEventListener("input", search);
  $("save").addEventListener("click", () => void save());
  $("appeal").addEventListener("click", () => void appeal());
  $("prep").addEventListener("click", () => void prep());
  $("witness").addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") void prep(); });
  for (const t of ["search", "mark", "chron", "trial"] as const) $(`tab-${t}`).addEventListener("click", () => tab(t));
  if (list[0]) await open(list[0].label);
})();
