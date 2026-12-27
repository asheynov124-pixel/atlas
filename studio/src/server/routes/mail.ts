import { Hono, type Context } from 'hono';
import { connectAccount, disconnectAccount, savedAccount } from '../mail/account.js';
import { draftReply, findDates, mailAi } from '../mail/ai.js';
import { listMail, publicMail, readMail, saveDraft, sendMail } from '../mail/box.js';
import { addEvent, agenda, calendarStatus, eventFile, forgetCalendars, pickCalendar, readEvent, readZone } from '../mail/calendar.js';
import type { MailStatus } from '../mail/types.js';

/** Email and calendar. The contract is in ../mail/types.ts. Nothing here is offered to any AI as a tool. */
export const router = new Hono();
const body = (c: Context) => c.req.json().catch(() => ({}));

async function status(): Promise<MailStatus> {
  const a = savedAccount();
  return { account: a && { provider: a.provider, email: a.email, name: a.name }, ai: mailAi(), calendar: a ? await calendarStatus() : null };
}

router.get('/', async (c) => c.json(await status()));
router.put('/account', async (c) => {
  await connectAccount(await body(c));
  forgetCalendars();
  return c.json(await status());
});
router.delete('/account', async (c) => {
  await disconnectAccount();
  forgetCalendars();
  return c.json(await status());
});

router.get('/messages', async (c) => c.json(await listMail(c.req.query('search') ?? '', Number(c.req.query('before')) || null)));
router.get('/messages/:id', async (c) => c.json(publicMail((await readMail([c.req.param('id')]))[0])));
router.post('/messages/:id/draft', async (c) => {
  const b = await body(c);
  return c.json(await draftReply(c.req.param('id'), b.wish, readZone(b.tz), c.req.raw.signal));
});
router.post('/drafts', async (c) => {
  await saveDraft(await body(c));
  return c.json({ ok: true });
});
router.post('/send', async (c) => c.json(await sendMail(await body(c))));

router.post('/dates', async (c) => {
  const b = await body(c);
  return c.json(await findDates(b.ids, readZone(b.tz), c.req.raw.signal));
});
router.get('/agenda', async (c) => c.json(await agenda(readZone(c.req.query('tz')))));
router.put('/calendar', async (c) => {
  await pickCalendar((await body(c)).id);
  return c.json(await status());
});
router.post('/events', async (c) => {
  const b = await body(c);
  return c.json(await addEvent(readEvent(b), b.calendar));
});
/** For any other calendar: a phone or computer opens this file and offers to add it. */
router.post('/event-file', async (c) => c.body(eventFile(readEvent(await body(c))), 200, { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="event.ics"' }));
