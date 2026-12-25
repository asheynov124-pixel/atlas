const A={};
// ---------- state
const S={money:48213907,shown:48213907,stall:1204,crowd:41,fill:0,hold:false,auto:true,autoT:0,vel:0,slosh:0,crack:0,toll:6000000,paid:.72,due:38,lamps:[1,1,0],touched:false,flash:0,bump:0,stamp:null,speech:1,
 wares:[{k:'fog',n:'FOG',c:137,p:912400,cy:.35,sp:.23},{k:'thunder',n:'THUNDER',c:48,p:6150000,cy:.7,sp:.115},{k:'august',n:'AN AUGUST',c:0,p:96000000,cy:0,sp:0,sil:1}]};
S.fill=4.12;
const q=new URLSearchParams(location.search);
const bg=document.getElementById('bg'),cv=document.getElementById('main'),ov=document.getElementById('grain'),g0=bg.getContext('2d'),g=cv.getContext('2d'),g2=ov.getContext('2d');
let L,U=1;
const ringOf=()=>clamp(floor(S.fill),0,6), priceOf=r=>r<1?0:S.stall*2**(r-1)*S.crowd;
function layout(){
  const vw=innerWidth,vh=innerHeight,land=vw/vh>.82;DPR=min(devicePixelRatio||1,2);if(vw>1000)DPR=min(max(DPR,1),1.5);
  const cs=getComputedStyle(document.documentElement),it=parseFloat(cs.getPropertyValue('--t'))||0,ib=parseFloat(cs.getPropertyValue('--b'))||0;
  let W,H;if(land){H=900;W=max(1100,900*vw/vh);if(900*vw/vh<1100)H=1100*vh/vw}else{W=max(390,694*vw/vh);H=W*vh/vw}
  U=vw/W;const top=land?0:max(it/U+6,H/W>2?40:8),bot=land?0:max(ib/U,H/W>2?22:0);
  for(const c of[bg,cv,ov]){c.width=round(vw*DPR);c.height=round(vh*DPR)}
  if(!land){const py=H-bot-172,s=min(.68,(py-top-146)/640),kq=s/.68;L={W,H,land,top,plank:{y:py,h:48},g:{ox:168-14*s,oy:py-655*s,s,lift:-34},moon:{x:98,y:top+222,r:128},sea:{y:0,f:0},
    sum:{x:16,y:top+20,s:17.5},money:{x:14,y:top+107,w:min(420,W-28),sy:1.5},lamps:{x:W-71,y:top-6,s:1,gap:25},
    price:{x:168,y:py+39,s:41},speech:{x:251,y:py-(s<.66?130:146),s:26.5,lh:s<.66?21.8:23.5,by:'BRACK, STORM-CATCHER',l:['You nearly','broke that.','Next time,','break it','properly.']},
    ban:[0,1,2].map(i=>({x:9+i*(W-13.5)/3,y:py+50,w:(W-13.5)/3-4.5,h:bot+118})),perks:[[3,py+3,.64],[47,py+3,.64],[W-110,py+3,.68],[W-56,py+3,.68]],heap:{x:W-140,w:148,h:30,c:29,n:70},
    patron:{x:-34,y:py+10,s:.42},q:[[98,py-98,66],[60,py-122,56],[104,py-146,43],[64,py-163,34],[20,py-174,27],[60,py-188,20],[112,py-197,14],[84,py-205,9],[56,py-210,7]]};
    const f=py-214*kq;L.q.forEach(a=>{a[1]=py+(a[1]-py)*kq;a[2]*=kq});L.moon.y=min(L.moon.y,f-96);L.sea={y:L.moon.y+(kq<1?66:82),f}}
  else{const py=H-228,s=.95,ox=max(780,W*.545);L={W,H,land,top:0,plank:{y:py,h:62},g:{ox,oy:py-655*s,s,lift:0},moon:{x:448,y:322,r:216},
    sum:{x:44,y:58,s:27},money:{x:40,y:204,w:680,sy:1.36},lamps:{x:W-150,y:0,s:1.9,gap:50},
    price:{x:ox+14,y:py+51,s:56},speech:{x:ox+246,y:py-212,s:50,lh:45,by:'BRACK, STORM-CATCHER',l:['You nearly','broke that.','Next time, break','it properly.']},
    ban:[0,1,2].map(i=>({x:44+i*((W-88+22)/3),y:py+66,w:(W-88-44)/3,h:150})),perks:[[56,py+2,1],[270,py+2,1],[ox+200,py+2,1],[ox+410,py+2,1]],heap:{x:W-312,w:344,h:56,c:52,n:140},
    patron:{x:60,y:py,s:.74},q:[[330,py-24,216],[452,py-62,158],[560,py-96,112],[610,py-122,78],[520,py-138,52],[380,py-148,36],[250,py-154,25],[160,py-158,17],[250,py-162,11],[330,py-164,8]]};
    L.sea={y:432,f:py-160}}
  bake()}
