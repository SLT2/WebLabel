const http=require('http'),WebSocket=require('ws'),path=require('path');
function j(u){return new Promise((s,r)=>{http.get(u,x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>s(JSON.parse(d)))}).on('error',r)})}
async function ws(){const l=await j('http://127.0.0.1:9333/json/list');const p=l.find(t=>t.type==='page');return new Promise((s,r)=>{const w=new WebSocket(p.webSocketDebuggerUrl,{maxPayload:8e7});w.on('open',()=>s(w));w.on('error',r)})}
let id=0;
function send(w,m,p){return new Promise((s,r)=>{const i=++id;const h=raw=>{const o=JSON.parse(raw);if(o.id===i){w.off('message',h);o.error?r(new Error(JSON.stringify(o.error))):s(o.result)}};w.on('message',h);w.send(JSON.stringify({id:i,method:m,params:p||{}}))})}
async function ev(w,e){const r=await send(w,'Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?r.exceptionDetails.exception.description:r.exceptionDetails.text);return r.result.value}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const w=await ws();
  await send(w,'Runtime.enable');await send(w,'Page.navigate',{url:'file:///'+path.resolve(__dirname,'..','index.html').replace(/\\/g,'/')+''});
  await sleep(2500);
  const out = await ev(w, `(function(){
    var cases = [
      ['CODE128','WL-2026-0001',123], ['CODE128A','ABC123',100], ['CODE128B','Abc-123',100],
      ['CODE128C','123456',100], ['EAN13','6901234567892',95], ['EAN8','1234567',67],
      ['UPC','123456789012',95], ['UPCE','012345',50], ['ITF14','9876543210987',135],
      ['ITF','12345678',81], ['CODE39','ABC-123',100], 
      ['MSI','123456',80], ['pharmacode','1234',40], ['codabar','A1234A',60]
    ];
    var res = [];
    cases.forEach(function(c){
      var r = WL.barcode.svg(c[1], c[0], {});
      // 有效性检查：data 中 0/1 都要有，且至少 3 次明暗交替
      var trans = 0, prev = null;
      if (r.ok) {
        var svg = r.svg;
        var vb = svg.match(/viewBox="0 0 (\\d+) /);
        var d = svg.match(/ d="([^"]*)"/);
        // 从 path 反推：统计 M 命令数量 = 黑条段数
        var bars = d ? (d[1].match(/M/g)||[]).length : 0;
        res.push({ fmt:c[0], ok:true, modules: vb?+vb[1]:0, bars:bars, expected:c[2], pass: bars>3 && (vb?+vb[1]:0)>=c[2]*0.5 });
      } else {
        res.push({ fmt:c[0], ok:false, err:r.error, pass:false });
      }
    });
    return res;
  })()`);
  let bad=0;
  out.forEach(function(o){
    var line = (o.pass?'PASS ':'FAIL ') + o.fmt.padEnd(12) + ' modules=' + (o.modules||0) + ' bars=' + (o.bars||0) + (o.err?(' err='+o.err):'');
    if(!o.pass) bad++;
    console.log(line);
  });
  console.log(bad? bad+' FAILED':'ALL FORMATS OK');
  w.close();process.exit(bad?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
