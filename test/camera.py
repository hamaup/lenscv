"""lenscv/camera の正解を Python版OpenCV 4.12.0 で作る: python camera.py 出力フォルダ [OpenCV付属の left*.jpg のフォルダ]"""
import cv2,numpy as np,json,sys,os,glob
from skimage import data
O=sys.argv[1];os.makedirs(O,exist_ok=True);cv2.setNumThreads(1);rng=np.random.default_rng(int(sys.argv[3]) if len(sys.argv)>3 else 7)
blob=open(O+'/camera.bin','wb');pos=0
def put(a):
    global pos
    b=np.ascontiguousarray(a).tobytes();blob.write(b);r=[pos,len(b)];pos+=len(b);return r
U=lambda a,b:float(rng.uniform(a,b))
def lens(w,h,s=1):
    f=U(.6,1.6)*max(w,h);k1=U(-.35,.25)*s*min(1,(f/max(w,h))**2);return dict(width=w,height=h,fx=f,fy=f*U(.98,1.02),cx=w/2+U(-.03,.03)*w,cy=h/2+U(-.03,.03)*h,distortion=[k1,-k1*U(0,.4),U(-.003,.003)*s,U(-.003,.003)*s,k1*U(-.05,.05)])
def K(l):return np.array([[l['fx'],0,l['cx']],[0,l['fy'],l['cy']],[0,0,1]]),np.array(l['distortion'])
def monotone(l):  # 写真の中で絵が折り返さないレンズだけを使う
    m,d=K(l);r=np.linspace(0,1.3*np.hypot(l['width'],l['height'])/2/l['fx'],400);s=r*r;return (1+3*d[0]*s+5*d[1]*s**2+7*d[4]*s**3>.15).all()
def pick(w,h,s=1):
    while 1:
        l=lens(w,h,s)
        if monotone(l):return l
out=dict(cv=cv2.__version__,undistort=[],points=[],boards=[],none=[],calibrate=[],pose=[])
src=[cv2.cvtColor(data.astronaut(),cv2.COLOR_RGB2RGBA),cv2.cvtColor(data.coffee(),cv2.COLOR_RGB2RGBA)]
for i in range(40):
    a=src[i%2];w,h=int(rng.integers(20,512)),int(rng.integers(20,400));a=np.ascontiguousarray(a[:h,:w]);g=cv2.cvtColor(a,cv2.COLOR_RGBA2GRAY);l=pick(w,h);m,d=K(l)
    out['undistort'].append(dict(lens=l,a=put(a),g=put(g),oa=put(cv2.undistort(a,m,d)),og=put(cv2.undistort(g,m,d))))
for i in range(40):
    l=pick(640,480);m,d=K(l);p=rng.uniform(-.4,.4,(50,2))*[640/l['fx'],480/l['fy']]
    q=cv2.projectPoints(np.c_[p,np.ones(50)],np.zeros(3),np.zeros(3),m,d)[0].reshape(-1,2);out['points'].append(dict(lens=l,flat=(p*[l['fx'],l['fy']]+[l['cx'],l['cy']]).tolist(),bent=q.tolist()))
def und(l,p):return cv2.undistortPointsIter(p.reshape(-1,1,2),*K(l),None,None,(3,60,1e-12)).reshape(-1,2)
def place(l,c,r,tilt):
    """板を写真の中に置く。角の正しい位置と、向き・場所を返す"""
    w,h=l['width'],l['height'];m,d=K(l);obj=np.array([[x,y,0] for y in range(r) for x in range(c)],float)
    while 1:
        ax=U(0,2*np.pi);t=np.radians(U(*tilt));R=cv2.Rodrigues(np.array([0,0,np.radians(U(-25,25))]))[0]@cv2.Rodrigues(np.array([np.cos(ax),np.sin(ax),0])*t)[0]
        z=l['fx']*c/w/U(.45,.95);T=np.array([U(-.3,.3)*w/l['fx']*z,U(-.3,.3)*h/l['fy']*z,z])-R@np.array([(c-1)/2,(r-1)/2,0]);rv=cv2.Rodrigues(R)[0]
        P=(obj@R.T+T);E=np.array([[x,y,0] for x in(-1.1,c+.1) for y in(-1.1,r+.1)],float);q=cv2.projectPoints(obj,rv,T,m,d)[0].reshape(-1,2);e=E@R.T+T
        if (e[:,2]>.2*z).all():
            b=cv2.projectPoints(E,rv,T,m,d)[0].reshape(-1,2)
            if (b>2).all() and (b<[w-3,h-3]).all():return q,R,T,rv
