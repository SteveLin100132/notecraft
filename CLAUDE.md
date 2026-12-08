# NoteCraft

以 Astro + MDX 為核心、由 AI 生成視覺化與動態互動元件並嵌入筆記的個人筆記 Web App。完整規格見 [docs/notecraft-prd.md](docs/notecraft-prd.md)。

## 技術棧

- **框架**：Astro 5 + `@astrojs/mdx`，輸出 `output: 'static'`
- **內容**：MDX 筆記放在 `src/content/notes/`，以 Content Collections 管理 frontmatter（title / description / tags / createdAt / updatedAt）
- **UI**：React（僅用於 AI 生成的互動元件）+ TailwindCSS
- **動畫 / 互動**：`motion`（Framer Motion，npm 套件名即 `motion`，**勿與舊 motion.js 混淆**）
- **圖表**：`recharts`（標準圖表）、`d3`（非標準）、手寫 SVG（流程 / 時序 / 架構圖優先）
- **3D**：`three`（~0.187.0，只用於「空間關係本身是重點」的生成元件；等角 Orthographic + OrbitControls，v1.15.0，[docs/notecraft-generated-three.md](docs/notecraft-generated-three.md)）
- **Mermaid**：`mermaid`（作者手寫的 ```mermaid 圍欄，瀏覽器端 lazy 載入；v1.17.0，[docs/notecraft-mermaid.md](docs/notecraft-mermaid.md)）
- **數學公式**：`remark-math` + `rehype-katex`（筆記內文的 `$…$`／`$$…$$`；KaTeX CSS 只在筆記頁載入，v1.14.0）
- **搜尋**：`pagefind`（build 階段索引）
- **部署**：Netlify 靜態部署，**無 Function、無執行時 API**
- **Node ^22.x、TypeScript**

## 目錄結構

```
src/
├── content/notes/              MDX 筆記原始檔
├── components/generated/        AI 生成的視覺化元件（一個 id 對應一個 .tsx）
├── components/wb/               Workbench 工作台的殼與各頁 island（Rail／Sidebar／Header／NotesWorkbench／Drawer／Palette…）
├── components/wb/dashboard/     Dashboard「總覽」的七張卡＋「更新月曆」的 Calendar／CalCell／CalDot／CalNote（不是獨立 island，由 DashboardWorkbench 渲染）
├── components/wb/tabs/          筆記頁籤：TabBar（island 入口，layout 每頁掛）＋TabStrip／TabMenu／TabAll／TabSheet／TabPop
├── components/wb/update/        檢查更新：UpdateHost（island 入口，layout 每頁掛）＋UpdateBlock／UpdateDrawer／UpdateChangelog／UpdateToast／UpdateParts
├── components/wb/graph/         /notes 的 Graph 檢視：GraphView（React.lazy 的入口，整個資料夾另外分包）＋GraphCanvas／GraphToolbar／GrColorMenu／GrOverlays／GrStates／useGraphViewport；窄畫面說明與骨架在 wb/GraphStatic.tsx（不進 lazy chunk）
├── components/wb/plugins/       /plugins 的空狀態：PluginEmpty（PlInstallEmpty／PlDataEmpty／PlHint／PlCmd／PlSnippet）＋PluginEmptyArt（6 張插圖）；複製鈕狀態在 wb/useCopyState.ts（與檢查更新共用）
├── components/islands/          其他 React island（TagEditor、Toc、PluginHost、SeriesNav…）
├── layouts/WorkbenchLayout.astro  三欄工作台的殼，所有頁面共用（簡報頁例外）
├── lib/workbench.ts             工作台索引（build 期、模組層快取）；client-safe 型別在 lib/wb-types.ts
├── lib/wb-dashboard.ts          總覽的純函式（treemap／方塊等級／其他 N 個）；只能 import type、無 JSX，scripts/checks/wb-dashboard.mjs 直接載入斷言
├── lib/wb-calendar.ts           更新月曆的純函式（月格／日曆週／翻頁／標題）；同樣只能 import type、不 import wb-time.ts，scripts/checks/wb-calendar.mjs 斷言
├── lib/wb-tabs.ts               頁籤清單的純函式（ensure／close／固定／移動／LRU／鄰居／重開）；只能 import type、不碰 window，scripts/checks/wb-tabs.mjs 斷言
├── lib/wb-tabs-store.ts         頁籤的 localStorage 讀寫（每次寫入先重讀、storage 事件同步）；lib/toast.ts 是 ToastHost 掛載前的提示佇列
├── lib/wb-nav.ts                換頁轉場分類（peer／drill／section）；lib/wb-tabs-prepaint.ts、lib/series-progress-pure.ts 是殼的預繪。三者都以 toString() 內嵌進 inline script：函式必須自足、只能 import type，check:wb 斷言
├── lib/wb-plugin-env.ts          /plugins 的情境判定（derivePluginEnv／pluginRowState）；lib/official-plugins.ts 是官方外掛清單與安裝指令。兩者只能 import type，scripts/checks/wb-plugin-env.mjs 斷言（併入 check:wb）
├── lib/update-check.ts          檢查更新的純函式（semver／落後版數／Node 需求／快取／toast 條件）；lib/changelog-parse.ts 解析 CHANGELOG。兩者只能 import type，scripts/checks/upd-*.mjs 斷言（npm run check:upd）
├── lib/update-store.ts          檢查更新的狀態（模組單例、localStorage、fetch）；lib/update-prepaint.ts 是 Rail 圓點預繪（toString() 內嵌）；lib/update-env.ts 是 build 期環境
├── lib/wb-graph.ts              Graph 檢視的純函式（buildGraphEdges／deriveGraph／標籤樞紐／著色分組／高亮集合＋JS 端的數值常數）；lib/wb-graph-layout.ts 是佈局（力導向、群聚、符合視窗、邊的幾何）。兩者只能 import type、不碰 window，scripts/checks/wb-graph.mjs 斷言（併入 check:wb）
├── lib/wb-graph-worker.ts       佈局的 Web Worker（節點超過 150 時用；只能由 new Worker(new URL(…)) 載入）；lib/wb-graph-prefs.ts 是 Graph 偏好的 localStorage 讀寫
├── lib/note-theme-prepaint.ts     筆記頁主題（np-d／np-o）與字級（--md-fs）的預繪；toString() 內嵌進 #nc-scroll 開頭的 inline script，必須自足，scripts/checks/note-theme-prepaint.mjs 斷言（併入 check:wb）
├── lib/remark-notecraft-mark.ts   `==螢光==` → <mark>；lib/remark-notecraft-ai-markers.ts 把待生成／失敗的 @ai-visualize 標記在原位畫成提示卡。兩者由 scripts/checks/note-page-remark.mjs 斷言
├── lib/viz-frame.ts               視覺化外框的純函式（收合摘要、放大層標題、初始狀態、放大層矩形）；只能 import type，scripts/checks/viz-frame.mjs 斷言
├── lib/viz-fold.ts                外框收合的事件委派、aria／inert 同步、hash 自動展開；頂層不碰 window／document、不 import `@/…`（官網 nc-enhance.ts 也用）
├── lib/links-scan.mjs            站內連結的掃描器（原始碼 → 連結的原始 URL 與行號）；只 import defs-scan.mjs、**不可碰 Node API**，由 defs-index.mjs 在同一次讀檔裡呼叫（結果在 DefNote.links），scripts/checks/defs.mjs 斷言
├── lib/defs-scan.mjs             定義與引用的掃描器（原始碼 → define／include／ref 的 id 與位置）；零 import 的 .mjs，Astro、dev-api、CLI 共用，scripts/checks/defs.mjs 斷言（npm run check:defs）
├── lib/defs-index.mjs            定義索引的純計算（buildDefIndex、slug、相對路徑改寫）；只 import github-slugger 與 defs-scan.mjs，**不可碰 Node API**：官網的「筆記頁」示範在瀏覽器裡也用它
├── lib/defs-state.mjs            定義索引單例（globalThis；讀檔、gray-matter、git-ignored warn）；remark plugin、workbench.ts、dev-api 共用。lib/defs-integration.mjs 處理 dev 跨檔失效
├── lib/remark-notecraft-defs-core.ts  define／include／ref 的 remark 核心，索引與路徑由呼叫端注入（app：remark-notecraft-defs.ts 接 defs-state；官網：site/src/lib/nc-render.ts 的 renderNoteSet）
├── lib/notes-ignore.mjs          .notecraft/ignore.json 的比對、走訪（walkNotes）與 .notecraft 位置解析（resolveNotecraftDir）；.mjs 是因為 Astro、dev-api、CLI 三種環境共用，scripts/checks/notes-ignore.mjs 斷言（npm run check:ignore）；build／dev 期單例在 lib/notes-ignore-state.mjs
├── styles/workbench.css         工作台樣式（--wb-* token；規則裡不出現色碼字面值）
├── dev-api/                     dev-only API（handlers.mjs 供 astro dev 與 CLI 共用）
├── pages/
│   ├── wb-index.json.ts        build 期輸出 /wb-index.json，給 Palette 與 Dashboard Drawer 延遲載入
│   ├── notes/[...slug].astro   筆記檢視頁
│   ├── plugins/                Plugin 資料檔與已安裝外掛
│   └── settings.astro          設定與關於
└── ...
.claude/
├── agents/                     四個 Subagent 設定檔
│   ├── note-scanner.md
│   ├── visualize-planner.md
│   ├── component-generator.md
│   └── mdx-writer.md
└── skills/
    └── content-visualize/SKILL.md
