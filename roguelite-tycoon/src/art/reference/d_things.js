// ---------- coins: analytic ray hit against a reeded cylinder, lit by a striped room, then cut to five inks
function coinSprite(px,tilt,roll,spin){
  const S=px*2,c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d'),im=x.createImageData(S,S),d=im.data;
  const st=sin(tilt),ct=cos(tilt),n=[st*cos(roll),st*sin(roll),ct],u0=[-sin(roll),cos(roll),0],v0=[-ct*cos(roll),-ct*sin(roll),st];
  const R=.94,H=.1,cs=cos(spin),ss=sin(spin);
  const hgt=(a,b)=>{const A=a*cs-b*ss,B=a*ss+b*cs,r=hypot(A,B);let h=0;if(r>.86)h=.06;else if(r>.8)h=-.02;
    const m=hypot(A+.06,B)-.5,m2=hypot(A-.2,B+.05)-.44;if(m<0&&m2>0)h+=.07*clamp(min(-m,m2)*9);
    const an=atan2(B,A),q=((an/TAU*12)%1+1)%1-.5;if(abs(r-.69)<.045&&abs(q)*r*TAU/12<.05)h+=.04;return h};
  const ramp=[[34,18,6],[122,70,10],[190,124,22],[231,174,50],[250,218,120],[255,248,214]];
  for(let j=0;j<S;j++)for(let i=0;i<S;i++){const X=(i+.5)/S*2-1,Y=(j+.5)/S*2-1;let N=null,edge=0;
    const face=(sg)=>{if(abs(n[2])<.02)return null;const z=(sg*H-X*n[0]-Y*n[1])/n[2],px_=[X-sg*H*n[0],Y-sg*H*n[1],z-sg*H*n[2]],a=px_[0]*u0[0]+px_[1]*u0[1],b=px_[0]*v0[0]+px_[1]*v0[1]+px_[2]*v0[2];return hypot(a,b)<=R?[a,b,z]:null};
    const f=face(ct>=0?1:-1);
    if(f){const e=.02,h0=hgt(f[0],f[1]),gx=(hgt(f[0]+e,f[1])-h0)/e,gy=(hgt(f[0],f[1]+e)-h0)/e,s=ct>=0?1:-1;N=[n[0]*s-gx*u0[0]*.7-gy*v0[0]*.7,n[1]*s-gx*u0[1]*.7-gy*v0[1]*.7,n[2]*s-gy*v0[2]*.7];edge=hypot(f[0],f[1])>.915?1:0}
    else{ // side wall
      const A=[X-n[0]*(X*n[0]+Y*n[1]),Y-n[1]*(X*n[0]+Y*n[1]),-n[2]*(X*n[0]+Y*n[1])],B=[-n[0]*n[2],-n[1]*n[2],1-n[2]*n[2]];
      const a=B[0]**2+B[1]**2+B[2]**2;if(a>1e-5){const b=A[0]*B[0]+A[1]*B[1]+A[2]*B[2],cc=A[0]**2+A[1]**2+A[2]**2-R*R,D=b*b-a*cc;if(D>0){const z=(-b+sqrt(D))/a,ax=X*n[0]+Y*n[1]+z*n[2];if(abs(ax)<=H){const q=[A[0]+B[0]*z,A[1]+B[1]*z,A[2]+B[2]*z],an=atan2(q[0]*v0[0]+q[1]*v0[1]+q[2]*v0[2],q[0]*u0[0]+q[1]*u0[1]),w=sin(an*44)*.55;N=[q[0]/R+w*n[0]*.2-w*q[1]*.5,q[1]/R+w*q[0]*.5,q[2]/R]}}}}
    if(!N)continue;const m=hypot(...N);N=N.map(v=>v/m);const rx=2*N[2]*N[0],ry=2*N[2]*N[1],rz=2*N[2]*N[2]-1;
    const e=rx*.62+ry*.78; let v=.5-.36*ry+.14*rz;v+=.95*exp(-(((e+.62)/.16)**2))+.34*exp(-(((e+.08)/.07)**2))-.42*exp(-(((e-.42)/.16)**2))+.3*exp(-(((e-.86)/.1)**2));v-=edge*.12;
    v=clamp(v)*5;const lo=floor(v),fr=v-lo,t=clamp((fr-.5)*5+.5),A=ramp[lo],B=ramp[min(5,lo+1)],k=(j*S+i)*4;for(let q=0;q<3;q++)d[k+q]=lerp(A[q],B[q],t);d[k+3]=255}
  x.putImageData(im,0,0);const o=document.createElement('canvas'),z=px+4;o.width=o.height=z;const y=o.getContext('2d');y.imageSmoothingQuality='high';
  // black key line all round, then the metal
  const sil=document.createElement('canvas');sil.width=sil.height=S;const w=sil.getContext('2d');w.drawImage(c,0,0);w.globalCompositeOperation='source-in';w.fillStyle=INK;w.fillRect(0,0,S,S);
  const kw=max(1,px*.022);for(let a=0;a<8;a++)y.drawImage(sil,2+cos(a*PI/4)*kw,2+sin(a*PI/4)*kw,px,px);y.drawImage(c,2,2,px,px);return o}
