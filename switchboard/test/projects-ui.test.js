// The project page and the coordinator chat are browser modules. These tests
// stand in for the few DOM calls they make, so a save, an open file, and a
// flushed report can be checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';

class Node {}
class TextNode extends Node {
  constructor(text) {
    super();
    this.textContent = String(text);
  }
}
class Element extends Node {
  constructor(tag) {
    super();
    this.tagName = tag;
    this.className = '';
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.listeners = {};
    this.hidden = false;
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.scrollHeight = 0;
    this.attributes = {};
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  removeEventListener() {}
  append(...nodes) {
    this.children.push(...nodes);
  }
  appendChild(node) {
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  replaceWith() {}
  remove() {}
  focus() {}
  select() {}
  contains() {
    return false;
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  set textContent(value) {
    this._text = String(value);
    this.children = [new TextNode(this._text)];
  }
  get textContent() {
    return this.children.map((child) => child.textContent || '').join('');
  }
  async click() {
    for (const fn of this.listeners.click || []) await fn({ preventDefault() {}, currentTarget: this });
  }
}

function installDom() {
  const body = new Element('body');
  globalThis.Node = Node;
  globalThis.document = {
    hidden: false,
    activeElement: null,
    body,
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => new TextNode(text),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    execCommand: () => false,
  };
  globalThis.window = {
    document: globalThis.document,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    DOMPurify: { addHook() {}, sanitize: (html) => html },
    marked: { parse: (text) => text },
  };
  globalThis.requestAnimationFrame = (fn) => fn();
  globalThis.EventSource = class EventSource {
    static CLOSED = 2;
    constructor() {
      this.listeners = {};
      this.readyState = 0;
      queueMicrotask(() => this.listeners.done?.[0]?.({ data: '{}' }));
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    close() {
      this.readyState = 2;
    }
  };
}

function json(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

function walk(el, visit) {
  if (!el || typeof el !== 'object') return;
  visit(el);
  for (const child of el.children || []) walk(child, visit);
}

function find(el, pred) {
  let found = null;
  walk(el, (node) => {
    if (!found && pred(node)) found = node;
  });
  return found;
}

installDom();
const { projectsView } = await import('../public/js/projects.js');
const { chatView } = await import('../public/js/chat.js');

const PROJECT_ID = 'j_project0000000001';

function projectPayload() {
  return {
    id: PROJECT_ID,
    title: 'Hearing',
    instructions: 'Keep the date.',
    memory: '',
    revision: 1,
    coordinatorId: 'c_coord000000000001',
    createdAt: 1,
    updatedAt: 1,
    library: [{ id: 'f_note0000000000001', name: 'notes.md', kind: 'file', bytes: 17, addedAt: Date.now(), sourceThreadId: null }],
  };
}

function viewPayload() {
  return { project: projectPayload(), overview: { finished: [], running: [], waiting: [] }, coordinatorBusy: false };
}

test('saving instructions calls the project update', async () => {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body });
    return json(viewPayload());
  };
  const view = await projectsView({ refreshList() {}, navigate() {} }, PROJECT_ID);
  const button = find(view.el, (node) => node.tagName === 'button' && node.textContent === 'Save instructions');
  assert.ok(button);
  await button.click();
  const saved = calls.find((call) => call.method === 'PATCH' && call.url === `/api/projects/${PROJECT_ID}`);
  assert.ok(saved);
  assert.equal(JSON.parse(saved.body).instructions, 'Keep the date.');
  view.destroy();
});

test('an open library file stays open when the page refreshes', async () => {
  let refresh = null;
  const real = globalThis.setInterval;
  globalThis.setInterval = (fn, ms) => {
    if (ms === 3000) refresh = fn;
    return real(fn, 60_000);
  };
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/library/')) return json({ file: { id: 'f_note0000000000001' }, text: 'Bring the binder.' });
      return json(viewPayload());
    };
    const view = await projectsView({ refreshList() {}, navigate() {} }, PROJECT_ID);
    const button = find(view.el, (node) => node.tagName === 'button' && node.textContent === 'notes.md');
    await button.click();
    assert.equal(find(view.el, (node) => node.className === 'file-body').textContent, 'Bring the binder.');
    await refresh();
    const body = find(view.el, (node) => node.className === 'file-body');
    assert.equal(body.hidden, false);
    assert.equal(body.textContent, 'Bring the binder.');
    view.destroy();
  } finally {
    globalThis.setInterval = real;
  }
});

