// The stall: the one screen the night is played on. Pour, sell, buy, pay. Rules live in core; positions in stage.geo().
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, exp, hypot, round, sign, clamp, lerp, rng, spl, wedge, cut, key, halftone, goldGrad, txt, measure, wrap, fit, sprite, put, NUM, LAB } from '../art/ink.js';
import { kit, region, held, press, ease, setEase, bump, pulse, px, hover, focused } from './kit.js';
import { fmt, PERK_BY_ID } from '../core/index.js';
import { stage, geo, palOf, queueSize, nextInLine, bigCoin, crowdState } from '../art/stage.js';
import { fx, money, back } from '../art/fx.js';
import { drawBottle, drawStump, ringY } from '../art/bottle.js';
import { drawPatron, warmPatron, flame } from '../art/folk.js';
import { drawBacker, charm } from './props.js';
let WARE_ART = {}, BOSS_ART = {};
try { WARE_ART = require('../art/wares.js').WARE_ART || {}; } catch { /* being painted */ }
try { BOSS_ART = require('../art/bosses.js').BOSS_ART || {}; } catch { /* still coming */ }

export const SHORT = { breath: 'BREATH', frost: 'FROST', fog: 'FOG', thunder: 'THUNDER', august: 'AN AUGUST', kiss: 'FIRST KISS', shadow: 'KING\'S SHADOW', birthday: 'BIRTHDAY', blue: 'BLUE', sea: 'THE SEA' };
const AMOUNTS = [1, 10, 'next', 'max'], AKEY = { 1: 'one', 10: 'ten', next: 'next', max: 'max' };
const FACE = { brack: 'brack', lees: 'lees', pim: 'pimodd', odd: 'pimodd', crake: 'crake', tam: 'tam', oriel: 'oriel', hare: 'hare' };
const TITLES = { brack: 'BRACK, STORM-CATCHER', lees: 'GRANDMOTHER LEES', pimodd: 'PIM AND ODD', crake: 'CRAKE, GLAZIER', tam: 'TAM NOBODY', oriel: 'ORIEL', hare: 'THE HARE' };

const fresh = () => ({ shown: 0, amount: 1, scroll: 0, vel: 0, user: false, iris: 0, cust: { seq: 0, face: 0, in: 1, mood: 'idle', at: 0 }, gone: null, cracked: false, sum: null, sumT: 9, say: null, whisper: null, queue: [], told: {}, tag: null, tagT: 0, see: {}, first: false, idle: 0, pours: 0, honest: 0, barkAt: 0, lift: 0, stroke: null, buyT: 0, weatherSeen: '', pearl: 0, boss: null, bossT: 9, side: false, lastPour: 0, shelfPop: 0 });
let S = fresh();

// ---------- what may be seen yet. The first night the world arrives a piece at a time.
function reveal(v) {
  const e = S.see, f = S.first && v.leg && v.leg.i === 0, used = v.leg ? v.leg.dur - v.leg.left : 0, won = v.phase !== 'coin';
  const on = { plank: won, crowd: won, money: won && (!f || S.pours > 0), sum: won && (!f || S.honest > 1 || S.pours > 3), moon: won, toll: won && (!f || S.pours > 3 || used > 9000), ban: won && (!f || v.money >= 60 || v.stats.earned > 90 || used > 16000), lamps: won && (!f || S.pours > 4 || used > 11000), sail: won && (!f || S.honest > 1 || S.pours > 3) };
  for (const k in on) { if (on[k] && !(k in e)) { e[k] = 1; setEase('see.' + k, 0) } }
}
const see = (k, sp = 7) => S.see[k] ? ease('see.' + k, 1, sp) : 0;

// ---------- words
function whisper(cue) { if (S.told[cue]) return; const l = S.app.line('tut.' + cue, { freshOnly: true }); S.told[cue] = 1; if (l) for (const q of l) say([q], 'low') }
/** Put lines in mouths, one after another. prio 'low' waits its turn, 'now' cuts in. */
function say(lines, prio) { if (!lines || !lines.length) return; if (prio === 'now') { S.queue = []; S.say = null } if (S.queue.length > 3) return; for (const l of lines) S.queue.push({ ...l, t: 0, dur: clamp(1.5 + l.text.length * .048, 2.2, 5.2) }) }
function bark(kind, chance = 1, gap = 14) { if (S.say || S.queue.length || kit.t < S.barkAt || Math.random() > chance) return; const l = S.app.line(kind); if (l) { say(l); S.barkAt = kit.t + gap } }

// ---------- thumb
const pour = {
  down(e) { const a = S.app; S.idle = 0; S.side = false; S.lift = 0; if (S.tag) S.tag = null; a.actAt('press', e.t) },
  move(e) { S.lift = clamp((e.y0 - e.y) / 60, 0, 1.4); if (!S.side && abs(e.x - e.x0) > 54 && abs(e.x - e.x0) > abs(e.y - e.y0) * 1.4) { S.side = true; S.app.actAt('gesture', e.t, { kind: 'side' }) } sweep(e) },
  up(e) { const v = S.app.v, flick = e.y0 - e.y > 44 && e.y0 - e.y > abs(e.x - e.x0) * 1.1; S.app.actAt(flick && v.shelf.open ? 'shelve' : 'release', e.t); S.lift = 0; endStroke() },
  cancel() { S.app.act({ type: 'cancel' }); S.lift = 0; S.stroke = null },
};
const fieldAt = (G, f) => { const y0 = G.sea.f + 10, y1 = G.plank.y - 30 * G.k; return [lerp(24 * G.k, G.W - 24 * G.k, f.x), lerp(y0, y1, f.y)] };
function sweep(e) { const v = S.app.v; if (!v.field.length) return; const G = geo(); for (const f of v.field) { const [x, y] = fieldAt(G, f); if (hypot(e.x - x, e.y - y) < 34 * G.k) { S.stroke = S.stroke || { ids: [], pts: [] }; if (!S.stroke.ids.includes(f.id)) { S.stroke.ids.push(f.id); S.app.sfx('ui') } } } if (S.stroke) S.stroke.pts.push([e.x, e.y, kit.t]) }
function endStroke() { if (S.stroke && S.stroke.ids.length) S.app.act({ type: 'gather', ids: S.stroke.ids }); S.stroke = null }
const deny = r => { if (r && !r.ok) { S.app.sfx('deny'); S.app.toast(r.why); return false } return true };
function buyIt(i, quiet) { const v = S.app.v, w = v.wares[i]; if (!w) return; let n = S.amount; if (!w.can[AKEY[n]]) n = n === 'max' || !w.can.one ? (w.can.one ? 'max' : 1) : n; const r = S.app.act({ type: 'buy', ware: i, n }); if (!r.ok && quiet) return false; return deny(r) }
const hireIt = i => deny(S.app.act({ type: 'hire', ware: i })), payIt = () => { if (S.app.v.toll.canPay) deny(S.app.act({ type: 'payToll' })); else S.app.toast('Not enough yet.') };

