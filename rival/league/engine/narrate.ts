import * as C from './core.ts'; import type { Outcome } from './match.ts';
export function narrate(r: Outcome): string {
  let s = C.createMatch(r.seed); const out: string[] = []; let li = 0;
  r.acts!.forEach(([x, y], d) => { s = C.step(s, [C.decodeAction(x), C.decodeAction(y)]) ?? s; for (; li < s.log.length; li++) { const e = s.log[li]; out.push(`d${e.d} ${e.s < 0 ? 'CITY' : e.s ? 'B' : 'A'} ${e.k} lot${e.lot} ${e.k === 'build' || e.k === 'sell' ? C.TYPE_NAMES[e.v] : e.v}`); } if (d % 10 === 9) out.push(`--- day ${d + 1}: A net ${s.net[0].toFixed(0)} (cash ${s.cash[0].toFixed(0)}, +${s.earn[0].toFixed(1)}/day, ${s.owned[0]} lots) | B net ${s.net[1].toFixed(0)} (cash ${s.cash[1].toFixed(0)}, +${s.earn[1].toFixed(1)}/day, ${s.owned[1]} lots)`); });
  out.push(`RESULT ${r.winner < 0 ? 'draw' : 'winner ' + 'AB'[r.winner]} by ${r.reason} ${r.score.map((v) => v.toFixed(0)).join(' - ')}  hash ${r.hash} replay ${C.hashState(s) === r.hash ? 'exact' : 'MISMATCH'}`); return out.join('\n');
}
