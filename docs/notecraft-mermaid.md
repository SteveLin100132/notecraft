---
Project Name: NoteCraft — 筆記內文的 ```mermaid 圍欄渲染成圖
文件類型: Design Document
文件版本: v0.1.0
開發模式: Waterfall
技術選型: 新增依賴 `mermaid`（12.x，瀏覽器端 lazy 載入）；其餘沿用既有技術棧
文件狀態: 已實作（2026-12-04，notecraftapp v1.17.0）—— Task 161–164 完成，與規格不同之處與驗證結果見 §16
文件作者: 建宇
建立日期: 2026-12-04
更新日期: 2026-12-04
依賴文件: docs/notecraft-workbench-note-page.md（prose 區段、`.nc-viz` 外框、np-d／np-o）、docs/notecraft-workbench-define-ref.md（嵌入與預覽卡）、docs/notecraft-workbench-loading-transitions.md（捲動還原）、docs/notecraft-generated-three.md（新增大型依賴的先例）
分支: feat/mermaid-codeblock
預計版本: notecraftapp 1.17.0（minor：新增能力；沒有 mermaid 的筆記不受影響）
---

# NoteCraft — ```mermaid 圍欄渲染成圖 設計文件

作者在筆記裡寫的 ```` ```mermaid ```` 圍欄，讀的時候直接看到圖，不是程式碼。

這份文件先盤點現況（§2），再說明為什麼選瀏覽器端渲染（§3），接著逐項設計：build 期輸出的 DOM（§4）、瀏覽器端渲染（§5）、配色（§6）、錯誤（§7）、嵌入與預覽卡（§8）、官網（§9）。

---

## 1. 目標與非目標

### 1.1 目標

1. 筆記內文（`.md`／`.mdx`）的 ```` ```mermaid ```` 圍欄在筆記頁畫成 SVG 圖
2. 套用和 AI 生成元件同一套 `.nc-viz` 外框，可以用放大檢視（VizZoom）
3. 沒有 mermaid 的頁面完全不下載 mermaid；有的頁面，圖捲到附近才渲染
4. 配色跟著 `--wb-*` token，np-d／np-o 兩種主題下都協調
5. 語法錯誤時退回程式碼塊，並顯示一行錯誤訊息
6. `::include` 嵌入處照常畫圖；預覽卡顯示佔位
7. 主專案、npx viewer（`view`／`serve`／`build`）、官網文件頁的示範都能用

### 1.2 非目標

- **AI 生成路線不變**：`@ai-visualize`、content-visualize Skill 與四個 Subagent 仍然只用手寫 SVG 等既有選型，**不產出 mermaid**（PRD v0.8.0「全面移除 Mermaid」的決定針對的是 AI 生成，維持不變）。mermaid 是給作者自己手寫的
- 不做 build 期轉 SVG（理由見 §3）
- 不做暗色模式（筆記頁本來就沒有）
- 簡報（deck）不支援：`<Code>` 原子照舊顯示程式碼
- 不提供 mermaid 的 `click` 回呼、HTML 標籤（`securityLevel: "strict"`，§5.6）
- 不做 mermaid 語法的 build 期檢查（需要 DOM，§7.2）

---

## 2. 現況盤點

