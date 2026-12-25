// The loop. Time, saves, sound, story picks, and which screen is up. The rules are in core; the pictures are in the screens.
import { kit, initKit, beginFrame, endFrame, mend, region, held, press, bump, focused, ease, setEase } from './kit.js';
import { BONE, PALE, DUSK, INK, RED, GOLD, NUM, LAB, starved, clamp, min, max, floor, exp, sin, spl, cut, key, txt, wrap, fit, measure } from '../art/ink.js';
import { newRun, step, act, view, drainEvents, serialize, deserialize, fmt, meta, PERK_BY_ID } from '../core/index.js';
import { stage, geo, palOf } from '../art/stage.js';
import { fx } from '../art/fx.js';
import { createAudio } from '../audio/index.js';
import * as STORY from '../story/index.js';
import { pick, pickDawn, mark, render } from '../story/select.js';
import stall from './stall.js';
import { bot, prepare } from './bot.js';

// ---------- screens. A missing one gets the plain bill below. (A require right inside a try may be missing at build time.)
const SCREENS = { stall }, add = (k, m) => { const d = m && (m.default || m); if (d && d.draw && d.draw.length) SCREENS[k] = d };
try { add('draft', require('./draft.js')) } catch { /* the plain bill */ }
try { add('lane', require('./lane.js')) } catch { /* the plain bill */ }
try { add('stop', require('./stop.js')) } catch { /* the plain bill */ }
try { add('toll', require('./toll.js')) } catch { /* the plain bill */ }
try { add('over', require('./over.js')) } catch { /* the plain bill */ }
try { add('dawn', require('./dawn.js')) } catch { /* the plain bill */ }
try { add('title', require('./title.js')) } catch { /* the plain bill */ }
try { add('pause', require('./pause.js')) } catch { /* the plain bill */ }
const OF_PHASE = { coin: 'stall', stall: 'stall', tollResult: 'toll', draft: 'draft', lane: 'lane', stop: 'stop', over: 'over' };

// ---------- keeping things. Two copies each, newest good one wins.
const sum = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36) };
const store = {
  n: {}, get(k) { let best = null, bn = -1; for (const s of 'ab') try { const q = localStorage.getItem('mw.' + k + '.' + s); if (!q) continue; const [n, c, ...r] = q.split('|'), t = r.join('|'); if (sum(t) === c && +n > bn) { bn = +n; best = t } } catch { /* private window */ } this.n[k] = max(this.n[k] || 0, bn + 1); return best },
  set(k, t) { const n = this.n[k] = (this.n[k] || 0) + 1; try { localStorage.setItem('mw.' + k + '.' + 'ab'[n % 2], n + '|' + sum(t) + '|' + t) } catch { /* full or private: play on */ } },
  drop(k) { for (const s of 'ab') try { localStorage.removeItem('mw.' + k + '.' + s) } catch { /* fine */ } },
};

const Q = new URLSearchParams(location.search), DEBUG = [...Q.keys()].length > 0, SPEED = clamp(+Q.get('speed') || 1, .1, 40);
let name = '', screen = null, params = null, overlay = null, last = 0, saveAt = 0, wipe = null, toasts = [], over = null, hidden = false, dt = 0;
const storyRng = Math.random;

