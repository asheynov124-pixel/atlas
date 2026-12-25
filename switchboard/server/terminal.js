// The owner's terminal: interactive shell sessions for the Terminal tab, and
// one-shot command runs for commands a model proposed and the owner approved.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { newId } from './store.js';

const MAX_SESSIONS = 8;
const SCROLLBACK_CHARS = 250_000;
const ONE_SHOT_KEEP_HEAD = 12_000;
const ONE_SHOT_KEEP_TAIL = 28_000;
// How long a command's processes have to exit after SIGTERM before SIGKILL,
// and how long after that its output is still waited for.
const STOP_GRACE_MS = 3000;
const CLOSE_GRACE_MS = 1000;
const DRAIN_MS = 250;

let ptyModule;
async function loadPty() {
  if (ptyModule !== undefined) return ptyModule;
  try {
    ptyModule = await import('@lydell/node-pty');
    ptyModule = ptyModule.default?.spawn ? ptyModule.default : ptyModule;
  } catch (err) {
    console.warn(`[terminal] native terminal support is unavailable (${err.message}); falling back`);
    ptyModule = null;
  }
  return ptyModule;
}

function hasCommand(name) {
  return spawnSync('sh', ['-c', `command -v ${name}`], { stdio: 'ignore' }).status === 0;
}

function exists(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveShell(preferred) {
  const candidates = [preferred, process.env.SHELL, os.platform() === 'darwin' ? '/bin/zsh' : '/bin/bash', '/bin/bash', '/bin/sh'];
  return candidates.find((c) => c && exists(c)) || '/bin/sh';
}

export function resolveCwd(preferred) {
  for (const dir of [preferred, os.homedir()]) {
    try {
      if (dir && fs.statSync(dir).isDirectory()) return dir;
    } catch {
      // Try the next candidate.
    }
  }
  return process.cwd();
}

// Keys the published host may inject. A Mac or local shell still inherits
// whatever the owner already has in the environment.
const HOSTED_SHELL_SECRETS = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CODEX_API_KEY', 'OPENAI_API_KEY']);

// The shell gets the owner's normal environment, minus this app's own
// settings (which include its sign-in password when set by environment).
export function shellEnv(extra = {}) {
  const env = {};
  // On the published host, platform credentials live in CURSOR_* variables.
  // They are not the owner's shell environment, so a terminal session there
  // does not receive them. A Mac or local run has no CURSOR_APP_ID.
  const hosted = Boolean(process.env.CURSOR_APP_ID);
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('SWITCHBOARD_')) continue;
    // The published process holds the sign-in password and any API keys in
    // its environment. The interactive shell does not need them; dispatch
    // passes a model key only to that one worker.
    if (hosted && (key.startsWith('CURSOR_') || HOSTED_SHELL_SECRETS.has(key))) continue;
    env[key] = value;
  }
  return { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', ...extra };
}

class Session {
  constructor(id, title) {
    this.id = id;
    this.title = title;
    this.createdAt = Date.now();
    this.scrollback = '';
    this.clients = new Set();
    this.exited = false;
    this.exitCode = null;
    this.mode = 'pty';
  }

  output(data) {
    this.scrollback += data;
    if (this.scrollback.length > SCROLLBACK_CHARS) this.scrollback = this.scrollback.slice(-Math.floor(SCROLLBACK_CHARS * 0.8));
    this.broadcast({ t: 'o', d: data });
  }

  broadcast(message) {
    const text = JSON.stringify(message);
    for (const ws of this.clients) {
      if (ws.readyState === 1) ws.send(text);
    }
  }

  info() {
    return { id: this.id, title: this.title, createdAt: this.createdAt, exited: this.exited, exitCode: this.exitCode, mode: this.mode };
  }
}

export class TerminalManager {
  constructor(store) {
    this.store = store;
    this.sessions = new Map();
    this.commands = new Map(); // stop function -> promise of the result
    this.closing = false;
    this.counter = 0;
  }

  list() {
    return [...this.sessions.values()].map((s) => s.info());
  }

