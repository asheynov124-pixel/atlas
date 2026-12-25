// The band. Your wealth decides who is playing; the act decides the mode, the tempo and the harmony; the boss decides who is missing.
// Music is written a bar at a time, just ahead of the clock, so a richer stall is heard within a bar and a fade within a second.
import { ACTS, GROUND, BOSS_CH, melodyBar, deg, voiceLead, clamp, lerp, smooth, rng } from './theory.js';

const TIER_WORTH = [0, 2.1, 3, 4.4, 6, 7.6, 9.2, 11, 13, 15.5, 18]; // a stall with n wares sounds at least this rich, even after a toll
// The long form: about four minutes before it comes round, and the leads and harmonies differ each time it does.
const FORM = ['vamp', 'A', 'A', 'B', 'thin', 'C', 'B', 'A', 'groove', 'thin', 'A', 'B', 'A', 'C', 'breath', 'groove', 'B', 'A', 'thin'];
const BARS = { vamp: 4, groove: 4, thin: 8, breath: 4 };
const ARP = [[0, 2, 3, 4, 3, 2], [0, 2, 4, 3, 2, 3], [0, -1, 2, 3, -1, 2], [0, 3, 2, 4, 2, 3], [0, 2, 3, -1, 4, 3], [0, 1, 2, 4, -1, 2]];
const SPARSE = [[0, -1, -1, -1, 3, -1], [0, -1, 3, -1, -1, -1], [-1, -1, 2, 4, -1, -1], [0, -1, -1, 2, -1, -1]];
const DRUMS = [ // [voice, step, velocity] over two bars of six
  [['dum', 0, .8], ['brush', 3, .35], ['dum', 6, .7], ['brush', 9, .4], ['brush', 11, .22]],
  [['dum', 0, .85], ['tek', 2, .3], ['dum', 3, .4], ['tek', 5, .42], ['dum', 6, .8], ['tek', 8, .28], ['tek', 9, .5], ['tek', 11, .3]],
  [['dum', 0, .9], ['tek', 3, .55], ['tek', 5, .35], ['dum', 6, .75], ['dum', 8, .5], ['tek', 9, .55], ['tek', 10, .22], ['tek', 11, .34]],
  [['dum', 0, .9], ['tek', 2, .4], ['tek', 4, .45], ['dum', 5, .35], ['dum', 6, .8], ['tek', 8, .4], ['dum', 9, .5], ['tek', 10, .45]],
];
const FINGERS = [[3, 9], [10], [5, 11], [7], [1, 4], [8.5], [2.5, 6.5], [11.5], [4.5, 10.5], [0.5, 5.5]]; // each Hand keeps its own subdivision
const WHISTLE_ORDER = [0, 1, 4, 7, 5, 2, 6, 3]; // the lots of her tune, in the order they come home

export function bossKind(id) {
  const s = String(id || '').toLowerCase(); if (!s) return null;
  for (const [k, re] of [['glut', /glut|crash/], ['folded', /fold|strike|hands/], ['damp', /damp|rot/], ['calling', /call|credit/], ['opposite', /oppos|rival/], ['buyer', /buy|takeover/], ['audit', /audit|moon/]]) if (re.test(s)) return k;
  return 'audit';
}

