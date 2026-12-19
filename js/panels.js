/* ==========================================================================
   WebLabel · 右栏属性面板
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk, C = WL.ui.controls;
  var ED = WL.editor;
  var PAN = WL.panels = {};

  var refreshScheduled = false;
  /* V3.1：文字样式「边改边看」的状态
     inTextStyle —— 正在往选中的文字写样式，期间忽略 change 事件，别重建面板
     textUi      —— 当前打开的文字面板里登记的选区/回显回调（由 wrapperText 写入） */
  var inTextStyle = false;
  var textUi = null;
  /* V3.1：文字选区的记忆。画布上的内联框一收起（比如点一下属性面板就失焦提交），
     选区就没了，但用户选那段文字的意思还在——面板重建后要能把这段认回来。 */
  var textSelMem = { id: '', start: 0, end: 0, sample: '' };

  /** 记住 / 取出某个文字元素上一次选中的位置 */
  function rememberTextSel(el, start, end) {
    var text = elTextOf(el);
    start = U.clamp(start | 0, 0, text.length);
    end = U.clamp(end | 0, 0, text.length);
    if (end <= start) { clearTextSel(el); return; }
    textSelMem = { id: el.id, start: start, end: end, sample: text.slice(start, end) };
  }

  function clearTextSel(el) {
    if (el && textSelMem.id !== el.id) return;
    textSelMem = { id: '', start: 0, end: 0, sample: '' };
  }

  /** 从记忆里取回选区；文字被改过就按选中的那段重新定位，找不回来就作废 */
  function recalledTextSel(el) {
    if (!el || textSelMem.id !== el.id || !textSelMem.sample) return null;
    var text = elTextOf(el);
    if (text.slice(textSelMem.start, textSelMem.end) === textSelMem.sample) {
      return { start: textSelMem.start, end: textSelMem.end };
    }
    var at = text.indexOf(textSelMem.sample);
    if (at < 0) return null;
    return { start: at, end: at + textSelMem.sample.length };
  }

  PAN.init = function () {
    function bindTab(id, name) {
      U.$('#' + id).addEventListener('click', function () {
        // 标记为「用户主动点标签」，移动端据此决定要不要展开抽屉
        if (WL.mobile) WL.mobile.userOpenedTab = true;
        switchTab(name);
        if (WL.mobile && WL.mobile.onPanelTab) WL.mobile.onPanelTab(name);
        if (WL.mobile) WL.mobile.userOpenedTab = false;
      });
    }
    bindTab('rtab-props', 'props');
    bindTab('rtab-data', 'data');
    bindTab('rtab-page', 'page');
    bindTab('rtab-print', 'print');
    ED.on('selection', scheduleProps);
    ED.on('change', function (e) {
      // 正在把样式写回选中的文字：不能重建面板，否则正在拖的输入框会丢焦点
      if (inTextStyle) return;
      if (e && (e.reason === 'selection' || e.reason === 'live')) return;
      scheduleProps();
    });
    // 画布内联编辑里的选区变化：记住它，并同步预览条与字号/颜色回显
    ED.on('inlineRange', function (r) {
      if (r && r.id && r.end > r.start) {
        var el = ED.getEl(r.id);
        if (el) rememberTextSel(el, r.start, r.end);
      }
      if (textUi && textUi.syncRange) textUi.syncRange();
    });
    ED.on('doc', function () { PAN.refreshAll(); });
    switchTab('props');
  };

  function switchTab(name) {
    PAN.activeTab = name;
    ['props', 'data', 'page', 'print'].forEach(function (t) {
      U.$('#rtab-' + t).classList.toggle('active', t === name);
      var pane = U.$('#' + t + '-pane');
      if (pane) pane.hidden = (t !== name);
    });
    if (name === 'data' && WL.datapanel) WL.datapanel.render();
    if (name === 'page') renderPagePane();
    if (name === 'print') renderPrintPane();
    if (name === 'props') renderProps();
    // 移动端：切换标签时如果抽屉收起，展开它
    if (WL.mobile && WL.mobile.onPanelTab) WL.mobile.onPanelTab(name);
  }
  PAN.switchTab = switchTab;

  function scheduleProps() {
    if (refreshScheduled) return;
    refreshScheduled = true;
    requestAnimationFrame(function () {
      refreshScheduled = false;
      if (PAN.activeTab === 'props') renderProps();
      if (PAN.activeTab === 'page') renderPagePane();
    });
  }

  PAN.refreshAll = function () {
    if (!ED.doc) return;
    renderProps();
    if (PAN.activeTab === 'page') renderPagePane();
    if (PAN.activeTab === 'print') renderPrintPane();
    if (WL.leftPanel) WL.leftPanel.refresh();
  };

  PAN.refreshGeometry = function () {
    // 拖动时只更新几何数字，避免焦点丢失
    var pane = U.$('#props-pane');
    if (!pane) return;
    var el = ED.selectedEls()[0];
    if (!el) return;
    var fields = pane.querySelectorAll('[data-geo]');
    fields.forEach(function (f) {
      if (document.activeElement === f.querySelector('input')) return;
      var key = f.dataset.geo;
      f.setValue(el[key]);
    });
  };

  PAN.focusProps = function (anchor) {
    switchTab('props');
    setTimeout(function () {
      var node = U.$('#props-pane [data-anchor="' + anchor + '"]');
      if (node) {
        node.scrollIntoView({ block: 'center', behavior: 'smooth' });
        var inp = node.querySelector('textarea,input');
        if (inp) { inp.focus(); inp.select && inp.select(); }
      }
    }, 60);
  };

  /* ==================================================================== */
  /* 属性面板                                                              */
  /* ==================================================================== */
  function renderProps() {
    var pane = U.$('#props-pane');
    if (!pane || !ED.doc) return;
    var scrollTop = pane.scrollTop;
    pane.innerHTML = '';

    var els = ED.selectedEls();
    if (!els.length) {
      pane.appendChild(docProps());
    } else if (els.length > 1) {
      pane.appendChild(multiProps(els));
    } else {
      pane.appendChild(singleProps(els[0]));
    }
    pane.scrollTop = scrollTop;
  }
  PAN.renderProps = renderProps;

  function liveSet(el, key, value) {
    ED.mutateLive(function () { el[key] = value; });
  }
  function commit(label) { ED.commit(label); }

  /* 文档属性（未选中时） */
  function docProps() {
    var doc = ED.doc;
    var wrap = mk('div');
    var nameInput = C.text({
      value: doc.name,
      onInput: function (v) {
        doc.name = v;
        U.$('#doc-name').value = v;
        ED.dirty = true;
      }
    });
    wrap.appendChild(C.section('模板', [
      C.field('名称', nameInput),
      C.field('备注', C.textarea({
        rows: 2, value: doc.note || '', placeholder: '可选，仅用于备注',
        onInput: function (v) { doc.note = v; }
      }))
    ]));

    var layoutSeg = C.segmented({
      value: doc.layout,
      options: [
        { value: 'single', label: '单张' },
        { value: 'sheet', label: '整版' }
      ],
      onInput: function (v) {
        ED.mutate(function () { doc.layout = v; }, '切换排版');
      }
    });

    var stats = mk('div', { class: 'hint', html:
      '元素 <b>' + doc.elements.length + '</b> 个　·　' +
      '标签 <b>' + U.fmtNum(doc.label.width) + ' × ' + U.fmtNum(doc.label.height) + '</b> mm<br />' +
      '纸张 <b>' + doc.paperName + '</b>（' + U.fmtNum(doc.paperWidth) + ' × ' +
      U.fmtNum(doc.paperHeight) + ' mm，' + (doc.direction === 'landscape' ? '横向' : '纵向') + '）'
    });

    wrap.appendChild(C.section('页面', [
      layoutSeg,
      stats,
      mk('button', {
        class: 'btn', style: 'width:100%;margin-top:8px',
        html: '<svg class="i sm" viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8"/></svg> 纸张设置…',
        on: { click: function () { PAN.openPageSetup(); } }
      })
    ]));

    wrap.appendChild(C.section('变量', [
      mk('div', { class: 'hint', html:
        '在文字中使用 <code>{{变量名}}</code>，打印时自动替换。' +
        '支持 <code>{{date}}</code> <code>{{time}}</code> <code>{{seq}}</code>。' }),
      mk('button', {
        class: 'btn', style: 'width:100%;margin-top:8px',
        text: '编辑变量…',
        on: { click: varDialog }
      })
    ]));

    wrap.appendChild(C.section('显示', [
      C.switch({
        label: '显示网格', value: doc.grid.show,
        onInput: function (v) { ED.mutate(function () { doc.grid.show = v; }, '网格显示'); }
      }),
      C.switch({
        label: '对齐到网格', value: doc.grid.snap,
        onInput: function (v) { ED.mutate(function () { doc.grid.snap = v; }, '网格吸附'); }
      }),
      C.field('网格间距', C.select({
        value: String(doc.grid.step),
        options: ['0.5', '1', '2', '2.5', '5', '10'].map(function (v) {
          return { value: v, label: v + ' mm' };
        }),
        onInput: function (v) {
          ED.mutate(function () { doc.grid.step = parseFloat(v); }, '网格间距');
        }
      }))
    ]));

    wrap.appendChild(C.section('快捷键', [
      mk('div', { class: 'hint', html:
        '<code>Ctrl+Z</code> 撤销　<code>Ctrl+Shift+Z</code> 重做<br />' +
        '<code>Ctrl+C/V/X</code> 复制/粘贴/剪切　<code>Ctrl+D</code> 副本<br />' +
        '<code>Tab</code> 切换元素　<code>方向键</code> 微调（Shift 加速）<br />' +
        '<code>Ctrl+0</code> 适应窗口　<code>Ctrl+=</code> 缩放<br />' +
        '<code>Esc</code> 取消选择　<code>Del</code> 删除' })
    ]));
    return wrap;
  }

  /* 多选属性 */
  function multiProps(els) {
    var wrap = mk('div');
    var minX = Math.min.apply(null, els.map(function (e) { return e.x; }));
    var minY = Math.min.apply(null, els.map(function (e) { return e.y; }));
    var maxX = Math.max.apply(null, els.map(function (e) { return e.x + e.w; }));
    var maxY = Math.max.apply(null, els.map(function (e) { return e.y + e.h; }));

    wrap.appendChild(C.section('已选择 ' + els.length + ' 个元素', [
      mk('div', { class: 'hint', html:
        '整体范围 <b>' + U.fmtNum(maxX - minX) + ' × ' + U.fmtNum(maxY - minY) + '</b> mm，' +
        '起点 (' + U.fmtNum(minX) + ', ' + U.fmtNum(minY) + ')' }),
      mk('div', { class: 'input-group', style: 'margin-top:10px;flex-wrap:wrap' }, [
        mk('button', { class: 'btn sm', text: '左对齐', on: { click: function () { ED.align('left'); } } }),
        mk('button', { class: 'btn sm', text: '水平居中', on: { click: function () { ED.align('hcenter'); } } }),
        mk('button', { class: 'btn sm', text: '右对齐', on: { click: function () { ED.align('right'); } } }),
        mk('button', { class: 'btn sm', text: '顶对齐', on: { click: function () { ED.align('top'); } } }),
        mk('button', { class: 'btn sm', text: '垂直居中', on: { click: function () { ED.align('vcenter'); } } }),
        mk('button', { class: 'btn sm', text: '底对齐', on: { click: function () { ED.align('bottom'); } } }),
        mk('button', { class: 'btn sm', text: '水平等距', on: { click: function () { ED.distribute('h'); } } }),
        mk('button', { class: 'btn sm', text: '垂直等距', on: { click: function () { ED.distribute('v'); } } })
      ])
    ]));

    wrap.appendChild(C.section('批量操作', [
      mk('div', { class: 'input-group', style: 'flex-wrap:wrap' }, [
        mk('button', { class: 'btn sm', text: '复制副本', on: { click: function () { ED.duplicate(); } } }),
        mk('button', { class: 'btn sm', text: '置顶', on: { click: function () { ED.toFront(); } } }),
        mk('button', { class: 'btn sm', text: '置底', on: { click: function () { ED.toBack(); } } }),
        mk('button', { class: 'btn sm danger', text: '删除', on: { click: function () { ED.removeElements(); } } })
      ])
    ]));
    return wrap;
  }

  /* 单选属性 */
  function singleProps(el) {
    var wrap = mk('div');
    var typeName = {
      text: '文字', 'barcode-text': '文字', barcode: '条形码', qr: '二维码',
      rect: '矩形', ellipse: '椭圆', line: '直线', image: '图片', table: '表格'
    }[el.type] || '元素';

    var head = mk('div', { class: 'prop-section', style: 'padding-bottom:10px' }, [
      mk('div', { style: 'display:flex;align-items:center;gap:8px;margin-bottom:8px' }, [
        mk('span', { class: 'badge', text: typeName }),
        C.text({
          value: el.name || '', placeholder: '图层名称（可选）',
          onInput: function (v) { el.name = v; if (WL.leftPanel) WL.leftPanel.refresh(); }
        })
      ]),
      mk('div', { class: 'input-group' }, [
        mk('button', {
          class: 'btn icon sm', title: el.locked ? '解锁' : '锁定',
          html: '<svg class="i sm" viewBox="0 0 24 24">' + (el.locked
            ? '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'
            : '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>') + '</svg>',
          on: {
            click: function () {
              ED.mutate(function () { el.locked = !el.locked; }, el.locked ? '解锁' : '锁定');
            }
          }
        }),
        mk('button', {
          class: 'btn icon sm', title: el.visible === false ? '显示' : '隐藏',
          html: '<svg class="i sm" viewBox="0 0 24 24">' + (el.visible === false
            ? '<path d="M3 3l18 18"/><path d="M10.6 5.1A9 9 0 0 1 21 12a9 9 0 0 1-2.2 3.2M6 6.7A9 9 0 0 0 3 12a9 9 0 0 0 12.5 8.3"/>'
            : '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>') + '</svg>',
          on: {
            click: function () {
              ED.mutate(function () { el.visible = el.visible === false; }, '显示/隐藏');
            }
          }
        }),
        mk('button', {
          class: 'btn icon sm', title: '置顶',
          html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M12 4v16M6 10l6-6 6 6"/></svg>',
          on: { click: function () { ED.toFront(); } }
        }),
        mk('button', {
          class: 'btn icon sm', title: '置底',
          html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M12 20V4M6 14l6 6 6-6"/></svg>',
          on: { click: function () { ED.toBack(); } }
        }),
        mk('button', {
          class: 'btn icon sm', title: '删除', style: 'color:var(--danger)',
          html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
          on: { click: function () { ED.removeElements([el.id]); } }
        })
      ])
    ]);
    wrap.appendChild(head);

    /* ---- 位置与尺寸 ---- */
    wrap.appendChild(C.section('位置与尺寸', [
      mk('div', { class: 'input-group' }, [
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: 'X' }),
          attachGeo(C.number({ value: el.x, step: 0.5, unit: null, onInput: function (v) {
            if (el.x === v) return; liveSet(el, 'x', v); refreshCanvas(); scheduleGeo();
          } }), 'x', el)
        ]),
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: 'Y' }),
          attachGeo(C.number({ value: el.y, step: 0.5, onInput: function (v) {
            if (el.y === v) return; liveSet(el, 'y', v); refreshCanvas(); scheduleGeo();
          } }), 'y', el)
        ])
      ]),
      mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '宽 W' }),
          attachGeo(C.number({ value: el.w, step: 0.5, min: 0.5, onInput: function (v) {
            if (el.w === v) return; liveSet(el, 'w', U.clamp(v, 0.2, 5000)); refreshCanvas(); scheduleGeo();
          } }), 'w', el)
        ]),
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '高 H' }),
          attachGeo(C.number({ value: el.h, step: 0.5, min: 0.5, onInput: function (v) {
            if (el.h === v) return; liveSet(el, 'h', U.clamp(v, 0.05, 5000)); refreshCanvas(); scheduleGeo();
          } }), 'h', el)
        ])
      ]),
      mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '旋转 °' }),
          attachGeo(C.number({ value: el.rotation || 0, step: 1, min: -360, max: 360, onInput: function (v) {
            liveSet(el, 'rotation', v); refreshCanvas(); scheduleGeo();
          } }), 'rotation', el)
        ]),
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '不透明度 %' }),
          attachGeo(C.number({ value: Math.round((el.opacity === undefined ? 1 : el.opacity) * 100), step: 5, min: 10, max: 100,
            onInput: function (v) {
              liveSet(el, 'opacity', Math.max(0.05, Math.min(1, v / 100)));
              refreshCanvas(); scheduleGeo();
            } }), 'opacity', el, function (v) { return v * 100; }, function (v) { return v / 100; })
        ])
      ]),
      mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
        mk('button', { class: 'btn sm', text: '水平居中', style: 'flex:1', on: { click: function () { ED.align('hcenter'); } } }),
        mk('button', { class: 'btn sm', text: '垂直居中', style: 'flex:1', on: { click: function () { ED.align('vcenter'); } } })
      ])
    ]));

    /* ---- 类型专属 ---- */
    if (el.type === 'text' || el.type === 'barcode-text') wrapperText(wrap, el);
    else if (el.type === 'barcode') wrapperBarcode(wrap, el);
    else if (el.type === 'qr') wrapperQr(wrap, el);
    else if (el.type === 'rect' || el.type === 'ellipse' || el.type === 'line') wrapperShape(wrap, el);
    else if (el.type === 'image') wrapperImage(wrap, el);
    else if (el.type === 'table') wrapperTable(wrap, el);

    return wrap;
  }

  function attachGeo(node, key, el, toUi, toModel) {
    var wrap = mk('div', { class: 'num-wrap has-steps' });
    wrap.dataset.geo = key;
    wrap.appendChild(node);
    wrap.setValue = function (v) {
      if (document.activeElement === node.input) return;
      node.setValue(toUi ? toUi(v) : v);
    };
    return wrap;
  }

  var geoCommit = U.debounce(function () { ED.commit('调整属性'); }, 500);
  function scheduleGeo() { geoCommit(); }
  function refreshCanvas() { if (WL.canvas) WL.canvas.renderNow(); }

  /* ==================================================================== */
  /* V3.1 文字样式：有选区改选中的字，没选区改整段                          */
  /* ==================================================================== */
  var textStyleCommit = U.debounce(function (label) { ED.commit(label); }, 600);

  function elTextOf(el) {
    return (el.text === undefined || el.text === null) ? '' : String(el.text);
  }

  /** 当前选中的字符区间（画布内联框 > 正文输入框 > 面板选区 > 上次记住的选区） */
  function textRange(el) {
    if (!el || !elTextOf(el)) return null;
    var r = WL.canvas && WL.canvas.inlineSelection ? WL.canvas.inlineSelection() : null;
    if (r && r.id === el.id && r.end > r.start) return { start: r.start, end: r.end };
    var ta = U.$('#props-pane [data-anchor="text-content"] textarea');
    if (ta && document.activeElement === ta && ta.selectionEnd > ta.selectionStart) {
      return { start: ta.selectionStart, end: ta.selectionEnd };
    }
    if (textUi && textUi.elId === el.id && textUi.getRange) {
      var g = textUi.getRange();
      if (g && g.end > g.start) return g;
    }
    return recalledTextSel(el);
  }

  /** 某个样式的实际生效值（run 没写就继承元素本身） */
  function effStyle(el, st, key, dflt) {
    var v = st ? st[key] : undefined;
    if (v === undefined || v === null || v === '') v = el[key];
    if (v === undefined || v === null || v === '') v = dflt;
    return v;
  }

  /** 选区内的样式状态：统一值 or 混合（mixed） */
  function rangeState(el, range) {
    var chars = ED.runsToChars(ED.runsOf(el));
    var from = U.clamp(range.start | 0, 0, chars.length);
    var to = U.clamp(range.end | 0, 0, chars.length);
    var out = {
      n: Math.max(0, to - from),
      fontSize: null, color: null,
      bold: false, italic: false, underline: false,
      mixSize: false, mixColor: false
    };
    if (out.n <= 0) return out;
    var first = chars[from].st;
    var fSize = effStyle(el, first, 'fontSize', 3);
    var fColor = effStyle(el, first, 'color', '#111111');
    var allBold = true, allItalic = true, allUnderline = true;
    for (var i = from; i < to; i++) {
      var st = chars[i].st;
      if (effStyle(el, st, 'fontSize', 3) !== fSize) out.mixSize = true;
      if (effStyle(el, st, 'color', '#111111') !== fColor) out.mixColor = true;
      if (effStyle(el, st, 'weight', 'normal') !== 'bold') allBold = false;
      if (effStyle(el, st, 'italic', false) !== true) allItalic = false;
      if (effStyle(el, st, 'underline', false) !== true) allUnderline = false;
    }
    out.fontSize = out.mixSize ? null : fSize;
    out.color = out.mixColor ? null : fColor;
    out.bold = allBold;
    out.italic = allItalic;
    out.underline = allUnderline;
    return out;
  }

  /** 整段改：清掉每个字上的同名局部样式，让它们继承元素本身的新值 */
  function setWholeStyle(el, patch, label, record) {
    var fn = function () {
      Object.keys(patch).forEach(function (k) {
        el[k] = patch[k];
        if (!Array.isArray(el.runs)) return;
        var chars = ED.runsToChars(ED.runsOf(el));
        chars.forEach(function (c) { delete c.st[k]; });
        el.runs = ED.charsToRuns(chars);
        ED.compactRuns(el);
      });
    };
    if (record) ED.mutate(fn, label);
    else ED.mutateLive(fn);
  }

  /** 改文字样式：有选区只改那几个字，没选区改整段
      opts.record === false 用于连续拖动（先实时生效，停手后合并成一次历史） */
  function setTextStyle(el, patch, label, opts) {
    opts = opts || {};
    var record = opts.record !== false;
    var range = textRange(el);
    var applied = false;
    /* 画布上的内联编辑框是一块纯文本 textarea，压在元素上面，
       改样式时它会把效果挡住。所以只要焦点不在那个框里，就先把编辑收尾，
       让带样式的渲染露出来 —— 这才叫「边改边看」。 */
    if (range && WL.canvas && WL.canvas.inlineSelection) {
      rememberTextSel(el, range.start, range.end);
      var liveSel = WL.canvas.inlineSelection();
      var ta = U.$('.inline-editor');
      if (liveSel && liveSel.id === el.id && (!ta || document.activeElement !== ta)) {
        WL.canvas.endInline();
        var len = elTextOf(el).length;
        range = { start: U.clamp(range.start, 0, len), end: U.clamp(range.end, 0, len) };
        if (range.end <= range.start) range = null;
      }
    }
    inTextStyle = true;
    try {
      if (range) {
        applied = ED.applyRunStyle(el, range.start, range.end, patch, label,
          record ? undefined : { record: false });
      } else {
        setWholeStyle(el, patch, label, record);
        applied = true;
      }
    } finally {
      inTextStyle = false;
    }
    refreshCanvas();
    if (!record && applied) textStyleCommit(label);
    if (textUi && textUi.refresh) textUi.refresh();
    return applied;
  }

  /* 内置可用变量（供「插入变量」菜单使用） */
  var BUILTIN_VARS = [
    { group: '日期时间', items: [
      ['{{date}}', '日期 2026-10-28'],
      ['{{time}}', '时间 14:30'],
      ['{{datetime}}', '日期 + 时间'],
      ['{{yyyy}}', '年 2026'],
      ['{{yy}}', '年 26'],
      ['{{MM}}', '月 10（补零）'],
      ['{{M}}', '月 10'],
      ['{{dd}}', '日 28（补零）'],
      ['{{d}}', '日 28'],
      ['{{HH}}', '时 14（补零）'],
      ['{{H}}', '时 14'],
      ['{{mm}}', '分 30（补零）'],
      ['{{ss}}', '秒 05（补零）'],
      ['{{weekday}}', '星期三'],
      ['{{week}}', '第 44 周']
    ]},
    { group: '序号', items: [
      ['{{seq}}', '当前序号'],
      ['{{seq:4}}', '补零 0001'],
      ['{{seq:1000:4}}', '从 1000 起补零'],
      ['{{count}}', '第几张'],
      ['{{uuid}}', '随机码']
    ]}
  ];
  PAN.BUILTIN_VARS = BUILTIN_VARS;

  /* 「插入变量」按钮：内置变量 + 自定义变量，菜单分组显示 */
  function varMenuButton(onPick) {
    return mk('button', {
      class: 'btn sm', text: '＋ 插入变量', title: '插入数据列 / 日期 / 序号 / 自定义变量',
      on: {
        click: function (e) {
          var items = [];

          /* ① 已导入的数据表：列名放在最前面（最常用） */
          if (WL.data && WL.data.hasData()) {
            var st = WL.data.state;
            var row0 = st.rows[0] || [];
            items.push({
              label: '— 数据表「' + st.name + '」(' + st.rows.length + '行) —',
              disabled: true
            });
            st.headers.forEach(function (h, i) {
              var sample = row0[i] === undefined ? '' : String(row0[i]);
              if (sample.length > 12) sample = sample.slice(0, 12) + '…';
              items.push({
                label: '{{data.' + h + '}}' + (sample ? '　例：' + sample : ''),
                onClick: function () { onPick('{{data.' + h + '}}'); }
              });
            });
            items.push({ type: 'sep' });
            items.push({
              label: '打开数据面板…',
              onClick: function () {
                if (WL.panels) WL.panels.switchTab('data');
                if (WL.mobile && WL.mobile.isMobile()) WL.mobile.openRight('data');
              }
            });
            items.push({ type: 'sep' });
          }

          /* ② 内置变量 */
          BUILTIN_VARS.forEach(function (g) {
            items.push({ label: '— ' + g.group + ' —', disabled: true });
            g.items.forEach(function (it) {
              items.push({
                label: it[1] + '　' + it[0],
                onClick: function () { onPick(it[0]); }
              });
            });
          });

          /* ③ 自定义变量 */
          var custom = Object.keys(ED.doc.variables || {});
          if (custom.length) {
            items.push({ type: 'sep' });
            items.push({ label: '— 自定义变量 —', disabled: true });
            custom.forEach(function (k) {
              var val = ED.doc.variables[k] || '';
              if (val.length > 14) val = val.slice(0, 14) + '…';
              items.push({
                label: '{{' + k + '}}' + (val ? '　= ' + val : ''),
                onClick: function () { onPick('{{' + k + '}}'); }
              });
            });
          }

          items.push({ type: 'sep' });
          items.push({
            label: '编辑变量…',
            onClick: function () { varDialog(); }
          });
          if (!WL.data || !WL.data.hasData()) {
            items.push({
              label: '导入表格数据…',
              onClick: function () {
                if (WL.panels) WL.panels.switchTab('data');
                if (WL.mobile && WL.mobile.isMobile()) WL.mobile.openRight('data');
              }
            });
          }

          var r = e.currentTarget.getBoundingClientRect();
          WL.ui.menu(items, { x: r.left, y: r.bottom + 4 });
        }
      }
    });
  }

  /* ---- 文字 ---- */
  function wrapperText(wrap, el) {
    var textArea = C.textarea({
      rows: 3, value: el.text || '',
      onInput: function (v) { liveSet(el, 'text', v); refreshCanvas(); textGeoCommit(); }
    });
    var body = mk('div', { data: { anchor: 'text-content' } });
    body.appendChild(textArea);
    body.appendChild(mk('div', { class: 'input-group', style: 'margin-top:6px;flex-wrap:wrap' }, [
      varMenuButton(function (token) {
        var ta = textArea;
        var pos = ta.selectionStart === undefined ? ta.value.length : ta.selectionStart;
        var v = ta.value.slice(0, pos) + token + ta.value.slice(pos);
        ta.value = v;
        liveSet(el, 'text', v);
        refreshCanvas();
        textGeoCommit();
        ta.focus();
        try { ta.setSelectionRange(pos + token.length, pos + token.length); } catch (e) { }
      })
    ]));
    body.appendChild(mk('div', { class: 'hint', html:
      '支持 <code>{{date}}</code> <code>{{yyyy}}</code> <code>{{MM}}</code> <code>{{dd}}</code> ' +
      '<code>{{time}}</code> <code>{{seq}}</code> 以及自定义变量。' }));
    wrap.appendChild(C.section('内容', [body]));

    var fontSelect = C.select({
      value: el.font,
      options: WL.doc.FONTS.map(function (f) { return { value: f.id, label: f.name }; }),
      onInput: function (v) {
        ED.mutate(function () { el.font = v; }, '字体');
      }
    });

    var sizeLabel = mk('div', {
      class: 'size-label',
      style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '字号 (mm)'
    });
    var sizeInput = C.number({
      value: el.fontSize, step: 0.5, min: 0.5,
      onInput: function (v) {
        setTextStyle(el, { fontSize: Math.max(0.5, v) }, '字号', { record: false });
      }
    });
    sizeInput.dataset.anchor = 'font-size';
    var sizeRow = mk('div', { class: 'input-group' }, [
      mk('div', { class: 'grow' }, [
        sizeLabel,
        sizeInput
      ]),
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '行距' }),
        C.number({
          value: el.lineHeight || 1.25, step: 0.05, min: 0.6,
          onInput: function (v) { liveSet(el, 'lineHeight', Math.max(0.6, v)); refreshCanvas(); textGeoCommit(); }
        })
      ])
    ]);

    /* 粗体 / 斜体 / 下划线：有选区只作用在选中的字上，没选区改整段 */
    function styleToggle(key, on, off) {
      var r = textRange(el);
      var st = r ? rangeState(el, r) : null;
      var cur = st ? st[key === 'weight' ? 'bold' : key] : (el[key] === on);
      var label = key === 'weight' ? '字重' : (key === 'italic' ? '斜体' : '下划线');
      var patch = {};
      patch[key] = cur ? off : on;
      setTextStyle(el, patch, label);
    }

    var boldBtn = mk('button', {
      class: 'btn icon sm', title: '加粗（选中文字时只加粗选中的字）',
      html: '<svg class="i sm" viewBox="0 0 24 24" style="stroke-width:2.4"><path d="M7 5h6a4 4 0 0 1 0 8H7zM7 13h7a4 4 0 0 1 0 8H7z"/></svg>',
      on: { click: function () { styleToggle('weight', 'bold', 'normal'); } }
    });
    var italicBtn = mk('button', {
      class: 'btn icon sm', title: '斜体（选中文字时只作用选中的字）',
      html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M15 4h-4M13 20H9M14 4l-4 16"/></svg>',
      on: { click: function () { styleToggle('italic', true, false); } }
    });
    var underlineBtn = mk('button', {
      class: 'btn icon sm', title: '下划线（选中文字时只作用选中的字）',
      html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/></svg>',
      on: { click: function () { styleToggle('underline', true, false); } }
    });

    boldBtn.dataset.anchor = 'bold';
    italicBtn.dataset.anchor = 'italic';
    underlineBtn.dataset.anchor = 'underline';

    var tools = mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
      boldBtn, italicBtn, underlineBtn,
      mk('span', { style: 'width:6px' }),
      C.segmented({
        value: el.align,
        options: [
          { value: 'left', title: '左对齐', icon: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 6h16M4 12h9M4 18h16"/></svg>' },
          { value: 'center', title: '居中', icon: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 6h16M8 12h8M4 18h16"/></svg>' },
          { value: 'right', title: '右对齐', icon: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 6h16M11 12h9M4 18h16"/></svg>' }
        ],
        onInput: function (v) { ED.mutate(function () { el.align = v; }, '对齐'); }
      })
    ]);

    var valignSeg = C.segmented({
      value: el.valign || 'middle',
      options: [
        { value: 'top', label: '上' },
        { value: 'middle', label: '中' },
        { value: 'bottom', label: '下' }
      ],
      onInput: function (v) { ED.mutate(function () { el.valign = v; }, '垂直对齐'); }
    });

    var letterRow = C.number({
      value: el.letterSpacing || 0, step: 0.1,
      onInput: function (v) { liveSet(el, 'letterSpacing', v); refreshCanvas(); textGeoCommit(); }
    });

    var colorField = C.color({
      value: el.color, fallback: '#111111',
      onInput: function (v) { setTextStyle(el, { color: v }, '文字颜色', { record: false }); }
    });
    colorField.dataset.anchor = 'text-color';

    wrap.appendChild(C.section('排版', [
      C.field('字体', fontSelect),
      sizeRow,
      tools,
      mk('div', { class: 'field', style: 'margin-top:8px' }, [mk('label', { text: '垂直' }), valignSeg]),
      C.field('字距 mm', letterRow),
      C.field('文字颜色', colorField),
      C.field('背景色', C.color({
        value: el.bgColor || 'transparent', allowTransparent: true, fallback: '#ffffff',
        onInput: function (v) { liveSet(el, 'bgColor', v); refreshCanvas(); textGeoCommit(); }
      })),
      mk('div', { class: 'field', style: 'margin-top:4px' }),
      C.switch({
        label: '自动换行', value: el.wrap,
        onInput: function (v) { ED.mutate(function () { el.wrap = v; }, '自动换行'); }
      }),
      C.switch({
        label: '自动缩放字号', value: el.autoFit !== false,
        onInput: function (v) { ED.mutate(function () { el.autoFit = v; }, '自动缩放'); }
      }),
      mk('div', { class: 'hint', html:
        '先<b>选几个字</b>（画布上双击文字后拖选，或在下框点文字块），' +
        '再拉上面的字号 / 改颜色 / 点加粗，就<b>只作用在选中的文字</b>上；' +
        '没选文字时改的就是整段。' })
    ]));

    /* 选区一变，字号框、颜色、粗斜下划线的回显跟着变 */
    function syncStyleUi() {
      var r = textRange(el);
      var st = r ? rangeState(el, r) : null;
      sizeLabel.textContent = '字号 (mm)' + (r ? ' · 局部' : '');
      sizeLabel.classList.toggle('is-local', !!r);
      if (r && st && !st.mixSize && st.fontSize) sizeInput.setValue(st.fontSize);
      if (!r) sizeInput.setValue(el.fontSize);
      if (r && st && !st.mixColor && st.color) colorField.setValue(st.color);
      if (!r) colorField.setValue(el.color);
      var b = st ? st.bold : (el.weight === 'bold');
      var i = st ? st.italic : !!el.italic;
      var u = st ? st.underline : !!el.underline;
      boldBtn.classList.toggle('active', !!b);
      italicBtn.classList.toggle('active', !!i);
      underlineBtn.classList.toggle('active', !!u);
    }

    /* 注册给 setTextStyle / 内联选区事件回调 */
    textUi = {
      elId: el.id,
      getRange: null,          /* 由 runSection 填：面板预览里选的那一段 */
      syncRange: null,         /* 由 runSection 填：把画布选区同步过来 */
      refresh: syncStyleUi
    };
    syncStyleUi();

    /* ---- 局部样式（只改选中的几个字） ---- */
    wrap.appendChild(runSection(el));
    syncStyleUi();
  }

  /* ==================================================================== */
  /* 局部样式：选区可视化 + 一键清样式（改样式本身走上面的「排版」区）      */
  /* ==================================================================== */
  function runSection(el) {
    var text = el.text === undefined || el.text === null ? '' : String(el.text);
    /* 默认不预选：这是「局部」样式，一进来全选会让人误以为整段都已选好 */
    var sel = { start: 0, end: 0 };
    var hasSel = false;   /* 用户是否真的选了一段 */
    var box = mk('div', { data: { anchor: 'text-runs' } });

    /* 预览条：把正文按颜色/字号可视化，方便看出改了哪几个字 */
    var preview = mk('div', { class: 'run-preview' });
    var info = mk('div', { class: 'hint', style: 'margin-top:6px' });

    /* 把面板里的选区登记出去，让字号 / 颜色 / 加粗都认这段 */
    function publish() {
      if (textUi && textUi.elId === el.id) {
        textUi.getRange = function () {
          return hasSel && sel.end > sel.start ? { start: sel.start, end: sel.end } : null;
        };
        textUi.syncRange = syncFromInline;
        textUi.preview = renderPreview;
        if (textUi.refresh) textUi.refresh();
      }
    }

    function renderPreview() {
      preview.innerHTML = '';
      if (!text) {
        preview.appendChild(mk('span', { class: 'run-empty', text: '暂无文字' }));
        return;
      }
      var runs = WL.editor.runsOf(el);
      var pos = 0;
      runs.forEach(function (r) {
        var rt = r.text || '';
        /* 每次迭代都要拷一份区间，否则闭包共享 pos，点哪一块都选中最后一块 */
        var from = pos;
        var to = pos + rt.length;
        var node = mk('span', { class: 'run-token', text: rt });
        node.dataset.from = from;
        node.dataset.to = to;
        node.style.fontSize = Math.max(9, Math.min(28, (r.fontSize || el.fontSize || 3) * 3.4)) + 'px';
        if (r.weight === 'bold' || (r.weight === undefined && el.weight === 'bold')) node.style.fontWeight = '700';
        if (r.italic || (r.italic === undefined && el.italic)) node.style.fontStyle = 'italic';
        if (r.underline || (r.underline === undefined && el.underline)) node.style.textDecoration = 'underline';
        node.style.color = r.color || el.color || '#111';
        /* 选区与这一块有交集就高亮（选区可能只落在块中间几个字上） */
        if (hasSel && from < sel.end && to > sel.start) node.classList.add('in-sel');
        node.title = '第 ' + (from + 1) + '–' + to + ' 个字符' +
          (r.fontSize ? '　字号 ' + r.fontSize + 'mm' : '');
        node.addEventListener('click', function () {
          selectRange(from, to);
          renderPreview();
        });
        preview.appendChild(node);
        pos += rt.length;
      });
    }

    var startInput = C.number({ value: 1, step: 1, min: 1, max: Math.max(1, text.length),
      onInput: function (v) {
        var s = U.clamp(Math.round(v) - 1, 0, text.length);
        var e = sel.end > s ? sel.end : Math.min(text.length, s + 1);
        selectRange(s, e);
        renderPreview();
      } });
    var endInput = C.number({ value: Math.max(1, text.length), step: 1, min: 1, max: Math.max(1, text.length),
      onInput: function (v) {
        var e = U.clamp(Math.round(v), 1, text.length);
        var s = sel.start < e ? sel.start : Math.max(0, e - 1);
        selectRange(s, e);
        renderPreview();
      } });

    function syncSelInputs() {
      startInput.setValue(sel.start + 1);
      endInput.setValue(sel.end);
      updateInfo();
    }

    function updateInfo() {
      if (!text) { info.className = 'hint'; info.innerHTML = '这个文字元素还没有内容。'; return; }
      if (!hasSel) {
        info.className = 'hint warn';
        info.innerHTML = '还没选中文字。点上面的文字块、改「从第几个字」/「到第几个字」，' +
          '或者双击画布上的文字直接拖选。选中后，上面的字号 / 颜色 / 加粗就只作用在这几个字上。';
        return;
      }
      var n = sel.end - sel.start;
      if (n <= 0) {
        info.className = 'hint warn';
        info.innerHTML = '还没有选中文字，点上面的文字块即可选中。';
        return;
      }
      info.className = 'hint';
      info.innerHTML = '已选中 <b>' + n + '</b> 个字：<code>' +
        U.escapeHtml(text.slice(sel.start, sel.end).slice(0, 24)) +
        (n > 24 ? '…' : '') + '</code>　→ 现在改字号 / 颜色 / 加粗只作用在这几个字上。';
    }

    /* 双击画布文字拖选时，把选区同步到面板 */
    var syncFromInline = function () {
      var r = WL.canvas && WL.canvas.inlineSelection ? WL.canvas.inlineSelection() : null;
      if (r && r.id === el.id && r.end > r.start) {
        selectRange(r.start, r.end);
        renderPreview();
        return;
      }
      var t = U.$('#props-pane [data-anchor="text-content"] textarea');
      if (t && document.activeElement === t && t.selectionEnd > t.selectionStart) {
        selectRange(t.selectionStart, t.selectionEnd);
        renderPreview();
      }
    };

    /* 选中一段（点预览条、改起止数字、从画布取选区都走这里） */
    function selectRange(from, to) {
      sel.start = U.clamp(Math.round(from), 0, text.length);
      sel.end = U.clamp(Math.round(to), 0, text.length);
      if (sel.end <= sel.start) sel.end = Math.min(text.length, sel.start + 1);
      hasSel = sel.end > sel.start;
      if (hasSel) rememberTextSel(el, sel.start, sel.end);
      syncSelInputs();
      renderPreview();
      publish();
    }

    function clearSel() {
      sel.start = 0; sel.end = 0; hasSel = false;
      clearTextSel(el);
      syncSelInputs();
      renderPreview();
      publish();
    }

    /* 放大 / 缩小选中的字（按倍数直接改，不用先填数字再确认） */
    function scaleSel(factor, label) {
      if (!hasSel || sel.end <= sel.start) { WL.toast('先选中要调整的文字', 'warn'); return; }
      inTextStyle = true;
      try {
        var chars = ED.runsToChars(ED.runsOf(el));
        for (var i = sel.start; i < sel.end && i < chars.length; i++) {
          var st = Object.assign({}, chars[i].st);
          var base = st.fontSize !== undefined && st.fontSize !== null && st.fontSize !== ''
            ? st.fontSize : (el.fontSize || 3);
          st.fontSize = U.round(Math.max(0.5, base * factor), 2);
          if (st.fontSize === (el.fontSize || 3)) delete st.fontSize;
          chars[i].st = st;
        }
        var runs = ED.charsToRuns(chars);
        ED.mutate(function () {
          el.runs = runs;
          ED.compactRuns(el);
        }, label);
      } finally {
        inTextStyle = false;
      }
      refreshCanvas();
      publish();
    }

    var bigBtn = mk('button', {
      class: 'btn sm', text: '放大', title: '把选中的字按 1.2 倍放大',
      on: { click: function () { scaleSel(1.2, '局部放大'); } }
    });
    var smallBtn = mk('button', {
      class: 'btn sm', text: '缩小', title: '把选中的字按 1.2 倍缩小',
      on: { click: function () { scaleSel(1 / 1.2, '局部缩小'); } }
    });

    var resetBtn = mk('button', {
      class: 'btn sm', text: '还原这段',
      on: {
        click: function () {
          if (!hasSel || sel.end <= sel.start) { WL.toast('先选中要还原的文字', 'warn'); return; }
          ED.clearRunStyle(el, sel.start, sel.end);
          refreshCanvas();
          publish();
        }
      }
    });
    var resetAllBtn = mk('button', {
      class: 'btn sm', text: '全部还原',
      on: {
        click: function () {
          if (!WL.editor.hasRuns(el)) { WL.toast('这段文字本来就是统一格式', 'info'); return; }
          ED.clearAllRuns(el);
          refreshCanvas();
          publish();
        }
      }
    });

    box.appendChild(preview);
    box.appendChild(mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '从第几个字' }),
        startInput
      ]),
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '到第几个字' }),
        endInput
      ])
    ]));
    box.appendChild(mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
      mk('button', {
        class: 'btn sm', text: '取当前选中', title: '从画布上的文字编辑框里取当前选区',
        on: { click: syncFromInline }
      }),
      mk('button', {
        class: 'btn sm', text: '全选',
        on: { click: function () { selectRange(0, text.length); } }
      }),
      mk('button', {
        class: 'btn sm', text: '取消选中',
        on: { click: clearSel }
      })
    ]));
    box.appendChild(mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
      bigBtn, smallBtn, resetBtn, resetAllBtn
    ]));
    box.appendChild(info);

    /* 面板重建时把选区认回来，顺序是：
       1. 画布上正开着的内联框选区（刚双击进去拖选）
       2. 上一次记住的选区（内联框失焦收起后仍在）
       否则选区一重建就丢，预览条和提示会退回「还没选中」 */
    var live = WL.canvas && WL.canvas.inlineSelection ? WL.canvas.inlineSelection() : null;
    var restore = (live && live.id === el.id && live.end > live.start)
      ? { start: live.start, end: live.end }
      : recalledTextSel(el);
    if (restore) {
      sel.start = U.clamp(restore.start, 0, text.length);
      sel.end = U.clamp(restore.end, 0, text.length);
      hasSel = sel.end > sel.start;
      if (hasSel) rememberTextSel(el, sel.start, sel.end);
      syncSelInputs();
    }

    renderPreview();
    updateInfo();
    /* 把选区登记给「排版」区，字号 / 颜色 / 加粗就能直接用这段 */
    publish();

    return C.section('局部样式', [box]);
  }
  var textGeoCommit = U.debounce(function () { ED.commit('编辑文字'); }, 600);

  /* ---- 条形码 ---- */
  function wrapperBarcode(wrap, el) {
    var input = C.text({
      value: el.text,
      placeholder: '输入要编码的内容',
      onInput: function (v) { liveSet(el, 'text', v); refreshCanvas(); barcodeCommit(); }
    });

    var fmtSelect = C.select({
      value: el.format,
      options: WL.barcode.formats.map(function (f) {
        return { value: f.id, label: f.name };
      }),
      onInput: function (v) {
        ED.mutate(function () { el.format = v; }, '条码类型');
        setTimeout(updateStatus, 0);
      }
    });

    var status = mk('div', { class: 'hint', style: 'display:none' });
    function updateStatus() {
      var res = WL.barcode.svg(el.text, el.format, {});
      if (res.ok) {
        status.style.display = 'none';
      } else {
        status.style.display = 'block';
        status.className = 'hint warn';
        var tip = WL.barcode.hint(el.format);
        status.innerHTML = '⚠ ' + U.escapeHtml(res.error || '编码失败') +
          (tip ? '<br />' + U.escapeHtml(tip) : '');
      }
    }
    setTimeout(updateStatus, 0);
    input.addEventListener('input', function () { setTimeout(updateStatus, 0); });
    fmtSelect.addEventListener('change', function () { setTimeout(updateStatus, 0); });

    var content = mk('div', { data: { anchor: 'barcode-content' } }, [
      input, mk('div', { style: 'height:8px' }), fmtSelect,
      mk('div', { class: 'input-group', style: 'margin-top:8px;flex-wrap:wrap' }, [
        varMenuButton(function (token) {
          var ta = input;
          var pos = ta.selectionStart === undefined ? ta.value.length : ta.selectionStart;
          var v = ta.value.slice(0, pos) + token + ta.value.slice(pos);
          ta.value = v;
          liveSet(el, 'text', v);
          refreshCanvas();
          barcodeCommit();
          setTimeout(updateStatus, 0);
          ta.focus();
        })
      ]),
      status
    ]);
    wrap.appendChild(C.section('条码内容', [content]));

    wrap.appendChild(C.section('外观', [
      C.switch({
        label: '显示文字', value: el.showText,
        onInput: function (v) { ED.mutate(function () { el.showText = v; }, '显示文字'); }
      }),
      C.field('文字字号 mm', C.number({
        value: el.textSize, step: 0.2, min: 1,
        onInput: function (v) { liveSet(el, 'textSize', v); refreshCanvas(); barcodeCommit(); }
      })),
      C.field('条码颜色', C.color({
        value: el.color, fallback: '#111111',
        onInput: function (v) { liveSet(el, 'color', v); refreshCanvas(); barcodeCommit(); }
      })),
      C.field('背景色', C.color({
        value: el.background, allowTransparent: true,
        onInput: function (v) { liveSet(el, 'background', v); refreshCanvas(); barcodeCommit(); }
      })),
      mk('div', { class: 'hint', html:
        '条形码宽度由「宽 W」决定，条高自动占满剩余高度。<br />' +
        'EAN-13 / UPC 的校验位会自动计算。' })
    ]));
  }
  var barcodeCommit = U.debounce(function () { ED.commit('编辑条码'); }, 600);

  /* ---- 二维码 ---- */
  function wrapperQr(wrap, el) {
    var input = C.textarea({
      rows: 3, value: el.text,
      placeholder: '文本 / 网址 / 电话 / vCard',
      onInput: function (v) { liveSet(el, 'text', v); refreshCanvas(); qrCommit(); }
    });
    var content = mk('div', { data: { anchor: 'qr-content' } }, [input]);
    wrap.appendChild(C.section('二维码内容', [
      content,
      mk('div', { class: 'hint', html:
        '支持网址、纯文本、数字、打电话（<code>tel:</code>）、WiFi、vCard 等。' +
        '中文内容会自动使用 UTF-8 编码。' }),
      mk('div', { class: 'input-group', style: 'margin-top:8px;flex-wrap:wrap' }, [
        varMenuButton(function (token) { ins(token); })
      ])
    ]));

    function ins(token) {
      var ta = input;
      var pos = ta.selectionStart || ta.value.length;
      var v = ta.value.slice(0, pos) + token + ta.value.slice(pos);
      ta.value = v;
      liveSet(el, 'text', v);
      refreshCanvas();
      qrCommit();
    }

    wrap.appendChild(C.section('二维码设置', [
      C.field('纠错等级', C.select({
        value: el.ecLevel || 'M',
        options: [
          { value: 'L', label: 'L · 7%（内容多时）' },
          { value: 'M', label: 'M · 15%（推荐）' },
          { value: 'Q', label: 'Q · 25%' },
          { value: 'H', label: 'H · 30%（可加 Logo）' }
        ],
        onInput: function (v) { ED.mutate(function () { el.ecLevel = v; }, '纠错等级'); }
      })),
      C.field('静区（模块）', C.number({
        value: el.quiet === undefined ? 2 : el.quiet, step: 1, min: 0, max: 8,
        onInput: function (v) { liveSet(el, 'quiet', v); refreshCanvas(); qrCommit(); }
      })),
      C.field('码颜色', C.color({
        value: el.color, fallback: '#111111',
        onInput: function (v) { liveSet(el, 'color', v); refreshCanvas(); qrCommit(); }
      })),
      C.field('背景色', C.color({
        value: el.background, allowTransparent: true,
        onInput: function (v) { liveSet(el, 'background', v); refreshCanvas(); qrCommit(); }
      }))
    ]));
  }
  var qrCommit = U.debounce(function () { ED.commit('编辑二维码'); }, 600);

  /* ---- 形状 ---- */
  function wrapperShape(wrap, el) {
    if (el.type !== 'line') {
      wrap.appendChild(C.section('填充与描边', [
        C.field('填充', C.color({
          value: el.fill || 'transparent', allowTransparent: true, fallback: '#eef2ff',
          onInput: function (v) { liveSet(el, 'fill', v); refreshCanvas(); shapeCommit(); }
        })),
        C.field('描边', C.color({
          value: el.stroke, allowTransparent: true, fallback: '#111111',
          onInput: function (v) { liveSet(el, 'stroke', v); refreshCanvas(); shapeCommit(); }
        })),
        C.field('线宽 mm', C.number({
          value: el.strokeWidth, step: 0.1, min: 0,
          onInput: function (v) { liveSet(el, 'strokeWidth', Math.max(0, v)); refreshCanvas(); shapeCommit(); }
        })),
        el.type === 'rect' ? C.field('圆角 mm', C.number({
          value: el.radius || 0, step: 0.5, min: 0,
          onInput: function (v) { liveSet(el, 'radius', Math.max(0, v)); refreshCanvas(); shapeCommit(); }
        })) : null,
        C.field('线型', C.select({
          value: el.dash || 'solid',
          options: [
            { value: 'solid', label: '实线' },
            { value: 'dashed', label: '虚线' },
            { value: 'dotted', label: '点线' }
          ],
          onInput: function (v) { ED.mutate(function () { el.dash = v; }, '线型'); }
        }))
      ]));
    } else {
      wrap.appendChild(C.section('线条', [
        C.field('颜色', C.color({
          value: el.stroke, fallback: '#111111',
          onInput: function (v) { liveSet(el, 'stroke', v); refreshCanvas(); shapeCommit(); }
        })),
        C.field('线宽 mm', C.number({
          value: el.strokeWidth, step: 0.1, min: 0.1,
          onInput: function (v) { liveSet(el, 'strokeWidth', Math.max(0.1, v)); refreshCanvas(); shapeCommit(); }
        })),
        C.field('线型', C.select({
          value: el.dash || 'solid',
          options: [
            { value: 'solid', label: '实线' },
            { value: 'dashed', label: '虚线' },
            { value: 'dotted', label: '点线' }
          ],
          onInput: function (v) { ED.mutate(function () { el.dash = v; }, '线型'); }
        })),
        C.switch({
          label: '垂直线条', value: el.lineDir === 'v',
          onInput: function (v) {
            ED.mutate(function () {
              el.lineDir = v ? 'v' : 'h';
              var t = el.w; el.w = el.h; el.h = t;
            }, '线条方向');
          }
        })
      ]));
    }
  }
  var shapeCommit = U.debounce(function () { ED.commit('编辑形状'); }, 600);

  /* ---- 图片 ---- */
  function wrapperImage(wrap, el) {
    var zone = mk('div', { class: 'dropzone', html: '点击选择图片<br /><span style="font-size:11px">或拖入此处（PNG / JPG / SVG）</span>' });
    var fileInput = mk('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    wrap.appendChild(C.section('图片', [
      zone, fileInput,
      el.src ? mk('button', {
        class: 'btn danger sm', style: 'margin-top:8px;width:100%', text: '移除图片',
        on: {
          click: function () { ED.mutate(function () { el.src = ''; }, '移除图片'); }
        }
      }) : null
    ]));

    function loadFile(file) {
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) { WL.toast('图片过大（>8MB）', 'err'); return; }
      U.readFile(file, 'dataurl').then(function (dataUrl) {
        var img = new Image();
        img.onload = function () {
          ED.mutate(function () {
            el.src = dataUrl;
            if (el.keepRatio !== false) {
              var ratio = img.width / img.height;
              var newH = el.w / ratio;
              if (el.h !== newH) el.h = U.round(newH, 2);
            }
          }, '添加图片');
        };
        img.src = dataUrl;
      });
    }
    zone.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () { loadFile(fileInput.files[0]); });
    zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('drag'); });
    zone.addEventListener('dragleave', function () { zone.classList.remove('drag'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault(); zone.classList.remove('drag');
      loadFile(e.dataTransfer.files[0]);
    });

    wrap.appendChild(C.section('显示方式', [
      C.field('填充模式', C.select({
        value: el.fit || 'contain',
        options: [
          { value: 'contain', label: '完整显示（留白）' },
          { value: 'cover', label: '裁剪填满' },
          { value: 'fill', label: '拉伸填满' }
        ],
        onInput: function (v) { ED.mutate(function () { el.fit = v; }, '图片填充'); }
      })),
      C.field('圆角 mm', C.number({
        value: el.radius || 0, step: 0.5, min: 0,
        onInput: function (v) { liveSet(el, 'radius', v); refreshCanvas(); shapeCommit(); }
      }))
    ]));
  }

  /* ==================================================================== */
  /* 表格元素                                                              */
  /* ==================================================================== */
  function wrapperTable(wrap, el) {
    WL.doc.normalizeTable(el);

    /* ---- 行列数 ---- */
    var rowInput = C.number({
      value: el.rows, step: 1, min: 1, max: 40,
      onInput: function (v) { resizeTable(el, Math.round(v), el.cols); }
    });
    var colInput = C.number({
      value: el.cols, step: 1, min: 1, max: 20,
      onInput: function (v) { resizeTable(el, el.rows, Math.round(v)); }
    });

    var sizeRow = mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '行数' }),
        rowInput
      ]),
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '列数' }),
        colInput
      ])
    ]);

    var gridWrap = mk('div', { class: 'tbl-editor-wrap' });
    var grid = mk('div', { class: 'tbl-editor' });

    function renderGrid() {
      grid.innerHTML = '';
      WL.doc.normalizeTable(el);
      grid.style.gridTemplateColumns = 'repeat(' + el.cols + ', minmax(0, 1fr))';
      for (var r = 0; r < el.rows; r++) {
        for (var c = 0; c < el.cols; c++) {
          (function (rr, cc) {
            var cell = mk('div', {
              class: 'tbl-editor-cell' + (el.header && rr === 0 ? ' is-header' : ''),
              contenteditable: 'true',
              spellcheck: 'false',
              text: el.cells[rr][cc] === '' ? '' : el.cells[rr][cc]
            });
            cell.addEventListener('focus', function () {
              currentCell = { r: rr, c: cc };
              highlight();
            });
            cell.addEventListener('input', function () {
              el.cells[rr][cc] = cell.textContent;
              ED.mutateLive(function () { el.cells[rr][cc] = cell.textContent; });
              refreshCanvas();
              tableCommit();
            });
            cell.addEventListener('keydown', function (e) {
              e.stopPropagation();
              var dr = 0, dc = 0;
              if (e.key === 'Enter') { e.preventDefault(); dr = e.shiftKey ? -1 : 1; }
              else if (e.key === 'Tab') { e.preventDefault(); dc = e.shiftKey ? -1 : 1; }
              else if (e.key === 'ArrowDown' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); dr = 1; }
              else if (e.key === 'ArrowUp' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); dr = -1; }
              else return;
              var nr = rr + dr, nc = cc + dc;
              if (nr < 0) nr = el.rows - 1;
              if (nr >= el.rows) nr = 0;
              if (nc < 0) nc = el.cols - 1;
              if (nc >= el.cols) nc = 0;
              focusCell(nr, nc);
            });
            cell.addEventListener('paste', function (e) {
              e.preventDefault();
              var txt = (e.clipboardData || window.clipboardData).getData('text');
              if (!txt) return;
              // 粘贴成多行多列时，从当前格开始铺开
              var lines = txt.replace(/\r/g, '').split('\n');
              if (lines.length && lines[lines.length - 1] === '') lines.pop();
              var matrix = lines.map(function (ln) { return ln.split('\t'); });
              if (matrix.length === 1 && matrix[0].length === 1) {
                document.execCommand('insertText', false, txt);
                return;
              }
              ED.mutate(function () {
                for (var i = 0; i < matrix.length; i++) {
                  for (var j = 0; j < matrix[i].length; j++) {
                    var rr2 = rr + i, cc2 = cc + j;
                    if (rr2 < el.rows && cc2 < el.cols) el.cells[rr2][cc2] = matrix[i][j];
                  }
                }
              }, '粘贴表格内容');
              refreshCanvas();
              renderGrid();
            });
            grid.appendChild(cell);
          })(r, c);
        }
      }
      highlight();
    }

    var currentCell = { r: 0, c: 0 };
    function highlight() {
      var cells = grid.querySelectorAll('.tbl-editor-cell');
      for (var i = 0; i < cells.length; i++) {
        cells[i].classList.toggle('is-current',
          i === currentCell.r * el.cols + currentCell.c);
      }
    }
    function focusCell(r, c) {
      var cells = grid.querySelectorAll('.tbl-editor-cell');
      var node = cells[r * el.cols + c];
      if (node) { node.focus(); currentCell = { r: r, c: c }; highlight(); }
    }

    gridWrap.appendChild(grid);

    /* ---- 行列操作按钮 ---- */
    var ops = mk('div', { class: 'input-group', style: 'margin-top:6px;flex-wrap:wrap' }, [
      mk('button', {
        class: 'btn sm', text: '+ 行',
        on: { click: function () { resizeTable(el, el.rows + 1, el.cols); } }
      }),
      mk('button', {
        class: 'btn sm', text: '+ 列',
        on: { click: function () { resizeTable(el, el.rows, el.cols + 1); } }
      }),
      mk('button', {
        class: 'btn sm', text: '删末行',
        on: { click: function () { resizeTable(el, Math.max(1, el.rows - 1), el.cols); } }
      }),
      mk('button', {
        class: 'btn sm', text: '删末列',
        on: { click: function () { resizeTable(el, el.rows, Math.max(1, el.cols - 1)); } }
      })
    ]);

    var applyBtn = mk('button', {
      class: 'btn sm primary', text: '按此数量重建表格',
      on: {
        click: function () {
          var r = Math.round(parseFloat(rowInput.input.value) || el.rows);
          var c = Math.round(parseFloat(colInput.input.value) || el.cols);
          resizeTable(el, r, c);
        }
      }
    });

    wrap.appendChild(C.section('表格内容', [
      mk('div', { class: 'hint', html:
        '表格 <b>' + el.rows + ' × ' + el.cols + '</b>，点格子直接改内容；' +
        '回车下一行、Tab 下一列，支持从 Excel 粘贴。' }),
      sizeRow,
      mk('div', { class: 'input-group', style: 'margin-top:6px' }, [applyBtn]),
      gridWrap,
      ops
    ]));

    /* ---- 样式 ---- */
    wrap.appendChild(C.section('表格样式', [
      C.switch({
        label: '首行为表头', value: el.header !== false,
        onInput: function (v) {
          ED.mutate(function () { el.header = v; }, '表格表头');
          renderGrid();
        }
      }),
      C.field('字体', C.select({
        value: el.font,
        options: WL.doc.FONTS.map(function (f) { return { value: f.id, label: f.name }; }),
        onInput: function (v) { ED.mutate(function () { el.font = v; }, '表格字体'); }
      })),
      mk('div', { class: 'input-group' }, [
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '字号 (mm)' }),
          C.number({
            value: el.fontSize, step: 0.5, min: 0.5,
            onInput: function (v) { liveSet(el, 'fontSize', Math.max(0.5, v)); refreshCanvas(); tableCommit(); }
          })
        ]),
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '行距' }),
          C.number({
            value: el.lineHeight || 1.2, step: 0.05, min: 0.6,
            onInput: function (v) { liveSet(el, 'lineHeight', Math.max(0.6, v)); refreshCanvas(); tableCommit(); }
          })
        ])
      ]),
      mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
        mk('button', {
          class: 'btn icon sm' + (el.weight === 'bold' ? ' active' : ''), title: '加粗',
          html: '<svg class="i sm" viewBox="0 0 24 24" style="stroke-width:2.4"><path d="M7 5h6a4 4 0 0 1 0 8H7zM7 13h7a4 4 0 0 1 0 8H7z"/></svg>',
          on: {
            click: function () {
              ED.mutate(function () { el.weight = el.weight === 'bold' ? 'normal' : 'bold'; }, '表格字重');
            }
          }
        }),
        mk('span', { style: 'width:6px' }),
        C.segmented({
          value: el.align || 'left',
          options: [
            { value: 'left', title: '左对齐', icon: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 6h16M4 12h9M4 18h16"/></svg>' },
            { value: 'center', title: '居中', icon: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 6h16M8 12h8M4 18h16"/></svg>' },
            { value: 'right', title: '右对齐', icon: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 6h16M11 12h9M4 18h16"/></svg>' }
          ],
          onInput: function (v) { ED.mutate(function () { el.align = v; }, '表格对齐'); }
        })
      ]),
      mk('div', { class: 'field', style: 'margin-top:8px' }, [
        mk('label', { text: '垂直' }),
        C.segmented({
          value: el.valign || 'middle',
          options: [
            { value: 'top', label: '上' },
            { value: 'middle', label: '中' },
            { value: 'bottom', label: '下' }
          ],
          onInput: function (v) { ED.mutate(function () { el.valign = v; }, '表格垂直对齐'); }
        })
      ]),
      C.field('文字颜色', C.color({
        value: el.color || '#111111', fallback: '#111111',
        onInput: function (v) { liveSet(el, 'color', v); refreshCanvas(); tableCommit(); }
      })),
      C.field('表头颜色', C.color({
        value: el.headerColor || '#111111', fallback: '#111111',
        onInput: function (v) { liveSet(el, 'headerColor', v); refreshCanvas(); tableCommit(); }
      })),
      C.field('表头背景', C.color({
        value: el.headerBgColor || 'transparent', allowTransparent: true, fallback: '#f0f0f0',
        onInput: function (v) { liveSet(el, 'headerBgColor', v); refreshCanvas(); tableCommit(); }
      })),
      C.field('隔行背景', C.color({
        value: el.oddBgColor || 'transparent', allowTransparent: true, fallback: '#f7f7f7',
        onInput: function (v) { liveSet(el, 'oddBgColor', v); refreshCanvas(); tableCommit(); }
      })),
      C.field('边框颜色', C.color({
        value: el.borderColor || '#111111', fallback: '#111111',
        onInput: function (v) { liveSet(el, 'borderColor', v); refreshCanvas(); tableCommit(); }
      })),
      mk('div', { class: 'input-group' }, [
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '边框粗细 mm' }),
          C.number({
            value: el.borderWidth === undefined ? 0.3 : el.borderWidth, step: 0.1, min: 0,
            onInput: function (v) { liveSet(el, 'borderWidth', Math.max(0, v)); refreshCanvas(); tableCommit(); }
          })
        ]),
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '内边距 mm' }),
          C.number({
            value: el.padding === undefined ? 1.2 : el.padding, step: 0.1, min: 0,
            onInput: function (v) { liveSet(el, 'padding', Math.max(0, v)); refreshCanvas(); tableCommit(); }
          })
        ])
      ]),
      mk('div', { class: 'field', style: 'margin-top:4px' }),
      C.switch({
        label: '单元格内边线', value: el.innerBorder !== false,
        onInput: function (v) { ED.mutate(function () { el.innerBorder = v; }, '内边线'); }
      }),
      C.switch({
        label: '文字自动换行', value: el.wrap !== false,
        onInput: function (v) { ED.mutate(function () { el.wrap = v; }, '表格换行'); }
      })
    ]));

    /* ---- 数据绑定 ---- */
    var hasData = WL.data && WL.data.hasData();
    var bindTypes = [{ value: '', label: '不绑定数据' }];
    if (hasData) bindTypes.push({ value: 'rows', label: '按行填充（每行一条数据）' });

    var colOptions = [{ value: -1, label: '不填' }];
    if (hasData) {
      WL.data.state.headers.forEach(function (h, i) {
        colOptions.push({ value: i, label: h || ('第 ' + (i + 1) + ' 列') });
      });
    }

    var bindSel = C.select({
      value: el.bindData ? 'rows' : '',
      options: bindTypes,
      onInput: function (v) {
        ED.mutate(function () { el.bindData = v === 'rows'; }, '表格数据绑定');
      }
    });
    var startColInput = C.number({
      value: el.bindStartCol || 0, step: 1, min: 0, max: 19,
      onInput: function (v) { ED.mutate(function () { el.bindStartCol = Math.max(0, Math.round(v)); }, '绑定起始列'); }
    });

    wrap.appendChild(C.section('数据绑定', [
      mk('div', { class: 'hint', html: hasData
        ? '开启后打印时表格内会按数据行自动填充（一行数据填一张表格）。'
        : '还没有数据表。到「数据」标签页粘贴 Excel 内容后，这里就能绑定。' }),
      C.field('填充方式', bindSel),
      hasData && el.bindData ? C.field('从第几列开始填', startColInput) : null,
      hasData && el.bindData ? mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
        mk('button', {
          class: 'btn sm', text: '预览第一行数据',
          on: {
            click: function () {
              var rows = WL.data.effectiveRows();
              if (!rows.length) { WL.toast('数据表里没有行', 'warn'); return; }
              ED.mutate(function () {
                fillFromRow(el, rows[0]);
              }, '预览数据填充');
              refreshCanvas();
              renderGrid();
            }
          }
        })
      ]) : null
    ]));

    renderGrid();
  }

  /** 按数据行填充表格（第一行作为表头时保留表头文字） */
  function fillFromRow(el, rowIndex) {
    var headers = WL.data.state.headers;
    var startCol = el.bindStartCol || 0;
    var startRow = el.header && el.rows > 1 ? 1 : 0;
    for (var c = 0; c < el.cols; c++) {
      var hi = startCol + c;
      if (hi >= headers.length) break;
      var val = WL.data.getCell(rowIndex, headers[hi]);
      if (startRow > 0) el.cells[0][c] = headers[hi] || el.cells[0][c];
      if (startRow < el.rows) el.cells[startRow][c] = val === undefined ? '' : String(val);
    }
  }
  PAN.fillTableFromRow = fillFromRow;

  /** 调整表格行列数，尽量保留已有内容 */
  function resizeTable(el, rows, cols) {
    rows = U.clamp(Math.round(rows) || 1, 1, 40);
    cols = U.clamp(Math.round(cols) || 1, 1, 20);
    if (rows === el.rows && cols === el.cols) return;
    ED.mutate(function () {
      var old = el.cells || [];
      var next = WL.doc.tableCells(rows, cols);
      for (var r = 0; r < Math.min(rows, old.length); r++) {
        for (var c = 0; c < Math.min(cols, (old[r] || []).length); c++) {
          next[r][c] = old[r][c] || '';
        }
      }
      el.rows = rows;
      el.cols = cols;
      el.cells = next;
      WL.doc.normalizeTable(el);
    }, '调整表格大小');
    renderProps();
  }
  PAN.resizeTable = resizeTable;

  var tableCommit = U.debounce(function () { ED.commit('编辑表格'); }, 600);

  /* ==================================================================== */
  /* 页面面板                                                              */
  /* ==================================================================== */
  function renderPagePane() {
    var pane = U.$('#page-pane');
    if (!pane || !ED.doc) return;
    var doc = ED.doc;
    var scrollTop = pane.scrollTop;
    pane.innerHTML = '';

    var layout = WL.doc.sheetLayout(doc);

    /* 纸张 */
    var paperSelect = mk('select', { class: 'select' });
    var groups = {};
    WL.paper.list.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });
    WL.paper.groups.forEach(function (g) {
      var og = mk('optgroup', { label: g.name });
      (groups[g.id] || []).forEach(function (p) {
        og.appendChild(mk('option', {
          value: p.name, text: p.name + '（' + p.width + '×' + p.height + 'mm）'
        }));
      });
      paperSelect.appendChild(og);
    });
    paperSelect.appendChild(mk('option', { value: '__custom', text: '自定义尺寸…' }));
    paperSelect.value = doc.paperName || '__custom';
    paperSelect.addEventListener('change', function () {
      if (paperSelect.value === '__custom') {
        customSizeDialog();
        return;
      }
      var preset = WL.paper.find(paperSelect.value);
      if (!preset) return;
      ED.mutate(function () {
        doc.paperName = preset.name;
        doc.paperWidth = preset.width;
        doc.paperHeight = preset.height;
        var dims = WL.paper.orient(preset, doc.direction);
        // 保持标签大小不变，若超出则缩到纸张大小
        doc.label.width = Math.min(doc.label.width || dims.width, dims.width);
        doc.label.height = Math.min(doc.label.height || dims.height, dims.height);
      }, '更换纸张');
      renderPagePane();
      setTimeout(function () { WL.canvas.fit(); }, 50);
    });

    var dirSeg = C.segmented({
      value: doc.direction,
      options: [
        { value: 'landscape', label: '横向' },
        { value: 'portrait', label: '纵向' }
      ],
      onInput: function (v) {
        ED.mutate(function () {
          doc.direction = v;
          var dims = WL.paper.orient({ width: doc.paperWidth, height: doc.paperHeight }, v);
          doc.label.width = Math.min(doc.label.width, dims.width);
          doc.label.height = Math.min(doc.label.height, dims.height);
        }, '纸张方向');
        renderPagePane();
        setTimeout(function () { WL.canvas.fit(); }, 50);
      }
    });

    var sizeInputs = mk('div', { class: 'input-group' }, [
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '纸宽 mm' }),
        C.number({
          value: doc.paperWidth, step: 1, min: 2, max: 2000,
          onInput: function (v) {
            doc.paperWidth = U.clamp(v, 2, 2000);
            doc.paperName = WL.paper.match(doc.paperWidth, doc.paperHeight);
            doc.paperName = doc.paperName === '自定义' ? '自定义' : doc.paperName;
            ED.dirty = true;
            ED.emit('change', { reason: 'paper' });
            renderPaperOnly();
          }
        })
      ]),
      mk('div', { class: 'grow' }, [
        mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '纸高 mm' }),
        C.number({
          value: doc.paperHeight, step: 1, min: 2, max: 2000,
          onInput: function (v) {
            doc.paperHeight = U.clamp(v, 2, 2000);
            ED.dirty = true;
            ED.emit('change', { reason: 'paper' });
            renderPaperOnly();
          }
        })
      ])
    ]);

    var paperSection = C.section('纸张', [
      C.field('纸型', paperSelect),
      C.field('方向', dirSeg),
      sizeInputs,
      mk('div', { class: 'hint', 'data-paper-hint': '', html: paperHint(layout) })
    ]);
    pane.appendChild(paperSection);

    /* 标签尺寸 */
    var labelW = C.number({
      value: doc.label.width, step: 1, min: 1, max: 2000,
      onInput: function (v) {
        doc.label.width = U.clamp(v, 1, 2000);
        ED.dirty = true;
        ED.emit('change', { reason: 'label' });
        updateLayoutHint();
        if (WL.canvas) WL.canvas.renderNow();
      }
    });
    var labelH = C.number({
      value: doc.label.height, step: 1, min: 1, max: 2000,
      onInput: function (v) {
        doc.label.height = U.clamp(v, 1, 2000);
        ED.dirty = true;
        ED.emit('change', { reason: 'label' });
        updateLayoutHint();
        if (WL.canvas) WL.canvas.renderNow();
      }
    });

    var layoutHint = mk('div', { class: 'hint', html: paperHint(layout) });
    function updateLayoutHint() {
      var l = WL.doc.sheetLayout(doc);
      layoutHint.innerHTML = paperHint(l);
      layoutHint.className = (l.overflow || l.overflowSheet) ? 'hint warn' : 'hint';
    }

    var labelSection = C.section('标签尺寸', [
      mk('div', { class: 'input-group' }, [
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '标签宽 mm' }),
          labelW
        ]),
        mk('div', { class: 'grow' }, [
          mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '标签高 mm' }),
          labelH
        ])
      ]),
      mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
        mk('button', {
          class: 'btn sm', text: '铺满纸张', style: 'flex:1',
          on: {
            click: function () {
              ED.mutate(function () {
                doc.label.width = layout.pageW;
                doc.label.height = layout.pageH;
              }, '标签铺满');
              renderPagePane();
            }
          }
        })
      ]),
      layoutHint
    ]);
    pane.appendChild(labelSection);

    /* 排版 */
    var layoutSeg = C.segmented({
      value: doc.layout,
      options: [
        { value: 'single', label: '单张' },
        { value: 'sheet', label: '整版' }
      ],
      onInput: function (v) {
        ED.mutate(function () { doc.layout = v; }, '切换排版');
        renderPagePane();
        setTimeout(function () { WL.canvas.fit(); }, 50);
      }
    });

    var layoutItems = [C.field('排版方式', layoutSeg)];
    if (doc.layout === 'sheet') {
      layoutItems.push(
        mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '列数（0=自动）' }),
            C.number({
              value: doc.sheet.cols || 0, step: 1, min: 0, max: 40,
              onInput: function (v) {
                doc.sheet.cols = Math.max(0, v);
                ED.dirty = true;
                ED.emit('change', { reason: 'sheet' });
                updateLayoutHint();
                if (WL.canvas) WL.canvas.renderNow();
              }
            })
          ]),
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '行数（0=自动）' }),
            C.number({
              value: doc.sheet.rows || 0, step: 1, min: 0, max: 60,
              onInput: function (v) {
                doc.sheet.rows = Math.max(0, v);
                ED.dirty = true;
                ED.emit('change', { reason: 'sheet' });
                updateLayoutHint();
                if (WL.canvas) WL.canvas.renderNow();
              }
            })
          ])
        ]),
        mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '间距 X mm' }),
            C.number({
              value: doc.sheet.gapX, step: 0.5, min: 0,
              onInput: function (v) {
                doc.sheet.gapX = Math.max(0, v);
                ED.emit('change', { reason: 'sheet' });
                updateLayoutHint();
                if (WL.canvas) WL.canvas.renderNow();
              }
            })
          ]),
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '间距 Y mm' }),
            C.number({
              value: doc.sheet.gapY, step: 0.5, min: 0,
              onInput: function (v) {
                doc.sheet.gapY = Math.max(0, v);
                ED.emit('change', { reason: 'sheet' });
                updateLayoutHint();
                if (WL.canvas) WL.canvas.renderNow();
              }
            })
          ])
        ]),
        mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '左边距 mm' }),
            C.number({
              value: doc.sheet.marginLeft, step: 0.5, min: 0,
              onInput: function (v) {
                doc.sheet.marginLeft = Math.max(0, v);
                ED.emit('change', { reason: 'sheet' });
                updateLayoutHint();
                if (WL.canvas) WL.canvas.renderNow();
              }
            })
          ]),
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:3px', text: '上边距 mm' }),
            C.number({
              value: doc.sheet.marginTop, step: 0.5, min: 0,
              onInput: function (v) {
                doc.sheet.marginTop = Math.max(0, v);
                ED.emit('change', { reason: 'sheet' });
                updateLayoutHint();
                if (WL.canvas) WL.canvas.renderNow();
              }
            })
          ])
        ]),
        mk('div', { class: 'hint', html:
          '整版平铺时，画布上的设计会被复制到每个格子里；使用 <code>{{seq}}</code> 可让每张自动编号。' })
      );
    } else {
      layoutItems.push(mk('div', { class: 'hint', html:
        '单张模式：每页只打印一张标签，标签在纸张中居中（纸张 = 标签时正好铺满）。' }));
    }
    pane.appendChild(C.section('排版', layoutItems));

    /* 背景与出血 */
    var bgColor = C.color({
      value: doc.background || '#ffffff', fallback: '#ffffff',
      onInput: function (v) {
        ED.mutate(function () { doc.background = v === 'transparent' ? '#ffffff' : v; }, '背景色');
      }
    });
    var bleedInput = C.number({
      value: doc.bleed || 0, step: 0.5, min: 0, max: 10,
      onInput: function (v) {
        doc.bleed = Math.max(0, v);
        ED.emit('change', { reason: 'bleed' });
        if (WL.canvas) WL.canvas.renderNow();
      }
    });

    pane.appendChild(C.section('背景与出血', [
      C.field('背景色', bgColor),
      C.field('出血 mm', bleedInput),
      mk('div', { class: 'hint', text: '出血用于印前，成稿尺寸不变；仅在设计视图显示辅助线。' })
    ]));

    pane.scrollTop = scrollTop;
  }

  function paperHint(layout) {
    var doc = ED.doc;
    if (layout.overflow) {
      return '⚠ 标签尺寸超出纸张，请检查纸张大小或标签尺寸。';
    }
    if (doc.layout === 'sheet') {
      var base = '纸张可放 <b>' + layout.cols + ' × ' + layout.rows + ' = ' + layout.count +
        '</b> 张标签，起始位置 (' + U.fmtNum(layout.startX, 1) + ', ' +
        U.fmtNum(layout.startY, 1) + ') mm';
      if (layout.overflowSheet) {
        base += '<br />⚠ 当前行列数超出纸张：宽超出 <b>' + U.fmtNum(layout.overW, 1) +
          '</b> mm、高超出 <b>' + U.fmtNum(layout.overH, 1) +
          '</b> mm。请减少行列数，或把列数/行数设为 0 自动计算。';
      }
      return base;
    }
    return '单张标签 ' + U.fmtNum(doc.label.width) + ' × ' + U.fmtNum(doc.label.height) +
      ' mm，居中于 ' + U.fmtNum(layout.pageW) + ' × ' + U.fmtNum(layout.pageH) + ' mm 纸张';
  }

  function renderPaperOnly() {
    var pane = U.$('#page-pane');
    var hint = pane && pane.querySelector('[data-paper-hint]');
    if (hint) {
      var l = WL.doc.sheetLayout(ED.doc);
      hint.innerHTML = paperHint(l);
      hint.className = (l.overflow || l.overflowSheet) ? 'hint warn' : 'hint';
    }
    if (WL.canvas) WL.canvas.renderNow();
  }

  function customSizeDialog() {
    var w = C.number({ value: ED.doc.paperWidth, step: 1, min: 2, max: 2000 });
    var h = C.number({ value: ED.doc.paperHeight, step: 1, min: 2, max: 2000 });
    var name = C.text({ value: ED.doc.paperName === '自定义' ? '自定义尺寸' : '自定义尺寸' });
    var api = WL.ui.dialog({
      title: '自定义纸张',
      width: 'narrow',
      body: mk('div', {}, [
        C.field('名称', name),
        mk('div', { class: 'input-group', style: 'margin-top:6px' }, [
          mk('div', { class: 'grow' }, [C.field('宽 mm', w)]),
          mk('div', { class: 'grow' }, [C.field('高 mm', h)])
        ])
      ]),
      buttons: [
        { text: '取消' },
        {
          text: '应用', class: 'primary',
          onClick: function () {
            ED.mutate(function () {
              ED.doc.paperName = name.value || '自定义';
              ED.doc.paperWidth = parseFloat(w.input.value);
              ED.doc.paperHeight = parseFloat(h.input.value);
              var dims = WL.paper.orient({ width: ED.doc.paperWidth, height: ED.doc.paperHeight }, ED.doc.direction);
              ED.doc.label.width = Math.min(ED.doc.label.width, dims.width);
              ED.doc.label.height = Math.min(ED.doc.label.height, dims.height);
            }, '自定义纸张');
            renderPagePane();
            setTimeout(function () { WL.canvas.fit(); }, 50);
          }
        }
      ]
    });
  }

  /* ==================================================================== */
  /* 打印面板                                                              */
  /* ==================================================================== */
  function renderPrintPane() {
    var pane = U.$('#print-pane');
    if (!pane || !ED.doc) return;
    pane.innerHTML = '';
    var doc = ED.doc;
    var layout = WL.doc.sheetLayout(doc);

    var dataInfo = null;
    if (WL.data && WL.data.hasData()) {
      var dv = WL.data.effectiveRows().length;
      dataInfo = mk('div', { class: 'hint', style: 'margin-top:8px;background:#fffbf0;border-color:#f0d49a', html:
        '已导入数据表：<b>' + WL.data.state.rows.length + '</b> 行，' +
        '已选 <b>' + dv + '</b> 行要打印。<br />' +
        '点「打印」会按行逐张生成标签。' });
    }

    pane.appendChild(C.section('打印', [
      mk('div', { class: 'hint', html:
        '纸张 <b>' + U.fmtNum(layout.pageW) + ' × ' + U.fmtNum(layout.pageH) + '</b> mm' +
        (doc.layout === 'sheet' ? '　每页 <b>' + layout.count + '</b> 张' : '') }),
      dataInfo,
      mk('button', {
        class: 'btn primary', style: 'width:100%;margin-top:10px',
        html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M6 9V2h12v7"/><rect x="4" y="9" width="16" height="8" rx="2"/><rect x="6" y="15" width="12" height="7" rx="1"/></svg> 打印 / 导出',
        on: { click: function () { WL.print.open(); } }
      }),
      mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
        mk('button', {
          class: 'btn sm', text: '导出 PDF', style: 'flex:1',
          on: { click: function () { WL.print.exportPdf({ labels: 1, startSeq: 1 }); } }
        }),
        mk('button', {
          class: 'btn sm', text: '导出 PNG', style: 'flex:1',
          on: { click: function () { WL.print.exportPng({ dpi: 300 }); } }
        })
      ])
    ]));

    pane.appendChild(C.section('打印机', [
      mk('div', { class: 'hint', 'data-printer-state': '', html: '正在读取打印机列表…' })
    ]));

    pane.appendChild(C.section('打印设置', [
      C.field('打印张数', C.number({
        value: WL.print.state.labels, step: 1, min: 1, max: 9999,
        onInput: function (v) { WL.print.state.labels = Math.max(1, v); }
      })),
      C.field('起始序号', C.number({
        value: WL.print.state.startSeq, step: 1, min: 0,
        onInput: function (v) { WL.print.state.startSeq = Math.max(0, v); }
      })),
      mk('div', { class: 'hint', html:
        '使用 <code>{{seq}}</code> 的元素会按此起始值递增；' +
        '<code>{{seq:4}}</code> 补零到 4 位（0001）；' +
        '<code>{{seq:1000:4}}</code> 自带固定起始值。' })
    ]));

    WL.print.loadPrinters().then(function () {
      var node = pane.querySelector('[data-printer-state]');
      if (!node) return;
      if (WL.print.state.serverOk && WL.print.state.printers.length) {
        node.className = 'hint';
        node.innerHTML = '检测到 <b>' + WL.print.state.printers.length + '</b> 台系统打印机：<br />' +
          WL.print.state.printers.slice(0, 6).map(function (p) {
            return '· ' + U.escapeHtml(p.name) + (p.name === WL.print.state.defaultPrinter ? ' <span class="badge">默认</span>' : '');
          }).join('<br />') +
          (WL.print.state.printers.length > 6 ? '<br />…' : '');
      } else {
        node.className = 'hint warn';
        node.innerHTML = '未检测到系统打印机，将使用<b>浏览器打印对话框</b>。';
      }
    });

    /* ---- 打印记录 ---- */
    if (WL.printhistory) {
      var histActions = [
        mk('button', {
          class: 'btn sm', text: '查看全部',
          on: { click: function () { WL.printhistory.open(); } }
        })
      ];
      var histBody = [
        mk('div', { class: 'hint', html:
          '每次打印 / 导出都会留一份快照，点「载入」即可把当时的内容原样还原回来。' }),
        WL.printhistory.section(function () { renderPrintPane(); })
      ];
      pane.appendChild(C.section('打印记录', histBody, histActions));
    }
  }

  /* ==================================================================== */
  /* 变量对话框                                                            */
  /* ==================================================================== */

  function varDialog() {
    var doc = ED.doc;
    /* 用数组保存，避免「变量名边输入边改名」把键越改越多 */
    var list = (Object.keys(doc.variables || {})).map(function (k) {
      return { name: k, value: doc.variables[k] };
    });
    var rowsEl = mk('div');

    /* 把当前编辑中的列表转成 vars 对象，供公式引用其它变量 */
    function currentVars() {
      var o = {};
      list.forEach(function (r) {
        if (r.name) o[r.name] = r.value;
      });
      return o;
    }

    /* 计算一行的预览结果 / 错误 */
    function evalRow(row) {
      var raw = row.value;
      if (typeof raw !== 'string' || !/^\s*=/.test(raw)) {
        return { isFormula: false, text: raw, error: null };
      }
      var vars = currentVars();
      var ctx = {
        vars: vars, date: new Date(), labelNo: (ED.previewIndex || 0) + 1, depth: 0
      };
      ctx.resolveVar = WL.formula.makeResolver(vars, ctx);
      try {
        var v = WL.formula.evalValue(raw, ctx);
        return { isFormula: true, text: String(v), error: null };
      } catch (e) {
        return { isFormula: true, text: '', error: e.message || String(e) };
      }
    }

    function rebuild() {
      rowsEl.innerHTML = '';
      list.forEach(function (row, i) {
        var keyInput = C.text({
          value: row.name, placeholder: '变量名（英文/数字）',
          onInput: function (v) { row.name = v.trim(); refreshRow(i); }
        });
        var valInput = C.text({
          value: row.value, placeholder: '值，或 =公式（如 =单价*1.2）',
          onInput: function (v) { row.value = v; refreshRow(i); }
        });

        var token = mk('code', {
          style: 'font-size:11px;color:var(--ink-3);white-space:nowrap',
          text: '{{' + (row.name || '?') + '}}'
        });
        var result = mk('div', {
          style: 'font-size:11px;margin-top:3px;line-height:1.4;word-break:break-all'
        });
        var del = mk('button', {
          class: 'btn icon sm', title: '删除', style: 'color:var(--danger)',
          html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
          on: { click: function () { list.splice(i, 1); rebuild(); } }
        });
        keyInput.addEventListener('input', function () {
          token.textContent = '{{' + (row.name || '?') + '}}';
        });

        var rowEl = mk('div', { style: 'margin-bottom:10px' }, [
          mk('div', { class: 'input-group' }, [
            mk('div', { style: 'width:130px' }, [keyInput]),
            mk('div', { class: 'grow' }, [valInput]),
            token,
            del
          ]),
          result
        ]);
        rowEl.__nameInput = keyInput;
        rowEl.__valInput = valInput;
        rowEl.__result = result;
        rowsEl.appendChild(rowEl);
        renderResult(rowEl, row);
      });
      if (!list.length) rowsEl.appendChild(mk('div', { class: 'empty-hint', text: '还没有自定义变量' }));
      refreshAllResults();
    }

    function renderResult(rowEl, row) {
      var r = evalRow(row);
      var out = rowEl.__result;
      if (r.error) {
        out.innerHTML = '<span style="color:var(--danger)">✗ ' +
          U.escapeHtml(r.error) + '</span>';
        return;
      }
      if (!r.isFormula) {
        out.innerHTML = '<span style="color:var(--ink-3)">值：' +
          (r.text === '' ? '（空）' : U.escapeHtml(String(r.text))) + '</span>';
      } else {
        out.innerHTML = '<span style="color:var(--ok)">= ' +
          (r.text === '' ? '（空）' : U.escapeHtml(String(r.text))) + '</span>';
      }
    }

    function refreshRow(i) {
      var rowEl = rowsEl.children[i];
      if (!rowEl || !list[i]) return;
      renderResult(rowEl, list[i]);
      // 其它行可能引用了这一行，全部刷新
      refreshAllResults();
    }

    function refreshAllResults() {
      for (var i = 0; i < list.length; i++) {
        var rowEl = rowsEl.children[i];
        if (rowEl && rowEl.__result) renderResult(rowEl, list[i]);
      }
    }

    rebuild();

    /* ---------- 函数参考 ---------- */
    var FUNC_DOC = [
      ['数学', 'ABS ROUND ROUNDUP ROUNDDOWN INT MOD MAX MIN SUM'],
      ['逻辑', 'IF AND OR NOT IFS IFERROR'],
      ['文本', 'CONCAT LEN LEFT RIGHT MID TRIM UPPER LOWER TEXT FIXED PAD'],
      ['日期', 'TODAY NOW YEAR MONTH DAY HOUR MINUTE SECOND'],
      ['其它', 'UUID']
    ];
    var funcHint = mk('div', { class: 'hint' }, [
      mk('div', { html: '<b>可以在变量值里写公式</b>：以 <code>=</code> 开头，' +
        '例如 <code>=单价*1.13</code>、<code>=CONCAT("NO-", PAD(序号,3))</code>、' +
        '<code>=IF(库存>0,"有货","缺货")</code>' }),
      mk('div', { style: 'margin-top:6px' }, FUNC_DOC.map(function (g) {
        return mk('div', { html: '<b>' + g[0] + '</b>：' +
          g[1].split(' ').map(function (f) { return '<code>' + f + '</code>'; }).join(' ') });
      })),
      mk('div', { style: 'margin-top:6px;color:var(--ink-3)', html:
        '支持 <code>+ - * / ^ %</code>、比较 <code>= &lt;&gt; &gt; &lt; &gt;= &lt;=</code>、' +
        '文本连接 <code>&amp;</code>、括号；可直接引用其它变量名（或用 <code>[变量名]</code>）。' })
    ]);

    var body = mk('div', {}, [
      mk('div', { class: 'hint', html:
        '在文字或二维码内容里写 <code>{{变量名}}</code>，打印时自动替换。' +
        '变量值可以是普通文本，也可以是 <code>=</code> 开头的公式。' }),
      mk('div', { style: 'height:10px' }),
      rowsEl,
      mk('div', { class: 'input-group' }, [
        mk('button', {
          class: 'btn sm', text: '+ 普通变量',
          on: {
            click: function () {
              var n = 1;
              while (list.some(function (r) { return r.name === '变量' + n; })) n++;
              list.push({ name: '变量' + n, value: '' });
              rebuild();
            }
          }
        }),
        mk('button', {
          class: 'btn sm', text: '+ 公式变量',
          title: '新增一个以公式计算的变量',
          on: {
            click: function () {
              var n = 1;
              while (list.some(function (r) { return r.name === '计算' + n; })) n++;
              list.push({ name: '计算' + n, value: '=1+1' });
              rebuild();
            }
          }
        })
      ]),
      mk('div', { class: 'section-title', style: 'margin-top:18px', text: '公式说明' }),
      funcHint,
      mk('div', { class: 'section-title', style: 'margin-top:16px', text: '可用内置变量' }),
      mk('div', { class: 'hint', html:
        BUILTIN_VARS.map(function (g) {
          return '<div style="margin-bottom:6px"><b>' + g.group + '</b>：' +
            g.items.map(function (it) {
              return '<code>' + it[0] + '</code> ' + it[1];
            }).join('　') + '</div>';
        }).join('') })
    ]);

    WL.ui.dialog({
      title: '模板变量',
      body: body,
      width: 'wide',
      buttons: [
        { text: '取消' },
        {
          text: '保存', class: 'primary',
          onClick: function () {
            var out = {};
            list.forEach(function (r) {
              var name = (r.name || '').trim();
              if (!name) return;
              out[name] = r.value;
            });
            ED.mutate(function () { doc.variables = out; }, '修改变量');
            WL.canvas.renderNow();
            WL.toast('变量已更新（' + Object.keys(out).length + ' 个）', 'ok');
          }
        }
      ]
    });
  }
  PAN.varDialog = varDialog;

  /* 纸张设置（可从顶栏调用） */
  PAN.openPageSetup = function () {
    switchTab('page');
  };
})(window.WL = window.WL || {});
