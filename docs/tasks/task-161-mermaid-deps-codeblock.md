# Task 161 — 依賴與 build 期 DOM：codeblock 的 mermaid 分支

> 規格 [notecraft-mermaid.md](../notecraft-mermaid.md) §2、§4、§8；Q1–Q5 定案（§13.2）。
> Task 162 的瀏覽器端渲染、Task 163 的官網都讀這裡輸出的 DOM。本 Task 結束時，mermaid 圍欄在頁面上是**外框＋骨架**，還不會畫圖。

## 為什麼先做這一步

DOM 是 build 期與瀏覽器端的唯一介面：骨架高度、原始碼放哪、佔位怎麼出，全部在這裡決定並以斷言鎖住。之後 Task 162 只需要「找到 `[data-nc-mermaid]`、讀原始碼、把圖放進 stage」。

## 範圍

### 1. 依賴（Q1–Q3）

- `package.json`：`dependencies` 加 `"mermaid": "^12.4.1"`；`engines.node` 改 `">=22.12.0"`
- `npm install` 後記下 `node_modules` 增加的大小（`du -sh` 前後對照），寫進本檔「實作記錄」與規格 §14
- 確認 `lib/update-check.ts` 的 `nodeNeedOf()` 讀新的 `engines` 字串正常（`check:upd` 有涵蓋就好，沒有就補一組斷言）

### 2. `src/lib/remark-notecraft-codeblock.ts`

- `import "./code-tokenize"` 補上副檔名 `.ts`（斷言要以 strip-types 直接載入本檔；確認 Astro build 與官網 `nc-render.ts` 仍正常）
- `lang` 不分大小寫為 `mermaid` → 走新的 `buildMermaid(node, ctx)`，其餘圍欄**輸出完全不變**
- 輸出規格 §4.2 的 `<figure class="nc-viz nc-mmd" data-nc-mermaid data-pagefind-ignore>`：
  - 標題列：`workflow` 圖示（以既有 `icon()` 輸出，lucide 的 path 照抄）＋「Mermaid」＋`· <圖種>`；複製鈕同時帶 `nc-viz__btn nc-cb__copy`、`data-code` 為原始碼、標籤 `data-copy="複製原始碼"`；空的 `<span class="nc-mmd__zoom" data-nc-mmd-zoom>`
  - 內容：`<div data-nc-viz-body>` 內依序是 `.nc-mmd__stage`（`style="--mmd-h: …px"`、`aria-busy="true"`）、`<p class="nc-mmd__err" role="alert" hidden>`、以既有 `buildCodeBlock` 產生、外加 `hidden` 的備援 `.nc-cb`
  - `title="…"`（沿用 `parseTitle()`）→ `<figcaption class="nc-viz__c">`
  - `data-nc-mmd-n`：同一份文件第 n 個 mermaid（0 起算）；計數器放在 transformer 每次執行的區域變數，不放模組層
- **圖種**：第一個非空、非 `%%` 開頭的行的第一個字（`flowchart`、`graph`、`sequenceDiagram`…）；取不到就不輸出 `· …`。寫成匯出的純函式 `mermaidKind(src)`
- **預留高度**：匯出 `mermaidHeight(lines)` = `clamp(160, lines × 28, 480)`（px，整數）；係數在 Task 162 校正，本 Task 只要函式與斷言
- **預覽卡模板裡的 mermaid**（§8、Q4）：走訪時帶著「最近的 `data-nc-def-templates` 祖先」與「最近帶 `data-href` 的祖先」。在模板內時改輸出既有的 `.nc-inc-ph` 佔位：文字「此處有 Mermaid 圖，請至原文檢視」、連結 `href` 用模板節點的 `data-href`（**已經是 `withBase` 過的值**，不要再加 base；與 defs 核心自己的佔位走同一條路徑，確認 `remarkNotecraftBase` 不會重複加前綴）。不輸出 `data-nc-mermaid`
  - 模板節點的 `data-href` 是 `templateFor()` 本來就有的屬性，**defs 核心不需要改**（規格 §15 原本列了 defs 核心，以此為準）

### 3. 樣式（`global.css` prose 區段，緊接 `.nc-viz` 之後）

- `.nc-mmd__stage`：`height: var(--mmd-h)`，骨架底色與 shimmer 沿用 `--wb-sk`／`--wb-sk-hi`／`--wb-sk-period`（與 Loading v1.8.0 相同的動畫），`prefers-reduced-motion` 時不動
- `[data-state="ok"] .nc-mmd__stage`：`height: auto`；內部 `svg { max-width: 100%; height: auto; display: block; margin: 0 auto }`
- `.nc-mmd__err`：一行，`--wb-danger-ink`，em 單位
- `.nc-mmd__zoom`：空的時候不佔空間；位置在標題列最右（與 VizZoom 在 `.nc-viz__h` 的位置相同）
- 不新增 token、不出現色碼字面值；尺寸用 em

### 4. 斷言 `scripts/checks/mermaid-codeblock.mjs`（併入 `check:wb`）

以 unified＋remark-parse＋remark-directive 跑 codeblock 外掛（照 `note-page-remark.mjs` 的寫法），斷言：

- figure 的 class、`data-nc-mermaid`、`data-pagefind-ignore`、`data-nc-mmd-n` 依序 0、1
- `mermaidKind`：`flowchart LR`、`graph TD`、開頭有 `%%{init}%%` 與空行、`sequenceDiagram`、空字串
- `mermaidHeight`：1 行 → 160、10 行 → 280、100 行 → 480
- `title="…"` 出現在 figcaption；沒有 title 時沒有 figcaption
- 複製鈕的 `data-code` 等於原始碼；備援 `.nc-cb` 帶 `hidden`
- ```` ```MERMAID ```` 大寫也命中；```` ```ts ````、```` ```diff ```` 的輸出與改動前**逐字相同**（先在改動前存一份快照字串進斷言）
- 模板內：放進一個帶 `data-nc-def-templates` 的容器、裡面一層帶 `data-href="/notes/x#def-a"`，輸出 `.nc-inc-ph` 且連結是該值、沒有 `data-nc-mermaid`

## 不做

- 瀏覽器端渲染、配色、錯誤狀態、放大檢視（Task 162）
- 官網（Task 163）

## 驗收

- [ ] `npm run check:wb` 通過（含新斷言）
- [ ] `npx tsc --noEmit` 錯誤數不增加；`npx astro build` 通過
- [ ] 在任一篇筆記暫時加一個 mermaid 圍欄（不 commit），`npm run dev` 看到外框＋骨架、標題列「Mermaid · flowchart」，np-d／np-o 各看一次
- [ ] 沒有 mermaid 的筆記頁 HTML 與改動前相同（除了版號／CSS hash）
- [ ] `site/` 的 `npm run build` 仍通過（codeblock 的 import 改了副檔名）
