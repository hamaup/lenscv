"""lenscv/features の試験写真と、OpenCV(SIFT+比の検査+RANSAC)の結果: python features.py 出力フォルダ [種]"""
import cv2,numpy as np,json,sys,os
from skimage import data
O=sys.argv[1];os.makedirs(O,exist_ok=True);cv2.setNumThreads(1);sd=int(sys.argv[2]) if len(sys.argv)>2 else 11;rng=np.random.default_rng(sd)
blob=open(O+f'/features{sd}.bin','wb');pos=0
def put(a):
    global pos
    b=np.ascontiguousarray(a).tobytes();blob.write(b);r=dict(o=[pos,len(b)],w=a.shape[1],h=a.shape[0]);pos+=len(b);return r
U=lambda a,b:float(rng.uniform(a,b));rgb=lambda n:cv2.cvtColor(a,cv2.COLOR_GRAY2RGB) if (a:=getattr(data,n)()).ndim==2 else a[:,:,:3]
def label(t,c):
    a=np.full((180,280,3),c,np.uint8);cv2.rectangle(a,(6,6),(273,173),(20,20,30),3);cv2.putText(a,t,(18,75),cv2.FONT_HERSHEY_DUPLEX,1.5,(10,10,60),3,cv2.LINE_AA);cv2.putText(a,'No.4821-B 250g',(20,120),cv2.FONT_HERSHEY_SIMPLEX,.8,(20,20,20),2,cv2.LINE_AA);cv2.circle(a,(235,135),22,(180,30,30),-1,cv2.LINE_AA);cv2.putText(a,'net',(20,155),cv2.FONT_HERSHEY_SIMPLEX,.7,(60,60,60),1,cv2.LINE_AA);return a
R=[rgb('coffee')[60:360,150:450],rgb('astronaut')[0:300,120:400],rgb('chelsea')[20:260,80:380],label('MILK TEA',(235,225,190)),label('SCREWS',(120,190,220)),rgb('rocket')[150:400,200:450]]
G=['brick','gravel','grass'];BG=[cv2.resize(rgb(n),(1280,960)) for n in G]+[np.tile(np.linspace(90,190,1280)[None,:,None],(960,1,3)).astype(np.uint8)]
def warp(w,h,s,tilt,cx,cy):
    f=1200;t=np.radians(tilt);ax=U(0,2*np.pi);Q=cv2.Rodrigues(np.array([np.cos(ax),np.sin(ax),0])*t)[0]@cv2.Rodrigues(np.array([0,0,U(-np.pi,np.pi)]))[0];z=f/s;K=np.array([[f,0,0],[0,f,0],[0,0,1.]])
    H=K@np.c_[Q[:,:2],[0,0,z]]@np.array([[1,0,-(w-1)/2],[0,1,-(h-1)/2],[0,0,1.]]);return np.array([[1,0,cx],[0,1,cy],[0,0,1.]])@H/1
def at(H,p):q=np.c_[p,np.ones(len(p))]@H.T;return q[:,:2]/q[:,2:]
def paste(im,r,H):
    h,w=r.shape[:2];s=np.sqrt(abs(cv2.contourArea(at(H,[[0,0],[w,0],[w,h],[0,h]]).astype(np.float32))/(w*h)));src=r if s>=.8 else cv2.GaussianBlur(r,(0,0),.45/s)
    a=cv2.warpPerspective(src,H,im.shape[1::-1],flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE);m=cv2.warpPerspective(np.full((h,w),255,np.uint8),H,im.shape[1::-1])[:,:,None]/255.;return (a*m+im*(1-m)).astype(np.uint8)
def finish(im):
    a=im.astype(float);x,y=np.meshgrid(np.linspace(-1,1,a.shape[1]),np.linspace(-1,1,a.shape[0]));t=U(0,6.28);a*=(U(.55,1.1)*(1+U(0,.3)*(x*np.cos(t)+y*np.sin(t))))[:,:,None];b=U(0,1.3)
    if b>.3:a=cv2.GaussianBlur(a,(0,0),b)
    return cv2.cvtColor(np.clip(a+rng.normal(0,U(0,7),a.shape),0,255).astype(np.uint8),cv2.COLOR_RGB2RGBA)
def quad(r,H):h,w=r.shape[:2];return at(H,[[-.5,-.5],[w-.5,-.5],[w-.5,h-.5],[-.5,h-.5]])
sift=cv2.SIFT_create()
def cvfind(im,r):
    g=lambda a:cv2.cvtColor(a,cv2.COLOR_RGBA2GRAY if a.shape[2]==4 else cv2.COLOR_RGB2GRAY);k,d=sift.detectAndCompute(g(r),None);K,D=sift.detectAndCompute(g(im),None)
    m=[a for a,b in cv2.BFMatcher().knnMatch(d,D,k=2) if a.distance<.75*b.distance]
    if len(m)<8:return None
    H,ok=cv2.findHomography(np.float32([k[i.queryIdx].pt for i in m]),np.float32([K[i.trainIdx].pt for i in m]),cv2.RANSAC,4)
    return None if H is None or ok.sum()<10 else quad(r,H).tolist()
