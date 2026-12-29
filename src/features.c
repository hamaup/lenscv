// 目印の点を探して、まわりの模様を128個の数で表す(Lowe 2004 の SIFT の論文から書いた。値の決め方はOpenCVの既定に近い)。点どうしの比較も行う
// OpenCV 4.12.0 の数の決め方に合わせた部分を含む。一覧は NOTICE、条文は THIRD_PARTY_LICENSES。
#include <wasm_simd128.h>
typedef unsigned char u8; typedef int i32; typedef unsigned int u32; typedef float f32;
#define EX(n) __attribute__((export_name(#n)))
extern u8 __heap_base; static u32 top;
static void*get(u32 n){ u32 p=(top+15)&~15u; if((unsigned long long)p+n+64>0xffff0000ull)return 0; top=p+n; u32 have=__builtin_wasm_memory_size(0)*65536u; if(top+64>have||have==0){ if(__builtin_wasm_memory_grow(0,(top+64-have+65535)/65536)==(u32)-1)return 0; } return (void*)p; }
EX(place) u32 place(u32 n){ top=(u32)&__heap_base; return (u32)get(n); }
static inline f32 absf(f32 a){ return __builtin_fabsf(a); }
static f32 expn(f32 x){ if(x<-20)return 0; x*=1.44269504f; f32 fl=__builtin_floorf(x),f=x-fl; union{ i32 i; f32 f; }u; u.i=((i32)fl+127)<<23; return u.f*(1+f*(.6931472f+f*(.2402265f+f*(.0555041f+f*(.0096181f+f*.0013334f))))); } // e^x, x<=0
static f32 ang(f32 y,f32 x){ f32 a=absf(x),b=absf(y),m=a>b?a:b; if(m<1e-12f)return 0; f32 q=(a>b?b:a)/m,s=q*q,r=q*(.99997726f+s*(-.33262347f+s*(.19354346f+s*(-.11643287f+s*(.05265332f-s*.01172120f))))); if(b>a)r=1.57079633f-r; if(x<0)r=3.14159265f-r; r=y<0?6.28318531f-r:r; return r>=6.28318531f?0:r; }

static i32 blur(const f32*s,f32*d,i32 w,i32 h,f32 sg,f32*t){ i32 r=(i32)__builtin_ceilf(sg*3.5f); f32 k[40],z=0; if(r>39)r=39; for(i32 i=0;i<=r;i++){ k[i]=expn(-(f32)i*i/(2*sg*sg)); z+=i?2*k[i]:k[i]; } for(i32 i=0;i<=r;i++)k[i]/=z;
  for(i32 y=0;y<h;y++){ const f32*p=s+y*w; f32*o=t+y*w; i32 x=0; 
    #define EDGE(x) { f32 v=p[x]*k[0]; for(i32 i=1;i<=r;i++){ i32 a=x-i,b=x+i; v+=k[i]*(p[a<0?0:a]+p[b>=w?w-1:b]); } o[x]=v; }
    for(;x<r&&x<w;x++)EDGE(x) for(;x+4<=w-r;x+=4){ v128_t v=wasm_f32x4_mul(wasm_v128_load(p+x),wasm_f32x4_splat(k[0])); for(i32 i=1;i<=r;i++)v=wasm_f32x4_add(v,wasm_f32x4_mul(wasm_f32x4_splat(k[i]),wasm_f32x4_add(wasm_v128_load(p+x-i),wasm_v128_load(p+x+i)))); wasm_v128_store(o+x,v); } for(;x<w;x++)EDGE(x) }
  for(i32 y=0;y<h;y++){ f32*o=d+y*w; const f32*p=t+y*w; for(i32 x=0;x<w;x++)o[x]=p[x]*k[0]; for(i32 i=1;i<=r;i++){ const f32*a=t+(y-i<0?0:y-i)*w,*b=t+(y+i>=h?h-1:y+i)*w; const f32 m=k[i]; for(i32 x=0;x<w;x++)o[x]+=m*(a[x]+b[x]); } }
  return 0; }

