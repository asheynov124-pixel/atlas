// HEARTH, the Compounder. Every order is priced by one question: what is this worth on the last evening?
// Layers: BOOKS (observation -> city), APPRAISER (exact incomes, and what any one change does to them),
// STEWARD (turns values into one order, for either mogul), ALMANAC (plays the likely future out before big choices).
function createBot(info) {
  const P = /*P*/{ g1: 1.5, g2: 2.5, d0: 8, rich: 0.4, lam: 0.7, rlam: 0.6, wait: 0.08, pat: 0.05, bid: 0.12, brw: 90, bneed: 0.9, rep: 0.5, tkf: 0.5, twv: 1, hyp: 1, minv: 0 }/*P*/;
  const Q = /*Q*/{ on: 0, k: 4, hor: 40, every: 1, from: 0, to: 60, edge: 0.0 }/*Q*/;
  const L = 64, HEAD = 20, SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4;
  const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5];
  const COST = [], SUM = []; // [type * 8 + level]
  for (let t = 0; t < 5; t++) { let s = 0; for (let v = 0; v < 8; v++) { const c = Math.floor(BASE[t] * v * (0.7 + 0.3 * v)); COST.push(c); s += c; SUM.push(s); } }
  const n1 = [], n2 = [], w2 = [], D = new Uint8Array(L * L);
  for (let a = 0; a < L; a++) { const p = [], q = [], r = []; for (let b = 0; b < L; b++) { const d = Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))); D[a * L + b] = d; if (d === 1) p.push(b); if (d <= 2) { q.push(b); r.push(1 / (1 + d)); } } n1.push(Uint8Array.from(p)); n2.push(Uint8Array.from(q)); w2.push(Float64Array.from(r)); }

  // ---------- BOOKS ----------
  // S is a complete city. own: 0 nobody, 1 me, 2 rival. Pairs are [me, rival].
  const S = { own: new Uint8Array(L), type: new Uint8Array(L), lev: new Uint8Array(L), lock: new Uint8Array(L), cash: [0, 0], debt: [0, 0], price: [1, 1], hype: [0, 0], n: [1, 1], left: 120, ev: 0, evLot: 0, evIn: 0, evLeft: 0 };
  const terr = new Uint8Array(L), pop = new Float64Array(L), land = new Float64Array(L), rent = new Float64Array(L), ground = [];
  const own = S.own, type = S.type, lev = S.lev, lock = S.lock;
  let rCash = 150, rDebt = 0, before = null; // the rival's purse is hidden: keep an estimate
  function read(o) {
    for (let l = 0; l < L; l++) { const k = HEAD + l * 8; own[l] = o[k] === 1 ? 1 : o[k] === -1 ? 2 : 0; type[l] = o[k + 1]; lev[l] = o[k + 2]; pop[l] = o[k + 3]; land[l] = o[k + 4]; terr[l] = o[k + 5]; lock[l] = o[k + 6]; }
    if (!ground.length) for (let l = 0; l < L; l++) if (!terr[l]) { ground.push(l); rent[l] = 0.05; for (const n of n1[l]) if (terr[n] === 2) rent[l] = 0.0675; }
    S.left = o[1]; S.cash[0] = o[2]; S.debt[0] = o[3]; S.price[0] = o[4]; S.price[1] = o[5]; S.hype[0] = o[6]; S.hype[1] = o[7]; S.n[0] = o[11]; S.n[1] = o[12];
    S.ev = o[13]; S.evLot = o[14]; S.evIn = o[15]; S.evLeft = o[16];
    // rival purse: yesterday's purse, minus what visibly changed hands, plus yesterday's income
    let e = 0, t2 = 0; for (let l = 0; l < L; l++) if (own[l] === 2) { e += o[HEAD + l * 8 + 7]; if (type[l] === FACTORY) t2 += 3 * lev[l]; else if (type[l] === SHOP) t2 -= lev[l]; }
    if (t2 > 0) e += 2.2 * Math.sqrt(t2);
    if (before) { for (let l = 0; l < L; l++) { const a = before.own[l], b = own[l];
      if (b === 2 && a === 0) rCash -= Math.floor(land[l] * (1 + 0.07 * before.n)) + COST[type[l] * 8 + 1];
      else if (b === 2 && a === 2 && lev[l] > before.lev[l]) rCash -= COST[type[l] * 8 + lev[l]];
      else if (b === 2 && a === 1) rCash -= before.take[l]; else if (b === 1 && a === 2) rCash += Math.floor(before.take[l] * 0.6);
      else if (b === 0 && a === 2) rCash += Math.floor(before.val[l] * 0.8); }
      if (S.hype[1] >= 7 && before.hype === 0) rCash -= 20 + 5 * before.n;
      if (rCash < 0) { rDebt += 20 - rCash; rCash = 20; } rCash += e - rDebt * 0.018; }
    before = { own: own.slice(), lev: lev.slice(), n: S.n[1], hype: S.hype[1], take: new Float64Array(L), val: new Float64Array(L) };
    for (let l = 0; l < L; l++) if (own[l]) { before.val[l] = asset(l); before.take[l] = Math.floor(before.val[l] * 2.1 + Math.max(0, o[HEAD + l * 8 + 7]) * 12); }
    S.cash[1] = rCash; S.debt[1] = rDebt;
  }
  const asset = (l) => land[l] + 0.75 * SUM[type[l] * 8 + lev[l]];

  // ---------- APPRAISER ----------
  // The balance sheet of a city: per cell its custom and both moguls' pull, plus totals.
  const cust = new Float64Array(L), pull = [new Float64Array(L), new Float64Array(L)], smog = new Uint8Array(L), li = new Float64Array(L);
  const A = [0, 0], E = [0, 0], R = [0, 0], H = [0, 0], sup = [0, 0], need = [0, 0], lv = [0, 0]; let towers = 0, evL = 0, evK = 1;
  const SMOG = [1, 0.86, 0.72, 0.58, 0.44, 0.44, 0.44, 0.44, 0.44];
  const mar = (i, s, q) => MARGIN[S.price[i]] * (0.6 + 0.4 * (q > 0 ? (s < q ? s / q : 1) : 0));
  const extra = (s, q) => s > q ? 2.2 * Math.sqrt(s - q) : 0;
  function balance(h0, h1, ev) { // fills everything above for city S; E = daily income before interest
    const p0 = pull[0], p1 = pull[1]; p0.fill(0); p1.fill(0); smog.fill(0); towers = 0; evL = ev ? S.evLot : -1; evK = ev === 1 ? 2 : 0.35;
    A[0] = ATTR[S.price[0]] * (h0 ? 1.6 : 1); A[1] = ATTR[S.price[1]] * (h1 ? 1.6 : 1); R[0] = R[1] = H[0] = H[1] = sup[0] = sup[1] = need[0] = need[1] = lv[0] = lv[1] = 0;
    for (let g = 0; g < ground.length; g++) { const l = ground[g], o = own[l]; if (!o) continue; const i = o - 1, t = type[l], v = lev[l]; lv[i] += v;
      if (t === SHOP) { need[i] += v; const w = v * A[i], N = n2[l], W = w2[l], p = pull[i]; for (let k = 0; k < N.length; k++) p[N[k]] += w * W[k]; }
      else if (t === FACTORY) { sup[i] += 3 * v; const N = n1[l]; for (let k = 0; k < N.length; k++) smog[N[k]]++; } else if (t === TOWER) towers++; }
    for (let g = 0; g < ground.length; g++) { const c = ground[g]; let r = pop[c]; const h = type[c] === HOUSE; if (h) r += 38 * lev[c]; r *= SMOG[smog[c]]; if (ev && D[c * L + evL] <= 2) r *= evK; cust[c] = r; if (h) H[own[c] - 1] += r * rent[c];
      const x = r / (1.2 + p0[c] + p1[c]); R[0] += x * p0[c]; R[1] += x * p1[c]; }
    for (let i = 0; i < 2; i++) E[i] = R[i] * 0.085 * mar(i, sup[i], need[i]) + H[i] - lv[i] * 0.7 + extra(sup[i], need[i]);
    if (towers) towerPay();
  }
  function towerPay() { // the rare case: landmarks need the income of each neighbour
    const m = [0.085 * mar(0, sup[0], need[0]), 0.085 * mar(1, sup[1], need[1])];
    for (let g = 0; g < ground.length; g++) { const l = ground[g]; if (type[l] !== TOWER) continue; const o = own[l]; let s = 0; const N = n1[l];
      for (let k = 0; k < N.length; k++) { const b = N[k]; if (own[b] !== o) continue; if (type[b] === HOUSE) s += cust[b] * rent[b]; else if (type[b] === SHOP) { let x = 0; const M = n2[b], W = w2[b]; for (let j = 0; j < M.length; j++) { const c = M[j]; x += cust[c] * W[j] / (1.2 + pull[0][c] + pull[1][c]); } s += x * lev[b] * A[o - 1] * m[o - 1]; } }
      E[o - 1] += s * 0.16 * lev[l]; }
  }
  // Income of both sides if lot l became (o, t, v). Exact; result in X.
  const X = [0, 0];
  function change(l, o, t, v) {
    const o0 = own[l], t0 = type[l], v0 = lev[l];
    if (towers || t === TOWER) { const e0 = E[0], e1 = E[1]; own[l] = o; type[l] = t; lev[l] = v; balance(0, 0, 0); X[0] = E[0]; X[1] = E[1]; own[l] = o0; type[l] = t0; lev[l] = v0; stale = true; E[0] = e0; E[1] = e1; return; }
    let r0 = R[0], r1 = R[1], h0 = H[0], h1 = H[1], s0 = sup[0], s1 = sup[1], q0 = need[0], q1 = need[1], l0 = lv[0], l1 = lv[1], a0 = 0, a1 = 0, ds = 0;
    if (o0 === 1) l0 -= v0; else if (o0 === 2) l1 -= v0; if (o === 1) l0 += v; else if (o === 2) l1 += v;
    if (t0 === SHOP) { if (o0 === 1) { q0 -= v0; a0 -= v0 * A[0]; } else { q1 -= v0; a1 -= v0 * A[1]; } } else if (t0 === FACTORY) { ds--; if (o0 === 1) s0 -= 3 * v0; else s1 -= 3 * v0; }
    if (t === SHOP) { if (o === 1) { q0 += v; a0 += v * A[0]; } else { q1 += v; a1 += v * A[1]; } } else if (t === FACTORY) { ds++; if (o === 1) s0 += 3 * v; else s1 += 3 * v; }
    const p0 = pull[0], p1 = pull[1], shop = a0 !== 0 || a1 !== 0;
    if (shop || ds) { const N = n2[l], W = w2[l]; for (let k = 0; k < N.length; k++) { const c = N[k]; if (terr[c] || c === l) continue; const w = W[k]; if (!shop && w < 0.4) continue; const u = cust[c], x = p0[c], y = p1[c], z = u / (1.2 + x + y); r0 -= z * x; r1 -= z * y;
      let nu = u; if (ds && w > 0.4) { nu = u * SMOG[smog[c] + ds] / SMOG[smog[c]]; if (type[c] === HOUSE) { if (own[c] === 1) h0 += (nu - u) * rent[c]; else h1 += (nu - u) * rent[c]; } }
      const nx = x + a0 * w, ny = y + a1 * w, nz = nu / (1.2 + nx + ny); r0 += nz * nx; r1 += nz * ny; } }
    { const u = cust[l], x = p0[l], y = p1[l], z = u / (1.2 + x + y); r0 -= z * x; r1 -= z * y; const nu = (pop[l] + (t === HOUSE ? 38 * v : 0)) * SMOG[smog[l]], nx = x + a0, ny = y + a1, nz = nu / (1.2 + nx + ny); r0 += nz * nx; r1 += nz * ny;
      if (t0 === HOUSE) { if (o0 === 1) h0 -= u * rent[l]; else h1 -= u * rent[l]; } if (t === HOUSE) { if (o === 1) h0 += nu * rent[l]; else h1 += nu * rent[l]; } }
    X[0] = r0 * 0.085 * mar(0, s0, q0) + h0 - l0 * 0.7 + extra(s0, q0); X[1] = r1 * 0.085 * mar(1, s1, q1) + h1 - l1 * 0.7 + extra(s1, q1);
  }
  let stale = false;

  // ---------- the price of time ----------
  // G(d): what a coin in hand is worth on the last evening with d days left to grow. F(d): what a coin a day is worth.
  const G = new Float64Array(130), F = new Float64Array(130);
  for (let d = 0; d < 130; d++) { const x = Math.max(0, d - P.d0) / 100; G[d] = 1 + P.g1 * x + P.g2 * x * x; F[d] = d ? F[d - 1] + G[d - 1] : 0; }

  // ---------- STEWARD ----------
  // Orders are [op, lot, type, amount]. think(i) picks one for mogul i of city S; needs balance(0,0,0) done. top collects the runners-up.
  let top = null; const PASS = [0, 0, 0, 0];
  function think(i, e0, e1) {
    const j = 1 - i, d = S.left, cash = S.cash[i], me = i + 1, earn = Math.max(1, (i ? e1 : e0) - S.debt[i] * 0.018), n = S.n[i];
    const scarce = 1 / (1 + P.rich * cash / (60 + 6 * earn)); // when coins pile up they are cheap and days are dear
    const g = 1 + (G[d] - 1) * scarce, f = d + (F[d] - d) * scarce, rg = P.lam * (1 + (G[d] - 1) * P.rlam), rf = P.lam * (d + (F[d] - d) * P.rlam);
    const mine0 = i ? e1 : e0, his0 = i ? e0 : e1;
    const gain = () => (X[i] - mine0) * f - (X[j] - his0) * rf;
    let as = 0; for (let k = 0; k < ground.length; k++) if (own[ground[k]] === me) as += asset(ground[k]);
    const credit = Math.floor(0.6 * as + 40 - S.debt[i]), reach = cash + earn * 12 + Math.max(0, credit);
    let bv = P.minv, best = PASS, bc = 0, wv = 0, wc = 0;
    const offer = (v, c, op, l, t, a) => { if (c <= cash) { if (top && v > 0) top.push([v, op, l, t, a, c]); if (v > bv) { bv = v; best = [op, l, t, a]; bc = c; } } else { const w = (c - cash) / earn, u = v * (1 - P.wait * w); if (w < 12 && u > wv) { wv = u; wc = c; } } };
    const lk = 1 + 0.07 * n;
    for (let q = 0; q < ground.length; q++) { const l = ground[q], o = own[l];
      if (o === 0) { const lc = Math.floor(land[l] * lk); if (lc + 40 > reach) continue; const N = n2[l], M = n1[l]; let near = 0, mine = 0; for (let k = 0; k < N.length; k++) if (own[N[k]] === me) near++; for (let k = 0; k < M.length; k++) if (own[M[k]] === me && type[M[k]] !== TOWER) mine++;
        for (let t = 1; t <= 4; t++) { if (t === TOWER && mine < 4 || t === HOUSE && !near) continue; const b = COST[t * 8 + 1], c = lc + b; if (c > reach) continue; change(l, me, t, 1); offer(gain() + land[l] + 0.75 * b - c * g, c, 1, l, t, Math.max(1, Math.floor(c * P.bid))); } }
      else if (o === me) { if (lev[l] < 5) { const c = COST[type[l] * 8 + lev[l] + 1]; if (c > reach) continue; change(l, me, type[l], lev[l] + 1); offer(gain() + 0.75 * c - c * g, c, 2, l, 0, 0); } }
      else if (lock[l] === 0 && P.tkf > 0) { const a = asset(l), c = Math.floor(a * 2.1 + Math.max(0, lotPay(l)) * 12); if (c > reach) continue; change(l, me, type[l], lev[l]); offer((gain() + a - c * g - Math.floor(c * 0.6) * rg + a * P.lam) * P.tkf, c, 4, l, 0, 0); } }
    if (stale) { balance(0, 0, 0); stale = false; }
    if (!towers) { const p = S.price[i]; for (let k = 0; k < 3; k++) if (k !== p) { S.price[i] = k; const e = [E[0], E[1]]; balance(0, 0, 0); X[0] = E[0]; X[1] = E[1]; S.price[i] = p; stale = true; offer(gain(), 0, 5, 0, k, 0); } }
    if (!S.hype[i] && cash >= 20 + 5 * n) { const ev = S.ev && S.evIn === 0 ? S.ev : 0; if (ev || stale) balance(0, 0, ev); const a = E[i], b = E[j]; balance(i === 0, i === 1, ev); stale = true; const k = Math.min(8, d); offer(((E[i] - a) * k * g - (E[j] - b) * k * rg) * P.hyp - (20 + 5 * n) * g, 20 + 5 * n, 8, 0, 0, 0); }
    if (stale) { balance(0, 0, 0); stale = false; }
    if (wc && d > P.brw && credit >= 20 && wv > bv && wc - cash > earn * P.bneed) { if (top) top.push([wv, 6, 0, 0, credit, 0]); return [6, 0, 0, credit]; }
    if (S.debt[i] > 0 && cash > 5 && (d <= P.brw || bv <= P.minv)) { const a = Math.min(S.debt[i], Math.floor(cash)), v = a * 0.018 * d * P.rep; if (v > bv) return [7, 0, 0, a]; }
    if (wc && d > 3 && bc > 0 && bv < wv * P.pat * bc / earn) return PASS; // patience: the better thing is worth the wait
    if (best[0] === 1) best[3] = Math.min(best[3], Math.floor(cash - bc));
    return best;
  }
  function lotPay(l) { // what one lot earns today (no events, no hype)
    const o = own[l] - 1, t = type[l], v = lev[l]; if (t === HOUSE) return cust[l] * rent[l] - 0.7 * v; if (t !== SHOP) return -0.7 * v;
    let x = 0; const N = n2[l], W = w2[l], p0 = pull[0], p1 = pull[1]; for (let k = 0; k < N.length; k++) { const c = N[k]; if (!terr[c]) x += cust[c] * W[k] / (1.2 + p0[c] + p1[c]); }
    return x * v * A[o] * 0.085 * mar(o, sup[o], need[o]) - 0.7 * v;
  }
  function decide() { stale = false; balance(0, 0, 0); return think(0, E[0], E[1]); }
  return { act(o) { read(o); return decide(); }, peek: { S, X, E, balance, change, think } };
}
