'use strict';
/* ───────────── maths, polygons (plan space is x,z; everything convex) ───────────── */
const TAU=Math.PI*2,clamp=(v,a,b)=>v<a?a:v>b?b:v,mix=(a,b,t)=>a+(b-a)*t,sstep=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const area=P=>{let a=0;for(let i=0,n=P.length;i<n;i++){const p=P[i],q=P[(i+1)%n];a+=p[0]*q[1]-q[0]*p[1]}return a/2};
const cen=P=>{let x=0,z=0,a=0;for(let i=0,n=P.length;i<n;i++){const p=P[i],q=P[(i+1)%n],c=p[0]*q[1]-q[0]*p[1];a+=c;x+=(p[0]+q[0])*c;z+=(p[1]+q[1])*c}return a?[x/(3*a),z/(3*a)]:P[0]};
function clip(P,nx,nz,c){const o=[];for(let i=0,n=P.length;i<n;i++){const p=P[i],q=P[(i+1)%n],a=nx*p[0]+nz*p[1]-c,b=nx*q[0]+nz*q[1]-c;if(a>=0)o.push(p);if((a>=0)!==(b>=0)){const t=a/(a-b);o.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t])}}return o}
function tidy(P,m=1.2){let o=P.filter((p,i)=>{const q=P[(i+1)%P.length];return Math.hypot(p[0]-q[0],p[1]-q[1])>m});
  o=o.filter((p,i)=>{const a=o[(i+o.length-1)%o.length],b=o[(i+1)%o.length];const u=[p[0]-a[0],p[1]-a[1]],v=[b[0]-p[0],b[1]-p[1]];return Math.abs(u[0]*v[1]-u[1]*v[0])>.03*Math.hypot(...u)*Math.hypot(...v)});return o.length>2?o:P}
const outN=(p,q)=>{const dx=q[0]-p[0],dz=q[1]-p[1],l=Math.hypot(dx,dz)||1;return[dz/l,-dx/l,l]};
function inrad(P){const c=cen(P);let r=1e9;for(let i=0;i<P.length;i++){const p=P[i],q=P[(i+1)%P.length],n=outN(p,q);r=Math.min(r,n[0]*(p[0]-c[0])+n[1]*(p[1]-c[1]))}return r}
/* mitred inset, keeps vertex count so tiers can be lofted */
function inset(P,d){if(d>0)d=Math.min(d,inrad(P)*.93);const n=P.length;return P.map((p,i)=>{const a=outN(P[(i+n-1)%n],p),b=outN(p,P[(i+1)%n]);let k=1+a[0]*b[0]+a[1]*b[1];k=Math.max(k,.35);return[p[0]-(a[0]+b[0])/k*d,p[1]-(a[1]+b[1])/k*d]})}
const inside=(P,x,z)=>{for(let i=0;i<P.length;i++){const p=P[i],n=outN(p,P[(i+1)%P.length]);if(n[0]*(x-p[0])+n[1]*(z-p[1])>0)return false}return true};
/* biggest rectangle about the centroid, aligned to the longest frontage */
function frame(P){let b=0,k=0;P.forEach((p,i)=>{const e=outN(p,P[(i+1)%P.length]),l=e[2]*(1+.75*(e[0]*-.389+e[1]*.921));if(l>b){b=l;k=i}});
  const p=P[k],q=P[(k+1)%P.length],n=outN(p,q),ax=[(q[0]-p[0])/n[2],(q[1]-p[1])/n[2]],az=[n[0],n[1]],c=cen(P);
  let W=0,D=0;P.forEach(p=>{W=Math.max(W,Math.abs((p[0]-c[0])*ax[0]+(p[1]-c[1])*ax[1]));D=Math.max(D,Math.abs((p[0]-c[0])*az[0]+(p[1]-c[1])*az[1]))});
  let best=[4,4],ba=0;for(let i=1;i>.25;i-=.05)for(let j=1;j>.25;j-=.05){const w=W*i,d=D*j;if(w*d>ba&&[[1,1],[1,-1],[-1,1],[-1,-1]].every(s=>inside(P,c[0]+ax[0]*w*s[0]+az[0]*d*s[1],c[1]+ax[1]*w*s[0]+az[1]*d*s[1]))){ba=w*d;best=[w,d]}}
  const F={c,ax,az,hw:best[0],hd:best[1]};F.at=(u,v)=>[c[0]+ax[0]*u+az[0]*v,c[1]+ax[1]*u+az[1]*v];
  F.rect=(u0,u1,v0,v1)=>{const R=[F.at(u0,v0),F.at(u1,v0),F.at(u1,v1),F.at(u0,v1)];return area(R)<0?R.reverse():R};return F}