typedef struct { f32 x,y,size,angle,power; i32 oct; f32 lx,ly,ls; i32 lay; } Key; // 40バイト
#define SC 3
// 向きと強さの表から、一番強い向きを求める
static i32 dirs(const f32*g,i32 w,i32 h,f32 X,f32 Y,f32 sg,f32*out){ f32 H[36]={0},T[36]; const f32 s=1.5f*sg; i32 r=(i32)(3*s+.5f),cx=(i32)(X+.5f),cy=(i32)(Y+.5f);
  for(i32 j=-r;j<=r;j++){ i32 y=cy+j; if(y<1||y>=h-1)continue; for(i32 i=-r;i<=r;i++){ i32 x=cx+i; if(x<1||x>=w-1)continue; const f32*p=g+y*w+x; f32 dx=p[1]-p[-1],dy=p[w]-p[-w]; i32 b=(i32)(ang(dy,dx)*(36/6.28318531f)+.5f)%36; H[b]+=expn(-(f32)(i*i+j*j)/(2*s*s))*__builtin_sqrtf(dx*dx+dy*dy); } }
  for(i32 q=0;q<2;q++){ for(i32 i=0;i<36;i++)T[i]=(H[(i+34)%36]+H[(i+2)%36])*.0625f+(H[(i+35)%36]+H[(i+1)%36])*.25f+H[i]*.375f; for(i32 i=0;i<36;i++)H[i]=T[i]; }
  f32 m=0; for(i32 i=0;i<36;i++)if(H[i]>m)m=H[i]; i32 n=0; for(i32 i=0;i<36&&n<4;i++){ f32 a=H[(i+35)%36],b=H[i],c=H[(i+1)%36]; if(b>a&&b>c&&b>=.8f*m){ f32 v=i+.5f*(a-c)/(a-2*b+c); out[n++]=(v<0?v+36:v>=36?v-36:v)*(6.28318531f/36); } } return n; }
static f32 sine(f32 a){ if(a>3.14159265f)a-=6.28318531f; f32 s=1; if(a<0){a=-a;s=-1;} if(a>1.57079633f)a=3.14159265f-a; f32 q=a*a; return s*a*(1+q*(-.16666667f+q*(.0083333f+q*(-.00019841f+q*.0000027526f)))); }
static void describe(const f32*g,i32 w,i32 h,const Key*k,u8*out){ f32 H[6][6][8]; __builtin_memset(H,0,sizeof H); const f32 hw=3*k->ls,sn=sine(k->angle),cn=sine(k->angle+1.57079633f>=6.28318531f?k->angle+1.57079633f-6.28318531f:k->angle+1.57079633f); i32 r=(i32)(hw*1.4142136f*5*.5f+.5f),cx=(i32)(k->lx+.5f),cy=(i32)(k->ly+.5f); const f32 fx=k->lx-cx,fy=k->ly-cy; i32 lim=w+h; if(r>lim)r=lim;
  for(i32 j=-r;j<=r;j++){ i32 y=cy+j; if(y<1||y>=h-1)continue; for(i32 i=-r;i<=r;i++){ i32 x=cx+i; if(x<1||x>=w-1)continue; f32 u=i-fx,v=j-fy,a=(cn*u+sn*v)/hw,b=(-sn*u+cn*v)/hw,A=a+1.5f,B=b+1.5f; if(A<=-1||A>=4||B<=-1||B>=4)continue;
      const f32*p=g+y*w+x; f32 dx=p[1]-p[-1],dy=p[w]-p[-w],m=__builtin_sqrtf(dx*dx+dy*dy)*expn(-(a*a+b*b)*.125f),t=ang(dy,dx)-k->angle; if(t<0)t+=6.28318531f; t*=8/6.28318531f;
      i32 ia=(i32)__builtin_floorf(A),ib=(i32)__builtin_floorf(B),it=(i32)t; f32 da=A-ia,db=B-ib,dt=t-it; for(i32 q=0;q<8;q++){ f32 z=m*(q&1?da:1-da)*(q&2?db:1-db)*(q&4?dt:1-dt); H[ib+1+(q>>1&1)][ia+1+(q&1)][(it+(q>>2))&7]+=z; } } }
  f32 V[128],n=0; for(i32 q=0;q<128;q++){ V[q]=H[1+(q>>5)][1+(q>>3&3)][q&7]; n+=V[q]*V[q]; } n=.2f*__builtin_sqrtf(n); f32 s=0; for(i32 q=0;q<128;q++){ if(V[q]>n)V[q]=n; s+=V[q]; } s=s>0?1/s:0; for(i32 q=0;q<128;q++){ i32 v=(i32)(__builtin_sqrtf(V[q]*s)*512+.5f); out[q]=v>255?255:v; } }

static void sift(Key*k,i32 n){ // 強い順に並べる(ヒープ)
  #define SW(a,b) { Key t=k[a];k[a]=k[b];k[b]=t; }
  for(i32 s=n/2-1;s>=0;s--)for(i32 i=s;;){ i32 c=2*i+1; if(c>=n)break; if(c+1<n&&k[c+1].power<k[c].power)c++; if(k[c].power>=k[i].power)break; SW(c,i) i=c; }
  for(i32 e=n-1;e>0;e--){ SW(0,e) for(i32 i=0;;){ i32 c=2*i+1; if(c>=e)break; if(c+1<e&&k[c+1].power<k[c].power)c++; if(k[c].power>=k[i].power)break; SW(c,i) i=c; } } }

