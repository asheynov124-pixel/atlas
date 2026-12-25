// TAM NOBODY, lender. A superb coat, buttoned gloves, a tall hat, and nothing at all between collar and brim.
// Local units: (0,0) is the bottom right corner on a phone, plank top y=0, he faces left. The red lining runs on to x=+450 for wide screens.
// draw(c,t,{mood,talk,gust,layer,moon,calm}): the gap is truly empty. moon (default true) hangs a small far moon behind it;
// pass moon:false when the real Moon stands behind the gap (centre of the gap is about (-290,-424)).
import { BONE, PALE, DUSK, DUSK2, INK, RED, RED2, GOLD, TAU, PI, sin, cos, abs, min, max, floor, hypot, exp, round, clamp, lerp, rng, spl, cut, wedge, key, halftone, sprite, put } from '../ink.js';
const fill=(c,col,p)=>{c.fillStyle=col;c.fill(typeof p==='string'?spl(p):p)}, gouge=(c,col,s)=>{c.fillStyle=col;c.fill(cut(s))};
const button=(c,x,y,r)=>{for(const[q,d,k]of[[1,0,1],[.8,.6,3],[.3,r*.4,5]]){c.beginPath();c.ellipse(x-d,y-d,r*q,r*q,0,0,TAU);c.fillStyle=GOLD[k];c.fill()}};
// ---------- the cape: outside black, inside red, and the inside is the point
const LINING='-176,-318! -120,-316 -50,-284 40,-246 150,-208 270,-150 376,-76 452,10! -330,10! -290,-120 -240,-250';
function cape(c){
  // far side, falling behind the arm
  const far=spl('-300,-338! -336,-318 -360,-262 -372,-190 -390,-110 -386,-60 -408,10! -280,10! -270,-240!');key(c,far,INK,4.5);
  c.save();c.clip(far);fill(c,RED,'-330,-300! -346,-220 -356,-120 -350,-50 -362,10! -280,10! -280,-260!');gouge(c,INK,'-336,-230 -344,-110 -334,8 9 .5; -318,-200 -326,-90 -312,8 8 .5');gouge(c,BONE,'-356,-262 -374,-160 -376,-90 3.4 .5; -378,-120 -380,-60 -396,0 3 .5');c.restore();
  const p=spl(LINING);c.lineJoin='round';c.lineWidth=9;c.strokeStyle=BONE;c.stroke(p);c.save();c.translate(-3,2.5);fill(c,RED,p);c.restore();
  c.save();c.clip(p);
  halftone(c,p,[-300,-330,460,12],8,.42,INK,(x,y)=>max(clamp(1-(x+190)/70)*clamp((y+330)/60),clamp((y+26)/42)*.55,clamp((x-330)/150)*.8,clamp(1-(y+300-(x+150)*.36)/70)*.9*clamp((x+190)/40)));
  // folds thrown from the shoulder
  c.fillStyle=INK;c.fill(cut('-168,-300 -178,-150 -150,8 16 .4; -190,-240 -200,-110 -186,8 12 .4; 60,-226 170,-130 200,8 11 .5; 150,-196 270,-110 306,8 14 .5; 250,-150 350,-80 384,8 10 .5'));
  gouge(c,BONE,'-158,-284 -166,-150 -138,-20 3 .4; 84,-214 190,-124 222,4 3.4 .5; 176,-188 296,-100 330,4 4 .5');c.restore();
  // the outside, rolling over the top edge
  const o=spl('-190,-352! -130,-350 -70,-320 10,-280 120,-242 240,-190 350,-116 430,-40 470,10! 440,10! 386,-56 300,-122 190,-178 70,-220 -30,-256 -100,-290 -170,-304!');key(c,o,INK,4.5);
  c.fillStyle=BONE;c.fill(cut('-140,-338 -60,-306 40,-260 4.4 .5; 20,-268 140,-226 260,-166 4 .5; 240,-176 340,-116 430,-24 4 .5; -120,-318 -50,-288 40,-248 3 .5; 90,-226 200,-186 300,-126 3 .5'))}
