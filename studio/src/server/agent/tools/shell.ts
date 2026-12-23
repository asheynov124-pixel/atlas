import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import type { Tool } from '../loop.js';
import { secretEnvNames } from '../../secrets.js';
import { truncate } from '../../util.js';

/**
 * Child-process environment with every API key removed. An agent that runs `env` or a
 * malicious npm postinstall script must not be able to read your keys.
 */
export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of secretEnvNames()) delete env[k];
  for (const k of Object.keys(env)) if (/(_API_KEY|_TOKEN|_SECRET|PASSCODE)$/i.test(k)) delete env[k];
  return { ...env, ...extra, CI: '1', FORCE_COLOR: '0' };
}

/**
 * On macOS, wrap commands in a Seatbelt profile that allows reads anywhere but writes only
 * inside the workspace, temp dirs and package caches. A cheap, real boundary on a Mac mini.
 */
function sandboxProfile(root: string) {
  const home = os.homedir();
  const allow = [root, '/private/tmp', '/private/var/folders', path.join(home, '.npm'), path.join(home, '.cache'), path.join(home, 'Library/Caches'), path.join(home, '.bun'), path.join(home, '.pnpm-store')]
    .map((p) => `(subpath "${p.replace(/"/g, '')}")`)
    .join(' ');
  return `(version 1)(allow default)(deny file-write*)(allow file-write* ${allow} (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/fd/"))`;
}

export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function execIn(
  root: string,
  command: string,
  opts: { timeoutMs?: number; signal?: AbortSignal; sandbox?: boolean; env?: Record<string, string>; stdin?: string } = {},
): Promise<ExecResult> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const useSandbox = opts.sandbox !== false && process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec');
  const [cmd, args] = useSandbox
    ? ['/usr/bin/sandbox-exec', ['-p', sandboxProfile(fs.realpathSync(root)), '/bin/bash', '-lc', command]]
    : ['/bin/bash', ['-lc', command]];
  return new Promise((resolve) => {
    const child = spawn(cmd, args as string[], { cwd: root, env: cleanEnv(opts.env), detached: process.platform !== 'win32' });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const kill = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    opts.signal?.addEventListener('abort', kill, { once: true });
    child.stdout.on('data', (d) => {
      if (stdout.length < 2_000_000) stdout += d;
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < 2_000_000) stderr += d;
    });
    if (opts.stdin) child.stdin.end(opts.stdin);
    else child.stdin.end();
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(e), timedOut });
    });
  });
}

export function shellTool(root: string): Tool {
  return {
    def: {
      name: 'run_command',
      description:
        'Run a shell command in the project directory (bash). Use for installing packages, running tests, builds, linters, git. Times out after `timeout_seconds` (default 120). Do not start long-running servers.',
      schema: {
        type: 'object',
        properties: { command: { type: 'string' }, timeout_seconds: { type: 'integer' } },
        required: ['command'],
      },
    },
    async run({ command, timeout_seconds }, ctx) {
      if (/\b(rm\s+-rf\s+[/~]|mkfs|shutdown|reboot|:\(\)\s*\{)/.test(command)) {
        return { content: 'Refused: that command looks destructive outside the project.', isError: true };
      }
      const r = await execIn(root, command, { timeoutMs: Math.min(600, timeout_seconds ?? 120) * 1000, signal: ctx.signal });
      const body = [r.stdout && `stdout:\n${truncate(r.stdout, 12000)}`, r.stderr && `stderr:\n${truncate(r.stderr, 8000)}`].filter(Boolean).join('\n');
      return {
        content: `exit ${r.timedOut ? 'timeout' : r.code}\n${body || '(no output)'}`,
        isError: r.code !== 0,
        display: { kind: 'command', command, code: r.code, timedOut: r.timedOut },
      };
    },
  };
}

/** Sandboxed scratch execution for agents (experiments, calculations, data wrangling). */
export function codeTools(scratchDir: string): Tool[] {
  fs.mkdirSync(scratchDir, { recursive: true });
  const runner = (lang: 'javascript' | 'python'): Tool => ({
    def: {
      name: lang === 'javascript' ? 'run_javascript' : 'run_python',
      description:
        lang === 'javascript'
          ? 'Execute a Node.js (ESM) script in a scratch directory and return stdout/stderr. Use console.log for output. 60s limit.'
          : 'Execute a Python 3 script in a scratch directory and return stdout/stderr. Use print for output. 60s limit. Standard library only unless packages are installed on the host.',
      schema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
    },
    async run({ code }, ctx) {
      const file = path.join(scratchDir, lang === 'javascript' ? `snippet_${Date.now()}.mjs` : `snippet_${Date.now()}.py`);
      fs.writeFileSync(file, code);
      const cmd = lang === 'javascript' ? `node ${JSON.stringify(path.basename(file))}` : `python3 ${JSON.stringify(path.basename(file))}`;
      const r = await execIn(scratchDir, cmd, { timeoutMs: 60_000, signal: ctx.signal });
      fs.rmSync(file, { force: true });
      return {
        content: `exit ${r.timedOut ? 'timeout' : r.code}\n${truncate(r.stdout, 15000)}${r.stderr ? `\nstderr:\n${truncate(r.stderr, 6000)}` : ''}`,
        isError: r.code !== 0,
      };
    },
  });
  return [runner('javascript'), runner('python')];
}
