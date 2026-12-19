/* 真实扫码验证：把 WebLabel 生成的二维码画到 canvas，用 jsQR 解码，核对扫出来的文字 */
const http=require('http'),WebSocket=require('ws'),fs=require('fs'),path=require('path');
function j(u){return new Promise((s,r)=>{http.get(u,x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>{try{s(JSON.parse(d))}catch(e){s(d)}})}).on('error',r)})}
async function ws(){const l=await j('http://127.0.0.1:9333/json/list');const p=l.find(t=>t.type==='page');return new Promise((s,r)=>{const w=new WebSocket(p.webSocketDebuggerUrl,{maxPayload:8e7});w.on('open',()=>s(w));w.on('error',r)})}
let id=0;
function send(w,m,p){return new Promise((s,r)=>{const i=++id;const h=raw=>{const o=JSON.parse(raw);if(o.id===i){w.off('message',h);o.error?r(new Error(JSON.stringify(o.error))):s(o.result)}};w.on('message',h);w.send(JSON.stringify({id:i,method:m,params:p||{}}))})}
async function ev(w,e){const r=await send(w,'Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)return {__err:(r.exceptionDetails.exception?r.exceptionDetails.exception.description:r.exceptionDetails.text)};return r.result.value}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const w=await ws();
  await send(w,'Runtime.enable');await send(w,'Page.enable');
  await send(w,'Page.navigate',{url:'file:///'+path.resolve(__dirname,'..','index.html').replace(/\\/g,'/')+''});await sleep(2500);

  // 注入 jsQR 源码
  const jsqrPath = __dirname + '/jsQR.js';
  if (!fs.existsSync(jsqrPath)) {
    console.log('未找到 tools/jsQR.js，跳过真实扫码验证。');
    console.log('如需运行本测试，请下载 https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js 到 tools/jsQR.js');
    process.exit(0);
  }
  const jsqrSrc = fs.readFileSync(jsqrPath, 'utf8');
  await ev(w, jsqrSrc + '; window.jsQR_ready = true;');
  console.log('jsQR 注入:', JSON.stringify(await ev(w,`typeof jsQR`)));

  const samples = ['中文标签测试','商品名称：有机胡萝卜','你好，世界！','混合 ABC-123 中文',
                   '￥9.90 特价','https://example.com/商品?id=10086','2026年10月28日'];
  const out = await ev(w,`(function(samples){
    function decodeSvg(svgMarkup, size){
      var img = new Image();
      return new Promise(function(res){
        var blob = new Blob([svgMarkup], {type:'image/svg+xml;charset=utf-8'});
        var url = URL.createObjectURL(blob);
        img.onload = function(){
          var c = document.createElement('canvas');
          c.width = size; c.height = size;
          var ctx = c.getContext('2d');
          ctx.fillStyle='#fff'; ctx.fillRect(0,0,size,size);
          ctx.drawImage(img,0,0,size,size);
          URL.revokeObjectURL(url);
          var data = ctx.getImageData(0,0,size,size);
          var code = jsQR(data.data, size, size, {inversionAttempts:'dontInvert'});
          res(code ? code.data : null);
        };
        img.onerror = function(){ URL.revokeObjectURL(url); res('__img_error__'); };
        img.src = url;
      });
    }
    var tasks = samples.map(function(s){
      var svg = WL.render.qrSvg(s, {ecLevel:'M', quiet:4});
      return decodeSvg(svg, 420).then(function(decoded){
        return { text:s, decoded:decoded, match: decoded === s };
      });
    });
    return Promise.all(tasks);
  })(${JSON.stringify(samples)})`);

  let fail = 0;
  out.forEach(function(o){
    console.log((o.match?'PASS ':'FAIL ') + JSON.stringify(o.text) + '  ->  ' + JSON.stringify(o.decoded));
    if(!o.match) fail++;
  });
  console.log(fail ? (fail+' FAILED') : 'ALL '+out.length+' 扫码一致（真实解码）');
  w.close();process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
