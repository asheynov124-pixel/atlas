// GRANDMOTHER LEES, cellar-keeper. A tiny bent head, one huge lens, and the crooked cabinet she wears like a shell.
// Local units: (0,0) is the bottom right corner on a phone, plank top y=0, she faces left. Red knitting runs on to x=+450 for wide screens.
// draw(c,t,{mood,talk,gust,layer,calm}): layer 'back' stands behind the plank, 'front' is the wool that spills over it; none = both, cut off at y=0.
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, hypot, exp, round, clamp, lerp, rng, spl, cut, wedge, key, halftone, sprite, put } from '../ink.js';
const fill=(c,col,p)=>{c.fillStyle=col;c.fill(typeof p==='string'?spl(p):p)}, gouge=(c,col,s)=>{c.fillStyle=col;c.fill(cut(s))};
const lin=(p,path=new Path2D())=>{p.forEach((q,i)=>i?path.lineTo(q[0],q[1]):path.moveTo(q[0],q[1]));path.closePath();return path};
// ---------- the cabinet: three chests that do not agree. quads TL TR BR BL
const CH={
 A:[[-264,-372],[-2,-404],[6,-238],[-246,-204]],
 B:[[-290,-486],[-70,-520],[-44,-402],[-270,-372]],
 C:[[-318,-572],[-156,-606],[-130,-516],[-304,-486]]};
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
 cat(c){key(c,spl('-26,16! -26,-6 -23,-14 -24,-30! -13,-20 0,-21 11,-19 22,-28! 22,-12 26,-2 27,16!'),INK,2.6);gouge(c,BONE,'-17,-7 -11,-2 -5,-7 2.8 .5; 5,-7 11,-2 17,-7 2.8 .5; -20,-24 -18,-18 -14,-16 2 .5; 20,-23 18,-17 14,-15 2 .5; -8,4 -20,2 -30,4 1.4 .4; -8,7 -20,8 -29,11 1.4 .4; 8,4 20,2 30,4 1.4 .4; 8,7 20,8 29,11 1.4 .4');fill(c,RED,'-3,0! 3,0! 0,4!')},
 hand(c){key(c,spl('-20,16! -22,2 -20,-8 -16,-9 -13,-2! -12,-13 -8,-16 -4,-12 -4,-2! -2,-15 3,-17 6,-12 5,-1! 8,-11 13,-12 15,-7 13,4! 18,2 22,6 18,12 12,16!'),PALE,2.4,INK);gouge(c,INK,'-17,-3 -17,2 -17,8 1.8 .5; -8,-9 -8,-3 -9,4 1.8 .5; 2,-10 1,-3 0,4 1.8 .5; 11,-6 9,0 8,6 1.8 .5')},
 foot(c){key(c,spl('-15,18! -14,0 -16,-20 -20,-32! -8,-36 4,-35 10,-30! 9,-18 10,-8 22,-6 34,-9 38,-2 32,6 14,8 8,18!'),RED,2.6,INK);fill(c,INK,'-20,-32! -8,-36 4,-35 10,-30! 10,-22 0,-26 -10,-25 -18,-23!');gouge(c,INK,'-12,-16 -4,-18 6,-16 2.4 .5; -12,-9 -4,-11 6,-9 2.4 .5; 22,-6 25,0 22,7 2.4 .5');fill(c,PALE,'29,-9! 37,-7 38,-1 32,2 27,-2')},
 wool(c){const p=spl('-22,14! -26,0 -20,-13 -6,-18 10,-17 22,-9 26,4 22,14!');key(c,p,RED,2.6,INK);gouge(c,INK,'-22,4 -12,-10 6,-15 2.4 .5; -18,12 -4,-6 18,-9 2.4 .5; -6,12 6,0 24,0 2.4 .5; -12,-14 0,-4 6,12 2 .5')},
 moth(c){key(c,spl('0,8! -6,2 -22,8 -30,-4 -26,-16 -12,-14 -3,-5! -5,-14 -10,-20! -3,-15 0,-8! 3,-15 10,-20! 5,-14 3,-5! 12,-14 26,-16 30,-4 22,8 6,2'),PALE,2.4,INK);gouge(c,INK,'-24,-10 -16,-8 -8,-2 2.6 .4; -24,-1 -16,0 -8,2 2.6 .4; 24,-10 16,-8 8,-2 2.6 .4; 24,-1 16,0 8,2 2.6 .4; 0,-7 0,0 0,8 3.4 .5')},
 wind(c){}};
