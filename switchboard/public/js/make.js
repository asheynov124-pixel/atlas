// The Make page: finished work models have handed over as files. Ask for
// something at the top and watch it being made; browse what exists below
// by type; open a file to read it, sort it, or see it running.
import { get, post, del } from './api.js';
import { followRun } from './api.js';
import { h, fail, confirmBox, when, download, renderMarkdown, copyText, toast, icon } from './util.js';
import { loadChannels, channelName } from './channels.js';
import { loadModels, modelPicker, defaultModel, defaultEffort, hasModels } from './models.js';

// Every file type belongs to a family, and each family has its own colour.
const FAMILIES = {
  doc: { label: 'Documents', one: 'Document', color: '#7c5cff' },
  table: { label: 'Tables', one: 'Table', color: '#12a36b' },
  page: { label: 'Web pages', one: 'Web page', color: '#f26a1b' },
  drawing: { label: 'Drawings', one: 'Drawing', color: '#e0339a' },
  data: { label: 'Data', one: 'Data', color: '#149fb3' },
  code: { label: 'Code', one: 'Code', color: '#5b6b84' },
};
const FAMILY_OF = { md: 'doc', txt: 'doc', tex: 'doc', csv: 'table', tsv: 'table', html: 'page', svg: 'drawing', json: 'data', yaml: 'data', yml: 'data', xml: 'data', toml: 'data', ini: 'data' };
const familyOf = (ext) => FAMILY_OF[ext] || 'code';

// What can be asked for from the bar at the top, and how the request is worded.
const KINDS = [
  { key: 'report', label: 'Report', family: 'doc', ask: 'a well-organised report as a Markdown file (.md)', hint: 'e.g. The state of home battery storage in 2026: costs, payback, what to buy' },
  { key: 'table', label: 'Table', family: 'table', ask: 'a clean data table as a CSV file (.csv) with a header row', hint: 'e.g. Compare the five best budget mirrorless cameras: price, sensor, weight, battery' },
  { key: 'page', label: 'Web page', family: 'page', ask: 'a polished single-file web page (.html)', hint: 'e.g. A one-page site for my weekend running club, with a schedule and a sign-up section' },
  { key: 'dashboard', label: 'Dashboard', family: 'page', ask: 'an interactive single-file dashboard (.html) with charts drawn in inline SVG or canvas', hint: 'e.g. A habit tracker dashboard with sample data and weekly charts' },
  { key: 'plan', label: 'Plan', family: 'doc', ask: 'a step-by-step plan with dates and owners as a Markdown file (.md)', hint: 'e.g. A 12-week plan to get from the couch to a 10k' },
  { key: 'script', label: 'Script', family: 'code', ask: 'a working, commented script file (choose the best language and extension)', hint: 'e.g. Rename every photo in a folder by the date it was taken' },
  { key: 'diagram', label: 'Diagram', family: 'drawing', ask: 'a clear diagram as an SVG drawing (.svg)', hint: 'e.g. How a request travels from my browser to a web server and back' },
];

// Work under way, kept across visits to this page for as long as the tab is open.
const jobs = [];
let onJobs = null;
const announce = () => onJobs?.();

function startJob({ text, kind, model }) {
  const job = { id: `j${Date.now()}`, text, kind, started: Date.now(), state: 'starting', line: 'Starting…', convId: null, madeId: null, error: '' };
  jobs.unshift(job);
  announce();
  (async () => {
    try {
      const { conversation } = await post('/api/conversations', { kind: 'chat', settings: { model, web: true, terminal: false, effort: defaultEffort('chat') } });
      job.convId = conversation.id;
      const ask = `${text}\n\nMake this as ${kind.ask} and deliver it with make_file. Give the file a short, descriptive name.`;
      const { runId } = await post(`/api/conversations/${conversation.id}/send`, { text: ask });
      job.state = 'working';
      job.line = 'Thinking it through…';
      announce();
      let said = '';
      let lastPaint = 0;
      followRun(runId, ({ type, data }) => {
        if (type === 'delta') {
          said += data.text;
          const now = Date.now();
          if (now - lastPaint > 500) {
            lastPaint = now;
            job.line = said.replace(/\s+/g, ' ').trim().slice(-120);
            announce();
          }
        } else if (type === 'message_end') {
          for (const call of data.message.toolCalls || []) {
            if (call.name === 'web_search') job.line = `Searching: ${String(call.input?.query || '').slice(0, 90)}`;
            else if (call.name === 'read_page') job.line = `Reading ${String(call.input?.url || '').replace(/^https?:\/\/(www\.)?/, '').slice(0, 80)}`;
            else if (call.name === 'make_file') job.line = `Writing ${String(call.input?.name || 'the file')}…`;
          }
          said = '';
          announce();
        } else if (type === 'tool_message') {
          for (const r of data.message.results || []) if (r.meta?.madeId) job.madeId = r.meta.madeId;
          announce();
        } else if (type === 'run_error') {
          job.error = data.message;
        } else if (type === 'closed') {
          job.state = job.madeId ? 'done' : 'failed';
          if (!job.madeId && !job.error) job.error = 'The model answered without making a file. Open the chat to see what it said.';
          job.ended = Date.now();
          announce();
        }
      });
    } catch (err) {
      job.state = 'failed';
      job.error = err.message;
      announce();
    }
  })();
  return job;
}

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

