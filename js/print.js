/* ==========================================================================
   WebLabel · 打印
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var ED = WL.editor;
  var P = WL.print = {};

  var state = {
    printer: '',          // 目标打印机（浏览器对话框里选择）
    mode: 'browser',      // 纯前端固定为浏览器打印
    copies: 1,
    labels: 1,            // 打印几张标签
    startSeq: 1000,       // 序号起始
    startIndex: 0,
    skip: 0,
    cutMarks: true,
    showBorder: false,
    scaleMode: 'fit',
    vars: null,
    printers: [],
    defaultPrinter: '',
    // 纯浏览器模式：浏览器安全策略不允许网页枚举系统打印机，
    // 打印机只能在「打印对话框」里选，所以这里恒为 true 表示可打印。
    serverOk: true,
    offline: true
  };

  P.state = state;

  /* 纯前端模式下没有可枚举的打印机列表（浏览器不开放该 API） */
  P.loadPrinters = function () {
    state.serverOk = true;
    state.offline = true;
    state.printers = [];
    state.defaultPrinter = '';
    return Promise.resolve([]);
  };

  /* ---------------- 渲染打印页 HTML（用于浏览器打印） ---------------- */
  /**
   * @param {object} opts { labels, copies, startSeq, skip, cutMarks }
   * @returns {HTMLElement} 包含所有页的容器
   */
  /* 单次打印页数保护：太多会把浏览器卡死 */
  P.MAX_PAGES = 300;

  P.buildPrintPages = function (opts) {
    opts = opts || {};
    var doc = ED.doc;
    var layout = WL.doc.sheetLayout(doc);
    var container = mk('div', { class: 'print-pages' });

    // 每页最多放几张标签：整版模式按排版算，单张模式固定 1 张
    var labelsPerPage = doc.layout === 'sheet' ? layout.count : 1;

    /* 数据源：导入表格并选了行时，按行打印，每行一张标签 */
    var useData = WL.data && WL.data.hasData() && opts.useData !== false;
    var dataRows = useData ? WL.data.effectiveRows() : null;
    var totalLabels = useData
      ? Math.max(1, dataRows.length)
      : Math.max(1, opts.labels || 1);

    var startSeq = opts.startSeq === undefined ? 1 : opts.startSeq;
    var pageCount = Math.max(1, Math.ceil(totalLabels / labelsPerPage));
    if (pageCount > P.MAX_PAGES) {
      throw new Error('一次最多打印 ' + P.MAX_PAGES + ' 页，当前需要 ' + pageCount +
        ' 页。请在数据面板里分段选择行。');
    }
    var scalePx = 96 / 25.4;

    for (var p = 0; p < pageCount; p++) {
      var page = mk('div', { class: 'print-page' });
      page.style.width = layout.pageW + 'mm';
      page.style.height = layout.pageH + 'mm';
      page.style.position = 'relative';
      page.style.overflow = 'hidden';
      page.style.background = doc.background || '#fff';

      // 本页第一个位置对应的标签序号
      var firstSeq = startSeq + p * labelsPerPage + (opts.skip || 0);

      // 本页涉及的数据行
      var rowIndexes = null;
      if (useData) {
        rowIndexes = [];
        for (var li = 0; li < labelsPerPage; li++) {
          var rowPos = p * labelsPerPage + li;
          if (rowPos < dataRows.length) rowIndexes.push(dataRows[rowPos]);
        }
        if (!rowIndexes.length) rowIndexes.push(dataRows[dataRows.length - 1]);
      }

      var res = WL.render.buildSvg(doc, {
        scale: scalePx,
        index: firstSeq - 1,
        showGrid: false,
        showGuides: false,
        clipLabel: true,
        dataState: useData ? WL.data.state : null,
        rowIndexes: rowIndexes
      });
      var svg = res.svg;
      svg.style.width = layout.pageW + 'mm';
      svg.style.height = layout.pageH + 'mm';
      svg.setAttribute('width', layout.pageW + 'mm');
      svg.setAttribute('height', layout.pageH + 'mm');
      page.appendChild(svg);

      if (opts.cutMarks !== false && doc.layout === 'sheet') {
        addCutMarks(page, layout);
      }
      if (opts.showBorder) {
        page.appendChild(mk('div', {
          style: 'position:absolute;inset:0;border:0.2mm solid #999;pointer-events:none'
        }));
      }
      container.appendChild(page);
    }
    return container;
  };

  function addCutMarks(page, layout) {
    var wrap = mk('div', { style: 'position:absolute;inset:0;pointer-events:none;overflow:hidden' });
    var markLen = 3, offset = 0;
    function vline(x, y1, y2) {
      wrap.appendChild(mk('div', {
        style: 'position:absolute;left:' + (x) + 'mm;top:' + y1 + 'mm;width:0.15mm;height:' +
          (y2 - y1) + 'mm;background:#999'
      }));
    }
    function hline(y, x1, x2) {
      wrap.appendChild(mk('div', {
        style: 'position:absolute;top:' + (y) + 'mm;left:' + x1 + 'mm;height:0.15mm;width:' +
          (x2 - x1) + 'mm;background:#999'
      }));
    }
    // 只在标签间隙画短十字线（不画满页）
    for (var r = 0; r <= layout.rows; r++) {
      var y = layout.startY + r * (layout.labelH + layout.gapY) - (r === 0 || r === layout.rows ? 0 : layout.gapY / 2);
      for (var c = 0; c <= layout.cols; c++) {
        var x = layout.startX + c * (layout.labelW + layout.gapX) - (c === 0 || c === layout.cols ? 0 : layout.gapX / 2);
        if (r === 0 || r === layout.rows || c === 0 || c === layout.cols) continue;
        hline(y, Math.max(0, x - markLen), Math.min(layout.pageW, x + markLen));
        vline(x, Math.max(0, y - markLen), Math.min(layout.pageH, y + markLen));
      }
    }
    page.appendChild(wrap);
  }

  /* ---------------- @page 规则 ---------------- */
  P.applyPageRule = function (opts) {
    var doc = ED.doc;
    var layout = WL.doc.sheetLayout(doc);
    var styleId = 'weblabel-page-rule';
    var style = document.getElementById(styleId);
    if (!style) {
      style = mk('style', { id: styleId });
      document.head.appendChild(style);
    }
    var w = layout.pageW, h = layout.pageH;
    var margin = '0';
    var scalePart = '';
    style.textContent =
      '@page { size: ' + w + 'mm ' + h + 'mm; margin: ' + margin + '; }\n' +
      '@media print {\n' +
      '  html, body { margin:0 !important; padding:0 !important; }\n' +
      '  .print-page { width:' + w + 'mm !important; height:' + h + 'mm !important; }\n' +
      '}\n';
  };

  /* ---------------- 浏览器打印 ---------------- */
  P.browserPrint = function (opts) {
    opts = opts || {};
    P.applyPageRule();
    var root = U.$('#print-root');
    if (!root) {
      root = mk('div', { id: 'print-root' });
      document.body.appendChild(root);
    }
    root.innerHTML = '';
    var pages;
    try {
      pages = P.buildPrintPages(opts);
    } catch (e) {
      WL.toast(e.message || '生成打印页失败', 'err');
      return;
    }
    root.appendChild(pages);

    // 记录本次打印，方便以后回读内容
    P.recordHistory({
      mode: 'browser',
      printer: (WL.printers && WL.printers.current) || '',
      requested: opts
    });

    // 等待图片加载完成后打印
    var images = root.querySelectorAll('image');
    var ready = [];
    images.forEach(function (img) { ready.push(Promise.resolve()); });

    setTimeout(function () {
      window.__weblabelPrinting = true;
      window.print();
      setTimeout(function () {
        window.__weblabelPrinting = false;
        root.innerHTML = '';
      }, 500);
    }, 120);
  };

  /* ---------------- 生成 PDF（调用服务端打印） ---------------- */
  P.exportPagesToSvgData = function (doc, layout, opts) {
    var res = WL.render.buildSvg(doc, {
      scale: 96 / 25.4,
      index: (opts && opts.index) || 0,
      showGrid: false,
      showGuides: false,
      clipLabel: true
    });
    var svg = res.svg;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', layout.pageW + 'mm');
    svg.setAttribute('height', layout.pageH + 'mm');
    return new XMLSerializer().serializeToString(svg);
  };

  /**
   * 生成 PDF：把 SVG 渲染进 <canvas>，用浏览器内置的 JPEG 编码后
   * 组装为 PDF（纯前端，不依赖服务端 Chromium，打印清晰度 300dpi）
   */
  P.buildPdfBlob = function (opts) {
    opts = opts || {};
    var doc = ED.doc;
    var layout = WL.doc.sheetLayout(doc);
    var labelsPerPage = doc.layout === 'sheet' ? layout.count : 1;

    /* 数据源：按行生成 */
    var useData = WL.data && WL.data.hasData() && opts.useData !== false;
    var dataRows = useData ? WL.data.effectiveRows() : null;
    var totalLabels = useData
      ? Math.max(1, dataRows.length)
      : (opts.labels || 1);

    var startSeq = opts.startSeq === undefined ? 1 : opts.startSeq;
    var pageCount = Math.max(1, Math.ceil(totalLabels / labelsPerPage));

    if (pageCount > P.MAX_PAGES) {
      throw new Error('一次最多生成 ' + P.MAX_PAGES + ' 页，当前需要 ' + pageCount +
        ' 页。请减少行数，或在数据面板里分段选择行打印。');
    }

    var dpi = opts.dpi || 300;
    var pxPerMm = dpi / 25.4;
    var pageWpx = Math.round(layout.pageW * pxPerMm);
    var pageHpx = Math.round(layout.pageH * pxPerMm);

    var jobs = [];
    for (var i = 0; i < pageCount; i++) {
      var rowIdx = null;
      if (useData) {
        rowIdx = [];
        for (var li = 0; li < labelsPerPage; li++) {
          var pos = i * labelsPerPage + li;
          if (pos < dataRows.length) rowIdx.push(dataRows[pos]);
        }
        if (!rowIdx.length) rowIdx.push(dataRows[dataRows.length - 1]);
      }
      jobs.push({ index: startSeq - 1 + i * labelsPerPage, page: i, rowIndexes: rowIdx });
    }

    return new Promise(function (resolve, reject) {
      var pdf = new SimplePdf({
        widthMm: layout.pageW, heightMm: layout.pageH, dpi: dpi
      });
      var chain = Promise.resolve();
      jobs.forEach(function (job) {
        chain = chain.then(function () {
          return renderPageToJpeg(doc, layout, job.index, pageWpx, pageHpx, opts, job.rowIndexes)
            .then(function (jpegData) {
              pdf.addJpegPage(jpegData, pageWpx, pageHpx);
            });
        });
      });
      chain.then(function () {
        resolve(pdf.finish());
      }).catch(reject);
    });
  };

  function renderPageToJpeg(doc, layout, index, wpx, hpx, opts, rowIndexes) {
    return new Promise(function (resolve, reject) {
      var res = WL.render.buildSvg(doc, {
        scale: wpx / layout.pageW,
        index: index,
        showGrid: false,
        showGuides: false,
        clipLabel: true,
        dataState: (WL.data && WL.data.hasData()) ? WL.data.state : null,
        rowIndexes: rowIndexes || null
      });
      var svg = res.svg;
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svg.setAttribute('width', wpx);
      svg.setAttribute('height', hpx);

      // 把 mm 尺寸换算为 px 的 viewBox 由 buildSvg 的 scale 处理
      var data = new XMLSerializer().serializeToString(svg);
      var blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = wpx; canvas.height = hpx;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = doc.background || '#ffffff';
        ctx.fillRect(0, 0, wpx, hpx);
        try {
          ctx.drawImage(img, 0, 0, wpx, hpx);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
          return;
        }
        URL.revokeObjectURL(url);
        var jpegUrl = canvas.toDataURL('image/jpeg', opts.quality || 0.92);
        resolve(jpegUrl.split(',')[1]);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('SVG 渲染失败'));
      };
      img.src = url;
    });
  }

  /* ---------------------------------------------------------------- */
  /* 极简 PDF 生成器（JPEG 图片页）：def / pages / xref                */
  /* ---------------------------------------------------------------- */
  function SimplePdf(opts) {
    this.widthMm = opts.widthMm;
    this.heightMm = opts.heightMm;
    this.dpi = opts.dpi || 300;
    this.pages = [];
    this.widthPt = this.widthMm * 72 / 25.4;
    this.heightPt = this.heightMm * 72 / 25.4;
  }

  SimplePdf.prototype.addJpegPage = function (b64, wpx, hpx) {
    this.pages.push({ b64: b64, wpx: wpx, hpx: hpx });
  };

  SimplePdf.prototype.finish = function () {
    var enc = new TextEncoder();
    var chunks = [];
    var offsets = [];
    var pos = 0;
    var objects = [];

    function push(str) {
      var bytes = typeof str === 'string' ? enc.encode(str) : str;
      chunks.push(bytes);
      pos += bytes.length;
    }
    function obj(id) {
      offsets[id] = pos;
      push(id + ' 0 obj\n');
    }
    function endobj() { push('endobj\n'); }

    // 1: Catalog, 2: Pages, 3..: Page + Contents + Image
    var pageIds = [];
    var nextId = 4;
    this.pages.forEach(function (p) {
      p.pageId = nextId++;
      p.contentId = nextId++;
      p.imageId = nextId++;
      pageIds.push(p.pageId);
    });

    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

    // Catalog
    obj(1);
    push('<< /Type /Catalog /Pages 2 0 R >>\n');
    endobj();

    // Pages
    obj(2);
    push('<< /Type /Pages /Kids [' +
      pageIds.map(function (id) { return id + ' 0 R'; }).join(' ') +
      '] /Count ' + pageIds.length + ' >>\n');
    endobj();

    var wPt = this.widthPt, hPt = this.heightPt;
    this.pages.forEach(function (p, i) {
      obj(p.pageId);
      push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + wPt.toFixed(3) + ' ' +
        hPt.toFixed(3) + '] /Resources << /XObject << /Im0 ' + p.imageId +
        ' 0 R >> >> /Contents ' + p.contentId + ' 0 R >>\n');
      endobj();

      var content = 'q\n' + wPt.toFixed(3) + ' 0 0 ' + hPt.toFixed(3) +
        ' 0 0 cm\n/Im0 Do\nQ\n';
      obj(p.contentId);
      push('<< /Length ' + content.length + ' >>\nstream\n');
      push(content);
      push('\nendstream\n');
      endobj();

      // JPEG 二进制
      var bin = atob(p.b64);
      var bytes = new Uint8Array(bin.length);
      for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      obj(p.imageId);
      push('<< /Type /XObject /Subtype /Image /Width ' + p.wpx + ' /Height ' + p.hpx +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
        bytes.length + ' >>\nstream\n');
      push(bytes);
      push('\nendstream\n');
      endobj();
    });

    var xrefPos = pos;
    var count = nextId;
    push('xref\n0 ' + count + '\n');
    push('0000000000 65535 f \n');
    for (var id2 = 1; id2 < count; id2++) {
      var off = offsets[id2] || 0;
      push(('0000000000' + off).slice(-10) + ' 00000 n \n');
    }
    push('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n');

    // 合并
    var total = 0;
    chunks.forEach(function (c) { total += c.length; });
    var out = new Uint8Array(total);
    var o = 0;
    chunks.forEach(function (c) { out.set(c, o); o += c.length; });
    return new Blob([out], { type: 'application/pdf' });
  };

  P.SimplePdf = SimplePdf;

  /* ---------------- 浏览器打印（唯一的打印出口） ---------------- */

  /* ---------------- 打印对话框 ---------------- */
  P.open = function () {
    P.loadPrinters().then(function () { P.showDialog(); });
  };

  P.showDialog = function () {
    var doc = ED.doc;
    var layout = WL.doc.sheetLayout(doc);
    var labelsPerPage = doc.layout === 'sheet' ? layout.count : 1;
    var previewLabel = mk('div', {
      style: 'background:var(--panel-2);border:1px solid var(--line);border-radius:8px;' +
        'padding:10px;display:flex;gap:12px;align-items:center;margin-bottom:14px'
    });
    var thumb = TPLThumb();
    previewLabel.appendChild(thumb);
    var meta = mk('div', { style: 'font-size:12px;line-height:1.65;color:var(--ink-2)' }, [
      mk('div', { style: 'font-weight:650;color:var(--ink);font-size:13px', text: doc.name || '未命名模板' }),
      mk('div', { text: '纸张 ' + U.fmtNum(layout.pageW) + ' × ' + U.fmtNum(layout.pageH) + ' mm' +
        (doc.layout === 'sheet' ? '　·　整版 ' + layout.cols + ' × ' + layout.rows + ' = ' + layout.count + ' 张' : '') }),
      mk('div', { text: '单张标签 ' + U.fmtNum(doc.label.width) + ' × ' + U.fmtNum(doc.label.height) + ' mm' })
    ]);
    previewLabel.appendChild(meta);

    /* --- 打印机：浏览器不开放枚举接口，提示在对话框里选 --- */
    var isMobile = WL.mobile && WL.mobile.isMobile();
    var printerNode = mk('div', { class: 'hint', html:
      '<b>浏览器安全策略不允许网页读取打印机列表</b>，' +
      '点「打印」后会在<b>浏览器打印对话框</b>里选打印机。<br />' +
      (isMobile
        ? '手机打印建议：<br />' +
          '① 用 <b>Chrome / Edge</b> 打开本页面<br />' +
          '② 打印机需与手机在<b>同一 Wi-Fi</b>，或开启系统「打印服务」<br />' +
          '③ 选中打印机后，点右上角「选项」确认 <b>纸张 = 你的标签尺寸</b>、' +
          '<b>缩放 100%</b>、<b>边距无</b><br />' +
          '④ 若看不到打印机，可先「导出 PDF」再用系统文件管理器打开打印'
        : '对话框里请把「目标打印机」选成你的标签机，' +
          '并把<b>缩放设为 100%／实际大小、边距设为「无」</b>。') });

    /* --- 份数与张数 --- */
    var copiesInput = mk('input', { class: 'input num', type: 'number', value: state.copies, min: 1, max: 99, step: 1 });
    var labelsInput = mk('input', { class: 'input num', type: 'number', value: state.labels, min: 1, max: 9999, step: 1 });
    var seqInput = mk('input', { class: 'input num', type: 'number', value: state.startSeq, min: 0, step: 1 });
    var skipInput = mk('input', { class: 'input num', type: 'number', value: state.skip, min: 0, max: 999, step: 1 });

    var pagesInfo = mk('div', { class: 'hint' });
    /* 数据源：有数据时按行打印，张数由数据决定 */
    var useData = WL.data && WL.data.hasData();
    var dataRowsCount = useData ? WL.data.effectiveRows().length : 0;
    function updatePagesInfo() {
      if (useData) {
        var pagesD = Math.max(1, Math.ceil(dataRowsCount / labelsPerPage));
        var copiesD = Math.max(1, parseInt(copiesInput.value || '1', 10));
        pagesInfo.innerHTML = '数据表共 <b>' + WL.data.state.rows.length + '</b> 行，' +
          '选中 <b>' + dataRowsCount + '</b> 行<br />' +
          '将生成 <b>' + dataRowsCount + '</b> 张标签 / <b>' + pagesD + '</b> 页' +
          (copiesD > 1 ? '，打印 <b>' + copiesD + '</b> 份' : '');
        return;
      }
      var labels = Math.max(1, parseInt(labelsInput.value || '1', 10));
      var copies = Math.max(1, parseInt(copiesInput.value || '1', 10));
      var skip = Math.max(0, parseInt(skipInput.value || '0', 10));
      var pages = Math.max(1, Math.ceil(labels / labelsPerPage));
      pagesInfo.innerHTML = '共 <b>' + labels + '</b> 张标签' +
        (skip ? '（跳过前 ' + skip + ' 个位置）' : '') +
        '，生成 <b>' + pages + '</b> 页' +
        (copies > 1 ? '，打印 <b>' + copies + '</b> 份' : '') +
        (labelsPerPage > 1 ? '（整版每页 ' + labelsPerPage + ' 张）' : '');
    }
    labelsInput.addEventListener('input', updatePagesInfo);
    copiesInput.addEventListener('input', updatePagesInfo);
    skipInput.addEventListener('input', updatePagesInfo);
    updatePagesInfo();

    /* 数据行选择条（仅当有数据时） */
    var dataBlock = null;
    if (useData) {
      dataBlock = mk('div', { class: 'prop-section', style: 'padding:10px 0 0' }, [
        mk('div', { class: 'field wide' }, [
          mk('label', { text: '打印数据行' }),
          mk('div', { class: 'input-group' }, [
            mk('button', {
              class: 'btn sm', text: '全部 ' + WL.data.state.rows.length + ' 行',
              on: {
                click: function () {
                  WL.data.state.selectedRows = WL.data.state.rows.map(function (_, i) { return i; });
                  useData = true; dataRowsCount = WL.data.effectiveRows().length;
                  updatePagesInfo(); WL.datapanel.render();
                }
              }
            }),
            mk('button', {
              class: 'btn sm', text: '去数据面板选行',
              on: { click: function () { api.close(); WL.panels.switchTab('data'); } }
            }),
            mk('button', {
              class: 'btn sm', text: '不用数据',
              on: {
                click: function () {
                  useData = false;
                  updatePagesInfo();
                  WL.toast('已切换为普通打印（不按数据行）');
                }
              }
            })
          ])
        ])
      ]);
    }

    var body = mk('div', {}, [
      previewLabel,
      printerNode,
      dataBlock,
      mk('div', { class: 'field wide' }, [
        mk('label', { text: '打印张数与序号' }),
        mk('div', { class: 'input-group' }, [
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:2px', text: '张数' }),
            labelsInput
          ]),
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:2px', text: '份数' }),
            copiesInput
          ]),
          mk('div', { class: 'grow' }, [
            mk('div', { style: 'font-size:10.5px;color:var(--ink-3);margin-bottom:2px', text: '起始序号' }),
            seqInput
          ])
        ])
      ]),
      mk('div', { class: 'field wide' }, [
        mk('label', { text: '跳过前 N 个位置（补打用）' }),
        skipInput
      ]),
      pagesInfo,
      mk('div', { class: 'hint', html:
        '<b>关于尺寸：</b>页面已按 <b>' + U.fmtNum(layout.pageW) + ' × ' +
        U.fmtNum(layout.pageH) + ' mm</b> 设好，打印时请务必：<br />' +
        '① 缩放 = 100% 或「实际大小」　② 边距 = 「无」　③ 关闭「适应页面」<br />' +
        '否则会被浏览器缩放导致尺寸不准。' })
    ]);

    var api = WL.ui.dialog({
      title: '打印标签',
      body: body,
      width: 'narrow',
      className: isMobile ? 'mobile-print-dialog' : '',
      buttons: [
        {
          text: '导出 PDF',
          onClick: function () {
            P.exportPdf({
              labels: Math.max(1, parseInt(labelsInput.value || '1', 10)),
              startSeq: Math.max(0, parseInt(seqInput.value || '1', 10)),
              skip: Math.max(0, parseInt(skipInput.value || '0', 10))
            });
            api.close();
          }
        },
        {
          text: '导出 PNG',
          onClick: function () {
            P.exportPng({ dpi: 300 });
            api.close();
          }
        },
        {
          text: '打印', class: 'primary',
          onClick: function () {
            P.browserPrint({
              labels: Math.max(1, parseInt(labelsInput.value || '1', 10)),
              copies: Math.max(1, parseInt(copiesInput.value || '1', 10)),
              startSeq: Math.max(0, parseInt(seqInput.value || '1', 10)),
              skip: Math.max(0, parseInt(skipInput.value || '0', 10)),
              cutMarks: true,
              showBorder: false
            });
            api.close();
          }
        }
      ]
    });

    function TPLThumb() {
      var wrap = mk('div', {
        style: 'width:96px;height:70px;background:#fff;border:1px solid var(--line);' +
          'border-radius:5px;display:grid;place-items:center;overflow:hidden;flex:none'
      });
      var t = WL.templates.thumbnail(ED.docData(), 92, 66);
      if (t) wrap.appendChild(t);
      return wrap;
    }
  };

  /* ---------------- 导出 ---------------- */
  /* ---------------- 打印记录 ---------------- */
  /**
   * 记录一次打印 / 导出，供「打印记录」面板回读
   * 快照里保存完整的文档与数据表，点一下就能把内容还原回编辑器继续改。
   */
  P.recordHistory = function (info) {
    if (!WL.store || !WL.store.savePrintLog) return null;
    info = info || {};
    var doc = ED.doc;
    if (!doc) return null;

    var layout = WL.doc.sheetLayout(doc);
    var labelsPerPage = doc.layout === 'sheet' ? layout.count : 1;
    var useData = WL.data && WL.data.hasData() && !(info.requested && info.requested.useData === false);
    var dataRows = useData ? WL.data.effectiveRows() : null;
    var totalLabels = useData
      ? Math.max(1, dataRows.length)
      : Math.max(1, (info.requested && info.requested.labels) || 1);
    var pageCount = Math.max(1, Math.ceil(totalLabels / labelsPerPage));

    var thumb = '';
    try {
      if (WL.templates && WL.templates.thumbnailDataUrl) {
        thumb = WL.templates.thumbnailDataUrl(ED.docData(), 120, 88);
      }
    } catch (e) { }

    var rec = {
      name: doc.name || '未命名模板',
      docSnapshot: U.clone(ED.docData()),
      dataSnapshot: (WL.data && WL.data.hasData()) ? U.clone({
        headers: WL.data.state.headers,
        rows: WL.data.state.rows,
        name: WL.data.state.name,
        selectedRows: WL.data.state.selectedRows,
        pastedAt: WL.data.state.pastedAt
      }) : null,
      labelCount: totalLabels,
      pageCount: pageCount,
      rowsUsed: useData ? dataRows.length : 0,
      paper: doc.paperName + ' / ' + doc.label.width + '×' + doc.label.height + 'mm',
      mode: info.mode || 'browser',
      printer: info.printer || '',
      thumbnail: thumb
    };
    var saved = WL.store.savePrintLog(rec);
    if (WL.printhistory && WL.printhistory.notifyChanged) WL.printhistory.notifyChanged();
    return saved;
  };

  P.exportPdf = function (opts) {
    WL.toast('正在生成 PDF（300dpi）…');
    P.buildPdfBlob(opts).then(function (blob) {
      U.downloadBlob(blob, safeName(ED.doc.name || 'label') + '.pdf');
      WL.toast('PDF 已导出', 'ok');
      P.recordHistory({ mode: 'pdf', requested: opts });
    }).catch(function (e) {
      console.error(e);
      WL.toast('PDF 导出失败：' + e.message, 'err');
    });
  };

  P.exportPng = function (opts) {
    opts = opts || {};
    var doc = ED.doc;
    var layout = WL.doc.sheetLayout(doc);
    if (pageCount > P.MAX_PAGES) {
      throw new Error('一次最多生成 ' + P.MAX_PAGES + ' 页，当前需要 ' + pageCount +
        ' 页。请减少行数，或在数据面板里分段选择行打印。');
    }

    var dpi = opts.dpi || 300;
    var pxPerMm = dpi / 25.4;
    var wpx = Math.round(layout.pageW * pxPerMm);
    var hpx = Math.round(layout.pageH * pxPerMm);
    var res = WL.render.buildSvg(doc, {
      scale: wpx / layout.pageW, index: opts.index || 0,
      showGrid: false, showGuides: false,
      clipLabel: true
    });
    var svg = res.svg;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', wpx);
    svg.setAttribute('height', hpx);
    var data = new XMLSerializer().serializeToString(svg);
    var url = URL.createObjectURL(new Blob([data], { type: 'image/svg+xml;charset=utf-8' }));
    var img = new Image();
    img.onload = function () {
      var canvas = document.createElement('canvas');
      canvas.width = wpx; canvas.height = hpx;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, wpx, hpx);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (blob) {
        U.downloadBlob(blob, safeName(doc.name || 'label') + '.png');
        WL.toast('PNG 已导出（' + dpi + ' dpi）', 'ok');
        P.recordHistory({ mode: 'png', requested: opts });
      }, 'image/png');
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      WL.toast('PNG 导出失败', 'err');
    };
    img.src = url;
  };

  function safeName(s) {
    return String(s || 'label').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  }

  P.buildPdfBlob = P.buildPdfBlob;
})(window.WL = window.WL || {});
