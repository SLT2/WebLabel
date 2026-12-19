/* ==========================================================================
   WebLabel · 公式引擎（类 Excel）
   ==========================================================================
   用法：在变量值里以 = 开头写公式，例如
       = 单价 * 数量
       = CONCAT("NO-", TEXT(序号,"000"))
       = IF(库存>0, "有货", "缺货")
       = ROUND(单价*1.13, 2)
       = TODAY()
       = 单价 & " 元"

   支持：
     · 四则运算 + - * / ^ 、括号、百分比 %
     · 比较运算 = == <> != > >= < <=
     · 文本连接：& 与 CONCAT()
     · 字符串：单/双引号，"a""b" 转义
     · 函数：IF/AND/OR/NOT/ABS/ROUND/ROUNDUP/ROUNDDOWN/INT/MOD/MAX/MIN/SUM/
             LEN/LEFT/RIGHT/MID/TRIM/UPPER/LOWER/CONCAT/TEXT/FIXED/
             TODAY/NOW/YEAR/MONTH/DAY/HOUR/MINUTE/SECOND/UUID/PAD
     · 引用同模板的其它变量（变量名可直接写，或用方括号）
     · 单元格式引用：本张标签的「第 n 个元素」的文本 → 用 ELEM(n) 不常用，主要用变量引用
   ========================================================================== */
