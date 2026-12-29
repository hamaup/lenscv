"""Python版OpenCV 4.12.0 で正解を作る: python truth.py 出力フォルダ"""
import cv2,numpy as np,json,sys,os
from skimage import data,measure
O=sys.argv[1];os.makedirs(O,exist_ok=True);cv2.setNumThreads(1);rng=np.random.default_rng(20261228)
rgba=lambda a:cv2.cvtColor(a,cv2.COLOR_RGB2RGBA if a.ndim==3 else cv2.COLOR_GRAY2RGBA)
blob=open(O+'/data.bin','wb');pos=0;cases=[]
def put(a):
    global pos
    b=np.ascontiguousarray(a).tobytes();blob.write(b);r=[pos,len(b)];pos+=len(b);return r
def contours(b,simple):
    cs,hi=cv2.findContours(b,cv2.RETR_TREE,cv2.CHAIN_APPROX_SIMPLE if simple else cv2.CHAIN_APPROX_NONE)
    ext,_=cv2.findContours(b,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    out=[]
    for i,c in enumerate(cs):
        p=int(hi[0][i][3]);d=0;q=p
        while q>=0:d+=1;q=int(hi[0][q][3])
        out.append(dict(p=c.reshape(-1).tolist(),up=p,depth=d))
    return out,[c.reshape(-1).tolist() for c in ext]
def case(name,a,big):
    h,w=a.shape[:2];g=cv2.cvtColor(a,cv2.COLOR_RGBA2GRAY);T=[]
    R=lambda f,arg,o,**k:T.append(dict(f=f,a=arg,o=put(o),**k))
    R('toGray',None,g)
    for s in([(w*2//3,h*2//3),(w+w//3+1,h+h//5+1),(w*2,h*3)] if not big else [(w*2//3,h*2//3),(w//3,h//2+7)]):
        s=(max(1,s[0]),max(1,s[1]))
        for c,i in(('4',a),('1',g)):R('resize',dict(width=s[0],height=s[1]),cv2.resize(i,s,interpolation=cv2.INTER_LINEAR),c=c)
    for sz,sg in((1,0),(3,0),(5,0),(7,0),(9,0),(11,0),(31,0),(5,1.3),(3,.4),(15,2.5),(0,1.7)):
        for c,i in(('4',a),('1',g)):
            if big and c=='4' and sz>7:continue
            arg={};
            if sz:arg['size']=sz
            if sg:arg['sigma']=sg
            R('gaussianBlur',arg,cv2.GaussianBlur(i,(sz,sz),sg),c=c)
    for sz in(3,5):
        for c,i in(('4',a),('1',g)):R('medianBlur',dict(size=sz),cv2.medianBlur(i,sz),c=c)
    for v in(0,100,254):R('threshold',dict(value=v),cv2.threshold(g,v,255,cv2.THRESH_BINARY)[1],c='1')
    t,b=cv2.threshold(g,0,255,cv2.THRESH_BINARY|cv2.THRESH_OTSU);R('threshold',{},b,c='1',value=t)
    R('threshold',dict(invert=True),255-b,c='1',value=t)
    for sz,of in((3,0),(11,2),(51,-7.5),(31,4.4)):
        for inv in(False,True):R('adaptiveThreshold',dict(size=sz,offset=of,invert=inv),cv2.adaptiveThreshold(g,255,cv2.ADAPTIVE_THRESH_MEAN_C,cv2.THRESH_BINARY_INV if inv else cv2.THRESH_BINARY,sz,of),c='1')
    for op,m in(('erode',cv2.MORPH_ERODE),('dilate',cv2.MORPH_DILATE),('open',cv2.MORPH_OPEN),('close',cv2.MORPH_CLOSE)):
        for kw,kh in((3,3),(5,1),(1,7),(15,9),(33,33)):
            for c,i in(('4',a),('1',g)):
                if big and c=='4' and kw!=3:continue
                R('morphology',dict(operation=op,size=dict(width=kw,height=kh)),cv2.morphologyEx(i,m,np.ones((kh,kw),np.uint8)),c=c)
    for lo,hi in((50,150),(0,0),(20.7,99.9),(300,900)):R('canny',dict(low=lo,high=hi),cv2.Canny(g,lo,hi),c='1')
    q=np.float32([[w*.1,h*.05],[w*.95,h*.12],[w*.88,h*.93],[w*.04,h*.85]]);M=cv2.getPerspectiveTransform(q,np.float32([[0,0],[w,0],[w,h],[0,h]]))
    for c,i in(('4',a),('1',g)):R('warpPerspective',dict(matrix=M.ravel().tolist(),width=w,height=h),cv2.warpPerspective(i,M,(w,h)),c=c)
    # 白黒画像で: 連結成分と輪郭
    bins=[b] if big else [b,((rng.random((h,w))<rng.choice([.3,.5,.7]))*255).astype(np.uint8)]
    for bb in bins:
        k,l,s,c=cv2.connectedComponentsWithStats(bb,connectivity=8,ltype=cv2.CV_32S)
        t=dict(f='binary',img=put(bb),parts=np.hstack([s[1:].astype(float),c[1:]]).tolist())
        t['tree'],t['ext']=contours(bb,True)
        if not big:t['full'],_=contours(bb,False)
        t['shape']=[]
        cs=[np.array(c['p'],np.int32).reshape(-1,1,2) for c in t['tree']]
        for i in sorted(range(len(cs)),key=lambda i:-len(cs[i]))[:300]:
            c=cs[i];(cx,cy),(rw,rh),_=cv2.minAreaRect(c);L=cv2.arcLength(c,True)
            m=cv2.moments(c);t['shape'].append(dict(i=i,cen=[m['m10']/m['m00'],m['m01']/m['m00']] if m['m00'] else None,area=cv2.contourArea(c),len=L,rect=[cx,cy,max(rw,rh),min(rw,rh)],box=list(cv2.boundingRect(c)),approx=[[e,cv2.approxPolyDP(c,e,True).reshape(-1).tolist()] for e in(0,1,2.5,.02*L)]))
        T.append(t)
    # 1画素未満の輪郭: scikit-image と比べる(枠外は0)
    if w*h<700*500:
        for lv in(60.5,128.5,200.25):
            z=np.pad(g.astype(float),1);T.append(dict(f='iso',level=lv,cs=[(c[:-1,::-1]-1).round(4).reshape(-1).tolist() for c in measure.find_contours(z,lv,fully_connected='high')]))
    cases.append(dict(n=name,w=w,h=h,rgba=put(a),gray=put(g),t=T))
for n in('astronaut','coffee','camera','coins','page','text','cell','brick'):
    case(n,cv2.resize(rgba(getattr(data,n)()),(1920,1080) if n in('coins','page') else (643,481),interpolation=cv2.INTER_CUBIC),True)
for i in range(int(sys.argv[2]) if len(sys.argv)>2 else 500):
    w,h=[int(x) for x in rng.integers(1,41,2)]
    a=rng.integers(0,256,(h,w,4),np.uint8)
    if i%3==1:a=cv2.GaussianBlur(a,(5,5),0).reshape(h,w,4);a=np.clip((a.astype(int)-128)*4+128,0,255).astype(np.uint8)
    if i%50==2:a[:]=a[0,0]
    case(f'乱数{i}({w}x{h})',a,False)
json.dump(dict(cv=cv2.__version__,cases=cases),open(O+'/cases.json','w'));blob.close();print(cv2.__version__,len(cases),pos//10**6,'MB')
