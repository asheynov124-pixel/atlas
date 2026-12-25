// A project: one coordinator chat, standing instructions, shared memory, a
// library, and threads that run beside each other and report back.
import { get, post, patch, del } from './api.js';
import { h, fill, fail, toast, confirmBox, dialog, promptBox, openMenu, when, icon, showHidden } from './util.js';
import { loadModels, hasClaude, hasConnections } from './models.js';

const COLUMNS = [
  ['finished', 'Finished', 'Nothing has finished yet.'],
  ['running', 'Still running', 'Nothing is running.'],
  ['waiting', 'Waiting on you', 'Nothing is waiting on you.'],
];

const STATUS_LABEL = { finished: 'Finished', running: 'Still running', waiting: 'Waiting on you' };

export async function projectsView(app, id) {
  if (!id) return emptyProjects();
  if (id === 'new') return newProject(app);
  return openProject(app, id);
}

function emptyProjects() {
  return {
    el: h(
      'div',
      { class: 'view' },
      h(
        'div',
        { class: 'empty' },
        h(
          'div',
          { class: 'empty-inner' },
          h('h1', null, 'Projects'),
          h('p', null, 'A project is one coordinator conversation, standing instructions, a memory every thread shares, and a library of files. Threads run beside each other and report back.'),
          h('a', { class: 'btn primary', href: '#/projects/new' }, 'New project'),
        ),
      ),
    ),
  };
}

async function newProject(app) {
  await loadModels().catch(fail);
  const el = h('div', { class: 'view' });
  if (!hasClaude()) {
    el.append(
      h(
        'div',
        { class: 'empty' },
        h(
          'div',
          { class: 'empty-inner' },
          h('h1', null, hasConnections() ? 'Add Claude to start a project' : 'Plug in Claude'),
          h('p', null, 'The coordinator is Claude Opus 5.5. Add a Claude connection, then come back.'),
          h('a', { class: 'btn primary', href: '#/settings' }, 'Open Connections'),
        ),
      ),
    );
    return { el };
  }
  const title = h('input', { type: 'text', maxlength: '120', placeholder: 'Hearing prep', 'aria-label': 'Project name' });
  const instructions = h('textarea', { rows: 6, placeholder: 'What every thread in this project should follow.', 'aria-label': 'Standing instructions' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Create project');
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
            const name = title.value.trim();
            if (!name) {
              error.textContent = 'Give the project a name.';
              title.focus();
              return;
            }
            button.disabled = true;
            error.textContent = '';
            try {
              const { project } = await post('/api/projects', { title: name, instructions: instructions.value });
              await app.refreshList();
              app.navigate(`#/projects/${project.id}`);
            } catch (err) {
              error.textContent = err.message;
              button.disabled = false;
            }
          },
        },
        h('h1', null, 'New project'),
        h('p', { class: 'lede' }, 'The coordinator is a Claude conversation on this computer. Threads you start from it share these instructions and a memory, and they report back.'),
        h('label', { class: 'field' }, h('span', null, 'Name'), title),
        h('label', { class: 'field' }, h('span', null, 'Standing instructions'), instructions, h('small', null, 'Every thread reads these. You can change them later.')),
        h('div', { class: 'row' }, button, h('a', { class: 'btn', href: '#/projects' }, 'Cancel')),
        error,
      ),
    ),
  );
  setTimeout(() => title.focus());
  return { el };
}

