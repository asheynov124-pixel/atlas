/* ---------- 3. authored street plan ---------- */
const N={ // plan nodes. River bends from the west gate to the harbour in the south-east.
 U0:[30,50],U1:[235,30],U2:[430,25],U3:[875,5],U5:[1330,25],U6:[1600,95],U7:[1880,200],
 T0:[20,290],T1:[325,262],T2:[645,255],T3:[902,238],T5:[1150,250],T6:[1425,335],T7:[1665,455],T8:[1915,490],
 M0:[25,520],M1:[300,492],M2:[560,545],M5:[1205,512],M6:[1442,612],M7:[1702,695],M8:[1920,730],
 N0:[0,705],N1:[288,748],N2:[618,785],N3:[866,742],N4:[1092,712],N5:[1292,790],N6:[1478,900],N7:[1700,985],N8:[1930,1008],
 S0:[0,872],S1:[282,925],S2:[600,968],S3:[850,912],S4:[1066,890],S5:[1240,985],S6:[1352,1148],S7:[1402,1345],S8:[1382,1558],S9:[1418,1810],
 W0:[22,1112],W1:[300,1152],W2:[588,1196],P1:[868,1128],E1:[1106,1118],
 Q0:[0,1385],Q1:[262,1405],Q2:[545,1462],P2:[846,1372],Q4:[1118,1366],
 V0:[30,1640],V1:[305,1625],V2:[640,1690],P3:[884,1622],V4:[1146,1590],
 X0:[0,1850],X1:[312,1852],X2:[610,1868],P4:[880,1852],X4:[1158,1836]};
const HQC=[880,500],RR=98;for(let k=0;k<8;k++)N['R'+k]=[HQC[0]+Math.cos(k*TAU/8)*RR,HQC[1]+Math.sin(k*TAU/8)*RR];
const W={ave:21,street:13,lane:9,quay:15,ring:22,bridge:14};
const ROADS=[['ring','R0 R1 R2 R3 R4 R5 R6 R7 R0'],
 ['ave','R4 M2 M1 M0'],['ave','R0 M5 M6 M7 M8'],['ave','R2 N3'],['ave','S3 P1 P2 P3 P4'],['ave','R5 T2 U2'],['ave','R7 T5 U5'],['street','R6 T3 U3'],['street','R3 N2'],['street','R1 N4'],
 ['quay','N0 N1 N2 N3 N4 N5 N6 N7 N8'],['quay','S0 S1 S2 S3 S4 S5 S6 S7 S8 S9'],
 ['street','T0 T1 T2 T3 T5 T6 T7 T8'],['lane','U0 U1 U2 U3 U5 U6 U7 T8'],
 ['street','M0 T0 U0'],['lane','M1 T1 U1'],['lane','M2 T2'],['street','M5 T5'],['street','M6 T6 U6'],['lane','M7 T7 U7'],['lane','M8 T8'],
 ['street','M0 N0'],['street','M1 N1'],['lane','M2 N2'],['ave','M5 N5'],['lane','M6 N6'],['street','M7 N7'],['lane','M8 N8'],
 ['bridge','N1 S1'],['bridge','N3 S3'],['bridge','N5 S5'],
 ['street','W0 W1 W2 P1 E1 S6'],['street','S0 W0 Q0 V0 X0'],['street','S1 W1 Q1 V1 X1'],['lane','S2 W2'],['street','S4 E1'],['ave','P1 Q4 S8'],
 ['street','Q0 Q1 Q2 P2 Q4 S7'],['lane','Q2 V2 X2'],['street','V0 V1 V2 P3 V4 S8'],['lane','Q4 V4 X4'],['lane','X0 X1 X2 P4 X4 S9']];
const EDGE=new Map(),ADJ={};
for(const [cls,s] of ROADS){const a=s.split(' ');for(let i=0;i+1<a.length;i++){const p=a[i],q=a[i+1];const e={a:p,b:q,cls,w:W[cls],p:N[p],q:N[q],len:Math.hypot(N[q][0]-N[p][0],N[q][1]-N[p][1]),flow:0,pflow:0,wealth:0,crowd:0};
  EDGE.set(p+'|'+q,e);(ADJ[p]=ADJ[p]||[]).push([q,e]);(ADJ[q]=ADJ[q]||[]).push([p,e])}}
