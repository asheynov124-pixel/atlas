// A bit-exact copy of the DUEL rules in rival/core (v1.0.0), in C for WebAssembly, for training speed only.
// rival/core stays the authority: fast/check.ts replays matches through both and compares hashState every day.
typedef double f64; typedef unsigned u32; typedef unsigned long long u64;
#define EX(n)  n
#define N 120
#define DAY 240
#define MAXL 2000
#define FOR(i,n) for (int i = 0; i < (n); i++)
static f64 ffloor(f64 x) { return __builtin_floor(x); }
f64 X[32]={3,15,7,1.5,1,1,1,1.5,1.35,.15,.7,1.4,0,1,0,60,3,0}; int BAN[2][16]; f64 TR[61][8]; f64 TAKEN[2];
#define BANNED(s,k) BAN[s][k]
static const f64 COST[9] = {15,60,400,2500,15e3,8e4,5e4,5e5,3e6}, TILT_[9] = {1,0.35,1.25,0.9,1.5,1.25,0,0.7,1};
static const int DRAW[9] = {1,0,2,0,3,3,0,0,0}, NEED[9] = {2,0,4,0,7,7,0,0,0}, EMIT[9] = {0,6,0,0,0,2,0,3,0}, TROUBLE[9] = {0,0,0,2,1,3,0,0,0};
static const int HOME[2] = {25, 94};
static f64 BASE[9], FL[MAXL + 1], GP[MAXL + 1], LAND[N + 2]; static int ready; f64 TILT[9]={1,0.35,1.25,0.9,1.5,1.25,0,0.7,1};
static const f64 LN2 = 0.6931471805599453;
static f64 mexp(f64 x) { if (x != x) return 1; if (x > 700) x = 700; if (x < -700) return 0; f64 k = ffloor(x / LN2 + 0.5); f64 r = x - k * LN2, t = 1, s = 1; for (int i = 1; i < 16; i++) { t = (t * r) / i; s += t; } while (k > 0) { s *= 2; k--; } while (k < 0) { s *= 0.5; k++; } return s; }
static f64 mln(f64 x) { if (!(x > 0)) return -700; f64 k = 0; while (x > 1024) { x /= 1024; k += 10; } while (x > 1.5) { x *= 0.5; k++; } while (x < 0.75) { x *= 2; k--; } f64 y = (x - 1) / (x + 1), y2 = y * y, t = y, s = 0; for (int i = 1; i < 30; i += 2) { s += t / i; t *= y2; } return 2 * s + k * LN2; }
static f64 lg(f64 x) { return mln(1 + (x > 0 ? x : 0)) / 20; }
static u32 RS; static f64 rnd(void) { RS += 0x6d2b79f5u; u32 t = (RS ^ (RS >> 15)) * (1 | RS); t = (t + (t ^ (t >> 7)) * (61 | t)) ^ t; return (f64)(t ^ (t >> 14)) / 4294967296.0; }
// ---- map ----
static int site[N], dis[N], adjI[N + 1], adj[N * 6], ballI[N + 1], ball[N * 20], bw[N * 20], dist[N * N];
static unsigned char con[N][N]; static int deg[N];
static void eadd(int a, int b) { if (!con[a][b]) { con[a][b] = con[b][a] = 1; deg[a]++; deg[b]++; } }
static void edel(int a, int b) { if (con[a][b]) { con[a][b] = con[b][a] = 0; deg[a]--; deg[b]--; } }
static const int DX[4] = {-12, -1, 1, 12};
static int connected(void) { static int st[N]; static unsigned char v[N]; FOR(i, N) v[i] = 0; int n = 1, sp = 0; st[sp++] = 0; v[0] = 1; while (sp) { int a = st[--sp]; FOR(k, 4) { int b = a + DX[k]; if (b >= 0 && b < N && con[a][b] && !v[b]) { v[b] = 1; n++; st[sp++] = b; } } } return n == N; }
static int mapSeed, haveMap;
static void makeMap(int seed) {
  if (haveMap && mapSeed == seed) return; haveMap = 1; mapSeed = seed; RS = (u32)seed;
  FOR(i, N) { deg[i] = 0; FOR(j, N) con[i][j] = 0; }
  static int ea[400], eb[400]; int ne = 0;
  FOR(y, 10) FOR(c, 12) { int i = y * 12 + c; if (c < 11) { eadd(i, i + 1); ea[ne] = i; eb[ne++] = i + 1; } if (y < 9 && (y != 4 || c == 1 || c == 4 || c == 7 || c == 10)) { eadd(i, i + 12); ea[ne] = i; eb[ne++] = i + 12; } }
  FOR(q, ne) { int a = ea[q], b = eb[q], ma = N - 1 - b, mb = N - 1 - a; if (ma * N + mb < a * N + b) continue;
    if (rnd() > 0.2) continue; if (b - a == 12 && a / 12 == 4) continue; edel(a, b); edel(ma, mb);
    if (deg[a] < 2 || deg[b] < 2 || deg[N - 1 - a] < 2 || deg[N - 1 - b] < 2 || !connected()) { eadd(a, b); eadd(ma, mb); } }
  FOR(i, 60) site[i] = site[N - 1 - i] = deg[i] >= 4 ? 3 : rnd() < 0.4 ? 2 : 1;
  FOR(i, N) dis[i] = (i % 12) / 3 + 4 * ((i / 12) / 5);
  int na = 0, nb = 0; adjI[0] = ballI[0] = 0;
  FOR(i, N) { FOR(k, 4) { int b = i + DX[k]; if (b >= 0 && b < N && con[i][b]) adj[na++] = b; } adjI[i + 1] = na; }
  FOR(i, N * N) dist[i] = 99;
  FOR(s, N) { static int q[N]; int h = 0, t = 0; int *D = dist + s * N; D[s] = 0; q[t++] = s; while (h < t) { int a = q[h++]; for (int n = adjI[a]; n < adjI[a + 1]; n++) { int b = adj[n]; if (D[b] == 99) { D[b] = D[a] + 1; q[t++] = b; } } } }
  FOR(i, N) { FOR(j, N) { int d = dist[i * N + j]; if (d <= 2) { ball[nb] = j; bw[nb++] = 4 - d; } } ballI[i + 1] = nb; }
}
// ---- state ----
typedef struct { int n, stops[10], i, next; } Run; typedef struct { int on, p; f64 c; } Bid;
static struct S { int t, over, winner, dirty; signed char own[N], ty[N]; int lv[N], trb[N], since[N], vis[N], lock[N], cap[N]; f64 rate[N], till[N], inv[N], V[N], Q[N], P[N];
  f64 cash[2], earn[2], waste[2]; int cnt[2], takes[2], fires[2], lastTake[2], hold[2], nr[2]; Run run[2][5]; Bid bid[2]; f64 v[2][16], taste[2][9], up[2][9], build[2], pat[2]; } S;
