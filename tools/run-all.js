/* 统一测试运行器：每个套件前重启浏览器，避免 CDP 竞争导致挂起
   用法：node tools/run-all.js [套件名...]
*/
const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const EDGE = EDGE_CANDIDATES.find(p => fs.existsSync(p));
const CDP_PORT = 9333;

/* 测试脚本需要 ws 模块。优先用本机已有的 node_modules，
   找不到就用当前进程的 NODE_PATH / 全局安装位置。 */
function resolveNodePath() {
  const candidates = [
    process.env.NODE_PATH,
    path.join(path.dirname(NODE), 'node_modules'),
    path.join(path.dirname(path.dirname(NODE)), 'node_modules'),
    'C:\\Users\\Administrator\\.dsh\\dsh-runtimes\\dsh-next-primary-runtime\\dependencies\\node\\node_modules',
    'F:\\DSH\\DSH Desktop\\resources\\app\\node_modules'
  ].filter(Boolean);
  for (const dir of candidates) {
    if (dir && fs.existsSync(path.join(dir, 'ws'))) return dir;
  }
  return '';
}
const NODE_MODULES = resolveNodePath();

const SUITES = [
  { name: '语法检查', file: 'syntax-check.js', expect: /ALL GOOD/, noBrowser: true },
  { name: 'file:// 端到端', file: 'test-file-mode.js', expect: /ALL 24 PASSED/ },
  { name: '条码格式', file: 'test-barcode.js', expect: /ALL FORMATS OK/ },
  { name: '公式引擎', file: 'test-formula.js', expect: /ALL 54 PASSED/ },
  { name: '数据功能', file: 'test-data.js', expect: /ALL 23 PASSED/ },
  { name: '移动端', file: 'test-mobile.js', expect: /ALL 30 PASSED/ },
  { name: '增强功能', file: 'test-enhance.js', expect: /ALL 22 PASSED/ },
  { name: '表格形贴+全屏', file: 'test-table2.js', expect: /ALL 23 PASSED/ },
  { name: '旋转控制柄', file: 'test-rotate.js', expect: /ALL 22 PASSED/ },
  { name: 'V3 新功能', file: 'test-v3.js', expect: /ALL V3 FEATURES OK/ },
  { name: 'V3 属性面板', file: 'test-v3-panels.js', expect: /ALL PANELS OK/ },
  { name: 'V3 数据选行', file: 'test-v3-data.js', expect: /ALL DATA OK/ },
  { name: 'V3.1 选区直改', file: 'test-v31.js', expect: /ALL V31 OK/ }
];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function killAll() {
  try { execSync('taskkill /F /IM msedge.exe /T', { stdio: 'ignore' }); } catch (e) { }
}

function startBrowser() {
  return new Promise((resolve, reject) => {
    const profile = path.join(ROOT, '..', '_cdp_run');
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { }
    const child = spawn(EDGE, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--remote-debugging-port=' + CDP_PORT,
      '--user-data-dir=' + profile,
      'about:blank'
    ], { detached: true, stdio: 'ignore' });
    child.unref();

    const started = Date.now();
    (function poll() {
      http_get(`http://127.0.0.1:${CDP_PORT}/json/list`).then(() => resolve(child))
        .catch(() => {
          if (Date.now() - started > 20000) reject(new Error('浏览器启动超时'));
          else setTimeout(poll, 400);
        });
    })();
  });
}

function http_get(url) {
  return new Promise((resolve, reject) => {
    require('http').get(url, res => { res.resume(); resolve(); }).on('error', reject);
  });
}

function runSuite(suite) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(NODE, [path.join(__dirname, suite.file)], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        NODE_PATH: NODE_MODULES || process.env.NODE_PATH || ''
      })
    });
    let out = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch (e) { }
      resolve({ ok: false, out: out + '\n[TIMEOUT]', ms: Date.now() - started });
    }, 100000);

    child.stdout.on('data', d => { out += d.toString(); });
    child.stderr.on('data', d => { out += d.toString(); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({
        ok: suite.expect.test(out),
        out: out,
        code: code,
        ms: Date.now() - started
      });
    });
  });
}

(async () => {
  const want = process.argv.slice(2);
  const list = want.length
    ? SUITES.filter(s => want.some(w => s.name.indexOf(w) >= 0 || s.file.indexOf(w) >= 0))
    : SUITES;

  const results = [];
  for (const suite of list) {
    process.stdout.write(`\n▶ ${suite.name} ... `);
    killAll();
    await sleep(1200);
    if (!suite.noBrowser) {
      await startBrowser();
      await sleep(1200);
    }
    const r = await runSuite(suite);
    results.push({ suite, r });
    console.log(r.ok ? `PASS (${(r.ms / 1000).toFixed(1)}s)` : `FAIL (${(r.ms / 1000).toFixed(1)}s)`);
    if (!r.ok) {
      const lines = r.out.split('\n').filter(l => /FAIL|ERR|TIMEOUT|{\w/.test(l));
      lines.slice(0, 20).forEach(l => console.log('    ' + l.trim()));
    }
  }

  killAll();
  const failed = results.filter(x => !x.r.ok);
  console.log('\n════════════════════════');
  results.forEach(x => console.log(`  ${x.r.ok ? '✓' : '✗'} ${x.suite.name}  ${(x.r.ms / 1000).toFixed(1)}s`));
  console.log(`\n${failed.length ? failed.length + ' FAILED' : 'ALL SUITES PASSED'}`);
  process.exit(failed.length ? 1 : 0);
})();
