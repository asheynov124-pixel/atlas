import numpy as np, wave
R=44100; N=int(34*R); L=np.zeros(N+R*4); Rr=np.zeros(N+R*4); g=np.random.default_rng(7)
def put(x,t,v=1,pan=0):
    i=int(t*R)
    if i<0 or i>=N: return
    n=min(len(x),len(L)-i); L[i:i+n]+=x[:n]*v*min(1,1-pan); Rr[i:i+n]+=x[:n]*v*min(1,1+pan)
tt=lambda d:np.arange(int(d*R))/R
hz=lambda m:440*2**((m-69)/12)
def lp(x,f):  # gentle one-pole, twice, through the spectrum
    X=np.fft.rfft(x); F=np.fft.rfftfreq(len(x),1/R); return np.fft.irfft(X/(1+(F/f)**2),len(x))
def hp(x,f):
    X=np.fft.rfft(x); F=np.fft.rfftfreq(len(x),1/R); return np.fft.irfft(X*(F/f)**2/(1+(F/f)**2),len(x))
def uke(m,d=1.1):
    f=hz(m); t=tt(d); y=sum(np.sin(2*np.pi*f*k*t*(1+.0003*k*k)+k)*np.exp(-t*(3+1.7*k))/k**1.25 for k in range(1,9)); y[:60]*=np.linspace(0,1,60); return y*.5
def mar(m,d=.7):
    f=hz(m); t=tt(d); return (np.sin(2*np.pi*f*t)*np.exp(-t*6)+.35*np.sin(2*np.pi*f*3.93*t)*np.exp(-t*18)+.12*np.sin(2*np.pi*f*9.2*t)*np.exp(-t*40))*np.minimum(1,t*600)
def bas(m,d=.42):
    f=hz(m); t=tt(d); return np.tanh(1.6*(np.sin(2*np.pi*f*t)+.3*np.sin(4*np.pi*f*t)))*np.exp(-t*3.2)*np.minimum(1,t*200)*np.minimum(1,(d-t)*60)
def pad(ms,d):
    t=tt(d); e=np.minimum(1,t/.5)*np.minimum(1,(d-t)/.5); return sum(np.sin(2*np.pi*hz(m)*t*(1+.002*k))+.25*np.sin(4*np.pi*hz(m)*t) for m in ms for k in(-1,1))*e*.12
kt=tt(.3); kick=np.sin(2*np.pi*(48*kt+22*(1-np.exp(-kt*28))/1.6))*np.exp(-kt*13)
clap=hp(g.normal(size=int(.16*R)),1300)*np.exp(-tt(.16)*32); shk=hp(g.normal(size=int(.07*R)),6000)*np.exp(-tt(.07)*60); 
CH={'C':(48,[60,64,67,72]),'G':(43,[59,62,67,71]),'A':(45,[60,64,69,72]),'F':(41,[60,65,69,72])}
prog=['C','G','A','F','C','G','F','C','A','F','C','G','F','G','C','C','C']  # one bar of two seconds each
MEL=[[72,None,76,79,None,76,79,None],[74,None,79,83,None,79,74,None],[76,None,72,76,81,None,79,76],[77,None,81,84,None,81,79,None]]
for b,c in enumerate(prog):
    t0=b*2; root,ch=CH[c]
    for e in range(8):
        t=t0+e*.25; sw=.035 if e%2 else 0
        quiet=t<2; deep=10<=t<15; sky=15<=t<20; hush=20<=t<22; end=t>=32
        if end: continue
        if not hush and (not quiet or e%4==0) and e not in(1,4) :
            for j,m in enumerate(ch): put(lp(uke(m),900) if deep else uke(m),t+sw+j*(.011 if e%2==0 else .006),.12 if not sky else .1,-.25+.12*j)
        if not quiet and not hush and e in(0,3,4,6): put(bas(root+(7 if e==6 else 0)),t+sw*0,.34 if not sky else .2)
        if not hush and not quiet:
            n=MEL[b%4][e] if c!='C' or b%4==0 else [72,None,76,79,84,None,79,76][e]
            if c=='G': n=MEL[1][e]
            if c=='F': n=MEL[3][e]
            if n: put(lp(mar(n-(12 if deep else 0)),1500) if deep else mar(n+(12 if sky else 0)),t+sw,.2 if not deep else .3,.25)
        full=2<=t<10 or 22<=t<32
        if full:
            if e in(0,4) : put(kick,t,.62)
            if e in(2,6): put(clap,t,.13,.1)
            put(shk,t+sw,.055 if e%2 else .035,-.3)
        if deep and e in(0,4): put(lp(kick,200),t,.28)
        if sky and e in(2,6): put(shk,t,.05)
