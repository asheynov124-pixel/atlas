// MERIDIAN, the land-grabber. Territory first: price every lot for both moguls, take the ground worth
// most to me plus what it denies the rival, then build up what I hold.
// Layers: tables -> Reader (observation) -> City (exact income model) -> Appraiser (valuation) -> decide.
function createBot(info) {
  /*PARAMS*/const P = { l1: 13.9659, l2: 6.494, l3: 305.2665, riv: 1.14, deny: 0.0862, land: 7.2398, landT: 68.0615, wait: 0.3512, bid: 0.2886, credit: 2.1672, asset: 0.9425, kmax: 11.4971, front: 1.3956, tk: 0.3555, tw: 1.3942, bor: 1.3756, bS: 1.5473, bH: 1.0965, bF: 1.0584, bT: 1.1316, tkp: 0.0015, rep: 1.0743, up: 1.0705, camp: 2.011, sw: 1.0596, rp: 1, fl: 0 };/*END*/

  // ---------- rule tables ----------
  const SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4, L = 64;
  const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5];
  const COST = [], SUNK = [];
  for (let t = 0; t < 5; t++) { COST.push([0]); SUNK.push([0]); for (let v = 1; v < 7; v++) { COST[t][v] = Math.floor(BASE[t] * v * (0.7 + 0.3 * v)); SUNK[t][v] = SUNK[t][v - 1] + COST[t][v]; } }
  const D = new Uint8Array(L * L), R1 = [], R2 = [];
  for (let a = 0; a < L; a++) { R1.push([]); R2.push([]); for (let b = 0; b < L; b++) { const d = Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))); D[a * L + b] = d; if (d === 1) R1[a].push(b); if (d <= 2) R2[a].push(b); } }

  // ---------- reading layer ----------
  const S = { own: new Int8Array(L), type: new Uint8Array(L), lev: new Uint8Array(L), pop: new Float64Array(L), land: new Float64Array(L), ter: new Uint8Array(L), lock: new Uint8Array(L), inc: new Float64Array(L) };
  function read(o) {
    S.day = o[0]; S.T = o[1]; S.cash = [o[2], 0]; S.debt = o[3]; S.price = [o[4], o[5]]; S.hype = [o[6], o[7]]; S.earn = o[8];
    S.owned = [o[11], o[12]]; S.credit = Math.floor(o[17]);
    S.evType = o[13]; S.evLot = o[14]; S.evIn = o[15]; S.evLeft = o[16];
    for (let l = 0, k = 20; l < L; l++, k += 8) { S.own[l] = o[k] === 1 ? 0 : o[k] === -1 ? 1 : -1; S.type[l] = o[k + 1]; S.lev[l] = o[k + 2]; S.pop[l] = o[k + 3]; S.land[l] = o[k + 4]; S.ter[l] = o[k + 5]; S.lock[l] = o[k + 6]; S.inc[l] = o[k + 7]; }
  }
  const asset = (l) => S.land[l] + 0.75 * SUNK[S.type[l]][S.lev[l]];

  // ---------- city model: exact daily income, kept as per-cell sums so one change is cheap to price ----------
  const raw = new Float64Array(L), res = new Float64Array(L), ev = new Float64Array(L), smog = new Uint8Array(L), park = new Float64Array(L), tot = new Float64Array(L);
  const W = [new Float64Array(L), new Float64Array(L)], Wm = [new Float64Array(L), new Float64Array(L)], mul = [new Float64Array(L), new Float64Array(L)];
  const S0 = [0, 0], sup = [0, 0], need = [0, 0], marg = [0, 0], att = [0, 0], lotInc = new Float64Array(L);
  const smf = (n) => 1 - 0.14 * (n > 4 ? 4 : n);
  const margin = (i, s, n) => MARGIN[S.price[i]] * (0.6 + 0.4 * (n > 0 ? Math.min(1, s / n) : 0));
  const extra = (x) => x > 0 ? 2.2 * Math.sqrt(x) : 0;
  function survey() {
    const live = S.evType ? Math.min(S.evLeft - S.evIn, Math.max(0, S.T - S.evIn)) : 0, f = S.evType === 1 ? 2 : 0.35;
    const mix = S.T > 0 ? 1 + (f - 1) * live / S.T : 1;
    for (let i = 0; i < 2; i++) { W[i].fill(0); Wm[i].fill(0); mul[i].fill(1); S0[i] = sup[i] = need[i] = 0; att[i] = ATTR[S.price[i]] * (1 + 0.6 * Math.min(1, S.hype[i] / Math.max(1, S.T))); }
    for (let l = 0; l < L; l++) {
      const o = S.own[l]; let sm = 0, pk = 0; for (const n of R1[l]) { if (S.type[n] === FACTORY) sm++; if (S.ter[n] === 2) pk = 0.35; if (S.type[n] === TOWER) mul[S.own[n]][l] += 0.16 * S.lev[n]; }
      smog[l] = sm; park[l] = 1 + pk; ev[l] = S.evType && D[l * L + S.evLot] <= 2 ? mix : 1;
      raw[l] = S.ter[l] ? 0 : (S.pop[l] + (S.type[l] === HOUSE ? 38 * S.lev[l] : 0)) * ev[l]; res[l] = raw[l] * smf(sm);
      if (o >= 0) { if (S.type[l] === FACTORY) sup[o] += 3 * S.lev[l]; else if (S.type[l] === SHOP) need[o] += S.lev[l]; }
    }
    for (let l = 0; l < L; l++) if (S.type[l] === SHOP) { const o = S.own[l], a = S.lev[l] * att[o], m = mul[o][l]; for (const c of R2[l]) { const w = a / (1 + D[l * L + c]); W[o][c] += w; Wm[o][c] += w * m; } }
    for (let c = 0; c < L; c++) { tot[c] = 1.2 + W[0][c] + W[1][c]; const q = res[c] * 0.085 / tot[c]; S0[0] += q * Wm[0][c]; S0[1] += q * Wm[1][c]; }
    for (let i = 0; i < 2; i++) marg[i] = margin(i, sup[i], need[i]);
    for (let l = 0; l < L; l++) { const o = S.own[l]; let v = 0; if (o >= 0) { if (S.type[l] === SHOP) { const a = S.lev[l] * att[o] * marg[o] * 0.085; for (const c of R2[l]) v += res[c] * a / (1 + D[l * L + c]) / tot[c]; } else if (S.type[l] === HOUSE) v = res[l] * 0.05 * park[l]; v -= 0.7 * S.lev[l]; } lotInc[l] = v; }
  }
  // Income change for side i (out[0]) and the other side (out[1]) if lot l gains dl levels of type t for side i.
  // from = 1 when the lot is taken from the other side.
  const out = [0, 0];
  function price(i, l, t, dl, from) {
    const j = 1 - i; let a = -0.7 * dl, b = from ? 0.7 * dl : 0;
    if (t === SHOP) {
      const wa = dl * att[i], wb = from ? dl * att[j] : 0, m = mul[i][l], mj = mul[j][l]; let ds = 0, dr = 0;
      for (const c of R2[l]) { const r = res[c]; if (r === 0) continue; const g = 1 / (1 + D[l * L + c]), q = r * 0.085, t0 = q / tot[c], t1 = q / (tot[c] + (wa - wb) * g); ds += (Wm[i][c] + wa * g * m) * t1 - Wm[i][c] * t0; dr += (Wm[j][c] - wb * g * mj) * t1 - Wm[j][c] * t0; }
      a += margin(i, sup[i], need[i] + dl) * (S0[i] + ds) - marg[i] * S0[i] + extra(sup[i] - need[i] - dl) - extra(sup[i] - need[i]);
      b += (from ? margin(j, sup[j], need[j] - dl) + 0 : marg[j]) * (S0[j] + dr) - marg[j] * S0[j] + (from ? extra(sup[j] - need[j] + dl) - extra(sup[j] - need[j]) : 0);
    } else if (t === HOUSE) {
      if (from) { const h = res[l] * 0.05 * park[l]; a += h * mul[i][l]; b -= h * mul[j][l]; }
      else { const dr = 38 * dl * ev[l] * smf(smog[l]), q = dr * 0.085 / tot[l], isH = S.type[l] === HOUSE ? 0 : res[l]; a += (dr + isH) * 0.05 * park[l] * mul[i][l] + q * Wm[i][l] * marg[i]; b += q * Wm[j][l] * marg[j]; }
    } else if (t === FACTORY) {
      let s0 = S0[i], s1 = S0[j];
      if (S.type[l] !== FACTORY) for (const c of R1[l]) { if (smog[c] >= 4 || raw[c] === 0) continue; const d = raw[c] * 0.14, q = d * 0.085 / tot[c]; s0 -= q * Wm[i][c]; s1 -= q * Wm[j][c]; if (S.type[c] === HOUSE) { const h = d * 0.05 * park[c] * mul[S.own[c]][c]; if (S.own[c] === i) a -= h; else b -= h; } }
      a += margin(i, sup[i] + 3 * dl, need[i]) * s0 - marg[i] * S0[i] + extra(sup[i] + 3 * dl - need[i]) - extra(sup[i] - need[i]);
      b += (from ? margin(j, sup[j] - 3 * dl, need[j]) : marg[j]) * s1 - marg[j] * S0[j] + (from ? extra(sup[j] - 3 * dl - need[j]) - extra(sup[j] - need[j]) : 0);
    } else {
      let g = 0, h = 0; for (const n of R1[l]) if (S.type[n] !== TOWER) { if (S.own[n] === i) g += lotInc[n]; else if (S.own[n] === j) h += lotInc[n]; }
      a += g * 0.16 * dl; if (from) b -= h * 0.16 * dl;
    }
    out[0] = a; out[1] = b;
  }
  function sideShopIncome(i, p, hype, res2) { // my income swing if I moved to price p / ran a campaign
    const k = ATTR[p] * hype / att[i], j = 1 - i; let s = 0, r = 0;
    for (let c = 0; c < L; c++) { const q = res[c] * 0.085 / (1.2 + W[i][c] * k + W[j][c]); s += q * Wm[i][c] * k; r += q * Wm[j][c]; }
    res2[0] = s * marg[i] / MARGIN[S.price[i]] * MARGIN[p] - S0[i] * marg[i]; res2[1] = (r - S0[j]) * marg[j];
  }

  // ---------- valuation layer ----------
  let lam = 1, V = 0;
  const PW = [0], PWS = [0]; for (let k = 1; k <= 120; k++) { PW.push(DMath.pow(k / 120, P.l2)); PWS.push(PWS[k - 1] + PW[k - 1]); }
  function shadow() { // what a dollar today, and a dollar a day from now on, are worth on the last day
    const rich = 1 + Math.max(0, S.earn) / P.l3, q = P.l1 / rich;
    lam = 1 + q * PW[S.T]; V = S.T + q * PWS[S.T];
    if (P.fl > 0 && S.debt > 0) lam = Math.max(lam, DMath.exp(0.018 * P.fl * S.T)); // idle cash can always retire debt
  }
  // Territory: the open catchment a lot commands, worth more early while borders are still moving.
  const ground = new Float64Array(L);
  function territory() {
    const fade = Math.max(0, (S.T - P.landT) / 60); // borders matter early
    for (let l = 0; l < L; l++) {
      ground[l] = 0; if (S.own[l] >= 0 || S.ter[l] || fade <= 0) continue;
      let me = 0, him = 0, open = 0; for (const n of R1[l]) { if (S.own[n] === 0) me++; else if (S.own[n] === 1) him++; else if (!S.ter[n]) open++; }
      ground[l] = fade * P.land * (open * 0.5 + (me ? 1 : 0) + (him ? P.front : 0) + S.pop[l] / 30);
    }
  }
  function rivalMap() { // what each open lot would be worth to the rival, above his typical alternative
    const v = new Float64Array(L); if (P.deny <= 0 || S.T < 12) return v; const top = [];
    for (let l = 0; l < L; l++) if (S.own[l] < 0 && !S.ter[l]) {
      let b = 0; const lc = S.land[l] * (1 + 0.07 * S.owned[1]);
      for (let t = 1; t < 4; t++) { price(1, l, t, 1, 0); const c = lc + COST[t][1], s = out[0] * V + S.land[l] + 0.75 * COST[t][1] - c * lam; if (s > b) b = s; } v[l] = b; top.push(b); }
    top.sort((a, b) => b - a); const ref = top[Math.min(4, top.length - 1)] || 0;
    for (let l = 0; l < L; l++) v[l] = Math.max(0, v[l] - ref); return v;
  }

  const LIKE = [1, P.bS, P.bH, P.bF, P.bT * P.tw]; // appetite per building type
  // ---------- decision layer ----------
  const tmp = [0, 0];
  let bs = 0, bw = 0, bo = 0, bl = 0, bt = 0, ba = 0, cash = 0, inc = 1;
  const wait = (c) => { if (c <= cash) return 0; const k = Math.ceil((c - cash) / inc); return k > P.kmax || k >= S.T ? -1 : k; };
  function offer(sc, k, op, l, t, am) { const v = sc / (1 + P.wait * k); if (v > bs) { bs = v; bw = k; bo = op; bl = l; bt = t; ba = am; } }
  function decide() {
    bs = 0; bw = 0; bo = 0; bl = bt = ba = 0; cash = S.cash[0]; inc = Math.max(0.5, S.earn); let k = 0;
    shadow(); survey(); territory(); const tk = P.tk * DMath.pow(S.T / 120, P.tkp), deny = rivalMap(), lc = 1 + 0.07 * S.owned[0];
    for (let l = 0; l < L; l++) {
      const o = S.own[l], t = S.type[l], v = S.lev[l];
      if (S.ter[l]) continue;
      if (o < 0) for (let u = 1; u < 5; u++) { // claim open ground
        const c = Math.floor(S.land[l] * lc) + COST[u][1]; if ((k = wait(c)) < 0) continue; price(0, l, u, 1, 0);
        const sc = (out[0] * LIKE[u] - P.riv * out[1]) * V + (S.land[l] + 0.75 * COST[u][1]) * P.asset - c * lam + ground[l] + P.deny * deny[l];
        offer(sc, k, 1, l, u, Math.floor(Math.max(0, sc) * P.bid / lam));
      } else if (o === 0 && v < 5) { // build on what I hold
        const c = COST[t][v + 1]; if ((k = wait(c)) < 0) continue; price(0, l, t, 1, 0);
        offer((out[0] * LIKE[t] * P.up - P.riv * out[1]) * V + 0.75 * c * P.asset - c * lam, k, 2, l, 0, 0);
      } else if (o === 1 && S.lock[l] <= 0 && tk > 0) { // push the border through a rival lot
        const A = asset(l), c = Math.floor(A * 2.1 + Math.max(0, S.inc[l]) * 12); if ((k = wait(c)) < 0) continue; price(0, l, t, v, 1);
        offer(tk * ((out[0] - P.riv * out[1]) * V + A - c * lam + P.riv * (A - 0.6 * c * lam)), k, 4, l, 0, 0);
      }
    }
    for (let p = 0; p < 3; p++) if (p !== S.price[0]) { sideShopIncome(0, p, att[0] / ATTR[S.price[0]], tmp); offer((tmp[0] - P.riv * tmp[1]) * V * P.sw, 0, 5, 0, p, 0); }
    if (S.hype[0] === 0) { const c = 20 + 5 * S.owned[0], d = Math.min(8, S.T); if ((k = wait(c)) >= 0) { sideShopIncome(0, S.price[0], 1.6, tmp); offer(((tmp[0] - P.riv * tmp[1]) * d * P.camp - c) * lam, k, 8, 0, 0, 0); } }
    if (S.credit > 15) { const g = S.credit * ((lam - 1) * P.credit - 0.018 * V * P.bor); if (g > 0 && (cash < 60 || bw > 0) && g > bs * 0.3) return [6, 0, 0, S.credit]; }
    if (S.debt > 0) { const a = Math.min(cash, S.debt), g = a < 25 * P.rep && a < S.debt ? 0 : a * (0.018 * V - (lam - 1)); if (g * P.rp > bs) return [7, 0, 0, a]; }
    return bw > 0 ? [0, 0, 0, 0] : [bo, bl, bt, ba];
  }
  return { act(o) { read(o); return decide(); } };
}
