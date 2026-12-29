// 画像処理の計算部分。値の定義はOpenCVに合わせた。1スレッド、WASM SIMD。
// OpenCV 4.12.0 を元にし、変更した部分を含む。Apache License 2.0。一覧は NOTICE、条文は THIRD_PARTY_LICENSES。
#include <wasm_simd128.h>
typedef unsigned char u8; typedef signed short i16; typedef unsigned short u16; typedef int i32; typedef unsigned int u32;
#define EX(n) __attribute__((export_name(#n)))
#define L wasm_v128_load
#define S wasm_v128_store
static inline i32 rb101(i32 p,i32 n){ if(n==1)return 0; while(p<0||p>=n) p = p<0 ? -p : 2*n-2-p; return p; }
static inline i32 iabs(i32 a){return a<0?-a:a;}
static inline i32 rnd(double v){ return (i32)__builtin_rint(v); }

// RGBA→灰色 (BT.601, 15bit)
EX(gray) void gray(const u8*s,u8*d,i32 n){
  const v128_t k=wasm_i16x8_make(9798,19235,3735,0,9798,19235,3735,0), r=wasm_i32x4_splat(16384); i32 i=0;
  for(;i+16<=n;i+=16){ v128_t o[4]; for(i32 q=0;q<4;q++){ v128_t v=L(s+4*i+16*q);
      v128_t a=wasm_i32x4_dot_i16x8(wasm_u16x8_extend_low_u8x16(v),k), b=wasm_i32x4_dot_i16x8(wasm_u16x8_extend_high_u8x16(v),k);
      v128_t h=wasm_i32x4_add(wasm_i32x4_shuffle(a,b,0,2,4,6),wasm_i32x4_shuffle(a,b,1,3,5,7));
      o[q]=wasm_u32x4_shr(wasm_i32x4_add(h,r),15);}
    S(d+i,wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(o[0],o[1]),wasm_i16x8_narrow_i32x4(o[2],o[3])));}
  for(;i<n;i++) d[i]=(s[4*i]*9798+s[4*i+1]*19235+s[4*i+2]*3735+16384)>>15;
}

#define LO wasm_u16x8_extend_low_u8x16
#define HI wasm_u16x8_extend_high_u8x16
#define ADD wasm_i16x8_add
// t[0..w) (cn個で1画素) の両端を reflect101 で埋める
static void edge(u16*t,i32 w,i32 r,i32 cn){ for(i32 i=1;i<=r;i++)for(i32 c=0;c<cn;c++){ t[-i*cn+c]=t[rb101(-i,w)*cn+c]; t[(w-1+i)*cn+c]=t[rb101(w-1+i,w)*cn+c]; } }

// 5x5 ガウスぼかし(1 4 6 4 1)の専用版
EX(blur5) void blur5(const u8*s,u8*d,i32 w,i32 h,i32 cn,u16*t0){
  const i32 n=w*cn; u16*t=t0+2*cn; const v128_t r=wasm_i16x8_splat(128);
  for(i32 y=0;y<h;y++){
    const u8*a=s+rb101(y-2,h)*n,*b=s+rb101(y-1,h)*n,*c=s+y*n,*e=s+rb101(y+1,h)*n,*f=s+rb101(y+2,h)*n; i32 x=0;
    for(;x+16<=n;x+=16){ v128_t A=L(a+x),B=L(b+x),C=L(c+x),E=L(e+x),F=L(f+x);
#define V(ext) ({ v128_t c_=ext(C); ADD(ADD(ADD(ext(A),ext(F)),wasm_i16x8_shl(ADD(ext(B),ext(E)),2)),ADD(wasm_i16x8_shl(c_,2),wasm_i16x8_shl(c_,1))); })
      S(t+x,V(LO)); S(t+x+8,V(HI)); }
    for(;x<n;x++) t[x]=a[x]+f[x]+4*(b[x]+e[x])+6*c[x];
    edge(t,w,2,cn); u8*o=d+y*n;
    for(x=0;x+16<=n;x+=16){
#define H(p) ({ v128_t c_=L(t+(p)); wasm_u16x8_shr(ADD(r,ADD(ADD(L(t+(p)-2*cn),L(t+(p)+2*cn)),ADD(wasm_i16x8_shl(ADD(L(t+(p)-cn),L(t+(p)+cn)),2),ADD(wasm_i16x8_shl(c_,2),wasm_i16x8_shl(c_,1))))),8); })
      S(o+x,wasm_u8x16_narrow_i16x8(H(x),H(x+8))); }
    for(;x<n;x++) o[x]=(t[x-2*cn]+t[x+2*cn]+4*(t[x-cn]+t[x+cn])+6*t[x]+128)>>8;
  }
}

