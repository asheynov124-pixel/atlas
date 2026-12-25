'use strict';
/* ============================================================================
   PORT GUILDER - an intaglio city.   Tone is made only from swelling line.
   1. maths + deterministic random
   2. Engraver: hatch / ribbon / solid / quad / lathe  (all output is line)
   3. City plan: authored street graph -> faces -> blocks -> plots
   4. Building recipes: data {type, level, poly, owner} -> solids
   5. Ground plate, tile cache, live layer, HUD
   ========================================================================== */
const TAU=Math.PI*2, clamp=(v,a,b)=>v<a?a:v>b?b:v, lerp=(a,b,t)=>a+(b-a)*t;
function RNG(a){return ()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
/* plan-oblique projection: plan x,y + height z -> plate x,y */
const KY=.74, KZ=.80;

const INK={
  paper:'#efe7cf', paperLit:'#f7f1de', paperLow:'#e4dbc0',
  you :{ink:'#083f2f',deep:'#052a20',fill:'#e3ecd6',side:'#c6dac4',roof:'#9cc0a6',ground:'#d3e0c6'},
  pike:{ink:'#7d1220',deep:'#560a15',fill:'#f4dfcf',side:'#e6bfb0',roof:'#d2948a',ground:'#ecd0c0'},
  open:{ink:'#2a2925',deep:'#1c1b18',fill:'#f1ead6',side:'#ded5bd',roof:'#cfc5ab',ground:'#e4dbc3'},
  city:{ink:'#6b655a',deep:'#544f46',fill:'#f0e9d5',side:'#e6dec8',roof:'#dcd3bb',ground:'#e9e1cb'},
  gold:'#b97f16', goldLit:'#f2c14b', goldPale:'#ffe9a8', water:'#cfdcd3', waterInk:'#2d5a5c', street:'#f4eedb'
};

/* ---------- Engraver ------------------------------------------------------- */
class Engraver{
  /* s = device px per plan unit, d = device px per css px */
  constructor(c,s,d){this.c=c;this.s=s;this.d=d;
    const z=s/d;                                   // css px per unit
    this.sp=Math.max(2.7,2.15*d*Math.pow(clamp(z,.4,4)/.7,.30));  // line pitch in device px
    this.lw=Math.max(.75,.72*d*Math.pow(clamp(z,.4,4)/.7,.35));
    this.P=INK.city; this.k=1;}
  X(x){return x*this.s} Y(y,z){return (y*KY-z*KZ)*this.s}
  pt(p,z){return [p[0]*this.s,(p[1]*KY-z*KZ)*this.s]}
  path(Q){const c=this.c;c.beginPath();c.moveTo(Q[0][0],Q[0][1]);for(let i=1;i<Q.length;i++)c.lineTo(Q[i][0],Q[i][1]);c.closePath()}
  /* parallel swelling lines across a polygon. (dx,dy) line direction; width runs t0->t1
     along each line and adds tc across. Appends to the current path. */
  hatch(Q,dx,dy,sp,t0,t1,tc=0){
    const c=this.c,l=Math.hypot(dx,dy)||1;dx/=l;dy/=l;
    const n=Q.length,A=[],B=[];let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;
    for(const q of Q){const a=q[0]*dx+q[1]*dy,b=-q[0]*dy+q[1]*dx;A.push(a);B.push(b);if(a<a0)a0=a;if(a>a1)a1=a;if(b<b0)b0=b;if(b>b1)b1=b}
    const ar=a1-a0||1,br=b1-b0||1;const S=[];
    for(let b=Math.ceil(b0/sp)*sp;b<b1;b+=sp){
      S.length=0;
      for(let i=0;i<n;i++){const j=(i+1)%n,p=B[i],q=B[j];if((p<=b)!==(q<=b))S.push(A[i]+(A[j]-A[i])*(b-p)/(q-p))}
      S.sort((x,y)=>x-y);const add=tc*(b-b0)/br;
      for(let i=0;i+1<S.length;i+=2){
        let x0=S[i],x1=S[i+1],w0=t0+(t1-t0)*(x0-a0)/ar+add,w1=t0+(t1-t0)*(x1-a0)/ar+add;const m=.045;
        if(w0<m&&w1<m)continue;
        if(w0<m){x0+=(x1-x0)*(m-w0)/(w1-w0);w0=.01}else if(w1<m){x1=x0+(x1-x0)*(w0-m)/(w0-w1);w1=.01}
        w0=Math.min(w0,.86)*sp*.5;w1=Math.min(w1,.86)*sp*.5;
        const ax=x0*dx-b*dy,ay=x0*dy+b*dx,bx=x1*dx-b*dy,by=x1*dy+b*dx;
        c.moveTo(ax-dy*w0,ay+dx*w0);c.lineTo(bx-dy*w1,by+dx*w1);c.lineTo(bx+dy*w1,by-dx*w1);c.lineTo(ax+dy*w0,ay-dx*w0);c.closePath();
      }}}
  /* a face: paper, form lines, optional cross lines in the darks, contour */
  face(Q,o){const c=this.c,P=this.P;this.path(Q);c.fillStyle=o.fill||P.fill;c.fill();
    const t=(o.t??.2)*this.k,sw=o.swell??.16;
    if(t+sw>.05){c.beginPath();this.hatch(Q,o.dx??1,o.dy??0,(o.sp||1)*this.sp,t-sw,t+sw,o.tc||0);
      if(t>.40){this.hatch(Q,(o.dx??1)*.5-(o.dy??0)*.87,(o.dx??1)*.87+(o.dy??0)*.5,this.sp*1.1,(t-.40)*.9,(t-.40)*1.5+.05)}
      c.fillStyle=o.ink||P.ink;c.fill()}
    if(o.line!==0){this.path(Q);c.strokeStyle=o.ink||P.ink;c.lineWidth=this.lw*(o.line||1);c.lineJoin='round';c.stroke()}}
  static tone(nx,ny,nz){const l=Math.hypot(nx,ny,nz)||1;return clamp(.40+(nx*.52-ny*.10-nz*.34)/l,.0,.8)}
  /* general 3D quad / polygon, back-face culled, outward winding = positive on plate */
  quad(V,o={}){const Q=V.map(v=>[v[0]*this.s,(v[1]*KY-v[2]*KZ)*this.s]);let ar=0;
    for(let i=0,n=Q.length;i<n;i++){const j=(i+1)%n;ar+=Q[i][0]*Q[j][1]-Q[j][0]*Q[i][1]}
    if(ar<=.4)return null;
    const a=V[0],b=V[1],d=V[V.length-1],ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=d[0]-a[0],vy=d[1]-a[1],vz=d[2]-a[2];
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx; // sign fixed so that nz>=0 or facing viewer
    const f=ny*KZ+nz*KY; if(f<0){nx=-nx;ny=-ny;nz=-nz}
    const t=(o.add||0)+Engraver.tone(nx,ny,nz)*(o.mul??1);
    let dx=Q[1][0]-Q[0][0],dy=Q[1][1]-Q[0][1]; if(o.up){const e=Q.length-1;dx=Q[e][0]-Q[0][0];dy=Q[e][1]-Q[0][1]}
    if(!o.up&&dx<0){dx=-dx;dy=-dy}
    this.face(Q,{...o,t,dx,dy,fill:o.fill||(t>.42?this.P.side:this.P.fill)});return Q}
  /* frustum between poly A at za and poly B at zb (same count, clockwise on plate) + lid */
  solid(A,za,B,zb,o={}){if(area(A)<0){const same=A===B;A=A.slice().reverse();B=same?A:B.slice().reverse()}const n=A.length;
    for(let i=0;i<n;i++){const j=(i+1)%n;
      const dx=A[j][0]-A[i][0],dy=A[j][1]-A[i][1],L=Math.hypot(dx,dy);if(L<.01)continue;
      const Q=this.quad([[A[i][0],A[i][1],za],[A[j][0],A[j][1],za],[B[j][0],B[j][1],zb],[B[i][0],B[i][1],zb]],o.side||{});
      if(Q&&o.win)this.windows(A[j],A[i],za,zb,L,o.win)}
    if(o.lid!==0){const Q=B.map(p=>this.pt(p,zb));this.face(Q,{t:.06,swell:.06,dx:1,dy:.45,fill:this.P.fill,...(o.lid||{})});
      if(o.parapet&&this.s*3>this.d*1.2){const K=scaleP(B,1-Math.min(.12,5/Math.sqrt(area(B)))).map(p=>this.pt(p,zb));this.path(K);this.c.lineWidth=this.lw*.7;this.c.strokeStyle=this.P.ink;this.c.stroke()}}}
  box(A,z0,z1,o){A=cw(A);this.solid(A,z0,A,z1,o)}
  /* window grid on the wall a->b (left to right as seen) */
  windows(a,b,z0,z1,L,w){const c=this.c,s=this.s,P=this.P;
    const bw=w.bw||9,fh=w.fh||12,top=w.top||2,base=w.base||0;let nb=Math.max(1,Math.round((L-3)/bw)),H=z1-z0-top-base;if(H<4)return;
    let nf=Math.max(1,Math.round(H/fh));const px=L/nb*s/this.d*.5;
    const ex=(b[0]-a[0])/L,ey=(b[1]-a[1])/L,mg=1.5,bay=(L-2*mg)/nb,fl=H/nf,ww=bay*(w.w||.46),wh=fl*(w.h||.6);
    const V=(u,z)=>{return [(a[0]+ex*u)*s,((a[1]+ey*u)*KY-z*KZ)*s]};
    const quad=(u0,u1,z,zt)=>{let p=V(u0,z),q=V(u1,z),r=V(u1,zt),t=V(u0,zt);c.moveTo(p[0],p[1]);c.lineTo(q[0],q[1]);
      if(w.style==='arch'){const m=V((u0+u1)/2,zt+(u1-u0)*.62);c.lineTo(r[0],r[1]);c.quadraticCurveTo(m[0],m[1],t[0],t[1])}else{c.lineTo(r[0],r[1]);c.lineTo(t[0],t[1])}c.closePath()};
    const lit=[],dark=[];
    if(px<.9&&w.style!=='glass'){ // far: strips
      for(let f=0;f<nf;f++){const z=z0+base+f*fl+fl*.2;(w.lit&&w.rng()<w.lit?lit:dark).push([mg+1,L-mg-1,z,z+fl*.42])}
    }else for(let f=0;f<nf;f++)for(let i=0;i<nb;i++){const u=mg+bay*(i+.5),z=z0+base+f*fl+(fl-wh)*.45;
      ((w.lit&&w.rng()<w.lit)?lit:dark).push([u-ww/2,u+ww/2,z,z+wh])}
    c.beginPath();for(const q of dark)quad(...q);c.fillStyle=w.dark||P.deep;c.globalAlpha=w.style==='glass'?.35:.92;c.fill();c.globalAlpha=1;
    if(lit.length){c.beginPath();for(const q of lit)quad(...q);c.fillStyle=INK.goldLit;c.fill();c.strokeStyle='#7a4c08';c.lineWidth=this.lw*.7;c.stroke()}
    if(px>1.5&&w.style!=='glass'){ // glazing bar + sill, only when it can be read
      c.beginPath();for(const q of dark.concat(lit)){const m=(q[0]+q[1])/2,p=V(m,q[2]),r=V(m,q[3]);c.moveTo(p[0],p[1]);c.lineTo(r[0],r[1])}
      c.strokeStyle=P.fill;c.lineWidth=this.lw*.55;c.stroke();
      c.beginPath();for(const q of dark.concat(lit)){const p=V(q[0]-.8,q[2]-.7),r=V(q[1]+.8,q[2]-.7);c.moveTo(p[0],p[1]);c.lineTo(r[0],r[1])}
      c.strokeStyle=P.ink;c.lineWidth=this.lw*.7;c.stroke()}
    // string courses
    c.beginPath();for(let f=1;f<nf;f+=(px<1?2:1)){const p=V(0,z0+base+f*fl),r=V(L,z0+base+f*fl);c.moveTo(p[0],p[1]);c.lineTo(r[0],r[1])}
    c.strokeStyle=P.ink;c.lineWidth=this.lw*.5;c.stroke();
    // cornice
    const p=V(-.8,z1-1.6),q=V(L+.8,z1-1.6),r=V(L+.8,z1+.4),t=V(-.8,z1+.4);c.beginPath();c.moveTo(p[0],p[1]);c.lineTo(q[0],q[1]);c.lineTo(r[0],r[1]);c.lineTo(t[0],t[1]);c.closePath();c.fillStyle=P.fill;c.fill();c.lineWidth=this.lw*.8;c.stroke()}
  /* surface of revolution: stacked discs; every ring is a swelling line, dark to the east */
  lathe(x,y,prof,o={}){const c=this.c,s=this.s,P=this.P,cx=x*s,by=y*KY*s;const R=[];
    for(let i=0;i+1<prof.length;i++){const [r0,z0]=prof[i],[r1,z1]=prof[i+1];const dl=Math.max(Math.abs(z1-z0)*KZ*s,Math.abs(r1-r0)*KY*s*.9);const n=Math.max(1,Math.round(dl/(this.sp*(o.sp||1))));
      for(let k=0;k<n;k++){const t=k/n;R.push([lerp(r0,r1,t),lerp(z0,z1,t),Math.abs(z1-z0)<.01?1:clamp((r0-r1)/Math.max(.1,z1-z0),0,3)])}}
    const e=prof[prof.length-1];R.push([e[0],e[1],2]);
    const ol=this.lw*(o.line??1);c.fillStyle=o.ink||P.ink;
    c.beginPath();for(const [r,z] of R){const X=r*s+ol;if(X<.3)continue;c.moveTo(cx+X,by-z*KZ*s);c.ellipse(cx,by-z*KZ*s,X,r*KY*s+ol,0,0,TAU)}c.fill();
    const N=clamp(Math.round(e[0]<0?8:prof[0][0]*s*.9),8,26),kk=this.k*(o.k||1);
    for(let i=0;i<R.length;i++){const [r,z,sl]=R[i],rx=r*s,ry=r*KY*s,cy=by-z*KZ*s;if(rx<.4)continue;
      c.beginPath();c.ellipse(cx,cy,rx,ry,0,0,TAU);c.fillStyle=o.fill||P.fill;c.fill();
      if(i===R.length-1&&o.cap===0)continue;
      c.beginPath();const top=sl>.0?clamp(1-sl*.35,.35,1):1;let first=true;const U=[],D=[];
      for(let k=0;k<=N;k++){const a=-.35+(Math.PI+.7)*k/N,ca=Math.cos(a),sa=Math.sin(a);
        const w=clamp(.10+.50*(ca*.9+.18)*top+.18*(o.dark||0)+.9*Math.max(0,-ca-.8),.02,.85)*kk*this.sp*(o.sp||1)*.5;
        const X=cx+ca*rx,Yy=cy+sa*ry;U.push([X,Yy-w]);D.push([X,Yy+w])}
      c.moveTo(U[0][0],U[0][1]);for(let k=1;k<=N;k++)c.lineTo(U[k][0],U[k][1]);for(let k=N;k>=0;k--)c.lineTo(D[k][0],D[k][1]);c.closePath();c.fillStyle=o.ink||P.ink;c.fill()}
    if(o.ribs&&prof[0][0]*s>this.d*5){c.beginPath();for(let k=0;k<o.ribs;k++){const a=.12+(Math.PI-.24)*k/(o.ribs-1),ca=Math.cos(a),sa=Math.sin(a);for(let i=0;i<R.length;i++){const X=cx+ca*R[i][0]*s,Yy=by-R[i][1]*KZ*s+sa*R[i][0]*KY*s;i?c.lineTo(X,Yy):c.moveTo(X,Yy)}}
      c.strokeStyle=o.ribInk||o.ink||P.ink;c.lineWidth=this.lw*(o.ribW||.9);c.stroke()}}
  line(V,w=1,ink){const c=this.c;c.beginPath();V.forEach((v,i)=>{const X=v[0]*this.s,Y=(v[1]*KY-v[2]*KZ)*this.s;i?c.lineTo(X,Y):c.moveTo(X,Y)});c.strokeStyle=ink||this.P.ink;c.lineWidth=this.lw*w;c.stroke()}
}
/* ---------- polygon helpers ---------- */
const area=P=>{let a=0;for(let i=0,n=P.length;i<n;i++){const p=P[i],q=P[(i+1)%n];a+=p[0]*q[1]-q[0]*p[1]}return a/2};
const cw=P=>area(P)>=0?P:P.slice().reverse();
const cen=P=>{let a=0,x=0,y=0;for(let i=0,n=P.length;i<n;i++){const p=P[i],q=P[(i+1)%n],k=p[0]*q[1]-q[0]*p[1];a+=k;x+=(p[0]+q[0])*k;y+=(p[1]+q[1])*k}return [x/(3*a),y/(3*a)]};
const scaleP=(P,k,c)=>{c=c||cen(P);return P.map(p=>[c[0]+(p[0]-c[0])*k,c[1]+(p[1]-c[1])*k])};
const inside=(P,x,y)=>{let r=false;for(let i=0,j=P.length-1;i<P.length;j=i++){const a=P[i],b=P[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])r=!r}return r};
const clipHalf=(P,nx,ny,d)=>{const R=[];for(let i=0;i<P.length;i++){const p=P[i],q=P[(i+1)%P.length],a=p[0]*nx+p[1]*ny-d,b=q[0]*nx+q[1]*ny-d;if(a<=0)R.push(p);if((a<0)!==(b<0)&&a!==b){const t=a/(a-b);R.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t])}}return R};
/* inset with one distance per edge */
function insetE(P,h){const n=P.length,R=[];for(let i=0;i<n;i++){const a=P[(i-1+n)%n],p=P[i],b=P[(i+1)%n];let ux=p[0]-a[0],uy=p[1]-a[1],vx=b[0]-p[0],vy=b[1]-p[1];const ul=Math.hypot(ux,uy),vl=Math.hypot(vx,vy);ux/=ul;uy/=ul;vx/=vl;vy/=vl;
    const h0=h[(i-1+n)%n],h1=h[i];const cr=ux*vy-uy*vx;const n0=[-uy,ux],n1=[-vy,vx];
    if(Math.abs(cr)<.12){const m=(h0+h1)/2;R.push([p[0]+(n0[0]+n1[0])/2*m,p[1]+(n0[1]+n1[1])/2*m]);continue}
    const p0=[p[0]+n0[0]*h0,p[1]+n0[1]*h0],p1=[p[0]+n1[0]*h1,p[1]+n1[1]*h1];const t=((p1[0]-p0[0])*vy-(p1[1]-p0[1])*vx)/cr;R.push([p0[0]+ux*t,p0[1]+uy*t])}return R}
const hull=P=>{P=P.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const f=Q=>{const r=[];for(const p of Q){while(r.length>1){const a=r[r.length-2],b=r[r.length-1];if((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])<=0)r.pop();else break}r.push(p)}r.pop();return r};return f(P).concat(f(P.reverse()))};
/* guilloche: interleaved epitrochoid lines */
function rosette(c,x,y,R,o={}){const n=o.n||12,m=o.m||8,ry=o.ry||1,ri=o.ri??.55,am=o.am??.38;c.beginPath();
  for(let k=0;k<m;k++){const ph=k/m*TAU;const S=o.S||Math.max(90,n*14);for(let i=0;i<=S;i++){const a=i/S*TAU,r=R*(ri+am*(.5+.5*Math.sin(n*a+ph))*(.82+.18*Math.sin((o.n2||3)*a-ph)));const X=x+Math.cos(a)*r,Y=y+Math.sin(a)*r*ry;i?c.lineTo(X,Y):c.moveTo(X,Y)}}
  c.strokeStyle=o.ink||'#0c4434';c.lineWidth=o.w||.6;c.globalAlpha=o.a??1;c.stroke();c.globalAlpha=1}