const clock = (ms) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

// The picture at the top of a card: a glimpse of what is inside the file.
function thumb(item) {
  const family = familyOf(item.ext);
  const text = item.preview || '';
  if (family === 'page' || family === 'drawing') {
    return h('div', { class: 'thumb-frame' }, h('iframe', { src: `/api/made/${item.id}/raw`, sandbox: 'allow-scripts', loading: 'lazy', tabindex: '-1', 'aria-hidden': 'true', title: '' }));
  }
  if (family === 'table') {
    const rows = parseTable(text, item.ext === 'tsv' ? '\t' : ',').slice(0, 5);
    return h('table', { class: 'thumb-table' }, rows.map((r, i) => h('tr', null, r.slice(0, 4).map((c) => h(i ? 'td' : 'th', null, c.slice(0, 18))))));
  }
  if (family === 'doc') {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 7);
    return h('div', { class: 'thumb-doc' }, lines.map((l) => (/^#{1,6}\s/.test(l) ? h('b', null, l.replace(/^#+\s*/, '')) : h('span', null, l.replace(/[*_`>#]/g, '').replace(/^\s*[-+]\s+/, '• ')))));
  }
  return h('pre', { class: 'thumb-code' }, text.slice(0, 320));
}

// JSON as a tree whose branches fold.
function tree(value, key) {
  const label = key !== undefined ? h('span', { class: 'k' }, `${key}: `) : null;
  if (value === null || typeof value !== 'object') return h('div', { class: 'leaf' }, label, h('span', { class: `v ${value === null ? 'null' : typeof value}` }, JSON.stringify(value)));
  const entries = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
  const summary = Array.isArray(value) ? `[ ${entries.length} ]` : `{ ${entries.length} }`;
  let filled = false;
  const body = h('div', { class: 'branch' });
  const node = h('details', { open: key === undefined, ontoggle: () => fill() }, h('summary', null, label, h('span', { class: 'muted' }, summary)), body);
  // Children are built when a branch is first opened, so a huge file stays quick.
  function fill() {
    if (filled || !node.open) return;
    filled = true;
    body.append(...entries.slice(0, 500).map(([k, v]) => tree(v, k)), entries.length > 500 ? h('div', { class: 'muted' }, `… ${(entries.length - 500).toLocaleString()} more`) : '');
  }
  fill();
  return node;
}

// A table that sorts when a heading is pressed and narrows as you type.
function liveTable(text, sep) {
  const all = parseTable(text, sep);
  const head = all[0] || [];
  let rows = all.slice(1);
  let sort = { col: -1, dir: 1 };
  let query = '';
  const count = h('span', { class: 'muted' });
  const tbody = h('tbody');
  const thead = h('tr');
  const numeric = (v) => v !== '' && !Number.isNaN(Number(String(v).replace(/[,$%\s]/g, '')));
  const num = (v) => Number(String(v).replace(/[,$%\s]/g, ''));
  const paint = () => {
    let shown = query ? rows.filter((r) => r.some((c) => c.toLowerCase().includes(query))) : rows.slice();
    if (sort.col >= 0) {
      const allNum = shown.every((r) => numeric(r[sort.col] ?? ''));
      shown.sort((a, b) => (allNum ? num(a[sort.col]) - num(b[sort.col]) : String(a[sort.col] ?? '').localeCompare(String(b[sort.col] ?? ''), undefined, { numeric: true })) * sort.dir);
    }
    count.textContent = `${shown.length.toLocaleString()} of ${rows.length.toLocaleString()} rows`;
    thead.replaceChildren(...head.map((c, i) => h('th', { class: 'sortable', onclick: () => { sort = { col: i, dir: sort.col === i ? -sort.dir : 1 }; paint(); } }, c, sort.col === i ? (sort.dir > 0 ? ' ↑' : ' ↓') : '')));
    tbody.replaceChildren(...shown.slice(0, 1000).map((r) => h('tr', null, head.map((_, i) => h('td', { class: numeric(r[i] ?? '') ? 'num' : '' }, r[i] ?? '')))));
  };
  const filter = h('input', { type: 'search', placeholder: 'Filter rows…', oninput: () => { query = filter.value.trim().toLowerCase(); paint(); } });
  paint();
  return h('div', null, h('div', { class: 'row table-tools' }, filter, count), h('div', { class: 'audit-wrap' }, h('table', { class: 'audit live-table' }, h('thead', null, thead), tbody)));
}

async function reader(app, el, id, conversations) {
  let data;
  try {
    data = await get(`/api/made/${id}`);
  } catch (err) {
    el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That file is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/make' }, 'Back to Make'))));
    return;
  }
  const { item, text } = data;
  const family = familyOf(item.ext);
  const fam = FAMILIES[family];
  const body = h('div', { class: 'made-body' });
  const source = () => h('pre', { class: 'made-source' }, text);
  const views = {};
  if (item.ext === 'md') views.Read = () => renderMarkdown(h('div', { class: 'prose' }), text);
  else if (family === 'table') views.Table = () => liveTable(text, item.ext === 'csv' ? ',' : '\t');
  else if (family === 'page' || family === 'drawing') views.Preview = () => h('div', { class: `live-frame ${family}` }, h('iframe', { src: `/api/made/${item.id}/raw`, sandbox: 'allow-scripts', title: item.name }));
  else if (item.ext === 'json') {
    try {
      const parsed = JSON.parse(text);
      views.Tree = () => h('div', { class: 'json-tree' }, tree(parsed));
    } catch {
      // Not valid JSON after all; the source view is all there is.
    }
  }
  views.Source = source;
  const names = Object.keys(views);
  const tabs = h('div', { class: 'seg' });
  const show = (name) => {
    body.replaceChildren(views[name]());
    for (const b of tabs.children) b.classList.toggle('on', b.textContent === name);
  };
  if (names.length > 1) tabs.append(...names.map((n) => h('button', { type: 'button', onclick: () => show(n) }, n)));
  show(names[0]);
  const from = item.convId && conversations.find((c) => c.id === item.convId);
  const remove = async () => {
    if (!(await confirmBox(`Delete ${item.name}?`, 'It is removed from this computer for good.', 'Delete', true))) return;
    try {
      await del(`/api/made/${item.id}`);
      app.navigate('#/make', true);
    } catch (err) {
      fail(err);
    }
  };
  el.style.setProperty('--fam', fam.color);
  el.append(
    h(
      'div',
      { class: 'view-head made-head' },
      h('a', { class: 'btn ghost small', href: '#/make' }, '← Make'),
      h('span', { class: 'fam-badge' }, fam.one),
      h('h2', null, item.name),
      h(
        'div',
        { class: 'tools' },
        names.length > 1 ? tabs : null,
        family === 'page' || family === 'drawing' ? h('a', { class: 'btn small', href: `/api/made/${item.id}/raw`, target: '_blank', rel: 'noopener' }, 'Full screen') : null,
        h('button', { class: 'btn small', type: 'button', onclick: (e) => copyText(text, e.currentTarget) }, 'Copy'),
        h('button', { class: 'btn small primary', type: 'button', onclick: () => download(item.name, text) }, 'Download'),
        h('button', { class: 'btn small ghost danger', type: 'button', onclick: remove }, 'Delete'),
      ),
    ),
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner wide' },
        h('p', { class: 'lede' }, [item.description, `Made by ${item.model || 'a model'} ${when(item.at)}`, `${item.chars.toLocaleString()} characters`].filter(Boolean).join(' · '), from ? [' · ', h('a', { href: `#/${from.kind === 'chat' ? 'chat' : 'duet'}/${from.id}` }, 'Open the conversation to ask for changes')] : null),
        family === 'page' || family === 'drawing' ? h('p', { class: 'hint' }, 'The preview runs sealed off: it cannot reach the internet or anything else in this app.') : null,
        body,
      ),
    ),
  );
}

