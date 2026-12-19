/* ==========================================================================
   WebLabel · 本地存储（IndexedDB，纯浏览器，无需服务器）
   ==========================================================================
   纯 file:// 环境下 fetch / XHR 被浏览器禁用，所以模板存在 IndexedDB 里。
   IndexedDB 的好处：容量按磁盘剩余空间算（几百 MB 没问题），
   比 localStorage 的 5MB 宽松得多，缩略图也能一起存。
   ========================================================================== */
(function (WL) {
  'use strict';

  var DB_NAME = 'WebLabel';
  var DB_VERSION = 2;
  var STORE = 'templates';
  var LOG_STORE = 'printlog';
  var dbPromise = null;
  var memoryFallback = null;   // IndexedDB 完全不可用时的内存兜底
  var logMemory = [];          // 打印记录的内存兜底

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('浏览器不支持 IndexedDB')); return; }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); }
      catch (e) { reject(e); return; }

      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var os = db.createObjectStore(STORE, { keyPath: 'name' });
          os.createIndex('savedAt', 'savedAt');
        }
        // v2：新增打印记录表
        if (!db.objectStoreNames.contains(LOG_STORE)) {
          var ls = db.createObjectStore(LOG_STORE, { keyPath: 'id' });
          ls.createIndex('at', 'at');
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 打开失败')); };
      req.onblocked = function () { reject(new Error('IndexedDB 被其它标签页占用，请关闭其它 WebLabel 页面')); };
    }).catch(function (e) {
      console.warn('IndexedDB 不可用，改用内存存储：', e);
      memoryFallback = memoryFallback || {};
      return null;
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return openDB().then(function (db) {
      if (!db) return fn(null);            // 内存兜底
      return new Promise(function (resolve, reject) {
        var t, store;
        try {
          t = db.transaction(STORE, mode);
          store = t.objectStore(STORE);
        } catch (e) { reject(e); return; }
        var out;
        try { out = fn(store); } catch (e) { reject(e); return; }
        t.oncomplete = function () { resolve(out); };
        t.onerror = function () { reject(t.error || new Error('存储操作失败')); };
        t.onabort = function () { reject(t.error || new Error('存储操作被中止')); };
      });
    });
  }

  /* 打印记录表的事务封装（和模板表分开，避免串用） */
  function logTx(mode, fn) {
    return openDB().then(function (db) {
      if (!db) return fn(null);            // 内存兜底
      return new Promise(function (resolve, reject) {
        var t, store;
        try {
          t = db.transaction(LOG_STORE, mode);
          store = t.objectStore(LOG_STORE);
        } catch (e) { reject(e); return; }
        var out;
        try { out = fn(store); } catch (e) { reject(e); return; }
        t.oncomplete = function () { resolve(out); };
        t.onerror = function () { reject(t.error || new Error('打印记录操作失败')); };
        t.onabort = function () { reject(t.error || new Error('打印记录操作被中止')); };
      });
    });
  }

  /* ---------------- 公共接口 ---------------- */

  /** 列出全部模板（按保存时间倒序，不含草稿） */
  function list() {
    return openDB().then(function (db) {
      if (!db) {
        return Object.keys(memoryFallback || {}).map(function (k) {
          return memoryFallback[k];
        });
      }
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readonly');
        var req = t.objectStore(STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    }).then(function (rows) {
      // 草稿不是用户模板，不进入列表/备份
      rows = rows.filter(function (r) { return !r.draft && r.name !== '__draft__'; });
      rows.sort(function (a, b) {
        return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
      });
      return rows;
    });
  }

  /** 读单个模板 */
  function get(name) {
    return openDB().then(function (db) {
      if (!db) return (memoryFallback || {})[name] || null;
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readonly');
        var req = t.objectStore(STORE).get(name);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  /** 写入（同名覆盖） */
  function put(tpl) {
    tpl.savedAt = tpl.savedAt || new Date().toISOString();
    return openDB().then(function (db) {
      if (!db) {
        memoryFallback = memoryFallback || {};
        memoryFallback[tpl.name] = tpl;
        return true;
      }
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).put(tpl);
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }

  /** 删除 */
  function remove(name) {
    return openDB().then(function (db) {
      if (!db) { delete (memoryFallback || {})[name]; return true; }
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).delete(name);
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }

  /** 重命名 */
  function rename(oldName, newName) {
    return get(oldName).then(function (tpl) {
      if (!tpl) throw new Error('模板不存在');
      tpl.name = newName;
      tpl.savedAt = new Date().toISOString();
      return put(tpl).then(function () { return remove(oldName); });
    });
  }

  /** 已用容量估算（字节） */
  function usage() {
    return list().then(function (rows) {
      var bytes = 0;
      rows.forEach(function (r) {
        try { bytes += JSON.stringify(r).length * 2; } catch (e) { }
      });
      return { count: rows.length, bytes: bytes };
    });
  }

  /** 申请持久化存储（避免浏览器清理数据时删掉模板） */
  function requestPersist() {
    if (navigator.storage && navigator.storage.persist) {
      return navigator.storage.persist().catch(function () { return false; });
    }
    return Promise.resolve(false);
  }

  function estimateQuota() {
    if (navigator.storage && navigator.storage.estimate) {
      return navigator.storage.estimate().catch(function () { return null; });
    }
    return Promise.resolve(null);
  }

  /* ---------------- 草稿（自动恢复上次设计） ---------------- */
  var DRAFT_KEY = '__draft__';
  var DATA_KEY = '__data__';

  function saveDraft(docData) {
    return openDB().then(function (db) {
      if (!db) { memoryFallback = memoryFallback || {}; memoryFallback[DRAFT_KEY] = docData; return; }
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).put({
          name: DRAFT_KEY, savedAt: new Date().toISOString(),
          doc: docData, draft: true
        });
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }

  function getDraft() {
    return get(DRAFT_KEY);
  }

  function clearDraft() {
    return remove(DRAFT_KEY);
  }

  /* ---------------- 数据表（独立持久化，换模板不丢） ---------------- */
  function saveData(state) {
    var payload = {
      headers: state.headers || [],
      rows: state.rows || [],
      name: state.name || '数据表',
      selectedRows: state.selectedRows || [],
      pastedAt: state.pastedAt || null
    };
    return openDB().then(function (db) {
      if (!db) {
        memoryFallback = memoryFallback || {};
        memoryFallback[DATA_KEY] = payload;
        return;
      }
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).put({
          name: DATA_KEY, savedAt: new Date().toISOString(),
          data: payload, draft: true
        });
        t.oncomplete = function () { resolve(); };
        t.onerror = function () { reject(t.error); };
      });
    }).catch(function () { });
  }

  function getData() {
    return get(DATA_KEY).then(function (rec) {
      if (!rec) return null;
      return rec.data || null;
    }).catch(function () { return null; });
  }

  function clearData() {
    return remove(DATA_KEY).catch(function () { });
  }

  /* ---------------- 打印记录（历史，可回读并重新编辑） ---------------- */
  var LOG_LIMIT = 80;

  /**
   * 追加一条打印记录
   * @param {object} rec {id?, at?, name, docSnapshot, dataSnapshot, labelCount,
   *                      pageCount, rowsUsed, thumbnail, mode, printer}
   */
  function savePrintLog(rec) {
    var now = new Date();
    var row = Object.assign({
      mode: 'browser', printer: '', rowsUsed: 0, pageCount: 1, labelCount: 1
    }, rec || {});
    row.id = row.id || ('log_' + now.getTime() + '_' + Math.random().toString(36).slice(2, 7));
    row.at = row.at || now.toISOString();
    return logTx('readwrite', function (store) {
      if (!store) {
        logMemory.unshift(row);
        if (logMemory.length > LOG_LIMIT) logMemory.length = LOG_LIMIT;
        return row;
      }
      store.put(row);
      return row;
    }).then(function (row) {
      trimPrintLog();
      return row;
    }).catch(function (e) {
      console.warn('打印记录保存失败：', e);
      return null;
    });
  }

  /** 只保留最近 LOG_LIMIT 条 */
  function trimPrintLog() {
    return listPrintLog().then(function (rows) {
      if (rows.length <= LOG_LIMIT) return;
      var extra = rows.slice(LOG_LIMIT);
      logTx('readwrite', function (store) {
        if (!store) {
          logMemory = logMemory.slice(0, LOG_LIMIT);
          return;
        }
        extra.forEach(function (r) { store.delete(r.id); });
      }).catch(function () { });
    }).catch(function () { });
  }

  /** 列出打印记录（最新在前） */
  function listPrintLog() {
    return openDB().then(function (db) {
      if (!db) return logMemory.slice();
      return new Promise(function (resolve, reject) {
        var t = db.transaction(LOG_STORE, 'readonly');
        var req = t.objectStore(LOG_STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    }).then(function (rows) {
      rows.sort(function (a, b) {
        return String(b.at || '').localeCompare(String(a.at || ''));
      });
      return rows;
    }).catch(function () { return logMemory.slice(); });
  }

  function getPrintLog(id) {
    return listPrintLog().then(function (rows) {
      for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
      return null;
    });
  }

  function removePrintLog(id) {
    return logTx('readwrite', function (store) {
      if (!store) {
        for (var i = logMemory.length - 1; i >= 0; i--) if (logMemory[i].id === id) logMemory.splice(i, 1);
        return true;
      }
      store.delete(id);
      return true;
    }).catch(function () { return false; });
  }

  function clearPrintLog() {
    return logTx('readwrite', function (store) {
      if (!store) { logMemory = []; return true; }
      store.clear();
      return true;
    }).catch(function () { return false; });
  }

  WL.store = {
    list: list,
    get: get,
    put: put,
    remove: remove,
    rename: rename,
    usage: usage,
    requestPersist: requestPersist,
    estimateQuota: estimateQuota,
    saveDraft: saveDraft,
    getDraft: getDraft,
    clearDraft: clearDraft,
    saveData: saveData,
    getData: getData,
    clearData: clearData,
    savePrintLog: savePrintLog,
    listPrintLog: listPrintLog,
    getPrintLog: getPrintLog,
    removePrintLog: removePrintLog,
    clearPrintLog: clearPrintLog,
    LOG_LIMIT: LOG_LIMIT,
    isMemoryFallback: function () { return !!memoryFallback; }
  };
})(window.WL = window.WL || {});
