// The shared document is one text that several open pages can edit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp } from '../server/index.js';
import { tempDir } from './helpers.js';

async function setup(t) {
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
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
    return { status: res.status, text, json: text ? JSON.parse(text) : null };
  };
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await call('POST', '/api/login', { password: app.auth.firstRunPassword });
  const conv = app.engine.createConversation('cowrite', { model: { providerId: 'p_none00000', id: 'none' } });
  return { app, call, conv, doc: `/api/conversations/${conv.id}/doc` };
}

test('a page showing an older document cannot save over a newer one', async (t) => {
  const { call, conv, doc } = await setup(t);
  const start = await call('PATCH', doc, { text: 'Intro.', version: 0 });
  assert.equal(start.status, 200, start.text);
  const phone = await call('PATCH', doc, { text: 'Intro.\nPHONE', version: start.json.version });
  assert.equal(phone.status, 200, phone.text);

  const mac = await call('PATCH', doc, { text: 'Intro.x', version: start.json.version });
  assert.equal(mac.status, 409, mac.text);
  assert.equal(conv.doc.text, 'Intro.\nPHONE');
  const undo = await call('POST', `${doc}/undo`, { version: start.json.version });
  assert.equal(undo.status, 409, undo.text);
  assert.equal(conv.doc.text, 'Intro.\nPHONE');

  // Typing on from the version it was given keeps working.
  const next = await call('PATCH', doc, { text: 'Intro.\nPHONE and more', version: phone.json.version });
  assert.equal(next.status, 200, next.text);
});

test('replacing a newer document on purpose keeps it for undo', async (t) => {
  const { call, conv, doc } = await setup(t);
  const start = await call('PATCH', doc, { text: 'Intro.', version: 0 });
  const phone = await call('PATCH', doc, { text: 'PHONE', version: start.json.version });
  const mine = await call('PATCH', doc, { text: 'MINE', version: phone.json.version, replace: true });
  assert.equal(mine.status, 200, mine.text);
  assert.equal(conv.doc.text, 'MINE');
  assert.equal((await call('POST', `${doc}/undo`, { version: mine.json.version })).json.text, 'PHONE');
});

test('a save that does not say which version it started from still leaves the old text in undo', async (t) => {
  const { call, conv, doc } = await setup(t);
  await call('PATCH', doc, { text: 'Intro.', version: 0 });
  await call('PATCH', doc, { text: 'PHONE', version: conv.doc.version });
  assert.equal((await call('PATCH', doc, { text: 'OLD PAGE' })).status, 200);
  assert.equal((await call('POST', `${doc}/undo`)).json.text, 'PHONE');
});

test('the last save of a closing page is kept as a file when the document has moved on', async (t) => {
  const { call, conv, doc } = await setup(t);
  const start = await call('PATCH', doc, { text: 'Intro.', version: 0 });
  await call('PATCH', doc, { text: 'PHONE', version: start.json.version });
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await call('POST', doc, { text: 'Typed as the page closed.', version: start.json.version })).status, 409);
  }
  assert.equal(conv.doc.text, 'PHONE');
  const kept = (await call('GET', `/api/conversations/${conv.id}`)).json.conversation.artifacts || [];
  assert.equal(kept.length, 1);
  assert.equal(kept[0].text, 'Typed as the page closed.');
  // A closing page that is up to date is an ordinary save.
  assert.equal((await call('POST', doc, { text: 'PHONE, finished.', version: conv.doc.version })).status, 200);
  assert.equal(conv.doc.text, 'PHONE, finished.');
});
