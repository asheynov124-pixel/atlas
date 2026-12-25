// A stop on the lane: one drawn place, what it wants, and the boards you can push. Odds and prices are always on the board.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, NUM, LAB, TAU, sin, cos, min, max, abs, floor, round, clamp, lerp, rng, spl, cut, wedge, key, halftone, txt, measure, wrap, fit } from '../art/ink.js';
import { kit, region, press, hover, focused, ease, setEase, bump, pulse, px } from './kit.js';
import { inks, sheet, plank, grainLines, nail, pearl, rays, rule, cached, board, charm, drawHead, woodLines, woodType, woodH } from './props.js';
import { SCENE } from './scenes.js';
import { lantern } from './signs.js';

const S = { t0: 0, pick: null, at: 0, done: null, race: null };
const HOLD = .42;

function layout(L, st) {
  const { W, H, land } = L, n = st.options.length;
  if (land) { const w = 548, x = W - w - 44, bh = min(126, (H - 330) / n - 12), bot = H - 52, y = bot - n * (bh + 12) + 12; return { n, ox: x, oy: y, ow: w, bh, gap: 12, tx: 56, ty: 54, tw: 760, gx: 430, gy: H - 128, k: 1.74, hz: H - 262 } }
  const short = H < 740, gap = 8, room = short ? 300 : 392, bh = min(n > 2 ? 78 : 96, (room - (n - 1) * gap) / n), oh = n * bh + (n - 1) * gap, oy = H - L.bot - 12 - oh, ty = L.top + (short ? 8 : 32), th = short ? 104 : 126, gy = oy - 26, space = gy - (ty + th);
  return { n, ox: 10, oy, ow: W - 20, bh, gap, tx: 16, ty, tw: W - 32, gx: W / 2, gy, k: clamp(space / 272, .52, 1.12), hz: gy - 52, short };
}

function ground(c, L, act, G, st) {
  const { W, H, land } = L, I = inks(act), m = land ? 1.7 : 1; c.fillStyle = I.paper; c.fillRect(0, 0, W, H);
  rays(c, G.gx, G.gy - 140 * G.k, 0, land ? 34 : 28, 2200, I.light, .5); halftone(c, null, [0, 0, W, G.hz], (land ? 13 : 7.6) * I.dot, .42, I.shade, (x, y) => clamp((y - G.hz * .35) / G.hz) * .95);
  const r = rng(st.kind.length * 7 + 3), y = G.hz, sand = spl(`-20,${y}! ${W * .3},${y - 6 * m} ${W * .7},${y + 5 * m} ${W + 20},${y - 3}! ${W + 20},${H + 20}! -20,${H + 20}!`); key(c, sand, I.light, 2.2 * m, I.ink); c.save(); c.clip(sand);
  const lo = new Path2D(); for (let i = 0; i < 46; i++) { const q = r(), Y = y + 5 + q * q * (H - y), z = .3 + q * 1.4, X = r() * W, l = (30 + r() * 90) * z * m; wedge(lo, X - l, Y, X, Y - (4 + r() * 6) * z * m, X + l, Y + (r() - .5) * 5, (1.2 + r() * 2.6) * z * m, .3 + r() * .4) } c.fillStyle = I.shade; c.fill(lo); c.restore();
  // the dark the boards are leant against
  if (!land) { const Y = G.oy - 16; c.fillStyle = act === 3 ? '#4a4038' : INK; c.fill(spl(`-10,${Y + 3}! ${W * .2},${Y - 3}! ${W * .24},${Y + 4}! ${W * .6},${Y - 1}! ${W * .63},${Y + 5}! ${W + 10},${Y}! ${W + 10},${H + 10}! -10,${H + 10}!`)); c.fillStyle = act === 3 ? '#2a231e' : '#3a322c'; c.translate(0, Y); c.fill(grainLines(W, H - Y, 60, 4, 1.4)); c.translate(0, -Y) }
  c.save(); c.translate(G.gx, G.gy); c.scale(G.k, G.k); (SCENE[st.kind] || SCENE.other).still(c, I, { stop: st, act, land, k: G.k }); c.restore();
}

