import { Hono } from 'hono';
import { all, get, run as dbRun } from '../db.js';
import { startRun, cancelRun } from '../hub.js';
import { resolveModel } from '../llm/index.js';
import { id, HttpError, slugify } from '../util.js';
import { runResearch, type Report } from '../research/pipeline.js';
import { SOURCE_PACKS } from '../research/search.js';

export const router = new Hono();

router.get('/', (c) =>
  c.json(
    all("SELECT id, query, mode, status, run_id, created_at, updated_at, json_extract(report, '$.trust.score') AS trust, json_extract(report, '$.parent') AS parent FROM research ORDER BY created_at DESC LIMIT 200"),
  ),
);

router.get('/packs', (c) => c.json(Object.entries(SOURCE_PACKS).map(([id, p]) => ({ id, label: p.label, hint: p.hint }))));

function start(query: string, opts: { mode?: string; pack?: string; model?: string; verifierModel?: string; parent?: string; context?: string }) {
  const rid = id('res_');
  const mode = opts.mode === 'quick' ? 'quick' : 'deep';
  const pack = opts.pack && SOURCE_PACKS[opts.pack] ? opts.pack : 'web';
  const runH = startRun('research', { refId: rid, title: query.slice(0, 140), input: { mode, pack, model: resolveModel(opts.model, 'research') } });
  const now = Date.now();
  dbRun(
    'INSERT INTO research (id, query, mode, status, report, run_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    rid,
    query,
    mode,
    'running',
    JSON.stringify({ parent: opts.parent ?? null, pack }),
    runH.id,
    now,
    now,
  );
  void (async () => {
    try {
      const report = await runResearch(
        { query, mode, pack, model: opts.model, verifierModel: opts.verifierModel, context: opts.context },
        {
          signal: runH.signal,
          stage: (stage, label) => runH.emit({ type: 'stage', stage, label }),
          event: (ev) => runH.emit(ev as any),
          text: (d) => runH.text(d),
          cost: (usd) => runH.addCost(usd),
        },
      );
      dbRun('UPDATE research SET status = ?, report = ?, updated_at = ? WHERE id = ?', 'done', JSON.stringify({ ...report, parent: opts.parent ?? null }), Date.now(), rid);
      runH.emit({ type: 'report', reportId: rid });
      runH.finish({ trust: report.trust.score });
    } catch (e) {
      dbRun("UPDATE research SET status = ?, report = json_set(report, '$.error', ?), updated_at = ? WHERE id = ?", runH.signal.aborted ? 'cancelled' : 'error', (e as Error).message, Date.now(), rid);
      runH.fail(e);
    }
  })();
  return { id: rid, runId: runH.id };
}

router.post('/', async (c) => {
  const b = await c.req.json();
  const query = String(b.query ?? '').trim();
  if (!query) throw new HttpError(400, 'Ask a question.');
  return c.json(start(query, b));
});

router.get('/:id', (c) => {
  const row = get<any>('SELECT * FROM research WHERE id = ?', c.req.param('id'));
  if (!row) throw new HttpError(404, 'Not found');
  const thread = all<any>("SELECT id, query, status, created_at FROM research WHERE json_extract(report, '$.parent') = ? ORDER BY created_at", row.id);
  return c.json({ ...row, report: JSON.parse(row.report || '{}'), thread });
});

/** Follow-up question that builds on an earlier report. */
router.post('/:id/followup', async (c) => {
  const row = get<any>('SELECT * FROM research WHERE id = ?', c.req.param('id'));
  if (!row) throw new HttpError(404, 'Not found');
  const prior = JSON.parse(row.report || '{}') as Report;
  const b = await c.req.json();
  const query = String(b.query ?? '').trim();
  if (!query) throw new HttpError(400, 'Ask a question.');
  const root = (prior as any).parent ?? row.id;
  return c.json(start(query, { ...b, pack: b.pack ?? prior.pack, parent: root, context: `Earlier question: ${row.query}\nEarlier answer:\n${prior.answer ?? ''}` }));
});

router.post('/:id/cancel', (c) => {
  const row = get<any>('SELECT run_id FROM research WHERE id = ?', c.req.param('id'));
  return c.json({ ok: row ? cancelRun(row.run_id) : false });
});

router.delete('/:id', (c) => {
  dbRun('DELETE FROM research WHERE id = ?', c.req.param('id'));
  return c.json({ ok: true });
});

/** Export: Markdown with numbered sources and the verification appendix. */
router.get('/:id/export', (c) => {
  const row = get<any>('SELECT * FROM research WHERE id = ?', c.req.param('id'));
  if (!row) throw new HttpError(404, 'Not found');
  const r = JSON.parse(row.report || '{}') as Report;
  const md = [
    `# ${row.query}`,
    '',
    `_Atlas Studio research · ${new Date(row.created_at).toLocaleString()} · trust ${r.trust?.score ?? '—'}/100 (${r.trust?.label ?? '—'})_`,
    '',
    r.answer ?? '',
    '',
    '## Sources',
    ...(r.sources ?? []).filter((s) => s.cited).map((s) => `${s.n}. [${s.title}](${s.url}) — ${s.domain}${s.published ? `, ${s.published.slice(0, 10)}` : ''} (tier ${s.tier})`),
    '',
    '## Verification',
    ...(r.claims ?? []).map((cl) => `- **${cl.verdict}** — ${cl.text}${cl.sources.length ? ` [${cl.sources.join('][')}]` : ''}${cl.quote ? `\n  > ${cl.quote}${cl.quoteVerified ? '' : ' _(quote not found verbatim)_'}` : ''}${cl.note ? `\n  _${cl.note}_` : ''}`),
    ...(r.citations?.length ? ['', '## Case citations', ...r.citations.map((x) => `- ${x.claimedName ? `${x.claimedName}, ` : ''}${x.citation}: **${x.status}**${x.note ? ` — ${x.note}` : ''}${x.url ? ` (${x.url})` : ''}`)] : []),
  ].join('\n');
  c.header('Content-Type', 'text/markdown; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${slugify(row.query, 60)}.md"`);
  return c.body(md);
});
