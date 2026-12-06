// Start-up, sign-in, the sidebar, and moving between screens.
import { get, post } from './api.js';
import { h, clear, fill, fail, icon, debounce, watchViewport, swipeDrawer } from './util.js';
import { forgetModels } from './models.js';
import { chatView } from './chat.js';
import { duetView, KIND_LABEL } from './duet.js';
import { terminalView } from './terminal.js';
import { settingsView } from './settings.js';
import { channelView, loadChannels, channels, createChannel } from './channels.js';
import { makeView } from './make.js';

const root = document.getElementById('app');
watchViewport();
let view = null;
let viewToken = 0;
let conversations = [];
let ui = null;
// What the sidebar search box currently shows: null, or { query, results }.
let found = null;

const app = {
  me: null,
  navigate(hash, force = false) {
    if (location.hash === hash) {
      if (force) route();
    } else {
      location.hash = hash;
    }
  },
  // Set when a conversation is about to be started inside a channel.
  pendingChannel: null,
  async refreshList() {
    try {
      [conversations] = await Promise.all([get('/api/conversations').then((r) => r.conversations), loadChannels().catch(() => [])]);
      paintList();
    } catch {
      // The list is a convenience; the next navigation retries it.
    }
  },
  setTheme(value) {
    if (value) localStorage.setItem('theme', value);
    else localStorage.removeItem('theme');
    applyTheme();
  },
  async signOut(everywhere = false) {
    await post(everywhere ? '/api/logout-all' : '/api/logout').catch(() => {});
    showLogin();
  },
};

function applyTheme() {
  const theme = localStorage.getItem('theme');
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

// ---------------------------------------------------------------- sign in

function showLogin(message = '') {
  view?.destroy?.();
  view = null;
  ui = null;
  found = null;
  app.me = null;
  forgetModels();
  const password = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Password', placeholder: 'Password' });
  const error = h('p', { class: 'form-error', role: 'alert' }, message);
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  clear(root).append(
    h(
      'div',
      { class: 'login' },
      h(
        'form',
        { class: 'login-card', onsubmit: async (e) => {
          e.preventDefault();
          button.disabled = true;
          error.textContent = '';
          try {
            app.me = await post('/api/login', { password: password.value });
            showShell();
          } catch (err) {
            error.textContent = err.message;
            button.disabled = false;
            password.select();
          }
        } },
        h('div', { class: 'brand', style: 'margin-bottom:1.2rem' }, h('img', { src: '/icon.svg', alt: '' }), h('span', null, 'Switchboard')),
        h('h1', null, 'Welcome back'),
        h('p', null, 'One private line to all your models.'),
        h('label', { class: 'field' }, password),
        button,
        error,
      ),
    ),
  );
  password.focus();
}

// ---------------------------------------------------------------- shell

function showShell() {
  const list = h('div', { class: 'conv-list' });
  const channelList = h('div', { class: 'channel-list' });
  const sectionTitle = h('span');
  const newButton = h('a', { class: 'btn ghost small icon', title: 'New', 'aria-label': 'New conversation' }, icon('plus'));
  const main = h('div', { class: 'view' });
  const search = h('input', { type: 'search', class: 'side-search', placeholder: 'Search every conversation', 'aria-label': 'Search every conversation', spellcheck: 'false' });
  let searchToken = 0;
  const runSearch = debounce(async () => {
    const q = search.value.trim();
    const token = ++searchToken;
    if (q.length < 2) {
      found = null;
      return paintList();
    }
    try {
      const res = await get(`/api/search?q=${encodeURIComponent(q)}`);
      // A slower, older answer must not overwrite a newer one.
      if (token !== searchToken) return undefined;
      found = { query: q, results: res.results };
    } catch (err) {
      if (token !== searchToken) return undefined;
      found = { query: q, results: [], error: err.message };
    }
    return paintList();
  }, 180);
  search.addEventListener('input', runSearch);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      search.value = '';
      runSearch();
    }
  });
  const nav = h(
    'nav',
    { class: 'nav' },
    [['chat', 'Chat'], ['duet', 'Duet'], ['make', 'Make'], ['terminal', 'Terminal'], ['settings', 'Settings']].map(([key, label]) => h('a', { href: `#/${key}`, dataset: { nav: key } }, icon(key), label)),
  );
  const shell = h(
    'div',
    { class: 'shell' },
    h(
      'aside',
      { class: 'sidebar' },
      h('div', { class: 'sidebar-head' }, h('a', { class: 'brand', href: '#/chat', style: 'text-decoration:none;color:inherit' }, h('img', { src: '/icon.svg', alt: '' }), h('span', null, 'Switchboard'))),
      nav,
      h('div', { class: 'side-search-wrap' }, search),
      h('div', { class: 'side-section' }, h('span', null, 'Channels'), h('button', { class: 'btn ghost small icon', type: 'button', title: 'New channel', 'aria-label': 'New channel', onclick: () => createChannel(app) }, icon('plus'))),
      channelList,
      h('div', { class: 'side-section' }, sectionTitle, newButton),
      list,
      h('div', { class: 'sidebar-foot' }, h('span', { class: 'where', title: `Running on ${app.me.host}` }, `on ${app.me.host}`), h('button', { class: 'btn ghost small', type: 'button', onclick: () => app.signOut() }, 'Sign out')),
    ),
    h('div', { class: 'scrim', onclick: () => shell.classList.remove('drawer') }),
    h(
      'div',
      { class: 'main' },
      h('div', { class: 'topbar' }, h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Menu', onclick: () => shell.classList.add('drawer') }, icon('menu')), h('span', { class: 'brand' }, h('span', null, 'Switchboard')), h('span', { class: 'grow' })),
      main,
    ),
  );
  ui = { shell, list, channelList, sectionTitle, newButton, main, nav };
  swipeDrawer(shell, shell.querySelector('.sidebar'));
  clear(root).append(shell);
  if (!location.hash || location.hash === '#') location.hash = '#/chat';
  app.refreshList();
  route();
}

