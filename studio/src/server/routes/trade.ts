import { Hono, type Context } from 'hono';
import { continueJob, overview, readJob, removeJob, startJob, stopJob } from '../trade/engine.js';
import { findStocks, quote } from '../trade/market.js';
import type { FindResponse, ListTradesResponse, QuoteResponse, StartTradeResponse, TradeResponse } from '../trade/types.js';

/** Kill my trade. The contract is in ../trade/types.ts, the sums in ../trade/maths.ts, the work in ../trade/engine.ts. */
export const router = new Hono();
export { resumeTradeJobs } from '../trade/engine.js';
export { startTrades } from '../trade/follow.js';

const body = (c: Context) => c.req.json().catch(() => ({}));

router.get('/', (c) => c.json(overview() satisfies ListTradesResponse));
router.get('/find', async (c) => c.json({ stocks: await findStocks(c.req.query('q') ?? '') } satisfies FindResponse));
router.get('/quote/:symbol', async (c) => c.json((await quote(c.req.param('symbol'))) satisfies QuoteResponse));
router.post('/', async (c) => c.json({ id: await startJob(await body(c)) } satisfies StartTradeResponse));
router.get('/:id', (c) => c.json({ trade: readJob(c.req.param('id')) } satisfies TradeResponse));
router.delete('/:id', async (c) => {
  await removeJob(c.req.param('id'));
  return c.json({ ok: true });
});
router.post('/:id/stop', async (c) => c.json({ trade: await stopJob(c.req.param('id')) } satisfies TradeResponse));
router.post('/:id/continue', async (c) => c.json({ trade: continueJob(c.req.param('id'), await body(c)) } satisfies TradeResponse));
