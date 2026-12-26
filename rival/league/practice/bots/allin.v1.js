// THE ONE-STREET GAMBLER ("allin"): one district, borrowed money, as early as the rules permit.
// Layers: RULES (copy of public constants) -> READING (obs to state) -> ECONOMY (exact what-if model)
//         -> VALUATION (what is an order worth in end-of-game money) -> DECISION (which order, or borrow, or save up).
const P = /*PARAMS*/{ g: 9, p: 2.4, kappa: 1, kappaLate: 1, wait: 0.5, out: 0.6, far: 0.6, credit: 0.3, take: 0.1, takeLate: 0.1, home: 0.01, foe: 0.8, shop: 1, house: 1.2, fact: 1, tower: 1, up: 1.1, camp: 1, mid: 0.4, repay: 0.5, fade: 0.96, fadeMid: 0.97, fadeRich: 0.99 }/*END*/;

// ---------- RULES ----------
const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARGIN = [0.62, 1, 1.5];
const SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4, INTEREST = 0.018;
const OP = { build: 1, upgrade: 2, sell: 3, takeover: 4, price: 5, borrow: 6, repay: 7, campaign: 8 };
const COST = BASE.map((b) => [0, 1, 2, 3, 4, 5].map((l) => Math.floor(b * l * (0.7 + 0.3 * l))));
const TOTAL = COST.map((c) => { let v = 0; return c.map((x) => (v += x)); });
const dist = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
const NEAR = [], REACH = [], PULL = [];
for (let a = 0; a < 64; a++) { const n = [], r = [], w = []; for (let b = 0; b < 64; b++) { const d = dist(a, b); if (d === 1) n.push(b); if (d <= 2) { r.push(b); w.push(1 / (1 + d)); } } NEAR.push(n); REACH.push(r); PULL.push(w); }

// ---------- READING ----------
function read(o, s) {
  s.day = o[0]; s.left = o[1]; s.cash = o[2]; s.debt = o[3]; s.price[0] = o[4]; s.price[1] = o[5]; s.hype[0] = o[6]; s.hype[1] = o[7];
  s.earn = o[8]; s.rivalAssets = o[9]; s.assets = o[10]; s.owned[0] = o[11]; s.owned[1] = o[12];
  s.ev = o[13]; s.evLot = o[14]; s.evIn = o[15]; s.evLeft = o[16]; s.credit = Math.floor(o[17]);
  for (let l = 0; l < 64; l++) { const k = 20 + l * 8; s.own[l] = o[k]; s.type[l] = o[k + 1]; s.level[l] = o[k + 2]; s.pop[l] = o[k + 3]; s.land[l] = o[k + 4]; s.terrain[l] = o[k + 5]; s.lock[l] = o[k + 6]; s.seen[l] = o[k + 7]; }
}
const blank = () => ({ price: [1, 1], hype: [0, 0], owned: [1, 1], own: new Int8Array(64), type: new Uint8Array(64), level: new Uint8Array(64), pop: new Float64Array(64), land: new Float64Array(64), terrain: new Uint8Array(64), lock: new Uint8Array(64), seen: new Float64Array(64) });

