// 映像の動き: 縮小した画像の列、目印の点の強さ、点の追跡(Lucas-Kanade法)、動いた画素
// OpenCV 4.12.0 の数の決め方に合わせた部分を含む。一覧は NOTICE、条文は THIRD_PARTY_LICENSES。
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned short u16; typedef int i32; typedef unsigned int u32; typedef float f32; typedef v128_t V;
#define EX(n) __attribute__((export_name(#n)))
#define L wasm_v128_load
#define S wasm_v128_store
#define FA wasm_f32x4_add
#define FM wasm_f32x4_mul
#define FS wasm_f32x4_sub
static inline f32 sum(V a){ a=FA(a,wasm_i32x4_shuffle(a,a,2,3,0,1)); return wasm_f32x4_extract_lane(a,0)+wasm_f32x4_extract_lane(a,1); }

EX(gray) void gray(const u8*s,u8*d,i32 n){ i32 i=0; for(;i+4<=n;i+=4){ V v=L(s+4*i),l=wasm_u16x8_extend_low_u8x16(v),h=wasm_u16x8_extend_high_u8x16(v); const V w=wasm_i16x8_make(77,150,29,0,77,150,29,0); l=wasm_i32x4_dot_i16x8(l,w);h=wasm_i32x4_dot_i16x8(h,w); V a=wasm_i32x4_add(wasm_i32x4_shuffle(l,h,0,2,4,6),wasm_i32x4_shuffle(l,h,1,3,5,7)); a=wasm_u32x4_shr(wasm_i32x4_add(a,wasm_i32x4_splat(128)),8); a=wasm_i16x8_narrow_i32x4(a,a); wasm_v128_store32_lane(d+i,wasm_u8x16_narrow_i16x8(a,a),0); }
  for(;i<n;i++)d[i]=(77*s[4*i]+150*s[4*i+1]+29*s[4*i+2]+128)>>8; }
// 半分に縮める。1 4 6 4 1 の重み
EX(half) void half(const u8*s,i32 w,i32 h,u8*d,u16*t){ const i32 W=(w+1)/2,H=(h+1)/2; 
  for(i32 y=0;y<H;y++){ const u8*r[5]; for(i32 i=0;i<5;i++){ i32 j=2*y+i-2; if(j<0)j=-j; if(j>=h)j=2*h-2-j; if(j<0)j=0; r[i]=s+j*w; }
    i32 x=0; u16*o=t+2; for(;x+8<=w;x+=8){ V a=wasm_u16x8_load8x8(r[0]+x),b=wasm_u16x8_load8x8(r[1]+x),c=wasm_u16x8_load8x8(r[2]+x),e=wasm_u16x8_load8x8(r[3]+x),f=wasm_u16x8_load8x8(r[4]+x); S(o+x,wasm_i16x8_add(wasm_i16x8_add(wasm_i16x8_add(a,f),wasm_i16x8_shl(wasm_i16x8_add(b,e),2)),wasm_i16x8_mul(c,wasm_i16x8_splat(6)))); } for(;x<w;x++)o[x]=r[0][x]+r[4][x]+4*(r[1][x]+r[3][x])+6*r[2][x];
    o[-1]=o[w>1?1:0];o[-2]=o[w>2?2:0];o[w]=o[w>1?w-2:0];o[w+1]=o[w>2?w-3:0]; u8*q=d+y*W; for(x=0;x<W;x++){ const u16*p=o+2*x; q[x]=(p[-2]+p[2]+4*(p[-1]+p[1])+6*p[0]+128)>>8; } } }
// 角らしさ(弱い方の向きの変化の強さ)。3x3の範囲で足す
EX(corner) void corner(const u8*s,i32 w,i32 h,f32*o,f32*t){ // t: 9*w
  __builtin_memset(o,0,4*w*h); f32*row[3]={t,t+3*w,t+6*w};
  for(i32 y=1;y<h-1;y++){ const u8*a=s+(y-1)*w,*b=a+w,*c=b+w; f32*r=row[(y)%3]; for(i32 x=1;x<w-1;x++){ i32 dx=a[x+1]-a[x-1]+2*(b[x+1]-b[x-1])+c[x+1]-c[x-1],dy=c[x-1]+2*c[x]+c[x+1]-a[x-1]-2*a[x]-a[x+1]; r[3*x]=dx*dx;r[3*x+1]=dx*dy;r[3*x+2]=dy*dy; }
    if(y<3)continue; const f32*p=row[0],*q=row[1],*z=row[2]; f32*e=o+(y-1)*w; for(i32 x=2;x<w-2;x++){ f32 v[3]; for(i32 k=0;k<3;k++){ v[k]=0; for(i32 i=-1;i<=1;i++)v[k]+=p[3*(x+i)+k]+q[3*(x+i)+k]+z[3*(x+i)+k]; } f32 m=(v[0]+v[2])*.5f,d=(v[0]-v[2])*.5f; e[x]=m-__builtin_sqrtf(d*d+v[1]*v[1]); } } }

