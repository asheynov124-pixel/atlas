/* ---------- 1. MATHS, PALETTE ---------- */
const K=.62;                                   // foreshortening of the ground plane
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v, lerp=(a,b,t)=>a+(b-a)*t, sst=(a,b,v)=>{v=clamp((v-a)/(b-a));return v*v*(3-2*v)};
const mix=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
const css=(c,a)=>a===undefined?`rgb(${c[0]|0},${c[1]|0},${c[2]|0})`:`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const mul=(c,f)=>[clamp(c[0]*f,0,255),clamp(c[1]*f,0,255),clamp(c[2]*f,0,255)];
const AMB=[14,40,54], CREAM=[250,232,196], INK=[12,26,34];
const GOLD={lit:[255,222,138],mid:[222,160,58],dark:[128,76,30]};
const GM='rgb(255,0,0)';                       // material: gold leaf
const PAL={
 mine:{lit:[252,230,188],mid:[222,166,104],dark:[112,60,50],roof:[214,170,116],glass:[42,38,44],win:[255,206,112],trim:GOLD.lit,amb:[74,44,48],pave:[196,154,98],gold:1},
 rival:{lit:[206,50,34],mid:[128,24,28],dark:[30,14,24],roof:[74,22,30],glass:[14,8,16],win:[255,112,62],trim:[242,96,54],amb:[18,8,20],pave:[86,24,30],gold:0},
 free:{lit:[164,186,166],mid:[92,130,126],dark:[28,60,72],roof:[84,118,114],glass:[18,40,52],win:[250,218,150],trim:[206,206,176],amb:AMB,pave:[58,88,90],gold:0},
 fab:[
  {lit:[104,138,132],mid:[60,96,102],dark:[20,48,62],roof:[60,94,98]},
  {lit:[126,148,132],mid:[74,102,100],dark:[26,50,60],roof:[82,106,98]},
  {lit:[92,122,128],mid:[50,84,96],dark:[17,42,57],roof:[48,82,92]},
  {lit:[150,142,118],mid:[92,96,90],dark:[34,50,58],roof:[104,104,90]}
 ].map(p=>({...p,glass:[14,36,48],win:[246,206,130],trim:p.lit,amb:AMB,pave:[46,74,80],gold:0}))};
/* each district keeps its own temperature */
const TINT={theatre:[[150,104,104],.30],uptown:[[92,138,150],.28],market:[[186,140,84],.30],foundry:[[118,92,84],.42],exchange:[[176,170,140],.26],financial:[[150,166,150],.30],waterfront:[[60,132,136],.34],eastside:[[128,120,136],.30],docks:[[52,96,120],.38]};
const tinted=(p,d,v)=>{const [c,k]=TINT[d]||[[90,120,120],0],q={...p};q.lit=mix(p.lit,mul(c,1.28),k*1.3);q.mid=mix(p.mid,mul(c,.8),k);q.dark=mix(p.dark,mul(c,.3),k*.6);q.roof=mul(mix(p.roof,mul(c,.86),k*1.5*v),.8+v*.42);return q};
/* polygons live in plan space; positive area = clockwise on screen */
const area=p=>{let s=0;for(let i=0,n=p.length;i<n;i++){const a=p[i],b=p[(i+1)%n];s+=a.x*b.y-b.x*a.y}return s/2};
const pos=p=>area(p)<0?p.slice().reverse():p;
const cen=p=>{let x=0,y=0,s=0;for(let i=0,n=p.length;i<n;i++){const a=p[i],b=p[(i+1)%n],c=a.x*b.y-b.x*a.y;s+=c;x+=(a.x+b.x)*c;y+=(a.y+b.y)*c}return{x:x/(3*s),y:y/(3*s)}};
const V=(x,y,w=0)=>({x,y,w});
function inset(p,d){const n=p.length,L=[];for(let i=0;i<n;i++){const a=p[i],b=p[(i+1)%n],l=Math.hypot(b.x-a.x,b.y-a.y)||1,nx=(b.y-a.y)/l,ny=-(b.x-a.x)/l,k=typeof d==='number'?d:d(a,i);
  L.push([a.x-nx*k,a.y-ny*k,(b.x-a.x)/l,(b.y-a.y)/l])}
 const o=[];for(let i=0;i<n;i++){const A=L[(i+n-1)%n],B=L[i],den=A[2]*B[3]-A[3]*B[2];let x,y;if(Math.abs(den)<.08){x=(B[0]);y=(B[1])}else{const t=((B[0]-A[0])*B[3]-(B[1]-A[1])*B[2])/den;x=A[0]+A[2]*t;y=A[1]+A[3]*t}o.push(V(x,y,p[i].w))}
 const a0=area(p),a1=area(o);if(a1>a0*.04&&a1<=a0*1.001){let ok=true;for(let i=0;i<n&&ok;i++){const a=p[i],b=p[(i+1)%n],c=o[i],e=o[(i+1)%n];if((b.x-a.x)*(e.x-c.x)+(b.y-a.y)*(e.y-c.y)<0)ok=false}if(ok)return o}
 const c=cen(p),r=Math.sqrt(a0),k=Math.max(.25,1-2*(typeof d==='number'?d:4)/r);return p.map(v=>V(c.x+(v.x-c.x)*k,c.y+(v.y-c.y)*k,v.w))}
function clip(p,q,d,w){const s=p.map(v=>(v.x-q.x)*d.y-(v.y-q.y)*d.x),A=[],B=[],X=[];
 for(let i=0,n=p.length;i<n;i++){const a=p[i],b=p[(i+1)%n],sa=s[i],sb=s[(i+1)%n];(sa>=0?A:B).push(V(a.x,a.y,a.w));
  if((sa>=0)!==(sb>=0)){const t=sa/(sa-sb),x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;X.push(V(x,y));if(sa>=0){A.push(V(x,y,w));B.push(V(x,y,a.w))}else{B.push(V(x,y,w));A.push(V(x,y,a.w))}}}
 return X.length===2?[A,B,X]:null}
function obb(p){let best=null;for(let i=0,n=p.length;i<n;i++){const a=p[i],b=p[(i+1)%n],l=Math.hypot(b.x-a.x,b.y-a.y);if(l<8)continue;const ux=(b.x-a.x)/l,uy=(b.y-a.y)/l;let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9;for(const q of p){const u=q.x*ux+q.y*uy,v=-q.x*uy+q.y*ux;u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v)}const A=(u1-u0)*(v1-v0);if(!best||A<best.A)best={A,ux,uy,u0,u1,v0,v1}}return best}
const inside=(p,x,y)=>{for(let i=0,n=p.length;i<n;i++){const a=p[i],b=p[(i+1)%n];if((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x)<0)return false}return true};
/* largest oriented rectangle that sits in a footprint, for vaults, domes and saw-tooth roofs */
function rectIn(p,sc=1){const o=obb(p),c=cen(p),hu=(o.u1-o.u0)/2,hv=(o.v1-o.v0)/2;let s=1,Q;for(;s>.3;s-=.04){Q=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>V(c.x+o.ux*hu*s*i-o.uy*hv*s*j,c.y+o.uy*hu*s*i+o.ux*hv*s*j));if(Q.every(q=>inside(p,q.x,q.y)))break}
 s*=sc;let ux=o.ux,uy=o.uy,a=hu*s,b=hv*s;if(b>a){[ux,uy]=[-uy,ux];[a,b]=[b,a]}return orect(c.x,c.y,ux,uy,a,b)}
function orect(x,y,ux,uy,a,b){const q=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>V(x+ux*a*i-uy*b*j,y+uy*a*i+ux*b*j));q.x=x;q.y=y;q.ux=ux;q.uy=uy;q.a=a;q.b=b;return q}
const circ=(x,y,r,n=10,ph=.3)=>Array.from({length:n},(_,i)=>V(x+r*Math.cos(ph+i/n*6.2832),y+r*Math.sin(ph+i/n*6.2832)));
function hull(pts){pts=pts.slice().sort((a,b)=>a.x-b.x||a.y-b.y);const cr=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x),h=[];for(const p of pts){while(h.length>1&&cr(h[h.length-2],h[h.length-1],p)<=0)h.pop();h.push(p)}const t=h.length+1;for(let i=pts.length-2;i>=0;i--){const p=pts[i];while(h.length>=t&&cr(h[h.length-2],h[h.length-1],p)<=0)h.pop();h.push(p)}h.pop();return h}

/* ---------- 2. THE TOWN PLAN ---------- */
const N={N1:[90,90],N2:[520,-10],W0:[1060,-40],W1:[1000,260],W2:[850,520],W3:[640,740],W4:[470,980],W5:[330,1230],W6:[60,1370],N9:[-60,1300],N4:[30,520],N5:[440,420],N7:[-20,960],N8:[330,830],
 E0:[1230,-40],E1:[1175,290],E2:[1010,590],E3:[800,830],E4:[650,1080],E5:[600,1330],E6:[650,1560],F1:[1640,20],F2:[1700,420],F3:[1420,370],F4:[1760,900],F5:[1300,800],F6:[1100,1180],F7:[1700,1350],F8:[1180,1560],F9:[1560,1590]};
const DIST=[
 {n:'theatre',p:'N1 N2 N5 N4',t:40000},{n:'uptown',p:'N2 W0 W1 W2 N5',t:44000},{n:'market',p:'N4 N5 W2 W3 N8 N7',t:42000},{n:'foundry',p:'N7 N8 W3 W4 W5 W6 N9',t:52000},
 {n:'exchange',p:'E0 F1 F2 F3 E1',t:44000},{n:'financial',p:'E1 F3 F5 E3 E2',t:36000},{n:'park',p:'F3 F2 F4 F5',t:0},{n:'waterfront',p:'E3 F5 F6 E5 E4',t:42000},{n:'eastside',p:'F5 F4 F7 F6',t:46000},{n:'docks',p:'E5 F6 F7 F9 F8 E6',t:60000}];
const GRAND=['N5 W2','E3 F5','E1 F3','N8 W3','F5 F6','N2 N5','F3 F5'];
const BRIDGES=[['W1','E1',22],['W3','E3',26],['W5','E5',24]];
const R=rng(4207), segs=[],blocks=[],plots=[];
const quay=new Set('W0 W1 W2 W3 W4 W5 W6 E0 E1 E2 E3 E4 E5 E6 F8 F9'.split(' '));
const ew=(a,b)=>GRAND.includes(a+' '+b)||GRAND.includes(b+' '+a)?23:(quay.has(a)&&quay.has(b)?15:17);
const seen=new Set();
for(const D of DIST){const ks=D.p.split(' ');D.poly=ks.map((k,i)=>V(...N[k],ew(k,ks[(i+1)%ks.length])));
 ks.forEach((k,i)=>{const j=ks[(i+1)%ks.length],id=[k,j].sort().join();if(!seen.has(id)){seen.add(id);segs.push({a:V(...N[k]),b:V(...N[j]),w:ew(k,j),d:D.n})}});
 if(D.poly&&area(D.poly)<0){console.warn('orientation',D.n)}
 if(!D.t)continue;
 (function cut(p,lv){const A=area(p),o=obb(p);if(A<D.t*(.8+R()*.5)||lv>5){if(A>2500)blocks.push({d:D,raw:p});return}
  const lu=o.u1-o.u0,lv2=o.v1-o.v0,t=.42+R()*.16,c=lu>lv2?{u:lerp(o.u0,o.u1,t),v:(o.v0+o.v1)/2,dx:-o.uy,dy:o.ux}:{u:(o.u0+o.u1)/2,v:lerp(o.v0,o.v1,t),dx:o.ux,dy:o.uy};
  const j=(R()-.5)*.24,q={x:c.u*o.ux-c.v*o.uy,y:c.u*o.uy+c.v*o.ux},d={x:c.dx*Math.cos(j)-c.dy*Math.sin(j),y:c.dx*Math.sin(j)+c.dy*Math.cos(j)};
  const w=lv<1?11.5:9,r=clip(p,q,d,w);if(!r){blocks.push({d:D,raw:p});return}segs.push({a:r[2][0],b:r[2][1],w,d:D.n});cut(r[0],lv+1);cut(r[1],lv+1)})(D.poly,0)}
for(const [a,b,w] of BRIDGES)segs.push({a:V(...N[a]),b:V(...N[b]),w,bridge:1});
for(const b of blocks){b.pave=inset(b.raw,v=>v.w);const f=b.pave.map(v=>V(v.x,v.y,5));
 (function cut(p,lv){const A=area(p);if(A<15800*(.75+R()*.6)||lv>4){plots.push({poly:p,block:b,foot:inset(p,v=>v.w),c:cen(p),A,owner:0,type:null});return}
  const o=obb(p),lu=o.u1-o.u0,lv2=o.v1-o.v0,t=.43+R()*.14,j=(R()-.5)*.08;const c=lu>lv2?{u:lerp(o.u0,o.u1,t),v:(o.v0+o.v1)/2,dx:-o.uy,dy:o.ux}:{u:(o.u0+o.u1)/2,v:lerp(o.v0,o.v1,t),dx:o.ux,dy:o.uy};
  const r=clip(p,{x:c.u*o.ux-c.v*o.uy,y:c.u*o.uy+c.v*o.ux},{x:c.dx-c.dy*j,y:c.dy+c.dx*j},1.4);if(!r){plots.push({poly:p,block:b,foot:inset(p,v=>v.w),c:cen(p),A,owner:0});return}cut(r[0],lv+1);cut(r[1],lv+1)})(f,0)}
/* holdings: type, level, owner (1 you, 2 rival, 0 unclaimed), wanted place in plan */
const HOLD=[
 ['hq',4,1,1030,760,'Aurum House'],['bank',4,1,1170,560,'Sovereign Trust'],['news',3,1,1250,700,'The Meridian Courier'],['store',3,1,770,1060,'Lazare & Daughters'],['brewery',3,1,1090,900,'Kestrel Brewery'],
 ['theatre',3,1,960,960,'The Orpheum Palace'],['hotel',3,1,730,1240,'Hotel Belvedere'],['market',3,1,520,600,'Lantern Market'],['foundry',2,1,300,1080,'Halloran Ironworks'],['shipping',3,1,760,1450,'Meridian Lines'],['store',2,1,230,700,'Petit Lazare'],
 ['theatre',4,1,320,230,'The Alhambra'],['bank',2,1,620,120,'Uptown Savings'],['hotel',2,1,1440,1130,'The Eastgate'],['market',2,1,760,1220,'Fishwives’ Hall'],['news',2,1,1500,120,'The Evening Star'],['brewery',2,1,1600,1060,'Corbel Distillery'],['shipping',2,1,1060,1400,'Pier Nine'],['foundry',3,1,120,1080,'Vulcan Works'],
 ['rhq',4,2,860,400,'Vane Tower'],['bank',3,2,1290,210,'Vane & Co.'],['hotel',3,2,760,260,'The Regent Noir'],['store',3,2,700,560,'Maison Vane'],['theatre',3,2,480,200,'The Scarlet'],['news',3,2,930,140,'The Vane Dispatch'],['foundry',3,2,180,1230,'Blackmoor Steel'],['brewery',2,2,440,900,'Vane Spirits'],['shipping',3,2,960,1290,'Vane Shipping'],
 ['bank',2,2,1540,260,'Vane Mortgage'],['store',2,2,1300,1080,'Vane Emporium'],['market',2,2,1460,1330,'East Hall'],['hotel',2,2,180,400,'The Sable'],['market',2,2,560,880,'Quay Market'],['news',2,2,1350,330,'Vane Wireless'],
 ['market',2,0,330,560,'Chapel Market'],['news',2,0,110,600,'The Tribune'],['foundry',2,0,90,900,'Old Foundry'],['store',2,0,1560,960,'Gorham’s'],['shipping',1,0,1350,1470,'Coal Wharf'],['hotel',2,0,900,60,'The Lyric'],['bank',1,0,1120,430,'Guild Bank'],['theatre',2,0,410,360,'The Majestic'],['brewery',1,0,1640,1230,'Eastside Ales'],['store',1,0,1420,60,'Union Stores']];
const NEED={hq:6000,rhq:5000,foundry:5500,shipping:5500};
const biz=[];
for(const [type,level,owner,x,y,name] of HOLD){let b=null,bd=1e9;for(const p of plots){if(p.type||area(p.foot)<(NEED[type]||3600))continue;const o=obb(p.foot),d=Math.hypot(p.c.x-x,p.c.y-y)+Math.max(0,.86-area(p.foot)/o.A)*950;if(d<bd){bd=d;b=p}}Object.assign(b,{type,level,owner,name});biz.push(b)}
const RATE={hq:6200,rhq:6200,bank:3100,news:1900,store:1700,hotel:1500,theatre:1650,brewery:1200,market:900,foundry:1400,shipping:1550};
const income=b=>Math.round(RATE[b.type]*Math.pow(1.75,b.level-1)*(b.fire?.12:1)/10)*10;
const HQ=biz[0],RHQ=biz.find(b=>b.type==='rhq'),FIRE=biz.find(b=>b.type==='brewery'&&b.owner===1);FIRE.fire=1;

/* ---------- 3. STREET GRAPH ---------- */
const nodes=[],edges=[];
const node=(x,y)=>{for(let i=0;i<nodes.length;i++)if(Math.hypot(nodes[i].x-x,nodes[i].y-y)<5)return i;nodes.push({x,y,e:[]});return nodes.length-1};
for(const s of segs){const L=Math.hypot(s.b.x-s.a.x,s.b.y-s.a.y),ux=(s.b.x-s.a.x)/L,uy=(s.b.y-s.a.y)/L,ts=[0,L];
 for(const o of segs)if(o!==s)for(const q of [o.a,o.b]){const t=(q.x-s.a.x)*ux+(q.y-s.a.y)*uy,d=Math.abs(-(q.x-s.a.x)*uy+(q.y-s.a.y)*ux);if(d<2.5&&t>4&&t<L-4)ts.push(t)}
 ts.sort((a,b)=>a-b);for(let i=0;i<ts.length-1;i++){if(ts[i+1]-ts[i]<4)continue;const a=node(s.a.x+ux*ts[i],s.a.y+uy*ts[i]),b=node(s.a.x+ux*ts[i+1],s.a.y+uy*ts[i+1]);if(a===b)continue;const e={a,b,w:s.w,l:ts[i+1]-ts[i],s};e.i=edges.length;edges.push(e);nodes[a].e.push(e);nodes[b].e.push(e)}}
const nearEdge=c=>{let be,bd=1e9,bt=0;for(const e of edges){if(e.s.bridge)continue;const a=nodes[e.a],b=nodes[e.b],t=clamp(((c.x-a.x)*(b.x-a.x)+(c.y-a.y)*(b.y-a.y))/(e.l*e.l)),d=Math.hypot(a.x+(b.x-a.x)*t-c.x,a.y+(b.y-a.y)*t-c.y);if(d<bd){bd=d;be=e;bt=t}}const a=nodes[be.a],b=nodes[be.b];return{e:be,t:bt,x:a.x+(b.x-a.x)*bt,y:a.y+(b.y-a.y)*bt}};
function routesTo(target){const g=nearEdge(target.c),dist=nodes.map(()=>1e9),par=nodes.map(()=>-1),Q=new Set(nodes.keys());dist[g.e.a]=g.t*g.e.l;dist[g.e.b]=(1-g.t)*g.e.l;
 while(Q.size){let u=-1;for(const q of Q)if(u<0||dist[q]<dist[u])u=q;Q.delete(u);for(const e of nodes[u].e){const v=e.a===u?e.b:e.a,d=dist[u]+e.l*(e.w>16?.8:1);if(d<dist[v]){dist[v]=d;par[v]=u}}}
 return b=>{const s=nearEdge(b.c),P=[b.c,s];if(s.e!==g.e){let u=dist[s.e.a]+s.t*s.e.l<dist[s.e.b]+(1-s.t)*s.e.l?s.e.a:s.e.b;while(u>=0){P.push(nodes[u]);u=par[u]}}P.push(g,target.c);
  const o=[];let l=0;P.forEach((q,i)=>{if(i){const d=Math.hypot(q.x-P[i-1].x,q.y-P[i-1].y);if(d<.5)return;l+=d}o.push({x:q.x,y:q.y,l})});return o}}
const along=(P,l)=>{let i=1;while(i<P.length-1&&P[i].l<l)i++;const a=P[i-1],b=P[i],t=clamp((l-a.l)/(b.l-a.l||1));return{x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),dx:(b.x-a.x)/(b.l-a.l||1),dy:(b.y-a.y)/(b.l-a.l||1)}};
const wealth=(x,y)=>{let s=.12;for(const b of biz){const d=Math.hypot(b.c.x-x,b.c.y-y);s+=income(b)/14000*Math.exp(-d*d/26000)}return s};
for(const e of edges){const a=nodes[e.a],b=nodes[e.b];e.pros=e.s.bridge?1.3:wealth((a.x+b.x)/2,(a.y+b.y)/2)}