// ---------- ECONOMY: what both sides would earn per day if the board stood like this ----------
const res = new Float64Array(64), tot = new Float64Array(64), inc = new Float64Array(64), smog = new Uint8Array(64);
const shops = new Uint8Array(64), rest = new Uint8Array(64);
const earn = [0, 0];
function economy(s, hypeMe, hypeRival) {
  const own = s.own, type = s.type, level = s.level; let ns = 0, nr = 0, sup0 = 0, sup1 = 0, need0 = 0, need1 = 0;
  for (let l = 0; l < 64; l++) { res[l] = s.pop[l]; tot[l] = 1.2; inc[l] = 0; smog[l] = 0; }
  for (let l = 0; l < 64; l++) { const o = own[l]; if (o === 0) continue; const t = type[l], v = level[l];
    if (t === SHOP) { shops[ns++] = l; if (o > 0) need0 += v; else need1 += v; }
    else { rest[nr++] = l; if (t === FACTORY) { if (o > 0) sup0 += 3 * v; else sup1 += 3 * v; const n = NEAR[l]; for (let k = 0; k < n.length; k++) smog[n[k]]++; } else if (t === HOUSE) res[l] += 38 * v; } }
  for (let l = 0; l < 64; l++) if (smog[l]) res[l] *= 1 - 0.14 * (smog[l] > 4 ? 4 : smog[l]);
  const a0 = ATTR[s.price[0]] * (hypeMe ? 1.6 : 1), a1 = ATTR[s.price[1]] * (hypeRival ? 1.6 : 1);
  const m0 = 0.085 * MARGIN[s.price[0]] * (0.6 + 0.4 * (need0 ? Math.min(1, sup0 / need0) : 0)), m1 = 0.085 * MARGIN[s.price[1]] * (0.6 + 0.4 * (need1 ? Math.min(1, sup1 / need1) : 0));
  for (let i = 0; i < ns; i++) { const l = shops[i], w = level[l] * (own[l] > 0 ? a0 : a1), r = REACH[l], q = PULL[l]; for (let k = 0; k < r.length; k++) tot[r[k]] += w * q[k]; }
  for (let i = 0; i < ns; i++) { const l = shops[i], w = level[l] * (own[l] > 0 ? a0 * m0 : a1 * m1), r = REACH[l], q = PULL[l]; let v = 0; for (let k = 0; k < r.length; k++) { const c = r[k]; v += res[c] / tot[c] * q[k]; } inc[l] = v * w; }
  for (let i = 0; i < nr; i++) { const l = rest[i]; if (type[l] === HOUSE) { let park = 0; const n = NEAR[l]; for (let k = 0; k < n.length; k++) if (s.terrain[n[k]] === 2) park = 1; inc[l] = res[l] * 0.05 * (park ? 1.35 : 1); } }
  // Towers read neighbours in board order: lots before them have already paid upkeep.
  let e0 = 0, e1 = 0;
  for (let l = 0; l < 64; l++) { const o = own[l]; if (o === 0) continue;
    if (type[l] === TOWER) { let g = 0; const n = NEAR[l]; for (let k = 0; k < n.length; k++) if (own[n[k]] === o && type[n[k]] !== TOWER) g += inc[n[k]]; inc[l] += g * 0.16 * level[l]; }
    inc[l] -= level[l] * 0.7; if (o > 0) e0 += inc[l]; else e1 += inc[l]; }
  if (sup0 > need0) e0 += 2.2 * Math.sqrt(sup0 - need0); if (sup1 > need1) e1 += 2.2 * Math.sqrt(sup1 - need1);
  earn[0] = e0; earn[1] = e1;
}

// ---------- VALUATION ----------
// lam(n): what one coin in hand is worth at the end, with n days left (it compounds). flow(n): what one coin a day from now on is worth.
// heat scales the compounding: 1 = money is scarce, 0 = more money than things to buy.
const HEATS = [1, P.mid, 0], TASTE = [1, P.shop, P.house, P.fact, P.tower];
const LAM = [], FLOW = [];
const FADES = [P.fade, P.fadeMid, P.fadeRich];
HEATS.forEach((h, i) => { const lam = [1], flow = [0]; for (let n = 1; n <= 121; n++) { lam.push(1 + h * P.g * DMath.pow(n / 120, P.p)); flow.push(flow[n - 1] * FADES[i] + lam[n - 1]); } LAM.push(lam); FLOW.push(flow); });
const worth = (s, l) => s.land[l] + 0.75 * TOTAL[s.type[l]][s.level[l]];
const landCost = (s, l) => Math.floor(s.land[l] * (1 + 0.07 * s.owned[0]));
const takeCost = (s, l) => Math.floor(worth(s, l) * 2.1 + Math.max(0, s.seen[l]) * 12);

// The street: the block with the most customers, reachable from home, away from the rival.
function pickStreet(s) {
  let best = 0, bv = -1e9;
  for (let c = 0; c < 64; c++) { let v = 0; for (let m = 0; m < 64; m++) { const d = dist(c, m); if (d <= 3 && !s.terrain[m]) v += s.pop[m] / (1 + d); }
    let mine = 9, his = 9; for (let l = 0; l < 64; l++) { if (s.own[l] > 0) mine = Math.min(mine, dist(c, l)); if (s.own[l] < 0) his = Math.min(his, dist(c, l)); }
    v *= 1 - P.home * Math.max(0, mine - 1); if (his < 3) v *= P.foe; if (v > bv) { bv = v; best = c; } }
  return best;
}