export async function makeView(app, id) {
  const el = h('div', { class: 'view make' });
  const [first, { conversations }] = await Promise.all([get('/api/made'), get('/api/conversations'), loadChannels().catch(() => []), loadModels().catch(() => null)]);
  let items = first.items;

  if (id) {
    await reader(app, el, id, conversations);
    return { el };
  }

  // ---- the bar ----
  let kind = KINDS[0];
  let model = defaultModel(0, 'chat');
  const area = h('textarea', { rows: 2, placeholder: kind.hint, 'aria-label': 'What to make' });
  const chips = h('div', { class: 'make-kinds' });
  const paintChips = () => {
    chips.replaceChildren(...KINDS.map((k) => h('button', { type: 'button', class: `kind-chip ${k === kind ? 'on' : ''}`, style: `--fam:${FAMILIES[k.family].color}`, onclick: () => { kind = k; area.placeholder = k.hint; paintChips(); } }, h('i'), k.label)));
  };
  paintChips();
  const go = h('button', { class: 'btn primary make-go', type: 'button' }, icon('spark'), 'Make it');
  const submit = () => {
    const text = area.value.trim();
    if (!text) return area.focus();
    if (!model) return toast('Add a connection first, under Settings.', 'bad');
    startJob({ text, kind, model });
    area.value = '';
    return undefined;
  };
  go.addEventListener('click', submit);
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
  });
  const bar = hasModels()
    ? h('div', { class: 'make-bar' }, h('div', { class: 'make-bar-inner' }, area, chips, h('div', { class: 'make-bar-foot' }, modelPicker({ value: model, small: true, onChange: (ref) => (model = ref) }), h('span', { class: 'grow' }), go)))
    : h('div', { class: 'card' }, h('h3', null, 'Connect a model first'), h('p', null, 'Making things needs at least one model.'), h('a', { class: 'btn primary small', href: '#/settings' }, 'Open Settings'));

  // ---- what is being made ----
  const jobRow = h('div', { class: 'job-row' });
  const tickers = new Set();
  const jobTile = (job) => {
    const fam = FAMILIES[job.kind.family];
    const time = h('span', { class: 'job-clock' }, clock((job.ended || Date.now()) - job.started));
    if (job.state === 'working' || job.state === 'starting') tickers.add(() => (time.textContent = clock(Date.now() - job.started)));
    const dismiss = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { jobs.splice(jobs.indexOf(job), 1); announce(); } }, 'Dismiss');
    return h(
      'div',
      { class: `job ${job.state}`, style: `--fam:${fam.color}` },
      h('div', { class: 'job-top' }, h('span', { class: 'job-kind' }, h('i'), job.state === 'done' ? `${job.kind.label} ready` : job.state === 'failed' ? 'Did not finish' : `Making a ${job.kind.label.toLowerCase()}`), time),
      h('b', null, job.text.length > 90 ? `${job.text.slice(0, 88)}…` : job.text),
      h('div', { class: 'job-line' }, job.state === 'failed' ? job.error : job.state === 'done' ? 'Delivered below.' : job.line),
      h(
        'div',
        { class: 'job-foot' },
        job.state === 'done' && job.madeId ? h('a', { class: 'btn small primary', href: `#/make/${job.madeId}` }, 'Open it') : null,
        job.convId ? h('a', { class: 'btn small ghost', href: `#/chat/${job.convId}` }, job.state === 'working' ? 'Watch it work' : 'Open the chat') : null,
        job.state === 'done' || job.state === 'failed' ? dismiss : null,
      ),
    );
  };

  // ---- the shelf ----
  let filter = 'all';
  let query = '';
  const fresh = new Set();
  const grid = h('div', { class: 'made-grid' });
  const filters = h('div', { class: 'fam-filters' });
  const search = h('input', { type: 'search', placeholder: 'Search what has been made…', oninput: () => { query = search.value.trim().toLowerCase(); paintShelf(); } });
  const docs = conversations.filter((c) => c.kind === 'cowrite' && c.words > 0);

  const card = (item) => {
    const family = familyOf(item.ext);
    const fam = FAMILIES[family];
    return h(
      'a',
      { class: `made ${fresh.has(item.id) ? 'fresh' : ''}`, href: `#/make/${item.id}`, style: `--fam:${fam.color}` },
      h('div', { class: `made-thumb fam-${family}` }, thumb(item), fresh.has(item.id) ? h('span', { class: 'new-flag' }, 'New') : null),
      h('div', { class: 'made-info' }, h('span', { class: 'made-kind' }, h('i'), fam.one, h('span', { class: 'ext' }, `.${item.ext}`)), h('b', null, item.name), h('span', { class: 'made-desc' }, item.description || `${item.chars.toLocaleString()} characters`), h('span', { class: 'made-foot' }, [item.model, item.channelId && channelName(item.channelId) ? `# ${channelName(item.channelId)}` : '', when(item.at)].filter(Boolean).join(' · '))),
    );
  };
  function paintShelf() {
    const counts = {};
    for (const item of items) counts[familyOf(item.ext)] = (counts[familyOf(item.ext)] || 0) + 1;
    filters.replaceChildren(
      h('button', { type: 'button', class: `fam-chip ${filter === 'all' ? 'on' : ''}`, onclick: () => { filter = 'all'; paintShelf(); } }, 'Everything', h('span', null, items.length)),
      ...Object.entries(FAMILIES).filter(([key]) => counts[key]).map(([key, fam]) => h('button', { type: 'button', class: `fam-chip ${filter === key ? 'on' : ''}`, style: `--fam:${fam.color}`, onclick: () => { filter = filter === key ? 'all' : key; paintShelf(); } }, h('i'), fam.label, h('span', null, counts[key]))),
    );
    const shown = items.filter((x) => (filter === 'all' || familyOf(x.ext) === filter) && (!query || `${x.name} ${x.description} ${x.model}`.toLowerCase().includes(query)));
    grid.replaceChildren(...(shown.length ? shown.map(card) : [h('div', { class: 'made-none' }, items.length ? 'Nothing matches that.' : 'Nothing made yet. Describe something above and press Make it: the file lands here.')]));
  }
  let known = new Set(items.map((x) => x.id));
  const paintJobs = async () => {
    tickers.clear();
    jobRow.replaceChildren(...jobs.map(jobTile));
    jobRow.hidden = !jobs.length;
    // A job just delivered: fetch the shelf again and mark the newcomer.
    if (jobs.some((j) => j.madeId && !known.has(j.madeId))) {
      try {
        ({ items } = await get('/api/made'));
        for (const x of items) if (!known.has(x.id)) fresh.add(x.id);
        known = new Set(items.map((x) => x.id));
        paintShelf();
      } catch {
        // The next visit will show it.
      }
    }
  };
  onJobs = paintJobs;
  const timer = setInterval(() => tickers.forEach((t) => t()), 1000);
  paintShelf();
  paintJobs();

  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner wide' },
        h('div', { class: 'make-hero' }, h('h1', null, 'What should we ', h('em', null, 'make'), '?'), h('p', { class: 'lede' }, 'Describe a finished piece of work. A model researches it, builds it, and delivers it here as a file you can open, sort, run and download.')),
        bar,
        jobRow,
        h('div', { class: 'shelf-head' }, filters, search),
        grid,
        docs.length ? [h('h3', { class: 'sect' }, 'Co-written documents'), h('div', { class: 'made-grid' }, docs.map((c) => h('a', { class: 'made', href: `#/duet/${c.id}`, style: `--fam:${FAMILIES.doc.color}` }, h('div', { class: 'made-info' }, h('span', { class: 'made-kind' }, h('i'), 'Co-write'), h('b', null, c.title || 'Untitled document'), h('span', { class: 'made-desc' }, `${c.words.toLocaleString()} words`), h('span', { class: 'made-foot' }, when(c.updatedAt))))))] : null,
      ),
    ),
  );
  return { el, destroy: () => { clearInterval(timer); if (onJobs === paintJobs) onJobs = null; } };
}
