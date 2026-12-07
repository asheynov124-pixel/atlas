// The list of models across every connection, and the picker that chooses one.
import { get } from './api.js';
import { h, place, isCoarse, icon } from './util.js';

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

// Every model on every connection, as references.
export function allModels() {
  return cache ? cache.groups.flatMap((g) => g.models.map((m) => ({ ...toRef(g, m), provider: g.provider.name }))) : [];
}

// The model a kind of work starts with: the owner's choice for that kind
// if it still exists, else their overall default, else the first one listed.
// `skip` asks for a second, different voice.
export function defaultModel(skip = 0, kind = '') {
  if (!cache) return null;
  const all = cache.groups.flatMap((g) => g.models.map((m) => toRef(g, m)));
  if (!all.length) return null;
  const same = (a, b) => a && b && a.providerId === b.providerId && a.id === b.id;
  const forKind = cache.defaults?.[kind]?.model;
  // A model typed in by hand is not in any list but is still a valid choice.
  const chosen = forKind && cache.groups.some((g) => g.provider.id === forKind.providerId) ? all.find((r) => same(r, forKind)) || forKind : null;
  const preferred = chosen || (cache.defaultModel && all.find((r) => same(r, cache.defaultModel)));
  if (skip === 0) return preferred || all[0];
  // For a second voice, prefer a model from a different connection.
  const first = preferred || all[0];
  return all.find((r) => r.providerId !== first.providerId) || all.find((r) => r.id !== first.id) || first;
}

// The model the owner picked for one kind of work, or null if they left it open.
export function kindModel(kind) {
  const ref = cache?.defaults?.[kind]?.model;
  return ref && cache.groups.some((g) => g.provider.id === ref.providerId) ? ref : null;
}

export function defaultEffort(kind) {
  return cache?.defaults?.[kind]?.effort || null;
}

export const EFFORT_NAMES = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };

// A button that opens a searchable list of every model.
export function modelPicker({ value, onChange, small = false, emptyLabel = '' }) {
  let current = value;
  const name = h('span', { class: 'name' });
  const prov = h('span', { class: 'prov' });
  const button = h('button', { class: `btn picker-btn ${small ? 'small' : ''}`, type: 'button', title: 'Choose a model', onclick: () => open() }, name, prov);
  const root = h('span', { class: 'picker' }, button);

  const paint = () => {
    const d = describe(current);
    name.textContent = !current && emptyLabel ? emptyLabel : d.name;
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
    // On a phone, focusing would raise the keyboard over the list being chosen from.
    if (!isCoarse) search.focus();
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

// The thinking-level control: a pill holding a plain list of levels. It
// hides itself for a model that has no such setting. `onChange` gets the
// level, or null for "leave it to the model".
export function effortControl({ model, value = null, onChange }) {
  let current = value;
  const select = h('select', { 'aria-label': 'Thinking level', onchange: () => { current = select.value || null; paint(); onChange?.(current); } });
  const root = h('label', { class: 'effort', title: 'How hard the model should think before answering' }, icon('spark'), select);
  let ref = model;
  function paint() {
    const levels = modelInfo(ref)?.effort || [];
    root.hidden = !levels.length;
    const shown = levels.includes(current) ? current : null;
    select.replaceChildren(h('option', { value: '', selected: !shown }, 'Auto'), ...levels.map((l) => h('option', { value: l, selected: shown === l }, EFFORT_NAMES[l] || l)));
    root.dataset.tier = shown || '';
  }
  paint();
  // The level that will actually be used with the model now chosen.
  root.get = () => ((modelInfo(ref)?.effort || []).includes(current) ? current : null);
  root.set = (nextModel, nextValue = current) => {
    ref = nextModel;
    current = nextValue;
    paint();
  };
  return root;
}
