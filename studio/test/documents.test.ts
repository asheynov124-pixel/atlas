import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-docs-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';

const { ensureDirs } = await import('../src/server/config.ts');
const { db } = await import('../src/server/db.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { mock } = await import('../src/server/llm/mock.ts');
const F = await import('../src/server/docs/formula.ts');
const M = await import('../src/server/docs/model.ts');
const X = await import('../src/server/docs/export.ts');
const { parseMemoOutput, sceneToSkeleton } = await import('../src/server/docs/generate.ts');

// The run hub keeps finished runs in memory for 60s via a timer; don't wait for it.
after(() => setTimeout(() => process.exit(), 100).unref());

before(() => {
  ensureDirs();
  db();
  updateSettings({ models: { docs: 'mock:mock-1' } as any });
});

const wb = (cells: Record<string, any>, extra: any[] = []) =>
  F.createWorkbook([{ name: 'Sheet1', cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, { v }])) }, ...extra]);
const ev = (f: string, cells: Record<string, any> = {}) => wb(cells).evaluate('Sheet1', f);

test('formula: arithmetic and Excel precedence', () => {
  assert.equal(ev('=1+2*3'), 7);
  assert.equal(ev('=(1+2)*3'), 9);
  assert.equal(ev('=2^3^2'), 64); // left-associative in Excel
  assert.equal(ev('=-2^2'), 4); // unary minus binds tighter than ^
  assert.equal(ev('=10/4'), 2.5);
  assert.equal(ev('=50%*10'), 5);
  assert.equal(ev('="a"&"b"&1'), 'ab1');
  assert.equal(ev('=1+1=2'), true);
  assert.equal(ev('=3>=4'), false);
  assert.equal(ev('="abc"<>"ABC"'), false); // case-insensitive
});

test('formula: refs, ranges and aggregates', () => {
  const cells = { A1: 1, A2: 2, A3: '3', A4: 'x', B1: '=SUM(A1:A4)', B2: '=AVERAGE(A1:A2)', B3: '=COUNT(A1:A4)', B4: '=COUNTA(A1:A4)', B5: '=MAX(A:A)' };
  const w = wb(cells);
  assert.equal(w.value('Sheet1', 'B1'), 6); // numeric text counts as a number
  assert.equal(w.value('Sheet1', 'B2'), 1.5);
  assert.equal(w.value('Sheet1', 'B3'), 3);
  assert.equal(w.value('Sheet1', 'B4'), 4);
  assert.equal(w.value('Sheet1', 'B5'), 3);
  assert.equal(w.value('Sheet1', 'C9'), null);
});

test('formula: cross-sheet references (plain and quoted)', () => {
  const w = F.createWorkbook([
    { name: 'Sheet1', cells: { A1: { v: '=Inputs!B2*2' }, A2: { v: "='Cash Flow'!A1+1" }, A3: { v: '=SUM(Inputs!B1:B3)' } } },
    { name: 'Inputs', cells: { B1: { v: 1 }, B2: { v: 21 }, B3: { v: 3 } } },
    { name: 'Cash Flow', cells: { A1: { v: 99 } } },
  ]);
  assert.equal(w.value('Sheet1', 'A1'), 42);
  assert.equal(w.value('Sheet1', 'A2'), 100);
  assert.equal(w.value('Sheet1', 'A3'), 25);
  assert.equal(String(w.evaluate('Sheet1', '=Nope!A1')), '#REF!');
});

test('formula: lookups', () => {
  const cells = { A1: 'apple', B1: 1.2, A2: 'banana', B2: 0.5, A3: 'cherry', B3: 3, D1: 10, D2: 20, D3: 30, E1: 'low', E2: 'mid', E3: 'high' };
  const w = wb(cells);
  assert.equal(w.evaluate('Sheet1', '=VLOOKUP("banana",A1:B3,2,FALSE)'), 0.5);
  assert.equal(String(w.evaluate('Sheet1', '=VLOOKUP("kiwi",A1:B3,2,FALSE)')), '#N/A');
  assert.equal(w.evaluate('Sheet1', '=VLOOKUP(25,D1:E3,2)'), 'mid'); // approximate on sorted keys
  assert.equal(w.evaluate('Sheet1', '=VLOOKUP(5,D1:E3,2,TRUE)') instanceof F.FErr, true);
  assert.equal(w.evaluate('Sheet1', '=XLOOKUP("cherry",A1:A3,B1:B3)'), 3);
  assert.equal(w.evaluate('Sheet1', '=XLOOKUP("kiwi",A1:A3,B1:B3,"none")'), 'none');
  assert.equal(w.evaluate('Sheet1', '=XLOOKUP(25,D1:D3,E1:E3,,-1)'), 'mid'); // next smaller
  assert.equal(w.evaluate('Sheet1', '=XLOOKUP(25,D1:D3,E1:E3,,1)'), 'high'); // next larger
  assert.equal(w.evaluate('Sheet1', '=XLOOKUP("b*",A1:A3,B1:B3,,2)'), 0.5); // wildcard
  assert.equal(w.evaluate('Sheet1', '=INDEX(A1:B3,3,2)'), 3);
  assert.equal(w.evaluate('Sheet1', '=MATCH("banana",A1:A3,0)'), 2);
  assert.equal(w.evaluate('Sheet1', '=INDEX(B1:B3,MATCH("cherry",A1:A3,0))'), 3);
  assert.equal(String(w.evaluate('Sheet1', '=INDEX(A1:B3,9,1)')), '#REF!');
});

