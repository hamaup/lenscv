// 縮小(面積平均)、2枚の違い、色で探す、同じ形を探す(相関)。値の定義はOpenCVに合わせた。
// OpenCV 4.12.0 を元にし、変更した部分を含む。Apache License 2.0。一覧は NOTICE、条文は THIRD_PARTY_LICENSES。
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned short u16; typedef int i32; typedef unsigned int u32;
#define EX(n) __attribute__((export_name(#n)))
#define L wasm_v128_load
#define S wasm_v128_store
#define FA wasm_f32x4_add
#define FS wasm_f32x4_sub
#define FM wasm_f32x4_mul

// 出力1画素が受け持つ入力の範囲と、両端の画素の重み (OpenCVの resize.cpp computeResizeAreaTab を元に変更)
typedef struct { i32 a,b; float l,r; } Span; // [a,b) は重み1、a-1 が重みl、b が重みr
static Span span(i32 i,double sc,i32 n){ double p=i*sc,q=p+sc; i32 a=(i32)__builtin_ceil(p),b=(i32)__builtin_floor(q); if(b>n-1&&q>=n)b=n; if(a>b)a=b; Span s={a,b,0,0};
  if(a-p>1e-3)s.l=a-p; if(q-b>1e-3&&b<n){ double r=q-b; s.r=r>1?1:r; if(sc<r)s.r=sc; } return s; }
// 面積平均の縮小。dw<=sw, dh<=sh。t: f32 sw*cn+16
EX(area) void area(const u8*s,i32 sw,i32 sh,i32 cn,u8*d,i32 dw,i32 dh,float*t){ const i32 n=sw*cn; const double fx=(double)sw/dw,fy=(double)sh/dh;
  if(cn==1&&sw==2*dw&&sh==2*dh){ const v128_t r=wasm_i16x8_splat(2); for(i32 y=0;y<dh;y++){ const u8*p=s+2*y*sw,*q=p+sw; u8*o=d+y*dw; i32 x=0;
#define P2(k) wasm_u16x8_shr(wasm_i16x8_add(wasm_i16x8_add(wasm_u16x8_extadd_pairwise_u8x16(L(p+2*x+k)),wasm_u16x8_extadd_pairwise_u8x16(L(q+2*x+k))),r),2)
      for(;x+16<=dw;x+=16)S(o+x,wasm_u8x16_narrow_i16x8(P2(0),P2(16))); for(;x<dw;x++)o[x]=(p[2*x]+p[2*x+1]+q[2*x]+q[2*x+1]+2)>>2; } return; }
  if(sw%dw==0&&sh%dh==0&&sh/dh<=256){ const i32 kx=sw/dw,ky=sh/dh; u16*c=(u16*)t; const float k=1.f/(kx*ky);
    for(i32 y=0;y<dh;y++){ const u8*p=s+y*ky*n; u8*o=d+y*dw*cn; i32 x=0;
      for(;x+16<=n;x+=16){ v128_t v=L(p+x),a=wasm_u16x8_extend_low_u8x16(v),b=wasm_u16x8_extend_high_u8x16(v); for(i32 j=1;j<ky;j++){ v=L(p+j*n+x); a=wasm_i16x8_add(a,wasm_u16x8_extend_low_u8x16(v)); b=wasm_i16x8_add(b,wasm_u16x8_extend_high_u8x16(v)); } S(c+x,a);S(c+x+8,b); }
      for(;x<n;x++){ u32 a=0; for(i32 j=0;j<ky;j++)a+=p[j*n+x]; c[x]=a; }
      if(kx==2&&ky==2&&cn==4){ i32 i=0; v128_t r=wasm_i16x8_splat(2); for(;i+2<=dw;i+=2){ v128_t a=L(c+8*i),b=L(c+8*i+8),u=wasm_i64x2_shuffle(a,b,0,2),v=wasm_i64x2_shuffle(a,b,1,3); u=wasm_u16x8_shr(wasm_i16x8_add(wasm_i16x8_add(u,v),r),2); wasm_v128_store64_lane(o+4*i,wasm_u8x16_narrow_i16x8(u,u),0); } for(;i<dw;i++)for(i32 q=0;q<4;q++)o[4*i+q]=(c[8*i+q]+c[8*i+4+q]+2)>>2; }
      else if(cn==4)for(i32 i=0;i<dw;i++){ v128_t a=wasm_i32x4_splat(0); for(i32 j=0;j<kx;j++)a=wasm_i32x4_add(a,wasm_u32x4_load16x4(c+4*(i*kx+j))); a=wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(FM(wasm_f32x4_convert_i32x4(a),wasm_f32x4_splat(k)))); a=wasm_i16x8_narrow_i32x4(a,a); wasm_v128_store32_lane(o+4*i,wasm_u8x16_narrow_i16x8(a,a),0); }
      else for(i32 i=0;i<dw;i++){ u32 a=0; for(i32 j=0;j<kx;j++)a+=c[i*kx+j]; o[i]=(i32)__builtin_rintf(a*k); } } return; }
  for(i32 y=0;y<dh;y++){ Span v=span(y,fy,sh); u8*o=d+y*dw*cn; float wy=v.l+(v.b-v.a)+v.r; i32 first=1;
    for(i32 r=v.l>0?v.a-1:v.a;r<(v.r>0?v.b+1:v.b);r++){ float w=r<v.a?v.l:r<v.b?1.f:v.r; const u8*p=s+r*n; v128_t W=wasm_f32x4_splat(w); i32 x=0;
      for(;x+16<=n;x+=16){ v128_t q=L(p+x),a=wasm_u16x8_extend_low_u8x16(q),b=wasm_u16x8_extend_high_u8x16(q);
#define A1(k,e) { v128_t f=FM(W,wasm_f32x4_convert_i32x4(e)); S(t+x+k,first?f:FA(L(t+x+k),f)); }
        A1(0,wasm_u32x4_extend_low_u16x8(a)) A1(4,wasm_u32x4_extend_high_u16x8(a)) A1(8,wasm_u32x4_extend_low_u16x8(b)) A1(12,wasm_u32x4_extend_high_u16x8(b)) }
      for(;x<n;x++)t[x]=(first?0:t[x])+w*p[x]; first=0; }
    for(i32 x=0;x<dw;x++){ Span h=span(x,fx,sw); float k=1.f/(wy*(h.l+(h.b-h.a)+h.r));
      if(cn==4){ v128_t a=wasm_f32x4_splat(0); for(i32 i=h.a;i<h.b;i++)a=FA(a,L(t+4*i)); if(h.l>0)a=FA(a,FM(wasm_f32x4_splat(h.l),L(t+4*h.a-4))); if(h.r>0)a=FA(a,FM(wasm_f32x4_splat(h.r),L(t+4*h.b)));
        a=wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(FM(a,wasm_f32x4_splat(k)))); a=wasm_i16x8_narrow_i32x4(a,a); wasm_v128_store32_lane(o+4*x,wasm_u8x16_narrow_i16x8(a,a),0); }
      else { float a=0; for(i32 i=h.a;i<h.b;i++)a+=t[i]; if(h.l>0)a+=h.l*t[h.a-1]; if(h.r>0)a+=h.r*t[h.b]; o[x]=(i32)__builtin_rintf(a*k); } } } }

