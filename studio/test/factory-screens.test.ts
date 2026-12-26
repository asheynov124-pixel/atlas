import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canPick, PROBE_LIMITS, type FactoryJob, type JobSummary, type Version } from '../src/server/factory/types.js';
import { headline, seasonRows } from '../src/web/components/duel/words.js';
import { cleanReport, problemsIn } from '../src/web/components/factory/probe.js';
import { doingNow, stepsOf } from '../src/web/components/factory/watching.js';
import { isBusy, raceToShow, storyOf, versionStatus } from '../src/web/components/factory/words.js';
import { foldEvent, unsay, type TimelineItem } from '../src/web/lib/useRun.js';

const fine = { blank: false, errors: [], tooWide: [], smallTargets: [], smallText: [], pressed: 3, pressErrors: [] };

test('phone test: a report from the app is cut to the expected shape and size', () => {
  const r = cleanReport({ ...fine, extra: 'x', errors: Array(50).fill('e'.repeat(5000)), tooWide: [{ what: { a: 1 }, width: 'wide', html: '<b>' }, null] })!;
  assert.equal(r.errors.length, PROBE_LIMITS.items);
  assert.equal(r.errors[0].length, PROBE_LIMITS.textChars);
  assert.deepEqual(r.tooWide, [{ what: '', width: 0 }, { what: '', width: 0 }]);
  assert.ok(!('extra' in r));
});

test('phone test: anything that is not a report is ignored', () => {
  for (const bad of [null, 'ok', {}, { ...fine, blank: 'no' }, { ...fine, errors: 'none' }, { ...fine, pressed: undefined }]) assert.equal(cleanReport(bad), null);
});

test('phone test: problems read as plain sentences', () => {
  assert.deepEqual(problemsIn(fine), []);
  assert.deepEqual(problemsIn({ ...fine, blank: true, smallTargets: [{ what: 'Delete', width: 20, height: 20 }] }), ['The screen was blank.', '1 button is too small to tap easily: Delete.']);
});

const side = (s: 'a' | 'b', o: Partial<Version> = {}) => ({ side: s, status: 'waiting', builderName: s === 'a' ? 'ChatGPT' : 'Gemini', testerName: 'Grok', fixRounds: 0, fixed: false, checks: [], ...o }) as Version;
const job = (o: Partial<FactoryJob>) => ({ kind: 'factory', ask: 'x', status: 'working', step: 'build:a', done: ['brief'], study: null, sides: { a: side('a'), b: side('b') }, ...o }) as FactoryJob;

test('story: says who is doing what, and never says a skipped step happened', () => {
  const now = storyOf(job({}));
  assert.ok(!now.some((l) => l.step === 'study'));
  assert.equal(now.find((l) => l.state === 'now')!.text, 'ChatGPT is building version A');
  const failed = storyOf(job({ status: 'ready', step: null, done: ['brief', 'build:a', 'test:a', 'ready'], sides: { a: side('a', { status: 'finished' }), b: side('b', { status: 'failed' }) } }));
  assert.equal(failed.find((l) => l.step === 'test:b')!.state, 'skipped');
  assert.equal(failed.find((l) => l.step === 'fix:a')!.state, 'skipped');
  assert.equal(failed.at(-1)!.state, 'done');
});

test('version status: only claims a check is under way while one is', () => {
  const built = { a: side('a', { status: 'testing' }), b: side('b', { status: 'building' }) };
  assert.equal(versionStatus(job({ step: 'build:b', sides: built }), 'a'), 'Built');
  assert.equal(versionStatus(job({ step: 'test:a', sides: built }), 'a'), 'Being checked');
  assert.equal(versionStatus(job({ step: 'test:b', done: ['brief', 'test:a'], sides: built }), 'a'), 'Checked');
  assert.equal(versionStatus(job({ status: 'stopped', step: 'build:b', sides: built }), 'b'), 'Unfinished');
});

