// The Lantern Lane: a rope of lanterns over the bare seabed to the wall of water. Two rows can be read, the rest are only colours.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, NUM, LAB, TAU, PI, sin, cos, min, max, abs, floor, clamp, lerp, rng, spl, cut, wedge, key, halftone, txt, measure, wrap, fit } from '../art/ink.js';
import { kit, region, press, hover, focused, ease, setEase, bump, pulse } from './kit.js';
import { inks, sheet, nail, rays, rule, cached, board, woodLines, woodType, woodH, para, drawHead } from './props.js';
import { drawWave } from './shore.js';
import { lantern, sign } from './signs.js';

const WHO = { brack: 'Brack', lees: 'Grandmother Lees', pimodd: 'Pim and Odd', crake: 'Crake', tam: 'Tam', oriel: 'Oriel', hare: 'The Hare' };
const LIGHT = { amber: 'An amber light', red: 'A red light', green: 'A striped light', violet: 'A torn light, red and black', brown: 'A brass light', teal: 'A light in red bars', white: 'A white light', silver: 'A chequered light', blue: 'A black light with waves in it', gold: 'A gold light', lamp: 'A lamp. Yours, by the look of it' };
const BOSS_LEG = [3, 7, 11], LATER = { 7: { id: 'opposite', name: 'The Stall Opposite', tell: 'There is a light across the sand, exactly the shape of yours.' }, 11: { id: 'buyer', name: 'The Buyer', tell: 'The clouds have cuffs.' } };
const GO = .5;

const S = { sel: null, touched: false, go: -1, t0: 0, key: '' };

