import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createApp } from '../server/index.js';
import { Store } from '../server/store.js';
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
  fetchPublicPage,
  chooseOpus,
  agentRequest,
  callAgent,
  vetUrl,
  isPrivateAddress,
  htmlToText,
  memoRequest,
  writeMemo,
  startResearch,
  getThread,
  stopResearch,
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
  const vetted = await vetUrl('https://example.com/a', async () => [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(vetted.href, 'https://example.com/a');
  assert.equal(vetted.address, '93.184.216.34');
  assert.equal(vetted.family, 4);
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

const HARBOUR = 'The harbour opened in 1921 and still stands on the same quay.';

function harbourOutput() {
  return {
    output: [{
      type: 'fetch_url_results',
      contents: [
        { url: 'https://example.com/a', title: 'Harbour', snippet: HARBOUR },
        { url: 'https://example.com/b', title: 'Quay', snippet: HARBOUR },
      ],
    }],
  };
}

function memoDraft() {
  return {
    model: OPUS_ID,
    sentences: [{ text: 'The harbour opened in 1921.', citations: [{ pageId: 'p1', quote: 'The harbour opened in 1921' }] }],
  };
}

async function waitFor(pred) {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > 2000) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('stopping while pages download does not save an empty memo', async (t) => {
  const dir = tempDir();
  const store = new Store(dir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let wrote = false;
  const box = { id: '' };
  const thread = await startResearch(store, null, 'When did the harbour open?', {
    retrieve: async () => harbourOutput(),
    fetchPage: async (url) => {
      if (url.endsWith('/b')) {
        while (!box.id) await new Promise((resolve) => setTimeout(resolve, 5));
        stopResearch(box.id);
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      }
      return HARBOUR;
    },
    write: async () => {
      wrote = true;
      return memoDraft();
    },
  });
  box.id = thread.id;
  await waitFor(() => getThread(store, thread.id).status !== 'running');
  const saved = getThread(store, thread.id);
  assert.equal(wrote, false);
  assert.equal(saved.status, 'error');
  assert.match(saved.error, /stopped/);
  assert.equal(saved.turns.at(-1).memo, null);
  await assert.rejects(
    () => conductResearch('When did the harbour open?', {
      signal: AbortSignal.abort(),
      retrieve: async () => harbourOutput(),
      fetchPage: async () => HARBOUR,
      write: async () => memoDraft(),
    }),
    (err) => err.name === 'AbortError',
  );
});

test('a poll during finish cannot replace the memo with a restart error', async (t) => {
  const dir = tempDir();
  const store = new Store(dir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let releaseWrite;
  const writeGate = new Promise((resolve) => { releaseWrite = resolve; });
  let writes = 0;
  const orig = store.write.bind(store);
  store.write = (rel, data) => {
    if (String(rel).startsWith('research/')) writes += 1;
    return orig(rel, data);
  };
  const thread = await startResearch(store, null, 'When did the harbour open?', {
    retrieve: async () => harbourOutput(),
    fetchPage: async () => HARBOUR,
    write: () => writeGate.then(() => memoDraft()),
  });
  await store.flush();
  const file = path.join(store.dir, 'research', `${thread.id}.json`);
  let releaseHold;
  const hold = new Promise((resolve) => { releaseHold = resolve; });
  store.queues.set(file, hold);
  releaseWrite();
  await waitFor(() => writes >= 2);
  const mid = getThread(store, thread.id);
  assert.equal(writes, 2);
  assert.equal(mid.status, 'done');
  assert.equal(mid.error, '');
  assert.match(mid.turns[0].memo.sentences[0].text, /1921/);
  releaseHold();
  await store.flush();
  const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(disk.status, 'done');
  assert.equal(disk.error, '');
  assert.match(disk.turns[0].memo.sentences[0].text, /1921/);
});

test('one failed refresh does not end polling', async () => {
  globalThis.window = globalThis.window || { matchMedia: () => ({ matches: false }) };
  const { startResearchPoll } = await import('../public/js/research.js');
  const seen = [];
  const queued = [];
  let reads = 0;
  const poll = startResearchPoll({
    getThread: async () => {
      reads += 1;
      if (reads === 1) throw new Error('The refresh failed.');
      if (reads === 2) return { status: 'running', progress: 'Writing the memo…' };
      return { status: 'done', turns: [{ memo: { sentences: [{ text: 'The harbour opened in 1921.' }] } }] };
    },
    onThread: (thread) => {
      seen.push(thread.status);
      return thread.status;
    },
    onError: () => {
      seen.push('error');
      return 'running';
    },
    isGone: () => false,
    schedule: (fn) => queued.push(fn),
  });
  poll();
  assert.equal(queued.length, 1);
  await queued.shift()();
  assert.deepEqual(seen, ['error']);
  assert.equal(queued.length, 1);
  await queued.shift()();
  assert.deepEqual(seen, ['error', 'running']);
  assert.equal(queued.length, 1);
  await queued.shift()();
  assert.equal(seen.at(-1), 'done');
  assert.equal(queued.length, 0);
});

test('a second lookup or a redirect to a private address does not connect', async (t) => {
  const calls = [];
  let location = '/latest';
  let status = 302;
  let body = '';
  let type = 'text/plain';
  t.mock.method(https, 'request', (options, callback) => {
    calls.push(options);
    const req = new EventEmitter();
    req.end = () => {
      const res = Readable.from(body ? [Buffer.from(body)] : []);
      res.statusCode = status;
      res.headers = { location, 'content-type': type };
      process.nextTick(() => callback(res));
    };
    req.destroy = () => req;
    return req;
  });

  let lookups = 0;
  const lookup = async (host) => {
    if (host === 'rebind.example') {
      lookups += 1;
      const address = lookups === 1 ? '203.0.113.40' : '127.0.0.1';
      return [{ address, family: 4 }];
    }
    if (host === 'metadata.example' || host === 'link.example') return [{ address: '169.254.169.254', family: 4 }];
    if (host === 'loop.example') return [{ address: '127.0.0.1', family: 4 }];
    if (host === 'lan.example') return [{ address: '10.1.2.3', family: 4 }];
    if (host === 'ula.example') return [{ address: 'fd00::1', family: 6 }];
    return [{ address: '10.0.0.8', family: 4 }];
  };

  status = 200;
  body = 'The harbour opened in 1921.';
  const page = await fetchPublicPage('https://rebind.example/story', { lookup });
  assert.equal(page, 'The harbour opened in 1921.');
  assert.equal(calls[0].hostname, 'rebind.example');
  assert.equal(calls[0].servername, 'rebind.example');
  const pinned = await new Promise((resolve, reject) => {
    calls[0].lookup('rebind.example', { all: true }, (err, rows) => (err ? reject(err) : resolve(rows[0].address)));
  });
  assert.equal(pinned, '203.0.113.40');

  const hits = [];
  const server = net.createServer((socket) => {
    hits.push(socket.remoteAddress);
    socket.destroy();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const outcome = await new Promise((resolve) => {
    const socket = net.connect({ host: 'rebind.example', port: server.address().port, lookup: calls[0].lookup });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve('timeout');
    }, 300);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve('connected');
    });
    socket.once('error', () => {
      clearTimeout(timer);
      resolve('error');
    });
  });
  assert.equal(hits.length, 0);
  assert.notEqual(outcome, 'connected');

  calls.length = 0;
  lookups = 0;
  status = 302;
  body = '';
  location = '/latest';
  const redirected = await fetchPublicPage('https://rebind.example/story', { lookup });
  assert.equal(redirected, '');
  assert.equal(calls.length, 1);
  const flipped = await lookup('rebind.example');
  assert.equal(flipped[0].address, '127.0.0.1');

  for (const target of [
    'https://127.0.0.1/secret',
    'https://10.1.2.3/secret',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/secret',
    'https://[fe80::1]/secret',
    'https://metadata.example/latest',
    'https://loop.example/secret',
    'https://lan.example/secret',
    'https://link.example/secret',
    'https://ula.example/secret',
  ]) {
    calls.length = 0;
    lookups = 0;
    location = target;
    const text = await fetchPublicPage('https://rebind.example/story', { lookup });
    assert.equal(text, '');
    assert.equal(calls.length, 1, target);
    const where = await new Promise((resolve, reject) => {
      calls[0].lookup(target, { all: true }, (err, rows) => (err ? reject(err) : resolve(rows[0].address)));
    });
    assert.equal(isPrivateAddress(where), false, target);
  }
});

test('a discarded page body cannot crash the process', async (t) => {
  t.mock.method(https, 'request', (_options, callback) => {
    const req = new EventEmitter();
    req.end = () => {
      const res = new Readable({ read() {} });
      res.statusCode = 302;
      res.headers = { location: 'https://169.254.169.254/latest' };
      const resume = res.resume.bind(res);
      res.resume = () => {
        resume();
        res.emit('error', new Error('socket reset'));
      };
      process.nextTick(() => callback(res));
    };
    req.destroy = () => req;
    return req;
  });
  const crashes = [];
  const onCrash = (err) => crashes.push(err);
  process.on('uncaughtException', onCrash);
  t.after(() => process.off('uncaughtException', onCrash));
  const text = await fetchPublicPage('https://rebind.example/story', {
    lookup: async () => [{ address: '203.0.113.40', family: 4 }],
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(text, '');
  assert.equal(crashes.length, 0);
});

test('a page larger than the cap still finishes', async (t) => {
  t.mock.method(https, 'request', (_options, callback) => {
    const req = new EventEmitter();
    req.end = () => {
      let sent = false;
      const res = new Readable({
        read() {
          if (sent) return;
          sent = true;
          this.push(Buffer.alloc(1_000_001, 0x61));
        },
      });
      res.statusCode = 200;
      res.headers = { 'content-type': 'text/plain' };
      process.nextTick(() => callback(res));
    };
    req.destroy = () => req;
    return req;
  });
  const text = await Promise.race([
    fetchPublicPage('https://rebind.example/big', {
      lookup: async () => [{ address: '203.0.113.40', family: 4 }],
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('capped read did not settle')), 500)),
  ]);
  assert.equal(text.length, 80_000);
  assert.match(text, /^a+$/);
});

test('a failed save does not leave the finished turn active', async (t) => {
  const dir = tempDir();
  const store = new Store(dir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let writes = 0;
  const orig = store.write.bind(store);
  store.write = (rel, data) => {
    if (String(rel).startsWith('research/')) {
      writes += 1;
      if (writes === 2) return Promise.reject(new Error('disk full'));
    }
    return orig(rel, data);
  };
  const thread = await startResearch(store, null, 'When did the harbour open?', {
    retrieve: async () => harbourOutput(),
    fetchPage: async () => HARBOUR,
    write: async () => memoDraft(),
  });
  const started = Date.now();
  let follow = null;
  while (!follow) {
    if (Date.now() - started > 2000) throw new Error('timed out');
    try {
      follow = await startResearch(store, thread.id, 'What else is known about the harbour?', {
        retrieve: async () => harbourOutput(),
        fetchPage: async () => HARBOUR,
        write: async () => memoDraft(),
      });
    } catch (err) {
      if (err.status !== 409) throw err;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  assert.equal(follow.id, thread.id);
  await waitFor(() => getThread(store, thread.id).status !== 'running');
  await store.flush();
});

test('the memo is written over a stream, and a cut-off memo says so', async () => {
  const sent = [];
  let stopReason = 'end_turn';
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    sent.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (value) => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`);
    const text = JSON.stringify(memoDraft());
    event({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: OPUS_ID, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } });
    event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: stopReason === 'max_tokens' ? text.slice(0, 20) : text } });
    event({ type: 'content_block_stop', index: 0 });
    event({ type: 'message_delta', delta: { stop_reason: stopReason }, usage: { output_tokens: 9 } });
    event({ type: 'message_stop' });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const ask = () => writeMemo({
    provider: { type: 'anthropic', baseUrl: `http://127.0.0.1:${server.address().port}`, apiKey: 'test-key' },
    model: OPUS_ID,
    question: 'When did the harbour open?',
    pages: [{ id: 'p1', title: 'Harbour', url: 'https://example.com/a', fetched: HARBOUR }],
  });
  try {
    const draft = await ask();
    assert.equal(draft.sentences[0].text, 'The harbour opened in 1921.');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].stream, true);
    assert.equal(sent[0].max_tokens, 32000);
    stopReason = 'max_tokens';
    await assert.rejects(ask(), /length limit/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