export function createScore(desk, seed = 1) {
  const r = rng(seed), P = {}; let st = { phase: 'title', wealth: 0, stallTier: 0, crowd: 1, hands: 0, act: 1, boss: null, bossPhase: 0, tension: 0, tide: 0, whistle: 0 };
  let rich = 0, key = '', nextBar = -1, sec = null, bar = 0, formAt = 0, cycle = 0, barNo = 0, tunes = 0, padV = null, chV = null, arpV = null, ctrV = null, padEnd = null, lastX = 0, started = false, lostAt = -1, wonAt = -1, forced = null;
  const chords = []; // what is sounding when: the pour listens to this
  const actOf = () => (mode() === 'won' ? ACTS[4] : mode() === 'title' ? ACTS[0] : ACTS[clamp(st.act | 0, 1, 3)]);
  function mode() { const p = String(st.phase); if (p === 'title' || p === 'tea' || p === 'dawn' || p === 'menu') return 'title'; if (p === 'coin') return 'coin'; if (p === 'won' || p === 'lost') return p; if (p === 'over') return wonAt > lostAt ? 'won' : 'lost'; if (p === 'draft' || p === 'tollResult') return 'draft'; if (p === 'lane' || p === 'stop') return 'lane'; return st.boss ? 'boss' : 'trade'; }

  /* ---- who is on the stage ---- */
  function stage() {
    const m = mode(), x = rich, b = m === 'boss' ? bossKind(st.boss) : null, bp = st.bossPhase | 0, k = sec ? sec.kind : 'vamp', thin = k === 'thin' || k === 'breath';
    const on = (a, z) => smooth(x, a, z);
    const crowd = clamp(Math.log2(1 + (st.crowd || 0)) / 8, 0, 1);
    Object.assign(P, { drone: lerp(0.95, 0.5, on(3, 9)) * (k === 'C' ? 0.25 : 1), gut: on(0.4, 2.6) * lerp(1, 0.72, on(9, 14)), bass: on(2.5, 3.7), drum: on(3.1, 5) * (thin ? 0.35 : 1), boom: on(11, 14) * (thin ? 0 : 1), foot: crowd * on(0.5, 2) * 0.9, snap: st.hands ? 1 : 0,
      strings: on(4.6, 7), bowed: on(3.8, 5), box: on(2.2, 3), choir: on(9.5, 12.2), conch: on(13, 16), whistle: st.whistle > 0 ? 1 : 0, rival: 0, glass: on(1, 2) });
    const set = o => { for (const q in o) P[q] = (P[q] ?? 0) * o[q]; }, put = o => Object.assign(P, o);
    if (m === 'coin') put({ drone: 0, gut: 0, bass: 0, drum: 0, boom: 0, foot: 0, snap: 0, strings: 0, bowed: 0, box: 0, choir: 0, conch: 0, whistle: 0 });
    if (m === 'title') put({ drone: 0.5, gut: 0.85, bass: 0, drum: 0, boom: 0, foot: 0, snap: 0, strings: st.whistle > 2 ? 0.35 : 0, bowed: 0.5, box: 0.4, choir: st.whistle > 6 ? 0.3 : 0, conch: 0 });
    if (m === 'draft') set({ drum: 0, boom: 0, foot: 0.12, snap: 0, bass: 0.6, gut: 0.75, conch: 0, choir: 0.5, strings: 0.8 });
    if (m === 'lane') set({ drum: 0.3, boom: 0, foot: 0, snap: 0, conch: 0, choir: 0.35, strings: 0.65 });
    if (m === 'lost') put({ drone: 0, gut: 0.5, bass: 0, drum: 0, boom: 0, foot: 0, snap: 0, strings: 0, bowed: 0, box: 0, choir: 0, conch: 0, glass: 0 });
    if (m === 'won') put({ drone: 0.5, gut: 0.8, bass: 0.9, drum: 0.7, boom: 0.6, foot: 0, snap: 0, strings: 0.8, bowed: 0.9, box: 0.9, choir: 0.75, conch: 0.6, whistle: 1 });
    if (b) { // a boss is heard first as an absence
      put({ drum: Math.max(P.drum, 0.8), bass: Math.max(P.bass, 0.85), boom: Math.max(P.boom, 0.45), strings: Math.max(P.strings, 0.55), bowed: 0.8, drone: 0.4, gut: Math.max(P.gut, 0.8) });
      if (b === 'glut') put({ gut: 0, box: 0.62, bowed: 0.35 });
      if (b === 'folded') put({ snap: st.hands ? (st.bossShare === undefined ? clamp(bp - 1, 0, 1) : 1 - st.bossShare) : 0, drum: 0, gut: 0.35, choir: Math.max(P.choir, 0.6), bowed: 0.8, foot: 0.8 });
      if (b === 'damp') put({ strings: 0, choir: 0, drone: 0.25, gut: 0.6, glass: 1, bowed: 0.85, drum: 0.35 });
      if (b === 'calling') put({ drone: 0, bass: 0.55, bowed: 0.3, box: 0, foot: 0.7 });
      if (b === 'opposite') put({ bowed: 0, box: 0.25, rival: 1, gut: 1, conch: 0, choir: P.choir * 0.6 });
      if (b === 'buyer') { const gone = clamp(st.bossSold ?? bp, 0, 6); put({ conch: 1, choir: Math.max(0.7, P.choir) }); ['snap', 'box', 'bowed', 'gut', 'drum', 'strings'].slice(0, gone).forEach(q => { P[q] = 0; }); }
      if (b === 'audit') put({ choir: 0.5, gut: 0.3, box: 0.6, conch: 0.8, glass: 1, foot: 0 });
    }
    for (const q in P) desk.player(q, clamp(P[q], 0, 1.2), P[q] > desk.bus[q].v ? 0.8 : 0.55);
  }
  function weather() { // wind, sea, surf and people
    const a = desk.air; if (desk.openHall) desk.openHall(); if (!a.on) { desk.startAir(); if (!a.on) return; } if (!a.people) { const m = desk.buffer('murmur'); if (m) desk.startMurmur(m); }
    const m = mode(), t = desk.ctx.currentTime, x = rich, tide = clamp(st.tide || 0, 0, 1), ten = st.tension || 0, slow = Math.sin(t * 0.37) * 0.5 + 0.5, gust = Math.sin(t * 0.23 + 1.3 * Math.sin(t * 0.11)) * 0.5 + 0.5, big = smooth(x, 18, 22), drowned = m === 'lost' ? 1 : 0, bare = m === 'coin' || m === 'title' ? 1 : 0;
    const to = (n, v, tau = 0.8) => n.setTargetAtTime(v, t, tau);
    to(a.wind.g.gain, (0.035 + 0.075 * gust) * (bare ? 1.35 : lerp(1, 0.55, smooth(x, 3, 10)))); to(a.wind.fl.frequency, 380 + 420 * gust);
    to(a.sea.g.gain, 0.12 + 0.1 * slow + 0.3 * tide + 0.16 * ten + 0.24 * big + 0.32 * drowned, drowned ? 2 : 0.8); to(a.surf.g.gain, (0.012 + 0.03 * slow * slow) * (1 + 2.2 * tide + bare) + 0.1 * drowned);
    if (a.people) to(a.people.g.gain, m === 'trade' || m === 'boss' ? 0.17 * Math.pow(clamp(Math.log2(1 + (st.crowd || 0)) / 8, 0, 1), 1.3) * (st.boss && bossKind(st.boss) === 'calling' ? 1.7 : 1) : 0);
  }

  /* ---- what is played next ---- */
  function begin(kind, A, part) {
    tunes += kind === 'A' || kind === 'B' ? 1 : 0;
    const pick = a => a[Math.min(a.length - 1, r() < 0.4 && cycle + barNo > 24 ? 1 : 0)], ch = kind === 'A' || kind === 'B' || kind === 'C' ? pick(A[kind]) : A.V[r() < 0.5 ? 0 : A.V.length - 1];
    const x = rich, leads = x < 3 ? ['gut'] : x < 4.4 ? ['gut', 'box'] : x < 7.5 ? ['gut', 'bowed', 'box'] : x < 11.5 ? ['bowed', 'gut', 'strings', 'box'] : ['strings', 'bowed', 'choir', 'conch'];
    let lead = leads[(formAt + cycle) % leads.length]; if (sec && lead === sec.lead && kind !== 'B') lead = leads[(formAt + cycle + 1) % leads.length];
    sec = { kind, ch, bars: BARS[kind] || 8, lead, part: part || (kind === 'A' || kind === 'B' ? kind : null), arp: Math.floor(r() * ARP.length), arp2: Math.floor(r() * ARP.length), drum: Math.min(3, Math.floor(smooth(x, 3, 9) * 2.2 + r() * 1.2)), walk: r() < 0.5, answer: r() < 0.6, dyn: { A: 1, B: 1.06, C: 0.94, vamp: 0.9, groove: 1, thin: 0.78, breath: 0.6 }[kind] || 1, sparse: Math.floor(r() * SPARSE.length),
      vary: tunes < 3 ? 0 : Math.floor(r() * 4) }; // 0 plain, 1 two players share the phrase, 2 decorated, 3 only half said
    sec.lead2 = leads[(leads.indexOf(lead) + 1) % leads.length];
    bar = 0; padV = padEnd = null;
  }
  function advance() {
    const m = mode(), A = actOf(), now = [m, st.boss ? bossKind(st.boss) : '', m === 'title' || m === 'won' ? 0 : st.act].join();
    if (now !== key) {
      const was = key.split(',')[0]; key = now; padV = padEnd = arpV = chV = ctrV = null;
      if (m === 'boss') { begin('A', A, 'K'); sec.boss = bossKind(st.boss); sec.bars = sec.boss === 'opposite' ? 16 : 8; bossChords(A); return; }
      if (m === 'won') { formAt = 0; begin('A', A); sec.lead = 'choir'; sec.tutti = true; return; }
      if (m === 'title') { formAt = 0; begin('thin', A); return; }
      if (m === 'trade') { if (was === 'draft' || was === 'lane' || was === 'boss') { const starts = [0, 8, 4, 13]; formAt = starts[Math.floor(r() * starts.length)]; if (formAt === 0) cycle++; } begin(FORM[formAt], A); return; }
      if (m === 'draft' || m === 'lane') { begin('thin', A); sec.quiet = true; return; }
      begin('thin', A); return;
    }
    if (sec && bar < sec.bars) return;
    if (m === 'boss') { const n = sec.pass || 0; begin(n % 3 === 2 ? 'C' : 'A', A, 'K'); sec.pass = n + 1; sec.boss = bossKind(st.boss); sec.bars = sec.boss === 'opposite' ? 16 : 8; bossChords(A); return; }
    if (m === 'title') { formAt++; begin(['thin', 'A', 'breath', 'B', 'thin', 'A', 'breath'][formAt % 7], A); return; }
    if (m === 'won') { formAt++; begin(['A', 'B', 'A', 'thin'][formAt % 4], A); sec.lead = ['choir', 'strings', 'bowed'][formAt % 3]; sec.tutti = formAt < 3; return; }
    if (m === 'draft' || m === 'lane') { formAt++; begin(formAt % 3 === 0 ? 'A' : 'thin', A); sec.quiet = true; return; }
    if (m === 'coin' || m === 'lost') { begin('thin', A); return; }
    formAt++; if (formAt >= FORM.length) { formAt = 0; cycle++; } begin(FORM[formAt], A);
  }
  function bossChords(A) {
    const b = sec.boss, g = GROUND[A.mode], c = BOSS_CH[A.mode]; sec.arp = 3; sec.drum = 3;
    sec.ch = b === 'opposite' ? [...g, ...g, ...g, ...g] : b === 'damp' || b === 'calling' ? c.creep : b === 'buyer' ? A.V[0] : b === 'audit' ? A.C[0] : c.march;
  }

  function write(t0) { // one bar
    const A = actOf(), m = mode(), x = rich, i = bar, c = sec.ch[i % sec.ch.length], cn = sec.ch[(i + 1) % sec.ch.length], T = A.tonic, ten = clamp(st.tension || 0, 0, 1);
    const bpm = sec.boss === 'opposite' ? 60 : sec.boss === 'buyer' ? 54 : A.bpm * (sec.boss ? 1.1 : 1) * (1 + 0.05 * ten) * (sec.quiet ? 0.93 : 1), sd = 60 / bpm / 3, len = sd * 6;
    chords.push({ t0, t1: t0 + len, c, T }); if (chords.length > 6) chords.shift();
    if (m === 'coin') return len;
    const H = (s, lay = 0) => t0 + s * sd + (r() - 0.5) * 0.011 + lay, V = v => v * sec.dyn * (0.9 + r() * 0.2), B = desk.bus, on = q => (P[q] || 0) > 0.03, last = i === sec.bars - 1, thin = sec.kind === 'thin' || sec.kind === 'breath' || m === 'title', b = sec.boss;
    const N = (inst, midi, s, vel, o = {}) => desk.note(inst, midi, H(s, o.lay || 0), V(vel), { ...o, to: B[o.bus || inst].in, dur: (o.dur || 1) * sd });
    const root = (() => { let q = T - 24 + c.r; while (q > 44) q -= 12; while (q < 33) q += 12; return q; })(), nextRoot = (() => { let q = T - 24 + cn.r; while (q > 44) q -= 12; while (q < 33) q += 12; return q; })();
    const rest = sec.kind === 'breath' && i % 2 === 1;

    // drone: tonic and fifth, one long breath to every four bars
    if (on('drone') && i % 4 === 0) { const d = (T % 12) + 48 - (T % 12 > 5 ? 12 : 0), n = Math.min(4, sec.bars - i) * 6; N('reed', d, 0, 0.5, { bus: 'drone', dur: n - 0.6, attack: 1.1, release: 0.5 }); N('reed', d + 7, 0.2, 0.26, { bus: 'drone', dur: n - 1, attack: 1.6, release: 0.5, cents: 3 }); }

    // plucked broken chords
    const gutLead = sec.lead === 'gut' && sec.part && !b;
    if (on('gut') && b !== 'glut' && !rest) {
      arpV = voiceLead(T, c, gutLead ? 48 : 52, gutLead ? 69 : 76, 5, arpV);
      const poor = x < 1.9, pat = poor || thin ? SPARSE[(sec.sparse + (i >> 1)) % SPARSE.length] : b === 'folded' ? [0, -1, -1, 2, -1, -1] : b === 'calling' ? [0, -1, 1, 0, -1, -1] : b === 'opposite' ? SPARSE[0] : ARP[i % 4 === 3 ? sec.arp2 : sec.arp];
      const gap = sec.kind === 'A' && i === 3 && sec.answer;
      for (let s = 0; s < 6; s++) { const k = pat[s]; if (k < 0 || (gap && s > 3)) continue; N('gut', arpV[k], s, (s === 0 ? 0.5 : s === 3 ? 0.4 : 0.28 + 0.05 * k) * (gutLead ? 0.62 : 1), { damp: b === 'calling' ? 0.09 : 1.1 }); }
      if (x > 8.5 && !thin && !b && !gutLead) for (const s of [1.5, 3.5, 4.5]) if (r() < 0.55) N('gut', arpV[3 + (r() < 0.5 ? 1 : 0)] + 12, s, 0.13);
      if (poor && i % 2 === 0) N('gut', arpV[0] - (arpV[0] > 57 ? 12 : 0), 0, 0.5);
    }

    // bass
    if (on('bass') && sec.kind !== 'breath') {
      const oct = root + 12 <= 50 ? 12 : 7;
      if (b === 'calling') { if (i % 2) for (const s of [0, 1, 2]) N('bass', root, s, 0.5 - s * 0.07, { damp: 0.16 }); }
      else if (b === 'glut' || b === 'opposite' || b === 'folded') { N('bass', root, 0, 0.75, { damp: sd * 2.4 }); if (b !== 'folded') { N('bass', root + 7, 2, 0.32, { damp: sd * 0.8 }); N('bass', root, 3, 0.55, { damp: sd * 1.6 }); N('bass', nextRoot + (r() < 0.5 ? -1 : 2), 5, 0.4, { damp: sd * 0.9 }); } }
      else { N('bass', root, 0, thin ? 0.5 : 0.72, { damp: thin || x < 4 ? sd * 5 : sd * 2.7 }); if (!thin && x > 3.6) { N('bass', root + (sec.walk && i % 2 ? oct : 7), 3, 0.42, { damp: sd * 1.7 }); if (r() < 0.4 && x > 4.5) N('bass', nextRoot + (nextRoot > root ? -2 : 2), 5, 0.36, { damp: sd * 0.8 }); } }
      if (x > 20 && i % 2 === 0 && !thin) N('bass', Math.max(28, root - 12), 0, 0.5, { damp: sd * 8 }); // beyond a Winter the floor drops away
    }

    // drums
    const D = (v, s, vel, o = {}) => desk.hit(v, H(s), V(vel), { kind: 'music', to: B.drum.in, rate: 0.98 + r() * 0.04, ...o });
    if (on('drum')) {
      if (b === 'calling') { if (i % 2 === 0) for (const [s, v] of [[0, 0.9], [1, 0.75], [2, 1]]) D('dum', s, v, { rate: 1.25 }); else if (i === 7) D('dum', 4, 0.6, { rate: 1.25 }); }
      else if (b === 'buyer') { if (i % 2 === 0) D('dum', 0, 0.6); }
      else if (thin) { if (i % 2 === 0 && i) D('dum', 0, 0.45); if (r() < 0.5) D('brush', 3, 0.25); }
      else { const half = (i % 2) * 6; for (const [v, s, vel] of DRUMS[sec.drum]) if (s >= half && s < half + 6 && !(last && s % 6 > 2)) D(v, s - half, vel * (v === 'dum' ? 1 : 0.8));
        if (last) for (let k = 0; k < 6; k++) if (k !== 1) D(k % 3 === 2 ? 'dum' : 'tek', 3 + k * 0.5, 0.26 + k * 0.07); }
      if (ten > 0.45) for (const s of [0, 0.55]) D('dum', s + 3, (ten - 0.4) * 0.8, { rate: 0.72 }); // a second heart when the clock is short
    }
    if (on('boom') && (i % 2 === 0 || last)) { D('boom', 0, 0.8, { to: B.boom.in }); if (x > 15 && !thin) D('boom', 4, 0.4, { to: B.boom.in }); if (last && x > 13) D('boom', 3, 0.5, { to: B.boom.in }); }
    if (b === 'folded') { D('boom', 0, 0.5, { to: B.foot.in }); D('boom', 3, 0.38, { to: B.foot.in, rate: 1.12 }); for (const s of [0, 3]) for (let k = 0; k < 3; k++) desk.hit('step', H(s) + r() * 0.03, V(0.7), { kind: 'music', to: B.foot.in, v: k, pan: r() * 1.4 - 0.7 }); }
    else if (on('foot') && m !== 'title') { const n = clamp(Math.log2(1 + (st.crowd || 0)), 0, 8.5); for (const [s, at, v] of [[0, 1.2, 0.7], [3, 1.8, 0.55], [2, 3, 0.35], [5, 3.6, 0.4], [1, 5, 0.25], [4, 5, 0.25], [2.5, 6.3, 0.2], [5.5, 6.3, 0.25]]) if (n > at && r() < 0.93) desk.hit('step', H(s, 0.004), V(v), { kind: 'music', to: B.foot.in, v: Math.floor(r() * 3), rate: 0.85 + r() * 0.35, pan: r() * 1.5 - 0.75 }); }
    if (on('snap')) { const h = Math.min(10, st.hands | 0), g = 0.62 / Math.sqrt(Math.max(1, h * 0.8)), half = (i % 2) * 6; for (let k = 0; k < h; k++) for (const s of FINGERS[k]) if (s >= half && s < half + 6 && !(thin && k > 1)) desk.hit('snap', H(s - half, 0.003), V(g), { kind: 'music', to: B.snap.in, v: k, rate: 0.86 + 0.045 * k, pan: ((k * 0.37) % 1) * 1.6 - 0.8 }); }

    // sustained chords: held across a bar line when the harmony holds
    const hold = (q, lo, hi, n, prev, vel, o) => { const v = voiceLead(T, c, lo, hi, n, prev); let run = 1; while (i + run < sec.bars && run < 2 && sec.ch[(i + run) % sec.ch.length] === c) run++; v.forEach((p, k) => N(q, p, 0, vel * (k === v.length - 1 ? 0.85 : 1), { dur: 6 * run - 0.5, attack: 0.38, release: 0.32, lay: k * 0.012, ...o })); return v; };
    const same = i > 0 && i % 2 === 1 && sec.ch[(i - 1) % sec.ch.length] === c;
    if (on('strings') && !same && !rest) padV = hold('strings', 55, 74, 3, padV, thin ? 0.24 : 0.32, {});
    if (on('strings') && ten > 0.55 && !thin && padV) for (let s = 0; s < 6; s += 0.5) N('strings', padV[padV.length - 1] + 12, s, 0.05 + 0.07 * (ten - 0.5), { dur: 0.3, attack: 0.03, release: 0.05 });
    if (on('choir') && !(sec.lead === 'choir' && sec.part) && !rest && !same) chV = hold(b === 'folded' ? 'mmm' : x > 12.5 || sec.tutti ? 'aah' : 'ooh', b === 'folded' ? 45 : 50, b === 'folded' ? 62 : 69, x > 12.5 ? 4 : 3, chV, b === 'folded' ? 0.4 : 0.26, { bus: 'choir', attack: 0.6, release: 0.45 });
    if (on('conch') && !rest) {
      if (b === 'buyer' || b === 'audit') { const v = voiceLead(T, c, 45, 60, 2, null); v.forEach((p, k) => N('conch', p, 0, 0.42, { dur: 5.6, attack: 0.5, release: 0.5, lay: k * 0.03 })); }
      else if (i % 4 === 0 && !thin) { const p = root + 12; N('conch', p, 0, 0.3, { dur: 10, attack: 0.45, release: 0.5 }); N('conch', p + 7, 0, 0.15, { dur: 10, attack: 0.8, release: 0.5 }); }
      else if (i % 4 === 3 && !thin && x > 15) N('conch', root + 24 > 62 ? root + 12 : root + 24, 3, 0.2, { dur: 2.8, attack: 0.12, release: 0.3 });
    }

    // the tune
    const line = (part, at) => { // the theme, told a little differently once it is known
      const ln = melodyBar(part, at); if (!sec.vary || b || part !== sec.part || m === 'won') return ln; if (sec.vary === 3 && (at % 8 === 1 || at % 8 === 5 || at % 8 === 6)) return [];
      if (sec.vary !== 2) return ln; const o = []; ln.forEach(([d, l], k) => { if (d && l === 3 && (at + k) % 2 === 0) { const n = d === -1 ? 1 : d + 1; o.push([d, 1], [n === 0 ? 1 : n, 1], [d, 1]); } else o.push([d, l]); }); return o; };
    const sing = (inst, oct, vel, part, at, o = {}) => { let s = 0; for (const [d, l] of line(part, at)) { if (d) { const p = T + oct + deg(A.mode, d) + (o.up || 0), struck = inst === 'gut' || inst === 'box' || inst === 'glass'; if (inst === 'gut' && l >= 3 && r() < 0.16) N('gut', p + (deg(A.mode, d > 0 ? d + 1 : -1) - deg(A.mode, d > 0 ? d : -2)), s - 0.22, vel * 0.4, { ...o, damp: 0.08 }); N(inst, p, s, vel * (s === 0 ? 1 : 0.86) * (l >= 3 ? 1 : 0.92), { attack: inst === 'choir' || inst === 'aah' || inst === 'strings' ? 0.13 : 0.075, release: 0.13, slide: !struck && s > 0 && r() < 0.2 ? -0.8 : 0, lay: 0.008, prio: 1, ...o, dur: l * 0.96 }); } s += l; } };
    const hi = T === 67 ? 0 : 12;
    if (sec.part && !b && !(x < 1.9 && m === 'trade')) {
      const q = sec.vary === 1 && i % 8 > 3 && m === 'trade' ? sec.lead2 : sec.lead, lv = sec.quiet || m === 'title' ? 0.75 : 1;
      if (q === 'gut' || m === 'title') { if (on('gut')) sing('gut', hi, 0.66 * lv, sec.part, i); if (x > 4 && sec.answer && on('box') && i % 4 === 3) sing('box', hi + 12, 0.24, sec.part, i - 1); }
      else if (q === 'box') { if (on('box')) sing('box', hi + 12, 0.6 * lv, sec.part, i); if (on('gut')) sing('gut', hi, 0.26, sec.part, i); }
      else if (q === 'bowed') { if (on('bowed')) sing('bowed', cycle % 2 ? 0 : hi, 0.62 * lv, sec.part, i); if (x > 9 && on('box')) sing('box', hi + 12, 0.2, sec.part, i); }
      else if (q === 'strings') { if (on('strings')) { sing('strings', hi, 0.46 * lv, sec.part, i); sing('strings', hi - 12, 0.32 * lv, sec.part, i); } if (on('box')) sing('box', hi + 12, 0.26, sec.part, i); }
      else if (q === 'choir') { if (on('choir')) { sing('aah', T === 76 ? -12 : 0, 0.5, sec.part, i, { bus: 'choir' }); sing('aah', hi, 0.36, sec.part, i, { bus: 'choir' }); } if (on('strings')) sing('strings', hi, 0.3, sec.part, i); if (on('gut')) sing('gut', hi, 0.3, sec.part, i); }
      else if (q === 'conch') { if (on('conch')) sing('conch', -12 + (T === 67 ? 0 : 0), 0.6, sec.part, i); if (on('strings')) sing('strings', hi, 0.3, sec.part, i); if (on('box')) sing('box', hi + 12, 0.24, sec.part, i); }
      // a second voice under the tune: one slow note a bar, by the shortest step
      if (x > 6.4 && on('bowed') && q !== 'bowed' && i % 4 !== 3 && !thin) { ctrV = voiceLead(T, c, 57, 69, 1, ctrV); N('bowed', ctrV[0], i % 2 ? 0 : 1, 0.26, { dur: i % 2 ? 4.5 : 4, attack: 0.25, release: 0.25 }); }
    }
    if (sec.kind === 'C' && !b && x > 2.6) { // the opening leap, carried up through borrowed chords
      const q = x > 7.5 ? 'strings' : x > 4.4 ? 'bowed' : 'gut', base = (() => { let p = T + c.r; while (p > 74) p -= 12; while (p < 62) p += 12; return p; })();
      const third = c.q === 'm' ? 3 : c.q === 's' ? 5 : 4; if (on(q)) { if (i % 2 === 0) { N(q, base - 5, 0, 0.42, { dur: 2.9, attack: 0.08, release: 0.14 }); N(q, base, 3, 0.45, { dur: 1.9, attack: 0.08, release: 0.14 }); N(q, base + 2, 5, 0.42, { dur: 0.95, attack: 0.06, release: 0.12 }); } else { N(q, base + third, 0, 0.5, { dur: 5, attack: 0.09, release: 0.25 }); if (on('box') && x > 3) N('box', base + third + 12, 3, 0.3), N('box', base + 19, 4, 0.22); } }
    }
    if (sec.kind === 'groove' && on('box') && !b && i % 2) for (const [s, k] of [[1, 2], [2, 3], [4, 4]]) N('box', (arpV ? arpV[k] : 74) + 12, s, 0.22);
    if (thin && m === 'trade' && x > 2 && on('glass') && i % 4 === 2) { const v = voiceLead(T, c, 74, 88, 2, null); N('glass', v[0], 1, 0.22, { dur: 2 }); N('glass', v[1], 3, 0.16, { dur: 2 }); }
    // her whistle: only the bars you have bought back
    if (st.whistle > 0 && (m === 'title' || m === 'won' || (m !== 'boss' && (sec.kind === 'thin') && sec.answer))) { const k = i % 8; if (WHISTLE_ORDER.indexOf(k) < st.whistle && !(m === 'title' && sec.part)) sing('whistle', hi + (T === 67 ? 12 : 0), 0.5, 'A', k, { attack: 0.05, release: 0.09, lay: 0.02 }); }
    if (b) bossBar(b, { A, T, c, i, N, D, H, V, r, on, sing, sd, hi, x, root, sec });
    return len;
  }

  function bossBar(b, { A, T, c, i, N, H, V, sing, sd, hi, root }) {
    if (b === 'glut') { // too much of a good thing: the same bright scale again, each time worth less
      for (let k = 0; k < 6; k++) for (const w of [0, 0.5]) { const d = 7 - ((k * 2 + w * 2 + i * 3) % 12); N('box', T + (T > 70 ? 0 : 12) + deg(A.mode, d > 0 ? d : d - 1), k + w, (0.34 - 0.02 * k) * (1 - 0.05 * (i % 8)), { cents: -4 * k - 3 * (i % 8) }); }
      if (i % 4 < 2) N('conch', root + 12, 0, 0.3, { bus: 'strings', dur: 5.5, attack: 0.3, release: 0.3 });
    } else if (b === 'folded') { if (i % 4 === 0 || i % 4 === 2) N('bowed', root + 12, 0, 0.5, { dur: 5, attack: 0.15, release: 0.3 }); if (i % 4 === 3) sing('bowed', 0, 0.42, 'A', 6); }
    else if (b === 'damp') { // nothing holds its pitch
      const v = voiceLead(T, c, 57, 72, 2, null); N('bowed', v[1], 0, 0.4, { dur: 4.6, attack: 0.4, release: 0.7, slide: 1 }); if (i % 2) N('bowed', v[0], 3, 0.32, { dur: 3, attack: 0.3, release: 0.7, slide: -1 });
      for (let k = 0; k < 3; k++) if (r() < 0.7) N('glass', voiceLead(T, c, 76, 95, 4, null)[Math.floor(r() * 4)], Math.floor(r() * 12) / 2, 0.16 + r() * 0.2, { slide: 1.5, dur: 1 });
    } else if (b === 'calling') { if (i % 4 === 3) { const v = voiceLead(T, c, 69, 81, 3, null); v.forEach((p, k) => N('strings', p, 3, 0.3, { dur: 0.7, attack: 0.02, release: 0.06, lay: k * 0.01 })); } if (i % 4 === 1) sing('gut', hi, 0.45, 'A', 1, { damp: 0.14 }); }
    else if (b === 'opposite') { // you, then you again eight seconds late, across the sand
      const k = (sec.pass || 0) % 2 ? i + 4 : i; sing('gut', hi, 0.72, 'K', k % 16); if ((sec.pass || 0) > 0 || i >= 4) sing('reed', hi, 0.5, 'K', (k + 12) % 16, { bus: 'rival', attack: 0.03, release: 0.05, lay: 0 });
    } else if (b === 'buyer') { if (i % 2 === 0) { const v = [1, 3, 2, 1][(i >> 1) % 4]; N('aah', T - 12 + deg(A.mode, v) + (T > 65 ? 0 : 12), 0, 0.4, { bus: 'choir', dur: 11, attack: 0.9, release: 0.6 }); } if (i % 4 === 3) sing('gut', hi, 0.4, 'A', i === 3 ? 0 : 4); }
    else if (b === 'audit') { if (i % 2 === 0) N('glass', T + 12 + c.r % 12, 0, 0.5, { dur: 4 }); let s = 0; for (const [d, l] of melodyBar('A', i)) { if (d) N('box', T + 12 - deg(A.mode, d) + (T > 65 ? 0 : 12), s, 0.4, {}); s += l; } } // the theme, turned upside down
  }

  return {
    get tonic() { return actOf().tonic; }, get mode() { return actOf().mode; }, get rich() { return rich; }, get section() { return sec && `${mode()}:${sec.boss || sec.kind}:${sec.lead}`; },
    set(s, dt) {
      Object.assign(st, s); const w = Math.max(0, +st.wealth || 0), floor = TIER_WORTH[clamp(st.stallTier | 0, 0, 10)], want = Math.max(w, floor, 0);
      const resetRun = (st.phase === 'coin'); if (resetRun) { rich = 0; lostAt = wonAt = -1; }
      rich += (want - rich) * (want > rich ? 1 - Math.exp(-dt / 1.6) : 1 - Math.exp(-dt / 45)); // gain is heard at once, a toll is forgiven slowly
      stage(); weather(); desk.trim(lerp(1, 0.74, smooth(rich, 7, 17))); const m = mode(); const f = m === 'draft' ? 3600 : m === 'lane' ? 5200 : m === 'lost' ? 420 : 15000; if (f !== lastX) { lastX = f; desk.shadeTo(f, m === 'lost' ? 1.4 : 0.6); }
    },
    ended(won, t) { if (won) wonAt = t; else lostAt = t; },
    pump(ahead = 0.22) {
      const t = desk.ctx.currentTime; if (nextBar < 0) nextBar = t + 0.08; if (nextBar < t - 0.05) nextBar = t + 0.03; // woke late: carry on from here, never catch up in a rush
      let guard = 0; while (nextBar < t + ahead && guard++ < 3) { advance(); stage(); nextBar += write(nextBar); bar++; barNo++; }
    },
    /** Cut the wait: start the next bar now (a boss walks in, the coin is spent). */
    now() { const t = desk.ctx.currentTime; if (nextBar > t + 0.25) nextBar = t + 0.06; },
    chord(t = desk.ctx.currentTime) { for (const c of chords) if (t >= c.t0 && t < c.t1) return c; const A = actOf(); return chords[chords.length - 1] || { c: A.A[0][0], T: A.tonic }; },
  };
}