```

tsconfig path alias：`@/*` → `./src/*`、特別是 `@/components/generated/<id>` 用於 MDX 寫回的 import。

## AI 標記區塊（核心機制）

筆記中以 MDX 註解標記需 AI 處理的位置：

```mdx
{/* @ai-visualize
id: oauth-flow
type: diagram | chart | timeline | table | motion | free
prompt: |
  自然語言描述
title: 選用，放大檢視的標題
collapsed: 選用，true 時外框預設收合
status: pending | generated | locked | failed
*/}
```

處理流程由作者在 Claude Code 對話中觸發，依序由四個 Subagent 協作：

1. **note-scanner**（haiku, 唯讀）— 掃描 MDX 找出標記區塊、列出孤兒元件
2. **visualize-planner**（sonnet, 唯讀）— 依 `content-visualize-skill` 決策樹規劃方案
3. **component-generator**（sonnet, 可寫檔）— 寫元件到 `src/components/generated/<id>.tsx`，跑 `tsc --noEmit` + `astro build` 驗證，失敗自動修最多 3 次
4. **mdx-writer**（haiku, Edit only）— 在標記區塊下方寫入 `import` 與 JSX、更新 `status`

### 處理規則

- `status: locked` 永不覆寫元件；唯一例外是外框屬性 `title`／`collapsed`，mdx-writer 可以只同步 `GeneratedFrame` 的這兩個屬性（不改 `status`，v1.18.0）；`status: failed` 預設不重跑，除非作者調 prompt 後明確要求
- 同檔內 `id` 重複 → 標註錯誤、跳過該重複 id，**不中止其他標記**
- **孤兒元件**（標記已刪、元件還在）由 note-scanner 回報，**必須作者明確同意才可刪除**
- 驗證未通過前**不寫回 MDX**，避免引用到壞元件
- 只有含互動 / 動畫時加 `client:visible`；純靜態 SVG 不加
- `GeneratedFrame` 的元件本體外面那層 `data-nc-viz-body` 是「放大檢視」自由縮放的搬移目標，**不可拿掉**（見 [VizZoom.tsx](src/components/islands/VizZoom.tsx)）；它外面還有 `.nc-viz__bi`（收合的高度動畫）

### 元件白名單

允許 import：`react`、`react-dom`、`motion`、`recharts`、`d3`、`clsx`、`tailwind-merge`、`lucide-react`（圖示）、`three`（含 `three/addons/...`）、專案內相對路徑。其他套件**先在對話中徵詢作者**。
唯一來源是 `src/lib/generated-component-whitelist.ts`（只放 root package，子路徑以 root package 比對）；改完跑 `npm run sync-skill`。**`skill-template/` 是 sync 的產物，不要手改**——Skill／Agent 的規範一律改 `.claude/` 再 sync，改了內容要升 `sync-skill-template.mjs` 的 `VERSION`（`init-skill --check` 靠它判斷過期）。

### 視覺化選型（決策樹要點）

| Prompt 描述 | 採用方式 |
| --- | --- |
| 流程 / 時序 / 狀態機 / 架構 | 手寫 SVG（不引入函式庫） |
| 有軸的量化資料 | recharts；非標準才用 d3 |
| 時間軸 / Gantt | 手寫 SVG |
| 含豐富欄位的比較表 | Tailwind `<table>`，不要做成 SVG |
| 動畫 / 互動 / scroll-driven | `motion`（Framer Motion） |
| 空間關係本身是重點（層疊、拓撲遠近） | `three` 等角 3D（規範與骨架在 content-visualize SKILL.md「3D 元件（three）」；先問「畫成等角 SVG 會不會損失資訊」） |
| 複合需求 | 組合上述，不要二選一 |

作者在筆記裡手寫的 ```mermaid 圍欄會渲染成圖（v1.17.0）；**AI 生成（四個 Subagent）仍不用 mermaid**，`mermaid` 也不在生成元件白名單裡。

### 樣式規範

