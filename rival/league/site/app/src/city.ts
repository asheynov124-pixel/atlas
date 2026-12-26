import { Mesh, STRIDE, TOP_TIER, U, F, px, pz, building, hamlet, sea, surroundings, ship, puff, streets, frame, ring, flame, scaffold, cart, coin, label } from './mesh.ts';
import { DISTRICTS, type CityView, type News } from '../../view.ts'; import type { CityCanvas, CityOptions } from './api.ts';
export const INK = { a: [0.655, 0.165, 0.11], b: [0.09, 0.2, 0.52], n: [0.095, 0.2, 0.17], paper: [0.871, 0.91, 0.855] };
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU; layout(location=3) in vec2 aS; layout(location=4) in float aM;
uniform mat4 uVP, uSM; uniform vec4 uAt; uniform vec4 uRot; uniform vec2 uOff; uniform float uHalo;
out vec3 vL, vW, vN; out vec2 vU; flat out vec2 vS; flat out int vM; out vec4 vSh;
void main(){ vec3 p=aP*vec3(uAt.w,uAt.w*uRot.z,uAt.w*(uRot.w>0.?uRot.w:1.)); p.xz=mat2(uRot.x,uRot.y,-uRot.y,uRot.x)*p.xz; vL=aP; vec3 n=aN; n.xz=mat2(uRot.x,uRot.y,-uRot.y,uRot.x)*n.xz; vN=n; vec3 w=p+uAt.xyz+n*uHalo; vW=w; vU=aU; vS=aS; vM=int(aM+.5); vSh=uSM*vec4(w+n*.02,1.); vec4 c=uVP*vec4(w,1.); c.xy+=uOff*c.w; gl_Position=c; }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vL, vW, vN; in vec2 vU; flat in vec2 vS; flat in int vM; in vec4 vSh; out vec4 o;
uniform vec3 uEye, uA, uB, uN, uPaper; uniform float uTime, uGap, uDpr, uFar; uniform vec4 uOwn; /*owner prev mix grow*/ uniform vec4 uMisc; /*seed top-of-building dark-smoke selected*/ uniform sampler2D uTx; uniform sampler2DShadow uSh; uniform float uWhite;
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float ruled(float p,float w,float f){ float d=abs(fract(p)-.5); float c=1.-smoothstep(w*.5-f*.55,w*.5+f*.55,d); return mix(c,w,smoothstep(.5,.95,f))*step(.004,w); }
// lines keep one spacing on the plate however far the camera is: every second line fades in as you come closer
float cut(float c,float f,float w,float gap){ float l=log2(1./(max(f,1e-5)*gap)); float k=floor(l),r=l-k; float q=exp2(k),fw=f*q; float e=smoothstep(.15,1.,r); return max(ruled(c*q,w/(1.+e),fw),ruled(c*q+.5,w*e/(1.+e),fw)); }
void main(){
  if(uWhite>.5){ if(uOwn.w<1.&&vW.y>uMisc.y*(uOwn.w*1.5-.1)) discard; o=vec4(uPaper,1.); return; }
  float back=-(vW.x+vW.z)*.7071; if((vM==13&&back>12.)) discard;
  if(vM==19){ vec4 q=texture(uTx,vU,-.7); if(q.g<.5) discard; int w=int(uOwn.x+.5)-1; o=vec4(mix(uPaper,w==0?uA:w==1?uB:uN,q.r),1.); return; }
  if(vM==20){ int w=int(uOwn.x+.5)-1; float d=fract(vU.x*7.-uTime*1.4); o=vec4(d<.6?(w==0?uA:w==1?uB:uN):uPaper,1.); return; }
  vec3 N=normalize(vN), V=normalize(uEye-vW); if(dot(N,V)<0.) N=-N;
  vec2 fu=fwidth(vU)+1e-6; vec2 S=vec2(abs(vS.x),vS.y);
  float g=uOwn.w; vec3 sun=normalize(vec3(-.42,.72,.62));
  float sh=1.; if(vSh.x>0.&&vSh.x<1.&&vSh.y>0.&&vSh.y<1.){ vec3 q=vSh.xyz; q.z-=.0022; float e=1./1536.; sh=.25*(texture(uSh,q+vec3(e,e,0))+texture(uSh,q+vec3(-e,e,0))+texture(uSh,q+vec3(e,-e,0))+texture(uSh,q+vec3(-e,-e,0))); }
  float ndl=dot(N,sun), lit=max(ndl,0.)*sh; float far=smoothstep(7.,21.,length(vW.xz)); 
  float t=clamp(.74-lit*.86,.0,1.); if(N.y>.9) t=clamp(.05+(1.-sh)*.62,0.,1.);
  int own=int(uOwn.x+.5)-1; int prev=int(uOwn.y+.5)-1; float sweep=(vL.x+.5)*.55+(vL.z+.5)*.2+vL.y*.3; bool after=sweep<uOwn.z*1.7; float edge=abs(sweep-uOwn.z*1.7); int ow=after?own:prev; bool wiping=uOwn.z<1.&&edge<.05;
  vec3 ink=ow==0?uA:ow==1?uB:uN; vec3 paper=ow<0?uPaper:mix(uPaper,ow==0?vec3(1.,.93,.86):vec3(.88,.94,1.),.55);
  float gap=uGap; float L=0., solid=0., cov=0.; vec2 c1=vec2(vU.y,vU.x+vU.y); float f1=fwidth(c1.x), f2=fwidth(c1.y); float con=1.; float bold=1.;
  if(vM==0||vM==17||vM==3){ // walls with windows cut solid
    float fh=vM==3?S.y:(vM==17?.12:.115); if(S.y>50.) fh=.12; float nf=S.y>50.?0.:max(1.,floor(S.y/fh+.4)); float cw=vM==3?.125:(vM==17?.1:.085); float nc=max(1.,floor(S.x/cw+.3)); 
    if(nf>0.){ vec2 c=vec2(vU.x/S.x*nc,vU.y/S.y*nf); vec2 id=floor(c); vec2 q=fract(c)-.5; vec2 fc=vec2(fu.x/S.x*nc,fu.y/S.y*nf); float w;
      if(vM==3){ float ar=S.y/(S.x/nc); vec2 a=vec2(q.x,(q.y-.12)*ar); float d=a.y>0.?length(a)-.34:abs(a.x)-.34; float fd=max(fc.x,fc.y*ar)*.8; w=(1.-smoothstep(-fd,fd,d))*step(-.5,q.y); w*=.92; }
      else { vec2 d=abs(q-vec2(0.,.03))-vec2(.2,.27); w=(1.-smoothstep(-fc.x*.7,fc.x*.7,d.x))*(1.-smoothstep(-fc.y*.7,fc.y*.7,d.y)); if(vM==17) w*=.45+.55*step(.3,h2(id+uMisc.x)); }
      solid=mix(w,.32,smoothstep(.45,.9,max(fc.x,fc.y))); }
    t=ow>=0?(ndl>.2?t*.42:t*.92):t*.8;
  } else if(vM==1){ // the roof says who owns it even without colour: dark slate or open lattice
    float v=.62-lit*.55; if(ow==0) t=clamp(.66+v*.5,.0,1.); else if(ow==1){ t=.0; if(lit<.2) t=.22; float s=max(.075,8.5*max(fu.x,fu.y)); vec2 a=vec2(vU.x+vU.y,vU.x-vU.y)/s; vec2 fa=fwidth(a); L=max(ruled(a.x,.17,fa.x),ruled(a.y,.17,fa.y)); } else t=clamp(.2+v*.75,0.,1.);
  } else if(vM==4){ float a=vU.x/.06; L=ruled(a,.5,fwidth(a)); t=.0;
  } else if(vM==9){ t=clamp(t*.9+.16,0.,1.);
  } else if(vM==10||vM==18){ solid=1.;
  } else if(vM==11){ vec2 q=vU/S-.5; float r=length(q),fr=fwidth(r); solid=smoothstep(.41-fr,.41,r)*(1.-smoothstep(.47,.47+fr,r)); vec2 a=abs(q); solid=max(solid,(1.-smoothstep(.02,.02+fr,a.x))*step(0.,q.y)*step(r,.34)); solid=max(solid,(1.-smoothstep(.02,.02+fr,a.y))*step(0.,q.x)*step(r,.24)); t=.0; if(r>.47) t=.3;
  } else if(vM==15){ vec2 a=vU/.05; vec2 fa=fwidth(a); L=max(ruled(a.x,.16,fa.x),ruled(a.y*.6,.12,fa.y)); t=.06+(1.-lit)*.28;
  } else if(vM==8){ t=clamp(.72-ndl*.6+(ns(vW.xz*22.+vW.y*30.)-.5)*.7,.08,.95); c1=vec2(vU.x*1.0+sin(vU.y*40.)*.02,vU.x+vU.y); 
  } else if(vM==16){ float a=vU.x/S.x; float k=floor(atan(vN.x,vN.z)/6.2832*10.+uTime*.05); solid=0.; t=.0; solid=mod(k,2.)<1.?1.:0.; L=ndl<.25?ruled(vU.y/.03,.3,fwidth(vU.y/.03)):0.; 
  } else if(vM==5){ float e=1.-abs(dot(N,V)); float p=e*4.2-uTime*.25+uMisc.x; t=uMisc.z>.5?.6+e*.4:.1+max(0.,.5-ndl)*.45; L=ruled(p,.17,fwidth(p)); con=0.; 
  } else if(vM==6){ vec2 q=vU/S-.5; if(ow==0){ float r=length(q)*15.; L=ruled(r,.24,fwidth(r)); } else if(ow==1){ vec2 a=vec2(q.x+q.y,q.x-q.y)*9.; vec2 fa=fwidth(a); L=max(ruled(a.x,.2,fa.x),ruled(a.y,.2,fa.y)); }
    t=(1.-sh)*.7; vec2 d=.5-abs(q); float b=min(d.x,d.y); solid=1.-smoothstep(.028,.028+fwidth(b),b); 
  } else if(vM==7||vM==13){ float W=vM==7?1.:0.; vec2 p=vW.xz; float a=(p.x+p.y)*.7071, b=(p.x-p.y)*.7071; float wob=sin(b*7.+uTime*.8+sin(a*3.)*2.)*.018+sin(b*2.1-uTime*.5+a)*.03; float cc=a+wob; float n=ns(vec2(b*.55+uTime*.06,a*2.4)); 
      t=.12+.5*n; if(vM==13){ float dq=max(max(p.x,p.y)-4.5,0.); t=.16+.42*n+.35*exp(-dq*2.2); float br=ns(vec2(b*1.3-uTime*.1,floor(a*9.)*7.3)); t*=smoothstep(.18,.55,br+exp(-dq)*.5); } else t+=.16;
      c1=vec2(cc,b); f1=fwidth(cc); t=min(t,.5)*mix(1.,.6,far); con=W;
  } else if(vM==12){ t=(1.-sh)*.55; con=.5;
  } else if(vM==14){ t=clamp(.62-ndl*.62+(ns(vW.xz*1.3+vW.y)-.5)*.35,.05,.6); c1=vec2(vU.y+ns(vW.xz*.9)*.5,vU.x); f1=fwidth(c1.x); con=0.; }
  else if(vM==21){ float a=vU.x*16.+sin(vU.y*9.-uTime*5.)*.7; t=0.; L=ruled(a,.09*smoothstep(.5,.0,vU.y),fwidth(a)); solid=max(solid,smoothstep(.62,.72,1.-abs(dot(N,V)))); }
  else if(vM==22){ float r=length(vU-.5)*2.,fr=fwidth(r); solid=smoothstep(.8-fr,.8,r); solid=max(solid,smoothstep(.46,.46-fr,r)); t=0.; }
  else if(vM==23){ vec2 a=vU/.03; vec2 fa=fwidth(a); L=ruled(a.y,.2,fa.y); t=(1.-sh)*.5; }
  else t*=.8;
  float hz=mix(1.,.5,far);
  if(uMisc.w>.5&&vM==6){ vec2 d=.5-abs(vU/S-.5); solid=max(solid,step(min(d.x,d.y),.075)); }
  // three passes of the burin
  float key=floor(c1.x*40.)+uMisc.x; 
  float wv=ow==1&&vM!=14?sin(c1.y*46.)*.0035:0.; 
  float a1=cut(c1.x+wv,f1,clamp(t*1.12*step(.055,t),0.,.66)*hz,gap); float a2=cut(c1.y*.7071+.13,f2*.7071,clamp((t-.44)*1.35,0.,.55)*hz,gap); float c3=vU.x-vU.y; float a3=cut(c3*.7071,fwidth(c3)*.7071,clamp((t-.76)*1.5,0.,.5),gap);
  cov=1.-(1.-a1)*(1.-a2)*(1.-a3)*(1.-L);
  float ex=vS.x<0.?99.:min(vU.x,S.x-vU.x)/fu.x, ey=min(vU.y,abs(S.y-vU.y))/fu.y; float px=min(ex,ey)/uDpr; float cw=mix(.72,.3,far); float ol=con*(1.-smoothstep(cw,cw+.75,px)); float ol0=ol;
  if((vS.x<0.||vM==8||vM==5||vM==14)&&vM!=10){ float e=abs(dot(N,V)); float fe=fwidth(e); ol=max(ol,1.-smoothstep(fe*uDpr*.6,fe*uDpr*1.5,e)); }
  cov=max(cov,max(solid,ol));
  if(g<1.&&vM!=5&&vM!=16){ // the burin has only got this far: outlines first, then line by line upwards
    float top=uMisc.y; float y=vW.y/top; float k=h1(floor((vU.x+vU.y*.2)*26.)+uMisc.x); float fr=g*1.5-.12*k; if(y>fr+.34) discard; float done=1.-smoothstep(fr-.03,fr,y); float o1=1.-smoothstep(fr+.1,fr+.33,y); cov=mix(ol0*o1*.9,cov,done); paper=mix(uPaper,paper,done); }
  if(wiping) cov=min(cov,.15);
  float fade=1.; float r=length(vW.xz); float front=smoothstep(-3.,4.,vW.x+vW.z); fade=1.-smoothstep(mix(18.,8.5,front),mix(31.,uFar,front),r); if(vM==14) fade=1.-.35*smoothstep(12.,26.,r);
  if(vM==13) fade*=1.-smoothstep(8.,12.,back); cov*=fade; float grain=.94+.06*h2(floor(gl_FragCoord.xy/uDpr)); 
  vec3 col=mix(mix(uPaper,paper,fade),ink,clamp(cov,0.,1.)*grain*mix(.97,.62,far)); o=vec4(col,1.);
}`;
const SKYV = `#version 300 es
layout(location=0) in vec3 aP; void main(){ gl_Position=vec4(aP.xy*2.,.9999,1.); }`;
const SKYF = `#version 300 es
precision highp float; out vec4 o; uniform vec2 uRes; uniform vec4 uSun; uniform float uTime,uDpr,uHor; uniform vec3 uN;
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
void main(){ vec2 p=gl_FragCoord.xy/uDpr; vec2 q=p/420.; float n=ns(q*vec2(1.5,5.)+vec2(uTime*.012,0.))*.6+ns(q*vec2(4.,13.)+vec2(uTime*.02,3.))*.4; float up=smoothstep(uHor,uRes.y/uDpr,p.y);
 float cl=smoothstep(.45,.7,n); float t=(.1+.34*up)*(1.-cl*.95); float d=length(p-uSun.xy)/max(uSun.z,1.); t*=smoothstep(1.02,1.75,d); 
 float y=p.y/3.6+sin(p.x*.021+n*6.)*.45*cl; float w=t; float e=abs(fract(y)-.5); float f=fwidth(y); float c=1.-smoothstep(w*.5-f*.5,w*.5+f*.5,e); c*=step(.03,w); 
 float hue=.5+.5*sin(p.x*.006+p.y*.004); vec3 col=mix(uN,mix(vec3(.62,.36,.22),vec3(.16,.36,.5),hue),.55); c*=.62*uSun.w; o=vec4(col*c,c); }`;
export interface Cam { az: number; el: number; ppu: number; x: number; y: number; z: number; cx: number; cy: number }
type Range = [number, number]; interface Shape { at: Range; top: number; vents: number[][]; kind: string } const N = 120;
/** The whole match as the page needs it to draw any moment of it: one frame a day, and what changed in between, in order. */
export class Track {
  n = 0; lots = Array.from({ length: N }, () => ({ d: [] as number[], o: [] as number[], k: [] as number[] })); lev: Float32Array[] = []; trb: Float32Array[] = []; bids: CityView['bids'][] = []; runs: CityView['runners'][] = []; lead: number[][] = []; lock: boolean[][] = []; fires: { d: number; p: number }[] = []; takes: { d: number; p: number; side: number }[] = []; renos: { d: number; p: number }[] = []; edges: number[][] = []; when: number[][] = [];
  push(v: CityView, news: News[] = []): number[] { // returns the moment of each piece of news; the order inside a day is the real order
    const i = this.n++, at = news.map((_, k) => i - 1 + (k + 1) / (news.length + 1)); if (!i) this.edges = v.streets; const w = new Map<number, number>(); news.forEach((e, k) => { if (e.plot < 0) return; if (e.kind === 'built' || e.kind === 'takeover' || e.kind === 'renovated') w.set(e.plot, at[k]); if (e.kind === 'fire') this.fires.push({ d: at[k], p: e.plot }); if (e.kind === 'takeover') this.takes.push({ d: at[k], p: e.plot, side: e.side }); if (e.kind === 'renovated') this.renos.push({ d: at[k], p: e.plot }); });
    for (const q of v.plots) { const L = this.lots[q.p], e = L.d.length - 1; if ((e < 0 ? -1 : L.o[e]) !== q.owner || (e >= 0 && L.k[e] !== q.type)) { L.d.push(i ? w.get(q.p) ?? i - 0.5 : -9); L.o.push(q.owner); L.k.push(q.type); } }
    this.lev.push(Float32Array.from(v.plots, (q) => q.level)); this.trb.push(Float32Array.from(v.plots, (q) => q.trouble)); this.bids.push(v.bids); this.runs.push(v.runners); this.lead.push(v.districtLeader); this.lock.push(v.plots.map((q) => q.locked)); this.when.push(at); return at;
  }
  /** Live use: what has been watched so far slides into the past, so a new day does not play it twice. */
  age(by: number) { for (const L of this.lots) for (let i = 0; i < L.d.length; i++) L.d[i] -= by; for (const l of [this.fires, this.takes, this.renos]) for (const e of l) e.d -= by; }
  frame(t: number) { return Math.max(0, Math.min(this.n - 1, Math.floor(t + 1e-6))); }
}
/** Real matches end with the best buildings near level 100, so the drawn stages run faster than the levels: stage 20 at level 100, and the drawing still stretches beyond that. */
export const stage = (level: number) => (level / 10) * 2;
interface Walker { side: number; day: number; i: number; a: number; b: number; f: number; pop: number; at: number }
export class City {
  gl: WebGL2RenderingContext; w = 0; h = 0; dpr = 1; P: any; S: any; K: any; vao: any; b = new Map<number, Shape>(); ham: Shape[][] = []; R: Record<string, Range> = {}; names: Range[] = []; tx: any; aspect = 4.8; buf: any; used = 0;
  smTex: any; smFb: any; SM = new Float32Array(16); VP = new Float32Array(16); eye = [0, 0, 0]; track: Track | null = null; shadowKey = ''; sun = [0, 0, 0, 1]; horizon = 0; sel = -1; marks: number[] = []; far = 14; reduced = false; labels = true; showRunners = true; walkers: Walker[] = []; lastClock = -1; street = new Map<any, Range>(); private store: Float32Array = new Float32Array(0);
  cv: HTMLCanvasElement; constructor(cv: HTMLCanvasElement) { this.cv = cv;
    const gl = cv.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' }); if (!gl) throw new Error('This page needs WebGL 2 to print the city.'); this.gl = gl; this.init();
    cv.addEventListener('webglcontextlost', (e) => e.preventDefault()); cv.addEventListener('webglcontextrestored', () => { this.b.clear(); this.street.clear(); this.ham = []; this.names = []; this.init(); this.shadowKey = ''; });
  }
  prog(v: string, f: string) { const gl = this.gl, p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as [number, string][]) { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)!); gl.attachShader(p, o); } gl.linkProgram(p); const u: any = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i)!; u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u }; }
  /** One growing buffer; a building is cut the first time somebody builds it. */
  private add(m: Mesh | number[]): Range {
    const gl = this.gl, d = m instanceof Mesh ? m.d : m, n = d.length / STRIDE; const need = (this.used + n) * STRIDE; if (need > this.store.length) { const s = new Float32Array(Math.max(need * 1.6, 1.2e6) | 0); s.set(this.store.subarray(0, this.used * STRIDE)); this.store = s; this.store.set(d, this.used * STRIDE); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, s, gl.DYNAMIC_DRAW); } else { this.store.set(d, this.used * STRIDE); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferSubData(gl.ARRAY_BUFFER, this.used * STRIDE * 4, this.store, this.used * STRIDE, d.length); } const r: Range = [this.used, n]; this.used += n; return r;
  }
  shape(type: number, tier: number, v: number): Shape { const t = Math.min(tier, TOP_TIER), k = type * 100 + t * 2 + v; let s = this.b.get(k); if (!s) { const b = building(type, t, v); s = { at: this.add(b.mesh), top: b.top, vents: b.vents, kind: b.kind }; this.b.set(k, s); } return s; }
  init() {
    const gl = this.gl; this.P = this.prog(VS, FS); this.K = this.prog(SKYV, SKYF); this.S = this.prog(VS, `#version 300 es