// ---------- banners
function banner(app, c, G, v, w, slot, x, t, up) {
  const B = G.ban, land = G.land, k = land ? 1 : 1, wd = B.w, h = B.h, id = 'ban' + w.i, y = B.y + (1 - up) * (h + 30), sil = w.state === 'shadow' && !w.owned, amt = AKEY[S.amount], use = S.amount === 'max' && !w.can.max ? 'one' : amt, cost = w.cost[use], can = w.can[use], n = use === 'one' ? 1 : use === 'ten' ? 10 : use === 'next' ? w.n.next : w.n.max;
  const p = press(id), pop = pulse('ware' + w.i, 5), sink = p * 4 * G.k; const P = palOf(v.act);
  // the cloth, printed once for each thing it can say
  const kk = [kit.gen, wd | 0, w.count, fmt(cost), can, sil, w.owned, w.hand.has, w.hand.can, n, S.amount, v.bottle.ware === w.i, v.act].join('|'), C = S.cloth || (S.cloth = new Map()); let s = C.get(w.i);
  if (!s || s.kk !== kk) { s = sprite(wd + 4, h + 6, px(), x => paintBanner(x, G, v, w, wd, h, { sil, cost, can, n, use }), -2, -2); s.kk = kk; C.set(w.i, s) }
  const N = land ? 22 : 13, sw = s.width / N, dw = (wd + 4) / N; for (let i = 0; i < N; i++) { const u = i / N, o = (sin(u * 3.4 + t * 1.5 + w.i * 2) * 1.1 + sin(u * 6 - t * 1.9 + w.i) * .5 + pop * sin(u * 9 - t * 30) * 3) * (land ? 1.8 : 1); c.drawImage(s, i * sw, 0, sw, s.height, x - 2 + i * dw, y - 2 + sink, dw + .6, h + 6 + o) }
  // the hem turns gold as the next doubling comes near
  const m = ease('ms' + w.i, w.owned ? w.milestone.share : 0, 9), hx = x + 3, hw = wd - 6, hh = land ? 9 : 6; if (w.owned) { c.fillStyle = INK; c.fillRect(hx, y + sink, hw, hh + 2); c.fillStyle = '#5b5146'; c.fillRect(hx + 1.5, y + 1.5 + sink, hw - 3, hh - 1); if (m > .001) { c.fillStyle = goldGrad(c, hx, 0, hx + hw, 0, sin(t + w.i) * .04); c.fillRect(hx + 1.5, y + 1.5 + sink, (hw - 3) * m, hh - 1) } }
  if (w.hand.has) { const r = land ? { x: 118, y: h - 40, w: wd - 134, h: 16 } : { x: 36, y: 97, w: wd - 44, h: 10 }, X = x + r.x, Y = y + r.y + sink, q = clamp(w.hand.share), g = pulse('hand' + w.i, 7); c.fillStyle = INK; c.fillRect(X, Y, r.w, r.h); c.fillStyle = PALE; c.fillRect(X + 2, Y + 2, r.w - 4, r.h - 4); c.fillStyle = g > .2 ? GOLD[5] : goldGrad(c, X, 0, X + r.w, 0); c.fillRect(X + 2, Y + 2, (r.w - 4) * q, r.h - 4); c.fillStyle = INK; c.fillRect(X + 2 + (r.w - 4) * q, Y, 2, r.h) }
  if (pop > .02) { c.save(); c.globalCompositeOperation = 'source-over'; c.fillStyle = GOLD[4]; c.fillRect(hx, y + h - 6 * pop * G.k, hw, 6 * pop * G.k); c.restore() }
  if (focused(id)) { c.lineWidth = 4; c.strokeStyle = GOLD[4]; c.strokeRect(x + 2, y + 2, wd - 4, h - 4) }
  // hands: hold to keep buying, drag to turn the rail, flick up to put it in the glass
  const drag = { move(e) { const dx = e.x - e.x0; if (!S.drag && abs(dx) > 12 && abs(dx) > abs(e.y - e.y0)) S.drag = { x: e.x, s: S.scroll }; if (S.drag) { S.vel = lerp(S.vel, (S.drag.px || e.x) - e.x, .5); S.scroll = S.drag.s - (e.x - S.drag.x) / (wd + B.gap); S.drag.px = e.x; S.user = true } } };
  region(id, x, y, wd, h, { label: `${w.name}, ${w.count}. Next costs ${fmt(cost)}`, key: 'Digit' + ((w.i + 1) % 10), wheel: d => { S.scroll += d * .01; S.user = true; S.vel = 0 },
    down() { S.hold = { i: w.i, t: kit.t, next: kit.t + .36, n: 0 }; S.drag = null }, ...drag, cancel() { S.hold = S.drag = null },
    up(e) { const H = S.hold; S.hold = null; if (S.drag) { S.drag = null; return } if (e.y0 - e.y > 30 && w.owned) { if (deny(app.act({ type: 'fill', ware: w.i }))) app.toast(SHORT[w.id] + ' in the glass'); return } if (H && !H.n && abs(e.x - e.x0) < 16) buyIt(w.i) }, tap: e => { if (e.key) buyIt(w.i) } });
  if (w.owned && !w.hand.has) { const r = hireBox(G, wd, h); region('hire' + w.i, x + r.x, y + r.y - 4, r.w, r.h + 8 + G.H - B.y - B.h, { label: `Hire a Hand for ${w.name}, ${fmt(w.hand.cost)}`, down() { S.drag = null }, ...drag, cancel() { S.drag = null }, up(e) { if (S.drag) { S.drag = null; return } if (abs(e.x - e.x0) < 16) hireIt(w.i) }, tap: e => { if (e.key) hireIt(w.i) } }) }
  return { x: x + wd / 2, y: y + 40 * G.k };
}
const hireBox = (G, wd, h) => G.land ? { x: 118, y: h - 48, w: wd - 134, h: 38 } : { x: 5, y: 87, w: wd - 10, h: 30 };
const handIcon = (c, col) => { c.fillStyle = col; c.fill(spl('0,4! 10,3! 12,8 20,5 30,4 44,2 58,3 59,6! 44,8 36,9! 48,9 60,11 60,14! 46,14 36,14! 46,16 55,19 54,22! 42,20 32,18! 38,21 43,25 40,27! 30,24 20,20 12,18 10,23! 0,22!')) };
function paintBanner(c, G, v, w, wd, h, o) {
  const land = G.land, cold = v.act === 2, base = o.sil ? DUSK : cold ? '#E4E8E6' : BONE, fold = o.sil ? DUSK2 : cold ? '#CDD3D1' : '#DED5C1', cloth = spl(`2,0! ${wd - 2},0! ${wd - 1},${h * .5} ${wd - 3},${h}! ${wd * .75},${h - 3} ${wd * .5},${h} ${wd * .25},${h - 3} 3,${h}! 1,${h * .5}`); c.fillStyle = base; c.fill(cloth);
  const f = new Path2D(); for (const [u, w0, hh] of [[.13, .05, .9], [.38, .07, 1], [.63, .045, .85], [.86, .07, 1]]) { const x = wd * u, W = wd * w0; spl(`${x},${h * (1 - hh)}! ${x + W * .3},${h * .5} ${x + W},${h}! ${x - W * .5},${h}! ${x - W * .1},${h * .5}`, true, f) } c.fillStyle = fold; c.fill(f);
  if (o.sil) halftone(c, cloth, [0, 0, wd, h], land ? 6 : 4, .42, DUSK2, (x, y) => .75 * clamp(1 - y / h * 1.1));
  const art = WARE_ART[w.id], ink = INK, pc = o.can ? RED : o.sil ? INK : '#75695A', icon = () => { if (o.sil && art && art.silhouette) art.silhouette(c); else if (art && art.icon) art.icon(c); else blot(c, w.i, o.sil) };
  const name = SHORT[w.id] || w.name.toUpperCase(), plus = o.n > 1 ? '+' + (o.n > 9999 ? fmt(o.n, { short: true }) : o.n) : '';
  if (land) {
    c.save(); c.translate(10, 22); c.scale(1.02, 1.02); icon(); c.restore(); const x = 120, cw = o.sil ? 0 : measure(c, String(w.count), 46) + 40;
    txt(c, name, x, 48, fit(c, name, 30, wd - x - cw - 12, LAB, .5), ink, { f: LAB, ls: .5 }); money(c, o.cost, x, 86, 32, pc, { max: wd - x - 14 - (plus ? 60 : 0), sy: 1.12, word: .62 }); if (plus) txt(c, plus, wd - 14, 84, 22, pc, { f: LAB, a: 'right' });
    if (!o.sil) count(c, w.count, wd - 14, 54, 46); else txt(c, 'NEXT', wd - 14, 44, 22, ink, { f: LAB, a: 'right', ls: 1.4 });
    if (!o.sil && w.hand.has) { c.save(); c.translate(26, 116); c.scale(1.2, 1.1); handIcon(c, ink); c.restore() } else if (!o.sil) hire(c, G, w, wd, h);
    if (v.bottle.ware === w.i && !o.sil) glass(c, 100, 18, .9);
  } else {
    c.save(); c.translate(4, 9); c.scale(.44, .44); icon(); c.restore(); if (!o.sil) count(c, w.count, wd - 7, 40, 32); else txt(c, 'NEXT', wd - 8, 30, 16, ink, { f: LAB, a: 'right', ls: .8 });
    txt(c, name, 7, 65, fit(c, name, 18.5, wd - 14, LAB, .2), ink, { f: LAB, ls: .2 }); money(c, o.cost, 7, 83, 18.5, pc, { max: wd - 14 - (plus ? 32 : 0), sy: 1.06, word: .74 }); if (plus) txt(c, plus, wd - 7, 82, 14, pc, { f: LAB, a: 'right' });
    if (!o.sil && w.hand.has) { c.save(); c.translate(7, 95); c.scale(.44, .5); handIcon(c, ink); c.restore() } else if (!o.sil) hire(c, G, w, wd, h);
    if (v.bottle.ware === w.i && !o.sil) glass(c, 47, 14, .5);
  }
}
const glass = (c, x, y, s) => { c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = RED; c.fill(spl('5,0! 13,0! 13,8 17,14 17,28! 1,28! 1,14 5,8')); c.restore() };
function hire(c, G, w, wd, h) { const r = hireBox(G, wd, h), k = G.land ? 1.25 : 1, on = w.hand.can; c.fillStyle = on ? INK : '#A89C86'; c.fill(spl(`${r.x},${r.y + 1}! ${r.x + r.w},${r.y}! ${r.x + r.w - 2},${r.y + r.h}! ${r.x + 2},${r.y + r.h - 1}!`)); c.save(); c.translate(r.x + 6 * k, r.y + r.h / 2 - 7 * k); c.scale(.5 * k, .5 * k); handIcon(c, on ? GOLD[4] : BONE); c.restore(); money(c, w.hand.cost, r.x + r.w - 7 * k, r.y + r.h * .5 + 6.4 * k, 17.5 * k, on ? GOLD[4] : BONE, { a: 'right', max: r.w - 48 * k, word: .72 }) }
function count(c, n, x, y, z) { const s = n > 9999 ? fmt(n, { short: true }) : String(n); if (s.length > 3) z *= .8; txt(c, s, x, y, z, INK, { a: 'right', sy: 1.18 }); txt(c, '×', x - measure(c, s, z) - z * .08, y - z * .04, z * .66, INK, { a: 'right', f: LAB }) }
function blot(c, i, sil) { c.fillStyle = INK; const r = rng(i * 31 + 5), p = []; for (let a = 0; a < 11; a++) { const q = 26 + r() * 20; p.push([50 + cos(a / 11 * TAU) * q, 52 + sin(a / 11 * TAU) * q, a % 3 ? 0 : 1]) } c.fill(spl(p)); if (!sil) { c.fillStyle = RED; c.beginPath(); c.arc(50, 52, 10, 0, TAU); c.fill() } }
function rail(app, c, G, v, t) {
  const up = see('ban', 6); if (!up) return; const B = G.ban, list = v.wares.filter(w => w.owned || w.state === 'open' || w.state === 'shadow'), top = max(0, list.length - B.n);
  if (S.count !== list.length) { if (S.count !== undefined && !S.drag && !(S.hold && S.hold.n)) S.user = false; S.count = list.length } if (!S.user && !(S.hold)) S.want = top;
  if (S.drag) S.scroll = clamp(S.scroll, -.35, top + .35); else { if (S.user) { S.want = clamp(round(S.scroll + S.vel * .045), 0, top); if (abs(S.vel) > .5) S.vel *= exp(-kit.dt * 9); else S.vel = 0 } S.scroll = lerp(S.scroll, clamp(S.want || 0, 0, top), 1 - exp(-kit.dt * 11)) }
  if (S.hold && !S.drag && kit.t > S.hold.next) { const H = S.hold; H.n++; H.next = kit.t + max(.055, .2 * Math.pow(.86, H.n)); if (held('ban' + H.i)) { if (!buyIt(H.i, true)) { if (H.n === 1) app.sfx('deny'); S.hold = { ...H, next: 1e9 } } } }
  S.at = {}; list.forEach((w, i) => { const x = B.x + (i - S.scroll) * (B.w + B.gap); if (x > G.W + 10 || x + B.w < -10) return; const e = ease('banin' + w.i, up > .5 ? 1 : 0, 7); if (kit.anim.get('banin' + w.i) === 1 && !S.at0) { } S.at[w.i] = banner(app, c, G, v, w, i, x, t, min(up, e)) });
  // more this way
  const ar = (x, d, on, id) => { if (!on) return; const k = G.land ? 1.6 : 1, y = B.y + 48 * k, b = sin(t * 4) * 2 * k; c.save(); c.translate(x + b * d, y); c.scale(d * k, k); key(c, spl('0,-13! 13,0! 0,13! 4,0!'), RED, 2.6, PALE); c.restore(); region(id, x - 20 * k, B.y, 40 * k, 86 * k, { tap() { S.user = true; S.scroll = clamp(S.scroll - d * -1 * .2, 0, top); S.vel = d * 22; S.want = clamp(round(S.scroll) + d, 0, top); S.scroll += d * .51 }, label: 'More wares' }) };
  ar(12 * (G.land ? 1.6 : 1), -1, S.scroll > .4, 'railL'); ar(G.W - 12 * (G.land ? 1.6 : 1), 1, S.scroll < top - .4, 'railR');
}

