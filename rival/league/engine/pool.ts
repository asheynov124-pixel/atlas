import { Worker } from 'node:worker_threads';
import type { Outcome } from './match.ts';
export interface Job { a: string; b: string; seed: number; record?: boolean }
export const HANG_MS = 15000;
export async function runAll(src: Record<string, string>, jobs: Job[], threads = 3, onResult?: (r: Outcome, i: number) => void): Promise<Outcome[]> {
  const res = new Array<Outcome>(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(threads, jobs.length) }, () => new Promise<void>((done) => {
    const spawn = () => {
      const flag = new SharedArrayBuffer(4), f = new Int32Array(flag); let timer: any, cur = -1;
      const w = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { flag, src }, resourceLimits: { maxOldGenerationSizeMb: 700 } });
      const feed = () => { clearTimeout(timer); if (next >= jobs.length) { w.terminate(); done(); return; } cur = next++; const j = jobs[cur]; f[0] = -1; w.postMessage({ i: cur, a: { id: j.a }, b: { id: j.b }, seed: j.seed, record: j.record }); timer = setTimeout(() => dead('hang'), HANG_MS); };
      let over = false;
      const dead = (why: string) => { if (over) return; over = true; clearTimeout(timer); w.removeAllListeners(); w.on('error', () => {}); w.terminate(); const j = jobs[cur], s = f[0]; res[cur] = { a: j.a, b: j.b, seed: j.seed, winner: s === 0 ? 1 : s === 1 ? 0 : -1, score: [0, 0], reason: why, days: 0, hash: '', ms: [0, 0], errors: [s === 0 ? 1 : 0, s === 1 ? 1 : 0] }; onResult?.(res[cur], cur); if (next < jobs.length) spawn(); else done(); };
      w.on('message', (m: any) => { res[m.i] = m.r; onResult?.(m.r, m.i); feed(); });
      w.on('error', (e) => dead('crash: ' + e.message)); feed();
    }; spawn();
  })));
  return res;
}
