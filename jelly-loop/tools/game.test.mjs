// node --test
//
// Runs the real src/ scripts against a small stand-in for the page, so no browser is needed.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const src = (f) => new URL('../src/' + f, import.meta.url);
const Deal = createRequire(import.meta.url)(src('deal.js').pathname);
const KEY = 'jellyloop1';

class El {
  constructor(tag) {
    Object.assign(this, { tag, kids: [], text: '', className: '', hidden: false, disabled: false, parent: null, named: {} });
    this.style = { setProperty() {} };
  }
  get textContent() { return this.text + this.kids.map((k) => k.textContent).join(''); }
  set textContent(t) { this.kids.forEach((k) => { k.parent = null; }); this.kids = []; this.text = String(t); }
  get lastChild() { return this.kids[this.kids.length - 1]; }
  get isConnected() { return this.tag === '#root' || !!this.parent && this.parent.isConnected; }
  appendChild(k) { k.parent = this; this.kids.push(k); return k; }
  querySelector(q) { return this.named[q] || (this.named[q] = new El(q)); }
  all(test) { return this.kids.flatMap((k) => (test(k) ? [k] : []).concat(k.all(test))); }
  getBoundingClientRect() { return { top: 0, bottom: 40 }; }
  getContext() { return new Proxy({}, { get: (o, k) => k in o ? o[k] : () => ({ addColorStop() {} }), set: (o, k, v) => { o[k] = v; return true; } }); }
  addEventListener() {}
  setAttribute() {}
  scrollIntoView() {}
}

// One browser: pages share its storage and hear about each other's writes.
function browser(save) {
  const pages = [], data = {};
  if (save) data[KEY] = JSON.stringify(save);
  function write(from, k, v) {
    if (data[k] === v) return;
    if (v === undefined) delete data[k]; else data[k] = v;
    pages.forEach((p) => { if (p !== from) p.emit('storage'); });
  }
  function open() {
    const ids = {}, on = {}, timers = [], root = new El('#root');
    const listen = (t, f) => { (on[t] = on[t] || []).push(f); };
    const page = {
      now: Date.parse('2026-12-25T12:00:00'),
      emit(t) { (on[t] || []).forEach((f) => f({})); },
      close() { page.emit('pagehide'); pages.splice(pages.indexOf(page), 1); },
      tick(ms) { page.now += ms; timers.splice(0).forEach((t) => { if (t.at <= page.now) t.f(); else timers.push(t); }); },
      $(id) { return ids[id] || (ids[id] = root.appendChild(new El(id))); },
      button(id, text) { return page.$(id).all((e) => e.tag === 'button' && e.textContent.includes(text))[0]; }
    };
    const ctx = page.g = vm.createContext({
      devicePixelRatio: 1, innerWidth: 390, innerHeight: 800, navigator: {}, console,
      matchMedia: () => ({ matches: false }),
      document: {
        documentElement: new El('html'), hidden: false, getElementById: page.$, querySelector: () => null,
        createElement: (t) => new El(t), createTextNode: (t) => { const e = new El('#text'); e.text = t; return e; }, addEventListener: listen
      },
      localStorage: { getItem: (k) => k in data ? data[k] : null, setItem: (k, v) => write(page, k, String(v)), removeItem: (k) => write(page, k) },
      location: { protocol: 'http:', reload: () => { page.close(); page.reloaded = open(); } },
      setTimeout: (f, ms) => timers.push({ f, at: page.now + (ms || 0) }), setInterval() {}, requestAnimationFrame() {},
      addEventListener: listen, page
    });
    ctx.window = ctx;
    vm.runInContext('Date = class extends Date { constructor(...a) { super(...(a.length ? a : [page.now])); } static now() { return page.now; } };', ctx);
    ['core.js', 'levels.js', 'deal.js', 'render.js', 'home.js', 'app.js'].forEach((f) => vm.runInContext(fs.readFileSync(src(f), 'utf8'), ctx, { filename: f }));
    pages.push(page);
    ctx.save.muted = true;
    return page;
  }
  return { open, stored: () => JSON.parse(data[KEY] || 'null') };
}

const stars = (n) => Array(n).fill(1);
// Finish the round the page is playing as a win.
function win(p) { p.g.game.status = 'won'; p.g.winRound(); }

test('a page never writes an older save over a newer one', () => {
  const b = browser({ v: 6, unlocked: 12, stars: stars(11), coins: 0 }), old = b.open(), other = b.open();
  other.g.startLevel(11, {});
  win(other);
  const after = b.stored();
  assert.equal(after.unlocked, 13);
  other.close();
  assert.equal(old.$('bPlay').textContent, 'Play - Level 13');
  old.close();
  assert.deepEqual([b.stored().unlocked, b.stored().coins, b.stored().wins], [13, after.coins, 1]);
});

test('a win in a page left mid-round keeps what another page won meanwhile', () => {
  const b = browser({ v: 6, unlocked: 12, stars: stars(11), coins: 0 }), old = b.open(), other = b.open();
  old.g.startLevel(0, {});
  other.g.startLevel(11, {});
  win(other);
  win(old);
  assert.deepEqual([b.stored().unlocked, b.stored().wins], [13, 2]);
});

test('a page asleep during a write catches up when it wakes', () => {
  const b = browser({ v: 6, unlocked: 12, stars: stars(11) }), p = b.open();
  p.g.localStorage.setItem(KEY, JSON.stringify({ ...b.stored(), unlocked: 20 }));   // no event reaches p
  p.emit('pageshow');
  assert.equal(p.$('bPlay').textContent, 'Play - Level 20');
});

