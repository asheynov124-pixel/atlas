/* ---------- 4. GOUACHE PAINTER: every mark goes to a colour sheet and a material sheet ----------
   material red = gold leaf, green = lamp-lit glass, blue = water                                  */
PAL.mine.own=1;PAL.rival.own=2;const nul=document.createElement('canvas').getContext('2d');
class Paint{
 constructor(c,m){this.c=c||nul;this.m=m||nul;this.rec=null}
 poly(p,f,m='#000'){for(const [x,s] of [[this.c,f],[this.m,m]]){x.fillStyle=s;x.beginPath();x.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)x.lineTo(p[i][0],p[i][1]);x.closePath();x.fill()}}
 p3(p,f,m){this.poly(p.map(q=>[q[0],q[1]*K-q[2]]),f,m)}
 path(fn,f,m='#000'){for(const [x,s] of [[this.c,f],[this.m,m]]){x.fillStyle=s;x.beginPath();fn(x);x.fill()}}
 line(fn,s,w,m){const x=this.c;x.strokeStyle=s;x.lineWidth=w;x.beginPath();fn(x);x.stroke();if(m){const y=this.m;y.strokeStyle=m;y.lineWidth=w;y.beginPath();fn(y);y.stroke()}}
 rect(x,y,w,h,f,m){this.c.fillStyle=f;this.c.fillRect(x,y,w,h);if(m!==null){this.m.fillStyle=m||'#000';this.m.fillRect(x,y,w,h)}}
 wall(A,B,z){for(const x of [this.c,this.m]){x.save();const l=Math.hypot(B.x-A.x,B.y-A.y);x.transform((B.x-A.x)/l,(B.y-A.y)*K/l,0,-1,A.x,A.y*K-z)}}
 end(){this.c.restore();this.m.restore()}
 lin(x0,y0,x1,y1,...s){const g=this.c.createLinearGradient(x0,y0,x1,y1);s.forEach((c,i)=>g.addColorStop(i/(s.length-1),c));return g}
}
const shade=(nx,ny,nz=0)=>clamp(.40+(-nx*.78+ny*.10)*.62+nz*.34);        // low sun from the west
const ramp=(p,s)=>s<.5?mix(p.dark,p.mid,sst(.05,.5,s)):mix(p.mid,p.lit,sst(.5,.86,s));
const goldAt=s=>css(ramp(GOLD,clamp(s*1.05+.1)));
const fronts=p=>{const o=[];for(let i=0,n=p.length;i<n;i++){const a=p[i],b=p[(i+1)%n],l=Math.hypot(b.x-a.x,b.y-a.y);if(a.x-b.x>.01*l&&l>.8)o.push({A:b,B:a,l,nx:(b.y-a.y)/l,ny:-(b.x-a.x)/l})}return o.sort((u,v)=>(u.A.y+u.B.y)-(v.A.y+v.B.y))};

