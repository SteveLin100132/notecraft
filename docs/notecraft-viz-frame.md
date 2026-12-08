---
Project Name: NoteCraft — 視覺化外框的收合與放大檢視改版
文件類型: Design Document
文件版本: v1.0.0
開發模式: Waterfall
技術選型: 不新增依賴；沿用 React island、`CanvasViewport`、`lib/wb-escape.ts` 與 workbench.css 既有元件
文件狀態: 已實作（2026-12-08，notecraftapp 1.18.0）—— 與規格不同之處見 §16
文件作者: 建宇
建立日期: 2026-12-08
更新日期: 2026-12-08
依賴文件: docs/notecraft-workbench-note-page.md（prose 區段、`.nc-viz` 外框、`.np-host` 版面）、docs/notecraft-mermaid.md（§5.5 Mermaid 的放大檢視）、docs/notecraft-workbench-loading-transitions.md（捲動還原）、docs/notecraft-workbench.md（§4.5 Escape 堆疊、Header／Toolbar／Drawer）、docs/notecraft-er-docs.md（ER 內嵌的「展開全寬」）
分支: docs/viz-frame-fold-zoom（本文件與實作，Task 165–168 逐 Task commit）
預計版本: notecraftapp 1.18.0（minor：外框多了收合，放大檢視換外觀；既有筆記不必改）
設計稿: Claude Design 畫布 notecraft 的三頁 ——「NoteCraft 視覺化外框 收合與放大 提案」「NoteCraft 視覺化外框 Demo」「NoteCraft 放大檢視 視覺方案」（方案 1）
---

# NoteCraft — 視覺化外框的收合與放大檢視改版 設計文件

筆記裡的視覺化外框（`GeneratedFrame`，`.nc-viz`）要做兩件事：

1. **可以收合**。長筆記裡的大圖可以先收起來，只留標題列和一行摘要。
2. **放大檢視改版**。現在的放大檢視沿用簡報端的外觀，和工作台新版介面不一致；而且它只能縮放，元件本身拿不到更寬的版面。改版後，放大檢視蓋住主區、讓元件用真實寬度重新排版，外觀改成工作台的 Header＋Toolbar（「頁面化」），需要時再切到「自由縮放」。

範圍包含 AI 生成元件、plugin 資料檔內嵌、作者手寫的 Mermaid 圖，三者共用同一個外框。

這份文件先盤點現況（§2），列出已確認的方向（§3），接著逐項設計：收合（§4）、放大檢視的版面與行為（§5）、外觀（§6）、自由縮放（§7）、共用範圍（§8）、作者端設定（§9）。

---

## 1. 目標與非目標

### 1.1 目標

1. 外框標題列最左側有收合鈕；收合後只剩標題列＋一行摘要
2. 作者可以把某一張圖設成預設收合（AI 生成元件、plugin 內嵌、Mermaid 都可以）；讀者可以在設定頁改成全部展開或全部收合（Q3）
3. 放大檢視預設「適合寬度」：蓋住主區（頁籤列以下），外框本身脫離文件流，**不搬 DOM**，元件以主區的真實寬度重新排版
4. 放大檢視可以切到「自由縮放」：沿用 `CanvasViewport` 的拖曳、滾輪縮放，可匯出 PNG
5. 放大檢視的外觀改用工作台語彙：Header（麵包屑＋標題＋pill＋按鈕）、40px Toolbar（分段鈕）；自由縮放的畫布改成 Graph 檢視的點陣樣式
6. Escape 走 `lib/wb-escape.ts` 的共用堆疊，不再自己在 capture 階段攔
7. 關閉放大檢視後，捲動位置、元件狀態、焦點都回到開啟前

### 1.2 非目標

- 不做「在原位展開全寬」（蓋過目錄欄或收起目錄欄）：1440 寬的視窗只多出約 268px，主區 < 720 時完全沒有效果，還會讓內文重排跳動（提案頁 §03、§05）
- 不做右側抽屜式的放大：抽屜寬度跟內文差不多，寬圖沒有改善
- 不記住讀者對個別外框的手動收合（Q1）；整體的預設狀態由設定頁偏好決定（Q3）
- 放大檢視不提供上一張／下一張切換（沿用 VizZoom 原本「一次只檢視一個元件」的約束）
- 不做暗色模式（筆記頁本來就沒有）
- 簡報（deck）不受影響：`CanvasViewport` 的預設外觀維持簡報端原樣
- 官網（`site/`）的放大檢視維持不提供（Mermaid 文件 Q8 的決定）；收合則官網也有（Q9 已確認）

---

## 2. 現況盤點