// high cape collar: two wings and a dip, so that nothing can be seen between them
function wings(c){
  const r=spl('-206,-344! -178,-384 -140,-424 -98,-452! -102,-404 -106,-362 -126,-322 -168,-296!');key(c,r,INK,4.5);
  c.save();c.clip(r);fill(c,RED,'-202,-342! -176,-380 -142,-414 -110,-438! -118,-396 -132,-356 -166,-316!');gouge(c,INK,'-186,-344 -156,-380 -120,-424 5 .4; -172,-330 -146,-362 -122,-402 4 .4; -192,-346 -170,-376 -146,-402 3 .4');c.restore();gouge(c,BONE,'-110,-420 -114,-370 -130,-330 3 .5');
  const l=spl('-268,-342! -294,-374 -330,-404 -368,-420! -362,-378 -354,-342 -336,-312 -300,-292!');key(c,l,INK,4.5);
  c.save();c.clip(l);fill(c,RED,'-272,-340! -298,-370 -330,-394 -356,-406! -348,-368 -330,-336 -298,-306!');gouge(c,INK,'-286,-342 -316,-370 -346,-396 5 .4; -294,-326 -320,-348 -344,-380 4 .4; -278,-344 -300,-366 -322,-382 3 .4');c.restore();gouge(c,BONE,'-358,-396 -352,-356 -334,-322 3 .5')}
// ---------- the coat
const COAT='-316,-328! -276,-346 -236,-340 -196,-348 -156,-334! -136,-306 -142,-258 -166,-206 -172,-168 -160,-110 -140,-46 -132,10! -346,10! -334,-60 -314,-122 -300,-168 -308,-212 -326,-262 -332,-306';
function coat(c){
  const p=spl(COAT);key(c,p,INK,4.5);
  c.save();c.clip(p);
  gouge(c,BONE,'-150,-306 -158,-250 -180,-200 4 .5; -164,-316 -170,-262 -190,-214 3 .5; -324,-300 -314,-240 -302,-196 3.6 .5; -170,-160 -156,-100 -142,-20 4 .4; -184,-156 -176,-90 -166,0 3.6 .4; -304,-160 -322,-100 -334,-20 4 .4; -292,-150 -304,-90 -312,0 3.4 .4; -198,-150 -196,-80 -190,0 3 .4');
  // front edge of the skirt, cut away to show the lining
  fill(c,RED,'-254,-128! -262,-84 -276,-40 -296,10! -238,10! -246,-50');gouge(c,INK,'-256,-120 -262,-60 -272,8 5 .4');c.lineWidth=2.6;c.strokeStyle=BONE;c.stroke(spl('-256,-150! -254,-120 -264,-80 -278,-36 -300,10!',false));c.stroke(spl('-254,-128! -246,-50 -236,10!',false));
  // pocket flaps
  const fl=spl('-216,-128! -178,-136! -172,-116! -212,-108!');key(c,fl,INK,2.4);gouge(c,BONE,'-210,-122 -194,-126 -180,-128 2 .5');
  c.restore();
  // waistcoat: cut from a contract, every line of it small print
  const w=spl('-288,-344! -240,-330 -196,-346! -218,-268 -256,-162! -284,-250');key(c,w,PALE,0);c.save();c.clip(w);fill(c,PALE,w);
  const r=rng(41);c.fillStyle=INK;for(let j=0;j<20;j++){const y=-262+j*6.6;let x=-292+r()*6;while(x<-196){const L=3+r()*13;c.fillRect(x,y+(x+240)*.05,L,j%7===3?3.4:2);x+=L+2.6}}
  c.fillStyle=PALE;c.fill(cut('-244,-270 -250,-220 -256,-166 8 .4'));c.lineWidth=1.6;c.strokeStyle=INK;c.beginPath();c.moveTo(-246,-266);c.quadraticCurveTo(-250,-220,-256,-164);c.stroke();c.lineWidth=3;c.stroke(spl('-300,-296! -270,-268 -246,-256 -218,-272 -190,-300!',false));gouge(c,INK,'-262,-300 -260,-284 -256,-268 2 .5; -226,-300 -230,-286 -234,-268 2 .5');c.restore();button(c,-245,-284,3.6);
  for(const[x,y]of[[-249,-240],[-252,-217],[-254,-194]])button(c,x,y,4.2);
  // watch chain
  c.lineWidth=4.6;c.strokeStyle=INK;const ch=spl('-252,-218! -244,-198 -232,-200 -222,-226!',false);c.stroke(ch);c.setLineDash([3.4,1.6]);c.lineWidth=2.6;c.strokeStyle=GOLD[3];c.stroke(ch);c.setLineDash([]);
  // lapels, satin
  const L=spl('-290,-350! -318,-320 -330,-288! -310,-284! -316,-266! -286,-212 -257,-160! -274,-238 -284,-300!'),Rr=spl('-194,-352! -164,-326 -148,-290! -170,-284! -162,-262! -204,-212 -257,-160! -222,-250 -206,-310!');
  for(const q of[L,Rr])key(c,q,INK,2.6);
  gouge(c,BONE,'-312,-306 -300,-240 -270,-190 5 .4; -166,-300 -200,-240 -244,-180 4.4 .4; -298,-318 -292,-270 -278,-224 3.4 .5; -186,-318 -204,-268 -230,-222 3 .5; -284,-250 -274,-216 -262,-184 2.4 .5');
  // a buttonhole with a red thing in it that is not quite a flower
  key(c,spl('-203,-258! -209,-268 -201,-274 -195,-268! -189,-276 -179,-270 -185,-260! -177,-254 -183,-244 -192,-248! -197,-240 -207,-246 -203,-254!'),RED,2.4);c.fillStyle=INK;c.beginPath();c.arc(-193,-259,3,0,TAU);c.fill();
  for(const[x,y]of[[-284,-150],[-290,-116],[-226,-152],[-222,-118]])button(c,x,y,6.2)}
