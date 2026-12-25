// The six who come to close you down. Each is a poster first, then a weight behind your mast, then two halves of torn paper.
//   bosses.on(event, app)            feed every core event
//   bosses.stage(c, L, t, v, dt)     the presence. Draw after the crowd and before the mast
//   bosses.over(c, L, t, dt)         entrance and defeat, full screen. Draw last, over numbers and banners
//   bosses.busy                      true while a poster covers the stage
import { BONE, PALE, INK, RED, PI, sin, cos, min, max, clamp, lerp, floor, exp, key, spl, cut, NUM, LAB } from './ink.js';
import { kit, px } from '../ui/kit.js';
import { shelf, clearShelf, block, ratio, torn, slam, out3, lay, jolt } from './bosses/bits.js';
import { WARE_ART } from './wares.js';
import * as buyer from './bosses/buyer.js';
import * as glut from './bosses/glut.js';
import * as folded from './bosses/folded.js';
import * as damp from './bosses/damp.js';
import * as calling from './bosses/calling.js';
import * as opposite from './bosses/opposite.js';

export const ART = { glut, folded, damp, calling, opposite, buyer };
const LAST = { glut: ['SOLD', 'OUT'], folded: ['BACK TO', 'WORK'], damp: ['DRIED', 'OUT'], calling: ['ALL', 'SQUARE'], opposite: ['UNDER ONE', 'ROOF'], buyer: ['NOT', 'FOR SALE'] };
const SHOW = 2.1, TEAR = .42, FALL = 1.75; // seconds

// ---------- memory of one visit: eased numbers, a flinch, an arrival
const mem = () => { const E = {}; let dt = 0; return { in: 0, hit: 0, a: 0, tick(d) { dt = d; this.a += d; this.in = out3(this.a / .5); this.hit = max(0, this.hit - d * 1.9) }, ease(k, to, r = 6) { const v = E[k]; return E[k] = v === undefined ? to : v + (to - v) * (1 - exp(-r * dt)) }, set(k, v) { E[k] = v } } };
let M = mem(), who = null, show = null, snap = null;

// a photograph of the finished poster, so it can be torn
function photo(id, L, word) {
  const cv = document.createElement('canvas'), S = min(px(), 2); cv.width = Math.ceil(L.W * S); cv.height = Math.ceil(L.H * S); const x = cv.getContext('2d'); x.setTransform(S, 0, 0, S, 0, 0); ART[id].poster(x, L, 2.6); if (word) { x.save(); stampWord(x, L, word, 1); x.restore() } return cv;
}
function stampWord(c, L, [a, b], q) {
  const { W, H, land } = L, w = land ? W * .56 : W - 34, z = land ? 1.7 : 1, h = land ? 170 : 92, p = 16 * z, H2 = h * 2 + p * 3; c.translate(W / 2, H * (land ? .5 : .46)); c.rotate(-.11); c.scale(q, q); c.translate(-w / 2, -H2 / 2);
  key(c, spl(`${-p * .6},4! ${w * .5},-6 ${w + p * .6},3! ${w + p * .3},${H2 * .5} ${w + p * .7},${H2 + 3}! ${w * .5},${H2 - 4} ${-p * .7},${H2 + 2}! ${-p * .3},${H2 * .5}`), PALE, 6 * z, INK);
  c.lineWidth = 3 * z; c.strokeStyle = RED; c.strokeRect(p * .1, p * .55, w - p * .2, H2 - p * 1.1);
  const row = (s, y) => { const r = min(w - p * 2, ratio(c, s) * h * 1.25); block(c, s, (w - r) / 2, y, r, h, RED) }; row(a, p * 1.35); row(b, p * 1.75 + h);
}

function drawTorn(c, L, im, u) { // u 0..1: the halves part and fall
  const { W, H } = L, e = u * u, line = (sg) => { const p = torn(0, 0, sg > 0 ? .32 : .32 + PI, max(W, H) * 1.1, 4, L.land ? 1.6 : 1); return p };
  for (const s of [1, -1]) { c.save(); const dx = s * e * W * .30, dy = e * H * (s > 0 ? 1.25 : 1.05) + e * 60; c.translate(W / 2 + dx, H / 2 + dy); c.rotate(s * e * .5); const p = line(s); c.lineWidth = L.land ? 22 : 13; c.lineJoin = 'round'; c.save(); c.beginPath(); c.rect(-W / 2, -H / 2, W, H); c.clip(); c.strokeStyle = PALE; c.stroke(p); c.clip(p); c.drawImage(im, -W / 2, -H / 2, W, H); c.restore(); c.restore() }
}