色票、字級、間距、圓角、陰影一律遵循外部 **`trendlink-design` Skill**。生成元件前先讀取其 SKILL.md，優先使用其 token / class，**不要硬編碼色碼**。僅在 prompt 明確要求跳脫設計系統時例外，並在對話中說明。

## Workbench 工作台（v1.0.0）

殼是 Rail 52 + Sidebar 240 + 主區（Header／Toolbar 40／Body），**整頁不捲動**，只有 `#nc-scroll.wb-body` 與 Sidebar 內部捲動。
完整設計見 [docs/notecraft-workbench.md](docs/notecraft-workbench.md)，像素級規格在 `docs/prototype/design_handoff_workbench/`。

- **殼的切分**：能在 build 期畫完的用 `.astro`（Rail、Sidebar 樹、靜態頁首）；Header Tab／Toolbar／Body／Drawer 是同一份 state 的頁面
  （`/notes`、Dashboard、`/plugins`、`/settings`）由**同一個 island** 渲染，layout 以 `bare` 掛它；只有 Toolbar 與 Body 由 island 輸出的用 `bareBody`
- **`id="nc-scroll"` 不可拿掉**：`Toc`、筆記頁 inline script 靠它找捲動容器。island 自己輸出 Body 時也要帶這個 id
- **列的 DOM 規則**：單擊開 Drawer 的列是容器，內含並排的 `<button class="wb-row-main">` 與常駐的 `<a class="wb-row-open">`，**連結不可包在按鈕裡**；
  格狀的小目標（標籤分布 treemap 方塊、月曆的 14px 色塊）例外：純 `<button>` 走 `rowHandlers`、無常駐開啟連結（Dashboard §6.4、Calendar Q2）；
  單擊即導覽的列（系列、標籤、資料檔）整列是 `<a>`
- **資料夾與顯示用路徑一律來自真實檔案路徑**（`WbNoteRow.path`），不是會被 slug 化的 `entry.id`；`?folder=` 的值也是真實路徑。slug 只用於 `/notes/<slug>` 與 localStorage key
- **本機絕對路徑不得出現在任何輸出的 HTML／JSON**（`/wb-index.json` 序列化後若含 cwd 會直接 throw）。唯一例外是 dev-only 的 `vscode://` 連結。
  build 完由 `src/lib/no-local-path-integration.mjs` 掃整個產物的 `.html`／`.json` 兜底（含 island props）；要給 dev 用的路徑（如 `rendererPath`）一律 `isDev &&` 守衛
- **`astro build --outDir` 必須在 astro 的 cwd（viewer 是執行目錄、主 repo 是 app 根）底下**：否則 Astro 5 經 `<cwd>/.astro/` 中轉、把 content layer 的 `data-store.json`（筆記原文＋本機路徑）等整包複製進產物，並在 build 後刪掉 `.astro/`。
  CLI 一律 build 到 staging 再搬進快取（viewer：`<執行目錄>/.nc-state/build/`；主 repo：`node_modules/.notecraft-build/<hash>/`；`runAstroBuild` 會斷言）；`src/lib/content-layer-guard-integration.mjs` 在產物端兜底，`node scripts/fixtures/content-layer-leak.mjs [--app <另一磁碟的 app>]` 是整合驗證（1.10.1）
- **相對於「今天」的量在瀏覽器算**（`lib/wb-time.ts`，當地時區），SSR 以「—」佔位；靠 localStorage 的東西（閱讀進度、收藏、偏好）SSR 一律當作沒有
- 篩選全在 query string（`?folder=`、`?series=`、`?tag=`、`?pending=1`、`?fav=1`、`?view=`），island 內切換用 `history.replaceState`；分組與搜尋字串不進網址
- `Escape` 走 `lib/wb-escape.ts` 的共用堆疊（Palette → Modal → Drawer → Sidebar 抽屜），浮層不要各自掛 keydown
- 樣式規則只引用 `--wb-*` token；DS 沒有的七個值集中在 `workbench.css` 開頭
- **Dashboard 總覽**（v1.4.0，[docs/notecraft-workbench-dashboard.md](docs/notecraft-workbench-dashboard.md)）：兩個瀏覽器端資料來源（今天、localStorage 閱讀進度）只由 `DashboardWorkbench` 各持有一份往下傳（`now`／`live`／`readingVersion`），SSR 一律佔位（「—」、只畫底環、不畫長條、不輸出日誌清單）；class 沿用 prototype 的 `dv-` 名稱、新色值全在 `--wb-dv-*`；treemap 與週窗由 `npm run check:wb` 鎖住
- **更新月曆**（v1.5.0，[docs/notecraft-workbench-calendar.md](docs/notecraft-workbench-calendar.md)）：`?tab=calendar`（舊 `?tab=week` 視同）。月曆用**日曆週（週日→週六）**，總覽 KPI「本週更新」與更新日誌仍是滾動 7 天，兩者數字可以不同；`anchor` 由 `now` 推、SSR 不輸出任何日期格；`view`／`anchor` 不進網址；新底色在 `--wb-cal-*`、格子上的小字用 `--wb-muted-ink`；`cal-` 規則必須放在 860px 媒體規則之前；月格與日曆週由 `check:wb` 鎖住
- **筆記頁籤**（v1.7.0，[docs/notecraft-workbench-note-tabs.md](docs/notecraft-workbench-note-tabs.md)）：Header 之上 34px 頁籤列，由 layout 每頁掛 `TabBar client:load`；頁面以 layout 的 **`tab` prop** 宣告自己是頁籤（目前只有筆記頁與 `/view` 資料檔頁）。
  清單存 `nc-tabs-v1:<workspaceLabel>`（依工作區分開），**含標題快照**、idle 時以 `/wb-index.json` 覆寫並清掉已不存在的；SSR 只輸出空列（手機是空的計數框）。
  頁籤是 `<a role="tab">` 並排 ✕（中鍵關閉）；捲動還原遇網址 hash 讓位、還原期間不記錄；快捷鍵只用 ⌥ 且比對 `event.code`、輸入元件內不攔；
  頁面剛載入時要發的提示走 `lib/toast.ts`（`nc-toast` 事件在 ToastHost 掛載前會遺失）；刪除筆記要先關掉對應頁籤
