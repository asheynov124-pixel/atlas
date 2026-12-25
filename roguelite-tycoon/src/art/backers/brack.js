// BRACK, storm-catcher. Ported from the approved screen (reference/b_brack.js), cut into moving plates.
// Internal coordinates are the approved ones (plank top y=655, bottle at x=14); local origin = (340,655) = bottom right corner on a phone.
// draw(c,t,{mood,talk,gust,layer,dog,calm}): layer 'back' paints him behind the plank, 'front' the fist, lead and dog; none = both, cut off at y=0.
import { BONE, PALE, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, hypot, exp, round, clamp, lerp, rng, spl, cut, key, halftone, sprite, put } from '../ink.js';
const OX=340, OY=655;
const COAT='206,322! 168,372 128,420 78,462 24,498 -14,528 -40,560 -52,586! -56,622 -50,662! -40,760! 780,760! 772,640 742,520 690,408 612,306 520,232 430,196 352,184 290,196 236,250';
function brackBody(c){
  const coat=spl(COAT);
  c.lineJoin='round';c.lineWidth=9;c.strokeStyle=BONE;c.stroke(coat);
  c.save();c.translate(-3,2.5);c.fillStyle=RED;c.fill(coat);c.restore(); // the red plate, slightly out of register
  // deep overprint: shadow of the head, under-arm, far shoulder
  const sh=new Path2D();
  spl('214,318! 178,360 140,392 100,424! 150,414 200,396 236,372 262,410 300,392 330,330 352,262 330,222! 280,230',true,sh);
  c.fillStyle=INK;c.fill(sh);
  halftone(c,coat,[-60,190,790,760],8,.42,INK,(x,y)=>{
    const a=clamp((x-520)/330)*clamp((y-190)/200)*.95, b=clamp((y-606)/90)*.55*clamp((x-60)/60), n=clamp(1-hypot((x-250)/150,(y-380)/92))*1.1, e=clamp((150-(x*.62+y*1.0-430))/150)*.0;
    return max(a,b,n,e)});
  // sleeve folds and the long back seam: gouges in black
  c.fillStyle=INK;c.save();c.clip(coat);
  c.fill(cut(`150,432 60,492 -34,566 13 .7; 168,452 86,512 0,560 9 .6; -40,640 10,612 92,618 9 .3; -30,606 20,580 86,566 8 .3; 60,640 130,612 236,622 8 .4;
   352,196 470,206 590,318 15 .5; 372,214 480,232 566,318 7 .5; 420,212 540,262 640,398 6 .4; 300,250 330,232 372,226 7 .4;
   640,360 700,470 728,640 16 .5; 610,350 668,470 690,640 9 .5; 330,640 440,604 590,628 10 .5; 390,662 480,632 560,650 7 .5`));
  c.fillStyle=BONE;c.fill(cut(`-30,548 24,506 96,466 4 .5; 366,190 470,204 556,262 4.5 .5; 570,276 650,360 700,440 4 .5`));
  // great collar
  const col=spl('198,352! 214,300 250,250 304,214 366,204! 392,232 388,290 362,352 322,404 274,440! 262,404 236,376');
  key(c,col,INK,0);
  c.fillStyle=RED;c.fill(spl('286,412! 330,364 358,304 366,250 354,226! 372,250 372,300 346,360 306,404'));
  c.fillStyle=BONE;c.fill(cut(`214,344 232,292 290,240 3.5 .5; 236,352 252,304 306,252 3 .5; 262,372 284,320 330,262 3 .5`));
  // bandolier with bottled weather (seen on wide screens)
  const strap=spl('392,236! 470,262 560,322 640,410 700,520! 676,534! 616,428 540,346 456,290 384,264!');key(c,strap,INK,3,RED);
  c.fillStyle=BONE;for(let i=0;i<34;i++){const t=i/33,x=lerp(396,686,t)+sin(t*PI)*8,y=248+260*Math.pow(t,1.38)-sin(t*PI)*4;c.save();c.translate(x,y);c.rotate(.5+t*.6);c.fillRect(-3.5,-1,7,2);c.restore()}
  for(const[x,y,r]of[[446,272,.3],[520,318,.42],[588,384,.6]]){c.save();c.translate(x,y);c.rotate(r-.25);
    key(c,spl('-7,-22! 7,-22! 7,-12 18,0 21,24 20,54 15,60 -15,60 -20,54 -21,24 -18,0 -7,-12'),BONE,4,INK);
    c.fillStyle=INK;c.fill(spl('-17,26! -8,18 0,26 9,17 17,24! 17,52 12,56 -12,56 -17,52'));
    c.fillStyle=PALE;c.fill(spl('2,24! -8,40! -1,39! -5,54! 9,35! 2,36! 7,24!'));
    c.fillStyle=GOLD[3];c.fillRect(-9,-28,18,8);c.restore()}
  c.restore();
  // cuff
  const cuff=spl('-22,528! -44,556 -56,590 -58,628 -52,664! -86,664! -94,626 -90,584 -76,548 -60,520!');key(c,cuff,INK,4);
  c.fillStyle=BONE;c.fill(cut(`-66,536 -84,580 -80,652 3 .5; -54,540 -68,584 -66,654 2.4 .5`));
  for(const[x,y]of[[-60,566],[-68,596],[-68,628]]){c.beginPath();c.ellipse(x,y,5.5,7,0,0,TAU);c.fillStyle=GOLD[1];c.fill();c.beginPath();c.ellipse(x-1,y-1,4,5.4,0,0,TAU);c.fillStyle=GOLD[3];c.fill();c.beginPath();c.ellipse(x-2,y-3,1.6,1.8,0,0,TAU);c.fillStyle=GOLD[5];c.fill()}
}
function brackFist(c){ // black gauntlet, four knuckles, thumb locked over the lead
  const cuff=spl('4,540! -30,556 -66,570 -92,580! -98,606 -98,634 -90,658! -56,656 -24,650 6,644! 22,616 20,572!');
  const f=spl('-86,586! -104,580 -122,582 -134,590! -146,589 -153,597 -150,606! -160,608 -163,618 -157,626! -164,630 -163,641 -154,645! -156,654 -146,660 -132,661 -108,662 -86,656!');
  c.translate(0,-7);key(c,f,INK,4);key(c,cuff,RED,4);c.save();c.clip(cuff);c.fillStyle=INK;c.fill(cut('-88,578 -96,618 -86,664 7 .5; -76,570 -82,618 -74,668 3 .5; -64,570 -70,618 -62,668 3 .5; -30,566 -44,590 -70,596 6 .4; -30,640 -44,630 -72,634 5 .4; -2,548 8,596 -6,644 7 .5'));c.fillStyle=BONE;c.fill(cut('6,552 16,594 4,638 2.6 .5; -88,592 -91,618 -84,648 2 .5'));for(const y of[572,598,624]){c.fillStyle=GOLD[1];c.beginPath();c.ellipse(-13,y,5.4,6.4,0,0,TAU);c.fill();c.fillStyle=GOLD[3];c.beginPath();c.ellipse(-14,y-1,4,5,0,0,TAU);c.fill();c.fillStyle=GOLD[5];c.beginPath();c.ellipse(-15,y-3,1.5,1.7,0,0,TAU);c.fill()}c.restore();
  c.fillStyle=BONE;c.fill(cut(`-149,606 -132,611 -112,607 5 .3; -157,626 -136,631 -112,627 5 .3; -153,645 -134,649 -114,645 4.6 .3; -148,595 -142,592 -134,594 3 .5; -157,615 -153,611 -146,613 3 .5; -159,636 -155,632 -148,633 3 .5; -130,588 -114,586 -98,592 3 .5`));
  const th=spl('-92,602! -108,596 -126,598 -138,606 -140,615 -132,620 -116,618 -102,622 -92,628!');key(c,th,INK,2.6);
  c.fillStyle=BONE;c.fill(cut('-136,611 -130,605 -120,605 3 .5; -112,604 -104,604 -96,608 2.6 .5'));
}

