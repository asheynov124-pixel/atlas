// TAM NOBODY, lender. A superb coat, buttoned gloves, a tall hat, and nothing at all between collar and brim.
// Local units: (0,0) is the bottom right corner on a phone, plank top y=0, he faces left. The red lining runs on to x=+450 for wide screens.
// draw(c,t,{mood,talk,gust,layer,moon,calm}): the gap is truly empty. moon (default true) hangs a small far moon behind it;
// pass moon:false when the real Moon stands behind the gap (centre of the gap is about (-236,-412)).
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
  const w=spl('-288,-344! -240,-330 -196,-346! -218,-268 -256,-162! -284,-250');key(c,w,PALE,0);c.save();c.clip(w);
  const r=rng(41);c.fillStyle=INK;for(let j=0;j<24;j++){const y=-330+j*7.2;let x=-292+r()*6;while(x<-196){const L=3+r()*13;c.fillRect(x,y+(x+240)*.05,L,j%7===3?3.4:2);x+=L+2.6}}
  c.fillStyle=PALE;c.fill(cut('-246,-330 -250,-250 -256,-166 9 .4'));c.lineWidth=1.6;c.strokeStyle=INK;c.beginPath();c.moveTo(-243,-330);c.quadraticCurveTo(-248,-250,-256,-164);c.stroke();c.restore();
  for(const[x,y]of[[-251,-262],[-253,-238],[-255,-214]])button(c,x,y,4.2);
  // watch chain
  c.lineWidth=4.6;c.strokeStyle=INK;const ch=spl('-254,-226! -244,-206 -226,-208 -214,-230!',false);c.stroke(ch);c.setLineDash([3.4,1.6]);c.lineWidth=2.6;c.strokeStyle=GOLD[3];c.stroke(ch);c.setLineDash([]);
  // lapels, satin
  const L=spl('-290,-350! -318,-320 -330,-288! -310,-284! -316,-266! -286,-212 -257,-160! -274,-238 -284,-300!'),Rr=spl('-194,-352! -164,-326 -148,-290! -170,-284! -162,-262! -204,-212 -257,-160! -222,-250 -206,-310!');
  for(const q of[L,Rr]){key(c,q,INK,2.6);halftone(c,q,[-332,-352,-146,-158],5,.42,BONE,(x,y)=>clamp(sin((x*.8-y*.5)*.045)*.9-.25)*.5)}
  gouge(c,BONE,'-318,-300 -300,-240 -270,-190 3 .5; -166,-300 -200,-240 -240,-184 3 .5; -308,-316 -298,-280 -284,-240 2 .5; -182,-318 -200,-270 -222,-226 2 .5');
  // a buttonhole with a red thing in it that is not quite a flower
  key(c,spl('-184,-296! -190,-306 -182,-312 -176,-306! -170,-314 -160,-308 -166,-298! -158,-292 -164,-282 -173,-286! -178,-278 -188,-284 -184,-292!'),RED,2.4);c.fillStyle=INK;c.beginPath();c.arc(-174,-297,3,0,TAU);c.fill();
  for(const[x,y]of[[-284,-150],[-290,-116],[-226,-152],[-222,-118]])button(c,x,y,6.2)}
// ---------- the collar that goes round nobody: back wall, hole, front wall
function neckBack(c){key(c,spl('-290,-356! -288,-378 -262,-388 -236,-390 -208,-388 -186,-380 -182,-358! -200,-340 -236,-334 -272,-340'),PALE,2.6,INK);
  fill(c,INK,'-284,-360! -276,-374 -256,-380 -236,-381 -212,-380 -194,-374 -188,-360! -204,-346 -236,-340 -268,-346');fill(c,RED2,'-280,-356! -264,-364 -236,-366 -208,-364 -192,-356! -206,-344 -236,-338 -266,-344');gouge(c,INK,'-268,-362 -262,-352 -262,-342 4 .4; -240,-366 -238,-354 -240,-342 4 .4; -212,-364 -212,-352 -216,-342 4 .4');
  // tailor's label at the back of the neck
  fill(c,PALE,'-248,-377! -224,-377! -225,-369! -247,-369!');gouge(c,INK,'-245,-373 -236,-374 -227,-373 1.8 .5')}