// ---------- the sentence at the top, the money, the Moon
function sumLine(c, G, v, t) {
  const e = see('sum'); if (!e) return; const P = palOf(v.act), s = G.sum, b = v.bottle, r = b.holding ? b.ringValue : b.marks[0].value, crowdP = pulse('crowd', 5), stallP = max(pulse('digit', 4), 0); let z = s.s;
  const parts = [['STALL ', LAB, P.ink], [fmt(v.stall, { short: true }), NUM, P.ink, stallP], [' × ', LAB, P.ink], ['RING ', LAB, RED], [fmt(r, { short: true }), NUM, RED, S.ringP || 0], [' × ', LAB, P.ink], ['CROWD ', LAB, P.ink], [fmt(v.crowd, { short: true }), NUM, P.ink, crowdP]];
  const W = (G.land ? 660 : G.lamps.x - 26 - s.x) , wid = q => parts.reduce((a, [w, f]) => a + measure(c, w, f === NUM ? q * 1.16 : q, f, .2), 0), w = wid(z); if (w > W) z *= W / w; let x = s.x - (1 - e) * 60; c.save(); c.globalAlpha = min(1, e * 2);
  for (const [q, f, col, p = 0] of parts) { const Z = f === NUM ? z * 1.16 : z; c.save(); c.translate(x, s.y); if (p > .01) c.scale(1 + p * .2, 1 + p * .5); txt(c, q, 0, 0, Z, col, { f, ls: .2 }); c.restore(); x += measure(c, q, Z, f, .2) } c.restore();
}
function moneyBig(c, G, v, t) {
  const e = see('money', 10); if (!e) return; const P = palOf(v.act), m = G.money, d = v.money - S.shown; S.shown += d * (1 - exp(-kit.dt * (S.shown > v.money ? 16 : 9))); if (abs(v.money - S.shown) < max(.5, v.money * 2e-4)) S.shown = v.money;
  const b = pulse('money', 6), dg = pulse('digit', 4), k = G.land ? 2 : 1, str = fmt(max(0, S.shown)), i = str.indexOf(' '), num = i < 0 ? str : str.slice(0, i), word = i < 0 ? '' : str.slice(i + 1).toUpperCase(), big = G.land ? 158 : 100;
  const wz = word ? min(big * .36, (m.w * .36) / measure(c, word, 1, LAB, 0)) : 0, ww = word ? measure(c, word, wz, LAB, .4) + 8 * k : 0, z = min(big, (m.w - ww) / measure(c, num, 1)), hop = b * 5 * k + dg * 14 * k;
  const draw = (dx, dy, col) => { let x = m.x + dx; for (let j = 0; j < num.length; j++) { const o = hop ? sin(j * 2.1 + b * 9 + dg * 5) * hop * .6 : 0; txt(c, num[j], x, m.y + dy + o, z, col, { sy: m.sy * (1 + dg * .12) }); x += measure(c, num[j], z) } if (word) txt(c, word, x + 7 * k, m.y + dy, wz, col, { f: LAB, ls: .4, sy: 1.15 }) };
  c.save(); if (e < 1) { c.translate(m.x, m.y); c.scale(1, back(e, 2)); c.translate(-m.x, -m.y) } draw(3.2 * k, 3.4 * k, GOLD[2]); draw(2.2 * k, 2.4 * k, GOLD[3]); draw(0, 0, P.ink);
  c.beginPath(); c.arc(G.moon.x, G.moon.y, G.moon.r, 0, TAU); c.clip(); if (S.gold) { draw(2.6 * k, 2.8 * k, GOLD[1]); draw(0, 0, INK) } else { c.fillStyle = P.moon; c.fillRect(m.x, m.y - z * 1.15 * m.sy, m.w + 20, z * 1.25 * m.sy); draw(3.2 * k, 3.4 * k, GOLD[2]); draw(0, 0, P.moonDot) } c.restore();
}
function toll(app, c, G, v, t) {
  const e = see('toll', 5); if (!e || !v.toll) return; const P = palOf(v.act), m = G.moon, k = G.land ? 1.72 : 1, T = v.toll, pay = T.canPay, af = pulse('afford', 3), left = T.left / 1000, land = G.land; S.gold = ease('gold', pay ? 1 : 0, 9) > .5;
  // gold creeps round her rim
  const a0 = land ? -PI * 1.02 : -PI * .8, a1 = land ? PI * .02 : PI * .16, sh = ease('share', clamp(T.share), 8), R = m.r + 8 * k, w = 8.5 * k; c.lineCap = 'butt'; c.lineWidth = w + 4 * k; c.strokeStyle = P.ink; c.beginPath(); c.arc(m.x, m.y, R, a0, lerp(a0, a1, e)); c.stroke(); c.lineWidth = w; c.strokeStyle = P.paper; c.beginPath(); c.arc(m.x, m.y, R, a0 + .012, max(a0 + .012, lerp(a0, a1, e) - .012)); c.stroke();
  if (sh > .002) { c.strokeStyle = pay ? (floor(t * 12) % 2 ? GOLD[4] : GOLD[3]) : goldGrad(c, m.x - m.r, 0, m.x + m.r, 0, sin(t * .7) * .05); c.beginPath(); c.arc(m.x, m.y, R, a0 + .012, a0 + .012 + (a1 - a0 - .024) * sh * e); c.stroke() }
  c.strokeStyle = P.ink; c.lineWidth = 1.3 * k; c.beginPath(); for (let i = 1; i < 12; i++) { const a = lerp(a0, a1, i / 12); c.moveTo(m.x + cos(a) * (R - w / 2), m.y + sin(a) * (R - w / 2)); c.lineTo(m.x + cos(a) * (R + w / 2), m.y + sin(a) * (R + w / 2)) } c.stroke();
  const y = m.y + (land ? -10 : 2);
  if (pay) { // a struck gold coin of a Moon with her hand out
    c.save(); c.beginPath(); c.arc(m.x, m.y, m.r - 1, 0, TAU); c.clip(); c.fillStyle = GOLD[3]; c.fillRect(m.x - m.r, m.y - m.r, m.r * 2, m.r * 2); const p = new Path2D(), n = 18, rot = kit.calm ? 0 : floor(t * 12) / 12 * .3; for (let i = 0; i < n; i++) { const a = i / n * TAU + rot, q = TAU / n * .25; p.moveTo(m.x, y); p.lineTo(m.x + cos(a - q) * m.r * 2, y + sin(a - q) * m.r * 2); p.lineTo(m.x + cos(a + q) * m.r * 2, y + sin(a + q) * m.r * 2) } c.fillStyle = GOLD[4]; c.fill(p); c.restore(); c.lineWidth = 2.4 * k; c.strokeStyle = INK; c.beginPath(); c.arc(m.x, m.y, m.r - 1, 0, TAU); c.stroke() }
  const ink = pay ? INK : P.moonDot, w0 = m.r * 1.62; if (!pay) {
    txt(c, 'THE MOON WANTS', m.x, y - 32 * k, 15.5 * k, ink, { f: LAB, a: 'center', ls: .8 * k }); money(c, T.due, m.x, y + 5 * k, 35 * k, GOLD[4], { a: 'center', sy: 1.2, max: w0, word: .46 });
    const hot = left < 20, sp = hot ? max(0, 1 - (left % 1) * 2.4) : 0, s = left >= 60 ? floor(left / 60) + ':' + String(floor(left % 60)).padStart(2, '0') : String(Math.ceil(left)); c.save(); c.translate(m.x, y + 35 * k); c.scale(1 + sp * .22, 1 + sp * .22); txt(c, s, 0, 0, (hot ? 31 : 23) * k, hot ? '#FF5A54' : ink, { a: 'center', sy: 1.1 }); c.restore(); region('moon', m.x - 70 * k, y - 48 * k, 140 * k, 90 * k, { key: ['Enter', 'KeyP'], label: `The Moon wants ${fmt(T.due)}. ${Math.ceil(left)} seconds.`, tap: payIt, down: pour.down, move: pour.move, up: pour.up, cancel: pour.cancel });
  } else {
    const q = press('moon'), b = 1 + .025 * sin(t * 6) + af * .3 - q * .06; c.save(); c.translate(m.x, y); c.scale(b, b); const bw = 158 * k, bh = 66 * k; key(c, spl(`${-bw / 2},${-bh * .5}! 0,${-bh * .55} ${bw / 2},${-bh * .5}! ${bw / 2 - 4 * k},0 ${bw / 2 + 2 * k},${bh * .5}! 0,${bh * .46} ${-bw / 2 - 2 * k},${bh * .5}! ${-bw / 2 + 4 * k},0`), RED, 3 * k, INK); txt(c, 'PAY HER NOW', 0, -7 * k, 23 * k, PALE, { a: 'center', sy: 1.16 }); money(c, T.due, 0, 22 * k, 22 * k, GOLD[4], { a: 'center', max: bw - 14 * k, word: .62 }); c.restore();
    // her pearls: one falls off the string every few seconds you dither
    const n = T.pearlsIfNow | 0, pp = pulse('pearlDrop', 3); if (S.pearl > n && S.pearlLeg === v.leg.i) { bump('pearlDrop', 1); fx.float('-1 PEARL', m.x + 58 * k, y + 60 * k, 15 * k, PALE, { up: -34 * k, lab: 1, life: .9 }) } S.pearl = n; S.pearlLeg = v.leg.i; const sx = 15.5 * k, y2 = y + 50 * k; for (let i = 0; i < n; i++) { const x = m.x + (i - (n - 1) / 2) * sx, yy = y2 + sin(i / max(1, n - 1) * PI) * 5 * k; pearl(c, x, yy, 6.4 * k * (1 + pp * .3)) }
    region('moon', m.x - bw / 2 - 6, y - bh * .5 - 8 * k, bw + 12, bh + 44 * k, { tap: payIt, key: ['Enter', 'KeyP'], label: `Pay the Moon ${fmt(T.due)} now, ${n} pearls` });
  }
}
function pearl(c, x, y, r) { c.fillStyle = INK; c.beginPath(); c.arc(x, y, r + max(1.3, r * .2), 0, TAU); c.fill(); c.fillStyle = PALE; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.fillStyle = DUSK2; c.beginPath(); c.arc(x, y, r * .82, -.5, PI * .8); c.arc(x - r * .28, y - r * .28, r * .86, PI * .72, -.42, true); c.fill() }
function lamps(c, G, v, t) {
  const e = see('lamps', 5); if (!e) return; const P = palOf(v.act), l = G.lamps, n = max(3, v.lampsMax), b = pulse('lamp', 3), gap = l.gap * (n > 3 ? .82 : 1); for (let i = 0; i < n; i++) { const x = G.W - (G.land ? 46 : 21) - (n - 1 - i) * gap, a = sin(t * 1.3 + i * .9) * .05 + b * sin(t * 22 + i) * .2, on = i < v.lamps, Y = (G.land ? 34 : l.y - 4) - (1 - e) * 70 * l.s; c.save(); c.translate(x, 0); c.rotate(a); c.lineWidth = 1.6 * l.s; c.strokeStyle = P.ink; c.beginPath(); c.moveTo(0, -10); c.lineTo(0, Y); c.stroke(); c.translate(0, Y); c.scale(l.s, l.s); key(c, spl('-3,-1! 3,-1! 8,6! 9,9! 7,11 8.5,20 6,27! 8,31! -8,31! -6,27! -8.5,20 -7,11 -9,9! -8,6!'), INK, 1.6);
    if (on) { c.fillStyle = GOLD[3]; c.fill(spl('-5.4,11.6! 5.4,11.6! 6.4,19 4.6,26! -4.6,26! -6.4,19')); c.fillStyle = PALE; const w = sin(t * 8 + i * 3) * .8; c.fill(spl([[0, 25, 0], [-3, 21, 0], [w, 13, 1], [3, 21, 0]])) } else { c.fillStyle = BONE; c.fill(spl('-5.4,11.6! 5.4,11.6! 6.4,19 4.6,26! -4.6,26! -6.4,19')); c.lineWidth = 1.3; c.strokeStyle = INK; c.stroke(spl([[1, 24, 0], [sin(t * 1.6) * 2, 18, 0], [2 + sin(t * 1.6 + 1) * 2, 13, 0]], false)) } c.restore() }
  if (v.pearls || S.pearlsSeen) { S.pearlsSeen = 1; const k = G.land ? 1.7 : 1, x = G.W - (G.land ? 46 : 20), y = (G.land ? 118 : l.y + 47), q = pulse('pearls', 4); txt(c, String(v.pearls), x + 9 * k, y + 6 * k, 19 * k * (1 + q * .4), P.ink, { a: 'right' }); pearl(c, x - measure(c, String(v.pearls), 19 * k) + 0 * k, y, 6.6 * k * (1 + q * .5)) }
}

