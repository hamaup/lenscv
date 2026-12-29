// レンズのゆがみ直し。出力の画素ごとに、入力のどこから取るかを計算する。座標は1/32画素、枠外は0 (OpenCVの既定と同じ定義)
// OpenCV 4.12.0 の数の決め方に合わせた部分を含む。一覧は NOTICE、条文は THIRD_PARTY_LICENSES。
#include <wasm_simd128.h>
typedef unsigned char u8; typedef int i32; typedef unsigned int u32; typedef v128_t V;
#define A wasm_f64x2_add
#define M wasm_f64x2_mul
#define C(v) wasm_f64x2_splat(v)
// m: 入力の fx fy cx cy, k1 k2 p1 p2 k3, 出力の fx fy cx cy, 計算式が使える半径の2乗, 枠外を縁の色で埋めるか
__attribute__((export_name("undistort"))) void undistort(const u8*s,i32 sw,i32 sh,i32 cn,u8*d,i32 dw,i32 dh,const double*m){
  const i32 edge=m[14]!=0,ex=(sw-1)*32,ey=(sh-1)*32; const V R=wasm_i32x4_splat(512),one=C(1),k1=C(m[4]),k2=C(m[5]),k3=C(m[8]),fx=C(m[0]*32),cx=C(m[2]*32),fy=C(m[1]*32),cy=C(m[3]*32),lim=C(m[13]),far=C(-1e9);
  for(i32 y=0;y<dh;y++){ const double Y=(y-m[12])/m[10],y2=Y*Y; const V vy=C(Y),vy2=C(y2),p1b=C(m[6]*3*y2),p1a=C(m[6]),p2y=C(2*m[7]*Y),p1y=C(2*m[6]*Y),p2a=C(3*m[7]),p2b=C(m[7]*y2); u8*o=d+y*dw*cn;
    for(i32 x=0;x<dw;x+=2){ V X=wasm_f64x2_make((x-m[11])/m[9],(x+1-m[11])/m[9]),x2=M(X,X),r=A(x2,vy2),q=A(one,M(r,A(k1,M(r,A(k2,M(r,k3))))));
      V u=A(A(M(X,q),M(p1y,X)),A(M(p2a,x2),p2b)),v=A(A(M(vy,q),A(M(p1a,x2),p1b)),M(p2y,X)),in=wasm_f64x2_le(r,lim);
      u=wasm_v128_bitselect(A(M(u,fx),cx),far,in); v=wasm_v128_bitselect(A(M(v,fy),cy),far,in);
      i32 a[4]; wasm_v128_store(a,wasm_i32x4_shuffle(wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_nearest(u)),wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_nearest(v)),0,4,1,5));
      for(i32 k=0;k<2&&x+k<dw;k++){ i32 px=a[2*k],py=a[2*k+1]; if(edge&&px>-(1<<28)){ px=px<0?0:px>ex?ex:px; py=py<0?0:py>ey?ey:py; } const i32 ix=px>>5,iy=py>>5,ax=px&31,ay=py&31; V p,q;
        if(cn==1){ i32 t=0; if((u32)ix<(u32)(sw-1)&&(u32)iy<(u32)(sh-1)){ const u8*b=s+iy*sw+ix; t=(b[0]*(32-ax)+b[1]*ax)*(32-ay)+(b[sw]*(32-ax)+b[sw+1]*ax)*ay; }
          else for(i32 j=0;j<2;j++)for(i32 i=0;i<2;i++) if((u32)(ix+i)<(u32)sw&&(u32)(iy+j)<(u32)sh) t+=s[(iy+j)*sw+ix+i]*(i?ax:32-ax)*(j?ay:32-ay); o[x+k]=(t+512)>>10; continue; }
        if((u32)ix<(u32)(sw-1)&&(u32)iy<(u32)(sh-1)){ const u8*b=s+(iy*sw+ix)*4; p=wasm_v128_load64_zero(b); q=wasm_v128_load64_zero(b+sw*4); }
        else { u32 t[4]={0,0,0,0}; for(i32 j=0;j<2;j++)for(i32 i=0;i<2;i++) if((u32)(ix+i)<(u32)sw&&(u32)(iy+j)<(u32)sh) t[j*2+i]=((const u32*)s)[(iy+j)*sw+ix+i]; p=wasm_v128_load64_zero(t); q=wasm_v128_load64_zero(t+2); }
        p=wasm_u16x8_extend_low_u8x16(p);q=wasm_u16x8_extend_low_u8x16(q); i32 w0=((32-ax)*(32-ay))|((ax*(32-ay))<<16),w1=((32-ax)*ay)|((ax*ay)<<16);
        V t=wasm_i32x4_add(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(p,p,0,4,1,5,2,6,3,7),wasm_i32x4_splat(w0)),wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(q,q,0,4,1,5,2,6,3,7),wasm_i32x4_splat(w1)));
        t=wasm_i16x8_narrow_i32x4(wasm_u32x4_shr(wasm_i32x4_add(t,R),10),t); wasm_v128_store32_lane(o+4*(x+k),wasm_u8x16_narrow_i16x8(t,t),0); } } }
}
