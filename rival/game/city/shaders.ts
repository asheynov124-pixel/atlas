// All GLSL. Ported from the approved night study; plots carry their owner, income light and animation as uniforms.

export const HDR = `#version 300 es
//DEFS
precision highp float;precision highp int;
#define PI 3.14159265
float h1(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
#ifdef FAST
float fb(vec2 p){return ns(p)*.62+.16;}
#else
float fb(vec2 p){return ns(p)*.5+ns(p*2.03+7.)*.25+ns(p*4.1+3.)*.125+ns(p*8.3)*.0625;}
#endif
const vec3 AMB=vec3(1.,.43,.095),ICE=vec3(.36,.70,1.),DIM=vec3(.95,.62,.36);
vec3 ownc(int o){return o==1?AMB:o==2?ICE:DIM;}
#define EXT 2600.
`;
export const VS_CITY = HDR + `layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec2 uv;layout(location=3)in uvec4 a;layout(location=4)in vec4 t;
uniform mat4 VP;uniform float uFlip;uniform vec3 uEye;uniform vec4 uAnim;uniform mat4 uM;uniform float uUseM;out vec3 vP;out vec3 vN;out vec2 vU;flat out uvec4 vA;out vec4 vT;
void main(){vP=p;vN=n;vU=uv;vA=a;vT=vec4(t.rgb*t.rgb,t.a*255.);vec3 q=p;if(uUseM>.5){q=(uM*vec4(p,1.)).xyz;vN=mat3(uM)*n;vP=q;}if(uFlip>.5)q.y=-1.6-q.y;gl_Position=VP*vec4(q,1);}`;
export const FS_CITY = HDR + `in vec3 vP;in vec3 vN;in vec2 vU;flat in uvec4 vA;in vec4 vT;out vec4 o;
uniform sampler2D uL,uR,uS;uniform int uOwn;uniform vec4 uPl,uAnim;
/* uPl: lit share, upper floor lit, glow multiplier, highlight   uAnim: clip height, wave height, wave strength, dusk */
uniform vec3 uEye;uniform vec2 uRes;uniform float uFlip,uTick,uPhoto;
#define uClk 100.
float bx(float x,float a,float b,float w){w=max(w,.0008);return clamp((x-a)/w+.5,0.,1.)*clamp((b-x)/w+.5,0.,1.);}
vec3 lm(vec2 q){vec3 c=texture(uL,q/EXT+.5).rgb;return c*c*3.4;}
#ifdef DYN
uniform sampler2D uD;
#endif
void main(){
#ifdef DYN
 if(texture(uD,gl_FragCoord.xy/uRes).a<length(uEye-vP)*.001-.0022)discard;
#endif
 if(uFlip>.5&&vP.y<-.75)discard;
 int m=int(vA.x);if(m==13){float e=dot(normalize(vN),normalize(uEye-vP));if(ns(vP.xz*3.1+vP.y*2.3)*.75+ns(vP.zy*5.)*.35>e*1.5+.22)discard;}int own=int(vA.y);float lit=float(vA.z)/255.,pw=1.;bool mine=own==9||own==4;if(own==9){own=uOwn;lit*=uPl.x;pw=mix(.12,1.,smoothstep(.02,.4,uPl.x))*uPl.z;}else if(own==4){own=uOwn;lit=uPl.y;pw=mix(.2,1.,uPl.y);}else if(own==3){own=1;pw=.8;}
 float wave=0.;if(mine){if(vP.y>uAnim.x)discard;float wd=vP.y-uAnim.y;wave=uAnim.z*exp(-wd*wd/14.);if(uAnim.z>0.&&wd>0.)lit*=.35;else if(uAnim.z>0.)lit=mix(lit,1.,uAnim.z*.8);}
 float sd=float(vA.w);vec3 N=normalize(vN),V=normalize(uEye-vP);float dist=length(uEye-vP);
 vec3 alb=vT.rgb,em=vec3(0);vec3 oc=ownc(own);float power=own==0?.34:1.;
 vec2 w=fwidth(vU);float fw=max(w.x,w.y),far=smoothstep(.32,.95,fw);float gl=0.,wall=1.-abs(N.y);
 float grain=.82+.36*fb(vP.xz*.9+vP.y*vec2(.7,1.3));float y0=vT.a;
 if(m==2||m==3||m==4||m==5||m==17){
  vec2 c=floor(vU),f=fract(vU);vec2 lo=vec2(.27,.2),hi=vec2(.73,.8);float arch=0.;
  if(m==3){lo=vec2(.2,.16);hi=vec2(.8,.84);}
  if(m==4){lo=vec2(.13,.14);hi=vec2(.87,.86);arch=.3;}
  if(m==5){lo=vec2(.1,.05);hi=vec2(.9,.8);arch=.26;}
  if(m==17){lo=vec2(.14,.04);hi=vec2(.86,.94);}
  float top=hi.y;if(arch>0.){float k=(f.x-.5)/((hi.x-lo.x)*.5);top=hi.y-arch*(1.-sqrt(max(0.,1.-k*k)));}
  float mk=bx(f.x,lo.x,hi.x,w.x)*bx(f.y,lo.y,top,w.y);float cov=(hi.x-lo.x)*(hi.y-lo.y)*(arch>0.?.93:1.);
  float r=h3(vec3(c,sd)),r2=h3(vec3(c.yx+17.,sd+3.));float L=lit;if(m==5)L=own==0?.42:min(1.,lit+.35);if(m==17)L=own==0?.6:1.;
  float phase=floor(uTick*.05+r2*7.);r=fract(r+h1(vec2(phase,r2*91.))*.0+r2*.37);float on=step(r,L);
  /* glazing bars, curtains, depth of the room */
  float bars=1.;if(m==4)bars=1.-.75*(1.-(1.-bx(fract(f.x*4.),0.,.08,w.x*4.))*(1.-bx(fract(f.y*5.),0.,.08,w.y*5.)));else if(m==2)bars=1.-.7*bx(f.x,.485,.515,w.x)-.5*bx(f.y,.56,.59,w.y);else if(m==3)bars=1.-.5*bx(f.x,.48,.52,w.x);
  bars=mix(bars,1.,smoothstep(.1,.35,fw));
  float cur=mix(1.,.45,step(.62,r2)*step(mix(.35,.75,h1(vec2(r2,r)*77.)),f.y))*(.62+.62*f.y);cur=mix(cur,1.,far);
  float inten=.35+1.5*r2*r2*r2+.35*r;vec3 wc=oc;if(own==0)wc=mix(vec3(1.,.56,.27),vec3(.85,.8,.72),step(.72,fract(r2*9.)));else if(own==1)wc=mix(oc,vec3(1.,.62,.26),fract(r2*13.)*.6);else wc=mix(oc,vec3(.66,.88,1.),fract(r2*13.)*.8);
  if(m==5||m==17)inten=.9+.5*r2;
  vec3 e=wc*inten*on*mk*bars*cur;vec3 ea=mix(oc,wc,.3)*.78*L*cov;em=mix(e,ea,far)*(own==0?.42:1.75)*(m==5?1.1:1.);
  if(m==17)em*=.55;
  gl=mix(mk*(1.-on),cov*(1.-L),far)*.42;
  /* masonry relief: piers, sills, string courses */
  float pier=m==3?smoothstep(.12,.0,min(f.x,1.-f.x))*.35:0.;float sill=bx(f.y,lo.y-.07,lo.y,w.y)*bx(f.x,lo.x-.05,hi.x+.05,w.x)*.55;float lint=bx(f.y,top,top+.05,w.y)*bx(f.x,lo.x-.03,hi.x+.03,w.x)*.3;float reveal=bx(f.x,lo.x-.03,lo.x,w.x)*bx(f.y,lo.y,top,w.y);
  alb*=mix(1.+pier+sill+lint-reveal*.5,1.,far)*(1.-.12*step(.94,f.y)*(1.-far));alb=mix(alb,vec3(.012,.016,.024),mix(mk,cov,far));
 }else if(m==6){vec2 f=fract(vU);float rib=1.-(1.-bx(f.x,0.,.12,w.x))*(1.-bx(f.y,0.,.1,w.y));rib=mix(rib,.2,far);float r=h3(vec3(floor(vU),sd));float I=own==0?.12:.22+lit*.62;em=oc*I*(1.-rib)*(mix(.45+.9*r,.9,far))*(.65+.55*fb(vP.xz*.35+vP.y*.3));gl=.5*(1.-rib);alb=vec3(.02,.025,.03);}
 else if(m==7){em=oc*(own==0?.45:own==2?1.7:2.1)*pw;}
 else if(m==21){float f=fract(vU.x*.9),g=fract(vU.y*1.1);float d=length(vec2(f-.5,(g-.5)));float a=smoothstep(.42,.1,d);a=mix(a,.32,smoothstep(.3,.8,fw));em=(own==0?oc*.25:mix(oc,vec3(1.,.8,.5),own==1?.25:0.)*3.8)*a+oc*(own==0?.05:.45);em*=pw;}
 else if(m==8){vec2 z=(vU/vec2(uClk,uClk)-.5)*2.;float r=length(z),aa=fwidth(r);float face=1.-smoothstep(.86,.86+aa,r);float an=atan(z.x,z.y);float tick=smoothstep(.09,.05,abs(fract(an/(2.*PI)*12.+.5)-.5))*step(.68,r)*step(r,.82);vec2 h=vec2(sin(5.6),cos(5.6)),g=vec2(sin(1.1),cos(1.1));float hd=max(smoothstep(.09,.05,abs(z.x*h.y-z.y*h.x))*step(0.,dot(z,h))*step(r,.45),smoothstep(.07,.03,abs(z.x*g.y-z.y*g.x))*step(0.,dot(z,g))*step(r,.68));em=mix(oc,vec3(1.,.86,.62),own==1?.45:.2)*(own==0?.6:2.1)*face*(1.-max(tick,hd)*.9)*pw;}
 else if(m==11){float n=fb(vP.xz*.8+vP.y*.7);em=mix(vec3(1.5,.22,.03),vec3(4.,1.7,.4),n)*(own==0?.5:1.3)*mix(.25,1.,pw);}
 else if(m==18){float s=texture(uS,vec2(vU.x,1.-vU.y)).r;if(s<.12)discard;em=oc*(own==0?.3:3.4)*s*pw;alb=vec3(.01);}
 else if(m==1){float j=mix(.86,1.,step(.04,fract(vP.x*.21+.1*sin(vP.z))))*mix(.9,1.,step(.03,fract(vP.z*.31)));float pz=smoothstep(.5,.72,fb(vP.xz*.09+sd));float lead=mix(1.-.35*(1.-step(.05,fract(vP.x*.14+vP.z*.06))),.96,smoothstep(.1,.5,fwidth(vP.x)));alb*=mix(vec3(1.),h1(vec2(sd,1.))<.35?vec3(1.7,1.45,1.15):h1(vec2(sd,2.))<.4?vec3(1.0,1.25,1.1):vec3(1.25,1.15,1.0),.8);alb*=grain*mix(j,.93,smoothstep(.02,.2,fwidth(vP.x)*.3))*lead*mix(1.45,.55,pz);gl=pz*.28;}
 else if(m==20){float r=fract(vU.y*2.4),c=fract(vU.x*1.3+.5*mod(floor(vU.y*2.4),2.));float t=(.72+.4*r)*(.9+.12*step(.08,c));t*=.88+.24*h3(vec3(floor(vU*vec2(1.3,2.4)),sd));alb*=mix(t,.94,smoothstep(.12,.4,fw))*(.85+.3*fb(vP.xz*.5));}
 else if(m==14){float r=abs(fract(vU.x*.55)-.5)*2.;alb*=mix(.78+.5*smoothstep(.75,1.,r),.92,smoothstep(.2,.7,fw))*(.7+.6*fb(vP.xz*.7+vP.y));}
 else if(m==9){vec2 q=vP.xz*.5;float j=min(step(.05,fract(q.x)),step(.05,fract(q.y)));alb*=mix(.7+.3*j,.93,smoothstep(.05,.3,fwidth(q.x)))*(.75+.5*fb(vP.xz*.35));}
 else if(m==12){alb*=.6+.9*fb(vP.xz*.5);}
 else if(m==13){alb=mix(vec3(.045,.07,.035),vec3(.085,.085,.036),h1(vec2(sd,3.)))*(.55+1.1*ns(vP.xz*2.1+vP.y*1.7));}
 else if(m==22){float w2=.75+.25*sin(vU.x*9.);alb*=w2;vec3 L=lm(vP.xz);em=alb*(own==0?vec3(.1):oc*1.15*(.35+.65*lit)+vec3(.25))*(.55+.6*vU.y)+alb*L*.5;}
 else if(m==0)alb*=grain;
 /* blue hour sky, last ember in the west */
 float ao=mix(1.,mix(.34,1.,smoothstep(0.,26.,vP.y)),wall);
 vec3 sky=mix(vec3(.022,.030,.050),vec3(.060,.080,.128),N.y*.5+.5)*ao;
 vec3 dusk=vec3(.105,.062,.075)*max(0.,dot(N,normalize(vec3(-.86,.28,-.42))));
 /* a moon, high in the south-east: every roof gets a bright side and a dark one */
 vec3 moon=vec3(.118,.150,.215)*pow(max(0.,dot(N,normalize(vec3(.62,.62,.48)))),1.4)*mix(.55,1.,smoothstep(2.,14.,vP.y));
 vec3 up=lm(vP.xz+N.xz*4.5);float hh=max(vP.y,0.);
 vec3 street=up*(exp(-hh/8.5)*1.25+exp(-hh/30.)*.22)*(N.y>.5&&hh>2.?.35:1.);
 vec3 col=alb*(sky*1.75+moon*2.1+dusk*1.7+street*1.25);
 /* owners floodlight their own stone */
 if(own>0&&lit>0.&&m!=7&&m!=6&&m!=16){float fl=exp(-max(0.,hh-y0)/11.)*.55+exp(-hh/20.)*.35;col+=alb*oc*lit*wall*fl*.62;col+=alb*oc*lit*.05;}
 /* glass mirrors the dusk */
 vec3 Rf=reflect(-V,N);vec3 skyR=mix(vec3(.075,.08,.10),vec3(.035,.055,.095),smoothstep(-.05,.6,Rf.y));float fr=.06+.94*pow(1.-max(dot(N,V),0.),5.);
 col+=skyR*gl*(.35+fr);
 if(m==14||m==20||m==1)col+=skyR*fr*.5+skyR*.05*(m==14?2.:1.);
 vec2 sc=gl_FragCoord.xy/uRes;
 if(m==19||m==9||m==15){ /* wet ground */
  float pud=smoothstep(.36,.62,fb(vP.xz*.055+3.))*(m==9?.35:1.);vec2 rip=vec2(ns(vP.xz*1.4)-.5,ns(vP.xz*1.7+9.)-.5);float rough=mix(.022,.004,pud)*clamp(500./dist,.35,2.2);
  vec3 rr=vec3(0);if(uFlip<.5&&uPhoto<.5){for(int i=0;i<5;i++){float k=float(i)-1.5;rr+=min(texture(uR,sc+vec2(rip.x*rough*.45,rip.y*rough+k*rough*.75)).rgb,vec3(3.));}rr*=.2;}
  float f2=.10+.5*pow(1.-max(V.y,0.),3.);col=col*mix(1.,.6,pud)+rr*1.5*f2*mix(.55,1.35,pud);
  if(m==19){float gleam=mix(.7,1.4,pud);col+=up*vec3(.050,.050,.052)*gleam;}
 }
 if(m==16){vec2 rip=vec2(ns(vP.xz*.3),ns(vP.xz*.35))-.5;vec3 rr=uFlip<.5?texture(uR,sc+rip*vec2(.004,.02)).rgb:vec3(0);col=vec3(.006,.011,.018)+rr*.6;}
 float cut=uAnim.x<900.&&mine?smoothstep(1.4,.0,uAnim.x-vP.y):0.;col+=em*(1.+wave*1.1);col+=alb*mix(oc,vec3(1.,.9,.7),.4)*wave*1.6+mix(oc,vec3(1.,.9,.7),.4)*(wave*.05+cut*1.3);col*=uPl.w;
 if(uPhoto>.5){float g=smoothstep(60.,-10.,vP.y);col=col*1.5;col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);o=vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1.);return;}
 o=vec4(min(col,vec3(24.)),dist*.001);
}`;
export const QUADVS = HDR + `out vec2 q;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);q=p;gl_Position=vec4(p*2.-1.,0,1);}`;
export const FS_WATER = HDR + `in vec3 vP;in vec3 vN;in vec2 vU;flat in uvec4 vA;in vec4 vT;out vec4 o;uniform sampler2D uL,uR,uD;uniform vec3 uEye;uniform vec2 uRes;uniform float uT;
void main(){vec2 sc=gl_FragCoord.xy/uRes;float d=length(uEye-vP)*.001;if(texture(uD,sc).a<d-.004)discard;
 vec2 p=vP.xz;float a=ns(p*vec2(.16,.42)+vec2(uT*.35,uT*.5)),b=ns(p*vec2(.37,.8)-vec2(uT*.5,uT*.2)+a),c=ns(p*1.3+uT*.8);vec2 r=vec2(a-.5,b-.5+(c-.5)*.35);float k=clamp(.5/d,.4,2.2);
 vec3 s=vec3(0);float W=0.;for(int i=0;i<7;i++){float t=(float(i)-3.)/3.,w=1.-abs(t)*.75;s+=min(texture(uR,sc+vec2(r.x*.007,(r.y*.034+t*.030))*k).rgb,vec3(6.))*w;W+=w;}s/=W;
 vec3 V=normalize(uEye-vP);float fr=.62+.5*pow(1.-V.y,3.);float gl=smoothstep(.62,.95,b*.6+c*.5);
 vec3 L=texture(uL,p/EXT+.5).rgb;o=vec4(vec3(.004,.008,.014)+vec3(.006,.010,.018)*(a*.7+gl*mix(.25,1.,smoothstep(.35,.9,d))+.25)+s*fr*(.95+mix(.35,1.1,smoothstep(.35,.9,d))*gl)+L*L*.05,1.);}`;
