# Tampermonkey Scripts Backup

Personal backup of Tampermonkey userscripts, organized by script.

## Structure

- [`pdd-wide-grid/pdd-wide-grid.user.js`](pdd-wide-grid/pdd-wide-grid.user.js) — **拼多多寬屏多欄網格（預設6欄＋4/6欄切換）** (`v1.2.7`)
  - Expands Pinduoduo mobile/H5 feed pages from centered 768px to full viewport width.
  - Defaults to 6 columns on wide screens (`>= 1200px`), with a top-right `4欄` / `6欄` toggle and `Alt+2/4/6/0`, `Alt+9` (toggle), `Alt+D` (debug).
  - Styles product detail pages as a centered card over a soft gray backdrop with centered fixed bars and a top-left `← 返回 (Del)` button; press `Delete` anywhere (outside text inputs) to go back.
- [`keyboard-pagination/keyboard-pagination.user.js`](keyboard-pagination/keyboard-pagination.user.js) — **左右鍵翻頁 (Shopee / 樂淘 / 惜物網 / PChome / momo)** (`v1.5`)
  - Left/Right arrow key pagination across supported shopping sites.
