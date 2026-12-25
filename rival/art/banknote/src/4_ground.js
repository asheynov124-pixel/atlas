const LAND='U0 U1 U2 U3 U5 U6 U7 T8 M8 N8 S9 X4 P4 X2 X1 X0 V0 Q0 W0 S0 N0 M0 T0'.split(' ').map(k=>N[k]);
/* ---------- 5a. ground plate ---------- */
const TREES=(()=>{const r=RNG(31),T=[];const add=(x,y,k)=>{if(!inside(WATER,x,y))T.push({x,y,k,s:r()})};
  for(const e of EDGES){if(e.cls!=='ave')continue;const ux=(e.q[0]-e.p[0])/e.len,uy=(e.q[1]-e.p[1])/e.len;for(let t=30;t<e.len-26;t+=27)for(const s of [-1,1])add(e.p[0]+ux*t-uy*s*(e.w-1),e.p[1]+uy*t+ux*s*(e.w-1),4.2)}
  const P=insetE(PARKF.P,PARKF.P.map(()=>26)),c=cen(P);for(let i=0;i<330;i++){const x=300+r()*600,y=1120+r()*350;if(inside(P,x,y)&&!parkOpen(x,y))add(x,y,5+r()*4)}
  for(let i=0;i<1500;i++){const x=-500+r()*2900,y=-420+r()*2700;if(inside(LAND,x,y))continue;if(Math.sin(x*.011)+Math.sin(y*.013+x*.004)>.75)add(x,y,6+r()*4)}
  return T.sort((a,b)=>a.y-b.y)})();