export const VS_RIB = HDR + `layout(location=0)in vec3 p;layout(location=1)in vec4 a;layout(location=2)in vec4 b;layout(location=3)in float d;uniform mat4 VP;uniform vec3 uEye;out vec4 vA;flat out vec4 vB;out float vD;out vec3 vP;out float vH;void main(){vP=p;vA=vec4(a.xy,d,a.w);vB=b;vD=length(uEye-p)*.001;gl_Position=VP*vec4(p,1);}`;
export const FS_TRAF = HDR + `in vec4 vA;flat in vec4 vB;in float vD;in vec3 vP;out vec4 o;uniform sampler2D uD,uL;uniform vec2 uRes;uniform float uT;
void main(){if(texture(uD,gl_FragCoord.xy/uRes).a<vD-.0035)discard;float px=vD*1000./uRes.y*.6;
 if(vB.z<.5){float sp=17.,c=(vA.x-uT*vB.y)/sp+vB.x;float id=floor(c),f=(c-id)*sp;float h=h1(vec2(id,vB.x*17.)),pr=step(h,vA.z);float x=f-(9.5+4.*h1(vec2(id,3.)));float y=vA.y;
  float tw=smoothstep(-.15,.25,vA.w);
  float soft=max(.25,px*.7);
  float hl=exp(-pow(max(0.,abs(abs(y)-.62)-.12)/soft,2.))*exp(-pow((x-2.1)/max(.45,soft*1.3),2.));
  float bx=max(x-2.,0.);float beam=step(2.,x)*exp(-bx/3.2)*exp(-y*y/(.5+bx*.35))*.22;
  float tl=exp(-pow(max(0.,abs(abs(y)-.66)-.1)/soft,2.))*exp(-pow((x+2.1)/max(.35,soft*1.2),2.));
  float tr=step(x,-1.6)*exp(min(x+1.6,0.)/3.4)*exp(-y*y/.75)*.33;float tr2=step(x,1.8)*exp(min(x-1.8,0.)/3.8)*exp(-y*y/.7)*.3;
  vec3 W=vec3(1.,.83,.60),R=vec3(1.,.07,.025);
  vec3 e=W*(hl*3.6*tw+beam+tr2*tw*1.1)+R*(tl*3.2*(1.-tw)+tr*(1.-tw)*1.7+tl*.25);
  float body=(1.-smoothstep(.78,.98,abs(y)))*(1.-smoothstep(1.95,2.25,abs(x)));float roof=(1.-smoothstep(.55,.7,abs(y)))*(1.-smoothstep(.7,1.1,abs(x+.3)));vec3 L=texture(uL,vP.xz/EXT+.5).rgb;vec3 bc=mix(vec3(.012,.015,.02),vec3(.05,.07,.10),roof*.7)+L*L*.4*(.3+roof);
  float fade=1.-smoothstep(.45,1.3,px);
  o=vec4(e*pr+bc*body*pr*fade,body*pr*fade*.92);
 }else{ /* people */float sp=2.6,c=(vA.x-uT*vB.y)/sp+vB.x;float id=floor(c),f=(c-id)*sp;float h=h1(vec2(id,vB.x*7.)),pr=step(h,vA.z);vec2 q=vec2(f-1.3-.8*(h-.5),vA.y-1.3*(h1(vec2(id,5.))-.5))*.82;float d=length(q);float fade=1.-smoothstep(.2,.6,px);vec3 L=texture(uL,vP.xz/EXT+.5).rgb;float m=smoothstep(.42,.28,d);float sh=smoothstep(.9,.0,length(q*vec2(1.,.6)-vec2(.0,.5)))*.4;vec3 coat=mix(vec3(.10,.09,.10),h1(vec2(id,9.))<.4?vec3(.34,.20,.12):vec3(.16,.20,.27),.8);float hat=smoothstep(.2,.1,length(q-vec2(.05,-.03)));o=vec4(((L*L*4.+vec3(.16,.19,.25))*coat*(.7+.9*h)+hat*(L*L*.8+.05))*m*pr*fade,max(m,sh)*pr*fade);}
}`;
/* threads: money, routes, marks.  a: s, v(m), strength, half width   b: colour index, speed, kind, phase
   kind 1 coins running  2 outline  3 steady thread with beads  4 soft area edge */