// ---------- the head, in plates: face, beard (the jaw), mouth, moustache, then ear + goggles + hat
const LOW={v:false}; // true while a medallion is drawn: fine cuts left out
const FACE='96,214! 84,226 76,238 60,258 44,276 37,290 44,299 58,300 74,296! 84,304 92,318 120,330 160,330 196,312 218,282 226,246 232,206 236,166! 170,190';
const BEARD='226,226! 240,262 240,300 228,338 208,368 182,390 150,404! 156,386 134,398 106,408! 120,386 98,394 70,398! 92,376 72,378 52,372! 78,364 86,356 84,348! 100,352 118,346 124,334! 140,330 164,322 188,300 204,268 212,236';
const TASH={
 idle:['72,297! 92,296 116,306 142,304 164,290 178,268! 180,296 164,318 138,330 112,330 90,322 72,326 50,338 30,340 14,330! 34,326 50,314 60,304','66,304 48,322 26,331 3 .4; 84,302 100,316 130,314 3.4 .5; 172,286 158,306 136,316 3 .5'],
 pleased:['70,297! 92,297 116,308 142,304 166,284 178,256! 186,288 168,316 140,331 112,331 90,322 68,326 44,328 22,316 12,298 20,284! 24,300 40,308 56,304','66,308 44,318 24,304 3.4 .5; 84,303 104,317 134,314 3.4 .5; 174,282 160,306 138,317 3 .5'],
 sour:['72,297! 94,295 118,303 144,300 168,290 184,280! 192,306 190,336 176,366! 172,344 156,334 134,332 112,336 92,330 78,342 66,362 46,384! 48,352 52,322 60,304','66,310 58,334 52,368 3.4 .5; 82,304 100,318 132,316 3.4 .5; 176,292 184,318 178,350 3.2 .5; 96,326 120,328 146,322 2.6 .5'],
 laugh:['70,294! 92,292 116,300 142,294 166,274 180,244! 190,276 172,306 142,320 112,320 90,314 66,320 42,320 20,306 12,286 22,270! 26,290 42,298 58,296','66,300 44,309 25,292 3.4 .5; 84,297 104,308 134,303 3.4 .5; 176,270 162,296 140,307 3 .5']};
