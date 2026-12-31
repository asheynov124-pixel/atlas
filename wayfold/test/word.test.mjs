import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/load.mjs";

const { wordOf } = await import("../src/lib/word.ts");
const { docxText } = await import("../src/lib/docx.ts");

/** The files in it, read the way a zip is: from the list at the end. */
function open(bytes) {
  const v = new DataView(bytes.buffer);
  const dec = new TextDecoder();
  const files = {};
  let p = v.getUint32(bytes.length - 6, true);
  for (let n = v.getUint16(bytes.length - 12, true); n--; ) {
    const [size, name, at] = [v.getUint32(p + 24, true), v.getUint16(p + 28, true), v.getUint32(p + 42, true)];
    const from = at + 30 + v.getUint16(at + 26, true);
    files[dec.decode(bytes.subarray(p + 46, p + 46 + name))] = dec.decode(bytes.subarray(from, from + size));
    p += 46 + name;
  }
  return files;
}
const textOf = (xml) => [...xml.matchAll(/<w:t [^>]*>([^<]*)<\/w:t>|<w:footnoteReference w:id="(\d+)"\/>/g)].map((m) => (m[2] ? `{${m[2]}}` : m[1])).join("");
/** Every tag that opens is closed, in order. */
function whole(xml) {
  const open = [];
  for (const [, end, name, self] of xml.replace(/<\?.*?\?>/, "").matchAll(/<(\/?)([\w:]+)(?:\s+[\w:]+="[^"<]*")*\s*(\/?)>/g)) {
    if (end) assert.equal(open.pop(), name);
    else if (!self) open.push(name);
  }
  assert.deepEqual(open, []);
  assert.doesNotMatch(xml.replace(/<\/?[\w:?][^<>]*>/g, ""), /[<>]/);
}

const LABOR = { url: "https://nj.gov/wage_(law)", title: "Labor  Department", quote: "to $16.48" };
const FOX = { url: "https://fox.com/a?b=1&c=2", title: "" };
const one = "[1](https://nj.gov/wage_%28law%29)";
const two = "[2](https://fox.com/a?b=1&c=2)";

test("the numbers after claims become footnotes, after the full stop, and a page named again is short", async () => {
  const f = open(wordOf(`It rises ${one}. Tips rise too ${two} ${one}, they say.`, [LABOR, FOX]));
  assert.equal(textOf(f["word/document.xml"]), "It rises.{1} Tips rise too,{2}, {3} they say.");
  assert.match(textOf(f["word/footnotes.xml"]), /^ Labor Department, https:\/\/nj\.gov\/wage_\(law\) \(“to \$16\.48”\)\. https:\/\/fox\.com\/a\?b=1&amp;c=2\. Labor Department \(cited above\)\.$/);
  assert.match(f["word/_rels/footnotes.xml.rels"], /Target="https:\/\/fox\.com\/a\?b=1&amp;c=2" TargetMode="External"/);
});

test("whatever is in an answer, the file is sound and keeps the words", async () => {
  const md = "# A & B\n\nSome **bold *both*** `x < y` ~~no~~ [site](https://a.com/?x=1&y=2) [bad](javascript:alert(1)) <b>raw</b>\u0007 😀\n\n1. one\n   - in\n\n     more\n2. two\n\n> quoted\n\n```js\nif (a < b) {\n\treturn;\n}\n```\n\n| a | b |\n|:-:|--:|\n| 1 | **2** |\n| 3 |\n\n- [x] done\n- [ ] not\n\n![pic](https://a.com/p.png)\n\n---\n\nSee[^n].\n\n[^n]: A *note*.";
  const bytes = wordOf(md);
  const f = open(bytes);
  for (const [name, xml] of Object.entries(f)) assert.doesNotThrow(() => whole(xml), name);
  const text = await docxText(bytes.buffer);
  for (const words of ["A & B", "Some bold both x < y no site bad", "one", "more", "quoted", "if (a < b) {", "☒ done", "☐ not", "Image: pic", "A note."]) assert.ok(text.includes(words), words);
  assert.doesNotMatch(f["word/_rels/document.xml.rels"], /javascript/);
  assert.doesNotMatch(f["word/document.xml"], /\u0007/);
  assert.equal(f["word/document.xml"].match(/<w:tc>/g).length, 6, "a short row is filled up");
});

test("an address Word can't read is made one it can, or left as words", () => {
  const f = open(wordOf("[a](<https://a.com/x y|z?q=100%>) [b](https://) *it **both*** [`c`](https://a.com/ok)"));
  assert.deepEqual([...f["word/_rels/document.xml.rels"].matchAll(/Target="(http[^"]*)"/g)].map((m) => m[1]), ["https://a.com/x%20y%7Cz?q=100%25", "https://a.com/ok"]);
  assert.match(textOf(f["word/document.xml"]), /^a b it both c$/);
  assert.match(f["word/document.xml"], /<w:b\/><w:i\/>/);
  assert.match(f["word/document.xml"], /<w:rStyle [^>]*\/><w:rFonts/);
});

test("each numbered list counts by itself", () => {
  const f = open(wordOf("1. a\n2. b\n\nWords.\n\n5. c\n6. d"));
  assert.deepEqual([...f["word/numbering.xml"].matchAll(/<w:startOverride w:val="(\d+)"/g)].map((m) => m[1]), ["1", "5"]);
  assert.deepEqual([...f["word/document.xml"].matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]), ["2", "2", "3", "3"]);
});

test("the file says nothing about who made it", () => {
  const f = open(wordOf("Hello."));
  assert.ok(!Object.keys(f).some((n) => n.startsWith("docProps")));
  assert.doesNotMatch(Object.values(f).join(""), /wayfold|claude/i);
});