for b in range(5,8): put(lp(pad([x-12 for x in CH[prog[b]][1][:3]],2.4),700),b*2-.1,.8)
for b in (7,8,9): put(pad(CH[prog[b]][1][:3],2.4),b*2-.1+(1 if b==7 else 0),.5)
for j,m in enumerate([60,64,67,72,76,79,84]): put(uke(m,2.6),32+j*.035,.17); put(mar(m+12,1.4),32+j*.035,.1)
put(bas(36,1.6),32,.4); put(kick,32,.6)
# sounds
def sweep(d,a,b): t=tt(d); f=a*(b/a)**(t/d); return np.sin(2*np.pi*np.cumsum(f)/R)
pop=sweep(.11,300,900)*np.exp(-tt(.11)*22)
def noise(d,f,at,rel):
    t=tt(d); return lp(g.normal(size=len(t)),f)*np.minimum(1,t/at)*np.minimum(1,(d-t)/rel)
for i,t in enumerate([.55,2,2.5,3,3.5,3.75,4,4.25,4.5,4.75,8,8.25,8.5,8.75,26.4,26.65,26.9,27.15,30,31]): put(pop,t,.26,(-1)**i*.3)
def coin(t,v=.12):
    for f,o in((988,0),(1319,.07)): x=tt(.35); put(np.sign(np.sin(2*np.pi*f*x))*np.exp(-x*11)*.4+np.sin(2*np.pi*f*x)*np.exp(-x*9),t+o,v)
for t in(1,1.5,2.6,3.2,3.7,6.7,7.4,31.1): coin(t,.1)
for t in(5.7,9.7,14.9,19.9,25.8,28.9): put(noise(.75,2200,.3,.4)*3,t-.05,.2)
put(noise(6,900,1.5,1.5)*2.4,0,.1); put(noise(4.5,900,1,2)*2.4,29.4,.1)
put(noise(5,350,.5,.6)*4,10,.07)
for i in range(26): d=.09; put(sweep(d,350+g.random()*300,900+g.random()*600)*np.exp(-tt(d)*20),10.1+g.random()*4.7,.1,g.random()-.5)
w=tt(1.7); put(lp(np.sin(2*np.pi*np.cumsum(190+90*np.sin(np.pi*w/1.7)**2+5*np.sin(38*w))/R)*np.sin(np.pi*w/1.7)**1.5,900),11.3,.33,.2)
put(noise(5.2,1500,.8,.8)*2,14.9,.1)
for i,t in enumerate(np.arange(16.5,19.6,.25)): put(mar([84,88,91,96][i%4]+0,.9),t,.06,(-1)**i*.5)
for t in(16.5,18): put(noise(.8,500,.01,.7)*5*np.exp(-tt(.8)*5),t,.18,.4)
r=tt(2); put(lp(g.normal(size=len(r)),110)*(r/2)**1.6*9,20.05,.55); put(sweep(2,60,240)*(r/2)**2*.5,20,.35)
for i in range(16): put(clap*.5+pop[:len(pop)].sum()*0,20+2*(1-(1-i/16)**1.0),.03+.012*i)
x=tt(2.2); put(np.tanh(2.4*np.sin(2*np.pi*(38*x+16*(1-np.exp(-x*9)))))*np.exp(-x*2.4),22,.75); put(noise(2.4,1600,.004,2)*5*np.exp(-tt(2.4)*2.6),22,.42)
for i in range(14): put(pop,22.15+g.random()*2.8,.13,g.random()-.5)
M=np.stack([L[:N],Rr[:N]],1); M*=np.minimum(1,(34-np.arange(N)/R)/.9)[:,None]; M=np.tanh(M/np.percentile(np.abs(M),99.7)*.8); M*=.89/np.abs(M).max()
f=wave.open('a.wav','wb'); f.setnchannels(2); f.setsampwidth(2); f.setframerate(R); f.writeframes((M*32767).astype('<i2').tobytes()); f.close()
print([round(float(np.sqrt((M[int(a*R):int(b*R)]**2).mean())),3) for a,b in((0,2),(2,10),(10,15),(15,20),(20,22),(22,26),(26,32),(32,34))])
