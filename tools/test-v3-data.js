/* V3.0 数据功能优化：行选择 API / 更易点选的勾选 / 打印行数联动 */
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
function hasText(arr,str){ return Array.isArray(arr) && arr.some(function(v){ return String(v).indexOf(str)>=0; }); }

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

  console.log('=== 0. 选行 API 就绪 ===');
  const api = await ev(w,`(function(){
    var names=['selectAllRows','clearSelectedRows','selectRange','invertSelection','toggleRow','isRowSelected','effectiveRows'];
    var missing=[];
    for (var i=0;i<names.length;i++) if (typeof WL.data[names[i]]!=='function') missing.push(names[i]);
    return { missing: missing };
  })()`);
  chk('选行 API 全部存在', api.missing.length===0, api.missing);

  console.log('\n=== 1. 载入 8 行数据 ===');
  const seed = await ev(w,`(function(){
    var rows=[]; for (var i=1;i<=8;i++) rows.push(['商品'+i, String(i*10), String(i)]);
    WL.data.setTable({headers:['品名','价格','数量'], rows:rows}, '选行测试表');
    WL.panels.switchTab('data');
    return { n: WL.data.rowCount(), headers: WL.data.state.headers.length,
             eff: WL.data.effectiveRows().length, sel: WL.data.state.selectedRows.length };
  })()`);
  chk('8 行 3 列', seed.n===8 && seed.headers===3, {n:seed.n, h:seed.headers});
  chk('未选行时默认全打印', seed.eff===8 && seed.sel===0, {eff:seed.eff, sel:seed.sel});

  console.log('\n=== 2. selectAllRows / clearSelectedRows ===');
  const sel2 = await ev(w,`(function(){
    var all = WL.data.selectAllRows();
    var afterAll = { count: all, sel: WL.data.state.selectedRows.slice(), eff: WL.data.effectiveRows().length };
    var none = WL.data.clearSelectedRows();
    var afterNone = { count: none, sel: WL.data.state.selectedRows.slice(), eff: WL.data.effectiveRows().length };
    return { afterAll: afterAll, afterNone: afterNone };
  })()`);
  chk('全选返回 8', sel2.afterAll.count===8, sel2.afterAll.count);
  chk('全选后打印 8 行', sel2.afterAll.eff===8, sel2.afterAll.eff);
  chk('取消选择清空数组', sel2.afterNone.sel.length===0, sel2.afterNone.sel);
  chk('取消后退回全打印', sel2.afterNone.eff===8, sel2.afterNone.eff);

  console.log('\n=== 3. selectRange 区间选择 ===');
  const sel3 = await ev(w,`(function(){
    var a = WL.data.selectRange(2, 4);
    var r1 = WL.data.state.selectedRows.slice();
    var rev = WL.data.selectRange(6, 3);      // 反序输入应自动纠正
    var r2 = WL.data.state.selectedRows.slice();
    var oob = WL.data.selectRange(-5, 99);    // 越界应被夹紧
    var r3 = WL.data.state.selectedRows.slice();
    WL.data.clearSelectedRows();
    return { a: a, r1: r1, rev: rev, r2: r2, oob: oob, r3: r3 };
  })()`);
  chk('2–4 选中 3 行', sel3.a===3 && JSON.stringify(sel3.r1)==='[2,3,4]', sel3.r1);
  chk('反序输入自动纠正', sel3.rev===4 && JSON.stringify(sel3.r2)==='[3,4,5,6]', sel3.r2);
  chk('越界输入被夹紧', sel3.oob===8 && sel3.r3.length===8, sel3.oob);

  console.log('\n=== 4. invertSelection 反选 ===');
  const sel4 = await ev(w,`(function(){
    WL.data.selectRange(0,2);
    var before = WL.data.state.selectedRows.slice();
    var n = WL.data.invertSelection();
    var after = WL.data.state.selectedRows.slice();
    return { before: before, n: n, after: after };
  })()`);
  chk('反选行数正确', sel4.n===5, sel4.n);
  chk('反选结果正确', JSON.stringify(sel4.after)==='[3,4,5,6,7]', sel4.after);

  console.log('\n=== 5. toggleRow / isRowSelected ===');
  const sel5 = await ev(w,`(function(){
    WL.data.clearSelectedRows();
    var on1 = WL.data.toggleRow(3);
    var flag1 = WL.data.isRowSelected(3);
    var on2 = WL.data.toggleRow(3);
    var flag2 = WL.data.isRowSelected(3);
    WL.data.toggleRow(5); WL.data.toggleRow(1);   // 乱序添加应自动排序
    var sorted = WL.data.state.selectedRows.slice();
    WL.data.clearSelectedRows();
    return { on1: on1, flag1: flag1, on2: on2, flag2: flag2, sorted: sorted };
  })()`);
  chk('切换开', sel5.on1===true && sel5.flag1===true, sel5.on1);
  chk('切换关', sel5.on2===false && sel5.flag2===false, sel5.on2);
  chk('选中行保持升序', JSON.stringify(sel5.sorted)==='[1,5]', sel5.sorted);

  console.log('\n=== 6. 数据面板选中提示条 ===');
  const ui6 = await ev(w,`(function(){
    WL.data.clearSelectedRows();
    var pane = document.querySelector('#data-pane');
    var bar1 = pane.querySelector('.row-sel-bar');
    var txt1 = bar1 ? bar1.textContent : '';
    WL.data.selectRange(0, 2);
    var bar2 = pane.querySelector('.row-sel-bar');
    var txt2 = bar2 ? bar2.textContent : '';
    var muted = bar2 ? bar2.classList.contains('muted') : null;
    return { hasBar: !!bar1, txt1: txt1, txt2: txt2, muted: muted };
  })()`);
  chk('有选中状态提示条', ui6.hasBar===true);
  chk('未选时提示「全部」', (ui6.txt1||'').indexOf('全部')>=0, ui6.txt1);
  chk('选中后显示已勾选数', (ui6.txt2||'').indexOf('已勾选')>=0, ui6.txt2);
  chk('选中后不再是灰色态', ui6.muted===false, ui6.muted);

  console.log('\n=== 7. 行号勾选热区点击 ===');
  const ui7 = await ev(w,`(function(){
    WL.data.clearSelectedRows();
    var pane = document.querySelector('#data-pane');
    var idxs = pane.querySelectorAll('.data-table td.data-idx');
    idxs[2].click();
    var afterOne = { sel: WL.data.state.selectedRows.slice(),
                     cls: !!pane.querySelector('.data-table tr.row-selected'),
                     dot: (pane.querySelectorAll('.data-table td.data-idx')[2].querySelector('.row-check')||{}).textContent };
    // 再点一次应取消
    pane.querySelectorAll('.data-table td.data-idx')[2].click();
    var afterTwo = WL.data.state.selectedRows.slice();
    return { total: idxs.length, afterOne: afterOne, afterTwo: afterTwo };
  })()`);
  chk('8 个行号格', ui7.total===8, ui7.total);
  chk('点行号即选中', JSON.stringify(ui7.afterOne.sel)==='[2]', ui7.afterOne.sel);
  chk('行高亮已加', ui7.afterOne.cls===true);
  chk('勾选点变实心', ui7.afterOne.dot==='●', ui7.afterOne.dot);
  chk('再点取消', ui7.afterTwo.length===0, ui7.afterTwo);

  console.log('\n=== 8. 打印行数随选择变化 ===');
  const pr8 = await ev(w,`(function(){
    WL.data.clearSelectedRows();
    var all = WL.print.buildPrintPages ? WL.print.buildPrintPages({startSeq:1}) : null;
    var allCount = all ? all.querySelectorAll('.print-page').length : -1;
    WL.data.selectRange(1, 3);
    var some = WL.print.buildPrintPages({startSeq:1});
    var someCount = some.querySelectorAll('.print-page').length;
    WL.data.clearSelectedRows();
    return { allCount: allCount, someCount: someCount };
  })()`);
  chk('未选时 8 页', pr8.allCount===8, pr8.allCount);
  chk('选 3 行时 3 页', pr8.someCount===3, pr8.someCount);

  console.log('\n=== 9. 快捷按钮：全选 / 不选 / 反选 ===');
  const ui9 = await ev(w,`(function(){
    WL.data.clearSelectedRows();
    var pane = document.querySelector('#data-pane');
    function btn(txt){
      var bs = pane.querySelectorAll('button');
      for (var i=0;i<bs.length;i++) if (bs[i].textContent.trim()===txt) return bs[i];
      return null;
    }
    var bAll = btn('全选行'), bNone = btn('取消选择'), bInv = btn('反选');
    if (bAll) bAll.click();
    var s1 = WL.data.state.selectedRows.length;
    if (bInv) bInv.click();
    var s2 = WL.data.state.selectedRows.length;
    if (bAll) bAll.click();
    var s3 = WL.data.state.selectedRows.length;
    if (bNone) bNone.click();
    var s4 = WL.data.state.selectedRows.length;
    return { hasAll: !!bAll, hasNone: !!bNone, hasInv: !!bInv,
             s1: s1, s2: s2, s3: s3, s4: s4 };
  })()`);
  chk('三个快捷按钮都在', ui9.hasAll && ui9.hasNone && ui9.hasInv, ui9);
  chk('全选 → 8', ui9.s1===8, ui9.s1);
  chk('再反选 → 0', ui9.s2===0, ui9.s2);
  chk('重新全选 → 8', ui9.s3===8, ui9.s3);
  chk('取消选择 → 0', ui9.s4===0, ui9.s4);

  console.log('\n=== 10. 行号范围框应用 ===');
  const ui10 = await ev(w,`(function(){
    WL.data.clearSelectedRows();
    var pane = document.querySelector('#data-pane');
    var nums = pane.querySelectorAll('input[type="number"]');
    // buildRowPicker 里的两个范围框是最前面的两个 number 输入
    var from = nums[0], to = nums[1];
    from.value = '3'; to.value = '5';
    var bs = pane.querySelectorAll('button');
    var apply = null;
    for (var i=0;i<bs.length;i++) if (bs[i].textContent.trim()==='应用') apply = bs[i];
    if (apply) apply.click();
    var sel = WL.data.state.selectedRows.slice();
    WL.data.clearSelectedRows();
    return { hasApply: !!apply, sel: sel };
  })()`);
  chk('有「应用」按钮', ui10.hasApply===true);
  chk('范围 3–5 选中 3 行', JSON.stringify(ui10.sel)==='[2,3,4]', ui10.sel);

  console.log('\n=== 11. 可用列点击插入变量 ===');
  const ui11 = await ev(w,`(function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:''});
    WL.panels.switchTab('data');
    var pane = document.querySelector('#data-pane');
    var chips = pane.querySelectorAll('.chip');
    var labels = [];
    for (var i=0;i<chips.length;i++) labels.push(chips[i].textContent);
    if (chips[0]) chips[0].click();
    var live = WL.editor.getEl(el.id);
    return { chips: labels.length, labels: labels.slice(0,3), text: live.text };
  })()`);
  chk('3 个列 chip', ui11.chips===3, ui11.labels);
  chk('chip 内容是 {{data.列}}', hasText(ui11.labels,'{{data.品名}}'), ui11.labels);
  chk('点击后插入到元素', ui11.text==='{{data.品名}}', ui11.text);

  console.log('\n=== 12. 全部列串成一行 ===');
  const ui12 = await ev(w,`(function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:''});
    WL.panels.switchTab('data');
    var pane = document.querySelector('#data-pane');
    var bs = pane.querySelectorAll('button');
    var allBtn = null;
    for (var i=0;i<bs.length;i++) if (bs[i].textContent.indexOf('全部列串成一行')>=0) allBtn = bs[i];
    if (allBtn) allBtn.click();
    var live = WL.editor.getEl(el.id);
    return { has: !!allBtn, text: live.text };
  })()`);
  chk('有「全部列串成一行」按钮', ui12.has===true);
  chk('三列都插入了', (ui12.text||'').split('{{data.').length-1===3, ui12.text);

  console.log('\n=== 13. 选中行数据取值正确 ===');
  const d13 = await ev(w,`(function(){
    WL.data.selectRange(0, 0);
    var row = WL.data.state.rows[0];
    var vars = WL.data.rowVars(0);
    var same = vars['data.品名']===row[0];
    var eff = WL.data.effectiveRows();
    WL.data.clearSelectedRows();
    return { row: row, vars: vars['data.品名'], same: same, eff: eff };
  })()`);
  chk('第一行数据是 商品1', d13.row[0]==='商品1', d13.row);
  chk('rowVars 取值正确', d13.same===true && d13.vars==='商品1', d13.vars);
  chk('effectiveRows 只含选中行', JSON.stringify(d13.eff)==='[0]', d13.eff);

  console.log('\n=== 14. 全屏编辑器打印行按钮 ===');
  const ui14 = await ev(w,`(async function(){
    WL.data.clearSelectedRows();
    WL.fulledit.open();
    await new Promise(function(r){setTimeout(r,350);});
    var root = document.querySelector('.fulledit-body');
    var btns = root ? root.querySelectorAll('button') : [];
    var labels = [];
    for (var i=0;i<btns.length;i++) labels.push(btns[i].textContent.trim());
    function btn(txt){
      for (var i=0;i<btns.length;i++) if (btns[i].textContent.indexOf(txt)>=0) return btns[i];
      return null;
    }
    var bAll = btn('全选行'), bInv = btn('反选');
    if (bAll) bAll.click();
    var s1 = WL.data.state.selectedRows.length;
    if (bInv) bInv.click();
    var s2 = WL.data.state.selectedRows.length;
    /* 关闭对话框，避免影响后续 */
    var modal = document.querySelector('.modal');
    var closers = modal ? modal.querySelectorAll('button') : [];
    for (var k=0;k<closers.length;k++){
      if (closers[k].textContent.trim()==='关闭') { closers[k].click(); break; }
    }
    WL.data.clearSelectedRows();
    return { opened: !!root, hasAll: !!bAll, hasInv: !!bInv, s1: s1, s2: s2, labels: labels.slice(0,16) };
  })()`);
  chk('全屏编辑器已打开', ui14.opened===true);
  chk('有「全选行」按钮', ui14.hasAll===true, ui14.labels);
  chk('有「反选」按钮', ui14.hasInv===true);
  chk('全屏内全选 → 8', ui14.s1===8, ui14.s1);
  chk('全屏内反选 → 0', ui14.s2===0, ui14.s2);

  console.log('\n=== 15. 无 JS 异常 ===');
  await sleep(300);
  chk('无异常', errors.length===0, errors.slice(0,3));

  await shot(w,'v3-data');
  await send(w,'Log.disable');
  console.log('\n════════════════════════');
  console.log('  通过 ' + pass + '　失败 ' + fail);
  console.log(fail===0 ? 'ALL DATA OK' : 'DATA FAILED');
  process.exit(fail===0?0:1);
})().catch(e=>{console.error('ERR',e);process.exit(1)});