// 任意の奇数の大きさのぼかし。k は合計256の整数の重み(左右対称)。t0: u16 (w+2r)*cn+16
EX(blur) void blur(const u8*s,u8*d,i32 w,i32 h,i32 cn,const i32*k,i32 ks,u16*t0){
  const i32 n=w*cn,r=ks/2; u16*t=t0+r*cn; const v128_t bias=wasm_i16x8_splat(-32768), rd=wasm_i32x4_splat(32768*256+32768);
  for(i32 y=0;y<h;y++){ i32 x=0; const u8*c=s+y*n;
    for(;x+16<=n;x+=16){ v128_t q=L(c+x),kk=wasm_i16x8_splat(k[r]),a=wasm_i16x8_mul(LO(q),kk),b=wasm_i16x8_mul(HI(q),kk);
      for(i32 i=1;i<=r;i++){ v128_t u=L(s+rb101(y-i,h)*n+x),v=L(s+rb101(y+i,h)*n+x); kk=wasm_i16x8_splat(k[r-i]); a=ADD(a,wasm_i16x8_mul(ADD(LO(u),LO(v)),kk)); b=ADD(b,wasm_i16x8_mul(ADD(HI(u),HI(v)),kk)); }
      S(t+x,a);S(t+x+8,b); }
    for(;x<n;x++){ u32 a=c[x]*k[r]; for(i32 i=1;i<=r;i++)a+=(s[rb101(y-i,h)*n+x]+s[rb101(y+i,h)*n+x])*k[r-i]; t[x]=a; }
    edge(t,w,r,cn); u8*o=d+y*n;
    for(x=0;x+8<=n;x+=8){ const u16*p=t+x-r*cn; v128_t a=rd,b=rd;
      for(i32 i=0;i<ks;i+=2){ v128_t u=wasm_v128_xor(L(p+i*cn),bias),v=i+1<ks?wasm_v128_xor(L(p+(i+1)*cn),bias):wasm_i16x8_splat(0),kk=wasm_i32x4_splat(k[i]|(i+1<ks?k[i+1]<<16:0));
        a=wasm_i32x4_add(a,wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(u,v,0,8,1,9,2,10,3,11),kk)); b=wasm_i32x4_add(b,wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(u,v,4,12,5,13,6,14,7,15),kk)); }
      a=wasm_i16x8_narrow_i32x4(wasm_u32x4_shr(a,16),wasm_u32x4_shr(b,16)); wasm_v128_store64_lane(o+x,wasm_u8x16_narrow_i16x8(a,a),0); }
    for(;x<n;x++){ u32 a=32768; for(i32 i=0;i<ks;i++)a+=t[x+(i-r)*cn]*k[i]; o[x]=a>>16; }
  }
}

// 端の画素を延ばして (w+2r)x(h+2r) に写す
static void pad(const u8*s,u8*p,i32 w,i32 h,i32 cn,i32 r){ i32 W=(w+2*r)*cn; for(i32 y=0;y<h+2*r;y++){ i32 q=y-r;q=q<0?0:q>=h?h-1:q; u8*o=p+y*W; __builtin_memcpy(o+r*cn,s+q*w*cn,w*cn); for(i32 i=0;i<r;i++)for(i32 c=0;c<cn;c++){o[i*cn+c]=o[r*cn+c];o[(r+w+i)*cn+c]=o[(r+w-1)*cn+c];} } }
#define MX(a,b) { v128_t t_=wasm_u8x16_min(a,b); b=wasm_u8x16_max(a,b); a=t_; }
// 3x3 の中央値。縦3画素を先に並べ替え、横の3列で共有する。t: ((w+2)*cn+16)*3
EX(median3) void median3(const u8*s,u8*d,i32 w,i32 h,i32 cn,u8*t){ const i32 n=w*cn,P=(w+2)*cn+16; u8*r[3]={t+cn,t+P+cn,t+2*P+cn};
#define MID(a,b,c) wasm_u8x16_max(wasm_u8x16_min(a,b),wasm_u8x16_min(wasm_u8x16_max(a,b),c))
  for(i32 y=0;y<h;y++){ const u8*a=s+(y?y-1:0)*n,*b=s+y*n,*c=s+(y<h-1?y+1:y)*n; i32 x=0;
    for(;x+16<=n;x+=16){ v128_t A=L(a+x),B=L(b+x),C=L(c+x); MX(A,B) MX(B,C) MX(A,B) S(r[0]+x,A);S(r[1]+x,B);S(r[2]+x,C); }
    for(;x<n;x++){ u8 A=a[x],B=b[x],C=c[x],q; if(A>B){q=A;A=B;B=q;} if(B>C){q=B;B=C;C=q;} if(A>B){q=A;A=B;B=q;} r[0][x]=A;r[1][x]=B;r[2][x]=C; }
    for(i32 k=0;k<3;k++)for(i32 i=0;i<cn;i++){ r[k][i-cn]=r[k][i]; r[k][n+i]=r[k][n-cn+i]; }
    for(x=0;x<n;x+=16){ const u8*l=r[0]+x,*m=r[1]+x,*g=r[2]+x; v128_t lo=wasm_u8x16_max(wasm_u8x16_max(L(l-cn),L(l)),L(l+cn)),hi=wasm_u8x16_min(wasm_u8x16_min(L(g-cn),L(g)),L(g+cn)),m0=L(m-cn),m1=L(m),m2=L(m+cn),md=MID(m0,m1,m2),v=MID(lo,md,hi);
      if(n-x>=16)S(d+y*n+x,v); else { u8 o[16]; S(o,v); __builtin_memcpy(d+y*n+x,o,n-x); } } } }

