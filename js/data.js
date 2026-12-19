/* ==========================================================================
   WebLabel · 数据源（表格数据 + Excel 粘贴）
   ==========================================================================
   用法：
     1. 从 Excel / WPS / 网页表格里选中区域，Ctrl+C
     2. 在 WebLabel「数据」面板点「粘贴」，Ctrl+V
     3. 元素内容里写 {{data.列名}} 或 {{#列名}}，打印时按行取值
     4. 打印对话框里选择要打印哪些行

   支持：
     · TSV（Excel/WPS 复制的就是 TSV，字段以 Tab 分隔、行以换行分隔）
     · CSV（逗号分隔，自动识别引号包裹）
     · 自动识别首行是否为表头
     · 表头重名自动加后缀、空表头自动命名
   ========================================================================== */
(function (WL) {
  'use strict';

  var U = WL.util;
  var DS = WL.data = {};

  /* 当前数据源（一份工作表） */
  DS.state = {
    headers: [],        // 列名
    rows: [],           // 二维数组 [[...], [...]]
    name: '数据表 1',
    selectedRows: [],   // 要打印的行索引（空表示全部）
    pastedAt: null
  };

  /* ---------------- 解析 ---------------- */

  /**
   * 解析粘贴文本 → { headers, rows }
   * 优先按 TSV（Tab 分隔）判断，单列情况下退回 CSV
   */
  /**
   * @param {string} text 粘贴/文件内容
   * @param {object} [opts] { raw:true } 原样解析，不判断表头
   *   —— 单元格内粘贴时必须用 raw 模式，否则 2×2 的首行会被当成表头丢掉
   */
  DS.parse = function (text, opts) {
    opts = opts || {};
    if (!text) return { headers: [], rows: [], raw: true };
    // 统一换行符
    text = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // 去掉结尾多余空行
    text = text.replace(/\n+$/, '');
    if (!text) return { headers: [], rows: [] };

    var lines = text.split('\n');
    // 判断分隔符：有 Tab 就是 TSV（Excel 复制的格式）
    var hasTab = text.indexOf('\t') >= 0;
    var hasComma = text.indexOf(',') >= 0;

    var sep, quote = null;
    if (hasTab) {
      sep = '\t';
    } else if (hasComma) {
      // 简单判断 CSV 是否有引号包裹
      var m = text.match(/^\s*"[^"]*"/);
      if (m) quote = '"';
      sep = ',';
    } else {
      // 单列数据
      sep = '\t';
    }

    var raw = [];
    if (sep === ',' && quote) {
      // 处理带引号的 CSV（引号内允许逗号和换行）
      raw = parseQuotedCsv(text, quote);
    } else {
      raw = lines.map(function (line) {
        if (sep === ',') return splitCsvLine(line);
        return line.split('\t');
      });
    }

    // 去掉每行末尾的空单元格（Excel 常带多余的 Tab）
    raw = raw.map(function (r) {
      var cells = r.slice();
      while (cells.length && String(cells[cells.length - 1]).trim() === '') cells.pop();
      return cells;
    });
    // 丢掉全空行
    raw = raw.filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ''; });
    });

    if (!raw.length) return { headers: [], rows: [] };

    // raw 模式：完全原样，不认表头（单元格粘贴用）
    if (opts.raw) {
      var maxC0 = 0;
      raw.forEach(function (r) { maxC0 = Math.max(maxC0, r.length); });
      var hs = [];
      for (var k = 0; k < maxC0; k++) hs.push('列' + (k + 1));
      var rr0 = raw.map(function (r) {
        var o = r.slice();
        while (o.length < maxC0) o.push('');
        return o;
      });
      return { headers: hs, rows: rr0, raw: true };
    }

    // 判断首行是否为表头：
    //  ≤ 1 行    → 无表头
    //  首行全部非纯数字，且第二行存在纯数字/更短 → 视为表头
    var hasHeader = raw.length > 1 && isHeaderRow(raw[0], raw[1]);
    var headers, rows;
    if (hasHeader) {
      headers = raw[0].map(function (h, i) {
        var t = String(h).trim();
        return t || ('列' + (i + 1));
      });
      rows = raw.slice(1);
    } else {
      var maxCols = 0;
      raw.forEach(function (r) { maxCols = Math.max(maxCols, r.length); });
      headers = [];
      for (var i = 0; i < maxCols; i++) headers.push('列' + (i + 1));
      rows = raw;
    }

    // 表头重名处理
    headers = dedupeHeaders(headers);

    // 补齐每行列数
    rows = rows.map(function (r) {
      var out = r.slice();
      while (out.length < headers.length) out.push('');
      return out.slice(0, headers.length);
    });

    return { headers: headers, rows: rows };
  };

  /** 首行是否更像表头 */
  function isHeaderRow(first, second) {
    var nonEmpty = first.filter(function (c) { return String(c).trim() !== ''; });
    if (!nonEmpty.length) return false;
    // 首行有纯数字 → 更可能是数据
    var numeric = nonEmpty.filter(function (c) { return /^-?\d+(\.\d+)?$/.test(String(c).trim()); });
    if (numeric.length > nonEmpty.length * 0.5) return false;
    // 第二行全是空 → 不太可能是表头（可能是单行数据）
    if (!second || second.length === 0) return false;
    return true;
  }

  function dedupeHeaders(headers) {
    var seen = {}, out = [];
    headers.forEach(function (h) {
      var base = String(h).trim() || '列';
      var name = base, n = 2;
      while (seen[name]) { name = base + '_' + n++; }
      seen[name] = true;
      out.push(name);
    });
    return out;
  }

  function splitCsvLine(line) {
    // 简单 CSV：逗号分隔，支持 "..." 包裹
    var out = [], cur = '', inQ = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (c === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (c === ',' && !inQ) {
        out.push(cur); cur = '';
      } else cur += c;
    }
    out.push(cur);
    return out;
  }

  function parseQuotedCsv(text, q) {
    var rows = [], cur = '', row = [], inQ = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (c === q) {
        if (inQ && text[i + 1] === q) { cur += q; i++; }
        else inQ = !inQ;
      } else if ((c === ',' || c === '\n') && !inQ) {
        row.push(cur); cur = '';
        if (c === '\n') { rows.push(row); row = []; }
      } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  /* ---------------- 装载 ---------------- */

  DS.setTable = function (parsed, name) {
    DS.state.headers = parsed.headers || [];
    DS.state.rows = parsed.rows || [];
    DS.state.name = name || DS.state.name;
    DS.state.selectedRows = [];
    DS.state.pastedAt = new Date().toISOString();
    DS.emit();
    return DS.state;
  };

  DS.pasteText = function (text, name) {
    var parsed = DS.parse(text);
    if (!parsed.headers.length && !parsed.rows.length) {
      throw new Error('内容为空，无法识别表格数据');
    }
    DS.setTable(parsed, name);
    return { headers: parsed.headers.length, rows: parsed.rows.length };
  };

  DS.clear = function () {
    DS.state.headers = [];
    DS.state.rows = [];
    DS.state.selectedRows = [];
    DS.state.pastedAt = null;
    DS.emit();
  };

  DS.rowCount = function () { return DS.state.rows.length; };
  DS.colCount = function () { return DS.state.headers.length; };
  DS.hasData = function () { return DS.state.rows.length > 0; };

  /* 取某行某列的值 */
  DS.getCell = function (rowIndex, header) {
    var idx = DS.state.headers.indexOf(header);
    if (idx < 0) return undefined;
    var row = DS.state.rows[rowIndex];
    return row ? row[idx] : undefined;
  };

  /**
   * 取一行数据组装成「变量对象」，供渲染时替换 {{data.列名}}
   * 同时把列名本身也作为键（这样 {{列名}} 也能用，但可能和普通变量冲突，
   * 所以优先使用 data. 前缀形式）
   */
  DS.rowVars = function (rowIndex) {
    var out = {};
    var row = DS.state.rows[rowIndex] || [];
    DS.state.headers.forEach(function (h, i) {
      var v = row[i] === undefined ? '' : row[i];
      out['data.' + h] = v;
      out[h] = v;
    });
    out['data.行号'] = rowIndex + 1;
    return out;
  };

  /* 选中行的实际索引；未选则全部 */
  DS.effectiveRows = function () {
    if (DS.state.selectedRows && DS.state.selectedRows.length) {
      return DS.state.selectedRows.filter(function (i) {
        return i >= 0 && i < DS.state.rows.length;
      }).sort(function (a, b) { return a - b; });
    }
    return DS.state.rows.map(function (_, i) { return i; });
  };

  /* ---------------- 行选择辅助 ---------------- */

  /** 选中全部行；返回选中数量 */
  DS.selectAllRows = function () {
    DS.state.selectedRows = DS.state.rows.map(function (_, i) { return i; });
    DS.emit();
    return DS.state.selectedRows.length;
  };

  /** 取消所有行选择（= 打印全部） */
  DS.clearSelectedRows = function () {
    DS.state.selectedRows = [];
    DS.emit();
    return 0;
  };

  /** 选中 a–b 闭区间（0 基），自动纠正顺序与越界 */
  DS.selectRange = function (a, b) {
    var n = DS.state.rows.length;
    if (!n) return 0;
    a = U.clamp(Math.round(a) || 0, 0, n - 1);
    b = U.clamp(Math.round(b) || 0, 0, n - 1);
    if (a > b) { var t = a; a = b; b = t; }
    var list = [];
    for (var i = a; i <= b; i++) list.push(i);
    DS.state.selectedRows = list;
    DS.emit();
    return list.length;
  };

  /** 反选 */
  DS.invertSelection = function () {
    var cur = DS.state.selectedRows || [];
    var next = [];
    DS.state.rows.forEach(function (_, i) {
      if (cur.indexOf(i) < 0) next.push(i);
    });
    DS.state.selectedRows = next;
    DS.emit();
    return next.length;
  };

  /** 切换某一行的选中状态 */
  DS.toggleRow = function (ri) {
    var i = DS.state.selectedRows.indexOf(ri);
    if (i >= 0) DS.state.selectedRows.splice(i, 1);
    else DS.state.selectedRows.push(ri);
    DS.state.selectedRows.sort(function (a, b) { return a - b; });
    DS.emit();
    return DS.state.selectedRows.indexOf(ri) >= 0;
  };

  /** 某行是否被选中打印 */
  DS.isRowSelected = function (ri) {
    return (DS.state.selectedRows || []).indexOf(ri) >= 0;
  };

  /* ---------------- 事件 ---------------- */
  DS.listeners = [];
  DS.on = function (fn) { DS.listeners.push(fn); };
  var persistTimer = null;
  function persistSoon() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      if (WL.store && WL.store.saveData) {
        WL.store.saveData(DS.state).catch(function () { });
      }
    }, 400);
  }

  DS.emit = function () {
    DS.listeners.slice().forEach(function (fn) {
      try { fn(DS.state); } catch (e) { console.error(e); }
    });
    if (WL.editor && WL.editor.doc) {
      WL.editor.emit('change', { reason: 'data' });
    }
    persistSoon();
  };

  /* 启动时恢复上次的数据表 */
  DS.restore = function () {
    if (!WL.store || !WL.store.getData) return Promise.resolve(false);
    return WL.store.getData().then(function (d) {
      if (!d || !d.headers || !d.headers.length) return false;
      DS.state.headers = d.headers || [];
      DS.state.rows = d.rows || [];
      DS.state.name = d.name || '数据表';
      DS.state.selectedRows = d.selectedRows || [];
      DS.state.pastedAt = d.pastedAt || null;
      DS.listeners.slice().forEach(function (fn) {
        try { fn(DS.state); } catch (e) { }
      });
      return true;
    }).catch(function () { return false; });
  };

  /* ---------------- 示例数据 ---------------- */

  DS.sampleText = function () {
    return [
      '产品名称\t规格\t单价\t数量\t条形码',
      '有机胡萝卜\t500g/袋\t9.90\t12\t6901234567892',
      '鲜鸡蛋\t10枚/盒\t15.80\t8\t6901234567893',
      '全脂牛奶\t1L/盒\t12.50\t24\t6901234567894',
      '西兰花\t400g/份\t6.80\t16\t6901234567895',
      '三文鱼排\t200g/份\t38.00\t6\t6901234567896'
    ].join('\n');
  };
})(window.WL = window.WL || {});