function face(c){key(c,spl(FACE),BONE,4)}
function beard(c){key(c,spl(BEARD),INK,4);if(LOW.v){c.fillStyle=BONE;c.fill(cut('222,262 222,314 172,374 7 .5; 200,300 188,346 130,388 6 .5'));return}
  c.fillStyle=BONE;c.fill(cut(`222,262 222,314 172,374 4.5 .5; 208,290 200,336 146,380 4 .5; 232,286 230,334 190,378 3 .5; 184,322 164,356 116,390 4 .5; 160,342 140,366 90,388 3.6 .5; 138,346 118,362 78,373 3 .5; 218,240 226,250 230,272 3 .5`))}
function tash(c,m){const[p,w]=TASH[m];key(c,spl(p),INK,2.4);c.fillStyle=BONE;if(!LOW.v)c.fill(cut(w))}
// mouths: how far the jaw has dropped, 0 1 2
const MOUTH={
 idle:[c=>{c.fillStyle=RED2;c.fill(spl('84,330! 100,334 118,336 110,344 94,346 84,342'));gold(c,'92,331! 101,333! 100,340 94,340')},
  c=>{c.fillStyle=RED2;c.fill(spl('82,328! 102,332 128,334 124,348 106,356 88,352'));c.fillStyle=RED;c.fill(spl('94,352! 104,343 118,342 122,348 108,356'));gold(c,'91,330! 101,332! 100,341 93,340')},
  c=>{c.fillStyle=RED2;c.fill(spl('80,326! 104,330 138,332 136,354 114,368 90,362'));c.fillStyle=RED;c.fill(spl('94,363! 104,350 124,348 132,356 114,368'));c.fillStyle=BONE;c.fill(spl('104,328! 132,330! 128,338 106,337'));gold(c,'90,328! 101,330! 100,341 92,340')}],
 pleased:[c=>grin(c,0),c=>grin(c,6),c=>grin(c,14)],
 sour:[c=>{c.fillStyle=RED2;c.fill(spl('92,340! 108,335 128,338! 112,342'))},c=>{c.fillStyle=RED2;c.fill(spl('88,338! 108,334 134,337 124,346 100,348'))},c=>{c.fillStyle=RED2;c.fill(spl('84,336! 108,332 138,335 130,352 100,356'));c.fillStyle=BONE;c.fill(spl('98,352! 112,346 126,350! 114,355'))}],
 laugh:[c=>roar(c,0),c=>roar(c,8),c=>roar(c,18)]};
const gold=(c,p)=>{c.fillStyle=GOLD[4];c.fill(spl(p))};
function grin(c,d){const m=spl(`78,322! 104,330 140,326 166,306! 160,${336+d} 130,${350+d} 98,${346+d}`);c.fillStyle=RED2;c.fill(m);c.save();c.clip(m);c.fillStyle=BONE;c.fill(spl('76,318! 104,328 140,322 168,300! 164,322 138,338 104,340 82,332'));
  c.fillStyle=INK;c.fill(cut('112,326 112,334 111,342 2.4 .5; 126,326 127,334 126,342 2.4 .5; 140,322 142,330 142,338 2.4 .5; 152,314 155,322 156,332 2.4 .5'));gold(c,'88,324! 100,327! 99,339 90,337');c.restore()}
