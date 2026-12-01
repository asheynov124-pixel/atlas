import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-research-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
process.env.ATLAS_ALLOW_PRIVATE_FETCH = '1';

const { ensureDirs } = await import('../src/server/config.ts');
const { db } = await import('../src/server/db.ts');
const { updateSettings } = await import('../src/server/settings.ts');
const { mock } = await import('../src/server/llm/mock.ts');
const { ENGINES } = await import('../src/server/research/search.ts');
const { runResearch, extractClaims } = await import('../src/server/research/pipeline.ts');
const { quoteFound, chunk } = await import('../src/server/research/rank.ts');
const { findCitations, namesAgree } = await import('../src/server/research/citations.ts');
const { credibility } = await import('../src/server/research/credibility.ts');

const PAGES: Record<string, string> = {
  '/a': '<html><head><title>Statute of limitations in NJ</title></head><body><article><h1>Limitations</h1><p>' + 'Background text. '.repeat(30) + '</p><p>Under N.J.S.A. 2A:14-2, an action for personal injury must be commenced within two years after the cause of action accrued.</p><p>' + 'More context here. '.repeat(30) + '</p></article></body></html>',
  '/b': '<html><head><title>Discovery rule</title></head><body><article><p>' + 'Intro words. '.repeat(30) + '</p><p>The discovery rule can delay accrual until the injured party discovers, or reasonably should discover, the injury and its cause.</p><p>' + 'Filler sentence. '.repeat(30) + '</p></article></body></html>',
};
let server: http.Server;
let base = '';
before(async () => {
  ensureDirs(); db();
  server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(PAGES[req.url ?? ''] ?? 'nope'); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  ENGINES.unshift({
    id: 'fake', label: 'Fake', available: () => true,
    async search() { return [
      { title: 'Statute of limitations in NJ', url: `${base}/a`, snippet: 'two years', source: 'fake' },
      { title: 'Discovery rule', url: `${base}/b`, snippet: 'delay accrual', source: 'fake' },
    ]; },
  } as any);
  updateSettings({ research: { searchProviders: ['fake'], verifyClaims: true, maxSources: 5 } as any, models: { research: 'mock:mock-1', verifier: 'mock:mock-1', fast: 'mock:mock-1' } as any });
});
after(() => server.close());

test('quote matching tolerates typography and ellipses, rejects inventions', () => {
  const src = 'The court held that “a party’s failure to preserve evidence” — even negligently — warrants an adverse inference.';
  assert.ok(quoteFound(`"a party's failure to preserve evidence" - even negligently`, src));
  assert.ok(quoteFound('The court held that ... warrants an adverse inference', src));
  assert.ok(!quoteFound('The court held that spoliation is always sanctioned', src));
});

test('claims split on citation groups and survive legal abbreviations', () => {
  const ev = new Map([['E1', { id: 'E1', n: 1, text: 'x' }], ['E2', { id: 'E2', n: 2, text: 'y' }]]);
  const claims = extractClaims('**Bottom line**: Intro without cite. In Smith v. Jones, 123 N.J. 456 (1991), the Court adopted the rule [E1]. It applies broadly [E1][E2].\n- A bullet fact [E2]', ev as any);
  assert.equal(claims.length, 3);
  assert.equal(claims[0].text, 'In Smith v. Jones, 123 N.J. 456 (1991), the Court adopted the rule.');
  assert.deepEqual(claims[1].evidenceIds, ['E1', 'E2']);
  assert.equal(claims[2].text, 'A bullet fact');
});

test('case citation finder pairs names with cites; name agreement', () => {
  const f = findCitations('See Mata v. Avianca, Inc., 678 F. Supp. 3d 443 (S.D.N.Y. 2023) and Brill v. Guardian Life Ins. Co. of Am., 142 N.J. 520 (1995).');
  assert.equal(f.length, 2);
  assert.equal(f[0].citation, '678 F. Supp. 3d 443');
  assert.match(f[1].claimedName ?? '', /Brill v\. Guardian/);
  assert.ok(namesAgree('Brill v. Guardian Life', 'Brill v. Guardian Life Insurance Co. of America'));
  assert.ok(!namesAgree('Smith v. Jones', 'Brill v. Guardian Life Insurance Co.'));
});