| 項目 | 現況 | 對本需求的意義 |
| --- | --- | --- |
| `GeneratedFrame.astro` | `figure.nc-viz` ＞ `.nc-viz__h`（類型、檔名、複製提示詞、資料檔的「開啟檢視頁」、VizZoom 鈕）＋ `.nc-viz__b` ＞ `[data-nc-viz-body]` ＋ `figcaption`。沒有任何開合狀態。`client:visible` 掛在被包住的生成元件上，不在外框上 | 收合鈕加在 `.nc-viz__h` 最左；`data-nc-viz-body` 仍是放大的目標，不可拿掉 |
| `VizZoom.tsx` | 以 portal 掛到 `body` 的全螢幕 dialog（`position: fixed; inset: 0`），內容是 `CanvasViewport`（`mode="play"`）。開啟時把 `data-nc-viz-body` 節點**搬進**畫布、原位留等高佔位（`data-nc-viz-parked`）。紙張寬 880–1600 依視窗算。PNG 匯出用離屏副本、固定 1600 寬。Esc 在 capture 階段攔並 `stopPropagation`。鎖 `body` 的 overflow | 外觀（64px 標題列、橘色圖示、大寫類型、36px 按鈕、藍圖格線、14.5px 說明列）與工作台不一致。鎖 `body` 沒有作用，真正捲動的是 `#nc-scroll`。搬 DOM 會讓 iframe 重載、焦點遺失 |
| `CanvasViewport`（簡報端） | 自帶兩層點陣格線、邊界遮罩、縮放控制與紙張陰影，顏色來自 `dkt(dark)` | 自由縮放要換成工作台外觀，又不能動簡報端的樣子（§7.1） |
| ER plugin 內嵌 | 「展開全寬」把外殼的 class 從 `erd-inline` 換成 `erd-overlay`（`position: fixed; inset: 0; z-index: 2147483000`），React 樹的位置不變，state 全保留；原位改成一列「已在全寬檢視開啟／回到本文」，文件高度會縮。Esc 逐層退（畫布聚焦 → 導覽 → 全寬），有東西可退時 `preventDefault` ＋ `stopImmediatePropagation` | 證明「外框本身改成 fixed、不搬 DOM」在筆記頁可行（`.np-host` 的 `container-type` 沒有困住 fixed）。內嵌時外框上會同時有 VizZoom 和 ER 自己的全寬兩顆鈕 |
| Mermaid | `remark-notecraft-codeblock.ts` 輸出 `figure.nc-viz.nc-mmd`（標題列含空的 `.nc-mmd__zoom` slot、`data-nc-viz-body`）；`lib/mermaid-render.ts` 捲到附近才畫，畫完由 `lib/mermaid-zoom.ts` 以 `createRoot` 在 slot 掛 VizZoom | 收合鈕與預設收合要在 codeblock 的輸出裡做一次；收合中的圖可以延後畫 |
| 筆記頁版面 | `.np-host` container query：≥ 900 內文＋目錄 220、720–900 目錄 184、< 720 單欄。`#nc-scroll` 是唯一捲動容器；主區結尾的 inline script 做捲動還原（`data-nc-restored`） | 收合會改變後面內容的位置；放大檢視開著時 `#nc-scroll` 不能在背後捲 |
| Escape | `lib/wb-escape.ts` 的 `pushEscape(close)`：堆疊，Escape 只關最上面一層；已 `defaultPrevented` 的事件不處理 | 放大檢視改登記進這裡；ER 的逐層退已經會 `preventDefault`，兩者相容 |
| 工作台元件 | `.wb-hd`（`.wb-crumb`、`.wb-hd-title`、`.wb-hd-actions`）、`.wb-tb`（40px、`.wb-tb-group`、`.wb-tb-lbl`、`.wb-tb-div`、`.wb-seg.on`）、`.wb-btn-ghost`／`.wb-btn-solid`、`.wb-pill`、Graph 的 `.gr-svg` 點陣與 `--wb-gr-*` token | 放大檢視的外觀全部用現成 class 組出來，不新增色值 |

寬度參考（1440×900，有目錄）：內文外框 ≈ 800px；主區扣內距 ≈ 1068px；主區全寬 1148px；整個視窗 1440px。

---

## 3. 已確認的方向（2026-12-08）

1. **收合**：做。細節（記憶、預設、摘要）見 §4 與 Q1–Q3
2. **放大檢視的版面**：採提案頁的建議組合 —— **「只蓋主區」為主（適合寬度），`CanvasViewport` 留在裡面當「自由縮放」**；主區 ≤ 860 時直接進自由縮放
3. **放大檢視的外觀**：採視覺方案 **1「頁面化」**：放大層長得像工作台的一頁，有 Header 與 Toolbar

方案 1 在比較時的缺點是「看起來像換了一頁，讀者可能以為要按瀏覽器返回」，§6.4 有對應的處理。

---

## 4. 收合

### 4.1 觸發與 DOM

收合鈕放在 `.nc-viz__h` 最左側，和類型標籤合成同一顆按鈕：

```html
<div class="nc-viz__h">
  <button type="button" class="nc-viz__fold" aria-expanded="true" aria-controls="viz-<id>-b">
    <span class="nc-viz__cv"><!-- chevron --></span>
    <span class="nc-viz__ic"><!-- sparkle / layers / workflow --></span> 示意圖 <span class="nc-viz__ty">· diagram</span>
  </button>
  <code class="nc-viz__f">generated/leave-flow.tsx</code>
  …（開啟檢視頁、以 VS Code 編輯、複製提示詞、放大檢視，維持原位）
</div>
<div class="nc-viz__sum" hidden>從提出申請到行事曆同步的六個步驟。</div>
<div class="nc-viz__b" id="viz-<id>-b">
  <div class="nc-viz__bi"><div data-nc-viz-body>…</div></div>
</div>
<figcaption class="nc-viz__c">…</figcaption>
```

- 不把整條標題列做成按鈕：標題列裡有連結（開啟檢視頁、VS Code）與其他按鈕，包進按鈕違反列的 DOM 規則
- 不放右側：避免和放大鈕擠在一起、誤按
- 手機（`.nc-viz__h` 已隱藏檔名）上按鈕高度撐到 44px
- `id` 由外框 id 推出；同頁重複 id 時加流水號（與 Mermaid 的 `data-nc-mmd-n` 同一種做法）

### 4.2 預設狀態

初始狀態由兩層決定：

1. **作者設定**：預設展開；作者可以把某張圖設成預設收合（設定方式見 §9）。SSR 在 figure 輸出 `data-nc-fold`（作者設為收合時才有）
2. **讀者偏好（Q3）**：設定頁新增一列「視覺化預設狀態」，放在「目錄預設狀態」下方，同樣是 `Seg boxed`。說明文字：「開啟筆記時，視覺化外框要依作者設定、全部展開或全部收合；外框標題左側的按鈕仍可隨時切換」

| 偏好值（`vizDefault`） | 標籤 | 作者設為收合的圖 | 其他圖 |
| --- | --- | --- | --- |
| `author`（預設） | 依作者設定 | 收合 | 展開 |
| `expanded` | 全部展開 | 展開 | 展開 |
| `collapsed` | 全部收合 | 收合 | 收合 |

**套用方式（不能等 hydrate）**：收合會改變版面高度，若在掛載後才套用，主區結尾的捲動還原會偏掉。所以：

