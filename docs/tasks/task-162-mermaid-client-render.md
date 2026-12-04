# Task 162 — 瀏覽器端渲染：lazy 載入、配色、錯誤、放大檢視

> 規格 [notecraft-mermaid.md](../notecraft-mermaid.md) §5、§6、§7；Q6–Q7 定案（§13.2）。
> 依賴 [Task 161](task-161-mermaid-deps-codeblock.md) 的 DOM。

## 範圍

### 1. `src/lib/mermaid-render.ts`（新檔）

```ts
export function enhanceMermaid(scope: ParentNode, opts?: { root?: Element | null; zoom?: boolean; slug?: string }): () => void
export const MMD_TOKENS: Record<string, string>   // mermaid 變數 → --wb-* token（§6 的表）
```

- 模組頂層**不碰** `window`／`document`；`import("mermaid")`、`import("react-dom/client")`、`import("@/components/islands/VizZoom")` 一律在函式裡動態載入
- 範圍內沒有 `[data-nc-mermaid]:not([data-state])` 就立刻回傳空的清除函式
- 流程照規格 §5.2：IntersectionObserver（`root` 預設 `null`、`rootMargin: "600px 0px"`）→ `data-state="loading"` → 單一 Promise 佇列 → 第一次執行時 `await document.fonts.ready`、`import("mermaid")`、`initialize()` → `mermaid.render("nc-mmd-<n>-svg", src)` → SVG 放進 stage、`data-state="ok"`、移除 `aria-busy`
- 原始碼讀備援程式碼塊複製鈕的 `data-code`（`.nc-cb .nc-cb__copy`），不另存
- `initialize` 只做一次（模組內的 Promise 快取）；設定照規格 §5.6：`startOnLoad: false`、`securityLevel: "strict"`、`theme: "base"`、`flowchart.htmlLabels: false`（Q7）
- `themeVariables` 由 `MMD_TOKENS` 對照 `getComputedStyle(scope 所在的元素)` 讀出；讀到空字串的 token 略過（不傳空值給 mermaid）
- `fontFamily` 讀 `--font-sans`
- 清除函式：`disconnect` 所有 observer、卸載已掛的 VizZoom root（`root.unmount()`），不還原已畫好的圖

### 2. 錯誤（§7）

- `render` throw → `data-state="error"`、stage `hidden`、`.nc-mmd__err` 填「Mermaid 語法錯誤：」＋訊息第一行（截 160 字，完整訊息放 `title`）、備援 `.nc-cb` 移除 `hidden`
- 清掉 mermaid 留在 `document.body` 的暫存元素（`#d<renderId>` 等，以實測為準）
- `console.warn` 一次，帶 `nc-mmd-<n>`
- 不掛放大

### 3. 放大檢視（§5.5）

- `opts.zoom` 為真且渲染成功時，在 `[data-nc-mmd-zoom]` 以 `createRoot` 掛 `<VizZoom id={`${slug}-mermaid-${n}`} kind="Mermaid" type={圖種} caption={figcaption 文字} codeLabel="mermaid" icon="diagram" />`
- `VizZoom.tsx`：`icon` 的型別加 `"diagram"`，對應 lucide `Workflow`；**其他行為不改**
- 確認匯出 PNG 正常、檔名是 `<slug>-mermaid-<n>.png`

### 4. 筆記頁接線

- `src/pages/notes/[...slug].astro` 底部 `<script>`：`enhanceMermaid(document, { root: document.getElementById("nc-scroll"), zoom: true, slug })`；slug 由頁面既有的資料屬性取得（沒有就在 `#nc-scroll` 或 `.np-page` 上加一個 `data-slug`）
- 放在既有的程式碼塊複製鈕處理**之後**（標題列複製鈕沿用 `.nc-cb__copy` 的綁定）

### 5. 校正

- 預留高度係數：用 fixture（Task 164 的範例先手寫在暫存筆記）量五種圖的實際高度，調整 `mermaidHeight` 的係數與上下限，斷言跟著改
- 配色：flowchart、sequence、gantt、class、state 五種圖在 np-d／np-o 目測，必要時調整 `MMD_TOKENS`（只換 token，不寫色碼）
- Q7：中文長標籤（30 字以上）在 `htmlLabels: false` 下的表現；不理想就改 `true` 並驗證放大與匯出 PNG，結果寫進實作記錄

### 6. 斷言

`scripts/checks/mermaid-codeblock.mjs` 加：`MMD_TOKENS` 的每個 token 都在 `workbench.css` 的 `:root` 有定義；`mermaid-render.ts` 原始碼頂層（函式外）不出現 `window`、`document`（文字檢查即可）。

## 不做

- 官網（Task 163）
- 自動測試瀏覽器端渲染（以 preview 人工驗證）

## 驗收

- [ ] V3：沒有 mermaid 的筆記頁不請求 mermaid chunk（preview 的 network 與 `dist/` HTML 都看）；記下有 mermaid 時的 chunk 大小（gzip）
- [ ] V4：五種圖、中文標籤、code-group 第二分頁切換後才畫、收合的 details 展開後才畫、include 嵌入處有圖、預覽卡是佔位
- [ ] V5：錯誤語法顯示錯誤訊息＋程式碼塊；`document.body` 沒有殘留暫存元素
- [ ] V6：放大、平移縮放、關閉復原、匯出 PNG
- [ ] V7：捲到中段重新整理，位置不跳（Chrome）
- [ ] V8：np-d／np-o 截圖
- [ ] `npm run check:wb`、`npx tsc --noEmit`（不增加）、`npx astro build` 通過
- [ ] 驗畫面前確認 Browser pane 可見（隱藏時 IntersectionObserver 與 `client:visible` 都不會觸發）
