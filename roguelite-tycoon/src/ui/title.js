// The poster. The sea stands up, the Moon sits in its hollow, one small person, one coin.
import { BONE, PALE, DUSK, DUSK2, INK, RED, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, spl, wedge, cut, key, halftone, put, txt, measure, goldGrad, LAB, NUM } from '../art/ink.js';
import { kit, region, press, hover, focused, ease } from './kit.js';
import { baked, coin, cloth, tag, drawWave, spray, maria, girl, scarf, rays, ringsOut, sandLines, out, back, WAVE } from './shore.js';
import { fmt } from '../core/index.js';

const WALK = ['-4,0! -5,-12 -3,-19 -1,-22 -2,-26 1,-28 4,-25 3,-21 5,-14 5,0!', '-5,0! -3,-14 -2,-17 -6,-19! 0,-21 1,-26 3,-21 7,-18! 3,-17 4,-10 6,0!', '-5,0! -5,-14 -3,-19 -1,-20! -1,-27! 4,-27! 4,-20! 5,-14 5,0!'];
const S = { t0: 0, spent: 0, up: 0 };
const place = L => { const s = L.H / 844; return L.land
  ? { m: [L.W * .63, 526], r: 160, girl: [L.W * .63 - 40, 716, 1.12], hor: 712, coin: [L.W * .13, 742, 184], word: [['MOONWRACK', 34, 262, L.W - 68, 1.62]] }
  : { m: [L.W * .61, 500 * s + L.top * .3], r: 103 * min(1.1, s), girl: [L.W * .6 - 26, 634 * s + 6, .8 * min(1.1, s)], hor: 630 * s, coin: [L.W / 2, L.H - L.bot - 82 * s, 112 * min(1, s)], word: [['MOON', 14, L.top + 128 * s, L.W - 28, 1.3 * s], ['WRACK', 14, L.top + 264 * s, L.W - 28, 1.62 * s]] } };
