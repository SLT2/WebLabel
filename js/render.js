/* ==========================================================================
   WebLabel · 元素渲染（屏幕 / 打印 / 导出共用一套逻辑）
   ==========================================================================
   所有尺寸单位：mm。渲染到屏幕时乘以 zoom（CSS px / mm）；
   渲染到打印导出时使用高分辨率画布（px / mm 自定义），保证金标准确。
   ========================================================================== */
(function (WL) {
  'use strict';

  var U = WL.util;

  /* ---------------------------------------------------------------- */
  /* 二维码                                                            */
  /* ---------------------------------------------------------------- */
  /* qrcode-generator 默认把每个字符截成低 8 位（charCodeAt & 0xff），
     中文会被截成乱码。必须在生成前切换到它自带的 UTF-8 编码器。 */
  var qrEncodingReady = false;
  function ensureQrEncoding() {
    if (qrEncodingReady) return;
    if (window.qrcode && window.qrcode.stringToBytesFuncs &&
      window.qrcode.stringToBytesFuncs['UTF-8']) {
      window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
    }
    qrEncodingReady = true;
  }

  function qrMatrix(text, ecLevel, typeNumber) {
    ensureQrEncoding();
    var qr = window.qrcode(typeNumber || 0, ecLevel || 'M');
    qr.addData(text === undefined || text === null ? '' : String(text));
    qr.make();
    return qr;
  }

  var qrCache = new Map();

  /** 生成二维码 SVG（用于屏幕与打印 CSS 渲染，矢量不失真） */
  function qrSvg(text, opts) {
    opts = opts || {};
    var key = (text || '') + '|' + (opts.ecLevel || 'M') + '|' +
      (opts.quiet === undefined ? 4 : opts.quiet) + '|' + (opts.color || '') + '|' +
      (opts.background || '');
    if (qrCache.has(key)) return qrCache.get(key);

    var qr;
    try {
      qr = qrMatrix(text, opts.ecLevel);
    } catch (e) {
      // 数据过长：降级到较低纠错等级重试
      try { qr = qrMatrix(text, 'L'); }
      catch (e2) {
        return '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
          '<rect width="100" height="100" fill="#fff5f5" stroke="#e5484d" stroke-width="2"/>' +
          '<text x="50" y="46" text-anchor="middle" font-size="10" fill="#e5484d" font-family="sans-serif">内容过长</text>' +
          '<text x="50" y="62" text-anchor="middle" font-size="8" fill="#e5484d" font-family="sans-serif">无法生成二维码</text>' +
          '</svg>';
      }
    }
    var count = qr.getModuleCount();
    var quiet = opts.quiet === undefined ? 4 : Math.max(0, opts.quiet);
    var total = count + quiet * 2;
    var fill = opts.color || '#111111';
    var bg = opts.background || '#ffffff';
    var path = '';
    for (var r = 0; r < count; r++) {
      var rowStart = -1;
      for (var c = 0; c <= count; c++) {
        var dark = c < count && qr.isDark(r, c);
        if (dark && rowStart < 0) rowStart = c;
        if (!dark && rowStart >= 0) {
          path += 'M' + (rowStart + quiet) + ',' + (r + quiet) + 'h' + (c - rowStart) + 'v1h-' +
            (c - rowStart) + 'z';
          rowStart = -1;
        }
      }
    }
    var out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total +
      '" width="100%" height="100%" shape-rendering="crispEdges" preserveAspectRatio="xMidYMid meet">' +
      '<rect width="' + total + '" height="' + total + '" fill="' + bg + '"/>' +
      '<path d="' + path + '" fill="' + fill + '"/>' +
      '</svg>';
    if (qrCache.size > 300) qrCache.clear();
    qrCache.set(key, out);
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* 条形码                                                            */
  /* ---------------------------------------------------------------- */
  var FMT_ALIAS = {
    'CODE128': 'CODE128', 'CODE128A': 'CODE128A', 'CODE128B': 'CODE128B', 'CODE128C': 'CODE128C',
    'EAN13': 'EAN13', 'EAN8': 'EAN8', 'EAN5': 'EAN5', 'EAN2': 'EAN2',
    'UPC': 'UPC', 'UPC-A': 'UPC', 'UPCA': 'UPC', 'UPC-E': 'UPCE', 'UPCE': 'UPCE',
    'ITF14': 'ITF14', 'ITF': 'ITF', 'ITF-14': 'ITF14',
    'CODE39': 'CODE39', 'CODE93': 'CODE93',
    'MSI': 'MSI', 'MSI10': 'MSI10', 'MSI11': 'MSI11', 'MSI1010': 'MSI1010', 'MSI1110': 'MSI1110',
    'pharmacode': 'pharmacode', 'PHARMACODE': 'pharmacode',
    'codabar': 'codabar', 'CODABAR': 'codabar'
  };

  var FMT_LABEL = {
    'CODE128': 'Code 128（通用，推荐）',
    'CODE128A': 'Code 128-A（数字/大写）',
    'CODE128B': 'Code 128-B（全字符）',
    'CODE128C': 'Code 128-C（纯数字对）',
    'EAN13': 'EAN-13（商品零售，12/13 位数字）',
    'EAN8': 'EAN-8（小包装，7/8 位数字）',
    'EAN5': 'EAN-5（附加码，5 位）',
    'EAN2': 'EAN-2（附加码，2 位）',
    'UPC': 'UPC-A（北美零售，11/12 位）',
    'UPCE': 'UPC-E（8 位）',
    'ITF14': 'ITF-14（外箱，13 位，自动补校验位）',
    'ITF': 'ITF（交叉二五码，偶数位数字）',
    'CODE39': 'Code 39（工业 / 资产）',
    'MSI': 'MSI',
    'MSI10': 'MSI-10',
    'MSI11': 'MSI-11',
    'MSI1010': 'MSI-1010',
    'MSI1110': 'MSI-1110',
    'pharmacode': 'Pharmacode（药品）',
    'codabar': 'Codabar（血库 / 图书馆）'
  };

  /* 各码制的输入提示（用于属性面板的错误说明） */
  var FMT_HINT = {
    'EAN13': 'EAN-13 需要 12 或 13 位数字（13 位时校验位必须正确）。',
    'EAN8': 'EAN-8 需要 7 或 8 位数字。',
    'EAN5': 'EAN-5 需要恰好 5 位数字。',
    'EAN2': 'EAN-2 需要恰好 2 位数字。',
    'UPC': 'UPC-A 需要 11 或 12 位数字。',
    'UPCE': 'UPC-E 需要 6~8 位数字。',
    'ITF14': 'ITF-14 需要 13 位数字（第 14 位校验位自动补）。',
    'ITF': 'ITF 需要偶数位数字（如 1234、123456）。',
    'CODE128C': 'Code 128-C 只能使用偶数位纯数字。',
    'pharmacode': 'Pharmacode 只接受 3~131070 的整数。',
    'codabar': 'Codabar 以 A/B/C/D 开头结尾，中间为数字（如 A1234A）。'
  };

  var FORMATS = Object.keys(FMT_LABEL).map(function (k) {
    return { id: k, name: FMT_LABEL[k] };
  });

  var barcodeCache = new Map();   // key -> 结果
  var barcodeErrs = new Map();

  /** 用 JsBarcode 的 ObjectRenderer 生成模块数据 */
  function encodeBarcode(text, format, opts) {
    opts = opts || {};
    var fmt = FMT_ALIAS[format] || format || 'CODE128';
    var key = fmt + '|' + text + '|' + (opts.ean128 ? '1' : '0');
    if (barcodeCache.has(key)) return barcodeCache.get(key);
    if (barcodeErrs.has(key)) throw barcodeErrs.get(key);
    if (!window.JsBarcode) {
      var err0 = new Error('条形码组件未加载');
      barcodeErrs.set(key, err0);
      throw err0;
    }
    try {
      var holder = {};
      window.JsBarcode(holder, text === undefined || text === null ? '' : String(text), {
        format: fmt,
        displayValue: false,
        text: '',
        margin: 0,
        background: 'transparent',
        lineColor: '#000',
        width: opts.width || 2,
        height: opts.height || 60,
        ean128: opts.ean128 !== false,
        valid: function (valid) { if (!valid) throw new Error('值不符合 ' + fmt + ' 规范'); }
      });
      var encs = holder.encodings || [];
      if (!encs.length) throw new Error('编码失败');
      // EAN-13 / UPC 等码制会被拆成多段（护线 + 左半区 + 中护线 + 右半区 + 护线），
      // 必须把每段的 data 按顺序拼接起来，只取第一段会得到 "101"。
      var data = '';
      for (var i = 0; i < encs.length; i++) {
        if (encs[i] && encs[i].data) data += encs[i].data;
      }
      if (!data) throw new Error('编码失败');
      var result = { data: data, fmt: fmt, segments: encs.length };
      barcodeCache.set(key, result);
      if (barcodeCache.size > 400) {
        var first = barcodeCache.keys().next().value;
        barcodeCache.delete(first);
      }
      return result;
    } catch (e) {
      var msg = String(e && e.message || e).replace(/^.*?:\s*/, '');
      var err = new Error(msg);
      barcodeErrs.set(key, err);
      throw err;
    }
  }

  /** 条形码 -> SVG（viewBox 单位 = 模块宽度，整体缩放填满元素） */
  function barcodeSvg(text, format, opts) {
    opts = opts || {};
    var fmt = FMT_ALIAS[format] || format || 'CODE128';

    function render(moduleData) {
      var data = moduleData;              // string of 0/1
      var width = data.length;
      var height = 20;
      var path = '';
      // 连续 1 合并成一个矩形，减少节点数
      var runStart = -1;
      for (var i = 0; i <= width; i++) {
        var on = i < width && data[i] === '1';
        if (on && runStart < 0) runStart = i;
        if (!on && runStart >= 0) {
          path += 'M' + runStart + ',0h' + (i - runStart) + 'v' + height + 'h-' +
            (i - runStart) + 'z';
          runStart = -1;
        }
      }
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height +
        '" width="100%" height="100%" preserveAspectRatio="none" shape-rendering="crispEdges">' +
        '<path d="' + path + '" fill="' + (opts.color || '#111111') + '"/></svg>';
    }

    try {
      var r = encodeBarcode(text, fmt, opts);
      return { ok: true, svg: render(r.data), fmt: r.fmt, modules: r.data.length };
    } catch (e) {
      return { ok: false, error: e.message, svg: '' };
    }
  }

  WL.barcode = {
    formats: FORMATS,
    hint: function (fmt) {
      var f = FMT_ALIAS[fmt] || fmt;
      return FMT_HINT[f] || '';
    },
    encode: encodeBarcode,
    svg: function (text, format, opts) { return barcodeSvg(text, format, opts); },
    clearCache: function () { barcodeCache.clear(); barcodeErrs.clear(); }
  };

  /* ---------------------------------------------------------------- */
  /* 元素渲染                                                          */
  /* ---------------------------------------------------------------- */
  var SHADOW_FIT = { shadow: 1 };

  function dashArray(dash, sw) {
    switch (dash) {
      case 'dashed': return (sw * 4) + ' ' + (sw * 3);
      case 'dotted': return sw + ' ' + (sw * 2);
      default: return '';
    }
  }

  /* ==================================================================
     文字排版：支持「局部字号」（富文本 runs）
     · el.runs 为空 → 与旧版完全一致：一行一个 <text>，纯字符串
     · el.runs 有值 → 同一行内按样式分组输出 <tspan>，textContent 不变
     ================================================================== */
  var CJK_RE = /[\u2E80-\u9FFF\uFF00-\uFF60\u3000-\u303F]/;

  function charWidth(ch) { return CJK_RE.test(ch) ? 1 : 0.56; }

  /* 把元素展开成「带样式的字符流」 ---------------------------------- */
  function textChars(el, resolved) {
    var full = (el.text === undefined || el.text === null) ? '' : String(el.text);
    var base = {
      fontSize: el.fontSize || 4,
      weight: el.weight || 'normal',
      italic: !!el.italic,
      underline: !!el.underline,
      color: el.color || '#111111'
    };
    var runs = Array.isArray(el.runs) ? el.runs : null;
    if (runs) {
      var joined = '';
      for (var a = 0; a < runs.length; a++) joined += (runs[a] && runs[a].text) ? runs[a].text : '';
      if (joined !== full) runs = null;   // 与 text 不同步 → 退回整段样式
    }
    var chars = [], i;
    if (!runs) {
      var plain = resolved(full);
      for (i = 0; i < plain.length; i++) chars.push({ ch: plain[i], style: base });
      return { chars: chars, base: base, rich: false };
    }
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r] || {};
      var st = {
        fontSize: run.fontSize || base.fontSize,
        weight: run.weight || base.weight,
        italic: run.italic === undefined ? base.italic : !!run.italic,
        underline: run.underline === undefined ? base.underline : !!run.underline,
        color: run.color || base.color
      };
      var t = resolved(run.text || '');
      for (var k = 0; k < t.length; k++) chars.push({ ch: t[k], style: st });
    }
    return { chars: chars, base: base, rich: true };
  }

  function esc(v) { return U.escapeHtml(String(v)); }

  function textSvg(el, ctx, resolved, w, h) {
    var lineHeight = el.lineHeight || 1.25;
    var pad = Math.max(0, el.padding || 0);
    var bx = pad, by = pad;
    var bw = Math.max(0.1, w - pad * 2), bh = Math.max(0.1, h - pad * 2);
    var anchorX = el.align === 'center' ? bx + bw / 2 : el.align === 'right' ? bx + bw : bx;
    var anchor = el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start';
    var ls = el.letterSpacing || 0;
    var fontStack = WL.doc.fontStack(el.font);

    var pack = textChars(el, resolved);
    var chars = pack.chars;
    var baseFs = pack.base.fontSize || 4;
    var ratioOf = function (c) { return (c.style.fontSize || baseFs) / baseFs; };

    // 段内最大字号比例（决定行高与自动缩放）
    var maxRatio = 1;
    for (var ci = 0; ci < chars.length; ci++) {
      var rr = ratioOf(chars[ci]);
      if (rr > maxRatio) maxRatio = rr;
    }

    // 先按显式换行切段
    var paras = [[]];
    for (var i = 0; i < chars.length; i++) {
      if (chars[i].ch === '\n') paras.push([]);
      else paras[paras.length - 1].push(chars[i]);
    }

    function wrapAt(size) {
      var out = [];
      for (var p = 0; p < paras.length; p++) {
        var para = paras[p];
        if (!el.wrap) { out.push(para.slice()); continue; }
        if (!para.length) { out.push([]); continue; }
        var line = [], width = 0;
        for (var k = 0; k < para.length; k++) {
          var cw = charWidth(para[k].ch) * size * ratioOf(para[k]) + ls;
          if (width + cw > bw + 0.001 && line.length) {
            out.push(line); line = [para[k]]; width = cw;
          } else { line.push(para[k]); width += cw; }
        }
        out.push(line);
      }
      return out;
    }
    function lineWidth(line, size) {
      var total = 0;
      for (var k = 0; k < line.length; k++) {
        total += charWidth(line[k].ch) * size * ratioOf(line[k]) + ls;
      }
      return total;
    }
    function lineText(line) {
      var s = '';
      for (var k = 0; k < line.length; k++) s += line[k].ch;
      return s;
    }

    var size = baseFs;
    var lines = wrapAt(size);
    if (el.autoFit) {
      var guard = 0;
      while (guard++ < 60) {
        var totalHs = lines.length * size * maxRatio * lineHeight;
        var tooWide = false;
        for (var li = 0; li < lines.length; li++) {
          if (lineWidth(lines[li], size) > bw + 0.01) { tooWide = true; break; }
        }
        if (totalHs <= bh + 0.01 && !tooWide) break;
        size *= 0.94;
        if (size < 0.5) break;
        lines = wrapAt(size);
      }
    }

    var lineH = size * maxRatio * lineHeight;
    var totalH = lines.length * lineH;
    var firstY;
    if (el.valign === 'top') firstY = by + size * maxRatio * 0.86;
    else if (el.valign === 'bottom') firstY = by + bh - totalH + size * maxRatio * 0.86;
    else firstY = by + (bh - totalH) / 2 + size * maxRatio * 0.86;

    var parts = [];
    if (el.bgColor && el.bgColor !== 'transparent') {
      parts.push('<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="' +
        el.bgColor + '"/>');
    }

    var spacingAttr = ls ? ' letter-spacing="' + ls + '"' : '';
    for (var n = 0; n < lines.length; n++) {
      var y = firstY + n * lineH;
      if (y - size * maxRatio > h + 0.5 && n > 0) break;
      var line = lines[n];
      if (!line.length) continue;
      var txt = lineText(line);

      if (!pack.rich) {
        parts.push('<text x="' + anchorX + '" y="' + y + '" fill="' + pack.base.color +
          '" text-anchor="' + anchor + '" font-family="' + esc(fontStack) +
          '" font-size="' + size + '"' +
          (pack.base.weight && pack.base.weight !== 'normal' ? ' font-weight="' + pack.base.weight + '"' : '') +
          (pack.base.italic ? ' font-style="italic"' : '') + spacingAttr +
          (pack.base.underline ? ' text-decoration="underline"' : '') +
          ' xml:space="preserve">' + esc(txt) + '</text>');
        continue;
      }

      // 富文本：按样式分组成 <tspan>
      var spans = [], buf = '', cur = null;
      var flush = function () {
        if (!buf || !cur) { buf = ''; return; }
        var sfs = size * ((cur.fontSize || baseFs) / baseFs);
        spans.push('<tspan font-size="' + sfs.toFixed(3) + '"' +
          ' fill="' + cur.color + '"' +
          (cur.weight && cur.weight !== 'normal' ? ' font-weight="' + cur.weight + '"' : '') +
          (cur.italic ? ' font-style="italic"' : '') +
          (cur.underline ? ' text-decoration="underline"' : '') +
          '>' + esc(buf) + '</tspan>');
        buf = '';
      };
      for (var m = 0; m < line.length; m++) {
        var st = line[m].style;
        if (!cur || cur.fontSize !== st.fontSize || cur.weight !== st.weight ||
            cur.italic !== st.italic || cur.underline !== st.underline || cur.color !== st.color) {
          flush(); cur = st;
        }
        buf += line[m].ch;
      }
      flush();
      parts.push('<text x="' + anchorX + '" y="' + y + '" fill="' + pack.base.color +
        '" text-anchor="' + anchor + '" font-family="' + esc(fontStack) +
        '" font-size="' + size + '"' + spacingAttr +
        ' xml:space="preserve">' + spans.join('') + '</text>');
    }
    return parts.join('');
  }

  /* ==================================================================
     表格元素：SVG 网格 + 单元格文字（可换行、可缩放）
     ================================================================== */
  function spread(weights, count, total) {
    var out = [], i, sum = 0;
    var useWeights = Array.isArray(weights) && weights.length === count;
    for (i = 0; i < count; i++) {
      var v = useWeights ? (parseFloat(weights[i]) || 0) : 1;
      if (v <= 0) v = 1;
      out.push(v); sum += v;
    }
    if (sum <= 0) sum = count;
    for (i = 0; i < count; i++) out[i] = total * out[i] / sum;
    return out;
  }

  function cellLines(text, maxW, maxH, size, lineHeight) {
    var chars = String(text === undefined || text === null ? '' : text).split('');
    var paras = [[]];
    for (var i = 0; i < chars.length; i++) {
      if (chars[i] === '\n') paras.push([]);
      else paras[paras.length - 1].push(chars[i]);
    }
    function wrap(sz) {
      var out = [];
      for (var p = 0; p < paras.length; p++) {
        var para = paras[p];
        if (!para.length) { out.push(''); continue; }
        var line = '', width = 0;
        for (var k = 0; k < para.length; k++) {
          var cw = charWidth(para[k]) * sz;
          if (width + cw > maxW + 0.001 && line) { out.push(line); line = para[k]; width = cw; }
          else { line += para[k]; width += cw; }
        }
        out.push(line);
      }
      return out;
    }
    var sz = size, lines = wrap(sz), guard = 0;
    while (guard++ < 40) {
      if (lines.length * sz * lineHeight <= maxH + 0.01) break;
      sz *= 0.94;
      if (sz < 0.5) break;
      lines = wrap(sz);
    }
    return { lines: lines, size: sz };
  }

  function tableSvg(el, ctx, resolved, scale, w, h) {
    var rows = Math.max(1, Math.round(el.rows || 1));
    var cols = Math.max(1, Math.round(el.cols || 1));
    var cells = Array.isArray(el.cells) ? el.cells : [];
    var pad = Math.max(0, el.padding === undefined ? 1.2 : el.padding);
    var fs = el.fontSize || 3;
    var lineHeight = el.lineHeight || 1.2;
    var bwid = el.borderWidth === undefined ? 0.3 : el.borderWidth;
    var bcol = el.borderColor || '#111111';
    var fontStack = WL.doc.fontStack(el.font);
    var anchor = el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start';

    var cw = spread(el.colWidths, cols, w);
    var rh = spread(el.rowHeights, rows, h);
    var xs = [0], ys = [0], i;
    for (i = 0; i < cols; i++) xs.push(xs[i] + cw[i]);
    for (i = 0; i < rows; i++) ys.push(ys[i] + rh[i]);

    var parts = [];

    // 单元格底色
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var bg = 'transparent';
        if (el.header && r === 0 && el.headerBgColor && el.headerBgColor !== 'transparent') bg = el.headerBgColor;
        else if (r > 0 && el.oddBgColor && el.oddBgColor !== 'transparent' && r % 2 === 0) bg = el.oddBgColor;
        if (bg !== 'transparent') {
          parts.push('<rect x="' + xs[c] + '" y="' + ys[r] + '" width="' + cw[c] +
            '" height="' + rh[r] + '" fill="' + bg + '"/>');
        }
      }
    }

    // 单元格文字
    for (var rr = 0; rr < rows; rr++) {
      var srow = Array.isArray(cells[rr]) ? cells[rr] : [];
      var isHead = el.header && rr === 0;
      for (var cc = 0; cc < cols; cc++) {
        var raw = srow[cc] === undefined || srow[cc] === null ? '' : String(srow[cc]);
        var txt = resolved(raw);
        if (!txt) continue;
        var innerW = Math.max(0.2, cw[cc] - pad * 2);
        var innerH = Math.max(0.2, rh[rr] - pad * 2);
        var lay = cellLines(txt, innerW, innerH, fs, lineHeight);
        var cellSize = lay.size;
        var totalH = lay.lines.length * cellSize * lineHeight;
        var firstY;
        if (el.valign === 'top') firstY = ys[rr] + pad + cellSize * 0.86;
        else if (el.valign === 'bottom') firstY = ys[rr] + rh[rr] - pad - totalH + cellSize * 0.86;
        else firstY = ys[rr] + (rh[rr] - totalH) / 2 + cellSize * 0.86;

        var anchorX = el.align === 'center' ? xs[cc] + cw[cc] / 2 :
          el.align === 'right' ? xs[cc] + cw[cc] - pad : xs[cc] + pad;
        var weight = isHead ? 'bold' : (el.weight || 'normal');
        var color = isHead ? (el.headerColor || el.color || '#111111') : (el.color || '#111111');

        for (var li = 0; li < lay.lines.length; li++) {
          if (!lay.lines[li]) continue;
          parts.push('<text x="' + anchorX + '" y="' + (firstY + li * cellSize * lineHeight) +
            '" fill="' + color + '" text-anchor="' + anchor +
            '" font-family="' + esc(fontStack) + '" font-size="' + cellSize + '"' +
            (weight && weight !== 'normal' ? ' font-weight="' + weight + '"' : '') +
            ' xml:space="preserve">' + esc(lay.lines[li]) + '</text>');
        }
      }
    }

    // 边框
    if (bwid > 0 && bcol !== 'transparent') {
      if (el.innerBorder !== false) {
        for (var v = 1; v < cols; v++) {
          parts.push('<line x1="' + xs[v] + '" y1="0" x2="' + xs[v] + '" y2="' + h +
            '" stroke="' + bcol + '" stroke-width="' + bwid + '"/>');
        }
        for (var hh = 1; hh < rows; hh++) {
          parts.push('<line x1="0" y1="' + ys[hh] + '" x2="' + w + '" y2="' + ys[hh] +
            '" stroke="' + bcol + '" stroke-width="' + bwid + '"/>');
        }
      }
      var inset = bwid / 2;
      parts.push('<rect x="' + inset + '" y="' + inset + '" width="' + Math.max(0.1, w - bwid) +
        '" height="' + Math.max(0.1, h - bwid) + '" fill="none" stroke="' + bcol +
        '" stroke-width="' + bwid + '"/>');
    }

    return parts.join('');
  }

  /**
   * 生成一个元素的 SVG 内容（不含外层 <g> 的 transform）
   * @param {object} el 元素
   * @param {object} ctx {w,h:元素尺寸mm  scale:px/mm  resolve:函数  thin:boolean}
   */
  function renderElement(el, ctx) {
    var scale = ctx.scale || 3.78;
    var w = ctx.w, h = ctx.h;
    var resolved = function (t) { return ctx.resolve ? ctx.resolve(t) : t; };

    switch (el.type) {
      /* ---------------- 文本 ---------------- */
      case 'text':
      case 'barcode-text': {
        return textSvg(el, ctx, resolved, w, h);
      }

      /* ---------------- 表格 ---------------- */
      case 'table': {
        return tableSvg(el, ctx, resolved, scale, w, h);
      }

      /* ---------------- 二维码 ---------------- */
      case 'qr': {
        var qtext = resolved(el.text || '');
        return qrSvg(qtext, {
          ecLevel: el.ecLevel || 'M',
          quiet: el.quiet === undefined ? 2 : el.quiet,
          color: el.color || '#111111',
          background: el.background === 'transparent' ? 'transparent' : (el.background || '#ffffff')
        }).replace('<svg ', '<svg x="0" y="0" width="' + w + '" height="' + h + '" ' +
          'preserveAspectRatio="xMidYMid meet" ');
      }

      /* ---------------- 条形码 ---------------- */
      case 'barcode': {
        var btext = resolved(el.text || '');
        var textH = el.showText ? Math.max(0, el.textSize || 3) : 0;
        var barsH = Math.max(1, h - textH - (textH ? 0.6 : 0));
        var res = WL.barcode.svg(btext, el.format, { color: el.color || '#111111' });
        var parts2 = [];
        if (el.background && el.background !== 'transparent') {
          parts2.push('<rect x="0" y="0" width="' + w + '" height="' + h +
            '" fill="' + el.background + '"/>');
        }
        if (!res.ok) {
          parts2.push('<rect x="0" y="0" width="' + w + '" height="' + h +
            '" fill="#fff5f5" stroke="#e5484d" stroke-width="0.3" stroke-dasharray="1 0.6"/>');
          parts2.push('<text x="' + (w / 2) + '" y="' + (h / 2) + '" fill="#e5484d" ' +
            'font-size="' + Math.min(h * 0.28, 3) + '" text-anchor="middle" dominant-baseline="middle" ' +
            'font-family="sans-serif">' +
            U.escapeHtml(shortError(res.error || '条码生成失败')) + '</text>');
          parts2.push('<text x="' + (w / 2) + '" y="' + (h - 0.6) + '" fill="#e5484d" ' +
            'font-size="' + Math.min(h * 0.2, 2) + '" text-anchor="middle" font-family="sans-serif">' +
            U.escapeHtml(btext.length > 26 ? btext.slice(0, 26) + '…' : btext) + '</text>');
          return parts2.join('');
        }
        parts2.push(res.svg.replace('<svg ', '<svg x="0" y="0" width="' + w + '" height="' +
          barsH + '" '));
        if (textH) {
          var shown = el.displayValue ? el.displayValue : btext;
          parts2.push('<text x="' + (w / 2) + '" y="' + (barsH + textH * 0.98 + 0.35) +
            '" fill="' + (el.color || '#111111') + '" font-family="' +
            U.escapeHtml(WL.doc.fontStack(el.textFont === 'mono' ? 'mono' : 'sans')) +
            '" font-size="' + textH + '" text-anchor="middle">' + U.escapeHtml(shown) + '</text>');
        }
        return parts2.join('');
      }

      /* ---------------- 矩形 ---------------- */
      case 'rect': {
        var sw = el.strokeWidth || 0;
        var r = Math.max(0, Math.min(el.radius || 0, Math.min(w, h) / 2));
        var half = sw / 2;
        var rx = Math.max(0, r - half * 0.3);
        var strokeAttr = sw > 0 && el.stroke && el.stroke !== 'transparent'
          ? ' stroke="' + el.stroke + '" stroke-width="' + sw + '"' : ' stroke="none"';
        if (el.dash && el.dash !== 'solid' && sw > 0) {
          strokeAttr += ' stroke-dasharray="' + dashArray(el.dash, sw) + '"';
        }
        return '<rect x="' + half + '" y="' + half + '" width="' + Math.max(0.1, w - sw) +
          '" height="' + Math.max(0.1, h - sw) + '" rx="' + rx + '" ry="' + rx + '"' +
          ' fill="' + (el.fill && el.fill !== 'transparent' ? el.fill : 'none') + '"' +
          strokeAttr + '/>';
      }

      /* ---------------- 椭圆 ---------------- */
      case 'ellipse': {
        var sw2 = el.strokeWidth || 0;
        var half2 = sw2 / 2;
        return '<ellipse cx="' + (w / 2) + '" cy="' + (h / 2) + '" rx="' +
          Math.max(0.1, w / 2 - half2) + '" ry="' + Math.max(0.1, h / 2 - half2) + '"' +
          ' fill="' + (el.fill && el.fill !== 'transparent' ? el.fill : 'none') + '"' +
          ' stroke="' + (el.stroke || '#111111') + '" stroke-width="' + sw2 + '"' +
          (el.dash && el.dash !== 'solid' ? ' stroke-dasharray="' + dashArray(el.dash, sw2) + '"' : '') +
          '/>';
      }

      /* ---------------- 直线 ---------------- */
      case 'line': {
        var sw3 = Math.max(0.1, el.strokeWidth || 0.4);
        var horiz = (el.lineDir !== 'v');
        return '<line x1="' + (horiz ? 0 : w / 2) + '" y1="0" x2="' +
          (horiz ? w : w / 2) + '" y2="' + (horiz ? 0 : h) + '" stroke="' +
          (el.stroke || '#111111') + '" stroke-width="' + sw3 + '"' +
          (el.dash && el.dash !== 'solid' ? ' stroke-dasharray="' + dashArray(el.dash, sw3) + '"' : '') +
          '/>';
      }

      /* ---------------- 图片 ---------------- */
      case 'image': {
        if (!el.src) {
          return '<rect x="0" y="0" width="' + w + '" height="' + h +
            '" fill="#f5f6f8" stroke="#c9ced6" stroke-width="0.3" stroke-dasharray="1.5 1"/>' +
            '<text x="' + (w / 2) + '" y="' + (h / 2) + '" font-size="' +
            Math.min(w, h) * 0.18 + '" fill="#98a1ad" text-anchor="middle" ' +
            'dominant-baseline="middle" font-family="sans-serif">图片</text>';
        }
        var fit = el.fit || 'contain';
        var clipId = ctx.clipId || ('clip_' + el.id);
        var radius = Math.max(0, el.radius || 0);
        var defs = radius > 0
          ? '<defs><clipPath id="' + clipId + '"><rect x="0" y="0" width="' + w + '" height="' +
          h + '" rx="' + radius + '" ry="' + radius + '"/></clipPath></defs>'
          : '';
        var img = '<image href="' + U.escapeHtml(el.src) + '" x="0" y="0" width="' + w +
          '" height="' + h + '" preserveAspectRatio="' +
          (fit === 'cover' ? 'xMidYMid slice' : fit === 'fill' ? 'none' : 'xMidYMid meet') +
          '"' + (radius > 0 ? ' clip-path="url(#' + clipId + ')"' : '') + '/>';
        return defs + img;
      }
      default:
        return '';
    }
  }

  function shortError(msg) {
    if (!msg) return '无法生成';
    msg = String(msg);
    if (/is not a valid|Invalid|invalid/i.test(msg)) return '值不符合该码制规范';
    return msg.length > 30 ? msg.slice(0, 30) + '…' : msg;
  }

  /* ---------------------------------------------------------------- */
  /* 页面渲染器：把文档渲染成目标 SVG 内容                              */
  /* ---------------------------------------------------------------- */
  /**
   * @param {object} doc
   * @param {object} opts
   *   {scale: px/mm, index: 序号, vars: 变量, date: 日期, targets:[svg元素],
   *    showGuides: bool, showGrid: bool, measure: bool}
   */
  function buildSvg(doc, opts) {
    opts = opts || {};
    var scale = opts.scale || 3.7795;
    var layout = WL.doc.sheetLayout(doc);
    var baseIndex = opts.index || 0;          // 第一张标签的序号（从 0 起）

    /* 数据源：每张标签可以用表格里不同的一行
       rowIndexes 为空时表示不用数据源 */
    var dataRows = opts.rowIndexes || null;
    var dataState = (opts.dataState !== undefined) ? opts.dataState
      : (WL.data ? WL.data.state : null);

    /* 合并变量：模板变量 + 当前行的数据列 */
    function varsForLabel(labelIdx) {
      var base = Object.assign({}, opts.vars || doc.variables || {});
      if (dataState && dataState.rows && dataState.rows.length) {
        var rowI;
        if (dataRows && labelIdx < dataRows.length) {
          rowI = dataRows[labelIdx];
        } else if (dataRows && dataRows.length) {
          rowI = dataRows[labelIdx % dataRows.length];
        } else {
          rowI = labelIdx % dataState.rows.length;
        }
        var rowVars = WL.data.rowVars(rowI);
        Object.keys(rowVars).forEach(function (k) {
          // data. 前缀始终覆盖；裸列名只在模板变量没定义时才用
          if (k.indexOf('data.') === 0) base[k] = rowVars[k];
          else if (!Object.prototype.hasOwnProperty.call(base, k)) base[k] = rowVars[k];
        });
      }
      return base;
    }

    var ctxBase = {
      vars: varsForLabel(0),
      index: baseIndex,
      labelNo: baseIndex + 1,                 // 第一张标签的显示序号（从 1 起）
      date: opts.date || new Date()
    };
    function resolve(t) { return WL.doc.resolve(t, ctxBase); }

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('class', 'wl-svg');
    svg.setAttribute('width', (layout.pageW * scale) + 'px');
    svg.setAttribute('height', (layout.pageH * scale) + 'px');
    svg.setAttribute('viewBox', '0 0 ' + layout.pageW + ' ' + layout.pageH);
    svg.style.overflow = 'visible';
    svg.dataset.pageW = layout.pageW;
    svg.dataset.pageH = layout.pageH;

    // 纸张底色
    var pageBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    pageBg.setAttribute('x', 0); pageBg.setAttribute('y', 0);
    pageBg.setAttribute('width', layout.pageW);
    pageBg.setAttribute('height', layout.pageH);
    pageBg.setAttribute('fill', doc.background || '#ffffff');
    pageBg.setAttribute('class', 'wl-page-bg');
    svg.appendChild(pageBg);

    // 平铺时每张标签画淡边框
    if (doc.layout === 'sheet') {
      for (var r = 0; r < layout.rows; r++) {
        for (var c = 0; c < layout.cols; c++) {
          var lx = layout.startX + c * (layout.labelW + layout.gapX);
          var ly = layout.startY + r * (layout.labelH + layout.gapY);
          var br = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          br.setAttribute('x', lx); br.setAttribute('y', ly);
          br.setAttribute('width', layout.labelW);
          br.setAttribute('height', layout.labelH);
          br.setAttribute('fill', 'none');
          br.setAttribute('class', 'wl-label-outline');
          br.setAttribute('vector-effect', 'non-scaling-stroke');
          svg.appendChild(br);
        }
      }
    }

    // 标签内容组；平铺时每个标签重复一次内容（含序号变量）
    var gLabels = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    gLabels.setAttribute('class', 'wl-labels');
    var labelsToRender = doc.layout === 'sheet' ? layout.count : 1;
    var MAX_REPEAT = opts.measure ? 1 : 240;
    if (labelsToRender > MAX_REPEAT) labelsToRender = MAX_REPEAT;

    for (var idx = 0; idx < labelsToRender; idx++) {
      var colI = doc.layout === 'sheet' ? idx % layout.cols : 0;
      var rowI = doc.layout === 'sheet' ? Math.floor(idx / layout.cols) : 0;
      var originX = doc.layout === 'sheet'
        ? layout.startX + colI * (layout.labelW + layout.gapX)
        : layout.startX;
      var originY = doc.layout === 'sheet'
        ? layout.startY + rowI * (layout.labelH + layout.gapY)
        : layout.startY;

      var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'wl-label');
      g.setAttribute('transform',
        'translate(' + originX + ',' + originY + ')' +
        ((doc.layout === 'sheet') && doc.bleed ? '' : ''));
      g.dataset.index = idx;

      // 裁剪：打印时让内容不溢出单张标签；设计视图不裁剪（否则移出画布的元素无法点选）
      var clipId = 'lblclip_' + idx + '_' + Math.random().toString(36).slice(2, 6);
      var useClip = !!opts.clipLabel;
      if (useClip) {
        var defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        var cp = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath');
        cp.setAttribute('id', clipId);
        var cpr = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        cpr.setAttribute('x', 0); cpr.setAttribute('y', 0);
        cpr.setAttribute('width', layout.labelW);
        cpr.setAttribute('height', layout.labelH);
        cp.appendChild(cpr);
        defs.appendChild(cp);
        svg.appendChild(defs);
      }

      var inner = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      if (useClip) inner.setAttribute('clip-path', 'url(#' + clipId + ')');

        var labelIndex = baseIndex + idx;
        var labelVars = varsForLabel(idx);
        (doc.elements || []).forEach(function (el) {
          if (el.visible === false) return;
          var ge = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          ge.setAttribute('class', 'wl-el');
          ge.dataset.id = el.id;
          var cx = el.x + el.w / 2, cy = el.y + el.h / 2;
          var tr = 'translate(' + el.x + ',' + el.y + ')';
          if (el.rotation) {
            tr = 'translate(' + cx + ',' + cy + ') rotate(' + el.rotation + ') translate(' +
              (-el.w / 2) + ',' + (-el.h / 2) + ')';
          }
          if (el.opacity !== undefined && el.opacity !== 1) {
            ge.setAttribute('opacity', el.opacity);
          }
          ge.setAttribute('transform', tr);

          var localCtx = {
            w: el.w, h: el.h, scale: scale,
            resolve: function (t) {
              return WL.doc.resolve(t, {
                vars: labelVars, index: labelIndex, labelNo: labelIndex + 1,
                date: ctxBase.date
              });
            },
            clipId: 'iclip_' + el.id
          };
          var markup = renderElement(el, localCtx);
          if (markup) ge.innerHTML = markup;
          inner.appendChild(ge);
        });

      g.appendChild(inner);
      gLabels.appendChild(g);
    }
    svg.appendChild(gLabels);

    // 网格
    if (opts.showGrid && doc.grid && doc.grid.show !== false) {
      var grid = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      grid.setAttribute('class', 'wl-grid');
      var step = doc.grid.step || 1;
      var thick = doc.grid.size || 1;
      for (var gx = step; gx < layout.pageW; gx += step) {
        var l1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l1.setAttribute('x1', gx); l1.setAttribute('x2', gx);
        l1.setAttribute('y1', 0); l1.setAttribute('y2', layout.pageH);
        l1.setAttribute('class', (Math.round(gx) % 10 === 0) ? 'grid-major' : 'grid-line');
        grid.appendChild(l1);
      }
      for (var gy = step; gy < layout.pageH; gy += step) {
        var l2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l2.setAttribute('y1', gy); l2.setAttribute('y2', gy);
        l2.setAttribute('x1', 0); l2.setAttribute('x2', layout.pageW);
        l2.setAttribute('class', (Math.round(gy) % 10 === 0) ? 'grid-major' : 'grid-line');
        grid.appendChild(l2);
      }
      svg.appendChild(grid);
    }

    // 参考线
    if (opts.showGuides) {
      var guides = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      guides.setAttribute('class', 'wl-guides');
      (doc.guides.v || []).forEach(function (x) {
        var l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l.setAttribute('x1', x); l.setAttribute('x2', x);
        l.setAttribute('y1', 0); l.setAttribute('y2', layout.pageH);
        l.setAttribute('class', 'guide-line');
        guides.appendChild(l);
      });
      (doc.guides.h || []).forEach(function (y) {
        var l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l.setAttribute('y1', y); l.setAttribute('y2', y);
        l.setAttribute('x1', 0); l.setAttribute('x2', layout.pageW);
        l.setAttribute('class', 'guide-line');
        guides.appendChild(l);
      });
      svg.appendChild(guides);
    }

    // 出血线
    if (doc.bleed > 0 && opts.showGuides) {
      var bleedRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bleedRect.setAttribute('x', layout.startX - doc.bleed);
      bleedRect.setAttribute('y', layout.startY - doc.bleed);
      bleedRect.setAttribute('width', layout.labelW + doc.bleed * 2);
      bleedRect.setAttribute('height', layout.labelH + doc.bleed * 2);
      bleedRect.setAttribute('class', 'bleed-line');
      svg.appendChild(bleedRect);
    }

    return { svg: svg, layout: layout };
  }

  WL.render = {
    buildSvg: buildSvg,
    renderElement: renderElement,
    qrSvg: qrSvg,
    qrMatrix: qrMatrix
  };
})(window.WL = window.WL || {});