function neckFront(c){
  const b=spl('-292,-360! -280,-350 -258,-343 -236,-341 -212,-343 -192,-350 -181,-362! -182,-336 -200,-322 -240,-316 -276,-322 -290,-338');key(c,b,PALE,2.8,INK);
  key(c,spl('-292,-360! -300,-346 -296,-330 -270,-318! -264,-336 -272,-348'),PALE,2.4,INK);key(c,spl('-181,-362! -174,-346 -180,-330 -208,-316! -214,-334 -204,-348'),PALE,2.4,INK);
  gouge(c,INK,'-290,-350 -290,-338 -276,-326 2.6 .5; -184,-350 -186,-338 -202,-324 2.6 .5');
  // cravat, tied with great care round a gap
  key(c,spl('-262,-322! -270,-306 -276,-284 -262,-262 -242,-248! -222,-264 -210,-286 -216,-308 -224,-322!'),INK,3);key(c,spl('-264,-334! -240,-328 -218,-335! -212,-318 -222,-306! -242,-302 -262,-306! -270,-320'),INK,2.6);
  gouge(c,BONE,'-256,-300 -262,-280 -250,-262 3 .5; -240,-300 -240,-278 -242,-256 3 .5; -226,-302 -222,-284 -234,-264 3 .5; -258,-326 -254,-318 -258,-310 2.4 .5; -230,-326 -230,-318 -224,-311 2.4 .5');button(c,-242,-289,5)}
// ---------- gloves. wrist at (0,0). each a pose he has practised
const GL={
 offer:{p:'2,-13! -12,-15 -20,-28 -29,-40 -37,-39 -36,-28 -30,-14! -44,-9 -58,-14 -74,-24 -83,-24 -83,-16 -67,-5! -80,-8 -90,-4 -86,4 -68,6! -78,11 -79,18 -64,18! -64,25 -55,28 -42,21 -20,17 2,14!',
  g:'-28,-34 -26,-24 -20,-12 2.6 .5; -78,-20 -64,-11 -50,-7 2 .5; -84,-2 -68,0 -52,-1 2 .5; -74,14 -60,11 -46,10 2 .5; -44,-4 -32,4 -16,6 3 .5; -40,14 -26,10 -14,10 2 .5'},
 finger:{p:'-13,2! -15,-14 -24,-22 -34,-30 -36,-39 -27,-42 -15,-35! -16,-46! -17,-66 -15,-88 -8,-95 0,-89 2,-66 3,-47! 11,-53 18,-48 17,-39! 25,-40 27,-31 21,-25! 25,-20 22,-11 15,-8 13,2!',
  g:'-30,-36 -20,-32 -8,-32 2.4 .5; -10,-88 -8,-70 -8,-50 2.2 .5; 4,-46 9,-42 10,-34 2.4 .5; 13,-36 16,-30 14,-22 2.4 .5; -6,-28 -4,-16 -5,-4 2.2 .5; 3,-28 4,-16 3,-4 2.2 .5; 11,-20 10,-12 8,-4 2 .5'},
 cover:{p:'-14,2! -19,-18 -28,-31 -40,-46 -42,-57 -33,-57 -19,-42! -18,-60 -18,-80 -11,-87 -4,-80 -3,-62! -3,-84 -1,-95 7,-97 13,-88 12,-64! 15,-82 20,-91 28,-88 29,-77 25,-57! 31,-69 38,-73 42,-66 39,-49 30,-26 18,-10 14,2!',
  g:'-36,-52 -28,-42 -20,-32 2.4 .5; -11,-80 -11,-64 -11,-46 2.2 .5; 5,-88 4,-68 3,-48 2.2 .5; 21,-82 19,-66 15,-48 2.2 .5; 35,-66 32,-52 25,-38 2.2 .5; -7,-38 -5,-24 -6,-8 2.2 .5; 3,-38 3,-24 2,-8 2.2 .5; 13,-36 12,-24 9,-8 2.2 .5'},
 tip:{p:'-13,2! -17,-18 -26,-36 -37,-52 -47,-64 -43,-73 -32,-69 -19,-53! -22,-64 -33,-80 -37,-89 -29,-93 -19,-84 -8,-61! -9,-82 -5,-96 4,-96 7,-82 5,-59! 14,-78 23,-85 29,-78 22,-57 16,-45! 28,-57 38,-59 39,-50 29,-36 17,-19 13,2!',
  g:'-40,-66 -30,-54 -20,-40 2.4 .5; -30,-86 -22,-74 -14,-58 2.2 .5; -1,-88 -1,-74 -2,-56 2.2 .5; 22,-76 16,-64 10,-52 2.2 .5; 32,-52 25,-44 17,-34 2.2 .5; -7,-36 -4,-22 -6,-8 2.2 .5; 3,-36 4,-22 2,-8 2.2 .5'},
 grip:{p:'2,-15! -14,-19 -28,-22 -43,-18 -52,-9! -60,-5 -60,5 -52,8! -58,13 -56,21 -47,21! -49,28 -42,34 -34,30! -31,36 -22,35 -20,27! -10,19 2,15!',
  g:'-54,0 -42,1 -30,-1 2.6 .4; -50,15 -40,13 -28,12 2.6 .4; -41,27 -33,23 -24,21 2.4 .4; -36,-12 -22,-13 -8,-9 2.4 .5; -20,2 -12,2 -4,1 2 .5; -18,9 -10,9 -4,8 2 .5'}};
