// Every moment that is not the band: the pour, the coins, the stingers and the voices. All of it is tuned to the chord the band is on.
import { mtof, clamp, lerp, deg, pourNote, homeNote, rng } from './theory.js';
import { METALS, VOICES } from './bank.js';
import { bossKind } from './score.js';

// [2nd partial, 3rd partial, breath, shimmer Hz, shimmer depth]: how each ware colours the glass
const WARE = [[0.16, 0.04, 0.5, 4, 0.05], [0.3, 0.16, 0.12, 9, 0.12], [0.08, 0.02, 0.75, 2.5, 0.12], [0.34, 0.2, 0.35, 6, 0.1], [0.22, 0.1, 0.1, 3, 0.05], [0.14, 0.05, 0.25, 5.2, 0.16], [0.42, 0.26, 0.3, 2, 0.08], [0.24, 0.12, 0.08, 7, 0.1], [0.1, 0.12, 0.14, 1.4, 0.18], [0.3, 0.12, 0.6, 1, 0.2]];
const TELLS = ['hairline', 'crackle', 'still', 'flash3', 'shimmer', 'heartbeat', 'stretch', 'tune', 'drain', 'pull']; // each ware's own way of saying it is about to break
const WARE_IDS = [/breath/, /frost/, /fog/, /thunder/, /august/, /kiss/, /shadow/, /birthday/, /blue/, /sea/];
export const wareIndex = w => { if (typeof w === 'number') return clamp(w | 0, 0, 9); const k = WARE_IDS.findIndex(q => q.test(String(w || '').toLowerCase())); return k < 0 ? 0 : k; };
export const whoIs = w => { const s = String(w || '').toLowerCase().replace(/^pact\W*/, ''); if (/pim/.test(s) && !/odd/.test(s)) return 'pim'; if (/pim|odd/.test(s)) return 'pimodd'; return ['brack', 'lees', 'crake', 'tam', 'oriel', 'hare', 'moon'].find(v => s.includes(v)) || 'other'; };
// Each backer walks in on four notes and one instrument. [instrument, [degree, beat]...]
const MOTIF = { brack: ['conch', [[-3, 0], [1, 1], [-3, 1.5], [5, 2]]], lees: ['bowed', [[5, 0], [3, 1.6], [4, 2.4], [1, 3.4]]], pimodd: ['gut', [[5, 0], [-3, .5], [6, 1], [-2, 1.5], [5, 2], [1, 2.5]]], crake: ['box', [[7, 0], [4, .4], [1, .8], [-2, 2]]], tam: ['whistle', [[1, 0], [-1, 1.7], [1, 3.2]]], oriel: ['glass', [[3, 0], [5, .7], [9, 1.4], [8, 2.6]]], hare: ['gut', [[1, 0], [3, .33], [5, .66], [8, 1], [10, 1.33], [5, 2.2]]], other: ['gut', [[1, 0], [5, 1]]] };

export const metalOf = n => { const l = Math.log10(Math.max(1, n)); return METALS[l < 2 ? 0 : l < 4.3 ? 1 : l < 8 ? 2 : l < 15 ? 3 : 4]; };

