// The drawing library of Moonwrack. Everything on screen is made with these. See docs/STYLE.md.
// ---------- palette
export const BONE='#EEE7D7', PALE='#F8F3E6', DUSK='#D9CFBA', DUSK2='#C3B79F', INK='#15110F', RED='#C3121C', RED2='#8F0A13';
export const GOLD=['#2A1606','#6E4410','#B37A1E','#DFAE3F','#F6DC8B','#FFFBE6'];
export const TAU=Math.PI*2; export const {sin,cos,abs,min,max,floor,PI,hypot,sqrt,exp,atan2,round,sign}=Math;
export const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v, lerp=(a,b,t)=>a+(b-a)*t, ease=t=>t*t*(3-2*t);
export const rng=s=>()=>((s=Math.imul(s^s>>>15,2246822519)+0x6D2B79F5|0),((s^s>>>13)>>>0)/4294967296);
// ---------- drawing with authored splines. "x,y" smooth, "x,y!" corner
export const P=s=>s.trim().split(/\s+/).map(q=>{const c=q.endsWith('!');const [x,y]=q.replace('!','').split(',');return[+x,+y,c?1:0]});
export function spl(p,closed=true,path=new Path2D(),k=.36){
  if(typeof p==='string')p=P(p);const n=p.length,g=i=>closed?p[(i+n)%n]:p[clamp(i,0,n-1)];
  path.moveTo(p[0][0],p[0][1]);
  for(let i=0;i<(closed?n:n-1);i++){const a=g(i-1),b=g(i),c=g(i+1),d=g(i+2),L=hypot(c[0]-b[0],c[1]-b[1]);
    let x1,y1,x2,y2;
    if(b[2]){x1=b[0]+(c[0]-b[0])*.3;y1=b[1]+(c[1]-b[1])*.3}else{const dx=c[0]-a[0],dy=c[1]-a[1],m=hypot(dx,dy)||1;x1=b[0]+dx/m*L*k;y1=b[1]+dy/m*L*k}
    if(c[2]){x2=c[0]-(c[0]-b[0])*.3;y2=c[1]-(c[1]-b[1])*.3}else{const dx=d[0]-b[0],dy=d[1]-b[1],m=hypot(dx,dy)||1;x2=c[0]-dx/m*L*k;y2=c[1]-dy/m*L*k}
    path.bezierCurveTo(x1,y1,x2,y2,c[0],c[1]);}
  if(closed)path.closePath();return path}
// woodcut gouge: a stroke that swells in the middle and dies at both ends
export function wedge(path,x1,y1,cx,cy,x2,y2,w,bias=.5){
  const N=10,L=[],R=[];for(let i=0;i<=N;i++){const t=i/N,u=1-t,x=u*u*x1+2*u*t*cx+t*t*x2,y=u*u*y1+2*u*t*cy+t*t*y2;
    let dx=2*u*(cx-x1)+2*t*(x2-cx),dy=2*u*(cy-y1)+2*t*(y2-cy);const m=hypot(dx,dy)||1;
    const q=t<bias?t/bias:(1-t)/(1-bias),h=w*.5*sin(q*PI/2);L.push([x-dy/m*h,y+dx/m*h]);R.push([x+dy/m*h,y-dx/m*h])}
  path.moveTo(L[0][0],L[0][1]);for(const q of L)path.lineTo(q[0],q[1]);for(const q of R.reverse())path.lineTo(q[0],q[1]);path.closePath();return path}
export const cut=(s,path=new Path2D())=>{for(const l of s.trim().split(/\s*;\s*/))if(l)wedge(path,...l.split(/[\s,]+/).map(Number));return path};
export function key(c,p,fill,kw=0,kc=BONE){if(kw){c.lineJoin='round';c.lineWidth=kw*2;c.strokeStyle=kc;c.stroke(p)}c.fillStyle=fill;c.fill(p)}
export function halftone(c,clip,box,d,ang,col,f){c.save();if(clip)c.clip(clip);c.fillStyle=col;const[x0,y0,x1,y1]=box,cx=(x0+x1)/2,cy=(y0+y1)/2,R=hypot(x1-x0,y1-y0)/2,ca=cos(ang),sa=sin(ang);
  c.beginPath();for(let v=-R;v<R;v+=d)for(let u=-R;u<R;u+=d){const x=cx+u*ca-v*sa,y=cy+u*sa+v*ca;if(x<x0-d||x>x1+d||y<y0-d||y>y1+d)continue;const a=f(x,y);if(a<=.02)continue;const r=d*.72*sqrt(min(a,1));c.moveTo(x+r,y);c.arc(x,y,r,0,TAU)}c.fill();c.restore()}
