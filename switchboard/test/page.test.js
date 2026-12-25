// The page's own promises: typed text is not lost, an approval shows what it
// is for, and a dropped connection heals by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installPage, json, until } from './page-dom.js';

const { app: root, body, streams } = installPage();
let api = () => json({}, 404);
const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  const call = { url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null };
  calls.push(call);
  return api(call);
};
api = () => json({ authed: false });
await import('../public/js/main.js');
const { chatView } = await import('../public/js/chat.js');
const { duetView } = await import('../public/js/duet.js');
const { showHidden, withoutHidden } = await import('../public/js/util.js');
await until(() => root.querySelector('.login'), 'the sign-in page');

const LRI = '\u2066';
const RLI = '\u2067';
const PDI = '\u2069';
const TERMINAL = { settings: { terminal: { aiEnabled: true } } };
const shell = { me: TERMINAL, refreshList() {}, navigate() {} };
let counter = 0;

// One conversation as the server holds it, and the routes the page uses.
function server(kind = 'chat', extra = {}) {
  const id = `c_page${String(++counter).padStart(12, '0')}`;
  const state = {
    id,
    runId: null,
    down: {}, // route name -> status, or 0 for no connection at all
    doc: { text: 'original', version: 1, history: [] },
    messages: [{ id: 'm_1', role: 'user', content: 'hello' }],
    answers: [],
    saves: 0,
    project: extra.project || null,
  };
  const refuse = (name) => {
    if (state.down[name] === undefined) return null;
    if (state.down[name] === 0) throw new TypeError('no connection');
    return json({ error: `refused ${name}` }, state.down[name]);
  };
  const documentState = () => ({ text: state.doc.text, version: state.doc.version, canUndo: true, before: null, title: 'Document' });
  state.edit = (text) => {
    state.doc = { text, version: state.doc.version + 1, history: [{ text: state.doc.text }] };
    return documentState();
  };
  api = ({ url, method, body: sent }) => {
    if (url === '/api/models') return json({ groups: [] });
    if (url === `/api/conversations/${id}/send`) {
      const no = refuse('send');
      if (no) return no;
      state.runId = 'r_1';
      return json({ runId: 'r_1' });
    }
    if (url === `/api/conversations/${id}/doc`) {
      state.saves += 1;
      const no = refuse('doc');
      if (no) return no;
      return json(state.edit(sent.text));
    }
    if (url === `/api/conversations/${id}/doc/undo`) return json(state.edit('undone'));
    if (url.startsWith('/api/approvals/')) {
      state.answers.push({ id: url.split('/').at(-1), ...sent });
      return json({ ok: true });
    }
    if (url === `/api/conversations/${id}` && method === 'GET') {
      const no = refuse('read');
      if (no) return no;
      return json({
        conversation: structuredClone({ id, kind, title: 'T', settings: { model: { id: 'claude-opus-5-5', providerId: 'p' }, terminal: true }, messages: state.messages, doc: state.doc, artifacts: [] }),
        activeRunId: state.runId,
        project: state.project,
      });
    }
    return json({ error: 'no such route' }, 404);
  };
  state.open = async () => {
    const view = await (kind === 'chat' ? chatView : duetView)(shell, id);
    body.append(view.el);
    const parts = {
      view,
      editor: view.el.querySelector('.doc-editor'),
      area: view.el.querySelector('.composer textarea') || view.el.querySelector('.composer').querySelector('textarea'),
      composer: view.el.querySelector('.composer'),
      say: (text) => {
        parts.area.value = text;
        return parts.composer.querySelector('.btn.primary').click();
      },
      type: (text) => {
        parts.editor.value = text;
        parts.editor.fire('input');
      },
      button: (label) => view.el.querySelectorAll('button').find((b) => b.textContent === label),
      close: () => {
        view.destroy();
        view.el.remove();
      },
    };
    return parts;
  };
  return state;
}

