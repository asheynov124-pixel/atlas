// Tasks keep running on this computer after the browser closes. Finished
// replies are files in the project library.
import { get, post } from './api.js';
import { h, fill, fail, toast, showHidden } from './util.js';

const COLUMNS = [
  ['running', 'Still running', 'Nothing is running.'],
  ['waiting', 'Waiting on you', 'Nothing is waiting on you.'],
  ['finished', 'Finished', 'Nothing has finished yet.'],
];

export async function tasksView(app, id) {
  if (id === 'new') return newTask(app);
  return taskList(app);
}

async function newTask(app) {
  const el = h('div', { class: 'view' });
  let projects = [];
  try {
    projects = (await get('/api/projects')).projects || [];
  } catch (err) {
    fail(err);
  }
  if (!projects.length) {
    el.append(
      h(
        'div',
        { class: 'empty' },
        h(
          'div',
          { class: 'empty-inner' },
          h('h1', null, 'Start a project first'),
          h('p', null, 'A task belongs to a project. Its finished reply is saved in that project\'s library.'),
          h('a', { class: 'btn primary', href: '#/projects/new' }, 'New project'),
        ),
      ),
    );
    return { el };
  }
  const project = h(
    'select',
    { 'aria-label': 'Project' },
    projects.map((item) => h('option', { value: item.id }, item.title || 'Untitled project')),
  );
  const title = h('input', { type: 'text', maxlength: '120', placeholder: 'Hearing dates', 'aria-label': 'Task name' });
  const brief = h('textarea', { rows: 5, placeholder: 'What this task should do.', 'aria-label': 'What the task should do' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Start task');
  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'form',
        {
          class: 'page-inner',
          onsubmit: async (e) => {
            e.preventDefault();
            if (!brief.value.trim()) {
              error.textContent = 'Say what the task should do.';
              brief.focus();
              return;
            }
            button.disabled = true;
            error.textContent = '';
            try {
              await post('/api/tasks', { projectId: project.value, title: title.value, brief: brief.value });
              await app.refreshList();
              app.navigate('#/tasks');
            } catch (err) {
              error.textContent = err.message;
              button.disabled = false;
            }
          },
        },
        h('h1', null, 'New task'),
        h('p', { class: 'lede' }, 'It runs on this computer and keeps going if you close the browser. The reply is saved in the project library when it finishes.'),
        h('label', { class: 'field' }, h('span', null, 'Project'), project),
        h('label', { class: 'field' }, h('span', null, 'Name'), title),
        h('label', { class: 'field' }, h('span', null, 'What it should do'), brief),
        h('div', { class: 'row' }, button, h('a', { class: 'btn', href: '#/tasks' }, 'Cancel')),
        error,
      ),
    ),
  );
  setTimeout(() => title.focus());
  return { el };
}

async function taskList(app) {
  const el = h('div', { class: 'view' });
  const board = h('div', { class: 'overview' });
  let tasks = [];
  let gone = false;
  let timer = 0;

  const refresh = async () => {
    try {
      tasks = (await get('/api/tasks')).tasks || [];
    } catch (err) {
      if (!gone) fail(err);
      return;
    }
    if (gone) return;
    paint();
    app.refreshList();
  };

  function paint() {
    const grouped = { running: [], waiting: [], finished: [] };
    for (const task of tasks) {
      if (task.status === 'stopped' || task.status === 'failed') grouped.finished.push(task);
      else (grouped[task.status] || grouped.running).push(task);
    }
    fill(
      board,
      COLUMNS.map(([key, label, empty]) => {
        const items = grouped[key];
        return h(
          'section',
          null,
          h('h3', null, label, h('span', { class: 'count' }, String(items.length))),
          items.length ? items.map((task) => taskRow(task)) : h('p', { class: 'empty-line' }, empty),
        );
      }),
    );
  }

  function taskRow(task) {
    const stopped = task.status === 'stopped';
    const failed = task.status === 'failed';
    const note = failed ? `Failed. ${task.summary || 'The reply failed.'}` : stopped && task.summary ? `Stopped. ${task.summary}` : task.summary;
    return h(
      'div',
      { class: 'thread-row' },
      h(
        'div',
        { class: 'row spread' },
        h(
          'a',
          { href: `#/chat/${task.convId}` },
          task.live ? h('span', { class: 'dot', title: 'Working' }) : null,
          task.title || 'Task',
        ),
        task.live
          ? h(
              'button',
              {
                class: 'btn small',
                type: 'button',
                onclick: async () => {
                  try {
                    await post(`/api/tasks/${task.id}/stop`);
                    toast('Stopping');
                    await refresh();
                    app.refreshList();
                  } catch (err) {
                    fail(err);
                  }
                },
              },
              'Stop',
            )
          : null,
      ),
      task.projectTitle ? h('p', { class: 'muted' }, task.projectTitle) : null,
      note ? h('p', null, note) : null,
      task.waitingOn ? h('p', { class: 'waiting-on' }, showHidden(task.waitingOn)) : null,
      task.fileId
        ? h('p', null, h('a', { href: `#/projects/${task.projectId}` }, task.fileName || 'Library file'))
        : null,
    );
  }

  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner wide' },
        h(
          'div',
          { class: 'row spread' },
          h('h1', null, 'Tasks'),
          h('a', { class: 'btn primary', href: '#/tasks/new' }, 'New task'),
        ),
        h('p', { class: 'lede' }, 'A task keeps running on this computer after you close the browser. A finished reply is saved in the project library. Open it here again, or from your phone on the address this computer already serves.'),
        board,
      ),
    ),
  );
  await refresh();
  timer = setInterval(refresh, 3000);
  return {
    el,
    destroy() {
      gone = true;
      clearInterval(timer);
    },
  };
}
