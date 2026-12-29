// 写真の中の部品を見つけて、同じ形・同じ大きさの物どうしに分ける。cv: LensCV.load() の結果
const inside=(p,o)=>{let on=false;for(let i=0,j=o.length-1;i<o.length;j=i++)if((o[i].y>p.y)!==(o[j].y>p.y)&&p.x<(o[j].x-o[i].x)*(p.y-o[i].y)/(o[j].y-o[i].y)+o[i].x)on=!on;return on};
function onPaper(cv,im,f){ // 紙の上の実際の形(mm)に直してから比べる。斜めに撮っても同じ形になる
 const long=297,s=f.aspect>1?{width:long,height:long/f.aspect}:{width:long*f.aspect,height:long},m=cv.measureOnSheet(im,{sheet:s,minArea:6});if(!m.sheet)return null;
 const R=[{x:0,y:0},{x:s.width,y:0},{x:s.width,y:s.height},{x:0,y:s.height}],M=LensCV.perspectiveTransform(m.sheet,R),B=LensCV.perspectiveTransform(R,m.sheet);
 return{sheet:m.sheet,warnings:[...new Set(m.warnings.map(w=>w.code))],parts:m.parts.flatMap(p=>cut(cv,LensCV.transformPoints(p.outline,M)).map(q=>({outline:q.same?p.outline:LensCV.transformPoints(q,B),flat:q})))}}
// 紙の上で触れ合っている物も、同じ決まりで分ける(1mmを6画素にして塗りつぶしてから)
function cut(cv,o,Z=6){const as=()=>{const q=o.slice();q.same=true;return[q]};if(solid(o)>.93)return as();
 const x0=Math.min(...o.map(p=>p.x))-1,y0=Math.min(...o.map(p=>p.y))-1,W=Math.ceil((Math.max(...o.map(p=>p.x))-x0+1)*Z),H=Math.ceil((Math.max(...o.map(p=>p.y))-y0+1)*Z),d=new Uint8ClampedArray(W*H);if(W*H>4e6)return as();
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
  const lab=new Int32Array(N),up=[0],peak=[0],mass=[0],find=v=>{while(up[v]!==v)v=up[v]=up[up[v]];return v},apart=new Set,key=(a,b)=>a<b?a*1e6+b:b*1e6+a;
  for(let b=bins.length-1;b>=0;b--)for(const i of bins[b]){let me=0;const seen=[];for(const j of [i-1,i+1,i-W,i+W,i-W-1,i-W+1,i+W-1,i+W+1])if(lab[j]){const r=find(lab[j]);if(!seen.includes(r))seen.push(r)}
   if(!seen.length){up.push(up.length);peak.push(D[i]);mass.push(1);lab[i]=up.length-1;continue}
   seen.sort((a,b)=>peak[b]-peak[a]);me=seen[0];{let q=0,z=-1;for(const j of [i-1,i+1,i-W,i+W,i-W-1,i-W+1,i+W-1,i+W+1])if(lab[j]&&D[j]>z){z=D[j];q=j}lab[i]=find(lab[q]);mass[lab[i]]++}for(const r of seen.slice(1))if(D[i]>=NECK*peak[r]||peak[r]<.2*top||D[i]>.5*peak[r]&&(peak[r]-D[i]<1.5||Math.min(mass[r]/peak[r]**2,mass[me]/peak[me]**2)>12)){if(D[i]<.93*peak[r]&&peak[r]>.4*top)doubt.push(c);up[r]=me;mass[me]+=mass[r]}}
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
 let g=cv.gaussianBlur({width:w,height:h,channels:1,data:d},{sigma:Math.max(.8,Math.min(w,h)/900)});const side=Math.min(w,h),odd=v=>Math.max(3,Math.round(v)|1),floor=2*Math.max(9,spread*4),least=w*h*1.5e-4,otsu=q=>Math.min(250,Math.max(cv.threshold(q).level*.8,floor));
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
 let pattern=false;if(!ruled){const q=onBusy(cv,im,list.map(c=>c.o));const A=list.map(c=>c.a),tidy=A.length>5&&Math.max(...A)<3*Math.min(...A)&&q.left.length===A.length&&!q.soft;// 似た大きさの物がたくさんそろって見つかったなら、そちらを信じる
  if((busy||q.soft)&&!tidy&&q.sound){list=list.filter((_,i)=>q.main.includes(i));return{sheet:null,warnings:[...lump?['TOUCHING']:[],'PATTERN'],parts:[...list.map(c=>c.o),...q.more].map(o=>({outline:o,flat:o}))}}
  if((busy||q.soft)&&!tidy&&q.parts.length)return{sheet:null,warnings:['PATTERN'],parts:q.parts};list=list.filter((_,i)=>q.left.includes(i));pattern=q.rough}
 return{sheet:null,warnings:[...lump?['TOUCHING']:[],...busy?['BUSY']:pattern?['PATTERN']:[]],parts:list.map(c=>({outline:c.o,flat:c.o}))}}