// ---------- the sail: how the last sale was made, said one word at a time
function sail(app, c, G, v, t) {
  const e = see('sail', 5); if (!e) return; const s = G.sail, k = G.land ? 2 : 1, h = s.h * back(e, 1.2), pop = pulse('sail', 5); stage.draw(app, c, kit.L, t, 'sail', { act: v.act, h: s.h, gust: v.bottle.holding ? .6 : pop * 3 }); const x = s.x + 11 * k, w = s.w - 22 * k; S.sumT += kit.dt;
  const R = S.sum; if (v.boss && (!R || S.sumT > 2.4)) return bossSail(app, c, G, v, t, x, w, k);
  if (R && S.sumT < 7) {
    const L = [['STALL', R.stall, PALE], ['RING', R.ring, GOLD[4]], ['CROWD', R.crowd, PALE]], step = .075, M = R.mults || [], room = G.land ? 4 : 3, many = M.length > room, sh = many ? M.slice(0, room - 1) : M; const lh = min(21 * k, (s.h - 64 * k) / (3 + min(room, M.length))); let y = s.y + 25 * k; const T = S.sumT;
    const row = (i, lab, val, col, mult) => { const u = T - i * step; if (u < 0) return; const q = u < .1 ? 1 + (1 - u / .1) * .7 : 1, z = min(17 * k, lh * .86), vs = (i ? '×' : '') + (typeof val === 'string' ? val : fmt(val, { short: true })), vw = measure(c, vs, z * 1.12); c.save(); c.translate(x + w / 2, y + i * lh - z * .35); c.scale(q, q); c.translate(-w / 2, z * .35); txt(c, lab, 0, 0, fit(c, lab, z * (mult ? .86 : .92), w - vw - 7 * k, LAB, .2), mult ? GOLD[4] : col, { f: LAB, ls: .2 }); txt(c, vs, w, 0, z * 1.12, mult ? GOLD[4] : col, { a: 'right', sy: 1.06 }); c.restore() };
    L.forEach((q, i) => row(i, ...q)); sh.forEach((m, i) => row(3 + i, String(m.label).toUpperCase(), m.x >= 100 ? m.x : String(round(m.x * 100) / 100), GOLD[4], 1)); if (many) row(3 + sh.length, 'AND ' + (M.length - sh.length) + ' MORE', M.slice(sh.length).reduce((a, m) => a * m.x, 1), GOLD[4], 1);
    const n = 3 + min(room, M.length), u = T - n * step; if (u > 0) { const yy = s.y + s.h - 24 * k, q = u < .12 ? 1 + (1 - u / .12) * 1 : 1; c.fillStyle = PALE; c.fill(cut(`${x - 3 * k},${yy - 29 * k} ${x + w / 2},${yy - 30 * k} ${x + w + 3 * k},${yy - 28 * k} ${2.6 * k} .5`)); c.save(); c.translate(x + w / 2, yy); c.scale(q, q); money(c, R.total, 0, 0, 34 * k, PALE, { a: 'center', max: w, sy: 1.18, sh: INK, word: .5 }); c.restore() }
  } else { const i = v.leg ? v.leg.i : 0, y = s.y; txt(c, 'TOLL', x, y + 27 * k, 16 * k, PALE, { f: LAB, ls: 1 }); txt(c, String(i + 1), x, y + 76 * k, 58 * k, PALE, { sy: 1.05 }); txt(c, 'OF 12', x + measure(c, String(i + 1), 58 * k) + 6 * k, y + 76 * k, 20 * k, PALE, { f: LAB });
    const cp = v.copy && v.wares.some(w => w.hand.has), lines = cp ? ['YOUR HANDS', 'COPY RING ' + fmt(v.copy.value, { short: true })] : v.forecast ? ['COMING NEXT', v.forecast.name.toUpperCase()] : ['HONEST POURS', 'BRING COUSINS']; lines.forEach((l, j) => txt(c, l, x, y + (102 + j * 20) * k, fit(c, l, 16 * k, w, LAB, .3), j ? GOLD[4] : PALE, { f: LAB, ls: .3 })) }
}
function bossSail(app, c, G, v, t, x, w, k) {
  const b = v.boss, s = G.sail; let y = s.y + 24 * k; for (const l of wrap(c, b.name.toUpperCase(), 21 * k, w, NUM).slice(0, 2)) { txt(c, l, x, y, fit(c, l, 21 * k, w), PALE, { sy: 1.12 }); y += 23 * k }
  const sh = ease('bossbar', clamp(b.share), 6); y -= 10 * k; c.fillStyle = INK; c.fillRect(x - 2 * k, y, w + 4 * k, 13 * k); c.fillStyle = PALE; c.fillRect(x, y + 2.4 * k, w * sh, 8.2 * k); y += 29 * k;
  const warn = b.warn; if (warn) { const on = floor(t * 8) % 2; const z = fit(c, String(warn.what).toUpperCase(), 17 * k, w, LAB, .2); txt(c, String(warn.what).toUpperCase(), x, y, z, on ? GOLD[4] : PALE, { f: LAB, ls: .2 }); txt(c, (max(0, warn.ms) / 1000).toFixed(1), x + w, y + 27 * k, 25 * k, on ? GOLD[4] : PALE, { a: 'right' }) } else for (const l of wrap(c, b.text, 14.5 * k, w, LAB, 0).slice(0, G.land ? 6 : 5)) { txt(c, l, x, y, 14.5 * k, PALE, { f: LAB }); y += 17 * k }
}
function bossBoards(app, c, G, v, t) {
  const A = v.boss && v.boss.actions; if (!A || !A.length) return; const k = G.land ? 1.35 : 1, w = 116 * k, h = 47 * k, x = G.land ? 26 : 6; let y = G.plank.y - 24 * k - h; A.slice(0, G.land ? 5 : 4).forEach((a, i) => { const id = 'boss' + i, q = press(id), on = a.can; c.save(); c.translate(x, y + q * 3); c.rotate(i % 2 ? .012 : -.012); key(c, spl(`0,1! ${w},-1! ${w - 3},${h}! 2,${h - 2}!`), on ? RED : '#6b6156', 3 * k, PALE); const ls = wrap(c, a.label.toUpperCase(), 15 * k, w - 14 * k, LAB, .1).slice(0, 2); ls.forEach((l, j) => txt(c, l, 7 * k, (a.cost ? 16 : ls.length > 1 ? 20 : 28) * k + j * 15 * k, 15 * k, PALE, { f: LAB, ls: .1 })); if (a.cost) money(c, a.cost, 7 * k, h - 6 * k, 15 * k, on ? GOLD[4] : BONE, { max: w - 14 * k, word: .8 }); c.restore(); region(id, x, y - 2, w, h + 4, { tap: () => deny(app.act({ type: 'bossAction', id: a.id, arg: a.arg })), label: a.label, key: i ? undefined : 'KeyB' }); y -= h + 7 * k });
}

