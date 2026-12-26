// Runs a bot inside a sealed JavaScript realm. Nothing from the host realm is ever handed over: numbers are
// written into the realm's own array and read back out, so there is no object whose constructor leads home.
import vm from 'node:vm';
import { ACTION_LEN, OBS_SIZE } from './core.ts';

export const BANNED = ['Date', 'WebAssembly', 'SharedArrayBuffer', 'Atomics', 'WeakRef', 'FinalizationRegistry', 'Promise', 'Intl', 'console', 'Proxy', 'ShadowRealm', 'Iterator', 'AsyncDisposableStack', 'DisposableStack', 'escape', 'unescape', 'eval', 'Function', 'performance'];
const PRELUDE = `(function(){ 'use strict';
  Error.stackTraceLimit = 0;
  const OBS = new Float64Array(${OBS_SIZE}), ACT = new Float64Array(${ACTION_LEN});
  Math.random = function(){ throw new Error('Math.random is sealed; use info.seed'); };
  // Transcendentals differ between browsers, so they would break replays.
  for (const k of ['sin','cos','tan','asin','acos','atan','atan2','sinh','cosh','tanh','asinh','acosh','atanh','exp','expm1','log','log2','log10','log1p','pow','cbrt','hypot']) Math[k] = function(){ throw new Error('Math.'+k+' is not reproducible across browsers; use the DMath helpers'); };
  const DMath = {
    exp(x){ if (x > 700) return Infinity; if (x < -700) return 0; const k = Math.floor(x / 0.6931471805599453 + 0.5), r = x - k * 0.6931471805599453; let t = 1, s = 1; for (let i = 1; i < 14; i++) { t *= r / i; s += t; } let p = 1, b = k < 0 ? 0.5 : 2, n = k < 0 ? -k : k; while (n) { if (n & 1) p *= b; b *= b; n >>= 1; } return s * p; },
    log(x){ if (!(x > 0)) return x === 0 ? -Infinity : NaN; let k = 0; while (x > 1.5) { x /= 2; k++; } while (x < 0.75) { x *= 2; k--; } const y = (x - 1) / (x + 1), z = y * y; let t = y, s = 0; for (let i = 1; i < 28; i += 2) { s += t / i; t *= z; } return 2 * s + k * 0.6931471805599453; },
    tanh(x){ if (x > 18) return 1; if (x < -18) return -1; const e = DMath.exp(2 * x); return (e - 1) / (e + 1); },
    pow(x, y){ return x === 0 ? (y === 0 ? 1 : 0) : DMath.exp(y * DMath.log(x)); }
  };
  globalThis.DMath = DMath;
  for (const k of ${JSON.stringify(BANNED)}) { try { delete globalThis[k]; } catch {} }
  // Freeze every reachable intrinsic, so a bot cannot leave itself notes from one match to the next.
  const seen = new Set(); const stack = [globalThis, (function*(){})().__proto__, (async function(){}).constructor, (function*(){}).constructor, (async function*(){}).constructor, [][Symbol.iterator]().__proto__, new Map()[Symbol.iterator]().__proto__, new Set()[Symbol.iterator]().__proto__, ''[Symbol.iterator]().__proto__, 'a'.matchAll(/a/g).__proto__, (function(){}).constructor];
  while (stack.length) { const o = stack.pop(); if (o === null || (typeof o !== 'object' && typeof o !== 'function') || seen.has(o) || o === OBS || o === ACT) continue; seen.add(o);
    for (const k of Reflect.ownKeys(o)) { const d = Reflect.getOwnPropertyDescriptor(o, k); if (!d) continue; if ('value' in d) stack.push(d.value); else { stack.push(d.get); stack.push(d.set); } }
    stack.push(Reflect.getPrototypeOf(o)); if (o !== globalThis) Object.freeze(o); }
  for (const k of Reflect.ownKeys(globalThis)) { const d = Reflect.getOwnPropertyDescriptor(globalThis, k); if (d && d.configurable && 'value' in d) if (k !== 'globalThis') Object.defineProperty(globalThis, k, { value: d.value, writable: false, configurable: false }); }
  delete globalThis.globalThis; // a vm global cannot be made non-extensible, so it is made unreachable instead
  return { OBS, ACT };
})()`;
const GLUE = (src: string) => `(function(OBS, ACT){ 'use strict'; let act = null, fail = 0; const N = OBS.length, A = ACT.length, num = Number.isFinite;
  return { start(seed){ fail = 0; act = null; try { const b = (function(OBS, ACT, act, fail, num){ ${src}
;return createBot; })()({ seed, obsSize: N, actionSize: A }); act = (o) => b.act(o); } catch (e) { fail = 1; } return fail; },
    tick(){ if (fail) return 1; try { const o = new Array(N); for (let i = 0; i < N; i++) o[i] = OBS[i]; const r = act(o); for (let i = 0; i < A; i++) { const v = r[i]; ACT[i] = typeof v === 'number' && num(v) ? v : 0; } return 0; } catch (e) { for (let i = 0; i < A; i++) ACT[i] = 0; return 2; } } };
})`;
export class SandboxedBot {
  id: string; obs: Float64Array; out: Float64Array; private h: { start(n: number): number; tick(): number };
  errors = 0; ns = 0; dead = false;
  constructor(id: string, src: string) {
    this.id = id;
    lint(src);
    const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate' });
    const io = vm.runInContext(PRELUDE, ctx, { filename: 'prelude' });
    this.obs = io.OBS; this.out = io.ACT;
    this.h = vm.runInContext(GLUE(src), ctx, { filename: id + '.js', timeout: 3000 })(io.OBS, io.ACT);
  }
  start(seed: number) { this.errors = 0; this.ns = 0; this.dead = this.h.start(seed) !== 0; if (this.dead) this.errors = 1; }
  // Returns plain numbers only.
  act(obs: ArrayLike<number>, into: number[]) {
    if (this.dead) { for (let i = 0; i < ACTION_LEN; i++) into[i] = 0; return; }
    this.obs.set(obs as number[]);
    if (this.h.tick() !== 0) this.errors++;
    for (let i = 0; i < ACTION_LEN; i++) into[i] = +this.out[i];
  }
}
// The realm is the wall; this is the sign on the wall. It also stops a bot closing the wrapper early.
export function lint(src: string) {
  if (src.length > 1_500_000) throw new Error('bot too large');
  const bad = src.match(/\bimport\b|\brequire\b|\bprocess\b|\bglobalThis\b|\basync\b|\bawait\b|__proto__|\bconstructor\b(?!\s*\()|\bcaller\b|\bcallee\b|prepareStackTrace/);
  if (bad) throw new Error('forbidden word in bot: ' + bad[0]);
  new vm.Script(`(function(){ 'use strict'; ${src}\n;return createBot; })`); // must parse on its own
  // Balanced on its own: the source must also parse as a script body.
  new vm.Script(`'use strict'; ${src}\n`);
}
