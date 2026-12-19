/* ==========================================================================
   WebLabel · 侧栏宽度调节（拖拽分隔条）
   ==========================================================================
   电脑端可拖动左右侧栏边缘改变宽度，双击分隔条复位。
   宽度保存在 localStorage，刷新后保留。
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util;

  var LIMITS = {
    left: { min: 200, max: 480, def: 268 },
    right: { min: 240, max: 620, def: 296 }
  };
  var STORAGE_KEY = 'weblabel.panelWidths';

  var SP = WL.splitter = {};

  function readSaved() {
    try {
      var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        left: clampWidth('left', s.left),
        right: clampWidth('right', s.right)
      };
    } catch (e) {
      return { left: LIMITS.left.def, right: LIMITS.right.def };
    }
  }

  function clampWidth(side, v) {
    var lim = LIMITS[side];
    var n = parseFloat(v);
    if (!isFinite(n)) n = lim.def;
    return Math.round(Math.max(lim.min, Math.min(lim.max, n)));
  }

  function applyWidths(w) {
    document.documentElement.style.setProperty('--left-w', w.left + 'px');
    document.documentElement.style.setProperty('--right-w', w.right + 'px');
    // 画布尺寸变了，重新适应
    if (WL.canvas && WL.canvas.autoFit) {
      clearTimeout(applyWidths._t);
      applyWidths._t = setTimeout(function () {
        if (WL.canvas) WL.canvas.fit();
      }, 220);
    }
  }

  function saveWidths(w) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(w)); } catch (e) { }
  }

  SP.init = function () {
    var widths = readSaved();
    applyWidths(widths);

    bind('left', U.$('#splitter-left'));
    bind('right', U.$('#splitter-right'));

    /* 窗口变小、又要显示侧栏时，按比例收紧，但绝不修改用户保存的宽度。
       这里只调整当前渲染，不写 localStorage —— 否则拉大窗口后宽度回不去了。 */
    window.addEventListener('resize', U.debounce(function () {
      if (WL.mobile && WL.mobile.isMobile()) { applyWidths(readSaved()); return; }
      var w = readSaved();
      if (window.innerWidth < 1100) {
        var total = w.left + w.right;
        var maxTotal = Math.floor(window.innerWidth * 0.42);
        if (total > maxTotal && maxTotal > 0) {
          var ratio = maxTotal / total;
          // 仅在当前渲染时收缩，不写入保存值
          document.documentElement.style.setProperty('--left-w',
            Math.max(160, Math.round(w.left * ratio)) + 'px');
          document.documentElement.style.setProperty('--right-w',
            Math.max(180, Math.round(w.right * ratio)) + 'px');
          if (WL.canvas && WL.canvas.autoFit) {
            clearTimeout(applyWidths._t);
            applyWidths._t = setTimeout(function () { WL.canvas.fit(); }, 220);
          }
        } else {
          applyWidths(w);
        }
      } else {
        applyWidths(w);
      }
    }, 300));
  };

  function bind(side, node) {
    if (!node) return;
    var widths = null;
    var startX = 0;
    var startW = 0;
    var dragging = false;

    node.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (WL.mobile && WL.mobile.isMobile()) return;   // 移动端不启用
      e.preventDefault();
      dragging = true;
      widths = readSaved();
      startX = e.clientX;
      startW = side === 'left' ? widths.left : widths.right;
      node.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    });

    document.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      var delta = e.clientX - startX;
      // 左栏在左边：向右拖变宽；右栏在右边：向左拖变宽
      var v = side === 'left' ? startW + delta : startW - delta;
      widths[side] = clampWidth(side, v);
      applyWidths(widths);
    });

    document.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      node.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (widths) saveWidths(widths);
    });

    // 双击复位
    node.addEventListener('dblclick', function () {
      var w = readSaved();
      w[side] = LIMITS[side].def;
      applyWidths(w);
      saveWidths(w);
      WL.toast(side === 'left' ? '左栏宽度已复位' : '右栏宽度已复位');
    });

    // 键盘调整（选中分隔条后按方向键，无障碍 / 精确微调）
    node.setAttribute('tabindex', '0');
    node.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var w = readSaved();
      var step = e.shiftKey ? 20 : 4;
      var d = e.key === 'ArrowRight' ? step : -step;
      w[side] = clampWidth(side, (side === 'left' ? w[side] + d : w[side] - d));
      applyWidths(w);
      saveWidths(w);
    });
  }

  /** 回到桌面端时把保存的宽度重新应用一遍 */
  SP.restore = function () {
    applyWidths(readSaved());
  };

  SP.reset = function () {
    var w = { left: LIMITS.left.def, right: LIMITS.right.def };
    applyWidths(w);
    saveWidths(w);
  };

  SP.getWidths = readSaved;

  document.addEventListener('DOMContentLoaded', function () { SP.init(); });
})(window.WL = window.WL || {});