function roar(c,d){const m=spl(`76,316! 104,322 140,316 168,298! 178,${326+d*.6} 156,${360+d} 118,${372+d} 88,${352+d}`);c.fillStyle=RED2;c.fill(m);c.save();c.clip(m);c.fillStyle=RED;c.fill(spl(`92,${362+d}! 104,${344+d} 128,${340+d} 150,${348+d} 160,${362+d}! 120,${380+d}`));c.fillStyle=INK;c.fill(cut(`112,${348+d} 122,${354+d} 126,${370+d} 3 .3`));
  c.fillStyle=BONE;c.fill(spl('74,308! 104,318 140,312 170,290! 168,314 140,330 104,332 82,326'));c.fillStyle=INK;c.fill(cut('112,316 112,324 111,333 2.4 .5; 126,316 127,324 126,333 2.4 .5; 140,312 142,320 142,330 2.4 .5; 153,304 156,312 157,323 2.4 .5'));gold(c,'87,314! 100,317! 99,331 90,329');c.restore()}
const G2='80,240 73,248 70,259 75,267 84,263 88,250', LENS='98,246 114,236 138,238 149,254 142,274 122,281 103,274 94,260';
function gogglesAndHat(c){
  c.fillStyle=INK;c.fill(cut(LOW.v?'74,296 84,286 80,272 6 .4; 196,214 176,246 142,262 7 .4; 204,252 186,280 150,294 7 .4':`74,296 84,286 80,272 5 .4; 52,293 58,286 68,290 4 .5; 60,262 66,270 64,280 2.6 .5;
   196,214 176,246 142,262 5 .4; 202,232 180,264 140,280 5 .4; 204,252 186,280 150,294 4.5 .4; 152,284 140,290 124,292 3 .5`));
  const ear=spl('200,214 214,202 230,206 236,222 230,244 216,258 206,252 208,236');key(c,ear,BONE,2.4,INK);
  c.fillStyle=INK;c.fill(cut('208,220 222,210 226,232 4 .5; 212,232 220,230 216,248 3 .5'));
  c.lineWidth=3;c.strokeStyle=GOLD[2];c.beginPath();c.arc(214,266,8,0,TAU);c.stroke();c.lineWidth=1.4;c.strokeStyle=GOLD[4];c.stroke();
  const g2=spl(G2);key(c,g2,INK,0);c.lineWidth=4;c.strokeStyle=GOLD[2];c.stroke(g2);c.lineWidth=1.6;c.strokeStyle=GOLD[4];c.stroke(g2);c.lineWidth=4;c.strokeStyle=GOLD[2];c.beginPath();c.moveTo(89,250);c.quadraticCurveTo(93,245,98,250);c.stroke();
  const lens=spl(LENS);key(c,lens,INK,0);c.lineWidth=5;c.strokeStyle=GOLD[2];c.stroke(lens);c.lineWidth=2;c.strokeStyle=GOLD[4];c.stroke(lens);
  c.fillStyle=INK;c.fill(cut('147,250 180,236 214,222 10 .5'))}
function hat(c){
  const brim=spl('26,248! 44,214 84,186 136,164 200,140 264,120 322,110 356,120! 350,142 306,166 246,190 176,214 112,232 62,246');
  key(c,brim,INK,4);
  const crown=spl('128,172! 118,132 126,96 150,78 180,82 200,94 220,74 252,60 282,72 294,100 302,130! 250,140 190,156');
  key(c,crown,INK,4);
  c.fillStyle=RED;c.fill(spl('126,160! 180,142 240,124 298,112! 302,130! 244,142 186,160 130,178!'));
  c.fillStyle=BONE;c.fill(cut(LOW.v?'48,232 100,200 180,176 7 .5; 138,150 130,120 146,96 6 .5; 212,100 216,86 236,74 5 .5; 280,108 284,92 270,78 5 .5':`44,234 90,206 160,184 4 .5; 70,232 130,214 200,192 3 .5; 220,184 280,164 336,136 4 .5; 138,150 130,120 146,96 3.4 .5; 156,142 148,116 160,94 3 .5; 212,100 216,86 236,74 3.4 .5; 280,112 284,92 270,78 3 .5; 196,128 192,112 198,102 2.4 .5`));
  c.fillStyle=GOLD[3];c.fill(spl('232,122! 254,116! 258,136! 236,142!'));c.fillStyle=INK;c.fill(spl('238,126! 250,122! 252,132! 240,136!'))}