// ---------- charms and shelf
function charmBox(G, v) { const land = G.land, sh = v.shelf.open; return land ? { x: G.g.x + 60, y: 112, w: G.W - 60 - G.g.x - 60, h: sh ? 96 : 190 } : { x: 236, y: G.lamps.y + 78, w: G.W - 236 - 20, h: (sh ? G.sail.y - 118 : G.sail.y - 10) - G.lamps.y - 78 } }
function charms(app, c, G, v, t) {
  const n = v.perks.length; if (!n) return; const B = charmBox(G, v), CW = 80, CH = 100; let best = { s: 0 }; for (let col = 1; col <= n; col++) { const rows = Math.ceil(n / col), s = min(G.land ? 1.05 : .66, B.w / (col * CW), B.h / (rows * CH)); if (s > best.s + .001) best = { s, col, rows } } const { s, col, rows } = best; S.charmAt = {}; const P = palOf(v.act);
  for (let r = 0; r < rows; r++) { const y = B.y + r * CH * s, sag = 7 * s; c.lineWidth = 2 * G.k; c.strokeStyle = P.ink; c.beginPath(); c.moveTo(G.mast.x, y - 6 * G.k); c.quadraticCurveTo((B.x + G.mast.x) / 2, y + sag * 2, B.x + B.w - min(n - r * col, col) * CW * s - 8 * G.k, y - 3 * G.k); c.stroke() }
  v.perks.forEach((p, i) => { const r = floor(i / col), cx = B.x + B.w - (i % col + 1) * CW * s + 4 * s, u = (cx + 35 * s - B.x) / B.w, y = B.y + r * CH * s + 5 * G.k * sin(clamp(u) * PI) * .8, j = pulse('perk:' + p.id, 3.2), id = 'charm' + i, on = p.button && p.button.ready; S.charmAt[p.id] = { x: cx + 35 * s, y: y + 50 * s };
    if (j > .25) { c.fillStyle = floor(t * 16) % 2 ? GOLD[4] : PALE; const q = 46 * s * (1 + (1 - j) * .7), X = cx + 35 * s, Y = y + 48 * s, st = new Path2D(); for (let a = 0; a < 16; a++) { const g = a / 16 * TAU, R = a % 2 ? q * .72 : q * 1.12; a ? st.lineTo(X + cos(g) * R, Y + sin(g) * R) : st.moveTo(X + cos(g) * R, Y + sin(g) * R) } c.fill(st) }
    c.save(); c.translate(cx + 35 * s, y); c.rotate(sin(t * 1.2 + i * 1.4) * .05 + j * sin(t * 28) * .32); c.scale(s, s); c.translate(-35, 0); charm(c, p.id, t, { jerk: j, gilded: p.gilded }); c.restore();
    if (p.counter) { const q = String(p.counter.n > 999 ? fmt(p.counter.n, { short: true }) : round(p.counter.n)), z = max(13, 17 * s), w = measure(c, q, z) + 8, X = cx + 62 * s, Y = y + 80 * s; key(c, spl(`${X - w / 2},${Y - z * .6}! ${X + w / 2},${Y - z * .7}! ${X + w / 2},${Y + z * .45}! ${X - w / 2},${Y + z * .5}!`), PALE, 2, INK); txt(c, q, X, Y + z * .28, z, INK, { a: 'center' }) }
    if (on) { const l = p.button.label.toUpperCase(), z = max(13, 16 * s), w = measure(c, l, z, LAB, .2) + 10, X = cx + 35 * s, Y = y + 94 * s; key(c, spl(`${X - w / 2},${Y - z * .7}! ${X + w / 2},${Y - z * .7}! ${X + w / 2},${Y + z * .4}! ${X - w / 2},${Y + z * .4}!`), RED, 2.4, floor(t * 5) % 2 ? GOLD[4] : PALE); txt(c, l, X, Y + z * .22, z, PALE, { f: LAB, a: 'center', ls: .2 }) }
    region(id, cx, y, CW * s, CH * s, { label: p.name + '. ' + p.text, tap: e => { if (on && (e.key || e.held < 400)) { deny(app.act({ type: 'perk', id: p.id })); return } S.tag = S.tag === p.id ? null : p.id; S.tagT = 0; app.sfx('paper') } }) });
}
function hangTag(app, c, G, v, t) {
  if (!S.tag) return; const isW = S.tag === 'weather', p = isW ? (v.weather && { ...v.weather }) : v.perks.find(p => p.id === S.tag); if (!p) { S.tag = null; return } S.tagT += kit.dt; if (S.tagT > (isW ? 3.6 : 9)) { S.tag = null; return }
  const k = G.land ? 1.45 : 1, w = min(330 * k, G.W - 36), x = G.land ? G.g.x - w - 60 : 18, a = back(min(1, S.tagT * 5), 1.4), T = p.gilded && p.gildText ? p.gildText : p.text, L = wrap(c, T, 18.5 * k, w - 36 * k, LAB, .1), h = (62 + L.length * 23 + (p.counter ? 22 : 0)) * k, y = (G.land ? 150 : G.lamps.y + 176);
  c.save(); c.translate(x + w * .5, y - 30); c.rotate((1 - a) * .25 + sin(t * 1.6) * .006); c.translate(-w * .5, 30 - (1 - a) * 160); c.lineWidth = 2 * k; c.strokeStyle = INK; c.beginPath(); c.moveTo(w / 2, -300); c.lineTo(w / 2, 14 * k); c.stroke();
  key(c, spl(`${16 * k},0! ${w * .5},${3 * k} ${w - 16 * k},0! ${w},${18 * k}! ${w - 3},${h * .5} ${w},${h}! ${w * .5},${h - 4} 0,${h}! 3,${h * .5} 0,${18 * k}!`), PALE, 3.4 * k, INK); c.fillStyle = INK; c.beginPath(); c.arc(w / 2, 12 * k, 4.6 * k, 0, TAU); c.fill(); txt(c, p.name.toUpperCase(), 18 * k, 42 * k, fit(c, p.name.toUpperCase(), 25 * k, w - 36 * k), isW ? INK : RED, { sy: 1.12 }); L.forEach((l, i) => txt(c, l, 18 * k, (67 + i * 23) * k, 18.5 * k, INK, { f: LAB, ls: .1 })); if (p.counter) txt(c, `${fmt(p.counter.n)}${p.counter.max ? ' of ' + p.counter.max : ''} ${p.counter.label}`, 18 * k, h - 14 * k, 17 * k, RED, { f: LAB }); c.restore();
  region('tag', x, y, w, h, { tap() { S.tag = null } });
}
let mini = null;
function shelf(app, c, G, v, t) {
  if (!v.shelf.open) { S.shelfIn = 0; return } if (S.shelfIn === 0) { setEase('shelfin', 0); S.shelfIn = 1 } const e = ease('shelfin', 1, 6), P = palOf(v.act), n = v.shelf.slots.length || v.shelf.places, land = G.land, k = G.k, cols = land ? n : Math.ceil(n / 2), rows = Math.ceil(n / cols), X0 = G.shelf.x, W = G.shelf.w, cw = W / cols, rh = land ? 116 : 53; S.slotAt = [];
  for (let r = 0; r < rows; r++) { const y = G.sail.y - (land ? 18 : 15) - (rows - 1 - r) * rh, X = X0 - (1 - e) * -200; c.lineWidth = 1.6 * k; c.strokeStyle = P.ink; c.beginPath(); c.moveTo(X + 6 * k, y); c.lineTo(X + 6 * k, y - rh); c.moveTo(X + W - 6 * k, y); c.lineTo(X + W - 6 * k, y - rh); c.stroke(); key(c, spl(`${X - 3 * k},${y}! ${X + W + 3 * k},${y - 1}! ${X + W + 2 * k},${y + 6 * k}! ${X - 2 * k},${y + 6 * k}!`), INK, 1.8 * k, P.act === 3 ? BONE : PALE);
    for (let j = 0; j < cols; j++) { const i = r * cols + j; if (i >= n) break; const b = v.shelf.slots[i], x = X + cw * (j + .5), q = pulse('slot' + i, 4); S.slotAt[i] = { x, y }; if (!b) { c.lineWidth = 1.6 * k; c.strokeStyle = P.dusk2; c.setLineDash([3 * k, 3 * k]); c.strokeRect(x - 8 * k, y - 31 * k, 16 * k, 29 * k); c.setLineDash([]); continue }
      const s = (land ? .27 : .125) * (1 + q * .35), full = b.age >= b.maxAge; c.save(); c.translate(x - cw * .2, y); c.scale(s, s); if (full) c.rotate(sin(t * 5 + i) * .03); shelfBottle(c, b, v, t); c.restore(); const gx = x + cw * .02, lab = '×' + fmt(Math.pow(2, b.age), { short: true }); txt(c, lab, gx, y - (land ? 60 : 27), fit(c, lab, (land ? 30 : 15.5) * (1 + q * .4), cw * .5, LAB), full ? RED : P.ink, { f: LAB }); const vs = fmt(b.value, { short: true }); txt(c, vs, gx, y - (land ? 34 : 12), fit(c, vs, land ? 22 : 13.5, cw * .5), P.ink); c.fillStyle = P.ink; c.fillRect(gx, y - (land ? 24 : 8), cw * .42, land ? 9 : 5); c.fillStyle = full ? RED : GOLD[3]; c.fillRect(gx + 1, y - (land ? 23 : 7), (cw * .42 - 2) * (full ? 1 : b.share), land ? 7 : 3);
      region('slot' + i, x - cw / 2, y - rh + 4, cw, rh + 4, { tap: () => deny(app.act({ type: 'sellShelf', slot: i })), label: `Shelved bottle worth ${fmt(b.value)}. Sell` }) } }
}
function shelfBottle(c, b, v, t) { key(c, spl('-30,-342! 30,-342! 34,-334 30,-322! 23,-318! 22,-296 25,-278 42,-260 62,-244 72,-218 73,-190 71,-20 66,-6 56,0! -56,0! -66,-6 -71,-20 -73,-190 -72,-218 -62,-244 -42,-260 -25,-278 -22,-296 -23,-318! -30,-322! -34,-334'), INK, 12, PALE); c.fillStyle = PALE; const y = ringY(b.ring, v.bottle.rings); c.fillRect(-52, -238, 104, 222); c.fillStyle = b.age >= b.maxAge ? RED : GOLD[2]; c.fillRect(-52, y, 104, -14 - y); c.fillStyle = INK; for (let i = 0; i < min(7, b.age); i++) c.fillRect(-52, y + 10 + i * 24, 104, 8) }

