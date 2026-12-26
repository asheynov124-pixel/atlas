// MIRROR, the counterpuncher.  Three layers:
//   1. READING   obs -> board, plus a dossier on the rival (cash ledger, builder type, aggression)
//   2. VALUATION exact copy of the city's income rules; every order is priced in end-of-match money, for both moguls
//   3. DECISION  the dossier picks a plan (a set of tuned weights); the plan picks the order
/*PLANS*/
const PLANS = {
  opening: {"r":[0.0846,0.04,0.0503,0.0241,0.0233,0.0185,0],"rival":1.3434,"fade":0,"shop":-0.2098,"house":-0.5157,"factory":-0.5931,"tower":-0.2891,"take":-4.9906,"hype":0,"price":-0.5948,"borrow":-21.9224,"wait":0.1581,"bid":0.1477,"roi":0.4638,"hub":0.119,"cushion":0.2575,"minc":61.1187},
};
/*END*/
function createBot(info) {
  const plans = info.plans || PLANS;
  // ---------- rule constants ----------
  const L = 64, DAYS = 120, HEAD = 20, SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4;
  const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5];
  const cost = (t, lv) => Math.floor(BASE[t] * lv * (0.7 + 0.3 * lv));
  const COST = [], SUNK = [];
  for (let t = 0; t < 5; t++) { COST.push([0]); SUNK.push([0]); for (let v = 1; v < 7; v++) { COST[t].push(cost(t, v)); SUNK[t].push(SUNK[t][v - 1] + cost(t, v)); } }
  const R1 = [], R2 = [], W2 = [];
  for (let a = 0; a < L; a++) { const x = [], y = [], z = []; for (let b = 0; b < L; b++) { const d = Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))); if (d === 1) x.push(b); if (d <= 2) { y.push(b); z.push(1 / (1 + d)); } } R1.push(x); R2.push(y); W2.push(z); }

  // ---------- 1. READING ----------
  const own = new Int8Array(L), type = new Uint8Array(L), lev = new Uint8Array(L), terr = new Uint8Array(L), lock = new Uint8Array(L);
  const pop = new Float64Array(L), land = new Float64Array(L), inc = new Float64Array(L), evm = new Float64Array(L).fill(1);
  const B = { day: 0, left: 0, cash: 0, debt: 0, price: [1, 1], hype: [0, 0], owned: [1, 1], credit: 0, earn: 0 };
  const foe = { cash: 150, debt: 0, earn: 0, n: [0, 0, 0, 0, 0], ups: 0, takes: 0, hypes: 0, idle: 0, lands: 0 };
  let seen = false, lastEarn = 0;
  const asset = (l) => land[l] + 0.75 * SUNK[type[l]][lev[l]];
  const takeCost = (l) => Math.floor(asset(l) * 2.1 + Math.max(0, inc[l]) * 12);
  function read(o) {
    // rival ledger first: compare yesterday's board with today's
    if (seen) {
      let spent = 0, acted = false; seenOrder[0] = seenOrder[1] = seenOrder[2] = 0; const note = (a, b, c) => { seenOrder[0] = a; seenOrder[1] = b; seenOrder[2] = c; };
      for (let l = 0; l < L; l++) {
        const k = HEAD + l * 8, w = o[k];
        if (own[l] === 0 && w === -1) { spent += Math.floor(land[l] * (1 + 0.07 * B.owned[1])) + COST[o[k + 1]][1]; foe.n[o[k + 1]]++; foe.lands++; acted = true; note(1, l, o[k + 1]); }
        else if (own[l] === -1 && w === -1 && o[k + 2] > lev[l]) { spent += COST[type[l]][o[k + 2]]; foe.ups++; acted = true; note(2, l, 0); }
        else if (own[l] === 1 && w === -1) { spent += takeCost(l); foe.takes++; acted = true; note(4, l, 0); }
        else if (own[l] === -1 && w === 1) spent -= Math.floor(takeCost(l) * 0.6);
        else if (own[l] === -1 && w === 0) { spent -= Math.floor(asset(l) * 0.8); acted = true; }
      }
      if (o[7] > B.hype[1]) { spent += 20 + 5 * B.owned[1]; foe.hypes++; acted = true; note(8, 0, 0); }
      if (o[5] !== B.price[1]) { acted = true; note(5, 0, o[5]); }
      if (!acted) { foe.idle++; if (foe.debt > 0 && foe.cash > foe.debt * 0.5 && B.day > 30) { const x = Math.min(foe.debt, foe.cash); foe.debt -= x; foe.cash -= x; } }
      foe.cash -= spent;
      if (foe.cash < 0) { foe.debt -= foe.cash; foe.cash = 0; } // it must have borrowed
    }
    B.day = o[0]; B.left = o[1]; B.cash = o[2]; B.debt = o[3]; B.price[0] = o[4]; B.price[1] = o[5]; B.hype[0] = o[6]; B.hype[1] = o[7]; B.earn = o[8];
    B.owned[0] = o[11]; B.owned[1] = o[12]; B.credit = o[17];
    let fe = 0, fs = 0;
    for (let l = 0; l < L; l++) { const k = HEAD + l * 8; own[l] = o[k]; type[l] = o[k + 1]; lev[l] = o[k + 2]; pop[l] = o[k + 3]; land[l] = o[k + 4]; terr[l] = o[k + 5]; lock[l] = o[k + 6]; inc[l] = o[k + 7];
      if (own[l] < 0) { fe += inc[l]; if (type[l] === FACTORY) fs += 3 * lev[l]; else if (type[l] === SHOP) fs -= lev[l]; } }
    foe.earn = fe + (fs > 0 ? 2.2 * Math.sqrt(fs) : 0) - foe.debt * 0.018;
    if (seen) foe.cash += foe.earn;
    // an event is worth its days, spread over the days that matter
    if (o[13]) { const days = Math.min(o[16], B.left) - o[15], f = 1 + (o[13] === 1 ? 1 : -0.65) * Math.max(0, days) / Math.max(10, Math.min(40, B.left)); evm.fill(1); const r = R2[o[14]]; for (let i = 0; i < r.length; i++) evm[r[i]] = f; } else evm.fill(1);
    seen = true;
  }

  // ---------- 2. VALUATION ----------
  // per-cell and per-lot working tables; side 0 = me, 1 = rival
  const res = new Float64Array(L), tot = new Float64Array(L), wm = new Float64Array(L), wr = new Float64Array(L), raw = new Float64Array(L), base = new Float64Array(L), mulA = new Float64Array(L), mulB = new Float64Array(L), smog = new Uint8Array(L), park = new Uint8Array(L), shopRaw = new Float64Array(L);
  const M = [1, 1], sup = [0, 0], nd = [0, 0], att = [1, 1], gross = [0, 0], tw = [0, 0], out = [0, 0];
  const mar = (p, s, n) => MARGIN[p] * (0.6 + 0.4 * (n > 0 ? Math.min(1, s / n) : 0));
  const surplus = (x) => x > 0 ? 2.2 * Math.sqrt(x) : 0;
  function survey(p0, p1, h0, h1) { // full recount of both incomes; fills the tables
    sup[0] = sup[1] = nd[0] = nd[1] = 0; smog.fill(0); mulA.fill(1); mulB.fill(1); tot.fill(1.2); wm.fill(0); wr.fill(0); raw.fill(0);
    att[0] = ATTR[p0] * (h0 ? 1.6 : 1); att[1] = ATTR[p1] * (h1 ? 1.6 : 1);
    let up0 = 0, up1 = 0;
    for (let l = 0; l < L; l++) { const t = type[l]; if (!t) continue; const s = own[l] > 0 ? 0 : 1, v = lev[l]; if (s) up1 += v; else up0 += v;
      if (t === FACTORY) { sup[s] += 3 * v; const n = R1[l]; for (let i = 0; i < n.length; i++) smog[n[i]]++; } else if (t === SHOP) nd[s] += v;
      else if (t === TOWER) { const m = s ? mulB : mulA, n = R1[l]; for (let i = 0; i < n.length; i++) m[n[i]] += 0.16 * v; } }
    M[0] = mar(p0, sup[0], nd[0]); M[1] = mar(p1, sup[1], nd[1]);
    for (let l = 0; l < L; l++) if (type[l] === SHOP) { const s = own[l] > 0 ? 0 : 1, w = lev[l] * att[s], n = R2[l], z = W2[l]; const mu = s ? mulB[l] : mulA[l], q = s ? wr : wm; for (let i = 0; i < n.length; i++) { const x = w * z[i]; tot[n[i]] += x; q[n[i]] += x * mu; if (!s) raw[n[i]] += x; } }
    gross[0] = gross[1] = 0; let h0i = 0, h1i = 0;
    for (let c = 0; c < L; c++) { base[c] = 0; if (terr[c]) { res[c] = 0; continue; }
      const g = smog[c] > 4 ? 4 : smog[c]; const f = (1 - 0.14 * g) * evm[c]; const ho = type[c] === HOUSE; const x = (pop[c] + (ho ? 38 * lev[c] : 0)) * f; res[c] = x;
      if (ho) { base[c] = x * 0.05 * (park[c] ? 1.35 : 1); if (own[c] > 0) h0i += base[c] * mulA[c]; else h1i += base[c] * mulB[c]; }
      const k = x * 0.085 / tot[c]; gross[0] += k * wm[c]; gross[1] += k * wr[c]; }
    out[0] = gross[0] * M[0] + h0i - 0.7 * up0 + surplus(sup[0] - nd[0]);
    out[1] = gross[1] * M[1] + h1i - 0.7 * up1 + surplus(sup[1] - nd[1]);
  }
  function lotIncomes() { for (let l = 0; l < L; l++) if (type[l] === SHOP) { const s = own[l] > 0 ? 0 : 1, w = lev[l] * att[s], n = R2[l], z = W2[l]; let a = 0; for (let i = 0; i < n.length; i++) a += res[n[i]] * w * z[i] / tot[n[i]]; base[l] = a * 0.085 * M[s]; } }
  const d = [0, 0]; // change in daily income (me, rival) of the order being priced
  function dShop(l, dv) { // more shop levels of mine on lot l
    const n = R2[l], z = W2[l], w = dv * att[0], mu = mulA[l]; let g0 = 0, g1 = 0;
    for (let i = 0; i < n.length; i++) { const c = n[i], x = w * z[i], k = res[c] * 0.085, t0 = 1 / tot[c], t1 = 1 / (tot[c] + x); g0 += k * ((wm[c] + x * mu) * t1 - wm[c] * t0); g1 += k * wr[c] * (t1 - t0); }
    const m = mar(B.price[0], sup[0], nd[0] + dv); d[0] = (gross[0] + g0) * m - gross[0] * M[0] - 0.7 * dv + surplus(sup[0] - nd[0] - dv) - surplus(sup[0] - nd[0]); d[1] = g1 * M[1];
  }
  function dHouse(l, dv) { const x = 38 * dv * (1 - 0.14 * (smog[l] > 4 ? 4 : smog[l])) * evm[l], k = x * 0.085 / tot[l]; const rent = (type[l] === HOUSE ? x : res[l] + x) * 0.05 * (park[l] ? 1.35 : 1); d[0] = rent * mulA[l] + k * wm[l] * M[0] - 0.7 * dv; d[1] = k * wr[l] * M[1]; }
  function dFactory(l, dv, fresh) {
    const m = mar(B.price[0], sup[0] + 3 * dv, nd[0]); let g0 = 0, g1 = 0, h0 = 0, h1 = 0;
    if (fresh) { const n = R1[l]; for (let i = 0; i < n.length; i++) { const c = n[i]; if (terr[c] || smog[c] >= 4) continue; const f = 0.14 / (1 - 0.14 * smog[c]), k = res[c] * f * 0.085 / tot[c]; g0 -= k * wm[c]; g1 -= k * wr[c]; if (type[c] === HOUSE) { if (own[c] > 0) h0 -= base[c] * f * mulA[c]; else h1 -= base[c] * f * mulB[c]; } } }
    d[0] = (gross[0] + g0) * m - gross[0] * M[0] + h0 - 0.7 * dv + surplus(sup[0] + 3 * dv - nd[0]) - surplus(sup[0] - nd[0]); d[1] = g1 * M[1] + h1;
  }
  function dTower(l, dv) { const n = R1[l]; let g = 0; for (let i = 0; i < n.length; i++) if (own[n[i]] > 0 && type[n[i]] !== TOWER) g += base[n[i]] - 0.35 * lev[n[i]]; d[0] = 0.16 * dv * g - 0.7 * dv; d[1] = 0; }

  function dPosture(p, h) { // my price level / campaign changes how hard every shop of mine pulls
    const r = ATTR[p] * (h ? 1.6 : 1) / att[0]; let g0 = 0, g1 = 0;
    for (let c = 0; c < L; c++) if (raw[c] > 0) { const k = res[c] * 0.085, t = 1 / (tot[c] + raw[c] * (r - 1)), u = 1 / tot[c]; g0 += k * wm[c] * (r * t - u); g1 += k * wr[c] * (t - u); }
    d[0] = (gross[0] + g0) * mar(p, sup[0], nd[0]) - gross[0] * M[0]; d[1] = g1 * M[1];
  }
  function dTake(l) { // a rival lot changes hands
    const v = lev[l], t = type[l]; let s0 = sup[0], s1 = sup[1], n0 = nd[0], n1 = nd[1], g0 = gross[0], g1 = gross[1], x0 = -0.7 * v, x1 = 0.7 * v;
    if (t === HOUSE) { x0 += base[l] * mulA[l]; x1 -= base[l] * mulB[l]; }
    else if (t === FACTORY) { s0 += 3 * v; s1 -= 3 * v; }
    else if (t === TOWER) { const n = R1[l]; for (let i = 0; i < n.length; i++) { const q = n[i]; if (type[q] === TOWER || !type[q]) continue; const e = 0.16 * v * (base[q] - 0.35 * lev[q]); if (own[q] > 0) x0 += e; else x1 -= e; } }
    else { n0 += v; n1 -= v; const n = R2[l], z = W2[l], a = v * att[1], b = v * att[0]; for (let i = 0; i < n.length; i++) { const c = n[i], k = res[c] * 0.085, u = 1 / tot[c], w = 1 / (tot[c] + (b - a) * z[i]); g0 += k * ((wm[c] + b * z[i] * mulA[l]) * w - wm[c] * u); g1 += k * ((wr[c] - a * z[i] * mulB[l]) * w - wr[c] * u); } }
    d[0] = g0 * mar(B.price[0], s0, n0) - gross[0] * M[0] + x0 + surplus(s0 - n0) - surplus(sup[0] - nd[0]); d[1] = g1 * mar(B.price[1], s1, n1) - gross[1] * M[1] + x1 + surplus(s1 - n1) - surplus(sup[1] - nd[1]);
  }

  // the worth of a coin on each day (lam), and of a coin per day from that day on (ann), in end-of-match money
  let lam, ann, annF; const curveOf = new Map();
  const KNOT = [0, 12, 25, 40, 60, 80, 100, 120];
  function curves(P) { const h = curveOf.get(P); if (h) { lam = h[0]; ann = h[1]; annF = h[2]; return; } lam = new Float64Array(DAYS + 2); ann = new Float64Array(DAYS + 2); annF = new Float64Array(DAYS + 2); curveOf.set(P, [lam, ann, annF]); lam[DAYS] = 1; ann[DAYS] = annF[DAYS] = 0; for (let t = DAYS - 1; t >= 0; t--) { let i = 0; while (KNOT[i + 1] <= t) i++; const a = P.r[i], b = i + 1 < P.r.length ? P.r[i + 1] : 0, u = (t - KNOT[i]) / (KNOT[i + 1] - KNOT[i]); const r = Math.max(0, a + (b - a) * u); lam[t] = lam[t + 1] * (1 + r); ann[t] = ann[t + 1] + lam[t + 1]; annF[t] = annF[t + 1] * (1 - P.fade) + lam[t + 1]; } }

  // ---------- 3. DECISION ----------
  let P = plans.opening, roiNow = 0.5;
  let collect = false; const tops = [];
  const best = { v: 0, a: null, c: 0, second: 0 }, dream = { v: 0, a: null, c: 0 };
  function offer(v, c, op, l, t) { // c = cash needed today
    if (v <= 0) return;
    const roi = v / DM_pow(c + 20, roiNow); if (collect && c <= B.cash) tops.push([roi, op, l, t, v]);
    if (c <= B.cash) { if (roi > best.v) { best.second = best.v; best.v = roi; best.raw = v; best.c = c; best.a = [op, l, t, 0]; } else if (roi > best.second) best.second = roi; }
    else { const k = Math.ceil((c - B.cash) / Math.max(1, B.earn)); if (k > 25) { const q = roi * 0.2; if (B.credit + B.cash > c && q > 0 && roi > dream.b) { dream.b = roi; dream.bc = c; } return; }
      const q = roi * (1 - P.wait * k); if (q > dream.v) { dream.v = q; dream.c = c; dream.k = k; } if (B.credit + B.cash > c && roi > dream.b) { dream.b = roi; dream.bc = c; } }
  }
  function DM_pow(x, y) { return y === 0 ? 1 : DMath.exp(y * DMath.log(x)); }

  const loud = [0, 0]; // does this mogul campaign more often than not? (me, rival)
  function decide(plan) { // one order for whoever sits in seat 0 of the working board
    P = plan; curves(P); const day = B.day, lm = lam[day], an = ann[day], af = annF[day], R = P.rival;
    roiNow = P.roi + ((P.roi2 === undefined ? P.roi : P.roi2) - P.roi) * day / DAYS; best.v = best.second = 0; best.a = null; best.raw = 0; dream.v = 0; dream.b = 0; dream.bc = 0; dream.a = null;
    const fh = loud[1]; survey(B.price[0], B.price[1], 0, fh); lotIncomes();
    const worth = (dAsset, c) => d[0] * af - R * d[1] * af + dAsset - lm * c;
    const landMul = 1 + 0.07 * B.owned[0];
    for (let l = 0; l < L; l++) {
      if (terr[l]) continue;
      if (own[l] === 0) {
        const lc = Math.floor(land[l] * landMul), keep = land[l]; let kin = 0; const nb = R1[l]; for (let i = 0; i < nb.length; i++) if (own[nb[i]] > 0) kin++; kin *= 0.1 * P.hub;
        for (let t = 1; t < 5; t++) { const c = lc + COST[t][1]; if (t === 1) dShop(l, 1); else if (t === 2) dHouse(l, 1); else if (t === 3) dFactory(l, 1, true); else { if (day < 15) continue; dTower(l, 1); }
          let bonus = t === 1 ? P.shop : t === 2 ? P.house : t === 3 ? P.factory : P.tower;
          offer(worth(keep + 0.75 * COST[t][1], c) + (bonus + kin) * af, c, 1, l, t); }
      } else if (own[l] === 1) {
        if (lev[l] < 5) { const t = type[l], c = COST[t][lev[l] + 1]; if (t === 1) dShop(l, 1); else if (t === 2) dHouse(l, 1); else if (t === 3) dFactory(l, 1, false); else dTower(l, 1); offer(worth(0.75 * c, c), c, 2, l, 0); }
      } else if (lock[l] === 0) {
        const c = takeCost(l); if (c > B.cash + B.earn * 12 + B.credit) continue;
        dTake(l);
        const as = asset(l); offer(worth(as, c) + R * (as - lm * 0.6 * c) + P.take * af, c, 4, l, 0);
      }
    }
    // posture: price and campaign
    const hz = Math.min(af, ann[day] - ann[Math.min(DAYS, day + 25)]);
    for (let p = 0; p < 3; p++) if (p !== B.price[0]) { dPosture(p, 0); offer((d[0] - R * d[1] - P.price) * hz, 0, 5, 0, p); }
    if (B.hype[0] === 0) { const c = 20 + 5 * B.owned[0]; dPosture(B.price[0], 1); offer((d[0] - R * d[1]) * (an - ann[Math.min(DAYS, day + 8)]) - (c - P.hype) * lm, c, 8, 0, 0); }
    // money
    let choice = best.a, cv = best.v;
    if (B.credit > 20) { const v = B.credit * (lm - 1 - 0.018 * an) + P.borrow * lm; if (v > 0) { const q = v / DM_pow(20, roiNow); if (dream.b > cv * (1 + P.cushion) && dream.b > 0 || q > cv && B.credit > P.minc) return [6, 0, 0, Math.floor(B.credit)]; } }
    if (B.debt > 1 && B.cash > 30) { const x = Math.min(B.debt, B.cash), v = x * (1 + 0.018 * an - lm) / DM_pow(20, roiNow); if (v > cv) { choice = [7, 0, 0, Math.ceil(x)]; cv = v; } }
    if (dream.v > cv) return [0, 0, 0, 0];
    if (!choice) return [0, 0, 0, 0];
    if (choice[0] === 1) choice[3] = Math.max(0, Math.floor(P.bid * best.raw / lm));
    return choice;
  }

  // ---------- 3b. THE MIRROR: play the rest of the match in the head ----------
  const TV = info.tv === undefined ? 0.004 : info.tv; // what a day of reinvestment adds to a coin once the imagining stops
  const S = { own: new Int8Array(L), type: new Uint8Array(L), lev: new Uint8Array(L), lock: new Uint8Array(L), inc: new Float64Array(L), evm: new Float64Array(L) };
  const purse = { cash: 0, debt: 0, earn: 0 }; // seat 1's money while a match is imagined
  function swap() { // change seats
    for (let l = 0; l < L; l++) own[l] = -own[l];
    let x = B.price[0]; B.price[0] = B.price[1]; B.price[1] = x; x = B.hype[0]; B.hype[0] = B.hype[1]; B.hype[1] = x; x = B.owned[0]; B.owned[0] = B.owned[1]; B.owned[1] = x; x = loud[0]; loud[0] = loud[1]; loud[1] = x;
    x = B.cash; B.cash = purse.cash; purse.cash = x; x = B.debt; B.debt = purse.debt; purse.debt = x; x = B.earn; B.earn = purse.earn; purse.earn = x;
  }
  function credit() { let a = 0; for (let l = 0; l < L; l++) if (own[l] > 0) a += asset(l); B.credit = Math.max(0, 0.6 * a + 40 - B.debt); return a; }
  function obey(a) { // seat 0 carries out its order, same prices as the city charges
    const l = a[1];
    if (a[0] === 1) { const c = Math.floor(land[l] * (1 + 0.07 * B.owned[0])) + COST[a[2]][1]; if (own[l] === 0 && B.cash >= c) { B.cash -= c; own[l] = 1; type[l] = a[2]; lev[l] = 1; lock[l] = 12; B.owned[0]++; } }
    else if (a[0] === 2) { if (own[l] > 0) { B.cash -= COST[type[l]][lev[l] + 1]; lev[l]++; } }
    else if (a[0] === 4) { const c = takeCost(l); if (own[l] < 0 && B.cash >= c) { B.cash -= c; purse.cash += Math.floor(c * 0.6); own[l] = 1; lock[l] = 12; B.owned[0]++; B.owned[1]--; } }
    else if (a[0] === 5) B.price[0] = a[2];
    else if (a[0] === 6) { B.debt += a[3]; B.cash += a[3]; }
    else if (a[0] === 7) { const v = Math.min(a[3], B.cash, B.debt); B.debt -= v; B.cash -= v; }
    else if (a[0] === 8) { B.cash -= 20 + 5 * B.owned[0]; B.hype[0] = 8; }
  }
  function imagine(mine, theirs, until, opener) { // returns my lead at the end if both follow these plans
    const keep = [B.day, B.cash, B.debt, B.earn, B.credit, B.price[0], B.price[1], B.hype[0], B.hype[1], B.owned[0], B.owned[1], loud[0], loud[1]];
    S.own.set(own); S.type.set(type); S.lev.set(lev); S.lock.set(lock); S.inc.set(inc); S.evm.set(evm);
    purse.cash = foe.cash; purse.debt = foe.debt; purse.earn = foe.earn;
    const d0 = B.day;
    while (B.day < until) {
      if (B.day - d0 === 10) evm.fill(1);
      credit(); const a = opener || decide(mine); opener = null; swap(); credit(); const b = decide(theirs); swap();
      obey(a); swap(); if (!(b[0] === 1 && a[0] === 1 && a[1] === b[1])) obey(b); swap();
      survey(B.price[0], B.price[1], B.hype[0] > 0, B.hype[1] > 0); lotIncomes(); for (let l = 0; l < L; l++) { inc[l] = type[l] === TOWER || !type[l] ? 0 : base[l] - 0.7 * lev[l]; if (lock[l]) lock[l]--; }
      B.earn = out[0] - 0.018 * B.debt; purse.earn = out[1] - 0.018 * purse.debt; B.cash += B.earn; purse.cash += purse.earn;
      if (B.hype[0]) B.hype[0]--; if (B.hype[1]) B.hype[1]--; B.day++;
    }
    const g = DAYS - B.day, x = 1 + TV * g, y = g * (1 + TV * g * 0.5); let v = credit() - B.debt + B.cash * x - B.debt * (x - 1) + B.earn * y; swap(); v -= credit() - B.debt + B.cash * x - B.debt * (x - 1) + B.earn * y; swap();
    [B.day, B.cash, B.debt, B.earn, B.credit, B.price[0], B.price[1], B.hype[0], B.hype[1], B.owned[0], B.owned[1], loud[0], loud[1]] = keep;
    own.set(S.own); type.set(S.type); lev.set(S.lev); lock.set(S.lock); inc.set(S.inc); evm.set(S.evm); return v;
  }

  // ---------- 3c. THE DOSSIER: which known style explains the rival's orders best? ----------
  const names = Object.keys(plans), fit = names.map(() => 0); let guess = names.map(() => null), current = 0; const story = [];
  function review() { // yesterday's guesses against what the board shows today
    if (!guess[0]) return;
    for (let i = 0; i < names.length; i++) { const g = guess[i]; let hit = 0; fit[i] *= 0.97;
      if (seenOrder[0] === g[0]) hit = g[0] === 0 || g[0] > 4 ? 0.4 : seenOrder[1] === g[1] && (g[0] !== 1 || seenOrder[2] === g[2]) ? 1 : 0.3; fit[i] += hit; }
  }
  const seenOrder = [0, 0, 0];
  function study() { purse.cash = foe.cash; purse.debt = foe.debt; purse.earn = foe.earn; swap(); credit(); for (let i = 0; i < names.length; i++) guess[i] = decide(plans[names[i]]); swap(); credit(); }
  const bestFit = () => { let b = 0; for (let i = 1; i < fit.length; i++) if (fit[i] > fit[b] + 0.01) b = i; return b; };

  const D0 = info.deep || { k: 0, h: 30, every: 1, till: 0 };
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  let changed = 0;
  function ponder(plan) { // try the few best-looking orders in the head before choosing
    if (!D0.k || B.day >= D0.till || B.day % D0.every) return decide(plan);
    collect = true; tops.length = 0; const first = decide(plan); collect = false;
    const list = [first]; tops.sort((a, b) => b[0] - a[0]); const lm = lam[B.day];
    for (let i = 0; i < tops.length && list.length < D0.k; i++) { const c = [tops[i][1], tops[i][2], tops[i][3], tops[i][1] === 1 ? Math.max(0, Math.floor(plan.bid * tops[i][4] / lm)) : 0]; if (!same(c, first)) list.push(c); }
    if (first[0] !== 0 && list.length >= D0.k && D0.pass) list[list.length - 1] = [0, 0, 0, 0];
    if (list.length < 2) return first;
    const f = plans[names[bestFit()]], until = Math.min(DAYS, B.day + D0.h); let bv = -1e18, b = first;
    for (let i = 0; i < list.length; i++) { const v = imagine(plan, f, until, list[i]); if (v > bv + 1e-6) { bv = v; b = list[i]; } }
    if (b !== first) changed++;
    return b;
  }

  const DUEL = info.duel === undefined ? 0.25 : info.duel; let clashes = 0; // share of a lot's worth I will pay to win a foreseen clash
  const EDGE = info.edge === undefined ? 0.05 : info.edge; // a switch must promise this much of my fortune
  const CHECK = info.check || [18, 45, 78];
  function act(o) {
    if (!seen) for (let l = 0; l < L; l++) { const n = R1[l]; for (let i = 0; i < n.length; i++) if (o[HEAD + n[i] * 8 + 5] === 2) park[l] = 1; }
    read(o); loud[1] = foe.hypes * 8 > B.day * 0.6 ? 1 : 0;
    if (names.length > 1) {
      review(); if (B.day < 80 && (B.day < 30 || B.day % 2 === 0)) study(); else guess = names.map(() => null);
      if (CHECK.indexOf(B.day) >= 0) { // the counterpunch: imagine every plan of mine against the style I see, keep the best
        const lead = bestFit(); let next = -1; for (let i = 0; i < fit.length; i++) if (i !== lead && (next < 0 || fit[i] > fit[next])) next = i;
        let bv = -1e18, bi = current; const vs = [], sum = fit[lead] + fit[next], trust = sum > 0 ? fit[lead] / sum : 0.5, hurdle = EDGE * (B.cash - B.debt + credit());
        for (let i = 0; i < names.length; i++) { const v = trust * imagine(plans[names[i]], plans[names[lead]], DAYS) + (1 - trust) * imagine(plans[names[i]], plans[names[next]], DAYS) + (i === current ? hurdle : 0); vs.push(Math.round(v)); if (v > bv) { bv = v; bi = i; } }
        story.push([B.day, names[bestFit()], names[bi], vs]); current = bi;
      }
    }
    const order = ponder(plans[names[current]]);
    if (order[0] === 1 && guess[0]) { // does the rival I have in my head want the same lot today? then outbid it
      const lead = bestFit(); for (let i = 0; i < names.length; i++) if (guess[i][0] === 1 && guess[i][1] === order[1] && (i === lead || fit[i] > 0.8 * fit[lead])) { order[3] = Math.max(order[3], Math.floor(DUEL * best.raw / lam[B.day])); clashes++; break; }
    }
    return order;
  }
  return { act, foe, story, fit, clashes: () => clashes };
}