async function openProject(app, id) {
  const el = h('div', { class: 'view' });
  let data;
  try {
    data = await get(`/api/projects/${id}`);
  } catch (err) {
    el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That project is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/projects' }, 'Back to projects'))));
    return { el };
  }

  const title = h('h2', null, data.project.title || 'Project');
  const overviewEl = h('div', { class: 'overview' });
  const memory = h('textarea', { rows: 8, 'aria-label': 'Project memory' });
  const newerMemory = h('div', { hidden: true });
  const instructions = h('textarea', { rows: 5, 'aria-label': 'Standing instructions' });
  const libraryEl = h('div', { class: 'library' });
  const workersEl = h('div', { class: 'library' });
  const coordChip = h('span');
  let memoryDirty = false;
  // The memory the box started from. A save says which one, so it cannot
  // replace a newer memory the box has not shown.
  let memoryRevision = data.project.memoryRevision;
  let instructionsDirty = false;
  let gone = false;
  const openLibrary = new Map();
  memory.addEventListener('input', () => (memoryDirty = true));
  instructions.addEventListener('input', () => (instructionsDirty = true));

  const refresh = async () => {
    try {
      data = await get(`/api/projects/${id}`);
    } catch (err) {
      if (!gone) fail(err);
      return;
    }
    if (gone) return;
    title.textContent = data.project.title || 'Project';
    fill(coordChip, data.coordinatorBusy ? h('span', { class: 'chip warn' }, 'Working') : null);
    if (!instructionsDirty && document.activeElement !== instructions) instructions.value = data.project.instructions || '';
    if (!memoryDirty && document.activeElement !== memory) {
      memory.value = data.project.memory || '';
      memoryRevision = data.project.memoryRevision;
    }
    if (!overviewEl.contains(document.activeElement)) paintOverview();
    paintLibrary();
    paintWorkers();
  };

  const saveFields = async (fields, which) => {
    try {
      data = await patch(`/api/projects/${id}`, fields);
      if (which === 'memory') {
        memoryDirty = false;
        memoryRevision = data.project.memoryRevision;
        newerMemory.hidden = true;
      }
      if (which === 'instructions') instructionsDirty = false;
      toast('Saved');
      paintOverview();
      app.refreshList();
    } catch (err) {
      if (which === 'memory' && err.status === 409) await showNewerMemory();
      else fail(err);
    }
  };

  // What the owner typed stays in the box. The newer memory is shown under it,
  // and only then does the next save count as replacing that one.
  async function showNewerMemory() {
    memoryDirty = true;
    await refresh();
    if (gone || data.project.memoryRevision === memoryRevision) return;
    memoryRevision = data.project.memoryRevision;
    fill(
      newerMemory,
      h('p', { class: 'form-error', role: 'alert' }, 'Not saved. The memory changed while you were editing. The newer version is below. Add what you need from it to yours, then save again.'),
      h('pre', { class: 'file-body' }, data.project.memory || '(empty)'),
    );
    newerMemory.hidden = false;
  }

  function paintOverview() {
    fill(
      overviewEl,
      COLUMNS.map(([key, label, empty]) => {
        const items = data.overview[key] || [];
        return h(
          'section',
          null,
          h('h3', null, label, h('span', { class: 'count' }, String(items.length))),
          items.length
            ? items.map((thread) => threadRow(thread))
            : h('p', { class: 'empty-line' }, empty),
        );
      }),
    );
  }

  function threadRow(thread) {
    const status = h(
      'select',
      {
        class: 'btn small',
        'aria-label': `Status of ${thread.title}`,
        value: thread.status,
        onchange: async () => {
          let waitingOn = '';
          if (status.value === 'waiting') {
            const answer = await promptBox('Waiting on you', 'What needs a decision?', thread.waitingOn || '', 'Save');
            if (!answer) {
              status.value = thread.status;
              return;
            }
            waitingOn = answer;
          }
          try {
            data = await patch(`/api/projects/${id}/threads/${thread.id}`, { status: status.value, waitingOn });
            paintOverview();
          } catch (err) {
            fail(err);
            status.value = thread.status;
          }
        },
      },
      Object.entries(STATUS_LABEL).map(([value, label]) => h('option', { value }, label)),
    );
    status.value = thread.status;
    return h(
      'div',
      { class: 'thread-row' },
      h(
        'div',
        { class: 'row spread' },
        h('a', { href: `#/chat/${thread.id}` }, thread.busy ? h('span', { class: 'dot', title: 'Working' }) : null, thread.title),
        status,
      ),
      thread.summary ? h('p', { class: 'muted' }, thread.summary) : null,
      thread.waitingOn ? h('p', { class: 'waiting-on' }, showHidden(thread.waitingOn)) : null,
    );
  }

  function paintLibrary() {
    const files = data.project.library || [];
    for (const fileId of openLibrary.keys()) {
      if (!files.some((file) => file.id === fileId)) openLibrary.delete(fileId);
    }
    fill(
      libraryEl,
      files.length
        ? files.map((file) => {
            const shown = openLibrary.get(file.id);
            const body = h('pre', { class: 'file-body', hidden: shown === undefined }, shown === undefined ? '' : shown);
            return h(
              'div',
              { class: 'library-item' },
              h(
                'div',
                { class: 'row spread' },
                h(
                  'button',
                  {
                    class: 'btn ghost small',
                    type: 'button',
                    onclick: async () => {
                      if (!body.hidden) {
                        openLibrary.delete(file.id);
                        body.hidden = true;
                        return;
                      }
                      if (!openLibrary.has(file.id)) {
                        try {
                          const found = await get(`/api/projects/${id}/library/${file.id}`);
                          openLibrary.set(file.id, found.text);
                          body.textContent = found.text;
                        } catch (err) {
                          fail(err);
                          return;
                        }
                      }
                      body.hidden = false;
                    },
                  },
                  file.name,
                ),
                h('span', { class: `chip ${file.kind === 'artifact' ? 'accent' : ''}` }, file.kind === 'artifact' ? 'Artifact' : 'File'),
                h('span', { class: 'muted' }, when(file.addedAt)),
                h(
                  'button',
                  {
                    class: 'btn ghost small danger',
                    type: 'button',
                    onclick: async () => {
                      if (!(await confirmBox(`Remove ${file.name}?`, 'It is deleted from this computer.', 'Remove', true))) return;
                      try {
                        await del(`/api/projects/${id}/library/${file.id}`);
                        await refresh();
                      } catch (err) {
                        fail(err);
                      }
                    },
                  },
                  'Remove',
                ),
              ),
              body,
            );
          })
        : h('p', { class: 'empty-line' }, 'No files yet. Add one, or let a thread save what it produces.'),
    );
  }

  async function paintWorkers() {
    let rows = [];
    try {
      const found = await get(`/api/projects/${id}/dispatches`);
      rows = found.dispatches || [];
    } catch (err) {
      if (!gone) fail(err);
      return;
    }
    if (gone) return;
    fill(
      workersEl,
      rows.length
        ? rows.map((row) =>
            h(
              'div',
              { class: 'library-item' },
              h(
                'div',
                { class: 'row spread' },
                h('strong', null, row.product),
                h('span', { class: row.ran ? 'chip ok' : 'chip bad' }, row.ran ? 'Ran' : 'Did not run'),
                h('span', { class: 'muted' }, [row.model, row.status].filter(Boolean).join(' · ')),
              ),
              row.task ? h('p', { class: 'muted' }, row.task) : null,
            ),
          )
        : h('p', { class: 'empty-line' }, 'None yet. The coordinator starts Claude Code, Codex, or Muse Wonder from a thread, and the one that ran is listed here.'),
    );
  }

  const fileName = h('input', { type: 'text', placeholder: 'notes.md', 'aria-label': 'File name' });
  const fileText = h('textarea', { rows: 4, placeholder: 'Paste the text of the file.', 'aria-label': 'File text' });
  const fileKind = h('select', { 'aria-label': 'File or artifact' }, h('option', { value: 'file' }, 'File'), h('option', { value: 'artifact' }, 'Artifact'));
  const upload = h('input', { type: 'file', accept: '.txt,.md,.json,.csv,.text,text/plain', 'aria-label': 'Upload a text file' });
  upload.addEventListener('change', () => {
    const file = upload.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      fileText.value = String(reader.result || '');
      if (!fileName.value.trim()) fileName.value = file.name;
    };
    reader.readAsText(file);
  });

  const menu = h('button', { class: 'btn ghost icon', type: 'button', title: 'More', 'aria-label': 'Project actions', onclick: () => projectMenu(app, menu, id, data) }, icon('more'));

  el.append(
    h(
      'div',
      { class: 'view-head' },
      title,
      h(
        'div',
        { class: 'tools' },
        h('a', { class: 'btn', href: `#/chat/${data.project.coordinatorId}` }, 'Coordinator'),
        coordChip,
        h('button', { class: 'btn primary', type: 'button', onclick: () => startThread(app, id) }, 'New thread'),
        menu,
      ),
    ),
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner wide' },
        h('p', { class: 'lede' }, 'Threads share the instructions and the memory, run at the same time, and report back to the coordinator.'),
        overviewEl,
        h(
          'section',
          { class: 'card' },
          h('h3', null, 'Standing instructions'),
          h('p', null, 'Every thread follows these.'),
          instructions,
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => saveFields({ instructions: instructions.value }, 'instructions') }, 'Save instructions')),
        ),
        h(
          'section',
          { class: 'card' },
          h('h3', null, 'Memory'),
          h('p', null, 'Every thread reads this and can update it. What you save here is what they see next.'),
          memory,
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => saveFields({ memory: memory.value, memoryRevision }, 'memory') }, 'Save memory')),
          newerMemory,
        ),
        h(
          'section',
          { class: 'card' },
          h('h3', null, 'Library'),
          h('p', null, 'Files you add, and files a thread produces.'),
          libraryEl,
          h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'Name'), fileName), h('label', { class: 'field' }, h('span', null, 'Kind'), fileKind)),
          h('label', { class: 'field' }, h('span', null, 'Text'), fileText),
          h('div', { class: 'row' }, h('button', {
            class: 'btn',
            type: 'button',
            onclick: async () => {
              try {
                await post(`/api/projects/${id}/library`, { name: fileName.value.trim() || 'note.txt', text: fileText.value, kind: fileKind.value });
                fileName.value = '';
                fileText.value = '';
                upload.value = '';
                await refresh();
              } catch (err) {
                fail(err);
              }
            },
          }, 'Add to library'), upload),
        ),
        h(
          'section',
          { class: 'card' },
          h('h3', null, 'Workers'),
          h('p', null, 'Claude Code and Codex run on this computer. Muse Wonder is one turn on the Meta Model API. Each line names the one that ran.'),
          workersEl,
        ),
      ),
    ),
  );

  memory.value = data.project.memory || '';
  instructions.value = data.project.instructions || '';
  fill(coordChip, data.coordinatorBusy ? h('span', { class: 'chip warn' }, 'Working') : null);
  paintOverview();
  paintLibrary();
  paintWorkers();

  const timer = setInterval(() => {
    if (!document.hidden) refresh();
  }, 3000);
  return { el, destroy: () => { gone = true; clearInterval(timer); } };
}

