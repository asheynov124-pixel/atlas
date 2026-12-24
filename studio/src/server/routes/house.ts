import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { continueJob, makeSheet, readJob, removeJob, saveNumbers, startJob, stopJob, summaries } from '../house/engine.js';
import { rememberedYou } from '../house/store.js';
import { PICTURES, type HouseResponse, type ListHousesResponse, type StartHouseResponse } from '../house/types.js';

/** Buy a house or walk away. The contract is in ../house/types.ts, the sums in ../house/maths.ts, the work in ../house/engine.ts. */
export const router = new Hono();
export { resumeHouseJobs } from '../house/engine.js';

const body = (c: Context) => c.req.json().catch(() => ({}));

router.use('*', bodyLimit({ maxSize: PICTURES.max * PICTURES.chars + 500_000, onError: (c) => c.json({ error: 'Those pictures are too big to send together. Try fewer.' }, 413) }));

router.get('/', (c) => c.json({ houses: summaries(), you: rememberedYou() } satisfies ListHousesResponse));
router.post('/', async (c) => c.json({ id: startJob(await body(c)) } satisfies StartHouseResponse));
router.get('/:id', (c) => c.json({ house: readJob(c.req.param('id')) } satisfies HouseResponse));
router.delete('/:id', async (c) => {
  await removeJob(c.req.param('id'));
  return c.json({ ok: true });
});
router.post('/:id/stop', async (c) => c.json({ house: await stopJob(c.req.param('id')) } satisfies HouseResponse));
router.post('/:id/continue', async (c) => c.json({ house: continueJob(c.req.param('id'), await body(c)) } satisfies HouseResponse));
router.put('/:id/numbers', async (c) => c.json({ house: saveNumbers(c.req.param('id'), await body(c)) } satisfies HouseResponse));
router.post('/:id/sheet', async (c) => {
  const { name, file } = await makeSheet(c.req.param('id'), await body(c));
  return new Response(file as any, { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${name}"` } });
});