#define MAXW 33
static f32 P[MAXW*(MAXW+3)],GX[MAXW*(MAXW+3)],GY[MAXW*(MAXW+3)],T[(MAXW+4)*(MAXW+6)];
// 画素の間の値を取る。枠の外は端の画素
static void patch(const u8*s,i32 w,i32 h,f32 x,f32 y,i32 n,f32*o,i32 st){ i32 ix=(i32)__builtin_floorf(x),iy=(i32)__builtin_floorf(y); const f32 a=x-ix,b=y-iy; const V w0=wasm_f32x4_splat((1-a)*(1-b)),w1=wasm_f32x4_splat(a*(1-b)),w2=wasm_f32x4_splat((1-a)*b),w3=wasm_f32x4_splat(a*b); const i32 in=ix>=0&&iy>=0&&ix+n+5<w&&iy+n+1<h; u8 A[MAXW+12],B[MAXW+12];
  for(i32 j=0;j<n;j++){ const u8*p,*q; if(in){ p=s+(iy+j)*w+ix;q=p+w; } else { i32 y0=iy+j,y1=y0+1; y0=y0<0?0:y0>=h?h-1:y0; y1=y1<0?0:y1>=h?h-1:y1; for(i32 i=0;i<n+5;i++){ i32 c=ix+i; c=c<0?0:c>=w?w-1:c; A[i]=s[y0*w+c];B[i]=s[y1*w+c]; } p=A;q=B; }
    #define U(p) wasm_f32x4_convert_i32x4(wasm_u32x4_extend_low_u16x8(wasm_u16x8_extend_low_u8x16(wasm_v128_load32_zero(p))))
    for(i32 i=0;i<n;i+=4)S(o+j*st+i,FA(FA(FM(U(p+i),w0),FM(U(p+i+1),w1)),FA(FM(U(q+i),w2),FM(U(q+i+1),w3)))); } }
// 点を追う。a,b: 縮小画像の列(段ごとの場所 oa)、wh: 段ごとの幅と高さ。p: n個の x,y。q: 答え(最初は予想)。r: 点ごとの 追えたか, 見た目の差
EX(track) void track(const u8*a,const u8*b,const i32*of,const i32*wh,i32 lv,const f32*p,f32*q,f32*r,i32 n,i32 win,i32 iters){ const f32 hw=(win-1)*.5f; i32 tm[4]; for(i32 i=0;i<4;i++)tm[i]=i<((win-1)&3)+1?-1:0; const V tail=L(tm); const i32 st=(win+3)&~3,s2=(win+2+3)&~3;
  for(i32 k=0;k<n;k++){ f32 x=0,y=0; i32 ok=1; f32 err=0; const f32 top=1.f/(1<<(lv-1)); x=(q[2*k]+.5f)*top-.5f; y=(q[2*k+1]+.5f)*top-.5f;
    for(i32 l=lv-1;l>=0;l--){ const i32 w=wh[2*l],h=wh[2*l+1]; const u8*A=a+of[l],*B=b+of[l]; const f32 f=1.f/(1<<l),px=(p[2*k]+.5f)*f-.5f,py=(p[2*k+1]+.5f)*f-.5f; if(l<lv-1){ x=2*x+.5f;y=2*y+.5f; }
      if(px<0||py<0||px>w-1||py>h-1){ if(l==0)ok=0; continue; }
      patch(A,w,h,px-hw-1,py-hw-1,win+2,T,s2); V xx=wasm_f32x4_splat(0),xy=xx,yy=xx,sx=xx,sy=xx; const V c3=wasm_f32x4_splat(3.f/32),c10=wasm_f32x4_splat(10.f/32);
      for(i32 j=0;j<win;j++){ const f32*t=T+(j+1)*s2+1; for(i32 i=0;i<win;i+=4){ V u=FA(FM(c3,FA(FS(L(t+i-s2+1),L(t+i-s2-1)),FS(L(t+i+s2+1),L(t+i+s2-1)))),FM(c10,FS(L(t+i+1),L(t+i-1)))),v=FA(FM(c3,FA(FS(L(t+i+s2-1),L(t+i-s2-1)),FS(L(t+i+s2+1),L(t+i-s2+1)))),FM(c10,FS(L(t+i+s2),L(t+i-s2))));
          if(i+4>win){ i32 m[4]; for(i32 z=0;z<4;z++)m[z]=i+z<win?-1:0; u=wasm_v128_and(u,L(m));v=wasm_v128_and(v,L(m)); } S(P+j*st+i,L(t+i));S(GX+j*st+i,u);S(GY+j*st+i,v); xx=FA(xx,FM(u,u));xy=FA(xy,FM(u,v));yy=FA(yy,FM(v,v)); sx=FA(sx,u);sy=FA(sy,v); } }
      const f32 I=1.f/(win*win),MX=sum(sx)*I,MY=sum(sy)*I; /* 平均を除き、明るさの違いに強くする */ const f32 A1=sum(xx)-MX*MX/I,A2=sum(xy)-MX*MY/I,A3=sum(yy)-MY*MY/I,D=A1*A3-A2*A2,me=(A1+A3-__builtin_sqrtf((A1-A3)*(A1-A3)+4*A2*A2))/(2*win*win); if(me<.1f||D<1e-3f){ if(l==0)ok=0; continue; }
      f32 ox=0,oy=0; for(i32 it=0;it<iters;it++){ if(x<-hw||y<-hw||x>w+hw||y>h+hw){ if(l==0)ok=0; break; }
        patch(B,w,h,x-hw,y-hw,win,T,s2); V bx=wasm_f32x4_splat(0),by=bx,bd=bx; for(i32 j=0;j<win;j++)for(i32 i=0;i<win;i+=4){ V d=FS(L(P+j*st+i),L(T+j*s2+i)); bx=FA(bx,FM(d,L(GX+j*st+i)));by=FA(by,FM(d,L(GY+j*st+i))); bd=FA(bd,i+4>win?wasm_v128_and(d,tail):d); }
        const f32 z=sum(bd),u=sum(bx)-MX*z,v=sum(by)-MY*z,dx=(A3*u-A2*v)/D,dy=(A1*v-A2*u)/D; x+=dx;y+=dy; if(dx*dx+dy*dy<1e-4f)break; if(it&&__builtin_fabsf(dx+ox)<.01f&&__builtin_fabsf(dy+oy)<.01f){ x-=dx*.5f;y-=dy*.5f;break; } ox=dx;oy=dy; }
      if(l==0&&ok){ if(x<0||y<0||x>w-1||y>h-1)ok=0; else { patch(B,w,h,x-hw,y-hw,win,T,s2); for(i32 j=0;j<win;j++)for(i32 i=0;i<win;i++)err+=__builtin_fabsf(P[j*st+i]-T[j*s2+i]); err/=win*win; } } }
    q[2*k]=x;q[2*k+1]=y;r[2*k]=ok;r[2*k+1]=err; } }

