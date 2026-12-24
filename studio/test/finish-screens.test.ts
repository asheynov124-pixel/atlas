import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FINISH, type FactoryJob, type Finish, type FinishEnd, type JobSummary, type Problem, type Version } from '../src/server/factory/types.js';
import { countText, effortText, finishLeads, finishState, isClean, known, leftText, outcome, progressText, roundText, seriousLeft, sortOut, startLabel, startNote, stateWord } from '../src/web/components/factory/finishing.js';
import { isBusy, jobBadge, raceToShow, storyOf, versionStatus } from '../src/web/components/factory/words.js';

const ENDS: FinishEnd[] = ['clean', 'try_it', 'limit', 'month', 'stuck', 'rounds', 'stopped', 'trouble'];
const p = (state: Problem['state'], serious = true, o: Partial<Problem> = {}): Problem => ({ id: `${state}${serious}`, text: 't', from: 'review', serious, state, tries: 1, note: '', ...o });
const check = (result: 'passed' | 'not_checked') => [{ itemId: 'c1', result, note: '' }];
const version = (o: Partial<Version> = {}) => ({ side: 'a', status: 'finished', opens: true, projectId: 'p', checks: check('passed'), bugs: [], ...o }) as Version;
const run = (o: Partial<Finish> = {}) => ({ side: 'a', step: null, round: 2, problems: [], log: [], end: 'clean', summary: 'S.', limitUsd: 5, spentUsd: 1, ...o }) as Finish;
const job = (finish: Finish | null, a: Partial<Version> = {}, o: Partial<FactoryJob> = {}) =>
  ({ status: 'picked', picked: 'a', step: null, done: ['ready'], finish, sides: { a: version(a), b: version({ side: 'b' }) }, ...o }) as FactoryJob;
const claims = (j: FactoryJob) => `${jobBadge(j.status, finishState(j)).label} ${outcome(j, j.finish!).title}`;

test('finish: clean words only for a clean end that still holds', () => {
  assert.equal(claims(job(run({ problems: [p('fixed'), p('open', false)] }))), 'Finished No serious problems are known');
  for (const end of ENDS.filter((e) => e !== 'clean')) assert.doesNotMatch(claims(job(run({ end }))), /Finished|No serious/, end);
  // A phone test that arrived later, or a change asked for afterwards.
  for (const state of ['open', 'changed', 'unsure', 'stuck'] as const) assert.equal(isClean(job(run({ problems: [p(state)] }))), false, state);
  const late = job(run({ problems: [p('open')], summary: 'No serious problems are left.' }));
  assert.match(claims(late), /Winner picked Something serious turned up/);
  const changed = job(run({ summary: 'No serious problems are left.' }), { checks: check('not_checked') });
  assert.match(claims(changed), /Winner picked It has changed since/);
  assert.match(outcome(changed, changed.finish!).text, /Nobody has checked the app since/);
  assert.equal(startLabel(changed), 'Finish it');
});

test('finish: every problem is in exactly one list, and only a checked one counts as fixed', () => {
  const all = (['open', 'changed', 'fixed', 'unsure', 'stuck'] as const).flatMap((s) => [p(s), p(s, false)]);
  const s = sortOut(all);
  assert.deepEqual([s.fixed.length, s.left.length, s.unsure.length, s.changed.length, s.smaller.length], [1, 2, 1, 1, 5]);
  assert.deepEqual(all.filter((x) => stateWord(x).word === 'Fixed').map((x) => x.state), ['fixed', 'fixed']);
});

test('finish: the count goes down only when a fix is confirmed', () => {
  const at = (...problems: Problem[]) => run({ step: 'check', end: null, round: 1, problems });
  assert.equal(leftText(at(p('open'), p('open'), p('stuck'))), '3 serious problems left');
  assert.equal(leftText(at(p('changed'), p('fixed'))), '1 serious problem left');
  assert.equal(leftText(at(p('fixed'), p('open', false))), 'No serious problems known so far');
  assert.equal(leftText({ ...at(), round: 0 }), 'Looking for problems');
  assert.equal(leftText({ ...at(p('changed')), round: 0 }), '1 serious fix to check again');
  assert.equal(leftText({ ...at(p('changed')), round: 0, step: 'fix' }), '1 serious problem left');
  assert.equal(seriousLeft([p('unsure')]), 0);
  assert.equal(progressText(at(p('fixed'), p('changed'), p('unsure'), p('open', false))), '1 fixed · 1 waiting to be checked · 1 for you to try · 1 smaller one left');
});

test('finish: rounds are counted from one and never past the most there can be', () => {
  assert.equal(roundText(run({ step: 'check', round: 0 })), 'Checking it before the first round');
  assert.equal(roundText(run({ step: 'fix', round: 0 })), `Round 1, of ${FINISH.maxRounds} at most`);
  assert.equal(roundText(run({ step: 'check', round: 2 })), `Checking round 2, of ${FINISH.maxRounds} at most`);
  assert.match(roundText(run({ step: 'fix', round: FINISH.maxRounds })), new RegExp(`^Round ${FINISH.maxRounds},`));
});

