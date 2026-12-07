// The research shell lives in main.js, which boots as soon as it loads.
// A stand-in document lets these two checks run without a browser: the list
// stays blank until threads arrive, and a signed-out open leaves the login
// screen alone.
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
    this.attributes = {};
    this.parent = null;
    this.hidden = false;
    this.value = '';
    this.scrollHeight = 0;
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  getAttribute(key) {
    return this.attributes[key] ?? null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  removeEventListener() {}
  append(...nodes) {
    for (const node of nodes) {
      if (node == null || node === false) continue;
      node.parent = this;
      this.children.push(node);
    }
  }
  appendChild(node) {
    this.append(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  replaceWith(next) {
    const parent = this.parent;
    if (!parent) return;
    const index = parent.children.indexOf(this);
    if (index >= 0) parent.children.splice(index, 1, next);
    next.parent = parent;
    this.parent = null;
  }
  remove() {
    const parent = this.parent;
    if (!parent) return;
    const index = parent.children.indexOf(this);
    if (index >= 0) parent.children.splice(index, 1);
    this.parent = null;
  }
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
  get classList() {
    return {
      add: () => {},
      remove: () => {},
      toggle: () => {},
      contains: () => false,
    };
  }
  set textContent(value) {
    this.children = [new TextNode(value)];
  }
  get textContent() {
    return this.children.map((child) => child.textContent || '').join('');
  }
  set innerHTML(value) {
    this._html = String(value);
  }
  get firstElementChild() {
    return null;
  }
}

function installDom() {
  const listeners = {};
  const root = new Element('div');
  root.id = 'app';
  const documentElement = new Element('html');
  const body = new Element('body');
  const head = new Element('head');
  globalThis.Node = Node;
  globalThis.document = {
    hidden: false,
    activeElement: null,
    title: '',
    documentElement,
    body,
    head,
    getElementById: (id) => (id === 'app' ? root : null),
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => new TextNode(text),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    execCommand: () => false,
  };
  globalThis.window = {
    document: globalThis.document,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    removeEventListener() {},
    dispatchEvent(event) {
      for (const fn of listeners[event.type] || []) fn(event);
      return true;
    },
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (...args) => clearTimeout(...args),
  };
  globalThis.location = { hash: '#/research' };
  const stored = new Map();
  globalThis.localStorage = {
    getItem: (key) => (stored.has(key) ? stored.get(key) : null),
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: (key) => stored.delete(key),
  };
  globalThis.requestAnimationFrame = (fn) => fn();
  return root;
}

function json(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

async function waitFor(label, fn) {
  const start = Date.now();
  for (;;) {
    if (fn()) return;
    if (Date.now() - start > 2000) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('a research open does not flash an empty list, and a signed-out open stays on the login screen', async () => {
  const root = installDom();
  const rejections = [];
  const onRejection = (err) => rejections.push(err);
  process.on('unhandledRejection', onRejection);
  let research = null;
  let researchCalls = 0;
  globalThis.fetch = async (url) => {
    if (url === '/api/me') return json({ authed: true, host: 'mac' });
    if (url === '/api/conversations') return json({ conversations: [] });
    if (url === '/api/projects') return json({ projects: [] });
    if (url === '/api/tasks') return json({ tasks: [] });
    if (url === '/api/bots') return json({ bots: [] });
    if (url === '/api/research') {
      researchCalls += 1;
      if (researchCalls === 1) {
        await new Promise((resolve) => {
          research = resolve;
        });
        return json({ threads: [] });
      }
      return json({ error: 'Please sign in.' }, 401);
    }
    return json({});
  };

  await import('../public/js/main.js');
  await waitFor('the research list request', () => research);
  assert.equal(root.textContent.includes('No research yet'), false);

  research();
  await waitFor('the empty research list', () => root.textContent.includes('No research yet'));
  await waitFor('the research screen', () => root.textContent.includes('Ordinary deep research'));

  location.hash = '#/research/r1';
  window.dispatchEvent(new Event('hashchange'));
  await waitFor('the login screen', () => root.textContent.includes('Welcome back'));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(root.textContent.includes('Welcome back'), true);
  assert.equal(root.textContent.includes('Ordinary deep research'), false);
  assert.equal(rejections.length, 0, rejections.map((err) => err?.stack || String(err)).join('\n'));
  process.removeListener('unhandledRejection', onRejection);
});