- **Loading 與轉場**（v1.8.0，[docs/notecraft-workbench-loading-transitions.md](docs/notecraft-workbench-loading-transitions.md)）：跨文件 View Transitions，只有 `.nc-main-pane` 命名 `nc-main`，Rail／Sidebar／頁籤列不動；
  **`@view-transition` 必須在 head 的 inline `<style>`**（只放外部 CSS 時，快速就緒的頁面會被 Chrome 中止轉場），與 `workbench.css` 的同名規則由 `check:wb` 對照；head 固定 `rel=expect` 主區開頭的 `#nc-pane-start`（否則新頁快照沒有主區）。
  頁籤列與 Sidebar 系列進度由 inline script 在第一次繪製前預繪，頁籤畫在**島外**的 `#nt-pre`（**不可改 island 自己的 DOM**，React 18 會 hydration mismatch），TabBar 清單含目前頁面時移除；`.nt-ind` 的 `view-transition-name` 同一份文件只能有一個。
  捲動還原在主區結尾的 inline script（`data-nc-restored`）；`.nc-main-pane` 不設 position（Drawer 以 `.wb-main` 為定位基準）。骨架外層不用 `.wb-host` class（`Toc.tsx` 以它量寬度）。新 token 一律 `--wb-*`，每條動畫要有 reduced-motion 對應
- **檢查更新**（v1.9.0，[docs/notecraft-workbench-update-check.md](docs/notecraft-workbench-update-check.md)）：瀏覽器端直接查 `registry.npmjs.org/notecraftapp`，**部署站也提示**（dev-only 原則的刻意例外），**不分 viewer／部署站、只有一套文案**。
  結果存 `nc-update-v1`（**`cur` 與目前版本不同就整份作廢**）、30 分鐘節流；自動檢查失敗零痕跡（不顯示、不寫 `at`、不印錯誤），只有手動失敗顯示一行字。
  layout 每頁掛 `wb/update/UpdateHost client:idle`（toast、Drawer portal 進 `#nc-main`）；Rail「設定與關於」的圓點由 Rail 之後的 inline script 以 `lib/update-prepaint.ts` 的 `railHint` 預繪（`toString()` 內嵌，必須自足）。
  store 是 `lib/update-store.ts` 模組單例，`UpdateHost`／`SettingsView`／`Palette` 共用。CHANGELOG 由 jsDelivr `notecraftapp@<latest>/CHANGELOG.md` 取、GitHub raw 備援，所以 **`CHANGELOG.md` 必須留在 `package.json` 的 `files`**；
  只列 npm 上發佈過的版本（沒單獨發佈的段落不列）、「內部」類別不顯示；版本標題必須是 `## [x.y.z] - YYYY-MM-DD`，`npm run check:upd` 以真實 CHANGELOG 斷言（含與官網 `readReleases()` 對照）
- **Plugin 頁空狀態**（v1.11.0，[docs/notecraft-workbench-plugin-empty-states.md](docs/notecraft-workbench-plugin-empty-states.md)）：情境只由 `lib/wb-plugin-env.ts` 的 `derivePluginEnv` 判定，**只看啟用中外掛**，UI 不自己數規則或外掛；切換啟用狀態到重載前不重算（啟用後命中哪些檔要 build 才知道），只收起提示。
  官方外掛清單與安裝指令只從 `lib/official-plugins.ts` 讀。**正式環境不出現任何 `npx` 指令**、plugins.json 範例或設定提示（「安裝新外掛」說明框也是 dev-only）；Sidebar 0 檔時 dev 留「尚無資料檔」入口、正式整段不畫。class 沿用 handoff 的 `pl-`，標題／說明／按鈕沿用 `pt-empty-*`
- **定義與引用**（v1.12.0，[docs/notecraft-workbench-define-ref.md](docs/notecraft-workbench-define-ref.md)）：`::::define{id label?}`、`::include{id}`、`:ref[文字]{id}`。**引用只寫 id**（全域唯一、可用中文；`{#a.b}` 簡寫遇到 `.` 會變 class，一律寫 `id="…"`）；define 只能放最上層、不可巢狀、裡面不能有 `import`／`export`。
  `remarkNotecraftDefs` **排在 `remarkDirective` 之後、`remarkNotecraftDirectives` 之前**，嵌入的子樹以 `this.parse()` 解析後走同一條管線；引用數、反向連結、錯誤只由 `defs-state.mjs` 的索引計算，UI 不自己數。
  嵌入處與預覽卡**不渲染元件**（需要 import 的 JSX、`{…}` 運算式一律 placeholder），來源頁照常；嵌入的標題相對化、id 為 `inc-<defId>-<slug>[-n]` 並進 TOC。
  預覽內容放在文末 `div[hidden][data-pagefind-ignore][data-nc-def-templates]`，**不可改用 `<template>`**（hast 的 template 內容在 `content`，MDX 會輸出空的 template）；`RefLayer` 複製時要先清掉 `data-enhanced`。include 也帶 `data-pagefind-ignore`。
  「被 N 篇引用」與筆記頁的反向連結 Drawer 用 build 期 props，不抓 `/wb-index.json`；NoteDrawer 與 Palette 用 `/wb-index.json` 的 `defs`。`.ts` 端不碰 `node:*`／`process`（放 `defs-state.mjs`，避免 tsc 錯誤增加）。
  樣式放在 `global.css` 的筆記內文區段（`prose styles for MDX note bodies` 與 `unstyled button reset` 之間），官網 `site/scripts/sync-nc-prose.mjs` 才抽得到（`:root` 在官網改成 `.ncp`，另帶 workbench.css 的 `:root` token）。
  改了 remark plugin 或 dev-api 要**重啟 dev server**（它們在 astro.config 載入）；整合驗證 `node scripts/fixtures/define-ref-html.mjs`（先 build）、`node scripts/fixtures/define-ref-scale.mjs --build`
- **Graph 檢視**（v1.13.0，[docs/notecraft-workbench-notes-graph.md](docs/notecraft-workbench-notes-graph.md)）：`/notes?view=graph`，文件模式（力導向）與標籤模式（群聚）。
  **邊只由 `lib/wb-graph.ts` 的 `buildGraphEdges` 在 build 期計算**（`WbIndex.graph.edges`，同時是 `/notes` 的 island props）；連入數、級距、孤島只由 `deriveGraph` 計算，UI 不自己數。四種邊：`ref`／`inc`（每個不同的定義 id 算 1）、`link`（每出現一次算 1；含 `/notes/…`、`/view/…`、相對連結、`<PluginView src>`、資料檔的 `meta.backTo`）、`seq`（系列相鄰章節）；方向一律是「來源 → 被參照的一方」，目標不存在的直接略過。
  佈局是固定種子的純函式、算完即靜止，`check:wb` 斷言的是**性質**（確定性、不重疊…）不是座標快照；斥力是 O(n²)，節點 > 150（`GR_DENSE`）改由 Web Worker 算、先畫骨架、模式切換不做移動動畫。
  **SSR 不輸出任何節點**（build 期看不到 `?view=`，SSR 永遠是 List）；`GraphView` 以 `React.lazy` 另外分包，窄畫面（≤ 860）不下載它。island 自己輸出的 Body 仍要帶 `id="nc-scroll"`。
  渲染的四條規矩：平移縮放只改 `.gr-world` 的 `transform` 與 `--k`（標題字級、熱區寬度寫成 `calc(… / var(--k))`）；淡出用根元素的 `.is-dimming` 加元素的 `.hot`、一律 `fill-opacity`／`stroke-opacity`，**不對群組設 `opacity`**；標題顯示門檻由根元素的 `data-labels`／`data-near`／`.dense` 決定；模式切換的動畫直接改 DOM 屬性、不經過 React。
  換頁的目標（資料檔節點、標籤樞紐、「清除篩選」）是真的連結（Sidebar 的高亮是載入時畫的，island 內改網址不會更新它）；筆記節點是 `role="button"`，單擊走 `rowHandlers`、Enter／Space 等同單擊。標籤樞紐取全站前 8 個（＋篩選中的標籤），著色超過 8 組的歸灰色「其他」。
  偏好存 `nc-graph-prefs-v1`（模式、著色、邊的開關、孤島、圖例），不進網址。token 一律 `--wb-gr-*`、只寫亮色，`gr-` 規則必須在 860px 媒體規則之前；JS 也要用的數值（半徑、縮放門檻、淡出值、移動時長）在 `wb-graph.ts` 有同名常數，`check:wb` 對照兩邊。
  改了 `links-scan.mjs` 要**重啟 dev server**。整合驗證 `node scripts/fixtures/notes-graph-sample.mjs --build`（約 65 篇，邊與產生器記下的逐條比對；另有 `--n 300`、`--no-links`、`--out <dir>`）