export const FS_MON = HDR + `in vec4 vA;flat in vec4 vB;in float vD;in vec3 vP;out vec4 o;uniform sampler2D uD;uniform vec2 uRes;uniform float uT;uniform vec3 uPal[16];
void main(){float occ=smoothstep(.006,.0,vD-texture(uD,gl_FragCoord.xy/uRes).a);int ci=int(vB.x+.5);vec3 c=uPal[ci];float px=vD*1000./uRes.y*.6,y=vA.y,hw=vA.w;
 if(vB.z<1.5){if(occ<=0.)discard;float fl=vA.z,sp=mix(34.,12.,min(fl,1.)),t=(vA.x-uT*vB.y)/sp+vB.w;float id=floor(t),f=(t-id)*sp,x=sp-f-3.;float s=max(.5+.55*fl,px*.9);
  float coin=exp(-(x*x+y*y)/(s*s)),tail=step(0.,x)*exp(-max(x,0.)/(5.+4.*fl))*exp(-y*y/(s*s*.6)),vein=exp(-y*y/(.10+fl*.35+px*px*.4));vec3 hot=mix(c,vec3(1.,.93,.8),.55);
  o=vec4((hot*coin*5.+c*tail*2.+c*vein*(.14+.5*fl))*occ*min(1.,vA.z*4.),0);return;}
 if(vB.z<2.5){float w=max(.30,px*.8);float g=exp(-y*y/(w*w))+.22*exp(-y*y/(1.1+px));float r=vB.y>0.?.62+.38*sin(vA.x*.28-uT*vB.y):1.;o=vec4(c*g*r*vA.z*2.2*mix(.18,1.,occ),0);return;}
 if(vB.z<3.5){float w=max(.42,px*1.1);float core=exp(-y*y/(w*w)),halo=.28*exp(-y*y/(2.2+px*2.));float t=(vA.x-uT*vB.y)/15.;float f=fract(t)*15.;float x=f-7.5,s=max(.8,px*1.5);float bead=exp(-(x*x+y*y)/(s*s));o=vec4((c*(core*1.5+halo)+mix(c,vec3(1.),.6)*bead*3.6)*vA.z*mix(.28,1.,occ),0);return;}
 float g=smoothstep(hw,0.,abs(y));o=vec4(c*g*g*vA.z*.42*occ,0);}`;