test('formula: conditional aggregates and logic', () => {
  const cells = { A1: 'east', B1: 10, A2: 'west', B2: 20, A3: 'east', B3: 30, A4: 'north', B4: 5 };
  const w = wb(cells);
  assert.equal(w.evaluate('Sheet1', '=SUMIF(A1:A4,"east",B1:B4)'), 40);
  assert.equal(w.evaluate('Sheet1', '=COUNTIF(B1:B4,">=10")'), 3);
  assert.equal(w.evaluate('Sheet1', '=AVERAGEIF(A1:A4,"<>east",B1:B4)'), 12.5);
  assert.equal(w.evaluate('Sheet1', '=COUNTIF(A1:A4,"*st")'), 3);
  assert.equal(w.evaluate('Sheet1', '=SUMIFS(B1:B4,A1:A4,"east",B1:B4,">15")'), 30);
  assert.equal(w.evaluate('Sheet1', '=IF(B1>5,"big","small")'), 'big');
  assert.equal(w.evaluate('Sheet1', '=IFS(B4>10,"a",B4>1,"b")'), 'b');
  assert.equal(w.evaluate('Sheet1', '=AND(B1>5,B2>5)'), true);
  assert.equal(w.evaluate('Sheet1', '=OR(B1>50,NOT(B2>50))'), true);
  // IF is lazy: the untaken branch's error doesn't leak.
  assert.equal(w.evaluate('Sheet1', '=IF(TRUE,1,1/0)'), 1);
});

test('formula: text, rounding, dates and finance', () => {
  assert.equal(ev('=ROUND(2.345,2)'), 2.35);
  assert.equal(ev('=ROUND(-2.5,0)'), -3);
  assert.equal(ev('=ABS(-4)'), 4);
  assert.equal(ev('=CONCAT("a",1,TRUE)'), 'a1TRUE');
  assert.equal(ev('=LEN("hello")'), 5);
  assert.equal(ev('=UPPER(LEFT("hello",2))&RIGHT("hello",3)'), 'HEllo');
  assert.equal(ev('=MID("abcdef",2,3)'), 'bcd');
  assert.equal(ev('=TRIM("  a   b ")'), 'a b');
  assert.equal(ev('=TEXT(1234.5,"$#,##0.00")'), '$1,234.50');
  assert.equal(ev('=TEXT(0.256,"0.0%")'), '25.6%');
  assert.equal(ev('=DATE(2026,1,15)'), 46037);
  assert.equal(ev('=YEAR(DATE(2026,1,15))'), 2026);
  assert.equal(ev('=MONTH(DATE(2026,12,31))'), 12);
  assert.equal(ev('=DAY(DATE(2026,3,1)-1)'), 28);
  assert.equal(ev('=TEXT(DATE(2026,7,4),"yyyy-mm-dd")'), '2026-07-04');
  assert.ok(typeof ev('=TODAY()') === 'number');
  const pmt = ev('=PMT(0.05/12,360,300000)') as number;
  assert.ok(Math.abs(pmt - -1610.46) < 0.01, `PMT ${pmt}`);
});

test('formula: errors and cycles', () => {
  assert.equal(String(ev('=1/0')), '#DIV/0!');
  assert.equal(String(ev('=FOO(1)')), '#NAME?');
  assert.equal(String(ev('=SUM(1,1/0)')), '#DIV/0!');
  assert.equal(String(ev('="a"+1')), '#VALUE!');
  assert.equal(ev('=IFERROR(1/0,"safe")'), 'safe');
  assert.equal(String(ev('=1+')), '#ERROR!');
  const w = wb({ A1: '=B1+1', B1: '=A1+1', C1: '=A1' });
  assert.equal(String(w.value('Sheet1', 'A1')), '#CIRC!');
  assert.equal(String(w.value('Sheet1', 'C1')), '#CIRC!');
  assert.equal(w.evaluate('Sheet1', '=ISERROR(A1)'), true);
  assert.ok(F.checkFormula('=SUM(A1:A3') !== null);
  assert.equal(F.checkFormula('=SUM(A1:A3)'), null);
});

