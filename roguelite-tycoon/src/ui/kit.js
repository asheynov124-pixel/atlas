// Canvas, layout units, immediate-mode touch regions, keys, tweens. No game knowledge in here.
import { clamp, min, max, round, rng, floor, lerp, exp, mk, starved } from '../art/ink.js';

export const kit = {
  // Layout in design units. Portrait: W is about 390. Landscape: H is 900 (W >= 1100). Draw everything in these units.
  L: { W: 390, H: 844, land: false, top: 0, bot: 0, U: 1, DPR: 2 },
  bg: null, c: null, cv: null, gen: 0, // gen increases on every resize: rebake sprites when it changes
  t: 0, dt: 0, calm: false, sized: false, thin: 1, // thin < 1: print smaller, because the phone ran out of picture memory
  regions: [], prev: [], anim: new Map(), pointer: { x: -1, y: -1, down: false, id: null }, grab: null, focus: null, usedKeys: false,
  onAnyInput: null, // called on first gesture of each press (unlock audio here)
  onKey: null,      // (code, down, ev) => true if handled by the current screen
};
const K = kit;
const $ = id => document.getElementById(id);

export function initKit() {
  K.bgv = $('bg'); K.cv = $('main'); K.gv = $('grain');
  K.bg = K.bgv.getContext('2d'); K.c = K.cv.getContext('2d');
  K.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  resize(); let z; setInterval(() => { if (innerWidth !== K.vw || innerHeight !== K.vh) resize() }, 400); const later = () => { clearTimeout(z); z = setTimeout(resize, 80) };
  addEventListener('resize', later); addEventListener('orientationchange', later);
  const at = e => { K.pointer.x = e.clientX / K.L.U; K.pointer.y = e.clientY / K.L.U };
  K.cv.addEventListener('pointerdown', e => {
    if (K.pointer.id !== null) return; e.preventDefault(); at(e); K.usedKeys = false; K.focus = null;
    K.pointer.id = e.pointerId; K.pointer.down = true; try { K.cv.setPointerCapture(e.pointerId) } catch {}
    K.onAnyInput && K.onAnyInput(); const r = hitAt(K.pointer.x, K.pointer.y);
    if (r) { K.grab = { id: r.id, r, x0: K.pointer.x, y0: K.pointer.y, x: K.pointer.x, y: K.pointer.y, t: e.timeStamp, inside: true }; r.down && r.down(ev(e)) }
  });
  K.cv.addEventListener('pointermove', e => {
    if (K.pointer.id !== null && e.pointerId !== K.pointer.id) return; at(e);
    const g = K.grab; if (g) { g.x = K.pointer.x; g.y = K.pointer.y; const r = live(g.id) || g.r; g.inside = has(r, g.x, g.y, 14); r.move && r.move(ev(e)) }
  });
  const up = (e, lost) => {
    if (e.pointerId !== K.pointer.id) return; at(e); K.pointer.id = null; K.pointer.down = false;
    const g = K.grab; K.grab = null; if (!g) return; const r = live(g.id) || g.r;
    if (lost) { r.cancel ? r.cancel(ev(e, g)) : r.up && r.up(ev(e, g)); return }
    r.up && r.up(ev(e, g)); if (r.tap && !r.off && has(r, K.pointer.x, K.pointer.y, 14)) r.tap(ev(e, g));
  };
  K.cv.addEventListener('pointerup', e => up(e, false)); K.cv.addEventListener('pointercancel', e => up(e, true));
  K.cv.addEventListener('wheel', e => { e.preventDefault(); const r = hitAt(e.clientX / K.L.U, e.clientY / K.L.U, 'wheel'); r && r.wheel(e.deltaY / K.L.U) }, { passive: false });
  addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
  addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey) return; if (!e.repeat) K.onAnyInput && K.onAnyInput(); if (key(e, true)) e.preventDefault() });
  addEventListener('keyup', e => { if (key(e, false)) e.preventDefault() });
  grain();
}
const ev = (e, g = K.grab) => ({ t: e.timeStamp, x: K.pointer.x, y: K.pointer.y, x0: g ? g.x0 : K.pointer.x, y0: g ? g.y0 : K.pointer.y, held: g ? e.timeStamp - g.t : 0 });
const has = (r, x, y, pad = 0) => x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
const live = id => K.prev.find(r => r.id === id);
function hitAt(x, y, need) { for (let i = K.prev.length - 1; i >= 0; i--) { const r = K.prev[i]; if (need && !r[need]) { if (r.block && has(r, x, y)) return null; continue } if (has(r, x, y)) return r } return null }
function key(e, down) {
  if (K.onKey && K.onKey(e.code, down, e)) return true;
  if (e.code === 'Tab' || e.code.startsWith('Arrow')) { if (down) { const f = K.prev.filter(r => r.tap && !r.off); if (!f.length) return true; K.usedKeys = true;
      let i = f.findIndex(r => r.id === K.focus); const d = (e.code === 'ArrowLeft' || e.code === 'ArrowUp' || (e.code === 'Tab' && e.shiftKey)) ? -1 : 1; i = i < 0 ? (d > 0 ? 0 : f.length - 1) : (i + d + f.length) % f.length; K.focus = f[i].id; K.say(f[i].label || '') } return true }
  if ((e.code === 'Enter' || e.code === 'Space') && K.focus && down && !e.repeat) { const r = live(K.focus); if (r && r.tap && !r.off) { bump(r.id); r.tap({ t: e.timeStamp, x: r.x + r.w / 2, y: r.y + r.h / 2, key: true }); return true } }
  if (down && !e.repeat) { const r = [...K.prev].reverse().find(r => r.key && (Array.isArray(r.key) ? r.key.includes(e.code) : r.key === e.code) && !r.off && r.tap); if (r) { bump(r.id); r.tap({ t: e.timeStamp, x: r.x + r.w / 2, y: r.y + r.h / 2, key: true }); return true } }
  return e.code === 'Space';
}
// Register a touch region for this frame. Later ones lie on top.
// o: {tap, down, up, move, cancel, wheel, key:'KeyB'|[...], label:'spoken name', off:bool, block:bool (swallow touches behind)}
export function region(id, x, y, w, h, o = {}) { K.regions.push({ id, x, y, w, h, ...o }) }
export const held = id => !!(K.grab && K.grab.id === id && K.grab.inside);
export const focused = id => K.usedKeys && K.focus === id;
export const hover = id => { if (K.pointer.x < 0) return false; const r = hitAt(K.pointer.x, K.pointer.y); return !!r && r.id === id };
// 0..1 smoothed press amount for a region (1 = fully pushed). Use it to sink and squash things under the thumb.
export function press(id) { const k = 'p:' + id; let v = K.anim.get(k) || 0; v = lerp(v, held(id) ? 1 : 0, 1 - exp(-K.dt * 28)); K.anim.set(k, v); return v }
// A value that springs towards its target. ease('id', target, speed)
export function ease(id, target, speed = 12) { let v = K.anim.get(id); if (v === undefined) v = target; v = lerp(v, target, 1 - exp(-K.dt * speed)); if (Math.abs(v - target) < 1e-3) v = target; K.anim.set(id, v); return v }
export const setEase = (id, v) => K.anim.set(id, v);
// One-shot pulses: bump('money'); then pulse('money') runs 1 -> 0
export function bump(id, v = 1) { K.anim.set('b:' + id, v) }
export function pulse(id, decay = 6) { let v = K.anim.get('b:' + id) || 0; if (v > 0) { v *= exp(-K.dt * decay); if (v < .002) v = 0; K.anim.set('b:' + id, v) } return v }
K.say = s => { const l = $('live'); if (l && s) l.textContent = s };
export function beginFrame(ms) { const t = ms / 1000; K.dt = min(.05, max(0, t - K.t)) || .016; K.t = t; K.prev = K.regions; K.regions = []; const c = K.c, k = K.L.U * K.L.DPR; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, K.cv.width, K.cv.height); c.setTransform(k, 0, 0, k, 0, 0) }
export function endFrame() { const live = K.regions; if (K.grab && !live.some(r => r.id === K.grab.id)) { const g = K.grab; if (g.r.cancel) g.r.cancel({}); K.grab = null } K.prev = live;K.regions = live.slice(); }
// Sprite scale for something drawn at k design units per local unit
export const px = (k = 1) => K.L.U * K.L.DPR * k;
/** Print everything again at a smaller scale. False when it is as small as it goes. */
K.shrink = () => { if (K.thin <= .5) return false; K.thin = K.thin > .75 ? .75 : .5; resize(); return true };
// After an error: drop whatever clips, moves and saves the broken picture left behind.
export function mend() { const c = K.c, k = K.L.U * K.L.DPR; for (let i = 0; i < 40; i++) c.restore(); c.setTransform(k, 0, 0, k, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over' }
function resize() {
  const vw = K.vw = innerWidth, vh = K.vh = innerHeight, land = vw / vh > .82; K.sized = vw > 99 && vh > 99; if (!K.sized) return; // an app may open the page in a box of no size and grow it later
  let DPR = min(devicePixelRatio || 1, 2); if (vw > 1000) DPR = min(max(DPR, 1), 1.5); DPR *= K.thin;
  const cs = getComputedStyle(document.documentElement), it = parseFloat(cs.getPropertyValue('--t')) || 0, ib = parseFloat(cs.getPropertyValue('--b')) || 0;
  let W, H; if (land) { H = 900; W = max(1100, 900 * vw / vh); if (900 * vw / vh < 1100) H = 1100 * vh / vw } else { W = max(390, 694 * vw / vh); H = W * vh / vw }
  const U = vw / W; for (const c of [K.bgv, K.cv, K.gv]) { c.width = round(vw * DPR); c.height = round(vh * DPR) }
  K.L = { W, H, land, U, DPR, top: land ? 0 : max(it / U + 6, H / W > 2 ? 40 : 8), bot: land ? 0 : max(ib / U, H / W > 2 ? 22 : 0) };
  K.gen++; if (K.ready) grain();
}
function grain() { K.ready = true; const c = K.gv.getContext('2d'), w = K.gv.width, h = K.gv.height, T = 640; if (!grain.t) { const n0 = starved.n, [t, x] = mk(T, T), im = x.createImageData(T, T), d = im.data, r = rng(3), lo = []; for (let i = 0; i < 1681; i++) lo.push(r());
    const nz = (a, b) => { const i = floor(a), j = floor(b), s = q => q * q * (3 - 2 * q), f = s(a - i), e = s(b - j), v = (p, q) => lo[(q % 40) * 41 + p % 40]; return lerp(lerp(v(i, j), v(i + 1, j), f), lerp(v(i, j + 1), v(i + 1, j + 1), f), e) };
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const n = nz(i / 16, j / 16) * .6 + nz(i / 4 % 40, j / 4 % 40) * .4, k = (j * T + i) * 4, a = r(); if (a < .004 + .24 * Math.pow(max(0, n - .42), 1.5)) { d[k] = 238; d[k + 1] = 231; d[k + 2] = 215; d[k + 3] = 70 + r() * 110 } else if (a > .985) { d[k] = 70; d[k + 1] = 50; d[k + 2] = 30; d[k + 3] = 26 + r() * 26 } }
    x.putImageData(im, 0, 0); x.strokeStyle = 'rgba(90,70,45,.16)'; x.lineWidth = .8; for (let i = 0; i < 70; i++) { const X = r() * T, Y = r() * T; x.beginPath(); x.moveTo(X, Y); x.quadraticCurveTo(X + r() * 14 - 7, Y + r() * 14 - 7, X + r() * 26 - 13, Y + r() * 26 - 13); x.stroke() } if (starved.n > n0) return; /* no grain this time; the smaller print tries again */ grain.t = t }
  c.clearRect(0, 0, w, h); c.fillStyle = c.createPattern(grain.t, 'repeat'); c.fillRect(0, 0, w, h) }
