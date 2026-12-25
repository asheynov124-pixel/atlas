// The sound of Moonwrack. One object, no DOM beyond the listeners it needs to stay awake on an iPhone.
//   const audio = createAudio();
//   audio.unlock()                              inside any tap, click or key; safe to call every time
//   audio.setVolumes({music, sfx}); audio.setMuted(bool)
//   audio.update({phase, wealth, stallTier, crowd, hands, act, boss, bossPhase, tension, tide, whistle})   about ten times a second
//   audio.follow(view, {whistle})               the same thing, read straight from view(state); also drives the pour. Call each frame if you like
//   audio.events(drainEvents(state))            plays a batch of core events
//   audio.fillStart(ware, line); audio.fill(pos, line, crackAt, wareId, tellStyle, tell); audio.fillStop()
//   audio.play(name, payload)                   any event name in docs/CONTRACT.md, plus the extras listed in play()'s notes below
import { jobs, workshop } from './bank.js';
import { rng, clamp } from './theory.js';
import { createDesk } from './desk.js';
import { createScore } from './score.js';
import { createSfx } from './sfx.js';

// Extras beyond the contract: ui, uiBack, deny, paper, blip {who}, motif {who}, coins {metal|total, n}, brim {total}, lane, gather {ids}, runWon, runLost.
// In a batch, these come with a louder twin and are left out.
const QUIET = new Set(['ring', 'tell', 'press', 'phase', 'copy']);

