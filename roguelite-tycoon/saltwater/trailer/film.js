// The Saltwater trailer: draw(t) sets the picture for any second t. 1080 x 1920, 34 seconds, 120 beats a minute.
const K='#0F3A40',W='#FFF7EA',Y='#FFC24B',C='#EF5B3F',T='#1E8C8A';
const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),ease=x=>{x=cl(x);return x*x*(3-2*x)},mix=(a,b,x)=>a+(b-a)*x,spring=x=>x<=0?0:1-Math.exp(-6.5*x)*Math.cos(11*x),rnd=i=>{const x=Math.sin(i*127.1+311.7)*43758.5453;return x-Math.floor(x)};
const inner=s=>s.replace(/^<svg[^>]*>|<\/svg>$/g,'');
const L=[];const scenes={};let cur;
const scene=(id,from,to,cam)=>{cur=scenes[id]={id,from,to,cam,items:[]}};
const add=(svg,fn)=>{cur.items.push({svg,fn})};
/** A drawing standing at cx, base. fn gives {pop,rot,dx,dy,sx,sy} at time t. */
const at=(id,cx,base,s,fn=()=>({}),r0=0)=>add(inner(Art.pic(id)),t=>{const o=fn(t),p=o.pop===undefined?1:o.pop;return `translate(${cx+(o.dx||0)} ${base+(o.dy||0)}) rotate(${r0+(o.rot||0)}) scale(${s/96*p*(o.sx||1)} ${s/96*p*(o.sy||1)}) translate(-48 -89)`});
const bob=(a,f,r=0,ph=0)=>t=>({dy:Math.sin(t*f+ph)*a,rot:Math.sin(t*f*.8+ph+1)*r}),jig=(f=6.283,a=.035,ph=0)=>t=>{const s=Math.sin(t*f*2+ph)*a;return{sx:1-s,sy:1+s}},join=(...F)=>t=>Object.assign({},...F.map(f=>f(t))),popAt=t0=>t=>({pop:spring(t-t0)});
const wave=(y,f,a=16,w=180,o=0,dx=40,sp=1)=>{let d=`M${-w*4+o},${y}q${w/2},${-a*2} ${w},0`;for(let i=0;i<16;i++)d+=`t${w},0`;add(`<path d="${d}V${y+1600}H${-w*4+o}z" fill="${f}"/>`,t=>`translate(${Math.sin(t*sp+o)*dx} ${Math.sin(t*sp*1.7+o)*7})`)};
const still=s=>add(s,()=>''),hill=(d,f)=>still(`<path d="${d}" fill="${f}"/>`),bands=L=>still(L.map(([y,f],i)=>`<rect x="-200" y="${i?y:-300}" width="1500" height="2400" fill="${f}"/>`).join(''));
const cloudD=(x,y,s)=>`M${x},${y}h${200*s}a${45*s},${45*s} 0 0 0 ${-10*s},${-85*s}a${65*s},${65*s} 0 0 0 ${-120*s},${-25*s}a${55*s},${55*s} 0 0 0 ${-70*s},${110*s}z`,cloud=(x,y,s,f=W,o=1,v=14)=>add(`<path d="${cloudD(x,y,s)}" fill="${f}" opacity="${o}"/>`,t=>`translate(${(t%40)*v-v*8} ${Math.sin(t*.9+x)*5})`);
const circ=(x,y,r,f,o=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" opacity="${o}"/>`;
const sun=(x,y,r)=>{add(circ(0,0,r*1.36,'#FFF1D2'),t=>`translate(${x} ${y}) scale(${1+Math.sin(t*3.14)*.025})`);still(circ(x,y,r,Y))};
const coin=(txt,x,y,t0)=>add(`<rect x="-82" y="-42" width="164" height="78" rx="39" fill="${Y}"/><text y="16" text-anchor="middle" class="t" font-size="52" fill="${K}">${txt}</text>`,t=>{const q=(t-t0)/.95;return q<0||q>1?'scale(0)':`translate(${x} ${y-150*ease(q)}) scale(${spring((t-t0)*2)*(q>.75?(1-q)*4:1)})`});
const zoomAt=(z,x,y)=>{x=cl(x,540/z,1080-540/z);y=cl(y,960/z,1920-960/z);return `translate(540 960) scale(${z}) translate(${-x} ${-y})`};

// 1. The Shore, one cart, then everybody
scene('shore',0,6.3,t=>{const e=ease((t-1.7)/3.6);return zoomAt(mix(1.75,1.01,e),mix(470,540,e),mix(1560,960,e))});
bands([[0,'#FFAE86'],[210,'#FFBE96'],[430,'#FFD2A1'],[640,'#FFE3C2']]);sun(800,560,125);cloud(60,430,1);cloud(560,250,.7,W,.85,22);
wave(760,'#A6E3D6',12,170,0,30,1.1);at('ferry',250,850,330,t=>({pop:spring(t-4.5),...bob(7,2,1.5)(t),dx:-90*(1-ease((t-4.5)/1.6))}));wave(842,'#7FD0C6',14,200,60,40,1);at('power',880,960,330,popAt(4.75));at('arcade',480,985,360,popAt(4));wave(965,'#55B8B3',14,190,20,46,1.2);at('bumper',190,1090,280,t=>({pop:spring(t-3.75),...bob(9,3,4)(t)}));wave(1078,'#2F9C99',14,210,90,50,1);
hill('M-200,1190Q300,1120 620,1165T1280,1130V2121H-200z','#FFF1DC');hill('M-200,1215Q300,1145 620,1190T1280,1155V2121H-200z','#FFD9AE');
at('hotel',860,1390,420,popAt(4.25));at('surf',560,1370,270,popAt(3.5));at('cards',235,1405,270,popAt(2));at('tacos',820,1660,360,join(popAt(3),jig(6.283,.02)));at('bikes',190,1640,280,popAt(2.5));
hill('M-200,1640Q420,1560 1280,1700V2121H-200z','#FFC890');at('pops',470,1830,560,t=>{const f=t<.55?1-ease(t/.55):0,h=t>.55?Math.abs(Math.sin((t-.55)*6.283))*Math.exp(-(t-.55)*1.1)*46:0;return{dy:-900*f*f-h,...(t>.55?jig(6.283,.022)(t):{})}});
coin('+$1',470,1270,1);coin('+$1',470,1270,1.5);coin('+$60',330,1130,2.6);coin('+$540',290,1360,3.2);coin('+$4,320',820,1300,3.7);

// Phone scenes share a stage
const phone=(id,from,to,g0,parts)=>{scene(id,from,to,()=>'');bands([[0,'#FF9C82'],[420,'#FFAE86'],[840,'#FFC08A'],[1260,'#FFD2A1']]);sun(870,700,170);cloud(-40,620,1.3,W,.8);wave(1560,'#A6E3D6',16,200,0,40,1);wave(1680,'#55B8B3',16,190,40,50,1.2);wave(1800,'#1E8C8A',14,210,90,40,.9);
 const inT=t=>`translate(540 ${1130+1300*(1-spring((t-from-.05)*.95))**1}) rotate(${Math.sin((t-from)*1.2)*1.2})`;add(`<rect x="-338" y="-590" width="676" height="1180" rx="76" fill="${K}"/><clipPath id="cp${id}"><rect x="-314" y="-566" width="628" height="1132" rx="56"/></clipPath><image id="im${id}" x="-314" y="-566" width="628" height="1132" preserveAspectRatio="xMidYMin slice" clip-path="url(#cp${id})"/>`,inT);cur.film={id,parts};};
phone('tap',5.7,10.3,0,[[5.7,0],[7.55,3.75]]);
[[3,150,900],[5,930,1010],[6,165,1330],[0,920,1420]].forEach(([n,x,y],i)=>add(`<clipPath id="fc${i}"><circle r="104"/></clipPath><circle r="116" fill="${W}"/><g clip-path="url(#fc${i})"><g transform="translate(-104 -104) scale(2.6)">${inner(Art.face(n))}</g></g>`,t=>`translate(${x} ${y+Math.sin(t*4+i)*8}) rotate(${Math.sin(t*3.1+i)*5}) scale(${spring(t-8-i*.25)})`));

// 3. The Deep: sink
scene('deep',9.7,15.4,t=>zoomAt(1.34,mix(620,480,ease((t-10)/5)),mix(560,1500,ease((t-10.3)/4.6))));
bands([[0,'#A6E3D6'],[260,'#7FD0C6'],[560,'#55B8B3'],[880,'#2A8C8C'],[1200,'#17686D'],[1520,'#0F4A55']]);[[120,-40,260],[420,-60,300],[760,-40,240]].forEach(([x,y,w],i)=>add(`<path d="M${x},${y}h${w*.5}l${w*.9},1100h${-w}z" fill="#fff" opacity=".13"/>`,t=>`translate(${Math.sin(t*.8+i*2)*50} 0)`));
at('whale',690,560,600,t=>({dy:Math.sin(t*2)*18,rot:Math.sin(t*2-.8)*3,dx:-(t-12)*22}));at('sub',250,850,400,t=>({dx:(t-12.2)*95,dy:Math.sin(t*3)*8,rot:-3+Math.sin(t*2)*2}));at('bubble',860,1000,280,t=>({...jig(6.283,.03)(t),rot:Math.sin(t*3)*4}));
for(let i=0;i<34;i++)add(circ(0,0,6+rnd(i)*15,'#fff',.55),t=>{const v=130+rnd(i+50)*170,y=1950-((t*v+rnd(i+9)*2100)%2100);return `translate(${rnd(i+20)*1080+Math.sin(t*2.4+i)*18} ${y})`});
const weed=(x,y,h,f)=>add(`<path d="M0,0q-40,${-h*.25} 0,${-h*.5}t0,${-h*.5}" stroke="${f}" stroke-width="26" stroke-linecap="round" fill="none"/>`,t=>`translate(${x} ${y}) skewX(${Math.sin(t*1.8+x)*7})`);
weed(60,1330,330,'#5DAE6B');weed(1010,1350,380,'#3F8A52');hill('M-200,1290Q260,1200 560,1270T1280,1230V2121H-200z','#1E7F80');at('reef',240,1400,380,jig(3.14,.012));at('wreck',800,1420,460,t=>({rot:Math.sin(t*1.5)*2}));hill('M-200,1470Q340,1390 700,1470T1280,1440V2121H-200z','#13525D');at('clam',200,1640,300,t=>({sy:1+Math.max(0,Math.sin(t*6.283))*.12}));at('pearl',540,1650,310);at('eel',870,1660,330,t=>({rot:Math.sin(t*5)*5,sx:1+Math.sin(t*9)*.04}));hill('M-200,1700Q400,1640 1280,1710V2121H-200z','#0D3441');at('vent',620,1890,340,jig(6.283,.03));at('kelp',220,1880,280,t=>({rot:Math.sin(t*2)*3}));

// 4. The Sky: rise
scene('sky',14.9,20.4,t=>zoomAt(1.34,mix(420,620,ease((t-15)/5)),mix(1420,560,ease((t-15.2)/4.4))));
bands([[0,'#1C5E79'],[230,'#3E8FAB'],[480,'#86C6DA'],[800,'#AEDCE8'],[1120,'#FFCDB8'],[1420,'#FFE0C7']]);
[[90,90],[300,170],[520,70],[730,190],[960,110],[190,290],[860,330],[420,300],[640,40]].forEach(([x,y],i)=>add(`<path d="M0,-24l7,17l17,7l-17,7l-7,17l-7,-17l-17,-7l17,-7z" fill="${i%2?Y:W}"/>`,t=>`translate(${x} ${y}) scale(${.75+Math.sin(t*5+i*1.7)*.4})`));
at('star',800,520,430,bob(10,2.2,3));cloud(-40,560,1.5,W,.7,20);at('ship',360,840,620,t=>({dx:(t-18)*60,dy:Math.sin(t*1.6)*12,rot:Math.sin(t*1.3)*1.5}));cloud(650,900,1.6,W,.9,10);at('bolt',880,900,300,t=>{const f=[16.5,18].some(a=>t>a&&t<a+.35);return{sx:f?1.18:1,sy:f?1.18:1,rot:f?Math.sin(t*60)*4:0}});
at('balloon',800,1330,480,t=>({dy:-(t-17)*45,rot:Math.sin(t*1.7)*3}));cloud(-60,1230,1.7,W,1,12);at('rain',210,1200,300,jig(6.283,.02));at('gull',330,1450,300,t=>({dx:(t-16.4)*250,dy:Math.sin(t*9)*22,sy:1+Math.sin(t*18)*.08}));cloud(600,1500,1.9,W,1,-10);at('wash',860,1480,310,jig(6.283,.02));cloud(-120,1800,2.4,W,1,16);at('kite',250,1740,340,t=>({rot:Math.sin(t*3)*9,dx:Math.sin(t*1.5)*30,dy:Math.sin(t*2.2)*20}));cloud(380,1880,2.8,W,1,-12);

// 5. The Volcano: rumble, then boom at 22
const B=22;scene('fire',19.9,26.4,t=>{const r=t<B?ease((t-20.2)/1.8)*9:26*Math.exp(-(t-B)*1.5),z=t<B?mix(1.02,1.28,ease((t-20)/2)):mix(1.28,1.03,ease((t-B)/1.1));const x=Math.sin(t*71)*r,y=Math.cos(t*83)*r;return `translate(${x} ${y}) `+zoomAt(Math.max(z,1.04),540,mix(760,900,ease((t-B)/1.1)))});
bands([[0,'#4D2A28'],[260,'#8A4634'],[520,'#DE8A62'],[820,'#F0B183']]);add(`<circle r="300" fill="#FF8A3D"/>`,t=>`translate(540 430) scale(${t<B?.25+Math.sin(t*20)*.03:Math.min(7,.4+(t-B)*16)})`);cur.items[cur.items.length-1].op=t=>t<B?.35:cl(.9-(t-B)*1.1);cloud(60,240,1.1,'#6B342B');cloud(660,190,1.2,'#6B342B');
for(let i=0;i<70;i++){const a=-Math.PI/2+(rnd(i)-.5)*1.9,v=700+rnd(i+30)*1150,s=B+(i<34?rnd(i+7)*.18:.3+rnd(i+7)*3);add(circ(0,0,16+rnd(i+70)*44,[C,Y,C,'#FF8A3D',W][i%5]),t=>{const q=t-s;return q<0||q>2.6?'scale(0)':`translate(${540+Math.cos(a)*v*q} ${470+Math.sin(a)*v*q+900*q*q})`})}
hill('M-60,1420L400,480H680L1140,1420z','#6B342B');hill('M540,480H680L1140,1420H700z','#4D2A28');
still('<clipPath id="flow"><rect id="flowr" x="0" y="380" width="1080" height="200"/></clipPath><g clip-path="url(#flow)"><path d="M380,520L420,440H660L700,520Q660,600 630,560T560,640T490,580T420,590z" fill="#EF5B3F"/><path d="M500,560H590L640,900L560,1180L610,1440H450L500,1180L540,900z" fill="#EF5B3F"/><path d="M530,600H565L600,900L530,1180L560,1440H490L530,1180L565,900z" fill="#FFC24B"/></g>');
at('dragon',220,760,400,t=>t<B?{rot:Math.sin(t*50)*1.2}:{dy:-Math.abs(Math.sin((t-B)*6.283))*90,rot:-8+Math.sin((t-B)*6.283)*9});at('cable',850,960,400,t=>({rot:Math.sin(t*3.1)*(t<B?2:9*Math.exp(-(t-B)*.4))}));
hill('M-200,1300Q260,1210 560,1300T1280,1240V2121H-200z','#3F8A52');const tree=(x,y,s)=>add(`<rect x="-9" y="-90" width="18" height="95" rx="6" fill="#8A4A2E"/>`+[0,1,2].map(i=>`<path d="M${-(80-i*16)},${-(60+i*50)}L0,${-(150+i*50)}L${80-i*16},${-(60+i*50)}z" fill="${i%2?'#5DAE6B':'#3F8A52'}"/>`).join(''),t=>`translate(${x} ${y}) scale(${s}) skewX(${t<B?Math.sin(t*40)*1.5:Math.sin((t-B)*8)*12*Math.exp(-(t-B)*.9)})`);tree(90,1330,1.2);tree(990,1300,1.3);
const rattle=ph=>t=>t<B?{rot:Math.sin(t*47+ph)*ease((t-20.2)/1.8)*3}:{dy:-Math.abs(Math.sin((t-B)*6.283+ph*.3))*46*Math.exp(-(t-B)*.35),rot:Math.sin((t-B)*6.283+ph)*4};
at('gems',310,1470,370,rattle(1));at('glass',770,1470,360,rattle(2));hill('M-200,1530Q400,1450 1280,1540V2121H-200z','#5DAE6B');at('spring',240,1700,330,rattle(3));at('pots',860,1700,320,rattle(4));hill('M-200,1740Q500,1670 1280,1750V2121H-200z','#93C47A');at('grill',560,1800,360,rattle(5));at('coco',200,1895,280,rattle(6));
add(`<rect x="-300" y="-300" width="1700" height="2600" fill="${W}"/>`,()=>'');cur.items[cur.items.length-1].op=t=>t<B?0:cl(1-(t-B)*5);

// 6. Playing it, 7. The name
phone('away',25.8,29.4,0,[[25.8,7.75]]);
['heart','ship','whale','pops'].forEach((id,i)=>at(id,[150,935,160,925][i],[960,1080,1450,1560][i],250,t=>({pop:spring(t-26.4-i*.25),...bob(9,3.4,5,i)(t)})));
scene('title',28.9,34.1,t=>zoomAt(mix(1.06,1,ease((t-29)/4)),540,960));
bands([[0,'#FF9C82'],[380,'#FFAE86'],[760,'#FFC08A'],[1080,'#FFD2A1']]);add(circ(0,0,215,'#FFF1D2')+circ(0,0,160,Y),t=>`translate(540 ${mix(1250,560,spring((t-29.1)*.7))}) scale(${1+Math.sin(t*3.14)*.02})`);cloud(-270,330,.9);cloud(430,230,.7,W,.85);
[...'Saltwater'].forEach((c,i)=>add(`<text text-anchor="middle" class="t" font-size="212" fill="${K}">${c}</text>`,t=>`translate(${LET[i]} ${1010-Math.sin(cl((t-31)*1.6-i*.12)*3.14)*26}) scale(${spring(t-29.5-i*.07)})`));
add(`<text text-anchor="middle" class="t" font-size="56" fill="${K}">One ice pop cart. Four worlds.</text>`,t=>`translate(540 1105) scale(${spring(t-30.5)})`);
wave(1290,'#A6E3D6',16,200,0,40,1);at('ferry',820,1420,300,t=>({...bob(7,2,2)(t),dx:(t-31)*-22}));wave(1410,'#55B8B3',16,190,40,46,1.1);hill('M-200,1560Q420,1480 1280,1580V2121H-200z','#FFF1DC');hill('M-200,1585Q420,1505 1280,1605V2121H-200z','#FFD9AE');at('pops',300,1830,420,t=>({pop:spring(t-30),...jig(6.283,.025)(t)}));
add(`<rect x="-215" y="-60" width="430" height="120" rx="60" fill="#A5301A"/><rect x="-215" y="-68" width="430" height="120" rx="60" fill="${C}"/><text y="12" text-anchor="middle" class="t" font-size="56" fill="#2B0A03">Play it free</text>`,t=>`translate(770 1720) scale(${spring(t-31)*(1+Math.max(0,Math.sin((t-31)*6.283))*.045)})`);

const CAP=[[.75,1.95,['One ice pop cart.']],[2.1,5.6,['Grow it into','a whole coast.']],[6.1,6.95,['Tap.']],[7,7.85,['Buy.']],[7.95,9.8,['Hire a crew.']],[10.6,14.6,['Go deeper.']],[15.6,19.6,['Go higher.']],[20.3,21.9,['And when','it’s ready…']],[22.25,25.6,['let it BLOW!']],[26.3,28.8,['It keeps earning','while you’re away.']]];
// Wipes: a band of water, cloud, lava or sand crosses the screen. [start, colour, colour, direction up 1 or down -1]
const WIPE=[[5.7,'#FFD9AE','#FFF1DC',1],[9.7,T,'#7FD0C6',1],[14.9,W,'#FFE0C7',-1],[19.9,'#6B342B','#8A4634',1],[25.8,'#FFC08A','#FFF1D2',-1],[28.9,'#FF9C82','#FFF1DC',1]];
let LET=[],FR={};
async function init(){await document.fonts.load('800 212px Gabarito');const x=document.createElement('canvas').getContext('2d');x.font='800 212px Gabarito';const w=[...'Saltwater'].map((c,i)=>x.measureText('Saltwater'.slice(0,i+1)).width-6*i),tot=w[8];LET=[...'Saltwater'].map((c,i)=>540-tot/2+w[i]-x.measureText(c).width/2);
 const edge=(y,f,s)=>{let d=`M-300,${y}q90,${-40*s} 180,0`;for(let i=0;i<9;i++)d+='t180,0';return d};
 let h='';for(const k in scenes){const s=scenes[k];h+=`<g id="s-${k}"><g class="cam">${s.items.map(i=>`<g>${i.svg}</g>`).join('')}</g></g>`}
 h+=WIPE.map((w,i)=>`<g id="w${i}"><path d="${edge(-60,0,1)}V2260${edge(2260,0,1).replace(/^M-300,2260/,'H1320M-300,2260')}V-60z" fill="${w[2]}"/><path d="${edge(0,0,1)}V2200H-300z" fill="${w[1]}"/><path d="${edge(2200,0,1)}V2100H-300z" fill="${w[1]}"/></g>`).join('');
 h+=CAP.map((c,i)=>{const fs=c[2].length>1?84:c[2][0].length<7?150:96,lh=fs*1.08;return `<g id="c${i}">${c[2].map((q,j)=>{x.font=`800 ${fs}px Gabarito`;const W2=x.measureText(q).width+fs*.9;return `<rect x="${-W2/2}" y="${j*lh*1.12-fs*.72}" width="${W2}" height="${fs*1.3}" rx="${fs*.42}" fill="${K}"/>`}).join('')}${c[2].map((q,j)=>`<text y="${j*lh*1.12+fs*.27}" text-anchor="middle" class="t" font-size="${fs}" fill="${W}">${q}</text>`).join('')}</g>`}).join('');
 document.querySelector('svg').innerHTML=h;for(const k in scenes){const s=scenes[k],g=document.getElementById('s-'+k);s.el=g;s.camEl=g.firstChild;[...g.firstChild.children].forEach((e,i)=>s.items[i].el=e)}}
async function draw(t){
 for(const k in scenes){const s=scenes[k],n=WIPE.find(w=>w[0]===s.from),a=s.from+(n?.3:0),nx=WIPE.find(w=>w[0]>s.from),b=nx?nx[0]+.3:99,on=t>=a&&t<b||k==='title'&&t>=a;s.el.style.display=on?'':'none';if(!on)continue;s.camEl.setAttribute('transform',s.cam(t));for(const i of s.items){i.el.setAttribute('transform',i.fn(t));if(i.op)i.el.setAttribute('opacity',i.op(t))}
  if(s.film){const p=s.film.parts.filter(p=>t>=p[0]).pop()||s.film.parts[0],n=cl(Math.floor((p[1]+Math.max(0,t-p[0]))*30)+1,1,FRAMES),im=document.getElementById('im'+k),u=`gp/${String(n).padStart(4,'0')}.jpg`;if(im.getAttribute('href')!==u){im.setAttribute('href',u);const q=new Image();q.src=u;await q.decode();await im.decode?.()}}
  if(k==='fire')document.getElementById('flowr').setAttribute('height',t<B?70:Math.min(1200,70+(t-B)*900));if(k==='shore'){s.el.querySelectorAll('.spin').forEach((e,i)=>e.setAttribute('transform',`rotate(${i*120+15+t*150} 48.5 32) translate(0 4) scale(1 .9)`))}}
 WIPE.forEach((w,i)=>{const q=(t-w[0])/.62,g=document.getElementById('w'+i);g.style.display=q<=0||q>=1?'none':'';const e=q*(1+.0),y=w[3]>0?mix(2050,-2350,e):mix(-2350,2050,e);g.setAttribute('transform',`translate(${Math.sin(t*6)*40} ${y})`)});
 CAP.forEach((c,i)=>{const g=document.getElementById('c'+i),on=t>=c[0]&&t<c[1];g.style.display=on?'':'none';if(on)g.setAttribute('transform',`translate(540 ${c[2].length>1?250:285}) rotate(${(i%2?1.4:-1.4)}) scale(${spring((t-c[0])*1.15)*(1-ease((t-c[1]+.14)/.14))})`)});
}
