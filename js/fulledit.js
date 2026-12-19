/* ==========================================================================
   WebLabel · 全屏表格编辑器
   ==========================================================================
   侧栏里的表格空间太小，这里提供全屏编辑：
     · 大表格、多列并排、可滚动
     · 单元格选中区（像 Excel 一样拉框选择）
     · 支持从 Excel 直接粘贴，严格按 2×2 等原形状替换
     · 工具栏：增删行列、删除选中、清空、导出
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var DS = WL.data;
  var FE = WL.fulledit = {};

  var state = {
    sel: null,          // {r1,c1,r2,c2} 选区（含）
    anchor: null,       // 选区起点 {r,c}
    editing: false
  };

  var api = null;
  var els = {};

  /* ---------------- 打开 ---------------- */
  FE.open = function () {
    if (!DS.hasData()) {
      WL.toast('还没有数据，请先粘贴表格', 'err');
      return;
    }
    state.sel = null;
    state.anchor = null;

    var body = mk('div', { class: 'fulledit-body' });
    var modal;

    modal = WL.ui.dialog({
      title: '表格编辑',
      body: body,
      width: 'full',
      className: 'modal-full',
      buttons: [
        { text: '关闭' }
      ],
      onClose: function () {
        api = null;
        els = {};
        if (WL.canvas) WL.canvas.renderNow();
        if (WL.datapanel) WL.datapanel.render();
      }
    });
    api = modal;
    els.body = body;

    render();
  };

  /* ---------------- 渲染 ---------------- */
  function render() {
    if (!api) return;
    var st = DS.state;
    els.body.innerHTML = '';

    /* ---- 顶部信息条 ---- */
    els.body.appendChild(mk('div', { class: 'fe-topbar' }, [
      mk('div', { class: 'fe-title' }, [
        mk('strong', { text: st.name || '数据表' }),
        mk('span', { class: 'fe-count', text: st.rows.length + ' 行 × ' + st.headers.length + ' 列' })
      ]),
      mk('div', { class: 'fe-tools' }, [
        mk('button', {
          class: 'btn sm', text: '+ 行',
          on: { click: function () { addRow(); } }
        }),
        mk('button', {
          class: 'btn sm', text: '+ 列',
          on: { click: function () { addCol(); } }
        }),
        mk('button', {
          class: 'btn sm', text: '删除选中行',
          style: 'color:var(--danger)',
          on: { click: function () { deleteSelectedRows(); } }
        }),
        mk('button', {
          class: 'btn sm', text: '删除选中列',
          style: 'color:var(--danger)',
          on: { click: function () { deleteSelectedCols(); } }
        }),
        mk('span', { class: 'fe-sep' }),
        mk('button', {
          class: 'btn sm', text: '导出 CSV',
          on: { click: function () { WL.datapanel.exportCsv(); } }
        }),
        mk('button', {
          class: 'btn sm', text: '清空',
          style: 'color:var(--danger)',
          on: { click: function () { WL.datapanel.clearAll(); } }
        })
      ])
    ]));

    /* ---- 粘贴提示 ---- */
    var selInfo = '未选择';
    if (state.sel) {
      var s = state.sel;
      selInfo = '第 ' + (s.r1 + 1) + '–' + (s.r2 + 1) + ' 行，第 ' +
        (s.c1 + 1) + '–' + (s.c2 + 1) + ' 列（' +
        (s.r2 - s.r1 + 1) + ' × ' + (s.c2 - s.c1 + 1) + '）';
    }
    els.body.appendChild(mk('div', { class: 'fe-hint' }, [
      mk('span', { html: '<b>选中区域</b>：' + (state.sel ? selInfo : '—') }),
      mk('span', { class: 'fe-tip', html:
        '从 Excel 复制后在选中格按 <code>Ctrl+V</code>，会按<b>原形状</b>替换；' +
        '<code>Enter</code> 下移 · <code>Tab</code> 右移 · <code>Delete</code> 清空选中' })
    ]));

    /* ---- 表格 ---- */
    var wrap = mk('div', { class: 'fe-table-wrap' });
    var table = mk('table', { class: 'fe-table' });

    /* 列头 */
    var thead = mk('thead');
    var trh = mk('tr');
    trh.appendChild(mk('th', { class: 'fe-corner', text: '' }));
    st.headers.forEach(function (h, ci) {
      var inSel = isColSelected(ci);
      var th = mk('th', {
        class: 'fe-col-head' + (inSel ? ' selected' : ''),
        title: '双击重命名；点击选中整列'
      }, [
        mk('span', { text: h }),
        mk('button', {
          class: 'fe-col-del', title: '删除此列', text: '×',
          on: {
            click: function (e) { e.stopPropagation(); WL.datapanel.deleteColumn(ci); }
          }
        })
      ]);
      th.addEventListener('click', function (e) {
        e.preventDefault();
        state.sel = { r1: 0, c1: ci, r2: DS.state.rows.length - 1, c2: ci };
        state.anchor = { r: 0, c: ci };
        render();
      });
      th.addEventListener('dblclick', function (e) {
        e.stopPropagation();
        WL.datapanel.renameColumn(ci);
      });
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    table.appendChild(thead);

    /* 表体 */
    var tbody = mk('tbody');
    st.rows.forEach(function (row, ri) {
      var tr = mk('tr');
      // 行头
      var thRow = mk('th', {
        class: 'fe-row-head' + (isRowSelected(ri) ? ' selected' : ''),
        text: String(ri + 1),
        title: '点击选中整行'
      });
      thRow.addEventListener('click', function (e) {
        e.preventDefault();
        state.sel = { r1: ri, c1: 0, r2: ri, c2: DS.state.headers.length - 1 };
        state.anchor = { r: ri, c: 0 };
        render();
      });
      tr.appendChild(thRow);

      row.forEach(function (cell, ci) {
        var selected = isCellSelected(ri, ci);
        var td = mk('td', {
          class: 'fe-cell' + (selected ? ' selected' : '') +
            (st.selectedRows.indexOf(ri) >= 0 ? ' print-row' : ''),
          contenteditable: 'true',
          spellcheck: 'false',
          'data-r': ri,
          'data-c': ci,
          text: String(cell === undefined ? '' : cell)
        });

        td.addEventListener('mousedown', function (e) {
          if (e.button !== 0) return;
          if (e.clientX < td.getBoundingClientRect().left) return;
          // 开始框选
          state.anchor = { r: ri, c: ci };
          state.sel = { r1: ri, c1: ci, r2: ri, c2: ci };
          updateSelectionClasses();
        });
        td.addEventListener('mouseenter', function (e) {
          if (!state.anchor || e.buttons !== 1) return;
          state.sel = {
            r1: Math.min(state.anchor.r, ri), r2: Math.max(state.anchor.r, ri),
            c1: Math.min(state.anchor.c, ci), c2: Math.max(state.anchor.c, ci)
          };
          updateSelectionClasses();
        });
        td.addEventListener('mouseup', function () {
          if (state.sel) updateSelInfo();
        });

        td.addEventListener('focus', function () {
          td.dataset.old = td.textContent;
        });
        td.addEventListener('blur', function () {
          var v = td.textContent.replace(/\n/g, ' ');
          if (v !== td.dataset.old) {
            DS.state.rows[ri][ci] = v;
            td.dataset.old = v;
            DS.emit();
          }
        });
        td.addEventListener('keydown', function (e) {
          handleCellKey(e, td, ri, ci);
        });
        td.addEventListener('paste', function (e) {
          handlePaste(e, ri, ci);
        });

        tr.appendChild(td);
      });

      // 行尾操作
      tr.appendChild(mk('td', { class: 'fe-row-ops' }, [
        mk('button', {
          class: 'row-op', title: '上移', text: '↑',
          on: { click: function () { moveRow(ri, -1); } }
        }),
        mk('button', {
          class: 'row-op', title: '下移', text: '↓',
          on: { click: function () { moveRow(ri, 1); } }
        }),
        mk('button', {
          class: 'row-op row-op-del', title: '删除这一行', text: '×',
          on: { click: function () { WL.datapanel.deleteRow(ri, true); } }
        })
      ]));

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    wrap.appendChild(table);
    els.body.appendChild(wrap);

    /* ---- 底部：打印行选择 ---- */
    els.body.appendChild(mk('div', { class: 'fe-footer' }, [
      mk('span', { text: '打印行：' }),
      mk('span', {
        class: 'fe-count',
        text: (DS.state.selectedRows.length || DS.state.rows.length) + ' / ' + DS.state.rows.length + ' 行'
      }),
      mk('span', { class: 'fe-sep' }),
      mk('button', {
        class: 'btn sm', text: '全选行',
        title: '勾选所有行',
        on: {
          click: function () {
            DS.selectAllRows();
            render();
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '不选（=全部打印）',
        title: '取消勾选，恢复为打印全部行',
        on: {
          click: function () {
            DS.clearSelectedRows();
            render();
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '反选',
        title: '已勾选的和未勾选的对调',
        on: {
          click: function () {
            DS.invertSelection();
            render();
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '只打选区行',
        title: '把当前框选到的那几行设为打印行',
        on: {
          click: function () {
            var s = state.sel;
            if (!s) { WL.toast('请先在表格里框选几行', 'warn'); return; }
            var n = DS.selectRange(s.r1, s.r2);
            render();
            WL.toast('已选择 ' + n + ' 行', 'ok');
          }
        }
      })
    ]));

    // 恢复焦点
    setTimeout(function () { updateSelInfo(); }, 30);
  }

  /* ---------------- 选区辅助 ---------------- */
  function isCellSelected(r, c) {
    var s = state.sel;
    if (!s) return false;
    return r >= s.r1 && r <= s.r2 && c >= s.c1 && c <= s.c2;
  }
  function isRowSelected(r) {
    var s = state.sel;
    return s && s.c1 === 0 && s.c2 === DS.state.headers.length - 1 &&
      r >= s.r1 && r <= s.r2;
  }
  function isColSelected(c) {
    var s = state.sel;
    return s && s.r1 === 0 && s.r2 === DS.state.rows.length - 1 &&
      c >= s.c1 && c <= s.c2;
  }

  function updateSelectionClasses() {
    if (!els.body) return;                 // 对话框已关闭
    var wrap = els.body.querySelector('.fe-table-wrap');
    if (!wrap) return;
    wrap.querySelectorAll('.fe-cell').forEach(function (td) {
      var r = +td.dataset.r, c = +td.dataset.c;
      td.classList.toggle('selected', isCellSelected(r, c));
    });
  }

  function updateSelInfo() {
    if (!els.body) return;                 // 对话框已关闭
    var node = els.body.querySelector('.fe-hint b');
    if (!node) return;
    var s = state.sel;
    node.textContent = s
      ? ('第 ' + (s.r1 + 1) + '–' + (s.r2 + 1) + ' 行，第 ' + (s.c1 + 1) + '–' +
        (s.c2 + 1) + ' 列（' + (s.r2 - s.r1 + 1) + ' × ' + (s.c2 - s.c1 + 1) + '）')
      : '点击单元格或拖动框选';
  }

  /* ---------------- 键盘 ---------------- */
  function handleCellKey(e, td, ri, ci) {
    var st = DS.state;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.sel && !(e.target === td && td.textContent.trim())) {
        // 有选区时清空整个选区
        if (state.sel.r1 !== ri || state.sel.c1 !== ci ||
          state.sel.r2 !== ri || state.sel.c2 !== ci) {
          e.preventDefault();
          clearSelection();
          return;
        }
      }
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      td.blur();
      var nr = ri + 1;
      if (nr >= st.rows.length) {
        st.rows.push(st.headers.map(function () { return ''; }));
        DS.emit();
      }
      setTimeout(function () { focusCell(nr, ci); }, 80);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      td.blur();
      var nc = ci + (e.shiftKey ? -1 : 1), nrr = ri;
      if (nc >= st.headers.length) { nc = 0; nrr = ri + 1; }
      if (nc < 0) { nc = st.headers.length - 1; nrr = ri - 1; }
      if (nrr < 0) nrr = 0;
      if (nrr >= st.rows.length) {
        st.rows.push(st.headers.map(function () { return ''; }));
        DS.emit();
      }
      setTimeout(function () { focusCell(nrr, nc); }, 80);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      td.textContent = td.dataset.old || '';
      td.blur();
      return;
    }
    // 方向键：编辑中且光标在首/末位置时跳到相邻格
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      var sel = window.getSelection();
      if (sel && sel.rangeCount && td.textContent.length === 0) {
        e.preventDefault();
        var r2 = ri + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
        var c2 = ci + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
        r2 = Math.max(0, Math.min(st.rows.length - 1, r2));
        c2 = Math.max(0, Math.min(st.headers.length - 1, c2));
        td.blur();
        setTimeout(function () { focusCell(r2, c2); }, 50);
      }
    }
  }

  function focusCell(r, c) {
    if (!els.body) return;                 // 对话框已关闭
    var td = els.body.querySelector('td[data-r="' + r + '"][data-c="' + c + '"]');
    if (!td) return;
    td.focus();
    try {
      var range = document.createRange();
      range.selectNodeContents(td);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { }
    state.sel = { r1: r, c1: c, r2: r, c2: c };
    state.anchor = { r: r, c: c };
    updateSelectionClasses();
    updateSelInfo();
  }

  /* ---------------- 粘贴 ---------------- */
  function handlePaste(e, ri, ci) {
    var text = (e.clipboardData || window.clipboardData).getData('text');
    if (!text) return;
    // 单格纯文本交给浏览器
    if (text.indexOf('\t') < 0 && text.indexOf('\n') < 0 && text.indexOf('\r') < 0) {
      return;
    }
    e.preventDefault();

    /* 关键：raw 模式 —— 不把首行当表头，
       2×2 的数据就原样占 2 行 2 列 */
    var parsed = DS.parse(text, { raw: true });
    if (!parsed.rows.length) return;

    var st = DS.state;

    // 如果用户选了区域，从选区左上角开始；否则从当前格
    var startR = state.sel ? state.sel.r1 : ri;
    var startC = state.sel ? state.sel.c1 : ci;

    var addRows = 0, addCols = 0;
    while (st.rows.length < startR + parsed.rows.length) {
      st.rows.push(st.headers.map(function () { return ''; }));
      addRows++;
    }
    while (st.headers.length < startC + parsed.headers.length) {
      var nm = '列' + (st.headers.length + 1);
      while (st.headers.indexOf(nm) >= 0) nm = nm + '_';
      st.headers.push(nm);
      st.rows.forEach(function (x) { x.push(''); });
      addCols++;
    }

    parsed.rows.forEach(function (r2, i) {
      r2.forEach(function (v, j) {
        st.rows[startR + i][startC + j] = String(v === undefined ? '' : v);
      });
    });

    // 把粘贴区域设为新的选区
    state.sel = {
      r1: startR, c1: startC,
      r2: startR + parsed.rows.length - 1,
      c2: startC + parsed.headers.length - 1
    };
    state.anchor = { r: startR, c: startC };

    DS.emit();
    render();
    WL.toast('已粘贴 ' + parsed.rows.length + ' 行 × ' + parsed.headers.length +
      ' 列（从第 ' + (startR + 1) + ' 行、第 ' + (startC + 1) + ' 列开始）' +
      (addRows ? '，自动补 ' + addRows + ' 行' : '') +
      (addCols ? '，自动补 ' + addCols + ' 列' : ''), 'ok');
  }

  /* ---------------- 选区操作 ---------------- */
  function clearSelection() {
    var st = DS.state, s = state.sel;
    if (!s) return;
    for (var r = s.r1; r <= s.r2; r++) {
      for (var c = s.c1; c <= s.c2; c++) {
        if (st.rows[r]) st.rows[r][c] = '';
      }
    }
    DS.emit();
    render();
    WL.toast('已清空选中区域');
  }

  function deleteSelectedRows() {
    var s = state.sel;
    if (!s) { WL.toast('请先选中要删的行', 'err'); return; }
    var n = s.r2 - s.r1 + 1;
    WL.ui.confirm({
      title: '删除行',
      text: '确定删除第 ' + (s.r1 + 1) + '–' + (s.r2 + 1) + ' 行（共 ' + n + ' 行）？',
      okText: '删除', danger: true
    }).then(function (ok) {
      if (!ok) return;
      DS.state.rows.splice(s.r1, n);
      DS.state.selectedRows = [];
      state.sel = null;
      DS.emit();
      render();
      WL.toast('已删除 ' + n + ' 行');
    });
  }

  function deleteSelectedCols() {
    var s = state.sel;
    if (!s) { WL.toast('请先选中要删的列', 'err'); return; }
    if (DS.state.headers.length - (s.c2 - s.c1 + 1) <= 0) {
      WL.toast('不能删除全部列', 'err');
      return;
    }
    var n = s.c2 - s.c1 + 1;
    WL.ui.confirm({
      title: '删除列',
      text: '确定删除第 ' + (s.c1 + 1) + '–' + (s.c2 + 1) + ' 列（共 ' + n + ' 列）？',
      okText: '删除', danger: true
    }).then(function (ok) {
      if (!ok) return;
      DS.state.headers.splice(s.c1, n);
      DS.state.rows.forEach(function (r) { r.splice(s.c1, n); });
      state.sel = null;
      DS.emit();
      render();
      WL.toast('已删除 ' + n + ' 列');
    });
  }

  function addRow() {
    var st = DS.state;
    var at = state.sel ? state.sel.r2 + 1 : st.rows.length;
    st.rows.splice(at, 0, st.headers.map(function () { return ''; }));
    DS.emit();
    state.sel = { r1: at, c1: 0, r2: at, c2: st.headers.length - 1 };
    render();
    setTimeout(function () { focusCell(at, 0); }, 60);
  }

  function addCol() {
    var st = DS.state;
    var at = state.sel ? state.sel.c2 + 1 : st.headers.length;
    var nm = '列' + (st.headers.length + 1);
    while (st.headers.indexOf(nm) >= 0) nm = nm + '_';
    st.headers.splice(at, 0, nm);
    st.rows.forEach(function (r) { r.splice(at, 0, ''); });
    DS.emit();
    state.sel = { r1: 0, c1: at, r2: st.rows.length - 1, c2: at };
    render();
  }

  function moveRow(ri, dir) {
    var st = DS.state;
    var target = ri + dir;
    if (target < 0 || target >= st.rows.length) { WL.toast('已到边界'); return; }
    var tmp = st.rows[target];
    st.rows[target] = st.rows[ri];
    st.rows[ri] = tmp;
    DS.emit();
    render();
  }

  /* ---------------- 快捷键：Ctrl+A 全选、Ctrl+C 复制选区 ---------------- */
  FE.initShortcuts = function () {
    document.addEventListener('keydown', function (e) {
      if (!api) return;
      var modal = api.el;
      if (!modal.contains(document.activeElement) && !modal.matches(':hover')) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        var st = DS.state;
        state.sel = { r1: 0, c1: 0, r2: st.rows.length - 1, c2: st.headers.length - 1 };
        state.anchor = { r: 0, c: 0 };
        updateSelectionClasses();
        updateSelInfo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (!state.sel) return;
        // 有选区时复制选区为 TSV（可粘回 Excel）
        if (document.activeElement && document.activeElement.isContentEditable) return;
        e.preventDefault();
        var s = state.sel, lines = [];
        for (var r = s.r1; r <= s.r2; r++) {
          var cols = [];
          for (var c = s.c1; c <= s.c2; c++) {
            cols.push((DS.state.rows[r] && DS.state.rows[r][c]) || '');
          }
          lines.push(cols.join('\t'));
        }
        var tsv = lines.join('\n');
        U.copyToClipboard(tsv).then(function () {
          WL.toast('已复制 ' + (s.r2 - s.r1 + 1) + ' 行 × ' + (s.c2 - s.c1 + 1) + ' 列', 'ok');
        });
      }
    });
  };

  FE.initShortcuts();
})(window.WL = window.WL || {});
