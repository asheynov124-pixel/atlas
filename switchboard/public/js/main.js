// Start-up, sign-in, the sidebar, and moving between screens.
import { get, post } from './api.js';
import { h, clear, fill, fail, toast, icon } from './util.js';
import { forgetModels } from './models.js';
import { chatView } from './chat.js';
import { duetView } from './duet.js';
import { terminalView } from './terminal.js';
import { settingsView } from './settings.js';
import { projectsView } from './projects.js';
import { tasksView } from './tasks.js';
import { botsView } from './bots.js';
import { researchView } from './research.js';

const root = document.getElementById('app');
let view = null;
let viewToken = 0;
let conversations = [];
let projects = [];
let tasks = [];
let bots = [];
let researchThreads = [];
// False until the first successful read, so a research URL does not flash
// "No research yet" while the list is still on its way.
let researchLoaded = false;
let ui = null;
// The message being written when the sign-in ran out, and its page address.
let draft = null;

const app = {
  me: null,
  navigate(hash, force = false) {
    if (location.hash === hash) {
      if (force) route();
    } else {
      location.hash = hash;
    }
  },
  async refreshList() {
    try {
      const [conv, proj, taskList, botList] = await Promise.all([
        get('/api/conversations'),
        get('/api/projects').catch(() => ({ projects: [] })),
        get('/api/tasks').catch(() => ({ tasks: [] })),
        get('/api/bots').catch(() => ({ bots: [] })),
      ]);
      conversations = conv.conversations;
      projects = proj.projects || [];
      tasks = taskList.tasks || [];
      bots = botList.bots || [];
      paintList();
    } catch {
      // The list is a convenience; the next navigation retries it.
    }
  },
  // Drops a conversation from the sidebar immediately. Deleting one and then
  // opening #/chat must not treat the deleted row, still in the old list, as
  // the conversation to resume.
  forgetConversation(id) {
    conversations = conversations.filter((c) => c.id !== id);
    paintList();
  },
  async refreshResearch() {
    try {
      researchThreads = (await get('/api/research')).threads || [];
      researchLoaded = true;
      if (ui && currentRoute().section === 'research') paintList();
    } catch {
      // The list is a convenience. A 401 has already signed the user out.
    }
  },
  setTheme(value) {
    if (value) localStorage.setItem('theme', value);
    else localStorage.removeItem('theme');
    applyTheme();
  },
  async signOut(everywhere = false) {
    try {
      await post(everywhere ? '/api/logout-all' : '/api/logout');
    } catch (err) {
      // A 401 has already brought up the sign-in page. After anything else the
      // sessions may still be open, and the sign-in page would say otherwise.
      if (err.status === 401) draft = null;
      else toast(`${everywhere ? 'Your devices may still be signed in.' : 'You may still be signed in.'} ${err.message}`, 'bad');
      return;
    }
    draft = null;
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
        h('p', null, 'A private conversation with Claude.'),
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
  const sectionTitle = h('span');
  const newButton = h('a', { class: 'btn ghost small icon', title: 'New', 'aria-label': 'New conversation' }, icon('plus'));
  const main = h('div', { class: 'view' });
  const nav = h(
    'nav',
    { class: 'nav' },
    [['chat', 'Chat'], ['research', 'Research'], ['projects', 'Projects'], ['tasks', 'Tasks'], ['bots', 'Bots'], ['terminal', 'Terminal'], ['settings', 'Connections & settings']].map(([key, label]) => h('a', { href: `#/${key}`, dataset: { nav: key } }, icon(key), label)),
  );
  const shell = h(
    'div',
    { class: 'shell' },
    h(
      'aside',
      { class: 'sidebar' },
      h('div', { class: 'sidebar-head' }, h('a', { class: 'brand', href: '#/chat', style: 'text-decoration:none;color:inherit' }, h('img', { src: '/icon.svg', alt: '' }), h('span', null, 'Switchboard'))),
      nav,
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
  ui = { shell, list, sectionTitle, newButton, main, nav };
  clear(root).append(shell);
  if (!location.hash || location.hash === '#') location.hash = '#/chat';
  app.refreshList().then(() => route());
}

function currentRoute() {
  const [section = 'chat', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { section: ['chat', 'duet', 'projects', 'tasks', 'bots', 'terminal', 'settings', 'research'].includes(section) ? section : 'chat', arg };
}

const KIND_MARK = { compare: 'A|B', debate: 'A⇄B', cowrite: '¶' };

function paintList() {
  if (!ui) return;
  const { section, arg } = currentRoute();
  if (section === 'research') {
    ui.sectionTitle.textContent = 'Research';
    ui.newButton.href = '#/research';
    ui.newButton.title = 'New research';
    ui.newButton.setAttribute('aria-label', 'New research');
    fill(
      ui.list,
      !researchLoaded
        ? null
        : researchThreads.length
          ? researchThreads.map((t) =>
              h(
                'a',
                { class: `conv-item ${t.id === arg ? 'active' : ''}`, href: `#/research/${t.id}`, title: t.title || '' },
                t.status === 'running' ? h('span', { class: 'dot', title: 'Working' }) : null,
                h('span', { class: 't' }, t.title || 'Research'),
              ),
            )
          : h('div', { class: 'conv-empty' }, 'No research yet.'),
    );
    for (const a of ui.nav.children) a.classList.toggle('active', a.dataset.nav === 'research');
    return;
  }
  const listingProjects = section === 'projects';
  const listingTasks = section === 'tasks';
  const listingBots = section === 'bots';
  ui.sectionTitle.textContent = listingProjects ? 'Projects' : listingTasks ? 'Tasks' : listingBots ? 'Bots' : 'Conversations';
  ui.newButton.href = listingProjects ? '#/projects/new' : listingTasks ? '#/tasks/new' : listingBots ? '#/bots/new' : '#/chat/new';
  ui.newButton.title = listingProjects ? 'New project' : listingTasks ? 'New task' : listingBots ? 'New bot' : 'New conversation';
  ui.newButton.setAttribute('aria-label', listingProjects ? 'New project' : listingTasks ? 'New task' : listingBots ? 'New bot' : 'New conversation');
  const loose = conversations.filter((c) => !c.projectId && !c.botId);
  fill(
    ui.list,
    listingProjects
      ? projects.length
        ? projects.map((p) =>
            h(
              'a',
              { class: `conv-item ${p.id === arg ? 'active' : ''}`, href: `#/projects/${p.id}`, title: p.title || '' },
              h('span', { class: 't' }, p.title || 'Untitled project'),
            ),
          )
        : h('div', { class: 'conv-empty' }, 'No projects yet.')
      : listingTasks
        ? tasks.length
          ? tasks.map((t) =>
              h(
                'a',
                { class: `conv-item ${t.convId === arg ? 'active' : ''}`, href: `#/chat/${t.convId}`, title: t.title || '' },
                t.live ? h('span', { class: 'dot', title: 'Working' }) : null,
                h('span', { class: 't' }, t.title || 'Task'),
              ),
            )
          : h('div', { class: 'conv-empty' }, 'No tasks yet.')
        : listingBots
          ? bots.length
            ? bots.map((b) =>
                h(
                  'a',
                  { class: `conv-item ${b.id === arg ? 'active' : ''}`, href: `#/bots/${b.id}`, title: b.job || '' },
                  b.live ? h('span', { class: 'dot', title: 'Working' }) : null,
                  h('span', { class: 't' }, b.name || 'Bot'),
                ),
              )
            : h('div', { class: 'conv-empty' }, 'No bots yet.')
        : loose.length
        ? loose.map((c) =>
            h(
              'a',
              { class: `conv-item ${c.id === arg ? 'active' : ''}`, href: c.kind === 'chat' ? `#/chat/${c.id}` : `#/duet/${c.id}`, title: c.title || '' },
              c.busy ? h('span', { class: 'dot', title: 'Working' }) : null,
              h('span', { class: 't' }, c.title || (c.kind === 'chat' ? 'New chat' : 'Untitled')),
              KIND_MARK[c.kind] ? h('span', { class: 'k' }, KIND_MARK[c.kind]) : null,
            ),
          )
        : h('div', { class: 'conv-empty' }, 'No conversations yet.'),
  );
  const navKey = section === 'duet' ? 'chat' : section;
  for (const a of ui.nav.children) a.classList.toggle('active', a.dataset.nav === navKey);
}

async function route() {
  if (!ui) return;
  const { section, arg } = currentRoute();
  if (section === 'duet' && !arg) {
    app.navigate('#/chat');
    return;
  }
  // Opening the app, or the Chat tab, resumes the latest Claude conversation
  // that is not inside a project. Project chats stay with their project.
  if (section === 'chat' && !arg) {
    const latest = conversations.find((c) => c.kind === 'chat' && !c.projectId && !c.botId);
    if (latest) {
      app.navigate(`#/chat/${latest.id}`);
      return;
    }
  }
  if (section === 'projects' && !arg && projects[0]) {
    app.navigate(`#/projects/${projects[0].id}`);
    return;
  }
  const token = ++viewToken;
  ui.shell.classList.remove('drawer');
  document.querySelector('.popover')?.remove();
  document.querySelector('.menu')?.remove();
  view?.destroy?.();
  view = null;
  if (section === 'research') await app.refreshResearch();
  // A 401 signs the user out and clears the shell before this returns.
  // The login screen is already up; touching ui.main would throw.
  if (!ui || token !== viewToken) return;
  paintList();
  let next;
  try {
    if (section === 'chat') next = await chatView(app, arg);
    else if (section === 'duet') next = await duetView(app, arg);
    else if (section === 'projects') next = await projectsView(app, arg);
    else if (section === 'tasks') next = await tasksView(app, arg);
    else if (section === 'bots') next = await botsView(app, arg);
    else if (section === 'research') next = await researchView(app, arg);
    else if (section === 'terminal') next = await terminalView(app);
    else next = await settingsView(app, arg);
  } catch (err) {
    if (err.status === 401) return;
    next = { el: h('div', { class: 'view' }, h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That did not load'), h('p', null, err.message), h('button', { class: 'btn', type: 'button', onclick: () => route() }, 'Try again')))) };
  }
  // The user may have moved on, or been signed out, while this screen was loading.
  if (token !== viewToken || !ui) return next?.destroy?.();
  view = next;
  ui.main.replaceWith(next.el);
  ui.main = next.el;
  const box = draft?.at === location.hash && next.el.querySelector('.composer')?.box;
  if (box) {
    box.setText(draft.text);
    draft = null;
  }
  document.title = section === 'chat' || section === 'duet' ? 'Switchboard' : `${{ projects: 'Projects', tasks: 'Tasks', bots: 'Bots', terminal: 'Terminal', settings: 'Settings', research: 'Research' }[section]} · Switchboard`;
  return undefined;
}

window.addEventListener('hashchange', route);
window.addEventListener('signed-out', () => {
  if (!app.me) return;
  const text = view?.el.querySelector('.composer')?.box?.unsent();
  if (text) draft = { at: location.hash, text };
  showLogin('Your session ended. Please sign in again.');
});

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