// what burns behind the glass
const EYES={
 idle:c=>{c.fillStyle=PALE;c.fill(spl('128,244! 108,262! 118,262! 108,277! 134,257! 124,257! 138,246!'))},
 flash:c=>{c.fillStyle=PALE;c.fill(spl(LENS));c.fillStyle=RED;c.fill(spl('130,240! 106,262! 118,262! 106,279! 137,256! 125,256! 141,243!'));c.fillStyle=PALE;c.fill(spl(G2))},
 pleased:c=>{c.fillStyle=PALE;c.fill(spl('104,268! 110,250 124,244 137,250 142,264! 134,256 123,253 112,258'));c.fill(spl('73,262! 75,251 81,246 85,250! 80,253 77,257'))},
 laugh:c=>{c.fillStyle=PALE;c.fill(spl('104,270! 112,250 122,246! 134,248 142,266! 132,258 122,256! 113,259'));c.fill(spl('73,263! 76,250 82,245! 86,252! 81,254 77,258'))},
 sour:c=>{c.fillStyle=PALE;c.fill(spl('102,260! 102,252 109,252 113,245 122,245 126,250 135,249 140,255 138,261!'));c.fill(cut('110,264 108,269 104,274 2.6 .3; 121,264 119,271 115,277 2.6 .3; 132,264 130,270 126,276 2.6 .3; 74,262 78,254 84,250 3 .5'));c.fillStyle=INK;c.fill(cut('88,238 118,240 156,254 9 .5'))}};
// vanes: [foot x,y, top x,y, kind, spin]
const VANES=[[74,196,62,146,'cup',2.6],[142,84,132,22,'arrow',.7],[196,92,198,14,'cock',.45],[256,62,274,8,'whale',.6],[300,112,322,50,'arrow2',.9],[338,120,366,84,'cup',3.1]];
const VSHAPE={
 cock:'-46,8! -34,4 -24,8 -14,6 -4,-2 2,-14 8,-26 14,-32 12,-40! 18,-36 20,-42! 25,-36 30,-39! 31,-32 38,-27! 31,-24 32,-16! 27,-19 26,-10 20,2 8,12 4,20! -4,20! -10,13 -22,20 -34,34! -36,24 -48,30! -46,20 -58,18!',
 arrow:'-40,-13! -26,-5! 20,-3! 18,-12! 44,0! 18,12! 20,3! -26,5! -40,13! -32,0!',
 arrow2:'-34,-10! -22,-3! 16,-2! 14,-10! 38,0! 14,10! 16,2! -22,3! -34,10! -26,0!',
 whale:'-42,-18! -34,-10 -30,-14 -22,-20! -26,-8 -18,0 0,-10 20,-10 34,-2 36,6 24,12 4,14 -14,10 -26,2 -36,-4',
};
function vaneSprites(s){const o={};for(const k in VSHAPE)o[k]=sprite(128,96,s,c=>{key(c,spl(VSHAPE[k]),INK,3);if(k==='cock'){c.fillStyle=BONE;c.beginPath();c.arc(24,-29,2,0,TAU);c.fill();c.fill(cut('-6,10 4,6 14,-6 3 .5; -44,14 -30,12 -18,14 2.6 .5; -40,24 -30,20 -20,16 2.4 .5'));c.fillStyle=RED;c.fill(spl('12,-34! 14,-41! 18,-36 20,-42! 25,-36 30,-39! 30,-33 20,-33'))}if(k==='whale'){c.fillStyle=BONE;c.beginPath();c.arc(24,0,1.8,0,TAU);c.fill();c.fill(cut('34,5 20,6 4,2 2 .5'))}},-64,-48);
 return o}
