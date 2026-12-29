# カードを物差しにする試験。紙の縁が浮いた写真を、1画素ずつ光線をたどって作る。使い方: ruler.py 出力先 [枚数] [種]
import cv2,numpy as np,json,sys,os
from multiprocessing import Pool
cv2.setNumThreads(1);S=8;O=sys.argv[1]+'/';N=int(sys.argv[2]) if len(sys.argv)>2 else 12;K0=int(sys.argv[3]) if len(sys.argv)>3 else 0
def make(a):
    sc,seed=a;r=np.random.default_rng([seed,31,sum(map(ord,sc))]);U=r.uniform;SW,SH=(297,420) if sc=='a3' else (U(200,228),U(285,315)) if sc=='size' else (210,297);hw,hh=SW/2,SH/2
    # 浮き: 左右の縁、上下の縁、どれか1つの角
    top=0 if sc in('flat','size','shade') or sc in('twocards','nocard','lookalike','bitten','a3') and seed%2==0 else 3 if sc=='mild' else 15;hx=[U(0,top) for _ in 'ab'];hy=[U(0,top) for _ in 'ab'];hc=U(0,top)*(r.random()<.4 and sc!='mild');cs=[r.choice([-1,1]) for _ in 'ab']
    # pw=2: 紙全体がゆるく反る(物の下も傾く)、pw=6: 縁だけがめくれる
    pw=2 if sc=='bow' else U(3,7)
    def z(x,y):
        a=np.where(x<0,hx[0],hx[1])*abs(x/hw)**pw;b=np.where(y<0,hy[0],hy[1])*abs(y/hh)**pw;c=hc*np.clip((cs[0]*x/hw+cs[1]*y/hh)-.9,0,None)**2
        return a+b+c
    def flatten(x,y): # 紙は伸びないので、浮いた分だけ上から見た幅が縮む
        
        g=lambda t,h,w:t+np.sign(t)*pw*pw*h**2/(2*(2*pw-1)*w)*abs(t/w)**(2*pw-1)
        return g(x,np.where(x<0,hx[0],hx[1]),hw),g(y,np.where(y<0,hy[0],hy[1]),hh)
    yy,xx=np.mgrid[0:int(SH*S),0:int(SW*S)].astype(np.float32)/S;xx-=hw;yy-=hh;pc=np.empty((int(SH*S),int(SW*S),3),np.float32);pc[:]=(.93,.93,.92);items=[];holes=[]
    def rect(cx,cy,w,h,an,col,rr,name):
        c,s=np.cos(an),np.sin(an);u=(xx-cx)*c+(yy-cy)*s;v=-(xx-cx)*s+(yy-cy)*c;q=np.hypot(np.maximum(abs(u)-w/2+rr,0),np.maximum(abs(v)-h/2+rr,0))-rr;m=np.clip(.5-q*S,0,1)[...,None];pc[:]=pc*(1-m)+np.float32(col)*m
        items.append(dict(name=name,l=max(w,h),b=min(w,h),x=float(cx),y=float(cy)));R=np.hypot(w,h)/2;holes.append((cx,cy,R))
    def place(R,lim):
        for _ in range(4000):
            x,y=U(-hw+R+6,hw-R-6),U(-hh+R+6,hh-R-6)
            if all(np.hypot(x-p,y-q)>R+t+2 for p,q,t in holes) and (not holes or np.hypot(x-holes[0][0],y-holes[0][1])<R+holes[0][2]+lim):return x,y
        return None
    dark=lambda:tuple(U(.02,.12,3)) if r.random()<.5 else tuple(np.roll([U(.25,.5),U(.03,.08),U(.03,.08)],r.integers(3)))
    if sc!='nocard':
        x0,y0,a0=U(-25,25),U(-45,45),U(0,np.pi);rect(x0,y0,85.6,53.98,a0,dark(),3.18,'card');cu=(xx-x0)*np.cos(a0)+(yy-y0)*np.sin(a0);cv_=-(xx-x0)*np.sin(a0)+(yy-y0)*np.cos(a0)
    if sc=='twocards':
        p=place(50.6,60)
        if p:rect(*p,85.6,53.98,U(0,np.pi),dark(),3.18,'card2')
    if sc=='lookalike': holes.clear();items.clear();pc[:]=(.93,.93,.92);k=U(.55,1.6);k=k if abs(k-1)>.03 else .9;rect(0,0,85.6*k,53.98*k,U(0,np.pi),dark(),3,'fake')
    if sc=='bitten': # 一部が白いもので隠れたカード
        t=U(4,25);x,y=items[0]['x'],items[0]['y'];m=(abs(xx-x-U(-30,30))<t/2)[...,None];pc[:]=np.where(m,np.float32((.93,.93,.92)),pc)
    for _ in range(3):
        w=U(20,60);h=w*U(.35,.95);p=place(np.hypot(w,h)/2,30 if sc!='far' else 400)
        if p is None or sc in('lookalike',) and _:continue
        rect(*p,w,h,U(0,np.pi),dark(),U(0,2),'obj')
    if sc=='shade': # カードの2辺にうすい影が付く
        it=items[0];o1,o2=U(.4,3),U(.4,3);t=U(.15,.6);bl=U(.3,2.5);q=np.hypot(np.maximum(abs(cu-o1*r.choice([-1,1]))-42.8+3,0),np.maximum(abs(cv_-o2*r.choice([-1,1]))-27+3,0))-3;k=t/(1+np.exp(np.clip(q/bl*4,-40,40)));out=np.hypot(np.maximum(abs(cu)-42.8+3,0),np.maximum(abs(cv_)-27+3,0))-3;pc*=(1-k*np.clip(.5+out*S,0,1))[...,None].astype(np.float32)
    light=1-U(0,.25)*(np.cos(b:=U(0,6.28))*xx/hw+np.sin(b)*yy/hh+1)/2;pc*=light[...,None].astype(np.float32);pc=cv2.GaussianBlur(pc,(0,0),2)
    W,H=1500,2000;f=.75*H;ax=U(0,6.28);A=cv2.Rodrigues(np.radians(U(1,22))*np.array([np.cos(ax),np.sin(ax),0]))[0]@cv2.Rodrigues(np.radians(U(-6,6))*np.array([0,0,1.]))[0];D=320.
    e=np.linspace(-1,1,21);bx=np.r_[e*hw,e*hw,0*e-hw,0*e+hw];by=np.r_[0*e-hh,0*e+hh,e*hh,e*hh];P=np.c_[bx,by,-z(bx,by)] # カメラの向きは +z、浮きはカメラ側(-z)
    for _ in range(60):
        p=P@A.T;x=p[:,:2]*f/(D+p[:,2:]);D*=1+(max(abs(x[:,0]).max()/(W/2),abs(x[:,1]).max()/(H/2))/.9-1)*.7
    v,u=np.mgrid[0:H,0:W].astype(np.float64);d=np.stack([(u-W/2)/f,(v-H/2)/f,np.ones_like(u)],-1)@A;c0=np.array([0,0,-D])@A;zz=np.zeros((H,W))
    for _ in range(14):
        t=(-zz-c0[2])/d[...,2];X=c0[0]+t*d[...,0];Y=c0[1]+t*d[...,1];zz=.3*zz+.7*z(np.clip(X,-hw,hw),np.clip(Y,-hh,hh))
    X,Y=flatten(X,Y);im=cv2.remap(pc,np.float32((X+hw)*S-.5),np.float32((Y+hh)*S-.5),cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=(.2,.15,.12))
    im=(np.clip(im,0,1)**(1/2.2) if seed%2 else im*.95)*255;im=np.clip(cv2.GaussianBlur(im,(0,0),.8)+r.normal(0,2,im.shape),0,255).astype(np.uint8);n=f'{O}{sc}_{seed}'
    np.dstack([im,np.full((H,W),255,np.uint8)]).tofile(n+'.raw');json.dump(dict(sc=sc,seed=int(seed),w=W,h=H,items=items,lift=[*hx,*hy,hc],pw=float(pw),D=D),open(n+'.json','w'))
    if seed==K0:cv2.imwrite(n+'.jpg',cv2.resize(im[...,::-1],(375,500),interpolation=cv2.INTER_AREA))
if __name__=='__main__':
    os.makedirs(O,exist_ok=True);J=['near','bow','mild','size','shade','flat','far','twocards','nocard','lookalike','bitten','a3']
    with Pool(4) as p:p.map(make,[(s,K0+i) for s in J for i in range(N if s in('near','bow','mild','size','shade') else max(4,N//3))],1)
