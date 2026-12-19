/* ==========================================================================
   WebLabel · 左栏：图层列表
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var ED = WL.editor;
  var LP = WL.leftPanel = {};

  var TYPE_ICON = {
    text: '<svg viewBox="0 0 24 24"><path d="M5 6V4h14v2M12 4v16M9 20h6"/></svg>',
    'barcode-text': '<svg viewBox="0 0 24 24"><path d="M6 5h5a4 4 0 0 1 0 7H6zM6 12h6a4 4 0 0 1 0 7H6z"/></svg>',
    barcode: '<svg viewBox="0 0 24 24"><path d="M4 5v14M7 5v14M10 5v9M13 5v14M16 5v9M19 5v14"/></svg>',
    qr: '<svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2v2h-2zM18 14h2v6h-6v-2"/></svg>',
    rect: '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="2"/></svg>',
    ellipse: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
    line: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/></svg>',
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M21 16l-5-5-8 8"/></svg>',
    table: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/></svg>'
  };

  var TYPE_NAME = {
    text: '文字', 'barcode-text': '文字', barcode: '条形码', qr: '二维码',
    rect: '矩形', ellipse: '椭圆', line: '直线', image: '图片', table: '表格'
  };

  LP.init = function () {
    ED.on('selection', render);
    ED.on('change', function (e) {
      if (e && e.reason === 'selection') return;
      schedule();
    });
    ED.on('doc', render);
    render();
  };

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () {
      pending = false;
      render();
    });
  }

  LP.refresh = render;

  function displayName(el) {
    if (el.name) return el.name;
    if (el.type === 'text' || el.type === 'barcode-text') {
      var t = (el.text || '').replace(/\{\{[^}]*\}\}/g, '…').replace(/\n/g, ' ');
      return t.length > 18 ? t.slice(0, 18) + '…' : (t || '空文字');
    }
    if (el.type === 'qr' || el.type === 'barcode') {
      var v = (el.text || '');
      return TYPE_NAME[el.type] + (v ? ' · ' + (v.length > 12 ? v.slice(0, 12) + '…' : v) : '');
    }
    return TYPE_NAME[el.type] || '元素';
  }

  function render() {
    var listEl = U.$('#layer-list');
    var emptyEl = U.$('#layer-empty');
    if (!listEl || !ED.doc) return;
    var els = ED.doc.elements || [];
    listEl.innerHTML = '';
    if (emptyEl) emptyEl.hidden = els.length > 0;

    for (var i = els.length - 1; i >= 0; i--) {
      (function (el) {
        var item = mk('div', {
          class: 'layer-item' +
            (ED.isSelected(el.id) ? ' active' : '') +
            (el.visible === false ? ' hidden' : ''),
          data: { id: el.id }
        }, [
          mk('span', {
            class: 'lk', title: el.locked ? '已锁定' : '未锁定',
            html: '<svg class="i sm" viewBox="0 0 24 24">' + (el.locked
              ? '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'
              : '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>') + '</svg>',
            on: {
              click: function (e) {
                e.stopPropagation();
                ED.mutate(function () { el.locked = !el.locked; }, el.locked ? '解锁' : '锁定');
              }
            }
          }),
          mk('span', { class: 'thumb', html: TYPE_ICON[el.type] || TYPE_ICON.rect }),
          mk('span', { class: 'nm', text: displayName(el), title: displayName(el) }),
          mk('span', {
            class: 'lk', title: el.visible === false ? '显示' : '隐藏',
            html: '<svg class="i sm" viewBox="0 0 24 24">' + (el.visible === false
              ? '<path d="M3 3l18 18"/><path d="M10.6 5.1A9 9 0 0 1 21 12a9 9 0 0 1-2.2 3.2M6 6.7A9 9 0 0 0 3 12a9 9 0 0 0 12.5 8.3"/>'
              : '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>') + '</svg>',
            on: {
              click: function (e) {
                e.stopPropagation();
                ED.mutate(function () { el.visible = el.visible === false; }, '显示/隐藏');
              }
            }
          })
        ]);
        item.addEventListener('click', function (e) {
          ED.select([el.id], e.shiftKey || e.metaKey || e.ctrlKey);
          if (WL.canvas) WL.canvas.renderNow();
        });
        item.addEventListener('dblclick', function () {
          if (WL.canvas && WL.canvas.startInlineById) WL.canvas.startInlineById(el.id);
          else if (WL.panels) WL.panels.focusProps(el.type + '-content');
        });
        item.addEventListener('contextmenu', function (e) {
          e.preventDefault();
          ED.select([el.id]);
          WL.ui.menu([
            { label: '置于顶层', onClick: function () { ED.toFront(); } },
            { label: '上移一层', onClick: function () { ED.raise(); } },
            { label: '下移一层', onClick: function () { ED.lower(); } },
            { label: '置于底层', onClick: function () { ED.toBack(); } },
            { type: 'sep' },
            {
              label: el.locked ? '解锁' : '锁定', onClick: function () {
                ED.mutate(function () { el.locked = !el.locked; }, '锁定');
              }
            },
            {
              label: el.visible === false ? '显示' : '隐藏', onClick: function () {
                ED.mutate(function () { el.visible = el.visible === false; }, '显示/隐藏');
              }
            },
            { type: 'sep' },
            { label: '删除', onClick: function () { ED.removeElements([el.id]); } }
          ], { x: e.clientX, y: e.clientY });
        });
        listEl.appendChild(item);
      })(els[i]);
    }
  }
})(window.WL = window.WL || {});