export const VS_SPR = HDR + `layout(location=0)in vec4 a;layout(location=1)in vec4 b;uniform mat4 VP;uniform vec2 uRes;uniform vec3 uEye;uniform float uK,uT,uFoc,uSm;out vec2 q;flat out vec4 vB;out float vD,vL;flat out float vK;
void main(){q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;vec3 p=a.xyz;float s=a.w;vK=0.;vL=0.;vB=b;
 if(uSm>.5){float ph=b.x,ty=b.y;float life=fract(uT*(ty>1.5?.55:.055)+ph);vL=life;vK=ph;
  if(ty<1.5){p+=vec3(26.,b.w>.5?64.:34.,-9.)*life*vec3(life,1.,life)+vec3(sin(ph*40.+uT*.4),0.,cos(ph*31.+uT*.3))*life*3.;s*=1.1+(b.w>.5?5.5:7.5)*life;}
  else if(ty<2.5){p+=vec3(sin(ph*50.)*3.5,9.*life,cos(ph*37.)*3.5);s*=4.*(1.-life*.45);}
  else {p+=vec3(sin(ph*50.+uT)*5.+life*9.,26.*life,cos(ph*37.)*5.);s*=.35;}}
 vec4 c=VP*vec4(p,1);float d=length(uEye-p);vD=d*.001;float sz=s;if(uSm<.5){float coc=abs(d-uFoc)/uFoc;sz=max(s,d*.0011)*(1.+3.2*smoothstep(.35,1.4,coc));vL=smoothstep(.35,1.2,coc);vK=(s*s)/(sz*sz);}
 gl_Position=c+vec4(q*sz*vec2(uRes.y/uRes.x,1.)*uK,0,0);}`;
