/* 视觉截图：把四个 V3 新功能各截一张图，人工确认排版 */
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
async function shot(w,n){const s=await send(w,'Page.captureScreenshot',{format:'png',captureBeyondViewport:false});if(!fs.existsSync(OUT))fs.mkdirSync(OUT,{recursive:true});const f=path.join(OUT,n+'.png');fs.writeFileSync(f,Buffer.from(s.data,'base64'));console.log('  saved '+n+'.png');}

(async()=>{
  const w=await ws();
  await send(w,'Runtime.enable');
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3400);

  /* --- 场景：一张有表格 + 局部样式 + 数据 + 打印记录的综合标签 --- */
  await ev(w,`(function(){
    WL.data.setTable({headers:['品名','规格','价格'], rows:[
      ['有机牛奶','250ml × 12','58.00'],
      ['全麦面包','400g','12.50'],
      ['鲜鸡蛋','30 枚','29.90']
    ]}, '截图数据');

    var d = WL.doc.newDoc();
    d.name = 'V3 功能演示标签';
    d.paper = { w: 80, h: 60, cols: 1, rows: 1 };
    d.elements = [];

    // 标题
    d.elements.push(Object.assign(WL.doc.elementDefaults('text'), {
      id: 'demo_title', x: 5, y: 4, w: 70, h: 9,
      text: '新品上架 特价 58 元', fontSize: 5, weight: 'bold',
      align: 'center', font: 'hei'
    }));
    // 局部样式：把 "58" 放大
    var t = d.elements[0];
    var s = t.text.indexOf('58');
    var chars = [];
    for (var i=0;i<t.text.length;i++) chars.push(t.text[i]);
    t.runs = [
      { text: t.text.slice(0, s) },
      { text: '58', fontSize: 9, color: '#c0392b' },
      { text: t.text.slice(s + 2) }
    ];

    // 表格
    var tbl = WL.doc.elementDefaults('table');
    tbl.id = 'demo_table'; tbl.x = 5; tbl.y = 16; tbl.w = 70; tbl.h = 28;
    tbl.rows = 4; tbl.cols = 3;
    tbl.cells = [
      ['品名','规格','价格'],
      ['有机牛奶','250ml × 12','58.00'],
      ['全麦面包','400g','12.50'],
      ['鲜鸡蛋','30 枚','29.90']
    ];
    tbl.fontSize = 3.2; tbl.borderWidth = 0.3;
    tbl.headerBgColor = '#eef2f8';
    tbl.oddBgColor = '#fafbfd';
    d.elements.push(tbl);

    // 底部
    d.elements.push(Object.assign(WL.doc.elementDefaults('text'), {
      id: 'demo_foot', x: 5, y: 47, w: 70, h: 6,
      text: '批次 {{batch}}　保质期至 2026-12-31', fontSize: 2.8,
      align: 'center', font: 'hei'
    }));
    d.variables = { batch: 'B-20261217' };

    WL.editor.load(d, {silent:true});
    WL.editor.dataPreviewRow = 0;
    WL.canvas.renderNow();
    WL.panels.switchTab('props');
    return true;
  })()`);
  await sleep(400);

  /* 图 1：画布 + 表格属性面板 */
  await ev(w,`(function(){
    var tbl = WL.editor.getEl('demo_table');
    if (tbl) WL.editor.select([tbl.id]);
    WL.panels.renderProps();
    WL.canvas.renderNow();
    return true;
  })()`);
  await sleep(500);
  await shot(w,'v3-1-table');

  /* 图 2：文字局部样式面板 */
  await ev(w,`(function(){
    var t = WL.editor.getEl('demo_title');
    if (t) WL.editor.select([t.id]);
    WL.panels.renderProps();
    WL.canvas.renderNow();
    return true;
  })()`);
  await sleep(500);
  await shot(w,'v3-2-runs');

  /* 图 3：数据面板（选行） */
  await ev(w,`(function(){
    WL.data.selectRange(0, 1);
    WL.panels.switchTab('data');
    return true;
  })()`);
  await sleep(600);
  await shot(w,'v3-3-data');

  /* 图 4：打印记录（先造两条记录） */
  await ev(w,`(async function(){
    await WL.store.clearPrintLog();
    WL.data.clearSelectedRows();
    WL.print.recordHistory({mode:'browser', requested:{}});
    await new Promise(function(r){setTimeout(r,420);});
    WL.editor.doc.name = '价格标签 · 3 行';
    WL.print.recordHistory({mode:'pdf', requested:{}});
    await new Promise(function(r){setTimeout(r,520);});
    WL.editor.doc.name = 'V3 功能演示标签';
    WL.panels.switchTab('print');
    await new Promise(function(r){setTimeout(r,600);});
    return true;
  })()`);
  await sleep(700);
  await shot(w,'v3-4-printlog');

  /* 图 5：插入表格对话框 */
  await ev(w,`(function(){
    WL.app.tableDialog(4, 5);
    return true;
  })()`);
  await sleep(400);
  await shot(w,'v3-5-dialog');

  process.exit(0);
})().catch(e=>{console.error('ERR',e);process.exit(1)});