let COINS=[],SPIN=[];
function makeCoins(px){COINS=[];SPIN=[];const r=rng(5);for(let i=0;i<14;i++)COINS.push(coinSprite(px,(i<10?1.02+r()*.32:.35+r()*.5),PI/2+(r()-.5)*(i<10?.5:1.6)+(r()<.0?PI:0),r()*TAU));for(let i=0;i<12;i++)SPIN.push(coinSprite(round(px*.92),i/12*PI+.1,PI/2+.5,i*.4))}
function heapSprite(w,h,cs,s,n,seed=9){return sprite(w,h+cs,s,c=>{const r=rng(seed),L=[];for(let i=0;i<n;i++){const u=(r()+r()+r())/3*2-1,prof=pow1(1-abs(u)*1.02)*(1),z=r();L.push([u,prof,z,floor(r()*14),r()])}
  const base=h+cs*.42;c.fillStyle=INK;c.fill(spl(`${w*.02},${base+cs*.1}! ${w*.14},${base-h*.2} ${w*.34},${base-h*.72} ${w*.5},${base-h*.94} ${w*.66},${base-h*.7} ${w*.86},${base-h*.2} ${w*.98},${base+cs*.1}!`));
  L.sort((a,b)=>b[1]*b[2]-a[1]*a[2]);for(const[u,p,z,k,j]of L){const x=w/2+u*(w-cs)*.5,y=base-h*p*z*.92,im=COINS[p*z>.75&&j<.3?10+k%4:k%10];c.drawImage(im,x-cs/2,y-cs/2,cs,cs)}})}
const pow1=v=>v<=0?0:Math.pow(v,1.15);
// ---------- the glass. x centred on 0, base at 0, mouth at -340
const RY=i=>-26-i*33.5, BODY=72;
const BOTTLE='-30,-342! 30,-342! 34,-334 30,-322! 23,-318! 22,-296 25,-278 42,-260 62,-244 72,-218 73,-190 71,-20 66,-6 56,0! -56,0! -66,-6 -71,-20 -73,-190 -72,-218 -62,-244 -42,-260 -25,-278 -22,-296 -23,-318! -30,-322! -34,-334';
const INNER='-17,-336! 17,-336! 16,-296 18,-274 36,-254 55,-238 64,-216 65,-190 63,-26 56,-13! -56,-13! -63,-26 -65,-190 -64,-216 -55,-238 -36,-254 -18,-274 -16,-296';
let pInner,pBottle;
function bottleBack(c){key(c,pBottle,INK,4);c.fillStyle=PALE;c.fill(pInner);
  halftone(c,pInner,[-66,-300,66,-12],6,.42,DUSK2,(x,y)=>clamp((x-22)/50)*.75+clamp((-x-52)/20)*.5)}
