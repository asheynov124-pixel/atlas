import { all, db, get, run as dbRun, tx } from '../db.js';
import { config } from '../config.js';
import { isLive, startRun, type RunHandle } from '../hub.js';
import { getRaw, getSettings, setRaw } from '../settings.js';
import { HttpError, id as newId, safeJson } from '../util.js';
import { completeJson, healthOf, isLimit, newPurse, plainError, userText, withPurse } from '../llm/index.js';
import { assertBudget } from '../llm/budget.js';
import { canUse } from '../llm/health.js';
import { modelFor } from '../llm/switch.js';
import { addDays, draft, etDate, etTime, historyFrom, load, mondayOf, SERIES, settle, source, type Draft, type Target } from './figures.js';
import { AI_PLAYERS, DEFAULT_LIMIT_USD, ENOUGH, PLAYER_NAMES, pointsOff, showValue, type AiPlayer, type DuelResponse, type PlayerId, type Question, type Standing, type Week } from './types.js';

/**
 * Forecast duel: start a week, ask the AIs, lock his answers, look up the results, keep score.
 * The fair-play rules are listed in types.ts. Answers are only ever inserted, never updated, and
 * the time of every step comes from this server's clock.
 */
const HOUR = 3600_000;
/** He gets this long to answer, so he can't see much news the AIs hadn't. */
const ANSWER_MS = 48 * HOUR;
/** A week that would close sooner than this isn't started. */
const MIN_ANSWER_MS = 4 * HOUR;
const GIVE_UP_MS = 90 * 24 * HOUR;
const MAX_ATTEMPTS = 3;

let ensured = false;
function ensureTables() {
  if (ensured) return;
  db().exec(`
    CREATE TABLE IF NOT EXISTS duel_weeks (
      id TEXT PRIMARY KEY, status TEXT NOT NULL, started_by TEXT NOT NULL, started_at INTEGER NOT NULL,
      locks_at INTEGER NOT NULL, you_locked_at INTEGER, run_id TEXT, attempts INTEGER NOT NULL DEFAULT 0,
      limit_usd REAL NOT NULL, spent TEXT NOT NULL DEFAULT '{}', absent TEXT NOT NULL DEFAULT '{}', notes TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS duel_questions (
      id TEXT PRIMARY KEY, week_id TEXT NOT NULL, series TEXT NOT NULL, target TEXT NOT NULL, ask TEXT NOT NULL,
      threshold REAL NOT NULL, last_when TEXT NOT NULL, history TEXT NOT NULL, due_at INTEGER NOT NULL,
      clear_at INTEGER NOT NULL, checked_at INTEGER, result REAL, corrected INTEGER, seen_at INTEGER, cancelled TEXT,
      UNIQUE (series, target)
    );
    CREATE TABLE IF NOT EXISTS duel_answers (
      question_id TEXT NOT NULL, player TEXT NOT NULL, chance INTEGER NOT NULL, reason TEXT, model TEXT,
      at INTEGER NOT NULL, PRIMARY KEY (question_id, player)
    );
  `);
  ensured = true;
}

interface WeekRow {
  id: string;
  /** 'ready' covers everything from "the AIs are done" onwards; what he sees is worked out from the clock and the results. */
  status: 'asking' | 'ready' | 'failed' | 'skipped';
  started_by: 'you' | 'weekly';
  started_at: number;
  locks_at: number;
  you_locked_at: number | null;
  run_id: string | null;
  attempts: number;
  limit_usd: number;
  spent: string;
  absent: string;
  notes: string;
}
interface QuestionRow {
  id: string;
  week_id: string;
  series: string;
  target: string;
  ask: string;
  threshold: number;
  last_when: string;
  history: string;
  due_at: number;
  /** The last time Atlas looked and the figure wasn't out yet. */
  clear_at: number;
  checked_at: number | null;
  result: number | null;
  corrected: number | null;
  seen_at: number | null;
  cancelled: string | null;
}

const weekRow = (id: string) => get<WeekRow>('SELECT * FROM duel_weeks WHERE id = ?', id);
const unsettled = (weekId: string) => all<QuestionRow>('SELECT * FROM duel_questions WHERE week_id = ? AND result IS NULL AND cancelled IS NULL', weekId);
const seriesOf = (q: QuestionRow) => SERIES.find((s) => s.id === q.series)!;
const thisWeek = () => mondayOf(etDate(source.now()));
/** Sunday at 9 pm Eastern: before anything can be published for the following week. */
const closes = (week: string) => etTime(addDays(week, 6), 21);