test('story: "made fixes" only when a round changed something and was kept, and "checked" only when somebody did', () => {
  const done = ['brief', 'build:a', 'test:a', 'fix:a', 'ready'] as FactoryJob['done'];
  const line = (step: string, a: Partial<Version>) => storyOf(job({ status: 'ready', step: null, done, sides: { a: side('a', { status: 'finished', ...a }), b: side('b', { status: 'failed' }) } })).find((l) => l.step === step)!.text;
  assert.equal(line('fix:a', { fixRounds: 1, fixed: true }), 'ChatGPT made fixes to version A');
  assert.match(line('fix:a', { fixRounds: 2, fixed: false }), /tried to fix version A, but the fixes weren’t used/);
  assert.equal(line('test:a', { checks: [{ itemId: 'c1', result: 'not_checked', note: '' }] }), 'Nobody could check version A');
  assert.equal(line('test:a', { checks: [{ itemId: 'c1', result: 'passed', note: '' }] }), 'Grok checked version A');
});

test('picking: never a failed version, and a cut-short one only once it was fully built', () => {
  const open = (o: Partial<Version> = {}) => ({ opens: true, projectId: 'p', status: 'finished', ...o }) as Partial<Version>;
  const at = (o: Partial<FactoryJob>, a: Partial<Version>) => canPick(job({ picked: null, ...o, sides: { a: side('a', open(a)), b: side('b') } }), 'a');
  assert.equal(at({ status: 'ready', done: ['ready'] }, {}), true);
  assert.equal(at({ status: 'ready', done: ['ready'] }, { status: 'failed' }), false);
  assert.equal(at({ status: 'paused', done: ['brief', 'build:a'] }, { status: 'testing' }), true);
  assert.equal(at({ status: 'stopped', done: ['brief'] }, { status: 'building' }), false);
  assert.equal(at({ status: 'working', done: ['brief', 'build:a'] }, { status: 'testing' }), false);
});

test('Home shows the race that needs him first', () => {
  const j = (id: string, status: string, kind = 'factory') => ({ id, status, kind, updatedAt: 1 }) as JobSummary;
  const jobs = [j('1', 'working'), j('2', 'ready'), j('3', 'waiting'), j('4', 'paused', 'clone'), j('5', 'picked')];
  assert.deepEqual([raceToShow(jobs, 'factory')?.id, raceToShow(jobs, 'clone')?.id, raceToShow([jobs[4]], 'factory')], ['3', '4', undefined]);
});

test('duel: last week reads as one sentence, and one lucky question never tops the season', () => {
  const answers = (o: Record<string, number>) => Object.entries(o).map(([player, pointsOff]) => ({ player, pointsOff }));
  const week = (o: Record<string, number>, status = 'scored') => ({ status, questions: [{ result: {}, cancelled: null, answers: answers(o) }] }) as any;
  assert.equal(headline(week({ you: 36.5, openai: 33, google: 30.4 })), 'Gemini was closest (30.4 points off). You came third (36.5 off).');
  assert.equal(headline(week({ you: 10, google: 30 })), 'You were closest (10.0 points off).');
  assert.equal(headline(week({ you: 10, google: 30 }, 'locked')), 'You are closest so far (10.0 points off).');
  assert.match(headline(week({ google: 30 })), /You didn’t answer/);
  const standings = [{ player: 'you', scored: 30, average: 25 }, { player: 'openai', scored: 1, average: 2 }, { player: 'google', scored: 30, average: 20 }] as any;
  assert.deepEqual(seasonRows({ standings, verdict: { state: 'early' } as any }).map((s) => s.player), ['you', 'openai', 'google']);
  assert.deepEqual(seasonRows({ standings, verdict: { state: 'close' } as any }).map((s) => s.player), ['google', 'you', 'openai']);
});

const race = (o: Partial<FactoryJob>, a: Partial<Version>, b: Partial<Version>) => job({ ...o, sides: { a: side('a', a), b: side('b', b) } });

