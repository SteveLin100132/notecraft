# Task 166 — 外框收合：DOM、偏好預繪、Mermaid、官網

> 規格 [notecraft-viz-frame.md](../notecraft-viz-frame.md) §4、§8、§9（只做 props 與 DOM 部分）；Q1、Q2、Q3、Q4、Q9 定案（§15.2）。
> 依賴 [Task 165](task-165-viz-frame-pure-canvas.md) 的 `vizSummary`／`vizInitialFold`。本 Task 結束時，所有外框都能收合；作者可設預設收合；設定頁有「視覺化預設狀態」。放大檢視仍是舊版。

## 範圍

### 1. `GeneratedFrame.astro` 的 DOM（§4.1）

- 新 props：`collapsed?: boolean`、`title?: string`（`title` 本 Task 只往下傳給 VizZoom，外觀在 Task 167 用）
- 標題列最左改成 `<button type="button" class="nc-viz__fold" aria-expanded aria-controls>`，內含 chevron、原本的類型圖示與標籤（資料檔是「資料檔 · <plugin>」）；其他按鈕與連結維持原位、**不得包進這顆按鈕**
- 標題列下新增摘要列 `<div class="nc-viz__sum">`：文字取 `vizSummary(caption) ?? VIZ_FOLD_HINT`
- `.nc-viz__b` 內多一層 `.nc-viz__bi`，`data-nc-viz-body` 在它裡面（**不可拿掉**）；`.nc-viz__b` 帶 `id`（外框 id ＋同頁流水號）
- `collapsed` 時 figure 帶 `data-nc-fold`；SSR 依 `vizInitialFold(collapsed, "author")` 輸出 `aria-expanded`、摘要列 `hidden`、`.nc-viz__b` 的 `inert`

### 2. `PluginView.astro`

`collapsed`、`title` 往下傳給 `GeneratedFrame`；`title` 沒寫時用資料檔的 `meta.title`（已清理過的值，見 `plugin-meta.ts`）。

### 3. Mermaid（`remark-notecraft-codeblock.ts`、`mermaid-render.ts`）

- 圍欄 meta 新增旗標 `collapsed`（` ```mermaid collapsed title="…" `），寫成匯出的純函式 `parseCollapsed(meta)`
- 輸出與 `GeneratedFrame` 相同的收合鈕、摘要列、`.nc-viz__bi` 包層與 `data-nc-fold`；圖示是 workflow、標籤「Mermaid」
- `mermaid-render.ts`：收合中的外框不畫（IntersectionObserver 本來就不會觸發，確認即可）；展開後照常畫
- `scripts/checks/mermaid-codeblock.mjs`：mermaid 圍欄的快照更新；**非 mermaid 圍欄的快照雜湊不變**；`parseCollapsed` 加斷言

### 4. 偏好「視覺化預設狀態」（Q3，§4.2）

- `lib/wb-prefs.ts`：`WbPrefs` 加 `vizDefault: "author" | "expanded" | "collapsed"`，預設 `"author"`；匯出 `WB_VIZ_DEFAULTS`、`VIZ_DEFAULT_LABEL`（依作者設定／全部展開／全部收合）、`isVizDefault`；`readPrefs()` 夾值
- `SettingsView.tsx`：「目錄預設狀態」下方新增一列，`Seg boxed`，說明文字照規格 §4.2
- `lib/note-theme-prepaint.ts`：`NotePaint` 加 `vizDefault`，`notePaint()` 夾值規則與 `readPrefs()` 相同；`applyNotePaint()` 在 `"author"` 時移除、其他值時寫 `#nc-scroll[data-viz-default]`。**函式仍須自足**
- `scripts/checks/note-theme-prepaint.mjs`：加 `vizDefault` 的對照（壞 JSON、未知值、三個合法值）

### 5. `lib/viz-fold.ts`（新，§8）

模組頂層不碰 `window`／`document`、不 import `@/…`（官網直接 import）。匯出 `enhanceVizFold(root: ParentNode)`：

- 事件委派：點 `.nc-viz__fold` 切換 figure 的 `is-fold`／`is-open`（手動狀態優先於 `data-nc-fold` 與 `data-viz-default`），同步 `aria-expanded`、摘要列 `hidden`、`.nc-viz__b` 的 `inert`
- 載入時（呼叫當下）依計算後的狀態同步上述三個屬性：讀 `getComputedStyle` 或依 `data-nc-fold`＋最近的 `[data-viz-default]` 以 `vizInitialFold` 算（擇一，與 CSS 一致為準）
- hash 自動展開：載入時與 `hashchange` 時，`location.hash` 指到的元素若在收合中的外框裡，展開該外框
- 不記任何狀態（Q1）
- app：筆記頁底部的 `<script>` 呼叫 `enhanceVizFold(document)`

### 6. 樣式（`global.css` prose 區段，`.nc-viz` 之後）

- `.nc-viz__fold`（高 28；手機 44）、`.nc-viz__cv` 旋轉、`.nc-viz__sum`（em 單位、`--wb-ink-3`）
- `.nc-viz__b { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 240ms var(--wb-np-ease) }`、`.nc-viz__bi { overflow: hidden; min-height: 0 }`
- 初始狀態的四條規則（規格 §4.2）：`[data-nc-fold]`、`[data-viz-default=expanded] [data-nc-fold]`、`[data-viz-default=collapsed] .nc-viz`、手動 `.is-fold`／`.is-open` 優先
- 收合時隱藏 `figcaption`、顯示摘要列
- `@media print`：一律展開、隱藏收合鈕；`prefers-reduced-motion`：不做高度動畫
- 不新增 token、不出現色碼字面值

### 7. 官網（Q9）

- `site/src/lib/nc-enhance.ts` 呼叫 `enhanceVizFold`
- 確認 `site/scripts/sync-nc-prose.mjs` 抽得到第 6 項的樣式（樣式若不在 prose 區段的抽取範圍內，調整位置）
- 官網沒有 `data-viz-default`，自然依作者設定

### 8. 目錄

確認 `Toc.tsx` 的 ResizeObserver 涵蓋內文高度變化；收合後捲動高亮要重新計算，沒有就補。

## 不做

- 放大檢視的改版（Task 167）
- mdx-writer／SKILL／note-scanner（Task 168）

## 驗收

- [ ] `npm run check:wb` 通過（含 `mermaid-codeblock`、`note-theme-prepaint` 的新斷言）
- [ ] `npx tsc --noEmit` 錯誤數不增加；`npx astro build` 通過
- [ ] 手動加一篇暫存筆記（不 commit）：三種外框（生成元件、PluginView、Mermaid），其中一張 `collapsed`
  - 預設收合的圖：載入時是收合的、元件未 hydrate、Mermaid 未畫；展開後正常
  - 設定頁切「全部展開」「全部收合」，重新開筆記，第一次繪製就是對的狀態（關掉 JS 快取、慢速網路各看一次），捲動還原位置正確
  - 鍵盤：Tab 到收合鈕、Enter／Space 切換；收合時 Tab 不會進入內容
  - hash 指到收合內容時自動展開；列印預覽全部展開
- [ ] 官網 `npm run build` 通過，筆記頁示範可以收合
- [ ] 沒有外框的筆記頁 HTML 與改動前相同（除了版號／CSS hash）
