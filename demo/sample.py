"""見本の写真を作る(寸法の分かる部品を、むらのある照明で斜めから撮った想定): python sample.py 出力.jpg"""
import cv2,numpy as np,sys
rng=np.random.default_rng(4);k=10;W,H=1600,1200;SW,SH=297,210
s=np.full((SH*k,SW*k,3),(238,243,246),np.uint8) # BGR
def rect(cx,cy,w,h,a,c):cv2.fillPoly(s,[np.round(cv2.boxPoints(((cx*k*1.0-.5,cy*k*1.0-.5),(w*k-1.5,h*k-1.5),a))*16).astype(np.int32)],c,cv2.LINE_AA,4)
rect(70,62,60,35,-12,(58,42,30));rect(150,165,90,12,8,(40,40,44));rect(235,70,40,40,28,(44,34,92));cv2.circle(s,(1500*16,850*16),int(249.25*16),(52,56,36),-1,cv2.LINE_AA,4);cv2.circle(s,(520*16,1480*16),int(129.25*16),(36,40,48),-1,cv2.LINE_AA,4);rect(245,150,28,46,-20,(34,46,54))
f,D,T,P,Z=1248,318,np.radians(27),np.radians(8),np.radians(-5) # 28mm相当のカメラを30度傾ける
K=lambda a,b:(np.array([[np.cos(Z),-np.sin(Z)],[np.sin(Z),np.cos(Z)]])@[a,b])
def cam(a,b):
    u,v=K(a,b);n=np.array([np.cos(P),np.sin(P)]);t=n[0]*v-n[1]*u;s_=n[0]*u+n[1]*v;x,y,z=s_*n[0]-t*np.cos(T)*n[1],s_*n[1]+t*np.cos(T)*n[0],-t*np.sin(T);return[x*f/(D+z)+W/2,y*f/(D+z)+H/2]
q=np.float32([cam(*c) for c in((-SW/2,-SH/2),(SW/2,-SH/2),(SW/2,SH/2),(-SW/2,SH/2))]);M=cv2.getPerspectiveTransform(np.float32([[-.5,-.5],[SW*k-.5,-.5],[SW*k-.5,SH*k-.5],[-.5,SH*k-.5]]),q)
S=3;U=np.array([[S,0,S/2-.5],[0,S,S/2-.5],[0,0,1.]])
y,x=np.mgrid[0:H,0:W].astype(np.float32)
g=np.sin(y*.05+4*np.sin(x*.002+1)+2*np.sin(y*.011))*.5+cv2.GaussianBlur(rng.normal(0,1,(H,W)).astype(np.float32),(0,0),18,sigmaY=1.2)*3
table=np.stack([62+6*g,92+9*g,134+12*g],2);p=cv2.warpPerspective(s,U@M,(W*S,H*S),flags=cv2.INTER_AREA);m=cv2.warpPerspective(np.full(s.shape[:2],255,np.uint8),U@M,(W*S,H*S))
p=cv2.resize(p,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32);m=(cv2.resize(m,(W,H),interpolation=cv2.INTER_AREA)/255.)[...,None]
sh=cv2.GaussianBlur(np.roll(m[...,0],(9,-7),(0,1)).astype(np.float32),(0,0),9)[...,None];img=table*(1-.45*sh)*(1-m)+p
L=(1-.5*np.clip(((x-250)*.8+(y-150)*.6)/1500,0,1))[...,None];img=cv2.GaussianBlur(img*L*np.float32([.93,.98,1.02]),(0,0),.8)+rng.normal(0,2.2,(H,W,1))
cv2.imwrite(sys.argv[1],np.clip(img,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,84])
