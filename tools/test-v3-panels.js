/* 属性面板冒烟测试：确认表格 / 局部字号两个新面板能正常渲染并驱动画布 */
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
function has(arr,pred){ return Array.isArray(arr) && arr.some(pred); }
function hasText(arr,str){ return has(arr,function(v){ return String(v).indexOf(str)>=0; }); }

(async()=>{
  const w=await ws();
  const errors=[];
  await send(w,'Runtime.enable'); await send(w,'Log.enable');
  w.on('message',raw=>{const m=JSON.parse(raw);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' / '+(m.params.exceptionDetails.exception?.description||''));
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error'){
      var t=m.params.entry.text||''; if(t.indexOf('beforeunload')<0) errors.push(t);}});
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3200);

  console.log('=== 1. 选中表格 → 属性面板渲染 ===');
  const p1 = await ev(w,`(function(){
    try{
      WL.editor.load(WL.doc.newDoc(), {silent:true});
      var el = WL.editor.addElement('table', {rows:3, cols:4});
      WL.panels.refreshAll();
      var pane = document.querySelector('#props-pane');
      var heads = [];
      var hs = pane ? pane.querySelectorAll('.prop-head span') : [];
      for (var i=0;i<hs.length;i++) heads.push(hs[i].textContent.trim());
      var txt = pane ? pane.textContent : '';
      return {
        heads: heads,
        hasGrid: !!(pane && pane.querySelector('.tbl-editor')),
        cells: pane ? pane.querySelectorAll('.tbl-editor-cell').length : -1,
        headerCells: pane ? pane.querySelectorAll('.tbl-editor-cell.is-header').length : -1,
        hasRowInput: txt.indexOf('行数')>=0,
        hasColInput: txt.indexOf('列数')>=0,
        hasBind: txt.indexOf('数据绑定')>=0,
        elId: el.id
      };
    }catch(e){ return {err: e.message, stack: (e.stack||'').split('\\n').slice(0,4)}; }
  })()`);
  if (p1.err) { console.log('  ERR', p1.err, p1.stack); }
  chk('无异常', !p1.err, p1.err);
  chk('面板含「表格内容」', hasText(p1.heads,'表格内容'), p1.heads);
  chk('面板含「表格样式」', hasText(p1.heads,'表格样式'));
  chk('面板含「数据绑定」', p1.hasBind===true);
  chk('单元格编辑器 12 格', p1.cells===12, p1.cells);
  chk('首行标为表头', p1.headerCells===4, p1.headerCells);
  chk('有行数/列数输入', p1.hasRowInput===true && p1.hasColInput===true);

  console.log('\n=== 2. 面板编辑单元格写回元素 ===');
  const p2 = await ev(w,`(function(){
    var pane = document.querySelector('#props-pane');
    var el = WL.editor.selectedEls()[0];
    var cells = pane.querySelectorAll('.tbl-editor-cell');
    var target = cells[4];                 // 第 2 行第 1 列
    target.textContent = '面包';
    target.dispatchEvent(new Event('input', {bubbles:true}));
    WL.canvas.renderNow();
    var live = WL.editor.getEl(el.id);
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    return { cell: live.cells[1][0], dom: g ? g.textContent : '' };
  })()`);
  chk('单元格内容写回元素', p2.cell==='面包', p2.cell);
  chk('画布同步显示', (p2.dom||'').indexOf('面包')>=0, p2.dom);

  console.log('\n=== 3. 面板改行列数后重建编辑器 ===');
  const p3 = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    WL.panels.resizeTable(el, 2, 2);
    var pane2 = document.querySelector('#props-pane');
    var live = WL.editor.getEl(el.id);
    return {
      cells: pane2.querySelectorAll('.tbl-editor-cell').length,
      headerCells: pane2.querySelectorAll('.tbl-editor-cell.is-header').length,
      rows: live.rows, cols: live.cols,
      keep: live.cells[1][0]
    };
  })()`);
  chk('编辑器重建为 4 格', p3.cells===4, p3.cells);
  chk('表头 2 格', p3.headerCells===2, p3.headerCells);
  chk('行列数已更新', p3.rows===2 && p3.cols===2, {r:p3.rows, c:p3.cols});
  chk('缩小后原位内容保留', p3.keep==='面包', p3.keep);

  console.log('\n=== 4. 选中文字 → 属性面板（V3.1 直接改选区）===');
  const p4 = await ev(w,`(function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:'原价 99 现价 59'});
    WL.panels.refreshAll();
    var pane = document.querySelector('#props-pane');
    var heads = [];
    var hs = pane.querySelectorAll('.prop-head span');
    for (var i=0;i<hs.length;i++) heads.push(hs[i].textContent.trim());
    var box = pane.querySelector('[data-anchor="text-runs"]');
    var tokens = box ? box.querySelectorAll('.run-token') : [];
    var btns = box ? box.querySelectorAll('button') : [];
    var labels = [];
    for (var k=0;k<btns.length;k++) labels.push(btns[k].textContent.trim());
    var txt = pane.textContent;
    return {
      heads: heads,
      hasPreview: !!pane.querySelector('.run-preview'),
      tokenCount: tokens.length,
      inSelCount: box ? box.querySelectorAll('.run-token.in-sel').length : -1,
      hint: box && box.querySelector('.hint') ? box.querySelector('.hint').textContent : null,
      buttons: labels,
      /* 排版区里就有字号 / 颜色 / 加粗，不用先「应用」 */
      hasSize: !!pane.querySelector('[data-anchor="font-size"]'),
      hasColor: !!pane.querySelector('[data-anchor="text-color"]'),
      hasBold: !!pane.querySelector('[data-anchor="bold"]'),
      noApplyBtn: txt.indexOf('应用到选中')<0,
      hasTip: txt.indexOf('只作用在选中的文字')>=0 || txt.indexOf('只作用在这几个字')>=0,
      selText: WL.editor.runsToChars(WL.editor.runsOf(el)).length
    };
  })()`);
  chk('面板含「排版」', hasText(p4.heads,'排版'), p4.heads);
  chk('面板含「局部样式」', hasText(p4.heads,'局部样式'), p4.heads);
  chk('有可点击的文字预览条', p4.hasPreview===true);
  chk('预览条切出文字块', p4.tokenCount>=1, p4.tokenCount);
  chk('默认不预选整段', p4.inSelCount===0, p4.inSelCount);
  chk('提示先选文字', (p4.hint||'').indexOf('还没选中')>=0, p4.hint);
  chk('排版区自带字号输入框', p4.hasSize===true);
  chk('排版区自带文字颜色', p4.hasColor===true);
  chk('排版区自带加粗按钮', p4.hasBold===true);
  chk('不再需要「应用到选中文字」', p4.noApplyBtn===true);
  chk('有「先选字再改」的说明', p4.hasTip===true);

  console.log('\n=== 4b. 未选文字时改字号 = 改整段 ===');
  const p4b = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.value = '6';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    WL.canvas.renderNow();
    var live = WL.editor.getEl(el.id);
    return { fontSize: live.fontSize, runs: live.runs, text: live.text };
  })()`);
  chk('无选区时字号改的是整段', p4b.fontSize===6, p4b.fontSize);
  chk('无选区时不产生 runs', p4b.runs===null || p4b.runs===undefined, p4b.runs);

  console.log('\n=== 4c. 点预览条选中文字块 ===');
  const p4c = await ev(w,`(function(){
    var box = document.querySelector('[data-anchor="text-runs"]');
    var tokens = box.querySelectorAll('.run-token');
    tokens[0].click();
    var inSel = box.querySelectorAll('.run-token.in-sel').length;
    var nums = box.querySelectorAll('input[type="number"]');
    var hint = box.querySelector('.hint').textContent;
    var label = document.querySelector('.size-label');
    return { inSel: inSel, from: nums[0].value, to: nums[1].value, hint: hint,
             label: label ? label.textContent : null };
  })()`);
  chk('点选后高亮该块', p4c.inSel===1, p4c.inSel);
  chk('选中后提示已选字数', (p4c.hint||'').indexOf('已选中')>=0, p4c.hint);
  chk('选中后字号标签标「局部」', (p4c.label||'').indexOf('局部')>=0, p4c.label);

  console.log('\n=== 5. 有选区时改字号 → 只作用选中的字 ===');
  const p5 = await ev(w,`(function(){
    var box = document.querySelector('[data-anchor="text-runs"]');
    var el = WL.editor.selectedEls()[0];
    var len = el.text.length;
    var nums = box.querySelectorAll('input[type="number"]');
    /* 起止都是 1-based：选最后两个字（「59」）就是从 len-1 到 len */
    nums[0].value = String(len - 1);
    nums[0].dispatchEvent(new Event('input',{bubbles:true}));
    nums[1].value = String(len);
    nums[1].dispatchEvent(new Event('input',{bubbles:true}));
    /* 关键：直接拉排版区的字号框，不再点任何「应用」按钮 */
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.value = '9';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    WL.canvas.renderNow();
    var live = WL.editor.getEl(el.id);
    var runs = WL.editor.runsOf(live);
    var big = runs.filter(function(r){return r.fontSize===9;});
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+el.id+'"]');
    return {
      runCount: runs.length,
      bigText: big.length ? big[0].text : null,
      bigOnly: big.length===1,
      askSize: el.fontSize,
      eq: runs.map(function(r){return r.text;}).join('')===live.text,
      tspan: g ? g.querySelectorAll('tspan').length : 0,
      liveText: live.text
    };
  })()`);
  if (p5.err) console.log('  ERR', p5.err);
  chk('只放大「59」', p5.bigText==='59', p5.bigText);
  chk('只有一块被改', p5.bigOnly===true, p5.bigText);
  chk('元素基础字号未被改动', p5.askSize===6, p5.askSize);
  chk('runs 仍对齐', p5.eq===true, p5.liveText);
  chk('画布拆成 tspan', p5.tspan>=2, p5.tspan);

  console.log('\n=== 5b. 有选区时改颜色 → 只作用选中的字 ===');
  const p5b = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    var hex = document.querySelector('[data-anchor="text-color"] input.color-hex');
    hex.value = '#c0392b';
    hex.dispatchEvent(new Event('change',{bubbles:true}));
    WL.canvas.renderNow();
    var live = WL.editor.getEl(el.id);
    var runs = WL.editor.runsOf(live);
    var red = runs.filter(function(r){return r.color==='#c0392b';});
    return {
      redText: red.length===1 ? red[0].text : null,
      baseColor: live.color,
      tspanFill: (function(){
        var g = document.querySelector('#canvas-holder .wl-el[data-id="'+live.id+'"]');
        if (!g) return null;
        var ts = g.querySelectorAll('tspan');
        for (var i=0;i<ts.length;i++) {
          if (ts[i].getAttribute('fill')==='#c0392b') return ts[i].textContent;
        }
        return null;
      })()
    };
  })()`);
  chk('只把「59」改成红色', p5b.redText==='59', p5b.redText);
  chk('元素基础颜色未被改动', p5b.baseColor!=='#c0392b', p5b.baseColor);
  chk('画布上该 tspan 是红色', p5b.tspanFill==='59', p5b.tspanFill);

  console.log('\n=== 5c. 有选区时点加粗 → 只加粗选中的字 ===');
  const p5c = await ev(w,`(function(){
    var el = WL.editor.selectedEls()[0];
    document.querySelector('[data-anchor="bold"]').click();
    WL.canvas.renderNow();
    var live = WL.editor.getEl(el.id);
    var runs = WL.editor.runsOf(live);
    var bold = runs.filter(function(r){return r.weight==='bold';});
    return {
      boldText: bold.length===1 ? bold[0].text : null,
      baseWeight: live.weight,
      active: document.querySelector('[data-anchor="bold"]').classList.contains('active'),
      eq: runs.map(function(r){return r.text;}).join('')===live.text
    };
  })()`);
  chk('只加粗「59」', p5c.boldText==='59', p5c.boldText);
  chk('元素基础字重未被改动', p5c.baseWeight!=='bold', p5c.baseWeight);
  chk('按钮回显为选中态', p5c.active===true);
  chk('runs 仍对齐（加粗后）', p5c.eq===true);

  console.log('\n=== 6. 全选 + 一键放大 ===');
  const p6 = await ev(w,`(function(){
    var box = document.querySelector('[data-anchor="text-runs"]');
    var el = WL.editor.selectedEls()[0];
    var base = WL.editor.runsOf(el).map(function(r){return r.fontSize||0;});
    var btns = box.querySelectorAll('button');
    var all = null, bigger = null;
    for (var i=0;i<btns.length;i++){
      if (btns[i].textContent.indexOf('全选')>=0) all = btns[i];
      if (btns[i].textContent.indexOf('放大')>=0) bigger = btns[i];
    }
    if (all) all.click();
    if (bigger) bigger.click();
    var live = WL.editor.getEl(el.id);
    var runs = WL.editor.runsOf(live);
    var after = runs.map(function(r){return r.fontSize||0;});
    return {
      hasAll: !!all, hasBigger: !!bigger,
      base: base, after: after,
      eq: runs.map(function(r){return r.text;}).join('')===live.text,
      labels: Array.prototype.map.call(btns, function(b){return b.textContent.trim();})
    };
  })()`);
  chk('有全选按钮', p6.hasAll===true);
  chk('有一键放大按钮', p6.hasBigger===true, p6.labels);
  chk('全选放大生效且仍对齐', p6.eq===true && p6.after.length>=1, {before:p6.base, after:p6.after});

  console.log('\n=== 6b. 全部还原 → 回到统一格式 ===');
  const p6b = await ev(w,`(function(){
    var box = document.querySelector('[data-anchor="text-runs"]');
    var el = WL.editor.selectedEls()[0];
    var btns = box.querySelectorAll('button');
    var resetAll = null;
    for (var i=0;i<btns.length;i++) if (btns[i].textContent.indexOf('全部还原')>=0) resetAll = btns[i];
    if (!resetAll) return {err:'找不到「全部还原」'};
    resetAll.click();
    WL.canvas.renderNow();
    var live = WL.editor.getEl(el.id);
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+live.id+'"]');
    return {
      runs: live.runs,
      hasRuns: WL.editor.hasRuns(live),
      tspan: g ? g.querySelectorAll('tspan').length : -1,
      text: g ? g.textContent : null
    };
  })()`);
  if (p6b.err) console.log('  ERR', p6b.err);
  chk('全部还原后 runs 清空', p6b.runs===null || p6b.runs===undefined, p6b.runs);
  chk('全部还原后不再是富文本', p6b.hasRuns===false);
  chk('全部还原后画布不再拆 tspan', p6b.tspan===0, p6b.tspan);

  console.log('\n=== 7. 多块文字：点哪块选中哪块（闭包回归）===');
  const p7 = await ev(w,`(function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:'新品上架 特价 58 元 限今天'});
    el.runs = [
      { text:'新品上架 特价 ' },
      { text:'58', fontSize:11, color:'#c0392b', weight:'bold' },
      { text:' 元 ' },
      { text:'限今天', fontSize:3.2, color:'#2d7ff9' }
    ];
    WL.panels.refreshAll();
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var n = box.querySelectorAll('.run-token').length;
    var got = [];
    for (var i=0;i<n;i++){
      var toks = box.querySelectorAll('.run-token');
      toks[i].click();
      var nums = box.querySelectorAll('input[type="number"]');
      var cur = box.querySelectorAll('.run-token');
      var sel = [];
      for (var k=0;k<cur.length;k++) if (cur[k].classList.contains('in-sel')) sel.push(k);
      got.push({ i:i, from:nums[0].value, to:nums[1].value, sel:sel.join(',') });
    }
    var after = WL.editor.doc.elements[0];
    var big = null;
    (after.runs||[]).forEach(function(r){ if (r.text==='58') big = r.fontSize; });
    return {
      anchors: document.querySelectorAll('#props-pane [data-anchor="text-runs"]').length,
      got: got, big: big,
      eq: (after.runs||[]).map(function(r){return r.text;}).join('') === after.text
    };
  })()`);
  chk('4 块文字', p7.got.length===4, p7.got && p7.got.length);
  chk('锚点不重复', p7.anchors===1, p7.anchors);
  chk('每块只高亮自己', p7.got.every(function(g,k){ return g.sel===String(k); }),
    p7.got.map(function(g){return g.sel;}));
  chk('区间随块推进',
    p7.got[0].from==='1' && p7.got[1].from==='9' && p7.got[1].to==='10' &&
    p7.got[3].from==='14' && p7.got[3].to==='16',
    p7.got.map(function(g){return g.from+'-'+g.to;}).join(' '));
  chk('只点选不改字号', p7.big===11, p7.big);
  chk('runs 仍对齐', p7.eq===true);

  console.log('\n=== 8. 已存 runs 的选区样式回显 ===');
  const p8 = await ev(w,`(function(){
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var toks = box.querySelectorAll('.run-token');
    /* 点「58」那一块（第 2 块） */
    toks[1].click();
    var label = document.querySelector('.size-label');
    var size = document.querySelector('[data-anchor="font-size"] input');
    var hex = document.querySelector('[data-anchor="text-color"] input.color-hex');
    return {
      label: label ? label.textContent : null,
      local: label ? label.classList.contains('is-local') : false,
      size: size ? size.value : null,
      color: hex ? hex.value : null,
      bold: document.querySelector('[data-anchor="bold"]').classList.contains('active')
    };
  })()`);
  chk('回显选中块的字号 11', String(p8.size)==='11', p8.size);
  chk('回显选中块的颜色', String(p8.color).toLowerCase()==='#c0392b', p8.color);
  chk('回显选中块的加粗态', p8.bold===true);
  chk('字号标签带「局部」标记', p8.local===true, p8.label);

  await shot(w,'v3-panels');
  await send(w,'Log.disable');
  console.log('\n════════════════════════');
  console.log('  通过 ' + pass + '　失败 ' + fail);
  console.log(fail===0 ? 'ALL PANELS OK' : 'PANELS FAILED');
  process.exit(fail===0?0:1);
})().catch(e=>{console.error('ERR',e);process.exit(1)});
