import { useMemo, useState } from 'react';
import { Brain, GitBranch, Lightbulb, Target, BookMarked, ChevronRight, ShieldCheck, ShieldX, ExternalLink, FlaskConical, Search, Sigma } from 'lucide-react';
import type { RunState, RunEvent } from '../../lib/useRun';
import { Timeline } from '../Timeline';
import { Markdown } from '../Markdown';
import { Badge, Card, cx, Dots } from '../ui';
import { DiffView, Score, ScoreChart } from './common';
import { money } from '../../lib/api';

interface Hyp {
  id: string;
  text: string;
  rationale?: string;
  approach?: string;
  parent?: string | null;
  cycle: number;
}

const VERDICT_TONE: Record<string, 'good' | 'bad' | 'default'> = { supported: 'good', refuted: 'bad', inconclusive: 'default' };
const APPROACH_ICON: Record<string, any> = { experiment: FlaskConical, search: Search, analysis: Sigma };

/** Live, structured view of a recursive researcher's program (cycles, tree, scores, self-edits). */
export function ResearchProgram({ state }: { state: RunState }) {
  const ev = state.events;
  const start = ev.find((e) => e.type === 'program_start');
  const end = ev.find((e) => e.type === 'program_end');
  const cycles = useMemo(() => {
    const byCycle = new Map<number, RunEvent[]>();
    for (const e of ev) if (typeof e.cycle === 'number') byCycle.set(e.cycle, [...(byCycle.get(e.cycle) ?? []), e]);
    return [...byCycle.entries()].sort((a, b) => a[0] - b[0]);
  }, [ev]);
  const hyps: Hyp[] = ev.filter((e) => e.type === 'hypotheses').flatMap((e) => e.items ?? []);
  const findings = new Map(ev.filter((e) => e.type === 'finding').map((e) => [e.hypothesisId, e]));
  const evals = ev.filter((e) => e.type === 'evaluation');
  const promos = ev.filter((e) => e.type === 'promotion');
  const report = state.items.filter((i) => i.kind === 'text' && !i.channel).map((i) => i.text).join('');
  const running = state.status === 'running';

  if (!start) return null;
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
            <Brain className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs text-mute">Research program · v{start.version} · verifier {String(start.verifier).split(':').pop()}</div>
            <div className="mt-0.5 font-medium">{start.question}</div>
          </div>
          <div className="text-right text-xs text-mute">
            <div>
              {evals.length}/{start.cycles} cycles
            </div>
            <div>{money(state.cost)}</div>
          </div>
        </div>
        {evals.length > 0 && (
          <div className="mt-4">
            <ScoreChart
              label="Score per cycle (independent verifier)"
              points={evals.map((e) => ({ x: `C${e.cycle}`, y: e.score, tip: `Cycle ${e.cycle}: ${Math.round(e.score * 100)}% — ${e.reason}`, marked: promos.some((p) => p.cycle === e.cycle && p.promoted) }))}
            />
            {promos.some((p) => p.promoted) && <div className="text-[11px] text-good">● green points: cycles where the self-improved playbook was promoted</div>}
          </div>
        )}
        {end && (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <Badge tone={end.stop === 'cycles' || end.stop === 'plateau' ? 'good' : 'warn'}>stopped: {end.stop}</Badge>
            <Badge>best score {Math.round(end.bestScore * 100)}%</Badge>
            <Badge>{end.findings} findings</Badge>
          </div>
        )}
      </Card>

      {hyps.length > 0 && <HypothesisTree hyps={hyps} findings={findings} />}

      {cycles.map(([n, list]) => (
        <CycleCard key={n} n={n} events={list} findings={findings} state={state} />
      ))}

      {(report || (running && end)) && (
        <Card className="p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <BookMarked className="size-4 text-accent" /> Report
          </div>
          <Markdown>{report}</Markdown>
        </Card>
      )}
      {running && !end && (
        <div className="flex items-center gap-2 text-xs text-mute">
          <Dots /> working…
        </div>
      )}
    </div>
  );
}

function HypothesisTree({ hyps, findings }: { hyps: Hyp[]; findings: Map<string, RunEvent> }) {
  const roots = hyps.filter((h) => !h.parent || !hyps.some((x) => x.id === h.parent));
  const children = (id: string) => hyps.filter((h) => h.parent === id);
  const Node = ({ h, depth }: { h: Hyp; depth: number }) => {
    const f = findings.get(h.id);
    return (
      <div>
        <div className="flex items-start gap-2 py-1 text-sm" style={{ paddingLeft: depth * 18 }}>
          {depth > 0 && <GitBranch className="mt-0.5 size-3.5 shrink-0 text-faint" />}
          <span className="shrink-0 font-mono text-[11px] text-faint">{h.id}</span>
          <span className="min-w-0 flex-1">{h.text}</span>
          {f ? <Badge tone={VERDICT_TONE[f.verdict]}>{f.verdict}</Badge> : <Badge>pending</Badge>}
        </div>
        {children(h.id).map((c) => (
          <Node key={c.id} h={c} depth={depth + 1} />
        ))}
      </div>
    );
  };
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <GitBranch className="size-4 text-accent" /> Hypothesis tree
      </div>
      {roots.map((h) => (
        <Node key={h.id} h={h} depth={0} />
      ))}
    </Card>
  );
}

