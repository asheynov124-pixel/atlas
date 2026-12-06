import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { buildDocx, zip } from '../public/js/docx.js';

const { marked } = createRequire(import.meta.url)('marked');
const lexer = (text) => marked.lexer(text, { gfm: true, breaks: true });

// Reads a stored (uncompressed) zip back: { name: text }, checking each checksum.
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, 'end-of-archive record');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50, 'directory entry');
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = Buffer.from(bytes.subarray(at + 46, at + 46 + nameLen)).toString('utf8');
    const data = bytes.subarray(offset + 30 + nameLen, offset + 30 + nameLen + size);
    assert.equal(zlib.crc32(data), crc, `checksum of ${name}`);
    files[name] = Buffer.from(data).toString('utf8');
    at += 46 + nameLen;
  }
  return files;
}

// Every opening tag has its closing tag, in order.
function assertWellFormed(xml, name) {
  const stack = [];
  for (const m of xml.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([\w:]+)((?:"[^"]*"|[^>"])*?)(\/?)>/g)) {
    if (m[4]) continue;
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: </${m[2]}> closes the right element`);
    else stack.push(m[2]);
  }
  assert.deepEqual(stack, [], `${name}: every element is closed`);
}

test('Word export: a valid package that keeps the structure of the conversation', () => {
  const markdown = [
    '## Standard of review & "plain error"',
    'A **bold** point, *italic*, `code <x>` and a [link](https://example.com/a?b=1&c=2), plus a [bad link](javascript:alert(1)).',
    '1. First\n2. Second\n   - nested\n3. Third',
    '> A quoted holding.',
    '```sh\ndf -h | sort <in >out\n```',
    '| Factor | Weight |\n|---|---|\n| Prejudice | High |',
    '- [x] done\n- [ ] todo',
    'Bell \u0007 and <script>alert(1)</script>',
  ].join('\n\n');
  const bytes = buildDocx(
    { title: 'Design review', subtitle: 'Round table', sections: [{ label: 'Moderator', markdown: 'Argue it.' }, { label: 'Builder · model-a', markdown }, { heading: 'Document', markdown: 'Body.' }] },
    lexer,
  );
  const files = unzip(bytes);
  assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels']);
  for (const [name, xml] of Object.entries(files)) assertWellFormed(xml, name);

  const doc = files['word/document.xml'];
  assert.match(doc, /<w:pStyle w:val="Title"\/>.*Design review/);
  assert.match(doc, /<w:pStyle w:val="Speaker"\/>.*Builder · model-a/);
  assert.match(doc, /<w:pStyle w:val="Heading3"\/>/, 'a ## heading sits below the document title and part headings');
  assert.match(doc, /<w:b\/><\/w:rPr><w:t xml:space="preserve">bold<\/w:t>/);
  assert.match(doc, /code &lt;x&gt;/);
  assert.match(doc, /<w:tbl>.*Prejudice.*<\/w:tbl>/);
  assert.match(doc, /☑ .*done/);
  assert.ok(!doc.includes('\u0007'), 'characters XML forbids are dropped');
  assert.match(doc, /&lt;script&gt;/, 'raw HTML stays visible as text');

  // The ordered list restarts its own numbering; the nested bullet is one level in.
  assert.match(doc, /<w:ilvl w:val="1"\/>/);
  assert.match(files['word/numbering.xml'], /<w:startOverride w:val="1"\/>/);

  // Only web links become clickable.
  const rels = files['word/_rels/document.xml.rels'];
  assert.match(rels, /Target="https:\/\/example\.com\/a\?b=1&amp;c=2" TargetMode="External"/);
  assert.ok(!rels.includes('javascript:'));
});

test('zip: an empty file list still yields a readable archive', () => {
  assert.deepEqual(unzip(zip([])), {});
});