function drawVanes(c,t,S,gust){for(const[fx,fy,tx,ty,k,sp]of VANES){const sw=sin(t*1.7+fx)*1.6*(1+gust);c.lineCap='round';c.lineWidth=9;c.strokeStyle=BONE;c.beginPath();c.moveTo(fx,fy);c.lineTo(tx+sw,ty);c.stroke();c.lineWidth=3.4;c.strokeStyle=INK;c.stroke();
  if(k==='cup'){const a=t*sp*(1+gust);c.save();c.translate(tx+sw,ty);for(let i=0;i<3;i++){const q=a+i*TAU/3,x=cos(q)*18,z=sin(q);c.lineWidth=7;c.strokeStyle=BONE;c.beginPath();c.moveTo(0,0);c.lineTo(x,z*4);c.stroke();c.lineWidth=2.4;c.strokeStyle=INK;c.stroke();c.beginPath();c.ellipse(x,z*4,6.5*(.55+.45*abs(z)),7,0,0,TAU);c.lineWidth=4;c.strokeStyle=BONE;c.stroke();c.fillStyle=z>0?RED:INK;c.fill()}c.restore();continue}
  const a=sin(t*sp+fx)*.9+sin(t*sp*2.3+fx*2)*.35+(gust*sin(t*9+fx)*1.4),sx=cos(a);c.save();c.translate(tx+sw,ty);c.scale(abs(sx)<.12?.12*(sx<0?-1:1):sx,1);put(c,S[k]);c.restore();c.beginPath();c.arc(tx+sw,ty,3.4,0,TAU);c.fillStyle=GOLD[3];c.fill()}}

// ---------- a knot of live lightning that thinks it is a dog
export function boltPts(x0,y0,x1,y1,j,r,d=5){let p=[[x0,y0],[x1,y1]];for(let k=0;k<d;k++){const q=[p[0]];for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],o=(r()-.5)*j,L=hypot(b[0]-a[0],b[1]-a[1])||1;q.push([(a[0]+b[0])/2-(b[1]-a[1])/L*o,(a[1]+b[1])/2+(b[0]-a[0])/L*o],b)}p=q;j*=.52}return p}
export function blade(p,w0,w1,path=new Path2D()){const L=[],R=[],n=p.length;for(let i=0;i<n;i++){const a=p[max(0,i-1)],b=p[min(n-1,i+1)],m=hypot(b[0]-a[0],b[1]-a[1])||1,h=lerp(w0,w1,i/(n-1))/2,nx=-(b[1]-a[1])/m,ny=(b[0]-a[0])/m;L.push([p[i][0]+nx*h,p[i][1]+ny*h]);R.push([p[i][0]-nx*h,p[i][1]-ny*h])}path.moveTo(...L[0]);for(const q of L)path.lineTo(...q);for(const q of R.reverse())path.lineTo(...q);path.closePath();return path}
// authored hounds; number after ~ is how far that edge crackles
const HOUND={
 rear:{p:'-62,-182 -67,-191 -84,-193 -92,-203 -99,-201 -130,-216 -113,-190~2 -119,-176~5 -138,-150~6 -158,-118~6 -178,-84~3 -188,-73~4 -208,-90 -203,-101~4 -226,-134 -213,-98 -217,-84 -196,-55~2 -199,-40 -215,-24 -207,0 -185,0 -198,-9 -203,-22 -182,-36 -171,-45 -181,-24 -173,0 -149,0 -164,-9 -168,-22 -149,-38~2 -145,-58~3 -150,-78~4 -137,-97~4 -112,-104 -104,-112 -85,-98 -88,-88 -66,-76 -73,-92 -70,-103 -93,-122 -94,-131 -71,-122 -72,-111 -49,-103 -57,-119 -56,-131~3 -93,-145~2 -99,-155 -92,-164 -67,-157 -84,-168 -61,-173',
  eye:'-92,-184! -80,-182! -88,-176!',in:[[-104,-172,-142,-122],[-142,-122,-180,-62]],arc:[[-146,-152,-176,-196],[-60,-176,-40,-196],[-180,-90,-222,-44],[-126,-184,-150,-226]]},
 sit:{p:'-224,-17 -208,-30 -190,-34 -182,-50 -166,-58~2 -150,-54 -132,-40 -128,-14 -144,-26 -150,-38 -138,-46 -120,-62~4 -92,-70~6 -62,-64~5 -34,-68~5 -12,-46~2 -4,-24 16,-16 38,-26 24,-8 -4,-4 -8,0 -60,0 -62,-8 -46,-15 -60,-30~2 -82,-16~3 -104,-13 -106,0 -204,0 -210,-7 -219,-9',
  eye:'-190,-37! -174,-42! -177,-34!',in:[[-206,-10,-152,-12],[-122,-48,-96,-30],[-60,-30,-34,-44]],arc:[[-90,-66,-102,-100],[-38,-62,-22,-92]]}};
