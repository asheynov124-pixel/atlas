// From a project thread, the coordinator starts one of three workers and the
// record names which one ran.
//
// Claude Code and Codex are the CLIs on this computer. This module starts
// them. It does not reimplement either product. Muse Wonder is one turn on
// the Meta Model API through the Muse connection Switchboard already has.
// Grok Build cloud agents are not started.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { newId } from './store.js';
import { listModels, streamModel, friendlyError, isAnthropicAddress, neverRan } from './providers.js';
import { SpendCeilingError } from './spend.js';
import { resolveCwd } from './terminal.js';

export const CLAUDE_CODE_MODEL = 'claude-opus-5-5';
export const CODEX_MODEL = 'gpt-6.2-sol';
export const MUSE_WONDER_MODEL = 'muse-wonder-1.0';

const MAX_TASK = 20_000;
const MAX_OUTPUT = 12_000;
const MAX_RECORDS = 200;
const DEFAULT_TIMEOUT_MS = 10 * 60_000;
// How long a worker's process group has to exit after SIGTERM before SIGKILL.
const DEFAULT_STOP_GRACE_MS = 2_000;
// How long after SIGKILL its output is still waited for.
const DRAIN_MS = 250;

// The prompt passed on the command line is ours. The owner's task goes on
// stdin, so a task that looks like a flag cannot start a cloud session.
const CLAUDE_ARGV_PROMPT = 'The task is on standard input. Carry it out in this working directory.';

const WORKERS = {
  'claude-code': {
    product: 'Claude Code',
    kind: 'cli',
    bin: 'claude',
    pin: CLAUDE_CODE_MODEL,
    series: /^claude-opus-5/,
  },
  codex: {
    product: 'Codex',
    kind: 'cli',
    bin: 'codex',
    pin: CODEX_MODEL,
    series: /^gpt-6\.2-sol/,
  },
  'muse-wonder': {
    product: 'Muse Wonder',
    kind: 'api',
    pin: MUSE_WONDER_MODEL,
    series: /^muse-wonder/,
  },
};

const DISPATCH_TOOL = {
  name: 'dispatch_worker',
  description:
    'Start one worker and record which one ran. "claude-code" runs Claude Code on this computer with the Anthropic API key, on Claude Opus 5.5. "codex" runs the Codex CLI on this computer with the OpenAI API key, on GPT-6.2 Sol, for ordinary repository work. Both wait for the owner to approve on the same card as a terminal command. Calling this tool does not start them. "muse-wonder" sends one turn to Muse Wonder on the Meta Model API, using the Wonder model the Muse connection lists. Do not pass any other worker. Grok Build cloud agents, Claude Code cloud, and Codex Cloud are not available.',
  input_schema: {
    type: 'object',
    properties: {
      worker: { type: 'string', description: 'One of claude-code, codex, muse-wonder.' },
      task: { type: 'string', description: 'What that worker should do.' },
    },
    required: ['worker', 'task'],
    additionalProperties: false,
  },
};

const REFUSAL =
  'This workspace starts Claude Code and Codex on this computer, and Muse Wonder as one turn on the Meta Model API. It does not start Grok Build cloud agents.';

export function pickModel(models, { pin, series }) {
  const list = Array.isArray(models) ? models : [];
  const exact = list.find((model) => model.id === pin);
  const seriesMatch = list.find((model) => series.test(model.id || ''));
  return (exact || seriesMatch)?.id || pin;
}

function commandExists(name) {
  if (name !== 'claude' && name !== 'codex') return false;
  return spawnSync('sh', ['-c', `command -v ${name}`], { stdio: 'ignore' }).status === 0;
}

function childEnv(extra) {
  const env = { TERM: 'dumb' };
  for (const key of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'SYSTEMROOT']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { ...env, ...extra };
}