// ---------- plank furniture
function plankThings(app, c, G, v, t) {
  const y = G.plank.y, h = G.plank.h, k = G.land ? 1.35 : 1, b = v.bottle, P = G.price; if (S.see.ban && (!S.first || v.stats.earned > 400 || v.leg.i > 0)) {
    const id = 'amount', q = press(id), x = G.land ? 44 : 8, w = 66 * k, lab = { 1: '×1', 10: '×10', next: 'NEXT', max: 'MAX' }[S.amount]; key(c, spl(`${x},${y + 7 * k + q * 2}! ${x + w},${y + 6 * k + q * 2}! ${x + w - 2},${y + h - 8 * k + q * 2}! ${x + 2},${y + h - 7 * k + q * 2}!`), S.amount === 1 ? '#3A312A' : RED, 2 * k, BONE); txt(c, 'BUY', x + 6 * k, y + 19 * k + q * 2, 13 * k, BONE, { f: LAB, ls: .6 }); txt(c, lab, x + w / 2, y + 36 * k + q * 2, 19 * k, PALE, { a: 'center', f: LAB, ls: .2 }); region(id, x - 4, y, w + 8, h, { tap() { S.amount = AMOUNTS[(AMOUNTS.indexOf(S.amount) + 1) % 4]; app.sfx('ui') }, key: 'KeyQ', label: 'Buy amount ' + lab }) }
  // the price is lettered on the plank under the glass
  const pr = b.holding ? b.price : 0, past = b.verdict === 'greedy', on = b.verdict === 'honest' || b.verdict === 'true', stg = S.cracked && b.ready < 1; const s = stg ? 'CRACKED' : b.holding && pr > 0 ? fmt(pr, { short: !G.land }) : S.sumT < .8 && S.sum && S.sum.src === 'thumb' ? fmt(S.sum.total, { short: !G.land }) : v.customer && v.customer.line == null && !v.customer.hidden ? 'DARE' : 'HOLD', z = fit(c, s, P.s, P.w) * (1 + (S.ringP || 0) * .16); txt(c, s, P.x + 2 * k, P.y + 2 * k, z, on ? GOLD[2] : RED, { a: 'center', sy: 1.12 }); txt(c, s, P.x, P.y, z, on ? GOLD[4] : past ? '#FF9A92' : PALE, { a: 'center', sy: 1.12 });
  const side = [], left = v.toll.left / 1000; if (v.toll.canMercy && left < 16 && !v.toll.canPay) side.push({ id: 'mercy', a: 'MERCY +15', b: v.toll.mercyCost, pearl: 1, act: { type: 'mercy' }, col: RED, key: 'KeyM' });
  if (v.debt.open) { if (v.debt.owed > 0) side.push({ id: 'repay', a: 'YOU OWE', b: fmt(v.debt.owed, { short: true }), act: { type: 'repay' }, col: RED2, key: 'KeyR' }); if (v.debt.canBorrow) side.push({ id: 'borrow', a: 'BORROW', b: fmt(v.debt.offer, { short: true }), act: { type: 'borrow' }, col: '#3A312A', key: 'KeyO' }) }
  const w = (G.land ? 150 : 72) * 1; side.slice(0, 2).forEach((o, i) => { const x = G.W - (G.land ? 44 : 7) - (i + 1) * (w + 5 * k), q = press(o.id); key(c, spl(`${x},${y + 7 * k}! ${x + w},${y + 6 * k}! ${x + w - 2},${y + h - 7 * k}! ${x + 2},${y + h - 7 * k}!`), o.col, 2 * k, BONE); txt(c, o.a, x + 5 * k, y + 20 * k + q * 2, fit(c, o.a, 14 * k, w - 10 * k, LAB, .2), PALE, { f: LAB, ls: .2 }); if (o.pearl) { pearl(c, x + 13 * k, y + 32 * k, 5.6 * k); txt(c, String(o.b), x + 23 * k, y + 38 * k, 17 * k, PALE) } else txt(c, o.b, x + 5 * k, y + 37 * k + q * 2, fit(c, o.b, 17 * k, w - 10 * k), GOLD[4]); region(o.id, x, y - 2, w, h + 4, { tap: () => deny(app.act(o.act)), key: o.key, label: o.a + ' ' + o.b }) });
}
function weather(app, c, G, v, t) {
  if (!v.weather) return; const k = G.land ? 1.6 : 1, n = v.weather.name.toUpperCase(), z = 14 * k, w = measure(c, n, z, LAB, .4) + 24 * k, x = G.land ? 44 : 14, y = G.land ? 226 : G.money.y + 10, f = sin(t * 3) * 1.5 * k; if (S.weatherSeen !== v.weather.id + v.leg.i) { S.weatherSeen = v.weather.id + v.leg.i; if (!S.tag) { S.tag = 'weather'; S.tagT = 0 } } key(c, spl(`${x},${y}! ${x + w * .5},${y + f} ${x + w},${y - f}! ${x + w - 8 * k},${y + 11 * k}! ${x + w},${y + 22 * k - f}! ${x + w * .5},${y + 22 * k + f} ${x},${y + 22 * k}!`), INK, 2 * k, PALE); txt(c, n, x + 8 * k, y + 16 * k, z, PALE, { f: LAB, ls: .4 }); region('weather', x, y - 6, w, 34 * k, { tap() { S.tag = 'weather'; S.tagT = 0 }, label: v.weather.name + '. ' + v.weather.text });
}
function field(c, G, v, t) {
  for (const f of v.field) { const [x, y] = fieldAt(G, f), k = G.k, s = k * (1 + .08 * sin(t * 5 + f.id)), got = S.stroke && S.stroke.ids.includes(f.id), dying = f.left < 1500 && floor(t * 10) % 2; if (dying) continue; c.save(); c.translate(x, y - abs(sin(t * 3 + f.id)) * 3 * k); c.scale(s, s); c.rotate(sin(f.id * 7) * .6); key(c, spl('0,-20! 9,-5! 16,8! 3,6! -4,17! -8,3! -17,-3! -5,-6!'), got ? GOLD[4] : PALE, 3.4, INK); c.fillStyle = RED; c.fill(spl('0,-11! 4,-2! 2,4! -3,1!')); c.restore(); region('f' + f.id, x - 24 * k, y - 24 * k, 48 * k, 48 * k, { down: e => { S.stroke = { ids: [f.id], pts: [[e.x, e.y, kit.t]] } }, move: sweep, up: endStroke, cancel: endStroke, label: f.kind }) }
  const Z = S.stroke; if (Z && Z.pts.length > 1) { const P = Z.pts.filter(p => kit.t - p[2] < .4); if (P.length > 1) { c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); P.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.lineWidth = 9 * G.k; c.strokeStyle = INK; c.stroke(); c.lineWidth = 5 * G.k; c.strokeStyle = GOLD[4]; c.stroke() } }
}

