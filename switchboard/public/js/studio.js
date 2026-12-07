// The Duet front door: ready-made session recipes with a suggested model for
// each seat, and a record of every session with what came of it.
import { get, post, patch } from './api.js';
import { h, fail, toast, when } from './util.js';
import { modelPicker, allModels, kindModel } from './models.js';
import { pendingChip } from './channels.js';

const KIND_LABEL = { compare: 'Side by side', debate: 'Round table', cowrite: 'Co-write' };

// ---------------------------------------------------------------- casting

// How much thinking a model is built for, guessed from its name. Rough, and
// only used to suggest a seat: every suggestion can be changed.
function depth(ref) {
  const n = `${ref.id} ${ref.label || ''}`.toLowerCase();
  let score = 0;
  if (/haiku|mini|nano|flash|lite|small|fast|instant|turbo|8b|tiny/.test(n)) score -= 2;
  if (/opus|fable|mythos|ultra|heavy|\bpro\b|-pro|\bmax\b|large|reason|think|deep|o3|gpt-[5-9]|grok-[4-9]|muse/.test(n)) score += 2;
  if (/sonnet|medium|plus/.test(n)) score += 1;
  return score;
}

const WANT_TEXT = {
  deep: 'your strongest reasoner',
  fast: 'a quick, cheap model',
  any: 'any capable model',
};

// Picks a model for each seat: the kind of model the seat wants, and where
// it helps, one from a different service than the seats before it, so a
// critic is not the same model marking its own work.
export function cast(seats) {
  const models = allModels();
  if (!models.length) return seats.map(() => null);
  const used = [];
  return seats.map((seat) => {
    const fit = (m) => (seat.want === 'deep' ? depth(m) : seat.want === 'fast' ? -depth(m) : -Math.abs(depth(m) - 1));
    const ranked = [...models].sort((a, b) => fit(b) - fit(a));
    const best = fit(ranked[0]);
    const close = ranked.filter((m) => fit(m) >= best - 1);
    const fresh = seat.contrast ? close.find((m) => !used.some((u) => u.providerId === m.providerId)) || close.find((m) => !used.some((u) => u.providerId === m.providerId && u.id === m.id)) : null;
    const pick = fresh || ranked.find((m) => !used.some((u) => u.providerId === m.providerId && u.id === m.id) && fit(m) >= best) || ranked[0];
    used.push(pick);
    return { providerId: pick.providerId, id: pick.id, label: pick.label };
  });
}

// ---------------------------------------------------------------- recipes

const GROUPS = ['Decide', 'Build', 'Write', 'Learn', 'Check'];

