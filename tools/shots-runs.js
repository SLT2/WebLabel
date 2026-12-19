/* 单独截「局部样式」面板（在属性栏下方，需要先滚动到它） */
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
async function shot(w,n){const s=await send(w,'Page.captureScreenshot',{format:'png'});if(!fs.existsSync(OUT))fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,n+'.png'),Buffer.from(s.data,'base64'));console.log('  saved '+n+'.png');}

(async()=>{
  const w=await ws();
  await send(w,'Runtime.enable');
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3400);

  const r = await ev(w,`(function(){
    var d = WL.doc.newDoc();
    d.name = '局部样式演示';
    d.elements = [];
    var t = WL.doc.elementDefaults('text');
    t.id = 'rt1'; t.x = 6; t.y = 8; t.w = 68; t.h = 14;
    t.text = '新品上架 特价 58 元 限今天';
    t.fontSize = 4; t.font = 'hei'; t.align = 'center';
    t.runs = [
      { text: '新品上架 特价 ' },
      { text: '58', fontSize: 11, color: '#c0392b', weight: 'bold' },
      { text: ' 元 ' },
      { text: '限今天', fontSize: 3.2, color: '#2d7ff9', italic: true, underline: true }
    ];
    d.elements.push(t);
    var t2 = WL.doc.elementDefaults('text');
    t2.id = 'rt2'; t2.x = 6; t2.y = 24; t2.w = 68; t2.h = 10;
    t2.text = '原价 128 元　现价 58 元';
    t2.fontSize = 3.4; t2.font = 'hei'; t2.align = 'center';
    t2.runs = [
      { text: '原价 ' },
      { text: '128', fontSize: 6, color: '#999999' },
      { text: ' 元　现价 ' },
      { text: '58', fontSize: 6, color: '#c0392b', weight: 'bold' },
      { text: ' 元' }
    ];
    d.elements.push(t2);
    WL.editor.load(d, {silent:true});
    WL.editor.select(['rt1']);
    WL.panels.switchTab('props');
    WL.canvas.renderNow();
    // 滚动属性栏到「局部样式」
    var pane = document.querySelector('#props-pane');
    var head = null;
    var hs = pane.querySelectorAll('.prop-head span');
    for (var i=0;i<hs.length;i++) if (hs[i].textContent.trim()==='局部样式') head = hs[i];
    if (head) head.scrollIntoView({block:'start'});
    return { found: !!head, scrollTop: pane.scrollTop };
  })()`);
  console.log('  scroll to 局部样式:', JSON.stringify(r));

  /* 选中「58」两个字符，然后像真人一样去拉字号——边改边看 */
  await ev(w,`(function(){
    var el = WL.editor.getEl('rt1');
    WL.canvas.startInlineById('rt1');
    var s = el.text.indexOf('58');
    WL.canvas.selectInlineRange(s, s + 2);
    /* 手移到面板上：内联框收起，带样式的渲染露出来，选区留在面板里 */
    WL.canvas.endInline();
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.value = '13';
    size.dispatchEvent(new Event('input', {bubbles:true}));
    WL.panels.renderProps();
    var pane = document.querySelector('#props-pane');
    var hs = pane.querySelectorAll('.prop-head span');
    for (var i=0;i<hs.length;i++) if (hs[i].textContent.trim()==='局部样式') hs[i].scrollIntoView({block:'start'});
    return true;
  })()`);
  await sleep(500);
  await shot(w,'v3-6-runs-panel');

  await ev(w,`(function(){
    WL.editor.select(['rt2']);
    WL.panels.renderProps();
    var pane = document.querySelector('#props-pane');
    var hs = pane.querySelectorAll('.prop-head span');
    for (var i=0;i<hs.length;i++) if (hs[i].textContent.trim()==='局部样式') hs[i].scrollIntoView({block:'start'});
    WL.canvas.renderNow();
    return true;
  })()`);
  await sleep(500);
  await shot(w,'v3-7-runs-panel2');

  process.exit(0);
})().catch(e=>{console.error('ERR',e);process.exit(1)});
