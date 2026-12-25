// GRANDMOTHER LEES, cellar-keeper. A tiny bent head, one huge lens, and the crooked cabinet she wears like a shell.
// Local units: (0,0) is the bottom right corner on a phone, plank top y=0, she faces left. Red knitting runs on to x=+450 for wide screens.
// draw(c,t,{mood,talk,gust,layer,calm}): layer 'back' stands behind the plank, 'front' is the wool that spills over it; none = both, cut off at y=0.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, hypot, exp, round, clamp, lerp, rng, spl, cut, wedge, key, halftone, sprite, put } from '../ink.js';
const fill=(c,col,p)=>{c.fillStyle=col;c.fill(typeof p==='string'?spl(p):p)}, gouge=(c,col,s)=>{c.fillStyle=col;c.fill(cut(s))};
const lin=(p,path=new Path2D())=>{p.forEach((q,i)=>i?path.lineTo(q[0],q[1]):path.moveTo(q[0],q[1]));path.closePath();return path};
// ---------- the cabinet: three chests that do not agree. quads TL TR BR BL
const CH={
 A:[[-260,-372],[16,-402],[6,-244],[-264,-212]],
 B:[[-318,-470],[-92,-522],[-52,-402],[-286,-368]],
 C:[[-366,-536],[-212,-598],[-172,-506],[-328,-462]]};
const ang=q=>Math.atan2(q[1][1]-q[0][1],q[1][0]-q[0][0]);
const at=(q,u,v)=>{const b=sin(v*PI)*3,x=lerp(lerp(q[0][0],q[1][0],u),lerp(q[3][0],q[2][0],u),v),y=lerp(lerp(q[0][1],q[1][1],u),lerp(q[3][1],q[2][1],u),v);return[x+(u-.5)*b*2,y+sin(u*PI)*2.4]};
const sub=(q,u0,v0,u1,v1)=>[at(q,u0,v0),at(q,u1,v0),at(q,u1,v1),at(q,u0,v1)];
// chest, u0 v0 u1 v1, face (k ink, b bone, r red), how far it stands open, what lives in it
const DR=[
 ['A',.05,.08,.45,.33,'k',0],['A',.5,.08,.95,.33,'b',.9,'cat'],
 ['A',.05,.39,.27,.64,'b',0],['A',.32,.39,.62,.64,'k','L1','wind'],['A',.67,.39,.95,.64,'k',0],
 ['A',.05,.7,.6,.94,'k',0],['A',.65,.7,.95,.94,'b','L4','wool'],
 ['B',.05,.12,.33,.5,'k','L2','hand'],['B',.38,.12,.64,.5,'b',0],['B',.69,.12,.95,.5,'k',0],
 ['B',.05,.58,.3,.93,'b',0],['B',.35,.58,.95,.93,'k',.55,'foot'],
 ['C',.45,.16,.94,.48,'k',0],['C',.45,.57,.94,.91,'b','L3','moth']];
const cen=q=>[(q[0][0]+q[1][0]+q[2][0]+q[3][0])/4,(q[0][1]+q[1][1]+q[2][1]+q[3][1])/4];
function front(c,q,f,seed){ // one drawer front, drawn where it is when shut
  const p=lin(q),r=rng(seed*7+3),[cx,cy]=cen(q),w=hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]),an=Math.atan2(q[1][1]-q[0][1],q[1][0]-q[0][0]);
  key(c,p,f==='b'?PALE:f==='r'?RED:INK,2.6,f==='b'?INK:BONE);if(f==='b'){c.lineWidth=2.2;c.strokeStyle=BONE;}
  c.save();c.clip(p);const g=new Path2D(),n=f==='b'?7:5;
  for(let i=0;i<n;i++){const v=(i+.3+r()*.5)/n,u=r()*.4,a=lerp(q[0][1],q[3][1],v),x0=lerp(q[0][0],q[3][0],v)+w*u-6,L=w*(.35+r()*.5),dy=Math.tan(an);wedge(g,x0,a+dy*w*u,x0+L*.5,a+dy*(w*u+L*.5)+(r()-.5)*7,x0+L,a+dy*(w*u+L),(f==='b'?1.6:2)+r()*1.6,.3+r()*.4)}
  c.fillStyle=f==='b'?INK:BONE;c.fill(g);
  if(f==='b')halftone(c,p,[q[0][0]-4,min(q[0][1],q[1][1])-4,q[2][0]+6,max(q[2][1],q[3][1])+4],4.2,.42,DUSK2,(x,y)=>clamp((x-cx)/w*1.4+(y-cy)/60)*.7);
  c.restore();
  const kn=(x,y)=>{c.beginPath();c.arc(x,y,7.2,0,TAU);c.fillStyle=f==='b'?PALE:INK;c.fill();c.beginPath();c.arc(x,y,5,0,TAU);c.fillStyle=f==='b'?INK:PALE;c.fill();c.beginPath();c.arc(x-1.4,y-1.6,1.5,0,TAU);c.fillStyle=f==='b'?PALE:INK;c.fill()};
  if(w>92){kn(lerp(q[0][0],q[1][0],.22),cy-Math.tan(-an)*-w*.28);kn(lerp(q[0][0],q[1][0],.78),cy+Math.tan(an)*w*.28)}else kn(cx,cy)}
