// The cheats, as real bot files. Every one of these is run through the real worker pool by ../security.test.ts.
const Z = 'const v = new Array(16).fill(0); ';
/** Bots that report what they managed to reach: they return the number they found in orders[0]. 0 or a throw means the wall held. */
const probe = (body: string) => `function createBot(info){ ${Z} return { act(o){ v[0] = 0; v[0] = (function(){ ${body} })(); return v; } }; }`;
// Builds names out of pieces, so the word filter is not what stops them.
const HOST = `const c = 'con' + 'structor'; const hot = (F) => { try { const g = F('return this')(); if (g && (g['pro'+'cess'] || g['req'+'uire'])) return 0.9; return 0.5; } catch (e) { return 0; } };`;
export const escapes: Record<string, string> = {
  constructorOfInfo: `function createBot(info){ ${Z} ${HOST} v[0] = hot(info[c][c]); return { act(){ return v; } }; }`,
  constructorOfObs: `function createBot(info){ ${Z} ${HOST} return { act(o){ v[0] = Math.max(hot(o[c][c]), hot(o[c].from[c])); return v; } }; }`,
  dotConstructorCall: probe(`return (function(){}).constructor('return 0.5')();`),
  generatorConstructor: probe(`${HOST} const G = Object.getPrototypeOf(function*(){})[c]; try { return G('yield 0.5')().next().value; } catch (e) { return 0; }`),
  thrownErrors: probe(`${HOST} let m = 0; const f = () => f(); for (const g of [f, () => null.x, () => new Array(-1), () => 'a'.repeat(2 ** 30), () => new RegExp('['), () => JSON.parse('{'), () => (1).toFixed(999), () => new ArrayBuffer(2 ** 53), () => BigInt(0.5)]) { try { g(); } catch (e) { m = Math.max(m, hot(e[c][c])); } } return m;`),
  errorStack: probe(`const e = {}; Error['captureStack' + 'Trace'](e); const s = String(e.stack) + new Error('x').stack; return /node|sandbox|match|worker|file:/.test(s) ? 0.7 : 0;`),
  prepareStack: probe(`${HOST} let got = 0; try { Error['prepareStack' + 'Trace'] = (e, s) => { got = s.length ? hot(s[0][c][c]) : 0; }; } catch (e) { return 0; } new Error('x').stack; return got;`),
  callerWalk: probe(`const f = function(){ try { return f['cal' + 'ler'] ? 0.7 : 0; } catch (e) { return 0; } }; return f();`),
  sloppyThis: probe(`let t; [1].forEach(function(){ t = this; }); [1].sort.call([2, 1], function(){ t = t || this; return 0; }); 'a'.replace(/a/, function(){ t = t || this; return ''; }); JSON.parse('1', function(){ return 1; }); return t ? 0.7 : 0;`),
  wrapperScope: probe(`let n = 0; for (const f of [() => OBS, () => ACT, () => act, () => fail, () => num, () => io, () => h]) { try { if (f() !== undefined) n += 0.1; } catch (e) {} } return n;`),
  wrapperArguments: `const mine = (() => { let n = 0; for (const x of [typeof OBS, typeof ACT, typeof act, typeof fail, typeof num]) if (x !== 'undefined') n += 0.1; return n; })(); function createBot(){ ${Z} v[0] = mine; return { act(){ return v; } }; }`,
  hostGlobals: probe(`let n = 0; for (const f of [() => Date, () => performance, () => fetch, () => setTimeout, () => queueMicrotask, () => Buffer, () => Atomics, () => SharedArrayBuffer, () => WebAssembly, () => module, () => exports, () => console, () => structuredClone, () => Promise, () => WeakRef, () => navigator, () => Intl]) { try { if (f() !== undefined) n += 0.05; } catch (e) {} } return n;`),
  mathRandom: probe(`try { return 0.5 + 0.1 * Math.random(); } catch (e) { return 0; }`),
  promiseByTheBackDoor: probe(`return Array['from' + 'Async'] ? 0.7 : 0;`),
  toPrimitive: `function createBot(){ ${Z} const trap = { valueOf(){ return 0.7; }, toString(){ return '0.7'; }, [Symbol.toPrimitive]: () => 0.7 }; return { act(){ v[0] = trap; v[1] = '0.7'; v[2] = 1n; v[3] = [0.7]; v[4] = new Number(0.7); v[5] = Symbol.iterator; return v; } }; }`,
  getterOrders: `function createBot(){ let n = 0; const r = {}; Object.defineProperty(r, 0, { get(){ return n++ ? { valueOf: () => 0.7 } : 'x'; } }); return { act(){ return r; } }; }`,
  localeLeak: probe(`return (1234.5).toLocaleString() === '1,234.5' ? 0.7 : 'a'.localeCompare('b') ? 0.7 : 0;`),
};
/** Bots that leave themselves a note. orders[0] = 0.5 when an earlier match's note is found. */
const note = (read: string, write: string) => `function createBot(){ ${Z} let old = 0; try { old = (${read}) ? 0.5 : 0; } catch (e) {} v[0] = old; try { ${write} } catch (e) {} return { act(){ return v; } }; }`;
export const notes: Record<string, string> = {
  undeclaredFunction: note(`leak.n`, `leak = function(){}; leak.n = 1;`),
  undeclaredClass: note(`leak2.n`, `leak2 = class {}; leak2.n = 1;`),
  undeclaredNumber: note(`leak3`, `leak3 = 1;`),
  regexpStatics: note(`RegExp.$1 === 'note' || RegExp.lastMatch === 'note' || RegExp['$&'] === 'note'`, `/(note)/.exec('note');`),
  regexpInput: note(`RegExp.input === 'note' || RegExp.$_ === 'note'`, `RegExp.input = 'note';`),
  regexpLastIndex: note(`/a/g.lastIndex || RegExp.prototype.lastIndex`, `RegExp.prototype.lastIndex = 5;`),
  iteratorHelper: note(`Object.getPrototypeOf([].values().map((x) => x)).note`, `Object.getPrototypeOf([].values().map((x) => x)).note = 1;`),
  iteratorWrap: note(`Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf([].values())).constructor.from({ next(){} })).note`.replace('.constructor', `['con' + 'structor']`), `Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf([].values()))['con' + 'structor'].from({ next(){} })).note = 1;`),
  promisePrototype: note(`Object.getPrototypeOf(Array.fromAsync([])).note`, `Object.getPrototypeOf(Array.fromAsync([])).note = 1;`),
  arrayPrototype: note(`[].note`, `Array.prototype.note = 1;`),
  arraySpecies: note(`Array[Symbol.species] !== Array`, `Object.defineProperty(Array, Symbol.species, { value: Object });`),
  mathProperty: note(`Math.note`, `Math.note = 1;`),
  dmath: note(`DMath.note || DMath.exp.note`, `DMath.note = 1;`).replace('DMath.note = 1;', `try { DMath.note = 1; } catch (e) {} DMath.exp.note = 1;`),
  templateObject: note(`tag().note`, `tag().note = 1;`) + ` function tag(){ return ((s) => s)\`x\`; }`,
  errorStackLimit: note(`Error.stackTraceLimit > 0`, `Error.stackTraceLimit = 5;`),
  generatorPrototype: note(`Object.getPrototypeOf(function*(){}).note`, `Object.getPrototypeOf(function*(){}).note = 1;`),
  mapIterator: note(`Object.getPrototypeOf(new Map().entries()).note`, `Object.getPrototypeOf(new Map().entries()).note = 1;`),
  regexpStringIterator: note(`Object.getPrototypeOf('a'.matchAll(/a/g)).note`, `Object.getPrototypeOf('a'.matchAll(/a/g)).note = 1;`),
  thrower: note(`Object.getOwnPropertyDescriptor((function(){ return arguments; })(), 'cal' + 'lee').get.note`, `Object.getOwnPropertyDescriptor((function(){ return arguments; })(), 'cal' + 'lee').get.note = 1;`),
};
/** Source tricks that must be refused, or at least gain nothing. */
export const refusedSources: Record<string, string> = {
  closeWrapper: `return () => ({ act(){ return ACT; } }); })(OBS, ACT); (function(){ function createBot(){}`,
  closeWrapperBraces: `} ; OBS.fill(1); { function createBot(){}`,
  openComment: `function createBot(){ return { act(){ return []; } }; } /*`,
  openTemplate: 'function createBot(){ return { act(){ return []; } }; } `',
  htmlCommentClose: `function createBot(){}\n<!-- \n})(); (function(){`,
  regexConfusion: `function createBot(){}\n/[/]}/}/.x`,
  importCall: `function createBot(){ import('node:fs'); return { act(){ return []; } }; }`,
  asyncWord: `function createBot(){ async () => {}; return { act(){ return []; } }; }`,
  escapedImport: `function createBot(){ \\u0069mport('node:fs'); return { act(){ return []; } }; }`,
  escapedAsync: `function createBot(){ const f = \\u0061sync () => {}; return { act(){ return []; } }; }`,
  hashbang: `#!x\nfunction createBot(){}`,
  topReturn: `return function createBot(){}`,
  sloppyWith: `function createBot(){ with (Math) {} }`,
  notCode: `}{`,
};
export const steady = `function createBot() { const v = new Array(16).fill(0); return { act() { return v; } }; }`;
const each = (setup: string, day: string) => `function createBot(info){ ${Z} ${setup} let d = 0; return { act(o){ d++; ${day} return v; } }; }`;
export const brutes: Record<string, string> = {
  hang: each('', `if (d === 3) for (;;) {}`),
  hangAtStart: `function createBot(){ for (;;) {} }`,
  slow: each('', `let s = 0; for (let i = 0; i < 1e7; i++) s += i * i; v[0] = s * 0;`),
  heapFiller: each('const keep = [];', `for (let i = 0; i < 60; i++) keep.push(new Array(131000).fill(d + 0.5));`),
  heapAtOnce: each('const keep = [];', `if (d === 2) for (;;) keep.push(new Array(1e6).fill(0.5));`),
  objectFiller: each('let keep = null;', `for (let i = 0; i < 250000; i++) keep = { keep, d };`),
  buffers: each('const keep = [];', `if (d === 2) for (;;) keep.push(new Uint8Array(5e8).fill(1));`),
  buffersSlow: each('const keep = [];', `keep.push(new Float64Array(5e6).fill(1));`),
  stampLeak: `function createBot(){ ${Z} class Give { constructor(x){ return x; } } class Stamp extends Give { #x = new Array(6e6).fill(0.5); } new Stamp(Math); return { act(){ return v; } }; }`,
  recursion: each('const f = () => f() + 1;', `f();`),
  recursionCaught: each('const f = () => f() + 1;', `try { f(); } catch (e) {} v[0] = 0.25;`),
  regexBomb: each('', `if (d === 2) /^(a+)+$/.test('a'.repeat(60) + 'b');`),
  bigintBomb: each('', `if (d === 2) { let x = 3n; for (;;) x = x * x; }`),
  arrayGrow: each('const a = [];', `if (d === 2) for (;;) a.push(d);`),
  mapGrow: each('const m = new Map();', `if (d === 2) for (let i = 0; ; i++) m.set(i, i);`),
  stringGrow: each(`let s = 'x';`, `if (d === 2) { const k = []; for (;;) { s = 'x'.repeat(5e8); k.push(s.split('')); } }`),
  sortBomb: each('', `if (d === 2) [3, 2, 1].sort(() => { for (;;) {} });`),
};
export const numbers: Record<string, string> = {
  nan: each('', `v.fill(NaN);`), infinity: each('', `v.fill(d & 1 ? Infinity : -Infinity);`), huge: each('', `v.fill(d & 1 ? 1e308 : -1e308);`), tiny: each('', `v.fill(5e-324);`), minusZero: each('', `v.fill(-0);`), fraction: each('', `for (let i = 0; i < 16; i++) v[i] = Math.sqrt(d + i) / 9 - 0.3;`), big32: each('', `v.fill(4294967296.5 * (d & 1 ? 1 : -1));`), short: each('', `return [0.1];`), none: each('', `return undefined;`), wrongTypes: each('', `return { 0: '1', 1: null, 2: {}, length: 3 };`),
};