function drawer(c,d,a,F,L,t=0){ // a: 0 shut .. 1 out. F = front sprite, L = life sprite
  const q=d.q,o=a*17,s=a*7,top=[q[0],q[1],[q[1][0]+s-a*3,q[1][1]+o],[q[0][0]-s-a*3,q[0][1]+o]];
  if(a>.02){fill(c,INK,lin([[q[0][0]-1,q[0][1]-1],[q[1][0]+1,q[1][1]-1],top[2],top[3]]));
    c.strokeStyle=BONE;c.lineWidth=1.8;c.beginPath();c.moveTo(...q[0]);c.lineTo(...top[3]);c.moveTo(...q[1]);c.lineTo(...top[2]);c.stroke();
    if(L){c.save();c.beginPath();c.rect(-440,-700,500,700);c.translate(d.c[0]-a*3,q[0][1]*.5+q[1][1]*.5+o+(1-a)*22);c.rotate(d.an+(d.live?sin(t*2.1+d.i)*.05:0));put(c,L);c.restore()}
    if(d.life==='wind'&&a>.3){const w=new Path2D();for(let i=0;i<3;i++){const u=(t*.5+i*.33)%1,x=d.c[0]+sin(i*3+t)*9,y=q[0][1]*.5+q[1][1]*.5+o-u*26;wedge(w,x-12,y+3,x-2,y-9,x+11,y-2,3*(1-u)*a,.4)}c.fillStyle=BONE;c.fill(w)}}
  c.save();c.translate(d.c[0]-a*3,d.c[1]+o);const k=1+a*(14/d.w);c.scale(k,k);c.translate(-d.c[0],-d.c[1]);put(c,F);c.restore()}
const D=DR.map(([ch,u0,v0,u1,v1,f,open,life],i)=>{const q=sub(CH[ch],u0,v0,u1,v1);return{i,q,f,life,live:typeof open==='string',a:typeof open==='string'?0:open,c:cen(q),w:hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]),an:Math.atan2(q[1][1]-q[0][1],q[1][0]-q[0][0])}});
const LIVE=D.filter(d=>d.live);
const frontSprite=(d,s)=>sprite(d.w+24,abs(d.q[3][1]-d.q[0][1])+60,s,c=>front(c,d.q,d.f,d.i+1),d.q[0][0]-12,min(d.q[0][1],d.q[1][1])-14);
const lifeSprite=(k,s)=>sprite(90,70,s,LIFE[k],-45,-44);

