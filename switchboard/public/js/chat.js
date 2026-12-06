// The Chat screen: one model, streaming replies, optional terminal access.
import { get, post, patch, del } from './api.js';
import { h, fill, fail, confirmBox, promptBox, openMenu, download, icon, renderMarkdown } from './util.js';
import { loadModels, modelPicker, defaultModel, defaultEffort, effortControl, hasModels, hasConnections } from './models.js';
import { Thread, composer, runSession, toMarkdown, toSections } from './thread.js';
import { buildDocx } from './docx.js';
import { loadLibrary, promptsButton, personaSelect } from './library.js';
import { pendingChip, channelName, moveMenu } from './channels.js';

// Openers for an empty chat. Each shows off something this app can do, and
// switches on whatever it needs.
const STARTERS = [
  { icon: 'globe', title: 'Brief me on the news', needs: 'web', text: 'Search the web and brief me on the latest developments in: ' },
  { icon: 'spark', title: 'Pressure-test an idea', text: 'Here is my idea. Give me the three strongest objections to it, and how I should answer each:\n\n' },
  { icon: 'terminal', title: 'Inspect this machine', needs: 'terminal', text: 'Tell me how much free disk space this computer has and what is using the most.' },
  { icon: 'pen', title: 'Tighten my draft', text: 'Edit the following for clarity and economy. Keep my voice, cut what does no work, and show me the revised version followed by a short list of what you changed:\n\n' },
  { icon: 'duet', title: 'Get a second opinion', href: '#/duet' },
];

export async function chatView(app, id) {
  await Promise.all([loadModels().catch(fail), loadLibrary().catch(() => [])]);
  return id ? existingChat(app, id) : newChat(app);
}

export function needsConnection(what) {
  return h(
    'div',
    { class: 'empty' },
    h(
      'div',
      { class: 'empty-inner' },
      h('h1', null, hasConnections() ? 'No models to choose from yet' : 'Plug in your first model'),
      h('p', null, hasConnections() ? `Your connections did not return any models. Check them in Connections, then come back to ${what}.` : `Switchboard is the board; the models are the lines. Add an API key for Claude, Grok, GPT, Gemini or any other service, or point it at models running on this computer, and you can ${what}.`),
      h('a', { class: 'btn primary', href: '#/settings' }, 'Open Connections'),
    ),
  );
}

function newChat(app) {
  const el = h('div', { class: 'view' });
  if (!hasModels()) {
    el.append(needsConnection('start chatting'));
    return { el };
  }
  let model = defaultModel(0, 'chat');
  let terminal = false;
  let web = true;
  let personaId = null;
  const persona = personaSelect({ onChange: (p) => (personaId = p?.id || null) });
  const effort = effortControl({ model, value: defaultEffort('chat'), onChange: (level) => (box.el.dataset.effort = level || '') });
  const picker = modelPicker({ value: model, onChange: (ref) => { model = ref; effort.set(ref); box.el.dataset.effort = effort.get() || ''; }, small: true });
  const termToggle = terminalToggle(app, false, (on) => (terminal = on));
  const netToggle = webToggle(app, true, (on) => (web = on));
  const box = composer({
    placeholder: 'Ask anything…',
    left: [picker, effort, persona, netToggle, termToggle, promptsButton(() => box)],
    attach: true,
    onSend: async (text, attachments) => {
      const { conversation } = await post('/api/conversations', { kind: 'chat', settings: { model, terminal, web, effort: effort.get() }, ...(personaId ? { personaId } : {}), ...(app.pendingChannel ? { channelId: app.pendingChannel } : {}) });
      app.pendingChannel = null;
      await post(`/api/conversations/${conversation.id}/send`, { text, attachments });
      app.refreshList();
      app.navigate(`#/chat/${conversation.id}`);
    },
  });
  box.el.dataset.effort = effort.get() || '';
  const switches = { web: netToggle, terminal: termToggle };
  const starters = STARTERS.filter((s) => !s.needs || switches[s.needs]).map((s) =>
    s.href
      ? h('a', { class: 'starter', href: s.href }, icon(s.icon), h('span', null, s.title))
      : h('button', { class: 'starter', type: 'button', title: s.needs === 'terminal' ? 'Turns on Terminal for this chat: the model proposes commands and each waits for your approval' : s.needs === 'web' ? 'Turns on Web for this chat' : '', onclick: () => { switches[s.needs]?.set(true); box.setText(s.text); } }, icon(s.icon), h('span', null, s.title)),
  );
  el.append(
    h(
      'div',
      { class: 'empty hero' },
      h(
        'div',
        { class: 'empty-inner' },
        h('img', { class: 'hero-mark', src: '/icon.svg', alt: '' }),
        h('h1', null, 'What are we working on?'),
        h('p', null, 'Every conversation stays on this computer.'),
        pendingChip(app),
        h('div', { class: 'starters' }, starters),
      ),
    ),
    box.el,
  );
  setTimeout(box.focus);
  return { el };
}

