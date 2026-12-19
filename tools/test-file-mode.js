/* 纯 file:// 端到端测试：确认无服务器也能完成全部核心功能 */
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
function chk(name,ok,detail){console.log((ok?'PASS  ':'FAIL  ')+name+(detail!==undefined&&detail!==null?'  -> '+JSON.stringify(detail):''));ok?pass++:fail++;}

(async()=>{
  const w=await ws();
  const errors=[];
  await send(w,'Runtime.enable');
  await send(w,'Log.enable');
  w.on('message',raw=>{
    const m=JSON.parse(raw);
    if(m.method==='Runtime.exceptionThrown')
      errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?m.params.exceptionDetails.exception.description:''));
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')
      errors.push(m.params.entry.text);
  });
  await send(w,'Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await send(w,'Network.enable');
  await send(w,'Network.setCacheDisabled',{cacheDisabled:true});
  await send(w,'Page.navigate',{url:FILE_URL});
  await sleep(3000);

  console.log('=== 基础加载 ===');
  chk('协议为 file://', await ev(w,`location.protocol`)==='file:');
  chk('WL 已加载', !!(await ev(w,`typeof WL === 'object' && !!WL.editor`)));
  chk('无 JS 异常', errors.length===0, errors.slice(0,3));
  await shot(w,'01-loaded');

  const booted=await ev(w,`(function(){
    return { doc: !!WL.editor.doc, elems: WL.editor.doc?WL.editor.doc.elements.length:0,
             name: WL.editor.doc?WL.editor.doc.name:null,
             status: (document.getElementById('server-status')||{}).textContent };
  })()`);
  console.log('   启动状态:', JSON.stringify(booted));
  chk('文档已载入', booted.elems>0, booted);

  console.log('\n=== 模板保存 / 读取（IndexedDB） ===');
  const save=await ev(w,`(async function(){
    WL.editor.doc.variables={ '测试':'值123' };
    // 只保留一个元素，避免被其它元素遮挡导致选到别的
    var el = WL.editor.doc.elements[0];
    WL.editor.doc.elements = [el];
    el.text = '{{测试}} 标签';
    el.fontSize = 9;
    el.x = 5; el.y = 5; el.w = 90; el.h = 20;
    el.background = '#fff';
    WL.canvas.renderNow();
    var ok = await WL.templates.saveTo('file测试模板');
    return { saved: ok, name: WL.editor.doc.name };
  })()`);
  chk('保存模板到 IndexedDB', save.saved===true, save);
  await sleep(600);

  const list=await ev(w,`(async function(){
    var rows = await WL.store.list();
    return rows.map(function(r){ return {name:r.name, count:(r.doc.elements||[]).length, thumb:!!r.thumbnail}; });
  })()`);
  chk('模板列表能读回', Array.isArray(list)&&list.length>0, list);

  const load=await ev(w,`(async function(){
    var t = await WL.store.get('file测试模板');
    if(!t) return {err:'not found'};
    WL.templates.applyTemplate(t, 'file测试模板');
    // 找到那个使用了 {{测试}} 的元素，单独看它渲染出来的文字
    var target = null;
    WL.editor.doc.elements.forEach(function(e){ if(e.text && e.text.indexOf('{{测试}}')>=0) target=e; });
    var g = target ? document.querySelector('#canvas-holder .wl-el[data-id="'+target.id+'"]') : null;
    var texts = [];
    if (g) g.querySelectorAll('text').forEach(function(t){ texts.push(t.textContent); });
    return { name: WL.editor.doc.name, vars: WL.editor.doc.variables,
             text: target ? target.text : null,
             rendered: texts.join('|') };
  })()`);
  chk('载入模板并恢复变量', load.name==='file测试模板' && load.vars && load.vars['测试']==='值123', load);
  chk('画布渲染出变量值', (load.rendered||'').indexOf('值123')>=0, load.rendered);

  console.log('\n=== 内置模板 ===');
  const builtins=await ev(w,`(function(){
    var out=[];
    WL.builtins.list.forEach(function(b){
      try{
        var doc=b.build();
        WL.editor.load(doc); WL.canvas.renderNow();
        var svg=document.querySelector('#canvas-holder .wl-svg');
        out.push({name:b.name, ok:!!svg, elems:doc.elements.length});
      }catch(e){ out.push({name:b.name, ok:false, err:e.message}); }
    });
    return out;
  })()`);
  const badTpl=builtins.filter(b=>!b.ok);
  chk('全部 '+builtins.length+' 套内置模板可载入', badTpl.length===0, badTpl);

  console.log('\n=== 画布交互 ===');
  await ev(w,`WL.editor.load(WL.builtins.create('price-tag')); WL.canvas.fit();`);
  await sleep(800);
  const pos=await ev(w,`(function(){
    var g=document.querySelector('#canvas-holder .wl-el[data-id]');
    var r=g.getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), id:g.dataset.id,
            text:WL.editor.getEl(g.dataset.id).text};
  })()`);
  await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',x:pos.x,y:pos.y,button:'left',clickCount:1});
  await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',x:pos.x,y:pos.y,button:'left',clickCount:1});
  await sleep(300);
  chk('单击选中', (await ev(w,`WL.editor.selection.length`))===1);

  // 双击编辑
  await send(w,'Input.dispatchMouseEvent',{type:'mousePressed',x:pos.x,y:pos.y,button:'left',clickCount:2});
  await send(w,'Input.dispatchMouseEvent',{type:'mouseReleased',x:pos.x,y:pos.y,button:'left',clickCount:2});
  await sleep(700);
  chk('双击进入文字编辑', await ev(w,`!!document.querySelector('.inline-editor')`));
  await ev(w,`(function(){var ta=document.querySelector('.inline-editor');if(ta){ta.value='改写成功';ta.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
  await sleep(200);
  await ev(w,`WL.canvas.endInline()`);
  await sleep(300);
  chk('编辑内容写回', (await ev(w,`WL.editor.getEl('${pos.id}').text`))==='改写成功');

  console.log('\n=== 二维码中文 ===');
  const qr=await ev(w,`(function(){
    WL.render.qrMatrix('中文');   // 触发编码器初始化
    return {
      isUtf8: window.qrcode.stringToBytes === window.qrcode.stringToBytesFuncs['UTF-8'],
      bytes: Array.from(window.qrcode.stringToBytes('中')),
      utf8: Array.from(new TextEncoder().encode('中')),
      svgLen: WL.render.qrSvg('中文标签测试',{ecLevel:'M'}).length
    };
  })()`);
  chk('二维码使用 UTF-8 编码', qr.isUtf8 && JSON.stringify(qr.bytes)===JSON.stringify(qr.utf8), qr);

  console.log('\n=== 公式 ===');
  const formula=await ev(w,`(function(){
    var vars={'单价':'12.5','数量':'4'};
    var ctx={vars:vars,date:new Date(),labelNo:1};
    ctx.resolveVar=WL.formula.makeResolver(vars,ctx);
    return {
      calc: String(WL.formula.evalValue('=单价*数量',ctx)),
      concat: String(WL.formula.evalValue('=CONCAT("NO-",PAD(1,4))',ctx)),
      cond: String(WL.formula.evalValue('=IF(数量>10,"多","少")',ctx))
    };
  })()`);
  chk('公式运算', formula.calc==='50', formula);
  chk('公式文本函数', formula.concat==='NO-0001', formula);
  chk('公式条件', formula.cond==='少', formula);

  console.log('\n=== 打印（浏览器） ===');
  const printPrep=await ev(w,`(function(){
    WL.editor.load(WL.builtins.create('price-tag'));
    var root=document.getElementById('print-root')||(function(){
      var d=document.createElement('div'); d.id='print-root'; document.body.appendChild(d); return d;
    })();
    root.innerHTML='';
    root.appendChild(WL.print.buildPrintPages({labels:3,copies:1,startSeq:1,cutMarks:true}));
    WL.print.applyPageRule();
    var pages=root.querySelectorAll('.print-page').length;
    var style=document.getElementById('weblabel-page-rule');
    var rule=style?style.textContent:'';
    return { pages: pages, pageRule: rule.indexOf('@page')>=0, size: rule.match(/size:\s*([^;]+)/)?.[1] };
  })()`);
  chk('打印页生成 3 页', printPrep.pages===3, printPrep);
  chk('@page 尺寸规则已设置', printPrep.pageRule, printPrep.size);

  console.log('\n=== PDF 导出（纯前端） ===');
  const pdf=await ev(w,`(async function(){
    var blob=await WL.print.buildPdfBlob({labels:2,startSeq:1,dpi:150});
    var head=await blob.slice(0,8).text();
    return { size: blob.size, type: blob.type, head: head };
  })()`);
  chk('生成 PDF', pdf.size>15000 && pdf.head.indexOf('%PDF')===0, {size:pdf.size, head:pdf.head});

  console.log('\n=== 导出/导入 JSON ===');
  const io=await ev(w,`(function(){
    var tpl={app:'WebLabel',name:'导入测试',doc:WL.builtins.create('bin')};
    tpl.doc.name='导入测试';
    return { canBlob: new Blob([JSON.stringify(tpl)]).size>100,
             dl: typeof WL.util.downloadBlob==='function' };
  })()`);
  chk('Blob 导出可用', io.canBlob && io.dl, io);

  console.log('\n=== 数据持久化（刷新后仍在） ===');
  await send(w,'Page.reload');
  await sleep(3000);
  const afterReload=await ev(w,`(async function(){
    var rows=await WL.store.list();
    var draft=await WL.store.getDraft();
    return { templates: rows.length, names: rows.map(r=>r.name),
             hasDraft: !!(draft&&draft.doc),
             docLoaded: !!(WL.editor.doc && WL.editor.doc.elements.length) };
  })()`);
  chk('刷新后模板仍在', afterReload.templates>0, afterReload);
  chk('刷新后自动恢复上次设计', afterReload.hasDraft, afterReload);

  console.log('\n=== 清理测试数据 ===');
  await ev(w,`(async function(){
    await WL.store.remove('file测试模板');
    return true;
  })()`);
  await sleep(400);
  const cleaned=await ev(w,`(async function(){ var r=await WL.store.list(); return r.map(x=>x.name); })()`);
  chk('测试模板已删除', cleaned.indexOf('file测试模板')<0, cleaned);

  await shot(w,'02-final');

  console.log('\n=== 运行时错误 ===');
  chk('全程无 JS 异常', errors.length===0, errors.slice(0,5));

  console.log('\n'+(fail?fail+' FAILED':'ALL '+pass+' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
