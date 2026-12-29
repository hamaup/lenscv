// 左右の写真から奥行き: まわりの明暗の並び(census)の違いを、8方向になめらかにして一番合うずれを選ぶ(Hirschmuller 2008 の論文から)。ほかに写真の向き直し
// OpenCV 4.12.0 の数の決め方に合わせた部分を含む。一覧は NOTICE、条文は THIRD_PARTY_LICENSES。
#include <wasm_simd128.h>
typedef unsigned char u8; typedef signed char i8; typedef unsigned short u16; typedef int i32; typedef unsigned int u32; typedef unsigned long long u64; typedef float f32; typedef double f64; typedef v128_t V;
#define EX(n) __attribute__((export_name(#n)))
#define L wasm_v128_load
#define S wasm_v128_store
// 明暗の並び: 9x7 の1つおきなしの62ビット
EX(census) void census(const u8*s,i32 w,i32 h,u64*o){ for(i32 y=0;y<h;y++)for(i32 x=0;x<w;x++){ const i32 in=x>=4&&x<w-4&&y>=3&&y<h-3; const u8 c=s[y*w+x]; u64 b=0;
  if(in){ for(i32 j=-3;j<=3;j++){ const u8*p=s+(y+j)*w+x; for(i32 i=-4;i<=4;i++)if(i|j)b=b<<1|(p[i]<c); } }
  else for(i32 j=-3;j<=3;j++){ i32 Y=y+j; Y=Y<0?0:Y>=h?h-1:Y; for(i32 i=-4;i<=4;i++)if(i|j){ i32 X=x+i; X=X<0?0:X>=w?w-1:X; b=b<<1|(s[Y*w+X]<c); } } o[y*w+x]=b; } }