// ---------- the collar that goes round nobody: back wall, hole, front wall
function neckBack(c){key(c,spl('-290,-356! -288,-378 -262,-388 -236,-390 -208,-388 -186,-380 -182,-358! -200,-340 -236,-334 -272,-340'),PALE,2.6,INK);
  // the inside of the back of the collar, and then a great deal of dark
  gouge(c,INK,'-280,-372 -250,-383 -214,-381 1.8 .5; -272,-368 -240,-377 -204,-374 1.6 .5');fill(c,INK,'-285,-357! -272,-364 -254,-367 -236,-368 -216,-367 -200,-364 -187,-358! -202,-344 -236,-338 -270,-344');
  c.save();c.translate(-236,-374);fill(c,RED,'-11,-4! 11,-4! 10,4! -10,4!');gouge(c,BONE,'-7,0 0,-1 7,0 1.8 .5');c.restore()}
function neckFront(c){
  const b=spl('-292,-360! -280,-350 -258,-343 -236,-341 -212,-343 -192,-350 -181,-362! -182,-336 -200,-322 -240,-316 -276,-322 -290,-338');key(c,b,PALE,2.8,INK);
  key(c,spl('-292,-360! -300,-344 -304,-326 -308,-308! -286,-314 -266,-326! -268,-338 -276,-350'),PALE,2.6,INK);key(c,spl('-181,-362! -174,-346 -168,-328 -166,-310! -188,-316 -208,-327! -206,-340 -196,-352'),PALE,2.6,INK);
  gouge(c,INK,'-292,-350 -296,-332 -300,-316 2.4 .5; -182,-352 -178,-334 -173,-318 2.4 .5; -284,-344 -284,-334 -274,-328 2 .5; -192,-346 -192,-336 -200,-329 2 .5');
  // a bow, tied with great care round a gap
  key(c,spl('-244,-318! -264,-338 -292,-342 -304,-334! -298,-314 -306,-288! -286,-284 -262,-294 -244,-308!'),INK,3);key(c,spl('-230,-318! -212,-338 -186,-342 -174,-334! -178,-314 -170,-288! -190,-284 -212,-294 -230,-308!'),INK,3);key(c,spl('-248,-324! -236,-328 -226,-324! -223,-312 -227,-302! -238,-298 -248,-302! -251,-312'),INK,2.4);
  gouge(c,BONE,'-252,-316 -274,-328 -298,-330 3 .5; -252,-308 -274,-306 -298,-292 3 .5; -258,-312 -276,-316 -290,-312 2.4 .5; -222,-316 -202,-328 -180,-330 3 .5; -222,-308 -202,-306 -178,-292 3 .5; -216,-312 -200,-316 -186,-312 2.4 .5; -242,-320 -239,-312 -241,-304 2 .5')}