// things that live in drawers, standing on (0,0), about 40 wide
const LIFE={
 cat(c){key(c,spl('-26,16! -26,-6 -23,-14 -24,-30! -13,-20 0,-21 11,-19 22,-28! 22,-12 26,-2 27,16!'),RED,2.6,INK);gouge(c,BONE,'-17,-7 -11,-2 -5,-7 2.8 .5; 5,-7 11,-2 17,-7 2.8 .5; -20,-24 -18,-18 -14,-16 2 .5; 20,-23 18,-17 14,-15 2 .5; -8,4 -20,2 -30,4 1.4 .4; -8,7 -20,8 -29,11 1.4 .4; 8,4 20,2 30,4 1.4 .4; 8,7 20,8 29,11 1.4 .4');fill(c,INK,'-3,0! 3,0! 0,4!')},
 hand(c){key(c,spl('-20,16! -22,2 -20,-8 -16,-9 -13,-2! -12,-13 -8,-16 -4,-12 -4,-2! -2,-15 3,-17 6,-12 5,-1! 8,-11 13,-12 15,-7 13,4! 18,2 22,6 18,12 12,16!'),PALE,2.4,INK);gouge(c,INK,'-17,-3 -17,2 -17,8 1.8 .5; -8,-9 -8,-3 -9,4 1.8 .5; 2,-10 1,-3 0,4 1.8 .5; 11,-6 9,0 8,6 1.8 .5')},
 foot(c){key(c,spl('-15,18! -14,0 -16,-20 -20,-32! -8,-36 4,-35 10,-30! 9,-18 10,-8 22,-6 34,-9 38,-2 32,6 14,8 8,18!'),RED,2.6,INK);fill(c,INK,'-20,-32! -8,-36 4,-35 10,-30! 10,-22 0,-26 -10,-25 -18,-23!');gouge(c,INK,'-12,-16 -4,-18 6,-16 2.4 .5; -12,-9 -4,-11 6,-9 2.4 .5; 22,-6 25,0 22,7 2.4 .5');fill(c,PALE,'29,-9! 37,-7 38,-1 32,2 27,-2')},
 wool(c){const p=spl('-22,14! -26,0 -20,-13 -6,-18 10,-17 22,-9 26,4 22,14!');key(c,p,RED,2.6,INK);gouge(c,INK,'-22,4 -12,-10 6,-15 2.4 .5; -18,12 -4,-6 18,-9 2.4 .5; -6,12 6,0 24,0 2.4 .5; -12,-14 0,-4 6,12 2 .5')},
 moth(c){key(c,spl('0,8! -6,2 -22,8 -30,-4 -26,-16 -12,-14 -3,-5! -5,-14 -10,-20! -3,-15 0,-8! 3,-15 10,-20! 5,-14 3,-5! 12,-14 26,-16 30,-4 22,8 6,2'),PALE,2.4,INK);gouge(c,INK,'-24,-10 -16,-8 -8,-2 2.6 .4; -24,-1 -16,0 -8,2 2.6 .4; 24,-10 16,-8 8,-2 2.6 .4; 24,-1 16,0 8,2 2.6 .4; 0,-7 0,0 0,8 3.4 .5')},
 wind(c){}};
function drawer(c,d,a,F,L,t=0){ // a: 0 shut .. 1 out. F = front sprite, L = life sprite
  const q=d.q,o=a*17,s=a*7,top=[q[0],q[1],[q[1][0]+s-a*3,q[1][1]+o],[q[0][0]-s-a*3,q[0][1]+o]];
  if(a>.02){fill(c,INK,lin([[q[0][0]-1,q[0][1]-1],[q[1][0]+1,q[1][1]-1],top[2],top[3]]));
    c.strokeStyle=BONE;c.lineWidth=1.8;c.beginPath();c.moveTo(...q[0]);c.lineTo(...top[3]);c.moveTo(...q[1]);c.lineTo(...top[2]);c.stroke();
    if(L){c.save();c.beginPath();c.rect(-440,-700,500,700);c.translate(d.c[0]-a*3,q[0][1]*.5+q[1][1]*.5+o+(1-a)*26-9);c.rotate(d.an+(d.live?sin(t*2.1+d.i)*.05:0));put(c,L);c.restore()}
    if(d.life==='wind'&&a>.3){const w=new Path2D();for(let i=0;i<3;i++){const u=(t*.5+i*.33)%1,x=d.c[0]+sin(i*3+t)*9,y=q[0][1]*.5+q[1][1]*.5+o-u*26;wedge(w,x-12,y+3,x-2,y-9,x+11,y-2,3*(1-u)*a,.4)}c.fillStyle=BONE;c.fill(w)}}
  c.save();c.translate(d.c[0]-a*3,d.c[1]+o);const k=1+a*(14/d.w);c.scale(k,k);c.translate(-d.c[0],-d.c[1]);put(c,F);c.restore()}
const D=DR.map(([ch,u0,v0,u1,v1,f,open,life],i)=>{const q=sub(CH[ch],u0,v0,u1,v1);return{i,q,f,life,live:typeof open==='string',a:typeof open==='string'?0:open,c:cen(q),w:hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]),an:Math.atan2(q[1][1]-q[0][1],q[1][0]-q[0][0])}});
const LIVE=D.filter(d=>d.live);
const frontSprite=(d,s)=>sprite(d.w+24,abs(d.q[3][1]-d.q[0][1])+60,s,c=>front(c,d.q,d.f,d.i+1),d.q[0][0]-12,min(d.q[0][1],d.q[1][1])-14);
const lifeSprite=(k,s)=>sprite(90,70,s,LIFE[k],-45,-44);

