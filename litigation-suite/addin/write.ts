// The Write screen: a page to draft on, with the research and checking tools beside it. No Word needed.
import { startTools } from "./panel.ts";
import type { Block, Run, Style } from "../src/write.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const page = $("page"), nameBox = $<HTMLInputElement>("name"), styleBox = $<HTMLSelectElement>("style");
const STYLES = ["body", "heading", "subheading", "quote", "single"];
const api = async <T>(path: string, init?: RequestInit): Promise<T> => { const r = await fetch(path, init); const d = await r.json(); if (!r.ok) throw new Error(d.error ?? r.statusText); return d as T; };
const post = <T>(path: string, body: unknown) => api<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const say = (text: string, bad = false) => { $("saved").textContent = text; $("saved").classList.toggle("bad", bad); };

// ---------- the page as blocks, and back

const LEAF = "p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th";
/** Paragraph elements in order. A box that only holds other paragraphs is looked through. */
function leaves(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(LEAF)].filter((e) => !e.querySelector(LEAF));
}
function runsOf(el: Node): Run[] {
  const out: Run[] = [];
  const walk = (n: Node, b: boolean, i: boolean, u: boolean) => {
    if (n.nodeType === Node.TEXT_NODE || n.nodeName === "BR") {
      const t = n.nodeName === "BR" ? "\n" : (n.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
      if (!t) return;
      const last = out[out.length - 1];
      if (last && !!last.b === b && !!last.i === i && !!last.u === u) last.t += t; else out.push({ t, ...(b ? { b } : {}), ...(i ? { i } : {}), ...(u ? { u } : {}) });
      return;
    }
    if (!(n instanceof Element) || /^(?:SCRIPT|STYLE)$/.test(n.nodeName)) return;
    const s = (n as HTMLElement).style, w = s?.fontWeight;
    const bold = w ? w === "bold" || +w >= 600 : b || /^(?:B|STRONG)$/.test(n.nodeName);
    const ital = s?.fontStyle ? s.fontStyle === "italic" : i || /^(?:I|EM|CITE)$/.test(n.nodeName);
    const und = u || n.nodeName === "U" || /underline/.test(`${s?.textDecoration} ${s?.textDecorationLine}`);
    n.childNodes.forEach((c) => walk(c, bold, ital, und));
  };
  el.childNodes.forEach((c) => walk(c, false, false, false));
  const last = out[out.length - 1]; // a trailing <br> only holds an empty line open
  if (last?.t.endsWith("\n")) { last.t = last.t.slice(0, -1); if (!last.t) out.pop(); }
  return out;
}
function blockOf(e: HTMLElement): Block {
  const s = (STYLES.find((x) => e.classList.contains(x)) ?? (/^H1$/.test(e.tagName) ? "heading" : /^H[2-6]$/.test(e.tagName) ? "subheading" : e.closest("blockquote") ? "quote" : "body")) as Style;
  const a = e.style.textAlign;
  return { s, ...(/^(?:center|right|justify)$/.test(a) ? { a: a as Block["a"] } : {}), r: runsOf(e) };
}
/** Everything on the page sits in a paragraph, whatever a paste or a deletion left behind. */
function tidy() {
  for (const n of [...page.childNodes]) if (n.nodeName !== "P") {
    if (n instanceof HTMLElement && n.matches(LEAF) && n.querySelector(LEAF)) { n.replaceWith(...leaves(n).map((e) => paragraph(blockOf(e)))); continue; }
    if (n instanceof HTMLElement && n.matches(LEAF)) { n.replaceWith(paragraph(blockOf(n))); continue; }
    if (!(n.textContent ?? "").trim() && n.nodeName !== "BR") { n.remove(); continue; }
    const p = document.createElement("p"); p.className = "body"; n.replaceWith(p); p.append(n);
  }
  if (!page.firstChild) page.append(paragraph({ s: "body", r: [] }));
  page.classList.toggle("empty", page.children.length === 1 && !page.textContent);
}
const blocks = (): Block[] => { tidy(); return [...page.children].map((e) => blockOf(e as HTMLElement)); };
function inline(r: Run[]): (Node | string)[] {
  return r.map((x) => {
    let n: Node = document.createTextNode(x.t);
    for (const [on, tag] of [[x.u, "u"], [x.i, "i"], [x.b, "b"]] as const) if (on) { const w = document.createElement(tag); w.append(n); n = w; }
    return n;
  });
}
function paragraph(b: Block): HTMLElement {
  const p = document.createElement("p");
  p.className = b.s;
  if (b.a) p.style.textAlign = b.a;
  p.append(...(b.r.length ? inline(b.r) : [document.createElement("br")]));
  return p;
}

// ---------- the selection survives a click in the tools

let range: Range | undefined;
document.addEventListener("selectionchange", () => {
  const s = getSelection();
  if (!s?.rangeCount || !page.contains(s.getRangeAt(0).commonAncestorContainer)) return;
  range = s.getRangeAt(0).cloneRange();
  const p = here();
  if (p) styleBox.value = STYLES.find((x) => p.classList.contains(x)) ?? "body";
});
const paraOf = (n: Node | null): HTMLElement | undefined => { while (n && n.parentNode !== page) n = n.parentNode; return n instanceof HTMLElement ? n : undefined; };
const here = () => range && paraOf(range.endContainer);
function restore() {
  page.focus();
  const s = getSelection()!;
  if (range && page.contains(range.commonAncestorContainer)) { s.removeAllRanges(); s.addRange(range); }
  else { s.selectAllChildren(page.lastElementChild ?? page); s.collapseToEnd(); }
}
// Typed through the browser's own editing commands, so Undo takes any of it back. Bold, italic and underline are switched
// on and off as a person would; inserting them as markup lets them run on into the words that follow.
function type(r: Run[]) {
  const set = (x: Partial<Run>) => { for (const [k, cmd] of [["b", "bold"], ["i", "italic"], ["u", "underline"]] as const) if (document.queryCommandState(cmd) !== !!x[k]) document.execCommand(cmd); };
  for (const x of r) { if (!/heading/.test(paraOf(getSelection()!.anchorNode)?.className ?? "")) set(x); document.execCommand("insertText", false, x.t); }
  if (!/heading/.test(paraOf(getSelection()!.anchorNode)?.className ?? "")) set({});
}
function typeBlocks(list: Block[]) {
  list.forEach((b, i) => {
    if (i) document.execCommand("insertParagraph");
    const p = paraOf(getSelection()!.anchorNode);
    if (p && (i || !p.textContent)) { p.className = b.s; p.style.textAlign = b.a ?? ""; }
    type(b.r);
  });
}

// ---------- saving

let was: string | undefined, dirty = false, timer: number | undefined, chain: Promise<unknown> = Promise.resolve();
const hasText = () => !!(page.textContent ?? "").trim();
function changed() { dirty = true; window.clearTimeout(timer); timer = window.setTimeout(() => void save(), 900); }
/** Saves run one at a time, in order. Returns false when the draft is not safely on disk. */
function save(): Promise<boolean> {
  window.clearTimeout(timer);
  const run = async () => {
    if (!dirty || (!was && !hasText())) return true;
    dirty = false;
    const typed = nameBox.value.trim();
    try {
      const r = await post<{ name: string; kept?: string }>("/api/drafts/save", { name: typed || was || await freshName("Untitled draft"), was, blocks: blocks() });
      const fresh = r.name !== was;
      was = r.name; remember();
      if (document.activeElement !== nameBox || !typed) nameBox.value = was;
      say(`Saved ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} as "${was}.docx" in the matter's Drafts folder.${r.kept ? ` The file had been changed outside this screen; that version is kept as "${r.kept}".` : ""}`);
      if (fresh) await list();
      return true;
    } catch (e) { dirty = true; say(`Not saved: ${(e as Error).message}`, true); return false; }
  };
  const next = chain.then(run, run);
  chain = next;
  return next;
}
const remember = () => { try { if (was) localStorage.setItem("draft", was); else localStorage.removeItem("draft"); } catch { /* not needed */ } };
// The app calls this before it changes matter, reloads or quits.
(window as unknown as { flushDraft: () => Promise<boolean> }).flushDraft = save;

async function freshName(base: string) {
  const taken = new Set((await api<{ name: string }[]>("/api/drafts")).map((d) => d.name.toLowerCase()));
  for (let n = 1; ; n++) { const name = n > 1 ? `${base} ${n}` : base; if (!taken.has(name.toLowerCase())) return name; }
}
async function list() {
  const all = await api<{ name: string }[]>("/api/drafts");
  $("drafts").replaceChildren(...(all.length ? all.map((d) => { const b = document.createElement("button"); b.textContent = d.name; b.setAttribute("aria-current", String(d.name === was)); b.addEventListener("click", () => void openDraft(d.name).catch((e) => say((e as Error).message, true))); return b; }) : [document.createTextNode("None yet.")]));
  return all;
}
function show(b: Block[], name: string | undefined) {
  page.replaceChildren(...b.map(paragraph));
  tidy(); was = name; nameBox.value = name ?? ""; dirty = false; range = undefined; remember();
  $("scroll").scrollTop = 0;
}
async function openDraft(name: string) {
  if (!await save()) return;
  const d = await api<{ blocks: Block[]; notes: string[] }>(`/api/drafts/open?name=${encodeURIComponent(name)}`);
  show(d.blocks, name);
  say(d.notes.length ? `Opened. Note: ${d.notes.join("; ")}.` : "Changes save as you type.");
  await list();
}
async function bringIn(f: File) {
  if (!await save()) return;
  say(`Reading ${f.name}…`);
  const d = await api<{ blocks: Block[]; notes: string[] }>("/api/drafts/import", { method: "POST", body: f });
  const name = await freshName(f.name.replace(/\.docx$/i, ""));
  show(d.blocks, undefined);
  nameBox.value = name; dirty = true;
  if (await save()) say(`Opened a copy of ${f.name}; the original is untouched.${d.notes.length ? ` Note: ${d.notes.join("; ")}.` : ""}`, d.notes.some((n) => /footnote/.test(n)));
}

async function pdf() {
  const b = $<HTMLButtonElement>("pdf");
  if (!hasText()) { say("There is nothing on the page yet."); return; }
  if (!was) dirty = true;
  if (!await save()) return;
  b.disabled = true; say("Making the PDF…");
  try {
    const r = await post<{ file: string; pages: number; front: number; authorities: number; kept?: string }>("/api/drafts/pdf", { name: was, blocks: blocks(), tables: $<HTMLInputElement>("tables").checked });
    say(`Made "${r.file}" in the matter's Drafts folder: ${r.pages} page${r.pages === 1 ? "" : "s"}${r.front ? `, plus ${r.front} of tables (${r.authorities} authorit${r.authorities === 1 ? "y" : "ies"})` : ""}. Check the tables before filing.${r.kept ? ` The earlier PDF had been changed; it is kept as "${r.kept}".` : ""}`);
    window.open(`/api/drafts/pdf?file=${encodeURIComponent(r.file)}`, "_blank");
  } catch (e) { say(`Could not make the PDF: ${(e as Error).message}`, true); } finally { b.disabled = false; }
}

// ---------- wiring

document.execCommand("defaultParagraphSeparator", false, "p");
page.addEventListener("input", (e) => {
  const p = paraOf(getSelection()?.anchorNode ?? null);
  p?.classList.remove("at");
  // Return after a heading goes back to body text.
  if ((e as InputEvent).inputType === "insertParagraph" && p && !p.textContent && /heading/.test(p.className)) { p.className = "body"; styleBox.value = "body"; }
  tidy(); changed();
});
page.addEventListener("keydown", (e) => { if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); document.execCommand("insertText", false, "\t"); } });
page.addEventListener("paste", (e) => {
  e.preventDefault();
  const html = e.clipboardData?.getData("text/html"), text = e.clipboardData?.getData("text/plain") ?? "";
  let got: Block[] = [];
  if (html) { // parsed in a document of its own, where nothing runs or loads; only words and bold/italic/underline come across
    const doc = new DOMParser().parseFromString(html, "text/html");
    got = leaves(doc.body).map(blockOf).map((b) => ({ ...b, r: b.r.map((x) => ({ ...x, t: x.t.replace(/\s*\n\s*/g, " ") })) })).filter((b) => b.r.some((x) => x.t.trim()));
  }
  // Loose text outside any paragraph would be lost by the reading above; the plain text has all of it.
  const size = (s: string) => s.replace(/\s/g, "").length;
  if (size(got.map((b) => b.r.map((x) => x.t).join("")).join("")) < size(text) * .95) got = text.split(/\r?\n/).filter((l) => l.trim()).map((t) => ({ s: "body", r: [{ t }] }));
  typeBlocks(got); tidy(); changed();
});
page.addEventListener("drop", (e) => { if (e.dataTransfer?.files.length) { e.preventDefault(); const f = e.dataTransfer.files[0]; if (/\.docx$/i.test(f.name)) void bringIn(f).catch((x) => say((x as Error).message, true)); else say("Only Word files (.docx) can be opened here.", true); } });
document.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
document.querySelectorAll<HTMLButtonElement>("#bar [data-do]").forEach((b) => b.addEventListener("click", () => { restore(); document.execCommand(b.dataset.do!); tidy(); changed(); }));
styleBox.addEventListener("change", () => {
  const to = styleBox.value;
  restore();
  const r = getSelection()!.getRangeAt(0);
  for (const p of page.children) if (r.intersectsNode(p)) p.className = to;
  changed();
});
nameBox.addEventListener("change", () => { if (nameBox.value.trim() !== was && (was || hasText())) { dirty = true; void save(); } });
$("new").addEventListener("click", () => void save().then((ok) => { if (!ok) return; show([], undefined); say("New draft. It is saved once you type."); void list(); page.focus(); }));
$("open").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", () => { const box = $<HTMLInputElement>("file"), f = box.files?.[0]; box.value = ""; if (f) void bringIn(f).catch((e) => say((e as Error).message, true)); });
$("pdf").addEventListener("click", () => void pdf());
$("to-record").addEventListener("click", (e) => { e.preventDefault(); void save().then((ok) => { if (ok) location.href = "workspace.html"; }); });

