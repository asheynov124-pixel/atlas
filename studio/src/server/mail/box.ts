import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import PostalMime, { type Address } from 'postal-mime';
import type { ImapFlow, FetchMessageObject } from 'imapflow';
import { db, get, run } from '../db.js';
import { justWords } from '../research/fetch.js';
import { HttpError } from '../util.js';
import { account, isAddress, withMail } from './account.js';
import { MAIL, UNSURE, type MailItem, type MailList, type MailMessage, type Outgoing, type SendResponse } from './types.js';

// ——— reading ———

/** Opened for reading only, so looking at an email never marks it as read. */
async function inbox<T>(f: (c: ImapFlow, edition: string) => Promise<T>): Promise<T> {
  return withMail(async (c) => {
    const lock = await c.getMailboxLock('INBOX', { readOnly: true });
    try {
      return await f(c, String((c.mailbox as any).uidValidity));
    } finally {
      lock.release();
    }
  });
}

const GONE = 'That email isn’t in your inbox any more.';
const uidOf = (id: string, edition: string) => {
  const m = /^(\d+)\.(\d+)$/.exec(id);
  if (!m || m[1] !== edition) throw new HttpError(404, GONE);
  return m[2];
};

const tidy = (s: string | undefined, most = 300) => (s ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most);
const QUERY = { uid: true, flags: true, envelope: true, internalDate: true, bodyStructure: true } as const;

const holdsFile = (n: any): boolean => !!n && (/^attachment$/i.test(n.disposition ?? '') || (n.childNodes ?? []).some(holdsFile));
function item(m: FetchMessageObject, edition: string): MailItem {
  const from = m.envelope?.from?.[0];
  return {
    id: `${edition}.${m.uid}`,
    from: tidy(from?.name || from?.address) || 'Unknown sender',
    fromAddress: tidy(from?.address),
    subject: tidy(m.envelope?.subject) || '(No subject)',
    at: new Date((m.envelope?.date ?? m.internalDate ?? 0) as any).getTime() || 0,
    unread: !m.flags?.has('\\Seen'),
    answered: !!m.flags?.has('\\Answered'),
    attachments: holdsFile(m.bodyStructure),
  };
}

export const listMail = (search: string, before: number | null): Promise<MailList> =>
  inbox(async (c, edition) => {
    const words = tidy(search, 100);
    const found = await c.search(words ? { text: words } : { all: true }, { uid: true });
    // A refused search must not read as "nothing matches".
    if (!found) throw new Error('the search was refused');
    const older = found.filter((u) => !before || u < before).sort((a, b) => b - a);
    const uids = older.slice(0, MAIL.page);
    const got = uids.length ? await c.fetchAll(uids.join(','), QUERY, { uid: true }) : [];
    return { items: got.sort((a, b) => b.uid - a.uid).map((m) => item(m, edition)), more: older.length > uids.length ? uids[uids.length - 1] : null };
  });

interface Read extends MailMessage {
  messageId: string | null;
  references: string[];
}

const people = (l: Address[] | undefined) => (l ?? []).flatMap((a) => ('group' in a && a.group ? a.group : [a as any])).map((a) => tidy(a.address, 254)).filter(Boolean);

/** `skipGone` leaves out ones that were moved or deleted meanwhile, as long as one is left. */
export const readMail = (ids: string[], skipGone = false): Promise<Read[]> =>
  inbox(async (c, edition) => {
    const out: Read[] = [];
    for (const id of ids) {
      const m = await c.fetchOne(uidOf(id, edition), { ...QUERY, source: { maxLength: MAIL.bytes } }, { uid: true });
      if (!m || !m.source) {
        if (skipGone) continue;
        throw new HttpError(404, GONE);
      }
      const p = await PostalMime.parse(m.source);
      const words = (p.text?.trim() ? p.text : justWords(p.html ?? '')).replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]|\p{Cf}/gu, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const base = item(m, edition);
      const replyTo = people(p.replyTo)[0];
      out.push({
        ...base,
        to: people(p.to),
        cc: people(p.cc),
        text: words.slice(0, MAIL.chars),
        cut: words.length > MAIL.chars || m.source.length >= MAIL.bytes,
        files: p.attachments.filter((a) => a.disposition !== 'inline' || !a.contentId).map((a) => ({ name: tidy(a.filename ?? '', 120) || 'A file with no name', size: (a.content as ArrayBuffer).byteLength ?? 0 })),
        replyTo: replyTo && isAddress(replyTo) ? replyTo : base.fromAddress,
        messageId: p.messageId ?? null,
        references: `${p.references ?? ''}`.split(/\s+/).filter((r) => /^<[^<>\s]+>$/.test(r)).slice(-20),
      });
    }
    if (!out.length) throw new HttpError(404, GONE);
    return out;
  });

export const publicMail = ({ messageId, references, ...m }: Read): MailMessage => m;

// ——— writing ———

const list = (s: unknown, what: string) => {
  const all = String(s ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => /<([^<>]+)>$/.exec(x)?.[1].trim() ?? x);
  const bad = all.find((x) => !isAddress(x));
  if (bad) throw new HttpError(400, `“${bad.slice(0, 80)}” in ${what} isn’t an email address.`);
  return [...new Set(all)];
};