const gs=(k=1)=>U*DPR*k;
function bake(){A.sp=0;A.mk='';const s=L.g.s,R=gs(s);pInner=spl(INNER);pBottle=spl(BOTTLE);
  A.body=sprite(870,640,R,brackBody,-108,170);A.head=sprite(360,440,R,brackHead,14,40);A.fist=sprite(200,130,R,brackFist,-176,540);A.vanes=vaneSprites(R);
  const px=L.q[0][2]/400;A.folk=[folkSprites(gs(px)),folkSprites(gs(px*.45)),folkSprites(gs(px*.16))];A.patron=sprite(320,480,gs(L.patron.s),patron,-76,-6);
  A.glow=sprite(140,230,R,c=>halftone(c,null,[-70,-230,70,0],7,.42,RED,(x,y)=>clamp(1-hypot(x/62,(y+70)/88))*.8),-70,-230);
  makeCoins(round(L.heap.c*U*DPR));A.heap=heapSprite(L.heap.w,L.heap.h,L.heap.c,gs(),L.heap.n);
  A.perks=PERK.map((p,i)=>sprite(76,94,gs(L.perks[i][2]),p.draw,-3,-2));
  A.plank=sprite(L.W,L.plank.h+24,gs(),drawPlank,0,-22);A.ban=L.ban.map((b,i)=>null);for(let i=0;i<3;i++)bakeBan(i);
  bakeBg();bakeGrain()}
// ---------- the still plate: paper, burst, moon, sand
function bakeBg(){const c=g0;c.setTransform(U*DPR,0,0,U*DPR,0,0);const{W,H,moon:m,sea}=L;c.fillStyle=BONE;c.fillRect(0,0,W,H);
  // the light behind her: broad cut rays, lighter paper on paper
  const p=new Path2D(),n=30;for(let i=0;i<n;i++){const a=(i+.5)/n*TAU,w=TAU/n*.27;p.moveTo(m.x+cos(a)*m.r*.9,m.y+sin(a)*m.r*.9);p.lineTo(m.x+cos(a-w)*2200,m.y+sin(a-w)*2200);p.lineTo(m.x+cos(a+w)*2200,m.y+sin(a+w)*2200);p.closePath()}
  c.fillStyle=PALE;c.fill(p);
  const k=L.land?1.7:1;c.lineWidth=1.3*k;c.strokeStyle=DUSK;for(let i=0;i<9;i++){c.beginPath();c.arc(m.x,m.y,m.r+(10+i*i*1.5+i*9)*k,0,TAU);c.stroke()}
  // sand
  c.fillStyle=BONE;c.fillRect(0,sea.f-2,W,H);c.fillStyle=PALE;c.fill(spl(`-20,${sea.f}! ${W*.3},${sea.f+4} ${W*.7},${sea.f+2} ${W+20},${sea.f}! ${W+20},${H}! ${W*.62},${H}! ${W*.2},${sea.f+90*k} ${W*.1},${sea.f+30*k}`));
  const r=rng(77),w=new Path2D(),w2=new Path2D();for(let i=0;i<70;i++){const q=Math.pow(r(),1.6),y=sea.f+6+q*(L.plank.y-sea.f),x=r()*W,l=(16+q*90)*k;wedge(i%4?w:w2,x-l,y,x,y+(r()-.5)*10*k,x+l,y+2,(1+q*4.4)*k,.5)}c.fillStyle=DUSK;c.fill(w);c.fillStyle=DUSK2;c.fill(w2);
  // ribs of a wreck, far off
  const rib=(x,y,s,fl)=>{c.save();c.translate(x,y);c.scale(s*fl,s);const a=new Path2D();for(const[bx,h,b]of[[0,96,46],[26,120,54],[54,132,56],[84,124,50],[112,98,40]]){spl(`${bx},4! ${bx-b*.4},${-h*.4} ${bx-b*.2},${-h*.85} ${bx+b*.45},${-h}! ${bx+b*.1},${-h*.8} ${bx-b*.02},${-h*.4} ${bx+10},4!`,true,a)}spl('-30,6! 40,-6 130,-4 176,8! 130,14 20,14',true,a);c.fillStyle=INK;c.fill(a);c.restore()};
  if(L.land){rib(150,sea.f+22,.8,-1)}
  // moon
  c.fillStyle=INK;c.beginPath();c.arc(m.x,m.y,m.r,0,TAU);c.fill();c.save();c.beginPath();c.arc(m.x,m.y,m.r-1,0,TAU);c.clip();c.translate(m.x,m.y);c.scale(m.r/100,m.r/100);
  const maria=new Path2D();spl('-96,-8 -84,-46 -58,-66 -30,-62 -14,-48 -26,-36 -48,-38 -50,-22 -72,-8 -66,10 -84,22',true,maria);spl('22,-92 48,-86 62,-70 52,-62 34,-74',true,maria);spl('58,-10 78,-16 96,2 94,34 76,56 66,46 74,28 62,14',true,maria);
  halftone(c,maria,[-100,-100,100,100],3.1,.42,BONE,(x,y)=>.34+.28*sin(x*.06+y*.05));
  halftone(c,null,[-100,-100,100,100],3.1,.42,BONE,(x,y)=>clamp((hypot(x+16,y+22)-94)/26)*.6);
  c.fillStyle=BONE;c.fill(cut('28,-58 48,-50 62,-34 1.4 .5; 26,-50 44,-42 56,-26 1 .5; 24,-42 38,-35 48,-20 .8 .5; 76,-44 86,-28 90,-14 1.6 .5; 70,-40 80,-26 84,-14 1 .5; -20,-78 -4,-84 12,-82 1.6 .5'));
  c.restore()}
