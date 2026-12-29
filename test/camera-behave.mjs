// lenscv/camera の間違い・警告・速さ: node camera-behave.mjs
import * as C from '../dist/camera.js';import * as I from '../dist/index.js';
const cam=await C.loadCamera();let bad=0;const say=(n,ok,x='')=>{if(!ok)bad++;console.log(ok?'○':'×',n,x)};
const L={width:64,height:48,fx:60,fy:60,cx:31.5,cy:23.5,distortion:[-.2,.02,0,0,0]},im={width:64,height:48,data:new Uint8Array(64*48).fill(90)};
const err=(n,code,f)=>{try{f();say(n,false,'エラーにならない')}catch(e){say(n,e instanceof C.LensCVError&&e instanceof I.LensCVError&&e.code===code,e.message)}};
err('レンズの大きさ違い','BAD_OPTION',()=>cam.undistort({width:32,height:24,data:new Uint8Array(32*24)},L));
err('ゆがみの数が足りない','BAD_OPTION',()=>cam.undistort(im,{...L,distortion:[1]}));err('NaN','BAD_OPTION',()=>cam.undistort(im,{...L,fx:NaN}));err('レンズなし','BAD_OPTION',()=>cam.undistort(im));
err('知らない指定','BAD_OPTION',()=>cam.undistort(im,L,{zoom:1}));err('縦横の一方だけ','BAD_OPTION',()=>cam.findBoard(im,{columns:9}));err('画像でない','BAD_IMAGE',()=>cam.findBoard({}));
err('見つからない板を渡す','BAD_POINTS',()=>C.calibrate([null,null],{width:64,height:48}));err('写真1枚','BAD_POINTS',()=>C.calibrate([],{width:64,height:48}));err('点の数違い','BAD_POINTS',()=>C.estimatePose({object:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],image:[{x:0,y:0}],lens:L}));
err('一直線の点','BAD_POINTS',()=>C.estimatePose({object:[0,1,2,3].map(x=>({x,y:x})),image:[0,1,2,3].map(x=>({x:x*9+5,y:x*9+5})),lens:L}));err('別の比率の写真','BAD_OPTION',()=>C.scaleLens(L,{width:64,height:64}));
const flat=(z,t)=>{const c=Math.cos(t),s=Math.sin(t);return{columns:7,rows:5,points:Array.from({length:35},(_,i)=>{const x=i%7-3,y=Math.floor(i/7)-2;return C.distortPoints([{x:500*x*c/(z-x*s)+320,y:500*y/(z-x*s)+240}],{width:640,height:480,fx:500,fy:500,cx:320,cy:240,distortion:[-.1,0,0,0,0]})[0]})}};
{let r;try{r=C.calibrate([flat(8,0),flat(9,0),flat(10,0)],{width:640,height:480});say('正面だけの写真は警告',!r.reliable,r.warnings.map(w=>w.code).join())}catch(e){say('正面だけの写真はエラー',e.code==='BAD_POINTS',e.message)}}
{const v=[flat(8,.5),flat(9,-.6),flat(7,.3),flat(8,-.3),flat(9,.7),flat(8,.2)];v[2].points=v[2].points.map((p,i)=>({x:p.x+4*Math.sin(i*9),y:p.y+4*Math.cos(i*7)}));const r=C.calibrate(v,{width:640,height:480});say('おかしい1枚を名指し',r.warnings.some(w=>w.code==='ODD_VIEW'&&w.view===2),r.warnings.map(w=>w.code+(w.view??'')).join())}
{const r=JSON.parse(JSON.stringify(L)),a=cam.undistort(im,r),b=cam.undistort(im,r,{fit:'all'});say('保存して読み直せる・元を変えない',a.data[24*64+32]===90&&im.data.every(v=>v===90));say('fit all は端も残す',b.lens.fx<L.fx&&b.lens.cx===31.5)}
{const w=1920,h=1080,l={width:w,height:h,fx:1500,fy:1500,cx:960,cy:540,distortion:[-.2,.03,0,0,0]};for(const c of[4,1]){const p={width:w,height:h,data:new Uint8Array(w*h*c)};let t=[];for(let i=0;i<9;i++){const s=performance.now();cam.undistort(p,l);t.push(performance.now()-s)}console.log('1080p ゆがみ直し',c,'チャンネル',t.sort((a,b)=>a-b)[4].toFixed(1),'ミリ秒')}}
{const m=process.memoryUsage?.().rss;for(let i=0;i<300;i++)cam.undistort({width:640,height:480,data:new Uint8Array(640*480*4)},{...L,width:640,height:480,fx:600,fy:600,cx:320,cy:240});say('300回でメモリが増え続けない',!m||process.memoryUsage().rss-m<3e8)}
process.exit(bad?1:0);
