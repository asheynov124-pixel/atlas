// One bot, one job, on this same computer. Its rules and its dated work log
// belong to it. Name, timezone, and standing preferences are shared, and they
// are short. A routine is a scheduled task on the proactive scheduler's clock:
// a morning hour, then again every few hours, never a poll. The bot does not
// receive API keys. Those stay in the key file.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId, isId } from './store.js';
import { cleanSettings, resolveHomeVoice, HttpError } from './engine.js';
import { latestSlot, nextSlot, retryOf, zonedParts } from './scheduler.js';
import { timeZoneOf } from './spend.js';

const MAX_BOTS = 24;
const MAX_ROUTINES = 8;
const MAX_LOG = 40;
const MAX_NAME = 80;
const MAX_JOB = 280;
const MAX_RULES = 4_000;
const MAX_NOTE = 400;
const MAX_INSTRUCTION = 2_000;

export class BotStore {
  constructor(store) {
    this.store = store;
    this.runs = null;
    this.scheduler = null;
    this.tasks = null;
    this.cache = new Map();
    this.removed = new Set();
    fs.mkdirSync(path.join(store.dir, 'bots'), { recursive: true, mode: 0o700 });
    this.#load();
  }

  attach({ runs, scheduler, tasks }) {
    this.runs = runs;
    this.scheduler = scheduler;
    this.tasks = tasks;
  }

