/* V3.0 新功能测试：
   1. 打印记录读取（快照回读）
   2. 插入表格元素（含单元格编辑/行列调整）
   3. 表格数据功能优化（数据绑定填充）
   4. 文字局部调整字号（富文本 runs）
*/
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

/* 每个探针前置：强制同步重绘，避免读到上一帧的 DOM */
const R='WL.canvas.renderNow();';

(async()=>{
  const w=await ws();
  const errors=[];
  await send(w,'Runtime.enable'); await send(w,'Log.enable');
  w.on('message',raw=>{const m=JSON.parse(raw);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' / '+(m.params.exceptionDetails.exception?.description||''));
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error'){
      var t=m.params.entry.text||'';
      if(t.indexOf('beforeunload')<0) errors.push(t);   // 文件打开时的卸载提示不算异常
    }});
  await send(w,'Network.enable'); await send(w,'Network.setCacheDisabled',{cacheDisabled:true});
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3200);

  console.log('=== 0. 模块加载 ===');
  chk('doc 版本为 4', (await ev(w,`WL.doc.VERSION`))===4);
  chk('app 版本为 3.1.0', (await ev(w,`WL.app.version`))==='3.1.0');
  chk('printhistory 模块已加载', !!(await ev(w,`typeof WL.printhistory === 'object'`)));
  chk('store 打印记录 API 就绪', !!(await ev(w,`typeof WL.store.savePrintLog==='function'&&typeof WL.store.listPrintLog==='function'`)));
  chk('editor 富文本 API 就绪', !!(await ev(w,`typeof WL.editor.applyRunStyle==='function'&&typeof WL.editor.runsOf==='function'`)));
  chk('无 JS 异常', errors.length===0, errors.slice(0,2));

  console.log('\n=== 1. 插入表格元素 ===');
  const t1 = await ev(w,`(function(){
    ${R}
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('table');
    ${R}
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    return {
      type: el.type, rows: el.rows, cols: el.cols,
      cellCount: (el.cells||[]).length + 'x' + ((el.cells||[])[0]||[]).length,
      firstHeader: (el.cells||[{}])[0][0],
      rendered: !!g,
      rects: g ? g.querySelectorAll('rect').length : 0,
      texts: g ? g.querySelectorAll('text').length : 0,
      lines: g ? g.querySelectorAll('line').length : 0
    };
  })()`);
  chk('默认 3 行 4 列', t1.rows===3 && t1.cols===4, {rows:t1.rows, cols:t1.cols});
  chk('单元格矩阵 3×4', t1.cellCount==='3x4', t1.cellCount);
  chk('首格为表头文字', t1.firstHeader==='列 1', t1.firstHeader);
  chk('画布已渲染表格', t1.rendered===true, t1.rendered);
  chk('渲染出外框矩形', t1.rects>=1, t1.rects);
  chk('渲染出内网格线', t1.lines===5, t1.lines);
  /* 空单元格不出 <text>，只有表头 4 格有字 */
  chk('表头 4 格渲染出文字', t1.texts===4, t1.texts);

  console.log('\n=== 2. 表格单元格编辑 / 行列调整 ===');
  const t2 = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    el.cells[1][0] = '牛奶';
    el.cells[1][1] = '2 盒';
    WL.editor.mutate(function(){}, 'test');
    ${R}
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    var txt = g ? g.textContent : '';
    WL.panels.resizeTable(el, 4, 5);
    ${R}
    var el2 = WL.editor.getEl(el.id);
    var g2 = document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    return {
      hasMilk: txt.indexOf('牛奶')>=0,
      rows: el2.rows, cols: el2.cols,
      keepMilk: el2.cells[1][0]==='牛奶',
      newCells: el2.cells.length + 'x' + el2.cells[3].length,
      texts: g2 ? g2.querySelectorAll('text').length : 0,
      lines: g2 ? g2.querySelectorAll('line').length : 0
    };
  })()`);
  chk('单元格文字渲染到画布', t2.hasMilk===true, t2.hasMilk);
  chk('扩到 4 行 5 列', t2.rows===4 && t2.cols===5, {rows:t2.rows, cols:t2.cols});
  chk('原内容保留', t2.keepMilk===true, t2.keepMilk);
  chk('矩阵尺寸同步', t2.newCells==='4x5', t2.newCells);
  chk('重绘后网格线 7 条', t2.lines===7, t2.lines);
  /* 表头 5 格 + 已填的「牛奶」「2 盒」= 7 */
  chk('已填单元格才出文字', t2.texts===7, t2.texts);

  console.log('\n=== 3. 表格数据绑定 ===');
  const t3 = await ev(w,`(function(){
    WL.data.setTable({headers:['品名','数量'], rows:[['苹果','3'],['香蕉','5']]}, '测试表');
    var el = WL.editor.selectedEls()[0];
    el.bindData = true; el.bindStartCol = 0;
    WL.panels.fillTableFromRow(el, 0);
    var r = { head0: el.cells[0][0], row0: el.cells[1][0], row1: el.cells[1][1] };
    WL.panels.fillTableFromRow(el, 1);
    r.row2 = el.cells[1][0];
    WL.data.clear();
    return r;
  })()`);
  chk('表头填入列名', t3.head0==='品名', t3.head0);
  chk('第一行数据填入', t3.row0==='苹果' && t3.row1==='3', {a:t3.row0, b:t3.row1});
  chk('切换数据行生效', t3.row2==='香蕉', t3.row2);

  console.log('\n=== 4. 文字局部调整字号 ===');
  const t4 = await ev(w,`(function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:'特价商品 9.9 元'});
    var s = el.text.indexOf('9.9');
    WL.editor.applyRunStyle(el, s, s+3, {fontSize:8});
    ${R}
    var live = WL.editor.selectedEls()[0];
    var runs = WL.editor.runsOf(live);
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+live.id+'"]');
    var tspans = g ? g.querySelectorAll('tspan') : [];
    var fonts = [];
    for (var i=0;i<tspans.length;i++) fonts.push(tspans[i].getAttribute('font-size'));
    return {
      runCount: runs.length,
      joined: runs.map(function(r){return r.text;}).join(''),
      eqText: runs.map(function(r){return r.text;}).join('')===live.text,
      bigRun: runs.filter(function(r){return r.fontSize===8;}).map(function(r){return r.text;}).join(''),
      tspanCount: tspans.length,
      fonts: fonts,
      elText: live.text,
      domText: g ? g.textContent : null
    };
  })()`);
  chk('切分成分段 runs', t4.runCount===3, t4.runCount);
  chk('runs 拼接等于原文', t4.eqText===true, t4.joined);
  chk('只有 9.9 被放大', t4.bigRun==='9.9', t4.bigRun);
  chk('el.text 保持完整原文', t4.elText==='特价商品 9.9 元', t4.elText);
  chk('渲染出多个 tspan', t4.tspanCount===3, t4.tspanCount);
  chk('放大段字号为 8', t4.fonts.indexOf('8.000')>=0, t4.fonts);
  chk('画布文字完整', (t4.domText||'').indexOf('特价商品')>=0 && (t4.domText||'').indexOf('9.9')>=0, t4.domText);

  console.log('\n=== 5. 富文本编辑后 runs 重新对齐 ===');
  const t5 = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    var before = WL.editor.runsOf(el).length;
    WL.editor.reflowRuns(el, el.text + '！');
    el.text = el.text + '！';
    var runs = WL.editor.runsOf(el);
    var joined = runs.map(function(r){return r.text;}).join('');
    var big = runs.filter(function(r){return r.fontSize===8;});
    return { before: before, joined: joined, eq: joined===el.text,
             keepBig: big.length ? big[0].text : null,
             bigCount: big.length };
  })()`);
  chk('追加文字后 runs 仍对齐', t5.eq===true, t5.joined);
  chk('原有放大段保留', t5.keepBig==='9.9', t5.keepBig);
  chk('放大段仍只有一段', t5.bigCount===1, t5.bigCount);

  console.log('\n=== 6. 清除局部样式回退为普通文字 ===');
  const t6 = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    WL.editor.clearAllRuns(el);
    ${R}
    var live = WL.editor.getEl(el.id);
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    return {
      runs: live.runs,
      textCount: g ? g.querySelectorAll('text').length : 0,
      tspan: g ? g.querySelectorAll('tspan').length : 0,
      textContent: g ? g.textContent : ''
    };
  })()`);
  chk('runs 已置空', t6.runs===null, t6.runs);
  chk('回退为单一 text 输出', t6.tspan===0 && t6.textCount>=1, {text:t6.textCount, tspan:t6.tspan});
  chk('文字内容完整保留', t6.textContent.indexOf('9.9')>=0, t6.textContent);

  console.log('\n=== 7. 打印记录写入与读取 ===');
  const t7 = await ev(w,`(async function(){
    await WL.store.clearPrintLog();
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    WL.editor.doc.name = '记录测试模板';
    WL.editor.addElement('text', {text:'批次 {{batch}}'});
    WL.editor.doc.variables = {batch:'A-001'};
    ${R}
    WL.print.recordHistory({mode:'browser', requested:{labels:2}});
    await new Promise(function(r){setTimeout(r,700);});
    var rows = await WL.store.listPrintLog();
    var rec = rows[0];
    return {
      count: rows.length,
      name: rec && rec.name,
      hasDoc: !!(rec && rec.docSnapshot && rec.docSnapshot.elements),
      elCount: rec && rec.docSnapshot ? rec.docSnapshot.elements.length : 0,
      labelCount: rec && rec.labelCount,
      pageCount: rec && rec.pageCount,
      hasThumb: !!(rec && rec.thumbnail && rec.thumbnail.indexOf('data:image')===0),
      mode: rec && rec.mode,
      err: rec ? null : 'no record'
    };
  })()`);
  chk('记录已写入', t7.count===1, t7.err||t7.count);
  chk('记录名取自模板名', t7.name==='记录测试模板', t7.name);
  chk('快照含完整文档', t7.hasDoc===true && t7.elCount>=1, t7.elCount);
  chk('记录张数/页数正确', t7.labelCount===2 && t7.pageCount===2, {l:t7.labelCount, p:t7.pageCount});
  chk('生成缩略图', t7.hasThumb===true, t7.hasThumb);
  chk('记录方式为打印', t7.mode==='browser', t7.mode);

  console.log('\n=== 8. 点记录把内容载回编辑器 ===');
  const t8 = await ev(w,`(async function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    WL.editor.doc.name = '被覆盖的模板';
    ${R}
    var before = WL.editor.doc.elements.length;
    var rows = await WL.store.listPrintLog();
    await WL.printhistory.applyRecord(rows[0], true);
    await new Promise(function(r){setTimeout(r,400);});
    ${R}
    var g = document.querySelector('#canvas-holder');
    return {
      before: before,
      name: WL.editor.doc.name,
      elCount: WL.editor.doc.elements.length,
      outline: g ? g.textContent.indexOf('批次')>=0 : false,
      varRestored: WL.editor.doc.variables && WL.editor.doc.variables.batch
    };
  })()`);
  chk('载入前是空模板', t8.before===0, t8.before);
  chk('模板名已还原', t8.name==='记录测试模板', t8.name);
  chk('元素已还原', t8.elCount>=1, t8.elCount);
  chk('画布显示还原内容', t8.outline===true, t8.outline);
  chk('变量一并还原', t8.varRestored==='A-001', t8.varRestored);

  console.log('\n=== 9. 打印记录界面元素 ===');
  const t9 = await ev(w,`(async function(){
    WL.panels.switchTab('print');
    await new Promise(function(r){setTimeout(r,500);});   // section 是异步加载的
    var pane = document.querySelector('#print-pane');
    var heads = [];
    if (pane) {
      var hs = pane.querySelectorAll('.prop-head span');
      for (var i=0;i<hs.length;i++) heads.push(hs[i].textContent.trim());
    }
    var bs = pane ? pane.querySelectorAll('button') : [];
    var viewAll = false;
    for (var j=0;j<bs.length;j++) if (bs[j].textContent.indexOf('查看全部')>=0) viewAll = true;
    return {
      hasSection: heads.indexOf('打印记录')>=0,
      heads: heads,
      items: pane ? pane.querySelectorAll('.ph-item').length : -1,
      hasViewAll: viewAll
    };
  })()`);
  chk('打印面板有「打印记录」区块', t9.hasSection===true, t9.heads);
  chk('内嵌列出最近记录', t9.items>=1, t9.items);
  chk('有「查看全部」入口', t9.hasViewAll===true);

  console.log('\n=== 10. 表格卡片入口 ===');
  const t10 = await ev(w,`(function(){
    var cards = document.querySelectorAll('.el-card');
    var found = false, enabled = false;
    for (var i=0;i<cards.length;i++){
      if (cards[i].dataset.type === 'table') {
        found = true;
        if (cards[i].textContent.indexOf('表格')>=0) enabled = true;
      }
    }
    return { count: cards.length, found: found, labelled: enabled,
             typeIcon: !!(WL.leftPanel) };
  })()`);
  chk('工具栏有表格卡片', t10.found===true, t10.count);
  chk('卡片标签为「表格」', t10.labelled===true);

  console.log('\n=== 11. 插入表格对话框 ===');
  const t11 = await ev(w,`(function(){
    WL.app.tableDialog(5, 3);
    var dlg = document.querySelector('.modal');
    var body = dlg ? dlg.textContent : '';
    var cells = dlg ? dlg.querySelectorAll('.tbl-pick-cell') : [];
    var btns = dlg ? dlg.querySelectorAll('button') : [];
    var hasInsert = false;
    for (var i=0;i<btns.length;i++) if (btns[i].textContent.indexOf('插入')>=0) hasInsert = true;
    var preview = body.indexOf('5 行 × 3 列') >= 0;
    var headCells = dlg ? dlg.querySelectorAll('.tbl-pick-cell.is-head').length : 0;
    // 关掉对话框
    var cancel = null;
    for (var k=0;k<btns.length;k++) if (btns[k].textContent.trim()==='取消') cancel = btns[k];
    if (cancel) cancel.click();
    return { hasInsert: hasInsert, preview: preview, cellCount: cells.length, headCells: headCells };
  })()`);
  chk('对话框有「插入」按钮', t11.hasInsert===true);
  chk('预览格数 5×3=15', t11.cellCount===15, t11.cellCount);
  chk('首行标记为表头', t11.headCells===3, t11.headCells);
  chk('预览文字正确', t11.preview===true);

  await shot(w,'v3-features');

  await send(w,'Log.disable');
  console.log('\n════════════════════════');
  console.log('  通过 ' + pass + '　失败 ' + fail);
  console.log(fail===0 ? 'ALL V3 FEATURES OK' : 'V3 FEATURES FAILED');
  process.exit(fail===0?0:1);
})().catch(e=>{console.error('ERR',e);process.exit(1)});
