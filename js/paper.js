/* ==========================================================================
   WebLabel · 纸张与标签规格
   ========================================================================== */
(function (WL) {
  'use strict';

  /** 内置纸型：[名称, 宽mm, 高mm, 分组] */
  var PRESETS = [
    // 办公纸张
    ['A4', 210, 297, 'office'],
    ['A5', 148, 210, 'office'],
    ['A6', 105, 148, 'office'],
    ['A7', 74, 105, 'office'],
    ['A3', 297, 420, 'office'],
    ['B5', 176, 250, 'office'],
    ['Letter', 215.9, 279.4, 'office'],
    ['Legal', 215.9, 355.6, 'office'],
    // 快递面单
    ['100 × 150 面单', 100, 150, 'parcel'],
    ['100 × 180 面单', 100, 180, 'parcel'],
    ['100 × 100 方标', 100, 100, 'parcel'],
    ['76 × 130 面单', 76, 130, 'parcel'],
    // 商品 / 仓储标签
    ['100 × 80', 100, 80, 'label'],
    ['100 × 70', 100, 70, 'label'],
    ['90 × 60', 90, 60, 'label'],
    ['80 × 60', 80, 60, 'label'],
    ['76 × 52', 76, 52, 'label'],
    ['70 × 50', 70, 50, 'label'],
    ['60 × 40', 60, 40, 'label'],
    ['50 × 40', 50, 40, 'label'],
    ['50 × 30', 50, 30, 'label'],
    ['40 × 30', 40, 30, 'label'],
    ['40 × 20', 40, 20, 'label'],
    ['30 × 20', 30, 20, 'label'],
    ['25 × 15', 25, 15, 'label'],
    // 货架价格条
    ['货架 60 × 25', 60, 25, 'shelf'],
    ['货架 50 × 25', 50, 25, 'shelf'],
    ['货架 75 × 30', 75, 30, 'shelf'],
    ['价格牌 100 × 45', 100, 45, 'shelf'],
    // 服装吊牌
    ['吊牌 50 × 90', 50, 90, 'hangtag'],
    ['吊牌 40 × 70', 40, 70, 'hangtag'],
    ['吊牌 60 × 100', 60, 100, 'hangtag']
  ];

  var GROUPS = [
    { id: 'office', name: '办公纸张' },
    { id: 'parcel', name: '快递面单' },
    { id: 'label', name: '商品 / 仓储标签' },
    { id: 'shelf', name: '货架价格条' },
    { id: 'hangtag', name: '服装吊牌' }
  ];

  var LIST = PRESETS.map(function (p) {
    return { name: p[0], width: p[1], height: p[2], group: p[3] };
  });

  function findByName(name) {
    if (!name) return null;
    // 1) 精确匹配
    for (var i = 0; i < LIST.length; i++) if (LIST[i].name === name) return LIST[i];
    // 2) 忽略空格后匹配（"100 × 80" vs "100×80"）
    var norm = String(name).replace(/\s+/g, '');
    for (var j = 0; j < LIST.length; j++) {
      if (LIST[j].name.replace(/\s+/g, '') === norm) return LIST[j];
    }
    // 3) 从名称里解析出尺寸（如 "100 × 150"），按尺寸匹配
    var m = norm.match(/(\d+(?:\.\d+)?)[×xX*](\d+(?:\.\d+)?)/);
    if (m) {
      var w = parseFloat(m[1]), h = parseFloat(m[2]);
      var hit = match(w, h);
      if (hit !== '自定义') return findByName(hit);
    }
    // 4) 名称包含关系（"100 × 150" <- "100 × 150 面单"）
    for (var k = 0; k < LIST.length; k++) {
      var pn = LIST[k].name.replace(/\s+/g, '');
      if (pn.indexOf(norm) === 0 || norm.indexOf(pn) === 0) return LIST[k];
    }
    return null;
  }

  /** 按宽高找最接近预设（用于显示） */
  function match(w, h) {
    var eps = 0.6;
    for (var i = 0; i < LIST.length; i++) {
      var p = LIST[i];
      if ((Math.abs(p.width - w) < eps && Math.abs(p.height - h) < eps) ||
        (Math.abs(p.width - h) < eps && Math.abs(p.height - w) < eps)) {
        return p.name;
      }
    }
    return '自定义';
  }

  /** 纸张方向的“物理尺寸”：portrait 时短边为宽 */
  function orient(size, direction) {
    var w = size.width, h = size.height;
    if (direction === 'landscape') {
      return { width: Math.max(w, h), height: Math.min(w, h) };
    }
    return { width: Math.min(w, h), height: Math.max(w, h) };
  }

  /** 推荐比例：判断该预设更适合横向还是纵向 */
  function defaultDirection(preset) {
    return preset.width > preset.height ? 'landscape' : 'portrait';
  }

  WL.paper = {
    list: LIST,
    groups: GROUPS,
    find: findByName,
    match: match,
    orient: orient,
    defaultDirection: defaultDirection
  };
})(window.WL = window.WL || {});