function word(c, W, col, dx = 0, dy = 0) { for (const [s, x, y, w, sy] of W) { const z = w / measure(c, s, 1); txt(c, s, x + dx, y + dy, z, col, { sy }) } }
function plate(L, p) { // everything that does not move, printed once
  return baked('title', L.W, L.H, c => {
    const { m: [mx, my], r } = p, k = L.land ? 1.7 : 1; c.fillStyle = BONE; c.fillRect(0, 0, L.W, L.H); rays(c, mx, my, r * .9, 34, PALE); ringsOut(c, mx, my, r, L.land ? 10 : 8, DUSK, k);
    word(c, p.word, GOLD[2], 4 * k, 5 * k); word(c, p.word, GOLD[3], 2.6 * k, 3.2 * k); word(c, p.word, INK);
    // the Moon, pale in the hollow
    c.save(); c.translate(mx, my); c.fillStyle = PALE; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); maria(c, r, DUSK2); c.restore();
    c.save(); c.translate(mx, my); c.scale(r / 100, r / 100); drawWave(c); c.restore();
    // where the water stands in front of the name, the name burns white
    c.save(); c.translate(mx, my); c.scale(r / 100, r / 100); const w = spl(WAVE); c.clip(w); c.scale(100 / r, 100 / r); c.translate(-mx, -my); c.fillStyle = INK; for (const [s, x, y, ww, sy] of p.word) { const z = ww / measure(c, s, 1); txt(c, s, x, y, z, INK, { sy, w: 5 * k, kc: INK }) } word(c, p.word, RED, 2.6 * k, 3 * k); word(c, p.word, BONE); c.restore();
    // sand
    const h = p.hor; const sand = spl(`-20,${h}! ${L.W * .3},${h + 5} ${L.W * .7},${h - 3} ${L.W + 20},${h + 4}! ${L.W + 20},${L.H + 9}! -20,${L.H + 9}!`); key(c, sand, PALE, 2.4 * k, INK); c.save(); c.clip(sand); sandLines(c, 0, L.W, h, L.H, DUSK, DUSK2, 70, k); const [cx, cy, cz] = p.coin; c.fillStyle = PALE; c.beginPath(); c.ellipse(cx, cy + cz * .5, cz * 1.5, cz * .34, 0, 0, TAU); c.fill(); c.restore();
  });
}
export default {
  enter(app) { S.t0 = kit.t; S.spent = 0; S.run = app.hasRun ? app.state : app.savedRun; if (S.run && S.run.phase === 'over') S.run = null },
  leave() {},
  draw(app, c, L, t, dt) {
    const p = place(L), { m: [mx, my], r } = p, k = L.land ? 1.7 : 1, u = kit.calm ? 9 : t - S.t0, T = Math.floor(t * 12) / 12; put(c, plate(L, p));
    c.save(); c.translate(mx, my); c.scale(r / 100, r / 100); spray(c, t, INK); c.restore();
    // people coming down the sand with their lanterns
    const q = baked('walkers', 40 * k, 34 * k, c => { c.scale(k, k); WALK.forEach((s, i) => { c.save(); c.translate(7 + i * 13, 30); key(c, spl(s), INK, 1.4); c.restore() }) }); const n = L.land ? 11 : 5, x0 = L.land ? L.W * .06 : 6, x1 = L.land ? L.W * .42 : L.W * .37;
    for (let i = 0; i < n; i++) { const v = ((i + .5) / n + (kit.calm ? 0 : t * .006)) % 1, x = lerp(x0, x1, v), s = lerp(.55, 1, v), j = i % 3, b = abs(sin(T * 3 + i * 2)) * 1.2 * k, y = p.hor + lerp(1, 5, v) * k; c.drawImage(q, j * 13 * q.width / 40, 0, 13 * q.width / 40, q.height, x, y - 30 * k * s - b, 13 * k * s, 34 * k * s); c.fillStyle = GOLD[3]; c.beginPath(); c.arc(x + 12 * k * s, y - 13 * k * s - b, 1.7 * k * s, 0, TAU); c.fill() }
    // she stands on the edge of it
    const [gx, gy, gs] = p.girl; c.save(); c.translate(gx, gy); c.scale(gs, gs); put(c, baked('girl', 200, 236, c => girl(c), -100, -224, gs)); scarf(c, t, L.land ? 230 : 196); c.restore();
    this.coin(app, c, L, p, t, u);
  },
  coin(app, c, L, p, t, u) {
    const run = S.run, [x, y0, z] = p.coin, k = L.land ? 1.6 : 1, pr = press('coin'), sp = S.spent ? t - S.spent : 0, y = y0 + pr * 5 - (sp ? sp * 900 * k - sp * sp * 700 * k : 0), a = sp ? sp * 26 : (kit.calm ? .35 : t * 1.5), show = clamp(u * 3 - 1);
    if (!sp) { c.fillStyle = INK; const g = abs(cos(a)); const w = z * (.24 + .3 * g); c.fill(spl(`${x - w},${y0 + z * .515}! ${x},${y0 + z * .47} ${x + w * 1.5},${y0 + z * .52}! ${x},${y0 + z * .55}`)) }
    coin(c, x, y, z * (1 + (hover('coin') ? .04 : 0)), a, 1 - pr * .05);
    const go = fresh => { if (S.spent) return; S.spent = kit.t; app.audio && app.audio.ui && app.audio.ui('coin'); setTimeout(() => app.go(run && !fresh ? 'continue' : app.profile.runs ? 'dawn' : 'begin'), kit.calm ? 60 : 520) };
    region('coin', x - z * .8, y0 - z * .7, z * 1.6, z * 1.5, { tap: () => go(false), key: ['Enter', 'Space'], label: run ? 'Carry on with the night' : 'Tap the coin to begin' });
    if (sp) return; const zt = 17 * k;
    if (L.land) { txt(c, run ? 'CARRY ON' : 'SPEND IT', x + z * .72, y0 + 44, 62, INK, { sy: 1.25 }); txt(c, run ? this.line(app) : 'One coin. One night. The sea is waiting.', x + z * .72, y0 + 80, 25, INK, { f: LAB, ls: .3 }) }
    else { txt(c, run ? 'CARRY ON' : 'TAP THE COIN', x, y0 - z * (run ? .84 : .66), zt, INK, { f: LAB, a: 'center', ls: 1 }); if (run) txt(c, this.line(app), x, y0 - z * .66, 15, INK, { f: LAB, a: 'center', ls: .2 }) }
    const by = L.H - L.bot - (L.land ? 62 : 44); tag(c, 'settings', L.W - (L.land ? 40 : 14), by, 'SETTINGS', { a: 'right', size: L.land ? 19 : 15, tap: () => app.go('pause', { from: 'title' }), key: 'KeyP' });
    if (run) tag(c, 'fresh', L.land ? L.W - 210 : 14, by, 'NEW NIGHT', { a: L.land ? 'right' : 'left', size: L.land ? 19 : 15, tap: () => go(true), key: 'KeyN' });
  },
  line(app) { const r = S.run; return r.leg ? `Toll ${r.leg.i + 1} of 12. ${r.lamps} ${r.lamps === 1 ? 'lamp' : 'lamps'} lit.` : 'Tonight is not over.' },
};
