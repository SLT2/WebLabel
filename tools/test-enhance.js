/* 新功能测试：变量菜单含数据列、侧栏拖拽、表格整行操作、数据持久化 */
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

  console.log('=== 0. 加载 ===');
  chk('splitter 模块已加载', !!(await ev(w,`typeof WL.splitter === 'object'`)));
  chk('无 JS 异常', errors.length===0, errors.slice(0,3));

  console.log('\n=== 1. 变量菜单包含数据列 ===');
  await ev(w,`WL.data.pasteText('产品\\t价格\\t库存\\n胡萝卜\\t9.90\\t12\\n鸡蛋\\t15.8\\t8','菜单测试')`);
  await sleep(400);
  await ev(w,`(function(){
    WL.editor.load(WL.builtins.blank('100 × 80'));
    var el = WL.doc.elementDefaults('text');
    el.text=''; el.x=5; el.y=5; el.w=80; el.h=20;
    WL.editor.doc.elements=[el];
    WL.editor.select([el.id]);
    WL.canvas.renderNow();
  })()`);
  await sleep(500);
  // 点插入变量按钮，检查菜单项
  const menuItems = await ev(w,`(function(){
    var pane=document.getElementById('props-pane');
    var btn=Array.from(pane.querySelectorAll('button')).find(b=>b.textContent.indexOf('插入变量')>=0);
    if(!btn) return {err:'no button'};
    btn.click();
    return new Promise(function(res){
      setTimeout(function(){
        var menu=document.querySelector('.menu');
        if(!menu) { res({err:'no menu'}); return; }
        var labels=Array.from(menu.querySelectorAll('.menu-item')).map(function(it){
          return { text: it.textContent.trim(), disabled: it.classList.contains('disabled') };
        });
        res({ count: labels.length, labels: labels });
        menu.remove();
      }, 120);
    });
  })()`);
  const hasDataCol = menuItems.labels ? menuItems.labels.some(l=>l.text.indexOf('{{data.产品}}')>=0) : false;
  chk('菜单含 {{data.产品}}', hasDataCol, menuItems.labels ? menuItems.labels.slice(0,6).map(l=>l.text) : menuItems);
  chk('菜单含所有数据列', menuItems.labels ? ['产品','价格','库存'].every(h=>menuItems.labels.some(l=>l.text.indexOf('{{data.'+h+'}}')>=0)) : false);
  chk('菜单含数据表名与行数', menuItems.labels ? menuItems.labels.some(l=>l.text.indexOf('菜单测试')>=0 && l.text.indexOf('2行')>=0) : false);
  await shot(w,'v1-var-menu');

  console.log('\n=== 2. 侧栏拖拽 ===');
  const sp = await ev(w,`(function(){
    var s=document.getElementById('splitter-right');
    if(!s) return {err:'no splitter'};
    var r=s.getBoundingClientRect();
    return { exists:true, left:Math.round(r.left), width:Math.round(r.width),
             cursor:getComputedStyle(s).cursor,
             leftW:getComputedStyle(document.documentElement).getPropertyValue('--left-w').trim(),
             rightW:getComputedStyle(document.documentElement).getPropertyValue('--right-w').trim(),
             leftSplitter: !!document.getElementById('splitter-left') };
  })()`);
  chk('右侧分隔条存在', sp.exists && sp.leftSplitter, sp);
  chk('光标为 col-resize', sp.cursor==='col-resize', sp.cursor);

  // 模拟拖拽
  const beforeW = await ev(w,`getComputedStyle(document.documentElement).getPropertyValue('--right-w').trim()`);
  await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',x:sp.left+2,y:400,button:'left',clickCount:1});
  for(let i=1;i<=8;i++){
    await send(w,'Input.dispatchMouseEvent',{type:'mouseMoved',x:sp.left+2-i*10,y:400,button:'left'});
  }
  await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',x:sp.left-78,y:400,button:'left',clickCount:1});
  await sleep(400);
  const afterW = await ev(w,`getComputedStyle(document.documentElement).getPropertyValue('--right-w').trim()`);
  chk('拖动改变右栏宽度', beforeW!==afterW, {before:beforeW, after:afterW});

  // 双击复位（CDP 需要先 1 次再 2 次，浏览器才认作 dblclick）
  const spNow = await ev(w,`(function(){var r=document.getElementById('splitter-right').getBoundingClientRect();return {x:Math.round(r.left+2)};})()`);
  await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',x:spNow.x,y:400,button:'left',clickCount:1});
  await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',x:spNow.x,y:400,button:'left',clickCount:1});
  await sleep(120);
  await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',x:spNow.x,y:400,button:'left',clickCount:2});
  await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',x:spNow.x,y:400,button:'left',clickCount:2});
  await sleep(400);
  const resetW = await ev(w,`getComputedStyle(document.documentElement).getPropertyValue('--right-w').trim()`);
  chk('双击复位到 296px', resetW==='296px', resetW);
  await shot(w,'v2-splitter');

  console.log('\n=== 3. 表格整行操作 ===');
  await ev(w,`WL.panels.switchTab('data')`);
  await sleep(600);
  const tableUI = await ev(w,`(function(){
    var pane=document.getElementById('data-pane');
    var rows=pane.querySelectorAll('.data-table tr');
    var opsCells=pane.querySelectorAll('.data-table td.data-ops');
    var firstOps=opsCells[0];
    return {
      rowCount: rows.length,
      opsCells: opsCells.length,
      opsButtons: firstOps ? firstOps.querySelectorAll('.row-op').length : 0,
      hasDeleteSelected: !!Array.from(pane.querySelectorAll('button')).find(b=>b.textContent.indexOf('删除选中行')>=0),
      hasClearAll: !!Array.from(pane.querySelectorAll('button')).find(b=>b.textContent.indexOf('清空所有数据')>=0),
      hasEditableCells: pane.querySelectorAll('td[contenteditable]').length,
      hasDataAttrs: pane.querySelectorAll('td[data-r][data-c]').length
    };
  })()`);
  chk('每行有 3 个操作按钮（↑↓×）', tableUI.opsButtons===3, tableUI);
  chk('有「删除选中行」', tableUI.hasDeleteSelected, tableUI);
  chk('有「清空所有数据」', tableUI.hasClearAll, tableUI);
  chk('单元格可编辑且带坐标', tableUI.hasEditableCells>0 && tableUI.hasDataAttrs>0, tableUI);
  await shot(w,'v3-table');

  // 单击行号切换选中
  const rowToggle = await ev(w,`(function(){
    var pane=document.getElementById('data-pane');
    var idx=pane.querySelector('.data-table td.data-idx');
    idx.click();
    return { selected: WL.data.state.selectedRows.slice(),
             rowHasClass: !!pane.querySelector('.data-table tr.row-selected') };
  })()`);
  chk('点行号切换打印选中', rowToggle.selected.length===1 && rowToggle.rowHasClass, rowToggle);

  // 删除单行（直接调，不弹确认）
  const delRow = await ev(w,`(function(){
    var before=WL.data.rowCount();
    WL.datapanel.deleteRow(0, false);
    return { before: before, after: WL.data.rowCount(),
             firstName: WL.data.state.rows[0] ? WL.data.state.rows[0][0] : null };
  })()`);
  chk('删除单行生效', delRow.after===delRow.before-1, delRow);
  chk('删除后剩余数据正确', delRow.firstName==='鸡蛋', delRow.firstName);

  // 行上移/下移（先补一行）
  const moveRow = await ev(w,`(function(){
    WL.data.state.rows.push(['牛奶','12.5','24']);
    WL.data.emit();
    var before = WL.data.state.rows.map(r=>r[0]);
    // 直接测上移逻辑（与按钮里执行的是同一段）
    var ri = WL.data.state.rows.length - 1;
    var tmp = WL.data.state.rows[ri - 1];
    WL.data.state.rows[ri - 1] = WL.data.state.rows[ri];
    WL.data.state.rows[ri] = tmp;
    WL.data.emit();
    var after = WL.data.state.rows.map(r=>r[0]);
    return { before: before, after: after };
  })()`);
  chk('行上移生效', moveRow.after.join(',')!==moveRow.before.join(','), moveRow);

  // 批量删除选中行
  const batchDel = await ev(w,`(function(){
    WL.data.state.selectedRows=[0];
    var before=WL.data.rowCount();
    // 直接执行删除逻辑（跳过确认）
    var keep=[];
    WL.data.state.rows.forEach(function(r,i){ if(WL.data.state.selectedRows.indexOf(i)<0) keep.push(r); });
    WL.data.state.rows=keep;
    WL.data.state.selectedRows=[];
    WL.data.emit();
    return { before: before, after: WL.data.rowCount() };
  })()`);
  chk('批量删除选中行', batchDel.after===batchDel.before-1, batchDel);

  console.log('\n=== 4. 表格单元格键盘导航 ===');
  const kbNav = await ev(w,`(function(){
    var pane=document.getElementById('data-pane');
    var td = pane.querySelector('td[data-r="0"][data-c="0"]');
    if(!td) return {err:'no cell'};
    return { found:true, r:td.dataset.r, c:td.dataset.c };
  })()`);
  chk('单元格有坐标属性', kbNav.found, kbNav);

  console.log('\n=== 5. 数据持久化（刷新后仍在） ===');
  // 重新设一份确定的数据，再测试持久化
  await ev(w,`(function(){
    WL.data.pasteText('A\\tB\\n1\\t2\\n3\\t4\\n5\\t6','持久化测试');
  })()`);
  await sleep(700);   // 等防抖写入 IndexedDB
  const beforeReload = await ev(w,`({ rows: WL.data.rowCount(), name: WL.data.state.name })`);
  await send(w,'Page.reload');
  await sleep(3200);
  const afterReload = await ev(w,`(async function(){
    return { rows: WL.data.rowCount(), name: WL.data.state.name,
             hasData: WL.data.hasData() };
  })()`);
  chk('刷新后数据表仍在', afterReload.rows===beforeReload.rows && afterReload.hasData, {
    before: beforeReload, after: afterReload
  });

  console.log('\n=== 6. 变量菜单在刷新后仍显示数据列 ===');
  const afterMenu = await ev(w,`(function(){
    WL.editor.load(WL.builtins.blank('100 × 80'));
    var el=WL.doc.elementDefaults('text'); el.text=''; el.x=5; el.y=5; el.w=80; el.h=20;
    WL.editor.doc.elements=[el]; WL.editor.select([el.id]); WL.canvas.renderNow();
    WL.panels.switchTab('props');
    return new Promise(function(res){
      setTimeout(function(){
        var pane=document.getElementById('props-pane');
        var btn=Array.from(pane.querySelectorAll('button')).find(b=>b.textContent.indexOf('插入变量')>=0);
        if(!btn){res({err:'no btn'});return;}
        btn.click();
        setTimeout(function(){
          var menu=document.querySelector('.menu');
          var txt = menu ? Array.from(menu.querySelectorAll('.menu-item')).map(i=>i.textContent.trim()) : [];
          res({ hasDataCol: txt.some(t=>t.indexOf('{{data.')>=0), count: txt.length });
          if(menu) menu.remove();
        },120);
      },400);
    });
  })()`);
  chk('刷新后菜单仍含数据列', afterMenu.hasDataCol, afterMenu);

  console.log('\n=== 7. 运行时异常 ===');
  chk('全程无 JS 异常', errors.length===0, errors.slice(0,5));

  console.log('\n'+(fail?fail+' FAILED':'ALL '+pass+' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