f64 OBS[2][184], ACT[2][16], STATS[2][40]; // stats: 0-8 built by type, 9 renovated, 10 taken, 11 fires, 12 upgrades(tier), 13 contested, 14 lead days, 15 cash held (sum of cash/earn), 16-31 mean action, 32 day of last lead change, 33 lead changes, 34 deepest hole
static f64 DR[N];
static void init(void) {  const f64 G = 1.12; f64 EXPO = mln(2) / (10 * mln(G)); FOR(i, 9) BASE[i] = 2 * mexp(EXPO * mln(COST[i] / 15)) * TILT[i]; f64 d = 1; FOR(l, MAXL + 1) { if (l && l % 10 == 0) d *= 2; FL[l] = l ? d * (1 + 0.05 * (l % 10)) : 0; GP[l] = l ? GP[l - 1] * G : 1; } FOR(i, N + 2) LAND[i] = i ? LAND[i - 1] * X[8] : 1; }
static void settle(int p) { f64 r = S.rate[p]; int dt = S.t - S.since[p]; if (r > 0 && dt > 0) { f64 c = r * S.cap[p], x = S.till[p] + r * dt, top = S.till[p] > c ? S.till[p] : c; if (x > top) { S.till[p] = top; S.waste[S.own[p]] += x - top; } else S.till[p] = x; } S.since[p] = S.t; }
static f64 neighbours(int p, int k, int L) {
  int same = 0, ws = 0, th = 0, mask = 0, tm = 0;
  for (int n = adjI[p]; n < adjI[p + 1]; n++) { int j = adj[n], y = S.ty[j]; if (y < 0) continue; if (y == k) same++; else { mask |= 1 << y; if (S.lv[j] >= L) tm |= 1 << y; } if (y == 3) ws++; else if (y == 5) th++; }
  f64 sm = -X[9] * same, x = 1 + sm;
  if (k == 2) x += 0.3 * (ws > 2 ? 2 : ws) + 0.25 * (th > 2 ? 2 : th); else if (k == 4) x += 0.3 * (ws > 2 ? 2 : ws); else if (k == 5) x += 0.2 * __builtin_popcount(mask); else if (k == 7) x += 0.4 * (th > 2 ? 2 : th); else if (k == 8) x = 0.4 + 0.35 * __builtin_popcount(tm) + sm;
  return x < 0.4 ? 0.4 : x > 2.5 ? 2.5 : x;
}
static const f64 STAGE[4] = {1, 0.8, 0.5, 0};
static f64 rateOf(int p) { int k = S.ty[p]; if (k < 0 || k == 6) return 0; int L = S.lv[p]; f64 f = 1; if (NEED[k]) { f64 v = S.V[p]; f = (2 * v) / (v + NEED[k] * (1 + L / 10)); } return BASE[k] * FL[L] * f * neighbours(p, k, L) * STAGE[S.trb[p] / 10] * 1.0; }
static void one(int p) { f64 r = rateOf(p); if (r != S.rate[p]) { settle(p); S.rate[p] = r; } }
static void place(int side, int p, int k) { if (S.own[p] < 0) { S.cnt[side]++; S.inv[p] = 0; S.trb[p] = 0; S.till[p] = 0; S.since[p] = S.t; S.vis[p] = S.t; S.rate[p] = 0; } S.own[p] = side; S.ty[p] = k; S.lv[p] = 1; S.inv[p] += COST[k]; }
static int EP_;
static void full(void) { EP_++;
  FOR(i, N) S.V[i] = 0; FOR(i, N) if (S.cap[i] != 120) { settle(i); S.cap[i] = 120; }
  FOR(i, N) if (S.ty[i] == 6 && X[6]) for (int n = ballI[i]; n < ballI[i + 1]; n++) { int j = ball[n]; if (S.cap[j] != 360) { settle(j); S.cap[j] = 360; } }
  FOR(j, N) DR[j] = S.ty[j] >= 0 ? DRAW[S.ty[j]] * (1 + S.lv[j] / 10) : 0;
  FOR(i, N) { f64 pe = site[i]; int k = S.ty[i];
    if (k >= 0 && EMIT[k]) { f64 e = EMIT[k] * (1 + S.lv[i] / 10) * 1; if (k == 1 || k == 7) for (int n = adjI[i]; n < adjI[i + 1]; n++) if (S.ty[adj[n]] == 3) { e *= 0.6; break; } if (S.trb[i] >= 20) e *= 0.5; pe += e; }
    S.P[i] = pe; f64 q = 8; int a = ballI[i], b = ballI[i + 1]; for (int n = a; n < b; n++) q += bw[n] * DR[ball[n]]; S.Q[i] = q; f64 f = (pe * 4096) / q;
    for (int n = a; n < b; n++) { int j = ball[n]; f64 d = DR[j]; if (d != 0) S.V[j] += ffloor(f * (bw[n] * d) + 0.5); } }
  FOR(i, N) S.V[i] /= 4096; FOR(i, N) one(i); S.dirty = 0;
}
static f64 upCost(int p) { return COST[S.ty[p]] * GP[S.lv[p]]; }
static f64 landCost(int side, int p) { return 25 * site[p] * LAND[S.cnt[side] > 0 ? S.cnt[side] - 1 : 0]; }
static f64 calmCost(int p) { f64 b = BASE[S.ty[p]]; return 20 * (b != 0 ? b : BASE[0]) * FL[S.lv[p]] * 1.0; }
static void upgrade(int side, int p) { f64 c = upCost(p); int k = S.ty[p]; S.cash[side] -= c; S.inv[p] += c; int T = S.lv[p] / 10; S.lv[p]++; int T2 = S.lv[p] / 10; if (T2 != T) { STATS[side][12]++; if (k == 3 || DRAW[k] || EMIT[k]) S.dirty = 1; } one(p); for (int n = adjI[p]; n < adjI[p + 1]; n++) if (S.ty[adj[n]] == 8) one(adj[n]); }
static int takeable(int side, int p) { if (S.own[p] != 1 - side) return 0; if (S.trb[p] < 10 && S.t - S.vis[p] < DAY) return 0; if (dis[p] == dis[HOME[1 - side]]) return 0; int x = 0; for (int n = adjI[p]; n < adjI[p + 1]; n++) { int o = S.own[adj[n]]; if (o >= 0) x += o == side ? 1 : -1; } return x > 0; }
static int inReach(int side, int p) { for (int n = ballI[p]; n < ballI[p + 1]; n++) if (S.own[ball[n]] == side) return 1; return 0; }
static f64 OUT[9], EXT[9], C1[N], C2[N], C3[N]; static int cEp[N]; // crowd sums are whole numbers, so their order cannot matter
static void estimate(int side, int p, f64 most) { // most: money left for the building; types above it are skipped
  int a = ballI[p], b = ballI[p + 1]; f64 ev = 0, near = 0;
  if (cEp[p] != EP_) { cEp[p] = EP_; f64 v1 = 0, v2 = 0, v3 = 0; for (int n = a; n < b; n++) { int i = ball[n], w = bw[n]; f64 pe = S.P[i] * w * 4096, qi = S.Q[i]; v1 += ffloor(pe / (qi + w) + 0.5); v2 += ffloor((pe * 2) / (qi + w * 2) + 0.5); v3 += ffloor((pe * 3) / (qi + w * 3) + 0.5); } C1[p] = v1 / 4096; C2[p] = v2 / 4096; C3[p] = v3 / 4096; }
  for (int q = a; q < b; q++) { int n = side ? a + b - 1 - q : q, i = ball[n]; if (S.own[i] != side) continue; near += S.rate[i]; int k = S.ty[i]; if (k >= 0 && DRAW[k] && S.V[i] > 0) { f64 T = 1 + S.lv[i] / 10, nd = NEED[k] * T; ev += ((((S.rate[i] / S.V[i]) * nd) / (S.V[i] + nd)) * bw[n] * DRAW[k] * T) / S.Q[p]; } }
  f64 ws = 0, th = 0; int cnt[9] = {0}, mask = 0; for (int q = adjI[p]; q < adjI[p + 1]; q++) { int j = adj[side ? adjI[p] + adjI[p + 1] - 1 - q : q], y = S.ty[j]; if (y >= 0) { cnt[y]++; mask |= 1 << y; } if (S.own[j] != side) continue; if (y == 2) { ws += S.rate[j]; th += S.rate[j]; } else if (y == 4) ws += S.rate[j]; }
  int nw = cnt[3] > 2 ? 2 : cnt[3], nt = cnt[5] > 2 ? 2 : cnt[5];
  FOR(k, 9) { if (COST[k] > most) continue; if (k == 6) { OUT[6] = S.cap[p] > 120 ? 0 : near * 0.05; EXT[6] = 0; continue; } f64 f = 1; if (NEED[k]) { f64 v = DRAW[k] == 1 ? C1[p] : DRAW[k] == 2 ? C2[p] : C3[p]; f = (2 * v) / (v + NEED[k]); }
    f64 sm = -X[9] * cnt[k], x = 1 + sm; if (k == 2) x += 0.3 * nw + 0.25 * nt; else if (k == 4) x += 0.3 * nw; else if (k == 5) x += 0.2 * __builtin_popcount(mask & ~32); else if (k == 7) x += 0.4 * nt; else if (k == 8) x = 0.4 + 0.35 * __builtin_popcount(mask & ~256) + sm; x = x < 0.4 ? 0.4 : x > 2.5 ? 2.5 : x;
    OUT[k] = BASE[k] * f * x * 1.0; EXT[k] = ev * EMIT[k] + (k == 3 ? 0.25 * ws : k == 5 ? 0.2 * th : 0); }
}
typedef struct { int p, k; f64 c; } Move;
static Move chooseHand(int side) {
  f64 *v_ = S.v[side], cash = S.cash[side] * (1 - 0.2 * (v_[10] + 1)), best = 0; Move m = {-1, -1, 0};
  FOR(i, N) { int p = side ? N - 1 - i : i, o = S.own[p]; if (o == 1 - side) continue; int k0 = S.ty[p];
    if (o == side && k0 >= 0) { if (k0 == 6) continue; f64 c = COST[k0] * GP[S.lv[p]]; if (c > cash || S.lv[p] >= MAXL) continue; f64 v = ((0.0718 * S.rate[p]) / c) * S.up[side][k0]; if (v > best) { best = v; m.p = p; m.k = -1; m.c = c; } continue; }
    if (o < 0 && (S.lock[p] > S.t || !inReach(side, p))) continue; f64 lc = o < 0 ? landCost(side, p) : 0; if (lc + 15 > cash) continue;
    estimate(side, p, (cash - lc) * 1.000001 + 1); int near = 0; for (int q = adjI[p]; q < adjI[p + 1]; q++) { int w = S.own[adj[q]]; if (w == side) near += 1; else if (w == 1 - side) near += 64; }
    f64 nm = 1 + 0.2 * ((near & 63) * v_[12] + (near >> 6) * v_[13]);
    FOR(k, 9) { f64 c = lc + COST[k]; if (c > cash) continue; if (BANNED(side,k)) continue; f64 v = ((OUT[k] + EXT[k]) / c) * S.build[side] * S.taste[side][k] * nm; if (v > best) { best = v; m.p = p; m.k = k; m.c = c; } } }
  return m;
}
static void applyHand(int side, Move h) { if (h.p < 0) return; if (h.k < 0) { upgrade(side, h.p); return; } f64 land = S.own[h.p] < 0 ? h.c - COST[h.k] : 0; S.cash[side] -= h.c; place(side, h.p, h.k); S.inv[h.p] += land; S.dirty = 1; STATS[side][h.k]++; }
static int levelFor(int k, f64 v) { if (v < COST[k]) return 0; f64 need = (v / COST[k]) * (1.12 - 1) + 1; int lo = 1, hi = MAXL; while (lo < hi) { int m = (lo + hi + 1) >> 1; if (GP[m] <= need) lo = m; else hi = m - 1; } return lo; }
typedef struct { int p, k, L; } Reno;
static Reno chooseReno(int side) { f64 bs = X[11]; if (BAN[side][9]) return (Reno){-1,-1,0}; Reno r = {-1, -1, 0};
  for (int i = (S.t / DAY) & 3; i < N; i += 4) { int p = side ? N - 1 - i : i, k0 = S.ty[p]; if (S.own[p] != side || k0 == 6 || k0 < 0) continue; estimate(side, p, 1e300);
    f64 oc = S.rate[p] + EXT[k0] * (EMIT[k0] ? 1 + S.lv[p] / 10 : 1); if (oc == 0 || oc != oc) oc = 1e-9;
    FOR(k, 9) { if (k == k0 || k == 6 || BANNED(side,k)) continue; int L = levelFor(k, X[10] * S.inv[p]); if (L < 1) continue; int T = L / 10; f64 v = OUT[k] * FL[L]; if (NEED[k]) v /= 1 + T * 0.35; v += EXT[k] * (EMIT[k] ? 1 + T : 1); f64 g = (v * S.up[side][k]) / S.up[side][k0] / oc; if (g > bs) { bs = g; r.p = p; r.k = k; r.L = L; } } }
  return r; }