// Runs the timers the page asks for at once instead of waiting for them.
function quick(t) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => real(fn, ms > 100 ? 20 : ms, ...args);
  t.after(() => {
    globalThis.setTimeout = real;
  });
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

// ---------------------------------------------------------------- document

for (const kind of ['chat', 'cowrite']) {
  test(`${kind}: a message waits when the document could not be saved, and both texts stay`, async () => {
    const host = server(kind);
    const page = await host.open();
    page.type('original and my new paragraph');
    host.down.doc = 0;
    await page.say('carry on');
    assert.equal(calls.some((c) => c.url === `/api/conversations/${host.id}/send`), false);
    assert.equal(page.area.value, 'carry on');
    assert.equal(page.editor.value, 'original and my new paragraph');
    assert.match(body.querySelector('.toasts').textContent, /document is not saved, so the message was not sent/);
    delete host.down.doc;
    await page.say('carry on');
    assert.equal(host.doc.text, 'original and my new paragraph');
    assert.equal(calls.some((c) => c.url === `/api/conversations/${host.id}/send`), true);
    page.close();
  });

  test(`${kind}: text the server has not saved survives the end of a reply, then is saved`, async (t) => {
    const host = server(kind);
    const page = await host.open();
    await page.say('go');
    page.type('original, typed as the reply began');
    host.runId = null;
    quick(t);
    streams.at(-1).send('done');
    await until(() => host.doc.text === 'original, typed as the reply began', 'the save');
    assert.equal(page.editor.value, 'original, typed as the reply began');
    page.close();
  });
}

test('a report arriving in a project chat leaves unsaved document text alone', async (t) => {
  const real = globalThis.setInterval;
  let poll = null;
  globalThis.setInterval = (fn, ms) => {
    if (ms === 4000) poll = fn;
    return real(fn, 60_000);
  };
  t.after(() => {
    globalThis.setInterval = real;
  });
  const host = server('chat', { project: { id: 'j_1', title: 'Hearing', role: 'coordinator' } });
  const page = await host.open();
  page.type('original plus mine');
  host.down.doc = 0;
  host.messages.push({ id: 'm_2', role: 'user', content: 'Finished', report: { status: 'finished' } });
  await poll();
  assert.equal(page.editor.value, 'original plus mine');
  page.close();
  delete host.down.doc;
});

test('when the model changed the document too, the owner chooses which text to keep', async () => {
  for (const choice of ['Keep my text', 'Use the new version']) {
    const host = server('cowrite');
    const page = await host.open();
    await page.say('go');
    page.type('mine');
    streams.at(-1).send('doc_update', host.edit('from the model'));
    assert.equal(page.editor.value, 'mine');
    const bar = page.view.el.querySelector('.doc-clash');
    assert.equal(bar.hidden, false);
    host.runId = null;
    streams.at(-1).send('done');
    await settle();
    assert.equal(host.doc.text, 'from the model', 'nothing is overwritten before the choice');
    await page.say('next');
    assert.equal(page.area.value, 'next', 'the message waits for the choice');
    await page.button(choice).click();
    const kept = choice === 'Keep my text' ? 'mine' : 'from the model';
    await until(() => host.doc.text === kept);
    assert.equal(page.editor.value, kept);
    assert.equal(bar.hidden, true);
    page.close();
  }
});

test('a save whose answer was lost is not mistaken for someone else\'s change', async (t) => {
  const host = server('cowrite');
  const page = await host.open();
  page.type('first');
  host.down.doc = 502;
  await page.say('go');
  host.edit('first'); // it did arrive
  page.type('first and second');
  page.view.el.querySelector('.composer').box.setText('');
  delete host.down.doc;
  quick(t);
  await page.say('go');
  assert.equal(host.doc.text, 'first and second');
  assert.equal(page.view.el.querySelector('.doc-clash').hidden, true);
  page.close();
});

