import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { zipSync, strToU8 } from 'fflate';
import { all, get, run } from '../db.js';
import { cancelRun, startRun } from '../hub.js';
import { config } from '../config.js';
import { getSecret } from '../secrets.js';
import { resolveInside, HttpError, slugify } from '../util.js';
import {
  createCheckpoint,
  createProject,
  createProjectFromFiles,
  deleteProject,
  fileTree,
  getProject,
  listCheckpoints,
  listProjects,
  newSlug,
  projectDir,
  readFiles,
  restoreCheckpoint,
  touchProject,
  updateProject,
} from '../builder/projects.js';
import { activeRunFor, refuseDuringWorkflow, startTurn, type TurnInput } from '../builder/agent.js';
import { bundleProject, formatErrors } from '../builder/bundler.js';
import { renderApp } from '../builder/serve.js';
import { createShare, deleteShare, listShares, newPasscode, updateShare } from '../builder/shares.js';
import { execIn } from '../agent/tools/shell.js';
import { runtimeToken } from '../auth.js';

export const router = new Hono();

router.get('/', (c) => c.json(listProjects()));

router.post('/', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const prompt: string = (body.prompt ?? '').trim();
  const project = createProject(body.name?.trim() || 'Untitled app', prompt.slice(0, 500) || undefined);
  if (body.model || body.engine) updateProject(project.id, { settings: { model: body.model, engine: body.engine } });
  let runId: string | undefined;
  if (prompt) runId = startTurn(project.id, { prompt, mode: body.mode === 'plan' ? 'plan' : 'build', model: body.model, engine: body.engine }).runId;
  return c.json({ id: project.id, runId });
});

router.get('/:id', (c) => {
  const pid = c.req.param('id');
  const project = getProject(pid);
  const messages = all('SELECT id, role, mode, content, meta, created_at FROM project_messages WHERE project_id = ? ORDER BY created_at', pid).map((m: any) => ({
    ...m,
    meta: JSON.parse(m.meta || '{}'),
  }));
  return c.json({
    project,
    messages,
    activeRunId: activeRunFor(pid) ?? null,
    publicUrl: project.publish_slug && project.published_at ? `${config.publicUrl || ''}/apps/${project.publish_slug}/` : null,
  });
});

router.patch('/:id', async (c) => {
  const body = await c.req.json();
  return c.json(updateProject(c.req.param('id'), { name: body.name, description: body.description, icon: body.icon, settings: body.settings }));
});

router.delete('/:id', (c) => {
  refuseDuringWorkflow(c.req.param('id'));
  deleteProject(c.req.param('id'));
  return c.json({ ok: true });
});

router.post('/:id/duplicate', (c) => {
  const p = getProject(c.req.param('id'));
  const copy = createProjectFromFiles(`${p.name} (copy)`, readFiles(p.id), { description: p.description ?? undefined, template: p.template ?? undefined, settings: { allowShell: p.settings.allowShell, aiPerHour: p.settings.aiPerHour } });
  return c.json({ id: copy.id });
});

router.post('/:id/turn', async (c) => {
  const pid = c.req.param('id');
  const body = (await c.req.json()) as TurnInput;
  if (!body.prompt?.trim() && !body.planMessageId && !body.fixError) throw new HttpError(400, 'Say what you want to build or change.');
  const images = (body.images ?? []).filter((i) => /^image\/(png|jpe?g|gif|webp)$/.test(i.mediaType) && i.data.length < 8_000_000).slice(0, 6);
  try {
    return c.json(startTurn(pid, { ...body, prompt: body.prompt ?? '', mode: body.mode === 'plan' ? 'plan' : 'build', images }));
  } catch (e) {
    throw new HttpError(409, (e as Error).message);
  }
});

router.post('/:id/cancel', (c) => {
  const r = activeRunFor(c.req.param('id'));
  return c.json({ ok: r ? cancelRun(r) : false });
});

// ——— files ———
router.get('/:id/files', (c) => c.json(fileTree(c.req.param('id'))));

router.get('/:id/file', (c) => {
  const abs = resolveInside(projectDir(c.req.param('id')), c.req.query('path') ?? '');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new HttpError(404, 'No such file');
  return c.json({ path: c.req.query('path'), content: fs.readFileSync(abs, 'utf8') });
});