function cabinet(c,s){
  // silhouette first: carcass, cornices, claw feet, all one black thing
  const box=(q,o=0)=>lin([[q[0][0]-o,q[0][1]-o],[q[1][0]+o,q[1][1]-o],[q[2][0]+o,q[2][1]+o],[q[3][0]-o,q[3][1]+o]]);
  const all=new Path2D(),{A,B,C}=CH,F=(x,y,r,f)=>{c.save();c.translate(x,y);c.rotate(r);f(c);c.restore()},M=(x,y,r)=>new DOMMatrix().translate(x,y).rotate(r*180/PI);
  all.addPath(box(A,4));all.addPath(box(B,4));all.addPath(box(C,3));
  const corn=(q,h,e)=>spl(`${q[0][0]-e},${q[0][1]-h}! ${(q[0][0]+q[1][0])/2},${(q[0][1]+q[1][1])/2-h-1} ${q[1][0]+e},${q[1][1]-h}! ${q[1][0]+e+3},${q[1][1]-h*.3} ${q[1][0]+2},${q[1][1]+4}! ${q[0][0]-2},${q[0][1]+4}! ${q[0][0]-e-3},${q[0][1]-h*.3}`);
  all.addPath(corn(A,9,11));all.addPath(corn(B,9,10));all.addPath(corn(C,8,10));
  const back=(q,w)=>lin([q[1],[q[1][0]+w,q[1][1]+w*.36],[q[2][0]+w,q[2][1]-w*.2],q[2]]),S=[back(A,34),back(B,30),back(C,24)];for(const p of S)all.addPath(p);
  // broken pediment: a scroll each way, an urn that is not an urn. drawn level, then tipped with the top chest
  const pc=[C[0][0],C[0][1],ang(C)],ped=spl('-6,-10! -8,-34 8,-52 30,-54 42,-42 36,-30 24,-32! 30,-22 50,-20 62,-24! 58,-36 62,-50 70,-60 78,-50 82,-36 79,-24! 96,-22 110,-34 106,-46 94,-46! 100,-62 122,-66 142,-54 158,-34 172,-10!');
  all.addPath(ped,M(...pc));
  // claw feet, the near one gripping
  const f1=spl('-6,-2! 34,-2! 36,12 24,24 28,34 14,44 -6,42 -10,32! 2,32 6,24 -4,14'),f2=spl('-30,-4! 6,-4! 10,10 2,24 12,34 2,46 -18,46 -24,38! -10,34 -10,24 -22,12');
  all.addPath(f1,M(A[3][0],A[3][1],-.1));all.addPath(f2,M(A[2][0],A[2][1],-.1));
  c.lineJoin='round';c.lineWidth=9;c.strokeStyle=BONE;c.stroke(all);c.fillStyle=INK;c.fill(all);
  S.forEach((p,i)=>{const q=[A,B,C][i],x=q[1][0];halftone(c,p,[x-4,q[1][1]-4,q[2][0]+40,q[2][1]+6],6,.42,BONE,()=>.42)});
  c.lineWidth=2.4;c.strokeStyle=BONE;for(const q of[A,B,C]){c.beginPath();c.moveTo(q[1][0],q[1][1]);c.lineTo(q[2][0],q[2][1]);c.stroke()}
  for(const q of[A,B,C]){const p=new Path2D();wedge(p,q[0][0]-7,q[0][1]-4,(q[0][0]+q[1][0])/2,(q[0][1]+q[1][1])/2-6,q[1][0]+8,q[1][1]-5,3.2,.5);wedge(p,q[3][0]+4,q[3][1]-1,(q[3][0]+q[2][0])/2,(q[3][1]+q[2][1])/2-2,q[2][0]-4,q[2][1]-2,2.4,.5);c.fillStyle=BONE;c.fill(p)}
  F(...pc,c=>gouge(c,BONE,'-1,-18 2,-38 20,-46 3 .5; 18,-44 32,-46 32,-38 2.4 .5; 104,-56 124,-58 144,-44 3 .5; 66,-50 64,-40 68,-30 2.6 .5; 120,-34 136,-38 152,-22 2.4 .5; 6,-16 20,-14 40,-15 2 .5; 112,-14 130,-18 156,-14 2 .5'));
  F(A[3][0],A[3][1],-.1,c=>gouge(c,BONE,'2,6 16,18 18,38 2.6 .5; 14,4 26,12 30,10 2 .5'));F(A[2][0],A[2][1],-.1,c=>gouge(c,BONE,'-20,4 -4,18 -8,42 2.6 .5'));
  // the door of the top chest is a stopped clock
  const k=sub(C,.06,.16,.39,.91),kp=lin(k),[kx,ky]=cen(k);key(c,kp,INK,2.2);c.save();c.translate(kx,ky);c.rotate(ang(C));c.scale(.92,.92);key(c,spl('-21,1 -19,-13 -8,-22 5,-22 18,-14 22,0 17,15 5,22 -9,21 -19,13'),PALE,0);
  c.fillStyle=INK;for(let i=0;i<12;i++){c.save();c.rotate(i*TAU/12);c.fillRect(-.9,-19,1.8,i%3?3:5.6);c.restore()}c.fill(spl('-2,3! -1.4,-13! 0,-16! 1.4,-13! 2,3!'));c.fill(spl('2,-2! 11,5! 12,8! 9,7! 0,2!'));c.beginPath();c.arc(0,0,2.8,0,TAU);c.fill();c.restore();
  // bottles put by on the ledge, older to the right
  const bot=(x,y,h,r,f)=>{c.save();c.translate(x,y);c.rotate(r);c.scale(h/46,h/46);key(c,spl('-5,-46! 5,-46! 5,-34 13,-27 15,-18 14,-2! 12,0! -12,0! -14,-2! -15,-18 -13,-27 -5,-34'),INK,3);fill(c,f,'-10,-18! -4,-20 4,-16 10,-19! 10,-4! -10,-4!');gouge(c,BONE,'-9,-24 -6,-28 -3,-33 2 .5');fill(c,DUSK2,'-5.6,-50! 5.6,-50! 4.6,-43! -4.6,-43!');c.restore()};
  const an=ang(B),L=(u,h,f,r=0)=>{const[x,y]=at(B,u,0);bot(x,y-7,h,an+r,f)};L(.6,46,BONE,.04);L(.74,38,RED,-.05);L(.89,56,BONE,.03);bot(A[1][0]-30,A[1][1]-4,50,-.02,RED);
  for(const d of D)if(!d.live){const F=frontSprite(d,s);drawer(c,d,d.a,F,d.life&&lifeSprite(d.life,s))}
  else{fill(c,INK,lin(d.q))}
}
// ---------- the knitting: one red mass
const KNIT='-376,-74! -350,-66 -326,-66 -302,-76! -300,-52 -284,-38 -264,-46 -248,-84 -238,-150 -222,-202 -180,-222 -80,-232 40,-234 170,-214 300,-160 402,-86 456,10! -386,10! -392,-22 -380,-46';
const topY=x=>x<-222?-202:x<-180?lerp(-202,-222,(x+222)/42):x<40?lerp(-222,-234,(x+180)/220):x<170?lerp(-234,-214,(x-40)/130):x<300?lerp(-214,-160,(x-170)/130):lerp(-160,-86,(x-300)/102);
const PAT=['x...x...','xx.x.x.x','..x...x.','.xxx.xxx','..x...x.','xx.x.x.x','x...x...'];
// one stitch: a fat V. tone is made of these instead of dots
const vee=(p,x,y,w,h,r=0)=>{const a=cos(r),b=sin(r),m=(u,v)=>[x+u*a-v*b,y+u*b+v*a],M=(u,v)=>p.lineTo(...m(u,v)),Q=(u,v,s,t)=>p.quadraticCurveTo(...m(u,v),...m(s,t));p.moveTo(...m(-w,-h));Q(-w*.2,-h*.5,0,h);Q(w*.2,-h*.5,w,-h);M(w*.92,h*.1);Q(w*.3,h*.6,0,h*1.9);Q(-w*.3,h*.6,-w*.92,h*.1);p.closePath()};
function knitting(c){
  const p=spl(KNIT);c.lineJoin='round';c.lineWidth=9;c.strokeStyle=BONE;c.stroke(p);c.save();c.translate(-3,2.5);fill(c,RED,p);c.restore();
  c.save();c.clip(p);const ink=new Path2D(),bone=new Path2D();
  for(let i=0;i<72;i++){const x=-236+i*9.6,ty=topY(x),sl=(topY(x+5)-topY(x-5))/10;for(let j=0;j<34;j++){const y=ty+3+j*7.4,d=y-ty;if(y>14)break;
    const f=max(clamp(1.25-d/40),clamp((x-330)/110),clamp((-196-x)/34)*.95,clamp((y+34)/36)*.8);
    if(j>1&&j<7&&x>-214){const on=PAT[j][(i+800)%8]==='x';if(on){vee(bone,x,y,4.6,3.7,sl);continue}}
    if(f>.03){const k=Math.sqrt(min(1,f));vee(ink,x,y,4.7*k,3.8*k,sl)}}}
  // the strip coming off the needles
  for(let j=0;j<11;j++){const v=j/10,y=lerp(-62,8,v),w=lerp(33,42,v);for(let i=-4;i<=4;i++)vee(PAT[j%7][(i+8)%8]==='x'?bone:ink,lerp(-339,-344,v)+i*w/4.4,y,3.9,3.3,i*.02)}
  c.fillStyle=INK;c.fill(ink);c.fillStyle=PALE;c.fill(bone);
  c.fillStyle=INK;c.fill(cut('-300,-70 -292,-30 -300,4 9 .4; -386,-20 -376,-44 -374,-70 5 .5; -268,-40 -280,-18 -284,6 8 .5; -248,-90 -258,-40 -262,6 13 .5; -234,-160 -244,-70 -238,6 10 .5; 250,-170 300,-90 316,4 11 .5; 340,-120 384,-60 396,6 9 .5'));
  gouge(c,BONE,'-228,-170 -240,-100 -250,-40 3.6 .5; 272,-152 330,-80 346,4 4 .5');
  c.restore()}