static void renovate(int side, Reno r) { settle(r.p); S.ty[r.p] = r.k; S.lv[r.p] = r.L; S.inv[r.p] *= X[10]; S.dirty = 1; STATS[side][9]++; }
static void planRoutes(int side, int first) {
  static int own[N]; static unsigned char cov[N]; int n = 0; FOR(j, N) { int i = side ? N - 1 - j : j; cov[i] = 0; if (S.own[i] == side && S.ty[i] != 6) { int q = n++; while (q > 0 && S.rate[own[q - 1]] < S.rate[i]) { own[q] = own[q - 1]; q--; } own[q] = i; } }
  int old = S.nr[side], onext[5]; FOR(i, old) onext[i] = S.run[side][i].next; int max = 1 + S.cnt[side] / 8; if (max > 5) max = 5; int R = 0;
  for (; R < max; R++) { int st = -1; FOR(q, n) if (!cov[own[q]]) { st = own[q]; break; } if (st < 0) break; Run *r = &S.run[side][R]; r->n = 1; r->stops[0] = st; cov[st] = 1; int len = 0;
    while (r->n < 10) { int c = r->stops[r->n - 1] * N, b = -1, bd = 0; f64 bs = -1; FOR(q, n) { int p = own[q]; if (!cov[p]) { int d = dist[c + p]; if (d <= 3) { f64 v = S.rate[p] / (d * d); if (v > bs) { bs = v; b = p; bd = d; } } } } if (b < 0 || len + bd > 12) break; len += bd; cov[b] = 1; r->stops[r->n++] = b; }
    r->i = 0; r->next = first ? 10 : R < old ? onext[R] : S.t; }
  S.nr[side] = R;
}
static f64 takePrice(int p) { return X[3] * S.inv[p]; }
static void dayChange(void) {
  static int D[N]; FOR(i, N) { if (S.own[i] < 0) continue; int g = (S.ty[i] >= 0 ? TROUBLE[S.ty[i]]*(int)X[5] : 0) - 1; for (int n = adjI[i]; n < adjI[i + 1]; n++) { int j = adj[n]; if (S.trb[j] >= 20) g += 2; if (S.ty[j] == 6) g -= 1; } D[i] = g; }
  FOR(i, N) { if (S.own[i] < 0) continue; if (S.trb[i] >= 30) { S.trb[i] = 10; S.dirty = 1; continue; } int o = S.trb[i], n = o + D[i]; if (n > 30) n = 30; if (n < 0) n = 0; if (n >= 30) { if (S.ty[i] >= 0) { int L = S.lv[i] - 2; S.lv[i] = L < 1 ? 1 : L; } S.fires[S.own[i]]++; STATS[S.own[i]][11]++; } if (n / 10 != o / 10) S.dirty = 1; S.trb[i] = n; }
  Bid win[2] = {{0}, {0}}; FOR(side, 2) if (S.bid[side].on) { Bid B = S.bid[side]; if (takeable(side, B.p) && S.cash[side] >= B.c) win[side] = B; S.bid[side].on = 0; }
  f64 p0 = win[0].on ? win[0].c : 0, p1 = win[1].on ? win[1].c : 0; if (p0 != 0 || p1 != 0) { S.cash[0] = S.cash[0] - p0 + p1*X[4]; S.cash[1] = S.cash[1] - p1 + p0*X[4]; TAKEN[0]+=p0; TAKEN[1]+=p1; }
  FOR(side, 2) if (win[side].on) { int p = win[side].p; settle(p); S.own[p] = side; S.cnt[side]++; S.cnt[1 - side]--; S.till[p] = 0; S.vis[p] = S.t; S.takes[side]++; S.lastTake[side] = S.t; S.dirty = 1; STATS[side][10]++; }
  Bid nb[2] = {{0}, {0}}; FOR(side, 2) { f64 a = S.v[side][15]; if (a <= -0.5 || S.t - S.lastTake[side] < DAY) continue; f64 cash = S.cash[side] * (0.5 + 0.5 * a), v = 0; int bp = -1; FOR(i, N) { int p = side ? N - 1 - i : i; if (S.rate[p] > v && S.own[p] == 1 - side && takePrice(p) <= cash && takeable(side, p)) { v = S.rate[p]; bp = p; } } if (bp >= 0) { nb[side].on = 1; nb[side].p = bp; nb[side].c = takePrice(bp); } }
  FOR(side, 2) if (nb[side].on) S.bid[side] = nb[side];
}
static void beat(void) {
  S.t += 10; int t = S.t, b = t / 10;
  FOR(side, 2) FOR(ri, S.nr[side]) { Run *r = &S.run[side][ri]; if (r->next > t || !r->n) continue; if (r->i >= r->n) r->i = 0; int p = r->stops[r->i];
    if (S.own[p] == side) { settle(p); f64 x = S.till[p]; S.till[p] = 0; S.cash[side] += x; S.earn[side] += x; S.vis[p] = t; int k = S.ty[p];
      if (k >= 0) { if (!BAN[side][10] && S.trb[p] >= (S.v[side][14] > 0 ? 10 : 20)) { f64 c = calmCost(p); if (S.cash[side] >= c) { S.cash[side] -= c; S.trb[p] = S.trb[p] > 10 ? S.trb[p] - 10 : 0; S.dirty = 1; one(p); } } else if (k != 6 && S.lv[p] < MAXL && upCost(p) * (S.pat[side] > 1 ? S.pat[side] : 1) <= S.cash[side]) upgrade(side, p); } }
    r->i = (r->i + 1) % r->n; int d = dist[p * N + r->stops[r->i]]; r->next = t + 10 * (d < 1 ? 1 : d); }
  if (b % 8 == 0) { Move h0 = chooseHand(0), h1 = chooseHand(1);
    if (h0.p >= 0 && h0.p == h1.p) { int p = h0.p, x = 0; for (int n = adjI[p]; n < adjI[p + 1]; n++) { int o = S.own[adj[n]]; if (o == 0) x++; else if (o == 1) x--; } if (x > 0) h1.p = -1; else if (x < 0) h0.p = -1; else { h0.p = h1.p = -1; S.lock[p] = t + 3 * DAY; STATS[0][13]++; STATS[1][13]++; } }
    applyHand(0, h0); applyHand(1, h1); }
  if (S.dirty && b % 8 == 0) full();
  if (b % 24 == 0) { dayChange(); if (b % 72 == 0) { Reno r0 = chooseReno(0), r1 = chooseReno(1); if (r0.p >= 0) renovate(0, r0); if (r1.p >= 0) renovate(1, r1); } planRoutes(0, 0); planRoutes(1, 0); }
  if (S.dirty && b % 24 == 0) full();
}
static void districts(int *r) { f64 a[8] = {0}, b[8] = {0}; r[0] = r[1] = 0; FOR(i, N) { if (S.own[i] == 0) a[dis[i]] += S.rate[i]; int q = N - 1 - i; if (S.own[q] == 1) b[dis[q]] += S.rate[q]; } FOR(d, 8) { if (a[d] > b[d]) r[0]++; else if (b[d] > a[d]) r[1]++; } }
static f64 income(int side) { f64 x = 0; FOR(i, N) { int p = side ? N - 1 - i : i; if (S.own[p] == side) x += S.rate[p]; } return x; }
static int leadS;
void EX(start)(int seed) { init(); makeMap(seed); __builtin_memset(&S, 0, sizeof S); __builtin_memset(STATS, 0, sizeof STATS); S.winner = -1; leadS = 0; FOR(i, N) { S.own[i] = S.ty[i] = -1; S.cap[i] = 120; } S.cash[0] = S.cash[1] = 500; S.lastTake[0] = S.lastTake[1] = -99999; FOR(s, 2) place(s, HOME[s], 0); full(); FOR(s, 2) planRoutes(s, 1); }
int EX(day)(void) { // one day from ACT[0], ACT[1]; returns over
  if (S.over) return 1;
  FOR(s, 2) { FOR(i, 16) { f64 x = ACT[s][i]; S.v[s][i] = x > 1 ? 1 : x < -1 ? -1 : x == x ? x : 0; STATS[s][16 + i] += S.v[s][i]; } FOR(i, 9) { S.taste[s][i] = mexp(1.3862943611198906 * S.v[s][i]); S.up[s][i] = mexp(1.3862943611198906 * 0.5 * S.v[s][i]); } S.build[s] = mexp(1.0986122886681098 * S.v[s][9]); S.pat[s] = mexp(2.302585092994046 * (S.v[s][11] + X[7])); }
  FOR(q, 24) beat();
  int h[2]; districts(h); int d = S.t / DAY; FOR(s, 2) S.hold[s] = h[s] >= X[2] ? S.hold[s] + 1 : 0;
  if (d >= X[1] && (S.hold[0] >= X[0] || S.hold[1] >= X[0])) { S.over = 1; S.winner = S.hold[0] >= X[0] ? 0 : 1; } else if (d >= 60) { S.over = 1; S.winner = S.earn[0] > S.earn[1] ? 0 : S.earn[1] > S.earn[0] ? 1 : -1; }
  { f64*q=TR[d]; q[0]=S.earn[0];q[1]=S.earn[1];q[2]=income(0);q[3]=income(1);q[4]=h[0];q[5]=h[1];q[6]=S.cash[0];q[7]=S.cash[1]; }
  f64 x = S.earn[0] + S.earn[1], z = x > 0 ? (S.earn[0] - S.earn[1]) / x : 0; if (-z > STATS[0][34]) STATS[0][34] = -z; if (z > STATS[1][34]) STATS[1][34] = z; if (z > 0) STATS[0][14]++; else if (z < 0) STATS[1][14]++; int nl = z > 0.01 ? 1 : z < -0.01 ? -1 : leadS; if (nl != leadS) { if (leadS) FOR(s, 2) { STATS[s][33]++; STATS[s][32] = d; } leadS = nl; }
  FOR(s, 2) STATS[s][15] += S.cash[s] / (S.earn[s] + 500);
  return S.over;
}
void EX(see)(int side) { f64 *out = OBS[side]; FOR(i, 184) out[i] = 0; int him = 1 - side; f64 inv[9] = {0}, tot = 0;
  FOR(i, N) { int p = side ? N - 1 - i : i, d = side ? 7 - dis[p] : dis[p], o = S.own[p], b = d * 20; out[b + 17] += site[p]; if (o < 0) { out[b + 16] += 1; continue; } int c = b + (o == side ? 0 : 8); out[c] += 1; out[c + 1] += S.rate[p]; out[c + 2] += S.inv[p]; out[c + 3] += S.V[p]; out[c + 4] += S.P[p] - site[p]; out[c + 5] += S.trb[p]; if (S.t - S.vis[p] >= DAY) out[c + 6] += 1; if (takeable(1 - o, p)) out[c + 7] += 1; if (o == side) { if (S.ty[p] >= 0) inv[S.ty[p]] += S.inv[p]; tot += S.inv[p]; } }
  FOR(d, 8) { int b = d * 20; f64 people = 0, won = 0; for (int c = b; c <= b + 8; c += 8) { f64 n = out[c]; people += out[c + 4]; won += out[c + 3]; out[c] = n / 15; out[c + 1] = lg(out[c + 1]); out[c + 2] = lg(out[c + 2]); out[c + 3] /= 100; out[c + 4] /= 100; out[c + 5] = n != 0 ? out[c + 5] / n / 30 : 0; out[c + 6] /= 15; out[c + 7] /= 15; } f64 st = out[b + 17], fr = people + st - won; out[b + 16] /= 15; out[b + 17] = st / 45; out[b + 18] = fr > 0 ? fr / 100 : 0; int cx = (d % 4) * 3 + 1, cy = d < 4 ? 2 : 7; out[b + 19] = dist[HOME[side] * N + (side ? N - 1 - (cy * 12 + cx) : cy * 12 + cx)] / 15.0; }
  int h[2]; districts(h); f64 *g = out + 160; g[0] = (f64)S.t / DAY / 60; g[1] = lg(S.cash[side]); g[2] = lg(S.cash[him]); g[3] = lg(income(side)); g[4] = lg(income(him)); g[5] = lg(S.earn[side]); g[6] = lg(S.earn[him]); g[7] = S.cnt[side] / 60.0; g[8] = S.cnt[him] / 60.0; g[9] = h[side] / 8.0; g[10] = h[him] / 8.0; g[11] = S.bid[side].on; g[12] = S.bid[him].on; g[13] = S.t - S.lastTake[side] < DAY ? 1 : 0; FOR(k, 9) g[14 + k] = tot != 0 ? inv[k] / tot : 0; g[23] = S.earn[0] + S.earn[1] > 0 ? S.earn[side] / (S.earn[0] + S.earn[1]) : 0.5; }
