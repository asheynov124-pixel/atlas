// The end of a night. Won: the word DAWN comes up out of the horizon and the paper goes white.
// Lost: black water climbs over your stall and over the word itself. Either way: one printed bill.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, clamp, lerp, rng, spl, wedge, cut, key, halftone, sprite, put, txt, measure, fit, wrap, LAB, NUM } from '../art/ink.js';
import { kit, region, press, px } from './kit.js';
import { baked, forget, cloth, lantern, rays, sandLines, girl, scarf, out, back, inn, slab, block, ribbon, memOf, keepMem, STORY } from './shore.js';
import { charm, sheet } from './props.js';
import { pick, render, mark } from '../story/select.js';
import { fmt, meta, WARES, PERK_BY_ID, BOSSES } from '../core/index.js';

// ---------- what only the event stream knows. Call once a frame with this frame's events; keep `info` for the run.
export function trackRun(info, events, v) {
  for (const e of events) {
    if (e.t === 'sale' && e.total > (info.bestTotal || 0)) { info.bestTotal = e.total; info.bestSum = e.sum ? { ...e.sum, mults: (e.sum.mults || []).map(m => ({ ...m })) } : null; info.bestRing = e.ring; info.bestSrc = e.src }
    if (e.t === 'crack') info.crackedAt = v ? v.t : 0; if (e.t === 'sale' && e.verdict !== 'cracked') info.crackedAt = null;
    if (e.t === 'bossStart') info.bossId = e.id; if (e.t === 'bossBeaten') { info.bossesBeaten = [...(info.bossesBeaten || []), e.id]; info.bossId = null }
    if (e.t === 'tollMissed') { info.had = e.had ?? e.taken; info.due = e.due }
  }
  if (v) { info.crowdPeak = max(info.crowdPeak || 1, v.crowd || 1); if (v.result && !v.result.paid) { info.had = v.result.had; info.due = v.result.due } info.crackedLast = info.crackedAt != null } return info;
}
// Everything a finished run changes, in one pure step: { profile, sand, news, memory, mem, run }
export function settle(app) {
  const r = meta.finishRun(app.profile, app.state), run = STORY.runFacts(app.v, { ...STORY.extrasOf(app.state), ...(app.runInfo || {}) }), mem = STORY.remember(memOf(app), run); r.profile.flags = { ...r.profile.flags, story: mem }; return { ...r, mem, run };
}

const S = { t0: 0 };
const CREST = [[0, 0, 0], [44, -4, 0], [66, -20, 0], [70, -42, 1], [54, -44, 0], [36, -26, 1], [38, -50, 0], [56, -60, 1], [40, -66, 0], [18, -54, 1], [26, -82, 0], [60, -98, 0], [104, -94, 0], [150, -66, 0], [198, -22, 0]];
const seaPath = (W, H, k, ph) => { const pts = [], w = 236 * k; for (let i = -1; i * w + ph < W + w; i++) for (const [x, y, s] of CREST) pts.push([i * w + ph + x * k, y * k * (i % 2 ? .8 : 1.05), s]); const x1 = pts[pts.length - 1][0]; return spl([...pts, [x1 + 9, 0, 1], [x1 + 9, H, 1], [pts[0][0], H, 1]]) };
const word = (c, s, x, y, w, sy, col, dx = 0, dy = 0) => txt(c, s, x + dx, y + dy, w / measure(c, s, 1), col, { sy });

function lay(L, won) { const H = L.H, t = L.top;
  return L.land ? { word: [56, 392, 720, 2], level: 288, k: 1.7, bill: [866, 34, 520, H - 176], btn: [866, H - 118, 520, 84], hor: 392 }
    : { word: [16, t + 146, L.W - 32, 1.5], level: t + 98, k: .84, bill: [won ? 20 : 16, t + (won ? 208 : 178), L.W - (won ? 40 : 32), H - L.bot - t - (won ? 208 : 178) - 86], btn: [16, H - L.bot - 74, L.W - 32, 58], hor: t + 146 } }