export const RECIPES = [
  {
    id: 'decision',
    group: 'Decide',
    title: 'Decision council',
    get: 'A recommendation with reasons, and the strongest case against it.',
    kind: 'debate',
    rounds: 2,
    prompt: 'The decision I need to make:\n\nThe options I am weighing:\n\nWhat matters most to me:\n\nWhat I cannot change (budget, deadline, people):\n',
    seats: [
      { name: 'Champion', want: 'any', why: 'Argues for the bold option. Any capable model will do.', role: 'Take the most ambitious option on the table and make the best honest case for it: what it wins, what it costs, and the evidence that it can work. When challenged, answer the challenge directly; do not retreat into generalities. If an objection is fatal, say so.' },
      { name: 'Skeptic', want: 'deep', contrast: true, why: 'Finding the flaw is the hard job, so it gets a strong model from a different service than the Champion.', role: 'Find what is wrong with each option, starting with the one being championed. Name the assumption each depends on and how likely it is to hold. Prefer specific, checkable objections over general caution. Say which option you would bet against and why.' },
      { name: 'Outsider', want: 'fast', contrast: true, why: 'A fresh pair of eyes. A quick model is fine, and a different one keeps the view independent.', role: 'You have no stake in any option. Ask the question nobody has asked, point out what an intelligent outsider would find odd, and say which option a person would regret least in a year.' },
      { name: 'Judge', want: 'deep', why: 'Weighs everyone else, so it should be your strongest reasoner.', role: 'Do not argue a side. After the others speak, state where each is right, rule on the disputes that can be settled, and give a recommendation with the two reasons that carry it. End with the one thing that would change your mind.' },
    ],
  },
  {
    id: 'premortem',
    group: 'Decide',
    title: 'Pre-mortem',
    get: 'The likeliest ways the plan fails, ranked, each with a fix.',
    kind: 'debate',
    rounds: 2,
    prompt: 'The plan:\n\nWhen it has to work by:\n\nWhat success looks like:\n',
    seats: [
      { name: 'Historian of the failure', want: 'deep', why: 'Imagining a believable failure takes depth.', role: 'It is one year from now and this plan has failed. Write the history of that failure: the three most likely causes in order, the early warning sign for each that was ignored, and how much each cost. Be concrete and unsentimental. In later turns, test the fixes proposed and say which would not have saved it.' },
      { name: 'Fixer', want: 'any', contrast: true, why: 'Answers each failure with a change. A different model avoids agreeing with itself.', role: 'For each cause of failure just described, propose the smallest change to the plan that would prevent it or catch it early, and what that change costs. Refuse fixes that are only good intentions: each must be something done on a named date by a named kind of person.' },
    ],
  },
  {
    id: 'steelman',
    group: 'Decide',
    title: 'Steelman both sides',
    get: 'The best version of each position, then a fair verdict.',
    kind: 'debate',
    rounds: 2,
    prompt: 'The question in dispute:\n\nPosition A:\n\nPosition B:\n',
    seats: [
      { name: 'For A', want: 'any', why: 'Either advocate can be any capable model.', role: 'Argue Position A as its most thoughtful supporter would. Use the strongest evidence and the best reasoning available, concede what is plainly true on the other side, and answer the hardest objection instead of the easiest.' },
      { name: 'For B', want: 'any', contrast: true, why: 'Use a different model from the other advocate so the two do not think alike.', role: 'Argue Position B as its most thoughtful supporter would. Use the strongest evidence and the best reasoning available, concede what is plainly true on the other side, and answer the hardest objection instead of the easiest.' },
      { name: 'Referee', want: 'deep', why: 'The verdict is only as good as the referee: use your strongest model.', role: 'Score the exchange. Say which arguments landed and which were dodged, separate disagreements about facts from disagreements about values, and give a verdict on the facts. Where it comes down to values, say so and leave it to the moderator.' },
    ],
  },
  {
    id: 'redteam',
    group: 'Build',
    title: 'Build and red-team',
    get: 'A concrete plan that has survived two rounds of attack.',
    kind: 'debate',
    rounds: 2,
    prompt: 'What I want built or planned:\n\nWho it is for:\n\nConstraints (time, money, tools):\n',
    seats: [
      { name: 'Builder', want: 'deep', why: 'Produces and revises the plan, so it carries the most weight.', role: 'Propose a concrete plan or design for what the moderator asks, with enough detail to act on: steps, order, and what each step needs. After each round of criticism, issue a revised plan that fixes what was fairly attacked, and say in one line each which objections you reject and why.' },
      { name: 'Red team', want: 'deep', contrast: true, why: 'A second strong model from a different service finds more than the builder checking itself.', role: 'Find how the plan fails: wrong assumptions, missing cases, security holes, costs and anything that will not survive contact with reality. Rank the problems by how much they matter and make each specific enough to fix. Do not repeat an objection that has been properly answered.' },
    ],
  },
  {
    id: 'council',
    group: 'Build',
    title: 'Product council',
    get: 'An idea examined from engineering, strategy and the user’s side.',
    kind: 'debate',
    rounds: 2,
    prompt: 'The idea or feature:\n\nWho would use it and when:\n\nWhat exists today instead:\n',
    seats: [
      { name: 'Engineer', want: 'deep', why: 'Technical judgment benefits from a strong model.', role: 'Judge the idea as the engineer who must build and run it: how it would be made, the hard part, what breaks at ten times the load, and what it costs to maintain. Give a rough size for the work.' },
      { name: 'Strategist', want: 'any', contrast: true, why: 'A different model gives a different angle.', role: 'Judge the idea as a strategist: who exactly it is for, why now, what people do instead today, and what would make it not worth doing. Name the one number that would prove it is working.' },
      { name: 'User advocate', want: 'fast', contrast: true, why: 'Reacting as a user does not need the heaviest model.', role: 'Speak for the person who has to use the result. Walk through their first two minutes with it, say where they would be confused or annoyed, and say what they would actually want instead.' },
      { name: 'Chair', want: 'deep', why: 'Pulls it into a decision: strongest model.', role: 'Keep the council honest. Summarise where it stands, call out anyone talking past another, and push to a decision: build, change, or drop, with the reasons and the first step.' },
    ],
  },
  {
    id: 'blind-review',
    group: 'Build',
    title: 'Two reviewers, blind',
    get: 'Two independent reviews of the same work, side by side.',
    kind: 'compare',
    prompt: 'Review the following as a demanding senior reviewer. List the problems in order of seriousness, each with the line or passage it refers to and a specific fix. Then list anything you checked and found sound. Say how confident you are in each finding.\n\n',
    seats: [
      { name: 'Reviewer one', want: 'deep', why: 'Use your strongest model here.' },
      { name: 'Reviewer two', want: 'deep', contrast: true, why: 'Use a strong model from a different service: what both flag is probably real, and what only one flags deserves a second look.' },
    ],
  },
  {
    id: 'critique',
    group: 'Write',
    title: 'Draft and edit',
    get: 'A piece of writing that has been through a tough editor twice.',
    kind: 'debate',
    rounds: 2,
    prompt: 'What to write:\n\nWho will read it:\n\nLength and tone:\n\nPoints it must make:\n',
    seats: [
      { name: 'Writer', want: 'deep', why: 'The prose comes from this seat, so give it the model whose writing you like best.', role: 'Write the piece the moderator asks for, in full. After each critique, produce a complete revised version that addresses the points you accept, then say in one line each which you rejected and why. Never reply with only a list of changes.' },
      { name: 'Editor', want: 'any', contrast: true, why: 'A different model reads the draft cold, as a reader would.', role: 'Critique the draft like a demanding editor: flag what is unclear, unsupported, wordy, dull or wrong, in order of importance, quoting the words you mean and proposing a specific fix. Do not rewrite the whole piece yourself. When a draft is ready to send, say so plainly.' },
    ],
  },
  {
    id: 'cowrite',
    group: 'Write',
    title: 'Co-write a document',
    get: 'A document you and a model edit together, with undo.',
    kind: 'cowrite',
    prompt: 'Write a first draft of:\n\nFor this reader:\n\nIt should cover:\n\nLength and tone:\n',
    seats: [{ name: 'Co-writer', want: 'deep', why: 'One model edits the page directly; choose the one whose writing you like best.' }],
  },
  {
    id: 'three-ways',
    group: 'Write',
    title: 'Same brief, two voices',
    get: 'Two versions of the same piece to pick from or combine.',
    kind: 'compare',
    prompt: 'Write the following. Give one finished version only, with no notes before or after it.\n\nWhat to write:\n\nReader:\n\nLength and tone:\n',
    seats: [
      { name: 'First voice', want: 'deep', why: 'Any strong writer.' },
      { name: 'Second voice', want: 'deep', contrast: true, why: 'A different service gives a noticeably different voice.' },
    ],
  },
  {
    id: 'interview',
    group: 'Learn',
    title: 'Interview an expert',
    get: 'A topic drawn out question by question, with examples and numbers.',
    kind: 'debate',
    rounds: 3,
    prompt: 'The topic I want to understand:\n\nWhat I already know:\n\nWhat I want to be able to do with it:\n',
    seats: [
      { name: 'Interviewer', want: 'fast', why: 'Asking sharp questions is light work: a quick model keeps it moving.', role: 'Draw out a clear, complete explanation of the topic for the moderator. Ask one sharp question at a time, follow up on anything vague or hand-waved, and push for a concrete example or a number. Start from what the moderator already knows.' },
      { name: 'Expert', want: 'deep', contrast: true, why: 'The answers come from here: strongest model.', role: 'Answer as a deep specialist in the topic. Be precise, lead with the answer, give one concrete example each time, and say plainly when something is uncertain, disputed or outside what you know.' },
    ],
  },
  {
    id: 'tutor',
    group: 'Learn',
    title: 'Teach me, then test me',
    get: 'A lesson, then questions that show whether it stuck.',
    kind: 'debate',
    rounds: 2,
    prompt: 'What I want to learn:\n\nMy starting level:\n\nHow long I have:\n',
    seats: [
      { name: 'Tutor', want: 'deep', why: 'A clear explanation needs a strong model.', role: 'Teach the topic to the moderator at their level in short steps, each with a worked example. After the Examiner speaks, correct any wrong answers in the questions themselves and re-teach whatever the questions show is hardest.' },
      { name: 'Examiner', want: 'any', contrast: true, why: 'A different model writes questions the tutor did not have in mind.', role: 'Write five questions that test understanding of what was just taught, moving from recall to applying it to a new case. Give the answers at the end under a clear heading so the moderator can try first. Do not test anything that was not taught.' },
    ],
  },
  {
    id: 'second-opinion',
    group: 'Check',
    title: 'Second opinion',
    get: 'Two independent answers, each saying how sure it is.',
    kind: 'compare',
    prompt: 'Answer the question below. Then, under the heading "Confidence", say how sure you are and why. Under "What would change my mind", name the fact or evidence that would. If you are guessing, say so.\n\nQuestion:\n',
    seats: [
      { name: 'First opinion', want: 'deep', why: 'Your strongest model.' },
      { name: 'Second opinion', want: 'deep', contrast: true, why: 'A strong model from a different service: agreement between different makers means more than agreement between siblings.' },
    ],
  },
  {
    id: 'claim-check',
    group: 'Check',
    title: 'Claim check',
    get: 'Each claim in a text marked supported, doubtful or wrong.',
    kind: 'debate',
    rounds: 1,
    prompt: 'Check the claims in this text:\n\n',
    seats: [
      { name: 'Extractor', want: 'fast', why: 'Listing the claims is simple work for a quick model.', role: 'List every factual claim in the text as a numbered list, one claim per line in plain words, without judging any of them. Include numbers, dates, causes and comparisons. Leave out opinions.' },
      { name: 'Checker', want: 'deep', contrast: true, why: 'Judging truth is the hard part: strongest model, different service.', role: 'Go through the numbered claims. Mark each Supported, Doubtful or Wrong, with one line of reasoning, and say how you know. Where you cannot tell without looking something up, say exactly what would need to be looked up. Do not soften a verdict to be polite.' },
    ],
  },
  {
    id: 'rehearsal',
    group: 'Check',
    title: 'Rehearse a hard conversation',
    get: 'A practice run of a negotiation or difficult talk, with coaching.',
    kind: 'debate',
    rounds: 3,
    prompt: 'The conversation I need to have:\n\nWho it is with, and what they want:\n\nWhat I want out of it:\n\nWhat I am worried they will say:\n',
    seats: [
      { name: 'Me', want: 'any', why: 'Speaks for you. Any capable model.', role: 'Play the moderator in this conversation, speaking in the first person as them. Pursue what they want, in a way a real person could say aloud. Keep each turn to a few sentences.' },
      { name: 'The other side', want: 'deep', contrast: true, why: 'A realistic counterpart is the point of the exercise: use a strong, different model.', role: 'Play the other party realistically: with their own interests, pride and constraints. Push back the way such a person would, including the objections the moderator fears. Do not give in merely because it would be pleasant. Keep each turn to a few sentences.' },
      { name: 'Coach', want: 'deep', why: 'Reads the exchange and advises: strongest model.', role: 'After each exchange, step outside it. Say what worked, what gave ground needlessly, and the exact sentence the moderator should try next time. Keep it to four lines.' },
    ],
  },
];