- **筆記閱讀頁**（v1.14.0，[docs/notecraft-workbench-note-page.md](docs/notecraft-workbench-note-page.md)）：`#nc-scroll` 帶 `np-scroll` 與主題 class（**`np-d` 品牌、預設**／`np-o` 經典），字級倍率寫成 `--md-fs`（16px × 0.9／1／1.1／1.2／1.25）；偏好是 `nc-workbench-prefs-v1` 的 `noteTheme`／`noteFontScale`，由 `lib/note-theme-prepaint.ts` 在第一次繪製前套上（必須在主區結尾的捲動還原之前）。
  版面是 `.np-host`（container）＞ `.np-page`（內文＋目錄欄），斷點用 container query 量內容寬（≥ 900 目錄 220、720–900 目錄 184、< 720 單欄），不看視窗寬；H1／描述／資訊列在文內（`.md-head`），殼的頁首標題加 `titleReveal`、捲過文內 H1 才出現。
  **內文樣式全部在 `global.css` 的 prose 區段、尺寸一律 em**（跟著 `--md-fs`）；共用規則不加前綴、主題差異以 `.np-d`／`.np-o` 前綴寫在區段最後；**沿用 `nc-*` class，不改成 handoff 的 `md-*`**。頁面殼、目錄、系列導覽在 `workbench.css` 結尾。
  語法**不加 handoff 的別名**（`warning` 不是 `warn`、`{collapsible open}` 不是 `fold`、`<PluginView src>`）。新語法：`:::code-group`（分頁名取 `title=`）、`:::details[問題]{open}`（連續的包成 `.nc-dets`）、`:::figures`、`:::dl`（每項以粗體開頭）、`==螢光==`、` ```diff `（`lang=ts` 指定內容語言）、`$…$`；步驟多 `err`／`skip`，寫了 `status` 才有狀態 pill（`.is-set`）。
  `.nc-viz`（GeneratedFrame）裡的標題屬於元件，不套品牌的底線與金線、不插錨點；**放大檢視（VizZoom）與「複製提示詞」維持原樣**。待生成標記在原位畫（`data-pagefind-ignore`），文首不再列。目錄**維持 H1–H3**。不做暗色模式。
  改了 remark plugin 要重啟 dev server；驗收 fixture `node scripts/fixtures/note-page-sample.mjs --out tmp/note-page-ws`（再用 launch.json 的 `note-page-fixture-win`）或 `--build`
- **Mermaid 圖**（v1.17.0，[docs/notecraft-mermaid.md](docs/notecraft-mermaid.md)）：```mermaid 圍欄由 `remark-notecraft-codeblock.ts` 在 build 期輸出 `figure.nc-viz.nc-mmd[data-nc-mermaid]`（標題列、預留高度的骨架、隱藏的錯誤列與備援程式碼塊），
  瀏覽器端由 `lib/mermaid-render.ts` 的 `enhanceMermaid` 捲到附近才 `import("mermaid")`、一次畫一張；**模組頂層不碰 window／document、不 import `@/…`**（官網 `site/src/lib/nc-enhance.ts` 也用它），放大檢視由呼叫端注入（app 是 `lib/mermaid-zoom.ts` 以 `createRoot` 掛 VizZoom，官網不掛）。
  配色是 `theme: "base"` 加 `MMD_TOKENS`（themeVariables → `--wb-*`，`check:wb` 斷言 token 都在 `:root`）；`securityLevel: "strict"`、`htmlLabels: false`。語法錯誤 dev／正式都一樣：退回程式碼塊＋一行錯誤（`mermaidErrorLine`），不讓 build 失敗。
  `data-nc-viz-body` 不可拿掉（VizZoom 的搬移目標）；整個 figure 帶 `data-pagefind-ignore`；預覽卡模板（`data-nc-def-templates` 底下）改輸出 `.nc-inc-ph` 佔位、不畫圖；預留高度依圖種係數（`MMD_H_PER_LINE`），figure 設 `overflow-anchor: none`。
  非 mermaid 圍欄的輸出由 `scripts/checks/mermaid-codeblock.mjs` 的快照雜湊鎖住。整合驗證 `node scripts/fixtures/mermaid-sample.mjs --build`（`--out <dir>` 只寫工作區）
- **多個筆記資料夾同時執行**（v1.16.0，[docs/notecraft-multi-instance.md](docs/notecraft-multi-instance.md)）：Astro 的 content layer 狀態（`.astro/data-store.json`、`node_modules/.astro/`）放在 root 底下、不分筆記資料夾，
  所以 viewer 的 astro 一律在**每個筆記資料夾一份的執行目錄** `~/.notecraft/cache/<hash>/app/` 跑（`bin/run-root.mjs`；複製 `package.json` 的 `files` 扣掉 `bin/` 等，`node_modules` 是連到 `app-<version>` 的連結，Windows 用 junction）。
  **主 repo（packageRoot 有 `.git`）不用執行目錄**（要改 `src` 即 HMR），仍不支援多開；`NOTECRAFTAPP_DEV=1` 的 pack 套件會用、且每次啟動重新同步。
  `NOTECRAFT_RUN_ROOT=1` 時 `astro.config.mjs` 把 `cacheDir`／`vite.cacheDir` 指到 `.nc-state/`、`fs.allow` 加 `node_modules` 的真實路徑；**沒有這個變數時設定不可有任何差異**。
  新增執行期需要的頂層資料夾或設定檔時，確認 `runRootEntries` 收得到（`check:run-root` 以真實 `package.json` 斷言）。
  同一個筆記資料夾只能有一個行程：鎖檔 `cache/<hash>/run.lock.json`（**在執行目錄外**，要先拿鎖才能重建執行目錄）。「產物不可含本機絕對路徑」的兩道護欄要涵蓋 app 本體路徑（`node_modules` 真實路徑的上一層）。
  整合驗證 `node scripts/fixtures/multi-instance.mjs [--build]`