// 2枚の違い。o = max(o, 画素が [lo,hi] からはみ出した量のRGB最大)。lo=hi なら普通の差の絶対値
EX(differ) void differ(const u8*a,const u8*lo,const u8*hi,u8*o,i32 n,i32 cn){ i32 i=0; const v128_t rgb=wasm_i32x4_splat(0xffffff),lo8=wasm_i32x4_splat(255);
#define OUT(p) ({ v128_t A=L(a+(p)); wasm_v128_or(wasm_u8x16_sub_sat(L(lo+(p)),A),wasm_u8x16_sub_sat(A,L(hi+(p)))); })
  if(cn==1)for(;i+16<=n;i+=16)S(o+i,wasm_u8x16_max(L(o+i),OUT(i)));
  else for(;i+16<=n;i+=16){ v128_t q[4]; for(i32 k=0;k<4;k++){ v128_t v=wasm_v128_and(OUT(4*i+16*k),rgb); q[k]=wasm_v128_and(lo8,wasm_u8x16_max(wasm_u8x16_max(v,wasm_u32x4_shr(v,8)),wasm_u32x4_shr(v,16))); }
      S(o+i,wasm_u8x16_max(L(o+i),wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(q[0],q[1]),wasm_i16x8_narrow_i32x4(q[2],q[3])))); }
  for(;i<n;i++)for(i32 c=0;c<(cn==1?1:3);c++){ i32 v=a[i*cn+c],l=lo[i*cn+c]-v,h=v-hi[i*cn+c]; if(h>l)l=h; if(l>o[i])o[i]=l; } }

