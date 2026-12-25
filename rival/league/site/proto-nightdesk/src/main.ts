import * as V from './pinned-view.ts'; import { City, lotXZ, type Lot, type Rect } from './city.ts'; import { story, type Frame } from './talk.ts';
const D = JSON.parse(document.getElementById('data')!.textContent!); const $ = <T extends HTMLElement>(q: string, r: ParentNode = document) => r.querySelector(q) as T;
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)); const num = (n: number) => Math.round(n).toLocaleString('en-GB');
const real = (s: any) => s && !/^SAMPLE/.test(s) ? String(s) : ''; const who = (id: string) => D.contenders.find((c: any) => c.id === id); const ranked = [...D.contenders].sort((a: any, b: any) => b.elo - a.elo);
const calm = matchMedia('(prefers-reduced-motion: reduce)'); const stage = $('#stage'), pins = $('#pins'); const city = new City($<HTMLCanvasElement>('#city')); city.reduced = calm.matches; calm.addEventListener('change', () => { city.reduced = calm.matches; });
if (!city.ok) document.documentElement.classList.add('flat');
const NAV = [['champion', 'Champion'], ['match', 'Matches'], ['table', 'Table'], ['contender', 'Contenders']]; // rating history, family tree, story and play slot in here
$('#nav').innerHTML = NAV.map(([k, n]) => `<a href="#${k}" data-k="${k}">${n}</a>`).join('');
const wide = () => innerWidth >= 900; const landscape = () => innerHeight < 520;
const TYPES: Record<string, string> = { shop: 'Shops', housing: 'Housing', factory: 'Factories', tower: 'Towers' };
const badge = (side: number) => `<i class="key k${side}"></i>`;

// ---------- match: re-run the core once, keep a light picture of every day ----------
interface Reel { m: any; frames: Frame[]; ok: boolean; max: number; lead: number; pts: number[][] }
const reels = new Map<string, Reel>();
function reel(m: any): Reel {
  const have = reels.get(m.id); if (have) return have; let s: any = V.start(m.seed); const frames: Frame[] = []; let seen = 0;
  const snap = () => { const v = V.view(s); frames.push({ lots: v.lots, net: v.net, earn: v.earn, cash: v.cash, debt: v.debt, event: v.event, news: v.news.slice(seen) }); seen = v.news.length; }; snap();
  for (const a of m.acts) { s = V.advance(s, a[0], a[1]); snap(); }
  const r = { m, frames, ok: V.hash(s) === m.hash, max: Math.max(...frames.flatMap((f) => f.net)), lead: Math.max(1, ...frames.map((f) => Math.abs(f.net[0] - f.net[1]))), pts: [] }; reels.set(m.id, r); return r;
}
const toLots = (l: V.LotView[]): Lot[] => l;
const names = (m: any) => [who(m.a)?.name ?? m.a, who(m.b)?.name ?? m.b];
const matchTitle = (m: any) => real(m.title) || `${names(m)[0]} v ${names(m)[1]}`;
const matchLine = (m: any) => { const n = names(m), g = Math.abs(m.score[0] - m.score[1]); return real(m.blurb) || (m.winner < 0 ? 'A dead heat.' : `${n[m.winner]} won by ${g < 10 ? g.toFixed(1) : num(g)}${m.reason === 'bankrupt' ? ', rival bankrupt' : ''}`); };
const champ = who(D.champion.id); const opener = D.matches.find((m: any) => m.id === champ.signature && (m.a === champ.id ? 0 : 1) === m.winner) || D.matches.find((m: any) => (m.a === champ.id && m.winner === 0) || (m.b === champ.id && m.winner === 1)) || D.matches[0];