// ---------- gloves. wrist at (0,0). each a pose he has practised
const GL={
 offer:{p:'2,-11! -14,-13 -24,-26 -36,-42 -48,-51 -53,-44 -45,-30 -34,-14! -50,-10 -66,-14 -86,-26 -104,-41 -113,-39 -109,-29 -92,-14 -76,-3! -94,-6 -116,-15 -123,-9 -116,-2 -96,6 -78,9! -94,12 -111,11 -114,18 -104,22 -84,21 -68,18! -80,25 -89,28 -86,35 -74,33 -56,25 -38,18 -18,14 2,12!',
  g:'-45,-43 -36,-30 -24,-11 2.6 .5; -103,-34 -86,-18 -60,-8 2 .5; -114,-8 -96,-1 -62,0 2 .5; -104,17 -84,15 -58,9 2 .5; -54,-6 -36,4 -14,4 3.4 .5; -58,20 -36,11 -16,10 2.2 .5'},
 stop:{p:'-12,2! -16,-16 -28,-28 -42,-38 -55,-50 -51,-59 -40,-54 -24,-42! -22,-58 -27,-84 -31,-106 -25,-113 -18,-106 -13,-84 -10,-62! -9,-88 -8,-118 -2,-127 5,-118 5,-88 5,-62! 10,-84 16,-108 23,-115 28,-106 24,-80 18,-56! 26,-72 36,-88 44,-91 45,-82 38,-60 27,-36 18,-16 13,2!',
  g:'-26,-34 -6,-32 -2,-10 4 .4; 20,-46 2,-36 -18,-46 3 .5; 22,-34 14,-22 2,-26 2.4 .5; -25,-88 -20,-86 -16,-88 1.6 .5; -5,-96 -1,-94 3,-96 1.6 .5; 15,-88 20,-86 24,-88 1.6 .5; -20,-66 -16,-64 -12,-66 1.6 .5; -5,-72 0,-70 4,-72 1.6 .5; 30,-70 35,-68 38,-70 1.6 .5'},
 cover:{p:'-13,2! -17,-16 -27,-30 -38,-44 -45,-56 -39,-63 -28,-54 -17,-40! -20,-62 -22,-88 -18,-104 -11,-107 -7,-92 -4,-64! -5,-92 -3,-116 4,-122 10,-112 10,-88 8,-62! 12,-88 18,-108 25,-110 28,-98 25,-76 19,-54! 26,-72 35,-86 43,-84 41,-70 32,-44 20,-18 13,2!',
  g:'-38,-56 -28,-44 -17,-28 2.4 .5; -10,-70 -9,-48 -6,-18 3 .4; 6,-70 6,-46 3,-16 3 .4; 20,-62 17,-42 11,-16 3 .4; -16,-94 -12,-92 -9,-94 1.6 .5; 0,-104 4,-102 8,-104 1.6 .5; 19,-94 23,-92 26,-93 1.6 .5; -18,-78 -13,-75 -7,-78 2 .5; -3,-84 3,-81 9,-84 2 .5; 14,-78 20,-75 25,-77 2 .5'},
 tip:{p:'-12,2! -17,-18 -27,-38 -42,-58 -55,-74 -52,-83 -42,-79 -22,-58! -28,-76 -42,-92 -53,-100 -48,-108 -34,-101 -18,-84 -7,-62! -10,-86 -9,-110 -3,-120 4,-112 5,-88 5,-60! 13,-82 24,-102 33,-106 34,-96 26,-72 18,-48! 30,-66 43,-76 50,-70 43,-56 30,-34 17,-14 13,2!',
  g:'-46,-74 -32,-56 -18,-36 2.4 .5; -12,-68 -9,-48 -6,-18 3 .4; 5,-68 5,-46 3,-16 3 .4; 20,-58 16,-40 10,-16 3 .4; -34,-93 -28,-88 -25,-83 1.8 .5; -7,-96 -2,-94 3,-96 1.8 .5; 22,-88 27,-84 30,-84 1.8 .5; 34,-58 38,-54 42,-54 1.6 .5; -26,-78 -18,-72 -12,-72 2 .5'},
 grip:{p:'2,-13! -12,-19 -28,-24 -44,-22 -56,-12! -66,-2 -73,14 -69,21 -60,15 -52,4! -56,18 -58,33 -52,38 -45,28 -40,10! -41,26 -40,39 -33,42 -28,30 -26,13! -24,26 -20,36 -13,33 -12,20 -10,14 2,13!',
  g:'-64,6 -56,-5 -40,-12 2.6 .5; -52,22 -48,6 -34,-6 2.6 .5; -36,28 -34,10 -22,-3 2.6 .5; -18,24 -18,10 -8,-2 2.4 .5; -40,-18 -24,-17 -6,-10 2.4 .5'}};