// 中央値(5x5)。最小と最大を1つずつ捨てていく。p: pad済み作業域+16
EX(median) void median(const u8*s,u8*d,i32 w,i32 h,i32 cn,i32 ks,u8*p){ const i32 r=ks/2,n=ks*ks,m=n/2+2,N=w*cn,W=(w+2*r)*cn; pad(s,p,w,h,cn,r);
  for(i32 y=0;y<h;y++) for(i32 x=0;x<N;x+=16){ v128_t v[25],q[16]; i32 k=0; for(i32 j=0;j<ks;j++)for(i32 i=0;i<ks;i++)v[k++]=L(p+(y+j)*W+x+i*cn);
      for(k=0;k<m;k++)q[k]=v[k]; v128_t*z=q; i32 c=m; i32 nx=m;
      for(;;){ for(i32 i=0;i<c/2;i++)MX(z[i],z[c-1-i]) if(c==3){ MX(z[0],z[1]) MX(z[1],z[2]) break; }
        for(i32 i=1;i<=(c-1)/2;i++)MX(z[0],z[i]) for(i32 i=c/2;i<c-1;i++)MX(z[i],z[c-1]) z[0]=v[nx++]; c--; }
      i32 left=N-x; if(left>=16)S(d+y*N+x,z[1]); else { u8 o[16]; S(o,z[1]); __builtin_memcpy(d+y*N+x,o,left); } } }

// 近所の平均との比較で白黒化。割り算をせず整数で比べる。col:i32 w+2r, cum:i32 w+2r+1
EX(adaptive) void adaptive(const u8*s,u8*d,i32 w,i32 h,i32 ks,i32 delta,i32 inv,i32*col,i32*cum){ const i32 r=ks/2,A=ks*ks; __builtin_memset(col,0,(w+2*r)*4);
#define RY(y) (s+((y)<0?0:(y)>=h?h-1:(y))*w)
  #define ACC(P,OP) { const u8*p_=P; i32 x=0; for(;x+8<=w;x+=8){ v128_t v=wasm_u16x8_load8x8(p_+x); S(col+r+x,wasm_i32x4_##OP(L(col+r+x),wasm_u32x4_extend_low_u16x8(v))); S(col+r+x+4,wasm_i32x4_##OP(L(col+r+x+4),wasm_u32x4_extend_high_u16x8(v))); } for(;x<w;x++)col[r+x]=(#OP)[0]=='a'?col[r+x]+p_[x]:col[r+x]-p_[x]; }
  for(i32 j=-r-1;j<r;j++)ACC(RY(j),add)
  const v128_t VA=wasm_i32x4_splat(A),VD=wasm_i32x4_splat(2*delta-1),IV=wasm_i8x16_splat(inv?255:0);
  for(i32 y=0;y<h;y++){ ACC(RY(y+r),add) ACC(RY(y-r-1),sub) const u8*q=s+y*w; u8*o=d+y*w;
    for(i32 i=0;i<r;i++){col[i]=col[r];col[r+w+i]=col[r+w-1];} cum[0]=0; for(i32 i=0;i<w+2*r;i++)cum[i+1]=cum[i]+col[i]; i32 x=0;
    for(;x+16<=w;x+=16){ v128_t v=L(q+x),l=LO(v),g=HI(v),z[4]={wasm_u32x4_extend_low_u16x8(l),wasm_u32x4_extend_high_u16x8(l),wasm_u32x4_extend_low_u16x8(g),wasm_u32x4_extend_high_u16x8(g)};
      for(i32 k=0;k<4;k++){ v128_t sm=wasm_i32x4_sub(L(cum+x+4*k+ks),L(cum+x+4*k)); z[k]=wasm_i32x4_gt(wasm_i32x4_mul(VA,wasm_i32x4_add(wasm_i32x4_shl(z[k],1),VD)),wasm_i32x4_shl(sm,1)); }
      S(o+x,wasm_v128_xor(IV,wasm_i8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(z[0],z[1]),wasm_i16x8_narrow_i32x4(z[2],z[3])))); }
    for(;x<w;x++){ i32 on=A*(2*(q[x]+delta)-1)>2*(cum[x+ks]-cum[x]); o[x]=(on!=(inv!=0))?255:0; } } }