function bottleFront(c){ // highlights, ring marks, lip
  c.fillStyle=BONE;c.fill(cut('-68,-214 -76,-120 -69,-28 4 .5; -28,-333 0,-337 26,-333 3.5 .5'));
  c.fillStyle=PALE;c.fill(cut('-50,-216 -58,-150 -54,-62 5.5 .35; -54,-52 -55,-44 -53,-36 4 .5'));
  c.fillStyle=INK;c.fill(cut('-12,-318 -11,-296 -14,-276 3.4 .5; 10,-318 9,-298 12,-284 2 .5'));
}
function goldLine(c,t){const y=RY(3),g=goldGrad(c,-96,0,96,0,sin(t*.8)*.05);c.lineWidth=11;c.strokeStyle=INK;c.lineCap='butt';c.beginPath();c.moveTo(-84,y-9);c.quadraticCurveTo(0,y+16,84,y-9);c.stroke();c.lineWidth=6.6;c.strokeStyle=g;c.beginPath();c.moveTo(-82,y-8.6);c.quadraticCurveTo(0,y+16,82,y-8.6);c.stroke();
  const p=spl(`-74,${y-7}! -104,${y-24}! -98,${y-8}! -104,${y+9}!`);key(c,p,g,2.4,INK)}
// lightning: jagged spine grown by midpoint displacement, cut as a tapering blade
function boltPts(x0,y0,x1,y1,j,r,d=5){let p=[[x0,y0],[x1,y1]];for(let k=0;k<d;k++){const q=[p[0]];for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],o=(r()-.5)*j,L=hypot(b[0]-a[0],b[1]-a[1])||1;q.push([(a[0]+b[0])/2-(b[1]-a[1])/L*o,(a[1]+b[1])/2+(b[0]-a[0])/L*o],b)}p=q;j*=.52}return p}
function blade(p,w0,w1,path=new Path2D()){const L=[],R=[],n=p.length;for(let i=0;i<n;i++){const a=p[max(0,i-1)],b=p[min(n-1,i+1)],m=hypot(b[0]-a[0],b[1]-a[1])||1,h=lerp(w0,w1,i/(n-1))/2,nx=-(b[1]-a[1])/m,ny=(b[0]-a[0])/m;L.push([p[i][0]+nx*h,p[i][1]+ny*h]);R.push([p[i][0]-nx*h,p[i][1]-ny*h])}path.moveTo(...L[0]);for(const q of L)path.lineTo(...q);for(const q of R.reverse())path.lineTo(...q);path.closePath();return path}
const ST={bolts:[],next:0,flash:0};
// the great bolt: a cut shape, not a wire. x offsets, y as a share of the storm's depth
const BOLT=[[-4,0],[-21,.3],[-5,.275],[-20,.56],[-5,.53],[-17,.8],[-7,.785],[-13,1],[17,.68],[5,.695],[20,.43],[6,.455],[22,.185],[7,.205],[17,0]];
function greatBolt(y,H,s,r){const p=new Path2D(),ox=(r()-.5)*22,sk=(r()-.5)*24,Q=BOLT.map(([a,b])=>[ox+s*a*1.2+sk*b+(r()-.5)*4,y+b*H+(r()-.5)*5]);Q.forEach((q,i)=>i?p.lineTo(q[0],q[1]):p.moveTo(q[0],q[1]));p.closePath();
  for(const i of[1,3,10,12]){if(r()<.25)continue;const q=Q[i],o=sign(q[0]-ox)||1;blade(boltPts(q[0]-o*2,q[1]-1,clamp(q[0]+o*(14+r()*24),-58,58),min(-18,q[1]+6+r()*16),9,r,3),3,.5,p)}return p}
function stormTick(t,fill){if(fill<.7){ST.bolts=[];ST.next=0;return}if(t<ST.next)return;const top=RY(fill)+20,r=Math.random;ST.next=t+.07+r()*.13;ST.flash=r()<.22?1:ST.flash*.4;
  if(r()<.42||!ST.bolts.length){ST.bolts=[];const H=-top,n=fill>2.5?3:1,side=r()<.5?-1:1;for(let k=0;k<n;k++){const x0=[-side*12,side*40,-side*46][k]+(r()-.5)*10,x1=[side*6,side*50,-side*40][k]+(r()-.5)*16,y1=top+H*[.98,.42,.32][k],p=k&&boltPts(x0,top-8,x1,y1,H*.22,r,4),main=k?blade(p,3.4,1):greatBolt(top-10,H*1.0,side,r);ST.bolts.push(main)}}}