  #load() {
    const dir = path.join(this.store.dir, 'bots');
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const bot = normalize(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
        if (isId(bot.id)) this.cache.set(bot.id, bot);
      } catch (err) {
        console.error(`[bots] skipping unreadable bot ${name}: ${err.message}`);
      }
    }
  }

  get(id) {
    return this.cache.get(id) || null;
  }

  list() {
    return [...this.cache.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  present(bot, now = Date.now()) {
    const zone = timeZoneOf(this.store.settings);
    const live = Boolean(bot.conversationId && this.runs?.activeFor(bot.conversationId));
    return {
      id: bot.id,
      name: bot.name,
      job: bot.job,
      rules: bot.rules,
      conversationId: bot.conversationId,
      log: bot.log.map((line) => ({ id: line.id, at: line.at, text: line.text })),
      routines: bot.routines.map((routine) => ({
        id: routine.id,
        title: routine.title,
        instruction: routine.instruction,
        morningHour: routine.morningHour,
        everyHours: routine.everyHours,
        enabled: routine.enabled,
        createdAt: routine.createdAt,
        lastRunAt: routine.lastRunAt,
        nextRunAt: routine.enabled ? Math.min(nextSlot(now, zone, routine), routine.retry?.at ?? Infinity) : null,
        lastError: routine.lastError || '',
      })),
      live,
      createdAt: bot.createdAt,
      updatedAt: bot.updatedAt,
    };
  }

  about() {
    const settings = this.store.settings;
    return {
      name: settings.about?.name || '',
      timezone: settings.timezone || '',
      preferences: settings.about?.preferences || '',
    };
  }

  async create({ name, job, rules }) {
    const cleanName = clip(name, MAX_NAME);
    const cleanJob = clip(job, MAX_JOB);
    if (!cleanName) throw new HttpError(400, 'Give the bot a name.');
    if (!cleanJob) throw new HttpError(400, 'Give the bot one job.');
    if (this.cache.size >= MAX_BOTS) throw new HttpError(400, 'That is a lot of bots. Remove one first.');
    const voice = await resolveHomeVoice(this.store);
    const now = Date.now();
    const id = newId('b');
    const conv = this.store.createConversation({
      kind: 'chat',
      title: cleanName,
      botId: id,
      settings: cleanSettings('chat', { model: voice, terminal: false }),
      instructions: '',
    });
    const bot = {
      id,
      name: cleanName,
      job: cleanJob,
      rules: clip(rules, MAX_RULES),
      log: [],
      conversationId: conv.id,
      routines: [],
      createdAt: now,
      updatedAt: now,
    };
    this.cache.set(bot.id, bot);
    await this.store.saveConversation(conv);
    await this.save(bot);
    return bot;
  }

  async update(bot, patch) {
    if (patch.name !== undefined) {
      const name = clip(patch.name, MAX_NAME);
      if (!name) throw new HttpError(400, 'Give the bot a name.');
      bot.name = name;
    }
    if (patch.job !== undefined) {
      const job = clip(patch.job, MAX_JOB);
      if (!job) throw new HttpError(400, 'A bot has one job.');
      bot.job = job;
    }
    if (patch.rules !== undefined) bot.rules = clip(patch.rules, MAX_RULES);
    await this.#title(bot);
    await this.save(bot);
    return bot;
  }

  async syncName(id, title) {
    const bot = this.get(id);
    if (!bot) return;
    const name = clip(title, MAX_NAME);
    if (!name || name === bot.name) return;
    bot.name = name;
    await this.save(bot);
  }

  async delete(bot) {
    if (!bot || this.removed.has(bot.id)) return;
    this.removed.add(bot.id);
    this.cache.delete(bot.id);
    await this.#remove(bot.id);
    if (bot.conversationId) {
      this.runs?.activeFor(bot.conversationId)?.stop();
      await this.store.deleteConversation(bot.conversationId);
    }
    this.scheduler?.reschedule();
  }

  // The thread was deleted from the conversation list. Drop the bot record
  // and leave the conversation delete to the caller.
  async dropConversation(conv) {
    if (!conv?.botId) return;
    const bot = this.get(conv.botId);
    if (!bot || this.removed.has(bot.id)) return;
    this.removed.add(bot.id);
    this.cache.delete(bot.id);
    await this.#remove(bot.id);
    this.scheduler?.reschedule();
  }

  async remember(id, text, at = Date.now()) {
    const bot = typeof id === 'string' ? this.get(id) : id;
    if (!bot || this.removed.has(bot.id) || !this.cache.has(bot.id)) return null;
    const note = clip(text, MAX_NOTE);
    if (!note) return null;
    const line = { id: newId('l'), at, text: note };
    bot.log.push(line);
    if (bot.log.length > MAX_LOG) bot.log.splice(0, bot.log.length - MAX_LOG);
    await this.save(bot);
    return line;
  }

  async forget(bot, entryId) {
    const before = bot.log.length;
    bot.log = bot.log.filter((line) => line.id !== entryId);
    if (bot.log.length === before) return false;
    await this.save(bot);
    return true;
  }

  async addRoutine(bot, input) {
    if (bot.routines.length >= MAX_ROUTINES) throw new HttpError(400, 'That bot already has a lot of routines. Remove one first.');
    const title = clip(input?.title, MAX_NAME);
    const instruction = clip(input?.instruction, MAX_INSTRUCTION);
    if (!title) throw new HttpError(400, 'Name the routine.');
    if (!instruction) throw new HttpError(400, 'Say what the routine should do.');
    const host = this.store.settings.schedule || {};
    const routine = {
      id: newId('r'),
      title,
      instruction,
      morningHour: clamp(input?.morningHour === undefined ? host.morningHour : input.morningHour, 5, 10, 8),
      everyHours: clamp(input?.everyHours === undefined ? host.everyHours : input.everyHours, 3, 12, 4),
      enabled: input?.enabled !== false,
      createdAt: Date.now(),
      lastRunAt: null,
    };
    bot.routines.push(routine);
    await this.save(bot);
    this.scheduler?.reschedule();
    return routine;
  }

  async updateRoutine(bot, routineId, patch) {
    const routine = bot.routines.find((item) => item.id === routineId);
    if (!routine) return null;
    if (patch.title !== undefined) {
      const title = clip(patch.title, MAX_NAME);
      if (!title) throw new HttpError(400, 'Name the routine.');
      routine.title = title;
    }
    if (patch.instruction !== undefined) {
      const instruction = clip(patch.instruction, MAX_INSTRUCTION);
      if (!instruction) throw new HttpError(400, 'Say what the routine should do.');
      routine.instruction = instruction;
    }
    if (patch.morningHour !== undefined) routine.morningHour = clamp(patch.morningHour, 5, 10, 8);
    if (patch.everyHours !== undefined) routine.everyHours = clamp(patch.everyHours, 3, 12, 4);
    if (patch.enabled !== undefined) routine.enabled = Boolean(patch.enabled);
    await this.save(bot);
    this.scheduler?.reschedule();
    return routine;
  }

  async removeRoutine(bot, routineId) {
    const before = bot.routines.length;
    bot.routines = bot.routines.filter((item) => item.id !== routineId);
    if (bot.routines.length === before) return false;
    await this.save(bot);
    this.scheduler?.reschedule();
    return true;
  }

  async markRan(bot, routine, at) {
    routine.lastRunAt = at;
    routine.retry = null;
    await this.save(bot);
  }

  due(now, zone = timeZoneOf(this.store.settings)) {
    const out = [];
    for (const bot of this.cache.values()) {
      for (const routine of bot.routines) {
        if (!routine.enabled) continue;
        const slot = latestSlot(now, zone, routine);
        const since = routine.lastRunAt || routine.createdAt || 0;
        // A new routine does not catch up a slot that already passed. After
        // it has run once, a missed slot runs once, not once per missed hour.
        // One that failed is also due when its next try has come.
        if (slot != null && slot > since) out.push({ bot, routine, retry: false });
        else if (routine.retry && now >= routine.retry.at) out.push({ bot, routine, retry: true });
      }
    }
    return out;
  }

  anyDue(now, zone) {
    return this.due(now, zone).length > 0;
  }

  nextAt(now, zone = timeZoneOf(this.store.settings)) {
    let best = null;
    for (const bot of this.cache.values()) {
      for (const routine of bot.routines) {
        if (!routine.enabled) continue;
        const at = Math.min(nextSlot(now, zone, routine), routine.retry?.at ?? Infinity);
        if (best == null || at < best) best = at;
      }
    }
    return best;
  }

  // What this routine is allowed to see. Names of connections only.
  // The key file is not read here.
  contextFor(bot, routine, now = Date.now()) {
    const settings = this.store.settings;
    const zone = timeZoneOf(settings);
    return {
      system: routineSystem(bot),
      user: routineUser(bot, routine, {
        now,
        zone,
        settings,
        tasks: openTasks(this.tasks),
        accounts: accountsOf(this.store),
      }),
    };
  }

  promptFor(id) {
    const bot = this.get(id);
    if (!bot) return 'This bot has been removed. Say so, and do not take any action.';
    return chatSystem(bot, this.store.settings);
  }

  save(bot) {
    // A delete has to stay deleted. A routine that is still running holds the
    // object and will try to write it back when the model answers.
    if (!bot || this.removed.has(bot.id) || !this.cache.has(bot.id)) return Promise.resolve();
    bot.updatedAt = Date.now();
    return this.store.write(path.join('bots', `${bot.id}.json`), bot);
  }

  async #title(bot) {
    if (!bot.conversationId) return;
    const conv = await this.store.getConversation(bot.conversationId);
    if (!conv || conv.title === bot.name) return;
    conv.title = bot.name;
    await this.store.saveConversation(conv, { touch: false });
  }

  async #remove(id) {
    const file = path.join(this.store.dir, 'bots', `${id}.json`);
    // A save already queued has to finish, and then be removed. Otherwise the
    // rename lands after the unlink and the bot comes back on the next start.
    await (this.store.queues.get(file) || Promise.resolve()).catch(() => {});
    if (!this.removed.has(id)) return;
    await fsp.rm(file, { force: true });
  }
}

