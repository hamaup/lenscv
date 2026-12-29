// docs/features.md の「2枚の写真の違い」の手順をそのまま動かし、変わった所の数と場所を確かめる
import fs from 'fs';import * as I from '../dist/index.js';import * as G from '../dist/features.js';
const D=process.argv[2],J=JSON.parse(fs.readFileSync(D+'/changes.json')),t=fs.readFileSync(new URL('../docs/features.md',import.meta.url),'utf8'),code=[...t.matchAll(/```js\n([\s\S]*?)```/g)].map(m=>m[1]).find(c=>c.includes('const changes')).replace(/^import .*\n/gm,'').replace(/^const cv = .*\n/m,'');
const F=new Function('cv','f','before','after','perspectiveTransform','transformPoints',code+';return changes'),cv=await I.load(),f=await G.loadFeatures(),img=n=>({width:J.W,height:J.H,data:new Uint8ClampedArray(fs.readFileSync(`${D}/${n}.raw`))});
const iou=(a,[x,y,w,h])=>{const i=Math.max(0,Math.min(a.x+a.width,x+w)-Math.max(a.x,x))*Math.max(0,Math.min(a.y+a.height,y+h)-Math.max(a.y,y));return i/(a.width*a.height+w*h-i)};let good=0,ms=0;
J.cases.forEach((c,i)=>{let r,e='';const s=performance.now();try{r=F(cv,f,img(i+'a'),img(i+'b'),I.perspectiveTransform,I.transformPoints)}catch(x){e=x.message;r=[]}ms+=performance.now()-s;const ok=!e&&r.length===c.want.length&&c.want.every(w=>r.some(a=>iou(a,w)>.5));good+=ok;if(!ok)console.log('×',i,'回転',c.turn,'答え',c.want.length,'出力',r.length,e)});
const n=J.cases.length;console.log(good>=.95*n?'○':'×',`2枚の違い ${good}/${n} 平均${Math.round(ms/n)}ms`);process.exit(good>=.95*n?0:1);