// ---------- the glass and whoever is waiting for it
function glassy(app, c, G, v, t, dt) {
  const g = G.g, b = v.bottle, e = see('plank', 5), r = b.ready, tell = b.tell; S.ringP = pulse('ring', 7); S.sl = lerp(S.sl || 0, b.holding ? 1 : 0, .1);
  const k = px(g.s), slosh = sin(t * 2.1) * (3 + S.ringP * 10 + S.sl * 2);
  if (S.gone) { const q = S.gone; q.t += dt; const u = q.t / (q.shelf ? .3 : .26); if (u >= 1) S.gone = null; else { let x, y, s, a; if (q.shelf) { const to = (S.slotAt && S.slotAt[q.slot]) || { x: G.shelf.x, y: G.shelf.y }; x = lerp(g.x, to.x, u); y = lerp(g.y, to.y, u) - sin(u * PI) * 60 * G.k; s = lerp(1, .22, u); a = u * TAU } else { x = g.x - u * u * 150 * G.k; y = g.y - sin(u * PI) * 46 * G.k; s = 1 - u * .3; a = -u * 1.1 } c.save(); c.translate(x, y); c.scale(g.s * s, g.s * s); c.translate(0, -170); c.rotate(a); c.translate(0, 170); drawBottle(c, q.v, t, { k, pos: q.pos, bare: 1, slosh: 12 }); c.restore() } }
  if (S.cracked) { if (r >= 1) S.cracked = false; else { c.save(); const u = clamp((r - .5) / .4); c.translate(g.x - u * u * 260 * G.k, g.y); c.scale(g.s, g.s); c.rotate(-u * .3); drawStump(c); c.restore() } }
  const slide = S.cracked ? clamp((r - .7) / .3) : r, off = (1 - (1 - Math.pow(1 - slide, 3))) * (G.W - g.x + 90 * G.k); if (S.cracked && slide <= 0) return;
  c.save(); c.translate(g.x + off + (1 - e) * 300 * G.k, g.y); c.scale(g.s, g.s); c.rotate(off * -.0006);
  if (tell > 0 && !kit.calm) c.translate(sin(t * 91) * (2 + 7 * tell), cos(t * 77) * 2 * tell); const lift = v.shelf.open && b.holding ? S.lift : 0; c.translate(0, -lift * 70); const pop = 1 + S.ringP * .035; c.scale(pop, 1 + S.ringP * .05); drawBottle(c, v, t, { k, pop: S.ringP, slosh }); c.restore();
  if (lift > .25) { c.save(); c.translate(g.x, G.mouth.y - 30 * G.k - lift * 40); const z = 20 * G.k; txt(c, 'SHELVE IT', 0, 0, z, lift > .72 ? GOLD[4] : PALE, { a: 'center', f: LAB, w: 4 * G.k, kc: INK, ls: .4 }); c.restore() }
  // the glass complains: the whole print leans in to watch
  if (tell > 0) { const p = new Path2D(), n = 26, cx = g.x, cy = g.y - 170 * g.s, D = hypot(G.W, G.H), f = floor(t * 24); for (let i = 0; i < n; i++) { const a = i / n * TAU + (f % 2) * .07, q = .5 + .5 * sin(i * 5.3 + f), r0 = lerp(D * .62, 130 * G.k, tell * (.72 + .28 * q)); wedge(p, cx + cos(a) * D, cy + sin(a) * D, cx + cos(a) * (r0 + D) / 2, cy + sin(a) * (r0 + D) / 2, cx + cos(a) * r0, cy + sin(a) * r0, (5 + 16 * tell) * G.k, .12) } c.fillStyle = f % 4 < 2 ? RED : palOf(v.act).ink; c.fill(p) }
}
function patron(c, G, v, t, dt) {
  const C = S.cust, p = G.patron, f = v.customer ? v.customer.face : 0; if (!v.customer) return; if (C.seq !== v.customer.seq) { if (C.seq) C.old = { face: C.face, t: 0, mood: C.mood === 'idle' ? 'pleased' : C.mood }; C.seq = v.customer.seq; C.face = f; C.in = 0; C.mood = 'idle' }
  C.in = min(1, C.in + dt * 4.2); C.at += dt; const mood = v.bottle.holding && v.bottle.tell > 0 ? 'gasp' : C.at < 1 ? C.mood : 'idle', o = { act: v.act }; try { if (C.old) { C.old.t += dt * 3.4; if (C.old.t < 1) drawPatron(c, p.x + 80 * p.s, p.y, p.s, t, { ...o, face: C.old.face, mood: C.old.mood, leave: C.old.t }); else C.old = null } drawPatron(c, p.x + 80 * p.s, p.y, p.s, t, { ...o, face: C.face, mood, enter: C.in }) } catch (e) { S.patronErr || console.error(S.patronErr = e) }
}

// ---------- talk
function talk(app, c, G, v, t, dt) {
  if (!S.say && S.queue.length && !v.bottle.tell) { S.say = S.queue.shift(); app.sfx('blip', { who: S.say.who }) } const q = S.say; if (!q) return null; q.t += dt; if (q.t > q.dur) { S.say = null; return null } return q;
}
function leaning(app, c, G, q, t) { // a backer comes round the mast, says it, goes
  const id = FACE[q.who]; if (!id) return; const k = G.land ? 1.18 : .62, u = min(1, q.t * 3.2), z = q.dur - q.t < .3 ? 1 - (q.dur - q.t) / .3 : 0, off = ((1 - back(u, 1.3)) + z * z) * 330 * k; c.save(); c.translate(G.W + off, G.plank.y); c.scale(k, k); drawBacker(c, id, t, k, { mood: q.mood || 'pleased', talk: q.t < q.dur - .8 }); c.restore();
  const B = { x: -226, y: -218, w: 222, h: 206 }, x = G.W + off + B.x * k, y = G.plank.y + B.y * k, w = B.w * k, h = B.h * k; let zt = (G.land ? 32 : 21), L; for (; zt > 12; zt -= 1) { L = wrap(c, q.text, zt, w - 14 * G.k); if (L.length * zt * .95 < h - 28 * G.k) break } c.fillStyle = RED; c.fill(spl(`${x - 6 * G.k},${y - 2}! ${x + w * .5},${y - 6} ${x + w + 40},${y}! ${x + w + 40},${y + h}! ${x + w * .4},${y + h + 5} ${x - 10 * G.k},${y + h}! ${x - 2 * G.k},${y + h * .5}`)); txt(c, TITLES[id], x + 6 * G.k, y + 17 * G.k, fit(c, TITLES[id], G.land ? 20 : 14, w - 10, LAB, .4), GOLD[4], { f: LAB, ls: .4 }); const nL = L.length * min(1, q.t * 3.4); L.forEach((l, i) => { if (i < nL) txt(c, l, x + 6 * G.k, y + 17 * G.k + zt * (.98 + i * .95), zt, PALE) });
}
function captions(app, c, G, q, v, t) {
  if (FACE[q.who]) return; const k = G.land ? 1.5 : 1, a = min(1, q.t * 6, (q.dur - q.t) * 6), moon = q.who === 'moon', crowd = q.who === 'crowd', w = moon ? 190 * k : crowd ? 176 * k : min(340 * k, G.W - 40), z = (crowd ? 17.5 : 18) * k, L = wrap(c, q.text, z, w - 24 * k, LAB, .1), W = min(w, max(...L.map(l => measure(c, l, z, LAB, .1))) + 24 * k), h = L.length * 21 * k + 15 * k; let x, y;
  if (moon) { x = G.moon.x + (G.land ? 150 : 74); y = G.moon.y - G.moon.r * .78 - h * .5 + (G.land ? 0 : 60) } else if (crowd) { x = G.patron.x + 88 * G.patron.s * 2.1; y = G.patron.y - 470 * G.patron.s - h } else { x = G.land ? G.g.x - W - 90 : (G.W - W) / 2; y = G.land ? G.plank.y - 150 : G.mouth.y - h - 26 }
  x = clamp(x, 8, G.W - W - 8); c.save(); c.translate(x + W / 2, y + h / 2); c.scale(1, a); c.rotate(crowd ? -.015 : .006); c.translate(-W / 2, -h / 2); const box = `2,0! ${W * .5},3 ${W},0! ${W - 3},${h * .5} ${W},${h}! ${crowd ? `${W * .4},${h}! ${W * .16},${h + 20 * k}! ${W * .2},${h}! ` : `${W * .5},${h - 3} `}0,${h}! 3,${h * .5}`; key(c, spl(box), moon ? INK : PALE, 3 * k, moon ? PALE : INK); L.forEach((l, i) => txt(c, l, 12 * k, 24 * k + i * 21 * k - 2, z, moon ? PALE : INK, { f: LAB, ls: .1 })); c.restore();
}

// ---------- the coin
function coinScene(app, c, G, v, t) {
  const cx = G.W / 2, cy = G.H * (G.land ? .47 : .455), z = G.land ? 220 : 138, u = S.iris; if (u >= 1) return; const P = palOf(1);
  c.fillStyle = P.paper; c.beginPath(); c.rect(-2, -2, G.W + 4, G.H + 4); if (u > 0) { const r = hypot(G.W, G.H) * .62 * u * u * (3 - 2 * u) * 1.1; c.arc(cx, cy, r, 0, TAU, true); c.fill('evenodd'); c.lineWidth = 14 * G.k * (1 - u); c.strokeStyle = INK; if (r > 2) { c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke() } } else c.fill();
  const f = u * 1.5, yy = cy - (u ? sin(min(1, f) * PI * .62) * G.H * .34 : 0), sc = u ? max(0, 1 - f * .75) : 1 + press('coin') * -.06; if (sc > .02 && u < .66) { const im = bigCoin(floor((u ? t * 34 : t * 9)), z * px()), sh = z * .5; if (!u) { c.fillStyle = INK; c.fill(spl(`${cx - sh * .84},${cy + z * .56}! ${cx},${cy + z * .515} ${cx + sh * 1.3},${cy + z * .56}! ${cx},${cy + z * .6}`)) } c.drawImage(im, cx - z * sc / 2, yy - z * sc / 2, z * sc, z * sc) }
  if (v.phase === 'coin') { region('coin', cx - z, cy - z, z * 2, z * 2, { down: () => app.act({ type: 'coin' }), tap: e => { if (e.key) app.act({ type: 'coin' }) }, key: ['Space', 'Enter'], label: 'One coin. Tap to spend it.' }); S.coinT = (S.coinT || 0) + kit.dt; if (S.coinT > 2.4) { const a = min(1, S.coinT - 2.4), s = S.coinLine || (S.coinLine = ((app.line('tut.coin', { freshOnly: true }) || [{ text: 'All you have in the world.' }])[0].text)), kk = G.land ? 1.6 : 1; c.globalAlpha = a; txt(c, s, cx, cy + z * .5 + 74 * kk, 19 * kk, INK, { f: LAB, a: 'center', ls: .2 }); c.globalAlpha = 1 } }
}