// A lit-or-dark button on the message bar. It is a checkbox underneath.
function toolToggle({ label, glyph, title, initial, onChange }) {
  const input = h('input', { type: 'checkbox', checked: initial, onchange: () => onChange(input.checked) });
  const el = h('label', { class: 'switch pill', title }, input, icon(glyph), h('span', null, label));
  el.set = (on) => {
    if (input.checked === on) return;
    input.checked = on;
    onChange(on);
  };
  return el;
}

// Lets the model propose terminal commands in this chat. You still chat as
// usual; when the model wants to run something it shows the command and waits.
export function terminalToggle(app, initial, onChange) {
  if (!app.me.settings.terminal.aiEnabled) return null;
  return toolToggle({ label: 'Terminal', glyph: 'terminal', initial, onChange, title: 'Terminal: keep chatting as usual, and the model may also propose commands to run on this computer. Each one is shown to you and runs only after you press Approve.' });
}

// Lets the model search the web and read pages in this conversation.
export function webToggle(app, initial, onChange) {
  if (!app.me.settings.web?.enabled) return null;
  return toolToggle({ label: 'Web', glyph: 'globe', initial, onChange, title: 'Web: the model can search and read pages on its own. What it looked at is shown in the reply.' });
}

async function existingChat(app, id) {
  const el = h('div', { class: 'view' });
  let conv;
  let activeRunId;
  try {
    ({ conversation: conv, activeRunId } = await get(`/api/conversations/${id}`));
  } catch (err) {
    el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That conversation is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/chat' }, 'Start a new one'))));
    return { el };
  }
  if (conv.kind !== 'chat') {
    app.navigate(`#/duet/${id}`);
    return { el };
  }

  const title = h('h2', null, conv.title || 'New chat');
  const thread = new Thread();
  // Retry, edit and version switching all hand back the conversation as it
  // now stands; a retry or an edit also starts a reply to follow.
  const show = (data) => {
    conv = data.conversation;
    thread.versions = conv.versions;
    thread.setMessages(conv.messages, { running: Boolean(data.runId) });
    if (data.runId) session.follow(data.runId);
  };
  const act = (path, body) => post(`/api/conversations/${id}/${path}`, body).then(show).catch(fail);
  thread.versions = conv.versions;
  thread.actions = {
    retry: () => act('retry', {}),
    edit: (messageId, text) => act('edit', { messageId, text }),
    switchVersion: (after, index) => act('version', { after, index }),
  };
  const effort = effortControl({ model: conv.settings.model, value: conv.settings.effort || null, onChange: (level) => save({ effort: level }) });
  const paintEffort = () => {
    effort.set(conv.settings.model, conv.settings.effort || null);
    if (box) box.el.dataset.effort = effort.get() || '';
  };
  const save = async (settings) => {
    try {
      ({ conversation: conv } = await patch(`/api/conversations/${id}`, { settings }));
    } catch (err) {
      fail(err);
      picker.set(conv.settings.model);
    }
    paintEffort();
  };
  const picker = modelPicker({ value: conv.settings.model, onChange: (ref) => save({ model: ref }), small: true });
  let box = null;

  const session = runSession({
    convId: id,
    threads: [thread],
    onBusy: (busy) => {
      box.setBusy(busy);
      thread.el.classList.toggle('busy', busy);
    },
    onEvent: async (ev) => {
      if (ev.type === 'title') {
        conv.title = ev.data.title;
        title.textContent = conv.title;
        app.refreshList();
      } else if (ev.type === 'finished' || ev.type === 'lost') {
        // Reconcile with what the server stored.
        try {
          ({ conversation: conv, activeRunId } = await get(`/api/conversations/${id}`));
          thread.versions = conv.versions;
          await thread.idle();
          // Redrawn from what was stored, so Retry and the version arrows sit on the right messages.
          thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
          if (ev.type === 'lost' && activeRunId) session.follow(activeRunId);
        } catch (err) {
          fail(err);
        }
        app.refreshList();
      }
    },
  });

  box = composer({
    placeholder: 'Reply…',
    left: [picker, effort, webToggle(app, Boolean(conv.settings.web), (on) => save({ web: on })), terminalToggle(app, conv.settings.terminal, (on) => save({ terminal: on })), promptsButton(() => box)],
    attach: true,
    onSend: (text, attachments) => session.send({ text, attachments }),
    onStop: () => session.stop(),
  });
  paintEffort();

  const menu = h('button', { class: 'btn ghost icon', type: 'button', title: 'More', 'aria-label': 'More', onclick: () => conversationMenu(app, menu, conv, title, '#/chat') }, icon('more'));
  const personaChip = conv.persona ? h('span', { class: 'chip persona-chip', title: `This chat's model was given the role “${conv.persona.name}”:\n\n${conv.persona.text}` }, conv.persona.name) : null;
  el.append(h('div', { class: 'view-head' }, title, channelChip(conv), personaChip, h('div', { class: 'tools' }, menu)), thread.el, box.el);

  thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
  if (activeRunId) session.follow(activeRunId);
  setTimeout(box.focus);
  return { el, destroy: () => session.destroy() };
}

