// The draft: a backer leans over the hoarding and talks; three handbills are nailed to it. Tap one and it tears off.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, NUM, LAB, sin, cos, PI, min, max, abs, floor, round, clamp, lerp, ease as smooth, rng, exp, spl, cut, wedge, key, halftone, sprite, put, txt, measure, wrap, fit } from '../art/ink.js';
import { kit, region, press, hover, focused, ease, setEase, bump, pulse, px } from './kit.js';
import { inks, drawBacker, drawHead, charm, sheet, plank, grainLines, nail, pearl, rays, rule, star, woodLines, woodType, woodH, para, cached, board, tallOf } from './props.js';

const S = { on: 0, ids: '', born: [], pick: -1, pt: 0, look: null, lt: 0, say: '', sayT: 0, who: '', sent: false, mood: 'idle', moodT: 0, old: null, oldT: 0, bg: null, bgk: '', bills: new Map(), slam: 0 };
const NAME = { brack: 'BRACK, STORM-CATCHER', lees: 'GRANDMOTHER LEES', pimodd: 'PIM AND ODD', crake: 'CRAKE', tam: 'TAM NOBODY', oriel: 'ORIEL', hare: 'THE HARE' };
const SHORT = { brack: 'BRACK', lees: 'LEES', pimodd: 'PIM AND ODD', crake: 'CRAKE', tam: 'TAM', oriel: 'ORIEL', hare: 'THE HARE' };
const NAIL_IN = .13, STAGGER = .14, TEAR = .78;

// ---------- where everything goes
function layout(L, n) {
  const { W, H, land } = L;
  if (!land) {
    const foot = H - L.bot - 8, btn = 50, rail = 58, railY = foot - btn - 8 - rail, tall = clamp((H - L.top) * (H < 760 ? .44 : .405), 264, 352), by = railY - 10 - tall, fence = by + 22;
    const g = 7, bw = min(n < 3 ? 168 : 132, (W - 14 - g * (n - 1)) / max(n, 2)), x0 = (W - bw * n - g * (n - 1)) / 2;
    return { fence, bills: Array.from({ length: n }, (_, i) => ({ x: x0 + i * (bw + g), y: by + [5, 0, 7][i % 3], w: bw, h: tall - [5, 0, 7][i % 3], tilt: [-.012, .008, .016][i % 3] })),
      rail: { x: 0, y: railY, w: W, h: rail, k: .54 }, btns: { y: foot - btn, h: btn, x: 10, w: W - 20 }, speech: { x: 16, y: L.top + 14, w: W - 32, z: 32, zmin: 23, max: 3 },
      fig: { x: W + 6, s: clamp((fence - L.top - 78) / 385, .62, 1), top: L.top + 104 } };
  }
  const foot = H - 22, btn = 70, rail = 96, railY = foot - rail, by = 226, tall = railY - 26 - by, fence = 372;
  const area = min(980, W * .64), g = 22, bw = min(300, (area - 50 - g * 2) / 3), x0 = 48;
  const right = x0 + bw * 3 + g * 2; return { fence, gapX: right - 20, lowF: 660, bills: Array.from({ length: n }, (_, i) => ({ x: x0 + i * (bw + g), y: by + [8, 0, 12][i % 3], w: bw, h: tall - [8, 0, 12][i % 3], tilt: [-.012, .007, .015][i % 3] })),
    rail: { x: 0, y: railY, w: right + 6, h: rail, k: .92 }, btns: { y: H - 196, h: 74, x: right + 40, w: W - right - 76, stack: true }, speech: { x: 48, y: 40, w: min(790, W * .56), z: 58, zmin: 38, max: 3 },
    fig: { x: W + 10, s: clamp((W - x0 - bw * 3 - g * 2 + 150) / 430, 1.05, 1.42), top: 34 } };
}

