// The poster. The sea stands up, the Moon sits in its hollow, one small person, one coin.
import { BONE, PALE, DUSK, DUSK2, INK, RED, GOLD, TAU, PI, sin, cos, abs, min, max, clamp, lerp, spl, wedge, cut, key, halftone, put, txt, measure, goldGrad, LAB, NUM } from '../art/ink.js';
import { kit, region, press, hover, focused, ease } from './kit.js';
import { baked, coin, cloth, tag, drawWave, spray, maria, girl, scarf, rays, ringsOut, sandLines, out, back, WAVE } from './shore.js';
import { fmt } from '../core/index.js';

const S = { t0: 0, spent: 0, up: 0 };
const place = L => { const s = L.H / 844; return L.land
  ? { m: [L.W * .6, 452], r: 178, girl: [L.W * .6 - 62, 708, 1.5], hor: 726, coin: [L.W * .2, 706, 176], word: [['MOONWRACK', 34, 262, L.W - 68, 1.62]] }
  : { m: [142, 486 * s + L.top * .3], r: 112 * min(1, s * 1.02), girl: [120, 640 * s, 1.02 * min(1, s)], hor: 634 * s, coin: [L.W / 2, L.H - L.bot - 98 * s, 104 * min(1, s)], word: [['MOON', 14, L.top + 128 * s, L.W - 28, 1.3 * s], ['WRACK', 14, L.top + 264 * s, L.W - 28, 1.62 * s]] } };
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
  enter() { S.t0 = kit.t; S.spent = 0 },
  leave() {},
  draw(app, c, L, t, dt) {
    const p = place(L), { m: [mx, my], r } = p, k = L.land ? 1.7 : 1, u = kit.calm ? 9 : t - S.t0, T = Math.floor(t * 12) / 12; put(c, plate(L, p));
    c.save(); c.translate(mx, my); c.scale(r / 100, r / 100); spray(c, t, INK); c.restore();
    // she stands on the edge of it
    const [gx, gy, gs] = p.girl; c.save(); c.translate(gx, gy); c.scale(gs, gs); put(c, baked('girl', 180, 230, c => girl(c), -90, -218, gs)); scarf(c, t, L.land ? 230 : 196); c.restore();
    this.coin(app, c, L, p, t, u);
  },
  coin(app, c, L, p, t, u) {
    const run = app.hasRun || app.savedRun, [x, y0, z] = p.coin, k = L.land ? 1.6 : 1, pr = press('coin'), sp = S.spent ? t - S.spent : 0, y = y0 + pr * 5 - (sp ? sp * 900 * k - sp * sp * 700 * k : 0), a = sp ? sp * 26 : (kit.calm ? .35 : t * 1.5), show = clamp(u * 3 - 1);
    if (!sp) { c.fillStyle = INK; const g = abs(cos(a)); c.fill(spl(`${x - z * (.2 + .34 * g)},${y0 + z * .52} ${x},${y0 + z * .485} ${x + z * (.2 + .34 * g)},${y0 + z * .52} ${x},${y0 + z * .56}`)) }
    coin(c, x, y, z * (1 + (hover('coin') ? .04 : 0)), a, 1 - pr * .05);
    const go = fresh => { if (S.spent) return; S.spent = kit.t; app.audio && app.audio.ui && app.audio.ui('coin'); setTimeout(() => app.go(run && !fresh ? 'continue' : 'begin'), kit.calm ? 60 : 520) };
    region('coin', x - z * .8, y0 - z * .7, z * 1.6, z * 1.5, { tap: () => go(false), key: ['Enter', 'Space'], label: run ? 'Carry on with the night' : 'Tap the coin to begin' });
    if (sp) return; const zt = 17 * k;
    if (L.land) { txt(c, run ? 'CARRY ON' : 'SPEND IT', x + z * .72, y0 - 4, 46, INK, { sy: 1.2 }); txt(c, run ? this.line(app) : 'One coin. One night. The sea is waiting.', x + z * .72, y0 + 30, 24, INK, { f: LAB, ls: .3 }) }
    else txt(c, run ? 'CARRY ON' : 'TAP THE COIN', x, y0 - z * .66, zt, INK, { f: LAB, a: 'center', ls: 1 });
  },
  line(app) { return 'Tonight is not over.' },
};
