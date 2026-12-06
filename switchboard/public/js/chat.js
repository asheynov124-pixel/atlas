// The Chat screen: one model, streaming replies, optional terminal access.
import { get, post, patch, del } from './api.js';
import { h, fill, fail, confirmBox, promptBox, openMenu, download, icon } from './util.js';
import { loadModels, modelPicker, defaultModel, modelInfo, hasModels, hasConnections } from './models.js';
import { Thread, composer, runSession, toMarkdown } from './thread.js';

const STARTERS = [
  ['Pressure-test an argument', 'Here is my argument. Give me the three strongest responses an adversary would make, and how I should answer each:\n\n'],
  ['Explain it plainly', 'Explain the following to a smart reader who is new to the subject, in plain English:\n\n'],
  ['Tighten my draft', 'Edit the following for clarity and economy. Keep my voice, cut what does no work, and show me the revised version followed by a short list of what you changed:\n\n'],
  ['Check this computer', 'Tell me how much free disk space this computer has and what is using the most.'],
];

export async function chatView(app, id) {
  await loadModels().catch(fail);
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
  let model = defaultModel();
  let terminal = false;
  const picker = modelPicker({ value: model, onChange: (ref) => (model = ref), small: true });
  const termToggle = terminalToggle(app, false, (on) => (terminal = on));
  const box = composer({
    placeholder: 'Ask anything…',
    left: [picker, termToggle],
    note: 'Models can be confidently wrong. Check anything that matters, especially citations.',
    onSend: async (text) => {
      const { conversation } = await post('/api/conversations', { kind: 'chat', settings: { model, terminal } });
      await post(`/api/conversations/${conversation.id}/send`, { text });
      app.refreshList();
      app.navigate(`#/chat/${conversation.id}`);
    },
  });
  el.append(
    h(
      'div',
      { class: 'empty' },
      h(
        'div',
        { class: 'empty-inner' },
        h('h1', null, 'What are we working on?'),
        h('p', null, 'Pick a model below and ask. Every conversation is saved on this computer, not in someone else’s cloud.'),
        h('div', { class: 'starters' }, STARTERS.map(([title, text]) => h('button', { class: 'starter', type: 'button', onclick: () => box.setText(text) }, h('b', null, title), h('span', null, text.split('\n')[0].slice(0, 70))))),
      ),
    ),
    box.el,
  );
  setTimeout(box.focus);
  return { el };
}

// A switch that lets the model propose terminal commands in this chat.
export function terminalToggle(app, initial, onChange) {
  if (!app.me.settings.terminal.aiEnabled) return null;
  const input = h('input', { type: 'checkbox', checked: initial, onchange: () => onChange(input.checked) });
  return h('label', { class: 'switch', title: 'Let this model propose terminal commands. Each one waits for your approval before it runs.' }, input, h('span', { class: 'muted' }, 'Terminal'));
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
  const effort = h('select', { class: 'btn small', title: 'How hard the model should think', onchange: () => save({ effort: effort.value || null }) });
  const paintEffort = () => {
    const levels = modelInfo(conv.settings.model)?.effort || [];
    effort.hidden = !levels.length;
    fill(effort, h('option', { value: '' }, 'Effort: default'), levels.map((l) => h('option', { value: l, selected: conv.settings.effort === l }, `Effort: ${l}`)));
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
  paintEffort();

  const session = runSession({
    convId: id,
    threads: [thread],
    onBusy: (busy) => box.setBusy(busy),
    onEvent: async (ev) => {
      if (ev.type === 'title') {
        conv.title = ev.data.title;
        title.textContent = conv.title;
        app.refreshList();
      } else if (ev.type === 'finished' || ev.type === 'lost') {
        // Reconcile with what the server stored.
        try {
          ({ conversation: conv, activeRunId } = await get(`/api/conversations/${id}`));
          if (ev.type === 'lost') {
            thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
            if (activeRunId) session.follow(activeRunId);
          }
        } catch (err) {
          fail(err);
        }
        app.refreshList();
      }
    },
  });

  const box = composer({
    placeholder: 'Reply…',
    left: [picker, effort, terminalToggle(app, conv.settings.terminal, (on) => save({ terminal: on }))],
    onSend: (text) => session.send({ text }),
    onStop: () => session.stop(),
  });

  const menu = h('button', { class: 'btn ghost icon', type: 'button', title: 'More', 'aria-label': 'More', onclick: () => conversationMenu(app, menu, conv, title, '#/chat') }, icon('more'));
  el.append(h('div', { class: 'view-head' }, title, h('div', { class: 'tools' }, menu)), thread.el, box.el);

  thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
  if (activeRunId) session.follow(activeRunId);
  setTimeout(box.focus);
  return { el, destroy: () => session.destroy() };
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
      label: 'Export as Markdown',
      run: async () => {
        try {
          const fresh = (await get(`/api/conversations/${conv.id}`)).conversation;
          let text = toMarkdown(fresh, speakers);
          if (fresh.doc?.text) text += `\n\n---\n\n# Document\n\n${fresh.doc.text}\n`;
          download(`${(fresh.title || 'conversation').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'conversation'}.md`, text);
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
