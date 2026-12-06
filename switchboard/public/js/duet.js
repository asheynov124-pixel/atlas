// The Duet screens: two models side by side, two models in conversation, and
// a model co-writing a document with you.
import { get, post, patch } from './api.js';
import { h, fail, toast, icon, debounce, words, copyText, download, renderMarkdown } from './util.js';
import { loadModels, modelPicker, defaultModel, hasModels } from './models.js';
import { Thread, composer, runSession } from './thread.js';
import { needsConnection, conversationMenu } from './chat.js';
import { loadLibrary, promptsButton, personaSelect } from './library.js';

const KIND_LABEL = { compare: 'Side by side', debate: 'Round table', cowrite: 'Co-write' };

const PRESETS = {
  open: {
    label: 'Open discussion',
    a: { name: 'First voice', role: 'Give your honest analysis of the question. Where you disagree with the other participant, say so and explain why.' },
    b: { name: 'Second voice', role: 'Give your honest analysis of the question, looking for what the other participant has missed or got wrong. Where you agree, say so briefly and then add something new.' },
  },
  moot: {
    label: 'Moot court',
    a: { name: 'Counsel', role: 'You are counsel arguing the position the moderator describes. Present the argument as you would to an appellate bench and answer the court’s questions directly. Cite authority only when you are confident it exists, and say so plainly when you are unsure of a citation.' },
    b: { name: 'The Court', role: 'You are a skeptical appellate judge hearing argument. Ask what a prepared bench would ask: the standard of review, the weakest link in the reasoning, the best contrary authority, and the limiting principle. Ask one or two pointed questions per turn and follow up on evasive answers.' },
  },
  adversaries: {
    label: 'Opposing counsel',
    a: { name: 'Movant', role: 'You represent the party the moderator names first. Argue their position and answer your adversary’s points. Cite authority only when you are confident it exists.' },
    b: { name: 'Opponent', role: 'You represent the other side. Argue against the position just presented and expose its factual and legal weaknesses. Cite authority only when you are confident it exists.' },
  },
  devil: {
    label: 'Devil’s advocate',
    a: { name: 'Proponent', role: 'Make the strongest case for the proposition and defend it against attack.' },
    b: { name: 'Devil’s advocate', role: 'Attack the proposition as hard as you fairly can. Find the weakest points in the case just made and press on them. Do not concede merely to be agreeable.' },
  },
  critique: {
    label: 'Draft and critique',
    a: { name: 'Drafter', role: 'Write the piece the moderator asks for. After each critique, produce a revised version that addresses the points you accept, and say briefly which you rejected and why.' },
    b: { name: 'Editor', role: 'Critique the draft like a demanding editor: flag what is unclear, unsupported, wordy or wrong, in order of importance, and suggest specific fixes. Do not rewrite the whole piece yourself.' },
  },
};

export async function duetView(app, id) {
  await Promise.all([loadModels().catch(fail), loadLibrary().catch(() => [])]);
  if (!id) return landing(app);
  let data;
  try {
    data = await get(`/api/conversations/${id}`);
  } catch (err) {
    const el = h('div', { class: 'view' }, h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That duet is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/duet' }, 'Back to Duet'))));
    return { el };
  }
  const kind = data.conversation.kind;
  if (kind === 'compare') return compareView(app, data);
  if (kind === 'debate') return debateView(app, data);
  if (kind === 'cowrite') return cowriteView(app, data);
  app.navigate(`#/chat/${id}`);
  return { el: h('div') };
}

function landing(app) {
  const el = h('div', { class: 'view' });
  if (!hasModels()) {
    el.append(needsConnection('put two models to work together'));
    return { el };
  }
  const start = async (kind) => {
    const a = defaultModel(0);
    const b = defaultModel(1);
    const settings =
      kind === 'compare'
        ? { lanes: { a: { model: a }, b: { model: b } } }
        : kind === 'debate'
          ? { preset: 'open', rounds: 2, speakers: { a: { ...PRESETS.open.a, model: a }, b: { ...PRESETS.open.b, model: b } } }
          : { model: a };
    try {
      const { conversation } = await post('/api/conversations', { kind, settings });
      app.refreshList();
      app.navigate(`#/duet/${conversation.id}`);
    } catch (err) {
      fail(err);
    }
  };
  const mode = (kind, glyph, name, text) => h('button', { class: 'mode', type: 'button', onclick: () => start(kind) }, h('span', { class: 'glyph' }, glyph), h('b', null, name), h('span', null, text));
  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner' },
        h('h1', null, 'Duet'),
        h('p', { class: 'lede' }, 'One model is an opinion. Two is a second opinion, a cross-examination, or an editor. Pick how you want them to work.'),
        h(
          'div',
          { class: 'modes' },
          mode('compare', 'A | B', 'Side by side', 'Ask once; two models answer in parallel columns. See where they agree, and where one of them is bluffing.'),
          mode('debate', 'A ⇄ B', 'Round table', 'Two models talk to each other while you moderate. Moot court, devil’s advocate, or draft and critique.'),
          mode('cowrite', '¶ + AI', 'Co-write', 'A document on the left, a model on the right. It edits the page itself; you keep the pen and an undo button.'),
        ),
      ),
    ),
  );
  return { el };
}

