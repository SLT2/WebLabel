/* ==========================================================================
   WebLabel · 画布渲染与交互
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var ED = WL.editor;

  var CV = WL.canvas = {};
  var els = {};
  var drag = null;
  var lastClick = null;   // {id,time,x,y} 用于自行识别双击
  var inlineEditor = null;
  var inlineElId = null;
  var rafPending = false;

  CV.init = function () {
    els.stage = U.$('#stage');
    els.stageInner = U.$('#stage-inner');
    els.paper = U.$('#paper');
    els.holder = U.$('#canvas-holder');
    els.selLayer = U.$('#selection-layer');
    els.zoomVal = U.$('#zoom-val');
    els.statusSize = U.$('#status-size');
    els.statusZoom = U.$('#status-zoom');
    els.statusSel = U.$('#status-sel');
    els.statusMode = U.$('#status-mode');

    bindStageEvents();
    ED.on('change', function (e) {
      // 选中状态变化不需要重绘 SVG —— 重建 DOM 会让浏览器丢掉 dblclick，
      // 双击进入文字编辑就失效了。
      if (e && e.reason === 'selection') return;
      scheduleRender();
    });
    ED.on('doc', function () { scheduleRender(); setTimeout(CV.fit, 30); });
    ED.on('selection', function () { updateSelection(); updateStatusText(); });
    ED.on('zoom', function () { render(); });
    ED.on('view', render);
    ED.on('history', function () { updateStatusText(); });
    setTool('select');
    return CV;
  };

  /* ---------------- 渲染 ---------------- */
  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      render();
    });
  }

  CV.renderNow = function () { render(); };

  function render() {
    if (!ED.doc || !els.holder) return;
    var zoom = ED.zoom;
    var scale = zoom * U.MM_PX;
    var isPrint = ED.view === 'print';

    var res = WL.render.buildSvg(ED.doc, {
      scale: scale,
      index: ED.previewIndex || 0,
      vars: ED.doc.variables,
      showGrid: !isPrint && ED.doc.grid && ED.doc.grid.show,
      showGuides: !isPrint,
      // 设计视图不裁剪：超出标签的元素也要能看见、能选中、能拖回来
      clipLabel: isPrint,
      // 数据源：设计时显示当前预览行，便于直观调整
      dataState: WL.data ? WL.data.state : null,
      rowIndexes: (WL.data && WL.data.hasData())
        ? [WL.data.state.selectedRows[0] !== undefined
          ? WL.data.state.selectedRows[0]
          : (ED.dataPreviewRow || 0)]
        : null
    });
    var svg = res.svg;
    var layout = res.layout;

    var wpx = layout.pageW * scale;
    var hpx = layout.pageH * scale;
    els.paper.style.width = wpx + 'px';
    els.paper.style.height = hpx + 'px';
    els.holder.innerHTML = '';
    els.holder.appendChild(svg);
    svg.style.width = wpx + 'px';
    svg.style.height = hpx + 'px';
    svg.style.pointerEvents = isPrint ? 'none' : '';

    CV.layout = layout;
    CV.scale = scale;

    els.zoomVal.textContent = Math.round(zoom * 100) + '%';
    els.statusZoom.textContent = Math.round(zoom * 100) + '%';
    els.statusMode.textContent = isPrint ? '打印预览' : '设计视图';
    if (WL.app) WL.app.updateMeta();

    // 更新已有内联编辑器位置（不重建它）
    if (inlineEditor && inlineElId) positionInline(inlineEditor, ED.getEl(inlineElId));
    updateSelection();
    updateStatusText();
    CV.expandStageForOverflow();
  }

  function updateStatusText() {
    var n = ED.selection.length;
    var doc = ED.doc;
    if (n === 0) {
      els.statusSel.textContent = '未选择元素';
    } else if (n === 1) {
      var el = ED.getEl(ED.selection[0]);
      els.statusSel.textContent = (el && (el.name || typeName(el))) + (el ?
        '　' + U.fmtNum(el.x) + ', ' + U.fmtNum(el.y) + ' mm　' +
        U.fmtNum(el.w) + ' × ' + U.fmtNum(el.h) + ' mm' : '');
    } else {
      els.statusSel.textContent = n + ' 个元素';
    }
    if (doc && els.statusSize) {
      els.statusSize.textContent = doc.paperName + ' · ' +
        U.fmtNum(doc.label.width) + ' × ' + U.fmtNum(doc.label.height) + ' mm';
    }
  }

  function typeName(el) {
    if (!el) return '';
    var map = {
      text: '文字', 'barcode-text': '文字', barcode: '条形码', qr: '二维码',
      rect: '矩形', ellipse: '椭圆', line: '直线', image: '图片', table: '表格'
    };
    return map[el.type] || '元素';
  }
  CV.typeName = typeName;

  /* ---------------- 坐标换算 ---------------- */
  function toPx(mm) { return mm * (CV.scale || 3.78); }

  function layoutOffset() {
    var l = CV.layout || WL.doc.sheetLayout(ED.doc);
    return { x: l.startX || 0, y: l.startY || 0 };
  }

  /* ---------------- 旋转坐标工具 ---------------- */
  /**
   * 把元素自身的局部坐标 (lx, ly)（相对元素左上角）换算成页面 mm 坐标，
   * 考虑元素自身的 rotation（绕元素中心旋转）。
   */
  function localToPage(el, lx, ly) {
    var cx = el.x + el.w / 2;
    var cy = el.y + el.h / 2;
    // 相对中心的偏移
    var dx = (el.x + lx) - cx;
    var dy = (el.y + ly) - cy;
    var rad = (el.rotation || 0) * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos
    };
  }

  /** 把页面坐标的位移向量，旋转到元素自身坐标系 */
  function pageDeltaToLocal(el, dx, dy) {
    var rad = -((el.rotation || 0) * Math.PI / 180);
    var cos = Math.cos(rad), sin = Math.sin(rad);
    return {
      dx: dx * cos - dy * sin,
      dy: dx * sin + dy * cos
    };
  }

  /* ---------------- 控制柄方向 ---------------- */
  /** 按元素旋转角，算出该方向手柄在屏幕上应显示的光标 */
  function cursorForHandle(dir, rotation) {
    var baseAngle = {
      e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315
    }[dir];
    if (baseAngle === undefined) return 'default';
    // 元素顺时针旋转 rotation 度 → 光标方向也要顺时针转
    var total = (baseAngle + rotation + 360) % 360;
    var nearest = Math.round(total / 45) * 45 % 360;
    return {
      0: 'ew-resize',
      45: 'nwse-resize',
      90: 'ns-resize',
      135: 'nesw-resize',
      180: 'ew-resize',
      225: 'nwse-resize',
      270: 'ns-resize',
      315: 'nesw-resize'
    }[nearest] || 'default';
  }

  /* ---------------- 选择框 ---------------- */
  function updateSelection() {
    if (!els.selLayer) return;
    els.selLayer.innerHTML = '';
    if (ED.view === 'print') return;
    var off = layoutOffset();
    var list = ED.selection.map(ED.getEl).filter(function (e) {
      return e && e.visible !== false;
    });

    list.forEach(function (el) {
      var box = mk('div', { class: 'sel-box' + (list.length > 1 ? ' multi' : '') });
      box.style.left = toPx(off.x + el.x) + 'px';
      box.style.top = toPx(off.y + el.y) + 'px';
      box.style.width = Math.max(toPx(el.w), 1) + 'px';
      box.style.height = Math.max(toPx(el.h), 1) + 'px';
      if (el.rotation) {
        box.style.transform = 'rotate(' + el.rotation + 'deg)';
        box.style.transformOrigin = 'center center';
      }
      els.selLayer.appendChild(box);

      if (list.length === 1 && !el.locked) {
        var dirs = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
        dirs.forEach(function (dir) {
          // 控制柄跟着元素旋转：局部坐标 → 旋转后的页面坐标
          var lx = dir.indexOf('w') >= 0 ? 0 : dir.indexOf('e') >= 0 ? el.w : el.w / 2;
          var ly = dir.indexOf('n') >= 0 ? 0 : dir.indexOf('s') >= 0 ? el.h : el.h / 2;
          var pt = localToPage(el, lx, ly);
          /* 光标方向也要跟着旋转：
             把「e/n/w/s」的方向按元素旋转角换算成实际屏幕方向，
             否则旋转 90° 后拖右边中点显示的是上下箭头，视觉上和操作方向矛盾。 */
          var cursorForDir = cursorForHandle(dir, el.rotation || 0);

          els.selLayer.appendChild(mk('div', {
            class: 'sel-handle ' + dir,
            data: { handle: dir, id: el.id },
            style: {
              left: toPx(off.x + pt.x) + 'px',
              top: toPx(off.y + pt.y) + 'px',
              transform: 'translate(-50%, -50%) rotate(' + (el.rotation || 0) + 'deg)',
              cursor: cursorForDir
            }
          }));
        });
        // 中央「移动」手柄：光标提示 + 直接拖拽整块元素
        els.selLayer.appendChild(mk('div', {
          class: 'sel-move',
          data: { handle: 'move', id: el.id },
          title: '拖动移动',
          html: '<svg viewBox="0 0 24 24" width="14" height="14">' +
            '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3' +
            'M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" fill="none" ' +
            'stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
          style: {
            left: toPx(off.x + el.x + el.w / 2) + 'px',
            top: toPx(off.y + el.y + el.h / 2) + 'px'
          }
        }));
        // 旋转手柄
        els.selLayer.appendChild(mk('div', {
          class: 'sel-handle sel-rot',
          data: { handle: 'rotate', id: el.id },
          style: {
            left: toPx(off.x + el.x + el.w / 2) + 'px',
            top: toPx(off.y + el.y - 4) + 'px'
          }
        }));
      }
    });

    // 多选整体框
    if (list.length > 1) {
      var minX = Math.min.apply(null, list.map(function (e) { return e.x; }));
      var minY = Math.min.apply(null, list.map(function (e) { return e.y; }));
      var maxX = Math.max.apply(null, list.map(function (e) { return e.x + e.w; }));
      var maxY = Math.max.apply(null, list.map(function (e) { return e.y + e.h; }));
      els.selLayer.appendChild(mk('div', {
        class: 'sel-box multi',
        style: {
          left: toPx(off.x + minX) + 'px', top: toPx(off.y + minY) + 'px',
          width: toPx(maxX - minX) + 'px', height: toPx(maxY - minY) + 'px',
          background: 'rgba(47,107,255,.04)'
        }
      }));
      els.selLayer.appendChild(mk('div', {
        class: 'sel-count',
        text: list.length + ' 个元素 · ' + U.fmtNum(maxX - minX) + ' × ' + U.fmtNum(maxY - minY) + ' mm',
        style: { left: toPx(off.x + minX) + 'px', top: toPx(off.y + minY) + 'px' }
      }));
    }
  }

  CV.updateSelection = updateSelection;

  /* ---------------- 吸附辅助线 ---------------- */
  function drawSnapGuides(guides, scale) {
    scale = scale || CV.scale || 3.78;
    var old = els.paper.querySelectorAll('.snap-line');
    for (var i = 0; i < old.length; i++) old[i].remove();
    var l = CV.layout || { pageW: 0, pageH: 0 };
    (guides || []).forEach(function (g) {
      var line = mk('div', { class: 'snap-line ' + (g.axis === 'v' ? 'v' : 'h') });
      if (g.axis === 'v') {
        line.style.left = toPx(g.pos) + 'px';
        line.style.top = '0';
        line.style.height = toPx(l.pageH) + 'px';
      } else {
        line.style.top = toPx(g.pos) + 'px';
        line.style.left = '0';
        line.style.width = toPx(l.pageW) + 'px';
      }
      els.paper.appendChild(line);
    });
  }

  function clearSnapGuides() {
    var old = els.paper.querySelectorAll('.snap-line');
    for (var i = 0; i < old.length; i++) old[i].remove();
  }

  /* ---------------- 命中与坐标 ---------------- */
  function hitElement(target) {
    while (target && target !== els.paper) {
      if (target.dataset && target.dataset.id) return target.dataset.id;
      target = target.parentNode;
    }
    return null;
  }

  function localPoint(e) {
    var rect = els.paper.getBoundingClientRect();
    var scale = CV.scale || 3.78;
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  }

  /* ---------------- 舞台事件 ---------------- */
  function bindStageEvents() {
    var paper = els.paper;

    paper.addEventListener('pointerdown', function (e) {
      if (ED.view === 'print') return;
      if (e.button !== 0) return;
      if (inlineEditor && !inlineEditor.contains(e.target)) commitInline();

      var handleEl = e.target.closest && e.target.closest('[data-handle]');
      if (handleEl) {
        e.preventDefault();
        startResize(e, handleEl.dataset.handle, handleEl.dataset.id);
        return;
      }

      var elId = hitElement(e.target);
      var additive = e.shiftKey || e.metaKey || e.ctrlKey;

      if (elId) {
        var el = ED.getEl(elId);
        if (!el) return;
        if (el.locked) {
          ED.select([elId], additive);
          WL.toast('该元素已锁定，解锁后才能移动');
          return;
        }

        // 自己识别双击：DOM 可能因选中态重绘而被替换，
        // 浏览器合成的 dblclick 在这种情况下不会派发。
        var now = Date.now();
        var isDouble = (lastClick && lastClick.id === elId &&
          now - lastClick.time < 420 &&
          Math.abs(e.clientX - lastClick.x) < 8 &&
          Math.abs(e.clientY - lastClick.y) < 8);
        lastClick = { id: elId, time: now, x: e.clientX, y: e.clientY };
        if (isDouble) {
          lastClick = null;
          ED.select([elId]);
          if (el.type === 'text' || el.type === 'barcode-text') {
            e.preventDefault();
            startInline(el);
          } else if (WL.panels) {
            WL.panels.focusProps(el.type + '-content');
          }
          return;
        }

        if (!ED.isSelected(elId)) ED.select([elId], additive);
        else if (additive) {
          ED.select([elId], true);
          if (!ED.isSelected(elId)) return;
        }
        // 注意：这里不能 preventDefault()，否则浏览器不会再合成 dblclick 事件，
        // 双击进入文字编辑就永远触发不了。
        startDrag(e, elId);
      } else {
        lastClick = null;
        if (!additive) ED.clearSelection();
        startMarquee(e);
      }
    });

    // 原生 dblclick 兜底（DOM 未被替换时浏览器会派发）
    paper.addEventListener('dblclick', function (e) {
      if (ED.view === 'print') return;
      if (inlineEditor) return;          // 已经在编辑，不重复进入
      var elId = hitElement(e.target);
      if (!elId) return;
      var el = ED.getEl(elId);
      if (!el || el.locked) return;
      e.preventDefault();
      if (el.type === 'text' || el.type === 'barcode-text') {
        startInline(el);
      } else if (WL.panels) {
        WL.panels.focusProps(el.type + '-content');
      }
    });

    paper.addEventListener('contextmenu', function (e) {
      if (ED.view === 'print') return;
      e.preventDefault();
      var elId = hitElement(e.target);
      if (elId && !ED.isSelected(elId)) ED.select([elId]);
      showContextMenu(e.clientX, e.clientY, !!elId);
    });

    document.addEventListener('keydown', onKeyDown);

    els.stage.addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        ED.setZoom(ED.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
        render();
      }
    }, { passive: false });

    window.addEventListener('resize', U.debounce(function () {
      if (ED.view !== 'print' && CV.autoFit) CV.fit();
    }, 200));
  }

  /* ---------------- 拖拽移动 ---------------- */
  function startDrag(e, id) {
    var el = ED.getEl(id);
    if (!el) return;
    var start = localPoint(e);
    var selected = ED.selectedEls().filter(function (x) { return !x.locked; });
    if (!selected.length) selected = [el];
    var origin = selected.map(function (x) { return { el: x, x: x.x, y: x.y }; });
    var ids = selected.map(function (x) { return x.id; });
    var anchor = origin[0];
    var moved = false;
    var shiftAxis = null;

    function onMove(ev) {
      var p = localPoint(ev);
      var dx = p.x - start.x, dy = p.y - start.y;
      if (!moved && (Math.abs(dx) * (CV.scale || 3.78) > 2 || Math.abs(dy) * (CV.scale || 3.78) > 2)) {
        moved = true;
      }
      if (!moved) return;

      if (ev.shiftKey) {
        if (shiftAxis === null) shiftAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (shiftAxis === 'x') dy = 0; else dx = 0;
      } else shiftAxis = null;

      var snap = ED.snapMove(anchor.x + dx, anchor.y + dy, anchor.el.w, anchor.el.h, ids, 1.2);
      var realDx = snap.x - anchor.x, realDy = snap.y - anchor.y;
      if (shiftAxis === 'x') realDy = 0;
      if (shiftAxis === 'y') realDx = 0;

      ED.mutateLive(function () {
        origin.forEach(function (o) {
          o.el.x = U.round(o.x + realDx, 2);
          o.el.y = U.round(o.y + realDy, 2);
        });
      });
      drawSnapGuides(snap.guides);
      updateSelection();
      updateStatusText();
    }

    function onUp() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      clearSnapGuides();
      if (moved) ED.commit('移动元素');
      render();
      if (WL.panels && WL.panels.refreshGeometry) WL.panels.refreshGeometry();
    }

    document.body.style.cursor = 'move';
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
  }

  /* ---------------- 缩放 ---------------- */
  function startResize(e, handle, id) {
    var el = ED.getEl(id);
    if (!el) return;
    if (handle === 'rotate') { startRotate(e, el); return; }
    if (handle === 'move') { startDrag(e, id); return; }
    var start = localPoint(e);
    var startRect = { x: el.x, y: el.y, w: el.w, h: el.h };
    var startAspect = startRect.w / Math.max(startRect.h, 0.01);
    var rot = el.rotation || 0;
    // 分割线是 0 高度的元素，不能被最小高度撑成 1mm
    var isLine = el.type === 'line' || el.type === 'hline';
    var cursor = getComputedStyle(e.target).cursor;
    document.body.style.cursor = cursor;

    function onMove(ev) {
      var p = localPoint(ev);
      var dxPage = p.x - start.x, dyPage = p.y - start.y;
      /* 关键：把鼠标的页面位移转到元素自身坐标系。
         元素旋转后，拖右边中点实际应改变「宽度」，而不是按屏幕水平方向改。 */
      var local = pageDeltaToLocal(el, dxPage, dyPage);
      var dx = local.dx, dy = local.dy;
      var r = { x: startRect.x, y: startRect.y, w: startRect.w, h: startRect.h };
      var minW = 1;
      var minH = isLine ? 0 : 1;

      if (handle.indexOf('e') >= 0) r.w = startRect.w + dx;
      if (handle.indexOf('s') >= 0) r.h = startRect.h + dy;
      if (handle.indexOf('w') >= 0) { r.w = startRect.w - dx; r.x = startRect.x + dx; }
      if (handle.indexOf('n') >= 0) { r.h = startRect.h - dy; r.y = startRect.y + dy; }

      if (ev.shiftKey && handle.length === 2) {
        r.h = r.w / startAspect;
        if (handle.indexOf('n') >= 0) r.y = startRect.y + startRect.h - r.h;
      }
      if (r.w < minW) {
        if (handle.indexOf('w') >= 0) r.x = startRect.x + startRect.w - minW;
        r.w = minW;
      }
      if (r.h < minH) {
        if (handle.indexOf('n') >= 0) r.y = startRect.y + startRect.h - minH;
        r.h = minH;
      }

      if (ED.doc.grid && ED.doc.grid.snap) {
        var step = ED.doc.grid.step || 0.5;
        r.x = Math.round(r.x / step) * step;
        r.y = Math.round(r.y / step) * step;
        r.w = Math.round(r.w / step) * step;
        r.h = Math.round(r.h / step) * step;
      }

      ED.mutateLive(function () {
        if (rot) {
          /* 元素带旋转时，改变 w/h 会让中心漂移。
             这里保持「被拖动的对边/对角」在屏幕上不动：
             先算出旧中心，再按新的宽高重算左上角，使中心沿着被拖方向的法线移动。 */
          var oldCx = startRect.x + startRect.w / 2;
          var oldCy = startRect.y + startRect.h / 2;

          // 被拖动的边在自身坐标里离中心的偏移，旋转后反馈给中心位移
          var dW = r.w - startRect.w;
          var dH = r.h - startRect.h;

          // 元素坐标系里，中心应移动的量：拖右边时右边缘固定 → 中心移动 dW/2
          var cxShiftLocal = 0, cyShiftLocal = 0;
          if (handle.indexOf('e') >= 0) cxShiftLocal = dW / 2;
          if (handle.indexOf('w') >= 0) cxShiftLocal = -dW / 2;
          if (handle.indexOf('s') >= 0) cyShiftLocal = dH / 2;
          if (handle.indexOf('n') >= 0) cyShiftLocal = -dH / 2;

          // 把自身坐标的位移旋转到页面坐标
          var rad = rot * Math.PI / 180;
          var cos = Math.cos(rad), sin = Math.sin(rad);
          var shiftX = cxShiftLocal * cos - cyShiftLocal * sin;
          var shiftY = cxShiftLocal * sin + cyShiftLocal * cos;

          var newCx = oldCx + shiftX;
          var newCy = oldCy + shiftY;

          el.w = U.round(Math.max(minW, r.w), 2);
          el.h = U.round(Math.max(minH, r.h), 2);
          el.x = U.round(newCx - el.w / 2, 2);
          el.y = U.round(newCy - el.h / 2, 2);
        } else {
          el.x = U.round(r.x, 2);
          el.y = U.round(r.y, 2);
          el.w = U.round(Math.max(minW, r.w), 2);
          el.h = U.round(Math.max(minH, r.h), 2);
        }
      });
      updateSelection();
      if (WL.panels && WL.panels.refreshGeometry) WL.panels.refreshGeometry();
      updateStatusText();
    }

    function onUp() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      ED.commit('调整大小');
      render();
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
  }

  function startRotate(e, el) {
    var offset = layoutOffset();
    var center = { x: offset.x + el.x + el.w / 2, y: offset.y + el.y + el.h / 2 };
    var start = localPoint(e);
    var startAngle = Math.atan2(start.y - center.y, start.x - center.x);
    var startRot = el.rotation || 0;

    function onMove(ev) {
      var p = localPoint(ev);
      var ang = Math.atan2(p.y - center.y, p.x - center.x);
      var deg = startRot + (ang - startAngle) * 180 / Math.PI;
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
      ED.mutateLive(function () { el.rotation = U.round(((deg % 360) + 360) % 360, 1); });
      updateSelection();
      if (WL.panels && WL.panels.refreshGeometry) WL.panels.refreshGeometry();
      updateStatusText();
    }
    function onUp() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      ED.commit('旋转元素');
      render();
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
  }

  /* ---------------- 框选 ---------------- */
  function startMarquee(e) {
    var start = localPoint(e);
    var marquee = mk('div', { class: 'marquee' });
    els.paper.appendChild(marquee);
    var moved = false;
    var last = { x: start.x, y: start.y };

    function onMove(ev) {
      var p = localPoint(ev);
      last = p;
      var x = Math.min(start.x, p.x), y = Math.min(start.y, p.y);
      var w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y);
      if (w * (CV.scale || 3.78) > 2 || h * (CV.scale || 3.78) > 2) moved = true;
      marquee.style.left = toPx(x) + 'px';
      marquee.style.top = toPx(y) + 'px';
      marquee.style.width = toPx(w) + 'px';
      marquee.style.height = toPx(h) + 'px';
    }
    function onUp() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      marquee.remove();
      if (!moved) return;
      var off = layoutOffset();
      var box = {
        l: Math.min(start.x, last.x) - off.x,
        r: Math.max(start.x, last.x) - off.x,
        t: Math.min(start.y, last.y) - off.y,
        b: Math.max(start.y, last.y) - off.y
      };
      var hits = (ED.doc.elements || []).filter(function (el) {
        if (el.locked || el.visible === false) return false;
        return (el.x + el.w) > box.l && el.x < box.r &&
          (el.y + el.h) > box.t && el.y < box.b;
      }).map(function (el) { return el.id; });
      if (hits.length) ED.select(hits, false);
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
  }

  /* ---------------- 双击内联编辑 ---------------- */
  function positionInline(ta, el) {
    if (!ta || !el) return;
    var off = layoutOffset();
    var zoom = ED.zoom;
    ta.style.left = toPx(off.x + el.x) + 'px';
    ta.style.top = toPx(off.y + el.y) + 'px';
    ta.style.width = Math.max(toPx(el.w), 40) + 'px';
    ta.style.height = Math.max(toPx(el.h), 22) + 'px';
    ta.style.fontSize = (el.fontSize * zoom * U.MM_PX) + 'px';
    ta.style.lineHeight = el.lineHeight || 1.25;
  }

  function startInline(el) {
    if (inlineEditor) {
      if (inlineElId === el.id) { inlineEditor.focus(); return; }
      commitInline();
    }
    var ta = mk('textarea', { class: 'inline-editor', spellcheck: false });
    ta.value = el.text || '';
    ta.style.fontFamily = WL.doc.fontStack(el.font);
    ta.style.fontWeight = el.weight || 'normal';
    ta.style.fontStyle = el.italic ? 'italic' : 'normal';
    ta.style.textAlign = el.align || 'left';
    ta.style.letterSpacing = ((el.letterSpacing || 0) * ED.zoom * U.MM_PX) + 'px';
    ta.style.color = el.color || '#111';

    // 放在 paper 上而不是选择层，避免选择框重绘时被清掉
    els.paper.appendChild(ta);
    inlineEditor = ta;
    inlineElId = el.id;
    positionInline(ta, el);

    ta.focus();
    ta.select();

    var self = ta;
    var syncSel = function () {
      CV.inlineRange = {
        id: el.id,
        start: self.selectionStart || 0,
        end: self.selectionEnd || 0
      };
      ED.emit('inlineRange', CV.inlineRange);
    };

    ta.addEventListener('input', function () {
      if (inlineElId !== el.id) return;
      var val = self.value;
      if (Array.isArray(el.runs)) ED.reflowRuns(el, val);
      ED.mutateLive(function () { el.text = val; });
      var g = els.holder.querySelector('.wl-el[data-id="' + el.id + '"]');
      if (g) {
        g.innerHTML = WL.render.renderElement(el, {
          w: el.w, h: el.h, scale: CV.scale || 3.78,
          resolve: function (t) {
            return WL.doc.resolve(t, {
              vars: ED.doc.variables, index: ED.previewIndex || 0, date: new Date()
            });
          }
        });
      }
      syncSel();
    });
    ['keyup', 'mouseup', 'select', 'click', 'focus'].forEach(function (evt) {
      ta.addEventListener(evt, function () { setTimeout(syncSel, 0); });
    });
    ta.addEventListener('blur', function () { setTimeout(commitInline, 0); });
    ta.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); cancelInline(); }
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); commitInline(); }
      setTimeout(syncSel, 0);
    });
    CV.inlineActive = true;
    syncSel();
  }

  /** 当前内联编辑里的选区（供属性面板调节局部字号） */
  CV.inlineSelection = function () {
    if (!inlineEditor || !inlineElId) return null;
    return {
      id: inlineElId,
      start: inlineEditor.selectionStart || 0,
      end: inlineEditor.selectionEnd || 0,
      text: inlineEditor.value || ''
    };
  };

  /** 选取任意区间（面板里点「选中这段」时用） */
  CV.selectInlineRange = function (start, end) {
    if (!inlineEditor) return false;
    inlineEditor.focus();
    inlineEditor.setSelectionRange(start, end);
    CV.inlineRange = { id: inlineElId, start: start, end: end };
    ED.emit('inlineRange', CV.inlineRange);
    return true;
  };

  function commitInline() {
    if (!inlineEditor) { CV.inlineActive = false; return; }
    var ta = inlineEditor;
    var id = inlineElId;
    var text = ta.value;
    var el = id ? ED.getEl(id) : null;
    inlineEditor = null;
    inlineElId = null;
    ta.remove();
    CV.inlineActive = false;
    CV.inlineRange = null;
    ED.emit('inlineRange', null);
    if (el && el.text !== text) {
      ED.mutate(function () {
        if (Array.isArray(el.runs)) ED.reflowRuns(el, text);
        el.text = text;
      }, '编辑文字');
    } else {
      render();
    }
  }

  function cancelInline() {
    if (!inlineEditor) return;
    var ta = inlineEditor;
    inlineEditor = null;
    inlineElId = null;
    ta.remove();
    CV.inlineActive = false;
    CV.inlineRange = null;
    ED.emit('inlineRange', null);
    render();
  }
  CV.endInline = commitInline;

  CV.startInlineById = function (id) {
    var el = ED.getEl(id);
    if (!el) return;
    ED.select([id]);
    if (el.type === 'text' || el.type === 'barcode-text') startInline(el);
    else if (WL.panels) WL.panels.focusProps(el.type + '-content');
  };

  /* ---------------- 右键菜单 ---------------- */
  function showContextMenu(x, y, hasEl) {
    var items = [];
    var el = ED.selectedEls()[0];
    if (hasEl && el) {
      items.push(
        { label: '复制', kbd: U.modKey() + '+C', onClick: function () { ED.copy(false); } },
        { label: '剪切', kbd: U.modKey() + '+X', onClick: function () { ED.copy(true); } },
        { label: '复制副本', kbd: U.modKey() + '+D', onClick: function () { ED.duplicate(); } },
        { type: 'sep' },
        { label: '置于顶层', onClick: function () { ED.toFront(); } },
        { label: '上移一层', onClick: function () { ED.raise(); } },
        { label: '下移一层', onClick: function () { ED.lower(); } },
        { label: '置于底层', onClick: function () { ED.toBack(); } },
        { type: 'sep' },
        {
          label: el.locked ? '解锁元素' : '锁定元素',
          onClick: function () {
            ED.mutate(function () { el.locked = !el.locked; }, el.locked ? '解锁' : '锁定');
          }
        },
        {
          label: el.visible === false ? '显示元素' : '隐藏元素',
          onClick: function () {
            ED.mutate(function () { el.visible = el.visible === false; }, '显示/隐藏');
          }
        },
        { type: 'sep' },
        { label: '删除', kbd: 'Del', onClick: function () { ED.removeElements(); } }
      );
    } else {
      items.push(
        { label: '粘贴', kbd: U.modKey() + '+V', disabled: !ED.clipboard, onClick: function () { ED.paste(); } },
        { label: '全选', kbd: U.modKey() + '+A', onClick: function () { ED.selectAll(); } },
        { type: 'sep' },
        {
          label: (ED.doc.grid.show ? '✓ ' : '') + '显示网格',
          onClick: function () {
            ED.mutate(function () { ED.doc.grid.show = !ED.doc.grid.show; }, '网格显示');
          }
        },
        {
          label: (ED.doc.grid.snap ? '✓ ' : '') + '对齐网格',
          onClick: function () {
            ED.mutate(function () { ED.doc.grid.snap = !ED.doc.grid.snap; }, '网格吸附');
          }
        },
        { type: 'sep' },
        { label: '纸张设置…', onClick: function () { WL.panels.openPageSetup(); } },
        { label: '适应窗口', kbd: U.modKey() + '+0', onClick: function () { CV.fit(); } }
      );
    }
    WL.ui.menu(items, { x: x, y: y });
  }

  /* ---------------- 键盘 ---------------- */
  function onKeyDown(e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (document.querySelector('.modal-mask')) return;
    var mod = e.ctrlKey || e.metaKey;
    var key = (e.key || '').toLowerCase();

    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) ED.redo(); else ED.undo(); render(); return; }
    if (mod && key === 'y') { e.preventDefault(); ED.redo(); render(); return; }
    if (mod && key === 'c') { e.preventDefault(); ED.copy(false); return; }
    if (mod && key === 'x') { e.preventDefault(); ED.copy(true); return; }
    if (mod && key === 'v') { e.preventDefault(); ED.paste(); render(); return; }
    if (mod && key === 'd') { e.preventDefault(); ED.duplicate(); render(); return; }
    if (mod && key === 'a') { e.preventDefault(); ED.selectAll(); render(); return; }
    if (mod && key === 's') { e.preventDefault(); if (e.shiftKey) WL.templates.saveAs(); else WL.templates.save(); return; }
    if (mod && key === 'o') { e.preventDefault(); WL.templates.openDialog(); return; }
    if (mod && key === 'p') { e.preventDefault(); WL.print.open(); return; }
    if (mod && key === 'n') { e.preventDefault(); WL.templates.newDialog(); return; }
    if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); ED.setZoom(ED.zoom * 1.15); render(); return; }
    if (mod && e.key === '-') { e.preventDefault(); ED.setZoom(ED.zoom / 1.15); render(); return; }
    if (mod && e.key === '0') { e.preventDefault(); CV.fit(); return; }
    if (mod && e.key === '1') { e.preventDefault(); ED.setZoom(1); render(); CV.centerView(); return; }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (ED.selection.length) { e.preventDefault(); ED.removeElements(); render(); }
      return;
    }
    if (e.key === 'Escape') {
      if (inlineEditor) { cancelInline(); return; }
      if (WL.ui.closeTop && document.querySelector('.modal-mask')) return;
      ED.clearSelection(); render(); return;
    }
    if (e.key === 'Tab') { e.preventDefault(); cycleSelection(e.shiftKey ? -1 : 1); return; }

    if (e.key.indexOf('Arrow') === 0 && ED.selection.length) {
      e.preventDefault();
      var step = e.shiftKey ? 5 : ((ED.doc.grid && ED.doc.grid.snap) ? (ED.doc.grid.step || 0.5) : 0.1);
      var dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      var dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      ED.mutateLive(function () {
        ED.selectedEls().forEach(function (el2) {
          if (el2.locked) return;
          el2.x = U.round(el2.x + dx, 2);
          el2.y = U.round(el2.y + dy, 2);
        });
      });
      if (!ED._arrowTimer) {
        ED._arrowTimer = U.debounce(function () {
          ED.commit('移动元素');
          ED._arrowTimer = null;
        }, 500);
      }
      ED._arrowTimer();
      updateSelection();
      updateStatusText();
      return;
    }
  }

  function cycleSelection(dir) {
    if (!ED.doc) return;
    var list = ED.doc.elements.filter(function (e) { return e.visible !== false; });
    if (!list.length) return;
    var cur = ED.selection.length ? list.findIndex(function (e) { return e.id === ED.selection[0]; }) : -1;
    var next = (cur + dir + list.length) % list.length;
    ED.select([list[next].id]);
    render();
  }

  /* ---------------- 工具 / 视图 ---------------- */
  function setTool(name) {
    CV.tool = name;
    var t1 = U.$('#tool-select'), t2 = U.$('#tool-text');
    if (t1) t1.classList.toggle('active', name === 'select');
    if (t2) t2.classList.toggle('active', name === 'text');
    if (els.paper) els.paper.classList.toggle('mode-text', name === 'text');
  }
  CV.setTool = setTool;

  CV.autoFit = true;
  CV.fit = function () {
    var doc = ED.doc;
    if (!doc) return;
    var l = WL.doc.sheetLayout(doc);
    var availW = els.stage.clientWidth - 110;
    var availH = els.stage.clientHeight - 132;
    var z = Math.min(availW / (l.pageW * U.MM_PX), availH / (l.pageH * U.MM_PX));
    ED.setZoom(Math.max(0.12, Math.min(z, 6)), true);
    render();
    CV.centerView();
  };

  /**
   * 按内容实际范围（含超出画布的元素）撑开滚动区域，
   * 这样把元素拖到画布外也能滚过去看/拖回来。
   */
  CV.expandStageForOverflow = function () {
    if (!ED.doc || !els.stageInner) return;
    var scale = CV.scale || 3.78;
    var maxLeft = 0, maxTop = 0, maxRight = 0, maxBottom = 0;
    (ED.doc.elements || []).forEach(function (el) {
      if (el.visible === false) return;
      maxLeft = Math.max(maxLeft, -el.x);
      maxTop = Math.max(maxTop, -el.y);
      maxRight = Math.max(maxRight, el.x + el.w - ED.doc.label.width);
      maxBottom = Math.max(maxBottom, el.y + el.h - ED.doc.label.height);
    });
    var pad = 48;
    var pl = 64 + Math.max(0, maxLeft) * scale + pad;
    var pt = 56 + Math.max(0, maxTop) * scale + pad;
    var pr = 64 + Math.max(0, maxRight) * scale + pad;
    var pb = 96 + Math.max(0, maxBottom) * scale + pad;
    // 只在真正变化时才写样式：频繁改 padding 会触发布局抖动，
    // 还会让浏览器丢掉双击判定（dblclick 就永远不触发）。
    if (els.stage.__padL !== pl) { els.stage.style.paddingLeft = pl + 'px'; els.stage.__padL = pl; }
    if (els.stage.__padT !== pt) { els.stage.style.paddingTop = pt + 'px'; els.stage.__padT = pt; }
    if (els.stage.__padR !== pr) { els.stage.style.paddingRight = pr + 'px'; els.stage.__padR = pr; }
    if (els.stage.__padB !== pb) { els.stage.style.paddingBottom = pb + 'px'; els.stage.__padB = pb; }
  };

  CV.centerView = function () {
    requestAnimationFrame(function () {
      var stage = els.stage, inner = els.stageInner;
      if (!inner) return;
      stage.scrollLeft = Math.max(0, (inner.offsetWidth - stage.clientWidth) / 2 + 55);
      stage.scrollTop = Math.max(0, (inner.offsetHeight - stage.clientHeight) / 2 + 40);
    });
  };

  CV.refresh = render;
  CV.showContextMenu = showContextMenu;
})(window.WL = window.WL || {});
