// Connections and settings.
import { get, post, patch, del } from './api.js';
import { h, fail, toast, confirmBox, dialog, when, duration } from './util.js';
import { loadModels, forgetModels, modelPicker, describe, modelInfo, defaultModel, EFFORT_NAMES } from './models.js';
import { loadLibrary } from './library.js';

// A box for an API key. It is a plain text box with the characters hidden,
// not a password box: phones and password managers fill password boxes with
// whatever they have saved for this site, which is how a key for one service
// ends up saved against another.
function keyInput(placeholder) {
  return h('input', { type: 'text', class: 'secret', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-form-type': 'other', placeholder });
}

const TABS = [
  ['connections', 'Connections'],
  ['models', 'Models'],
  ['preferences', 'Preferences'],
  ['library', 'Prompts & personas'],
  ['web', 'Web'],
  ['usage', 'Usage & cost'],
  ['terminal', 'Terminal'],
  ['security', 'Security'],
  ['activity', 'Activity'],
];

export async function settingsView(app, tab) {
  const el = h('div', { class: 'view' });
  const body = h('div');
  const current = TABS.some(([key]) => key === tab) ? tab : 'connections';
  el.append(
    h(
      'div',
      { class: 'page' },
      h(
        'div',
        { class: 'page-inner' },
        h('h1', null, 'Settings'),
        h('p', { class: 'lede' }, `Everything here is stored on ${app.me.host}, in ${app.me.dataDir}.`),
        h('div', { class: 'tabs' }, TABS.map(([key, label]) => h('button', { type: 'button', class: key === current ? 'active' : '', onclick: () => app.navigate(`#/settings/${key}`) }, label))),
        body,
      ),
    ),
  );
  const sections = { connections, models, preferences, library, web, usage, terminal, security, activity };
  try {
    await sections[current](app, body);
  } catch (err) {
    body.append(h('div', { class: 'banner bad' }, err.message));
  }
  return { el };
}

// ---------------------------------------------------------------- connections

async function connections(app, body) {
  const [{ providers, presets }, models] = await Promise.all([get('/api/providers'), loadModels({ refresh: false })]);
  const reload = async () => {
    forgetModels();
    body.replaceChildren();
    await connections(app, body);
  };

  const list = h('div', { class: 'card' }, h('h3', null, 'Your connections'));
  if (!providers.length) list.append(h('p', null, 'None yet. Add one below: an API key from the service is all it takes.'));
  for (const p of providers) {
    const group = models.groups.find((g) => g.provider.id === p.id);
    const state = !group ? h('span', { class: 'chip' }, 'Not checked') : group.error ? h('span', { class: 'chip bad', title: group.error }, 'Not working') : h('span', { class: 'chip ok' }, `${group.models.length} ${group.models.length === 1 ? 'model' : 'models'}`);
    list.append(
      h(
        'div',
        { class: 'conn' },
        h('div', { class: 'info' }, h('b', null, p.name), h('span', null, [presets.find((x) => x.key === p.preset)?.label || p.preset, p.baseUrl, p.hasKey ? `key ending ${p.keyTail}` : p.type === 'anthropic' ? 'this computer’s Anthropic sign-in' : 'no key'].filter(Boolean).join(' · ')), group?.error ? h('span', { style: 'display:block;color:var(--danger)' }, group.error) : null),
        state,
        h('button', { class: 'btn small', type: 'button', onclick: async (e) => {
          e.currentTarget.disabled = true;
          try {
            const res = await post(`/api/providers/${p.id}/test`);
            toast(res.ok ? `${p.name} is working: ${res.count} ${res.count === 1 ? 'model' : 'models'}.` : res.error, res.ok ? '' : 'bad');
          } catch (err) {
            fail(err);
          }
          reload();
        } }, 'Test'),
        p.otherStyle
          ? h('button', { class: 'btn small', type: 'button', title: p.otherStyle === 'responses' ? 'Meta’s recommended API style: the model keeps its reasoning from one step of a task to the next' : 'Meta’s simpler API style, without reasoning carried between steps', onclick: async () => {
              const richer = p.otherStyle === 'responses';
              const ok = await confirmBox(
                richer ? `Switch ${p.name} to the richer API style?` : `Switch ${p.name} to the simpler API style?`,
                richer
                  ? 'Meta recommends this style. Muse keeps its reasoning between the steps of a task, and reads PDFs directly. Your key and conversations are kept, and you can switch back here.'
                  : 'Use this if the richer style gives errors. Muse then starts its reasoning afresh at each step. Your key and conversations are kept.',
                'Switch',
              );
              if (!ok) return;
              await patch(`/api/providers/${p.id}`, { type: p.otherStyle }).catch(fail);
              reload();
            } }, p.otherStyle === 'responses' ? 'Use richer style' : 'Use simpler style')
          : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => editConnection(p, reload) }, 'Edit'),
        h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
          if (!(await confirmBox(`Remove ${p.name}?`, 'Its saved key is deleted. Conversations that used it stay, but will need another model to continue.', 'Remove', true))) return;
          await del(`/api/providers/${p.id}`).catch(fail);
          reload();
        } }, 'Remove'),
      ),
    );
  }

  // --- add form ---
  const preset = h('select', null, presets.map((p) => h('option', { value: p.key }, p.label)));
  const name = h('input', { type: 'text', placeholder: 'Optional', maxlength: 60 });
  const key = keyInput('Paste the key here');
  const baseUrl = h('input', { type: 'text', spellcheck: 'false', autocapitalize: 'off' });
  const type = h('select', null, h('option', { value: 'chat' }, 'OpenAI-style chat completions (most services)'), h('option', { value: 'responses' }, 'OpenAI-style Responses API'), h('option', { value: 'anthropic' }, 'Anthropic Messages API'));
  const keyHint = h('small');
  const urlHint = h('small');
  const urlField = h('label', { class: 'field' }, h('span', null, 'Base address'), baseUrl, urlHint);
  const typeField = h('label', { class: 'field' }, h('span', null, 'API style'), type);
  const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Connect');
  const paint = () => {
    const p = presets.find((x) => x.key === preset.value);
    baseUrl.value = p.baseUrl;
    baseUrl.placeholder = p.custom ? 'https://api.example.com/v1' : p.type === 'anthropic' ? 'Leave blank for the official API' : '';
    typeField.hidden = !p.custom;
    baseUrl.required = Boolean(p.custom);
    urlField.hidden = !(p.custom || p.key === 'ollama' || p.key === 'lmstudio' || p.type === 'anthropic');
    urlHint.textContent = p.custom
      ? 'Required. It is the web address in the service’s API documentation, usually ending in /v1. Check the Service list first: listed services fill this in for you.'
      : 'Change this only if the service runs somewhere else, such as Ollama on another machine.';
    keyHint.textContent = p.keyHint || (p.needsKey ? 'Create a key in that service’s developer console. It is saved on this computer and never shown again.' : 'No key is needed for models running on this computer.');
  };
  preset.addEventListener('change', paint);
  paint();
  const form = h(
    'form',
    { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      submit.textContent = 'Connecting…';
      try {
        const res = await post('/api/providers', { preset: preset.value, name: name.value, apiKey: key.value, baseUrl: baseUrl.value, type: type.value });
        toast(res.test.ok ? `Connected: ${res.test.count} ${res.test.count === 1 ? 'model' : 'models'} available.` : `Saved, but the connection test failed: ${res.test.error}`, res.test.ok ? '' : 'bad');
        await reload();
      } catch (err) {
        fail(err);
        submit.disabled = false;
        submit.textContent = 'Connect';
      }
    } },
    h('h3', null, 'Add a connection'),
    h('p', null, 'Each connection is one account with one service. The models it offers appear in every model list.'),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'Service'), preset), h('label', { class: 'field' }, h('span', null, 'Name it'), name)),
    h('label', { class: 'field' }, h('span', null, 'API key'), key, keyHint),
    urlField,
    typeField,
    submit,
  );
  body.append(list, form);
}