rgba=lambda a:cv2.cvtColor(a,cv2.COLOR_RGB2RGBA);out=dict(refs=[put(rgba(r)) for r in R],one=[],many=[],none=[],align=[],shapes=[])
for i in range(48):
    k=i%6;r=R[k];h,w=r.shape[:2];s=float(np.exp(U(np.log(.4),np.log(2))))
    while 1:
        H=warp(w,h,s,U(0,40),U(200,1080),U(150,810));q=quad(r,H)
        if (q>-40).all() and (q<[1320,1000]).all():break
        s*=.97
    im=finish(paste(BG[rng.integers(4)].copy(),r,H));c=cvfind(im,r);out['one'].append(dict(ref=k,scale=s,im=put(im),true=q.tolist(),cv=c))
for i in range(24):
    k=i%6;r=R[k];h,w=r.shape[:2];n=int(rng.integers(3,9));im=BG[rng.integers(4)].copy();Q=[];Z=[]
    for _ in range(4000):
        if len(Q)==n:break
        s=U(.4,.9);H=warp(w,h,s,U(0,30),U(120,1160),U(120,840));q=quad(r,H).astype(np.float32)
        if (q<4).any() or (q>[1275,955]).any() or any(cv2.intersectConvexConvex(q,p)[0]>0 for p in Q+Z):continue
        im=paste(im,r,H);Q.append(q)
        if len(Q)==1: # 別の絵柄の物も1つ混ぜる
            j=(k+3)%6;H=warp(*R[j].shape[1::-1],.5,20,U(150,1100),U(150,800));z=quad(R[j],H).astype(np.float32)
            if cv2.intersectConvexConvex(z,q)[0]==0 and (z>0).all():im=paste(im,R[j],H);Z.append(z)
    out['many'].append(dict(ref=k,im=put(finish(im)),quads=[p.tolist() for p in Q]))
for i in range(12):
    im=BG[i%4].copy();k=int(rng.integers(6));H=warp(*R[k].shape[1::-1],1,20,640,480);out['none'].append(dict(has=k,im=put(finish(paste(im,R[k],H)))))
for i in range(12):
    a=cv2.resize([rgb('coffee'),rgb('astronaut'),rgb('chelsea'),rgb('page')][i%4],(900,675));H=np.array([[1,0,450],[0,1,337],[0,0,1.]])@np.array([[np.cos(t:=U(-.35,.35)),-np.sin(t),U(-40,40)],[np.sin(t),np.cos(t),U(-40,40)],[U(-2e-4,2e-4),U(-2e-4,2e-4),1/U(.7,1.2)]])@np.array([[1,0,-450],[0,1,-337],[0,0,1.]])
    b=cv2.warpPerspective(a,H,(900,675));out['align'].append(dict(a=put(finish(b)),b=put(rgba(a)),H=np.linalg.inv(H).ravel().tolist()))
# 無地の部品
def poly(kind):
    t=np.linspace(0,2*np.pi,240,endpoint=False);P=lambda *a:np.array(a,float)
    if kind=='nut':return np.array([[np.cos(a),np.sin(a)] for a in np.arange(6)*np.pi/3])*22
    if kind=='bolt':return P([-40,-7],[18,-7],[18,-15],[34,-15],[34,15],[18,15],[18,7],[-40,7])
    if kind=='L':return P([-25,-25],[25,-25],[25,-11],[-11,-11],[-11,32],[-25,32])
    if kind=='gear':return np.c_[np.cos(t),np.sin(t)]*(24+4*np.sign(np.sin(10*t)))[:,None]
    if kind=='plate':return P([-32,-18],[32,-18],[32,18],[-32,18])
    if kind=='key':return P([-38,-5],[5,-5],[5,-15],[32,-15],[32,15],[5,15],[5,5],[-20,5],[-20,12],[-28,12],[-28,5],[-38,5])
    if kind=='disc':return np.c_[np.cos(t),np.sin(t)]*24
KS=['nut','bolt','L','gear','plate','key','disc']
for i in range(24):
    im=np.full((960*2,1280*2),225.,np.float32);C=[];ks=[str(x) for x in rng.choice(KS,int(rng.integers(4,7)),replace=False)]
    for _ in range(3000):
        if len(C)>=26:break
        k=ks[rng.integers(len(ks))];s=U(.97,1.03)*1.15;c=(U(70,1210),U(70,890));a=U(0,6.28)
        if any(np.hypot(c[0]-d[1],c[1]-d[2])<100 for d in C):continue
        p=poly(k)@np.array([[np.cos(a),np.sin(a)],[-np.sin(a),np.cos(a)]])*s+c;cv2.fillPoly(im,[np.round((p*2+.5)*16).astype(np.int32)],float(U(30,90)),cv2.LINE_AA,4);C.append((k,*c))
    a=cv2.resize(im,(1280,960),interpolation=cv2.INTER_AREA);a=cv2.GaussianBlur(a,(0,0),U(.4,1.2))+rng.normal(0,U(0,6),a.shape);out['shapes'].append(dict(im=put(np.clip(a,0,255).astype(np.uint8)),parts=C))
json.dump(out,open(O+f'/features{sd}.json','w'))