function requireEnabled() {
  if (!getSettings().workflows.enabled) throw new HttpError(403, 'Workflows are switched off in Settings.');
}

// ——— starting a week ———

/** Real companies, or the pretend ones when working offline without keys. */
function providerOf(player: AiPlayer): string {
  if (config.devMock && healthOf(player) === 'missing') return { openai: 'mock', google: 'mock2', xai: 'mock3' }[player];
  return player;
}

const limitUsd = () => getRaw<number>('duelLimit', DEFAULT_LIMIT_USD);

function whyNotStart(week: string): string | null {
  if (!getSettings().workflows.enabled) return 'Workflows are switched off in Settings.';
  if (closes(week) - source.now() < MIN_ANSWER_MS) return 'It’s too late to start this week, because answers have to close tonight. You can start a new one tomorrow.';
  const w = weekRow(week);
  if (w && w.status !== 'failed') return 'This week has already started.';
  return null;
}

let starting: Promise<unknown> | null = null;

/** One at a time, so two taps (or a tap and the weekly switch) can't both start the same week. */
export async function startWeek(by: 'you' | 'weekly'): Promise<string> {
  if (starting) throw new HttpError(409, 'This week is already starting.');
  const p = begin(by);
  starting = p;
  try {
    return await p;
  } finally {
    starting = null;
  }
}

async function begin(by: 'you' | 'weekly'): Promise<string> {
  requireEnabled();
  ensureTables();
  const week = thisWeek();
  const no = whyNotStart(week);
  if (no) throw new HttpError(409, no);
  try {
    assertBudget();
  } catch (e) {
    throw new HttpError(402, plainError(e));
  }
  if (!AI_PLAYERS.some((p) => canUse(providerOf(p)))) throw new HttpError(400, 'None of ChatGPT, Gemini or Grok has a working key. Add or fix one in Settings.');

  // Figures come before anything is spent.
  const startedAt = source.now();
  const locksAt = Math.min(startedAt + ANSWER_MS, closes(week));
  const { drafts, notes } = await draftQuestions(week, startedAt, locksAt);
  if (!drafts.length) throw new HttpError(502, 'Couldn’t load the official figures right now, so nothing was started or spent. Try again in a few minutes.');

  tx(() => {
    // Only a week in which no AI answered can be started again, so there are no answers to lose.
    dbRun("DELETE FROM duel_questions WHERE week_id IN (SELECT id FROM duel_weeks WHERE id = ? AND status = 'failed')", week);
    dbRun("DELETE FROM duel_weeks WHERE id = ? AND status = 'failed'", week);
    dbRun(
      "INSERT INTO duel_weeks (id, status, started_by, started_at, locks_at, limit_usd, notes) VALUES (?, 'asking', ?, ?, ?, ?, ?)",
      week, by, startedAt, locksAt, limitUsd(), JSON.stringify(notes),
    );
    for (const d of drafts)
      dbRun(
        'INSERT INTO duel_questions (id, week_id, series, target, ask, threshold, last_when, history, due_at, clear_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        newId('dq_'), week, d.series.id, JSON.stringify(d.target), d.ask, d.threshold, d.lastWhen, JSON.stringify(d.history), d.target.dueAt, startedAt,
      );
  });
  void askAll(week);
  return week;
}

async function draftQuestions(week: string, now: number, locksAt: number): Promise<{ drafts: Draft[]; notes: string[] }> {
  const monday = addDays(week, 7);
  const today = etDate(now);
  const notes: string[] = [];
  const found = await Promise.all(
    SERIES.map(async (s) => {
      const target = s.target(monday);
      if (!target || target.dueAt <= locksAt) return null;
      if (get('SELECT 1 FROM duel_questions q JOIN duel_weeks w ON w.id = q.week_id WHERE q.series = ? AND q.target = ? AND w.id != ?', s.id, JSON.stringify(target), week)) return null;
      try {
        const from = historyFrom(s, today);
        const obs = await load(s.id, from).catch(() => load(s.id, from));
        const d = draft(s, target, monday, obs, today);
        if (!('skip' in d)) return d;
        notes.push(d.skip);
      } catch {
        notes.push(`${s.title} left out: the official figures couldn’t be loaded.`);
      }
      return null;
    }),
  );
  return { drafts: found.filter((d) => d !== null), notes };
}