function glove(c,k,cuffA){const{p,g}=GL[k];
  // shirt cuff, then the kid leather with its three buttons
  c.save();c.rotate(cuffA);key(c,spl('4,-17! 20,-19! 22,19! 4,17!'),PALE,2.6,INK);button(c,13,4,3.4);c.restore();
  key(c,spl(p),PALE,2.8,INK);gouge(c,INK,g);
  c.save();c.rotate(cuffA);const w=spl('-7,-15! 9,-18! 11,18! -7,15!');key(c,w,PALE,2.4,INK);c.lineWidth=1.4;c.strokeStyle=INK;c.beginPath();c.moveTo(-3,-14);c.quadraticCurveTo(-1,0,-3,14);c.stroke();for(const y of[-9,0,9]){c.beginPath();c.arc(4,y,2.5,0,TAU);c.fillStyle=INK;c.fill()}c.restore()}
// forward arm: sleeve and where the wrist comes to, for each mood
const ARM={
 idle:{s:'-296,-332! -332,-326 -352,-294 -354,-254 -350,-226! -374,-228 -390,-222! -396,-190! -372,-172 -336,-156 -304,-168 -288,-210 -286,-284!',w:[-396,-206],h:'offer',r:.1,a:0,g:'-338,-306 -340,-270 -336,-230 4 .5; -318,-316 -318,-260 -310,-200 3.4 .5; -386,-204 -360,-190 -326,-178 3.4 .5; -346,-222 -334,-212 -330,-196 3 .5; -300,-300 -300,-250 -298,-216 3 .5'},
 pleased:{s:'-292,-318! -306,-284 -346,-256 -392,-254 -420,-276 -414,-306 -380,-350 -346,-394! -312,-380! -328,-346 -344,-322 -318,-338!',w:[-323,-398],h:'tip',r:-.02,a:-PI/2+.38,g:'-404,-284 -380,-326 -342,-372 4 .5; -396,-268 -356,-272 -318,-298 4 .5; -384,-290 -362,-316 -340,-342 3 .5; -366,-290 -340,-300 -320,-318 3 .5'},
 sour:{s:'-296,-332! -332,-326 -352,-294 -352,-254 -350,-232! -372,-264! -408,-248! -394,-204 -360,-164 -324,-154 -298,-174 -286,-214 -286,-284!',w:[-393,-266],h:'finger',r:-.08,a:-PI/2-.32,g:'-338,-306 -340,-270 -336,-230 4 .5; -318,-316 -318,-260 -310,-200 3.4 .5; -396,-240 -376,-200 -340,-174 4 .5; -378,-250 -362,-214 -336,-190 3 .5; -300,-300 -300,-250 -298,-216 3 .5'},
 laugh:{s:'-292,-322! -302,-288 -336,-252 -376,-240 -404,-260 -398,-290 -356,-326 -314,-364! -284,-338! -304,-314!',w:[-292,-360],h:'cover',r:.34,a:-PI/2+.7,g:'-390,-268 -360,-300 -314,-340 4 .5; -378,-254 -342,-268 -310,-298 4 .5; -366,-282 -340,-304 -308,-330 3 .5'}};