  get(id) {
    return this.sessions.get(id) || null;
  }

  async create({ cols = 100, rows = 30 } = {}) {
    if ([...this.sessions.values()].filter((s) => !s.exited).length >= MAX_SESSIONS) {
      throw new Error(`There are already ${MAX_SESSIONS} terminal sessions open. Close one first.`);
    }
    const settings = this.store.settings.terminal;
    const shell = resolveShell(settings.shell);
    const cwd = resolveCwd(settings.cwd);
    const env = shellEnv();
    const session = new Session(newId('t'), `Terminal ${++this.counter}`);
    cols = clamp(cols, 20, 400);
    rows = clamp(rows, 5, 200);

    const pty = await loadPty();
    let ended;
    session.ended = new Promise((resolve) => (ended = resolve));
    const onExit = (code) => {
      session.exited = true;
      session.exitCode = code ?? null;
      session.broadcast({ t: 'x', code: session.exitCode });
      this.store.appendAudit({ kind: 'terminal_closed', session: session.id });
      ended();
    };

    if (pty) {
      const proc = pty.spawn(shell, ['-l'], { name: 'xterm-256color', cols, rows, cwd, env });
      proc.onData((data) => session.output(data));
      proc.onExit(({ exitCode }) => onExit(exitCode));
      session.write = (data) => proc.write(data);
      session.resize = (c, r) => {
        try {
          proc.resize(clamp(c, 20, 400), clamp(r, 5, 200));
        } catch {
          // The shell may already have exited.
        }
      };
      session.kill = () => proc.kill();
    } else {
      // Without the native module, `script` still gives the shell a real
      // terminal (so prompts, colours and full-screen programs work); only
      // window resizing is lost.
      const viaScript = hasCommand('script');
      const child = viaScript
        ? os.platform() === 'darwin'
          ? spawn('script', ['-q', '/dev/null', shell, '-il'], { cwd, env: { ...env, COLUMNS: String(cols), LINES: String(rows) } })
          : spawn('script', ['-qfc', `${shell} -il`, '/dev/null'], { cwd, env: { ...env, COLUMNS: String(cols), LINES: String(rows) } })
        : spawn(shell, ['-i'], { cwd, env });
      session.mode = viaScript ? 'script' : 'pipe';
      child.stdout.on('data', (d) => session.output(d.toString('utf8')));
      child.stderr.on('data', (d) => session.output(d.toString('utf8')));
      child.on('error', (err) => session.output(`\r\n[could not start the shell: ${err.message}]\r\n`));
      child.on('exit', (code) => onExit(code));
      session.write = (data) => child.stdin.writable && child.stdin.write(data);
      session.resize = () => {};
      session.kill = () => child.kill('SIGHUP');
    }

    this.sessions.set(session.id, session);
    this.store.appendAudit({ kind: 'terminal_opened', session: session.id, shell, cwd });
    return session;
  }

  close(id) {
    const session = this.sessions.get(id);
    if (!session) return false;
    if (!session.exited) session.kill();
    for (const ws of session.clients) ws.close(1000, 'closed');
    this.sessions.delete(id);
    return true;
  }

  // Ends every shell and every approved command, and waits a moment for them
  // to go. Nothing this app started for a model keeps running without it.
  async closeAll() {
    this.closing = true;
    const ending = [...this.sessions.values()].map((session) => session.ended);
    for (const id of [...this.sessions.keys()]) this.close(id);
    for (const [stop, result] of this.commands) {
      ending.push(result);
      stop();
    }
    let timer;
    const longEnough = new Promise((resolve) => (timer = setTimeout(resolve, CLOSE_GRACE_MS + DRAIN_MS * 2)));
    await Promise.race([Promise.all(ending), longEnough]);
    clearTimeout(timer);
  }

