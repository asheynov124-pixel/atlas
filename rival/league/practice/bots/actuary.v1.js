// ACTUARY, the statistician. Prices every legal order in one currency (expected final wealth margin),
// using its own exact copy of the city's income model. All judgement lives in the table P, tuned offline.
const P = /*P*/{"ha":1.035,"hb":0.0021,"lam":0.8728,"ks":1.0577,"kh":1.0005,"kf":1.1832,"kt":0.7907,"ku":0.9972,"kk":0.4043,"mu":1.0336,"mc":1.0957,"nc":0.6344,"bor":0.9041,"bid":0.1529,"kc":2.0311,"kp":0.4227,"land":-0.0983,"hy":0.3807,"hyr":0.5614,"cl":0.6567,"rep":1.2394}/*P*/;
function createBot(info) {
  // ---------- rules ----------
  const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5], HEAD = 20, W = 8, MAXLV = 5;
  const buildCost = (t, l) => Math.floor(BASE[t] * l * (0.7 + 0.3 * l));
  const total = []; for (let t = 0; t < 5; t++) { total.push([0]); for (let l = 1; l <= 5; l++) total[t].push(total[t][l - 1] + (t ? buildCost(t, l) : 0)); }
  const near = [], reach = [], rinv = [];
  for (let a = 0; a < 64; a++) { const n = [], r = [], v = []; for (let b = 0; b < 64; b++) { const d = Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))); if (d === 1) n.push(b); if (d <= 2) { r.push(b); v.push(1 / (1 + d)); } } near.push(Int32Array.from(n)); reach.push(Int32Array.from(r)); rinv.push(Float64Array.from(v)); }
  // ---------- reading layer: observation -> S ----------
  const S = { own: new Int8Array(64), type: new Uint8Array(64), lv: new Uint8Array(64), pop: new Float64Array(64), land: new Float64Array(64), ter: new Uint8Array(64), lock: new Uint8Array(64), inc: new Float64Array(64), ev: new Float64Array(64), park: new Uint8Array(64) };
  function read(o) {
    S.left = o[1]; S.cash = o[2]; S.debt = o[3]; S.pm = o[4]; S.pr = o[5]; S.hm = o[6]; S.hr = o[7]; S.n = o[11]; S.credit = Math.floor(o[17]); S.rn = o[12]; S.ra = o[9]; S.ma = o[10];
    for (let l = 0, k = HEAD; l < 64; l++, k += W) { S.own[l] = o[k]; S.type[l] = o[k + 1]; S.lv[l] = o[k + 2]; S.pop[l] = o[k + 3]; S.land[l] = o[k + 4]; S.ter[l] = o[k + 5]; S.lock[l] = o[k + 6]; S.inc[l] = o[k + 7]; }
    for (let l = 0; l < 64; l++) { let p = 0; for (const n of near[l]) if (S.ter[n] === 2) p = 1; S.park[l] = p; }
    // A known boom or blight is spread over the days that remain.
    S.ev.fill(1); if (o[13] > 0) { const days = Math.max(0, Math.min(S.left, o[16]) - o[15]), f = 1 + (o[13] === 1 ? 1 : -0.65) * days / S.left; for (const c of reach[o[14]]) S.ev[c] = f; }
  }
  // ---------- valuation layer ----------
  const smog = new Uint8Array(64), tot = new Float64Array(64), q = new Float64Array(64), inc = new Float64Array(64), lots = new Int32Array(64); let EM = 0, ER = 0;
  // Exact daily earnings of both sides -> EM, ER (debt interest left out).
  // It also leaves behind the sums that price() uses to value a single change in one short loop.
  const res = new Float64Array(64), Mm = new Float64Array(64), Mr = new Float64Array(64), tmM = new Float64Array(64), tmR = new Float64Array(64);
  let GM = 0, GR = 0, sm = 0, sr = 0, nm = 0, nr = 0, WM = 0, KM = 0, KR = 0;
  const grocer = (k, s, n, g) => k * (0.6 + 0.4 * (n ? Math.min(1, s / n) : 0)) * g + (s > n ? 2.2 * Math.sqrt(s - n) : 0);
  function economy(pm, pr, hm, hr) {
    const { own, type, lv, pop, ev, ter, park } = S; let k = 0; sm = sr = nm = nr = 0; smog.fill(0); tot.fill(1.2); Mm.fill(0); Mr.fill(0); tmM.fill(1); tmR.fill(1);
    const wm = ATTR[pm] * hm, wr = ATTR[pr] * hr; WM = wm; KM = MARGIN[pm] * 0.085; KR = MARGIN[pr] * 0.085;
    for (let l = 0; l < 64; l++) { const o = own[l]; if (o === 0) continue; lots[k++] = l; const t = type[l];
      if (t === 3) { const n = near[l]; for (let i = 0; i < n.length; i++) smog[n[i]]++; if (o > 0) sm += 3 * lv[l]; else sr += 3 * lv[l]; }
      else if (t === 4) { const n = near[l], T = o > 0 ? tmM : tmR, b = 0.16 * lv[l]; for (let i = 0; i < n.length; i++) T[n[i]] += b; } }
    for (let j = 0; j < k; j++) { const l = lots[j]; if (type[l] !== 1) continue; const r = reach[l], v = rinv[l], mine = own[l] > 0, w = lv[l] * (mine ? wm : wr), M = mine ? Mm : Mr, tw = w * (mine ? tmM[l] : tmR[l]); if (mine) nm += lv[l]; else nr += lv[l];
      for (let i = 0; i < r.length; i++) { const c = r[i]; tot[c] += w * v[i]; M[c] += tw * v[i]; } }
    GM = GR = 0;
    for (let c = 0; c < 64; c++) { let r = 0; if (!ter[c]) { r = pop[c]; if (type[c] === 2) r += 38 * lv[c]; const s = smog[c]; r *= (1 - 0.14 * (s > 4 ? 4 : s)) * ev[c]; } res[c] = r; inc[c] = type[c] === 2 ? r * 0.05 * (park[c] ? 1.35 : 1) : 0; const z = q[c] = r / tot[c]; GM += z * Mm[c]; GR += z * Mr[c]; }
    EM = grocer(KM, sm, nm, GM); ER = grocer(KR, sr, nr, GR);
    for (let j = 0; j < k; j++) { const l = lots[j], t = type[l], o = own[l], u = 0.7 * lv[l]; if (t === 2) { if (o > 0) EM += inc[l] * tmM[l]; else ER += inc[l] * tmR[l]; } if (o > 0) EM -= u; else ER -= u; }
  }
  // Change in (my earnings - lam * rival earnings) when my lot l gains one level of type t. Call economy() first.
  function price(l, t, fresh) {
    if (t === 1) { const r = reach[l], v = rinv[l], x = tmM[l]; let a = GM, b = GR; for (let i = 0; i < r.length; i++) { const c = r[i], d = WM * v[i], t0 = tot[c], z = res[c] / (t0 + d), y = q[c]; a += z * (Mm[c] + d * x) - y * Mm[c]; b += (z - y) * Mr[c]; }
      return grocer(KM, sm, nm + 1, a) - grocer(KM, sm, nm, GM) - 0.7 - P.lam * (grocer(KR, sr, nr, b) - grocer(KR, sr, nr, GR)); }
    if (t === 2) { const s = smog[l], d = 38 * (1 - 0.14 * (s > 4 ? 4 : s)) * S.ev[l], z = d / tot[l], base = fresh ? res[l] : 0;
      return grocer(KM, sm, nm, GM + z * Mm[l]) - grocer(KM, sm, nm, GM) + (d + base) * 0.05 * (S.park[l] ? 1.35 : 1) * tmM[l] - 0.7 - P.lam * (grocer(KR, sr, nr, GR + z * Mr[l]) - grocer(KR, sr, nr, GR)); }
    if (t === 3) { let a = GM, b = GR, h = 0; if (fresh) { const n = near[l]; for (let i = 0; i < n.length; i++) { const c = n[i], s = smog[c]; if (s > 3 || res[c] === 0) continue; const f = -0.14 / (1 - 0.14 * s); a += f * q[c] * Mm[c]; b += f * q[c] * Mr[c]; if (S.type[c] === 2) h += f * inc[c] * (S.own[c] > 0 ? tmM[c] : -P.lam * tmR[c]); } }
      return grocer(KM, sm + 3, nm, a) - grocer(KM, sm, nm, GM) + h - 0.7 - P.lam * (grocer(KR, sr, nr, b) - grocer(KR, sr, nr, GR)); }
    let g = 0; const n = near[l], fm = KM * (0.6 + 0.4 * (nm ? Math.min(1, sm / nm) : 0)) * WM; // tower
    for (let i = 0; i < n.length; i++) { const m = n[i]; if (S.own[m] <= 0) continue; const y = S.type[m]; if (y === 4) continue; g -= 0.7 * S.lv[m]; if (y === 2) g += inc[m]; else if (y === 1) { const r = reach[m], v = rinv[m]; let e = 0; for (let j = 0; j < r.length; j++) e += q[r[j]] * v[j]; g += e * S.lv[m] * fm; } }
    return g * 0.16 - 0.7;
  }
  const asset = (l) => S.land[l] + 0.75 * total[S.type[l]][S.lv[l]];
  const KT = [0, P.ks, P.kh, P.kf, P.kt];
  // candidate table: op, lot, type, cost, gain (gain already nets off the money spent at face value)
  let C = [], nC = 0, H = 0, am = 1, ar = 1;
  const flow = () => (EM - P.lam * ER) * H, horizon = (d) => P.ha * d / (1 + P.hb * d);
  function add(op, lot, type, cost, gain) { let c = C[nC]; if (!c) c = C[nC] = { op: 0, lot: 0, type: 0, cost: 0, gain: 0, s: 0 }; nC++; c.op = op; c.lot = lot; c.type = type; c.cost = cost; c.gain = gain; }
  function appraise(full) {
    nC = 0; H = horizon(S.left); am = 1 + 0.6 * P.hy; ar = 1 + 0.6 * P.hyr; // campaigns come and go: lasting choices are priced at average hype
    economy(S.pm, S.pr, am, ar); const B0 = flow(), em = EM;
    for (let l = 0; l < 64; l++) { const o = S.own[l];
      if (o === 0) { if (S.ter[l]) continue; const land = S.land[l], lc = Math.floor(land * (1 + 0.07 * S.n)); for (let t = 1; t < 5; t++) { const b = BASE[t]; add(1, l, t, lc + b, price(l, t, true) * H * KT[t] + land * (1 + P.land) - 0.25 * b - lc); } }
      else if (o > 0 && S.lv[l] < MAXLV) { const t = S.type[l], b = buildCost(t, S.lv[l] + 1); add(2, l, 0, b, price(l, t, false) * H * P.ku * KT[t] - 0.25 * b); } }
    if (full) {
      for (let l = 0; l < 64; l++) if (S.own[l] < 0 && S.lock[l] === 0) { const a = asset(l), c = Math.floor(a * 2.1 + Math.max(0, S.inc[l]) * 12); if (c > S.cash) continue; S.own[l] = 1; economy(S.pm, S.pr, am, ar); S.own[l] = -1; add(4, l, 0, c, (flow() - B0) * P.kk + a - c + P.lam * (a - Math.floor(0.6 * c))); }
      for (let p = 0; p < 3; p++) if (p !== S.pm) { economy(p, S.pr, am, ar); add(5, 0, p, 0, (flow() - B0) * P.kp); }
      if (S.hm === 0) { const c = 20 + 5 * S.n, HR = S.hr > 0 ? 1.6 : 1; economy(S.pm, S.pr, 1, HR); const b = flow(); economy(S.pm, S.pr, 1.6, HR); add(8, 0, 0, c, (flow() - b) / H * Math.min(8, S.left) * (P.kc + P.cl * S.left / 120) - c); }
    }
    EM = em;
  }
  // Shadow price of cash: the premium of one coin over its face value is A * want / (want + nc * cash), falling as cash
  // piles up. Every spend, loan and repayment is charged the exact area under that curve, so a loan and its repayment
  // are worth opposite amounts and the bot can never talk itself into borrowing and repaying in circles.
  let A = 0, want = 1;
  function cashPremium() { let roi = 0, top = null; for (let i = 0; i < nC; i++) { const c = C[i]; if (c.cost > 0 && c.gain > 0 && c.op !== 8) { const r = c.gain / c.cost; if (r > roi) roi = r; if (!top || c.gain > top.gain) top = c; } }
    want = top ? P.mc * top.cost + 1 : 1; A = P.mu * roi; }
  const area = (from, to) => A * want / P.nc * DMath.log((want + P.nc * Math.max(0, to)) / (want + P.nc * Math.max(0, from)));
  // ---------- decision layer ----------
  function decide() {
    let best = null, bs = 0; cashPremium();
    for (let i = 0; i < nC; i++) { const c = C[i]; if (c.cost > S.cash) continue; const s = c.gain - area(S.cash - c.cost, S.cash); if (s > bs) { bs = s; best = c; } }
    const carry = 0.018 * S.left, ideal = A > 0 ? Math.max(0, (A / carry - 1) * want / P.nc) : 0; // cash level where a loan just pays for itself
    if (ideal > S.cash) { const v = Math.floor(Math.min(S.credit, ideal - S.cash)); if (v >= 20) { const s = P.bor * (area(S.cash, S.cash + v) - carry * v); if (s > bs) return [6, 0, 0, v]; } }
    else if (S.debt > 0) { const v = Math.min(Math.floor(S.cash - ideal), Math.ceil(S.debt)); if (v >= 1 && P.rep * (carry * v - area(S.cash - v, S.cash)) > bs) return [7, 0, 0, v]; }
    if (!best) return [0, 0, 0, 0];
    return [best.op, best.lot, best.type, best.op === 1 ? Math.max(0, Math.floor(P.bid * bs)) : 0];
  }
  return { act(o) { read(o); appraise(true); return decide(); } };
}
