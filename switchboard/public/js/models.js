// The list of models across every connection, and the picker that chooses one.
import { get } from './api.js';
import { h, place } from './util.js';

let cache = null;
let pending = null;

export async function loadModels({ refresh = false } = {}) {
  if (cache && !refresh) return cache;
  pending ||= get(`/api/models${refresh ? '?refresh=1' : ''}`)
    .then((data) => (cache = data))
    .finally(() => (pending = null));
  return pending;
}

export function forgetModels() {
  cache = null;
}

export function hasModels() {
  return Boolean(cache?.groups.some((g) => g.models.length));
}

export function hasConnections() {
  return Boolean(cache?.groups.length);
}

function lookup(ref) {
  const group = cache?.groups.find((g) => g.provider.id === ref?.providerId);
  return { group, model: group?.models.find((m) => m.id === ref?.id) };
}

export function modelInfo(ref) {
  return lookup(ref).model || null;
}

export function describe(ref) {
  if (!ref) return { name: 'Choose a model', provider: '' };
  const { group, model } = lookup(ref);
  return { name: model?.label || ref.label || ref.id, provider: group?.provider.name || '' };
}

export function toRef(group, model) {
  return { providerId: group.provider.id, id: model.id, label: model.label || model.id };
}

// The home conversation. Kept in step with HOME_MODEL_ID in server/engine.js.
export const HOME_MODEL_ID = 'claude-opus-5-5';

export function hasClaude() {
  return Boolean(cache?.groups.some((g) => g.provider.type === 'anthropic'));
}

// Claude Opus 5.5 on the Claude connection that lists it. Every Claude
// connection is checked. The id is pinned to the first one only when none of
// them list it yet, which is the same rule as resolveHomeVoice on the server.
export function selectHomeModel(groups) {
  let pin = null;
  for (const group of groups || []) {
    if (group.provider?.type !== 'anthropic') continue;
    const exact = group.models?.find((m) => m.id === HOME_MODEL_ID);
    const series = group.models?.find((m) => /^claude-opus-5/.test(m.id));
    const model = exact || series;
    if (model) return toRef(group, model);
    if (!pin) pin = { providerId: group.provider.id, id: HOME_MODEL_ID, label: 'Claude Opus 5.5' };
  }
  return pin;
}

export function homeModel() {
  return cache ? selectHomeModel(cache.groups) : null;
}

// A model to put beside Claude. The saved default wins when it is not Claude itself.
export function workerDefault() {
  if (!cache) return null;
  const all = cache.groups.flatMap((g) => g.models.map((m) => toRef(g, m)));
  const home = homeModel();
  const preferred = cache.defaultModel && all.find((r) => r.providerId === cache.defaultModel.providerId && r.id === cache.defaultModel.id);
  if (preferred && !(preferred.providerId === home?.providerId && preferred.id === home?.id)) return preferred;
  const other = all.find((r) => cache.groups.find((g) => g.provider.id === r.providerId)?.provider.type !== 'anthropic');
  return other || all.find((r) => r.id !== home?.id) || all[0] || null;
}

// The owner's default model if it still exists, else the first one listed.
export function defaultModel(skip = 0) {
  if (!cache) return null;
  const all = cache.groups.flatMap((g) => g.models.map((m) => toRef(g, m)));
  if (!all.length) return null;
  const preferred = cache.defaultModel && all.find((r) => r.providerId === cache.defaultModel.providerId && r.id === cache.defaultModel.id);
  if (skip === 0) return preferred || all[0];
  // For a second voice, prefer a model from a different connection.
  const first = preferred || all[0];
  return all.find((r) => r.providerId !== first.providerId) || all.find((r) => r.id !== first.id) || first;
}

// A button that opens a searchable list of every model.
export function modelPicker({ value, onChange, small = false }) {
  let current = value;
  const name = h('span', { class: 'name' });
  const prov = h('span', { class: 'prov' });
  const button = h('button', { class: `btn picker-btn ${small ? 'small' : ''}`, type: 'button', title: 'Choose a model', onclick: () => open() }, name, prov);
  const root = h('span', { class: 'picker' }, button);

  const paint = () => {
    const d = describe(current);
    name.textContent = d.name;
    prov.textContent = d.provider ? `· ${d.provider}` : '';
  };
  paint();

  function open() {
    document.querySelector('.popover')?.remove();
    const search = h('input', { type: 'search', placeholder: 'Search models…', autocomplete: 'off', spellcheck: 'false' });
    const list = h('div', { class: 'list' });
    const pop = h('div', { class: 'popover' }, h('div', { class: 'search' }, search), list);
    let options = [];
    let focus = -1;

    const close = () => {
      pop.remove();
      document.removeEventListener('mousedown', outside, true);
      window.removeEventListener('resize', close);
    };
    const outside = (e) => !pop.contains(e.target) && e.target !== button && !button.contains(e.target) && close();
    const choose = (ref) => {
      current = ref;
      paint();
      close();
      onChange?.(ref);
    };
    const setFocus = (i) => {
      options[focus]?.el.classList.remove('focus');
      focus = Math.max(0, Math.min(i, options.length - 1));
      options[focus]?.el.classList.add('focus');
      options[focus]?.el.scrollIntoView({ block: 'nearest' });
    };

    const render = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren();
      options = [];
      focus = -1;
      const groups = cache?.groups || [];
      if (!groups.length) {
        list.append(h('div', { class: 'none' }, 'No models yet. Add a connection first: ', h('a', { href: '#/settings', onclick: close }, 'open Connections'), '.'));
        return;
      }
      const add = (ref, ...content) => {
        const selected = current?.providerId === ref.providerId && current?.id === ref.id;
        const el = h('button', { class: `opt ${selected ? 'sel' : ''}`, type: 'button', onclick: () => choose(ref) }, content);
        options.push({ el, ref });
        list.append(el);
      };
      for (const group of groups) {
        const matches = group.models.filter((m) => !q || m.id.toLowerCase().includes(q) || (m.label || '').toLowerCase().includes(q) || group.provider.name.toLowerCase().includes(q));
        if (!matches.length && !(group.error && !q)) continue;
        list.append(h('div', { class: 'group' }, group.provider.name));
        if (group.error) list.append(h('div', { class: 'err' }, group.error));
        for (const m of matches) add(toRef(group, m), h('span', { class: 'nm' }, m.label || m.id), m.label && m.label !== m.id ? h('span', { class: 'id' }, m.id) : null);
      }
      // Nothing listed matches: a model id can still be used exactly as typed
      // (for a private or brand-new model the service does not list).
      const typed = search.value.trim();
      if (!options.length && typed && /^[\w.:\/@-]+$/.test(typed)) {
        list.append(h('div', { class: 'group' }, `Not in any list. Use “${typed}” with…`));
        for (const group of groups) add({ providerId: group.provider.id, id: typed, label: typed }, h('span', { class: 'nm' }, group.provider.name));
        return;
      }
      if (!options.length) list.append(h('div', { class: 'none' }, 'No model matches that.'));
      else if (q) setFocus(0);
    };

    search.addEventListener('input', render);
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setFocus(focus + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setFocus(focus - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (options[focus]) choose(options[focus].ref); }
      else if (e.key === 'Escape') close();
    });

    document.body.append(pop);
    render();
    place(pop, button);
    search.focus();
    setTimeout(() => document.addEventListener('mousedown', outside, true));
    window.addEventListener('resize', close);
    // The list may have been fetched a while ago; freshen it quietly.
    loadModels().then(() => pop.isConnected && !search.value && render());
  }

  root.set = (ref) => {
    current = ref;
    paint();
  };
  root.get = () => current;
  return root;
}