function parkOpen(x,y){const a=(x-585)/112,b=(y-1312)/46;if(a*a+b*b<1.15)return true;return Math.abs(y-(1195+(x-300)*.12+26*Math.sin(x*.016)))<11||Math.abs(x-(730+30*Math.sin(y*.02)))<10||Math.hypot(x-770,(y-1235))<30}
const line=(c,A,s)=>{c.beginPath();A.forEach((p,i)=>i?c.lineTo(p[0]*s,p[1]*KY*s):c.moveTo(p[0]*s,p[1]*KY*s))};
const poly=(c,A,s)=>{line(c,A,s);c.closePath()};
function drawGround(c,s,d,x0,y0,x1,y1){ // region in device px (already translated)
  const E=new Engraver(c,s,d),u0=x0/s,u1=x1/s,v0=y0/s/KY,v1=y1/s/KY;const hit=(P,m=30)=>{let a=1e9,b=-1e9,e=1e9,f=-1e9;for(const p of P){a=Math.min(a,p[0]);b=Math.max(b,p[0]);e=Math.min(e,p[1]);f=Math.max(f,p[1])}return a-m<u1&&b+m>u0&&e-m<v1&&f+m>v0};
  c.fillStyle=INK.paper;c.fillRect(x0,y0,x1-x0,y1-y0);
  // currency underprint: interlaced waves, two pale plates
  for(const [col,ph,am] of [['#b9c9a8',0,1],['#dcb9a4',Math.PI,1],['#c9c39b',Math.PI/2,.5]]){c.beginPath();const G=22;for(let k=Math.floor(y0/s/G)-1;k<y1/s/G+1;k++){for(let x=u0-6;x<=u1+6;x+=6){const y=k*G+G*.62*am*Math.sin(x*.052+ph+k*.0)+4*Math.sin(x*.009+k*.35);x===u0-6?c.moveTo(x*s,y*s):c.lineTo(x*s,y*s)}}c.strokeStyle=col;c.lineWidth=.8*d*.8;c.stroke()}
  country(E,hit);
  // water
  if(hit(WATER)){c.save();poly(c,WATER,s);c.fillStyle=INK.water;c.fill();c.clip();
    const st=E.sp*1.55,bx=7*Math.max(1,.8/s*d);c.beginPath();for(let k=Math.floor(y0/st)-1;k*st<y1+st;k++){const y=k*st;const U=[],D=[];for(let x=Math.floor(u0/bx)*bx-bx;x<=u1+bx;x+=bx){const yy=y/s;const w=E.sp*(.20+.17*Math.sin(x*.021+yy*.05)+.15*Math.sin(x*.0073-yy*.031+1.7)+.09*Math.sin(x*.09+k*2.1));const Y=y+Math.sin(x*.06+k*.9)*st*.22+Math.sin(x*.013+yy*.02)*st*.5;U.push([x*s,Y-Math.max(0,w)*.5]);D.push([x*s,Y+Math.max(0,w)*.5])}
      c.moveTo(U[0][0],U[0][1]);for(const q of U)c.lineTo(q[0],q[1]);for(let i=D.length-1;i>=0;i--)c.lineTo(D[i][0],D[i][1]);c.closePath()}c.fillStyle=INK.waterInk;c.fill();
    c.lineJoin='round';const g=E.lw;for(let i=5;i>0;i--){const w=i*i*1.0*s+i*3*s*.7;poly(c,WATER,s);c.strokeStyle=INK.waterInk;c.lineWidth=2*w+g*(1.6-i*.15);c.stroke();c.strokeStyle=INK.water;c.lineWidth=2*w-g*(1.6-i*.15);c.stroke()}
    c.restore();
    // quay wall: heavy line + stone courses
    poly(c,WATER,s);c.strokeStyle='#2a2925';c.lineWidth=E.lw*3.2;c.stroke();c.strokeStyle=INK.paperLit;c.lineWidth=E.lw*1.2;c.setLineDash([5*s,1.5*s]);c.stroke();c.setLineDash([]);
    piers(E,hit);compass(c,E,s,1690,1470,150,hit)}
  // streets: casing then paper
  c.lineCap='round';for(const pass of [0,1])for(const e of EDGES){if(e.cls==='bridge')continue;if(!hit([e.p,e.q],40))continue;c.beginPath();c.moveTo(e.p[0]*s,e.p[1]*KY*s);c.lineTo(e.q[0]*s,e.q[1]*KY*s);c.lineWidth=(e.w*2+(pass?0:2.4))*s*.93;c.strokeStyle=pass?INK.street:'#6b655a';if(e.cls==='quay'){c.lineWidth*=.86}c.stroke()}c.lineCap='butt';
  for(const e of EDGES)if(e.cls==='bridge'&&hit([e.p,e.q],60))bridge(E,e);
  // blocks
  for(const b of BLOCKS){if(!hit(b.P))continue;poly(c,b.P,s);c.fillStyle=INK.paperLow;c.fill();c.strokeStyle='#5f594e';c.lineWidth=E.lw*1.3;c.stroke();const K=insetE(b.P,b.P.map(()=>3.4));poly(c,K,s);c.lineWidth=E.lw*.55;c.stroke();if(b.park)park(E,b)}
  // carriageway detail: tram rails and setts
  for(const e of EDGES){if(!hit([e.p,e.q],30)||e.cls==='lane'||e.cls==='bridge')continue;const nx=-(e.q[1]-e.p[1])/e.len,ny=(e.q[0]-e.p[0])/e.len;c.strokeStyle='#8f8775';c.lineWidth=E.lw*.6;c.beginPath();for(const o of e.cls==='ave'?[-7.5,-4.5,4.5,7.5]:[0]){c.moveTo((e.p[0]+nx*o)*s,(e.p[1]+ny*o)*KY*s);c.lineTo((e.q[0]+nx*o)*s,(e.q[1]+ny*o)*KY*s)}if(e.cls!=='ave')c.setLineDash([4*s,5*s]);c.stroke();c.setLineDash([])}
  // headquarters circus: the rosette of the note
  if(hit(RINGF.P,60)){const X=HQC[0]*s,Y=HQC[1]*KY*s;poly(c,insetE(RINGF.P,RINGF.P.map(()=>20)),s);c.fillStyle=INK.you.ground;c.fill();c.strokeStyle=INK.you.ink;c.lineWidth=E.lw*1.6;c.stroke();rosette(c,X,Y,106*s,{ry:KY,n:24,m:9,ri:.68,am:.32,ink:INK.you.ink,w:E.lw*.75,a:.85});rosette(c,X,Y,104*s,{ry:KY,n:16,m:5,ri:.72,am:.2,ink:INK.gold,w:E.lw*.9,a:.9})}
  // plots
  for(const b of CITY){if(b.type==='hq'||!hit(b.P))continue;const o=INK[b.owner];if(b.type==='fabric'){poly(c,b.P,s);c.fillStyle='#e6decb';c.fill();continue}
    c.save();poly(c,b.P,s);c.fillStyle=o.ground;c.fill();
    if(b.owner!=='open'){c.clip();const R=Math.sqrt(area(b.P));rosette(c,b.c[0]*s,b.c[1]*KY*s,R*.86*s,{ry:KY,n:14,m:7,ri:.42,am:.58,ink:o.ink,w:E.lw*.62,a:.62})}
    c.restore();poly(c,b.P,s);c.strokeStyle=o.ink;c.lineWidth=E.lw*(b.owner==='open'?.9:2.6);c.stroke();if(b.owner!=='open'){poly(c,insetE(b.P,b.P.map(()=>3.2)),s);c.lineWidth=E.lw*.7;c.stroke()}}
  // cast shadows, one diagonal cut
  c.beginPath();for(const b of CITY){if(!hit(b.P,130))continue;for(const H of shadows(b)){E.hatch(H.map(p=>[p[0]*s,p[1]*KY*s]),1,.55,E.sp*1.05,.42,.34)}}c.fillStyle='#4b473c';c.fill();
}
/* ploughland, hedges and turnpikes beyond the last houses */
const PIKES=[['M0',-1,-.05],['T0',-1,-.25],['Q0',-1,.1],['U1',-.35,-1],['U3',.08,-1],['U6',.5,-1],['T8',1,-.35],['M8',1,.02],['P4',.02,1],['X1',-.3,1]];
const FIELDS=(()=>{const r=RNG(62),F=[],w=150,h=135,J={};const q=(i,j)=>J[i+','+j]||(J[i+','+j]=[-1000+i*w+(r()-.5)*70+j*22,-420+j*h+(r()-.5)*60]);for(let j=0;j<21;j++)for(let i=0;i<26;i++){const P=[q(i,j),q(i+1,j),q(i+1,j+1),q(i,j+1)],c=cen(P);if(inside(LAND,...c)&&P.every(p=>inside(LAND,...p)))continue;F.push({P:insetE(P,P.map(()=>4)),a:r()*Math.PI,k:r(),t:.10+r()*.16,s:r()*1e6|0})}return F})();
function country(E,hit){const c=E.c,s=E.s;for(const f of FIELDS){if(!hit(f.P))continue;const Q=f.P.map(p=>[p[0]*s,p[1]*KY*s]);E.path(Q);c.fillStyle=f.k<.35?'#e3e2c4':f.k<.7?'#ece2c2':'#e8dfc6';c.fill();c.beginPath();if(f.k<.82)E.hatch(Q,Math.cos(f.a),Math.sin(f.a)*KY,E.sp*1.5,f.t,f.t*.4,f.t*.5);else E.hatch(Q,Math.cos(f.a),Math.sin(f.a),E.sp*3,.07,.07);c.fillStyle='#8b8a66';c.fill();
    const r=RNG(f.s);c.beginPath();for(let i=0;i<4;i++){const a=f.P[i],b=f.P[(i+1)%4],n=13;for(let k=0;k<n;k++){const t=(k+r()*.6)/n,x=lerp(a[0],b[0],t)*s,y=lerp(a[1],b[1],t)*KY*s,R=(1.6+r()*1.8)*s;c.moveTo(x+R,y);c.arc(x,y,R,0,TAU)}}c.fillStyle='#d6dab6';c.fill();c.strokeStyle='#6f7352';c.lineWidth=E.lw*.7;c.stroke()}
  for(const [k,dx,dy] of PIKES){const p=N[k];if(!hit([p,[p[0]+dx*1500,p[1]+dy*1500]]))continue;for(const [w,col] of [[20,'#6b655a'],[17.5,INK.street]]){c.beginPath();c.moveTo(p[0]*s,p[1]*KY*s);c.quadraticCurveTo((p[0]+dx*400+dy*60)*s,(p[1]+dy*400-dx*60)*KY*s,(p[0]+dx*1500)*s,(p[1]+dy*1500)*KY*s);c.strokeStyle=col;c.lineWidth=w*s;c.stroke()}}}
