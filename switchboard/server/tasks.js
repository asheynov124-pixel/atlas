// A task is one piece of project work running on this computer. The browser
// is only a window onto it: closing the window drops that window's event
// stream and leaves the run in server/runs.js going. On a Mac the launchd
// service is what keeps this process up, so the work continues there. A
// finished reply is saved into the project library.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId, isId } from './store.js';
import { HttpError } from './engine.js';

const STATUSES = ['running', 'waiting', 'finished', 'stopped', 'failed'];
const MAX_TITLE = 120;
const MAX_SUMMARY = 200;
const MAX_WAITING = 1_000;
const MAX_FILE = 400_000;

export class TaskStore {
  constructor(store) {
    this.store = store;
    this.engine = null;
    this.runs = null;
    this.projects = null;
    this.cache = new Map();
    this.watched = new Set();
    this.ready = Promise.resolve();
    fs.mkdirSync(path.join(store.dir, 'tasks'), { recursive: true, mode: 0o700 });
    this.#load();
  }

  attach({ engine, runs, projects }) {
    this.engine = engine;
    this.runs = runs;
    this.projects = projects;
    this.ready = this.recover().catch((err) => console.error('[tasks]', err.message || err));
    return this.ready;
  }

  #load() {
    const dir = path.join(this.store.dir, 'tasks');
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const task = normalize(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
        if (isId(task.id)) this.cache.set(task.id, task);
      } catch (err) {
        console.error(`[tasks] skipping unreadable task ${name}: ${err.message}`);
      }
    }
  }

  get(id) {
    return this.cache.get(id) || null;
  }

  forRun(runId) {
    if (!runId) return null;
    for (const task of this.cache.values()) {
      if (!task.dropped && task.runId === runId) return task;
    }
    return null;
  }

  list() {
    return [...this.cache.values()]
      .filter((task) => !task.dropped)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((task) => this.present(task));
  }

  present(task) {
    const project = this.projects?.get(task.projectId);
    const file = task.fileId ? project?.library?.find((item) => item.id === task.fileId) : null;
    const own = task.runId ? this.runs?.get?.(task.runId) : null;
    const live = Boolean(own && !own.done);
    return {
      id: task.id,
      title: task.title,
      projectId: task.projectId,
      projectTitle: project?.title || '',
      convId: task.convId,
      status: task.status,
      summary: task.summary || '',
      waitingOn: task.status === 'waiting' ? task.waitingOn || '' : '',
      approvalId: task.status === 'waiting' ? task.approvalId : null,
      fileId: file?.id || null,
      fileName: file?.name || null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      live,
    };
  }

  // Called when a project conversation starts a run. The record is on disk
  // before the model is asked, so the Tasks list can show it with no browser attached.
  open(conv, run) {
    if (!conv?.projectId) return null;
    const project = this.projects?.get(conv.projectId);
    if (!project || !run) return null;
    const now = Date.now();
    const task = {
      id: newId('k'),
      title: cleanTitle(conv.title) || 'Task',
      projectId: project.id,
      convId: conv.id,
      runId: run.id,
      status: 'running',
      summary: '',
      waitingOn: '',
      approvalId: null,
      fileId: null,
      replyFrom: Number.isInteger(run.replyFrom) ? run.replyFrom : null,
      createdAt: now,
      updatedAt: now,
      dropped: false,
    };
    this.cache.set(task.id, task);
    this.watch(task, run);
    return task;
  }

  watch(task, run) {
    if (!task || !run || task.dropped || this.watched.has(run.id)) return;
    this.watched.add(run.id);
    task.runId = run.id;
    run.taskId = task.id;
    if (Number.isInteger(run.replyFrom)) task.replyFrom = run.replyFrom;
    void this.save(task);
    run.subscribe((event) => this.#onEvent(task, event));
  }

  #onEvent(task, event) {
    if (task.dropped || task.status === 'finished' || task.status === 'stopped' || task.status === 'failed') return;
    if (event.type === 'user_message' && !event.data.message?.report) {
      const line = firstLine(event.data.message?.content);
      if (line && !task.summary) task.summary = line.slice(0, MAX_SUMMARY);
      void this.save(task);
    } else if (event.type === 'title' && event.data.title) {
      const title = cleanTitle(event.data.title);
      if (title) {
        task.title = title;
        void this.save(task);
      }
    } else if (event.type === 'approval_request') {
      task.status = 'waiting';
      task.approvalId = event.data.approvalId || null;
      task.waitingOn = String(event.data.command || 'A command is waiting for your approval.').slice(0, MAX_WAITING);
      void this.save(task);
    } else if (event.type === 'approval_resolved' && task.status === 'waiting') {
      task.status = 'running';
      task.approvalId = null;
      task.waitingOn = '';
      void this.save(task);
    }
  }

  // The engine calls this after the conversation is saved and before the run
  // is marked done, so a caller that sees the run finish also sees the file.
  async settle(conv, run) {
    const task = this.forRun(run?.id);
    if (!task || task.dropped) return;
    await this.#complete(task, conv, { stopped: Boolean(run?.signal?.aborted), failed: failureOf(conv, run), replyFrom: run?.replyFrom });
  }

  async #complete(task, conv, { stopped, failed = null, replyFrom } = {}) {
    if (task.dropped || task.status === 'finished' || task.status === 'stopped' || task.status === 'failed') return;
    task.approvalId = null;
    const failure = stopped ? null : failed || failureOf(conv, null);
    if (stopped) {
      task.status = 'stopped';
      task.waitingOn = '';
      if (!task.summary) task.summary = 'Stopped.';
      await this.save(task);
      return;
    }
    if (failure) {
      task.status = 'failed';
      task.waitingOn = '';
      task.summary = String(failure).slice(0, MAX_SUMMARY);
      await this.save(task);
      return;
    }
    const from = Number.isInteger(replyFrom) ? replyFrom : task.replyFrom;
    const text = replyText(conv, from);
    const line = firstLine(text);
    const project = conv?.projectId ? this.projects?.get(conv.projectId) : null;
    if (text && project) {
      const seen = conv.projectSeen;
      const before = project.revision;
      const body = text.length > MAX_FILE ? text.slice(0, MAX_FILE) : text;
      const file = await this.#libraryFile(project, conv, task, body);
      if (!file) return;
      task.fileId = file.id;
      // Filing this reply is not news to the thread that wrote it. A memory,
      // instruction, or library change from another thread during the run
      // is still unseen, and the next message has to include it.
      if (seen === before) {
        conv.projectSeen = project.revision;
        await this.store.saveConversation(conv);
      }
    }
    task.status = 'finished';
    task.waitingOn = '';
    if (line) task.summary = line.slice(0, MAX_SUMMARY);
    await this.save(task);
  }

  async start({ projectId, title, brief } = {}) {
    if (!this.projects || !this.engine) throw new HttpError(500, 'Tasks are not ready yet.');
    const project = this.projects.get(projectId);
    if (!project) throw new HttpError(404, 'That project no longer exists.');
    const opening = typeof brief === 'string' ? brief.trim() : '';
    if (!opening) throw new HttpError(400, 'Say what the task should do.');
    const started = await this.projects.addThread(project, { title, brief: opening });
    const task = this.forRun(started.runId);
    if (!task) throw new HttpError(500, 'The task did not start.');
    return task;
  }

  stop(id) {
    const task = this.cache.get(id);
    if (!task || task.dropped) return false;
    const run = task.runId ? this.runs?.get(task.runId) : null;
    if (run && !run.done) {
      run.stop();
      return true;
    }
    if (task.status === 'running' || task.status === 'waiting') {
      task.status = 'stopped';
      task.waitingOn = '';
      task.approvalId = null;
      if (!task.summary) task.summary = 'Stopped.';
      void this.save(task);
    }
    return true;
  }

  dropProject(projectId) {
    const pending = [];
    for (const task of [...this.cache.values()]) {
      if (task.projectId !== projectId) continue;
      task.dropped = true;
      this.cache.delete(task.id);
      pending.push(this.#unlink(task.id));
    }
    return Promise.all(pending);
  }

  // A process start (the Mac service coming back) continues a task whose
  // reply was still open. Closing the browser does not come through here.
  async recover() {
    const pending = [...this.cache.values()].filter((task) => !task.dropped && (task.status === 'running' || task.status === 'waiting'));
    for (const task of pending) {
      if (task.dropped) continue;
      const conv = await this.store.getConversation(task.convId);
      if (!conv) {
        task.status = 'stopped';
        task.waitingOn = '';
        task.approvalId = null;
        task.summary = task.summary || 'The conversation is gone.';
        await this.save(task);
        continue;
      }
      const live = this.runs?.activeFor?.(conv.id);
      if (live) {
        this.watch(task, live);
        continue;
      }
      if (conv.kind !== 'chat' || !this.engine) {
        task.status = 'stopped';
        task.waitingOn = '';
        task.approvalId = null;
        task.summary = 'This computer restarted before that reply finished. Open the conversation to continue.';
        await this.save(task);
        continue;
      }
      task.approvalId = null;
      task.waitingOn = '';
      task.status = 'running';
      let resumed = null;
      try {
        resumed = await this.engine.continue(conv, task);
      } catch (err) {
        task.status = 'stopped';
        task.summary = err.message || 'The task could not continue.';
        await this.save(task);
        continue;
      }
      // A message that started while the model list was loading owns the
      // conversation. This task does not take that run, and it does not start another.
      if (resumed && resumed.taskId !== task.id && resumed.id !== task.runId) {
        task.status = 'stopped';
        task.waitingOn = '';
        task.approvalId = null;
        if (!task.summary) task.summary = 'A newer reply is already running in this conversation.';
        await this.save(task);
        continue;
      }
      if (!resumed) {
        try {
          await this.#finishSavedRun(task, conv);
        } catch (err) {
          console.error('[tasks] recover:', err.message);
          if (task.status === 'running' || task.status === 'waiting') {
            task.status = 'failed';
            task.waitingOn = '';
            task.approvalId = null;
            task.summary = String(err.message || 'The reply could not be saved to the library.').slice(0, MAX_SUMMARY);
          }
          try {
            await this.save(task);
          } catch (saveErr) {
            console.error('[tasks] recover:', saveErr.message);
          }
        }
      }
    }
  }

  // continue() returns null when the saved chat is not waiting on the model.
  // That is not proof this task's reply finished. File only an assistant
  // message from this run, and do not write the library file a second time.
  async #finishSavedRun(task, conv) {
    const from = Number.isInteger(task.replyFrom) ? task.replyFrom : null;
    const own = from === null ? null : [...(conv.messages || []).slice(from)].reverse().find((item) => item.role === 'assistant');
    if (!own) {
      task.status = 'stopped';
      task.waitingOn = '';
      task.approvalId = null;
      if (!task.summary) task.summary = 'This computer restarted before that reply was saved.';
      await this.save(task);
      return;
    }
    await this.#complete(task, conv, { stopped: false, replyFrom: from });
  }

  // The library file may already be on disk from a task whose status never got saved.
  async #libraryFile(project, conv, task, body) {
    const name = fileName(task.title);
    const candidates = [];
    if (task.fileId) {
      const known = project.library.find((item) => item.id === task.fileId);
      if (known) candidates.push(known);
    }
    const prior = [...project.library].reverse().find((item) => item.name === name && item.sourceThreadId === conv.id && item.id !== task.fileId);
    if (prior) candidates.push(prior);
    const fail = async (err) => {
      console.error('[tasks] library:', err.message);
      task.status = 'failed';
      task.waitingOn = '';
      task.fileId = null;
      task.summary = String(err.message || 'The reply could not be saved to the library.').slice(0, MAX_SUMMARY);
      await this.save(task);
      return null;
    };
    for (const item of candidates) {
      let found = null;
      try {
        found = await this.projects.readFile(project, item.id);
      } catch (err) {
        return fail(err);
      }
      if (found?.text === body) return item;
    }
    try {
      return await this.projects.addFile(project, {
        name,
        text: body,
        kind: 'artifact',
        sourceThreadId: conv.id,
      });
    } catch (err) {
      return fail(err);
    }
  }

  save(task) {
    if (!task || task.dropped) return Promise.resolve();
    task.updatedAt = Date.now();
    const id = task.id;
    return this.store.write(this.#rel(id), publicRecord(task)).then(() => {
      if (task.dropped) return this.#unlink(id);
    });
  }

  async #unlink(id) {
    const rel = this.#rel(id);
    const file = path.join(this.store.dir, rel);
    await (this.store.queues.get(file) || Promise.resolve()).catch(() => {});
    await fsp.rm(file, { force: true });
  }

  #rel(id) {
    return path.join('tasks', `${id}.json`);
  }
}

