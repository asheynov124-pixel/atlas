/* ───────────── street plan: authored avenues, then blocks, then plots ───────────── */
const HALF=1250,RW=43;               // river half width in plan
const streets=[],blocks=[],plots=[];
const R0=rng(4177);
function cut(list,px,pz,ang,w){const dx=Math.cos(ang),dz=Math.sin(ang),nx=-dz,nz=dx,c=nx*px+nz*pz,out=[],sd=R0()*99;
  for(const P of list){const A=clip(P,nx,nz,c+w/2),B=clip(P,-nx,-nz,-c+w/2),ok=X=>X.length>2&&Math.abs(area(X))>60;if(ok(A)&&ok(B)){out.push(A,B);let lo=1e9,hi=-1e9;for(let i=0;i<P.length;i++){const p=P[i],q=P[(i+1)%P.length],a=nx*p[0]+nz*p[1]-c,b=nx*q[0]+nz*q[1]-c;if((a>=0)!==(b>=0)){const t=a/(a-b),s=(p[0]+(q[0]-p[0])*t-px)*dx+(p[1]+(q[1]-p[1])*t-pz)*dz;lo=Math.min(lo,s);hi=Math.max(hi,s)}}addStreet(px+dx*(lo-9),pz+dz*(lo-9),px+dx*(hi+9),pz+dz*(hi+9),w,sd,lo)}else out.push(P)}return out}
function addStreet(x0,z0,x1,z1,w,seed,s0=0,bridge){const L=Math.hypot(x1-x0,z1-z0),n=Math.max(1,Math.ceil(L/16)),pts=[];for(let i=0;i<=n;i++){const t=i/n;pts.push(warp(mix(x0,x1,t),mix(z0,z1,t)))}streets.push({pts,w,seed,s0,bridge})}
const BR=[{x:-40,w:26,main:1},{x:215,w:20},{x:-275,w:16},{x:560,w:16},{x:-640,w:16}];
let S=[[[-HALF,58],[HALF,58],[HALF,1000],[-HALF,1000]]],N=[[[-HALF,-1700],[HALF,-1700],[HALF,-58],[-HALF,-58]]];
const at=(a,b,c,d)=>Math.atan2(d-b,c-a);
S=cut(S,-40,58,at(-40,58,95,430),28);S=cut(S,-460,232,at(-460,232,460,176),22);S=cut(S,215,58,at(215,58,330,430),18);S=cut(S,-275,58,at(-275,58,-360,430),16);S=cut(S,-40,410,.06,20);
S=S.flatMap(P=>{const c=cen(P);return c[0]>-300&&c[0]<-30&&c[1]<220?cut([P],-46,60,at(-46,60,-330,232),17):[P]});
N=cut(N,-40,-58,at(-40,-58,-115,-430),28);N=cut(N,-460,-205,at(-460,-205,460,-262),22);N=cut(N,215,-58,at(215,-58,90,-430),20);N=cut(N,-275,-58,at(-275,-58,-250,-430),16);N=cut(N,0,-430,-.05,20);N=cut(N,0,-800,.08,20);
N=N.flatMap(P=>{const c=cen(P);return c[0]>210&&c[0]<900&&c[1]>-250?cut([P],222,-60,at(222,-60,520,-255),17):[P]});
S=cut(S,560,58,1.4,18);S=cut(S,-640,58,1.7,18);N=cut(N,560,-58,-1.7,18);N=cut(N,-640,-58,-1.45,18);
addStreet(-HALF,-50,HALF,-50,15,3.3);addStreet(-HALF,50,HALF,50,15,8.1);
for(const b of BR)addStreet(b.x,-56,b.x,56,b.w-4,b.x&63,0,1);
const isCore=c=>Math.abs(c[0])<400&&c[1]>-345&&c[1]<350;
const district=(x,z)=>!isCore([x,z])?'outer':z<0?(x<-150?'foundry':'financial'):(x>120&&z<215?'waterfront':x<-95?'market':'theatre');
const inPark=c=>c[1]>195&&c[1]<350&&c[0]>90&&c[0]<330;
function blocksOf(P){const c=cen(P),core=isCore(c),A=Math.abs(area(P));if(inPark(c)&&A<30000){blocks.push({P,park:1,d:'park'});return}
  const tgt=core?4900:9500+Math.abs(c[1])*4;if(A<tgt){blocks.push({P,d:district(...c),core});return}
  let b=0,a=0;for(let i=0;i<P.length;i++){const p=P[i],q=P[(i+1)%P.length],l=Math.hypot(q[0]-p[0],q[1]-p[1]);if(l>b){b=l;a=at(p[0],p[1],q[0],q[1])}}
  const e=[c[0]+Math.cos(a)*(R0()-.5)*b*.16,c[1]+Math.sin(a)*(R0()-.5)*b*.16];const r=cut([P],e[0],e[1],a+Math.PI/2+(R0()-.5)*.26,A>tgt*3.5?15:10.5);if(r.length<2){blocks.push({P,d:district(...c),core});return}r.forEach(blocksOf)}
