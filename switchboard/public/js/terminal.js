// The Terminal screen: real shell sessions on the computer running Switchboard.
import { get, post, del } from './api.js';
import { h, fill, fail, confirmBox } from './util.js';

const THEME = {
  background: '#17171a', foreground: '#e6e3da', cursor: '#d3ad66', cursorAccent: '#17171a', selectionBackground: '#3d4c63',
  black: '#1d1d20', red: '#e8938b', green: '#8ccfa8', yellow: '#d3ad66', blue: '#a3c0e6', magenta: '#c9a7e0', cyan: '#8fd0d6', white: '#e6e3da',
  brightBlack: '#6f6b62', brightRed: '#f2aaa3', brightGreen: '#a6dfbd', brightYellow: '#e6c486', brightBlue: '#bcd3f0', brightMagenta: '#dbc0ee', brightCyan: '#aee0e5', brightWhite: '#ffffff',
};

const KEYS = [
  ['esc', '\x1b'], ['tab', '\t'], ['ctrl', null], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'],
  ['^C', '\x03'], ['^D', '\x04'], ['|', '|'], ['~', '~'], ['/', '/'], ['-', '-'],
];

export async function terminalView(app) {
  const el = h('div', { class: 'view' });
  const tabs = h('div', { class: 'term-tabs' });
  const wrap = h('div', { class: 'term-wrap' });
  const note = h('div', { class: 'term-note', hidden: true });
  const keybar = h('div', { class: 'keybar' });
  wrap.append(note);
  el.append(h('div', { class: 'view-head' }, h('h2', null, 'Terminal'), h('span', { class: 'chip' }, `on ${app.me.host}`)), tabs, wrap, keybar);

  let sessions = [];
  let active = null;
  let ws = null;
  let closedOnPurpose = false;
  let retry = null;
  let ctrl = false;
  let replays = 0; // screens being drawn again from the saved output

  const term = new window.Terminal({
    cursorBlink: true,
    fontFamily: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: 13.5,
    lineHeight: 1.2,
    scrollback: 8000,
    theme: THEME,
    allowProposedApi: false,
    macOptionIsMeta: true,
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);

  const send = (msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));
  const resize = () => {
    if (!wrap.isConnected || wrap.clientHeight < 20) return;
    try {
      fit.fit();
    } catch {
      return;
    }
    send({ t: 'r', c: term.cols, r: term.rows });
  };
  term.onData((data) => {
    // Old output can hold questions a program once asked the terminal. Its
    // answers must not reach the shell a second time, as if they were typed.
    if (replays) return;
    if (ctrl && data.length === 1) {
      const code = data.toUpperCase().charCodeAt(0);
      if (code >= 64 && code <= 95) data = String.fromCharCode(code - 64);
      setCtrl(false);
    }
    send({ t: 'i', d: data });
  });

  const setCtrl = (on) => {
    ctrl = on;
    keybar.querySelector('[data-k="ctrl"]')?.classList.toggle('on', on);
  };
  keybar.append(
    KEYS.map(([label, seq]) =>
      h('button', { type: 'button', dataset: { k: label }, onclick: () => {
        if (label === 'ctrl') setCtrl(!ctrl);
        else send({ t: 'i', d: seq });
        term.focus();
      } }, label),
    ),
  );

  const showNote = (content) => {
    note.replaceChildren(content);
    note.hidden = false;
  };

  function connect(id) {
    clearTimeout(retry);
    closedOnPurpose = true;
    ws?.close();
    closedOnPurpose = false;
    active = id;
    paintTabs();
    term.reset();
    note.hidden = true;
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/term?id=${id}`);
    ws = socket;
    socket.onopen = () => {
      resize();
      term.focus();
    };
    socket.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'o') term.write(msg.d);
      else if (msg.t === 's') {
        term.reset();
        replays += 1;
        term.write(msg.d, () => (replays -= 1));
        if (msg.exited) ended(id, msg.code);
      } else if (msg.t === 'x') ended(id, msg.code);
    };
    socket.onclose = () => {
      if (closedOnPurpose || ws !== socket || !el.isConnected) return;
      const session = sessions.find((s) => s.id === id);
      if (!session || session.exited) return;
      // The session keeps running on the server; reattach to it.
      term.write('\r\n\x1b[33m[connection lost; reconnecting…]\x1b[0m\r\n');
      retry = setTimeout(() => refresh().then(() => sessions.some((s) => s.id === id) && connect(id)).catch(() => (retry = setTimeout(() => connect(id), 3000))), 1500);
    };
  }

  function ended(id, code) {
    const session = sessions.find((s) => s.id === id);
    if (session) session.exited = true;
    term.write(`\r\n\x1b[2m[session ended${code === null || code === undefined ? '' : ` with code ${code}`}]\x1b[0m\r\n`);
    paintTabs();
  }

  function paintTabs() {
    fill(
      tabs,
      sessions.map((s) =>
        h(
          'span',
          { class: `term-tab ${s.id === active ? 'active' : ''}`, onclick: () => s.id !== active && connect(s.id) },
          s.title + (s.exited ? ' (ended)' : ''),
          h('button', { class: 'x', type: 'button', title: 'Close this session', 'aria-label': `Close ${s.title}`, onclick: (e) => { e.stopPropagation(); closeSession(s); } }, '×'),
        ),
      ),
      h('button', { class: 'btn small', type: 'button', onclick: () => create() }, '+ New'),
    );
  }

  async function refresh() {
    sessions = (await get('/api/terminals')).sessions;
  }

  async function create() {
    try {
      const { session } = await post('/api/terminals', { cols: term.cols || 100, rows: term.rows || 30 });
      sessions.push(session);
      connect(session.id);
    } catch (err) {
      fail(err);
    }
  }

  async function closeSession(s) {
    if (!s.exited && !(await confirmBox(`Close ${s.title}?`, 'Anything still running in it will be stopped.', 'Close it', true))) return;
    try {
      await del(`/api/terminals/${s.id}`);
    } catch (err) {
      fail(err);
    }
    sessions = sessions.filter((x) => x.id !== s.id);
    if (active === s.id) {
      active = null;
      closedOnPurpose = true;
      ws?.close();
      term.reset();
      if (sessions.length) connect(sessions[sessions.length - 1].id);
      else showNote(h('div', null, h('p', null, 'No terminal sessions are open.'), h('button', { class: 'btn primary', type: 'button', onclick: () => create() }, 'Open a terminal')));
    }
    paintTabs();
  }

  const observer = new ResizeObserver(() => resize());

  // xterm measures its container, so it has to be on the page first.
  requestAnimationFrame(async () => {
    term.open(wrap);
    observer.observe(wrap);
    try {
      fit.fit();
    } catch {
      // Not laid out yet; the resize observer will try again.
    }
    try {
      await refresh();
      const live = sessions.filter((s) => !s.exited);
      if (live.length) connect(live[live.length - 1].id);
      else await create();
    } catch (err) {
      fail(err);
    }
  });

  return {
    el,
    destroy: () => {
      clearTimeout(retry);
      closedOnPurpose = true;
      observer.disconnect();
      ws?.close();
      term.dispose();
    },
  };
}