test('formula: shifting relative references', () => {
  assert.equal(F.shiftFormula('=A1+$B$1+C$2+$D3', 1, 1), '=B2+$B$1+D$2+$D4');
  assert.equal(F.shiftFormula('=SUM(A1:A3)*"A1"', 2, 0), '=SUM(A3:A5)*"A1"');
  assert.equal(F.formatValue(1234.5, 'currency'), '$1,234.50');
  assert.equal(F.formatValue(0.075, 'percent'), '7.5%');
  assert.equal(F.formatValue(46037, 'date'), '01/15/2026');
});

test('normalizers repair junk model output', () => {
  const s = M.normalizeSlides({ theme: 'nope', slides: [{ layout: 'chart', title: 'x', chart: { labels: [] } }, { bullets: 'one\ntwo' }, null] });
  assert.equal(s.theme, 'midnight');
  assert.equal(s.slides[0].layout, 'bullets'); // chart without data degrades
  assert.deepEqual(s.slides[1].bullets, ['one', 'two']);
  assert.equal(s.slides.length, 3);
  const sh = M.normalizeSheet({ sheets: [{ name: 'A/B', cells: { a1: 5, ZZZZ9: 1, B2: { value: '=A1' } } }] });
  assert.equal(sh.sheets[0].name, 'AB');
  assert.deepEqual(sh.sheets[0].cells.A1, { v: 5 });
  assert.equal(sh.sheets[0].cells.B2.v, '=A1');
  assert.equal(M.normalizeAnimation({ html: 'nonsense' }).html, M.DEFAULT_ANIMATION);
  const memo = parseMemoOutput('---\nstyle: legal\nto: Partner\nre: Veil piercing\n---\n# Piercing the Veil\n\nBottom line.');
  assert.equal(memo.content.style, 'legal');
  assert.equal(memo.title, 'Piercing the Veil');
  assert.equal(memo.content.header?.to, 'Partner');
});

const isZip = (b: Buffer) => b[0] === 0x50 && b[1] === 0x4b;

test('exports produce valid Office files', async () => {
  const docx = await X.memoToDocx(
    { markdown: '# Title\n\nSome **bold** and *italic* and `code` [link](https://x.com).\n\n- a\n- b\n  - nested\n\n1. one\n2. two\n\n> quoted\n\n| h1 | h2 |\n|---|---|\n| a | b |\n', style: 'legal', header: { to: 'A', from: 'B', date: 'C', re: 'D' } },
    'Memo',
  );
  assert.ok(isZip(docx) && docx.length > 2000);
  const pptx = await X.slidesToPptx(
    M.normalizeSlides({
      theme: 'legal',
      slides: [
        { layout: 'title', title: 'Deck', subtitle: 'Sub' },
        { layout: 'chart', title: 'Spend fell', chart: { type: 'bar', labels: ['Q1', 'Q2'], series: [{ name: 'Spend', values: [10, 8] }] }, notes: 'Say this.' },
        { layout: 'two-column', title: 'Compare', left: ['a'], right: ['b'] },
        { layout: 'quote', quote: 'Q', attribution: 'Me' },
      ],
    }),
    'Deck',
  );
  assert.ok(isZip(pptx) && pptx.length > 5000);
  const xlsx = await X.sheetToXlsx(
    { sheets: [{ name: 'Model', cells: { A1: { v: 'Rev', bold: true }, B1: { v: 100, fmt: 'currency' }, B2: { v: '=B1*2', fmt: 'currency' } } }] },
    'Book',
  );
  assert.ok(isZip(xlsx) && xlsx.length > 3000);
  const csv = X.sheetToCsv({ sheets: [{ name: 'S', cells: { A1: { v: 'a,b' }, B1: { v: '=1+1' } } }] });
  assert.equal(csv, '"a,b",2\n');
  assert.match(X.slidesToHtml(M.normalizeSlides({ slides: [{ layout: 'chart', title: 'c', chart: { type: 'pie', labels: ['a', 'b'], series: [{ name: 's', values: [1, 3] }] } }] }), 'x'), /<svg/);
  assert.match(X.memoToHtml({ markdown: '# Hi', style: 'legal', header: { re: 'Thing' } }, 'x'), /MEMORANDUM/);
});