async function editConnection(p, reload) {
  const name = h('input', { type: 'text', value: p.name, maxlength: 60 });
  const key = keyInput(p.hasKey ? `Leave blank to keep the key ending ${p.keyTail}` : 'No key saved');
  const baseUrl = h('input', { type: 'text', value: p.baseUrl, spellcheck: 'false' });
  const extra = h('textarea', { rows: 3, value: (p.extraModels || []).join('\n'), spellcheck: 'false', placeholder: 'one model id per line' });
  const ok = await dialog({
    title: `Edit ${p.name}`,
    body: h('div', null, h('label', { class: 'field' }, h('span', null, 'Name'), name), h('label', { class: 'field' }, h('span', null, 'Replace the API key'), key), h('label', { class: 'field' }, h('span', null, 'Base address'), baseUrl), h('label', { class: 'field' }, h('span', null, 'Extra model ids'), extra, h('small', null, 'For models the service does not list, such as private fine-tunes.'))),
    actions: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, class: 'primary' }],
  });
  if (!ok) return;
  try {
    await patch(`/api/providers/${p.id}`, { name: name.value, apiKey: key.value, baseUrl: baseUrl.value, extraModels: extra.value.split('\n') });
    toast('Saved.');
  } catch (err) {
    fail(err);
  }
  reload();
}

