import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { config, ensureDirs } from './config.js';
import { db } from './db.js';
import { requireAuth } from './auth.js';
import { startBackups } from './backup.js';
import { markInterruptedRuns } from './hub.js';
import { core } from './routes/core.js';
import { router as projects } from './routes/projects.js';
import { router as research } from './routes/research.js';
import { router as documents } from './routes/documents.js';
import { router as marketplace } from './routes/marketplace.js';
import { router as agents, publicRouter as publicAgents, startScheduler } from './routes/agents.js';
import { router as lab } from './routes/lab.js';
import { router as arcade } from './routes/arcade.js';
import { router as factory, resumeFactoryJobs } from './routes/factory.js';
import { router as duel, startDuels } from './routes/duel.js';
import { router as house, resumeHouseJobs } from './routes/house.js';
import { router as mail } from './routes/mail.js';
import { clearOldBrowsers } from './tester/browser.js';
import { router as tests, endCutOffTests } from './routes/tests.js';
import { router as trade, resumeTradeJobs, startTrades } from './routes/trade.js';
import { router as appRuntime } from './routes/appRuntime.js';
import { previewRouter } from './builder/serve.js';
import { closeAll as closeMcp } from './mcp/manager.js';
import { HttpError } from './util.js';

ensureDirs();
db();
markInterruptedRuns();
endCutOffTests();
clearOldBrowsers();
// Always on means one job's mistake must not take every other job down with it.
process.on('unhandledRejection', (e) => console.error('[atlas] something failed with nobody waiting for it', e));

export const app = new Hono();

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as any);
  console.error('[atlas]', err);
  return c.json({ error: err.message || 'Internal error' }, 500);
});

// Sandboxed previews, published apps and private links carry their own CSP; everything else gets strict headers.
app.use('*', async (c, next) => {
  if (/^\/(preview|apps|s)\//.test(c.req.path)) return next();
  return secureHeaders({ crossOriginEmbedderPolicy: false, contentSecurityPolicy: undefined, xFrameOptions: 'SAMEORIGIN' })(c, next);
});
app.use('*', async (c, next) => {
  // SSE must not be buffered by compression.
  if (c.req.path.endsWith('/events')) return next();
  return compress()(c, next);
});

const api = new Hono();
api.use('*', requireAuth);
api.route('/', core);
api.route('/projects', projects);
api.route('/research', research);
api.route('/documents', documents);
api.route('/marketplace', marketplace);
api.route('/agents', agents);
api.route('/lab', lab);
api.route('/factory', factory);
api.route('/arcade', arcade);
api.route('/duel', duel);
api.route('/house', house);
api.route('/trade', trade);
api.route('/tests', tests);
api.route('/mail', mail);
api.route('/app-runtime', appRuntime);
api.route('/public', publicAgents);
api.all('*', (c) => c.json({ error: 'not found' }, 404));
app.route('/api', api);

app.route('/', previewRouter);

// The web app (built by `npm run build`). SPA fallback to index.html.
if (fs.existsSync(config.webDist)) {
  app.use('/assets/*', serveStatic({ root: path.relative(process.cwd(), config.webDist) }));
  app.use('/*', serveStatic({ root: path.relative(process.cwd(), config.webDist) }));
  app.get('*', (c) => c.html(fs.readFileSync(path.join(config.webDist, 'index.html'), 'utf8')));
} else {
  app.get('/', (c) => c.text('Atlas Studio API is running. Build the web app with `npm run build`, or use `npm run dev` for development.'));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('server', 'index.ts'));
if (isMain || process.env.ATLAS_START === '1') {
  const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
    console.log(`\n  Atlas Studio → http://localhost:${info.port}  (data: ${config.dataDir})\n`);
  });
  startScheduler();
  startBackups();
  resumeFactoryJobs();
  startDuels();
  resumeHouseJobs();
  resumeTradeJobs();
  startTrades();
  const shutdown = async () => {
    console.log('Shutting down…');
    await closeMcp();
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
