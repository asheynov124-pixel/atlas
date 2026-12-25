// A check on the host process: once in the morning, then again every few
// hours until evening. The timer only wakes to see whether a slot has
// arrived. Claude is called at a slot, not on a poll. A slot that was missed
// while the process was down is run once, not once per missed hour. A slot
// whose call failed is tried twice more, an hour apart, and then he is told.
import fs from 'node:fs';
import path from 'node:path';
import { friendlyError, streamModel } from './providers.js';
import { resolveHomeVoice } from './engine.js';
import { ACTION_TOOLS, REPORT_TOOL, ROUTINE_TOOL, actionText, isAction, validAction } from './actions.js';
import { SpendCeilingError, textTokens } from './spend.js';

export const DAY_LAST_HOUR = 20;
const MIN_EVERY_HOURS = 3;
const MAX_EVERY_HOURS = 12;
const WAKE_CAP_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 3;
// One call that never answers would hold every later check and routine.
const CALL_TIMEOUT_MS = 15 * 60 * 1000;
const NO_CLAUDE = 'There is no Claude connection to run it with. Add one in Connections.';

const CHECK_SYSTEM = `You are Claude, checking in on the owner's own computer. This is a scheduled check. He did not just ask you something.

Read the open tasks and the connected accounts in the user message. Message him only when something needs a decision, or would be worse if he missed it until the next check.

Call report_check once.
- needs_you false and an empty message when nothing needs him. No greeting, no recap, no "all clear".
- needs_you true and a short message when something needs him. Name the task and what you need from him.

You may also call request_send, request_payment, or request_delete when the check calls for one of those. Each one waits for his yes. Do not say you already sent, paid, or deleted. Do not invent email, calendar events, or anything that is not written in the user message. Mail and calendar are absent unless the message says an account of that kind is connected. Trading and moving money from an account that is not his stay off.`;

export function slotHours(schedule = {}) {
  const start = clamp(schedule.morningHour, 5, 10, 8);
  const step = clamp(schedule.everyHours, MIN_EVERY_HOURS, MAX_EVERY_HOURS, 4);
  const hours = [];
  for (let hour = start; hour <= DAY_LAST_HOUR; hour += step) hours.push(hour);
  return hours.length ? hours : [start];
}

export function nextSlot(now, timeZone, schedule) {
  return slotAt(now, timeZone, schedule, { future: true });
}

export function latestSlot(now, timeZone, schedule) {
  return slotAt(now, timeZone, schedule, { future: false });
}