/* ───────────── city warp: a straight plan bent into river country ───────────── */
const SW=95,SK=.0052,SP=.5;
const riverZ=x=>SW*Math.sin(x*SK+SP);
const warp=(x,z)=>[x+24*Math.sin(z*.0075+.6),z+riverZ(x)+13*Math.sin(x*.017+z*.006)];
const warpP=P=>P.map(p=>warp(p[0],p[1]));

/* ───────────── materials ───────────── */
const M={PLAIN:0,ROOF:1,RES:2,OFF:3,IND:4,SHOP:5,GLASS:6,EM:7,CLOCK:8,WALK:9,STEEL:10,HOT:11,GRASS:12,TREE:13,COPPER:14,PAINT:15,WATER:16,COL:17,SIGN:18,ROAD:19,TILE:20,BULB:21};
const CELL={2:[3.1,3.5],3:[2.7,3.7],4:[5.2,6],5:[4.6,6],17:[3.4,99],6:[2.2,2.4]};
const YOU=1,RIVAL=2,CITY=0;

class Mesh{
  constructor(){this.cz=1<<16;this.b=new ArrayBuffer(this.cz*32);this.f=new Float32Array(this.b);this.u=new Uint8Array(this.b);this.i8=new Int8Array(this.b);this.n=0;this.ix=[];this.own=0;this.lit=0;this.seed=0;this.t=[.2,.2,.2]}
  v(x,y,z,nx,ny,nz,u,w,m,g=0){if(this.n>=this.cz){this.cz*=2;const b=new ArrayBuffer(this.cz*32);new Uint8Array(b).set(this.u);this.b=b;this.f=new Float32Array(b);this.u=new Uint8Array(b);this.i8=new Int8Array(b)}
    const o=this.n*8,q=this.n*32;this.f[o]=x;this.f[o+1]=y;this.f[o+2]=z;this.i8[q+12]=nx*127;this.i8[q+13]=ny*127;this.i8[q+14]=nz*127;this.f[o+4]=u;this.f[o+5]=w;
    this.u[q+24]=m;this.u[q+25]=this.own;this.u[q+26]=this.lit*255;this.u[q+27]=this.seed;this.u[q+28]=Math.sqrt(this.t[0])*255;this.u[q+29]=Math.sqrt(this.t[1])*255;this.u[q+30]=Math.sqrt(this.t[2])*255;this.u[q+31]=g;return this.n++}
  quad(a,b,c,d,m,U=1,V=1,u0=0,v0=0,g=0){let e=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],f=[d[0]-a[0],d[1]-a[1],d[2]-a[2]];if(Math.abs(f[0])+Math.abs(f[1])+Math.abs(f[2])<.01)f=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
    let n=[f[1]*e[2]-f[2]*e[1],f[2]*e[0]-f[0]*e[2],f[0]*e[1]-f[1]*e[0]],l=-(Math.hypot(...n)||1);n=n.map(v=>v/l);
    const i=this.v(...a,...n,u0,v0,m,g);this.v(...b,...n,U,v0,m,g);this.v(...c,...n,U,V,m,g);this.v(...d,...n,u0,V,m,g);this.ix.push(i,i+1,i+2,i,i+2,i+3)}
  /* loft between two rings of equal count */
  loft(A,y0,B,y1,m,floors){const n=A.length;for(let i=0;i<n;i++){const j=(i+1)%n,p=A[i],q=A[j],r=B[j],s=B[i],L=Math.hypot(p[0]-q[0],p[1]-q[1]);if(L<.25)continue;
      const C=CELL[m];let mm=m,U=L,V=Math.hypot(y1-y0,Math.hypot(p[0]-s[0],p[1]-s[1])*.0);
      if(m===M.CLOCK)U=V=100;if(C){if(L<C[0]*.8)mm=M.PLAIN;else{U=Math.max(1,Math.round(L/C[0]));V=floors||Math.max(1,Math.round((y1-y0)/C[1]))}}
      this.quad([p[0],y0,p[1]],[q[0],y0,q[1]],[r[0],y1,r[1]],[s[0],y1,s[1]],mm,U,V,0,0,clamp(y0,0,255))}}
  wall(P,y0,y1,m,fl){this.loft(P,y0,P,y1,m,fl)}
  cap(P,y,m=M.ROOF){const c=cen(P),k=this.v(c[0],y,c[1],0,1,0,c[0],c[1],m),s=this.n;P.forEach(p=>this.v(p[0],y,p[1],0,1,0,p[0],p[1],m));for(let i=0;i<P.length;i++)this.ix.push(k,s+i,s+(i+1)%P.length)}
  box(P,y0,y1,m,cm){this.wall(P,y0,y1,m);this.cap(P,y1,cm??(m===M.EM||m===M.BULB?m:M.PLAIN))}
  flat(P,y){const I=inset(P,.7);this.loft(P,y,P,y+1.1,M.PLAIN);this.loft(P,y+1.1,I,y+1.1,M.PLAIN);const R=I.slice().reverse();this.loft(R,y+.1,R,y+1.1,M.PLAIN);this.cap(I,y+.1)}
  band(P,y,h=.7,o=.25,m=M.EM){const Q=inset(P,-o);this.wall(Q,y,y+h,m);this.loft(Q,y+h,inset(P,.2),y+h,m)}
  cornice(P,y,o=.7){const Q=inset(P,-o);this.loft(P,y-.6,Q,y,M.PLAIN);this.wall(Q,y,y+.6,M.PLAIN);this.loft(Q,y+.6,P,y+.6,M.PLAIN)}
  ring(x,z,r,n,ph=0){return Array.from({length:n},(_,i)=>{const a=ph+i/n*TAU;return[x+Math.cos(a)*r,z+Math.sin(a)*r]})}
  cyl(x,z,r0,r1,y0,y1,n,m,top=1){const s=this.n,C=CELL[m],U=C?Math.max(3,Math.round(TAU*r0/C[0])):TAU*r0,V=C?Math.max(1,Math.round((y1-y0)/C[1])):y1-y0,ny=(r0-r1)/Math.hypot(y1-y0,r0-r1);
    for(let i=0;i<=n;i++){const a=i/n*TAU,c=Math.cos(a),k=Math.sin(a);this.v(x+c*r0,y0,z+k*r0,c*(1-ny),ny,k*(1-ny),i/n*U,0,m);this.v(x+c*r1,y1,z+k*r1,c*(1-ny),ny,k*(1-ny),i/n*U,V,m);if(i)this.ix.push(s+i*2-2,s+i*2,s+i*2+1,s+i*2-2,s+i*2+1,s+i*2-1)}
    if(top&&r1>.3)this.cap(this.ring(x,z,r1,n),y1,m===M.EM?m:M.PLAIN)}
  dome(x,z,r,y,h,n,m){const R=5,s=this.n;for(let j=0;j<=R;j++){const t=j/R*Math.PI/2,c=Math.cos(t),k=Math.sin(t);for(let i=0;i<=n;i++){const a=i/n*TAU;this.v(x+Math.cos(a)*r*c,y+h*k,z+Math.sin(a)*r*c,Math.cos(a)*c,k,Math.sin(a)*c,m===M.GLASS?i/n*Math.round(TAU*r/2):i/n*TAU*r,m===M.GLASS?j*1.5:h*k,m)}}
    for(let j=0;j<R;j++)for(let i=0;i<n;i++){const a=s+j*(n+1)+i,b=a+n+1;this.ix.push(a,a+1,b+1,a,b+1,b)}}
  /* barrel vault over rect given by frame coords */
  vault(F,u0,u1,v0,v1,y,h,m,end=m){const n=8,mid=(v0+v1)/2,r=(v1-v0)/2,s=this.n,len=u1-u0,g=m===M.GLASS;for(let i=0;i<=n;i++){const a=i/n*Math.PI,c=-Math.cos(a),k=Math.sin(a),p=F.at(u0,mid+c*r),q=F.at(u1,mid+c*r);const N=[F.az[0]*c,k,F.az[1]*c],w=g?i*1.2:a*r;
      this.v(p[0],y+k*h,p[1],...N,0,w,m);this.v(q[0],y+k*h,q[1],...N,g?Math.round(len/2.2):len,w,m);if(i)this.ix.push(s+i*2-2,s+i*2,s+i*2+1,s+i*2-2,s+i*2+1,s+i*2-1)}
    for(const u of[u0,u1]){const sg=u===u1?1:-1,c=F.at(u,mid),N=[F.ax[0]*sg,0,F.ax[1]*sg],k=this.v(c[0],y,c[1],...N,0,0,end),s2=this.n;for(let i=0;i<=n;i++){const a=i/n*Math.PI,p=F.at(u,mid-Math.cos(a)*r);this.v(p[0],y+Math.sin(a)*h,p[1],...N,-Math.cos(a)*r/2.2,Math.sin(a)*h/2.4,end);if(i)this.ix.push(k,s2+i-1,s2+i)}}}
  /* gable over frame rect, ridge along u */
  gable(F,u0,u1,v0,v1,y,h,m,wm=M.PLAIN,over=.5){const mid=(v0+v1)/2,A=F.at(u0-over,v0-over),B=F.at(u1+over,v0-over),C=F.at(u1+over,v1+over),D=F.at(u0-over,v1+over),r0=F.at(u0-over,mid),r1=F.at(u1+over,mid),L=u1-u0,W=(v1-v0)/2;
    this.quad([B[0],y,B[1]],[A[0],y,A[1]],[r0[0],y+h,r0[1]],[r1[0],y+h,r1[1]],m,L,W);this.quad([D[0],y,D[1]],[C[0],y,C[1]],[r1[0],y+h,r1[1]],[r0[0],y+h,r0[1]],m,L,W);
    for(const u of[u0,u1]){const a=F.at(u,v0),b=F.at(u,v1),r=F.at(u,mid);this.quad([a[0],y,a[1]],[b[0],y,b[1]],[r[0],y+h,r[1]],[r[0],y+h,r[1]],wm,W*2,h)}}
  hip(P,y,h,m,k=.8){const I=inset(P,inrad(P)*k);this.loft(inset(P,-.5),y,I,y+h,m);this.cap(I,y+h,M.ROOF)}
  beam(p,q,w,m=M.STEEL){const d=[q[0]-p[0],q[1]-p[1],q[2]-p[2]],l=Math.hypot(...d)||1;let s=Math.abs(d[1]/l)>.9?[1,0,0]:[-d[2]/l,0,d[0]/l];const sl=Math.hypot(...s);s=s.map(v=>v/sl*w/2);const t=[(d[1]*s[2]-d[2]*s[1])/l,(d[2]*s[0]-d[0]*s[2])/l,(d[0]*s[1]-d[1]*s[0])/l];
    const c=[[1,1],[-1,1],[-1,-1],[1,-1]].map(k=>[s[0]*k[0]+t[0]*k[1],s[1]*k[0]+t[1]*k[1],s[2]*k[0]+t[2]*k[1]]);for(let i=0;i<4;i++){const a=c[i],b=c[(i+1)%4];this.quad([p[0]+a[0],p[1]+a[1],p[2]+a[2]],[p[0]+b[0],p[1]+b[1],p[2]+b[2]],[q[0]+b[0],q[1]+b[1],q[2]+b[2]],[q[0]+a[0],q[1]+a[1],q[2]+a[2]],m,1,l)}}
  tree(x,z,r,y=0){const h=r*1.5,R=6,n=10,s=this.n;this.seed=(x*7+z*13)&255;for(let j=0;j<=R;j++){const t=-1+j/R*2,c=Math.sqrt(Math.max(0,1-t*t));for(let i=0;i<=n;i++){const a=i/n*TAU+j*.4,w=1+.22*Math.sin(i%n*2.7+j*1.9+x);this.v(x+Math.cos(a)*r*c*w,y+r*.9+h*.62*(t+1),z+Math.sin(a)*r*c*w,Math.cos(a)*c,t,Math.sin(a)*c,x,z,M.TREE)}}
    for(let j=0;j<R;j++)for(let i=0;i<n;i++){const a=s+j*(n+1)+i,b=a+n+1;this.ix.push(a,a+1,b+1,a,b+1,b)}}
  sign(F,u0,u1,v,y,h,row,m=M.SIGN){let a=F.at(u0,v),b=F.at(u1,v);const R=16;if((b[0]-a[0])*.921+(b[1]-a[1])*.389<0)[a,b]=[b,a];this.quad([a[0],y,a[1]],[b[0],y,b[1]],[b[0],y+h,b[1]],[a[0],y+h,a[1]],m,1,(row+1)/R,0,row/R);
    for(let u=u0+1;u<u1;u+=4){const p=F.at(u,v-.4),q=F.at(u,v-3);this.beam([p[0],y-2.4,p[1]],[p[0],y+h,p[1]],.22);this.beam([q[0],y-2.4,q[1]],[p[0],y+h*.8,p[1]],.18)}}
}