function clip(text, max = MAX_OUTPUT) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max)}\n…` : value;
}

function findProvider(store, worker) {
  const providers = store.config.providers || [];
  if (worker === 'claude-code') {
    // Claude Code runs on the owner's Claude connection. A connection to some
    // other service that speaks the same format is not one.
    const claude = providers.filter((provider) => provider.type === 'anthropic');
    return claude.find((provider) => isAnthropicAddress(provider.baseUrl)) || claude.find((provider) => provider.preset === 'anthropic') || null;
  }
  if (worker === 'codex') {
    return (
      providers.find((provider) => provider.preset === 'openai') ||
      providers.find((provider) => provider.type === 'responses' && /api\.openai\.com/.test(provider.baseUrl || '')) ||
      null
    );
  }
  if (worker === 'muse-wonder') {
    return (
      providers.find((provider) => provider.preset === 'meta') ||
      providers.find((provider) => /api\.meta\.ai/.test(provider.baseUrl || '')) ||
      null
    );
  }
  return null;
}

function isRefused(name) {
  return /grok|cursor/.test(name) || name === 'cloud' || /(^|[-_])cloud($|[-_])/.test(name);
}

function refusedProduct(name) {
  if (name.includes('grok')) return 'Grok Build';
  if (name.includes('cursor')) return 'Cursor';
  return name;
}

export class Dispatch {
  constructor(store, deps = {}) {
    this.store = store;
    this.spawn = deps.spawn || spawn;
    this.which = deps.which || commandExists;
    this.listModels = deps.listModels || listModels;
    this.streamModel = deps.streamModel || streamModel;
    this.timeoutMs = deps.timeoutMs || DEFAULT_TIMEOUT_MS;
    this.stopGraceMs = deps.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
    this.kill = deps.kill || ((pid, signal) => process.kill(pid, signal));
    this.runs = deps.runs || null;
    this.spend = deps.spend || null;
    this.records = this.#load();
    this.closing = new AbortController();
    this.working = new Set();
  }

  // Stops the workers on this computer when the app stops, and waits for
  // their records. A worker does not carry on with nothing watching it.
  async close() {
    this.closing.abort();
    let timer;
    const longEnough = new Promise((resolve) => (timer = setTimeout(resolve, this.stopGraceMs + DRAIN_MS * 2)));
    await Promise.race([Promise.allSettled([...this.working]), longEnough]);
    clearTimeout(timer);
  }

  systemNote(conv) {
    if (!conv?.projectId) return '';
    if (conv.projectRole !== 'coordinator' && conv.projectRole !== 'thread') return '';
    return '\n\nYou can ask to start a worker on this computer with dispatch_worker. claude-code runs Claude Code locally with the Anthropic API key, on Claude Opus 5.5. codex runs the Codex CLI locally with the OpenAI API key, on GPT-6.2 Sol, for ordinary repository work. Neither starts until the owner approves it on the terminal approval card. A thread with the terminal off still does not run host commands on its own. muse-wonder sends one turn to Muse Wonder on the Meta Model API. The result names which one ran. Grok Build cloud agents are not a worker you can start.';
  }

  toolsFor(conv) {
    if (!conv?.projectId) return [];
    if (conv.projectRole !== 'coordinator' && conv.projectRole !== 'thread') return [];
    return [DISPATCH_TOOL];
  }

  handles(name) {
    return name === 'dispatch_worker';
  }

  list(projectId) {
    return this.records
      .filter((record) => record.projectId === projectId)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map(publicRecord);
  }

  async runTool(conv, run, call) {
    const base = { callId: call.id, name: call.name };
    if (!conv?.projectId) return { ...base, output: 'This conversation is not part of a project.', isError: true };
    if (call.invalid) return { ...base, output: 'Send an object with a "worker" string and a "task" string.', isError: true };
    const name = typeof call.input?.worker === 'string' ? call.input.worker.trim().toLowerCase() : '';
    const task = typeof call.input?.task === 'string' ? call.input.task.trim() : '';
    // Claude Code and Codex can edit files and run commands on this computer.
    // The model asking is not enough. The owner approves on the same card as a
    // terminal command, including when this thread has the terminal off.
    // An edited card does not become a shell command. Muse Wonder is an API turn.
    if (WORKERS[name]?.kind === 'cli' && task && task.length <= MAX_TASK) {
      const approval = await this.#approveHost(conv, run, call, WORKERS[name], task);
      if (!approval.ok) {
        const output = approval.output;
        await this.#save(blank({
          projectId: conv.projectId,
          conversationId: conv.id,
          worker: name,
          task,
          product: WORKERS[name].product,
          status: 'denied',
          ran: false,
          output,
        }));
        return { ...base, output, isError: true, meta: { command: approval.command, decision: 'denied', note: approval.note || '' } };
      }
    }
    const outcome = await this.start({
      projectId: conv.projectId,
      conversationId: conv.id,
      worker: call.input?.worker,
      task: call.input?.task,
      signal: run?.signal,
    });
    const spec = WORKERS[name];
    const meta = spec?.kind === 'cli'
      ? { command: `${spec.product}: ${task}`, decision: 'approved', exitCode: outcome.record?.exitCode ?? null, edited: false }
      : undefined;
    return { ...base, output: outcome.output, isError: outcome.isError, ...(meta ? { meta } : {}) };
  }

  // Parks until the owner presses Approve or Don't run. Nothing is spawned here.
  async #approveHost(conv, run, call, spec, task) {
    const command = `${spec.product}: ${task}`;
    if (!run || !this.runs?.waitForApproval) {
      return { ok: false, command, output: `${spec.product} did not start. It runs only after you approve it.` };
    }
    const reason = `${spec.product} runs on this computer and can edit files and run commands. Nothing starts until you approve.`;
    const approvalId = newId('a');
    run.emit('approval_request', { approvalId, callId: call.id, command, reason });
    const answer = await this.runs.waitForApproval(run, approvalId);
    const approved = answer?.decision === 'approve';
    run.emit('approval_resolved', { approvalId, callId: call.id, decision: approved ? 'approved' : 'denied', command });
    const worker = typeof call.input?.worker === 'string' ? call.input.worker.trim().toLowerCase() : '';
    const audit = { kind: 'ai_worker', conversation: conv.id, callId: call.id, approvalId, worker, proposed: command };
    if (!approved) {
      const note = typeof answer?.note === 'string' ? answer.note.trim() : '';
      await this.store.appendAudit({ ...audit, decision: 'denied', note });
      return { ok: false, command, note, output: `You declined to start ${spec.product}. Nothing ran.${note ? ` ${note}` : ''}` };
    }
    await this.store.appendAudit({ ...audit, decision: 'approved' });
    return { ok: true, command };
  }

  // The model tool already waits on the approval card. A signed-in request on
  // the published host has to use that same card before Claude Code or Codex starts.
  async openForSession(conv, { worker, task, hosted = false } = {}) {
    const parsed = parseWorkerRequest(worker, task);
    if (parsed.error) return parsed.error;
    const spec = WORKERS[parsed.name];
    if (hosted && spec?.kind === 'cli') return this.#awaitApproval(conv, parsed.name, parsed.prompt, spec);
    return this.start({ projectId: conv.projectId, conversationId: conv.id, worker: parsed.name, task: parsed.prompt });
  }

  async #awaitApproval(conv, name, prompt, spec) {
    if (!this.runs?.waitForApproval || !this.runs.start) {
      const output = `${spec.product} did not start. It runs only after you approve it.`;
      const record = await this.#save(blank({ projectId: conv.projectId, conversationId: conv.id, worker: name, task: prompt, product: spec.product, status: 'denied', ran: false, output }));
      return { isError: true, output, record: publicRecord(record) };
    }
    if (this.runs.activeFor?.(conv.id)) {
      return { isError: true, status: 409, output: 'That conversation is still working. Wait for it to finish.', record: null };
    }
    // Claim the conversation before the save yields. A second dispatch or a
    // chat turn in that gap must not start another run that this one can
    // still approve and launch.
    const run = this.runs.start(conv.id);
    const call = { id: newId('t'), name: 'dispatch_worker', input: { worker: name, task: prompt } };
    const msg = {
      id: newId('m'),
      role: 'assistant',
      content: `${spec.product} will not start until you approve.`,
      at: Date.now(),
      stop: 'tool',
      toolCalls: [call],
    };
    try {
      conv.messages.push(msg);
      await this.store.saveConversation(conv);
      run.emit('message_end', { message: msg });
      const approval = await this.#approveHost(conv, run, call, spec, prompt);
      const outcome = approval.ok
        ? await this.start({ projectId: conv.projectId, conversationId: conv.id, worker: name, task: prompt, signal: run.signal })
        : await this.#denied(conv, name, prompt, spec, approval);
      const toolMessage = {
        id: newId('m'),
        role: 'tool',
        results: [{
          callId: call.id,
          name: 'dispatch_worker',
          output: outcome.output,
          isError: Boolean(outcome.isError),
          meta: { command: `${spec.product}: ${prompt}`, decision: approval.ok ? 'approved' : 'denied', note: approval.note || '', edited: false, exitCode: outcome.record?.exitCode ?? null },
        }],
        at: Date.now(),
      };
      conv.messages.push(toolMessage);
      run.emit('tool_message', { message: toolMessage });
      await this.store.saveConversation(conv);
      return outcome;
    } finally {
      this.runs.finish(run);
    }
  }

  async #denied(conv, name, prompt, spec, approval) {
    const output = approval.output;
    const record = await this.#save(blank({
      projectId: conv.projectId,
      conversationId: conv.id,
      worker: name,
      task: prompt,
      product: spec.product,
      status: 'denied',
      ran: false,
      output,
    }));
    return { isError: true, output, record: publicRecord(record) };
  }

  async start({ projectId, conversationId, worker, task, signal }) {
    const parsed = parseWorkerRequest(worker, task);
    if (parsed.error) return parsed.error;
    const { name, prompt } = parsed;
    if (signal?.aborted) return { isError: true, output: 'The run was stopped before a worker started.', record: null };

    if (isRefused(name)) {
      const record = await this.#save(blank({ projectId, conversationId, worker: name, task: prompt, product: refusedProduct(name), status: 'refused', ran: false, output: REFUSAL }));
      return { isError: true, output: REFUSAL, record: publicRecord(record) };
    }

    const spec = WORKERS[name];
    if (!spec) {
      return { isError: true, status: 400, output: 'The workers are claude-code, codex, and muse-wonder.', record: null };
    }

    const provider = findProvider(this.store, name);
    if (!provider) {
      const output = missingConnection(name);
      const record = await this.#save(blank({ projectId, conversationId, worker: name, task: prompt, product: spec.product, status: 'failed', ran: false, output }));
      return { isError: true, output, record: publicRecord(record) };
    }

    let model;
    try {
      const listed = await this.listModels(provider);
      model = pickModel(listed.models, spec);
    } catch (err) {
      model = spec.pin;
    }

    if (spec.kind === 'api') return this.#muse({ projectId, conversationId, task: prompt, provider, model, signal });
    const work = this.#cli({ spec, projectId, conversationId, task: prompt, provider, model, signal });
    this.working.add(work);
    return work.finally(() => this.working.delete(work));
  }

  async #cli({ spec, projectId, conversationId, task, provider, model, signal }) {
    const key = apiKey(spec, provider);
    if (!key) {
      const output = missingKey(spec);
      const record = await this.#save(blank({ projectId, conversationId, worker: idOf(spec), task, product: spec.product, model, status: 'failed', ran: false, output }));
      return { isError: true, output, record: publicRecord(record) };
    }
    // What these programs spend cannot be read from here, so the ceiling is
    // kept by not starting one once the day has reached it.
    if (this.spend?.blocked()) {
      const output = `${spec.product} did not run. ${new SpendCeilingError(this.spend.ceiling()).message}`;
      const record = await this.#save(blank({ projectId, conversationId, worker: idOf(spec), task, product: spec.product, model, status: 'failed', ran: false, output }));
      return { isError: true, output, record: publicRecord(record) };
    }
    if (!this.which(spec.bin)) {
      const output = `${spec.product} did not run. The ${spec.bin} command is not installed on this computer.`;
      const record = await this.#save(blank({ projectId, conversationId, worker: idOf(spec), task, product: spec.product, model, status: 'failed', ran: false, output }));
      return { isError: true, output, record: publicRecord(record) };
    }

    const cwd = resolveCwd(this.store.settings.terminal?.cwd);
    const args = spec.bin === 'claude' ? claudeArgs(model) : codexArgs(model);
    const env = childEnv(workerKey(spec, provider, key));
    if (this.closing.signal.aborted) return { isError: true, output: `${spec.product} did not start. Switchboard was shutting down.`, record: null };
    const result = await runProcess(this.spawn, spec.bin, args, {
      cwd,
      env,
      stdin: task,
      signal,
      closing: this.closing.signal,
      timeoutMs: this.timeoutMs,
      stopGraceMs: this.stopGraceMs,
      kill: this.kill,
    });
    const ran = result.started;
    const status = ran && result.exitCode === 0 ? 'finished' : 'failed';
    const output = result.output.trim() || (ran ? `${spec.product} ran and printed nothing.` : result.output);
    const record = await this.#save(
      blank({
        projectId,
        conversationId,
        worker: idOf(spec),
        task,
        product: spec.product,
        model,
        status,
        ran,
        exitCode: result.exitCode,
        output: clip(output),
      }),
    );
    const lead = ran
      ? `${spec.product} ran on this computer (model ${model}).`
      : `${spec.product} did not run. ${output}`;
    return { isError: !ran || result.exitCode !== 0, output: `${lead}\n${clip(output, 8_000)}`.trim(), record: publicRecord(record) };
  }

  async #muse({ projectId, conversationId, task, provider, model, signal }) {
    if (!provider.apiKey) {
      const output = 'Muse Wonder did not run. Add an API key on the Muse connection.';
      const record = await this.#save(blank({ projectId, conversationId, worker: 'muse-wonder', task, product: 'Muse Wonder', model, status: 'failed', ran: false, output }));
      return { isError: true, output, record: publicRecord(record) };
    }
    let text = '';
    try {
      const request = { provider, model, messages: [{ role: 'user', content: task }], signal };
      for await (const ev of this.spend ? this.spend.meter(this.streamModel, request) : this.streamModel(request)) {
        if (ev.type === 'text') text += ev.text;
        if (ev.type === 'done' && ev.message?.text) text = ev.message.text;
      }
    } catch (err) {
      const ran = Boolean(text) || !neverRan(err);
      const why = signal?.aborted ? 'You stopped it.' : friendlyError(err);
      const partial = text.trim() ? `\nThis is what arrived:\n${text.trim()}` : '';
      const output = `Muse Wonder did not ${ran ? 'finish' : 'run'}. ${why}${partial}`;
      const record = await this.#save(blank({ projectId, conversationId, worker: 'muse-wonder', task, product: 'Muse Wonder', model, status: 'failed', ran, output: clip(output) }));
      return { isError: true, output: clip(output, 8_000), record: publicRecord(record) };
    }
    const output = text.trim() || 'Muse Wonder ran and printed nothing.';
    const record = await this.#save(
      blank({
        projectId,
        conversationId,
        worker: 'muse-wonder',
        task,
        product: 'Muse Wonder',
        model,
        status: 'finished',
        ran: true,
        output: clip(output),
      }),
    );
    return {
      isError: false,
      output: `Muse Wonder ran on the Meta Model API (model ${model}).\n${clip(output, 8_000)}`.trim(),
      record: publicRecord(record),
    };
  }

  #load() {
    try {
      const data = JSON.parse(fs.readFileSync(`${this.store.dir}/dispatches.json`, 'utf8'));
      return Array.isArray(data.records) ? data.records : [];
    } catch {
      return [];
    }
  }

  async #save(record) {
    this.records.push(record);
    if (this.records.length > MAX_RECORDS) this.records.splice(0, this.records.length - MAX_RECORDS);
    await this.store.write('dispatches.json', { records: this.records });
    return record;
  }
}

function parseWorkerRequest(worker, task) {
  const name = typeof worker === 'string' ? worker.trim().toLowerCase() : '';
  const prompt = typeof task === 'string' ? task.trim() : '';
  if (!name) return { error: { isError: true, status: 400, output: 'Name the worker: claude-code, codex, or muse-wonder.', record: null } };
  if (!prompt) return { error: { isError: true, status: 400, output: 'Send a task so the worker knows what to do.', record: null } };
  if (prompt.length > MAX_TASK) return { error: { isError: true, status: 400, output: 'That task is too long to send to a worker.', record: null } };
  return { name, prompt };
}

function idOf(spec) {
  return spec.bin === 'claude' ? 'claude-code' : spec.bin === 'codex' ? 'codex' : 'muse-wonder';
}

function apiKey(spec, provider) {
  if (provider.apiKey) return provider.apiKey;
  // This computer's own key is for Anthropic, not for another address.
  if (spec.bin === 'claude') return (isAnthropicAddress(provider.baseUrl) && process.env.ANTHROPIC_API_KEY) || '';
  if (spec.bin === 'codex') return process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY || '';
  return '';
}

// A key travels with the address of the connection it came from.
function workerKey(spec, provider, key) {
  if (spec.bin !== 'claude') return { CODEX_API_KEY: key };
  return { ANTHROPIC_API_KEY: key, ...(isAnthropicAddress(provider.baseUrl) ? {} : { ANTHROPIC_BASE_URL: provider.baseUrl }) };
}

function missingConnection(worker) {
  if (worker === 'claude-code') return 'Claude Code did not run. Add a Claude connection with an Anthropic API key. Claude Code on this computer uses that key.';
  if (worker === 'codex') return 'Codex did not run. Add an OpenAI connection with an API key. Codex on this computer uses that key.';
  return 'Muse Wonder did not run. Add a Muse connection. The turn uses the Wonder model that connection lists.';
}

function missingKey(spec) {
  if (spec.bin === 'claude') return 'Claude Code did not run. Add an Anthropic API key on the Claude connection. Claude Code on this computer uses that key.';
  return 'Codex did not run. Add an OpenAI API key on the OpenAI connection. Codex on this computer uses that key.';
}

function claudeArgs(model) {
  return ['--bare', '-p', CLAUDE_ARGV_PROMPT, '--model', model, '--output-format', 'text', '--allowedTools', 'Read,Edit,Bash', '--permission-prompts', 'none'];
}

function codexArgs(model) {
  return ['exec', '--model', model, '--sandbox', 'workspace-write', '-'];
}

function blank(fields) {
  const now = Date.now();
  return {
    id: newId('d'),
    projectId: fields.projectId,
    conversationId: fields.conversationId || null,
    worker: fields.worker,
    product: fields.product,
    model: fields.model || '',
    task: clip(fields.task, 2_000),
    status: fields.status,
    ran: Boolean(fields.ran),
    startedAt: now,
    finishedAt: now,
    exitCode: fields.exitCode ?? null,
    output: fields.output || '',
  };
}

function publicRecord(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    conversationId: record.conversationId,
    worker: record.worker,
    product: record.product,
    model: record.model || '',
    task: record.task,
    status: record.status,
    ran: Boolean(record.ran),
    startedAt: record.startedAt,
    finishedAt: record.finishedAt || null,
    exitCode: record.exitCode ?? null,
    excerpt: clip(record.output, 300),
  };
}

function runProcess(spawnImpl, bin, args, { cwd, env, stdin, signal, closing, timeoutMs, stopGraceMs = DEFAULT_STOP_GRACE_MS, kill }) {
  return new Promise((resolve) => {
    let child;
    try {
      // detached puts the worker in its own process group, so a stop can
      // reach the tools it has already spawned and not only the CLI itself.
      child = spawnImpl(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    } catch (err) {
      resolve({ started: false, exitCode: null, output: err.message });
      return;
    }
    let output = '';
    let started = true;
    let settled = false;
    let stopNote = '';
    let killTimer = null;
    const finish = (exitCode, extra) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      closing?.removeEventListener('abort', onClosing);
      resolve({ started, exitCode, output: `${output}${stopNote}${extra || ''}` });
    };
    // The record is written only after this promise resolves, and it resolves
    // on exit. A stop note is never saved while the group is still running.
    const requestStop = (note) => {
      if (settled || stopNote) return;
      stopNote = note;
      signalGroup(child, 'SIGTERM', kill);
      killTimer = setTimeout(() => {
        if (settled) return;
        signalGroup(child, 'SIGKILL', kill);
        // A program that left the worker's process group can still hold its
        // output open. The result does not wait for that program.
        killTimer = setTimeout(() => {
          child.stdout?.destroy?.();
          child.stderr?.destroy?.();
          finish(child.exitCode ?? null, '\n[a program it started may still be running]');
        }, DRAIN_MS);
      }, stopGraceMs);
    };
    const timer = setTimeout(() => requestStop('\n[stopped: the worker was still running]'), timeoutMs);
    const onAbort = () => requestStop('\n[stopped by the owner]');
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    const onClosing = () => requestStop('\n[stopped: Switchboard was shutting down]');
    closing?.addEventListener('abort', onClosing, { once: true });
    const collect = (buf) => {
      output += buf.toString('utf8');
      if (output.length > MAX_OUTPUT * 2) output = output.slice(-MAX_OUTPUT);
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    child.on('error', (err) => {
      started = false;
      finish(null, `\nCould not start ${bin}: ${err.message}`);
    });
    child.on('close', (code) => finish(code, ''));
    const input = child.stdin;
    if (input && typeof input.on === 'function') {
      // EPIPE is emitted when the worker closes the pipe. Without a listener
      // that error is not tied to this promise and can take down the server.
      input.on('error', () => {});
    }
    try {
      input?.write(stdin);
      input?.end();
    } catch {
      // A synchronous write failure is the same class of problem. The worker
      // is still tracked until it exits.
    }
  });
}

function signalGroup(child, signalName, killImpl) {
  const pid = child?.pid;
  const kill = killImpl || ((target, signal) => process.kill(target, signal));
  if (pid && process.platform !== 'win32') {
    try {
      kill(-pid, signalName);
      return;
    } catch {
      // The group is already gone. Fall through to the direct child.
    }
  }
  try {
    child.kill(signalName);
  } catch {
    // Already gone.
  }
}
