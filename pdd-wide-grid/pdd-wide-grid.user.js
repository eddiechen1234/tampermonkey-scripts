// ==UserScript==
// @name         拼多多寬屏多欄網格（預設6欄＋4/6欄切換）
// @namespace    pdd-wide-grid
// @version      1.3.0
// @description  把拼多多網頁/H5 商品流改為填滿視窗的多欄網格（預設6欄，右上角按鈕與 Alt+2/4/6 切換）；在商品流點商品會自動開新分頁（原分頁不動）；商品頁自動還原為置中閱讀卡片＋柔和背景；按 Delete 可返回上一頁。Alt+D 輸出診斷，Alt+9 開關腳本。
// @author       lead (DeepSeek Harness)
// @match        https://mobile.yangkeduo.com/*
// @match        https://*.yangkeduo.com/*
// @match        https://pinduoduo.com/*
// @match        https://*.pinduoduo.com/*
// @match        https://mobile.pinduoduo.com/*
// @match        https://www.pinduoduo.com/*
// @run-at       document-end
// @all-frames   true
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_openInTab
// ==/UserScript==

(function () {
  'use strict';

  // ---- 設定 -------------------------------------------------------
  var IMG_MIN_W = 120;
  var CARD_MIN_KIDS = 3;
  var BANNER_MIN_H = 240;
  var BANNER_MAX_H = 180;
  var STORE_KEY = 'pddCols_v2';

  // ---- 持久化欄數偏好 --------------------------------------------
  function storeGet() {
    try {
      if (typeof GM_getValue === 'function') return GM_getValue(STORE_KEY, null);
      var v = localStorage.getItem(STORE_KEY);
      return v ? parseInt(v, 10) : null;
    } catch (e) { return null; }
  }
  function storeSet(v) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(STORE_KEY, v);
      else localStorage.setItem(STORE_KEY, String(v));
    } catch (e) { }
  }

  var state = { enabled: true, cols: storeGet() };

  // ---- 排除商品詳情頁／結帳／購物車／聊天等非商品流頁面 --------------
  function isAllowedPage() {
    var path = (location.pathname || '/').toLowerCase();
    var search = (location.search || '').toLowerCase();
    if (/(^|[?&])goods_id=/.test(search)) return false;
    if (/\/(goods|mall_page|order|checkout|cart|chat|login|address|coupon|personal|comment|after_sales)/.test(path)) {
      return false;
    }
    return true;
  }

  function cleanup() {
    eachShadowDoc(function (doc) {
      var st = doc.getElementById && doc.getElementById('pdd-wide-style');
      if (st && st.parentNode) st.parentNode.removeChild(st);
      [doc.documentElement, doc.body].forEach(function (el) {
        if (!el || !el.style) return;
        el.style.removeProperty('width');
        el.style.removeProperty('max-width');
        el.style.removeProperty('margin-left');
        el.style.removeProperty('margin-right');
      });
      try {
        Array.prototype.slice.call(doc.querySelectorAll('[data-pdd-cols]')).forEach(function (el) {
          el.removeAttribute('data-pdd-cols');
        });
      } catch (e) { }
    });
    var bar = document.getElementById('pdd-wide-switcher');
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
  }

  function cleanupDetail() {
    var st = document.getElementById('pdd-detail-style');
    if (st && st.parentNode) st.parentNode.removeChild(st);
    var btn = document.getElementById('pdd-back-btn');
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
  }

  function applyDetailStyle() {
    if (!document.head && !document.documentElement) return;
    if (!document.getElementById('pdd-detail-style')) {
      var st = document.createElement('style');
      st.id = 'pdd-detail-style';
      st.textContent = [
        'html { background: #f3f4f6 !important; }',
        'body {',
        '  margin-left: auto !important;',
        '  margin-right: auto !important;',
        '  background: #fff !important;',
        '  min-height: 100vh !important;',
        '  box-shadow: 0 0 28px rgba(0, 0, 0, 0.08) !important;',
        '}',
        '.pdd-go-to-app-pc { left: auto !important; right: 16px !important; }',
        '#pdd-back-btn {',
        '  position: fixed; top: 14px; left: 16px; z-index: 2147483647;',
        '  padding: 7px 14px; border-radius: 999px; border: 1px solid #e5e5e5;',
        '  background: rgba(255, 255, 255, 0.94); color: #333;',
        '  font: 600 13px/1.2 system-ui, -apple-system, sans-serif;',
        '  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1); cursor: pointer;',
        '  backdrop-filter: blur(6px);',
        '}',
        '#pdd-back-btn:hover { background: #e02e24; color: #fff; border-color: #e02e24; }'
      ].join('\n');
      (document.head || document.documentElement).appendChild(st);
    }
    // 置中寬度 <= 800px 的 fixed 底欄/頂欄（避免貼在最左側）
    try {
      Array.prototype.slice.call(document.querySelectorAll('div')).forEach(function (el) {
        if (el.id === 'pdd-back-btn') return;
        var cs = csOf(el);
        if (cs.position !== 'fixed') return;
        var r = rectOf(el);
        if (r && r.width >= 300 && r.width <= 800 && r.left < 40) {
          el.style.setProperty('left', '0', 'important');
          el.style.setProperty('right', '0', 'important');
          el.style.setProperty('margin-left', 'auto', 'important');
          el.style.setProperty('margin-right', 'auto', 'important');
        }
      });
    } catch (e) { }
    if (document.body && !document.getElementById('pdd-back-btn')) {
      var btn = document.createElement('button');
      btn.id = 'pdd-back-btn';
      btn.type = 'button';
      btn.textContent = '← 返回 (Del)';
      btn.addEventListener('click', function () { history.back(); });
      document.body.appendChild(btn);
    }
  }

  function autoCols(vw) {
    if (vw >= 1200) return 6;
    if (vw >= 900) return 4;
    return 2;
  }

  function currentCols(vw) {
    return state.cols || autoCols(vw || window.innerWidth);
  }

  // ---- 工具 -------------------------------------------------------
  function rectOf(el) { try { return el.getBoundingClientRect(); } catch (e) { return null; } }
  function csOf(el, win) { return (win || window).getComputedStyle(el); }
  function productImgs(doc) {
    try {
      return Array.prototype.slice.call(doc.querySelectorAll('img'))
        .filter(function (i) { var r = rectOf(i); return r && r.width >= IMG_MIN_W; });
    } catch (e) { return []; }
  }
  function kidsWithImg(el) {
    try {
      return Array.prototype.slice.call(el.children)
        .filter(function (c) { return c.querySelector && c.querySelector('img'); }).length;
    } catch (e) { return 0; }
  }

  // ---- 注入全域寬屏與卡片結構 CSS ---------------------------------
  function ensureStyle(doc) {
    var id = 'pdd-wide-style';
    if (doc.getElementById && doc.getElementById(id)) return;
    var style = (doc.ownerDocument || document).createElement('style');
    style.id = id;
    style.textContent = [
      'html, body {',
      '  width: 100% !important;',
      '  max-width: none !important;',
      '  margin-left: 0 !important;',
      '  margin-right: 0 !important;',
      '  overflow-x: hidden !important;',
      '}',
      '[data-pdd-cols] > * {',
      '  min-width: 0 !important;',
      '  max-width: 100% !important;',
      '  box-sizing: border-box !important;',
      '  overflow: hidden !important;',
      '  background: #fff !important;',
      '  border-radius: 10px !important;',
      '  border: 1px solid #f0f0f0 !important;',
      '  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04) !important;',
      '}',
      '[data-pdd-cols] > * > div,',
      '[data-pdd-cols] > * > div > div,',
      '[data-pdd-cols] > * > div > div > div,',
      '[data-pdd-cols] > * > div > div > div > div {',
      '  width: 100% !important;',
      '  max-width: 100% !important;',
      '  box-sizing: border-box !important;',
      '}',
      '.common-footer-module {',
      '  left: 0 !important;',
      '  right: 0 !important;',
      '  margin-left: auto !important;',
      '  margin-right: auto !important;',
      '  border-radius: 14px 14px 0 0 !important;',
      '  box-shadow: 0 -2px 12px rgba(0, 0, 0, 0.08) !important;',
      '}',
      '.pdd-go-to-app-pc {',
      '  left: auto !important;',
      '  right: 16px !important;',
      '  top: 64px !important;',
      '}',
      '#pdd-wide-switcher {',
      '  position: fixed;',
      '  top: 12px;',
      '  right: 16px;',
      '  z-index: 2147483647;',
      '  display: flex;',
      '  gap: 4px;',
      '  padding: 4px;',
      '  background: rgba(255, 255, 255, 0.94);',
      '  border: 1px solid #e5e5e5;',
      '  border-radius: 999px;',
      '  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);',
      '  backdrop-filter: blur(6px);',
      '  font-family: system-ui, -apple-system, sans-serif;',
      '}',
      '#pdd-wide-switcher button {',
      '  border: none;',
      '  background: transparent;',
      '  color: #444;',
      '  font-size: 13px;',
      '  font-weight: 600;',
      '  padding: 5px 12px;',
      '  border-radius: 999px;',
      '  cursor: pointer;',
      '  line-height: 1.2;',
      '}',
      '#pdd-wide-switcher button.active {',
      '  background: #e02e24;',
      '  color: #fff;',
      '}'
    ].join('\n');
    (doc.head || doc.documentElement || doc).appendChild(style);
  }

  // ---- 右上角 4欄 / 6欄 切換鈕 ------------------------------------
  function ensureSwitcher() {
    if (!document.body) return;
    var bar = document.getElementById('pdd-wide-switcher');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'pdd-wide-switcher';
      [4, 6].forEach(function (n) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = n + '欄';
        btn.setAttribute('data-cols', String(n));
        btn.addEventListener('click', function () {
          state.enabled = true;
          state.cols = n;
          storeSet(n);
          apply();
          updateSwitcher();
        });
        bar.appendChild(btn);
      });
      document.body.appendChild(bar);
    }
    updateSwitcher();
  }

  function updateSwitcher() {
    var bar = document.getElementById('pdd-wide-switcher');
    if (!bar) return;
    var activeCols = currentCols();
    Array.prototype.slice.call(bar.querySelectorAll('button')).forEach(function (btn) {
      var n = parseInt(btn.getAttribute('data-cols'), 10);
      btn.className = (state.enabled && activeCols === n) ? 'active' : '';
    });
  }

  // ---- 命中商品流容器 --------------------------------------------
  function pickRoots(doc) {
    var cands = [];
    var gridHint = [];
    try {
      gridHint = Array.prototype.slice.call(
        doc.querySelectorAll('[class*="grid"], [class*="Grid"], [class*="_2UcdXpt6"]'));
    } catch (e) { }
    gridHint.forEach(function (el) {
      var cs = csOf(el, doc.defaultView);
      var r = rectOf(el);
      if (!r || r.width < 300) return;
      if (cs.display.indexOf('grid') !== -1 && el.querySelectorAll('img').length >= 4) {
        cands.push({ el: el, score: kidsWithImg(el) + 1, hop: 0 });
      }
    });
    var imgs = productImgs(doc).slice(0, 12);
    imgs.forEach(function (img) {
      var p = img.parentElement, hop = 0;
      while (p && p !== doc.body && hop < 10) {
        var cs = csOf(p, doc.defaultView);
        var r = rectOf(p);
        var kwi = kidsWithImg(p);
        var isGrid = cs.display.indexOf('grid') !== -1;
        if ((kwi >= CARD_MIN_KIDS && r && r.width > 300) || isGrid) {
          cands.push({ el: p, score: kwi, hop: hop, grid: isGrid });
        }
        p = p.parentElement; hop++;
      }
    });
    cands.sort(function (a, b) { return (b.score - a.score) || (a.hop - b.hop); });
    var roots = [];
    cands.forEach(function (c) {
      if (!c.el || !c.el.isConnected) return;
      for (var i = 0; i < roots.length; i++) {
        if (roots[i].contains(c.el) || c.el.contains(roots[i])) return;
      }
      roots.push(c.el);
    });
    return roots.slice(0, 2);
  }

  // ---- 套用版型 ---------------------------------------------------
  function widenAncestors(doc, root, vw) {
    [doc.documentElement, doc.body].forEach(function (el) {
      if (!el || !el.style) return;
      el.style.setProperty('width', '100%', 'important');
      el.style.setProperty('max-width', 'none', 'important');
      el.style.setProperty('margin-left', '0', 'important');
      el.style.setProperty('margin-right', '0', 'important');
    });
    var p = root.parentElement, cur = root, hop = 0;
    while (p && p !== doc.body && p !== doc.documentElement && hop < 20) {
      var r = rectOf(p);
      if (r && r.width < vw - 40) {
        p.style.setProperty('width', '100%', 'important');
        p.style.setProperty('max-width', 'none', 'important');
        p.style.setProperty('min-width', '0', 'important');
        p.style.setProperty('margin-left', '0', 'important');
        p.style.setProperty('margin-right', '0', 'important');
        if (p.parentElement && csOf(p.parentElement, doc.defaultView).display.indexOf('flex') !== -1) {
          p.style.setProperty('flex', '1 1 100%', 'important');
        }
      }
      Array.prototype.slice.call(p.children).forEach(function (sib) {
        if (sib === cur || !sib.style) return;
        var sr = rectOf(sib);
        if (sr && sr.width > 200 && sr.width < vw - 80 && csOf(sib, doc.defaultView).position !== 'fixed') {
          sib.style.setProperty('margin-left', 'auto', 'important');
          sib.style.setProperty('margin-right', 'auto', 'important');
        }
      });
      cur = p;
      p = p.parentElement; hop++;
    }
    root.style.setProperty('width', '100%', 'important');
    root.style.setProperty('max-width', 'none', 'important');
    root.style.setProperty('min-width', '0', 'important');
    root.style.setProperty('box-sizing', 'border-box', 'important');
  }

  function setGrid(root, cols) {
    root.style.setProperty('display', 'grid', 'important');
    root.style.setProperty('grid-template-columns', 'repeat(' + cols + ', minmax(0, 1fr))', 'important');
    root.style.setProperty('gap', '14px', 'important');
    root.style.setProperty('padding', '8px 16px', 'important');
    Array.prototype.slice.call(root.children).forEach(function (child) {
      child.style.setProperty('width', '100%', 'important');
      child.style.setProperty('max-width', '100%', 'important');
      child.style.setProperty('min-width', '0', 'important');
      child.style.setProperty('margin', '0', 'important');
      child.style.setProperty('box-sizing', 'border-box', 'important');
      child.style.setProperty('grid-column', 'span 1', 'important');
      child.style.setProperty('grid-row', 'auto', 'important');
    });
    root.style.setProperty('grid-auto-flow', 'row', 'important');
    root.style.setProperty('grid-auto-rows', 'auto', 'important');
    root.setAttribute('data-pdd-cols', String(cols));
  }

  // ---- 撐滿卡片內層包裝與商品圖（支援延遲載入） -------------------
  function fixCards(doc, root) {
    Array.prototype.slice.call(root.children).forEach(function (kid) {
      var allImgs = Array.prototype.slice.call(kid.querySelectorAll('img'));
      if (!allImgs.length) return;
      var mainImg = null;
      for (var i = 0; i < allImgs.length; i++) {
        if (csOf(allImgs[i], doc.defaultView).position === 'absolute') { mainImg = allImgs[i]; break; }
      }
      if (!mainImg) {
        for (var j = 0; j < allImgs.length; j++) {
          var r = rectOf(allImgs[j]);
          if (r && r.width >= IMG_MIN_W) { mainImg = allImgs[j]; break; }
        }
      }
      if (!mainImg) return;

      var imgBox = mainImg.parentElement;
      var p = imgBox;
      while (p && p !== kid) {
        p.style.setProperty('width', '100%', 'important');
        p.style.setProperty('max-width', '100%', 'important');
        p.style.setProperty('box-sizing', 'border-box', 'important');
        p = p.parentElement;
      }

      if (imgBox && imgBox !== kid) {
        imgBox.style.setProperty('aspect-ratio', '1 / 1', 'important');
        imgBox.style.setProperty('height', 'auto', 'important');
        imgBox.style.setProperty('overflow', 'hidden', 'important');
      }
      mainImg.style.setProperty('width', '100%', 'important');
      mainImg.style.setProperty('height', '100%', 'important');
      mainImg.style.setProperty('object-fit', 'cover', 'important');

      var kidW = rectOf(kid) ? rectOf(kid).width : 0;
      if (kidW > 0) {
        Array.prototype.slice.call(kid.querySelectorAll('div')).forEach(function (d) {
          var dr = rectOf(d);
          if (dr && dr.width >= 200 && dr.width < kidW - 8) {
            d.style.setProperty('width', '100%', 'important');
            d.style.setProperty('max-width', '100%', 'important');
            d.style.setProperty('box-sizing', 'border-box', 'important');
          }
        });
      }
    });
  }

  function fixTitles(doc, root) {
    var els = root.querySelectorAll('a, div, span, p');
    Array.prototype.slice.call(els).forEach(function (el) {
      var cs = csOf(el, doc.defaultView);
      var t = (el.textContent || '').trim();
      var hasBigImg = Array.prototype.some.call(el.querySelectorAll('img'), function (i) {
        var r = rectOf(i); return (r && r.width >= IMG_MIN_W) || csOf(i, doc.defaultView).position === 'absolute';
      });
      if (hasBigImg || t.length < 8 || /^[¥$€\d]/.test(t)) return;

      var clippedByH = el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 0 && el.clientHeight <= 48;
      var nowrapLeaf = el.children.length <= 2 && cs.whiteSpace === 'nowrap';

      if (clippedByH || nowrapLeaf || cs.webkitLineClamp === '1') {
        el.style.setProperty('height', 'auto', 'important');
        el.style.setProperty('max-height', 'none', 'important');
        el.style.setProperty('white-space', 'normal', 'important');
        el.style.setProperty('display', '-webkit-box', 'important');
        el.style.setProperty('-webkit-box-orient', 'vertical', 'important');
        el.style.setProperty('-webkit-line-clamp', '2', 'important');
        el.style.setProperty('overflow', 'hidden', 'important');
      }
    });
  }

  function capBanners(doc, root, vw) {
    var rootTop = rectOf(root) ? rectOf(root).top : Infinity;
    var hits = [];
    try {
      hits = Array.prototype.slice.call(doc.querySelectorAll(
        '[class*="banner"], [class*="Banner"], [class*="carousel"], [class*="swiper"], [class*="slide"], [class*="hero"]'));
    } catch (e) { }
    var n = 0;
    hits.forEach(function (el) {
      if (n >= 3) return;
      var r = rectOf(el);
      if (!r || r.height <= BANNER_MIN_H) return;
      if (r.top > rootTop - 20) return;
      if (r.width < vw * 0.5) return;
      el.style.setProperty('max-height', BANNER_MAX_H + 'px', 'important');
      el.style.setProperty('overflow', 'hidden', 'important');
      n++;
    });
  }

  function applyInDoc(doc) {
    var vw = (doc.defaultView || window).innerWidth;
    var cols = currentCols(vw);
    var roots = pickRoots(doc);
    if (!roots.length) return false;
    ensureStyle(doc);
    roots.forEach(function (root) {
      widenAncestors(doc, root, vw);
      setGrid(root, cols);
      fixCards(doc, root);
      fixTitles(doc, root);
      capBanners(doc, root, vw);
    });
    return true;
  }

  // Shadow DOM 穿透
  function eachShadowDoc(fn) {
    fn(document);
    var walk = function (root) {
      var els;
      try { els = root.querySelectorAll('*'); } catch (e) { return; }
      Array.prototype.slice.call(els).forEach(function (el) {
        if (el.shadowRoot) { fn(el.shadowRoot); walk(el.shadowRoot); }
      });
    };
    walk(document);
  }

  function apply() {
    if (!state.enabled) {
      cleanup();
      cleanupDetail();
      return false;
    }
    if (!isAllowedPage()) {
      cleanup();
      applyDetailStyle();
      return false;
    }
    cleanupDetail();
    var ok = false;
    eachShadowDoc(function (doc) { if (applyInDoc(doc)) ok = true; });
    ensureSwitcher();
    return ok;
  }

  // ---- 除錯輸出（Alt+D） ------------------------------------------
  function debug() {
    var info = [];
    eachShadowDoc(function (doc) {
      var roots = pickRoots(doc);
      roots.forEach(function (r) {
        var cs = csOf(r, doc.defaultView);
        var rect = rectOf(r);
        info.push({
          doc: doc === document ? 'top' : 'shadow',
          cls: String(r.className).slice(0, 90),
          disp: cs.display,
          cols: cs.gridTemplateColumns,
          w: rect ? Math.round(rect.width) : 0,
          kids: r.children.length,
          imgs: r.querySelectorAll('img').length
        });
      });
    });
    console.log('[PDD-WIDE] cols=' + (state.cols || 'auto') + ' vw=' + window.innerWidth);
    console.log('[PDD-WIDE] roots=', info);
  }

  // ---- 點商品開新分頁（原分頁停在商品流） --------------------------
  var lastGridClick = 0;

  function isDetailUrl(u) {
    try {
      return /(^|[?&])goods_id=/.test(u.search) || /\/goods(\.html)?(\/|$)/.test(u.pathname);
    } catch (e) { return false; }
  }

  function openInNewTab(url) {
    try {
      if (typeof GM_openInTab === 'function') {
        GM_openInTab(url, { active: true, insert: true, setParent: true });
        return true;
      }
    } catch (e) { }
    try { return !!window.open(url, '_blank', 'noopener'); } catch (e) { return false; }
  }

  // 從商品卡片裡找商品頁網址：<a href> 優先，其次 data 屬性裡的 goods_id
  function goodsUrlFromCard(card) {
    try {
      var anchors = card.querySelectorAll('a[href]');
      for (var i = 0; i < anchors.length; i++) {
        var u = new URL(anchors[i].href, location.href);
        if (isDetailUrl(u)) return u.href;
      }
      var els = [card].concat(Array.prototype.slice.call(card.querySelectorAll('*')));
      for (var j = 0; j < els.length; j++) {
        var attrs = els[j].attributes;
        if (!attrs) continue;
        for (var k = 0; k < attrs.length; k++) {
          var name = attrs[k].name.toLowerCase();
          var val = attrs[k].value || '';
          var m = val.match(/goods_id[=:"'\s]*(\d{5,})/);
          if (!m && /(goods|item|product)/.test(name) && /^\d{5,}$/.test(val.trim())) {
            m = [null, val.trim()];
          }
          if (m) {
            var gu = new URL('/goods.html', location.origin);
            gu.searchParams.set('goods_id', m[1]);
            return gu.href;
          }
        }
      }
    } catch (e) { }
    return null;
  }

  document.addEventListener('click', function (e) {
    if (!state.enabled || e.defaultPrevented) return;
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (!isAllowedPage()) return;
    var path = (e.composedPath && e.composedPath()) || [];
    var anchor = null, card = null;
    for (var i = 0; i < path.length; i++) {
      var el = path[i];
      if (!el || el.nodeType !== 1) continue;
      if (el.id === 'pdd-wide-switcher' || el.id === 'pdd-back-btn') return;
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/i.test(el.tagName) && el.closest && !el.closest('[data-pdd-cols]')) return;
      if (!anchor && el.tagName === 'A' && el.href) anchor = el;
      if (!card && el.parentElement && el.parentElement.hasAttribute &&
          el.parentElement.hasAttribute('data-pdd-cols')) card = el;
    }
    var url = null;
    if (anchor) {
      try {
        var au = new URL(anchor.href, location.href);
        if (isDetailUrl(au)) url = au.href;
      } catch (err) { }
    }
    if (!url && card) url = goodsUrlFromCard(card);
    if (url) {
      if (openInNewTab(url)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
      return;
    }
    // 卡片上找不到網址：先記下這次點擊，等 SPA 路由跳到商品頁時再攔（見下方 history hook）
    if (card) lastGridClick = Date.now();
  }, true);

  // ---- 鍵盤快捷鍵 -------------------------------------------------
  window.addEventListener('keydown', function (e) {
    if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key === 'Delete') {
      var tgt = e.target;
      if (!tgt || (!tgt.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/i.test(tgt.tagName))) {
        e.preventDefault();
        history.back();
        return;
      }
    }
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    var k = e.key;
    if (k === '0') { state.cols = null; storeSet(null); apply(); debug(); }
    else if (k === '2' || k === '4' || k === '6') { state.cols = parseInt(k, 10); storeSet(state.cols); apply(); debug(); }
    else if (k === '9') { state.enabled = !state.enabled; if (state.enabled) apply(); updateSwitcher(); debug(); }
    else if (k === 'd' || k === 'D') { debug(); }
    else return;
    e.preventDefault();
  }, true);

  // ---- 重套用：延遲載入 / 捲動 / 圖片載入 / 縮放 ------------------
  var debounceTimer = null;
  function debouncedApply() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { debounceTimer = null; apply(); }, 120);
  }
  try {
    new MutationObserver(debouncedApply).observe(document.body || document.documentElement, {
      childList: true, subtree: true
    });
  } catch (e) { }

  var scrollTimer = null;
  window.addEventListener('scroll', function () {
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () { scrollTimer = null; apply(); }, 200);
  }, { passive: true });

  document.addEventListener('load', function (e) {
    if (e.target && e.target.tagName === 'IMG') debouncedApply();
  }, true);

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { resizeTimer = null; apply(); }, 200);
  });

  // SPA 路由切換（首頁 <-> 商品詳情頁）
  // 後備攔截：點卡片後 1.5 秒內 SPA 跳到商品頁，就改開新分頁並把原分頁切回商品流
  var restoringRoute = false;
  ['pushState', 'replaceState'].forEach(function (fn) {
    var orig = history[fn];
    if (typeof orig !== 'function') return;
    history[fn] = function () {
      var prevUrl = location.href;
      var wasFeed = isAllowedPage();
      var ret = orig.apply(this, arguments);
      if (!restoringRoute && state.enabled && wasFeed && !isAllowedPage() &&
          Date.now() - lastGridClick < 1500 && isDetailUrl(new URL(location.href))) {
        lastGridClick = 0;
        if (openInNewTab(location.href)) {
          restoringRoute = true;
          setTimeout(function () {
            try {
              if (fn === 'pushState') history.back();
              else orig.call(history, null, '', prevUrl);
            } catch (e) { }
            restoringRoute = false;
            debouncedApply();
          }, 30);
        }
      }
      debouncedApply();
      return ret;
    };
  });
  window.addEventListener('popstate', debouncedApply);

  // 初次與重試（頁面分階段渲染）
  var tries = 0;
  function tick() {
    if (apply()) return;
    if (tries++ < 10) setTimeout(tick, 1200);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tick);
  } else {
    tick();
  }
})();