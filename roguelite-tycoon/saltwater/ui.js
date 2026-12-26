// Saltwater: the screens. Reads the state, draws it, passes taps on to Core.
{
  const $ = id => document.getElementById(id), C = Core, { WORLDS, say, num, clock } = C, MODES = ['1', '10', '100', 'next', 'max'], MODE = { next: 'Next step', max: 'Max' };
  const SKINS = [
    { bg: ['#FFE3C2', '#FFD2A1', '#FFC08A', '#FFAE86', '#FF9C82', '#A6E3D6', '#7FD0C6', '#55B8B3', '#17736F', '#115A5B'], pale: 8 },
    { bg: ['#C9EEE4', '#A6E3D6', '#7FD0C6', '#55B8B3', '#1B7278', '#17616A', '#13525D', '#10424E', '#0D3441', '#0A2733'], pale: 4 },
    { bg: ['#FFF1DC', '#FFE0C7', '#FFCDB8', '#FFB8A8', '#D3EDF2', '#AEDCE8', '#86C6DA', '#1C5E79'], pale: 7 }];
  const KEY = 'saltwater.'; let S, saveN = 0, tab = 'town', bands = [], shown = {}, down = false, canSave = true, wide = matchMedia('(min-width:900px)');
  const set = (el, k, html) => { if (shown[k] !== html) { shown[k] = html; el.innerHTML = html } }, cls = (el, c, on) => { if (el.classList.contains(c) !== !!on) el.classList.toggle(c, !!on) }, W = () => WORLDS[S.cur], w = () => S.worlds[S.cur];
  const stack = (v, d) => { const [a, b] = num(v, d); return `<b>$${a}</b>${b ? `<span>${b}</span>` : ''}` }, money = v => '$' + say(v, 2);

  // ---------- saving: two copies, the newest good one wins
  function save() { try { localStorage.setItem(KEY + (saveN++ % 2 ? 'a' : 'b'), JSON.stringify(S)); canSave = true } catch { if (canSave) toast('This browser is not letting the game save.'); canSave = false } }
  function read() { let best = null; for (const k of 'ab') try { const q = localStorage.getItem(KEY + k); if (q) { const s = C.load(q, Date.now()); if (!best || s.now > best.now) best = s } } catch { /* try the other copy */ } return best }

  // ---------- sound, made here
  let ac = null; const tone = (f, t = 0, d = .12, v = .1, type = 'triangle', to) => { if (!ac || S.mute || ac.state !== 'running') return; const o = ac.createOscillator(), g = ac.createGain(), a = ac.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, a); if (to) o.frequency.exponentialRampToValueAtTime(to, a + d); g.gain.setValueAtTime(v, a); g.gain.exponentialRampToValueAtTime(.0008, a + d); o.connect(g).connect(ac.destination); o.start(a); o.stop(a + d) };
  const snd = { tap: () => tone(320, 0, .09, .1, 'sine', 520), coin: () => { tone(988, 0, .07, .05); tone(1319, .06, .16, .05) }, buy: () => tone(220, 0, .1, .13, 'triangle', 330), no: () => tone(150, 0, .1, .07), big: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .08, .3, .08)) };
  addEventListener('pointerup', () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume().catch(() => {}) } catch { /* silent */ } }, true);

  // ---------- little messages
  let tq = [], tt = 0; function toast(s) { if (tq.length < 4) tq.push(s); if (!tt) pop() }
  function pop() { const s = tq.shift(); if (!s) { tt = 0; return } $('toast').textContent = s; $('toast').classList.add('on'); tt = setTimeout(() => { $('toast').classList.remove('on'); tt = setTimeout(pop, 240) }, 1900) }
  function ask(html, onYes) { const d = $('dlg'); d.innerHTML = html; d.onclick = e => { const b = e.target.closest('button'); if (!b) return; d.close(); if (b.value === 'yes' && onYes) onYes() }; if (!d.open) d.showModal() }

  // ---------- the coast
  function build() {
    const k = SKINS[S.cur], t = $('town'); shown = {}; t.scrollTop = 0;
    t.innerHTML = W().biz.map((b, i) => `<section class="band ${i >= k.pale ? 'pale' : ''}" style="--bg:${k.bg[i]};--fill:${i >= k.pale ? 'rgba(166,227,214,.3)' : 'rgba(255,255,255,.55)'}"><div class="tide"><svg viewBox="0 0 14 120" preserveAspectRatio="none"><path d="M1,0H5q9,15 2,30t0,30t0,30t0,30H1z" fill="currentColor"/></svg></div><button class="go" data-act="go" data-v="${i}"><span class="pic">${Art.pic(b.id)}<span class="who" hidden></span></span><span><h2>${b.name}</h2><span class="pay"></span><span class="time"></span><span class="step"></span></span></button><button class="buy" data-act="buy" data-v="${i}"></button></section>`).join('');
    bands = [...t.children].map(el => ({ el, tide: el.querySelector('.tide'), go: el.querySelector('.go'), pay: el.querySelector('.pay'), time: el.querySelector('.time'), step: el.querySelector('.step'), who: el.querySelector('.who'), buy: el.querySelector('.buy') })); for (const q of bands) { q.pay.style.display = q.time.style.display = 'block' }
  }
  const faceN = (wi, i) => wi * 10 + i;
  function paint() {
    const s = w(), q = C.stats(S, S.cur), [a, b] = num(s.cash); set($('cash'), 'cash', `$${a}${b ? `<small>${b}</small>` : ''}`); set($('rate'), 'rate', C.perSec(S, S.cur) ? money(C.perSec(S, S.cur)) + ' a second' : 'Tap to earn');
    set($('mode'), 'mode', 'Buy ' + (MODE[S.buy] || '×' + S.buy)); set($('gold'), 'gold', Art.pearl + S.gold); set($('world'), 'world', W().name); const left = S.boost - S.now; set($('boost'), 'boost', left > 0 ? '2× for ' + clock(Math.ceil(left / 6e4) * 60) : 'Free 2×'); cls($('boost'), 'on', left > 0);
    bands.forEach((el, i) => {
      const own = s.own[i], r = q.list[i], u = C.quote(S, S.cur, i), nx = C.nextStep(own), prev = nx ? (C.STEPS[C.STEPS.indexOf(nx) - 1] || { n: 0 }).n : 0, fast = s.crew[i] && r.time < .3;
      cls(el.el, 'shut', !own); cls(el.el, 'fast', fast); cls(el.el, 'idle', own && !s.crew[i] && s.p[i] < 0 && S.taps < 12);
      set(el.pay, 'p' + i, own ? (r.time < 1 && s.crew[i] ? money(r.rate) + '/s' : money(r.rev)) : 'Not open yet'); set(el.time, 't' + i, !own ? 'Pays ' + money(W().biz[i].rev) : fast ? 'Always running' : s.p[i] >= 0 ? clock((1 - s.p[i]) * r.time) : 'Tap · ' + clock(r.time));
      set(el.step, 's' + i, own ? nx ? `${own}<i><b style="transform:scaleX(${((own - prev) / (nx.n - prev)).toFixed(3)})"></b></i>${nx.n}` : own + ' owned' : '');
      set(el.buy, 'b' + i, own ? `<span>Buy ${u.n.toLocaleString('en-US')}</span>${stack(u.cost, 2)}` : `<span>Open for</span>${stack(u.cost, 2)}`); cls(el.buy, 'can', u.can); if (el.who.hidden === s.crew[i]) { el.who.hidden = !s.crew[i]; if (s.crew[i]) el.who.innerHTML = Art.face(faceN(S.cur, i)) }
      const lab = W().biz[i].name + (own ? ', ' + own + ' owned' : ', not open'); if (shown['l' + i] !== lab) { shown['l' + i] = lab; el.go.setAttribute('aria-label', lab); el.buy.setAttribute('aria-label', (own ? 'Buy ' : 'Open ') + W().biz[i].name) }
    });
    let h = S.taps < 2 && S.cur === 0 && !s.crew[0] && s.p[0] < 0; const old = document.querySelector('.hint'); if (h && !old) { const e = document.createElement('div'); e.className = 'hint'; e.textContent = 'Tap the cart to sell'; bands[0].el.append(e) } else if (!h && old) old.remove();
    const g = nextGoal(), gg = $('goal'); set(gg, 'goal', `<span>${g.ready ? 'Ready: ' : 'Next: '}${g.name}</span><span>${g.right}</span><i><b style="transform:scaleX(${Math.min(1, g.f).toFixed(3)})"></b></i>`); cls(gg, 'ready', g.ready); gg.dataset.v = g.tab;
    const n = counts(); set($('nav'), 'nav' + '', [['town', W().name.replace('The ', '')], ['crew', 'Crew'], ['up', 'Upgrades'], ['inv', 'Investors'], ['more', 'Journey']].map(([k, t]) => `<button data-act="tab" data-v="${k}" class="${tab === k ? 'on' : ''}"${tab === k ? ' aria-current="page"' : ''}>${Art.nav(k)}${t}${n[k] ? `<em>${n[k]}</em>` : ''}</button>`).join(''));
  }
  const crewReady = () => W().biz.filter((b, i) => !w().crew[i] && w().own[i] && w().cash >= b.crew).length, upReady = () => W().ups.filter(u => u.kind === 'cash' && !w().up[u.id] && w().cash >= u.cost).length;
  const counts = () => { const n = C.waiting(S, S.cur), nw = S.worlds.findIndex(q => !q.open); return { crew: crewReady(), up: upReady(), inv: n >= 25 && n > w().inv ? '!' : 0, more: nw > 0 && S.worlds[nw - 1].cash >= WORLDS[nw].open ? '!' : 0 } };
  /** The one thing to aim for: the cheapest of the next business, crew member and upgrade. */
  function nextGoal() {
    const s = w(), L = []; W().biz.forEach((b, i) => { if (!s.own[i]) L.push({ name: 'open ' + b.name, cost: b.cost, tab: 'town', i }); else if (!s.crew[i]) L.push({ name: 'hire ' + b.who.split(' ').slice(0, 2).join(' '), cost: b.crew, tab: 'crew' }) }); const u = W().ups.filter(u => u.kind === 'cash' && !s.up[u.id]).sort((a, b) => a.cost - b.cost)[0]; if (u && L.length < 9) L.push({ name: u.name, cost: u.cost, tab: 'up' });
    const n = C.waiting(S, S.cur); if (n >= 25 && n >= s.inv * 2) return { name: 'sell up', right: '+' + say(n, 1) + ' investors', f: 1, ready: true, tab: 'inv' };
    L.sort((a, b) => a.cost - b.cost); const g = L[0]; if (!g) return { name: 'more investors', right: say(n, 1), f: n / Math.max(25, s.inv * 2), tab: 'inv' }; return { ...g, right: money(g.cost), f: s.cash / g.cost, ready: s.cash >= g.cost };
  }

  // ---------- the panels
  const act = (a, v, can, text, x = '') => `<button class="act ${can ? 'can' : ''} ${x}" data-act="${a}" data-v="${v}" data-k="${a}${v}">${text}</button>`, bar = f => `<span class="meter"><b style="width:${Math.min(100, Math.max(0, f * 100)).toFixed(1)}%"></b></span>`;
  const P = {
    crew() { const s = w(); return `<h2>Crew</h2><p>Hire someone and their business runs by itself, even while you are away.</p>` + W().biz.map((b, i) => ({ b, i })).sort((x, y) => s.crew[x.i] - s.crew[y.i] || x.i - y.i).map(({ b, i }) => `<div class="row"><span class="ico">${Art.face(faceN(S.cur, i))}</span><span><b>${b.who}</b><small>Runs ${b.name}</small></span>${s.crew[i] ? '<span class="done">Hired</span>' : !s.own[i] ? `<small>Open ${b.name} first</small>` : act('hire', i, s.cash >= b.crew, money(b.crew))}</div>`).join('') },
    up() { const s = w(), U = W().ups.filter(u => u.kind === 'cash' && !s.up[u.id]).sort((a, b) => a.cost - b.cost), n = upReady(); return `<h2>Upgrades</h2><p>Each one lasts until you sell up. ${Object.keys(s.up).length} bought so far.</p>${n ? act('upall', '', 1, n === 1 ? 'Buy the one I can afford' : `Buy all ${n} I can afford`, 'wide') : ''}` + U.slice(0, 14).map(u => `<div class="row"><span class="ico pad">${u.t >= 0 ? Art.pic(W().biz[u.t].id) : Art.pic(W().biz[W().biz.length - 1].id)}</span><span><b>${u.name}</b><small>${u.t === -2 ? `Each investor adds ${Math.round(u.x * 100)}% more` : u.t === -1 ? `Every business earns ×${u.x}` : `${W().biz[u.t].name} earns ×${u.x}`}</small></span>${act('up', u.id, s.cash >= u.cost, money(u.cost))}</div>`).join('') },
    inv() {
      const s = w(), q = C.stats(S, S.cur), n = C.waiting(S, S.cur), U = W().ups.filter(u => u.kind !== 'cash' && !s.up[u.id]).sort((a, b) => a.cost - b.cost), e = q.eff, now = 1 + s.inv * e, then = 1 + (s.inv + n) * .02, need = Math.pow((s.got + n + 1) / 150, 2) * W().div;
      return `<h2>Investors</h2><p>Sell up and you start ${W().name} again from one ${W().biz[0].name === 'Ice Pops' ? 'ice pop cart' : W().biz[0].name.toLowerCase()}. Your investors come with you, and each one makes everything earn more, for good.</p>
      <div class="big"><p>Working for you now</p><strong>${say(s.inv, 2)}</strong><p>Each adds ${Math.round(e * 100)}%, so everything earns ×${say(now, 2)}.</p><p>Waiting to join</p><strong>${say(n, 2)}</strong><p>${n ? `Sell up and you restart at ×${say(then, 2)}.` : `The next one arrives after you earn ${money(Math.max(0, need - s.life))} more.`}</p>${n ? '' : bar(s.life / need)}${act('sell', '', n > 0, n ? 'Sell up' : 'Nobody waiting yet', 'wide')}</div>
      ${s.resets || s.inv ? `<h3>Spend investors</h3><p>Strong, but the investors you spend leave for good.</p>` + U.slice(0, 8).map(u => `<div class="row two"><span><b>${u.name}</b><small>${u.kind === 'gift' ? 'Added right away' : `Every business earns ×${u.x}`}</small></span>${act('up', u.id, s.inv >= u.cost, say(u.cost, 0) + ' investors')}</div>`).join('') : ''}`;
    },
    more() {
      const G = C.GOALS, find = id => G.find(g => g.id === id), path = ['crew0', 'biz0', 'crewall0', 'all0_25', 'reset0_1', 'all0_100', 'open1', 'crewall1', 'reset1_1', 'open2', 'crewall2', 'reset2_1', 'all0_500', 'all1_500', 'all2_500'].map(find); let now = 0; const S_ = S, s = w(), mn = C.minOwn(s), na = C.nextAll(mn);
      const left = G.filter(g => !S.ach[g.id] && (g.get(S) / g.need > 0 || g.id.includes('0'))).sort((a, b) => b.get(S) / b.need - a.get(S) / a.need).slice(0, 8);
      return `<h2>Your journey</h2><ol class="map">${path.map(g => { const ok = S_.ach[g.id], v = g.get(S), cur = !ok && !now++; return `<li class="${ok ? 'ok' : cur ? 'now' : ''}"><b>${g.name}</b>${cur ? `<small>${Math.min(v, g.need)} of ${g.need}. Pays ${g.gold} pearls.</small><i><b style="width:${Math.min(100, v / g.need * 100)}%"></b></i>` : ok ? '<small>Done</small>' : ''}</li>` }).join('')}</ol>
      <h3>Worlds</h3><p>Each has its own money, crew and investors. They all keep running at once.</p><div class="worlds">${WORLDS.map((q, i) => { const o = S.worlds[i].open, can = !o && S.worlds[i - 1].open && S.worlds[i - 1].cash >= q.open; return `<button data-act="world" data-v="${i}" data-k="w${i}" class="${i === S.cur ? 'on' : ''}">${Art.pic(['pops', 'sub', 'balloon'][i])}${q.name}<small>${o ? i === S.cur ? 'You are here' : 'Visit' : can ? 'Open now' : money(q.open) + ' from ' + WORLDS[i - 1].name}</small></button>` }).join('')}</div>
      <h3>Milestones on ${W().name}</h3><p>${na ? `Own ${na} of every business and they all run twice as fast. Your lowest is ${mn}.` : 'Every shared milestone is yours.'}</p>${na ? bar(mn / na) : ''}${W().biz.map((b, i) => { const nx = C.nextStep(s.own[i]); return s.own[i] && nx ? `<div class="row two"><span><b>${b.name}</b><small>At ${nx.n}: ${nx.k === 'speed' ? 'runs twice as fast' : 'earns ×' + nx.x}</small></span><span class="done">${s.own[i]} / ${nx.n}</span></div>` : '' }).join('')}
      <h3 id="shop">Pearl shop</h3><p>You have ${S.gold} pearls. They come from goals, never from real money.</p>
      ${C.WARPS.map((q, i) => `<div class="row two"><span><b>Skip ${q.h === 4 ? '4 hours' : q.h === 24 ? 'a day' : 'a week'}</b><small>${money(C.perSec(S, S.cur) * q.h * 3600)} for ${W().name} now</small></span>${act('warp', i, S.gold >= q.cost && C.perSec(S, S.cur) > 0, q.cost + ' pearls')}</div>`).join('')}
      <div class="row two"><span><b>Bigger profits, forever</b><small>Everywhere earns ×${S.mult + 2}. Now ×${S.mult + 1}.</small></span>${act('mult', '', S.gold >= C.multCost(S), C.multCost(S) + ' pearls')}</div>
      ${C.OUTFITS.map(o => `<div class="row two"><span><b>${o.name}</b><small>${o.text}. One outfit at a time.</small></span>${S.have[o.id] ? act('wear', o.id, S.wear !== o.id, S.wear === o.id ? 'Wearing' : 'Wear') : act('wear', o.id, S.gold >= o.cost, o.cost + ' pearls')}</div>`).join('')}
      <h3>Closest goals</h3><p>${Object.keys(S.ach).length} of ${G.length} done.</p>${left.map(g => `<div class="row two"><span><b>${g.name}</b>${bar(g.get(S) / g.need)}</span><span class="done">${g.gold} ${Art.pearl}</span></div>`).join('')}
      <h3>Settings</h3><div class="tools">${act('mute', '', 0, S.mute ? 'Sound is off' : 'Sound is on')}${act('export', '', 0, 'Copy my save')}${act('import', '', 0, 'Load a save')}${act('wipe', '', 0, 'Erase and restart')}</div><textarea id="code" aria-label="Save text" placeholder="Paste a copied save here, then press Load a save" spellcheck="false"></textarea>`;
    },
  };
  let ph = '', pk = ''; function panel(force) {
    const el = $('panel'), k = tab === 'town' ? 'crew' : tab, vis = wide.matches || tab !== 'town'; el.hidden = !vis; $('town').hidden = !wide.matches && tab !== 'town'; if (!vis) { ph = ''; return } if (down && !force) return;
    const box = $('code'), typed = box && box.value, foc = document.activeElement; if (box && foc === box && !force) return; const h = P[k](); if (h === ph) return; const f = foc && el.contains(foc) && foc.dataset.k, y = el.scrollTop; ph = h; el.innerHTML = h; el.scrollTop = pk === k ? y : 0; pk = k; if (typed && $('code')) $('code').value = typed; if (f) { const b = el.querySelector(`[data-k="${f}"]`); b && b.focus({ preventScroll: true }) }
  }
  const go = t => { tab = t; paint(); panel(true) };

  // ---------- what a tap does
  const DO = {
    go(i) { if (C.start(S, S.cur, i)) snd.tap(); else if (!w().own[i]) DO.buy(i) },
    buy(i) { const was = w().own[i], r = C.buy(S, S.cur, i), b = W().biz[i]; if (!r) { snd.no(); return false } snd.buy(); if (!was) { snd.big(); toast(b.name + ' is open!') } for (const q of r.steps.slice(-1)) { snd.big(); toast(`${q.n} ${b.name}: ${q.k === 'speed' ? 'twice as fast' : 'earns ×' + q.x}`) } for (const n of r.all.slice(-1)) toast(`${n} of everything: all twice as fast`); return true },
    hire(i) { if (C.hire(S, S.cur, +i)) { snd.big(); toast(W().biz[i].who + ' is on the job') } else snd.no() }, up(i) { const u = W().ups[i]; if (C.upgrade(S, S.cur, +i)) { snd.big(); toast(u.name) } else snd.no() },
    upall() { let n = 0, u; while ((u = W().ups.filter(u => u.kind === 'cash' && !w().up[u.id]).sort((a, b) => a.cost - b.cost)[0]) && C.upgrade(S, S.cur, u.id)) n++; if (n) { snd.big(); toast(n + (n === 1 ? ' upgrade bought' : ' upgrades bought')) } },
    sell() { const n = C.waiting(S, S.cur); if (n < 1) return snd.no(); ask(`<div class="pix">${Art.pic(W().biz[0].id)}</div><h2>Sell up ${W().name}?</h2><strong>+${say(n, 2)} investors</strong><p>Your money, businesses, crew and upgrades here go. Investors, pearls, goals and your other worlds stay.</p><button class="act can wide" value="yes">Sell up</button><button class="act wide" value="no">Not yet</button>`, () => { const k = C.reset(S, S.cur); snd.big(); toast(say(k, 1) + ' investors joined you'); save(); go('town'); $('town').scrollTop = 0 }) },
    tab(v) { go(v) }, goal(v) { go(v); if (v === 'town') { const i = w().own.findIndex(n => !n); if (i >= 0) bands[i].el.scrollIntoView({ block: 'center' }) } }, mode() { S.buy = MODES[(MODES.indexOf(S.buy) + 1) % MODES.length]; snd.tap() },
    boost() { if (C.boost(S)) { snd.big(); toast('Everything earns 2× for 4 more hours') } else toast('Topped up. Come back later for more.') }, shop() { go('more'); $('shop').scrollIntoView() },
    world(i) { i = +i; if (S.worlds[i].open) { S.cur = i; build(); go(wide.matches ? tab : 'town') } else if (C.openWorld(S, i)) { S.cur = i; build(); go('town'); snd.big(); ask(`<div class="pix">${Art.pic(['pops', 'sub', 'balloon'][i])}</div><h2>${WORLDS[i].name} is open</h2><p>New businesses, a new crew and its own investors. Your other worlds keep earning.</p><button class="act can wide" value="no">Go in</button>`) } else { snd.no(); toast(money(WORLDS[i].open) + ' opens ' + WORLDS[i].name) } },
    warp(i) { const v = C.warp(S, +i); if (v) { snd.big(); toast('+' + money(v)) } else snd.no() }, mult() { if (C.buyMult(S)) { snd.big(); toast('Everything earns ×' + (S.mult + 1) + ' forever') } else snd.no() }, wear(v) { if (C.wear(S, v)) snd.big(); else snd.no() }, mute() { S.mute = !S.mute },
    export() { const t = JSON.stringify(S), b = $('code'); b.value = t; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Save copied'), () => { b.select(); toast('Select the text below and copy it') }) },
    import() { try { S = C.load($('code').value, Date.now()); $('code').value = ''; save(); build(); toast('Save loaded') } catch { toast('That is not a Saltwater save') } },
    wipe() { ask(`<h2>Erase everything?</h2><p>All worlds, investors and pearls go. This cannot be undone.</p><button class="act can wide" value="yes">Erase and restart</button><button class="act wide" value="no">Keep playing</button>`, () => { S = C.fresh(Date.now()); save(); save(); build(); go('town') }) },
  };
  let rep = 0, held = false; const stop = () => { clearTimeout(rep); rep = 0; down = false };
  document.addEventListener('pointerdown', e => { down = true; held = false; const b = e.target.closest('.buy'); if (!b) return; clearTimeout(rep); const again = () => { held = true; if (DO.buy(+b.dataset.v)) { paint(); rep = setTimeout(again, 110) } }; rep = setTimeout(again, 450) }); for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, stop); $('town').addEventListener('scroll', () => clearTimeout(rep), { passive: true });
  $('app').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; if (held && b.classList.contains('buy')) { held = false; return } const v = b.dataset.v; DO[b.dataset.act](/^(go|buy)$/.test(b.dataset.act) ? +v : v); paint(); panel(true) });

  // ---------- time
  let lastF = 0, lastP = 0, lastQ = 0, lastS = 0;
  function away(r) { const g = r.got.map((v, i) => ({ v, i })).filter(x => x.v > 0); if (r.t < 120 || !g.length) return; ask(`<div class="pix">${Art.pic('ferry')}</div><h2>Welcome back</h2><p>You were gone ${clock(r.t)}. Your crew earned:</p>${g.map(x => `<strong>${money(x.v)}</strong><p>on ${WORLDS[x.i].name}</p>`).join('')}<button class="act can wide" value="no">Lovely</button>`) }
  function frame(ms) {
    requestAnimationFrame(frame); if (ms - lastF < 30) return; lastF = ms; const r = C.advance(S, Date.now()); if (r.t > 120) away(r);
    if (r.last && (wide.matches || tab === 'town')) r.last.forEach((v, i) => { if (v > 0 && !(w().crew[i] && C.stats(S, S.cur).list[i].time < 1)) { if (!w().crew[i]) snd.coin(); const e = document.createElement('span'); e.className = 'up'; e.textContent = '+' + money(v); bands[i].el.append(e); setTimeout(() => e.remove(), 900) } });
    bands.forEach((b, i) => { const p = w().p[i], t = b.el.classList.contains('fast') ? '' : p >= 0 && w().own[i] ? `translateX(${(-100 + p * 100).toFixed(2)}%)` : 'translateX(-101%)'; if (b.t !== t) b.tide.style.transform = b.t = t });
    if (ms - lastP > 120) { lastP = ms; paint() } if (ms - lastQ > 600) { lastQ = ms; for (const g of C.claim(S)) { snd.big(); toast(`${g.name}: +${g.gold} pearls`) } panel() } if (ms - lastS > 5000) { lastS = ms; save() }
  }
  const old = read(); S = old || C.fresh(Date.now()); build(); if (old) away(C.advance(S, Date.now())); paint(); panel(); requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save() }); addEventListener('pagehide', save); wide.addEventListener('change', () => { ph = ''; panel(true) });
  window.__salt = { get S() { return S }, set S(v) { S = v; build(); ph = ''; paint(); panel(true) }, save };
}