// s: 灰色 w*h。twice: 2倍に拡大してから探す。結果は out[0]=Keyの場所 out[1]=128個の数の場所。戻り値は点の数、-1=メモリ不足
EX(detect) i32 detect(const u8*s,i32 w,i32 h,i32 twice,i32 maxn,f32 contrast,u32*out){
  i32 W=twice?2*w:w,H=twice?2*h:h; f32*tmp=get(4*W*H),*base=get(4*W*H); if(!tmp||!base)return -1;
  if(twice){ for(i32 y=0;y<H;y++){ f32 v=y*.5f-.25f; if(v<0)v=0; i32 a=(i32)v,b=a+1<h?a+1:a; f32 q=v-a; for(i32 x=0;x<W;x++){ f32 u=x*.5f-.25f; if(u<0)u=0; i32 c=(i32)u,d=c+1<w?c+1:c; f32 p=u-c; tmp[y*W+x]=((s[a*w+c]*(1-p)+s[a*w+d]*p)*(1-q)+(s[b*w+c]*(1-p)+s[b*w+d]*p)*q)*(1/255.f); } } }
  else for(i32 i=0;i<W*H;i++)tmp[i]=s[i]*(1/255.f);
  f32*work=get(4*W*H); if(!work)return -1; f32 have=twice?1.f:.5f; blur(tmp,base,W,H,__builtin_sqrtf(1.6f*1.6f-have*have),work);
  f32 sg[SC+3]; { f32 k=1.25992105f,p=1.6f; for(i32 i=1;i<SC+3;i++){ f32 q=p*k; sg[i]=__builtin_sqrtf(q*q-p*p); p=q; } }
  f32*G[12][SC+3]; i32 ow[12],oh[12]; i32 cap=20000,n=0; Key*K=get(cap*sizeof(Key)); if(!K)return -1;
  for(i32 o=0;o<12&&(o==0||(W>=16&&H>=16));o++){ ow[o]=W;oh[o]=H; G[o][0]=base; for(i32 i=1;i<SC+3;i++){ G[o][i]=get(4*W*H); if(!G[o][i])return -1; blur(G[o][i-1],G[o][i],W,H,sg[i],work); }
    const f32 pre=.5f*contrast/SC;
    for(i32 L=1;L<=SC;L++){ 
      #define DD(l,p) (G[o][(l)+1][p]-G[o][l][p])
      const f32*a=G[o][L-1],*b=G[o][L],*c=G[o][L+1],*d=G[o][L+2]; const i32 E=5;
      for(i32 y=E;y<H-E;y++)for(i32 x=E;x<W-E;x++){ i32 p=y*W+x; f32 v=c[p]-b[p]; if(absf(v)<=pre)continue; const f32 g=v>0?1:-1; v*=g; i32 ok=1;
          for(i32 j=-W;ok&&j<=W;j+=W)for(i32 i=-1;i<=1;i++){ i32 q=p+j+i; if((q!=p&&(c[q]-b[q])*g>v)||(b[q]-a[q])*g>v||(d[q]-c[q])*g>v){ ok=0; break; } } if(!ok)continue;
          // 画素と画素の間の本当の頂点
          i32 X=x,Y=y,Z=L; f32 dx=0,dy=0,dz=0,V=0; i32 good=0;
          for(i32 it=0;it<5;it++){ i32 q=Y*W+X; f32 m=2*DD(Z,q),gx=.5f*(DD(Z,q+1)-DD(Z,q-1)),gy=.5f*(DD(Z,q+W)-DD(Z,q-W)),gz=.5f*(DD(Z+1,q)-DD(Z-1,q)),xx=DD(Z,q+1)+DD(Z,q-1)-m,yy=DD(Z,q+W)+DD(Z,q-W)-m,zz=DD(Z+1,q)+DD(Z-1,q)-m,xy=.25f*(DD(Z,q+W+1)-DD(Z,q+W-1)-DD(Z,q-W+1)+DD(Z,q-W-1)),xz=.25f*(DD(Z+1,q+1)-DD(Z+1,q-1)-DD(Z-1,q+1)+DD(Z-1,q-1)),yz=.25f*(DD(Z+1,q+W)-DD(Z+1,q-W)-DD(Z-1,q+W)+DD(Z-1,q-W));
            f32 A=yy*zz-yz*yz,B=xz*yz-xy*zz,C=xy*yz-xz*yy,D=xx*A+xy*B+xz*C; if(absf(D)<1e-20f)break; D=-1/D; dx=D*(A*gx+B*gy+C*gz); dy=D*(B*gx+(xx*zz-xz*xz)*gy+(xy*xz-xx*yz)*gz); dz=D*(C*gx+(xy*xz-xx*yz)*gy+(xx*yy-xy*xy)*gz);
            if(absf(dx)<.5f&&absf(dy)<.5f&&absf(dz)<.5f){ V=DD(Z,q)+.5f*(gx*dx+gy*dy+gz*dz); f32 tr=xx+yy,de=xx*yy-xy*xy; good=de>0&&tr*tr*10<121*de&&absf(V)*SC>=contrast; break; }
            if(absf(dx)>1e4f||absf(dy)>1e4f||absf(dz)>1e4f)break; X+=(i32)(dx+(dx>0?.5f:-.5f)); Y+=(i32)(dy+(dy>0?.5f:-.5f)); Z+=(i32)(dz+(dz>0?.5f:-.5f)); if(Z<1||Z>SC||X<E||X>=W-E||Y<E||Y>=H-E)break; }
          if(!good)continue; 
          Key k; k.lx=X+dx; k.ly=Y+dy; k.ls=1.6f*expn((Z+dz-SC)*(.69314718f/SC))*2; k.lay=(i32)(Z+dz+.5f); if(k.lay<0)k.lay=0; k.oct=o; k.power=absf(V); f32 f=(twice?.5f:1.f)*(1<<o); k.size=k.ls*f; 
          k.x=(k.lx+.5f)*f-.5f; k.y=(k.ly+.5f)*f-.5f;
          f32 an[4]; i32 m=dirs(G[o][k.lay],W,H,k.lx,k.ly,k.ls,an); for(i32 i=0;i<m&&n<cap;i++){ k.angle=an[i]; K[n++]=k; } } }
    if(n>=cap)break; i32 w2=W/2,h2=H/2; if(w2<16||h2<16)break; base=get(4*w2*h2); if(!base)return -1; const f32*t=G[o][SC]; 
    for(i32 y=0;y<h2;y++)for(i32 x=0;x<w2;x++){ const f32*p=t+2*y*W+2*x; base[y*w2+x]=.25f*(p[0]+p[1]+p[W]+p[W+1]); } W=w2;H=h2; }
  sift(K,n); if(n>maxn)n=maxn; u8*D=get(128*n+16); if(!D)return -1; for(i32 i=0;i<n;i++)describe(G[K[i].oct][K[i].lay],ow[K[i].oct],oh[K[i].oct],K+i,D+128*i); out[0]=(u32)K; out[1]=(u32)D; return n; }