export function routineSystem(bot) {
  return [
    `You are ${bot.name}. You run on the owner's computer, inside Switchboard. You have one job: ${bot.job}`,
    '',
    'Your rules, which apply only to you:',
    bot.rules.trim() || '(none)',
    '',
    'This is a routine, a scheduled task. He did not just open the app.',
    '',
    'Call routine_report once.',
    '- needs_you false and an empty message when nothing needs him. No greeting, no recap, no "all clear".',
    '- needs_you true and a short message when something needs him.',
    '- memory is one short line for your own work log, or empty. Other bots do not see it. It does not change your rules.',
    '',
    'You may also call request_send, request_payment, or request_delete. Each one waits on his approval card. Do not say you already sent, paid, or deleted.',
    'Do only this one job. API keys stay in Switchboard\'s key file. That file is write-only. You cannot read it, and you must not ask him to paste a key.',
    'Do not invent email, calendar events, or anything that is not written in the user message. Mail and calendar are absent unless the message says an account of that kind is connected.',
  ].join('\n');
}

function chatSystem(bot, settings) {
  const zone = timeZoneOf(settings);
  return [
    `You are ${bot.name}. You run on the owner's computer, inside Switchboard. You have one job: ${bot.job}`,
    '',
    'Your rules, which apply only to you:',
    bot.rules.trim() || '(none)',
    '',
    aboutBlock(settings),
    '',
    'Your work log:',
    formatLog(bot, zone) || '(empty)',
    '',
    'Do that one job. If he asks for a different job, say this bot does not do that, and stop.',
    'A send, a payment, or a delete uses request_send, request_payment, or request_delete. Each one shows an approval card and waits for his yes. Do not say you already sent, paid, or deleted. Switchboard does not move money.',
    'API keys stay in Switchboard\'s key file. That file is write-only. You cannot read it, and you must not ask him to paste a key.',
    'To record something in your own work log, call remember with one short line. The log is yours. It is not shared with other bots, and it does not change your rules.',
  ].join('\n');
}

