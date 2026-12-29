"""本物のモデルの答えと、本家の手順で読んだ正解: python ai.py モデルと写真のフォルダ 出力。モデル: yolox y10 y11 pose yolos yolo11n-seg (.onnx)、写真 bus.jpg zidane.jpg"""
import cv2,numpy as np,json,sys,onnxruntime as rt
from skimage import data
A,O=sys.argv[1:3];blob=open(O+'/ai.bin','wb');pos=0
def put(a):
    global pos
    a=np.ascontiguousarray(a);b=a.tobytes();b+=b'\0'*(-len(b)%8);blob.write(b);r=dict(at=pos,n=int(a.size),dims=list(a.shape));pos+=len(b);return r
ph=[cv2.cvtColor(cv2.imread(f'{A}/{n}.jpg'),cv2.COLOR_BGR2RGB) for n in('bus','zidane')]+[data.astronaut(),data.coffee()]
rgba=lambda p:np.dstack([p,np.full(p.shape[:2],255,np.uint8)])
out=dict(photos=[put(rgba(p)) for p in ph],tensors=[],models=[])
def box(p,W,H,corner=False):
    h,w=p.shape[:2];r=min(W/w,H/h);nw,nh=round(w*r),round(h*r);q=cv2.resize(p.astype(np.float32),(nw,nh),interpolation=cv2.INTER_LINEAR);l,t=(0,0) if corner else (round((W-nw)/2-.1),round((H-nh)/2-.1));o=np.full((H,W,3),114,np.float32);o[t:t+nh,l:l+nw]=q;return o,(nw/w,nh/h,l,t)
for i,p in enumerate(ph):
    o,_=box(p,640,640);out['tensors'].append(dict(p=i,o=dict(width=640,height=640),t=put((o/255).transpose(2,0,1).astype(np.float32))))
    q=cv2.resize(p.astype(np.float32),(224,224),interpolation=cv2.INTER_LINEAR);out['tensors'].append(dict(p=i,o=dict(width=224,height=224,fit='stretch',layout='nhwc',mean=[.485,.456,.406],std=[.229,.224,.225]),t=put(((q/255-[.485,.456,.406])/[.229,.224,.225]).astype(np.float32))))
    o,_=box(p,416,320,True);out['tensors'].append(dict(p=i,o=dict(width=416,height=320,place='corner',order='bgr',scale=1),t=put(o[:,:,::-1].transpose(2,0,1).astype(np.float32))))
def nms(B,S,L,th):
    r=[]
    for c in np.unique(L):
        k=np.where(L==c)[0];r+=k[np.array(cv2.dnn.NMSBoxes(np.c_[B[k,:2],B[k,2:]-B[k,:2]].tolist(),S[k].tolist(),.25,th)).astype(int).ravel()].tolist() if len(k) else []
    return r
for m in('yolox','y10','y11','pose','yolo11n-seg','yolos'):
    s=rt.InferenceSession(f'{A}/{m}.onnx',providers=['CPUExecutionProvider'])
    for i,p in enumerate(ph):
        h,w=p.shape[:2];N=416 if m=='yolox' else 640
        if m=='yolos':
            q=cv2.resize(p.astype(np.float32),(N,N))/255;x=((q-[.485,.456,.406])/[.229,.224,.225]).transpose(2,0,1)[None].astype(np.float32);f=(N/w,N/h,0,0)
        else:
            q,f=box(p,N,N,m=='yolox');x=(q[:,:,::-1] if m=='yolox' else q/255).transpose(2,0,1)[None].astype(np.float32)
        F={s.get_inputs()[0].name:x}
        if len(s.get_inputs())>1:F[s.get_inputs()[1].name]=np.ones((1,64,64),np.int64)
        r=s.run(None,F);a=r[0][0];mask=None;kp=None
        if m=='yolos':
            e=np.exp(a-a.max(1,keepdims=True));e/=e.sum(1,keepdims=True);L=e[:,:-1].argmax(1);S=e[:,:-1].max(1);b=r[1][0]*N;B=np.c_[b[:,:2]-b[:,2:]/2,b[:,:2]+b[:,2:]/2]
        elif m=='y10':B,S,L=a[:,:4],a[:,4],a[:,5].astype(int)
        elif m=='yolox':
            g=np.concatenate([np.c_[np.tile(np.arange(N//z),N//z),np.repeat(np.arange(N//z),N//z),np.full((N//z)**2,z)] for z in(8,16,32)]);c=(a[:,:2]+g[:,:2])*g[:,2:];z=np.exp(a[:,2:4])*g[:,2:];B=np.c_[c-z/2,c+z/2];q=a[:,4:5]*a[:,5:];L=q.argmax(1);S=q.max(1)
        else:
            a=a.T;nc=1 if m=='pose' else 80;L=a[:,4:4+nc].argmax(1);S=a[:,4:4+nc].max(1);B=np.c_[a[:,:2]-a[:,2:4]/2,a[:,:2]+a[:,2:4]/2]
        k=S>=.25;idx=np.where(k)[0];Bk,Sk,Lk=B[k],S[k],L[k];Bk=(Bk-[f[2],f[3]]*2)/[f[0],f[1],f[0],f[1]];Bk=np.clip(Bk,0,[w,h,w,h])
        keep=list(range(len(Sk))) if m in('y10','yolos') else nms(Bk,Sk,Lk,.45);keep=sorted(keep,key=lambda j:-Sk[j]);det=[]
        for j in keep:
            d=dict(b=Bk[j].tolist(),s=float(Sk[j]),l=int(Lk[j]))
            if m=='pose':z=a[idx[j],5:].reshape(17,3);d['k']=np.c_[(z[:,:2]-[f[2],f[3]])/[f[0],f[1]],z[:,2]].tolist()
            if m=='yolo11n-seg' and len(det)<4:
                pr=r[1][0];M=(a[idx[j],84:]@pr.reshape(32,-1)).reshape(160,160).astype(np.float32);A_=np.float64([[1/(4*1/f[0]),0,(.5*f[0]+f[2])/4-.5],[0,f[1]/4,(.5*f[1]+f[3])/4-.5]]);A_[0,0]=f[0]/4;Y=cv2.warpAffine(M,A_,(w,h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REPLICATE);z=np.zeros((h,w),np.uint8);x1,y1=np.floor(Bk[j][:2]).astype(int);x2,y2=np.ceil(Bk[j][2:]).astype(int);z[y1:y2,x1:x2]=(Y>0)[y1:y2,x1:x2];d['m']=put(z)
            det.append(d)
        out['models'].append(dict(m=m,p=i,N=N,out=[put(v.astype(np.float32)) for v in r[:2]],det=det))
json.dump(out,open(O+'/ai.json','w'))