export function createSfx(desk, score, seed = 5) {
  const r = rng(seed), ctx = desk.ctx, B = desk.bigIn, now = () => ctx.currentTime;
  const last = {}, heat = {}; let brimAt = -99, brimSize = 0, sayUntil = 0, homeAt = 72, copies = [];
  /** At most one every gap seconds. */
  const gate = (k, gap) => { const t = now(); if (t - (last[k] ?? -99) < gap) return false; last[k] = t; return true; };
  /** Things heard many times in a row step back, so a thousand taps never tire the ear. */
  const worn = (k, tau = 1.6) => { const t = now(), h = heat[k] || (heat[k] = { v: 0, t }); h.v = h.v * Math.exp(-(t - h.t) / tau) + 1; h.t = t; return 1 / (1 + 0.16 * (h.v - 1)); };
  const tones = (lo, hi) => { const { c, T } = score.chord(), o = []; for (let m = lo; m <= hi; m++) if (c.t.includes((((m - T) % 12) + 12) % 12)) o.push(m); return o; };
  const note = (i, m, t, v, o = {}) => desk.note(i, m, t, i === 'glass' ? v * 0.62 : v, { kind: 'sfx', send: 0.25, ...(i === 'glass' ? { damp: 0.9 } : 0), ...o });
  const hit = (n, t, v, o) => desk.hit(n, t, v, o);
  const strum = (inst, ms, t, gap, v, o) => ms.forEach((m, k) => note(inst, m, t + k * gap, v * (1 - k * 0.05), o));
  const D = d => score.tonic + deg(score.mode, d);
  const hiT = () => (score.tonic > 65 ? 0 : 12);

  /* ---- the pour: a glass harmonica ---- */
  let pour = null, brimRing = 6; const waves = [];
  function wave(k) { if (!waves[k]) { const [a, b] = WARE[k]; waves[k] = ctx.createPeriodicWave(new Float32Array([0, 0, 0, 0, 0, 0]), new Float32Array([0, 1, a, b, b * 0.4, b * 0.2]), { disableNormalization: true }); } return waves[k]; }
  function fillStart(ware = 0, line = null, brim = 6) {
    if (pour) end(0.03); const t = now(), k = wareIndex(ware), W = WARE[k], { G, F } = desk, g = G(0), body = G(1, g), a = ctx.createOscillator(), b = ctx.createOscillator(), trem = ctx.createOscillator(), td = G(0, body.gain), fizz = G(0, g);
    a.setPeriodicWave(wave(k)); b.setPeriodicWave(wave(k)); b.detune.value = 5; a.connect(G(0.62, body)); b.connect(G(0.38, body)); trem.frequency.value = W[3]; trem.connect(td); td.gain.value = W[4];
    g.connect(desk.sfx); g.connect(G(0.42, desk.sfxSend)); a.start(t); b.start(t); trem.start(t); const src = [a, b, trem]; let nf = null;
    const buf = desk.buffer('sea'); if (buf) { const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; n.playbackRate.value = 2.2; nf = F('bandpass', 900, 1.6); n.connect(nf); nf.connect(fizz); n.start(t, r() * 2); src.push(n); }
    pour = { t, k, line, brim, g, a, b, trem, td, fizz, nf, src, pos: 0, ring: 0, at: -1, home: homeAt, path: [], tellN: 0 };
  }
  /** tell (0..1) is how near the break is; without it, nearness is read from crackAt. */
  function fill(pos, line, crackAt, wareId, style, tell) {
    if (!pour) fillStart(wareId, line); const p = pour, t = now(); if (t - p.at < 0.022) return; p.at = t; p.pos = pos; if (line !== undefined) p.line = line;
    const { c, T } = score.chord(t), L = p.line || p.brim, n = Math.max(0, Math.floor(pos + 1e-6)), f = pos - n; p.home = homeAt = homeNote(T, c, clamp(lerp(p.home, 73, 0.1), 68, 78));
    // Each ring is a note. The last third of a ring leans into the next one, so the thumb hears the line coming.
    const m0 = pourNote(T, c, n - L, p.home), m1 = pourNote(T, c, n + 1 - L, p.home), e = clamp((f - 0.62) / 0.38, 0, 1), over = Math.max(0, pos - L);
    const k = tell !== undefined && tell !== null ? clamp(tell, 0, 1) : Number.isFinite(crackAt) && crackAt !== null ? clamp(1 - (crackAt - pos) / 1.05, 0, 1) : 0, st = TELLS.includes(style) ? style : TELLS[p.k];
    let bend = 1.15 * k * k, quiet = 1 - 0.1 * k, depth = 0.6 * k, rate = lerp(WARE[p.k][3], 17, k), fizz = 0.5 * k;
    if (st === 'still') { quiet = 1 - 0.7 * k; depth = -WARE[p.k][4] * k; fizz = -0.4 * k; } else if (st === 'shimmer') { rate = 26; depth = 0.85 * k; bend *= 0.6; } else if (st === 'stretch') bend = 0.5 * k - 2.2 * k * k * k; else if (st === 'drain') { bend = 0.9 * k * k; quiet = 1 - 0.45 * k; fizz = 1.1 * k; } else if (st === 'pull') { bend = -0.9 * k * k; fizz = 1.5 * k; } else if (st === 'heartbeat') { depth = 0.2 * k; }
    const hz = mtof(lerp(m0, m1, e * e * (3 - 2 * e)) + 0.1 * Math.min(over, 3) + bend), set = (q, v, tau) => { q.cancelScheduledValues(t); q.setTargetAtTime(v, t, tau); };
    set(p.a.frequency, hz, 0.014); set(p.b.frequency, hz, 0.02); if (p.nf) set(p.nf.frequency, 700 + 380 * Math.min(pos, 8), 0.05);
    const near = Math.exp(-Math.pow((pos - L) / 0.34, 2)); // it swells as it comes home
    set(p.g.gain, (0.1 + 0.01 * Math.min(pos, 7) + 0.055 * near) * quiet, 0.028); set(p.td.gain, Math.max(0, WARE[p.k][4] + depth), 0.03); set(p.trem.frequency, rate, 0.05); set(p.fizz.gain, Math.max(0, 0.5 * WARE[p.k][2] + 0.1 + fizz), 0.05);
    if (n > p.ring) { p.ring = n; const at = n - L, m = pourNote(T, c, at, p.home); p.path.push([t - p.t, m]); note('glass', m + 12, t, at === 0 ? 0.42 : 0.13 + 0.02 * Math.min(n, 8), { send: 0.4 }); if (at === 0) note('glass', m + 19, t + 0.03, 0.2, { send: 0.5 }); if (at !== 0) hit('tick', t, 0.14, { rate: 0.9 + 0.07 * n }); }
    if (k > 0.08) tellTick(p, k, st, t);
  }
  function tellTick(p, k, st, t) {
    const upTo = want => { const go = want > p.tellN; if (go) p.tellN = want; return go; };
    if (st === 'flash3') { if (upTo(Math.min(3, Math.floor((k - 0.08) / 0.3) + 1))) { hit('boom', t, 0.5 + 0.1 * p.tellN, { rate: 1.3 + 0.2 * p.tellN, dur: 0.14 }); hit('tek', t, 0.35, { rate: 0.8 }); } }
    else if (st === 'heartbeat') { if (upTo(Math.floor(k * 4) + 1)) { hit('dum', t, 0.6, { rate: 0.75 }); hit('dum', t + 0.055, 0.4, { rate: 0.68 }); } }
    else if (st === 'tune') { if (upTo(Math.min(5, Math.floor((k - 0.08) / 0.19) + 1))) note('box', D([5, 5, 6, 5, 8][p.tellN - 1]) + hiT(), t, 0.5, { send: 0.3 }); } // it breaks when the tune is done
    else if (st === 'crackle' || st === 'shimmer') { if (upTo(Math.floor(k * 9) + 1)) { note('glass', 96 + Math.floor(r() * 9), t, 0.1 + 0.16 * k, { damp: 0.08 }); if (st === 'crackle') hit('tick', t, 0.2 + 0.4 * k, { rate: 2 + r(), pan: r() - 0.5 }); } }
    else if (st === 'still') { if (upTo(k > 0.45 ? 1 : 0)) hit('tick', t, 0.3, { rate: 0.7, send: 0.5 }); }
    else if (upTo(Math.floor(k * 7) + 1)) hit('tick', t, 0.18 + 0.4 * k, { rate: 1.5 + r() * 0.9, pan: r() * 0.6 - 0.3 });
  }
  function end(rel) { const p = pour; if (!p) return; pour = null; const t = now(); p.g.gain.cancelScheduledValues(t); p.g.gain.setTargetAtTime(0, t, rel); for (const s of p.src) s.stop(t + rel * 7 + 0.02); if (score.section && score.section.includes('opposite')) mirror(p, t); return p; }
  function mirror(p, t) { // the Stall Opposite plays your pour back eight seconds late, over the same chord it was made on
    const path = p.path.length ? p.path : [[0, pourNote(score.chord().T, score.chord().c, 1 - (p.line || 6), p.home)]]; path.forEach(([dt, m], i) => { const nx = i + 1 < path.length ? path[i + 1][0] : t - p.t + 0.12; desk.note('reed', m, p.t + dt + 8, 0.5, { to: desk.bus.rival.in, dur: Math.max(0.08, nx - dt), attack: 0.02, release: 0.05 }); });
    hit('tek', t + 8, 0.35, { to: desk.bus.rival.in, rate: 1.4, kind: 'music' }); }
  const fillStop = () => { end(0.085); };

  /* ---- money ---- */
  let stream = null;
  function coins(metal, n, { t = now(), vel = 1, spread = 0.045, up = 0 } = {}) {
    const h = heat.coin || (heat.coin = { v: 0, t }); h.v = h.v * Math.exp(-(now() - h.t) / 0.45) + n; h.t = now();
    const k = Math.min(n, h.v > 22 ? 0 : h.v > 10 ? 1 : 7), soft = 1 / (1 + 0.05 * h.v); // the busier it gets, the more of it is one texture and the less is single coins
    for (let i = 0; i < k; i++) hit('coin.' + metal, t + i * spread * (0.7 + r() * 0.6), 0.34 * vel * soft * (0.75 + r() * 0.4) * (i ? 0.8 : 1), { v: Math.floor(r() * 3), rate: (0.94 + r() * 0.1) * (up ? 1 + i * 0.05 : 1), pan: r() * 0.7 - 0.35, send: metal === 'moonglass' ? 0.5 : 0.2 });
    if (h.v > 8) rain(metal, clamp(Math.log2(h.v / 6) / 5, 0.1, 1) * vel, 0.12 + 0.05 * Math.min(12, Math.sqrt(n)), t);
  }
  function rain(metal, lv, hold, t = now()) {
    if (stream && stream.metal !== metal) { stream.g.gain.cancelScheduledValues(t); stream.g.gain.setTargetAtTime(0, t, 0.12); stream.src.stop(t + 1); stream = null; }
    if (!stream) { const b = desk.buffer('shower.' + metal); if (!b) return; const src = ctx.createBufferSource(), g = desk.G(0, desk.sfx); g.connect(desk.G(0.25, desk.sfxSend)); src.buffer = b; src.loop = true; src.connect(g); src.start(t, r() * 2); stream = { metal, src, g, until: 0, lv: 0 }; }
    const s = stream; if (t + hold < s.until && lv <= s.lv) return; s.lv = lv; s.until = t + hold; const q = s.g.gain; q.cancelScheduledValues(t); q.setTargetAtTime(0.8 * lv, t, 0.03); q.setTargetAtTime(0, t + hold, 0.16 + 0.1 * lv);
  }

  function brim(p) { // everything stops; then the deep bell; then the money
    // The whole ceremony is kept for the ones that earn it: the first in a while, or one clearly bigger than the last.
    const t = now(), size = Math.log10(Math.max(1, p.total || 1)), full = p.full || t - brimAt > 9 && (size > brimSize + 0.25 || t - brimAt > 26); if (full) { brimAt = t; brimSize = size; } const gap = full ? 0.15 : 0.02, at = t + gap, metal = p.metal || metalOf(p.total || 1), T = score.tonic, maj = /lyd|ion/.test(score.mode);
    if (full) desk.silence(gap); if (!full) hit('boom', at, 0.3, { rate: 1.3 }); desk.duck(full ? 0.18 : 0.6, gap + (full ? 0.75 : 0.2), 0.6);
    const lo = T > 65 ? T - 24 : T - 12; note('bell.' + (maj ? 'M' : 'm'), lo, at, full ? 0.62 : 0.24, { to: B, send: 0, prio: 1, damp: full ? 0 : 0.5 }); if (full) desk.hit('boom', at, 0.7, { to: B, prio: 1 });
    strum('glass', tones(T > 65 ? 74 : 72, 96).slice(0, full ? 5 : 3), at + 0.05, 0.055, 0.22, { send: 0.6, prio: 1 });
    coins(metal, full ? 34 : 14, { t: at + 0.05, vel: full ? 1.05 : 0.8 }); for (let i = 0; i < (full ? 6 : 3); i++) hit('coin.' + metal, at + 0.07 + i * 0.06 + r() * 0.03, 0.3 - i * 0.02, { v: i, rate: 0.9 + r() * 0.2, pan: r() * 1.2 - 0.6, send: 0.3 }); rain(metal, full ? 1 : 0.6, full ? 1.15 : 0.35, at + 0.04);
  }

  /* ---- people ---- */
  function say(who, text, n) {
    let w = whoIs(who); const t0 = Math.max(now(), 0), len = n || clamp(Math.round(String(text || '......').length / 4.2), 2, 16), gap = { brack: 0.15, lees: 0.17, crake: 0.1, tam: 0.19, oriel: 0.17, hare: 0.088, moon: 0.3 }[w] || 0.11; let t = t0 + (w === 'tam' ? 0.16 : 0.02);
    desk.duck(0.62, len * gap, 0.4); sayUntil = t + len * gap;
    for (let i = 0; i < len; i++) { const v = w === 'pimodd' ? (Math.floor(i / 2) % 2 ? 'odd' : 'pim') : w; blip(v, t, i === len - 1 ? 0.92 : 1 + 0.05 * Math.sin(i * 1.7)); t += gap * (0.8 + r() * 0.4) * (r() < 0.14 ? 1.9 : 1); if (w === 'lees' && i === 4) t += 0.35; }
  }
  function blip(v, t = now(), bend = 1) { if (v === 'pimodd') v = r() < 0.5 ? 'pim' : 'odd'; if (!VOICES.includes(v)) v = 'other'; hit('say.' + v, t, { brack: 0.5, tam: 0.62, lees: 0.4, moon: 0.28, crake: 0.4 }[v] || 0.36, { v: Math.floor(r() * 4), rate: bend * (0.95 + r() * 0.1), pan: { pim: -0.3, odd: 0.3, tam: 0.4 }[v] || 0, send: v === 'moon' ? 0.9 : v === 'tam' ? 0.45 : 0.14 }); if (v === 'brack' && r() < 0.3) hit('boom', t, 0.12, { rate: 0.9, dur: 0.2 }); }
  function motif(who, t = now(), v = 0.42, beat = 0.24) { const [inst, seq] = MOTIF[whoIs(who)] || MOTIF.other; for (const [d, b] of seq) { const m = D(d) + (inst === 'conch' ? -12 : hiT()); note(inst, m, t + b * beat, v * (inst === 'whistle' ? 0.8 : 1), { dur: beat * 1.1, attack: 0.04, release: 0.14, send: 0.45 }); } }

  /* ---- one entry for every event in the contract ---- */
  const E = {
    coin() { const t = now(); hit('coin.gold', t, 0.6, { v: 0, send: 0.7 }); note('glass', D(1) + hiT(), t + 0.02, 0.4, { send: 0.9 }); note('glass', D(5) + hiT(), t + 0.5, 0.18, { send: 0.9 }); for (let i = 0; i < 5; i++) hit('coin.gold', t + 0.35 + i * 0.12 * (1 - i * 0.09), 0.16 - i * 0.025, { rate: 1 + i * 0.02, pan: 0.15 * i, send: 0.7 }); note('bass', D(1) - 24 + (score.tonic > 65 ? 0 : 0), t + 0.03, 0.4); hit('air', t + 0.55, 0.12, { rate: 0.7 }); },
    press() { if (gate('press', 0.05)) hit('air', now(), 0.05 * worn('press'), { rate: 1.6, dur: 0.12 }); },
    under(p) { cork(0.5); if ((p.ring || 1) > 1) { const m = tones(66, 80); note('glass', m[(p.ring || 1) % m.length], now(), 0.12); } },
    honest(p) { const t = now(), w = worn('honest'), up = tones(homeAt, homeAt + 17); cork(0.8); note('glass', homeAt, t, 0.3 * w); note('glass', up[1], t + 0.03, 0.24 * w, { send: 0.5 }); note('glass', up[2 + ((p.streak || 0) % 3)] || up[2], t + 0.075, 0.22 * w, { send: 0.5 }); },
    true(p) { E.honest(p); const t = now(), up = tones(homeAt + 12, homeAt + 32), k = (p.streak || 0) % 3; strum('box', [up[k], up[k + 1], up[k + 2]], t + 0.11, 0.065, 0.34, { send: 0.6 }); },
    greedy(p) { const t = now(), o = clamp(p.over || Math.max(1, (p.ring || 2) - (p.line || 1)), 1, 5), m = pourNote(score.chord().T, score.chord().c, o, homeAt); cork(1); note('glass', m, t, 0.3, { cents: 14, send: 0.6 }); note('glass', m + 2, t + 0.05, 0.12, { cents: 22, send: 0.6 }); },
    crack(p) { const t = now(), w = p.free ? 0.6 : 1, near = worn('crack', 4); end(0.012); hit(p.free ? 'shard' : 'crack', t, 0.72 * w * Math.max(0.6, near), { prio: 1, send: 0.3 }); if (!p.free) { desk.duck(0.3, 0.45, 0.6); hit('dum', t, 0.6, { rate: 0.8 }); note('glass', homeAt + 1, t + 0.03, 0.2, { slide: 3, cents: 40, send: 0.6 }); note('gut', D(-2), t + 0.2, 0.3, { damp: 0.3 }); note('gut', D(-3) - 1, t + 0.38, 0.32, { damp: 0.5 }); } else strum('box', tones(76, 95).slice(0, 3), t + 0.08, 0.06, 0.2); },
    sale(p) {
      const n = p.total || 1, metal = p.metal || metalOf(n), ring = p.ring || 1;
      if (p.src === 'hand') return p.quiet ? 0 : E.handSale(p); if (p.src && p.src !== 'thumb' && p.src !== 'shelf') { if (gate('echo', 0.07)) { const a = tones(74, 93); note('box', a[Math.floor(r() * a.length)], now(), 0.2 * worn('echo'), { send: 0.4 }); } coins(metal, clamp(ring, 1, 8), { vel: 0.7 }); return; }
      if (ring >= Math.max(5, p.brim || brimRing) && p.verdict !== 'cracked' && p.src !== 'shelf') { brim(p); return; }
      const w = worn('sale'); if (ring <= 1) { const a = tones(55, 67); note('gut', a[Math.floor(r() * a.length)], now(), 0.42 * w, { damp: 0.2, send: 0.15 }); hit('dum', now(), 0.26 * w, { rate: 1.05, dur: 0.16 }); } else hit('dum', now(), 0.1 + 0.07 * ring, { rate: 1.5 - 0.09 * ring });
      coins(metal, ring <= 1 ? 1 : Math.round(1 + ring * 1.7), { vel: lerp(1.45, 1.05, ring / 6) * Math.max(0.6, w) });
    },
    handSale(p) { const k = wareIndex(p.ware); if (!gate('hand' + k, 0.09) || !gate('hands', 0.035)) return; const w = worn('hands', 1.2), a = tones(62, 88); hit('snap', now(), 0.17 * w, { v: k, rate: 0.9 + 0.03 * k, pan: (k % 2 ? 1 : -1) * (0.15 + 0.06 * k) }); note('gut', a[k % a.length], now() + 0.02, 0.15 * w, { damp: 0.12, send: 0.1 }); if (r() < 0.6 * w) hit('coin.' + metalOf(p.total || 1), now() + 0.05, 0.1 * w, { v: k, pan: 0.3 }); },
    copy() { if (gate('copy', 0.4)) hit('brush', now(), 0.1, { rate: 1.3 }); },
    buy(p) { const t = now(), k = wareIndex(p.ware), w = worn('buy', 1); if (!gate('buy', 0.045)) return; hit('dum', t, 0.42 * w, { rate: 1.35 }); hit('tek', t + 0.012, 0.22 * w, { rate: 0.8 }); hit('brush', t + 0.03, 0.14 * w); const a = tones(60, 86); note('gut', a[Math.min(k, a.length - 1)], t + 0.02, 0.32 * w, { send: 0.2 }); if ((p.n || 1) >= 10) note('gut', a[Math.min(k + 2, a.length - 1)], t + 0.08, 0.28 * w); if (p.first) { desk.duck(0.5, 0.7, 0.5); strum('gut', [D(-3), D(1), D(2), D(3), D(5)].map(m => m + hiT()), t + 0.12, 0.115, 0.42, { send: 0.4 }); note('strings', D(1), t + 0.12, 0.22, { dur: 1, attack: 0.3, release: 0.35, send: 0.4 }); note('strings', D(5), t + 0.12, 0.2, { dur: 1, attack: 0.4, release: 0.35, send: 0.4 }); note('box', D(5) + hiT() + 12, t + 0.6, 0.32, { send: 0.6 }); } },
    milestone(p) { const t = now(), w = worn('mile', 2.5), a = tones(62, 98), s = Math.min(a.length - 6, 2 + ((heat.mile.v - 1) | 0)); desk.duck(0.5, 0.5 * w, 0.4); hit('boom', t, 0.42 * w, { rate: 1.3 }); note('glass', a[s], t, 0.4 * w); note('glass', a[s] + 12, t + 0.13, 0.46 * w, { send: 0.6 }); strum('box', a.slice(s, s + 5), t + 0.14, 0.05, 0.3 * w, { send: 0.5 }); note('aah', a[s], t + 0.12, 0.22 * w, { dur: 0.5, attack: 0.08, release: 0.25, send: 0.6 }); if ((p.at || 0) >= 100) note('bell.' + (/lyd|ion/.test(score.mode) ? 'M' : 'm'), score.tonic - 12, t + 0.13, 0.28); },
    hire(p) { const t = now(), k = wareIndex(p.ware); hit('air', t, 0.16, { rate: 1.3 }); hit('brush', t + 0.05, 0.3, { rate: 0.7 }); [0.24, 0.4, 0.48].forEach((d, i) => hit('snap', t + d, 0.4 - i * 0.04, { v: k + i, pan: -0.4 + 0.4 * i, send: 0.35 })); note('gut', D(1), t + 0.48, 0.34); note('gut', D(5), t + 0.56, 0.3); note('gut', D(8), t + 0.64, 0.3, { send: 0.4 }); },
    newDigit(p) { if (!gate('digit', 0.25)) return; const t = now(), d = p.digits || 2; hit('boom', t, 0.62, { rate: 1.02, prio: 1 }); hit('dum', t, 0.4, { rate: 0.85 }); const a = tones(60, 92), k = Math.min(a.length - 2, 1 + (d % 7)); note('gut', a[k], t + 0.02, 0.34, { send: 0.4 }); note('box', a[k] + 12, t + 0.1, 0.24, { send: 0.5 }); },
    customer(p) { if (!gate('cust', 0.12)) return; const t = now(); hit('step', t, 0.12, { v: Math.floor(r() * 3), pan: 0.3 }); if (p.kind === 'dare') { note('bowed', D(5) + (score.tonic > 65 ? 0 : 0), t, 0.17, { dur: 0.12, send: 0.4 }); note('bowed', D(6), t + 0.2, 0.2, { dur: 0.32, slide: -1, send: 0.4 }); } },
    crowd(p) { const d = (p.to || 0) - (p.from || 0), t = now(); if (!d || p.why === 'honest' && d < 2 && !gate('crowdOne', 0.2) || !gate(d > 0 ? 'crowdUp' : 'crowdDn', 0.12)) return; const n = clamp(Math.round(Math.log2(1 + Math.abs(d)) * 1.7), 1, 9); for (let i = 0; i < n; i++) { const u = i / n; hit('step', t + 0.05 + u * 0.5 + r() * 0.03, d > 0 ? 0.1 + 0.16 * u : 0.3 * (1 - 0.75 * u), { v: i, rate: d > 0 ? 0.9 + 0.15 * u : 1.15 - 0.2 * u, pan: (r() - 0.5) * 1.2, lp: d > 0 ? 0 : 1900 - 1100 * u }); } if (d < -2) note('gut', D(3), t, 0.2, { damp: 0.14 }), note('gut', D(1), t + 0.12, 0.2, { damp: 0.2 }); },
    perkFired(p) { if (!gate('fire', 0.075)) return; const t = now(), w = worn('fire', 1.4), who = whoIs(p.id || p.who), i = ['brack', 'lees', 'pimodd', 'crake', 'tam', 'oriel', 'hare'].indexOf(who), a = tones(67, 91); hit('tek', t, 0.2 * w, { rate: 1.5 + 0.06 * i }); note(who === 'crake' || who === 'oriel' ? 'glass' : 'gut', a[(i + 7) % a.length], t + 0.01, 0.3 * w, { slide: 1, damp: 0.25, send: 0.3 }); if ((p.x || 0) >= 2) note('box', a[(i + 2) % a.length] + 12, t + 0.07, 0.26 * w, { send: 0.5 }); },
    draft(p) { const t = now(); paper(t); motif(p.backer, t + 0.18); },
    perkTaken(p) { const t = now(); desk.duck(0.55, 0.8, 0.5); hit('tek', t, 0.4, { rate: 0.7 }); hit('dum', t, 0.4); strum('gut', tones(50, 86).slice(0, 7), t + 0.02, 0.028, 0.36, { send: 0.4 }); motif(p.id, t + 0.3, 0.3, 0.14); },
    perkGilded() { const t = now(); strum('box', tones(74, 104).slice(0, 7), t, 0.07, 0.34, { send: 0.7 }); note('aah', D(1), t, 0.26, { dur: 1, attack: 0.2, release: 0.4, send: 0.6 }); note('aah', D(5), t, 0.24, { dur: 1, attack: 0.3, release: 0.4, send: 0.6 }); rain('gold', 0.35, 0.5, t); },
    perkLost() { const t = now(); hit('tek', t, 0.4, { rate: 0.6 }); [D(5), D(3), D(1), D(-3)].forEach((m, i) => note('gut', m, t + 0.05 + i * 0.09, 0.34 - i * 0.05, { damp: 0.18 })); },
    favour(p) { const t = now(); motif(p.backer, t, (p.level || 0) > 0 ? 0.3 : 0.2, 0.15); },
    lane() { const t = now(); hit('brush', t, 0.22, { rate: 0.7 }); hit('step', t + 0.1, 0.3); hit('step', t + 0.34, 0.24, { v: 1 }); note('glass', D(5), t + 0.05, 0.26, { send: 0.7 }); note('glass', D(8), t + 0.3, 0.24, { send: 0.7 }); },
    stop(p) { if (p.choice) return E.ui(); const t = now(), k = String(p.kind || ''); if (/crisis/.test(k)) { for (let i = 0; i < 3; i++) note('bell.m', D(1), t + i * 0.5, 0.26); hit('wave', t, 0.3); } else if (/pool/.test(k)) strum('glass', tones(72, 96).slice(0, 5), t, 0.21, 0.24, { send: 0.9 }); else { note('gut', D(1), t, 0.34); note('gut', D(5), t + 0.14, 0.3, { send: 0.4 }); } },
    gamble(p) { const t = now(); for (let i = 0; i < 9; i++) hit('coin.silver', t + 0.06 * i * (1 + i * 0.06), 0.2 - i * 0.008, { v: 0, rate: 1 + (i % 2) * 0.06, pan: Math.sin(i) * 0.3 }); const u = t + 0.85; if (p.won) { strum('gut', [D(1), D(3), D(5), D(8)].map(m => m + hiT()), u, 0.07, 0.42, { send: 0.4 }); coins('gold', 9, { t: u + 0.1 }); } else { note('gut', D(2), u, 0.4, { damp: 0.2 }); note('gut', D(1) - 1, u + 0.18, 0.36, { damp: 0.5 }); hit('dum', u + 0.18, 0.4, { rate: 0.7 }); } },
    weather() { const t = now(); hit('wave', t, 0.32, { rate: 1.5 }); note('whistle', D(5) + hiT(), t + 0.2, 0.16, { dur: 0.7, slide: -3, send: 0.8 }); },
    shelved() { const t = now(); hit('tek', t, 0.26, { rate: 0.55 }); note('glass', D(-3) + hiT(), t + 0.02, 0.3, { send: 0.5 }); },
    shelfTick(p) { if (!gate('shelfT', 0.12)) return; const a = tones(60, 96); note('glass', a[Math.min(a.length - 1, 1 + (p.age || 0))], now(), 0.15 * worn('shelfT', 2), { send: 0.7 }); },
    shelfSold(p) { const t = now(), n = clamp(p.age || 1, 1, 8); cork(1.2); strum('glass', tones(62, 98).slice(0, 2 + n), t, 0.045, 0.24, { send: 0.6 }); note('strings', D(1), t, 0.2, { dur: 0.5, attack: 0.1, release: 0.3, send: 0.5 }); },
    borrow() { const t = now(); note('reed', D(1) - 12, t, 0.34, { dur: 0.7, attack: 0.06, release: 0.2, send: 0.4 }); note('reed', D(1) - 6, t + 0.12, 0.2, { dur: 0.5, attack: 0.1, release: 0.2, send: 0.4 }); coins('silver', 9, { t: t + 0.15, vel: 0.8 }); },
    repay() { const t = now(); note('gut', D(5), t, 0.34); note('gut', D(1), t + 0.12, 0.4, { send: 0.4 }); hit('dum', t + 0.12, 0.3); },
    debtGrew() { if (gate('debt', 0.5)) note('reed', D(-2), now(), 0.3, { dur: 0.3, attack: 0.05, release: 0.1, slide: -1 }); },
    tollSoon(p) { const t = now(), l = p.left; if (l >= 10) { note('bell.m', D(1), t, l > 10 ? 0.22 : 0.3, { damp: 1.4, send: 0.5 }); return; } hit('dum', t, 0.44, { rate: 1.1 }); hit('tek', t, 0.3, { rate: 1.2 }); note('box', D(5) + hiT() + (l <= 1 ? 1 : 0), t, 0.32 + (5 - l) * 0.03, { damp: 0.4 }); },
    tollAfford() { const t = now(); note('glass', D(1) + hiT(), t, 0.3, { send: 0.8 }); note('glass', D(5) + hiT(), t + 0.12, 0.3, { send: 0.8 }); note('glass', D(9) + hiT(), t + 0.24, 0.22, { send: 0.8 }); },
    tollPaid(p) { const t = now(); desk.duck(0.28, 1.1, 0.8); note('bell.' + (/lyd|ion/.test(score.mode) ? 'M' : 'm'), score.tonic - (score.tonic > 65 ? 24 : 12), t, 0.5, { prio: 1, send: 0.5 }); [1, 3, 5, 8].forEach((d, i) => note('aah', D(d) - (score.tonic > 65 && i > 1 ? 12 : 0), t + 0.1 + i * 0.07, 0.24, { dur: 1.1, attack: 0.18, release: 0.4, send: 0.6 })); for (let i = 0; i < 10; i++) hit('coin.' + metalOf(p.amount || 100), t + 0.05 + i * 0.055, 0.24 - i * 0.014, { v: i, rate: 0.85 + i * 0.05, pan: 0.5 - i * 0.1, send: 0.4 }); if ((p.pearls || 0) > 0) E.pearls({ delta: p.pearls, at: 0.8 }); },
    tollMissed() { const t = now(); desk.duck(0.12, 2, 1); hit('boom', t, 0.8, { rate: 0.8, prio: 1 }); note('conch', D(-3) - 12, t, 0.5, { dur: 0.6, attack: 0.08, release: 0.3, send: 0.6 }); note('conch', D(1) - 13, t + 0.62, 0.5, { dur: 1.3, attack: 0.1, release: 0.6, slide: 1, send: 0.6 }); hit('wave', t + 0.2, 0.5, { rate: 1.2 }); },
    lampOut() { const t = now() + 0.5; hit('air', t, 0.5, { rate: 0.8, send: 0.4 }); note('glass', D(3) + hiT(), t, 0.3, { slide: 2, send: 0.7 }); note('gut', D(1), t + 0.3, 0.34, { send: 0.5 }); note('gut', D(-3), t + 0.62, 0.3, { send: 0.5 }); },
    lampLit() { const t = now(); hit('brush', t, 0.4, { rate: 1.4 }); hit('air', t + 0.06, 0.24, { rate: 1.6 }); note('glass', D(1) + hiT(), t + 0.16, 0.3, { send: 0.7 }); note('glass', D(5) + hiT(), t + 0.3, 0.32, { send: 0.7 }); note('mmm', D(1) - 12, t + 0.15, 0.3, { dur: 0.8, attack: 0.2, release: 0.4, send: 0.6 }); },
    pearls(p) { const d = p.delta ?? 1, t = now() + (p.at || 0); if (d < 0) { hit('coin.pearl', t, 0.3, { rate: 0.75, send: 0.4 }); return; } if (!p.at && !gate('pearls', 0.3)) return; const a = tones(74, 100), n = clamp(d, 1, 8); for (let i = 0; i < n; i++) { hit('coin.pearl', t + i * 0.085, 0.24, { v: i, rate: 1 + i * 0.045, pan: 0.2, send: 0.5 }); note('glass', a[i % a.length], t + i * 0.085, 0.13, { send: 0.6 }); } },
    extraTime() { const t = now(); note('glass', D(8) + hiT(), t, 0.3, { send: 0.8 }); note('glass', D(5) + hiT(), t + 0.16, 0.28, { send: 0.8 }); hit('wave', t, 0.24, { rate: 1.8 }); },
    field(p) { if (p.added && gate('field', 0.15)) hit('coin.silver', now(), 0.12, { rate: 0.8, send: 0.3 }); },
    gather(p) { const a = tones(72, 100), n = clamp(p.n || (p.ids || []).length || 1, 1, 12); for (let i = 0; i < n; i++) { note('glass', a[i % a.length], now() + i * 0.05, 0.22, { send: 0.4 }); hit('tick', now() + i * 0.05, 0.12, { rate: 1.4 }); } },
    bossNamed(p) { const t = now(); note('conch', D(1) - 12, t, 0.3, { dur: 1.2, attack: 0.25, release: 0.6, send: 0.8 }); hit('boom', t, 0.36, { rate: 0.9 }); void p; },
    bossStart(p) { boss(bossKind(p.id), now()); score.now(); },
    bossPhase() { const t = now(); desk.duck(0.5, 0.5, 0.5); hit('boom', t, 0.7, { rate: 0.9, prio: 1 }); hit('boom', t + 0.22, 0.55, { rate: 1.05 }); note('conch', D(1) - 12, t, 0.4, { dur: 0.5, attack: 0.05, release: 0.3, send: 0.5 }); },
    bossTell(p) { if (!gate('btell', 0.3)) return; const t = now(), n = clamp(Math.round((p.ms || 1200) / 260), 2, 7); for (let i = 0; i < n; i++) hit('tek', t + i * (p.ms || 1200) / 1000 / n, 0.2 + 0.04 * i, { rate: 0.7 + 0.05 * i, send: 0.3 }); note('bowed', D(2), t, 0.2, { dur: (p.ms || 1200) / 1000, attack: 0.4, release: 0.1, slide: -1, send: 0.4 }); },
    bossAct(p) { if (!gate('bact', 0.15)) return; const t = now(); void p; hit('boom', t, 0.5, { rate: 1.1 }); note('conch', D(2) - 12, t, 0.26, { dur: 0.25, attack: 0.03, release: 0.12 }); },
    bossBeaten() { const t = now(), b = 0.17; desk.duck(0.1, 2.6, 1.2); hit('boom', t, 0.85, { prio: 1 }); [[-3, 0, 1], [1, 1, 1], [2, 2, 1], [3, 3, 2], [5, 5, 6]].forEach(([d, s, l]) => { for (const [i, o, v] of [['conch', -12, 0.42], ['strings', hiT(), 0.3], ['aah', 0, 0.3], ['box', hiT() + 12, 0.24]]) note(i, D(d) + o, t + s * b, v, { dur: l * b * 0.95, attack: 0.03, release: 0.16, send: 0.45, prio: 1 }); }); [1, 3, 5].forEach(d => note('aah', D(d), t + 5 * b, 0.24, { dur: 1.3, attack: 0.1, release: 0.5, send: 0.6, prio: 1 })); hit('boom', t + 5 * b, 0.8, { prio: 1 }); note('bell.' + (/lyd|ion/.test(score.mode) ? 'M' : 'm'), score.tonic - (score.tonic > 65 ? 24 : 12), t + 5 * b, 0.45, { prio: 1 }); coins('gold', 30, { t: t + 5 * b }); },
    bossLost() { const t = now(); desk.duck(0.15, 1.8, 1); [3, 2, 1, -2].forEach((d, i) => note('conch', D(d) - 12, t + i * 0.3, 0.44 - i * 0.04, { dur: i === 3 ? 1.2 : 0.26, attack: 0.04, release: 0.25, send: 0.5 })); hit('boom', t + 0.9, 0.8, { rate: 0.75, prio: 1 }); },
    over(p) { return p.won ? E.runWon() : E.runLost(); },
    runWon() { const t = now(); score.ended(true, t); desk.silence(0.3); desk.duck(0.1, 1.6, 1.4); note('bell.M', 50, t + 0.32, 0.7, { to: B, send: 0, prio: 1 }); [50, 57, 62, 66, 69, 74, 78].forEach((m, i) => { note('aah', m, t + 0.35 + i * 0.13, 0.26, { dur: 2.4, attack: 0.3, release: 0.9, send: 0.6, prio: 1 }); note('gut', m + 12, t + 0.35 + i * 0.13, 0.3, { send: 0.5, prio: 1 }); }); hit('boom', t + 0.32, 0.8, { prio: 1 }); rain('gold', 0.9, 2, t + 0.5); hit('wave', t + 1.2, 0.3); },
    runLost() { const t = now(); score.ended(false, t); end(0.05); hit('boom', t, 0.8, { rate: 0.7, prio: 1 }); hit('wave', t, 0.85, { rate: 0.9, prio: 1 }); hit('wave', t + 1.6, 0.95, { rate: 0.72, prio: 1, pan: 0.2 }); hit('wave', t + 4.6, 0.6, { rate: 0.62, prio: 1, pan: -0.2 }); note('conch', D(1) - 24 + 12, t + 0.3, 0.42, { dur: 3, attack: 0.6, release: 1.2, slide: 2, send: 0.7, prio: 1 }); [5, 3, 2, 1].forEach((d, i) => note('glass', D(d) + hiT(), t + 2.6 + i * 0.75, 0.32 - i * 0.05, { send: 1, slide: 0.4, prio: 1 })); },
    say(p) { say(p.who, p.line || p.text, p.n); }, blip(p) { if (gate('blip', 0.045)) blip(whoIs(p.who || p)); },
    ui() { if (gate('ui', 0.04)) { hit('tick', now(), 0.5, { rate: 0.8 }); hit('tek', now(), 0.42, { rate: 1.5, dur: 0.12 }); } }, uiBack() { hit('tick', now(), 0.45, { rate: 0.6 }); hit('tek', now(), 0.42, { rate: 1.05, dur: 0.12 }); }, deny() { if (gate('deny', 0.12)) { hit('dum', now(), 0.3, { rate: 1.6, dur: 0.1 }); hit('tek', now() + 0.07, 0.16, { rate: 0.6 }); } }, paper() { paper(now()); },
    brim(p) { brim({ full: true, ...p }); }, coins(p) { coins(p.metal || metalOf(p.total || p.value || 1), p.n || p.size || 1, { vel: p.vel || 1 }); }, motif(p) { motif(p.who || p.backer); },
    phase(p) { if (p.to === 'lane') paper(now()); },
  };
  const ALIAS = { tap: 'sale', tapSale: 'sale', coinSpend: 'coin', laneMove: 'lane', chooseStop: 'lane', won: 'runWon', lost: 'runLost', dialogue: 'say', press_ui: 'ui', click: 'ui', button: 'ui', hand: 'handSale', coinShower: 'coins', shower: 'coins', reroll: 'paper', tear: 'paper', tollPay: 'tollPaid', bossDefeat: 'bossBeaten', bossEntrance: 'bossStart', pearl: 'pearls', crowdUp: 'crowd', refused: 'deny' };
  function cork(v) { if (!gate('cork', 0.05)) return; const w = worn('cork'); hit('dum', now(), 0.26 * v * w, { rate: 2.6 + r() * 0.3, dur: 0.07 }); hit('tick', now(), 0.2 * v * w, { rate: 0.7 + r() * 0.15 }); }
  function paper(t) { hit('brush', t, 0.26, { rate: 0.8 }); hit('brush', t + 0.09, 0.2, { rate: 1.05, pan: 0.2 }); hit('air', t, 0.12, { rate: 1.7 }); }
  function boss(b, t) {
    desk.duck(0.12, 1.7, 0.9); hit('boom', t, 0.95, { rate: 0.8, prio: 1 }); const L = D(1) - 12;
    const horn = (seq, inst = 'conch', o = -12, v = 0.5) => seq.forEach(([d, s, l]) => note(inst, D(d) + o, t + s, v, { dur: l, attack: 0.04, release: 0.2, send: 0.5, prio: 1 }));
    if (b === 'glut') { horn([[1, 0, 0.5], [2, 0.5, 1.2]]); for (let i = 0; i < 22; i++) note('box', D(8 - (i % 8)) + hiT() + (i < 8 ? 12 : 0), t + 0.35 + i * 0.06, 0.34 - i * 0.011, { cents: -i * 3, prio: 1 }); rain('copper', 0.8, 1.1, t + 0.4); }
    else if (b === 'folded') { for (let i = 0; i < 4; i++) { hit('snap', t + i * 0.2, 0.5, { v: i, pan: i * 0.4 - 0.6, prio: 1 }); } hit('boom', t + 1.0, 0.95, { prio: 1 }); hit('tek', t + 1.0, 0.6, { rate: 0.5 }); note('mmm', L, t + 1.1, 0.5, { dur: 1.4, attack: 0.2, release: 0.5, send: 0.6, prio: 1 }); note('mmm', L + 7, t + 1.1, 0.4, { dur: 1.4, attack: 0.3, release: 0.5, send: 0.6, prio: 1 }); }
    else if (b === 'damp') { note('bowed', D(5), t, 0.5, { dur: 1.9, attack: 0.3, release: 0.7, slide: 5, send: 0.7, prio: 1 }); note('bowed', D(5) - 6, t + 0.3, 0.4, { dur: 1.6, attack: 0.4, release: 0.7, slide: 4, send: 0.7, prio: 1 }); for (let i = 0; i < 7; i++) note('glass', D(9 - i) + hiT(), t + 0.2 + i * 0.23 + r() * 0.05, 0.3, { slide: 2.5, send: 0.9 }); }
    else if (b === 'calling') { for (const k of [0.1, 0.32, 0.54, 1.3, 1.46, 1.62]) { hit('dum', t + k, 0.9, { rate: 1.25, prio: 1 }); hit('tek', t + k, 0.5, { rate: 0.55 }); } horn([[2, 0.75, 0.4], [1, 1.8, 0.6]], 'reed', -12, 0.42); }
    else if (b === 'opposite') { [[-3, 0], [1, .5], [2, .83], [3, 1]].forEach(([d, s]) => { note('gut', D(d) + hiT(), t + s, 0.55, { prio: 1, send: 0.3 }); note('reed', D(d) + hiT(), t + s + 0.42, 0.46, { to: desk.sfx, dur: 0.3, attack: 0.02, release: 0.08, cents: -8, prio: 1, send: 0.5 }); }); }
    else if (b === 'buyer') { [1, 5, 8, 10].forEach((d, i) => { note('conch', D(d) - 12, t + i * 0.3, 0.4, { dur: 2.4 - i * 0.3, attack: 0.35, release: 0.8, send: 0.6, prio: 1 }); note('aah', D(d) - (T67() ? 12 : 0), t + i * 0.3, 0.26, { dur: 2.4 - i * 0.3, attack: 0.5, release: 0.8, send: 0.6, prio: 1 }); }); rain('pearl', 0.6, 1.4, t + 0.6); }
    else { note('bell.m', L, t, 0.6, { prio: 1 }); note('bell.m', L + 6, t + 0.7, 0.45, { prio: 1 }); horn([[1, 1.2, 1.2]]); }
  }
  const T67 = () => score.tonic > 65;

  return { fillStart, fill, fillStop, set rings(n) { brimRing = n || 6; }, get filling() { return !!pour; }, names: () => Object.keys(E),
    play(name, p = {}) { const f = E[name] || E[ALIAS[name]] || (name === 'tick' ? () => hit('tick', now(), 0.45, { rate: 1.1 }) : null); if (!f) return false; f(p || {}); return true; },
    tick() { if (stream && now() > stream.until + 1.6) { stream.src.stop(); stream = null; } if (pour && now() - pour.at > 1.2 && pour.at > 0) end(0.1); }, // a pour whose thumb was lost
  };
}