// 長方形の収縮(dil=0)・膨張(dil=1)。枠外は結果に影響しない。t: (w+2rx)*cn+16 , b: (h+2ry)行ぶん
EX(morph) void morph(const u8*s,u8*d,i32 w,i32 h,i32 cn,i32 kx,i32 ky,i32 dil,u8*t,u8*b){ const i32 n=w*cn,rx=kx/2,ry=ky/2,P=n+2*rx*cn,f=dil?0:255; const v128_t X=wasm_i8x16_splat(dil?255:0);
#define MN(p,q,cnt) { u8*p_=p; const u8*q_=q; i32 x=0; for(;x+16<=(cnt);x+=16)S(p_+x,wasm_v128_xor(X,wasm_u8x16_min(wasm_v128_xor(X,L(p_+x)),wasm_v128_xor(X,L(q_+x))))); for(;x<(cnt);x++)p_[x]=dil?(p_[x]>q_[x]?p_[x]:q_[x]):(p_[x]<q_[x]?p_[x]:q_[x]); }
  __builtin_memset(b,f,ry*n); __builtin_memset(b+(ry+h)*n,f,ry*n);
  for(i32 y=0;y<h;y++){ __builtin_memset(t,f,P); __builtin_memcpy(t+rx*cn,s+y*n,n); i32 l=1; for(;2*l<=kx;l*=2)MN(t,t+l*cn,P-(2*l-1)*cn) if(l<kx)MN(t,t+(kx-l)*cn,n) __builtin_memcpy(b+(y+ry)*n,t,n); }
  i32 l=1; for(;2*l<=ky;l*=2)for(i32 y=0;y+2*l-1<h+2*ry;y++)MN(b+y*n,b+(y+l)*n,n) if(l<ky)for(i32 y=0;y<h;y++)MN(b+y*n,b+(y+ky-l)*n,n)
  __builtin_memcpy(d,b,h*n); }

// RGBA 双線形の拡大縮小。tmp: i32 dw*2 (位置と係数) + i16 dw*4*2 (2行分)
EX(resize) void resize(const u8*s,i32 sw,i32 sh,i32 cn,u8*d,i32 dw,i32 dh,i32*tmp){
  i32*xo=tmp; i32*xa=tmp+dw; i16*r0=(i16*)(tmp+2*dw),*r1=r0+cn*dw; i32 have0=-1,have1=-1;
  double fx=(double)sw/dw,fy=(double)sh/dh;
  for(i32 x=0;x<dw;x++){ float f=(float)((x+.5)*fx-.5); i32 i=(i32)__builtin_floorf(f); f-=i; if(i<0){i=0;f=0;} if(i>=sw-1){ if(sw>1){i=sw-2;f=1;}else{i=0;f=0;} }
    xo[x]=i*cn; xa[x]=(rnd((1.f-f)*2048)&0xffff)|(rnd(f*2048)<<16); }
  for(i32 y=0;y<dh;y++){ float f=(float)((y+.5)*fy-.5); i32 i=(i32)__builtin_floorf(f); f-=i; if(i<0){i=0;f=0;} i32 j=i+1; if(i>=sh-1){i=sh-1;j=sh-1;f=0;}
    i32 b1=rnd(f*2048),b0=rnd((1.f-f)*2048);
    if(have1==i&&have0!=i){ i16*q=r0;r0=r1;r1=q; have0=have1; have1=-1; }
    for(i32 k=0;k<2;k++){ i32 want=k?j:i; if((k?have1:have0)==want)continue; i16*o=k?r1:r0; const u8*p=s+want*sw*cn;
      if(sw==1) for(i32 x=0;x<cn*dw;x++) o[x]=p[x%cn]*128;
      else if(cn==1) for(i32 x=0;x<dw;x++){ const u8*q=p+xo[x]; o[x]=(q[0]*(xa[x]&0xffff)+q[1]*(xa[x]>>16))>>4; }
      else for(i32 x=0;x<dw;x++){ v128_t v=wasm_u16x8_extend_low_u8x16(wasm_v128_load64_zero(p+xo[x]));
        v=wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(v,v,0,4,1,5,2,6,3,7),wasm_i32x4_splat(xa[x]));
        wasm_v128_store64_lane(o+4*x,wasm_i16x8_narrow_i32x4(wasm_i32x4_shr(v,4),v),0);}
      if(k)have1=want;else have0=want; }
    u8*o=d+y*dw*cn; i32 x=0,n=dw*cn; v128_t B0=wasm_i16x8_splat(b0),B1=wasm_i16x8_splat(b1),two=wasm_i16x8_splat(2);
#define M(p) ({ v128_t u=L(r0+(p)),v=L(r1+(p)); v128_t q0=wasm_i16x8_shuffle(wasm_i32x4_extmul_low_i16x8(u,B0),wasm_i32x4_extmul_high_i16x8(u,B0),1,3,5,7,9,11,13,15); v128_t q1=wasm_i16x8_shuffle(wasm_i32x4_extmul_low_i16x8(v,B1),wasm_i32x4_extmul_high_i16x8(v,B1),1,3,5,7,9,11,13,15); wasm_i16x8_shr(wasm_i16x8_add(wasm_i16x8_add(q0,q1),two),2); })
    for(;x+16<=n;x+=16) S(o+x,wasm_u8x16_narrow_i16x8(M(x),M(x+8)));
    for(;x<n;x++) o[x]=(((b0*r0[x])>>16)+((b1*r1[x])>>16)+2)>>2;
  }
}

