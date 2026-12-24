import { Hono } from 'hono';
import { checkNow, lockYours, overview, setWeekly, startWeek } from '../duel/duel.js';

/** Forecast duel. The contract is in ../duel/types.ts; every reply is the whole page's data. */
export const router = new Hono();

/** Called once when the server starts: finish an interrupted week, and pick up weekly duels he has switched on. */
export { startDuels } from '../duel/duel.js';

router.get('/', (c) => c.json(overview()));

router.post('/start', async (c) => {
  await startWeek('you');
  return c.json(overview());
});

router.post('/check', async (c) => {
  await checkNow();
  return c.json(overview());
});

router.post('/weekly', async (c) => {
  setWeekly(await c.req.json().catch(() => ({})));
  return c.json(overview());
});

router.post('/:week/lock', async (c) => {
  await lockYours(c.req.param('week'), (await c.req.json().catch(() => ({})))?.chances);
  return c.json(overview());
});