  // Wires one browser WebSocket to a session. `allowed` says whether the
  // browser is still signed in; it is asked again before every message.
  attach(ws, session, allowed = () => true) {
    session.clients.add(ws);
    ws.send(JSON.stringify({ t: 's', d: session.scrollback, exited: session.exited, code: session.exitCode }));
    ws.on('message', (raw) => {
      if (!allowed()) return ws.terminate();
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return undefined;
      }
      if (session.exited) return undefined;
      if (msg.t === 'i' && typeof msg.d === 'string') session.write(msg.d);
      else if (msg.t === 'r' && Number.isFinite(msg.c) && Number.isFinite(msg.r)) session.resize(msg.c, msg.r);
      return undefined;
    });
    ws.on('close', () => session.clients.delete(ws));
    ws.on('error', () => session.clients.delete(ws));
  }

  // Runs one command to completion and returns what it printed. Used only
  // for commands the owner has approved.
  runOnce(command, { signal, onChunk } = {}) {
    // An approval that lands while the app is stopping starts nothing.
    if (this.closing) return new Promise(() => {});
    const settings = this.store.settings.terminal;
    const shell = resolveShell(settings.shell);
    const cwd = resolveCwd(settings.cwd);
    const timeoutMs = settings.timeoutSec * 1000;
    const started = Date.now();

    let stopForClose;
    const running = new Promise((resolve) => {
      let head = '';
      let tail = '';
      let total = 0;
      let timedOut = false;
      let stopped = false;
      let settled = false;
      let stopNote = '';

      // A login shell, so PATH matches what the owner sees in their own
      // terminal even when this app was started by the system at boot.
      const child = spawn(shell, ['-lc', command], { cwd, env: shellEnv(), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });

      const killGroup = (sig) => {
        try {
          process.kill(-child.pid, sig);
        } catch {
          try {
            child.kill(sig);
          } catch {
            // Already gone.
          }
        }
      };
      const terminate = (graceMs = STOP_GRACE_MS) => {
        killGroup('SIGTERM');
        setTimeout(() => {
          killGroup('SIGKILL');
          // A program that left the command's process group can still hold
          // its output open. The result does not wait for that program.
          setTimeout(() => {
            if (settled) return;
            child.stdout.destroy();
            child.stderr.destroy();
            stopNote += '\n[a program this command started may still be running]';
            finish(child.exitCode);
          }, DRAIN_MS).unref();
        }, graceMs).unref();
      };
      stopForClose = () => {
        stopped = true;
        stopNote = '\n[Switchboard was shutting down, so this command was stopped]';
        terminate(CLOSE_GRACE_MS);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        terminate();
      }, timeoutMs);
      const onAbort = () => {
        stopped = true;
        terminate();
      };
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });

      const collect = (buf) => {
        const text = buf.toString('utf8');
        total += text.length;
        if (head.length < ONE_SHOT_KEEP_HEAD) {
          const room = ONE_SHOT_KEEP_HEAD - head.length;
          head += text.slice(0, room);
          tail += text.slice(room);
        } else {
          tail += text;
        }
        if (tail.length > ONE_SHOT_KEEP_TAIL * 2) tail = tail.slice(-ONE_SHOT_KEEP_TAIL);
        onChunk?.(text);
      };
      child.stdout.on('data', collect);
      child.stderr.on('data', collect);

      const finish = (exitCode, spawnError) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (tail.length > ONE_SHOT_KEEP_TAIL) tail = tail.slice(-ONE_SHOT_KEEP_TAIL);
        const omitted = total - head.length - tail.length;
        let output = omitted > 0 ? `${head}\n[... ${omitted} characters omitted ...]\n${tail}` : head + tail;
        output += stopNote;
        if (spawnError) output += `${output ? '\n' : ''}Could not start the command: ${spawnError.message}`;
        resolve({ output, exitCode, timedOut, stopped, truncated: omitted > 0, durationMs: Date.now() - started, cwd, shell });
      };
      child.on('error', (err) => finish(null, err));
      child.on('close', (code) => finish(code));
    });
    this.commands.set(stopForClose, running);
    return running.finally(() => this.commands.delete(stopForClose));
  }
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, Math.round(Number(n)) || lo));
}