test('finish: it leads while there is something to fix, and opening the app leads after that', () => {
  const bug = (serious: boolean) => ({ text: 'x', from: 'review' as const, serious });
  const fresh = job(null, { bugs: [bug(true), bug(false), bug(false)] });
  assert.equal(countText(known(fresh, 'a')), '1 serious, 2 smaller');
  assert.equal(finishLeads(fresh, 'a'), true);
  assert.equal(finishLeads(job(null), 'a'), false);
  assert.equal(finishLeads(job(null, { checks: [] }), 'a'), true);
  assert.match(startNote(job(null, { checks: [] }), 'a'), /starts with a check/);
  // Smaller ones left after a clean end don't bring it back to the front.
  const clean = job(run({ problems: [p('fixed'), p('open', false)] }));
  assert.deepEqual([finishLeads(clean, 'a'), startLabel(clean)], [false, 'Finish it again']);
  assert.equal(finishLeads(job(run({ end: 'try_it', problems: [p('unsure')] })), 'a'), false);
  const cut = job(run({ end: 'limit', problems: [p('open'), p('fixed')] }));
  assert.deepEqual([finishLeads(cut, 'a'), startLabel(cut), countText(known(cut, 'a'))], [true, 'Keep going', '1 serious']);
  // One that was worked on may be gone, so it is counted apart. After "try it" only the phone test is missing.
  assert.equal(countText(known(job(run({ end: 'limit', problems: [p('changed'), p('open', false)] })), 'a')), '1 smaller, 1 to check again');
  assert.equal(finishLeads(job(run({ end: 'try_it', problems: [p('changed', true, { from: 'phone' })] })), 'a'), false);
});

test('finish: the run belongs to the version it ran on', () => {
  const j = job(run(), {}, { picked: 'b' });
  assert.deepEqual([finishState(j), startLabel(j), jobBadge(j.status, finishState(j)).label], [null, 'Finish it', 'Winner picked']);
  const going = job(run({ step: 'fix', end: null }), {}, { status: 'working' });
  assert.deepEqual([versionStatus(going, 'a'), versionStatus(going, 'b'), isBusy(going, 'a'), isBusy(going, 'b')], ['Being finished', 'Ready', true, false]);
  // A change asked for after a run is a change, not finishing.
  assert.equal(versionStatus(job(run(), { status: 'fixing' }, { status: 'working' }), 'a'), 'Being changed');
  assert.equal(finishState(job(null)), null);
});

test('finish: Home says how it went for a day, and older jobs without it stay quiet', () => {
  const j = (o: Partial<JobSummary>) => ({ id: 'x', kind: 'factory', status: 'picked', updatedAt: Date.now(), ...o }) as JobSummary;
  assert.equal(raceToShow([j({ finishState: 'limit' })], 'factory')?.id, 'x');
  assert.equal(raceToShow([j({ finishState: 'limit', updatedAt: Date.now() - 2 * 86_400_000 })], 'factory'), undefined);
  assert.equal(raceToShow([j({})], 'factory'), undefined);
  assert.equal(jobBadge('working', 'working').label, 'Being finished');
  assert.equal(jobBadge('working', undefined).label, 'Working');
});

test('finish: a run that is out of date says so, however it ended, and the list agrees', () => {
  for (const end of ENDS) {
    const j = job(run({ end, stale: true, summary: 'It was changed.' }));
    assert.deepEqual([outcome(j, j.finish!).title, finishState(j), startLabel(j)], ['It has changed since', null, 'Finish it'], end);
  }
});

test('finish: a problem the phone test finds later isn’t called a failed run', () => {
  assert.equal(outcome(job(null), run({ end: 'trouble', late: true })).title, 'Something serious turned up');
  assert.equal(outcome(job(null), run({ end: 'trouble' })).title, 'Something went wrong');
});

test('finish: when only trying it helps, it says that another run just checks', () => {
  const j = job(run({ end: 'try_it', problems: [p('unsure'), p('unsure', false)] }));
  assert.deepEqual([countText(known(j, 'a')), startLabel(j)], ['2 to try yourself', 'Check it again']);
  assert.match(startNote(j, 'a'), /only checks it again.*Ask for changes/);
  const more = job(run({ end: 'try_it', problems: [p('unsure'), p('open', false)] }));
  assert.deepEqual([startLabel(more), startNote(more, 'a')], ['Keep going', 'It carries on with what isn’t fixed yet, with a new limit.']);
});

test('finish: only rounds that were kept count as fixes', () => {
  const said = (round: number, kept: number, end: FinishEnd = 'stuck') => effortText(run({ round, kept, end }));
  assert.equal(said(2, 2), 'made 2 rounds of fixes');
  assert.equal(said(3, 0), 'tried 3 rounds of fixes, but none of them was kept,');
  assert.equal(said(3, 2), 'tried 3 rounds of fixes, kept 2 of them,');
  assert.equal(said(0, 0, 'clean'), 'only had to check it');
  assert.equal(said(0, 0, 'limit'), 'didn’t get through a round of fixes');
});

test('finish: the story of the race keeps the race’s own checker', () => {
  const tested = (a: Partial<Version>) => storyOf(job(run(), { builderName: 'ChatGPT', testerName: 'Gemini', fixRounds: 0, ...a }, { kind: 'factory', done: ['test:a', 'ready'] })).find((l) => l.step === 'test:a')!.text;
  assert.equal(tested({ raceTester: 'Grok', checks: check('not_checked') }), 'Grok checked version A');
  assert.equal(tested({ raceTester: null }), 'Nobody could check version A');
  assert.equal(tested({}), 'Gemini checked version A', 'jobs saved before this');
});