[...S,...N].forEach(P=>blocksOf(area(P)<0?P.slice().reverse():P));
function split(P,t,r,o=[]){P=tidy(P,.8);const A=Math.abs(area(P));if(A<t||P.length<3){o.push(P);return o}let b=0,a=0;const c=cen(P);for(let i=0;i<P.length;i++){const p=P[i],q=P[(i+1)%P.length],l=Math.hypot(q[0]-p[0],q[1]-p[1]);if(l>b){b=l;a=at(p[0],p[1],q[0],q[1])}}
  const k=(r()-.5)*b*.18,x=c[0]+Math.cos(a)*k,z=c[1]+Math.sin(a)*k,nx=Math.cos(a),nz=Math.sin(a),cc=nx*x+nz*z;split(clip(P,nx,nz,cc),t,r,o);split(clip(P,-nx,-nz,-cc),t,r,o);return o}
for(const B of blocks)if(B.core&&!B.park){B.plots=split(inset(B.P,3),2700,R0).map(P=>{const c=cen(P),p={plan:P,poly:warpP(P),d:B.d,pc:c,wc:warp(...c),seed:plots.length+1,A:Math.abs(area(P))};plots.push(p);return p})}

/* ───────────── who owns what (the save-game would supply this) ───────────── */
const NAMES={bank:['Vane & Mercer Bank','Harbour Trust','First Lantern Bank','Old Mint'],tower:['Meridian Exchange','Sable Assurance','Corn Exchange','Pelham Chambers'],hotel:['The Bellwether','Hotel Astoria','The Continental','The Marchmont'],theatre:['The Grand Orpheum','The Alcazar','The Lyric','The Folly'],store:['Halloran’s Emporium','Lisle & Sons','Marchetti’s','Bon Accord'],market:['Lantern Market','Fishgate Market','Flower Hall','Covered Market'],foundry:['Ironbridge Foundry','Kessel Works','Anvil & Sons','North Foundry'],brewery:['Cooper’s Row Brewery','Three Kilns','Maltings','Black Swan Brewery'],dock:['Tidewater Shipping','Gannet Line','Pier Nine','Customs Shed'],press:['The Evening Gazette','The Clarion','Night Courier','The Ledger']};
const MIXT={financial:['tower','bank','tower','press','hotel'],waterfront:['dock','dock','hotel','brewery','dock'],market:['market','store','brewery','market','store'],foundry:['foundry','brewery','foundry','foundry'],theatre:['theatre','hotel','press','store','theatre','bank']};
const biz=[];
function claim(x,z,type,level,owner,extra){let b=null,bd=1e9;for(const p of plots){if(p.b||p.A<900)continue;const d=Math.hypot(p.pc[0]-x,p.pc[1]-z)-Math.min(p.A,2600)*.008;if(d<bd){bd=d;b=p}}if(!b)return;const o=Object.assign(b,{b:1,type,level,owner,name:NAMES[type]?NAMES[type][biz.filter(q=>q.type===type).length%4]:TYPES[type].name},extra);biz.push(o);return o}
const HQ=claim(38,128,'hq',4,YOU),HQ2=claim(118,-150,'hq2',4,RIVAL);
[[-70,92,'theatre',4],[-62,170,'store',4],[-165,130,'market',3],[100,85,'hotel',4],[-120,205,'press',3],[45,215,'theatre',2],[-205,95,'market',4],[-250,160,'store',2],[-20,270,'hotel',3],[-190,260,'brewery',3],[-118,72,'brewery',3,{trouble:'fire',name:'Cooper’s Row Brewery'}],[-90,-95,'bank',3],[-85,-190,'tower',3],[-180,-120,'foundry',3],[-235,-190,'foundry',4],[-330,-110,'brewery',2],[-330,120,'market',2],[150,180,'press',2],[0,340,'store',1],[-300,250,'theatre',1]].forEach(a=>claim(a[0],a[1],a[2],a[3],YOU,a[4]));
[[20,-95,'bank',4],[45,-200,'tower',4],[170,-95,'tower',3],[190,-190,'tower',4],[260,-130,'hotel',3],[120,-270,'press',3],[280,90,'dock',4],[200,120,'dock',3],[350,130,'dock',3],[350,-160,'tower',2],[20,-300,'tower',2],[-150,-280,'foundry',2],[330,-270,'store',2],[230,-300,'bank',2],[-330,-290,'foundry',3]].forEach(a=>claim(a[0],a[1],a[2],a[3],RIVAL));
{const r=rng(9);for(const p of plots.slice())if(!p.b&&p.A>1300&&r()<.3){const m=MIXT[p.d];if(m)claim(p.pc[0],p.pc[1],m[r()*m.length|0],1+(r()*2|0),CITY)}}
const BASE={bank:9,tower:11,hotel:7,theatre:8,store:6,market:4.6,foundry:6.4,brewery:4,dock:7,press:5,hq:14,hq2:14};
function economics(o){o.income=o.trouble?0:BASE[o.type]*Math.pow(1.75,o.level-1)*1000;o.cost=BASE[o.type]*Math.pow(3.1,o.level)*24000;o.lit=o.owner?(o.trouble?.06:[0,.4,.58,.76,.92][o.level]):.13+.05*o.level;if(o.type==='hq'||o.type==='hq2')o.lit=.97}
biz.forEach(economics);
/* prosperity field: drives lamp colour, traffic, people */
function field(x,z){let y=0,r=0,n=0;for(const o of biz){const d=(x-o.wc[0])**2+(z-o.wc[1])**2;if(d>30000)continue;const w=(o.level*.32+.2)*Math.exp(-d/5200);if(o.trouble)continue;if(o.owner===YOU)y+=w;else if(o.owner===RIVAL)r+=w;else n+=w*.4}return[y,r,n]}

