// 斜めから撮った想定の合成写真。A4(297x210mm)の白い紙に、寸法の分かる黒い部品を置く。
export const parts=[{kind:'rect',cx:60,cy:55,w:60,h:35,a:0},{kind:'rect',cx:160,cy:70,w:70,h:20,a:25},{kind:'rect',cx:245,cy:120,w:40,h:40,a:-40},{kind:'circle',cx:90,cy:150,w:50,h:50,a:0},{kind:'rect',cx:180,cy:160,w:90,h:12,a:-8}];
export function scene(W=1920,H=1440,seed=1){let s=seed;const rnd=()=>((s=Math.imul(s^s>>>15,1|s)+0x6D2B79F5|0,(s^s>>>14)>>>0)/2**32);
 // 紙(mm)→写真 の投影。逆をたどって色を決める
 const k=W/1920,q=[[330*k,260*k],[1610*k,190*k],[1780*k,1290*k],[150*k,1180*k]];
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q,sx=x0-x1+x2-x3,sy=y0-y1+y2-y3,dx1=x1-x2,dx2=x3-x2,dy1=y1-y2,dy2=y3-y2,D=dx1*dy2-dx2*dy1,g=(sx*dy2-dx2*sy)/D,h=(dx1*sy-sx*dy1)/D;
 const a=x1-x0+g*x1,b=x3-x0+h*x3,c=x0,d=y1-y0+g*y1,e=y3-y0+h*y3,f=y0,I=[e-f*h,c*h-b,b*f-c*e,f*g-d,a-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d];
 const P=parts.map(p=>({...p,co:Math.cos(p.a*Math.PI/180),si:Math.sin(p.a*Math.PI/180)}));const data=new Uint8ClampedArray(W*H*4),N=4;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0;for(let j=0;j<N;j++)for(let i=0;i<N;i++){const X=x+(i+.5)/N-.5,Y=y+(j+.5)/N-.5,w=I[6]*X+I[7]*Y+I[8],u=(I[0]*X+I[1]*Y+I[2])/w*297,t=(I[3]*X+I[4]*Y+I[5])/w*210;let r=.28;if(u>=0&&u<=297&&t>=0&&t<=210){r=.92;for(const p of P){const dx=u-p.cx,dy=t-p.cy;if(p.kind==='circle'?dx*dx+dy*dy<p.w*p.w/4:Math.abs(dx*p.co+dy*p.si)<p.w/2&&Math.abs(dy*p.co-dx*p.si)<p.h/2){r=.16;break}}}v+=r}
  const light=.72+.28*x/W,z=v/16*255*light+(rnd()+rnd()+rnd()-1.5)*8,o=(y*W+x)*4;data[o]=z+3;data[o+1]=z;data[o+2]=z-4;data[o+3]=255}
 return{width:W,height:H,data}}
