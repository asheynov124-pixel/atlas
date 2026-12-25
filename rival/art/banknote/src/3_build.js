/* ---------- 4. building recipes: every type is a function of (site, level) ---------- */
class Site{constructor(E,b){this.E=E;this.b=b;this.F=b.F;this.r=RNG(b.seed);this.lv=b.level;this.w=b.F.w;this.d=b.F.d;
    this.lit=b.fire?0:b.owner==='open'?.05:[0,.10,.22,.42,.68][b.level];b.smoke=[];b.flag=null}
  p(u,v){const F=this.F;return [F.c[0]+F.ux*u+F.vx*v,F.c[1]+F.uy*u+F.vy*v]}
  q(u,v,z){const p=this.p(u,v);return [p[0],p[1],z]}
  R(u0,u1,v0,v1){return [this.p(u0,v0),this.p(u1,v0),this.p(u1,v1),this.p(u0,v1)]}
  win(o={}){return {rng:this.r,lit:this.lit,...o}}
  box(u0,u1,v0,v1,z0,z1,win,o={}){this.E.box(this.R(u0,u1,v0,v1),z0,z1,{win:win===0?null:this.win(win),parapet:1,...o})}
  /* steep dark slate roof with a flat crown and dormers */
  mansard(u0,u1,v0,v1,z,h,i=7,o={}){const E=this.E;E.solid(this.R(u0,u1,v0,v1),z,this.R(u0+i,u1-i,v0+i,v1-i),z+h,{side:{up:1,add:.26,fill:E.P.roof,...o},lid:{fill:E.P.fill,t:.1}});
    if(E.s*5>E.d*1.6){const n=Math.max(2,Math.round((u1-u0)/16));for(let k=0;k<n;k++){const u=lerp(u0+9,u1-9,n>1?k/(n-1):.5);this.dormer(u,v1-i*.25,z+h*.12,5,h*.55)}}}
  dormer(u,v,z,w,h){const E=this.E;const Q=[this.q(u+w/2,v,z),this.q(u-w/2,v,z),this.q(u-w/2,v,z+h),this.q(u,v,z+h*1.5),this.q(u+w/2,v,z+h)];E.quad(Q,{t:0,mul:.2});
    const G=[this.q(u+w*.26,v,z+h*.15),this.q(u-w*.26,v,z+h*.15),this.q(u-w*.26,v,z+h*.9),this.q(u+w*.26,v,z+h*.9)].map(p=>[p[0]*E.s,(p[1]*KY-p[2]*KZ)*E.s]);E.path(G);const L=this.r()<this.lit;E.c.fillStyle=L?INK.goldLit:E.P.deep;E.c.fill()}
  gable(u0,u1,v0,v1,z,h,ax='u',o={}){const um=(u0+u1)/2,vm=(v0+v1)/2,hip=o.hip||0;const B=ax==='u'?[this.p(u0+hip,vm),this.p(u1-hip,vm),this.p(u1-hip,vm),this.p(u0+hip,vm)]:[this.p(um,v0+hip),this.p(um,v0+hip),this.p(um,v1-hip),this.p(um,v1-hip)];
    this.E.solid(this.R(u0,u1,v0,v1),z,B,z+h,{side:{up:1,add:.16,fill:this.E.P.roof,...o},lid:0})}
  cap(V,nx,ny,o){if(ny<=.02)return null;const Q=V.map(v=>this.E.pt(v,v[2]));if(area(Q)<0)V=V.slice().reverse();return this.E.quad(V,o)}
  vault(u0,u1,v0,v1,z,h,ax='v',o={}){const n=9,E=this.E;const um=(u0+u1)/2,vm=(v0+v1)/2,hu=(u1-u0)/2,hv=(v1-v0)/2;
    for(let k=0;k<n;k++){const a=Math.PI*k/n,b=Math.PI*(k+1)/n;const c0=Math.cos(a),c1=Math.cos(b),z0=z+Math.sin(a)*h,z1=z+Math.sin(b)*h;
      const V=ax==='v'?[this.q(um+c0*hu,v1,z0),this.q(um+c1*hu,v1,z1),this.q(um+c1*hu,v0,z1),this.q(um+c0*hu,v0,z0)]:[this.q(u1,vm+c0*hv,z0),this.q(u0,vm+c0*hv,z0),this.q(u0,vm+c1*hv,z1),this.q(u1,vm+c1*hv,z1)];
      E.quad(V,{line:.35,add:.06,up:ax==='u',fill:o.fill,...o})}
    const len=ax==='v'?v1-v0:u1-u0,m=Math.max(3,Math.round(len/(o.rib||9)));
    for(let i=0;i<=m;i++){const V=[];for(let k=0;k<=12;k++){const a=Math.PI*k/12,c=Math.cos(a),zz=z+Math.sin(a)*h;V.push(ax==='v'?this.q(um+c*hu,lerp(v0,v1,i/m),zz):this.q(lerp(u0,u1,i/m),vm+c*hv,zz))}E.line(ax==='v'?V:V.slice(0,9),.8)}
    const F=[];for(let k=0;k<=14;k++){const a=Math.PI*k/14;F.push(ax==='v'?this.q(um+Math.cos(a)*hu,v1,z+Math.sin(a)*h):this.q(this.F.uy>0?u1:u0,vm+Math.cos(a)*hv,z+Math.sin(a)*h))}
    const s=this.F.uy>0?1:-1;const nx=ax==='v'?this.F.vx:this.F.ux*s,ny=ax==='v'?this.F.vy:this.F.uy*s;const Q=this.cap(F,nx,ny,{mul:.3});
    if(Q&&o.fan!==0){const G=F.map(p=>{const c=ax==='v'?this.q(um,v1,z):this.q(s>0?u1:u0,vm,z);return [lerp(c[0],p[0],.82),lerp(c[1],p[1],.82),lerp(z+1,p[2],.82)]}).map(p=>[p[0]*E.s,(p[1]*KY-p[2]*KZ)*E.s]);E.path(G);E.c.fillStyle=this.lit>.2?INK.goldLit:E.P.deep;E.c.fill();E.c.strokeStyle=E.P.ink;E.c.lineWidth=E.lw;E.c.stroke();
      const c=G.length-1,mx=(G[0][0]+G[c][0])/2,my=(G[0][1]+G[c][1])/2;E.c.beginPath();for(let k=2;k<c;k+=2){E.c.moveTo(mx,my);E.c.lineTo(G[k][0],G[k][1])}for(let k=0;k<=c;k++){const x=lerp(mx,G[k][0],.55),y=lerp(my,G[k][1],.55);k?E.c.lineTo(x,y):E.c.moveTo(x,y)}E.c.strokeStyle=this.lit>.2?'#6d4406':E.P.fill;E.c.stroke()}}
  cols(u0,u1,v,z0,z1,n){const E=this.E;const S=(a,b,z,y)=>[this.q(b,v,z),this.q(a,v,z),this.q(a,v,y),this.q(b,v,y)];if(!E.quad(S(u0,u1,z0,z1),{fill:E.P.ink,t:.0,mul:0,swell:0}))return;
    if(this.lit>.2){E.quad(S(u0+3,u1-3,z0,z0+(z1-z0)*.6),{fill:INK.goldLit,t:0,mul:0,swell:0,line:.3})}
    const b=(u1-u0)/n;for(let i=0;i<=n;i++){const u=u0+b*i,w=Math.min(2.1,b*.27);E.quad(S(u-w,u+w,z0,z1),{fill:E.P.fill,mul:0,swell:0,line:.6});E.quad(S(u+w*.2,u+w,z0,z1),{fill:E.P.fill,t:0,add:.5,mul:0,line:0});E.quad(S(u-w*1.5,u+w*1.5,z1-2,z1),{fill:E.P.fill,mul:0,swell:0,line:.6})}}
  awn(u0,u1,v,z,dep=7,drop=5,n){const E=this.E;n=n||Math.max(3,Math.round((u1-u0)/5));for(let i=0;i<n;i++){const a=lerp(u0,u1,i/n),b=lerp(u0,u1,(i+1)/n);E.quad([this.q(b,v+dep,z-drop),this.q(a,v+dep,z-drop),this.q(a,v,z),this.q(b,v,z)],{fill:i%2?E.P.ink:INK.paperLit,mul:0,swell:0,line:.5})}
    const V=[];for(let i=0;i<=n*2;i++)V.push(this.q(lerp(u0,u1,i/n/2),v+dep,z-drop-(i%2?1.8:0)));E.line(V,.8)}
  lathe(u,v,prof,o){const p=this.p(u,v);this.E.lathe(p[0],p[1],prof,o)}
  dome(u,v,r,z,h,o={}){const P=[];const n=9;for(let i=0;i<=n;i++){const a=i/n*Math.PI/2*.96;P.push([r*Math.cos(a)*(o.onion?1+.22*Math.sin(a*2):1),z+h*Math.sin(a)])}const g=o.gold;
    this.lathe(u,v,P,{ribs:r>6?9:0,fill:g?INK.goldLit:this.E.P.roof,ink:g?'#6d4406':undefined,k:g?.75:1.1,...o});
    if(o.lantern!==0){const zt=z+h*.98,k=r*.2;this.lathe(u,v,[[k,zt],[k,zt+k*2.2],[k*1.3,zt+k*2.3],[k*.2,zt+k*5]],{fill:g?INK.goldPale:undefined,ink:g?'#6d4406':undefined})}}
  chimney(u,v,r,z,h,smoke=1){this.lathe(u,v,[[r*1.25,z],[r*1.2,z+4],[r,z+5],[r*.72,z+h-4],[r*.98,z+h-3.6],[r*.98,z+h]],{dark:.45,cap:1});const p=this.p(u,v);const E=this.E;E.c.beginPath();E.c.ellipse(p[0]*E.s,(p[1]*KY-(z+h)*KZ)*E.s,r*.6*E.s,r*.6*KY*E.s,0,0,TAU);E.c.fillStyle=E.P.deep;E.c.fill();if(smoke)this.b.smoke.push([p[0],p[1],z+h,r])}
  tank(u,v,z){for(const [a,b] of [[-4,-3],[4,-3],[-4,3],[4,3]])this.E.line([this.q(u+a,v+b,z),this.q(u+a*.8,v+b*.8,z+10)],1.3);this.lathe(u,v,[[5.4,z+9],[5.4,z+19],[6,z+19.2],[.3,z+25]],{dark:.2})}
  sign(u0,u1,v,z,h,on){const E=this.E;for(let u=u0;u<=u1+.1;u+=(u1-u0)/4)E.line([this.q(u,v,z),this.q(u,v,z+h*.4)],.8);E.quad([this.q(u1,v,z+h*.35),this.q(u0,v,z+h*.35),this.q(u0,v,z+h),this.q(u1,v,z+h)],{fill:on?INK.goldLit:E.P.ink,mul:0,swell:0});
    const n=Math.round((u1-u0)/4);for(let i=0;i<n;i++){const u=lerp(u0+2,u1-2,(i+.5)/n);E.line([this.q(u,v,z+h*.5),this.q(u,v,z+h*.86)],1.6,on?'#5b2a04':E.P.fill)}}
  flagAt(u,v,z,h=16){const p=this.p(u,v);this.E.line([[p[0],p[1],z],[p[0],p[1],z+h]],1.2);this.b.flag=[p[0],p[1],z+h]}
  clock(u,v,z,r){const E=this.E,p=this.q(u,v,z),x=p[0]*E.s,y=(p[1]*KY-p[2]*KZ)*E.s,c=E.c;c.beginPath();c.ellipse(x,y,r*E.s,r*E.s*.92,0,0,TAU);c.fillStyle=INK.goldPale;c.fill();c.strokeStyle=E.P.deep;c.lineWidth=E.lw*1.5;c.stroke();c.beginPath();c.moveTo(x,y-r*E.s*.7);c.lineTo(x,y);c.lineTo(x+r*E.s*.45,y+r*E.s*.2);c.lineWidth=E.lw*1.2;c.stroke()}
  spire(u,v,r,z,h,o){this.lathe(u,v,[[r,z],[r*.55,z+h*.35],[.25,z+h]],{dark:.3,fill:this.E.P.roof,...o})}
}
const RECIPE={
 bank(S,L){const w=S.w/2,d=S.d/2,h=24+L*8;const f=d-12;
  S.box(-w,w,-d,f,0,3,0);S.box(-w+2,w-2,-d+2,f-2,3,h,{style:'arch',bw:10,fh:16});
  if(L>2)S.box(-w*.62,w*.62,-d*.75,f*.45,h,h+12,{bw:8,fh:10});
  const z=L>2?h+12:h;if(L>1){S.lathe(0,-d*.15,[[w*.34,z],[w*.34,z+9],[w*.38,z+9.5],[w*.38,z+11]],{ribs:11});S.dome(0,-d*.15,w*.33,z+11,w*.36,{gold:L===4})}
  for(let i=3;i>0;i--)S.box(-w*.66-i*1.5,w*.66+i*1.5,f-4,d-4+i*2,0,4.5-i*1.1,0,{parapet:0});
  S.cols(-w*.6,w*.6,d-6,3.4,h-5,L>2?7:5);S.box(-w*.66,w*.66,f-3,d-5,h-5,h-1,0,{parapet:0});S.gable(-w*.68,w*.68,f-3,d-4,h-1,11,'v');
  if(L>3)for(const s of [-1,1]){S.lathe(s*w*.8,f-10,[[6,h],[6,h+13]],{ribs:5});S.dome(s*w*.8,f-10,6.4,h+13,8,{gold:1})}
  S.flagAt(0,-d*.15,L>1?z+11+w*.58:h,15)},
 theatre(S,L){const w=S.w/2,d=S.d/2,h=26+L*6;
  S.box(-w*.72,w*.72,-d,-d*.25,0,h+18+L*4,{bw:14,fh:22});S.gable(-w*.72,w*.72,-d,-d*.25,h+18+L*4,9,'u',{hip:8});
  S.box(-w,w,-d*.45,d*.45,0,h,{style:'arch',bw:9,fh:14});if(L>1)S.mansard(-w,w,-d*.45,d*.45,h,13,8);
  const zt=h+(L>1?13:0);if(L>2)S.dome(0,-2,w*.46,zt-2,w*.34,{gold:L===4});
  const r=w*.62;S.lathe(0,d*.36,[[r,0],[r,h*.42],[r*1.05,h*.44],[r*.96,h*.46],[r*.96,h+2],[r*1.04,h+3],[r*1.04,h+6],[r*.9,h+6.2],[r*.4,h+13]],{ribs:13,fill:S.E.P.fill});
  const E=S.E,n=11;for(const [z0,z1,gl] of [[2,h*.36,1],[h*.52,h*.88,0]])for(let i=1;i<n;i++){const a=Math.PI*i/n,a1=.085;const P=(t,z)=>{const p=S.p(Math.cos(t)*r*1.0,d*.36+Math.sin(t)*r*1.0);return [p[0],p[1],z]};E.quad([P(a-a1,z0),P(a+a1,z0),P(a+a1,z1),P(a-a1,z1)],{fill:(gl||S.r()<S.lit)&&S.lit>.05?INK.goldLit:E.P.deep,mul:0,swell:0,line:.6})}
  for(let i=0;i<12;i++){const a=Math.PI*(i+.2)/12,b=Math.PI*(i+1)/12;const P=(t,q,z)=>{const p=S.p(Math.cos(t)*q,d*.36+Math.sin(t)*q);return [p[0],p[1],z]};E.quad([P(a,r+7,h*.38),P(b,r+7,h*.38),P(b,r,h*.45),P(a,r,h*.45)],{fill:i%2?E.P.ink:INK.goldPale,mul:0,swell:0,line:.5})}
  if(L>1)S.sign(-w*.42,w*.42,d*.30,h+9,13,S.lit>.05);S.flagAt(0,-d*.6,h+27+L*4,14)},
 foundry(S,L){const w=S.w/2,d=S.d/2,h=18+L*3,n=3+Math.min(2,L);
  for(let i=0;i<Math.min(4,L+1);i++)S.chimney(lerp(-w+9,w*.35,i/Math.max(1,L)),-d+9,4.6,0,62+L*13-i*7);
  S.box(-w,w*.55,-d+18,d*.55,0,h,{bw:8,fh:12});
  const v0=-d+18,v1=d*.55,W1=w*1.55/n;for(let i=0;i<n;i++){const u0=-w+W1*i,u1=u0+W1,E=S.E;const A=S.R(u0,u1,v0,v1),B=[S.p(u0+1,v0),S.p(u0+1,v0),S.p(u0+1,v1),S.p(u0+1,v1)];E.solid(A,h,B,h+12,{side:{up:1,add:.18,fill:E.P.roof},lid:0});
    if(S.lit>.05){E.quad([S.q(u0+W1*.5,v1+.2,h+1),S.q(u0+2,v1+.2,h+1),S.q(u0+2,v1+.2,h+8)],{fill:INK.goldLit,mul:0,swell:0,line:.6})}}
  S.box(w*.55,w,-d*.6,d*.75,0,h+16,{style:'arch',bw:11,fh:18});S.gable(w*.55,w,-d*.6,d*.75,h+16,11,'v');
  if(L>1){S.lathe(-w*.62,d*.72,[[12,0],[12,18],[12.6,18.4],[7,25],[2,26]],{ribs:9})}
  if(L>2)S.lathe(-w*.1,d*.74,[[9,0],[9,13],[9.4,13.4],[1,19]],{ribs:7});
  const E=S.E;E.line([S.q(-w*.5,d*.72,25),S.q(-w*.5,d*.5,34),S.q(w*.55,-d*.1,h+10)],2.2);if(L>1){S.crane(w*.25,d*.86,30+L*5,30)}S.flagAt(w*.78,d*.74,h+27,12)},
 market(S,L){const w=S.w/2,d=S.d/2,h=15+L*2,f=d-8;
  S.box(-w,w,-d,f,0,h,{style:'arch',bw:11,fh:h,h:.72,w:.6});const n=L>2?3:L>1?2:1,W=2*w/n;for(let i=0;i<n;i++){const c=n===3&&i===1?1.25:1;S.vault(-w+W*i,-w+W*(i+1),-d+(c>1?0:4),f-(c>1?-1:3),h,W*.34*c+2,'v',{fill:S.E.P.roof,rib:10})}
  if(L>1){S.box(-7,7,-8,6,h+8,h+36+L*4,{style:'arch',bw:7,fh:14});S.clock(0,6.5,h+28+L*4,5);S.gable(-9,9,-10,8,h+36+L*4,17,'u',{hip:8.9});S.flagAt(0,-1,h+52+L*4,12)}else S.flagAt(0,f,h+14,13);
  const k=Math.round(w/11);for(let i=0;i<k;i++){const u=lerp(-w+2,w-2,i/k);S.awn(u,u+2*w/k-4,f,h*.66,8,4,4)}
  if(L>3)S.sign(-w*.4,w*.4,f-2,h+4,11,1)},
 hotel(S,L){const w=S.w/2,d=S.d/2,h=34+L*13;
  S.box(-w,w,-d,d*.35,0,h,{bw:8,fh:11});S.mansard(-w,w,-d,d*.35,h,15,8);
  for(const s of [-1,1]){S.box(s>0?w*.42:-w,s>0?w:-w*.42,-d*.2,d-4,0,h+4,{bw:8,fh:11});S.mansard(s>0?w*.42:-w,s>0?w:-w*.42,-d*.2,d-4,h+4,18,9);if(L>2){S.lathe(s*w*.71,d*.35,[[5,h+20],[5,h+26]],{ribs:0});S.dome(s*w*.71,d*.35,6,h+26,9,{gold:L===4,lantern:0})}}
  S.box(-w*.42,w*.42,d*.3,d*.55,0,13,{style:'arch',bw:9,fh:13,h:.7});S.awn(-w*.2,w*.2,d*.55,12,10,3,5);if(L>1)S.sign(-w*.38,w*.38,d*.2,h+13,14,S.lit>.05);S.flagAt(0,-d*.3,h+15,20)},
 glass(S,L){const w=S.w/2,d=S.d/2,h=9+L*2;const g={fill:S.lit>.2?'#f5e6b0':S.E.P.fill,rib:6,mul:.55};
  S.box(-w,w,-d*.5,d*.6,0,5,0);S.vault(-w,w,-d*.42,d*.5,5,17+L*4,'u',{...g,fan:0});
  const r=Math.min(w*.52,d*.8);S.lathe(0,d*.08,[[r,3],[r,3+h]],{fill:g.fill,ribs:15,k:.5});S.dome(0,d*.08,r,3+h,r*.82+L*2,{fill:g.fill,k:.55,ribs:13,lantern:0,ribW:1.2});
  if(L>1){const z=3+h+(r*.82+L*2)*.96;S.lathe(0,d*.08,[[r*.3,z],[r*.3,z+6]],{fill:g.fill,ribs:7});S.dome(0,d*.08,r*.32,z+6,r*.3,{gold:L>3})}
  if(L>2)for(const s of [-1,1]){S.lathe(s*w*.78,d*.1,[[w*.2,3],[w*.2,14]],{fill:g.fill,ribs:9,k:.5});S.dome(s*w*.78,d*.1,w*.2,14,w*.22,{fill:g.fill,k:.55,ribs:9})}
  S.box(-9,9,d*.55,d*.9,0,13,{style:'arch',bw:9,fh:13,h:.7});S.gable(-10,10,d*.55,d*.92,13,8,'v');S.flagAt(0,d*.72,21,14)},
 wharf(S,L){const w=S.w/2,d=S.d/2,h=26+L*8,n=L>1?3:2,W=2*w/n;
  for(let i=0;i<n;i++){const u0=-w+W*i,u1=u0+W-1,k=h-(i%2)*7;S.box(u0,u1,-d,d*.4,0,k,{style:'arch',bw:9,fh:11,w:.4});S.gable(u0,u1,-d,d*.4,k,15,'v');S.E.line([S.q((u0+u1)/2,d*.4,k+9),S.q((u0+u1)/2,d*.4+8,k+9),S.q((u0+u1)/2,d*.4+8,k-10)],1.4)}
  S.crane(-w*.55,d*.72,34+L*7,34+L*5);if(L>2)S.crane(w*.5,d*.76,30+L*6,30);
  for(let i=0;i<4+L*2;i++){const u=lerp(-w*.3,w*.9,S.r()),v=lerp(d*.56,d*.92,S.r()),z=S.r()<.4?6:0;S.box(u,u+7,v,v+6,0,5+z,0,{parapet:0})}S.flagAt(w*.6,d*.2,h+10,14)},
 press(S,L){const w=Math.min(S.w/2,S.d*.62),d=S.d/2,f=[0,1,2,3,4][L];
  S.box(-S.w/2,S.w/2,-d,d-3,0,22,{style:'arch',bw:10,fh:20,h:.7});let z=22,a=w*.92,e=d*.88;
  for(let i=0;i<f;i++){const h=[30,28,24,22][i]+L*2;S.box(-a,a,-e,e-3,z,z+h,{bw:7,fh:10,w:.42});z+=h;for(const s of [-1,1])S.lathe(s*(a-3),e-6,[[2.4,z],[2.2,z+6],[.2,z+11]],{});a*=.76;e*=.76}
  S.box(-9,9,-9,9,z,z+20,{style:'arch',bw:9,fh:20});S.clock(0,9.4,z+12,5.6);S.spire(0,0,10,z+20,L>2?38:22,L>3?{fill:INK.goldLit,ink:'#6d4406'}:{});if(L>1)S.sign(-S.w*.36,S.w*.36,d-5,22,13,S.lit>.05);S.flagAt(0,0,z+(L>2?56:40),10)},
 brewery(S,L){const w=S.w/2,d=S.d/2,h=30+L*8;S.chimney(w*.72,-d*.7,4.4,0,64+L*12);
  S.box(-w,w*.2,-d,d*.5,0,h,{style:'arch',bw:9,fh:12});S.gable(-w,w*.2,-d,d*.5,h,14,'v');S.box(w*.2,w,-d*.45,d*.8,0,h*.62,{bw:9,fh:11});S.gable(w*.2,w,-d*.45,d*.8,h*.62,11,'u',{hip:4});
  S.tank(-w*.4,-d*.1,h+11);if(L>2)S.tank(w*.02,-d*.55,h+8);
  for(let i=0;i<Math.min(4,1+L);i++)S.lathe(-w*.78+i*w*.36,d*.74,[[7.6,0],[7.6,17],[8,17.3],[6,22],[1.5,25],[1.5,30]],{ribs:6,fill:L>3?'#ecc877':S.E.P.fill,ink:L>3?'#6d4406':undefined});S.flagAt(-w*.4,d*.45,h+13,13)},
 store(S,L){const w=S.w/2,d=S.d/2,h=26+L*11,f=d-6;S.box(-w,w,-d,f,0,h,{style:'arch',bw:12,fh:15,w:.62});
  S.awn(-w+3,-5,f,13,8,4);S.awn(5,w-3,f,13,8,4);if(L>1)S.mansard(-w,w,-d,f,h,11,7);const z=h+(L>1?11:0);
  if(L>2){S.vault(-w*.6,w*.6,-d*.6,d*.3,z,14,'u',{fill:'#f5e6b0',rib:6,fan:0,mul:.6})}
  const u=S.F.ux>.98?w-9:w-9,r=11;S.lathe(u,f-6,[[r,0],[r,h+6],[r*1.15,h+7],[r*1.15,h+9]],{ribs:9});S.dome(u,f-6,r*1.08,h+9,15,{gold:L===4});if(L>1){S.lathe(-u,f-6,[[r,0],[r,h+6],[r*1.15,h+7],[r*1.15,h+9]],{ribs:9});S.dome(-u,f-6,r*1.08,h+9,15,{gold:L===4})}
  if(L>1)S.sign(-w*.42,w*.42,f-3,h+4,12,S.lit>.05);S.flagAt(u,f-6,h+34,12)},
 hq(S){const E=S.E,r=62,g={gold:1};const oct=(k,o=0)=>{const P=[];for(let i=0;i<16;i++){const a=i/16*TAU+o;P.push(S.p(Math.cos(a)*k,Math.sin(a)*k))}return P};
  E.box(oct(r+5),0,3,{});E.box(oct(r+1),3,6,{});E.box(oct(r-3),6,40,{win:S.win({style:'arch',bw:12,fh:17,w:.55,lit:.8}),parapet:1});
  for(const [a,b] of [[-1,-1],[1,-1]]){S.box(a*40-8,a*40+8,b*30-8,b*30+8,40,62,{bw:7,fh:11});S.dome(a*40,b*30,9,62,12,g)}
  S.lathe(0,0,[[44,40],[44,44]],{});S.lathe(0,0,[[36,44],[36,74],[40,75],[40,79]],{ribs:19,ribW:1.5});
  for(let i=1;i<14;i++){const a=Math.PI*i/14,q=36.4,P=(t,z)=>{const p=S.p(Math.cos(t)*q,Math.sin(t)*q);return [p[0],p[1],z]};E.quad([P(a-.06,49),P(a+.06,49),P(a+.06,69),P(a-.06,69)],{fill:INK.goldLit,mul:0,swell:0,line:.7})}
  S.dome(0,0,38,79,46,{gold:1,ribs:15,lantern:0,ribW:1.3});S.lathe(0,0,[[9,122],[9,138],[11,139],[11,141],[7,147],[1.6,158],[.4,176]],{ribs:7,fill:INK.goldPale,ink:'#6d4406'});
  for(const [a,b] of [[-1,1],[1,1]]){S.box(a*40-8,a*40+8,b*30-8,b*30+8,40,62,{bw:7,fh:11});S.dome(a*40,b*30,9,62,12,g)}
  for(let i=3;i>0;i--)S.box(-24-i*2,24+i*2,46,60+i*3,0,7-i*1.6,0,{parapet:0});S.cols(-22,22,59,6,38,6);S.box(-25,25,50,60.5,38,42,0,{parapet:0});S.gable(-26,26,50,61.5,42,13,'v');S.clock(0,62,47.5,4.6);S.flagAt(0,0,176,18)},
 pikehq(S){const E=S.E,w=Math.min(S.w/2,58),d=Math.min(S.d/2,52);
  S.box(-w,w,-d,d-4,0,34,{style:'arch',bw:11,fh:16,w:.55});S.cols(-14,14,d-3,0,28,4);S.gable(-18,18,d-14,d-1,30,14,'v');
  for(const s of [-1,1])S.spire(s*(w-6),d-10,6,34,22,{});
  S.box(-w*.74,w*.74,-d*.8,d*.62,34,92,{bw:7,fh:11,w:.4});for(const s of [-1,1]){S.lathe(s*w*.7,d*.56,[[5,34],[5,98],[6,99]],{ribs:5});S.spire(s*w*.7,d*.56,6,99,24,{})}
  S.box(-w*.5,w*.5,-d*.56,d*.4,92,142,{bw:7,fh:11,w:.4});for(const s of [-1,1]){S.lathe(s*w*.47,d*.36,[[4,92],[4,150],[5,151]],{ribs:5});S.spire(s*w*.47,d*.36,5,151,24,{})}
  S.box(-w*.28,w*.28,-d*.32,d*.22,142,172,{style:'arch',bw:9,fh:24,h:.7});S.clock(0,d*.23,160,6);S.gable(-w*.31,w*.31,-d*.36,d*.25,172,40,'u',{hip:w*.3,add:.3});S.flagAt(0,-d*.05,210,20)}
};
Site.prototype.crane=function(u,v,h,j){const E=this.E,q=(a,b,z)=>this.q(a,b,z);for(const [a,b] of [[-5,-4],[5,-4],[-5,4],[5,4]])E.line([q(u+a,v+b,0),q(u+a*.35,v+b*.35,h)],1.7);for(let z=0;z<h-5;z+=8){const k=1-z/h*.65,m=1-(z+8)/h*.65;E.line([q(u-5*k,v+4*k,z),q(u+5*m,v+4*m,z+8)],.8);E.line([q(u+5*k,v+4*k,z),q(u-5*m,v+4*m,z+8)],.8)}
  this.box(u-5,u+5,v-4,v+4,h,h+7,0,{parapet:0});const n=6,ex=u+j*.75,ey=v+j*.55,ez=h+j*.62;for(let i=0;i<n;i++){const t=i/n,t1=(i+1)/n;const A=(t,o)=>q(lerp(u,ex,t),lerp(v,ey,t),lerp(h+5,ez,t)+o*(1-t));E.line([A(t,6),A(t1,0)],.8);E.line([A(t,0),A(t1,6)],.8)}E.line([q(u,v,h+5),q(ex,ey,ez)],1.7);E.line([q(u,v,h+12),q(ex,ey,ez)],1.5);E.line([q(ex,ey,ez),q(ex,ey,ez-j*.7)],.8);this.lathe(u,v,[[.8,h+7],[.8,h+12]],{});const p=q(ex,ey,ez-j*.7-5);E.box([[p[0]-3,p[1]-3],[p[0]+3,p[1]-3],[p[0]+3,p[1]+3],[p[0]-3,p[1]+3]],p[2],p[2]+5,{})};
