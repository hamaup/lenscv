"""難しい場面の合成写真その2(2回目の点検役が書いたもの): python hard2.py 出力フォルダ。答え合わせは hard.mjs"""
import cv2,numpy as np,json,sys,os
from multiprocessing import Pool
cv2.setNumThreads(1);S=12;O=sys.argv[1]+'/'
def rot(a):a=np.radians(a);return np.array([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]])
def make(a):
    sc,seed=a;r=np.random.default_rng([seed,991,sum(map(ord,sc))]);U=r.uniform
    W,H=1600,1200;SW,SH=297,210;paper=np.array([.95,.95,.94]);pc=np.empty((SH*S,SW*S,3),np.float32);pc[:]=paper
    P=lambda q:np.round(np.asarray(q)*S*16-8).astype(np.int32)
    poly=lambda q,c,im=None:cv2.fillPoly(pc if im is None else im,[P(q)],tuple(map(float,np.atleast_1d(c))) ,cv2.LINE_AA,4)
    shapes=[]
    def add(cx,cy,w,h,k='rect',an=None,c=None):
        R=rot(U(-90,90) if an is None else an);t=np.linspace(0,2*np.pi,241)[:-1]
        q=np.c_[np.cos(t)*w/2,np.sin(t)*h/2] if k=='disc' else np.array([[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]])
        q=q@R.T+[cx,cy];shapes.append(dict(cx=cx,cy=cy,l=max(w,h),b=min(w,h),k=k,q=q,c=np.full(3,ref) if c is None else np.array(c),R=R))
    ref=U(.05,.2);base=sc.split('-')[0]
    def scatter(n,wr,hr,cf=lambda i:None,pad=5,tries=3000):
        pl=[]
        for _ in range(tries):
            if len(pl)>=n:break
            w=U(*wr);h=min(w,U(*hr));k='disc' if r.random()<.3 else 'rect'
            if k=='disc':h=w=min(w,hr[1])
            rd=np.hypot(w,h)/2;x,y=U(rd+7,SW-rd-7),U(rd+7,SH-rd-7)
            if all(np.hypot(x-a,y-b)>rd+c+pad for a,b,c in pl):pl.append((x,y,rd));add(x,y,w,h,k,c=cf(len(pl)-1))
    if base in FX:FX[base](add,paper,U,float(sc.split('-')[1]),SW,SH)
    elif base=='near':
        g=U(.2,2.5);an=U(-90,90);R=rot(an);w,h,h2=U(30,70),U(15,30),U(15,30);c=np.array([SW/2+U(-30,30),SH/2+U(-20,20)]);add(*c,w,h,an=an);d=R@[0,(h+h2)/2+g];add(*(c+d),w,h2,an=an)
    elif base=='touch':
        an=U(-90,90);R=rot(an);w,h=U(30,70),U(15,30);c=np.array([SW/2,SH/2]);add(*c,w,h,an=an);add(*(c+R@[0,h]),w*.7,h,an=an)
    elif base=='tiny':scatter(6,(3.6,9),(3,7))
    elif base=='tinymix':scatter(1,(50,60),(30,35));scatter2=None;w=U(2,3);add(*( [20,20] if np.hypot(shapes[0]['cx']-20,shapes[0]['cy']-20)>50 else [270,190]),w,w)
    elif base=='many':scatter(35,(8,30),(5,18),pad=2)
    elif base=='big':add(SW/2,SH/2,U(200,270),U(120,175),an=U(-3,3))
    elif base=='bigone':add(SW/2,SH/2,U(120,190),U(80,120),an=U(-15,15))
    elif base=='colors':scatter(5,(20,55),(14,40),cf=lambda i:r.uniform(.03,.7,3)*r.choice([.4,.7,1]))
    elif base=='midgray':
        L=[.08,.3,.5,.6];scatter(4,(25,55),(18,40),cf=lambda i:np.full(3,L[i%4]))
    elif base in('twotone','twotone2','stripe','whiteband','glare','gloss','border','printed','printedgray'):scatter(3,(40,80),(20,40))
    else:scatter(4,(18,70),(12,40))
    if base in('contact','contacthard'): # 接触影: 縁から離れるほど薄い
        m=np.zeros(pc.shape[:2],np.float32);L=U(1,4);an=U(0,6.28);d=np.array([np.cos(an),np.sin(an)])*L
        n=10
        for i in range(1,n+1):
            mm=np.zeros_like(m)
            for s in shapes:cv2.fillPoly(mm,[cv2.convexHull(P(np.r_[s['q'],s['q']+d*i/n]))],1.,cv2.LINE_AA,4)
            m+=mm/n
        m=cv2.GaussianBlur(m,(0,0),.3*S);U(.3,.7);pc*=(1-float(sc.split('-')[1])/100*m)[...,None]
    for i,s in enumerate(shapes):
        poly(s['q'],s['c']);R=s['R'];c=np.array([s['cx'],s['cy']]);X,Y=s['l']/2,s['b']/2;bx=lambda x0,x1,y0,y1:np.array([[x0,y0],[x1,y0],[x1,y1],[x0,y1]])@R.T+c
        if s['k']!='rect' or base in FX and base!='two':continue
        if base=='two':poly(bx(X*.3,X,-Y,Y),paper*(1-float(sc.split('-')[1])/100)) # 端が薄い色
        if base=='twotone':poly(bx(X*.2,X,-Y,Y),{0:(.95,.75,.1),1:(.7,.7,.7),2:(.9,.5,.4)}[i%3])     # 道具の柄など: 片側が明るい色
        if base=='twotone2':poly(bx(X*.4,X,-Y,Y),np.full(3,U(.78,.86)))
        if base=='stripe':poly(bx(-X*.7,X*.7,-Y*.3,Y*.3),paper*.95)   # 白い文字帯
        if base=='whiteband':poly(bx(-X*.1,X*.1,-Y,Y),paper*.97)       # 白い帯が横切る
        if base in('printed','printedgray'):                          # 絵柄のあるカード: 縁の色、文字、白い丸
            if base=='printed':poly(s['q'],[(.45,.25,.1),(.1,.2,.5),(.6,.1,.12),(.1,.4,.2)][i%4])
            for j in range(4):
                y0=-Y*.7+j*Y*.4;poly(bx(-X*.8,X*(.1+.2*j),y0,y0+Y*.13),paper*(.95 if j%2 else .6))
            tt=np.linspace(0,6.283,60);poly(np.c_[X*.6+np.cos(tt)*Y*.3,Y*.3+np.sin(tt)*Y*.3]@R.T+c,(.95,.8,.2))
        if base=='border':                                            # 白っぽい縁取り+中が濃い(シール、カード)
            poly(s['q'],(.8,.8,.8));z=2;poly(bx(-X+z,X-z,-Y+z,Y-z),s['c'])
    T={'tilt35':35,'tilt40':40,'tilt45':45}.get(base,U(0,25));ax=rot(U(0,360))@[1,0]
    f=.75*W;A=cv2.Rodrigues(np.radians(T)*np.array([*ax,0]))[0]@cv2.Rodrigues(np.radians(U(-15,15))*np.array([0,0,1.]))[0]
    cor=np.array([[-1,-1],[1,-1],[1,1],[-1,1]])*[SW/2,SH/2];D=300.;fill=U(.3,.45) if base=='far' else U(.45,.6) if base=='far2' else U(.68,.85)
    for _ in range(80):
        p=np.c_[cor,np.zeros(4)]@A.T;x=p[:,:2]*f/(D+p[:,2:]);m=max(np.abs(x[:,0]).max()/(W/2),np.abs(x[:,1]).max()/(H/2));D*=1+(m/fill-1)*.7
    IH=np.linalg.inv(np.array([[f*A[0,0],f*A[0,1],0],[f*A[1,0],f*A[1,1],0],[A[2,0],A[2,1],D]]));N=2
    gx,gy=np.meshgrid((np.arange(W*N)+.5)/N-W/2,(np.arange(H*N)+.5)/N-H/2);w=IH[2,0]*gx+IH[2,1]*gy+IH[2,2];u=(IH[0,0]*gx+IH[0,1]*gy+IH[0,2])/w;t=(IH[1,0]*gx+IH[1,1]*gy+IH[1,2])/w
    src=pc
    if base in('far','far2'):src=cv2.GaussianBlur(pc,(0,0),S*.1)
    im=cv2.remap(src,((u+SW/2)*S-.5).astype(np.float32),((t+SH/2)*S-.5).astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    on=(np.abs(u)<=SW/2)&(np.abs(t)<=SH/2);im=np.where(on[...,None],im,np.array([.3,.28,.26])*(1+.12*np.sin(t*.35+np.sin(u*.02)*3))[...,None]).astype(np.float32)
    an=U(0,6.28);light=1-U(.05,.35)*np.clip(((u*np.cos(an)+t*np.sin(an))/180+1)/2,0,1)
    if base=='softshadow':
        for _ in range(2):
            c=U(-120,120),U(-80,80);a_=U(0,6.28);d=(u-c[0])*np.cos(a_)+(t-c[1])*np.sin(a_);so=U(15,50);light=light*(1-U(.15,.4)/(1+np.exp(-d/so*4)))
    im=cv2.resize(im*light[...,None].astype(np.float32),(W,H),interpolation=cv2.INTER_AREA)
    sg=U(.5,1.);
    if base=='defocus':sg=U(1.8,5)
    if base=='motion':
        L=U(4,16);a_=U(0,np.pi);K=np.zeros((41,41),np.float32);d=np.array([np.cos(a_),np.sin(a_)])*L/2;cv2.line(K,tuple(np.round((20-d)*16+8).astype(int)//1),tuple(np.round((20-d)*16+8).astype(int)),0);
        for z in np.linspace(-1,1,400):
            x,y=20+d*z;i,j=int(x),int(y);p,q=x-i,y-j;K[j,i]+=(1-p)*(1-q);K[j,i+1]+=p*(1-q);K[j+1,i]+=(1-p)*q;K[j+1,i+1]+=p*q
        im=cv2.filter2D(im,-1,K/K.sum());extra=L
    im=cv2.GaussianBlur(im,(0,0),sg)*U(170,235);im=np.clip(np.round(im+r.normal(0,U(.8,2.5),im.shape)),0,255).astype(np.uint8)
    nm=f'{O}{sc}_{seed}';np.dstack([im,np.full((H,W),255,np.uint8)]).tofile(nm+'.raw')
    json.dump(dict(sc=sc,seed=seed,w=W,h=H,SW=SW,SH=SH,tilt=T,sg=sg,gap=g if base=='near' else 0,L=extra if base=='motion' else 0,parts=[{k:s[k] for k in('cx','cy','l','b','k')} for s in shapes]),open(nm+'.json','w'))
def two(add,paper,U,v,SW,SH):
    add(80+U(-10,10),100,70,25,an=U(-60,60));add(210,100+U(-10,10),60,30,an=U(-60,60))
def beside(add,paper,U,v,SW,SH): # 斜めの濃い棒と、その外接四角の中にある薄い物
    add(140,105,160,8,an=40+U(-4,4));add(180+U(-3,3),75,40,20,an=U(-20,20),c=paper*(1-v/100))
def apart(add,paper,U,v,SW,SH): # 同じ薄い物を外接四角の外に
    add(90,105,120,8,an=40+U(-4,4));add(235+U(-3,3),75,40,20,an=U(-20,20),c=paper*(1-v/100))
def phone(add,paper,U,v,SW,SH):add(148+U(-15,15),105+U(-5,5),v,v*.5,an=U(-8,8))
def gray2(add,paper,U,v,SW,SH):
    add(80,100,50,30);add(210,100,50,30,c=np.full(3,v/100))
def small(add,paper,U,v,SW,SH):
    add(80,100,50,30);add(210,100,v,v)
FX=dict(two=two,beside=beside,apart=apart,phone=phone,gray2=gray2,small=small)
if __name__=='__main__':
    os.makedirs(O,exist_ok=True);n={'printed':8,'contact-35':12,'contact-20':6,'border':6,'softshadow':6,'big':4,'bigone':4,'tilt45':6,'near':6,'many':3}
    J=['printed','printedgray','contact-35','contact-20','border','softshadow','big','bigone','tilt45','near','many','two-12','two-20','beside-12','beside-20','phone-120','phone-180']
    with Pool(4) as p:p.map(make,[(s,i) for s in J for i in range(n.get(s,4))],1)
