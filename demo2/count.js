// 写真の中の部品を見つけて、同じ形・同じ大きさの物どうしに分ける。cv: LensCV.load() の結果
const inside=(p,o)=>{let on=false;for(let i=0,j=o.length-1;i<o.length;j=i++)if((o[i].y>p.y)!==(o[j].y>p.y)&&p.x<(o[j].x-o[i].x)*(p.y-o[i].y)/(o[j].y-o[i].y)+o[i].x)on=!on;return on};
function onPaper(cv,im,f){ // 紙の上の実際の形(mm)に直してから比べる。斜めに撮っても同じ形になる
 const long=297,s=f.aspect>1?{width:long,height:long/f.aspect}:{width:long*f.aspect,height:long},m=cv.measureOnSheet(im,{sheet:s,minArea:6});if(!m.sheet)return null;
 const R=[{x:0,y:0},{x:s.width,y:0},{x:s.width,y:s.height},{x:0,y:s.height}],M=LensCV.perspectiveTransform(m.sheet,R),B=LensCV.perspectiveTransform(R,m.sheet);
 return{sheet:m.sheet,warnings:[...new Set(m.warnings.map(w=>w.code))],parts:m.parts.flatMap(p=>cut(cv,LensCV.transformPoints(p.outline,M)).map(q=>({outline:q.same?p.outline:LensCV.transformPoints(q,B),flat:q})))}}
// 紙の上で触れ合っている物も、同じ決まりで分ける(1mmを6画素にして塗りつぶしてから)
function cut(cv,o){const as=()=>{const q=o.slice();q.same=true;return[q]};if(solid(o)>.93)return as();
 const Z=6,x0=Math.min(...o.map(p=>p.x))-1,y0=Math.min(...o.map(p=>p.y))-1,W=Math.ceil((Math.max(...o.map(p=>p.x))-x0+1)*Z),H=Math.ceil((Math.max(...o.map(p=>p.y))-y0+1)*Z),d=new Uint8ClampedArray(W*H);if(W*H>4e6)return as();
 for(let y=0;y<H;y++){const Y=y/Z+y0,xs=[];for(let i=0,j=o.length-1;i<o.length;j=i++)if((o[i].y>Y)!==(o[j].y>Y))xs.push((o[j].x-o[i].x)*(Y-o[i].y)/(o[j].y-o[i].y)+o[i].x);xs.sort((a,b)=>a-b);for(let i=0;i+1<xs.length;i+=2)d.fill(255,y*W+Math.max(0,Math.ceil((xs[i]-x0)*Z)),y*W+Math.min(W,Math.floor((xs[i+1]-x0)*Z)+1))}
 const c=cv.findSubpixelContours(separate(cv,{width:W,height:H,channels:1,data:d},127,3*Z*Z),{level:127}).filter(c=>!c.hole&&LensCV.measureContour(c.points).area>3*Z*Z);return c.length>1&&c.every(q=>solid(q.points)>.9)?c.map(c=>c.points.map(p=>({x:p.x/Z+x0,y:p.y/Z+y0}))):as()}
