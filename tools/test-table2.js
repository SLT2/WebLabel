/* 测试：全屏编辑器 + 按形状粘贴（2×2 原样替换） */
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

  console.log('=== 0. 模块加载 ===');
  chk('fulledit 模块已加载', !!(await ev(w,`typeof WL.fulledit === 'object'`)));
  chk('无 JS 异常', errors.length===0, errors.slice(0,2));

  console.log('\n=== 1. raw 解析不丢表头（2×2 原样） ===');
  const raw = await ev(w,`(function(){
    var t = 'A1\\tB1\\nA2\\tB2';
    var normal = WL.data.parse(t);          // 默认：会把 A1 B1 当表头
    var rawMode = WL.data.parse(t, {raw:true});
    return {
      normalRows: normal.rows.length,
      normalHeaders: normal.headers,
      rawRows: rawMode.rows.length,
      rawCols: rawMode.headers.length,
      rawData: rawMode.rows
    };
  })()`);
  chk('默认模式把首行当表头', raw.normalHeaders.join(',')==='A1,B1' && raw.normalRows===1, raw.normalHeaders);
  chk('raw 模式保留 2×2 全部', raw.rawRows===2 && raw.rawCols===2, {rows:raw.rawRows, cols:raw.rawCols});
  chk('raw 模式数据正确', raw.rawData[0].join(',')==='A1,B1' && raw.rawData[1].join(',')==='A2,B2', raw.rawData);

  console.log('\n=== 2. 单元格粘贴按形状替换 ===');
  const paste = await ev(w,`(function(){
    // 显式建 3×3 表（setTable 不做表头判断）
    WL.data.setTable({
      headers: ['A','B','C'],
      rows: [['a1','b1','c1'],['a2','b2','c2'],['a3','b3','c3']]
    }, '形状测试');
    WL.panels.switchTab('data');
    return { rows: WL.data.rowCount(), cols: WL.data.colCount() };
  })()`);
  await sleep(600);
  chk('初始 3×3 表', paste.rows===3 && paste.cols===3, paste);

  // 模拟在 (1,1) 单元格粘贴 2×2
  const pasteResult = await ev(w,`(function(){
    // 拿到 (r=1,c=1) 的单元格
    var pane=document.getElementById('data-pane');
    var td = pane.querySelector('td[data-r="1"][data-c="1"]');
    if(!td) return {err:'no cell'};

    // 构造 paste 事件：2×2 = X1 Y1 / X2 Y2
    var tsv = 'X1\\tY1\\nX2\\tY2';
    var evt = new ClipboardEvent('paste', {
      clipboardData: new DataTransfer()
    });
    Object.defineProperty(evt, 'clipboardData', {
      value: { getData: function(){ return tsv; } }
    });
    td.dispatchEvent(evt);

    return {
      grid: WL.data.state.rows.map(function(r){ return r.slice(); }),
      rows: WL.data.rowCount(),
      cols: WL.data.colCount()
    };
  })()`);
  console.log('   粘贴后表格:', JSON.stringify(pasteResult.grid));
  chk('2×2 粘贴后仍是 3×3', pasteResult.rows===3 && pasteResult.cols===3, {r:pasteResult.rows,c:pasteResult.cols});
  chk('从 (1,1) 开始正确替换 2×2',
    pasteResult.grid[1][1]==='X1' && pasteResult.grid[1][2]==='Y1' &&
    pasteResult.grid[2][1]==='X2' && pasteResult.grid[2][2]==='Y2', pasteResult.grid);
  chk('未覆盖的区域保持原值',
    pasteResult.grid[0][0]==='a1' && pasteResult.grid[0][1]==='b1', pasteResult.grid[0]);
  await shot(w,'fx1-paste-shape');

  console.log('\n=== 3. 粘贴超出边界时自动补行补列 ===');
  const overflow = await ev(w,`(function(){
    WL.data.setTable({ headers: ['X','Y'], rows: [['1','2'],['3','4']] }, '边界测试');
    WL.panels.switchTab('data');
    return {rows:WL.data.rowCount(), cols:WL.data.colCount()};
  })()`);
  await sleep(500);
  const overflowResult = await ev(w,`(function(){
    var pane=document.getElementById('data-pane');
    // 在最后一行最后一列 (1,1) 粘 2×2 → 需要补 1 行 1 列
    var td = pane.querySelector('td[data-r="1"][data-c="1"]');
    var tsv='P\\tQ\\nR\\tS';
    var evt = new ClipboardEvent('paste');
    Object.defineProperty(evt,'clipboardData',{value:{getData:function(){return tsv;}}});
    td.dispatchEvent(evt);
    return { rows: WL.data.rowCount(), cols: WL.data.colCount(),
             grid: WL.data.state.rows.map(r=>r.slice()) };
  })()`);
  chk('自动补到 3 行', overflowResult.rows===3, overflowResult.rows);
  chk('自动补到 3 列', overflowResult.cols===3, overflowResult.cols);
  console.log('   补全后:', JSON.stringify(overflowResult.grid));

  console.log('\n=== 4. 全屏编辑器 ===');
  const openFe = await ev(w,`(function(){
    if(!WL.fulledit) return {err:'no module'};
    WL.fulledit.open();
    return {opened:true};
  })()`);
  await sleep(900);
  const feUI = await ev(w,`(function(){
    var m=document.querySelector('.modal.modal-full');
    if(!m) return {open:false};
    var r=m.getBoundingClientRect();
    return {
      open:true,
      isFull: r.width > 1200 && r.height > 700,
      width: Math.round(r.width), height: Math.round(r.height),
      viewport: { w: window.innerWidth, h: window.innerHeight },
      hasTable: !!m.querySelector('.fe-table'),
      cells: m.querySelectorAll('.fe-cell').length,
      rowHeads: m.querySelectorAll('.fe-row-head').length,
      colHeads: m.querySelectorAll('.fe-col-head').length,
      hasToolbar: !!m.querySelector('.fe-tools'),
      topButtons: m.querySelectorAll('.fe-tools button').length
    };
  })()`);
  chk('全屏对话框已打开', feUI.open, feUI);
  chk('对话框接近全屏', feUI.isFull, {w:feUI.width,h:feUI.height});
  chk('显示完整表格', feUI.hasTable && feUI.cells>0, {cells:feUI.cells});
  chk('有行头列头', feUI.rowHeads>0 && feUI.colHeads>0, {r:feUI.rowHeads,c:feUI.colHeads});
  chk('工具栏有按钮', feUI.hasToolbar && feUI.topButtons>=5, feUI.topButtons);
  await shot(w,'fx2-fulledit');

  console.log('\n=== 5. 全屏编辑器框选 + 按形状粘贴 ===');
  const fePaste = await ev(w,`(function(){
    WL.data.setTable({
      headers: ['A','B','C'],
      rows: [['a1','b1','c1'],['a2','b2','c2'],['a3','b3','c3']]
    }, '全屏粘贴测试');
    WL.ui.closeTop();
    return true;
  })()`);
  await sleep(400);
  await ev(w,`WL.fulledit.open()`);
  await sleep(900);

  const fePaste2 = await ev(w,`(function(){
    var m=document.querySelector('.modal.modal-full');
    var td = m.querySelector('td[data-r="0"][data-c="0"]');
    if(!td) return {err:'no cell'};
    var tsv='1\\t2\\t3\\n4\\t5\\t6';   // 2×3
    var evt = new ClipboardEvent('paste');
    Object.defineProperty(evt,'clipboardData',{value:{getData:function(){return tsv;}}});
    td.dispatchEvent(evt);
    return {
      grid: WL.data.state.rows.map(r=>r.slice()),
      rows: WL.data.rowCount(), cols: WL.data.colCount()
    };
  })()`);
  console.log('   粘贴后:', JSON.stringify(fePaste2.grid));
  chk('2×3 粘贴保留形状',
    fePaste2.grid[0][0]==='1' && fePaste2.grid[0][1]==='2' && fePaste2.grid[0][2]==='3' &&
    fePaste2.grid[1][0]==='4' && fePaste2.grid[1][1]==='5' && fePaste2.grid[1][2]==='6',
    fePaste2.grid);
  chk('未覆盖区域保持', fePaste2.grid[2][0]==='a3', fePaste2.grid[2]);
  await shot(w,'fx3-fulledit-paste');

  console.log('\n=== 6. 全屏编辑器选区操作 ===');
  const selOps = await ev(w,`(function(){
    var m=document.querySelector('.modal.modal-full');
    // 点击行头选中整行
    var rowHead = m.querySelectorAll('.fe-row-head')[1];
    if(!rowHead) return {err:'no rowhead'};
    rowHead.click();
    return new Promise(function(res){
      setTimeout(function(){
        var selCells = m.querySelectorAll('.fe-cell.selected').length;
        res({ selectedCells: selCells, totalCols: WL.data.colCount() });
      }, 300);
    });
  })()`);
  chk('点行头选中整行', selOps.selectedCells===selOps.totalCols, selOps);

  const selClear = await ev(w,`(function(){
    var m=document.querySelector('.modal.modal-full');
    var td0=m.querySelector('td[data-r="0"][data-c="0"]');
    var td1=m.querySelector('td[data-r="1"][data-c="1"]');
    // 模拟拖动框选
    td0.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
    td1.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true,buttons:1}));
    return { sel: WL.data ? document.querySelectorAll('.fe-cell.selected').length : 0 };
  })()`);
  chk('框选多格', selClear.sel>=2, selClear.sel);
  await shot(w,'fx4-selection');

  console.log('\n=== 7. 关闭全屏后侧栏数据同步 ===');
  await ev(w,`WL.ui.closeTop()`);
  await sleep(700);
  const afterClose = await ev(w,`(function(){
    var modal=document.querySelector('.modal.modal-full');
    var pane=document.getElementById('data-pane');
    return {
      modalClosed: !modal,
      paneHasTable: !!pane.querySelector('.data-table'),
      sideRows: pane.querySelectorAll('.data-table tr').length,
      dataRows: WL.data.rowCount()
    };
  })()`);
  chk('全屏已关闭', afterClose.modalClosed, afterClose);
  chk('侧栏表格同步更新', afterClose.paneHasTable && afterClose.sideRows===afterClose.dataRows+1,
    {side:afterClose.sideRows, data:afterClose.dataRows});

  console.log('\n=== 8. 运行时异常 ===');
  chk('全程无 JS 异常', errors.length===0, errors.slice(0,3));

  console.log('\n'+(fail?fail+' FAILED':'ALL '+pass+' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