| 項目 | 現況 | 對本需求的意義 |
| --- | --- | --- |
| 圍欄程式碼 | `astro.config.mjs` 設 `syntaxHighlight: false`，所有 `code` 節點由 `src/lib/remark-notecraft-codeblock.ts` 改寫成 `.nc-cb`（tokenizer 在 `code-tokenize.ts`）；```` ```diff ```` 也是在這支以 lang／meta 分支處理 | mermaid 在同一支加一個分支，與 diff 同一種做法 |
| 管線順序 | remarkMath → remarkDirective → **Defs** → Directives → Mark → AiMarkers → **Codeblock** → NotesAssets → Base | Codeblock 在 Defs 之後，`::include` 搬進來的 mermaid、預覽卡模板裡的 mermaid 都會經過它（§8） |
| 現在的 mermaid | 顯示成一般程式碼，語言標籤 MERMAID；官網 `site/src/content/docs/writing/code-blocks.mdx:62` 寫明「不會畫成圖」 | 官網那一句要改（§9） |
| 新依賴的先例 | KaTeX：`katex`／`rehype-katex` 在 `dependencies`，CSS 只在 `notes/[...slug].astro` 載入 | mermaid 同樣是 app 本體依賴，**不是**生成元件白名單（`generated-component-whitelist.ts`）的事 |
| 放大檢視 | `VizZoom`（React island）由 `GeneratedFrame.astro` 以 `client:visible` 掛在 `.nc-viz__h`；開啟時以 `closest("figure").querySelector("[data-nc-viz-body]")` 找內容、把 DOM 節點搬進 `CanvasViewport` | remark 只能輸出 HTML，掛不了 Astro island。改由瀏覽器端在圖畫好後以 `createRoot` 掛 VizZoom（§5.5）；VizZoom 找內容的方式不必改 |
| 筆記頁增強 | `notes/[...slug].astro` 底部的 `<script>` 處理分頁、提示、程式碼註解、複製鈕；官網 `site/src/lib/nc-enhance.ts` 是它的移植 | 渲染邏輯寫成共用模組，兩邊各呼叫一次（§5.1、§9） |
| 捲動還原 | 主區結尾的 inline script 在第一次繪製前還原捲動位置 | 圖晚於還原才畫好，**上方的圖改變高度會讓畫面跳動**（§5.4） |
| 搜尋 | pagefind 在 build 期索引 HTML | 圖是瀏覽器端畫的，索引只看得到原始碼（§4.3） |
| 主題 | 筆記頁只有 np-d（品牌、預設）／np-o（經典），沒有暗色；字級 `--md-fs` | 配色只要做一組（§6） |

另外三件需求沒提、但影響設計的事：

1. **安裝體積**：`mermaid@12.4.1` 本身 unpacked 約 131 MB（`dist/` 有多種打包格式與 source map），另有 cytoscape、elkjs、chevrotain、`katex@^0.18`（app 用 `^0.16`，會裝兩份）等依賴。three 是 21 MB，這次是它的好幾倍，每個 npx 使用者每次升版都要下載一次（§12 Q1）。
2. **Node 版本**：`mermaid@12` 的 `engines.node` 是 `>=22.12.0`，app 是 `>=22.0.0`。npm 預設只警告（EBADENGINE），但 22.0–22.11 的使用者裝得起來、不保證能用（§12 Q2）。
3. **瀏覽器端 bundle**：mermaid 的 ESM 入口（`mermaid.core.mjs`）依圖種動態載入，Vite 會拆成核心＋各圖種 chunk。實際大小在 Task 162 實測、記進 §14。

---

## 3. 做法選擇（已確認：瀏覽器端 lazy 載入）

| | A. 瀏覽器端 lazy 載入（採用） | B. build 期轉 SVG（rehype-mermaid／mermaid-cli） | C. 作者自己先轉成 SVG 再 commit |
| --- | --- | --- | --- |
| 沒有 mermaid 的頁面 | 0 KB | 0 KB | 0 KB |
| 有 mermaid 的頁面 | 多載 mermaid chunk | 0 KB JS | 0 KB |
| Netlify build | 不必改 | 要裝 Chromium（約 150 MB），缺系統函式庫就會壞 | 不必改 |
| viewer 安裝 | 多一個 npm 依賴（§2 第 1 點） | **每個 viewer 都要下載 Chromium**，Windows／公司網路容易失敗 | viewer 也要有轉檔工具 |
| SSR／hydration | 不是 Astro island，只是 `<script>`；沒有 hydration 問題 | SSR 直接有圖 | 有圖 |
| 吃 `--wb-*` token | 執行時讀 token 傳給 mermaid | 只能 build 期寫死色值 | 寫死在檔案裡 |

B 的成本落在每個 viewer 的 build 環境，和 `npx notecraftapp` 即開即用衝突；C 讓改圖多一道手續。A 的成本只落在有 mermaid 的頁面，與 KaTeX「只在筆記頁載入」同一個精神。

---

## 4. build 期：codeblock 的 mermaid 分支

### 4.1 判定

`lang` 不分大小寫等於 `mermaid` 時進入此分支；`{1,3}` 行號高亮、`(n)!` 註解標記對 mermaid 無意義，忽略。`title="…"` 沿用 `parseTitle()`，當作圖說（figcaption）。

### 4.2 輸出的 DOM

```html
<figure class="nc-viz nc-mmd" data-nc-mermaid data-pagefind-ignore>
  <div class="nc-viz__h">
    <span class="nc-viz__k">
      <span class="nc-viz__ic"><svg …workflow 圖示…/></span> Mermaid
      <span class="nc-viz__ty">· flowchart</span>
    </span>
    <button type="button" class="nc-viz__btn nc-cb__copy" data-code="…原始碼…" aria-label="複製 Mermaid 原始碼">
      …<span class="nc-cb__copy-label" data-copy="複製原始碼" data-copied="已複製">複製原始碼</span>
    </button>
    <span class="nc-mmd__zoom" data-nc-mmd-zoom></span>   <!-- 瀏覽器端掛 VizZoom -->
  </div>
  <div class="nc-viz__b">
    <div data-nc-viz-body>
      <div class="nc-mmd__stage" style="--mmd-h: 312px" aria-busy="true"></div>  <!-- 圖畫在這裡 -->
      <p class="nc-mmd__err" role="alert" hidden></p>
      <div class="nc-cb" data-lang="mermaid" hidden>…完整的程式碼塊…</div>   <!-- 錯誤時顯示 -->
    </div>
  </div>
  <figcaption class="nc-viz__c">{title}</figcaption>   <!-- 有 title= 才輸出 -->