export const FS_LAMP = HDR + `in vec2 q;flat in vec4 vB;in float vD,vL;flat in float vK;out vec4 o;void main(){float r=length(q);if(r>1.)discard;float core=smoothstep(.34,.12,r)*2.6+pow(1.-r,2.6)*.42;float disc=smoothstep(1.,.9,r)*(.55+.35*smoothstep(.6,.95,r));o=vec4(vB.rgb*mix(core,disc*.5*mix(vK,1.,.25),vL),0);}`;
export const FS_SMOKE = HDR + `in vec2 q;flat in vec4 vB;in float vD,vL;flat in float vK;out vec4 o;uniform sampler2D uD;uniform vec2 uRes;uniform float uT;void main(){float r=length(q);if(r>1.)discard;float sd=texture(uD,gl_FragCoord.xy/uRes).a;float occ=smoothstep(-.001,.004,sd-vD);if(occ<=0.)discard;float ty=vB.y;
 if(ty<1.5){float n=fb(q*1.5+vK*30.+vec2(-uT*.12,vL*2.));float a=smoothstep(1.,.15,r+n*.75-.18)*smoothstep(0.,.08,vL)*pow(1.-vL,1.4)*occ;vec3 c=ty>.5?vec3(.12,.14,.18):vB.w>.5?vec3(.21,.155,.14):vec3(.13,.13,.15);a*=ty>.5?.26:vB.w>.5?.95:.62;c+=(vB.w>.5?vec3(1.,.27,.05)*1.3:vec3(.30,.13,.05)*.6)*exp(-vL*(vB.w>.5?3.4:5.))*(1.-.4*q.y);o=vec4(c*a,a);}
 else if(ty<2.5){float n=fb(q*vec2(2.6,1.2)+vec2(vK*30.,-uT*2.2));float rr=length(q*vec2(1.7+q.y*.9,1.));float a=smoothstep(.9,.25,rr+n*1.3-.42)*(1.-vL)*occ;o=vec4(mix(vec3(2.6,.30,.02),vec3(7.5,2.9,.5),a*a)*a*1.1,a*.2);}
 else o=vec4(vec3(5.,1.5,.3)*smoothstep(.8,.0,r)*(1.-vL)*occ,0);}`;
