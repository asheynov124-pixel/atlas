// Enough of a browser for the page's own modules to run in plain Node: a
// small element tree, an address bar, window events, and an event stream the
// test drives by hand.

class Node {}
class TextNode extends Node {
  constructor(text) {
    super();
    this.textContent = String(text);
  }
}

function matches(el, selector) {
  const [, tag, id, classes] = /^([a-z0-9]*)(?:#([\w-]+))?((?:\.[\w-]+)*)$/i.exec(selector) || [];
  if (tag === undefined) return false;
  if (tag && el.tagName !== tag.toUpperCase()) return false;
  if (id && el.attributes.id !== id) return false;
  const own = String(el.className).split(/\s+/);
  return classes.split('.').filter(Boolean).every((name) => own.includes(name));
}

class Element extends Node {
  constructor(tag) {
    super();
    Object.assign(this, {
      tagName: tag.toUpperCase(), className: '', dataset: {}, style: {}, children: [], attributes: {}, listeners: {},
      hidden: false, value: '', checked: false, disabled: false, parent: null, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    });
    this.classList = {
      list: () => String(this.className).split(/\s+/).filter(Boolean),
      add: (name) => this.classList.toggle(name, true),
      remove: (name) => this.classList.toggle(name, false),
      toggle: (name, on = !this.classList.list().includes(name)) => {
        this.className = [...this.classList.list().filter((n) => n !== name), ...(on ? [name] : [])].join(' ');
      },
    };
  }
  get isConnected() {
    return this === document.body || Boolean(this.parent?.isConnected);
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  removeEventListener() {}
  append(...nodes) {
    for (const item of nodes) {
      if (item === null || item === undefined) continue;
      const node = item instanceof Node ? item : new TextNode(item);
      node.parent?.removeChild(node);
      node.parent = this;
      this.children.push(node);
    }
  }
  appendChild(node) {
    this.append(node);
    return node;
  }
  removeChild(node) {
    this.children = this.children.filter((child) => child !== node);
    node.parent = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) this.removeChild(child);
    this.append(...nodes);
  }
  replaceWith(node) {
    if (!this.parent) return;
    const { parent } = this;
    node.parent?.removeChild(node);
    parent.children[parent.children.indexOf(this)] = node;
    node.parent = parent;
    this.parent = null;
  }
  before(node) {
    node.parent = this.parent;
    this.parent.children.splice(this.parent.children.indexOf(this), 0, node);
  }
  remove() {
    this.parent?.removeChild(this);
  }
  contains(node) {
    return this.all().includes(node);
  }
  all() {
    return [this, ...this.children.flatMap((child) => (child instanceof Element ? child.all() : []))];
  }
  querySelectorAll(selectors) {
    const parts = selectors.split(',').map((s) => s.trim());
    return this.all().filter((el) => el !== this && parts.some((s) => matches(el, s)));
  }
  querySelector(selectors) {
    return this.querySelectorAll(selectors)[0] || null;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  set textContent(value) {
    this.replaceChildren(new TextNode(value));
  }
  get textContent() {
    return this.children.map((child) => child.textContent).join('');
  }
  set innerHTML(value) {
    this.textContent = value;
  }
  focus() {
    document.activeElement = this;
  }
  select() {}
  getBoundingClientRect() {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
  // What a person sees: hidden parts are left out.
  get seen() {
    if (this.hidden) return '';
    return this.children.map((child) => (child instanceof Element ? child.seen : child.textContent)).join('');
  }
  async fire(type, event = {}) {
    for (const fn of this.listeners[type] || []) await fn({ preventDefault() {}, target: this, currentTarget: this, ...event });
  }
  click() {
    return this.disabled ? undefined : this.fire('click');
  }
}

export function installPage() {
  const body = new Element('body');
  const app = new Element('div');
  app.setAttribute('id', 'app');
  body.append(app);
  const events = new EventTarget();
  let hash = '';
  globalThis.Node = Node;
  globalThis.location = {
    get hash() {
      return hash;
    },
    set hash(value) {
      if (value === hash) return;
      hash = value;
      queueMicrotask(() => events.dispatchEvent(new Event('hashchange')));
    },
  };
  const stored = new Map();
  globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key) };
  globalThis.document = {
    hidden: false, activeElement: null, body, head: new Element('head'), documentElement: new Element('html'), title: '',
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => new TextNode(text),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (selector) => body.querySelector(selector),
    querySelectorAll: (selector) => body.querySelectorAll(selector),
    addEventListener() {},
    removeEventListener() {},
    execCommand: () => false,
  };
  globalThis.window = {
    document: globalThis.document, innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (id) => clearTimeout(id),
    DOMPurify: { addHook() {}, sanitize: (html) => html },
    marked: { parse: (text) => text },
  };
  globalThis.requestAnimationFrame = (fn) => fn();
  const streams = [];
  globalThis.EventSource = class EventSource {
    static CLOSED = 2;
    constructor(url) {
      Object.assign(this, { url, listeners: {}, readyState: 1 });
      streams.push(this);
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    // One event from the server. As in a browser, a name nobody listens for is dropped.
    send(type, data = {}) {
      for (const fn of this.listeners[type] || []) fn({ data: JSON.stringify(data) });
    }
    // The server, or something in front of it, answered with an error.
    refuse() {
      this.readyState = 2;
      this.onerror?.();
    }
    close() {
      this.readyState = 2;
    }
  };
  return { body, app, streams };
}

export function json(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

export async function until(check, what = 'the page', ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