// ---------- the still plate: paper, burst, hoarding
function plate(L, lay, act) {
  const k = [kit.gen, act, lay.fence | 0].join(); if (S.bgk === k) return S.bg; S.bgk = k; const I = inks(act), { W, H, land } = L, m = land ? 1.7 : 1;
  return S.bg = sprite(W, H, px(), c => {
    c.fillStyle = I.paper; c.fillRect(0, 0, W, H);
    const fx = lay.fig.x - 395 * lay.fig.s, fy = lay.fig.top + 300 * lay.fig.s; // the mouth: the burst is the voice
    rays(c, fx, fy, 30 * m, 34, 2400, I.light, .27, .05);
    c.strokeStyle = I.shade; c.lineWidth = 1.3 * m; for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(fx, fy, (70 + i * i * 6 + i * 30) * m, 0, TAU); c.stroke() }
    const F = lay.fence;
    halftone(c, null, [0, F - 230 * m, W, F], 7 * m * I.dot, .42, act === 3 ? I.shade2 : I.shade2, (x, y) => clamp((y - (F - 190 * m)) / (190 * m)) * .5 * clamp(1 - x / W * 1.25));
    // the sea, listening over the fence
    const wv = new Path2D(), ln = new Path2D(), r = rng(5), sc = land ? 1.35 : .62;
    let p = [[-40, F + 40, 1], [-40, F - 26 * sc, 1]]; for (let x = -60 * sc, i = 0; x < (land ? lay.gapX - 120 : W + 60); i++) { const st = (92 + 46 * sin(i * 2.7)) * sc, h = st * (.74 + .16 * sin(i * 1.9 + 1)), y = F - (16 + 12 * sin(i * 1.3)) * sc, X = u => x + u * st, Y = v => y - h * v;
      p.push([X(0), y + 6, 0], [X(.22), Y(.26), 0], [X(.42), Y(.66), 0], [X(.62), Y(.95), 0], [X(.84), Y(1.05), 0], [X(1.06), Y(.95), 0], [X(1.2), Y(.74), 0], [X(1.28), Y(.4), 1], [X(1.17), Y(.62), 0], [X(1.15), Y(.46), 1], [X(1.08), Y(.7), 0], [X(1.05), Y(.58), 1], [X(.96), Y(.75), 0], [X(.8), Y(.7), 0], [X(.7), Y(.48), 0], [X(.74), Y(.2), 0], [X(.92), Y(-.04), 0], [X(1.1), y + 5, 0]);
      wedge(ln, X(.06), Y(-.1), X(.4), Y(.34), X(.68), Y(.86), 2.8 * sc, .6); wedge(ln, X(.16), Y(-.2), X(.44), Y(.18), X(.6), Y(.6), 2.3 * sc, .6); wedge(ln, X(.72), Y(.92), X(1), Y(1), X(1.17), Y(.7), 2 * sc, .4); x += st * 1.24 }
    { const e = land ? lay.gapX : W + 60; p.push([e, F - 10, 1], [e, F + 40, 1]) } spl(p, true, wv, .42); c.fillStyle = I.ink; c.fill(wv); c.fillStyle = I.neg; c.fill(ln);
  });
}
function fence(L, lay, act) {
  const I = inks(act), { W, H, land } = L, F = lay.fence;
  cached(kit.c, 'fence' + act + '|' + F + '|' + W, W, H - F + 40, 0, F - 40, c => {
    c.translate(0, 40); const low = x => land && x > lay.gapX ? lay.lowF - F : 0, n = land ? 13 : 7, bw = W / n, r = rng(31), col = act === 3 ? '#0B0908' : INK, gr = act === 3 ? '#3c332b' : '#4d443a';
    for (let i = 0; i < n; i++) { const x = i * bw, t = (r() - .5) * (land ? 26 : 15) + low(x), s = (r() - .5) * 10, b = spl(`${x + .5},${t + s}! ${x + bw * .5},${t - 3} ${x + bw - 1.5},${t - s * .5}! ${x + bw - 1.5},${H - F + 10}! ${x + .5},${H - F + 10}!`);
      key(c, b, col, land ? 3 : 2.2, act === 3 ? BONE : I.paper) }
    for (let i = 0; i < n; i++) { const x = i * bw; c.save(); c.beginPath(); c.rect(x + 1, -20, bw - 2, H); c.clip(); c.fillStyle = gr; const g = new Path2D(), kx = x + bw * (.3 + r() * .4), ky = low(x) + 60 + r() * (H - F - 160 - low(x));
      for (let j = 0; j < 7; j++) { const gx = x + bw * (.1 + j * .13); wedge(g, gx, low(x) + 6 + r() * 30, gx + (r() - .5) * 8, (H - F) * .5, gx + (r() - .5) * 6, H - F - r() * 60, 1.3 + r() * 1.6, .3 + r() * .4) }
      for (let j = 0; j < 3; j++) { wedge(g, kx - 7 - j * 4, ky - 26 - j * 9, kx - 15 - j * 6, ky, kx - 6 - j * 4, ky + 26 + j * 9, 2, .5); wedge(g, kx + 7 + j * 4, ky - 26 - j * 9, kx + 15 + j * 6, ky, kx + 6 + j * 4, ky + 26 + j * 9, 2, .5) } c.fill(g); c.beginPath(); c.ellipse(kx, ky, 4, 7, .2, 0, TAU); c.fill(); c.restore();
      c.fillStyle = I.paper; if (x) c.fill(cut(`${x - .6},${low(x) + 2} ${x - .6},${low(x) + 90} ${x - .4},${low(x) + (land ? 330 : 190)} ${land ? 4 : 2.6} .05`)); c.fillStyle = gr; if (x) c.fillRect(x - .9, low(x), land ? 1.8 : 1.2, H) }
    // ghosts of older bills
    c.fillStyle = gr; for (let i = 0; i < (land ? 9 : 5); i++) { c.save(); { const x = r() * W; c.translate(x, low(x) + 40 + r() * (H - F - 130 - low(x))) } c.rotate((r() - .5) * .5); c.fill(sheet(16 + r() * 26, 10 + r() * 16, i + 40, 4, 6)); c.restore() }
  });
}

