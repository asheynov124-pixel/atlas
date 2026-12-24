import { Check, ChevronDown, Minus, Trophy, X } from 'lucide-react';
import { isCutShort, isFinishing, type CheckResult, type FactoryJob, type Side, type Version } from '../../../server/factory/types';
import { money } from '../../lib/api';
import { Badge, Button, Card, cx } from '../ui';
import { MiniPhone } from './Phone';
import { problemsIn, type ProbeState, type useProbe } from './probe';
import { isBusy, isOver, letter, versionStatus } from './words';

type Probe = ReturnType<typeof useProbe>;

/** One rival: a live phone, who built it, and the two buttons that matter. */
export function VersionCard({ job, side, probe, live, busy, canPick, onTry, onPick }: { job: FactoryJob; side: Side; probe: Probe; live: boolean; busy: boolean; canPick: boolean; onTry: () => void; onPick: () => void }) {
  const v = job.sides[side];
  const opens = v.opens === true && !!v.projectId;
  const winner = job.picked === side;
  const moving = isBusy(job, side);
  return (
    <section aria-label={`Version ${letter(side)}`} className={cx('flex min-w-0 flex-col rounded-2xl border bg-panel p-2.5 sm:p-4', winner ? 'border-good/60' : moving ? 'border-accent/50' : 'border-line')}>
      <div className="mb-2.5 min-w-0">
        <div className="text-xs text-mute">Version {letter(side)}</div>
        <h2 className="truncate font-semibold">{v.builderName || 'Not chosen yet'}</h2>
        <Badge className="mt-1" tone={moving ? 'accent' : winner || v.status === 'finished' ? 'good' : v.status === 'failed' ? 'bad' : 'default'}>
          {winner && !moving ? 'Your pick' : versionStatus(job, side)}
        </Badge>
      </div>
      <MiniPhone src={opens && live ? probe.src : null} frameKey={probe.frameKey} frame={probe.frame} title={`version ${letter(side)}`} onOpen={opens ? onTry : undefined}>
        <Blueprint moving={moving} text={v.status === 'failed' ? 'This one stopped' : v.opens === false ? 'Doesn’t open yet' : moving ? (isOver(job) ? 'Being worked on' : 'Taking shape') : 'Nothing to show yet'} />
      </MiniPhone>
      {v.direction && <p className="mt-2.5 line-clamp-3 text-xs text-mute [overflow-wrap:anywhere]">{v.direction}</p>}
      <div className="mt-auto space-y-2 pt-3">
        {opens && (
          <Button size="lg" className="w-full px-2" onClick={onTry}>
            Try it
          </Button>
        )}
        {canPick && (
          <Button size="lg" variant={job.picked ? 'outline' : 'primary'} className="w-full px-2" loading={busy} icon={<Trophy className="hidden size-4 sm:block" />} onClick={onPick}>
            {job.picked ? 'Switch to this' : isCutShort(job) ? 'Pick it as it is' : 'Pick this one'}
          </Button>
        )}
      </div>
    </section>
  );
}

/** Drawn while there is no app to show. It only moves while an AI is working on this version. */
function Blueprint({ moving, text }: { moving: boolean; text: string }) {
  const bar = cx('rounded-md bg-line', moving && 'motion-safe:animate-pulse');
  return (
    <div className="absolute inset-0 flex flex-col gap-2 p-3">
      <div className={cx(bar, 'mt-3 h-4 w-2/3')} />
      <div className={cx(bar, 'h-1/4')} style={{ animationDelay: '0.2s' }} />
      <div className={cx(bar, 'h-7')} style={{ animationDelay: '0.4s' }} />
      <div className={cx(bar, 'h-7')} style={{ animationDelay: '0.6s' }} />
      <div className="grid flex-1 place-items-center text-center text-xs text-mute">{text}</div>
      <div className={cx(bar, 'h-7')} style={{ animationDelay: '0.8s' }} />
    </div>
  );
}

const RESULT = {
  passed: { word: 'Passed', tone: 'text-good', icon: Check },
  failed: { word: 'Failed', tone: 'text-bad', icon: X },
  not_checked: { word: 'Not checked', tone: 'text-mute', icon: Minus },
} as const;

