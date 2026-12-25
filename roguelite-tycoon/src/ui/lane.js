// The Lantern Lane: a rope of lanterns over the bare seabed to the wall of water. Two rows can be read, the rest are only colours.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, NUM, LAB, TAU, PI, sin, cos, min, max, abs, floor, clamp, lerp, rng, spl, cut, wedge, key, halftone, txt, measure, wrap, fit } from '../art/ink.js';
import { kit, region, press, hover, focused, ease, setEase, bump, pulse } from './kit.js';
import { inks, sheet, nail, rays, rule, cached, board, woodLines, woodType, woodH, para, pearl } from './props.js';
import { drawWave } from './shore.js';
import { lantern, sign } from './signs.js';

const WHO = { brack: 'Brack', lees: 'Grandmother Lees', pimodd: 'Pim and Odd', crake: 'Crake', tam: 'Tam', oriel: 'Oriel', hare: 'The Hare' };
const LIGHT = { amber: 'An amber light', red: 'A red light', green: 'A striped light', violet: 'A torn light, red and black', brown: 'A brass light', teal: 'A light in red bars', white: 'A white light', silver: 'A chequered light', blue: 'A dark light with waves in it', black: 'A black light, with eyes', gold: 'A gold light', lamp: 'A lamp. Yours, by the look of it' };
const BOSS_LEG = [3, 7, 11], LATER = { 7: { id: 'opposite', name: 'The Stall Opposite', tell: 'There is a light across the sand, exactly the shape of yours.' }, 11: { id: 'buyer', name: 'The Buyer', tell: 'The clouds have cuffs.' } };
const GO = .5;

const S = { sel: null, touched: false, go: -1, t0: 0, key: '' };

// Where everything stands. d = how many rows ahead of you; k = size.
function plan(L, v) {
  const { W, H, land } = L, ln = v.lane, r0 = ln.row, end = BOSS_LEG.find(b => b > v.leg.i) ?? 11, last = end - 1, near = [], far = [];
  const tall = land ? 0 : clamp((H - 667) / 177, 0, 1.2), note = land ? { x: 40, y: H - 214, w: 960, h: 176 } : { x: 10, y: H - L.bot - (H < 720 ? 206 : 222), w: W - 20, h: H < 720 ? 196 : 212 };
  const hz = land ? 330 : L.top + lerp(168, 196, tall);
  for (let r = r0; r < ln.rows.length; r++) {
    const d = r - r0, row = ln.rows[r], mid = row.reduce((a, n) => a + n.col, 0) / row.length;
    if (r > last || d > (tall > .55 || land ? land ? 3 : 2 : 3)) { row.forEach((n, i) => far.push({ n, d, r, i, m: row.length })); continue }
    for (const n of row) {
      const q = n.col - mid, j = rng(r * 31 + n.col * 7 + 3)() - .5;
      if (land) { const k = [1.42, .86, .54, .37][d], X = [mid === 1 && row.length > 2 ? 306 : 252, 640, 838, 946][d], base = [H - 236, 566, 452, 396][d]; near.push({ n, d, k, x: X + q * [186, 124, 76, 46][d], foot: base + q * [22, 30, 18, 10][d] + j * 10 * k, len: (40 + abs(q) * 8 + j * 16) * k }) }
      else { const k = [.9, .52, .33, .23][d], base = [note.y - 16, note.y - lerp(152, 178, tall), hz + (tall > .55 ? 110 : 58), hz + 26][d]; near.push({ n, d, k, x: W / 2 + q * [122, 96, 72, 52][d] + j * 12 * k, foot: base + q * q * -6 * k + j * 14 * k, len: (24 + j * 18) * k }) }
    }
  }
  for (const p of near) { p.top = p.foot - p.len - 154 * p.k; p.id = p.n.id }
  return { note, hz, near, far, end, boss: v.forecast || LATER[end] || { id: '?', name: 'Something', tell: 'It is the size of the horizon.' }, left: end - r0 };
}

