/* ───────────── game surface ───────────── */
const $=id=>document.getElementById(id);let money=48.2e6,sel=null;
const fig=n=>n>=1e9?[(n/1e9).toFixed(2),'billion']:n>=1e6?[(n/1e6).toFixed(n<1e8?1:0),'million']:[Math.round(n).toLocaleString('en-GB'),''];
const words=n=>{const f=fig(n);return f[1]?f[0]+' '+f[1]:f[0]};
const rate=o=>biz.reduce((s,b)=>s+(b.owner===o?b.income:0),0);
function tallies(){const y=biz.filter(b=>b.owner===1).length,r=biz.filter(b=>b.owner===2).length;$('ny').textContent=y;$('nr').textContent=r;const a=rate(1),b=rate(2);$('sh').style.width=(a/(a+b)*100).toFixed(1)+'%';$('rate').textContent='+ '+Math.round(a).toLocaleString('en-GB')+' a second'}
function select(o){sel=o;const mine=o.owner===1,cost=o.cost;$('nm').textContent=o.name;$('kd').textContent=o.type==='hq'?'Your headquarters':(TYPES[o.type].name+', '+({waterfront:'the Waterfront',foundry:'Ironside',market:'Cornmarket',theatre:'Theatreland',financial:'the Exchange quarter'}[o.d]));
  $('inc').textContent=o.trouble?'Dark. Losing 6,120':words(o.income);$('incl').textContent=o.trouble?'every second it burns':'earned every second';$('lv').innerHTML=[1,2,3,4].map(i=>`<i class="${i<=o.level?'on':''}"></i>`).join('');
  const max=o.level>=4;const v=$('act');v.className=mine?(o.trouble?'fire':''):o.owner===2?'cold':'';$('a1').textContent=o.trouble?'Send the engines':mine?(max?'Finest in the city':'Raise to level '+(o.level+1)):o.owner===2?'Bid against Thorne':'Buy the freehold';$('a2').textContent=o.trouble?'240,000':mine&&max?'Fully lit':words(o.owner===2?cost*2.4:cost);
  $('gain').textContent=o.trouble?'Lamps back on by nine o’clock':mine?(max?'Every window earning':'Lights '+(o.level===3?'every window':'forty more windows')+', +'+Math.round(o.income*.75).toLocaleString('en-GB')+' a second'):o.owner===2?'Held by Octavia Thorne':'Unlit and unclaimed';
  $('card').dataset.own=o.owner;buildSel(o);photograph(o,$('ph'))}
