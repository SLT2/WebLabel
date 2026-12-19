/* ==========================================================================
   WebLabel · 打印记录
   --------------------------------------------------------------------------
   每次打印 / 导出都会留下一条快照记录（文档 + 数据表 + 缩略图）。
   记录保存在 IndexedDB 的 printlog 表里，纯 file:// 也能用。
   点一条记录即可把当时的内容原样载回编辑器继续修改，或直接重新打印。
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var ED = WL.editor;
  var PH = WL.printhistory = {};

  var listeners = [];
  var cache = null;

  /* ---------------- 事件 ---------------- */
  PH.on = function (fn) { if (typeof fn === 'function') listeners.push(fn); };
  PH.off = function (fn) {
    var i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
  function emit() {
    listeners.slice().forEach(function (fn) {
      try { fn(); } catch (e) { console.warn(e); }
    });
  }
  /** 供 print.js 在写入新记录后调用 */
  PH.notifyChanged = function () {
    cache = null;
    emit();
  };

  /* ---------------- 时间格式化 ---------------- */
  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    var now = new Date();
    var sameDay = d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    var hm = p(d.getHours()) + ':' + p(d.getMinutes());
    if (sameDay) return '今天 ' + hm;
    var yest = new Date(now.getTime() - 86400000);
    if (d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() &&
      d.getDate() === yest.getDate()) return '昨天 ' + hm;
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + hm;
  }
  PH.fmtTime = fmtTime;

  var MODE_NAME = { browser: '浏览器打印', pdf: '导出 PDF', png: '导出 PNG' };

  /* ---------------- 列表读取 ---------------- */
  PH.load = function (force) {
    if (cache && !force) return Promise.resolve(cache);
    return WL.store.listPrintLog().then(function (rows) {
      cache = rows || [];
      return cache;
    }).catch(function () { return []; });
  };

  PH.count = function () { return cache ? cache.length : 0; };

  /* ---------------- 载回编辑器 ---------------- */
  /**
   * 把某条记录还原：文档 + 数据表一起恢复
   * @param {object} rec
   * @param {boolean} force 跳过未保存提醒
   */
  PH.applyRecord = function (rec, force) {
    if (!rec || !rec.docSnapshot) return Promise.resolve(false);
    var doIt = function () {
      var doc = WL.doc.migrate(U.clone(rec.docSnapshot));
      ED.load(doc, { historyLabel: '载入打印记录' });
      if (rec.dataSnapshot) {
        try {
          WL.data.setTable({
            headers: rec.dataSnapshot.headers || [],
            rows: rec.dataSnapshot.rows || []
          }, rec.dataSnapshot.name || '数据表');
          if (rec.dataSnapshot.selectedRows) {
            WL.data.state.selectedRows = rec.dataSnapshot.selectedRows.slice();
            WL.data.emit();
          }
        } catch (e) { console.warn('恢复数据表失败', e); }
      }
      if (WL.canvas) WL.canvas.renderNow();
      if (WL.panels) WL.panels.refreshAll();
      WL.toast('已载入打印记录：' + (rec.name || ''), 'ok');
      return true;
    };

    if (force || !ED.dirty) return Promise.resolve(doIt());
    return WL.ui.confirm({
      title: '载入打印记录',
      text: '当前模板有未保存的修改，载入后会覆盖掉。要继续吗？',
      okText: '载入',
      danger: true
    }).then(function (ok) { return ok ? doIt() : false; });
  };

  /** 直接重新打印这条记录 */
  PH.reprint = function (rec) {
    if (!rec) return;
    return PH.applyRecord(rec, false).then(function (ok) {
      if (ok && WL.print) setTimeout(function () { WL.print.open(); }, 260);
    });
  };

  /* ---------------- 单条操作 ---------------- */
  PH.detail = function (rec) {
    if (!rec) return;
    var body = mk('div', { class: 'ph-detail' });
    var thumbWrap = mk('div', { class: 'ph-detail-thumb' });
    if (rec.thumbnail) {
      thumbWrap.appendChild(mk('img', { src: rec.thumbnail, alt: rec.name || '' }));
    } else {
      thumbWrap.appendChild(mk('div', { class: 'ph-detail-empty', text: '无缩略图' }));
    }
    body.appendChild(thumbWrap);

    var rows = [
      ['模板名称', rec.name || '—'],
      ['打印时间', fmtTime(rec.at) + (rec.at ? '（' + String(rec.at).slice(0, 10) + '）' : '')],
      ['方式', MODE_NAME[rec.mode] || rec.mode || '—'],
      ['纸张', rec.paper || '—'],
      ['标签张数', (rec.labelCount || 0) + ' 张 / ' + (rec.pageCount || 1) + ' 页'],
      ['数据行数', rec.rowsUsed ? rec.rowsUsed + ' 行' : '未用数据表']
    ];
    var dl = mk('dl', { class: 'ph-detail-list' });
    rows.forEach(function (r) {
      dl.appendChild(mk('dt', { text: r[0] }));
      dl.appendChild(mk('dd', { text: r[1] }));
    });
    body.appendChild(dl);

    var api = WL.ui.dialog({
      title: '打印记录详情',
      body: body,
      width: 'narrow',
      buttons: [
        { text: '关闭' },
        {
          text: '重新打印',
          onClick: function () { api.close(); PH.reprint(rec); }
        },
        {
          text: '加载并编辑', class: 'primary',
          onClick: function () { api.close(); PH.applyRecord(rec, false); }
        }
      ]
    });
    return api;
  };

  PH.removeOne = function (rec) {
    if (!rec) return Promise.resolve(false);
    return WL.ui.confirm({
      title: '删除打印记录',
      text: '确定删除「' + (rec.name || '') + ' ' + fmtTime(rec.at) + '」这条记录吗？',
      okText: '删除',
      danger: true
    }).then(function (ok) {
      if (!ok) return false;
      return WL.store.removePrintLog(rec.id).then(function () {
        PH.notifyChanged();
        WL.toast('已删除该条记录', 'ok');
        return true;
      });
    });
  };

  PH.clearAll = function (rows) {
    var n = (rows || cache || []).length;
    if (!n) { WL.toast('还没有打印记录'); return Promise.resolve(false); }
    return WL.ui.confirm({
      title: '清空打印记录',
      text: '将删除全部 ' + n + ' 条打印记录，且无法恢复。确定继续吗？',
      okText: '全部清空',
      danger: true
    }).then(function (ok) {
      if (!ok) return false;
      return WL.store.clearPrintLog().then(function () {
        PH.notifyChanged();
        WL.toast('打印记录已清空', 'ok');
        return true;
      });
    });
  };

  /* ---------------- 列表对话框 ---------------- */
  PH.open = function () {
    var body = mk('div', { class: 'ph-panel' });
    var api = WL.ui.dialog({
      title: '打印记录',
      body: body,
      width: 'wide',
      className: 'ph-modal',
      buttons: [{ text: '关闭' }]
    });

    function render() {
      body.innerHTML = '';
      var head = mk('div', { class: 'ph-head' }, [
        mk('div', { class: 'ph-head-text', html:
          '每次打印或导出都会在这里留一份快照。<br />' +
          '点<b>加载并编辑</b>可以把当时的内容（含数据表）原样载回编辑器。' })
      ]);
      var tools = mk('div', { class: 'ph-tools' });
      var clearBtn = mk('button', {
        class: 'btn sm danger', text: '清空全部记录',
        on: {
          click: function () {
            PH.clearAll(current).then(function (ok) { if (ok) render(); });
          }
        }
      });
      tools.appendChild(clearBtn);
      head.appendChild(tools);
      body.appendChild(head);

      var list = mk('div', { class: 'ph-list' });
      body.appendChild(list);
      var loading = mk('div', { class: 'ph-empty', text: '正在读取…' });
      list.appendChild(loading);

      var current = [];
      PH.load(true).then(function (rows) {
        current = rows;
        list.innerHTML = '';
        clearBtn.disabled = !rows.length;
        if (!rows.length) {
          list.appendChild(mk('div', { class: 'ph-empty', html:
            '还没有打印记录。<br />打印或导出一次之后，这里就会出现可回读的记录。' }));
          return;
        }
        rows.forEach(function (rec) { list.appendChild(card(rec, render)); });
      });
    }

    render();
    return api;
  };

  function card(rec, refresh) {
    var node = mk('div', { class: 'ph-card' });

    var thumb = mk('div', { class: 'ph-thumb' });
    if (rec.thumbnail) thumb.appendChild(mk('img', { src: rec.thumbnail, alt: '' }));
    else thumb.appendChild(mk('div', { class: 'ph-thumb-empty', text: '无预览' }));
    node.appendChild(thumb);

    var main = mk('div', { class: 'ph-main' });
    main.appendChild(mk('div', { class: 'ph-name', text: rec.name || '未命名模板' }));
    var meta = [];
    meta.push(fmtTime(rec.at));
    meta.push(MODE_NAME[rec.mode] || rec.mode || '打印');
    meta.push((rec.labelCount || 0) + ' 张 / ' + (rec.pageCount || 1) + ' 页');
    if (rec.rowsUsed) meta.push('数据 ' + rec.rowsUsed + ' 行');
    main.appendChild(mk('div', { class: 'ph-meta', text: meta.join('　·　') }));
    if (rec.paper) main.appendChild(mk('div', { class: 'ph-sub', text: rec.paper }));
    node.appendChild(main);

    var ops = mk('div', { class: 'ph-ops' }, [
      mk('button', {
        class: 'btn sm primary', text: '加载并编辑',
        title: '把这条记录的内容载回编辑器',
        on: {
          click: function () {
            PH.applyRecord(rec, false).then(function (ok) { if (ok) closeTopModal(); });
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '重新打印',
        title: '载入内容并直接打开打印对话框',
        on: {
          click: function () {
            PH.reprint(rec).then(function () { closeTopModal(); });
          }
        }
      }),
      mk('button', {
        class: 'btn icon sm', title: '详情',
        html: '<svg class="i sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/></svg>',
        on: { click: function () { PH.detail(rec); } }
      }),
      mk('button', {
        class: 'btn icon sm danger', title: '删除这条记录',
        html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
        on: {
          click: function () {
            PH.removeOne(rec).then(function (ok) {
              if (ok) { node.remove(); if (refresh) refresh(); }
            });
          }
        }
      })
    ]);
    node.appendChild(ops);

    node.addEventListener('dblclick', function () {
      PH.applyRecord(rec, false).then(function (ok) { if (ok) closeTopModal(); });
    });
    return node;
  }

  /* 关闭最上层的打印记录对话框（加载成功后就地收起来） */
  function closeTopModal() {
    var masks = document.querySelectorAll('.modal-mask');
    var last = masks[masks.length - 1];
    if (!last) return;
    var btn = last.querySelector('.modal-head .icon-btn');
    if (btn) btn.click();
  }

  /* ---------------- 属性面板里的区块（内嵌列表） ---------------- */
  /**
   * 生成打印记录区块，供「打印」面板直接嵌进去
   * @param {function} onChange 记录变化后的回调（用于重新渲染面板）
   */
  PH.section = function (onChange) {
    var wrap = mk('div', { class: 'ph-inline' });
    var list = mk('div', { class: 'ph-inline-list' });
    list.appendChild(mk('div', { class: 'ph-empty', text: '正在读取…' }));
    wrap.appendChild(list);

    PH.load(true).then(function (rows) {
      list.innerHTML = '';
      if (!rows.length) {
        list.appendChild(mk('div', { class: 'ph-empty', html:
          '还没有打印记录。<br />打印或导出一次之后，这里就能一键回读。' }));
        return;
      }
      rows.slice(0, 5).forEach(function (rec) {
        var item = mk('div', { class: 'ph-item' });
        var thumb = mk('div', { class: 'ph-item-thumb' });
        if (rec.thumbnail) thumb.appendChild(mk('img', { src: rec.thumbnail, alt: '' }));
        item.appendChild(thumb);
        item.appendChild(mk('div', { class: 'ph-item-main' }, [
          mk('div', { class: 'ph-item-name', text: rec.name || '未命名模板' }),
          mk('div', { class: 'ph-item-meta', text: fmtTime(rec.at) + '　·　' +
            (rec.labelCount || 0) + ' 张 / ' + (rec.pageCount || 1) + ' 页' })
        ]));
        item.appendChild(mk('button', {
          class: 'btn sm', text: '载入',
          on: {
            click: function () {
              PH.applyRecord(rec, false).then(function (ok) { if (ok && onChange) onChange(); });
            }
          }
        }));
        item.title = '点击“载入”把这条记录的内容载回编辑器';
        list.appendChild(item);
      });
      if (rows.length > 5) {
        list.appendChild(mk('div', { class: 'hint', style: 'margin-top:6px', text:
          '还有 ' + (rows.length - 5) + ' 条更早的记录，点下面「查看全部」。' }));
      }
    });

    return wrap;
  };

  PH.init = function () {
    // 面板里内嵌显示，不需要额外初始化；保留接口方便以后扩展
  };
})(window.WL = window.WL || {});
