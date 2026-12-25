// All GLSL for the city. Everything is lit by one idea: the light on the streets belongs to whoever owns the block.
const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec3 uCam; uniform float uTime, uHaze, uDim; uniform sampler2D uLight;
const vec3 AMBER = vec3(1.0,.43,.07), MERC = vec3(.44,.90,.72), NEUT = vec3(.95,.52,.36);
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
vec3 skyCol(vec3 d){
  float y=max(d.y,0.); float west=.5+.5*dot(normalize(d.xz+1e-4),normalize(vec2(-.55,-.83)));
  vec3 low=mix(vec3(.11,.056,.080),vec3(.43,.140,.088),pow(west,6.)), mid=mix(vec3(.060,.036,.066),vec3(.112,.046,.084),west), top=vec3(.034,.022,.045);
  vec3 c=mix(low,mid,smoothstep(0.,.105,y)); return mix(c,top,smoothstep(.09,.5,y)); }
vec3 light(vec2 xz){ vec2 u=xz/120.+.5; vec3 l=texture(uLight,clamp(u,0.,1.)).rgb; vec2 e=smoothstep(vec2(.5),vec2(.42),abs(u-.5)); return l*l*2.2*e.x*e.y; }
vec3 haze(vec3 c, vec3 w){
  vec3 v=w-uCam; float dist=length(v); vec3 d=v/dist;
  float f=1.-exp(-pow(dist*uHaze,1.55)); f*=mix(.42,1.,exp(-max(w.y,0.)*.028));
  float deep=smoothstep(.25,.95,f); vec3 hc=mix(vec3(.052,.034,.054),skyCol(vec3(d.x,0.,d.z))*mix(.55,1.,smoothstep(.75,1.,f)),deep*deep); hc+=light(w.xz)*.16*exp(-w.y*.07);
  return mix(c,hc,clamp(f,0.,1.)); }
`;
export const buildingVS = COMMON + `
layout(location=0) in vec3 aP; layout(location=1) in vec4 i0; layout(location=2) in vec4 i1; layout(location=3) in vec4 i2; layout(location=4) in vec4 i3; layout(location=5) in vec4 i4;
uniform mat4 uVP; out vec3 vW, vL; flat out vec3 vS; flat out vec4 vA, vB; flat out float vStyle; flat out float vY0;
void main(){
  float g=clamp((uTime-i3.w)/1.5,0.,1.); g=1.-pow(1.-g,3.); float k=mix(i4.x,1.,g);
  vec3 p=aP; p.x=p.x*mix(1.,i2.x,p.y)+i2.z*p.y; p.z*=mix(1.,i2.y,p.y);
  vec3 L=p*i1.xyz; vL=vec3(L.x,p.y*i1.y,L.z); vS=i1.xyz; vY0=i0.y;
  float c=cos(i0.w),s=sin(i0.w); vec3 w=vec3(c*L.x+s*L.z,(i0.y+L.y)*k,-s*L.x+c*L.z); w.xz+=i0.xz;
  vW=w; vA=vec4(i3.xyz,i4.y); vB=i4; vStyle=i2.w; gl_Position=uVP*vec4(w,1.); }`;
export const buildingFS = COMMON + `
in vec3 vW, vL; flat in vec3 vS; flat in vec4 vA, vB; flat in float vStyle; flat in float vY0; uniform float uCyl, uMirror; out vec4 o;
vec3 own(float w){ return w<-.5?NEUT:w<.5?AMBER:MERC; }
// box-filtered window grid: near it shows panes, far it melts to the right average instead of sparkling
float pane(vec2 uv, vec2 size, float p, float seed, out float rnd){
  vec2 fw=max(fwidth(uv),1e-4), id=floor(uv), f=abs(fract(uv)-.5); rnd=h21(id+seed*17.3);
  vec2 e=smoothstep(size*.5+fw*.6,size*.5-fw*.6,f); float m=e.x*e.y*step(rnd,p); rnd=rnd/max(p,.01);
  float far=smoothstep(.7,1.6,max(fw.x,fw.y)); float m2=mix(m,p*size.x*size.y*.72,far); rnd=mix(rnd,.5,far); return m2; }
