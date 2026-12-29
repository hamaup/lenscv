"""難しい場面の合成写真(点検役が別に書いたもの): python hard.py 出力フォルダ。答え合わせは hard.mjs"""
import cv2,numpy as np,json,sys,os
cv2.setNumThreads(1)
S=14; O=sys.argv[1].rstrip('/')+'/';os.makedirs(O,exist_ok=True)
def rot(a):a=np.radians(a);return np.array([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]])
def smooth(t):t=np.clip(t,0,1);return t*t*(3-2*t)
def make(sc,seed,**kw):
    r=np.random.default_rng([seed,sum(map(ord,sc))]);U=r.uniform
    W,H=1600,1200;SW,SH=kw.get('sheet',(297,210))
    if sc=='letter':SW,SH=279.4,215.9
    if sc=='b5':SW,SH=257,182
    if sc=='a5':SW,SH=210,148
    paper=np.array([.96,.96,.95]);pc=np.empty((int(SH*S),int(SW*S),3),np.float32);pc[:]=paper
    P=lambda q:np.round(np.asarray(q)*S*16-8).astype(np.int32)
    def poly(q,c):cv2.fillPoly(pc,[P(q)],tuple(map(float,c)),cv2.LINE_AA,4)
    if sc in('ruled','ruleddark','grid','graph'):
        c={'ruled':(.7,.8,.92),'ruleddark':(.35,.4,.55),'grid':(.75,.88,.8),'graph':(.45,.7,.65)}[sc];st={'ruled':7,'ruleddark':7,'grid':5,'graph':5}[sc];lw=.25 if sc!='ruleddark' else .35
        for y in np.arange(8,SH,st):poly([[0,y],[SW,y],[SW,y+lw],[0,y+lw]],c)
        if sc[0]=='g':
            for x in np.arange(6,SW,st):poly([[x,0],[x+lw,0],[x+lw,SH],[x,SH]],c)
    # 部品
    shapes=[];placed=[];n=3
    kinds={'L':['L'],'ring':['ring'],'hole':['hole'],'T':['T'],'disc':['disc'],'tri':['tri'],'thin':['thin'],'screw':['screw'],'washer':['washer']}.get(sc,['rect','rect','disc'])
    tries=0
    while len(shapes)<n and tries<500:
        tries+=1;k=kinds[len(shapes)%len(kinds)];w,h=U(20,80),U(14,45);h=min(w,h)
        if k in('ring','disc','washer'):w=h=U(14,50) if k!='washer' else U(14,24)
        if k=='thin':w,h=U(40,100),U(1.5,4)
        rad=np.hypot(w,h)/2;cx,cy=U(rad+8,SW-rad-8) if SW>2*rad+16 else SW/2,U(rad+8,SH-rad-8) if SH>2*rad+16 else SH/2
        if not all(np.hypot(cx-a,cy-b)>rad+c+6 for a,b,c in placed):continue
        R=rot(U(-90,90));t=np.linspace(0,2*np.pi,241)[:-1];X,Y=w/2,h/2;holes=[]
        if k in('ring','disc','washer'):q=np.c_[np.cos(t),np.sin(t)]*X
        elif k=='L':a=h*.35;q=[[-X,-Y],[X,-Y],[X,-Y+a],[-X+a,-Y+a],[-X+a,Y],[-X,Y]]
        elif k=='T':a=h*.3;q=[[-X,-Y],[X,-Y],[X,-Y+a],[a/2,-Y+a],[a/2,Y],[-a/2,Y],[-a/2,-Y+a],[-X,-Y+a]]
        elif k=='tri':q=[[-X,Y],[X,Y],[-X*.2,-Y]]
        elif k=='screw':a=h*.45;q=[[-X,-Y],[-X+h*.6,-Y],[-X+h*.6,-a/2],[X,-a/2],[X,a/2],[-X+h*.6,a/2],[-X+h*.6,Y],[-X,Y]]
        else:q=[[-X,-Y],[X,-Y],[X,Y],[-X,Y]]
        if k in('ring','washer'):holes=[np.c_[np.cos(t),np.sin(t)]*X*(.6 if k=='ring' else .5)]
        if k=='hole':holes=[np.c_[np.cos(t),np.sin(t)]*Y*.3+[dx*X*.55,0] for dx in(-1,1)]
        q=np.asarray(q,float)@R.T+[cx,cy];(_,(rw,rh),_)=cv2.minAreaRect((q).astype(np.float32));placed.append((cx,cy,rad))
        shapes.append(dict(cx=cx,cy=cy,l=max(rw,rh),b=min(rw,rh),k=k,q=q,holes=[z@R.T+[cx,cy] for z in holes]))
    ref=U(.05,.2)
    # 影(物の右下へ伸びる): 部品より先に描く
    if sc in('cast','castsoft','casthard'):
        L=U(2,6);an=U(0,6.28);d=np.array([np.cos(an),np.sin(an)])*L;m=np.zeros(pc.shape[:2],np.float32)
        for s in shapes:
            hull=cv2.convexHull(P(np.r_[s['q'],s['q']+d]));cv2.fillPoly(m,[hull],1.,cv2.LINE_AA,4)
        sg={'cast':1.,'castsoft':2.,'casthard':.25}[sc];m=cv2.GaussianBlur(cv2.resize(m,None,fx=.25,fy=.25,interpolation=cv2.INTER_AREA),(0,0),sg*S/4);m=cv2.resize(m,(pc.shape[1],pc.shape[0]));de={'cast':U(.3,.8),'castsoft':U(.3,.7),'casthard':.7}[sc];pc*=(1-de*m)[...,None]
    if sc=='text':
        for i in range(18):cv2.putText(pc,'The quick brown fox 0123 jumps over lazy dog',(int(15*S),int((14+i*10.5)*S)),cv2.FONT_HERSHEY_SIMPLEX,4.,(.12,.12,.12),int(.45*S),cv2.LINE_AA)
    if sc=='marker':
        for i in range(5):
            x,y=U(20,SW-40),U(20,SH-20);cv2.putText(pc,'A%d'%i,(int(x*S),int(y*S)),cv2.FONT_HERSHEY_SIMPLEX,5,(.15,.15,.4),int(1*S),cv2.LINE_AA)
    cols={'colored':[(.75,.12,.1),(.1,.2,.7),(.1,.5,.2)],'red':[(.85,.1,.1)],'pale':[(.55,.5,.45)],'mixed':[(.08,.08,.08),(.55,.35,.2),(.35,.35,.4)],'yellow':[(.95,.8,.1)],'metal':[(.5,.5,.52)],'paleone':[(.08,.08,.08),(.1,.1,.1),(.85,.83,.8)],'paleone2':[(.08,.08,.08),(.1,.1,.1),(.72,.7,.68)]}.get(sc)
    for i,s in enumerate(shapes):
        c=np.array(cols[i%len(cols)]) if cols else np.full(3,ref);poly(s['q'],c)
        for z in s['holes']:poly(z,paper)
        if sc=='gradpart': # 片側が明るく光る部品
            m=np.zeros(pc.shape[:2],np.uint8);cv2.fillPoly(m,[P(s['q'])],255,cv2.LINE_8,4);ys,xs=np.nonzero(m);g=(xs-xs.min())/(np.ptp(xs)+1);pc[ys,xs]=(ref+(kw.get('hi',.45))*smooth(g*1.6-.6))[:,None]
        if sc=='edgeglare':
            a,b=s['q'][0],s['q'][1]
            if s['k']=='rect':
                nrm=(s['q'][3]-a)/np.linalg.norm(s['q'][3]-a);w_=U(1,2.5);poly([a,b,b+nrm*w_,a+nrm*w_],np.full(3,U(.55,.9)))
    if sc in('fold','foldhard'):
        x0=SW/2+U(-5,5);d=U(.06,.15) if sc=='fold' else U(.2,.35);xs=(np.arange(pc.shape[1])+.5)/S;v=np.where(xs<x0,1,1-d)*(1-.25*np.exp(-((xs-x0)/.6)**2));pc*=v[None,:,None].astype(np.float32)
    if sc=='touch': # 紙の上に濃い線で囲み
        pass
    # カメラ
    f=.75*W;T=U(0,30) if 'tilt' not in kw else kw['tilt'];ax=rot(U(0,360))@[1,0];Z=U(-15,15)
    A=cv2.Rodrigues(np.radians(T)*np.array([*ax,0]))[0]@cv2.Rodrigues(np.radians(Z)*np.array([0,0,1.]))[0]
    cor=np.array([[-1,-1],[1,-1],[1,1],[-1,1]])*[SW/2,SH/2];D=300.
    fill=U(.65,.82)
    for _ in range(80):
        p=np.c_[cor,np.zeros(4)]@A.T;x=p[:,:2]*f/(D+p[:,2:]);m=max(np.abs(x[:,0]).max()/(W/2),np.abs(x[:,1]).max()/(H/2));D*=1+(m/fill-1)*.7
    HM=np.array([[f*A[0,0],f*A[0,1],0],[f*A[1,0],f*A[1,1],0],[A[2,0],A[2,1],D]]);IH=np.linalg.inv(HM)
    N=2;gx,gy=np.meshgrid((np.arange(W*N)+.5)/N-W/2,(np.arange(H*N)+.5)/N-H/2);gx=gx.astype(np.float64);gy=gy.astype(np.float64)
    k1=kw.get('k1',{'barrel':-.05,'barrel1':-.015,'barrel2':-.03,'pin':.03}.get(sc,0))
    if k1: # 写真->ゆがみなし。r は半対角で正規化。k1<0 = 樽型(TV歪みの目安 k1*100%)
        rr=(gx**2+gy**2)/((W/2)**2+(H/2)**2);
        g=1-k1*rr; g/=1; gx=gx*g;gy=gy*g
    w=IH[2,0]*gx+IH[2,1]*gy+IH[2,2];u=(IH[0,0]*gx+IH[0,1]*gy+IH[0,2])/w;t=(IH[1,0]*gx+IH[1,1]*gy+IH[1,2])/w
    im=cv2.remap(pc,((u+SW/2)*S-.5).astype(np.float32),((t+SH/2)*S-.5).astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    on=(np.abs(u)<=SW/2)&(np.abs(t)<=SH/2)
    tc=np.array({'wood':(.72,.5,.3),'bright':(.7,.7,.68),'bright2':(.8,.8,.78),'bluetable':(.2,.35,.6),'redtable':(.6,.2,.2)}.get(sc,(.3,.28,.26)))
    grain=1+(.1 if sc!='woodhard' else .5)*np.sin(t*.35+np.sin(u*.02)*3)
    if sc=='stripes':grain=np.where((t/18%1)<.5,1,2.4)
    tb=tc[None,None]*grain[...,None]
    im=np.where(on[...,None],im,tb)
    def rectw(cx,cy,w_,h_,a,c):
        nonlocal im
        q=rot(-a)@np.stack([(u-cx).ravel(),(t-cy).ravel()]);m=((np.abs(q[0])<w_/2)&(np.abs(q[1])<h_/2)).reshape(u.shape)&~on;im=np.where(m[...,None],np.array(c),im)
    white=(.95,.95,.94)
    if sc=='twosheets':rectw(SW/2+U(60,90),U(-30,30),110,150,U(-10,10),white)
    if sc=='under':rectw(U(-6,6),U(-6,6),SW+U(16,40),SH+U(16,40),U(-2,2),(.6,.6,.58)) # 灰色の下敷き
    if sc=='abut':rectw(SW/2+20,U(-15,15),40,U(80,140),0,white)       # 右辺にぴったり付いた白い物
    if sc=='abutfull':rectw(SW/2+U(8,20),0,U(16,40)*1.,SH,0,white)     # 同じ高さの白い紙が横に付く
    if sc=='card':rectw(SW/2+U(0,10),U(-60,60),54,86,U(-20,20),white)
    if sc=='halo':rectw(0,0,SW+3,SH+3,0,(.62,.62,.6))
    im=im.astype(np.float32)
    dr=U(.05,.35);an=U(0,6.28);lx=(u*np.cos(an)+t*np.sin(an))/180;light=1-dr*np.clip((lx+1)/2,0,1)
    if sc=='steady':light=np.ones_like(u)
    if sc in('shadowedge','shadowedge2'): # 影の縁が部品の縁に重なる・平行
        s=shapes[0];q=s['q']-[SW/2,SH/2];a,b=q[0],q[1];e=(b-a)/np.linalg.norm(b-a);nn=np.array([-e[1],e[0]]);
        if (q[2]-a)@nn>0:nn=-nn
        off=U(.3,3);so=U(.3,1.5) if sc=='shadowedge' else U(1.5,5);dist=(u-a[0])*nn[0]+(t-a[1])*nn[1]
        light=light*(1-U(.3,.75)*(1-smooth((dist-off)/so+.5)))
    if sc=='lampspot':
        c=[U(-80,80),U(-50,50)];light=.45+.6*np.exp(-((u-c[0])**2+(t-c[1])**2)/2/U(50,90)**2)
    if sc=='phoneshadow':
        q=rot(U(0,360))@np.stack([(u-U(-60,60)).ravel(),(t-U(-40,40)).ravel()]);so=U(3,14);d=np.minimum(U(40,60)-np.abs(q[0]),U(70,100)-np.abs(q[1])).reshape(u.shape);light=light*(1-U(.25,.6)*smooth(d/so+.5))
    im=im*light[...,None].astype(np.float32);im=cv2.resize(im,(W,H),interpolation=cv2.INTER_AREA)
    im=cv2.GaussianBlur(im,(0,0),U(.5,1.2))*U(170,240)
    if sc=='gamma':im=255*(im/255)**(1/2.2)
    if sc=='over':im=im*1.35
    if sc=='tone':z=np.clip(im/255,0,1);im=255*(z*z*(3-2*z))
    im=im+r.normal(0,U(.8,3),im.shape);im=np.clip(np.round(im),0,255).astype(np.uint8)
    if sc.startswith('jpeg'):
        q=int(sc[4:]);im=cv2.imdecode(cv2.imencode('.jpg',im[...,::-1],[1,q])[1],1)[...,::-1]
    if sc=='smart': # スマホの鮮明化
        b=cv2.GaussianBlur(im.astype(np.float32),(0,0),1.5);im=np.clip(im+1.2*(im-b),0,255).astype(np.uint8)
    out=np.dstack([im,np.full((H,W),255,np.uint8)]);nm=f'{O}{sc}_{seed}';out.tofile(nm+'.raw')
    json.dump(dict(sc=sc,seed=seed,w=W,h=H,SW=SW,SH=SH,tilt=T,parts=[dict(cx=s['cx'],cy=s['cy'],l=s['l'],b=s['b'],k=s['k']) for s in shapes]),open(nm+'.json','w'))
if __name__=='__main__':
    for sc in 'steady L T ring hole screw thin colored paleone paleone2 letter text marker ruled jpeg30 barrel1 lampspot casthard mixed bluetable twosheets'.split():
        for i in range(4):make(sc,i)