for(const k in HOUND)HOUND[k].q=HOUND[k].p.split(' ').map(q=>{const[a,j]=q.split('~'),[x,y]=a.split(',');return[+x,+y,+(j||0)]});
const D={next:-1,k:'',body:null,arcs:null,inn:null,eye:null};
function dogTick(t,k,wild){if(k===D.k&&t<D.next&&t>D.next-1)return;D.next=t+.09;D.n=(D.n||0)+1;D.k=k;const H=HOUND[k],HP=H.q,r=Math.random,br=sin(t*6)*(k==='sit'?.8:1.6),Q=p=>[p[0],p[1]+br*min(1,p[1]/-70)];
  const body=new Path2D();HP.forEach((p,i)=>{const a=Q(p),b=Q(HP[(i+1)%HP.length]);i?body.lineTo(a[0],a[1]):body.moveTo(a[0],a[1]);if(p[2]){const L=hypot(b[0]-a[0],b[1]-a[1]),n=max(1,round(L/17)),nx=(b[1]-a[1])/L,ny=-(b[0]-a[0])/L;for(let k=1;k<n*2;k++){const u=(k+(r()-.5)*.6)/(n*2),o=k%2?p[2]*(.5+r()*1.7*wild):-p[2]*r()*.5;body.lineTo(lerp(a[0],b[0],u)+nx*o,lerp(a[1],b[1],u)+ny*o)}}});body.closePath();
  const arcs=new Path2D();for(const[a,b,x,y]of H.arc)if(r()<.62*wild)blade(boltPts(a,b+br,x+(r()-.5)*14,y+br+(r()-.5)*18,15,r,3),3.8,.8,arcs);
  const inn=new Path2D();for(const[a,b,x,y]of H.in)blade(boltPts(a,b+br,x,y+br,11,r,3),4,1,inn);
  D.body=body;D.arcs=arcs;D.inn=inn;D.eye=H.e||(H.e=spl(H.eye))}
// the dog alone, feet on y=0, nose about x=-50, tail about x=-226. pose 'rear', or 'sit' (flat out, chin on paws, back turned on his master, nose at x=-224)
export function drawDog(c,t,pose='rear',wild=1){dogTick(t,pose,wild);const{body,arcs,inn,eye}=D;c.lineJoin='miter';c.miterLimit=2.4;c.strokeStyle=INK;c.lineWidth=9;c.stroke(body);c.stroke(arcs);c.save();c.translate(-3,2.5);c.fillStyle=RED;c.strokeStyle=RED;c.lineWidth=3;c.stroke(body);c.fill(body);c.stroke(arcs);c.restore();c.fillStyle=PALE;c.fill(body);c.fill(arcs);c.fillStyle=RED;c.fill(inn);c.fill(eye)}

// redrawn only when the lightning strikes again, eleven times a second
function dogPlate(c,t,pose,wild){dogTick(t,pose,wild);if(!A.dog||A.dog.k!==A.s){A.dog=sprite(344,290,A.s,()=>{},-292,-272);A.dog.k=A.s;A.dogN=-1}if(A.dogN!==D.n){A.dogN=D.n;const x=A.dog.getContext('2d');x.save();x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,A.dog.width,A.dog.height);x.restore();drawDog(x,t,pose,wild)}put(c,A.dog)}
// ---------- plates and acting
const A={s:0}, M={m:'idle',t:-9};
const MOODS=['idle','pleased','sour','laugh'], ok=m=>MOODS.includes(m)?m:'idle';
function bake(s){if(A.s===s)return;A.s=s;LOW.v=false;
  A.body=sprite(870,478,s,brackBody,-108,184);A.fist=sprite(214,146,s,brackFist,-176,524);A.vanes=vaneSprites(s);
  A.face=sprite(220,180,s,face,28,158);A.beard=sprite(210,200,s,beard,42,216);A.top=sprite(190,120,s,gogglesAndHat,56,192);A.hat=sprite(350,210,s,hat,16,50);
  A.tash={};A.mouth={};A.eyes={};for(const m of MOODS){A.tash[m]=sprite(200,160,s,c=>tash(c,m),4,236);A.mouth[m]=MOUTH[m].map(f=>sprite(120,110,s,f,70,290))}for(const k in EYES)A.eyes[k]=sprite(96,54,s,EYES[k],64,232)}
