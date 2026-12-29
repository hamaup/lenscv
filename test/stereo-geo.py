"""lenscv/stereo の点の計算の正解と OpenCV の結果"""
import cv2,numpy as np,json,sys
rng=np.random.default_rng(int(sys.argv[2]) if len(sys.argv)>2 else 4);U=lambda a,b:float(rng.uniform(a,b));O=sys.argv[1]
K=np.array([[1000,0,639.5],[0,1000,479.5],[0,0,1.]]);out=dict(rel=[],pnp=[],tri=[])
rot=lambda v:cv2.Rodrigues(np.array(v,float))[0]
def P(X,R,t,D=None):return cv2.projectPoints(X,cv2.Rodrigues(R)[0],t,K,D)[0].reshape(-1,2)
for i in range(120):
    n=int(rng.integers(30,200));bad=[0,.2,.4,.5][i%4];flat=i%5==0;X=np.c_[rng.uniform(-3,3,n),rng.uniform(-2.2,2.2,n),np.full(n,8.) if flat else rng.uniform(5,13,n)]
    if flat:X=(X-[0,0,8])@rot([U(-.5,.5),U(-.5,.5),0]).T+[0,0,8]
    R=rot([U(-.25,.25),U(-.25,.25),U(-.3,.3)]);d=rng.normal(size=3);d/=np.linalg.norm(d);C=d*U(.6,2.5);t=-R@C
    a=P(X,np.eye(3),np.zeros(3));b=P(X,R,t);a+=rng.normal(0,.5,a.shape);b+=rng.normal(0,.5,b.shape);k=rng.random(n)<bad;b[k]=np.c_[rng.uniform(0,1280,k.sum()),rng.uniform(0,960,k.sum())]
    E,m=cv2.findEssentialMat(a,b,K,cv2.RANSAC,.9999,1.9);r=None
    if E is not None:
        _,r,tt,_=cv2.recoverPose(E[:3],a,b,K,mask=m);r=dict(R=r.ravel().tolist(),t=tt.ravel().tolist())
    out['rel'].append(dict(a=a.tolist(),b=b.tolist(),R=R.ravel().tolist(),t=(t/np.linalg.norm(t)).tolist(),cv=r,flat=flat,bad=bad))
for i in range(80):
    n=[4,6,12,40][i%4];flat=i%3==0;D=np.array([U(-.2,.2),U(-.1,.1),U(-.002,.002),U(-.002,.002),0]);X=rng.uniform(-1,1,(n,3))
    if flat:X[:,2]=0
    R=rot(rng.uniform(-1.2,1.2,3));t=np.array([U(-.6,.6),U(-.6,.6),U(5,9)]);b=P(X,R,t,D)+rng.normal(0,.3,(n,2));bad=np.zeros(n,bool)
    ok,r,tt=cv2.solvePnP(X,b,K,D,cv2.Rodrigues(R)[0].copy(),t.copy().reshape(3,1),True,cv2.SOLVEPNP_ITERATIVE);r,tt=cv2.solvePnPRefineLM(X,b,K,D,r,tt,(3,500,1e-15))
    if n==40 and i%8==3:
        k=rng.choice(n,12,False);bad[k]=1;b[k]=np.c_[rng.uniform(0,1280,12),rng.uniform(0,960,12)];g=~bad;ok,r,tt=cv2.solvePnP(X[g],b[g],K,D,r,tt,True,cv2.SOLVEPNP_ITERATIVE);r,tt=cv2.solvePnPRefineLM(X[g],b[g],K,D,r,tt,(3,500,1e-15))
    out['pnp'].append(dict(X=X.tolist(),b=b.tolist(),D=D.tolist(),R=cv2.Rodrigues(r)[0].ravel().tolist(),t=tt.ravel().tolist(),trueR=R.ravel().tolist(),bad=bad.tolist(),flat=flat))
for i in range(20):
    n=50;X=np.c_[rng.uniform(-3,3,n),rng.uniform(-2.2,2.2,n),rng.uniform(5,20,n)];R=rot([U(-.1,.1),U(-.4,.4),U(-.1,.1)]);t=np.array([U(-2,2),U(-.5,.5),U(-1,1)]);a=P(X,np.eye(3),np.zeros(3))+rng.normal(0,.5,(n,2));b=P(X,R,t)+rng.normal(0,.5,(n,2))
    q=cv2.triangulatePoints(K@np.eye(3,4),K@np.c_[R,t],a.T,b.T);out['tri'].append(dict(X=X.tolist(),a=a.tolist(),b=b.tolist(),R=R.ravel().tolist(),t=t.tolist(),cv=(q[:3]/q[3]).T.tolist()))
json.dump(out,open(O+'/geo.json','w'))
