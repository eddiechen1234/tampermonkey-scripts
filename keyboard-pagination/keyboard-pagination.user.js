// ==UserScript==
// @name         左右鍵翻頁 (Shopee / 樂淘 / 惜物網 / PChome / momo)
// @namespace    https://example.local/arrow-pager
// @version      1.5
// @description  在蝦皮、樂淘、台北惜物網、PChome、momo 按 ← / → 切換上一頁 / 下一頁
// @match        *://shopee.tw/*
// @match        *://*.shopee.tw/*
// @match        *://www.letao.com.tw/*
// @match        *://letao.com.tw/*
// @match        *://shwoo.gov.taipei/*
// @match        *://*.pchome.com.tw/*
// @match        *://*.momoshop.com.tw/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const DEBUG = false;
  const log = (...a) => DEBUG && console.log('[ArrowPager]', ...a);

  // ---- 各站專用選擇器（先試這些，找不到再用通用規則） ----
  const SITE_SELECTORS = {
    'shopee': {
      next: [
        '.shopee-page-controller .shopee-icon-button--right',
        '.shopee-mini-page-controller__next-btn',
        '.shopee-icon-button--right',
        'button[aria-label*="next" i]',
      ],
      prev: [
        '.shopee-page-controller .shopee-icon-button--left',
        '.shopee-mini-page-controller__prev-btn',
        '.shopee-icon-button--left',
        'button[aria-label*="prev" i]',
      ],
    },
    'letao': {
      next: [
        '.pagination .next a', '.pagination a.next', '.pager .next a', '.pager a.next',
        'a[rel="next"]', 'li.next > a', '.page-next', 'a.page-link[aria-label*="Next" i]',
      ],
      prev: [
        '.pagination .prev a', '.pagination a.prev', '.pager .prev a', '.pager a.prev',
        'a[rel="prev"]', 'li.prev > a', 'li.previous > a', '.page-prev', 'a.page-link[aria-label*="Prev" i]',
      ],
    },
    'shwoo': {
      next: [
        'a[rel="next"]', '.pagination li.next > a', '.pagination .next',
        '.pagination a[aria-label*="Next" i]', '.pagination a[title*="下一頁"]',
        'a[title="下一頁"]', 'a[aria-label="下一頁"]',
      ],
      prev: [
        'a[rel="prev"]', '.pagination li.prev > a', '.pagination li.previous > a', '.pagination .prev',
        '.pagination a[aria-label*="Prev" i]', '.pagination a[title*="上一頁"]',
        'a[title="上一頁"]', 'a[aria-label="上一頁"]',
      ],
    },
  };

  // 網址頁碼參數設定：key=參數名、min=第一頁的值、search=有這些參數才算搜尋頁
  const SITE_PAGE_PARAM = {
    shopee: { key: 'page',    min: 0, search: ['keyword'] },
    // PChome / momo 搜尋網址是 /search/關鍵字?p=2、/search/關鍵字?curPage=2（2026/9 實測）
    pchome: { key: 'p',       min: 1, search: ['q'], path: /^\/search\// , preferUrl: true },
    momo:   { key: 'curPage', min: 1, search: ['keyword'], path: /^\/search\//, preferUrl: true },
  };

  function isSearchPage(cfg) {
    const u = new URL(location.href);
    return cfg.search.some(k => u.searchParams.has(k)) || (cfg.path && cfg.path.test(u.pathname));
  }

  // 這些站的商品頁有很多輪播箭頭，文字比對只在分頁區塊內找，避免誤按輪播
  const STRICT_TEXT_SITES = ['pchome', 'momo'];

  // ---- 通用文字規則 ----
  // 容許「下一頁 ›」「< 上一頁」這類前後帶符號的寫法
  const NEXT_TEXT = /^[\s>›»→]*(下一頁|下一页|下頁|次へ|次のページ|next)?[\s>›»→]*$/i;
  const PREV_TEXT = /^[\s<‹«←]*(上一頁|上一页|上頁|前へ|前のページ|prev|previous)?[\s<‹«←]*$/i;

  const site = location.hostname.includes('shopee') ? 'shopee'
             : location.hostname.includes('letao') ? 'letao'
             : location.hostname.includes('shwoo') ? 'shwoo'
             : location.hostname.includes('pchome') ? 'pchome'
             : location.hostname.includes('momoshop') ? 'momo' : null;

  function isUsable(el) {
    if (!el) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (/disabled/i.test(el.className || '')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findBySelectors(list) {
    for (const sel of list || []) {
      let els;
      try { els = document.querySelectorAll(sel); } catch { continue; }
      for (const el of els) if (isUsable(el)) return el;
    }
    return null;
  }

  function findByText(re) {
    const cands = document.querySelectorAll('a, button, [role="button"], li > span');
    for (const el of cands) {
      const t = (el.textContent || el.getAttribute('aria-label') || el.title || '').trim();
      if (!t || t.length > 12 || !re.test(t) || !isUsable(el)) continue;
      // 需要真的有文字或箭頭符號（避免空字串被正規式吃掉）
      if (!/[下上次前>›»→<‹«←]|next|prev/i.test(t)) continue;
      // 排除 >> / << 這種「跳到最後/第一頁」
      if (/^(>>|<<|»»|««|最後|最末|第一)/.test(t)) continue;
      // 嚴格模式：必須在分頁區塊內
      if (STRICT_TEXT_SITES.includes(site) &&
          (!el.closest('[class*="pag" i], [id*="pag" i], nav[aria-label*="pag" i]') ||
           el.closest('[class*="swiper" i], [class*="slider" i], [class*="carousel" i]'))) continue;
      return el;
    }
    return null;
  }

  // 數字頁碼列：找到「目前頁」，點它的下一個 / 上一個數字（不靠 class 名稱，適用大部分網站）
  function findByPageNumbers(dir) {
    const skip = '[class*="swiper" i], [class*="slider" i], [class*="carousel" i], [class*="banner" i]';
    const nums = [...document.querySelectorAll('a, button, [role="button"], li, span')].filter(el => {
      const t = el.textContent.trim();
      if (!/^\d{1,4}$/.test(t) || el.children.length > 1) return false;
      if (el.closest(skip)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 12 && r.height >= 12;
    });
    const groups = new Map();
    for (const el of nums) {
      const c = el.closest('a, button, [role="button"]') || el;
      const box = c.closest('ul, ol, nav') || c.parentElement?.parentElement || c.parentElement;
      if (!box) continue;
      if (!groups.has(box)) groups.set(box, []);
      const g = groups.get(box);
      if (!g.some(x => x.c === c)) g.push({ c, n: parseInt(el.textContent.trim(), 10) });
    }
    const isCur = (c) => [c, c.parentElement].some(x => x && (
      x.getAttribute('aria-current') ||
      /(^|[\s_-])(active|current|selected|is-active|on)([\s_-]|$)/i.test(x.className || '') ||
      (x === c && (x.disabled || x.getAttribute('aria-disabled') === 'true'))));
    for (const [, g] of groups) {
      if (g.length < 2) continue;
      const cur = g.find(x => isCur(x.c));
      if (!cur) continue;
      const tgt = g.find(x => x.n === cur.n + dir);
      if (tgt) return tgt.c;
    }
    return null;
  }

  // 畫面右下角的小提示，用來確認腳本有在跑
  function toast(msg) {
    let t = document.getElementById('__arrowPagerToast');
    if (!t) {
      t = document.createElement('div');
      t.id = '__arrowPagerToast';
      t.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:8px 14px;' +
        'background:rgba(0,0,0,.78);color:#fff;font:14px/1.4 sans-serif;border-radius:8px;pointer-events:none;transition:opacity .3s';
      document.documentElement.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._h);
    t._h = setTimeout(() => (t.style.opacity = '0'), 1500);
  }

  // 最後手段：改網址上的頁碼參數
  // 注意：樂淘(Yahoo 日拍)的 p= 是「搜尋關鍵字」不是頁碼，所以不碰 p；
  // 而且只改「值是純數字」的參數，避免把頁碼寫進搜尋字串。
  function changeUrlPage(dir) {
    const url = new URL(location.href);
    const isNum = (v) => v !== null && /^\d+$/.test(v);

    // 各站指定的頁碼參數（PChome 的 p= 是頁碼，跟樂淘不同）
    const cfg = SITE_PAGE_PARAM[site];
    if (cfg) {
      const v = url.searchParams.get(cfg.key);
      const isSearch = isSearchPage(cfg);
      if (isNum(v) || (v === null && isSearch)) {
        const cur = isNum(v) ? parseInt(v, 10) : cfg.min;
        const next = cur + dir;
        if (next < cfg.min) return false;
        url.searchParams.set(cfg.key, next);
        location.href = url.toString();
        return true;
      }
    }

    // 一般頁碼參數：+1 / -1
    for (const key of ['page', 'pg', 'pageNo', 'pageno', 'page_no']) {
      const v = url.searchParams.get(key);
      if (!isNum(v)) continue;
      const min = site === 'shopee' ? 0 : 1;
      const next = parseInt(v, 10) + dir;
      if (next < min) return false;
      url.searchParams.set(key, next);
      location.href = url.toString();
      return true;
    }

    // Yahoo 日拍式：b=起始筆數(1, 51, 101...)，n=每頁筆數
    const b = url.searchParams.get('b');
    if (isNum(b)) {
      const n = isNum(url.searchParams.get('n')) ? parseInt(url.searchParams.get('n'), 10) : 50;
      const next = parseInt(b, 10) + dir * n;
      if (next < 1) return false;
      url.searchParams.set('b', next);
      location.href = url.toString();
      return true;
    }

    log('找不到可以安全修改的頁碼參數，不動作');
    return false;
  }

  function go(dir) {
    const key = dir > 0 ? 'next' : 'prev';
    const conf = SITE_SELECTORS[site] || {};
    // PChome / momo：搜尋頁直接改網址頁碼最穩（按鈕是 JS 產生、還混著輪播箭頭）
    const pcfg = SITE_PAGE_PARAM[site];
    if (pcfg && pcfg.preferUrl && isSearchPage(pcfg)) {
      log('URL paging', site);
      toast(dir > 0 ? '下一頁 →' : '← 上一頁');
      if (!changeUrlPage(dir)) toast('已經是第一頁');
      return;
    }
    const el = findBySelectors(conf[key]) || findByPageNumbers(dir) || findByText(dir > 0 ? NEXT_TEXT : PREV_TEXT);
    if (el) {
      toast(dir > 0 ? '下一頁 →' : '← 上一頁');
      log('click', key, el);
      el.click();
      // 蝦皮、PChome 是單頁應用，換頁後捲回頂端
      if (['shopee', 'pchome', 'momo'].includes(site)) setTimeout(() => window.scrollTo({ top: 0 }), 300);
      return;
    }
    log('no button found, try URL');
    if (changeUrlPage(dir)) toast(dir > 0 ? '下一頁 →' : '← 上一頁');
    else toast('左右鍵翻頁：這頁找不到' + (dir > 0 ? '下一頁' : '上一頁'));
  }

  // 掛在 window 的捕獲階段，比網站自己的按鍵處理更早收到
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    // 在輸入框、編輯區打字時不觸發
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;

    e.preventDefault();
    e.stopPropagation();
    go(e.key === 'ArrowRight' ? 1 : -1);
  }, true);
})();