test('undo stops when the text on screen could not be saved', async () => {
  const host = server('cowrite');
  host.doc.history.push({ text: 'older' });
  const page = await host.open();
  page.type('mine');
  host.down.doc = 502;
  await page.button('Undo').click();
  assert.equal(page.editor.value, 'mine');
  assert.equal(host.doc.text, 'original');
  page.close();
  delete host.down.doc;
});

test('document text that could not be saved is back when the conversation is opened again', async (t) => {
  const host = server('cowrite');
  const page = await host.open();
  page.type('mine');
  host.down.doc = 0;
  page.close();
  await settle();
  delete host.down.doc;
  quick(t);
  const again = await host.open();
  assert.equal(again.editor.value, 'mine');
  await until(() => host.doc.text === 'mine', 'the save');
  again.close();
});

test('an autosave that failed is tried again without another keystroke', async (t) => {
  quick(t);
  const host = server('cowrite');
  const page = await host.open();
  host.down.doc = 502;
  page.type('mine');
  await until(() => host.saves >= 2, 'a second try');
  delete host.down.doc;
  await until(() => host.doc.text === 'mine', 'the save');
  page.close();
});

// ---------------------------------------------------------------- approvals

const call = (name, input, id = 'call_1') => ({ id, name, input });
async function proposal(callList, asked) {
  const host = server('chat');
  const page = await host.open();
  await page.say('go');
  const stream = streams.at(-1);
  stream.send('message_end', { message: { id: 'm_a', role: 'assistant', content: '', stop: 'tool', toolCalls: callList } });
  stream.send('approval_request', { approvalId: 'a_1', messageId: 'm_a', callId: callList[0].id, ...asked });
  return { host, page, stream, card: page.view.el.querySelector('.tool.awaiting') };
}

test('the card with the Approve button shows the text of the request it answers', async () => {
  const { page, card, host } = await proposal(
    [call('run_terminal_command', { command: 'touch one', reason: 'First.' }), call('run_terminal_command', { command: 'ls', reason: 'Second.' })],
    { command: 'touch one', reason: 'First.' },
  );
  assert.equal(card.querySelector('.cmd').textContent, 'touch one');
  assert.equal(card.querySelector('.tool-reason').textContent, 'First.');
  await card.querySelector('.btn.primary').click();
  assert.deepEqual(host.answers.map((a) => [a.id, a.decision]), [['a_1', 'approve']]);
  page.close();
});

const tricky = `ls ${LRI}# ${PDI}${RLI}; touch x${PDI}`;
const cards = {
  'a command': [call('run_terminal_command', { command: tricky, reason: tricky }), tricky],
  'a worker': [call('dispatch_worker', { worker: 'codex', task: tricky }), `Codex: ${tricky}`],
  'a send': [call('request_send', { to: `a${RLI}b`, what: tricky, reason: tricky }), `To: a${RLI}b\n${tricky}`],
  'a payment': [call('request_payment', { amount: '$5', payee: tricky, reason: 'r' }), `$5 to ${tricky}`],
  'a delete': [call('request_delete', { what: tricky, reason: 'r' }), tricky],
};
for (const [what, [proposed, command]] of Object.entries(cards)) {
  test(`${what}: hidden and direction-changing characters are drawn on the card, left to right`, async () => {
    const { page, card, stream } = await proposal([proposed], { command, reason: proposed.input.reason });
    const cmd = card.querySelector('.cmd');
    const spelled = command.replace(/[\u2066-\u2069]/g, (c) => `<U+${c.charCodeAt(0).toString(16)}>`);
    assert.equal(cmd.textContent, spelled);
    assert.equal(cmd.attributes.dir, 'ltr');
    assert.ok(cmd.querySelector('mark'));
    assert.doesNotMatch(card.textContent, /[\u2066-\u2069]/);
    assert.match(card.seen, /contains hidden characters/);
    // The same holds once it is answered.
    stream.send('approval_resolved', { approvalId: 'a_1', callId: 'call_1', decision: 'approved', command });
    assert.equal(cmd.textContent, spelled);
    page.close();
  });
}