</figure>
```

- **圖種標籤**：取第一個非註解（`%%`）、非空行的第一個字（`flowchart`／`graph`／`sequenceDiagram`／`gantt`…），build 期用正規式取得，取不到就不顯示 `· …`
- **複製鈕**同時帶 `nc-cb__copy` class，直接沿用筆記頁與官網既有的複製處理（`data-code`、標籤的 `data-copy`／`data-copied`），不另寫一份
- **備援程式碼塊**直接呼叫既有的 `buildCodeBlock` 產生（含行號與自己的複製鈕），平常 `hidden`、錯誤時才顯示（§7）
- **預留高度** `--mmd-h`：以原始碼行數估算（§5.4），不讀任何執行期資訊
- 圖示用 lucide 的 `workflow`，以 codeblock 既有的 `icon()` 輸出，不新增元件
- `id`：同頁第 n 個 mermaid 為 `nc-mmd-<n>`（從 0 起算，與 `nc-tab-0-0` 同一種計數），給 mermaid 的 render id 與 PNG 檔名用

### 4.3 搜尋索引

整個 `<figure>` 帶 `data-pagefind-ignore`：原始碼的 `-->`、`[`、`:::` 等語法對搜尋只是雜訊，標題列的「Mermaid · flowchart」也沒有搜尋價值（§12 Q5）。

### 4.4 樣式位置

`.nc-mmd*` 規則放在 `global.css` 的 prose 區段（`prose styles for MDX note bodies` 與 `unstyled button reset` 之間）、緊接 `.nc-viz` 之後，官網 `sync-nc-prose.mjs` 才抽得到。尺寸用 em（跟著 `--md-fs`）；顏色只引用既有 token，不新增色碼。

---

## 5. 瀏覽器端渲染

### 5.1 共用模組 `src/lib/mermaid-render.ts`

```ts
export function enhanceMermaid(scope: ParentNode, opts?: { root?: Element | null; zoom?: boolean }): () => void
```

- 筆記頁：底部 `<script>` 呼叫 `enhanceMermaid(document, { root: #nc-scroll, zoom: true })`
- 官網：`nc-enhance.ts` 的 `enhanceNote(scope)` 裡呼叫，回傳的清除函式併入既有的 `Off[]`
- 頁面上沒有 `[data-nc-mermaid]` 就直接 return，**不 import 任何東西**；mermaid 只經由函式內的 `import("mermaid")` 載入，Vite 會拆成獨立 chunk
- 模組頂層不碰 `window`／`document`（SSR 安全；`check:wb` 以靜態檢查斷言）

### 5.2 流程

1. 收集 `[data-nc-mermaid]:not([data-state])`，對每個 `.nc-mmd__stage` 掛 `IntersectionObserver`（root 是 `#nc-scroll`，沒有就是視窗；`rootMargin: "600px 0px"`）
2. 第一次進入範圍：設 `data-state="loading"`，排進**單一佇列**（`mermaid.render` 不保證可並行）
3. 佇列第一次執行時：`await document.fonts.ready`（中文字型沒載完，mermaid 量出來的文字寬度會錯）→ `import("mermaid")` → `initialize()`（§6、§5.6）
4. `await mermaid.render("nc-mmd-<n>-svg", source)` → 把 SVG 放進 stage，`data-state="ok"`、移除 `aria-busy`
5. 失敗 → §7
6. 成功後若 `opts.zoom`，掛 VizZoom（§5.5）

原始碼從備援程式碼塊的複製鈕 `data-code` 讀，不另外存一份。

**隱藏的容器**：`:::code-group` 未選中的分頁、收合的 `:::details` 是 `display: none`，IntersectionObserver 不會觸發，自然等到顯示時才畫。這正好避開 mermaid 在隱藏容器裡量不到尺寸、畫出空白圖的已知問題，不需要另外處理。

### 5.3 SSR 與載入中的樣子

SSR 輸出的 stage 是**骨架**：高度 `var(--mmd-h)`、沿用 Loading 與轉場（v1.8.0）的骨架底色與 shimmer（reduced-motion 時不動）。原始碼不在載入中顯示，避免「先閃一下程式碼再變成圖」（§12 Q6）。

### 5.4 高度與捲動還原

捲動還原在第一次繪製前就做完，圖是之後才畫，所以：

- **預留高度**：`--mmd-h` 由 build 期依行數估算（例：`clamp(160px, 行數 × 28px, 480px)`，係數在 Task 162 用範例圖校正）。估得準，骨架換成圖時高度幾乎不變
- **捲動錨定**：`#nc-scroll` 依賴瀏覽器的 scroll anchoring（Chrome／Firefox 預設開啟），視窗上方的圖改變高度時，畫面不會跳
- 畫好之後 stage 改成 `height: auto`（圖本身以 `max-width: 100%` 縮進內文寬度）

Safari 沒有 scroll anchoring，只能靠預留高度，殘差列為已知限制（§10）。

### 5.5 放大檢視

圖畫好後，在 `[data-nc-mmd-zoom]` 以 `createRoot` 掛 VizZoom：

```tsx
const [{ createRoot }, { default: VizZoom }] = await Promise.all([import("react-dom/client"), import("@/components/islands/VizZoom")]);
createRoot(slot).render(<VizZoom id={`${slug}-mermaid-${n}`} kind="Mermaid" type={kind} caption={title} codeLabel="mermaid" icon="diagram" />);
```

- 這是 `createRoot` 不是 hydrate，slot 在 SSR 是空的，不會有 hydration mismatch
- VizZoom 照舊以 `closest("figure")` 找 `data-nc-viz-body`，**不改它的行為**；唯一的改動是 `icon` 多一個 `"diagram"`（lucide `Workflow`），因為 sparkle 代表 AI 生成、database 代表資料檔，都不適合
- 匯出 PNG（`html-to-image`）對 SVG 一樣可用
- 有 mermaid 的頁面多載 React 與 VizZoom chunk；有 AI 生成元件的頁面本來就會載，沒有的頁面會多約 React 的大小（實測記進 §14）
- 官網示範不掛放大（§9、§12 Q8）

### 5.6 mermaid 設定

```ts
mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",   // 擋 click 回呼與標籤內的 HTML；DOMPurify 清過
  theme: "base",
  themeVariables: fromTokens(),   // §6
  fontFamily: resolved("--font-sans"),
  flowchart: { htmlLabels: false }, // §12 Q7
});
```

圖裡的 `%%{init: …}%%` 指令照 mermaid 預設處理：可以改主題變數，但 `securityLevel` 等安全設定改不了（mermaid 的 secure keys）。

---

## 6. 配色

mermaid 的 `themeVariables` 要的是實際色值（內部用 khroma 計算衍生色），不能寫 `var(--wb-…)`。初始化時以 `getComputedStyle(document.documentElement)` 讀 token 後傳入：

| mermaid 變數 | token | 用途 |
| --- | --- | --- |
| `background` | `--wb-panel` | 圖的底 |
| `primaryColor` | `--wb-dv-blue-softer` | 節點底色 |
| `primaryBorderColor` | `--wb-blue-l` | 節點框線 |
| `primaryTextColor` | `--wb-ink` | 節點文字 |
| `secondaryColor` | `--wb-bg` | 次要節點、subgraph 底 |
| `tertiaryColor` | `--wb-panel` | 第三層 |
| `lineColor` | `--wb-ink-3` | 連線 |
| `noteBkgColor`／`noteBorderColor` | `--wb-dv-gold-soft`／`--wb-gold` | sequence 的 note |
| `errorBkgColor`／`errorTextColor` | `--wb-danger` 系 | 圖內錯誤 |

- 對照表寫成 `mermaid-render.ts` 裡的常數；`check:wb` 斷言表中每個 token 都在 `workbench.css` 的 `:root` 存在
- np-d／np-o 共用一組（兩者的 token 值相同，差的是內文排版）
- 實際對照在 Task 162 以 flowchart／sequence／gantt／class／state 五種圖目測校正

---

## 7. 語法錯誤（已確認：退回程式碼塊＋一行錯誤訊息）

### 7.1 顯示

`mermaid.render` throw 時：

- 設 `data-state="error"`；stage 隱藏
- `.nc-mmd__err` 顯示一行：「Mermaid 語法錯誤：」＋錯誤訊息第一行（截到 160 字，完整訊息放 `title`）。錯誤色用 `--wb-danger-ink`
- 備援 `.nc-cb` 程式碼塊顯示（含行號與複製鈕）
- 不掛放大檢視
- dev 與正式環境一樣；console 只印一次 `console.warn`（帶圖的序號）

mermaid 在錯誤時會往 `document.body` 留下一個暫存的錯誤 SVG，要在 catch 裡清掉。

### 7.2 為什麼 build 期不檢查

mermaid 的 parser 需要 DOM（DOMPurify），在 Node 裡要靠 jsdom 或瀏覽器，等於回到 §3 的 B。作者在 `view`（dev）模式下就會看到錯誤，足夠。

---

## 8. 嵌入與預覽卡

| 位置 | 行為 | 做法 |
| --- | --- | --- |
| 來源頁 | 正常畫圖 | — |
| `::include` 嵌入處（`.nc-inc`） | **正常畫圖** | mermaid 是靜態 DOM、不需要 import，不違反「嵌入處不渲染元件」的原則；`enhanceMermaid(document)` 的範圍本來就涵蓋嵌入內容 |
| 預覽卡（文末 `[data-nc-def-templates]` 的模板） | **佔位** | codeblock 走訪時若祖先是 `data-nc-def-templates`，mermaid 改輸出既有的 `.nc-inc-ph` 佔位（「此處有 Mermaid 圖，請至原文檢視」＋前往原文連結），不輸出 `data-nc-mermaid` |

預覽卡用佔位的理由：`RefLayer` 是複製模板 DOM 進浮層，若要畫圖得在浮層裡再跑一次 mermaid，且浮層尺寸小、會延遲出現。

佔位要連到原文，codeblock 需要知道 define 所在筆記的網址：`templateFor()` 建的模板節點本來就帶 `data-href`（已經 `withBase` 過），codeblock 讀祖先的這個屬性即可，**defs 核心不用改**。

---

## 9. 官網（已確認：一起支援）

- `site/package.json` 加 `mermaid`（與 app 同一個版本範圍）
- `site/src/lib/nc-enhance.ts` 的 `enhanceNote(scope)` 呼叫 `enhanceMermaid(scope, { zoom: false })`；讀者改原文重新渲染時，舊的清除函式會斷開 IntersectionObserver
- `nc-render.ts` 不必改（`REMARK` 已含 codeblock 外掛）
- 官網的 token 是 `.ncp` 底下的 `:root` 改寫，`fromTokens()` 從 scope 元素讀 computed style（不固定讀 `document.documentElement`），兩邊都適用
- `site/src/content/docs/writing/code-blocks.mdx` 改掉「不會畫成圖」，加一個 mermaid 示範；並說明 AI 生成仍不用 mermaid

---

## 10. 風險與已知限制

| 風險 | 緩解 |
| --- | --- |
| 安裝體積大（§2 第 1 點） | §12 Q1；依賴只放 `mermaid` 一個 |
| Node 22.0–22.11 的使用者 | §12 Q2 |
| Safari 上方的圖畫好時畫面跳動 | §5.4 預留高度；殘差接受 |
| mermaid 大版本的破壞性變更（主題變數、DOM） | 版本範圍只收 minor／patch，升 major 另開 task，以 §11 fixture 驗證 |
| 中文字寬量錯、文字被裁 | §5.2 先等 `document.fonts.ready`；§12 Q7 |
| 一頁很多張圖 | lazy＋單一佇列，一次只畫一張 |
| 作者在 AI 生成流程裡也想用 mermaid | §1.2；CLAUDE.md 與 Skill 註明界線（不改 Skill 內容） |

---

## 11. 驗證計畫

| # | 項目 | 做法 |
| --- | --- | --- |
| V1 | build 期 DOM | `scripts/checks/mermaid-codeblock.mjs`：直接跑 codeblock 外掛，斷言 figure 結構、圖種標籤、`--mmd-h`、`title` 圖說、模板內改輸出佔位、非 mermaid 圍欄輸出不變（併入 `check:wb`；codeblock 的相對 import 若沒帶副檔名要補上） |
| V2 | 主專案 build | `npx tsc --noEmit`（看有沒有**新增**錯誤）＋`npx astro build` |
| V3 | 不付成本 | build 後檢查：沒有 mermaid 的筆記頁 HTML 不引用 mermaid／VizZoom 以外的新 chunk；preview 開啟時 network 沒有 mermaid 請求 |
| V4 | 渲染 | fixture 筆記（§11.1）在 preview 逐一確認：五種圖、中文標籤、code-group 分頁切換後才畫、details 展開後才畫、include 嵌入處有圖、預覽卡是佔位 |
| V5 | 錯誤 | 錯誤語法顯示錯誤訊息＋程式碼塊；body 沒有殘留的錯誤 SVG |
| V6 | 放大檢視 | 開啟、平移縮放、關閉復原、匯出 PNG |
| V7 | 捲動還原 | 捲到文件中段 → 重新整理 → 位置不跳（Chrome） |
| V8 | 主題 | np-d／np-o 各截圖一次 |
| V9 | viewer | `npm pack`＋`NOTECRAFTAPP_DEV=1`，`view`／`serve`／`build` 都能畫圖 |
| V10 | 官網 | `site/` build；code-blocks 文件頁的示範能畫、改原文能重畫 |
| V11 | 發版檢查 | `npm run check:wb`、`npm run check:upd`、`npm run check-plugins` |

### 11.1 fixture

`scripts/fixtures/mermaid-sample.mjs [--build] [--out <dir>]`：產生一個工作區，含 flowchart（中文標籤）、sequence（含 note）、gantt、class、state、一個語法錯誤、一個放在 `:::code-group` 第二個分頁、一個放在收合的 `:::details`、一個放在 `::::define` 裡再被另一篇 `::include` 和 `:ref` 引用，以及一篇沒有 mermaid 的對照筆記（V3 用）。

---

## 12. 待釐清問題

| # | 問題 | 建議 |
| --- | --- | --- |
| Q1 | 安裝體積：`mermaid` 本身 unpacked 約 131 MB（加依賴更多），放 `dependencies` 每個 npx 使用者升版都要下載。替代方案是**執行時從 jsDelivr 載入**（安裝 0 MB，但離線、公司內網無法顯示，而且 CDN 會看到誰在讀筆記） | 放 `dependencies`。筆記常在內網或離線讀，圖不能依賴外部 CDN；下載成本一個版本只付一次。Task 161 實測 `node_modules` 實際增加量寫進 §14 |
| Q2 | `mermaid@12` 要求 Node ≥ 22.12.0；要把 app 的 `engines.node` 從 `>=22.0.0` 提高到 `>=22.12.0`，還是改用 `mermaid@11`？ | 提高到 `>=22.12.0`（2024-12 的版本）。11 已不在主線維護；`lib/update-check.ts` 會依 `engines` 提示使用者，CHANGELOG 寫明 |
| Q3 | 版本範圍：`^12.4.1` 或 `~12.4.1`？ | `^12.4.1`（mermaid 的 minor 很少破壞 API）；主題變數有變時以 V8 截圖驗 |
| Q4 | 預覽卡佔位（§8）：顯示「此處有 Mermaid 圖」佔位，或乾脆顯示原始碼？ | 佔位，和元件一致 |
| Q5 | 搜尋索引：整個 figure 加 `data-pagefind-ignore`（§4.3），還是讓原始碼被索引（圖裡的節點文字就搜得到）？ | 不索引；要搜得到的文字應該寫在內文 |
| Q6 | SSR／載入中：顯示骨架（§5.3），還是顯示原始碼？ | 骨架。這個 app 本來就要 JS 才能用，沒有 JS 的情境不必照顧 |
| Q7 | flowchart 用 SVG 文字（`htmlLabels: false`）還是 HTML 標籤（mermaid 預設）？前者匯出 PNG、放大都穩定，但不能換行排版；後者中文長標籤會自動換行 | `htmlLabels: false`，需要換行就在標籤裡寫 `<br>`（strict 下仍允許） —— Task 162 以中文長標籤實測後定案 |
| Q8 | 官網示範要不要也能放大？VizZoom 依賴 app 的 `@/` alias 與簡報的 `CanvasViewport`，官網目前沒有接這些 | 不放大（示範都是小圖）；官網的放大鈕位置留空 |
| Q9 | CLAUDE.md「視覺化選型」要不要加一行「作者手寫的 ```mermaid 會渲染；AI 生成仍不用 mermaid」？ | 加，避免之後的 session 誤以為 mermaid 進了 AI 選型 |

---

## 13. 決策紀錄

### 13.1 2026-12-04（作者確認）

| 題目 | 決策 |
| --- | --- |
| 做法 | A：瀏覽器端 lazy 載入（§3） |
| 外框與放大 | 套 `.nc-viz` 外框，可用 VizZoom 放大（§4.2、§5.5） |
| 語法錯誤 | 退回程式碼塊＋一行錯誤訊息，dev 與正式環境一樣（§7） |
| 官網 | 同一版一起支援（§9） |

### 13.2 2026-12-04（作者逐題確認 §12）

Q1–Q9 全部採建議：

| # | 決策 |
| --- | --- |
| Q1 | `mermaid` 放 `dependencies`，不從 CDN 載入；Task 161 實測 `node_modules` 增加量記進 §14 |
| Q2 | `engines.node` 提高到 `>=22.12.0`，CHANGELOG 寫明 |
| Q3 | `mermaid: ^12.4.1` |
| Q4 | 預覽卡顯示 `.nc-inc-ph` 佔位＋前往原文（§8） |
| Q5 | 整個 figure 加 `data-pagefind-ignore`，不進搜尋索引（§4.3） |
| Q6 | SSR／載入中顯示骨架，不先顯示原始碼（§5.3） |
| Q7 | flowchart 先用 `htmlLabels: false`；Task 162 以中文長標籤實測，不理想再改，結果記進 §14 |
| Q8 | 官網示範不放大（§9） |
| Q9 | CLAUDE.md「視覺化選型」加一行：作者手寫的 mermaid 會渲染，AI 生成仍不用 mermaid（Task 164） |

---

## 14. 實作順序（Task 161–164）

對應 `docs/tasks/` 的 [Task 161](tasks/task-161-mermaid-deps-codeblock.md)–[Task 164](tasks/task-164-mermaid-fixture-docs-release.md)（`docs/tasks/README.md` 的 mermaid 一節）。

1. **Task 161**：依賴與 build 期 DOM —— `package.json`（`mermaid`、`engines`）、codeblock 的 mermaid 分支、模板內的佔位、`.nc-mmd` 樣式（只有骨架與外框）、V1、V2
2. **Task 162**：瀏覽器端渲染 —— `mermaid-render.ts`、筆記頁 script、配色、錯誤狀態、VizZoom 掛載（`icon: "diagram"`）、預留高度係數校正、V3–V8
3. **Task 163**：官網 —— `site/package.json`、`nc-enhance.ts`、code-blocks 文件頁與示範、V10
4. **Task 164**：fixture、文件、發版 —— `scripts/fixtures/mermaid-sample.mjs`、`docs/notecraft-workbench-note-page.md` 語法表、CLAUDE.md（Q9）、`docs/tasks/README.md`、CHANGELOG `## [1.17.0]`、版本號、V9、V11

---

## 15. 檔案變更清單

| 檔案 | 動作 |
| --- | --- |
| `package.json`、`package-lock.json` | `mermaid`、`engines.node`（Q2）、版本 1.17.0 |
| `src/lib/remark-notecraft-codeblock.ts` | mermaid 分支、模板內佔位 |
| `src/lib/mermaid-render.ts` | 新增：`enhanceMermaid`、token 對照 |
| `src/lib/mermaid-zoom.ts` | 新增：以 `createRoot` 掛 VizZoom（實作時拆出，見 §16） |
| `bin/notecraftapp.mjs` | `serve` 的路徑檢查（實作時發現的既有問題，見 §16） |
| `src/pages/notes/[...slug].astro` | 底部 script 呼叫 `enhanceMermaid` |
| `src/components/islands/VizZoom.tsx` | `icon` 多 `"diagram"` |
| `src/styles/global.css` | prose 區段加 `.nc-mmd*` |
| `scripts/checks/mermaid-codeblock.mjs` | 新增（V1） |
| `scripts/fixtures/mermaid-sample.mjs` | 新增（§11.1） |
| `site/package.json`、`site/src/lib/nc-enhance.ts`、`site/src/lib/md-demos.ts`、`site/src/lib/figs/writing.ts`、`site/src/content/docs/writing/code-blocks.mdx` | §9 |
| `docs/notecraft-workbench-note-page.md`、`docs/tasks/README.md`、`CLAUDE.md`、`CHANGELOG.md` | 文件與發版 |

## 16. 實作記錄（2026-12-04，Task 161–164）

### 與規格不同的地方

- **預留高度依圖種**：只看行數的估計誤差太大（橫向流程圖偏高、甘特圖偏矮），改成「非空白、非 `%%` 的行數 × 圖種係數」，夾在 160–520px。係數在 `MMD_H_PER_LINE`（`flowchart` LR／RL 28、TD 48、sequence 50、class 44、state 72、er 44、gantt 22、pie 40、其他 36）。實測 fixture 的五種圖，預留與實際高度差在 30px 內
- **render 容器是 stage**：`mermaid.render(id, src, stage)` 把 stage 當暫存容器，甘特圖等依容器寬度排版的圖才會照內文欄寬畫（傳 body 時會畫成整個視窗寬再縮小，字變得很小）
- **捲動錨定**：figure 設 `overflow-anchor: none`。圖畫好、高度改變時，瀏覽器的捲動錨定會把視窗往下推；關掉後只剩載入或還原捲動當下約 20px 的偏移（見「已知限制」）
- **錯誤訊息**：mermaid 的 parse error 會列出所有預期的 token，改由 `mermaidErrorLine` 整理成「第 N 行無法解析（遇到 'X'）」，上限 160 字；**不放 `title`**（無障礙樹會把完整的長訊息念出來）
- **放大檢視拆成 `mermaid-zoom.ts`**：`mermaid-render.ts` 不能 import `@/…`（官網沒有這個 alias），所以放大鈕由呼叫端以 `mountZoom` 注入
- **甘特圖的 crit 色**：預設是亮紅，改成 `critBkgColor: --wb-a-danger-12`、`critBorderColor: --wb-danger`
- **code-group 裡的圖**：外框在分頁面板裡改成無框、無圓角，避免雙層框
- **官網的圖版零件**：`check-figs` 要求每個 `##` 小節都有零件涵蓋，「Mermaid 圖」併進程式碼塊零件的 `also`（不重拍圖版）
- **`serve` 的 400（既有問題）**：`serveStatic` 以子字串擋 `..`，Astro 產出的 `_...slug_.astro_astro_type_script_….js` 被回 400，`serve` 模式下筆記頁整段 script（分頁、複製、註解、mermaid）都沒作用。改成只擋 `..` 路徑段；後面的 `path.relative` 檢查仍防路徑穿越

### 驗證

- `scripts/checks/mermaid-codeblock.mjs`（併入 `check:wb`）：figure 結構、`data-nc-viz-body`、圖說、`mermaidKind`、預留高度、大小寫、**非 mermaid 圍欄輸出的快照雜湊**、模板內佔位、`MMD_TOKENS` 都在 `:root`、`mermaid-render.ts` 頂層不碰 window／document、`mermaidErrorLine`
- `node scripts/fixtures/mermaid-sample.mjs --build`：9 張圖（含錯誤、分頁、收合、定義裡的）、include 照畫、預覽卡佔位、對照筆記不預載、頁面 script 只以 `import()` 載入 mermaid、產物無本機路徑
- V9（viewer，`npm pack`＋`NOTECRAFTAPP_DEV=1`）：`build` 由 fixture 涵蓋；`serve` 與 `view` 以 headless Chromium 捲完整頁，8 張畫成圖並掛上放大鈕、錯誤那張退回程式碼塊；`serve` 的對照筆記 0 個 mermaid 請求
- 瀏覽器（dev）：五種圖、錯誤狀態不留 body 暫存元素、code-group／details 顯示後才畫、放大與 Esc、include、ref 預覽卡佔位、`np-o` 主題、骨架動畫
- 官網：code-blocks 頁示範畫圖、切到錯誤範例顯示錯誤列、改原文後重畫；md-vs-mdx 頁 0 個 mermaid 請求
- 大小：`node_modules` 增加約 199 MB（`mermaid` 本身約 134 MB）；`mermaid.core` chunk 683 KB（gzip 約 166 KB），`flowDiagram` gzip 約 21 KB、`sequenceDiagram` gzip 約 31 KB
- **Q7 實測結論**：`htmlLabels: false` 定案。SVG 文字的長中文標籤 mermaid 會自己換行（fixture 的 30 字標籤分成五行、未被裁切），放大與匯出 PNG 都穩定

### 已知限制

- 頁面載入或還原捲動位置的當下，若視窗內正好有圖剛畫好，可能有約 20px 的位移（`overflow-anchor: none` 擋掉了渲染中的累積位移，這一次的原因未查出）
- Browser pane 隱藏、或分頁在背景時 IntersectionObserver 不觸發，圖會停在骨架，回到前景才畫
- 圖裡的文字不進 pagefind（Q5 的決定）