static u32 ha, hb; static void w(f64 x) { union { f64 f; u32 u[2]; } z; z.f = x + 0; FOR(i, 2) { u32 u = z.u[i]; ha = (ha ^ u) * 16777619u; hb = (hb ^ (u + (ha >> 13))) * 0x5bd1e995u; hb ^= hb >> 15; } }
u32 HASH[2];
void EX(hash)(void) { ha = 0x811c9dc5; hb = 0x1b873593; w(S.t); w(S.over); w(S.winner); FOR(i, N) { w(S.own[i]); w(S.ty[i]); w(S.lv[i]); w(S.trb[i]); w(-1); w(0); w(S.rate[i]); w(S.till[i]); w(S.since[i]); w(S.inv[i]); w(S.vis[i]); w(S.lock[i]); }
#define P2(v) FOR(q, 2) w(S.v[q]);
  P2(cash) P2(earn) P2(cnt) w(1); w(1); P2(takes) P2(fires) P2(lastTake) P2(hold) P2(waste) FOR(s, 2) FOR(r, S.nr[s]) { w(S.run[s][r].i); w(S.run[s][r].next); FOR(k, S.run[s][r].n) w(S.run[s][r].stops[k]); } HASH[0] = ha; HASH[1] = hb; }
int EX(winner)(void) { return S.winner; } f64 EX(earn)(int s) { return S.earn[s]; } int EX(days)(void) { return S.t / DAY; } int EX(bydist)(void) { return S.over && (S.hold[0] >= X[0] || S.hold[1] >= X[0]); }
// ---- policy network: inputs -> softsign hidden -> 16, with a straight-through linear path ----
// inputs: 0-23 the city-wide numbers obs[160..183], 24-33 ten soft clocks over the 60 days, 34-193 the district numbers.
// genome order: bias[16], skip[nIn*16], hidden: bias[nH], win[nIn*nH], wout[nH*16]
#define MAXP 12000
f64 GEN[8][MAXP]; int NIN[8], NHID[8];
static f64 IN[194];
void EX(think)(int side, int slot) { f64 *o = OBS[side], *g = GEN[slot], *a = ACT[side]; int nI = NIN[slot], nH = NHID[slot]; see(side); FOR(i, 24) IN[i] = o[160 + i]; f64 d = o[160] * 9; FOR(i, 10) { f64 x = d - i; if (x < 0) x = -x; IN[24 + i] = (i == 9 && d > 9) ? 1 : x < 1 ? 1 - x : 0; } if (nI > 34) FOR(i, 160) IN[34 + i] = o[i];
  FOR(j, 16) a[j] = g[j]; g += 16; FOR(i, nI) { f64 x = IN[i]; if (x != 0) FOR(j, 16) a[j] += x * g[j]; g += 16; }
  if (nH) { static f64 h[64]; FOR(k, nH) h[k] = g[k]; g += nH; FOR(i, nI) { f64 x = IN[i]; if (x != 0) FOR(k, nH) h[k] += x * g[k]; g += nH; } FOR(k, nH) { f64 y = h[k], z = y / (1 + (y < 0 ? -y : y)); FOR(j, 16) a[j] += z * g[j]; g += 16; } }
  FOR(j, 16) a[j] = a[j] > 1 ? 1 : a[j] < -1 ? -1 : a[j]; }