/* a wall with its windows; o.st: pier | grid | band | blank | arch */
function facade(P,f,z0,z1,pal,o,r){const L=f.l,H=z1-z0,s=shade(f.nx,f.ny),col=ramp(pal,s),lit=s>.62;P.wall(f.A,f.B,z0);
 P.rect(0,0,L,H,P.lin(0,H,0,-H*.12,css(mix(col,pal.lit,lit?.35:.06)),css(col),css(mix(col,pal.amb,.62))));
 if(lit&&H>14){P.c.fillStyle='rgba(255,244,214,.13)';P.c.beginPath();P.c.moveTo(0,H);P.c.lineTo(L*.62,H);P.c.lineTo(L*.16,0);P.c.lineTo(0,0);P.c.fill()}
 const st=o.st||'grid',g0=o.base===undefined?(z0<1?9:1.5):o.base,top=H-(o.head===undefined?4:o.head),dk=css(mix(col,pal.glass,lit?.62:.8)),re=mix(col,pal.amb,lit?.42:.5),wl=o.lit===undefined?.3:o.lit;
 const paths=[[],[],[]],D=[];
 const put=(x,y,w,h)=>{const k=r();(k<wl?paths[(k/wl*3)|0]:D).push([x,y,w,h])};
 if(top-g0>4&&L>5){
 if(st==='pier'){const n=Math.max(1,Math.round((L-3)/(o.bay||6.4))),bw=(L-3)/n,ww=bw*.54;P.c.fillStyle=css(re);P.m.fillStyle='#000';for(let i=0;i<n;i++){const x=1.5+bw*(i+.5)-ww/2;P.c.fillRect(x,g0,ww,top-g0);for(let y=g0+1.2;y<top-3.4;y+=5.6)put(x+.35,y,ww-.7,3.7)}
  if(lit){P.c.fillStyle='rgba(255,246,220,.5)';for(let i=0;i<=n;i++)P.c.fillRect(1.5+bw*i-ww*.42,g0,.7,H-g0)}}
 else if(st==='band'){for(let y=g0+1;y<top-4;y+=8.6){P.c.fillStyle=css(re);P.c.fillRect(1.2,y-.6,L-2.4,5.8);const n=Math.max(1,Math.round((L-4)/5.2)),bw=(L-4)/n;for(let i=0;i<n;i++)put(2+bw*i+.4,y,bw-.8,4.6)}}
 else if(st==='grid'){const n=Math.max(1,Math.round((L-3)/(o.bay||6.8))),bw=(L-3)/n;for(let y=g0+1.5;y<top-3.6;y+=o.fh||7.4)for(let i=0;i<n;i++)put(1.5+bw*(i+.5)-1.35,y,2.7,3.9)}
 else if(st==='tall'){const n=Math.max(1,Math.round((L-3)/(o.bay||8))),bw=(L-3)/n;for(let i=0;i<n;i++){put(1.5+bw*(i+.5)-bw*.28,g0,bw*.56,top-g0)}}}
 const fillR=(x,A)=>{x.beginPath();for(const q of A)x.rect(...q);x.fill()};
 P.c.fillStyle=dk;P.m.fillStyle='#000';fillR(P.c,D);fillR(P.m,D);
 paths.forEach((A,i)=>{if(!A.length)return;P.c.fillStyle=css(mix(pal.win,i===1?CREAM:col,i===2?.35:.12));fillR(P.c,A);P.m.fillStyle=`rgb(0,${[150,215,95][i]},0)`;fillR(P.m,A)});
 if(z0<1&&st!=='blank'){ // street front: arcade of lamplit arches
  const n=Math.max(1,Math.round(L/9)),bw=L/n;P.rect(0,0,L,g0,css(mix(col,pal.amb,.38)));const f2=x=>{for(let i=0;i<n;i++){const X=bw*i+bw*.18,W=bw*.64,h=g0*.5;x.moveTo(X,0);x.lineTo(X,h);x.quadraticCurveTo(X,h+W*.42,X+W/2,h+W*.42);x.quadraticCurveTo(X+W,h+W*.42,X+W,h);x.lineTo(X+W,0)}};
  P.path(f2,wl>.25?css(mix(pal.win,[190,90,40],.25)):css(mix(pal.glass,col,.2)),wl>.25?'rgb(0,175,0)':'#000')}
 // cornice, string course, lit arris
 P.rect(0,H-2.2,L,2.2,css(mix(col,pal.lit,lit?.75:.3)));P.rect(0,H-3.1,L,.9,css(mix(col,pal.amb,.55)));
 if(o.gilt){P.rect(0,H-1.6-o.gilt,L,o.gilt,goldAt(s),GM);const n=Math.max(2,Math.round(L/5));if(o.gilt>2.4){P.c.fillStyle=css(mix(col,pal.amb,.4));for(let i=0;i<n;i++){P.c.beginPath();const X=L*(i+.5)/n;P.c.moveTo(X-1.3,H-1.6);P.c.lineTo(X+1.3,H-1.6);P.c.lineTo(X,H-1-o.gilt);P.c.fill()}}}
 if(o.quoin){P.rect(0,0,1.6,H,goldAt(s),GM);P.rect(L-1.6,0,1.6,H,goldAt(s),GM)}
 if(lit)P.rect(L-.7,0,.7,H,'rgba(255,248,226,.55)',null);
 if(o.on)o.on(P,L,H,s,col,f);
 P.end()}
