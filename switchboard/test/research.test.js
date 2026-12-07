import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createApp } from '../server/index.js';
import { tempDir } from './helpers.js';
import {
  quoteAppears,
  researchEffort,
  researchRoute,
  conductResearch,
  verifyMemo,
  droppedLine,
  memoText,
  pagesFromAgent,
  fetchPages,
  chooseOpus,
  agentRequest,
  callAgent,
  vetUrl,
  isPrivateAddress,
  htmlToText,
  memoRequest,
  OPUS_ID,
} from '../server/research.js';

test('quoteAppears tolerates ellipses, brackets and curly quotes but not changed words', () => {
  const src = "The entity's action must be palpably unreasonable, a term that implies behavior patently unacceptable under any circumstance.";
  assert.equal(quoteAppears('palpably unreasonable . . . implies behavior patently unacceptable', src), true);
  assert.equal(quoteAppears('[T]he entity’s action must be palpably unreasonable', src), true);
  assert.equal(quoteAppears("the entity's action must be plainly unreasonable", src), false);
  assert.equal(quoteAppears('', src), false);
});

test('ordinary research is effort high, and xhigh only for an exhaustive pass', () => {
  assert.equal(researchEffort('How large is the specialty coffee market?'), 'high');
  assert.equal(researchEffort('Give me a deep, thorough briefing'), 'high');
  assert.equal(researchEffort('Do an exhaustive pass on the specialty coffee market'), 'xhigh');
  assert.equal(researchEffort('Run this at xhigh'), 'xhigh');
});

test('Statista, PitchBook, and CB Insights stay on Perplexity Computer', async () => {
  for (const question of ['Pull the Statista figure for US coffee', 'Check PitchBook for the series B', 'What does CB Insights say?', 'See CBInsights on this market']) {
    let called = false;
    const result = await conductResearch(question, { retrieve: () => { called = true; } });
    assert.equal(called, false, question);
    assert.equal(result.path, 'computer');
    assert.equal(result.memo, null);
    assert.match(result.note, /Perplexity Computer/);
    assert.match(result.note, /does not call those databases/);
  }
  const pitchBook = researchRoute('Help me write a pitch book for the client');
  assert.equal(pitchBook.path, 'agent');
  assert.equal(pitchBook.effort, 'high');
});

test('a quotation that is not in the fetched page is dropped, and the count sits on the memo', async () => {
  const page = 'The harbour opened in 1921 and took grain from the plains.';
  const calls = [];
  const result = await conductResearch('When did the harbour open?', {
    retrieve: async (_question, effort) => {
      calls.push(effort);
      return {
        output: [
          { type: 'search_results', results: [{ id: 1, url: 'https://example.com/harbour', title: 'Harbour', snippet: 'A search snippet is not the page. The harbour opened in 1899.' }] },
          { type: 'fetch_url_results', contents: [{ url: 'https://example.com/harbour', title: 'Harbour history', snippet: 'ignored once the page is fetched' }] },
        ],
      };
    },
    fetchPage: async () => page,
    write: async ({ pages }) => ({
      model: OPUS_ID,
      sentences: [
        {
          text: 'The harbour opened in 1921.',
          citations: [
            { pageId: pages[0].id, quote: 'The harbour opened in 1921' },
            { pageId: pages[0].id, quote: 'The harbour opened in 1899' },
          ],
        },
        {
          text: 'It was the largest port in the country.',
          citations: [{ pageId: pages[0].id, quote: 'It was the largest port in the country.' }],
        },
      ],
    }),
  });
  assert.deepEqual(calls, ['high']);
  assert.equal(result.memo.dropped, 2);
  assert.equal(result.memo.sentences.length, 1);
  assert.equal(result.memo.sentences[0].text, 'The harbour opened in 1921.');
  assert.equal(result.memo.sentences[0].citations.length, 1);
  assert.equal(result.memo.sentences[0].citations[0].quote, 'The harbour opened in 1921');
  assert.equal(result.memo.sentences[0].citations[0].url, 'https://example.com/harbour');
  const text = memoText({ question: 'When did the harbour open?', path: 'agent', effort: 'high', memo: result.memo });
  const quoteAt = text.indexOf('"The harbour opened in 1921"');
  const sentenceAt = text.indexOf('The harbour opened in 1921.');
  assert.ok(sentenceAt >= 0 && quoteAt > sentenceAt);
  assert.match(text, /2 quotations dropped/);
  assert.match(droppedLine(0), /^0 quotations dropped/);
});

test('a search snippet is not a fetched page, and a fetch_url snippet is', async () => {
  const snippetOnly = pagesFromAgent([
    { type: 'search_results', results: [{ id: 1, url: 'https://example.com/a', title: 'A', snippet: 'The harbour opened in 1921.' }] },
  ]);
  assert.equal(snippetOnly[0].fetched, '');
  const dropped = await fetchPages(snippetOnly, { fetchPage: async () => '' });
  assert.equal(dropped.length, 0);

  const fetched = pagesFromAgent([
    { type: 'fetch_url_results', contents: [{ url: 'https://example.com/a', title: 'A', snippet: 'The harbour opened in 1921 and took grain from the plains by rail every autumn.' }] },
  ]);
  const pages = await fetchPages(fetched, { fetchPage: async () => '' });
  assert.equal(pages.length, 1);
  const checked = verifyMemo({
    sentences: [{ text: 'The harbour opened in 1921.', citations: [{ pageId: 'p1', quote: 'The harbour opened in 1921' }] }],
  }, pages);
  assert.equal(checked.dropped, 0);
  assert.equal(checked.sentences[0].citations[0].title, 'A');
});