test('Edit first starts from the plain text, with the hidden characters taken out', async () => {
  const { page, card, host } = await proposal([call('run_terminal_command', { command: tricky, reason: 'r' })], { command: tricky });
  await page.button('Edit first').click();
  const editor = card.querySelector('textarea');
  assert.equal(editor.value, 'ls # ; touch x');
  assert.match(card.seen, /have been taken out/);
  await card.querySelector('.btn.primary').click();
  assert.equal(host.answers[0].command, 'ls # ; touch x');
  page.close();
});

test('the task list and the activity log draw them too', async () => {
  api = ({ url }) => {
    if (url === '/api/tasks') return json({ tasks: [{ id: 'k_1', title: 'T', status: 'waiting', conversationId: 'c_1', waitingOn: tricky, updatedAt: 1, createdAt: 1 }] });
    if (url === '/api/projects') return json({ projects: [] });
    if (url === '/api/audit') return json({ entries: [{ kind: 'ai_command', at: 1, proposed: tricky, decision: 'denied', model: 'm' }] });
    return json({});
  };
  const { tasksView } = await import('../public/js/tasks.js');
  const { settingsView } = await import('../public/js/settings.js');
  for (const view of [await tasksView(shell), await settingsView(shell, 'activity')]) {
    body.append(view.el);
    await until(() => /<U\+2067>/.test(view.el.textContent), 'the marked text');
    assert.doesNotMatch(view.el.textContent, /[\u2066-\u2069]/);
    view.destroy?.();
    view.el.remove();
  }
});

test('ordinary text, line breaks and emoji are shown as they are', () => {
  const read = (text) => showHidden(text).map((part) => (typeof part === 'string' ? part : part.textContent)).join('');
  for (const plain of ['', 'echo "naïve" && ls\n\tpwd', 'שלום عالم', '👩🏽‍💻 ❤️ 👍🏽 done', 'a < b']) {
    assert.equal(read(plain), plain);
    assert.equal(withoutHidden(plain), plain);
  }
  assert.equal(read('a\u200bb\rc\u00a0d\u3164e\u{e0041}'), 'a<U+200B>b<U+000D>c<U+00A0>d<U+3164>e<U+E0041>');
  assert.equal(withoutHidden('a\u200bb\u00a0c'), 'ab c');
});

// ---------------------------------------------------------------- live updates

for (const kind of ['chat', 'cowrite', 'compare', 'debate']) {
  test(`${kind}: the page follows the reply again once a refused connection comes back`, async (t) => {
    quick(t);
    const host = server(kind);
    const model = { id: 'x', providerId: 'p' };
    const base = api;
    api = (c) => {
      const res = base(c);
      if (c.url !== `/api/conversations/${host.id}` || !res.ok) return res;
      const read = res.json;
      return { ...res, json: async () => {
        const data = await read();
        data.conversation.settings.lanes = { a: { model }, b: { model } };
        data.conversation.settings.speakers = { a: { name: 'A', role: '', model }, b: { name: 'B', role: '', model } };
        return data;
      } };
    };
    const page = await host.open();
    await page.say('go');
    const before = streams.length;
    host.down.read = 502;
    streams.at(-1).refuse();
    await settle();
    assert.ok(page.composer.textContent.includes('Stop'), 'the reply still counts as running');
    assert.equal(streams.length, before);
    delete host.down.read;
    await until(() => streams.length === before + 1, 'a new stream');
    assert.match(streams.at(-1).url, /r_1/);
    assert.ok(page.composer.textContent.includes('Stop'));
    page.close();
  });
}

test('a page that was closed, or whose conversation is gone, stops asking', async (t) => {
  quick(t);
  const reads = (host) => calls.filter((c) => c.url === `/api/conversations/${host.id}`).length;
  const left = server();
  const one = await left.open();
  await one.say('go');
  left.down.read = 502;
  streams.at(-1).refuse();
  await settle();
  one.close();
  const seen = reads(left);
  await settle();
  assert.equal(reads(left), seen);

  const gone = server();
  const two = await gone.open();
  await two.say('go');
  gone.down.read = 404;
  streams.at(-1).refuse();
  await settle();
  assert.equal(reads(gone), 2);
  assert.ok(two.composer.textContent.includes('Send'));
  two.close();
});

