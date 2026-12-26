import sys,json,math,statistics as st,itertools
D=json.load(open(sys.argv[1] if len(sys.argv)>1 else 'table.json'));R=D['rows'];W=D['W'];N=D['names'];M=D['M']
print('matches',len(R)); e=[r for r in R if r['e']]; print('early',len(e)/len(R),'days',sorted(r['d'] for r in e)[::max(1,len(e)//10)])
for lab,Q in (('all',R),('close pairs 30-70',[r for r in R if .3<=W[r['i']][r['j']]<=.7])):
  print(lab,len(Q),'early',sum(r['e'] for r in Q)/len(Q))
  for d in (5,10,15,20,25,30,40,50):
    X=[r for r in Q if r['d']>=d and r['w']!=.5]; full=[r for r in X if r['d']==60]
    a=[(r['tr'][d-1][0]>r['tr'][d-1][1])==(r['w']==1) for r in X]; b=[(r['tr'][d-1][2]>r['tr'][d-1][3])==(r['w']==1) for r in X]
    x=[math.log(r['tr'][d-1][0]/max(1,r['tr'][d-1][1])+1e-9) if r['tr'][d-1][0]>0 else 0 for r in full]; y=[r['r'] for r in full]
    print(' day',d,'money leader wins %.2f'%(sum(a)/len(a)),'income leader wins %.2f'%(sum(b)/len(b)),'corr %.2f'%st.correlation(x,y),'median |lead| x%.2f'%math.exp(st.median(map(abs,x))),len(X))
  print(' lead changes mean',st.mean(r['chg'] for r in Q),'final margin median x%.2f'%math.exp(st.median(abs(r['r']) for r in Q)))
  # deficits
  for d in (20,30,40):
    for lo,hi in ((1,1.1),(1.1,1.25),(1.25,1.5),(1.5,2),(2,99)):
      X=[(max(r['tr'][d-1][:2])/max(1,min(r['tr'][d-1][:2])),((r['tr'][d-1][0]>r['tr'][d-1][1])!=(r['w']==1))) for r in Q if r['d']>=d]
      X=[c for a,c in X if lo<=a<hi]
      if X: print('   day',d,'behind x%.2f-%.2f'%(lo,hi),'comeback %.2f'%(sum(X)/len(X)),len(X))
s=[(r[k],r['cnt'][c],r['inc'][c],r['waste'][c],r['earn'][c],r['trb'][c],r['taken'][c],T) for r in R for c,k,T in((0,'s0',r['i']),(1,'s1',r['j']))]
m=len(s);print('per mogul: renos %.2f takeovers %.2f fires %.2f tiers %.1f contested %.2f'%tuple(st.mean(x[0][q] for x in s) for q in (9,10,11,12,13)))
print('built',[round(st.mean(x[0][k] for x in s),1) for k in range(9)]);print('end count',[round(st.mean(x[1][k] for x in s),1) for k in range(9)]);print('end income share',[round(st.mean(x[2][k]/(sum(x[2]) or 1) for x in s),3) for k in range(9)])
print('waste/(waste+earn) %.3f'%st.mean(x[3]/(x[3]+x[4]) for x in s),'mean trouble end',st.mean(x[5] for x in s),'takeover money/earn %.5f'%(sum(x[6] for x in s)/sum(x[4] for x in s)))
n=len(N);cy=[]
for a,b,c in itertools.permutations(range(n),3):
  if a<b and a<c:
    q=min(W[a][b],W[b][c],W[c][a]); 
    if q>.5: cy.append((q,N[a],N[b],N[c]))
cy.sort(reverse=True);print('cycles',len(cy),cy[:8])
# luck: variance of match log margin: between pairings vs within
import collections
g=collections.defaultdict(list)
for r in R:
  if not r['e']: g[r['i'],r['j']].append(r['r'])
wi=st.mean(st.pvariance(v) for v in g.values() if len(v)>3);bt=st.pvariance([st.mean(v) for v in g.values() if len(v)>3]);print('var margin: map %.3f style %.3f'%(wi,bt), 'share luck %.2f'%(wi/(wi+bt)))
v=[r['r'] for r in R if not r['e'] and .3<=W[r['i']][r['j']]<=.7];print('close-pair sd of margin x%.2f'%math.exp(st.pstdev(v)))
gr=[(sum(r['tr'][d-1][:2])) for d in (10,20,30,40,50,60) for r in R if r['d']==60];k=len(gr)//6;print('median total money by day',[f"{st.median(gr[i*k:(i+1)*k]):.3g}" for i in range(6)])