test('an exhaustive pass calls the Agent API at effort xhigh', async () => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    seen.push({ url: req.url, method: req.method, body });
    if (req.url === '/v1/agent') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'resp_1', status: 'queued', output: [] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'resp_1',
      status: 'completed',
      output: [{ type: 'search_results', results: [{ id: 1, url: 'https://example.com/a', title: 'A', snippet: 'no' }] }],
    }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await callAgent({
      apiKey: 'test-key',
      baseUrl: origin,
      question: 'Do an exhaustive pass on harbour trade',
      effort: researchEffort('Do an exhaustive pass on harbour trade'),
      sleep: async () => {},
    });
    assert.equal(response.status, 'completed');
    assert.equal(seen[0].body.effort, 'xhigh');
    assert.equal(seen[0].url, '/v1/agent');
    assert.deepEqual(seen[0].body.tools.map((tool) => tool.type), ['web_search', 'fetch_url']);
    assert.equal(seen[0].body.tools.some((tool) => /statista|pitchbook|cbinsights/i.test(tool.type)), false);
    assert.equal(seen[1].url, '/v1/responses/resp_1');
    const high = agentRequest('How large is the market?', 'high');
    assert.equal(high.effort, 'high');
    assert.throws(() => agentRequest('nope', 'fast'), /effort high/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Opus 5.5 is pinned when the live list returns it, and stays the default otherwise', () => {
  assert.equal(chooseOpus([{ id: 'claude-sonnet-5-5' }, { id: OPUS_ID }]), OPUS_ID);
  assert.equal(chooseOpus([{ id: 'claude-opus-5-5-20261201' }]), 'claude-opus-5-5-20261201');
  assert.equal(chooseOpus([{ id: 'claude-sonnet-5-5' }]), OPUS_ID);
  assert.equal(chooseOpus([]), OPUS_ID);
  const request = memoRequest({
    model: OPUS_ID,
    question: 'When did the harbour open?',
    pages: [{ id: 'p1', title: 'Harbour', url: 'https://example.com/a', fetched: 'The harbour opened in 1921.' }],
  });
  assert.equal(request.model, OPUS_ID);
  assert.deepEqual(request.thinking, { type: 'adaptive' });
  assert.match(request.messages[0].content, /pageId=p1/);
  assert.equal(JSON.stringify(request).includes('Statista'), true);
});

test('page fetches stay on public https addresses', async () => {
  assert.equal(isPrivateAddress('127.0.0.1'), true);
  assert.equal(isPrivateAddress('10.1.2.3'), true);
  assert.equal(isPrivateAddress('169.254.169.254'), true);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('::1'), true);
  await assert.rejects(vetUrl('http://example.com/a', async () => [{ address: '8.8.8.8' }]), /https/);
  await assert.rejects(vetUrl('https://169.254.169.254/latest', async () => [{ address: '169.254.169.254' }]), /not public/);
  await assert.rejects(vetUrl('https://intranet.example', async () => [{ address: '10.0.0.5' }]), /not public/);
  assert.equal(await vetUrl('https://example.com/a', async () => [{ address: '93.184.216.34' }]), 'https://example.com/a');
  const text = htmlToText('<p>The harbour opened in <b>1921</b>.</p><script>alert(1)</script>');
  assert.equal(quoteAppears('The harbour opened in 1921', text), true);
  assert.equal(text.includes('alert'), false);
});

test('the research route answers, and Computer does not call a provider', async (t) => {
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* static or empty */ }
    return { status: res.status, json };
  };
  assert.equal((await call('POST', '/api/research', { question: 'Statista revenue' })).status, 401);
  await call('POST', '/api/login', { password: app.auth.firstRunPassword });
  const missing = await call('POST', '/api/research', { question: 'When did the harbour open?' });
  assert.equal(missing.status, 400);
  assert.match(missing.json.error, /Perplexity/);
  const computer = await call('POST', '/api/research', { question: 'What does PitchBook list for this company?' });
  assert.equal(computer.status, 200);
  assert.equal(computer.json.thread.turns[0].path, 'computer');
  assert.equal(computer.json.thread.turns[0].memo, null);
  assert.match(computer.json.thread.turns[0].note, /Perplexity Computer/);
  const listed = await call('GET', '/api/research');
  assert.equal(listed.json.threads.length, 1);
  const removed = await call('DELETE', `/api/research/${computer.json.thread.id}`);
  assert.equal(removed.status, 200);
  assert.equal((await call('GET', '/api/research')).json.threads.length, 0);
});