const EDGES=[...EDGE.values()],edge=(a,b)=>EDGE.get(a+'|'+b)||EDGE.get(b+'|'+a);
const nb='N0 N1 N2 N3 N4 N5 N6 N7 N8'.split(' ').map(k=>[N[k][0],N[k][1]+15]),sb='S0 S1 S2 S3 S4 S5 S6 S7 S8 S9'.split(' ').map((k,i)=>[N[k][0]+(i>4?(i>5?16:11):0),N[k][1]-(i>5?4:15)]);
const WATER=[[-900,690],...nb,[2900,1080],[2900,2700],[1440,2700],...sb.slice().reverse(),[-900,850]];
/* faces of the planar graph -> blocks */
const FACES=[];(()=>{const ord={};for(const k in ADJ)ord[k]=ADJ[k].map(x=>x[0]).sort((a,b)=>Math.atan2(N[a][1]-N[k][1],N[a][0]-N[k][0])-Math.atan2(N[b][1]-N[k][1],N[b][0]-N[k][0]));
  const seen=new Set();for(const u in ADJ)for(const [v] of ADJ[u]){if(seen.has(u+'>'+v))continue;let a=u,b=v,F=[];while(!seen.has(a+'>'+b)){seen.add(a+'>'+b);F.push(a);const L=ord[b],i=L.indexOf(a),c=L[(i-1+L.length)%L.length];a=b;b=c}
    const P=F.map(k=>N[k]);const A=area(P);if(A>800&&A<4e5)FACES.push({ids:F,P,A,c:cen(P)})}})();
const RINGF=FACES.find(f=>f.ids.length===8&&f.ids.every(k=>k[0]==='R'));
const PARKF=FACES.find(f=>f.ids.includes('W2')&&f.ids.includes('Q2'));
const BLOCKS=[],PLOTS=[];
const DIST={theatre:'THE LIMES',bank:'EXCHANGE',market:'CORNHILL',water:'THE WHARVES',foundry:'SALTPETRE'};
function district(x,y){if(Math.hypot(x-880,y-500)<330&&y<800)return 'bank';if(y>1330)return 'foundry';if(y>860)return x>980?'water':'theatre2';if(x>1240&&y>640)return 'water';if(x<800)return 'theatre';return 'market'}
const R0=RNG(4711);
for(const f of FACES){if(f===RINGF)continue;if(inside(WATER,...f.c))continue;
  const h=f.ids.map((k,i)=>edge(k,f.ids[(i+1)%f.ids.length]).w);const B={face:f,P:insetE(f.P,h),park:f===PARKF};BLOCKS.push(B);if(B.park)continue;
  const d=district(...f.c),target={bank:15500,theatre:15500,theatre2:16500,market:15000,water:17500,foundry:20000}[d];
  const rec=(P,dep)=>{const A=Math.abs(area(P));if(A<target*(.8+R0()*.45)||dep>4){if(A>2200)PLOTS.push({P,d,A});return}
    let bi=0,bl=0;for(let i=0;i<P.length;i++){const q=P[(i+1)%P.length],l=Math.hypot(q[0]-P[i][0],q[1]-P[i][1]);if(l>bl){bl=l;bi=i}}
    let q=P[(bi+1)%P.length],ux=(q[0]-P[bi][0])/bl,uy=(q[1]-P[bi][1])/bl;let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;for(const p of P){const a=p[0]*ux+p[1]*uy,b=-p[0]*uy+p[1]*ux;a0=Math.min(a0,a);a1=Math.max(a1,a);b0=Math.min(b0,b);b1=Math.max(b1,b)}
    if(b1-b0>a1-a0){[ux,uy]=[-uy,ux];[a0,a1]=[b0,b1]}
    const j=(R0()-.5)*.16;const vx=ux*Math.cos(j)-uy*Math.sin(j),vy=ux*Math.sin(j)+uy*Math.cos(j);const c=cen(P),m=(R0()-.5)*.2*(a1-a0),D=c[0]*vx+c[1]*vy+m,g=dep===0?5:2.2;
    rec(clipHalf(P,vx,vy,D-g),dep+1);rec(clipHalf(P,-vx,-vy,-(D+g)),dep+1)};
  rec(insetE(B.P,B.P.map(()=>7)),0)}