// ---------------------------------------------------------------- start

function settingsFor(recipe, picks) {
  if (recipe.kind === 'compare') return { lanes: { a: { model: picks[0] }, b: { model: picks[1] } } };
  if (recipe.kind === 'cowrite') return { model: picks[0] };
  const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  return { preset: 'custom', rounds: recipe.rounds || 2, speakers: Object.fromEntries(recipe.seats.map((s, i) => [keys[i], { name: s.name, role: s.role, model: picks[i] }])) };
}

// The page for one recipe: who sits where and why, and the opening message.
function launcher(app, recipe, back) {
  const suggested = cast(recipe.seats);
  // The owner's own choice for this kind of work takes the lead seat.
  const own = kindModel(recipe.kind);
  if (own) suggested[0] = own;
  const pickers = recipe.seats.map((seat, i) => modelPicker({ value: suggested[i] }));
  const area = h('textarea', { rows: Math.min(12, recipe.prompt.split('\n').length + 3), value: recipe.prompt, 'aria-label': 'Opening message' });
  const go = h('button', { class: 'btn primary', type: 'button' }, 'Start session');
  const services = new Set(allModels().map((m) => m.providerId)).size;
  go.addEventListener('click', async () => {
    const text = area.value.trim();
    if (!text || text === recipe.prompt.trim()) {
      area.focus();
      return toast('Fill in the opening message first.', 'bad');
    }
    go.disabled = true;
    try {
      const { conversation } = await post('/api/conversations', { kind: recipe.kind, settings: settingsFor(recipe, pickers.map((p) => p.get())), recipe: recipe.title, ...(app.pendingChannel ? { channelId: app.pendingChannel } : {}) });
      app.pendingChannel = null;
      await post(`/api/conversations/${conversation.id}/send`, { text });
      app.refreshList();
      app.navigate(`#/duet/${conversation.id}`);
    } catch (err) {
      go.disabled = false;
      fail(err);
    }
    return undefined;
  });
  return h(
    'div',
    { class: 'page-inner launcher' },
    h('button', { class: 'btn ghost small back', type: 'button', onclick: back }, '← All recipes'),
    h('h1', null, recipe.title),
    h('p', { class: 'lede' }, `${recipe.get} ${KIND_LABEL[recipe.kind]}${recipe.kind === 'debate' ? `, ${recipe.rounds} ${recipe.rounds === 1 ? 'round' : 'rounds'}` : ''}.`),
    h('h3', { class: 'sect' }, 'Who does what'),
    h(
      'div',
      { class: 'cast' },
      recipe.seats.map((seat, i) =>
        h(
          'div',
          { class: 'cast-row' },
          h('div', { class: 'cast-who' }, h('b', null, seat.name), h('span', { class: 'chip' }, `wants ${WANT_TEXT[seat.want]}`)),
          h('div', { class: 'cast-pick' }, pickers[i]),
          h('p', { class: 'cast-why' }, seat.why),
          seat.role ? h('details', { class: 'cast-brief' }, h('summary', null, 'Brief'), h('p', null, seat.role)) : null,
        ),
      ),
    ),
    services < 2 && recipe.seats.length > 1 ? h('div', { class: 'banner' }, 'Only one service is connected, so every seat is filled from it. Sessions are sharper when opposing seats come from different makers; add another under Connections.') : null,
    h('p', { class: 'hint' }, 'Suggestions go by each model’s name, so treat them as a starting point and change any of them.'),
    h('h3', { class: 'sect' }, 'Opening message'),
    h('label', { class: 'field' }, area, h('small', null, 'Fill in the blanks. The more specific you are, the better the session.')),
    h('div', { class: 'row' }, go, recipe.kind === 'debate' ? h('span', { class: 'muted' }, 'You can add a note between rounds, or change the seats later under Participants.') : null),
  );
}