function bakeGrain(){const c=g2,w=ov.width,h=ov.height,T=640,t=document.createElement('canvas');t.width=t.height=T;const x=t.getContext('2d'),im=x.createImageData(T,T),d=im.data,r=rng(3);
  const lo=[];for(let i=0;i<41*41;i++)lo.push(r());const nz=(a,b)=>{const i=floor(a),j=floor(b),f=ease(a-i),e=ease(b-j),v=(p,q)=>lo[(q%40)*41+p%40];return lerp(lerp(v(i,j),v(i+1,j),f),lerp(v(i,j+1),v(i+1,j+1),f),e)};
  for(let j=0;j<T;j++)for(let i=0;i<T;i++){const n=nz(i/16,j/16)*.6+nz(i/T*160%40,j/T*160%40)*.4,k=(j*T+i)*4,a=r();if(a<.004+.075*Math.pow(max(0,n-.42),1.5)*3.2){d[k]=238;d[k+1]=231;d[k+2]=215;d[k+3]=70+r()*110}else if(a>.985){d[k]=70;d[k+1]=50;d[k+2]=30;d[k+3]=26+r()*26}}
  x.putImageData(im,0,0);x.strokeStyle='rgba(90,70,45,.16)';x.lineWidth=.8;for(let i=0;i<70;i++){const X=r()*T,Y=r()*T;x.beginPath();x.moveTo(X,Y);x.quadraticCurveTo(X+r()*14-7,Y+r()*14-7,X+r()*26-13,Y+r()*26-13);x.stroke()}
  c.fillStyle=c.createPattern(t,'repeat');c.fillRect(0,0,w,h)}
function drawPlank(c){const W=L.W,h=L.plank.h,k=L.land?1.6:1;const topP=spl(`-10,-18! ${W*.3},-20 ${W*.7},-17 ${W+10},-19! ${W+10},4! -10,4!`);key(c,topP,BONE,2.5*k,INK);
  const w=new Path2D(),r=rng(12);for(let i=0;i<46;i++){const x=r()*W,y=-15+r()*15,l=(14+r()*60)*k;wedge(w,x-l,y,x,y+(r()-.5)*3,x+l,y,(1+r()*1.5)*k,.5)}c.fillStyle=INK;c.fill(w);
  c.fillStyle=INK;c.fill(spl(`-10,1! ${W*.4},3 ${W*.8},0 ${W+10},2! ${W+10},${h-1}! ${W*.75},${h+1} ${W*.35},${h-2} -10,${h}!`));
  const u=new Path2D();for(let i=0;i<30;i++){const x=r()*W,y=4+r()*(h-8),l=(20+r()*70)*k;if(abs(x-L.price.x)<L.price.s*2.6)continue;wedge(u,x-l,y,x,y+(r()-.5)*5,x+l,y+1,(.8+r()*1)*k,.5)}c.fillStyle='#5b5146';c.fill(u);
  for(const x of[W*.012+3,W-W*.012-5]){c.fillStyle=BONE;c.beginPath();c.arc(x,h*.5,2*k,0,TAU);c.fill()}}
// ---------- cloth bills hung under the plank
function bakeBan(i){const b=L.ban[i],w=S.wares[i],sil=w.sil,k=L.land;const can=S.money>=w.p;
  A.ban[i]=sprite(b.w,b.h,gs(),c=>{const ink=INK;const cloth=spl(`2,0! ${b.w-2},0! ${b.w-1},${b.h*.5} ${b.w-3},${b.h}! ${b.w*.75},${b.h-3} ${b.w*.5},${b.h} ${b.w*.25},${b.h-3} 3,${b.h}! 1,${b.h*.5}`);
    c.fillStyle=sil?DUSK:BONE;c.fill(cloth);if(sil)halftone(c,cloth,[0,0,b.w,b.h],k?6:4,.42,DUSK2,(x,y)=>.75*clamp(1-y/b.h*1.1));
    {const f=new Path2D();for(const[u,w0,hh]of[[.13,.05,.9],[.38,.07,1],[.63,.045,.85],[.86,.07,1]]){const x=b.w*u,w=b.w*w0;spl(`${x},${b.h*(1-hh)}! ${x+w*.3},${b.h*.5} ${x+w},${b.h}! ${x-w*.5},${b.h}! ${x-w*.1},${b.h*.5}`,true,f)}c.fillStyle=sil?DUSK2:'#DED5C1';c.fill(f)}
    c.fillStyle=INK;c.fillRect(2,0,b.w-4,k?4:2.4);
    const N=w.n;
    if(k){c.save();c.translate(16,16);c.scale(1.14,1.14);WARE[w.k](c);c.restore();const x=146;
      txt(c,N,x,52,40,ink,{f:LAB,ls:.6});txt(c,fmt(w.p),x,96,38,sil?ink:RED,{sy:1.1});
      if(!sil){cnt(c,w.c,b.w-18,60,52)}else txt(c,'NEXT',b.w-18,48,24,ink,{f:LAB,a:'right',ls:1.5});
      c.save();c.translate(x,113);handIcon(c,sil?DUSK2:ink);c.restore()}
    else{c.save();c.translate(5,7);c.scale(.47,.47);WARE[w.k](c);c.restore();
      if(!sil)cnt(c,w.c,b.w-8,42,34);else txt(c,'NEXT',b.w-9,30,17,ink,{f:LAB,a:'right',ls:.8});
      txt(c,N,8,75,21,ink,{f:LAB,ls:.2});txt(c,fmt(w.p),8,95,20.5,sil?ink:RED,{sy:1.05});c.save();c.translate(8,102);c.scale(.42,.42);handIcon(c,sil?DUSK2:ink);c.restore()}
  })}