// ——— asking the AIs ———

const SYSTEM = `You are taking part in a forecasting contest about official US economic figures. For each question give the chance, from 0 to 100, that the answer is yes. A figure exactly equal to the threshold counts as no.
Scoring: the squared gap between your chance and what happens, so your honest best estimate always scores best. Use only what you know and the figures given. You can't look anything up.
Reply with only this JSON: {"answers":[{"id":"q1","chance":<whole number 0-100>,"reason":"<one short plain-English sentence, under 25 words>"}]} with one entry for every question.`;

function promptFor(questions: QuestionRow[]): string {
  const blocks = questions.map((q, i) => {
    const s = seriesOf(q);
    const history = safeJson<{ date: string; value: number }[]>(q.history, []);
    return `q${i + 1}. ${q.ask}\nWhat it is: ${s.about}\nLatest official figure: ${showValue(s, q.threshold)} (${q.last_when}). A figure exactly the same counts as no.\nRecent figures${s.every === 'day' ? ' (last of each week)' : ''}: ${history.map((h) => `${h.date} ${h.value}`).join(', ')}`;
  });
  return `Today is ${etDate(source.now())}.\n\n${blocks.join('\n\n')}`;
}

/** Only whole-number chances from 0 to 100 count. Anything else is treated as no answer, never guessed at. */
function readAnswers(data: any, count: number) {
  const out = new Map<number, { chance: number; reason: string | null }>();
  for (const a of Array.isArray(data?.answers) ? data.answers : []) {
    const i = Number(String(a?.id ?? '').match(/^q(\d+)$/)?.[1]) - 1;
    if (!Number.isInteger(a?.chance) || a.chance < 0 || a.chance > 100 || !(i >= 0 && i < count) || out.has(i)) continue;
    out.set(i, { chance: a.chance, reason: typeof a.reason === 'string' ? a.reason.replace(/\s+/g, ' ').trim().slice(0, 200) || null : null });
  }
  return out;
}

const KEY_TROUBLE: Record<string, string> = { missing: 'No key yet. Add one in Settings.', refused: 'Its key was refused. Paste a new one in Settings.', no_credit: 'Its account is out of credit.' };

/** Ask everyone who hasn't answered yet, side by side. Safe to call again after a restart. */
async function askAll(week: string) {
  const w = weekRow(week)!;
  const run = startRun('forecast', { refId: week, title: 'Forecast duel' });
  dbRun('UPDATE duel_weeks SET run_id = ?, attempts = attempts + 1 WHERE id = ?', run.id, week);
  try {
    const questions = all<QuestionRow>('SELECT * FROM duel_questions WHERE week_id = ? AND cancelled IS NULL ORDER BY rowid', week);
    await Promise.all(AI_PLAYERS.map((p) => askOne(w, p, questions, run)));
    // Look again now they've all committed: it proves the figures still weren't out.
    await lookUp(unsettled(week));
    const answered = questions.length && all(`SELECT 1 FROM duel_answers a JOIN duel_questions q ON q.id = a.question_id WHERE q.week_id = ? LIMIT 1`, week).length > 0;
    dbRun("UPDATE duel_weeks SET status = ? WHERE id = ? AND status = 'asking'", answered ? 'ready' : 'failed', week);
    run.finish();
  } catch (e) {
    // Left as 'asking': the next tick picks it up, up to the attempt limit.
    console.error('[duel]', (e as Error).message);
    run.fail(new Error('Something went wrong while asking the AIs.'));
  }
}