function ground(c, L, act, G) {
  const { W, H, land } = L, I = inks(act), m = land ? 1.7 : 1;
  c.fillStyle = I.paper; c.fillRect(0, 0, W, H); const mx = land ? 520 : W * .3, my = G.hz;
  rays(c, mx, my, 0, land ? 34 : 26, 2000, I.light, .5); halftone(c, null, [0, 0, W, G.hz], land ? 13 : 7.6 * I.dot, .42, I.shade, (x, y) => clamp((y - G.hz * .1) / G.hz) * .75);
  // the sea, stood on end
  c.save(); if (land) { c.translate(1130, 344); c.scale(1.28, 1.28) } else { c.translate(W * .5, G.hz - 92); c.scale(.74, .74) } drawWave(c, { ink: I.ink, bone: I.neg, kw: 4, lines: land ? .8 : .9 }); c.restore();
  // sand, and the ribs the water left
  const r = rng(8), y = G.hz, wx = land ? 1010 : W + 30;
  const sand = land ? spl(`-20,${y + 6}! 260,${y - 4} 620,${y + 5} 880,${y + 1} 1010,${y + 34} 1062,${y + 150} 1040,${y + 320} 1090,${H + 20}! -20,${H + 20}!`) : spl(`-20,${y}! ${W * .3},${y - 5} ${W * .7},${y + 4} ${W + 20},${y - 3}! ${W + 20},${H + 20}! -20,${H + 20}!`);
  key(c, sand, I.light, 2.4 * m, I.ink); c.save(); c.clip(sand); c.fillStyle = I.paper; const lo = new Path2D(), hi = new Path2D();
  for (let i = 0; i < 74; i++) { const q = r(), Y = y + 6 + q * q * (H - y), z = .25 + q * 1.5, X = r() * wx, l = (40 + r() * 110) * z * m; wedge(i % 3 ? lo : hi, X - l, Y, X, Y - (4 + r() * 7) * z * m, X + l, Y + (r() - .5) * 5, (1.4 + r() * 3) * z * m, .3 + r() * .4) }
  c.fillStyle = I.shade; c.fill(lo); c.fillStyle = I.shade2; c.fill(hi);
  halftone(c, null, [0, y, wx, H], (land ? 13 : 7.4) * I.dot, .42, I.shade, (x, Y) => clamp((Y - y) / (H - y) - .35) * .8);
  // what was lying about down here
  const bones = (x, Y, k, f) => { c.save(); c.translate(x, Y); c.scale(k * f, k); key(c, spl('-60,4! -30,-8 10,-10 40,-2 62,6! 30,12 -20,12'), I.ink, 2, I.light); c.strokeStyle = I.ink; c.lineWidth = 4.4; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(-36 + i * 17, -2); c.quadraticCurveTo(-46 + i * 17, -34 + abs(i - 2) * 5, -24 + i * 17, -44 + abs(i - 2) * 8); c.stroke() } c.restore() };
  if (land) { bones(392, 400, .5, 1); bones(66, 520, .8, -1) } else bones(W - 44, y + 92, .4, -1);
  // foam along the foot of the wall
  if (!land) { c.restore(); c.save() } c.restore();
}

// one crook, stuck in the sand, with a hook for a lantern at (0,0)
function crook(c, I, len, seed) { const j = (rng(seed)() - .5) * 8, f = 154 + len; c.fillStyle = I.shade2; c.fill(spl(`52,${f + 3}! 96,${f - 4} 150,${f + 2}! 96,${f + 9}`)); key(c, spl(`-3,3! -4,-13 8,-26 28,-27 47,-20 57,-2 ${59 + j},60 ${57 - j},140 60,${f + 4}! 50,${f + 4}! ${48 - j},140 ${50 + j},60 48,3 41,-11 27,-17 12,-16 5,-9 4,3!`), I.ink, 2.4, I.light); c.fillStyle = I.ink; c.fill(spl(`34,${f + 7}! 44,${f - 3} 56,${f - 6} 68,${f - 2} 78,${f + 6}! 56,${f + 9}`)) }

const lantK = (n, out) => ['ln', n.clear ? n.kind : '', n.clear && n.weather ? n.weather.id : '', n.colour, out ? 1 : 0].join('|');