function cnt(c,n,x,y,z){txt(c,String(n),x,y,z,INK,{a:'right',sy:1.18});txt(c,'×',x-measure(c,String(n),z)-z*.08,y-z*.04,z*.72,INK,{a:'right',f:LAB})}
function barRect(i){const b=L.ban[i];return L.land?[146+70,118,b.w-146-70-18,14]:[38,103.5,b.w-46,8]}
function drawBan(c,i,t){const b=L.ban[i],s=A.ban[i],w=S.wares[i],n=L.land?40:26,sw=s.width/n,dw=b.w/n;
  for(let k=0;k<n;k++){const u=k/n,o=(sin(u*3.4+t*1.5+i*2)*1.1+sin(u*6-t*1.9+i)*.5)*(L.land?1.8:1);c.drawImage(s,k*sw,0,sw,s.height,b.x+k*dw,b.y,dw+.6,b.h+o)}
  const[bx,by,bw,bh]=barRect(i),X=b.x+bx,Y=b.y+by;c.fillStyle=INK;c.fillRect(X,Y,bw,bh);c.fillStyle=w.sil?DUSK:PALE;c.fillRect(X+1.6,Y+1.6,bw-3.2,bh-3.2);if(!w.sil){c.fillStyle=goldGrad(c,X,0,X+bw,0);c.fillRect(X+1.6,Y+1.6,(bw-3.2)*w.cy,bh-3.2);c.fillStyle=INK;c.fillRect(X+1.6+(bw-3.2)*w.cy,Y,1.8,bh)}}
// ---------- the held-back sea
const crest=(x,t)=>{const m=L.moon,k=L.land?1:.55,d=(x-m.x)/(m.r*1.05),o=clamp((abs(x-m.x)-m.r*.9)/(m.r*1.3));return L.sea.y-(L.land?26:22)*exp(-d*d)-(L.land?84:40)*o*o*(3-2*o)+sin(x*.012/k+t*.7)*4*k+sin(x*.031/k-t*1.1)*2*k};
function drawSea(c,t){const{W,sea,moon:m}=L,k=L.land?1.75:1;const p=[[-60,sea.f+3,1],[-60,crest(-60,t),1]];let i=0;const ln=new Path2D();
  for(let x=L.land?-70:-40;x<W+40;i++){const st=(L.land?104:56)*(1+.45*sin(i*2.7+.6)),n=exp(-(((x+st/2-m.x)/m.r)**2)),h=st*(.62+.16*sin(i*1.9+1)-n*.14)+sin(t*1.4+i*2.3)*3*k,y=crest(x+st/2,t),X=u=>x+u*st,cu=sin(t*1.1+i)*.03,Y=v=>y-h*v;
    // a claw of water: long back, curled lip, grasping fingers over a hollow
    p.push([X(0),y+6*k,0],[X(.22),Y(.26),0],[X(.42),Y(.66),0],[X(.62),Y(.95),0],[X(.84+cu),Y(1.05),0],[X(1.06+cu),Y(.95),0],[X(1.2+cu),Y(.74),0],[X(1.28+cu),Y(.4),1],[X(1.17+cu),Y(.62),0],[X(1.15+cu),Y(.46),1],[X(1.08+cu),Y(.7),0],[X(1.05+cu),Y(.58),1],[X(.96+cu),Y(.75),0],[X(.8),Y(.7),0],[X(.7),Y(.48),0],[X(.74),Y(.2),0],[X(.92),Y(-.04),0],[X(1.1),y+5*k,0]);
    wedge(ln,X(.06),Y(-.1),X(.4),Y(.34),X(.68),Y(.86),2.8*k,.6);wedge(ln,X(.16),Y(-.2),X(.44),Y(.18),X(.6),Y(.6),2.3*k,.6);wedge(ln,X(.3),Y(-.26),X(.5),Y(.0),X(.58),Y(.34),1.9*k,.6);wedge(ln,X(.72),Y(.92),X(1.0+cu),Y(1.0),X(1.17+cu),Y(.7),2*k,.4);wedge(ln,X(.74),Y(.8),X(.92+cu),Y(.86),X(1.05+cu),Y(.74),1.4*k,.4);x+=st*1.24}
  p.push([W+30,crest(W+30,t),1],[W+30,sea.f+3,1]);const body=spl(p,true,new Path2D(),.42);
  const K=L.land?13:10,N=L.land?26:20;for(let j=0;j<K;j++){const v=((j+1-(t*.16%1))/K);if(v<=.03)continue;const q=Math.pow(v,1.25),up=[],dn=[];
    for(let a=0;a<=N;a++){const x=-10+(W+20)*a/N,y=lerp(crest(x,t)+14*k,sea.f,q)+sin(x*.02/k+j*1.3+t*.5)*3*k*(1-q),th=(.35+1.5*(1-q)*(.5+.5*sin(x*.024/k+j*2.1-t*.4))+.3)*k*min(1,v*8);up.push([x,y-th/2]);dn.push([x,y+th/2])}
    ln.moveTo(up[0][0],up[0][1]);for(const z of up)ln.lineTo(z[0],z[1]);for(const z of dn.reverse())ln.lineTo(z[0],z[1]);ln.closePath()}
  c.lineWidth=2.4*k;c.strokeStyle=BONE;c.stroke(body);c.fillStyle=INK;c.fill(body);c.fillStyle=BONE;c.fill(ln);
  // counterchange: under the water the black Moon burns white
  c.save();c.clip(body);c.beginPath();c.arc(m.x,m.y,m.r,0,TAU);c.clip();c.fillStyle=PALE;c.fillRect(m.x-m.r,m.y-m.r,m.r*2,m.r*2);c.fillStyle=INK;c.fill(ln);c.restore();
  // broken light at the foot
  const f=new Path2D();for(let a=0;a<9;a++){const x=m.x+sin(a*5.1+t*.4)*m.r*.7,y=sea.f-3*k-a*2.6*k;wedge(f,x-18*k,y,x,y+1,x+18*k,y,2.4*k,.5)}c.fillStyle=PALE;c.fill(f);
  // drops going up to her
  const D=(col)=>{c.fillStyle=col;for(let a=0;a<14;a++){const u=((a*.618+t*.07*(1+a%3*.3))%1),x0=m.x+(((a*97)%100)/50-1)*m.r*1.25,y0=crest(x0,t)-12*k,x=lerp(x0,m.x,u*.5),y=y0-u*m.r*.34,r=(1-u)*3*k;c.beginPath();c.moveTo(x,y-r*2.6);c.quadraticCurveTo(x+r*1.2,y,x,y+r);c.quadraticCurveTo(x-r*1.2,y,x,y-r*2.6);c.fill()}};
  D(INK);c.save();c.beginPath();c.arc(m.x,m.y,m.r,0,TAU);c.clip();D(PALE);c.restore()}