const wordy = st => st.options.map(o => o.id + o.label + o.sub + o.odds + o.cost + o.can).join('|');
const isPerk = id => /^(buy:)?[a-z]+\.[a-z0-9_]+$/i.test(id);

const screen = {
  enter(app, p) { S.t0 = kit.t; S.pick = null; S.at = 0; S.done = p && p.after ? p.after : null; S.race = null; if (S.done) S.t0 = kit.t - 5; S.doneAt = kit.t },
  leave() { S.pick = null },
  choose(app, o) { if (S.pick || S.done) return; if (o.can === false) { app.toast && app.toast(o.cost ? 'Not enough pearls.' : o.sub); return } S.pick = o.id; S.at = 0; app.sfx && app.sfx('tick') },
  commit(app, st) {
    const id = S.pick, o = st.options.find(x => x.id === id), snap = { ...st, options: st.options.map(x => ({ ...x })) }, act = app.v.act, r = app.act({ type: 'stopChoice', id }) || {}; S.pick = null;
    if (!r.ok) { if (app.toast) app.toast(r.why || 'Not now.'); return }
    const after = { stop: snap, id, o, act, result: r.result || '', race: null }; if (st.kind === 'gamble' && id !== 'no') after.race = { t: 0, won: null, stake: id }; else if (st.kind === 'gamble') after.race = { t: 0, won: false, stake: 'no', first: 'big' };
    if (app.go) app.go('stop', { after }); S.done = after; S.doneAt = kit.t; // the picture stays up until you walk on
  },
  on(app) { if (!S.done) return; S.done = null; app.go && app.go('back') },
  draw(app, c, L, t, dt) {
    const v = app.v, D = S.done, st = D ? D.stop : v.stop; if (!st) { if (app.go) app.go('back'); return } const land = L.land, act = D ? D.act : v.act || 1, I = inks(act), G = layout(L, st), a = t - S.t0;
    if (D && D.race && D.race.won === null) { const e = (app.events || []).find(e => e.e === 'gamble' || e.type === 'gamble'); D.race.won = e ? e.won : /winks/.test(D.result); const w = D.race.won, k = D.race.stake; D.race.first = k === 'safe' ? (w ? 'big' : 'small') : k === 'wild' ? (w ? 'small' : 'big') : w ? 'none' : 'big' }
    if (D && D.race) D.race.t = min(9, D.race.t + dt);
    if (S.pick) { S.at += dt; if (S.at > HOLD) return screen.commit(app, st), screen.draw(app, c, L, t, 0) }
    region('stopbg', 0, 0, L.W, L.H, { block: true });
    cached(c, ['stop', act, st.kind, G.n, G.oy | 0].join('|'), L.W, L.H, 0, 0, c => ground(c, L, act, G, st));
    const f = { stop: st, act, land, k: G.k, race: D ? D.race : null, chosen: D ? D.id : S.pick, weigh: D && D.id !== 'no' ? D.id : (() => { const h = st.options.find(o => isPerk(o.id) && (hover('op' + o.id) || S.pick === o.id)); return h && h.id })() };
    const rise = kit.calm ? 1 : clamp(a / .3), e = 1 - (1 - rise) ** 3; c.save(); c.translate(G.gx, G.gy); c.scale(G.k, G.k * (.6 + e * .4)); (SCENE[st.kind] || SCENE.other).live(c, t, I, f); c.restore();
    if (st.kind === 'rivals' && !D) st.options.slice(0, 2).forEach((o, i) => region('fig' + o.id, i ? G.gx : G.gx - 200 * G.k, G.gy - 280 * G.k, 200 * G.k, 250 * G.k, { tap: () => screen.choose(app, o), label: o.label }));
    this.head(c, L, G, st, I, act);
    if (D) this.after(app, c, L, G, D, t); else st.options.forEach((o, i) => this.offer(app, c, L, G, o, i, a, t));
    this.purse(c, L, G, v, I, act);
  },
  head(c, L, G, st, I, act) {
    const land = L.land; cached(c, ['sthead', act, st.kind, st.name, G.tw].join('|'), G.tw + 24, land ? 330 : 170, G.tx, G.ty, c => {
      const z = fit(c, st.name.toUpperCase(), land ? 118 : G.short ? 42 : 52, G.tw), sy = 1.26, y = z * .98; txt(c, st.name.toUpperCase(), land ? 5 : 2.4, y + (land ? 5 : 2.4), z, RED, { sy, w: land ? 14 : 7, kc: I.light }); txt(c, st.name.toUpperCase(), 0, y, z, I.ink, { sy });
      const q = land ? 32 : 19.5; wrap(c, st.text, q, land ? 640 : G.tw, LAB, .1).forEach((s, i) => txt(c, s, 1, y + q * (land ? 1.45 : 1.4) + i * q * 1.14, q, I.ink, { f: LAB, ls: .1, w: q * .42, kc: I.light }));
    }, -10, -8);
  },
  // one board. Bone for a deal, black for walking away.
  offer(app, c, L, G, o, i, a, t) {
    const land = L.land, id = 'op' + o.id, x = G.ox, w = G.ow, h = G.bh, y = G.oy + i * (h + G.gap), off = o.can === false, no = o.id === 'no', picked = S.pick === o.id, other = S.pick && !picked, p = off ? 0 : press(id), hot = !off && !S.pick && (hover(id) && !('ontouchstart' in window) || focused(id)), m = land ? 1.55 : 1, perk = isPerk(o.id);
    const inn = kit.calm ? 1 : clamp((a - .1 - i * .055) / .24), back = 1 + 2.1 * (inn - 1) ** 3 + 1.1 * (inn - 1) ** 2; if (inn <= 0) return; const tilt = (i % 2 ? 1 : -1) * .0045, fall = other ? S.at * S.at * 5 : 0;
    c.save(); c.translate(x + w / 2 + (1 - back) * (land ? 500 : 300), y + h / 2 + p * h * .06 + fall * 420); c.rotate(tilt + (hot ? .006 : 0) + fall * (i % 2 ? .6 : -.5) + (picked ? sin(S.at * 40) * .012 * (1 - S.at / HOLD) : 0)); c.scale((1 - p * .02) * (picked ? 1.02 : 1), (1 - p * .07) * (picked ? 1.02 : 1)); c.translate(-w / 2, -h / 2);
    c.fillStyle = L.land ? INK : RED2; if (!off) { c.save(); c.translate(0, h * .075 * (1 - p)); c.fill(plank(w, h, i + 3)); c.restore() }
    const kk = ['of', o.id, o.label, o.sub, o.odds, o.cost, off, picked, w | 0, h | 0].join('|'), red = picked;
    cached(c, kk, w + 14, h + 14, 0, 0, c => {
      const b = plank(w, h, i + 3), bg = off ? DUSK2 : red ? RED : no ? INK : PALE, fg = off ? '#5d5346' : red || no ? PALE : INK, side = off ? '#5d5346' : red || no ? PALE : RED2; key(c, b, bg, 1.8 * m, no && !off ? PALE : INK); c.save(); c.clip(b); c.fillStyle = off ? '#b3a78f' : red ? RED2 : no ? '#3a322c' : BONE; c.fill(grainLines(w, h, round(w / 10), i + 5, h / 50)); c.restore();
      nail(c, 8 * m, h * .2, .62 * m); nail(c, w - 8 * m, h * .8, .62 * m);
      let tx = 18 * m; if (perk) { const s = h / 118; c.save(); c.translate(tx + 2, h * .1); c.scale(s, s); c.beginPath(); c.arc(38, 46, 46, 0, TAU); c.fillStyle = off ? '#a4977f' : DUSK; c.fill(); charm(c, o.id.replace('buy:', ''), 0); c.restore(); tx += h * .74 }
      const right = o.odds ? (land ? 150 : 92) : o.cost ? (land ? 104 : 62) : 12 * m, tw = w - tx - right - 8 * m, tight = h < 66 * m;
      let z = fit(c, o.label.toUpperCase(), min(h * (tight ? .4 : .37), land ? 42 : 29), tw), q = min(land ? 25 : 17.5, h * .3), ls = wrap(c, o.sub || '', q, tw, LAB, .1); while ((ls.length > 2 || z * .95 + ls.length * q * 1.1 > h - 8 * m) && q > (land ? 18 : 13.5)) { q -= .5; ls = wrap(c, o.sub || '', q, tw, LAB, .1); if (z > (land ? 28 : 20)) z -= .5 }
      const hh = z * .92 + ls.length * q * 1.1 + 2 * m, y0 = (h - hh) / 2 + z * .84; txt(c, o.label.toUpperCase(), tx, y0, z, fg, { sy: 1.1 }); ls.forEach((s, k) => txt(c, s, tx, y0 + q * 1.12 + k * q * 1.1, q, fg, { f: LAB, ls: .1 }));
      if (o.odds) { const n = round(o.odds * 100), X = w - right + 2 * m, z = land ? 60 : 36; txt(c, String(n), X, h * .56, z, side, { sy: 1.12 }); txt(c, 'IN 100', X + measure(c, String(n), z) + 4 * m, h * .56, land ? 23 : 14.5, fg, { f: LAB, ls: .4 }); // and the same thing for people who do not trust numbers
        for (let k = 0; k < 10; k++) { const s = (right - 22 * m) / 10, on = k < o.odds * 10 - .001, half = on && k + 1 > o.odds * 10 + .001; const X1 = X + k * s, Y1 = h * .66; c.fillStyle = on && !half ? side : off ? '#a4977f' : no ? '#5b5146' : DUSK2; c.fill(spl(`${X1},${Y1 + 2}! ${X1 + s * .74},${Y1}! ${X1 + s * .7},${Y1 + h * .16}! ${X1},${Y1 + h * .15}!`)); if (half) { c.fillStyle = side; c.fill(spl(`${X1},${Y1 + 2}! ${X1 + s * .37},${Y1 + 1}! ${X1 + s * .37},${Y1 + h * .155}! ${X1},${Y1 + h * .15}!`)) } } }
      else if (o.cost) { const z = land ? 48 : 30, n = String(o.cost), X = w - right + 4 * m; txt(c, n, X, h / 2 + z * .36, z, off ? fg : side, { sy: 1.12 }); pearl(c, X + measure(c, n, z) + z * .48, h / 2, z * .36) }
    }, -7, -7);
    if (hot) { c.lineWidth = 2.8 * m; c.strokeStyle = land ? RED : GOLD[3]; c.stroke(plank(w, h, i + 3)) }
    c.restore();
    if (!S.pick) region(id, x, y - 2, w, h + 4, { tap: () => screen.choose(app, o), key: i < 9 ? 'Digit' + (i + 1) : undefined, label: o.label + '. ' + (o.sub || '') + (o.odds ? '. ' + round(o.odds * 100) + ' in 100' : '') + (o.cost ? '. Costs ' + o.cost + ' pearls' : '') });
  },
  // what came of it
  after(app, c, L, G, D, t) {
    const land = L.land, wait = D.race && D.race.stake !== 'no' ? 1.55 : 0, u = t - S.doneAt - wait; if (u < 0) { txt(c, D.o.label.toUpperCase(), G.ox + G.ow / 2, G.oy + (land ? 90 : 60), fit(c, D.o.label.toUpperCase(), land ? 60 : 38, G.ow - 20), land ? inks(D.act).ink : PALE, { a: 'center', sy: 1.2 }); return }
    if (!S.boom || S.boom !== D) { S.boom = D; bump('res'); app.sfx && app.sfx(D.race ? (D.race.won ? 'win' : 'lose') : 'stamp') }
    const m = land ? 1.6 : 1, w = G.ow, h = land ? 300 : 206, x = G.ox, y = land ? G.oy + (L.H - 52 - G.oy - h) / 2 - 20 : L.H - L.bot - h - 16, q = kit.calm ? 1 : clamp(u / .16), s = 1.35 - .35 * q + pulse('res', 9) * .02, win = D.race && D.race.stake !== 'no' ? D.race.won : null;
    c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(-.014); c.scale(s, s); c.translate(-w / 2, -h / 2); cached(c, ['res', D.result, win, w, h].join('|'), w + 24, h + 24, 0, 0, c => {
      const p = sheet(w, h, 11, 2.4 * (land ? 1.4 : 1), land ? 14 : 9), red = win !== null ? win : true; c.save(); c.translate(5 * m, 6 * m); c.fillStyle = land ? INK : RED2; c.fill(p); c.restore(); key(c, p, win === false ? INK : PALE, 2.4 * m, win === false ? PALE : INK); c.save(); c.clip(p); rays(c, w / 2, h * .4, 0, 22, 900, win === false ? '#2a231e' : BONE, .5); c.restore(); const fg = win === false ? PALE : INK;
      let yy = 16 * m; if (win !== null) { const z = land ? 104 : 66; txt(c, win ? 'YES!' : 'NO.', w / 2, yy + z * .92, z, RED, { a: 'center', sy: 1.2 }); yy += z * 1.02 } else yy += 14 * m;
      let z = land ? 46 : 30, ls; for (; z > (land ? 26 : 18); z--) { ls = wrap(c, D.result, z, w - 44 * m, NUM); if (yy + ls.length * z * 1.12 < h - (land ? 96 : 74)) break } const pad = max(0, (h - (land ? 96 : 74) - yy - ls.length * z * 1.12) / 2); ls.forEach((s, i) => txt(c, s, w / 2, yy + pad + z * .9 + i * z * 1.12, z, fg, { a: 'center', sy: 1.06 })); nail(c, w / 2, 8 * m, .7 * m);
    }, -8, -8); c.restore();
    if (u > .25) board(c, 'walkon', x + w * .16, y + h - (land ? 82 : 62), w * .68, land ? 74 : 52, { label: 'WALK ON', f: NUM, look: 'red', size: land ? 42 : 29, key: ['Enter', 'Space'], tilt: .006, tap: () => screen.on(app), say: 'Walk on' });
    region('resbg', 0, 0, L.W, u > .25 ? L.H - (land ? 0 : h) : 0, { tap: () => u > .5 && screen.on(app), label: 'Walk on' });
  },
  purse(c, L, G, v, I, act) {
    const land = L.land, n = v.lampsMax || 3, x = land ? G.ox : L.W - 16, y = land ? 58 : 0; if (!land && G.short) return;
    if (land) cached(c, ['spurse', act, v.lamps, n, v.pearls].join('|'), 460, 110, x, y, c => { for (let i = 0; i < n; i++) { c.save(); c.translate(24 + i * 50, 0); c.scale(.44, .44); lantern(c, { colour: 'lamp', out: i >= v.lamps }); c.restore() } pearl(c, n * 50 + 44, 36, 20); txt(c, String(v.pearls), n * 50 + 76, 54, 50, I.ink, { sy: 1.12, w: 9, kc: I.light }) }, -6, -6);
    else { const y1 = L.top + 2; cached(c, ['spurse', act, v.lamps, n, v.pearls].join('|'), 150, 46, 14, y1, c => { for (let i = 0; i < n; i++) { c.save(); c.translate(11 + i * 21, 0); c.scale(.17, .17); lantern(c, { colour: 'lamp', out: i >= v.lamps }); c.restore() } const X = n * 21 + 14; pearl(c, X, 15, 8.4); txt(c, String(v.pearls), X + 14, 23, 23, I.ink, { sy: 1.12, w: 5, kc: I.light }) }, -4, -4) }
  },
  key(app, code, down) { if (!down) return false; if (S.done && (code === 'Escape')) { screen.on(app); return true } return false },
};
export default screen;