precision highp float; in vec3 vW; flat in int vM; uniform vec4 uOwn; uniform vec4 uMisc; void main(){ if(vM==5||vM==13||vM==14||vW.y>uMisc.y*(uOwn.w*1.5)+.02) discard; }`);
    this.vao = gl.createVertexArray(); this.buf = gl.createBuffer(); this.used = 0; this.store = new Float32Array(0); const add = (m: Mesh) => this.add(m);
    for (let v = 0; v < 4; v++) { this.ham[v] = []; for (let n = 0; n <= 5; n++) this.ham[v][n] = { at: add(hamlet(v, n)), top: 1, vents: [], kind: '' }; }
    this.R.sea = add(sea()); this.R.town = add(surroundings()); this.R.ship = add(ship()); this.R.puff = add(puff()); this.R.frame = add(frame()); this.R.ring = add(ring()); this.R.flame = add(flame()); this.R.scaffold = add(scaffold()); this.R.cart = add(cart()); this.R.coin = add(coin()); this.R.tri = this.add([-2, -2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, -2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); ([[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 2, 8], [4, 1, 10]] as const).forEach(([i, n, q]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, q * 4); }); this.lettering();
    this.smTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.smTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1536, 1536); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.smFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.smTex, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const s = norm([-0.42, 0.72, 0.62]); const view = look([s[0] * 20, s[1] * 20, s[2] * 20], [0, 0, 0]); const R = 7.4; const pr = new Float32Array([1 / R, 0, 0, 0, 0, 1 / R, 0, 0, 0, 0, -2 / 28, 0, 0, 0, -34 / 28 * 1, 1]); pr[14] = -(34 + 6) / 28; this.SMclip = mul(pr, view); const bias = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]); this.SM = mul(bias, this.SMclip);
  }
  SMclip = new Float32Array(16);
  /** The eight district names, cut in the display face with a paper edge, two rows of ink for the two channels. */
  lettering() {
    const gl = this.gl, W = 440, H = 92, c = document.createElement('canvas'); c.width = W; c.height = H * 8; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, W, H * 8); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; (g as any).letterSpacing = '5px'; g.globalCompositeOperation = 'lighter';
    DISTRICTS.forEach((n, i) => { const y = H * i + 66; let z = 66; do { g.font = `900 ${z}px Imbue, Didot, serif`; z -= 2; } while (g.measureText(n.toUpperCase()).width > W - 40); g.save(); g.beginPath(); g.rect(0, H * i, W, H); g.clip(); g.fillStyle = g.strokeStyle = '#0f0'; g.lineWidth = 22; g.strokeText(n.toUpperCase(), W / 2, y); g.fillText(n.toUpperCase(), W / 2, y); g.fillStyle = '#f00'; g.fillText(n.toUpperCase(), W / 2, y); g.restore(); });
    this.tx ??= gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.activeTexture(gl.TEXTURE0); this.aspect = W / H;
    if (!this.names.length) for (let i = 0; i < 8; i++) { const m = label(W / H); for (let k = 0; k < m.d.length; k += STRIDE) m.d[k + 7] = (m.d[k + 7] + i) / 8; this.names.push(this.add(m)); }
  }
  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.dpr = dpr; const W = Math.round(w * dpr), H = Math.round(h * dpr); if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; } }
  /** The closest view that keeps the whole city, names and rooftops inside a box. */
  fit(c: Cam, x: number, y: number, w: number, h: number, roof = 1.1) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const s = Math.sin(c.az), k = Math.cos(c.az), S = Math.sin(c.el), C = Math.cos(c.el); const pt = (X: number, Y: number, Z: number) => { const a = X * k - Z * s, b = Y * C - (X * s + Z * k) * S; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }; for (const X of [-4.1, 4.1]) { pt(X, 0, 4.45); pt(X, 0, -4.4); pt(X, roof, -3.5); } c.ppu = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.95; c.x = c.y = c.z = 0; c.cx = x + w / 2 - ((x0 + x1) / 2) * c.ppu; c.cy = y + h / 2 + ((y0 + y1) / 2) * c.ppu; }
  camera(c: Cam) { const fov = 0.3, H = this.h / c.ppu, d = H / 2 / Math.tan(fov / 2); const e = this.eye; e[0] = c.x + Math.sin(c.az) * Math.cos(c.el) * d; e[1] = c.y + Math.sin(c.el) * d; e[2] = c.z + Math.cos(c.az) * Math.cos(c.el) * d; const n = Math.max(0.5, d - 24), f = d + 60, q = 1 / Math.tan(fov / 2), a = this.w / this.h; this.VP = mul(new Float32Array([q / a, 0, 0, 0, 0, q, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]), look(e, [c.x, c.y, c.z])); this.off[0] = (c.cx / this.w) * 2 - 1; this.off[1] = 1 - (c.cy / this.h) * 2; }
  off = [0, 0]; halo = 0.02; cam: Cam | null = null;
  project(x: number, y: number, z: number): [number, number] { const m = this.VP; const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], W = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((X / W + this.off[0]) * 0.5 + 0.5) * this.w, (0.5 - (Y / W + this.off[1]) * 0.5) * this.h]; }
  /** The front-most thing under a point: a building if one is standing there, otherwise the ground. */
  pick(x: number, y: number, t = this.track ? this.track.n - 1 : 0): number { let best = -1, bz = -1e9; const s = (this.cam?.ppu ?? 50) * U, a = this.cam ? this.cam.az : 0.6; for (let p = 0; p < N; p++) { const [gx, gy] = this.project(px(p), 0, pz(p)); const [, ty] = this.project(px(p), this.height(p, t), pz(p)); if (Math.abs(x - gx) < s * 0.46 && y < gy + s * 0.3 && y > Math.min(ty, gy - s * 0.3)) { const z = px(p) * Math.sin(a) + pz(p) * Math.cos(a); if (z > bz) { bz = z; best = p; } } } if (best >= 0) return best; let bd = s * 1.1; for (let p = 0; p < N; p++) { const [gx, gy] = this.project(px(p), 0, pz(p)); const d = Math.hypot(gx - x, (gy - y) * 1.3); if (d < bd) { bd = d; best = p; } } return best; }
  /** Roof height of a plot in world units at a moment. */
  height(p: number, t: number): number { const T = this.track; if (!T) return 0; const L = T.lots[p]; let i = L.d.length - 1; while (i > 0 && L.d[i] > t) i--; if (i < 0 || L.d[i] > t || L.o[i] < 0) return 0.12; return this.shape(L.k[i], Math.floor(stage(this.level(p, t, L.d[i]))), ((p * 7 + Math.floor(p / 12) * 5) & 1)).top * U * F; }
  private level(p: number, t: number, since: number) { const T = this.track!, d = T.frame(t), e = Math.min(T.n - 1, d + 1); const b = T.lev[e][p]; return since > d ? b : T.lev[d][p] + (b - T.lev[d][p]) * Math.max(0, Math.min(1, t - d)); }
  u: any; private put(r: Range, x: number, y: number, z: number, s: number, rot: number, own: number, prev: number, mix: number, grow: number, seed: number, top: number, sm = 0, sel = 0, sy = 1) { const gl = this.gl, u = this.u; gl.uniform4f(u.uAt, x, y, z, s); gl.uniform4f(u.uRot, Math.cos(rot), Math.sin(rot), sy, 0); gl.uniform4f(u.uOwn, own + 1, prev + 1, mix, grow); gl.uniform4f(u.uMisc, seed, top, sm, sel); gl.drawArrays(gl.TRIANGLES, r[0], r[1]); }
  private plots(t: number, shadow: boolean, smoke: (x: number, y: number, z: number, own: number, kind: string, k: number) => void) {
    const gl = this.gl, T = this.track!, S = U * F, d = T.frame(t); for (let p = 0; p < N; p++) { const L = T.lots[p], x = px(p), z = pz(p); let i = L.d.length - 1; while (i >= 0 && L.d[i] > t) i--; const o = i < 0 ? -1 : L.o[i], v = (p * 7 + Math.floor(p / 12) * 5) % 4;
      if (o < 0) { this.put(this.ham[v][this.folk[p]].at, x, 0, z, S, 0, -1, -1, 1, 1, p, 1); continue; }
      const po = i > 0 ? L.o[i - 1] : -1, same = i > 0 && L.k[i - 1] === L.k[i], q = Math.max(0, Math.min(1, (t - L.d[i]) / 1.7)), took = same && po >= 0 && po !== o; const lv = stage(this.level(p, t, L.d[i])), tier = Math.floor(lv + 1e-4), a = this.shape(L.k[i], tier, v & 1), b = this.shape(L.k[i], tier + 1, v & 1); const sy = (1 + (b.top / a.top - 1) * Math.min(1, lv - tier)) * (1 + 0.04 * Math.max(0, tier - TOP_TIER)) * (1 + 0.012 * lv); const grow = took || L.d[i] < 0 ? 1 : 0.12 + 0.88 * q, rot = v & 2 ? -1.5708 : 0, top = a.top * sy * S * 1.02 + 0.04, mix = took ? q : 1;
      if (!shadow) { gl.uniform1f(this.u.uHalo, this.halo); gl.uniform1f(this.u.uWhite, 1); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); this.put(a.at, x, 0, z, S, rot, o, o, 1, grow, p, top, 0, 0, sy); gl.disable(gl.CULL_FACE); gl.uniform1f(this.u.uHalo, 0); gl.uniform1f(this.u.uWhite, 0);
        const c = Math.cos(rot), s = Math.sin(rot); a.vents.forEach((e, k) => { if (grow > 0.95) smoke(x + (c * e[0] - s * e[2]) * S, e[1] * sy * S, z + (s * e[0] + c * e[2]) * S, o, a.kind, k + p); }); }
      this.put(a.at, x, 0, z, S, rot, o, took ? po : o, mix, grow, p, top, 0, this.sel === p ? 1 : 0, sy); }
    void d;
  }
  folk = new Uint8Array(N); private known: any = null; private hop = new Map<number, Int16Array>();
  private learn() { const T = this.track!; if (this.known === T.edges) return; this.known = T.edges; this.hop.clear(); const deg = new Uint8Array(N); for (const [a, b] of T.edges) { deg[a]++; deg[b]++; } for (let p = 0; p < N; p++) this.folk[p] = Math.max(1, Math.min(5, deg[p] + (p % 3 === 0 ? 1 : 0))); this.walkers = []; if (!this.street.has(T.edges)) this.street.set(T.edges, this.add(streets(T.edges))); }
  private toward(a: number, b: number): number { let h = this.hop.get(b); if (!h) { h = new Int16Array(N).fill(-1); h[b] = b; const A: number[][] = Array.from({ length: N }, () => []); for (const [x, y] of this.track!.edges) { A[x].push(y); A[y].push(x); } let q = [b]; while (q.length) { const n: number[] = []; for (const x of q) for (const y of A[x]) if (h[y] < 0) { h[y] = x; n.push(y); } q = n; } this.hop.set(b, h); } return h[a] < 0 ? b : h[a]; }
  private walk(t: number, dt: number) { // the real rounds along the real streets, slowed down enough to follow
    const T = this.track!, d = T.frame(t), R = T.runs[d]; if (this.walkers.length !== R.length || this.walkers.some((w, i) => w.side !== R[i].side)) this.walkers = R.map((r, i) => this.walkers.find((w) => w.side === r.side && w.at === i) ?? { side: r.side, day: d, i: 0, a: r.stops[0], b: r.stops[0], f: 1, pop: 9, at: i });
    this.walkers.forEach((w, i) => { const s = R[i].stops; if (!s.length) return; w.at = i; if (w.day !== d) { w.day = d; let k = s.indexOf(w.b); if (k < 0) { k = 0; let bd = 1e9; s.forEach((q, j) => { const e = Math.hypot(px(q) - px(w.b), pz(q) - pz(w.b)); if (e < bd) { bd = e; k = j; } }); } w.i = k; } w.pop += dt; w.f += dt * 2.6; if (w.f >= 1) { w.a = w.b; if (w.a === s[w.i % s.length]) { w.pop = 0; w.i = (w.i + 1) % s.length; } w.b = this.toward(w.a, s[w.i % s.length]); w.f = 0; } });
  }
  draw(c: Cam, t: number, time: number) {
    const gl = this.gl, T = this.track; if (!T || !T.n || gl.isContextLost()) return; this.learn(); this.cam = c; gl.bindVertexArray(this.vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); const S = U * F, tm = this.reduced ? 7 : time, dt = this.lastClock < 0 ? 0 : Math.max(0, Math.min(0.1, time - this.lastClock)); this.lastClock = time;
    const key = T.n + '|' + Math.round(t * 6) + '|' + (T === this.lastTrack); if (key !== this.shadowKey) { this.lastTrack = T; this.shadowKey = T.n + '|' + Math.round(t * 6) + '|true'; this.u = this.S.u; gl.useProgram(this.S.p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smFb); gl.viewport(0, 0, 1536, 1536); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(this.u.uVP, false, this.SMclip); gl.uniform2f(this.u.uOff, 0, 0); gl.uniform1f(this.u.uHalo, 0); this.plots(t, true, () => {}); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    this.begin(c, time); const d = T.frame(t); const puffs: (() => void)[] = []; this.plots(t, false, (x, y, z, own, kind, k) => puffs.push(() => { const n = kind === 'smoke' ? 4 : 2, big = kind === 'smoke' ? 1 : 0.5; for (let j = 0; j < n; j++) { const f = (tm * 0.22 + j / n + k * 0.37) % 1; this.put(this.R.puff, x + f * 0.26 * big, y + 0.02 + f * 0.34 * big, z - f * 0.1 * big, (0.024 + f * 0.075) * big + 0.004, 0, own, own, 1, 1, j + k, 1); } }));
    this.put(this.R.town, 0, 0, 0, 1, 0, -1, -1, 1, 1, 3, 1); this.put(this.street.get(T.edges)!, 0, 0, 0, 1, 0, -1, -1, 1, 1, 5, 1); for (const f of puffs) f();
    for (let p = 0; p < N; p++) { // trouble gathers as a dark cloud, then it burns
      const e = Math.min(T.n - 1, d + 1), q = T.trb[d][p] + (T.trb[e][p] - T.trb[d][p]) * (t - d), x = px(p), z = pz(p); if (q >= 9.5) { const y = this.height(p, t) + 0.1, k = Math.min(1, (q - 7) / 14), n = q >= 19 ? 5 : 3, dr = Math.sin(tm * 0.4 + p) * 0.03; for (let j = 0; j < n; j++) { const s = j - (n - 1) / 2; this.put(this.R.puff, x + s * 0.085 * Math.cos(c.az) + dr, y + (j % 2 ? 0.05 : 0.02), z - s * 0.085 * Math.sin(c.az), (0.085 + 0.045 * k) * (j % 2 ? 1.05 : 0.8), 0, -1, -1, 1, 1, j * 0.3, 1, 1, 0, 0.62); } } }
    for (const f of T.fires) { const a = t - f.d; if (a < 0 || a > 2.2) continue; const k = Math.min(1, a * 5) * Math.min(1, (2.2 - a) * 1.6), x = px(f.p), z = pz(f.p), h = this.height(f.p, t); for (let j = 0; j < 8; j++) { const an = j * 2.4, r = j ? 0.2 : 0, w = 0.75 + 0.25 * Math.sin(tm * 9 + j * 2); this.put(this.R.flame, x + Math.cos(an) * r, j ? h * (0.35 + ((j * 0.37) % 0.6)) : h * 0.85, z + Math.sin(an) * r, (j ? 0.62 : 0.95) * k, an, -1, -1, 1, 1, j, 9, 0, 0, w * 1.25); } for (let j = 0; j < 9; j++) { const g = (tm * 0.35 + j / 9) % 1; this.put(this.R.puff, x + g * 0.5 + Math.sin(j * 3) * 0.06, h + 0.1 + g * 1.3, z - g * 0.15, (0.07 + g * 0.2) * k, 0, -1, -1, 1, 1, j, 1, 1); } }
    for (const f of T.takes) { const a = t - f.d; if (a < -0.05 || a > 2) continue; const k = Math.max(0, a) / 2; this.put(this.R.ring, px(f.p), 0.05 * (1 - k), pz(f.p), 0.3 + 1.5 * (1 - (1 - k) ** 2), 0, f.side, f.side, 1, 1, 0, 9); }
    for (const f of T.renos) { const a = t - f.d; if (a < -0.3 || a > 1.5) continue; const h = this.height(f.p, t) / S; this.put(this.R.scaffold, px(f.p), 0, pz(f.p), S, 0, -1, -1, 1, 1, 0, 99, 0, 0, Math.max(0.3, h * 0.8) * Math.min(1, (1.5 - a) * 2)); }
    T.bids[d].forEach((b, side) => { if (b) { this.put(this.R.frame, px(b.plot), 0, pz(b.plot), U * 1.02, 0, side, side, 1, 1, 0, 9); } }); for (const p of this.marks) this.put(this.R.frame, px(p), 0, pz(p), U, 0, -1, -1, 1, 1, 0, 9); if (this.sel >= 0) this.put(this.R.frame, px(this.sel), 0.004, pz(this.sel), U, 0, -1, -1, 1, 1, 0, 9);
    if (this.showRunners && T.runs[d].length) { this.walk(t, this.reduced ? 0 : dt); const lane = (p: number): number[] => [px(p) + U * 0.5, pz(p) + (Math.floor(p / 12) === 4 ? U * 0.55 : U * 0.5)]; for (const w of this.walkers) { let [x0, z0] = lane(w.a), [x1, z1] = lane(w.b), y = 0; const ra = Math.floor(w.a / 12), rb = Math.floor(w.b / 12); if ((ra === 4 && rb === 5) || (ra === 5 && rb === 4)) { x0 = x1 = px(w.a); y = 0.1 * Math.sin(w.f * Math.PI); if (ra === 5) z0 = pz(w.a) + U * 0.5; } const x = x0 + (x1 - x0) * w.f, z = z0 + (z1 - z0) * w.f; const rot = Math.abs(x1 - x0) > Math.abs(z1 - z0) ? (x1 > x0 ? 0 : 3.14159) : z1 > z0 ? 1.5708 : -1.5708; this.put(this.R.cart, x, y, z, 0.85, rot, w.side, w.side, 1, 1, 0, 9); this.put(this.R.coin, x, y + 0.27, z, 0.07, c.az, w.side, w.side, 1, 1, 0, 9);
          if (w.pop < 0.9) { const h = this.height(w.a, t); this.put(this.R.coin, px(w.a), h + 0.12 + w.pop * 0.3, pz(w.a), 0.12 * Math.min(1, w.pop * 6) * Math.min(1, (0.9 - w.pop) * 4), c.az, w.side, w.side, 1, 1, 0, 9); } } }
    const sx = ((tm * 0.22) % 17) - 7; this.put(this.R.ship, sx, 0, 5.6, 0.95, 0, -1, -1, 1, 1, 1, 1); for (let k = 0; k < 4; k++) { const f = (tm * 0.16 + k / 4) % 1; this.put(this.R.puff, sx + (k & 1 ? 0.13 : -0.11) - f * 0.7, 0.44 + f * 0.5, 5.6, 0.04 + f * 0.13, 0, -1, -1, 1, 1, k, 1); } this.put(this.R.ship, 6.8, 0, 4 - ((tm * 0.13) % 11), 0.7, 1.5708, -1, -1, 1, 1, 2, 1); this.put(this.R.ship, ((tm * 0.09 + 5) % 14) - 9, -0.02, 0, 0.42, 0, -1, -1, 1, 1, 4, 1);
    this.put(this.R.sea, 0, 0, 0, 1, 0, -1, -1, 1, 1, 0, 1); this.sky(time);
    if (this.labels) { gl.disable(gl.DEPTH_TEST); const w = 3 * U * 0.98, s = w / this.aspect; for (let i = 0; i < 8; i++) { const x = ((i % 4) * 3 + 1 - 5.5) * U, up = 1 / Math.max(0.4, Math.sin(c.el)) * 0.95; this.flat(this.names[i], x, i < 4 ? -3.98 - s * up * 0.2 : 4.14, s, up, T.lead[d][i]); } gl.enable(gl.DEPTH_TEST); }
  }
  private flat(r: Range, x: number, z: number, s: number, deep: number, own: number) { const gl = this.gl, u = this.u; gl.useProgram(this.P.p); gl.uniform4f(u.uAt, x, 0.03, z, s); gl.uniform4f(u.uRot, 1, 0, 1, deep); gl.uniform4f(u.uOwn, own + 1, own + 1, 1, 1); gl.uniform4f(u.uMisc, 0, 9, 0, 0); gl.drawArrays(gl.TRIANGLES, r[0], r[1]); }
  lastTrack: any = null;
  private begin(c: Cam, time: number) { const gl = this.gl; this.halo = 1.5 / c.ppu; gl.viewport(0, 0, this.cv.width, this.cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.camera(c); const { p, u } = this.P; this.u = u; gl.useProgram(p); gl.uniformMatrix4fv(u.uVP, false, this.VP); gl.uniformMatrix4fv(u.uSM, false, this.SM); gl.uniform2f(u.uOff, this.off[0], this.off[1]); gl.uniform3f(u.uEye, this.eye[0], this.eye[1], this.eye[2]); gl.uniform3fv(u.uA, INK.a); gl.uniform3fv(u.uB, INK.b); gl.uniform3fv(u.uN, INK.n); gl.uniform3fv(u.uPaper, INK.paper); gl.uniform1f(u.uTime, this.reduced ? 3 : time); gl.uniform1f(u.uGap, (c.ppu < 60 ? 2.5 : 3.1) * this.dpr); gl.uniform1f(u.uDpr, this.dpr); gl.uniform1f(u.uFar, this.far); gl.uniform1f(u.uHalo, 0); gl.uniform1f(u.uWhite, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tx); gl.uniform1i(u.uTx, 1); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.smTex); gl.uniform1i(u.uSh, 0); }
  private sky(time: number) { if (this.sun[3] <= 0) return; const gl = this.gl, { p, u } = this.K; gl.useProgram(p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.uniform2f(u.uRes, this.cv.width, this.cv.height); gl.uniform1f(u.uDpr, this.dpr); gl.uniform1f(u.uTime, this.reduced ? 3 : time); gl.uniform1f(u.uHor, this.horizon); gl.uniform4f(u.uSun, this.sun[0], this.h - this.sun[1], this.sun[2], this.sun[3]); gl.uniform3fv(u.uN, INK.n); gl.drawArrays(gl.TRIANGLES, this.R.tri[0], 3); gl.depthMask(true); gl.disable(gl.BLEND); gl.useProgram(this.P.p); }
  /** A still of one moment of a match, printed onto another canvas. */
  still(T: Track, t: number, w: number, h: number, dpr: number, out: HTMLCanvasElement) { const k = [this.w, this.h, this.dpr], tr = this.track, sl = this.sel, sn = this.sun, fr = this.far, lb = this.labels; const cam: Cam = { az: 0.62, el: 0.5, ppu: 1, x: 0, y: 0, z: 0, cx: 0, cy: 0 }; this.resize(w, h, dpr); this.fit(cam, w * -0.1, h * 0.06, w * 1.2, h * 1.02, 2); this.track = T; this.sel = -1; this.sun = [0, 0, 0, 0]; this.far = 12; this.labels = false; this.showRunners = false; this.draw(cam, t, 3); out.width = this.cv.width; out.height = this.cv.height; out.getContext('2d')!.drawImage(this.cv, 0, 0); this.track = tr; this.sel = sl; this.sun = sn; this.far = fr; this.labels = lb; this.showRunners = true; this.walkers = []; this.known = null; this.shadowKey = ''; this.resize(k[0] || 1, k[1] || 1, k[2]); }
  /** One building on its own small plate. All specimens of one call share a scale when `room` (height in plots) is given. */
  specimen(type: number, level: number, owner: number, size: number, dpr: number, out: HTMLCanvasElement, room = 0) {
    const gl = this.gl, kw = this.w, kh = this.h, kd = this.dpr, a = this.shape(type, Math.floor(stage(level)), 0), top = room || a.top; const ar = Math.max(0.95, (top * 0.88 + 0.78) / 1.42); this.resize(size, size * ar, dpr); gl.bindVertexArray(this.vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smFb); gl.viewport(0, 0, 1536, 1536); gl.clear(gl.DEPTH_BUFFER_BIT); this.u = this.S.u; gl.useProgram(this.S.p); gl.uniformMatrix4fv(this.u.uVP, false, this.SMclip); gl.uniform2f(this.u.uOff, 0, 0); gl.uniform1f(this.u.uHalo, 0); this.put(a.at, 0, 0, 0, 1, 0, owner, owner, 1, 1, 5, a.top + 0.1); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.shadowKey = '';
    this.begin({ az: 0.62, el: 0.5, ppu: size / 1.42, x: 0, y: 0, z: 0, cx: size / 2, cy: size * ar - size * 0.32 }, 3); this.put(a.at, 0, 0, 0, 1, 0, owner, owner, 1, 1, 5, a.top + 0.1); if (a.kind) a.vents.forEach((e) => { for (let j = 0; j < 3; j++) this.put(this.R.puff, e[0] + j * 0.07, e[1] + 0.05 + j * 0.08, e[2], 0.035 + j * 0.022, 0, owner, owner, 1, 1, j, 1); }); out.width = this.cv.width; out.height = this.cv.height; out.getContext('2d')!.drawImage(this.cv, 0, 0); this.resize(kw || 1, kh || 1, kd);
  }
}
/** A self-running city on its own canvas, for the other sections. */
export function makeCity(cv: HTMLCanvasElement, calm: () => boolean): CityCanvas {
  const c = new City(cv), cam: Cam = { az: 0.56, el: 0.72, ppu: 40, x: 0, y: 0, z: 0, cx: 0, cy: 0 }; c.sun = [0, 0, 0, 0]; c.far = 12.5; let T = new Track(), t = 0, goal = 0, pace = 1, live = true, seen = true, day = -1, clock = 0, prev = 0, dirty = true, az = 0;
  document.fonts?.ready.then(() => { c.lettering(); dirty = true; }); const io = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; dirty = true; }); io.observe(cv);
  const fit = () => { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return false; c.resize(w, h, Math.min(2, devicePixelRatio || 1)); const wide = w > h * 1.25; cam.az = (wide ? 0.62 : 0.5) + az; cam.el = wide ? 0.62 : 0.8; c.fit(cam, 4, 4, w - 8, h - 8); return true; };
  let down: number[] | null = null; cv.addEventListener('pointerdown', (e) => { down = [e.clientX, az]; }); cv.addEventListener('pointermove', (e) => { if (down && Math.abs(e.clientX - down[0]) > 8) { az = Math.max(-0.45, Math.min(0.45, down[1] - (e.clientX - down[0]) * 0.004)); dirty = true; } }); addEventListener('pointerup', () => (down = null));
  const go = (now: number) => { if (!live) return; requestAnimationFrame(go); const dt = Math.min(0.05, (now - prev) / 1000); prev = now; if (!seen || document.hidden || !T.n || !cv.offsetParent) return; c.reduced = calm(); if (c.reduced && !dirty && t >= goal) return; clock += dt; t = c.reduced ? goal : Math.min(goal, t + dt * pace); if (!fit()) return; c.track = T; c.draw(cam, t >= goal ? goal + Math.min(3, (clock - still) * 1.2) : ((still = clock), t), clock); dirty = false; }; let still = 0; requestAnimationFrame(go);
  return { setView(v, o: CityOptions = {}) { if (o.reset || v.day < day) { T = new Track(); t = 0; } const same = v.day === day && !o.reset && T.n > 0; day = v.day; if (!same || !T.n) { if (T.n) T.age(t >= goal ? Math.min(3, (clock - still) * 1.2) : 0); T.push(v, o.news ?? []); goal = T.n - 1; pace = Math.max(1, goal - t) / ((o.ms ?? 900) / 1000); if (T.n === 1) t = goal; } if (o.selected !== undefined) c.sel = o.selected; if (o.marked) c.marks = o.marked; if (o.runners !== undefined) c.showRunners = o.runners; if (o.labels !== undefined) c.labels = o.labels; dirty = true; },
    pick(x, y) { fit(); c.camera(cam); return T.n ? c.pick(x, y, goal) : -1; }, where(p, h = 0) { fit(); c.camera(cam); return c.project(px(p), h, pz(p)); }, destroy() { live = false; io.disconnect(); c.gl.getExtension('WEBGL_lose_context')?.loseContext(); } };
}
const norm = (a: number[]) => { const l = Math.hypot(...a); return a.map((v) => v / l); }; const cr = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const dt = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function look(e: number[], t: number[]) { const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cr([0, 1, 0], z)), y = cr(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dt(x, e), -dt(y, e), -dt(z, e), 1]); }
function mul(a: Float32Array, b: Float32Array) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