function act(){const o=sel;if(!o)return;if(o.trouble){if(money<240000)return;money-=240000;delete o.trouble}else if(o.owner===1&&o.level<4){if(money<o.cost)return;money-=o.cost;o.level++}else if(o.owner!==1){const c=o.owner===2?o.cost*2.4:o.cost;if(money<c)return;money-=c;o.owner=1}else return;economics(o);refresh();select(o);tallies()}
function refresh(){rebuildBiz();placeLamps();paintLight();buildSprites();buildTraffic();buildMoney();dirty=true}
/* input */
const pts=new Map();let moved=0,pinch=0,vel=[0,0];
const lim=()=>{cam.d=clamp(cam.d,130,PORTRAIT()?1350:1500);cam.x=clamp(cam.x,-420,420);cam.z=clamp(cam.z,-420,430)};
cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);moved=0;vel=[0,0];pinch=0});
cv.addEventListener('pointermove',e=>{const p=pts.get(e.pointerId);if(!p)return;if(pts.size===1){const a=ground(...p),b=ground(e.clientX,e.clientY);cam.x+=a[0]-b[0];cam.z+=a[1]-b[1];vel=[a[0]-b[0],a[1]-b[1]];moved+=Math.hypot(e.clientX-p[0],e.clientY-p[1])}pts.set(e.pointerId,[e.clientX,e.clientY]);if(pts.size===2){const[a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pinch)zoomAt((a[0]+b[0])/2,(a[1]+b[1])/2,pinch/d);pinch=d;moved=99}lim();setCam()});
const up=e=>{if(pts.size===1&&moved<7)pick(e.clientX,e.clientY);pts.delete(e.pointerId);pinch=0};cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',e=>{pts.delete(e.pointerId)});
function zoomAt(x,y,k){const a=ground(x,y);cam.d*=k;lim();setCam();const b=ground(x,y);cam.x+=a[0]-b[0];cam.z+=a[1]-b[1];lim();setCam()}
cv.addEventListener('wheel',e=>{e.preventDefault();zoomAt(e.clientX,e.clientY,Math.exp(clamp(e.deltaY,-60,60)*.0035))},{passive:false});
function pick(x,y){let b=null,bd=1e9;for(const o of biz){const g=project(o.c[0],0,o.c[1]),t=project(o.c[0],o.h*.8,o.c[1]),gx=g[0]*innerWidth,gy=g[1]*innerHeight,ty=t[1]*innerHeight,d=Math.hypot(x-gx,y-clamp(y,ty,gy));if(d<bd){bd=d;b=o}}if(b&&bd<46)select(b)}
$('act').addEventListener('click',act);
/* map captions pinned to rooftops */
const caps=[];function caption(o,html,cls){const e=document.createElement('div');e.className='cap '+cls;e.innerHTML=html;$('caps').appendChild(e);caps.push({o,e,cls})}
function placeCaps(){for(const c of caps){const o=c.cls==='sel'?sel:c.o;if(!o||c.cls==='fire'&&!o.trouble){c.e.style.opacity=0;continue}const p=project(o.c[0],o.h+(c.cls==='fire'?12:4),o.c[1]),x=p[0]*innerWidth,y=p[1]*innerHeight;const top=PORTRAIT()?196:20,bot=innerHeight-(PORTRAIT()?226:30);c.e.style.opacity=(x>30&&x<innerWidth-30&&y>top&&y<bot)?1:0;c.e.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;const hw=c.w||(c.w=c.e.firstChild.offsetWidth/2+10),sx=clamp(x,hw,innerWidth-hw)-x;c.e.firstChild.style.marginLeft=sx.toFixed(1)+'px'}}
/* boot */
function boot(){emptyVA=gl.createVertexArray();const m=buildCity();/* water indices are contiguous: find them */{const ix=m.ix;let a=-1,b=-1;for(let i=0;i<ix.length;i+=3){const w=m.u[ix[i]*32+24]===M.WATER;if(w&&a<0)a=i;if(w)b=i+3;if(!w&&a>=0)break}vCity=meshVAO(m);vCity.w0=a;vCity.wn=b-a}
  resize();cam.d=PORTRAIT()?1010:900;if(!PORTRAIT()){cam.x=82;cam.z=22}if(Q.get('d')){cam.d=+Q.get('d');cam.x=+Q.get('x');cam.z=+Q.get('z')}setCam();paintSigns();refresh();tallies();
  const s=Q.get('sel')?biz.find(b=>b.type===Q.get('sel')&&b.owner===1):biz.find(b=>b.type==='market'&&b.level===3&&b.owner===1);
  caption(HQ,'<b>Vane House</b>','you');caption(HQ2,'<b>Thorne Tower</b>','riv');caption(biz.find(b=>b.trouble),'<b>Fire at Cooper’s Row</b>','fire');select(s);
  window.STATS={plots:plots.length,biz:biz.length,tri:(vCity.n+vBiz.n)/3|0,verts:vCity.v+vBiz.v,lamps:lamps.length,you:$('ny').textContent};
  addEventListener('resize',()=>{resize();setCam()});let last=0,ema=16,slow=0,t0=performance.now();
  const still=Q.has('still');function loop(now){const dt=Math.min(100,now-last);last=now;const t=still?+Q.get('still')||20:(now-t0)/1000+20;
    if(!pts.size&&Math.hypot(...vel)>.02){cam.x+=vel[0];cam.z+=vel[1];vel[0]*=.92;vel[1]*=.92;lim();setCam()}
    money+=rate(1)*dt/1000;const f=fig(money);if($('mn').textContent!==f[0]){$('mn').textContent=f[0];$('mu').textContent=f[1]}
    const min=19*60+42+t*.6,hh=Math.floor(min/60)%24,mm=Math.floor(min%60);$('tm').textContent=((hh+11)%12+1)+':'+String(mm).padStart(2,'0');$('hh').setAttribute('transform',`rotate(${min/2%360})`);$('mh').setAttribute('transform',`rotate(${min*6%360})`);
    draw(t);placeCaps();
    /* hold frame rate: drop internal resolution before dropping frames */if(!still){ema=ema*.95+dt*.05;if(ema>21&&++slow>90&&SCALE>.62){SCALE-=.12;slow=0;resize();setCam()}}
    window.FRAMES=(window.FRAMES||0)+1;if(!still||window.FRAMES<2)requestAnimationFrame(loop)}
  requestAnimationFrame(loop)}
try{boot()}catch(e){window.ERR=e.stack||String(e);console.error(window.ERR)}