// Canny (3x3, L1)。向きの判定はOpenCVの canny.cpp を元に変更。work: i16 6*(w+2) 個ぶん + map (w+2)*(h+2) + stack i32 w*h
EX(canny) __attribute__((minsize)) void canny(const u8*s,u8*d,i32 w,i32 h,i32 lo,i32 hi,i16*wk,u8*map,i32*stk){
  i32 W=w+2,sp=0; i16*mg[3],*dx[2],*dy[2]; for(i32 k=0;k<3;k++)mg[k]=wk+k*(w+18)+1; for(i32 k=0;k<2;k++){dx[k]=wk+(3+k)*(w+18);dy[k]=wk+(5+k)*(w+18);}
  __builtin_memset(wk,0,3*(w+18)*2); __builtin_memset(map,1,W*(h+2));
  for(i32 y=0;y<=h;y++){
    i16*mn=mg[(y+1)%3];                       // 行yの強さ
    if(y<h){ const u8*a=s+(y?y-1:0)*w,*c=s+y*w,*e=s+(y<h-1?y+1:y)*w; i16*X=dx[y&1],*Y=dy[y&1];
#define SC(x) { i32 l=(x)?(x)-1:0,r=(x)<w-1?(x)+1:(x); i32 gx=a[r]-a[l]+2*(c[r]-c[l])+e[r]-e[l],gy=e[l]+2*e[x]+e[r]-a[l]-2*a[x]-a[r]; X[x]=gx;Y[x]=gy;mn[x]=iabs(gx)+iabs(gy); }
      SC(0) i32 x=1;
#define X8(p) wasm_u16x8_load8x8(p)
      for(;x+8<w;x+=8){ v128_t al=X8(a+x-1),ar=X8(a+x+1),el=X8(e+x-1),er=X8(e+x+1);
        v128_t gx=wasm_i16x8_add(wasm_i16x8_add(wasm_i16x8_sub(ar,al),wasm_i16x8_sub(er,el)),wasm_i16x8_shl(wasm_i16x8_sub(X8(c+x+1),X8(c+x-1)),1));
        v128_t gy=wasm_i16x8_add(wasm_i16x8_add(wasm_i16x8_sub(el,al),wasm_i16x8_sub(er,ar)),wasm_i16x8_shl(wasm_i16x8_sub(X8(e+x),X8(a+x)),1));
        S(X+x,gx);S(Y+x,gy);S(mn+x,wasm_i16x8_add(wasm_i16x8_abs(gx),wasm_i16x8_abs(gy))); }
      for(;x<w;x++) SC(x) }
    else __builtin_memset(mn,0,w*2);
    if(!y)continue;
    i32 r=y-1; i16*mp=mg[r%3]==mn?mg[r%3]:mg[r%3],*m=mg[(r+1)%3]; const i16*X=dx[r&1],*Y=dy[r&1]; u8*M_=map+(r+1)*W+1; v128_t vl=wasm_i16x8_splat(lo);
    for(i32 x=0;x<w;x+=8){ u32 bits=wasm_i16x8_bitmask(wasm_i16x8_gt(L(m+x),vl)); if(x+8>w)bits&=(1u<<(w-x))-1;
      while(bits){ i32 j=x+__builtin_ctz(bits); bits&=bits-1; i32 v=m[j],xs=X[j],ys=Y[j],ax=iabs(xs),ay=iabs(ys)<<15,t=ax*13573,ok;
        if(ay<t) ok=v>m[j-1]&&v>=m[j+1]; else if(ay>t+(ax<<16)) ok=v>mp[j]&&v>=mn[j]; else { i32 q=(xs^ys)<0?-1:1; ok=v>mp[j-q]&&v>mn[j+q]; }
        if(ok){ if(v>hi){M_[j]=2;stk[sp++]=(i32)(M_+j-map);} else M_[j]=0; } } }
  }
  while(sp){ i32 p=stk[--sp]; const i32 o[8]={-W-1,-W,-W+1,-1,1,W-1,W,W+1}; for(i32 k=0;k<8;k++) if(!map[p+o[k]]){map[p+o[k]]=2;stk[sp++]=p+o[k];} }
  for(i32 y=0;y<h;y++){ u8*q=map+(y+1)*W+1,*o=d+y*w; i32 x=0; v128_t two=wasm_i8x16_splat(2); for(;x+16<=w;x+=16)S(o+x,wasm_i8x16_eq(L(q+x),two)); for(;x<w;x++)o[x]=q[x]==2?255:0; }
}

