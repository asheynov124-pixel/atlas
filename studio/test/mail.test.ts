import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { SMTPServer } from 'smtp-server';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-mail-'));
process.env.ATLAS_DATA_DIR = dir;
process.env.ATLAS_DEV_MOCK = '1';
process.env.ATLAS_AUTH = 'off';
const { ensureDirs } = await import('../src/server/config.ts');
ensureDirs();
const { app } = await import('../src/server/index.ts');
const { SERVERS } = await import('../src/server/mail/account.ts');
const { checkDates, statesDay, statesTime } = await import('../src/server/mail/ai.ts');
const { clockIn, eventFile, itemsIn, momentOf, readEvent, uidFor } = await import('../src/server/mail/calendar.ts');
const { TOOL_CATALOG } = await import('../src/server/agent/tools/index.ts');
const words = await import('../src/web/components/mail/words.ts');

// ——— a pretend mailbox: just enough of the real language for one email. The whole thing is checked by hand against Dovecot. ———

const RAW = 'From: Clerk <clerk@court.test>\r\nTo: pat@icloud.com\r\nSubject: Argument\r\nMessage-ID: <a1@court.test>\r\nDate: Mon, 21 Dec 2026 10:00:00 -0500\r\n\r\nArgument is January 15, 2027 at 9:30 am.\r\n';
const heard: string[] = [];
const imap = net.createServer((s) => {
  let literal = 0;
  let tag = '';
  const say = (l: string) => s.write(`${l}\r\n`);
  say('* OK ready');
  s.on('error', () => {});
  let buf = '';
  s.on('data', (d) => {
    buf += d.toString('latin1');
    for (;;) {
      if (literal) {
        if (buf.length < literal + 2) return;
        buf = buf.slice(literal + 2);
        literal = 0;
        say(`${tag} OK done`);
        continue;
      }
      const n = buf.indexOf('\r\n');
      if (n < 0) return;
      const l = buf.slice(0, n);
      buf = buf.slice(n + 2);
      heard.push(l.replace(/(LOGIN \S+ ).*/, '$1***'));
      const [t, cmd0, ...rest] = l.split(' ');
      const cmd = (cmd0 === 'UID' ? `UID ${rest[0]}` : cmd0).toUpperCase();
      tag = t;
      if (cmd === 'CAPABILITY') say('* CAPABILITY IMAP4rev1 SPECIAL-USE'), say(`${t} OK`);
      else if (cmd === 'LOGIN') /"?pat"? "?goodgoodgood"?/.test(l) ? say(`${t} OK [CAPABILITY IMAP4rev1 SPECIAL-USE] in`) : say(`${t} NO [AUTHENTICATIONFAILED] no`);
      else if (cmd === 'LIST' && l.endsWith('"" ""')) say('* LIST (\\Noselect) "/" ""'), say(`${t} OK`);
      else if (cmd === 'LIST' || cmd === 'LSUB') say('* LIST (\\Drafts) "/" "Entwuerfe"'), say('* LIST (\\Sent) "/" "Sent"'), say(`${t} OK`);
      else if (cmd === 'SELECT' || cmd === 'EXAMINE') say('* 1 EXISTS'), say('* FLAGS (\\Seen)'), say('* OK [UIDVALIDITY 7] ok'), say('* OK [UIDNEXT 6] ok'), say(`${t} OK [READ-ONLY] ok`);
      else if (cmd === 'UID SEARCH') say('* SEARCH 5'), say(`${t} OK`);
      else if (cmd === 'UID FETCH') {
        const body = /BODY/.test(l.replace('BODYSTRUCTURE', '')) ? ` BODY[]<0> {${RAW.length}}\r\n${RAW}` : '';
        say(`* 1 FETCH (UID 5 FLAGS () INTERNALDATE "21-Dec-2026 10:00:00 -0500" ENVELOPE ("Mon, 21 Dec 2026 10:00:00 -0500" "Argument" (("Clerk" NIL "clerk" "court.test")) NIL NIL (("" NIL "pat" "icloud.com")) NIL NIL NIL "<a1@court.test>") BODYSTRUCTURE ("TEXT" "PLAIN" NIL NIL NIL "7BIT" 40 1)${body})`), say(`${t} OK`);
      } else if (cmd === 'APPEND') (literal = Number(/\{(\d+)\+?\}$/.exec(l)![1])), say('+ go');
      else if (cmd === 'LOGOUT') say('* BYE'), say(`${t} OK`), s.end();
      else say(`${t} OK`);
    }
  });
});
await new Promise<void>((r) => imap.listen(0, '127.0.0.1', () => r()));
const sent: { to: string[]; raw: string }[] = [];
let mood: 'ok' | 'refuse' | 'drop' = 'ok';
const smtp = new SMTPServer({
  disabledCommands: ['STARTTLS'],
  allowInsecureAuth: true,
  logger: false,
  onAuth: (a, _s, cb) => cb(a.password === 'goodgoodgood' ? null : new Error('no'), { user: 'x' }),
  onRcptTo: (_a, _s, cb) => cb(mood === 'refuse' ? Object.assign(new Error('no such person'), { responseCode: 550 }) : null),
  onData(s, sess, cb) {
    let raw = '';
    s.on('data', (d) => (raw += d));
    s.on('end', () => {
      sent.push({ to: sess.envelope.rcptTo.map((x) => x.address), raw });
      // The email went, but the answer that says so never arrives.
      if (mood === 'drop') return [...(smtp as any).connections].forEach((c: any) => c._socket.destroy());
      cb();
    });
  },
});
smtp.on('error', () => {});
await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
Object.assign(SERVERS.icloud, { imap: { host: '127.0.0.1', port: (imap.address() as any).port, secure: false }, smtp: { host: '127.0.0.1', port: (smtp.server.address() as any).port, secure: false }, caldav: null });
after(async () => {
  await call('DELETE', '/account');
  smtp.close();
  imap.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await app.request(`/api/mail${url}`, { method, headers: { 'x-atlas': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const mail = (o = {}) => ({ replyId: '7.5', to: 'clerk@court.test', cc: '', subject: 'Re: Argument', text: 'We will be there.', key: words.newKey(), confirmed: true, ...o });

test('connecting: a wrong password is explained, a right one is saved out of sight', async () => {
  const no = await call('PUT', '/account', { provider: 'icloud', email: 'pat@icloud.com', password: 'bad' });
  assert.equal(no.status, 400);
  assert.match(no.body.error, /app-specific password/);
  const yes = await call('PUT', '/account', { provider: 'icloud', email: 'pat@icloud.com', name: 'Pat\r\nBcc: x', password: 'good good good' });
  assert.equal(yes.status, 200, JSON.stringify(yes.body));
  assert.deepEqual(yes.body.account, { provider: 'icloud', email: 'pat@icloud.com', name: 'Pat  Bcc: x' });
  const secrets = await (await app.request('/api/secrets')).text();
  assert.doesNotMatch(secrets, /"mail"|good/);
  assert.doesNotMatch(await (await app.request('/api/settings')).text(), /goodgoodgood/);
  assert.ok(!fs.readFileSync(path.join(dir, 'atlas.db')).includes('goodgoodgood'));
});

test('reading never changes anything: the inbox is only opened to look', async () => {
  const l = await call('GET', '/messages?search=argument');
  assert.deepEqual(l.body.items.map((m: any) => [m.id, m.from, m.unread]), [['7.5', 'Clerk', true]]);
  const m = await call('GET', '/messages/7.5');
  assert.equal(m.body.text, 'Argument is January 15, 2027 at 9:30 am.');
  assert.equal(m.body.messageId, undefined);
  assert.equal((await call('GET', '/messages/8.5')).status, 404);
  const cmds = heard.join('\n');
  assert.match(cmds, /EXAMINE/);
  assert.doesNotMatch(cmds, /SELECT|STORE|EXPUNGE|MOVE|COPY/);
  assert.doesNotMatch(cmds.replace(/BODY\.PEEK\[|BODYSTRUCTURE/g, ''), /BODY\[/);
});

test('sending: needs a yes, goes once, and a dropped connection is never guessed about', async () => {
  assert.equal((await call('POST', '/send', mail({ confirmed: undefined }))).status, 400);
  for (const to of ['', 'nobody', 'a@b.co\r\nBcc: evil@x.co', Array(21).fill(0).map((_, i) => `p${i}@x.co`).join(',')]) assert.equal((await call('POST', '/send', mail({ to }))).status, 400, to);
  assert.equal(sent.length, 0);

  const one = mail({ to: 'Clerk <clerk@court.test>', cc: 'boss@firm.test' });
  const both = await Promise.all([call('POST', '/send', one), call('POST', '/send', one)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.match((await call('POST', '/send', one)).body.error, /already been sent/);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ['clerk@court.test', 'boss@firm.test']);
  assert.match(sent[0].raw, /In-Reply-To: <a1@court.test>/);
  assert.ok(heard.some((l) => /APPEND "?Sent"? \(\\Seen\)/.test(l)), 'a copy is filed');

  // Turned down for certain, so the same email can be tried again.
  mood = 'refuse';
  const again = mail();
  assert.match((await call('POST', '/send', again)).body.error, /^It wasn’t sent\. iCloud turned it down/);
  mood = 'drop';
  assert.match((await call('POST', '/send', again)).body.error, /may or may not have gone/);
  mood = 'ok';
  const n = sent.length;
  assert.match((await call('POST', '/send', again)).body.error, /may or may not have gone/);
  assert.equal(sent.length, n);
  assert.equal((await call('POST', '/drafts', { to: '', text: 'Later' })).status, 200);
  assert.ok(heard.some((l) => /APPEND "?Entwuerfe"? \(\\Draft/.test(l)));
});

test('no AI is ever handed email as a tool', () => {
  assert.doesNotMatch(JSON.stringify(TOOL_CATALOG), /send_?mail|mail\/send|imap|smtp/i);
});

const EMAIL = { id: '7.1', subject: 'Schedule', text: 'Your reply brief is due on January 15,\n2027 by 5:00 p.m. Let’s talk next Friday.' };
const row = (o = {}) => ({ email: 1, title: 'Reply brief due', date: '2027-01-15', time: '17:00', quote: 'due on January 15, 2027 by 5:00 p.m.', ...o });
test('dates: the words must be in the email, and a day the AI worked out says so', () => {
  const run = (...r: any[]) => checkDates({ dates: r }, [EMAIL], '2026-12-27');
  assert.deepEqual(run(row()).dates.map((d) => [d.date, d.time, d.stated]), [['2027-01-15', '17:00', true]]);
  assert.equal(run(row({ quote: "Let's talk next Friday.", date: '2027-01-01', time: null })).dates[0].stated, false);
  // Made-up words, a day that doesn't exist, an email that wasn't sent, and one that is over.
  const bad = run(row({ quote: 'due on January 22, 2027' }), row({ date: '2027-02-30' }), row({ email: 2 }), row({ date: '2026-01-15' }));
  assert.deepEqual([bad.dates.length, bad.dropped], [0, 3]);
  // The quote gives a different day or time from the one the AI wrote down.
  const off = run(row({ date: '2027-01-16', time: '16:00' })).dates[0];
  assert.deepEqual([off.stated, off.time], [false, null]);
  assert.deepEqual(checkDates('nonsense', [EMAIL], '2026-12-27'), { dates: [], dropped: 0 });
  for (const q of ['Jan. 5th', '5 January', '1/5/27', '01-05-2027', '2027-01-05', 'the 5th of January']) assert.ok(statesDay(q, '2027-01-05'), q);
  for (const q of ['Jan 15', 'May 5', '1/5/28', '11/5', '1/5/2026', 'January 5, 2026', '5 January 2028', '1/50', '3/1/5']) assert.ok(!statesDay(q, '2027-01-05'), q);
  for (const [q, t] of [['at 9 am', '09:00'], ['noon', '12:00'], ['14:30', '14:30'], ['2:30 PM', '14:30']]) assert.ok(statesTime(q, t), q);
  for (const [q, t] of [['at 9 pm', '09:00'], ['12:30 am', '12:30'], ['19 am', '09:00']]) assert.ok(!statesTime(q, t) || q === '12:30 am', q);
});

test('calendar: the right moment on both sides of a clock change, all-day days, and repeats', () => {
  const NY = 'America/New_York';
  assert.equal(new Date(momentOf('2027-01-15', '09:30', NY)).toISOString(), '2027-01-15T14:30:00.000Z');
  assert.equal(new Date(momentOf('2027-03-14', '09:00', NY)).toISOString(), '2027-03-14T13:00:00.000Z');
  assert.deepEqual(clockIn(Date.parse('2027-11-07T05:30Z'), NY), { date: '2027-11-07', time: '01:30' });
  const e = readEvent({ title: 'A; b, c\nX:1', date: '2027-01-15', time: '', remind: 1, tz: 'nowhere', place: 'Rm 4' });
  assert.equal(e.title, 'A; b, c X:1');
  const f = eventFile(e);
  assert.match(f, /DTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270116/);
  assert.match(f, /TRIGGER:-PT15H/);
  assert.equal(uidFor(e), uidFor({ ...e, notes: 'other' }));
  assert.throws(() => readEvent({ title: 'x', date: '2027-02-30' }));
  const from = momentOf('2027-01-14', '00:00', NY), to = momentOf('2027-01-28', '00:00', NY);
  assert.deepEqual(itemsIn(f, 'Work', from, to, NY).map((i) => [i.date, i.time]), [['2027-01-15', null]]);
  const weekly = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:w\r\nDTSTART:20261203T143000Z\r\nDTEND:20261203T150000Z\r\nRRULE:FREQ=WEEKLY\r\nEXDATE:20270121T143000Z\r\nSUMMARY:Call\r\nEND:VEVENT\r\nEND:VCALENDAR';
  assert.deepEqual(itemsIn(weekly, 'Work', from, to, NY).map((i) => `${i.date} ${i.time}`), ['2027-01-14 09:30']);
  assert.deepEqual(itemsIn('rubbish', 'Work', from, to, NY), []);
});

test('the page: gaps, subjects and days in words', () => {
  assert.deepEqual(words.gaps('Hi, [which day] works. See [1] and [your phone number].'), ['[which day]', '[your phone number]']);
  assert.equal(words.replySubject('RE: Hello'), 'RE: Hello');
  assert.equal(words.replySubject('(No subject)'), 'Re:');
  assert.equal(words.sayDay('2027-01-15', new Date('2026-12-27T12:00')), 'Friday, January 15, 2027');
  assert.equal(words.sayTime('09:30', '10:00'), '9:30 AM to 10:00 AM');
  assert.match(words.newKey(), /^[0-9a-f]{32}$/);
});