export const FS_COPY = HDR + `in vec2 q;out vec4 o;uniform sampler2D uD,uMask;uniform float uDim;uniform mat4 uIV;uniform vec3 uEye;void main(){vec4 c=texture(uD,q);if(uDim>.001){vec4 pw=uIV*vec4(q*2.-1.,1,1);vec3 P=uEye+normalize(pw.xyz/pw.w-uEye)*c.a*1000.;float m=texture(uMask,P.xz/EXT+.5).r;float l=dot(c.rgb,vec3(.3,.5,.2));c.rgb=mix(c.rgb,mix(mix(vec3(l),c.rgb,.45)*vec3(.20,.24,.34),c.rgb*1.25,m),uDim);}o=c;}`;
export const FS_DOWN = HDR + `in vec2 q;out vec4 o;uniform sampler2D uD;uniform vec2 uPx;uniform float uFirst;vec3 s(vec2 d){vec3 c=min(texture(uD,q+d*uPx).rgb,vec3(14.));if(uFirst>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.35,1.6,l)*.94+.06;}return c;}void main(){o=vec4(s(vec2(0))*.2+(s(vec2(1,1))+s(vec2(-1,1))+s(vec2(1,-1))+s(vec2(-1,-1)))*.2,1.);}`;
export const FS_UP = HDR + `in vec2 q;out vec4 o;uniform sampler2D uD;uniform vec2 uPx;uniform float uK;void main(){vec3 c=vec3(0);for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)c+=texture(uD,q+vec2(i,j)*uPx).rgb*(i==0?2.:1.)*(j==0?2.:1.);o=vec4(c/16.*uK,1.);}`;
export const FS_COMP = HDR + `in vec2 q;out vec4 o;uniform sampler2D uD,uB,uB2,uDp,uL;uniform mat4 uIV;uniform vec3 uEye;uniform vec2 uRes;uniform float uT,uFoc,uTop,uNight,uFar;
float rz(float x){return 95.*sin(x*.0052+.5);}
void main(){float dd=texture(uDp,q).a;vec4 c=texture(uD,q);vec4 pw=uIV*vec4(q*2.-1.,1,1);vec3 ray=normalize(pw.xyz/pw.w-uEye);float d=dd*1000.;if(dd<=0.||d>8900.)d=8900.;vec3 P=uEye+ray*d;
 vec3 bl=texture(uB2,q).rgb,bw=texture(uB,q).rgb;
 /* lens: far city and near foreground fall out of focus */
 float coc=smoothstep(.6,1.9,abs(d-uFoc)/uFoc)*uFar;vec3 col=mix(c.rgb,bl*1.15+c.rgb*.15,coc*.72);
 /* river fog, lit by the streets under it */
 float rd=abs(P.z-rz(P.x-12.));vec3 L=texture(uL,P.xz/EXT+.5).rgb;L*=L;float lay=exp(-max(P.y,0.)/13.);
 float n=fb(P.xz*.010+vec2(uT*.018,-uT*.006)),n2=fb(P.xz*.031-vec2(uT*.03,0.));float fg=exp(-rd*rd/(95.*95.))*smoothstep(.46,.78,n*.75+n2*.35)*lay*.62;fg+=lay*.05*smoothstep(.35,.8,n);
 vec3 fc=vec3(.050,.072,.112)*mix(1.,.6,uNight)+L*1.15+bw*.10;col=mix(col,fc,clamp(fg,0.,.8));
 /* aerial perspective */
 float hz=1.-exp(-pow(max(0.,d-uFoc*.95)/max(900.,uFoc*.75),1.25));vec3 hc=mix(vec3(.050,.066,.108),vec3(.115,.082,.092),smoothstep(-.55,-.12,ray.y))+bw*.12;hc=mix(hc,hc*vec3(.42,.5,.72),uNight);col=mix(col,hc,clamp(hz,0.,.93));{float rr=length((P.xz-vec2(0.,-10.))*vec2(1.,.94)),mi=smoothstep(560.,1180.,rr+90.*(n-.5));vec3 mc=mix(vec3(.040,.055,.092),vec3(.070,.082,.120),smoothstep(-.9,-.3,ray.y))*mix(1.,.5,uNight)+bw*.05;col=mix(col,mc,mi*.985);}
 col+=bw*.045+bl*.035;col+=vec3(1.,.28,.08)*max(0.,dot(bl,vec3(.5,.35,.1)))*.045; /* halation */
 vec2 v=q-.5;col*=1.-dot(v,v)*.85;col*=1.-uTop*smoothstep(.70,.98,q.y);
 col*=1.85;{float l0=dot(col,vec3(.3,.5,.2));col=mix(col,mix(col,col*vec3(.55,.66,.92),smoothstep(.35,.0,l0))*1.03,uNight);}float mx=max(col.r,max(col.g,col.b))+1e-4,tm=(mx*(2.51*mx+.03))/(mx*(2.43*mx+.59)+.14);vec3 hp=col/mx*tm;col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);col=mix(col,hp,.34);col=pow(clamp(col,0.,1.),vec3(1./2.2));col=mix(col,col*col*(3.-2.*col),.62);
 float l=dot(col,vec3(.3,.59,.11));col=mix(vec3(l),col,1.08);col+=vec3(-.012,.002,.018)*(1.-smoothstep(0.,.45,l));col+=vec3(.018,.004,-.02)*smoothstep(.5,1.,l);
 col+=(h1(gl_FragCoord.xy+fract(uT)*61.)-.5)*.026;o=vec4(col,1);}`;
