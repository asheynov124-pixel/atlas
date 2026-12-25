// The home conversation: Claude Opus 5.5, streaming, adaptive thinking.
import { get, post, patch, del } from './api.js';
import { h, fill, fail, confirmBox, promptBox, openMenu, download, icon } from './util.js';
import { loadModels, modelInfo, hasConnections, hasClaude } from './models.js';
import { Thread, composer, runSession, toMarkdown } from './thread.js';
import { workerMenuButton } from './workers.js';
import { artifactColumn } from './artifacts.js';

const STARTERS = [
  ['Pressure-test an argument', 'Here is my argument. Give me the three strongest responses an adversary would make, and how I should answer each:\n\n'],
  ['Explain it plainly', 'Explain the following to a smart reader who is new to the subject, in plain English:\n\n'],
  ['Tighten my draft', 'Edit the following for clarity and economy. Keep my voice, cut what does no work, and show me the revised version followed by a short list of what you changed:\n\n'],
  ['Check this computer', 'Tell me how much free disk space this computer has and what is using the most.'],
];

export async function chatView(app, id) {
  await loadModels().catch(fail);
  if (!id || id === 'new') return newChat(app);
  return existingChat(app, id);
}

function voiceChip(ref) {
  const home = !ref || ref.id === 'claude-opus-5-5' || /^claude-opus-5/.test(ref.id || '');
  const label = home ? 'Claude Opus 5.5' : ref.label || ref.id;
  return h('span', { class: 'chip voice', title: home ? 'This conversation is Claude Opus 5.5. Other models are asked from Ask another model.' : label }, label);
}