// 触れ合ってつながった物を分ける。両側がふくらみ、間がくびれている所だけを切る。頭と軸のあるねじのように、軸の太さがそのまま続く物は切らない
const NECK=.8;
function separate(cv,g,level,least){
 const {width:w,height:h}=g,on=new Uint8Array(w*h);for(let i=0;i<on.length;i++)on[i]=g.data[i]>level?255:0;
 const {components:C,labels:L}=cv.components({width:w,height:h,channels:1,data:on}),out=new Uint8ClampedArray(g.data),doubt=[];
 for(const c of C){if(c.area<2*least||c.width>w*.98&&c.height>h*.98)continue;
  const W=c.width+2,H=c.height+2,N=W*H,m=new Uint8Array(N);for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)m[(y+1)*W+x+1]=L[(c.y+y)*w+c.x+x]===c.label?1:0;
  // 穴を埋める。ただし物と物のすき間(まわりから押されてへこんだ形)は埋めない
  const no=new Uint8Array(N);for(let i=0;i<N;i++)no[i]=m[i]?0:255;const E=cv.components({width:W,height:H,channels:1,data:no}),fill=new Set;
  for(const e of E.components){if(e.label===E.labels[0])continue;const q=cv.findContours({width:W,height:H,channels:1,data:Uint8Array.from(E.labels,v=>v===e.label?255:0)},{simplify:false}).filter(z=>!z.hole).sort((a,b)=>b.points.length-a.points.length)[0];if(!q||e.area<60||solid(q.points)>.75)fill.add(e.label)}
  for(let i=0;i<N;i++)if(!m[i]&&fill.has(E.labels[i]))m[i]=1;
  // 縁までの距離(3-4の近似)
  const D=new Float32Array(N),far=1e9;for(let i=0;i<N;i++)D[i]=m[i]?far:0;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;if(D[i])D[i]=Math.min(D[i],D[i-1]+1,D[i-W]+1,D[i-W-1]+1.4142,D[i-W+1]+1.4142)}
  for(let y=H-2;y>0;y--)for(let x=W-2;x>0;x--){const i=y*W+x;if(D[i])D[i]=Math.min(D[i],D[i+1]+1,D[i+W]+1,D[i+W+1]+1.4142,D[i+W-1]+1.4142)}
  // 高い所から順に広げ、くびれで出会ったら別の物とする
  let top=0;for(let i=0;i<N;i++)if(D[i]>top)top=D[i];const bins=Array.from({length:Math.ceil(top*2)+1},()=>[]);for(let i=0;i<N;i++)if(D[i])bins[Math.round(D[i]*2)].push(i);
  const lab=new Int32Array(N),up=[0],peak=[0],find=v=>{while(up[v]!==v)v=up[v]=up[up[v]];return v},apart=new Set,key=(a,b)=>a<b?a*1e6+b:b*1e6+a;
  for(let b=bins.length-1;b>=0;b--)for(const i of bins[b]){let me=0;const seen=[];for(const j of [i-1,i+1,i-W,i+W,i-W-1,i-W+1,i+W-1,i+W+1])if(lab[j]){const r=find(lab[j]);if(!seen.includes(r))seen.push(r)}
   if(!seen.length){up.push(up.length);peak.push(D[i]);lab[i]=up.length-1;continue}
   seen.sort((a,b)=>peak[b]-peak[a]);me=seen[0];{let q=0,z=-1;for(const j of [i-1,i+1,i-W,i+W,i-W-1,i-W+1,i+W-1,i+W+1])if(lab[j]&&D[j]>z){z=D[j];q=j}lab[i]=find(lab[q])}for(const r of seen.slice(1))if(D[i]>=NECK*peak[r]||peak[r]<.2*top){if(D[i]<.93*peak[r]&&peak[r]>.4*top)doubt.push(c);up[r]=me}}
  const size=new Map;for(let i=0;i<N;i++)if(lab[i]){lab[i]=find(lab[i]);size.set(lab[i],(size.get(lab[i])||0)+1)}
  if(size.size<2)continue;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x,a=lab[i];if(!a)continue;const k=(c.y+y-1)*w+c.x+x-1;if([i+1,i+W,i+W+1,i+W-1].some(j=>lab[j]&&lab[j]!==a))out[k]=0;else if(!on[k]&&m[i])out[k]=Math.min(255,level+40)}
 }
 return{width:w,height:h,channels:1,data:out,doubt}}