// 色の範囲に入る画素を255に。HSVへの変換はOpenCVの color_hsv.simd.hpp を元に変更 (H 0〜360, S・V 0〜1)。h0>h1 なら0度をまたぐ
EX(color) void color(const u8*s,u8*d,i32 n,float h0,float h1,float s0,float s1,float v0,float v1){ const v128_t M=wasm_i32x4_splat(255),E=wasm_f32x4_splat(1.1920929e-7f),K=wasm_f32x4_splat(1.f/255);
#define F(x) wasm_f32x4_splat(x)
#define IN(x,a,b) wasm_v128_and(wasm_f32x4_ge(x,F(a)),wasm_f32x4_le(x,F(b)))
  for(i32 i=0;i<n;i+=4){ u32 t[4]={0,0,0,0}; const i32 k=n-i<4?n-i:4; if(k<4)__builtin_memcpy(t,s+4*i,4*k); v128_t p=k<4?L(t):L(s+4*i);
    v128_t r=FM(wasm_f32x4_convert_i32x4(wasm_v128_and(p,M)),K),g=FM(wasm_f32x4_convert_i32x4(wasm_v128_and(wasm_u32x4_shr(p,8),M)),K),b=FM(wasm_f32x4_convert_i32x4(wasm_v128_and(wasm_u32x4_shr(p,16),M)),K);
    v128_t v=wasm_f32x4_pmax(wasm_f32x4_pmax(r,g),b),mn=wasm_f32x4_pmin(wasm_f32x4_pmin(r,g),b),df=FS(v,mn),sa=wasm_f32x4_div(df,FA(v,E)),q=wasm_f32x4_div(F(60),FA(df,E));
    v128_t h=wasm_v128_bitselect(FM(FS(g,b),q),wasm_v128_bitselect(FA(FM(FS(b,r),q),F(120)),FA(FM(FS(r,g),q),F(240)),wasm_f32x4_eq(v,g)),wasm_f32x4_eq(v,r)); h=FA(h,wasm_v128_and(wasm_f32x4_lt(h,F(0)),F(360)));
    v128_t hh=h0<=h1?IN(h,h0,h1):wasm_v128_or(wasm_f32x4_ge(h,F(h0)),wasm_f32x4_le(h,F(h1)));
    u32 m=wasm_i32x4_bitmask(wasm_v128_and(hh,wasm_v128_and(IN(sa,s0,s1),IN(v,v0,v1)))); for(i32 j=0;j<k;j++)d[i+j]=m>>j&1?255:0; } }

// ---- 相関 ----
// 4本ずつ同時に行うFFT(長さN、基数4)。x→結果は x か y に残り、その場所を返す。w: cos,-sin の表(長さN)
static v128_t* fft(v128_t*x,v128_t*y,i32 N,const float*w){ i32 n=N,s=1;
  while(n>=4){ const i32 m=n/4; for(i32 p=0;p<m;p++){ const float*a1=w+2*p*s,*a2=w+4*p*s,*a3=w+6*p*s; const v128_t c1=F(a1[0]),s1=F(a1[1]),c2=F(a2[0]),s2=F(a2[1]),c3=F(a3[0]),s3=F(a3[1]);
      for(i32 q=0;q<s;q++){ v128_t*A=x+2*(q+s*p),*B=A+2*s*m,*C=B+2*s*m,*D=C+2*s*m,*O=y+2*(q+4*s*p);
        v128_t pr=FA(A[0],C[0]),pi=FA(A[1],C[1]),mr=FS(A[0],C[0]),mi=FS(A[1],C[1]),qr=FA(B[0],D[0]),qi=FA(B[1],D[1]),jr=FS(D[1],B[1]),ji=FS(B[0],D[0]);
        O[0]=FA(pr,qr);O[1]=FA(pi,qi); O+=2*s;
#define TW(r,i,c,s_) { v128_t R=r,I=i; O[0]=FS(FM(R,c),FM(I,s_)); O[1]=FA(FM(R,s_),FM(I,c)); O+=2*s; }
        TW(FS(mr,jr),FS(mi,ji),c1,s1) TW(FS(pr,qr),FS(pi,qi),c2,s2) TW(FA(mr,jr),FA(mi,ji),c3,s3) } }
    n/=4;s*=4; v128_t*t=x;x=y;y=t; }
  if(n==2){ for(i32 q=0;q<s;q++){ v128_t*A=x+2*q,*B=A+2*s,*O=y+2*q; O[0]=FA(A[0],B[0]);O[1]=FA(A[1],B[1]);O[2*s]=FS(A[0],B[0]);O[2*s+1]=FS(A[1],B[1]); } x=y; }
  return x; }
