// 写真の中の部品を見つけて、同じ形・同じ大きさの物どうしに分ける。cv: LensCV.load() の結果
const inside=(p,o)=>{let on=false;for(let i=0,j=o.length-1;i<o.length;j=i++)if((o[i].y>p.y)!==(o[j].y>p.y)&&p.x<(o[j].x-o[i].x)*(p.y-o[i].y)/(o[j].y-o[i].y)+o[i].x)on=!on;return on};
function onPaper(cv,im,f){ // 紙の上の実際の形(mm)に直してから比べる。斜めに撮っても同じ形になる
 const long=297,s=f.aspect>1?{width:long,height:long/f.aspect}:{width:long*f.aspect,height:long},m=cv.measureOnSheet(im,{sheet:s,minArea:6});if(!m.sheet)return null;
 const M=LensCV.perspectiveTransform(m.sheet,[{x:0,y:0},{x:s.width,y:0},{x:s.width,y:s.height},{x:0,y:s.height}]);
 return{sheet:m.sheet,warnings:[...new Set(m.warnings.map(w=>w.code))],parts:m.parts.map(p=>({outline:p.outline,flat:LensCV.transformPoints(p.outline,M)}))}}
function onPlain(cv,im){ // 紙がないとき: 無地の背景の色をなめらかな面として求め、それと違う所を部品とみなす
 const {width:w,height:h}=im,k=Math.max(1,Math.max(w,h)/160),W=Math.max(8,Math.round(w/k)),H=Math.max(8,Math.round(h/k)),s=cv.resize(im,{width:W,height:H,method:'area'}).data,n=W*H,row=(x,y)=>[1,x,y,x*x,x*y,y*y],med=a=>[...a].sort((p,q)=>p-q)[a.length>>1];
 const mid=[0,1,2].map(c=>med(s.filter((_,i)=>i%4===c)));let C=mid.map(v=>[v,0,0,0,0,0]),e=new Float32Array(n),spread=0;
 for(let r=0;r<9;r++){for(let i=0;i<n;i++){const q=row((i%W)/W-.5,(i/W|0)/H-.5);e[i]=Math.max(...C.map((c,j)=>Math.abs(s[4*i+j]-c.reduce((a,v,z)=>a+v*q[z],0))))}
  const near=med(e),lim=Math.max(3,r<3?near*1.3:near*3);spread=near;C=C.map((_,j)=>{const A=Array.from({length:6},()=>new Float64Array(7));for(let i=0;i<n;i++)if(e[i]<=lim){const q=row((i%W)/W-.5,(i/W|0)/H-.5);for(let a=0;a<6;a++){for(let b=0;b<6;b++)A[a][b]+=q[a]*q[b];A[a][6]+=q[a]*s[4*i+j]}}
   for(let a=0;a<6;a++){A[a][a]+=1e-6*n;for(let b=0;b<6;b++)if(b!==a){const f=A[b][a]/A[a][a];for(let c=a;c<7;c++)A[b][c]-=f*A[a][c]}}return[...A].map((v,a)=>v[6]/v[a])})}
 const d=new Uint8ClampedArray(w*h),B=C.map(()=>0);for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){const u=x/w-.5,v=y/h-.5;let m=0;for(let j=0;j<3;j++){const c=C[j],b=c[0]+c[1]*u+c[2]*v+c[3]*u*u+c[4]*u*v+c[5]*v*v,t=Math.abs(im.data[4*i+j]-b);if(t>m)m=t}d[i]=2*m}
 let g=cv.gaussianBlur({width:w,height:h,channels:1,data:d},{sigma:Math.max(.8,Math.min(w,h)/900)});const level=Math.max(cv.threshold(g).level*.8,2*Math.max(9,spread*4)),odd=Math.max(3,Math.round(Math.min(w,h)/180)|1);
 g=cv.morphology(g,{operation:'close',size:odd});const least=w*h*1.5e-4;
 let list=cv.findSubpixelContours(g,{level}).filter(c=>!c.hole).map(c=>({o:c.points,a:LensCV.measureContour(c.points).area})).filter(c=>c.a>least&&c.a<w*h*.25&&c.o.every(p=>p.x>2&&p.y>2&&p.x<w-3&&p.y<h-3)).sort((a,b)=>b.a-a.a);
 list=list.filter((c,i)=>!list.slice(0,i).some(b=>inside(c.o[0],b.o)));return{sheet:null,warnings:[],parts:list.map(c=>({outline:c.o,flat:c.o}))}}
function findParts(cv,im){const f=cv.findSheet(im);return f&&onPaper(cv,im,f)||onPlain(cv,im)}
// tolerance: 1(きびしい)から5(ゆるい)
const sortParts=(parts,tolerance,flat)=>LensMore.groupOutlines(parts.map(p=>p.flat),{maxDifference:[.008,.012,.02,.035,.06][tolerance-1],sizeTolerance:[.04,.06,.09,.15,.25][tolerance-1]*(flat?1:1.4)});
if(typeof module!=='undefined')module.exports={findParts,sortParts};