/* ───────────── geometry ───────────── */
function buildCity(){const b=new Mesh(),r=rng(31);
  // asphalt in two banks, river bed, quays
  const strip=(z0,z1,y,m,st)=>{const nx=90,nz=Math.max(1,Math.round(Math.abs(z1-z0)/60));const s=b.n;for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){const x=mix(-HALF,HALF,i/nx),p=warp(x,mix(z0,z1,j/nz));b.v(p[0],y,p[1],0,1,0,p[0],p[1],m)}for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=s+j*(nx+1)+i;b.ix.push(a,a+1,a+nx+2,a,a+nx+2,a+nx+1)}};
  b.own=0;b.t=[.035,.037,.042];strip(-1720,-RW,0,M.ROAD);strip(RW,1010,0,M.ROAD);strip(-RW-1,RW+1,-4,M.WATER);
  b.t=C.stone;for(const s of[-1,1])for(let i=0;i<160;i++){const x0=mix(-HALF,HALF,i/160),x1=mix(-HALF,HALF,(i+1)/160),p=warp(x0,s*RW),q=warp(x1,s*RW),p2=warp(x0,s*(RW+1.2)),q2=warp(x1,s*(RW+1.2));b.quad([p[0],-4,p[1]],[q[0],-4,q[1]],[q[0],1,q[1]],[p[0],1,p[1]],M.PLAIN,16,5);b.quad([p[0],1,p[1]],[q[0],1,q[1]],[q2[0],1,q2[1]],[p2[0],1,p2[1]],M.PLAIN,16,1);b.quad([p2[0],0,p2[1]],[q2[0],0,q2[1]],[q2[0],1,q2[1]],[p2[0],1,p2[1]],M.PLAIN,16,1)}
  for(const B of BR){const w=B.w/2,n=B.main?4:3;b.t=B.main?C.lime:C.stone;for(let i=0;i<8;i++){const z0=mix(-RW-6,RW+6,i/8),z1=mix(-RW-6,RW+6,(i+1)/8);const a=warp(B.x-w,z0),c=warp(B.x+w,z0),d=warp(B.x+w,z1),e=warp(B.x-w,z1);b.t=[.05,.05,.055];b.quad([a[0],.06,a[1]],[c[0],.06,c[1]],[d[0],.06,d[1]],[e[0],.06,e[1]],M.ROAD,1,1);b.t=B.main?C.lime:C.stone;for(const [p,q] of[[a,e],[c,d]]){b.quad([p[0],-1.6,p[1]],[q[0],-1.6,q[1]],[q[0],1.3,q[1]],[p[0],1.3,p[1]],M.PLAIN,8,2);if(B.main)b.quad([p[0],1.3,p[1]],[q[0],1.3,q[1]],[q[0],1.75,q[1]],[p[0],1.75,p[1]],M.EM)}}
    for(let i=1;i<n;i++){const z=mix(-RW,RW,i/n),P=[[B.x-w-1.5,z-2.4],[B.x+w+1.5,z-2.4],[B.x+w+1.5,z+2.4],[B.x-w-1.5,z+2.4]];b.box(warpP(P),-4,-1.4,M.PLAIN)}
    if(B.main)for(const z of[-RW*.5,RW*.5])for(const s of[-1,1]){const P=warpP([[B.x+s*w-2.6,z-2.8],[B.x+s*w+2.6,z-2.8],[B.x+s*w+2.6,z+2.8],[B.x+s*w-2.6,z+2.8]]),c=cen(P);b.own=YOU;b.lit=.8;b.t=C.lime;b.box(P,-4,16,M.PLAIN);b.wall(inset(P,.4),16,21,M.COL);b.cornice(P,21,.4);b.band(P,21.4,.6);b.t=C.copper;b.loft(P,22,inset(P,2.4),29,M.COPPER);b.beam([c[0],28,c[1]],[c[0],33,c[1]],.3);b.own=0}}
  // pavements, plots
  for(const B of blocks){const c=cen(B.P);b.own=0;b.lit=.1;const E=[];for(let i=0;i<B.P.length;i++){const p=B.P[i],q=B.P[(i+1)%B.P.length],n=Math.max(1,Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/20));for(let j=0;j<n;j++)E.push([mix(p[0],q[0],j/n),mix(p[1],q[1],j/n)])}const W=warpP(E);
    b.t=B.park?[.035,.055,.03]:[.12,.118,.115];b.wall(W,0,.25,M.PLAIN);b.cap(W,.25,B.park?M.GRASS:M.WALK);
    if(B.park){park(b,B,W,r);continue}
    if(B.core){for(const p of B.plots){if(p.b)continue;b.lit=.1;for(const f of split(p.plan,430,r)){b.lit=.05+r()*.16;if(r()<.07){const q=warp(...cen(f));for(let i=0;i<3;i++)b.tree(q[0]+r()*9-4,q[1]+r()*9-4,2.4+r()*1.6);continue}drawFabric(b,warpP(inset(f,.05+r()*.3)),p.d,r)}}}
    else if(c[1]>-1650){const far=c[1]<-900||Math.abs(c[0])>800;for(const f of split(inset(B.P,3),far?1500:900,r)){b.lit=.05+r()*.17;if(r()<.1){const q=warp(...cen(f));b.tree(q[0],q[1],4+r()*2);continue}drawFabric(b,warpP(inset(f,.2+r()*1.5)),'outer',r,1)}}}
  // avenue trees & kerb lines
  for(const s of streets){if(s.w>=22&&!s.bridge)along(s,13,(x,z,nx,nz)=>{if(Math.hypot(x,z)<620)for(const k of[-1,1])if(r()<.85)b.tree(x+nx*k*(s.w/2-2.2),z+nz*k*(s.w/2-2.2),1.7+r()*.8)});
    if(s.w>=15){b.t=[.3,.29,.26];along(s,9,(x,z,nx,nz)=>{if(Math.hypot(x,z)<700)for(const o of s.w>=22?[0]:[0]){const a=[x+nx*(o-.12),.05,z+nz*(o-.12)],c=[x+nx*(o+.12),.05,z+nz*(o+.12)];b.quad(a,[a[0]+nz*4,.05,a[2]-nx*4],[c[0]+nz*4,.05,c[2]-nx*4],c,M.PAINT)}})}}
  // two moored steamers
  for(const [x,z,l,o] of[[262,28,34,RIVAL],[-190,30,24,YOU],[380,26,26,RIVAL]]){const p=warp(x,z),q=warp(x+4,z),a=Math.atan2(q[1]-p[1],q[0]-p[0]),A=[Math.cos(a),Math.sin(a)],Z=[-A[1],A[0]],f={ax:A,az:Z,at:(u,v)=>[p[0]+A[0]*u+Z[0]*v,p[1]+A[1]*u+Z[1]*v]};const H=[f.at(-l/2,-3),f.at(l*.3,-3.6),f.at(l/2,0),f.at(l*.3,3.6),f.at(-l/2,3)];b.own=o;b.lit=.8;b.t=C.soot;b.loft(inset(H,.8),-4,H,-.4,M.PLAIN);b.t=[.2,.13,.08];b.cap(H,-.5,M.PLAIN);b.t=C.cream;const K=[f.at(-l*.34,-2),f.at(l*.16,-2),f.at(l*.16,2),f.at(-l*.34,2)];b.wall(K,-.5,2.6,M.RES,1);b.cap(K,2.6,M.PLAIN);b.wall(inset(K,.7),2.6,5,M.RES,1);b.cap(inset(K,.7),5,M.PLAIN);b.t=[.3,.08,.05];const c=f.at(-l*.1,0);b.cyl(c[0],c[1],1.2,1.1,5,10,10,M.PLAIN);emit('steam',c[0],10,c[1],.6);b.t=C.steel;for(const u of[-.42,.3]){const m=f.at(l*u,0);b.beam([m[0],-.5,m[1]],[m[0],13,m[1]],.25);b.cyl(m[0],m[1],.35,.35,12.6,13.3,6,M.EM)}}
  return b}