function cabinet(c,s){
  // silhouette first: carcass, cornices, claw feet, all one black thing
  const box=(q,o=0)=>lin([[q[0][0]-o,q[0][1]-o],[q[1][0]+o,q[1][1]-o],[q[2][0]+o,q[2][1]+o],[q[3][0]-o,q[3][1]+o]]);
  const all=new Path2D();const{A,B,C}=CH;
  all.addPath(box(A,4));all.addPath(box(B,4));all.addPath(box(C,3));
  const corn=(q,h,e)=>spl(`${q[0][0]-e},${q[0][1]-h}! ${(q[0][0]+q[1][0])/2},${(q[0][1]+q[1][1])/2-h-1} ${q[1][0]+e},${q[1][1]-h}! ${q[1][0]+e+3},${q[1][1]-h*.3} ${q[1][0]+2},${q[1][1]+4}! ${q[0][0]-2},${q[0][1]+4}! ${q[0][0]-e-3},${q[0][1]-h*.3}`);
  all.addPath(corn(A,9,11));all.addPath(corn(B,9,10));all.addPath(corn(C,8,10));
  // side of each chest, going back
  const side=lin([[-2,-404],[34,-392],[40,-246],[6,-238]]),side2=lin([[-70,-520],[-42,-508],[-18,-402],[-44,-402]]),side3=lin([[-156,-606],[-134,-596],[-110,-514],[-130,-516]]);
  for(const p of[side,side2,side3])all.addPath(p);
  // broken pediment, a scroll each way, an urn that is not an urn
  all.addPath(spl('-322,-582! -318,-606 -296,-620 -276,-616 -268,-602 -278,-592 -290,-598! -284,-586 -262,-588 -250,-598! -248,-616 -240,-622 -230,-618 -226,-602! -212,-604 -204,-618 -210,-628 -222,-626! -214,-640 -194,-640 -178,-628 -160,-614!'));
  // feet
  all.addPath(spl('-250,-206! -218,-212! -216,-196 -226,-182 -222,-170 -234,-160 -252,-164 -254,-172! -244,-172 -240,-182 -248,-192'));
  all.addPath(spl('-22,-238! 14,-242! 18,-226 12,-212 20,-200 10,-188 -10,-190 -14,-198! -2,-200 -2,-212 -14,-222'));
  c.lineJoin='round';c.lineWidth=9;c.strokeStyle=BONE;c.stroke(all);c.fillStyle=INK;c.fill(all);
  halftone(c,side,[-4,-406,42,-236],6,.42,BONE,(x,y)=>.16+clamp((x-4)/40)*.4);halftone(c,side2,[-72,-522,-16,-400],6,.42,BONE,(x,y)=>.42);halftone(c,side3,[-158,-608,-108,-512],5,.42,BONE,(x,y)=>.42);
  c.lineWidth=2.4;c.strokeStyle=BONE;for(const q of[A,B,C]){c.beginPath();c.moveTo(q[1][0],q[1][1]);c.lineTo(q[2][0],q[2][1]);c.stroke()}
  gouge(c,BONE,`-272,-377 -150,-396 6,-412 3.4 .5; -298,-491 -190,-512 -66,-527 3.2 .5; -326,-577 -250,-596 -152,-612 3 .5; -240,-207 -120,-222 0,-240 3 .5;
    -312,-590 -308,-606 -292,-612 3 .5; -284,-608 -278,-606 -278,-600 2.4 .5; -214,-634 -198,-634 -184,-626 3 .5; -238,-616 -240,-608 -238,-600 2.6 .5;
    -244,-196 -236,-184 -232,-170 2.4 .5; -4,-228 4,-214 8,-198 2.4 .5`);
  // the door of the top chest is a stopped clock
  const k=sub(C,.06,.16,.39,.91),kp=lin(k),[kx,ky]=cen(k);key(c,kp,INK,2.2);c.save();c.translate(kx,ky);c.rotate(-.2);key(c,spl('-21,1 -19,-13 -8,-22 5,-22 18,-14 22,0 17,15 5,22 -9,21 -19,13'),PALE,0);
  c.fillStyle=INK;for(let i=0;i<12;i++){c.save();c.rotate(i*TAU/12);c.fillRect(-.9,-19,1.8,i%3?3:5.6);c.restore()}c.fill(spl('-2,3! -1.4,-13! 0,-16! 1.4,-13! 2,3!'));c.fill(spl('2,-2! 11,5! 12,8! 9,7! 0,2!'));c.beginPath();c.arc(0,0,2.8,0,TAU);c.fill();c.restore();
  // bottles put by on the ledge, older to the right
  const bot=(x,y,h,r,f)=>{c.save();c.translate(x,y);c.rotate(r);c.scale(h/46,h/46);key(c,spl('-5,-46! 5,-46! 5,-34 13,-27 15,-18 14,-2! 12,0! -12,0! -14,-2! -15,-18 -13,-27 -5,-34'),INK,3);fill(c,f,'-10,-18! -4,-20 4,-16 10,-19! 10,-4! -10,-4!');gouge(c,BONE,'-9,-24 -6,-28 -3,-33 2 .5');fill(c,DUSK2,'-5.6,-50! 5.6,-50! 4.6,-43! -4.6,-43!');c.restore()};
  bot(-138,-523,44,-.13,BONE);bot(-112,-527,36,-.1,RED);bot(-90,-529,52,-.2,BONE);bot(-24,-415,42,-.1,RED);
  // dust and one long web
  c.strokeStyle=BONE;c.lineWidth=1;
  for(const d of D)if(!d.live){const F=frontSprite(d,s);drawer(c,d,d.a,F,d.life&&lifeSprite(d.life,s))}
  else{fill(c,INK,lin(d.q))}
}
// ---------- the knitting: one red mass
const KNIT='-376,-74! -350,-68 -326,-68 -302,-76! -300,-52 -284,-38 -262,-46 -246,-84 -236,-140 -214,-180 -166,-196 -80,-204 40,-208 170,-190 300,-142 402,-76 456,10! -386,10! -392,-22 -380,-46';
const topY=x=>x<-214?-180:x<40?lerp(-186,-208,clamp((x+214)/254)):x<170?lerp(-208,-190,(x-40)/130):x<300?lerp(-190,-142,(x-170)/130):lerp(-142,-76,(x-300)/102);
function knitting(c){
  const p=spl(KNIT);c.lineJoin='round';c.lineWidth=9;c.strokeStyle=BONE;c.stroke(p);c.save();c.translate(-3,2.5);fill(c,RED,p);c.restore();
  c.save();c.clip(p);
  halftone(c,p,[-260,-216,460,10],8,.42,INK,(x,y)=>max(clamp(1-(y-topY(x))/46)*1.0,clamp((x-320)/160)*.7,clamp((-196-x)/40)*clamp((y+190)/60)*.8,clamp((y+20)/40)*.5));
  // a band of pattern: moons and teeth, every stitch a V
  const st=(x,y,w,h,col,r=0)=>{c.save();c.translate(x,y);c.rotate(r);c.fillStyle=col;c.beginPath();c.moveTo(-w,-h);c.quadraticCurveTo(-w*.2,-h*.5,0,h);c.quadraticCurveTo(w*.2,-h*.5,w,-h);c.lineTo(w*.92,h*.1);c.quadraticCurveTo(w*.3,h*.6,0,h*1.9);c.quadraticCurveTo(-w*.3,h*.6,-w*.92,h*.1);c.closePath();c.fill();c.restore()};
  const PAT=['x...x...','xx.x.x.x','..x...x.','.xxx.xxx','..x...x.','xx.x.x.x','x...x...'];
  // falling strip under the needles, stitches turning with the cloth
  const cx=v=>lerp(-339,-343,v),wd=v=>lerp(33,40,v);
  for(let j=0;j<10;j++){const v=j/9,y=lerp(-66,2,v);for(let i=-4;i<=4;i++){const x=cx(v)+i*wd(v)/4.4;const on=PAT[j%7][(i+8)%8]==='x';st(x,y,3.9,3.4,on?PALE:INK,i*.02);if(!on){}}}
  c.fillStyle=INK;c.fill(cut('-300,-70 -292,-30 -300,4 9 .4; -386,-20 -376,-44 -374,-70 5 .5; -268,-40 -280,-18 -284,6 8 .5; -244,-90 -256,-40 -262,6 13 .5; -228,-150 -240,-70 -236,6 9 .5; -206,-176 -222,-90 -212,4 5 .5; 240,-160 300,-90 316,4 11 .5; 330,-120 380,-60 392,6 9 .5'));
  gouge(c,BONE,'-222,-160 -236,-100 -246,-40 3.6 .5; 262,-146 326,-80 344,4 4 .5');
  // hem of pattern along the bottom edge on wide screens and phone alike
  c.restore()}