- **視覺化外框：收合與放大檢視**（v1.18.0，[docs/notecraft-viz-frame.md](docs/notecraft-viz-frame.md)）：`GeneratedFrame`、Mermaid、`PluginView` 共用同一組外框 DOM：標題列最左是 `button.nc-viz__fold`（chevron＋類型標籤，**連結與其他按鈕不可包進去**）、其下 `.nc-viz__sum` 摘要列、`.nc-viz__b#ncv-<id>` ＞ `.nc-viz__bi` ＞ `[data-nc-viz-body]`。
  收合的**初始狀態完全由 CSS 決定**：作者的 `data-nc-fold`（`collapsed` prop／Mermaid 圍欄 meta）、讀者偏好 `#nc-scroll[data-viz-default]`（`nc-workbench-prefs-v1` 的 `vizDefault`，由 `note-theme-prepaint` 在捲動還原之前預繪）、手動 `.is-fold`／`.is-open` 優先；`lib/viz-fold.ts` 只同步 `aria-expanded` 與 `inert`，手動狀態不記（Q1）。一開始就收合的外框內容 `display:none`，元件不 hydrate、Mermaid 不畫，展開時派發 `nc-viz-toggle`。
  放大檢視（`VizZoom`）：外框 figure 本身加 `.nc-vz` 改成 `position: fixed` 蓋住主區（頁籤列以下，`zoomRect`），「適合寬度」**不搬 DOM**、「自由縮放」才把 `data-nc-viz-body` 搬進 `CanvasViewport skin="workbench" controls="external"`；主區 ≤ 860 直接自由縮放。
  Header／Toolbar 以 portal 掛在外框最前面的 `.nc-vz-chrome`、用 `.wb-hd`／`.wb-tb` 既有 class；原位插等高 `.nc-viz-parked`；`#nc-scroll` 開著時 `overflow: hidden`；Esc 走 `pushEscape`（ER 內嵌的全寬先退）；不設 `aria-modal`、不寫歷史；z-index 900，開著時 `.nc-main-pane` 抬到 7。
  **放大層的祖先（`.nc-main-pane`、`#nc-scroll`、`.np-host`、`.np-page`、`.md-art`…）不可有 transform／filter／perspective／contain: paint|layout**，否則 fixed 被困住，`scripts/checks/viz-zoom-css.mjs`（check:wb）鎖住；`nc-vz-` 規則在 860px 媒體規則之前。
  官網只有收合（`nc-enhance.ts` 呼叫 `enhanceVizFold`）。整合驗證 `node scripts/fixtures/viz-frame-sample.mjs --build`（`--out <dir>` 只寫工作區，launch.json 的 `viz-frame-fixture`）
- **空狀態插圖**（v1.5.1，[docs/notecraft-workbench-empty-states.md](docs/notecraft-workbench-empty-states.md)）：只有更新日誌與 AI 佇列用 `wb/EmptyState.tsx`（class 沿用 prototype 的 `pt-empty*`），其他空狀態仍是 `wb-empty`／`dv-empty` 單行字；插圖 SVG 的顏色用 `style` 寫 `--wb-*` 變數（presentation attribute 在部分瀏覽器不解析）、不新增 token；更新日誌空時清單加 `is-empty`（不捲），矮視窗（≤820 高）規則縮插圖

## Plugin System（v0.6.0）

讓結構化 JSON 資料檔被「可安裝的渲染器」畫成頁面。與 `@ai-visualize` 的分界：
**同一種形狀的資料會反覆出現 → plugin；只為這一段文字服務 → `@ai-visualize`。**

完整設計見 [docs/notecraft-plugin-system.md](docs/notecraft-plugin-system.md)。

```
<專案根>/.notecraft/
├── ignore.json                     排除檔案（類 .gitignore，見下方「排除檔案」）
├── plugins.json                    映射：哪些檔案交給哪個 plugin
└── plugins/
    ├── _types.d.ts                 安裝時產生，供 renderer 取 PluginRendererProps
    └── <id>/
        ├── notecraft-plugin.json   身分證（id / title / version / dataSchema / engines）
        ├── renderer.tsx            入口，檔名固定
        └── schema.json             資料的 JSON Schema
```

### 幾條不會變的規則

- **`plugins/`（官方 store）不隨 npm 發佈**（v1.11.0）：app 根目錄的 `/plugins/*/renderer.tsx` glob 只給主 repo 用（Q17）；放進 `package.json` 的 `files` 會讓每個 viewer 工作區都「內建」官方外掛。`check-plugins` 以 `npm pack --dry-run` 把關。同 id 撞名時以 `.notecraft/plugins/` 為準（`PLUGIN_ROOTS` 與兩條 glob 的**順序即優先序**）。
  驗證 viewer 行為要用 `npm pack` 出的套件並設 `NOTECRAFTAPP_DEV=1`，否則 CLI 會 re-exec 到 `~/.notecraft/app-<version>/` 的舊副本；`node scripts/fixtures/plugin-empty-states.mjs [--build]` 已包好
- **`plugins.json` 頂層 `disabled: string[]`**（v1.0.0）：停用的 plugin 其所有規則在比對前就略過、等同不存在，也不參與安裝檢查（壞掉的 plugin 先停用，站仍 build 得出來）。停用不是解除安裝，renderer 仍在 client chunk
- **`meta.backTo` 是 app 層約定的第三個 meta 欄位**（與 `meta.title`、`meta.description` 並列）：「回到來源筆記」的站內路徑，只接受單一 `/` 開頭，不符者忽略並 warn
- **manifest 的 `meta`（v1.6.0）以 JSON Pointer 改指上述三個欄位的來源**（例：OpenAPI 的 `/info/title`、`/x-notecraft-back-to`），給資料格式不是自己定的 plugin 用；省略的鍵退回 `meta.<鍵>`。取值在 `src/lib/plugin-meta.ts`，之後的清理（去 Markdown、backTo 驗證）與 `meta.*` 相同
- **`<PluginView src options anchor>`（v1.6.0）**：`options` 淺合併在規則的 options 之上、只影響這一處內嵌；`anchor` 是「開啟完整檢視頁」連結的 hash，app 不解讀。prop 叫 `src`（不是 `file`）
- **入口固定 `renderer.tsx`**，manifest 不放 `entry`；吃哪些檔完全由 `plugins.json` 的 `files` 決定，manifest 也不放 `accepts`
- **`files` 的基準是 notesDir** —— 資料檔必須放在筆記資料夾內；不允許比對 `.md` / `.mdx`
- **一檔被多條規則命中 → 第一條勝**，build 印 warn
- **失敗一律 build fail**（plugin 未裝、JSON 壞、schema 不符）。只有「渲染器在瀏覽器 throw」才走錯誤卡片
- **plugin 只能 import 既有白名單**（與 AI 生成元件共用 `src/lib/generated-component-whitelist.ts`），安裝時就擋、不拖到 build
- **資料一律 inline 成 island props**；超過 256 KB 印警告（注意 Astro 的 props 編碼會讓 HTML 約為 JSON 的 3 倍）