- `lib/wb-prefs.ts` 的 `WbPrefs` 加 `vizDefault`，讀不到或值無效時回 `author`（`readPrefs()` 的夾值規則同步改）
- `lib/note-theme-prepaint.ts`（`#nc-scroll` 開頭的 inline script，已經在捲動還原之前執行）多寫一個屬性：`#nc-scroll[data-viz-default="expanded|collapsed"]`；`author` 時不寫。`scripts/checks/note-theme-prepaint.mjs` 一併對照夾值規則
- 初始狀態**完全用 CSS 決定**：
  - `.nc-viz[data-nc-fold]` → 收合
  - `[data-viz-default=expanded] .nc-viz[data-nc-fold]` → 展開
  - `[data-viz-default=collapsed] .nc-viz` → 收合
  - 讀者手動切換後，`viz-fold.ts` 在 figure 加 `is-fold` 或 `is-open`，這兩個 class 的優先度高於上面三條
- `aria-expanded`、摘要列的 `hidden`、`.nc-viz__b` 的 `inert` 由 `viz-fold.ts` 在 `DOMContentLoaded` 依計算後的狀態同步（只改屬性、不改版面，不影響捲動還原）
- SSR 一律當作 `author`（localStorage 當作沒有），與工作台其他偏好相同
- 設定頁改了偏好，只影響之後開啟的筆記；已開著的筆記不重算（同「目錄預設狀態」）

### 4.3 收合後顯示什麼

- 標題列原樣保留（類型、檔名、按鈕都在，放大檢視也能直接開）
- 下方一行摘要：`caption` 的第一句（到第一個「。」為止，最多 80 字）；沒有 caption 就顯示「已收合，點標題左側展開」
- `figcaption` 隱藏
- 高度 = 標題列 36 ＋ 摘要列約 32

摘要由純函式 `vizSummary(caption)` 產生（§11），SSR 與瀏覽器共用。

### 4.4 高度動畫

`.nc-viz__b` 用 `display: grid; grid-template-rows: 1fr`，收合時改成 `0fr`，內層 `.nc-viz__bi` 設 `overflow: hidden; min-height: 0`。240ms `var(--wb-np-ease)`；`prefers-reduced-motion` 時直接切換。不量高度、不寫 JS 動畫。

### 4.5 收起來的內容

- 收合期間 `.nc-viz__b` 帶 `inert`（Tab 不會進去、讀屏不會念）
- **預設收合的圖在展開前不 hydrate**：生成元件是 `client:visible`，被收起來的節點不會進入視窗，IntersectionObserver 不會觸發。等於延遲載入，是好處
- Mermaid 同理：`enhanceMermaid` 以 IntersectionObserver 決定何時畫，收合中的圖展開後才畫
- 已經 hydrate 的元件被收合、再展開時，要能重新量尺寸。recharts 的 `ResponsiveContainer` 可以；手寫元件若在掛載時量一次寬度就固定，展開後會不對。content-visualize SKILL.md 補一條規範：量尺寸一律用 ResizeObserver（§13 檔案清單）

### 4.6 狀態記憶（已確認：不記，Q1）

不記讀者對個別外框的手動收合，重新載入就回到初始狀態（作者設定＋設定頁偏好，§4.2）。個別外框的狀態不寫 localStorage／sessionStorage；唯一要預繪的是設定頁的整體偏好（Q3）。

（未採用的做法，留作日後參考：key 用 `nc-viz-fold-v1`，值是 `{ [slug]: string[] }`，必須在 `#nc-scroll` 開頭的 inline script 套用、排在捲動還原之前。）

### 4.7 與捲動還原、目錄、hash 的互動

- **捲動還原**：作者設定與設定頁偏好都在第一次繪製前由 CSS 決定（§4.2），還原位置一致。讀者手動收合後重新整理會回到展開，位置可能偏一張圖的高度 —— 這是「不記」的代價，接受
- **目錄**：目錄只列內文 H1–H3（外框裡的標題不列），收合不影響目錄項目；但後面標題的位置會變，`Toc` 已有 ResizeObserver，要確認它觀察的對象涵蓋內文高度變化，收合後捲動高亮會重新計算
- **hash**：網址 hash 指向收合外框裡的元素時自動展開。載入時與 `hashchange` 時檢查 `target.closest(".nc-viz.is-fold")`
- **頁籤捲動記錄**：不受影響

### 4.8 其他

- 列印：`@media print` 一律展開、隱藏收合鈕
- Pagefind：內容仍在 HTML 裡，照常索引
- 定義嵌入（`::include`）裡的外框沿用同一套；預覽卡模板（`data-nc-def-templates`）不渲染元件，不受影響

---

## 5. 放大檢視：版面與行為

### 5.1 兩種模式

| | 適合寬度（預設） | 自由縮放 |
| --- | --- | --- |
| 做法 | 外框本身加 `is-zoom`，改成 `position: fixed` 蓋住主區；**不搬 DOM** | 把 `data-nc-viz-body` 節點搬進 `CanvasViewport`（沿用現行做法） |
| 元件寬度 | 主區寬扣內距（1440 視窗約 1100px），元件以真實寬度重排 | 紙張寬 880–1600，`transform: scale` 縮放 |
| 適合 | 響應式元件、寬表格、ER、Mermaid | 超大圖、要看細節、手機 |
| 狀態 | 完整保留（同一個節點、沒有移動） | 保留（同一個節點），但 iframe 會重載、焦點遺失 |
| 匯出 PNG | 可（離屏副本，與模式無關） | 可 |

切換模式時節點在外框與畫布之間移動；回到適合寬度時節點回到外框裡。

### 5.2 位置：只蓋主區

放大層蓋住 `.wb-main` 的頁籤列以下（頁籤列 34px 保留；Rail、Sidebar 保留）。

- 開啟時以 `getBoundingClientRect()` 量 `.wb-main` 與頁籤列，寫成外框的 `top／left／width／height`；`resize` 與 `.wb-main` 的 ResizeObserver 觸發時重算
- 手機（≤ 860）頁籤列隱藏，放大層從 `.wb-main` 頂端開始
- `z-index` 沿用 `workbench.css` z-index 階梯原本保留給 VizZoom 的 **900**，不新增 token：高於 Drawer（600）、頁籤列（650）、更新 toast（700），低於 ToastHost（950）與 Palette／Modal（`--wb-z-overlay` 1000），所以放大檢視開著時 ⌘K 仍可開在它上面、toast 看得到。放大層是 `#nc-scroll` 的子孫，實作時要確認 `.wb-main`／`.nc-main-pane` 沒有建立 stacking context，否則 900 只在主區內比較
- **祖先不可建立 fixed 的 containing block**：`.nc-main-pane`、`#nc-scroll`、`.np-host`、`.np-page`、`.md-art` 不能有 `transform`、`filter`、`perspective`、`contain: paint／layout`、`will-change: transform`。ER 現在能正常蓋滿，表示現況沒有；改成 `check:wb` 斷言（§11），避免之後的轉場或效能調整無聲地弄壞它