// ---------- people
function qAt(u){const p=L.q,n=p.length-1,f=clamp(u)*n,i=min(n-1,floor(f)),t=f-i,g=(a,k)=>p[clamp(a,0,n)][k],cr=k=>{const a=g(i-1,k),b=g(i,k),c=g(i+1,k),d=g(i+2,k);return .5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t*t*t)};return[cr(0),cr(1),max(4,cr(2))]}
const ORDER=[1,0,3,5,2,4,1,3,0,5,4,2];
function drawQueue(c,t){const n=S.crowd-1,sk=L.land?1:.8;for(let i=n-1;i>=0;i--){const u=Math.pow(i/39,.82),[x,y,h]=qAt(u),k=ORDER[i%12],s=h/400,im=A.folk[h>L.q[0][2]*.5?0:h>L.q[0][2]*.2?1:2][k],b=sin(t*1.5+i*1.7);
    c.fillStyle=DUSK;if(h>14){c.beginPath();const a=clamp((x-L.moon.x)/L.moon.r,-.6,.9);c.moveTo(x-h*.13,y);c.lineTo(x+h*.15,y);c.lineTo(x+h*(.2+a*.4),y+h*.24);c.lineTo(x+h*(-.06+a*.4),y+h*.24);c.fill()}
    c.save();c.translate(x,y+abs(b)*-h*.008);c.rotate(b*.018);c.scale(s,s);c.translate(-110,-400);c.drawImage(im,im.ox,im.oy,im.w,im.h);c.restore();
    const ly=y-h*.44,lx=x+h*.27+b*h*.012,r=max(1.1,h*.042);if(k===0||h<40){c.fillStyle=INK;c.beginPath();c.arc(lx,ly,r*1.75,0,TAU);c.fill();c.fillStyle=(i*7+floor(t*5))%9?GOLD[4]:GOLD[3];c.beginPath();c.arc(lx,ly,r*1.05,0,TAU);c.fill()}
    else if(k===0){}}}
function flame(c,x,y,s,t){const w=sin(t*7+x)*1.6+sin(t*13+y),h=17+sin(t*9+x)*2.4;c.save();c.translate(x,y);c.scale(s,s);key(c,spl([[0,2,0],[-6,-3,0],[-4.6+w*.3,-h*.55,0],[w,-h,1],[4.8+w*.3,-h*.5,0],[6,-3,0]]),GOLD[3],2.2,INK);c.fillStyle=PALE;c.fill(spl([[0,1,0],[-2.6,-3,0],[w*.4,-h*.52,1],[2.6,-3,0]]));c.restore()}
// ---------- HUD
function drawLamps(c,t){const l=L.lamps;for(let i=0;i<3;i++){const x=l.x+i*l.gap,a=sin(t*1.3+i*.9)*.05,y=l.y,on=S.lamps[i];c.save();c.translate(x,0);c.rotate(a);const Y=(L.land?34:y-4);c.lineWidth=1.6*l.s;c.strokeStyle=INK;c.beginPath();c.moveTo(0,-10);c.lineTo(0,Y);c.stroke();c.translate(0,Y);c.scale(l.s,l.s);
    key(c,spl('-3,-1! 3,-1! 8,6! 9,9! 7,11 8.5,20 6,27! 8,31! -8,31! -6,27! -8.5,20 -7,11 -9,9! -8,6!'),INK,1.6);
    if(on){c.fillStyle=GOLD[3];c.fill(spl('-5.4,11.6! 5.4,11.6! 6.4,19 4.6,26! -4.6,26! -6.4,19'));c.fillStyle=PALE;const w=sin(t*8+i*3)*.8;c.fill(spl([[0,25,0],[-3,21,0],[w,13,1],[3,21,0]]))}
    else{c.fillStyle=BONE;c.fill(spl('-5.4,11.6! 5.4,11.6! 6.4,19 4.6,26! -4.6,26! -6.4,19'));c.fillStyle=INK;c.fill(cut('0,26 -1,23 1,20 1.6 .4'));c.fill(cut('-4.6,13 -5,19 -3.6,25 1.4 .5'));c.lineWidth=1.3;c.strokeStyle=INK;c.stroke(spl([[1,19,0],[sin(t*1.6)*2,14,0],[2+sin(t*1.6+1)*2,9,0]],false))}
    c.restore()}}