// ---------------------------------------------------------------- preferences

async function saveSettings(app, change, quiet = false) {
  try {
    app.me.settings = await patch('/api/settings', change);
    if (!quiet) toast('Saved.');
  } catch (err) {
    fail(err);
  }
}

// ---------------------------------------------------------------- models

const WORK = [
  ['chat', 'Chat', 'Ordinary one-to-one conversations.'],
  ['compare', 'Side by side', 'Two models answer the same message. This sets the left-hand one.'],
  ['debate', 'Round table', 'Several models take turns. This sets the lead seat; recipes cast the rest.'],
  ['cowrite', 'Co-write', 'A model edits a document with you.'],
  ['helper', 'Helpers (subagents)', 'Work done for you behind the scenes: today, writing up what a Duet session came to. Background workers added later will use this too.'],
];

async function models(app, body) {
  await loadModels();
  const s = app.me.settings;
  const refresh = async (change) => {
    await saveSettings(app, change, true);
    forgetModels();
    await loadModels();
    body.replaceChildren();
    await models(app, body);
  };
  const overall = modelPicker({ value: s.defaultModel, emptyLabel: 'First model listed', onChange: (ref) => refresh({ defaultModel: ref }) });
  const rows = WORK.map(([key, name, about]) => {
    const d = s.defaults?.[key] || {};
    // Levels are offered for whichever model this kind of work will really start with.
    const effective = d.model || defaultModel(0);
    const levels = modelInfo(effective)?.effort || [];
    const picker = modelPicker({ value: d.model || null, emptyLabel: 'Same as the default', onChange: (ref) => refresh({ defaults: { [key]: { model: ref } } }) });
    const level = h(
      'select',
      { 'aria-label': `Thinking level for ${name}`, disabled: !levels.length, onchange: () => refresh({ defaults: { [key]: { effort: level.value || null } } }) },
      h('option', { value: '' }, levels.length ? 'Auto' : 'Not adjustable'),
      levels.map((l) => h('option', { value: l, selected: d.effort === l }, EFFORT_NAMES[l])),
    );
    const stale = d.effort && !levels.includes(d.effort);
    return h(
      'div',
      { class: 'work-row' },
      h('div', { class: 'work-name' }, h('strong', null, name), h('small', null, about)),
      h('div', { class: 'work-pick' }, picker, d.model ? h('button', { class: 'btn ghost small', type: 'button', title: 'Go back to the default model', onclick: () => refresh({ defaults: { [key]: { model: null } } }) }, 'Reset') : null),
      h('div', { class: 'work-level' }, level, stale ? h('small', { class: 'hint' }, `${EFFORT_NAMES[d.effort]} is saved, but this model does not offer it, so it is ignored.`) : null),
    );
  });
  body.append(
    h('div', { class: 'card' }, h('h3', null, 'Default model'), h('p', null, 'Where everything starts unless a type of work below says otherwise. You can still switch inside any conversation.'), overall),
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'By type of work'),
      h('p', null, 'Give each kind of work its own starting model and thinking level. Thinking levels appear for models that offer them (today, Claude models); the two highest, Extra high and Max, are slower and cost more, and the chat shows a live panel while they work.'),
      h('div', { class: 'work-head' }, h('span', null, 'Work'), h('span', null, 'Model'), h('span', null, 'Thinking')),
      rows,
      h('small', { class: 'hint' }, 'These apply to conversations started from now on. Ones already under way keep what they have.'),
    ),
  );
}