async function askOne(w: WeekRow, player: AiPlayer, questions: QuestionRow[], run: RunHandle) {
  const absent = (why: string) => {
    dbRun('UPDATE duel_weeks SET absent = json_set(absent, ?, ?) WHERE id = ?', `$.${player}`, why, w.id);
    run.emit({ type: 'player', player, state: 'absent' });
  };
  if (safeJson<any>(w.absent, {})[player]) return;
  if (questions.some((q) => get('SELECT 1 FROM duel_answers WHERE question_id = ? AND player = ?', q.id, player))) return run.emit({ type: 'player', player, state: 'answered' });
  if (w.attempts >= MAX_ATTEMPTS) return absent('Atlas kept being interrupted while asking.');
  if (source.now() >= w.locks_at) return absent('Atlas was interrupted, and answers closed before it could ask again.');
  const pid = providerOf(player);
  const model = canUse(pid) ? modelFor(pid, 'strong') : null;
  if (!model) return absent(KEY_TROUBLE[healthOf(pid)] ?? 'It isn’t available right now.');

  run.emit({ type: 'player', player, state: 'thinking' });
  const timeout = AbortSignal.timeout(5 * 60_000);
  // An equal share each, so the last one asked is never the one left without money.
  const purse = newPurse(w.limit_usd / AI_PLAYERS.length, safeJson<any>(w.spent, {})[player] ?? 0, (usd) =>
    dbRun('UPDATE duel_weeks SET spent = json_set(spent, ?, ?) WHERE id = ?', `$.${player}`, usd, w.id),
  );
  let usedModel = model;
  try {
    const { data } = await withPurse(purse, () =>
      completeJson(
        { model, system: SYSTEM, messages: [userText(promptFor(questions))], maxTokens: 8000, exact: 'company', source: 'duel', signal: AbortSignal.any([run.signal, timeout]) },
        (ev) => {
          if (ev.type === 'done' && ev.ref) usedModel = ev.ref;
        },
      ),
    );
    const answers = readAnswers(data, questions.length);
    if (!answers.size) return absent('It replied, but not with chances Atlas could read.');
    const at = source.now();
    if (at >= w.locks_at) return absent('It answered after answers had closed.');
    tx(() => {
      for (const [i, a] of answers) dbRun('INSERT INTO duel_answers (question_id, player, chance, reason, model, at) VALUES (?, ?, ?, ?, ?, ?)', questions[i].id, player, a.chance, a.reason, usedModel, at);
    });
    // Says that it answered, never what: he may be watching.
    run.emit({ type: 'player', player, state: 'answered' });
  } catch (e) {
    absent(run.signal.aborted ? 'Stopped before it answered.' : timeout.aborted ? 'It took too long to answer.' : isLimit(e) ? 'The spending limit was reached before it could answer.' : e instanceof Error && /valid JSON/.test(e.message) ? 'It replied, but not with chances Atlas could read.' : plainError(e));
  } finally {
    run.addCost(purse.spentUsd);
  }
}

// ——— his answers ———

export async function lockYours(week: string, chances: unknown) {
  requireEnabled();
  ensureTables();
  const at = source.now();
  const w = weekRow(week);
  if (!w || w.status === 'failed' || w.status === 'skipped') throw new HttpError(404, 'That week isn’t being played.');
  if (w.status === 'asking') throw new HttpError(409, 'The AIs are still answering. They always go first.');
  if (w.you_locked_at) throw new HttpError(409, 'Your answers are already locked.');
  const closed = () => new HttpError(409, 'Answers have closed for this week.');
  if (at >= w.locks_at) throw closed();
  const given = (chances && typeof chances === 'object' ? chances : {}) as Record<string, unknown>;
  const valid = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100;
  if (unsettled(week).some((q) => !valid(given[q.id]))) throw new HttpError(400, 'Choose a chance from 0 to 100% for every question first.');

  // If a figure slipped out early, this cancels that question for everyone.
  await lookUp(unsettled(week));
  tx(() => {
    const won = dbRun('UPDATE duel_weeks SET you_locked_at = ? WHERE id = ? AND you_locked_at IS NULL', at, week).changes;
    if (!won) throw new HttpError(409, 'Your answers are already locked.');
    for (const q of unsettled(week)) dbRun("INSERT INTO duel_answers (question_id, player, chance, at) VALUES (?, 'you', ?, ?)", q.id, given[q.id] as number, at);
  });
}

// ——— results ———

/**
 * Look for the official figures. The first one seen is kept for good, even if it's corrected
 * later. A question is cancelled when the figure was out before everyone had answered, or when
 * that can't be ruled out.
 */