function roof(P,p,z,pal,o={}){const x0=Math.min(...p.map(v=>v.x)),x1=Math.max(...p.map(v=>v.x)),c=pal.roof;P.p3(p.map(v=>[v.x,v.y,z]),P.lin(x0,0,x1,0,css(mix(c,pal.lit,.42)),css(mul(c,.8))),o.m);
 if(!o.flat){const q=inset(p,2.2),big=area(p)>1500&&pal.own;P.p3(q.map(v=>[v.x,v.y,z]),css(mix(mul(c,.62),pal.amb,.3)));P.p3(q.map(v=>[v.x+1.1,v.y+.6,z-1.4]).map(v=>v),P.lin(x0,0,x1,0,css(mul(c,.72)),css(mul(c,.92))));
  if(big){const g=pal.gold,ln=(d,w)=>{const u=inset(p,d);P.line(X=>{u.forEach((v,i)=>X[i?'lineTo':'moveTo'](v.x,v.y*K-z+1));X.closePath()},g?css(GOLD.lit):'rgb(222,58,38)',w,g?GM:'#000')};ln(5.5,1.5);ln(8.2,.6);const u=inset(p,9),k=cen(u),h=[];for(let i=0;i<u.length;i++){const a=u[i],b=u[(i+1)%u.length];for(let t=0;t<4;t++)h.push([lerp(a.x,b.x,t/4),lerp(a.y,b.y,t/4)])}
   for(let i=0;i<h.length;i+=2){const a=h[i],b=h[(i+1)%h.length];P.p3([[k.x,k.y,z-1],[a[0],a[1],z-1],[b[0],b[1],z-1]],g?css(mix(c,[250,214,150],.42)):css(mix(c,[12,6,12],.42)))}}}}
function prism(P,p,z0,z1,pal,o={},r=R){if(P.rec)P.rec.vol.push([p,z0,z1]);for(const f of fronts(p))facade(P,f,z0,z1,pal,o,r);roof(P,p,z1,pal,o.roof)}
/* sloped solid between two rings: mansards, ziggurat crowns, spires */
function loft(P,a,z0,b,z1,pal,o={}){if(P.rec)P.rec.vol.push([a,z0,z0+(z1-z0)*.6]);const n=a.length,F=[];for(let i=0;i<n;i++){const j=(i+1)%n,l=Math.hypot(a[j].x-a[i].x,a[j].y-a[i].y)||1,nx=(a[j].y-a[i].y)/l,ny=-(a[j].x-a[i].x)/l,run=Math.hypot((a[i].x+a[j].x-b[i].x-b[j].x)/2,(a[i].y+a[j].y-b[i].y-b[j].y)/2),nz=run/(run+z1-z0);F.push({i,j,nx,ny,nz,l,k:ny*K+nz*.55})}
 F.sort((u,v)=>u.k-v.k);for(const f of F){const s=shade(f.nx,f.ny,f.nz*.6),q=[[a[f.i],z0],[a[f.j],z0],[b[f.j],z1],[b[f.i],z1]].map(([v,z])=>[v.x,v.y,z]),c=o.gold?ramp(GOLD,s+.08):ramp(pal,s);
  P.p3(q,P.lin(0,(q[0][1]+q[1][1])/2*K-z0,0,(q[2][1]+q[3][1])/2*K-z1,css(mix(c,pal.amb,.28)),css(mix(c,o.gold?GOLD.lit:pal.lit,.18))),o.gold?GM:'#000');
  if(f.k>.05&&o.rib){const m=Math.max(2,Math.round(f.l/o.rib));P.line(x=>{for(let t=1;t<m;t++){const u=t/m;const A=[lerp(q[0][0],q[1][0],u),lerp(q[0][1],q[1][1],u)*K-z0],B=[lerp(q[3][0],q[2][0],u),lerp(q[3][1],q[2][1],u)*K-z1];x.moveTo(...A);x.lineTo(...B)}},css(mix(c,INK,.42),.7),.5)}
  if(f.k>.3&&o.dorm&&f.l>12){const m=Math.max(1,Math.round(f.l/10));for(let t=0;t<m;t++){const u=(t+.5)/m,X=lerp(q[0][0],q[1][0],u),Y=lerp(q[0][1],q[1][1],u)*K-z0-(z1-z0)*.2;P.rect(X-1.9,Y-6.4,3.8,6.4,css(mix(c,pal.lit,.6)));P.rect(X-1.1,Y-5.2,2.2,4.4,css(pal.win),'rgb(0,190,0)')}}}
 P.p3(b.map(v=>[v.x,v.y,z1]),o.gold?css(GOLD.mid):css(mix(pal.roof,pal.lit,.3)),o.gold?GM:'#000')}