// a の点ごとに、b の中で一番似た点と、その点から離れた所にある2番目を探す。o: 番号, 距離の2乗, 2番目の距離の2乗。xy: bの点の x,y,大きさ
EX(match) void match(const u8*a,i32 na,const u8*b,i32 nb,const f32*xy,i32*o){
  for(i32 i=0;i<na;i++){ const u8*p=a+128*i; i32 d1=1<<30,d2=1<<30,at=-1;
    for(i32 j=0;j<nb;j++){ const u8*q=b+128*j; v128_t s=wasm_i32x4_splat(0); for(i32 k=0;k<128;k+=16){ v128_t x=wasm_v128_load(p+k),y=wasm_v128_load(q+k),d=wasm_v128_or(wasm_u8x16_sub_sat(x,y),wasm_u8x16_sub_sat(y,x)),l=wasm_u16x8_extend_low_u8x16(d),h=wasm_u16x8_extend_high_u8x16(d); s=wasm_i32x4_add(s,wasm_i32x4_add(wasm_i32x4_dot_i16x8(l,l),wasm_i32x4_dot_i16x8(h,h))); }
      s=wasm_i32x4_add(s,wasm_i32x4_shuffle(s,s,2,3,0,1)); i32 v=wasm_i32x4_extract_lane(s,0)+wasm_i32x4_extract_lane(s,1);
      if(v>=d2)continue; i32 close=0; if(at>=0){ f32 dx=xy[3*j]-xy[3*at],dy=xy[3*j+1]-xy[3*at+1],r=2*xy[3*j+2]; close=dx*dx+dy*dy<r*r; }
      if(v<d1){ if(!close)d2=d1; d1=v; at=j; } else if(!close)d2=v; }
    o[3*i]=at;o[3*i+1]=d1;o[3*i+2]=d2; } }