function park(b,B,W,r){const F=frame(W),c=F.c;b.t=[.13,.12,.1];const dd=b.t;const ringp=b.ring(c[0],c[1],Math.min(F.hd,F.hw)*.62,26),ri=b.ring(c[0],c[1],Math.min(F.hd,F.hw)*.62-3.2,26);b.loft(ringp,.32,ri,.32,M.WALK);for(let k=0;k<6;k++){const a=k/6*TAU+.3,d=[Math.cos(a),Math.sin(a)],n=[-d[1],d[0]],l=Math.min(F.hd,F.hw)*1.0;b.quad([c[0]+n[0]*1.4,.31,c[1]+n[1]*1.4],[c[0]+d[0]*l+n[0]*1.4,.31,c[1]+d[1]*l+n[1]*1.4],[c[0]+d[0]*l-n[0]*1.4,.31,c[1]+d[1]*l-n[1]*1.4],[c[0]-n[0]*1.4,.31,c[1]-n[1]*1.4],M.WALK,1,1)}
  b.own=YOU;b.lit=.85;b.seed=9;b.t=C.steel;const hw=Math.min(15,F.hw*.35);b.vault(F,-hw,hw,-5,5,.3,6.5,M.GLASS);b.cyl(c[0],c[1],7,7,.3,7,16,M.GLASS,0);b.dome(c[0],c[1],7,7,7.5,16,M.GLASS);b.cyl(c[0],c[1],.6,.4,14.3,17,6,M.EM);b.own=0;
  const n=B.P&&Math.abs(area(B.P))/85|0;for(let i=0;i<n;i++){const u=(r()*2-1)*F.hw*1.25,v=(r()*2-1)*F.hd*1.25,p=F.at(u,v),d=Math.hypot(p[0]-c[0],p[1]-c[1]),R=Math.min(F.hd,F.hw)*.62;if(!inside(inset(W,3),p[0],p[1])||d<20||Math.abs(d-R+1.6)<4.5)continue;b.tree(p[0],p[1],2.6+r()*2.2)}}
