import { Hono } from 'hono';
import { cards } from '../arcade/cards.js';
import { catchUp, chips, placeBet, practice, raceBet, readBet, readSide, record } from '../arcade/chips.js';
import type { ArcadeResponse, PracticeResponse, RaceBet } from '../arcade/types.js';
import { startJob } from '../factory/engine.js';
import { listJobs } from '../factory/store.js';
import { aiName, likelyRacers } from '../llm/index.js';
import { getSettings } from '../settings.js';

/** The Arcade. The contract is in ../arcade/types.ts. Real races are the App factory's own. */
export const router = new Hono();

const OPEN = ['working', 'waiting', 'paused', 'ready', 'stopped', 'failed'];
const DAY = 24 * 60 * 60_000;

router.get('/', (c) => {
  const jobs = listJobs();
  catchUp(jobs);
  // Cards come first: a new one brings chips with it.
  const shelf = cards(jobs);
  const racers = likelyRacers();
  return c.json({
    chips: chips(),
    cards: shelf,
    races: jobs
      .filter((j) => j.kind === 'factory' && OPEN.includes(j.status) && (!['stopped', 'failed'].includes(j.status) || Date.now() - j.updatedAt < DAY))
      .map((j) => ({ id: j.id, name: j.brief?.name ?? j.ask, status: j.status, message: j.message })),
    racers: racers && [aiName(racers[0]), aiName(racers[1])],
    record: record(),
    racesOn: !!getSettings().workflows?.enabled,
  } satisfies ArcadeResponse);
});
router.post('/race', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const side = readSide(b?.side), bet = readBet(b?.chips);
  const id = startJob({ kind: 'factory', ask: b?.ask, limitUsd: b?.limitUsd });
  placeBet(id, side, bet);
  return c.json({ id });
});
router.get('/race/:id', (c) => {
  // An older race opened straight from its link may not have its result written down yet.
  catchUp();
  return c.json(raceBet(c.req.param('id')) satisfies RaceBet);
});
router.post('/practice', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  return c.json(practice(readSide(b?.side), readBet(b?.chips)) satisfies PracticeResponse);
});