// ---------- the old lady under it
const BODY='-250,-236! -276,-236 -300,-226 -318,-206 -326,-176 -330,-140 -326,-110 -340,-88 -330,-60! -300,-50 -280,-20 -276,10! -190,10! -196,-120 -214,-214!';
function body(c){const p=spl(BODY);key(c,p,INK,4.5);
  gouge(c,BONE,'-306,-206 -314,-170 -312,-130 4 .5; -290,-216 -300,-170 -298,-116 4 .5; -270,-222 -284,-170 -280,-100 4 .5; -300,-104 -292,-70 -272,-40 3.4 .5; -252,-214 -262,-160 -262,-90 3.6 .5; -236,-206 -244,-150 -250,-84 3 .5');
  // the strap that holds the house on
  const st=spl('-262,-244! -290,-226 -304,-190 -300,-150 -280,-128! -270,-134! -286,-156 -288,-186 -276,-216 -248,-232!');key(c,st,RED,2.6);c.fillStyle=GOLD[3];c.fill(spl('-306,-186! -286,-190! -284,-174! -304,-170!'));c.fillStyle=INK;c.fill(spl('-301,-182! -291,-184! -289,-178! -299,-175!'));}
// near arm and far arm, hands riding on the needles
const HAND='-26,2 -24,-8 -14,-15 -2,-17 10,-13 20,-10! 24,4 18,14! 6,12 0,17 -8,12! -12,17 -19,13 -17,7! -24,9';
function handA(c){key(c,spl('-20,-60! 4,-56 26,-34 34,-8 24,14! 14,10 8,-4 -6,-16 -26,-26!'),INK,3.4);gouge(c,BONE,'-8,-50 14,-34 22,-8 3.4 .5; -14,-40 4,-28 14,-6 2.8 .5')}
function handNear(c){key(c,spl(HAND),PALE,2.6,INK);gouge(c,INK,'-18,-4 -10,-2 -4,4 2.4 .5; -12,-10 -4,-7 3,0 2.4 .5; -4,-13 5,-9 10,-2 2.4 .5; 14,-8 18,0 14,9 2 .5')}
function needle(c){c.lineCap='round';c.lineWidth=8;c.strokeStyle=INK;c.beginPath();c.moveTo(-64,0);c.lineTo(58,0);c.stroke();c.lineWidth=4;c.strokeStyle=PALE;c.stroke();c.beginPath();c.arc(62,0,7.5,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(62,0,4.6,0,TAU);c.fillStyle=RED;c.fill()}
// ---------- head. pivot at the neck (-296,-196)
const FACE='-300,-238! -330,-250 -358,-240 -372,-222 -378,-204 -388,-190 -402,-176 -410,-162 -404,-153 -390,-153 -376,-160!';
const JAW=['-376,-160! -372,-153 -378,-148 -390,-144 -395,-134 -388,-124 -372,-121 -350,-128 -328,-142 -306,-168 -296,-206! -330,-210','-376,-161! -370,-152 -372,-144 -384,-138 -390,-128 -384,-117 -367,-113 -346,-121 -326,-138 -306,-166 -296,-206! -330,-210','-376,-162! -366,-150 -364,-138 -376,-130 -382,-119 -376,-108 -360,-105 -342,-114 -324,-134 -306,-164 -296,-206! -330,-210'];
function head(c,m,j){
  // bun with a needle through it
  key(c,spl('-300,-250! -290,-262 -272,-264 -260,-252 -262,-236 -276,-228 -292,-232'),PALE,2.6,INK);gouge(c,INK,'-294,-244 -280,-256 -266,-250 2.6 .5; -292,-236 -278,-244 -264,-242 2.4 .5');
  const jaw=spl(JAW[j]),f=spl(FACE+' -340,-180 -300,-190');
  c.lineJoin='round';c.lineWidth=6;c.strokeStyle=INK;c.stroke(jaw);c.stroke(f);
  if(j||m==='laugh')fill(c,RED2,'-384,-160! -360,-164 -346,-150 -352,-134! -372,-134 -380,-142');
  fill(c,PALE,jaw);if(j||m==='laugh')fill(c,RED2,j>1?'-376,-160! -360,-160 -346,-146! -352,-132 -366,-130 -374,-140!':'-376,-160! -360,-159 -346,-150! -354,-140 -368,-138 -374,-146!');fill(c,PALE,f);
  // mouth with nothing in it, and four hundred years
  if(!j&&m!=='laugh')gouge(c,INK,m==='sour'?'-378,-157 -362,-152 -348,-138 5 .3; -372,-160 -368,-152 -372,-146 2.2 .5; -364,-160 -361,-152 -364,-144 2.2 .5':m==='pleased'?'-380,-152 -362,-150 -346,-166 4.4 .4; -348,-172 -340,-164 -344,-154 2.4 .5':'-380,-156 -364,-152 -350,-152 4.4 .4');
  gouge(c,INK,'-400,-160 -394,-163 -388,-158 2.6 .5; -388,-134 -378,-129 -366,-130 2.4 .5; -344,-152 -336,-144 -340,-132 2.4 .5; -334,-158 -324,-150 -324,-140 2.6 .5; -326,-166 -314,-160 -312,-150 2.6 .5; -396,-176 -390,-172 -388,-168 1.8 .5');
  // thin hair scraped back hard
  fill(c,PALE,'-364,-232! -340,-254 -312,-254 -292,-240 -284,-218 -294,-196! -304,-190 -312,-206 -330,-226!');c.lineWidth=2.6;c.strokeStyle=INK;c.stroke(spl('-364,-232! -340,-254 -312,-254 -292,-240 -284,-218 -294,-196!',false));
  gouge(c,INK,'-356,-236 -330,-248 -298,-240 2.6 .5; -346,-234 -320,-238 -290,-226 2.6 .5; -336,-228 -312,-228 -290,-214 2.6 .5; -322,-220 -306,-216 -293,-204 2.4 .5');
  key(c,spl('-316,-196 -306,-204 -296,-198 -296,-184 -304,-172 -311,-176! -308,-186'),PALE,2,INK);gouge(c,INK,'-310,-194 -302,-196 -302,-184 2.4 .5')}
// the lens: an eye made of tree rings. lid 0 open .. 1 shut
const LX=-350,LY=-204,LR=37;
function lensGlass(c){c.save();c.beginPath();c.arc(LX,LY,LR+5,0,TAU);c.fillStyle=INK;c.fill();c.restore();
  // brass arm to the temple
  c.lineCap='round';c.lineWidth=7;c.strokeStyle=INK;c.beginPath();c.moveTo(LX+30,LY-22);c.quadraticCurveTo(-306,-236,-300,-206);c.stroke();c.lineWidth=3;c.strokeStyle=GOLD[3];c.stroke();
  c.beginPath();c.arc(LX,LY,LR,0,TAU);c.fillStyle=PALE;c.fill()}
function rings(c){c.save();c.translate(LX,LY);c.fillStyle=INK;const r=rng(11);
  for(let i=0;i<6;i++){const R=11+i*4.6,p=[];for(let k=0;k<11;k++){const a=k/11*TAU,q=R*(1+.07*sin(a*2+i*.8)+.05*(r()-.5));p.push([cos(a)*q,sin(a)*q*.97,0])}c.lineWidth=[2.6,1.2,1.9,1.1,1.7,1.1][i];c.strokeStyle=INK;c.stroke(spl(p))}
  gouge(c,INK,'10,4 22,10 34,16 2.6 .5');c.restore()}
function rim(c){c.beginPath();c.arc(LX,LY,LR,0,TAU);c.lineWidth=7.5;c.strokeStyle=INK;c.stroke();c.lineWidth=5;c.strokeStyle=GOLD[2];c.stroke();c.lineWidth=2;c.strokeStyle=GOLD[4];c.stroke();gouge(c,PALE,`${LX-26},${LY+4} ${LX-24},${LY-16} ${LX-8},${LY-26} 4 .5`)}
function ball(c){const p=spl('-26,-22 -20,-40 -4,-48 14,-44 25,-30 25,-12 12,2 -8,3 -22,-6');key(c,p,RED,4,INK);c.save();c.clip(p);gouge(c,INK,'-26,-16 -10,-38 16,-46 3.6 .5; -22,-6 0,-30 26,-32 3.6 .5; -10,2 8,-14 28,-18 3.4 .5; -20,-38 -8,-20 -8,4 3 .5; -8,-46 6,-26 6,4 3 .5');gouge(c,PALE,'-18,-26 -10,-36 0,-41 3 .5');c.restore()}
// ---------- plates and acting
const A={s:0}, M={m:'idle',t:-9}, MOODS=['idle','pleased','sour','laugh'], ok=m=>MOODS.includes(m)?m:'idle';
function bake(s){if(A.s===s)return;A.s=s;A.cab=sprite(390,520,s,c=>cabinet(c,s),-336,-650);A.knit=sprite(870,232,s,knitting,-404,-220);A.body=sprite(180,260,s,body,-352,-248);
  A.front=LIVE.map(d=>frontSprite(d,s));A.life=LIVE.map(d=>lifeSprite(d.life,s));A.head={};for(const m of MOODS)A.head[m]=[0,1,2].map(j=>sprite(170,170,s,c=>head(c,m,j),-416,-270));
  A.glass=sprite(120,100,s,lensGlass,-400,-252);A.ring=sprite(90,90,s,rings,-395,-249);A.rim=sprite(90,90,s,rim,-395,-249);
  A.arm=sprite(80,90,s,handA,-36,-68);A.hand=sprite(62,46,s,handNear,-32,-22);A.needle=sprite(146,20,s,needle,-70,-10);A.ball=sprite(64,64,s,ball,-32,-54)}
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
    const hy=m==='sour'?-3:m==='pleased'?1:0;c.save();c.translate(-296,-190);c.rotate(-nap*.2+br*.014+kick*.05+(m==='laugh'?.1+lau*.035:m==='sour'?.05:m==='pleased'?-.03:0));c.translate(296,190+hy+nap*5);
    put(c,A.head[m][j]);put(c,A.glass);
    let lid=.36+.05*sin(t*.7);const bl=t%4.3;if(bl<.3)lid=max(lid,1-abs(bl-.15)/.15);lid=lerp(lid,1,ease2(nap));if(m==='sour')lid=.2;if(m==='pleased')lid=.12;
    c.save();c.beginPath();c.arc(LX,LY,LR-1,0,TAU);c.clip();
    if(m==='laugh'){}else{const look=m==='sour'?[-9,3]:[sin(t*.37)*5-5,4+sin(t*.53)*3],k=m==='sour'?.86:m==='pleased'?1.16:1;c.save();c.translate(LX+look[0],LY+look[1]);c.scale(k,k);c.translate(-LX,-LY);put(c,A.ring);const pu=(m==='sour'?4:9)+sin(t*1.7)*.6;c.beginPath();c.ellipse(LX,LY,pu,pu*1.04,0,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(LX-pu*.35,LY-pu*.4,pu*.28,0,TAU);c.fillStyle=PALE;c.fill();c.restore()}
    lids(c,m,lid,lau);c.restore();put(c,A.rim);c.restore();
    put(c,A.knit);
    // needles: click, click, rest
    const beat=m==='sour'?0:m==='laugh'?lau*.5:(floor(t*.23)%3===2||nap>.3?0:sin(t12*11)),X=-339,Y=-84;
    const n1=.42+beat*.09+(m==='sour'?-.25:0),n2=PI-.36-beat*.1+(m==='sour'?.25:0);
    c.save();c.translate(-300,-86);c.rotate(beat*.04);put(c,A.arm);c.restore();
    c.save();c.translate(X-8,Y+2);c.rotate(n2);put(c,A.needle);c.restore();c.save();c.translate(X+6,Y+2);c.rotate(-n1);put(c,A.needle);c.restore();
    // live loops on the needle
    c.lineWidth=5.4;c.strokeStyle=INK;c.beginPath();for(let i=0;i<7;i++){const x=X-28+i*9.4;c.moveTo(x,Y+16);c.quadraticCurveTo(x-1,Y-7-3*sin(i*1.3),x+6,Y+16)}c.stroke();c.lineWidth=3;c.strokeStyle=RED;c.stroke();
    c.save();c.translate(X+34,Y-8+beat*2);c.rotate(-.35+beat*.08);put(c,A.hand);c.restore();
    c.save();c.translate(X-42,Y-2-beat*2);c.scale(-1,1);c.rotate(-.2-beat*.08);put(c,A.hand);c.restore()}
  if(layer!=='back'){const roll=calm?0:sin(t*.5)*.14+kick*.4,x=-418+roll*14;c.lineCap='round';const y=spl([[x+8,-30,1],[-392,-58+sin(t*2)*2,0],[-378,-66,0],[-366,-78,1]],false);c.lineWidth=7;c.strokeStyle=INK;c.stroke(y);c.lineWidth=3;c.strokeStyle=RED;c.stroke(y);c.save();c.translate(x,-4);c.translate(0,-22);c.rotate(roll);c.translate(0,22);put(c,A.ball);c.restore()}
  c.restore()}
