/* 数据源功能测试：Excel 粘贴解析 + 数据绑定 + 按行打印 */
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
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?m.params.exceptionDetails.exception.description:''));
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')errors.push(m.params.entry.text);});
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Network.enable');
  await send(w,'Network.setCacheDisabled',{cacheDisabled:true});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3000);

  console.log('=== 桌面端加载 ===');
  chk('无 JS 异常', errors.length===0, errors.slice(0,3));
  chk('数据模块已加载', !!(await ev(w,`typeof WL.data === 'object'`)));
  chk('数据面板已加载', !!(await ev(w,`typeof WL.datapanel === 'object'`)));
  chk('移动模块已加载', !!(await ev(w,`typeof WL.mobile === 'object'`)));

  console.log('\n=== 1. TSV 解析（Excel 粘贴格式） ===');
  const tsv = await ev(w,`(function(){
    var text = '产品名称\\t单价\\t数量\\n有机胡萝卜\\t9.90\\t12\\n鲜鸡蛋\\t15.80\\t8';
    var r = WL.data.parse(text);
    return { headers: r.headers, rows: r.rows };
  })()`);
  chk('表头识别', JSON.stringify(tsv.headers)===JSON.stringify(['产品名称','单价','数量']), tsv.headers);
  chk('数据行识别', tsv.rows.length===2 && tsv.rows[0][0]==='有机胡萝卜', tsv.rows);

  console.log('\n=== 2. CSV 解析 ===');
  const csv = await ev(w,`(function(){
    var text = 'name,price,qty\\n"苹果, 特级",12.5,3\\n香蕉,3.2,10';
    var r = WL.data.parse(text);
    return { headers: r.headers, rows: r.rows };
  })()`);
  chk('CSV 表头', JSON.stringify(csv.headers)===JSON.stringify(['name','price','qty']), csv.headers);
  chk('CSV 引号内逗号', csv.rows[0][0]==='苹果, 特级', csv.rows[0]);

  console.log('\n=== 3. 无表头数据 ===');
  const noHdr = await ev(w,`(function(){
    var r = WL.data.parse('1\\t2\\t3\\n4\\t5\\t6');
    return { headers: r.headers, rows: r.rows };
  })()`);
  chk('无表头自动列名', noHdr.headers.length===3 && noHdr.headers[0]==='列1', noHdr.headers);
  chk('数据完整保留', noHdr.rows.length===2, noHdr.rows);

  console.log('\n=== 4. 单列数据 ===');
  const oneCol = await ev(w,`(function(){
    var r = WL.data.parse('序号\\n001\\n002\\n003');
    return { headers: r.headers, rows: r.rows };
  })()`);
  chk('单列解析', oneCol.rows.length===3 && oneCol.rows[0][0]==='001', {h:oneCol.headers, r:oneCol.rows});

  console.log('\n=== 5. 重名列自动去重 ===');
  const dup = await ev(w,`(function(){
    var r = WL.data.parse('名称\\t名称\\t名称\\na\\tb\\tc');
    return r.headers;
  })()`);
  chk('重名列去重', new Set(dup).size===3, dup);

  console.log('\n=== 6. 载入数据并绑定元素 ===');
  const bind = await ev(w,`(function(){
    WL.data.pasteText('产品\\t价格\\t条码\\n胡萝卜\\t9.90\\t6901234567892\\n鸡蛋\\t15.8\\t6901234567893\\n牛奶\\t12.5\\t6901234567894', '测试表');
    var doc = WL.builtins.blank('100 × 80');
    var t = WL.doc.elementDefaults('text');
    t.text='{{data.产品}}'; t.x=5; t.y=5; t.w=60; t.h=12; t.fontSize=8;
    var p = WL.doc.elementDefaults('text');
    p.text='¥ {{data.价格}}'; p.x=5; p.y=20; p.w=40; p.h=10; p.fontSize=6;
    var bc = WL.doc.elementDefaults('barcode');
    bc.text='{{data.条码}}'; bc.x=5; bc.y=40; bc.w=60; bc.h=20;
    doc.elements=[t,p,bc];
    WL.editor.load(doc);
    WL.canvas.renderNow();
    var texts=[];
    document.querySelectorAll('#canvas-holder .wl-el text').forEach(function(x){texts.push(x.textContent);});
    return { texts: texts.join('|'), hasData: WL.data.hasData(), rows: WL.data.rowCount() };
  })()`);
  chk('画布渲染出第 1 行数据', bind.texts.indexOf('胡萝卜')>=0 && bind.texts.indexOf('9.9')>=0, bind.texts);
  await shot(w,'data-canvas');

  console.log('\n=== 7. 切换预览行 ===');
  const preview = await ev(w,`(function(){
    WL.editor.dataPreviewRow = 2;
    WL.canvas.renderNow();
    var texts=[];
    document.querySelectorAll('#canvas-holder .wl-el text').forEach(function(x){texts.push(x.textContent);});
    WL.editor.dataPreviewRow = 0;
    return texts.join('|');
  })()`);
  chk('预览行 3 显示牛奶', preview.indexOf('牛奶')>=0, preview);

  console.log('\n=== 8. 选行打印 ===');
  const printRows = await ev(w,`(function(){
    WL.data.state.selectedRows = [0,2];   // 只打印第1、3行
    var root=document.getElementById('print-root')||(function(){
      var d=document.createElement('div'); d.id='print-root'; document.body.appendChild(d); return d;})();
    root.innerHTML='';
    root.appendChild(WL.print.buildPrintPages({startSeq:1}));
    var pages=root.querySelectorAll('.print-page');
    var out=[];
    pages.forEach(function(p){
      var ts=[]; p.querySelectorAll('text').forEach(function(t){ts.push(t.textContent);});
      out.push(ts.join('|'));
    });
    root.innerHTML='';
    return { count: pages.length, texts: out };
  })()`);
  chk('生成 2 页（选了 2 行）', printRows.count===2, printRows.count);
  chk('第1页是胡萝卜', (printRows.texts[0]||'').indexOf('胡萝卜')>=0, (printRows.texts[0]||'').slice(0,60));
  chk('第2页是牛奶', (printRows.texts[1]||'').indexOf('牛奶')>=0, (printRows.texts[1]||'').slice(0,60));

  console.log('\n=== 9. 全部行打印 ===');
  const printAll = await ev(w,`(function(){
    WL.data.state.selectedRows = [];
    var root=document.getElementById('print-root');
    root.innerHTML='';
    root.appendChild(WL.print.buildPrintPages({startSeq:1}));
    var n=root.querySelectorAll('.print-page').length;
    root.innerHTML='';
    return n;
  })()`);
  chk('全部 3 行 → 3 页', printAll===3, printAll);

  console.log('\n=== 10. PDF 导出含数据 ===');
  const pdf = await ev(w,`(async function(){
    WL.data.state.selectedRows = [0,1];
    var blob = await WL.print.buildPdfBlob({dpi:100});
    var head = await blob.slice(0,5).text();
    return { size: blob.size, head: head };
  })()`);
  chk('按数据导 PDF', pdf.size>10000 && pdf.head==='%PDF-', {size:pdf.size});

  console.log('\n=== 11. 公式 + 数据混合 ===');
  const mix = await ev(w,`(function(){
    WL.editor.doc.variables = { '加价':'=1.1' };
    var el = WL.editor.doc.elements[0];
    el.text = '{{data.产品}} ¥{{data.价格}}';
    WL.canvas.renderNow();
    var t = document.querySelector('#canvas-holder .wl-el text');
    return t ? t.textContent : null;
  })()`);
  chk('数据变量渲染', (mix||'').indexOf('胡萝卜')>=0, mix);

  console.log('\n=== 12. 数据面板 UI ===');
  await ev(w,`WL.panels.switchTab('data')`);
  await sleep(700);
  const panel = await ev(w,`(function(){
    var pane=document.getElementById('data-pane');
    return { visible: pane && !pane.hidden,
             hasTable: !!pane.querySelector('.data-table'),
             rows: pane.querySelectorAll('.data-table tr').length,
             colChips: pane.querySelectorAll('.chip').length };
  })()`);
  chk('数据面板显示表格', panel.hasTable && panel.rows===4, panel);
  chk('列名可点击插入', panel.colChips>=3, panel.colChips);
  await shot(w,'data-panel');

  console.log('\n=== 13. 删除列 / 追加行 ===');
  const edit = await ev(w,`(function(){
    var before = WL.data.colCount();
    WL.datapanel.deleteColumn(1);
    var after = WL.data.colCount();
    return { before: before, after: after };
  })()`);
  console.log('   （deleteColumn 用确认框，值可能未变）', JSON.stringify(edit));

  console.log('\n=== 14. 运行时无异常 ===');
  chk('全程无 JS 异常', errors.length===0, errors.slice(0,5));

  console.log('\n'+(fail?fail+' FAILED':'ALL '+pass+' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
