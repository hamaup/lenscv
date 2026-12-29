"""第2まとまりの正解をPython版OpenCV 4.12.0で作る: python truth2.py 出力フォルダ"""
import cv2,numpy as np,json,sys,os
from skimage import data
O=sys.argv[1];os.makedirs(O,exist_ok=True);cv2.setNumThreads(1);rng=np.random.default_rng(20261229)
rgba=lambda a:cv2.cvtColor(a,cv2.COLOR_RGB2RGBA if a.ndim==3 else cv2.COLOR_GRAY2RGBA)
blob=open(O+'/data2.bin','wb');pos=0;cases=[]
def put(a):
    global pos
    b=np.ascontiguousarray(a).tobytes();blob.write(b);r=[pos,len(b)];pos+=len(b);return r
def case(name,a,b,big):
    h,w=a.shape[:2];ga,gb=[cv2.cvtColor(i,cv2.COLOR_RGBA2GRAY) for i in(a,b)];T=[]
    sizes={(max(1,w//2),max(1,h//2)),(max(1,w//3),max(1,h//4)),(max(1,w*2//5),max(1,h*3//7)),(max(1,w-1),h),(w,max(1,h*2//3)),(1,1),(w,h)}
    for s in sorted(sizes):
        for c,i in(('4',a),('1',ga)):T.append(dict(f='area',s=s,c=c,o=put(cv2.resize(i,s,interpolation=cv2.INTER_AREA))))
    for r in(0,1,3):
        for c,p,q in(('4',a,b),('1',ga,gb)):
            k=np.ones((2*r+1,)*2,np.uint8);out=np.zeros((h,w),np.uint8)
            for u,v in((p,q),(q,p)):
                lo,hi=cv2.erode(v,k),cv2.dilate(v,k);d=np.maximum(cv2.subtract(lo,u),cv2.subtract(u,hi));out=np.maximum(out,d if c=='1' else d[...,:3].max(2))
            if r==0:assert (out==(cv2.absdiff(p,q) if c=='1' else cv2.absdiff(p,q)[...,:3].max(2))).all()
            T.append(dict(f='difference',r=r,c=c,o=put(out)))
    H=cv2.cvtColor(a[...,:3].astype(np.float32)/255,cv2.COLOR_RGB2HSV)
    for h0,h1,s0,s1,v0,v1 in((340,20,.25,1,.2,1),(100,140,.3,1,.1,.9),(0,360,.5,1,0,1),(200,199,0,.4,.5,1),(20,20,0,1,0,1)):
        m=((H[...,0]>=h0)&(H[...,0]<=h1) if h0<=h1 else (H[...,0]>=h0)|(H[...,0]<=h1))&(H[...,1]>=s0)&(H[...,1]<=s1)&(H[...,2]>=v0)&(H[...,2]<=v1)
        e=1e-4;near=np.zeros((h,w),bool)
        for c,l,z in((0,(h0,h1),.02),(1,(s0,s1),e),(2,(v0,v1),e)):
            for t in l:near|=abs(H[...,c]-t)<z
        T.append(dict(f='colorMask',a=dict(hue=[h0,h1],saturation=[s0,s1],value=[v0,v1]),o=put((m*255).astype(np.uint8)),near=put(near.astype(np.uint8))))
    for tw,th in((min(w,3),min(h,2)),(max(1,w//3),max(1,h//3)),(w,max(1,h//2)),(max(1,w//7),h)):
        x,y=int(rng.integers(0,w-tw+1)),int(rng.integers(0,h-th+1))
        for c,i in(('4',a),('1',ga)):
            t=i[y:y+th,x:x+tw]
            if c=='4':i,t=i[...,:3],t[...,:3]
            if t.reshape(-1,t.shape[2] if t.ndim==3 else 1).std(0).max()==0:continue
            i,t=np.ascontiguousarray(i),np.ascontiguousarray(t)
            r=cv2.matchTemplate(i,t,cv2.TM_CCOEFF_NORMED)
            if big and tw*th<=6: # 本家は小数の誤差が大きい(最大0.04)ので、64bitの直接計算を正解にする
                z=np.lib.stride_tricks.sliding_window_view(i.reshape(h,w,-1).astype(float),(th,tw),(0,1)).transpose(0,1,3,4,2);z=z-z.mean((2,3),keepdims=True);q=t.reshape(th,tw,-1).astype(float);q=q-q.mean((0,1))
                d=np.sqrt((z**2).sum((2,3,4))*(q**2).sum());e=np.where(d>0,(z*q).sum((2,3,4))/np.where(d>0,d,1),0).astype(np.float32);print('本家と直接計算の差',name,c,abs(r-e).max());r=e
            T.append(dict(f='match',x=x,y=y,w=tw,h=th,c=c,o=put(r)))
    cases.append(dict(n=name,w=w,h=h,a=put(a),b=put(b),t=T))
P=[cv2.resize(rgba(getattr(data,n)()),(643,481),interpolation=cv2.INTER_CUBIC) for n in('astronaut','coffee','coins','page')]
for i,p in enumerate(P):case(f'写真{i}',p,cv2.GaussianBlur(np.roll(p,1,1),(3,3),0),True)
for i in range(300):
    w,h=[int(x) for x in rng.integers(1,60,2)];a=rng.integers(0,256,(h,w,4),np.uint8)
    if i%3==1:a=np.clip((cv2.GaussianBlur(a,(5,5),0).reshape(h,w,4).astype(int)-128)*4+128,0,255).astype(np.uint8)
    if i%7==2:a[:]=a[0,0]
    if i%7==3:a[...,:3]=a[...,:1]
    case(f'乱数{i}({w}x{h})',a,np.clip(a.astype(int)+rng.integers(-40,41,a.shape),0,255).astype(np.uint8),False)
json.dump(dict(cv=cv2.__version__,cases=cases),open(O+'/cases2.json','w'));blob.close();print(cv2.__version__,len(cases),pos//10**6,'MB')