export const app = {
  state: null, v: null, profile: meta.newProfile(), events: [], audio: null, story: STORY, runInfo: null, result: null, perf: { n: 0, sum: 0, worst: 0, core: 0 }, last: 0,
  settings: { music: .8, sfx: .9, muted: false, calm: false },
  /** Send an action. Returns {ok, why?}. */
  act(a) { if (!app.state) return { ok: false, why: '' }; const r = act(app.state, a) || { ok: true }; app.v = view(app.state); return r },
  /** Same, but at the instant the finger really moved (event.timeStamp), so a slow frame never costs anybody a ring. */
  actAt(type, evT, more) { const s = app.state; if (!s) return { ok: false }; let at = 0; if (evT !== undefined) { const d = (evT - last) * SPEED; if (d > 0 && d < 400) { step(s, d); last = evT } else if (d <= 0) at = max(-80, d) } const r = act(s, { type, at, ...more }); app.v = view(s); return r },
  /** Draw one layer. If it breaks, clean up after it and carry on without it. */
  part(n, f) { try { f(); bad.delete(n) } catch (e) { mend(); trouble(n, e) } },
  toast(text) { if (text) { toasts = toasts.filter(t => t.s !== text).slice(-1); toasts.push({ s: text, t: 0 }); kit.say(text) } },
  sfx(n, p) { app.audio.play(n, p) },
  // ---- story
  get mem() { return app.profile.flags.story || STORY.newMemory() }, setMem(m) { app.profile.flags.story = m },
  facts() { return STORY.factsFor(app.mem, app.profile, app.state && app.state.phase !== 'over' ? app.v : null, app.state && app.state.phase !== 'over' ? STORY.extrasOf(app.state) : undefined) },
  /** Pick a line of this kind, remember it was said, return [{who, text}] or null. */
  line(kind, o) { try { const f = app.facts(), e = pick(kind, f, app.mem.seen, storyRng, o); if (!e) return null; app.setMem({ ...app.mem, seen: mark(app.mem.seen, e.id) }); return render(e, f) } catch (e) { if (DEBUG) console.error(kind, e); return null } },
  dawnTalk() { try { const f = app.facts(); return pickDawn(f, app.mem.seen, storyRng).map(e => { app.setMem({ ...app.mem, seen: mark(app.mem.seen, e.id) }); return { id: e.id, tag: e.tag, lines: render(e, f) } }) } catch (e) { if (DEBUG) console.error(e); return [] } },
  // ---- runs
  get savedRun() { const s = store.get('run'); return s ? deserialize(s) : null }, get hasRun() { return !!(app.state && app.state.phase !== 'over') },
  begin(o = {}) {
    const first = app.profile.runs === 0; app.runInfo = { seed: o.seed || Q.get('seed') || String(floor(Math.random() * 1e9)), vessel: o.vessel || app.lastVessel || 'errand', tide: o.tide ?? app.profile.tide, first }; if (!app.profile.vessels.includes(app.runInfo.vessel)) app.runInfo.vessel = 'errand'; app.lastVessel = app.runInfo.vessel;
    app.state = newRun({ seed: app.runInfo.seed, vessel: app.runInfo.vessel, tide: app.runInfo.tide, meta: meta.forRun(app.profile) }); app.result = null; over = null; fx.clear(); stall.fresh && stall.fresh(app); app.v = view(app.state); name = ''; saveRun();
  },
  resume(s) { app.state = s; app.runInfo = { seed: s.seed, vessel: s.vessel, tide: s.tide, first: !!s.meta.first }; over = null; fx.clear(); app.v = view(s); stall.resumed && stall.resumed(app); name = '' },
  quit() { store.drop('run'); app.state = null; app.go('title') },
  saveProfile() { store.set('prof', meta.serializeProfile(app.profile)) }, saveRun, saveSettings() { store.set('set', JSON.stringify(app.settings)); applySettings() },
  /** 'begin' {vessel,tide,seed} a new night; 'continue' back to the run; 'pause' lies on top; 'back' closes it; or any screen by name. */
  go(n, p) {
    if (n === 'begin' || n === 'run') return app.begin(p || {}); if (n === 'pause') { overlay = SCREENS.pause || BILL; overlay.enter && overlay.enter(app, p || {}); if (app.state && app.v.bottle && app.v.bottle.holding) act(app.state, { type: 'cancel' }); saveRun(); return }
    if (n === 'back' || n === 'resume' || (n === 'continue' && overlay)) { if (overlay) { overlay.leave && overlay.leave(app); overlay = null; last = now(); return } if (n !== 'continue') { over = null; name = ''; return } }
    if (n === 'continue') { if (app.hasRun) { over = null; name = ''; return } const s = app.savedRun; return s && s.phase !== 'over' ? app.resume(s) : app.begin(p || {}) }
    if (overlay) { overlay.leave && overlay.leave(app); overlay = null } over = { n, p: p || {} }; name = '';
  },
  get paused() { return !!overlay },
};
const now = () => performance.now();
function saveRun() { if (app.state && app.state.phase !== 'over') store.set('run', serialize(app.state)) }
function applySettings() { const s = app.settings; app.audio.setVolumes({ music: s.music, sfx: s.sfx }); app.audio.setMuted(s.muted); kit.calm = s.calm || matchMedia('(prefers-reduced-motion: reduce)').matches }

