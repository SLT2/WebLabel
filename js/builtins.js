/* ==========================================================================
   WebLabel · 内置模板库
   ========================================================================== */
(function (WL) {
  'use strict';

  var D = WL.doc, U = WL.util;
  var seq = 0;

  function el(type, props) {
    seq++;
    var base = D.elementDefaults(type);
    var o = Object.assign({}, base, props);
    o.id = 'b' + seq + '_' + Math.random().toString(36).slice(2, 6);
    return o;
  }

  function baseDoc(name, paperName, direction, layout) {
    var size = WL.paper.find(paperName);
    if (!size) {
      console.warn('未知纸型 "' + paperName + '"，回退到 100 × 80');
      size = WL.paper.find('100 × 80');
    }
    var doc = D.newDoc({ size: size, direction: direction, name: name });
    doc.layout = layout || 'single';
    doc.label.width = WL.paper.orient(size, direction).width;
    doc.label.height = WL.paper.orient(size, direction).height;
    return doc;
  }

  /* ---------------------------------------------------------------- */
  /* 1 · 商品价签 100 × 80                                             */
  /* ---------------------------------------------------------------- */
  function priceTag() {
    var d = baseDoc('商品价签', '100 × 80', 'landscape');
    d.elements = [
      el('text', { x: 6, y: 5, w: 60, h: 7, text: '{{company}} · 生鲜区', fontSize: 4.2, color: '#555555', letterSpacing: 0.2 }),
      el('line', { x: 6, y: 12.5, w: 88, h: 0, stroke: '#e0e0e0', strokeWidth: 0.3 }),
      el('text', { x: 6, y: 14, w: 88, h: 12, text: '有机胡萝卜 500g', fontSize: 9.5, weight: 'bold', color: '#111111' }),
      el('text', { x: 6, y: 26.5, w: 88, h: 6, text: '产地：山东寿光　规格：500g / 袋', fontSize: 3.4, color: '#777777' }),
      el('text', { x: 5, y: 35, w: 9, h: 16, text: '¥', fontSize: 12, weight: 'bold', color: '#d0021b', align: 'left', valign: 'bottom' }),
      el('text', { x: 13, y: 33, w: 48, h: 19, text: '9.90', fontSize: 27, weight: 'bold', color: '#d0021b', align: 'left', valign: 'bottom' }),
      el('text', { x: 61, y: 42, w: 20, h: 9, text: '/ 袋', fontSize: 5, color: '#777777', valign: 'bottom' }),
      el('barcode', { x: 8, y: 59, w: 56, h: 16, text: '6901234567892', format: 'CODE128', textSize: 3, narrow: 2 }),
      el('qr', { x: 71, y: 57, w: 22, h: 22, text: 'https://shop.example.com/item/10086', ecLevel: 'M' })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 2 · 快递面单 100 × 150                                            */
  /* ---------------------------------------------------------------- */
  function waybill() {
    var d = baseDoc('快递面单', '100 × 150', 'portrait');
    d.elements = [
      el('text', { x: 8, y: 5, w: 50, h: 9, text: '{{company}}', fontSize: 6, weight: 'bold', color: '#111111' }),
      el('text', { x: 60, y: 6, w: 32, h: 6, text: '标准快递', fontSize: 3.4, color: '#888888', align: 'right' }),
      el('barcode', { x: 8, y: 16, w: 84, h: 22, text: 'SF1234567890123', format: 'CODE128', textSize: 3.4, showText: true }),
      el('line', { x: 8, y: 42, w: 84, h: 0, stroke: '#111111', strokeWidth: 0.5 }),
      el('text', { x: 8, y: 45, w: 84, h: 8, text: '收件人：张三　　电话：138 0000 0000', fontSize: 4.4, weight: 'bold' }),
      el('text', { x: 8, y: 53, w: 84, h: 13, text: '广东省深圳市南山区科技园科技路 1 号 A 座 1801 室', fontSize: 3.6, wrap: true, lineHeight: 1.5, color: '#333333' }),
      el('text', { x: 8, y: 67, w: 84, h: 6, text: '寄件人：李四　　电话：139 0000 0000', fontSize: 3.4, color: '#555555' }),
      el('line', { x: 8, y: 74, w: 84, h: 0, stroke: '#cccccc', strokeWidth: 0.3 }),
      el('rect', { x: 8, y: 78, w: 84, h: 26, stroke: '#dddddd', strokeWidth: 0.3, radius: 1.5, dash: 'dashed' }),
      el('text', { x: 11, y: 81, w: 78, h: 21, text: '物品：服饰配件 × 2\n重量：0.8 kg　　件数：1 件\n共计：¥ 268.00　运费：¥ 12.00', fontSize: 3.2, color: '#444444', wrap: true, lineHeight: 1.6 }),
      el('qr', { x: 64, y: 106, w: 26, h: 26, text: 'ORD202610280001', ecLevel: 'M' }),
      el('text', { x: 8, y: 108, w: 54, h: 5, text: '订单号：ORD202610280001', fontSize: 3, color: '#333333' }),
      el('text', { x: 8, y: 114, w: 54, h: 5, text: '打印时间：{{datetime}}', fontSize: 2.8, color: '#777777' }),
      el('text', { x: 8, y: 134, w: 84, h: 7, text: '签收人：________________　　日期：________', fontSize: 3, color: '#555555' })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 3 · 仓储货位 70 × 50                                              */
  /* ---------------------------------------------------------------- */
  function binLabel() {
    var d = baseDoc('仓储货位标签', '70 × 50', 'landscape');
    d.elements = [
      el('text', { x: 5, y: 3.5, w: 62, h: 5, text: 'WAREHOUSE · 货位', fontSize: 2.8, color: '#888888', letterSpacing: 0.6 }),
      el('text', { x: 4, y: 8, w: 62, h: 11, text: 'A-01-02-03', fontSize: 10.5, weight: 'bold', color: '#111111', letterSpacing: 0.4 }),
      el('line', { x: 5, y: 20, w: 60, h: 0, stroke: '#dddddd', strokeWidth: 0.3 }),
      el('barcode', { x: 5, y: 22, w: 44, h: 18, text: 'A010203', format: 'CODE128', textSize: 2.6, showText: true }),
      el('qr', { x: 52, y: 22, w: 14, h: 14, text: 'A-01-02-03', ecLevel: 'L', quiet: 1 }),
      el('text', { x: 5, y: 42, w: 44, h: 5, text: '库存 128 件', fontSize: 2.6, color: '#666666' }),
      el('text', { x: 52, y: 37.5, w: 14, h: 4, text: 'C区', fontSize: 2.6, color: '#666666', align: 'center' })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 4 · 服装吊牌 50 × 90                                              */
  /* ---------------------------------------------------------------- */
  function hangTag() {
    var d = baseDoc('服装吊牌', '吊牌 50 × 90', 'portrait');
    d.elements = [
      el('text', { x: 4, y: 6, w: 42, h: 7, text: '{{company}}', fontSize: 4.4, weight: 'bold', align: 'center', letterSpacing: 1.2, color: '#111111' }),
      el('line', { x: 12, y: 14.5, w: 26, h: 0, stroke: '#999999', strokeWidth: 0.3 }),
      el('text', { x: 4, y: 18, w: 42, h: 12, text: '纯棉圆领 T 恤', fontSize: 6.5, weight: 'bold', align: 'center', color: '#111111' }),
      el('text', { x: 4, y: 30, w: 42, h: 5, text: '100% 棉 · 四季款', fontSize: 2.8, color: '#777777', align: 'center' }),
      el('text', { x: 5, y: 38, w: 20, h: 4, text: '尺码', fontSize: 2.5, color: '#999999' }),
      el('text', { x: 5, y: 41.5, w: 20, h: 9, text: 'M', fontSize: 7.5, weight: 'bold', color: '#111111' }),
      el('text', { x: 25, y: 38, w: 20, h: 4, text: '颜色', fontSize: 2.5, color: '#999999' }),
      el('text', { x: 25, y: 41.5, w: 20, h: 9, text: '米白', fontSize: 4.2, color: '#111111' }),
      el('text', { x: 4, y: 53, w: 42, h: 11, text: '¥ 199.00', fontSize: 11, weight: 'bold', color: '#c00000', align: 'center', valign: 'middle' }),
      el('qr', { x: 17, y: 65, w: 16, h: 16, text: 'https://shop.example.com/item/1001', ecLevel: 'M', quiet: 1 }),
      el('text', { x: 5, y: 83, w: 40, h: 4, text: 'TM-2026-0001', fontSize: 2.4, color: '#888888', align: 'center', font: 'mono', letterSpacing: 0.4 })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 5 · 货架价格条 60 × 25                                            */
  /* ---------------------------------------------------------------- */
  function shelfStrip() {
    var d = baseDoc('货架价格条', '货架 60 × 25', 'landscape');
    // 60 × 25 mm 画幅：左半放品名与条码，右上角放价格，右下角放二维码
    d.elements = [
      el('text', { x: 2.5, y: 1.8, w: 30, h: 4.6, text: '农夫山泉 550ml', fontSize: 3.2, weight: 'bold', color: '#111111' }),
      el('text', { x: 2.5, y: 6.6, w: 30, h: 3.2, text: '24 瓶 / 箱 · 天然饮用水', fontSize: 2, color: '#888888' }),
      el('text', { x: 33, y: 1.5, w: 12, h: 3.6, text: '促销价', fontSize: 2, color: '#ffffff', align: 'center', bgColor: '#d0021b' }),
      el('text', { x: 33.5, y: 6.0, w: 3.6, h: 6.4, text: '¥', fontSize: 3.4, weight: 'bold', color: '#d0021b', valign: 'middle' }),
      el('text', { x: 37, y: 5.2, w: 18, h: 7.4, text: '2.00', fontSize: 7.4, weight: 'bold', color: '#d0021b', align: 'right', valign: 'middle' }),
      el('barcode', { x: 2.5, y: 12.2, w: 36, h: 9.6, text: '6921168509256', format: 'CODE128', textSize: 2, showText: true, narrow: 1.4 }),
      el('qr', { x: 45.5, y: 12.6, w: 11, h: 11, text: 'P6921168509256', ecLevel: 'L', quiet: 1 }),
      el('text', { x: 2.5, y: 22.2, w: 36, h: 2.2, text: '零售价 2.50 · 箱装更省', fontSize: 1.9, color: '#999999' })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 6 · 档案 / 图书标签 50 × 30                                       */
  /* ---------------------------------------------------------------- */
  function archiveLabel() {
    var d = baseDoc('档案标签', '50 × 30', 'landscape');
    d.elements = [
      el('rect', { x: 2, y: 2, w: 46, h: 26, stroke: '#111111', strokeWidth: 0.5, radius: 1.5 }),
      el('text', { x: 4, y: 4, w: 30, h: 4, text: '档案编号', fontSize: 2.4, color: '#999999', letterSpacing: 0.4 }),
      el('text', { x: 4, y: 7.5, w: 34, h: 8, text: 'DA-2026-0108', fontSize: 6, weight: 'bold', color: '#111111', font: 'mono' }),
      el('text', { x: 4, y: 16, w: 34, h: 4.5, text: '人事档案 · 2026 年度', fontSize: 2.5, color: '#666666' }),
      el('barcode', { x: 4, y: 20.5, w: 32, h: 7, text: 'DA-2026-0108', format: 'CODE128', textSize: 2, showText: false, narrow: 1.4 }),
      el('qr', { x: 37.5, y: 14.5, w: 11, h: 11, text: 'DA-2026-0108', ecLevel: 'L', quiet: 1 })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 7 · 设备资产标签 100 × 70                                         */
  /* ---------------------------------------------------------------- */
  function assetLabel() {
    var d = baseDoc('设备资产标签', '100 × 70', 'landscape');
    d.elements = [
      el('rect', { x: 3, y: 3, w: 94, h: 64, stroke: '#111111', strokeWidth: 0.6, radius: 2 }),
      el('rect', { x: 3, y: 3, w: 94, h: 10, fill: '#111111', radius: 2 }),
      el('text', { x: 6, y: 4.5, w: 60, h: 7, text: '固定资产 · ASSET', fontSize: 3.6, color: '#ffffff', weight: 'bold', letterSpacing: 0.8 }),
      el('text', { x: 62, y: 4.5, w: 32, h: 7, text: '2026', fontSize: 3.2, color: '#ffffff', align: 'right' }),
      el('qr', { x: 7, y: 17, w: 32, h: 32, text: 'ASSET-2026-000128', ecLevel: 'M' }),
      el('text', { x: 44, y: 16, w: 50, h: 7, text: '数控加工中心', fontSize: 5, weight: 'bold' }),
      el('text', { x: 44, y: 23.5, w: 50, h: 5, text: 'CNC-850A', fontSize: 3, color: '#777777', font: 'mono' }),
      el('line', { x: 44, y: 30, w: 48, h: 0, stroke: '#dddddd', strokeWidth: 0.3 }),
      el('text', { x: 44, y: 32, w: 50, h: 16, text: '使用部门：生产二部\n责任人：王师傅\n启用日期：2024-03-12', fontSize: 2.9, color: '#333333', wrap: true, lineHeight: 1.6 }),
      el('barcode', { x: 7, y: 52, w: 56, h: 12, text: 'ASSET-2026-000128', format: 'CODE128', textSize: 2.4, showText: true }),
      el('text', { x: 68, y: 55, w: 26, h: 8, text: '请勿撕毁\n扫码报修', fontSize: 2.6, color: '#888888', align: 'center', wrap: true, lineHeight: 1.5 })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 8 · 名片式标签 90 × 60                                            */
  /* ---------------------------------------------------------------- */
  function businessCard() {
    var d = baseDoc('名片式标签', '90 × 60', 'landscape');
    d.elements = [
      el('rect', { x: 2, y: 2, w: 86, h: 56, stroke: '#d8d8d8', strokeWidth: 0.3, radius: 2 }),
      el('rect', { x: 2, y: 2, w: 3, h: 56, fill: '#1f4e79', radius: 2 }),
      el('text', { x: 9, y: 7, w: 46, h: 6, text: '{{company}}', fontSize: 4, weight: 'bold', color: '#1f4e79', letterSpacing: 1 }),
      el('line', { x: 9, y: 14.5, w: 46, h: 0, stroke: '#cccccc', strokeWidth: 0.3 }),
      el('text', { x: 9, y: 17, w: 46, h: 9, text: '张 伟', fontSize: 7, weight: 'bold' }),
      el('text', { x: 9, y: 26.5, w: 46, h: 5, text: '销售经理 / Sales Manager', fontSize: 2.8, color: '#666666' }),
      el('text', { x: 9, y: 34, w: 46, h: 16, text: '手机：138 0000 0000\n邮箱：zhangwei@example.com\n地址：深圳市南山区科技园', fontSize: 2.5, color: '#333333', wrap: true, lineHeight: 1.7 }),
      el('text', { x: 9, y: 50, w: 46, h: 4, text: 'www.example.com', fontSize: 2.4, color: '#1f4e79' }),
      el('qr', { x: 61, y: 12, w: 22, h: 22, text: 'https://example.com/vcard/zhangwei', ecLevel: 'M', quiet: 1 })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 9 · 食品标签 60 × 40                                              */
  /* ---------------------------------------------------------------- */
  function foodLabel() {
    var d = baseDoc('食品标签', '60 × 40', 'landscape');
    d.elements = [
      el('text', { x: 4, y: 3, w: 40, h: 6, text: '每日坚果礼盒', fontSize: 4.2, weight: 'bold' }),
      el('text', { x: 4, y: 9.5, w: 34, h: 4, text: '混合果仁 · 净含量 750g', fontSize: 2.4, color: '#777777' }),
      el('line', { x: 4, y: 14.5, w: 52, h: 0, stroke: '#dddddd', strokeWidth: 0.3 }),
      el('text', { x: 4, y: 16, w: 30, h: 12, text: '生产日期\n{{date}}', fontSize: 2.6, color: '#333333', wrap: true, lineHeight: 1.7 }),
      el('text', { x: 30, y: 16, w: 26, h: 12, text: '保质期\n12 个月', fontSize: 2.6, color: '#333333', wrap: true, lineHeight: 1.7 }),
      el('barcode', { x: 4, y: 28, w: 34, h: 10, text: '6971234567890', format: 'CODE128', textSize: 2.2, showText: true }),
      el('qr', { x: 42, y: 24, w: 14, h: 14, text: 'https://example.com/p/6971234567890', ecLevel: 'L', quiet: 1 })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 10 · 收纳分类 50 × 30                                             */
  /* ---------------------------------------------------------------- */
  function storageTag() {
    var d = baseDoc('收纳分类标签', '50 × 30', 'landscape');
    d.elements = [
      el('rect', { x: 2, y: 2, w: 46, h: 26, stroke: '#222222', strokeWidth: 0.4, radius: 2, dash: 'dashed' }),
      el('text', { x: 4, y: 5, w: 42, h: 10, text: '冬季衣物', fontSize: 7.5, weight: 'bold', align: 'center' }),
      el('text', { x: 4, y: 16, w: 42, h: 5, text: '第 3 箱 · 2024 年', fontSize: 2.6, color: '#777777', align: 'center' }),
      el('text', { x: 4, y: 22, w: 42, h: 4, text: '{{company}}', fontSize: 2.2, color: '#aaaaaa', align: 'center' })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 11 · 整版 A4 标签（3 × 8 = 24 张，63 × 33）                        */
  /* ---------------------------------------------------------------- */
  function a4Sheet() {
    var size = WL.paper.find('A4');
    var d = D.newDoc({ size: size, direction: 'portrait', name: 'A4 整版标签（24 张）' });
    d.layout = 'sheet';
    d.label.width = 63;
    d.label.height = 33;
    d.sheet = { cols: 3, rows: 8, gapX: 2, gapY: 1.5, marginTop: 7, marginLeft: 7.5 };
    d.elements = [
      el('text', { x: 3, y: 2.5, w: 57, h: 5, text: '产品名称', fontSize: 3.4, weight: 'bold' }),
      el('text', { x: 3, y: 8, w: 57, h: 4, text: '型号 / 规格', fontSize: 2.2, color: '#777777' }),
      el('line', { x: 3, y: 13, w: 57, h: 0, stroke: '#dddddd', strokeWidth: 0.25 }),
      el('barcode', { x: 3, y: 14.5, w: 40, h: 11, text: 'WL-2026-{{seq:4}}', format: 'CODE128', textSize: 2.2, showText: true, narrow: 1.5 }),
      el('qr', { x: 45, y: 14, w: 12, h: 12, text: 'WL-2026-{{seq:4}}', ecLevel: 'L', quiet: 1 }),
      el('text', { x: 3, y: 26, w: 30, h: 4, text: '¥ 0.00', fontSize: 3.2, weight: 'bold', color: '#c00000' }),
      el('text', { x: 34, y: 26, w: 26, h: 4, text: '{{date}}', fontSize: 2.2, color: '#888888', align: 'right' })
    ];
    return d;
  }

  /* ---------------------------------------------------------------- */
  /* 12 · 冷链温度记录 70 × 50                                         */
  /* ---------------------------------------------------------------- */
  function coldChain() {
    var d = baseDoc('冷链温度记录', '70 × 50', 'landscape');
    d.elements = [
      el('text', { x: 4, y: 3, w: 62, h: 5, text: '冷链温度记录卡', fontSize: 3.4, weight: 'bold' }),
      el('line', { x: 4, y: 8.5, w: 62, h: 0, stroke: '#111111', strokeWidth: 0.4 }),
      el('text', { x: 4, y: 10, w: 62, h: 20, text: '品名：__________\n批次：__________\n入库：{{date}}\n温度：____ ℃　记录人：______', fontSize: 2.9, color: '#222222', wrap: true, lineHeight: 1.9 }),
      el('barcode', { x: 4, y: 34, w: 44, h: 11, text: 'CC-2026-0001', format: 'CODE128', textSize: 2.2, showText: true }),
      el('qr', { x: 52, y: 32, w: 13, h: 13, text: 'CC-2026-0001', ecLevel: 'L', quiet: 1 })
    ];
    return d;
  }

  var BUILTINS = [
    { id: 'price-tag', name: '商品价签', desc: '100×80 · 价格 / 条码 / 二维码', tags: ['零售'], build: priceTag },
    { id: 'waybill', name: '快递面单', desc: '100×150 · 收寄信息 / 条码 / 二维码', tags: ['物流'], build: waybill },
    { id: 'bin', name: '仓储货位标签', desc: '70×50 · 货位编码 / 条码 / 二维码', tags: ['仓储'], build: binLabel },
    { id: 'hangtag', name: '服装吊牌', desc: '50×90 · 品牌 / 尺码 / 价格 / 二维码', tags: ['服装'], build: hangTag },
    { id: 'shelf', name: '货架价格条', desc: '60×25 · 品名 / 促销价 / 条码', tags: ['零售'], build: shelfStrip },
    { id: 'archive', name: '档案标签', desc: '50×30 · 编号 / 条码 / 二维码', tags: ['办公'], build: archiveLabel },
    { id: 'asset', name: '设备资产标签', desc: '100×70 · 资产编号 / 二维码 / 责任人', tags: ['资产'], build: assetLabel },
    { id: 'card', name: '名片式标签', desc: '90×60 · 名片排版 / 二维码', tags: ['商务'], build: businessCard },
    { id: 'food', name: '食品标签', desc: '60×40 · 生产日期 / 保质期 / 条码', tags: ['食品'], build: foodLabel },
    { id: 'storage', name: '收纳分类标签', desc: '50×30 · 纯文字 / 高对比', tags: ['家用'], build: storageTag },
    { id: 'a4sheet', name: 'A4 整版标签', desc: 'A4 · 24 张 63×33 · 自动序号', tags: ['批量'], build: a4Sheet },
    { id: 'cold', name: '冷链温度记录', desc: '70×50 · 记录卡 / 条码', tags: ['冷链'], build: coldChain }
  ];

  WL.builtins = {
    list: BUILTINS.map(function (b) {
      return { id: b.id, name: b.name, desc: b.desc, tags: b.tags, build: b.build };
    }),
    get: function (id) {
      for (var i = 0; i < BUILTINS.length; i++) if (BUILTINS[i].id === id) return BUILTINS[i];
      return null;
    },
    create: function (id) {
      var b = WL.builtins.get(id);
      if (!b) return null;
      return b.build();
    }
  };

  WL.builtins.blank = function (paperName, direction) {
    var size = WL.paper.find(paperName || '100 × 80');
    var d = D.newDoc({ size: size, direction: direction, name: '空白模板' });
    d.elements = [];
    return d;
  };
})(window.WL = window.WL || {});
