// The person's side of the duel: a few standing orders, turned into the same sixteen numbers every bot sends.
// Middle position everywhere and no favoured trade is sixteen zeros, the balanced mogul.
export interface Stop { name: string; say: string; set: Record<number, number> }
export interface Lever { id: string; ask: string; stops: [Stop, Stop, Stop] }
export interface Orders { at: Record<string, 0 | 1 | 2>; trades: number[] }
export const LEVERS: Lever[] = [
  { id: 'grow', ask: 'Growth', stops: [
    { name: 'Build up', say: 'Put money into the shops you have before opening new ones.', set: { 9: -0.8 } },
    { name: 'Balanced', say: 'New shop or bigger shop, whichever pays back sooner.', set: {} },
    { name: 'Spread out', say: 'Open new shops before improving old ones.', set: { 9: 0.7 } }] },
  { id: 'purse', ask: 'Money', stops: [
    { name: 'Spend it', say: 'Hold nothing back. Improve shops as soon as you can pay.', set: { 10: -1, 11: -0.8 } },
    { name: 'Balanced', say: 'Keep a fifth of your cash in hand.', set: {} },
    { name: 'Save it', say: 'Keep more than a third in hand and wait for bargains.', set: { 10: 0.8, 11: 0.7 } }] },
  { id: 'order', ask: 'Trouble', stops: [
    { name: 'Keep order', say: 'Runners calm a shop at the first sign of trouble.', set: { 14: 1 } },
    { name: 'Balanced', say: 'Runners step in once trouble halves a shop\u2019s takings.', set: {} },
    { name: 'Let it burn', say: 'Runners still step in late, and you favour rowdy trades that pay well.', set: { 14: -1, 3: 0.35, 4: 0.35, 5: 0.35 } }] },
  { id: 'rival', ask: 'Rival', stops: [
    { name: 'Live quietly', say: 'Never buy him out. Build beside your own shops.', set: { 12: 0.6, 13: -0.6, 15: -1 } },
    { name: 'Balanced', say: 'Buy out his neglected shops with up to half your cash.', set: {} },
    { name: 'Raid him', say: 'Build beside his shops and spend everything on buying him out.', set: { 12: 0, 13: 0.8, 15: 1 } }] },
];
export const TRADE_SAY = ['Cheap, and pays from the first day.', 'Send people to every shop nearby, his as well.', 'Do best beside Workshops and Theatres.', 'Pay well, but stir up trouble and spoil Homes.', 'Want Workshops next door and many people.', 'Draw a crowd, and the most trouble.', 'Earn nothing. Tills nearby fill three times as deep.', 'Send people, and want Theatres next door.', 'Dear. Want tall neighbours of different trades.'];
export const TRADE_MANY = ['Kiosks', 'Homes', 'Caf\u00e9s', 'Workshops', 'Markets', 'Theatres', 'Depots', 'Hotels', 'Towers'];
export const MAX_TRADES = 3, FAVOUR = 0.6;
export const balanced = (): Orders => ({ at: { grow: 1, purse: 1, order: 1, rival: 1 }, trades: [] });
export const copyOrders = (o: Orders): Orders => ({ at: { ...o.at }, trades: [...o.trades] });
export const same = (a: Orders, b: Orders) => LEVERS.every((l) => a.at[l.id] === b.at[l.id]) && a.trades.length === b.trades.length && a.trades.every((t) => b.trades.includes(t));
export function vector(o: Orders): number[] {
  const v = new Array(16).fill(0); for (const l of LEVERS) for (const [k, x] of Object.entries(l.stops[o.at[l.id]].set)) v[+k] += x;
  for (const t of o.trades) v[t] += FAVOUR; return v.map((x) => Math.max(-1, Math.min(1, x)));
}
// ---- the rival, built from its published source. It is handed numbers and nothing else.
const OK = ['abs', 'floor', 'ceil', 'round', 'trunc', 'sqrt', 'min', 'max', 'sign', 'imul', 'clz32', 'fround', 'PI', 'E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT2', 'SQRT1_2'];
const DMath = {
  exp(x: number): number { if (x > 700) return Infinity; if (x < -700) return 0; const k = Math.floor(x / 0.6931471805599453 + 0.5), r = x - k * 0.6931471805599453; let t = 1, s = 1; for (let i = 1; i < 14; i++) { t *= r / i; s += t; } let p = 1, b = k < 0 ? 0.5 : 2, n = k < 0 ? -k : k; while (n) { if (n & 1) p *= b; b *= b; n >>= 1; } return s * p; },
  log(x: number): number { if (!(x > 0)) return x === 0 ? -Infinity : NaN; let k = 0; while (x > 1.5) { x /= 2; k++; } while (x < 0.75) { x *= 2; k--; } const y = (x - 1) / (x + 1), z = y * y; let t = y, s = 0; for (let i = 1; i < 28; i += 2) { s += t / i; t *= z; } return 2 * s + k * 0.6931471805599453; },
  tanh(x: number): number { if (x > 18) return 1; if (x < -18) return -1; const e = DMath.exp(2 * x); return (e - 1) / (e + 1); },
  pow(x: number, y: number): number { return x === 0 ? (y === 0 ? 1 : 0) : DMath.exp(y * DMath.log(x)); },
};
export const mix32 = (x: number) => { x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x = Math.imul(x ^ (x >>> 15), 0x846ca68b); return (x ^ (x >>> 16)) >>> 0; };
export interface Mind { act(obs: number[]): number[]; faults: number }
export function mind(source: string, seed: number, side = 1): Mind {
  const M: any = {}; for (const k of OK) M[k] = (Math as any)[k]; for (const k of ['random', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'exp', 'expm1', 'log', 'log2', 'log10', 'log1p', 'pow', 'cbrt', 'hypot']) M[k] = () => { throw new Error('sealed'); };
  const shut = ['window', 'document', 'self', 'globalThis', 'fetch', 'XMLHttpRequest', 'localStorage', 'Date', 'performance', 'setTimeout', 'setInterval', 'Promise', 'console', 'Function'];
  const make = new Function('Math', 'DMath', ...shut, `'use strict'; ${source}\n;return createBot;`)(M, DMath); const m: Mind = { faults: 0, act: () => new Array(16).fill(0) };
  let b: any = null; try { b = make({ seed: mix32(seed ^ (0x51ed270b + side * 0x2545f491)), obsSize: 184, actionSize: 16 }); } catch { m.faults = 1; return m; }
  m.act = (o) => { try { const r = b.act(o.slice()); return Array.from({ length: 16 }, (_, i) => (typeof r[i] === 'number' && Number.isFinite(r[i]) ? r[i] : 0)); } catch { m.faults++; return new Array(16).fill(0); } }; return m;
}
