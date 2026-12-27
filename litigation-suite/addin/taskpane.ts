// Word task pane: the tools, working on the open Word document.
import { startTools, type Finding, type Mark } from "./panel.ts";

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

async function addComments(shown: Finding[]) {
  await Word.run(async (ctx) => {
    const paras = ctx.document.body.paragraphs;
    paras.load("items");
    await ctx.sync();
    for (const f of shown) paras.items[f.para]?.getRange().insertComment(`[Litigation Suite] ${f.message}${f.passage ? `\n"${f.passage.slice(0, 500)}"` : ""}`);
    await ctx.sync();
  });
  return `${shown.length} comments added. Delete them before filing.`;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const field = (code: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${xml(code)} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const pkg = (body: string) => `<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage"><pkg:part pkg:name="/_rels/.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships></pkg:xmlData></pkg:part><pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document></pkg:xmlData></pkg:part></pkg:package>`;
const CATEGORIES: [number, string][] = [[1, "Cases"], [2, "Statutes"], [4, "Rules"], [6, "Regulations"]];

/** Mark each authority's first citation with Word's own TA field, then insert Word's table of authorities at the cursor. Word fills in the page numbers. */
async function insertTable(marks: Mark[]) {
  return Word.run(async (ctx) => {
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
    return `${done} citations marked and the table inserted at the cursor. Press F9 in the table to update page numbers.`;
  });
}

/** Put the citation after the sentence the lawyer selected, as a citation sentence of its own. */
async function insertCite(cite: string) {
  await Word.run(async (ctx) => {
    const sel = ctx.document.getSelection();
    sel.load("text");
    await ctx.sync();
    const lead = !sel.text ? "" : /\s$/.test(sel.text) ? "" : " ";
    sel.insertText(`${lead}See ${cite}.`, "End");
    await ctx.sync();
  });
}

Office.onReady(() => startTools({
  paragraphs: readParagraphs, goTo, insertCite, comment: addComments, insertTable,
  selection: () => Word.run(async (ctx) => { const s = ctx.document.getSelection(); s.load("text"); await ctx.sync(); return s.text; }),
  insertAfter: (paragraphs) => Word.run(async (ctx) => {
    let at: Word.Paragraph = ctx.document.getSelection().paragraphs.getLast();
    for (const text of paragraphs) at = at.insertParagraph(text, "After");
    await ctx.sync();
  }),
  token: () => Office.auth.getAccessToken({ allowSignInPrompt: true }),
}));