/* light painted on the ground, one stamp per lamp, additive in square-root space */
export const VS_STAMP = HDR + `layout(location=0)in vec4 a;layout(location=1)in vec4 b;out vec2 q;flat out vec3 c;void main(){q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;c=sqrt(b.rgb)*a.w;gl_Position=vec4((a.xy+q*a.z)/EXT*2.,0,1);}`;
export const FS_STAMP = HDR + `in vec2 q;flat in vec3 c;out vec4 o;void main(){float r=length(q);if(r>1.)discard;o=vec4(c*pow(1.-r,1.6),1.);}`;
/* a coin lantern over a till: fills, then swings bright.  a: xyz,size  b: fill, phase, side, fade */
export const VS_COIN = HDR + `layout(location=0)in vec4 a;layout(location=1)in vec4 b;uniform mat4 VP;uniform vec2 uRes;uniform vec3 uEye;uniform float uT,uK,uMin;out vec2 q;flat out vec4 vB;
void main(){q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;vB=b;vec3 p=a.xyz;float full=smoothstep(.985,1.,b.x);p.y+=full*(.9+.9*sin(uT*2.6+b.y*6.));vec4 c=VP*vec4(p,1);float s=max(a.w,uMin*c.w/uK/uRes.y*2.)*(1.+full*.12*sin(uT*5.2+b.y*6.));gl_Position=c+vec4(q*2.2*s*vec2(uRes.y/uRes.x,1.)*uK,-.02*c.w,0);}`;
export const FS_COIN = HDR + `in vec2 q;flat in vec4 vB;out vec4 o;uniform float uT;
void main(){vec2 p=q*2.2;float r=length(p),aa=fwidth(r)*1.2,full=smoothstep(.985,1.,vB.x);vec3 A=vec3(1.,.60,.20);if(vB.z>.5)A=vec3(.42,.72,1.);
 float disc=smoothstep(1.,1.-aa,r);float an=atan(p.x,p.y)/6.2831853;if(an<0.)an+=1.;float ring=smoothstep(.80-aa,.80,r)*disc;float arc=smoothstep(vB.x+.004,vB.x-.004,an);
 float lv=smoothstep(-.02,.02,(vB.x*1.6-.8)-p.y+.035*sin(p.x*7.+uT*3.+vB.y*9.));float face=smoothstep(.72,.72-aa,r);
 vec2 s=normalize(p+1e-4);float sh=.72+.5*max(0.,dot(s,normalize(vec2(-.6,.8))))*smoothstep(.2,.9,r);
 /* struck face: a lit window */
 vec2 w=p*vec2(1.,.92)-vec2(0.,.02);float arch=max(abs(w.x)-.27,max(-w.y-.38,w.y-.12));arch=min(arch,length(w-vec2(0.,.12))-.27);float win=smoothstep(aa,-aa,arch);win*=1.-.8*smoothstep(.035+aa,.035,abs(w.x))-.8*smoothstep(.035+aa,.035,abs(w.y+.05))*step(abs(w.x),.27);
 vec3 dark=vec3(.030,.028,.034),gold=A*sh;vec3 c=mix(dark,gold*mix(.55,1.25,full),lv);c=mix(c,mix(c*.22,vec3(1.35,1.1,.72),mix(.25,1.,full)),win*face*mix(.55,1.,lv));c=mix(c,mix(vec3(.10,.085,.07),A*1.5,arc)*(.8+.2*sh),ring);
 float glow=exp(-max(r-.9,0.)*mix(3.6,1.9,full))*step(.9,r)*smoothstep(2.2,1.3,r);float pulse=.72+.28*sin(uT*5.2+vB.y*6.);vec3 g=A*glow*mix(.10+.18*vB.x,.95*pulse,full);
 o=vec4((c*disc*1.15+g*(1.-disc))*vB.w,disc*vB.w);}`;
