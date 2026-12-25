import { Mesh, STRIDE, building, hamlet, park, pond, sea, surroundings, ship, balloon, puff, stacks } from './mesh.ts';
export const INK = { a: [0.655, 0.165, 0.11], b: [0.09, 0.2, 0.52], n: [0.095, 0.2, 0.17], paper: [0.871, 0.91, 0.855] };
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aU; layout(location=3) in vec2 aS; layout(location=4) in float aM;
uniform mat4 uVP, uSM; uniform vec4 uAt; uniform vec4 uRot; uniform vec2 uOff; uniform float uHalo;
out vec3 vL, vW, vN; out vec2 vU; flat out vec2 vS; flat out int vM; out vec4 vSh;
void main(){ vec3 p=aP*vec3(uAt.w,uAt.w*uRot.z,uAt.w); p.xz=mat2(uRot.x,uRot.y,-uRot.y,uRot.x)*p.xz; vL=aP; vec3 n=aN; n.xz=mat2(uRot.x,uRot.y,-uRot.y,uRot.x)*n.xz; vN=n; vec3 w=p+uAt.xyz+n*uHalo; vW=w; vU=aU; vS=aS; vM=int(aM+.5); vSh=uSM*vec4(w+n*.02,1.); vec4 c=uVP*vec4(w,1.); c.xy+=uOff*c.w; gl_Position=c; }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vL, vW, vN; in vec2 vU; flat in vec2 vS; flat in int vM; in vec4 vSh; out vec4 o;
uniform vec3 uEye, uA, uB, uN, uPaper; uniform float uTime, uGap, uDpr, uFar; uniform vec4 uOwn; /*owner prev mix grow*/ uniform vec4 uEv; /*x z kind phase*/ uniform vec4 uMisc; /*seed level smokeAlpha sel*/ uniform sampler2DShadow uSh; uniform float uWhite;
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float ruled(float p,float w,float f){ float d=abs(fract(p)-.5); float c=1.-smoothstep(w*.5-f*.55,w*.5+f*.55,d); return mix(c,w,smoothstep(.5,.95,f))*step(.004,w); }
// lines keep one spacing on the plate however far the camera is: every second line fades in as you come closer
float cut(float c,float f,float w,float gap){ float l=log2(1./(max(f,1e-5)*gap)); float k=floor(l),r=l-k; float q=exp2(k),fw=f*q; float e=smoothstep(.15,1.,r); return max(ruled(c*q,w/(1.+e),fw),ruled(c*q+.5,w*e/(1.+e),fw)); }
void main(){
  if(uWhite>.5){ if(uOwn.w<1.&&vW.y>(.12+uMisc.y*.42+.6)*(uOwn.w*1.5-.1)) discard; o=vec4(uPaper,1.); return; }
  float back=-(vW.x+vW.z)*.7071; if((vM==13&&back>12.)) discard;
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
      t=.12+.5*n; if(vM==13){ float dq=max(max(p.x,p.y)-4.25,0.); t=.16+.42*n+.35*exp(-dq*2.2); float br=ns(vec2(b*1.3-uTime*.1,floor(a*9.)*7.3)); t*=smoothstep(.18,.55,br+exp(-dq)*.5); } else t+=.16;
      c1=vec2(cc,b); f1=fwidth(cc); t=min(t,.5)*mix(1.,.6,far); con=W;
  } else if(vM==12){ t=(1.-sh)*.55; con=.5;
  } else if(vM==14){ t=clamp(.62-ndl*.62+(ns(vW.xz*1.3+vW.y)-.5)*.35,.05,.6); c1=vec2(vU.y+ns(vW.xz*.9)*.5,vU.x); f1=fwidth(c1.x); con=0.; }
  else t*=.8;
  float hz=mix(1.,.5,far);
  if(uEv.z>.5&&vM!=5&&vM!=16&&vW.y<.5){ vec2 q=abs(vW.xz-uEv.xy); float m=max(q.x,q.y); if(vM==6||vM==12||vM==7||vM==13){ float fm=fwidth(m); float bd=1.-smoothstep(.055,.055+fm,abs(m-2.5)); float dash=step(.42,fract((vW.x-vW.z)*2.+uTime*.35)); if(m<2.56) solid=max(solid,bd*(uEv.w>0.?1.:dash)); 
      if(uEv.w>0.&&m<2.5){ if(uEv.z<1.5){ float an=atan(vW.x-uEv.x,vW.z-uEv.y)/6.2832*36.; L=max(L,ruled(an+uTime*.25,.12,fwidth(an))*smoothstep(.35,.7,m)); } else { t=max(t,.42); } } } }
  if(uMisc.w>.5&&vM==6){ vec2 d=.5-abs(vU/S-.5); solid=max(solid,step(min(d.x,d.y),.06)); }
  // three passes of the burin
  float key=floor(c1.x*40.)+uMisc.x; 
  float wv=ow==1&&vM!=14?sin(c1.y*46.)*.0035:0.; 
  float a1=cut(c1.x+wv,f1,clamp(t*1.12*step(.055,t),0.,.66)*hz,gap); float a2=cut(c1.y*.7071+.13,f2*.7071,clamp((t-.44)*1.35,0.,.55)*hz,gap); float c3=vU.x-vU.y; float a3=cut(c3*.7071,fwidth(c3)*.7071,clamp((t-.76)*1.5,0.,.5),gap);
  cov=1.-(1.-a1)*(1.-a2)*(1.-a3)*(1.-L);
  float ex=vS.x<0.?99.:min(vU.x,S.x-vU.x)/fu.x, ey=min(vU.y,abs(S.y-vU.y))/fu.y; float px=min(ex,ey)/uDpr; float cw=mix(.72,.3,far); float ol=con*(1.-smoothstep(cw,cw+.75,px)); float ol0=ol;
  if((vS.x<0.||vM==8||vM==5||vM==14)&&vM!=10){ float e=abs(dot(N,V)); float fe=fwidth(e); ol=max(ol,1.-smoothstep(fe*uDpr*.6,fe*uDpr*1.5,e)); }
  cov=max(cov,max(solid,ol));
  if(g<1.&&vM!=5&&vM!=16){ // the burin has only got this far: outlines first, then line by line upwards
    float top=.12+uMisc.y*.42+.6; float y=vW.y/top; float k=h1(floor((vU.x+vU.y*.2)*26.)+uMisc.x); float fr=g*1.5-.12*k; if(y>fr+.34) discard; float done=1.-smoothstep(fr-.03,fr,y); float o1=1.-smoothstep(fr+.1,fr+.33,y); cov=mix(ol0*o1*.9,cov,done); paper=mix(uPaper,paper,done); }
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
type Range = [number, number];
interface Lot { n: number; day: Float32Array; owner: Int8Array; type: Uint8Array; level: Uint8Array }
export interface Track { lots: Lot[]; pop: Float32Array; ground: Uint8Array; ev: { good: boolean; lot: number; from: number; start: number; end: number }[]; }
export class City {
  gl: WebGL2RenderingContext; w = 0; h = 0; dpr = 1; P: any; S: any; K: any; vao: any; b: Range[][][] = []; ham: Range[][] = []; R: Record<string, Range> = {}; parks: Range[] = [];
  smTex: any; smFb: any; SM = new Float32Array(16); VP = new Float32Array(16); eye = [0, 0, 0]; track: Track | null = null; lastShadow = -99; shadowKey = ''; sun = [0, 0, 0, 1]; horizon = 0; sel = -1; far = 14; reduced = false;
  constructor(public cv: HTMLCanvasElement) {
    const gl = cv.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' }); if (!gl) throw new Error('This page needs WebGL 2 to print the city.'); this.gl = gl; this.init();
    cv.addEventListener('webglcontextlost', (e) => e.preventDefault()); cv.addEventListener('webglcontextrestored', () => { this.b = []; this.ham = []; this.parks = []; this.init(); this.shadowKey = ''; });
  }
  prog(v: string, f: string) { const gl = this.gl, p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as [number, string][]) { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)!); gl.attachShader(p, o); } gl.linkProgram(p); const u: any = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i)!; u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u }; }
  init() {
    const gl = this.gl; this.P = this.prog(VS, FS); this.K = this.prog(SKYV, SKYF); this.S = this.prog(VS, `#version 300 es
precision highp float; in vec3 vW; flat in int vM; uniform vec4 uOwn; uniform vec4 uMisc; void main(){ if(vM==5||vM==13||vM==14||vW.y>(.12+uMisc.y*.42+.6)*(uOwn.w*1.5)+.02) discard; }`);
    const all: number[][] = []; let at = 0; const add = (m: Mesh): Range => { const r: Range = [at, m.count]; all.push(m.d); at += m.count; return r; };
    for (let t = 1; t <= 4; t++) { this.b[t] = []; for (let l = 1; l <= 5; l++) this.b[t][l] = [0, 1, 2].map((v) => add(building(t, l, v))); }
    for (let v = 0; v < 4; v++) { this.ham[v] = []; for (let n = 0; n <= 5; n++) this.ham[v][n] = add(hamlet(v, n)); } for (let v = 0; v < 3; v++) this.parks.push(add(park(v)));
    this.R.pond = add(pond()); this.R.sea = add(sea()); this.R.town = add(surroundings()); this.R.ship = add(ship()); this.R.balloon = add(balloon()); this.R.puff = add(puff()); this.R.tri = [at, 3]; all.push([-2, -2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, -2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); at += 3;
    const f = new Float32Array(at * STRIDE); let o = 0; for (const a of all) { f.set(a, o); o += a.length; }
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, f, gl.STATIC_DRAW); ([[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 2, 8], [4, 1, 10]] as const).forEach(([i, n, q]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, q * 4); });
    this.smTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.smTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1536, 1536); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.smFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.smTex, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const s = norm([-0.42, 0.72, 0.62]); const view = look([s[0] * 20, s[1] * 20, s[2] * 20], [0, 0, 0]); const R = 6.6; const pr = new Float32Array([1 / R, 0, 0, 0, 0, 1 / R, 0, 0, 0, 0, -2 / 28, 0, 0, 0, -34 / 28 * 1, 1]); pr[14] = -(34 + 6) / 28; this.SMclip = mul(pr, view); const bias = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]); this.SM = mul(bias, this.SMclip);
  }
  SMclip = new Float32Array(16);
  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.dpr = dpr; const W = Math.round(w * dpr), H = Math.round(h * dpr); if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; } }
  camera(c: Cam) { const fov = 0.3, H = this.h / c.ppu, d = H / 2 / Math.tan(fov / 2); const e = this.eye; e[0] = c.x + Math.sin(c.az) * Math.cos(c.el) * d; e[1] = c.y + Math.sin(c.el) * d; e[2] = c.z + Math.cos(c.az) * Math.cos(c.el) * d; const n = Math.max(0.5, d - 24), f = d + 60, q = 1 / Math.tan(fov / 2), a = this.w / this.h; this.VP = mul(new Float32Array([q / a, 0, 0, 0, 0, q, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]), look(e, [c.x, c.y, c.z])); this.off[0] = (c.cx / this.w) * 2 - 1; this.off[1] = 1 - (c.cy / this.h) * 2; }
  off = [0, 0]; halo = 0.02;
  project(x: number, y: number, z: number): [number, number] { const m = this.VP; const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], W = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((X / W + this.off[0]) * 0.5 + 0.5) * this.w, (0.5 - (Y / W + this.off[1]) * 0.5) * this.h]; }
  pick(px: number, py: number): number { let best = -1, bd = 1e9; for (let l = 0; l < 64; l++) { const [x, y] = this.project((l & 7) - 3.5, 0.1, (l >> 3) - 3.5); const d = Math.hypot(x - px, (y - py) * 1.3); if (d < bd) { bd = d; best = l; } } return bd < 60 ? best : -1; }
  u: any; private put(r: Range, x: number, y: number, z: number, s: number, rot: number, own: number, prev: number, mix: number, grow: number, seed: number, lv: number, sm = 0, sel = 0, sy = 1) { const gl = this.gl, u = this.u; gl.uniform4f(u.uAt, x, y, z, s); gl.uniform4f(u.uRot, Math.cos(rot), Math.sin(rot), sy, 0); gl.uniform4f(u.uOwn, own + 1, prev + 1, mix, grow); gl.uniform4f(u.uMisc, seed, lv, sm, sel); gl.drawArrays(gl.TRIANGLES, r[0], r[1]); }
  private lots(t: number, time: number, shadow: boolean) {
    const gl = this.gl, T = this.track!; let moving = false; for (let l = 0; l < 64; l++) { const L = T.lots[l], x = (l & 7) - 3.5, z = (l >> 3) - 3.5; const g = T.ground[l]; const v = (l * 7 + (l >> 3) * 5) % 12;
      if (g === 1) { if (!shadow) this.put(this.R.pond, x, 0, z, 1, 0, -1, -1, 1, 1, l, 1); continue; } if (g === 2) { this.put(this.parks[v % 3], x, 0, z, 1, 0, -1, -1, 1, 1, l, 1); continue; }
      let i = L.n - 1; while (i >= 0 && L.day[i] > t) i--; const o = i < 0 ? -1 : L.owner[i];
      if (o < 0) { const n = Math.max(1, Math.min(5, Math.round((T.pop[l] - 8) / 12))); this.put(this.ham[v % 4][n], x, 0, z, 1, 0, -1, -1, 1, 1, l, 1); continue; }
      const po = i > 0 ? L.owner[i - 1] : -1, same = i > 0 && L.type[i - 1] === L.type[i], q = Math.min(1, (t - L.day[i]) / 2.4); if (q < 1) moving = true; const built = !same || po < 0; const up = same && L.level[i] > L.level[i - 1];
      const grow = built ? q : up ? 0.35 + 0.65 * q : 1, mix = same && po >= 0 && po !== o ? q : 1; if (!shadow) { gl.uniform1f(this.u.uHalo, this.halo); gl.uniform1f(this.u.uWhite, 1); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); this.put(this.b[L.type[i]][L.level[i]][v % 3], x, 0, z, 1, 0, o, o, 1, grow, l, L.type[i] === 4 ? L.level[i] : 1); gl.disable(gl.CULL_FACE); gl.uniform1f(this.u.uHalo, 0); gl.uniform1f(this.u.uWhite, 0); }
      this.put(this.b[L.type[i]][L.level[i]][v % 3], x, 0, z, 1, 0, o, same && po >= 0 ? po : o, mix, grow, l, L.type[i] === 4 ? L.level[i] : 1, 0, this.sel === l ? 1 : 0); }
    return moving;
  }
  draw(c: Cam, t: number, time: number, evAt = t) {
    const gl = this.gl; if (!this.track || gl.isContextLost()) return; gl.bindVertexArray(this.vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    const key = this.track === this.lastTrack ? String(Math.round(t * 5)) : 'x'; if (key !== this.shadowKey) { this.shadowKey = String(Math.round(t * 5)); this.lastTrack = this.track; this.u = this.S.u; gl.useProgram(this.S.p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smFb); gl.viewport(0, 0, 1536, 1536); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(this.u.uVP, false, this.SMclip); gl.uniform2f(this.u.uOff, 0, 0); this.lots(t, time, true); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    this.begin(c, time); const u = this.u; let ev: Track['ev'][0] | null = null; for (const e of this.track.ev) if (evAt >= e.from && evAt < e.end) ev = e;
    if (ev) gl.uniform4f(u.uEv, (ev.lot & 7) - 3.5, (ev.lot >> 3) - 3.5, ev.good ? 1 : 2, evAt >= ev.start ? 1 : 0);
    this.lots(t, time, false); this.put(this.R.town, 0, 0, 0, 1, 0, -1, -1, 1, 1, 3, 1);
    const T = this.track; const tm = this.reduced ? 7 : time; const sx = ((tm * 0.22) % 17) - 7; this.put(this.R.ship, sx, 0, 5.3, 0.95, 0, -1, -1, 1, 1, 1, 1); for (let k = 0; k < 4; k++) { const f = (tm * 0.16 + k / 4) % 1; this.put(this.R.puff, sx + (k & 1 ? 0.13 : -0.11) - f * 0.7, 0.44 + f * 0.5, 5.3, 0.04 + f * 0.13, 0, -1, -1, 1, 1, k, 1); } this.put(this.R.ship, 6.6, 0, 4 - ((tm * 0.13) % 11), 0.7, 1.5708, -1, -1, 1, 1, 2, 1);
    for (let l = 0; l < 64; l++) { const L = T.lots[l]; let i = L.n - 1; while (i >= 0 && L.day[i] > t) i--; if (i < 0 || L.owner[i] < 0 || L.type[i] !== 3) continue; const v = ((l * 7 + (l >> 3) * 5) % 12) % 3; const st = stacks(L.level[i], v); for (let s = 0; s < st.length; s++) for (let k = 0; k < 3; k++) { const f = (tm * 0.2 + k / 3 + s * 0.37 + l * 0.13) % 1; this.put(this.R.puff, (l & 7) - 3.5 + st[s][0] + f * 0.3, st[s][1] + 0.03 + f * 0.42, (l >> 3) - 3.5 + st[s][2] - f * 0.12, 0.035 + f * 0.1, 0, L.owner[i], L.owner[i], 1, 1, k + s, 1); } }
    if (ev) { const ex = (ev.lot & 7) - 3.5, ez = (ev.lot >> 3) - 3.5, rise = Math.min(1, (evAt - ev.from) / 2); const bob = Math.sin(tm * 0.9) * 0.05; if (ev.good) this.put(this.R.balloon, ex, 0.2 + 1.5 * rise + bob, ez, 1.35, tm * 0.1, -1, -1, 1, 1, 0, 1); else for (let k = 0; k < 7; k++) this.put(this.R.puff, ex + Math.sin(k * 2.4) * 0.42 * (k ? 1 : 0), 1.7 + bob + (k % 2) * 0.12, ez + Math.cos(k * 2.4) * 0.34 * (k ? 1 : 0), (0.26 + (k % 3) * 0.05) * rise, 0, -1, -1, 1, 1, k * 0.3, 1, 1); }
    this.put(this.R.sea, 0, 0, 0, 1, 0, -1, -1, 1, 1, 0, 1); this.sky(time);
  }
  lastTrack: any = null;
  private begin(c: Cam, time: number) { const gl = this.gl; this.halo = 1.7 / c.ppu; gl.viewport(0, 0, this.cv.width, this.cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this.camera(c); const { p, u } = this.P; this.u = u; gl.useProgram(p); gl.uniformMatrix4fv(u.uVP, false, this.VP); gl.uniformMatrix4fv(u.uSM, false, this.SM); gl.uniform2f(u.uOff, this.off[0], this.off[1]); gl.uniform3f(u.uEye, this.eye[0], this.eye[1], this.eye[2]); gl.uniform3fv(u.uA, INK.a); gl.uniform3fv(u.uB, INK.b); gl.uniform3fv(u.uN, INK.n); gl.uniform3fv(u.uPaper, INK.paper); gl.uniform1f(u.uTime, this.reduced ? 3 : time); gl.uniform1f(u.uGap, (c.ppu < 60 ? 2.5 : 3.1) * this.dpr); gl.uniform1f(u.uDpr, this.dpr); gl.uniform1f(u.uFar, this.far); gl.uniform4f(u.uEv, 0, 0, 0, 0); gl.uniform1f(u.uHalo, 0); gl.uniform1f(u.uWhite, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.smTex); gl.uniform1i(u.uSh, 0); }
  private sky(time: number) { if (this.sun[3] <= 0) return; const gl = this.gl, { p, u } = this.K; gl.useProgram(p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.uniform2f(u.uRes, this.cv.width, this.cv.height); gl.uniform1f(u.uDpr, this.dpr); gl.uniform1f(u.uTime, this.reduced ? 3 : time); gl.uniform1f(u.uHor, this.horizon); gl.uniform4f(u.uSun, this.sun[0], this.h - this.sun[1], this.sun[2], this.sun[3]); gl.uniform3fv(u.uN, INK.n); gl.drawArrays(gl.TRIANGLES, this.R.tri[0], 3); gl.depthMask(true); gl.disable(gl.BLEND); }
  specimen(type: number, level: number, owner: number, size: number, dpr: number, out: HTMLCanvasElement, one = 0) { // one building on its own small plate
    const gl = this.gl; const kw = this.w, kh = this.h, kd = this.dpr; const ar = type === 4 ? 1.02 + level * 0.29 : 1.3; this.resize(size, size * ar, dpr); gl.bindVertexArray(this.vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smFb); gl.viewport(0, 0, 1536, 1536); gl.clear(gl.DEPTH_BUFFER_BIT); this.u = this.S.u; gl.useProgram(this.S.p); gl.uniformMatrix4fv(this.u.uVP, false, this.SMclip); gl.uniform2f(this.u.uOff, 0, 0); this.put(this.b[type][level][one], 0, 0, 0, 1, 0, owner, owner, 1, 1, 5, type === 4 ? level : 1); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.shadowKey = '';
    this.begin({ az: 0.7, el: 0.5, ppu: size / 1.5, x: 0, y: 0, z: 0, cx: size / 2, cy: size * ar - size * 0.4 }, 3); this.put(this.b[type][level][one], 0, 0, 0, 1, 0, owner, owner, 1, 1, 5, type === 4 ? level : 1); out.width = this.cv.width; out.height = this.cv.height; out.getContext('2d')!.drawImage(this.cv, 0, 0); this.resize(kw || 1, kh || 1, kd);
  }
}
const norm = (a: number[]) => { const l = Math.hypot(...a); return a.map((v) => v / l); }; const cr = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const dt = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function look(e: number[], t: number[]) { const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cr([0, 1, 0], z)), y = cr(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dt(x, e), -dt(y, e), -dt(z, e), 1]); }
function mul(a: Float32Array, b: Float32Array) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
