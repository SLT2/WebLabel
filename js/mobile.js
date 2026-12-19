/* ==========================================================================
   WebLabel · 移动端适配
   ==========================================================================
   宽度 ≤ 900px 时：
     · 左右侧栏变成抽屉（底部抽屉 / 侧滑），画布占满
     · 顶栏精简，只留关键按钮，其余收进「更多」
     · 触摸设备：支持单指拖拽、双指缩放、长按菜单
     · 双击文字编辑改为「点两下」，属性面板全屏展示
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var MOB = WL.mobile = {};

  var isTouch = ('ontouchstart' in window) ||
    (navigator.maxTouchPoints && navigator.maxTouchPoints > 0);
  var mq = window.matchMedia('(max-width: 900px)');

  MOB.isTouch = isTouch;
  MOB.isMobile = function () { return mq.matches; };

  var els = {};

  /* ---------------- 初始化 ---------------- */
  MOB.init = function () {
    document.body.classList.toggle('is-touch', isTouch);
    document.body.classList.toggle('is-mobile', mq.matches);

    els.left = U.$('.panel.left');
    els.right = U.$('.panel.right');
    els.app = U.$('#app');
    els.stage = U.$('#stage');

    buildDrawerScrim();
    buildMobileBar();
    bindDrawerTabs();

    if (mq.addEventListener) mq.addEventListener('change', onViewportChange);
    else if (mq.addListener) mq.addListener(onViewportChange);

    onViewportChange(mq);
    MOB.closedDrawers();
  };

  function onViewportChange(e) {
    var mobile = e.matches;
    document.body.classList.toggle('is-mobile', mobile);
    if (mobile) {
      MOB.closedDrawers();
      // 移动端默认隐藏状态栏里过长的文字
      setTimeout(function () {
        if (WL.canvas) WL.canvas.fit();
      }, 200);
    } else {
      MOB.closedDrawers();
      if (els.left) els.left.classList.remove('drawer-open');
      if (els.right) els.right.classList.remove('drawer-open');
      hideScrim();
      // 回到桌面端：恢复保存的侧栏宽度（移动端期间可能被临时压缩）
      if (WL.splitter && WL.splitter.restore) {
        WL.splitter.restore();
      }
      setTimeout(function () { if (WL.canvas) WL.canvas.fit(); }, 220);
    }
  }

  /* ---------------- 遮罩 ---------------- */
  function buildDrawerScrim() {
    if (U.$('#drawer-scrim')) return;
    var scrim = mk('div', {
      id: 'drawer-scrim',
      class: 'drawer-scrim',
      on: { click: function () { MOB.closedDrawers(); } }
    });
    document.body.appendChild(scrim);
    els.scrim = scrim;
  }
  function showScrim() { if (els.scrim) els.scrim.classList.add('on'); }
  function hideScrim() { if (els.scrim) els.scrim.classList.remove('on'); }

  /* ---------------- 抽屉 ---------------- */
  MOB.openLeft = function () {
    if (!mq.matches) return;
    els.right && els.right.classList.remove('drawer-open');
    els.left && els.left.classList.add('drawer-open');
    showScrim();
    MOB.currentDrawer = 'left';
  };

  MOB.openRight = function (tab) {
    if (!mq.matches) return;
    els.left && els.left.classList.remove('drawer-open');
    els.right && els.right.classList.add('drawer-open');
    showScrim();
    MOB.currentDrawer = 'right';
    if (tab && WL.panels) WL.panels.switchTab(tab);
  };

  MOB.closedDrawers = function () {
    els.left && els.left.classList.remove('drawer-open');
    els.right && els.right.classList.remove('drawer-open');
    hideScrim();
    MOB.currentDrawer = null;
  };

  MOB.toggleLeft = function () {
    if (els.left && els.left.classList.contains('drawer-open')) MOB.closedDrawers();
    else MOB.openLeft();
  };

  MOB.onPanelTab = function () {
    // 只有用户【主动点击】右栏标签时才自动展开抽屉。
    // 初始化时程序内部调用 switchTab 不应该弹抽屉，否则一打开页面就遮住画布。
    if (!mq.matches || !els.right) return;
    if (!MOB.userOpenedTab) return;
    if (!els.right.classList.contains('drawer-open')) {
      MOB.openRight();
    }
  };

  /* ---------------- 移动端浮动工具条 ---------------- */
  function buildMobileBar() {
    if (U.$('#mbar')) return;
    var bar = mk('div', { class: 'mbar', id: 'mbar' }, [
      mk('button', {
        class: 'mbar-btn', title: '模板 / 元素 / 图层',
        html: '<svg class="i" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>' +
          '<span>面板</span>',
        on: { click: function () { MOB.toggleLeft(); } }
      }),
      mk('button', {
        class: 'mbar-btn', title: '属性',
        html: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/>' +
          '<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>' +
          '<span>属性</span>',
        on: { click: function () { MOB.openRight('props'); } }
      }),
      mk('button', {
        class: 'mbar-btn', title: '数据',
        html: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/>' +
          '<path d="M3 10h18M9 4v16"/></svg><span>数据</span>',
        on: { click: function () { MOB.openRight('data'); } }
      }),
      mk('button', {
        class: 'mbar-btn mbar-print', title: '打印',
        html: '<svg class="i" viewBox="0 0 24 24"><path d="M6 9V2h12v7"/>' +
          '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>' +
          '<rect x="6" y="14" width="12" height="8" rx="1"/></svg><span>打印</span>',
        on: { click: function () { WL.print.open(); } }
      })
    ]);
    els.app.appendChild(bar);
    els.mbar = bar;
  }

  /* ---------------- 移动端：右栏标签改成抽屉内的分段 ---------------- */
  function bindDrawerTabs() {
    // 抽屉打开后，点标签名区域可关闭
    [els.left, els.right].forEach(function (panel) {
      if (!panel) return;
      var handle = mk('div', {
        class: 'drawer-grab',
        html: '<span></span>',
        on: {
          click: function () {
            if (mq.matches) MOB.closedDrawers();
          }
        }
      });
      panel.insertBefore(handle, panel.firstChild);
    });
  }

  /* ---------------- 触摸手势：双指缩放画布 ---------------- */
  MOB.initGestures = function () {
    var stage = els.stage;
    if (!stage) return;

    var startDist = 0, startZoom = 1, pinchActive = false;

    stage.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        pinchActive = true;
        startDist = touchDist(e.touches);
        startZoom = WL.editor.zoom;
      }
    }, { passive: true });

    stage.addEventListener('touchmove', function (e) {
      if (!pinchActive || e.touches.length !== 2) return;
      var d = touchDist(e.touches);
      if (startDist <= 0) return;
      var z = startZoom * (d / startDist);
      WL.editor.setZoom(z, true);
      WL.canvas.renderNow();
      e.preventDefault();
    }, { passive: false });

    stage.addEventListener('touchend', function (e) {
      if (e.touches.length < 2) pinchActive = false;
    }, { passive: true });

    function touchDist(t) {
      var dx = t[0].clientX - t[1].clientX;
      var dy = t[0].clientY - t[1].clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }
  };

  /* ---------------- 长按菜单（替代右键） ---------------- */
  MOB.initLongPress = function () {
    var paper = U.$('#paper');
    if (!paper) return;
    var timer = null, startPos = null, longPressed = false;

    paper.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      longPressed = false;
      startPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      var target = e.target;
      timer = setTimeout(function () {
        longPressed = true;
        var elId = hitEl(target);
        if (elId) WL.editor.select([elId]);
        var t = e.touches[0] || startPos;
        WL.canvas.showContextMenu(t.clientX || startPos.x, t.clientY || startPos.y, !!elId);
      }, 520);
    }, { passive: true });

    paper.addEventListener('touchmove', function (e) {
      if (!startPos || !e.touches.length) return;
      var dx = e.touches[0].clientX - startPos.x;
      var dy = e.touches[0].clientY - startPos.y;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
        clearTimeout(timer);
        timer = null;
      }
    }, { passive: true });

    paper.addEventListener('touchend', function () {
      clearTimeout(timer);
      timer = null;
    }, { passive: true });

    function hitEl(node) {
      while (node && node !== paper) {
        if (node.dataset && node.dataset.id) return node.dataset.id;
        node = node.parentNode;
      }
      return null;
    }
  };

  /* ---------------- 双击：触摸端用「点两下」 ---------------- */
  MOB.initDoubleTap = function () {
    // 画布已有自研双击识别（420ms 内同位置两次），触摸设备同样适用，
    // 这里只负责把「双击文字」的提示改成触屏说法
    if (!isTouch) return;
    var tip = U.$('.hint-tip');
    if (tip) tip.textContent = '连点两下文字可直接编辑';
  };

  /* ---------------- 移动端底部安全区处理 ---------------- */
  MOB.applySafeArea = function () {
    var probe = mk('div', {
      style: 'position:fixed;left:0;bottom:0;height:env(safe-area-inset-bottom,0px);width:1px;pointer-events:none'
    });
    document.body.appendChild(probe);
    var h = probe.getBoundingClientRect().height;
    document.documentElement.style.setProperty('--safe-bottom', h + 'px');
    probe.remove();
  };

  /* ---------------- 启动 ---------------- */
  document.addEventListener('DOMContentLoaded', function () {
    MOB.init();
    MOB.initGestures();
    MOB.initLongPress();
    MOB.initDoubleTap();
    try { MOB.applySafeArea(); } catch (e) { }
  });
})(window.WL = window.WL || {});
