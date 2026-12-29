# 白い紙の上の白い物。使い方: pale.py 出力先 [枚数] [種]
import cv2,numpy as np,json,sys,os
from multiprocessing import Pool
cv2.setNumThreads(1);S=8;O=sys.argv[1]+'/';N=int(sys.argv[2]) if len(sys.argv)>2 else 12;K0=int(sys.argv[3]) if len(sys.argv)>3 else 0
def make(a):
    sc,seed=a;r=np.random.default_rng([seed,47,sum(map(ord,sc))]);U=r.uniform;SW,SH=210,297;yy,xx=np.mgrid[0:SH*S,0:SW*S].astype(np.float32)/S
    P=.86;pc=np.empty((SH*S,SW*S,3),np.float32);pc[:]=(P,P*.99,P*.97);light=np.ones((SH*S,SW*S),np.float32);items=[];used=[]
    lit=U(0,6.28);blur=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s*S)
    n=0 if sc in('blank','shadow','wrinkle') else int(r.integers(1,4))
    for _ in range(n):
        for _ in range(300):
            w=U(30,95);h=max(20,w*U(.45,1));R=np.hypot(w,h)/2;x,y=U(R+8,SW-R-8) if R<96 else SW/2,U(R+8,SH-R-8)
            if all(np.hypot(x-p,y-q)>R+t+10 for p,q,t in used):break
        else:continue
        used.append((x,y,R));an=U(0,np.pi);c,s=np.cos(an),np.sin(an);u=(xx-x)*c+(yy-y)*s;v=-(xx-x)*s+(yy-y)*c;rnd=r.random()<.35;dark=sc=='mixed' and _%2==0
        if rnd:h=w;q=np.hypot(u,v)-w/2
        else:rr=U(.5,5);q=np.hypot(np.maximum(abs(u)-w/2+rr,0),np.maximum(abs(v)-h/2+rr,0))-rr
        m=np.clip(.5-q*S,0,1)
        # 影: 物の縁から外へ、光と反対側に伸びる
        o=U(.3,4);t=U(.05,.35);d=q*0+1e9;sx,sy=np.cos(lit)*o,np.sin(lit)*o;sh=blur(cv2.warpAffine(m,np.float32([[1,0,sx*S],[0,1,sy*S]]),(SW*S,SH*S)),o*U(.25,.6));light*=1-t*sh*(1-m)
        tone=U(-.08,.08) if not dark else -.75;col=np.float32([P*(1+tone+U(-.015,.015)) for _ in 'rgb'])
        # 縁: 面取りの明るい線と暗い線。向きで強さが変わる
        nx,ny=np.gradient(blur(m,.15))[::-1];g=np.hypot(nx,ny)+1e-6;face=(nx*np.cos(lit)+ny*np.sin(lit))/g;wd=U(.15,.5);rim=np.clip(1-abs(q+wd/2)/wd*2+1,0,1)*(m>0);k=U(.08,.3)
        body=np.ones_like(pc)*col*(1+(rim*(k*face-.05)))[...,None]
        for _ in range(int(r.integers(0,9)) if not dark else 0): # 印刷
            bx,by,bw,bh=U(-w*.35,w*.35),U(-h*.35,h*.35),U(3,w*.4),U(.8,4)
            if rnd and np.hypot(abs(bx)+bw/2,abs(by)+bh/2)>w/2-2 or not rnd and (abs(bx)+bw/2>w/2-2 or abs(by)+bh/2>h/2-2):continue
            z=(abs(u-bx)<bw/2)&(abs(v-by)<bh/2);
            if r.random()<.6:z&=np.sin(u*U(3,6))+np.sin(v*U(2,5)+u*2)>-.4
            body[z]=np.float32(U(.03,.5,3))
        pc=pc*(1-m[...,None])+body*m[...,None];items.append(dict(name='dark' if dark else 'pale',l=float(max(w,h)),b=float(min(w,h)),x=float(x),y=float(y),round=bool(rnd)))
    if sc in('shadow','mixed') or r.random()<.3:
        b=U(0,6.28);d=(xx-SW/2)*np.cos(b)+(yy-SH/2)*np.sin(b)-U(-60,60);light*=1-U(.1,.5)/(1+np.exp(np.clip(-d/U(4,25)*4,-40,40)))
    if sc=='wrinkle':
        z=sum(blur(r.normal(0,1,(SH*S//8,SW*S//8)),0) if 0 else cv2.resize(cv2.GaussianBlur(r.normal(0,1,(SH,SW)).astype(np.float32),(0,0),k),(SW*S,SH*S))*k*w for k,w in((12,.10),(5,.05),(2,.02)));light*=np.clip(1+z,.6,1.15)
        for _ in range(3):b=U(0,3.14);d=(xx-U(40,170))*np.cos(b)+(yy-U(40,250))*np.sin(b);light*=1-U(.02,.1)*np.exp(-(d/U(.4,1.5))**2)
    b=U(0,6.28);light*=1-U(0,.35)*((xx-105)/105*np.cos(b)+(yy-148)/148*np.sin(b)+1)/2;pc*=light[...,None]
    W,H=1500,2000;f=.75*H;ax=U(0,6.28);A=cv2.Rodrigues(np.radians(U(1,20))*np.array([np.cos(ax),np.sin(ax),0]))[0]@cv2.Rodrigues(np.radians(U(-6,6))*np.array([0,0,1.]))[0];D=320.;cor=np.array([[-1,-1],[1,-1],[1,1],[-1,1]])*[SW/2,SH/2]
    for _ in range(60):
        p=np.c_[cor,np.zeros(4)]@A.T;x=p[:,:2]*f/(D+p[:,2:]);D*=1+(max(abs(x[:,0]).max()/(W/2),abs(x[:,1]).max()/(H/2))/.88-1)*.7
    HM=np.array([[1,0,W/2],[0,1,H/2],[0,0,1.]])@np.array([[f*A[0,0],f*A[0,1],0],[f*A[1,0],f*A[1,1],0],[A[2,0],A[2,1],D]])@np.array([[1/S,0,-SW/2],[0,1/S,-SH/2],[0,0,1.]])
    im=cv2.warpPerspective(cv2.GaussianBlur(pc,(0,0),1.2),HM,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=(.3,.22,.15))
    im=np.clip(im,0,1)**(1/2.2)*255;im=np.clip(cv2.GaussianBlur(im,(0,0),U(.5,1))+r.normal(0,U(.8,2.2),im.shape),0,255).astype(np.uint8);n=f'{O}{sc}_{seed}'
    np.dstack([im,np.full((H,W),255,np.uint8)]).tofile(n+'.raw');json.dump(dict(sc=sc,seed=int(seed),w=W,h=H,items=items),open(n+'.json','w'))
    if seed==K0:cv2.imwrite(n+'.jpg',cv2.resize(im[...,::-1],(480,640),interpolation=cv2.INTER_AREA))
if __name__=='__main__':
    os.makedirs(O,exist_ok=True)
    with Pool(4) as p:p.map(make,[(s,K0+i) for s in ['pale','mixed','blank','shadow','wrinkle'] for i in range(N if s=='pale' else max(4,N//3))],1)
