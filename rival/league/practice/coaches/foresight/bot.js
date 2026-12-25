// FORESIGHT, the planner. Carries a compact copy of the city economy, prices every order exactly with it,
// then plays the best few forward (rival replies included) and issues the first order of the best future.
function createBot(info) {
  const P = { W: 10, g: 0.2, K: 3, kap: 0.7, kl: 0.7, bid: 0.25, tk: 1, deep: 4, reply: 0, trust: 1, gift: 1, plan: 1, bmin: 25, fade: 0.8, bl: 0.045, set: 0.6, near: 0.7, promo: 1, repay: 1 };
  /* ------------------------------ RULES: constants of the economy ------------------------------ */
  const L = 64, SHOP = 1, HOUSE = 2, FACTORY = 3, TOWER = 4, MAXLV = 5;
  const BASE = [0, 40, 55, 70, 160], ATTR = [1.7, 1, 0.55], MARG = [0.62, 1, 1.5];
  const dist = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  const cost = (t, lv) => Math.floor(BASE[t] * lv * (0.7 + 0.3 * lv));
  const CUM = []; for (let t = 0; t < 5; t++) { CUM.push([0]); for (let v = 1; v <= 5; v++) CUM[t].push(CUM[t][v - 1] + cost(t, v)); }
  const R1 = [], R2 = [], RW = [];
  for (let a = 0; a < L; a++) { const n1 = [], n2 = [], w = []; for (let b = 0; b < L; b++) { const d = dist(a, b); if (d === 1) n1.push(b); if (d <= 2) { n2.push(b); w.push(1 / (1 + d)); } } R1.push(Uint8Array.from(n1)); R2.push(Uint8Array.from(n2)); RW.push(Float64Array.from(w)); }

  /* ------------------------------ READING: observation -> model state ------------------------------ */
  const mk = () => ({ day: 0, own: new Int8Array(L), type: new Uint8Array(L), lvl: new Uint8Array(L), lock: new Uint8Array(L), cash: [0, 0], debt: [0, 0], price: [1, 1], hype: [0, 0], owned: [0, 0], earn: [0, 0] });
  const pop = new Float64Array(L), land = new Float64Array(L), terr = new Uint8Array(L), park = new Uint8Array(L);
  const ev = { type: 0, lot: 0, start: 0, end: 0 }; let first = true, rivalNetSeen = 0;
  const S = mk();
  let rCash = 150, rDebt = 0, prev = null; // the rival's purse is hidden: we keep its books by replaying the rules
  function read(o) {
    S.day = o[0]; S.cash[0] = o[2]; S.debt[0] = o[3]; S.price[0] = o[4]; S.price[1] = o[5]; S.hype[0] = o[6]; S.hype[1] = o[7]; S.owned[0] = o[11]; S.owned[1] = o[12];
    for (let l = 0; l < L; l++) { const k = 20 + l * 8; S.own[l] = o[k] === 0 ? -1 : o[k] === 1 ? 0 : 1; S.type[l] = o[k + 1]; S.lvl[l] = o[k + 2]; S.lock[l] = o[k + 6]; if (first) { pop[l] = o[k + 3]; land[l] = o[k + 4]; terr[l] = o[k + 5]; } }
    if (first) { for (let l = 0; l < L; l++) { let q = 0; for (const n of R1[l]) if (terr[n] === 2) q = 1; park[l] = q; } first = false; }
    ev.type = o[13]; ev.lot = o[14]; ev.start = S.day + o[15]; ev.end = S.day + o[16];
    economy(S, true);
    if (prev) books(o);
    prev = { own: S.own.slice(), type: S.type.slice(), lvl: S.lvl.slice(), owned: S.owned[1], hype: S.hype[1], inc: income.slice(), cash: S.cash[0] };
    S.cash[1] = rCash; S.debt[1] = rDebt;
  }
  function books(o) {
    let spent = 0; const p = prev;
    for (let l = 0; l < L; l++) {
      const was = p.own[l], now = S.own[l];
      if (now === 1 && was === -1) spent += Math.floor(land[l] * (1 + 0.07 * p.owned)) + cost(S.type[l], 1);
      else if (now === 1 && was === 1 && S.lvl[l] > p.lvl[l]) spent += cost(S.type[l], S.lvl[l]);
      else if (was !== now && was >= 0) { const A = land[l] + 0.75 * CUM[p.type[l]][p.lvl[l]], c = Math.floor(A * 2.1 + Math.max(0, p.inc[l]) * 12); if (was === 0 && now === 1) spent += c; else if (was === 1 && now === 0) spent -= Math.floor(c * 0.6); else if (was === 1 && now === -1) spent -= Math.floor(A * 0.8); }
    }
    if (S.hype[1] === 7 && p.hype === 0) spent += 20 + 5 * p.owned;
    if (rCash - spent < 0) { const need = Math.ceil(spent - rCash); rDebt += need; rCash += need; } // it must have borrowed
    rCash += S.earn[1] + rDebtInterestFix() - spent;
  }
  const rDebtInterestFix = () => 0;

  /* ------------------------------ MODEL: the economy in my head ------------------------------ */
  const income = new Float64Array(L), tot = new Float64Array(L), res = new Float64Array(L), smog = new Uint8Array(L), W0 = new Float64Array(L);
  const inR2 = (a, b) => dist(a, b) <= 2;
  const shops = new Uint8Array(L), towers = new Uint8Array(L);
  function economy(s, withEvent) {
    const own = s.own, type = s.type, lvl = s.lvl; let ns = 0, nt = 0, s0 = 0, s1 = 0, n0 = 0, n1 = 0, e0 = 0, e1 = 0;
    tot.fill(1.2); smog.fill(0);
    const a0 = ATTR[s.price[0]] * (withEvent && s.hype[0] > 0 ? 1.6 : 1), a1 = ATTR[s.price[1]] * (withEvent && s.hype[1] > 0 ? 1.6 : 1);
    for (let l = 0; l < L; l++) { const o = own[l]; if (o < 0) continue; const t = type[l], v = lvl[l]; income[l] = 0;
      if (t === SHOP) { shops[ns++] = l; const w = v * (o ? a1 : a0); W0[l] = w; const r = R2[l], q = RW[l]; for (let k = 0; k < r.length; k++) tot[r[k]] += w * q[k]; if (o) n1 += v; else n0 += v; }
      else if (t === FACTORY) { if (o) s1 += 3 * v; else s0 += 3 * v; const r = R1[l]; for (let k = 0; k < r.length; k++) smog[r[k]]++; }
      else if (t === TOWER) towers[nt++] = l; }
    const m0 = MARG[s.price[0]] * (0.6 + 0.4 * (n0 > 0 ? Math.min(1, s0 / n0) : 0)) * 0.085, m1 = MARG[s.price[1]] * (0.6 + 0.4 * (n1 > 0 ? Math.min(1, s1 / n1) : 0)) * 0.085;
    const live = withEvent && ev.type > 0 && s.day >= ev.start && s.day < ev.end;
    for (let c = 0; c < L; c++) { if (terr[c]) { res[c] = 0; continue; } let x = pop[c]; const h = type[c] === HOUSE; if (h) x += 38 * lvl[c]; const g = smog[c]; if (g) x *= 1 - 0.14 * (g > 4 ? 4 : g);
      if (live && inR2(c, ev.lot)) x *= ev.type === 1 ? 2 : 0.35;
      if (h) income[c] = x * 0.05 * (park[c] ? 1.35 : 1); res[c] = x / tot[c]; }
    for (let i = 0; i < ns; i++) { const l = shops[i], r = R2[l], q = RW[l]; let x = 0; for (let k = 0; k < r.length; k++) x += res[r[k]] * q[k]; income[l] = x * W0[l] * (own[l] ? m1 : m0); }
    // towers read neighbours' income after upkeep when those neighbours come earlier in the lot scan
    const flip = 0; for (let i = 0; i < nt; i++) { const l = towers[i], o = own[l], r = R1[l]; let g = 0; for (let k = 0; k < r.length; k++) { const n = r[k]; if (own[n] === o && type[n] !== TOWER) g += income[n] - (n < l ? lvl[n] * 0.7 : 0); } income[l] = g * 0.16 * lvl[l]; }
    for (let l = 0; l < L; l++) { const o = own[l]; if (o < 0) continue; const y = income[l] -= lvl[l] * 0.7; if (o) e1 += y; else e0 += y; }
    if (s0 > n0) e0 += 2.2 * Math.sqrt(s0 - n0); if (s1 > n1) e1 += 2.2 * Math.sqrt(s1 - n1);
    s.earn[0] = e0 - s.debt[0] * 0.018; s.earn[1] = e1 - s.debt[1] * 0.018;
  }
  const asset = (s, l) => land[l] + 0.75 * CUM[s.type[l]][s.lvl[l]];
  function assets(s, i) { let v = 0; for (let l = 0; l < L; l++) if (s.own[l] === i) v += asset(s, l); return v; }

  /* ------------------------------ VALUATION: what each order is worth ------------------------------ */
  // An order: {op, lot, type, c: cash needed, loss: net worth given up at once, d: income swing per day (mine up + rival's down), mine}
  let KAP = P.kap; // hurting the rival counts less than growing, and the balance may drift through the match
  function options(s, me) { KAP = P.kap + (P.kl - P.kap) * s.day / 120;
    const out = [], r = 1 - me; economy(s, false); const b0 = s.earn[me], b1 = s.earn[r]; const inc = income.slice();
    const swing = () => { economy(s, false); return [s.earn[me] - b0, b1 - s.earn[r]]; };
    const mult = 1 + 0.07 * s.owned[me]; let myShops = 0, bal = 0;
    for (let l = 0; l < L; l++) if (s.own[l] === me) { if (s.type[l] === SHOP) { myShops++; bal -= s.lvl[l]; } if (s.type[l] === FACTORY) bal += 3 * s.lvl[l]; }
    for (let l = 0; l < L; l++) {
      const o = s.own[l];
      if (o === -1 && !terr[l]) { let adj = 0; for (const n of R1[l]) if (s.own[n] === me && s.type[n] !== TOWER) adj++;
        const lc = Math.floor(land[l] * mult);
        for (let t = 1; t <= 4; t++) { if (t === TOWER && adj < 3) continue; s.own[l] = me; s.type[l] = t; s.lvl[l] = 1; const q = swing(); const c = lc + cost(t, 1); out.push({ op: 1, lot: l, type: t, c, loss: lc - land[l] + 0.25 * cost(t, 1), a: q[0], b: q[1], d: q[0] + KAP * q[1] }); }
        s.own[l] = -1; s.type[l] = 0; s.lvl[l] = 0; }
      else if (o === me && s.lvl[l] < MAXLV) { const c = cost(s.type[l], s.lvl[l] + 1); s.lvl[l]++; const q = swing(); s.lvl[l]--; out.push({ op: 2, lot: l, type: s.type[l], c, loss: 0.25 * c, a: q[0], b: q[1], d: q[0] + KAP * q[1] }); }
      else if (o === r && P.tk < 9 && s.lock[l] === 0) { const A = asset(s, l), c = Math.floor(A * 2.1 + Math.max(0, inc[l]) * 12); if (c < s.cash[me] + s.earn[me] * 4) { s.own[l] = me; const q = swing(); s.own[l] = r; out.push({ op: 4, lot: l, type: s.type[l], c, loss: (c - A) + P.tk * (0.6 * c - A), gift: 0.6 * c, a: q[0], b: q[1], d: q[0] + KAP * q[1] }); } }
    }
    const p0 = s.price[me]; for (let p = 0; p < 3; p++) if (p !== p0) { s.price[me] = p; const q = swing(); out.push({ op: 5, lot: 0, type: p, c: 0, loss: 0, a: q[0], b: q[1], d: q[0] + KAP * q[1] }); } s.price[me] = p0;
    if (P.repay && s.debt[me] > 1 && s.cash[me] >= 1) { const c = Math.min(Math.floor(s.cash[me]), s.debt[me]); out.push({ op: 7, lot: 0, type: 0, c, loss: 0, a: c * 0.018, b: 0, d: c * 0.018 }); }
    if (P.promo && s.hype[me] === 0) { economy(s, true); const h0 = s.earn[me], h1 = s.earn[r]; s.hype[me] = 8; economy(s, true); s.hype[me] = 0; const a = s.earn[me] - h0, b = h1 - s.earn[r], H = 120 - s.day, c = 20 + 5 * s.owned[me]; out.push({ op: 8, lot: 0, type: 0, c, loss: c, a, b, d: (a + KAP * b) * Math.min(8, H) / H }); }
    s.earn[me] = b0; s.earn[r] = b1; return out;
  }
  // lam = what a coin in hand is worth beyond its face, found so that the coming days' best orders just fit the purse
  const worth = (x, H, lam) => x.d * H * (1 + lam * P.g) - x.loss - lam * (x.c + (x.gift || 0) * P.gift);
  function shadow(list, H, purse, n) {
    let lo = 0, hi = 12; const v = new Float64Array(list.length);
    for (let it = 0; it < 12; it++) { const lam = it === 0 ? 0 : (lo + hi) / 2; let spend = 0; for (let i = 0; i < list.length; i++) v[i] = worth(list[i], H, lam); const used = new Uint8Array(L);
      for (let k = 0; k < n; k++) { let b = -1, bv = 0; for (let i = 0; i < v.length; i++) if (v[i] > bv && !used[list[i].lot]) { bv = v[i]; b = i; } if (b < 0) break; used[list[b].lot] = 1; spend += list[b].c; }
      if (it === 0 && spend <= purse) return 0; if (it) { if (spend > purse) lo = lam; else hi = lam; } }
    return hi;
  }

  /* ------------------------------ FORESIGHT: play a future in the head ------------------------------ */
  const T = mk();
  function copy(t, s) { t.day = s.day; t.own.set(s.own); t.type.set(s.type); t.lvl.set(s.lvl); t.lock.set(s.lock); for (let i = 0; i < 2; i++) { t.cash[i] = s.cash[i]; t.debt[i] = s.debt[i]; t.price[i] = s.price[i]; t.hype[i] = s.hype[i]; t.owned[i] = s.owned[i]; } }
  function can(s, me, x) { // is this order still possible in the imagined city, and at what price?
    const l = x.lot; if (x.op === 1) { if (s.own[l] !== -1) return -1; return Math.floor(land[l] * (1 + 0.07 * s.owned[me])) + cost(x.type, 1); }
    if (x.op === 2) { if (s.own[l] !== me || s.lvl[l] >= MAXLV) return -1; return cost(s.type[l], s.lvl[l] + 1); }
    if (x.op === 4) { if (s.own[l] !== 1 - me || s.lock[l] > 0) return -1; return Math.floor(asset(s, l) * 2.1 + Math.max(0, income[l]) * 12); }
    if (x.op === 7) return s.debt[me] > 1 && s.cash[me] >= 1 ? Math.min(Math.floor(s.cash[me]), s.debt[me]) : -1;
    if (x.op === 8) return s.hype[me] > 0 ? -1 : 20 + 5 * s.owned[me];
    return x.op === 5 && s.price[me] === x.type ? -1 : 0; }
  function apply(s, me, x, c) { const l = x.lot; s.cash[me] -= c;
    if (x.op === 1) { s.own[l] = me; s.type[l] = x.type; s.lvl[l] = 1; s.owned[me]++; s.lock[l] = 12; }
    else if (x.op === 2) s.lvl[l]++;
    else if (x.op === 4) { s.own[l] = me; s.owned[me]++; s.owned[1 - me]--; s.cash[1 - me] += Math.floor(c * 0.6); s.lock[l] = 12; }
    else if (x.op === 5) s.price[me] = x.type;
    else if (x.op === 8) s.hype[me] = 8;
    else if (x.op === 7) s.debt[me] -= c;
    else if (x.op === 6) { s.cash[me] += c; const v = Math.max(0, Math.floor(0.6 * assets(s, me) + 40 - s.debt[me])); s.cash[me] += v; s.debt[me] += v; } }
  // Step into the city as it stands after order x, re-price EVERY order there exactly, and add up the best plan that
  // remains open to me. With P.reply the rival's best plan in that same city is held against it.
  function plan(s, me, H, lam) { const o = options(s, me); let sum = 0, wt = 1; const taken = new Uint8Array(L);
    for (let k = 0; k < P.deep; k++) { let bv = 0, b = null; for (const x of o) { if (taken[x.lot] && x.op < 5) continue; const v = worth(x, H, lam); if (v > bv && !x.gone) { bv = v; b = x; } } if (!b) break; sum += wt * bv; wt *= P.fade; b.gone = true; taken[b.lot] = 1; } return sum; }
  function foresee(x, H, lam) { copy(T, S); economy(T, true); const c = can(T, 0, x); if (c < 0) return -1e9; apply(T, 0, x, c); T.day++;
    let v = plan(T, 0, H - 1, lam); if (P.reply) v -= P.reply * plan(T, 1, H - 1, lam); return worth(x, H, lam) + P.trust * v; }

  /* ------------------------------ DECISION ------------------------------ */
  function ranked(s, me, H) {
    const list = options(s, me), credit = Math.max(0, Math.floor(0.6 * assets(s, me) + 40 - s.debt[me]));
    const n = Math.min(P.W, H), lam = shadow(list, H, s.cash[me] + Math.max(0, s.earn[me]) * n * 0.6 + credit * 0.8, n);
    for (const x of list) x.v = worth(x, H, lam);
    return { q: list.filter((x) => x.v > 0).sort((a, b) => b.v - a.v), credit, lam };
  }
  const BORROW = { op: 6, lot: 0, type: 0, c: 0 };
  const dbg = { S, options, economy, income, last: null };
  function instinct(me, q, cash, H) { // the ranked list's own choice, borrowing when coins are the bottleneck
    if (!q.length) return null; const best = q[0]; if (best.c <= cash) return best;
    if (me.credit >= P.bmin && H > 12 && me.lam > P.bl * H) return BORROW;
    const ba = q.find((x) => x.c <= cash), wait = (best.c - cash) / Math.max(0.5, S.earn[0]);
    return ba && (ba.v > best.v * P.set || wait > 3) ? ba : null; }
  function decide() {
    const H = 120 - S.day, me = ranked(S, 0, H), q = me.q, cash = S.cash[0];
    // Instinct proposes; when other orders are nearly as good, look into the city each one leaves behind.
    let pick = instinct(me, q, cash, H); const base = pick;
    if (P.plan && pick && pick.op !== 6 && pick.c <= cash && H > 1) {
      const near = [pick]; for (const x of q) { if (near.length >= P.K || x.v < pick.v * P.near) break; if (x !== pick && x.c <= cash) near.push(x); }
      if (near.length > 1) { let bv = -1e18; for (const x of near) { x.f = foresee(x, H, me.lam); if (x.f > bv) { bv = x.f; pick = x; } } }
    }
    dbg.last = { q, lam: me.lam, base: 0, instinct: base, pick };
    const best = pick; if (!best) return [0, 0, 0, 0];
    if (best.op === 6) return [6, 0, 0, me.credit];
    if (best.c > cash) return [0, 0, 0, 0];
    return [best.op, best.lot, best.type, best.op === 7 ? best.c : best.op === 1 ? Math.floor((cash - best.c) * P.bid) : 0];
  }
  return { act(o) { read(o); return decide(); }, dbg };
}