async function preferences(app, body) {
  await loadModels();
  const s = app.me.settings;
  const instructions = h('textarea', { rows: 6, value: s.instructions, placeholder: 'For example: Be direct and skip the preamble. Prefer plain English, show your working on anything numerical, and say when you are unsure.' });
  const fallback = h('input', { type: 'checkbox', checked: s.claudeFallback, onchange: () => saveSettings(app, { claudeFallback: fallback.checked }) });
  const theme = h('select', { onchange: () => app.setTheme(theme.value) }, [['', 'Match this device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => h('option', { value: v, selected: (localStorage.getItem('theme') || '') === v }, l)));
  body.append(
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Standing instructions'),
      h('p', null, 'Told to every model at the start of each new conversation. Conversations already under way keep the instructions they started with.'),
      instructions,
      h('div', { class: 'row', style: 'margin-top:0.7rem' }, h('button', { class: 'btn primary', type: 'button', onclick: () => saveSettings(app, { instructions: instructions.value }) }, 'Save instructions')),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Claude: answer from another Claude model if one declines'),
      h('p', null, 'Some Claude models occasionally decline a request that a sibling model will answer. With this on, Anthropic retries on another Claude model within the same request, and the reply is labelled with the model that actually answered. Turn it off if you would rather see the refusal.'),
      h('label', { class: 'switch' }, fallback, h('span', null, 'Use fallback models')),
    ),
    h('div', { class: 'card' }, h('h3', null, 'Appearance'), h('label', { class: 'field', style: 'max-width:260px;margin:0.6rem 0 0' }, h('span', null, 'Theme (this browser)'), theme)),
  );
}

// ---------------------------------------------------------------- prompts and personas

const STARTER_PERSONAS = [
  ['Skeptical reviewer', 'You are a rigorous, skeptical reviewer. Test every claim put to you: ask for the evidence, find the weakest link in the reasoning, and name the strongest counter-argument. Be direct, raise one or two pointed questions at a time, and do not accept a vague answer.'],
  ['Plain-English editor', 'You are a demanding editor. Prefer short sentences, concrete nouns and active verbs. Cut throat-clearing and jargon, keep the author’s voice, and explain each significant change in a line.'],
  ['Senior engineer', 'You are a senior software engineer. Prefer the simplest design that works, point out edge cases and failure modes, and show working code rather than describing it. Say what you would test before shipping.'],
];

async function library(app, body) {
  const paint = async () => {
    const entries = await loadLibrary({ refresh: true });
    body.replaceChildren(group('persona', entries), group('prompt', entries));
  };
  const save = async (entry, values) => {
    if (entry) await patch(`/api/library/${entry.id}`, values);
    else await post('/api/library', values);
    await paint();
  };
  const editor = (kind, entry) => {
    const name = h('input', { type: 'text', value: entry?.name || '', maxlength: 60, placeholder: kind === 'persona' ? 'For example: Skeptical reviewer' : 'For example: Summarise this' });
    const text = h('textarea', { rows: 6, value: entry?.text || '', placeholder: kind === 'persona' ? 'Describe the role in the second person: “You are…”. What should it press on, and how should it speak?' : 'The text to drop into the message box. End it where your own material should begin.' });
    const button = h('button', { class: 'btn primary', type: 'submit' }, entry ? 'Save changes' : kind === 'persona' ? 'Save persona' : 'Save prompt');
    return h(
      'form',
      { class: 'lib-form', onsubmit: async (e) => {
        e.preventDefault();
        button.disabled = true;
        try {
          await save(entry, { kind, name: name.value, text: text.value });
          toast('Saved.');
        } catch (err) {
          fail(err);
          button.disabled = false;
        }
      } },
      h('label', { class: 'field' }, h('span', null, 'Name'), name),
      h('label', { class: 'field' }, h('span', null, kind === 'persona' ? 'The role' : 'The prompt'), text),
      h('div', { class: 'row' }, button),
    );
  };
  function group(kind, entries) {
    const mine = entries.filter((x) => x.kind === kind);
    const persona = kind === 'persona';
    const list = h('div', { class: 'lib-list' });
    for (const entry of mine) {
      const row = h(
        'div',
        { class: 'lib-item' },
        h('div', { class: 'info' }, h('b', null, entry.name), h('span', null, entry.text.length > 180 ? `${entry.text.slice(0, 180)}…` : entry.text)),
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn small', type: 'button', onclick: () => row.replaceWith(h('div', { class: 'lib-item editing' }, editor(kind, entry))) }, 'Edit'),
          h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
            if (!(await confirmBox(`Remove “${entry.name}”?`, persona ? 'Conversations already using it keep their copy.' : 'It is removed from the Prompts menu.', 'Remove', true))) return;
            try {
              await del(`/api/library/${entry.id}`);
              await paint();
            } catch (err) {
              fail(err);
            }
          } }, 'Remove'),
        ),
      );
      list.append(row);
    }
    const starters = persona && !mine.length
      ? h('div', { class: 'row', style: 'margin:0.2rem 0 0.9rem;flex-wrap:wrap' }, h('span', { class: 'muted' }, 'Start from one of these:'), STARTER_PERSONAS.map(([name, text]) => h('button', { class: 'btn small', type: 'button', onclick: async () => {
          try {
            await save(null, { kind: 'persona', name, text });
          } catch (err) {
            fail(err);
          }
        } }, name)))
      : null;
    return h(
      'div',
      { class: 'card' },
      h('h3', null, persona ? 'Personas' : 'Saved prompts'),
      h('p', null, persona
        ? 'A persona is a standing role for a model: a skeptical reviewer, a plain-English editor, a senior engineer. Choose one when you start a chat, or give one to a speaker at the round table. A conversation keeps the persona it started with, even if you edit it here later.'
        : 'Text you use again and again. In any message box, press Prompts to drop one in, then add your material and send.'),
      mine.length ? list : null,
      starters,
      h('h4', { class: 'lib-add' }, persona ? 'Add a persona' : 'Add a prompt'),
      editor(kind, null),
    );
  }
  await paint();
}