test('side by side: both steps show as under way, and one that is done waits without claiming to work', () => {
  const job = race({ status: 'working', step: 'build:a', doing: ['build:a', 'build:b'], done: ['brief'] }, { status: 'building' }, { status: 'building' });
  assert.deepEqual(storyOf(job).filter((l) => l.state === 'now').map((l) => l.step), ['build:a', 'build:b']);
  assert.deepEqual([isBusy(job, 'a'), isBusy(job, 'b')], [true, true]);
  const later = race({ status: 'working', step: 'build:b', doing: ['build:b'], done: ['brief', 'build:a'] }, { status: 'testing' }, { status: 'building' });
  assert.deepEqual([isBusy(later, 'a'), isBusy(later, 'b'), versionStatus(later, 'a')], [false, true, 'Built']);
  // A race saved before both could be worked on at once.
  const old = race({ status: 'working', step: 'build:a', done: ['brief'] }, { status: 'building' }, { status: 'waiting' });
  assert.deepEqual([isBusy(old, 'a'), isBusy(old, 'b'), versionStatus(old, 'b')], [true, false, 'Waiting its turn']);
});

test('watching: two AIs talking over each other stay apart, and a draft gives way to the finished file', () => {
  const fold = (evs: any[]) => evs.reduce(foldEvent, [] as TimelineItem[]);
  const talk = [
    { type: 'reasoning', delta: 'A **one', channel: 'a' }, { type: 'reasoning', delta: 'B one', channel: 'b' },
    { type: 'reasoning', delta: '** two', channel: 'a' }, { type: 'reasoning', delta: ' two', channel: 'b' },
    { type: 'writing', id: 't', path: 'src/App.tsx', tail: 'expo', lines: 1, channel: 'a' }, { type: 'writing', id: 't', path: 'src/App.tsx', tail: 'export', lines: 2, channel: 'a' },
  ];
  assert.deepEqual(stepsOf(fold(talk), 'b').map((m: any) => m.text), ['B one two']);
  const a = stepsOf(fold(talk), 'a') as any[];
  assert.deepEqual(a.map((m) => [m.kind, m.text]), [['thought', 'A one two'], ['writing', 'Writing src/App.tsx']]);
  assert.equal(a[1].code, 'export');
  assert.equal(doingNow(a), 'Writing src/App.tsx');
  const done = stepsOf(fold([...talk, { type: 'tool_call', id: 't', name: 'write_file', input: { path: 'src/App.tsx', content: 'export {}' }, channel: 'a' }, { type: 'tool_result', id: 't', name: 'write_file', output: '', ms: 1, channel: 'a' }]), 'a') as any[];
  assert.deepEqual(done.map((m) => m.text), ['A one two', 'Wrote src/App.tsx']);
  assert.equal(done[1].code, 'export {}');
  assert.equal(doingNow(done), 'Working out what’s next');
  const broken = stepsOf(fold([{ type: 'tool_call', id: 'c', name: 'check_preview', input: {}, channel: 'a' }, { type: 'tool_result', id: 'c', name: 'check_preview', output: 'BUILD FAILED', isError: true, ms: 1, channel: 'a' }]), 'a') as any[];
  assert.deepEqual([broken[0].text, broken[0].code], ['Checked: it doesn’t open yet', 'BUILD FAILED']);
});

test('watching: words that will be sent again after a reconnect are taken back first', () => {
  const items: TimelineItem[] = [{ kind: 'reasoning', channel: 'a', text: 'one two ' }, { kind: 'reasoning', channel: 'b', text: 'B' }];
  const back = unsay(unsay(items, 'reasoning', 'a', 4), 'reasoning', 'b', 1);
  assert.deepEqual(back, [{ kind: 'reasoning', channel: 'a', text: 'one ' }]);
  assert.equal(foldEvent(back, { type: 'reasoning', channel: 'a', delta: 'two three' })[0].text, 'one two three');
  assert.equal(unsay(items, 'text', 'a', 4), items);
});