// 大津の方法でしきい値を決めて白黒化。OpenCVの thresh.cpp を元に変更
EX(otsu) __attribute__((minsize)) i32 otsu(const u8*s,u8*d,i32 n,u32*hs){
  __builtin_memset(hs,0,1024*4); i32 i=0; for(;i+4<=n;i+=4){hs[s[i]]++;hs[256+s[i+1]]++;hs[512+s[i+2]]++;hs[768+s[i+3]]++;} for(;i<n;i++)hs[s[i]]++;
  double sc=1./n,mu=0,mu1=0,q1=0,best=0; i32 T=0; for(i=0;i<256;i++){hs[i]+=hs[256+i]+hs[512+i]+hs[768+i]; mu+=i*(double)hs[i];} mu*=sc;
  for(i=0;i<256;i++){ double p=hs[i]*sc; mu1*=q1; q1+=p; double q2=1-q1; if((q1<q2?q1:q2)<1.1920929e-7||(q1>q2?q1:q2)>1-1.1920929e-7)continue; mu1=(mu1+i*p)/q1; double mu2=(mu-q1*mu1)/q2,sg=q1*q2*(mu1-mu2)*(mu1-mu2); if(sg>best){best=sg;T=i;} }
  v128_t t=wasm_i8x16_splat(T); for(i=0;i+16<=n;i+=16)S(d+i,wasm_u8x16_gt(L(s+i),t)); for(;i<n;i++)d[i]=s[i]>T?255:0; return T;
}

// 8方向の連結成分。runs: 3個組(始,終,仮番号)。戻り値=部品数。stats: 6 double (x,y,w,h,面積,cx,cy→7)
static i32 find(i32*p,i32 a){ while(p[a]!=a){p[a]=p[p[a]];a=p[a];} return a; }
static inline i32 scan(const u8*r,i32 x,i32 w,i32 on){ // 次に(on?非0:0)となる位置
  v128_t z=wasm_i8x16_splat(0); for(;x+16<=w;x+=16){ u32 m=wasm_i8x16_bitmask(wasm_i8x16_eq(L(r+x),z)); if(on)m=~m&0xffff; if(m)return x+__builtin_ctz(m);} for(;x<w;x++)if((r[x]!=0)==on)return x; return w; }
EX(label) __attribute__((minsize)) i32 label(const u8*b,i32 w,i32 h,i32*lab,i32*run,i32*rs,i32*par,double*st){
  i32 n=0,k=0; for(i32 y=0;y<h;y++){ rs[y]=n; i32 q=y?rs[y-1]:0,qe=n; const u8*r=b+y*w; i32 x=0;
    while((x=scan(r,x,w,1))<w){ i32 e=scan(r,x,w,0),id=-1; while(q<qe&&run[3*q+1]<x)q++; // 終は含まない。斜めも接続
      for(i32 z=q;z<qe&&run[3*z]<=e;z++){ i32 g=find(par,run[3*z+2]); if(id<0)id=g; else if(g!=id){ if(g<id){par[id]=g;id=g;}else par[g]=id; } }
      if(id<0){id=k;par[k]=k;k++;} run[3*n]=x;run[3*n+1]=e;run[3*n+2]=id;n++;x=e; } } rs[h]=n;
  i32 c=1; for(i32 i=0;i<k;i++) par[i]= par[i]==i ? -(c++) : par[i]; // 根は負の確定番号、親は必ず自分より小さい番号
  for(i32 i=0;i<k;i++) if(par[i]>=0) par[i]=par[par[i]];
  for(i32 i=0;i<c;i++){double*t=st+7*i;t[0]=w;t[1]=h;t[2]=t[3]=-1;t[4]=t[5]=t[6]=0;}
  __builtin_memset(lab,0,w*h*4);
#define AC(I,x0,x1,y) { double*t=st+7*(I); i32 m=(x1)-(x0); if((x0)<t[0])t[0]=x0; if((y)<t[1])t[1]=y; if((x1)-1>t[2])t[2]=(x1)-1; if((y)>t[3])t[3]=y; t[4]+=m; t[5]+=(double)((x0)+(x1)-1)*m*.5; t[6]+=(double)(y)*m; }
  for(i32 y=0;y<h;y++){ i32 at=0; for(i32 i=rs[y];i<rs[y+1];i++){ i32 a=run[3*i],e=run[3*i+1],I=-par[run[3*i+2]]; if(a>at)AC(0,at,a,y) AC(I,a,e,y) at=e;
      i32*l=lab+y*w; v128_t v=wasm_i32x4_splat(I); i32 x=a; for(;x+4<=e;x+=4)S(l+x,v); for(;x<e;x++)l[x]=I; } if(at<w)AC(0,at,w,y) }
  for(i32 i=0;i<c;i++){double*t=st+7*i; if(t[4]){t[2]=t[2]-t[0]+1;t[3]=t[3]-t[1]+1;t[5]/=t[4];t[6]/=t[4];}} return c;
}