// ---------- a handbill. Print treatment tells you how rare it is.
const LOOK = card => card.pact ? 'pact' : ['one', 'red', 'black'][clamp(card.rarity || 0, 0, 2)];
function measureBill(card, w, h, land) {
  const m = (land ? 20 : 9) + (LOOK(card) === 'black' ? (land ? 8 : 5) : 0), iw = w - m * 2, foot = land ? 34 : 21, sy = 1.32; let z = land ? 31 : 23, zmin = land ? 21 : 15.5, zmax = land ? 104 : 47, best;
  for (let i = 0; i < 60; i++) {
    const lines = wrap(kit.c, card.text, z, iw, LAB, .1), lh = z * (land ? 1.08 : 1.05), th = lines.length * lh, L = woodLines(card.name, iw, zmax, sy), nh = woodH(L), left = h - m * 1.2 - foot - th - nh - (land ? 46 : 25), cs = left / 96;
    best = { m, iw, z, lh, lines, th, L, nh, sy, cs: clamp(cs, .42, land ? 2.35 : 1.18), foot }; if (cs >= (land ? 1.45 : .78)) break;
    if (z > (land ? 26 : 19)) z -= .5; else if (zmax > (land ? 62 : 27)) zmax *= .93; else if (z > zmin) z -= .5; else break;
  }
  return best;
}
function bill(card, w, h, land, seed) {
  const k = [kit.gen, card.id, w | 0, h | 0].join(); let b = S.bills.get(k); if (b) return b; if (S.bills.size > 14) S.bills.clear();
  const q = measureBill(card, w, h, land), look = LOOK(card), m = q.m, u = land ? 2 : 1, chH = q.cs * 96, cx = w / 2, cy = m * .6 + chH * .56, R = min(w * .47, chH * .56);
  b = sprite(w + 16, h + 16, px(), c => {
    const paper = sheet(w, h, seed + 3, land ? 2.4 : 1.5, land ? 12 : 8), inset = land ? 7 : 4;
    c.save(); c.translate(land ? 6 : 3.4, land ? 7 : 4); c.fillStyle = 'rgba(0,0,0,1)'; c.fill(paper); c.restore(); key(c, paper, PALE, 1.2, INK); c.save(); c.clip(paper);
    const area = sheet(w - inset * 2, h - inset * 2, seed + 9, .8, 14), print = f => { c.save(); c.translate(inset + (seed % 2 ? .8 : -.6), inset); f(area); c.restore() };
    let ink = INK, off = null, small = INK, foot = INK, tone = DUSK;
    if (look === 'one') { c.fillStyle = BONE; c.fillRect(0, 0, w, h); rays(c, cx, cy, R * .2, 26, h, PALE, .26); halftone(c, null, [0, h * .62, w, h], land ? 7 : 5, .42, DUSK, (x, y) => clamp((y - h * .7) / (h * .4)) * .7) ; tone = DUSK }
    if (look === 'red') { print(a => { c.fillStyle = RED; c.fill(a) }); rays(c, cx, cy, R * .3, 22, R * 1.9, RED2, .3); ink = PALE; off = [INK, 1.6 * u, 1.9 * u]; small = BONE; foot = BONE; tone = INK }
    if (look === 'black') { print(a => { c.fillStyle = INK; c.fill(a) }); c.save(); c.beginPath(); c.rect(inset * 2, inset * 2, w - inset * 4, h); c.clip(); rays(c, cx, cy, R * .3, 20, h * .75, RED, .3); c.restore(); c.fillStyle = INK; c.fill(spl(`0,${cy + R * 1.15}! ${w * .3},${cy + R * 1.02} ${w * .7},${cy + R * 1.02} ${w},${cy + R * 1.15}! ${w},${h}! 0,${h}!`)); ink = PALE; off = [RED, 1.6 * u, 1.9 * u]; small = BONE; foot = BONE; tone = INK }
    if (look === 'pact') { print(a => { c.fillStyle = INK; c.fill(a); c.save(); c.clip(a); c.fillStyle = RED; const y0 = cy + R * 1.7, y1 = cy - R * .15; c.fill(spl(`-9,${y0}! ${w * .18},${y0 + 10 * u}! ${w * .22},${y0 - 7 * u}! ${w * .44},${y0}! ${w * .5},${y1 - 6 * u}! ${w * .72},${y1 + 8 * u}! ${w * .78},${y1 - 9 * u}! ${w + 9},${y1}! ${w + 9},${h + 9}! -9,${h + 9}!`)); c.restore() }); ink = PALE; off = [INK, 1.6 * u, 1.9 * u]; small = BONE; foot = BONE; tone = null; const hz = (land ? 74 : 33); (card.backers || []).slice(0, 2).forEach((b, i) => { c.save(); c.translate(i ? w - m * .7 - hz : m * .7, i ? m * .8 : m * .8 + chH - hz * .9); c.scale(hz / 100, hz / 100); drawHead(c, b); c.restore() }) }
    // the sun the charm hangs in
    if (look === 'one') { c.fillStyle = tone; c.beginPath(); c.arc(cx, cy, R * .82, 0, TAU); c.fill(); halftone(c, null, [cx - R, cy - R, cx + R, cy + R], land ? 5.4 : 3.6, .42, DUSK2, (x, y) => { const d = Math.hypot(x - cx, y - cy) / (R * .82); return d > 1 ? 0 : clamp(d * 1.1 - .35 + (y - cy) / R * .3) * .8 }) }
    if (look === 'red' || look === 'black') { c.fillStyle = look === 'red' ? INK : PALE; c.beginPath(); c.arc(cx, cy, R * .8, 0, TAU); c.fill(); if (look === 'black') halftone(c, null, [cx - R, cy - R, cx + R, cy + R], land ? 5.4 : 3.6, .42, DUSK2, (x, y) => { const d = Math.hypot(x - cx, y - cy) / (R * .8); return d > .98 ? 0 : clamp(d - .3) * .7 }) }
    if (look === 'black') { c.strokeStyle = BONE; c.lineWidth = 1.2 * u; const i2 = inset * 2.1; c.stroke(spl(`${i2},${i2}! ${w - i2},${i2}! ${w - i2},${h - i2}! ${i2},${h - i2}!`)); for (const [x, y] of [[i2, i2], [w - i2, i2], [i2, h - i2], [w - i2, h - i2]]) { c.fillStyle = INK; c.beginPath(); c.arc(x, y, 4 * u, 0, TAU); c.fill(); star(c, x, y, 4.6 * u, BONE) } }
    let y = m * .6 + chH + (land ? 8 : 4); y = woodType(c, q.L, m, y, q.iw, q.sy, ink, small, off); y += land ? 17 : 9; rule(c, m, y, q.iw, look === 'one' ? RED : BONE, land ? 4.4 : 2.8); y += q.z * 1.02 + (land ? 5 : 2);
    para(c, q.lines, m, y, q.z, q.lh, look === 'one' ? INK : PALE);
    // printer's foot
    const f = card.pact ? (card.backers || []).map(b => SHORT[b] || b).join(' + ') : SHORT[card.backer] || ''; const fz = fit(c, f, land ? 18 : 13, q.iw, LAB, .8); txt(c, f, m, h - (land ? 17 : 9.5), fz, look === 'one' ? RED : BONE, { f: LAB, ls: .8 });
    if (!card.pact) for (let i = 0; i <= (card.rarity || 0); i++) star(c, w - m - (land ? 8 : 4) - i * (land ? 17 : 10), h - (land ? 23 : 14), land ? 9 : 5.2, look === 'one' ? RED : BONE);
    // worn ink and a crease
    c.fillStyle = look === 'one' ? 'rgba(195,183,159,.6)' : 'rgba(238,231,215,.22)'; c.fill(cut(`${w * .02},${h * .52} ${w * .4},${h * .515} ${w * .98},${h * .53} ${1.6 * u} .5; ${w * .5},${h * .02} ${w * .49},${h * .5} ${w * .51},${h * .98} ${1 * u} .5`)); c.restore();
  }, -4, -4);
  b.q = q; b.cy = cy; b.look = look; S.bills.set(k, b); return b;
}
// Draw a bill hanging from its nail, in its own space (0,0 top left). peel 0..1 lifts the lower edge.
function drawBill(c, b, w, h, peel, act) {
  const N = 14, lift = peel * h * .16; if (peel < .01) { put(c, b); return }
  const sh = b.height / N, H2 = b.h; for (let i = 0; i < N; i++) { const u = i / N, k = u * u, y = b.oy + H2 * u, sc = 1 + k * peel * .07, dy = -k * lift; c.drawImage(b, 0, i * sh, b.width, sh + 1, b.ox - w * (sc - 1) / 2, y + dy, b.w * sc, H2 / N * (1 - k * peel * .12) + 1) }
}

