/* ---------- 7. GROUND SHEET ---------- */
const WX=-300,WY=-430,WW=2300,WH=1640,HZ=-44;
const WEST=[[-900,HZ/K],[1060,HZ/K],N.W0,N.W1,N.W2,N.W3,N.W4,N.W5,N.W6,[-60,1330],[-330,1400],[-900,1440]],EAST=[[1230,HZ/K],N.E0,N.E1,N.E2,N.E3,N.E4,N.E5,N.E6,N.F8,N.F9,[1800,1560],[2050,1660],[2900,1700],[2900,HZ/K]];
let shadow=null;
const SX=.66,SY=.17;
function castShadows(){shadow=new Path2D();for(const it of items){if(it.tree)continue;for(const [p,z0,z1] of it.vol){if(z1-z0<2)continue;const h=hull([...p.map(v=>V(v.x+SX*z0,v.y+SY*z0)),...p.map(v=>V(v.x+SX*z1,v.y+SY*z1))]);h.forEach((v,i)=>shadow[i?'lineTo':'moveTo'](v.x,v.y*K));shadow.closePath()}}}
const pk=(p,dy=0)=>x=>{p.forEach((v,i)=>x[i?'lineTo':'moveTo'](v.x??v[0],(v.y??v[1])*K+dy));x.closePath()};
const segPath=(a,b)=>x=>{x.moveTo(a.x,a.y*K);x.lineTo(b.x,b.y*K)};
function ground(P){const c=P.c,m=P.m,B='rgb(0,0,255)';
 // sky: a mural sunburst
 P.rect(WX,WY,WW,HZ-WY+2,P.lin(0,WY,0,HZ,css([12,38,52]),css([30,86,92]),css([214,150,92]),css([255,214,146])));
 for(let i=0;i<26;i++){const a=Math.PI*(1+(i+.12)/26),b=Math.PI*(1+(i+.62)/26);c.fillStyle='rgba(255,226,158,.17)';c.beginPath();c.moveTo(1120,HZ);c.lineTo(1120+Math.cos(a)*2200,HZ+Math.sin(a)*2200);c.lineTo(1120+Math.cos(b)*2200,HZ+Math.sin(b)*2200);c.fill()}
 for(const [r,f] of [[236,'rgba(255,206,120,.34)'],[186,'rgba(255,222,146,.6)'],[142,css(GOLD.lit)]]){P.path(x=>x.arc(1120,HZ,r,Math.PI,0),f,r===142?GM:'#000')}
 for(let k=0;k<3;k++){const col=[[104,120,116],[54,92,98],[26,64,76]][k];c.beginPath();c.moveTo(WX,HZ+4);const q=rng(40+k);let x=WX-40;while(x<WX+WW+80){const w=110+q()*150,h=(74-k*18)*(.55+q()*.8);c.lineTo(x+w*.5,HZ-h);c.lineTo(x+w,HZ-h*.15);x+=w}c.lineTo(WX+WW+99,HZ+4);c.fillStyle=css(col);c.fill();m.fillStyle='#000';m.fill()}
 // water
 P.rect(WX,HZ,WW,WY+WH-HZ,P.lin(0,HZ,0,WY+WH,css([70,140,136]),css([26,96,106]),css([14,66,82]),css([9,44,62])),B);
 for(const L of [WEST,EAST]){c.lineJoin='round';m.lineJoin='round';for(const [dy,w,f,g] of [[19,30,'rgba(6,26,40,.55)',B],[9,30,'rgb(20,42,52)','#000'],[5,30,'rgb(122,124,106)','#000'],[0,30,'rgb(24,50,62)','#000']]){c.fillStyle=c.strokeStyle=f;m.fillStyle=m.strokeStyle=g;c.lineWidth=m.lineWidth=w;for(const x of [c,m]){x.beginPath();pk(L,dy)(x);x.stroke();x.fill()}}}
 P.path(pk(WEST),css([22,56,66]));P.path(pk(EAST),css([22,56,66]));
 // contour fields beyond the city
 c.save();c.beginPath();pk(WEST)(c);pk(EAST)(c);c.clip();c.lineWidth=9;for(let i=0;i<22;i++){c.strokeStyle=i%2?'rgba(60,104,100,.35)':'rgba(10,34,46,.35)';c.beginPath();c.ellipse(-520,500,300+i*22,560+i*20,0,-1.6,1.6);c.stroke();c.beginPath();c.ellipse(2260,420,260+i*21,600+i*20,0,1.5,4.8);c.stroke()}c.restore();
 for(const p of PIERS){P.path(pk(p,14),'rgba(5,24,36,.6)',B);P.path(pk(p,8),'rgb(16,34,42)');P.path(pk(p),'rgb(92,94,82)');c.save();c.beginPath();pk(p)(c);c.clip();c.strokeStyle='rgba(20,40,46,.5)';c.lineWidth=.7;c.beginPath();for(let y=1540;y<1830;y+=7){c.moveTo(600,y*K);c.lineTo(1600,y*K)}c.stroke();c.restore()}
 // streets: one dark wet plane under every district
 for(const D of DIST){c.fillStyle=c.strokeStyle='rgb(23,46,58)';c.lineWidth=34;c.lineJoin='round';c.beginPath();pk(D.poly)(c);c.fill();c.stroke()}
 // bridge decks
 for(const [a,b,w] of BRIDGES){const A=N[a],Z=N[b],l=Math.hypot(Z[0]-A[0],Z[1]-A[1]),ux=(Z[0]-A[0])/l,uy=(Z[1]-A[1])/l,q=(t,s,dy)=>[A[0]+ux*l*t-uy*w*s,(A[1]+uy*l*t+ux*w*s)*K+dy];const sd=ux>0?1:-1;
  P.poly([q(.02,sd,34),q(.98,sd,34),q(.98,-sd,40),q(.02,-sd,40)],'rgba(4,22,36,.45)',B);const n=l>240?6:4;P.path(x=>{x.moveTo(...q(0,sd,0));for(let i=0;i<n;i++){const t0=.06+i/n*.88,t1=.06+(i+1)/n*.88;x.lineTo(...q(t0,sd,0));x.lineTo(...q(t0,sd,26));x.lineTo(...q(t0+.02,sd,26));const s=q(t0+.02,sd,22),e=q(t1-.012,sd,22),mm=q((t0+t1)/2,sd,-2);x.lineTo(...s);x.quadraticCurveTo(mm[0],mm[1]-4,e[0],e[1])}x.lineTo(...q(.94,sd,26));x.lineTo(...q(.96,sd,26));x.lineTo(...q(1,sd,0))},css([150,142,116]));
  P.poly([q(-.06,1,0),q(1.06,1,0),q(1.06,-1,0),q(-.06,-1,0)],'rgb(196,178,138)');P.poly([q(-.08,.84,0),q(1.08,.84,0),q(1.08,-.84,0),q(-.08,-.84,0)],'rgb(27,50,62)');P.line(x=>{x.moveTo(...q(0,sd,1));x.lineTo(...q(1,sd,1))},css(GOLD.mid),1.6,GM)}
 // street markings: tram rails on the grand avenues, kerb lights
 c.lineCap='butt';for(const s of segs){if(s.w>20){c.strokeStyle='rgba(206,196,158,.28)';c.lineWidth=.9;for(const o of [-3.2,-1.4,1.4,3.2]){const l=Math.hypot(s.b.x-s.a.x,s.b.y-s.a.y),nx=-(s.b.y-s.a.y)/l*o,ny=(s.b.x-s.a.x)/l*o;c.beginPath();c.moveTo(s.a.x+nx,(s.a.y+ny)*K);c.lineTo(s.b.x+nx,(s.b.y+ny)*K);c.stroke()}}else if(s.w>10){c.strokeStyle='rgba(206,196,158,.26)';c.lineWidth=.8;c.setLineDash([5,7]);c.beginPath();segPath(s.a,s.b)(c);c.stroke();c.setLineDash([])}}
 // pavements and plots
 for(const b of blocks){P.path(pk(b.pave,1.6),'rgb(12,30,40)');P.path(pk(b.pave),'rgb(74,100,98)');c.strokeStyle='rgba(196,206,176,.38)';c.lineWidth=.7;c.beginPath();pk(inset(b.pave,.6))(c);c.stroke()}
 for(const p of plots){if(p.type){const l=palOf(p).pave,g=p.owner===1;P.path(pk(inset(p.poly,-0+.01)),css(l));if(p.owner){c.strokeStyle=g?css(GOLD.lit):'rgb(226,64,42)';m.strokeStyle=g?GM:'#000';c.lineWidth=m.lineWidth=1.3;const q=inset(p.poly,1.4);for(const x of [c,m]){x.beginPath();pk(q)(x);x.stroke()}}}else P.path(pk(p.foot),'rgb(38,64,70)')}
 // the park
 P.path(pk(PARK,1.6),'rgb(12,30,40)');P.path(pk(PARK),'rgb(150,150,116)');const G=inset(PARK,6);P.path(pk(G),P.lin(1300,0,1750,0,css([74,124,88]),css([30,82,78])));c.save();c.beginPath();pk(G)(c);c.clip();c.scale(1,K);
 for(let i=0;i<14;i++){c.fillStyle=i%2?'rgba(170,190,110,.13)':'rgba(8,44,52,.16)';c.beginPath();c.moveTo(pc.x,pc.y);c.arc(pc.x,pc.y,420,i/14*6.283,(i+1)/14*6.283);c.fill()}
 c.strokeStyle='rgb(206,190,142)';c.lineWidth=7;c.beginPath();c.moveTo(pc.x-300,pc.y-150);c.lineTo(pc.x+300,pc.y+150);c.moveTo(pc.x-200,pc.y+220);c.lineTo(pc.x+230,pc.y-253);c.stroke();c.lineWidth=5;c.beginPath();c.ellipse(pc.x,pc.y,150,150,0,0,7);c.stroke();c.fillStyle='rgb(206,190,142)';c.beginPath();c.arc(pc.x,pc.y,24,0,7);c.fill();c.restore();
 P.path(x=>x.ellipse(LAKE.x,LAKE.y*K,LAKE.a+4,(LAKE.b+4)*K,0,0,7),'rgb(214,198,150)');P.path(x=>x.ellipse(LAKE.x,LAKE.y*K,LAKE.a,LAKE.b*K,0,0,7),'rgb(28,98,106)',B);
 // long shadows, then the light each holding throws on the street
 c.fillStyle='rgba(5,14,34,.52)';c.fill(shadow);
 c.save();c.globalCompositeOperation='lighter';for(const b of biz){if(!b.owner&&b.level<2)continue;const r=62+b.level*17,q=c.createRadialGradient(0,0,r*.25,0,0,r),k=b.owner===1?[255,176,72,.44]:b.owner===2?[232,42,24,.42]:[190,200,150,.12];q.addColorStop(0,css(k,k[3]));q.addColorStop(.5,css(k,k[3]*.42));q.addColorStop(1,css(k,0));c.save();c.translate(b.c.x,b.c.y*K);c.scale(1,K);c.fillStyle=q;c.fillRect(-r,-r,r*2,r*2);c.restore()}
 c.restore()}

/* ---------- 8. TILE CACHE: vector art baked to textures at two scales ---------- */
const mkc=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
const TIERS=[{u:512,s:1.5,map:new Map(),cap:99},{u:256,s:3,map:new Map(),cap:Math.min(innerWidth,innerHeight)<700?28:60}];
const sheets=TIERS.map(t=>[1,1,.5].map(k=>{const c=mkc(t.u*t.s*k,t.u*t.s*k);return c.getContext('2d',{alpha:true})}));
function bake(t,i,j){const T=TIERS[t],[g,b,m]=sheets[t],n=T.u*T.s,x=WX+i*T.u,y=WY+j*T.u;for(const c of [g,b,m]){c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,n,n);const s=c===m?T.s/2:T.s;c.setTransform(s,0,0,s,-x*s,-y*s)}m.fillStyle='#000';m.fillRect(x,y,T.u,T.u);
 g.save();ground(new Paint(g,m));g.restore();const P=new Paint(b,m);for(const it of ORDER){const q=it.bb;if(q[2]<x||q[0]>x+T.u||q[3]<y||q[1]>y+T.u)continue;it.draw(P,rng(it.seed))}
 return{x,y,u:T.u,tex:[g,b,m].map(c=>texOf(c.canvas)),used:0}}