/* street-facing frame + largest rectangle that fits the plot */
function frameOf(P){P=cw(P);let best=-1,bi=0;for(let i=0;i<P.length;i++){const q=P[(i+1)%P.length],dx=q[0]-P[i][0],dy=q[1]-P[i][1],l=Math.hypot(dx,dy);const ny=-dx/l;const sc=l*(ny>.25?ny*1.3:0);if(sc>best){best=sc;bi=i}}
  const a=P[bi],b=P[(bi+1)%P.length],l=Math.hypot(b[0]-a[0],b[1]-a[1]);const vx=(b[1]-a[1])/l,vy=-(b[0]-a[0])/l,ux=vy,uy=-vx; // v = out of the front, u = left->right
  let bestA=0,R=null;const c0=cen(P);for(let ox=-12;ox<=12;ox+=6)for(let w=40;w<=230;w+=6)for(let d=36;d<=190;d+=6){if(w*d<=bestA||w>d*2.3||d>w*1.5)continue;const c=[c0[0]+vx*ox,c0[1]+vy*ox];let ok=true;for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1],[0,1],[0,-1],[1,0],[-1,0]])if(!inside(P,c[0]+ux*i*w/2+vx*j*d/2,c[1]+uy*i*w/2+vy*j*d/2)){ok=false;break}if(ok){bestA=w*d;R={c,ux,uy,vx,vy,w,d}}}
  return R}
