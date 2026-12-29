"""奥行きの正解と OpenCV の結果: python stereo-depth.py 出力フォルダ [aloeのフォルダ]"""
import cv2,numpy as np,json,sys,time
from skimage import data
O=sys.argv[1];cv2.setNumThreads(1);out=[];f=open(O+'/depth.bin','wb')
S=[];l,r,g=data.stereo_motorcycle();S.append(('motorcycle',cv2.cvtColor(l,cv2.COLOR_RGB2GRAY),cv2.cvtColor(r,cv2.COLOR_RGB2GRAY),np.where(np.isfinite(g),g,0).astype(np.float32),0,96))
if len(sys.argv)>2:
    A=sys.argv[2];l,r=[cv2.imread(f'{A}/aloe{k}.jpg',0) for k in 'LR'];g=cv2.imread(A+'/aloeGT.png',0).astype(np.float32);S.append(('aloe',l,r,g,0,224))
    l,r,g=[cv2.resize(v,None,fx=.5,fy=.5,interpolation=i) for v,i in((l,cv2.INTER_AREA),(r,cv2.INTER_AREA),(g,cv2.INTER_NEAREST))];S.append(('aloe半分',l,r,g/2,0,112))
for n,l,r,g,lo,D in S:
    b=5;m=cv2.StereoSGBM_create(lo,D,b,8*b*b,32*b*b,1,63,10,100,2,cv2.STEREO_SGBM_MODE_HH);t=time.time();d=m.compute(l,r).astype(np.float32)/16;t=time.time()-t;m2=cv2.StereoSGBM_create(lo,D,b,8*b*b,32*b*b,1,63,10,100,2);t2=time.time();m2.compute(l,r);t2=time.time()-t2
    d[d<lo]=-1e9;print(n,l.shape,'本家ミリ秒',t*1e3,t2*1e3);o=f.tell()
    for a in(l,r,g,d):f.write(np.ascontiguousarray(a).tobytes());f.write(b'\0'*(-f.tell()%4))
    out.append(dict(n=n,w=l.shape[1],h=l.shape[0],at=o,lo=lo,D=D))
json.dump(out,open(O+'/depth.json','w'))
