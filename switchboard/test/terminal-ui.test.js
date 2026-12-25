// The terminal page with the terminal it ships with, on a stand-in for the
// parts of a browser it needs. What it sends to the shell is what counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { waitFor } from './helpers.js';

class Node {}
class Element extends Node {
  constructor() {
    super();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.classList = { toggle() {} };
  }
  setAttribute() {}
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  querySelector() {
    return null;
  }
  getContext() {
    return null;
  }
}

globalThis.Node = Node;
globalThis.window = globalThis;
globalThis.self = globalThis;
globalThis.document = { createElement: () => new Element(), createTextNode: () => new Node(), addEventListener() {}, querySelector: () => null, body: new Element() };
globalThis.location = { protocol: 'http:', host: '127.0.0.1' };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = (fn) => fn();
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};

const sockets = [];
globalThis.WebSocket = class {
  constructor() {
    this.readyState = 1;
    this.sent = [];
    sockets.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {}
  receive(msg) {
    this.onmessage({ data: JSON.stringify(msg) });
  }
};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ sessions: [{ id: 't_one', title: 'Shell 1', exited: false }] }) });

// Loaded the way the page's script tag does, which leaves it on the window.
vm.runInThisContext(fs.readFileSync(new URL('../public/vendor/xterm.js', import.meta.url), 'utf8'));
const { Terminal } = globalThis;
let term;
globalThis.Terminal = class extends Terminal {
  constructor(options) {
    super(options);
    term = this;
  }
  open() {}
  focus() {}
};
globalThis.FitAddon = { FitAddon: class { activate() {} dispose() {} fit() {} } };

const { terminalView } = await import('../public/js/terminal.js');

// Two things programs ask a terminal: what it is, and where the cursor is.
const QUESTIONS = '\x1b[c\x1b[6n';
const written = () => new Promise((resolve) => term.write('', resolve));

async function openPage(t) {
  sockets.length = 0;
  const view = await terminalView({ me: { host: 'this Mac' } });
  t.after(() => view.destroy());
  await waitFor(() => sockets.length === 1);
  const [socket] = sockets;
  return { socket, typed: () => socket.sent.filter((m) => m.t === 'i').map((m) => m.d) };
}

test('drawing old output again types nothing into the shell', async (t) => {
  const { socket, typed } = await openPage(t);
  socket.receive({ t: 's', d: `old output ${QUESTIONS}` });
  await written();
  assert.deepEqual(typed(), []);
});

test('a program that asks now is still answered, and typing works', async (t) => {
  const { socket, typed } = await openPage(t);
  socket.receive({ t: 's', d: '' });
  socket.receive({ t: 's', d: `old output ${QUESTIONS}` });
  socket.receive({ t: 'o', d: '\x1b[c' });
  await written();
  assert.deepEqual(typed(), ['\x1b[?1;2c']);
  term.input('ls\r');
  assert.deepEqual(typed().slice(1), ['ls\r']);
});