const cylG=(P,x,r,a,b,c)=>P.lin(x-r,0,x+r,0,css(mix(a,b,.45)),css(a),css(b),css(c),css(mix(c,b,.25)));
function drum(P,x,y,r,z0,z1,q,o={}){if(P.rec)P.rec.vol.push([circ(x,y,r,8),z0,z1]);const Y=y*K,e=r*K,c=o.gold?GOLD:q;P.path(X=>{X.moveTo(x-r,Y-z1);X.lineTo(x-r,Y-z0);X.ellipse(x,Y-z0,r,e,0,Math.PI,0,true);X.lineTo(x+r,Y-z1)},cylG(P,x,r,c.lit,c.mid,c.dark),o.gold?GM:'#000');
 if(o.win){const n=7;for(let i=0;i<n;i++){const a=.35+i/(n-1)*2.44,X=x-Math.cos(a)*r*.98,yy=Y+Math.sin(a)*e,w=Math.sin(a)*r*.2+.4;P.rect(X-w/2,yy-z1+(z1-z0)*.18,w,(z1-z0)*.6,css(q.win),'rgb(0,190,0)')}}
 P.path(X=>X.ellipse(x,Y-z1,r,e,0,0,7),css(mix(c.mid,c.lit,.55)),o.gold?GM:'#000');if(o.pit)P.path(X=>X.ellipse(x,Y-z1,r*.68,e*.68,0,0,7),css(mix(c.dark,INK,.5)))}
function dome(P,x,y,r,z,h,q,o={}){if(P.rec)P.rec.vol.push([circ(x,y,r*.8,8),z,z+h]);const Y=y*K-z,e=r*K,c=o.gold?GOLD:q,b=h+e*.35;P.path(X=>{X.moveTo(x-r,Y);X.bezierCurveTo(x-r,Y-b*.72,x-r*.5,Y-b,x,Y-b);X.bezierCurveTo(x+r*.5,Y-b,x+r,Y-b*.72,x+r,Y);X.ellipse(x,Y,r,e,0,0,Math.PI)},cylG(P,x,r,c.lit,c.mid,c.dark),o.gold?GM:'#000');
 P.line(X=>{for(let i=1;i<8;i++){const a=i/8*Math.PI,px=x-Math.cos(a)*r,py=Y+Math.sin(a)*e;X.moveTo(px,py);X.quadraticCurveTo(lerp(px,x,.12),lerp(py,Y-b,.72),x,Y-b)}},css(mix(c.dark,INK,.2),.55),.5);
 if(o.lamp!==0){const t=Y-b;P.rect(x-r*.13,t-r*.3,r*.26,r*.34,css(CREAM),'rgb(0,230,0)');P.poly([[x-r*.19,t-r*.28],[x+r*.19,t-r*.28],[x,t-r*.85]],css(GOLD.lit),GM)}}