function show(n, p) {
  if (screen && screen.leave) screen.leave(app); const from = name; name = n; params = p || {}; screen = SCREENS[n] || BILL; stage.dirty(); kit.bg.canvas.style.clipPath = '';
  if (from && !kit.calm && (n === 'lane' || from === 'lane' || n === 'dawn' || n === 'title' || from === 'title' || n === 'over')) wipe = { t: 0, col: n === 'lane' ? RED : INK };
  screen.enter && screen.enter(app, params);
}
function route() {
  if (over) { if (name !== over.n) show(over.n, over.p); return }
  if (!app.state) { if (name !== 'title') show('title', {}); return }
  const n = OF_PHASE[app.state.phase] || 'stall'; if (n === 'over' && !app.result) endRun(); if (n !== name) { show(n, {}); saveRun() }
}
function endRun() {
  const s = app.state, r = meta.finishRun(app.profile, s); try { const m = STORY.remember(app.mem, STORY.runFacts(view(s), STORY.extrasOf(s))); r.profile.flags.story = m } catch (e) { if (DEBUG) console.error(e) }
  app.result = r; app.profile = r.profile; store.drop('run'); app.saveProfile();
}
/** Advance the run to wall time t (ms). Long gaps are not played: a hidden page is a paused page. */
function stepTo(t) { const d = min(250, t - last); last = max(last, t); if (d > 0 && !hidden && !overlay && app.state && name === 'stall' && !fx.frozen) { let q = d * SPEED; while (q > 0) { step(app.state, min(q, 200)); q -= 200 } } }