// RGBA 台形補正。m は出力→入力の3x3。座標は1/32画素、枠外は0 (OpenCVの既定と同じ定義)
EX(warp) void warp(const u8*s,i32 sw,i32 sh,i32 cn,u8*d,i32 dw,i32 dh,const double*m){
  const v128_t K=wasm_f64x2_splat(32),two=wasm_f64x2_const(0,1),z=wasm_i8x16_splat(0),R=wasm_i32x4_splat(512);
  for(i32 y=0;y<dh;y++){ double bx=m[1]*y+m[2],by=m[4]*y+m[5],bw=m[7]*y+m[8]; u8*o=d+y*dw*cn;
    for(i32 x=0;x<dw;x+=2){ v128_t xx=wasm_f64x2_add(wasm_f64x2_splat(x),two);
      v128_t ww=wasm_f64x2_add(wasm_f64x2_mul(xx,wasm_f64x2_splat(m[6])),wasm_f64x2_splat(bw)); v128_t iw=wasm_f64x2_div(K,ww); iw=wasm_v128_andnot(iw,wasm_f64x2_eq(ww,z));
      v128_t X=wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_nearest(wasm_f64x2_mul(wasm_f64x2_add(wasm_f64x2_mul(xx,wasm_f64x2_splat(m[0])),wasm_f64x2_splat(bx)),iw)));
      v128_t Y=wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_nearest(wasm_f64x2_mul(wasm_f64x2_add(wasm_f64x2_mul(xx,wasm_f64x2_splat(m[3])),wasm_f64x2_splat(by)),iw)));
      i32 A[4]; S(A,wasm_i32x4_shuffle(X,Y,0,4,1,5));
      for(i32 k=0;k<2&&x+k<dw;k++){ i32 px=A[2*k],py=A[2*k+1],ix=px>>5,iy=py>>5,ax=px&31,ay=py&31; v128_t p,q;
        if(cn==1){ i32 a=0; for(i32 v=0;v<2;v++)for(i32 u=0;u<2;u++) if((u32)(ix+u)<(u32)sw&&(u32)(iy+v)<(u32)sh) a+=s[(iy+v)*sw+ix+u]*(u?ax:32-ax)*(v?ay:32-ay); o[x+k]=(a+512)>>10; continue; }
        if((u32)ix<(u32)(sw-1)&&(u32)iy<(u32)(sh-1)){ const u8*b=s+(iy*sw+ix)*4; p=wasm_v128_load64_zero(b); q=wasm_v128_load64_zero(b+sw*4); }
        else { u32 t[4]={0,0,0,0}; for(i32 v=0;v<2;v++)for(i32 u=0;u<2;u++) if(ix>-2&&iy>-2&&(u32)(ix+u)<(u32)sw&&(u32)(iy+v)<(u32)sh) t[v*2+u]=((const u32*)s)[(iy+v)*sw+ix+u]; p=wasm_v128_load64_zero(t); q=wasm_v128_load64_zero(t+2); }
        p=wasm_u16x8_extend_low_u8x16(p);q=wasm_u16x8_extend_low_u8x16(q);
        i32 w0=((32-ax)*(32-ay))|((ax*(32-ay))<<16),w1=((32-ax)*ay)|((ax*ay)<<16);
        v128_t r=wasm_i32x4_add(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(p,p,0,4,1,5,2,6,3,7),wasm_i32x4_splat(w0)),wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(q,q,0,4,1,5,2,6,3,7),wasm_i32x4_splat(w1)));
        r=wasm_i16x8_narrow_i32x4(wasm_u32x4_shr(wasm_i32x4_add(r,R),10),r); wasm_v128_store32_lane(o+4*(x+k),wasm_u8x16_narrow_i16x8(r,r),0); } } }
}

// 輪郭をたどる(Suzuki-Abe法)。縁をたどる所はOpenCVの contours.cpp を元に変更。out に [点の数, 穴か, 親, x,y,x,y...] を並べ、使ったi32の数を返す。-1=メモリ不足
// 親子は「直前に出会った境界」で決まる。境界は白黒の変わり目だけで調べれば足りる。
static i32 room(i32*p){ u32 need=(u32)p+64,have=__builtin_wasm_memory_size(0)*65536u; if(need<have&&need>(u32)16)return 1; return __builtin_wasm_memory_grow(0,64)!=(u32)-1; }
EX(contours) __attribute__((minsize)) i32 contours(const u8*s,i32 w,i32 h,i32 simple,i32*lab,i32*info,i32*out){ const i32 W=w+2; const i32 D[8]={1,1-W,-W,-1-W,-1,W-1,W,W+1}; static const signed char DX[8]={1,1,0,-1,-1,-1,0,1},DY[8]={0,-1,-1,-1,0,1,1,1};
  __builtin_memset(lab,0,W*(h+2)*4); for(i32 y=0;y<h;y++){ i32*l=lab+(y+1)*W+1; const u8*r=s+y*w; for(i32 x=0;x<w;x++)l[x]=r[x]!=0; }
  i32 nbd=1; i32*o=out; info[1]=1; // info[番号]=親<<1|穴。1は外枠(穴あつかい)
  for(i32 y=0;y<h;y++){ i32 ln=1,x=0; i32*l=lab+(y+1)*W+1; const u8*r=s+y*w;
    while((x=scan(r,x,w,1))<w){ i32 e=scan(r,x,w,0);
      for(i32 side=0;side<2;side++){ i32 X=side?e-1:x,f=l[X]; i32 go = side? f>=1 : f==1; 
        if(go){ nbd++; i32 pi=info[ln],par= (pi&1)==side ? pi>>1 : ln; info[nbd]=par<<1|side;
          i32*p0=l+X,*p1,*p3=p0,*p4; i32 end=side?0:4,q=end,cx=X,cy=y; i32*hd=o; if(!room(o))return -1; o+=3;
          do{ q=(q-1)&7; p1=p0+D[q]; }while(!*p1&&q!=end);
          if(q==end){ *p0=-nbd; *o++=cx;*o++=cy; }
          else { i32 pv=q^4; for(;;){ end=q; do{ q=(q+1)&7; p4=p3+D[q]; }while(!*p4);
              // q まで調べる間に右隣(向き0)の0を見たか
              if((u32)(q-1)<(u32)end) *p3=-nbd; else if(*p3==1) *p3=nbd;
              if(q!=pv||!simple){ if(!room(o))return -1; *o++=cx;*o++=cy; pv=q; }
              cx+=DX[q];cy+=DY[q]; if(p4==p0&&p3==p1)break; p3=p4; q=(q+4)&7; } }
          hd[0]=(o-hd-3)/2; hd[1]=side; hd[2]=par-2; // 親なしは -1
        }
        f=l[X]; if(f!=1)ln=f<0?-f:f; if(X==e-1&&!side&&go){ /* 1画素の幅。右側は同じ画素なので、新しく始めた直後は調べない */ break; } }
      x=e; } }
  return o-out; }


