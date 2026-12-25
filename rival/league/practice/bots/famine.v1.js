// FAMINE, the starver. Wealth is only a weapon: every order is scored by what it gives me PLUS what it takes from the rival,
// so price wars, stolen customers and hostile takeovers are ordinary purchases, and the rival's empty purse makes them cheaper.
// Layers: READER (observation -> both ledgers), VALUER (exact city economy, worth of an empire), DECIDER (one order), PLANNER (short what-if futures).
function createBot(info) {
  /*P*/const P = { a1: 0.88719, a2: 10.078, g: 0.57098, k0: 286.03, k1: 10.742, col: 0.27752, greed: 1, late: 0, seize: 1, strike: 0, war: 1, spoil: 1, wait: 0.92938, bid: 0.45342, top: 5, deep: 8, lg: 1, lk: 1, lc: 1, edge: 0 };/*P*/
  // ---------- rules ----------
  const L = 64, DAYS = 120, HEAD = 20, SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4, MAXLV = 5;
  const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5], SM = [1, 0.86, 0.72, 0.58, 0.44, 0.44, 0.44, 0.44, 0.44];
  const COST = [], SUNK = []; for (let t = 0; t < 5; t++) { const c = [0], r = [0]; for (let i = 1; i <= 5; i++) { c.push(Math.floor(BASE[t] * i * (0.7 + 0.3 * i))); r.push(r[i - 1] + c[i]); } c.push(1e9); COST.push(c); SUNK.push(r); }
  const R1 = [], R2 = [], F2 = [];
  for (let a = 0; a < L; a++) { const n1 = [], n2 = [], f = []; for (let b = 0; b < L; b++) { const d = Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))); if (d === 1) n1.push(b); if (d <= 2) { n2.push(b); f.push(1 / (1 + d)); } } R1.push(n1); R2.push(n2); F2.push(f); }

  // ---------- a position: side 0 = me, 1 = rival ----------
  const pop = new Float64Array(L), land = new Float64Array(L), ter = new Uint8Array(L), park = new Float64Array(L).fill(1);
  const blank = () => ({ own: new Int8Array(L).fill(-1), typ: new Uint8Array(L), lev: new Uint8Array(L), lock: new Uint8Array(L), cash: [150, 150], debt: [0, 0], price: [1, 1], hype: [0, 0], owned: [1, 1], assets: [0, 0], T: DAYS });
  const S = blank(), W = blank();
  function copy(d, s) { d.own.set(s.own); d.typ.set(s.typ); d.lev.set(s.lev); d.lock.set(s.lock); for (let i = 0; i < 2; i++) { d.cash[i] = s.cash[i]; d.debt[i] = s.debt[i]; d.price[i] = s.price[i]; d.hype[i] = s.hype[i]; d.owned[i] = s.owned[i]; d.assets[i] = s.assets[i]; } d.T = s.T; }
  const worthOf = (X, l) => land[l] + 0.75 * SUNK[X.typ[l]][X.lev[l]];

  // ---------- READER ----------
  const inc = new Float64Array(L), news = { type: 0, lot: 0, at: 0, end: 0, day: 0 }; let started = false;
  const seizeCost = (X, l, y) => Math.floor(worthOf(X, l) * 2.1 + (y > 0 ? y : 0) * 12);
  function read(o) {
    const first = !started;
    if (!first) { // the rival's purse is hidden, but every order he gives shows: keep his books for him
      let c = S.cash[1]; const n = S.owned[1];
      for (let l = 0; l < L; l++) { const k = HEAD + l * 8, w = o[k] === 1 ? 0 : o[k] === -1 ? 1 : -1, t = o[k + 1], v = o[k + 2], was = S.own[l];
        if (w === 1 && was === 1) { if (v > S.lev[l]) c -= COST[t][v]; }
        else if (w === 1 && was === -1) c -= Math.floor(land[l] * (1 + 0.07 * n)) + COST[t][1];
        else if (w === 1) c -= seizeCost(S, l, inc[l]);
        else if (w === 0 && was === 1) c += Math.floor(0.6 * seizeCost(S, l, inc[l]));
        else if (was === 1) c += Math.floor(worthOf(S, l) * 0.8); }
      if (o[7] === 7 && S.hype[1] === 0) c -= 20 + 5 * n;
      S.cash[1] = c;
    }
    const live = news.type > 0 && news.day >= news.at && news.day < news.end, ty = news.type, at = news.lot, h0 = S.hype[0] + o[6] > 0, h1 = S.hype[1] + o[7] > 0;
    S.T = o[1]; S.cash[0] = o[2]; S.debt[0] = o[3]; for (let i = 0; i < 2; i++) { S.price[i] = o[4 + i]; S.hype[i] = o[6 + i]; S.owned[i] = o[11 + i]; } S.assets[0] = o[10]; S.assets[1] = o[9];
    news.day = o[0]; news.type = o[13]; news.lot = o[14]; news.at = o[0] + o[15]; news.end = o[0] + o[16];
    for (let l = 0; l < L; l++) { const k = HEAD + l * 8; S.own[l] = o[k] === 1 ? 0 : o[k] === -1 ? 1 : -1; S.typ[l] = o[k + 1]; S.lev[l] = o[k + 2]; pop[l] = o[k + 3]; land[l] = o[k + 4]; ter[l] = o[k + 5]; S.lock[l] = o[k + 6]; inc[l] = o[k + 7]; }
    if (first) { started = true; for (let l = 0; l < L; l++) for (const n of R1[l]) if (ter[n] === 2) park[l] = 1.35; return; }
    survey(S, live ? ty : 0, at, h0 ? 1.6 : 1, h1 ? 1.6 : 1); S.cash[1] += E[1] - 0.018 * S.debt[1]; // last night's takings, news included
    if (S.cash[1] < 0) { S.debt[1] += 30 - S.cash[1]; S.cash[1] = 30; } // he must have borrowed
  }

  // ---------- VALUER: the exact economy ----------
  const U = [new Float64Array(L), new Float64Array(L)], K = [new Float64Array(L), new Float64Array(L)];
  const smog = new Uint8Array(L), res = new Float64Array(L), den = new Float64Array(L), q = new Float64Array(L), gross = new Float64Array(L);
  const sup = [0, 0], need = [0, 0], up = [0, 0], sales = [0, 0], rent = [0, 0], E = [0, 0], A = [1, 1], M = [1, 1];
  function boost(X, l, o) { let g = 0; const n = R1[l]; for (let i = 0; i < n.length; i++) { const m = n[i]; if (X.typ[m] === TOWER && X.own[m] === o) g += X.lev[m]; } return 1 + 0.16 * g; }
  const ledger = (s, m, h, u, su, ne) => { const f = ne > 0 ? (su < ne ? su / ne : 1) : 0, x = su - ne; return s * m * (0.6 + 0.4 * f) + h - u + (x > 0 ? 2.2 * Math.sqrt(x) : 0); };
  function survey(X, ev, evLot, h0, h1) { // everything about today's city; daily earnings before interest -> E
    const own = X.own, typ = X.typ, lev = X.lev; let tower = false;
    for (let i = 0; i < 2; i++) { U[i].fill(0); K[i].fill(0); sup[i] = need[i] = up[i] = sales[i] = rent[i] = 0; } smog.fill(0);
    A[0] = ATTR[X.price[0]] * h0; A[1] = ATTR[X.price[1]] * h1; M[0] = A[0] * 0.085 * MARGIN[X.price[0]]; M[1] = A[1] * 0.085 * MARGIN[X.price[1]];
    for (let l = 0; l < L; l++) { const t = typ[l]; if (t === FACTORY) { const r = R1[l]; for (let i = 0; i < r.length; i++) smog[r[i]]++; } else if (t === TOWER) tower = true; }
    for (let l = 0; l < L; l++) {
      res[l] = ter[l] ? 0 : (pop[l] + (typ[l] === HOUSE ? 38 * lev[l] : 0)) * SM[smog[l]];
      const o = own[l]; if (o < 0) continue; const t = typ[l], v = lev[l], b = tower && t !== TOWER ? boost(X, l, o) : 1; up[o] += 0.7 * v * (0.5 + 0.5 * b);
      if (t === SHOP) { const r = R2[l], f = F2[l], u = U[o], k = K[o], vb = v * b; need[o] += v; for (let i = 0; i < r.length; i++) { const c = r[i], x = f[i]; u[c] += v * x; k[c] += vb * x; } }
      else if (t === FACTORY) sup[o] += 3 * v;
    }
    if (ev) { const r = R2[evLot]; for (let i = 0; i < r.length; i++) res[r[i]] *= ev === 1 ? 2 : 0.35; }
    const U0 = U[0], U1 = U[1], K0 = K[0], K1 = K[1]; let s0 = 0, s1 = 0;
    for (let c = 0; c < L; c++) { const d = 1.2 + A[0] * U0[c] + A[1] * U1[c], x = res[c] / d; den[c] = d; q[c] = x; s0 += x * K0[c]; s1 += x * K1[c];
      if (typ[c] === HOUSE) rent[own[c]] += res[c] * 0.05 * park[c] * (tower ? boost(X, c, own[c]) : 1); }
    sales[0] = s0; sales[1] = s1;
    for (let i = 0; i < 2; i++) E[i] = ledger(sales[i], M[i], rent[i], up[i], sup[i], need[i]);
  }
  function sales1(l, v) { let s = 0; const r = R2[l], f = F2[l]; for (let i = 0; i < r.length; i++) s += q[r[i]] * f[i]; return s * v; }
  function tills(X) { // what every single lot takes in, before upkeep
    for (let i = 0; i < 2; i++) mf[i] = M[i] * (0.6 + 0.4 * (need[i] > 0 ? Math.min(1, sup[i] / need[i]) : 0));
    for (let l = 0; l < L; l++) { const o = X.own[l], t = X.typ[l]; gross[l] = o < 0 ? 0 : t === SHOP ? sales1(l, X.lev[l]) * mf[o] : t === HOUSE ? res[l] * 0.05 * park[l] : 0; }
  }
  const mf = [0, 0];
  const around = (X, l, o) => { let g = 0; const n = R1[l]; for (let i = 0; i < n.length; i++) { const m = n[i]; if (X.own[m] === o && X.typ[m] !== TOWER) g += gross[m] - 0.35 * X.lev[m]; } return 0.16 * g; };

  // Money early buys growth: a coin is worth 1 + mu today and exactly 1 on the last day. G = worth of one coin a day until the end.
  let mu = 1, G = 0, greedNow = 1; const Kc = [100, 100];
  function season(T) { const x = T / DAYS; mu = P.a1 * x + P.a2 * x * x * x; G = P.g * T * (1 + P.a1 * x / 2 + P.a2 * x * x * x / 4); if (G < T) G = T; greedNow = P.greed + P.late * (1 - x); }
  const purse = (c, i) => c + (c > 0 ? mu * c * Kc[i] / (Kc[i] + c) : mu * c);
  const empire = (X, i) => purse(X.cash[i], i) + X.assets[i] * (1 + P.col * mu) + E[i] * G - X.debt[i] * (1 + 0.018 * G);
  const thirst = () => { for (let i = 0; i < 2; i++) Kc[i] = P.k0 + P.k1 * (E[i] > 0 ? E[i] : 0); };

  // ---------- DECIDER: best single order for side i of position X. With `all`, every offer is kept for the planner ----------
  const pick = { w: 0, op: 0, lot: 0, type: 0, amount: 0, price: 0, bid: 0 }; let all = null;
  function decide(X, i, atHome) {
    const j = 1 - i, own = X.own, typ = X.typ, lev = X.lev, cash = X.cash[i], purse0 = purse(cash, i), purseJ = purse(X.cash[j], j), av = 1 + P.col * mu;
    const greed = i === 0 ? greedNow : 1, Ei = E[i], Ej = E[j], daily = Math.max(0.5, Ei - 0.018 * X.debt[i]), mult = 1 + 0.07 * X.owned[i], Ki = K[i], Kj = K[j], Ai = A[i], Aj = A[j];
    const supI = sup[i], needI = need[i], supJ = sup[j], needJ = need[j]; let bestNeed = false; pick.w = 0; pick.op = 0;
    const offer = (op, lot, type, price, da, dI, dJ, give, daJ, days) => {
      const g = days ? days * (1 + mu) : op === 5 ? G * P.war : G; let v = purse(cash - price, i) - purse0 + da * av + dI * g - greed * (dJ * g * (op < 3 ? P.spoil : 1) + (give ? purse(X.cash[j] + give, j) - purseJ + daJ * av : 0));
      if (v <= 0) return; const raw = v; let late = false;
      if (price > cash) { late = true; const wt = Math.ceil((price - cash) / daily); if (wt >= X.T || wt > 40) return; for (let z = 0; z < wt; z++) v *= P.wait; }
      if (v > pick.w) { pick.w = v; pick.op = op; pick.lot = lot; pick.type = type; pick.price = price; pick.bid = raw; bestNeed = late; }
      if (all && !late) all.push({ w: v, raw, op, lot, type, amount: 0, price });
    };
    for (let l = 0; l < L; l++) {
      if (ter[l]) continue; const o = own[l]; if (o === j && X.lock[l]) continue; const t0 = typ[l], v = lev[l];
      if (o !== j) { if (v >= MAXLV) continue; const lc = o < 0 ? Math.floor(land[l] * mult) : 0, ld = o < 0 ? land[l] : 0, b = boost(X, l, i), op = o < 0 ? 1 : 2, uk = 0.7 * (0.5 + 0.5 * b);
        for (let t = o < 0 ? 1 : t0; t <= (o < 0 ? 4 : t0); t++) { const cst = COST[t][v + 1], price = lc + cst, da = ld + 0.75 * cst; let sI = sales[i], sJ = sales[j], hI = rent[i], hJ = rent[j], nI = needI, uI = supI, extra = 0, u = up[i] + uk;
          if (t === SHOP) { const r = R2[l], f = F2[l]; nI++; for (let z = 0; z < r.length; z++) { const c = r[z], x = f[z], n = res[c] / (den[c] + Ai * x), dq = n - q[c]; sI += dq * Ki[c] + n * x * b; sJ += dq * Kj[c]; } }
          else if (t === HOUSE) { const dr = 38 * SM[smog[l]], dq = dr / den[l]; sI += dq * Ki[l]; sJ += dq * Kj[l]; hI += 0.05 * park[l] * b * (v ? dr : res[l] + dr); }
          else if (t === FACTORY) { uI += 3; if (!v) { const r = R1[l]; for (let z = 0; z < r.length; z++) { const c = r[z], s = smog[c]; if (s >= 4 || res[c] === 0) continue; const dr = res[c] * (SM[s + 1] / SM[s] - 1), dq = dr / den[c]; sI += dq * Ki[c]; sJ += dq * Kj[c]; if (typ[c] === HOUSE) { if (own[c] === i) hI += dr * 0.05 * park[c]; else hJ += dr * 0.05 * park[c]; } } } }
          else { extra = around(X, l, i); u = up[i] + 0.7; }
          offer(op, l, t, price, da, ledger(sI, M[i], hI, u, uI, nI) + extra - Ei, t === TOWER ? 0 : ledger(sJ, M[j], hJ, up[j], supJ, needJ) - Ej, 0, 0, 0); } }
      else { const a = worthOf(X, l), y = atHome ? inc[l] : t0 === TOWER ? v * around(X, l, j) - 0.7 * v : gross[l] - 0.7 * v, price = seizeCost(X, l, y); if (price > cash * 1.5 + 200) continue;
        const bi = boost(X, l, i), bj = boost(X, l, j); let sI = sales[i], sJ = sales[j], hI = rent[i], hJ = rent[j], nI = needI, nJ = needJ, uI = supI, uJ = supJ, xI = 0, xJ = 0;
        if (t0 === SHOP) { const r = R2[l], f = F2[l]; nI += v; nJ -= v; for (let z = 0; z < r.length; z++) { const c = r[z], x = f[z] * v, n = res[c] / (den[c] + (Ai - Aj) * x), dq = n - q[c]; sI += dq * Ki[c] + n * x * bi; sJ += dq * Kj[c] - n * x * bj; } }
        else if (t0 === HOUSE) { hI += gross[l] * bi; hJ -= gross[l] * bj; } else if (t0 === FACTORY) { uI += 3 * v; uJ -= 3 * v; } else { xI = v * around(X, l, i); xJ = -v * around(X, l, j); }
        // A conquest lasts only until he can afford to take it back, so strike when his purse is empty.
        const back = 1 - (X.cash[j] + 0.6 * price + 12 * Ej) / price, keep = P.seize + (back > 0 ? P.strike * back : 0);
        offer(4, l, t0, price, a, keep * (ledger(sI, M[i], hI, up[i] + 0.7 * v, uI, nI) + xI - Ei), keep * (ledger(sJ, M[j], hJ, up[j] - 0.7 * v, uJ, nJ) + xJ - Ej), Math.floor(0.6 * price), -a, 0); }
    }
    const tariff = (a, m, op, type, price, days) => { let sI = 0, sJ = 0; const u = U[i]; for (let c = 0; c < L; c++) { const n = res[c] / (den[c] + (a - Ai) * u[c]); sI += n * Ki[c]; sJ += n * Kj[c]; }
      offer(op, 0, type, price, 0, ledger(sI, m, rent[i], up[i], supI, needI) - Ei, ledger(sJ, M[j], rent[j], up[j], supJ, needJ) - Ej, 0, 0, days); };
    for (let p = 0; p < 3; p++) if (p !== X.price[i]) tariff(ATTR[p], ATTR[p] * 0.085 * MARGIN[p], 5, p, 0, 0);
    if (X.hype[i] === 0) tariff(Ai * 1.6, M[i] * 1.6, 8, 0, 20 + 5 * X.owned[i], X.T < 8 ? X.T : 8);
    const money = (op, x, v) => { if (v > 0) { if (all) all.push({ w: v, raw: v, op, lot: 0, type: 0, amount: x, price: 0 }); if (v > pick.w || (op === 6 && bestNeed)) { pick.w = v; pick.op = op; pick.amount = x; pick.price = 0; bestNeed = false; } } };
    const cr = Math.floor(0.6 * X.assets[i] + 40 - X.debt[i]); if (cr > 0) money(6, cr, purse(cash + cr, i) - purse0 - cr * (1 + 0.018 * G));
    const rp = Math.min(X.debt[i], Math.floor(cash)); if (rp > 0 && !bestNeed) money(7, rp, purse(cash - rp, i) - purse0 + rp * (1 + 0.018 * G));
    if (bestNeed) { pick.op = 0; }
  }

  // ---------- PLANNER: play each promising order forward a few days with both sides ordering greedily, then compare empires ----------
  function apply(X, i, a) {
    const l = a.lot, c = X.cash;
    if (a.op === 1) { if (X.own[l] >= 0) return; c[i] -= a.price; X.own[l] = i; X.typ[l] = a.type; X.lev[l] = 1; X.lock[l] = 12; X.owned[i]++; X.assets[i] += land[l] + 0.75 * COST[a.type][1]; }
    else if (a.op === 2) { if (X.own[l] !== i) return; c[i] -= a.price; X.lev[l]++; X.assets[i] += 0.75 * COST[X.typ[l]][X.lev[l]]; }
    else if (a.op === 4) { if (X.own[l] !== 1 - i) return; const w = worthOf(X, l); c[i] -= a.price; c[1 - i] += Math.floor(0.6 * a.price); X.own[l] = i; X.lock[l] = 12; X.owned[i]++; X.owned[1 - i]--; X.assets[i] += w; X.assets[1 - i] -= w; }
    else if (a.op === 5) X.price[i] = a.type;
    else if (a.op === 6) { c[i] += a.amount; X.debt[i] += a.amount; } else if (a.op === 7) { c[i] -= a.amount; X.debt[i] -= a.amount; }
    else if (a.op === 8) { c[i] -= a.price; X.hype[i] = 8; c[i] += a.lift; }
  }
  const mine = {}, his = {}; const hold = (d) => { d.op = pick.op; d.lot = pick.lot; d.type = pick.type; d.amount = pick.amount; d.price = pick.price; d.lift = pick.op === 8 ? pick.price + pick.w / (1 + mu) : 0; };
  function future(first, reply) {
    copy(W, S); const D = Math.min(P.deep, S.T);
    for (let d = 0; d < D; d++) {
      if (d === 0) { if (first.op === 8) first.lift = first.price + first.w / (1 + mu); apply(W, 1, reply); apply(W, 0, first); }
      else { decide(W, 0, false); hold(mine); decide(W, 1, false); hold(his); if (d & 1) { apply(W, 0, mine); apply(W, 1, his); } else { apply(W, 1, his); apply(W, 0, mine); } }
      survey(W, 0, 0, 1, 1); W.cash[0] += E[0] - 0.018 * W.debt[0]; W.cash[1] += E[1] - 0.018 * W.debt[1]; W.T--;
      for (let l = 0; l < L; l++) if (W.lock[l]) W.lock[l]--; for (let i = 0; i < 2; i++) if (W.hype[i]) W.hype[i]--;
      season(W.T); thirst(); if (d < D - 1) tills(W);
    }
    mu *= P.lc; G *= P.lg; Kc[0] *= P.lk; Kc[1] *= P.lk; return empire(W, 0) - greedNow * empire(W, 1);
  }
  function order() {
    survey(S, 0, 0, 1, 1); tills(S); season(S.T); thirst(); dbg[0] = E[0]; dbg[1] = E[1];
    if (P.deep < 1 || S.T < 1) { decide(S, 0, true); hold(mine); mine.raw = pick.bid; return mine; }
    decide(S, 1, true); hold(his); const reply = { ...his }; all = []; decide(S, 0, true); const list = all; all = null; hold(mine);
    const now = { ...mine, raw: pick.bid, w: pick.w }; list.push({ op: 0, lot: 0, type: 0, amount: 0, price: 0, w: now.op ? 0 : 1e9, raw: 0 });
    list.sort((a, b) => b.w - a.w); const m2 = mu; let best = list[0], bv = -1e18, base = 0;
    for (let k = 0; k < list.length && k <= P.top; k++) { const c = k === P.top ? list[list.length - 1] : list[k]; season(S.T); const v = future(c, reply); if (k === 0) { base = v; bv = v + P.edge * mu * 100; } else if (v > bv) { bv = v; best = c; } }
    mu = m2; return best;
  }
  const dbg = [0, 0];
  return { act(o) { read(o); const a = order(), spare = S.cash[0] - a.price; return [a.op, a.lot || 0, a.type || 0, a.op === 1 ? Math.max(0, Math.floor(Math.min(spare, P.bid * a.raw / (1 + mu)))) : a.amount || 0]; }, _dbg() { return { S, e0: dbg[0], e1: dbg[1] }; } };
}