void (async () => {
  let last: string | null = null; // read before the blank page is shown, which clears it
  try { last = localStorage.getItem("draft"); } catch { /* start blank */ }
  show([], undefined);
  await startTools({
    paragraphs: async () => blocks().map((b) => ({ text: b.r.map((x) => x.t).join("") })),
    goTo: async (i) => { const p = page.children[i] as HTMLElement | undefined; page.querySelectorAll(".at").forEach((x) => x.classList.remove("at")); p?.classList.add("at"); p?.scrollIntoView({ block: "center", behavior: "smooth" }); },
    selection: async () => { const t = range && !range.collapsed ? range.toString() : ""; return t || (here()?.className.includes("heading") ? here()!.textContent ?? "" : ""); },
    insertCite: async (cite) => {
      restore();
      const s = getSelection()!, before = s.toString() || (s.anchorNode?.nodeType === Node.TEXT_NODE ? s.anchorNode.textContent!.slice(0, s.anchorOffset) : "");
      s.collapseToEnd();
      const m = cite.match(/^(.+?)(, .+)$/);
      type([...(before && !/\s$/.test(before) ? [{ t: " " }] : []), { t: "See", i: true }, { t: " " }, ...(m ? [{ t: m[1], i: true }, { t: `${m[2]}.` }] : [{ t: `${cite}.` }])]);
      tidy(); changed();
    },
    insertAfter: async (paragraphs) => {
      restore();
      const s = getSelection()!, p = paraOf(s.focusNode);
      if (p) { s.selectAllChildren(p); s.collapseToEnd(); }
      if (p?.textContent) document.execCommand("insertParagraph");
      typeBlocks(paragraphs.map((t) => ({ s: "body", r: [{ t }] })));
      tidy(); changed();
    },
  });
  const all = await list(), caps = await api<{ pdf?: boolean }>("/api/capabilities");
  if (!caps.pdf) { $<HTMLButtonElement>("pdf").disabled = true; $("pdf").title = "Making a PDF needs the Litigation Suite app."; }
  if (last && all.some((d) => d.name === last)) await openDraft(last); else say("Start typing, paste a draft, or open a Word file. Everything stays on this computer and saves as you type.");
})().catch((e) => say((e as Error).message, true));