function glove(c,k,cuffA){const{p,g}=GL[k];
  // shirt cuff, then the kid leather with its three buttons
  c.save();c.rotate(cuffA);key(c,spl('4,-17! 20,-19! 22,19! 4,17!'),PALE,2.6,INK);button(c,13,4,3.4);c.restore();
  key(c,spl(p),PALE,2.8,INK);gouge(c,INK,g);
  c.save();c.rotate(cuffA);const w=spl('-7,-15! 9,-18! 11,18! -7,15!');key(c,w,PALE,2.4,INK);c.lineWidth=1.4;c.strokeStyle=INK;c.beginPath();c.moveTo(-3,-14);c.quadraticCurveTo(-1,0,-3,14);c.stroke();for(const y of[-9,0,9]){c.beginPath();c.arc(4,y,2.5,0,TAU);c.fillStyle=INK;c.fill()}c.restore()}
// forward arm: sleeve and where the wrist comes to, for each mood
const ARM={
 idle:{s:'-300,-338! -328,-326 -348,-296 -354,-258 -349,-226! -368,-228 -388,-222! -395,-192! -372,-178 -342,-166 -316,-176 -302,-210 -298,-260 -304,-300!',w:[-394,-207],h:'offer',r:.08,a:0,g:'-332,-310 -340,-270 -334,-228 4 .5; -314,-316 -326,-260 -318,-200 3.4 .5; -384,-206 -360,-194 -330,-184 3.4 .5; -342,-222 -330,-212 -326,-198 3.4 .5; -374,-218 -362,-212 -350,-212 2.4 .5'},
 pleased:{s:'-292,-318! -306,-284 -346,-256 -392,-254 -420,-276 -414,-306 -380,-350 -346,-394! -312,-380! -328,-346 -344,-322 -318,-338!',w:[-323,-398],h:'tip',r:-.02,a:-PI/2+.38,g:'-404,-284 -380,-326 -342,-372 4 .5; -396,-268 -356,-272 -318,-298 4 .5; -384,-290 -362,-316 -340,-342 3 .5; -366,-290 -340,-300 -320,-318 3 .5'},
 sour:{s:'-300,-338! -328,-326 -347,-296 -352,-258 -349,-234! -372,-264! -405,-250! -392,-208 -362,-172 -332,-165 -312,-180 -300,-214 -298,-260 -304,-300!',w:[-393,-266],h:'stop',r:-.16,a:-PI/2-.32,g:'-338,-306 -340,-270 -336,-230 4 .5; -318,-316 -318,-260 -310,-200 3.4 .5; -396,-240 -376,-200 -340,-174 4 .5; -378,-250 -362,-214 -336,-190 3 .5'},
 laugh:{s:'-292,-322! -302,-288 -336,-252 -376,-240 -404,-260 -398,-290 -356,-326 -314,-364! -284,-338! -304,-314!',w:[-292,-360],h:'cover',r:.34,a:-PI/2+.7,g:'-390,-268 -360,-300 -314,-340 4 .5; -378,-254 -342,-268 -310,-298 4 .5; -366,-282 -340,-304 -308,-330 3 .5'}};