test('the page listens for every event the server sends about a reply', async () => {
  const { followRun } = await import('../public/js/api.js');
  const follow = followRun('r_names', () => {});
  const dir = new URL('../server/', import.meta.url);
  const sent = new Set();
  for (const name of fs.readdirSync(dir)) {
    for (const m of fs.readFileSync(new URL(name, dir), 'utf8').matchAll(/\.emit\('([a-z_]+)'/g)) sent.add(m[1]);
  }
  assert.ok(sent.has('artifact') && sent.has('approval_request'));
  assert.deepEqual([...sent].filter((name) => !streams.at(-1).listeners[name]), []);
  follow.close();
});

test('a file made during a reply opens in the column beside the conversation', async () => {
  const host = server();
  const page = await host.open();
  await page.say('make a file');
  streams.at(-1).send('artifact', { artifact: { id: 'art_1', kind: 'file', title: 'notes.txt', filename: 'notes.txt', text: 'Bring the binder.' } });
  const column = page.view.el.querySelector('.artifact-col');
  assert.equal(column.hidden, false);
  assert.match(column.querySelector('.artifact-frame').textContent, /Bring the binder/);
  page.close();
});

// ---------------------------------------------------------------- signing out

async function signIn(host) {
  const routes = api;
  const auth = { ok: true, out: 200 };
  api = (c) => {
    if (c.url === '/api/login') {
      auth.ok = true;
      return json({ authed: true, host: 'mac', settings: { terminal: { aiEnabled: true } } });
    }
    if (c.url.startsWith('/api/logout')) {
      if (auth.out === 0) throw new TypeError('no connection');
      return json(auth.out === 200 ? { ok: true } : { error: 'Bad gateway' }, auth.out);
    }
    if (!auth.ok) return json({ error: 'Sign in first.' }, 401);
    if (c.url === '/api/conversations') return json({ conversations: [{ id: host.id, kind: 'chat', title: 'T' }] });
    return routes(c);
  };
  location.hash = `#/chat/${host.id}`;
  await submitLogin();
  return auth;
}
async function submitLogin() {
  const form = await until(() => root.querySelector('.login-card'), 'the sign-in page');
  await form.fire('submit');
  await until(() => root.querySelector('.composer'), 'the conversation');
}
const button = (label) => root.querySelectorAll('button').find((b) => b.textContent === label);

test('a sign-out that did not go through says so and stays on the page', async () => {
  const auth = await signIn(server());
  for (const out of [0, 502]) {
    auth.out = out;
    await button('Sign out').click();
    assert.ok(!root.querySelector('.login'), 'still on the page');
    assert.match(body.querySelector('.toasts').textContent, /You may still be signed in/);
  }
  auth.out = 200;
  await button('Sign out').click();
  assert.ok(root.querySelector('.login'));
});

test('a message being sent when the session ends is in the box after signing in again', async () => {
  const auth = await signIn(server());
  const area = () => root.querySelector('.composer').querySelector('textarea');
  auth.ok = false;
  area().value = 'a long message';
  await root.querySelector('.composer').querySelector('.btn.primary').click();
  assert.ok(root.querySelector('.login'));
  await submitLogin();
  assert.equal(area().value, 'a long message');

  // Written but not sent yet, and the session ends under a background request.
  area().value = 'half a thought';
  auth.ok = false;
  window.dispatchEvent(new Event('signed-out'));
  await submitLogin();
  assert.equal(area().value, 'half a thought');

  // Signing out on purpose leaves nothing behind.
  await button('Sign out').click();
  await submitLogin();
  assert.equal(area().value, '');
  await button('Sign out').click();
});