// ---------- when something breaks. Keep playing; if it goes on breaking, print smaller; if that does not help, say so on screen.
const bad = new Map(); let note = null, hungry = 0, shrunkAt = 0, mute = 0;
function trouble(n, e) {
  const k = (bad.get(n) || 0) + 1; bad.set(n, k); if (k === 1) console.error(n, e);
  if (k === 20) { stage.dirty(); kit.shrink() } if (k < 60 || note) return;
  note = document.createElement('div'); note.style.cssText = 'position:fixed;left:8px;right:8px;bottom:calc(6px + var(--b));font:12px/1.3 sans-serif;color:#EEE7D7;background:#15110F;padding:6px 8px;pointer-events:none;z-index:9';
  note.textContent = 'Something would not draw (' + n + '): ' + String(e && e.message || e).slice(0, 140); document.body.appendChild(note);
}
function sound(f) { if (mute > 5) return; try { f() } catch (e) { mute++; console.error('sound', e) } } // sound may fail; the game may not
let raf = 0, frames = 0;
function frame(ms) {
  raf = requestAnimationFrame(frame); if (!kit.sized) { last = ms; return }
  if (starved.n > hungry && ms - shrunkAt > 700) { hungry = starved.n; shrunkAt = ms; kit.shrink() } // the phone refused a picture
  beginFrame(ms); dt = kit.dt; const c = kit.c, L = kit.L, T0 = now();
  stepTo(ms); if (app.state) { if (Q.has('auto') && !overlay) bot(app, dt * SPEED); app.v = view(app.state); app.events = drainEvents(app.state) } else app.events = [];
  const ev = app.events; if (ev.length) { sound(() => app.audio.events(ev)); if (name === 'stall') for (const e of ev) fx.on(e, app); if (stall.hear) stall.hear(app, ev) }
  sound(() => { if (app.v && !overlay && name !== 'title' && name !== 'dawn') app.audio.follow(app.v, { tide: app.v.tide }); else app.audio.update({ phase: name === 'dawn' ? 'dawn' : 'title' }) });
  const T1 = now(); route();
  try { screen.draw(app, c, L, kit.t, dt); bad.delete(name) } catch (e) { mend(); trouble(name, e); if (screen !== BILL && screen !== stall && bad.get(name) > 30) { SCREENS[name] = null; screen = BILL } }
  if (overlay) { region('under', 0, 0, L.W, L.H, { block: true }); try { overlay.draw(app, c, L, kit.t, dt) } catch (e) { mend(); console.error('pause', e); overlay = null } }
  drawToasts(c, L); drawWipe(c, L); endFrame();
  if (app.state && ms - saveAt > 5000) { saveAt = ms; if (!DEBUG || Q.has('keep')) saveRun() }
  const T2 = now(), p = app.perf; if (++frames > 40) { p.n++; p.sum += T2 - T0; p.core += T1 - T0; p.worst = max(p.worst, T2 - T0) }
}
function drawToasts(c, L) {
  toasts = toasts.filter(q => (q.t += dt) < 1.7); const q = toasts[toasts.length - 1]; if (!q) return; const G = geo(L), k = L.land ? 1.6 : 1, z = fit(c, q.s, 18 * k, L.W - 60 * k, LAB, .2), w = measure(c, q.s, z, LAB, .2) + 28 * k, u = min(1, q.t * 9, (1.7 - q.t) * 6), y = G.plank.y - 26 * k;
  c.save(); c.translate(L.W / 2, y); c.scale(1, u); c.rotate(-.012); key(c, spl(`${-w / 2},${-17 * k}! ${w / 2 + 4},${-19 * k}! ${w / 2 - 3},${15 * k}! ${-w / 2 - 4},${17 * k}!`), INK, 2.5 * k, PALE); txt(c, q.s, 0, z * .34, z, PALE, { f: LAB, a: 'center', ls: .2 }); c.restore();
}
// The squeegee: a hard band of ink dragged off the new picture.
function drawWipe(c, L) { if (!wipe) return; wipe.t += dt; const u = wipe.t / .34; if (u >= 1) { wipe = null; return } const e = u * u, x = -L.W * .25 + e * L.W * 1.6, s = L.H * .14; c.fillStyle = wipe.col; c.beginPath(); c.moveTo(x + s, 0); c.lineTo(L.W * 2.2, 0); c.lineTo(L.W * 2.2, L.H); c.lineTo(x - s, L.H); c.fill(); c.fillStyle = PALE; const b = 7 + 20 * (1 - u); c.beginPath(); c.moveTo(x + s, 0); c.lineTo(x + s + b, 0); c.lineTo(x - s + b, L.H); c.lineTo(x - s, L.H); c.fill() }

