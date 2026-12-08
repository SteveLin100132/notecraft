# Task 167 — 放大檢視改版：只蓋主區、兩種模式、頁面化外觀

> 規格 [notecraft-viz-frame.md](../notecraft-viz-frame.md) §5、§6、§7、§8、§10；Q5、Q6、Q7、Q8、Q11 定案（§15.2）、z-index 補充（§15.3）。
> 依賴 [Task 165](task-165-viz-frame-pure-canvas.md)（`zoomRect`／`zoomTitle`／`zoomInitialMode`、`CanvasViewport` 的 `skin`／`controls`）與 [Task 166](task-166-viz-frame-fold.md)（`.nc-viz__bi` 包層、`title` prop）。
> 設計稿：Claude Design 畫布「NoteCraft 放大檢視 視覺方案」的方案 1。

## 範圍

### 1. `VizZoom.tsx` 改寫

保留觸發鈕（`ZoomButton`）的位置與文字；覆蓋層整個重寫。

- **適合寬度（預設，§5.1）**：不搬 DOM。figure 加 `nc-vz is-fit`，以 `zoomRect()` 算出的矩形寫成 `position: fixed` 的 `top／left／width／height`；`resize` 與 `.wb-main` 的 ResizeObserver 觸發時重算
- **自由縮放**：把 `data-nc-viz-body` 搬進 `CanvasViewport`（`skin="workbench"`、`controls="external"`），沿用 `AdoptedNode` 的搬移與歸還；切回適合寬度時節點回到 `.nc-viz__bi`
- **初始模式**：`zoomInitialMode(.wb-main 的寬度)`（≤ 860 直接自由縮放；平板先適合寬度）
- **Header／Toolbar（§6.2、§6.3）**：React portal 到 figure 內新的掛載點（在 `.nc-viz__h` 之前，開啟時才渲染），直接用 `.wb-hd`、`.wb-crumb`、`.wb-hd-title`、`.wb-pill`、`.wb-btn-ghost`、`.wb-btn-solid`、`.wb-tb`、`.wb-tb-group`、`.wb-tb-lbl`、`.wb-tb-div`、`.wb-seg` 的既有 class
  - 麵包屑：筆記標題（`.md-head h1`）› figure 之前最近的 H2（沒有就省略）› 放大檢視；在瀏覽器端從 DOM 取
  - 標題：`zoomTitle({ title, caption, kind, id })`，`tabindex="-1"`，開啟時取得焦點
  - 動作：匯出 PNG、複製提示詞（有 prompt 時）、開啟檢視頁（資料檔）、回到本文（solid，附 Esc）
  - Toolbar：檢視（適合寬度／自由縮放）；縮放群組只在自由縮放出現（−、百分比、＋、符合畫面，接 `CanvasViewport` 的 ref API 與 `onScaleChange`）；**不顯示元件寬度**（Q5）
- **內容區（§6.5）**：適合寬度是 `--wb-bg` 底、置中最寬 1600、白卡＋卡片下方的 caption；自由縮放不顯示 caption（Q5）
- **原位佔位（§5.3）**：開啟前在 figure 前插入等高的 `.nc-viz-parked[data-nc-viz-parked]`（「已在放大檢視開啟」＋「回到這裡」按鈕），關閉時移除
- **背後捲動（§5.4）**：開啟時 `#nc-scroll` 設 `overflow: hidden`（記住原值）、放大層捲動容器 `overscroll-behavior: contain`；**拿掉**鎖 `body` 的程式
- **Escape 與焦點（§5.5）**：改用 `pushEscape(close)`，拿掉 capture 階段的 `keydown`；關閉時焦點回到觸發鈕或佔位的「回到這裡」；`role="dialog"`、**不設 `aria-modal`**、不對殼設 `inert`（Q6）
- **不寫歷史（Q7）**：不改網址、不 `pushState`
- **開啟動畫（§6.4）**：`clip-path: inset()` 從佔位的矩形到 0，220ms `--wb-np-ease`；reduced-motion 時 120ms 淡入
- **手機（§5.6）**：Header 隱藏檔名 pill 與次要按鈕（收進「⋯」，用既有的 MoreMenu 樣式），只留「回到本文」
- **PNG 匯出**：離屏副本、固定 1600 寬、白底、`pixelRatio: 2`，與模式無關，邏輯不改
- 派發 `nc-vizzoom` 事件（`detail: { open: boolean }`），給 `Toc` 暫停捲動高亮

### 2. Mermaid 與 plugin

- `lib/mermaid-zoom.ts`：傳入 `title`（無則由 `zoomTitle` 退回 caption）；適合寬度時 `.nc-mmd svg` 解除 `max-width`
- ER 內嵌：**不改**（Q8）。驗證兩個 Esc 順序（§8.1）

### 3. 樣式（`workbench.css` 結尾的筆記頁區段）

- `nc-vz-` 前綴：放大層、適合寬度的內容區與白卡、佔位、手機規則；必須在 860px 媒體規則之前
- z-index **900**（§5.2），更新階梯註解：「900 = 視覺化放大層（.nc-vz）」
- 只引用 `--wb-*`／`--wb-gr-*` 既有 token，不出現色碼字面值；每條動畫都有 reduced-motion 對應

### 4. `Toc.tsx`

監聽 `nc-vizzoom`：開著時不更新捲動高亮，關閉後重算一次。

### 5. 斷言（`check:wb`）

- 新增 `scripts/checks/viz-zoom-css.mjs`（或併進 `wb-critical-css.mjs`）：`.nc-main-pane`、`#nc-scroll`（`.wb-body`）、`.np-host`、`.np-page`、`.md-art` 的規則裡不得出現 `transform`、`filter`、`perspective`、`will-change: transform`、`contain: paint|layout|strict|content`（§5.2）；`.nc-vz` 的 z-index 是 900；`nc-vz-` 規則在 860px 媒體規則之前
- 實作時確認 `.wb-main`／`.nc-main-pane` 沒有建立 stacking context（`z-index` 搭配 position、`isolation` 等）；有的話記錄在規格 §16 並調整

## 不做

- 收合（Task 166）
- 作者端 Skill／Agent、fixture、文件與發佈（Task 168）

## 驗收

- [ ] `npm run check:wb` 通過；`npx tsc --noEmit` 錯誤數不增加；`npx astro build` 通過
- [ ] 規格 §11.2 第 1、2、4、5、6、7 點逐項手動驗證（1440／1100／800／390；流程圖、寬表格、Mermaid、ER、OpenAPI；three 元件與含 iframe 的元件切換自由縮放前後）
- [ ] 放大層開著時：⌘K 開在上方、toast 看得到、Rail／Sidebar／頁籤可點（點了就換頁）
- [ ] 簡報頁外觀不變（`CanvasViewport` 預設值）
- [ ] 驗畫面前確認 Browser pane 可見（否則 `client:visible` 不會 hydrate）