function moneyInto(c,str,m,sz,col,dx=0,dy=0){let x=m.x+dx;for(let i=0;i<str.length;i++){const ch=str[i],w=measure(c,ch,sz);const j=S.bump*sin(i*2.1+S.bump*9)*5;txt(c,ch,x,m.y+dy+j,sz,col,{sy:m.sy});x+=w}}
function drawMoney(c){const m=L.money,str=fmt(S.shown),live=S.bump>.01,key=str+L.W+DPR;if(!live&&A.mk===key){c.drawImage(A.mc,A.mc.ox,A.mc.oy,A.mc.w,A.mc.h);return}
  if(live){A.mk='';paintMoney(c,m,str);return}A.mc=sprite(m.w+40,m.w*.42,gs(),x=>paintMoney(x,m,str),m.x-8,m.y-m.w*.32);A.mk=key;c.drawImage(A.mc,A.mc.ox,A.mc.oy,A.mc.w,A.mc.h)}
function paintMoney(c,m,str){const sz=min(m.w/measure(c,str,100)*100,L.land?160:96),k=L.land?2:1;
  c.save();moneyInto(c,str,m,sz,GOLD[2],3.2*k,3.4*k);moneyInto(c,str,m,sz,GOLD[3],2.2*k,2.4*k);moneyInto(c,str,m,sz,INK);
  c.beginPath();c.arc(L.moon.x,L.moon.y,L.moon.r,0,TAU);c.clip();c.fillStyle=INK;c.fillRect(m.x,m.y-sz*1.05,m.w+20,sz*1.12);moneyInto(c,str,m,sz,GOLD[2],3.2*k,3.4*k);moneyInto(c,str,m,sz,BONE);c.restore()}
function drawSum(c){const s=L.sum;let x=s.x;const parts=[['STALL ',LAB,INK],[fmt(S.stall),NUM,INK],['  ×  ',LAB,INK],['RING ',LAB,RED],[ringOf()<1?'0':String(2**(ringOf()-1)),NUM,RED],['  ×  ',LAB,INK],['CROWD ',LAB,INK],[String(S.crowd),NUM,INK]];for(const[q,f,col]of parts){const z=f===NUM?s.s*1.12:s.s;txt(c,q,x,s.y,z,col,{f,ls:.2});x+=measure(c,q,z,f,.2)}}
function drawToll(c,t){const m=L.moon,k=L.land?1.72:1,a0=-PI*.62,a1=a0-TAU*.62;const R=m.r-9*k;c.lineCap='butt';
  c.lineWidth=2*k;c.strokeStyle=BONE;c.setLineDash([2*k,6*k]);c.beginPath();c.arc(m.x,m.y,R,PI*.98,PI*1.98);c.setLineDash([]);
  const s=PI*.86,e=PI*2.06,p=lerp(s,e,S.paid);c.save();c.beginPath();c.rect(0,L.money.y+3*k,L.W,999);c.clip();c.restore();
  const y=m.y+(L.land?-6:8);txt(c,'THE MOON WANTS',m.x,y-34*k,15.5*k,BONE,{f:LAB,a:'center',ls:.8*k});txt(c,fmt(S.toll),m.x,y,33*k,GOLD[4],{a:'center',sy:1.2});
  const bw=128*k,bx=m.x-bw/2,by=y+9*k,bh=9*k;c.fillStyle=INK;c.fillRect(bx-3*k,by-3*k,bw+6*k,bh+6*k);c.fillStyle=BONE;c.fillRect(bx,by,bw,bh);c.fillStyle=INK;c.fillRect(bx+1.6*k,by+1.6*k,bw-3.2*k,bh-3.2*k);c.fillStyle=goldGrad(c,bx,0,bx+bw,0,sin(t*.7)*.05);c.fillRect(bx+1.6*k,by+1.6*k,(bw-3.2*k)*S.paid,bh-3.2*k);c.fillStyle=INK;for(let i=1;i<12;i++)c.fillRect(bx+bw*i/12-.5*k,by+1.6*k,1*k,bh-3.2*k);
  L.tollBox=[bx-10,y-50*k,bw+20,80*k]}
function drawPrice(c,t){const p=L.price,k=L.land?1.3:1,v=priceOf(ringOf()),str=S.crack>0?'CRACKED':v?fmt(v):'HOLD',z=min(p.s,(L.land?250:138)/measure(c,str,1))*(1+S.pb*.12);txt(c,str,p.x+2*k,p.y+2*k,z,RED,{a:'center',sy:1.12});txt(c,str,p.x,p.y,z,PALE,{a:'center',sy:1.12})}
S.pb=0;
function drawScale(c){ // ring marks etched in the glass, flipping ink for paper as the weather climbs past
  const r=ringOf(),z=23;const all=col=>{for(let i=1;i<=6;i++){const y=RY(i),n=String(2**(i-1));c.lineWidth=3;c.lineCap='butt';c.strokeStyle=i===6?RED:col;if(i!==3){c.beginPath();c.moveTo(-14,y+4);c.quadraticCurveTo(10,y+4,i>4?26:30,y+2.6);c.stroke()}if(i!==r)txt(c,n,59,y+(i===3?-5:8),z,i===6?RED:i===3?GOLD[4]:col,{a:'right'})}};
  const y=RY(max(.12,S.fill))-2;c.save();c.beginPath();c.rect(-80,-340,160,340+y);c.clip();all(INK);c.restore();c.save();c.beginPath();c.rect(-80,y,160,-y);c.clip();all(PALE);c.restore();
  if(r){const y=RY(r)+2,n=String(2**(r-1)),w=n.length>1?46:42;key(c,spl(`69,${y}! 81,${y-20}! ${84+w-20},${y-20}! ${84+w-20},${y+20}! 81,${y+20}!`),PALE,3,INK);txt(c,n,83+(w-20)/2,y+(n.length>1?10:12),n.length>1?28:34,INK,{a:'center'})}}
