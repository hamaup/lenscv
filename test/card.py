# 黒いカード(85.6×54mm)をスマホで撮った想定: 影・反射・端の近さを1つずつ。lifted は少し浮いたカードの影が2辺に付く
import cv2,numpy as np,json,sys,os
from multiprocessing import Pool
cv2.setNumThreads(1);S=8;O=sys.argv[1]+'/'
def make(a):
    sc,seed=a;r=np.random.default_rng([seed,7,sum(map(ord,sc))]);U=r.uniform;SW,SH=210,297
    pc=np.empty((SH*S,SW*S,3),np.float32);pc[:]=(.93,.93,.92);yy,xx=np.mgrid[0:SH*S,0:SW*S].astype(np.float32)/S
    an=np.radians(U(-20,20));cx,cy=105+U(-10,10),148+U(-30,30);l,b=85.6,54.
    if sc=='nearedge':cx=l/2+U(1.,6);an=0;cy=150
    R=np.array([[np.cos(an),-np.sin(an)],[np.sin(an),np.cos(an)]]);u=(xx-cx)*R[0,0]+(yy-cy)*R[1,0];v=(xx-cx)*R[0,1]+(yy-cy)*R[1,1]
    q=np.hypot(np.maximum(abs(u)-l/2+3,0),np.maximum(abs(v)-b/2+3,0))-3;m=np.clip(.5-q*S,0,1)[...,None]
    col=np.full_like(pc,.05);
    if sc.startswith('gloss'):  # 天井の明かりや窓が映る
        k={'gloss30':.3,'gloss60':.6,'gloss90':.9}[sc];d=(u*np.cos(.7)+v*np.sin(.7)-U(-15,15));col+=(k*np.exp(-(d/U(8,18))**4))[...,None]
    if sc=='haze':col+=.45   # 全体が白っぽく反射
    if sc=='haze2':col+=.62
    pc=pc*(1-m)+col*m
    light=1-U(.05,.2)*yy/SH
    if sc.startswith('phone'): # 撮る人とスマホの影が端からカードまで
        de={'phone20':.2,'phone35':.35,'phone50':.5}[sc];w=U(35,55);so=U(6,20);d=np.minimum(w-abs(xx-cx-U(-20,20)),yy-(cy-U(20,50)));light=light*(1-de/(1+np.exp(np.clip(-d/so*4,-50,50))))
    if sc=='half30':d=xx-cx-U(-30,30);light=light*(1-.35/(1+np.exp(np.clip(-d/U(2,8)*4,-50,50))))
    if sc=='lifted':
        a2,b2=u+U(1.5,3.5),v+U(1.5,3.5);g=np.hypot(np.maximum(abs(a2)-l/2+3,0),np.maximum(abs(b2)-b/2+3,0))-3;light=light*(1-.5*np.clip(.5-g*2,0,1))
    pc=pc*light[...,None].astype(np.float32)
    W,H=1500,2000;f=.75*H;ax=U(0,6.28);T=np.radians(U(3,25));A=cv2.Rodrigues(T*np.array([np.cos(ax),np.sin(ax),0]))[0]@cv2.Rodrigues(np.radians(U(-6,6))*np.array([0,0,1.]))[0];D=320.
    cor=np.array([[-1,-1],[1,-1],[1,1],[-1,1]])*[SW/2,SH/2]
    for _ in range(60):
        p=np.c_[cor,np.zeros(4)]@A.T;x=p[:,:2]*f/(D+p[:,2:]);D*=1+(max(np.abs(x[:,0]).max()/(W/2),np.abs(x[:,1]).max()/(H/2))/.88-1)*.7
    HM=np.array([[1,0,W/2],[0,1,H/2],[0,0,1.]])@np.array([[f*A[0,0],f*A[0,1],0],[f*A[1,0],f*A[1,1],0],[A[2,0],A[2,1],D]])@np.array([[1/S,0,-SW/2],[0,1/S,-SH/2],[0,0,1.]])
    im=cv2.warpPerspective(cv2.GaussianBlur(pc,(0,0),2),HM,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=(.3,.24,.2));im=(np.clip(im,0,1)**(1/2.2) if seed%2 else im*.95)*255
    im=np.clip(cv2.GaussianBlur(im,(0,0),.8)+r.normal(0,2,im.shape),0,255).astype(np.uint8);n=f'{O}{sc}_{seed}';np.dstack([im,np.full((H,W),255,np.uint8)]).tofile(n+'.raw')
    json.dump(dict(sc=sc,seed=seed,w=W,h=H),open(n+'.json','w'))
if __name__=='__main__':
    os.makedirs(O,exist_ok=True);J=['plain','phone20','phone35','phone50','half30','lifted','gloss30','gloss60','gloss90','haze2']
    with Pool(4) as p:p.map(make,[(s,i) for s in J for i in range(4)],1)