export function createAudio({ context = null, seed = 7, eager = true, solo = null } = {}) {
  const bank = {}, todo = jobs(), offline = !!context, vol = { music: 0.8, sfx: 0.9 };
  let ctx = null, desk = null, score = null, sfx = null, muted = false, timer = 0, building = 0, lastT = 0, stuck = 0, seen = -1, dead = false, state = { phase: 'title' }, rig = 0;

  /* The workshop. A worker builds the instruments, most urgent first; if there is no worker to be had, they are built here in the gaps between frames. */
  const total = todo.length, seedOf = left => seed * 7919 + left * 131, keep = (name, s) => (bank[name] || (bank[name] = [])).push(s); let hands = null;
  function make() { const [name, fn] = todo.shift(); keep(name, fn(rng(seedOf(todo.length)))); }
  function work() { building = 0; if (!todo.length || dead) return; const t = performance.now(); do make(); while (todo.length && performance.now() - t < 5); building = setTimeout(work, todo.length > 70 ? 8 : 45); }
  function sendOut() {
    try {
      const src = `const W=(${workshop})(),J=W.jobs();J.forEach(([n,f],i)=>{const s=f(W.rng(${seed * 7919}+(J.length-1-i)*131));postMessage([i,n,s],s.ch.map(c=>c.buffer))});close()`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); hands = new Worker(url); let heard = performance.now();
      const giveUp = () => { if (!hands) return; hands.terminate(); hands = null; clearInterval(watch); URL.revokeObjectURL(url); if (!dead && todo.length) building = setTimeout(work, 8); };
      const watch = setInterval(() => { if (!todo.length || performance.now() - heard > 4000) giveUp(); }, 500);
      hands.onerror = e => { if (e.preventDefault) e.preventDefault(); giveUp(); };
      hands.onmessage = e => { heard = performance.now(); const [i, name, s] = e.data; if (!hands || i !== total - todo.length) return; todo.shift(); keep(name, s); };
    } catch { hands = null; building = setTimeout(work, 30); }
  }
  if (offline) while (todo.length) make(); else if (eager) sendOut();

  function build(c) {
    ctx = c; desk = createDesk(ctx, bank, solo); score = createScore(desk, seed + rig); sfx = createSfx(desk, score, seed + 1 + rig); rig++;
    desk.volumes(muted ? 0 : curve(vol.music), muted ? 0 : curve(vol.sfx), true); lastT = ctx.currentTime; score.set(state, 0);
  }
  const curve = v => clamp(v, 0, 1) ** 1.6;
  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

  /* Staying awake. iOS can leave a context 'suspended', 'interrupted' (a call, Siri) or claiming to run with its clock stopped. */
  function wake() { if (!ctx || offline || dead || !visible()) return; if (ctx.state !== 'running' && ctx.state !== 'closed') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } }
  function unlock() {
    if (dead || offline) return true; const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return false;
    if (ctx && (ctx.state === 'closed' || stuck > 25)) { if (ctx.state !== 'closed') ctx.close().catch(() => {}); ctx = null; stuck = 0; } // a dead context is replaced; the instruments are kept
    if (!ctx) { try { build(new AC({ latencyHint: 'interactive' })); } catch { ctx = null; return false; } ctx.onstatechange = () => { if (ctx && ctx.state === 'running') lastT = ctx.currentTime; };
      const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0); if (!timer) timer = setInterval(pump, 60); if (!building && !hands) work(); }
    wake(); return ctx.state === 'running';
  }
  function pump() {
    if (!ctx) return; if (!offline) { if (ctx.state !== 'running') return; if (ctx.currentTime === seen) stuck++; else stuck = 0; seen = ctx.currentTime; }
    const t = ctx.currentTime, dt = clamp(t - lastT, 0, 1); if (dt > 0.045 || offline) { lastT = t; score.set(state, dt); sfx.tick(); } score.pump(offline ? 0.22 : 0.26);
  }
  const onShow = () => { if (!ctx || offline) return; if (visible()) wake(); else { sfx.fillStop(); if (ctx.state === 'running') ctx.suspend().catch(() => {}); } };
  const onHide = () => { if (ctx && !offline) { sfx.fillStop(); if (ctx.state === 'running') ctx.suspend().catch(() => {}); } };
  const onTouch = () => { if (ctx && (ctx.state !== 'running' || stuck > 25)) unlock(); };
  const GEST = ['touchend', 'pointerup', 'click', 'keydown'];
  if (!offline && typeof document !== 'undefined') { document.addEventListener('visibilitychange', onShow); addEventListener('pagehide', onHide); addEventListener('pageshow', onShow); addEventListener('focus', onShow); for (const g of GEST) document.addEventListener(g, onTouch, { capture: true, passive: true }); }

  const ready = () => ctx && (offline || ctx.state === 'running');
  let holding = false;
  const api = {
    unlock, get unlocked() { return !!ready(); }, get context() { return ctx; }, get loading() { return todo.length; }, get voices() { return desk ? desk.voices : 0; }, get section() { return score ? score.section : ''; },
    setVolumes(v = {}) { if (v.music !== undefined) vol.music = +v.music; if (v.sfx !== undefined) vol.sfx = +v.sfx; if (desk) desk.volumes(muted ? 0 : curve(vol.music), muted ? 0 : curve(vol.sfx)); },
    setMuted(m) { muted = !!m; api.setVolumes(); }, get muted() { return muted; }, get volumes() { return { ...vol }; },
    update(s) { state = { ...state, ...s }; if (ready()) pump(); },
    fillStart(ware, line, rings) { if (ready() && !muted) { sfx.fillStart(ware, line, rings); desk.duck(0.8, 0.5, 0.4); } },
    fill(pos, line, crackAt, wareId, style, tell) { if (ready() && !muted) sfx.fill(pos, line, crackAt, wareId, style, tell); },
    fillStop() { if (ready()) sfx.fillStop(); },
    play(name, payload) { if (!ready() || muted) return false; try { return sfx.play(name, payload); } catch (e) { if (offline) throw e; return false; } }, // sound may fail; the game may not
    /** A press in the menus: ui() or ui('coin'), ui('back'), ui('no'). */
    ui(kind) { return api.play(kind === 'back' ? 'uiBack' : kind === 'no' ? 'deny' : kind || 'ui'); },
    /** A batch from drainEvents. Hands' own 'sale' events are dropped in favour of 'handSale'. */
    events(list) { for (const ev of list || []) { if (QUIET.has(ev.e) || ev.e === 'sale' && ev.src === 'hand') continue; if (ev.e === 'sale' && ev.src === 'thumb') sfx && api.fillStop(); api.play(ev.e, ev); } },
    /** Everything update() and fill() need, taken from view(state). extra: {whistle, phase, tide} */
    follow(v, extra = {}) {
      if (!v) return; const w = v.wares || [], tier = w.filter(x => x.owned).length, left = v.toll ? v.toll.left / 1000 : 99, short = v.toll ? 1 - clamp(v.toll.share || 0, 0, 1) : 0;
      const tension = v.phase === 'stall' && !(v.leg && v.leg.waiting) ? clamp((34 - left) / 34, 0, 1) * (0.25 + 0.75 * Math.sqrt(short)) : 0;
      api.update({ phase: v.phase === 'over' ? (v.over && v.over.won ? 'won' : 'lost') : v.phase, wealth: Math.log10(1 + (v.money || 0)), stallTier: Math.max(0, tier - 1), crowd: v.crowd, hands: w.filter(x => x.hand && x.hand.has).length, act: v.act, boss: v.boss ? v.boss.id : null, bossPhase: v.boss ? v.boss.phase : 0, bossShare: v.boss ? v.boss.share : 0, bossSold: v.boss && v.boss.data ? v.boss.data.sold : undefined, tension, tide: v.leg ? clamp((v.leg.i % 4) / 6 + 0.35 * (1 - (v.lamps ?? 3) / Math.max(1, v.lampsMax || 3)) + tension * 0.3, 0, 1) : 0, ...extra });
      const b = v.bottle; if (b && sfx) sfx.rings = b.rings; if (b && b.holding) { const line = v.customer && !v.customer.hidden ? v.customer.line : null; if (!holding) { holding = true; api.fillStart(b.ware, line, b.rings); } api.fill(b.pos, line, b.crackPos, b.ware, b.tellStyle, b.tell); } else if (holding) { holding = false; api.fillStop(); }
    },
    names: () => (sfx ? sfx.names() : []),
    dispose() { dead = true; clearInterval(timer); clearTimeout(building); if (hands) hands.terminate(); hands = null; if (typeof document !== 'undefined' && !offline) { document.removeEventListener('visibilitychange', onShow); removeEventListener('pagehide', onHide); removeEventListener('pageshow', onShow); removeEventListener('focus', onShow); for (const g of GEST) document.removeEventListener(g, onTouch, { capture: true }); } if (ctx && !offline && ctx.state !== 'closed') ctx.close().catch(() => {}); },
  };
  if (offline) build(context);
  return api;
}
