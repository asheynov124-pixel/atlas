/* ---------- 11. LIFE IN THE STREETS ---------- */
const S=rng(77),pick=(A,w)=>{let s=0;for(const a of A)s+=w(a);let k=S()*s;for(const a of A){k-=w(a);if(k<=0)return a}return A[A.length-1]};
const roads=edges.filter(e=>e.l>12);
const cars=Array.from({length:330},()=>{const e=pick(roads,e=>e.l*e.pros);return{e,f:S()<.5,t:S()*e.l,v:20+S()*14,k:S()<.62?0:S()<.6?1:2}});
const walks=blocks.map(b=>{const p=inset(b.pave,2.4),c=cen(p);let l=0;const P=[...p,p[0]].map((v,i,a)=>{if(i)l+=Math.hypot(v.x-a[i-1].x,v.y-a[i-1].y);return{x:v.x,y:v.y,l}});return{P,l,w:Math.pow(wealth(c.x,c.y),1.4)*l}});
const folk=Array.from({length:560},()=>{const w=pick(walks,w=>w.w);return{w,t:S()*w.l,v:(S()<.5?-1:1)*(3+S()*3),k:(S()*5)|0,p:S()*6}});
const toHQ=routesTo(HQ),toR=routesTo(RHQ),gangs=[];
const gangsOf=b=>{for(let i=gangs.length;i--;)if(gangs[i].b===b)gangs.splice(i,1);if(b.owner&&b!==HQ&&b!==RHQ){b.route=(b.owner===1?toHQ:toR)(b);const L=b.route[b.route.length-1].l,sp=b.owner===1?66:52,n=b.fire?0:Math.max(1,Math.round(L/sp/(b.owner===1?2.6:5.2)*clamp(income(b)/3600,.5,2.6)));for(let i=0;i<n;i++)gangs.push({b,L,sp,o:(i+S()*.3)/n*L})}};biz.forEach(gangsOf);
let sel=biz.find(b=>b.name==='The Orpheum Palace');
const view=[0,0,1,1],cam={x:1005,y:430,z:.82};
const vis=(x,y,m)=>x>view[0]-1/view[2]-m&&x<view[0]+1/view[2]+m&&y>view[1]-1/view[3]-m&&y<view[1]+1/view[3]+m;
function street(t,dt){
 // boats
 {const u=(t*7+260)%1100-260;quad(u,1040,190,72,'ship',1,1,1,1);lineQ(u-250,1066,u-70,1064,9,'streak',.8,.95,.9,.35,1)}
 for(const [a,b,sp,o,k] of [[[1080,215],[945,330],.012,.2,'tug'],[[915,372],[745,470],.010,.6,'tug'],[[640,560],[500,760],.008,.1,'tug'],[[300,900],[640,1010],.009,.5,'tug']]){const u=(t*sp+o)%1,x=lerp(a[0],b[0],u),y=lerp(a[1],b[1],u),f=Math.min(1,u*9,(1-u)*9);const d=Math.hypot(b[0]-a[0],b[1]-a[1]),dx=(b[0]-a[0])/d,dy=(b[1]-a[1])/d;for(const s of [-1,1])lineQ(x-dx*70-dy*s*20,y-dy*70+dx*s*12,x,y+8,5,'streak',.85,.95,.88,.4*f,1);quad(x,y,dx<0?-44:44,26,k,1,1,1,f)}
 // the river of money: gold runs along the streets to Aurum House
 const Z=clamp(.9/cam.z,.7,1.5);for(const g of gangs){const l=(g.o+t*g.sp)%g.L,R0=g.b.route,mine=g.b.owner===1;const h=along(R0,l);if(!vis(h.x,h.y*K,90))continue;const n=mine?15:8;let p=h;for(let i=1;i<=n;i++){const q=along(R0,Math.max(0,l-i*7)),k=1-i/(n+1);if(mine){lineQ(q.x,q.y*K,p.x,p.y*K,17*k+4,'soft',1,.36,.05,.34*k,1);lineQ(q.x,q.y*K,p.x,p.y*K,(4.6*k+1)*Z,'soft',1,.80,.40,Math.min(1,1.3*k),0)}else lineQ(q.x,q.y*K,p.x,p.y*K,(4.4*k+1)*Z,'soft',1,.2,.1,k,0);p=q}
  if(mine){quad(h.x,h.y*K,34,24,'glow',1,.48,.10,.5,1);quad(h.x,h.y*K-1.5,10*Z*Math.max(.35,Math.abs(Math.cos(t*3+g.o))),10*Z,'coin',1,1,1,1)}else quad(h.x,h.y*K,18,13,'glow',1,.2,.08,.7,1)}
 for(const c of cars){c.t+=c.v*dt;while(c.t>c.e.l){c.t-=c.e.l;const n=nodes[c.f?c.e.b:c.e.a],o=n.e.filter(e=>e!==c.e),e=o.length?pick(o,e=>e.pros*(e.w>16?1.7:1)):c.e;c.f=e.a===nodes.indexOf(n);c.e=e}
  const a=nodes[c.f?c.e.a:c.e.b],b=nodes[c.f?c.e.b:c.e.a],dx=(b.x-a.x)/c.e.l,dy=(b.y-a.y)/c.e.l,of=c.e.w>16?8.5:4.2,x=a.x+dx*c.t-dy*of,y=(a.y+dy*c.t+dx*of)*K;if(!vis(x,y,20))continue;const f=((Math.round(Math.atan2(dy,dx)/6.2832*24)%24)+24)%24;
  quad(x+dx*13,y+dy*13*K,22,13,'glow',1,.84,.5,.42,1);quad(x,y,14,14,'c'+c.k+'_'+f,1,1,1,1);quad(x-dx*5,y-dy*5*K-1,6,5,'glow',1,.16,.08,.8,1)}
 if(1/view[2]<900*2)for(const p of folk){p.t=(p.t+p.v*dt+p.w.l)%p.w.l;const q=along(p.w.P,p.t);if(!vis(q.x,q.y*K,8))continue;quad(q.x,q.y*K+.5+Math.abs(Math.sin(t*6+p.p))*-.5,4.3,7.9,'m'+p.k,1,1,1,1,0,0,.93)}
 if(FIRE.fire)for(const q of ENG){const f=((Math.round(Math.atan2(q.dy,q.dx)/6.2832*24)%24)+24)%24;quad(q.x,q.y*K,21,21,'c2_'+f,1,1,1,1)}
 // the chosen house: brass corner marks and a chasing line of light
 if(sel){const p=sel.poly.length?inset(sel.poly,-.01):sel.foot,n=p.length,c=sel.owner===2?[1,.36,.2]:[1,.82,.42];let per=0;const Ls=p.map((v,i)=>{const w=p[(i+1)%n],l=Math.hypot(w.x-v.x,w.y-v.y);per+=l;return l});for(let i=0;i<n;i++){const a=p[i],b=p[(i+1)%n];lineQ(a.x,a.y*K,b.x,b.y*K,3.4,'bar',c[0],c[1],c[2],.9,0);lineQ(a.x,a.y*K,b.x,b.y*K,16,'bar',c[0],c[1]*.8,c[2]*.5,.14+.06*Math.sin(t*3),1)}
  let d=(t*70)%per;for(let i=0;i<n;i++){if(d<Ls[i]){const u=d/Ls[i],a=p[i],b=p[(i+1)%n];quad(lerp(a.x,b.x,u),lerp(a.y,b.y,u)*K,46,30,'glow',1,.9,.6,1,1);break}d-=Ls[i]}}
}
/* fire engines stand where the street is open to view */
const hidden=(x,y)=>ORDER.some(it=>!it.tree&&it.vol.some(([p,a,z])=>{const h=hull([...p.map(v=>V(v.x,v.y*K-a)),...p.map(v=>V(v.x,v.y*K-z))]);return inside(area(h)<0?h.reverse():h,x,y)}));
const ENG=(()=>{const A=[];for(const e of edges){const a=nodes[e.a],b=nodes[e.b];for(let t=8;t<e.l;t+=9){const x=lerp(a.x,b.x,t/e.l),y=lerp(a.y,b.y,t/e.l),d=Math.hypot(x-FIRE.c.x,y-FIRE.c.y);if(d<190)A.push({x,y,d,dx:(b.x-a.x)/e.l,dy:(b.y-a.y)/e.l})}}A.sort((a,b)=>a.d-b.d);const o=[];for(const q of A){if(o.length>1)break;if(o.length&&Math.hypot(o[0].x-q.x,o[0].y-q.y)<24)continue;if(!hidden(q.x,q.y*K)&&!hidden(q.x,q.y*K-6))o.push(q)}return o})();
const fireC=()=>{const c=rectIn(FIRE.foot,.7);return c};const FC=fireC();
function sky(t){
 // the gold still glimmers where a street runs behind a building
 for(const g of gangs)if(g.b.owner===1){const l=(g.o+t*g.sp)%g.L,h=along(g.b.route,l);if(!vis(h.x,h.y*K,60))continue;const q=along(g.b.route,Math.max(0,l-46));lineQ(q.x,q.y*K,h.x,h.y*K,10,'streak',1,.42,.08,.26,1);quad(h.x,h.y*K,26,18,'glow',1,.6,.2,.34,1)}
 const PF=[];for(const it of items)for(const f of it.fx)f.b=it.b;
 for(const b of biz){const it=b.it;if(!it.top||!vis(it.top.x,it.top.y*K-it.top.z,160))continue;const X=it.top.x,Y=it.top.y*K-it.top.z,inc=income(b);
  if(b===HQ){quad(X,Y+30,330,215,'fan',1,.74,.30,.46+.10*Math.sin(t*.7),1,0,1);quad(X,Y+8,200,140,'glow',1,.62,.22,.42,1)}
  else if(b.owner===1&&inc>4200){const s=clamp(inc/12000,.5,1.6);quad(X,Y+12*s,150*s,96*s,'fan',1,.76,.34,(.34+.12*Math.sin(t*.9+X))*Math.min(1,s+.2),1,0,1);quad(X,Y,120*s,90*s,'glow',1,.66,.26,.30,1)}
  if(b.owner===1&&!b.fire){const n=clamp(Math.round(inc/1500),1,7);for(let i=0;i<n;i++){const u=(t*.22+i/n+X*.01)%1;const w=5.4*(1-u*.35);quad(X+Math.sin(i*2.4+X)*20*u+Math.sin(u*7+i)*2.5,Y-6-u*(34+n*5),w*Math.max(.25,Math.abs(Math.cos(t*2.4+i*1.7))),w,'coin',1,1,1,Math.min(1,u*8,(1-u)*2.4))}}
  if(b===RHQ)quad(X,Y,150,120,'glow',1,.18,.08,.42+.1*Math.sin(t*1.3),1);
  for(const f of it.fx){const x=f.x,y=f.y*K-f.z;if(f.k==='flag'){quad(x-8,y-10.5,-17,11.5,'flag'+b.owner+((t*5+x|0)%3),1,1,1,1)}
   else if(f.k==='smoke')for(let i=8;i>=0;i--){const u=(t*.075+i/9+x*.013)%1;PF.push([u,x,y,f.r,b.owner===2?'red':b.fire?'soot':'steam'])}
   else if(f.k==='beam'&&b.level>1&&!b.fire)for(const s of [-1,1]){const a=s*(.42+.26*Math.sin(t*.27*(1+s*.18)+x));const L=240+b.level*36;quad(x,y,64,L,'beam',b.owner===2?1:1,b.owner===2?.34:.86,b.owner===2?.2:.58,.40,1,a,1)}}}
 PF.sort((a,b)=>b[0]-a[0]);for(const [u,x,y,r,k] of PF){const s=r*(2.2+u*10.5);quad(x-u*u*78-u*16+Math.sin(u*9+x)*3,y-2-Math.pow(u,.72)*76,s,s,k,1,1,1,Math.min(.92,u*14,(1-u)*2.1),0,Math.sin(x+u*2)*.25)}
 // the fire
 if(FIRE.fire){const h=FIRE.it.vol[0][2],x=FC.x,y=FC.y*K-h;if(vis(x,y,320)){quad(x,y+10,330,240,'glow',1,.34,.10,.62+.12*Math.sin(t*9)*Math.sin(t*5.3),1);
  for(let i=17;i>=0;i--){const u=(t*.055+i/18)%1,s=30+u*96;quad(x-10-u*u*170-u*44+Math.sin(u*8+i)*6,y-26-Math.pow(u,.8)*218,s,s,'soot',1,1-(u<.25?.0:0),1,Math.min(.96,u*10,(1-u)*2.2),0,i);if(u<.42)quad(x-8-u*u*170-u*44,y-14-Math.pow(u,.8)*218,s*1.05,s*.8,'glow',1,.36,.08,.62*(1-u/.42),1)}
  for(let i=0;i<11;i++){const b=i/10*1.5-1,a=((i*.618)%1)*1.9-.95,X=x+FC.ux*FC.a*a-FC.uy*FC.b*b,Y=(FC.y+FC.uy*FC.a*a+FC.ux*FC.b*b)*K-h,g=.72+.28*Math.sin(t*(7+i%4)+i*2),w=34+(i*7%4)*8;quad(X,Y+4,-w,w*1.4*g,'fl'+((t*8+i|0)%3),1,1,1,1,0,Math.sin(t*3+i)*.05,.97)}
  for(let i=0;i<14;i++){const u=(t*.42+i/14)%1;quad(x+Math.sin(i*5.1)*34-u*60,y-10-u*130,4.5,4.5,'glow',1,.7,.25,(1-u),1)}
  for(let e=0;e<2;e++){const E=ENG[e],ex=E.x,ey=E.y*K;quad(ex,ey-4,46,30,'glow',1,.12,.06,Math.sin(t*10+e*3)>0?.95:.15,1);for(let j=0;j<9;j++){const u=j/9,v=(j+1)/9,q=w=>[lerp(ex,x+(e?24:-6),w),lerp(ey-5,y+3,w)-Math.sin(w*3.14)*46];const A=q(u),B=q(v);lineQ(A[0],A[1],B[0],B[1],5+u*9,'soft',.8,.96,1,.85-.4*u+.1*Math.sin(t*14-j),0)}}}}
 // a brass pointer over the chosen house
 if(sel&&sel.it.top){const q=sel.it.top,m=clamp(1/cam.z,.55,1.5);quad(q.x,q.y*K-q.z-(12+4*Math.sin(t*2.6))*m-8,25*m,33*m,'mark',1,1,1,1,0,0,1)}
 // money arriving at headquarters
 {const X=HQ.c.x,Y=HQ.c.y*K,u=(t*.8)%1;quad(X,Y,170,110,'glow',1,.62,.2,.20+.12*(1-u),1)}
 // the rival's airship keeps watch
 {const x=1120+Math.sin(t*.045+.35)*330,y=236+Math.sin(t*.11)*7;quad(x-2,y+182,104,150,'beam',1,.42,.26,.34,1,Math.PI+.1*Math.sin(t*.4),1);quad(x,y,186,76,'air',1,1,1,1);quad(x+4,y+30,46,26,'glow',1,.5,.25,.5,1)}
 // cloud banks at the edge of the map
 for(const [x,y,s,d] of [[-190,40,1.3,.5],[-215,300,1.5,-.4],[-230,560,1.35,.6],[-225,790,1.45,-.5],[1905,60,1.4,-.5],[1935,330,1.5,.5],[1925,590,1.45,-.6],[1955,850,1.5,.4],[-120,-90,1.0,.8],[1820,-100,1.05,-.7],[430,-120,.55,.9],[1500,-128,.5,-.9]])quad(x+Math.sin(t*.05*d+x)*26,y,430*s,160*s,'cloud',1,1,1,.96);
}