const flap=[0,1,2,1,0,2,1,2,0,1,1,2,0,0,2,1];
function draw(c,t,o={}){const{talk=0,gust=0,layer,dog=true,calm=false}=o,m=ok(o.mood);if(!A.s)bake(c.getTransform().a||2);
  if(M.m!==m){M.m=m;M.t=t}const dt=max(0,t-M.t),kick=calm?0:exp(-dt*6)*sin(dt*20),t12=floor(t*12)/12;
  const br=sin(t*1.1),j=talk===true?flap[floor(t*10)%16]:clamp(round(talk*2),0,2),sh=m==='laugh'&&!calm?sin(t12*34)*3:0;
  c.save();c.translate(-OX,-OY);
  if(layer!=='front'){c.save();if(!layer){c.beginPath();c.rect(-120,-120,1000,OY+120);c.clip()}
    c.translate(0,br*1.6+sh*.5);put(c,A.body);
    const tilt=m==='laugh'?.075:m==='sour'?-.055:m==='pleased'?.03:0,k=min(1,dt*9);
    c.translate(230,250);c.rotate(br*.012+gust*.01+tilt*k+kick*.03+(sh*.004));c.translate(-230+br*1.4,-250+(m==='sour'?8*k:0));
    drawVanes(c,t,A.vanes,gust+(m==='laugh'?.7:0)+(m==='sour'?-.5:0));
    put(c,A.face);const J=[0,5,11][j]+(m==='laugh'?14:m==='pleased'?3:0);
    c.save();c.translate(226,240);c.rotate(-J*.006);c.translate(-226,-240+J*.7);put(c,A.beard);c.restore();
    put(c,A.mouth[m][j]);put(c,A.tash[m]);put(c,A.top);
    const fl=(m==='idle'||m==='pleased')&&sin(t*.83)*sin(t*2.17)>.93;put(c,A.eyes[fl||gust>.8?'flash':m]);
    c.save();if(m==='sour')c.translate(-2*k,7*k);if(m==='laugh')c.translate(3,-5-abs(sh)*1.5);put(c,A.hat);c.restore();c.restore()}
  if(layer!=='back'){put(c,A.fist);
    if(dog){const pose=m==='sour'?'sit':'rear',dx=sin(t*7)*(pose==='sit'?.6:2),s=pose==='sit',ex=s?-140:-128+dx*2,ey=s?618:524+br*2;c.lineCap='round';
      const rope=spl(s?[[-122,602,1],[-134,586,0],[-150,592,0],[ex,ey,1]]:[[-122,602,1],[-112+dx,584,0],[-114+dx,560,0],[ex,ey,1]],false);c.lineWidth=9;c.strokeStyle=INK;c.stroke(rope);c.lineWidth=4.4;c.strokeStyle=GOLD[3];c.stroke(rope);
      c.save();c.translate(0,OY);dogPlate(c,t,pose,m==='laugh'?1.5:1);c.restore()}}
  c.restore()}
// still head for portraits
function still(c,m='idle'){const S=vaneSprites(2);drawVanes(c,.6,S,0);face(c);beard(c);MOUTH[m][0](c);tash(c,m);gogglesAndHat(c);EYES[m](c);hat(c)}
// 200x200 portrait, origin top left
function bust(c,m='idle'){c.save();c.beginPath();c.rect(0,0,200,200);c.clip();c.translate(8,20);c.scale(.47,.47);brackBody(c);still(c,ok(m));c.restore()}
// 100x100 medallion, origin top left: bold plates only
function drawSmall(c,m='idle'){c.save();LOW.v=true;c.scale(.262,.262);c.translate(8,-26);const S=vaneSprites(1.2);for(const[x,y,q,z,k]of[[150,84,140,64,'arrow'],[206,92,206,58,'cock'],[282,72,296,52,'whale']]){c.save();c.lineWidth=7;c.strokeStyle=INK;c.beginPath();c.moveTo(x,y);c.lineTo(q,z);c.stroke();c.translate(q,z);put(c,S[k]);c.restore()}
  face(c);beard(c);MOUTH[ok(m)][0](c);tash(c,ok(m));gogglesAndHat(c);EYES[ok(m)](c);hat(c);c.restore();LOW.v=false}
export default { id:'brack', w:420, h:640, right:440, bake, draw, bust, drawSmall,
  speech:{ x:-190, y:-190, w:184, h:170, col:PALE, by:GOLD[4] }, wide:{ x:-90, y:-230, w:420, h:210, col:PALE, by:GOLD[4] } };
