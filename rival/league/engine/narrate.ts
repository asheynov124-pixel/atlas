import * as C from './core.ts'; import type { Outcome } from './match.ts';
const KIND = ['built', 'grew', 'TOOK OVER', 'FIRE at', 'renovated into', 'announces bid for', 'both wanted', 'district', 'result'];
const m = (x: number) => x < 1e4 ? x.toFixed(0) : x < 1e6 ? (x / 1e3).toFixed(1) + 'k' : x < 1e9 ? (x / 1e6).toFixed(2) + 'M' : (x / 1e9).toFixed(2) + 'B';
/** Day by day account from the studio's own core. */
export function narrate(r: Outcome): string {
  const s = C.createMatch(r.seed), out: string[] = []; let li = 0;
  r.acts!.forEach((x, d) => { C.step(s, x); const g: Record<string, number> = {};
    for (; li < s.log.length; li++) { const e = s.log[li], who = e.side < 0 ? 'both' : 'AB'[e.side], w = C.TYPES[e.type] ?? ''; const k = `${who} ${KIND[e.kind]} ${w}${e.kind === 2 || e.kind === 5 ? ' in ' + C.DISTRICTS[s.map.dis[e.p]] : ''}`; if (e.kind < 8) g[k] = (g[k] ?? 0) + 1; }
    const inv = [0, 1].map((k) => { const v = new Array(9).fill(0); for (let p = 0; p < C.N; p++) if (s.own[p] === k) v[s.ty[p]]++; return v.map((n, i) => n ? n + C.TYPES[i].slice(0, 3) : '').filter(Boolean).join(' '); });
    const h = C.districts(s); out.push(`day ${d + 1}: ${Object.entries(g).map(([k, n]) => n > 1 ? `${k} x${n}` : k).join(', ')}`); if (d % 5 === 4 || s.over) for (const k of [0, 1]) out.push(`   ${'AB'[k]}: collected ${m(s.earn[k])}, cash ${m(s.cash[k])}, income ${m(C.income(s, k))}/s, ${s.cnt[k]} plots [${inv[k]}], leads ${h[k]} districts, orders [${Array.from(x[k], (v) => v.toFixed(1)).join(' ')}]`); });
  out.push(`RESULT ${r.winner < 0 ? 'draw' : 'winner ' + 'AB'[r.winner]} by ${r.reason} on day ${r.days}: ${m(r.score[0])} - ${m(r.score[1])}, lead changes ${r.flips}. Replay on the real core ${C.hashState(s) === r.hash ? 'exact' : 'MISMATCH'}`); return out.join('\n');
}