// ---------------------------------------------------------------- record

function recordTab(app, host) {
  let filter = 'all';
  let sessions = [];
  const list = h('div', { class: 'record' });
  const tiles = h('div', { class: 'tiles' });
  const chips = h('div', { class: 'row filters' });
  const recall = h('input', { type: 'checkbox', checked: app.me.settings.duet?.recall !== false });
  recall.addEventListener('change', async () => {
    try {
      app.me.settings = await patch('/api/settings', { duet: { recall: recall.checked } });
    } catch (err) {
      recall.checked = !recall.checked;
      fail(err);
    }
  });

  const act = async (fn) => {
    try {
      await fn();
      await load();
    } catch (err) {
      fail(err);
    }
  };
  const row = (s) => {
    const castText = s.cast?.map((c) => (c.name ? `${c.name}: ${c.model}` : c.model)).filter(Boolean).join(' · ') || '';
    const status = s.busy ? h('span', { class: 'chip warn' }, 'Running') : s.done ? h('span', { class: 'chip ok' }, 'Done') : h('span', { class: 'chip accent' }, 'Open');
    const write = h('button', { class: 'btn small', type: 'button', disabled: !s.turns || s.busy, title: 'Have a model sum up what was settled, what is open, and the next step' }, s.outcome ? 'Rewrite outcome' : 'Write outcome');
    write.addEventListener('click', () => {
      write.disabled = true;
      write.textContent = 'Writing…';
      act(() => post(`/api/conversations/${s.id}/outcome`, {}));
    });
    return h(
      'div',
      { class: `record-row ${s.done ? 'done' : ''}` },
      h('div', { class: 'record-head' }, h('a', { class: 'record-title', href: `#/duet/${s.id}` }, s.title || 'Untitled session'), status),
      h('div', { class: 'record-meta' }, [KIND_LABEL[s.kind], s.recipe, `${s.turns || 0} ${s.turns === 1 ? 'reply' : 'replies'}`, s.kind === 'cowrite' && s.words ? `${s.words.toLocaleString()} words` : '', when(s.updatedAt)].filter(Boolean).join(' · ')),
      castText ? h('div', { class: 'record-cast' }, castText) : null,
      s.outcome ? h('div', { class: 'record-outcome' }, s.outcome.text, h('span', { class: 'by' }, `Written by ${s.outcome.by || 'a model'}, ${when(s.outcome.at)}`)) : null,
      h(
        'div',
        { class: 'row record-actions' },
        h('a', { class: 'btn small', href: `#/duet/${s.id}` }, 'Open'),
        write,
        h('button', { class: 'btn small ghost', type: 'button', onclick: () => act(() => patch(`/api/conversations/${s.id}`, { done: !s.done })) }, s.done ? 'Reopen' : 'Mark done'),
      ),
    );
  };
  const paint = () => {
    const open = sessions.filter((s) => !s.done);
    const tile = (n, label) => h('div', { class: 'tile' }, h('b', null, String(n)), h('span', null, label));
    tiles.replaceChildren(tile(sessions.length, 'sessions'), tile(open.length, 'open'), tile(sessions.length - open.length, 'done'), tile(sessions.filter((s) => s.outcome).length, 'with an outcome'), tile(sessions.reduce((n, s) => n + (s.turns || 0), 0), 'model replies'));
    const options = [['all', 'All'], ['open', 'Open'], ['done', 'Done'], ['compare', 'Side by side'], ['debate', 'Round table'], ['cowrite', 'Co-write']];
    chips.replaceChildren(...options.map(([key, label]) => h('button', { class: `btn small ${filter === key ? 'on' : 'ghost'}`, type: 'button', onclick: () => { filter = key; paint(); } }, label)));
    const shown = sessions.filter((s) => (filter === 'all' ? true : filter === 'open' ? !s.done : filter === 'done' ? s.done : s.kind === filter));
    list.replaceChildren(...(shown.length ? shown.map(row) : [h('p', { class: 'muted' }, sessions.length ? 'Nothing matches that filter.' : 'No sessions yet. Start one from a recipe and it will be kept here, with what came of it.')]));
  };
  async function load() {
    const { conversations } = await get('/api/conversations');
    sessions = conversations.filter((c) => c.kind !== 'chat').sort((a, b) => b.updatedAt - a.updatedAt);
    paint();
  }
  host.replaceChildren(
    h(
      'div',
      { class: 'page-inner' },
      tiles,
      h('label', { class: 'switch recall' }, recall, h('span', null, 'Brief new sessions on what the last five outcomes concluded')),
      h('p', { class: 'hint' }, 'This is the Duet memory: an outcome you have written here is given to later sessions as background, so they build on earlier work instead of starting cold.'),
      chips,
      list,
    ),
  );
  load().catch(fail);
}

