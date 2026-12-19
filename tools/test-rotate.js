/* 测试：元素旋转后，控制柄位置正确、拖动方向正确、中心不漂移 */
const http=require('http'),WebSocket=require('ws'),fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const OUT=path.join(ROOT,'_t');
const FILE_URL='file:///'+path.join(ROOT,'index.html').replace(/\\/g,'/');
function j(u){return new Promise((s,r)=>{http.get(u,x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>{try{s(JSON.parse(d))}catch(e){s(d)}})}).on('error',r)})}
async function ws(){const l=await j('http://127.0.0.1:9333/json/list');const p=l.find(t=>t.type==='page');return new Promise((s,r)=>{const w=new WebSocket(p.webSocketDebuggerUrl,{maxPayload:8e7});w.on('open',()=>s(w));w.on('error',r)})}
let id=0;
function send(w,m,p){return new Promise((s,r)=>{const i=++id;const h=raw=>{const o=JSON.parse(raw);if(o.id===i){w.off('message',h);o.error?r(new Error(JSON.stringify(o.error))):s(o.result)}};w.on('message',h);w.send(JSON.stringify({id:i,method:m,params:p||{}}))})}
async function ev(w,e){const r=await send(w,'Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)return {__err:(r.exceptionDetails.exception?r.exceptionDetails.exception.description:r.exceptionDetails.text)};return r.result.value}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function shot(w,n){const s=await send(w,'Page.captureScreenshot',{format:'png'});if(!fs.existsSync(OUT))fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,n+'.png'),Buffer.from(s.data,'base64'));}
let fail=0,pass=0;
function chk(n,ok,d){console.log((ok?'PASS  ':'FAIL  ')+n+(d!=null?'  -> '+JSON.stringify(d):''));ok?pass++:fail++;}

(async()=>{
  const w=await ws();
  const errors=[];
  await send(w,'Runtime.enable'); await send(w,'Log.enable');
  w.on('message',raw=>{const m=JSON.parse(raw);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' / '+(m.params.exceptionDetails.exception?.description||''));
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')errors.push(m.params.entry.text);});
  await send(w,'Network.enable'); await send(w,'Network.setCacheDisabled',{cacheDisabled:true});
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3200);

  console.log('=== 准备：放一条水平分割线（h=0）===');
  const setup = await ev(w,`(function(){
    WL.editor.load(WL.builtins.blank('100 × 80'));
    var el = WL.doc.elementDefaults('line');
    el.x = 20; el.y = 40; el.w = 60; el.h = 0;
    el.strokeWidth = 0.6; el.stroke = '#111';
    WL.editor.doc.elements = [el];
    WL.editor.select([el.id]);
    WL.canvas.renderNow();
    return { id: el.id, x: el.x, y: el.y, w: el.w };
  })()`);
  await sleep(700);
  chk('分割线已创建', setup.id, setup);

  console.log('\n=== 1. 未旋转时控制柄位置（用 60×20 矩形验证）===');
  const noRot = await ev(w,`(function(){
    var el = WL.editor.doc.elements[0];
    el.type = 'rect'; el.h = 20; el.fill = 'transparent'; el.strokeWidth = 0.4;
    WL.canvas.renderNow();
    var handles = [];
    document.querySelectorAll('.sel-handle').forEach(function(h){
      var r = h.getBoundingClientRect();
      handles.push({ dir: h.dataset.handle,
                     cx: Math.round(r.left + r.width/2),
                     cy: Math.round(r.top + r.height/2) });
    });
    var paper = document.getElementById('paper').getBoundingClientRect();
    return { handles: handles, paperLeft: Math.round(paper.left), paperTop: Math.round(paper.top) };
  })()`);
  // e 手柄应该在右边、y 与元素中心一致
  const eH = noRot.handles.find(h=>h.dir==='e');
  const nH = noRot.handles.find(h=>h.dir==='n');
  chk('有 8 个控制柄', noRot.handles.filter(h=>['nw','n','ne','e','se','s','sw','w'].indexOf(h.dir)>=0).length===8, noRot.handles.length);
  chk('e 手柄在右侧', eH && eH.cx > noRot.paperLeft + 200, {cx:eH&&eH.cx});
  chk('n 手柄在中心上方', nH && nH.cy < eH.cy, {n:nH&&nH.cy, e:eH&&eH.cy});

  console.log('\n=== 2. 旋转 90° 后控制柄应跟着转 ===');
  const rot90 = await ev(w,`(function(){
    var el = WL.editor.doc.elements[0];
    el.h = 20;  // 确保是非退化的矩形
    el.rotation = 90;
    WL.canvas.renderNow();
    return new Promise(function(res){
      setTimeout(function(){
        var hs = {};
        document.querySelectorAll('.sel-handle').forEach(function(h){
          if(!h.dataset.handle) return;
          var r = h.getBoundingClientRect();
          hs[h.dataset.handle] = {
            cx: Math.round(r.left + r.width/2),
            cy: Math.round(r.top + r.height/2),
            transform: getComputedStyle(h).transform
          };
        });
        var box = document.querySelector('.sel-box');
        var br = box.getBoundingClientRect();
        res({ handles: hs, rotation: el.rotation,
              box: { l: Math.round(br.left), t: Math.round(br.top),
                     w: Math.round(br.width), h: Math.round(br.height) } });
      }, 250);
    });
  })()`);
  console.log('   旋转 90° 后手柄坐标:');
  ['n','s','e','w'].forEach(function(d){
    if(rot90.handles[d]) console.log('     ' + d + ': (' + rot90.handles[d].cx + ',' + rot90.handles[d].cy + ')');
  });
  // 旋转 90° 后：n 手柄应该跑到「左边」，s 跑到「右边」，e 跑到「下边」，w 跑到「上边」
  const hN = rot90.handles.n, hS = rot90.handles.s, hE = rot90.handles.e, hW = rot90.handles.w;
  /* CSS transform rotate(90deg) 是**顺时针**：
       n（原上边中点）→ 现在在右边
       s（原下边中点）→ 现在在左边
       e（原右边中点）→ 现在在下边
       w（原左边中点）→ 现在在上边 */
  chk('旋转后 n 手柄在右边', hN && hN.cx > hS.cx, {n:hN&&hN.cx, s:hS&&hS.cx});
  chk('旋转后 s 手柄在左边', hS && hS.cx < hN.cx, {s:hS&&hS.cx, n:hN&&hN.cx});
  chk('旋转后 e 手柄在下边', hE && hE.cy > hW.cy, {e:hE&&hE.cy, w:hW&&hW.cy});
  chk('旋转后 w 手柄在上边', hW && hW.cy < hE.cy, {w:hW&&hW.cy, e:hE&&hE.cy});
  chk('手柄图标也跟着转（有旋转矩阵）',
      rot90.handles.n && /matrix\([^)]*,\s*1/s.test(rot90.handles.n.transform) ||
      (rot90.handles.n && rot90.handles.n.transform !== 'none' && rot90.handles.n.transform.indexOf('matrix(0, 1') >= 0),
      rot90.handles.n && rot90.handles.n.transform);
  await shot(w,'rot1-90deg');

  console.log('\n=== 3. 旋转 90° 后拖动 e 手柄应改「宽度」而非高度 ===');
  const before = await ev(w,`(function(){
    var el=WL.editor.doc.elements[0];
    return {w:el.w, h:el.h, x:el.x, y:el.y};
  })()`);
  const ePos = await ev(w,`(function(){
    var h = document.querySelector('.sel-handle[data-handle="e"]');
    var r = h.getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};
  })()`);
  // 旋转 90° 顺时针后，e 手柄在元素下方；沿元素自身 x 轴向下拖 → 宽度增加
  await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',x:ePos.x,y:ePos.y,button:'left',clickCount:1});
  for(let i=1;i<=10;i++){
    await send(w,'Input.dispatchMouseEvent',{type:'mouseMoved',x:ePos.x,y:ePos.y+i*8,button:'left'});
  }
  await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',x:ePos.x,y:ePos.y+80,button:'left',clickCount:1});
  await sleep(400);
  const after = await ev(w,`(function(){
    var el=WL.editor.doc.elements[0];
    return {w:el.w, h:el.h, x:el.x, y:el.y, rotation:el.rotation};
  })()`);
  console.log('   拖动前:', JSON.stringify(before), ' 拖动后:', JSON.stringify(after));
  chk('宽度增加了（沿元素自身方向）', after.w > before.w + 5, {before:before.w, after:after.w});
  chk('高度基本不变', Math.abs(after.h - before.h) < 2, {before:before.h, after:after.h});
  chk('旋转角保持 90°', after.rotation===90, after.rotation);
  await shot(w,'rot2-resized');

  console.log('\n=== 4. 中心不漂移 ===');
  const centerBefore = { x: before.x + before.w/2, y: before.y + before.h/2 };
  const centerAfter = { x: after.x + after.w/2, y: after.y + after.h/2 };
  // 拖 e 边时，w 边应固定，元素中心沿元素自身 x 轴移动（旋转 90° 后即屏幕上垂直移动）
  chk('中心沿元素自身方向移动（非横向乱跳）',
    Math.abs(centerAfter.x - centerBefore.x) < 3, {before:centerBefore.x, after:centerAfter.x});

  console.log('\n=== 5. 旋转 45° 时手柄仍贴合边框 ===');
  const rot45 = await ev(w,`(function(){
    var el = WL.editor.doc.elements[0];
    el.rotation = 45;
    el.w = 60; el.h = 20;
    WL.canvas.renderNow();
    return new Promise(function(res){
      setTimeout(function(){
        var box = document.querySelector('.sel-box');
        var br = box.getBoundingClientRect();
        var bcx = br.left + br.width/2, bcy = br.top + br.height/2;
        var out = [];
        ['nw','n','ne','e','se','s','sw','w'].forEach(function(d){
          var h = document.querySelector('.sel-handle[data-handle="'+d+'"]');
          if(!h) return;
          var r = h.getBoundingClientRect();
          var cx = r.left + r.width/2, cy = r.top + r.height/2;
          // 手柄到选区中心的距离
          var dist = Math.round(Math.sqrt(Math.pow(cx-bcx,2)+Math.pow(cy-bcy,2)));
          out.push({ dir:d, dist:dist });
        });
        res({ boxCenter:{x:Math.round(bcx),y:Math.round(bcy)},
              handles: out,
              boxW: Math.round(br.width), boxH: Math.round(br.height) });
      }, 250);
    });
  })()`);
  console.log('   45° 手柄到中心距离:', rot45.handles.map(h=>h.dir+':'+h.dist).join(' '));
  // 角点距离应该相等（矩形旋转后，4 个角到中心等距）
  const corners = ['nw','ne','se','sw'].map(d=>{
    var h = rot45.handles.find(x=>x.dir===d); return h ? h.dist : null;
  }).filter(Boolean);
  const maxDiff = corners.length ? Math.max.apply(null, corners) - Math.min.apply(null, corners) : 999;
  chk('4 个角点到中心等距', maxDiff <= 2, {corners:corners, maxDiff:maxDiff});
  /* 60×20 矩形：n/s 中点是短边中点（距中心 30），e/w 是长边中点（距中心 10）
     所以「对边中点应成对相等」而不是四个都相等 */
  const nDist = rot45.handles.find(x=>x.dir==='n');
  const sDist = rot45.handles.find(x=>x.dir==='s');
  const eDist = rot45.handles.find(x=>x.dir==='e');
  const wDist = rot45.handles.find(x=>x.dir==='w');
  chk('对边中点 n/s 等距',
      nDist && sDist && Math.abs(nDist.dist - sDist.dist) <= 2,
      {n:nDist&&nDist.dist, s:sDist&&sDist.dist});
  chk('对边中点 e/w 等距',
      eDist && wDist && Math.abs(eDist.dist - wDist.dist) <= 2,
      {e:eDist&&eDist.dist, w:wDist&&wDist.dist});
  chk('长边中点比短边中点远（60×20 比例正确）',
      eDist && nDist && eDist.dist > nDist.dist * 2.5,
      {long:eDist&&eDist.dist, short:nDist&&nDist.dist});
  await shot(w,'rot3-45deg');

  console.log('\n=== 6. 分割线旋转 90° 后拖手柄改长度（用户实际场景）===');
  const lineCase = await ev(w,`(function(){
    WL.editor.load(WL.builtins.blank('100 × 80'));
    var el = WL.doc.elementDefaults('line');
    el.x = 20; el.y = 40; el.w = 60; el.h = 0;
    el.strokeWidth = 1; el.stroke = '#111';
    el.rotation = 90;
    WL.editor.doc.elements = [el];
    WL.editor.select([el.id]);
    WL.canvas.renderNow();
    return new Promise(function(res){
      setTimeout(function(){
        var h = document.querySelector('.sel-handle[data-handle="e"]');
        var r = h ? h.getBoundingClientRect() : null;
        res({
          id: el.id, w: el.w, h: el.h, rotation: el.rotation,
          eHandle: r ? { x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2) } : null,
          eCursor: h ? getComputedStyle(h).cursor : null,
          // 分割线旋转 90 后，视觉上是竖直的，长度应等于 el.w
          handles: document.querySelectorAll('.sel-handle').length
        });
      }, 250);
    });
  })()`);
  console.log('   分割线旋转 90°:', JSON.stringify(lineCase));
  chk('分割线 h 保持 0（没被撑成 1mm）', lineCase.h === 0, lineCase.h);
  chk('e 手柄存在且光标为 ns-resize（竖直方向）',
      lineCase.eHandle && lineCase.eCursor === 'ns-resize', lineCase.eCursor);

  // 拖动 e 手柄（此时在下方），向下拖 = 加长
  if (lineCase.eHandle) {
    await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',
      x:lineCase.eHandle.x, y:lineCase.eHandle.y, button:'left', clickCount:1});
    for(let i=1;i<=10;i++){
      await send(w,'Input.dispatchMouseEvent',{type:'mouseMoved',
        x:lineCase.eHandle.x, y:lineCase.eHandle.y+i*7, button:'left'});
    }
    await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',
      x:lineCase.eHandle.x, y:lineCase.eHandle.y+70, button:'left', clickCount:1});
    await sleep(400);
    const lineAfter = await ev(w,`(function(){
      var el=WL.editor.doc.elements[0];
      return { w:el.w, h:el.h, rot:el.rotation, x:el.x, y:el.y };
    })()`);
    console.log('   拖动后:', JSON.stringify(lineAfter));
    chk('分割线长度增加', lineAfter.w > lineCase.w + 5,
        {before:lineCase.w, after:lineAfter.w});
    chk('分割线仍是 0 高度', lineAfter.h === 0, lineAfter.h);
    await shot(w,'rot4-line-90');
  }

  console.log('\n=== 7. 无 JS 异常 ===');
  chk('全程无异常', errors.length===0, errors.slice(0,3));

  console.log('\n'+(fail?fail+' FAILED':'ALL '+pass+' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
