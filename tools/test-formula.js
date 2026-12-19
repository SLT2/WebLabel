/* 公式引擎测试：覆盖四则运算、比较、文本连接、函数、变量引用、错误处理 */
const http=require('http'),WebSocket=require('ws'),path=require('path');
function j(u){return new Promise((s,r)=>{http.get(u,x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>{try{s(JSON.parse(d))}catch(e){s(d)}})}).on('error',r)})}
async function ws(){const l=await j('http://127.0.0.1:9333/json/list');const p=l.find(t=>t.type==='page');return new Promise((s,r)=>{const w=new WebSocket(p.webSocketDebuggerUrl,{maxPayload:8e7});w.on('open',()=>s(w));w.on('error',r)})}
let id=0;
function send(w,m,p){return new Promise((s,r)=>{const i=++id;const h=raw=>{const o=JSON.parse(raw);if(o.id===i){w.off('message',h);o.error?r(new Error(JSON.stringify(o.error))):s(o.result)}};w.on('message',h);w.send(JSON.stringify({id:i,method:m,params:p||{}}))})}
async function ev(w,e){const r=await send(w,'Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)return {__err:(r.exceptionDetails.exception?r.exceptionDetails.exception.description:r.exceptionDetails.text)};return r.result.value}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const w=await ws();
  await send(w,'Runtime.enable');await send(w,'Page.navigate',{url:'file:///'+path.resolve(__dirname,'..','index.html').replace(/\\/g,'/')+''});await sleep(2500);

  const cases = [
    // [公式, 期望值(字符串), 说明]
    ['1+2*3', '7', '运算优先级'],
    ['(1+2)*3', '9', '括号'],
    ['10/4', '2.5', '除法'],
    ['2^10', '1024', '乘方'],
    ['10%3', '1', '取余'],
    ['-5+3', '-2', '一元负号'],
    ['1.5*2', '3', '小数'],
    ['"ABC"&"123"', 'ABC123', '文本连接'],
    ['"单价："&1.5', '单价：1.5', '文本+数字'],
    ['1=1', 'true', '相等'],
    ['1<>2', 'true', '不等'],
    ['3>2', 'true', '大于'],
    ['2>=2', 'true', '大于等于'],
    ['"a"="A"', 'false', '文本大小写敏感'],
    ['IF(1>0,"是","否")', '是', 'IF'],
    ['IF(0,"是","否")', '否', 'IF 假分支'],
    ['AND(1,1,0)', 'false', 'AND'],
    ['OR(0,0,1)', 'true', 'OR'],
    ['NOT(0)', 'true', 'NOT'],
    ['ABS(-3.5)', '3.5', 'ABS'],
    ['ROUND(2.345,2)', '2.35', 'ROUND'],
    ['ROUND(2.344,2)', '2.34', 'ROUND 向下'],
    ['ROUNDUP(2.341,2)', '2.35', 'ROUNDUP'],
    ['ROUNDDOWN(2.349,2)', '2.34', 'ROUNDDOWN'],
    ['INT(3.9)', '3', 'INT'],
    ['MOD(10,3)', '1', 'MOD'],
    ['MAX(1,5,3)', '5', 'MAX'],
    ['MIN(1,5,3)', '1', 'MIN'],
    ['SUM(1,2,3)', '6', 'SUM'],
    ['LEN("标签")', '2', 'LEN'],
    ['LEFT("ABCDE",2)', 'AB', 'LEFT'],
    ['RIGHT("ABCDE",2)', 'DE', 'RIGHT'],
    ['MID("ABCDE",2,3)', 'BCD', 'MID'],
    ['UPPER("abc")', 'ABC', 'UPPER'],
    ['LOWER("ABC")', 'abc', 'LOWER'],
    ['CONCAT("A","B",1)', 'AB1', 'CONCAT'],
    ['PAD(7,3)', '007', 'PAD 补零'],
    ['PAD("7",4,"*")', '***7', 'PAD 自定义填充'],
    ['TEXT(1234.5,"0.00")', '1234.50', 'TEXT 数字格式'],
    ['TEXT(1234567,"#,##0")', '1,234,567', 'TEXT 千分位'],
    ['FIXED(3.14159,2)', '3.14', 'FIXED'],
    ['IFERROR("", "空")', '空', 'IFERROR'],
    // 变量引用
    ['单价*数量', '30', '变量引用'],
    ['单价*1.13', '11.3', '变量+常量'],
    ['[单价] * 2', '20', '方括号引用'],
    ['IF(数量>10,"多","少")', '少', '变量比较'],
    ['CONCAT("NO-", PAD(序号,3))', 'NO-007', '变量参与文本'],
    ['省份 & 城市', '广东深圳', '中文变量连接'],
    // 嵌套
    ['ROUND(单价*(1+0.13),1)', '11.3', '嵌套运算'],
    ['IF(单价>5, ROUND(单价*1.2,1), 单价)', '12', 'IF 嵌套'],
    // 错误
    ['1/0', '__ERROR__', '除零报错'],
    ['foo+1', '__ERROR__', '未定义变量报错'],
    ['1+', '__ERROR__', '语法错误'],
    ['NOSUCHFUNC(1)', '__ERROR__', '未知函数'],
  ];

  const vars = { 单价: '10', 数量: '3', 序号: '7', 省份: '广东', 城市: '深圳' };
  const result = await ev(w, `(function(cases, vars){
    var out = [];
    cases.forEach(function(c){
      var expr = c[0], expect = c[1];
      var ctx = { vars: vars, date:new Date(), labelNo:7, depth:0 };
      ctx.resolveVar = WL.formula.makeResolver(vars, ctx);
      var got, err=null;
      try { got = String(WL.formula.evalValue('=' + expr, ctx)); }
      catch(e){ err = e.message; got = '__ERROR__'; }
      out.push({ expr:expr, expect:expect, got:got, err:err,
                 pass: got === expect });
    });
    return out;
  })(${JSON.stringify(cases)}, ${JSON.stringify(vars)})`);

  let fail = 0;
  result.forEach(function(r){
    if(!r.pass){ fail++; console.log('FAIL  ' + r.expr + '  期望=' + r.expect + '  实际=' + r.got + (r.err?('  错误='+r.err):'')); }
    else console.log('PASS  ' + r.expr.padEnd(34) + ' = ' + r.got);
  });
  console.log('\n' + (fail ? fail + '/' + result.length + ' FAILED' : 'ALL ' + result.length + ' PASSED'));
  w.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('ERR',e.message);process.exit(2)});