/** What the AI that checked it said, the checklist, and the phone test, with every gap named. */
export function VersionReport({ job, side, probe }: { job: FactoryJob; side: Side; probe: Probe }) {
  const v = job.sides[side];
  const items = (job.brief?.checklist ?? []).map((c) => ({ text: c.text, check: v.checks.find((r) => r.itemId === c.id) ?? ({ itemId: c.id, result: 'not_checked', note: '' } as CheckResult) }));
  const count = (r: CheckResult['result']) => items.filter((i) => i.check.result === r).length;
  const tested = v.checks.length > 0;
  const checked = v.checks.some((c) => c.result !== 'not_checked');
  const moving = isBusy(job, side);
  // What the phone test measured has its own list below.
  const bugs = v.bugs.filter((b) => b.from !== 'phone' || probe.state !== 'done');
  const finished = job.finish?.side === side;
  const current = v.status === 'finished' && checked;
  return (
    <Card className="min-w-0 p-4">
      <h2 className="font-semibold">
        Version {letter(side)} <span className="font-normal text-mute">by {v.builderName || 'an AI'}</span>
      </h2>
      {v.error && <p className="mt-2 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-sm [overflow-wrap:anywhere]">{v.error}</p>}
      {v.verdict && !checked && <p className="mt-3 text-sm leading-relaxed [overflow-wrap:anywhere]">{v.verdict}</p>}
      {v.verdict && checked && (
        <figure className="mt-3">
          <blockquote className="text-sm leading-relaxed [overflow-wrap:anywhere]">{v.verdict}</blockquote>
          <figcaption className="mt-1 text-xs text-mute">
            Checked by {v.testerName || 'another AI'}, by reading how the app is made. It didn’t use the app.
            {!v.independentTester && (finished ? ' It also built the rival version.' : ' It also built the rival version, because no third company was available.')}
          </figcaption>
        </figure>
      )}
      {v.status === 'failed' && !tested ? null : tested ? (
        <details className="group mt-3 border-t border-line pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-1.5 text-sm">
            <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
              <span className="font-medium">Checklist</span>
              <span className="text-good">{count('passed')} passed</span>
              <span className={count('failed') ? 'text-bad' : 'text-mute'}>{count('failed')} failed</span>
              {count('not_checked') > 0 && <span className="text-mute">{count('not_checked')} not checked</span>}
            </span>
            <ChevronDown className="size-4 shrink-0 text-mute transition group-open:rotate-180" />
          </summary>
          <ul className="space-y-2.5 pb-1">
            {items.map(({ text, check }) => {
              const r = RESULT[check.result];
              return (
                <li key={check.itemId} className="flex gap-2.5 text-sm">
                  <r.icon className={cx('mt-0.5 size-4 shrink-0', r.tone)} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {text} <span className={cx('text-xs', r.tone)}>{r.word}</span>
                    {check.note && <span className="block text-xs text-mute">{check.note}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      ) : (
        <p className="mt-3 border-t border-line py-3 text-sm text-mute">Checklist: not checked yet.</p>
      )}
      {(v.status !== 'failed' || probe.state === 'done') && <PhoneTest v={v} moving={moving} state={probe.state} retry={probe.retry} />}
      {bugs.length > 0 && (
        <details className="group border-t border-line pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
            {current ? 'Problems still there' : 'Problems found'} <span className="font-normal text-mute">{bugs.length}</span>
            <ChevronDown className="ml-auto size-4 text-mute transition group-open:rotate-180" />
          </summary>
          <ul className="space-y-2 pb-2">
            {bugs.map((b, i) => (
              <li key={i} className="text-sm [overflow-wrap:anywhere]">
                {b.text} {b.serious && <span className="text-xs text-bad">Serious</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-mute">
        <span>{moving && isFinishing(job) ? 'Being finished now' : moving && v.status === 'fixing' ? (isOver(job) ? 'Being changed now' : 'Being fixed now') : v.fixRounds ? `Sent back to be fixed ${v.fixRounds === 1 ? 'once' : `${v.fixRounds} times`}` : 'Not sent back for fixes'}{!moving && finished && ' during the race'}</span>
        <span>Cost {money(v.spentUsd)} (estimate)</span>
      </div>
    </Card>
  );
}

function PhoneTest({ v, moving, state, retry }: { v: Version; moving: boolean; state: ProbeState; retry: () => void }) {
  const r = state === 'done' ? v.probe : null;
  // Whatever was measured before was about files that are being changed right now.
  const later = moving && (v.status === 'building' || v.status === 'fixing');
  const problems = r ? problemsIn(r.report) : [];
  return (
    <div className="border-t border-line py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-medium">Phone test</span>
        <span role="status" className={r ? (r.passed ? 'text-good' : 'text-bad') : state === 'testing' ? 'text-accent' : 'text-mute'}>
          {r ? (r.passed ? 'Passed' : 'Problems found') : state === 'testing' ? 'Testing now on this screen' : state === 'unfinished' ? 'Didn’t finish' : later && v.probe ? 'Runs again when this round is done' : 'Not run yet'}
        </span>
      </div>
      {r && (
        <>
          {problems.length > 0 && (
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-mute [overflow-wrap:anywhere]">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-xs text-mute">Measured in your browser at iPhone size. {r.report.pressed === 1 ? '1 button was pressed.' : `${r.report.pressed} buttons were pressed.`}</p>
        </>
      )}
      {state === 'not_run' && !(later && v.probe) && <p className="mt-1 text-xs text-mute">{v.opens || later ? 'It runs by itself on this page once this version is ready.' : 'It can only run once this version opens.'}</p>}
      {state === 'unfinished' && (
        <Button size="lg" className="mt-2" onClick={retry}>
          Test again
        </Button>
      )}
    </div>
  );
}