(function (WL) {
  'use strict';

  /* ---------------- 词法分析 ---------------- */
  var T = {
    NUM: 'num', STR: 'str', ID: 'id', OP: 'op',
    LP: '(', RP: ')', COMMA: ',', END: 'end'
  };

  function tokenize(src) {
    var i = 0, out = [];
    var n = src.length;
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }

      /* 数字：123 / 1.5 / .5 / 1e3 */
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        var m = /^[0-9]*\.?[0-9]+([eE][+-]?[0-9]+)?/.exec(src.slice(i));
        if (m) {
          out.push({ t: T.NUM, v: parseFloat(m[0]) });
          i += m[0].length;
          continue;
        }
      }

      /* 字符串：单引号或双引号，内部同种引号写两遍转义 */
      if (c === '"' || c === "'") {
        var q = c, buf = '';
        i++;
        while (i < n) {
          if (src[i] === q) {
            if (src[i + 1] === q) { buf += q; i += 2; continue; }
            i++; break;
          }
          buf += src[i++];
        }
        out.push({ t: T.STR, v: buf });
        continue;
      }

      /* 标识符：字母/下划线/中文开头，可含数字。支持点号（如 数据.单价） */
      if (/[A-Za-z_\u4e00-\u9fa5]/.test(c)) {
        var m2 = /^[A-Za-z_\u4e00-\u9fa5][A-Za-z0-9_\u4e00-\u9fa5.]*/.exec(src.slice(i));
        out.push({ t: T.ID, v: m2[0] });
        i += m2[0].length;
        continue;
      }

      /* 方括号引用：[变量名] */
      if (c === '[') {
        var close = src.indexOf(']', i);
        if (close < 0) throw new Error('方括号没有闭合');
        out.push({ t: T.ID, v: src.slice(i + 1, close).trim(), bracket: true });
        i = close + 1;
        continue;
      }

      /* 运算符 */
      var two = src.slice(i, i + 2);
      if (two === '<=' || two === '>=' || two === '<>' || two === '!=' || two === '==') {
        out.push({ t: T.OP, v: two });
        i += 2;
        continue;
      }
      if ('+-*/^&=<>%'.indexOf(c) >= 0) {
        out.push({ t: T.OP, v: c });
        i++;
        continue;
      }
      if (c === '(') { out.push({ t: T.LP }); i++; continue; }
      if (c === ')') { out.push({ t: T.RP }); i++; continue; }
      if (c === ',') { out.push({ t: T.COMMA }); i++; continue; }

      throw new Error('无法识别的字符「' + c + '」');
    }
    out.push({ t: T.END });
    return out;
  }

  /* ---------------- 语法分析（递归下降） ---------------- */
  function Parser(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }
  Parser.prototype.peek = function () { return this.tokens[this.pos]; };
  Parser.prototype.next = function () { return this.tokens[this.pos++]; };
  Parser.prototype.expect = function (type) {
    var t = this.next();
    if (t.t !== type) throw new Error('语法错误：期望 ' + type + '，得到 ' + (t.v || t.t));
    return t;
  };

  /* 优先级（低 → 高）：比较 &lt; &amp; &lt; 加减 &lt; 乘除取余 &lt; 乘方 &lt; 一元 */
  Parser.prototype.parse = function () {
    var node = this.parseCompare();
    if (this.peek().t !== T.END) {
      throw new Error('公式末尾有多余内容：' + (this.peek().v || this.peek().t));
    }
    return node;
  };

  Parser.prototype.parseCompare = function () {
    var left = this.parseConcat();
    var ops = ['=', '==', '<>', '!=', '<', '>', '<=', '>='];
    while (this.peek().t === T.OP && ops.indexOf(this.peek().v) >= 0) {
      var op = this.next().v;
      var right = this.parseConcat();
      left = { type: 'bin', op: op, left: left, right: right };
    }
    return left;
  };

  Parser.prototype.parseConcat = function () {
    var left = this.parseAdd();
    while (this.peek().t === T.OP && this.peek().v === '&') {
      this.next();
      left = { type: 'bin', op: '&', left: left, right: this.parseAdd() };
    }
    return left;
  };

  Parser.prototype.parseAdd = function () {
    var left = this.parseMul();
    while (this.peek().t === T.OP && (this.peek().v === '+' || this.peek().v === '-')) {
      var op = this.next().v;
      left = { type: 'bin', op: op, left: left, right: this.parseMul() };
    }
    return left;
  };

  Parser.prototype.parseMul = function () {
    var left = this.parsePow();
    while (this.peek().t === T.OP &&
      (this.peek().v === '*' || this.peek().v === '/' || this.peek().v === '%')) {
      var op = this.next().v;
      left = { type: 'bin', op: op, left: left, right: this.parsePow() };
    }
    return left;
  };

  Parser.prototype.parsePow = function () {
    var left = this.parseUnary();
    if (this.peek().t === T.OP && this.peek().v === '^') {
      this.next();
      return { type: 'bin', op: '^', left: left, right: this.parsePow() };
    }
    return left;
  };

  Parser.prototype.parseUnary = function () {
    if (this.peek().t === T.OP && (this.peek().v === '-' || this.peek().v === '+')) {
      var op = this.next().v;
      return { type: 'unary', op: op, arg: this.parseUnary() };
    }
    return this.parsePrimary();
  };

  Parser.prototype.parsePrimary = function () {
    var t = this.peek();

    if (t.t === T.NUM) { this.next(); return { type: 'num', v: t.v }; }
    if (t.t === T.STR) { this.next(); return { type: 'str', v: t.v }; }

    if (t.t === T.LP) {
      this.next();
      var inner = this.parseCompare();
      this.expect(T.RP);
      return inner;
    }

    if (t.t === T.ID) {
      this.next();
      var name = t.v;
      // 函数调用
      if (this.peek().t === T.LP) {
        this.next();
        var args = [];
        if (this.peek().t !== T.RP) {
          args.push(this.parseCompare());
          while (this.peek().t === T.COMMA) {
            this.next();
            args.push(this.parseCompare());
          }
        }
        this.expect(T.RP);
        return { type: 'call', name: name.toUpperCase(), args: args, raw: name };
      }
      // 普通标识符：可能是 TRUE/FALSE，也可能是别的变量，也可能是命名常量
      return { type: 'ref', name: name };
    }

    throw new Error('语法错误：意外的 ' + (t.v || t.t));
  };

  /* ---------------- 求值 ---------------- */
  function toNum(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v === null || v === undefined) return 0;
    var s = String(v).trim();
    if (s === '') return 0;
    // 去掉千分位与货币符号
    s = s.replace(/[,，\s￥¥$]/g, '');
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }

  function toStr(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return fmtNumAuto(v);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  }

  function fmtNumAuto(n) {
    if (!isFinite(n)) return String(n);
    if (Number.isInteger(n)) return String(n);
    // 消除浮点误差：11.299999999999999 → 11.3
    var r = Math.round(n * 1e10) / 1e10;
    if (Number.isInteger(r)) return String(r);
    // 去掉因二进制表示产生的多余尾数（最多保留 10 位有效小数）
    var s = r.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  function pad(n, w, ch) {
    ch = ch === undefined ? '0' : ch;
    var s = String(n);
    while (s.length < w) s = ch + s;
    return s;
  }

  function fmtDate(d, fmt) {
    var map = {
      YYYY: d.getFullYear(),
      YY: String(d.getFullYear()).slice(-2),
      MM: pad(d.getMonth() + 1, 2),
      M: d.getMonth() + 1,
      DD: pad(d.getDate(), 2),
      D: d.getDate(),
      HH: pad(d.getHours(), 2),
      H: d.getHours(),
      mm: pad(d.getMinutes(), 2),
      SS: pad(d.getSeconds(), 2)
    };
    return String(fmt).replace(/YYYY|YY|MM|DD|HH|mm|SS|M|D|H/g, function (k) {
      return map[k] !== undefined ? map[k] : k;
    });
  }

  var FUNCS = {
    /* 逻辑 */
    IF: function (c, a, b) { return c ? a : b; },
    AND: function () {
      for (var i = 0; i < arguments.length; i++) if (!arguments[i]) return false;
      return true;
    },
    OR: function () {
      for (var i = 0; i < arguments.length; i++) if (arguments[i]) return true;
      return false;
    },
    NOT: function (a) { return !a; },
    IFS: function () {
      for (var i = 0; i + 1 < arguments.length; i += 2) {
        if (arguments[i]) return arguments[i + 1];
      }
      return arguments.length % 2 ? arguments[arguments.length - 1] : '';
    },
    /* 数学 */
    ABS: function (a) { return Math.abs(toNum(a)); },
    ROUND: function (a, d) {
      var n = toNum(a), k = d === undefined ? 0 : toNum(d);
      var p = Math.pow(10, k);
      return Math.round(n * p + (n < 0 ? -1e-11 : 1e-11)) / p;
    },
    ROUNDUP: function (a, d) {
      var n = toNum(a), k = d === undefined ? 0 : toNum(d), p = Math.pow(10, k);
      return Math.ceil(n * p - 1e-11) / p;
    },
    ROUNDDOWN: function (a, d) {
      var n = toNum(a), k = d === undefined ? 0 : toNum(d), p = Math.pow(10, k);
      return Math.floor(n * p + 1e-11) / p;
    },
    INT: function (a) { return Math.floor(toNum(a)); },
    MOD: function (a, b) {
      var x = toNum(a), y = toNum(b);
      if (y === 0) return 0;
      return x - y * Math.floor(x / y);
    },
    MAX: function () {
      var v = Array.prototype.slice.call(arguments).map(toNum);
      return v.length ? Math.max.apply(null, v) : 0;
    },
    MIN: function () {
      var v = Array.prototype.slice.call(arguments).map(toNum);
      return v.length ? Math.min.apply(null, v) : 0;
    },
    SUM: function () {
      return Array.prototype.slice.call(arguments).reduce(function (s, x) { return s + toNum(x); }, 0);
    },
    /* 文本 */
    LEN: function (a) { return toStr(a).length; },
    LEFT: function (a, n) { return toStr(a).slice(0, n === undefined ? 1 : toNum(n)); },
    RIGHT: function (a, n) {
      var s = toStr(a), k = n === undefined ? 1 : toNum(n);
      return k <= 0 ? '' : s.slice(-k);
    },
    MID: function (a, start, n) {
      var s = toStr(a), st = Math.max(1, toNum(start)), len = n === undefined ? 1 : toNum(n);
      return s.substr(st - 1, len);
    },
    TRIM: function (a) { return toStr(a).trim(); },
    UPPER: function (a) { return toStr(a).toUpperCase(); },
    LOWER: function (a) { return toStr(a).toLowerCase(); },
    CONCAT: function () {
      return Array.prototype.slice.call(arguments).map(toStr).join('');
    },
    CONCATENATE: function () {
      return Array.prototype.slice.call(arguments).map(toStr).join('');
    },
    TEXT: function (a, fmt) {
      var s = toStr(fmt);
      if (!s) return toStr(a);
      // TEXT(1234.5, "0000.00") 这类数字格式
      if (/^[0#,\s.]+$/.test(s)) {
        var n = toNum(a);
        var decimals = (s.split('.')[1] || '').replace(/[^0#]/g, '').length;
        var intPart = (s.split('.')[0] || '');
        var useGroup = intPart.indexOf(',') >= 0;
        var outNum = n.toFixed(decimals);
        if (useGroup) {
          var parts = outNum.split('.');
          parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          outNum = parts.join('.');
        }
        return outNum;
      }
      // TEXT(日期, "YYYY-MM-DD")
      return fmtDate(new Date(toNum(a) || a), s);
    },
    FIXED: function (a, d) {
      return Number(toNum(a)).toFixed(d === undefined ? 2 : toNum(d));
    },
    PAD: function (a, n, ch) { return pad(toStr(a), n === undefined ? 2 : toNum(n), ch); },
    /* 日期时间 */
    TODAY: function () { return fmtDate(new Date(), 'YYYY-MM-DD'); },
    NOW: function () { return fmtDate(new Date(), 'YYYY-MM-DD HH:mm'); },
    YEAR: function (a) { return a ? new Date(toNum(a) || a).getFullYear() : new Date().getFullYear(); },
    MONTH: function (a) { return a ? new Date(toNum(a) || a).getMonth() + 1 : new Date().getMonth() + 1; },
    DAY: function (a) { return a ? new Date(toNum(a) || a).getDate() : new Date().getDate(); },
    HOUR: function (a) { return a ? new Date(toNum(a) || a).getHours() : new Date().getHours(); },
    MINUTE: function (a) { return a ? new Date(toNum(a) || a).getMinutes() : new Date().getMinutes(); },
    SECOND: function (a) { return a ? new Date(toNum(a) || a).getSeconds() : new Date().getSeconds(); },
    /* 其它 */
    UUID: function () { return Math.random().toString(36).slice(2, 8).toUpperCase(); },
    IFERROR: function (a, b) { return (a === '' || a === null || a === undefined) ? b : a; }
  };

  /* ---------------- 求值器 ---------------- */
  /**
   * @param ast 语法树
   * @param ctx {vars:{}, resolveVar(name)->any, date:Date, labelNo:number}
   */
  function evaluate(node, ctx) {
    switch (node.type) {
      case 'num': return node.v;
      case 'str': return node.v;

      case 'ref': {
        var name = node.name;
        var upper = name.toUpperCase();
        if (upper === 'TRUE') return true;
        if (upper === 'FALSE') return false;
        if (upper === 'PI') return Math.PI;
        if (upper === 'NULL' || upper === 'EMPTY') return '';
        var v = ctx.resolveVar ? ctx.resolveVar(name) : undefined;
        if (v === undefined) {
          var vars = ctx.vars || {};
          if (Object.prototype.hasOwnProperty.call(vars, name)) v = vars[name];
        }
        if (v === undefined) throw new Error('未定义的变量「' + name + '」');
        return v;
      }

      case 'unary': {
        var a = evaluate(node.arg, ctx);
        return node.op === '-' ? -toNum(a) : toNum(a);
      }

      case 'bin': {
        var l = evaluate(node.left, ctx);
        var r = evaluate(node.right, ctx);
        switch (node.op) {
          case '+': return toNum(l) + toNum(r);
          case '-': return toNum(l) - toNum(r);
          case '*': return toNum(l) * toNum(r);
          case '/':
            if (toNum(r) === 0) throw new Error('除数为 0');
            return toNum(l) / toNum(r);
          case '%': return toNum(l) % toNum(r);
          case '^': return Math.pow(toNum(l), toNum(r));
          case '&': return toStr(l) + toStr(r);
          case '=':
          case '==': return looseEqual(l, r);
          case '<>':
          case '!=': return !looseEqual(l, r);
          case '<': return toNum(l) < toNum(r);
          case '>': return toNum(l) > toNum(r);
          case '<=': return toNum(l) <= toNum(r);
          case '>=': return toNum(l) >= toNum(r);
        }
        throw new Error('未知运算符 ' + node.op);
      }

      case 'call': {
        var fn = FUNCS[node.name];
        if (!fn) throw new Error('未知函数「' + node.name + '」');
        var args = node.args.map(function (x) { return evaluate(x, ctx); });
        return fn.apply(null, args);
      }
    }
    throw new Error('无法求值的节点');
  }

  function looseEqual(a, b) {
    if (a === b) return true;
    if (a === null || a === undefined) a = '';
    if (b === null || b === undefined) b = '';
    var na = Number(a), nb = Number(b);
    if (!isNaN(na) && !isNaN(nb) && String(a).trim() !== '' && String(b).trim() !== '') {
      return na === nb;
    }
    return String(a) === String(b);
  }

  /* ---------------- 对外接口 ---------------- */
  var cache = new Map();

  /**
   * 计算一个变量值。以 = 开头才当公式，否则原样返回。
   * @param {string} value
   * @param {object} ctx {vars, resolveVar, date, labelNo, depth}
   */
  function evalValue(value, ctx) {
    if (typeof value !== 'string') return value;
    var s = value.trim();
    if (!s || s[0] !== '=') return value;
    var result = evalFormula(s.slice(1), ctx || {});
    // 消除浮点尾数：11.299999999999999 → 11.3（只在最外层归一化，不影响中间运算）
    if (typeof result === 'number' && isFinite(result)) {
      result = Math.round(result * 1e10) / 1e10;
    }
    return result;
  }

  function evalFormula(expr, ctx) {
    ctx = ctx || {};
    var depth = ctx.depth || 0;
    if (depth > 12) throw new Error('公式循环引用（超过 12 层）');
    var key = expr + '\u0000' + (ctx.labelNo || 0) + '\u0000' + depth;
    if (cache.has(key)) { /* 不缓存，避免日期/序号变化导致结果过期 */ }

    var ast;
    try {
      ast = new Parser(tokenize(expr)).parse();
    } catch (e) {
      throw new Error(e.message);
    }
    var localCtx = Object.assign({}, ctx, { depth: depth + 1 });
    return evaluate(ast, localCtx);
  }

  /** 供变量上下文调用：解析变量名 → 值（可能又是公式） */
  function makeResolver(vars, ctx) {
    // 记录本次求值链上已展开的变量，用于检测循环引用
    var stack = ctx.__stack || [];
    // 严格模式下不能用 arguments.callee，用具名函数自引用
    function resolveVar(name) {
      if (Object.prototype.hasOwnProperty.call(vars, name)) {
        if (stack.indexOf(name) >= 0) {
          throw new Error('公式循环引用：' + stack.concat([name]).join(' → '));
        }
        if (stack.length > 20) {
          throw new Error('公式嵌套层数过多');
        }
        var innerCtx = Object.assign({}, ctx, {
          vars: vars,
          depth: (ctx.depth || 0) + 1
        });
        innerCtx.__stack = stack.concat([name]);
        innerCtx.resolveVar = makeResolver(vars, innerCtx);
        return evalValue(vars[name], innerCtx);
      }
      // 内置动态值
      var d = ctx.date || new Date();
      var ln = ctx.labelNo || 1;
      switch (String(name).toUpperCase()) {
        case 'SEQ': case '序号': return ln;
        case 'COUNT': return ln;
        case 'DATE': case '日期': return fmtDate(d, 'YYYY-MM-DD');
        case 'TIME': case '时间': return fmtDate(d, 'HH:mm');
        case 'DATETIME': return fmtDate(d, 'YYYY-MM-DD HH:mm');
        case 'YEAR': case '年': return d.getFullYear();
        case 'MONTH': case '月': return d.getMonth() + 1;
        case 'DAY': case '日': return d.getDate();
      }
      return undefined;
    }
    return resolveVar;
  }

  /** 校验公式，返回 {ok, error, preview} */
  function check(expr) {
    try {
      var ast = new Parser(tokenize(String(expr))).parse();
      return { ok: true, error: null };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  WL.formula = {
    evaluate: evalFormula,
    evalValue: evalValue,
    makeResolver: makeResolver,
    check: check,
    functions: Object.keys(FUNCS).sort(),
    fmtDate: fmtDate,
    toNum: toNum,
    toStr: toStr
  };
})(window.WL = window.WL || {});