const ease2=q=>q*q*(3-2*q);
function lids(c,m,lid,lau){c.save();c.translate(LX,LY);const R=LR;
  if(m==='laugh'){fill(c,DUSK,'-40,-40! 40,-40! 40,40! -40,40!');gouge(c,INK,`-32,10 -2,${-18+lau*2} 30,8 8 .5; -30,16 -36,20 -38,24 3 .3; -20,8 -24,14 -26,20 3 .3; 22,6 26,12 28,18 3 .3; -26,-8 0,-26 24,-10 2.6 .5; -20,-20 0,-34 18,-22 2.2 .5; -18,22 0,14 20,20 2.4 .5`);c.restore();return}
  const y=lerp(-R-4,R*.42,lid),b=m==='pleased'?-6:12;fill(c,DUSK,`-44,-44! 44,-44! 44,${y}! 20,${y+b*.7} 0,${y+b} -20,${y+b*.7} -44,${y}!`);
  c.fillStyle=INK;const p=new Path2D();wedge(p,-40,y+1,0,y+b*2+1,40,y+1,m==='sour'?9:7,.5);for(let i=0;i<5;i++){const x=-26+i*12,yy=y+b*(1-x*x/1300)+3;wedge(p,x,yy,x-3,yy+5,x-7,yy+9,3,.2)}
  for(let i=0;i<3;i++)wedge(p,-32+i*3,y-7-i*7,0,y-7-i*7+b*1.3,32-i*3,y-7-i*7,2,.5);c.fill(p);
  if(m==='pleased')fill(c,DUSK,'-44,44! -44,16! -22,10 0,8 22,11 44,18! 44,44!'),gouge(c,INK,'-38,17 0,4 38,19 5 .5; -26,24 0,16 24,25 2.2 .5');
  c.restore()}