function currentRoute() {
  const [section = 'chat', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { section: ['chat', 'duet', 'make', 'channel', 'terminal', 'settings'].includes(section) ? section : 'chat', arg };
}

function paintList() {
  if (!ui) return;
  const { section, arg } = currentRoute();
  const duet = section === 'duet';
  for (const a of ui.nav.children) a.classList.toggle('active', a.dataset.nav === section);
  // Channels, under their group names. "Everything" is the plain lists below.
  const all = channels();
  const groups = [...new Set(all.map((c) => c.group || ''))].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  fill(
    ui.channelList,
    all.length
      ? groups.map((g) => [
          g ? h('div', { class: 'channel-group' }, g) : null,
          all.filter((c) => (c.group || '') === g).map((c) => h('a', { class: `conv-item channel ${section === 'channel' && c.id === arg ? 'active' : ''}`, href: `#/channel/${c.id}`, title: c.name }, h('span', { class: 'hash' }, '#'), h('span', { class: 't' }, c.name), c.conversations ? h('span', { class: 'n' }, String(c.conversations)) : null)),
        ])
      : h('div', { class: 'conv-empty' }, 'Group chats by topic.'),
  );
  if (found) {
    // Search results span chats and duets alike.
    ui.sectionTitle.textContent = found.results.length === 1 ? '1 result' : `${found.results.length} results`;
    ui.newButton.hidden = true;
    fill(
      ui.list,
      found.results.length
        ? found.results.map((c) =>
            h(
              'a',
              { class: `conv-item hit ${c.id === arg ? 'active' : ''}`, href: `#/${c.kind === 'chat' ? 'chat' : 'duet'}/${c.id}`, title: c.title || '' },
              h('span', { class: 't' }, c.title || 'Untitled', c.kind === 'chat' ? null : h('span', { class: 'k' }, ` ${{ compare: 'A|B', debate: 'A⇄B', cowrite: '¶' }[c.kind] || ''}`)),
              c.snippet ? h('span', { class: 's' }, marked(c.snippet, found.query)) : null,
            ),
          )
        : h('div', { class: 'conv-empty' }, found.error || `Nothing mentions “${found.query}”.`),
    );
    return;
  }
  ui.newButton.hidden = false;
  ui.sectionTitle.textContent = duet ? 'Duets' : 'Chats';
  ui.newButton.href = duet ? '#/duet' : '#/chat';
  const items = conversations.filter((c) => (duet ? c.kind !== 'chat' : c.kind === 'chat'));
  fill(
    ui.list,
    items.length
      ? items.map((c) =>
          h(
            'a',
            { class: `conv-item ${c.id === arg ? 'active' : ''}`, href: `#/${duet ? 'duet' : 'chat'}/${c.id}`, title: c.title || '' },
            c.busy ? h('span', { class: 'dot', title: 'Working' }) : null,
            h('span', { class: 't' }, c.title || (duet ? 'Untitled duet' : 'New chat')),
            duet ? h('span', { class: 'k' }, { compare: 'A|B', debate: 'A⇄B', cowrite: '¶' }[c.kind] || '') : null,
          ),
        )
      : h('div', { class: 'conv-empty' }, duet ? 'No duets yet.' : 'No chats yet.'),
  );
}

// The excerpt with the searched words set off, built from text nodes only.
function marked(snippet, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = snippet.toLowerCase();
  const out = [];
  let at = 0;
  while (at < snippet.length) {
    let next = -1;
    let len = 0;
    for (const w of words) {
      const i = lower.indexOf(w, at);
      if (i >= 0 && (next < 0 || i < next)) {
        next = i;
        len = w.length;
      }
    }
    if (next < 0) break;
    if (next > at) out.push(snippet.slice(at, next));
    out.push(h('mark', null, snippet.slice(next, next + len)));
    at = next + len;
  }
  if (at < snippet.length) out.push(snippet.slice(at));
  return out;
}

async function route() {
  if (!ui) return;
  const { section, arg } = currentRoute();
  const token = ++viewToken;
  ui.shell.classList.remove('drawer');
  document.querySelector('.popover')?.remove();
  document.querySelector('.menu')?.remove();
  view?.destroy?.();
  view = null;
  paintList();
  let next;
  try {
    if (section === 'chat') next = await chatView(app, arg);
    else if (section === 'duet') next = await duetView(app, arg);
    else if (section === 'make') next = await makeView(app, arg);
    else if (section === 'channel') next = await channelView(app, arg);
    else if (section === 'terminal') next = await terminalView(app);
    else next = await settingsView(app, arg);
  } catch (err) {
    if (err.status === 401) return;
    next = { el: h('div', { class: 'view' }, h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That did not load'), h('p', null, err.message), h('button', { class: 'btn', type: 'button', onclick: () => route() }, 'Try again')))) };
  }
  // The user may have moved on while this screen was loading.
  if (token !== viewToken) return next.destroy?.();
  view = next;
  ui.main.replaceWith(next.el);
  ui.main = next.el;
  document.title = section === 'chat' ? 'Switchboard' : `${{ duet: 'Duet', make: 'Make', channel: 'Channel', terminal: 'Terminal', settings: 'Settings' }[section]} · Switchboard`;
  return undefined;
}

window.addEventListener('hashchange', route);
window.addEventListener('signed-out', () => app.me && showLogin('Your session ended. Please sign in again.'));

// ---------------------------------------------------------------- boot

applyTheme();
(async () => {
  try {
    const me = await get('/api/me');
    if (me.authed) {
      app.me = me;
      showShell();
    } else {
      showLogin();
    }
  } catch (err) {
    clear(root).append(h('p', { class: 'boot' }, err.message));
    fail(err);
  }
})();

export { KIND_LABEL };