function along(s,step,fn){let acc=step/2,tot=0;for(let i=0;i<s.pts.length-1;i++){const p=s.pts[i],q=s.pts[i+1],L=Math.hypot(q[0]-p[0],q[1]-p[1]),dx=(q[0]-p[0])/L,dz=(q[1]-p[1])/L;while(acc<L){fn(p[0]+dx*acc,p[1]+dz*acc,-dz,dx,tot+acc);acc+=step}acc-=L;tot+=L}}
/* lamps */
const lamps=[];
function placeLamps(){const r=rng(5);lamps.length=0;for(const s of streets)along(s,s.w>=20?24:s.w>12?30:34,(x,z,nx,nz)=>{const far=Math.hypot(x,z+100)>560;if(far&&r()<.45)return;const f=field(x,z);for(const k of s.w>12?[-1,1]:[1]){const px=x+nx*k*(s.w/2-.8),pz=z+nz*k*(s.w/2-.8);let own=0,I=.5+Math.min(.5,f[2]);if(f[0]>f[1]&&f[0]>.16){own=1;I=.75+Math.min(1.1,f[0]*.55)}else if(f[1]>.16){own=2;I=.75+Math.min(1.1,f[1]*.55)}else if(far)I=.55+r()*.3;lamps.push({x:px,z:pz,y:s.w>=20?8.5:6.4,own,I,far})}})
  for(const B of blocks)if(B.park){const c=warp(...cen(B.P));for(let i=0;i<14;i++){const a=i/14*TAU;lamps.push({x:c[0]+Math.cos(a)*24,z:c[1]+Math.sin(a)*24,y:4.5,own:1,I:.7})}}}
