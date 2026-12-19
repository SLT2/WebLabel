/* V3.1 端到端测试：画布上拖选文字 → 直接在「排版」区改字号 / 颜色 / 加粗
   核心承诺：选中的那几个字立即变，没选的字一律不动。 */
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

/* 反复用到的取值小工具（在页面里执行） */
const RUNS = `function runsOf(id){
  var el = WL.editor.getEl(id);
  return { el: el, runs: WL.editor.runsOf(el), chars: WL.editor.runsToChars(WL.editor.runsOf(el)) };
}`;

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

  console.log('=== 0. 模块与版本 ===');
  chk('doc 版本为 4', (await ev(w,`WL.doc.VERSION`))===4, await ev(w,`WL.doc.VERSION`));
  chk('app 版本为 3.1.0', (await ev(w,`WL.app.version`))==='3.1.0', await ev(w,`WL.app.version`));
  chk('画布选区 API 就绪',
    (await ev(w,`typeof WL.canvas.inlineSelection==='function'&&typeof WL.canvas.selectInlineRange==='function'`))===true);
  chk('无启动异常', errors.length===0, errors.slice(0,2));

  /* ---------------------------------------------------------------- */
  console.log('\n=== 1. 画布上双击文字并拖选「12.50」===');
  const p1 = await ev(w,`(function(){
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:'单价 12.50 元', fontSize:3});
    window.__id = el.id;
    WL.panels.refreshAll();
    /* 双击进入内联编辑（等价于 startInlineById），再拖选第 4~8 个字 */
    WL.canvas.startInlineById(el.id);
    var ok = WL.canvas.selectInlineRange(3, 8);
    var sel = WL.canvas.inlineSelection();
    return {
      ok: ok, sel: sel,
      selText: sel ? sel.text.slice(sel.start, sel.end) : null,
      hasEditor: !!document.querySelector('.inline-editor')
    };
  })()`);
  chk('内联编辑框已打开', p1.hasEditor===true);
  chk('拖选出「12.50」', p1.selText==='12.50', p1.selText);
  chk('选区区间 [3,8)', p1.sel && p1.sel.start===3 && p1.sel.end===8, p1.sel);

  console.log('\n=== 2. 面板立刻认出这段选区（不用点任何「应用」）===');
  const p2 = await ev(w,`(function(){
    var label = document.querySelector('.size-label');
    var size = document.querySelector('[data-anchor="font-size"] input');
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var inSel = box ? box.querySelectorAll('.run-token.in-sel').length : -1;
    var hint = box && box.querySelector('.hint') ? box.querySelector('.hint').textContent : '';
    return {
      label: label ? label.textContent : null,
      local: label ? label.classList.contains('is-local') : false,
      size: size ? size.value : null,
      inSel: inSel,
      authed: hint.indexOf('已选中')>=0,
      hint: hint
    };
  })()`);
  chk('字号标签标出「局部」', (p2.label||'').indexOf('局部')>=0, p2.label);
  chk('标签加了强调样式', p2.local===true);
  chk('字号框回显当前字号 3', String(p2.size)==='3', p2.size);
  chk('预览条同步高亮选中的字', p2.inSel>=1, p2.inSel);
  chk('提示显示已选中字数', p2.authed===true, p2.hint);

  console.log('\n=== 3. 直接拉字号 → 只有选中的字变大 ===');
  const p3 = await ev(w,`(function(){
    ${RUNS}
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.value = '8';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    WL.canvas.renderNow();
    var r = runsOf(window.__id);
    var big = r.chars.filter(function(c){ return c.st.fontSize===8; }).map(function(c){ return c.ch; }).join('');
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+window.__id+'"]');
    var tspans = [];
    if (g) {
      var ts = g.querySelectorAll('tspan');
      for (var i=0;i<ts.length;i++) tspans.push(ts[i].textContent+'@'+ts[i].getAttribute('font-size'));
    }
    return {
      big: big,
      baseSize: r.el.fontSize,
      runCount: r.runs.length,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text,
      tspans: tspans
    };
  })()`);
  chk('变大的正好是「12.50」', p3.big==='12.50', p3.big);
  chk('元素基础字号没被改', p3.baseSize===3, p3.baseSize);
  chk('只切出 3 段', p3.runCount===3, p3.runCount);
  chk('runs 仍与正文对齐', p3.eq===true);
  chk('画布上该段 font-size=8.000',
    (p3.tspans||[]).some(function(s){ return s.indexOf('12.50@8.000')===0; }), p3.tspans);

  console.log('\n=== 4. 再改颜色 → still 只作用这段 ===');
  const p4 = await ev(w,`(function(){
    ${RUNS}
    var hex = document.querySelector('[data-anchor="text-color"] input.color-hex');
    hex.value = '#1565c0';
    hex.dispatchEvent(new Event('change',{bubbles:true}));
    WL.canvas.renderNow();
    var r = runsOf(window.__id);
    var blue = r.chars.filter(function(c){ return c.st.color==='#1565c0'; }).map(function(c){ return c.ch; }).join('');
    var g = document.querySelector('#canvas-holder .wl-el[data-id="'+window.__id+'"]');
    var fill = null;
    if (g) {
      var ts = g.querySelectorAll('tspan');
      for (var i=0;i<ts.length;i++) if (ts[i].getAttribute('fill')==='#1565c0') fill = ts[i].textContent;
    }
    return {
      blue: blue, fill: fill,
      baseColor: r.el.color,
      sizeKept: r.chars.filter(function(c){ return c.st.fontSize===8; }).length,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text
    };
  })()`);
  chk('变蓝的正好是「12.50」', p4.blue==='12.50', p4.blue);
  chk('画布上该 tspan 是蓝色', p4.fill==='12.50', p4.fill);
  chk('元素基础颜色没被改', p4.baseColor!=='#1565c0', p4.baseColor);
  chk('改颜色不会冲掉上一步的字号', p4.sizeKept===5, p4.sizeKept);
  chk('runs 仍与正文对齐（改色后）', p4.eq===true);

  console.log('\n=== 5. 点加粗 → 只加粗选中的字，按钮回显为按下 ===');
  const p5 = await ev(w,`(function(){
    ${RUNS}
    var btn = document.querySelector('[data-anchor="bold"]');
    btn.click();
    WL.canvas.renderNow();
    var r = runsOf(window.__id);
    var bold = r.chars.filter(function(c){ return c.st.weight==='bold'; }).map(function(c){ return c.ch; }).join('');
    return {
      bold: bold,
      active: document.querySelector('[data-anchor="bold"]').classList.contains('active'),
      baseWeight: r.el.weight,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text
    };
  })()`);
  chk('加粗的正好是「12.50」', p5.bold==='12.50', p5.bold);
  chk('加粗按钮回显为按下', p5.active===true);
  chk('元素基础字重没被改', p5.baseWeight!=='bold', p5.baseWeight);
  chk('runs 仍与正文对齐（加粗后）', p5.eq===true);

  console.log('\n=== 6. 再点一次加粗 → 取消加粗 ===');
  const p6 = await ev(w,`(function(){
    ${RUNS}
    document.querySelector('[data-anchor="bold"]').click();
    WL.canvas.renderNow();
    var r = runsOf(window.__id);
    return {
      stillBold: r.chars.filter(function(c){ return c.st.weight==='bold'; }).length,
      active: document.querySelector('[data-anchor="bold"]').classList.contains('active'),
      sizeKept: r.chars.filter(function(c){ return c.st.fontSize===8; }).length,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text
    };
  })()`);
  chk('加粗已取消', p6.stillBold===0, p6.stillBold);
  chk('按钮回显为弹起', p6.active===false);
  chk('字号 / 颜色仍是局部效果', p6.sizeKept===5, p6.sizeKept);
  chk('runs 仍与正文对齐（取消加粗后）', p6.eq===true);

  console.log('\n=== 7. 撤销 → 回到上一步（取消加粗之前）===');
  const p7 = await ev(w,`(function(){
    ${RUNS}
    WL.editor.undo();
    WL.canvas.renderNow();
    WL.panels.refreshAll();
    var r = runsOf(window.__id);
    return {
      bold: r.chars.filter(function(c){ return c.st.weight==='bold'; }).length,
      size: r.chars.filter(function(c){ return c.st.fontSize===8; }).length,
      text: r.el.text,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text
    };
  })()`);
  chk('撤销后加粗回来了', p7.bold===5, p7.bold);
  chk('撤销没有连累字号', p7.size===5, p7.size);
  chk('正文没被改动', p7.text==='单价 12.50 元', p7.text);
  chk('runs 仍与正文对齐（撤销后）', p7.eq===true);

  console.log('\n=== 8. 内联框收起后选区仍记着（点面板不会白选）===');
  const p8 = await ev(w,`(function(){
    WL.canvas.endInline();
    WL.panels.refreshAll();
    var label = document.querySelector('.size-label');
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var nums = box.querySelectorAll('input[type="number"]');
    return {
      label: label ? label.textContent : null,
      local: label ? label.classList.contains('is-local') : null,
      from: nums[0].value, to: nums[1].value,
      inSel: box.querySelectorAll('.run-token.in-sel').length
    };
  })()`);
  chk('内联框已关闭', (await ev(w,`document.querySelectorAll('.inline-editor').length`))===0);
  chk('选区被记住了', (p8.label||'').indexOf('局部')>=0, p8.label);
  chk('起止数字还是「12.50」', p8.from==='4' && p8.to==='8', p8.from+'-'+p8.to);
  chk('预览条仍高亮', p8.inSel>=1, p8.inSel);

  console.log('\n=== 8b. 点「取消选中」→ 回到整段模式 ===');
  const p8b = await ev(w,`(function(){
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var btns = box.querySelectorAll('button');
    var cancel = null;
    for (var i=0;i<btns.length;i++) if (btns[i].textContent.indexOf('取消选中')>=0) cancel = btns[i];
    if (!cancel) return {err:'找不到「取消选中」'};
    cancel.click();
    var label = document.querySelector('.size-label');
    var size = document.querySelector('[data-anchor="font-size"] input');
    var el = WL.editor.getEl(window.__id);
    return {
      label: label ? label.textContent : null,
      local: label ? label.classList.contains('is-local') : null,
      size: size.value,
      baseSize: el.fontSize,
      inSel: box.querySelectorAll('.run-token.in-sel').length
    };
  })()`);
  if (p8b.err) console.log('  ERR', p8b.err);
  chk('字号标签恢复成整段', (p8b.label||'')==='字号 (mm)', p8b.label);
  chk('不再带「局部」强调', p8b.local===false);
  chk('预览条不再高亮', p8b.inSel===0, p8b.inSel);
  chk('字号框回显整段字号 3', String(p8b.size)==='3', p8b.size);

  console.log('\n=== 9. 点面板预览条选字同样生效（不依赖画布）===');
  const p9 = await ev(w,`(function(){
    ${RUNS}
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var toks = box.querySelectorAll('.run-token');
    /* 第 3 块是「 元」 */
    var last = toks[toks.length-1];
    last.click();
    var nums = box.querySelectorAll('input[type="number"]');
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.value = '5';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    WL.canvas.renderNow();
    var r = runsOf(window.__id);
    var five = r.chars.filter(function(c){ return c.st.fontSize===5; }).map(function(c){ return c.ch; }).join('');
    return {
      from: nums[0].value, to: nums[1].value,
      five: five,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text
    };
  })()`);
  chk('选中了最后一块「 元」', p9.from==='9' && p9.to==='10', p9.from+'-'+p9.to);
  chk('只有「 元」变成 5mm', p9.five===' 元', p9.five);
  chk('runs 仍与正文对齐（预览条路径）', p9.eq===true);

  console.log('\n=== 10. 边改边看：拉字号时面板不被重建、焦点不丢 ===');
  const p10 = await ev(w,`(function(){
    ${RUNS}
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.focus();
    size.value = '5.5';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    var after = document.querySelector('[data-anchor="font-size"] input');
    var r = runsOf(window.__id);
    return {
      sameNode: after === size,
      inDoc: document.contains(size),
      focused: document.activeElement === size,
      value: after.value,
      fiveFive: r.chars.filter(function(c){ return c.st.fontSize===5.5; }).length
    };
  })()`);
  chk('输入框还是同一个节点（面板没重建）', p10.sameNode===true);
  chk('输入框仍在文档里', p10.inDoc===true);
  chk('焦点没丢', p10.focused===true);
  chk('输入框值没被回写覆盖', p10.value==='5.5', p10.value);
  chk('字号已实时生效', p10.fiveFive===2, p10.fiveFive);

  console.log('\n=== 11. 打字时局部样式跟着文字走 ===');
  const p11 = await ev(w,`(function(){
    ${RUNS}
    /* 重新打开内联框，在最前面插入两个字 */
    WL.canvas.startInlineById(window.__id);
    var ta = document.querySelector('.inline-editor');
    ta.value = '小计 ' + ta.value;
    ta.dispatchEvent(new Event('input',{bubbles:true}));
    var r = runsOf(window.__id);
    return {
      text: r.el.text,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text,
      fiveFive: r.chars.filter(function(c){ return c.st.fontSize===5.5; }).map(function(c){return c.ch;}).join('')
    };
  })()`);
  chk('正文已更新', p11.text==='小计 单价 12.50 元', p11.text);
  chk('插入文字后 runs 依然对齐', p11.eq===true);
  chk('局部字号跟着原字符移动', p11.fiveFive===' 元', p11.fiveFive);

  console.log('\n=== 12. 空文字元素不崩 ===');
  const p12 = await ev(w,`(function(){
    WL.canvas.endInline();
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:''});
    WL.panels.refreshAll();
    var pane = document.querySelector('#props-pane');
    var size = document.querySelector('[data-anchor="font-size"] input');
    var ok1 = !!size;
    size.value = '4';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    var live = WL.editor.getEl(el.id);
    return {
      rendered: ok1,
      heads: (function(){ var h=[],s=pane.querySelectorAll('.prop-head span');
        for(var i=0;i<s.length;i++)h.push(s[i].textContent.trim()); return h; })(),
      fontSize: live.fontSize,
      err: null
    };
  })()`);
  chk('空文字面板正常渲染', p12.rendered===true);
  chk('含「排版」和「局部样式」', p12.heads.indexOf('排版')>=0 && p12.heads.indexOf('局部样式')>=0, p12.heads);
  chk('空文字也能改整段字号', p12.fontSize===4, p12.fontSize);

  console.log('\n=== 13. 选中的文字被删掉后，记忆应作废而不是乱写 ===');
  const p13 = await ev(w,`(function(){
    ${RUNS}
    /* 用一份全新的文档，别受前面用例影响 */
    WL.editor.load(WL.doc.newDoc(), {silent:true});
    var el = WL.editor.addElement('text', {text:'合计 88 元', fontSize:3});
    window.__id = el.id;
    WL.panels.refreshAll();
    var box = document.querySelector('#props-pane [data-anchor="text-runs"]');
    var toks = box.querySelectorAll('.run-token');
    var lastTok = toks[toks.length-1];
    lastTok.click();
    var nums = box.querySelectorAll('input[type="number"]');
    var picked = nums[0].value + '-' + nums[1].value;
    /* 把选中的「元」删掉，再改字号 */
    WL.canvas.startInlineById(el.id);
    var ta = document.querySelector('.inline-editor');
    ta.value = ta.value.replace('元','');
    ta.dispatchEvent(new Event('input',{bubbles:true}));
    WL.canvas.endInline();
    WL.panels.refreshAll();
    var label = document.querySelector('.size-label');
    var size = document.querySelector('[data-anchor="font-size"] input');
    size.value = '7';
    size.dispatchEvent(new Event('input',{bubbles:true}));
    WL.canvas.renderNow();
    var r = runsOf(window.__id);
    var seven = r.chars.filter(function(c){ return c.st.fontSize===7; }).map(function(c){ return c.ch; }).join('');
    return {
      picked: picked,
      text: r.el.text,
      seven: seven,
      baseSize: r.el.fontSize,
      runs: r.runs.length,
      eq: r.runs.map(function(x){return x.text;}).join('')===r.el.text,
      label: label ? label.textContent : null
    };
  })()`);
  chk('选中的「元」已从正文删掉', p13.text==='合计 88 ', p13.text);
  chk('记忆作废：不标「局部」', (p13.label||'')==='字号 (mm)', p13.label);
  chk('改字号退化为整段', p13.seven==='', p13.seven);
  chk('整段字号已更新', p13.baseSize===7, p13.baseSize);
  chk('runs 仍与正文对齐（删字后）', p13.eq===true);

  console.log('\n=== 14. 全程无 JS 异常 ===');
  chk('无异常', errors.length===0, errors.slice(0,3));

  await shot(w,'v31-inline-style');
  await send(w,'Log.disable');
  console.log('\n════════════════════════');
  console.log('  通过 ' + pass + '　失败 ' + fail);
  console.log(fail===0 ? 'ALL V31 OK' : 'V31 FAILED');
  process.exit(fail===0?0:1);
})().catch(e=>{console.error('ERR',e);process.exit(1)});