router.put('/:id/file', async (c) => {
  const pid = c.req.param('id');
  const { path: rel, content } = await c.req.json();
  if (typeof rel !== 'string' || typeof content !== 'string') throw new HttpError(400, 'path and content required');
  refuseDuringWorkflow(pid);
  const abs = resolveInside(projectDir(pid), rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  touchProject(pid);
  return c.json({ ok: true });
});

router.delete('/:id/file', (c) => {
  const pid = c.req.param('id');
  refuseDuringWorkflow(pid);
  const abs = resolveInside(projectDir(pid), c.req.query('path') ?? '');
  if (abs === projectDir(pid)) throw new HttpError(400, 'Refusing to delete the project root');
  fs.rmSync(abs, { force: true, recursive: true });
  touchProject(pid);
  return c.json({ ok: true });
});

// ——— build health ———
router.get('/:id/check', async (c) => {
  const r = await bundleProject(projectDir(c.req.param('id')), { noCache: true });
  return c.json({ ok: r.ok, errors: r.errors, message: r.ok ? '' : formatErrors(r), warnings: r.warnings, missingDeps: r.missingDeps, ms: r.ms, sizeKb: Math.round(r.js.length / 1024) });
});

// ——— checkpoints ———
router.get('/:id/checkpoints', (c) => c.json(listCheckpoints(c.req.param('id'))));
router.post('/:id/checkpoints', async (c) => {
  const { label } = await c.req.json().catch(() => ({}));
  return c.json({ id: createCheckpoint(c.req.param('id'), label || 'Manual checkpoint') });
});
router.post('/:id/checkpoints/:cid/restore', (c) => {
  refuseDuringWorkflow(c.req.param('id'));
  restoreCheckpoint(c.req.param('id'), c.req.param('cid'));
  return c.json({ ok: true });
});

// ——— the app's data (Base44-style data panel) ———
router.get('/:id/data', (c) => c.json(all('SELECT collection, COUNT(*) AS count, MAX(updated_at) AS updated_at FROM app_data WHERE project_id = ? GROUP BY collection ORDER BY collection', c.req.param('id'))));
router.get('/:id/data/:coll', (c) =>
  c.json(
    all('SELECT id, data, created_at, updated_at FROM app_data WHERE project_id = ? AND collection = ? ORDER BY created_at DESC LIMIT 1000', c.req.param('id'), c.req.param('coll')).map((r: any) => ({
      ...JSON.parse(r.data),
      id: r.id,
      created_at: r.created_at,
      updated_at: r.updated_at,
    })),
  ),
);
router.delete('/:id/data/:coll/:rid', (c) => {
  run('DELETE FROM app_data WHERE project_id = ? AND collection = ? AND id = ?', c.req.param('id'), c.req.param('coll'), c.req.param('rid'));
  return c.json({ ok: true });
});

// ——— export / publish / deploy ———
router.get('/:id/export', (c) => {
  const p = getProject(c.req.param('id'));
  const files = readFiles(p.id, 50_000_000);
  const entries: Record<string, Uint8Array> = {};
  for (const [rel, content] of Object.entries(files)) entries[rel] = strToU8(content);
  entries['.env.example'] = strToU8(
    `# Point the Atlas SDK (src/lib/atlas.ts) at your Atlas Studio server so data and AI keep working.\nVITE_ATLAS_URL=${config.publicUrl || 'https://your-atlas-host'}\nVITE_ATLAS_APP=${p.id}\nVITE_ATLAS_TOKEN=${runtimeToken(p.id)}\n`,
  );
  const zip = zipSync(entries, { level: 6 });
  c.header('Content-Type', 'application/zip');
  c.header('Content-Disposition', `attachment; filename="${slugify(p.name)}.zip"`);
  return c.body(zip as any);
});

router.post('/:id/publish', async (c) => {
  const pid = c.req.param('id');
  const { publish = true, slug } = await c.req.json().catch(() => ({}));
  const p = getProject(pid);
  if (!publish) {
    run('UPDATE projects SET published_at = NULL WHERE id = ?', pid);
    return c.json({ published: false });
  }
  const s = slug ? slugify(slug, 40) : p.publish_slug ?? newSlug(p.name);
  if (get('SELECT 1 FROM projects WHERE publish_slug = ? AND id != ?', s, pid)) throw new HttpError(409, 'That address is taken');
  const check = await bundleProject(projectDir(pid), { noCache: true });
  if (!check.ok) throw new HttpError(400, `Fix the build errors before publishing:\n${formatErrors(check)}`);
  run('UPDATE projects SET publish_slug = ?, published_at = ? WHERE id = ?', s, Date.now(), pid);
  return c.json({ published: true, slug: s, path: `/apps/${s}/`, url: config.publicUrl ? `${config.publicUrl}/apps/${s}/` : null });
});

// Private links, one for each person.
router.get('/:id/shares', (c) => c.json({ shares: listShares(getProject(c.req.param('id')).id), suggested: newPasscode() }));
router.post('/:id/shares', async (c) => {
  const pid = getProject(c.req.param('id')).id;
  const body = await c.req.json();
  const check = await bundleProject(projectDir(pid), { noCache: true });
  if (!check.ok) throw new HttpError(400, `Fix the build errors before sharing:\n${formatErrors(check)}`);
  return c.json(createShare(pid, body));
});
router.patch('/:id/shares/:sid', async (c) => c.json(updateShare(c.req.param('id'), c.req.param('sid'), await c.req.json())));
router.delete('/:id/shares/:sid', (c) => {
  deleteShare(c.req.param('id'), c.req.param('sid'));
  return c.json({ ok: true });
});

/**
 * Deploy to Cloudflare Pages. The published page is self-contained (bundle inlined, packages
 * from a CDN), so we write it to a folder and hand it to Wrangler — no npm install needed.
 */
router.post('/:id/deploy/cloudflare', async (c) => {
  const pid = c.req.param('id');
  const p = getProject(pid);
  const token = getSecret('cloudflare');
  if (!token) throw new HttpError(400, 'Add a Cloudflare API token in Settings first.');
  if (!config.publicUrl) throw new HttpError(400, 'Set ATLAS_PUBLIC_URL (your tunnel hostname) so the deployed app can reach its data on this server.');
  const runH = startRun('build', { refId: pid, title: `Deploy ${p.name} to Cloudflare Pages` });
  void (async () => {
    try {
      runH.emit({ type: 'notice', message: 'Rendering the app…' });
      const html = await renderApp(pid, { report: false, runtimeBase: `${config.publicUrl}/api/app-runtime/${pid}`, basePath: '/' });
      if (!html) throw new Error('Project not found');
      const out = path.join(config.dataDir, 'exports', `cf-${pid}`);
      fs.rmSync(out, { recursive: true, force: true });
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, 'index.html'), html);
      const pub = path.join(projectDir(pid), 'public');
      if (fs.existsSync(pub)) fs.cpSync(pub, out, { recursive: true });
      fs.writeFileSync(path.join(out, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n');
      const accounts = await fetch('https://api.cloudflare.com/client/v4/accounts', { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json() as any);
      const accountId = accounts?.result?.[0]?.id;
      if (!accountId) throw new Error('Could not find a Cloudflare account for this token');
      const name = (p.publish_slug ?? slugify(p.name, 50)).replace(/[^a-z0-9-]/g, '-');
      runH.emit({ type: 'notice', message: `Deploying to Cloudflare Pages project “${name}”…` });
      await execIn(out, `npx -y wrangler@4 pages project create ${JSON.stringify(name)} --production-branch main || true`, {
        timeoutMs: 180_000,
        sandbox: false,
        env: { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId },
      });
      const r = await execIn(out, `npx -y wrangler@4 pages deploy . --project-name ${JSON.stringify(name)} --branch main --commit-dirty=true`, {
        timeoutMs: 300_000,
        sandbox: false,
        env: { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId },
      });
      runH.text(r.stdout + (r.stderr ? `\n${r.stderr}` : ''));
      if (r.code !== 0) throw new Error('Wrangler deploy failed — see the log above.');
      const url = (r.stdout.match(/https:\/\/[^\s]+\.pages\.dev/) ?? [])[0];
      updateProject(pid, { settings: { cloudflareUrl: url } });
      runH.finish({ url });
    } catch (e) {
      runH.fail(e);
    }
  })();
  return c.json({ runId: runH.id });
});