// ---------------------------------------------------------------- the page

export function studio(app, { startBlank }) {
  const body = h('div', { class: 'page' });
  let tab = 'start';
  const tabs = h('div', { class: 'tabs' });
  const paintTabs = () => tabs.replaceChildren(...[['start', 'Start'], ['record', 'Record']].map(([key, label]) => h('button', { type: 'button', class: tab === key ? 'active' : '', onclick: () => { tab = key; paint(); } }, label)));

  const startTab = () => {
    const mode = (kind, glyph, name, text) => h('button', { class: 'mode', type: 'button', onclick: () => startBlank(kind) }, h('span', { class: 'glyph' }, glyph), h('b', null, name), h('span', null, text));
    const card = (r) =>
      h(
        'button',
        { class: 'recipe', type: 'button', onclick: () => body.replaceChildren(launcher(app, r, paint)) },
        h('span', { class: 'recipe-kind' }, `${KIND_LABEL[r.kind]}${r.seats.length > 1 ? ` · ${r.seats.length} models` : ''}`),
        h('b', null, r.title),
        h('span', { class: 'recipe-get' }, r.get),
        h('span', { class: 'recipe-seats' }, r.seats.map((s) => s.name).join(' · ')),
      );
    return h(
      'div',
      { class: 'page-inner wide' },
      h('h1', null, 'Duet'),
      pendingChip(app),
      h('p', { class: 'lede' }, 'Put several models to work on one problem. Start from a recipe, which seats the right kind of model in each chair, or set up a blank session yourself.'),
      tabs,
      GROUPS.map((g) => [h('h3', { class: 'sect' }, g), h('div', { class: 'recipes' }, RECIPES.filter((r) => r.group === g).map(card))]),
      h('h3', { class: 'sect' }, 'Blank session'),
      h(
        'div',
        { class: 'modes' },
        mode('compare', 'A | B', 'Side by side', 'Ask once; two models answer in parallel columns.'),
        mode('debate', 'A ⇄ B', 'Round table', 'Two to six models take turns while you moderate.'),
        mode('cowrite', '¶ + AI', 'Co-write', 'A document on the left, a model editing it on the right.'),
      ),
    );
  };
  function paint() {
    paintTabs();
    if (tab === 'start') body.replaceChildren(startTab());
    else {
      const host = h('div');
      body.replaceChildren(h('div', { class: 'page-inner wide' }, h('h1', null, 'Duet'), h('p', { class: 'lede' }, 'Every session, who took part, how far it got, and what came of it. Only you mark a session done.'), tabs), host);
      recordTab(app, host);
    }
  }
  paint();
  return body;
}