// The channel a conversation is filed in, as a link.
export function channelChip(conv) {
  const name = conv.channelId && channelName(conv.channelId);
  return name ? h('a', { class: 'chip accent channel-chip', href: `#/channel/${conv.channelId}`, title: 'Open this channel' }, `# ${name}`) : null;
}

// Rename / export / delete, shared by chats and duets.
export function conversationMenu(app, anchor, conv, titleEl, home, speakers) {
  openMenu(anchor, [
    {
      label: 'Rename',
      run: async () => {
        const name = await promptBox('Rename', '', conv.title);
        if (!name) return;
        try {
          await patch(`/api/conversations/${conv.id}`, { title: name });
          conv.title = name;
          titleEl.textContent = name;
          app.refreshList();
        } catch (err) {
          fail(err);
        }
      },
    },
    {
      label: 'Move to channel…',
      run: () => setTimeout(() => moveMenu(app, anchor, conv, () => app.navigate(location.hash, true))),
    },
    {
      label: 'Export as Word',
      run: () => exportWord(conv, speakers, false),
    },
    conv.kind === 'cowrite'
      ? {
          label: 'Export the document only, as Word',
          run: () => exportWord(conv, speakers, true),
        }
      : null,
    {
      label: 'Print or save as PDF',
      run: () => printConversation(conv, speakers),
    },
    {
      label: 'Export as Markdown',
      run: async () => {
        try {
          const fresh = (await get(`/api/conversations/${conv.id}`)).conversation;
          let text = toMarkdown(fresh, speakers);
          if (fresh.doc?.text) text += `\n\n---\n\n# Document\n\n${fresh.doc.text}\n`;
          download(`${fileName(fresh)}.md`, text);
        } catch (err) {
          fail(err);
        }
      },
    },
    {
      label: 'Delete',
      danger: true,
      run: async () => {
        if (!(await confirmBox('Delete this conversation?', 'It is removed from this computer for good.', 'Delete', true))) return;
        try {
          await del(`/api/conversations/${conv.id}`);
          app.refreshList();
          app.navigate(home);
        } catch (err) {
          fail(err);
        }
      },
    },
  ]);
}

const KIND_NAMES = { chat: 'Chat', compare: 'Side by side', debate: 'Round table', cowrite: 'Co-write' };

function fileName(conv) {
  return (conv.title || 'conversation').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'conversation';
}

function exportedOn() {
  return new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

// The whole conversation (and, for co-write, its document) as a Word file.
async function exportWord(conv, speakers, documentOnly) {
  try {
    const fresh = (await get(`/api/conversations/${conv.id}`)).conversation;
    const lexer = (text) => window.marked.lexer(text, { gfm: true, breaks: true });
    let sections;
    if (documentOnly) {
      if (!fresh.doc?.text) throw new Error('The document is empty, so there is nothing to export yet.');
      sections = [{ markdown: fresh.doc.text }];
    } else {
      sections = toSections(fresh, speakers);
      if (fresh.doc?.text) sections = [{ heading: 'Document', markdown: fresh.doc.text }, { heading: 'Conversation' }, ...sections];
    }
    const bytes = buildDocx(
      { title: fresh.title || 'Conversation', subtitle: documentOnly ? `Exported from Switchboard on ${exportedOn()}` : `${KIND_NAMES[fresh.kind] || 'Conversation'} · exported from Switchboard on ${exportedOn()}`, sections },
      lexer,
    );
    download(`${fileName(fresh)}.docx`, bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  } catch (err) {
    fail(err);
  }
}

// Lays the conversation out on a clean page and opens the browser's print
// dialog, where "Save as PDF" is one of the destinations.
async function printConversation(conv, speakers) {
  try {
    const fresh = (await get(`/api/conversations/${conv.id}`)).conversation;
    document.querySelector('.print-sheet')?.remove();
    const sheet = h('div', { class: 'print-sheet' }, h('h1', null, fresh.title || 'Conversation'), h('p', { class: 'print-meta' }, `${KIND_NAMES[fresh.kind] || 'Conversation'} · printed from Switchboard on ${exportedOn()}`));
    const add = (section) => {
      if (section.heading) sheet.append(h('h2', { class: 'print-part' }, section.heading));
      if (section.label) sheet.append(h('div', { class: 'print-who' }, section.label));
      if (section.markdown) sheet.append(renderMarkdown(h('div', { class: 'md' }), section.markdown, { copyButtons: false }));
    };
    if (fresh.doc?.text) [{ heading: 'Document', markdown: fresh.doc.text }, { heading: 'Conversation' }].forEach(add);
    toSections(fresh, speakers).forEach(add);
    document.body.append(sheet);
    const done = () => {
      sheet.remove();
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  } catch (err) {
    fail(err);
  }
}