function arm(c,m){const A=ARM[m];key(c,spl(A.s),INK,4);gouge(c,BONE,A.g);c.save();c.translate(...A.w);c.rotate(A.r);glove(c,A.h,A.a-A.r);c.restore()}
// the other arm rests on a cane and never moves much. it has all night
function caneArm(c){
  c.lineCap='butt';c.lineWidth=13;c.strokeStyle=INK;c.beginPath();c.moveTo(-268,-150);c.lineTo(-284,8);c.stroke();c.lineWidth=8;c.strokeStyle=PALE;c.stroke();c.strokeStyle=INK;c.lineWidth=2;for(let i=0;i<8;i++){const y=-116+i*17,x=-271-i*1.75;c.beginPath();c.moveTo(x-4,y+4);c.lineTo(x+4,y-3);c.stroke()}
  c.lineCap='round';c.lineWidth=14;c.strokeStyle=INK;c.beginPath();c.moveTo(-276,-131);c.lineTo(-263,-129);c.stroke();c.lineWidth=9;c.strokeStyle=GOLD[3];c.stroke();c.lineWidth=3;c.strokeStyle=GOLD[5];c.beginPath();c.moveTo(-275,-133);c.lineTo(-271,-132);c.stroke();
  const s=spl('-162,-340! -136,-324 -118,-288 -112,-242 -116,-208 -140,-186 -180,-166 -218,-143! -229,-172! -200,-190 -168,-214! -163,-250 -162,-290!');key(c,s,INK,4);
  gouge(c,BONE,'-136,-306 -122,-262 -128,-214 4 .5; -148,-316 -138,-270 -144,-228 3.4 .5; -134,-196 -170,-178 -212,-156 4 .5; -162,-206 -186,-190 -214,-174 3 .5; -172,-216 -156,-216 -144,-206 3 .5');
  // knob under the glove
  key(c,spl('-280,-148! -286,-160 -281,-173 -267,-178 -253,-173 -248,-160 -254,-146!'),GOLD[3],3,INK);fill(c,GOLD[5],'-281,-160 -277,-169 -270,-172 -275,-164');
  c.save();c.translate(-222,-161);c.rotate(-.28);glove(c,'grip',0);c.restore()}