test('a report flushed at the end of the coordinator reply is drawn', async () => {
  let reads = 0;
  globalThis.fetch = async (url) => {
    if (url === '/api/models') return json({ groups: [] });
    reads += 1;
    const messages = [{ id: 'm_user000000000001', role: 'user', content: 'hello' }];
    if (reads > 1) {
      messages.push({
        id: 'm_report00000000001',
        role: 'user',
        content: 'Dates · Finished\nThe date is Friday.',
        report: { threadId: 'c_thread00000000001', threadTitle: 'Dates', status: 'finished' },
      });
    }
    return json({
      conversation: {
        id: 'c_coord000000000001',
        title: 'Hearing',
        kind: 'chat',
        messages,
        settings: { model: { id: 'claude-opus-5-5', providerId: 'p_claude0000' }, terminal: false },
      },
      activeRunId: reads === 1 ? 'r_run00000000000001' : null,
      project: { id: PROJECT_ID, title: 'Hearing', role: 'coordinator' },
    });
  };
  const view = await chatView(
    { me: { settings: { terminal: { aiEnabled: true } } }, refreshList() {}, navigate() {} },
    'c_coord000000000001',
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  const report = find(view.el, (node) => node.className === 'msg report');
  assert.ok(report);
  assert.match(report.textContent, /The date is Friday/);
  view.destroy();
});

test('a poll that overlaps a new reply leaves the live transcript alone', async () => {
  const realInterval = globalThis.setInterval;
  const realSource = globalThis.EventSource;
  let poll = null;
  let sources = 0;
  globalThis.setInterval = (fn, ms) => {
    if (ms === 4000) poll = fn;
    return realInterval(fn, 60_000);
  };
  globalThis.EventSource = class {
    static CLOSED = 2;
    constructor() {
      sources += 1;
      this.listeners = {};
      this.readyState = 0;
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    close() {
      this.readyState = 2;
    }
  };
  let releasePoll = null;
  let reads = 0;
  const conversation = {
    id: 'c_coord000000000001',
    title: 'Hearing',
    kind: 'chat',
    settings: { model: { id: 'claude-opus-5-5', providerId: 'p_claude0000' }, terminal: false },
  };
  try {
    globalThis.fetch = async (url, opts = {}) => {
      if (url === '/api/models') return json({ groups: [] });
      if (opts.method === 'POST') return json({ runId: 'r_live0000000000001' });
      reads += 1;
      const messages = [{ id: 'm_user000000000001', role: 'user', content: 'hello' }];
      if (reads === 1) {
        return json({
          conversation: { ...conversation, messages },
          activeRunId: null,
          project: { id: PROJECT_ID, title: 'Hearing', role: 'coordinator' },
        });
      }
      return new Promise((resolve) => {
        releasePoll = () =>
          resolve(
            json({
              conversation: {
                ...conversation,
                messages: [
                  ...messages,
                  {
                    id: 'm_report00000000001',
                    role: 'user',
                    content: 'Dates · Finished\nThe date is Friday.',
                    report: { threadId: 'c_thread00000000001', threadTitle: 'Dates', status: 'finished' },
                  },
                ],
              },
              activeRunId: 'r_live0000000000001',
              project: { id: PROJECT_ID, title: 'Hearing', role: 'coordinator' },
            }),
          );
      });
    };
    const view = await chatView(
      { me: { settings: { terminal: { aiEnabled: true } } }, refreshList() {}, navigate() {} },
      'c_coord000000000001',
    );
    const pending = poll();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const area = find(view.el, (node) => node.tagName === 'textarea');
    area.value = 'continue';
    await find(view.el, (node) => node.tagName === 'button' && node.textContent === 'Send').click();
    assert.equal(sources, 1);
    releasePoll();
    await pending;
    assert.equal(find(view.el, (node) => node.className === 'msg report'), null);
    assert.equal(sources, 1);
    assert.match(view.el.textContent, /hello/);
    view.destroy();
  } finally {
    globalThis.setInterval = realInterval;
    globalThis.EventSource = realSource;
  }
});