// ---------- tutoring, first night only: one thing at a time, when it is about to matter
function tutor(app, v) {
  if (!S.first || v.phase !== 'stall') return; const b = v.bottle, cu = v.customer; if (S.see.plank && !S.pours) { if (S.idle > .5) whisper('tap') } if (S.pours === 1 && cu && cu.line > 1) whisper('hold'); if (S.pours === 2) whisper('line'); if (S.honest === 2 && S.pours > 2) whisper('rings'); if (cu && cu.line == null && !cu.hidden) whisper('dare');
  if (S.see.ban && v.wares[0].can.one) whisper('buy'); if (v.wares[0].hand.can) whisper('hand'); if (v.wares[1] && v.wares[1].state === 'open') whisper('ware'); if (S.see.toll && S.pours > 5) whisper('toll'); if (v.toll.canPay) whisper('pay'); if (v.shelf.open) whisper('shelf'); if (v.debt.open) whisper('debt'); if (v.boss) whisper('boss');
}

export default {
  /** A new night. */
  fresh(app) { const f = app.runInfo && app.runInfo.first; S = fresh(); S.app = app; S.first = f; crowdState.shown = undefined; crowdState.walk.length = 0; crowdState.wave = null; for (const k of [...kit.anim.keys()]) if (/^(see|banin|ms|share|gold|shelfin|bossbar)/.test(k)) kit.anim.delete(k) },
  resumed(app) { this.fresh(app); S.iris = 1; S.pours = 9; S.honest = 9; S.shown = app.v.money; S.first = app.runInfo.first && app.v.leg && app.v.leg.i < 1 },
  enter(app) { if (S.app !== app) this.fresh(app); if (app.v.phase !== 'coin' && !S.pours && S.iris === 0) { S.iris = 1; S.shown = app.v.money } S.cust.seq = 0; S.sum = null; S.gone = null; S.cracked = false; S.pearl = 0; fx.clear(); app.bannerAt = i => S.at && S.at[i]; app.charmAt = id => S.charmAt && S.charmAt[id] },
  leave() { S.hold = S.drag = S.stroke = null; S.tag = null },
  /** Every core event passes here, whatever screen is up. */
  hear(app, list) {
    if (!S.app) return; const v = app.v; for (const e of list) switch (e.e) {
      case 'press': S.lastPour = kit.t; break; case 'ring': bump('ring', 1); break;
      case 'honest': case 'true': S.honest++; S.cust.mood = 'pleased'; S.cust.at = 0; if (S.first) whisper('honest'); else bark(e.e === 'true' ? 'bark.true' : 'bark.streak', e.streak > 4 ? .2 : .03, 22); break;
      case 'greedy': S.cust.mood = 'sour'; S.cust.at = 0; if (S.first) whisper('greedy'); else bark('bark.greedy', .16, 20); break; case 'under': S.cust.mood = 'idle'; break;
      case 'sale': if (e.src === 'thumb') { S.pours++; S.idle = 0; nextInLine(); S.gone = { t: 0, pos: e.ring, v: { bottle: { ...v.bottle, tell: 0, holding: false, ware: e.ware }, wares: v.wares } } } if (e.src !== 'hand') { S.sum = e.sum; S.sumT = 0; bump('sail', 1) } if (e.src === 'thumb' && e.ring >= v.bottle.rings) { if (S.first) whisper('brim'); else bark('bark.brim', .3, 18) } break;
      case 'crack': S.cracked = true; S.cust.mood = 'gasp'; S.cust.at = 0; S.gone = null; if (S.first) whisper('crack'); else bark('bark.crack', .4, 16); break;
      case 'shelved': S.gone = { t: 0, shelf: 1, slot: e.slot, pos: v.shelf.slots[e.slot] ? v.shelf.slots[e.slot].ring : 3, v: { bottle: { ...v.bottle, tell: 0, holding: false }, wares: v.wares } }; nextInLine(); break;
      case 'milestone': bark('bark.milestone', .2, 24); break; case 'hire': bark('bark.hire', .5, 14); break; case 'buy': if (e.first && !S.first) bark('bark.ware', .6, 12); break; case 'tollAfford': if (!S.first) bark('bark.afford', .4, 16); break; case 'tollSoon': if (e.left === 20) bark('bark.soon', .4, 10); break;
      case 'say': say([{ who: e.who, text: e.line }]); break; case 'bossStart': S.bossT = 0; { const l = app.line('boss.' + e.id + '.enter'); if (l) say(l, 'now') } break; case 'bossPhase': case 'bossBeaten': { const l = app.line('boss.' + e.id + (e.e === 'bossBeaten' ? '.beaten' : '.taunt')); if (l) say(l) } break; case 'weather': { const l = Math.random() < .5 && app.line('weather.' + e.id); if (l) say(l) } break;
      case 'coin': S.iris = .001; break; case 'phase': if (e.to !== 'stall') { S.say = null; S.queue = [] } break;
    }
  },
  draw(app, c, L, t, dt) {
    const v = app.v; S.app = app; const G = stage.paper(v.act); reveal(v); S.idle += dt; if (S.iris > 0 && S.iris < 1) S.iris = min(1, S.iris + dt * 1.35); if (v.phase === 'coin') { coinScene(app, c, G, v, t); return } if (S.iris === 0) S.iris = 1;
    region('pour', 0, 0, G.W, G.ban.y - 2, pour); const left = v.toll ? v.toll.left / v.leg.dur : 1, up = ease('sea', clamp(1 - left) * .55 + clamp((15000 - v.toll.left) / 15000) * .45, 3), cr = see('crowd', 3), pl = see('plank', 6);
    const part = app.part; let q = null; // each layer stands alone: one that fails is left out, the rest of the print goes on
    part('sky', () => stage.draw(app, c, L, t, 'sky', { up })); part('toll', () => toll(app, c, G, v, t)); part('money', () => { moneyBig(c, G, v, t); sumLine(c, G, v, t) });
    if (v.boss && BOSS_ART[v.boss.id]) part('boss back', () => BOSS_ART[v.boss.id].draw(c, L, t, v.boss, 'back'));
    part('crowd', () => { stage.draw(app, c, L, t, 'crowd', { n: round(queueSize(v.crowd) * cr) }); field(c, G, v, t) });
    part('sail', () => { c.save(); c.translate((1 - see('sail', 5)) * 260 * G.k, 0); stage.draw(app, c, L, t, 'mast'); charms(app, c, G, v, t); shelf(app, c, G, v, t); sail(app, c, G, v, t); c.restore() });
    part('talk', () => { q = talk(app, c, G, v, t, dt); if (q) leaning(app, c, G, q, t) }); part('patron', () => patron(c, G, v, t, dt));
    part('plank', () => { c.save(); c.translate(0, (1 - pl) * 260 * G.k); stage.draw(app, c, L, t, 'plank'); stage.draw(app, c, L, t, 'heap', { bump: pulse('heap', 7), money: v.money }); c.restore(); c.fillStyle = INK; c.fillRect(0, G.plank.y + G.plank.h - 2 + (1 - pl) * 260 * G.k, G.W, G.H) });
    part('glass', () => glassy(app, c, G, v, t, dt)); if (v.boss && BOSS_ART[v.boss.id]) part('boss front', () => BOSS_ART[v.boss.id].draw(c, L, t, v.boss, 'front'));
    if (pl > .9) part('price', () => plankThings(app, c, G, v, t)); part('rail', () => rail(app, c, G, v, t)); part('boss boards', () => bossBoards(app, c, G, v, t)); part('lamps', () => { lamps(c, G, v, t); weather(app, c, G, v, t) }); part('fx', () => fx.draw(c, L, t, dt));
    if (q) part('captions', () => captions(app, c, G, q, v, t)); part('tag', () => hangTag(app, c, G, v, t)); part('tutor', () => tutor(app, v)); part('coin', () => coinScene(app, c, G, v, t));
    if (!S.first && S.idle > 9 && v.phase === 'stall') { bark('bark.idle', .02, 20) }
  },
  key(app, code, down, ev) {
    const v = app.v; if (!v || v.phase !== 'stall') return false; if (code === 'Space') { if (ev.repeat) return true; if (down && kit.focus && kit.usedKeys) return false; S.idle = 0; app.actAt(down ? 'press' : 'release', ev.timeStamp); return true }
    if (!down) return false; if (code === 'ArrowUp' || code === 'KeyW') { if (v.bottle.holding) { app.actAt('shelve', ev.timeStamp); return true } return false } if (code === 'KeyH' && !ev.repeat) { const w = v.wares.filter(w => w.owned && !w.hand.has).sort((a, b) => a.hand.cost - b.hand.cost)[0]; if (w) hireIt(w.i); return true }
    if (code.startsWith('Digit')) { const i = (+code.slice(5) + 9) % 10, w = v.wares[i]; if (!w || w.state === 'hidden') return true; if (ev.shiftKey) { if (w.owned) app.act({ type: 'fill', ware: i }) } else buyIt(i, ev.repeat); return true } return false;
  },
};