export class Scheduler {
  constructor({ store, engine, tasks, projects, spend, bots = null, now = () => Date.now(), callTimeoutMs = CALL_TIMEOUT_MS }) {
    this.store = store;
    this.engine = engine;
    this.tasks = tasks;
    this.projects = projects;
    this.spend = spend;
    this.bots = bots;
    this.now = now;
    this.callTimeoutMs = callTimeoutMs;
    this.timer = null;
    this.armedFor = 0;
    this.armedHostAt = 0;
    this.checking = false;
    this.state = { lastCheckAt: null, conversationId: null, ceilingNotedOn: '', pending: null, retry: null, lastError: null, failureNotedOn: '' };
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(store.dir, 'scheduler.json'), 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.state.lastCheckAt = Number(parsed.lastCheckAt) || null;
        this.state.conversationId = typeof parsed.conversationId === 'string' ? parsed.conversationId : null;
        this.state.ceilingNotedOn = typeof parsed.ceilingNotedOn === 'string' ? parsed.ceilingNotedOn : '';
        this.state.pending = pendingOf(parsed.pending);
        this.state.retry = retryOf(parsed.retry);
        this.state.lastError = typeof parsed.lastError?.message === 'string' ? { at: Number(parsed.lastError.at) || 0, message: parsed.lastError.message } : null;
        this.state.failureNotedOn = typeof parsed.failureNotedOn === 'string' ? parsed.failureNotedOn : '';
      }
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[scheduler] could not read its state:', err.message);
    }
  }

  schedule() {
    return this.store.settings?.schedule || {};
  }

  zone() {
    return this.spend.zone();
  }

  nextCheckAt(now = this.now()) {
    return nextSlot(now, this.zone(), this.schedule());
  }

  catchUpDue(now = this.now()) {
    if (!this.state.lastCheckAt) return false;
    const slot = latestSlot(now, this.zone(), this.schedule());
    return slot != null && slot > this.state.lastCheckAt;
  }

  // A check or routine that failed, whose next try has come.
  retryDue(now = this.now()) {
    return Boolean(this.state.retry && now >= this.state.retry.at);
  }

  async start() {
    await this.reopenApprovals();
    const now = this.now();
    const host = this.catchUpDue(now) || this.retryDue(now);
    if (host || this.routineDue(now)) return this.tick({ host });
    this.arm();
    return false;
  }

  // Cards that were open when the last process stopped.
  async reopenApprovals() {
    const ids = [this.state.conversationId, ...(this.bots?.list() || []).map((bot) => bot.conversationId)];
    for (const id of ids) {
      if (!id) continue;
      try {
        const conv = await this.store.getConversation(id);
        if (conv) await this.engine.reopenApproval(conv);
      } catch (err) {
        console.error('[scheduler] approval', err.message || err);
      }
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  // A routine was added, removed, or switched. Wake now only when one is
  // already due. Otherwise point the same timer at the sooner slot.
  reschedule() {
    if (this.checking) return Promise.resolve(false);
    const now = this.now();
    if (this.routineDue(now)) return this.tick({ host: this.catchUpDue(now) || this.retryDue(now) });
    this.arm();
    return Promise.resolve(false);
  }

  routineDue(now = this.now()) {
    return Boolean(this.bots?.anyDue(now, this.zone()));
  }

  // The timer calls this. Waking early, or waking again before the next slot,
  // does not call Claude. A routine uses this same wake. It does not add a
  // second clock.
  onWake() {
    const now = this.now();
    const early = this.armedFor && now + 2000 < this.armedFor;
    const hostDue = this.catchUpDue(now) || this.retryDue(now) || (!early && this.armedHostAt && now + 2000 >= this.armedHostAt);
    const routineDue = this.routineDue(now) || this.hasRoutinePending();
    if (!hostDue && !routineDue) {
      this.arm();
      return Promise.resolve(false);
    }
    return this.tick({ host: hostDue });
  }

  arm() {
    clearTimeout(this.timer);
    const now = this.now();
    const slot = this.nextCheckAt(now);
    const hostAt = this.state.retry && this.state.retry.at < slot ? this.state.retry.at : slot;
    const routineAt = this.bots?.nextAt(now, this.zone()) ?? null;
    const at = routineAt != null && routineAt < hostAt ? routineAt : hostAt;
    this.armedFor = at;
    this.armedHostAt = hostAt;
    const delay = Math.min(Math.max(1000, at - now), WAKE_CAP_MS);
    this.timer = setTimeout(() => {
      this.onWake().catch((err) => console.error('[scheduler]', err.message || err));
    }, delay);
    this.timer.unref?.();
  }

  async tick({ host = false } = {}) {
    if (this.checking) return false;
    this.checking = true;
    try {
      if (host) await this.check();
      await this.flushRoutinePending();
      await this.runDueRoutines();
      return host;
    } finally {
      this.checking = false;
      this.arm();
    }
  }

  // An open approval keeps this thread's run alive. A check must not call the
  // model until that run can accept the message, or the call is paid for and
  // then dropped.
  threadBusy() {
    const id = this.state.conversationId;
    return Boolean(id && this.engine.runs.activeFor(id));
  }

  // The slot is used before the call is made, so a crash during a paid call
  // does not pay for it again. A call that fails books its own next try.
  async check() {
    const attempt = this.catchUpDue() ? 1 : (this.state.retry?.attempts || 0) + 1;
    this.state.lastCheckAt = this.now();
    this.state.retry = null;
    await this.saveState();
    const voice = await this.voice();
    if (!voice) return this.checkFailed(null, attempt, NO_CLAUDE, 'no-claude');
    if (this.threadBusy()) return { status: 'waiting' };
    if (this.state.pending) {
      const posted = await this.deliverPending(voice);
      if (!posted) return { status: 'waiting' };
    }
    if (this.spend.blocked()) {
      await this.noteCeiling(voice);
      return { status: 'ceiling' };
    }
    let done;
    try {
      done = await this.ask(voice);
    } catch (err) {
      if (err instanceof SpendCeilingError) {
        await this.noteCeiling(voice);
        return { status: 'ceiling' };
      }
      console.error('[scheduler]', err.message || err);
      return this.checkFailed(voice, attempt, friendlyError(err), 'error');
    }
    if (this.state.lastError) {
      this.state.lastError = null;
      await this.saveState();
    }
    const decision = decisionFrom(done);
    if (!decision.message && !decision.actions.length) return { status: 'quiet' };
    if (this.threadBusy() || !(await this.post(voice, decision.message, decision.actions))) {
      this.state.pending = { message: decision.message, actions: decision.actions };
      await this.saveState();
      return { status: 'waiting' };
    }
    return { status: 'sent', message: decision.message, actions: decision.actions.length };
  }

  async checkFailed(voice, attempt, message, status) {
    const now = this.now();
    this.state.lastError = { at: now, message };
    if (attempt < MAX_ATTEMPTS) this.state.retry = { attempts: attempt, at: now + RETRY_MS };
    await this.saveState();
    const day = this.spend.dayKey(now);
    if (voice && !this.state.retry && this.state.failureNotedOn !== day && !this.threadBusy()) {
      const told = await this.post(voice, `I could not run the scheduled check. I tried ${attempt} times. ${message}`, []);
      if (told) {
        this.state.failureNotedOn = day;
        await this.saveState();
      }
    }
    return { status };
  }

  // True once the message is on the thread. Anything else is worth keeping:
  // the answer it carries has been paid for.
  async post(voice, message, actions) {
    try {
      const delivered = await this.deliver(voice, message, actions);
      return Boolean(delivered?.conversation && !delivered.busy);
    } catch (err) {
      console.error('[scheduler] delivery', err.message || err);
      return false;
    }
  }

  async deliverPending(voice) {
    const pending = this.state.pending;
    if (!pending) return true;
    if (!(await this.post(voice, pending.message, pending.actions))) return false;
    this.state.pending = null;
    await this.saveState();
    return true;
  }

  hasRoutinePending() {
    if (!this.bots) return false;
    for (const bot of this.bots.list()) {
      if (bot.routines.some((routine) => routine.pending)) return true;
    }
    return false;
  }

  // A message that could not be posted is kept and delivered later, the same
  // way a check is, instead of asking the model again.
  async flushRoutinePending() {
    if (!this.bots) return;
    for (const bot of this.bots.list()) {
      for (const routine of bot.routines) {
        if (!routine.pending) continue;
        if (bot.conversationId && this.engine.runs?.activeFor(bot.conversationId)) continue;
        await this.postRoutine(bot, routine, routine.pending.message, routine.pending.actions);
      }
    }
  }

  // Every routine that is due runs on this wake, the one that has waited
  // longest first. An open card keeps its thread busy, and the bot's other
  // routines stay due until it is answered, so one thread never has two cards.
  async runDueRoutines() {
    if (!this.bots) return [];
    const waited = ({ routine }) => routine.lastRunAt || routine.createdAt || 0;
    const due = this.bots.due(this.now(), this.zone()).sort((a, b) => waited(a) - waited(b));
    const results = [];
    for (const item of due) {
      if (item.routine.pending) continue;
      if (item.bot.conversationId && this.engine.runs?.activeFor(item.bot.conversationId)) continue;
      const attempt = item.retry ? (item.routine.retry?.attempts || 0) + 1 : 1;
      await this.bots.markRan(item.bot, item.routine, this.now());
      let result;
      try {
        result = await this.runRoutine(item.bot, item.routine);
      } catch (err) {
        console.error('[scheduler] routine', err.message || err);
        result = { status: 'error', botId: item.bot.id, error: friendlyError(err) };
      }
      await this.recordRoutine(item.bot, item.routine, attempt, result);
      results.push(result);
    }
    return results;
  }

  // How the last try went, shown beside the routine. When no more tries are
  // coming, it is also said on the bot's thread, at most once a day.
  async recordRoutine(bot, routine, attempt, { status, error = '' }) {
    if (!this.bots.get(bot.id) || (!error && !routine.lastError)) return;
    const now = this.now();
    routine.lastError = error;
    if (error && status !== 'ceiling' && attempt < MAX_ATTEMPTS) routine.retry = { attempts: attempt, at: now + RETRY_MS };
    await this.bots.save(bot);
    const day = this.spend.dayKey(now);
    if (!error || routine.retry || bot.notedOn === day || this.engine.runs?.activeFor(bot.conversationId)) return;
    const note = `I could not run the routine “${routine.title}”. ${error}`;
    const delivered = await this.engine.deliverToBot({ content: note, conversationId: bot.conversationId });
    if (!delivered || delivered.busy) return;
    await finished(delivered.run);
    bot.notedOn = day;
    await this.bots.save(bot);
  }

  async runRoutine(bot, routine) {
    if (!this.bots.get(bot.id)) return { status: 'gone', botId: bot.id };
    const voice = await this.voiceFor(bot);
    if (!voice) return { status: 'no-claude', botId: bot.id, error: NO_CLAUDE };
    if (this.spend.blocked()) return { status: 'ceiling', botId: bot.id, error: this.ceilingText() };
    let done;
    try {
      done = await this.askBot(voice, bot, routine);
    } catch (err) {
      if (err instanceof SpendCeilingError) return { status: 'ceiling', botId: bot.id, error: this.ceilingText() };
      console.error('[scheduler] routine', err.message || err);
      return { status: 'error', botId: bot.id, error: friendlyError(err) };
    }
    if (!this.bots.get(bot.id)) return { status: 'gone', botId: bot.id };
    const decision = routineDecision(done);
    if (decision.memory) await this.bots.remember(bot, decision.memory, this.now());
    if (!this.bots.get(bot.id)) return { status: 'gone', botId: bot.id };
    if (!decision.message && !decision.actions.length) return { status: 'quiet', botId: bot.id };
    const posted = await this.postRoutine(bot, routine, decision.message, decision.actions);
    return { status: posted ? 'sent' : 'waiting', botId: bot.id, message: decision.message, actions: decision.actions.length };
  }

  async postRoutine(bot, routine, message, actions) {
    const keep = async () => {
      if (!this.bots.get(bot.id)) return false;
      routine.pending = { message, actions };
      await this.bots.save(bot);
      return false;
    };
    if (!this.bots.get(bot.id)) return false;
    if (bot.conversationId && this.engine.runs?.activeFor(bot.conversationId)) return keep();
    let delivered;
    try {
      delivered = await this.engine.deliverToBot({
        content: message,
        actions,
        conversationId: bot.conversationId,
      });
    } catch (err) {
      console.error('[scheduler] routine', err.message || err);
      return keep();
    }
    if (!delivered || delivered.busy) return keep();
    // With nothing to approve the thread is free again in a moment, and the
    // bot's next routine can use it on this same wake.
    if (!actions?.length) await finished(delivered.run);
    if (routine.pending) {
      routine.pending = null;
      await this.bots.save(bot);
    }
    return true;
  }

  async deliver(voice, content, actions) {
    const delivered = await this.engine.deliverBrief({
      voice,
      content,
      actions,
      conversationId: this.state.conversationId,
    });
    if (delivered?.conversation?.id && delivered.conversation.id !== this.state.conversationId) {
      this.state.conversationId = delivered.conversation.id;
      await this.saveState();
    }
    return delivered;
  }

  async voice() {
    try {
      return await resolveHomeVoice(this.store);
    } catch {
      return null;
    }
  }

  async ask(voice) {
    const provider = this.store.config.providers.find((item) => item.id === voice.providerId);
    if (!provider) throw new Error('The Claude connection this check would use is gone.');
    const messages = [{ role: 'user', content: await this.context() }];
    const tools = [REPORT_TOOL, ...ACTION_TOOLS];
    const hold = this.spend.beginCall({
      model: voice.id,
      inputTokens: textTokens({ system: CHECK_SYSTEM, messages, tools }),
      at: this.now(),
    });
    const signal = AbortSignal.timeout(this.callTimeoutMs);
    let done = null;
    try {
      for await (const ev of streamModel({
        provider,
        model: voice.id,
        system: CHECK_SYSTEM,
        messages,
        tools,
        nativeTools: false,
        signal,
        settings: this.store.settings,
      })) {
        if (ev.type === 'done') done = ev.message;
      }
      if (!done) throw new Error('Claude did not answer.');
    } catch (err) {
      this.spend.release(hold);
      throw signal.aborted ? new Error('Claude did not answer in time.') : err;
    }
    if (done?.usage) {
      await this.spend.settle(hold, {
        model: done.servedBy || voice.id,
        provider: provider.name,
        usage: done.usage,
        at: this.now(),
      }).catch((err) => {
        console.error('[spend]', err.message);
      });
    } else {
      this.spend.release(hold);
    }
    return done;
  }

  async voiceFor(bot) {
    const conv = bot?.conversationId ? await this.store.getConversation(bot.conversationId) : null;
    const model = conv?.settings?.model;
    if (model?.id && this.store.config.providers.some((item) => item.id === model.providerId)) return model;
    return this.voice();
  }

  async askBot(voice, bot, routine) {
    const provider = this.store.config.providers.find((item) => item.id === voice.providerId);
    if (!provider) throw new Error('The Claude connection this bot would use is gone.');
    const prompt = this.bots.contextFor(bot, routine, this.now());
    const messages = [{ role: 'user', content: prompt.user }];
    const tools = [ROUTINE_TOOL, ...ACTION_TOOLS];
    const hold = this.spend.beginCall({
      model: voice.id,
      inputTokens: textTokens({ system: prompt.system, messages, tools }),
      at: this.now(),
    });
    const signal = AbortSignal.timeout(this.callTimeoutMs);
    let done = null;
    try {
      for await (const ev of streamModel({
        provider,
        model: voice.id,
        system: prompt.system,
        messages,
        tools,
        nativeTools: false,
        signal,
        settings: this.store.settings,
      })) {
        if (ev.type === 'done') done = ev.message;
      }
      if (!done) throw new Error('Claude did not answer.');
    } catch (err) {
      this.spend.release(hold);
      throw signal.aborted ? new Error('Claude did not answer in time.') : err;
    }
    if (done?.usage) {
      await this.spend.settle(hold, {
        model: done.servedBy || voice.id,
        provider: provider.name,
        usage: done.usage,
        at: this.now(),
      }).catch((err) => {
        console.error('[spend]', err.message);
      });
    } else {
      this.spend.release(hold);
    }
    return done;
  }

  async context() {
    const tasks = (this.tasks?.list?.() || []).filter((task) => task.status === 'running' || task.status === 'waiting');
    const lines = ['Open tasks:'];
    if (!tasks.length) lines.push('(none)');
    for (const task of tasks) {
      lines.push(`Task: ${task.title || 'Task'}`);
      lines.push(`Status: ${task.status}${task.projectTitle ? ` · project ${task.projectTitle}` : ''}`);
      if (task.summary) lines.push(`Summary: ${task.summary}`);
      if (task.waitingOn) lines.push(`Waiting on: ${task.waitingOn}`);
    }
    lines.push('', 'Connected accounts:');
    const providers = this.store.config.providers || [];
    if (!providers.length) lines.push('(none)');
    for (const provider of providers) {
      const signedIn = provider.apiKey ? ', signed in' : provider.type === 'anthropic' ? ', this computer’s sign-in or a key' : '';
      lines.push(`- ${provider.name} (${provider.preset || provider.type})${signedIn}`);
    }
    const mail = providers.some((provider) => provider.preset === 'gmail' || provider.preset === 'mail');
    const calendar = providers.some((provider) => provider.preset === 'calendar' || provider.preset === 'gcal');
    lines.push(mail ? 'Mail: an account is connected. Only what is listed above is known about it.' : 'Mail: not connected.');
    lines.push(calendar ? 'Calendar: an account is connected. Only what is listed above is known about it.' : 'Calendar: not connected.');
    const parts = zonedParts(this.now(), this.zone());
    const morning = parts.hour === clamp(this.schedule().morningHour, 5, 10, 8);
    lines.push('', `Local time: ${parts.year}-${parts.month}-${parts.day} ${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')} (${this.zone()}).`);
    lines.push(morning ? 'This is the morning check.' : 'This is a later check the same day.');
    const prior = await this.priorMessage();
    if (prior) lines.push('', 'You already told him:', prior, 'Do not repeat it unless something new needs him.');
    return lines.join('\n');
  }

  async priorMessage() {
    if (!this.state.conversationId) return '';
    const conv = await this.store.getConversation(this.state.conversationId);
    const last = [...(conv?.messages || [])].reverse().find((message) => message.role === 'assistant' && typeof message.content === 'string' && message.content.trim());
    if (!last) return '';
    const results = conv.messages.slice(conv.messages.indexOf(last) + 1).find((message) => message.role === 'tool')?.results || [];
    const asked = (last.toolCalls || []).filter((call) => isAction(call.name)).map((call) => {
      const answer = results.find((result) => result.callId === call.id)?.output || 'He has not answered yet.';
      return `You asked for his yes to ${call.name.replace('request_', '')}: ${actionText(call).slice(0, 300)}\n${answer.slice(0, 300)}`;
    });
    return [last.content.trim().slice(0, 500), ...asked].join('\n');
  }

  ceilingText() {
    return `Today's API spend has reached the ceiling ($${this.spend.ceiling().toFixed(2)}). You can raise it in Settings.`;
  }

  async noteCeiling(voice) {
    const day = this.spend.dayKey(this.now());
    if (this.state.ceilingNotedOn === day) return;
    if (this.threadBusy()) return;
    const ceiling = this.spend.ceiling();
    const told = await this.post(
      voice,
      `Today's API spend has reached the ceiling ($${ceiling.toFixed(2)}), so I did not run this check. You can raise it in Settings.`,
      [],
    );
    if (!told) return;
    this.state.ceilingNotedOn = day;
    await this.saveState();
  }

  saveState() {
    return this.store.write('scheduler.json', this.state);
  }
}

function finished(run) {
  if (!run || run.done) return Promise.resolve();
  return new Promise((resolve) => run.subscribe((event) => event.type === 'done' && resolve()));
}

export function retryOf(value) {
  const attempts = Number(value?.attempts);
  const at = Number(value?.at);
  return attempts > 0 && at > 0 ? { attempts, at } : null;
}

function pendingOf(value) {
  if (!value || typeof value !== 'object') return null;
  const message = typeof value.message === 'string' ? value.message : '';
  const actions = Array.isArray(value.actions) ? value.actions : [];
  if (!message && !actions.length) return null;
  return { message, actions };
}

function routineDecision(done) {
  const calls = Array.isArray(done?.toolCalls) ? done.toolCalls : [];
  const report = calls.find((call) => call.name === 'routine_report' && !call.invalid);
  const needs = report?.input?.needs_you === true;
  const message = needs && typeof report.input.message === 'string' ? report.input.message.trim() : '';
  const memory = typeof report?.input?.memory === 'string' ? report.input.memory.trim().slice(0, 400) : '';
  const actions = calls.filter((call) => validAction(call));
  return { message, actions, memory };
}

function decisionFrom(done) {
  const calls = Array.isArray(done?.toolCalls) ? done.toolCalls : [];
  const report = calls.find((call) => call.name === 'report_check' && !call.invalid);
  const needs = report?.input?.needs_you === true;
  const message = needs && typeof report.input.message === 'string' ? report.input.message.trim() : '';
  const actions = calls.filter((call) => validAction(call));
  return { message, actions };
}

function slotAt(now, timeZone, schedule, { future }) {
  const hours = slotHours(schedule);
  const parts = zonedParts(now, timeZone);
  const today = hours
    .map((hour) => zonedTimeToUtc(parts.year, parts.month, parts.day, hour, 0, timeZone))
    .filter((at) => (future ? at > now : at <= now));
  if (today.length) return future ? today[0] : today[today.length - 1];
  const shift = future ? 1 : -1;
  const day = shiftDay(parts.year, parts.month, parts.day, shift);
  const hour = future ? hours[0] : hours[hours.length - 1];
  return zonedTimeToUtc(day.year, day.month, day.day, hour, 0, timeZone);
}

export function zonedParts(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

export function zonedTimeToUtc(year, month, day, hour, minute, timeZone) {
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 4; i += 1) {
    const parts = zonedParts(utc, timeZone);
    const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const target = Date.UTC(year, month - 1, day, hour, minute, 0);
    const delta = target - shown;
    utc += delta;
    if (delta === 0) break;
  }
  return utc;
}

function shiftDay(year, month, day, by) {
  const utc = new Date(Date.UTC(year, month - 1, day + by));
  return { year: utc.getUTCFullYear(), month: utc.getUTCMonth() + 1, day: utc.getUTCDate() };
}

function clamp(value, lo, hi, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}
