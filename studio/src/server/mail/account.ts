import { ImapFlow } from 'imapflow';
import { getRaw, setRaw } from '../settings.js';
import { getSecret, setSecret } from '../secrets.js';
import { HttpError } from '../util.js';
import type { MailAccount, Provider } from './types.js';

interface Server {
  label: string;
  imap: { host: string; port: number; secure: boolean };
  smtp: { host: string; port: number; secure: boolean };
  /** Sent mail is filed by the provider itself. */
  filesSent: boolean;
  caldav: string | null;
  /** Where the calendar password may be sent. Apple passes you on to a numbered server of its own. */
  trusts: (u: URL) => boolean;
  help: string;
}

/** Only these servers are ever connected to. Tests point them at pretend ones. */
export const SERVERS: Record<Provider, Server> = {
  icloud: {
    label: 'iCloud',
    imap: { host: 'imap.mail.me.com', port: 993, secure: true },
    smtp: { host: 'smtp.mail.me.com', port: 587, secure: false },
    filesSent: false,
    caldav: 'https://caldav.icloud.com/',
    trusts: (u) => u.protocol === 'https:' && u.hostname.endsWith('.icloud.com') && !u.port,
    help: 'It has to be an app-specific password from account.apple.com, not the one you sign in to Apple with.',
  },
  gmail: {
    label: 'Gmail',
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    filesSent: true,
    caldav: null,
    trusts: () => false,
    help: 'It has to be an app password from myaccount.google.com/apppasswords, not the one you sign in to Google with.',
  },
};

const SECRET = 'mail';
interface Saved extends MailAccount {
  /** The name the mail server accepted. Apple usually wants only the part before the @. */
  login: string;
  calendar?: string;
}

export const savedAccount = () => getRaw<Saved | null>('mail', null);
export function account(): Saved & { password: string; server: Server } {
  const a = savedAccount();
  const password = a && getSecret(SECRET);
  if (!a || !password) throw new HttpError(409, 'No email account is connected yet.');
  return { ...a, password, server: SERVERS[a.provider] };
}
export const chooseCalendar = (id: string) => setRaw('mail', { ...savedAccount()!, calendar: id });

const OPTIONS = { logger: false as const, disableAutoIdle: true, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000 };
async function signIn(server: Server, login: string, pass: string) {
  const c = new ImapFlow({ ...server.imap, ...OPTIONS, auth: { user: login, pass } });
  // Without someone listening, a dropped connection would take the whole of Atlas down with it.
  c.on('error', () => {});
  await c.connect();
  return c;
}

export async function connectAccount(b: any): Promise<void> {
  const provider: Provider = b?.provider === 'gmail' ? 'gmail' : 'icloud';
  const email = String(b?.email ?? '').trim();
  const name = String(b?.name ?? '').replace(/[\r\n"<>]/g, ' ').trim().slice(0, 80);
  // Both companies show it in groups with gaps, which aren't part of it.
  const password = String(b?.password ?? '').replace(/\s+/g, '');
  if (!isAddress(email)) throw new HttpError(400, 'Type your whole email address.');
  if (!password) throw new HttpError(400, 'Paste the app password.');
  const server = SERVERS[provider];
  const logins = provider === 'icloud' ? [email.split('@')[0], email] : [email];
  for (const login of logins) {
    try {
      const c = await signIn(server, login, password);
      await c.logout().catch(() => {});
      await forgetConnection();
      setSecret(SECRET, password);
      setRaw('mail', { provider, email, name, login } satisfies Saved);
      return;
    } catch (e: any) {
      if (!e?.authenticationFailed) throw new HttpError(502, `${server.label} couldn’t be reached. Try again in a minute.`);
    }
  }
  throw new HttpError(400, `${server.label} didn’t accept that password. ${server.help}`);
}

export async function disconnectAccount() {
  await forgetConnection();
  setSecret(SECRET, null);
  setRaw('mail', null);
}

export const isAddress = (s: string) => /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[a-z0-9-]{2,}$/i.test(s) && s.length <= 254;

// ——— one connection, kept for a minute so that opening the next email is quick ———

let open: Promise<ImapFlow> | null = null;
let idle: NodeJS.Timeout | undefined;
let busy = 0;

async function forgetConnection() {
  clearTimeout(idle);
  const c = open;
  open = null;
  await c?.then((x) => x.logout()).catch(() => {});
}

/** Runs something with the mailbox open. `write` is only for filing a draft or a sent copy. */
export async function withMail<T>(f: (c: ImapFlow) => Promise<T>): Promise<T> {
  const a = account();
  clearTimeout(idle);
  busy++;
  try {
    for (let tries = 0; ; tries++) {
      const mine = (open ??= signIn(a.server, a.login, a.password));
      const c = await mine.catch((e) => {
        if (open === mine) open = null;
        throw new HttpError(e?.authenticationFailed ? 409 : 502, e?.authenticationFailed ? `${a.server.label} no longer accepts your app password. Connect again with a new one.` : `${a.server.label} couldn’t be reached. Try again in a minute.`);
      });
      if (c.usable)
        return await f(c).catch((e) => {
          if (e instanceof HttpError) throw e;
          // Another request may be using the same connection, so one that still works is left alone.
          if (c.usable) throw new HttpError(502, `${a.server.label} couldn’t do that just now. Try again in a minute.`);
          if (open === mine) open = null;
          c.close();
          throw new HttpError(502, `${a.server.label} stopped answering. Try again in a minute.`);
        });
      if (open === mine) open = null;
      if (tries) throw new HttpError(502, `${a.server.label} dropped the connection. Try again in a minute.`);
    }
  } finally {
    if (!--busy) (idle = setTimeout(() => void forgetConnection(), 60_000)).unref();
  }
}