// 柄のある背景用: いろいろな明るさ・色あいの境目で輪郭を取り、ふちが一周くっきりしてなめらかな物だけを選ぶ
function onBusy(cv,im,other){
 const K=Math.min(1,900/Math.max(im.width,im.height)),w=Math.round(im.width*K),h=Math.round(im.height*K),n=w*h,sm=K<1?cv.resize(im,{width:w,height:h,method:'area'}):im;
 const ch=[0,1,2].map(c=>{const d=new Uint8ClampedArray(n);for(let i=0;i<n;i++)d[i]=sm.data[4*i+c];return cv.gaussianBlur({width:w,height:h,channels:1,data:d},{sigma:1.2})}),[R,G,B]=ch.map(c=>c.data);
 const make=f=>{const d=new Uint8ClampedArray(n);for(let i=0;i<n;i++)d[i]=f(i);return cv.medianBlur({width:w,height:h,channels:1,data:d},{size:5})};
 const grad=new Uint8ClampedArray(n);for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){const i=y*w+x;let m=0;for(const C of [R,G,B]){const a=C[i+2]-C[i-2],b=C[i+2*w]-C[i-2*w],v=a*a+b*b;if(v>m)m=v}grad[i]=Math.sqrt(m)*1.5}
 const maps=[make(i=>(R[i]+2*G[i]+B[i])/4),make(i=>128+1.5*(R[i]-G[i])),make(i=>128+1.2*(B[i]-(R[i]+G[i])/2)),make(i=>1.3*(Math.max(R[i],G[i],B[i])-Math.min(R[i],G[i],B[i])))];
 const at=(C,x,y)=>{x=x<0?0:x>w-1.001?w-1.001:x;y=y<0?0:y>h-1.001?h-1.001:y;const i=x|0,j=y|0,p=x-i,q=y-j,o=j*w+i;return(C[o]*(1-p)+C[o+1]*p)*(1-q)+(C[o+w]*(1-p)+C[o+w+1]*p)*q};
 const step=(x,y,nx,ny,d)=>{let s=0;for(const C of [R,G,B]){const v=at(C,x+nx*d,y+ny*d)-at(C,x-nx*d,y-ny*d);s+=v*v}return Math.sqrt(s/3)},crisp=(x,y,nx,ny)=>step(x,y,nx,ny,2.5)-.45*step(x,y,nx,ny,7);
 // 背景のふつうの場所の「くっきり度」
 const bg=[];for(let i=0;i<1500;i++){const a=i*2.399,x=8+(i*7919%(w-16)),y=8+(i*104729%(h-16));bg.push(Math.max(0,crisp(x,y,Math.cos(a),Math.sin(a))))}bg.sort((a,b)=>a-b);const usual=bg[bg.length*.7|0];
 const least=n*3e-4,most=n*.2,cand=[];
 const even=(o,m)=>{const L=[0];for(let i=0;i<o.length;i++){const b=o[(i+1)%o.length];L.push(L[i]+Math.hypot(b.x-o[i].x,b.y-o[i].y))}const T=L[o.length],r=[];for(let k=0,i=0;k<m;k++){const t=T*k/m;while(L[i+1]<t)i++;const f=(t-L[i])/(L[i+1]-L[i]||1),a=o[i],b=o[(i+1)%o.length];r.push({x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f})}return r};
 const area=q=>q.reduce((t,a,i)=>{const b=q[(i+1)%q.length];return t+a.x*b.y-b.x*a.y},0)/2,len=q=>q.reduce((t,a,i)=>{const b=q[(i+1)%q.length];return t+Math.hypot(a.x-b.x,a.y-b.y)},0);
 const judge=(o,kind)=>{if(o.length<12)return;const A0=Math.abs(area(o));if(A0<least||A0>most)return;if(o.some(p=>p.x<2||p.y<2||p.x>w-3||p.y>h-3))return;
  const N=96,q=even(o,N),s=q.map((_,i)=>{let x=0,y=0,t=0;for(let j=-3;j<=3;j++){const g=4-Math.abs(j),p=q[(i+j+N)%N];x+=p.x*g;y+=p.y*g;t+=g}return{x:x/t,y:y/t}}),A=area(s),rough=len(o)/len(s);if(rough>1.22)return;
  const v=[];for(let i=0;i<N;i++){const a=s[(i+N-2)%N],b=s[(i+2)%N],l=Math.hypot(b.x-a.x,b.y-a.y)||1,nx=(b.y-a.y)/l,ny=-(b.x-a.x)/l;let m=0;for(let t=-3;t<=3;t++)m=Math.max(m,crisp(s[i].x+nx*t,s[i].y+ny*t,nx,ny));v.push(m)}
  v.sort((a,b)=>a-b);const low=v[N*.2|0],sol=solid(q);cand.push({o:s,a:Math.abs(A),low,mid:v[N/2],rough,sol,kind,s:low/(usual+2)*Math.min(1,sol/.9)**2/rough**3*(Math.sqrt(Math.abs(A))/40)**.8})};
 const edge=o=>{const v=[],N=96,s=o.map((_,i)=>{let x=0,y=0;for(let j=-1;j<=1;j++){const p=o[(i+j+N)%N];x+=p.x/3;y+=p.y/3}return{x,y}});for(let i=0;i<N;i++){const a=s[(i+N-2)%N],b=s[(i+2)%N],l=Math.hypot(b.x-a.x,b.y-a.y)||1,nx=(b.y-a.y)/l,ny=-(b.x-a.x)/l;let m=0;for(let t=-3;t<=3;t++)m=Math.max(m,crisp(s[i].x+nx*t,s[i].y+ny*t,nx,ny));v.push(m)}return v.sort((a,b)=>a-b)[N/2]/(usual+2)};
 const levels=(m,k,Z)=>{const H=new Uint32Array(256);for(const v of m.data)H[v]++;let c=0,lo=0,hi=255;while((c+=H[lo])<n*.003)lo++;c=0;while((c+=H[hi])<n*.003)hi--;const D=Math.max(4,(hi-lo)/26);for(let l=lo+D/2;l<hi;l+=D)for(const q of cv.findSubpixelContours(m,{level:l}))judge(Z===1?q.points:q.points.map(p=>({x:(p.x+.5)*Z-.5,y:(p.y+.5)*Z-.5})),k)};
 maps.forEach((m,k)=>levels(m,k,1));
 // 織り目やじゅうたんの毛のような細かい柄は、縮めてならすと消える
 for(const [k,m] of maps.entries()){let q=cv.resize(m,{width:Math.round(w/3),height:Math.round(h/3),method:'area'});const mor=(a,b)=>cv.morphology(cv.morphology(q,{operation:a,size:5}),{operation:b,size:5});levels(mor('close','open'),k,3);levels(mor('open','close'),k,3)}
 const gm=cv.gaussianBlur({width:w,height:h,channels:1,data:grad},{sigma:1});for(const l of [12,18,26,36,48,64,84,110])for(const q of cv.findSubpixelContours(gm,{level:l}))judge(q.points,q.hole?5:4);
 cand.sort((a,b)=>b.s-a.s);
 const mid=c=>c.m||(c.m={x:c.o.reduce((t,p)=>t+p.x,0)/c.o.length,y:c.o.reduce((t,p)=>t+p.y,0)/c.o.length}),box=c=>c.b||(c.b=[Math.min(...c.o.map(p=>p.x)),Math.min(...c.o.map(p=>p.y)),Math.max(...c.o.map(p=>p.x)),Math.max(...c.o.map(p=>p.y))]),apart=(a,b)=>a[2]<b[0]||b[2]<a[0]||a[3]<b[1]||b[3]<a[1],share=(a,b)=>apart(box(a),box(b))?0:a.o.reduce((t,p)=>t+inside(p,b.o),0)/a.o.length;
 for(const c of cand){const b=LensCV.minAreaRect(c.o);c.thin=b.length>(usual>1?10:30)*b.breadth}const good=cand.filter(c=>c.s>1.5&&!c.thin);
 // 同じ物の候補から1つ: ほぼ同じくらいくっきりなら、外側を採る
 let kept=[];for(const c of good){const hit=kept.filter(k=>share(c,k)>.3||share(k,c)>.3);if(!hit.length){kept.push(c);continue}
  // 中の模様(さいころの目、硬貨の絵)より外側のふちを採る。ただし、別々の物をまとめて囲んだだけの輪郭は採らない
  const most=Math.max(...hit.map(k=>k.s)),sum=hit.reduce((t,k)=>t+k.a,0);
  if(hit.every(k=>c.a>k.a*1.08&&share(k,c)>.9)&&c.s>(sum<(hit.length>1?.4:.15)*c.a?.12:.55)*most&&(hit.length===1||sum<.4*c.a)&&c.sol>=(hit.length>1?.88:.93*hit[0].sol)){c.inner=hit;kept=[...kept.filter(k=>!hit.includes(k)),c]}}
 const T=Math.max(1.5,.35*Math.max(0,...kept.map(c=>c.s)));kept=kept.flatMap(function go(c){return c.s>T?[c]:(c.inner||[]).flatMap(go)});
 // 柄の細かい切れ端: はっきり見つかった物より、けた違いに小さい物は数えない
 const tiny=l=>{const b=l.map(c=>c.a).sort((a,b)=>b-a),all=b.reduce((t,v)=>t+v,0);let t=0,m=0;for(const v of b){t+=v;m=v;if(t>=all/2)break}return l.filter(c=>c.a>.12*m)};
 kept=tiny(kept);
 // 物の横にできた濃い影: 明るい物にくっついた、まわりよりずっと暗い所は数えない
 const lum=(x,y)=>(at(R,x,y)+2*at(G,x,y)+at(B,x,y))/4,mean=(c,f)=>{const m=mid(c),v=[];for(let i=0;i<c.o.length;i+=3)for(const g of f)v.push(lum(m.x+(c.o[i].x-m.x)*g,m.y+(c.o[i].y-m.y)*g));v.sort((a,b)=>a-b);return v[v.length>>1]};
 const shade=l=>{for(const c of l){c.l=mean(c,[.3,.6,.8]);c.r=mean(c,[1.35,1.5])}
  return l.filter(c=>!(c.l<.5*c.r&&l.some(k=>k!==c&&k.l>1.8*c.l&&k.l>k.r*.9&&c.o.filter(p=>k.o.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<7)).length>.12*c.o.length)))};
 kept=shade(kept);
 const plain=other.map((q,i)=>{const o=even(q.map(p=>({x:p.x*K,y:p.y*K})),96);return{i,o,a:Math.abs(area(o))}}),left=shade(usual>1?tiny(plain):plain).map(c=>c.i);
 const main=shade(tiny(plain)),sound=usual<4&&main.length>0&&!kept.some(k=>main.filter(c=>share(c,k)>.9&&c.a<.5*k.a).length>1)&&main.every(c=>edge(c.o)>2.3),more=kept.filter(k=>!main.some(c=>share(k,c)>.3||share(c,k)>.3)).map(k=>k.o.map(p=>({x:p.x/K,y:p.y/K})));
 // 無地のつもりで見つけた物に、ふちのぼやけた大きな物(光の反射など)が混じっていないか
 const usualA=other.map(q=>q.length?Math.abs(area(q))*K*K:0).sort((a,b)=>a-b)[other.length>>1]||0,soft=other.some(q=>{const o=q.map(p=>({x:p.x*K,y:p.y*K}));if(Math.abs(area(o))<2*usualA||other.length<2)return false;cand.length=0;judge(o,9);return!cand.length||cand[0].s<T});
 const wrap=kept.some(k=>other.filter(q=>q.every((p,i)=>i%5||inside({x:p.x*K,y:p.y*K},k.o))).length>1);
 return{left,main:main.map(c=>c.i),sound,more,rough:usual>1.2,soft:soft||wrap,parts:kept.flatMap(c=>cut(cv,c.o,1)).map(o=>{const q=o.map(p=>({x:p.x/K,y:p.y/K}));return{outline:q,flat:q}})}}
// 紙とみなすのは、写真の1割以上を占め、縦横の比が紙らしい物だけ。細長いブロックなどを紙と取り違えない
function findParts(cv,im){const f=cv.findSheet(im),c=f&&f.corners,big=c&&Math.abs(c.reduce((t,a,i)=>{const b=c[(i+1)%4];return t+a.x*b.y-b.x*a.y},0))/2>im.width*im.height*.1&&Math.max(f.aspect,1/f.aspect)<2;return big&&onPaper(cv,im,f)||onPlain(cv,im)}
// tolerance: 1(きびしい)から5(ゆるい)
const sortParts=(parts,tolerance,flat)=>LensMore.groupOutlines(parts.map(p=>p.flat),{maxDifference:[.008,.012,.02,.035,.06][tolerance-1],sizeTolerance:[.04,.06,.09,.15,.25][tolerance-1]*(flat?1:1.4)});
if(typeof module!=='undefined')module.exports={findParts,sortParts};