const LCOL=[[.62,.36,.2],[1.12,.49,.12],[.36,.66,1.02]];
/* money: every holding's shortest way home along the streets */
function moneyRoutes(owner,hq){const nodes=[],grid=new Map(),key=(x,z)=>(Math.floor(x/14))*4096+Math.floor(z/14);
  for(const s of streets){let prev=-1;along(s,9,(x,z)=>{if(Math.hypot(x,z)>620)return;const i=nodes.length;nodes.push({x,z,e:[],d:1e9,p:-1,f:0});if(prev>=0&&Math.hypot(nodes[prev].x-x,nodes[prev].z-z)<14){nodes[prev].e.push(i);nodes[i].e.push(prev)}prev=i;const k=key(x,z);(grid.get(k)||grid.set(k,[]).get(k)).push(i)})}
  nodes.forEach((n,i)=>{for(let a=-1;a<=1;a++)for(let c=-1;c<=1;c++)for(const j of grid.get(key(n.x+a*14,n.z+c*14))||[])if(j!==i&&Math.hypot(nodes[j].x-n.x,nodes[j].z-n.z)<12.5&&!n.e.includes(j))n.e.push(j)});
  const near=(x,z)=>{let b=0,d=1e9;nodes.forEach((n,i)=>{const k=(n.x-x)**2+(n.z-z)**2;if(k<d){d=k;b=i}});return b};
  const root=near(...hq.wc);nodes[root].d=0;const q=[root];for(let h=0;h<q.length;h++){const n=nodes[q[h]];for(const j of n.e){const m=nodes[j],d=n.d+Math.hypot(m.x-n.x,m.z-n.z)+1.5;if(d<m.d-.01){m.d=d;m.p=q[h];q.push(j)}}}
  const segs=[];for(const o of biz)if(o.owner===owner&&o!==hq&&o.income>0){let i=near(...o.wc);const n=nodes[i];segs.push({a:[o.wc[0],o.wc[1]],b:[n.x,n.z],f:o.income,d0:n.d+20,d1:n.d,own:owner});while(i!==root&&i>=0){nodes[i].f+=o.income;i=nodes[i].p}}
  const dir=i=>{const n=nodes[i],m=nodes[n.p];if(!m)return null;const l=Math.hypot(m.x-n.x,m.z-n.z)||1;return[(m.x-n.x)/l,(m.z-n.z)/l]};
  nodes.forEach((n,i)=>{if(n.f>0&&n.p>=0){const m=nodes[n.p];segs.push({a:[n.x,n.z],b:[m.x,m.z],f:n.f,d0:n.d,d1:m.d,u0:dir(i),u1:dir(n.p)||dir(i),own:owner})}});const n=nodes[root];segs.push({a:[n.x,n.z],b:hq.wc,f:9e4,d0:0,d1:-20,own:owner});return segs}
