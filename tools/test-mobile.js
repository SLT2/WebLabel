/* 移动端测试：抽屉、工具条、触摸交互、打印对话框 */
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

// 手机尺寸：iPhone 12 逻辑尺寸
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

(async()=>{
  const w=await ws();
  const errors=[];
  await send(w,'Runtime.enable'); await send(w,'Log.enable');
  w.on('message',raw=>{const m=JSON.parse(raw);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')errors.push(m.params.entry.text);});

  await send(w,'Emulation.setDeviceMetricsOverride', PHONE);
  await send(w,'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  // 禁用缓存，确保读到最新文件
  await send(w,'Network.enable');
  await send(w,'Network.setCacheDisabled',{cacheDisabled:true});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3000);

  console.log('=== 移动端加载 ===');
  chk('is-mobile 类已生效', (await ev(w,`document.body.classList.contains('is-mobile')`))===true);
  chk('is-touch 类已生效', (await ev(w,`document.body.classList.contains('is-touch')`))===true);
  chk('无 JS 异常', errors.length===0, errors.slice(0,3));
  await shot(w,'m1-initial');

  console.log('\n=== 布局 ===');
  const layout = await ev(w,`(function(){
    var left=document.querySelector('.panel.left');
    var right=document.querySelector('.panel.right');
    var mb=document.getElementById('mbar');
    var lr=left.getBoundingClientRect();
    var rr=right.getBoundingClientRect();
    var mbr=mb?mb.getBoundingClientRect():null;
    return {
      leftOffscreen: lr.left < 0,
      rightOffscreen: rr.right > window.innerWidth,
      mbarVisible: mb ? getComputedStyle(mb).display : 'none',
      mbarHeight: mbr ? Math.round(mbr.height) : 0,
      stageWidth: document.getElementById('stage').clientWidth,
      topbarHeight: document.querySelector('.topbar').offsetHeight
    };
  })()`);
  chk('左栏默认隐藏', layout.leftOffscreen, layout);
  chk('右栏默认隐藏', layout.rightOffscreen, layout);
  chk('底部工具条显示', layout.mbarVisible==='flex' && layout.mbarHeight>40, layout.mbarHeight);
  chk('画布占满宽度', layout.stageWidth >= PHONE.width - 20, layout.stageWidth);
  chk('顶栏压缩', layout.topbarHeight <= 60, layout.topbarHeight);

  console.log('\n=== 抽屉打开 / 关闭 ===');
  await ev(w,`WL.mobile.openLeft()`);
  await sleep(500);
  const opened = await ev(w,`(function(){
    var left=document.querySelector('.panel.left');
    var r=left.getBoundingClientRect();
    var scrim=document.getElementById('drawer-scrim');
    return { open: left.classList.contains('drawer-open'), visibleLeft: Math.round(r.left),
             scrimOn: scrim.classList.contains('on'),
             width: Math.round(r.width) };
  })()`);
  chk('左抽屉已打开', opened.open && opened.visibleLeft===0, opened);
  chk('遮罩已显示', opened.scrimOn, opened.scrimOn);
  chk('抽屉宽度合理', opened.width <= 340 && opened.width >= 250, opened.width);
  await shot(w,'m2-drawer-left');

  await ev(w,`WL.mobile.closedDrawers()`);
  await sleep(400);
  const closed = await ev(w,`document.querySelector('.panel.left').classList.contains('drawer-open')`);
  chk('抽屉已关闭', closed===false);

  console.log('\n=== 右抽屉（属性/数据） ===');
  await ev(w,`WL.mobile.openRight('data')`);
  await sleep(600);
  const rightOpen = await ev(w,`(function(){
    var right=document.querySelector('.panel.right');
    var r=right.getBoundingClientRect();
    var pane=document.getElementById('data-pane');
    return { open: right.classList.contains('drawer-open'),
             leftEdge: Math.round(r.left), rightEdge: Math.round(r.right),
             dataVisible: pane && !pane.hidden };
  })()`);
  chk('右抽屉打开', rightOpen.open, rightOpen);
  chk('数据面板被激活', rightOpen.dataVisible, rightOpen);
  chk('右抽屉贴右边', rightOpen.rightEdge >= PHONE.width - 2, rightOpen.rightEdge);
  await shot(w,'m3-drawer-right');
  await ev(w,`WL.mobile.closedDrawers()`);
  await sleep(300);

  console.log('\n=== 触摸拖动元素 ===');
  await ev(w,`WL.editor.load(WL.builtins.create('price-tag')); WL.canvas.fit();`);
  await sleep(900);
  const pos = await ev(w,`(function(){
    var g=document.querySelector('#canvas-holder .wl-el[data-id]');
    var r=g.getBoundingClientRect();
    return { x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2), id: g.dataset.id,
             before: WL.editor.getEl(g.dataset.id).x };
  })()`);
  // 触摸拖动
  await send(w,'Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pos.x,y:pos.y}]});
  await sleep(60);
  for(let i=1;i<=8;i++){
    await send(w,'Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:pos.x+i*10,y:pos.y+i*5}]});
    await sleep(30);
  }
  await send(w,'Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await sleep(500);
  const moved = await ev(w,`(function(){var e=WL.editor.getEl('${pos.id}');return {selected:WL.editor.selection.length, x:e.x};})()`);
  chk('触摸拖动生效', moved.selected>0 && moved.x!==pos.before, {before:pos.before, after:moved.x});

  console.log('\n=== 触屏双击编辑 ===');
  const pos2 = await ev(w,`(function(){
    var el=WL.editor.doc.elements.find(e=>e.type==='text');
    var g=document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    var r=g.getBoundingClientRect();
    return { x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), id:el.id };
  })()`);
  await send(w,'Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pos2.x,y:pos2.y}]});
  await send(w,'Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await sleep(100);
  await send(w,'Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pos2.x,y:pos2.y}]});
  await send(w,'Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await sleep(700);
  const inline = await ev(w,`(function(){
    var ta=document.querySelector('.inline-editor');
    return { exists:!!ta, focused: ta?document.activeElement===ta:false,
             fontSize: ta?getComputedStyle(ta).fontSize:null,
             width: ta?Math.round(ta.getBoundingClientRect().width):0 };
  })()`);
  chk('连点两下进入编辑', inline.exists && inline.focused, inline);
  await shot(w,'m4-inline-edit');
  await ev(w,`WL.canvas.endInline()`);
  await sleep(300);

  console.log('\n=== 打印对话框（移动端） ===');
  await ev(w,`WL.print.open()`);
  await sleep(1200);
  const pdlg = await ev(w,`(function(){
    var m=document.querySelector('.modal');
    if(!m) return {open:false};
    var r=m.getBoundingClientRect();
    var btns=m.querySelectorAll('.modal-foot .btn');
    var foot=m.querySelector('.modal-foot');
    var fr=foot?foot.getBoundingClientRect():null;
    return {
      open:true,
      fullWidth: Math.round(r.width) >= window.innerWidth-2,
      height: Math.round(r.height),
      screenH: window.innerHeight,
      buttons: btns.length,
      hasMobileClass: m.classList.contains('mobile-print-dialog'),
      footVisible: fr ? fr.bottom <= window.innerHeight+2 : false
    };
  })()`);
  chk('打印对话框打开', pdlg.open, pdlg);
  chk('对话框全屏', pdlg.fullWidth && pdlg.height >= pdlg.screenH-2, pdlg);
  chk('底部按钮可见', pdlg.footVisible && pdlg.buttons>=3, pdlg);
  await shot(w,'m5-print-dialog');
  await ev(w,`WL.ui.closeTop()`);
  await sleep(300);

  console.log('\n=== 属性面板在抽屉中可用 ===');
  await ev(w,`(function(){ WL.editor.select([WL.editor.doc.elements[0].id]); WL.mobile.openRight('props'); })()`);
  await sleep(700);
  const props = await ev(w,`(function(){
    var pane=document.getElementById('props-pane');
    var inputs=pane.querySelectorAll('input,select');
    var first=inputs[0];
    var r=first?first.getBoundingClientRect():null;
    return { hasInputs: inputs.length>0, inputHeight: r?Math.round(r.height):0,
             paneVisible: !pane.hidden };
  })()`);
  chk('属性面板有控件', props.hasInputs && props.paneVisible, props);
  chk('控件高度适合触摸', props.inputHeight >= 32, props.inputHeight);
  await shot(w,'m6-props-drawer');
  await ev(w,`WL.mobile.closedDrawers()`);

  console.log('\n=== 缩放条不遮挡 ===');
  const zoom = await ev(w,`(function(){
    var zb=document.querySelector('.zoom-bar');
    var mb=document.getElementById('mbar');
    var zr=zb.getBoundingClientRect();
    var mr=mb.getBoundingClientRect();
    var overlap = !(zr.bottom < mr.top || zr.top > mr.bottom);
    return { zoomBottom: Math.round(zr.bottom), mbarTop: Math.round(mr.top), overlap: overlap,
             zoomLeft: Math.round(zr.left) };
  })()`);
  chk('缩放条与底部工具条不重叠', !zoom.overlap, zoom);

  console.log('\n=== 数据面板在移动端可用 ===');
  // 先灌入数据，否则表格是空的（空状态只显示提示文案）
  await ev(w,`(function(){
    WL.data.pasteText('产品\\t价格\\n胡萝卜\\t9.9\\n鸡蛋\\t15.8', '移动测试');
    WL.panels.switchTab('data');
  })()`);
  await sleep(500);
  await ev(w,`WL.mobile.openRight('data')`);
  await sleep(600);
  const mdata = await ev(w,`(function(){
    var pane=document.getElementById('data-pane');
    var table=pane.querySelector('.data-table');
    var tr=table?table.querySelector('tr'):null;
    var th=tr?tr.querySelector('th'):null;
    var r=th?th.getBoundingClientRect():null;
    return { hasTable:!!table, thHeight: r?Math.round(r.height):0,
             scrollable: pane.scrollHeight > pane.clientHeight };
  })()`);
  chk('移动端数据表格可用', mdata.hasTable, mdata);
  await shot(w,'m7-mobile-data');
  await ev(w,`WL.mobile.closedDrawers()`);

  console.log('\n=== 竖屏 / 横屏切换 ===');
  await send(w,'Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:2,mobile:true});
  await sleep(600);
  const landscape = await ev(w,`(function(){
    var mb=document.getElementById('mbar');
    var r=mb.getBoundingClientRect();
    return { mbarHeight: Math.round(r.height), stillMobile: document.body.classList.contains('is-mobile'),
             stageH: document.getElementById('stage').clientHeight };
  })()`);
  chk('横屏仍为移动模式', landscape.stillMobile, landscape);
  chk('横屏工具条更矮', landscape.mbarHeight <= 50, landscape.mbarHeight);
  await shot(w,'m8-landscape');

  console.log('\n=== 回到桌面尺寸 ===');
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await sleep(1500);
  const back = await ev(w,`(function(){
    var L=document.querySelector('.panel.left');
    var R=document.querySelector('.panel.right');
    var l=L.getBoundingClientRect();
    var r=R.getBoundingClientRect();
    var mb=document.getElementById('mbar');
    var lcs=getComputedStyle(L);
    return { isMobile: document.body.classList.contains('is-mobile'),
             leftVisible: l.left >= 0 && l.width > 200,
             rightVisible: r.right <= window.innerWidth+2 && r.width > 200,
             mbarHidden: getComputedStyle(mb).display === 'none',
             // 诊断信息
             leftPos: lcs.position, leftTransform: lcs.transform,
             leftRect: { left: Math.round(l.left), width: Math.round(l.width) },
             rightRect: { right: Math.round(r.right), width: Math.round(r.width) },
             innerWidth: window.innerWidth,
             gridCols: getComputedStyle(document.querySelector('.workspace')).gridTemplateColumns,
             leftW: getComputedStyle(document.documentElement).getPropertyValue('--left-w').trim() };
  })()`);
  chk('桌面端侧栏恢复', back.leftVisible && back.rightVisible, back);
  chk('桌面端隐藏底部工具条', back.mbarHidden, back.mbarHidden);
  chk('is-mobile 已移除', back.isMobile===false);

  console.log('\n=== 运行时异常 ===');
  chk('全程无 JS 异常', errors.length===0, errors.slice(0,5));

  console.log('\n'+(fail?fail+' FAILED':'ALL '+pass+' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