function needle(P,x,y,z,r,h,g=1){const Y=y*K-z;P.poly([[x-r,Y],[x,Y+r*.35],[x,Y-h]],css(g?GOLD.lit:[226,74,44]),g?GM:'#000');P.poly([[x+r,Y],[x,Y+r*.35],[x,Y-h]],css(g?GOLD.dark:[70,16,26]),g?GM:'#000')}
/* round-topped vault along the long axis: glasshouses, stage houses, sheds */
function vault(P,q,z,h,pal,o={}){if(P.rec)P.rec.vol.push([q,z,z+h*.75]);const n=10,ax=q.ux,ay=q.uy,px=-ay,py=ax,e=(t,s)=>{const a=t*Math.PI,o2=-Math.cos(a)*q.b;return[q.x+ax*q.a*s+px*o2,q.y+ay*q.a*s+py*o2,z+Math.sin(a)*h]};
 const S=[];for(let i=0;i<n;i++){const a=(i+.5)/n*Math.PI,o2=-Math.cos(a),nz=Math.sin(a);S.push({i,nx:px*o2*(1-nz*.4),ny:py*o2*(1-nz*.4),nz})}
 if(py<0)S.reverse();for(const s of S){const c=o.gold?ramp(GOLD,shade(s.nx,s.ny,s.nz*.6)):ramp(pal,shade(s.nx,s.ny,s.nz*.7));const A=e(s.i/n,-1),B=e(s.i/n,1),C=e((s.i+1)/n,1),D=e((s.i+1)/n,-1);if(o.glass){P.p3([A,B,C,D],css(mix(c,pal.win,pal.own===1?.46:pal.own?.22:.1)),`rgb(0,${pal.own?70+(s.i*37%60):0},0)`)}else P.p3([A,B,C,D],css(c),o.gold?GM:'#000')}
 const m=o.rib||9,k=Math.max(2,Math.round(q.a*2/m));P.line(X=>{for(let j=0;j<=k;j++)for(let i=0;i<=n;i++){const v=e(i/n,j/k*2-1);X[i?'lineTo':'moveTo'](v[0],v[1]*K-v[2])}},o.gold||o.glass?css(pal.trim,.95):css(mix(pal.roof,INK,.5),.55),o.glass?.9:.6,o.glass&&pal.gold?GM:o.glass?'#000':undefined);
 const sd=ay>0?1:-1,end=[];for(let i=0;i<=n;i++)end.push(e(i/n,sd));const s=shade(ax*sd,ay*sd),c=ramp(pal,s);P.p3(end,o.glass?css(mix(c,pal.win,.6)):css(mix(c,pal.amb,.2)),o.glass?'rgb(0,190,0)':'#000');
 const E=end.map(v=>[v[0],v[1]*K-v[2]]);P.line(X=>{E.forEach((v,i)=>X[i?'lineTo':'moveTo'](...v));if(o.glass||o.fan){const c0=[(E[0][0]+E[n][0])/2,(E[0][1]+E[n][1])/2];for(let i=1;i<n;i++){X.moveTo(...c0);X.lineTo(...E[i])}}},css(pal.trim),1,pal.gold?GM:undefined)}