// ---------- the hat, seen from underneath, with nobody in it. (0,0) = middle of the brim
function hat(c){
  const crown=spl('-62,-2! -56,-44 -58,-96 -74,-150! -40,-160 0,-163 42,-160 76,-148! 60,-94 57,-42 64,-2!');key(c,crown,INK,4.5);
  c.save();c.clip(crown);halftone(c,crown,[-80,-166,80,0],5.4,.42,BONE,(x,y)=>clamp((x-26)/40)*clamp((66-x)/20)*.55);
  gouge(c,BONE,'-62,-140 -46,-90 -48,-38 6 .5; -46,-148 -34,-92 -36,-36 3.4 .5; -30,-152 -22,-96 -24,-40 2 .5; 62,-140 50,-92 52,-40 2.6 .5; -66,-150 0,-158 66,-148 2.6 .5');
  fill(c,RED,'-66,-44! -30,-34 6,-32 66,-44! 66,-14! 4,-4 -66,-14!');gouge(c,INK,'-50,-36 -52,-24 -50,-10 3 .5; 34,-34 38,-22 36,-8 3 .5');c.restore();
  // his card, tucked in the band. it is blank
  c.save();c.translate(14,-32);c.rotate(-.16);key(c,spl('-15,-26! 17,-26! 17,18! -15,18!'),PALE,2.6,INK);gouge(c,INK,'-9,10 0,10 11,10 1.8 .5');c.restore();
  const brim=spl('-124,-6! -126,-22 -108,-24 -84,-12 -46,0 0,4 48,0 86,-12 110,-26 128,-22 124,-4! 104,18 54,34 0,38 -56,34 -106,18');key(c,brim,INK,4.5);
  gouge(c,BONE,'-118,-16 -84,2 -30,8 3.6 .5; 118,-16 86,2 34,8 3.6 .5; -108,6 -88,20 -60,28 3 .5; 106,6 88,20 58,29 3 .5; -40,33 0,37 40,33 2.4 .5');
  const hole=spl('-62,14 -48,6 -20,1 6,1 36,3 58,9 64,16 52,24 22,29 -8,30 -40,27 -58,21');fill(c,INK,hole);c.save();c.clip(hole);fill(c,RED,'-66,14! -40,24 0,22 40,23 68,14! 66,34! -66,34!');gouge(c,INK,'-44,18 -42,24 -46,32 3 .4; -18,18 -17,25 -18,33 3 .4; 34,18 33,24 36,32 3 .4');fill(c,PALE,'2,23! 16,22! 17,28! 3,29!');c.restore();c.lineWidth=2;c.strokeStyle=BONE;c.stroke(hole)}