// a dish of light hung off the prow, for reading by
function lamp(c,t,g){const x=-322,y=-566,sw=sin(t*1.3)*.07+g*.12*sin(t*6);c.save();c.translate(x,y);c.rotate(sw);c.lineCap='round';c.lineWidth=6;c.strokeStyle=BONE;c.beginPath();c.moveTo(0,0);c.lineTo(0,150);c.stroke();c.lineWidth=2.4;c.strokeStyle=INK;c.stroke();
  c.translate(0,150);c.beginPath();c.moveTo(0,0);c.lineTo(-20,34);c.moveTo(0,0);c.lineTo(20,34);c.lineWidth=6;c.strokeStyle=BONE;c.stroke();c.lineWidth=2.4;c.strokeStyle=INK;c.stroke();
  const f=1+.12*sin(floor(t*12)*2.3),k=sin(floor(t*12)*1.7)*2;c.save();c.translate(0,34);c.scale(1,f);key(c,spl(`0,0! -9,-6 -10,-16 -3,-24 ${k},-36! 6,-24 11,-15 8,-5`),GOLD[3],2.6,INK);fill(c,GOLD[5],`0,-2! -4,-7 -3,-13 ${k*.5},-20! 5,-12 4,-6`);c.restore();
  key(c,spl('-28,32! 0,36 28,32! 22,46 10,52 0,54 -10,52 -22,46'),INK,3);gouge(c,BONE,'-18,40 -8,46 4,47 2.6 .5');c.restore()}
