// One bot, one job, on this computer. Memory and rules belong to the bot.
// Name, timezone, and standing preferences are shared. A routine is a
// scheduled task on the same clock as the morning check.
import { get, post, patch, del } from './api.js';
import { h, fill, fail, toast, confirmBox, when } from './util.js';

const PHONE =
  'This bot runs on this computer. From your phone, open it at the Tailscale address the installer already prints. Run ./scripts/tunnel-mac.sh on the Mac if you need that address again.';

export async function botsView(app, id) {
  if (id === 'new') return newBot(app);
  if (id) return botDetail(app, id);
  return botList(app);
}

async function load() {
  return get('/api/bots');
}

function aboutCard(app, about) {
  const name = h('input', { type: 'text', maxlength: '80', value: about.name || '', placeholder: 'Adelin', 'aria-label': 'Your name' });
  const zone = h('input', { type: 'text', value: about.timezone || '', placeholder: 'America/New_York', spellcheck: 'false', 'aria-label': 'Timezone' });
  const preferences = h('textarea', { rows: 3, maxlength: '400', 'aria-label': 'Standing preferences' }, about.preferences || '');
  const error = h('p', { class: 'form-error', role: 'alert' });
  return h(
    'div',
    { class: 'card' },
    h('h3', null, 'About you'),
    h('p', null, 'Shared by every bot. Name, timezone, and a few standing preferences. Each bot still keeps its own rules and its own work log.'),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'Name'), name), h('label', { class: 'field' }, h('span', null, 'Timezone'), zone, h('small', null, 'The same timezone as the morning check. Blank uses this computer’s timezone.'))),
    h('label', { class: 'field' }, h('span', null, 'Standing preferences'), preferences),
    h(
      'button',
      {
        class: 'btn primary',
        type: 'button',
        onclick: async () => {
          error.textContent = '';
          try {
            const saved = await patch('/api/settings', {
              about: { name: name.value, preferences: preferences.value },
              timezone: zone.value.trim(),
            });
            app.me.settings = saved;
            if (zone.value.trim() && saved.timezone !== zone.value.trim()) {
              error.textContent = 'That timezone was not recognized. Use one like America/New_York.';
              return;
            }
            toast('Saved.');
          } catch (err) {
            error.textContent = err.message;
          }
        },
      },
      'Save about you',
    ),
    error,
  );
}

async function botList(app) {
  const el = h('div', { class: 'view' });
  let data = { bots: [], about: {} };
  try {
    data = await load();
  } catch (err) {
    fail(err);
  }
  const list = h('div');
  const paint = () => {
    fill(
      list,
      data.bots.length
        ? data.bots.map((bot) =>
            h(
              'div',
              { class: 'thread-row' },
              h(
                'a',
                { href: `#/bots/${bot.id}` },
                bot.live ? h('span', { class: 'dot', title: 'Working' }) : null,
                bot.name,
              ),
              h('p', null, bot.job),
            ),
          )
        : h('p', { class: 'empty-line' }, 'No bots yet.'),
    );
  };
  paint();
  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner' },
        h('h1', null, 'Bots'),
        h('p', { class: 'lede' }, 'Each bot has one job, its own rules, and a dated work log. A routine repeats on the morning check’s clock. A send, a payment, or a delete still waits for your yes. Keys stay in Connections.'),
        aboutCard(app, data.about || {}),
        h('div', { class: 'card' }, h('h3', null, 'On this computer'), list, h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#/bots/new' }, 'New bot'))),
        h('p', { class: 'hint' }, PHONE),
      ),
    ),
  );
  return { el };
}

async function newBot(app) {
  const el = h('div', { class: 'view' });
  const name = h('input', { type: 'text', maxlength: '80', placeholder: 'Hearing clerk', 'aria-label': 'Bot name' });
  const job = h('textarea', { rows: 3, maxlength: '280', placeholder: 'One job, in a sentence or two.', 'aria-label': 'One job' });
  const rules = h('textarea', { rows: 5, maxlength: '4000', placeholder: 'Rules for this bot only.', 'aria-label': 'Rules' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Create bot');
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
            if (!name.value.trim() || !job.value.trim()) {
              error.textContent = 'A bot needs a name and one job.';
              (name.value.trim() ? job : name).focus();
              return;
            }
            button.disabled = true;
            error.textContent = '';
            try {
              const { bot } = await post('/api/bots', { name: name.value, job: job.value, rules: rules.value });
              await app.refreshList();
              app.navigate(`#/bots/${bot.id}`);
            } catch (err) {
              error.textContent = err.message;
              button.disabled = false;
            }
          },
        },
        h('h1', null, 'New bot'),
        h('p', { class: 'lede' }, 'It stays on this computer, with its own memory and rules. It does not see your API keys.'),
        h('label', { class: 'field' }, h('span', null, 'Name'), name),
        h('label', { class: 'field' }, h('span', null, 'One job'), job),
        h('label', { class: 'field' }, h('span', null, 'Rules'), rules),
        h('div', { class: 'row' }, button, h('a', { class: 'btn', href: '#/bots' }, 'Cancel')),
        error,
      ),
    ),
  );
  setTimeout(() => name.focus());
  return { el };
}