async function startThread(app, projectId) {
  const title = h('input', { type: 'text', maxlength: '120', placeholder: 'Hearing prep', 'aria-label': 'Thread title' });
  const brief = h('textarea', { rows: 4, placeholder: 'What this thread should do.', 'aria-label': 'Brief' });
  const result = await dialog({
    title: 'New thread',
    body: h(
      'div',
      null,
      h('p', null, 'It runs beside the other threads, reads the project memory, and reports back to the coordinator.'),
      h('label', { class: 'field' }, h('span', null, 'Title'), title),
      h('label', { class: 'field' }, h('span', null, 'Brief'), brief, h('small', null, 'Leave the brief empty to open the thread and type the first message yourself.')),
    ),
    actions: [
      { label: 'Cancel', value: null },
      { label: 'Start', value: () => ({ title: title.value.trim(), brief: brief.value.trim() }), class: 'primary' },
    ],
  });
  if (!result) return;
  try {
    const { thread } = await post(`/api/projects/${projectId}/threads`, result);
    await app.refreshList();
    app.navigate(`#/chat/${thread.id}`);
  } catch (err) {
    fail(err);
  }
}

function projectMenu(app, anchor, id, data) {
  openMenu(anchor, [
    {
      label: 'Rename',
      run: async () => {
        const name = await promptBox('Rename project', '', data.project.title);
        if (!name) return;
        try {
          await patch(`/api/projects/${id}`, { title: name });
          await app.refreshList();
          app.navigate(`#/projects/${id}`, true);
        } catch (err) {
          fail(err);
        }
      },
    },
    {
      label: 'Delete project',
      danger: true,
      run: async () => {
        if (!(await confirmBox('Delete this project?', 'The coordinator, its threads, and the library are removed from this computer.', 'Delete', true))) return;
        try {
          await del(`/api/projects/${id}`);
          await app.refreshList();
          app.navigate('#/projects');
        } catch (err) {
          fail(err);
        }
      },
    },
  ]);
}