### 5.3 原位佔位

外框改成 fixed 後就脫離文件流。開啟前先在它前面插一塊等高佔位：

```html
<div class="nc-viz-parked" data-nc-viz-parked style="height:<原高度>px">
  已在放大檢視開啟 <button type="button">回到這裡</button>
</div>
```

高度與外框相同，文件高度不變，關閉後捲動位置不動（ER 目前改成一列提示、文件會變矮，這裡不學它）。自由縮放模式下，外框裡的 `data-nc-viz-body` 節點搬走後，外框本身也已經在放大層裡，佔位仍是這一塊。

### 5.4 背後的捲動

放大層是 `#nc-scroll` 的子孫，滾輪捲到底會把捲動傳給 `#nc-scroll`。

- 放大層內的捲動容器設 `overscroll-behavior: contain`
- 開啟時 `#nc-scroll` 設 `overflow: hidden`（記住原值，關閉時還原；`scrollTop` 不變）
- 不再鎖 `body`（沒有作用）

### 5.5 Escape 與焦點

- 開啟時 `pushEscape(close)`；關閉或卸載時取消登記。拿掉現在 capture 階段的 `keydown` 監聽
- ER 內嵌在放大層裡時，ER 的逐層退先處理（它在 capture 階段、有東西可退時 `preventDefault`）；`wb-escape` 看到 `defaultPrevented` 就不關放大層。一次 Esc 只退一層
- 開啟時焦點移到放大層的標題（`tabindex="-1"`）；關閉時回到觸發的那顆鈕（「放大檢視」或佔位的「回到這裡」）
- 放大層是 `role="dialog"`，**不設 `aria-modal`**（Q6 已確認）：Rail、Sidebar、頁籤列仍可操作，Tab 可以離開放大層、不困住焦點。點 Sidebar 或頁籤會換頁，等同關閉

### 5.6 手機與窄主區

主區 ≤ 860 時，按「放大檢視」直接進自由縮放（多不出寬度）。只看主區寬度、不看輸入裝置：平板（主區 860–1100）先進適合寬度（Q11 已確認）。Toolbar 的「適合寬度」仍可切回。Header 隱藏檔名 pill 與次要按鈕（收進「⋯」），只留「回到本文」；Toolbar 本來就會橫向捲動（`.wb-tb` 的 `overflow-x: auto`）。

### 5.7 不寫網址、不進歷史

開關放大檢視不改網址、不 `pushState`（Q7 已確認，桌面與手機都一樣）。按瀏覽器返回會離開這篇筆記。§6.4 用外觀讓讀者知道怎麼回去。

---

## 6. 外觀：頁面化（方案 1）

### 6.1 結構

```
┌ 頁籤列（保留）────────────────────────────────────────────────┐
├───────────────────────────────────────────────────────────────┤
│ 特休假規則與申請流程 › 一、申請流程 › 放大檢視        [匯出 PNG] [← 回到本文] │  .wb-hd
│ 特休申請流程  (示意圖) (generated/leave-flow.tsx)                          │
├───────────────────────────────────────────────────────────────┤
│ 檢視 [▥ 適合寬度][✋ 自由縮放] │ 縮放 [−] 100% [+] [⛶ 符合畫面]            │  .wb-tb（40px）
├───────────────────────────────────────────────────────────────┤
│                                                               │
│   ┌─────────────── 元件（真實寬度） ───────────────┐            │  適合寬度：--wb-bg 底、白卡
│   └──────────────────────────────────────────────┘            │  自由縮放：Graph 點陣畫布
│   caption                                                     │
└───────────────────────────────────────────────────────────────┘
```

### 6.2 Header（沿用 `.wb-hd`）

| 位置 | 內容 | class |
| --- | --- | --- |
| 麵包屑 | `<筆記標題> › <外框所在的 H2> › 放大檢視`；外框前沒有 H2 時省略中段 | `.wb-crumb` |
| 標題 | 依序取：外框的 `title`（Q4 已確認，新的選填 prop）→ caption 第一句 → `<類型標籤> · <id>` | `.wb-hd-title`（20px／700） |
| pill | 類型（示意圖／表格…；資料檔是「資料檔 · <plugin 名>」；Mermaid 是「Mermaid」）＋檔名（等寬、muted） | `.wb-pill`、`.wb-pill.muted` |
| 動作 | 「匯出 PNG」ghost；有 prompt 時「複製提示詞」ghost；資料檔有「開啟檢視頁」ghost；最右「回到本文」solid（附 `Esc` 提示） | `.wb-btn-ghost`、`.wb-btn-solid` |

`min-height: 68px`，與筆記頁 Header 同高，開啟時 Header 的位置不跳。

### 6.3 Toolbar（沿用 `.wb-tb`）

- 「檢視」群組：`適合寬度`／`自由縮放` 兩顆 `.wb-seg`，目前模式 `.on`
- 「縮放」群組（只在自由縮放出現）：`−`、百分比（tabular-nums）、`+`、`符合畫面`
- 不顯示元件寬度（Q5 已確認；Demo 的寬度標籤只是比較方案用的）

### 6.4 避免「以為換了一頁」

1. 麵包屑最後一段固定是「放大檢視」
2. 「回到本文」是實心主按鈕、放在最右，附 Esc 提示
3. 開啟動畫：外框從原位的矩形展開到主區（`clip-path: inset(...)` 由原位矩形到 0，220ms `--wb-np-ease`），讀者看得出是「剛剛那張圖變大」；reduced-motion 時改成 120ms 淡入
4. 主區原本的 Header（筆記標題）被蓋住，但頁籤列仍顯示這篇筆記是目前頁籤

### 6.5 內容區