// ---------------------------------------------------------------- side by side

function compareView(app, { conversation: initial, activeRunId }) {
  let conv = initial;
  const id = conv.id;
  const el = h('div', { class: 'view' });
  const title = h('h2', null, conv.title || 'Side by side');
  const placeholder = () => h('p', { class: 'muted' }, 'This model’s answers will appear here.');
  const threads = { a: new Thread({ lane: 'a', placeholder: placeholder() }), b: new Thread({ lane: 'b', placeholder: placeholder() }) };

  const saveLane = async (lane, ref) => {
    try {
      ({ conversation: conv } = await patch(`/api/conversations/${id}`, { settings: { lanes: { [lane]: { model: ref } } } }));
    } catch (err) {
      fail(err);
      pickers[lane].set(conv.settings.lanes[lane].model);
    }
  };
  const pickers = {
    a: modelPicker({ value: conv.settings.lanes.a.model, onChange: (ref) => saveLane('a', ref), small: true }),
    b: modelPicker({ value: conv.settings.lanes.b.model, onChange: (ref) => saveLane('b', ref), small: true }),
  };
  const fork = async (lane) => {
    try {
      const { conversation } = await post(`/api/conversations/${id}/fork`, { lane });
      app.refreshList();
      app.navigate(`#/chat/${conversation.id}`);
    } catch (err) {
      fail(err);
    }
  };
  const laneEl = (lane) =>
    h(
      'div',
      { class: `lane ${lane === 'a' ? 'show' : ''}`, dataset: { lane } },
      h('div', { class: 'lane-head' }, h('span', { class: 'tag' }, lane.toUpperCase()), h('span', { class: 'grow' }, pickers[lane]), h('button', { class: 'btn ghost small', type: 'button', title: 'Carry on with just this model in a normal chat', onclick: () => fork(lane) }, 'Continue alone')),
      threads[lane].el,
    );
  const lanes = h('div', { class: 'lanes' }, laneEl('a'), laneEl('b'));
  const tabs = h('div', { class: 'lane-tabs' }, ['a', 'b'].map((lane) => h('button', { type: 'button', class: lane === 'a' ? 'active' : '', onclick: (e) => {
    for (const b of tabs.children) b.classList.toggle('active', b === e.currentTarget);
    for (const l of lanes.children) l.classList.toggle('show', l.dataset.lane === lane);
  } }, `Model ${lane.toUpperCase()}`)));

  const session = runSession({
    convId: id,
    threads: [threads.a, threads.b],
    onBusy: (busy) => box.setBusy(busy),
    onEvent: (ev) => sharedEvents(app, ev, { id, title, onReload: reload, getConv: () => conv }),
  });
  async function reload(lost) {
    const data = await get(`/api/conversations/${id}`);
    conv = data.conversation;
    if (lost) {
      for (const t of Object.values(threads)) t.setMessages(conv.messages, { running: Boolean(data.activeRunId) });
      if (data.activeRunId) session.follow(data.activeRunId);
    }
  }
  const box = composer({ placeholder: 'Ask both models…', left: [promptsButton(() => box)], onSend: (text) => session.send({ text }), onStop: () => session.stop(), note: 'Both models get the same question. Each sees only its own earlier answers.' });
  const menu = h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'More', onclick: () => conversationMenu(app, menu, conv, title, '#/duet') }, icon('more'));
  el.append(h('div', { class: 'view-head' }, title, h('span', { class: 'chip accent' }, KIND_LABEL.compare), h('div', { class: 'tools' }, menu)), tabs, lanes, box.el);

  for (const t of Object.values(threads)) t.setMessages(conv.messages, { running: Boolean(activeRunId) });
  if (activeRunId) session.follow(activeRunId);
  setTimeout(box.focus);
  return { el, destroy: () => session.destroy() };
}