/* sparks: a: xyz,size  b: rgb, softness */
export const FS_SPARK = HDR + `in vec2 q;flat in vec4 vB;in float vD,vL;flat in float vK;out vec4 o;void main(){float r=length(q);if(r>1.)discard;float c=smoothstep(.36,.08,r)*2.4+pow(1.-r,2.4)*.55;o=vec4(vB.rgb*mix(c,pow(1.-r,1.4),vB.a),0);}`;
/* ghost: the building as drawn in light */
export const FS_GHOST = HDR + `in vec3 vP;in vec3 vN;in vec2 vU;flat in uvec4 vA;in vec4 vT;out vec4 o;uniform sampler2D uD;uniform vec2 uRes;uniform vec3 uEye;uniform float uT,uG;uniform vec3 uC;
void main(){float d=length(uEye-vP)*.001;float occ=smoothstep(.012,.0,d-texture(uD,gl_FragCoord.xy/uRes).a);vec3 V=normalize(uEye-vP),N=normalize(vN);float e=1.-abs(dot(N,V));int m=int(vA.x);vec2 f=fract(vU),w=fwidth(vU);float g=0.;if(m>=2&&m<=6){vec2 a=smoothstep(vec2(.5)-w*1.6-.04,vec2(.5)-.02,abs(f-.5));g=max(a.x,a.y)*(1.-smoothstep(.3,.8,max(w.x,w.y)));}
 float sc=.75+.25*sin(vP.y*1.4-uT*4.);vec3 c=uC*(.16+.55*e*e+.55*g)*sc;if(m==7||m==21||m==18)c+=uC*.9;if(m==2||m==3||m==4||m==5)c+=uC*.25*step(.45,h1(floor(vU)+float(vA.w)));o=vec4(c*uG*mix(.35,1.,occ),.30*uG*occ);}`;
/* flat white lots for the spotlight that an open decision throws on them */
export const VS_MASK = HDR + `layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec2 uv;layout(location=3)in uvec4 a;layout(location=4)in vec4 t;flat out float k;void main(){k=t.r;gl_Position=vec4(p.xz/EXT*2.,0,1);}`;
export const FS_MASK = HDR + `flat in float k;out vec4 o;void main(){o=vec4(k);}`;