// ---------- the old lady under it
const BODY='-196,-236! -240,-246 -276,-244 -302,-230 -318,-208 -326,-176 -330,-140 -326,-110 -340,-88 -330,-60! -300,-50 -280,-20 -276,10! -180,10! -186,-120!';
function body(c){const p=spl(BODY);key(c,p,INK,4.5);
  gouge(c,BONE,'-306,-206 -314,-170 -312,-130 4 .5; -290,-216 -300,-170 -298,-116 4 .5; -270,-222 -284,-170 -280,-100 4 .5; -300,-104 -292,-70 -272,-40 3.4 .5; -252,-214 -262,-160 -262,-90 3.6 .5; -236,-206 -244,-150 -250,-84 3 .5');
  // the strap that holds the house on
  const st=spl('-254,-250! -286,-232 -303,-192 -299,-150 -280,-126! -269,-133! -285,-156 -287,-186 -274,-214 -240,-236!');key(c,st,RED,2.6);c.fillStyle=GOLD[3];c.fill(spl('-306,-186! -286,-190! -284,-174! -304,-170!'));c.fillStyle=INK;c.fill(spl('-301,-182! -291,-184! -289,-178! -299,-175!'));}
// near arm and far arm, hands riding on the needles
const HAND='32,-13! 18,-17 6,-21 -8,-20 -22,-15 -33,-6 -34,0 -27,1 -14,-5! -23,3 -25,10 -18,13 -7,5! -13,14 -11,21 -4,19 3,9! 1,18 5,23 11,19 15,9! 24,9 32,7!';
function handA(c){key(c,spl('-20,-60! 4,-56 26,-34 34,-8 24,14! 14,10 8,-4 -6,-16 -26,-26!'),INK,3.4);gouge(c,BONE,'-8,-50 14,-34 22,-8 3.4 .5; -14,-40 4,-28 14,-6 2.8 .5')}
function farArm(c){key(c,spl('-276,-132! -306,-118 -334,-96 -346,-84! -350,-70 -340,-60 -326,-62! -304,-78 -276,-92!'),INK,3.4);gouge(c,BONE,'-288,-118 -314,-102 -336,-82 3 .5; -340,-82 -344,-74 -340,-65 2.6 .5')}
function handNear(c){key(c,spl(HAND),PALE,2.6,INK);gouge(c,INK,'28,-6 14,-12 -2,-14 2.6 .5; 28,-1 14,-5 2,-6 2.4 .5; 28,3 18,1 8,2 2 .5; -12,-15 -10,-11 -14,-8 2.2 .5; -24,-9 -22,-6 -25,-3 1.8 .5; -15,3 -13,6 -16,9 1.8 .5; -5,10 -3,13 -6,16 1.6 .5; 6,12 8,15 6,18 1.6 .5');
  key(c,spl('14,-8 2,-10 -10,-4 -18,4 -14,9 -6,4 6,2 16,2'),PALE,2.2,INK);gouge(c,INK,'-15,4 -12,3 -10,5 1.6 .5; 0,-6 3,-3 1,0 1.6 .5')}
