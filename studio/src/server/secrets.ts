import crypto from 'node:crypto';
import fs from 'node:fs';
import { paths } from './config.js';
import { all, get, run } from './db.js';

/**
 * API keys are encrypted at rest with AES-256-GCM. The 32-byte master key lives in a
 * 0600 file next to the database, so a copied database alone leaks nothing.
 * Keys are write-only over the API: the UI only ever sees "set" + the last 4 characters.
 */
let _key: Buffer | null = null;
function masterKey(): Buffer {
  if (_key) return _key;
  if (!fs.existsSync(paths.key)) {
    fs.writeFileSync(paths.key, crypto.randomBytes(32), { mode: 0o600 });
  }
  _key = fs.readFileSync(paths.key);
  return _key;
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decrypt(blob: string): string {
  const buf = Buffer.from(blob, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

/** Environment variables win over stored values, so a Mac mini can be configured with a plist. */
const ENV_FALLBACK: Record<string, string[]> = {
  anthropic: ['ANTHROPIC_API_KEY'],
  openai: ['OPENAI_API_KEY'],
  xai: ['XAI_API_KEY'],
  google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  nous: ['NOUS_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
  tavily: ['TAVILY_API_KEY'],
  brave: ['BRAVE_API_KEY'],
  exa: ['EXA_API_KEY'],
  serper: ['SERPER_API_KEY'],
  github: ['GITHUB_TOKEN'],
  courtlistener: ['COURTLISTENER_TOKEN'],
  cloudflare: ['CLOUDFLARE_API_TOKEN'],
};

export function getSecret(name: string): string | undefined {
  for (const env of ENV_FALLBACK[name] ?? []) {
    if (process.env[env]) return process.env[env];
  }
  const row = get<{ value: string }>('SELECT value FROM secrets WHERE name = ?', name);
  if (!row) return undefined;
  try {
    return decrypt(row.value);
  } catch {
    return undefined;
  }
}

export function setSecret(name: string, value: string | null) {
  if (!value) {
    run('DELETE FROM secrets WHERE name = ?', name);
    return;
  }
  run(
    'INSERT INTO secrets (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    name,
    encrypt(value.trim()),
    Date.now(),
  );
}

export function secretStatus(): Record<string, { set: boolean; hint?: string; fromEnv?: boolean }> {
  const out: Record<string, { set: boolean; hint?: string; fromEnv?: boolean }> = {};
  const stored = new Set(all<{ name: string }>('SELECT name FROM secrets').map((r) => r.name));
  const names = new Set([...Object.keys(ENV_FALLBACK), ...stored]);
  // The email app password has its own page, and nobody needs to see any of it.
  names.delete('mail');
  for (const n of names) {
    const fromEnv = (ENV_FALLBACK[n] ?? []).some((e) => !!process.env[e]);
    const v = getSecret(n);
    out[n] = { set: !!v, hint: v ? `…${v.slice(-4)}` : undefined, fromEnv };
  }
  return out;
}

/** Values that must never reach child processes the agents spawn. */
export function secretEnvNames(): string[] {
  return Object.values(ENV_FALLBACK).flat();
}
