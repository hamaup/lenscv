// 照明・撮り方を乱数で変えた、寸法の分かる合成写真。測る側の部品は使わない
const SW=297,SH=210;
export function photo(seed,over={}){let s=Math.imul(seed+1,0x9E3779B1);const rnd=()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/2**32},U=(a,b)=>a+(b-a)*rnd(),gauss=()=>Math.sqrt(-2*Math.log(1-rnd()))*Math.cos(6.2831853*rnd());
 const land=rnd()<.8,W=land?1600:1200,H=land?1200:1600;
 const o={drop:U(0,.7),dir:U(0,360),radial:rnd()<.35,bright:U(130,250),noise:U(.5,6),blur:U(0,1.6),table:U(.12,.5),shadow:rnd()<.4?U(.3,.85):1,soft:rnd()<.5?U(.3,3):U(3,30),kind:Math.floor(U(0,3)),tilt:U(0,32),spin:U(0,360),turn:U(-20,20)+(land?0:90),fill:U(.62,.84),n:Math.floor(U(3,8)),...over};
 // カメラ: 35mm換算でおよそ28mm。紙の中心を見る
 const f=.78*Math.max(W,H),r=Math.PI/180,T=o.tilt*r,P=o.spin*r,Z=o.turn*r,ax=[Math.cos(P),Math.sin(P),0],c=Math.cos(T),q=Math.sin(T);
 const rot=(x,y)=>{const X=x*Math.cos(Z)-y*Math.sin(Z),Y=x*Math.sin(Z)+y*Math.cos(Z),d=ax[0]*X+ax[1]*Y;return[X*c+ax[0]*d*(1-c),Y*c+ax[1]*d*(1-c),(ax[0]*Y-ax[1]*X)*q]};
 let D=300,co;for(let k=0;k<60;k++){co=[[-SW/2,-SH/2],[SW/2,-SH/2],[SW/2,SH/2],[-SW/2,SH/2]].map(p=>{const a=rot(...p);return[a[0]*f/(D+a[2]),a[1]*f/(D+a[2])]});const m=Math.max(...co.map(p=>Math.max(Math.abs(p[0])/(W/2),Math.abs(p[1])/(H/2))));D*=1+(m/Math.min(.96,o.fill+.1)-1)*.7}
 const e1=rot(1,0),e2=rot(0,1),M=[f*e1[0],f*e2[0],0,f*e1[1],f*e2[1],0,e1[2],e2[2],D]; // 紙(mm,中心原点)→写真(中心原点)
 const [a,b,,d,e,,g,h,i]=M,I=[e*i,-b*i,0,-d*i,a*i,0,d*h-e*g,b*g-a*h,a*e-b*d];
 // 部品: 重ならないように置く
 const parts=[];for(let k=0;k<400&&parts.length<o.n;k++){const circle=rnd()<.35,w=circle?U(12,55):U(14,95),hh=circle?w:Math.min(w,U(8,50)),A=circle?0:U(-90,90),R=circle?w/2:Math.hypot(w,hh)/2,ca=Math.abs(Math.cos(A*r)),sa=Math.abs(Math.sin(A*r)),ex=circle?R:(w*ca+hh*sa)/2,ey=circle?R:(w*sa+hh*ca)/2;if(ex*2>SW-16||ey*2>SH-16)continue;const cx=U(8+ex,SW-8-ex),cy=U(8+ey,SH-8-ey);if(parts.every(p=>Math.hypot(p.cx-cx,p.cy-cy)>p.R+R+3))parts.push({circle,cx,cy,w,h:hh,A,R,ref:U(.04,.22),co:Math.cos(A*r),si:Math.sin(A*r)})}
 const L=Math.hypot(SW,SH)/2,dx=Math.cos(o.dir*r),dy=Math.sin(o.dir*r),reach=(Math.abs(dx)*SW+Math.abs(dy)*SH)/2,lx=U(-120,120),ly=U(-80,80),far=Math.max(...[[-1,-1],[1,-1],[1,1],[-1,1]].map(p=>Math.hypot(p[0]*SW/2-lx,p[1]*SH/2-ly))),sx=U(-90,90),sy=U(-60,60),sr=U(20,80),sd=U(0,6.283),wood=U(0,9);
 const light=(x,y)=>{let v=o.radial?1-o.drop*(Math.hypot(x-lx,y-ly)/far)**2:1-o.drop*((x*dx+y*dy)/reach+1)/2;v=Math.max(.03,v);if(o.shadow<1){const n=(x-sx)*Math.cos(sd)+(y-sy)*Math.sin(sd),z=o.kind===0?n:o.kind===1?sr-Math.hypot(x-sx,y-sy):sr/2-Math.abs(n),t=Math.max(0,Math.min(1,z/o.soft+.5));v*=1-(1-o.shadow)*t*t*(3-2*t)}return v};
 const N=3,F=new Float32Array(W*H);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0,lt=-1;for(let j=0;j<N;j++)for(let k=0;k<N;k++){const X=x+(k+.5)/N-W/2,Y=y+(j+.5)/N-H/2,w=I[6]*X+I[7]*Y+I[8],u=(I[0]*X+I[1]*Y)/w,t=(I[3]*X+I[4]*Y)/w;if(lt<0)lt=light(u,t);let z;
   if(Math.abs(u)<=SW/2&&Math.abs(t)<=SH/2){z=1;const pu=u+SW/2,pt=t+SH/2;for(const p of parts){const ex=pu-p.cx,ey=pt-p.cy;if(ex*ex+ey*ey>p.R*p.R)continue;if(p.circle||(Math.abs(ex*p.co+ey*p.si)<p.w/2&&Math.abs(ey*p.co-ex*p.si)<p.h/2)){z=p.ref;break}}}else z=o.table*(1+.12*Math.sin(t*.35+wood+Math.sin(u*.02)*3));v+=z}F[y*W+x]=v/(N*N)*lt*o.bright}
 if(o.blur>.2){const R=Math.ceil(o.blur*3),K=[];let t=0;for(let k=-R;k<=R;k++){K.push(Math.exp(-k*k/2/o.blur**2));t+=K.at(-1)}const G=new Float32Array(W*H);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0;for(let k=-R;k<=R;k++)v+=K[k+R]*F[y*W+Math.max(0,Math.min(W-1,x+k))];G[y*W+x]=v/t}for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0;for(let k=-R;k<=R;k++)v+=K[k+R]*G[Math.max(0,Math.min(H-1,y+k))*W+x];F[y*W+x]=v/t}}
 const data=new Uint8ClampedArray(W*H*4);for(let k=0;k<W*H;k++){const z=F[k]+gauss()*o.noise;data[4*k]=z+2;data[4*k+1]=z;data[4*k+2]=z-3;data[4*k+3]=255}
 return{image:{width:W,height:H,data},parts,o,corners:co.map(p=>({x:p[0]+W/2-.5,y:p[1]+H/2-.5}))}}