function needle(c){c.lineCap='round';c.lineWidth=8;c.strokeStyle=INK;c.beginPath();c.moveTo(-84,0);c.lineTo(62,0);c.stroke();c.lineWidth=4;c.strokeStyle=PALE;c.stroke();c.beginPath();c.arc(66,0,8,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(66,0,5,0,TAU);c.fillStyle=RED;c.fill()}
// ---------- head. pivot at the neck (-296,-196)
const FACE='-300,-246! -328,-264 -362,-256 -384,-232 -391,-206 -400,-188 -413,-170 -423,-150 -417,-139! -411,-146 -400,-150 -386,-157!';
const JAW=[0,10,22].map(d=>`-386,-157! -379,-151 ${-383+d*.3},${-145+d} ${-396+d*.3},${-138+d} ${-408+d*.4},${-125+d} ${-412+d*.5},${-111+d} ${-402+d*.5},${-105+d} ${-380+d*.4},${-108+d*.9} -352,${-119+d*.7} -326,${-140+d*.4} -306,-168 -296,-206! -330,-210`);
function head(c,m,j){
  // bun with a needle through it
  key(c,spl('-302,-256! -292,-270 -274,-273 -260,-261 -261,-243 -275,-233 -293,-238'),PALE,2.6,INK);gouge(c,INK,'-296,-250 -282,-264 -267,-258 2.6 .5; -294,-242 -280,-252 -265,-249 2.4 .5; -286,-238 -276,-242 -266,-241 2 .5');
  c.lineCap='round';c.lineWidth=5.5;c.strokeStyle=INK;c.beginPath();c.moveTo(-296,-280);c.lineTo(-250,-230);c.stroke();c.lineWidth=2.2;c.strokeStyle=GOLD[3];c.beginPath();c.moveTo(-296,-280);c.lineTo(-288,-271);c.moveTo(-262,-243);c.lineTo(-250,-230);c.stroke();
  const jaw=spl(JAW[j]),f=spl(FACE+' -340,-176 -300,-190'),d=[0,10,22][j];
  c.lineJoin='round';c.lineWidth=6;c.strokeStyle=INK;c.stroke(jaw);c.stroke(f);fill(c,PALE,jaw);
  if(j){const mo=spl(`-392,-160! -366,-163 -340,-157 -330,-148! -342,${-138+d*.6} -358,${-138+d*.9} -374,${-141+d} -384,${-143+d}! -378,${-150+d*.5}`);fill(c,RED2,mo);c.save();c.clip(mo);fill(c,RED,`-386,${-134+d}! -376,${-146+d*.95} -356,${-149+d*.85} -340,${-142+d*.6} -336,-128!`);c.restore()}
  fill(c,PALE,f);if(j>1)fill(c,PALE,'-364,-160! -355,-160! -356,-147 -362,-146!');
  // a mouth with one thing left in it, and four hundred years
  if(!j)gouge(c,INK,m==='sour'?'-382,-154 -366,-153 -346,-136 6 .3; -376,-159 -372,-151 -377,-145 2.2 .5; -366,-158 -363,-151 -367,-143 2.2 .5; -356,-154 -353,-148 -357,-140 2.2 .5':m==='pleased'?'-383,-151 -362,-146 -338,-166 5.4 .4; -342,-174 -332,-164 -338,-152 2.6 .5':'-383,-153 -366,-148 -344,-150 5 .4; -347,-158 -339,-150 -343,-140 2.4 .5');
  gouge(c,INK,`-416,-148 -408,-154 -399,-151 4 .4; -412,-168 -406,-160 -410,-153 2 .5; ${-404+d*.4},${-121+d} ${-398+d*.4},${-114+d} ${-386+d*.4},${-115+d*.9} 2.6 .4; -378,${-138+d*.8} -372,${-128+d*.8} -360,${-124+d*.7} 2.4 .5;
    -344,-162 -324,-154 -336,${-124+d*.4} 10 .35; -322,-150 -316,-140 -334,${-118+d*.5} 5 .4; -326,-164 -312,-158 -314,-146 3 .5; -352,${-140+d*.4} -344,${-132+d*.5} -346,${-122+d*.6} 2.4 .5; -404,-184 -398,-176 -392,-174 2 .5; -398,-168 -392,-166 -386,-168 2 .5`);
  c.lineWidth=1.3;c.strokeStyle=INK;c.beginPath();c.moveTo(-408+d*.5,-112+d);c.quadraticCurveTo(-416,-108+d,-418,-101+d);c.moveTo(-403+d*.5,-108+d);c.quadraticCurveTo(-408,-102+d,-407,-95+d);c.stroke();
  // thin hair scraped back hard
  fill(c,PALE,'-368,-248! -340,-264 -312,-262 -290,-248 -283,-222 -294,-198! -304,-192 -312,-210 -334,-236!');c.lineWidth=2.6;c.strokeStyle=INK;c.stroke(spl('-368,-248! -340,-264 -312,-262 -290,-248 -283,-222 -294,-198!',false));
  gouge(c,INK,'-358,-250 -330,-259 -298,-248 3 .5; -348,-246 -320,-248 -289,-233 3 .5; -338,-238 -312,-236 -289,-219 2.8 .5; -324,-228 -306,-222 -292,-206 2.6 .5');
  key(c,spl('-318,-198 -307,-208 -295,-202 -294,-186 -302,-168 -306,-158 -313,-162! -310,-180'),PALE,2.2,INK);gouge(c,INK,'-312,-196 -302,-201 -300,-186 3 .5; -308,-184 -303,-186 -304,-176 2 .5');c.beginPath();c.arc(-309,-154,4.4,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(-309,-154,2.8,0,TAU);c.fillStyle=RED;c.fill()}
// the lens: an eye made of tree rings. lid 0 open .. 1 shut
const LX=-353,LY=-208,LR=45;
function lensGlass(c){c.save();c.beginPath();c.arc(LX,LY,LR+5,0,TAU);c.fillStyle=INK;c.fill();c.restore();
  // brass arm to the temple
  c.lineCap='round';c.lineWidth=7;c.strokeStyle=INK;c.beginPath();c.moveTo(LX+40,LY-16);c.quadraticCurveTo(-300,-232,-302,-206);c.stroke();c.lineWidth=3;c.strokeStyle=GOLD[3];c.stroke();
  c.beginPath();c.arc(LX,LY,LR,0,TAU);c.fillStyle=PALE;c.fill()}
function rings(c){c.save();c.translate(LX,LY);c.fillStyle=INK;const r=rng(11);
  for(let i=0;i<6;i++){const R=12+i*5.4,p=[];for(let k=0;k<11;k++){const a=k/11*TAU,q=R*(1+.07*sin(a*2+i*.8)+.05*(r()-.5));p.push([cos(a)*q,sin(a)*q*.97,0])}c.lineWidth=[2.6,1.2,1.9,1.1,1.7,1.1][i];c.strokeStyle=INK;c.stroke(spl(p))}
  gouge(c,INK,'10,4 22,10 34,16 2.6 .5');c.restore()}
function rim(c){c.beginPath();c.arc(LX,LY,LR,0,TAU);c.lineWidth=7.5;c.strokeStyle=INK;c.stroke();c.lineWidth=5;c.strokeStyle=GOLD[2];c.stroke();c.lineWidth=2;c.strokeStyle=GOLD[4];c.stroke();gouge(c,PALE,`${LX-33},${LY+6} ${LX-32},${LY-20} ${LX-12},${LY-33} 5 .5`)}
function ball(c){const p=spl('-26,-22 -20,-40 -4,-48 14,-44 25,-30 25,-12 12,2 -8,3 -22,-6');key(c,p,RED,4,INK);c.save();c.clip(p);gouge(c,INK,'-26,-16 -10,-38 16,-46 3.6 .5; -22,-6 0,-30 26,-32 3.6 .5; -10,2 8,-14 28,-18 3.4 .5; -20,-38 -8,-20 -8,4 3 .5; -8,-46 6,-26 6,4 3 .5');gouge(c,PALE,'-18,-26 -10,-36 0,-41 3 .5');c.restore()}
// ---------- plates and acting
const A={s:0}, M={m:'idle',t:-9}, MOODS=['idle','pleased','sour','laugh'], ok=m=>MOODS.includes(m)?m:'idle';
function bake(s){if(A.s===s)return;A.s=s;A.cab=sprite(450,540,s,c=>cabinet(c,s),-396,-690);A.knit=sprite(870,256,s,knitting,-404,-244);A.body=sprite(180,260,s,body,-352,-248);
  A.front=LIVE.map(d=>frontSprite(d,s));A.life=LIVE.map(d=>lifeSprite(d.life,s));A.head={};for(const m of MOODS)A.head[m]=[0,1,2].map(j=>sprite(196,230,s,c=>head(c,m,j),-436,-290));
  A.glass=sprite(130,112,s,lensGlass,-410,-264);A.ring=sprite(104,104,s,rings,-405,-260);A.rim=sprite(106,106,s,rim,-406,-261);
  A.far=sprite(110,70,s,farArm,-366,-140);A.arm=sprite(80,90,s,handA,-36,-68);A.hand=sprite(76,54,s,handNear,-40,-27);A.needle=sprite(172,20,s,needle,-92,-10);A.ball=sprite(64,64,s,ball,-32,-54)}
const flap=[0,1,0,1,2,1,0,0,1,2,1,0,1,0,0,0];
// slow drawers: each breathes at its own rate; a laugh rattles all of them
const breathe=(i,t)=>{const p=(t*[.21,.16,.13,.18][i%4]+i*.37)%1;return p<.4?.5-.5*cos(p/.4*PI):p<.52?1:p<.9?.5+.5*cos((p-.52)/.38*PI):0};
function draw(c,t,o={}){const{talk=0,gust=0,layer,calm=false}=o,m=ok(o.mood);if(!A.s)bake(c.getTransform().a||2);
  if(M.m!==m){M.m=m;M.t=t}const dt=max(0,t-M.t),kick=calm?0:exp(-dt*6)*sin(dt*20),t12=floor(t*12)/12;
  const br=sin(t*.8),lau=m==='laugh'&&!calm?sin(t12*30):0;
  // she nods off: every eleven seconds or so the head sinks, then catches itself
  const nz=(t%11.5)/11.5,nap=m!=='idle'||talk?0:nz>.62&&nz<.9?clamp((nz-.62)/.22):nz>=.9&&nz<.915?1-(nz-.9)/.015:0;
  const j=talk===true?flap[floor(t*7)%16]:max(clamp(round(talk*2),0,2),m==='laugh'?(lau>0?2:1):0);
  c.save();if(!layer){c.beginPath();c.rect(-520,-760,1100,760);c.clip()}
  if(layer!=='front'){
    c.save();c.translate(-130,-200);c.rotate(br*.006+kick*.012+lau*.006+gust*.01*sin(t*8));c.translate(130,200+br*1.2-abs(lau)*2);put(c,A.cab);
    LIVE.forEach((d,i)=>{let a=breathe(i,t);if(m==='laugh')a=clamp(.55+.45*sin(t12*26+i*2));if(m==='sour')a*=max(0,1-dt*5);drawer(c,d,a,A.front[i],A.life[i],t)});lamp(c,t,gust);c.restore();
    put(c,A.body);
    // head
    const hy=m==='sour'?-3:m==='pleased'?1:0;c.save();c.translate(-296,-190);c.rotate(-nap*.2+br*.014+kick*.05+(m==='laugh'?.1+lau*.035:m==='sour'?.05:m==='pleased'?-.03:0));c.translate(302,170+hy+nap*5);
    put(c,A.head[m][j]);put(c,A.glass);
    let lid=.36+.05*sin(t*.7);const bl=t%4.3;if(bl<.3)lid=max(lid,1-abs(bl-.15)/.15);lid=lerp(lid,1,ease2(nap));if(m==='sour')lid=.2;if(m==='pleased')lid=.12;
    c.save();c.beginPath();c.arc(LX,LY,LR-1,0,TAU);c.clip();
    if(m==='laugh'){}else{const look=m==='sour'?[-9,3]:[sin(t*.37)*5-5,4+sin(t*.53)*3],k=m==='sour'?.86:m==='pleased'?1.16:1;c.save();c.translate(LX+look[0],LY+look[1]);c.scale(k,k);c.translate(-LX,-LY);put(c,A.ring);const pu=(m==='sour'?4.5:11)+sin(t*1.7)*.6;c.beginPath();c.ellipse(LX,LY,pu,pu*1.04,0,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(LX-pu*.35,LY-pu*.4,pu*.28,0,TAU);c.fillStyle=PALE;c.fill();c.restore()}
    lids(c,m,lid,lau);c.restore();put(c,A.rim);c.restore();
    put(c,A.knit);
    // needles: click, click, rest
    const beat=m==='sour'?0:m==='laugh'?lau*.5:(floor(t*.23)%3===2||nap>.3?0:sin(t12*11)),X=-342,Y=-72;
    const n1=.38+beat*.1+(m==='sour'?.42:0),n2=PI-.42-beat*.1-(m==='sour'?.42:0);
    put(c,A.far);c.save();c.translate(-300,-80);c.rotate(beat*.04);put(c,A.arm);c.restore();
    c.save();c.translate(X-8,Y+2);c.rotate(n2);put(c,A.needle);c.restore();c.save();c.translate(X+6,Y+2);c.rotate(n1);put(c,A.needle);c.restore();
    // live loops on the needle
    c.lineWidth=5.4;c.strokeStyle=INK;c.beginPath();for(let i=0;i<7;i++){const x=X-28+i*9.4;c.moveTo(x,Y+15);c.quadraticCurveTo(x-1,Y-9-3*sin(i*1.3),x+6,Y+15)}c.stroke();c.lineWidth=3;c.strokeStyle=RED;c.stroke();
    c.save();c.translate(X-30,Y-3-beat*2);c.scale(.92,.92);c.rotate(.02-beat*.08);put(c,A.hand);c.restore();
    c.save();c.translate(X+37,Y+2+beat*2);c.rotate(-.12+beat*.08);put(c,A.hand);c.restore()}
  if(layer!=='back'){const roll=calm?0:sin(t*.5)*.14+kick*.4,x=-418+roll*14;c.lineCap='round';const y=spl([[x+8,-30,1],[-398,-50+sin(t*2)*2,0],[-388,-56,0],[-372,-66,1]],false);c.lineWidth=7;c.strokeStyle=INK;c.stroke(y);c.lineWidth=3;c.strokeStyle=RED;c.stroke(y);c.save();c.translate(x,-4);c.translate(0,-22);c.rotate(roll);c.translate(0,22);put(c,A.ball);c.restore()}
  c.restore()}
const ease2=q=>q*q*(3-2*q);
function lids(c,m,lid,lau){c.save();c.translate(LX,LY);const R=LR;
  if(m==='laugh'){fill(c,DUSK,'-50,-50! 50,-50! 50,50! -50,50!');gouge(c,INK,`-40,13 -2,${-23+lau*2} 38,10 10 .5; -38,20 -44,26 -46,31 3.6 .3; -26,11 -31,19 -33,26 3.6 .3; 28,9 33,17 35,24 3.6 .3; -34,-10 0,-34 30,-13 3 .5; -26,-26 0,-44 24,-29 2.6 .5; -24,28 0,17 26,25 3 .5; -16,36 0,29 16,35 2.2 .5`);c.restore();return}
  const y=lerp(-R-4,R*.42,lid),b=m==='pleased'?-7:14;fill(c,DUSK,`-52,-52! 52,-52! 52,${y}! 24,${y+b*.7} 0,${y+b} -24,${y+b*.7} -52,${y}!`);
  c.fillStyle=INK;const p=new Path2D();wedge(p,-48,y+1,0,y+b*2+1,48,y+1,m==='sour'?11:8.5,.5);for(let i=0;i<6;i++){const x=-33+i*12,yy=y+b*(1-x*x/1900)+3;wedge(p,x,yy,x-3,yy+6,x-8,yy+11,3.6,.2)}
  for(let i=0;i<4;i++)wedge(p,-40+i*4,y-8-i*8,0,y-8-i*8+b*1.3,40-i*4,y-8-i*8,2.4,.5);c.fill(p);
  if(m==='pleased')fill(c,DUSK,'-54,54! -54,20! -27,12 0,10 27,13 54,22! 54,54!'),gouge(c,INK,'-47,21 0,5 47,23 6 .5; -32,30 0,20 30,31 2.6 .5; -22,37 0,30 20,38 2 .5');
  c.restore()}
// a dish of light hung off the prow, for reading by
function lamp(c,t,g){const x=-372,y=-530,sw=sin(t*1.3)*.07+g*.12*sin(t*6);c.save();c.translate(x,y);c.rotate(sw);c.lineCap='round';c.lineWidth=6;c.strokeStyle=BONE;c.beginPath();c.moveTo(0,0);c.lineTo(0,140);c.stroke();c.lineWidth=2.4;c.strokeStyle=INK;c.stroke();
  c.translate(0,140);c.beginPath();c.moveTo(0,0);c.lineTo(-20,34);c.moveTo(0,0);c.lineTo(20,34);c.lineWidth=6;c.strokeStyle=BONE;c.stroke();c.lineWidth=2.4;c.strokeStyle=INK;c.stroke();
  const f=1+.12*sin(floor(t*12)*2.3),k=sin(floor(t*12)*1.7)*2;c.save();c.translate(0,34);c.scale(1,f);key(c,spl(`0,0! -9,-6 -10,-16 -3,-24 ${k},-36! 6,-24 11,-15 8,-5`),GOLD[3],2.6,INK);fill(c,GOLD[5],`0,-2! -4,-7 -3,-13 ${k*.5},-20! 5,-12 4,-6`);c.restore();
  key(c,spl('-28,32! 0,36 28,32! 22,46 10,52 0,54 -10,52 -22,46'),INK,3);gouge(c,BONE,'-18,40 -8,46 4,47 2.6 .5');c.restore()}
function bust(c,m='idle'){c.save();c.beginPath();c.rect(0,0,200,200);c.clip();c.scale(.5,.5);c.translate(442,510);const T=sprite(450,540,2,q=>cabinet(q,2),-396,-690);put(c,T);for(const d of LIVE)drawer(c,d,0,frontSprite(d,2));body(c);c.translate(6,-20);c.save();portrait(c,ok(m));c.restore();c.translate(-6,20);knitting(c);c.restore()}
function portrait(c,m){head(c,m,m==='laugh'?1:0);lensGlass(c);c.save();c.beginPath();c.arc(LX,LY,LR-1,0,TAU);c.clip();if(m!=='laugh'){c.save();c.translate(-4,5);rings(c);c.beginPath();c.arc(LX,LY,9,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(LX-3,LY-4,2.6,0,TAU);c.fillStyle=PALE;c.fill();c.restore()}lids(c,m,m==='sour'?.2:m==='pleased'?.12:.36,0);c.restore();rim(c)}
function drawSmall(c,m='idle'){c.save();c.scale(.66,.66);c.translate(414,272);key(c,spl('-300,-262! -262,-262 -262,-128! -290,-120 -310,-150 -318,-200'),INK,0);portrait(c,ok(m));c.restore()}
export default { id:'lees', w:440, h:650, right:450, bake, draw, bust, drawSmall,
  speech:{ x:-186, y:-172, w:180, h:144, col:PALE, by:GOLD[4] }, wide:{ x:-160, y:-172, w:430, h:144, col:PALE, by:GOLD[4] } };