async function botDetail(app, id) {
  const el = h('div', { class: 'view' });
  let bot;
  let about = {};
  try {
    const data = await get(`/api/bots/${id}`);
    bot = data.bot;
    about = data.about || {};
  } catch (err) {
    el.append(h('div', { class: 'empty' }, h('div', { class: 'empty-inner' }, h('h1', null, 'That bot is gone'), h('p', null, err.message), h('a', { class: 'btn', href: '#/bots' }, 'All bots'))));
    return { el };
  }

  const name = h('input', { type: 'text', maxlength: '80', value: bot.name, 'aria-label': 'Bot name' });
  const job = h('textarea', { rows: 3, maxlength: '280', 'aria-label': 'One job' }, bot.job);
  const rules = h('textarea', { rows: 5, maxlength: '4000', 'aria-label': 'Rules' }, bot.rules);
  const error = h('p', { class: 'form-error', role: 'alert' });
  const logBox = h('div');
  const routineBox = h('div');

  function paintLog() {
    fill(
      logBox,
      bot.log.length
        ? [...bot.log].reverse().map((line) =>
            h(
              'div',
              { class: 'thread-row' },
              h('p', null, line.text),
              h(
                'div',
                { class: 'row' },
                h('span', { class: 'hint' }, when(line.at)),
                h(
                  'button',
                  {
                    class: 'btn small',
                    type: 'button',
                    onclick: async () => {
                      try {
                        bot = (await del(`/api/bots/${bot.id}/log/${line.id}`)).bot;
                        paintLog();
                      } catch (err) {
                        fail(err);
                      }
                    },
                  },
                  'Remove',
                ),
              ),
            ),
          )
        : h('p', { class: 'empty-line' }, 'Nothing in the log yet. A routine writes a line when it has something to record.'),
    );
  }

  function paintRoutines() {
    fill(
      routineBox,
      bot.routines.length
        ? bot.routines.map((routine) =>
            h(
              'div',
              { class: 'thread-row' },
              h('p', null, h('b', null, routine.title), routine.enabled ? '' : ' · off'),
              h('p', null, routine.instruction),
              h(
                'p',
                { class: 'hint' },
                `Morning ${routine.morningHour}:00, then every ${routine.everyHours} hours. ${routine.nextRunAt ? `Next ${when(routine.nextRunAt)}.` : ''} ${!routine.lastRunAt ? 'Has not run yet.' : routine.lastError ? `Last tried ${when(routine.lastRunAt)}, and it did not run.` : `Last ran ${when(routine.lastRunAt)}.`}`,
              ),
              routine.lastError ? h('p', { class: 'form-error' }, routine.lastError) : null,
              h(
                'div',
                { class: 'row' },
                h(
                  'button',
                  {
                    class: 'btn small',
                    type: 'button',
                    onclick: async () => {
                      try {
                        bot = (await patch(`/api/bots/${bot.id}/routines/${routine.id}`, { enabled: !routine.enabled })).bot;
                        paintRoutines();
                        app.refreshList();
                      } catch (err) {
                        fail(err);
                      }
                    },
                  },
                  routine.enabled ? 'Pause' : 'Resume',
                ),
                h(
                  'button',
                  {
                    class: 'btn small',
                    type: 'button',
                    onclick: async () => {
                      try {
                        bot = (await del(`/api/bots/${bot.id}/routines/${routine.id}`)).bot;
                        paintRoutines();
                      } catch (err) {
                        fail(err);
                      }
                    },
                  },
                  'Remove',
                ),
              ),
            ),
          )
        : h('p', { class: 'empty-line' }, 'No routines yet. A routine is a scheduled task. It runs on the morning check’s clock.'),
    );
  }

  paintLog();
  paintRoutines();

  const note = h('input', { type: 'text', maxlength: '400', placeholder: 'A line for this bot’s log', 'aria-label': 'Log line' });
  const routineTitle = h('input', { type: 'text', maxlength: '80', placeholder: 'Morning pass', 'aria-label': 'Routine name' });
  const routineJob = h('textarea', { rows: 3, maxlength: '2000', placeholder: 'What to do each time this runs.', 'aria-label': 'What the routine does' });
  const morning = h('input', { type: 'number', min: '5', max: '10', step: '1', value: String(app.me.settings.schedule?.morningHour ?? 8), 'aria-label': 'Morning hour' });
  const every = h('input', { type: 'number', min: '3', max: '12', step: '1', value: String(app.me.settings.schedule?.everyHours ?? 4), 'aria-label': 'Hours between runs' });
  const routineError = h('p', { class: 'form-error', role: 'alert' });
  const who = [about.name, about.timezone || 'this computer’s timezone', about.preferences].filter(Boolean).join(' · ') || 'Name, timezone, and preferences are not set yet.';

  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner' },
        h('h1', null, bot.name),
        h('p', { class: 'lede' }, bot.job),
        h(
          'div',
          { class: 'row' },
          h('a', { class: 'btn primary', href: `#/chat/${bot.conversationId}` }, 'Open this bot'),
          h(
            'button',
            {
              class: 'btn',
              type: 'button',
              onclick: async () => {
                if (!(await confirmBox('Delete this bot?', 'Its thread, rules, and work log are removed from this computer.', 'Delete', true))) return;
                try {
                  await del(`/api/bots/${bot.id}`);
                  await app.refreshList();
                  app.navigate('#/bots');
                } catch (err) {
                  fail(err);
                }
              },
            },
            'Delete bot',
          ),
        ),
        h('p', { class: 'hint' }, PHONE),
        h('div', { class: 'card' }, h('h3', null, 'About you'), h('p', null, who), h('a', { href: '#/bots' }, 'Edit the shared about-you')),
        h(
          'form',
          {
            class: 'card',
            onsubmit: async (e) => {
              e.preventDefault();
              error.textContent = '';
              try {
                bot = (await patch(`/api/bots/${bot.id}`, { name: name.value, job: job.value, rules: rules.value })).bot;
                el.querySelector('h1').textContent = bot.name;
                await app.refreshList();
                toast('Saved.');
              } catch (err) {
                error.textContent = err.message;
              }
            },
          },
          h('h3', null, 'This bot'),
          h('p', null, 'One job. These rules are not shared with the others.'),
          h('label', { class: 'field' }, h('span', null, 'Name'), name),
          h('label', { class: 'field' }, h('span', null, 'One job'), job),
          h('label', { class: 'field' }, h('span', null, 'Rules'), rules),
          h('button', { class: 'btn primary', type: 'submit' }, 'Save bot'),
          error,
        ),
        h(
          'div',
          { class: 'card' },
          h('h3', null, 'Work log'),
          h('p', null, 'Dated notes for this bot only. A routine adds a line when it records one. You can add one too.'),
          logBox,
          h(
            'form',
            {
              class: 'row',
              onsubmit: async (e) => {
                e.preventDefault();
                if (!note.value.trim()) return;
                try {
                  bot = (await post(`/api/bots/${bot.id}/log`, { text: note.value })).bot;
                  note.value = '';
                  paintLog();
                } catch (err) {
                  fail(err);
                }
              },
            },
            note,
            h('button', { class: 'btn', type: 'submit' }, 'Add'),
          ),
        ),
        h(
          'div',
          { class: 'card' },
          h('h3', null, 'Routines'),
          h('p', null, 'A routine is a scheduled task from the morning check. It runs at the morning hour, then again every few hours, and it does not poll in between. The gap is at least three hours.'),
          routineBox,
          h(
            'form',
            {
              onsubmit: async (e) => {
                e.preventDefault();
                routineError.textContent = '';
                if (!routineTitle.value.trim() || !routineJob.value.trim()) {
                  routineError.textContent = 'Name the routine and say what it should do.';
                  return;
                }
                try {
                  bot = (
                    await post(`/api/bots/${bot.id}/routines`, {
                      title: routineTitle.value,
                      instruction: routineJob.value,
                      morningHour: Number(morning.value),
                      everyHours: Number(every.value),
                    })
                  ).bot;
                  routineTitle.value = '';
                  routineJob.value = '';
                  paintRoutines();
                } catch (err) {
                  routineError.textContent = err.message;
                }
              },
            },
            h('label', { class: 'field' }, h('span', null, 'Name'), routineTitle),
            h('label', { class: 'field' }, h('span', null, 'What it does each time'), routineJob),
            h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'Morning hour (5–10)'), morning), h('label', { class: 'field' }, h('span', null, 'Hours between runs (at least 3)'), every)),
            h('button', { class: 'btn', type: 'submit' }, 'Add routine'),
            routineError,
          ),
        ),
      ),
    ),
  );
  return { el };
}
