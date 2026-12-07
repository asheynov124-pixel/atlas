// Side by side, round table, and co-write, started from inside a thread.
// The home conversation stays Claude. The model chosen here is the other voice.
import { post } from './api.js';
import { h, dialog, openMenu, fail } from './util.js';
import { loadModels, modelPicker, homeModel, workerDefault } from './models.js';

const OPEN = {
  a: { name: 'Claude', role: 'Give your honest analysis of the question. Where you disagree with the other participant, say so and explain why.' },
  b: { name: 'Second voice', role: 'Give your honest analysis of the question, looking for what the other participant has missed or got wrong. Where you agree, say so briefly and then add something new.' },
};

export function workerMenuButton(app) {
  const button = h('button', {
    class: 'btn ghost small',
    type: 'button',
    title: 'Ask another model beside Claude',
    dataset: { action: 'workers' },
  }, 'Ask another model');
  button.addEventListener('click', () => {
    openMenu(button, [
      { label: 'Side by side', run: () => askWorker(app, 'compare') },
      { label: 'Round table', run: () => askWorker(app, 'debate') },
      { label: 'Co-write', run: () => startCowrite(app) },
    ]);
  });
  return button;
}

async function askWorker(app, kind) {
  await loadModels().catch(fail);
  // Claude's seat is the home voice, never whatever model this thread last saved.
  const claude = homeModel();
  if (!claude) {
    fail(new Error('Add a Claude connection to start. This conversation is Claude Opus 5.5.'));
    return;
  }
  const picker = modelPicker({ value: workerDefault() });
  const ok = await dialog({
    title: kind === 'compare' ? 'Side by side' : 'Round table',
    body: h(
      'div',
      null,
      h('p', null, kind === 'compare'
        ? 'Claude answers in one column. Choose the other model.'
        : 'Claude speaks first. Choose the model that answers.'),
      h('label', { class: 'field' }, h('span', null, 'Other model'), picker),
    ),
    actions: [{ label: 'Cancel', value: false }, { label: 'Start', value: true, class: 'primary' }],
  });
  if (!ok) return;
  const worker = picker.get();
  if (!worker) {
    fail(new Error('Choose a model for the other voice.'));
    return;
  }
  const settings = kind === 'compare'
    ? { lanes: { a: { model: claude }, b: { model: worker } } }
    : {
        preset: 'open',
        rounds: 2,
        speakers: {
          a: { ...OPEN.a, model: claude },
          b: { ...OPEN.b, model: worker },
        },
      };
  try {
    const { conversation } = await post('/api/conversations', { kind, settings });
    app.refreshList();
    app.navigate(`#/duet/${conversation.id}`);
  } catch (err) {
    fail(err);
  }
}

async function startCowrite(app) {
  try {
    const { conversation } = await post('/api/conversations', { kind: 'cowrite', settings: { voice: 'claude' } });
    app.refreshList();
    app.navigate(`#/duet/${conversation.id}`);
  } catch (err) {
    fail(err);
  }
}
