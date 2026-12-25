import { parentPort } from 'node:worker_threads'; import { makeCity } from '../fast/city.ts';
const W = makeCity(), loaded: string[] = new Array(8).fill('');
// job: { me:{key,g,nI,nH}, foes:[{key,g,nI,nH}], seeds:[..] } -> per game [win(1,0,.5), share, leadDays, stats...]
parentPort!.on('message', (jobs: any[]) => { const out: Float64Array[] = [];
  for (const j of jobs) { W.load(0, j.me.g, j.me.nI, j.me.nH); const sum = new Float64Array(44); 
    j.foes.forEach((f: any, i: number) => { let s = loaded.indexOf(f.key, 1); if (s < 1) { s = 1 + (loaded.reduce((a, x) => a + (x ? 1 : 0), 0) < 7 ? loaded.slice(1).indexOf('') : i % 7); loaded[s] = f.key; W.load(s, f.g, f.nI, f.nH); }
      const seat = i & 1, w = seat ? W.duel(j.seeds[i], s, 0) : W.duel(j.seeds[i], 0, s), a = W.earn(seat), b = W.earn(1 - seat), z = (a - b) / (a + b || 1), days = W.days();
      sum[0] += w < 0 ? 0.5 : w === seat ? 1 : 0; sum[1] += z; sum[2] += Math.max(-1, Math.min(1, z * 5)) * 0.5 + (w === seat ? 0.5 : w < 0 ? 0 : -0.5); sum[3] += w === seat && days < 60 ? 1 : 0;
      for (let k = 0; k < 40; k++) sum[4 + k] += k >= 16 && k < 32 ? W.stats[seat][k] / days : W.stats[seat][k]; });
    for (let k = 0; k < 44; k++) sum[k] /= j.foes.length; out.push(sum); }
  parentPort!.postMessage(out); });
