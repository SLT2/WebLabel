/* ==========================================================================
   WebLabel · 数据面板（粘贴 Excel / 编辑表格 / 选行打印）
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var DS = WL.data;
  var DP = WL.datapanel = {};

  var els = {};
  var editingCell = null;
  var lastRowClick = null;   /* 上一次点选的行，用于 Shift 连选 */

  DP.init = function () {
    els.pane = U.$('#data-pane');
    if (!els.pane) return;
    DS.on(function () { if (els.pane && !els.pane.hidden) DP.render(); });
    DP.render();
  };

  DP.render = function () {
    if (!els.pane) return;
    var scrollTop = els.pane.scrollTop;
    els.pane.innerHTML = '';
    var st = DS.state;
    var has = DS.hasData();

    /* ---------- 顶部操作区 ---------- */
    var head = mk('div', { class: 'prop-section' }, [
      mk('div', { class: 'prop-head' }, [
        mk('span', { text: '表格数据' }),
        mk('span', { class: 'actions' }, [
          has ? mk('button', {
            class: 'btn sm danger', text: '清空',
            on: { click: function () { DS.clear(); } }
          }) : null
        ])
      ]),
      mk('div', { class: 'input-group', style: 'margin-bottom:8px' }, [
        mk('button', {
          class: 'btn primary sm', style: 'flex:1',
          html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M9 14h6M9 18h6M9 10h2"/><rect x="4" y="3" width="16" height="18" rx="2"/></svg> 粘贴表格',
          on: { click: function () { DP.pasteDialog(); } }
        }),
        mk('button', {
          class: 'btn sm', title: '导入 CSV / TSV 文件',
          html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M12 3v12"/><path d="M8 11l4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
          on: { click: function () { DP.importFile(); } }
        })
      ]),
      /* 已有数据时：提供直接追加 / 贴进当前表 */
      has ? mk('div', { class: 'input-group', style: 'margin-bottom:8px;flex-wrap:wrap' }, [
        mk('button', {
          class: 'btn sm', text: '+ 追加粘贴',
          title: '把 Excel 里复制的内容追加到当前表格末尾',
          on: { click: function () { DP.appendPaste(); } }
        }),
        mk('button', {
          class: 'btn sm', text: '替换为粘贴内容',
          title: '用新的粘贴内容替换整个表',
          on: { click: function () { DP.pasteDialog(); } }
        })
      ]) : null,
      has ? mk('div', { class: 'hint', html:
        '从 <b>Excel / WPS</b> 选中区域复制后，可直接在表格里 <code>Ctrl+V</code>，' +
        '内容会从当前单元格开始填入。' }) : mk('div', { class: 'hint', html:
        '从 <b>Excel / WPS</b> 里选中区域 <code>Ctrl+C</code>，点上面「粘贴表格」再 <code>Ctrl+V</code>。<br />' +
        '粘贴后，在元素内容里写 <code>{{data.列名}}</code> 就能取到对应行的值。' })
    ]);
    els.pane.appendChild(head);

    if (!has) {
      els.pane.appendChild(mk('div', { class: 'prop-section' }, [
        mk('div', { class: 'prop-head' }, [mk('span', { text: '试试示例' })]),
        mk('button', {
          class: 'btn sm', style: 'width:100%',
          text: '载入示例数据（5 行商品）',
          on: {
            click: function () {
              try {
                DS.pasteText(DS.sampleText(), '示例商品表');
                WL.toast('已载入示例数据', 'ok');
              } catch (e) { WL.toast(e.message, 'err'); }
            }
          }
        })
      ]));
      els.pane.scrollTop = scrollTop;
      return;
    }

    /* ---------- 概览 ---------- */
    els.pane.appendChild(mk('div', { class: 'prop-section' }, [
      mk('div', { class: 'hint', html:
        '<b>' + st.rows.length + '</b> 行 × <b>' + st.headers.length + '</b> 列　' +
        '已选 <b>' + DS.effectiveRows().length + '</b> 行要打印<br />' +
        '数据表名：<b>' + U.escapeHtml(st.name) + '</b>' })
    ]));

    /* ---------- 可用列（点击插入元素） ---------- */
    var colsWrap = mk('div', { style: 'display:flex;flex-wrap:wrap;gap:5px' });
    st.headers.forEach(function (h, hi) {
      var sample = '';
      for (var si = 0; si < st.rows.length; si++) {
        var sv = st.rows[si][hi];
        if (sv !== undefined && sv !== '') { sample = String(sv); break; }
      }
      colsWrap.appendChild(mk('button', {
        class: 'chip', title: '点击插入到选中元素的文本里' +
          (sample ? '（示例值：' + sample + '）' : ''),
        text: '{{data.' + h + '}}',
        on: { click: function () { DP.insertToSelected(h); } }
      }));
    });
    els.pane.appendChild(mk('div', { class: 'prop-section' }, [
      mk('div', { class: 'prop-head' }, [
        mk('span', { text: '可用列' }),
        mk('span', { class: 'badge gray', text: st.headers.length + ' 列' })
      ]),
      colsWrap,
      mk('div', { class: 'hint', style: 'margin-top:8px', html:
        '点上面的列名可以把它插到<b>当前选中元素</b>的内容里；' +
        '没选中元素时会复制到剪贴板。' }),
      mk('div', { class: 'input-group', style: 'margin-top:8px' }, [
        mk('button', {
          class: 'btn sm', text: '全部列串成一行',
          title: '把 {{data.列}} 用空格连起来插到选中元素',
          on: { click: function () { DP.insertAllColumns(); } }
        })
      ])
    ]));

    /* ---------- 表格 ---------- */
    els.pane.appendChild(DP.buildTable());

    /* ---------- 行选择 ---------- */
    els.pane.appendChild(DP.buildRowPicker());

    els.pane.scrollTop = scrollTop;
  };

  /* ---------------- 表格渲染 ---------------- */
  /* ======================================================================
     表格：像在线表格一样编辑
     · 单元格点击编辑，Enter 下移、Tab 右移、Esc 取消
     · 行首 # 号：单击切换打印选中，双击选中整行
     · 每行末尾有「删除行」按钮
     · 列头可重命名、可删除列、可左右插入列
     · 支持整行多选后批量删除
     ====================================================================== */
  DP.buildTable = function () {
    var st = DS.state;
    var wrap = mk('div', { class: 'prop-section' });

    /* ---- 行选择工具条 ---- */
    var toolbar = mk('div', { class: 'input-group', style: 'margin-bottom:8px;flex-wrap:wrap' }, [
      mk('button', {
        class: 'btn primary sm', text: '⛶ 全屏编辑',
        title: '在大窗口里编辑表格，支持框选、按形状粘贴',
        on: { click: function () { if (WL.fulledit) WL.fulledit.open(); } }
      }),
      mk('button', {
        class: 'btn sm', text: '全选行',
        title: '勾选所有行，全部打印',
        on: {
          click: function () {
            DS.selectAllRows();
            WL.toast('已选择全部 ' + st.rows.length + ' 行', 'ok');
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '取消选择',
        title: '取消勾选，恢复为打印全部行',
        on: { click: function () { DS.clearSelectedRows(); } }
      }),
      mk('button', {
        class: 'btn sm', text: '反选',
        title: '把勾选的和没勾选的对调',
        on: {
          click: function () {
            var n = DS.invertSelection();
            WL.toast('反选后选中 ' + n + ' 行', 'ok');
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '删除选中行',
        title: '删除所有勾选的行（不可撤销，建议先导出 CSV）',
        style: 'color:var(--danger)',
        on: { click: function () { DP.deleteSelectedRows(); } }
      }),
      mk('button', {
        class: 'btn sm', text: '清空所有数据',
        style: 'color:var(--danger)',
        on: { click: function () { DP.clearAll(); } }
      })
    ]);
    wrap.appendChild(toolbar);

    /* ---- 选中状态提示条 ---- */
    var selCount = (st.selectedRows || []).length;
    if (selCount) {
      wrap.appendChild(mk('div', { class: 'row-sel-bar' }, [
        mk('span', { class: 'grow', html:
          '已勾选 <b>' + selCount + '</b> / ' + st.rows.length +
          ' 行，打印时只出这 ' + selCount + ' 张' }),
        mk('button', {
          class: 'btn sm', text: '改为全部',
          on: { click: function () { DS.clearSelectedRows(); } }
        })
      ]));
    } else {
      wrap.appendChild(mk('div', { class: 'row-sel-bar muted' }, [
        mk('span', { class: 'grow', html:
          '未勾选任何行 → 打印时输出<b>全部 ' + st.rows.length + ' 行</b>' }),
        mk('button', {
          class: 'btn sm', text: '只打前 5 行',
          on: {
            click: function () {
              var n = DS.selectRange(0, Math.min(4, st.rows.length - 1));
              WL.toast('已选择前 ' + n + ' 行', 'ok');
            }
          }
        })
      ]));
    }

    var tableScroll = mk('div', {
      class: 'data-table-wrap',
      style: 'overflow:auto;max-height:44vh;border:1px solid var(--line);border-radius:6px'
    });
    var table = mk('table', { class: 'data-table' });

    /* ---- 表头 ---- */
    var trh = mk('tr');
    trh.appendChild(mk('th', { class: 'data-idx', text: '#', title: '行号 / 打印选择' }));
    st.headers.forEach(function (h, ci) {
      var th = mk('th', { title: '双击重命名 / 右键更多操作' }, [
        mk('span', { class: 'th-name', text: h }),
        mk('button', {
          class: 'th-del', title: '删除此列', text: '×',
          on: {
            click: function (e) { e.stopPropagation(); DP.deleteColumn(ci); }
          }
        })
      ]);
      th.addEventListener('dblclick', function () { DP.renameColumn(ci); });
      th.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        WL.ui.menu([
          { label: '重命名列…', onClick: function () { DP.renameColumn(ci); } },
          { label: '向左插入一列', onClick: function () { DP.insertColumn(ci); } },
          { label: '向右插入一列', onClick: function () { DP.insertColumn(ci + 1); } },
          { type: 'sep' },
          { label: '删除此列', onClick: function () { DP.deleteColumn(ci); } }
        ], { x: e.clientX, y: e.clientY });
      });
      trh.appendChild(th);
    });
    trh.appendChild(mk('th', { class: 'data-ops', text: '操作', title: '行操作' }));
    table.appendChild(trh);

    /* ---- 数据行 ---- */
    st.rows.forEach(function (row, ri) {
      var tr = mk('tr');
      var checked = st.selectedRows.indexOf(ri) >= 0;
      if (checked) tr.classList.add('row-selected');

      // 行号 + 打印勾选
      tr.appendChild(mk('td', {
        class: 'data-idx',
        title: '单击切换是否打印；Shift+单击连选一段；双击删除整行',
        html: '<span class="row-check">' + (checked ? '●' : '○') + '</span> ' + (ri + 1),
        on: {
          click: function (e) {
            if (lastRowClick && (e.shiftKey || e.ctrlKey || e.metaKey)) {
              // Shift / Ctrl 连选：从上次点的行选到这一行
              DS.selectRange(lastRowClick, ri);
            } else {
              var nowOn = DS.toggleRow(ri);
              if (nowOn) lastRowClick = ri;
            }
            DP.render();
          },
          dblclick: function () { DP.deleteRow(ri); }
        }
      }));

      // 单元格
      row.forEach(function (cell, ci) {
        var td = mk('td', {
          contenteditable: 'true',
          spellcheck: 'false',
          'data-r': ri,
          'data-c': ci,
          text: String(cell === undefined ? '' : cell)
        });
        td.addEventListener('focus', function () {
          td.dataset.old = td.textContent;
          DP.focusCell = { r: ri, c: ci };
        });
        td.addEventListener('blur', function () {
          var v = td.textContent.replace(/\n/g, ' ');
          if (v !== td.dataset.old) {
            st.rows[ri][ci] = v;
            td.dataset.old = v;
            DS.emit();
          }
        });
        td.addEventListener('keydown', function (e) {
          // Enter：向下移动一格（最后一格则新增一行）
          if (e.key === 'Enter') {
            e.preventDefault();
            td.blur();
            var nextRow = ri + 1;
            if (nextRow >= st.rows.length) {
              st.rows.push(st.headers.map(function () { return ''; }));
              DS.emit();
              setTimeout(function () { DP.focusCellAt(st.rows.length - 1, ci); }, 120);
            } else {
              setTimeout(function () { DP.focusCellAt(nextRow, ci); }, 100);
            }
            return;
          }
          // Tab：向右移动一格（到行尾则跳到下一行行首）
          if (e.key === 'Tab') {
            e.preventDefault();
            td.blur();
            var c = ci + (e.shiftKey ? -1 : 1);
            var r = ri;
            if (c >= st.headers.length) { c = 0; r++; }
            if (c < 0) { c = st.headers.length - 1; r--; }
            if (r < 0) r = 0;
            if (r >= st.rows.length) {
              st.rows.push(st.headers.map(function () { return ''; }));
              DS.emit();
            }
            setTimeout(function () { DP.focusCellAt(r, c); }, 100);
            return;
          }
          // Esc：还原
          if (e.key === 'Escape') {
            e.preventDefault();
            td.textContent = td.dataset.old || '';
            td.blur();
            return;
          }
        });
        // 粘贴：把多行多列内容拆进表格（从 Excel 复制一段贴到某个格子）
        td.addEventListener('paste', function (e) {
          var text = (e.clipboardData || window.clipboardData).getData('text');
          if (!text) return;
          // 单格纯文本（无 Tab 无换行）→ 交给浏览器原生插入
          if (text.indexOf('\t') < 0 && text.indexOf('\n') < 0 && text.indexOf('\r') < 0) return;

          e.preventDefault();
          /* 关键：raw 模式解析，不把首行当表头。
             这样从 Excel 复制的 2×2 会原样占 2 行 2 列，从当前格开始替换。 */
          var parsed = DS.parse(text, { raw: true });
          if (!parsed.rows.length) return;

          var startR = ri, startC = ci;
          var addRows = 0, addCols = 0;

          // 先把需要的行列补齐
          var needRows = startR + parsed.rows.length;
          while (st.rows.length < needRows) {
            st.rows.push(st.headers.map(function () { return ''; }));
            addRows++;
          }
          var needCols = startC + parsed.headers.length;
          while (st.headers.length < needCols) {
            var nm = '列' + (st.headers.length + 1);
            while (st.headers.indexOf(nm) >= 0) nm = nm + '_';
            st.headers.push(nm);
            st.rows.forEach(function (x) { x.push(''); });
            addCols++;
          }

          // 按形状逐格写入（覆盖原内容）
          parsed.rows.forEach(function (r2, i) {
            r2.forEach(function (v, j) {
              st.rows[startR + i][startC + j] = String(v === undefined ? '' : v);
            });
          });

          DS.emit();
          // 选中刚粘贴的区域，方便用户确认
          DP.flashRange(startR, startC, parsed.rows.length, parsed.headers.length);
          WL.toast('已粘贴 ' + parsed.rows.length + ' 行 × ' + parsed.headers.length +
            ' 列（从第 ' + (startR + 1) + ' 行、第 ' + (startC + 1) + ' 列开始）' +
            (addRows ? '，自动补了 ' + addRows + ' 行' : '') +
            (addCols ? '，自动补了 ' + addCols + ' 列' : ''), 'ok');
        });
        tr.appendChild(td);
      });

      // 行操作
      tr.appendChild(mk('td', { class: 'data-ops' }, [
        mk('button', {
          class: 'row-op', title: '上移', text: '↑',
          on: {
            click: function () {
              if (ri === 0) { WL.toast('已经是第一行'); return; }
              var tmp = st.rows[ri - 1];
              st.rows[ri - 1] = st.rows[ri];
              st.rows[ri] = tmp;
              DS.emit();
            }
          }
        }),
        mk('button', {
          class: 'row-op', title: '下移', text: '↓',
          on: {
            click: function () {
              if (ri >= st.rows.length - 1) { WL.toast('已经是最后一行'); return; }
              var tmp = st.rows[ri + 1];
              st.rows[ri + 1] = st.rows[ri];
              st.rows[ri] = tmp;
              DS.emit();
            }
          }
        }),
        mk('button', {
          class: 'row-op row-op-del', title: '删除这一行', text: '×',
          on: { click: function () { DP.deleteRow(ri, true); } }
        })
      ]));

      table.appendChild(tr);
    });

    tableScroll.appendChild(table);
    wrap.appendChild(tableScroll);
    wrap.appendChild(mk('div', { class: 'hint', style: 'margin-top:6px', html:
      '单元格直接点着改；<code>Enter</code> 向下、<code>Tab</code> 向右移动。<br />' +
      '点 <b>#</b> 号切换该行是否打印（双击删除整行）；行尾 <b>↑↓×</b> 可上下移 / 删除。<br />' +
      '侧边栏空间有限，<b>列多的时候建议点上方「⛶ 全屏编辑」</b>。' }));

    /* ---- 追加行 / 列 ---- */
    wrap.appendChild(mk('div', { class: 'input-group', style: 'margin-top:8px;flex-wrap:wrap' }, [
      mk('button', {
        class: 'btn sm', text: '+ 追加一行',
        on: {
          click: function () {
            st.rows.push(st.headers.map(function () { return ''; }));
            DS.emit();
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '+ 追加一列',
        on: {
          click: function () {
            var n = st.headers.length + 1;
            var name = '列' + n;
            while (st.headers.indexOf(name) >= 0) name = '列' + (n++);
            st.headers.push(name);
            st.rows.forEach(function (r) { r.push(''); });
            DS.emit();
          }
        }
      }),
      mk('button', {
        class: 'btn sm', text: '导出 CSV',
        on: { click: function () { DP.exportCsv(); } }
      })
    ]));

    return wrap;
  };

  /* ---------------- 表格操作 ---------------- */

  /** 粘贴后高亮一块区域，让用户看清粘贴到哪儿了 */
  DP.flashRange = function (startR, startC, rows, cols) {
    var pane = U.$('#data-pane');
    if (!pane) return;
    for (var r = startR; r < startR + rows; r++) {
      for (var c = startC; c < startC + cols; c++) {
        var td = pane.querySelector('td[data-r="' + r + '"][data-c="' + c + '"]');
        if (!td) continue;
        td.classList.add('paste-flash');
        (function (node) {
          setTimeout(function () { node.classList.remove('paste-flash'); }, 900);
        })(td);
      }
    }
  };

  /** 聚焦到指定单元格并全选内容 */
  DP.focusCellAt = function (r, c) {
    var pane = U.$('#data-pane');
    if (!pane) return;
    var td = pane.querySelector('td[data-r="' + r + '"][data-c="' + c + '"]');
    if (!td) return;
    td.focus();
    try {
      var range = document.createRange();
      range.selectNodeContents(td);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { }
  };

  DP.focusCell = null;

  /** 删除单行 */
  DP.deleteRow = function (ri, ask) {
    var st = DS.state;
    var row = st.rows[ri] || [];
    var preview = row.slice(0, 3).map(function (v) {
      var s = String(v);
      return s.length > 10 ? s.slice(0, 10) + '…' : s;
    }).filter(Boolean).join(' | ') || '（空行）';

    function doDelete() {
      st.rows.splice(ri, 1);
      // 行删除后，选中的行索引要跟着调整
      st.selectedRows = st.selectedRows
        .filter(function (i) { return i !== ri; })
        .map(function (i) { return i > ri ? i - 1 : i; });
      DS.emit();
      WL.toast('已删除第 ' + (ri + 1) + ' 行');
    }

    if (!ask) { doDelete(); return; }

    WL.ui.confirm({
      title: '删除行',
      text: '确定删除第 ' + (ri + 1) + ' 行？\n' + preview,
      okText: '删除', danger: true
    }).then(function (ok) { if (ok) doDelete(); });
  };

  /** 批量删除所有勾选的行 */
  DP.deleteSelectedRows = function () {
    var st = DS.state;
    if (!st.selectedRows.length) {
      WL.toast('还没有勾选任何行。点行号那一列的 ○ 可以勾选。', 'err');
      return;
    }
    var n = st.selectedRows.length;
    WL.ui.confirm({
      title: '删除选中的行',
      text: '确定删除勾选的 ' + n + ' 行吗？此操作不可撤销，' +
        '建议先「导出 CSV」备份。',
      okText: '删除 ' + n + ' 行', danger: true
    }).then(function (ok) {
      if (!ok) return;
      var keep = [];
      st.rows.forEach(function (r, i) {
        if (st.selectedRows.indexOf(i) < 0) keep.push(r);
      });
      st.rows = keep;
      st.selectedRows = [];
      DS.emit();
      WL.toast('已删除 ' + n + ' 行');
    });
  };

  /** 清空全部数据 */
  DP.clearAll = function () {
    WL.ui.confirm({
      title: '清空数据',
      text: '确定清空整个数据表吗？所有行列都会删除，此操作不可撤销。',
      okText: '清空', danger: true
    }).then(function (ok) {
      if (!ok) return;
      DS.clear();
      WL.toast('数据已清空');
    });
  };

  /** 在指定位置插入一列 */
  DP.insertColumn = function (at) {
    var st = DS.state;
    var n = st.headers.length + 1;
    var name = '列' + n;
    while (st.headers.indexOf(name) >= 0) name = '列' + (n++);
    st.headers.splice(at, 0, name);
    st.rows.forEach(function (r) { r.splice(at, 0, ''); });
    DS.emit();
    WL.toast('已在第 ' + (at + 1) + ' 列插入「' + name + '」');
  };

  /* ---------------- 行选择快捷 ---------- */
  DP.buildRowPicker = function () {
    var st = DS.state;
    var wrap = mk('div', { class: 'prop-section' });
    var selCount = (st.selectedRows || []).length;
    wrap.appendChild(mk('div', { class: 'prop-head' }, [
      mk('span', { text: '打印哪些行' }),
      mk('span', { class: 'badge ' + (selCount ? '' : 'gray'),
        text: selCount ? ('已选 ' + selCount + ' 行') : ('全部 ' + st.rows.length + ' 行') })
    ]));

    /* ---- 快捷选择按钮组 ---- */
    wrap.appendChild(mk('div', { class: 'input-group', style: 'margin-bottom:8px;flex-wrap:wrap' }, [
      mk('button', {
        class: 'btn sm', text: '全选',
        on: { click: function () { DS.selectAllRows(); } }
      }),
      mk('button', {
        class: 'btn sm', text: '不选（=全部）',
        title: '清空勾选，打印时输出全部行',
        on: { click: function () { DS.clearSelectedRows(); } }
      }),
      mk('button', {
        class: 'btn sm', text: '反选',
        on: { click: function () { DS.invertSelection(); } }
      }),
      mk('button', {
        class: 'btn sm', text: '只看选中',
        title: '把画布聚焦到第一条选中的行',
        on: {
          click: function () {
            var rows = DS.effectiveRows();
            if (!rows.length) { WL.toast('没有可选的行', 'warn'); return; }
            WL.editor.dataPreviewRow = rows[0];
            WL.canvas.renderNow();
            WL.toast('画布预览第 ' + (rows[0] + 1) + ' 行', 'ok');
          }
        }
      })
    ]));

    var fromInput = mk('input', { class: 'input num', type: 'number', min: 1, max: st.rows.length, value: 1 });
    var toInput = mk('input', { class: 'input num', type: 'number', min: 1, max: st.rows.length, value: st.rows.length });

    wrap.appendChild(mk('div', { class: 'field wide' }, [
      mk('label', { text: '行号范围' }),
      mk('div', { class: 'input-group' }, [
        mk('div', { class: 'grow' }, [fromInput]),
        mk('span', { style: 'padding:0 4px;color:var(--ink-3)', text: '→' }),
        mk('div', { class: 'grow' }, [toInput]),
        mk('button', {
          class: 'btn sm primary', text: '应用',
          on: {
            click: function () {
              var a = Math.max(1, parseInt(fromInput.value || '1', 10));
              var b = Math.min(st.rows.length, parseInt(toInput.value || String(st.rows.length), 10));
              var n = DS.selectRange(a - 1, b - 1);
              WL.toast('已选择第 ' + Math.min(a, b) + '–' + Math.max(a, b) +
                ' 行，共 ' + n + ' 行', 'ok');
            }
          }
        })
      ])
    ]));

    wrap.appendChild(mk('div', { class: 'field wide' }, [
      mk('label', { text: '预览哪一行' }),
      mk('div', { class: 'input-group' }, [
        mk('div', { class: 'grow' }, [
          mk('input', {
            class: 'input num', type: 'number', min: 1, max: st.rows.length, value: (WL.editor.dataPreviewRow || 0) + 1,
            on: {
              change: function (e) {
                var v = Math.max(1, parseInt(e.target.value || '1', 10));
                WL.editor.dataPreviewRow = v - 1;
                WL.canvas.renderNow();
              }
            }
          })
        ]),
        mk('button', {
          class: 'btn sm', text: '在画布预览',
          on: {
            click: function () {
              WL.editor.dataPreviewRow = 0;
              WL.canvas.renderNow();
              WL.toast('画布显示第 1 行数据');
            }
          }
        })
      ])
    ]));

    wrap.appendChild(mk('div', { class: 'hint', html:
      '画布当前显示的是<b>预览行</b>的数据；打印时会按上面选中的行逐张生成。' }));
    return wrap;
  };

  /* ---------------- 追加粘贴（贴到当前表末尾） ---------------- */
  DP.appendPaste = function () {
    var ta = mk('textarea', {
      class: 'input',
      style: 'min-height:150px;font-family:var(--mono);font-size:12px;white-space:pre;',
      placeholder: '按 Ctrl+V 粘贴从 Excel 复制的内容…'
    });
    var info = mk('div', { class: 'hint', text: '等待粘贴…' });

    function preview() {
      var t = ta.value;
      if (!t.trim()) { info.className = 'hint'; info.textContent = '等待粘贴…'; return; }
      try {
        var p = DS.parse(t);
        // 追加粘贴时首行不当作表头（除非列数对不上，才当作表头丢弃）
        var willUseHeader = p.headers.length !== DS.state.headers.length;
        info.className = 'hint';
        info.innerHTML = '识别到 <b>' + p.rows.length + '</b> 行 × <b>' +
          p.headers.length + '</b> 列，将追加到当前 ' +
          DS.state.rows.length + ' 行之后' +
          (willUseHeader ? '（列数不匹配，首行按表头丢弃）' : '');
      } catch (e) {
        info.className = 'hint warn';
        info.textContent = '解析失败：' + e.message;
      }
    }
    ta.addEventListener('input', U.debounce(preview, 250));
    ta.addEventListener('paste', function () { setTimeout(preview, 50); });

    var body = mk('div', {}, [
      mk('div', { class: 'hint', html: '把从 Excel 复制的新数据<b>追加</b>到当前表格末尾。' }),
      mk('div', { style: 'height:8px' }),
      ta, info
    ]);

    WL.ui.dialog({
      title: '追加粘贴数据',
      body: body,
      width: 'wide',
      buttons: [
        { text: '取消' },
        {
          text: '追加', class: 'primary',
          onClick: function (b, api) {
            var t = ta.value;
            if (!t.trim()) { WL.toast('请先粘贴内容', 'err'); return true; }
            try {
              var p = DS.parse(t);
              var st = DS.state;
              var rowsToAdd = p.rows;
              if (p.headers.length !== st.headers.length) {
                // 列数不同：如果原表没有数据，就整体替换
                if (!st.rows.length) {
                  DS.setTable(p, st.name);
                  rowsToAdd = [];
                } else {
                  WL.toast('列数不匹配（当前 ' + st.headers.length +
                    ' 列，粘贴 ' + p.headers.length + ' 列），已按前 ' +
                    Math.min(st.headers.length, p.headers.length) + ' 列追加', 'err');
                }
              }
              rowsToAdd.forEach(function (r) {
                var row = [];
                for (var i = 0; i < st.headers.length; i++) {
                  row.push(r[i] === undefined ? '' : String(r[i]));
                }
                st.rows.push(row);
              });
              DS.emit();
              WL.toast('已追加 ' + rowsToAdd.length + ' 行', 'ok');
              WL.canvas.renderNow();
              api.close();
            } catch (e) {
              WL.toast('追加失败：' + e.message, 'err');
            }
            return true;
          }
        }
      ]
    });
    setTimeout(function () { ta.focus(); }, 80);
  };

  /* ---------------- 粘贴对话框 ---------------- */
  DP.pasteDialog = function () {
    var ta = mk('textarea', {
      class: 'input',
      style: 'min-height:180px;font-family:var(--mono);font-size:12px;white-space:pre;',
      placeholder: '在这里按 Ctrl+V 粘贴从 Excel 复制的内容…'
    });
    var preview = mk('div', { class: 'hint', style: 'min-height:20px' });
    var nameInput = mk('input', { class: 'input', value: '数据表 ' + ((DS.state.name.match(/\d+/) || ['1'])[0] | 0 || 1) });

    function updatePreview() {
      var t = ta.value;
      if (!t.trim()) { preview.innerHTML = '<span style="color:var(--ink-3)">等待粘贴…</span>'; return; }
      try {
        var parsed = DS.parse(t);
        preview.className = 'hint';
        preview.innerHTML = '识别到 <b>' + parsed.rows.length + '</b> 行 × <b>' +
          parsed.headers.length + '</b> 列<br />列名：' +
          parsed.headers.slice(0, 8).map(function (h) {
            return '<code>' + U.escapeHtml(h) + '</code>';
          }).join(' ') + (parsed.headers.length > 8 ? ' …' : '');
      } catch (e) {
        preview.className = 'hint warn';
        preview.textContent = '解析失败：' + e.message;
      }
    }
    ta.addEventListener('input', U.debounce(updatePreview, 300));
    ta.addEventListener('paste', function () {
      setTimeout(updatePreview, 50);
    });

    var body = mk('div', {}, [
      mk('div', { class: 'hint', html:
        '① 在 Excel / WPS 中选中要用的区域（<b>含表头那一行</b>）→ <code>Ctrl+C</code><br />' +
        '② 点下面输入框 → <code>Ctrl+V</code><br />' +
        '③ 确认识别结果 → 点「导入」' }),
      mk('div', { style: 'height:10px' }),
      nameInput,
      mk('div', { style: 'height:8px' }),
      ta,
      preview,
      mk('div', { style: 'margin-top:8px' }, [
        mk('button', {
          class: 'btn sm', text: '用示例数据',
          on: {
            click: function () {
              ta.value = DS.sampleText();
              updatePreview();
            }
          }
        })
      ])
    ]);

    var dlg = WL.ui.dialog({
      title: '粘贴表格数据',
      body: body,
      width: 'wide',
      buttons: [
        { text: '取消' },
        {
          text: '导入', class: 'primary',
          onClick: function (b, api) {
            var text = ta.value;
            if (!text.trim()) { WL.toast('请先粘贴内容', 'err'); return true; }
            try {
              var r = DS.pasteText(text, nameInput.value.trim() || '数据表');
              WL.toast('已导入 ' + r.rows + ' 行 × ' + r.headers + ' 列', 'ok');
              WL.canvas.renderNow();
              api.close();
            } catch (e) {
              WL.toast('解析失败：' + e.message, 'err');
            }
            return true;
          }
        }
      ]
    });

    setTimeout(function () { ta.focus(); }, 80);
  };

  /* ---------------- 导入文件 ---------------- */
  DP.importFile = function () {
    var input = mk('input', {
      type: 'file', accept: '.csv,.tsv,.txt,text/csv,text/plain', style: 'display:none'
    });
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      var f = input.files[0];
      if (!f) { input.remove(); return; }
      U.readFile(f, 'text').then(function (text) {
        try {
          var r = DS.pasteText(text, f.name.replace(/\.(csv|tsv|txt)$/i, ''));
          WL.toast('已导入 ' + r.rows + ' 行 × ' + r.headers + ' 列', 'ok');
          WL.canvas.renderNow();
        } catch (e) {
          WL.toast('导入失败：' + e.message, 'err');
        }
        input.remove();
      });
    });
    input.click();
  };

  /* ---------------- 导出 CSV ---------------- */
  DP.exportCsv = function () {
    var st = DS.state;
    if (!st.rows.length) { WL.toast('没有数据可导出', 'err'); return; }
    function esc(v) {
      v = String(v === undefined ? '' : v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var lines = [st.headers.map(esc).join(',')];
    st.rows.forEach(function (r) { lines.push(r.map(esc).join(',')); });
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    U.downloadBlob(blob, (st.name || '数据') + '.csv');
    WL.toast('已导出 CSV', 'ok');
  };

  /* ---------------- 列操作 ---------------- */
  DP.renameColumn = function (ci) {
    WL.ui.prompt({
      title: '重命名列',
      label: '列名（元素里用 {{data.列名}} 引用）',
      value: DS.state.headers[ci]
    }).then(function (name) {
      if (!name || name === DS.state.headers[ci]) return;
      if (DS.state.headers.indexOf(name) >= 0) {
        WL.toast('列名已存在', 'err');
        return;
      }
      DS.state.headers[ci] = name;
      DS.emit();
    });
  };

  DP.deleteColumn = function (ci) {
    var h = DS.state.headers[ci];
    WL.ui.confirm({
      title: '删除列',
      text: '确定删除列「' + h + '」？对应的数据也会一起删除。',
      okText: '删除', danger: true
    }).then(function (ok) {
      if (!ok) return;
      DS.state.headers.splice(ci, 1);
      DS.state.rows.forEach(function (r) { r.splice(ci, 1); });
      DS.emit();
    });
  };

  /* ---------------- 插入列名到选中元素 ---------------- */
  DP.insertToSelected = function (header) {
    var elsSel = WL.editor.selectedEls();
    var token = '{{data.' + header + '}}';
    if (!elsSel.length) {
      // 没选中元素：复制到剪贴板，方便手动粘贴
      copyText(token);
      WL.toast('已复制 ' + token + ' 到剪贴板', 'ok');
      return;
    }
    var el = elsSel[0];
    if (el.type !== 'text' && el.type !== 'barcode-text' && el.type !== 'qr' && el.type !== 'barcode') {
      WL.toast('该元素类型不支持文本内容', 'err');
      return;
    }
    WL.editor.mutate(function () {
      el.text = (el.text || '') + token;
      if (el.runs) WL.editor.reflowRuns(el, el.text);
    }, '插入数据列');
    WL.canvas.renderNow();
    WL.toast('已插入 ' + token, 'ok');
  };

  /** 把所有列串成一行插入选中元素 */
  DP.insertAllColumns = function () {
    var st = DS.state;
    if (!st.headers.length) return;
    var joined = st.headers.map(function (h) { return '{{data.' + h + '}}'; }).join(' ');
    var elsSel = WL.editor.selectedEls();
    if (!elsSel.length) {
      copyText(joined);
      WL.toast('已复制全部列到剪贴板', 'ok');
      return;
    }
    var el = elsSel[0];
    if (el.type !== 'text' && el.type !== 'barcode-text' && el.type !== 'qr' && el.type !== 'barcode') {
      WL.toast('该元素类型不支持文本内容', 'err');
      return;
    }
    WL.editor.mutate(function () {
      el.text = (el.text || '') + joined;
      if (el.runs) WL.editor.reflowRuns(el, el.text);
    }, '插入全部数据列');
    WL.canvas.renderNow();
    WL.toast('已插入 ' + st.headers.length + ' 个列变量', 'ok');
  };

  /* 剪贴板兜底：file:// 下 navigator.clipboard 可能不可用，退回 execCommand */
  function copyText(txt) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt);
        return;
      }
    } catch (e) { }
    try {
      var ta = mk('textarea', { style: 'position:fixed;left:-9999px;top:0' });
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) { }
  }
  DP.copyText = copyText;

  /* ---------------- 便捷：一键套用数据到当前模板 ---------------- */
  DP.autoBind = function () {
    var st = DS.state;
    if (!st.rows.length) { WL.toast('请先导入数据', 'err'); return; }
    var doc = WL.editor.doc;
    if (!doc.elements.length) { WL.toast('画布上还没有元素', 'err'); return; }

    WL.ui.confirm({
      title: '套用数据到元素',
      text: '会把各个文字元素依次绑定到前 ' + Math.min(st.headers.length, 6) +
        ' 个数据列，二维码/条码绑定到包含「码」或「编号」的列。是否继续？',
      okText: '套用'
    }).then(function (ok) {
      if (!ok) return;
      applyAutoBind();
    });

    function pickCodeColumn() {
      var prefer = ['条形码', '条码', '二维码', '编码', '编号', 'code', 'barcode', 'id'];
      var found = null;
      st.headers.forEach(function (h) {
        var lower = h.toLowerCase();
        prefer.forEach(function (p) {
          if (!found && (lower.indexOf(p.toLowerCase()) >= 0)) found = h;
        });
      });
      return found;
    }

    function applyAutoBind() {
      var codeCol = pickCodeColumn();
      var textIdx = 0;
      var textEls = doc.elements.filter(function (e) {
        return e.type === 'text' || e.type === 'barcode-text';
      });
      var codeEls = doc.elements.filter(function (e) {
        return e.type === 'qr' || e.type === 'barcode';
      });

      WL.editor.mutate(function () {
        textEls.forEach(function (el) {
          if (textIdx < st.headers.length) {
            var h = st.headers[textIdx];
            var isPrice = /价|price|金额|¥|￥/i.test(h);
            var isNum = /数|qty|数量|库存/i.test(h);
            el.text = isPrice ? '¥ {{data.' + h + '}}'
              : isNum ? '{{data.' + h + '}} 件'
                : '{{data.' + h + '}}';
            textIdx++;
          }
        });
        if (codeCol) {
          codeEls.forEach(function (el) {
            el.text = '{{data.' + codeCol + '}}';
          });
        }
      }, '套用数据');
      WL.canvas.renderNow();
      WL.toast('已套用数据到 ' + textEls.length + ' 个文字、' +
        (codeCol ? codeEls.length : 0) + ' 个码元素', 'ok');
    }
  };

  /* ---------------- 从数据生成标签（自动排版） ---------------- */
  DP.generateFromData = function () {
    var st = DS.state;
    if (!st.rows.length) { WL.toast('请先导入数据', 'err'); return; }

    WL.ui.confirm({
      title: '用数据生成标签',
      text: '会用当前数据表的列自动生成一套标签排版（文字列名 + 二维码/条码），' +
        '再造一个新模板。当前设计会被替换，建议先保存。',
      okText: '生成'
    }).then(function (ok) {
      if (!ok) return;

      var size = WL.paper.find('50 × 30') || WL.paper.list[0];
      var doc = WL.builtins.blank(size.name, 'landscape');
      doc.name = '数据标签 · ' + st.name;

      var codeCol = null, nameCol = null, priceCol = null;
      st.headers.forEach(function (h) {
        if (/条码|条形码|编码|编号|barcode|code|id/i.test(h) && !codeCol) codeCol = h;
        if (/名称|品名|name|商品|产品/i.test(h) && !nameCol) nameCol = h;
        if (/价|price|金额/i.test(h) && !priceCol) priceCol = h;
      });
      if (!nameCol) nameCol = st.headers[0];
      if (!codeCol) {
        st.headers.forEach(function (h) {
          if (!codeCol && st.rows[0]) {
            var sample = String(st.rows[0][st.headers.indexOf(h)] || '');
            if (/^\d{8,}$/.test(sample)) codeCol = h;
          }
        });
      }

      var els = [];
      var W = doc.label.width, H = doc.label.height;

      function push(o) {
        var el = WL.doc.elementDefaults(o.type);
        Object.assign(el, o);
        els.push(el);
      }

      push({
        type: 'text', x: 3, y: 2, w: W - 6, h: 8,
        text: '{{data.' + nameCol + '}}', fontSize: 5, weight: 'bold', color: '#111111'
      });

      var subCols = st.headers.filter(function (h) {
        return h !== nameCol && h !== codeCol && h !== priceCol;
      }).slice(0, 2);
      subCols.forEach(function (h, i) {
        push({
          type: 'text', x: 3, y: 11 + i * 4, w: W - 20, h: 4,
          text: h + '：{{data.' + h + '}}', fontSize: 2.4, color: '#666666'
        });
      });

      if (priceCol) {
        push({
          type: 'text', x: W - 24, y: 11, w: 21, h: 9,
          text: '¥ {{data.' + priceCol + '}}', fontSize: 5.5, weight: 'bold',
          color: '#c00000', align: 'right', valign: 'middle'
        });
      }

      if (codeCol) {
        var sample = String((st.rows[0] || [])[st.headers.indexOf(codeCol)] || '');
        var isLong = sample.length > 12 || /^\d{8,14}$/.test(sample);
        push({
          type: isLong ? 'barcode' : 'qr',
          x: 3, y: H - 14, w: isLong ? W - 20 : 12, h: 11,
          text: '{{data.' + codeCol + '}}',
          format: 'CODE128', textSize: 2.2, showText: true
        });
      } else {
        push({
          type: 'qr', x: W - 15, y: H - 15, w: 12, h: 12,
          text: '{{data.' + st.headers[0] + '}}', ecLevel: 'L'
        });
      }

      doc.elements = els;

      WL.templates.newFrom(doc);
      WL.canvas.fit();
      WL.toast('已生成数据标签模板，共 ' + els.length + ' 个元素', 'ok');
    });
  };

  /* ---------------- 粘贴快捷键（全局） ---------------- */
  DP.bindPasteShortcut = function () {
    document.addEventListener('paste', function (e) {
      // 只在数据面板打开、且焦点不在输入框时才接管
      var pane = U.$('#data-pane');
      if (!pane || pane.hidden) return;
      var t = e.target;
      var tag = (t.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || t.isContentEditable) return;

      var text = (e.clipboardData || window.clipboardData).getData('text');
      if (!text || !text.trim()) return;
      // 只有像表格（含 Tab 或多行）才接管
      if (text.indexOf('\t') < 0 && text.split('\n').length < 2) return;

      e.preventDefault();
      try {
        var r = DS.pasteText(text, DS.state.name);
        WL.toast('已粘贴 ' + r.rows + ' 行 × ' + r.headers + ' 列', 'ok');
        WL.canvas.renderNow();
      } catch (err) {
        WL.toast('粘贴失败：' + err.message, 'err');
      }
    });
  };

  DP.init();
  DP.bindPasteShortcut();
})(window.WL = window.WL || {});