- **適合寬度**：`--wb-bg` 底，內容置中、最寬 1600、內距 24；元件放在白卡（`--wb-panel`、`1px --wb-line`、圓角 10、內距 20）裡，caption 在卡片下方（12.5px、`--wb-ink-3`、最寬 780）
- **自由縮放**：Graph 檢視的畫布 —— `--wb-gr-canvas` 底、`--wb-gr-grid` 22px 點陣；紙張是白卡加 `--wb-gr-shadow-float`；caption 不畫在畫布上（切回適合寬度就看得到，Q5 已確認）

---

## 7. 自由縮放：`CanvasViewport` 的工作台外觀

### 7.1 不動簡報端

`CanvasViewport` 是簡報端的元件，預設外觀（兩層點陣、邊界遮罩、內建縮放控制、`dkt` 配色）維持原樣。新增兩個 props，預設值等於現況：

| prop | 預設 | 放大檢視傳入 | 作用 |
| --- | --- | --- | --- |
| `skin` | `"deck"` | `"workbench"` | 畫布底色與點陣改用 `--wb-gr-canvas`／`--wb-gr-grid`、22px 單層；紙張改白卡＋`--wb-gr-shadow-float`；不畫邊界遮罩 |
| `controls` | `"builtin"` | `"external"` | 不畫內建縮放控制，改由 ref 暴露 `zoomIn()`／`zoomOut()`／`fit()` 與 `onScaleChange`，給 Toolbar 用 |

平移、縮放、fit、元件互動優先的行為一律不改。

### 7.2 紙張寬度與 PNG

紙張寬沿用現行公式（880–1600，依畫布可用寬度）；PNG 匯出沿用離屏副本、固定 1600 寬、白底、`pixelRatio: 2`。

---

## 8. 共用範圍

| 對象 | 收合 | 放大檢視 |
| --- | --- | --- |
| AI 生成元件（`GeneratedFrame`） | 標題列加收合鈕；`collapsed` prop | VizZoom 改版 |
| 資料檔內嵌（`PluginView` → `GeneratedFrame dataFile`） | 同上；`<PluginView collapsed>` 往下傳 | 同上 |
| Mermaid（`figure.nc-viz.nc-mmd`） | codeblock 輸出同一組 DOM；`mermaid-render.ts` 掛收合的事件；預設收合由圍欄 meta 決定（§9） | `mermaid-zoom.ts` 照舊以 `createRoot` 掛 VizZoom；適合寬度時 SVG 解除 `max-width` |
| ER plugin 內嵌 | 同資料檔 | 外框的「放大檢視」與 ER 自己的「展開全寬」**兩顆都留**（Q8 已確認），ER 不改；互動見 §8.1 |
| OpenAPI plugin 內嵌 | 同資料檔 | 沒有自己的全寬，直接受益 |
| 官網示範（`site/`） | 有（Q9 已確認）：`site/src/lib/nc-enhance.ts` 呼叫 `viz-fold.ts`；官網沒有設定頁，一律當作「依作者設定」 | 不提供（維持 Mermaid Q8） |

收合鈕的事件委派寫在一支共用模組 `lib/viz-fold.ts`（模組頂層不碰 window、不 import `@/…`，與 `mermaid-render.ts` 同一條規矩，官網的 `nc-enhance.ts` 直接 import）。官網沒有 `#nc-scroll` 的預繪，`data-viz-default` 不存在，CSS 自然退回作者設定。

### 8.1 ER 的「展開全寬」與放大檢視並存（Q8 已確認）

ER plugin 不改。兩顆鈕的分工：外框標題列的「放大檢視」是所有外框共用的入口（只蓋主區、頁面化外觀）；ER 工具列的「展開全寬」是 ER 自己的全視窗檢視（蓋住整個視窗）。

- **放大層裡再按 ER 的展開全寬**：ER 的覆蓋層（`z-index: 2147483000`）蓋在放大層之上。第一次 Esc 由 ER 收回全寬（它在 capture 階段處理並 `preventDefault`），第二次 Esc 才關放大層
- **ER 全寬開著時按外框的放大檢視**：不會發生，ER 全寬蓋住整個視窗，外框標題列點不到
- 驗證計畫 §11.2 第 4 點加入這兩個順序

---

## 9. 作者端設定

| 對象 | 設定預設收合 | 設定放大層標題（Q4，已確認） |
| --- | --- | --- |
| AI 生成元件 | `@ai-visualize` 標記加 `collapsed: true`，mdx-writer 寫成 `<GeneratedFrame … collapsed>` | 標記加 `title:`，mdx-writer 寫成 `title="…"` |
| 資料檔內嵌 | `<PluginView src="…" collapsed />` | `<PluginView … title="…">`（預設用資料檔的 `meta.title`） |
| Mermaid | 圍欄 meta：```` ```mermaid collapsed ````（可與 `title=` 並用） | 不新增：圍欄 meta 的 `title=` 現在輸出成 `figcaption`，放大層標題依 §6.2 退回 caption 第一句 |

- `collapsed` 只影響初始狀態；`status: locked` 的標記照舊不覆寫元件，但 mdx-writer 可以只更新 `GeneratedFrame` 的 `collapsed`／`title`（Q10 已確認；不重新生成元件、不改 `status`）
- **note-scanner**：現在只解析 `id`、`type`、`prompt`、`status` 四個欄位，「缺欄位或格式錯亂」會標成錯誤。要補：
  - 認得選填欄位 `collapsed`、`title`（與既有的 `caption`、`merged-into` 一樣是選填），不能因為出現新欄位就標成格式錯誤
  - `collapsed` 只接受 `true`／`false`，其他值標錯誤但繼續處理（同「缺欄位」的規則）
  - 回報表格加一欄 `frame`，列出該標記的 `collapsed`／`title`（沒寫就留空）；`locked` 分組也要列，主 Agent 才知道哪些 locked 標記只需要 mdx-writer 更新外框屬性（Q10）
- **改了 `.claude/` 底下的 Skill／Agent 後**：跑 `npm run sync-skill` 重新產生 `skill-template/`（產物，不手改），並升 `sync-skill-template.mjs` 的 `VERSION`，讓 `init-skill --check` 判斷得出 viewer 端已過期

---

## 10. 風險與已知限制

| 風險 | 影響 | 對策 |
| --- | --- | --- |
| 祖先之後被加上 `transform`／`contain` | fixed 被困住，放大層只蓋得到外框原位 | `check:wb` 斷言 §5.2 列出的祖先規則（掃 `workbench.css`／`global.css` 對應選擇器） |
| 手寫元件只在掛載時量寬度 | 適合寬度後版面沒有跟著變寬；收合再展開後尺寸錯誤 | SKILL.md 補規範；既有元件逐一以 Demo 的方式手動檢查（§11.2） |
| 自由縮放仍要搬 DOM | iframe 重載、`<canvas>`（three）可能需要重設尺寸、焦點遺失 | 只在讀者主動切換時發生；切換後焦點放到 Toolbar 的模式鈕 |
| 放大層在 `#nc-scroll` 裡 | 捲動傳遞、`Toc` 捲動高亮誤判 | §5.4；`Toc` 在放大檢視開著時不更新（監聽 `nc-vizzoom` 事件） |
| 頁面化看起來像新頁 | 讀者按瀏覽器返回而離開筆記 | §6.4（Q7 已確認不寫歷史，避免和頁籤的捲動記錄、轉場互相影響） |
| 開啟動畫的 `clip-path` | 大型元件在低階機器上掉幀 | 220ms、只動 `clip-path`；reduced-motion 時改淡入 |