function cloudTop(y,t,sl){ // billows authored as a running spline, corners in the clefts
  const p=[[-90,0,1],[-90,y+6,1]];const K=4;for(let i=0;i<K;i++){const x=-74+i*148/K,w=148/K,b=sin(t*1.3+i*1.7)*3,h=15+7*sin(i*2.3+t*.6),dy=sl*(x/70);p.push([x,y+5+dy,1],[x+w*.12,y-h*.62+b+dy,0],[x+w*.5,y-h+b+dy,0],[x+w*.92,y-h*.5+b+dy,0])}p.push([80,y+5,1],[90,0,1]);return p}
function drawStorm(c,fill,t,slosh){const y=RY(fill)+6;c.save();c.clip(pInner);
  c.save();c.translate(-3,-5);c.fillStyle=RED;c.fill(spl(cloudTop(y-1,t+.25,slosh)));c.restore();
  c.fillStyle=INK;c.fill(spl(cloudTop(y,t,slosh)));
  if(A.glow&&fill>.4){c.save();c.beginPath();c.rect(-80,y+7,160,-y);c.clip();c.globalAlpha=.55+.45*ST.flash;put(c,A.glow);c.restore()}
  // turning weather: gouged swirls
  c.fillStyle=BONE;const w=new Path2D();for(let i=0;i<9;i++){const q=((i*.37+t*.05)%1),yy=lerp(-14,y+14,q),dir=i%2?1:-1,x=sin(t*.5+i*2)*10,L=26+18*sin(i*1.9);if(yy<y+8)continue;const a=min(1,q*5,(1-q)*5);wedge(w,-dir*L+x,yy,x,yy+dir*9+5,dir*L+x+6,yy-6,2.6*a,.4)}
  c.globalAlpha=.8;c.fill(w);c.globalAlpha=1;
  const cl=new Path2D();for(let i=0;i<4;i++){const x=-74+i*37+sin(t+i)*2,yy=y+4+slosh*x/70;wedge(cl,x+6,yy,x+10,yy-13,x+24,yy-12,3,.4);wedge(cl,x+8,yy+12,x+16,yy-1,x+32,yy+7,2.6,.6)}c.fill(cl);
  for(const b of ST.bolts){c.save();c.translate(-2.4,1.6);c.strokeStyle=RED;c.lineWidth=5;c.lineJoin='miter';c.stroke(b);c.restore();c.fillStyle=PALE;c.fill(b);if(ST.flash>.5){c.lineWidth=2;c.strokeStyle=PALE;c.stroke(b)}}
  c.restore()}
// ---------- a knot of live lightning that thinks it is a dog
let DOG=null,dogNext=0;
// authored hound, rearing at the glass; every corner twitches on each strike
// number after ~ : how far that edge crackles
const HOUND='-62,-182 -67,-191 -84,-193 -92,-203 -99,-201 -130,-216 -113,-190~2 -119,-176~5 -138,-150~6 -158,-118~6 -178,-84~3 -188,-73~4 -208,-90 -203,-101~4 -226,-134 -213,-98 -217,-84 -196,-55~2 -199,-40 -215,-24 -207,0 -185,0 -198,-9 -203,-22 -182,-36 -171,-45 -181,-24 -173,0 -149,0 -164,-9 -168,-22 -149,-38~2 -145,-58~3 -150,-78~4 -137,-97~4 -112,-104 -104,-112 -85,-98 -88,-88 -66,-76 -73,-92 -70,-103 -93,-122 -94,-131 -71,-122 -72,-111 -49,-103 -57,-119 -56,-131~3 -93,-145~2 -99,-155 -92,-164 -67,-157 -84,-168 -61,-173';
const HP=HOUND.split(' ').map(q=>{const[a,j]=q.split('~'),[x,y]=a.split(',');return[+x,+y,+(j||0)]});
function dogTick(t){if(t<dogNext)return;dogNext=t+.09;const r=Math.random,br=sin(t*6)*1.6,Q=(p)=>[p[0],p[1]+br*min(1,p[1]/-70)];
  const body=new Path2D();HP.forEach((p,i)=>{const a=Q(p),b=Q(HP[(i+1)%HP.length]);i?body.lineTo(a[0],a[1]):body.moveTo(a[0],a[1]);if(p[2]){const L=hypot(b[0]-a[0],b[1]-a[1]),n=max(1,round(L/17)),nx=(b[1]-a[1])/L,ny=-(b[0]-a[0])/L;for(let k=1;k<n*2;k++){const u=(k+(r()-.5)*.6)/(n*2),o=k%2?p[2]*(.5+r()*1.7):-p[2]*r()*.5;body.lineTo(lerp(a[0],b[0],u)+nx*o,lerp(a[1],b[1],u)+ny*o)}}});body.closePath();
  const arcs=new Path2D(),q=(a,b,c,d,j,w)=>blade(boltPts(a,b+br,c,d+br,j,r,3),w,.8,arcs);
  if(r()<.7)q(-146,-152,-176+r()*16,-196+r()*14,16,4.4);if(r()<.6)q(-60,-176,-40,-206+r()*30,12,3.4);if(r()<.6)q(-180,-90,-226+r()*10,-40-r()*20,16,3.4);if(r()<.5)q(-126,-184,-150,-226,12,3);
  const inn=new Path2D(),n=(a,b,c,d,j,w)=>blade(boltPts(a,b+br,c,d+br,j,r,3),w,1,inn);n(-104,-172,-142,-122,11,4);n(-142,-122,-180,-62,11,4);
  DOG={body,arcs,inn}}
