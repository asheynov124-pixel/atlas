// Saltwater: the rules and the money. No drawing in here, so it can be tested and simulated on its own.
const Core = (() => {
  const biz = (id, name, cost, coef, time, rev, crew, who) => ({ id, name, cost, coef, time, rev, crew, who });
  const WORLDS = [
    { id: 'shore', name: 'The Shore', div: 2e13, open: 0, biz: [
      biz('pops', 'Ice Pops', 4, 1.07, .6, 1, 1e3, 'Pip Marlow'), biz('cards', 'Postcards', 60, 1.15, 3, 60, 15e3, 'Odette Quill'),
      biz('bikes', 'Bike Hire', 720, 1.14, 6, 540, 1e5, 'Rusty Oyelaran'), biz('tacos', 'Fish Tacos', 8640, 1.13, 12, 4320, 5e5, 'Mama Sol'),
      biz('bumper', 'Bumper Boats', 103680, 1.12, 24, 51840, 12e5, 'Buster Finch'), biz('surf', 'Surf School', 1244160, 1.11, 96, 622080, 1e7, 'Kai Tamm'),
      biz('arcade', 'Pier Arcade', 14929920, 1.1, 384, 7464960, 111e6, 'Dot Vega'), biz('hotel', 'Grand Hotel', 179159040, 1.09, 1536, 89579520, 555e6, 'Sir Percival Ng'),
      biz('ferry', 'Ferry Line', 2149908480, 1.08, 6144, 1074954240, 1e10, 'Captain Bo'), biz('power', 'Tidal Power', 25798901760, 1.07, 36864, 29668737024, 1e11, 'Dr. Ada Swell')] },
    { id: 'deep', name: 'The Deep', div: 1e13, open: 1e24, mid: 1e18, biz: [
      biz('bubble', 'Bubble Bar', 5, 1.05, 2, 1, 4e3, 'Fizz'), biz('kelp', 'Kelp Farm', 90, 1.17, 7, 95, 6e4, 'Old Frond'),
      biz('sub', 'Sub Taxi', 1400, 1.15, 28, 1650, 7e5, 'Periscope Pat'), biz('clam', 'Clam Post', 21e3, 1.14, 45, 26e3, 4e6, 'Shelly Stamp'),
      biz('eel', 'Eel Electric', 33e4, 1.13, 90, 4e5, 3e7, 'Watt Eelman'), biz('reef', 'Reef Resort', 5.2e6, 1.12, 240, 7e6, 2e8, 'Coralie Bloom'),
      biz('whale', 'Whale Choir', 8.4e7, 1.11, 720, 1.2e8, 1.5e9, 'Maestro Hum'), biz('wreck', 'Wreck Museum', 1.35e9, 1.1, 2400, 2.1e9, 2e10, 'Ghost Gordon'),
      biz('pearl', 'Pearl Bank', 2.2e10, 1.09, 9000, 3.8e10, 3e11, 'Nacre Jones'), biz('vent', 'Vent Forge', 3.6e11, 1.08, 43200, 8e11, 4e12, 'Ember Trench')] },
    { id: 'sky', name: 'The Sky', div: 1e12, open: 1e38, mid: 1e24, was: 1e18, biz: [
      biz('kite', 'Kite Stand', 10, 1.04, 1, 1, 8e3, 'Gale'), biz('wash', 'Cloud Wash', 250, 1.18, 8, 280, 2e5, 'Nimbus Lee'),
      biz('gull', 'Gull Courier', 6e3, 1.16, 32, 8e3, 4e6, 'Beaky'), biz('balloon', 'Balloon Tours', 15e4, 1.15, 120, 24e4, 6e7, 'Mrs. Montgolf'),
      biz('rain', 'Rain Bottling', 4e6, 1.13, 600, 7.5e6, 9e8, 'Drew Drizzle'), biz('bolt', 'Lightning Co.', 1e8, 1.12, 2700, 2.2e8, 1.4e10, 'Volta Reyes'),
      biz('ship', 'Airship Line', 2.6e9, 1.1, 10800, 7e9, 2.5e11, 'Commodore Puff'), biz('star', 'Star Harbour', 7e10, 1.08, 57600, 2.4e11, 5e12, 'Luna Okafor')] },
    { id: 'fire', name: 'The Volcano', div: 1e13, open: 1e54, mid: 1e33, was: 1e24, biz: [
      biz('coco', 'Coconut Stand', 8, 1.06, 1.5, 2, 6e3, 'Palmer Reed'), biz('zip', 'Zipline', 160, 1.16, 5, 150, 1e5, 'Zip Nakano'),
      biz('spring', 'Hot Springs', 3e3, 1.15, 20, 3200, 1.2e6, 'Basil Steam'), biz('grill', 'Lava Grill', 5.5e4, 1.14, 60, 7e4, 1e7, 'Chef Cinder'),
      biz('pots', 'Ash Pottery', 1e6, 1.13, 150, 1.3e6, 1e8, 'Clay Moreau'), biz('cable', 'Cable Car', 1.8e7, 1.12, 480, 2.6e7, 1e9, 'Winch Abara'),
      biz('gems', 'Gem Mine', 3.3e8, 1.11, 1500, 5.5e8, 1.2e10, 'Ruby Pickett'), biz('glass', 'Glassworks', 6e9, 1.1, 5400, 1.2e10, 2e11, 'Vitro Blaze'),
      biz('dragon', 'Dragon Rides', 1.1e11, 1.09, 18e3, 2.6e11, 2.5e12, 'Dame Scorch'), biz('heart', 'Mountain Heart', 2e12, 1.08, 57600, 7e12, 4e13, 'Old Rumble')] },
  ];
  /** Slots 0 to 3 are the lasting worlds. The slot after them is for the festival. */
  const FEST = WORLDS.length, FIRE = 3;
  // The Volcano builds pressure by the clock. Let it go and everything there earns more for a minute.
  const HEAT = 600e3, HOT = 60e3, HOTX = 5;
  // Festivals: a small extra world that comes round every week, noon Thursday to noon Monday in New York (winter time), then packs up.
  const WEEK = 6048e5, FEST_AT = 17 * 36e5, FEST_FOR = 4 * 864e5, fest = (id, name, rows) => ({ id, name, fest: true, div: 1e10, open: Infinity, biz: rows.map(([a, b, who], i) => biz(a, b, [5, 90, 2200, 6e4, 2e6][i], [1.07, 1.13, 1.12, 1.11, 1.1][i], [1, 5, 20, 90, 420][i], [1, 60, 1300, 36e3, 14e5][i], [400, 9e3, 2e5, 5e6, 15e7][i], who)) });
  const FESTS = [
    fest('lantern', 'Lantern Night', [['lamp', 'Paper Lanterns', 'Wick'], ['noodle', 'Noodle Cart', 'Auntie Slurp'], ['drum', 'Drum Stage', 'Boom Bakari'], ['barge', 'Firework Barge', 'Sparks Delgado'], ['parade', 'Moon Parade', 'Grand Marshal Glow']]),
    fest('regatta', 'The Regatta', [['knot', 'Knot Stall', 'Loopy Lou'], ['sail', 'Sail Loft', 'Stitch'], ['row', 'Rowing Crew', 'Cox Baptiste'], ['yacht', 'Racing Yachts', 'Skipper Vane'], ['light', 'Lighthouse', 'Old Beam']]),
    fest('castle', 'Sandcastle Fair', [['bucket', 'Bucket Stand', 'Spade'], ['flag', 'Flag Maker', 'Penny Pennant'], ['digger', 'Beach Digger', 'Scoop Larsen'], ['train', 'Sand Railway', 'Conductor Grit'], ['palace', 'Sand Palace', 'Queen Dune']])];
  const PRIZES = [[1e4, 3], [1e6, 5], [1e9, 8], [1e12, 12], [1e16, 18], [1e21, 25], [1e26, 35], [1e31, 50]];
  // Festivals up to week 2973 (the last ended 28 December 2026) keep the rules they opened with. Safe to delete, with `loose` everywhere, once that is history.
  const LOOSE = FESTS.map(f => ({ ...f, loose: true, div: 1e8 })), LOOSE_PRIZES = [[1e4, 3], [1e7, 5], [1e10, 8], [1e13, 12], [1e16, 18], [1e19, 25], [1e22, 35], [1e26, 50]];
  const themeOf = k => (k <= 2973 ? LOOSE : FESTS)[((k % 3) + 3) % 3], prizeList = () => WORLDS[FEST] && WORLDS[FEST].loose ? LOOSE_PRIZES : PRIZES;
  /** Which festival week it is, and when it opens and closes. */
  const festAt = t => { const k = Math.floor((t - FEST_AT) / WEEK), a = k * WEEK + FEST_AT; return { k, theme: themeOf(k), from: a, to: a + FEST_FOR, on: t < a + FEST_FOR, next: a + WEEK } };

  // Milestones. One business: faster, then richer. Every business together: faster still.
  const FAST = [25, 50, 100, 200, 300, 400], RICH = [[500, 4], [600, 4], [700, 4], [800, 4], [900, 4], [1000, 5]]; for (let n = 1250; n <= 6000; n += 250) RICH.push([n, 3]);
  const ALL = [25, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1250, 1500, 2000];
  const STEPS = [...FAST.map(n => ({ n, k: 'speed', x: 2 })), ...RICH.map(([n, x]) => ({ n, k: 'profit', x }))];
  const nextStep = own => STEPS.find(s => s.n > own) || null;
  const nextAll = min => ALL.find(n => n > min) || null;

  // Upgrades are laid out once per world: a run through every business, then one for all of them, again and again.
  const TIER = [0, 2.5e6, 5e7, 5e9, 5e11, 5e13, 5e14, 5e15, 5e16, 5e17], T1 = [25e4, 5e5, 1e6, 5e6, 1e7, 25e6, 15e7, 1e9, 1e10, 8e10], WORDS = ['Better', 'Brighter', 'Famous', 'Golden', 'Royal', 'Legendary', 'Impossible', 'Mythic', 'Cosmic', 'Eternal'];
  for (const w of [...WORLDS, ...FESTS, ...LOOSE]) {
    const n = w.biz.length, U = w.ups = [], add = (kind, t, x, cost, name) => U.push({ id: U.length, kind, t, x, cost, name });
    const top = w.biz[n - 1].cost; let base = 0;
    for (let k = 0; k < 10; k++) {
      for (let i = 0; i < n; i++) add('cash', i, 3, k === 0 ? (w.id === 'shore' ? T1[i] : w.biz[i].cost * 6e4 * Math.pow(10 / 6e4, i / (n - 1))) : base * [20, 50, 100, 500, 1e3, 2e3, 5e3, 7e3, 1e4, 2e4][i], WORDS[k] + ' ' + w.biz[i].name);
      base = k === 0 ? top * (w.loose ? 40 : 8) : base * (w.loose ? 5 * 10 ** (4 + k) : TIER[k]); add('cash', -1, 3, base, WORDS[k] + ' ' + w.name.replace('The ', '')); if (k < 4) add('cash', -2, w.fest && !w.loose ? .005 : [.01, .01, .02, .02][k], base * 4, 'Louder word of mouth');
    }
    [[1e4, 3], [1e6, 3], [1e9, 3], [1e13, 5], [1e18, 5], [1e24, 7], [1e31, 7], [1e39, 9]].forEach(([c, x], i) => add('inv', -1, x, c, ['Investors’ lunch', 'Investors’ yacht', 'Investors’ island', 'Investors’ parade', 'Investors’ palace', 'Investors’ statue', 'Investors’ moon', 'Investors’ everything'][i]));
    [[2.5e4, 10], [25e4, 10], [5e6, 50], [5e8, 50]].forEach(([c, x], i) => w.biz.forEach((b, j) => { if (j % 2 === i % 2) add('gift', j, x, c * (1 + j), x + ' free ' + b.name) }));
  }
  const OUTFITS = [{ id: 'visor', name: 'Lucky visor', text: 'All profits ×2', cost: 25, profit: 2 }, { id: 'blazer', name: 'Yacht blazer', text: 'All profits ×3', cost: 75, profit: 3 }, { id: 'sandals', name: 'Quick sandals', text: 'Everything runs twice as fast', cost: 100, speed: 2 }];
  const WARPS = [{ h: 4, cost: 5 }, { h: 24, cost: 15 }, { h: 168, cost: 60 }], GIFT = { gold: 5, every: 20 * 36e5 }, SKIP = { h: 1, every: 4 * 36e5 };

  // ---------- what makes each world its own game
  // The Shore: taps, on anything, draw a crowd; a full crowd is a party. The Deep: steer the current to one business.
  // The Sky: spin for a lucky wind. The Volcano: wait longer, erupt bigger.
  const CROWD = { tap: 2.5, leak: 1.5, x: 4, ms: 45e3 }, FLOW = { x: 5, wait: 120e3 }, WIND = { wait: 300e3, ms: 90e3, odds: [[.5, 2], [.8, 4], [.95, 8], [1, 20]] }, BLAST = [5, 8, 12];
  // Things that drift past: catch one for a surprise.
  const FINDS = [[.34, 'rush'], [.62, 'speed'], [.9, 'cash'], [1, 'pearls']], RUSH = { x: 5, ms: 30e3 }, TAIL = { s: 2, ms: 60e3 };
  // From 100 owned, a business can take up a style.
  const STYLE_AT = 100, STYLES = [{ id: 'express', name: 'Express', text: 'Runs three times as fast', s: 3, x: 1 }, { id: 'deluxe', name: 'Deluxe', text: 'Four times slower, pays 14×', s: .25, x: 14 }, { id: 'lucky', name: 'Lucky', text: 'One sale in ten pays 30×', s: 1, x: 1, luck: 30 }];
  // Landmarks: dear, but they stay when you sell up.
  const MARKS = [{ id: 'head', f: 1e4, text: 'Start with 25 of your first three businesses after selling up' }, { id: 'quick', f: 1e10, text: 'Everything here runs twice as fast' }, { id: 'loyal', f: 1e17, text: 'Your first five crew stay when you sell up' }, { id: 'cheap', f: 1e25, text: 'Everything here costs a quarter less' }, { id: 'twist', f: 1e35, text: '' }, { id: 'grand', f: 1e48, text: 'The whole crew stays, and everything here earns ×10' }];
  const MARK_NAMES = [['Old Boardwalk', 'Beach Tram', 'Crew Cottages', 'Harbour Market', 'The Bandstand', 'The Great Lighthouse'], ['Coral Arch', 'Current Tunnels', 'Crew Grotto', 'Barter Reef', 'The Tide Bell', 'The Sunken Crown'], ['Cloud Steps', 'The Jet Stream', 'Crew Roost', 'Trade Wind Exchange', 'The Weather Vane', 'The Moon Gate'], ['Ash Path', 'Magma Pipes', 'Crew Lodge', 'Obsidian Bazaar', 'The Pressure Dome', 'The Phoenix Nest']];
  const TWIST = ['Beach parties pay ×8 instead of ×4', 'The current pays ×10 instead of ×5', 'Every wind blows twice as strong', 'Eruptions are twice as big'];
  const markCost = (wi, k) => { const b = WORLDS[wi].biz; return b[b.length - 1].cost * MARKS[k].f };
  // A voyage starts all four worlds again and brings home shells. Shells buy charts, which are for good.
  const CHARTS = [{ id: 'wind', name: 'Fair winds', text: 'Everything everywhere earns twice as much', max: 20, a: 1, b: 1 }, { id: 'hands', name: 'Quick hands', text: 'Everything everywhere runs 1.5× as fast', max: 5, a: 2, b: 2 }, { id: 'friends', name: 'Old friends', text: 'Two more crew are waiting in every world, even after selling up', max: 5, a: 2, b: 1 }, { id: 'purse', name: 'Shortcuts', text: 'New worlds cost 1,000 times less to open', max: 4, a: 3, b: 2 }, { id: 'charm', name: 'Good company', text: 'Every investor adds 1% more', max: 5, a: 3, b: 2 }, { id: 'lure', name: 'Lucky net', text: 'Bottles drift by more often', max: 4, a: 1, b: 1 }, { id: 'gift', name: 'Deeper pockets', text: 'Three more daily pearls', max: 5, a: 1, b: 1 }];
  const chart = (S, id) => S.charts && S.charts[id] || 0, chartCost = (S, id) => { const c = CHARTS.find(c => c.id === id); return c.a + c.b * chart(S, id) };
  // Orders: three small jobs at a time. They take turns paying pearls and money.
  const JOBS = [['tap', 40, 'Tap 40 times'], ['buy', 60, 'Buy 60 of anything'], ['catch', 1, 'Catch a bottle'], ['step', 2, 'Reach 2 milestones'], ['up', 3, 'Buy 3 upgrades'], ['twist', 1, 'Use your world’s special bar'], ['tap', 100, 'Tap 100 times'], ['buy', 250, 'Buy 250 of anything'], ['step', 5, 'Reach 5 milestones'], ['catch', 2, 'Catch 2 bottles']], JOB_WAIT = 480e3, JOB_MIN = 15;

  const newWorld = w => ({ marks: {}, style: {}, open: w.open === 0, cash: 0, life: 0, run: 0, inv: 0, got: 0, resets: 0, own: w.biz.map((_, i) => w.open === 0 && i === 0 ? 1 : 0), p: w.biz.map(() => -1), crew: w.biz.map(() => false), up: {} });
  const fresh = now => ({ v: 2, cur: 0, buy: '1', gold: 0, mult: 0, wear: '', have: {}, ach: {}, boost: 0, now, born: now, taps: 0, spent: 0, mute: false, fest: -1, prize: 0, keeps: 0, heat: now, hot: 0, tales: {}, fare: 3, fx: [], crowd: 0, flow: -1, flowAt: 0, windAt: 0, hotx: HOTX, cnt: {}, jobs: [], jobN: 0, shells: 0, charts: {}, trips: 0, worlds: WORLDS.slice(0, FEST).map(newWorld) });

  /** What a world costs to open. Games begun before the prices went up keep the old ones. */
  const price = (S, wi) => (S.fare === 1 && WORLDS[wi].was || S.fare < 3 && WORLDS[wi].mid || WORLDS[wi].open) / 1e3 ** chart(S, 'purse');
  const has = (S, wi, id) => wi < FEST && !!(S.worlds[wi].marks || {})[id];
  const minOwn = s => Math.min(...s.own);
  /** Everything about one business right now. */
  function stats(S, wi, still) { // still: leave out bursts that are only passing
    const w = WORLDS[wi], s = S.worlds[wi], X = w.biz.map(() => 1); let all = 1, eff = .02 + .01 * chart(S, 'charm');
    for (const u of w.ups) if (s.up[u.id]) { if (u.t === -1) all *= u.x; else if (u.t === -2) eff += u.x; else if (u.kind === 'cash') X[u.t] *= u.x }
    const m = minOwn(s); let fast = 1; for (const n of ALL) if (m >= n) fast *= 2;
    const level = w.fest && !w.loose, o = !level && OUTFITS.find(o => o.id === S.wear) || {}; /* at a festival everyone starts level: no pearl boosts, outfits, keepsakes, charts or bursts */ if (o.speed) fast *= o.speed;
    if (!level) { all *= 2 ** chart(S, 'wind'); fast *= 1.5 ** chart(S, 'hands') } if (has(S, wi, 'quick')) fast *= 2; if (has(S, wi, 'grand')) all *= 10;
    if (!still && !level) for (const f of S.fx) if (f.to > S.now && (f.wi < 0 || f.wi === wi)) { all *= f.x || 1; fast *= f.s || 1 } if (wi === 1 && S.flow >= 0) X[S.flow] *= flowX(S);
    const glob = all * (1 + s.inv * eff) * (level ? 1 : (1 + S.mult) * (1 + .1 * (S.keeps || 0))) * (o.profit || 1) * (S.boost > S.now ? 2 : 1) * (wi === FIRE && S.hot > S.now && !still ? S.hotx || HOTX : 1);
    return { eff, glob, list: w.biz.map((b, i) => { let sp = fast, x = X[i]; const own = s.own[i]; for (const q of STEPS) { if (own < q.n) break; if (q.k === 'speed') sp *= q.x; else x *= q.x } const st = own >= STYLE_AT && !w.fest && STYLES.find(q => q.id === (s.style || {})[i]); if (st) { sp *= st.s; x *= st.x } const luck = st && st.luck || 0, time = b.time / sp, rev = Math.min(1e300, own * b.rev * x * glob); return { time, rev, luck, rate: rev * (luck ? .9 + luck / 10 : 1) / time } }) };
  }
  const perSec = (S, wi) => stats(S, wi).list.reduce((a, q, i) => a + (S.worlds[wi].crew[i] ? q.rate : 0), 0);
  const costOf = (b, own, n) => b.cost * Math.pow(b.coef, own) * (Math.pow(b.coef, n) - 1) / (b.coef - 1);
  const maxBuy = (b, own, cash) => Math.max(0, Math.floor(Math.log(cash * (b.coef - 1) / (b.cost * Math.pow(b.coef, own)) + 1) / Math.log(b.coef) + 1e-9));
  /** How many the buy button would buy, and the price. */
  function quote(S, wi, i) {
    const b0 = WORLDS[wi].biz[i], b = has(S, wi, 'cheap') ? { ...b0, cost: b0.cost * .75 } : b0, s = S.worlds[wi], own = s.own[i]; let n = +S.buy || 1;
    if (own === 0 && S.buy !== 'max') n = 1; else if (S.buy === 'next') { const q = nextStep(own); n = q ? q.n - own : 1 } else if (S.buy === 'max') n = Math.max(1, maxBuy(b, own, s.cash));
    const cost = costOf(b, own, n); return { n, cost, can: s.cash >= cost && cost < 1e300 };
  }
  const count = (S, k, n) => { S.cnt[k] = (S.cnt[k] || 0) + n };
  function earn(s, v) { s.cash = Math.min(1e300, s.cash + v); s.life = Math.min(1e300, s.life + v); s.run = Math.min(1e300, s.run + v) }
  function buy(S, wi, i) { const q = quote(S, wi, i), s = S.worlds[wi]; if (!q.can) return null; const a = s.own[i], m0 = minOwn(s); s.cash -= q.cost; s.own[i] += q.n; if (s.crew[i] && s.p[i] < 0) s.p[i] = 0; const steps = STEPS.filter(x => x.n > a && x.n <= s.own[i]); count(S, 'buy', q.n); count(S, 'step', steps.length); return { n: q.n, steps, all: ALL.filter(n => n > m0 && n <= minOwn(s)) } }
  function start(S, wi, i) { const s = S.worlds[wi]; if (!s.own[i] || s.p[i] >= 0 || s.crew[i]) return false; s.p[i] = 0; S.taps++; return true }
  function hire(S, wi, i) { const s = S.worlds[wi], c = WORLDS[wi].biz[i].crew; if (s.crew[i] || !s.own[i] || s.cash < c) return false; s.cash -= c; s.crew[i] = true; if (s.p[i] < 0) s.p[i] = 0; return true }
  function upgrade(S, wi, id) { const s = S.worlds[wi], u = WORLDS[wi].ups[id]; if (!u || s.up[id]) return false; if (u.kind === 'cash') { if (s.cash < u.cost) return false; s.cash -= u.cost } else { if (s.inv < u.cost) return false; s.inv -= u.cost } s.up[id] = 1; if (u.kind === 'gift') { s.own[u.t] += u.x; if (s.crew[u.t] && s.p[u.t] < 0) s.p[u.t] = 0 } count(S, 'up', 1); return true }
  const total = (wi, life) => Math.floor(150 * Math.sqrt(life / WORLDS[wi].div));
  const waiting = (S, wi) => Math.max(0, total(wi, S.worlds[wi].life) - S.worlds[wi].got);
  /** Sell up: keep the investors, start the world again. */
  function reset(S, wi) { const n = waiting(S, wi), s = S.worlds[wi]; if (n < 1) return 0; const f = newWorld(WORLDS[wi]); Object.assign(s, f, { open: true, life: s.life, got: s.got + n, inv: s.inv + n, resets: s.resets + 1, marks: s.marks, style: s.style }); settle(S, wi); return n }
  /** What is already in place when a world starts: one business, and whoever and whatever stayed. */
  function settle(S, wi) { const s = S.worlds[wi], stay = Math.max(has(S, wi, 'grand') ? 99 : has(S, wi, 'loyal') ? 5 : 0, 2 * chart(S, 'friends')); s.own[0] = 1; if (has(S, wi, 'head')) for (let i = 0; i < 3; i++) s.own[i] = 25; s.crew = s.crew.map((c, i) => c || i < stay); s.p = s.p.map((p, i) => p < 0 && s.crew[i] && s.own[i] ? 0 : p) }
  function openWorld(S, wi) { const w = WORLDS[wi], a = S.worlds[wi - 1], s = S.worlds[wi]; if (w.fest || s.open || !a || !a.open || a.cash < price(S, wi)) return false; a.cash -= price(S, wi); s.open = true; settle(S, wi); if (wi === FIRE) S.heat = S.now; return true }
  /** 0 to 1: how full the mountain is. */
  const heat = S => Math.min(1, Math.max(0, (S.now - S.heat) / HEAT));
  function erupt(S) { if (!S.worlds[FIRE].open || heat(S) < 1) return false; S.hotx = BLAST[stage(S) - 1] * (has(S, FIRE, 'twist') ? 2 : 1); S.hot = S.now + HOT; S.heat = S.hot; count(S, 'twist', 1); return true }
  /** How many times over the mountain has filled: 1, 2 or 3. Waiting pays. */
  const stage = S => Math.min(BLAST.length, Math.max(0, Math.floor((S.now - S.heat) / HEAT)));
  /** One tap, on anything. On the Shore it draws a crowd; a full crowd starts a party. */
  function tap(S) { count(S, 'tap', 1); if (S.cur !== 0 || fxOf(S, 'party')) return false; S.crowd = Math.min(100, S.crowd + CROWD.tap); if (S.crowd < 100) return false; S.crowd = 0; addFx(S, { k: 'party', wi: 0, x: CROWD.x * (has(S, 0, 'twist') ? 2 : 1), to: S.now + CROWD.ms }); count(S, 'twist', 1); return true }
  const fxOf = (S, k) => S.fx.find(f => f.k === k && f.to > S.now), addFx = (S, f) => { S.fx = S.fx.filter(q => q.k !== f.k && q.to > S.now); S.fx.push(f) };
  const flowX = S => FLOW.x * (has(S, 1, 'twist') ? 2 : 1);
  /** Turn the current towards one business in the Deep. */
  function steer(S, i) { if (!S.worlds[1].open || !S.worlds[1].own[i] || S.flow === i || S.now < S.flowAt) return false; S.flow = i; S.flowAt = S.now + FLOW.wait; count(S, 'twist', 1); return true }
  /** Spin the vane in the Sky. Returns how strong the wind is. */
  function spin(S, roll = Math.random()) { if (!S.worlds[2].open || S.now < S.windAt) return 0; const x = WIND.odds.find(o => roll < o[0] || o[0] === 1)[1] * (has(S, 2, 'twist') ? 2 : 1); addFx(S, { k: 'wind', wi: 2, x, to: S.now + WIND.ms }); S.windAt = S.now + WIND.wait; count(S, 'twist', 1); return x }
  /** Something drifting past was caught. */
  function snatch(S, roll = Math.random()) { const k = FINDS.find(f => roll < f[0] || f[0] === 1)[1], v = calm(S) * 300; count(S, 'catch', 1); if (k === 'rush' || k === 'cash' && !(v > 0)) { addFx(S, { k: 'rush', wi: -1, x: RUSH.x, to: S.now + RUSH.ms }); return { k: 'rush' } } if (k === 'speed') { addFx(S, { k, wi: -1, s: TAIL.s, to: S.now + TAIL.ms }); return { k } } if (k === 'cash') { earn(S.worlds[S.cur], v); return { k, v } } S.gold += 2; return { k, v: 2 } }
  const setStyle = (S, wi, i, id) => { const s = S.worlds[wi]; if (s.own[i] < STYLE_AT || WORLDS[wi].fest) return false; s.style[i] = s.style[i] === id ? '' : id; return true };
  function build(S, wi, k) { const s = S.worlds[wi], m = MARKS[k], c = markCost(wi, k); if (wi >= FEST || s.marks[m.id] || k && !s.marks[MARKS[k - 1].id] || s.cash < c) return false; s.cash -= c; s.marks[m.id] = 1; if (m.id === 'loyal' || m.id === 'grand') s.p = s.p.map((p, i) => { if (m.id === 'grand' || i < 5) s.crew[i] = true; return p < 0 && s.crew[i] && s.own[i] ? 0 : p }); return true }
  /** Shells a voyage would bring home now. Each world gives more the further it got. */
  const shells = S => S.worlds[FIRE].open ? Math.floor(S.worlds.slice(0, FEST).reduce((t, s) => t + Math.max(0, Math.log10(s.life + 1) - 25) ** 1.5 / 25, 0)) : 0;
  function sail(S) { const n = shells(S); if (n < 1) return 0; S.shells += n; S.trips++; for (let i = 0; i < FEST; i++) S.worlds[i] = newWorld(WORLDS[i]); S.cur = 0; S.flow = -1; S.crowd = 0; S.fx = []; S.hot = 0; S.heat = S.now; settle(S, 0); return n }
  function learn(S, id) { const c = CHARTS.find(c => c.id === id), n = chartCost(S, id); if (!c || chart(S, id) >= c.max || S.shells < n) return false; S.shells -= n; S.charts[id] = chart(S, id) + 1; if (id === 'friends') S.worlds.slice(0, FEST).forEach((s, i) => { if (s.open) { const own = s.own.slice(); settle(S, i); s.own = own; s.p = s.p.map((p, j) => own[j] ? p : -1) } }); return true }
  /** The three orders on the board. A filled one leaves a gap for a few minutes. */
  function orders(S) { while (S.jobs.length < 3) S.jobs.push({ j: S.jobN, from: S.cnt[JOBS[S.jobN++ % JOBS.length][0]] || 0, at: 0 }); return S.jobs.map(o => { const [k, need, text] = JOBS[o.j % JOBS.length], have = Math.min(need, (S.cnt[k] || 0) - o.from); return { text, need, have, wait: Math.max(0, o.at - S.now), done: o.at <= S.now && have >= need, pearls: o.j % 2 ? 0 : 2 } }) }
  function fill(S, i) { const o = orders(S)[i]; if (!o || !o.done) return null; const v = o.pearls ? 0 : Math.max(50, calm(S) * 60 * JOB_MIN); if (v) earn(S.worlds[S.cur], v); S.gold += o.pearls; const j = S.jobN++; S.jobs[i] = { j, from: S.cnt[JOBS[j % JOBS.length][0]] || 0, at: S.now + JOB_WAIT }; count(S, 'job', 1); return { v, pearls: o.pearls } }
  /** Let time pass in one world. Returns what was earned per business (null where nothing finished). */
  function run(S, wi, dt) {
    const s = S.worlds[wi]; if (!s.open || dt <= 0) return null; const q = stats(S, wi).list, out = [];
    for (let i = 0; i < q.length; i++) { out[i] = 0; if (!s.own[i] || s.p[i] < 0) continue; let p = s.p[i] + dt / q[i].time; if (p >= 1) { const n = s.crew[i] ? Math.floor(p) : 1, L = q[i].luck; let m = n; if (L) { if (n > 50) m = n * (.9 + L / 10); else for (let k = 0; k < n; k++) if (Math.random() < .1) m += L - 1 } out[i] = m * q[i].rev; earn(s, out[i]); p = s.crew[i] ? p - n : -1 } s.p[i] = p }
    return out;
  }
  /** Put up this week's festival, or take down one that is over. The first look at it needs a crew of three on the Shore. */
  function festival(S, t) {
    const f = festAt(t), s = S.worlds[FEST]; if (s && S.fest === f.k) { WORLDS[FEST] = f.theme; if (!f.on && s.open) s.open = false; return s.open }
    if (s && s.open) s.open = false; if (!f.on || S.worlds[0].crew.filter(Boolean).length + S.worlds[0].resets * 3 < 3) return false;
    WORLDS[FEST] = f.theme; S.fest = f.k; S.prize = 0; S.worlds[FEST] = newWorld(f.theme); S.worlds[FEST].open = true; S.worlds[FEST].own[0] = 1; return true;
  }
  /** Prizes for this festival. The last one is a keepsake: 10% more from everything, for good. */
  function prizes(S) { const s = S.worlds[FEST], P = prizeList(), out = []; while (s && S.prize < P.length && s.life >= P[S.prize][0]) { const g = P[S.prize][1]; S.gold += g; S.prize++; const last = S.prize === PRIZES.length; if (last) S.keeps++; out.push({ gold: g, last }) } return out }
  /** Advance the clock to `now` (ms). A boost that ran out while away is paid up to its last second. */
  function advance(S, now) {
    const before = S.worlds.map(s => s.life); let last = null, t = S.now; if (now <= t) { if (now < t - 6e4) { S.now = now; S.heat = Math.min(S.heat, now); S.hot = 0 } return { t: 0, got: before.map(() => 0), last } }
    const end = festAt(t).to, cuts = [S.boost, S.hot, end, now, ...S.fx.map(f => f.to)].filter(c => c > t && c <= now).sort((a, b) => a - b); const t0 = t; for (const c of cuts) { const d = (c - S.now) / 1e3; for (let i = 0; i < S.worlds.length; i++) { const r = run(S, i, d); if (i === S.cur) last = r } S.now = c; festival(S, c) }
    S.crowd = Math.max(0, S.crowd - CROWD.leak * (now - t0) / 1e3); if (S.fx.some(f => f.to <= now)) S.fx = S.fx.filter(f => f.to > now);
    return { t: (now - t0) / 1e3, got: before.map((v, i) => Math.max(0, S.worlds[i].life - v)), last };
  }
  function boost(S) { const left = Math.max(0, S.boost - S.now); if (left > 20 * 36e5) return false; S.boost = Math.max(S.boost, S.now) + 8 * 36e5; return true }
  /** Pearls for coming back: free, about once a day. Returns how many, or 0 if not ready. */
  function gift(S) { if (S.now < (S.gift || 0)) return 0; S.gift = S.now + GIFT.every; const n = giftSize(S); S.gold += n; return n }
  const giftSize = S => GIFT.gold + 3 * chart(S, 'gift');
  /** A free hour of earnings for the world on screen, every few hours. */
  function freeSkip(S) { const v = calm(S) * SKIP.h * 3600; if (S.now < (S.skip || 0) || !(v > 0)) return 0; S.skip = S.now + SKIP.every; earn(S.worlds[S.cur], v); return v }
  function warp(S, k) { const w = WARPS[k]; if (S.gold < w.cost) return 0; S.gold -= w.cost; const s = S.worlds[S.cur], v = calm(S) * w.h * 3600; earn(s, v); return v || 1 }
  /** Earnings a second where you are, leaving out passing bursts: a skipped week is not a week of lava. */
  const calm = S => stats(S, S.cur, true).list.reduce((a, q, i) => a + (S.worlds[S.cur].crew[i] ? q.rate : 0), 0);
  const multCost = S => 20 * (S.mult + 1);
  function buyMult(S) { const c = multCost(S); if (S.gold < c) return false; S.gold -= c; S.mult++; return true }
  function wear(S, id) { const o = OUTFITS.find(o => o.id === id); if (!S.have[id]) { if (S.gold < o.cost) return false; S.gold -= o.cost; S.have[id] = 1 } S.wear = S.wear === id ? '' : id; return true }

  // Goals: each pays pearls once.
  const GOALS = []; const goal = (id, name, gold, get, need) => GOALS.push({ id, name, gold, get, need });
  WORLDS.forEach((w, wi) => {
    if (wi) goal('open' + wi, 'Open ' + w.name, 25, S => S.worlds[wi].open ? 1 : 0, 1);
    goal('crew' + wi, 'Hire someone on ' + w.name, 3, S => S.worlds[wi].crew.filter(Boolean).length, 1); goal('crewall' + wi, 'A full crew on ' + w.name, 15, S => S.worlds[wi].crew.filter(Boolean).length, w.biz.length);
    goal('biz' + wi, 'Open every business on ' + w.name, 10, S => S.worlds[wi].own.filter(Boolean).length, w.biz.length);
    [25, 100, 200, 300, 400, 500, 1000].forEach((n, i) => goal('all' + wi + '_' + n, n + ' of everything on ' + w.name, 5 + i * 3, S => minOwn(S.worlds[wi]), n));
    [1e6, 1e9, 1e12, 1e15, 1e21, 1e30, 1e45, 1e60, 1e100].forEach((n, i) => goal('life' + wi + '_' + i, 'Earn $' + ['1 million', '1 billion', '1 trillion', '1 quadrillion', '1 sextillion', '1 nonillion', '1 quattuordecillion', '1 novemdecillion', '1 googol'][i] + ' on ' + w.name, 2 + i * 2, S => S.worlds[wi].life, n));
    [1, 5, 20].forEach((n, i) => goal('reset' + wi + '_' + n, n === 1 ? 'Sell up once on ' + w.name : 'Sell up ' + n + ' times on ' + w.name, 5 + i * 10, S => S.worlds[wi].resets, n));
  });
  [[10, 'Catch 10 bottles', 5], [50, 'Catch 50 bottles', 12], [200, 'Catch 200 bottles', 30]].forEach(([n, name, g]) => goal('catch' + n, name, g, S => S.cnt.catch || 0, n));
  [[5, 'Fill 5 orders', 5], [25, 'Fill 25 orders', 15], [100, 'Fill 100 orders', 40]].forEach(([n, name, g]) => goal('job' + n, name, g, S => S.cnt.job || 0, n));
  WORLDS.slice(0, FEST).forEach((w, wi) => [1, 3, 6].forEach((n, i) => goal('mark' + wi + '_' + n, n === 1 ? 'Build a landmark on ' + w.name : n === 6 ? 'Build every landmark on ' + w.name : 'Build 3 landmarks on ' + w.name, 5 + i * 10, S => Object.keys(S.worlds[wi].marks).length, n)));
  [[1, 'Set sail once', 30], [3, 'Set sail 3 times', 50], [10, 'Set sail 10 times', 100]].forEach(([n, name, g]) => goal('trip' + n, name, g, S => S.trips, n));
  function claim(S) { const got = GOALS.filter(g => !S.ach[g.id] && g.get(S) >= g.need); for (const g of got) { S.ach[g.id] = 1; S.gold += g.gold } return got }
  /** Mend a loaded save: fill anything missing, refuse nonsense. */
  /** Is save a better to keep than save b? A restart or a loaded save beats what came before it; the same game goes by time; two different games go by earnings. */
  const worth = S => S.worlds.slice(0, FEST).reduce((t, w) => t + (w ? w.life : 0), 0);
  const better = (a, b) => (a.turn || 0) !== (b.turn || 0) ? (a.turn || 0) > (b.turn || 0) : a.born === b.born ? a.now > b.now : (a.trips || 0) !== (b.trips || 0) ? (a.trips || 0) > (b.trips || 0) : worth(a) > worth(b);
  function load(text, now) { const q = JSON.parse(text); if (!q || !(q.v === 1 || q.v === 2) || !Array.isArray(q.worlds)) throw Error('not a Saltwater save'); if (q.v === 1) { /* the festival used to sit where the Volcano is now */ q.v = 2; if (q.worlds.length > 3) q.worlds.splice(3, 0, null); if (q.cur === 3) q.cur = 4 } if (!(q.fare >= 2)) q.fare = 1; const S = Object.assign(fresh(now), q), list = WORLDS.slice(0, FEST); if (q.worlds[FEST] && q.fest >= 0) list.push(WORLDS[FEST] = themeOf(q.fest)); S.worlds = list.map((w, i) => { const f = newWorld(w), a = Object.assign({}, f, q.worlds[i]); for (const k of ['own', 'p', 'crew']) a[k] = f[k].map((d, j) => a[k] && a[k][j] !== undefined && a[k][j] !== null ? a[k][j] : d); for (const k of ['cash', 'life', 'run', 'inv', 'got', 'resets']) if (!Number.isFinite(a[k]) || a[k] < 0) a[k] = 0; return a }); if (!S.worlds[S.cur] || !S.worlds[S.cur].open) S.cur = 0; for (const k of ['now', 'heat']) if (!Number.isFinite(S[k])) S[k] = now; if (!Number.isFinite(S.hot)) S.hot = 0; for (const k of ['tales', 'cnt', 'charts']) if (!S[k] || typeof S[k] !== 'object') S[k] = {}; for (const k of ['fx', 'jobs']) if (!Array.isArray(S[k])) S[k] = []; for (const k of ['crowd', 'flowAt', 'windAt', 'jobN', 'shells', 'trips']) if (!Number.isFinite(S[k])) S[k] = 0; if (!(S.flow >= 0 && S.flow < WORLDS[1].biz.length)) S.flow = -1; for (const s of S.worlds) for (const k of ['marks', 'style']) if (!s[k] || typeof s[k] !== 'object') s[k] = {}; return S }

  const U = ['', 'un', 'duo', 'tre', 'quattuor', 'quin', 'sex', 'septen', 'octo', 'novem'], TENS = ['', 'dec', 'vigint', 'trigint', 'quadragint', 'quinquagint', 'sexagint', 'septuagint', 'octogint', 'nonagint'], LOW = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion'];
  const unit = e => { if (e < LOW.length) return LOW[e]; const n = e - 1; return U[n % 10] + TENS[Math.floor(n / 10)] + 'illion' };
  /** [digits, word]: 1,234 | 1.234 million */
  function num(v, d = 3) { if (!(v >= 0)) v = 0; if (v < 1e6) return [v < 100 && v % 1 ? v.toFixed(2) : Math.floor(v).toLocaleString('en-US'), '']; let e = Math.floor(Math.log10(v) / 3 + 1e-9), m = v / Math.pow(1000, e); if (m < 1) { e--; m *= 1000 } if (+m.toFixed(d) >= 1000) { m /= 1000; e++ } return [m.toFixed(d), unit(e)] }
  const say = (v, d) => { const [a, b] = num(v, d); return b ? a + ' ' + b : a };
  const clock = t => { t = Math.max(0, t); if (t < 10) return t.toFixed(1) + 's'; t = Math.ceil(t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60; return h ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m ? m + 'm ' + String(s).padStart(2, '0') + 's' : s + 's' };
  return { CROWD, FLOW, WIND, BLAST, RUSH, TAIL, STYLE_AT, STYLES, MARKS, MARK_NAMES, TWIST, CHARTS, JOB_MIN, markCost, chart, chartCost, has, stage, tap, fxOf, flowX, steer, spin, snatch, setStyle, build, shells, sail, learn, orders, fill, giftSize, GIFT, SKIP, gift, freeSkip, better, worth, WORLDS, FEST, FIRE, HOT, HEAT, HOTX, heat, erupt, calm, FESTS, PRIZES, prizeList, price, festAt, festival, prizes, STEPS, ALL, OUTFITS, WARPS, GOALS, fresh, load, stats, perSec, quote, costOf, maxBuy, buy, start, hire, upgrade, waiting, total, reset, openWorld, advance, boost, warp, multCost, buyMult, wear, claim, nextStep, nextAll, minOwn, num, say, clock };
})();
if (typeof module !== 'undefined') module.exports = Core;
