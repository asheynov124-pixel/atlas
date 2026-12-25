// What has to be true of the files on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Store } from '../server/store.js';
import { Auth } from '../server/auth.js';
import { tempDir } from './helpers.js';

function folder(t) {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function savedConversation(dir) {
  const store = new Store(dir);
  const conv = store.createConversation({ kind: 'chat', messages: [{ id: 'm1', role: 'user', content: 'first' }] });
  await store.saveConversation(conv);
  return conv.id;
}

test('everyone who opens a conversation at once gets the same one', async (t) => {
  const dir = folder(t);
  const id = await savedConversation(dir);
  const store = new Store(dir);
  const [a, b] = await Promise.all([store.getConversation(id), store.getConversation(id)]);
  assert.equal(a, b);
  a.messages.push({ id: 'm2', role: 'assistant', content: 'reply' });
  await store.saveConversation(a);
  b.messages.push({ id: 'm3', role: 'user', content: 'second' });
  await store.saveConversation(b);
  assert.deepEqual((await new Store(dir).getConversation(id)).messages.map((m) => m.id), ['m1', 'm2', 'm3']);
});

test('a conversation deleted while it is being opened stays deleted', async (t) => {
  const dir = folder(t);
  const id = await savedConversation(dir);
  const store = new Store(dir);
  const opening = store.getConversation(id);
  await store.deleteConversation(id);
  assert.equal(await opening, null);
  assert.equal(await store.getConversation(id), null);
});

test('a conversation that cannot be read can be tried again', async (t) => {
  const dir = folder(t);
  const id = await savedConversation(dir);
  const store = new Store(dir);
  const file = path.join(dir, 'conversations', `${id}.json`);
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, '{');
  await assert.rejects(store.getConversation(id));
  fs.writeFileSync(file, text);
  assert.equal((await store.getConversation(id)).id, id);
});

test('a conversation read back while its save is on the way has the new text', async (t) => {
  const dir = folder(t);
  const id = await savedConversation(dir);
  const store = new Store(dir);
  const conv = await store.getConversation(id);
  conv.messages.push({ id: 'm2', role: 'assistant', content: 'reply' });
  store.saveConversation(conv);
  store.convCache.delete(id);
  assert.equal((await store.getConversation(id)).messages.length, 2);
  await store.flush();
});

test('a file is on the disk before it takes the place of the old one', async (t) => {
  const dir = folder(t);
  const store = new Store(dir);
  const order = [];
  const open = fsp.open;
  const rename = fsp.rename;
  t.mock.method(fsp, 'open', async (...args) => {
    const handle = await open(...args);
    const sync = handle.sync.bind(handle);
    handle.sync = async () => {
      await sync();
      order.push(`sync ${fs.readFileSync(args[0], 'utf8')}`);
    };
    return handle;
  });
  t.mock.method(fsp, 'rename', async (from, to) => {
    order.push(`rename ${path.basename(to)}`);
    return rename(from, to);
  });
  await store.write('note.json', 'the text');
  assert.deepEqual(order, ['sync the text', 'rename note.json']);
});

test('a damaged settings file is replaced by its backup, and everyone signs in again', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const damage of ['', '{"providers":[{"na', 'null', '[]']) {
    const dir = folder(t);
    const store = new Store(dir);
    const auth = new Auth(store);
    const password = auth.firstRunPassword;
    store.config.providers.push({ id: 'p_one', apiKey: 'sk-kept' });
    const token = auth.createSession();
    await store.flush();
    assert.equal(fs.statSync(path.join(dir, 'config.json.bak')).mode & 0o777, 0o600);

    fs.writeFileSync(path.join(dir, 'config.json'), damage);
    const again = new Store(dir);
    const back = new Auth(again);
    assert.equal(back.firstRunPassword, null, 'no new password is made');
    assert.equal(back.checkPassword(password), true);
    assert.equal(again.config.providers[0].apiKey, 'sk-kept');
    assert.equal(back.sessionFromRequest({ headers: { cookie: `sb_session=${token}` } }), null);
    await again.flush();
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).providers[0].apiKey, 'sk-kept');
  }
});

test('a damaged settings file with no good backup stops the start instead of resetting', async (t) => {
  const dir = folder(t);
  fs.writeFileSync(path.join(dir, 'config.json'), '');
  assert.throws(() => new Store(dir), /Could not read config\.json/);
  fs.writeFileSync(path.join(dir, 'config.json.bak'), '{');
  assert.throws(() => new Store(dir), /Could not read config\.json/);
  assert.equal(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'), '');
});

test('a removed key does not stay behind in the backup', async (t) => {
  const dir = folder(t);
  const store = new Store(dir);
  store.config.providers.push({ id: 'p_one', apiKey: 'sk-removed' });
  await store.saveConfig();
  store.config.providers = [];
  await store.saveConfig();
  for (const name of fs.readdirSync(dir)) {
    if (fs.statSync(path.join(dir, name)).isFile()) assert.doesNotMatch(fs.readFileSync(path.join(dir, name), 'utf8'), /sk-removed/, name);
  }
});

test('flush waits for the activity log, in order, and for what is added meanwhile', async (t) => {
  const dir = folder(t);
  const store = new Store(dir);
  for (let i = 0; i < 20; i++) store.appendAudit({ kind: 'line', i });
  store.appendAudit({ kind: 'line', i: 20 }).then(() => store.appendAudit({ kind: 'late' }));
  await store.flush();
  const lines = fs.readFileSync(path.join(dir, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.i ?? l.kind), [...Array(21).keys(), 'late']);
});

test('a log line that cannot be written stops nothing', async (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = folder(t);
  const store = new Store(dir);
  fs.mkdirSync(path.join(dir, 'audit.jsonl'));
  await store.appendAudit({ kind: 'line' });
  await store.flush();
});