function bridge(E,e){const c=E.c,s=E.s;const y0=e.p[1]+14,y1=e.q[1]-14,w=e.b==='S3'?19:13,X=y=>lerp(e.p[0],e.q[0],(y-e.p[1])/(e.q[1]-e.p[1]));E.P=INK.open;const Z=7;
  // shadow on water
  c.beginPath();E.hatch([[X(y0)+w,y0],[X(y0)+w+22,y0+5],[X(y1)+w+22,y1+5],[X(y1)+w,y1]].map(p=>[p[0]*s,p[1]*KY*s]),1,.1,E.sp,.7,.5);c.fillStyle='#17393b';c.fill();
  const n=4;for(let i=1;i<n;i++){const y=lerp(y0,y1,i/n),x=X(y);E.box([[x-w-8,y],[x-w,y-7],[x+w,y-7],[x+w+8,y],[x+w,y+7],[x-w,y+7]],-2,Z-1,{})}
  E.box([[X(y0)-w,y0-14],[X(y0)+w,y0-14],[X(y1)+w,y1+14],[X(y1)-w,y1+14]],0,.2,{lid:{t:0,swell:0,fill:INK.street}});
  for(const o of [-1,1]){const V=[],V2=[];for(let i=0;i<=20;i++){const y=lerp(y0-10,y1+10,i/20);V.push([X(y)+o*w,y,4]);V2.push([X(y)+o*w,y,0])}E.line(V,1.6);E.line(V2,1.2);for(let i=0;i<=20;i++)E.line([V[i],V2[i]],.8);for(const k of [0,.5,1]){const y=lerp(y0-8,y1+8,k);E.lathe(X(y)+o*w,y,[[2.6,0],[2.4,8],[3,8.4],[.3,13]],{})}}}
