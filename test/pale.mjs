// 白い紙の上の白い物。使い方: node pale.mjs 写真フォルダ [verbose]
import * as I from '../dist/index.js';import fs from 'fs';
const cv=await I.load(),D=process.argv[2],V=process.argv[3],st={},ms=[];let bad=0;
for(const f of fs.readdirSync(D).filter(f=>f.endsWith('.json')).sort()){
  const j=JSON.parse(fs.readFileSync(`${D}/${f}`)),im={width:j.w,height:j.h,data:new Uint8Array(fs.readFileSync(`${D}/${f.replace('json','raw')}`))},t=performance.now(),r=cv.measureOnSheet(im,{sheet:{width:210,height:297}});ms.push(performance.now()-t);
  const S=st[j.sc]??={写真:0,白い物:0,正しい:0,惜しい:0,見逃し:0,ない物:0,印刷が混ざる:0,警告なしの間違い:0};S.写真++;let line=f;const near=(p,i)=>Math.hypot(p.center.x-i.x,p.center.y-i.y),used=new Set();
  for(const it of j.items.filter(i=>i.name==='pale')){S.白い物++;const on=r.parts.map((p,i)=>({p,i,e:Math.max(Math.abs(p.length/it.l-1),Math.abs(p.breadth/it.b-1))})).filter(o=>near(o.p,it)<it.l/2+3),b=on.sort((a,b)=>a.e-b.e)[0];on.forEach(o=>used.add(o.i));
    if(!b||b.e>.25)S.見逃し++;else if(b.e<.02||b.e*it.b<.6)S.正しい++;else S.惜しい++;if(on.length>1||b&&b.e>.25)S.印刷が混ざる++;
    if(on.some(o=>o.e>.02)&&r.reliable||b&&b.e<=.25&&!r.warnings.some(w=>w.part===b.i)){S.警告なしの間違い++;line+=' [警告なし]'}
    line+=` | ${it.l.toFixed(1)}x${it.b.toFixed(1)}: ${on.map(o=>`${o.p.length.toFixed(1)}x${o.p.breadth.toFixed(1)}`).join(' ')||'なし'}`}
  S.ない物+=r.parts.filter((p,i)=>!used.has(i)&&p.breadth>15&&!j.items.some(q=>near(p,q)<q.l/2+3)).length;
  if(V)console.log(line,r.warnings.map(w=>w.code+(w.part??'')).join())}
console.table(st);console.log('時間(中央値/最大 ms)',ms.sort((a,b)=>a-b)[ms.length>>1].toFixed(0),ms.at(-1).toFixed(0));
const s=Object.values(st),sum=k=>s.reduce((a,b)=>a+b[k],0),ok=sum('正しい')>=.7*sum('白い物')&&sum('印刷が混ざる')<=.1*sum('白い物')&&sum('ない物')<=.02*sum('写真')&&!sum('警告なしの間違い');console.log(ok?'白い物 合格':'白い物 不合格');if(!ok)process.exitCode=1;