// ---------- cities for the screens that are not a match ----------
const hh = (n: number) => { let x = Math.imul(n + 77, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
function portrait(c: any, side: number): Lot[] { // an impression of a contender's city: their usual building mix, tallest in the middle
  const mix = c.profile.mix, sum = (mix.shop + mix.housing + mix.factory + mix.tower) || 1; const seed = [...c.id].reduce((a: number, ch: string) => a * 31 + ch.charCodeAt(0) | 0, 7); const base = V.view(V.start(opener.seed)).lots;
  const land = base.map((b, i) => ({ i, d: Math.hypot((i & 7) - 3.5, (i >> 3) - 3.2) + hh(i + seed) * 1.1, g: b.ground })).filter((x) => !x.g).sort((a, b) => a.d - b.d); const own = land.slice(0, Math.round(land.length * .84)); const out: Lot[] = base.map((b) => ({ owner: -1, type: 0, level: 0, ground: b.ground, people: b.people }));
  const nT = Math.round(own.length * mix.tower / sum), nF = Math.round(own.length * mix.factory / sum), nH = Math.round(own.length * mix.housing / sum); own.forEach((o, k) => { const edge = k >= own.length - nF; const t = k < nT * 2 && k % 2 === 0 ? 4 : edge ? 3 : (hh(o.i * 3 + seed) < nH / Math.max(1, own.length - nT - nF) ? 2 : 1); const lv = Math.max(1, Math.min(5, Math.round(5.6 - o.d * .85 + hh(o.i + 5) * 1.4))); out[o.i] = { owner: side, type: t, level: lv, ground: 0, people: base[o.i].people }; }); return out;
}
function lineup(): Lot[] { const out: Lot[] = Array.from({ length: 64 }, () => ({ owner: -1, type: 0, level: 0, ground: 0, people: 0 })); [4, 2, 3, 1].forEach((t, r) => { for (let k = 0; k < 5; k++) { out[r * 2 * 8 + 1 + k] = { owner: k % 2, type: t, level: k + 1, ground: 0, people: 0 }; } }); return out; }

// ---------- routing ----------
let leave: (() => void) | null = null, relayout: () => void = () => {}, tick: (dt: number) => void = () => {}; let route = '';
function go(first = false) {
  const [k, id] = (location.hash.slice(1).split('?')[0] || 'champion').split('/'); const key = NAV.some((n) => n[0] === k) ? k : 'champion'; if (route === key + '/' + id && !first) return; route = key + '/' + id;
  leave?.(); leave = null; tick = () => {}; pins.textContent = ''; city.event.sign = 0; city.dragGoal = 0; document.body.dataset.at = key; document.querySelectorAll('#nav a').forEach((a: any) => { if (a.dataset.k === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  stage.className = 'at-' + key; stage.scrollTop = 0; ({ champion: showChampion, match: showMatch, table: showTable, contender: showContender } as any)[key](id, first); relayout(); const sh = stage.querySelector<HTMLElement>('.sheet'); if (sh) sh.onscroll = () => sh.style.setProperty('--d', String(Math.min(1, sh.scrollTop / 220))); if (first) city.cut(); if (!first) stage.focus({ preventScroll: true });
}

function fit(e: HTMLElement, max: number) { const p = e.parentElement!; p.style.fontSize = '100px'; const k = p.clientWidth / (e.scrollWidth + 4); p.style.fontSize = Math.min(max, Math.floor(100 * k)) + 'px'; }
// ---------- 1. the champion ----------
function showChampion(_: string, first: boolean) {
  const c = champ, sure = D.champion.real, second = ranked.find((x: any) => x.id !== c.id); const pct = Math.min(99, Math.round(D.champion.pTop * 100));
  stage.innerHTML = `<section class="hero"><p class="kicker">${sure ? 'Champion of the Rival League' : 'Too close to call'}</p><h1><span>${esc(c.name)}</span></h1><p class="epithet">${esc(c.title)}</p>
   <p class="verdict">${sure ? `Finished ${Math.round(c.elo) - Math.round(second.elo)} rating points above ${esc(second.name)}. We are ${pct}% sure it is the best of the ${D.contenders.length}.` : `${esc(c.name)} leads ${esc(second.name)} by ${Math.round(c.elo) - Math.round(second.elo)} points, which is not enough to separate them.`}</p>
   <div class="acts"><a class="go" href="#match/${opener.id}"><b class="tri"></b>Watch it beat ${esc(names(opener)[opener.a === c.id ? 1 : 0])}</a><a class="plain" href="#table">See the table</a></div></section><p class="note">${num(D.totals.rankedGames)} ranked games over ${D.totals.rounds} rounds. The city is an impression built from ${esc(c.name)}'s usual mix.${D.sample ? ' Sample data.' : ''}</p>`;
  city.setLots(portrait(c, 0), false); if (first) city.reveal(-6, 4, 20, .7); else city.reveal(0, 0, 60, .1);
  relayout = () => { fit($('.hero h1 span', stage), wide() ? 236 : 150); const w = innerWidth, h = innerHeight; if (wide()) city.goal = { ...city.frame({ x: w * .36, y: h * .25, w: w * .68, h: h * .74 }, .62, .235, { fov: .56, over: 1.02, top: 14, haze: .40 }) }; else city.goal = city.frame({ x: -w * .20, y: h * .19, w: w * 1.4, h: h * .46 }, .56, .235, { fov: .62, top: 16, haze: .40 }); };
}

// ---------- 2. the replay theatre ----------
let muteAuto = false;
function showMatch(id: string) {
  const m = D.matches.find((x: any) => x.id === id) || opener, R = reel(m), F = R.frames, n = names(m), last = F.length - 1; const shot = location.hash.includes('?'); let t = 0, day = -1, playing = !muteAuto && !shot, speed = 1, over = false, key = false, hold = 0, turned = false, picked = -1; const turn = m.turnDay | 0; const lines = story(F, n, turn, real(m.turnText));
  stage.innerHTML = `<h1 class="sr">${esc(matchTitle(m))}</h1><div class="bug"><div class="side s0">${badge(0)}<b>${esc(n[0])}</b><em></em></div><div class="clock"><span></span><small></small></div><div class="side s1"><em></em><b>${esc(n[1])}</b>${badge(1)}</div><div class="gap"><i></i><span></span></div></div>
   <div class="cast"><div class="alert" hidden></div></div>
   <div class="third"><p class="now" aria-live="off"></p><p class="was"></p></div>
   <div class="desk"><div class="race" role="slider" tabindex="0" aria-label="Day of the match" aria-valuemin="0" aria-valuemax="${last}"><canvas class="dimc"></canvas><div class="lit"><canvas></canvas></div><i class="head"></i><span class="cap c1">Net worth</span><span class="cap c2">Lead</span></div>
   <div class="ctl"><button class="play" aria-label="Play"></button><button class="spd" aria-label="Speed"></button><button class="tp" aria-label="Go to the turning point"><i class="flag"></i><span>Turn<b>ing point</b></span></button><button class="ky" aria-pressed="false">Key</button><label class="pick"><span class="sr">Choose a match</span><span class="cur" aria-hidden="true">Round ${m.round}<b>: ${esc(matchTitle(m))}</b></span><select>${D.matches.map((x: any) => `<option value="${x.id}"${x === m ? ' selected' : ''}>Round ${x.round}: ${esc(matchTitle(x))}</option>`).join('')}</select></label></div></div>
   <div class="final" hidden></div>`;
  const el = { e0: $('.s0 em', stage), e1: $('.s1 em', stage), day: $('.clock span', stage), left: $('.clock small', stage), gap: $('.gap span', stage), gi: $('.gap i', stage), gapb: $('.gap', stage), now: $('.now', stage), was: $('.was', stage), alert: $('.alert', stage), race: $('.race', stage), lit: $('.lit', stage), head: $('.head', stage), play: $<HTMLButtonElement>('.play', stage), spd: $('.spd', stage), fin: $('.final', stage), third: $('.third', stage) };
  pins.innerHTML = `<div class="pin news" hidden></div><div class="pin ev" hidden></div><div class="pin info" hidden></div>${['Tower', 'Housing', 'Factory', 'Shop'].map((x) => `<div class="pin typ" hidden>${x}</div>`).join('')}${[1, 2, 3, 4, 5].map((x) => `<div class="pin lvl" hidden>${x}</div>`).join('')}`;
  const P = { news: $('.news', pins), ev: $('.ev', pins), info: $('.info', pins), typ: [...pins.querySelectorAll<HTMLElement>('.typ')], lvl: [...pins.querySelectorAll<HTMLElement>('.lvl')] }; let newsLot = -1, newsTill = 0, raceW = 0;
  const X = (d: number) => 6 + d / last * (raceW - 12);
  const drawRace = () => {
    const box = el.race.getBoundingClientRect(); raceW = box.width; const H = box.height, dpr = Math.min(devicePixelRatio || 1, 2); 
    [$<HTMLCanvasElement>('.dimc', el.race), $<HTMLCanvasElement>('.lit canvas', el.race)].forEach((cv, k) => { cv.width = raceW * dpr; cv.height = H * dpr; cv.style.width = raceW + 'px'; cv.style.height = H + 'px'; const g = cv.getContext('2d')!; g.scale(dpr, dpr); const top = 8, mid = H * .46, base = H - 8, zero = (mid + 10 + base) / 2, amp = (base - mid - 10) / 2; const Y = (v: number) => mid - (v / R.max) * (mid - top);
      if (k === 0) { g.strokeStyle = 'rgba(240,226,205,.30)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), zero + .5); g.lineTo(X(last), zero + .5); g.stroke(); g.fillStyle = 'rgba(240,226,205,.5)'; for (let d = 0; d <= last; d += 20) g.fillRect(X(d) - .5, base - 1, 1, 5); if (turn) { g.fillStyle = '#f3e6cf'; g.fillRect(X(turn) - .75, top, 1.5, base - top); g.beginPath(); g.moveTo(X(turn), top - 4); g.lineTo(X(turn) + 13, top + 2); g.lineTo(X(turn), top + 8); g.fill(); } return; }
      for (const s of [0, 1]) { g.fillStyle = s ? '#8fdcc0' : '#f0922b'; for (let d = 0; d < last; d++) { const a = (F[d].net[0] - F[d].net[1]) / R.lead; const v = s ? Math.max(0, -a) : Math.max(0, a); if (v <= 0) continue; const x0 = X(d), w = X(d + 1) - x0, h = Math.max(2, v * amp); if (s) { g.fillRect(x0, zero + 1, Math.max(1, w * .56), h); } else g.fillRect(x0, zero - h, w + .4, h); } }
      for (const s of [0, 1]) { g.strokeStyle = s ? '#a5ecd2' : '#ff9d33'; g.lineWidth = 2.25; g.lineJoin = 'round'; g.setLineDash(s ? [5, 3] : []); g.beginPath(); F.forEach((f, d) => { const y = Y(f.net[s]) + (s ? 1 : -1); d ? g.lineTo(X(d), y) : g.moveTo(X(d), y); }); g.stroke(); } g.setLineDash([]); }); };
  const setPlay = (p: boolean) => { playing = p; el.play.innerHTML = p ? '<b class="pau"></b>' : '<b class="tri"></b>'; el.play.setAttribute('aria-label', p ? 'Pause' : 'Play'); };
  const setSpeed = () => { el.spd.textContent = speed + '×'; el.spd.setAttribute('aria-label', `Speed ${speed} times. Tap to change`); };
  const alert = (h: string, cls: string, secs: number) => { el.alert.className = 'alert ' + cls; el.alert.innerHTML = h; el.alert.hidden = false; hold = secs; }; let alertLeft = 0;
  const render = (jump: boolean) => {
    const d = Math.min(last, Math.floor(t)); if (d === day && !jump) return; const step = d === day + 1 && !jump; const f = F[d]; day = d; if (!key) city.setLots(toLots(f.lots), step);
    el.day.textContent = d === last ? 'Final' : `Day ${d}`; el.left.textContent = d === last ? `${last} days` : `of ${last}`; el.race.setAttribute('aria-valuenow', String(d)); el.race.setAttribute('aria-valuetext', `Day ${d}. ${n[0]} ${num(f.net[0])}, ${n[1]} ${num(f.net[1])}`);
    let k = d; while (k > 0 && !lines[k]) k--; const L = lines[k]; let j = k - 1; while (j > 0 && !lines[j]) j--; const L2 = k > 0 ? lines[j] : null; if (L) { const h = `${L.side >= 0 ? badge(L.side) : '<i class="key kc"></i>'}<span>${esc(L.text)}</span>`; if (el.now.innerHTML !== h) { el.now.innerHTML = h; if (step) { el.now.classList.remove('in'); void el.now.offsetWidth; el.now.classList.add('in'); } } el.third.dataset.side = String(L.side); el.was.textContent = L2 && k > 0 ? L2.text : ''; }
    const e = d === last ? null : f.event; city.event.sign = !key && e ? (e.good ? 1 : -1) : 0; if (e) { city.event.lot = e.lot; city.event.live = e.startsIn ? 0 : 1; P.ev.className = 'pin ev ' + (e.good ? 'boom' : 'blight'); P.ev.innerHTML = `<b>${e.good ? 'Boom' : 'Blight'}</b> ${e.startsIn ? `forecast in ${e.startsIn} day${e.startsIn > 1 ? 's' : ''}` : `for ${e.endsIn} more day${e.endsIn > 1 ? 's' : ''}`}`; } P.ev.hidden = !e || key;
    if (L && k === d && L.lot >= 0 && L.side >= 0 && step) { newsLot = L.lot; newsTill = city.time + 2.1 / Math.sqrt(speed); P.news.className = 'pin news p' + L.side; P.news.innerHTML = badge(L.side) + esc(L.tag); } if (jump) newsLot = -1;
    if (d === turn && turn && step && !turned) { turned = true; alertLeft = 3.6; const s = f.net[0] >= f.net[1] ? 0 : 1; alert(`<b>Turning point</b><span>${esc(lines.turnText)}</span>`, 'turn t' + s, 3.2); } if (jump) { el.alert.hidden = true; hold = 0; turned = d >= turn; }
    if (picked >= 0) info();
    const end = d === last; if (end && !over) { over = true; setPlay(false); finish(); } if (!end && over) { over = false; el.fin.hidden = true; stage.classList.remove('done'); relayout(); }
  };
  const nums = () => { const d = Math.floor(t), k = t - d, a = F[d], b = F[Math.min(last, d + 1)], v0 = a.net[0] + (b.net[0] - a.net[0]) * k, v1 = a.net[1] + (b.net[1] - a.net[1]) * k, g = v0 - v1; const s0 = num(v0), s1 = num(v1); if (el.e0.textContent !== s0) el.e0.textContent = s0; if (el.e1.textContent !== s1) el.e1.textContent = s1; const big = Math.abs(g); const gt = big < 1 ? 'Dead level' : `${n[g > 0 ? 0 : 1]} ahead by ${num(big)}`; if (el.gap.textContent !== gt) el.gap.textContent = gt; const pc = Math.max(-1, Math.min(1, g / ((v0 + v1) * .06))); el.gi.style.transform = `translateX(${(-pc * 50).toFixed(2)}%)`; el.gapb.dataset.s = big < 1 ? '' : g > 0 ? '0' : '1'; const x = X(t); el.lit.style.width = x + 'px'; el.head.style.transform = `translateX(${x}px)`; };
  const finish = () => { const w = m.winner; el.fin.className = 'final f' + w; el.fin.innerHTML = `<p class="kicker">Final result</p><h2>${w < 0 ? 'Dead heat' : esc(n[w]) + ' wins'}</h2><p>${num(m.score[0])} to ${num(m.score[1])}${m.reason === 'bankrupt' ? '. The rival went bankrupt.' : `, ${matchLine(m).replace(/^.*won/, 'won')}`}</p><p class="proof">${R.ok ? 'Replay matches the official record' : 'Warning: this replay does not match the official record'} <span>${esc(m.hash.slice(0, 8))}</span></p><div class="acts"><button class="go again">Watch again</button><a class="plain" href="#match/${D.matches[(D.matches.indexOf(m) + 1) % D.matches.length].id}">Next match</a></div>`; el.fin.hidden = false; stage.classList.add('done'); relayout(); $('.again', el.fin).onclick = () => { seek(0); setPlay(true); }; };
  const seek = (d: number) => { t = Math.max(0, Math.min(last, d)); render(true); nums(); };
  const info = () => { const l = F[day].lots[picked]; P.info.hidden = false; P.info.innerHTML = l.ground === 1 ? 'Water' : l.ground === 2 ? 'Park. Housing next door earns more' : l.owner < 0 ? `Unowned, ${num(l.people)} people` : `${badge(l.owner)}${esc(n[l.owner])}'s ${V.TYPES[l.type]}, level ${l.level}. ${l.income >= 0 ? 'Earns' : 'Loses'} ${Math.abs(l.income).toFixed(1)} a day`; };
  setPlay(playing); setSpeed(); el.play.onclick = () => { if (t >= last) seek(0); muteAuto = playing; setPlay(!playing); }; el.spd.onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; setSpeed(); };
  $('.tp', stage).onclick = () => { if (key) toggleKey(); seek(Math.max(0, turn - 2)); turned = false; setPlay(true); }; const kb = $('.ky', stage); const toggleKey = () => { key = !key; kb.setAttribute('aria-pressed', String(key)); stage.classList.toggle('keyed', key); pins.classList.toggle('keyed', key); city.setLots(key ? lineup() : F[day].lots, false); picked = -1; P.info.hidden = true; newsLot = -1; render(true); relayout(); }; kb.onclick = () => { setPlay(false); toggleKey(); };
  $<HTMLSelectElement>('select', stage).onchange = (e: any) => { location.hash = 'match/' + e.target.value; };
  const from = (e: PointerEvent) => { const b = el.race.getBoundingClientRect(); seek(Math.round((e.clientX - b.left - 6) / (b.width - 12) * last)); }; let was = false;
  el.race.onpointerdown = (e) => { was = playing; setPlay(false); el.race.setPointerCapture(e.pointerId); from(e); el.race.onpointermove = from; }; el.race.onpointerup = el.race.onpointercancel = () => { el.race.onpointermove = null; if (was && t < last) setPlay(true); };
  el.race.onkeydown = (e) => { const s = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -999, End: 999 } as any)[e.key]; if (s) { e.preventDefault(); setPlay(false); seek(Math.floor(t) + s); } };
  const keys = (e: KeyboardEvent) => { if (e.key === ' ' && !(e.target as HTMLElement).closest('button,a,select')) { e.preventDefault(); el.play.click(); } }; addEventListener('keydown', keys); leave = () => { removeEventListener('keydown', keys); pins.classList.remove('keyed'); tapLot = () => {}; };
  tapLot = (l) => { if (key) return; picked = l === picked ? -1 : l; if (picked < 0) P.info.hidden = true; else info(); };
  const place = (p: HTMLElement, x: number, y: number, z: number) => { const [a, b] = city.project(x, y, z); const hw = p.offsetWidth / 2 + 8; p.style.transform = `translate(${Math.max(hw, Math.min(innerWidth - hw, a)).toFixed(1)}px,${b.toFixed(1)}px)`; };
  tick = (dt) => {
    if (alertLeft > 0) { alertLeft -= dt; if (alertLeft <= 0) el.alert.hidden = true; } if (playing) { hold = Math.max(0, hold - dt); const rate = (hold > 0 ? .22 : 1) * speed / .85; t = Math.min(last, t + dt * rate); render(false); } nums();
    if (newsLot >= 0 && city.time < newsTill && !key) { P.news.hidden = false; const [x, z] = lotXZ(newsLot), l = F[day].lots[newsLot]; place(P.news, x, l.type === 4 ? 10 + l.level * 5 : 4 + l.level * 1.2, z); } else P.news.hidden = true;
    if (!P.ev.hidden) { const [x, z] = lotXZ(F[day].event!.lot); place(P.ev, Math.max(-34, Math.min(34, x)), 0, Math.min(41, z + 24)); } if (picked >= 0) { const [x, z] = lotXZ(picked); place(P.info, x, 5, z); }
    P.typ.forEach((p, r) => { p.hidden = !key; if (key) place(p, -36, 2, (r * 2 - 3.5) * 10); }); P.lvl.forEach((p, r) => { p.hidden = !key; if (key) place(p, (r + 1 - 3.5) * 10, 0, 33); });
  };
  relayout = () => { const w = innerWidth, h = innerHeight, r = (q: string) => $(q, stage).getBoundingClientRect(); const top = r('.bug').bottom, bot = over ? r('.final').top : Math.min(r('.third').top, r('.desk').top); let box: Rect; if (wide()) box = key ? { x: w * .1, y: top + 10, w: w * .8, h: h - top - 250 } : { x: over ? w * .36 : w * .10, y: 96, w: over ? w * .62 : w * .80, h: h - 96 - 235 }; else box = { x: -10, y: top + 34, w: w + 20, h: bot - top - 40 };
    city.goal = wide() ? city.frame(box, key ? .22 : .52, key ? .62 : .50, { fov: .50, top: 7, over: 1.04 }) : city.frame(box, key ? .14 : .36, key ? .82 : .70, { fov: .44, top: 5, over: 1.0 }); drawRace(); nums(); };
  if (shot) { const q = new URLSearchParams(location.hash.split('?')[1]); t = +(q.get('d') || 0); if (q.get('key')) toggleKey(); } render(true);
}
var tapLot: (l: number) => void = () => {};

// ---------- 3. the table: a rating is a smear of light, not a point ----------
const lo0 = Math.min(...ranked.map((c: any) => c.lo)), hi0 = Math.max(...ranked.map((c: any) => c.hi)); const aLo = Math.floor((lo0 - 12) / 50) * 50, aHi = Math.ceil((hi0 + 12) / 50) * 50; const pos = (v: number) => (v - aLo) / (aHi - aLo) * 100;
const place = (c: any): [number, number] => [1 + ranked.filter((o: any) => o !== c && o.lo > c.hi).length, ranked.length - ranked.filter((o: any) => o !== c && o.hi < c.lo).length];
function showTable() {
  const ties = ranked.slice(0, -1).map((c: any, i: number) => c.lo <= ranked[i + 1].hi ? [c, ranked[i + 1]] : null).filter(Boolean) as any[][]; 
  stage.innerHTML = `<section class="sheet table"><h1>The table</h1><p class="lead">Each light covers where a true rating probably sits, brightest where it is most likely. ${ties.length ? `Where two lights overlap the order is not settled, so ${ties.length === 1 ? 'one pair shares' : 'neighbours share'} a place such as "${(() => { const [x, y] = place(ties[0][0]); return x + ' or ' + y; })()}".` : 'None overlap, so this order is settled.'}</p>
   <div class="axis" aria-hidden="true">${(() => { let o = ''; for (let v = Math.ceil(aLo / 100) * 100; v <= aHi; v += wide() ? 100 : 200) o += `<span style="left:${pos(v)}%">${v}</span>`; return o; })()}</div>
   <ol>${ranked.map((c: any, i: number) => { const [a, b] = place(c), l = c.games - c.wins - c.draws; return `<li><a href="#contender/${c.id}" class="${i ? '' : 'first'}"><span class="rk">${a === b ? a : `${a}<small> or </small>${b}`}</span><span class="nm"><b>${esc(c.name)}</b><small>${esc(c.title)}</small></span><span class="band"><i style="left:${pos(c.lo)}%;width:${pos(c.hi) - pos(c.lo)}%;--m:${((c.elo - c.lo) / (c.hi - c.lo) * 100).toFixed(1)}%;animation-delay:${i * 60}ms"></i></span><span class="el"><b>${c.elo}</b><small>${c.lo} to ${c.hi}</small></span><span class="rec">${c.wins} won, ${l} lost${c.draws ? `, ${c.draws} drawn` : ''}</span></a></li>`; }).join('')}</ol>
   <p class="foot">Ranges are 95% likely to hold the true rating. ${num(D.totals.rankedGames)} ranked games, ${D.totals.rounds} rounds.${D.sample ? ' Sample data.' : ''}</p></section>`;
  city.setLots(portrait(champ, 0), false); relayout = backdrop;
}
const backdrop = () => { const w = innerWidth, h = innerHeight; city.goal = city.frame(wide() ? { x: w * .61, y: h * .14, w: w * .50, h: h * .76 } : { x: -w * .5, y: h * .02, w: w * 2, h: h * .34 }, .95, .27, { fov: .6, top: 14, haze: .36 }); };

// ---------- 4. a contender ----------
const KIND: Record<string, string> = { coach: 'Written by an AI coach', evolved: 'Evolved from scratch, no coach', exploiter: 'Built to beat one rival', house: 'House bot, here as a yardstick' };
const icon = (k: string) => ({ shop: '<path d="M2 26V17h36v9zM5 17v-4h30v4zM14 13l3-4h6l3 4z"/>', housing: '<path d="M2 26V13l5-5 5 5v13zM14 26V10l6-6 6 6v16zM28 26V13l5-5 5 5v13z"/>', factory: '<path d="M2 26V15l8-5v5l8-5v5l8-5v16zM29 26V2h3v24zM34 26V6h3v20z"/>', tower: '<path d="M8 26v-4h24v4zM12 22V11h16v11zM15 11V5h10v6zM19 5l1-5 1 5z"/>' } as any)[k];
function showContender(id: string) {
  const c = who(id) || champ, i = ranked.indexOf(c), [a, b] = place(c), l = c.games - c.wins - c.draws, p = c.profile, vs = Object.entries(c.vs).map(([k, v]: any) => ({ o: who(k), v })).filter((x) => x.o).sort((x, y) => y.v[0] - x.v[0]); const wr = Math.round(c.wins / c.games * 100); const mix = Object.entries(p.mix).sort((x: any, y: any) => y[1] - x[1]) as [string, number][]; const sig = D.matches.find((m: any) => m.id === c.signature && (m.a === c.id || m.b === c.id)); const strong = [...p.traits].sort((x: any, y: any) => y.value - x.value);
  const ord = (n: number) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] || 'th'); const head = real(p.headline) || `High on ${strong[0].label.toLowerCase()}, low on ${strong[strong.length - 1].label.toLowerCase()}`; const text = real(p.text) || `Won ${wr}% of ${num(c.games)} ranked games. Most of what it builds is ${TYPES[mix[0][0]].toLowerCase()}, then ${TYPES[mix[1][0]].toLowerCase()}.`;
  const next = ranked[(i + 1) % ranked.length], prevC = ranked[(i + ranked.length - 1) % ranked.length];
  stage.innerHTML = `<section class="sheet who"><header><p class="kicker">${a === b ? ord(a) : `${ord(a)} or ${ord(b)}`} of ${ranked.length}. ${KIND[c.kind] || ''}</p><h1>${esc(c.name)}</h1><p class="epithet">${esc(c.title)}</p></header>
   <div class="tale"><h2>${esc(head)}</h2><p>${esc(text)}</p>${real(c.creed) ? `<blockquote>${esc(c.creed)}</blockquote>` : ''}<p class="stat"><b>${c.elo}</b> rating, most likely between ${c.lo} and ${c.hi}</p><p class="stat"><b>${c.wins}</b> won, ${l} lost, ${c.draws} drawn</p>${sig ? `<div class="acts"><a class="go" href="#match/${sig.id}"><b class="tri"></b>Watch its signature match</a></div>` : ''}</div>
   <div class="style"><h2>How it plays</h2><ul class="lamps">${p.traits.map((t: any) => { const n = Math.round(t.value * 16); return `<li><span>${esc(t.label)}</span><i role="img" aria-label="${Math.round(t.value * 100)} out of 100">${Array.from({ length: 16 }, (_, k) => `<u${k < n ? ' class="on"' : ''}></u>`).join('')}</i>${real(t.text) ? `<small>${esc(t.text)}</small>` : ''}</li>`; }).join('')}</ul></div>
   <div class="mix"><h2>What it builds</h2><div>${mix.map(([k, v]) => `<figure style="flex:${Math.max(.16, v)}"><svg viewBox="0 0 40 26" aria-hidden="true">${icon(k)}</svg><figcaption><b>${Math.round(v * 100)}%</b> ${TYPES[k]}</figcaption></figure>`).join('')}</div></div>
   <div class="vs"><h2>Against each rival</h2><p class="hint">Share of games won. The light shows how sure we are; the line is an even match.</p><ul>${vs.map(({ o, v }) => `<li><a href="#contender/${o.id}"><span>${esc(o.name)}${o.id === c.nemesis ? '<small>Nemesis</small>' : o.id === c.prey ? '<small>Favourite prey</small>' : ''}</span><span class="band half"><i style="left:${Math.max(0, v[1] * 100)}%;width:${(Math.min(1, v[2]) - Math.max(0, v[1])) * 100}%;--m:50%"></i></span><b>${Math.round(v[0] * 100)}%</b></a></li>`).join('')}</ul></div>
   <nav class="turns"><a class="plain" href="#contender/${prevC.id}">${esc(prevC.name)}</a><a class="plain" href="#contender/${next.id}">${esc(next.name)}</a></nav></section>`;
  city.setLots(portrait(c, 0), false); city.reveal(10, 0, 60, .1); relayout = () => { backdrop(); if (!wide()) { const w = innerWidth, h = innerHeight; city.goal = city.frame({ x: -w * .35, y: h * .05, w: w * 1.7, h: h * .36 }, .9, .27, { fov: .6, top: 14, haze: .3 }); } };
}

// ---------- pointer: drag to swing the helicopter, tap a block to ask about it ----------
{ let x0 = 0, y0 = 0, d0 = 0, down = false, moved = false; const cv = city.canvas; cv.addEventListener('pointerdown', (e) => { down = true; moved = false; x0 = e.clientX; y0 = e.clientY; d0 = city.dragGoal; cv.setPointerCapture(e.pointerId); }); cv.addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - x0; if (Math.hypot(dx, e.clientY - y0) > 8) moved = true; if (moved) city.dragGoal = Math.max(-.62, Math.min(.62, d0 - dx * .0032)); }); const up = (e: PointerEvent) => { if (down && !moved && e.type === 'pointerup') { const l = city.pick(e.clientX, e.clientY); if (l >= 0) tapLot(l); } down = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); }

// ---------- clock: sharpness drops before smoothness does ----------
let then = 0, slow = 0, fast = 0; const manual = location.hash.includes('?'); const lay = () => { city.resize(); relayout(); };
function loop(now: number) { requestAnimationFrame(loop); if (document.hidden) { then = now; return; } const raw = (now - then) / 1000; then = now; const dt = Math.min(.05, raw); tick(Math.min(.1, raw)); city.draw(dt);
  if (raw > .024 && raw < .2) { if (++slow > 50 && city.scale > .55) { city.scale -= .15; slow = 0; city.resize(); } } else if (slow > 0) slow -= .5; }
addEventListener('resize', lay); document.addEventListener('visibilitychange', () => { slow = 0; }); addEventListener('hashchange', () => go()); (window as any).NIGHT = { city, step: (n: number, dt = .05) => { for (let i = 0; i < n; i++) { tick(dt); if (i < n - 1) { const o = city.ok; city.ok = false; city.draw(dt); city.ok = o; } else city.draw(dt); } } };
city.resize(); go(true); document.fonts?.ready.then(() => { lay(); if (manual) city.cut(); }); if (!manual) requestAnimationFrame((n) => { then = n; loop(n); });