// 違いの表。x, ずれ d ごとに 左(x) と 右(x-d-lo)。D は16の倍数
EX(cost) void cost(const u64*a,const u64*b,const u8*s,const u8*t,i32 w,i32 h,i32 lo,i32 D,u8*o,i32 ad){ for(i32 y=0;y<h;y++){ const u64*A=a+y*w,*B=b+y*w; const u8*P=s+y*w,*Q=t+y*w; for(i32 x=0;x<w;x++){ u8*c=o+((long)y*w+x)*D; const u64 v=A[x]; const i32 g=P[x]; for(i32 d=0;d<D;d++){ const i32 X=x-d-lo; if(X<0||X>=w){ c[d]=30; continue; } i32 e=g-Q[X]; e=e<0?-e:e; e=e>ad?ad:e; c[d]=__builtin_popcountll(v^B[X])+e; } } } }
static inline u8 low(V m){ m=wasm_u8x16_min(m,wasm_i8x16_shuffle(m,m,8,9,10,11,12,13,14,15,0,1,2,3,4,5,6,7)); m=wasm_u8x16_min(m,wasm_i8x16_shuffle(m,m,4,5,6,7,0,1,2,3,0,0,0,0,0,0,0,0)); m=wasm_u8x16_min(m,wasm_i8x16_shuffle(m,m,2,3,0,1,0,0,0,0,0,0,0,0,0,0,0,0)); u8 a=wasm_u8x16_extract_lane(m,0),b=wasm_u8x16_extract_lane(m,1); return a<b?a:b; }
// 1方向ぶん: p は前の画素の値(前後に1つずつ余白255)、pm はその最小
static inline u8 path(const u8*c,const u8*p,i32 pm,u8*o,u16*s,i32 D,V p1,i32 p2){ const V M=wasm_u8x16_splat(pm),T=wasm_u8x16_splat(pm+p2>255?255:pm+p2); V m=wasm_u8x16_splat(255); for(i32 d=0;d<D;d+=16){ V b=wasm_u8x16_min(wasm_u8x16_min(L(p+d),T),wasm_u8x16_add_sat(wasm_u8x16_min(L(p+d-1),L(p+d+1)),p1)); b=wasm_u8x16_add_sat(L(c+d),wasm_i8x16_sub(b,M)); S(o+d,b); m=wasm_u8x16_min(m,b); S(s+d,wasm_i16x8_add(L(s+d),wasm_u16x8_extend_low_u8x16(b))); S(s+d+8,wasm_i16x8_add(L(s+d+8),wasm_u16x8_extend_high_u8x16(b))); } return low(m); }
// 8方向の合計 s。t: 作業場 2段*4方向*(w+2)*(D+32) + 最小値 2*4*(w+2)
EX(smooth) void smooth(const u8*c,const u8*g,i32 w,i32 h,i32 D,u16*s,u8*t,i32 P1,i32 P2,i32 P3){ const i32 E=D+32,W=w+2; const V p1=wasm_u8x16_splat(P1); __builtin_memset(s,0,(unsigned long)w*h*D*2); u8*mn=t+8*(long)W*E;
  for(i32 back=0;back<2;back++){ __builtin_memset(t,255,8*(long)W*E); __builtin_memset(mn,0,8*W);
    // 端: 前の画素がないときは0から始める
    #define AT(r,k,x) (t+((((r)*4+(k))*(long)W+(x)+1)*E)+16)
    #define MN(r,k,x) mn[((r)*4+(k))*W+(x)+1]
    for(i32 r=0;r<2;r++)for(i32 k=0;k<4;k++)for(i32 x=-1;x<=w;x++)__builtin_memset(AT(r,k,x),0,D);
    for(i32 n=0;n<h;n++){ const i32 y=back?h-1-n:n,r=n&1,q=1-r,py=back?y+1:y-1; 
      for(i32 k=0;k<4;k++){ __builtin_memset(AT(r,k,-1),0,D);__builtin_memset(AT(r,k,w),0,D);MN(r,k,-1)=0;MN(r,k,w)=0; }
      for(i32 i=0;i<w;i++){ const i32 x=back?w-1-i:i,dx=back?1:-1; const u8*C=c+((long)y*w+x)*D; u16*U=s+((long)y*w+x)*D; const i32 v=g[y*w+x];
        #define P(xx,yy) ({ i32 X=xx,Y=yy,z=P2; if(X>=0&&X<w&&Y>=0&&Y<h){ i32 e=v-g[Y*w+X]; e=e<0?-e:e; z=P2-e*P3/16; if(z<P1+3)z=P1+3; } z; })
        MN(r,0,x)=path(C,AT(r,0,x+dx),MN(r,0,x+dx),AT(r,0,x),U,D,p1,P(x+dx,y));
        MN(r,1,x)=path(C,AT(q,1,x-1),MN(q,1,x-1),AT(r,1,x),U,D,p1,P(x-1,py));
        MN(r,2,x)=path(C,AT(q,2,x),MN(q,2,x),AT(r,2,x),U,D,p1,P(x,py));
        MN(r,3,x)=path(C,AT(q,3,x+1),MN(q,3,x+1),AT(r,3,x),U,D,p1,P(x+1,py)); } } } }
// 一番小さいずれ。o: ずれ(小数、なし=-1e9)。uniq: 2番目との差(%)。r: 1行ぶんの作業場(右から見た最小値と番号)
EX(best) void best(const u16*s,i32 w,i32 h,i32 lo,i32 D,f32*o,i32 uniq,f32 lr,u32*r){ for(i32 y=0;y<h;y++){ const u16*A=s+(long)y*w*D; for(i32 x=0;x<w;x++)r[x]=0xffffffff; f32*q=o+y*w;
    for(i32 x=0;x<w;x++){ const u16*a=A+(long)x*D; i32 b=0; u32 m=65535; for(i32 d=0;d<D;d++){ if(a[d]<m){m=a[d];b=d;} const i32 X=x-d-lo; if(X>=0&&X<w){ const u32 k=(u32)a[d]<<16|d; if(k<r[X])r[X]=k; } }
      const i32 X=x-b-lo; q[x]=-1e9f; if(X<0||X>=w)continue; i32 ok=1; if(uniq)for(i32 d=0;d<D;d++)if((d<b-1||d>b+1)&&(u32)a[d]*(100-uniq)<=m*100){ok=0;break;} if(!ok)continue;
      f32 f=b; if(b>0&&b<D-1){ const i32 l=a[b-1]-m,k=a[b+1]-m; if(l+k>0)f+=l>k?.5f*(l-k)/l:-.5f*(k-l)/k; } q[x]=f+lo; }
    for(i32 x=0;x<w;x++)if(q[x]>-1e8f){ const i32 X=(i32)__builtin_floorf(x-q[x]+.5f); if(X<0||X>=w||r[X]==0xffffffff){q[x]=-1e9f;continue;} f32 e=q[x]-(f32)((i32)(r[X]&0xffff)+lo); if(e>lr||e<-lr)q[x]=-1e9f; } } }
