// WebGL2 model table: one window, soft contact-hardening shadow, height-field occlusion, shallow focus.
import { Mesh, PIECES, fac, tree, person } from './geo.js';
const LIGHT = norm([-0.80, 0.60, 0.36]);
function norm(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function look(e, t, up = [0, 1, 0]) { const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross(up, z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]; }
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }
const persp = (f, a, n, r) => { const t = 1 / Math.tan(f / 2); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]; };
const ortho = (s, n, f) => [1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1];
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map((c) => Math.pow(c, 2.2)); };

// rows: blue acrylic, timber, card. cols: slots 0..11
const MAT = [
  ['#3f7df7', '#0a2f9c', '#d3e3ff', '#1a49c8', '#c9a24a', '#8fa8a8', '#7d9470', '#ffffff', '#ffffff', '#101c3c', '#b98a4e', '#23282b'],
  ['#cb9a64', '#43260f', '#ecd9b6', '#ab7440', '#c9a24a', '#8fa8a8', '#7d9470', '#ffffff', '#ffffff', '#2a1608', '#b98a4e', '#23282b'],
  ['#eceeed', '#a8b0b4', '#f8f9f8', '#e2e5e5', '#c9a24a', '#8aa5a8', '#93a688', '#ffffff', '#ffffff', '#8b9498', '#c19a62', '#23282b'],
  Array(12).fill('#ffc81f'),
].map((r) => r.map(hex));

const RED = hex('#d2200f'), YEL = hex('#ffc81f');
const VS = `#version 300 es
precision highp float; layout(location=0) in vec3 aP; layout(location=1) in vec4 aN;
uniform mat4 uVP; uniform vec4 uI, uJ; out vec3 vW, vN, vL; flat out int vS;
void main(){ vec3 p=aP; p.y*=uJ.y; vec3 n=aN.xyz/127.; float c=cos(uI.w),s=sin(uI.w); if(uJ.z!=0.){ float a=uJ.z, y=p.y-.015; float cz=cos(a),sz=sin(a); p=vec3(p.x,y*cz-p.z*sz+.015,y*sz+p.z*cz); n=vec3(n.x,n.y*cz-n.z*sz,n.y*sz+n.z*cz);} 
 vL=p; p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c)+uI.xyz; n=vec3(n.x*c+n.z*s,n.y,-n.x*s+n.z*c); vW=p; vN=n; vS=int(aN.w+.5); gl_Position=uVP*vec4(p,1.); }`;