function newChat(app) {
  const el = h('div', { class: 'view' });
  if (!hasClaude()) {
    el.append(
      h(
        'div',
        { class: 'empty' },
        h(
          'div',
          { class: 'empty-inner' },
          h('h1', null, hasConnections() ? 'Add Claude to start' : 'Plug in Claude'),
          h('p', null, hasConnections()
            ? 'This conversation is Claude Opus 5.5. Add a Claude connection, then come back.'
            : 'This conversation is Claude Opus 5.5, with adaptive thinking. Add a Claude API key under Connections. Other models can be asked from inside a thread once Claude is connected.'),
          h('a', { class: 'btn primary', href: '#/settings' }, 'Open Connections'),
        ),
      ),
    );
    return { el };
  }
  let terminal = false;
  const termToggle = terminalToggle(app, false, (on) => (terminal = on));
  const box = composer({
    placeholder: 'Ask anything…',
    left: [voiceChip(), termToggle, workerMenuButton(app)],
    note: 'Claude can be wrong. Check anything that matters, especially citations.',
    onSend: async (text) => {
      const { conversation } = await post('/api/conversations', { kind: 'chat', settings: { voice: 'claude', terminal } });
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
        h('p', null, 'Claude Opus 5.5 answers here. The conversation is saved on this computer.'),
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

function projectChip(project) {
  if (!project) return null;
  const label = project.role === 'coordinator' ? 'Coordinator' : 'Thread';
  return h('a', { class: 'chip accent', href: `#/projects/${project.id}`, title: 'Back to the project' }, `${label} · ${project.title || 'Project'}`);
}

function botChip(conv) {
  if (!conv?.botId) return null;
  return h('a', { class: 'chip accent', href: `#/bots/${conv.botId}`, title: 'Back to this bot' }, 'Bot');
}

async function existingChat(app, id) {
  const el = h('div', { class: 'view' });
  let conv;
  let activeRunId;
  let project = null;
  try {
    ({ conversation: conv, activeRunId, project = null } = await get(`/api/conversations/${id}`));
  } catch (err) {
    el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That conversation is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/chat' }, 'Start a new one'))));
    return { el };
  }
  if (conv.kind !== 'chat') {
    app.navigate(`#/duet/${id}`);
    return { el };
  }

  const isBot = Boolean(conv.botId);
  const title = h('h2', null, conv.title || 'New chat');
  const column = artifactColumn({ convId: id, title: () => conv.title });
  const thread = new Thread({ onOpenArtifact: (artId) => column.open(artId) });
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
    }
    paintEffort();
  };
  paintEffort();

  let busy = false;
  const session = runSession({
    convId: id,
    threads: [thread],
    onBusy: (isBusy) => {
      busy = isBusy;
      box.setBusy(isBusy);
      column.setBusy(isBusy);
    },
    onEvent: async (ev) => {
      if (ev.type === 'doc_update') {
        column.showDocument(ev.data, 'Edited by the model');
      } else if (ev.type === 'artifact') {
        column.upsert(ev.data.artifact);
      } else if (ev.type === 'title') {
        conv.title = ev.data.title;
        title.textContent = conv.title;
        app.refreshList();
      } else if (ev.type === 'finished' || ev.type === 'lost') {
        // Reconcile with what the server stored. A report flushed at the end
        // of this run is in that copy and was never streamed, so draw it.
        // Leaving it only in `conv` makes the poller think nothing changed.
        try {
          const fresh = ev.type === 'lost' ? ev.data : await get(`/api/conversations/${id}`);
          const next = fresh.conversation.messages;
          const missing = next.some((m) => m.role !== 'tool' && !thread.items.has(m.id));
          conv = fresh.conversation;
          activeRunId = fresh.activeRunId;
          column.load(conv);
          if (ev.type === 'lost' || missing) {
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
    left: [voiceChip(conv.settings.model), isBot ? null : effort, isBot ? null : terminalToggle(app, conv.settings.terminal, (on) => save({ terminal: on }))],
    onSend: async (text) => {
      await column.flush();
      await session.send({ text });
    },
    onStop: () => session.stop(),
  });

  const home = isBot ? `#/bots/${conv.botId}` : project ? `#/projects/${project.id}` : '#/chat';
  const menu = h('button', { class: 'btn ghost icon', type: 'button', title: 'More', 'aria-label': 'More', onclick: () => conversationMenu(app, menu, conv, title, home) }, icon('more'));
  const stage = h('div', { class: 'stage' }, h('div', { class: 'stage-chat' }, thread.el, box.el), column.el);
  el.append(h('div', { class: 'view-head' }, title, h('div', { class: 'tools' }, isBot ? botChip(conv) : projectChip(project), column.opener, isBot ? null : workerMenuButton(app), menu)), stage);

  column.load(conv, { reveal: true });
  thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
  if (activeRunId) session.follow(activeRunId);
  setTimeout(box.focus);
  // A report from a thread lands in the coordinator while this page is open.
  let gone = false;
  const timer = project || isBot
    ? setInterval(async () => {
        if (gone || busy || document.hidden) return;
        try {
          const fresh = await get(`/api/conversations/${id}`);
          // A reply can start while this request is in flight. Drawing it here
          // would rebuild the transcript and follow the live stream twice.
          if (gone || busy) return;
          const next = fresh.conversation.messages;
          const changed = next.length !== conv.messages.length || next.some((m, i) => m.id !== conv.messages[i]?.id);
          if (changed) {
            conv = fresh.conversation;
            title.textContent = conv.title || 'New chat';
            column.load(conv);
            thread.setMessages(conv.messages, { running: Boolean(fresh.activeRunId) });
            if (fresh.activeRunId) session.follow(fresh.activeRunId);
          }
        } catch {
          // The next tick tries again.
        }
      }, 4000)
    : null;
  return {
    el,
    destroy: () => {
      gone = true;
      if (timer) clearInterval(timer);
      column.destroy();
      session.destroy();
    },
  };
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
          app.forgetConversation(conv.id);
          await app.refreshList();
          app.navigate(home);
        } catch (err) {
          fail(err);
        }
      },
    },
  ]);
}