### 渲染器要透過 `PluginHost` 掛載

**不要**從 `getPlugins()` 取出元件直接掛 `client:load` —— build 會以 `NoMatchingImport` 失敗。
Astro 的 hydration 指令要在編譯期就知道元件來自哪個模組。渲染器的 glob 在
`src/components/islands/PluginHost.tsx` 裡（會進 client chunk），
`src/lib/plugins.ts` 只做 build 期解析（它用 `node:fs`，不能進 client）。
既有的簡報頁是同一個形狀。

### 系列

章節識別碼可以是筆記 slug，也可以是 `view:<路徑去副檔名>`。兩者一視同仁：有序號、
計入進度分母、可標記已完成。**閱讀進度的 localStorage key 用未經轉換的識別碼原字串**
（含 `view:` 前綴），否則筆記 `a/b` 與資料檔 `view:a/b` 會撞同一格。

### 官方 store

repo 根目錄的 `plugins/`，隨 GitHub 發佈 —— **推上預設分支就等於發佈**。
因此 `npm run check-plugins` 是必要的護欄：驗 manifest、registry 無漂移、
`example/` 底下**所有** `.json` 通過自己的 schema，並實際配這些資料 build 一次（官方 plugin 以此保留舊版資料格式的範例當相容測試）。
它也串接 `scripts/checks/*.mjs` —— 以 Node 22.6+ 原生 strip-types 直接載入 plugin／app 的純函式 `.ts` 做斷言（不引入 test runner）；
**被它載入的 `.ts` 只能有 `import type`（或帶副檔名的相對 import，如 `./derive.ts`）、不能有 JSX**。`prepublishOnly` 會跑它。
規模測試用的產生器放 `scripts/fixtures/`，**不要放 `scripts/checks/`**（那裡每支 `.mjs` 都會被當成檢查執行）。

- **plugin 以 `<style>{CSS}</style>` 注入樣式時，CSS 字串不可含 `< > & " '`**：React SSR 會把它們跳脫成實體，`<style>` 裡不會解回來，選擇器壞掉且 hydration 失敗（ER plugin 由 `scripts/checks/er-styles.mjs`、OpenAPI plugin 由 `oar-styles.mjs` 把關）
- **資料檔 `meta.description` 允許 Markdown**：app 端的 `ResolvedDataFile.description` 已是第一段純文字、`descriptionIndex` 是全文純文字（`src/lib/strip-markdown.ts`）；不要在 app 端直接輸出 `data.meta.description`

### ER Diagram Renderer v1.3（官方 plugin：多重性、複合 FK、多對多）

[docs/notecraft-er-cardinality.md](docs/notecraft-er-cardinality.md)。定位是**通用 ER**：資料格式與 UI 文案不出現任何 ORM、框架或資料庫產品的用語。

- **關聯只在 `derive.ts` 推導**（`foreignKeys[]` 與欄位 `fk` 正規化成 `Edge`，含 `cols`／`refCols`／兩端 `card`）；畫面一律讀 `D.edges`／`D.fksOfColumn`，**不要再直接讀 `c.fk`**（v1.2 的 Diagram 自己重算過一份，Task 150 已收掉）
- nullable：欄位 `nullable` > `requirement[].nullable` > 不可為 null（不依語彙名稱猜）；子端是「外鍵欄位**包含**某個唯一鍵」才是 1:1；明確 `cardinality` 一律優先、與約束矛盾也不警告
- 線一律從子表畫到父表：**子端是 `markerStart`、父端是 `markerEnd`**（`orient="auto-start-reverse"`）；marker 每種「形狀 × 色調」一個、id 以 `useId()` 加前綴，同頁多個內嵌才不會互相引用
- 資料問題（10 種代碼）只提示不擋 build：SSR 每檔印一次（build log）、dev 瀏覽器印一次；官方範例必須零診斷（`er-derive.mjs`）
- 舊版範例 `example/schema.v1.1.json`、`example/schema.v1.2.json` 一個欄位都不准改，三份範例都用最新的 `schema.json` 驗

### OpenAPI Renderer（官方 plugin，v1.0.0／app v1.6.0）

[docs/notecraft-openapi-renderer.md](docs/notecraft-openapi-renderer.md)；像素級規格在 `docs/prototype/design_handoff_openapi_renderer/`。

- 只保證 OAS 3.0／3.1；其他 3.x 以 3.1 規則盡力渲染並警示；**Swagger 2.0 不 build fail**，dataSchema 放行、頁面顯示轉檔指引、SSR 時在 build log warn 一次
- dataSchema 只驗外形；`$ref` 斷掉、operationId 重複等瑕疵由 `derive.ts` 容錯並在 dev console warn，不 throw
- 路由照 app 規則只去 `.json`：`api/orders.openapi.json` → `/view/api/orders.openapi`
- page 模式位置與 hash 雙向同步（`#tag/x`、`#op/<operationId 或 method/path>[/responses/409]`、`#schema/X`），`replaceState`；**SSR 一律總覽、一律 cURL**，hash 與 `localStorage`（`oar:v1:lang`）都在 effect 後才讀
- **embed 不讀寫 hash、不掛 keydown、不畫外框**（外框是 `GeneratedFrame`）；連結走 `LinkCtx`（page 攔下走元件內路由、embed 是指向 `/view/…#…` 的真連結）
- Esc 晚一拍處理（`setTimeout` 後看 `defaultPrevented`）：工作台 `wb-escape` 也掛在 window，這樣不管誰先註冊都不會搶走 Palette／Drawer 的 Esc
- CSS 變數是 `--oar-*`（不是 handoff 的 `--wb-oa-*`，`--wb-*` 是 app 的命名空間）；斷點一律 container query
- 與 ER **不共用模組**（各自安裝）：`markdown-text.ts` 各持一份，由 `oar-markdown.mjs` 對照兩邊輸出；骨架樣式以相同數值對齊

## 排除檔案 `.notecraft/ignore.json`（v1.10.0）

