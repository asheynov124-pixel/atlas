import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import "./helpers/load.mjs";

const { attach, fits } = await import("../src/lib/files.ts");
const { docxText } = await import("../src/lib/docx.ts");

/** A small zip, the way Word writes one. */
function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text, stored] of files) {
    const raw = Buffer.from(text);
    const data = stored ? raw : zlib.deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(stored ? 0 : 8, 10);
    row.writeUInt32LE(data.length, 20);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), data);
    list.push(row, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(at, 16);
  const b = Buffer.concat([...parts, ...list, end]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const p = (t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;

test("reads a Word document: paragraphs, tables, footnotes, and no deleted text", async () => {
  const body = `<w:document><w:body>${p("Tom &amp; Jerry &#8220;agree&#8221; &amp;lt;")}<w:p><w:r><w:t>Paid</w:t></w:r><w:del><w:r><w:delText>never</w:delText></w:r></w:del><w:r><w:footnoteReference w:id="2"/></w:r></w:p><w:tbl><w:tr><w:tc>${p("Rent")}</w:tc><w:tc>${p("$900")}</w:tc></w:tr></w:tbl></w:body></w:document>`;
  const text = await docxText(zip([["[Content_Types].xml", "<x/>", true], ["word/document.xml", body], ["word/footnotes.xml", `<w:footnotes><w:footnote w:id="2">${p("In cash.")}</w:footnote></w:footnotes>`]]));
  assert.match(text, /^Tom & Jerry “agree” &lt;\nPaid\[note 2\]\nRent \| \$900 \|/);
  assert.match(text, /Footnotes\n\[note 2\] In cash\.$/);
  assert.doesNotMatch(text, /never/);
});

test("something that isn't a Word document is refused, not garbled", async () => {
  assert.equal(await docxText(new TextEncoder().encode("hello").buffer), null);
  assert.equal(await docxText(zip([["other.xml", "<x/>"]])), null);
});

const ref = (id, size, kind = "pdf") => ({ id, name: `${id}.pdf`, kind, type: "application/pdf", size });
const load = async (id) => (id === "lost" ? null : `data-${id}`);

test("files go with their own message, and the newest get the room", async () => {
  const { messages, left } = await attach(
    [
      { role: "user", content: "old one", files: [ref("a", 2_000_000)] },
      { role: "assistant", content: "ok" },
      { role: "user", content: "new one", files: [ref("b", 3_000_000)] },
    ],
    load,
  );
  assert.deepEqual(left, ["a.pdf"]);
  assert.match(messages[0].content, /a\.pdf.*isn't available/);
  assert.equal(messages[0].files, undefined);
  assert.deepEqual(messages[2], { role: "user", content: "new one", files: [{ kind: "pdf", name: "b.pdf", type: "application/pdf", data: "data-b" }] });
});

test("a file that's gone from the device is named, not dropped silently", async () => {
  const { messages, left } = await attach([{ role: "user", content: "", files: [ref("lost", 10), ref("here", 10)] }], load);
  assert.deepEqual(left, ["lost.pdf"]);
  assert.equal(messages[0].files.length, 1);
});

test("one message can't take on more than a request can carry", () => {
  assert.ok(fits([ref("a", 1_900_000), ref("b", 1_900_000)]));
  assert.ok(!fits([ref("a", 2_000_000), ref("b", 1_900_000)]));
});