function publicRecord(task) {
  return {
    id: task.id,
    title: task.title,
    projectId: task.projectId,
    convId: task.convId,
    runId: task.runId,
    status: task.status,
    summary: task.summary || '',
    waitingOn: task.waitingOn || '',
    approvalId: task.approvalId || null,
    fileId: task.fileId || null,
    replyFrom: Number.isInteger(task.replyFrom) ? task.replyFrom : null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function normalize(task) {
  task.title = cleanTitle(task.title) || 'Task';
  task.summary = typeof task.summary === 'string' ? task.summary : '';
  task.waitingOn = typeof task.waitingOn === 'string' ? task.waitingOn : '';
  task.status = STATUSES.includes(task.status) ? task.status : 'running';
  task.approvalId = task.approvalId || null;
  task.fileId = task.fileId || null;
  task.runId = task.runId || null;
  task.replyFrom = Number.isInteger(task.replyFrom) ? task.replyFrom : null;
  task.createdAt = Number(task.createdAt) || Date.now();
  task.updatedAt = Number(task.updatedAt) || task.createdAt;
  task.dropped = false;
  return task;
}

function cleanTitle(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
}

function firstLine(value) {
  return String(value || '').split('\n').find((line) => line.trim())?.trim() || '';
}

function failureOf(conv, run) {
  if (run?.signal?.aborted) return null;
  if (run?.failed) return run.failMessage || 'The reply failed.';
  const last = [...(conv?.messages || [])].reverse().find((item) => item.role === 'assistant');
  if (last?.stop === 'error' || last?.error) return last.error || 'The reply failed.';
  return null;
}

function replyText(conv, replyFrom) {
  if (!Number.isInteger(replyFrom)) return '';
  const messages = conv?.messages || [];
  const message = [...messages.slice(Math.max(0, replyFrom))].reverse().find((item) => item.role === 'assistant');
  if (!message || typeof message.content !== 'string') return '';
  return message.content.trim();
}

function fileName(title) {
  const base = cleanTitle(title).replace(/[/\\]/g, ' ').trim() || 'task';
  return /\.[A-Za-z0-9]{1,8}$/.test(base) ? base : `${base}.md`;
}
