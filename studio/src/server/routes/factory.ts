import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { changeVersion, continueJob, finishJob, pickWinner, readJob, removeJob, savePhoneTest, startJob, stopJob, summaries } from '../factory/engine.js';
import { PROBE_LIMITS, type JobResponse, type ListJobsResponse, type StartJobResponse } from '../factory/types.js';

/** App factory and Clone and beat. The contract is in ../factory/types.ts, the work in ../factory/engine.ts. */
export const router = new Hono();
export { resumeFactoryJobs } from '../factory/engine.js';

const body = (c: Context) => c.req.json().catch(() => ({}));

router.get('/', (c) => c.json({ jobs: summaries() } satisfies ListJobsResponse));
router.post('/', async (c) => c.json({ id: startJob(await body(c)) } satisfies StartJobResponse));
router.get('/:id', async (c) => c.json({ job: await readJob(c.req.param('id')) } satisfies JobResponse));
router.delete('/:id', async (c) => {
  await removeJob(c.req.param('id'));
  return c.json({ ok: true });
});
router.post('/:id/stop', async (c) => c.json({ job: await stopJob(c.req.param('id')) } satisfies JobResponse));
router.post('/:id/continue', async (c) => c.json({ job: await continueJob(c.req.param('id'), await body(c)) } satisfies JobResponse));
router.post('/:id/pick', async (c) => c.json({ job: await pickWinner(c.req.param('id'), await body(c)) } satisfies JobResponse));
router.post('/:id/change', async (c) => c.json({ job: await changeVersion(c.req.param('id'), await body(c)) } satisfies JobResponse));
router.post('/:id/finish', async (c) => c.json({ job: await finishJob(c.req.param('id'), await body(c)) } satisfies JobResponse));
router.post('/:id/probe', bodyLimit({ maxSize: PROBE_LIMITS.bodyBytes, onError: (c) => c.json({ error: 'That phone test report is too long.' }, 413) }), async (c) =>
  c.json({ job: await savePhoneTest(c.req.param('id'), await body(c)) } satisfies JobResponse),
);