function speechLines(app, d) {
  const id = d.backer; let line = null; try { line = app.line && app.line('greet.' + id) } catch (e) { } // app.line(kind) -> [{who,text}] | text, if the app offers it
  if (Array.isArray(line)) line = line.map(l => l.text).join(' '); if (line && line.text) line = line.text; return line || d.line || '';
}
function reset(app, d) { S.ids = d ? d.backer + d.cards.map(c => c.id).join() : ''; S.pick = -1; S.sent = false; S.look = null }

export default {
  enter(app) { const d = app.v && app.v.draft; S.on = kit.t; S.who = ''; S.ids = ''; S.old = null; S.look = null; S.pick = -1; S.sent = false; setEase('draft:up', 0); S.bills.clear(); if (d) this.fresh(app, d) },
  leave() { S.ids = ''; S.look = null; S.pick = -1 },
  fresh(app, d) {
    const same = S.who === d.backer; reset(app, d); S.born = d.cards.map((_, i) => kit.t + (same ? .18 : .42) + i * STAGGER);
    if (!same) { S.who = d.backer; S.say = speechLines(app, d); S.sayT = kit.t + .3; setEase('draft:up', 0); kit.say(S.say) } else { S.mood = 'laugh'; S.moodT = kit.t + 1.4 }
  },
  draw(app, c, L, t, dt) {
    const v = app.v, d = v.draft; if (!d) return; const act = v.act || 1, I = inks(act), n = d.cards.length, lay = layout(L, n), land = L.land;
    const ids = d.backer + d.cards.map(q => q.id).join(); if (ids !== S.ids) { if (S.ids && S.pick < 0 && S.shown) { S.old = S.shown; S.oldT = t } this.fresh(app, d) }
    const perks = v.perks || [], up = ease('draft:up', 1, 9), over = 1 + sin(min(1, (t - S.on) * 2.2) * PI) * .03;
    S.slam *= exp(-dt * 11); const shake = kit.calm ? 0 : S.slam * 3; c.save(); if (shake > .3) c.translate(round(sin(t * 90) * shake), round(cos(t * 77) * shake));
    put(c, plate(L, lay, act));

    // the backer, leaning in from behind the boards
    const f = lay.fig, talking = clamp((t - S.sayT) * 26 / max(1, S.say.length)) < 1 && t > S.sayT, mood = S.pick >= 0 ? 'pleased' : t < S.moodT ? S.mood : 'idle';
    c.save(); c.translate(f.x, f.top + tallOf(d.backer) * f.s + (1 - up) * 330 * f.s); c.scale(f.s, f.s * over); drawBacker(c, d.backer, t, f.s, { mood, talk: talking ? .5 + .5 * sin(t * 21) * sin(t * 13) : 0, gust: S.pick >= 0 ? .8 : 0 }); c.restore();
    c.restore(); c.save(); fence(L, lay, act); c.restore(); c.save(); if (shake > .3) c.translate(0, round(sin(t * 80) * shake));

    this.speech(c, L, lay, t, d, I, act);
    // bills being ripped down by a reroll
    if (S.old) { const u = (t - S.oldT) / .5; if (u >= 1) S.old = null; else S.old.forEach((b, i) => { c.save(); c.translate(b.x + b.w / 2 + (i - 1) * u * 60, b.y + u * u * L.H * 1.1 - sin(u * PI) * 40); c.rotate((i % 2 ? 1 : -1) * u * 1.1); c.scale(cos(u * 7) * .5 + .5, 1); c.translate(-b.w / 2, 0); put(c, b.s); c.restore() }) }
    S.shown = [];
    lay.bills.forEach((r, i) => { const card = d.cards[i]; if (i !== S.pick) this.one(app, c, L, r, card, i, t, act) });
    this.rail(app, c, L, lay, t, perks, d, act);
    this.buttons(app, c, L, lay, d, v, t);
    if (S.pick >= 0) this.tear(app, c, L, lay, d, t, act, perks);
    if (S.look !== null) this.detail(app, c, L, lay, d, t, v);
    c.restore();
  },
  one(app, c, L, r, card, i, t, act) {
    const s = bill(card, r.w, r.h, L.land, i), a = t - S.born[i]; S.shown.push({ ...r, s }); if (a < 0) return;
    const idp = 'bill' + i, busy = S.pick >= 0 || S.look !== null, p = press(idp), hot = !busy && (focused(idp) || (hover(idp) && !kit.pointer.down && L.land)), h = ease('h' + idp, hot ? 1 : 0, 14);
    let k = 1, dy = 0, rot = r.tilt; if (a < NAIL_IN) { const u = a / NAIL_IN; k = lerp(1.5, 1, u * u); dy = (1 - u) * -40; rot += (1 - u) * .2 } else { if (!S.born['x' + i + S.ids]) { S.born['x' + i + S.ids] = 1; S.slam = 1; bump('sl' + i) } const q = pulse('sl' + i, 9); k = 1 - q * .04; rot += sin(a * 40) * q * .02 }
    if (S.pick >= 0) { const u = clamp((t - S.pt - .12 - i * .05) / .55); dy += u * u * L.H; rot += u * (i % 2 ? .5 : -.5) } // the losers let go
    const X = r.x + r.w / 2, sway = sin(t * .9 + i * 2.1) * .0035;
    c.save(); c.translate(X, r.y + dy); c.rotate(rot + sway); c.scale(k * (1 - p * .02), k * (1 - p * .012)); c.translate(-r.w / 2, 0); const flutter = .05 + .05 * sin(t * 1.4 + i * 1.9) + .04 * sin(t * 3.1 + i);
    drawBill(c, s, r.w, r.h, clamp(flutter + h * .3 + p * .7), act); this.hang(c, s, r.w, t, card, i, p, a);
    if (focused(idp)) { c.lineWidth = L.land ? 6 : 4; c.strokeStyle = RED; c.strokeRect(-5, -5, r.w + 10, r.h + 10) }
    c.restore();
    if (S.pick < 0 && S.look === null && a > NAIL_IN + .16) region(idp, r.x, r.y, r.w, r.h, { key: ['Digit' + (i + 1), 'Numpad' + (i + 1)], label: card.name + '. ' + card.text, tap: () => { S.pick = i; S.pt = kit.t; S.sent = false; S.mood = 'pleased'; if (app.sfx) app.sfx('tear') } });
  },
  hang(c, s, w, t, card, i, p, a) { const k = s.q.cs; c.save(); c.translate(w / 2, s.cy - 49 * k); c.rotate(sin(t * 1.25 + i * 1.7) * .055 + exp(-max(0, a - NAIL_IN) * 3) * sin(a * 16) * .4 + p * .1); c.scale(k, k); c.translate(-35, 0); charm(c, card.id, t, { jerk: p, gilded: card.gilded }); c.restore(); nail(c, w / 2, max(5, s.cy - 49 * k), kit.L.land ? 1.9 : 1.15) },
  speech(c, L, lay, t, d, I, act) {
    const q = lay.speech; let z = q.z, lines; for (; z > q.zmin; z -= 1) { lines = wrap(c, S.say, z, q.w, NUM); if (lines.length <= q.max && lines.length * z * .93 < (L.land ? 180 : 100)) break } lines = wrap(c, S.say, z, q.w, NUM);
    const lz = L.land ? 25 : 17; txt(c, NAME[d.backer] || '', q.x, q.y + lz * .5, lz, RED, { f: LAB, ls: .8, w: 3, kc: I.paper });
    let left = floor((t - S.sayT) * 30); lines.forEach((s, i) => { if (left <= 0) return; const cut = left >= s.length ? s : s.slice(0, max(s.lastIndexOf(' ', left), 0)); left -= s.length; if (cut) txt(c, cut, q.x - 1, q.y + lz * .55 + z * .93 * (i + 1), z, I.ink, { w: L.land ? 7 : 4.5, kc: I.paper }) });
  },
  // everything you already own, on one string
  rail(app, c, L, lay, t, perks, d, act) {
    const r = lay.rail, land = L.land, n = perks.length, k0 = r.k, x0 = r.x + (land ? 48 : 14), W = r.w - (land ? 60 : 28), slot = min(land ? 86 : 48, W / max(n, 1)), k = min(k0, slot / 74 * 1.02), y = r.y + (land ? 4 : 3);
    c.lineWidth = land ? 3 : 2; c.strokeStyle = BONE; c.beginPath(); c.moveTo(r.x - 5, y - 2); for (let i = 0; i < 4; i++) c.quadraticCurveTo(r.x + (i + .5) * r.w / 4, y + (land ? 8 : 5), r.x + (i + 1) * r.w / 4, y); c.stroke();
    if (!n) { txt(c, 'YOUR CHARMS WILL HANG HERE', x0, y + r.h * .56, land ? 24 : 17, DUSK2, { f: LAB, ls: .8 }); return }
    perks.forEach((p, i) => { const x = x0 + slot * (i + .5), id = 'own' + i, can = d.gildable && d.gildable.includes(p.id), h = press(id); c.save(); c.translate(x, y + 1); c.rotate(sin(t * 1.2 + i * 1.4) * .05 + h * .2); c.scale(k * (1 + h * .08), k * (1 + h * .08)); c.translate(-35, 0); charm(c, p.id, t, { jerk: 0, gilded: p.gilded }); c.restore();
      if (S.pick < 0) region(id, x - slot / 2, y - 4, slot, r.h, { label: 'Yours: ' + p.name, tap: () => { S.look = S.look === i ? null : i; S.lt = kit.t } }) });
  },
  buttons(app, c, L, lay, d, v, t) {
    const b = lay.btns, off = S.pick >= 0, g = 8, land = L.land, held = land ? 124 : 68, th = land ? b.h * 2 + 14 : b.h + 2, w = b.stack ? b.w - held - 18 : (b.w - held - g * 2) / 2, pe = app.v.pearls, pp = pulse('pearls', 5);
    if (S.pearls !== undefined && S.pearls !== pe) bump('pearls'); S.pearls = pe; const say = r => { if (r && !r.ok && app.toast) app.toast(r.why) };
    // pearls in hand: a luggage tag
    c.save(); c.translate(b.x + held / 2, b.y); c.rotate(-.03 + sin(t * 1.1) * .012 + pp * .1); c.scale(1 + pp * .1, 1 + pp * .1); cached(c, 'ph' + pe + th, held + 8, th + 8, -held / 2, 0, c => {
      const q = held * .2, tag = spl(`${q},0! ${held - q},0! ${held},${q}! ${held - 1},${th * .5} ${held},${th}! ${held * .5},${th - 2} 0,${th}! 1,${th * .5} 0,${q}!`); key(c, tag, BONE, 1.6, INK); c.fillStyle = INK; c.beginPath(); c.arc(held / 2, q * .55, land ? 5 : 3, 0, TAU); c.fill();
      if (land) { pearl(c, held / 2, th * .34, 24); txt(c, String(pe), held / 2, th * .86, 64, INK, { a: 'center', sy: 1.1 }) } else { const z = 30, n = measure(c, String(pe), z), x = (held - n - 25) / 2; pearl(c, x + 10, th * .57, 10); txt(c, String(pe), x + 25, th * .57 + 11.5, z, INK, { sy: 1.12 }) } }, -4, -4); c.restore();
    const x1 = b.x + held + (b.stack ? 18 : g), x2 = b.stack ? x1 : x1 + w + g, y2 = b.stack ? b.y + b.h + 14 : b.y;
    board(c, 'reroll', x1, b.y, w, b.h, { label: 'NEW BILLS', cost: d.rerollCost, look: 'bone', off: off || !d.canReroll, key: 'KeyR', tilt: -.008, size: b.h * .5, say: 'New bills for ' + d.rerollCost + ' pearls', tap: () => say(app.act({ type: 'reroll' })) });
    board(c, 'skip', x2, y2, w, b.h, { label: 'TAKE NONE', gain: d.skipPearls, look: 'red', off, key: 'KeyS', tilt: .008, size: b.h * .5, say: 'Take none, get ' + d.skipPearls + ' pearls', tap: () => say(app.act({ type: 'skipDraft' })) });
  },
  // the picked one: ripped off its nail, held up, then its charm drops on to the string
  tear(app, c, L, lay, d, t, act, perks) {
    const i = S.pick, r = lay.bills[i], card = d.cards[i], s = bill(card, r.w, r.h, L.land, i), a = t - S.pt, land = L.land, cx = r.x + r.w / 2;
    // the scrap that stays under the nail
    const u1 = clamp(a / .16), u2 = clamp((a - .16) / .3), u3 = clamp((a - .5) / .28), tx = L.land ? lerp(cx, L.W * .36, .35) : lerp(cx, L.W / 2, .55), big = 1 + .13 * smooth(u2);
    c.save(); c.translate(r.x, r.y); const rag = spl(`${r.w * .28},-2! ${r.w * .72},-1! ${r.w * .7},${r.h * .035}! ${r.w * .6},${r.h * .05}! ${r.w * .55},${r.h * .032}! ${r.w * .46},${r.h * .06}! ${r.w * .38},${r.h * .036}! ${r.w * .3},${r.h * .05}!`); if (a > .1) { key(c, rag, PALE, 1.4, INK); nail(c, r.w / 2, 5, land ? 1.9 : 1.15) } c.restore();
    c.save(); c.translate(lerp(cx, tx, smooth(u2)), r.y + r.h * .5 - smooth(u2) * r.h * (land ? .06 : .16) + sin(u1 * PI) * 10 + u3 * u3 * L.H * .75); c.rotate(r.tilt + sin(u1 * PI) * -.07 + u2 * .045 * (i === 0 ? -1 : 1) + u3 * .5); c.scale(big * (1 - u3 * .25), big * (1 - u3 * .25)); c.translate(-r.w / 2, -r.h / 2);
    c.beginPath(); const q = r.h * .035 * u1, z = r.w; c.moveTo(-40, -60); if (a > .1) { c.moveTo(-40, r.h * 1.2); c.lineTo(-40, -12); c.lineTo(z * .27, -12); c.lineTo(z * .3, q + 6); c.lineTo(z * .38, q); c.lineTo(z * .46, q * 1.9); c.lineTo(z * .55, q); c.lineTo(z * .62, q + 7); c.lineTo(z * .73, -12); c.lineTo(z + 40, -12); c.lineTo(z + 40, r.h * 1.2); c.closePath(); c.clip() }
    drawBill(c, s, r.w, r.h, .5 * sin(min(1, a * 2.4) * PI) + .12, act); if (a < .45) this.hang(c, s, r.w, t, card, i, 1, 9); c.restore();
    // burst of torn fibres
    if (a < .5) { const rr = rng(i * 7 + 3); c.fillStyle = PALE; for (let k = 0; k < 16; k++) { const an = rr() * TAU, v = (60 + rr() * 200) * (land ? 1.7 : 1), x = cx + cos(an) * v * a, y = r.y + 8 + sin(an) * v * a + 700 * a * a, z = (2 + rr() * 5) * (1 - a * 1.6) * (land ? 1.8 : 1); c.save(); c.translate(x, y); c.rotate(an + a * 9); c.fillRect(-z, -z * .4, z * 2, z * .8); c.restore() } }
    if (a > .42) { // charm flies to the string
      const u = smooth(clamp((a - .42) / .34)), n = perks.length, rl = lay.rail, slot = min(land ? 86 : 48, (rl.w - (land ? 60 : 28)) / (n + 1)), ex = rl.x + (land ? 48 : 14) + slot * (n + .5), ey = rl.y + 4, sx = tx, sy = r.y + r.h * .1, k = lerp(s.q.cs * 1.15, min(rl.k, slot / 74), u);
      c.save(); c.translate(lerp(sx, ex, u), lerp(sy, ey, u) - sin(u * PI) * 60); c.rotate(sin(u * 9) * .5 * (1 - u)); c.scale(k, k); c.translate(-35, 0); charm(c, card.id, t, { jerk: 1 }); c.restore() }
    if (a > TEAR && !S.sent) { S.sent = true; bump('own' + perks.length); const res = app.act({ type: 'pickPerk', i }); if (res && !res.ok) { app.toast && app.toast(res.why); S.pick = -1 } }
    if (a > TEAR + .4 && S.sent) S.pick = -1;
  },
  // a charm taken down to be looked at, and gilded if you can pay
  detail(app, c, L, lay, d, t, v) {
    const p = v.perks[S.look]; if (!p) { S.look = null; return } const land = L.land, u = smooth(clamp((t - S.lt) / .16)), can = d.gildable.includes(p.id), W = land ? 700 : L.W - 28, x = land ? 48 : 14, z = land ? 25 : 18.5, iw = W - (land ? 240 : 128);
    const a = wrap(c, p.text, z, iw, LAB, .1), b = p.gildText ? wrap(c, p.gildText, z, iw, LAB, .1) : [], nz = fit(c, p.name.toUpperCase(), land ? 54 : 34, iw), H = max(land ? 260 : 186, (land ? 108 : 74) + (a.length + b.length) * z * 1.06 + (b.length ? z * 1.6 : 0) + (p.gilded ? 14 : land ? 84 : 62)), y = lay.rail.y - H - (land ? 16 : 10);
    region('shade', 0, 0, L.W, L.H, { block: true, tap: () => { S.look = null }, key: 'Escape', label: 'Close' });
    c.save(); c.translate(x + W / 2, y + H); c.scale(1, .7 + .3 * u); c.translate(-W / 2, -H); const sh = sheet(W, H, 77, land ? 3 : 2, 12); c.save(); c.translate(5, 6); c.fillStyle = INK; c.fill(sh); c.restore(); key(c, sh, BONE, 3, INK);
    c.save(); c.clip(sh); const cx = land ? 108 : 58, cy = H * .42, k = land ? 1.9 : 1.15; rays(c, cx, cy, 10, 22, W, PALE, .27); c.fillStyle = p.gilded ? GOLD[4] : DUSK; c.beginPath(); c.arc(cx, cy, land ? 88 : 50, 0, TAU); c.fill(); c.restore();
    c.save(); c.translate(cx, cy - 47 * k); c.rotate(sin(t * 1.4) * .05); c.scale(k, k); c.translate(-35, 0); charm(c, p.id, t, { gilded: p.gilded }); c.restore();
    const X = land ? 214 : 116; let Y = land ? 66 : 42; txt(c, p.name.toUpperCase(), X, Y, nz, INK, { sy: 1.15 }); Y += z * 1.35; para(c, a, X, Y, z, z * 1.06, INK); Y += a.length * z * 1.06 + z * .28;
    if (b.length) { txt(c, p.gilded ? 'GILDED' : 'IF GILDED', X, Y + z * .1, z * .86, RED, { f: LAB, ls: .8 }); Y += z * 1.12; para(c, b, X, Y, z, z * 1.06, p.gilded ? INK : '#6d6252') }
    c.restore();
    if (!p.gilded && b.length) board(c, 'gild', x + X, y + H - (land ? 78 : 56), land ? 270 : 172, land ? 60 : 46, { label: 'GILD IT', cost: d.gildCost, look: 'black', off: !can, tilt: -.01, key: 'KeyG', tap: () => { const r = app.act({ type: 'gild', id: p.id }); if (r && r.ok) { bump('own' + S.look); S.slam = 1 } else if (r) app.toast && app.toast(r.why) } });
  },
};