const NAMES={bank:['Guilder & Sons','Harbour Trust','The Assay Bank','Lombard House'],theatre:['The Meridian','The Lyric','Old Pantheon','The Alcazar'],foundry:['Saltpetre Iron Works','Vulcan Foundry','Tamar Steel','Nine Chimneys'],market:['Cornhill Market','The Shambles','Lantern Hall','Fishgate Hall'],hotel:['Hotel Bellerophon','The Grand Orient','Hotel Regent','The Marquess'],glass:['The Winter Garden','Palm Court','The Orchid House','Crystal Rooms'],wharf:['Tallow Wharf','Indigo Dock','Custom Quay','Bonded No. 9'],press:['The Port Courier','Morning Ledger','The Telegraph','Evening Star'],brewery:['Anchor Brewery','Black Swan Ales','Maltings Row','Hopkiln Yard'],store:['Marchbanks & Co.','Galerie Moreau','The Bon Accord','Fenwick Arcade']};
const KIND={bank:'Banking house',theatre:'Playhouse',foundry:'Iron works',market:'Market hall',hotel:'Grand hotel',glass:'Winter garden',wharf:'Bonded wharf',press:'Newspaper',brewery:'Brewery',store:'Department store',hq:'Your headquarters',pikehq:'Pike Tower'};
const BASEINC={bank:9400,theatre:6100,foundry:7200,market:3900,hotel:8300,glass:4600,wharf:5200,press:7800,brewery:4400,store:6700};
const DT={bank:['press','bank','store','hotel','bank','theatre'],theatre:['theatre','glass','hotel','store','bank','theatre','press','glass'],theatre2:['market','theatre','hotel','bank','glass','brewery'],market:['market','bank','store','glass','press','market','brewery','hotel'],water:['wharf','market','brewery','wharf','hotel','bank'],foundry:['foundry','brewery','wharf','foundry','press','market']};
const CITY=[];let HQ,PHQ;
(()=>{const r=RNG(90210),cnt={},dc={};const S=PLOTS.map((p,i)=>({...p,i,c:cen(p.P)}));
  let pk=null,pd=1e9;for(const p of S){const d=Math.hypot(p.c[0]-985,p.c[1]-1010);if(d<pd&&p.A>9000){pd=d;pk=p}}
  for(const p of S){const F=frameOf(p.P);const b={id:p.i,P:cw(p.P),c:p.c,F,d:p.d,seed:1000+p.i*77,owner:'city',type:'fabric',level:0,inc:0};
    const big=F&&F.w*F.d>(Math.hypot(p.c[0]-880,p.c[1]-500)<340?4000:5000);const dh=Math.hypot(p.c[0]-880,p.c[1]-500),dp=Math.hypot(p.c[0]-985,p.c[1]-1010);
    if(p===pk){b.type='pikehq';b.owner='pike';b.level=4;b.name='Pike Tower';PHQ=b}
    else if(big&&r()<(dh<330?.95:dp<300?.72:.62)){const L=DT[p.d];b.type=L[(dc[p.d]=(dc[p.d]||0)+1)%L.length];cnt[b.type]=(cnt[b.type]||0);b.name=NAMES[b.type][cnt[b.type]++%4]+(cnt[b.type]>4?' II':'');
      const k=dp*1.12-dh+(r()-.5)*260;b.owner=k>50&&dh<740?'you':k<-90&&dp<620?'pike':(r()<.16?(k>0?'you':'pike'):'open');
      const near=Math.min(dh,dp);b.level=clamp(Math.round(b.owner==='open'?1+r()*1.2:4.5-near/210+(r()-.5)*1.8),1,4);b.inc=Math.round(BASEINC[b.type]*[0,.35,1,2.1,4.2][b.level]*(.85+r()*.3)/10)*10}
    CITY.push(b)}
  HQ={id:9999,type:'hq',owner:'you',level:4,name:'Guilder House',P:cw(insetE(RINGF.P,RINGF.P.map(()=>24))),c:HQC,d:'bank',seed:5,inc:0,F:{c:HQC,ux:1,uy:0,vx:0,vy:1,w:120,d:120}};CITY.push(HQ);
})();
const OWN=o=>CITY.filter(b=>b.owner===o&&b.type!=='fabric');
/* trouble: one of your wharves is on fire */
const FIRE=(()=>{const L=CITY.filter(b=>b.F&&b.type!=='hq');L.sort((a,b)=>Math.hypot(a.c[0]-1010,a.c[1]-668)-Math.hypot(b.c[0]-1010,b.c[1]-668));const f=L[0];f.type='wharf';f.owner='you';f.name='Tallow Wharf';f.fire=true;f.level=2;f.inc=0;return f})();
/* money routes: shortest streets to each headquarters */
function tree(goal){const D={},prev={};for(const k in N)D[k]=1e9;for(const g of goal)D[g]=0;const Q=new Set(Object.keys(N));while(Q.size){let u=null;for(const k of Q)if(u===null||D[k]<D[u])u=k;Q.delete(u);if(D[u]>=1e9)break;for(const [v,e] of ADJ[u]||[]){const w=D[u]+e.len*(e.cls==='ave'||e.cls==='ring'?.72:e.cls==='lane'?1.35:1);if(w<D[v]){D[v]=w;prev[v]=u}}}return prev}
const PREV={you:tree(['R0','R1','R2','R3','R4','R5','R6','R7']),pike:tree(['P1'])};
function nearestNode(b){let best=null,bd=1e9;for(const f of BLOCKS){if(!inside(f.face.P,b.c[0],b.c[1]))continue;for(const k of f.face.ids){const d=Math.hypot(N[k][0]-b.F.c[0]-b.F.vx*50,N[k][1]-b.F.c[1]-b.F.vy*50);if(d<bd){bd=d;best=k}}}return best}
for(const b of CITY){if((b.owner!=='you'&&b.owner!=='pike')||b.type==='hq'||b.type==='pikehq')continue;const pr=PREV[b.owner];let k=nearestNode(b);const path=[[b.F.c[0]+b.F.vx*(b.F.d/2+8),b.F.c[1]+b.F.vy*(b.F.d/2+8)],N[k]];while(pr[k]){const e=edge(k,pr[k]);if(b.owner==='you')e.flow+=b.inc;else e.pflow+=b.inc;k=pr[k];path.push(N[k])}
  if(b.owner==='you')path.push([HQC[0]+(N[k][0]-HQC[0])*.62,HQC[1]+(N[k][1]-HQC[1])*.62]);else path.push([PHQ.c[0],PHQ.c[1]+20]);
  b.path=path;b.plen=[0];for(let i=1;i<path.length;i++)b.plen.push(b.plen[i-1]+Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]))}
for(const e of EDGES){const mx=(e.p[0]+e.q[0])/2,my=(e.p[1]+e.q[1])/2;for(const b of CITY){if(b.type==='fabric')continue;const d=Math.hypot(b.c[0]-mx,b.c[1]-my);if(d<260)e.wealth+=(b.inc+800)*(1-d/260)}
  e.wealth=clamp(e.wealth/42000,.06,1)*({ave:1.25,ring:1.3,quay:.8,street:.85,lane:.5,bridge:1.1}[e.cls])}