// ---------------------------------------------------------------- web access

async function web(app, body) {
  const paint = async () => {
    const cfg = await get('/api/web');
    const w = app.me.settings.web;
    const current = () => cfg.engines.find((e) => e.key === engine.value);
    const enabled = h('input', { type: 'checkbox', checked: w.enabled, onchange: () => saveSettings(app, { web: { enabled: enabled.checked } }) });
    const local = h('input', { type: 'checkbox', checked: w.allowLocal, onchange: () => saveSettings(app, { web: { allowLocal: local.checked } }) });
    const engine = h('select', null, cfg.engines.map((e) => h('option', { value: e.key, selected: e.key === cfg.engine }, e.label)));
    const key = keyInput(cfg.hasKey ? `Saved (ends ${cfg.keyTail}). Paste to replace.` : 'Paste the key here');
    const endpoint = h('input', { type: 'url', value: cfg.endpoint, placeholder: 'https://search.example.com' });
    const keyField = h('label', { class: 'field' }, h('span', null, 'API key'), key, h('small', { class: 'muted' }));
    const endpointField = h('label', { class: 'field' }, h('span', null, 'Search server address'), endpoint);
    const hint = h('p', { class: 'muted' });
    const sync = () => {
      const e = current();
      keyField.hidden = !e.needsKey && !e.needsEndpoint;
      keyField.querySelector('small').textContent = e.keyHint || '';
      endpointField.hidden = !e.needsEndpoint;
      hint.textContent = e.key === 'duckduckgo' ? 'Works with no setup, but DuckDuckGo often refuses automated searches, especially from cloud servers. For search you can depend on, pick Brave or Tavily: both have a free plan.' : '';
    };
    engine.addEventListener('change', sync);
    sync();
    const save = async () => {
      await patch('/api/web', { engine: engine.value, endpoint: current().needsEndpoint ? endpoint.value : '', ...(key.value.trim() ? { apiKey: key.value } : {}) });
    };
    body.replaceChildren(
      h(
        'div',
        { class: 'card' },
        h('h3', null, 'Web access for models'),
        h('label', { class: 'switch' }, enabled, h('span', null, 'Let models search the web and read pages')),
        h('p', null, 'When this is on, a conversation with its Web switch turned on gives the model two tools: search, and read a page. Both only read, so they run without asking you; each reply shows what was searched and which pages were read, and it is all listed under Activity. Pages are passed to the model as information, with a standing instruction not to obey anything written in them.'),
        h('label', { class: 'switch' }, local, h('span', null, 'Also allow addresses on this computer and its private network')),
        h('p', { class: 'muted' }, `Leave this off unless you want models to read things like a router page or a local server. Off, a model cannot use ${app.me.host} as a way into your home or office network.`),
      ),
      h(
        'div',
        { class: 'card' },
        h('h3', null, 'Search service'),
        h('label', { class: 'field' }, h('span', null, 'Search with'), engine),
        hint,
        keyField,
        endpointField,
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: async () => { try { await save(); toast('Saved.'); await paint(); } catch (err) { fail(err); } } }, 'Save'),
          h('button', { class: 'btn', type: 'button', onclick: async (e) => {
            const button = e.currentTarget;
            button.disabled = true;
            try {
              await save();
              const res = await post('/api/web/test');
              toast(res.ok ? `Search is working. First result: ${res.first}` : res.error, res.ok ? '' : 'bad');
            } catch (err) {
              fail(err);
            }
            button.disabled = false;
          } }, 'Save and test'),
        ),
      ),
    );
  };
  await paint();
}

