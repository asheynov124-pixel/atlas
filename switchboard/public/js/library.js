// Saved prompts (text dropped into the message box) and personas (a standing
// role given to a model for a whole conversation, or to a round-table speaker).
import { get } from './api.js';
import { h, openMenu, icon } from './util.js';

let cache = null;

export async function loadLibrary({ refresh = false } = {}) {
  if (!cache || refresh) cache = (await get('/api/library')).entries;
  return cache;
}

export function forgetLibrary() {
  cache = null;
}

const of = (kind) => (cache || []).filter((x) => x.kind === kind);
export const savedPrompts = () => of('prompt');
export const savedPersonas = () => of('persona');

// A button for the message box: pick a saved prompt and it is placed in the
// box, ready to be finished and sent.
export function promptsButton(getBox) {
  const button = h('button', { class: 'btn ghost tool-btn', type: 'button', title: 'Insert one of your saved prompts', 'aria-label': 'Prompts' }, icon('prompt'), h('span', { class: 'sr' }, 'Prompts'));
  button.addEventListener('click', () => {
    const prompts = savedPrompts();
    openMenu(button, [
      ...prompts.map((p) => ({
        label: p.name,
        run: () => {
          const box = getBox();
          const current = box.area.value;
          box.setText(current.trim() ? `${current.replace(/\s+$/, '')}\n\n${p.text}` : p.text);
        },
      })),
      { label: prompts.length ? 'Manage saved prompts…' : 'Save your first prompt…', run: () => { location.hash = '#/settings/library'; } },
    ]);
  });
  return button;
}

// A drop-down of saved personas. Returns null when there are none, so
// screens stay uncluttered until the feature is used.
export function personaSelect({ onChange, emptyLabel = 'No persona', title = 'Give the model a saved role for this conversation' }) {
  const personas = savedPersonas();
  if (!personas.length) return null;
  const select = h('select', { class: 'btn small', title }, h('option', { value: '' }, emptyLabel), personas.map((p) => h('option', { value: p.id }, p.name)));
  select.addEventListener('change', () => onChange(personas.find((p) => p.id === select.value) || null, select));
  return select;
}


