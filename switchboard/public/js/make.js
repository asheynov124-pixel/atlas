// The Make page: finished work models have handed over as files, plus the
// documents written in co-write sessions.
import { get, del } from './api.js';
import { h, fail, confirmBox, when, download, renderMarkdown, copyText, toast } from './util.js';
import { loadChannels, channelName } from './channels.js';

const KIND = { md: 'Document', txt: 'Text', csv: 'Table', tsv: 'Table', json: 'Data', html: 'Web page', svg: 'Drawing' };

// A comma- or tab-separated file as rows of cells, quotes honoured.
function parseTable(text, sep) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export async function makeView(app, id) {
  const el = h('div', { class: 'view' });
  const [{ items }, { conversations }] = await Promise.all([get('/api/made'), get('/api/conversations'), loadChannels().catch(() => [])]);

  if (id) {
    let data;
    try {
      data = await get(`/api/made/${id}`);
    } catch (err) {
      el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That file is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/make' }, 'Back to Make'))));
      return { el };
    }
    const { item, text } = data;
    const body = h('div', { class: 'made-body' });
    if (item.ext === 'md') body.append(renderMarkdown(h('div', { class: 'prose' }), text));
    else if (item.ext === 'csv' || item.ext === 'tsv') {
      const rows = parseTable(text, item.ext === 'csv' ? ',' : '\t').slice(0, 500);
      body.append(h('div', { class: 'audit-wrap' }, h('table', { class: 'audit' }, h('thead', null, h('tr', null, (rows[0] || []).map((c) => h('th', null, c)))), h('tbody', null, rows.slice(1).map((r) => h('tr', null, r.map((c) => h('td', null, c))))))));
    } else body.append(h('pre', { class: 'made-source' }, text));
    const source = item.convId && conversations.find((c) => c.id === item.convId);
    el.append(
      h(
        'div',
        { class: 'view-head' },
        h('a', { class: 'btn ghost small', href: '#/make' }, '← Make'),
        h('h2', null, item.name),
        h(
          'div',
          { class: 'tools' },
          h('button', { class: 'btn small', type: 'button', onclick: () => copyText(text).then(() => toast('Copied.')) }, 'Copy'),
          h('button', { class: 'btn small primary', type: 'button', onclick: () => download(item.name, text) }, 'Download'),
        ),
      ),
      h('div', { class: 'page' }, h('div', { class: 'page-inner' }, h('p', { class: 'lede' }, [item.description, `Made by ${item.model || 'a model'} ${when(item.at)}`].filter(Boolean).join(' · '), source ? [' · ', h('a', { href: `#/${source.kind === 'chat' ? 'chat' : 'duet'}/${source.id}` }, 'Open the conversation')] : null), item.ext === 'html' || item.ext === 'svg' ? h('p', { class: 'hint' }, 'Shown as source. Download it to open it in a browser.') : null, body)),
    );
    return { el };
  }

  const docs = conversations.filter((c) => c.kind === 'cowrite' && c.words > 0);
  const card = (item) => {
    const remove = h('button', { class: 'btn ghost small', type: 'button', title: 'Delete this file', onclick: async (e) => {
      e.preventDefault();
      if (!(await confirmBox(`Delete ${item.name}?`, 'It is removed from this computer for good.', 'Delete', true))) return;
      try {
        await del(`/api/made/${item.id}`);
        app.navigate('#/make', true);
      } catch (err) {
        fail(err);
      }
    } }, 'Delete');
    return h(
      'a',
      { class: 'made', href: `#/make/${item.id}` },
      h('span', { class: 'made-kind' }, KIND[item.ext] || 'Code', h('span', { class: 'ext' }, `.${item.ext}`)),
      h('b', null, item.name),
      h('span', { class: 'made-desc' }, item.description || `${item.chars.toLocaleString()} characters`),
      h('span', { class: 'made-foot' }, h('span', null, [item.model, item.channelId && channelName(item.channelId) ? `# ${channelName(item.channelId)}` : '', when(item.at)].filter(Boolean).join(' · ')), remove),
    );
  };
  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner wide' },
        h('h1', null, 'Make'),
        h('p', { class: 'lede' }, 'Finished work lands here as files instead of scrolling away in a chat. Ask any model in Chat for a report, plan, table or script and it is delivered to this page.'),
        items.length ? h('div', { class: 'made-grid' }, items.map(card)) : h('div', { class: 'card' }, h('h3', null, 'Nothing made yet'), h('p', null, 'Try this in a chat: “Research the three best options for a home backup drive and make me a comparison table as a CSV.” The file will appear here.'), h('a', { class: 'btn primary small', href: '#/chat' }, 'Open Chat')),
        docs.length ? [h('h3', { class: 'sect' }, 'Co-written documents'), h('div', { class: 'made-grid' }, docs.map((c) => h('a', { class: 'made', href: `#/duet/${c.id}` }, h('span', { class: 'made-kind' }, 'Co-write'), h('b', null, c.title || 'Untitled document'), h('span', { class: 'made-desc' }, `${c.words.toLocaleString()} words`), h('span', { class: 'made-foot' }, h('span', null, when(c.updatedAt))))))] : null,
      ),
    ),
  );
  return { el };
}
