# 同じ張り紙を違う角度から撮った2枚の合成写真を作る。使い方: python changes.py 出力フォルダ 組の数 種
import sys,json,os,cv2,numpy as np
O,N,SEED=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]);os.makedirs(O,exist_ok=True);W,H=1200,1600
WORDS='invoice order total delivery paper report garden station meeting water number monday system price school window'.split()
def page(r,w=1050,h=1485):
    p=np.full((h,w,3),245,np.uint8);cv2.putText(p,'NOTICE '+str(r.integers(100,999)),(int(w*.1),int(h*.09)),0,w/700,(30,30,30),4,16)
    a=int(w*r.uniform(.6,.66));cv2.rectangle(p,(a,int(h*.18)),(a+int(w*.26),int(h*.36)),tuple(int(v) for v in r.integers(40,190,3)),-1);y=h*.16
    while y<h*.93:
        x=w*.1;lim=.57 if y<h*.4 else .9
        while True:
            s=str(r.choice(WORDS));tw=cv2.getTextSize(s,0,.7,1)[0][0]
            if x+tw>w*lim:break
            cv2.putText(p,s,(int(x),int(y)),0,.7,(30,30,30),1,16);x+=tw+13
        y+=h*.028
    return p
def shoot(r,flat,tilt,turn,drop):
    h,w=flat.shape[:2];X=np.float32([[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]]);a,z,t=r.uniform(0,6.28),np.radians(turn+r.uniform(-6,6)),np.radians(tilt)
    R=lambda q:np.array([[np.cos(q),-np.sin(q)],[np.sin(q),np.cos(q)]]);X=X@R(z).T@R(-a).T;f=1.2*H;k=.8
    while True:
        d=f/(k*min(W,H)/min(w,h) if turn%180==0 else k*W/h);Z=d+X[:,0]*np.sin(t);q=np.c_[X[:,0]*np.cos(t),X[:,1]]@R(a).T*f/Z[:,None]+[W/2+r.uniform(-15,15),H/2+r.uniform(-15,15)]
        if q.min()>30 and (q<[W-30,H-30]).all():break
        k*=.97
    M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),np.float32(q*2));p=cv2.warpPerspective(np.float32(flat),M,(2*W,2*H));m=cv2.warpPerspective(np.ones((h,w),np.float32),M,(2*W,2*H))
    p=cv2.resize(p,(W,H),interpolation=3);m=cv2.resize(m,(W,H),interpolation=3)[...,None];n=cv2.GaussianBlur(r.normal(0,1,(H,W)),(0,0),15,sigmaY=1.2)*40
    y,x=np.mgrid[0:H,0:W];b=r.uniform(0,6.28);l=1-drop*np.clip((x/W-.5)*np.cos(b)+(y/H-.5)*np.sin(b)+.5,0,1);im=((np.float32([55,80,115])+n[...,None])*(1-m)+p)*l[...,None]
    im=cv2.GaussianBlur(np.float32(im),(0,0),.8)+r.normal(0,2,(H,W,1));im=cv2.imdecode(cv2.imencode('.jpg',np.clip(im,0,255).astype(np.uint8),[1,90])[1],1);return im,np.float32(q)
C=[]
for i in range(N):
    r=np.random.default_rng(SEED*1000+i);p=page(r);h,w=p.shape[:2];a=p.copy();B=[];n=i%5
    while len(B)<n:
        bw,bh=int(r.uniform(.06,.13)*w),int(r.uniform(.035,.07)*h);x,y=int(r.uniform(.12,.8)*w),int(r.uniform(.42,.86)*h)
        if any(abs(x-c[0])<.2*w and abs(y-c[1])<.12*h for c in B):continue
        c=[(40,40,200),(30,140,30),(20,20,20)][len(B)%3]
        if len(B)%2:cv2.ellipse(a,(x+bw//2,y+bh//2),(bw//2,bh//2),0,0,360,c,-1,16)
        else:cv2.rectangle(a,(x,y),(x+bw,y+bh),c,-1)
        B.append([x,y,bw,bh])
    turn=[0,0,90,180,270][i//5%5];b,q=shoot(r,p,r.uniform(3,15),0,.1);c,_=shoot(r,a,r.uniform(8,20),turn,.15)
    M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),q);T=[]
    for x,y,u,v in B:
        z=cv2.perspectiveTransform(np.float32([[[x,y],[x+u,y],[x+u,y+v],[x,y+v]]]),M)[0];T.append([*map(float,(*z.min(0),*(z.max(0)-z.min(0))))])
    for s,im in(('a',b),('b',c)):cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tofile(f'{O}/{i}{s}.raw')
    C.append(dict(turn=turn,want=T))
json.dump(dict(W=W,H=H,cases=C),open(f'{O}/changes.json','w'))