// 3x3の真ん中の値。まわりの答えだけで決める。答えがなくても、まわりの6つ以上がそろっていれば埋める
EX(median) void median(const f32*s,i32 w,i32 h,f32*o){ for(i32 y=0;y<h;y++)for(i32 x=0;x<w;x++){ const f32 c=s[y*w+x]; f32 v[9]; i32 n=0; for(i32 j=y?y-1:0;j<=y+1&&j<h;j++)for(i32 i=x?x-1:0;i<=x+1&&i<w;i++){ const f32 z=s[j*w+i]; if(z<-1e8f)continue; i32 k=n++; while(k&&v[k-1]>z){v[k]=v[k-1];k--;} v[k]=z; } if(c<-1e8f&&(n<6||v[n-1]-v[0]>1.5f)){o[y*w+x]=c;continue;} o[y*w+x]=n&1?v[n/2]:(v[n/2-1]+v[n/2])*.5f; } }
// 小さな島を消す。t: 番号の作業場(2*n)
EX(islands) void islands(f32*s,i32 w,i32 h,i32 least,f32 step,i32*t){ const i32 n=w*h; i32*q=t+n; __builtin_memset(t,0,4*n); for(i32 i=0;i<n;i++){ if(t[i]||s[i]<-1e8f)continue; i32 a=0,b=0; q[b++]=i;t[i]=1; while(a<b){ const i32 p=q[a++],x=p%w; const f32 v=s[p];
      #define G(c,z) if(c){ const i32 u=z; if(!t[u]&&s[u]>-1e8f){ f32 e=s[u]-v; if(e<=step&&e>=-step){t[u]=1;q[b++]=u;} } }
      G(x>0,p-1) G(x<w-1,p+1) G(p>=w,p-w) G(p+w<n,p+w) } if(b<least)for(i32 k=0;k<b;k++)s[q[k]]=-1e9f; } }
// 向きを直した写真。m: 出力の画素から元のカメラの方向への3x3、k: 元のレンズ fx fy cx cy k1 k2 p1 p2 k3
EX(warp) void warp(const u8*s,i32 w,i32 h,i32 ch,const f64*m,const f64*k,u8*o,i32 W,i32 H){ for(i32 y=0;y<H;y++)for(i32 x=0;x<W;x++){ const f64 z=m[6]*x+m[7]*y+m[8],a=(m[0]*x+m[1]*y+m[2])/z,b=(m[3]*x+m[4]*y+m[5])/z,r=a*a+b*b,q=1+r*(k[4]+r*(k[5]+r*k[8])); const f32 u=(a*q+2*k[6]*a*b+k[7]*(r+2*a*a))*k[0]+k[2],v=(b*q+k[6]*(r+2*b*b)+2*k[7]*a*b)*k[1]+k[3]; u8*d=o+((long)y*W+x)*ch;
    if(!(z>0&&u>=-.5f&&v>=-.5f&&u<=w-.5f&&v<=h-.5f)){ for(i32 c=0;c<ch;c++)d[c]=0; continue; } i32 i=(i32)__builtin_floorf(u),j=(i32)__builtin_floorf(v); const f32 e=u-i,f=v-j; const i32 i1=i+1>=w?w-1:i+1,j1=j+1>=h?h-1:j+1; i=i<0?0:i;j=j<0?0:j; const u8*p=s+(long)j*w*ch,*n=s+(long)j1*w*ch;
    for(i32 c=0;c<ch;c++)d[c]=(u8)((p[i*ch+c]*(1-e)+p[i1*ch+c]*e)*(1-f)+(n[i*ch+c]*(1-e)+n[i1*ch+c]*e)*f+.5f); } }