function arm(c,m){const A=ARM[m];key(c,spl(A.s),INK,4);gouge(c,BONE,A.g);c.save();c.translate(...A.w);c.rotate(A.r);glove(c,A.h,A.a-A.r);c.restore()}
// the other arm rests on a cane and never moves much. it has all night
function caneArm(c){
  c.lineCap='round';c.lineWidth=13;c.strokeStyle=BONE;c.beginPath();c.moveTo(-262,-150);c.lineTo(-284,4);c.stroke();c.lineWidth=7;c.strokeStyle=INK;c.stroke();c.lineWidth=1.8;c.strokeStyle=BONE;c.beginPath();c.moveTo(-262,-130);c.lineTo(-280,-10);c.stroke();
  const s=spl('-166,-334! -138,-322 -118,-286 -112,-240 -116,-206 -140,-184 -180,-164 -216,-142! -228,-172! -200,-190 -172,-214! -174,-250 -180,-290!');key(c,s,INK,4);
  gouge(c,BONE,'-136,-306 -122,-262 -128,-214 4 .5; -152,-312 -140,-266 -146,-226 3.4 .5; -134,-196 -170,-178 -212,-156 4 .5; -162,-206 -186,-190 -214,-174 3 .5; -172,-216 -156,-216 -144,-206 3 .5');
  // knob under the glove
  key(c,spl('-276,-170! -278,-184 -266,-194 -252,-190 -246,-178 -250,-166!'),GOLD[3],3,INK);fill(c,GOLD[5],'-272,-180 -268,-188 -262,-189 -267,-182');
  c.save();c.translate(-222,-157);c.rotate(-.42);glove(c,'grip',0);c.restore()}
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
  const hole=spl('-58,16! -44,8 0,4 46,8 60,16! 44,26 0,30 -44,26');fill(c,RED,hole);c.save();c.clip(hole);fill(c,INK,'-60,18! -44,6 0,0 46,6 62,18! 40,12 0,10 -40,12');gouge(c,INK,'-36,8 -30,16 -34,26 4 .4; -10,8 -8,16 -8,28 3 .4; 20,8 20,16 18,28 3 .4; 44,8 38,16 40,26 4 .4');fill(c,PALE,'-2,17! 12,16! 13,23! -1,24!');c.restore();c.lineWidth=2;c.strokeStyle=BONE;c.stroke(hole)}
const HX=-238, HY=-474;
function moonlet(c){const r=34;c.beginPath();c.arc(0,0,r,0,TAU);c.fillStyle=PALE;c.fill();const m=new Path2D();m.arc(0,0,r,0,TAU);
  halftone(c,m,[-r,-r,r,r],4.4,.42,INK,(x,y)=>clamp((x*.8+y*.6-2)/34)*.95+.3*clamp(1-hypot((x+12)/11,(y+8)/8))+.26*clamp(1-hypot((x+2)/9,(y-14)/6)));
  c.lineWidth=2.6;c.strokeStyle=INK;c.stroke(m)}
function coinFace(c){c.beginPath();c.arc(0,0,15,0,TAU);c.fillStyle=INK;c.fill();c.beginPath();c.arc(0,0,12.6,0,TAU);c.fillStyle=GOLD[2];c.fill();c.beginPath();c.arc(-.8,-.8,10.8,0,TAU);c.fillStyle=GOLD[3];c.fill();c.beginPath();c.arc(-.4,-.4,8,0,TAU);c.lineWidth=1.6;c.strokeStyle=GOLD[1];c.stroke();fill(c,GOLD[1],'-3,-6 3,-5 4,0 1,5 -3,6! 0,0');gouge(c,GOLD[5],'-9,2 -8,-7 1,-10 2.4 .5')}
// ---------- plates and acting
const A={s:0}, M={m:'idle',p:'idle',t:-9}, MOODS=['idle','pleased','sour','laugh'], ok=m=>MOODS.includes(m)?m:'idle';
function bake(s){if(A.s===s)return;A.s=s;A.cape=sprite(900,380,s,cape,-416,-362);A.body=sprite(290,480,s,c=>{wings(c);coat(c)},-374,-460);A.nb=sprite(120,66,s,neckBack,-296,-396);A.nf=sprite(132,130,s,neckFront,-304,-368);A.cane=sprite(190,350,s,caneArm,-296,-340);
  A.hat=sprite(270,216,s,hat,-134,-172);A.moon=sprite(72,72,s,moonlet,-36,-36);A.coin=sprite(32,32,s,coinFace,-16,-16);A.arm={};for(const m of MOODS)A.arm[m]=sprite(230,350,s,c=>arm(c,m),-490,-500)}
