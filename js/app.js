/* ==========================================================================
   WebLabel · 应用入口
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var ED = WL.editor;

  var APP = WL.app = {
    version: '3.1.0',
    token: '',
    serverInfo: null,
    booted: false
  };

  /* ---------------- 顶栏图标 ---------------- */
  var ICON = {
    undo: '<svg class="i" viewBox="0 0 24 24"><path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 0 3-7.7L3 8"/></svg>',
    redo: '<svg class="i" viewBox="0 0 24 24"><path d="M21 7v6h-6"/><path d="M21 13a9 9 0 1 1-3-7.7L21 8"/></svg>'
  };

  /* ---------------- 启动 ---------------- */
  APP.boot = function () {
    if (APP.booted) return;
    APP.booted = true;

    // 读取 URL 里的 token（--lan 场景）
    var params = new URLSearchParams(location.search);
    if (params.get('token')) {
      APP.token = params.get('token');
      try { localStorage.setItem('weblabel.token', APP.token); } catch (e) { }
    } else {
      try { APP.token = localStorage.getItem('weblabel.token') || ''; } catch (e) { }
    }

    WL.canvas.init();
    WL.panels.init();
    WL.leftPanel.init();
    bindTopbar();
    bindLeftTabs();
    bindZoomBar();
    bindToolbar();
    bindTemplatesUI();

    ED.on('*', function (evt) {
      if (evt === 'change' || evt === 'history') {
        setDirty(ED.dirty);
        updateUndoButtons();
      }
    });

    markTopbarGroups();
    healthCheck();
    WL.templates.loadList().then(function () {
      restoreSession();
    });

    window.addEventListener('beforeunload', function (e) {
      if (ED.dirty) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    });

    // 拦截浏览器打印（打印时隐藏界面）
    var printMedia = window.matchMedia('print');
    if (printMedia.addEventListener) {
      printMedia.addEventListener('change', onPrintMediaChange);
    } else if (printMedia.addListener) {
      printMedia.addListener(onPrintMediaChange);
    }
  };

  function onPrintMediaChange(e) {
    if (e.matches) {
      // 进入打印：确保 #print-root 已构建
      var root = U.$('#print-root');
      if (root && !root.children.length && !window.__weblabelPrinting) {
        // 用户直接用 Ctrl+P 时，自动构建打印页
        var pages = WL.print.buildPrintPages({
          labels: WL.print.state.labels || 1,
          copies: 1, startSeq: WL.print.state.startSeq || 1, cutMarks: true
        });
        root.appendChild(pages);
        WL.print.applyPageRule();
        setTimeout(function () { root.innerHTML = ''; }, 100);
      }
    }
  }


  /* 给顶栏各工具分组打上「包含哪些按钮」的标记，移动端据此隐藏空分组 */
  function markTopbarGroups() {
    U.$$('.topbar .toolgroup').forEach(function (g) {
      var btns = g.querySelectorAll('button');
      var ids = [];
      btns.forEach(function (b) { if (b.id) ids.push(b.id); });
      g.dataset.buttons = ids.join(',');
    });
  }

  /* ---------------- 服务器健康检查 ---------------- */
  function healthCheck() {
    APP.serverInfo = { offline: true, fileMode: location.protocol === 'file:' };
    WL.store.usage().then(function (u) {
      var where = location.protocol === 'file:' ? '本地文件模式' : '浏览器';
      setServerStatus('纯本地运行 · ' + where + ' · 已存 ' + u.count + ' 个模板' +
        (WL.store.isMemoryFallback() ? '（临时内存，关闭即失）' : ''), true);
    }).catch(function () {
      setServerStatus('纯本地运行（模板存入浏览器）', true);
    });
    // 请求持久化存储，避免浏览器清理数据时删掉模板
    WL.store.requestPersist();
  }

  APP.setServerStatus = setServerStatus;
  function setServerStatus(text, ok) {
    var node = U.$('#server-status');
    if (!node) return;
    node.textContent = text;
    node.style.color = ok ? 'var(--ink-2)' : 'var(--ink-3)';
    // 纯前端模式永远可用，不需要离线横幅
    var banner = U.$('#offline-banner');
    if (banner) banner.classList.remove('on');
  }

  /* ---------------- 顶栏 ---------------- */
  function bindTopbar() {
    U.$('#btn-undo').addEventListener('click', function () {
      if (ED.undo()) WL.canvas.renderNow();
    });
    U.$('#btn-redo').addEventListener('click', function () {
      if (ED.redo()) WL.canvas.renderNow();
    });
    U.$('#btn-new').addEventListener('click', WL.templates.newDialog);
    U.$('#btn-open').addEventListener('click', WL.templates.openDialog);
    U.$('#btn-save').addEventListener('click', function () { WL.templates.save(); });
    U.$('#btn-saveas').addEventListener('click', function () { WL.templates.saveAs(); });
    U.$('#btn-print').addEventListener('click', function () { WL.print.open(); });
    U.$('#btn-page-setup').addEventListener('click', function () { WL.panels.openPageSetup(); });
    U.$('#btn-vars').addEventListener('click', function () { WL.panels.varDialog(); });
    U.$('#btn-import-json').addEventListener('click', WL.templates.importDialog);
    U.$('#btn-export-json').addEventListener('click', WL.templates.exportCurrent);
    U.$('#btn-export-all').addEventListener('click', WL.templates.exportAll);

    var nameInput = U.$('#doc-name');
    nameInput.addEventListener('input', function () {
      ED.doc.name = nameInput.value;
      ED.dirty = true;
      setDirty(true);
    });
    nameInput.addEventListener('blur', function () {
      if (!nameInput.value.trim()) {
        nameInput.value = ED.doc.name = '未命名模板';
      }
    });
    nameInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
    });
  }

  function updateUndoButtons() {
    var u = U.$('#btn-undo'), r = U.$('#btn-redo');
    if (u) u.disabled = ED.histIndex <= 0;
    if (r) r.disabled = ED.histIndex >= ED.history.length - 1;
  }

  function setDirty(dirty) {
    ED.dirty = dirty;
    var dot = U.$('#dirty-dot');
    if (dot) dot.classList.toggle('on', dirty);
    var meta = U.$('#doc-meta');
    if (meta && ED.doc) {
      meta.textContent = U.fmtNum(ED.doc.label.width) + ' × ' + U.fmtNum(ED.doc.label.height) + ' mm';
    }
    var save = U.$('#status-save');
    if (save) save.textContent = dirty ? '有未保存的修改' : '已保存';
  }
  APP.setDirty = setDirty;
  APP.setSaved = function () {
    setDirty(false);
    var save = U.$('#status-save');
    if (save) save.textContent = '已保存 ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  };
  APP.updateMeta = function () {
    var meta = U.$('#doc-meta');
    if (meta && ED.doc) {
      meta.textContent = U.fmtNum(ED.doc.label.width) + ' × ' + U.fmtNum(ED.doc.label.height) + ' mm';
    }
    var zoom = U.$('#status-zoom');
    if (zoom) zoom.textContent = Math.round(ED.zoom * 100) + '%';
    var size = U.$('#status-size');
    if (size && ED.doc) size.textContent = ED.doc.paperName + ' · ' +
      U.fmtNum(ED.doc.label.width) + '×' + U.fmtNum(ED.doc.label.height) + ' mm';
  };

  /* ---------------- 左栏标签页 ---------------- */
  function bindLeftTabs() {
    U.$$('.panel-tab[data-tab]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var name = tab.dataset.tab;
        U.$$('.panel-tab[data-tab]').forEach(function (t) {
          t.classList.toggle('active', t === tab);
        });
        U.$$('.panel-body[data-pane]').forEach(function (p) {
          p.hidden = p.dataset.pane !== name;
        });
      });
    });
  }

  /* ---------------- 缩放 ---------------- */
  function bindZoomBar() {
    U.$('#zoom-in').addEventListener('click', function () {
      ED.setZoom(ED.zoom * 1.15); WL.canvas.renderNow();
    });
    U.$('#zoom-out').addEventListener('click', function () {
      ED.setZoom(ED.zoom / 1.15); WL.canvas.renderNow();
    });
    U.$('#zoom-fit').addEventListener('click', function () { WL.canvas.fit(); });
    U.$('#zoom-100').addEventListener('click', function () {
      ED.setZoom(1); WL.canvas.renderNow(); WL.canvas.centerView();
    });
    var zoomVal = U.$('#zoom-val');
    zoomVal.addEventListener('dblclick', function () {
      WL.ui.prompt({ title: '缩放比例', label: '输入百分比', value: Math.round(ED.zoom * 100) })
        .then(function (v) {
          var n = parseFloat(v);
          if (!isNaN(n)) { ED.setZoom(n / 100); WL.canvas.renderNow(); }
        });
    });
  }

  /* ---------------- 画布工具条 ---------------- */
  function bindToolbar() {
    var map = {
      'tool-select': function () { WL.canvas.setTool('select'); },
      'tool-text': function () { ED.addElement('text'); },
      'btn-align-left': function () { ED.align('left'); },
      'btn-align-hcenter': function () { ED.align('hcenter'); },
      'btn-align-right': function () { ED.align('right'); },
      'btn-align-top': function () { ED.align('top'); },
      'btn-align-vcenter': function () { ED.align('vcenter'); },
      'btn-align-bottom': function () { ED.align('bottom'); },
      'btn-to-front': function () { ED.toFront(); },
      'btn-to-back': function () { ED.toBack(); },
      'btn-duplicate': function () { ED.duplicate(); },
      'btn-delete': function () { ED.removeElements(); }
    };
    Object.keys(map).forEach(function (id) {
      var node = U.$('#' + id);
      if (node) node.addEventListener('click', map[id]);
    });
  }

  /* ---------------- 模板列表侧栏 ---------------- */
  function bindTemplatesUI() {
    // 纸型快速选择
    var paperSelect = U.$('#paper-select');
    var groups = {};
    WL.paper.list.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });
    WL.paper.groups.forEach(function (g) {
      var og = mk('optgroup', { label: g.name });
      (groups[g.id] || []).forEach(function (p) {
        og.appendChild(mk('option', { value: p.name, text: p.name }));
      });
      paperSelect.appendChild(og);
    });
    paperSelect.addEventListener('change', function () {
      var preset = WL.paper.find(paperSelect.value);
      if (!preset) return;
      ED.mutate(function () {
        ED.doc.paperName = preset.name;
        ED.doc.paperWidth = preset.width;
        ED.doc.paperHeight = preset.height;
        var dims = WL.paper.orient(preset, ED.doc.direction);
        ED.doc.label.width = Math.min(ED.doc.label.width, dims.width);
        ED.doc.label.height = Math.min(ED.doc.label.height, dims.height);
      }, '更换纸张');
      if (WL.panels) WL.panels.renderProps();
      setTimeout(function () { WL.canvas.fit(); }, 50);
    });
    ED.on('change', function () {
      if (paperSelect.value !== ED.doc.paperName) paperSelect.value = ED.doc.paperName;
    });

    // 搜索
    var search = U.$('#tpl-search');
    search.addEventListener('input', U.debounce(function () {
      WL.templates.renderList();
    }, 160));

    // 快捷筛选
    var chips = U.$('#tpl-chips');
    [['all', '全部'], ['100', '100mm'], ['A4', 'A4'], ['50', '50mm'], ['60', '60mm']].forEach(function (c, i) {
      var chip = mk('button', {
        class: 'chip' + (i === 0 ? ' active' : ''), text: c[1], data: { v: c[0] }
      });
      chip.addEventListener('click', function () {
        chips.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('active'); });
        chip.classList.add('active');
        WL.templates.renderList();
      });
      chips.appendChild(chip);
    });

    // 内置模板
    var builtinEl = U.$('#tpl-builtin');
    WL.builtins.list.forEach(function (b) {
      var thumb = mk('div', { class: 'tpl-thumb' });
      try {
        var svg = WL.templates.thumbnail(b.build(), 150, 110);
        if (svg) thumb.appendChild(svg);
      } catch (e) { }
      var item = mk('button', {
        class: 'tpl-item', title: b.desc,
        on: {
          click: function () {
            if (ED.dirty) {
              WL.ui.confirm({
                title: '使用内置模板',
                text: '当前设计有未保存的修改，继续会覆盖它。',
                okText: '继续'
              }).then(function (ok) { if (ok) useBuiltin(b); });
            } else useBuiltin(b);
          }
        }
      }, [
        thumb,
        mk('div', { class: 'tpl-info' }, [
          mk('div', { class: 'tpl-name', text: b.name }),
          mk('div', { class: 'tpl-desc', text: b.desc })
        ])
      ]);
      builtinEl.appendChild(item);
    });

    function useBuiltin(b) {
      var doc = b.build();
      doc.name = b.name;
      WL.templates.newFrom(doc);
      WL.toast('已载入内置模板「' + b.name + '」', 'ok');
    }
  }

  WL.app.refreshPaperSelect = function () {
    var sel = U.$('#paper-select');
    if (sel && ED.doc) sel.value = ED.doc.paperName;
  };

  /* ---------------- 元素卡片（拖拽添加） ---------------- */
  function bindElementCards() {
    var textGrid = U.$('#el-grid-text');
    var codeGrid = U.$('#el-grid-code');
    var shapeGrid = U.$('#el-grid-shape');

    DECOR_CARDS.forEach(function (c) {
      if (c.group === 'text') textGrid.appendChild(card(c));
      else if (c.group === 'code') codeGrid.appendChild(card(c));
      else shapeGrid.appendChild(card(c));
    });
  }

  var DECOR_CARDS = [
    {
      group: 'text', type: 'text', label: '文字',
      icon: '<svg viewBox="0 0 24 24"><path d="M5 6V4h14v2M12 4v16M9 20h6"/></svg>'
    },
    {
      group: 'text', type: 'barcode-text', label: '粗体文字',
      icon: '<svg viewBox="0 0 24 24"><path d="M6 5h5a4 4 0 0 1 0 7H6zM6 12h6a4 4 0 0 1 0 7H6z"/></svg>'
    },
    {
      group: 'text', type: 'line', label: '分割线',
      icon: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/></svg>'
    },
    {
      group: 'code', type: 'barcode', label: '条形码',
      icon: '<svg viewBox="0 0 24 24"><path d="M4 5v14M7 5v14M10 5v9M13 5v14M16 5v9M19 5v14"/></svg>'
    },
    {
      group: 'code', type: 'qr', label: '二维码',
      icon: '<svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2v2h-2zM18 14h2v6h-6v-2"/></svg>'
    },
    {
      group: 'shape', type: 'rect', label: '矩形',
      icon: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13" rx="2"/></svg>'
    },
    {
      group: 'shape', type: 'ellipse', label: '圆形',
      icon: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="8.5" ry="8.5"/></svg>'
    },
    {
      group: 'shape', type: 'image', label: '图片 / Logo',
      icon: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-8 8"/></svg>'
    },
    {
      group: 'shape', type: 'table', label: '表格',
      icon: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/></svg>'
    }
  ];

  function card(c) {
    var node = mk('div', {
      class: 'el-card', draggable: 'true', title: '单击添加 / 拖到画布',
      data: { type: c.type },
      on: {
        click: function () { addByType(c.type); },
        dragstart: function (e) {
          e.dataTransfer.setData('text/weblabel-type', c.type);
          e.dataTransfer.effectAllowed = 'copy';
        },
        dblclick: function (e) { e.preventDefault(); }
      }
    }, [
      mk('div', { class: 'glyph', html: c.icon }),
      mk('div', { class: 'label', text: c.label })
    ]);
    return node;
  }

  function addByType(type) {
    if (type === 'image') {
      var input = mk('input', { type: 'file', accept: 'image/*', style: 'display:none' });
      document.body.appendChild(input);
      input.addEventListener('change', function () {
        var f = input.files[0];
        if (!f) { input.remove(); return; }
        U.readFile(f, 'dataurl').then(function (dataUrl) {
          var img = new Image();
          img.onload = function () {
            var maxW = ED.doc.label.width * 0.6;
            var w = Math.min(maxW, 40);
            var h = w * (img.height / img.width);
            ED.addElement('image', { src: dataUrl, w: U.round(w, 2), h: U.round(h, 2) });
            input.remove();
          };
          img.src = dataUrl;
        });
      });
      input.click();
      return;
    }
    if (type === 'barcode-text') {
      ED.addElement('text', { text: '加粗文字', weight: 'bold', fontSize: 5.5 });
      return;
    }
    if (type === 'line') {
      var el = ED.addElement('line', { w: Math.min(60, ED.doc.label.width - 10), h: 0 });
      return el;
    }
    if (type === 'table') { tableDialog(); return null; }
    ED.addElement(type);
  }
  APP.addByType = addByType;

  /* 插入表格：先问行数/列数 */
  function tableDialog(defaultRows, defaultCols) {
    var rowsInput, colsInput, preview;
    var body = mk('div');
    body.appendChild(mk('div', { class: 'hint', html:
      '插入一个表格，插好后可以直接点格子改内容，也可以在右侧属性面板里继续加行加列。' }));

    rowsInput = WL.ui.controls.number({
      value: defaultRows || 3, step: 1, min: 1, max: 40
    });
    colsInput = WL.ui.controls.number({
      value: defaultCols || 4, step: 1, min: 1, max: 20
    });

    body.appendChild(WL.ui.controls.field('行数', rowsInput));
    body.appendChild(WL.ui.controls.field('列数', colsInput));

    function paintPreview() {
      var r = U.clamp(Math.round(parseFloat(rowsInput.input.value) || 3), 1, 40);
      var c = U.clamp(Math.round(parseFloat(colsInput.input.value) || 4), 1, 20);
      var box = mk('div', { class: 'tbl-pick' });
      box.style.gridTemplateColumns = 'repeat(' + c + ', 1fr)';
      for (var i = 0; i < r * c; i++) {
        box.appendChild(mk('div', { class: 'tbl-pick-cell' + (i < c ? ' is-head' : '') }));
      }
      preview.innerHTML = '';
      preview.appendChild(box);
      preview.appendChild(mk('div', { class: 'hint', style: 'margin-top:6px',
        text: r + ' 行 × ' + c + ' 列' + (c > 6 ? '（列较多，字会比较小）' : '') }));
    }

    preview = mk('div', { style: 'margin-top:10px' });
    body.appendChild(preview);
    paintPreview();
    rowsInput.input.addEventListener('input', paintPreview);
    colsInput.input.addEventListener('input', paintPreview);

    var ok = false;
    function create(api) {
      var r = U.clamp(Math.round(parseFloat(rowsInput.input.value) || 3), 1, 40);
      var c = U.clamp(Math.round(parseFloat(colsInput.input.value) || 4), 1, 20);
      ok = true;
      api.close();
      var lw = ED.doc.label.width;
      var w = Math.min(lw - 8, Math.max(30, c * 16));
      var h = Math.max(12, r * 7);
      ED.addElement('table', {
        rows: r, cols: c, cells: WL.doc.tableCells(r, c),
        w: U.round(w, 2), h: U.round(h, 2)
      });
      WL.toast('已插入 ' + r + ' × ' + c + ' 表格', 'ok');
    }

    var dialog = WL.ui.dialog({
      title: '插入表格',
      body: body,
      width: 'narrow',
      buttons: [
        { text: '取消' },
        { text: '插入', class: 'primary', onClick: function (b, api) { create(api); } }
      ],
      onClose: function () { if (!ok) { /* 取消 */ } }
    });
    setTimeout(function () {
      try { rowsInput.input.focus(); rowsInput.input.select(); } catch (e) { }
    }, 60);
    return dialog;
  }
  APP.tableDialog = tableDialog;

  /* 画布拖入 */
  function bindDropZone() {
    var paper = U.$('#paper');
    paper.addEventListener('dragover', function (e) {
      if (e.dataTransfer.types.indexOf('text/weblabel-type') >= 0) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    paper.addEventListener('drop', function (e) {
      var type = e.dataTransfer.getData('text/weblabel-type');
      if (!type) return;
      e.preventDefault();
      var rect = paper.getBoundingClientRect();
      var scale = WL.canvas.scale || 3.78;
      var mmX = (e.clientX - rect.left) / scale;
      var mmY = (e.clientY - rect.top) / scale;
      var d = WL.doc.elementDefaults(type);
      var layout = WL.doc.sheetLayout(ED.doc);
      var x = U.clamp(mmX - layout.startX - d.w / 2, 0, ED.doc.label.width - d.w);
      var y = U.clamp(mmY - layout.startY - d.h / 2, 0, ED.doc.label.height - d.h);
      ED.addElement(type, { x: U.round(x, 1), y: U.round(y, 1) }, { center: false });
    });
  }

  /* ---------------- 会话恢复（草稿存 IndexedDB，容量不受 localStorage 5MB 限制） ---------------- */
  function restoreSession() {
    // 先恢复数据表（与模板无关，独立保存）
    WL.data.restore().then(function (hadData) {
      if (hadData) {
        console.log('[WebLabel] 已恢复数据表：' + WL.data.rowCount() + ' 行');
      }
      if (WL.datapanel) WL.datapanel.render();
      if (WL.canvas) setTimeout(function () { WL.canvas.renderNow(); }, 100);
    }).catch(function () { });

    WL.store.getDraft().then(function (draft) {
      var startDoc = null;
      if (draft && draft.doc && draft.doc.elements) startDoc = draft.doc;
      if (!startDoc) {
        // 兼容旧版存在 localStorage 里的草稿
        try {
          var legacy = localStorage.getItem('weblabel.lastDoc');
          if (legacy) {
            var parsed = JSON.parse(legacy);
            if (parsed && parsed.elements) startDoc = parsed;
          }
        } catch (e) { }
      }
      if (!startDoc) startDoc = WL.builtins.create('price-tag');

      ED.load(startDoc, { keepHistory: false });
      U.$('#doc-name').value = startDoc.name || '未命名模板';
      ED.dirty = false;
      setDirty(false);
      updateUndoButtons();
      WL.panels.refreshAll();
      APP.refreshPaperSelect();

      setTimeout(function () { WL.canvas.fit(); }, 80);

      // 自动保存草稿（崩溃 / 误关恢复）
      var saving = false;
      setInterval(function () {
        if (saving || !ED.doc) return;
        saving = true;
        WL.store.saveDraft(ED.docData()).catch(function () { })
          .then(function () { saving = false; });
      }, 5000);

      WL.print.loadPrinters();
    }).catch(function (e) {
      console.warn('恢复会话失败', e);
      var startDoc = WL.builtins.create('price-tag');
      ED.load(startDoc, { keepHistory: false });
      U.$('#doc-name').value = startDoc.name;
      setDirty(false);
      WL.panels.refreshAll();
      APP.refreshPaperSelect();
      setTimeout(function () { WL.canvas.fit(); }, 80);
      WL.print.loadPrinters();
    });
  }

  /* ---------------- 启动 ---------------- */
  document.addEventListener('DOMContentLoaded', function () {
    bindElementCards();
    bindDropZone();
    APP.boot();
  });
})(window.WL = window.WL || {});