void main(){
  vec3 n=normalize(cross(dFdx(vW),dFdy(vW))); vec3 V=normalize(uCam-vW); if(dot(n,V)<0.) n=-n; if(uMirror>.5 && vW.y<.02) discard;
  vec3 ln=normalize(cross(dFdx(vL),dFdy(vL))); float W,u; if(uCyl>.5){ W=3.1416*vS.x; u=atan(vL.z,vL.x)/6.2832*W; } else if(abs(ln.x)>abs(ln.z)){ W=vS.z; u=vL.z; } else { W=vS.x; u=vL.x; }
  int st=int(vStyle+.5); float seed=vA.x, y=vY0+vL.y; bool roof=n.y>.75; bool slope=n.y>.2;
  float on=clamp((uTime-vB.y)/1.1,0.,1.); float wipe=step(y,(uTime-vB.y)*16.); float ow=mix(vA.z,vA.y,wipe); if(vA.z<-.5) ow=vA.y; else on=1.;
  vec3 lc=own(ow); bool merc=ow>.5; float gain=vB.z*mix(on,1.,ow<-.5?1.:0.);
  vec3 street=light(vW.xz);
  vec3 alb=mix(vec3(.105,.075,.078),vec3(.17,.122,.105),h11(seed*7.1)); if(st==4) alb=vec3(.055,.045,.055); if(st==3) alb=vec3(.15,.072,.056); if(st==6) alb=vec3(.07,.058,.062); if(st==9) alb=vec3(.078,.045,.048); if(st==8) alb=vec3(.055,.066,.034);
  vec3 amb=skyCol(vec3(n.x,.32+.5*max(n.y,0.),n.z))*(1.15+.95*max(n.y,0.))+vec3(.030,.020,.031);
  vec3 west=vec3(.62,.24,.14)*max(dot(n,normalize(vec3(-.55,.1,-.83))),0.)*.55;
  vec3 c=alb*(amb*1.7+west)+ alb*street*2.3*exp(-y*.24)*(1.-.5*max(n.y,0.)); c+=alb*vec3(.5,.25,.15)*.35*exp(-y*.8);
  if(roof){ c*=.75+.35*vn(vW.xz*2.3+seed); vec2 q=abs(vL.xz)-vS.xz*.5; float ed=smoothstep(-.34,-.12,max(q.x,q.y)); if(uCyl<.5) c+=alb*ed*.06; }
  vec3 e=vec3(0.); float r=0.;
  if(!slope){
    if(st==0){ vec2 cell=vec2(max(1.,floor(W/.44)),1.); float m=pane(vec2((u/W+.5)*cell.x,y/.5),vec2(.5,.5),.14+.16*h11(seed),seed,r); e=mix(NEUT,vec3(1.,.74,.48),r)*m*.85*(.35+r); c*=.86+.14*step(.16,fract(y/.5)); }
    else if(st==1){ float g=max(1.,floor(W/(merc?.30:.70))); float m=pane(vec2((u/W+.5)*g,y/.62),merc?vec2(.56,.86):vec2(.90,.54),.86,seed,r); float gl=smoothstep(1.35,1.1,y); e=lc*m*(gl*2.3+(1.-gl)*(.35+.85*r*r)); e+=mix(lc,vec3(1.,.85,.7),.5)*m*gl*.8; }
    else if(st==2){ float g=max(2.,floor(W/.42)); float m=pane(vec2((u/W+.5)*g,y/.52),merc?vec2(.38,.74):vec2(.62,.46),.60,seed,r); e=mix(lc,vec3(1.,.82,.62)*dot(lc,vec3(.4)),.22*r)*m*(.7+1.3*r); }
    else if(st==3){ float g=max(2.,floor(W/(merc?.34:.8))); float v=(y-vY0)/vS.y; float m=pane(vec2((u/W+.5)*g,v*2.+.5),merc?vec2(.6,.52):vec2(.86,.5),.9,seed,r)*step(.25,v); e=lc*m*(1.1+.7*r); }
    else if(st==4){ float g=max(2.,floor(W/(merc?.25:.50))); float fl=h21(vec2(floor(y/.42),seed*91.)); float m=pane(vec2((u/W+.5)*g,y/.42),merc?vec2(.52,.92):vec2(.93,.52),mix(.30,.92,smoothstep(.12,.5,fl)),seed,r); e=lc*m*(.30+1.25*r*r); c+=skyCol(reflect(-V,n))*.10; }
  } else if(st==3 && !roof){ float g=max(2.,floor(W/.7)); vec2 fr=fract(vec2((u/W+.5)*g,0.)); e=lc*1.25*step(.1,fr.x); }
  else if(st==9){ c*=.8+.3*step(.5,fract(length(vL.xz)*3.)); }
  if(st==5){ float b=1.; if(slope||roof){ vec2 q=(vL.xz/vS.xz+.5)*floor(vS.xz/.7+1.); vec2 f=abs(fract(q)-.5), w=fwidth(q); vec2 k=smoothstep(vec2(.5),.5-max(w,.1),f); b=mix(k.x*k.y,.72,smoothstep(.4,1.,max(w.x,w.y))); } e=mix(lc,vec3(1.,.9,.75),.10)*b*1.55; }
  if(st==7){ float b=.35+.65*smoothstep(.2,.9,sin(uTime*2.2+seed*40.)); e=vec3(1.,.09,.05)*4.*b; gain=1.; }
  if(st==10){ e=vec3(1.,.62,.34)*2.2; gain=1.; }
  c+=e*gain; o=vec4(haze(c,vW)*uDim,1.); }`;
export const groundVS = COMMON + `layout(location=0) in vec2 aP; uniform mat4 uVP; out vec3 vW; void main(){ vW=vec3(aP.x,0.,aP.y); gl_Position=uVP*vec4(vW,1.); }`;
export const groundFS = COMMON + `
in vec3 vW; uniform sampler2D uRefl, uLots; uniform vec2 uRes; uniform vec4 uEvent; uniform float uShow; out vec4 o;
float riverEdge(float x){ return 45.+3.*sin(x*.024)+1.5*sin(x*.07+1.); }
vec3 refl(vec2 off,float sm){ vec2 u=gl_FragCoord.xy/uRes; vec3 a=vec3(0.); for(int i=0;i<6;i++){ float k=(float(i)-1.2)*sm; a+=min(texture(uRefl,u+off+vec2(0.,-k)).rgb,vec3(4.)); } return a/6.; }
float cars(vec2 p, float lane, float dir, float t, float scale, out float tail){ // p.x along, p.y across, in lots
  float s=p.x*3.2-dir*t*(.42+.2*h11(lane*3.7)); float id=floor(s); float f=fract(s)-.5; float there=step(.60,h21(vec2(id,lane*7.3)));
  float ax=exp(-pow(p.y/.0095,2.)), wide=exp(-pow(p.y/.022,2.)); float back=f*-dir; float hd=exp(-pow(f/.055,2.)); float st=smoothstep(-.02,.03,back)*exp(-max(back,0.)*9.); tail=there*(ax*hd*1.6+wide*st*.20); return tail; }