function drawSpeech(c){const s=L.speech;c.save();const a=clamp(S.speech);txt(c,s.by,s.x+1,s.y-s.lh*1.08,L.land?23:14,GOLD[4],{f:LAB,ls:.6});s.l.forEach((q,i)=>{txt(c,q,s.x,s.y+i*s.lh,s.s,PALE,{})});c.restore()}
// ---------- coins in the air
const fly=[];function burst(n,v){const G=L.g,x=G.ox+14*G.s,y=G.oy+(655-340)*G.s,k=L.land?1.6:1;for(let i=0;i<n;i++){const tx=L.heap.x+L.heap.w*(.15+.7*Math.random()),T=.75+Math.random()*.6,gy=1500*k,ty=L.plank.y-10-Math.random()*L.heap.h*.8;fly.push({x,y,vx:(tx-x)/T,vy:(ty-y)/T-gy*T/2,g:gy,a:Math.random()*12,w:(8+Math.random()*14)*(Math.random()<.5?-1:1),life:T,delay:i*.012,s:.8+Math.random()*.4})}}
function drawFly(c,dt){for(let i=fly.length-1;i>=0;i--){const f=fly[i];if(f.delay>0){f.delay-=dt;continue}f.vy+=f.g*dt;f.x+=f.vx*dt;f.y+=f.vy*dt;f.a+=f.w*dt;f.life-=dt;if(f.life<-.02){fly.splice(i,1);continue}const im=SPIN[((floor(f.a)%12)+12)%12],z=L.heap.c*f.s;c.save();c.translate(f.x,f.y);c.rotate(f.a*.25);c.drawImage(im,-z/2,-z/2,z,z);c.restore()}}
function drawGlints(c,t){const h=L.heap;for(let i=0;i<7;i++){const u=(t*.42+i*.37)%1.6;if(u>.42)continue;const a=sin(u/.42*PI),r=rng(floor((t*.42+i*.37)/1.6)*31+i*7),x=h.x+h.w*(.22+.56*r()),v=abs((x-h.x)/h.w*2-1),y=L.plank.y-4-h.h*(1-v)*r()*.95-2,z=a*(L.land?17:10);c.fillStyle=PALE;c.fill(spl(`${x},${y-z}! ${x+z*.13},${y-z*.13}! ${x+z},${y}! ${x+z*.13},${y+z*.13}! ${x},${y+z}! ${x-z*.13},${y+z*.13}! ${x-z},${y}! ${x-z*.13},${y-z*.13}!`))}}
// ---------- verbs
function release(){if(!S.hold)return;S.hold=false;if(S.crack>0)return;const r=max(1,ringOf()),v=priceOf(r);S.money+=v;S.fill=0;S.flash=1;S.bump=1;S.pb=1;burst(16+r*11,v);S.auto=true;S.autoT=0;
  if(r===3){S.crowd=min(60,S.crowd+1);S.stamp={s:'HONEST',t:1.1,c:GOLD[4]}}else if(r>3){S.crowd=max(1,S.crowd-max(1,round(S.crowd*.12*(r-3))));S.stamp={s:'GREEDY',t:1.1,c:PALE}}else S.stamp={s:'PAID',t:.8,c:PALE}}
function press(){S.touched=true;if(S.crack>0)return;S.hold=true;S.auto=false}
function tapAt(e){const x=e.clientX/U,y=e.clientY/U;for(let i=0;i<3;i++){const b=L.ban[i];if(x>b.x&&x<b.x+b.w&&y>b.y){const w=S.wares[i];S.touched=true;if(S.money>=w.p){S.money-=w.p;w.c++;w.p=round(w.p*1.14/100)*100;S.stall+=[2,9,40][i];if(w.sil){w.sil=0;w.sp=.06}bakeBan(i);S.bump=.6}return true}}
  const b=L.tollBox;if(b&&x>b[0]&&x<b[0]+b[2]&&y>b[1]&&y<b[1]+b[3]){if(S.money>=S.toll){S.touched=true;S.money-=S.toll;S.toll*=4;S.paid=.04;S.bump=1;S.stamp={s:'PAID HER',t:1.2,c:GOLD[4]}}return true}return false}
addEventListener('pointerdown',e=>{if(!tapAt(e))press()});addEventListener('pointerup',release);addEventListener('pointercancel',release);
addEventListener('keydown',e=>{if(e.code==='Space'&&!e.repeat){e.preventDefault();press()}});addEventListener('keyup',e=>{if(e.code==='Space')release()});
addEventListener('contextmenu',e=>e.preventDefault());
// ---------- frame
let last=0,T0=0;const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;const perf={n:0,s:0};
function frame(ms){const t=ms/1000,dt=min(.05,t-last||.016);last=t;const a=performance.now();
  if(S.crack>0){S.crack-=dt;if(S.crack<=0)S.fill=0}
  const f0=S.fill;if(S.hold&&S.crack<=0){S.fill+=dt*1.75;if(S.fill>=7){S.crack=1.3;S.hold=false;S.crowd=max(1,round(S.crowd*.6));S.auto=true;S.autoT=0;S.flash=1;S.stamp={s:'CRACKED',t:1.3,c:PALE}}}
  else if(S.auto&&S.crack<=0){S.autoT+=dt;if(S.autoT>1.6||!S.touched){if(S.fill<4.12)S.fill=min(4.12,S.fill+dt*1.6)}}
  if(floor(S.fill)>floor(f0))S.pb=1;S.pb*=exp(-dt*7);S.bump*=exp(-dt*5);S.flash=max(0,S.flash-dt*11);S.shown+=(S.money-S.shown)*(1-exp(-dt*6));if(abs(S.money-S.shown)<1)S.shown=S.money;
  for(let i=0;i<3;i++){const w=S.wares[i];if(w.sp){w.cy+=dt*w.sp;if(w.cy>=1){w.cy-=1;if(S.touched)S.money+=S.stall*[4,16,60][i]}}}
  stormTick(t,S.fill);dogTick(t);draw(t,dt);perf.n++;perf.s+=performance.now()-a;requestAnimationFrame(frame)}