function piers(E,hit){const c=E.c;E.P=INK.open;for(const [x,y,w,l,a] of [[1412,1210,17,150,.08],[1440,1440,17,190,-.05],[1425,1660,15,160,.04]]){const ux=Math.cos(a),uy=Math.sin(a),q=(p,v)=>[x+ux*p-uy*v,y+uy*p+ux*v];const P=[q(0,-w),q(l,-w),q(l,w),q(0,w)];if(!hit(P,60))continue;
    c.beginPath();E.hatch(P.map(p=>[(p[0]+16)*E.s,(p[1]+14)*KY*E.s]),1,.1,E.sp,.6,.6);c.fillStyle='#17393b';c.fill();for(let i=1;i<9;i++){const p=q(l*i/9,w-1);E.line([[p[0],p[1],-6],[p[0],p[1],2]],2.4)}E.box(P,0,4,{lid:{t:.16,dx:uy,dy:ux,fill:'#e7ddc2'}})}}
function compass(c,E,s,x,y,R,hit){if(!hit([[x-R,y-R],[x+R,y+R]]))return;const X=x*s,Y=y*KY*s,r=R*s;c.save();c.beginPath();c.ellipse(X,Y,r*1.02,r*1.02*KY,0,0,TAU);c.fillStyle='#e6e6d2';c.fill();c.strokeStyle=INK.waterInk;c.lineWidth=E.lw*1.4;c.stroke();rosette(c,X,Y,r,{ry:KY,n:32,m:8,ri:.8,am:.2,ink:INK.waterInk,w:E.lw*.6,a:.9});rosette(c,X,Y,r*.62,{ry:KY,n:16,m:8,ri:.3,am:.7,ink:'#7d1220',w:E.lw*.55,a:.55});
  for(let k=0;k<16;k++){const a=k*TAU/16-Math.PI/2,L=r*(k%4===0?.92:k%2===0?.68:.46),b=TAU/32;for(const o of [-1,1]){c.beginPath();c.moveTo(X,Y);c.lineTo(X+Math.cos(a)*L,Y+Math.sin(a)*L*KY);const q=a+o*b*2,m=L*(k%4===0?.2:.24);c.lineTo(X+Math.cos(q)*m,Y+Math.sin(q)*m*KY);c.closePath();c.fillStyle=o>0?'#1d4447':INK.paperLit;c.fill();c.strokeStyle='#1d4447';c.lineWidth=E.lw*.7;c.stroke()}}c.restore()}