void main(){
  vec2 xz=vW.xz, p=xz/10.; vec2 cell=floor(p), f=fract(p); vec2 fw2=fwidth(p); float fw=max(fw2.x,fw2.y);
  vec3 V=normalize(uCam-vW); float fres=.04+.96*pow(1.-max(V.y,0.),4.); vec3 L=light(xz);
  bool board=all(greaterThanEqual(cell,vec2(-4.)))&&all(lessThan(cell,vec2(4.))); vec4 lot=board?texelFetch(uLots,ivec2(cell+4.),0):vec4(0.); float ow=floor(lot.r*255.+.5)-1., gr=floor(lot.g*255.+.5);
  float re=riverEdge(xz.x); bool river=xz.y>re && xz.y<re+46.; float inset=.055; vec2 fe=min(f,1.-f); float de=min(fe.x,fe.y); bool pond=board&&gr>.5&&gr<1.5&&de>inset;
  vec3 c;
  if(river||pond){
    float t=uTime*.5; vec2 q=xz*vec2(.55,1.2); vec2 rip=vec2(vn(q+vec2(t,t*.4))-.5,vn(q*1.7-vec2(t*.7,t))-.5)+.5*vec2(vn(q*4.+t)-.5,vn(q*4.3-t)-.5);
    float dist=length(uCam-vW); vec2 off=rip*vec2(.012,.05)*min(1.,60./dist);
    c=vec3(.010,.011,.013)+skyCol(reflect(-V,normalize(vec3(rip.x*.12,1.,rip.y*.12))))*.42*fres; c+=refl(off,.011)*.95;
    float b=river?min(xz.y-re,re+46.-xz.y):(de-inset)*10.; c+=L*.16*exp(-max(b,0.)*.12)*(.4+1.2*vn(q*2.+rip*2.)); if(river){ float dz=xz.y-re, lx=xz.x-dz*V.x/max(V.z,.2); float ls=fract(lx*.22)-.5; float lh=h11(floor(lx*.22)+7.); float br=smoothstep(.35,.8,vn(vec2(lx*2.2,xz.y*4.2)+vec2(0.,-uTime*1.1))); c+=vec3(.95,.42,.17)*exp(-pow(ls+(vn(vec2(xz.y*1.3,lx*.3+uTime*.6))-.5)*.16,2.)*110.)*exp(-dz*(.16+.30*lh))*br*(.18+.45*lh); } c*=.35+.65*smoothstep(0.,.5,b);
  } else {
    bool block=de>.125; float along=fe.x<fe.y?p.y:p.x, across=fe.x<fe.y?(f.x<.5?f.x:f.x-1.):(f.y<.5?f.y:f.y-1.);
    float n=vn(xz*.35)*.6+vn(xz*1.4)*.4; float wet=smoothstep(.30,.72,n)*.75+.25;
    vec3 alb=block?vec3(.058,.046,.044):vec3(.034,.029,.032); if(block) alb*=.8+.4*vn(xz*1.1); if(gr>1.5&&block) alb=vec3(.022,.03,.016)*(.7+.9*vn(xz*1.6));
    vec3 amb=vec3(.20,.105,.12); vec3 lamp=vec3(.95,.42,.17); float inB=board?1.:.8;
    c=alb*(amb*.8+L*3.2);
    if(!block){
      float ls=fract(along*4.)-.5; float pool=exp(-ls*ls*16.)*exp(-pow((abs(across)-.085)/.05,2.)); pool=mix(pool,.17,smoothstep(.05,.2,fw));
      c+=alb*pool*(lamp*2.4*inB+L*9.); 
      float cross=step(.125,min(fract(along),1.-fract(along)))<.5?0.:1.; float d=step(.5,fract(along*14.))*smoothstep(.006+fw,.002,abs(across))*cross; c+=vec3(.16,.12,.10)*d*smoothstep(.02,.004,fw)*.6;
      float zdir=fe.x<fe.y?1.:0.; float tl; float ln=fe.x<fe.y?floor(p.x+.5):floor(p.y+.5)+60.; float side=sign(across); float far=smoothstep(.10,.03,fw);
      float car=cars(vec2(along,abs(across)-.045),ln*2.+side,side,uTime*.55,1.,tl); vec3 cc=(zdir>.5?side>0.:side>0.)?vec3(1.,.76,.50):vec3(.95,.12,.05); c+=cc*car*far*1.5*(xz.y<re-1.?1.:0.);
      c+=refl(vec2((n-.5)*.004,0.),.024)*wet*(.30+.90*fres)*1.35; c+=skyCol(reflect(-V,vec3(0.,1.,0.)))*wet*(.16+fres)*.75;
    } else { c+=refl(vec2(0.),.012)*wet*(.03+.4*fres)*.5; 
      if(gr>1.5){ vec2 g=abs(f-.5)-.17; c+=lamp*.30*exp(-dot(g,g)*260.); } }
    if(board && ow>-.5 && de>.125-.02){ float on=lot.b; vec3 lc=ow<.5?AMBER:MERC; float w=.022+fw*.35; float line=smoothstep(w,w*.35,abs(de-.137)); float dash=ow<.5?1.:smoothstep(.38,.5,abs(fract(along*9.)-.5)*2.); c+=lc*line*dash*on*(1.5+lot.a); if(block) c+=lc*alb*on*3.2; }
    if(xz.y>re-1.1&&xz.y<re){ c=vec3(.05,.037,.036)+L*.05; float ls=fract(xz.x*.22)-.5; c+=lamp*exp(-ls*ls*90.)*.9; }
    if(xz.y>re+46.) c*=.5; float out_=max(abs(xz.x)-235.,-xz.y-290.); if(out_>0.&&xz.y<re){ vec2 q=xz*vec2(.45,.30); float s=h21(floor(q)); vec2 qf=fract(q)-.5; vec2 qw=fwidth(q); float fa=smoothstep(.35,1.3,max(qw.x,qw.y)); float grp=.35+vn(xz*.03)*1.1; c+=mix(NEUT,vec3(1.,.62,.32),s)*mix(step(.80,s)*exp(-dot(qf,qf)*16.)*1.8,.055,fa)*grp; }
  }
  if(uEvent.w!=0. && uShow>0.){ vec2 e=abs(xz-uEvent.xy); float d=max(e.x,e.y)-25.; float ins=step(d,0.)*(all(lessThan(abs(xz),vec2(40.)))?1.:0.); float pxw=fw*10.; float ln=smoothstep(.42+pxw*1.4,.08,abs(d+.4)); vec3 ec=uEvent.w>0.?vec3(1.,.92,.70):vec3(.95,.11,.09);
    float h=uEvent.w>0.?fract((max(e.x,e.y))*.2-uTime*.45):fract((xz.x+xz.y)*.16); float ha=uEvent.w>0.?smoothstep(.80,1.,h):smoothstep(.62,.7,h)*smoothstep(1.,.92,h); 
    float live=uEvent.z; if(uEvent.w<0.) c*=1.-.45*ins*live; c+=ec*(ln*ins*2.6+ins*ha*(.30+.45*live))*uShow; }
  o=vec4(haze(c,vW)*uDim,1.); }`;
export const quadVS = `#version 300 es
layout(location=0) in vec2 aP; out vec2 vU; void main(){ vU=aP*.5+.5; gl_Position=vec4(aP,1.,1.); }`;
export const skyFS = COMMON + `in vec2 vU; uniform mat4 uInv; out vec4 o; void main(){ vec4 a=uInv*vec4(vU*2.-1.,1.,1.); vec3 d=normalize(a.xyz/a.w-uCam); vec3 c=skyCol(d);
  if(d.y>.005){ vec2 q=d.xz/(d.y+.09)*1.1; float n=vn(q*.8+uTime*.004)*.55+vn(q*2.1)*.3+vn(q*5.)*.15; float w=.5+.5*dot(normalize(d.xz),normalize(vec2(-.55,-.83))); c=mix(c,mix(vec3(.05,.03,.045),vec3(.72,.27,.17),w*w)*(.55+.6*n),smoothstep(.42,.75,n)*.6*smoothstep(.0,.05,d.y)); }
  o=vec4(c*uDim,1.); }`;
export const smokeVS = COMMON + `layout(location=0) in vec2 aP; layout(location=1) in vec4 i0; uniform mat4 uVP; uniform vec3 uR, uU; out vec2 vU; out float vK; out vec3 vW;
void main(){ float id=float(gl_VertexID/6)*0.; float k=fract(uTime*.075+i0.w); vec3 c=i0.xyz+vec3(5.5*k*k+1.2*k,7.5*k,-1.8*k); c.x+=sin(i0.w*40.+k*5.)*.5*k; float s=mix(.45,3.4,k); vW=c+(uR*aP.x+uU*aP.y)*s; vU=aP; vK=k; gl_Position=uVP*vec4(vW,1.); }`;
export const smokeFS = COMMON + `in vec2 vU; in float vK; in vec3 vW; out vec4 o; void main(){ float d=dot(vU,vU); float a=exp(-d*3.2)*smoothstep(1.,.6,d)*smoothstep(0.,.08,vK)*pow(1.-vK,1.6)*.42; vec3 c=vec3(.23,.145,.15)+light(vW.xz)*.32*exp(-vK*1.5); o=vec4(haze(c,vW)*uDim*a,a); }`;
export const brightFS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT; uniform vec2 uPx; out vec4 o; void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 d=vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.)*uPx; vec3 s=min(texture(uT,vU+d).rgb,vec3(5.)); c+=s; } c*=.25; float l=max(c.r,max(c.g,c.b)); o=vec4(c*smoothstep(.32,1.1,l),1.); }`;
export const blurFS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT; uniform vec2 uPx; out vec4 o; void main(){ vec3 c=texture(uT,vU).rgb*.227; c+=(texture(uT,vU+uPx*1.385).rgb+texture(uT,vU-uPx*1.385).rgb)*.316; c+=(texture(uT,vU+uPx*3.231).rgb+texture(uT,vU-uPx*3.231).rgb)*.0703; o=vec4(c,1.); }`;
export const finalFS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT,uB1,uB2; uniform float uTime,uBloom; uniform vec4 uShade; out vec4 o;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ vec3 c=texture(uT,vU).rgb; c+=texture(uB1,vU).rgb*.42*uBloom+texture(uB2,vU).rgb*.50*uBloom; c*=1.28;
  float M=max(c.r,max(c.g,c.b))+1e-4; float tm=(M*(2.51*M+.03))/(M*(2.43*M+.59)+.14); vec3 a=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); c=mix(a,c/M*min(tm,1.),.50); c=pow(clamp(c,0.,1.),vec3(1./2.05)); 
  vec2 q=vU-.5; c*=1.-.42*dot(q,q)*1.6; float g=h(gl_FragCoord.xy+floor(uTime*18.)*7.)-.5; c+=g*.022; o=vec4(c,1.); }`;
