/* ==========================================================================
   WebLabel · 编辑器核心（状态 / 撤销 / 选择 / 拖拽 / 对齐）
   ========================================================================== */
(function (WL) {
  'use strict';

  var U = WL.util;

  var ED = WL.editor = {
    doc: null,
    selection: [],
    zoom: 1,
    view: 'design',          // design | print
    clipboard: null,
    history: [],
    histIndex: -1,
    histLimit: 80,
    dirty: false,
    previewIndex: 0,
    liveText: null,          // 正在编辑文字的元素 id
    listeners: {}
  };

  /* ---------------- 事件总线 ---------------- */
  ED.on = function (evt, fn) {
    (ED.listeners[evt] = ED.listeners[evt] || []).push(fn);
    return function () { ED.off(evt, fn); };
  };
  ED.off = function (evt, fn) {
    var arr = ED.listeners[evt];
    if (!arr) return;
    var i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  };
  ED.emit = function (evt, data) {
    (ED.listeners[evt] || []).slice().forEach(function (fn) {
      try { fn(data); } catch (e) { console.error('listener error', evt, e); }
    });
    (ED.listeners['*'] || []).slice().forEach(function (fn) {
      try { fn(evt, data); } catch (e) { console.error(e); }
    });
  };

  /* ---------------- 文档 ---------------- */
  ED.load = function (doc, opts) {
    opts = opts || {};
    ED.doc = WL.doc.migrate(doc);
    ED.selection = [];
    ED.history = [];
    ED.histIndex = -1;
    ED.dirty = false;
    if (!opts.keepHistory) ED.pushHistory('载入');
    // 标题栏跟随文档名（否则载入内置模板后标题还是旧名字）
    var nameInput = document.getElementById('doc-name');
    if (nameInput) nameInput.value = ED.doc.name || '未命名模板';
    ED.emit('doc', ED.doc);
    ED.emit('selection', []);
    ED.emit('change', { reason: 'load' });
  };

  ED.docData = function () {
    var d = U.clone(ED.doc);
    d.previewIndex = ED.previewIndex;
    return d;
  };

  /* ---------------- 历史 ---------------- */
  function snapshot(doc) {
    return JSON.stringify(doc);
  }

  ED.pushHistory = function (label) {
    var snap = snapshot(ED.doc);
    if (ED.histIndex >= 0 && ED.history[ED.histIndex] &&
      ED.history[ED.histIndex].snap === snap) {
      return;
    }
    ED.history = ED.history.slice(0, ED.histIndex + 1);
    ED.history.push({ snap: snap, label: label || '编辑', time: Date.now() });
    if (ED.history.length > ED.histLimit) ED.history.shift();
    ED.histIndex = ED.history.length - 1;
    ED.emit('history');
  };

  ED.undo = function () {
    if (ED.histIndex <= 0) return false;
    ED.histIndex--;
    ED.restoreFromHistory();
    return true;
  };
  ED.redo = function () {
    if (ED.histIndex >= ED.history.length - 1) return false;
    ED.histIndex++;
    ED.restoreFromHistory();
    return true;
  };
  ED.restoreFromHistory = function () {
    var h = ED.history[ED.histIndex];
    if (!h) return;
    var prevSel = ED.selection.slice();
    ED.doc = JSON.parse(h.snap);
    ED.selection = prevSel.filter(function (id) {
      return ED.doc.elements.some(function (e) { return e.id === id; });
    });
    ED.dirty = true;
    ED.emit('doc', ED.doc);
    ED.emit('selection', ED.selection.slice());
    ED.emit('change', { reason: 'history' });
    ED.emit('history');
  };

  /** 修改文档并记录历史（label 用于提示） */
  ED.mutate = function (fn, label, opts) {
    opts = opts || {};
    var result = fn(ED.doc);
    ED.dirty = true;
    ED.emit('change', { reason: label || 'mutate' });
    if (opts.record !== false) {
      if (opts.debounce) {
        ED.mutate._pending = label;
        debouncedCommit(label);
      } else {
        ED.pushHistory(label);
      }
    }
    return result;
  };

  var debouncedCommit = U.debounce(function (label) {
    ED.pushHistory(label || '编辑');
  }, 450);

  /** 连续拖动时进行中的实时更新（不记录历史） */
  ED.mutateLive = function (fn) {
    fn(ED.doc);
    ED.dirty = true;
    ED.emit('change', { reason: 'live' });
  };

  /** 拖动结束后一次性记录 */
  ED.commit = function (label) {
    ED.pushHistory(label || '编辑');
  };

  /* ---------------- 选择 ---------------- */
  ED.getEl = function (id) {
    if (!ED.doc) return null;
    for (var i = 0; i < ED.doc.elements.length; i++) {
      if (ED.doc.elements[i].id === id) return ED.doc.elements[i];
    }
    return null;
  };
  ED.selectedEls = function () {
    return ED.selection.map(ED.getEl).filter(Boolean);
  };

  ED.select = function (ids, additive) {
    if (typeof ids === 'string') ids = [ids];
    ids = (ids || []).filter(Boolean);
    if (additive) {
      var merged = ED.selection.slice();
      ids.forEach(function (id) {
        var i = merged.indexOf(id);
        if (i >= 0) merged.splice(i, 1); else merged.push(id);
      });
      ids = merged;
    }
    ED.selection = ids;
    ED.emit('selection', ids.slice());
    ED.emit('change', { reason: 'selection' });
  };

  ED.selectAll = function () {
    if (!ED.doc) return;
    // 选中当前标签内的全部元素（设计视图按标签视图选中所有）
    ED.select(ED.doc.elements.filter(function (e) { return e.visible !== false && !e.locked; })
      .map(function (e) { return e.id; }));
  };

  ED.clearSelection = function () {
    if (!ED.selection.length) return;
    ED.selection = [];
    ED.emit('selection', []);
    ED.emit('change', { reason: 'selection' });
  };

  ED.isSelected = function (id) { return ED.selection.indexOf(id) >= 0; };

  /* ---------------- 增删 / 复制 ---------------- */
  ED.addElement = function (type, props, opts) {
    opts = opts || {};
    var el = WL.doc.elementDefaults(type);
    if (props) Object.assign(el, props);

    // 放到可视区域中央（若元素较大则贴边）
    var lw = ED.doc.label.width, lh = ED.doc.label.height;
    if (opts.center !== false && props === undefined) {
      el.x = U.round(Math.max(0, (lw - el.w) / 2), 2);
      el.y = U.round(Math.max(0, (lh - el.h) / 2), 2);
    }
    ED.mutate(function (d) { d.elements.push(el); }, '添加元素');
    ED.select([el.id]);
    ED.emit('elementAdded', el);
    return el;
  };

  ED.addElements = function (els, label) {
    if (!els || !els.length) return;
    ED.mutate(function (d) {
      els.forEach(function (e) { d.elements.push(e); });
    }, label || '添加元素');
    ED.select(els.map(function (e) { return e.id; }));
  };

  ED.removeElements = function (ids) {
    ids = ids || ED.selection;
    if (!ids.length) return;
    ED.mutate(function (d) {
      d.elements = d.elements.filter(function (e) { return ids.indexOf(e.id) < 0; });
    }, '删除元素');
    ED.selection = ED.selection.filter(function (id) { return ids.indexOf(id) < 0; });
    ED.emit('selection', ED.selection.slice());
  };

  ED.copy = function (cut) {
    var els = ED.selectedEls();
    if (!els.length) return false;
    ED.clipboard = { els: U.clone(els), cut: !!cut };
    toast(cut ? '已剪切 ' + els.length + ' 个元素' : '已复制 ' + els.length + ' 个元素');
    return true;
  };

  ED.paste = function () {
    if (!ED.clipboard || !ED.clipboard.els.length) return false;
    var src = ED.clipboard.els;
    var newEls = src.map(function (e) {
      var c = U.clone(e);
      c.id = U.uid(e.type);
      c.x = U.round(e.x + 2, 2);
      c.y = U.round(e.y + 2, 2);
      c.name = e.name || '';
      return c;
    });
    if (ED.clipboard.cut) {
      ED.mutate(function (d) {
        var ids = src.map(function (e) { return e.id; });
        d.elements = d.elements.filter(function (e) { return ids.indexOf(e.id) < 0; });
        newEls.forEach(function (e) { d.elements.push(e); });
      }, '剪切粘贴');
      ED.clipboard.cut = false;
    } else {
      ED.mutate(function (d) { newEls.forEach(function (e) { d.elements.push(e); }); }, '粘贴');
    }
    ED.select(newEls.map(function (e) { return e.id; }));
    return true;
  };

  ED.duplicate = function () {
    var els = ED.selectedEls();
    if (!els.length) return;
    var newEls = els.map(function (e) {
      var c = U.clone(e);
      c.id = U.uid(e.type);
      c.x = U.round(e.x + 3, 2);
      c.y = U.round(e.y + 3, 2);
      return c;
    });
    ED.mutate(function (d) { newEls.forEach(function (e) { d.elements.push(e); }); }, '复制副本');
    ED.select(newEls.map(function (e) { return e.id; }));
  };

  /* ---------------- 层级 ---------------- */
  ED.raise = function () {
    var ids = ED.selection;
    if (!ids.length) return;
    ED.mutate(function (d) {
      var list = d.elements;
      for (var i = list.length - 2; i >= 0; i--) {
        if (ids.indexOf(list[i].id) >= 0 && ids.indexOf(list[i + 1].id) < 0) {
          var tmp = list[i]; list[i] = list[i + 1]; list[i + 1] = tmp;
        }
      }
    }, '上移图层');
  };
  ED.lower = function () {
    var ids = ED.selection;
    if (!ids.length) return;
    ED.mutate(function (d) {
      var list = d.elements;
      for (var i = 1; i < list.length; i++) {
        if (ids.indexOf(list[i].id) >= 0 && ids.indexOf(list[i - 1].id) < 0) {
          var tmp = list[i]; list[i] = list[i - 1]; list[i - 1] = tmp;
        }
      }
    }, '下移图层');
  };
  ED.toFront = function () {
    var ids = ED.selection;
    if (!ids.length) return;
    ED.mutate(function (d) {
      var picked = d.elements.filter(function (e) { return ids.indexOf(e.id) >= 0; });
      d.elements = d.elements.filter(function (e) { return ids.indexOf(e.id) < 0; }).concat(picked);
    }, '置于顶层');
  };
  ED.toBack = function () {
    var ids = ED.selection;
    if (!ids.length) return;
    ED.mutate(function (d) {
      var picked = d.elements.filter(function (e) { return ids.indexOf(e.id) >= 0; });
      d.elements = picked.concat(d.elements.filter(function (e) { return ids.indexOf(e.id) < 0; }));
    }, '置于底层');
  };

  /* ---------------- 对齐 / 分布 ---------------- */
  ED.align = function (mode) {
    var els = ED.selectedEls();
    if (!els.length) return;
    var lw = ED.doc.label.width, lh = ED.doc.label.height;
    if (els.length === 1) {
      var one = els[0];
      ED.mutate(function () {
        switch (mode) {
          case 'left': one.x = 0; break;
          case 'hcenter': one.x = U.round((lw - one.w) / 2, 2); break;
          case 'right': one.x = U.round(lw - one.w, 2); break;
          case 'top': one.y = 0; break;
          case 'vcenter': one.y = U.round((lh - one.h) / 2, 2); break;
          case 'bottom': one.y = U.round(lh - one.h, 2); break;
        }
      }, '对齐');
      return;
    }
    var minX = Math.min.apply(null, els.map(function (e) { return e.x; }));
    var maxX = Math.max.apply(null, els.map(function (e) { return e.x + e.w; }));
    var minY = Math.min.apply(null, els.map(function (e) { return e.y; }));
    var maxY = Math.max.apply(null, els.map(function (e) { return e.y + e.h; }));
    ED.mutate(function () {
      els.forEach(function (e) {
        switch (mode) {
          case 'left': e.x = minX; break;
          case 'right': e.x = U.round(maxX - e.w, 2); break;
          case 'hcenter': e.x = U.round((minX + maxX - e.w) / 2, 2); break;
          case 'top': e.y = minY; break;
          case 'bottom': e.y = U.round(maxY - e.h, 2); break;
          case 'vcenter': e.y = U.round((minY + maxY - e.h) / 2, 2); break;
        }
      });
    }, '对齐');
  };

  ED.distribute = function (axis) {
    var els = ED.selectedEls();
    if (els.length < 3) { toast('至少选择 3 个元素'); return; }
    ED.mutate(function () {
      if (axis === 'h') {
        els.sort(function (a, b) { return a.x - b.x; });
        var first = els[0], last = els[els.length - 1];
        var totalW = 0;
        els.forEach(function (e) { totalW += e.w; });
        var span = (last.x + last.w) - first.x;
        var gap = (span - totalW) / (els.length - 1);
        var cursor = first.x;
        els.forEach(function (e) {
          e.x = U.round(cursor, 2);
          cursor += e.w + gap;
        });
      } else {
        els.sort(function (a, b) { return a.y - b.y; });
        var first2 = els[0], last2 = els[els.length - 1];
        var totalH = 0;
        els.forEach(function (e) { totalH += e.h; });
        var span2 = (last2.y + last2.h) - first2.y;
        var gap2 = (span2 - totalH) / (els.length - 1);
        var cursor2 = first2.y;
        els.forEach(function (e) {
          e.y = U.round(cursor2, 2);
          cursor2 += e.h + gap2;
        });
      }
    }, '等间距分布');
  };

  /* ---------------- 吸附 ---------------- */
  ED.snapValue = function (v) {
    var g = ED.doc.grid || {};
    if (!g.snap) return v;
    var step = g.step || 0.5;
    return Math.round(v / step) * step;
  };

  /** 与其他元素 / 标签中心 / 参考线的吸附候选 */
  ED.snapTargets = function (excludeIds) {
    var doc = ED.doc;
    var xs = [0, doc.label.width / 2, doc.label.width];
    var ys = [0, doc.label.height / 2, doc.label.height];
    (doc.elements || []).forEach(function (e) {
      if (excludeIds.indexOf(e.id) >= 0) return;
      xs.push(e.x, e.x + e.w / 2, e.x + e.w);
      ys.push(e.y, e.y + e.h / 2, e.y + e.h);
    });
    (doc.guides.v || []).forEach(function (v) { xs.push(v); });
    (doc.guides.h || []).forEach(function (v) { ys.push(v); });
    return { xs: xs, ys: ys };
  };

  function nearestLine(values, target, threshold) {
    var best = null, bestD = threshold;
    for (var i = 0; i < values.length; i++) {
      var d = Math.abs(values[i] - target);
      if (d < bestD) { bestD = d; best = values[i]; }
    }
    return best;
  }

  /** 返回 {x, y, guides:[{axis,pos}]} */
  ED.snapMove = function (x, y, w, h, excludeIds, thresholdMm) {
    var t = ED.snapTargets(excludeIds || []);
    var th = thresholdMm === undefined ? 1.2 : thresholdMm;
    var result = { x: x, y: y, guides: [] };
    if (!ED.snapEnabled) {
      if (ED.doc.grid && ED.doc.grid.snap) {
        result.x = ED.snapValue(x);
        result.y = ED.snapValue(y);
      }
      return result;
    }
    var candX = [
      { off: 0, v: x }, { off: w / 2, v: x + w / 2 }, { off: w, v: x + w }
    ];
    var candY = [
      { off: 0, v: y }, { off: h / 2, v: y + h / 2 }, { off: h, v: y + h }
    ];
    var bestX = null, bestXd = th, bestXline = null;
    candX.forEach(function (c) {
      var line = nearestLine(t.xs, c.v, bestXd);
      if (line !== null) {
        var d = Math.abs(line - c.v);
        if (d < bestXd) { bestXd = d; bestX = line - c.off; bestXline = line; }
      }
    });
    var bestY = null, bestYd = th, bestYline = null;
    candY.forEach(function (c) {
      var line = nearestLine(t.ys, c.v, bestYd);
      if (line !== null) {
        var d = Math.abs(line - c.v);
        if (d < bestYd) { bestYd = d; bestY = line - c.off; bestYline = line; }
      }
    });
    if (bestX !== null) { result.x = bestX; result.guides.push({ axis: 'v', pos: bestXline }); }
    if (bestY !== null) { result.y = bestY; result.guides.push({ axis: 'h', pos: bestYline }); }
    if (ED.doc.grid && ED.doc.grid.snap) {
      if (bestX === null) result.x = ED.snapValue(result.x);
      if (bestY === null) result.y = ED.snapValue(result.y);
    }
    return result;
  };

  /* ---------------- 富文本分段（局部字号 / 局部样式） ----------------
     el.runs = [{text, fontSize?, weight?, italic?, underline?, color?}, ...]
     约定：runs 拼接后必须等于 el.text；el.runs 为 null 表示整段统一样式。
     render.js 只在 runs 与 text 完全对齐时才按分段渲染，否则自动退回整段样式。
     ------------------------------------------------------------------ */

  var RUN_STYLE_KEYS = ['fontSize', 'weight', 'italic', 'underline', 'color'];

  function runStyle(r) {
    var st = {};
    for (var i = 0; i < RUN_STYLE_KEYS.length; i++) {
      var k = RUN_STYLE_KEYS[i];
      if (r && r[k] !== undefined && r[k] !== null && r[k] !== '') st[k] = r[k];
    }
    return st;
  }

  function sameStyle(a, b) {
    for (var i = 0; i < RUN_STYLE_KEYS.length; i++) {
      var k = RUN_STYLE_KEYS[i];
      if ((a[k] === undefined ? null : a[k]) !== (b[k] === undefined ? null : b[k])) return false;
    }
    return true;
  }

  function runsJoin(runs) {
    var s = '';
    for (var i = 0; i < runs.length; i++) s += (runs[i] && runs[i].text) || '';
    return s;
  }

  function cloneRuns(runs) {
    var out = [];
    if (!Array.isArray(runs)) return out;
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i] || {};
      var o = runStyle(r);
      o.text = r.text === undefined || r.text === null ? '' : String(r.text);
      out.push(o);
    }
    return out;
  }

  function elText(el) {
    return (el.text === undefined || el.text === null) ? '' : String(el.text);
  }

  /** 取元素的分段（永远返回覆盖整段文字、与 text 对齐的数组） */
  ED.runsOf = function (el) {
    var text = elText(el);
    var runs = cloneRuns(el.runs);
    if (!runs.length || runsJoin(runs) !== text) return [{ text: text }];
    return runs;
  };

  /** 是否真的存在差异化样式（全部相同则视作普通文本） */
  ED.hasRuns = function (el) {
    var runs = cloneRuns(el.runs);
    if (!runs.length || runsJoin(runs) !== elText(el)) return false;
    for (var i = 0; i < runs.length; i++) {
      var st = runStyle(runs[i]);
      if (Object.keys(st).length) return true;
    }
    return false;
  };

  /** 把「字符 + 样式」数组压回 runs */
  function charsToRuns(chars) {
    var runs = [], cur = null, buf = '';
    for (var i = 0; i < chars.length; i++) {
      var c = chars[i];
      if (!cur || !sameStyle(cur, c.st)) {
        if (cur && buf) { cur.text = buf; runs.push(cur); }
        cur = Object.assign({}, c.st);
        buf = '';
      }
      buf += c.ch;
    }
    if (cur && buf) { cur.text = buf; runs.push(cur); }
    return runs;
  }

  function runsToChars(runs) {
    var out = [];
    for (var i = 0; i < runs.length; i++) {
      var st = runStyle(runs[i]);
      var t = runs[i].text || '';
      for (var k = 0; k < t.length; k++) out.push({ ch: t[k], st: st });
    }
    return out;
  }
  ED.charsToRuns = charsToRuns;
  ED.runsToChars = runsToChars;

  /** 全部样式一致时清除 runs，保持文档干净 */
  ED.compactRuns = function (el) {
    if (!Array.isArray(el.runs)) return el;
    var runs = cloneRuns(el.runs);
    if (!runs.length) { el.runs = null; return el; }
    var first = runStyle(runs[0]);
    var allSame = runs.every(function (r) { return sameStyle(first, runStyle(r)); });
    if (allSame && !Object.keys(first).length) el.runs = null;
    else el.runs = runs;
    return el;
  };

  /**
   * 给 [start,end) 区间的文字套用样式
   * @param {object} el
   * @param {number} start
   * @param {number} end
   * @param {object} patch {fontSize, weight, italic, underline, color}；值为 null 表示清除该样式
   * @param {string} label 历史记录标签
   */
  ED.applyRunStyle = function (el, start, end, patch, label, opts) {
    if (!el) return false;
    var text = elText(el);
    if (!text) return false;
    start = U.clamp(Math.round(start || 0), 0, text.length);
    end = U.clamp(Math.round(end === undefined ? text.length : end), 0, text.length);
    if (end <= start) return false;

    var chars = runsToChars(ED.runsOf(el));
    for (var i = start; i < end; i++) {
      var st = Object.assign({}, chars[i].st);
      Object.keys(patch || {}).forEach(function (k) {
        if (RUN_STYLE_KEYS.indexOf(k) < 0) return;
        if (patch[k] === null || patch[k] === undefined || patch[k] === '' ||
            (k === 'weight' && patch[k] === 'normal') ||
            (k === 'italic' && patch[k] === false) ||
            (k === 'underline' && patch[k] === false)) {
          delete st[k];
        } else {
          st[k] = patch[k];
        }
      });
      chars[i].st = st;
    }
    var runs = charsToRuns(chars);
    ED.mutate(function () {
      el.runs = runs;
      ED.compactRuns(el);
    }, label || '调整字号', opts);
    return true;
  };

  /** 清除某段的所有局部样式 */
  ED.clearRunStyle = function (el, start, end) {
    if (!el || !Array.isArray(el.runs)) return false;
    var text = elText(el);
    start = U.clamp(Math.round(start || 0), 0, text.length);
    end = U.clamp(Math.round(end === undefined ? text.length : end), 0, text.length);
    if (end <= start) return false;
    var chars = runsToChars(ED.runsOf(el));
    for (var i = start; i < end; i++) chars[i].st = {};
    var runs = charsToRuns(chars);
    ED.mutate(function () {
      if (start === 0 && end === text.length) el.runs = null;
      else { el.runs = runs; ED.compactRuns(el); }
    }, '清除局部样式');
    return true;
  };

  /** 清除整个元素的局部样式 */
  ED.clearAllRuns = function (el) {
    if (!el || !Array.isArray(el.runs)) return false;
    ED.mutate(function () { el.runs = null; }, '清除局部样式');
    return true;
  };

  /** 文字被改写后，把原有分段边界尽量映射到新文字上 ----------------
      策略：保留公共前缀与公共后缀，中间新增/替换的字符继承前一个字符的样式。
      若原元素没有分段，直接返回（无需处理）。 */
  ED.reflowRuns = function (el, newText) {
    if (!el) return;
    var oldText = elText(el);
    var runs = cloneRuns(el.runs);
    if (!runs.length || runsJoin(runs) !== oldText) { el.runs = null; return; }
    newText = newText === undefined || newText === null ? '' : String(newText);
    if (newText === oldText) return;

    var maxP = Math.min(oldText.length, newText.length);
    var p = 0;
    while (p < maxP && oldText.charAt(p) === newText.charAt(p)) p++;
    var s = 0;
    while (s < maxP - p &&
      oldText.charAt(oldText.length - 1 - s) === newText.charAt(newText.length - 1 - s)) s++;

    var chars = runsToChars(runs);
    var midLen = newText.length - p - s;
    var inherit = p > 0 ? Object.assign({}, chars[p - 1].st) : {};
    var mid = [];
    for (var i = 0; i < midLen; i++) mid.push({ ch: newText.charAt(p + i), st: inherit });

    var head = chars.slice(0, p);
    var tail = s > 0 ? chars.slice(chars.length - s) : [];
    var combined = head.concat(mid, tail);
    if (combined.length !== newText.length) { el.runs = null; return; }

    var out = charsToRuns(combined);
    el.runs = out;
    ED.compactRuns(el);
  };

  /* ---------------- 状态 ---------------- */
  ED.setZoom = function (z, silent) {
    ED.zoom = U.clamp(z, 0.2, 12);
    if (!silent) ED.emit('zoom', ED.zoom);
  };
  ED.zoomToFit = function () {
    ED.emit('zoomFit');
  };
  ED.setView = function (v) {
    ED.view = v;
    ED.emit('view', v);
  };

  ED.previewLabels = function () {
    var l = WL.doc.sheetLayout(ED.doc);
    return Math.max(1, l.count);
  };

  ED.setPreviewIndex = function (i) {
    ED.previewIndex = Math.max(0, i || 0);
    ED.emit('change', { reason: 'preview' });
  };

  /* 全局分组预览时点选元素 -> 选中并跳转到该标签 */
  ED.selectFromPreview = function (idx, elId) {
    if (idx !== ED.previewIndex) ED.setPreviewIndex(idx);
    if (elId) ED.select([elId]);
  };

  /* ---------------- 提示 ---------------- */
  function toast(msg) {
    if (WL.ui && WL.ui.toast) WL.ui.toast(msg);
    else console.log(msg);
  }
  ED.toast = toast;

  /* ---------------- 轻提示（供其他模块直接调用） ---------------- */
  WL.toast = toast;
})(window.WL = window.WL || {});