test('closing a page saves what it counted since its last save', () => {
  const b = browser(), p = b.open();
  p.g.save.pops = 7;
  p.close();
  assert.equal(b.stored().pops, 7);
});

test('Reset progress starts again from level 1, in every open page', () => {
  const b = browser({ v: 6, unlocked: 12, stars: stars(11), coins: 999 }), p = b.open(), other = b.open();
  p.g.openSettings();
  p.button('mBody', 'Reset progress').onclick();
  p.button('mBody', 'Tap again').onclick();
  assert.equal(p.reloaded.$('bPlay').textContent, 'Play - Level 1');
  assert.equal(other.$('bPlay').textContent, 'Play - Level 1');
  other.close();
  assert.deepEqual([b.stored().unlocked, b.stored().stars.length], [1, 0]);
});

test('lives bought in the dialog are paid for once and close it, on any page', () => {
  for (const page of ['shop', 'map']) {
    for (const [title, cost] of [['Refill', 100], ['30 min', 200], ['2 hours', 500]]) {
      const p = browser({ v: 6, unlocked: 1, stars: [], coins: cost + 50, hearts: 2 }).open();
      p.g.setPage(page);
      p.g.openHearts();
      const buy = p.$('mBody').all((e) => e.className === 'row' && e.textContent.includes(title))[0].lastChild;
      buy.onclick();
      buy.onclick();
      assert.equal(p.g.save.coins, 50, title);
      assert.equal(p.$('modal').hidden, true, title);
    }
  }
  // enough coins for two: lives that are already full are not sold again
  const p = browser({ v: 6, unlocked: 1, stars: [], coins: 250, hearts: 2 }).open();
  p.g.openHearts();
  const refill = p.$('mBody').all((e) => e.className === 'row')[0].lastChild;
  refill.onclick();
  refill.onclick();
  assert.equal(p.g.save.coins, 150);
});

test('every level already reached can be opened from the map', () => {
  const p = browser({ v: 6, unlocked: 50, stars: stars(49) }).open(), map = p.$('map');
  const first = () => map.all((e) => e.className.startsWith('lvl'))[0];
  for (let i = 0; i < 10 && p.button('map', 'Earlier levels'); i++) p.button('map', 'Earlier levels').onclick();
  assert.equal(first().all((e) => e.tag === 'strong')[0].textContent, '1');
  assert.equal(p.button('map', 'Earlier levels'), undefined);
  first().onclick();
  assert.match(p.$('mBody').textContent, /^Level 1Warm-up/);
});

test('a Daily Challenge won after midnight counts for the day it was started', () => {
  const p = browser().open();
  p.now = Date.parse('2026-12-25T23:59:30');
  p.g.startLevel(p.g.DAILY, {});
  p.now += 60000;
  win(p);
  assert.equal(p.g.result.first, true);
  assert.equal(p.g.save.dailyDay, '2026-12-25');
  assert.equal(p.g.dailyDone(), false);
  // and replaying a day already won pays only the small prize, whenever it ends
  p.g.startLevel(p.g.DAILY, {});
  win(p);
  p.g.startLevel(p.g.DAILY, {});
  p.now += 86400000;
  win(p);
  assert.equal(p.g.result.first, false);
});

test('no dealt level has so few jellies that the quick finish plays all of it', () => {
  const list = browser().open().g.LEVELS, seats = 7;   // five, Wider Loop and Extra Seat
  for (let n = list.length; n < 6000; n = n === 145 ? 5000 : n + 1) {
    const pic = Deal.variant(n, list);
    assert.ok(Deal.jelliesFor(pic.art, pic.chunk).length > seats, 'level ' + n);
  }
  const daily = Deal.get(5000 + Date.UTC(2027, 1, 7) / 86400000 % 1000, list);
  assert.ok(daily.hand.join(' ').split(' ').length > seats);
});

test('a wheel prize is saved at the tap but not shown until the wheel stops', () => {
  const b = browser({ v: 6, unlocked: 1, stars: [], coins: 100, spinDay: '2026-12-25' }), p = b.open();
  vm.runInContext('Math.random = function () { return 0.4; };', p.g);   // 60 coins
  p.g.openWheel();
  p.button('mBody', 'Spin for 80').onclick();
  p.g.updateTop();
  assert.equal(p.$('coins').textContent, '20');
  assert.deepEqual([b.stored().coins, b.stored().spins], [80, 1]);
  p.tick(3400);
  assert.equal(p.$('coins').textContent, '80');
  assert.deepEqual([b.stored().coins, b.stored().spins], [80, 1]);
});

test('a wheel that stops after its dialog is gone leaves the next dialog alone', () => {
  const p = browser().open();
  p.g.openWheel();
  p.button('mBody', 'Spin').onclick();
  p.g.closeModal();
  p.g.openGift();
  p.tick(3400);
  assert.match(p.$('mBody').textContent, /^Daily Gift/);
});

test('a slow shot does not put back a cube that has since popped', () => {
  const p = browser().open(), g = p.g;
  g.startLevel(0, {});
  const cell = g.game.grid.findIndex(Boolean), shot = { x0: 0, y0: 0, x1: 0, y1: 0, t: 0, key: 'R', cell };
  g.game.grid[cell] = '';
  g.fx.shots = [{ ...shot, dur: 0.4, to: 'R' }, { ...shot, dur: 0.1, to: '' }];
  for (let i = 0; i < 10; i++) g.stepFx(g.game, 0.05);
  assert.equal(g.fx.shots.length, 0);
  assert.equal(g.fx.vis[cell], '');
});