function saw(P,q,z,h,pal,r,glow){const n=Math.max(3,Math.round(q.a*2/17)),ax=q.ux,ay=q.uy,px=-ay*q.b,py=ax*q.b;if(P.rec)P.rec.vol.push([q,z,z+h*.6]);const sgn=ay>=0?1:-1; // steep glass faces the viewer when it can
 const pt=(t,s,H)=>[q.x+ax*q.a*t+px*s,q.y+ay*q.a*t+py*s,z+H];const ord=[...Array(n).keys()];if(ay<0)ord.reverse();
 for(const i of ord){const t0=i/n*2-1,t1=(i+1)/n*2-1,lo=sgn>0?t0:t1,hi=sgn>0?t1:t0;const s1=shade(-ax*sgn*.4,-ay*sgn*.4,.8);
  P.p3([pt(lo,-1,0),pt(lo,1,0),pt(hi,1,h),pt(hi,-1,h)],css(ramp(pal,s1)));const sd=py>0?1:-1;P.p3([pt(lo,sd,0),pt(hi,sd,0),pt(hi,sd,h)],css(ramp(pal,shade(px/q.b*sd,py/q.b*sd))));
  const g=[pt(hi,-1,0),pt(hi,1,0),pt(hi,1,h),pt(hi,-1,h)];P.p3(g,css(glow?[255,150,60]:mix(pal.win,pal.glass,.35)),glow?'rgb(0,235,0)':'rgb(0,120,0)');P.line(X=>{for(let k=1;k<6;k++){const u=k/6*2-1,A=pt(hi,u,0),B=pt(hi,u,h);X.moveTo(A[0],A[1]*K-A[2]);X.lineTo(B[0],B[1]*K-B[2])}const A=pt(hi,-1,h),B=pt(hi,1,h);X.moveTo(A[0],A[1]*K-A[2]);X.lineTo(B[0],B[1]*K-B[2])},css(pal.dark),.7)}}
function chimney(P,b,x,y,z,h,r,pal){drum(P,x,y,r*1.5,z,z+5,pal);const Y=y*K;if(P.rec){P.rec.vol.push([circ(x,y,r,6),z,z+h]);P.rec.fx.push({k:'smoke',x,y,z:z+h,r})}P.path(X=>{X.moveTo(x-r*.72,Y-z-h);X.lineTo(x-r,Y-z-3);X.ellipse(x,Y-z-3,r,r*K,0,Math.PI,0,true);X.lineTo(x+r*.72,Y-z-h)},cylG(P,x,r,pal.lit,pal.mid,pal.dark));
 for(const t of [.72,.8])P.rect(x-r*.82,Y-z-h*t,r*1.64,2,pal.gold?css(GOLD.mid):css(pal.trim),pal.gold?GM:'#000');drum(P,x,y,r*.95,z+h,z+h+2.6,pal,{pit:1})}
function waterTower(P,x,y,z,r,h,pal){const Y=y*K-z;if(P.rec)P.rec.vol.push([circ(x,y,r,6),z+h*.4,z+h]);P.line(X=>{for(const [i,j] of [[-1,0],[1,0],[-.4,.8],[.4,.8]]){X.moveTo(x+r*.9*i,Y+r*K*.9*j);X.lineTo(x+r*.7*i,Y-h*.45+r*K*.6*j)}X.moveTo(x-r*.8,Y-h*.1);X.lineTo(x+r*.7,Y-h*.4)},css(INK),1);drum(P,x,y,r,z+h*.42,z+h*.86,pal);P.poly([[x-r*1.1,Y-h*.86],[x,Y-h*.86+r*K],[x,Y-h*1.22]],css(mix(pal.lit,pal.mid,.3)));P.poly([[x+r*1.1,Y-h*.86],[x,Y-h*.86+r*K],[x,Y-h*1.22]],css(pal.dark))}
function banner(P,L,H,own,s,w=9){const x=L/2-w/2,h=Math.min(H*.62,w*3.4),y=H-6-h;if(own===1){P.rect(x,y,w,h,css(mix([24,66,74],[10,34,44],1-s)));P.rect(x,y,w,1.4,goldAt(s),GM);P.path(X=>{X.arc(x+w/2,y+h*.42,w*.24,0,7);for(let i=0;i<9;i++){const a=i/8*Math.PI;X.moveTo(x+w/2+Math.cos(a-.09)*w*.3,y+h*.42+Math.sin(a-.09)*w*.3);X.lineTo(x+w/2+Math.cos(a)*w*.62,y+h*.42+Math.sin(a)*h*.4);X.lineTo(x+w/2+Math.cos(a+.09)*w*.3,y+h*.42+Math.sin(a+.09)*w*.3)}},goldAt(s+.3),GM)}
 else{P.rect(x,y,w,h,'rgb(12,8,14)');P.poly([[x+w*.12,y+h*.86],[x+w*.38,y+h*.86],[x+w*.55,y+h*.2],[x+w/2,y+h*.08]],'rgb(240,74,44)');P.poly([[x+w*.88,y+h*.86],[x+w*.68,y+h*.86],[x+w*.5,y+h*.32],[x+w/2,y+h*.08]],'rgb(168,30,30)')}}
