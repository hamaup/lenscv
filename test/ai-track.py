"""番号を付けて追う: python ai-track.py make 出力 [種] で検出を作り、python ai-track.py score 出力 で ByteTrack と比べる(supervision, scipy)"""
import numpy as np,json,sys
from scipy.optimize import linear_sum_assignment as lsa
mode,O=sys.argv[1:3]
def iou(a,b):
    if not len(a) or not len(b):return np.zeros((len(a),len(b)))
    a,b=np.asarray(a,float)[:,None],np.asarray(b,float)[None];w=np.clip(np.minimum(a[...,2],b[...,2])-np.maximum(a[...,0],b[...,0]),0,None);h=np.clip(np.minimum(a[...,3],b[...,3])-np.maximum(a[...,1],b[...,1]),0,None);i=w*h;return i/((a[...,2]-a[...,0])*(a[...,3]-a[...,1])+(b[...,2]-b[...,0])*(b[...,3]-b[...,1])-i)
if mode=='make':
    rng=np.random.default_rng(int(sys.argv[3]) if len(sys.argv)>3 else 5);V=[]
    for v in range(16):
        n=[6,12,20,30][v%4];hard=v//4;W,H=1280,720;T=200;F=[]
        o=[dict(x=rng.uniform(0,W),y=rng.uniform(250,700),vx=rng.uniform(1,[3,5,7,12][hard])*rng.choice([-1,1]),vy=rng.uniform(-.6,.6),h=rng.uniform(80,190),a=rng.integers(0,60),b=rng.integers(120,260),p=rng.uniform(0,6)) for _ in range(n)]
        for t in range(T):
            G=[];D=[];boxes=[]
            for i,p in enumerate(o):
                if not p['a']<=t<p['b']:continue
                k=t-p['a'];x=p['x']+p['vx']*k+12*np.sin(k/18+p['p']);y=p['y']+p['vy']*k;h=p['h']*(1+.1*np.sin(k/40+p['p']));w=.42*h
                if x<-w or x>W+w or y-h>H:continue
                boxes.append((y,i,[x-w/2,y-h,x+w/2,y]))
            boxes.sort(reverse=True) # 手前から
            for j,(y,i,b) in enumerate(boxes):
                g=np.zeros((20,10),bool);xs=np.linspace(b[0],b[2],10);ys=np.linspace(b[1],b[3],20)
                for _,_,q in boxes[:j]:g|=(ys[:,None]>q[1])&(ys[:,None]<q[3])&(xs[None]>q[0])&(xs[None]<q[2])
                vis=1-g.mean();G.append([i,*b])
                if vis<.25 or rng.random()<[.02,.05,.1,.15][hard]:continue
                s=np.clip(.35+.55*vis+rng.normal(0,.07),.12,.98);e=rng.normal(0,[.015,.025,.035,.05][hard],4)*(b[3]-b[1])*np.array([.5,1,.5,1]);D.append([*(np.array(b)+e).tolist(),float(s)])
            for _ in range(rng.poisson([.1,.3,.6,1][hard])):x,y,h=rng.uniform(0,W),rng.uniform(100,H),rng.uniform(50,200);D.append([x,y-h,x+.42*h,y,float(rng.uniform(.12,.6))])
            F.append(dict(g=[[int(r[0]),*map(float,r[1:])] for r in G],d=D))
        V.append(dict(n=n,hard=hard,f=F))
    json.dump(V,open(O+'/track.json','w'))
else:
    if len(sys.argv)<4:import supervision as sv
    import warnings;warnings.filterwarnings('ignore')
    V=json.load(open(O+'/track.json'));M=json.load(open(O+'/track-mine.json'));tot={}
    def score(V,R):
        sw=miss=fp=n=0;cnt={};gt={};pr={};last={}
        for f,(F,r) in enumerate(zip(V['f'],R)):
            g=F['g'];I=iou([x[1:] for x in g],[x[1:] for x in r]);n+=len(g)
            for x in g:gt[x[0]]=gt.get(x[0],0)+1
            for x in r:pr[x[0]]=pr.get(x[0],0)+1
            for a in range(len(g)):
                for b in range(len(r)):
                    if I[a,b]>=.5:cnt[g[a][0],r[b][0]]=cnt.get((g[a][0],r[b][0]),0)+1
            c=np.where(I>=.5,1-I,9.) if I.size else I
            # 前と同じ番号を優先
            for a in range(len(g)):
                for b in range(len(r)):
                    if I[a,b]>=.5 and last.get(g[a][0])==r[b][0]:c[a,b]-=5
            A=[(a,b) for a,b in zip(*lsa(c)) if I[a,b]>=.5] if I.size else [];miss+=len(g)-len(A);fp+=len(r)-len(A)
            for a,b in A:
                if g[a][0] in last and last[g[a][0]]!=r[b][0]:sw+=1
                last[g[a][0]]=r[b][0]
        gi,pi=list(gt),list(pr);C=np.zeros((len(gi),len(pi)))
        for (a,b),k in cnt.items():C[gi.index(a),pi.index(b)]=k
        tp=C[lsa(-C)].sum();return np.array([2*tp,sum(gt.values())+sum(pr.values()),sw,miss,fp,n])
    for v,m in zip(V,M):
        if len(sys.argv)>3:tot.setdefault('自作',np.zeros((4,6)))[v['hard']]+=score(v,m);continue
        best=None
        for kw in(dict(),dict(track_activation_threshold=.5,minimum_consecutive_frames=2,lost_track_buffer=30),dict(track_activation_threshold=.5,minimum_consecutive_frames=2,lost_track_buffer=30,minimum_matching_threshold=.9)):
            t=sv.ByteTrack(**kw);R=[]
            for F in v['f']:
                d=np.array(F['d']).reshape(-1,5);z=t.update_with_detections(sv.Detections(xyxy=d[:,:4].astype(np.float32),confidence=d[:,4].astype(np.float32),class_id=np.zeros(len(d),int)));R.append([[int(i),*map(float,b)] for i,b in zip(z.tracker_id,z.xyxy)])
            s=score(v,R);tot.setdefault('ByteTrack '+str(kw),np.zeros((4,6)))[v['hard']]+=s
        tot.setdefault('自作',np.zeros((4,6)))[v['hard']]+=score(v,m)
    for k,s in tot.items():a=s.sum(0);print(k,'IDF1 %.3f'%(a[0]/a[1]),'番号の変わり',int(a[2]),'見逃し%.1f%%'%(100*a[3]/a[5]),'余分%.1f%%'%(100*a[4]/a[5]),'難しさごと',(s[:,0]/s[:,1]).round(3),s[:,2].astype(int))
    if len(sys.argv)>3:sys.exit()
    b=[s.sum(0) for k,s in tot.items() if k!='自作'];m=tot['自作'].sum(0);ok=m[0]/m[1]>=max(x[0]/x[1] for x in b) and m[2]<=min(x[2] for x in b);print('○' if ok else '×','5 番号を付けて追う');sys.exit(not ok)
