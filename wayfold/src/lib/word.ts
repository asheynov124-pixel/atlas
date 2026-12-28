// An answer as a Word document. A .docx is a zip file of XML, so it is written here, on this device: nothing is sent
// anywhere, and the file says nothing about you or how it was made.

import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Source } from "./kept";
import { samePage } from "./pages";

type Node = { type: string; value?: string; url?: string; alt?: string | null; depth?: number; ordered?: boolean | null; start?: number | null; checked?: boolean | null; align?: (string | null)[] | null; identifier?: string; children?: Node[] };

/* ---------- XML ---------- */

const NOT_XML = /[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;
const esc = (s: string) => s.replace(NOT_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const DOC = "application/vnd.openxmlformats-officedocument.wordprocessingml";
export const WORD = `${DOC}.document`;

const ORDER = ["rStyle", "rFonts", "b", "i", "strike", "vertAlign"]; // Word wants them this way round
const looks = (props: string) => ORDER.map((k) => new RegExp(`<w:${k}[ /][^>]*>`).exec(props)?.[0] ?? "").join("");

/** Words with a tab or a new line in them. */
const run = (text: string, props = "") =>
  text
    .split(/(\t|\n)/)
    .filter(Boolean)
    .map((t) => `<w:r>${props && `<w:rPr>${looks(props)}</w:rPr>`}${t === "\t" ? "<w:tab/>" : t === "\n" ? "<w:br/>" : `<w:t xml:space="preserve">${esc(t)}</w:t>`}</w:r>`)
    .join("");
const para = (inside: string, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inside}</w:p>`;
const styled = (style: string) => `<w:pStyle w:val="${style}"/>`;

/* ---------- looks: a plain letter-size page in Times New Roman 12 ---------- */

const FONT = (f: string) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`;
const MONO = FONT("Courier New");
const style = (id: string, name: string, p: string, r = "", more = '<w:basedOn w:val="Normal"/><w:qFormat/>', type = "paragraph") => `<w:style w:type="${type}"${/^(Code|TableText)$/.test(id) ? ' w:customStyle="1"' : ""} w:styleId="${id}"><w:name w:val="${name}"/>${more}${p && `<w:pPr>${p}</w:pPr>`}${r && `<w:rPr>${r}</w:rPr>`}</w:style>`;
const heading = (n: number, size: number, before: number, extra = "") => style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/>${extra}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`, '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>');
const STYLES = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${FONT("Times New Roman")}<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${[
  style("Normal", "Normal", "", "", "<w:qFormat/>").replace("<w:style ", '<w:style w:default="1" '),
  heading(1, 32, 320),
  heading(2, 28, 280),
  heading(3, 24, 240),
  heading(4, 24, 200, "<w:i/>"),
  style("ListParagraph", "List Paragraph", '<w:spacing w:after="80"/>'),
  style("Quote", "Quote", '<w:ind w:left="720" w:right="720"/>'),
  style("Code", "Code", '<w:keepLines/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:line="240" w:lineRule="auto"/>', `${MONO}<w:sz w:val="20"/><w:szCs w:val="20"/>`),
  style("TableText", "Table Text", '<w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="22"/><w:szCs w:val="22"/>'),
  style("FootnoteText", "footnote text", '<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="20"/><w:szCs w:val="20"/>'),
  style("FootnoteReference", "footnote reference", "", '<w:vertAlign w:val="superscript"/>', "", "character"),
  style("Hyperlink", "Hyperlink", "", '<w:color w:val="0563C1"/><w:u w:val="single"/>', "", "character"),
].join("")}</w:styles>`;

const DEEP = 9; // levels a list can have in Word
const levels = (kind: "bullet" | "number") =>
  Array.from({ length: DEEP }, (_, i) => {
    const mark = kind === "bullet" ? ["•", "–", "▪"][i % 3] : `%${i + 1}.`;
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${kind === "bullet" ? "bullet" : ["decimal", "lowerLetter", "lowerRoman"][i % 3]}"/><w:lvlText w:val="${mark}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
  }).join("");

/* ---------- the answer ---------- */

/** An address Word will take, or nothing: one it can't read makes it call the whole file damaged. */
function address(url: string): string | undefined {
  if (!/^(https?:|mailto:)/i.test(url) || !URL.canParse(url)) return;
  return new URL(url).href.replace(/%(?![\da-f]{2})/gi, "%25").replace(/[^\w\-.~:/?#@!$&'()*+,;=%]/g, encodeURIComponent);
}

/** Links in one part of the document. Word keeps their addresses in a file of their own. */
class Links {
  private urls: string[] = [];
  id(url: string): string {
    const at = this.urls.indexOf(url);
    return `link${at >= 0 ? at + 1 : this.urls.push(url)}`;
  }
  file(also = ""): string {
    return `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${also}${this.urls.map((u, i) => `<Relationship Id="link${i + 1}" Type="${REL}/hyperlink" Target="${esc(u)}" TargetMode="External"/>`).join("")}</Relationships>`;
  }
}

type Where = { links: Links; props: string; notes: boolean }; // props: bold and the like, so far. notes: a footnote can go here

function write(text: string, sources: Source[]): Record<string, string> {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(text) as Node;
  const body = new Links();
  const under = new Links();
  const notes: string[] = [];
  const lists: string[] = []; // each numbered list counts by itself
  const defined = new Map<string, Node>(); // addresses and notes given further down
  const define = (n: Node) => {
    if (n.type === "definition" || n.type === "footnoteDefinition") defined.set(`${n.type}:${n.identifier}`, n);
    n.children?.forEach(define);
  };
  define(tree);

  const link = (url: string, inside: string, links: Links) => {
    const at = address(url);
    return at ? `<w:hyperlink r:id="${links.id(at)}">${inside}</w:hyperlink>` : inside;
  };
  function note(inside: string): string {
    notes.push(`<w:footnote w:id="${notes.length + 1}">${para(`<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>${run(" ")}${inside}`, styled("FootnoteText"))}</w:footnote>`);
    return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${notes.length}"/></w:r>`;
  }
  const cited = new Set<string>();
  /** What stands under a numbered source: the page's name, its address and the words the claim rests on. The next time, only its name. */
  function source(url: string): string {
    const s = sources.find((x) => samePage(x.url, url));
    const at = s?.url ?? url;
    const name = s?.title.replace(/\s+/g, " ").trim();
    const linked = (t: string) => link(at, run(t, '<w:rStyle w:val="Hyperlink"/>'), under);
    if (cited.has(at)) return `${linked(name || at)}${run(" (cited above).")}`;
    cited.add(at);
    return `${run(name ? `${name}, ` : "")}${linked(at)}${run(s?.quote ? ` (“${s.quote}”).` : ".")}`;
  }

  const words = (n: Node): string => n.value ?? (n.children ?? []).map(words).join("");
  /** Notes go after the full stop or comma, as in print, and without the space Markdown needs before a number. */
  function inPrint(nodes: Node[]): Node[] {
    const out = nodes.map((n) => ({ ...n }));
    for (let i = 0; i < out.length; i++) {
      if (!isMark(out[i])) continue;
      const from = i;
      while (out[i + 1] && (isMark(out[i + 1]) || (/^ +$/.test(out[i + 1].value ?? "") && out[i + 2] && isMark(out[i + 2])))) i++;
      const before = out[from - 1];
      const after = out[i + 1];
      const stop = after?.type === "text" ? (/^[.,;:!?]+["”’']?/.exec(after.value!)?.[0] ?? "") : "";
      if (before?.type === "text") before.value = before.value!.replace(/ +$/, "") + stop;
      else if (stop) out.splice(from, 0, { type: "text", value: stop }), i++;
      if (stop) after.value = after.value!.slice(stop.length);
      const marks = out.slice(from, i + 1).filter(isMark);
      out.splice(from, i + 1 - from, ...marks.flatMap((m, k) => (k ? [{ type: "comma" }, m] : [m])));
      i = from + 2 * marks.length - 2;
    }
    return out;
  }
  function inline(nodes: Node[] = [], w: Where): string {
    return (w.notes ? inPrint(nodes) : nodes)
      .map((n) => {
        const more = (props: string) => inline(n.children, { ...w, props: w.props + props });
        switch (n.type) {
          case "text":
            return run(n.value!, w.props);
          case "comma": // between two notes, or 2 and 3 would read as 23
            return run(", ", '<w:vertAlign w:val="superscript"/>');
          case "strong":
            return more("<w:b/>");
          case "emphasis":
            return more("<w:i/>");
          case "delete":
            return more("<w:strike/>");
          case "inlineCode":
            return run(n.value!, MONO + w.props);
          case "break":
            return "<w:r><w:br/></w:r>";
          case "html":
            return /^<br\s*\/?>$/i.test(n.value!) ? "<w:r><w:br/></w:r>" : run(n.value!, w.props);
          case "image":
            return link(n.url!, run(`Image${n.alt ? `: ${n.alt}` : ""}`, `<w:rStyle w:val="Hyperlink"/>${w.props}`), w.links);
          case "link":
          case "linkReference": {
            const url = n.url ?? defined.get(`definition:${n.identifier}`)?.url;
            if (!url) return more("");
            if (w.notes && isMark(n)) return note(source(url));
            return link(url, inline(n.children, { ...w, props: `<w:rStyle w:val="Hyperlink"/>${w.props}` }), w.links);
          }
          case "footnoteReference": {
            const d = defined.get(`footnoteDefinition:${n.identifier}`);
            return d && w.notes ? note((d.children ?? []).map((p) => inline(p.children, { links: under, props: "", notes: false })).join(run(" "))) : "";
          }
          default:
            return n.children ? more("") : run(n.value ?? "", w.props);
        }
      })
      .join("");
  }
  const isMark = (n: Node) => /^link(Reference)?$/.test(n.type) && /^\d{1,2}$/.test(words(n)) && /^https?:/i.test(n.url ?? defined.get(`definition:${n.identifier}`)?.url ?? "");

  /** One block. `look`: what its paragraphs carry. `depth`: how far into lists it is. */
  function block(n: Node, look: string, depth: number): string {
    const plain: Where = { links: body, props: "", notes: true };
    switch (n.type) {
      case "heading":
        return para(inline(n.children, plain), styled(`Heading${Math.min(4, n.depth!)}`));
      case "paragraph":
        return para(inline(n.children, plain), look);
      case "blockquote":
        return blocks(n.children, depth ? look : styled("Quote"), depth);
      case "code":
        return para(run(n.value!), styled("Code"));
      case "thematicBreak":
        return para("", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr>');
      case "html":
        return para(run(n.value!), look);
      case "list": {
        const level = Math.min(depth, DEEP - 1);
        let num = 1; // the bullets
        if (n.ordered) {
          lists.push(`<w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${n.start ?? 1}"/></w:lvlOverride>`);
          num = lists.length + 1;
        }
        const mine = `${styled("ListParagraph")}<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`;
        const rest = `${styled("ListParagraph")}<w:ind w:left="${720 + level * 360}"/>`;
        return (n.children ?? [])
          .map((item) => {
            const tick = item.checked === true ? run("☒ ") : item.checked === false ? run("☐ ") : "";
            const [head, ...tail] = item.children ?? [];
            const starts = head?.type === "paragraph";
            return para(tick + (starts ? inline(head.children, plain) : ""), mine) + blocks(starts ? tail : item.children, rest, depth + 1);
          })
          .join("");
      }
      case "table": {
        const wide = Math.max(1, ...(n.children ?? []).map((r) => r.children?.length ?? 0));
        const side = (k: string) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`;
        const rows = (n.children ?? []).map((row, i) => {
          const cells = Array.from({ length: wide }, (_, c) => {
            const jc = n.align?.[c];
            const inside = inline(row.children?.[c]?.children, { ...plain, props: i ? "" : "<w:b/>" });
            return `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(9360 / wide)}" w:type="dxa"/>${i ? "" : '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>'}</w:tcPr>${para(inside, styled("TableText") + (jc ? `<w:jc w:val="${jc}"/>` : ""))}</w:tc>`;
          });
          return `<w:tr><w:trPr><w:cantSplit/>${i ? "" : "<w:tblHeader/>"}</w:trPr>${cells.join("")}</w:tr>`;
        });
        const table = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(side).join("")}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${Math.floor(9360 / wide)}"/>`.repeat(wide)}</w:tblGrid>${rows.join("")}</w:tbl>`;
        return table + para("", '<w:spacing w:after="80" w:line="240" w:lineRule="auto"/>'); // Word joins two tables with nothing between them
      }
      case "definition":
      case "footnoteDefinition":
        return "";
      default:
        return n.children ? blocks(n.children, look, depth) : "";
    }
  }
  const blocks = (nodes: Node[] = [], look = "", depth = 0) => nodes.map((n) => block(n, look, depth)).join("");

  const main = blocks(tree.children) || para("");
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  const part = (name: string, type: string) => `<Override PartName="/word/${name}.xml" ContentType="${DOC}.${type}+xml"/>`;
  const rule = (id: number, type: string, tag: string) => `<w:footnote w:type="${type}" w:id="${id}">${para(`<w:r><w:${tag}/></w:r>`, '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>')}</w:footnote>`;
  return {
    "[Content_Types].xml": `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${part("document", "document.main")}${part("styles", "styles")}${part("numbering", "numbering")}${part("footnotes", "footnotes")}${part("settings", "settings")}</Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel("doc", "officeDocument", "word/document.xml")}</Relationships>`,
    "word/document.xml": `${HEAD}<w:document ${W}><w:body>${main}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/_rels/document.xml.rels": body.file(rel("styles", "styles", "styles.xml") + rel("numbering", "numbering", "numbering.xml") + rel("footnotes", "footnotes", "footnotes.xml") + rel("settings", "settings", "settings.xml")),
    "word/styles.xml": STYLES,
    "word/numbering.xml": `${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels("bullet")}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels("number")}</w:abstractNum>${['<w:abstractNumId w:val="0"/>', ...lists].map((x, i) => `<w:num w:numId="${i + 1}">${x}</w:num>`).join("")}</w:numbering>`,
    "word/footnotes.xml": `${HEAD}<w:footnotes ${W}>${rule(-1, "separator", "separator")}${rule(0, "continuationSeparator", "continuationSeparator")}${notes.join("")}</w:footnotes>`,
    "word/_rels/footnotes.xml.rels": under.file(),
    "word/settings.xml": `${HEAD}<w:settings ${W}><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  };
}