async function compose(b: Partial<Outgoing>, needsReader: boolean) {
  const a = account();
  const to = list(b.to, 'To');
  const cc = list(b.cc, 'Cc');
  const text = String(b.text ?? '').replace(/\r\n?/g, '\n').trimEnd();
  if (needsReader && !to.length) throw new HttpError(400, 'Add who it goes to.');
  if (to.length + cc.length > MAIL.recipients) throw new HttpError(400, `That is more than ${MAIL.recipients} people. Send it from your mail app instead.`);
  if (!text.trim()) throw new HttpError(400, 'The email is empty.');
  if (text.length > 100_000) throw new HttpError(400, 'That email is too long to send from here.');
  // If the original has been moved or deleted meanwhile, the reply still goes. It just isn't tied to it.
  const answered = b.replyId ? await readMail([String(b.replyId)]).then(([m]) => m, (e) => { if (e instanceof HttpError && e.status === 404) return null; throw e; }) : null;
  const from = { name: a.name, address: a.email };
  const envelope = { from: a.email, to: [...to, ...cc] };
  const built = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail({
    from,
    to,
    cc,
    subject: tidy(String(b.subject ?? ''), 400),
    text,
    date: new Date(),
    messageId: `<${crypto.randomUUID()}@${a.email.split('@')[1]}>`,
    ...(answered?.messageId && { inReplyTo: answered.messageId, references: [...answered.references, answered.messageId] }),
    disableFileAccess: true,
    disableUrlAccess: true,
  } as any);
  return { a, envelope, raw: (built as any).message as Buffer };
}

/** Finds a special folder by what it is for, since its name depends on the language. */
const folder = async (c: ImapFlow, use: '\\Drafts' | '\\Sent') => (await c.list()).find((f) => f.specialUse === use)?.path ?? null;

export async function saveDraft(b: Partial<Outgoing>) {
  const { raw } = await compose(b, false);
  await withMail(async (c) => {
    const path = await folder(c, '\\Drafts');
    if (!path) throw new HttpError(502, 'Your Drafts folder couldn’t be found.');
    await c.append(path, raw, ['\\Draft', '\\Seen']);
  });
}

const sending = new Set<string>();
let ensured = false;
function ensureSent() {
  if (!ensured) db().exec('CREATE TABLE IF NOT EXISTS mail_sent (key TEXT PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL)');
  ensured = true;
}

/** Certain that it never went: we hadn't begun, or the server said no. A connection that drops is not certain, because the "yes" may be what got lost. */
const neverTaken = (e: any, begun: boolean) => !begun || ['EAUTH', 'EDNS', 'EENVELOPE'].includes(e?.code) || (e?.responseCode >= 400 && e?.responseCode < 600);

/** Sends one email, once. `key` is made by the page for each email written, so a double tap or a retry can't send a second copy. */
export async function sendMail(b: Partial<Outgoing> & { key?: string; confirmed?: boolean }): Promise<SendResponse> {
  if (b.confirmed !== true) throw new HttpError(400, 'Check the email and confirm it before it is sent.');
  const key = String(b.key ?? '');
  if (!/^[\w-]{16,64}$/.test(key)) throw new HttpError(400, 'Reload the page and try again.');
  ensureSent();
  const { a, envelope, raw } = await compose(b, true);
  if (!run('INSERT OR IGNORE INTO mail_sent (key, at, state) VALUES (?, ?, ?)', key, Date.now(), 'sending').changes) {
    const was = get<{ state: string }>('SELECT state FROM mail_sent WHERE key = ?', key)!.state;
    throw new HttpError(409, was === 'sent' ? 'This email has already been sent.' : sending.has(key) ? 'This email is being sent right now.' : UNSURE);
  }
  sending.add(key);
  const smtp = nodemailer.createTransport({ ...a.server.smtp, requireTLS: !a.server.smtp.secure && a.server.smtp.port === 587, auth: { user: a.email, pass: a.password }, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 45_000 } as any);
  let begun = false;
  let refused: string[] = [];
  try {
    // Signs in first, so trouble getting there is known to be only that.
    await smtp.verify();
    begun = true;
    const r: any = await smtp.sendMail({ envelope, raw });
    refused = (r.rejected ?? []).map((x: any) => String(x?.address ?? x));
  } catch (e: any) {
    if (!neverTaken(e, begun)) throw new HttpError(502, UNSURE);
    run('DELETE FROM mail_sent WHERE key = ?', key);
    const auth = e?.code === 'EAUTH';
    throw new HttpError(auth ? 409 : 502, auth ? `${a.server.label} no longer accepts your app password. Connect again with a new one.` : `It wasn’t sent. ${e?.responseCode ? `${a.server.label} turned it down: ${tidy(e.response, 200)}` : `${a.server.label} couldn’t be reached. Try again in a minute.`}`);
  } finally {
    sending.delete(key);
    smtp.close();
  }
  run("UPDATE mail_sent SET state = 'sent' WHERE key = ?", key);
  if (a.server.filesSent) return { filed: true, refused };
  // It has gone, so trouble with the copy is only worth a mention.
  const filed = await withMail(async (c) => {
    const path = await folder(c, '\\Sent');
    return !!path && !!(await c.append(path, raw, ['\\Seen']));
  }).catch(() => false);
  return { filed, refused };
}