const flagFx=(P,b,x,y,z)=>{if(P.rec&&b.owner){P.rec.fx.push({k:'flag',x,y,z})}P.line(X=>{X.moveTo(x,y*K-z);X.lineTo(x,y*K-z-15)},b.owner===2?'rgb(18,8,14)':css(GOLD.lit),.9,b.owner===1?GM:undefined)};
const tip=(P,x,y,z)=>{if(P.rec)P.rec.top={x,y,z}};
function crane(P,x,y,h,pal,dir=1){const Y=y*K,c=css(pal.trim),d=css(mix(pal.dark,INK,.4));P.line(X=>{X.moveTo(x-9,Y+3);X.lineTo(x-4,Y-h);X.moveTo(x+9,Y+3);X.lineTo(x+4,Y-h);X.moveTo(x-7,Y-h*.3);X.lineTo(x+7,Y-h*.3);X.moveTo(x-7,Y-h*.3);X.lineTo(x+5,Y-h*.7);X.moveTo(x+7,Y-h*.3);X.lineTo(x-5,Y-h*.7)},d,1.8);P.line(X=>{X.moveTo(x-14*dir,Y-h+1);X.lineTo(x+4*dir,Y-h-4);X.lineTo(x+38*dir,Y-h-26);X.moveTo(x+4*dir,Y-h-14);X.lineTo(x+38*dir,Y-h-26);X.moveTo(x+4*dir,Y-h-4);X.lineTo(x+4*dir,Y-h-16);X.lineTo(x-13*dir,Y-h);for(let i=0;i<5;i++){const t=i/5,u=t+.1;X.moveTo(x+(4+34*t)*dir,Y-h-4-22*t);X.lineTo(x+(4+34*u)*dir,Y-h-14-12*u)}},c,1.5,pal.gold?GM:undefined);P.line(X=>{X.moveTo(x+37*dir,Y-h-25);X.lineTo(x+37*dir,Y-h*.45)},d,.7);P.rect(x+33*dir-(dir<0?8:0),Y-h*.45,8,6,css(pal.lit));P.rect(x-8,Y-h-4,12,8,css(pal.mid));P.rect(x-6,Y-h-2,4,4,css(pal.win),'rgb(0,220,0)')}
function tree(P,x,y,h,c=[44,92,78]){const Y=y*K,w=h*.3;P.path(X=>X.ellipse(x+w*1.2,Y+1,w*1.7,w*.55,0,0,7),'rgba(6,20,28,.42)');P.path(X=>{X.moveTo(x,Y-h);X.bezierCurveTo(x+w*1.3,Y-h*.5,x+w*1.1,Y,x,Y);X.bezierCurveTo(x-w*1.1,Y,x-w*1.3,Y-h*.5,x,Y-h)},css(mix(c,INK,.45)));P.path(X=>{X.moveTo(x,Y-h);X.bezierCurveTo(x-w*1.3,Y-h*.5,x-w*1.1,Y,x-w*.1,Y);X.bezierCurveTo(x-w*.5,Y-h*.3,x-w*.2,Y-h*.6,x,Y-h)},css(mix(c,[214,206,130],.38)))}
