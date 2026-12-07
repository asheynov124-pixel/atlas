// A run is one piece of model work in flight (a reply, a duet round). It
// keeps a numbered event log so a browser that reloads or loses its
// connection can pick up exactly where it left off.
//
// Closing the browser only drops that listener. It does not stop the run.
// The process keeps the work going. On a Mac that process is the launchd
// service from scripts/install-mac.sh. A task record (server/tasks.js) is
// what the Tasks list reads after the window is gone.
import { newId } from './store.js';

const KEEP_AFTER_DONE_MS = 3 * 60_000;

export class Run {
  constructor(convId) {
    this.id = newId('r');
    this.convId = convId;
    this.events = [];
    this.listeners = new Set();
    this.controller = new AbortController();
    this.done = false;
  }

  get signal() {
    return this.controller.signal;
  }

  emit(type, data = {}) {
    const event = { id: this.events.length + 1, type, data };
    this.events.push(event);
    for (const listener of this.listeners) listener(event);
    return event;
  }

  // Replays everything after `afterId`, then delivers new events live.
  // The returned function drops this listener only. The run keeps going.
  subscribe(listener, afterId = 0) {
    for (const event of this.events) {
      if (event.id > afterId) listener(event);
    }
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  stop() {
    this.controller.abort();
  }
}

export class RunRegistry {
  constructor() {
    this.runs = new Map();
    this.byConversation = new Map();
    this.approvals = new Map();
  }

  activeFor(convId) {
    const run = this.runs.get(this.byConversation.get(convId));
    return run && !run.done ? run : null;
  }

  get(id) {
    return this.runs.get(id) || null;
  }

  start(convId) {
    const run = new Run(convId);
    this.runs.set(run.id, run);
    this.byConversation.set(convId, run.id);
    return run;
  }

  finish(run) {
    if (run.done) return;
    run.done = true;
    run.emit('done');
    for (const [id, pending] of this.approvals) {
      if (pending.run === run) this.resolveApproval(id, { decision: 'deny', note: 'The run ended before a decision was made.' });
    }
    setTimeout(() => {
      this.runs.delete(run.id);
      if (this.byConversation.get(run.convId) === run.id) this.byConversation.delete(run.convId);
    }, KEEP_AFTER_DONE_MS).unref();
  }

  // Parks the run until the owner approves or denies. Stopping the run
  // counts as a denial.
  waitForApproval(run, approvalId) {
    return new Promise((resolve) => {
      const onAbort = () => this.resolveApproval(approvalId, { decision: 'deny', note: 'The run was stopped.' });
      this.approvals.set(approvalId, { run, resolve, onAbort });
      if (run.signal.aborted) onAbort();
      else run.signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  resolveApproval(approvalId, result) {
    const pending = this.approvals.get(approvalId);
    if (!pending) return false;
    this.approvals.delete(approvalId);
    pending.run.signal.removeEventListener('abort', pending.onAbort);
    pending.resolve(result);
    return true;
  }
}
