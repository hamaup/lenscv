"""lenscv/motion の正解と、OpenCVの結果: python motion.py 出力フォルダ [vtest.avi]"""
import cv2,numpy as np,json,sys,os
from skimage import data
O=sys.argv[1];os.makedirs(O,exist_ok=True);cv2.setNumThreads(1);rng=np.random.default_rng(3);U=lambda a,b:float(rng.uniform(a,b))
blob=open(O+'/motion.bin','wb');pos=0
def put(a):
    global pos
    b=np.ascontiguousarray(a).tobytes();blob.write(b);r=[pos,len(b)];pos+=len(b);return r
G=[cv2.resize(cv2.cvtColor(getattr(data,n)()[:,:,:3],cv2.COLOR_RGB2GRAY) if getattr(data,n)().ndim>2 else getattr(data,n)(),(900,700),interpolation=cv2.INTER_AREA) for n in('coffee','astronaut','chelsea','camera','brick','rocket')]
out=dict(lk=[],bg=[],img=[put(g) for g in G])
for i in range(24):
    g=G[i%6];a=np.radians(U(-6,6));s=U(.93,1.07);m=np.array([[s*np.cos(a),-s*np.sin(a),0],[s*np.sin(a),s*np.cos(a),0],[U(-5e-5,5e-5),U(-5e-5,5e-5),1]]);T=np.array([[1,0,450+U(-14,14)],[0,1,350+U(-14,14)],[0,0,1.]])@m@np.array([[1,0,-450],[0,1,-350],[0,0,1.]])
    b=cv2.warpPerspective(g,T,(900,700),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT).astype(float)*U(.92,1.08);n=U(0,5);N=lambda x:np.clip(x+rng.normal(0,n,x.shape),0,255).astype(np.uint8)[110:590,130:770]
    A,B=N(g.astype(float)),N(b);p=cv2.goodFeaturesToTrack(A,300,.01,8).reshape(-1,2);f=np.c_[p+[130,110],np.ones(len(p))]@T.T;t=f[:,:2]/f[:,2:]-[130,110]
    q,ok,_=cv2.calcOpticalFlowPyrLK(A,B,p.reshape(-1,1,2).astype(np.float32),None,winSize=(21,21),maxLevel=3);out['lk'].append(dict(a=put(A),b=put(B),p=p.tolist(),true=t.tolist(),cv=q.reshape(-1,2).tolist(),ok=ok.ravel().tolist()))
for i in range(6):
    w,h=320,240;bg=cv2.resize(G[i],(w,h),interpolation=cv2.INTER_AREA).astype(float)*.8+20;M=cv2.createBackgroundSubtractorMOG2(200,16,False);F=[];K=[];f1=[];obs=[dict(x=U(-60,320),y=U(20,200),vx=U(1.5,5)*rng.choice([-1,1]),vy=U(-.6,.6),r=U(10,24),c=U(0,255),k=int(rng.integers(2))) for _ in range(3)];n=U(1,6);dr=U(-.25,.25)
    X,Y=np.meshgrid(np.arange(w),np.arange(h));tp=fp=fn=0
    for t in range(110):
        a=bg.copy();m=np.zeros((h,w),bool)
        if t>=25:
            for o in obs:
                x=(o['x']+o['vx']*(t-25)+80)%(w+160)-80;y=o['y']+o['vy']*(t-25);z=(np.hypot((X-x)/1.0,(Y-y)/1.6)<o['r']) if o['k'] else (abs(X-x)<o['r'])&(abs(Y-y)<1.5*o['r']);a[z]=o['c']+15*np.sin(X[z]/3);m|=z
        a=a*(1+dr*np.sin(t/35));a=np.clip(a+rng.normal(0,n,a.shape),0,255).astype(np.uint8);F.append(a);K.append(m);v=cv2.medianBlur(M.apply(a),5)>0
        if t>=30:tp+=(v&m).sum();fp+=(v&~m).sum();fn+=(~v&m).sum()
    out['bg'].append(dict(w=w,h=h,n=110,f=put(np.stack(F)),m=put(np.stack(K).astype(np.uint8)),cv=float(2*tp/(2*tp+fp+fn))))
if len(sys.argv)>2:
    c=cv2.VideoCapture(sys.argv[2]);F=[];M=cv2.createBackgroundSubtractorMOG2(200,16,False)
    for t in range(160):
        ok,f=c.read();g=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY);F.append(g);v=M.apply(g)
    out['real']=dict(w=g.shape[1],h=g.shape[0],n=len(F),f=put(np.stack(F)));cv2.imwrite(O+'/mog.png',np.vstack([g,cv2.medianBlur(v,5)]))
json.dump(out,open(O+'/motion.json','w'))
