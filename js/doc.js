/* ==========================================================================
   WebLabel · 文档模型
   ========================================================================== */
(function (WL) {
  'use strict';

  var VERSION = 4;

  var FONT_STACK = {
    sans: '"Microsoft YaHei", "PingFang SC", "Helvetica Neue", Arial, sans-serif',
    serif: '"Songti SC", SimSun, "Times New Roman", serif',
    mono: 'Consolas, "Courier New", ui-monospace, monospace',
    hei: '"Microsoft YaHei", "PingFang SC", Arial, sans-serif',
    kai: 'KaiTi, "Kaiti SC", STKaiti, serif'
  };

  var FONTS = [
    { id: 'hei', name: '黑体 / 微软雅黑（推荐）', stack: FONT_STACK.hei },
    { id: 'serif', name: '宋体', stack: FONT_STACK.serif },
    { id: 'kai', name: '楷体', stack: FONT_STACK.kai },
    { id: 'sans', name: 'Arial / Helvetica', stack: FONT_STACK.sans },
    { id: 'mono', name: '等宽（Consolas）', stack: FONT_STACK.mono }
  ];

  function fontStack(id) {
    for (var i = 0; i < FONTS.length; i++) if (FONTS[i].id === id) return FONTS[i].stack;
    return FONT_STACK.hei;
  }

  /* 表格单元格初始值：第一行当表头，其余留空 ---------------------------- */
  function tableCells(rows, cols) {
    rows = Math.max(1, Math.round(rows || 1));
    cols = Math.max(1, Math.round(cols || 1));
    var out = [];
    for (var r = 0; r < rows; r++) {
      var line = [];
      for (var c = 0; c < cols; c++) line.push(r === 0 ? '列 ' + (c + 1) : '');
      out.push(line);
    }
    return out;
  }

  /* 保证 cells 是 rows × cols 的二维字符串数组（就地修改并返回） ---------- */
  function normalizeTable(el) {
    if (!el || el.type !== 'table') return el;
    var rows = Math.max(1, Math.round(el.rows || 1));
    var cols = Math.max(1, Math.round(el.cols || 1));
    el.rows = rows; el.cols = cols;
    var src = Array.isArray(el.cells) ? el.cells : [];
    var out = [];
    for (var r = 0; r < rows; r++) {
      var line = [];
      var srow = Array.isArray(src[r]) ? src[r] : [];
      for (var c = 0; c < cols; c++) {
        var v = srow[c];
        line.push(v === undefined || v === null ? '' : String(v));
      }
      out.push(line);
    }
    el.cells = out;
    return el;
  }

  /* ------------------------------------------------------------------ */
  function elementDefaults(type) {
    var base = {
      id: WL.util.uid(type),
      type: type,
      name: '',
      x: 5, y: 5, w: 40, h: 10,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true
    };
    switch (type) {
      case 'text':
        return Object.assign(base, {
          w: 50, h: 10,
          text: '双击编辑文字',
          font: 'hei',
          fontSize: 4,          // 单位 mm（最终渲染按 mm 计算，保证打印精度）
          weight: 'normal',
          italic: false,
          underline: false,
          color: '#111111',
          align: 'left',
          valign: 'middle',
          lineHeight: 1.25,
          letterSpacing: 0,
          wrap: true,
          autoFit: true,
          bgColor: 'transparent',
          padding: 0,
          runs: null            // 局部富文本：null = 整段同一字号；数组 = 分段样式
        });
      case 'barcode':
        return Object.assign(base, {
          w: 45, h: 16,
          text: 'WL-2026-0001',
          format: 'CODE128',
          showText: true,
          textSize: 3.2,
          textFont: 'mono',
          quiet: 2,             // 静区，单位：模块
          color: '#111111',
          background: '#ffffff',
          narrow: 2,            // 窄条宽度（px，越大越宽）
          displayValue: ''
        });
      case 'qr':
        return Object.assign(base, {
          w: 30, h: 30,
          text: 'https://example.com',
          ecLevel: 'M',
          quiet: 2,             // 静区，单位：模块
          color: '#111111',
          background: '#ffffff',
          logo: false
        });
      case 'rect':
        return Object.assign(base, {
          w: 40, h: 20,
          fill: 'transparent',
          stroke: '#111111',
          strokeWidth: 0.4,
          radius: 1,
          dash: 'solid'
        });
      case 'ellipse':
        return Object.assign(base, {
          w: 25, h: 25,
          fill: 'transparent',
          stroke: '#111111',
          strokeWidth: 0.4,
          dash: 'solid'
        });
      case 'line':
        return Object.assign(base, {
          w: 40, h: 0,
          stroke: '#111111',
          strokeWidth: 0.4,
          dash: 'solid'
        });
      case 'image':
        return Object.assign(base, {
          w: 30, h: 30,
          src: '',
          fit: 'contain',
          radius: 0,
          keepRatio: true
        });
      case 'barcode-text':
        return Object.assign(base, {
          w: 45, h: 6,
          text: 'PRODUCT NAME',
          font: 'hei',
          fontSize: 3.5,
          weight: 'bold',
          italic: false,
          underline: false,
          color: '#111111',
          align: 'center',
          valign: 'middle',
          lineHeight: 1.2,
          letterSpacing: 0,
          wrap: false,
          autoFit: true,
          bgColor: 'transparent',
          padding: 0
        });
      case 'table':
        return Object.assign(base, {
          w: 60, h: 30,
          rows: 3, cols: 4,
          cells: tableCells(3, 4),
          header: true,          // 首行按表头样式渲染
          font: 'hei',
          fontSize: 3,
          weight: 'normal',
          color: '#111111',
          headerColor: '#111111',
          align: 'left',
          valign: 'middle',
          lineHeight: 1.2,
          padding: 1.2,          // 单元格内边距，单位 mm
          wrap: true,
          borderColor: '#111111',
          borderWidth: 0.3,
          innerBorder: true,     // 是否画单元格之间的内框线
          bgColor: 'transparent',
          headerBgColor: 'transparent',
          oddBgColor: 'transparent',  // 隔行底色
          bindData: false,       // 绑定数据表：按选中行逐行填充
          bindStartCol: 0
        });
      default:
        return base;
    }
  }

  function newDoc(opts) {
    opts = opts || {};
    var size = opts.size || WL.paper.find('100 × 80');
    var direction = opts.direction || WL.paper.defaultDirection(size);
    var dims = WL.paper.orient(size, direction);
    return {
      version: VERSION,
      id: WL.util.uid('doc'),
      name: opts.name || '未命名模板',
      note: '',
      paperName: size.name,
      paperWidth: size.width,
      paperHeight: size.height,
      direction: direction,
      layout: 'single',            // single = 一张标签一页；sheet = 整版平铺
      label: {
        width: opts.labelWidth || dims.width,
        height: opts.labelHeight || dims.height
      },
      sheet: {
        cols: 0, rows: 0,          // 0 = 自动
        gapX: 2, gapY: 2,
        marginTop: 8, marginLeft: 8
      },
      bleed: 0,
      background: '#ffffff',
      grid: { show: true, snap: false, size: 1, step: 0.5 },
      guides: { v: [], h: [] },
      variables: { company: '公司名称', product: '产品名称' },
      elements: [],
      createdAt: new Date().toISOString(),
      savedAt: null
    };
  }

  /* 文档排版：计算每页可放多少张，以及起始位置 ------------------------- */
  function sheetLayout(doc) {
    var page = WL.paper.orient(
      { width: doc.paperWidth, height: doc.paperHeight }, doc.direction);
    var lw = doc.label.width, lh = doc.label.height;
    var sh = doc.sheet || {};
    var gapX = Math.max(0, sh.gapX || 0);
    var gapY = Math.max(0, sh.gapY || 0);
    var mx = Math.max(0, sh.marginLeft || 0);
    var my = Math.max(0, sh.marginTop || 0);

    if (doc.layout !== 'sheet') {
      // 单页模式：标签居中在纸张上（若标签 == 纸张则正好铺满）
      return {
        cols: 1, rows: 1, labelW: lw, labelH: lh, gapX: 0, gapY: 0,
        pageW: page.width, pageH: page.height,
        startX: Math.max(0, (page.width - lw) / 2),
        startY: Math.max(0, (page.height - lh) / 2),
        fitW: lw, fitH: lh,
        overflow: lw > page.width + 0.01 || lh > page.height + 0.01,
        count: 1
      };
    }

    var usableW = Math.max(0, page.width - mx * 2);
    var usableH = Math.max(0, page.height - my * 2);
    var cols = sh.cols > 0 ? Math.min(sh.cols, 60)
      : Math.max(1, Math.floor((usableW + gapX) / (lw + gapX)));
    var rows = sh.rows > 0 ? Math.min(sh.rows, 80)
      : Math.max(1, Math.floor((usableH + gapY) / (lh + gapY)));

    var totalW = cols * lw + (cols - 1) * gapX;
    var totalH = rows * lh + (rows - 1) * gapY;
    // 平铺块整体居中（但不超过页边距）
    var startX = mx + Math.max(0, (usableW - totalW) / 2);
    var startY = my + Math.max(0, (usableH - totalH) / 2);

    return {
      cols: cols, rows: rows, labelW: lw, labelH: lh, gapX: gapX, gapY: gapY,
      pageW: page.width, pageH: page.height,
      startX: startX, startY: startY,
      fitW: Math.min(lw, usableW), fitH: Math.min(lh, usableH),
      overflow: lw > usableW + 0.01 || lh > usableH + 0.01,
      // 手动指定行列后，整块可能超出纸张（自动计算不会），单独标记出来
      overflowSheet: totalW > usableW + 0.01 || totalH > usableH + 0.01,
      overW: Math.max(0, totalW - usableW),
      overH: Math.max(0, totalH - usableH),
      count: cols * rows,
      totalW: totalW, totalH: totalH
    };
  }

  /* 变量替换 ---------------------------------------------------------- */
  function pad(n, width) {
    var s = String(n);
    while (s.length < width) s = '0' + s;
    return s;
  }

  function formatDate(d, fmt) {
    var map = {
      YYYY: d.getFullYear(),
      MM: pad(d.getMonth() + 1, 2),
      DD: pad(d.getDate(), 2),
      HH: pad(d.getHours(), 2),
      mm: pad(d.getMinutes(), 2),
      SS: pad(d.getSeconds(), 2)
    };
    return fmt.replace(/YYYY|MM|DD|HH|mm|SS/g, function (m) { return map[m]; });
  }

  /**
   * 解析内容里的占位符
   * {{name}}                    普通变量
   * {{date}} {{time}} {{datetime}}   当前时间
   * {{yyyy}} {{yy}} {{MM}} {{M}} {{dd}} {{d}}   年 / 月 / 日（补零 / 不补零）
   * {{HH}} {{H}} {{mm}} {{ss}}        时 / 分 / 秒
   * {{week}} {{weekday}}        第几周 / 星期几
   * {{seq}}                     当前标签序号（从打印时的「起始序号」算起）
   * {{seq:4}}                   同上，补零到 4 位 → 0001
   * {{seq:1000:4}}              指定起始值 1000 并补零到 4 位（高级用法）
   * {{uuid}}                    随机短码
   * {{count}}                   本次打印中的第几张（从 1 起）
   */
  var WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六'];

  function weekOfYear(d) {
    var start = new Date(d.getFullYear(), 0, 1);
    var days = Math.floor((d - start) / 86400000) + 1;
    return Math.ceil((days + start.getDay()) / 7);
  }

  function resolve(text, ctx) {
    if (typeof text !== 'string' || text.indexOf('{{') < 0) return text;
    ctx = ctx || {};
    var vars = ctx.vars || {};
    var d = ctx.date || new Date();
    var labelNo = ctx.labelNo !== undefined ? ctx.labelNo : (ctx.index || 0) + 1;

    /* 变量值可能是公式（以 = 开头），统一用公式引擎求值 */
    var formulaCtx = {
      vars: vars,
      date: d,
      labelNo: labelNo,
      index: (ctx.index || 0),
      depth: 0
    };
    formulaCtx.resolveVar = WL.formula.makeResolver(vars, formulaCtx);

    function varValue(key) {
      if (!Object.prototype.hasOwnProperty.call(vars, key)) return undefined;
      var raw = vars[key];
      if (typeof raw === 'string' && /^\s*=/.test(raw)) {
        try {
          return WL.formula.evalValue(raw, formulaCtx);
        } catch (e) {
          var msg = (e && e.message) ? e.message : '公式错误';
          // 栈溢出这类底层报错转成人话
          if (/call stack|recursion|too much/i.test(msg)) {
            msg = '公式循环引用';
          }
          return '#' + msg;
        }
      }
      return raw;
    }

    return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (full, expr) {
      var parts = expr.split(':');
      var key = parts[0].trim();

      if (key === 'seq' || key === 'n' || key === '序号' || key === 'number') {
        var start = 1, padWidth = 0;
        if (parts.length >= 3) {
          // {{seq:起始值:位数}}
          if (/^-?\d+$/.test(parts[1])) start = parseInt(parts[1], 10);
          if (/^\d+$/.test(parts[2])) padWidth = parseInt(parts[2], 10);
          var vStart = start + (labelNo - 1);
          return padWidth ? pad(vStart, padWidth) : String(vStart);
        }
        if (parts.length === 2 && /^\d+$/.test(parts[1])) {
          // {{seq:位数}} —— 补零
          padWidth = parseInt(parts[1], 10);
          return padWidth ? pad(labelNo, padWidth) : String(labelNo);
        }
        return String(labelNo);
      }

      /* ---- 日期 / 时间 ---- */
      if (key === 'date' || key === '日期') return formatDate(d, 'YYYY-MM-DD');
      if (key === 'time' || key === '时间') return formatDate(d, 'HH:mm');
      if (key === 'datetime' || key === '日期时间') return formatDate(d, 'YYYY-MM-DD HH:mm');
      if (key === 'yyyy' || key === 'year' || key === '年') return String(d.getFullYear());
      if (key === 'yy') return String(d.getFullYear()).slice(-2);
      if (key === 'MM' || key === 'month' || key === '月') return pad(d.getMonth() + 1, 2);
      if (key === 'M') return String(d.getMonth() + 1);
      if (key === 'dd' || key === 'day' || key === '日') return pad(d.getDate(), 2);
      if (key === 'd') return String(d.getDate());
      if (key === 'HH' || key === 'hour' || key === '时') return pad(d.getHours(), 2);
      if (key === 'H') return String(d.getHours());
      if (key === 'mm' || key === 'minute' || key === '分') return pad(d.getMinutes(), 2);
      if (key === 'ss' || key === 'second' || key === '秒') return pad(d.getSeconds(), 2);
      if (key === 'week' || key === '周') return String(weekOfYear(d));
      if (key === 'weekday' || key === '星期') return '星期' + WEEKDAY_CN[d.getDay()];
      if (key === 'ts' || key === 'timestamp') return String(Math.floor(d.getTime() / 1000));

      if (key === 'count' || key === 'i') return String((ctx.index || 0) + 1);
      if (key === 'uuid') {
        return Math.random().toString(36).slice(2, 8).toUpperCase();
      }
      if (Object.prototype.hasOwnProperty.call(vars, key)) {
        var val = varValue(key);
        return (val === null || val === undefined) ? '' : String(val);
      }
      return full;  // 未知变量原样保留，方便排查
    });
  }

  /* 校验 / 迁移旧模板 -------------------------------------------------- */
  function migrate(raw) {
    var doc = raw || {};
    if (!doc.version) doc.version = VERSION;
    // 兼容：老模板可能是裸 doc
    if (!doc.elements && raw && raw.doc) doc = raw.doc;

    var paper = WL.paper.find(doc.paperName);
    if (!paper) {
      paper = WL.paper.find(WL.paper.match(doc.paperWidth || 100, doc.paperHeight || 80)) ||
        { name: '自定义', width: doc.paperWidth || 100, height: doc.paperHeight || 80 };
    }
    doc.paperName = doc.paperName || paper.name;
    doc.paperWidth = doc.paperWidth || paper.width;
    doc.paperHeight = doc.paperHeight || paper.height;
    doc.direction = doc.direction === 'portrait' ? 'portrait' : 'landscape';
    doc.layout = doc.layout === 'sheet' ? 'sheet' : 'single';
    doc.label = doc.label || {};
    var dims = WL.paper.orient({ width: doc.paperWidth, height: doc.paperHeight }, doc.direction);
    if (!doc.label.width) doc.label.width = dims.width;
    if (!doc.label.height) doc.label.height = dims.height;
    doc.sheet = Object.assign({ cols: 0, rows: 0, gapX: 2, gapY: 2, marginTop: 8, marginLeft: 8 }, doc.sheet || {});
    doc.grid = Object.assign({ show: true, snap: false, size: 1, step: 0.5 }, doc.grid || {});
    doc.guides = doc.guides || { v: [], h: [] };
    doc.variables = doc.variables || {};
    doc.background = doc.background || '#ffffff';
    doc.bleed = doc.bleed || 0;
    doc.elements = (doc.elements || []).map(function (el) {
      var base = elementDefaults(el.type);
      var merged = Object.assign({}, base, el);
      merged.id = el.id || base.id;
      merged.rotation = el.rotation || 0;
      merged.opacity = (el.opacity === undefined) ? 1 : el.opacity;
      merged.locked = !!el.locked;
      merged.visible = el.visible !== false;
      if (merged.type === 'table') normalizeTable(merged);
      if (merged.type !== 'text' && merged.type !== 'barcode-text') merged.runs = null;
      else if (merged.runs && !Array.isArray(merged.runs)) merged.runs = null;
      return merged;
    });
    return doc;
  }

  WL.doc = {
    VERSION: VERSION,
    FONTS: FONTS,
    fontStack: fontStack,
    elementDefaults: elementDefaults,
    tableCells: tableCells,
    normalizeTable: normalizeTable,
    newDoc: newDoc,
    sheetLayout: sheetLayout,
    resolve: resolve,
    migrate: migrate,
    formatDate: formatDate
  };
})(window.WL = window.WL || {});