test('credibility tiers', () => {
  assert.equal(credibility('https://www.njcourts.gov/x').tier, 'A');
  assert.equal(credibility('https://www.reuters.com/x').tier, 'B');
  assert.equal(credibility('https://www.reddit.com/r/law').tier, 'D');
  assert.equal(credibility('https://example.com').tier, 'C');
});

test('chunking keeps passages bounded', () => {
  const parts = chunk('Sentence one is here. '.repeat(400));
  assert.ok(parts.length > 3 && parts.every((p) => p.length <= 1200));
});

test('end-to-end: plan, search, read, write, verify, catch a fabricated quote, revise', async () => {
  mock.reset();
  mock.push(
    { text: JSON.stringify({ interpretation: 'NJ PI limitations', subQuestions: ['What is the period?', 'When does it start?'], queries: [{ q: 'nj personal injury statute of limitations' }], recencyDays: null }) },
    (req) => {
      const ev = JSON.stringify(req.messages);
      assert.match(ev, /two years after the cause of action accrued/);
      const e1 = ev.match(/\[(E\d+)\][^"]*?statute of limitations/i)?.[1] ?? 'E1';
      return { text: `**Bottom line**: Personal-injury claims in New Jersey must be filed within two years [E1]. The discovery rule can delay accrual [E2]. Punitive damages are capped at ten million dollars [E1].` };
    },
    (req) => {
      const t = JSON.stringify(req.messages);
      assert.match(t, /claim id/);
      return { text: JSON.stringify({ results: [
        { id: 'C1', verdict: 'supported', quote: 'an action for personal injury must be commenced within two years after the cause of action accrued' },
        { id: 'C2', verdict: 'supported', quote: 'The discovery rule delays all claims forever' },
        { id: 'C3', verdict: 'unsupported', quote: '', note: 'Evidence says nothing about punitive damages.' },
      ] }) };
    },
    { text: JSON.stringify({ fixes: [{ id: 'C3', replacement: '' }] }) },
    { text: JSON.stringify({ questions: ['What tolls the period?'] }) },
  );
  const stages: string[] = [];
  const r = await runResearch({ query: 'NJ personal injury statute of limitations', mode: 'quick', pack: 'web' }, { stage: (s) => stages.push(s) });
  assert.deepEqual(stages.slice(0, 4), ['plan', 'search', 'read', 'write']);
  assert.ok(stages.includes('verify') && stages.includes('revise'));
  assert.equal(r.sources.filter((s) => s.read).length, 2);
  assert.doesNotMatch(r.answer, /ten million/);
  assert.match(r.answer, /\[1\]/);
  const c1 = r.claims.find((c) => /two years/.test(c.text))!;
  assert.equal(c1.verdict, 'supported');
  assert.equal(c1.quoteVerified, true);
  const c2 = r.claims.find((c) => /discovery rule/i.test(c.text))!;
  assert.equal(c2.verdict, 'partial', 'invented quote downgrades supported → partial');
  assert.equal(c2.quoteVerified, false);
  assert.ok(r.trust.score > 0 && r.trust.score <= 100);
  assert.deepEqual(r.followUps, ['What tolls the period?']);
});

test('verifier that skips a claim gets one retry for just that claim', async () => {
  mock.reset();
  mock.push(
    { text: JSON.stringify({ interpretation: 'x', subQuestions: ['a'], queries: [{ q: 'nj limitations' }], recencyDays: null }) },
    { text: 'Claims must be filed within two years [E1]. The discovery rule can delay accrual [E2].' },
    { text: JSON.stringify({ results: [{ id: 'C1', verdict: 'supported', quote: 'must be commenced within two years after the cause of action accrued' }] }) },
    (req) => {
      const t = JSON.stringify(req.messages);
      assert.match(t, /C2/);
      assert.doesNotMatch(t, /claim id=\\"C1\\"/);
      return { text: JSON.stringify({ results: [{ id: 'C2', verdict: 'supported', quote: 'The discovery rule can delay accrual until the injured party discovers' }] }) };
    },
    { text: JSON.stringify({ questions: [] }) },
  );
  const r = await runResearch({ query: 'nj limitations', mode: 'quick', pack: 'web' });
  assert.equal(r.claims.length, 2);
  assert.ok(r.claims.every((c) => c.verdict !== 'unchecked'), 'retry produced a verdict for every claim');
});
