// WebLabel 语法检查（无第三方依赖）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const dir = path.join(ROOT, 'js');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const out = [];
let bad = 0;

for (const f of files) {
  const full = path.join(dir, f);
  const code = fs.readFileSync(full, 'utf8');
  try {
    new vm.Script(code, { filename: f });
    out.push('OK   ' + f);
  } catch (e) {
    bad++;
    out.push('FAIL ' + f + ' :: ' + e.message);
  }
}

// vendor 单独检查
const vendorDir = path.join(dir, 'vendor');
if (fs.existsSync(vendorDir)) {
  for (const f of fs.readdirSync(vendorDir).filter(f => f.endsWith('.js'))) {
    try {
      new vm.Script(fs.readFileSync(path.join(vendorDir, f), 'utf8'), { filename: f });
      out.push('OK   vendor/' + f);
    } catch (e) {
      bad++;
      out.push('FAIL vendor/' + f + ' :: ' + e.message);
    }
  }
}

// HTML 资源引用检查
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const s of scripts) {
  const p = path.join(ROOT, s);
  out.push((fs.existsSync(p) ? 'OK   ' : 'MISS ') + 'script ' + s);
  if (!fs.existsSync(p)) bad++;
}
const links = [...html.matchAll(/<link[^>]+href="([^"]+)"/g)]
  .map(m => m[1]).filter(h => !h.startsWith('data:'));
for (const l of links) {
  const p = path.join(ROOT, l);
  out.push((fs.existsSync(p) ? 'OK   ' : 'MISS ') + 'link   ' + l);
  if (!fs.existsSync(p)) bad++;
}

// 检查是否还有残留的服务端调用
for (const f of files) {
  const code = fs.readFileSync(path.join(dir, f), 'utf8');
  if (/\/api\/|fetch\(/.test(code)) {
    out.push('WARN ' + f + ' 仍含 /api/ 或 fetch 调用');
  }
}

out.push('---');
out.push(bad === 0 ? 'ALL GOOD' : (bad + ' problem(s)'));
fs.writeFileSync(path.join(ROOT, 'tools', 'syntax-check.log'), out.join('\n'), 'utf8');
console.log(out.join('\n'));