def draw(l,c,r,R,T,noise,blur,shade,ss=4):
    w,h=l['width'],l['height'];o=(np.arange(ss)+.5)/ss-.5;u=(np.arange(w)[:,None]+o).ravel();v=(np.arange(h)[:,None]+o).ravel();
    # ゆがみを戻す計算は4画素おきに正確に行い、間は直線で補う(差は0.001画素未満)
    gu,gv=np.arange(-1,w+4,4.),np.arange(-1,h+4,4.);X,Y=np.meshgrid(gu,gv);m=und(l,np.c_[X.ravel(),Y.ravel()]).reshape(len(gv),len(gu),2)
    iu,iv=((u+1)//4).astype(int),((v+1)//4).astype(int);fu,fv=((u+1)/4-iu)[None,:,None],((v+1)/4-iv)[:,None,None]
    m=m[iv]*(1-fv)+m[iv+1]*fv;n=(m[:,iu]*(1-fu)+m[:,iu+1]*fu).reshape(-1,2)
    H=np.linalg.inv(np.c_[R[:,:2],T]);p=np.c_[n,np.ones(len(n))]@H.T;x=p[:,0]/p[:,2]+1;y=p[:,1]/p[:,2]+1
    white=np.full(len(x),.35);sheet=(x>-.6)&(x<c+1.6)&(y>-.6)&(y<r+1.6);white[sheet]=.9;sq=(x>0)&(x<c+1)&(y>0)&(y<r+1)&((np.floor(x)+np.floor(y))%2==0);white[sq]=.08
    a=white.reshape(h*ss,w*ss).reshape(h,ss,w,ss).mean((1,3));gx,gy=np.meshgrid(np.linspace(-1,1,w),np.linspace(-1,1,h));an=U(0,6.28);a=a*(1-shade*(.5+.5*(gx*np.cos(an)+gy*np.sin(an))/1.42))
    if blur:a=cv2.GaussianBlur(a,(0,0),blur)
    return np.clip(a*255+rng.normal(0,noise,a.shape)+.5,0,255).astype(np.uint8)
def cvfind(g,c,r):
    ok,p=cv2.findChessboardCorners(g,(c,r),flags=cv2.CALIB_CB_ADAPTIVE_THRESH|cv2.CALIB_CB_NORMALIZE_IMAGE)
    return cv2.cornerSubPix(g,p,(5,5),(-1,-1),(3,60,1e-4)).reshape(-1,2) if ok else None
def solve(c,obj,img,size,terms):
    f=cv2.CALIB_FIX_K3 if terms==2 else 0
    e,m,d,rv,tv=cv2.calibrateCamera([obj.astype(np.float32)]*len(img),[i.astype(np.float32).reshape(-1,1,2) for i in img],size,None,None,flags=f,criteria=(3,500,1e-14))
    return dict(columns=c[0],rows=c[1],width=size[0],height=size[1],terms=terms,points=[np.asarray(i,np.float32).astype(float).tolist() for i in img],error=e,fx=m[0,0],fy=m[1,1],cx=m[0,2],cy=m[1,2],d=d.ravel().tolist()[:5],t=[t.ravel().tolist() for t in tv])
for i in range(60):
    c,r=[(9,6),(7,5),(8,8),(11,8),(4,3)][i%5];w,h=[(960,720),(720,960),(1600,1200)][i%3];l=pick(w,h);q,R,T,_=place(l,c,r,(0,50));g=draw(l,c,r,R,T,U(0,8),U(0,1.5),U(0,.7),3);f=cvfind(g,c,r)
    out['boards'].append(dict(w=w,h=h,columns=c,rows=r,g=put(g),true=q.tolist(),cv=None if f is None else f.tolist()))
for n in('astronaut','coffee','camera','coins','page','text','brick','grass','gravel','moon','rocket','cat','clock','hubble_deep_field'):
    try:a=getattr(data,n)()
    except Exception as e:print('なし',n);continue
    g=a if a.ndim==2 else cv2.cvtColor(a,cv2.COLOR_RGB2GRAY);out['none'].append(dict(name=n,w=g.shape[1],h=g.shape[0],g=put(g)))
grid=lambda c,r:np.array([[x,y,0] for y in range(r) for x in range(c)],float)
for i in range(12):
    l=pick(1280,960);c,r=9,6;n=[3,6,12,20][i%4];im=[place(l,c,r,(12,50))[0]+rng.normal(0,.15,(c*r,2)) for _ in range(n)]
    out['calibrate'].append(dict(solve((c,r),grid(c,r),im,(1280,960),2+(i%3==2)),lens=l))
if len(sys.argv)>2 and os.path.isdir(sys.argv[2]):
    fs=sorted(glob.glob(sys.argv[2]+'/left*.jpg'));gs=[cv2.imread(f,0) for f in fs];p=[cvfind(g,9,6) for g in gs];s=solve((9,6),grid(9,6),[x for x in p if x is not None],gs[0].shape[::-1],2)
    s.pop('points');out['real']=dict(s,found=sum(x is not None for x in p),photos=[dict(name=os.path.basename(f),w=g.shape[1],h=g.shape[0],g=put(g)) for f,g in zip(fs,gs)])
for i in range(40):
    l=pick(1280,960);c,r=6,4;q,R,T,rv=place(l,c,r,(5,60));q=q+rng.normal(0,.3 if i%2 else 0,q.shape);m,d=K(l);ok,rv,tv=cv2.solvePnP(grid(c,r),q,m,d,flags=cv2.SOLVEPNP_IPPE);rv,tv=cv2.solvePnPRefineLM(grid(c,r),q,m,d,rv,tv,(3,200,1e-14))
    e=cv2.projectPoints(grid(c,r),rv,tv,m,d)[0].reshape(-1,2)-q;out['pose'].append(dict(lens=l,image=q.tolist(),columns=c,rows=r,t=tv.ravel().tolist(),R=cv2.Rodrigues(rv)[0].ravel().tolist(),error=float(np.sqrt((e**2).sum(1).mean()))))
json.dump(out,open(O+'/camera.json','w'))