/* ---------- the zip ---------- */

let table: Uint32Array | undefined;
function crc(data: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  let c = 0xffffffff;
  for (const b of data) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Files in a zip, stored as they are. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const all = Object.entries(files).map(([name, text]) => ({ name: enc.encode(name), data: enc.encode(text), at: 0, sum: 0 }));
  const size = all.reduce((n, f) => n + 76 + 2 * f.name.length + f.data.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (...ns: number[]) => ns.forEach((n) => (view.setUint16(p, n, true), (p += 2)));
  const u32 = (...ns: number[]) => ns.forEach((n) => (view.setUint32(p, n, true), (p += 4)));
  const put = (b: Uint8Array) => (out.set(b, p), (p += b.length));
  const about = (f: (typeof all)[number]) => {
    u16(20, 0x0800, 0, 0, 0x21); // version 2.0, names in UTF-8, stored, and the first day a zip can hold
    u32(f.sum, f.data.length, f.data.length);
    u16(f.name.length, 0);
  };
  for (const f of all) {
    f.at = p;
    f.sum = crc(f.data);
    u32(0x04034b50);
    about(f);
    put(f.name);
    put(f.data);
  }
  const from = p;
  for (const f of all) {
    u32(0x02014b50);
    u16(20);
    about(f);
    u16(0, 0, 0);
    u32(0, f.at);
    put(f.name);
  }
  const length = p - from;
  u32(0x06054b50);
  u16(0, 0, all.length, all.length);
  u32(length, from);
  u16(0);
  return out;
}

/** An answer, in Markdown, as a Word document. The numbers after its claims become footnotes. */
export const wordOf = (text: string, sources: Source[] = []) => zip(write(text, sources));