const FS_DEPTH = `#version 300 es
precision highp float; in vec3 vW; out vec4 o; void main(){ o=vec4(clamp(vW.y/4.,0.,1.),0,0,1); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vW, vN, vL; flat in int vS; layout(location=0) out vec4 o; layout(location=1) out vec4 oc;
uniform vec3 uMat[48]; uniform vec4 uJ; uniform vec3 uEye, uSun, uTable; uniform vec4 uFocus; uniform mat4 uLVP; uniform sampler2DShadow uSM; uniform sampler2D uSR; uniform sampler2D uH, uG; uniform vec4 uEv; uniform vec4 uSel; uniform float uTime, uPlain;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float shadow(vec3 w, vec3 n, float ndl){
  vec3 p=(uLVP*vec4(w+n*(.012+.02*(1.-ndl)),1.)).xyz*.5+.5; if(p.x<.0||p.x>1.||p.y<0.||p.y>1.) return 1.; p.z-=.0006;
  float r0=ign(gl_FragCoord.xy)*6.2832, bl=0., bn=0.;
  for(int i=0;i<6;i++){ float a=float(i)*2.4+r0, r=.0075*sqrt((float(i)+.5)/6.); float d=texture(uSR,p.xy+vec2(cos(a),sin(a))*r).r; if(d<p.z){ bl+=d; bn+=1.; } }
  if(bn<.5) return 1.; float pen=clamp((p.z-bl/bn)*.085,.0005,.0075), s=0.;
  for(int i=0;i<14;i++){ float a=float(i)*2.39996+r0, r=pen*sqrt((float(i)+.5)/14.); s+=texture(uSM,vec3(p.xy+vec2(cos(a),sin(a))*r,p.z)); } return s/14.; }
float occ(vec3 w, vec3 n){ float a=0., t=0.; float r0=ign(gl_FragCoord.xy)*.785; for(int i=0;i<12;i++){ float an=float(i)*2.0944*.5+r0+(i>5?.5:0.); float r=i>5?.34:.12; vec2 d=vec2(cos(an),sin(an)); float k=max(0.,dot(d,n.xz)+n.y*.9+.15); if(k<=0.) continue; float h=textureLod(uH,(w.xz+d*r)/14.+.5,i>5?1.2:.0).r*4.; a+=k*clamp((h-w.y-.01)/(r*1.5),0.,1.); t+=k; } return 1.-.72*(t>0.?a/t:0.); }
float win(vec3 w){ vec3 u=normalize(cross(vec3(0,1,0),uSun)); float s=dot(w,u), t=w.y-(w.x*uSun.x+w.z*uSun.z)*uSun.y/(1.-uSun.y*uSun.y); // window bars, far away and soft
  float x=(s+7.6)/15.2, y=(t+5.6)/11.6; float o=smoothstep(-.03,.03,x)*smoothstep(1.03,.97,x)*smoothstep(-.03,.03,y)*smoothstep(1.03,.97,y); float fx=abs(fract(x*2.+.5)-.5)*7.6, fy=abs(fract(y*3.)-.5); fy=(.5-fy)*3.87; float b=o*(1.-.55*smoothstep(.20,.05,fx)*step(.1,x)*step(x,.9))*(1.-.5*smoothstep(.17,.04,fy)*step(.1,y)*step(y,.9)); return mix(uPlain>0.?1.:.22,1.,b); }
void main(){
  int ow=int(uJ.x+.5), s=vS; vec3 n=normalize(vN), V=normalize(uEye-vW); vec3 c=uMat[ow*12+s]; float gl=.12, sh=20., thru=0.;
  if(s==7){ vec4 t=texture(uG,vW.xz/12.+.5); c=pow(t.rgb,vec3(2.2)); }
  else if(s==8){ c=uTable*(.965+.05*noise(vW.xz*46.)+.03*noise(vW.xz*3.)); gl=.05; }
  else if(s==10){ float l=fract(vW.y*26.); c*=mix(.62,1.08,step(.45,l))*(.9+.2*noise(vec2(vW.x*3.+vW.z*3.,vW.y*90.))); }
  else if(s==4){ gl=1.1; sh=38.; }
  else if(s==5){ gl=1.4; sh=90.; c*=.9+.12*noise(vW.xz*7.); }
  else if(s==6){ c*=.72+.55*noise(vL.xz*95.+vL.y*70.); }
  else if(ow==0){ gl=.85; sh=70.; thru=s==1?.55:.32; c*=.92+.12*clamp(vL.y*.35,0.,1.); }
  else if(ow==1){ vec2 q=abs(n.y)>.5?vec2(vL.x*70.,vL.z*5.):vec2((vL.x+vL.z)*70.,vL.y*5.); float g=noise(q+uJ.w*31.); g=g*.6+.4*noise(q*vec2(2.7,1.3)); c*=.70+.55*g; gl=.10; sh=14.; }
  else { c*=.975+.045*noise((vL.xz+vL.y)*130.); }
  float nl=dot(n,uSun), dif=max(nl,0.); float sm=nl>-.05?shadow(vW,n,max(nl,0.)):0.; if(s!=8&&s!=7) sm=min(sm,smoothstep(-.02,.1,nl)); float w=win(vW); float ao=occ(vW,n);
  vec3 sun=vec3(1.36,1.21,.98)*1.62*w; vec3 sky=mix(vec3(.50,.47,.44),vec3(.72,.80,.90),n.y*.5+.5)*.50; sky*=.86+.22*max(0.,-n.x);
  vec3 H=normalize(uSun+V); float fr=pow(1.-max(dot(n,V),0.),4.);
  vec3 lit=c*(sun*dif*sm+sky*ao);
  if(thru>0.) lit+=c*c*vec3(1.,1.05,1.1)*thru*(.55+.6*max(0.,dot(-n,uSun)))*ao*1.5;                // light passing through acrylic
  float sp=pow(max(dot(n,H),0.),sh)*gl*(sm*.85+.1); lit+=sp*(s==4?c*2.6:vec3(1.))*1.1; 
  if(ow==0&&s<4){ vec3 R=reflect(-V,n); float k=.05+.5*fr; vec3 env=mix(vec3(.30,.38,.50),vec3(.95,1.02,1.1),smoothstep(-.25,.55,R.y+.35*max(0.,-R.x)))*(.45+.55*ao); lit=mix(lit,env,k*(abs(n.y)>.5?.55:1.)); }
  if(gl>.6) lit+=fr*vec3(.72,.8,.9)*.5*ao + (s==4?c*.35:vec3(.05,.06,.07))*smoothstep(.2,.9,reflect(-V,n).y);
  if(s==7||s==3||(s==0&&n.y>.5)){ // forecast ring printed by light on the model
    if(uEv.w>0.){ vec2 d=abs(vW.xz-uEv.xy)-2.42; float q=max(d.x,d.y); vec3 ec=uEv.z>0.?vec3(.98,.80,.12):vec3(.80,.05,.03); float band=0.; float along=(abs(d.x)<abs(d.y)&&d.x<d.y?vW.x:vW.z); if(uEv.w<1.) band*=step(.42,fract(along*2.6+uTime*.12)); float inz=step(q,0.); float ht=uEv.w>=1.?(uEv.z>0.?.10:.18*step(.55,fract((vW.x+vW.z)*3.2))):0.; if(s==7) lit=mix(lit,ec*(.35+.9*sm*w),max(band*.95,inz*ht)); } }
  if(s==7&&uSel.z>0.){ vec2 d=abs(vW.xz-uSel.xy)-.47; float q=max(d.x,d.y); lit=mix(lit,vec3(.02),smoothstep(.035,.02,abs(q))); }
  lit=lit*.86; lit=(lit*(2.51*lit+.03))/(lit*(2.43*lit+.59)+.14)*1.02; vec3 col=pow(clamp(lit,0.,1.),vec3(1./2.2));
  float a=1.; if(s==8) a=1.; o=vec4(col*a,a);
  float z=distance(uEye,vW); float coc=clamp((abs(z-uFocus.x)-uFocus.y)/uFocus.z,0.,1.); oc=vec4(coc,0,0,1);
}`;
const VQ = `#version 300 es
out vec2 u; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); u=p*.5+.5; gl_Position=vec4(p,0,1); }`;
const FD = `#version 300 es
precision highp float; in vec2 u; out vec4 o; uniform sampler2D uC,uK; uniform vec2 uPx; uniform float uR;
void main(){ float k=texture(uK,u).r; vec4 c=texture(uC,u); vec4 a=c; float t=1.; float R=max(k,textureLod(uK,u,3.).r*.8)*uR; if(R>.6){ for(int i=1;i<30;i++){ float r=sqrt(float(i)/30.)*R, an=float(i)*2.39996; vec2 q=u+vec2(cos(an),sin(an))*r*uPx; float ks=texture(uK,q).r; float w=smoothstep(r-1.6,r+.4,ks*uR+ .2)+.02; w=max(w, k*.9*step(0.,ks-k+.12)); a+=texture(uC,q)*w; t+=w; } } o=a/t; }`;