const around=q=>q.reduce((t,a,i)=>{const b=q[(i+1)%q.length];return t+Math.hypot(a.x-b.x,a.y-b.y)},0);
function hull(p){const s=[...p].sort((a,b)=>a.x-b.x||a.y-b.y),half=q=>{const r=[];for(const c of q){while(r.length>1&&(r[r.length-1].x-r[r.length-2].x)*(c.y-r[r.length-2].y)-(r[r.length-1].y-r[r.length-2].y)*(c.x-r[r.length-2].x)<=0)r.pop();r.push(c)}r.pop();return r},u=[...half(s),...half(s.reverse())];return u}
function solid(p){const u=hull(p),A=q=>Math.abs(q.reduce((t,a,i)=>{const b=q[(i+1)%q.length];return t+a.x*b.y-b.x*a.y},0))/2;return A(p)/(A(u)||1)}
function onPlain(cv,im){ // 紙がないとき: 無地の背景の色をなめらかな面として求め、それと違う所を部品とみなす
 const {width:w,height:h}=im,k=Math.max(1,Math.max(w,h)/160),W=Math.max(8,Math.round(w/k)),H=Math.max(8,Math.round(h/k)),s=cv.resize(im,{width:W,height:H,method:'area'}).data,n=W*H,row=(x,y)=>[1,x,y,x*x,x*y,y*y],med=a=>[...a].sort((p,q)=>p-q)[a.length>>1];
 // 出発点は写真のふちの色。物が写真の半分以上をおおっていても背景を取り違えない
 const rim=i=>{const x=i%W,y=i/W|0,t=Math.min(W,H)*.08;return x<t||y<t||x>=W-t||y>=H-t},mid=[0,1,2].map(c=>med(s.filter((_,i)=>i%4===c&&rim(i>>2)))),low=a=>[...a].sort((p,q)=>p-q)[a.length*.35|0]*1.4;let C=mid.map(v=>[v,0,0,0,0,0]),e=new Float32Array(n),spread=0;
 for(let r=0;r<9;r++){for(let i=0;i<n;i++){const q=row((i%W)/W-.5,(i/W|0)/H-.5);e[i]=Math.max(...C.map((c,j)=>Math.abs(s[4*i+j]-c.reduce((a,v,z)=>a+v*q[z],0))))}
  const near=low(e),lim=Math.max(3,r<3?near*1.3:near*3);spread=near;C=C.map((_,j)=>{const A=Array.from({length:6},()=>new Float64Array(7));for(let i=0;i<n;i++)if(e[i]<=lim){const q=row((i%W)/W-.5,(i/W|0)/H-.5);for(let a=0;a<6;a++){for(let b=0;b<6;b++)A[a][b]+=q[a]*q[b];A[a][6]+=q[a]*s[4*i+j]}}
   for(let a=0;a<6;a++){A[a][a]+=1e-6*n;for(let b=0;b<6;b++)if(b!==a){const f=A[b][a]/A[a][a];for(let c=a;c<7;c++)A[b][c]-=f*A[a][c]}}return[...A].map((v,a)=>v[6]/v[a])})}
 const d=new Uint8ClampedArray(w*h),B=C.map(()=>0);for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){const u=x/w-.5,v=y/h-.5;let m=0;for(let j=0;j<3;j++){const c=C[j],b=c[0]+c[1]*u+c[2]*v+c[3]*u*u+c[4]*u*v+c[5]*v*v,t=Math.abs(im.data[4*i+j]-b);if(t>m)m=t}d[i]=2*m}
 let g=cv.gaussianBlur({width:w,height:h,channels:1,data:d},{sigma:Math.max(.8,Math.min(w,h)/900)});const side=Math.min(w,h),odd=v=>Math.max(3,Math.round(v)|1),floor=2*Math.max(9,spread*4),least=w*h*1.5e-4,otsu=q=>Math.max(cv.threshold(q).level*.8,floor);
 let level=otsu(g);
 // 方眼紙や罫線: 写真いっぱいに広がる細い網が見つかったら、線が消えるまで細い物を削る
 const net=q=>{const m=cv.resize(q,{width:w,height:h,method:'bilinear'});for(let i=0;i<m.data.length;i++)m.data[i]=m.data[i]>level?255:0;return cv.components(m).components.some(c=>c.width>w*.6&&c.height>h*.6&&c.area<c.width*c.height*.5)};
 let ruled=false;for(const z of [200,130,90,65]){if(!net(g))break;ruled=true;g=cv.morphology(g,{operation:'open',size:odd(side/z)});level=otsu(g)}
 if(!ruled)g=cv.morphology(g,{operation:'close',size:odd(side/180)});
g=separate(cv,g,level,least);
 let list=cv.findSubpixelContours(g,{level}).filter(c=>!c.hole).map(c=>({o:c.points,a:LensCV.measureContour(c.points).area})).filter(c=>c.a>least&&c.a<w*h*.25&&c.o.every(p=>p.x>2&&p.y>2&&p.x<w-3&&p.y<h-3)).sort((a,b)=>b.a-a.a);
 list=list.filter((c,i)=>!list.slice(0,i).some(b=>inside(c.o[0],b.o)));
 // ほかの物よりけた違いに小さい点はごみ、罫線の上の細長い切れ端は線の残りとみなす
 const usual=list.length?med(list.map(c=>c.a)):0;list=list.filter(c=>{if(c.a<usual*.02)return false;if(!ruled)return true;const b=LensCV.minAreaRect(c.o);return b.length<8*b.breadth});// 分けきれず、でこぼこで大きいまま残った物
 const lump=list.some(c=>c.a>usual*1.7&&solid(c.o)<.9&&g.doubt.some(b=>c.o[0].x>=b.x-2&&c.o[0].y>=b.y-2&&c.o[0].x<=b.x+b.width+2&&c.o[0].y<=b.y+b.height+2));// ぎざぎざの形や細長い線が混じるのは、背景の模様や光の反射を拾っているとき
 const ragged=list.filter(c=>{const p=c.o.filter((_,i)=>i%4===0),b=LensCV.minAreaRect(c.o);return around(p)>1.28*around(hull(p))||b.length>12*b.breadth}),busy=ragged.length>=2||ragged.some(c=>c.a>usual||list.length<6);
 return{sheet:null,warnings:[...lump?['TOUCHING']:[],...busy?['BUSY']:[]],parts:list.map(c=>({outline:c.o,flat:c.o}))}}
function findParts(cv,im){const f=cv.findSheet(im);return f&&onPaper(cv,im,f)||onPlain(cv,im)}
// tolerance: 1(きびしい)から5(ゆるい)
const sortParts=(parts,tolerance,flat)=>LensMore.groupOutlines(parts.map(p=>p.flat),{maxDifference:[.008,.012,.02,.035,.06][tolerance-1],sizeTolerance:[.04,.06,.09,.15,.25][tolerance-1]*(flat?1:1.4)});
if(typeof module!=='undefined')module.exports={findParts,sortParts};