---

## 11. 驗證計畫

### 11.1 自動

- 純函式 `src/lib/viz-frame.ts`：`vizSummary(caption)`、`zoomTitle({ title, caption, kind, id })`、`zoomRect(mainRect, tabBarRect, narrow)`、`zoomInitialMode(mainWidth)`、`vizInitialFold(authorFold, vizDefault)`；只能 `import type`、無 JSX。`scripts/checks/viz-frame.mjs` 斷言（併入 `check:wb`）
- `check:wb` 另斷言：§5.2 的祖先不可出現建立 containing block 的屬性；新 token 都在 `:root`；`nc-vz-` 規則在 860px 媒體規則之前
- `scripts/checks/mermaid-codeblock.mjs` 的快照雜湊：非 mermaid 圍欄的輸出不變；mermaid 圍欄的快照更新（多了收合鈕與摘要列）

### 11.2 手動（Demo 對照）

1. 1440／1100／800 寬的主區，各開一次適合寬度：流程圖、RACI 表、Mermaid、ER 內嵌、OpenAPI 內嵌
2. 自由縮放：拖曳、滾輪、符合畫面、匯出 PNG；three 元件與含 iframe 的元件切換前後
3. 收合：預設收合的圖不 hydrate、Mermaid 不畫；展開後正常；hash 指向收合內容時自動展開；列印全部展開
4. Esc：ER 聚焦中 → 第一次 Esc 退 ER、第二次關放大層；放大層裡開了 ER 的展開全寬 → 第一次收回全寬、第二次關放大層；Palette 開在放大層上時先關 Palette
5. 關閉後捲動位置與焦點；頁籤切走再切回
6. 手機 390：直接進自由縮放、Header 只剩「回到本文」
7. reduced-motion

### 11.3 fixture

`node scripts/fixtures/viz-frame-sample.mjs [--build] [--out <dir>]`：產生一篇含三種外框（寬流程、寬表格、Mermaid）、其中一張預設收合、一張 ER 內嵌的筆記，供 11.2 使用。

---

## 12. 待釐清問題

| # | 問題 | 建議 |
| --- | --- | --- |
| Q1 | 讀者手動收合的狀態要不要記住？ | ✅ **已確認：不記**（§4.6）。重新載入回到作者設的預設值 |
| Q2 | 收合後的摘要用什麼？ | ✅ **已確認：caption 第一句**（最多 80 字）；沒有 caption 顯示固定提示（§4.3） |
| Q3 | 要不要「全部收合／全部展開」？ | ✅ **已確認：做在設定頁**，形式同「目錄預設狀態」：「視覺化預設狀態」＝依作者設定（預設）／全部展開／全部收合（§4.2） |
| Q4 | 放大層的標題從哪裡來？新增 `title`？ | ✅ **已確認：新增選填的 `title`**，沒有時退回 caption 第一句、再退回「類型 · id」（§6.2、§9） |
| Q5 | 放大層要不要顯示元件寬度？自由縮放時 caption 放哪？ | ✅ **已確認：不顯示寬度**；自由縮放時不顯示 caption（切回適合寬度就看得到）（§6.3、§6.5） |
| Q6 | 放大層要不要 `aria-modal`（Rail／Sidebar／頁籤列變成不可操作）？ | ✅ **已確認：不要**，保留殼可操作，點了就換頁（§5.5） |
| Q7 | 開放大檢視要不要寫進瀏覽器歷史（返回鍵 = 關閉）？ | ✅ **已確認：不寫**，靠 §6.4 的外觀處理（§5.7） |
| Q8 | ER 內嵌的「展開全寬」在外框裡隱藏？ | ✅ **已確認：兩顆都留**，ER 不改（§8.1） |
| Q9 | 官網示範要不要有收合？ | ✅ **已確認：要，只有收合**（不含放大）；官網的 `.nc-viz` 樣式本來就由 prose 區段同步（§8） |
| Q10 | `locked` 的標記可以只改 `collapsed`／`title` 嗎？ | ✅ **已確認：可以**，這兩個是外框屬性，不是元件內容（§9） |
| Q11 | 主區 ≤ 860 直接進自由縮放，是否也適用於平板（860–1100）？ | ✅ **已確認：不適用**，平板主區仍比內文寬，先進適合寬度（§5.6） |

---

## 13. 檔案變更清單（預估）