// ---------- the plain bill: any phase without its own picture yet
const BILL = {
  draw(app, c, L, t) {
    const v = app.v; stage.drawBackdrop(app, c, L, t); const land = L.land, k = land ? 1.35 : 1, w = land ? 860 : L.W - 28, x = (L.W - w) / 2, y0 = land ? 90 : L.top + 26, h = L.H - y0 - (land ? 70 : L.bot + 22);
    key(c, spl(`${x},${y0}! ${x + w * .5},${y0 + 5} ${x + w},${y0 - 3}! ${x + w - 4},${y0 + h * .5} ${x + w + 2},${y0 + h}! ${x + w * .5},${y0 + h - 5} ${x - 3},${y0 + h + 3}! ${x + 3},${y0 + h * .5}`), PALE, 3 * k, INK);
    let y = y0 + 58 * k; const X = x + 20 * k, W = w - 40 * k; let kn = 0;
    const head = (s, col = INK) => { const z = fit(c, s, 44 * k, W); txt(c, s, X, y, z, col, { sy: 1.2 }); y += 20 * k }, text = (s, z = 18, col = INK) => { for (const l of wrap(c, s, z * k, W, LAB, .1)) { y += z * 1.22 * k; txt(c, l, X, y, z * k, col, { f: LAB, ls: .1 }) } y += 8 * k };
    const opt = (id, label, sub, tap, o = {}) => { const ls = sub ? wrap(c, sub, 16 * k, W - 24 * k, LAB, .1) : [], hh = (44 + ls.length * 19) * k, q = press('b:' + id), on = !o.off; c.fillStyle = INK; c.fill(spl(`${X - 4},${y}! ${X + W + 4},${y + 2}! ${X + W + 2},${y + hh}! ${X - 2},${y + hh - 2}!`)); if (focused('b:' + id)) { c.lineWidth = 3; c.strokeStyle = GOLD[3]; c.strokeRect(X - 8, y - 4, W + 16, hh + 8) } c.save(); c.translate(0, q * 3); txt(c, label, X + 12 * k, y + 30 * k, fit(c, label, 23 * k, W - (o.cost ? 110 : 26) * k), on ? (o.red ? '#F4545A' : GOLD[4]) : '#8b8172', {}); if (o.cost) txt(c, o.cost, X + W - 12 * k, y + 30 * k, 18 * k, PALE, { f: LAB, a: 'right' }); ls.forEach((l, i) => txt(c, l, X + 12 * k, y + (50 + i * 19) * k, 16 * k, on ? PALE : '#8b8172', { f: LAB, ls: .1 })); c.restore(); region('b:' + id, X, y, W, hh, { tap: () => { const r = tap(); if (r && !r.ok) app.toast(r.why) }, off: o.off, key: o.key || 'Digit' + ++kn, label }); y += hh + 9 * k };
    if (app.paused) { head('A PAUSE'); text('The sea has stopped to look at you.'); opt('go', 'GO ON', '', () => app.go('back'), { key: ['Enter', 'Escape', 'KeyP'] }); opt('mute', app.settings.muted ? 'SOUND: OFF' : 'SOUND: ON', '', () => { app.settings.muted = !app.settings.muted; app.saveSettings() }); opt('calm', app.settings.calm ? 'STILLER PICTURES: ON' : 'STILLER PICTURES: OFF', '', () => { app.settings.calm = !app.settings.calm; app.saveSettings() }); if (app.hasRun) opt('quit', 'GIVE THE NIGHT UP', 'The stall stays where it falls.', () => app.quit(), { red: 1 }); return }
    if (name === 'title' || name === 'dawn') { head(name === 'dawn' ? 'DAWN' : 'MOONWRACK'); text(name === 'dawn' ? 'The tide is back where it belongs.' : 'One coin. One night. The sea is waiting.'); const s = name === 'title' && app.savedRun; if (s) opt('cont', 'CARRY ON', 'Tonight is not over.', () => app.go('continue')); opt('new', 'SPEND THE COIN', 'A new night.', () => app.go('begin'), { key: ['Enter', 'Space'] }); if (name === 'dawn') for (const u of meta.shop(app.profile).filter(u => !u.owned).slice(0, land ? 6 : 5)) opt(u.id, u.name, u.text, () => { const r = meta.buyUnlock(app.profile, u.id); if (r.ok) { app.profile = r.profile; app.saveProfile() } return { ok: r.ok, why: 'Not enough sand.' } }, { cost: u.cost + ' sand', off: !u.can }); return }
    if (v.result) { const r = v.result; head(r.paid ? 'PAID' : 'SHORT', r.paid ? INK : RED); text(r.paid ? `She takes ${fmt(r.due)}. You keep the rest.` : `She wanted ${fmt(r.due)}. You had ${fmt(r.had)}. She takes a lamp.`); if (r.pearls) text(`Pearls: ${r.pearls}`, 22, GOLD[1]); opt('next', 'WALK ON', '', () => app.act({ type: 'next' }), { key: ['Enter', 'Space'] }) }
    else if (v.draft) { const d = v.draft; head(String(d.backer || 'A TABLE').toUpperCase()); if (d.line) text(d.line, 17, RED); d.cards.forEach((q, i) => opt('c' + i, q.name, q.text, () => app.act({ type: 'pickPerk', i }), { red: q.pact })); opt('re', 'NEW BILLS', '', () => app.act({ type: 'reroll' }), { off: !d.canReroll, cost: d.rerollCost + ' pearls', key: 'KeyR' }); opt('skip', 'TAKE NONE', '', () => app.act({ type: 'skipDraft' }), { cost: '+' + d.skipPearls + ' pearls', key: 'KeyS' }) }
    else if (v.lane) { head('PICK A LANTERN'); const all = v.lane.rows.flat(); for (const id of v.lane.choices) { const n = all.find(q => q.id === id); opt('n' + id, n.name || n.kind || 'A light', n.text, () => app.act({ type: 'chooseStop', node: id })) } }
    else if (v.stop) { const s = v.stop; head(String(s.name).toUpperCase()); text(s.text); s.options.forEach(o => opt('o' + o.id, o.label, [o.sub, o.odds].filter(Boolean).join('  '), () => app.act({ type: 'stopChoice', id: o.id }), { off: o.can === false, cost: o.cost ? String(typeof o.cost === 'number' ? fmt(o.cost) : o.cost) : '' })) }
    else if (v.over) { const o = v.over; head(o.won ? 'DAWN' : 'THE SEA IS BACK', o.won ? INK : RED); text(`Best sale ${fmt(o.bigSale ? o.bigSale.total ?? o.bigSale : 0)}. Earned ${fmt(o.earned)}.`); if (app.result) { text(`Sand: ${app.result.sand}`, 22); for (const n of app.result.news) text(n.text) } opt('dawn', 'ON TO THE TEA STALL', '', () => app.go('dawn'), { key: ['Enter', 'Space'] }); opt('again', 'ANOTHER COIN', '', () => app.go('begin')) }
  },
};