[docs/notecraft-ignore-config.md](docs/notecraft-ignore-config.md)。`{ "ignore": [...] }`，語法同 `.gitignore`（`ignore` 套件），基準是 notesDir；被排除的檔**一律不讀**（筆記、plugin 資料檔、附件都算）。

- **走訪 notesDir 一律經 `walkNotes()`／`walkNotesAsync()`**（`lib/notes-ignore.mjs`），不要再自寫 `readdir` 遞迴；`.notecraft/` 的位置只由 `resolveNotecraftDir()` 決定（plugins.json、ignore.json、`@notes` alias 同一處，只讀一份）
- **內建排除**（`.` 開頭、`node_modules/`、`dist/`）加在使用者規則之後，`!` 解除不了
- 筆記 collection 用 `lib/ignoring-loader.ts` 包 `glob()`：**`glob()` 的 pattern 不可放使用者的負向 pattern**（Astro dev watcher 以 `picomatch.isMatch(陣列)` 判斷，負向 pattern 會讓被排除的筆記冒出來、甚至把 .json 當筆記）。初次載入用 `walkNotes()` 算出的字面負向 pattern，dev watcher 與 `store.set` 另外過濾
- `ignore.json` 格式錯誤一律 build fail；dev 期間它一變動就重啟 dev server（`lib/notes-ignore-integration.mjs`），`serve` 換新比對器並 rebuild
- 被排除 = 不出現在任何產物：`lib/ignore-guard-integration.mjs` 在 build 後掃 `notes-assets/` 與 `/wb-index.json`，違反直接 throw
- 刪筆記判斷孤兒元件時**連被排除的筆記一起看**（它們還在硬碟上）
- 整合驗證：`node scripts/fixtures/ignore-sample.mjs`（build）、`node scripts/fixtures/ignore-dev.mjs`（dev API、dev 重啟、CLI 快取與 serve watcher），各要幾分鐘，不在 `check-plugins` 裡

## dev-only API（僅 `astro dev` 期間存在，build 時不輸出）

- `POST /api/notes` — 新增筆記（建檔 + 預設 frontmatter + AI 標記範本）
- `GET /api/tags` — 全站標籤統計
- `PUT /api/tags/:old` — 重新命名標籤（合併語意：若新名稱已存在則自動去重）
- `DELETE /api/tags/:tag` — 從所有 MDX 移除該標籤
- `PUT /api/notes/:slug/tags` — 替換單篇筆記標籤
- `DELETE /api/notes/:slug` — 刪除筆記（連帶處理未被其他筆記引用的生成元件）；刪除計畫（`GET …/delete-plan`）另列出引用本篇定義的筆記（`referencedBy`，只提醒、不擋）
- `GET /api/folders` — notesDir 底下所有層的資料夾（遞迴），供新增筆記的下拉選單
- `PUT /api/plugins/:id` body `{ enabled }` — 增刪 `.notecraft/plugins.json` 頂層 `disabled` 陣列的元素；只動這個鍵、保留作者排版

**所有 endpoint 僅綁定 `localhost`**。寫入後受影響 MDX 的 `updatedAt` 都要更新。
被 `.notecraft/ignore.json` 排除的檔對所有 endpoint 都不存在（標籤統計／改名／刪除不碰、slug 查找 404、資料夾不列、`/notes-assets/*` 404、新增到被排除的位置 400）。

### 標籤字串規範

trim 前後空白 → 過濾空字串 → 同篇內不分大小寫去重（保留首次出現的大小寫）。

## dev / 正式環境差異

下列功能**僅在 dev 環境顯示**，Netlify 正式環境完全隱藏：

- 「+ 新增筆記」按鈕（每頁頁首）
- 筆記頁首的「⋯」選單整顆：以 VS Code 編輯（`vscode://file/{絕對路徑}`）、重新生成提示（複製對話範本到剪貼簿）、刪除筆記
- Drawer 的「複製生成提示」與無 deck 時的「生成簡報」
- 筆記檢視頁的標籤 chip 編輯 UI
- `/tags` 頁面的重新命名 / 刪除控制
- `/plugins` 的啟用／停用 Switch（正式環境只留 pill）

判定方式：`import.meta.env.DEV`。（舊文件提到的 `LOCAL_EDIT=1` build 旗標在程式碼裡並不存在，2026-09-22 更正。）

## 工作慣例

- **範例筆記**（2026-10-31）：`src/content/notes/` 只顯示 handoff 的 4 篇範例（`md-basics`、`md-advanced`、`md-viz`、`annual-leave-spec`），官網 Demo 也取自這裡；舊筆記集中在 `src/content/notes/ignored/`（2026-12-04 搬入），由 `.notecraft/ignore.json` 的 `/ignored/` 整個排除（要恢復某篇就搬回 `src/content/notes/`），舊系列移到 `series.registry.ts` 的 `ARCHIVED_SERIES`（slug 帶 `ignored/` 前綴）。資料檔不排除

- AI 視覺化**不在 CI 階段執行**，僅由作者於本機 Claude Code 對話觸發，產出隨原始碼一起 commit
- Dashboard 統計於 `astro build` 階段透過 Content Collections 預計算為 JSON，**無執行時 API**
- 元件強制 TypeScript（`.tsx`），禁用 `any`（除非註解說明理由），不可有 required props
- motion 元件預設 200–400ms ease-out，並用 `useReducedMotion()` 尊重 `prefers-reduced-motion`
- **沒有 pre-push hook**（`.git/hooks` 只有 sample、也沒有 husky）。每次 commit 前自己跑 `npx tsc --noEmit && npx astro build`；動到 plugin 相關的再跑 `npm run check-plugins`（只想跑純函式斷言用 `npm run check:er`／`npm run check:oar`，秒級）。本機 shell 預設 Node 16，`scripts/checks` 需要 22.6+（`.nvmrc` 是 22）。注意 `tsc --noEmit` 本來就有數十個既有錯誤（多在 `src/lib/workbench.ts` 等），看的是「有沒有新增」

## 待釐清項已收斂的決策

（PRD 中標 `[x]` 者，作為實作依據）

- VS Code 編輯按鈕在正式環境**完全隱藏**
- 新增筆記表單**不**讓使用者指定 AI 標記的 `type`，預設 `free`
- **保留** `npm run new-note` CLI 與按鈕共用建檔邏輯
- AI 生成元件強制 **TS（.tsx）**
- `type` 欄位列舉為**提示**，允許 `free`
- AI **不**在 Netlify CI 自動執行
- 白名單外套件**需先徵詢作者同意**才能 import
- Subagent 模型**寫死建議值**（haiku / sonnet），不用 `inherit`
- note-scanner / mdx-writer **獨立成 Subagent**
- **不**提供「新增空標籤」；**不**做軟刪除 / undo（依靠 git 復原）
- `references/svg-patterns.md` 等 Skill 參考檔初版**先不提供**，待累積案例後再回填
