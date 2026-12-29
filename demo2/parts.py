"""「数える」の見本写真を作る(白い紙に散らした部品を、斜めから撮った想定): python parts.py 出力.jpg [種]"""
import cv2,numpy as np,sys
seed=int(sys.argv[2]) if len(sys.argv)>2 else 3
rng=np.random.default_rng(seed);k=12;W,H=1600,1200;SW,SH=297,210
s=np.full((SH*k,SW*k,3),(240,244,246),np.float32);sha=np.zeros((SH*k,SW*k),np.float32);C=lambda p:np.round(np.float32(p)*k*16).astype(np.int32)
def nut(r=6.5):
    a=np.arange(6)*np.pi/3;t=np.linspace(0,2*np.pi,60);return [np.c_[r*np.cos(a),r*np.sin(a)],np.c_[r*.52*np.cos(t),r*.52*np.sin(t)]]
def screw(L=24):return [np.float32([[-L/2,-4.2],[-L/2+4,-4.2],[-L/2+4,-1.9],[L/2-1.2,-1.9],[L/2,0],[L/2-1.2,1.9],[-L/2+4,1.9],[-L/2+4,4.2],[-L/2,4.2]])]
def ring(r,q=0):
    t=np.linspace(0,2*np.pi,120);o=[np.c_[r*np.cos(t),r*np.sin(t)]];return o+([np.c_[q*np.cos(t),q*np.sin(t)]] if q else [])
def bracket():return [np.float32([[-11,-11],[11,-11],[11,-5],[-5,-5],[-5,11],[-11,11]]),*[np.float32([[x+1.5*np.cos(t),y+1.5*np.sin(t)] for t in np.linspace(0,6.28,30)]) for x,y in((7,-8),(-8,7))]]
kinds=[(nut(),(96,92,88),7),(screw(),(82,80,78),6),(ring(10,4.6),(120,116,110),4),(ring(11.7),(62,98,134),5),(bracket(),(66,60,58),3)]
placed=[]
def put(shape,col):
    r=max(np.hypot(*p) for p in shape[0])
    for _ in range(9000):
        x,y=rng.uniform(r+7,SW-r-7),rng.uniform(r+7,SH-r-7)
        if all(np.hypot(x-a,y-b)>r+q+3 for a,b,q in placed):break
    else:raise SystemExit('置けない')
    placed.append((x,y,r));a=rng.uniform(0,2*np.pi);R=np.array([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]]).T;pts=[p@R+[x,y] for p in shape]
    m=np.zeros(s.shape[:2],np.uint8);cv2.fillPoly(m,[C(p) for p in pts],255,cv2.LINE_AA,4);b=m/255.
    x0,x1,y0,y1=[int(v) for v in(max(0,(x-r-4)*k),(x+r+4)*k,max(0,(y-r-4)*k),(y+r+4)*k)];c=(slice(y0,y1),slice(x0,x1))
    sha[c]=np.maximum(sha[c],np.roll(b[c],(9,7),(0,1)))
    e=cv2.GaussianBlur(b[c].astype(np.float32),(0,0),5);gy,gx=np.gradient(e);l=np.clip(-(gx+gy)*9,-.5,.9)
    g=np.sin((np.mgrid[y0:y1,x0:x1][0]*np.cos(a)+np.mgrid[y0:y1,x0:x1][1]*np.sin(a))*.22)*.05
    top=np.float32(col)*(1+l+g+rng.uniform(-.08,.08))[...,None];s[c]=s[c]*(1-b[c][...,None])+top*b[c][...,None];mask[c]=np.maximum(mask[c],b[c])
mask=np.zeros(s.shape[:2],np.float32);todo=[(q,c) for q,c,n in kinds for _ in range(n)]
for q,c in sorted(todo,key=lambda t:-max(np.hypot(*p) for p in t[0][0])):put(q,c)
soft=cv2.GaussianBlur(sha,(0,0),6)*(1-mask);s*=(1-.28*soft)[...,None]
f,Dist,T,P,Z=1248,322,np.radians(24),np.radians(6),np.radians(4)
def cam(a,b):
    u,v=np.array([[np.cos(Z),-np.sin(Z)],[np.sin(Z),np.cos(Z)]])@[a,b];n=np.array([np.cos(P),np.sin(P)]);t=n[0]*v-n[1]*u;q=n[0]*u+n[1]*v;x,y,z=q*n[0]-t*np.cos(T)*n[1],q*n[1]+t*np.cos(T)*n[0],-t*np.sin(T);return[x*f/(Dist+z)+W/2,y*f/(Dist+z)+H/2]
q=np.float32([cam(*c) for c in((-SW/2,-SH/2),(SW/2,-SH/2),(SW/2,SH/2),(-SW/2,SH/2))]);M=cv2.getPerspectiveTransform(np.float32([[-.5,-.5],[SW*k-.5,-.5],[SW*k-.5,SH*k-.5],[-.5,SH*k-.5]]),q)
S=2;U=np.array([[S,0,S/2-.5],[0,S,S/2-.5],[0,0,1.]]);y,x=np.mgrid[0:H,0:W].astype(np.float32)
g=np.sin(y*.05+4*np.sin(x*.002+1)+2*np.sin(y*.011))*.5+cv2.GaussianBlur(rng.normal(0,1,(H,W)).astype(np.float32),(0,0),18,sigmaY=1.2)*3
table=np.stack([62+6*g,92+9*g,134+12*g],2);p=cv2.warpPerspective(s,U@M,(W*S,H*S),flags=cv2.INTER_AREA);m=cv2.warpPerspective(np.full(s.shape[:2],255,np.uint8),U@M,(W*S,H*S))
p=cv2.resize(p,(W,H),interpolation=cv2.INTER_AREA);m=(cv2.resize(m,(W,H),interpolation=cv2.INTER_AREA)/255.)[...,None]
sh=cv2.GaussianBlur(np.roll(m[...,0],(9,-7),(0,1)).astype(np.float32),(0,0),9)[...,None];img=table*(1-.45*sh)*(1-m)+p
L=(1-.4*np.clip(((x-250)*.8+(y-150)*.6)/1500,0,1))[...,None];img=cv2.GaussianBlur(img*L*np.float32([.93,.98,1.02]),(0,0),.8)+rng.normal(0,2.2,(H,W,1))
cv2.imwrite(sys.argv[1],np.clip(img,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,86])
