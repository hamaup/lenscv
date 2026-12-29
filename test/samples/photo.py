# 印刷物の画像を、机の上で斜めに撮った写真に見せる
import cv2,numpy as np
import os;OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../demo2/')
def cam(tx,ty,rz,f=1.45,fill=.86):
    # 傾けたカメラから見たA4の四隅(画面に対する割合)
    A=cv2.Rodrigues(np.radians(np.array([tx,ty,0.])))[0]@cv2.Rodrigues(np.radians(np.array([0,0,float(rz)])))[0];c=np.array([[-105,-148.5,0],[105,-148.5,0],[105,148.5,0],[-105,148.5,0]])@A.T;D=400.;ox=oy=0.
    for _ in range(200):
        z=c[:,2]+D;x=(c[:,0]+ox)/z*f*1500;y=(c[:,1]+oy)/z*f*1500;D*=1+.5*(max(np.ptp(x)/1500,np.ptp(y)/2000)/fill-1);ox-=.5*(x.max()+x.min())/2*D/f/1500;oy-=.5*(y.max()+y.min())/2*D/f/1500
    return np.c_[x/1500+.5,y/2000+.5]
def shot(src,out,seed,quad,dark,ang,hand=0,W=1500,H=2000):
    r=np.random.default_rng(seed);im=(cv2.imread(src).astype(np.float32)/255)**2.2*.86;h,w=im.shape[:2]
    y,x=np.mgrid[0:H,0:W].astype(np.float32);g=cv2.resize(r.normal(0,1,(H//6,24)).astype(np.float32),(W,H),interpolation=cv2.INTER_CUBIC);g=cv2.GaussianBlur(cv2.resize(r.normal(0,1,(60,W//5)).astype(np.float32),(W,H),interpolation=cv2.INTER_CUBIC),(0,0),1.5)
    wood=np.dstack([np.full_like(x,c) for c in (.045,.085,.16)])*(1+.22*g+.12*np.sin(x/60+2*np.sin(y/700)))[...,None]
    q=np.float32(quad)*[W,H];M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),q.astype(np.float32));k=cv2.warpPerspective(np.ones((h,w),np.float32),M,(W,H),flags=cv2.INTER_AREA);s=cv2.warpPerspective(cv2.GaussianBlur(im,(0,0),1.2),M,(W,H),flags=cv2.INTER_LINEAR)
    sh=cv2.GaussianBlur(np.roll(k,(16,12),(0,1)),(0,0),14);wood*=(1-.55*sh)[...,None];o=wood*(1-k[...,None])+s*k[...,None]
    d=((x/W-.5)*np.cos(ang)+(y/H-.5)*np.sin(ang));L=1-dark*(d+.6)/1.2;L*=1-hand/(1+np.exp(np.clip(((x/W)*.75-(y/H)+.42+.05*np.sin(y/90))*45,-40,40)))
    o=np.clip(o*L[...,None]*np.float32([.9,.98,1.04]),0,1)**(1/2.2)*255;o=cv2.GaussianBlur(o,(0,0),.7)+r.normal(0,2.2,o.shape);cv2.imwrite(OUT+out,np.clip(o,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,84])
shot('doc.png','doc.jpg',1,cam(-34,12,7),.3,.6,.42)
shot('a.png','a.jpg',2,cam(-8,3,-2),.2,2.4)
shot('b.png','b.jpg',3,cam(-26,-14,5),.4,.3)