function sharedEvents(app, ev, { title, onReload, getConv }) {
  if (ev.type === 'title') {
    getConv().title = ev.data.title;
    title.textContent = ev.data.title;
    app.refreshList();
  } else if (ev.type === 'finished' || ev.type === 'lost') {
    onReload(ev.type === 'lost').catch(fail);
    app.refreshList();
  }
}

// ---------------------------------------------------------------- round table

function debateView(app, { conversation: initial, activeRunId }) {
  let conv = initial;
  const id = conv.id;
  const el = h('div', { class: 'view' });
  const title = h('h2', null, conv.title || 'Round table');
  const thread = new Thread({ speakers: conv.settings.speakers });
  const started = () => conv.messages.length > 0 || session.busy;

  // --- setup form (shown until the first message, and on demand after) ---
  const fields = {};
  const speakerCard = (who) => {
    const s = conv.settings.speakers[who];
    fields[who] = {
      name: h('input', { type: 'text', value: s.name, maxlength: 40 }),
      role: h('textarea', { rows: 4, value: s.role }),
      picker: modelPicker({ value: s.model }),
    };
    const saved = personaSelect({
      emptyLabel: 'Use a saved persona…',
      title: 'Fill this speaker’s name and brief from a saved persona',
      onChange: (p, select) => {
        if (!p) return;
        fields[who].name.value = p.name.slice(0, 40);
        fields[who].role.value = p.text;
        preset.value = 'custom';
        select.value = '';
      },
    });
    return h('div', { class: `speaker-card ${who}` }, h('label', { class: 'field' }, h('span', null, who === 'a' ? 'Speaks first' : 'Speaks second'), fields[who].name), h('div', { class: 'field' }, h('span', null, 'Model'), fields[who].picker), h('label', { class: 'field' }, h('span', null, 'Brief'), fields[who].role), saved);
  };
  const preset = h('select', null, Object.entries(PRESETS).map(([key, p]) => h('option', { value: key, selected: conv.settings.preset === key }, p.label)), h('option', { value: 'custom', selected: !PRESETS[conv.settings.preset] }, 'Custom'));
  preset.addEventListener('change', () => {
    const p = PRESETS[preset.value];
    if (!p) return;
    for (const who of ['a', 'b']) {
      fields[who].name.value = p[who].name;
      fields[who].role.value = p[who].role;
    }
  });
  const rounds = h('select', { title: 'One round is one turn each' }, [1, 2, 3, 4, 5, 6].map((n) => h('option', { value: n, selected: (conv.settings.rounds || 2) === n }, `${n} ${n === 1 ? 'round' : 'rounds'}`)));
  const collect = () => ({
    preset: preset.value,
    rounds: Number(rounds.value),
    speakers: Object.fromEntries(['a', 'b'].map((who) => [who, { name: fields[who].name.value, role: fields[who].role.value, model: fields[who].picker.get() }])),
  });
  const saveSetup = async () => {
    ({ conversation: conv } = await patch(`/api/conversations/${id}`, { settings: collect() }));
    thread.speakers = conv.settings.speakers;
  };
  const setup = h(
    'div',
    { class: 'page' },
    h(
      'div',
      { class: 'page-inner' },
      h('h1', null, 'Set the table'),
      h('p', { class: 'lede' }, 'Two models take turns while you moderate. Give each a name and a brief, then put a question to them below. You can step in with a note between rounds.'),
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'Format'), preset), h('label', { class: 'field' }, h('span', null, 'Length'), rounds)),
      h('div', { class: 'speakers' }, speakerCard('a'), speakerCard('b')),
    ),
  );

  const session = runSession({
    convId: id,
    threads: [thread],
    onBusy: (busy) => {
      box.setBusy(busy);
      paint();
    },
    onEvent: (ev) => sharedEvents(app, ev, { id, title, onReload: reload, getConv: () => conv }),
  });
  async function reload(lost) {
    const data = await get(`/api/conversations/${id}`);
    conv = data.conversation;
    if (lost) {
      thread.setMessages(conv.messages, { running: Boolean(data.activeRunId) });
      if (data.activeRunId) session.follow(data.activeRunId);
    }
    paint();
  }

  const roundsInline = h('select', { class: 'btn small', title: 'How many rounds to run next' }, [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: (conv.settings.rounds || 2) === n }, `${n} ${n === 1 ? 'round' : 'rounds'}`)));
  const editTable = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { showSetup = !showSetup; paint(); } }, 'Participants');
  let showSetup = false;
  const box = composer({
    placeholder: 'Put a question to them…',
    allowEmpty: true,
    sendLabel: 'Start',
    left: [roundsInline, editTable, promptsButton(() => box)],
    onSend: async (text) => {
      const first = conv.messages.length === 0;
      if (first && !text) throw new Error('Give them a topic or question to start from.');
      if (first || showSetup) await saveSetup();
      showSetup = false;
      await session.send({ text, rounds: first ? Number(rounds.value) : Number(roundsInline.value) });
    },
    onStop: () => session.stop(),
  });

  const paint = () => {
    const begun = started();
    setup.hidden = begun && !showSetup;
    thread.el.hidden = !begun || showSetup;
    roundsInline.hidden = !begun;
    editTable.hidden = !begun || session.busy;
    editTable.textContent = showSetup ? 'Back to the discussion' : 'Participants';
    box.setLabel(begun ? 'Continue' : 'Start');
    box.area.placeholder = begun ? 'Add a note for both (optional), then Continue…' : 'Put a question to them…';
  };

  const menu = h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'More', onclick: () => conversationMenu(app, menu, conv, title, '#/duet', conv.settings.speakers) }, icon('more'));
  el.append(h('div', { class: 'view-head' }, title, h('span', { class: 'chip accent' }, KIND_LABEL.debate), h('div', { class: 'tools' }, menu)), setup, thread.el, box.el);

  thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
  if (activeRunId) session.follow(activeRunId);
  paint();
  setTimeout(box.focus);
  return { el, destroy: () => session.destroy() };
}

