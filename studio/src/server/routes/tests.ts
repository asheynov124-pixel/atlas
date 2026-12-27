import { Hono } from 'hono';
import { readShot, readTests, startTest, stopTest } from '../tester/engine.js';

/** The app tester. The contract is in ../tester/types.ts, the browser in ../tester/browser.ts, what it does in ../tester/drive.ts. */
export const router = new Hono();
export { endCutOffTests } from '../tester/store.js';

router.get('/app/:pid', (c) => c.json(readTests(c.req.param('pid'))));
router.post('/app/:pid', (c) => {
  startTest(c.req.param('pid'));
  return c.json(readTests(c.req.param('pid')));
});
router.post('/:id/stop', (c) => {
  stopTest(c.req.param('id'));
  return c.json({ ok: true });
});
router.get('/:id/shots/:n', (c) => {
  const jpeg = readShot(c.req.param('id'), Number(c.req.param('n')));
  return c.body(new Uint8Array(jpeg), 200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' });
});
