/* ==========================================================================
   WebLabel · 模板管理（纯浏览器本地存储，无需服务器）
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;
  var ED = WL.editor;
  var TPL = WL.templates = {};

  var mine = [];

  /* ---------------- 缩略图 ---------------- */
  TPL.thumbnail = function (doc, maxW, maxH) {
    var d = U.clone(doc);
    var l = WL.doc.sheetLayout(d);
    var scale = Math.min((maxW || 120) / l.pageW, (maxH || 110) / l.pageH);
    try {
      var res = WL.render.buildSvg(d, {
        scale: scale, index: 0, showGrid: false, showGuides: false, clipLabel: true
      });
      res.svg.removeAttribute('width');
      res.svg.removeAttribute('height');
      res.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      return res.svg;
    } catch (e) {
      console.warn('thumbnail failed', e);
      return null;
    }
  };

  /* 转成 dataURL 存进模板（列表显示更省事） */
  function thumbnailDataUrl(doc, w, h) {
    try {
      var svg = TPL.thumbnail(doc, w || 150, h || 120);
      if (!svg) return '';
      var str = new XMLSerializer().serializeToString(svg);
      return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(str)));
    } catch (e) { return ''; }
  }
  TPL.thumbnailDataUrl = thumbnailDataUrl;

  /* ---------------- 列表 ---------------- */
  TPL.loadList = function () {
    return WL.store.list().then(function (rows) {
      mine = rows.map(function (r) {
        var doc = r.doc || {};
        return {
          name: r.name,
          savedAt: r.savedAt,
          paper: doc.paperName || '',
          width: doc.label ? doc.label.width : 0,
          height: doc.label ? doc.label.height : 0,
          count: (doc.elements || []).length,
          thumbnail: r.thumbnail || '',
          note: doc.note || '',
          layout: doc.layout || 'single'
        };
      });
      TPL.renderList();
      return mine;
    }).catch(function (e) {
      console.error('读取模板失败', e);
      WL.toast('读取本地模板失败：' + e.message, 'err');
      mine = [];
      TPL.renderList();
      return [];
    });
  };

  TPL.isServerOk = function () { return true; };   // 纯本地，永远可用

  TPL.renderList = function () {
    var listEl = U.$('#tpl-mine');
    if (!listEl) return;
    listEl.innerHTML = '';
    var query = (U.$('#tpl-search') && U.$('#tpl-search').value || '').trim().toLowerCase();
    var activeChip = U.$('#tpl-chips') && U.$('#tpl-chips').querySelector('.chip.active');
    var chipVal = activeChip ? activeChip.dataset.v : 'all';

    var items = mine.filter(function (t) {
      if (chipVal !== 'all' && !(t.paper || '').toLowerCase().includes(chipVal) &&
        !(t.name || '').toLowerCase().includes(chipVal)) return false;
      if (query && (t.name || '').toLowerCase().indexOf(query) < 0 &&
        (t.paper || '').toLowerCase().indexOf(query) < 0) return false;
      return true;
    });

    U.$('#my-count').textContent = mine.length;

    if (!items.length) {
      listEl.appendChild(mk('div', {
        class: 'empty-hint',
        html: mine.length ? '没有匹配的模板'
          : '还没有保存的模板。<br />点右上角 <b>保存</b>（或 Ctrl+S）把当前设计存下来。<br />' +
            '模板保存在本机浏览器里，可用「导出 JSON」备份。'
      }));
    }

    items.forEach(function (t) {
      var thumb = mk('div', { class: 'tpl-thumb' });
      if (t.thumbnail) {
        thumb.appendChild(mk('img', { src: t.thumbnail, style: 'max-width:100%;max-height:100%' }));
      } else {
        thumb.appendChild(mk('span', {
          style: 'font-size:10px;color:var(--ink-3);text-align:center',
          text: U.fmtNum(t.width || 0) + '×' + U.fmtNum(t.height || 0)
        }));
      }
      var info = mk('div', { class: 'tpl-info' }, [
        mk('div', { class: 'tpl-name', text: t.name, title: t.name }),
        mk('div', { class: 'tpl-desc' }, [
          mk('span', { text: t.paper || (t.width + '×' + t.height) }),
          mk('span', { text: ' · ' + t.count + ' 元素' })
        ])
      ]);
      var item = mk('button', {
        class: 'tpl-item',
        on: {
          click: function () { TPL.load(t.name); },
          contextmenu: function (e) { e.preventDefault(); TPL.showItemMenu(e.clientX, e.clientY, t); }
        }
      }, [thumb, info]);
      item.title = '单击载入 · 右键更多操作\n保存于 ' + (t.savedAt || '').replace('T', ' ').slice(0, 16);
      listEl.appendChild(item);
    });
  };

  TPL.showItemMenu = function (x, y, t) {
    WL.ui.menu([
      { label: '载入模板', onClick: function () { TPL.load(t.name); } },
      { label: '覆盖保存当前设计', onClick: function () { TPL.save(true, t.name); } },
      { label: '重命名…', onClick: function () { TPL.rename(t.name); } },
      { type: 'sep' },
      { label: '导出为文件…', onClick: function () { TPL.exportName(t.name); } },
      { label: '删除', onClick: function () { TPL.remove(t.name); } }
    ], { x: x, y: y });
  };

  /* ---------------- 保存 ---------------- */
  function currentName() {
    var input = U.$('#doc-name');
    return (input && input.value || ED.doc.name || '未命名模板').trim();
  }
  TPL.currentName = currentName;

  TPL.save = function (overwrite, nameOverride) {
    var name = (nameOverride || currentName()).trim();
    if (!name) return Promise.resolve(TPL.saveAs());
    return TPL.saveTo(name).then(function (ok) {
      if (ok) {
        ED.doc.name = name;
        U.$('#doc-name').value = name;
        ED.dirty = false;
        if (WL.app) { WL.app.setDirty(false); WL.app.setSaved(); }
      }
      return ok;
    });
  };

  TPL.saveTo = function (name) {
    var docData = ED.docData();
    var tpl = {
      app: 'WebLabel',
      appVersion: WL.app ? WL.app.version : '1.0.0',
      name: name,
      savedAt: new Date().toISOString(),
      doc: docData,
      thumbnail: thumbnailDataUrl(docData, 150, 120)
    };
    return WL.store.put(tpl).then(function () {
      WL.toast('已保存模板「' + name + '」', 'ok');
      TPL.loadList();
      return true;
    }).catch(function (e) {
      WL.toast('保存失败：' + e.message, 'err');
      return false;
    });
  };

  TPL.saveAs = function () {
    var suggestion = currentName();
    if (/^(未命名|Untitled)/.test(suggestion)) {
      var d = new Date();
      suggestion = '标签模板 ' + (d.getMonth() + 1) + '-' + d.getDate() + ' ' +
        String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
    }
    return WL.ui.prompt({
      title: '另存为模板',
      label: '模板名称',
      value: suggestion,
      hint: '同名模板将被覆盖。模板保存在本机浏览器中，可用「导出 JSON」备份。'
    }).then(function (name) {
      if (!name) return false;
      return TPL.saveTo(name).then(function (ok) {
        if (ok) {
          ED.doc.name = name;
          U.$('#doc-name').value = name;
          ED.dirty = false;
          if (WL.app) { WL.app.setDirty(false); WL.app.setSaved(); }
        }
        return ok;
      });
    });
  };

  /* ---------------- 读取 ---------------- */
  TPL.load = function (name) {
    if (ED.dirty) {
      WL.ui.confirm({
        title: '载入模板',
        text: '当前设计还有未保存的修改，载入模板会覆盖它。',
        okText: '放弃修改并载入'
      }).then(function (ok) { if (ok) doLoad(name); });
      return;
    }
    doLoad(name);
  };

  function doLoad(name) {
    WL.store.get(name).then(function (tpl) {
      if (!tpl) { WL.toast('模板不存在', 'err'); return; }
      TPL.applyTemplate(tpl, name);
    }).catch(function (e) {
      WL.toast('模板读取失败：' + e.message, 'err');
    });
  }

  function applyTemplate(tpl, name) {
    var doc = tpl.doc || tpl;
    doc.name = name || tpl.name || doc.name;
    ED.load(doc);
    ED.previewIndex = doc.previewIndex || 0;
    U.$('#doc-name').value = doc.name || '未命名模板';
    ED.dirty = false;
    if (WL.app) { WL.app.setDirty(false); WL.app.setSaved(); }
    WL.toast('已载入模板「' + doc.name + '」', 'ok');
    if (WL.panels) WL.panels.refreshAll();
    setTimeout(function () { WL.canvas.fit(); }, 60);
  }
  TPL.applyTemplate = applyTemplate;

  /* ---------------- 删除 / 重命名 ---------------- */
  TPL.remove = function (name) {
    WL.ui.confirm({
      title: '删除模板',
      text: '确定删除模板「' + name + '」吗？此操作不可撤销。',
      okText: '删除',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      WL.store.remove(name).then(function () {
        WL.toast('已删除模板「' + name + '」', 'ok');
        TPL.loadList();
      }).catch(function (e) { WL.toast('删除失败：' + e.message, 'err'); });
    });
  };

  TPL.rename = function (oldName) {
    WL.ui.prompt({
      title: '重命名模板',
      label: '新名称',
      value: oldName
    }).then(function (name) {
      if (!name || name === oldName) return;
      WL.store.get(name).then(function (exist) {
        if (exist) { WL.toast('目标名称已存在', 'err'); return; }
        WL.store.rename(oldName, name).then(function () {
          if (ED.doc.name === oldName) {
            ED.doc.name = name;
            U.$('#doc-name').value = name;
          }
          WL.toast('已重命名', 'ok');
          TPL.loadList();
        }).catch(function (e) { WL.toast('重命名失败：' + e.message, 'err'); });
      });
    });
  };

  /* ---------------- 打开模板对话框 ---------------- */
  TPL.openDialog = function () {
    var listWrap = mk('div', { class: 'tpl-list', style: 'max-height:52vh;overflow:auto' });
    var body = mk('div', {}, [listWrap]);

    if (!mine.length) {
      listWrap.appendChild(mk('div', { class: 'empty-hint', text: '还没有保存的模板' }));
    }
    mine.forEach(function (t) {
      var thumb = mk('div', { class: 'tpl-thumb' });
      if (t.thumbnail) thumb.appendChild(mk('img', { src: t.thumbnail, style: 'max-width:100%;max-height:100%' }));
      var row = mk('button', {
        class: 'tpl-item',
        on: { click: function () { api.close(); TPL.load(t.name); } }
      }, [
        thumb,
        mk('div', { class: 'tpl-info' }, [
          mk('div', { class: 'tpl-name', text: t.name }),
          mk('div', { class: 'tpl-desc', text: (t.paper || '') + ' · ' + t.count + ' 元素 · ' +
            (t.savedAt || '').replace('T', ' ').slice(0, 16) })
        ])
      ]);
      listWrap.appendChild(row);
    });

    var api = WL.ui.dialog({
      title: '打开模板',
      body: body,
      width: 'wide',
      buttons: [
        { text: '导入文件…', onClick: function () { TPL.importDialog(); } },
        { text: '关闭' }
      ]
    });
  };

  /* ---------------- 导入 / 导出 ---------------- */
  function safeFilename(s) {
    return String(s || 'template').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 60);
  }

  TPL.exportCurrent = function () {
    var tpl = {
      app: 'WebLabel',
      appVersion: WL.app ? WL.app.version : '1.0.0',
      name: currentName(),
      savedAt: new Date().toISOString(),
      doc: ED.docData()
    };
    var blob = new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json;charset=utf-8' });
    U.downloadBlob(blob, safeFilename(tpl.name) + '.weblabel.json');
    WL.toast('已导出模板文件', 'ok');
  };

  TPL.exportName = function (name) {
    WL.store.get(name).then(function (tpl) {
      if (!tpl) { WL.toast('导出失败：模板不存在', 'err'); return; }
      var blob = new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json;charset=utf-8' });
      U.downloadBlob(blob, safeFilename(name) + '.weblabel.json');
      WL.toast('已导出「' + name + '」', 'ok');
    });
  };

  /** 一次性导出全部模板（备份用） */
  TPL.exportAll = function () {
    WL.store.list().then(function (rows) {
      if (!rows.length) { WL.toast('还没有模板可导出', 'err'); return; }
      var payload = {
        app: 'WebLabel',
        kind: 'backup',
        exportedAt: new Date().toISOString(),
        count: rows.length,
        templates: rows,
        // 数据表一起备份，换电脑能连数据一起带走
        data: (WL.data && WL.data.hasData()) ? {
          headers: WL.data.state.headers,
          rows: WL.data.state.rows,
          name: WL.data.state.name
        } : null
      };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      var d = new Date();
      U.downloadBlob(blob, 'WebLabel备份_' + d.getFullYear() +
        String(d.getMonth() + 1).padStart(2, '0') +
        String(d.getDate()).padStart(2, '0') + '.weblabel.json');
      WL.toast('已导出 ' + rows.length + ' 个模板', 'ok');
    });
  };

  TPL.importDialog = function () {
    var input = mk('input', { type: 'file', accept: '.json,application/json', multiple: true, style: 'display:none' });
    var zone = mk('div', {
      class: 'dropzone',
      html: '<div style="font-size:13px;font-weight:600;margin-bottom:4px">点击选择或拖入模板文件</div>' +
        '<div style="font-size:11.5px">支持 WebLabel 导出的 .json，可多选（含整个备份文件）</div>'
    });
    var info = mk('div', { class: 'hint', style: 'display:none' });
    var wrap = mk('div', {}, [zone, input, info]);
    var files = [];

    zone.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () { handleFiles(input.files); });
    zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('drag'); });
    zone.addEventListener('dragleave', function () { zone.classList.remove('drag'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault(); zone.classList.remove('drag');
      handleFiles(e.dataTransfer.files);
    });

    function handleFiles(list) {
      files = Array.prototype.slice.call(list || []);
      info.style.display = 'block';
      info.textContent = files.length
        ? ('已选择：' + files.map(function (f) { return f.name; }).join('、'))
        : '';
    }

    WL.ui.dialog({
      title: '导入模板',
      body: wrap,
      width: 'narrow',
      buttons: [
        { text: '取消' },
        {
          text: '导入', class: 'primary',
          onClick: function (body, api) {
            if (!files.length) { WL.toast('请先选择文件', 'err'); return true; }
            importFiles(files).then(function (ok) { if (ok) api.close(); });
            return true;
          }
        }
      ]
    });
  };

  function importFiles(files) {
    var parsed = [];
    return Promise.all(files.map(function (f) {
      return U.readFile(f, 'text').then(function (text) {
        var data = JSON.parse(text);
        // 备份包里的数据表也一并恢复
        if (data && data.data && data.data.headers && data.data.headers.length) {
          try {
            WL.data.setTable({
              headers: data.data.headers,
              rows: data.data.rows || []
            }, data.data.name || '导入数据');
            WL.toast('已恢复备份中的数据表（' + (data.data.rows || []).length + ' 行）', 'ok');
            if (WL.canvas) WL.canvas.renderNow();
          } catch (e) { console.warn('恢复数据表失败', e); }
        }
        // 兼容：单模板 / 数组 / 整个备份
        var list = data && data.templates ? data.templates
          : Array.isArray(data) ? data : [data];
        list.forEach(function (t) {
          if (!t) return;
          if (t.doc) parsed.push(t);
          else if (t.elements) parsed.push({ name: t.name || f.name, doc: t });
        });
      }).catch(function (e) {
        WL.toast('文件「' + f.name + '」解析失败：' + e.message, 'err');
      });
    })).then(function () {
      if (!parsed.length) return false;
      var saved = 0, renamed = [];
      var chain = Promise.resolve();
      parsed.forEach(function (t) {
        chain = chain.then(function () {
          var base = (t.name || (t.doc && t.doc.name) || '导入模板').trim() || '导入模板';
          var name = base, n = 2;
          return (function tryPut() {
            return WL.store.get(name).then(function (exist) {
              if (exist) {
                name = base + ' (' + n++ + ')';
                return tryPut();
              }
              t.name = name;
              if (t.doc) t.doc.name = name;
              t.savedAt = new Date().toISOString();
              return WL.store.put(t).then(function () {
                saved++;
                if (name !== base) renamed.push(name);
              });
            });
          })();
        });
      });
      return chain.then(function () {
        WL.toast('已导入 ' + saved + ' 个模板' +
          (renamed.length ? '（' + renamed.length + ' 个重名已自动改名）' : ''), 'ok');
        TPL.loadList();
        return true;
      });
    });
  }

  /* ---------------- 新建 ---------------- */
  TPL.newFrom = function (doc) {
    ED.load(doc);
    ED.dirty = false;
    U.$('#doc-name').value = doc.name || '未命名模板';
    if (WL.app) { WL.app.setDirty(false); WL.app.setSaved(); }
    if (WL.panels) WL.panels.refreshAll();
    setTimeout(function () { WL.canvas.fit(); }, 50);
  };

  TPL.newBlank = function () {
    var paperName = (U.$('#paper-select') && U.$('#paper-select').value) || '100 × 80';
    TPL.newFrom(WL.builtins.blank(paperName));
    WL.toast('已新建空白模板');
  };

  TPL.newDialog = function () {
    var groups = {};
    WL.paper.list.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });
    var select = mk('select', { class: 'select' });
    WL.paper.groups.forEach(function (g) {
      var og = mk('optgroup', { label: g.name });
      (groups[g.id] || []).forEach(function (p) {
        og.appendChild(mk('option', {
          value: p.name, text: p.name + '（' + p.width + ' × ' + p.height + ' mm）'
        }));
      });
      select.appendChild(og);
    });
    select.value = '100 × 80';

    var direction = 'landscape';
    var dir = mk('div', { class: 'seg' });
    [['landscape', '横向'], ['portrait', '纵向']].forEach(function (o) {
      var b = mk('button', { text: o[1], class: o[0] === direction ? 'active' : '' });
      b.addEventListener('click', function () {
        direction = o[0];
        dir.querySelectorAll('button').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
      });
      dir.appendChild(b);
    });

    var startWith = mk('select', { class: 'select' }, [
      mk('option', { value: '', text: '空白标签' })
    ]);
    WL.builtins.list.forEach(function (b) {
      startWith.appendChild(mk('option', { value: b.id, text: b.name + '（' + b.desc + '）' }));
    });

    var body = mk('div', {}, [
      mk('div', { class: 'field wide' }, [mk('label', { text: '纸张大小' }), select]),
      mk('div', { class: 'field wide' }, [mk('label', { text: '方向' }), dir]),
      mk('div', { class: 'field wide' }, [mk('label', { text: '起始内容' }), startWith]),
      mk('div', { class: 'hint', text: '纸张大小可在右侧「页面」面板中随时修改。' })
    ]);

    WL.ui.dialog({
      title: '新建标签',
      body: body,
      width: 'narrow',
      buttons: [
        { text: '取消' },
        {
          text: '创建', class: 'primary',
          onClick: function () {
            var preset = WL.paper.find(select.value);
            var doc = WL.builtins.blank(preset.name, direction);
            doc.label.width = WL.paper.orient(preset, direction).width;
            doc.label.height = WL.paper.orient(preset, direction).height;
            if (startWith.value) {
              var base = WL.builtins.create(startWith.value);
              doc.elements = base.elements;
              doc.variables = base.variables;
              doc.name = '未命名模板';
            }
            TPL.newFrom(doc);
            WL.toast('已新建「' + preset.name + '」标签');
          }
        }
      ]
    });
  };
})(window.WL = window.WL || {});