// 等高線 (marching squares)。明るさ level の線を1画素未満の位置で求める。枠外は0とみなすので必ず閉じる。
// nx: 辺→次の辺 i32 2*(w+2)*(h+2)。out に [点の数, 穴か, x,y,...(f32)]。戻り値は contours と同じ
EX(iso) __attribute__((minsize)) i32 iso(const u8*s,i32 w,i32 h,float lv,i32*nx,i32*out){ const i32 W=w+2,H=h+2; __builtin_memset(nx,0,8*W*H);
#define PX(x,y) ((x)<1||(y)<1||(x)>w||(y)>h?0.f:(float)s[((y)-1)*w+(x)-1])
#define HE(x,y) (2*((y)*W+(x)))
#define VE(x,y) (2*((y)*W+(x))+1)
  // 明るい側を常に左に見て進む向きでつなぐ。番号は+1して0を「なし」にする
  i32 lb=(i32)__builtin_floorf(lv); v128_t T=wasm_u8x16_splat(lb<0?0:lb>255?255:lb);
  for(i32 y=0;y<H-1;y++)for(i32 x=0;x<W-1;x++){
    if(x>=1&&y>=1&&y<h){ // 16画素ぶんの2行がすべて同じ側なら飛ばす
      while(x+16<=w){ v128_t a=wasm_u8x16_gt(L(s+(y-1)*w+x-1),T),b=wasm_u8x16_gt(L(s+y*w+x-1),T); u32 m=wasm_i8x16_bitmask(a),n=wasm_i8x16_bitmask(b); if((m==0&&n==0)||(m==0xffff&&n==0xffff))x+=15; else break; } }
    i32 k=(PX(x,y)>lv)|(PX(x+1,y)>lv)<<1|(PX(x+1,y+1)>lv)<<2|(PX(x,y+1)>lv)<<3; if(k==0||k==15)continue;
    i32 t=HE(x,y),b=HE(x,y+1),l=VE(x,y),r=VE(x+1,y);
#define G(a,b) nx[a]=(b)+1;
    switch(k){ case 1:G(t,l)break; case 2:G(r,t)break; case 3:G(r,l)break; case 4:G(b,r)break; case 5:G(t,r)G(b,l)break; case 6:G(b,t)break; case 7:G(b,l)break;
      case 8:G(l,b)break; case 9:G(t,b)break; case 10:G(l,t)G(r,b)break; case 11:G(r,b)break; case 12:G(l,r)break; case 13:G(t,r)break; case 14:G(l,t)break; } }
  i32*o=out; for(i32 i=0;i<2*W*H;i++){ if(!nx[i])continue; i32*hd=o; if(!room(o))return -1; o+=2; i32 e=i; double A=0; float fx=0,fy=0,px=0,py=0; i32 c=0;
    while(nx[e]){ i32 q=e>>1,x=q%W,y=q/W; float a=PX(x,y),b=(e&1)?PX(x,y+1):PX(x+1,y),f=(lv-a)/(b-a),X=x-1+((e&1)?0:f),Y=y-1+((e&1)?f:0);
      if(!room(o))return -1; ((float*)o)[0]=X;((float*)o)[1]=Y;o+=2; if(!c++){fx=X;fy=Y;}else A+=(double)px*Y-(double)X*py; px=X;py=Y; i32 n=nx[e]-1; nx[e]=0; e=n; }
    A+=(double)px*fy-(double)fx*py; hd[0]=c; hd[1]=A<0; if(A==0)o=hd; } // 面積0(1点につぶれた輪郭)は返さない
  return o-out; }