const screen = {
  enter(app) { S.sel = null; S.touched = false; S.go = -1; S.t0 = kit.t; S.key = '' },
  leave() { S.go = -1 },
  pick(app, id, byKey) { if (S.go >= 0) return; const ch = app.v.lane.choices; if (S.sel === id && S.touched && ch.includes(id)) return screen.walk(app); S.sel = id; S.touched = true; bump('ln' + id); app.sfx && app.sfx('tick') },
  walk(app) { if (S.go >= 0 || !app.v.lane.choices.includes(S.sel)) return; S.go = 0; bump('ln' + S.sel) },
  draw(app, c, L, t, dt) {
    const v = app.v, ln = v.lane; if (!ln) return; const land = L.land, act = v.act || 1, I = inks(act), G = plan(L, v), kk = act + '|' + ln.row;
    if (S.key !== kk) { S.key = kk; S.sel = ln.choices[floor((ln.choices.length - 1) / 2)]; S.touched = false; S.t0 = t }
    if (S.go >= 0) { S.go += dt; if (S.go > GO) { S.go = -1; const r = app.act({ type: 'chooseStop', node: S.sel }); if (r && !r.ok && app.toast) app.toast(r.why); } }
    const a = t - S.t0;
    cached(c, 'lane' + act + '|' + G.end + '|' + G.hz, L.W, L.H, 0, 0, c => ground(c, L, act, G));
    this.garland(c, L, G, I, t, act); this.purse(c, L, G, v, I, act); this.wall(c, L, v, G, I, t, act);
    region('lanebg', 0, 0, L.W, L.H, { block: true });
    // the rope, lantern to lantern
    const at = new Map(G.near.map(p => [p.id, p])), sway = p => kit.calm ? 0 : sin(t * 1.5 + p.x * .05 + p.d) * .035 + sin(t * 3.7 + p.x) * .008;
    const rope = (x0, y0, x1, y1, w, col, sag) => { c.lineWidth = w; c.strokeStyle = col; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2, max(y0, y1) + sag + (kit.calm ? 0 : sin(t * 1.3 + x0) * sag * .12), x1, y1); c.stroke() };
    const hx = p => p.x + 56 * p.k, hy = p => p.top + 10 * p.k; c.lineCap = 'round';
    for (const red of [0, 1]) for (const p of G.near) for (const q of p.n.to) { const e = at.get(q); if (!e) continue; const on = p.id === S.sel; if (on !== !!red) continue; const dead = p.d === 0 && !ln.choices.includes(p.id); if (dead) continue; rope(hx(p), hy(p), hx(e), hy(e), (on ? 4.2 : 2) * (land ? 1.5 : 1) * lerp(p.k, 1, .3), on ? RED : I.ink, land ? 26 * p.k : 20 * p.k) }
    { const e = land ? [-20, L.H - 420] : [L.W * .5, L.H + 10]; if (land) for (const p of G.near) if (p.d === 0 && ln.choices.includes(p.id)) rope(e[0], e[1], hx(p), hy(p), p.id === S.sel ? 6 : 3, p.id === S.sel ? RED : I.ink, 30) }
    { const p = at.get(S.sel); if (p) { const u = ease('halo' + p.id, 1, 9), k = p.k * (1 + pulse('hl', 5) * .1); c.save(); c.translate(p.x, p.top + 90 * k); c.rotate(kit.calm ? 0 : t * .1); c.scale(k * u, k * u); cached(c, 'halo' + act, 300, 300, 0, 0, c => { const p = new Path2D(); for (let i = 0; i < 30; i++) { const a = i / 30 * TAU, l = i % 3 ? i % 3 === 1 ? 104 : 116 : 142; wedge(p, cos(a) * 66, sin(a) * 66, cos(a) * 84, sin(a) * 84, cos(a) * l, sin(a) * l, 9, .25) } key(c, p, GOLD[3], 1.6, I.ink) }, -150, -150); c.restore() } }
    // far to near
    for (const p of [...G.near].sort((x, y) => y.d - x.d || x.foot - y.foot)) {
      const ok = p.d === 0 && ln.choices.includes(p.id), out = p.d === 0 && !ok, sel = p.id === S.sel, u = ease('lz' + p.id, sel ? 1 : 0, 12), kk = pulse('ln' + p.id, 4.5), q = press('ln' + p.id), k = p.k * (1 + u * .1 + kk * .08 - q * .05), in0 = kit.calm ? 1 : clamp((a - (3 - p.d) * .07 - .02) / .28);
      if (in0 <= 0) continue; c.save(); c.translate(p.x, p.foot); c.scale(1, 1 - (1 - in0) * (1 - in0)); c.translate(0, -p.foot + p.top);
      c.save(); c.scale(p.k, p.k); cached(c, ['crook', act, p.id, floor(p.len / p.k)].join('|'), 230, 154 + p.len / p.k + 60, 0, 0, c => crook(c, I, p.len / p.k, p.n.row * 9 + p.n.col), -30, -40); c.restore();
      c.rotate(sway(p) + kk * sin(t * 18) * .16); c.scale(k, k); cached(c, lantK(p.n, out), 118, 172, 0, 0, c => { if (out) { lantern(c, { ...p.n, clear: false, out: true }); return } lantern(c, { clear: p.n.clear, kind: p.n.kind, weather: p.n.weather, colour: p.n.colour }) }, -59, -6);
      c.restore();
      const w = max(44 * (land ? 1.2 : 1), 112 * p.k), h = max(48, (150 + p.len / p.k) * p.k + 8); region('ln' + p.id, p.x - w / 2, p.top - 6, w, h, { tap: () => screen.pick(app, p.id), label: p.n.clear ? p.n.name : LIGHT[p.n.colour] || 'A light' });
    }
    this.notice(app, c, L, G, v, I, t);
  },
  // who is waiting at the end of it: a red flag hung in the wave's own claws
  wall(c, L, v, G, I, t, act) {
    const { land, W } = L, b = G.boss, near = G.left <= 1, w = land ? 380 : 252, x = land ? W - w - 52 : W - w - 12, y = land ? 150 : L.top + 2, m = land ? 1.7 : 1, pad = 13 * m, iw = w - pad * 2, sy = 1.22;
    const when = near ? 'AFTER THE NEXT TOLL' : `${['', '', 'TWO', 'THREE', 'FOUR'][G.left] || G.left} TOLLS OFF`, bob = kit.calm ? 0 : sin(t * .9) * .008;
    const LL = woodLines(b.name, iw, land ? 158 : b.name.length > 12 ? 40 : 64, sy), z = land ? 27 : 15.5, tz = land ? 28 : 17, ls = wrap(c, b.tell, tz, iw, LAB, .1), h = z * 1.5 + woodH(LL) + ls.length * tz * 1.16 + pad * (land ? 2 : 1.9), sw = near && !kit.calm ? 1 + max(0, sin(t * 3)) ** 8 * .015 : 1;
    c.save(); c.translate(x + w / 2, y); c.rotate(bob - .012); c.scale(sw, sw); c.translate(-w / 2, 0);
    cached(c, ['flag', act, b.name, G.left].join('|'), w + 40, h + 40, 0, 0, c => {
      const p = sheet(w, h, b.name.length + 3, land ? 3 : 2.2, land ? 16 : 9); c.save(); c.translate(5 * m, 6 * m); c.fillStyle = INK; c.fill(p); c.restore(); key(c, p, RED, 2.6 * m, PALE); c.save(); c.clip(p); rays(c, w * .5, h * .42, 0, 22, 900, RED2, .2); halftone(c, null, [0, h * .55, w, h], 6.5 * m, .42, INK, (X, Y) => clamp((Y / h - .62) / .5) * .7); c.restore();
      let yy = pad * .55; const tw = measure(c, when, z, LAB, .8); c.fillStyle = INK; c.fill(spl(`${w / 2 - tw / 2 - 9},${yy}! ${w / 2 + tw / 2 + 11},${yy - 2}! ${w / 2 + tw / 2 + 5},${yy + z * .62}! ${w / 2 + tw / 2 + 12},${yy + z * 1.25}! ${w / 2 - tw / 2 - 11},${yy + z * 1.22}! ${w / 2 - tw / 2 - 5},${yy + z * .6}!`)); txt(c, when, w / 2, yy + z * .97, z, PALE, { f: LAB, a: 'center', ls: .8 });
      yy += z * 1.25 + 2 * m; yy = woodType(c, LL, pad, yy, iw, sy, PALE, PALE, [INK, 2.8 * m, 2.8 * m]); ls.forEach((q, i) => txt(c, q, w / 2, yy + tz * 1.02 + i * tz * 1.16, tz, PALE, { f: LAB, a: 'center', ls: .1 })); nail(c, 9 * m, 9 * m, .8 * m); nail(c, w - 9 * m, 10 * m, .8 * m);
    }, -10, -10); c.restore(); G.flag = { x, y, w, h };
  },
  // and after that: only a garland of colours
  garland(c, L, G, I, t, act) {
    const land = L.land; if (!G.far.length || !land && G.note.y - G.hz < 330) return; const k = land ? .3 : .18, rows = [...new Set(G.far.map(f => f.r))], gap = land ? 20 : 7, sp = land ? 36 : min(19, (L.W - 24 - (rows.length - 1) * 7) / G.far.length), W = G.far.length * sp + (rows.length - 1) * gap, x0 = land ? 60 : max(8, (L.W - W) / 2), y0 = land ? 62 : G.hz + 7, sag = land ? 46 : 9;
    cached(c, ['gar', act, G.far.map(f => f.n.id + f.n.colour).join()].join('|'), W + 60, 200, x0, y0, c => {
      const Y = x => sag * 4 * (x / W) * (1 - x / W); c.lineWidth = land ? 3 : 1.6; c.strokeStyle = I.ink; c.beginPath(); c.moveTo(-20, -4); for (let i = 0; i <= 20; i++) c.lineTo(i / 20 * W, Y(i / 20 * W)); c.lineTo(W + 20, -4); c.stroke();
      let x = sp / 2, last = rows[0]; for (const f of G.far) { if (f.r !== last) { if (BOSS_LEG.includes(f.r)) { c.fillStyle = RED; const q = land ? 9 : 4.5, cx = x + gap / 2 - sp / 2; c.fill(spl(`${cx},${Y(x) - q}! ${cx + q},${Y(x)}! ${cx},${Y(x) + q}! ${cx - q},${Y(x)}!`)) } x += gap; last = f.r } c.save(); c.translate(x, Y(x)); c.scale(k, k); lantern(c, { colour: f.n.colour }); c.restore(); x += sp }
      if (land) txt(c, 'LATER TONIGHT', 0, -22, 22, I.ink, { f: LAB, ls: .8 });
    }, -30, -48);
  },
  // lamps and pearls in hand: half of the choices are about them
  purse(c, L, G, v, I, act) {
    const land = L.land, x = land ? 46 : 12, y = land ? 166 : G.hz - 84, n = v.lampsMax || 3;
    cached(c, ['purse', act, v.lamps, n, v.pearls, y].join('|'), land ? 900 : 130, land ? 150 : 84, x, y, c => {
      if (land) { txt(c, 'WHICH LIGHT?', 0, 92, 92, I.ink, { sy: 1.2 }); c.translate(measure(c, 'WHICH LIGHT?', 92) + 40, 14) }
      const k = land ? .42 : .235, sp = land ? 48 : 26; for (let i = 0; i < n; i++) { c.save(); c.translate(sp * (i + .5), 2); c.scale(k, k); lantern(c, { colour: 'lamp', out: i >= v.lamps }); c.restore() }
      const z = land ? 46 : 26, py = land ? 100 : 66, px0 = land ? n * sp + 18 : 0; if (land) { pearl(c, px0 + 20, 36, 19); txt(c, String(v.pearls), px0 + 50, 53, z, I.ink, { sy: 1.12 }) } else { pearl(c, 14, py - 6, 9.5); txt(c, String(v.pearls), 29, py + 4, z, I.ink, { sy: 1.12, w: 6, kc: I.light }) }
    }, -4, -4);
  },
  notice(app, c, L, G, v, I, t) {
    const n = v.lane.rows.flat().find(n => n.id === S.sel); if (!n) return; const { x, y, w, h } = G.note, land = L.land, ok = v.lane.choices.includes(n.id), m = land ? 1.55 : 1, small = !land && h < 204;
    const u = ease('note', 1, 14); if (S.shown !== n.id) { S.shown = n.id; setEase('note', kit.calm ? 1 : .8) }
    const bw = land ? 226 : w - 24, bh = land ? 118 : 54, bx = land ? x + w - bw - 22 : x + 12, by = land ? y + (h - bh) / 2 : y + h - bh - 11;
    c.save(); c.translate(x + w / 2, y + h / 2); c.scale(1, u); c.rotate((1 - u) * .05); c.translate(-w / 2, -h / 2); const id = ['nt', n.id, n.clear, n.kind, ok, v.act, w, h].join('|');
    c.fillStyle = v.act === 3 ? '#4a4038' : INK; c.save(); c.translate(4 * m, 5 * m); c.fill(sheet(w, h, 5, 2)); c.restore();
    cached(c, id, w + 12, h + 12, 0, 0, c => {
      const p = sheet(w, h, 5, 2); key(c, p, PALE, 2.2 * m, INK); c.save(); c.clip(p); const sz = land ? 142 : small ? 84 : 96, sx = land ? 20 : 12, sy = land ? 16 : 10; rays(c, sx + sz / 2, sy + sz / 2, 0, 22, 1200, BONE, .5); c.beginPath(); c.arc(sx + sz / 2, sy + sz / 2, sz * .56, 0, TAU); c.fillStyle = DUSK; c.fill(); halftone(c, null, [sx - 10, sy - 10, sx + sz + 10, sy + sz + 10], 5 * m, .42, DUSK2, (X, Y) => Math.hypot(X - sx - sz / 2, Y - sy - sz / 2) < sz * .54 ? clamp((Y - sy) / sz) * .9 : 0); c.restore();
      c.save(); if (n.clear) { c.translate(sx + sz * .1, sy + sz * .1); c.scale(sz / 125, sz / 125); sign(c, n.kind, n.weather) } else { c.translate(sx + sz / 2, sy + 3); c.scale(sz / 160, sz / 160); lantern(c, n) } c.restore();
      const tx = sx + sz + (land ? 26 : 14), tw = (land ? w - bw - 44 : w - 12) - tx, name = n.clear ? (n.weather ? n.weather.name : n.name) : LIGHT[n.colour] || 'A light', z = fit(c, name.toUpperCase(), land ? 62 : 42, tw); txt(c, name.toUpperCase(), tx, sy + z * (land ? .86 : 1.02), z, INK, { sy: 1.2 });
      let yy = sy + z * (land ? 1.0 : 1.12); rule(c, tx, yy, tw, RED, 3 * m); yy += (land ? 28 : small ? 18 : 21);
      let body = n.clear ? (n.weather && n.weather.text ? n.weather.text : n.text) : ok ? 'You can walk to it. You cannot read it yet.' : 'Too far off to read. Colours do not lie, though.', q = land ? 29 : 21; const room = land ? h - 58 : h - bh - 18; let ls; const foot = n.clear && n.backer; for (; q > (land ? 20 : 15.5); q -= .5) { ls = wrap(c, body, q, tw, LAB, .1); if (yy + ls.length * q * 1.14 < room - (foot && !land ? 22 : 0) + (land ? 14 : 0)) break } ls.forEach((s, i) => txt(c, s, tx, yy + i * q * 1.14, q, INK, { f: LAB, ls: .1 }));
      if (foot) { const f = `AFTER THE TOLL: ${WHO[n.backer] || n.backer}`.toUpperCase(), wh = n.backer2 && (n.kind === 'table' || n.kind === 'rivals') ? (n.kind === 'table' ? 'IN THE CHAIR: ' : 'AT IT WITH: ') + (WHO[n.backer2] || n.backer2).toUpperCase() + '.  ' : '', fz = fit(c, wh + f, land ? 21 : 15.5, tw, LAB, .5); txt(c, wh + f, tx, land ? h - 20 : h - bh - 22, fz, RED, { f: LAB, ls: .5 }) }
      nail(c, w / 2, 7 * m, .62 * m);
    }, -6, -6); c.restore();
    region('note', x, y, w, h, { block: true });
    if (ok) board(c, 'go', bx, by, bw, bh, { label: S.go >= 0 ? 'GOING' : 'GO THERE', f: NUM, look: 'red', size: land ? 46 : 32, key: ['Enter', 'Space'], tilt: -.006, tap: () => { S.touched = true; screen.walk(app) }, say: 'Go to ' + (n.clear ? n.name : 'the light') });
    else board(c, 'nogo', bx, by, bw, bh, { label: G.near.find(p => p.id === n.id && p.d === 0) ? 'NO ROPE TO IT' : 'NOT YET', look: 'bone', size: land ? 34 : 24, off: true });
  },
  key(app, code, down, ev) { if (!down || !app.v.lane) return false; const ch = app.v.lane.choices, i = ch.indexOf(S.sel); if (code === 'ArrowLeft' || code === 'ArrowUp' || code === 'ArrowRight' || code === 'ArrowDown') { const d = code === 'ArrowLeft' || code === 'ArrowUp' ? -1 : 1; S.sel = ch[(max(0, i) + d + ch.length) % ch.length]; S.touched = true; bump('ln' + S.sel); return true } const k = /^Digit([1-3])$/.exec(code); if (k && ch[k[1] - 1]) { screen.pick(app, ch[k[1] - 1]); return true } return false },
};
export default screen;