// ---------- DECISION ----------
function createBot(info) {
  const s = blank(); let street = -1, n = 0;
  // Every order open today, as facts only: what it changes per day, what it is worth as property, what it costs.
  const cand = []; for (let i = 0; i < 400; i++) cand.push({ op: 0, lot: 0, type: 0, amount: 0, cost: 0, de: 0, dr: 0, asset: 0, days: 0, local: 1, foe: 0 });
  let b0 = 0, b1 = 0;
  function list(op, lot, type, cost, asset, local, days, foe) { const c = cand[n++]; c.op = op; c.lot = lot; c.type = type; c.amount = 0; c.cost = cost; c.asset = asset; c.local = local; c.days = days; c.foe = foe; c.de = earn[0] - b0; c.dr = earn[1] - b1; return c; }
  function survey() {
    n = 0; economy(s, false, false); b0 = earn[0]; b1 = earn[1];
    for (let l = 0; l < 64; l++) {
      if (s.terrain[l]) continue; const d = dist(l, street), local = d <= 2 ? 1 : d === 3 ? P.out : P.out * P.far;
      if (s.own[l] === 0) { const lc = landCost(s, l); s.own[l] = 1; s.level[l] = 1;
        for (let t = 1; t < 5; t++) { s.type[l] = t; economy(s, false, false); list(OP.build, l, t, lc + BASE[t], s.land[l] + 0.75 * BASE[t], t === FACTORY ? 1 : local, 0, 0); }
        s.own[l] = 0; s.level[l] = 0; s.type[l] = 0; }
      else if (s.own[l] > 0) { if (s.level[l] < 5) { const c = COST[s.type[l]][s.level[l] + 1]; s.level[l]++; economy(s, false, false); s.level[l]--; list(OP.upgrade, l, 0, c, 0.75 * c, 1, 0, 0); } }
      else if (s.lock[l] === 0) { const c = takeCost(s, l), w = worth(s, l); s.own[l] = 1; economy(s, false, false); s.own[l] = -1; list(OP.takeover, l, 0, c, w, 1, 0, Math.floor(c * 0.6)); }
    }
    const was = s.price[0]; for (let q = 0; q < 3; q++) if (q !== was) { s.price[0] = q; economy(s, false, false); list(OP.price, 0, q, 0, 0, 1, 0, 0); } s.price[0] = was;
    if (s.hype[0] === 0) { economy(s, true, false); list(OP.campaign, 0, 0, 20 + 5 * s.owned[0], 0, 1, Math.min(8, s.left), 0); }
  }
  function value(c, h) {
    const L = LAM[h][s.left], flow = FLOW[h], F = flow[s.left];
    const young = s.left / 120, kappa = P.kappa * young + P.kappaLate * (1 - young);
    const f = c.days ? F - flow[s.left - c.days] * DMath.pow(FADES[h], c.days) : F, AV = 1 + P.credit * (L - 1);
    let v = (c.de - kappa * c.dr) * f + c.asset * AV - c.cost * L;
    if (c.op === OP.takeover) v = (v + kappa * (c.asset * AV - c.foe * L)) * (P.take * young + P.takeLate * (1 - young)); else if (c.op === OP.price) v *= 0.7; else if (c.op === OP.campaign) v *= P.camp; else if (c.op === OP.build) v *= TASTE[c.type]; else v *= P.up;
    if (v <= 0) return 0; v *= c.local;
    let wait = 0; if (c.cost > s.cash) { wait = 1; const short = c.cost - s.cash - s.credit; if (short > 0) wait += Math.ceil(short / Math.max(1, s.earn)); }
    return wait >= s.left ? 0 : v / (1 + P.wait * wait);
  }
  return { act(o) {
    read(o, s); if (street < 0) street = pickStreet(s); survey();
    for (let h = 0; h < 3; h++) { let best = null, bv = 0;
      for (let i = 0; i < n; i++) { const v = value(cand[i], h); if (v > bv) { bv = v; best = cand[i]; } }
      // Pay the bank back only with money no purchase wants, and never what would have to be borrowed again.
      if (h === 2 && s.debt > 0) { const v = Math.min(s.debt, Math.floor(s.cash - (best ? 2 * best.cost : 0) - 1)); if (v > 0 && v * INTEREST * s.left * P.repay > bv) return [OP.repay, 0, 0, v]; }
      if (!best) continue;
      if (best.cost > s.cash) { if (s.credit <= 5) return [0, 0, 0, 0]; return [OP.borrow, 0, 0, h === 0 ? s.credit : Math.min(s.credit, Math.ceil(2 * best.cost - s.cash))]; }
      return [best.op, best.lot, best.type, best.amount];
    }
    return [0, 0, 0, 0];
  } };
}