function draw(t,dt){const c=g,K=U*DPR;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,cv.width,cv.height);c.setTransform(K,0,0,K,0,0);
  const G=L.g,gust=S.hold?.6:S.flash*2;
  drawSea(c,t);drawToll(c,t);drawMoney(c,t);drawSum(c);drawQueue(c,t);
  { const p=L.patron;c.save();c.translate(p.x+sin(t*.9)*1.4,p.y);c.rotate(sin(t*.7)*.008);c.scale(p.s,p.s);c.translate(0,-440);put(c,A.patron);flame(c,183,50,1.25,t);c.restore()}
  c.save();c.translate(G.ox,G.oy);c.scale(G.s,G.s);const br=sin(t*1.1);
  c.save();c.translate(0,G.lift+br*1.6);put(c,A.body);c.save();c.translate(230,250);c.rotate(br*.012+gust*.01);c.translate(-230+br*1.4,-250);drawVanes(c,t,A.vanes,gust);put(c,A.head);c.restore();c.restore();c.restore();
  c.save();c.translate(0,L.plank.y);put(c,A.plank);c.restore();
  // coins, then the glass
  const hs=A.heap;c.drawImage(hs,L.heap.x,L.plank.y-L.heap.h-L.heap.c*.62,hs.w,hs.h);drawGlints(c,t);
  c.save();c.translate(G.ox,G.oy);c.scale(G.s,G.s);
  c.save();c.translate(14,655);if(S.hold&&S.fill>5.2)c.translate(sin(t*70)*1.8*(S.fill-5.2),0);const pop=1+S.pb*.02;c.scale(pop,pop);
  c.save();c.translate(-14,-655);put(c,A.fist);c.restore();
  bottleBack(c);drawStorm(c,max(.12,S.fill),t,sin(t*2.1)*(3+S.pb*9));goldLine(c,t);bottleFront(c);drawScale(c);
  if(S.crack>0){c.save();c.clip(pBottle);c.fillStyle=PALE;const p=new Path2D(),r=rng(8);for(let i=0;i<13;i++){const q=i/13*TAU;blade(boltPts(10,-170,10+cos(q)*230,-170+sin(q)*230,40,r,3),7,1,p)}c.fill(p);c.strokeStyle=RED;c.lineWidth=2;c.stroke(p);c.restore()}
  c.restore();
  // the lead and the thing on it
  c.lineCap='round';const lead=spl([[-118,604,1],[-106,592+br,0],[-104,574,0],[-114,556+sin(t*9)*2,0],[-122,546,1]],false),dx=sin(t*7)*2,dy=-88;c.lineWidth=9;c.strokeStyle=INK;
  const rope=spl([[-122,602,1],[-112+dx,584,0],[-114+dx,560,0],[-128+dx*2,524+br*2,1]],false);c.stroke(rope);c.lineWidth=4.4;c.strokeStyle=GOLD[3];c.stroke(rope);
  c.save();c.translate(0,655);drawDog(c);c.restore();c.restore();
  if(!A.sp){const q=L.speech,l=L.land;A.sp=sprite(l?400:150,l?300:170,gs(),drawSpeech,q.x-6,q.y-q.lh*2.1)}put(c,A.sp);
  c.fillStyle=INK;c.fillRect(0,L.plank.y+L.plank.h-2,L.W,L.H);for(let i=0;i<3;i++)drawBan(c,i,t);
  drawPrice(c,t);L.perks.forEach(([x,y,s],i)=>{const im=A.perks[i];c.save();c.translate(x+35*s,y);c.rotate(sin(t*1.2+i*1.4)*.06+S.bump*sin(t*30+i)*.2);c.scale(s,s);c.translate(-35,0);put(c,im);c.fillStyle=GOLD[4];c.beginPath();c.arc(35,0,3,0,TAU);c.fill();c.restore();if(L.land)txt(c,['THE PARADE','STAINED GLASS','THE GOOD ONE','CALL IT'][i],x+74*s,y+40,21,BONE,{f:LAB,ls:.6})});
  drawLamps(c,t);drawFly(c,dt);
  if(S.stamp){const s=S.stamp;s.t-=dt;if(s.t<=0)S.stamp=null;else{const a=min(1,s.t*4),k=1+max(0,s.t-.9)*2.2;c.save();c.translate(L.g.ox+14*G.s,L.g.oy+250*G.s);c.rotate(-.1);c.scale(k,k);c.globalAlpha=a;const z=L.land?84:46;txt(c,s.s,2,2,z,RED,{a:'center',w:4,kc:INK,sy:1.15});txt(c,s.s,0,0,z,s.c,{a:'center',sy:1.15});c.restore()}}
  const neg=S.flash>.45&&!calm?'invert(1) hue-rotate(180deg) saturate(3)':'';if(bg.style.filter!==neg)bg.style.filter=cv.style.filter=neg}
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(layout,120)});
Promise.all([document.fonts.load('900 20px "Slab"','48,'),document.fonts.load('900 20px "Label"','AB')]).then(()=>{layout();if(q.has('hold'))setTimeout(press,300);requestAnimationFrame(frame)});