async function lookUp(questions: QuestionRow[]) {
  await Promise.all(
    [...new Set(questions.map(seriesOf))].map(async (s) => {
      const targets = questions.filter((q) => q.series === s.id).map((q) => ({ q, t: JSON.parse(q.target) as Target }));
      const askedAt = source.now();
      let obs;
      try {
        const from = targets.map((x) => x.t.from).sort()[0];
        obs = await load(s.id, from).catch(() => load(s.id, from));
      } catch {
        obs = null;
      }
      for (const { q, t } of targets) {
        dbRun('UPDATE duel_questions SET checked_at = ? WHERE id = ?', askedAt, q.id);
        if (!obs) continue;
        const cancel = (why: string) => dbRun('UPDATE duel_questions SET cancelled = ? WHERE id = ? AND result IS NULL AND cancelled IS NULL', why, q.id);
        const out = settle(t, obs, s.corrected);
        if (!out) {
          dbRun('UPDATE duel_questions SET clear_at = MAX(clear_at, ?) WHERE id = ?', askedAt, q.id);
          if (askedAt - q.due_at > GIVE_UP_MS) cancel('The figure still hadn’t been published three months later.');
          continue;
        }
        if ('cancel' in out) {
          cancel(out.cancel);
          continue;
        }
        const w = weekRow(q.week_id)!;
        const now = get<{ clear_at: number }>('SELECT clear_at FROM duel_questions WHERE id = ?', q.id)!;
        const lastAnswer = get<{ at: number | null }>('SELECT MAX(at) AS at FROM duel_answers WHERE question_id = ?', q.id)?.at ?? 0;
        if (!w.you_locked_at && source.now() < w.locks_at) cancel('The figure came out before everyone had answered, so nobody is scored on it.');
        else if (!t.fixed && now.clear_at < lastAnswer) cancel('Atlas couldn’t confirm the figure was still unpublished when the answers were locked, so nobody is scored on it.');
        else dbRun('UPDATE duel_questions SET result = ?, corrected = ?, seen_at = ? WHERE id = ? AND result IS NULL AND cancelled IS NULL', out.value, out.corrected ? 1 : 0, source.now(), q.id);
      }
    }),
  );
}

/** Questions whose figure should be out by now and that haven't been looked up within `gap`. */
function dueForLook(gap: (q: QuestionRow) => number) {
  const now = source.now();
  return all<QuestionRow>("SELECT q.* FROM duel_questions q JOIN duel_weeks w ON w.id = q.week_id WHERE w.status = 'ready' AND q.result IS NULL AND q.cancelled IS NULL AND q.due_at <= ?", now).filter((q) => now - (q.checked_at ?? 0) >= gap(q));
}

/**
 * Monthly figures can move, so each needs one look after the last answer that finds it still
 * unpublished. If the look at locking time failed, keep trying until the figure is due.
 */
function unproven() {
  const now = source.now();
  return all<QuestionRow>(
    `SELECT q.* FROM duel_questions q JOIN duel_weeks w ON w.id = q.week_id WHERE w.status = 'ready' AND q.result IS NULL AND q.cancelled IS NULL
     AND q.due_at > ? AND q.clear_at < (SELECT MAX(at) FROM duel_answers WHERE question_id = q.id)`,
    now,
  ).filter((q) => !(JSON.parse(q.target) as Target).fixed && now - (q.checked_at ?? 0) >= HOUR);
}

/** The "Check for results" button: at most one look a minute, however often it's tapped. */
export async function checkNow() {
  requireEnabled();
  ensureTables();
  await lookUp(dueForLook(() => 60_000));
}

// ——— every week ———

interface Weekly {
  on: boolean;
  since: number;
}
const weekly = () => getRaw<Weekly>('duelWeekly', { on: false, since: 0 });
/** Friday 9 pm Eastern, exactly two days before answers close, when nothing new is published. */
const weeklyAt = (week: string) => etTime(addDays(week, 4), 21);

export function setWeekly(patch: { on?: unknown; limitUsd?: unknown }) {
  requireEnabled();
  const { on, limitUsd: limit } = patch;
  if ((on !== undefined && typeof on !== 'boolean') || (limit !== undefined && !(typeof limit === 'number' && limit >= 0.1 && limit <= 5))) throw new HttpError(400, 'The weekly limit can be from $0.10 to $5.');
  if (limit !== undefined) setRaw('duelLimit', limit);
  // Switching on starts the clock now, so it never starts a week that was due before.
  if (on !== undefined && on !== weekly().on) setRaw('duelWeekly', { on, since: source.now() } satisfies Weekly);
}

function skipWeek(week: string, why: string) {
  dbRun("INSERT OR IGNORE INTO duel_weeks (id, status, started_by, started_at, locks_at, limit_usd, notes) VALUES (?, 'skipped', 'weekly', ?, ?, 0, ?)", week, source.now(), closes(week), JSON.stringify([why]));
}

