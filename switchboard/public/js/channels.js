// Channels: named spaces that keep related chats and Duet sessions together,
// each with its own standing instructions and reference files.
import { get, post, patch, del } from './api.js';
import { h, fail, toast, confirmBox, dialog, openMenu, icon, when, debounce } from './util.js';
import { readAttachment } from './thread.js';

let cache = [];

export async function loadChannels() {
  cache = (await get('/api/channels')).channels;
  return cache;
}
export const channels = () => cache;
export const channelName = (id) => cache.find((c) => c.id === id)?.name || '';

// A small box that asks for a channel's name and group, used to create one.
export async function createChannel(app) {
  const name = h('input', { type: 'text', maxlength: 60, placeholder: 'For example: ai-news' });
  const group = h('input', { type: 'text', maxlength: 40, placeholder: 'Optional, for example: Research', list: 'channel-groups' });
  const groups = h('datalist', { id: 'channel-groups' }, [...new Set(cache.map((c) => c.group).filter(Boolean))].map((g) => h('option', { value: g })));
  setTimeout(() => name.focus());
  const ok = await dialog({
    title: 'New channel',
    body: h('div', null, h('p', null, 'A channel keeps one topic’s chats and Duet sessions together, with instructions and reference files every conversation in it can use.'), h('label', { class: 'field' }, h('span', null, 'Name'), name), h('label', { class: 'field' }, h('span', null, 'Group'), group), groups),
    actions: [{ label: 'Cancel', value: false }, { label: 'Create', value: true, class: 'primary' }],
  });
  if (!ok) return null;
  try {
    const { channel } = await post('/api/channels', { name: name.value, group: group.value });
    await loadChannels();
    app.refreshList();
    app.navigate(`#/channel/${channel.id}`);
    return channel;
  } catch (err) {
    fail(err);
    return null;
  }
}

// Starting a conversation "in" a channel: the next one created belongs to it.
export function startIn(app, channelId, hash) {
  app.pendingChannel = channelId;
  app.navigate(hash, true);
}

// The chip shown on a new conversation that will be filed in a channel.
export function pendingChip(app) {
  const id = app.pendingChannel;
  if (!id || !channelName(id)) {
    app.pendingChannel = null;
    return null;
  }
  const chip = h('span', { class: 'chip accent channel-chip' }, `# ${channelName(id)}`, h('button', { type: 'button', class: 'x', title: 'Do not file this in the channel', 'aria-label': 'Remove from channel', onclick: () => { app.pendingChannel = null; chip.remove(); } }, '×'));
  return chip;
}