function park(E,b){const c=E.c,s=E.s;c.save();poly(c,insetE(b.P,b.P.map(()=>7)),s);c.fillStyle='#dfe0c2';c.fill();c.clip();c.beginPath();const r=RNG(8);for(let i=0;i<5200;i++){const x=280+r()*620,y=1110+r()*360,k=.35+r()*.6;c.rect(x*s,y*KY*s,k*s*1.9,Math.max(.8,k*s*.7))}c.fillStyle='#7d8560';c.fill();
  const path=(f,w)=>{for(const [col,k] of [['#6b655a',w+1.6],[INK.street,w]]){c.beginPath();f();c.strokeStyle=col;c.lineWidth=k*s;c.stroke()}};
  path(()=>{for(let x=280;x<900;x+=8){const y=1195+(x-300)*.12+26*Math.sin(x*.016);x===280?c.moveTo(x*s,y*KY*s):c.lineTo(x*s,y*KY*s)}for(let y=1100;y<1480;y+=8){const x=730+30*Math.sin(y*.02);y===1100?c.moveTo(x*s,y*KY*s):c.lineTo(x*s,y*KY*s)}},11);
  const X=585*s,Y=1312*KY*s;for(let i=4;i>=0;i--){c.beginPath();c.ellipse(X,Y,(100+i*0-(4-i)*9)*s,(40-(4-i)*5)*KY*1.2*s,-.05,0,TAU);if(i===4){c.fillStyle=INK.water;c.fill()}c.strokeStyle=INK.waterInk;c.lineWidth=E.lw*(i===4?2:.8);c.stroke()}
  c.restore();E.P=INK.open;c.beginPath();c.ellipse(770*s,1235*KY*s,24*s,24*KY*s,0,0,TAU);c.fillStyle=INK.street;c.fill();c.lineWidth=E.lw;c.strokeStyle='#5f594e';c.stroke()}
const TREEP={ink:'#59603f',deep:'#3d4428',fill:'#dde0be',side:'#dde0be',roof:'#cfd4a8'};
function drawTree(E,t){E.P=TREEP;const k=t.k;E.k=.95;E.lathe(t.x,t.y,[[k*.5,2],[k*.95,k*.6],[k,k*1.1],[k*.78,k*1.7],[k*.3,k*2.15]],{dark:.15,sp:.85});E.k=1}
function drawBandstand(E){E.P=INK.open;E.lathe(770,1235,[[15,0],[15,4]],{ribs:0});for(let i=0;i<7;i++){const a=Math.PI*i/6;E.line([[770+Math.cos(a)*13,1235+Math.sin(a)*13,4],[770+Math.cos(a)*13,1235+Math.sin(a)*13,19]],1.4)}E.lathe(770,1235,[[17,19],[8,27],[1,33]],{ribs:9})}
const STAND=[...CITY.map(b=>({y:b.type==='hq'?b.c[1]+40:b.c[1],b,x0:Math.min(...b.P.map(p=>p[0]))-28,x1:Math.max(...b.P.map(p=>p[0]))+40,y0:Math.min(...b.P.map(p=>p[1]))*KY-HEIGHT(b)*KZ-20,y1:Math.max(...b.P.map(p=>p[1]))*KY+24})),...TREES.map(t=>({y:t.y,t,x0:t.x-12,x1:t.x+12,y0:t.y*KY-22,y1:t.y*KY+8})),{y:1235,bs:1,x0:745,x1:795,y0:1235*KY-40,y1:1235*KY+15}].sort((a,b)=>a.y-b.y);
function drawStanding(c,s,d,x0,y0,x1,y1){const E=new Engraver(c,s,d);let n=0;for(const q of STAND){if(q.x0*s>x1||q.x1*s<x0||q.y0*s>y1||q.y1*s<y0)continue;n++;if(q.t)drawTree(E,q.t);else if(q.bs)drawBandstand(E);else drawBuilding(E,q.b)}return n}
