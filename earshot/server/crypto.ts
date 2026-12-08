// API keys are stored encrypted (AES-256-GCM). The master key comes from
// EARSHOT_SECRET when set, which keeps keys unreadable even to someone holding
// the database; otherwise a random key is created once and kept in the
// database.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getSetting, q } from './db.js';

let master: Buffer | null = null;

async function masterKey(): Promise<Buffer> {
  if (master) return master;
  const env = process.env.EARSHOT_SECRET;
  if (env) return (master = createHash('sha256').update(env).digest());
  await q.run(
    'INSERT OR IGNORE INTO es_settings (key, value) VALUES (?, ?)',
    'master_key',
    JSON.stringify(randomBytes(32).toString('base64')),
  );
  const stored = await getSetting<string>('master_key');
  return (master = Buffer.from(stored!, 'base64'));
}

export async function seal(text: string): Promise<string> {
  const key = await masterKey();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
}

export async function open(sealed: string): Promise<string | null> {
  try {
    const raw = Buffer.from(sealed.slice(3), 'base64');
    const d = createDecipheriv('aes-256-gcm', await masterKey(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