int EX(duel)(int seed, int a, int b) { start(seed); while (!S.over) { think(0, a); think(1, b); day(); } return S.winner; }
int *EX(pHid)(void) { return NHID; }
f64 *EX(pObs)(void) { return OBS[0]; } f64 *EX(pAct)(void) { return ACT[0]; } f64 *EX(pStats)(void) { return STATS[0]; } u32 *EX(pHash)(void) { return HASH; } f64 *EX(pGen)(int s) { return GEN[s]; } int *EX(pShape)(void) { return NIN; }

f64 *EX(pX)(void){return X;} int *EX(pBan)(void){return BAN[0];} f64 *EX(pTr)(void){return TR[0];} f64 *EX(pTilt)(void){return TILT;} f64 *EX(pTaken)(void){return TAKEN;}
f64 EX(waste)(int s){return S.waste[s];}
f64 EX(tinc)(int s,int k){f64 x=0;FOR(i,N)if(S.own[i]==s&&S.ty[i]==k)x+=S.rate[i];return x;} f64 EX(tinv)(int s,int k){f64 x=0;FOR(i,N)if(S.own[i]==s&&S.ty[i]==k)x+=S.inv[i];return x;} int EX(tcnt)(int s,int k){int x=0;FOR(i,N)if(S.own[i]==s&&S.ty[i]==k)x++;return x;}
f64 EX(meantrb)(int s){f64 x=0;int n=0;FOR(i,N)if(S.own[i]==s){n++;x+=S.trb[i];}return n?x/n:0;}
int EX(unvis)(int s){int n=0;FOR(i,N)if(S.own[i]==s&&S.t-S.vis[i]>=DAY)n++;return n;} int EX(cntof)(int s){return S.cnt[s];}
int EX(fixed)(int seed){TAKEN[0]=TAKEN[1]=0;start(seed);while(!S.over)day();return S.winner;}
#include <time.h>
#include <stdio.h>
int main(){ struct timespec a,b; FOR(i,16){ACT[0][i]=0.1*((i%3)-1);ACT[1][i]=-0.1;} clock_gettime(CLOCK_PROCESS_CPUTIME_ID,&a); f64 t=0; FOR(i,200){fixed(i*7919); t+=earn(0);} clock_gettime(CLOCK_PROCESS_CPUTIME_ID,&b); printf("%g ms cpu/match %.17g\n",((b.tv_sec-a.tv_sec)*1e3+(b.tv_nsec-a.tv_nsec)/1e6)/200,t); }