export class Model {
  constructor(canvas) {
    this.cv = canvas; const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); if (!gl) throw new Error('no webgl2');
    this.pMain = this.prog(VS, FS); this.pDepth = this.prog(VS, FS_DEPTH); this.pDof = this.prog(VQ, FD);
    this.cam = { az: -0.42, el: 0.66, fov: 0.36, zoom: 1, tx: 0, ty: .1, tz: .1, focus: 3.2, range: 7, blur: 9, w: 4.1, d: 4.1, h: .9 };
    this.scale = 1; this.maxDpr = 2; this.dirty = 3; this.shadowDirty = true; this.speed = 1; this.table = hex('#c9d2d4'); this.ev = [0, 0, 0, 0]; this.sel = [0, 0, 0, 0]; this.time = 0;
    this.cur = new Int16Array(64).fill(-1); this.tgt = new Int16Array(64).fill(-1); this.phase = new Uint8Array(64); this.t = new Float32Array(64); this.plate = new Int8Array(64).fill(-1); this.flip = new Float32Array(64);
    this.build(); this.targets(); this.mats = new Float32Array(MAT.flat(2));
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); canvas.addEventListener('webglcontextrestored', () => location.reload());
  }
  prog(v, f) { const gl = this.gl, p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[a] = gl.getUniformLocation(p, a); } return { p, u }; }
  build() {
    const gl = this.gl, m = new Mesh(); this.piece = {};
    for (let o = 0; o < 2; o++) for (let t = 1; t < 5; t++) for (let l = 1; l < 6; l++) this.piece[o * 25 + (t - 1) * 5 + l - 1] = m.mark((q) => PIECES[t](q, o, l));
    this.plateM = m.mark((q) => q.box(-.425, 0, -.425, .425, .03, .425, 0, 3)); this.slab = m.mark((q) => q.box(-.445, 0, -.445, .445, .012, .445, 0));
    this.wire = m.mark((q) => { q.box(-.004, 0, -.004, .004, 9, .004, 4); q.cyl(0, 0, .03, 0, .05, 4, 12, .012); });
    const fr = (q, dash) => { const R = 2.44, y = .62, w = .035; for (let i = 0; i < 4; i++) { const n = dash ? 9 : 1; for (let k = 0; k < n; k++) { const a = -R - w + (2 * R + 2 * w) * k / n, b = a + (2 * R + 2 * w) / n * (dash ? .55 : 1), t = i & 1 ? R : -R; if (i < 2) q.box(a, y, t - w, b, y + w * 1.6, t + w, 0); else q.box(t - w, y, a, t + w, y + w * 1.6, b, 0); } } for (const a of [-R, R]) for (const b of [-R, R]) { q.cyl(a, b, .016, 0, y, 4, 8); q.cyl(a, b, .07, 0, .02, 4, 14); q.ball(a, y + .06, b, .055, 0, 12, 7); } }; this.frameA = m.mark((q) => fr(q, true)); this.frameB = m.mark((q) => fr(q, false));
    this.houses = []; let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; this.R = R;
    for (let k = 0; k < 24; k++) this.houses.push(m.mark((q) => { // existing low streets in plain card, denser where more people live
      const n = 2 + (k >> 2); const cells = [[-1, -1], [1, 1], [1, -1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]].slice(0, n + 1); q.box(-.44, 0, -.44, .44, .012, .44, 0, 0);
      for (const [a, b] of cells) { const x = a * .275 + (R() - .5) * .03, z = b * .275 + (R() - .5) * .03, w = .085 + R() * .03, d = .09 + R() * .03, h = .07 + R() * .06 + (k >> 3) * .04; q.box(x - w, .012, z - d, x + w, h, z + d, 0); const zz = z + d; for (let i = -1; i < 2; i += 2) q.box(x + i * w * .5 - .014, h * .45, zz, x + i * w * .5 + .014, h * .8, zz + .002, 1); if (R() < .72) q.gable(x - w, x + w, z - d, z + d, h, .05 + R() * .03, 3, 0, .008); else q.box(x - w * .5, h, z - d * .5, x + w * .5, h + .025, z + d * .5, 0); }
      if (n < 6) tree(q, .02, .012, .02, .04 + R() * .02); }));
    this.park = [0, 1, 2].map(() => m.mark((q) => { for (let i = 0; i < 13; i++) tree(q, (R() - .5) * .8, .0, (R() - .5) * .8, .045 + R() * .045); for (let i = 0; i < 3; i++) person(q, (R() - .5) * .7, 0, (R() - .5) * .7); }));
    this.water = m.mark((q) => { q.box(-.5, 0, -.5, .5, .006, .5, 5); q.box(-.03, .006, .1, .03, .03, .5, 2); for (const [x, z] of [[.2, -.2], [-.25, .05]]) { q.box(x - .02, .006, z - .06, x + .02, .03, z + .06, 2); q.box(x - .003, .03, z - .003, x + .003, .16, z + .003, 9); q.tri([[x, .15, z], [x, .04, z], [x, .04, z + .06]], [1, 0, 0], 2); q.tri([[x, .15, z], [x, .04, z + .06], [x, .04, z]], [-1, 0, 0], 2); } });
    this.static = m.mark((q) => {
      q.box(-5.7, -.16, -6.2, 5.7, 0, 4.55, 10, 7);
      for (let c = -2; c < 10; c++) for (let r = -3; r < 9; r++) { if (c >= 0 && c < 8 && r >= 0) continue; if (r > 7) continue; if (r === 8) continue; const x = c - 3.5 - (c < 0 ? .42 : 0), z = r - 3.5; if (Math.abs(x) > 5.6 || z < -6) continue; const far = r < 0 ? -r : 1, u = R();
        if (u < .1) { for (let i = 0; i < 8; i++) tree(q, x + (R() - .5) * .8, 0, z + (R() - .5) * .8, .05 + R() * .04); continue; }
        const h = .22 + R() * .4 + (far - 1) * .28 * R() + (R() < .12 && c >= 0 ? .7 : 0); fac(q, 2, x - .4, 0, z - .4, x + (u < .5 ? .4 : -.02), h, z + .4, .11); if (u >= .5) fac(q, 2, x + .06, 0, z - .4, x + .4, h * (.5 + R() * .4), z + (R() < .5 ? .4 : .05), .11); q.box(x - .2, h, z - .2, x - .02, h + .06, z + .05, 2); }
      for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) { if (R() < .42) tree(q, i - 4 + (R() < .5 ? -.0 : .0), 0, j - 3.5 + (R() - .5) * .6, .034 + R() * .014); if (R() < .30) tree(q, j - 3.5 + (R() - .5) * .6, 0, i - 4, .034 + R() * .014); }
      for (let i = 0; i < 210; i++) { const k = Math.floor(R() * 9) - 4, a = R() * 8 - 4, off = (R() < .5 ? -1 : 1) * (.052 + R() * .02); const c = R() < .82 ? 11 : 4; if (R() < .5) person(q, k + off, 0, a, c); else person(q, a, 0, k + off, c); }
    });
    this.tableM = m.mark((q) => { q.quad([[-40, -.16, -9.2], [-40, -.16, 40], [40, -.16, 40], [40, -.16, -9.2]], [0, 1, 0], 8); q.quad([[-40, -.5, -9.2], [40, -.5, -9.2], [40, -.16, -9.2], [-40, -.16, -9.2]], [0, 0, 1], 8); });
    const n = m.s.length / 4, buf = new ArrayBuffer(n * 16), F = new Float32Array(buf), B = new Int8Array(buf); for (let i = 0; i < n; i++) { F[i * 4] = m.a[i * 3]; F[i * 4 + 1] = m.a[i * 3 + 1]; F[i * 4 + 2] = m.a[i * 3 + 2]; for (let k = 0; k < 4; k++) B[i * 16 + 12 + k] = m.s[i * 4 + k]; } this.verts = n;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, false, 16, 12);
    this.ground(null);
  }
  ground(font) { // the printed base sheet: streets, kerbs, crossings, grid references
    const S = 2048, k = S / 12, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), P = (v) => (v + 6) * k; x.fillStyle = '#d5dad9'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#b4bcbd'; for (let i = -6; i <= 6; i++) { x.fillRect(P(i) - .035 * k, 0, .07 * k, S); x.fillRect(0, P(i) - .035 * k, S, .07 * k); } for (const i of [-4, 0, 4]) { x.fillRect(P(i) - .05 * k, 0, .1 * k, S); x.fillRect(0, P(i) - .05 * k, S, .1 * k); }
    x.strokeStyle = '#f4f6f5'; x.lineWidth = 1.6; x.setLineDash([9, 9]); for (const i of [-4, 0, 4]) { x.beginPath(); x.moveTo(P(i), 0); x.lineTo(P(i), S); x.moveTo(0, P(i)); x.lineTo(S, P(i)); x.stroke(); } x.setLineDash([]);
    x.fillStyle = '#d5dad9'; x.fillRect(P(-4) - .1 * k, P(4.06), 8.2 * k, .6 * k); x.fillStyle = '#c5cbcb'; x.fillRect(0, P(4.06), S, .7 * k); x.fillStyle = '#1b2326'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${.3 * k}px ${font || 'sans-serif'}`; for (let i = 0; i < 8; i++) x.fillText('ABCDEFGH'[i], P(i - 3.5), P(4.31));
    x.font = `800 ${.3 * k}px ${font || 'sans-serif'}`; for (let i = 0; i < 8; i++) { x.fillStyle = '#c5cbcb'; x.fillRect(P(-4.45), P(i - 4), .4 * k, k + 1); x.fillStyle = '#1b2326'; x.fillText(String(i + 1), P(-4.25), P(i - 3.5)); }
    const gl = this.gl; this.gTex ||= gl.createTexture(); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.gTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, 8); this.dirty = 2;
  }
  targets() {
    const gl = this.gl, S = this.SM = 2048; const tex = (unit, w, h, i, f, t, fl) => { const x = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, t, null); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, fl); return x; };
    this.tex = tex; this.smT = tex(0, S, S, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST); gl.bindTexture(gl.TEXTURE_2D, this.smT); this.smF = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.smT, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    this.cmp = gl.createSampler(); gl.samplerParameteri(this.cmp, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.samplerParameteri(this.cmp, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); gl.samplerParameteri(this.cmp, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.samplerParameteri(this.cmp, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.hT = tex(2, 512, 512, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); this.hF = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.hF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.hT, 0); const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 512, 512); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r);
    this.LVP = mul(ortho(7.6, 1, 26), look([LIGHT[0] * 13, LIGHT[1] * 13, LIGHT[2] * 13], [0, 0, -.6])); this.HVP = mul(ortho(7, .1, 20), look([0, 10, 0], [0, 0, 0], [0, 0, -1]));
  }
  size() { // attach render targets to the canvas size
    const gl = this.gl, dpr = Math.min(devicePixelRatio || 1, this.maxDpr) * this.scale; let w = Math.max(2, Math.round(this.cv.clientWidth * dpr)), h = Math.max(2, Math.round(this.cv.clientHeight * dpr)); if (this.force) [w, h] = this.force; if (this.w === w && this.h === h) return; this.w = this.cv.width = w; this.h = this.cv.height = h; this.dirty = 2;
    for (const k of ['cT', 'kT']) if (this[k]) gl.deleteTexture(this[k]); for (const k of ['rbC', 'rbK', 'rbD']) if (this[k]) gl.deleteRenderbuffer(this[k]); this.msF ||= gl.createFramebuffer(); this.rF ||= [gl.createFramebuffer(), gl.createFramebuffer()];
    this.cT = this.tex(4, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); this.kT = this.tex(5, w, h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    [this.cT, this.kT].forEach((t, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.rF[i]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); });
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), rb = (f, a) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, r); return r; }; gl.bindFramebuffer(gl.FRAMEBUFFER, this.msF); this.rbC = rb(gl.RGBA8, gl.COLOR_ATTACHMENT0); this.rbK = rb(gl.R8, gl.COLOR_ATTACHMENT1); this.rbD = rb(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT); this.fit();
  }
  fit() { const c = this.cam, a = this.w / this.h; const pts = []; for (const x of [-c.w, c.w]) for (const z of [-c.d, c.d]) for (const y of [0, c.h]) pts.push([x, y, z]); let lo = 4, hi = 80; for (let i = 0; i < 24; i++) { const d = (lo + hi) / 2, m = this.vp(d, a, c.fitAz ?? c.az); let ok = true; for (const p of pts) { const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; const X = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, Y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w; if (w < .1 || Math.abs(X) > (c.mx || .97) || Y > (c.top ?? .95) || Y < (c.bot ?? -.95)) { ok = false; break; } } if (ok) hi = d; else lo = d; } this.dist = hi; }
  vp(d, a, az = this.cam.az, sh = false) { const c = this.cam; const e = this.eye = [c.tx + Math.sin(az) * Math.cos(c.el) * d, c.ty + Math.sin(c.el) * d, c.tz + Math.cos(az) * Math.cos(c.el) * d]; const P = persp(c.fov, a, d * .2, d * 4); P[8] = -(sh ? c.sx || 0 : 0); P[9] = -(sh ? c.sy || 0 : 0); return mul(P, look(e, [c.tx, c.ty, c.tz])); }
  view(o) { Object.assign(this.cam, o); if (this.w) this.fit(); this.dirty = 2; }
  key(own, type, lev) { return own < 0 || !type ? -1 : own * 25 + (type - 1) * 5 + lev - 1; }
  city(lots) { this.lots = lots; this.shadowDirty = true; this.dirty = 2; } // ground and population, once a match
  set(l, own, type, lev, anim) { const k = this.key(own, type, lev); if (this.tgt[l] === k && (anim || this.cur[l] === k && !this.phase[l])) return; this.tgt[l] = k; if (!anim) { this.cur[l] = k; this.phase[l] = 0; this.plate[l] = own; this.flip[l] = 0; } else if (!this.phase[l]) { if (this.cur[l] >= 0) { this.phase[l] = 1; this.t[l] = 0; } else this.drop(l); } this.shadowDirty = true; this.dirty = 2; }
  drop(l) { this.cur[l] = this.tgt[l]; const o = this.cur[l] < 0 ? -1 : this.cur[l] / 25 | 0; if (o !== this.plate[l]) { this.flip[l] = this.plate[l] >= 0 ? 1 : 0; this.from = this.plate[l]; } this.plate[l] = o; this.phase[l] = this.cur[l] < 0 ? 0 : 2; this.t[l] = 0; }
  tick(dt) { let mv = false; for (let l = 0; l < 64; l++) { if (!this.phase[l]) continue; mv = true; this.t[l] += dt * this.speed / (this.phase[l] === 1 ? .38 : .95); if (this.t[l] >= 1) { if (this.phase[l] === 1) this.drop(l); else { this.phase[l] = 0; if (this.cur[l] !== this.tgt[l]) { this.phase[l] = 1; this.t[l] = 0; } } } } if (mv) { this.shadowDirty = true; this.dirty = Math.max(this.dirty, 1); } return mv; }
  lift(l) { const t = Math.min(1, this.t[l]); return this.phase[l] === 1 ? t * t * 2.6 : this.phase[l] === 2 ? 2.6 * Math.pow(1 - t, 2.4) : 0; }
  scene(u, main) {
    const gl = this.gl, D = (r, x, y, z, rot, o, sy = 1, fl = 0, sd = 0) => { gl.uniform4f(u.uI, x, y, z, rot); gl.uniform4f(u.uJ, o, sy, fl, sd); gl.drawArrays(gl.TRIANGLES, r[0], r[1]); };
    if (this.tray) { for (const p of this.tray) D(p.m, p.x, p.y, p.z, p.r || 0, p.o, p.sy || 1, 0, p.x); if (main) D(this.tableM, 0, .16, 3, this.cam.rot || 0, 2); return; }
    D(this.static, 0, 0, 0, 0, 2); if (main) D(this.tableM, 0, 0, 0, this.cam.rot || 0, 2); if (this.ev[3]) D(this.ev[3] < 1 ? this.frameA : this.frameB, this.ev[0], 0, this.ev[1], 0, 3);
    for (let l = 0; l < 64; l++) { const x = (l & 7) - 3.5, z = (l >> 3) - 3.5, g = this.lots?.[l].ground | 0, h = l * 7919 % 97 / 97; const k = this.cur[l], y = this.lift(l), clear = k >= 0 ? 1 - (this.phase[l] === 2 ? 1 - Math.min(1, this.t[l] * 2.2) : 0) : 0;
      if (g === 1) { D(this.water, x, 0, z, (l % 4) * 1.5708, 2); continue; } if (g === 2) { D(this.park[l % 3], x, 0, z, (l % 4) * 1.5708, 2); continue; }
      if (clear < 1) { const n = Math.max(0, Math.min(5, Math.floor(((this.lots?.[l].people || 20) - 12) / 9))); D(this.houses[n * 4 + (l * 5 + (l >> 3)) % 4], x, -.3 * clear, z, (l * 3 % 4) * 1.5708, 2, 1 - clear * .7); }
      if (this.plate[l] >= 0 && y > 0) D(this.plateM, x, 0, z, 0, this.plate[l]);
      if (k >= 0) { D(this.piece[k], x, y, z, 0, k / 25 | 0, 1, 0, h); if (y > .02) D(this.wire, x, y + this.top(k), z, 0, 2); } }
  }
  top(k) { const t = (k % 25) / 5 | 0, l = k % 5; return [[.42, .4, .6, .75, 1.0], [.4, .42, .5, .55, 1.0], [.6, .74, .88, 1.02, 1.2], [1.1, 1.55, 2.1, 2.95, 3.8]][t][l]; }
  render(force) {
    if (this.lost) return; const gl = this.gl; this.size(); if (!this.dirty && !force) return; this.dirty = Math.max(0, this.dirty - 1); gl.bindVertexArray(this.vao); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    if (this.shadowDirty) { this.shadowDirty = false; const d = this.pDepth; gl.useProgram(d.p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.smF); gl.viewport(0, 0, this.SM, this.SM); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(d.u.uVP, false, this.LVP); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); gl.disable(gl.CULL_FACE); this.scene(d.u, false); gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hF); gl.viewport(0, 0, 512, 512); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(d.u.uVP, false, this.HVP); this.scene(d.u, false); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.hT); gl.generateMipmap(gl.TEXTURE_2D); gl.enable(gl.CULL_FACE); }
    const { p, u } = this.pMain, c = this.cam, d = this.dist / c.zoom; const V = this.VP = this.vp(d, this.w / this.h, c.az, true); gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.msF); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.viewport(0, 0, this.w, this.h); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [1, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.uniformMatrix4fv(u.uVP, false, V); gl.uniformMatrix4fv(u.uLVP, false, this.LVP); { const g = this.ev[2] < 0 ? RED : YEL; for (let i = 0; i < 12; i++) if (i !== 4) this.mats.set(g, 108 + i * 3); } gl.uniform3fv(u.uMat, this.mats); gl.uniform1f(u.uPlain, this.tray ? 1 : 0); gl.uniform3fv(u.uEye, this.eye); gl.uniform3fv(u.uSun, LIGHT); gl.uniform3fv(u.uTable, this.table); gl.uniform4f(u.uFocus, d + (c.fo || 0), c.focus, c.range, 0); gl.uniform4fv(u.uEv, this.ev); gl.uniform4fv(u.uSel, this.sel); gl.uniform1f(u.uTime, this.time);
    const bind = (i, t, n) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(n, i); }; bind(0, this.smT, u.uSM); gl.bindSampler(0, this.cmp); bind(1, this.smT, u.uSR); bind(2, this.hT, u.uH); bind(3, this.gTex, u.uG); this.scene(u, true); gl.bindSampler(0, null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msF); for (let i = 0; i < 2; i++) { gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.rF[i]); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST); const q = this.pDof; gl.useProgram(q.p); bind(4, this.cT, q.u.uC); bind(5, this.kT, q.u.uK); gl.generateMipmap(gl.TEXTURE_2D); gl.uniform2f(q.u.uPx, 1 / this.w, 1 / this.h); gl.uniform1f(q.u.uR, c.blur * this.w / this.cv.clientWidth); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST);
  }
  snap(o, w, h, out) { // photograph the key tray for one owner into a plain canvas
    const keep = { cam: { ...this.cam }, tray: this.tray, ev: this.ev, table: this.table }; this.force = [Math.round(w), Math.round(h)]; this.ev = [0, 0, 0, 0]; this.table = hex('#d5dbdc'); this.tray = []; for (let t = 1; t < 5; t++) for (let l = 1; l < 6; l++) this.tray.push({ m: this.piece[o * 25 + (t - 1) * 5 + l - 1], x: (l - 3) * 1.16, y: 0, z: [0, -1.05, .35, 1.65, -2.75][t], o });
    Object.assign(this.cam, { az: -.32, el: .56, fov: .22, rot: -.32, w: 2.75, d: 2.4, h: 3.6, top: .98, bot: -.9, mx: .97, sx: 0, sy: 0, tx: 0, ty: .75, tz: -.4, focus: 9, zoom: 1 }); this.w = 0; this.shadowDirty = true; this.render(true); out.width = this.force[0]; out.height = this.force[1]; out.getContext('2d').drawImage(this.cv, 0, 0);
    this.force = null; Object.assign(this.cam, keep.cam); this.tray = keep.tray; this.ev = keep.ev; this.table = keep.table; this.w = 0; this.shadowDirty = true; this.dirty = 3; }
  podium(mix) { const max = Math.max(...mix); this.table = hex('#93a7b2'); this.ev = [0, 0, 0, 0]; this.tray = []; this.pl ||= this.plateM; mix.forEach((v, i) => { const x = (i - 1.5) * 1.12, y = v / max * 1.25 + .02; this.tray.push({ m: this.piece[25 + i * 5 + 2], x, y, z: 0, o: 1, base: 0 }, { m: this.plateM, x, y: 0, z: 0, o: 2, sy: y / .03 }); }); this.shadowDirty = true; this.view({ rot: -.26, az: -.26, el: .34, fov: .24, w: 2.3, d: .55, h: 2.3, top: .94, bot: -.72, mx: .95, tx: 0, sx: 0, sy: 0, ty: .9, tz: 0, focus: 3, range: 8, blur: 7, zoom: 1 }); }
  pick(px, py) { // screen point to lot
    const V = this.VP, x = px * 2 - 1, y = 1 - py * 2; let best = -1, bd = 9; for (let l = 0; l < 64; l++) { const k = this.cur[l], h = k >= 0 ? this.top(k) * .4 : .05, p = [(l & 7) - 3.5, h, (l >> 3) - 3.5]; const w = V[3] * p[0] + V[7] * p[1] + V[11] * p[2] + V[15], X = (V[0] * p[0] + V[4] * p[1] + V[8] * p[2] + V[12]) / w, Y = (V[1] * p[0] + V[5] * p[1] + V[9] * p[2] + V[13]) / w; const d = Math.hypot((X - x) * this.w / this.h, Y - y); if (d < bd) { bd = d; best = l; } } return bd < .16 ? best : -1; }
  project(x, y, z) { const V = this.VP, w = V[3] * x + V[7] * y + V[11] * z + V[15]; return [((V[0] * x + V[4] * y + V[8] * z + V[12]) / w + 1) / 2, (1 - (V[1] * x + V[5] * y + V[9] * z + V[13]) / w) / 2]; }
}
