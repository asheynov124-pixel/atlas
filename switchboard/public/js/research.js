// Research threads. The memo shows each sentence with the page and quotation
// that support it, and the count of quotations that were dropped.
import { get, post, del } from './api.js';
import { composer } from './thread.js';
import { h, fill, fail, icon, confirmBox, download, openMenu, copyText } from './util.js';

const STARTERS = [
  ['A sourced question', 'What changed in the last year, and which pages support it?\n\n'],
  ['An exhaustive pass', 'Do an exhaustive pass on this question:\n\n'],
];

function ensureCss() {
  if (document.querySelector('link[href="/research.css"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: '/research.css' }));
}

function safeHref(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export function droppedLine(count) {
  const noun = count === 1 ? 'quotation' : 'quotations';
  if (!count) return '0 quotations dropped. Each quotation above was matched against the fetched page.';
  return `${count} ${noun} dropped, because those words were not in the fetched page.`;
}

function voiceLabel(model) {
  if (!model || model === 'claude-opus-5-5' || model.startsWith('claude-opus-5-5')) return 'Claude Opus 5.5';
  return model;
}

function memoArticle(turn) {
  const who = turn.path === 'computer' ? 'Perplexity Computer' : voiceLabel(turn.memo?.model);
  const head = h(
    'div',
    { class: 'msg-head' },
    h('span', { class: 'who' }, who),
    turn.effort ? h('span', { class: 'chip' }, `effort ${turn.effort}`) : null,
  );
  const body = h('div', { class: 'research-memo' });
  if (turn.path === 'computer') {
    body.append(h('p', { class: 'research-note' }, turn.note));
  } else if (turn.memo) {
    const memo = turn.memo;
    if (!memo.sentences.length) {
      body.append(h('p', null, 'The pages that were fetched did not support a quotation.'));
    }
    for (const sentence of memo.sentences) {
      const block = h('div', { class: 'research-sentence' }, h('p', null, sentence.text));
      for (const citation of sentence.citations || []) {
        const href = safeHref(citation.url);
        const title = href
          ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, citation.title || citation.url)
          : h('span', null, citation.title || citation.url);
        block.append(h('div', { class: 'research-cite' }, title, h('q', null, citation.quote)));
      }
      body.append(block);
    }
    const pages = memo.pagesRead || 0;
    body.append(
      h('p', { class: 'research-dropped' }, droppedLine(memo.dropped || 0)),
      h('p', { class: 'research-method' }, `Fetched ${pages} ${pages === 1 ? 'page' : 'pages'}. Claude Opus 5.5 wrote the memo from those pages.`),
    );
  }
  return h('article', { class: 'msg assistant' }, head, body);
}

function questionArticle(text) {
  return h('article', { class: 'msg user' }, h('div', { class: 'bubble' }, text));
}

export function memoText(turn) {
  if (turn.path === 'computer') return `Question\n${turn.question}\n\n${turn.note}`;
  if (!turn.memo) return `Question\n${turn.question}`;
  const memo = turn.memo;
  const lines = ['Question', turn.question, '', 'Memo', ''];
  for (const sentence of memo.sentences || []) {
    lines.push(sentence.text);
    for (const citation of sentence.citations || []) {
      lines.push(`  ${citation.title}`);
      lines.push(`  ${citation.url}`);
      lines.push(`  "${citation.quote}"`);
    }
    lines.push('');
  }
  lines.push(droppedLine(memo.dropped || 0));
  const pages = memo.pagesRead || 0;
  lines.push(`Fetched ${pages} ${pages === 1 ? 'page' : 'pages'} at effort ${turn.effort}. Claude Opus 5.5 wrote the memo.`);
  return lines.join('\n');
}

export async function researchView(app, id) {
  ensureCss();
  return id ? openThread(app, id) : newThread(app);
}

function newThread(app) {
  const el = h('div', { class: 'view' });
  const box = composer({
    placeholder: 'Ask a research question…',
    note: 'Citations sit on the sentence they support. Dropped quotations are counted on the memo.',
    onSend: async (text) => {
      const { thread } = await post('/api/research', { question: text });
      await app.refreshResearch();
      app.navigate(`#/research/${thread.id}`);
    },
  });
  el.append(
    h(
      'div',
      { class: 'empty' },
      h(
        'div',
        { class: 'empty-inner' },
        h('h1', null, 'Research'),
        h('p', null, 'Ordinary deep research calls Perplexity’s Agent API at effort high. Ask for an exhaustive pass when you want effort xhigh. Claude Opus 5.5 writes the memo, and a quotation that is not in the fetched page is dropped. Statista, PitchBook, and CB Insights stay on Perplexity Computer.'),
        h('div', { class: 'starters' }, STARTERS.map(([title, text]) => h('button', { class: 'starter', type: 'button', onclick: () => box.setText(text) }, h('b', null, title), h('span', null, text.split('\n')[0])))),
      ),
    ),
    box.el,
  );
  setTimeout(box.focus);
  return { el };
}

// One failed refresh must not end the watch. The last status stays running,
// so the next tick still picks up the memo.
export function startResearchPoll({ getThread, onThread, onError, isGone, schedule }) {
  const step = () => {
    schedule(async () => {
      if (isGone()) return;
      try {
        const fresh = await getThread();
        if (isGone()) return;
        const status = await onThread(fresh);
        if (status === 'running') step();
      } catch (err) {
        if (isGone()) return;
        const status = await onError(err);
        if (status === 'running') step();
      }
    });
  };
  return step;
}

async function openThread(app, id) {
  const el = h('div', { class: 'view' });
  let thread;
  try {
    thread = (await get(`/api/research/${id}`)).thread;
  } catch (err) {
    if (err.status === 404) {
      el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That research is gone'), h('p', null, 'It was deleted, or it never finished saving.'), h('a', { class: 'btn', href: '#/research' }, 'New research'))));
      return { el };
    }
    throw err;
  }
  const title = h('h2', null, thread.title || 'Research');
  const scroller = h('div', { class: 'thread' });
  const inner = h('div', { class: 'thread-inner' });
  scroller.append(inner);
  let timer = 0;
  let gone = false;

  const paint = (next) => {
    thread = next;
    title.textContent = thread.title || 'Research';
    const nodes = [];
    for (const turn of thread.turns || []) {
      nodes.push(questionArticle(turn.question));
      if (turn.memo || turn.path === 'computer') nodes.push(memoArticle(turn));
    }
    if (thread.pendingQuestion) nodes.push(questionArticle(thread.pendingQuestion));
    if (thread.status === 'running' && thread.progress) nodes.push(h('div', { class: 'msg-notice' }, thread.progress));
    if (thread.error) nodes.push(h('div', { class: 'msg-error' }, thread.error));
    fill(inner, nodes);
    box.setBusy(thread.status === 'running');
  };

  const poll = startResearchPoll({
    getThread: async () => (await get(`/api/research/${id}`)).thread,
    onThread: async (fresh) => {
      paint(fresh);
      await app.refreshResearch();
      return fresh.status;
    },
    onError: (err) => {
      fail(err);
      return thread.status;
    },
    isGone: () => gone,
    schedule: (fn) => {
      timer = window.setTimeout(fn, 1500);
    },
  });

  const box = composer({
    placeholder: 'Ask a follow-up…',
    note: 'Citations sit on the sentence they support. Dropped quotations are counted on the memo.',
    onSend: async (text) => {
      const { thread: next } = await post(`/api/research/${id}`, { question: text });
      paint(next);
      app.refreshResearch();
      if (next.status === 'running') poll();
    },
    onStop: () => post(`/api/research/${id}/stop`).catch(fail),
  });

  const menu = h('button', { class: 'btn ghost icon', type: 'button', title: 'More', 'aria-label': 'More', onclick: () => openMenu(menu, [
    {
      label: 'Copy memo',
      run: () => copyText((thread.turns || []).map(memoText).join('\n\n')),
    },
    {
      label: 'Export as Markdown',
      run: () => download(`${(thread.title || 'research').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'research'}.md`, `# ${thread.title || 'Research'}\n\n${(thread.turns || []).map(memoText).join('\n\n')}\n`),
    },
    {
      label: 'Delete',
      danger: true,
      run: async () => {
        if (!(await confirmBox('Delete this research?', 'The memo is removed from this computer.', 'Delete', true))) return;
        try {
          await del(`/api/research/${id}`);
          await app.refreshResearch();
          app.navigate('#/research');
        } catch (err) {
          fail(err);
        }
      },
    },
  ]) }, icon('more'));

  el.append(h('div', { class: 'view-head' }, title, h('div', { class: 'tools' }, menu)), scroller, box.el);
  paint(thread);
  if (thread.status === 'running') poll();
  setTimeout(box.focus);
  return {
    el,
    destroy() {
      gone = true;
      window.clearTimeout(timer);
    },
  };
}
