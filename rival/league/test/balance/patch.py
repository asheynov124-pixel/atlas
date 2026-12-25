# Makes city_var.c: the fast copy with rule knobs X[], per-side bans and a daily trace. Defaults = the shipped rules (lib.ts check proves it).
s=open('../../fast/city.c').read()
def r(a,b,n=1):
    global s
    assert s.count(a)>=1,(a,s.count(a)); s=s.replace(a,b) if n==0 else s.replace(a,b,n)
r('static const f64 COST[9] =','''f64 X[32]={3,15,7,1.5,1,1,1,1.5,1.35,.15,.7,1.4,0,1,0,60,3,0,1,1}; int BAN[2][16]; f64 TR[61][8]; f64 TAKEN[2];
#define BANNED(s,k) BAN[s][k]
static const f64 COST[9] =''')
r('TILT[9] = {','TILT_[9] = {'); r('static int ready;','static int ready; f64 TILT[9]={1,0.35,1.25,0.9,1.5,1.25,0,0.7,1};')
r('if (ready) return; ready = 1;','')
r('LAND[i - 1] * 1.35','LAND[i - 1] * X[8]')
r('sm = -0.15 * same','sm = -X[9] * same'); r('sm = -0.15 * cnt[k]','sm = -X[9] * cnt[k]')
r('int g = (S.ty[i] >= 0 ? TROUBLE[S.ty[i]] : 0) - 1;','int g = (S.ty[i] >= 0 ? TROUBLE[S.ty[i]]*(int)X[5] : 0) - 1;')
r('if (S.ty[i] == 6) for','if (S.ty[i] == 6 && X[6]) for')
r('+ 1.5)); }','+ X[7])); }')
r('f64 v = ((OUT[k] + EXT[k]) / c)','if (BANNED(side,k)) continue; f64 v = ((OUT[k] + EXT[k]) / c)')
r('if (k == k0 || k == 6) continue; int L = levelFor(k, 0.7 * S.inv[p])','if (k == k0 || k == 6 || BANNED(side,k)) continue; int L = levelFor(k, X[10] * S.inv[p])')
r('S.inv[r.p] *= 0.7','S.inv[r.p] *= X[10]'); r('f64 bs = 1.4;','f64 bs = X[11]; if (BAN[side][9]) return (Reno){-1,-1,0};')
r('return 1.5 * S.inv[p]','return X[3] * S.inv[p]')
r('S.cash[0] = S.cash[0] - p0 + p1; S.cash[1] = S.cash[1] - p1 + p0;','S.cash[0] = S.cash[0] - p0 + p1*X[4]; S.cash[1] = S.cash[1] - p1 + p0*X[4]; TAKEN[0]+=p0; TAKEN[1]+=p1;')
r('if (S.trb[p] >= (S.v','if (!BAN[side][10] && S.trb[p] >= (S.v')
r('h[s] >= 7 ?','h[s] >= X[2] ?'); r('d >= 15 &&','d >= X[1] &&'); s=s.replace('S.hold[0] >= 3','S.hold[0] >= X[0]').replace('S.hold[1] >= 3','S.hold[1] >= X[0]')
r('  f64 x = S.earn[0] + S.earn[1], z','  { f64*q=TR[d]; q[0]=S.earn[0];q[1]=S.earn[1];q[2]=income(0);q[3]=income(1);q[4]=h[0];q[5]=h[1];q[6]=S.cash[0];q[7]=S.cash[1]; }\n  f64 x = S.earn[0] + S.earn[1], z')
r('f = (2 * v) / (v + NEED[k] * (1 + L / 10))','f = (2 * v) / (v + NEED[k] * (1 + X[18] * (L / 10)))'); r('v /= 1 + T * 0.35','v /= 1 + T * 0.35 * X[18]'); r('S.inv[h.p] += land','S.inv[h.p] += land * X[19]')
s+='''
f64 *EX(pX)(void){return X;} int *EX(pBan)(void){return BAN[0];} f64 *EX(pTr)(void){return TR[0];} f64 *EX(pTilt)(void){return TILT;} f64 *EX(pTaken)(void){return TAKEN;}
f64 EX(waste)(int s){return S.waste[s];}
f64 EX(tinc)(int s,int k){f64 x=0;FOR(i,N)if(S.own[i]==s&&S.ty[i]==k)x+=S.rate[i];return x;} f64 EX(tinv)(int s,int k){f64 x=0;FOR(i,N)if(S.own[i]==s&&S.ty[i]==k)x+=S.inv[i];return x;} int EX(tcnt)(int s,int k){int x=0;FOR(i,N)if(S.own[i]==s&&S.ty[i]==k)x++;return x;}
f64 EX(meantrb)(int s){f64 x=0;int n=0;FOR(i,N)if(S.own[i]==s){n++;x+=S.trb[i];}return n?x/n:0;}
int EX(unvis)(int s){int n=0;FOR(i,N)if(S.own[i]==s&&S.t-S.vis[i]>=DAY)n++;return n;} int EX(cntof)(int s){return S.cnt[s];}
int EX(fixed)(int seed){TAKEN[0]=TAKEN[1]=0;start(seed);while(!S.over)day();return S.winner;}
'''
open('city_var.c','w').write(s)
