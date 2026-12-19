/* ==========================================================================
   WebLabel · 工具函数
   ========================================================================== */
(function (WL) {
  'use strict';

  var MM_PX = 96 / 25.4;          // 1 mm = 3.7795 CSS px（96 dpi）

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /** 创建 DOM 节点；props 支持 class/text/html/style/attrs/data/on */
  function mk(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined) return;
        if (k === 'class' || k === 'className') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'style') {
          if (typeof v === 'string') node.style.cssText = v;
          else Object.keys(v).forEach(function (sk) { node.style.setProperty(sk, v[sk]); });
        } else if (k === 'attrs') {
          Object.keys(v).forEach(function (ak) {
            if (v[ak] !== null && v[ak] !== undefined) node.setAttribute(ak, v[ak]);
          });
        } else if (k === 'data') {
          Object.keys(v).forEach(function (dk) { node.dataset[dk] = v[dk]; });
        } else if (k === 'on') {
          Object.keys(v).forEach(function (ek) { node.addEventListener(ek, v[ek]); });
        } else if (k.indexOf('data-') === 0) {
          // data-r / data-c 这类连字符属性必须走 dataset
          node.dataset[k.slice(5).replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); })] = v;
        } else if (typeof v === 'boolean' || k === 'contenteditable' || k === 'spellcheck' ||
                   k === 'autofocus' || k === 'draggable' || k === 'readonly' || k === 'disabled') {
          // 布尔 / 枚举型 HTML 属性：设为 false 就移除，否则写属性值
          if (v === false || v === 'false') node.removeAttribute(k);
          else node.setAttribute(k, v === true ? '' : String(v));
        } else if (k in node) {
          node[k] = v;
        } else {
          // 兜底：当作 HTML 属性写入，避免静默丢失
          node.setAttribute(k, v);
        }
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function uid(prefix) {
    return (prefix || 'el') + '_' + Math.random().toString(36).slice(2, 8) +
      Date.now().toString(36).slice(-3);
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function round(v, digits) {
    var p = Math.pow(10, digits === undefined ? 2 : digits);
    return Math.round(v * p) / p;
  }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function debounce(fn, wait) {
    var t = null;
    function wrapped() {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait || 120);
    }
    wrapped.cancel = function () { clearTimeout(t); };
    return wrapped;
  }

  function escapeHtml(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtNum(v, digits) {
    if (v === null || v === undefined || isNaN(v)) return '0';
    var d = digits === undefined ? 2 : digits;
    var s = Number(v).toFixed(d);
    if (d > 0) s = s.replace(/\.?0+$/, '');
    return s;
  }

  function mm2px(mm, zoom) { return mm * MM_PX * (zoom || 1); }
  function px2mm(px, zoom) { return px / MM_PX / (zoom || 1); }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = mk('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 400);
  }

  function readFile(file, as) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      if (as === 'dataurl') fr.readAsDataURL(file);
      else if (as === 'arraybuffer') fr.readAsArrayBuffer(file);
      else fr.readAsText(file, 'utf-8');
    });
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = mk('textarea', { style: 'position:fixed;left:-9999px;top:0' });
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); resolve(); } catch (e) { reject(e); }
      ta.remove();
    });
  }

  function isMac() { return /Mac|iPhone|iPad/.test(navigator.platform); }
  function modKey() { return isMac() ? '⌘' : 'Ctrl'; }

  /** 千分位 */
  function comma(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /** mm 数值格式化（去掉多余小数） */
  function mmStr(v) { return fmtNum(v, 2) + ' mm'; }

  WL.util = {
    MM_PX: MM_PX, $: $, $$: $$, mk: mk, uid: uid, clamp: clamp, round: round,
    clone: clone, debounce: debounce, escapeHtml: escapeHtml, fmtNum: fmtNum,
    mm2px: mm2px, px2mm: px2mm, downloadBlob: downloadBlob, readFile: readFile,
    copyToClipboard: copyToClipboard, isMac: isMac, modKey: modKey,
    comma: comma, mmStr: mmStr
  };
})(window.WL = window.WL || {});