// ---------- start
export function start() {
  initKit(); app.audio = createAudio(); try { app.settings = { ...app.settings, ...JSON.parse(store.get('set') || '{}') } } catch { /* defaults */ }
  const prof = store.get('prof'); if (prof && !DEBUG) app.profile = meta.parseProfile(prof); applySettings();
  kit.onAnyInput = () => sound(() => app.audio.unlock());
  kit.onKey = (code, down, ev) => { const s = overlay || screen; if (s && s.key && s.key(app, code, down, ev)) return true; if (down && !ev.repeat && code === 'Escape' && !overlay && name !== 'title') { app.go('pause', { from: name }); return true } return false };
  const hide = () => { hidden = true; if (app.state && app.state.pour) { act(app.state, { type: 'cancel' }) } saveRun(); app.saveProfile() };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hide(); else { hidden = false; last = now() } }); addEventListener('pagehide', hide); addEventListener('pageshow', () => { hidden = false; last = now() });
  window.__mw = { app, kit, fx, stage, geo };
  Promise.all([document.fonts.load('900 20px "Slab"', '48,'), document.fonts.load('900 20px "Label"', 'AB'), document.fonts.load('700 20px "Label"', 'AB')]).catch(() => 0).then(() => {
    last = now(); if (DEBUG) { if (!Q.has('first')) app.profile = { ...app.profile, runs: 1 }; app.begin(); prepare(app, Q); app.v = view(app.state); drainEvents(app.state); if (Q.get('screen')) app.go(Q.get('screen')) }
    else { const s = app.savedRun; if (app.profile.runs === 0 && !s) app.begin(); else if (s && s.phase !== 'over' && app.profile.runs === 0) app.resume(s); else app.go('title') }
    raf = requestAnimationFrame(frame);
  });
}
