"""「高さのある物を測る」の見本写真3枚と、印の位置を作る。箱は 横130×奥行き80×高さ95mm、横にA4の紙: python box.py 出力フォルダ"""
import cv2,numpy as np,sys,json
W,H=1600,1200;out=sys.argv[1];rng=np.random.default_rng(2);BW,BD,BH=130.,80.,95.;S=2
def tex(w,d,base,kind):
    k=8;t=np.full((int(d*k),int(w*k),3),base,np.float32);h,b=t.shape[:2];o=(int(h*.13),int(b*.09))
    if kind=='side':
        cv2.rectangle(t,(o[1],o[0]),(b-o[1],h-o[0]),tuple(v*.62 for v in base),14,cv2.LINE_AA)
        cv2.putText(t,'TEA',(int(b*.5-h*.36),int(h*.6)),cv2.FONT_HERSHEY_DUPLEX,h/105,(238,242,246),22,cv2.LINE_AA)
    if kind=='top':cv2.rectangle(t,(int(b*.0),int(h*.44)),(b,int(h*.56)),(206,224,232),-1)
    if kind=='paper':
        for i in range(9):cv2.line(t,(int(b*.12),int(h*(.16+i*.075))),(int(b*(.86 if i%4<3 else .5)),int(h*(.16+i*.075))),(150,146,142),7,cv2.LINE_AA)
    return t
def cam(az,el,dist,at,f=1240,roll=0):
    c=np.array([at[0]+dist*np.cos(el)*np.cos(az),at[1]+dist*np.cos(el)*np.sin(az),dist*np.sin(el)]);z=np.r_[at,20.]-c;z/=np.linalg.norm(z);x=np.cross(z,[0,0,1]);x/=np.linalg.norm(x);y=np.cross(z,x)
    x,y=x*np.cos(roll)+y*np.sin(roll),y*np.cos(roll)-x*np.sin(roll);return (c,x,y,z,f),lambda p:np.array([f*((p-c)@x)/((p-c)@z)+(W-1)/2,f*((p-c)@y)/((p-c)@z)+(H-1)/2])
a=np.radians(14);R=lambda x,y,z=0:np.array([256+x*np.cos(a)-y*np.sin(a),70+x*np.sin(a)+y*np.cos(a),z])
red=(64,52,168);faces=[([R(0,0,BH),R(BW,0,BH),R(BW,0,0),R(0,0,0)],tex(BW,BH,red,'side'),.86),([R(BW,0,BH),R(BW,BD,BH),R(BW,BD,0),R(BW,0,0)],tex(BD,BH,red,''),.62),([R(BW,BD,BH),R(0,BD,BH),R(0,BD,0),R(BW,BD,0)],tex(BW,BH,red,'side'),.7),([R(0,BD,BH),R(0,0,BH),R(0,0,0),R(0,BD,0)],tex(BD,BH,red,''),.95),([R(0,BD,BH),R(BW,BD,BH),R(BW,0,BH),R(0,0,BH)],tex(BW,BD,tuple(v*1.06 for v in red),'top'),1.08)]
g=8;desk=np.zeros((900*2,1200*2,3),np.float32);yy,xx=np.mgrid[0:desk.shape[0],0:desk.shape[1]].astype(np.float32);n=cv2.GaussianBlur(rng.normal(0,1,desk.shape[:2]).astype(np.float32),(0,0),40,sigmaY=1.5)*6
desk[:]=np.stack([94+6*n,122+7*n,142+8*n],2)
def ground0(c,x,y,z,f): # 画素ごとに机との交点を求めて、机の模様を写す
    v,u=np.mgrid[0:H,0:W].astype(np.float32);r=z+((u-(W-1)/2)/f)[...,None]*x+((v-(H-1)/2)/f)[...,None]*y;t=-c[2]/np.minimum(r[...,2],-.05);X=(c[0]+t*r[...,0])*1.5+600;Y=(c[1]+t*r[...,1])*1.5+600
    return cv2.resize(cv2.remap(desk,X.astype(np.float32),Y.astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT),(W*S,H*S))
def lay(img,quad,t,l,P):
    h,w=t.shape[:2];q=np.float32([P(p) for p in quad])*S+S/2-.5;M=cv2.getPerspectiveTransform(np.float32([[-.5,-.5],[w-.5,-.5],[w-.5,h-.5],[-.5,h-.5]]),q);z=cv2.warpPerspective(np.clip(t*l,0,255),M,(W*S,H*S),flags=cv2.INTER_AREA);m=cv2.warpPerspective(np.full((h,w),255,np.uint8),M,(W*S,H*S))[...,None]/255.
    return img*(1-m)+z
def ground(poly,P,blur,k,img):
    m=np.zeros((H*S,W*S),np.uint8);cv2.fillPoly(m,[np.int32([P(p)*S for p in poly])],255,cv2.LINE_AA);return img*(1-k*cv2.GaussianBlur(m,(0,0),blur)[...,None]/255.)
flat=lambda x0,y0,x1,y1:[np.array([x,y,0.]) for x,y in((x0,y1),(x1,y1),(x1,y0),(x0,y0))]
marks=[]
for i,(az,el,dist,roll) in enumerate(((-1.75,.80,640,.02),(-1.2,.86,650,-.03),(-2.3,.78,660,.03))):
    c,P=cam(az,el,dist,(195,140),roll=roll);img=ground0(*c);c=c[0];d=np.array([.62,.42]);
    img=ground(flat(3,-3,214,295),P,8,.4,img);img=lay(img,flat(0,0,210,297),tex(210,297,(238,243,246),'paper'),1,P)
    base=[R(*p) for p in((0,0),(BW,0),(BW,BD),(0,BD))];sh=[p+np.r_[d*BH*.75,0] for p in base];hull=cv2.convexHull(np.float32([p[:2] for p in base+sh]))[:,0];img=ground([np.r_[p,0.] for p in hull],P,14,.42,img);img=ground(base,P,7,.5,img)
    vis=[f for f in faces if np.dot(np.cross(f[0][1]-f[0][0],f[0][3]-f[0][0]),c-f[0][0])<0]
    for q,t,l in vis:img=lay(img,q,t,l,P)
    img=cv2.GaussianBlur(cv2.resize(img,(W,H),interpolation=cv2.INTER_AREA),(0,0),.7)*np.float32([.95,.99,1.02])+rng.normal(0,2,(H,W,1));cv2.imwrite(f'{out}/box{i+1}.jpg',np.clip(img,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,84])
    e=lambda p:[round(float(v+rng.normal(0,.7)),1) for v in P(p)]
    marks.append([e(p) for p in(R(0,0,BH),R(BW,0,BH),R(0,BD,BH),R(0,0,0))]);print(len(vis),marks[-1])
json.dump(marks,open(f'{out}/box.json','w'))
