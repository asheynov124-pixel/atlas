import { AI_PLAYERS, ENOUGH, PLAYER_NAMES, type DuelResponse, type PlayerId, type Standing, type Week } from '../../../server/duel/types';

const scored = (w: Week) => w.questions.filter((q) => q.result && !q.cancelled);
export const resultsIn = (w: Week) => scored(w).length > 0;

/** Average points off, closest first. Only players who answered everything scored so far can be compared. */
export function weekTotals(week: Week): { p: PlayerId; avg: number }[] {
  const done = scored(week);
  return (['you', ...AI_PLAYERS] as PlayerId[])
    .map((p) => ({ p, off: done.flatMap((q) => q.answers.filter((a) => a.player === p && a.pointsOff !== null).map((a) => a.pointsOff!)) }))
    .filter((t) => t.off.length === done.length && done.length > 0)
    .map((t) => ({ p: t.p, avg: t.off.reduce((a, b) => a + b, 0) / t.off.length }))
    .sort((a, b) => a.avg - b.avg);
}

const PLACE = ['first', 'second', 'third', 'fourth'];

/** Who was closest and how he did, e.g. "Gemini was closest (30.4 points off). You came third (36.5 off)." */
export function headline(week: Week): string {
  const totals = weekTotals(week);
  if (!totals.length) return 'Nobody answered every question, so there is no winner.';
  const soFar = week.status === 'scored' ? '' : ' so far';
  const best = totals.filter((t) => t.avg === totals[0].avg);
  const names = best.map((t) => PLAYER_NAMES[t.p]).join(' and ').replace(/ and You$/, ' and you');
  const first = `${names} ${best.length > 1 || best[0].p === 'you' ? (soFar ? 'are' : 'were') : soFar ? 'is' : 'was'} closest${soFar} (${best[0].avg.toFixed(1)} points off).`;
  const you = totals.find((t) => t.p === 'you');
  if (!you) return `${first} You didn’t answer, so you weren’t scored.`;
  if (best.includes(you)) return first;
  const ahead = totals.filter((t) => t.avg < you.avg).length;
  return `${first} You ${soFar ? 'are' : 'came'} ${PLACE[ahead]} (${you.avg.toFixed(1)} off).`;
}

/** A fixed order until a lead means something. After that, ranked, with anyone short of questions listed last. */
export function seasonRows(data: Pick<DuelResponse, 'standings' | 'verdict'>): Standing[] {
  if (data.verdict.state === 'early') return data.standings;
  const enough = (s: Standing) => s.scored >= ENOUGH;
  return [...data.standings].sort((a, b) => Number(enough(b)) - Number(enough(a)) || (a.average ?? Infinity) - (b.average ?? Infinity));
}