/* ---------- 12. FRAME ---------- */
let W,H,DPR;const minZ=()=>Math.max(W/2150,H/1500);
function resize(){DPR=Math.min(devicePixelRatio||1,3);W=innerWidth;H=innerHeight;cv.width=W*DPR;cv.height=H*DPR;clampCam()}
function clampCam(){cam.z=clamp(cam.z,minZ(),4.2);const hx=W/2/cam.z,hy=H/2/cam.z;cam.x=clamp(cam.x,WX+20+hx,Math.max(WX+20+hx,WX+WW-20-hx));cam.y=clamp(cam.y,WY+10+hy,Math.max(WY+10+hy,WY+WH-10-hy))}
let clockT=0,frameNo=0;
function tiles(){const need=cam.z*DPR,t=need>1.75?1:0,x0=cam.x-W/2/cam.z,x1=cam.x+W/2/cam.z,y0=cam.y-H/2/cam.z,y1=cam.y+H/2/cam.z,out=[];const get=(k,budget)=>{const T=TIERS[k],o=[];for(let j=Math.max(0,Math.floor((y0-WY)/T.u));j*T.u+WY<y1&&j*T.u<WH;j++)for(let i=Math.max(0,Math.floor((x0-WX)/T.u));i*T.u+WX<x1&&i*T.u<WW;i++){const id=i+'_'+j;let q=T.map.get(id);if(!q&&budget-->0){q=bake(k,i,j);T.map.set(id,q)}if(q){q.used=frameNo;o.push(q)}}
  if(T.map.size>T.cap){const A=[...T.map].sort((a,b)=>a[1].used-b[1].used);for(const [id,q] of A.slice(0,T.map.size-T.cap)){q.tex.forEach(x=>gl.deleteTexture(x));T.map.delete(id)}}return o};
 const base=get(0,frameNo<1?99:2);return t?[...base,...get(1,frameNo<1?0:1)]:base}
