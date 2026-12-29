"""左右の実物の写真13組(市松模様): python stereo-real.py 写真のフォルダ 出力。レンズは camera.ts の答えではなくOpenCVで求める"""
import cv2,numpy as np,json,sys,glob
A,O=sys.argv[1:3];L=[];R=[];N=[];I=[]
for f in sorted(glob.glob(A+'/left[01]*.jpg')):
    a,b=cv2.imread(f,0),cv2.imread(f.replace('left','right'),0);r=[cv2.findChessboardCorners(g,(9,6)) for g in(a,b)]
    if not(r[0][0] and r[1][0]):continue
    q=[cv2.cornerSubPix(g,c[1],(5,5),(-1,-1),(3,50,1e-4)).reshape(-1,2) for g,c in zip((a,b),r)];L.append(q[0]);R.append(q[1]);N.append(f[-6:-4]);I.append((a,b))
X=np.array([[i%9,i//9,0] for i in range(54)],np.float32);h,w=a.shape
def cal(P):e,K,D,_,_=cv2.calibrateCamera([X]*len(P),[p.astype(np.float32) for p in P],(w,h),None,None,flags=cv2.CALIB_FIX_K3);return K,D.ravel(),e
(K1,D1,e1),(K2,D2,e2)=cal(L),cal(R);e,_,_,_,_,Rr,T,_,_=cv2.stereoCalibrate([X]*len(L),[p.astype(np.float32) for p in L],[p.astype(np.float32) for p in R],K1,D1,K2,D2,(w,h),flags=cv2.CALIB_FIX_INTRINSIC);print(len(L),'組',e1,e2,e,T.ravel())
le=lambda K,D:dict(width=w,height=h,fx=K[0,0],fy=K[1,1],cx=K[0,2],cy=K[1,2],distortion=D.tolist())
f=open(O+'/real.bin','wb');[f.write(g.tobytes()) for p in I for g in p]
json.dump(dict(w=w,h=h,l=le(K1,D1),r=le(K2,D2),R=Rr.ravel().tolist(),T=T.ravel().tolist(),L=[p.tolist() for p in L],Rp=[p.tolist() for p in R],n=N),open(O+'/real.json','w'))