/* ordinary fabric: terraces cut from the plot polygon itself */
function terraces(b){if(b.houses)return b.houses;const r=RNG(b.seed),H=[];const P=insetE(b.P,b.P.map(()=>1.5));
  let bl=0,ux=1,uy=0;for(let i=0;i<P.length;i++){const q=P[(i+1)%P.length],l=Math.hypot(q[0]-P[i][0],q[1]-P[i][1]);if(l>bl){bl=l;ux=(q[0]-P[i][0])/l;uy=(q[1]-P[i][1])/l}}
  const span=(Q,x,y)=>{let a=1e9,b=-1e9;for(const p of Q){const t=p[0]*x+p[1]*y;a=Math.min(a,t);b=Math.max(b,t)}return [a,b]};
  const band=(Q,x,y,a,b)=>{const A=clipHalf(Q,-x,-y,-a);return A.length>2?clipHalf(A,x,y,b):A};
  const [v0,v1]=span(P,-uy,ux),D=v1-v0,rows=D>150?3:D>72?2:1,yard=rows>1?9:0,rd=(D-yard*(rows-1))/rows;
  for(let k=0;k<rows;k++){const R=band(P,-uy,ux,v0+k*(rd+yard),v0+k*(rd+yard)+rd);if(R.length<3)continue;const [a0,a1]=span(R,ux,uy);const n=Math.max(1,Math.round((a1-a0)/36));let a=a0;for(let i=0;i<n;i++){const e=i===n-1?a1:a0+(a1-a0)*(i+1)/n+(r()-.5)*10;const h=band(R,ux,uy,a,e-.3);a=e;if(h.length>2&&Math.abs(area(h))>190)H.push(h)}}
  const base={bank:34,theatre:27,theatre2:22,market:25,water:22,foundry:18}[b.d],style=r();
  b.houses=H.map(P=>({P:cw(P),c:cen(P),h:base*(.82+r()*.42),roof:clamp(style*.8+r()*.25,0,1),ch:r(),s:r()*1e6|0})).sort((a,b)=>a.c[1]-b.c[1]);return b.houses}
