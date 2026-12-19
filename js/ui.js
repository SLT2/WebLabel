/* ==========================================================================
   WebLabel · 通用 UI 组件（提示 / 对话框 / 菜单 / 表单控件）
   ========================================================================== */
(function (WL) {
  'use strict';
  var U = WL.util, mk = U.mk;

  var UI = WL.ui = {};

  /* ---------------- Toast ---------------- */
  UI.toast = function (msg, type, ms) {
    var wrap = U.$('#toast-wrap');
    if (!wrap) { console.log('[toast]', msg); return; }
    var t = mk('div', { class: 'toast' + (type ? ' ' + type : ''), text: msg });
    wrap.appendChild(t);
    var life = ms || (type === 'err' ? 4200 : 2200);
    setTimeout(function () {
      t.style.transition = 'opacity .22s, transform .22s';
      t.style.opacity = '0';
      t.style.transform = 'translateY(-6px)';
      setTimeout(function () { t.remove(); }, 240);
    }, life);
  };
  UI.toastErr = function (m) { UI.toast(m, 'err'); };
  UI.toastOk = function (m) { UI.toast(m, 'ok'); };

  /* 顶层提示别名（editor.js 里会调用） */
  WL.toast = UI.toast;

  /* ---------------- Dialog ---------------- */
  var openDialogs = [];

  /**
   * UI.dialog({title, body, buttons, width, onClose, className})
   * 返回 {close, el}
   */
  UI.dialog = function (opts) {
    opts = opts || {};
    var mask = mk('div', { class: 'modal-mask' });
    var modal = mk('div', { class: 'modal ' + (opts.width === 'wide' ? 'wide' :
      opts.width === 'narrow' ? 'narrow' : '') + (opts.className ? ' ' + opts.className : '') });
    var head = mk('div', { class: 'modal-head' }, [
      opts.icon ? mk('span', { html: opts.icon, style: 'display:grid;place-items:center;color:var(--accent)' }) : null,
      mk('div', { class: 'modal-title', text: opts.title || '' })
    ]);
    var closeBtn = mk('button', {
      class: 'icon-btn', title: '关闭', html:
        '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
    });
    head.appendChild(closeBtn);

    var body = mk('div', { class: 'modal-body' });
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);

    modal.appendChild(head);
    modal.appendChild(body);

    var foot = null;
    if (opts.buttons && opts.buttons.length) {
      foot = mk('div', { class: 'modal-foot' });
      opts.buttons.forEach(function (b) {
        var btn = mk('button', {
          class: 'btn ' + (b.class || (b.primary ? 'primary' : '')),
          text: b.text,
          disabled: !!b.disabled,
          on: {
            click: function () {
              if (b.onClick) {
                var keep = b.onClick(body, api);
                if (keep === true) return;
              }
              if (b.close !== false) api.close();
            }
          }
        });
        if (b.id) btn.id = b.id;
        foot.appendChild(btn);
      });
      modal.appendChild(foot);
    }

    mask.appendChild(modal);
    document.body.appendChild(mask);

    var api = {
      el: modal,
      body: body,
      foot: foot,
      close: function () {
        var i = openDialogs.indexOf(api);
        if (i >= 0) openDialogs.splice(i, 1);
        mask.remove();
        if (opts.onClose) opts.onClose();
      }
    };
    openDialogs.push(api);
    closeBtn.addEventListener('click', api.close);
    mask.addEventListener('mousedown', function (e) {
      if (e.target === mask && opts.maskClose !== false) api.close();
    });
    if (opts.maskClose === false) mask.removeEventListener('mousedown', null);

    setTimeout(function () {
      var focus = modal.querySelector('[autofocus]') ||
        modal.querySelector('input,textarea,select');
      if (focus) { focus.focus(); if (focus.select) try { focus.select(); } catch (e) {} }
    }, 40);
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape' && openDialogs.length && openDialogs[openDialogs.length - 1] === api) {
        api.close();
        document.removeEventListener('keydown', esc);
      }
    });
    return api;
  };

  /** 确认框 */
  UI.confirm = function (opts) {
    opts = typeof opts === 'string' ? { text: opts } : (opts || {});
    return new Promise(function (resolve) {
      var text = mk('div', { style: 'font-size:13px;line-height:1.7;color:var(--ink-2)', text: opts.text || '' });
      var extra = opts.extra;
      var body = mk('div', {}, [text, extra || null]);
      UI.dialog({
        title: opts.title || '确认',
        body: body,
        width: 'narrow',
        buttons: [
          { text: opts.cancelText || '取消', onClick: function () { resolve(false); } },
          {
            text: opts.okText || '确定',
            class: opts.danger ? 'primary danger' : 'primary',
            onClick: function () { resolve(true); }
          }
        ],
        onClose: function () { resolve(false); }
      });
    });
  };

  /** 输入框 */
  UI.prompt = function (opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var input = mk('input', {
        class: 'input', value: opts.value || '', placeholder: opts.placeholder || '',
        autofocus: true
      });
      var body = mk('div', {}, [
        opts.label ? mk('div', { style: 'font-size:12px;color:var(--ink-2);margin-bottom:6px', text: opts.label }) : null,
        input,
        opts.hint ? mk('div', { class: 'hint', text: opts.hint }) : null
      ]);
      var settled = false;
      function ok() {
        settled = true;
        resolve(input.value.trim());
      }
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); ok(); api.close(); }
      });
      var api = UI.dialog({
        title: opts.title || '输入',
        body: body,
        width: 'narrow',
        buttons: [
          { text: '取消', onClick: function () { settled = true; resolve(null); } },
          { text: opts.okText || '确定', class: 'primary', onClick: ok }
        ],
        onClose: function () { if (!settled) resolve(null); }
      });
    });
  };

  UI.closeTop = function () {
    if (openDialogs.length) openDialogs[openDialogs.length - 1].close();
  };

  /* ---------------- 下拉菜单 ---------------- */
  UI.menu = function (items, opts) {
    opts = opts || {};
    var existing = document.querySelector('.menu');
    if (existing) existing.remove();
    var menu = mk('div', { class: 'menu' });
    items.forEach(function (it) {
      if (!it) return;
      if (it.type === 'sep') { menu.appendChild(mk('div', { class: 'menu-sep' })); return; }
      var row = mk('div', {
        class: 'menu-item' + (it.disabled ? ' disabled' : ''),
        on: {
          click: function () {
            if (it.disabled) return;
            menu.remove();
            if (it.onClick) it.onClick();
          }
        }
      }, [
        mk('span', { class: 'ico', html: it.icon || '' }),
        mk('span', { text: it.label }),
        it.kbd ? mk('span', { class: 'kbd', text: it.kbd }) : null
      ]);
      menu.appendChild(row);
    });
    document.body.appendChild(menu);
    var x = opts.x || 100, y = opts.y || 100;
    var r = menu.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 8) x = window.innerWidth - r.width - 8;
    if (y + r.height > window.innerHeight - 8) y = Math.max(8, y - r.height);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';

    setTimeout(function () {
      document.addEventListener('mousedown', function close(e) {
        if (!menu.contains(e.target)) {
          menu.remove();
          document.removeEventListener('mousedown', close);
        }
      });
    }, 0);
    return menu;
  };

  /* ---------------- 表单控件工厂 ---------------- */
  var controls = UI.controls = {};

  controls.field = function (label, node, opts) {
    opts = opts || {};
    return mk('div', { class: 'field' + (opts.wide ? ' wide' : '') }, [
      label ? mk('label', { text: label }) : null,
      node
    ]);
  };

  controls.number = function (opts) {
    opts = opts || {};
    var input = mk('input', {
      class: 'input num', type: 'number',
      value: opts.value, min: opts.min, max: opts.max,
      step: opts.step === undefined ? 0.5 : opts.step,
      disabled: !!opts.disabled
    });
    var wrap = mk('div', { class: 'num-wrap' + (opts.unit ? ' has-unit' : '') + (opts.steps === false ? '' : ' has-steps') }, [input]);
    var stepBtns = mk('div', { class: 'step-btns' }, [
      mk('button', { html: '▲', on: { click: function () { bump(1); } } }),
      mk('button', { html: '▼', on: { click: function () { bump(-1); } } })
    ]);
    wrap.appendChild(stepBtns);
    if (opts.unit) wrap.appendChild(mk('span', { class: 'unit', text: opts.unit }));

    function bump(dir) {
      var step = opts.step === undefined ? 0.5 : opts.step;
      var v = parseFloat(input.value || 0) + step * dir * (opts.bigStep || 1);
      if (opts.min !== undefined) v = Math.max(opts.min, v);
      if (opts.max !== undefined) v = Math.min(opts.max, v);
      input.value = U.round(v, 3);
      fire();
    }
    function fire() {
      if (opts.onInput) opts.onInput(parseFloat(input.value));
    }
    input.addEventListener('input', fire);
    input.addEventListener('change', function () {
      // 只在确实越界时才夹紧，且把夹紧后的值写回输入框（避免显示与实际不一致）
      var v = parseFloat(input.value);
      if (isNaN(v)) { input.value = opts.value; return; }
      var clamped = v;
      if (opts.min !== undefined && v < opts.min) clamped = opts.min;
      if (opts.max !== undefined && v > opts.max) clamped = opts.max;
      if (clamped !== v) input.value = U.round(clamped, 3);
      fire();
    });
    input.addEventListener('blur', function () {
      if (input.value === '' && opts.value !== undefined) input.value = opts.value;
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); }
      if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); }
    });
    wrap.setValue = function (v) {
      if (document.activeElement === input) return;
      input.value = U.round(v, 3);
    };
    wrap.input = input;
    return wrap;
  };

  controls.text = function (opts) {
    opts = opts || {};
    var input = mk('input', {
      class: 'input', type: opts.type || 'text',
      value: opts.value === undefined || opts.value === null ? '' : opts.value,
      placeholder: opts.placeholder || '',
      maxlength: opts.maxLength
    });
    input.addEventListener('input', function () { if (opts.onInput) opts.onInput(input.value); });
    input.setValue = function (v) { input.value = v; };
    return input;
  };

  controls.textarea = function (opts) {
    opts = opts || {};
    var ta = mk('textarea', {
      class: 'input', rows: opts.rows || 3,
      value: opts.value === undefined ? '' : opts.value,
      placeholder: opts.placeholder || ''
    });
    ta.addEventListener('input', function () { if (opts.onInput) opts.onInput(ta.value); });
    ta.setValue = function (v) { ta.value = v; };
    return ta;
  };

  controls.select = function (opts) {
    opts = opts || {};
    var sel = mk('select', { class: 'select' });
    (opts.options || []).forEach(function (o) {
      var value = typeof o === 'string' ? o : o.value;
      var label = typeof o === 'string' ? o : o.label;
      sel.appendChild(mk('option', { value: value, text: label }));
    });
    if (opts.value !== undefined) sel.value = opts.value;
    sel.addEventListener('change', function () { if (opts.onInput) opts.onInput(sel.value); });
    sel.setValue = function (v) { sel.value = v; };
    return sel;
  };

  controls.color = function (opts) {
    opts = opts || {};
    var isTrans = opts.value === 'transparent' || !opts.value;
    var swatch = mk('div', { class: 'color-swatch' }, [
      mk('div', {
        class: 'fill', style: { background: isTrans ? 'transparent' : opts.value }
      }),
      isTrans ? mk('div', { class: 'trans' }) : null,
      mk('input', { type: 'color', value: isTrans ? (opts.fallback || '#111111') : opts.value })
    ]);
    var hex = mk('input', {
      class: 'input color-hex', value: isTrans ? '透明' : opts.value, spellcheck: false
    });
    var wrap = mk('div', { class: 'color-field' }, [swatch]);
    if (opts.allowTransparent) {
      var transToggle = mk('button', {
        class: 'btn icon sm', title: '透明',
        html: '<svg class="i sm" viewBox="0 0 24 24"><path d="M4 4l16 16"/><rect x="4" y="4" width="16" height="16" rx="2"/></svg>'
      });
      wrap.appendChild(transToggle);
      transToggle.addEventListener('click', function () {
        setValue('transparent');
        if (opts.onInput) opts.onInput('transparent');
      });
    }
    wrap.appendChild(hex);
    var picker = swatch.querySelector('input');
    var fill = swatch.querySelector('.fill');
    var transMark = swatch.querySelector('.trans');

    function setValue(v, fire) {
      var t = (v === 'transparent' || !v);
      fill.style.background = t ? 'transparent' : v;
      if (t && !transMark) {
        transMark = mk('div', { class: 'trans' });
        swatch.insertBefore(transMark, picker);
      } else if (!t && transMark) { transMark.remove(); transMark = null; }
      hex.value = t ? '透明' : v;
      if (!t) picker.value = v;
      if (fire !== false && opts.onInput) opts.onInput(t ? 'transparent' : v);
    }
    picker.addEventListener('input', function () { setValue(picker.value); });
    hex.addEventListener('change', function () {
      var v = hex.value.trim();
      if (/^transparent$|^透明$|^none$/i.test(v)) { setValue('transparent'); return; }
      if (/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) {
        if (v[0] !== '#') v = '#' + v;
        setValue(v);
      } else {
        hex.value = fill.style.background === 'transparent' ? '透明' : opts.value;
      }
    });
    wrap.setValue = function (v) { setValue(v, false); };
    wrap.input = hex;
    return wrap;
  };

  controls.segmented = function (opts) {
    var seg = mk('div', { class: 'seg' });
    var value = opts.value;
    var buttons = [];
    (opts.options || []).forEach(function (o) {
      var b = mk('button', {
        title: o.title || o.label || '',
        html: o.icon ? o.icon : null,
        text: o.icon ? null : o.label,
        class: o.value === value ? 'active' : '',
        on: {
          click: function () {
            value = o.value;
            buttons.forEach(function (x) { x.classList.toggle('active', x.dataset.val === String(o.value)); });
            if (opts.onInput) opts.onInput(o.value);
          }
        }
      });
      b.dataset.val = String(o.value);
      buttons.push(b);
      seg.appendChild(b);
    });
    seg.setValue = function (v) {
      value = v;
      buttons.forEach(function (x) { x.classList.toggle('active', x.dataset.val === String(v)); });
    };
    return seg;
  };

  controls.switch = function (opts) {
    var input = mk('input', { type: 'checkbox', checked: !!opts.value });
    var wrap = mk('div', { class: 'toggle-row' }, [
      mk('span', { text: opts.label || '' }),
      mk('label', { class: 'switch' }, [input, mk('span', { class: 'track' }), mk('span', { class: 'thumb' })])
    ]);
    input.addEventListener('change', function () { if (opts.onInput) opts.onInput(input.checked); });
    wrap.setValue = function (v) { input.checked = !!v; };
    wrap.input = input;
    return wrap;
  };

  controls.range = function (opts) {
    var input = mk('input', { type: 'range', min: opts.min || 0, max: opts.max || 100, step: opts.step || 1, value: opts.value || 0 });
    var val = mk('span', { class: 'range-val', text: (opts.format ? opts.format(opts.value) : opts.value) });
    var row = mk('div', { class: 'range-row' }, [input, val]);
    input.addEventListener('input', function () {
      val.textContent = opts.format ? opts.format(parseFloat(input.value)) : input.value;
      if (opts.onInput) opts.onInput(parseFloat(input.value));
    });
    row.setValue = function (v) {
      input.value = v;
      val.textContent = opts.format ? opts.format(v) : v;
    };
    return row;
  };

  controls.inputGroup = function (children) {
    return mk('div', { class: 'input-group' }, children);
  };

  controls.section = function (title, children, actions) {
    return mk('div', { class: 'prop-section' }, [
      mk('div', { class: 'prop-head' }, [
        mk('span', { text: title }),
        actions ? mk('span', { class: 'actions' }, actions) : null
      ]),
      mk('div', {}, children)
    ]);
  };

  UI.flash = function (node, cls) {
    node.classList.add(cls || 'flash');
    setTimeout(function () { node.classList.remove(cls || 'flash'); }, 600);
  };
})(window.WL = window.WL || {});
