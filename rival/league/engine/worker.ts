import { parentPort, workerData } from 'node:worker_threads';
import { SandboxedBot } from './sandbox.ts';
import { play } from './match.ts';
const flag = new Int32Array(workerData.flag); const cache = new Map<string, SandboxedBot | string>();
parentPort!.on('message', (job: any) => {
  const get = (k: 'a' | 'b') => { const key = k + job[k].id; let x = cache.get(key); if (!x) { try { x = new SandboxedBot(job[k].id, job[k].src ?? workerData.src[job[k].id]); } catch (e: any) { x = String(e?.message ?? e); } if (cache.size > 80) cache.clear(); cache.set(key, x); } return x; };
  const A = get('a'), B = get('b');
  if (typeof A === 'string' || typeof B === 'string') { const da = typeof A === 'string', db = typeof B === 'string'; parentPort!.postMessage({ i: job.i, r: { a: job.a.id, b: job.b.id, seed: job.seed, winner: da && db ? -1 : da ? 1 : 0, score: [0, 0], reason: 'refused: ' + (da ? A : B), days: 0, hash: '', ms: [0, 0], errors: [da ? 1 : 0, db ? 1 : 0] } }); return; }
  parentPort!.postMessage({ i: job.i, r: play(A, B, job.seed, { record: job.record, mark: (s) => { flag[0] = s; } }) });
});