// 動いた画素。me: 普段の明るさ(16倍)、va: 普段のばらつき(2乗、16倍)。o: 動いた=255。rate: 覚え直す速さ(1/256単位)
// ca,cc: 普段の候補の明るさと、続けて見えた回数。stay 回続けて同じなら普段と入れ替える(最初の写真にいた人の跡や、置かれた物を消す)
EX(moved) void moved(const u8*s,i32 n,u16*me,u16*va,u8*o,i32 rate,i32 slow,f32 k2,f32 gain,u16*ca,u16*cc,i32 stay){ const f32 a=rate/256.f,b=slow/256.f,ig=1/gain; for(i32 i=0;i<n;i++){ f32 m=me[i]*(1/16.f),v=va[i]*(1/16.f),e=m*gain,d=s[i]-e,d2=d*d; i32 f=d2>k2*(v+4);
    if(f){ f32 c=ca[i]*(1/16.f),g=s[i]-c*gain; const f32 w=v>100?100:v; i32 t=cc[i]; if(t&&g*g<k2*(w+4)){ c+=(s[i]*ig-c)*.125f; t++; if(t>=stay){ const f32 z=m; m=c; c=z; v=w; f=0; d2=g*g; } } else if(t>3)t-=2; else { c=s[i]*ig; t=1; } ca[i]=(u16)(c*16+.5f);cc[i]=t; } else if(cc[i]>1)cc[i]--;
    o[i]=f?255:0; const f32 r=f?b:a; m+=(s[i]-m)*r; if(!f)v+=(d2-v)*r; me[i]=(u16)(m*16+.5f); va[i]=(u16)((v>4000?4000:v)*16+.5f); } }
// ごま粒を消し、小さな穴を埋める: 5x5の中で「動いた」が半分より多いか
EX(clean) i32 clean(const u8*s,i32 w,i32 h,u8*o,u8*t){ i32 all=0; __builtin_memset(t,0,w); for(i32 y=0;y<h;y++){ for(i32 x=0;x<w;x++){ if(y==0){ t[x]=0; for(i32 j=0;j<=2&&j<h;j++)t[x]+=s[j*w+x]&1; } else { if(y+2<h)t[x]+=s[(y+2)*w+x]&1; if(y-3>=0)t[x]-=s[(y-3)*w+x]&1; } } i32 c=0; for(i32 i=0;i<=1&&i<w;i++)c+=t[i]; for(i32 x=0;x<w;x++){ if(x+2<w)c+=t[x+2]; if(x-3>=0)c-=t[x-3]; const i32 on=c>12; o[y*w+x]=on?255:0; all+=on; } } return all; }