export const bosses = {
  get busy() { return !!show }, get showing() { return show && show.kind }, skip() { if (show && show.kind === 'in' && show.t < SHOW) show.t = SHOW },
  /** Bake a poster ahead of time, in small bites. Called by itself on bossNamed. */
  warm(id) { if (!ART[id] || typeof document === 'undefined') return; const L = kit.L; let i = 0; const c = document.createElement('canvas').getContext('2d'), step = () => { if (kit.L !== L || i > 5) return; try { ART[id].poster(c, L, [.04, .3, .55, .8, 1.3, 2][i]) } catch { /* fonts not in yet */ } i++; setTimeout(step, 60) }; setTimeout(step, 30) },
  on(e) {
    const id = e.id; if (e.t === 'bossNamed') bosses.warm(id);
    else if (e.t === 'bossStart' && ART[id]) { M = mem(); who = id; show = { id, kind: 'in', t: 0 } }
    else if (e.t === 'bossBeaten' && ART[id]) { show = { id, kind: 'out', t: 0 }; snap = null }
    else if (e.t === 'bossLost') { who = null }
    else if (e.t === 'bossAct' || e.t === 'bossPhase') M.hit = 1;
    else if (e.t === 'sale' && who === 'glut') M.hit = max(M.hit, .5);
  },
  stage(c, L, t, v, dt = kit.dt || .016) { const b = v && v.boss; if (!b || !ART[b.id]) { if (!show) who = null; return } if (who !== b.id) { who = b.id; M = mem() } if (show && show.kind === 'in' && show.t < SHOW - .1) return; M.tick(min(dt, .1)); c.save(); ART[b.id].stage(c, L, t, b, M); c.restore() },
  over(c, L, t, dt) {
    if (!show) return; const s = show, d = min(dt, .1); s.t += d; const { W, H } = L;
    if (s.kind === 'in') {
      if (s.t < SHOW) { const [jx, jy] = jolt(s.t - .02, L.land ? 12 : 7); c.save(); if (s.t < .16 && !kit.calm) { const k = lerp(1.12, 1, s.t / .16); c.translate(W / 2, H / 2); c.scale(k, k); c.translate(-W / 2, -H / 2) } c.translate(jx, jy); ART[s.id].poster(c, L, s.t); c.restore(); return }
      if (!s.im) s.im = photo(s.id, L); const u = (s.t - SHOW) / TEAR; if (u >= 1) { show = null; return } drawTorn(c, L, s.im, u); return;
    }
    // beaten: the poster comes back, gets stamped, and comes down in two
    const word = LAST[s.id]; if (s.t < .75) { ART[s.id].poster(c, L, 2.6); const a = s.t - .2; if (a > 0) { const [jx, jy] = jolt(a - .1, L.land ? 14 : 8); c.save(); c.translate(jx, jy); stampWord(c, L, word, slam(a, .12, 2.2)); c.restore() } return }
    if (!s.im) s.im = photo(s.id, L, word); if (s.t < FALL - .5) { c.drawImage(s.im, 0, 0, W, H); return } const u = (s.t - FALL + .5) / .5; if (u >= 1) { show = null; who = null; clearShelf(s.id === 'opposite' ? 'opp' : s.id); return } drawTorn(c, L, s.im, u);
  },
};
glut.setWare && glut.setWare(c => { if (WARE_ART[bosses.ware]) WARE_ART[bosses.ware].icon(c) });

// ---------- the shape docs/UI.md asked for, for anyone who calls one boss directly
export const BOSS_ART = Object.fromEntries(Object.keys(ART).map(id => [id, { bake() { bosses.warm(id) }, draw(c, L, t, b) { bosses.stage(c, L, t, { boss: b || { id, data: {} } }) }, poster(c, L = kit.L, a = 2) { ART[id].poster(c, L, a) } }]));
