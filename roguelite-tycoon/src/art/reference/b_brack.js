// ---------- BRACK. local units; bottle stands at x=14, plank top y=655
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
  const cuff=spl('10,556! -30,562 -70,572 -92,580! -98,606 -98,634 -90,658! -50,655 10,645!');
  const f=spl('-86,586! -104,580 -122,582 -134,590! -146,589 -153,597 -150,606! -160,608 -163,618 -157,626! -164,630 -163,641 -154,645! -156,654 -146,660 -132,661 -108,662 -86,656!');
  c.translate(0,-7);key(c,f,INK,4);key(c,cuff,RED,4);c.save();c.clip(cuff);c.fillStyle=INK;c.fill(cut('-88,578 -96,618 -86,664 7 .5; -76,570 -82,618 -74,668 3 .5; -64,570 -70,618 -62,668 3 .5; -30,566 -44,590 -70,596 6 .4; -30,640 -44,630 -72,634 5 .4'));c.restore();
  c.fillStyle=BONE;c.fill(cut(`-149,606 -132,611 -112,607 5 .3; -157,626 -136,631 -112,627 5 .3; -153,645 -134,649 -114,645 4.6 .3; -148,595 -142,592 -134,594 3 .5; -157,615 -153,611 -146,613 3 .5; -159,636 -155,632 -148,633 3 .5; -130,588 -114,586 -98,592 3 .5`));
  const th=spl('-92,602! -108,596 -126,598 -138,606 -140,615 -132,620 -116,618 -102,622 -92,628!');key(c,th,INK,2.6);
  c.fillStyle=BONE;c.fill(cut('-136,611 -130,605 -120,605 3 .5; -112,604 -104,604 -96,608 2.6 .5'));
}
function brackHead(c){
  // ear + face
  const face=spl('96,214! 84,226 76,238 60,258 44,276 37,290 44,299 58,300 74,296! 84,304 92,318 120,330 160,330 196,312 218,282 226,246 232,206 236,166! 170,190');
  key(c,face,BONE,4);
  // black beard, blown toward the glass
  const beard=spl('226,226! 240,262 240,300 228,338 208,368 182,390 150,404! 156,386 134,398 106,408! 120,386 98,394 70,398! 92,376 72,378 52,372! 78,364 86,356 84,348! 100,352 118,346 124,334! 140,330 164,322 188,300 204,268 212,236');
  key(c,beard,INK,4);
  const tash=spl('72,297! 92,296 116,306 142,304 164,290 178,268! 180,296 164,318 138,330 112,330 90,322 72,326 50,338 30,340 14,330! 34,326 50,314 60,304');
  key(c,tash,INK,2.4);
  c.fillStyle=BONE;c.fill(cut(`66,304 48,322 26,331 3 .4; 84,302 100,316 130,314 3.4 .5; 172,286 158,306 136,316 3 .5; 
   222,262 222,314 172,374 4.5 .5; 208,290 200,336 146,380 4 .5; 232,286 230,334 190,378 3 .5; 184,322 164,356 116,390 4 .5; 160,342 140,366 90,388 3.6 .5; 138,346 118,362 78,373 3 .5; 218,240 226,250 230,272 3 .5`));
  // open mouth, one gold tooth
  c.fillStyle=RED2;c.fill(spl('84,330! 100,334 118,336 110,344 94,346 84,342'));
  c.fillStyle=GOLD[4];c.fill(spl('92,331! 101,333! 100,340 94,340'));
  // weather cut into the cheek
  c.fillStyle=INK;c.fill(cut(`74,296 84,286 80,272 5 .4; 52,293 58,286 68,290 4 .5; 60,262 66,270 64,280 2.6 .5;
   196,214 176,246 142,262 5 .4; 202,232 180,264 140,280 5 .4; 204,252 186,280 150,294 4.5 .4; 152,284 140,290 124,292 3 .5`));
  // ear
  const ear=spl('200,214 214,202 230,206 236,222 230,244 216,258 206,252 208,236');key(c,ear,BONE,2.4,INK);
  c.fillStyle=INK;c.fill(cut('208,220 222,210 226,232 4 .5; 212,232 220,230 216,248 3 .5'));
  c.lineWidth=3;c.strokeStyle=GOLD[2];c.beginPath();c.arc(214,266,8,0,TAU);c.stroke();c.lineWidth=1.4;c.strokeStyle=GOLD[4];c.stroke();
  // storm goggles
  const g2=spl('80,240 73,248 70,259 75,267 84,263 88,250');key(c,g2,INK,0);c.lineWidth=4;c.strokeStyle=GOLD[2];c.stroke(g2);c.lineWidth=1.6;c.strokeStyle=GOLD[4];c.stroke(g2);c.lineWidth=4;c.strokeStyle=GOLD[2];c.beginPath();c.moveTo(89,250);c.quadraticCurveTo(93,245,98,250);c.stroke();
  const lens=spl('98,246 114,236 138,238 149,254 142,274 122,281 103,274 94,260');
  key(c,lens,INK,0);c.lineWidth=5;c.strokeStyle=GOLD[2];c.stroke(lens);c.lineWidth=2;c.strokeStyle=GOLD[4];c.stroke(lens);
  c.fillStyle=INK;c.fill(cut('147,250 180,236 214,222 10 .5'));c.fillStyle=PALE;c.fill(spl('128,244! 108,262! 118,262! 108,277! 134,257! 124,257! 138,246!'));
  // hat
  const brim=spl('26,248! 44,214 84,186 136,164 200,140 264,120 322,110 356,120! 350,142 306,166 246,190 176,214 112,232 62,246');
  key(c,brim,INK,4);
  const crown=spl('128,172! 118,132 126,96 150,78 180,82 200,94 220,74 252,60 282,72 294,100 302,130! 250,140 190,156');
  key(c,crown,INK,4);
  c.fillStyle=RED;c.fill(spl('126,160! 180,142 240,124 298,112! 302,130! 244,142 186,160 130,178!'));
  c.fillStyle=BONE;c.fill(cut(`44,234 90,206 160,184 4 .5; 70,232 130,214 200,192 3 .5; 220,184 280,164 336,136 4 .5; 138,150 130,120 146,96 3.4 .5; 156,142 148,116 160,94 3 .5; 212,100 216,86 236,74 3.4 .5; 280,112 284,92 270,78 3 .5; 196,128 192,112 198,102 2.4 .5`));
  c.fillStyle=GOLD[3];c.fill(spl('232,122! 254,116! 258,136! 236,142!'));c.fillStyle=INK;c.fill(spl('238,126! 250,122! 252,132! 240,136!'));
}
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