async function weeklyTick() {
  const { on, since } = weekly();
  if (!on) return;
  const now = source.now();
  const trouble = getRaw<{ week: string; at: number; why: string } | null>('duelTrouble', null);
  const why = (week: string) => (trouble?.week === week ? trouble.why : 'Atlas was asleep or switched off when this week should have started.');
  const week = thisWeek();
  // Weeks missed altogether are listed as skipped, never played late.
  for (let w = addDays(week, -7); weeklyAt(w) > since && !weekRow(w); w = addDays(w, -7)) skipWeek(w, why(w));
  if (now < weeklyAt(week) || weeklyAt(week) <= since || weekRow(week)) return;
  if (closes(week) - now < MIN_ANSWER_MS) return skipWeek(week, why(week));
  if (trouble?.week === week && now - trouble.at < HOUR) return;
  try {
    await startWeek('weekly');
  } catch (e) {
    setRaw('duelTrouble', { week, at: now, why: plainError(e) });
  }
}

/** One scheduler pass: finish an interrupted week, start a weekly one that's due, look for results. */
async function pass() {
  if (!getSettings().workflows.enabled) return;
  ensureTables();
  for (const w of all<WeekRow>("SELECT * FROM duel_weeks WHERE status = 'asking'")) if (!w.run_id || !isLive(w.run_id)) await askAll(w.id);
  await weeklyTick();
  // Hourly at first, then every six hours for figures that are running late.
  await lookUp([...unproven(), ...dueForLook((q) => (source.now() - q.due_at > 72 * HOUR ? 6 : 1) * HOUR)]);
}

let ticking: Promise<void> | null = null;
export function tick(): Promise<void> {
  ticking ??= pass().finally(() => (ticking = null));
  return ticking;
}

let timer: NodeJS.Timeout | null = null;
export function startDuels() {
  if (timer) return;
  const go = () => void tick().catch((e) => console.error('[duel]', (e as Error).message));
  timer = setInterval(go, 60_000);
  timer.unref();
  go();
}

// ——— what he sees ———

function view(w: WeekRow): Week {
  const now = source.now();
  const revealed = w.status === 'ready' && (!!w.you_locked_at || now >= w.locks_at);
  const rows = all<QuestionRow>('SELECT * FROM duel_questions WHERE week_id = ? ORDER BY rowid', w.id);
  const answers = all<any>('SELECT a.* FROM duel_answers a JOIN duel_questions q ON q.id = a.question_id WHERE q.week_id = ?', w.id);
  const order: PlayerId[] = ['you', ...AI_PLAYERS];
  const settled = rows.every((q) => q.result !== null || q.cancelled);
  return {
    id: w.id,
    figuresFrom: addDays(w.id, 7),
    status: w.status !== 'ready' ? w.status : settled ? 'scored' : revealed ? 'waiting' : 'open',
    startedBy: w.started_by,
    startedAt: w.started_at,
    locksAt: w.locks_at,
    youLockedAt: w.you_locked_at,
    runId: w.status === 'asking' ? w.run_id : null,
    absent: Object.entries(safeJson<Record<string, string>>(w.absent, {})).map(([player, why]) => ({ player: player as AiPlayer, why })),
    notes: safeJson<string[]>(w.notes, []),
    spentUsd: Object.values(safeJson<Record<string, number>>(w.spent, {})).reduce((a, b) => a + b, 0),
    questions: rows.map((q): Question => {
      const s = seriesOf(q);
      const yes = q.result === null ? null : isAbove(q);
      return {
        id: q.id,
        title: s.title,
        ask: q.ask,
        about: s.about,
        unit: s.unit,
        decimals: s.decimals,
        threshold: q.threshold,
        lastWhen: q.last_when,
        history: safeJson(q.history, []),
        dueAt: q.due_at,
        sourceUrl: `https://fred.stlouisfed.org/series/${s.id}`,
        result: yes === null ? null : { value: q.result!, yes, seenAt: q.seen_at!, corrected: !!q.corrected },
        cancelled: q.cancelled,
        answers: answers
          .filter((a) => a.question_id === q.id)
          .sort((a, b) => order.indexOf(a.player) - order.indexOf(b.player))
          .map((a) => {
            // `revealed` alone decides this, so a hidden answer can't leak through a result either.
            const show = revealed || a.player === 'you';
            return { player: a.player, chance: show ? a.chance : null, reason: show ? a.reason : null, lockedAt: a.at, pointsOff: show && yes !== null ? pointsOff(a.chance, yes) : null };
          }),
      };
    }),
  };
}