// Where everything stands. d = how many rows ahead of you; k = size.
function plan(L, v) {
  const { W, H, land } = L, ln = v.lane, r0 = ln.row, end = BOSS_LEG.find(b => b > v.leg.i) ?? 11, last = end - 1, near = [], far = [];
  const tall = land ? 0 : clamp((H - 667) / 177, 0, 1.2), note = land ? { x: 40, y: H - 214, w: 960, h: 176 } : { x: 10, y: H - L.bot - (H < 720 ? 214 : 246), w: W - 20, h: H < 720 ? 206 : 236 };
  const hz = land ? 372 : L.top + lerp(168, 196, tall);
  for (let r = r0; r < ln.rows.length; r++) {
    const d = r - r0, row = ln.rows[r], mid = row.reduce((a, n) => a + n.col, 0) / row.length;
    if (r > last || d > 3) { row.forEach((n, i) => far.push({ n, d, r, i, m: row.length })); continue }
    for (const n of row) {
      const q = n.col - mid, j = rng(r * 31 + n.col * 7 + 3)() - .5;
      if (land) { const k = [1.2, .74, .5, .36][d], X = [212, 520, 738, 884][d], base = [H - 250, 566, 480, 432][d]; near.push({ n, d, k, x: X + q * [158, 112, 70, 44][d], foot: base + q * [34, 34, 18, 10][d] + j * 10 * k, len: (40 + abs(q) * 8 + j * 16) * k }) }
      else { const k = [.92, .54, .34, .23][d], base = [note.y - 18, note.y - lerp(158, 176, tall), hz + lerp(58, 68, tall), hz + 26][d]; near.push({ n, d, k, x: W / 2 + q * [122, 96, 72, 52][d] + j * 12 * k, foot: base + q * q * -6 * k + j * 14 * k, len: (24 + j * 18) * k }) }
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
    this.wall(c, L, v, G, I, t, act);
    region('lanebg', 0, 0, L.W, L.H, { block: true });
    // the rope, lantern to lantern
    const at = new Map(G.near.map(p => [p.id, p])), sway = p => kit.calm ? 0 : sin(t * 1.5 + p.x * .05 + p.d) * .035 + sin(t * 3.7 + p.x) * .008;
    const rope = (x0, y0, x1, y1, w, col, sag) => { c.lineWidth = w; c.strokeStyle = col; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2, max(y0, y1) + sag + (kit.calm ? 0 : sin(t * 1.3 + x0) * sag * .12), x1, y1); c.stroke() };
    const hx = p => p.x + 56 * p.k, hy = p => p.top + 10 * p.k; c.lineCap = 'round';
    for (const red of [0, 1]) for (const p of G.near) for (const q of p.n.to) { const e = at.get(q); if (!e) continue; const on = p.id === S.sel; if (on !== !!red) continue; const dead = p.d === 0 && !ln.choices.includes(p.id); if (dead) continue; rope(hx(p), hy(p), hx(e), hy(e), (on ? 4.2 : 2) * (land ? 1.5 : 1) * lerp(p.k, 1, .3), on ? RED : I.ink, land ? 26 * p.k : 20 * p.k) }
    { const e = land ? [-20, L.H - 420] : [L.W * .5, L.H + 10]; if (land) for (const p of G.near) if (p.d === 0 && ln.choices.includes(p.id)) rope(e[0], e[1], hx(p), hy(p), p.id === S.sel ? 6 : 3, p.id === S.sel ? RED : I.ink, 30) }
    // far to near
    for (const p of [...G.near].sort((x, y) => y.d - x.d || x.foot - y.foot)) {
      const ok = p.d === 0 && ln.choices.includes(p.id), out = p.d === 0 && !ok, sel = p.id === S.sel, u = ease('lz' + p.id, sel ? 1 : 0, 12), kk = pulse('ln' + p.id, 4.5), q = press('ln' + p.id), k = p.k * (1 + u * .1 + kk * .08 - q * .05), in0 = kit.calm ? 1 : clamp((a - (3 - p.d) * .07 - .02) / .28);
      if (in0 <= 0) continue; c.save(); c.translate(p.x, p.foot); c.scale(1, 1 - (1 - in0) * (1 - in0)); c.translate(0, -p.foot + p.top);
      c.save(); c.scale(p.k, p.k); cached(c, ['crook', act, p.id, floor(p.len / p.k)].join('|'), 230, 154 + p.len / p.k + 60, 0, 0, c => crook(c, I, p.len / p.k, p.n.row * 9 + p.n.col), -30, -40); c.restore();
      if (u > .02) { c.save(); c.translate(0, 90 * k); c.rotate(kit.calm ? 0 : t * .12); c.scale(k * u, k * u); cached(c, 'halo' + act, 260, 260, 0, 0, c => { rays(c, 0, 0, 62, 18, 116, GOLD[3], .42) }, -130, -130); c.restore() }
      c.rotate(sway(p) + kk * sin(t * 18) * .16); c.scale(k, k); cached(c, lantK(p.n, out), 118, 172, 0, 0, c => { if (out) { lantern(c, { ...p.n, clear: false, out: true }); return } lantern(c, { clear: p.n.clear, kind: p.n.kind, weather: p.n.weather, colour: p.n.colour }) }, -59, -6);
      if (sel) { c.lineWidth = 5; c.strokeStyle = RED; c.stroke(spl('-52,140! -58,106 -57,72 -51,42! -38,28 -16,16 0,-4! 16,16 38,28 51,42! 57,72 58,106 52,140! 28,158 -28,158')) }
      c.restore();
      const w = max(44 * (land ? 1.2 : 1), 112 * p.k), h = max(48, (150 + p.len / p.k) * p.k + 8); region('ln' + p.id, p.x - w / 2, p.top - 6, w, h, { tap: () => screen.pick(app, p.id), label: p.n.clear ? p.n.name : LIGHT[p.n.colour] || 'A light' });
    }
    this.notice(app, c, L, G, v, I, t);
  },
  // who is waiting at the end of it
  wall(c, L, v, G, I, t, act) {
    const { land, W } = L, b = G.boss, near = G.left <= 1, w = land ? 330 : 236, x = land ? 1078 : W - w - 14, y = land ? 176 : L.top + 6;
    const when = near ? 'AFTER THE NEXT TOLL' : `${['', '', 'TWO', 'THREE', 'FOUR'][G.left] || G.left} TOLLS OFF`, bob = kit.calm ? 0 : sin(t * .9) * (land ? 4 : 2);
    c.save(); c.translate(0, bob); cached(c, ['wall', act, b.name, G.left].join('|'), w + 40, land ? 560 : 210, x, y, c => {
      const sy = 1.25, LL = woodLines(b.name, w, land ? (near ? 150 : 128) : near ? 66 : 58, sy), halo = s => { c.lineJoin = 'round'; c.strokeStyle = I.ink; c.lineWidth = s; };
      const z = land ? 28 : 15.5; c.fillStyle = RED; const tw = measure(c, when, z, LAB, .6); c.fill(spl(`-6,0! ${tw + 12},-3! ${tw + 6},${z * .62}! ${tw + 14},${z * 1.32}! -4,${z * 1.28}!`)); txt(c, when, 3, z * .98, z, PALE, { f: LAB, ls: .6 });
      const top = z * 1.32 + (land ? 16 : 4); c.fillStyle = I.ink; const bot = top + woodH(LL); for (const [dx, dy] of [[-3, 0], [3, 0], [0, 3], [0, -3]]) woodType(c, LL, dx * (land ? 2 : 1), top + dy * (land ? 2 : 1), w, sy, I.ink); woodType(c, LL, 0, top, w, sy, act === 3 ? INK : PALE, act === 3 ? INK : PALE, [RED, land ? 6 : 2.6, land ? 6 : 2.6]);
      const tz = land ? 27 : 16, ls = wrap(c, b.tell, tz, w, LAB, .1); ls.forEach((s, i) => txt(c, s, 0, bot + tz * 1.35 + i * tz * 1.18, tz, act === 3 ? INK : PALE, { f: LAB, ls: .1, w: tz * .3, kc: I.ink }));
    }, -10, -8); c.restore();
  },
  notice(app, c, L, G, v, I, t) {
    const n = v.lane.rows.flat().find(n => n.id === S.sel); if (!n) return; const { x, y, w, h } = G.note, land = L.land, ok = v.lane.choices.includes(n.id), m = land ? 1.55 : 1, small = !land && h < 220;
    const u = ease('note', 1, 14); if (S.shown !== n.id) { S.shown = n.id; setEase('note', kit.calm ? 1 : .8) }
    const bw = land ? 226 : w - 24, bh = land ? 118 : 54, bx = land ? x + w - bw - 22 : x + 12, by = land ? y + (h - bh) / 2 : y + h - bh - 11;
    c.save(); c.translate(x + w / 2, y + h / 2); c.scale(1, u); c.rotate((1 - u) * .05); c.translate(-w / 2, -h / 2); const id = ['nt', n.id, n.clear, n.kind, ok, v.act, w, h].join('|');
    c.fillStyle = v.act === 3 ? '#4a4038' : INK; c.save(); c.translate(4 * m, 5 * m); c.fill(sheet(w, h, 5, 2)); c.restore();
    cached(c, id, w + 12, h + 12, 0, 0, c => {
      const p = sheet(w, h, 5, 2); key(c, p, PALE, 2.2 * m, INK); c.save(); c.clip(p); const sz = land ? 142 : small ? 84 : 96, sx = land ? 20 : 12, sy = land ? 16 : 10; rays(c, sx + sz / 2, sy + sz / 2, 0, 22, 1200, BONE, .5); c.beginPath(); c.arc(sx + sz / 2, sy + sz / 2, sz * .56, 0, TAU); c.fillStyle = DUSK; c.fill(); halftone(c, null, [sx - 10, sy - 10, sx + sz + 10, sy + sz + 10], 5 * m, .42, DUSK2, (X, Y) => Math.hypot(X - sx - sz / 2, Y - sy - sz / 2) < sz * .54 ? clamp((Y - sy) / sz) * .9 : 0); c.restore();
      c.save(); if (n.clear) { c.translate(sx + sz * .1, sy + sz * .1); c.scale(sz / 125, sz / 125); sign(c, n.kind, n.weather) } else { c.translate(sx + sz / 2, sy + 3); c.scale(sz / 160, sz / 160); lantern(c, n) } c.restore();
      const tx = sx + sz + (land ? 26 : 14), tw = (land ? w - bw - 44 : w - 12) - tx, name = n.clear ? (n.weather ? n.weather.name : n.name) : LIGHT[n.colour] || 'A light', z = fit(c, name.toUpperCase(), land ? 58 : 34, tw); txt(c, name.toUpperCase(), tx, sy + z * (land ? .86 : 1.02), z, INK, { sy: 1.2 });
      let yy = sy + z * (land ? 1.0 : 1.12); rule(c, tx, yy, tw, RED, 3 * m); yy += (land ? 28 : small ? 18 : 21);
      let body = n.clear ? (n.weather && n.weather.text ? n.weather.text : n.text) : ok ? 'You can walk to it. You cannot read it yet.' : 'Too far off to read. Colours do not lie, though.', q = land ? 25 : 18.5; const room = land ? h - 58 : h - bh - 18; let ls; const foot = n.clear && n.backer; for (; q > (land ? 20 : 15.5); q -= .5) { ls = wrap(c, body, q, tw, LAB, .1); if (yy + ls.length * q * 1.14 < room - (foot && !land ? 22 : 0) + (land ? 14 : 0)) break } ls.forEach((s, i) => txt(c, s, tx, yy + i * q * 1.14, q, INK, { f: LAB, ls: .1 }));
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