// ---------------------------------------------------------------- co-write

function cowriteView(app, { conversation: initial, activeRunId }) {
  let conv = initial;
  const id = conv.id;
  const el = h('div', { class: 'view' });
  const title = h('h2', null, conv.title || 'Co-write');
  const thread = new Thread({ placeholder: h('p', { class: 'muted' }, 'Ask for a first draft, paste your own on the left, or tell the model what to tighten. It edits the document directly, and Undo steps back through its changes.') });

  const status = h('span', { class: 'status' });
  const count = h('span', { class: 'status' });
  const editor = h('textarea', { class: 'doc-editor', placeholder: 'Start writing, paste a draft, or ask the model for one…', spellcheck: 'true', value: conv.doc.text });
  const preview = h('div', { class: 'doc-preview', hidden: true }, h('div', { class: 'prose' }));
  const undo = h('button', { class: 'btn ghost small', type: 'button', disabled: !conv.doc.history?.length, onclick: () => doUndo() }, 'Undo');
  let savedText = conv.doc.text;
  let saving = null;

  const paintCount = () => (count.textContent = words(editor.value));
  const save = async () => {
    if (session.busy || editor.value === savedText) return;
    const text = editor.value;
    status.textContent = 'Saving…';
    saving = patch(`/api/conversations/${id}/doc`, { text })
      .then((res) => {
        savedText = text;
        undo.disabled = !res.canUndo;
        status.textContent = 'Saved';
      })
      .catch((err) => {
        status.textContent = 'Not saved';
        fail(err);
      })
      .finally(() => (saving = null));
    await saving;
  };
  const saveSoon = debounce(save, 1200);
  editor.addEventListener('input', () => {
    status.textContent = 'Editing…';
    paintCount();
    saveSoon();
  });
  const setDoc = (text, canUndo) => {
    editor.value = text;
    savedText = text;
    undo.disabled = !canUndo;
    paintCount();
    if (!preview.hidden) renderMarkdown(preview.firstChild, text);
  };
  async function doUndo() {
    try {
      saveSoon.cancel();
      await save();
      const res = await post(`/api/conversations/${id}/doc/undo`);
      setDoc(res.text, res.canUndo);
      status.textContent = 'Undone';
    } catch (err) {
      fail(err);
    }
  }
  const previewBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => {
    const show = preview.hidden;
    preview.hidden = !show;
    editor.hidden = show;
    previewBtn.textContent = show ? 'Edit' : 'Preview';
    if (show) renderMarkdown(preview.firstChild, editor.value);
  } }, 'Preview');

  const picker = modelPicker({
    value: conv.settings.model,
    small: true,
    onChange: async (ref) => {
      try {
        ({ conversation: conv } = await patch(`/api/conversations/${id}`, { settings: { model: ref } }));
      } catch (err) {
        fail(err);
        picker.set(conv.settings.model);
      }
    },
  });

  const session = runSession({
    convId: id,
    threads: [thread],
    onBusy: (busy) => {
      box.setBusy(busy);
      editor.readOnly = busy;
      undo.disabled = busy || undo.disabled;
      if (busy) status.textContent = 'The model is working…';
    },
    onEvent: (ev) => {
      if (ev.type === 'doc_update') {
        setDoc(ev.data.text, ev.data.canUndo);
        status.textContent = 'Edited by the model';
      } else if (ev.type === 'finished' || ev.type === 'lost') {
        get(`/api/conversations/${id}`)
          .then((data) => {
            conv = data.conversation;
            setDoc(conv.doc.text, conv.doc.history.length > 0);
            if (ev.type === 'lost') {
              thread.setMessages(conv.messages, { running: Boolean(data.activeRunId) });
              if (data.activeRunId) session.follow(data.activeRunId);
            }
          })
          .catch(fail);
        app.refreshList();
      } else if (ev.type === 'title') {
        conv.title = ev.data.title;
        title.textContent = conv.title;
        app.refreshList();
      }
    },
  });

  const box = composer({
    placeholder: 'Tell the model what to write or change…',
    left: [picker, promptsButton(() => box)],
    onSend: async (text) => {
      // The model must see what is on the page, so save first.
      saveSoon.cancel();
      await save();
      await session.send({ text });
    },
    onStop: () => session.stop(),
  });

  const docpane = h(
    'div',
    { class: 'docpane show' },
    h('div', { class: 'docbar' }, undo, previewBtn, h('button', { class: 'btn ghost small', type: 'button', onclick: (e) => copyText(editor.value, e.currentTarget) }, 'Copy'), h('button', { class: 'btn ghost small', type: 'button', onclick: () => download(`${(conv.title || 'document').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'document'}.md`, editor.value) }, 'Download'), h('span', { class: 'grow' }), status, count),
    editor,
    preview,
  );
  const chatpane = h('div', { class: 'chatpane' }, thread.el, box.el);
  const panes = h('div', { class: 'cowrite' }, docpane, chatpane);
  const tabs = h('div', { class: 'pane-tabs' }, [['Document', docpane], ['Conversation', chatpane]].map(([label, pane], i) => h('button', { type: 'button', class: i === 0 ? 'active' : '', onclick: (e) => {
    for (const b of tabs.children) b.classList.toggle('active', b === e.currentTarget);
    docpane.classList.toggle('show', pane === docpane);
    chatpane.classList.toggle('show', pane === chatpane);
  } }, label)));

  const menu = h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'More', onclick: () => conversationMenu(app, menu, conv, title, '#/duet') }, icon('more'));
  el.append(h('div', { class: 'view-head' }, title, h('span', { class: 'chip accent' }, KIND_LABEL.cowrite), h('div', { class: 'tools' }, menu)), tabs, panes);

  paintCount();
  thread.setMessages(conv.messages, { running: Boolean(activeRunId) });
  if (activeRunId) session.follow(activeRunId);
  const beforeUnload = () => {
    if (editor.value !== savedText && !session.busy) navigator.sendBeacon?.(`/api/conversations/${id}/doc`, new Blob([JSON.stringify({ text: editor.value })], { type: 'application/json' }));
  };
  window.addEventListener('pagehide', beforeUnload);
  return {
    el,
    destroy: () => {
      saveSoon.cancel();
      if (editor.value !== savedText && !session.busy) save().catch(() => {});
      window.removeEventListener('pagehide', beforeUnload);
      session.destroy();
    },
  };
}

export { KIND_LABEL };