function drawFabric(E,b){const o=E.P;for(const h of terraces(b)){const r=RNG(h.s);E.k=.62;E.box(h.P,0,h.h,{win:{bw:8,fh:10,rng:r,lit:.03,w:.36,h:.5}});E.k=.72;
    if(h.roof<.42){E.solid(h.P,h.h,scaleP(h.P,.70),h.h+8,{side:{up:1,add:.10,fill:o.roof},lid:{t:.05}})}
    else if(h.roof<.86){E.solid(h.P,h.h,scaleP(h.P,.16),h.h+11,{side:{up:1,add:.06,fill:o.roof},lid:{line:.4}})}
    else{const c=h.c;E.box([[c[0]-5,c[1]-4],[c[0]+5,c[1]-4],[c[0]+5,c[1]+4],[c[0]-5,c[1]+4]],h.h,h.h+6,{})}
    if(h.ch<.7){const c=h.c,z=h.h+(h.roof<.86?6:0);E.box([[c[0]+4,c[1]-6],[c[0]+8,c[1]-6],[c[0]+8,c[1]-3],[c[0]+4,c[1]-3]],z,z+9,{})}}E.k=1}
function drawBuilding(E,b){E.P=b.fire?{...INK.you,fill:'#d9d2ba',side:'#b9b095',roof:'#8b836d'}:INK[b.owner];E.k=1;if(b.type==='fabric'){E.P=INK.city;drawFabric(E,b);return}E.k=b.owner==='open'?.85:1.08;RECIPE[b.type](new Site(E,b),b.level);E.k=1}
const HEIGHT=b=>b.type==='hq'?200:b.type==='pikehq'?235:b.type==='fabric'?60:b.type==='press'?80+b.level*30:70+b.level*20;
/* shadow outline on the ground, thrown east */
function shadows(b){if(b.shadow)return b.shadow;const mk=(P,h)=>hull(P.concat(P.map(p=>[p[0]+h*.62,p[1]+h*.10])));if(b.type==='fabric')return b.shadow=terraces(b).map(h=>mk(h.P,h.h));
  const S={F:b.F,p:Site.prototype.p,R:Site.prototype.R};const w=b.F.w/2,d=b.F.d/2,h=[0,30,44,58,72][b.level];const R=[mk(S.R(-w,w,-d,d*.7),h*.72)];if(b.type==='hq')return b.shadow=[mk(b.P,40),mk(S.R(-34,34,-30,30),110)];if(b.type==='pikehq')return b.shadow=[mk(S.R(-w,w,-d,d),34),mk(S.R(-w*.6,w*.6,-d*.6,d*.5),130)];
  if(b.type==='press'||b.type==='hotel')R.push(mk(S.R(-w*.6,w*.6,-d*.7,d*.5),h*1.25));return b.shadow=R}
