// 第2まとまりをOpenCVの正解と照合: node check2.mjs 正解のフォルダ
import fs from 'node:fs';import * as I from '../dist/index.js';const O=process.argv[2],B=fs.readFileSync(O+'/data2.bin'),{cv:ver,cases}=JSON.parse(fs.readFileSync(O+'/cases2.json','utf8'));
if(cases.length!==304)throw Error('正解の枚数が違う '+cases.length);const cv=await I.load(),get=([p,n])=>new Uint8Array(B.buffer,B.byteOffset+p,n),st={};let bad=0;
const im=(w,h,c,d)=>({width:w,height:h,channels:c,data:d}),cut=(m,x,y,w,h)=>{const c=m.channels,d=new Uint8Array(w*h*c);for(let j=0;j<h;j++)d.set(m.data.subarray(((y+j)*m.width+x)*c,((y+j)*m.width+x+w)*c),j*w*c);return im(w,h,c,d)};
const rec=(k,n,ok,v)=>{const s=st[k]??={件数:0,不合格:0,最大の差:0};s.件数++;s.最大の差=Math.max(s.最大の差,v);if(!ok){s.不合格++;if(bad++<8)console.log('不合格',k,n,v)}};
for(const c of cases){const a4=im(c.w,c.h,4,get(c.a)),b4=im(c.w,c.h,4,get(c.b)),A={4:a4,1:cv.toGray(a4)},Q={4:b4,1:cv.toGray(b4)};
 for(const t of c.t){const o=get(t.o);let m=0,n=c.n+JSON.stringify({...t,o:0,near:0});
  if(t.f==='area'){const r=cv.resize(A[t.c],{width:t.s[0],height:t.s[1],method:'area'}).data;for(let i=0;i<o.length;i++)m=Math.max(m,Math.abs(r[i]-o[i]));rec('面積平均の縮小',n,r.length===o.length&&m<=1,m)}
  if(t.f==='difference'){const r=cv.difference(A[t.c],Q[t.c],{tolerance:t.r}).data;for(let i=0;i<o.length;i++)m=Math.max(m,Math.abs(r[i]-o[i]));rec('2枚の違い',n,r.length===o.length&&m===0,m)}
  if(t.f==='colorMask'){const r=cv.colorMask(a4,t.a).data,near=get(t.near);for(let i=0;i<o.length;i++)if(!near[i]&&r[i]!==o[i])m++;rec('色で探す',n,m===0,m)}
  if(t.f==='match'){const r=cv.matchTemplate(A[t.c],cut(A[t.c],t.x,t.y,t.w,t.h)).data,f=new Float32Array(o.slice().buffer);for(let i=0;i<f.length;i++)m=Math.max(m,Math.abs(r[i]-f[i]));rec('相関',n,r.length===f.length&&m<=.001,m)}}}
console.log('正解: Python版OpenCV',ver);console.table(st);if(bad){console.log('不合格あり',bad);process.exit(1)}