| 檔案 | 變更 |
| --- | --- |
| `src/components/GeneratedFrame.astro` | 收合鈕、摘要列、`.nc-viz__bi` 包層、`collapsed`／`title` props、放大層 Header／Toolbar 的掛載點 |
| `src/components/islands/VizZoom.tsx` | 改寫：兩種模式、只蓋主區、頁面化外觀、`pushEscape`、`#nc-scroll` 鎖定、開啟動畫 |
| `src/components/deck/CanvasViewport.tsx` | 新增 `skin`、`controls` props 與 ref API（預設行為不變） |
| `src/components/PluginView.astro` | `collapsed`、`title` 往下傳 |
| `src/lib/viz-frame.ts`（新） | §11.1 的純函式 |
| `src/lib/viz-fold.ts`（新） | 收合的事件委派、hash 自動展開、載入時同步 `aria-expanded`／`inert` |
| `src/lib/wb-prefs.ts`、`src/components/wb/SettingsView.tsx` | 偏好 `vizDefault`（Q3）與設定頁的「視覺化預設狀態」 |
| `src/lib/note-theme-prepaint.ts`、`scripts/checks/note-theme-prepaint.mjs` | 預繪 `data-viz-default`，夾值規則與 `readPrefs()` 對照 |
| `src/lib/remark-notecraft-codeblock.ts` | Mermaid 外框加收合鈕、摘要列、`collapsed` meta |
| `src/lib/mermaid-render.ts`、`src/lib/mermaid-zoom.ts` | 收合中不畫；VizZoom 新 props |
| `src/styles/global.css`（prose 區段） | 收合的樣式、列印 |
| `src/styles/workbench.css` | 放大層（`nc-vz-` 前綴）；z-index 沿用階梯註解裡的 900（把註解改成指向新的放大層） |
| `src/components/islands/Toc.tsx` | 確認 ResizeObserver 涵蓋內文高度變化；放大檢視開著時暫停捲動高亮 |
| `.claude/skills/content-visualize/SKILL.md` | 標記規格加 `collapsed`／`title`；寫回範本加這兩個屬性；新增規範「量尺寸一律用 `ResizeObserver`，不可只在掛載時量一次」 |
| `.claude/agents/mdx-writer.md` | 寫出 `collapsed`／`title`；`status: locked` 時只更新這兩個外框屬性的例外（Q10） |
| `.claude/agents/note-scanner.md` | 認得選填欄位 `collapsed`／`title`、`collapsed` 值的檢查、回報表格加 `frame` 欄（§9） |
| `scripts/sync-skill-template.mjs`、`skill-template/` | 升 `VERSION`；`npm run sync-skill` 重新產生 |
| `scripts/checks/viz-frame.mjs`（新）、`scripts/checks/wb-*.mjs` | 斷言 |
| `scripts/fixtures/viz-frame-sample.mjs`（新） | 驗收用筆記 |
| `site/src/lib/nc-enhance.ts` | 呼叫 `viz-fold.ts`（Q9）；確認 `site/scripts/sync-nc-prose.mjs` 抽得到收合樣式 |
| `docs/notecraft-workbench-note-page.md`、`CLAUDE.md`、官網 `/docs` | 同步說明 |

---

## 14. 實作順序（Task 165–168）

1. **[Task 165](tasks/task-165-viz-frame-pure-canvas.md)**：純函式 `viz-frame.ts` 與斷言；`CanvasViewport` 的 `skin`／`controls`（簡報端快照不變）
2. **[Task 166](tasks/task-166-viz-frame-fold.md)**：收合（GeneratedFrame、Mermaid、PluginView、`viz-fold.ts`、樣式、hash、列印）
3. **[Task 167](tasks/task-167-viz-frame-zoom.md)**：VizZoom 改版（兩種模式、只蓋主區、頁面化、Esc、捲動鎖定、動畫）
4. **[Task 168](tasks/task-168-viz-frame-authoring-release.md)**：作者端（content-visualize SKILL、mdx-writer、note-scanner、sync-skill 與 `VERSION`）、fixture、文件（含 CLAUDE.md 的標記範例與 locked 規則）、CHANGELOG、1.18.0

---

## 15. 決策紀錄

### 15.1 2026-12-08（作者確認）

- 外框要能收合
- 放大檢視採提案的建議組合：只蓋主區、以真實寬度重排為主，`CanvasViewport` 留作「自由縮放」；不做原位全寬與側邊抽屜
- 外觀採視覺方案 1「頁面化」（Header＋Toolbar），不採方案 2「抽屜語言」、3「沉浸浮動列」、4「圖＋說明欄」
- §12 的 Q1–Q11 當時待逐題確認（已於 §15.2 全部確認）

### 15.2 2026-12-08（作者逐題確認 §12）

- **Q1**：讀者手動收合的狀態不記住，重新載入回到作者設的預設值；不做預繪
- **Q2**：收合後的摘要取 caption 第一句（到第一個「。」、最多 80 字）；沒有 caption 時顯示「已收合，點標題左側展開」
- **Q3**：「全部收合／全部展開」不放在筆記頁，改成設定頁的偏好「視覺化預設狀態」，形式同「目錄預設狀態」；三個值：依作者設定（預設）、全部展開、全部收合。這是讀者偏好、存 `nc-workbench-prefs-v1`，與 Q1「不記個別外框的手動狀態」不衝突；因為會改變版面高度，要在第一次繪製前套用（§4.2）
- **Q4**：新增選填的 `title`（GeneratedFrame、PluginView；`@ai-visualize` 標記可加 `title:`，由 mdx-writer 寫出）。放大層標題依序取 `title` → caption 第一句 →「類型 · id」；PluginView 沒寫時用資料檔 `meta.title`；既有筆記不必改
- **Q5**：放大層不顯示元件寬度；自由縮放時不顯示 caption，只在「適合寬度」的白卡下方顯示
- **Q6**：放大層是非模態的 `role="dialog"`（不設 `aria-modal`、不對殼設 `inert`）；Rail、Sidebar、頁籤列仍可操作，點了就換頁
- **Q7**：開關放大檢視不寫瀏覽器歷史、不改網址（桌面與手機相同）；返回鍵照常離開筆記
- **Q8**：ER 內嵌時，外框的「放大檢視」與 ER 自己的「展開全寬」兩顆都留，ER plugin 不改；Esc 依序先收 ER 全寬、再關放大層
- **Q9**：官網的筆記頁示範也有外框收合（不含放大檢視）；官網沒有設定頁，一律依作者設定
- **Q10**：`status: locked` 的標記仍不重新生成元件，但 mdx-writer 可以只更新外框的 `collapsed`／`title`；CLAUDE.md「處理規則」的 locked 說明要補這個例外
- **Q11**：「直接進自由縮放」只看主區寬度 ≤ 860；平板（主區 860–1100）先進適合寬度，不依輸入裝置判斷