function bust(c,m='idle'){c.save();c.beginPath();c.rect(0,0,200,200);c.clip();c.scale(.74,.74);c.translate(420,384);const s=A.s;const T=sprite(390,520,2,q=>cabinet(q,2),-336,-650);put(c,T);for(const d of LIVE)drawer(c,d,0,frontSprite(d,2));body(c);portrait(c,ok(m));c.restore()}
function portrait(c,m){head(c,m,m==='laugh'?1:0);lensGlass(c);c.save();c.beginPath();c.arc(LX,LY,LR-1,0,TAU);c.clip();if(m!=='laugh'){c.save();c.translate(-4,5);rings(c);c.beginPath();c.arc(LX,LY,9,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(LX-3,LY-4,2.6,0,TAU);c.fillStyle=PALE;c.fill();c.restore()}lids(c,m,m==='sour'?.2:m==='pleased'?.12:.36,0);c.restore();rim(c)}
function drawSmall(c,m='idle'){c.save();c.scale(.66,.66);c.translate(414,272);key(c,spl('-300,-262! -262,-262 -262,-128! -290,-120 -310,-150 -318,-200'),INK,0);portrait(c,ok(m));c.restore()}
export default { id:'lees', w:440, h:650, right:450, bake, draw, bust, drawSmall,
  speech:{ x:-186, y:-160, w:180, h:150, col:PALE, by:GOLD[4] }, wide:{ x:-150, y:-160, w:440, h:150, col:PALE, by:GOLD[4] } };
