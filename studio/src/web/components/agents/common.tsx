import { useMemo } from 'react';
import { CheckCircle2, CircleDot, XCircle, Ban, Loader2 } from 'lucide-react';
import { Badge, Button, cx } from '../ui';
import { Timeline } from '../Timeline';
import { useRun, type RunState } from '../../lib/useRun';
import { api, money } from '../../lib/api';

export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return <Badge>never run</Badge>;
  if (status === 'running')
    return (
      <Badge tone="accent">
        <Loader2 className="size-3 animate-spin" /> running
      </Badge>
    );
  if (status === 'done')
    return (
      <Badge tone="good">
        <CheckCircle2 className="size-3" /> done
      </Badge>
    );
  if (status === 'cancelled')
    return (
      <Badge tone="warn">
        <Ban className="size-3" /> cancelled
      </Badge>
    );
  if (status === 'error')
    return (
      <Badge tone="bad">
        <XCircle className="size-3" /> error
      </Badge>
    );
  return (
    <Badge>
      <CircleDot className="size-3" /> {status}
    </Badge>
  );
}

export function scoreTone(s: number | null | undefined) {
  if (s == null) return 'text-faint';
  if (s >= 0.8) return 'text-good';
  if (s >= 0.5) return 'text-warn';
  return 'text-bad';
}

export function Score({ value, className }: { value: number | null | undefined; className?: string }) {
  return <span className={cx('font-semibold tabular-nums', scoreTone(value), className)}>{value == null ? '—' : `${Math.round(value * 100)}%`}</span>;
}

/** Line chart for scores over time / generations. Pure SVG, theme-aware. */
export function ScoreChart({ points, height = 140, label }: { points: { x: string; y: number | null; tip?: string; marked?: boolean }[]; height?: number; label?: string }) {
  const W = 600;
  const H = height;
  const pad = { l: 34, r: 12, t: 12, b: 22 };
  const valid = points.map((p, i) => ({ ...p, i })).filter((p) => p.y != null) as { x: string; y: number; i: number; tip?: string; marked?: boolean }[];
  const xFor = (i: number) => pad.l + (points.length <= 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (points.length - 1));
  const yFor = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b);
  const path = valid.map((p, k) => `${k ? 'L' : 'M'}${xFor(p.i).toFixed(1)},${yFor(p.y).toFixed(1)}`).join(' ');
  return (
    <figure className="w-full">
      {label && <figcaption className="mb-1 text-xs text-mute">{label}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label ?? 'Score chart'}>
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}>
            <line x1={pad.l} x2={W - pad.r} y1={yFor(g)} y2={yFor(g)} stroke="var(--c-line)" strokeDasharray={g === 0 || g === 1 ? '' : '3 4'} />
            <text x={pad.l - 6} y={yFor(g) + 3.5} fontSize="10" textAnchor="end" fill="var(--c-faint)">
              {Math.round(g * 100)}
            </text>
          </g>
        ))}
        {valid.length > 1 && <path d={path} fill="none" stroke="var(--c-accent)" strokeWidth="2.2" strokeLinejoin="round" />}
        {valid.map((p) => (
          <g key={p.i}>
            <circle cx={xFor(p.i)} cy={yFor(p.y)} r={p.marked ? 5.5 : 3.8} fill={p.marked ? 'var(--c-good)' : 'var(--c-accent)'} stroke="var(--c-panel)" strokeWidth="2">
              <title>{p.tip ?? `${p.x}: ${Math.round(p.y * 100)}%`}</title>
            </circle>
          </g>
        ))}
        {points.map((p, i) =>
          points.length <= 12 || i % Math.ceil(points.length / 12) === 0 ? (
            <text key={i} x={xFor(i)} y={H - 6} fontSize="10" textAnchor="middle" fill="var(--c-faint)">
              {p.x}
            </text>
          ) : null,
        )}
      </svg>
    </figure>
  );
}

/** Minimal line diff (LCS) for prompts and configs. */
export function DiffView({ before, after, className }: { before: string; after: string; className?: string }) {
  const rows = useMemo(() => {
    const a = before.split('\n');
    const b = after.split('\n');
    if (a.length * b.length > 400_000) return [...a.map((t) => ({ t, k: '-' as const })), ...b.map((t) => ({ t, k: '+' as const }))];
    const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out: { t: string; k: ' ' | '-' | '+' }[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        out.push({ t: a[i], k: ' ' });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: a[i++], k: '-' });
      else out.push({ t: b[j++], k: '+' });
    }
    while (i < a.length) out.push({ t: a[i++], k: '-' });
    while (j < b.length) out.push({ t: b[j++], k: '+' });
    return out;
  }, [before, after]);
  const changed = rows.some((r) => r.k !== ' ');
  return (
    <div className={cx('max-h-96 overflow-auto rounded-lg border border-line bg-panel2 font-mono text-[11.5px] leading-relaxed', className)}>
      {!changed && <div className="px-3 py-2 text-mute">No differences.</div>}
      {changed &&
        rows.map((r, i) => (
          <div key={i} className={cx('whitespace-pre-wrap break-words px-3', r.k === '+' && 'bg-good/10 text-good', r.k === '-' && 'bg-bad/10 text-bad line-through decoration-bad/40')}>
            <span className="mr-2 select-none opacity-60">{r.k}</span>
            {r.t || ' '}
          </div>
        ))}
    </div>
  );
}

/** Live view of any run: status, cost, cancel, and the timeline. */
export function RunViewer({ runId, state: external, hideHeader, children }: { runId: string; state?: RunState; hideHeader?: boolean; children?: (s: RunState) => React.ReactNode }) {
  const internal = useRun(external ? null : runId);
  const s = external ?? internal;
  return (
    <div>
      {!hideHeader && (
        <div className="mb-3 flex items-center gap-2 text-xs">
          <StatusBadge status={s.status === 'idle' ? 'running' : s.status} />
          <span className="text-mute">{money(s.cost)}</span>
          {s.status === 'running' && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => api.post(`/runs/${runId}/cancel`)}>
              Stop
            </Button>
          )}
        </div>
      )}
      {children?.(s)}
      <Timeline items={s.items} running={s.status === 'running'} />
      {s.error && <div className="mt-3 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-xs text-bad">{s.error}</div>}
    </div>
  );
}

export const KIND_LABEL: Record<string, string> = { standard: 'Agent', researcher: 'Researcher' };
