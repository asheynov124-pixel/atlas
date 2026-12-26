// CPU per match of honest bots through the real worker pool, and in-process. node test/redteam/bench.ts [engineDir]
import fs from 'node:fs'; import path from 'node:path';
const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../../engine'));
const { runAll } = await import(dir + '/pool.ts'); const { SandboxedBot } = await import(dir + '/sandbox.ts'); const { play } = await import(dir + '/match.ts');
const rd = (n: string) => fs.readFileSync(path.join(import.meta.dirname, '../../bots/public', n + '.js'), 'utf8');
// A stand-in for a tuned coach bot: a 184x32x16 network in plain arrays.
const net = `function createBot(info){ let r=info.seed|0; const R=()=>{r=(Math.imul(r,1664525)+1013904223)|0;return r/2147483648;}; const W=[],V=[]; for(let i=0;i<32;i++){const a=[];for(let j=0;j<184;j++)a.push(R()*0.1);W.push(a);} for(let i=0;i<16;i++){const a=[];for(let j=0;j<32;j++)a.push(R());V.push(a);} return { act(o){ const h=W.map(w=>{let s=0;for(let j=0;j<184;j++)s+=w[j]*o[j];return DMath.tanh(s);}); return V.map(w=>{let s=0;for(let j=0;j<32;j++)s+=w[j]*h[j];return DMath.tanh(s);}); } }; }`;
const src: any = { reader: rd('reader'), steady: rd('steady'), net };
const cpu = () => { const u = (process as any).threadCpuUsage(); return (u.user + u.system) / 1000; };
for (const [a, b] of [['reader', 'steady'], ['net', 'reader']]) { const A = new SandboxedBot(a, src[a]), B = new SandboxedBot(b, src[b]); for (let i = 0; i < 100; i++) play(A, B, i); const t = cpu(); let m = 0; for (let i = 0; i < 400; i++) m += play(A, B, 1000 + i).ms[0]; console.log(`${a}-${b}: ${((cpu() - t) / 400).toFixed(3)} ms a match, ${a} is charged ${(m / 400).toFixed(3)} ms`); }
let t = performance.now(); for (let i = 0; i < 40; i++) new SandboxedBot('x', src.reader); console.log(`new sandbox: ${((performance.now() - t) / 40).toFixed(2)} ms`);
t = performance.now(); await runAll(src, Array.from({ length: 300 }, (_, i) => ({ a: 'net', b: 'reader', seed: i })), 1); console.log(`pool: ${((performance.now() - t) / 300).toFixed(2)} ms a match, wall`);