/** Compared at the precision the figure is published in. The same figure again is a no. */
function isAbove(q: QuestionRow): boolean {
  const scale = 10 ** seriesOf(q).decimals;
  return Math.round(q.result! * scale) > Math.round(q.threshold * scale);
}

function scores() {
  const rows = all<QuestionRow & { player: PlayerId; chance: number }>('SELECT q.*, a.player, a.chance FROM duel_questions q JOIN duel_answers a ON a.question_id = q.id WHERE q.result IS NOT NULL');
  const by = new Map<PlayerId, Map<string, number>>((['you', ...AI_PLAYERS, 'coin'] as PlayerId[]).map((p) => [p, new Map()]));
  for (const r of rows) {
    by.get(r.player)!.set(r.id, pointsOff(r.chance, isAbove(r)));
    by.get('coin')!.set(r.id, pointsOff(50, true));
  }
  return by;
}
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

function standingsOf(by: ReturnType<typeof scores>): Standing[] {
  return [...by].map(([player, s]) => ({ player, scored: s.size, average: s.size ? mean([...s.values()]) : null }));
}

/** Names a leader only when the top two have enough questions in common and the gap is bigger than chance usually makes. */
export function verdictOf(by: Map<PlayerId, Map<string, number>>): DuelResponse['verdict'] {
  const people = standingsOf(by).filter((s) => s.player !== 'coin');
  const ranked = people.filter((s) => s.scored >= ENOUGH).sort((a, b) => a.average! - b.average!);
  const [first, second] = ranked;
  const a = first && by.get(first.player)!;
  const gaps = second ? [...by.get(second.player)!].filter(([q]) => a.has(q)).map(([q, off]) => off - a.get(q)!) : [];
  if (gaps.length < ENOUGH) {
    const n = Math.max(...people.map((s) => s.scored));
    if (n >= ENOUGH) return { state: 'early', text: `Too early to tell. Two players need at least ${ENOUGH} of the same questions scored before a lead means anything.` };
    return { state: 'early', text: n ? `Too early to tell. A lead only means something after about ${ENOUGH} scored questions, and there ${n === 1 ? 'has been 1' : `have been ${n}`} so far.` : `Too early to tell. Nothing has been scored yet, and a lead only means something after about ${ENOUGH} questions (roughly four weeks).` };
  }
  const gap = mean(gaps);
  const wobble = Math.sqrt(gaps.reduce((n, g) => n + (g - gap) ** 2, 0) / (gaps.length - 1) / gaps.length);
  const you = people.find((s) => s.player === 'you')!;
  const extra = (first.average! >= 25 ? ' Nobody is beating a coin flip so far.' : '') + (you.scored < ENOUGH ? ` You need ${ENOUGH - you.scored} more scored questions to be ranked.` : '');
  const [x, y] = [PLAYER_NAMES[first.player], PLAYER_NAMES[second.player]];
  if (gap > 2 * wobble && gap > 0) return { state: 'ahead', text: `${x} ${first.player === 'you' ? 'are' : 'is'} ahead of ${y === 'You' ? 'you' : y}, by more than luck usually explains.${extra}` };
  return { state: 'close', text: `Too close to call. ${x} and ${y === 'You' ? 'you' : y} are near enough that luck could explain the gap.${extra}` };
}

export function overview(): DuelResponse {
  ensureTables();
  const week = thisWeek();
  const now = source.now();
  const row = weekRow(week);
  const by = scores();
  const { on, since } = weekly();
  const missed = !!row || weeklyAt(week) <= since || closes(week) - now < MIN_ANSWER_MS;
  const why = whyNotStart(week);
  return {
    current: row ? view(row) : null,
    past: all<WeekRow>('SELECT * FROM duel_weeks WHERE id != ? ORDER BY id DESC LIMIT 12', week).map(view),
    start: { ok: !why, why },
    standings: standingsOf(by),
    verdict: verdictOf(by),
    weekly: { on, nextAt: on ? weeklyAt(missed ? addDays(week, 7) : week) : null },
    limitUsd: limitUsd(),
  };
}
