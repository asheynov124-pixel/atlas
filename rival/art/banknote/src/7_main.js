/* ---------- 6. camera, input, loop ---------- */
const lim=()=>{cam.z=clamp(cam.z,.42,4.2);cam.x=clamp(cam.x,60,1860);cam.y=clamp(cam.y,40,1330)};
let MAXD=3;function resize(){VW=innerWidth;VH=innerHeight;DPR=Math.min(MAXD,window.devicePixelRatio||1);cv.width=Math.round(VW*DPR);cv.height=Math.round(VH*DPR);cv.style.width=VW+'px';cv.style.height=VH+'px';newPlate();layoutHud()}
function newPlate(){old=plate&&plate.m.size?plate:old;plate=new Plate(cam.z*DPR);vehicleAtlas(plate.S)}
function drawPlate(p,layer,S,ox,oy,budget){const K=S/p.S,t=TS*K;const i0=Math.floor(-ox/t),i1=Math.floor((cv.width-ox)/t),j0=Math.floor(-oy/t),j1=Math.floor((cv.height-oy)/t);let miss=0;const L=[];for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++)L.push([i,j]);if(budget){const ci=(i0+i1)/2,cj=(j0+j1)/2;L.sort((a,b)=>Math.hypot(a[0]-ci,a[1]-cj)-Math.hypot(b[0]-ci,b[1]-cj))}
  for(const [i,j] of L){const T=p.get(i,j,budget>0&&!p.m.has(i+','+j)?budget-->0:false);if(!T){miss++;continue}const x=Math.round(i*t+ox),y=Math.round(j*t+oy);g.drawImage(layer?T.b:T.a,x,y,Math.round((i+1)*t+ox)-x,Math.round((j+1)*t+oy)-y)}return miss}
let last=0,TT=0,pend=1,slow=0,seen=0;const LOW=window.__ALL||0;
function tick(now){frame++;if(!pend){slow+=now-last;if(++seen===150){if(slow/seen>24&&DPR>2&&!window.__fast){DPR=2;MAXD=2;resize()}slow=seen=0}}const dt=Math.min(.05,(now-last)/1000||.016);last=now;TT+=dt;if(!drag&&(Math.abs(vel[0])+Math.abs(vel[1])>4)){cam.x-=vel[0]*dt/cam.z;cam.y-=vel[1]*dt/cam.z;vel[0]*=Math.exp(-dt*5);vel[1]*=Math.exp(-dt*5);lim()}
  const S=cam.z*DPR;if(Math.abs(S-plate.S)>1e-6&&now>settle)newPlate();const ox=Math.round(cv.width/2-cam.x*S),oy=Math.round(cv.height/2-cam.y*S);
  g.setTransform(1,0,0,1,0,0);g.imageSmoothingEnabled=true;if(pend||S!==plate.S){const K=S/over.s;g.fillStyle=INK.paper;g.fillRect(0,0,cv.width,cv.height);g.drawImage(over.c,over.x0*S+ox,over.y0*S+oy,over.w*S,over.h*S)}
  if(old&&(pend||S!==plate.S)){drawPlate(old,0,S,ox,oy,0);drawPlate(old,1,S,ox,oy,0)}
  const mv=S!==plate.S;pend=drawPlate(plate,0,S,ox,oy,mv?0:(window.__fast?99:1));if(!pend&&old&&!mv){old.trim(0);old=null}
  const t0=performance.now();live(dt,TT);g.setTransform(1,0,0,1,0,0);drawPlate(plate,1,S,ox,oy,0);above(dt,TT);STAT.live+=performance.now()-t0;STAT.frames++;tickHud(dt);if(frame%60===0)plate.trim(Math.ceil(cv.width/TS+2)*Math.ceil(cv.height/TS+2)+6);window.__ready=!pend;requestAnimationFrame(tick)}
let drag=null,vel=[0,0],pin=null,moved=0;const pts=new Map();
cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);drag=[e.clientX,e.clientY,performance.now()];moved=0;vel=[0,0];pin=null});
cv.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;pts.set(e.pointerId,[e.clientX,e.clientY]);if(pts.size===2){const [a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]),m=[(a[0]+b[0])/2,(a[1]+b[1])/2];if(pin){cam.x-=(m[0]-pin.m[0])/cam.z;cam.y-=(m[1]-pin.m[1])/cam.z;zoomAt(m[0],m[1],d/pin.d)}pin={d,m};moved=99;return}
  if(!drag)return;const dx=e.clientX-drag[0],dy=e.clientY-drag[1],n=performance.now(),q=Math.max(8,n-drag[2])/1000;moved+=Math.abs(dx)+Math.abs(dy);vel=[lerp(vel[0],dx/q,.4),lerp(vel[1],dy/q,.4)];cam.x-=dx/cam.z;cam.y-=dy/cam.z;lim();drag=[e.clientX,e.clientY,n]});
const up=e=>{pts.delete(e.pointerId);pin=null;if(!pts.size){if(moved<7&&e.type==='pointerup'){vel=[0,0];pick(e.clientX,e.clientY)}drag=null}else drag=[...[...pts.values()][0],performance.now()]};cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
function zoomAt(x,y,k){const wx=cam.x+(x-VW/2)/cam.z,wy=cam.y+(y-VH/2)/cam.z;cam.z=clamp(cam.z*k,.42,4.2);cam.x=wx-(x-VW/2)/cam.z;cam.y=wy-(y-VH/2)/cam.z;lim();settle=performance.now()+170}
cv.addEventListener('wheel',e=>{e.preventDefault();if(e.ctrlKey||Math.abs(e.deltaY)>=Math.abs(e.deltaX)&&!e.shiftKey)zoomAt(e.clientX,e.clientY,Math.exp(-e.deltaY*(e.ctrlKey?.012:.0016)));else{cam.x+=e.deltaX/cam.z;lim()}},{passive:false});
document.addEventListener('gesturestart',e=>e.preventDefault());
function pick(x,y){const wx=cam.x+(x-VW/2)/cam.z,wy=cam.y+(y-VH/2)/cam.z;let hit=null;for(const b of CITY){if(b.type==='fabric')continue;const w=b.F.w/2+4;const by=b.c[1]*KY;if(inside(b.P,wx,wy/KY)||(Math.abs(wx-b.c[0])<w*.8&&wy<by&&wy>by-HEIGHT(b)*KZ*.75))hit=b}if(hit){SEL=hit;panel()}}
SEL=(()=>{let L=OWN('you').filter(b=>b.type==='theatre'&&b.level<4);if(!L.length)L=OWN('you').filter(b=>b.level===3);return L.sort((a,b)=>Math.hypot(a.c[0]-880,a.c[1]-620)-Math.hypot(b.c[0]-880,b.c[1]-620))[0]})();
puffSprite();if(innerWidth>820)Object.assign(cam,{x:955,y:592,z:.86});else Object.assign(cam,{x:838,y:552,z:.68});
{const q=new URLSearchParams(location.hash.slice(1));for(const k of ['x','y','z'])if(q.has(k))cam[k]=+q.get(k)}
overview();resize();addEventListener('resize',resize);document.fonts&&document.fonts.ready.then(()=>{lastFig='';layoutHud()});requestAnimationFrame(tick);
window.__city={CITY,PLOTS,EDGES,STAT,cam,OWN,FIRE};
