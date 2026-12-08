# Task 165 — 純函式與 CanvasViewport 的工作台外觀

> 規格 [notecraft-viz-frame.md](../notecraft-viz-frame.md) §4.2、§4.3、§5.2、§5.6、§6.2、§7、§11.1；Q2、Q3、Q4、Q11 定案（§15.2）。
> Task 166（收合）與 Task 167（放大檢視）都依賴本 Task 的函式與 props。本 Task 結束時，畫面**沒有任何變化**：只有新的純函式、斷言，以及 `CanvasViewport` 的新 props（預設值等於現況）。

## 為什麼先做這一步

收合的摘要、放大層的標題、位置、初始模式，SSR 與瀏覽器都要算出同一個結果，先做成純函式並以斷言鎖住。`CanvasViewport` 是簡報端的元件，先在不改預設外觀的前提下開出 `skin`／`controls`，Task 167 才能直接接上 Toolbar。

## 範圍

### 1. `src/lib/viz-frame.ts`（新）

只能 `import type`、無 JSX、不碰 `window`／`document`（`scripts/checks` 以 strip-types 直接載入）。

- `vizSummary(caption?: string): string | null`：取到第一個「。」（含）為止，去頭尾空白；超過 80 字截斷並補「…」；空字串或沒有 caption 回 `null`（呼叫端顯示固定提示「已收合，點標題左側展開」，提示文字也匯出成常數 `VIZ_FOLD_HINT`）
- `zoomTitle({ title, caption, kind, id }): string`：`title` → `vizSummary(caption)` 去掉句尾「。」→ `` `${kind} · ${id}` ``
- `vizInitialFold(authorFold: boolean, vizDefault: "author" | "expanded" | "collapsed"): boolean`：規格 §4.2 的對照表（只給斷言與 `viz-fold.ts` 同步 aria 用；實際初始狀態由 CSS 決定，兩者必須一致）
- `zoomInitialMode(mainWidth: number): "fit" | "free"`：`mainWidth <= 860` → `"free"`，其餘 `"fit"`（Q11：只看主區寬度，平板 860–1100 是 `"fit"`）
- `zoomRect(main: Rect, tabBar: Rect | null): Rect`：放大層要蓋的矩形 = `main` 扣掉頁籤列（`tabBar` 為 `null` 或高度 0 時從 `main.top` 開始）；`Rect` 是 `{ top, left, width, height }`
- 常數 `VIZ_NARROW = 860`、`VIZ_SUMMARY_MAX = 80`

### 2. `src/components/deck/CanvasViewport.tsx`

新增兩個 props，**預設值等於現況**，簡報端呼叫一律不必改：

- `skin?: "deck" | "workbench"`（預設 `"deck"`）：`"workbench"` 時
  - 畫布底色 `var(--wb-gr-canvas)`、單層 22px 點陣 `var(--wb-gr-grid)`（與 `.gr-svg` 相同的 `radial-gradient`），不畫兩層格線
  - 紙張：`var(--wb-panel)`、`1px solid var(--wb-line)`、圓角 10、陰影 `var(--wb-gr-shadow-float)`
  - 不畫邊界遮罩（scrim）
- `controls?: "builtin" | "external"`（預設 `"builtin"`）：`"external"` 時不畫內建縮放控制；以 `forwardRef`＋`useImperativeHandle` 暴露 `{ zoomIn(), zoomOut(), fit() }`，並新增 `onScaleChange?: (scale: number) => void`
- 平移、縮放、fit、元件互動優先的行為**一律不改**；`dark` 與 `skin="workbench"` 同時傳時以 `skin` 為準（放大檢視不會傳 `dark: true`）

### 3. 斷言 `scripts/checks/viz-frame.mjs`（併入 `check:wb`）

- `vizSummary`：一句、兩句、沒有「。」、剛好 80 字、81 字、全形空白開頭、`undefined`
- `zoomTitle`：三層退回各一例
- `vizInitialFold`：3 × 2 的對照表全部列出
- `zoomInitialMode`：859、860、861、1100
- `zoomRect`：有頁籤列、`tabBar = null`、頁籤列高度 0
- `package.json` 的 `check:wb` 串上這支（放在 `mermaid-codeblock.mjs` 之前）

## 不做

- 任何 DOM、樣式、設定頁（Task 166、167）
- 改 `VizZoom` 的呼叫端（Task 167 才傳 `skin`／`controls`）

## 驗收

- [ ] `npm run check:wb` 通過（含新斷言）
- [ ] `npx tsc --noEmit` 錯誤數不增加；`npx astro build` 通過
- [ ] 簡報頁（任一篇有 deck 的筆記）與現在的放大檢視外觀**完全不變**（前後截圖對照）
- [ ] 暫時在本機把 VizZoom 改傳 `skin="workbench" controls="external"`（不 commit），確認畫布外觀與 ref API 可用