### 15.3 2026-12-08（逐題確認後的補充）

- 放大層的 z-index 沿用 `workbench.css` 階梯原本保留給 VizZoom 的 900，不新增 `--wb-z-vizzoom`（§5.2）
- Skill／Agent 的改動逐檔列入 §13，含 note-scanner（§9）

---

## 16. 實作記錄（2026-12-08）

Task 165–168 逐 Task commit 於 `docs/viz-frame-fold-zoom`（規格原本寫實作另開 `feat/viz-frame`；為了不在共用的工作目錄切換分支，實作直接接在文件分支上）。

### 16.1 與規格不同之處

| 項目 | 規格 | 實作 | 原因 |
| --- | --- | --- | --- |
| 一開始就收合的外框 | §4.5：收合的節點不會進入視窗，IntersectionObserver 不會觸發 | 只靠 `grid-template-rows: 0fr` 時，高度 0 的元素捲進畫面仍會觸發 `client:visible`（零面積目標算相交）。改成：還沒手動切換過、且初始是收合的外框，`[data-nc-viz-body]` 設 `display: none`；手動切換後一律有 `is-fold`／`is-open`，走高度動畫 | 確保「展開前不 hydrate、不畫 Mermaid」真的成立 |
| Mermaid 的放大鈕 | §4.3：收合時放大檢視也能直接開 | Mermaid 的放大鈕是圖畫好之後才掛上（v1.17.0 的做法），收合中的 Mermaid 圖沒有放大鈕，展開後才出現 | 收合中的圖刻意不畫（§4.5），維持既有掛載時機 |
| 摘要列的 `hidden` | §4.2：`viz-fold.ts` 同步摘要列的 `hidden` | 摘要列的顯示完全交給 CSS，不用 `hidden` 屬性；JS 只同步 `aria-expanded` 與 `inert` | `hidden` 和 CSS 的初始狀態會打架（讀者偏好「全部展開」時 SSR 的 `hidden` 會晚一拍才拿掉）；`display: none` 本身就不進無障礙樹 |
| 放大層的矩形 | §5.2：量 `.wb-main` 與頁籤列 | 量 `#nc-main`（`.wb-main`）與 `.nc-main-pane`，兩者頂端的差就是頁籤列高度，再交給 `zoomRect` | 頁籤列有 island 與預繪層兩份 DOM，用 pane 的位置比較穩 |
| stacking context | §5.2：確認 `.wb-main`／`.nc-main-pane` 沒有建立 stacking context | `.nc-main-pane` 因 `view-transition-name` 本來就是 stacking context。比照 Drawer，放大層開著時 `.nc-main-pane:has(.nc-vz)` 設 `z-index: 7`，蓋過頁籤列與手機漢堡鈕；Palette（1000）、ToastHost（950）仍在上方（實測 ⌘K 開在放大層之上） | |
| 適合寬度的 Mermaid | §8：SVG 解除 `max-width` | `width: 100%`、`max-width: 100%`，另加 `max-height`（主區高度扣掉頁首），避免很高的圖被放到超出畫面 | |
| 手機頁首 | §5.6：次要按鈕收進「⋯」，沿用 MoreMenu | 「⋯」用既有的 `.wb-menu`／`.wb-menu-item`；`Esc` 提示在 ≤ 860 隱藏 | |
| `mermaid-zoom.ts` 傳 `title` | Task 167 | 沒有改：Mermaid 沒有 `title` 屬性（圍欄的 `title=` 是 figcaption），`zoomTitle` 本來就退回 caption 第一句 | |
| Skill 版本 | — | content-visualize `2.2.0-alpha.1`（沿用 `-alpha.1` 後綴慣例） | |

### 16.2 驗證結果

- `npm run check:wb`（含新的 `viz-frame.mjs`、`viz-zoom-css.mjs` 與更新過的 `mermaid-codeblock.mjs`、`note-theme-prepaint.mjs`）、`npm run check:upd` 通過；非 mermaid 圍欄的快照雜湊不變
- `npx tsc --noEmit` 維持 40 個既有錯誤、沒有新增；`npx astro build` 通過
- `node scripts/fixtures/viz-frame-sample.mjs --build`（npm pack 的套件、`NOTECRAFTAPP_DEV=1`）通過；fixture 工作區以 dev server 開啟實測：hash 指到收合外框裡的段落時自動展開、寬流程在適合寬度下排成一列
- Browser pane 實測（1440×900、375×812）：
  - 收合：作者設定、設定頁三種偏好、重新載入後第一次繪製即正確；一開始收合的生成元件展開前未 hydrate、Mermaid 展開後才畫、ER 內嵌未 hydrate；設定頁新的一列
  - 放大：適合寬度（Header、麵包屑、pill、Toolbar）、自由縮放（點陣畫布、100%、節點搬進畫布）、Esc 關閉後捲動位置不變、節點歸位、焦點回到觸發鈕、`#nc-scroll` 的 overflow 還原
  - ER 內嵌：放大後再按 ER 的展開全寬，第一次 Esc 收 ER、第二次關放大層
  - 手機：直接進自由縮放，次要按鈕收進「⋯」
  - ⌘K 的 Palette 開在放大層之上，Esc 只關 Palette

### 16.3 已知限制與後續

- 官網 `site/` 的 `npm run build` 在本機失敗於 `/docs/intro/architecture`（`ArchExplode` 的 `useState` 讀到 null，React 重複載入）；換回改動前的 `nc-enhance.ts` 一樣失敗，與本需求無關，另案處理。`site/scripts/sync-nc-prose.mjs` 已確認抽得到收合的樣式
- 官網 `/docs/guides/zoom/` 的圖版（`<Plate name="zoom">`）是舊外觀，已從頁面拿掉，待重新截圖後補回
- 自由縮放的紙張下限 880 沿用舊版，手機上會縮到約 35%；之後可依主區寬度調低下限
- 沒有 caption 也沒有 `title` 的 Mermaid 圖，放大層標題是「Mermaid · <slug>-mermaid-<n>」，可讀性普通

