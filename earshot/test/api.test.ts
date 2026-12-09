// End-to-end API test with mock AI engines and a real ffmpeg conversion.
// Run: npm test
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const dir = mkdtempSync(join(tmpdir(), 'earshot-test-'));
process.env.EARSHOT_DATA = dir;
process.env.EARSHOT_MOCK = '1';
process.env.ANTHROPIC_API_KEY = 'test-key-anthropic';
process.env.DEEPGRAM_API_KEY = 'test-key-deepgram';

const { handle } = await import('../server/app.js');
const { ffmpeg } = await import('../server/media.js');

let cookie = '';
async function api(method: string, path: string, body?: unknown, raw?: BodyInit, headers: Record<string, string> = {}) {
  const res = await handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        'x-earshot': '1',
        cookie,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    }),
  );
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return res;
}
const j = async (res: Response) => {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

async function waitReady(id: string) {
  for (let i = 0; i < 200; i++) {
    const n = await j(await api('GET', `/api/notes/${id}`));
    if (n.status === 'ready' || n.status === 'error') return n;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('timed out');
}

let webm: Buffer;
before(async () => {
  const bin = await ffmpeg();
  assert.ok(bin, 'ffmpeg available');
  const out = join(dir, 'clip.webm');
  execFileSync(bin!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=14', '-c:a', 'libopus', '-b:a', '32k', out]);
  webm = readFileSync(out);
});

after(() => undefined);

test('health is open, everything else needs sign-in', async () => {
  const h = await j(await api('GET', '/api/health'));
  assert.equal(h.database, true);
  assert.equal(h.ffmpeg, true);
  assert.equal((await api('GET', '/api/notes')).status, 401);
  assert.equal((await api('POST', '/api/auth/login', { passcode: 'x' }, undefined, { 'x-earshot': '0' })).status, 403);
});

test('setup, sign out, wrong passcode, sign in', async () => {
  const st = await j(await api('GET', '/api/auth/status'));
  assert.equal(st.needsSetup, true);
  assert.equal((await api('POST', '/api/auth/setup', { passcode: 'correct horse' })).status, 200);
  assert.equal((await api('POST', '/api/auth/setup', { passcode: 'second' })).status, 409);
  await api('POST', '/api/auth/logout');
  cookie = '';
  assert.equal((await api('POST', '/api/auth/login', { passcode: 'nope' })).status, 401);
  assert.equal((await api('POST', '/api/auth/login', { passcode: 'correct horse' })).status, 200);
  assert.equal((await api('GET', '/api/notes')).status, 200);
});

test('recording: parts out of order, missing part, finish, full pipeline', async () => {
  const note = await j(await api('POST', '/api/notes', { kind: 'recording', mime: 'audio/webm' }));
  assert.equal(note.status, 'recording');
  const size = Math.ceil(webm.length / 3);
  const parts = [0, 1, 2].map((i) => new Uint8Array(webm.subarray(i * size, (i + 1) * size)));
  // Upload 2 and 0 first, then try to finish: the server must ask for 1.
  await api('PUT', `/api/notes/${note.id}/parts/2`, undefined, parts[2]);
  await api('PUT', `/api/notes/${note.id}/parts/0`, undefined, parts[0]);
  const early = await api('POST', `/api/notes/${note.id}/finish`, { parts: 3, durationSec: 14 });
  assert.equal(early.status, 409);
  assert.deepEqual((await j(early)).missing, [1]);
  await api('PUT', `/api/notes/${note.id}/parts/1`, undefined, parts[1]);
  const fin = await api('POST', `/api/notes/${note.id}/finish`, { parts: 3, durationSec: 14, bookmarks: [{ at: 5, label: 'important' }] });
  assert.equal(fin.status, 200);
  const done = await waitReady(note.id);
  assert.equal(done.status, 'ready', done.error);
  assert.ok(done.durationSec > 13 && done.durationSec < 15, `duration ${done.durationSec}`);
  assert.ok(done.segments.length > 0);
  assert.equal(done.title, 'Intake: Route 22 rear-end collision');
  assert.equal(done.engine, 'deepgram:nova-3');
  assert.equal(done.bookmarks[0].label, 'important');
  assert.equal(done.docs.length, 1, 'automatic document');
  assert.equal(done.docs[0].templateId, 'legal-consult');
  assert.equal(done.docs[0].status, 'ready');
  assert.match(done.docs[0].body, /^## Summary/);

  // Playback: range requests return MP3 bytes.
  const head = await api('GET', `/api/notes/${note.id}/audio`, undefined, undefined, { range: 'bytes=0-99' });
  assert.equal(head.status, 206);
  assert.equal(head.headers.get('content-type'), 'audio/mpeg');
  assert.equal((await head.arrayBuffer()).byteLength, 100);
  const whole = await api('GET', `/api/notes/${note.id}/audio`);
  assert.equal(whole.status, 200);
  const mp3 = new Uint8Array(await whole.arrayBuffer());
  assert.ok(mp3[0] === 0x49 || mp3[0] === 0xff, 'mp3 starts with ID3 or a frame sync');

  // A second document, streamed.
  const doc = await j(await api('POST', `/api/notes/${note.id}/docs`, { templateId: 'deadlines', options: { length: 'brief' } }));
  assert.equal(doc.status, 'writing');
  const sse = await (await api('GET', `/api/docs/${doc.id}/stream`)).text();
  assert.match(sse, /"type":"delta"/);
  assert.match(sse, /"type":"done"/);

  // Ask.
  const chat = await (await api('POST', `/api/notes/${note.id}/chat`, { message: 'Who saw it?' })).text();
  assert.match(chat, /"type":"done"/);
  const hist = await j(await api('GET', `/api/notes/${note.id}/chat`));
  assert.equal(hist.length, 2);
  assert.match(hist[1].content, /Dana Ruiz/);

  // Exports.
  const srt = await (await api('GET', `/api/notes/${note.id}/export?format=srt`)).text();
  assert.match(srt, /^1\n00:00:00,000 --> /);
  const md = await api('GET', `/api/notes/${note.id}/export?format=md`);
  assert.match(md.headers.get('content-disposition') ?? '', /attachment/);

  // The copyable prompt carries the transcript first and the brief after it.
  const prompt = await j(await api('GET', `/api/notes/${note.id}/prompt?template=depo-digest`));
  assert.ok(prompt.text.indexOf('<transcript>') < prompt.text.indexOf('<brief>'));
  assert.match(prompt.text, /Deposition Digest/);

  // Rename a speaker; edit a line; search finds it.
  await api('PATCH', `/api/notes/${note.id}`, { speakers: { A: 'Ms. Orlando' } });
  await api('PATCH', `/api/notes/${note.id}/segments/0`, { t: 'Thanks for coming in, Mr. Petrakis.' });
  const found = await j(await api('GET', '/api/notes?q=Petrakis'));
  assert.equal(found.length, 1);
});

test('pasted text becomes a note with speakers', async () => {
  const note = await j(
    await api('POST', '/api/notes', {
      kind: 'text',
      text: 'Judge: Counsel, are you ready to proceed?\n\nMs. Lee: Yes, Your Honor. We would ask for two more weeks on discovery.\n\nJudge: Granted, to March 14.',
    }),
  );
  const done = await waitReady(note.id);
  assert.equal(done.status, 'ready', done.error);
  assert.equal(done.segments.length, 3);
  assert.equal(done.speakers['Ms. Lee'], 'Ms. Lee');
});

test('a damaged recording fails with a clear message and can be retried', async () => {
  const note = await j(await api('POST', '/api/notes', { kind: 'recording', mime: 'audio/webm' }));
  // Only the tail of the file: no header, the Earshot 1 failure.
  await api('PUT', `/api/notes/${note.id}/parts/0`, undefined, new Uint8Array(webm.subarray(Math.floor(webm.length / 2))));
  await api('POST', `/api/notes/${note.id}/finish`, { parts: 1 });
  const done = await waitReady(note.id);
  assert.equal(done.status, 'error');
  assert.match(done.error, /damaged or incomplete|no audio|empty/i);
});

test('keys are stored sealed and reported with a hint only', async () => {
  const res = await j(await api('PUT', '/api/settings/keys', { provider: 'openai', key: 'sk-test-1234567890abcd' }));
  assert.equal(res.keys.openai.set, true);
  assert.equal(res.keys.openai.source, 'saved');
  assert.equal(res.keys.openai.hint, '…abcd');
  const s = await j(await api('GET', '/api/settings'));
  assert.ok(!JSON.stringify(s).includes('sk-test-1234567890abcd'));
  assert.equal(s.resolved.stt.provider, 'deepgram');
  assert.equal(s.resolved.llm.provider, 'anthropic');
  await api('PUT', '/api/settings/keys', { provider: 'openai', key: null });
});

test('templates: custom, favorite, delete', async () => {
  const t = await j(
    await api('POST', '/api/templates', {
      name: 'Arbitration notes',
      category: 'legal',
      sections: [{ title: 'Award', format: 'prose', instruction: 'The award.' }],
    }),
  );
  assert.match(t.id, /^my-/);
  await api('POST', `/api/templates/${t.id}/favorite`, { on: true });
  const list = await j(await api('GET', '/api/templates'));
  assert.equal(list.custom.length, 1);
  assert.deepEqual(list.favorites, [t.id]);
  await api('DELETE', `/api/templates/${t.id}`);
  assert.equal((await j(await api('GET', '/api/templates'))).custom.length, 0);
});

test('link import refuses private addresses', async () => {
  const note = await j(await api('POST', '/api/import/url', { url: 'http://127.0.0.1/secret.mp3' }));
  const done = await waitReady(note.id);
  assert.equal(done.status, 'error');
  assert.match(done.error, /private network/);
});

test('audio retention: preview, Keep audio is honoured, text is kept', async () => {
  const { q } = await import('../server/db.js');
  const row = await q.get(`SELECT id FROM es_notes WHERE status = 'ready' AND audio_bytes > 0 ORDER BY created_at LIMIT 1`);
  assert.ok(row, 'a finished recording with audio');
  const id = String(row.id);
  // Make it look a year old.
  await q.run('UPDATE es_notes SET created_at = ? WHERE id = ?', new Date(Date.now() - 400 * 86400_000).toISOString(), id);
  const before = await j(await api('GET', `/api/notes/${id}`));
  assert.equal(before.hasAudio, true);
  assert.ok(before.segments.length > 0);

  assert.equal((await api('GET', '/api/retention?days=7')).status, 400);
  const preview = await j(await api('GET', '/api/retention?days=30'));
  assert.ok(preview.wouldDelete.count >= 1);
  assert.ok(preview.total.bytes >= preview.wouldDelete.bytes);

  // On hold: the rule skips it.
  assert.equal((await j(await api('PATCH', `/api/notes/${id}`, { audioHold: true }))).audioHold, true);
  const held = await j(await api('POST', '/api/retention', { days: 30 }));
  assert.equal(held.settings.audioRetentionDays, 30);
  assert.equal((await j(await api('GET', `/api/notes/${id}`))).hasAudio, true);
  assert.ok(held.report.held.count >= 1);

  // Off hold: the rule deletes the audio and keeps the transcript.
  await api('PATCH', `/api/notes/${id}`, { audioHold: false });
  const done = await j(await api('POST', '/api/retention', { days: 30 }));
  assert.ok(done.removed.count >= 1);
  const after = await j(await api('GET', `/api/notes/${id}`));
  assert.equal(after.hasAudio, false);
  assert.ok(after.audioRemovedAt);
  assert.deepEqual(after.segments, before.segments);
  assert.equal(Number((await q.get('SELECT COUNT(*) AS n FROM es_blobs WHERE note_id = ?', id))?.n), 0);

  await api('POST', '/api/retention', { days: 0 });
  assert.equal((await j(await api('GET', '/api/settings'))).settings.audioRetentionDays, 0);
});

test('passcode reset from the Vercel variable: applies once, signs everyone out', async () => {
  const signedIn = async () => (await j(await api('GET', '/api/auth/status'))).signedIn;
  assert.equal(await signedIn(), true);
  assert.equal((await j(await api('GET', '/api/settings'))).passcodeResetOn, false);

  process.env.EARSHOT_NEW_PASSCODE = 'owner reset 1';
  try {
    // The next check swaps the passcode in place and signs out every session.
    assert.equal(await signedIn(), false);
    assert.equal((await j(await api('GET', '/api/auth/status'))).needsSetup, false);
    cookie = '';
    assert.equal((await api('POST', '/api/auth/login', { passcode: 'correct horse' })).status, 401);
    assert.equal((await api('POST', '/api/auth/login', { passcode: 'owner reset 1' })).status, 200);
    assert.equal((await j(await api('GET', '/api/settings'))).passcodeResetOn, true);

    // Changing it afterwards sticks: the same variable is not applied twice.
    assert.equal((await api('POST', '/api/auth/passcode', { current: 'owner reset 1', next: 'chosen later' })).status, 200);
    assert.equal(await signedIn(), true);
    cookie = '';
    assert.equal((await api('POST', '/api/auth/login', { passcode: 'owner reset 1' })).status, 401);
    assert.equal((await api('POST', '/api/auth/login', { passcode: 'chosen later' })).status, 200);
  } finally {
    delete process.env.EARSHOT_NEW_PASSCODE;
  }
  assert.equal(await signedIn(), true);
});
