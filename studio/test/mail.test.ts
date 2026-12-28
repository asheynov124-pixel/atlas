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
const { checkDates, dayIn, flat, timeIn } = await import('../src/server/mail/dates.ts');
const { itemsIn } = await import('../src/server/mail/calendar-read.ts');
const { clockIn, eventFile, momentOf, patience, readEvent, readFiles, uidFor } = await import('../src/server/mail/calendar.ts');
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
      else if (cmd === 'UID SEARCH' && /broken/.test(l)) say(`${t} NO can't`);
      else if (cmd === 'UID SEARCH') say('* SEARCH 5'), say(`${t} OK`);
      else if (cmd === 'UID FETCH' && rest[1] !== '5') say(`${t} OK`);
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
let mood: 'ok' | 'refuse' | 'refuse-one' | 'drop' = 'ok';
const smtp = new SMTPServer({
  disabledCommands: ['STARTTLS'],
  allowInsecureAuth: true,
  logger: false,
  onAuth: (a, _s, cb) => cb(a.password === 'goodgoodgood' ? null : new Error('no'), { user: 'x' }),
  onRcptTo: (a, _s, cb) => cb(mood === 'refuse' || (mood === 'refuse-one' && a.address.startsWith('gone@')) ? Object.assign(new Error('no such person'), { responseCode: 550 }) : null),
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

test('one failed request leaves the shared connection alone, and one deleted email doesn’t spoil the rest', async () => {
  const signIns = () => heard.filter((l) => / LOGIN /.test(l)).length;
  await call('GET', '/messages');
  const before = signIns();
  const bad = await call('GET', '/messages?search=broken');
  assert.equal(bad.status, 502);
  assert.match(bad.body.error, /couldn’t do that just now/);
  assert.equal((await call('GET', '/messages')).status, 200);
  assert.equal(signIns(), before);
  const { readMail } = await import('../src/server/mail/box.ts');
  assert.deepEqual((await readMail(['7.9', '7.5'], true)).map((m) => m.id), ['7.5']);
  await assert.rejects(readMail(['7.9', '7.5']), /./);
  await assert.rejects(readMail(['7.9'], true), /./);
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
  // One of two turned down: it went, and it says who missed it.
  mood = 'refuse-one';
  assert.deepEqual((await call('POST', '/send', mail({ to: 'gone@x.co', cc: 'boss@firm.test' }))).body, { filed: true, refused: ['gone@x.co'] });
  assert.match(words.refusedNote(['gone@x.co']), /not to gone@x\.co/);
  mood = 'ok';
  // The original was deleted on the phone meanwhile. The reply still goes.
  assert.equal((await call('POST', '/send', mail({ replyId: '8.5' }))).status, 200);
  assert.doesNotMatch(sent.at(-1)!.raw, /In-Reply-To/);
  assert.equal((await call('POST', '/drafts', { to: '', text: 'Later' })).status, 200);
  assert.ok(heard.some((l) => /APPEND "?Entwuerfe"? \(\\Draft/.test(l)));
});

test('no AI is ever handed email as a tool', () => {
  assert.doesNotMatch(JSON.stringify(TOOL_CATALOG), /send_?mail|mail\/send|imap|smtp/i);
});

const SENT = Date.parse('2026-12-20T15:00Z');
const NY = 'America/New_York';
const NOW = Date.parse('2026-12-27T15:00Z');
const one = (text: string, date: string, o: any = {}) => checkDates({ dates: [{ email: 1, title: 'T', date, time: null, quote: text, ...o }] }, [{ id: '7.1', subject: 'S', text: o.in ?? text, at: o.at ?? SENT }], o.tz ?? NY, NOW);

test('dates: the words must be in the email, whole', () => {
  const r = one('Your reply brief is due on January 15, 2027 by 5:00 p.m.', '2027-01-15', { time: '17:00', in: 'Your reply brief is due on January 15,\n2027 by 5:00 p.m. Let’s talk next Friday.' }).dates[0];
  assert.deepEqual([r.time, r.stated, r.notes], ['17:00', true, []]);
  const gone = (quote: string, date: string, text: string) => assert.deepEqual([one(quote, date, { in: text }).dates.length, one(quote, date, { in: text }).dropped], [0, 1], quote);
  gone('is due January 22, 2027', '2027-01-22', 'is due January 15, 2027');
  gone('is due January 1', '2027-01-01', 'It is due January 15, 2027');
  gone('due 1/1', '2027-01-01', 'due 1/15/2027');
  gone('1/5/2027', '2027-01-05', 'Order 11/5/2027');
  gone('January 30, 2027', '2027-02-30', 'January 30, 2027');
  assert.deepEqual(one('Due January 15, 2026', '2026-01-15'), { dates: [], dropped: 0 }); // it is over
  assert.deepEqual(checkDates('nonsense', [], NY, NOW), { dates: [], dropped: 0 });
});

test('dates: “the email says so” is only ever said of the day the email gives', () => {
  const stated = (text: string, date: string, o = {}) => one(text, date, o).dates[0]?.stated;
  for (const [t, d] of [['Due Jan. 5th', '2027-01-05'], ['Due 5 January', '2027-01-05'], ['Due 1/5/27 ok', '2027-01-05'], ['Due 01-05-2027', '2027-01-05'], ['Due 2027-01-05', '2027-01-05'], ['the 5th of January', '2027-01-05'], ['January 15,2027', '2027-01-15'], ['January 5-7, 2027', '2027-01-05'], ['meet on 1/5 at noon', '2027-01-05'], ['the 5th day of January, 2027', '2027-01-05']]) assert.equal(stated(t, d), true, t);
  for (const [t, d] of [['Due May 5', '2027-01-05'], ['Due 1/5/28', '2027-01-05'], ['Due 1/5/2029', '2027-01-05'], ['January 5, 2029', '2027-01-05'], ['January 15,2029', '2027-01-15'], ['January 15th, in 2029', '2027-01-15'], ['January 5-7, 2029', '2027-01-05'], ['January 15', '2028-01-15'], ['A call of 1.5 hours', '2027-01-05'], ['Meet 1-5 pm', '2027-01-05'], ['talk next Friday', '2027-01-01']]) assert.equal(stated(t, d), false, t);
  // Short, but it says a day.
  assert.equal(stated('May 1', '2027-05-01', { in: 'Rent is due May 1.' }), true);
  assert.equal(one('due', '2027-05-01', { in: 'Rent is due May 1.' }).dropped, 1);
  // The year is there, but the AI left it out of its quote.
  assert.equal(stated('due January 15', '2027-01-15', { in: 'It is due January 15, 2029.' }), false);
  // A weekday that doesn't fit is worth a question.
  assert.match(one('Friday, January 16, 2027', '2027-01-16').dates[0].notes[0], /calls this a Friday, but it is a Saturday/);
  assert.deepEqual(one('Friday, January 15, 2027', '2027-01-15').dates[0].notes, []);
  assert.ok(dayIn(flat('due Jan 5'), [0, 9], '2027-01-05', '2026-12-20').stated);
});

test('dates: times keep their morning or afternoon, and another time zone is changed to yours out loud', () => {
  const at = (text: string, time: string, o: any = {}) => { const d = one(`January 15, 2027 ${text}`, '2027-01-15', { time, ...o }).dates[0]; return [d.date, d.time, d.end, d.notes.length]; };
  assert.deepEqual(at('at 9:30 am', '09:30'), ['2027-01-15', '09:30', null, 0]);
  assert.deepEqual(at('at 9:30 am', '21:30'), ['2027-01-15', null, null, 0]);
  assert.deepEqual(at('at noon', '12:00'), ['2027-01-15', '12:00', null, 0]);
  assert.deepEqual(at('at 14:30', '14:30'), ['2027-01-15', '14:30', null, 0]);
  assert.deepEqual(at('at 2:30', '14:30'), ['2027-01-15', '14:30', null, 1]);
  assert.deepEqual(at('from 2 to 4 pm', '14:00', { end: '16:00' }), ['2027-01-15', '14:00', '16:00', 0]);
  assert.deepEqual(at('from 11 to 2 pm', '11:00', { end: '14:00' }), ['2027-01-15', '11:00', '14:00', 1]);
  assert.deepEqual(at('for 9 people', '09:00'), ['2027-01-15', null, null, 0]);
  assert.deepEqual(at('at 2:00 PM Pacific', '14:00'), ['2027-01-15', '17:00', null, 1]);
  assert.deepEqual(at('from 2:00 to 3:00 PM (PT)', '14:00', { end: '15:00' }), ['2027-01-15', '17:00', '18:00', 1]);
  assert.deepEqual(at('at 10 pm PST', '22:00'), ['2027-01-16', '01:00', null, 1]);
  assert.deepEqual(at('at 2:00 PM ET', '14:00'), ['2027-01-15', '14:00', null, 0]);
  assert.equal(timeIn(flat('at 12:30 am'), [0, 11], '12:30'), null);
});

test('calendar: the right moment on both sides of a clock change, all-day days, and repeats', () => {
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
  assert.deepEqual(itemsIn(f, 'Work', from, to, NY).items.map((i) => [i.date, i.time]), [['2027-01-15', null]]);
  const weekly = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:w\r\nDTSTART:20261203T143000Z\r\nDTEND:20261203T150000Z\r\nRRULE:FREQ=WEEKLY\r\nEXDATE:20270121T143000Z\r\nSUMMARY:Call\r\nEND:VEVENT\r\nEND:VCALENDAR';
  assert.deepEqual(itemsIn(weekly, 'Work', from, to, NY).items.map((i) => `${i.date} ${i.time}`), ['2027-01-14 09:30']);
  assert.deepEqual(itemsIn('rubbish', 'Work', from, to, NY), { items: [], bad: 1 });
  // One time moved into these two weeks from outside them.
  const moved = weekly.replace('END:VCALENDAR', 'BEGIN:VEVENT\r\nUID:w\r\nRECURRENCE-ID:20270204T143000Z\r\nDTSTART:20270127T160000Z\r\nDTEND:20270127T163000Z\r\nSUMMARY:Call, moved\r\nEND:VEVENT\r\nEND:VCALENDAR');
  assert.deepEqual(itemsIn(moved, 'Work', from, to, NY).items.map((i) => `${i.date} ${i.title}`), ['2027-01-14 Call', '2027-01-27 Call, moved']);
});

test('calendar: a time with no zone is that time where you are, wherever the server is', () => {
  const from = momentOf('2027-01-14', '00:00', NY), to = momentOf('2027-01-28', '00:00', NY);
  const at = (dt: string, extra = '') => itemsIn(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:f\r\nDTSTART${dt}\r\n${extra}SUMMARY:F\r\nEND:VEVENT\r\nEND:VCALENDAR`, 'Work', from, to, NY).items.map((i) => `${i.date} ${i.time}`);
  assert.deepEqual(at(':20270115T093000'), ['2027-01-15 09:30']);
  assert.deepEqual(at(':20270115T093000', 'RRULE:FREQ=WEEKLY;COUNT=2\r\n'), ['2027-01-15 09:30', '2027-01-22 09:30']);
  assert.deepEqual(at(';TZID=America/Chicago:20270115T093000'), ['2027-01-15 10:30']);
  assert.deepEqual(at(';TZID=Nowhere:20270115T093000'), ['2027-01-15 09:30']);
});

test('calendar: every time goes by its own zone, not the one the event starts in', () => {
  const from = momentOf('2027-01-14', '00:00', NY), to = momentOf('2027-01-28', '00:00', NY);
  const show = (events: string[]) => itemsIn(['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e.split('\n'), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n'), 'Home', from, to, NY).items.map((i) => `${i.date} ${i.time}-${i.end} ${i.title}`);
  // Leaves New York at 9:00 and lands in Chicago at 10:30 there, which is 11:30 here.
  assert.deepEqual(show(['UID:a\nDTSTART;TZID=America/New_York:20270115T090000\nDTEND;TZID=America/Chicago:20270115T103000\nSUMMARY:Flight']), ['2027-01-15 09:00-11:30 Flight']);
  // The moved one names its old time in New York and its new one in Chicago. The old one must not show as well.
  assert.deepEqual(
    show(['UID:b\nDTSTART;TZID=America/New_York:20270115T090000\nDTEND;TZID=America/New_York:20270115T100000\nRRULE:FREQ=WEEKLY;COUNT=2\nSUMMARY:Class', 'UID:b\nRECURRENCE-ID;TZID=America/New_York:20270122T090000\nDTSTART;TZID=America/Chicago:20270123T090000\nDTEND;TZID=America/Chicago:20270123T100000\nSUMMARY:Class, moved']),
    ['2027-01-15 09:00-10:00 Class', '2027-01-23 10:00-11:00 Class, moved'],
  );
});

test('calendar: an entry that can never be read is left out, and the others still show', async () => {
  const from = momentOf('2027-01-14', '00:00', NY), to = momentOf('2027-01-28', '00:00', NY);
  const file = (n: string, extra = '', start = '20270115T150000Z') => ({ calendar: 'Work', ics: `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${n}\r\nDTSTART:${start}\r\n${extra}SUMMARY:${n}\r\nEND:VEVENT\r\nEND:VCALENDAR` });
  patience.ms = 700;
  const r = await readFiles([file('One'), file('Never', 'RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30\r\n'), file('Bad', '', 'rubbish'), file('Two')], from, to, NY);
  assert.deepEqual(r.items.map((i) => i.title), ['One', 'Two']);
  assert.equal(r.skipped, 2);
});

test('the page: gaps, subjects and days in words', () => {
  assert.deepEqual(words.gaps('Hi, [which day] works. See [1] and [your phone number].'), ['[which day]', '[your phone number]']);
  assert.equal(words.replySubject('RE: Hello'), 'RE: Hello');
  assert.equal(words.replySubject('(No subject)'), 'Re:');
  assert.equal(words.sayDay('2027-01-15', new Date('2026-12-27T12:00')), 'Friday, January 15, 2027');
  assert.equal(words.sayTime('09:30', '10:00'), '9:30 AM to 10:00 AM');
  assert.match(words.newKey(), /^[0-9a-f]{32}$/);
});