function routineUser(bot, routine, { now, zone, settings, tasks, accounts }) {
  const lines = [`Routine: ${routine.title}`, routine.instruction, '', aboutBlock(settings), '', 'Work log:', formatLog(bot, zone) || '(empty)', '', 'Open tasks:'];
  if (!tasks.length) lines.push('(none)');
  for (const task of tasks) {
    lines.push(`Task: ${task.title || 'Task'}`);
    lines.push(`Status: ${task.status}${task.projectTitle ? ` · project ${task.projectTitle}` : ''}`);
    if (task.summary) lines.push(`Summary: ${task.summary}`);
  }
  lines.push('', 'Connected accounts:');
  if (!accounts.length) lines.push('(none)');
  for (const account of accounts) lines.push(`- ${account.name} (${account.preset || account.type})`);
  const mail = accounts.some((account) => account.preset === 'gmail' || account.preset === 'mail');
  const calendar = accounts.some((account) => account.preset === 'calendar' || account.preset === 'gcal');
  lines.push(mail ? 'Mail: an account is connected. Only what is listed above is known about it.' : 'Mail: not connected.');
  lines.push(calendar ? 'Calendar: an account is connected. Only what is listed above is known about it.' : 'Calendar: not connected.');
  const parts = zonedParts(now, zone);
  lines.push('', `Local time: ${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')} ${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')} (${zone}).`);
  return lines.join('\n');
}

function aboutBlock(settings) {
  const name = (settings.about?.name || '').trim();
  const preferences = (settings.about?.preferences || '').trim();
  return ['About him (shared by every bot):', `Name: ${name || '(not set)'}`, `Timezone: ${timeZoneOf(settings)}`, `Preferences: ${preferences || '(none)'}`].join('\n');
}

function formatLog(bot, zone) {
  return bot.log
    .slice(-20)
    .map((line) => `- ${stamp(line.at, zone)}: ${line.text}`)
    .join('\n');
}

function stamp(at, zone) {
  const parts = zonedParts(at, zone);
  const pad = (n) => String(n).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

function openTasks(tasks) {
  return (tasks?.list?.() || []).filter((task) => task.status === 'running' || task.status === 'waiting');
}

function accountsOf(store) {
  const accounts = [];
  for (const provider of store.config.providers || []) {
    accounts.push({
      name: String(provider.name || ''),
      preset: String(provider.preset || ''),
      type: String(provider.type || ''),
    });
  }
  return accounts;
}

function normalize(raw) {
  const now = Date.now();
  const bot = {
    id: raw.id,
    name: clip(raw.name, MAX_NAME) || 'Bot',
    job: clip(raw.job, MAX_JOB) || 'One job',
    rules: clip(raw.rules, MAX_RULES),
    log: [],
    conversationId: typeof raw.conversationId === 'string' ? raw.conversationId : null,
    routines: [],
    notedOn: typeof raw.notedOn === 'string' ? raw.notedOn : '',
    createdAt: Number(raw.createdAt) || now,
    updatedAt: Number(raw.updatedAt) || now,
  };
  if (Array.isArray(raw.log)) {
    for (const line of raw.log) {
      if (!line || typeof line.text !== 'string') continue;
      const text = clip(line.text, MAX_NOTE);
      if (!text) continue;
      bot.log.push({ id: isId(line.id) ? line.id : newId('l'), at: Number(line.at) || now, text });
    }
    if (bot.log.length > MAX_LOG) bot.log = bot.log.slice(-MAX_LOG);
  }
  if (Array.isArray(raw.routines)) {
    for (const routine of raw.routines) {
      if (!isId(routine?.id)) continue;
      const title = clip(routine.title, MAX_NAME);
      const instruction = clip(routine.instruction, MAX_INSTRUCTION);
      if (!title || !instruction) continue;
      bot.routines.push({
        id: routine.id,
        title,
        instruction,
        morningHour: clamp(routine.morningHour, 5, 10, 8),
        everyHours: clamp(routine.everyHours, 3, 12, 4),
        enabled: routine.enabled !== false,
        createdAt: Number(routine.createdAt) || bot.createdAt,
        lastRunAt: Number(routine.lastRunAt) || null,
        pending: routinePending(routine.pending),
        retry: retryOf(routine.retry),
        lastError: typeof routine.lastError === 'string' ? routine.lastError : '',
      });
    }
  }
  return bot;
}

function routinePending(value) {
  if (!value || typeof value !== 'object') return null;
  const message = typeof value.message === 'string' ? value.message : '';
  const actions = Array.isArray(value.actions) ? value.actions : [];
  if (!message && !actions.length) return null;
  return { message, actions };
}

function clip(value, max) {
  return String(value || '').trim().slice(0, max);
}

function clamp(value, lo, hi, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}