// h行w列の(re,im)を縦に変換し、行と列を入れ替えて書く
static void pass(const float*r,const float*i,i32 w,i32 h,float*R,float*I,const float*tw,v128_t*t){
  for(i32 x=0;x<w;x+=4){ for(i32 y=0;y<h;y++){ t[2*y]=L(r+y*w+x); t[2*y+1]=L(i+y*w+x); } v128_t*z=fft(t,t+2*h,h,tw);
    for(i32 y=0;y<h;y+=4)for(i32 c=0;c<2;c++){ v128_t a=z[2*y+c],b=z[2*y+2+c],e=z[2*y+4+c],f=z[2*y+6+c],p=wasm_i32x4_shuffle(a,b,0,4,1,5),q=wasm_i32x4_shuffle(e,f,0,4,1,5),u=wasm_i32x4_shuffle(a,b,2,6,3,7),v=wasm_i32x4_shuffle(e,f,2,6,3,7); float*o=(c?I:R)+x*h+y;
      S(o,wasm_i64x2_shuffle(p,q,0,2));S(o+h,wasm_i64x2_shuffle(p,q,1,3));S(o+2*h,wasm_i64x2_shuffle(u,v,0,2));S(o+3*h,wasm_i64x2_shuffle(u,v,1,3)); } } }