test('whiteboard skeleton round-trip compaction', () => {
  const sk = sceneToSkeleton({
    elements: [
      { id: 'r1', type: 'rectangle', x: 0, y: 0, width: 100, height: 50, backgroundColor: '#a5d8ff', fillStyle: 'solid' },
      { id: 't1', type: 'text', containerId: 'r1', text: 'Start', x: 5, y: 5, fontSize: 20 },
      { id: 'a1', type: 'arrow', x: 100, y: 25, width: 80, height: 0, startBinding: { elementId: 'r1' }, endBinding: { elementId: 'r2' } },
      { id: 'gone', type: 'rectangle', isDeleted: true, x: 0, y: 0, width: 1, height: 1 },
    ],
    appState: {},
    files: {},
  });
  assert.equal(sk.length, 2);
  assert.deepEqual(sk[0].label, { text: 'Start' });
  assert.deepEqual(sk[1].start, { id: 'r1' });
});

test('generate + AI edit end-to-end through the API (mock model)', async () => {
  const { Hono } = await import('hono');
  const { HttpError } = await import('../src/server/util.ts');
  const { router: docs } = await import('../src/server/routes/documents.ts');
  const router = new Hono();
  router.onError((err, c) => c.json({ error: err.message }, err instanceof HttpError ? (err.status as any) : 500));
  router.route('/', docs);
  const { getRun } = await import('../src/server/hub.ts');
  const waitRun = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const r = getRun(id);
      if (r && r.status !== 'running') return r;
      await new Promise((res) => setTimeout(res, 20));
    }
    throw new Error('run did not finish');
  };
  const call = (method: string, url: string, body?: any) =>
    router.request(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

  mock.reset();
  mock.push({ text: JSON.stringify({ title: 'Litigation budget', theme: 'legal', slides: [{ layout: 'title', title: 'Q1 budget' }, { layout: 'bullets', title: 'Spend is down', bullets: ['a', 'b'] }] }) });
  const g = await (await call('POST', '/generate', { type: 'slides', prompt: 'A deck about our budget' })).json();
  assert.ok(g.id && g.runId);
  const r = await waitRun(g.runId);
  assert.equal(r.status, 'done', r.error);
  const doc = await (await call('GET', `/${g.id}`)).json();
  assert.equal(doc.title, 'Litigation budget');
  assert.equal(doc.content.theme, 'legal');
  assert.equal(doc.content.slides.length, 2);

  // Memo streams markdown with front matter.
  mock.push({ text: '---\nstyle: modern\n---\n# Plain English\n\nBottom line first.' });
  const m = await (await call('POST', '/generate', { type: 'memo', prompt: 'memo' })).json();
  await waitRun(m.runId);
  const memo = await (await call('GET', `/${m.id}`)).json();
  assert.equal(memo.title, 'Plain English');

  // Malformed JSON gets one corrective retry.
  mock.push({ text: 'not json at all' }, { text: '{"title":"Fixed","sheets":[{"name":"S","cells":{"A1":{"v":"=1+1"}}}]}' });
  const s = await (await call('POST', '/generate', { type: 'sheet', prompt: 'sheet' })).json();
  const sr = await waitRun(s.runId);
  assert.equal(sr.status, 'done', sr.error);
  assert.equal((await (await call('GET', `/${s.id}`)).json()).title, 'Fixed');

  // AI edit snapshots the previous version.
  mock.push({ text: JSON.stringify({ theme: 'legal', slides: [{ layout: 'title', title: 'Q1 budget (revised)' }] }) });
  const e = await (await call('POST', `/${g.id}/ai`, { instruction: 'shorten to one slide' })).json();
  await waitRun(e.runId);
  const after = await (await call('GET', `/${g.id}`)).json();
  assert.equal(after.content.slides.length, 1);
  const versions = await (await call('GET', `/${g.id}/versions`)).json();
  assert.equal(versions.length, 1);
  const restored = await (await call('POST', `/${g.id}/versions/${versions[0].id}/restore`)).json();
  assert.equal(restored.content.slides.length, 2);

  // Exports through the route.
  const pptx = await call('GET', `/${g.id}/export/pptx`);
  assert.equal(pptx.status, 200);
  assert.ok(isZip(Buffer.from(await pptx.arrayBuffer())));
  const bad = await call('GET', `/${g.id}/export/xlsx`);
  assert.equal(bad.status, 400);
});