// Every offscreen picture is made here. An iPhone caps the memory of all canvases together and then hands out null contexts:
// the picture is left empty, starved.n counts it, and app.js prints everything again a size smaller.
export const starved={n:0};
export function mk(w,h){const c=document.createElement('canvas');c.width=max(1,Math.ceil(w)||1);c.height=max(1,Math.ceil(h)||1);let x=c.getContext('2d');if(!x){starved.n++;c.width=c.height=1;x=c.getContext('2d')||blind()}return[c,x]}
// a pen that draws nothing
const blind=()=>new Proxy({},{get:(o,k)=>k in o?o[k]:k==='createImageData'||k==='getImageData'?(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}):k==='measureText'?()=>({width:0}):/^create/.test(String(k))?()=>({addColorStop(){}}):()=>{},set:(o,k,v)=>{o[k]=v;return true}});
// Give a scratch picture's memory back now; Safari may otherwise hold it for many seconds.
export const free=(...a)=>{for(const c of a)if(c)c.width=c.height=0};
export function sprite(w,h,s,draw,ox=0,oy=0){const[c,x]=mk(w*s,h*s);x.scale(s,s);x.translate(-ox,-oy);draw(x);c.w=w;c.h=h;c.ox=ox;c.oy=oy;return c}
export const put=(c,s)=>c.drawImage(s,s.ox,s.oy,s.w,s.h);
export const commas=n=>Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',');
export const NUM='"Slab"',LAB='"Label"';
export function txt(c,s,x,y,size,col,{f=NUM,a='left',sy=1,ls=0,w=0,kc=BONE}={}){c.save();c.translate(x,y);c.scale(1,sy);c.font=`900 ${size}px ${f}`;c.textAlign=a;c.textBaseline='alphabetic';if(c.letterSpacing!==undefined)c.letterSpacing=ls+'px';
  if(w){c.lineJoin='round';c.lineWidth=w*2;c.strokeStyle=kc;c.strokeText(s,0,0)}c.fillStyle=col;c.fillText(s,0,0);c.restore()}
const MW=new Map();export function measure(c,s,size,f=NUM,ls=0){const k=f+s;let w=MW.get(k);if(w===undefined){c.save();c.font=`900 100px ${f}`;if(c.letterSpacing!==undefined)c.letterSpacing='0px';w=c.measureText(s).width/100;c.restore();MW.set(k,w)}return w*size+ls*s.length}
export function goldGrad(c,x0,y0,x1,y1,sh=0){const g=c.createLinearGradient(x0,y0,x1,y1);const S=[[0,2],[.14,3],[.24,5],[.3,3],[.5,2],[.62,1],[.74,3],[.84,4],[1,2]];for(const[q,i]of S)g.addColorStop(clamp(q+sh*(q>0&&q<1?1:0)),GOLD[i]);return g}
// Gold outlined numerals etc: goldGrad(c,x0,y0,x1,y1,shift). Letters: txt(c,str,x,y,size,colour,{f,a,sy,ls,w,kc}).
// Wrap text to a width; returns lines.
export function wrap(c, s, size, width, f = LAB, ls = 0) { const out = []; for (const para of String(s).split('\n')) { let l = ''; for (const w of para.split(' ')) { const n = l ? l + ' ' + w : w; if (l && measure(c, n, size, f, ls) > width) { out.push(l); l = w } else l = n } out.push(l) } return out }
// Largest size (<= size) at which s fits width.
export function fit(c, s, size, width, f = NUM, ls = 0) { const w = measure(c, s, size, f, ls); return w > width ? size * width / w : size }
