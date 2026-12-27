import fs from 'node:fs';
import path from 'node:path';
import { bundleProject, formatErrors } from '../builder/bundler.js';
import { getProject, projectDir } from '../builder/projects.js';
import { isBeingWorkedOn } from '../builder/agent.js';
import { renderApp } from '../builder/serve.js';
import { PROBE_CSP, readReport } from '../factory/probe.js';
import { printOf } from '../factory/review.js';
import { PROBE_MESSAGE, PROBE_SIZE, type ProbeReport } from '../factory/types.js';
import { cancelRun, startRun } from '../hub.js';
import { HttpError, id } from '../util.js';
import { addressOf, browserPath, NO_BROWSER, openBrowser, serveApp } from './browser.js';
import { CouldntTest, useApp } from './drive.js';
import { addTest, getTest, saveTest, shotsDir, testsOf, type SavedTest } from './store.js';
import { LIMITS, type AppTest, type TestsResponse } from './types.js';

// ——— one at a time: the machine this lives on is small, and a browser is not ———

let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
function inTurn<T>(signal: AbortSignal, f: () => Promise<T>): Promise<T> {
  waiting++;
  const mine = line.then(() => {
    waiting--;
    signal.throwIfAborted();
    return f();
  });
  line = mine.catch(() => {});
  // Stop answers at once, even in the queue. The one after still waits until this one has cleared up.
  return Promise.race([mine, stopped(signal)]);
}

const stopped = (signal: AbortSignal) =>
  new Promise<never>((_, no) => {
    if (signal.aborted) no(signal.reason);
    else signal.addEventListener('abort', () => no(signal.reason), { once: true });
  });

const view = ({ print, ...t }: SavedTest, current: string): AppTest => ({ ...t, outOfDate: t.status !== 'working' && print !== current });

export function readTests(projectId: string): TestsResponse {
  getProject(projectId);
  const tests = testsOf(projectId);
  const current = tests.length ? printOf(projectId) : '';
  return { tests: tests.map((t) => view(t, current)), unavailable: browserPath() ? null : NO_BROWSER };
}

export function startTest(projectId: string): string {
  const project = getProject(projectId);
  if (!browserPath()) throw new HttpError(503, NO_BROWSER);
  if (testsOf(projectId).some((t) => t.status === 'working')) throw new HttpError(409, 'This app is already being tested.');
  if (isBeingWorkedOn(projectId)) throw new HttpError(409, 'An AI is changing this app right now. Test it once that is done.');
  if (waiting >= LIMITS.waiting) throw new HttpError(429, 'Other tests are waiting. Try again once they are done.');
  const run = startRun('test', { refId: projectId, title: `Test ${project.name}` });
  const t: SavedTest = { id: id('tst_'), projectId, status: 'working', message: 'Waiting for another test to finish.', runId: run.id, report: null, print: printOf(projectId), createdAt: Date.now(), endedAt: null };
  addTest(t);
  const dir = shotsDir(t.id);
  void inTurn(run.signal, async () => {
    // An AI may have started on it, or the files changed, while this waited.
    if (isBeingWorkedOn(projectId)) throw new HttpError(409, 'An AI started changing this app while the test waited. Test it once that is done.');
    t.print = printOf(projectId);
    t.message = 'Opening the app.';
    saveTest(t);
    const built = await bundleProject(projectDir(projectId));
    if (!built.ok) {
      t.report = { steps: [], problems: [{ text: `It doesn’t open: ${formatErrors(built).slice(0, 1500)}`, serious: true }], pressed: 0, filled: 0, left: [], summary: 'It doesn’t open, so there was nothing to press.' };
      return;
    }
    fs.mkdirSync(dir, { recursive: true });
    t.report = await useApp(projectId, {
      signal: run.signal,
      step: (r) => {
        if (t.endedAt) return;
        t.report = r;
        t.message = r.steps.at(-1)?.did ?? '';
        saveTest(t);
      },
      shot: (n, jpeg) => !t.endedAt && fs.writeFileSync(path.join(dir, `${n}.jpg`), jpeg),
    });
  })
    .then(() => {
      // Stopped at the last moment: what it has so far must not read as an all-clear.
      run.signal.throwIfAborted();
      t.status = 'done';
      t.message = t.report!.summary;
      run.finish({ problems: t.report!.problems.length });
    })
    .catch((e) => {
      t.status = run.signal.aborted ? 'stopped' : 'failed';
      t.message = run.signal.aborted ? 'You stopped this test.' : e instanceof CouldntTest || e instanceof HttpError ? e.message : 'The test itself broke, which says nothing about your app. Run it again.';
      if (!run.signal.aborted && !(e instanceof CouldntTest) && !(e instanceof HttpError)) console.error('[tester]', e);
      run.fail(e);
    })
    .finally(() => {
      t.endedAt = Date.now();
      saveTest(t);
      // The app was deleted meanwhile, and its pictures shouldn't outlive it.
      if (!testsOf(projectId).some((x) => x.id === t.id)) fs.rmSync(dir, { recursive: true, force: true });
    });
  return t.id;
}

export function stopTest(testId: string) {
  const t = getTest(testId);
  if (t.runId) cancelRun(t.runId);
}

export function readShot(testId: string, n: number): Buffer {
  getTest(testId);
  try {
    return fs.readFileSync(path.join(shotsDir(testId), `${Math.trunc(n)}.jpg`));
  } catch {
    throw new HttpError(404, 'That picture isn’t here any more.');
  }
}

/** The app factory's phone test, run here when nobody has the race open on their own phone. Null if it couldn't be done. */
export async function phoneTestHere(projectId: string, build: number, signal: AbortSignal): Promise<ProbeReport | null> {
  if (!browserPath()) return null;
  return inTurn(signal, async () => {
    const { context, close } = await openBrowser(PROBE_SIZE, signal);
    const stop = () => void close();
    signal.addEventListener('abort', stop, { once: true });
    try {
      const served = await serveApp(context, projectId, signal, { csp: PROBE_CSP, page: () => renderApp(projectId, { report: false, runtimeBase: `/api/app-runtime/${projectId}`, basePath: `/preview/${projectId}/`, probe: build }) });
      const page = context.pages()[0] ?? (await context.newPage());
      let got!: (r: unknown) => void;
      const report = new Promise<unknown>((r) => (got = r));
      await page.exposeFunction('__report', (r: unknown) => got(r));
      // The page has nothing around it here, so what it posts to its parent comes back to itself.
      await page.addInitScript(`addEventListener('message', (e) => { if (e.data && e.data.type === ${JSON.stringify(PROBE_MESSAGE)}) window.__report(e.data.report); })`);
      await page.goto(addressOf(projectId), { waitUntil: 'commit', timeout: 20_000 });
      const raw = await Promise.race([report, stopped(signal), new Promise((r) => setTimeout(() => r(null), 45_000).unref())]);
      // With a library missing, a blank screen says nothing about the app.
      if (!raw || (served.unreachable.size && (raw as any).blank)) return null;
      return readReport(raw);
    } finally {
      signal.removeEventListener('abort', stop);
      await close();
    }
  }).catch((e) => {
    if (signal.aborted) throw e;
    console.error('[tester] phone test', e);
    return null;
  });
}