function drawDog(c){if(!DOG)return;const{body,arcs,inn}=DOG;c.lineJoin='miter';c.miterLimit=2.4;c.strokeStyle=INK;c.lineWidth=9;c.stroke(body);c.stroke(arcs);c.save();c.translate(-3,2.5);c.fillStyle=RED;c.strokeStyle=RED;c.lineWidth=3;c.stroke(body);c.fill(body);c.stroke(arcs);c.restore();c.fillStyle=PALE;c.fill(body);c.fill(arcs);c.fillStyle=RED;c.fill(inn);
  c.fillStyle=RED;c.fill(spl('-92,-184! -80,-182! -88,-176!'))}
// ---------- perks: things on nails. box 70x90, string from (35,0)
const PERK=[
 {n:'twin bells',draw(c){c.lineWidth=2.4;c.strokeStyle=BONE;c.stroke(spl('35,0! 34,14 35,24!',false));
   for(const[x,r]of[[22,.24],[48,-.24]]){c.save();c.translate(x,28);c.rotate(r);key(c,spl('-4,-4! 4,-4! 8,8 11,24 18,36! -18,36! -11,24 -8,8'),goldGrad(c,-18,0,18,8),2.4,INK);c.fillStyle=INK;c.fill(cut('-10,28 0,32 10,28 2.4 .5'));c.beginPath();c.arc(0,40,4,0,TAU);c.fillStyle=BONE;c.fill();c.restore()}
   key(c,spl('18,20! 35,16 52,20! 52,27! 35,24 18,27!'),RED,0)}},
 {n:'a pane',draw(c){c.lineWidth=2.4;c.strokeStyle=BONE;c.stroke(spl('35,0! 36,10 35,18!',false));key(c,spl('35,16! 62,40! 50,82! 18,74! 9,36!'),INK,2.6,BONE);
   c.fillStyle=RED;c.fill(spl('35,22! 56,41! 38,46!'));c.fillStyle=BONE;c.fill(spl('32,22! 35,46! 15,38!'));c.fillStyle=GOLD[3];c.fill(spl('16,43! 34,51! 22,70!'));c.fillStyle=BONE;c.fill(spl('38,52! 56,46! 47,76!'));c.fillStyle=RED;c.fill(spl('35,54! 43,75! 26,71!'))}},
 {n:'a spool of moth',draw(c){c.lineWidth=2.4;c.strokeStyle=BONE;c.stroke(spl('35,0! 34,12 35,22!',false));
   key(c,spl('33,40! 22,24 6,22 0,32! 8,38 6,48! 16,50 14,62! 26,58 33,48!'),BONE,0);key(c,spl('37,40! 48,24 64,22 70,32! 62,38 64,48! 54,50 56,62! 44,58 37,48!'),BONE,0);c.fillStyle=INK;c.fill(cut('28,44 18,34 6,32 2.6 .5; 28,50 20,46 14,54 2.4 .5; 42,44 52,34 64,32 2.6 .5; 42,50 50,46 56,54 2.4 .5'));for(const x of[14,56]){c.beginPath();c.arc(x,34,3.6,0,TAU);c.fillStyle=RED;c.fill()}
   key(c,spl('24,22! 46,22! 46,29! 41,32! 41,64! 46,67! 46,74! 24,74! 24,67! 29,64! 29,32! 24,29!'),RED,2.4,INK);c.fillStyle=BONE;c.fill(cut('29,38 35,40 41,38 2 .5; 29,44 35,46 41,44 2 .5; 29,50 35,52 41,50 2 .5; 29,56 35,58 41,56 2 .5'))}},
 {n:'a paper moon',draw(c){c.lineWidth=2.4;c.strokeStyle=BONE;c.stroke(spl('35,0! 36,10 40,18!',false));key(c,spl('44,16! 24,20 10,38 14,60 32,76 54,72! 40,64 32,48 34,30'),BONE,0);c.fillStyle=INK;c.fill(cut('40,20 26,46 48,72 2.4 .5; 20,30 26,44 20,60 2 .5'));c.fillStyle=RED;c.fill(spl('52,30! 56,40! 66,40! 58,47! 61,57! 52,51! 43,57! 46,47! 38,40! 48,40!'))}},
];
// ---------- wares. box 100x100
const WARE={
 fog(c){key(c,spl('30,14! 70,14! 72,24! 66,26! 68,34 82,46 86,60 84,90 78,96! 22,96! 16,90 14,60 18,46 32,34 34,26! 28,24!'),INK);c.fillStyle=PALE;c.fill(spl('38,28! 62,28! 62,38 76,50 79,62 77,86 73,89! 27,89! 23,86 21,62 24,50 38,38'));
  c.fillStyle=INK;c.fill(cut('24,76 50,64 77,74 8 .5; 30,84 52,78 72,84 5 .5; 26,62 44,52 60,60 6 .5; 60,60 72,64 64,68 4 .5; 40,48 52,42 62,48 4 .5'));c.fillStyle=RED;c.fill(spl('28,8! 72,8! 74,17! 26,17!'))},
 thunder(c){key(c,spl('6,40! 10,24 26,20 34,8 54,6 66,16 84,16 94,30 90,44 76,50! 24,50! 12,50'),INK);c.fillStyle=BONE;c.fill(cut('18,36 28,24 40,32 4 .5; 42,22 54,12 66,24 4 .5; 62,38 76,26 86,36 4 .5; 30,44 50,38 70,44 3 .5'));key(c,spl('50,44! 30,72! 46,70! 34,98! 72,62! 55,64! 68,44!'),RED,2.4,INK)},
 august(c){const p=new Path2D();for(let i=0;i<14;i++){const a=i/14*TAU,x=50+cos(a)*20,y=36+sin(a)*20,X=50+cos(a)*(i%2?37:33),Y=36+sin(a)*(i%2?36:32),q=.2;p.moveTo(50+cos(a-q)*17,36+sin(a-q)*17);p.quadraticCurveTo(50+cos(a-q*1.2)*30,36+sin(a-q*1.2)*30,X,Y);p.quadraticCurveTo(50+cos(a+q*1.2)*30,36+sin(a+q*1.2)*30,50+cos(a+q)*17,36+sin(a+q)*17)}c.fillStyle=INK;c.fill(p);c.beginPath();c.arc(50,36,19,0,TAU);c.fill();c.fill(spl('46,54! 54,54! 54,70 66,60 80,60! 74,74 56,80! 56,99! 46,99! 46,84! 30,80 24,66! 38,66 47,76!'))}
};
// the Hand: black paper, long fingers, rolled cuff. box 60x26
function handIcon(c,col=INK){c.fillStyle=col;c.fill(spl('0,4! 10,3! 12,8 20,5 30,4 44,2 58,3 59,6! 44,8 36,9! 48,9 60,11 60,14! 46,14 36,14! 46,16 55,19 54,22! 42,20 32,18! 38,21 43,25 40,27! 30,24 20,20 12,18 10,23! 0,22!'))}