// ---------- the bill: laid out once, measured, then baked
function billRows(c, D, w, k) { // each row: [height, draw(c, y)]
  const R = [], z = 17.5 * k, ink = D.ink, sub = D.sub; const row = (h, f) => R.push([h * k, f]), rule = () => row(15, (c, y) => { c.fillStyle = ink; c.fill(cut(`0,${y + 6 * k} ${w / 2},${y + 5 * k} ${w},${y + 7 * k} ${3 * k} .5`)); c.fill(cut(`${w * .06},${y + 10 * k} ${w / 2},${y + 10.5 * k} ${w * .94},${y + 10 * k} ${1.2 * k} .5`)) });
  if (D.epi) { const f = NUM, zz = 20 * k, L = wrap(c, D.epi, zz, w, f); row(6 + L.length * 22.5, (c, y) => L.forEach((l, i) => txt(c, l, 0, y + (18 + i * 22.5) * k, zz, ink, { f }))); rule() }
  // best sale with its sum
  row(74, (c, y) => { txt(c, 'BEST SALE', 0, y + 14 * k, 14 * k, D.red, { f: LAB, ls: .8 }); if (D.what) txt(c, D.what, w, y + 14 * k, fit(c, D.what, 15 * k, w * .7, LAB, .2), ink, { f: LAB, a: 'right', ls: .2 }); const s = fmt(D.best), zz = fit(c, s, 56 * k, w); slab(c, s, 0, y + 21 * k + zz * .78 * 1.15, zz, ink, { sy: 1.15, k: k * .9 }) });
  if (D.sum) row(50, (c, y) => { const F = [[fmt(D.sum.stall, { short: true }), 'stall'], [+(+D.sum.ring).toFixed(2) + '', 'ring ' + (D.sum.ringN ?? '')], [fmt(D.sum.crowd, { short: true }), 'crowd']], M = (D.sum.mults || []).filter(m => m.x !== 1).sort((a, b) => b.x - a.x), top = M.slice(0, 1), rest = M.slice(1).reduce((a, m) => a * m.x, 1); for (const m of top) F.push([+m.x.toFixed(2) + '', m.label]); if (M.length > 1) F.push([fmt(rest, { short: true }), M.length === 2 ? M[1].label : `${M.length - 1} more`]);
    const g = 21 * k, W = F.map(f => max(measure(c, f[0], 25 * k), min(94 * k, measure(c, f[1], 13.5 * k, LAB, .1)))), tot = W.reduce((a, b) => a + b, 0) + g * (F.length - 1), q = min(1, w / tot); c.save(); c.translate(0, y + 4 * k); c.scale(q, 1); let x = 0; F.forEach((f, i) => { if (i) { const X = x + g * .42, Y = 13 * k, r = 4.6 * k; c.fillStyle = D.red; c.fill(cut(`${X - r},${Y - r} ${X},${Y} ${X + r},${Y + r} ${4 * k} .5; ${X + r},${Y - r} ${X},${Y} ${X - r},${Y + r} ${4 * k} .5`)); x += g } txt(c, f[0], x, 21 * k, 25 * k, ink, { sy: 1.08 }); txt(c, f[1], x, 38 * k, fit(c, f[1], 13.5 * k, 94 * k, LAB, .1), sub, { f: LAB, ls: .1 }); x += W[i] }); c.restore() });
  rule();
  // the build
  if (D.perks.length) { const per = D.perks.length > 14 ? 9 : 7, s = w / per / 76 * .94, rows = min(3, Math.ceil(D.perks.length / per)), h = 94 * s + 3 * k; row(20 + rows * h / k, (c, y) => { txt(c, 'WHAT YOU HUNG', 0, y + 13 * k, 14 * k, D.red, { f: LAB, ls: .8 }); txt(c, D.who, w, y + 13 * k, fit(c, D.who, 15 * k, w * .62, LAB, .2), ink, { f: LAB, a: 'right', ls: .2 }); D.perks.slice(0, per * 3).forEach((p, i) => { c.save(); c.translate((i % per) * w / per + w / per * .04, y + 19 * k + floor(i / per) * h); c.scale(s, s); if (D.won) { c.lineWidth = 3; c.strokeStyle = INK; c.beginPath(); c.moveTo(35, -3); c.lineTo(35, 10); c.stroke() } charm(c, p.id || p, 1.3, { gilded: p.gilded }); c.restore() }) }) }
  if (D.near) { const L = wrap(c, D.near, z, w, LAB, .1); row(8 + L.length * 21, (c, y) => L.forEach((l, i) => txt(c, l, 0, y + (19 + i * 21) * k, z, ink, { f: LAB, ls: .1 }))) }
  rule();
  row(44, (c, y) => { const s = '+' + fmt(D.sand), zz = 40 * k; slab(c, s, 0, y + 35 * k, zz, ink, { sy: 1.05, k: k * .7 }); const x = measure(c, s, zz) + 10 * k; txt(c, 'sand', x, y + 35 * k, 24 * k, ink, { sy: 1.05 }); c.fillStyle = GOLD[2]; c.fill(spl([[x + 74 * k, y + 37 * k, 1], [x + 98 * k, y + 28 * k, 0], [x + 118 * k, y + 14 * k, 0], [x + 140 * k, y + 27 * k, 0], [x + 170 * k, y + 37 * k, 1]])); const r = rng(5), p = new Path2D(); for (let i = 0; i < 60; i++) { const u = r() * 2 - 1, q = (1 - abs(u)) * r(); p.rect(x + (120 + u * 50) * k, y + (36 - q * 22) * k, 1.8 * k, 1.8 * k) } c.fillStyle = GOLD[4]; c.fill(p); c.fillStyle = GOLD[0]; c.fill(cut(`${x + 78 * k},${y + 36 * k} ${x + 128 * k},${y + 39 * k} ${x + 168 * k},${y + 36 * k} ${2.4 * k} .5`)) });
  for (const n of D.news.slice(0, 3)) { const L = wrap(c, n.text, z, w - 22 * k, LAB, .1); row(5 + L.length * 20, (c, y) => { c.fillStyle = D.red; c.fill(spl([[2 * k, y + 8 * k, 1], [12 * k, y + 13 * k, 1], [2 * k, y + 19 * k, 1], [5 * k, y + 13 * k, 0]])); L.forEach((l, i) => txt(c, l, 20 * k, y + (19 + i * 20) * k, z, ink, { f: LAB, ls: .1 })) }) }
  return R;
}
function bill(L, D, box) {
  const [, , w, hMax] = box, p = D.won ? 0 : L.land ? 34 : 16, c = kit.c; let k = L.land ? 1.42 : 1, R, h; for (; k > .72; k -= .03) { R = billRows(c, D, w - p * 2, k); h = R.reduce((a, r) => a + r[0], 0); if (h <= hMax - p * 2.2) break }
  h += p * 2.2; const seed = 7; return { h, s: baked('bill|' + S.id, w + 24, h + 24, c => { if (!D.won) { const q = sheet(w, h, seed, L.land ? 2.6 : 1.8, 11, 'tb'); c.save(); c.translate(5, 6); c.fillStyle = RED; c.fill(q); c.restore(); key(c, q, PALE, 1.6, INK); c.save(); c.clip(q); sandLines(c, 0, w, 0, h, BONE, BONE, 20, 1, 9); c.restore() } c.save(); c.translate(p, p * 1.1); let y = 0; for (const [rh, f] of R) { f(c, y); y += rh } c.restore() }, -8, -8) };
}

