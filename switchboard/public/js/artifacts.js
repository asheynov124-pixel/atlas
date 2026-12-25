// The column beside a conversation. Documents, images, video, and other files
// the thread produces open here. On a phone the conversation stays the only
// column; this column covers it until it is closed.
import { patch, post } from './api.js';
import { h, debounce, words, copyText, download, renderMarkdown, fail } from './util.js';
import { isWorkspaceMediaSrc } from './media-src.js';

const NARROW = '(max-width: 860px)';

const WORKING = 'The model is working…';
const RETRY_MS = 10_000;

// Document text that was not saved when its page closed, by conversation.
// Held in memory only, and put back when that conversation opens again.
const unsaved = new Map();

function titleOf(text) {
  const heading = /^#{1,6}\s+(.+)$/m.exec(text || '');
  const line = (heading?.[1] || String(text || '').split('\n').find((item) => item.trim()) || 'Document').replace(/^#+\s*/, '').trim();
  return line.slice(0, 80) || 'Document';
}

function stateFromDoc(stored) {
  const prev = stored?.history?.length ? stored.history[stored.history.length - 1].text : null;
  const text = stored?.text || '';
  return {
    text,
    canUndo: Boolean(stored?.history?.length),
    before: prev != null && prev !== text ? prev : null,
    title: titleOf(text),
    version: stored?.version || 0,
  };
}

function narrow() {
  return window.matchMedia(NARROW).matches;
}

export function artifactColumn({ convId, title = () => '' }) {
  let doc = null;
  const files = new Map();
  let current = null;
  let mode = 'edit';
  let savedText = ''; // the stored text the editor started from
  let sent = null; // text of a save that got no answer
  let clash = null; // newer stored text, while the editor holds unsaved text
  let saving = null;
  let retry = null;
  let busy = false;
  let closed = false;
  const dirty = () => Boolean(doc) && editor.value !== savedText;

  const opener = h('button', {
    class: 'btn ghost small artifact-open',
    type: 'button',
    hidden: true,
    title: 'Open beside the conversation',
    onclick: () => {
      if (!el.hidden) close();
      else if (current || doc || files.size) open(current || (doc ? 'document' : [...files.keys()].at(-1)), { force: true });
    },
  }, 'Artifacts');

  const heading = h('span', { class: 'artifact-title' }, 'Document');
  const picker = h('select', {
    class: 'artifact-picker',
    hidden: true,
    'aria-label': 'Artifacts in this conversation',
    onchange: () => open(picker.value, { force: true }),
  });
  const status = h('span', { class: 'status' });
  const count = h('span', { class: 'status' });
  const editor = h('textarea', {
    class: 'doc-editor',
    placeholder: 'The document will appear here. You can also start it yourself.',
    spellcheck: 'true',
  });
  const preview = h('div', { class: 'doc-preview', hidden: true }, h('div', { class: 'prose' }));
  const changes = h('div', { class: 'artifact-changes', hidden: true });
  const frame = h('div', { class: 'artifact-frame', hidden: true });

  const undo = h('button', { class: 'btn ghost small', type: 'button', disabled: true, onclick: () => doUndo() }, 'Undo');
  const back = h('button', { class: 'btn ghost small artifact-back', type: 'button', onclick: () => close() }, 'Conversation');
  const changesBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => setMode(mode === 'changes' ? 'edit' : 'changes') }, 'Changes');
  const previewBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => setMode(mode === 'preview' ? 'edit' : 'preview') }, 'Preview');
  const copyBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: (e) => copyText(textForCopy(), e.currentTarget) }, 'Copy');
  const downloadBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => saveFile() }, 'Download');
  const closeBtn = h('button', { class: 'btn ghost small artifact-close', type: 'button', onclick: () => close() }, 'Close');

  const docbar = h('div', { class: 'docbar' }, undo, back, changesBtn, previewBtn, copyBtn, downloadBtn, h('span', { class: 'grow' }), status, count);
  const clashBar = h(
    'div',
    { class: 'msg-notice doc-clash', role: 'status', hidden: true },
    'The document changed while your text was not saved. Changes shows both. ',
    h('button', { class: 'btn small', type: 'button', onclick: () => keepMine() }, 'Keep my text'),
    ' ',
    h('button', { class: 'btn small', type: 'button', onclick: () => useStored() }, 'Use the new version'),
  );
  const el = h('aside', { class: 'artifact-col', hidden: true, 'aria-label': 'Artifacts' }, h('div', { class: 'artifact-head' }, heading, picker, closeBtn), docbar, clashBar, editor, preview, changes, frame);

  const paintCount = () => {
    count.hidden = current !== 'document';
    if (current === 'document') count.textContent = words(editor.value);
  };

  // Throws when the text could not be saved, so whatever comes next can stop.
  const save = async () => {
    while (saving) await saving.catch(() => {});
    if (!dirty()) return;
    if (clash !== null) throw new Error('The document changed while your text was not saved. Open it and choose which text to keep.');
    const text = editor.value;
    status.textContent = 'Saving…';
    sent = text;
    saving = patch(`/api/conversations/${convId}/doc`, { text });
    try {
      const res = await saving;
      savedText = text;
      sent = null;
      doc = { ...doc, text, canUndo: res.canUndo, before: res.before ?? doc.before, title: res.title || titleOf(text), version: res.version };
      undo.disabled = !res.canUndo;
      changesBtn.disabled = doc.before == null;
      heading.textContent = doc.title;
      status.textContent = 'Saved';
      paintOpener();
    } catch (err) {
      status.textContent = 'Not saved';
      throw err;
    } finally {
      saving = null;
    }
  };

  // The save that typing starts. The server refuses one while the model is
  // working, so that waits for load() at the end of the reply.
  const autosave = async (quiet = false) => {
    clearTimeout(retry);
    if (busy || closed || clash !== null) return;
    try {
      await save();
    } catch (err) {
      if (!quiet) fail(err);
      if (!closed && (!err.status || err.status === 409 || err.status >= 500)) retry = setTimeout(() => autosave(true), RETRY_MS);
    }
  };
  const saveSoon = debounce(() => autosave(), 1200);

  editor.addEventListener('input', () => {
    if (current !== 'document') return;
    status.textContent = clash === null ? 'Editing…' : 'Not saved';
    if (doc) doc.title = titleOf(editor.value);
    heading.textContent = doc?.title || 'Document';
    paintCount();
    saveSoon();
  });

  function textForCopy() {
    if (current === 'document') return editor.value;
    return files.get(current)?.text || files.get(current)?.url || '';
  }

  function saveFile() {
    if (current === 'document') {
      const name = `${(title() || heading.textContent || 'document').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'document'}.md`;
      download(name, editor.value);
      return;
    }
    const art = files.get(current);
    if (!art) return;
    if (art.url && isWorkspaceMediaSrc(art.url)) {
      const a = h('a', { href: art.url, download: art.filename || '' });
      document.body.append(a);
      a.click();
      a.remove();
      return;
    }
    if (art.text) download(art.filename || 'file.txt', art.text, 'text/plain');
  }

  function items() {
    const list = [];
    if (doc) list.push({ id: 'document', label: doc.title || 'Document' });
    for (const art of files.values()) list.push({ id: art.id, label: art.title || art.filename || 'File' });
    return list;
  }

  function paintOpener() {
    const list = items();
    opener.hidden = list.length === 0;
    opener.setAttribute('aria-expanded', el.hidden ? 'false' : 'true');
    if (list.length === 1) opener.textContent = list[0].label.slice(0, 28);
    else if (list.length > 1) opener.textContent = `${list.length} artifacts`;
    opener.title = el.hidden ? 'Open beside the conversation' : 'Hide the artifact column';
  }

  function paintPicker() {
    const list = items();
    picker.hidden = list.length < 2;
    picker.replaceChildren(...list.map((item) => h('option', { value: item.id, selected: item.id === current }, item.label)));
    const shown = list.find((item) => item.id === current);
    heading.hidden = list.length > 1;
    heading.textContent = shown?.label || 'Document';
  }

  function paintBody() {
    const file = current && current !== 'document' ? files.get(current) : null;
    const showingDoc = current === 'document' && doc;
    undo.hidden = !showingDoc;
    changesBtn.hidden = !showingDoc;
    previewBtn.hidden = !showingDoc;
    count.hidden = !showingDoc;
    copyBtn.hidden = showingDoc ? false : !(file?.text || file?.url);
    downloadBtn.hidden = showingDoc ? false : !(file?.url || file?.text);
    changesBtn.disabled = !showingDoc || doc.before == null;
    undo.disabled = !showingDoc || !doc.canUndo || editor.readOnly;
    editor.hidden = !showingDoc || mode !== 'edit';
    preview.hidden = !showingDoc || mode !== 'preview';
    changes.hidden = !showingDoc || mode !== 'changes';
    frame.hidden = showingDoc || !file;
    previewBtn.textContent = mode === 'preview' ? 'Edit' : 'Preview';
    changesBtn.textContent = mode === 'changes' ? 'Document' : 'Changes';
    if (showingDoc && mode === 'preview') renderMarkdown(preview.firstChild, editor.value);
    if (showingDoc && mode === 'changes') {
      const beforeText = doc.before || '';
      changes.replaceChildren(
        h('section', null, h('h3', null, 'Before'), beforeText ? renderMarkdown(h('div', { class: 'prose before' }), beforeText) : h('p', { class: 'muted' }, 'Nothing was there.')),
        h('section', null, h('h3', null, 'After'), editor.value ? renderMarkdown(h('div', { class: 'prose after' }), editor.value) : h('p', { class: 'muted' }, 'Nothing is here.')),
      );
    }
    if (file) paintFile(file);
    paintCount();
    paintPicker();
    paintOpener();
  }

  function paintFile(art) {
    if ((art.kind === 'image' || art.kind === 'video') && art.url && isWorkspaceMediaSrc(art.url)) {
      const media = art.kind === 'video'
        ? h('video', { class: 'media', src: art.url, controls: true, preload: 'metadata' })
        : h('img', { class: 'media', src: art.url, alt: art.alt || art.title || '' });
      frame.replaceChildren(media, art.model ? h('div', { class: 'meta' }, art.model) : null);
      return;
    }
    const name = [art.filename || art.title, typeof art.sizeBytes === 'number' ? `${art.sizeBytes.toLocaleString()} bytes` : ''].filter(Boolean).join(' · ');
    const body = art.text
      ? h('pre', { class: 'artifact-file' }, art.text)
      : h('p', { class: 'muted' }, 'This file has no preview.');
    frame.replaceChildren(name ? h('div', { class: 'meta' }, name) : null, body);
  }

  function setMode(next) {
    mode = next;
    paintBody();
  }

  function close() {
    el.hidden = true;
    paintOpener();
  }

  function open(id, { force = true } = {}) {
    if (!id) return;
    if (current === 'document' && id !== 'document') saveSoon.flush();
    current = id;
    if (id !== 'document') mode = 'edit';
    if (force || !narrow()) el.hidden = false;
    paintBody();
  }

  // Takes in the server's copy. Text here that is not saved yet stays in the
  // editor. If the stored text also moved on, the owner picks between them.
  function take(next) {
    if (doc && next.version < doc.version) return false; // an older answer, arriving late
    const mine = dirty() && editor.value !== next.text;
    doc = next;
    clash = null;
    if (!mine) {
      editor.value = next.text;
      savedText = next.text;
    } else {
      if (next.text === sent) savedText = sent;
      else if (next.text !== savedText) clash = next.text;
      doc.title = titleOf(editor.value);
      if (clash !== null) doc.before = clash;
      status.textContent = 'Not saved';
    }
    clashBar.hidden = clash === null;
    return true;
  }

  function keepMine() {
    savedText = clash;
    clash = null;
    clashBar.hidden = true;
    autosave();
  }

  function useStored() {
    doc = { ...doc, text: clash, title: titleOf(clash), before: editor.value };
    editor.value = clash;
    savedText = clash;
    clash = null;
    clashBar.hidden = true;
    status.textContent = '';
    paintBody();
  }

  function applyStored(conv) {
    const left = unsaved.get(convId);
    if (!conv.doc) {
      if (!dirty()) doc = null;
    } else {
      if (left && !doc) {
        doc = { version: 0 };
        editor.value = left.text;
        savedText = left.base;
        sent = left.sent;
        unsaved.delete(convId);
      }
      take(stateFromDoc(conv.doc));
      if (dirty() && clash === null) saveSoon();
    }
    const seen = new Set();
    for (const art of conv.artifacts || []) {
      if (!art?.id || art.kind === 'document') continue;
      files.set(art.id, art);
      seen.add(art.id);
    }
    for (const id of [...files.keys()]) if (!seen.has(id)) files.delete(id);
  }

  async function doUndo() {
    try {
      saveSoon.cancel();
      await save();
      const res = await post(`/api/conversations/${convId}/doc/undo`);
      showDocument(res, 'Undone');
    } catch (err) {
      fail(err);
    }
  }

  function showDocument(state, statusText) {
    const taken = take({
      text: state.text ?? '',
      canUndo: Boolean(state.canUndo),
      before: state.before ?? null,
      title: state.title || titleOf(state.text),
      version: state.version,
    });
    if (!taken) return;
    if (statusText && !dirty()) status.textContent = statusText;
    paintCount();
    open('document', { force: !narrow() });
  }

  function upsert(art) {
    if (!art?.id) return;
    files.set(art.id, art);
    open(art.id, { force: !narrow() });
  }

  function load(conv, { reveal = false } = {}) {
    const wasOpen = !el.hidden;
    const stay = current;
    applyStored(conv);
    if (reveal) {
      const id = doc ? 'document' : [...files.keys()].at(-1);
      if (id) open(id, { force: !narrow() });
      else paintOpener();
      return;
    }
    if (wasOpen && stay && (stay === 'document' ? doc : files.has(stay))) open(stay, { force: true });
    else {
      if (!stay || (stay === 'document' ? !doc : !files.has(stay))) current = doc ? 'document' : [...files.keys()].at(-1) || null;
      paintOpener();
      if (!el.hidden) paintBody();
    }
  }

  const beforeUnload = () => {
    if (dirty()) navigator.sendBeacon?.(`/api/conversations/${convId}/doc`, new Blob([JSON.stringify({ text: editor.value })], { type: 'application/json' }));
  };
  window.addEventListener('pagehide', beforeUnload);
  const onOnline = () => autosave(true);
  window.addEventListener('online', onOnline);
  const mq = window.matchMedia(NARROW);
  const onMq = () => {
    if (!mq.matches && (doc || files.size) && current) open(current, { force: true });
  };
  mq.addEventListener?.('change', onMq);

  return {
    el,
    opener,
    load,
    showDocument,
    upsert,
    open: (id) => open(id, { force: true }),
    setBusy(value) {
      busy = value;
      editor.readOnly = busy;
      if (busy) {
        status.textContent = WORKING;
        undo.disabled = true;
        return;
      }
      if (status.textContent === WORKING) status.textContent = dirty() ? 'Not saved' : '';
      if (doc) undo.disabled = !doc.canUndo;
    },
    // Before a message goes out. It throws if the document is not saved, so
    // the message waits: a reply must not start from an older document.
    async flush() {
      saveSoon.cancel();
      try {
        await save();
      } catch (err) {
        err.message = `The document is not saved, so the message was not sent. ${err.message}`;
        throw err;
      }
    },
    destroy() {
      closed = true;
      saveSoon.cancel();
      clearTimeout(retry);
      if (dirty()) {
        const left = { text: editor.value, base: savedText, sent };
        unsaved.set(convId, left);
        const drop = () => unsaved.get(convId) === left && unsaved.delete(convId);
        save().then(drop, (err) => (err.status === 404 ? drop() : fail(err)));
      }
      window.removeEventListener('pagehide', beforeUnload);
      window.removeEventListener('online', onOnline);
      mq.removeEventListener?.('change', onMq);
    },
  };
}
