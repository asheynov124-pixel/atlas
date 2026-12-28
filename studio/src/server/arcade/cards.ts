import { all } from '../db.js';
import type { Job } from '../factory/store.js';
import type { Side } from '../factory/types.js';
import { printOf } from '../factory/review.js';
import { testsOf } from '../tester/store.js';
import { give } from './chips.js';
import { PRIZE, type ArcadeCard, type Metal } from './types.js';

type Graded = Pick<ArcadeCard, 'metal' | 'line' | 'next'>;
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What the race's checks say about the version they kept, or null when nobody has checked it as it is now. */
export function gradeRace(job: Job, side: Side): Graded | null {
  const v = job.sides[side];
  if (!v.opens || !v.checks.some((c) => c.result !== 'not_checked')) return null;
  // Changed in Build since: the race itself only finds that out when its page is opened.
  const known = job.hidden?.code?.[side];
  if (known && v.projectId && printOf(v.projectId) !== known) return null;
  const of = job.brief?.checklist.length ?? v.checks.length;
  const passed = v.checks.filter((c) => c.result === 'passed').length;
  const serious = job.finish?.side === side ? job.finish.problems.filter((p) => p.serious && p.state !== 'fixed') : v.bugs.filter((b) => b.serious);
  const metal: Metal = passed === of && !serious.length ? 'gold' : passed / of >= 0.75 && !serious.length ? 'silver' : 'bronze';
  return {
    metal,
    line: `${passed} of ${of} checks passed`,
    next: metal === 'gold' ? '' : serious.length ? `${some(serious.length, 'serious problem')} to fix before it can turn gold.` : `Fix the last ${some(of - passed, 'check')} to turn it gold.`,
  };
}

/** What the free app test says: it opens the app in a real browser and presses the buttons. */
function gradeTest(projectId: string): { grade: Graded | null; picture: string | null } {
  const done = testsOf(projectId).filter((t) => t.status === 'done' && t.report);
  const shot = done.flatMap((t) => t.report!.steps.filter((s) => s.shot).slice(0, 1).map((s) => `/api/tests/${t.id}/shots/${s.n}`))[0] ?? null;
  const t = done[0];
  if (!t || t.print !== printOf(projectId)) return { grade: null, picture: shot };
  const { problems, pressed } = t.report!;
  const serious = problems.filter((p) => p.serious).length;
  const metal: Metal = serious ? 'bronze' : problems.length || !pressed ? 'silver' : 'gold';
  return {
    picture: shot,
    grade: {
      metal,
      line: `${some(pressed, 'button')} tried, ${problems.length ? some(problems.length, 'problem') : 'no problems'}`,
      next: metal === 'gold' ? '' : problems.length ? `Fix ${problems.length === 1 ? 'it' : `all ${problems.length}`}, then test again to turn it gold.` : 'The test found no buttons to try.',
    },
  };
}

/** One card per finished app. A race's other version stays in Build, but doesn't get a card. */
export function cards(jobs: Job[]): ArcadeCard[] {
  const raced = new Map<string, { job: Job; side: Side }>();
  for (const job of jobs) for (const side of ['a', 'b'] as const) if (job.sides[side].projectId) raced.set(job.sides[side].projectId!, { job, side });
  const built = new Set(all<{ ref_id: string }>("SELECT DISTINCT ref_id FROM runs WHERE kind = 'build' AND status = 'done' AND json_extract(input, '$.mode') = 'build'").map((r) => r.ref_id));
  const out: ArcadeCard[] = [];
  for (const p of all<{ id: string; name: string; updated_at: number }>('SELECT id, name, updated_at FROM projects ORDER BY updated_at DESC')) {
    const from = raced.get(p.id);
    if (from && from.job.picked !== from.side) continue;
    const { grade, picture } = gradeTest(p.id);
    if (!from && !built.has(p.id) && !grade && !picture) continue;
    const race = from && gradeRace(from.job, from.side);
    // A race's checks count for more, unless pressing the buttons since then turned up something serious.
    const g = (grade?.metal === 'bronze' ? grade : race || grade) || { metal: 'plain' as const, line: 'Not tested as it is now', next: 'Test it for free to earn its metal.' };
    if (g.metal !== 'plain') give(g.metal, p.id, PRIZE[g.metal]);
    out.push({ projectId: p.id, name: from?.job.brief?.name ?? p.name, ...g, by: from ? from.job.sides[from.side].builderName : null, jobId: from?.job.id ?? null, picture, at: p.updated_at });
  }
  return out;
}