export default {
  enter(app, o = {}) {
    S.t0 = kit.t; S.id = (S.id || 0) + 1; forget('bill|'); S.left = false; const v = app.v, ov = v.over || { won: false, best: 0, perks: [], pours: {}, sand: 0 }, info = app.runInfo || {};
    let q = app.result && app.result.news ? { ...app.result, run: memOf(app).lastRun, mem: memOf(app) } : info.settled; if (!q) try { q = settle(app) } catch (e) { q = { news: [], sand: ov.sand || 0 } }
    const cause = ov.won ? 'won' : (q.run && q.run.causeOfLoss) || 'toll'; let epi = ''; try { const m = memOf(app), f = STORY.factsFor(q.mem || m, app.profile, null); f.lastRun = q.run || f.lastRun; const e = pick('epitaph.' + cause, f, m.seen, Math.random) || pick('epitaph.toll', f, m.seen, Math.random); if (e) { epi = render(e, f)[0].text; keepMem(app, { ...memOf(app), seen: mark(memOf(app).seen, e.id) }) } } catch (e) { /* no last words */ }
    const by = {}; for (const id of ov.perks || []) { const p = PERK_BY_ID[id]; if (p && STORY.BACKER_NAMES[p.backer]) by[p.backer] = (by[p.backer] || 0) + 1 } const who = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([b, n]) => `${STORY.BACKER_NAMES[b].replace(/^the /, 'The ')} ${n}`).join(', ');
    const total = (ov.bigSale && ov.bigSale.total) || +ov.bigSale || info.bestTotal || 0, sum = info.bestSum && abs(info.bestSum.total / (total || 1) - 1) < .02 ? info.bestSum : null, ware = sum && (WARES.find ? WARES.find(x => x.id === sum.ware) : WARES[sum.ware]), m = ov.missing;
    const boss = !ov.won && (info.bossId || (v.boss && v.boss.id)), bn = boss && (BOSSES.find(b => b.id === boss) || {}).name, leg = (ov.leg ?? 0) + 1;
    S.D = { won: !!ov.won, ink: INK, sub: '#5b5146', red: RED, epi, best: total, sum, what: ware ? ware.name : '', who: who || 'Nothing', perks: (v.perks && v.perks.length ? v.perks : ov.perks) || [], sand: q.sand ?? ov.sand, news: q.news || [], near: m && m.name ? `One more from ${STORY.BACKER_NAMES[m.backer] || 'the right hand'} and you'd have had ${m.name}.` : '', line: ov.won ? 'TWELVE TOLLS. ALL PAID.' : bn ? `TOLL ${leg} OF 12. ${bn.toUpperCase()}.` : `TOLL ${leg} OF 12` };
  },
  leave() {},
  key(app, code, down) { if (down && (code === 'Enter' || code === 'Space')) { this.go(app, 'dawn'); return true } return false },
  go(app, w) { if (S.left || kit.t - S.t0 < .6) return; if (kit.t - S.t0 < 2.4) { S.t0 = kit.t - 2.4; return } S.left = true; app.go(w) },
  draw(app, c, L, t) {
    if (!S.D) this.enter(app); const D = S.D, G = lay(L, D.won), u = kit.calm ? 99 : t - S.t0; D.won ? this.dawn(c, L, G, D, t, u) : this.sunk(c, L, G, D, t, u);
    const b = bill(L, D, G.bill), a = out((u - (D.won ? 1.5 : 1.3)) / .55), steps = floor(a * 9) / 9, x = G.bill[0], free = G.bill[3] - b.h, y = G.bill[1] + (L.land ? free * .4 : min(free * .5, 26));
    if (a > 0) { c.save(); c.translate(x, y + (D.won ? 0 : (1 - (a < 1 ? steps : 1)) * (L.H - y))); if (D.won) c.globalAlpha = 1; else { c.translate(G.bill[2] / 2, 0); c.rotate(L.land ? .012 : -.008); c.translate(-G.bill[2] / 2, 0) } if (D.won && a < 1) { c.beginPath(); c.rect(-20, -20, G.bill[2] + 40, 20 + (b.h + 20) * steps); c.clip() } put(c, b.s); c.restore() }
    const q = clamp((u - 2.3) * 4); if (q > 0) { const [bx, by, bw, bh] = G.btn, g = L.land ? 14 : 8, w1 = bw * .62; c.save(); c.translate(0, (1 - out(q)) * 160); cloth(c, 'tea', bx, by, w1 - g / 2, bh, 'The tea stall', { tap: () => this.go(app, 'dawn'), line: D.won ? INK : BONE, size: L.land ? 40 : 27 }); cloth(c, 'again', bx + w1 + g / 2, by, bw - w1 - g / 2, bh, 'Again', { face: D.won ? 'ink' : 'bone', line: D.won ? INK : INK, tap: () => this.go(app, 'begin'), size: L.land ? 40 : 27, key: 'KeyR' }); c.restore() }
    region('hurry', 0, 0, L.W, G.btn[1] - 6, { tap: () => { if (kit.t - S.t0 < 2.4 && kit.t - S.t0 > .5) S.t0 = kit.t - 2.4 }, label: '' });
  },
  // ---------- the sea comes in
  sunk(c, L, G, D, t, u) {
    const [x, y, w, sy] = G.word, k = G.k, T = floor(t * 8) / 8, rise = u < .25 ? 0 : 1 - exp(-(u - .25) * 2.6), lv = lerp(L.H + 120 * k, G.level, rise) + (kit.calm ? 0 : sin(T * 1.1) * 3 * k), full = L.H + 160;
    put(c, baked('sunkbg', L.W, L.H, c => { c.fillStyle = BONE; c.fillRect(0, 0, L.W, L.H); rays(c, x + w * .7, G.level, 40, 30, PALE); word(c, 'SUNK', x, y, w, sy, GOLD[2], 4 * k, 5 * k); word(c, 'SUNK', x, y, w, sy, INK) }));
    this.stall(c, L, G, u, t, lv);
    // the water, and the word again inside it
    const ph = kit.calm ? 0 : -((T * 26) % (472 * k)), path = seaPath(L.W + 480 * k, full, k, ph); c.save(); c.translate(-5 * k, lv + 5 * k); c.fillStyle = RED; c.lineWidth = 5 * k; c.lineJoin = 'round'; c.strokeStyle = BONE; c.stroke(path); c.fill(path); c.restore();
    c.save(); c.translate(0, lv); c.fillStyle = INK; c.fill(path); c.clip(path); c.translate(0, -lv);
    const s = baked('deep', L.W + 40, L.H + 60, c => { const r = rng(12), p = new Path2D(); for (let i = 0; i < 70; i++) { const q = r(), yy = 10 + q * L.H, l = (30 + r() * 120) * k * (.6 + q), xx = r() * L.W; wedge(p, xx - l, yy, xx, yy + (r() - .5) * 26 * k, xx + l, yy - 4, (1 + r() * 3) * k, .5) } c.fillStyle = '#4a4138'; c.fill(p) }, -20, -30); c.save(); c.translate(kit.calm ? 0 : sin(T * .8) * 9 * k, lv); put(c, s); c.restore();
    if (L.land && u > .5) { const q = out((u - .5) / 3.4); c.save(); c.translate(330 + (kit.calm ? 0 : sin(t * .7) * 5), 560 + q * 250); c.rotate(-.1 - q * .22 + (kit.calm ? 0 : sin(t * .6) * .02)); c.scale(1.5, 1.5); put(c, this.wreck()); c.restore(); c.strokeStyle = BONE; c.lineWidth = 2.4; for (let i = 0; i < 7; i++) { const v = kit.calm ? i / 7 : (t * .16 + i / 7) % 1, r = 3 + (i % 3) * 3; c.beginPath(); c.arc(430 + (i % 2) * 34 + sin(v * 9 + i) * 10, 700 - v * 260, r * min(1, v * 5), 0, TAU); c.stroke() } }
    const wd = baked('sunkw', w + 40, w * .5 + 60, c => { word(c, 'SUNK', 10, w * .5, w, sy, RED, 3 * k, 4 * k); word(c, 'SUNK', 10, w * .5, w, sy, BONE) }); const n = L.land ? 16 : 11, hh = wd.h / n; for (let i = 0; i < n; i++) { const o = kit.calm ? 0 : sin(T * 1.7 + i * .9) * 2.6 * k; c.drawImage(wd, 0, i * hh * wd.height / wd.h, wd.width, hh * wd.height / wd.h, x - 10 + o, y - w * .5 + i * hh, wd.w, hh + .6) }
    c.restore(); const za = L.land ? 28 : 15; if (u > 1) txt(c, D.line, L.land ? x : L.W - 18, L.land ? y + 74 : L.top + 170, za, L.land ? BONE : BONE, { f: LAB, ls: .8, a: L.land ? 'left' : 'right' });
    this.light(c, L, G, u, t, lv);
  },
  stall(c, L, G, u, t, lv) { const k = L.land ? 1.9 : .8, x = L.land ? 330 : L.W * .3, y = L.land ? 830 : L.H - 160; if (lv < y - 260 * k) return; c.save(); c.translate(x, y); c.scale(k, k); put(c, this.wreck()); c.restore() },
  wreck() { return baked('wreckstall', 330, 300, c => { key(c, spl('96,0! 100,-150 92,-262! 104,-264! 114,-150 116,0!'), INK, 3); key(c, spl('-110,-236! 100,-256! 100,-246! -110,-226!'), INK, 2.4); key(c, spl('-104,-228! 90,-246! 96,-190 88,-150! 60,-158 30,-140! 0,-154 -30,-138! -60,-150 -100,-132! -96,-180'), RED, 3); c.fillStyle = RED2; c.fill(cut('-60,-228 -52,-190 -66,-150 9 .5; 10,-236 20,-200 6,-154 10 .5; 60,-240 70,-200 58,-164 8 .5')); key(c, spl('-140,-64! 130,-72! 132,-44! -138,-38!'), INK, 3); key(c, spl('-110,-40! -96,-40! -90,0! -112,0!'), INK, 3); key(c, spl('70,-46! 86,-46! 92,0! 72,0!'), INK, 3); key(c, spl('-34,-66! -36,-100 -22,-116 -20,-134! -6,-134! -4,-116 10,-100 8,-68!'), BONE, 3, INK) }, -170, -280) },
  light(c, L, G, u, t, lv) { // the lamp goes last
    const s = L.land ? 3.4 : 1.7, x = L.land ? 760 : L.W - 40, bob = kit.calm ? 0 : sin(t * 2.1) * 3 * s, y0 = L.land ? 60 : L.top + 14, on = u < 2.9, y = min(lv - 16 * s, L.land ? 690 : L.H - 260) + bob; c.save(); c.translate(x, L.land ? max(y, 640) : y); c.rotate((kit.calm ? 0 : sin(t * 1.6) * .16) - .1); lantern(c, 0, -20 * s, s, on ? 1 - clamp((u - 2.2) / .7) * .6 : 0, t, INK, BONE); c.restore() },
  // ---------- the paper goes white
  dawn(c, L, G, D, t, u) {
    const [x, y, w, sy] = G.word, k = L.land ? 1.7 : 1, h = G.hor, a = out((u - .2) / 1.3), T = floor(t * 8) / 8;
    c.fillStyle = '#0F0C0B'; c.fillRect(0, 0, L.W, L.H); const up = h * a + 40 * a, dn = (L.H - h) * a + 40 * a;
    if (a < 1) { c.fillStyle = BONE; c.fill(sawBand(L.W, h, up + 22 * k, dn + 22 * k, k, 4)); } c.fillStyle = PALE; c.fill(sawBand(L.W, h, up, dn, k, 9)); if (a <= 0) return;
    const rise = out((u - .5) / 1.1); c.save(); c.beginPath(); c.rect(0, 0, L.W, h); c.clip(); c.translate(0, (1 - rise) * w * .5); word(c, 'DAWN', x, y + 9 * k, w, sy, GOLD[2], 4 * k, 5 * k); word(c, 'DAWN', x, y + 9 * k, w, sy, GOLD[3], 2.6 * k, 3 * k); word(c, 'DAWN', x, y + 9 * k, w, sy, INK); c.restore();
    c.fillStyle = INK; c.fill(cut(L.land ? `-60,${h} 400,${h - 1} 846,${h + 1} 6 .4` : `-20,${h} ${L.W * .5},${h - 1} ${L.W + 20},${h + 1} 3.4 .5`));
    // its likeness in the last of the water
    const wd = baked('dawnw', w + 20, w * .6, c => { c.save(); c.scale(1, -1); word(c, 'DAWN', 0, 0, w, sy, INK); c.restore() }), n = L.land ? 14 : 4, st = L.land ? 13 : 7; for (let i = 0; i < n; i++) { const q = i / n, o = kit.calm ? 0 : sin(T * 1.3 + i * 1.3) * (2 + i * .8) * k, hh = st * (1 - q) * .8 * rise; if (hh > .5) c.drawImage(wd, 0, (4 + i * st * 1.7) * wd.height / wd.h, wd.width, hh * wd.height / wd.h, x + o, h + 6 * k + i * st, wd.w, hh) }
    if (L.land) { // the last customer walks home
      c.save(); c.translate(250, 800); c.scale(1.25, 1.25); c.fillStyle = DUSK; c.fill(spl('-20,2! 40,-6 200,26! 300,34! 160,22 30,12!')); put(c, baked('girl', 200, 236, c => girl(c), -100, -224, 1.25)); scarf(c, t, 120); c.restore(); if (u > 1.4) block(c, D.line, 420, 700, 34, 360, RED, { f: LAB, ls: .8 }) } else if (u > 1.4) txt(c, D.line, 18, h + 48, 15, RED, { f: LAB, ls: .8 });
  },
};
// the tongue of light: laps like a tide, cusps between
const sawBand = (W, h, up, dn, k, seed) => { const r = rng(seed), p = [], n = 5, z = q => 34 * k * min(1, q / 80); let x = -30; const top = [], bot = []; for (let i = 0; i < n; i++) { const w = (W + 60) / n, a = z(up) * (.5 + r()), b = z(dn) * (.5 + r()); top.push([x, h - up + a * .3, 1], [x + w * .3, h - up - a * .8, 0], [x + w * .72, h - up - a, 0]); bot.push([x, h + dn - b * .3, 1], [x + w * .34, h + dn + b, 0], [x + w * .74, h + dn + b * .7, 0]); x += w } top.push([x, h - up, 1]); bot.push([x, h + dn, 1]); return spl([...top, ...bot.reverse()]) };
