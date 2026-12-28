import { Hono } from 'hono';
import { startRun } from '../hub.js';
import { get } from '../db.js';
import { HttpError } from '../util.js';
import { DOC_TYPES, type DocType, type MemoContent, type SheetContent, type SlidesContent, type AnimationContent } from '../docs/model.js';
import { createDoc, deleteDoc, duplicateDoc, getDoc, listDocs, listVersions, restoreVersion, saveDoc } from '../docs/store.js';
import { editDoc, generateDoc } from '../docs/generate.js';
import { resolveModel } from '../llm/index.js';
import { memoToDocx, memoToHtml, slidesToHtml, slidesToPptx, sheetToCsv, sheetToXlsx, animationToHtml } from '../docs/export.js';

/** Documents API — mounted at /api/documents. */
export const router = new Hono();

const asType = (t: unknown): DocType => {
  if (!DOC_TYPES.includes(t as DocType)) throw new HttpError(400, `type must be one of ${DOC_TYPES.join(', ')}`);
  return t as DocType;
};

function activeRun(docId: string): string | null {
  return get<{ id: string }>("SELECT id FROM runs WHERE kind = 'doc' AND ref_id = ? AND status = 'running' ORDER BY started_at DESC LIMIT 1", docId)?.id ?? null;
}

router.get('/', (c) => c.json(listDocs(c.req.query('type'))));

router.post('/', async (c) => {
  const b = await c.req.json();
  return c.json(createDoc(asType(b.type), String(b.title ?? 'Untitled')));
});

router.post('/generate', async (c) => {
  const b = await c.req.json();
  const type = asType(b.type);
  const prompt = String(b.prompt ?? '').trim();
  if (!prompt) throw new HttpError(400, 'Describe what you want to make.');
  const title = prompt.replace(/\s+/g, ' ').slice(0, 70) + (prompt.length > 70 ? '…' : '');
  const doc = createDoc(type, title);
  const run = startRun('doc', { refId: doc.id, title: `New ${type}: ${title}`, input: { type, prompt, model: resolveModel(b.model, 'docs') } });
  void generateDoc(run, doc.id, type, prompt, b.model);
  return c.json({ id: doc.id, runId: run.id });
});

router.get('/:id', (c) => {
  const d = getDoc(c.req.param('id'));
  return c.json({ ...d, activeRun: activeRun(d.id) });
});

router.put('/:id', async (c) => {
  const b = await c.req.json();
  const d = saveDoc(c.req.param('id'), { title: typeof b.title === 'string' ? b.title : undefined, content: b.content });
  return c.json({ id: d.id, title: d.title, updated_at: d.updated_at });
});

router.delete('/:id', (c) => {
  deleteDoc(c.req.param('id'));
  return c.json({ ok: true });
});

router.post('/:id/duplicate', (c) => c.json(duplicateDoc(c.req.param('id'))));

router.post('/:id/ai', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json();
  const instruction = String(b.instruction ?? '').trim();
  if (!instruction) throw new HttpError(400, 'Say what to change.');
  if (activeRun(id)) throw new HttpError(409, 'An AI change is already running on this document.');
  const d = getDoc(id);
  const run = startRun('doc', { refId: id, title: `Edit ${d.title}: ${instruction.slice(0, 80)}`, input: { instruction, model: b.model } });
  void editDoc(run, id, instruction, b.model, typeof b.selection === 'string' ? b.selection : undefined);
  return c.json({ runId: run.id });
});

router.get('/:id/versions', (c) => c.json(listVersions(c.req.param('id'))));
router.post('/:id/versions/:vid/restore', (c) => c.json(restoreVersion(c.req.param('id'), c.req.param('vid'))));
router.post('/:id/snapshot', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const d = getDoc(c.req.param('id'));
  saveDoc(d.id, {}, String(b.label ?? 'Manual snapshot'));
  return c.json({ ok: true });
});

const safeName = (s: string) => s.replace(/[^\w\s.-]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 80) || 'document';

function attachment(body: string | Buffer, name: string, type: string) {
  return new Response(body as any, {
    headers: {
      'content-type': type,
      'content-disposition': `attachment; filename="${safeName(name).replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}

router.get('/:id/export/:format', async (c) => {
  const d = getDoc(c.req.param('id'));
  const f = c.req.param('format');
  const n = safeName(d.title);
  switch (`${d.type}:${f}`) {
    case 'memo:docx':
      return attachment(await memoToDocx(d.content as MemoContent, d.title), `${n}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    case 'memo:md':
      return attachment((d.content as MemoContent).markdown, `${n}.md`, 'text/markdown; charset=utf-8');
    case 'memo:html':
      return attachment(memoToHtml(d.content as MemoContent, d.title), `${n}.html`, 'text/html; charset=utf-8');
    case 'slides:pptx':
      return attachment(await slidesToPptx(d.content as SlidesContent, d.title), `${n}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    case 'slides:html':
      return attachment(slidesToHtml(d.content as SlidesContent, d.title), `${n}.html`, 'text/html; charset=utf-8');
    case 'sheet:xlsx':
      return attachment(await sheetToXlsx(d.content as SheetContent, d.title), `${n}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    case 'sheet:csv':
      return attachment(sheetToCsv(d.content as SheetContent, c.req.query('sheet')), `${n}.csv`, 'text/csv; charset=utf-8');
    case 'animation:html':
      return attachment(animationToHtml(d.content as AnimationContent), `${n}.html`, 'text/html; charset=utf-8');
    case 'whiteboard:excalidraw':
      return attachment(
        JSON.stringify({ type: 'excalidraw', version: 2, source: 'atlas-studio', ...(d.content as any), skeleton: undefined }, null, 2),
        `${n}.excalidraw`,
        'application/json',
      );
  }
  if (f === 'json') return attachment(JSON.stringify({ type: d.type, title: d.title, content: d.content }, null, 2), `${n}.json`, 'application/json');
  throw new HttpError(400, `Can't export a ${d.type} as ${f}`);
});

/** Print-optimized HTML; the browser's "Save as PDF" produces the PDF. */
router.get('/:id/print', (c) => {
  const d = getDoc(c.req.param('id'));
  if (d.type === 'memo') return c.html(memoToHtml(d.content as MemoContent, d.title, { print: true }));
  if (d.type === 'slides') return c.html(slidesToHtml(d.content as SlidesContent, d.title, { print: true }));
  throw new HttpError(400, 'Print view is available for documents and slides.');
});
