// OpenCVとの照合: node check.mjs 正解フォルダ
import fs from 'node:fs';import * as I from '../dist/index.js';
const O=process.argv[2],J=JSON.parse(fs.readFileSync(O+'/cases.json')),B=fs.readFileSync(O+'/data.bin'),cv=await I.load();
const at=([p,n])=>new Uint8Array(B.buffer,B.byteOffset+p,n);const R={};let shown=0;
const rec=(f,big,ok,note,off=0)=>{const r=R[f]??={回数:0,不合格:0,最大の差:0};r.回数++;r.最大の差=Math.max(r.最大の差,off);if(!ok){r.不合格++;if(shown++<25)console.log('×',f,note)}};
const flat=p=>p.flatMap(q=>[q.x,q.y]);
const roll=a=>{let b=0;for(let i=2;i<a.length;i+=2)if(a[i+1]<a[b+1]||(a[i+1]===a[b+1]&&a[i]<a[b]))b=i;return a.slice(b).concat(a.slice(0,b)).join()};// 始点の違いだけは無視
for(const c of J.cases){const im={4:{width:c.w,height:c.h,channels:4,data:at(c.rgba)},1:{width:c.w,height:c.h,channels:1,data:at(c.gray)}},big=!c.n.startsWith('乱数');
 for(const t of c.t){
  if(t.f==='iso'){const r=cv.findSubpixelContours(im[1],{level:t.level});const area=a=>{let s=0;for(let i=0,j=a.length-2;i<a.length;j=i,i+=2)s+=a[j]*a[i+1]-a[i]*a[j+1];return s/2},key=a=>{let x=0,y=0;for(let i=0;i<a.length;i+=2){x+=a[i];y+=a[i+1]}return[a.length,x,y,Math.abs(area(a))]},A=r.map(q=>key(flat(q.points))),Z=t.cs.map(key);let off=0;/* 並び順に頼らず1対1で対応を探す */const by=new Map;for(const z of Z){const l=by.get(z[0]);l?l.push(z):by.set(z[0],[z])}const ok=A.length===Z.length&&A.every(a=>{const l=by.get(a[0])??[],i=l.findIndex(z=>z.every((v,k)=>Math.abs(v-a[k])<=1e-3*Math.max(1,a[0])));if(i<0)return false;off=Math.max(off,...l[i].map((v,k)=>Math.abs(v-a[k])/Math.max(1,a[0])));l.splice(i,1);return true});
   // 点そのもの: skimageの点の集合と一致
   const set=new Set(t.cs.flatMap(a=>{const o=[];for(let i=0;i<a.length;i+=2)o.push(Math.round(a[i]*100)+','+Math.round(a[i+1]*100));return o}));let miss=0,n=0;for(const q of r)for(const p of q.points){n++;let hit=0;for(const dx of[0,-1,1])for(const dy of[0,-1,1])if(set.has((Math.round(p.x*100)+dx)+','+(Math.round(p.y*100)+dy)))hit=1;miss+=!hit}rec('findSubpixelContours',big,ok&&!miss,`${c.n} ${r.length}/${t.cs.length} 外れた点${miss}/${n}`,off);continue}
  if(t.f!=='binary'){const r=cv[t.f](im[t.c??4],t.a??undefined),w=at(t.o);let mx=0,over=0;if(r.data.length!==w.length)mx=999;else for(let i=0;i<w.length;i++){const d=Math.abs(r.data[i]-w[i]);if(d>mx)mx=d;if(d>1)over++}
   const loose=t.f==='resize'||t.f==='warpPerspective';let ok=mx<=(loose?1:0);if(t.value!==undefined&&r.value!==t.value)ok=false;rec(t.f,big,ok,`${c.n} ${JSON.stringify(t.a)} ch${t.c??4} 差${mx} 超過${over}/${w.length} ${t.value??''} ${r.value??''}`,mx);continue}
  const b={width:c.w,height:c.h,channels:1,data:at(t.img)};
  const p=cv.components(b),k=v=>v.slice(0,5).join()+','+v[5].toFixed(6)+','+v[6].toFixed(6),a1=p.components.map(q=>k([q.x,q.y,q.width,q.height,q.area,q.centroid.x,q.centroid.y])).sort().join('|'),a2=t.parts.map(k).sort().join('|');
  const cnt=new Uint32Array(p.components.length+1);for(const l of p.labels)cnt[l]++;let lab=p.components.every(q=>cnt[q.label]===q.area);for(let i=0;i<b.data.length;i++)if(!!b.data[i]!==!!p.labels[i])lab=false;rec('components',big,a1===a2&&lab,c.n);
  for(const [kk,simple] of [['tree',true],['full',false]]){if(!t[kk])continue;const r=cv.findContours(b,{mode:'all',simplify:simple}),W=t[kk];
   const key=(list,pt,up)=>list.map((q,i)=>{const chain=[];let j=i;while(j>=0){chain.push(roll(pt(list[j])));j=up(list[j])}return chain.length%2+':'+chain.join('<')}).sort().join('|');
   const okp=key(r,q=>flat(q.points),q=>q.parent)===key(W,q=>q.p,q=>q.up)&&r.every(q=>{let d=0,j=q.parent;while(j>=0){d++;j=r[j].parent}return q.hole===(d%2===1)});rec('findContours '+(simple?'all':'間引きなし'),big,okp,`${c.n} ${r.length}/${W.length}`)}
  const e=cv.findContours(b);rec('findContours external',big,e.map(q=>roll(flat(q.points))).sort().join('|')===t.ext.map(roll).sort().join('|')&&e.every(q=>q.parent===-1&&!q.hole),`${c.n} ${e.length}/${t.ext.length}`);
  for(const s of t.shape){const f=t.tree[s.i].p,P=[];for(let i=0;i<f.length;i+=2)P.push({x:f[i],y:f[i+1]});const m=I.measureContour(P),q=I.minAreaRect(P);
   rec('measureContour',big,Math.abs(m.area-s.area)<1e-6&&Math.abs(m.perimeter-s.len)<=1e-6*Math.max(1,s.len)&&[m.bounds.x,m.bounds.y,m.bounds.width+1,m.bounds.height+1].join()===s.box.join()&&(!s.cen||Math.hypot(m.centroid.x-s.cen[0],m.centroid.y-s.cen[1])<1e-6),`${c.n} ${m.area}/${s.area} ${m.perimeter}/${s.len}`);
   const A=q.length*q.breadth,Z=s.rect[2]*s.rect[3];rec('minAreaRect',big,Math.abs(A-Z)<=1e-4*Math.max(1,Z)+1e-3,`${c.n} 面積 ${A}/${Z} 点${P.length}`,Math.abs(A-Z));
   for(const [eps,w] of s.approx){const r=flat(I.approxPolygon(P,{tolerance:eps}));rec('approxPolygon',big,r.join()===w.join(),`${c.n} eps${eps} ${r.length/2}/${w.length/2} 元${P.length}`)}}
 }}
if(J.cases.length<508)console.log('注意: 正解が',J.cases.length,'枚だけです。基準は508枚');
console.log('OpenCV',J.cv,'画像',J.cases.length);console.table(R);process.exit(Object.values(R).some(r=>r.不合格)||J.cases.length<(process.env.QUICK?1:508)?1:0);