export async function channelView(app, id) {
  await loadChannels().catch(fail);
  const el = h('div', { class: 'view' });
  let channel = cache.find((c) => c.id === id);
  if (!channel) {
    el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That channel is gone'), h('a', { class: 'btn', href: '#/chat' }, 'Back to chat'))));
    return { el };
  }
  const { conversations } = await get('/api/conversations');
  const mine = conversations.filter((c) => c.channelId === id).sort((a, b) => b.updatedAt - a.updatedAt);

  const save = debounce(async (body, status) => {
    try {
      ({ channel } = await patch(`/api/channels/${id}`, body));
      status.textContent = 'Saved';
      await loadChannels();
      app.refreshList();
    } catch (err) {
      fail(err);
    }
  }, 500);
  const status = h('span', { class: 'muted', style: 'font-size:0.8rem' });
  const name = h('input', { type: 'text', value: channel.name, maxlength: 60 });
  const group = h('input', { type: 'text', value: channel.group, maxlength: 40, placeholder: 'No group' });
  const notes = h('textarea', { rows: 5, value: channel.instructions, placeholder: 'For example: Keep answers to five lines. I follow AI model launches from the big four labs; ignore funding news.' });
  name.addEventListener('input', () => { status.textContent = ''; save({ name: name.value }, status); });
  group.addEventListener('input', () => { status.textContent = ''; save({ group: group.value }, status); });
  notes.addEventListener('input', () => { status.textContent = ''; save({ instructions: notes.value }, status); });

  const filesEl = h('div', { class: 'ch-files' });
  const paintFiles = () => {
    filesEl.replaceChildren(
      ...(channel.files.length
        ? channel.files.map((f) =>
            h(
              'div',
              { class: 'ch-file' },
              icon('file'),
              h('span', { class: 'name' }, f.name),
              h('span', { class: 'muted' }, `${f.pages ? `${f.pages} pages · ` : ''}${f.chars.toLocaleString()} characters`),
              h('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
                try {
                  ({ channel } = await del(`/api/channels/${id}/files/${f.id}`));
                  paintFiles();
                } catch (err) {
                  fail(err);
                }
              } }, 'Remove'),
            ),
          )
        : [h('p', { class: 'muted', style: 'margin:0' }, 'No files yet. Add PDFs or text files and every chat in this channel can search and quote them.')]),
    );
  };
  const picker = h('input', { type: 'file', multiple: true, hidden: true });
  const addButton = h('button', { class: 'btn small', type: 'button', onclick: () => picker.click() }, icon('plus'), 'Add files');
  picker.addEventListener('change', async () => {
    addButton.disabled = true;
    try {
      const files = [];
      for (const file of [...picker.files]) {
        const f = await readAttachment(file);
        files.push({ name: f.name, type: f.type, data: f.data });
      }
      const res = await post(`/api/channels/${id}/files`, { files });
      channel = res.channel;
      for (const line of res.refused || []) toast(line, 'bad');
      paintFiles();
    } catch (err) {
      fail(err);
    }
    addButton.disabled = false;
    picker.value = '';
  });
  paintFiles();

  const remove = h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
    if (!(await confirmBox(`Delete # ${channel.name}?`, 'Its instructions and reference files are deleted. Its conversations are kept and go back to the main lists.', 'Delete channel', true))) return;
    try {
      await del(`/api/channels/${id}`);
      await loadChannels();
      app.refreshList();
      app.navigate('#/chat');
    } catch (err) {
      fail(err);
    }
  } }, 'Delete channel');

  const KIND = { chat: 'Chat', compare: 'Side by side', debate: 'Round table', cowrite: 'Co-write' };
  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner' },
        h('div', { class: 'ch-head' }, h('h1', null, h('span', { class: 'hash' }, '#'), ' ', channel.name), h('div', { class: 'row' }, h('button', { class: 'btn primary small', type: 'button', onclick: () => startIn(app, id, '#/chat') }, 'New chat here'), h('button', { class: 'btn small', type: 'button', onclick: () => startIn(app, id, '#/duet') }, 'New Duet session here'))),
        h('p', { class: 'lede' }, 'Everything about one topic in one place. Conversations started here follow the channel’s instructions and can consult its files.'),
        h(
          'div',
          { class: 'card' },
          h('h3', null, 'Conversations'),
          mine.length
            ? h('div', { class: 'ch-convs' }, mine.map((c) => h('a', { class: 'ch-conv', href: `#/${c.kind === 'chat' ? 'chat' : 'duet'}/${c.id}` }, h('span', { class: 't' }, c.title || 'Untitled'), h('span', { class: 'chip' }, KIND[c.kind]), c.done ? h('span', { class: 'chip ok' }, 'Done') : null, h('span', { class: 'muted' }, when(c.updatedAt)))))
            : h('p', null, 'Nothing here yet. Start one above, or move an existing conversation in from its ⋯ menu.'),
        ),
        h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h3', null, 'Instructions'), status), h('p', null, 'Told to every model in this channel, on top of your general instructions.'), notes),
        h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h3', null, 'Reference files'), addButton), h('p', null, 'Kept as text on this computer. Models search and read them when a question calls for it, instead of having every file pushed into every message.'), filesEl, picker),
        h('div', { class: 'card' }, h('h3', null, 'Details'), h('div', { class: 'grid2', style: 'margin-top:0.6rem' }, h('label', { class: 'field' }, h('span', null, 'Name'), name), h('label', { class: 'field' }, h('span', null, 'Group'), group)), remove),
      ),
    ),
  );
  return { el };
}

// "Move to channel" for a conversation's menu.
export function moveMenu(app, anchor, conv, onMoved) {
  const go = async (channelId) => {
    try {
      await patch(`/api/conversations/${conv.id}`, { channelId });
      conv.channelId = channelId || undefined;
      app.refreshList();
      onMoved?.();
      toast(channelId ? `Moved to # ${channelName(channelId)}.` : 'Taken out of its channel.');
    } catch (err) {
      fail(err);
    }
  };
  openMenu(anchor, [
    ...cache.filter((c) => c.id !== conv.channelId).map((c) => ({ label: `# ${c.name}`, run: () => go(c.id) })),
    conv.channelId ? { label: 'No channel', run: () => go(null) } : null,
    { label: 'New channel…', run: () => createChannel(app) },
  ]);
}