const SX=-54;
const HX=-238, HY=-500;
// it is a light, so it is gold. small and thin, with clear air all round it: a full disc in that place would be a head
function moonlet(c){key(c,spl('14,-26! -4,-27 -19,-18 -26,0 -19,18 -4,27 14,26! 3,18 -3,9 -5,0 -3,-9 3,-18'),GOLD[3],2.8,INK);gouge(c,GOLD[5],'-21,4 -20,-14 -4,-23 3.6 .5');gouge(c,GOLD[1],'-9,12 -4,20 6,24 2.4 .5')}
function coinFace(c){c.beginPath();c.arc(0,0,15,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(0,0,12.6,0,TAU);c.fillStyle=GOLD[2];c.fill();c.beginPath();c.arc(-.8,-.8,10.8,0,TAU);c.fillStyle=GOLD[3];c.fill();c.beginPath();c.arc(-.4,-.4,8,0,TAU);c.lineWidth=1.6;c.strokeStyle=GOLD[1];c.stroke();fill(c,GOLD[1],'-3,-6 3,-5 4,0 1,5 -3,6! 0,0');gouge(c,GOLD[5],'-9,2 -8,-7 1,-10 2.4 .5')}
// ---------- plates and acting
const A={s:0}, M={m:'idle',p:'idle',t:-9}, MOODS=['idle','pleased','sour','laugh'], ok=m=>MOODS.includes(m)?m:'idle';
function bake(s){if(A.s===s)return;A.s=s;A.cape=sprite(900,380,s,cape,-416,-362);A.body=sprite(290,480,s,c=>{wings(c);coat(c)},-374,-460);A.nb=sprite(120,66,s,neckBack,-296,-396);A.nf=sprite(132,130,s,neckFront,-304,-368);A.cane=sprite(190,350,s,caneArm,-296,-340);
  A.hat=sprite(270,216,s,hat,-134,-172);A.moon=sprite(72,96,s,moonlet,-48,-48);A.coin=sprite(32,32,s,coinFace,-16,-16);A.arm={};for(const m of MOODS)A.arm[m]=sprite(320,390,s,c=>arm(c,m),-530,-540)}
const back=q=>{q=clamp(q)-1;return 1+q*q*(2.4*q+1.4)}; // overshoot
const HAT={idle:[-.07,0,0],pleased:[.17,10,-4],sour:[-.16,-6,68],laugh:[.06,4,-16]}; // tilt, dx, dy
function draw(c,t,o={}){const{talk=0,gust=0,layer,moon=true,calm=false}=o,m=ok(o.mood);if(!A.s)bake(c.getTransform().a||2);
  if(layer==='front')return;
  if(M.m!==m){M.p=M.m;M.m=m;M.t=t}const dt=max(0,t-M.t),e=back(dt*4),kick=calm?0:exp(-dt*6)*sin(dt*20),t12=floor(t*12)/12;
  const br=sin(t*.95),lau=m==='laugh'&&!calm?abs(sin(t12*13)):0,say=talk?(talk===true?1:talk)*max(0,sin(t12*17)*.6+sin(t12*11)*.4):0;
  c.save();if(!layer){c.beginPath();c.rect(-620,-760,1160,760);c.clip()}c.translate(SX,0);
  put(c,A.cape);
  if(moon){c.save();c.translate(-230,-426);c.rotate(-.42);put(c,A.moon);c.restore()} // it does not sway when he does
  c.save();c.translate(br*1.6+lau*1.5,br*1.2-lau*4);put(c,A.body);put(c,A.nb);put(c,A.nf);put(c,A.cane);c.restore();
  // hat: held up by manners alone
  const a=HAT[M.p],b=HAT[m],q=i=>lerp(a[i],b[i],e);c.save();c.translate(HX+q(1)+br*3,HY+q(2)+sin(t*1.3)*2.4-lau*15-say*7);c.rotate(q(0)+sin(t*.6)*.03+kick*.08+gust*.05*sin(t*7)-say*.05+(m==='laugh'?sin(t12*13)*.09:0));put(c,A.hat);c.restore();
  // arm: swings in from the shoulder and arrives a little too far
  c.save();c.translate(-314,-308);const wag=m==='sour'?sin(floor(t*8)/8*5)*.05:m==='idle'?sin(t*.8)*.02:0;c.rotate((1-e)*(m==='idle'?-.34:.34)+wag-say*.05);c.translate(314+br*1.6+lau*1.5,308+br*1.2-lau*4);put(c,A.arm[m]);
  if(m==='idle'){const u=(t%6)/6,to=u<.16?sin(u/.16*PI):0,w=cos(t*(to?14:2.6));c.save();c.translate(-462,-262-to*96+sin(t*1.9)*3);c.scale(abs(w)<.14?.14*(w<0?-1:1):w,1);c.rotate(.2);put(c,A.coin);c.restore()}
  c.restore();c.restore()}
function whole(c,m,mo=1){cape(c);if(mo){c.save();c.translate(-230,-426);c.rotate(-.42);moonlet(c);c.restore()}wings(c);coat(c);neckBack(c);neckFront(c)}
const hatAt=(c,m)=>{const h=HAT[m];c.save();c.translate(HX+h[1],HY+h[2]);c.rotate(h[0]);hat(c);c.restore()};
function bust(c,m='idle'){m=ok(m);c.save();c.beginPath();c.rect(0,0,200,200);c.clip();c.scale(.5,.5);c.translate(442,652);whole(c,m);hatAt(c,m);if(m!=='idle')arm(c,m);c.restore()}
function drawSmall(c,m='idle'){m=ok(m);c.save();c.scale(.262,.262);c.translate(424,666);wings(c);neckBack(c);neckFront(c);c.save();c.translate(-232,-428);c.rotate(-.42);moonlet(c);c.restore();hatAt(c,m);c.restore()}
export default { id:'tam', w:520, h:650, right:415, bake, draw, bust, drawSmall,
  speech:{ x:-182, y:-176, w:178, h:150, col:PALE, by:GOLD[4] }, wide:{ x:-164, y:-180, w:400, h:150, col:PALE, by:GOLD[4] } };