const back=q=>{q=clamp(q)-1;return 1+q*q*(2.4*q+1.4)}; // overshoot
const HAT={idle:[-.07,0,0],pleased:[.17,10,-4],sour:[-.16,-6,44],laugh:[.06,4,-16]}; // tilt, dx, dy
function draw(c,t,o={}){const{talk=0,gust=0,layer,moon=true,calm=false}=o,m=ok(o.mood);if(!A.s)bake(c.getTransform().a||2);
  if(layer==='front')return;
  if(M.m!==m){M.p=M.m;M.m=m;M.t=t}const dt=max(0,t-M.t),e=back(dt*4),kick=calm?0:exp(-dt*6)*sin(dt*20),t12=floor(t*12)/12;
  const br=sin(t*.95),lau=m==='laugh'&&!calm?abs(sin(t12*13)):0,say=talk?(talk===true?1:talk)*max(0,sin(t12*17)*.6+sin(t12*11)*.4):0;
  c.save();if(!layer){c.beginPath();c.rect(-560,-760,1100,760);c.clip()}
  put(c,A.cape);
  if(moon){c.save();c.translate(-232+br*-1.5,-414);put(c,A.moon);c.restore()} // it does not sway when he does
  c.save();c.translate(br*1.6+lau*1.5,br*1.2-lau*4);put(c,A.body);put(c,A.nb);put(c,A.nf);put(c,A.cane);c.restore();
  // hat: held up by manners alone
  const a=HAT[M.p],b=HAT[m],q=i=>lerp(a[i],b[i],e);c.save();c.translate(HX+q(1)+br*3,HY+q(2)+sin(t*1.3)*2.4-lau*15-say*7);c.rotate(q(0)+sin(t*.6)*.03+kick*.08+gust*.05*sin(t*7)-say*.05+(m==='laugh'?sin(t12*13)*.09:0));put(c,A.hat);c.restore();
  // arm: swings in from the shoulder and arrives a little too far
  c.save();c.translate(-314,-308);const wag=m==='sour'?sin(floor(t*8)/8*5)*.05:m==='idle'?sin(t*.8)*.02:0;c.rotate((1-e)*(m==='idle'?-.7:.7)+wag-say*.05);c.translate(314+br*1.6+lau*1.5,308+br*1.2-lau*4);put(c,A.arm[m]);
  if(m==='idle'){const u=(t%6)/6,to=u<.16?sin(u/.16*PI):0,w=cos(t*(to?14:2.6));c.save();c.translate(-446,-252-to*96+sin(t*1.9)*3);c.scale(abs(w)<.14?.14*(w<0?-1:1):w,1);c.rotate(.2);put(c,A.coin);c.restore()}
  c.restore();c.restore()}
function whole(c,m,mo=1){cape(c);if(mo){c.save();c.translate(-232,-414);moonlet(c);c.restore()}wings(c);coat(c);neckBack(c);neckFront(c)}
const hatAt=(c,m)=>{const h=HAT[m];c.save();c.translate(HX+h[1],HY+h[2]);c.rotate(h[0]);hat(c);c.restore()};
function bust(c,m='idle'){m=ok(m);c.save();c.beginPath();c.rect(0,0,200,200);c.clip();c.scale(.5,.5);c.translate(442,652);whole(c,m);hatAt(c,m);if(m!=='idle')arm(c,m);c.restore()}
function drawSmall(c,m='idle'){m=ok(m);c.save();c.scale(.35,.35);c.translate(380,650);wings(c);c.save();c.beginPath();c.rect(-380,-420,300,56);c.restore();neckBack(c);neckFront(c);c.save();c.translate(-232,-414);moonlet(c);c.restore();hatAt(c,m);c.restore()}
export default { id:'tam', w:460, h:650, right:450, bake, draw, bust, drawSmall,
  speech:{ x:-128, y:-176, w:124, h:150, col:PALE, by:GOLD[4] }, wide:{ x:-110, y:-180, w:380, h:150, col:PALE, by:GOLD[4] } };