// 正規化した相関 (TM_CCOEFF_NORMED)。cn=1 は灰色、4 はRGBの3色(αは見ない)。
// o: f32 (w-tw+1)*(h-th+1)。nx,ny: FFTの大きさ。wx,wy: 三角関数の表。k: f32 作業域 (2*C+6)*nx*ny, t: f32 16*max(nx,ny), c: 作業域 (w+1)*(24*C)バイト。戻り値0=手本が単色
EX(corr) i32 corr(const u8*s,i32 w,i32 h,const u8*T,i32 tw,i32 th,i32 cn,float*o,i32 nx,i32 ny,const float*wx,const float*wy,float*k,v128_t*t,double*c){
  const i32 C=cn==1?1:3,N=nx*ny,W=w-tw+1,H=h-th+1,sx=nx-tw+1,sy=ny-th+1; double mean[3],norm=0; float*r=k+2*C*N,*i=r+N,*R=i+N,*I=R+N,*AR=I+N,*AI=AR+N;
  for(i32 q=0;q<C;q++){ double a=0,b=0; for(i32 z=0;z<tw*th;z++){ double v=T[z*cn+q]; a+=v;b+=v*v; } mean[q]=a/(tw*th); norm+=b-a*mean[q]; } if(norm<1e-9*tw*th)return 0; norm=__builtin_sqrt(norm);
  for(i32 q=0;q<C;q++){ __builtin_memset(r,0,8*N); for(i32 y=0;y<th;y++)for(i32 x=0;x<tw;x++)r[y*nx+x]=(T[(y*tw+x)*cn+q]-mean[q])/N; pass(r,i,nx,ny,R,I,wy,t); pass(R,I,ny,nx,k+2*q*N,k+(2*q+1)*N,wx,t); }
  i32 have=0,bx[2],by[2];
  for(i32 y=0;y<H;y+=sy)for(i32 x=0;x<W;x+=sx){ bx[have]=x;by[have++]=y; if(have<2&&!(y+sy>=H&&x+sx>=W))continue;
    for(i32 q=0;q<C;q++){ __builtin_memset(r,0,8*N); for(i32 b=0;b<have;b++){ float*f=b?i:r; i32 ww=w-bx[b]<nx?w-bx[b]:nx,hh=h-by[b]<ny?h-by[b]:ny; for(i32 v=0;v<hh;v++){ const u8*p=s+((by[b]+v)*w+bx[b])*cn+q; float*g=f+v*nx; i32 u=0; if(cn==1)for(;u+8<=ww;u+=8){ v128_t e=wasm_i16x8_sub(wasm_u16x8_load8x8(p+u),wasm_i16x8_splat(128)); S(g+u,wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(e))); S(g+u+4,wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(e))); } for(;u<ww;u++)g[u]=(float)p[u*cn]-128; } }
      pass(r,i,nx,ny,R,I,wy,t); pass(R,I,ny,nx,r,i,wx,t); const float*kr=k+2*q*N,*ki=kr+N;
      for(i32 z=0;z<N;z+=4){ v128_t a=L(r+z),b=L(i+z),e=L(kr+z),f=L(ki+z),p=FA(FM(a,e),FM(b,f)),g=FS(FM(b,e),FM(a,f)); S(AR+z,q?FA(L(AR+z),p):p); S(AI+z,q?FA(L(AI+z),g):g); } }
    // 逆変換は実部と虚部を入れ替えて同じ変換を使う
    pass(AI,AR,nx,ny,R,I,wy,t); pass(R,I,ny,nx,i,r,wx,t);
    for(i32 b=0;b<have;b++){ const float*f=b?i:r; i32 ww=W-bx[b]<sx?W-bx[b]:sx,hh=H-by[b]<sy?H-by[b]:sy; for(i32 v=0;v<hh;v++)__builtin_memcpy(o+(by[b]+v)*W+bx[b],f+v*nx,4*ww); } have=0; }
  // 窓の中のばらつきで割る(最後の割り算と打ち切りはOpenCVの templmatch.cpp を元に変更)。列ごとの合計は整数で持つ
  u32*cs=(u32*)c,*cq=cs+C*(w+1); double*ps=c+C*(w+1),*pq=ps+C*(w+1); __builtin_memset(cs,0,8*C*(w+1)); const double A=1./((double)tw*th);
  for(i32 y=0;y<h;y++){ const u8*p=s+y*w*cn,*z=y>=th?p-(long)th*w*cn:0;
    for(i32 q=0;q<C;q++){ u32*a=cs+q*(w+1),*b=cq+q*(w+1); if(cn==1){ i32 x=0; for(;x+8<=w;x+=8){ v128_t v=wasm_u16x8_load8x8(p+x),e=wasm_u32x4_extmul_low_u16x8(v,v),f=wasm_u32x4_extmul_high_u16x8(v,v),g=wasm_i16x8_splat(0); if(z){ g=wasm_u16x8_load8x8(z+x); e=wasm_i32x4_sub(e,wasm_u32x4_extmul_low_u16x8(g,g)); f=wasm_i32x4_sub(f,wasm_u32x4_extmul_high_u16x8(g,g)); v=wasm_i16x8_sub(v,g); }
          S(a+x,wasm_i32x4_add(L(a+x),wasm_i32x4_extend_low_i16x8(v)));S(a+x+4,wasm_i32x4_add(L(a+x+4),wasm_i32x4_extend_high_i16x8(v)));S(b+x,wasm_i32x4_add(L(b+x),e));S(b+x+4,wasm_i32x4_add(L(b+x+4),f)); }
          for(;x<w;x++){ u32 v=p[x],g=z?z[x]:0; a[x]+=v-g;b[x]+=v*v-g*g; } }
      else for(i32 x=0;x<w;x++){ u32 v=p[x*cn+q],g=z?z[x*cn+q]:0; a[x]+=v-g;b[x]+=v*v-g*g; } }
    if(y<th-1)continue;
    for(i32 q=0;q<C;q++){ double a=0,b=0,*f=ps+q*(w+1),*g=pq+q*(w+1); const u32*u=cs+q*(w+1),*v=cq+q*(w+1); f[0]=g[0]=0; for(i32 x=0;x<w;x++){ f[x+1]=a+=u[x]; g[x+1]=b+=v[x]; } }
    float*O=o+(y-th+1)*W; i32 x=0;
#define D2(e) wasm_f64x2_##e
    for(;x+2<=W;x+=2){ v128_t m=D2(splat)(0),q2=m; for(i32 q=0;q<C;q++){ double*f=ps+q*(w+1)+x,*g=pq+q*(w+1)+x; v128_t a=D2(sub)(L(f+tw),L(f)); m=D2(add)(m,D2(mul)(a,a)); q2=D2(add)(q2,D2(sub)(L(g+tw),L(g))); }
      v128_t df=D2(sub)(q2,D2(mul)(m,D2(splat)(A))),flat=D2(le)(df,D2(pmin)(D2(splat)(.5),D2(mul)(q2,D2(splat)(1.1920929e-6)))),n=D2(promote_low_f32x4)(wasm_v128_load64_zero(O+x)),e=D2(mul)(D2(sqrt)(df),D2(splat)(norm)),z1=D2(div)(n,e),ab=D2(abs)(z1);
      v128_t one=D2(splat)(1),v=D2(pmax)(D2(splat)(-1),D2(pmin)(one,z1)); v=wasm_v128_andnot(v,wasm_v128_or(flat,D2(ge)(ab,D2(splat)(1.125)))); wasm_v128_store64_lane(O+x,wasm_f32x4_demote_f64x2_zero(v),0); }
    for(;x<W;x++){ double m=0,q2=0; for(i32 q=0;q<C;q++){ double*f=ps+q*(w+1)+x,*g=pq+q*(w+1)+x,a=f[tw]-f[0]; m+=a*a;q2+=g[tw]-g[0]; } double df=q2-m*A,lim=q2*1.1920929e-6; if(lim>.5)lim=.5; if(df<=lim){O[x]=0;continue;} double v=O[x]/(__builtin_sqrt(df)*norm),a=v<0?-v:v; O[x]=a>=1.125?0:v>1?1:v<-1?-1:v; } }
  return 1; }