function drawTiles(L,layer,t){gl.useProgram(TP.p);gl.bindVertexArray(vao);gl.uniform4fv(TP.u.uView,view);gl.uniform1f(TP.u.uT,t);gl.uniform1i(TP.u.uL,layer);gl.uniform1i(TP.u.uC,0);gl.uniform1i(TP.u.uM,1);gl.uniform1i(TP.u.uN,2);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,NT);
 for(const q of L){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,q.tex[layer]);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,q.tex[2]);gl.uniform4f(TP.u.uBox,q.x,q.y,q.u,q.u);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}}
function covered(L){ // where a sharp tile sits, skip the soft one beneath: overlapping alpha would thicken edges
 const f=L.filter(q=>q.u===256);if(!f.length)return L;const s=new Set(f.map(q=>q.x+'_'+q.y));return L.filter(q=>{if(q.u===256)return true;const m=[[0,0],[256,0],[0,256],[256,256]],x0=cam.x-W/2/cam.z,x1=cam.x+W/2/cam.z,y0=cam.y-H/2/cam.z,y1=cam.y+H/2/cam.z;return m.some(([a,b])=>q.x+a<x1&&q.x+a+256>x0&&q.y+b<y1&&q.y+b+256>y0&&!s.has((q.x+a)+'_'+(q.y+b)))})}
let last=0,fps=60;
function frame(ms){const now=ms/1000,dt=Math.min(.05,Math.max(0,now-last));last=now;clockT+=dt;fps=lerp(fps,1/Math.max(dt,.001),.05);step(dt);render(dt);requestAnimationFrame(frame)}
function render(dt){const t=clockT+20;view[0]=cam.x;view[1]=cam.y;view[2]=2*cam.z/W;view[3]=2*cam.z/H;const L=covered(tiles());gl.viewport(0,0,cv.width,cv.height);gl.disable(gl.BLEND);gl.clearColor(.05,.15,.2,1);gl.clear(gl.COLOR_BUFFER_BIT);drawTiles(L,0,t);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);street(t,dt);flush(view);
 drawTiles(L.some(q=>q.u===256)&&L.some(q=>q.u===512)?L.filter(q=>q.u===512||true):L,1,t);sky(t);flush(view);gl.useProgram(OP.p);gl.bindVertexArray(vao);gl.uniform4fv(OP.u.uView,view);gl.uniform1f(OP.u.uT,t);gl.uniform1i(OP.u.uN,2);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,NT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);frameNo++}