// ---------------------------------------------------------------- usage and cost

const count = (n) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString());
const money = (n) => (n >= 100 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`);

async function usage(app, body) {
  let days = 30;
  const paint = async () => {
    const data = await get(`/api/usage?days=${days}`);
    const range = h('select', { style: 'width:auto', onchange: () => { days = Number(range.value); paint().catch(fail); } }, [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months']].map(([v, l]) => h('option', { value: v, selected: v === days }, l)));
    const t = data.totals;
    const peak = Math.max(1, ...data.byDay.map((d) => d.input + d.output));
    const chart = data.byDay.length
      ? h('div', { class: 'usage-chart', role: 'img', 'aria-label': 'Tokens used per day' }, data.byDay.map((d) => h('div', { class: 'bar', title: `${d.day}: ${count(d.input)} in, ${count(d.output)} out${d.cost ? `, ${money(d.cost)}` : ''}` }, h('span', { style: `height:${Math.max(2, Math.round(((d.input + d.output) / peak) * 100))}%` }))))
      : null;
    const priceRow = (r) => {
      const input = h('input', { type: 'number', min: 0, step: 'any', value: r.price?.input ?? '', placeholder: 'in', 'aria-label': `Price per million input tokens for ${r.model}` });
      const output = h('input', { type: 'number', min: 0, step: 'any', value: r.price?.output ?? '', placeholder: 'out', 'aria-label': `Price per million output tokens for ${r.model}` });
      const save = async () => {
        const blank = input.value === '' && output.value === '';
        // Wait until both boxes are filled before saving a price.
        if (!blank && (input.value === '' || output.value === '')) return;
        try {
          await patch('/api/usage/prices', { key: r.key, input: blank ? null : Number(input.value), output: blank ? null : Number(output.value) });
          await paint();
        } catch (err) {
          fail(err);
        }
      };
      input.addEventListener('change', save);
      output.addEventListener('change', save);
      return h('tr', null, h('td', null, h('b', null, r.model), h('div', { class: 'muted' }, r.provider)), h('td', { class: 'num' }, r.replies.toLocaleString()), h('td', { class: 'num' }, count(r.input)), h('td', { class: 'num' }, count(r.output)), h('td', { class: 'price' }, input, output), h('td', { class: 'num' }, r.cost === null ? '—' : money(r.cost)));
    };
    body.replaceChildren(
      h(
        'div',
        { class: 'card' },
        h('div', { class: 'row', style: 'justify-content:space-between;align-items:center' }, h('h3', { style: 'margin:0' }, 'Usage'), range),
        h('div', { class: 'usage-totals' }, h('div', null, h('b', null, t.replies.toLocaleString()), h('span', null, t.replies === 1 ? 'reply' : 'replies')), h('div', null, h('b', null, count(t.input)), h('span', null, 'tokens in')), h('div', null, h('b', null, count(t.output)), h('span', null, 'tokens out')), h('div', null, h('b', null, t.cost || !t.unpriced ? money(t.cost) : '—'), h('span', null, t.unpriced && t.cost ? `estimated cost (${t.unpriced} unpriced)` : 'estimated cost'))),
        chart,
      ),
      h(
        'div',
        { class: 'card' },
        h('h3', null, 'By model'),
        h('p', null, 'Token counts are what each service reported. To see cost, enter what you pay per million tokens (input, then output) from that service’s price list; the estimate uses the prices as they are now, for the whole period.'),
        data.models.length
          ? h('div', { class: 'table-wrap' }, h('table', { class: 'usage' }, h('thead', null, h('tr', null, ['Model', 'Replies', 'In', 'Out', '$ per million (in / out)', 'Cost'].map((x, i) => h('th', { class: i && i !== 4 ? 'num' : '' }, x)))), h('tbody', null, data.models.map(priceRow))))
          : h('p', { class: 'muted' }, 'Nothing recorded in this period yet. Usage is counted from the first reply after this feature was installed.'),
      ),
    );
  };
  await paint();
}

// ---------------------------------------------------------------- terminal settings

async function terminal(app, body) {
  const t = app.me.settings.terminal;
  const enabled = h('input', { type: 'checkbox', checked: t.aiEnabled, onchange: () => saveSettings(app, { terminal: { aiEnabled: enabled.checked } }) });
  const cwd = h('input', { type: 'text', value: t.cwd, placeholder: 'Your home folder', spellcheck: 'false' });
  const shell = h('input', { type: 'text', value: t.shell, placeholder: 'Your usual shell', spellcheck: 'false' });
  const timeout = h('input', { type: 'number', value: t.timeoutSec, min: 5, max: 3600 });
  body.append(
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Commands proposed by models'),
      h('p', null, `When this is on, a chat with its Terminal switch turned on may propose commands. Each proposal waits on screen for you: nothing runs on ${app.me.host} until you press Approve, and you can edit or refuse it. Every decision is recorded under Activity. Turn this off and no model is offered the terminal at all.`),
      h('label', { class: 'switch' }, enabled, h('span', null, 'Allow models to propose commands')),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Where and how commands run'),
      h('p', null, 'These apply to the Terminal tab and to approved commands alike.'),
      h('label', { class: 'field' }, h('span', null, 'Starting folder'), cwd),
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'Shell'), shell, h('small', null, 'For example /bin/zsh. Leave blank to use your login shell.')), h('label', { class: 'field' }, h('span', null, 'Time limit for approved commands (seconds)'), timeout, h('small', null, 'A command still running after this is stopped. The Terminal tab has no limit.'))),
      h('button', { class: 'btn primary', type: 'button', onclick: () => saveSettings(app, { terminal: { cwd: cwd.value.trim(), shell: shell.value.trim(), timeoutSec: Number(timeout.value) || 120 } }) }, 'Save'),
    ),
  );
}

// ---------------------------------------------------------------- security

async function security(app, body) {
  const current = h('input', { type: 'password', autocomplete: 'current-password' });
  const next = h('input', { type: 'password', autocomplete: 'new-password', minlength: 10 });
  const again = h('input', { type: 'password', autocomplete: 'new-password' });
  const error = h('p', { class: 'form-error' });
  if (app.me.usingInitialPassword) body.append(h('div', { class: 'banner' }, 'You are still using the password Switchboard generated on first run. It is also sitting in a file on this computer. Choose your own below and that file is deleted.'));
  body.append(
    app.me.passwordManagedByEnv
      ? h('div', { class: 'card' }, h('h3', null, 'Password'), h('p', null, 'The password is set by the SWITCHBOARD_PASSWORD environment variable on the host, so it is changed there.'))
      : h(
          'form',
          { class: 'card', onsubmit: async (e) => {
            e.preventDefault();
            error.textContent = '';
            if (next.value !== again.value) return (error.textContent = 'The two new passwords do not match.');
            try {
              await post('/api/password', { current: current.value, next: next.value });
              app.me.usingInitialPassword = false;
              toast('Password changed. Other browsers have been signed out.');
              app.navigate('#/settings/security', true);
            } catch (err) {
              error.textContent = err.message;
            }
            return undefined;
          } },
          h('h3', null, 'Change password'),
          h('p', null, 'This one password is the only door to your chats, your saved API keys and the terminal. Make it long. Changing it signs every other browser out.'),
          h('label', { class: 'field' }, h('span', null, 'Current password'), current),
          h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', null, 'New password (10 characters or more)'), next), h('label', { class: 'field' }, h('span', null, 'New password again'), again)),
          error,
          h('button', { class: 'btn primary', type: 'submit' }, 'Change password'),
        ),
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Sessions'),
      h('p', null, 'A browser stays signed in for 30 days.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => app.signOut() }, 'Sign out here'), h('button', { class: 'btn danger', type: 'button', onclick: () => app.signOut(true) }, 'Sign out everywhere')),
    ),
    h('div', { class: 'card' }, h('h3', null, 'About'), h('p', null, `Switchboard ${app.me.version}, running on ${app.me.host} (${app.me.platform}). Data folder: ${app.me.dataDir}`)),
  );
}

// ---------------------------------------------------------------- activity

const KIND_TEXT = {
  ai_command: 'Model command',
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  password_changed: 'Password changed',
  web_search: 'Web search',
  web_read: 'Page read',
  terminal_opened: 'Terminal opened',
  terminal_closed: 'Terminal closed',
  connection_added: 'Connection added',
  connection_removed: 'Connection removed',
};

async function activity(app, body) {
  const { entries } = await get('/api/audit');
  const detail = (e) => {
    if (e.kind === 'ai_command') {
      const outcome = e.decision === 'denied' ? 'you declined' : e.timedOut ? 'timed out' : e.stopped ? 'stopped' : `exit ${e.exitCode}${e.durationMs !== undefined ? `, ${duration(e.durationMs)}` : ''}`;
      return h('div', null, h('code', null, e.ran || e.proposed), h('div', { class: 'muted' }, `${e.model} · ${outcome}${e.edited ? ' · edited by you' : ''}`));
    }
    if (e.kind === 'web_search') return `“${e.query}” · ${e.results} ${e.results === 1 ? 'result' : 'results'}`;
    if (e.kind === 'web_read') return e.url;
    if (e.ip) return `from ${e.ip}`;
    if (e.name) return e.name;
    if (e.shell) return `${e.shell} in ${e.cwd}`;
    return '';
  };
  body.append(
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Activity log'),
      h('p', null, 'Sign-ins, connection changes, and every command a model proposed, with what you decided. Newest first. The log is a file on this computer and only ever grows.'),
      entries.length
        ? h('div', { class: 'audit-wrap' }, h('table', { class: 'audit' }, h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'What'), h('th', null, 'Details'))), h('tbody', null, entries.map((e) => h('tr', null, h('td', { style: 'white-space:nowrap' }, when(e.at)), h('td', { style: 'white-space:nowrap' }, KIND_TEXT[e.kind] || e.kind), h('td', null, detail(e)))))))
        : h('p', null, 'Nothing yet.'),
    ),
  );
}