function CycleCard({ n, events, findings, state }: { n: number; events: RunEvent[]; findings: Map<string, RunEvent>; state: RunState }) {
  const [open, setOpen] = useState(true);
  const recall = events.find((e) => e.type === 'recall');
  const hyp = events.find((e) => e.type === 'hypotheses');
  const ev = events.find((e) => e.type === 'evaluation');
  const lessons = events.find((e) => e.type === 'lessons');
  const proposal = events.find((e) => e.type === 'proposal');
  const promo = events.find((e) => e.type === 'promotion');
  return (
    <Card className="overflow-hidden">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left">
        <ChevronRight className={cx('size-4 text-mute transition', open && 'rotate-90')} />
        <span className="font-semibold">Cycle {n}</span>
        {ev ? <Score value={ev.score} /> : <Dots />}
        {promo && (promo.promoted ? <Badge tone="good">playbook promoted → v{promo.version}</Badge> : proposal ? <Badge>proposal rejected</Badge> : null)}
      </button>
      {open && (
        <div className="space-y-4 p-4">
          {recall && (recall.lessons?.length > 0 || recall.facts?.length > 0) && (
            <details className="text-xs">
              <summary className="cursor-pointer text-mute">
                Recalled {recall.lessons.length} lessons and {recall.facts.length} facts from memory
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-mute">
                {[...recall.lessons, ...recall.facts].map((t: string, i: number) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </details>
          )}
          {hyp?.items?.map((h: Hyp) => (
            <HypothesisBlock key={h.id} h={h} finding={findings.get(h.id)} state={state} />
          ))}
          {ev && (
            <div className="rounded-lg border border-line bg-panel2/50 p-3 text-sm">
              <div className="mb-1 flex items-center gap-2 text-xs font-medium text-mute">
                <Target className="size-3.5" /> Verifier’s evaluation · <Score value={ev.score} />
              </div>
              <div>{ev.reason}</div>
              {ev.gaps?.length > 0 && (
                <ul className="mt-1.5 list-disc pl-5 text-xs text-mute">
                  {ev.gaps.map((g: string, i: number) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {lessons && (lessons.lessons?.length > 0 || lessons.facts?.length > 0) && (
            <div className="text-sm">
              <div className="mb-1 flex items-center gap-2 text-xs font-medium text-mute">
                <Lightbulb className="size-3.5" /> Learned and saved to memory
              </div>
              <ul className="list-disc space-y-1 pl-5">
                {lessons.lessons.map((l: string, i: number) => (
                  <li key={`l${i}`}>
                    <span className="text-accent">Lesson:</span> {l}
                  </li>
                ))}
                {lessons.facts.map((f: string, i: number) => (
                  <li key={`f${i}`} className="text-mute">
                    Fact: {f}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {proposal && (
            <div className="text-sm">
              <div className="mb-1 flex items-center gap-2 text-xs font-medium text-mute">
                {promo?.promoted ? <ShieldCheck className="size-3.5 text-good" /> : <ShieldX className="size-3.5" />} Self-improvement proposal
              </div>
              {proposal.rationale && <div className="mb-2 text-xs text-mute">{proposal.rationale}</div>}
              <DiffView before={proposal.before ?? ''} after={proposal.after ?? ''} />
              {promo && (
                <div className={cx('mt-2 text-xs', promo.promoted ? 'text-good' : 'text-mute')}>
                  {promo.note
                    ? promo.note
                    : promo.promoted
                      ? `Promoted: candidate ${Math.round(promo.candidateScore * 100)}% beat incumbent ${Math.round(promo.incumbentScore * 100)}% on the eval suite.`
                      : `Kept the current playbook: candidate ${Math.round((promo.candidateScore ?? 0) * 100)}% vs incumbent ${Math.round((promo.incumbentScore ?? 0) * 100)}%.`}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function HypothesisBlock({ h, finding, state }: { h: Hyp; finding?: RunEvent; state: RunState }) {
  const [work, setWork] = useState(false);
  const items = state.items.filter((i) => i.channel === `h-${h.id}`);
  const Icon = APPROACH_ICON[h.approach ?? 'search'] ?? Search;
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex items-start gap-2 text-sm">
        <Icon className="mt-0.5 size-4 shrink-0 text-accent2" />
        <div className="min-w-0 flex-1">
          <div>
            <span className="mr-1.5 font-mono text-[11px] text-faint">{h.id}</span>
            {h.text}
          </div>
          {h.rationale && <div className="mt-0.5 text-xs text-mute">{h.rationale}</div>}
        </div>
        {finding ? (
          <div className="shrink-0 text-right">
            <Badge tone={VERDICT_TONE[finding.verdict]}>{finding.verdict}</Badge>
            <div className="mt-0.5 text-[10px] text-faint">{Math.round(finding.confidence * 100)}% confident</div>
          </div>
        ) : (
          <Dots />
        )}
      </div>
      {finding && (
        <div className="mt-2 pl-6 text-sm">
          <div>{finding.summary}</div>
          {finding.sources?.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {finding.sources.map((s: any, i: number) => (
                <a key={i} href={s.url} target="_blank" rel="noreferrer" className="inline-flex max-w-[260px] items-center gap-1 truncate rounded-md border border-line px-1.5 py-0.5 text-[11px] text-accent2 hover:border-faint">
                  <ExternalLink className="size-3 shrink-0" />
                  <span className="truncate">{s.title || new URL(s.url).hostname}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      {items.length > 0 && (
        <div className="mt-2 pl-6">
          <button onClick={() => setWork(!work)} className="text-xs text-mute hover:text-ink">
            {work ? 'Hide' : 'Show'} the work ({items.filter((i) => i.kind === 'tool').length} tool calls)
          </button>
          {work && (
            <div className="mt-2">
              <Timeline items={items} running={!finding && state.status === 'running'} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
