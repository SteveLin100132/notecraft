# Task 164 — fixture、文件與發佈：CLAUDE.md、CHANGELOG、1.17.0

> 規格 [notecraft-mermaid.md](../notecraft-mermaid.md) §11、§14；Q9 定案（§13.2）。
> 依賴 [Task 161](task-161-mermaid-deps-codeblock.md)–[Task 163](task-163-mermaid-site.md)。

## 範圍

### 1. fixture `scripts/fixtures/mermaid-sample.mjs [--build] [--out <dir>]`

依規格 §11.1 產生工作區：

- flowchart（中文標籤、含 30 字以上的長標籤）、sequence（含 note）、gantt、class、state
- 一個語法錯誤
- 一個在 `:::code-group` 的第二個分頁、一個在收合的 `:::details`
- 一個在 `::::define` 裡，另一篇以 `::include` 嵌入、第三篇以 `:ref` 引用（預覽卡）
- 一篇沒有 mermaid 的對照筆記（V3）
- `title="…"` 圖說

不帶 `--build` 時只產生資料夾並印出 `npx notecraftapp view <dir>` 的指令；`--build` 時 build 一次並斷言：有 mermaid 的頁面 HTML 含 `data-nc-mermaid`、對照筆記不含、預覽卡模板裡沒有 `data-nc-mermaid`、產物不含本機絕對路徑。放 `scripts/fixtures/`，**不放 `scripts/checks/`**。

### 2. viewer 驗證（V9）

`npm pack`＋`NOTECRAFTAPP_DEV=1`，以 fixture 工作區跑 `view`／`serve`／`build`，瀏覽器確認畫得出圖（mermaid 從 app 的 `node_modules` 解析，不需要 dedupe；若失敗才考慮 `optimizeDeps.include`）。

### 3. 文件

- `CLAUDE.md`：
  - 技術棧加一行「**Mermaid**：`mermaid`（作者手寫的 ```mermaid 圍欄，瀏覽器端 lazy 載入；v1.17.0，[docs/notecraft-mermaid.md](docs/notecraft-mermaid.md)）」
  - 「視覺化選型」表下方加一句（Q9）：作者手寫的 ```mermaid 會渲染成圖；AI 生成（四個 Subagent）仍不用 mermaid
  - 筆記閱讀頁段落加 mermaid 的規則：DOM 由 codeblock 輸出、`mermaid-render.ts` 頂層不碰 window、`data-nc-viz-body` 不可拿掉、預覽卡是佔位、整個 figure 不進搜尋
  - `engines` 提到 Node 22.12 的地方（「本機 shell 預設 Node 16…`.nvmrc` 是 22」那句）確認不衝突
- `docs/notecraft-workbench-note-page.md`：語法表加 ```mermaid 一列，指向本規格
- `README.md`：支援的語法若有清單就加一項；Node 需求改成 22.12
- `docs/tasks/README.md`：本批標示已完成

### 4. CHANGELOG 與版號

- `package.json`、`package-lock.json` 版號 1.17.0
- `CHANGELOG.md` 新增 `## [1.17.0] - YYYY-MM-DD`（`check:upd` 斷言格式）：
  - 新增：筆記裡的 ```mermaid 程式碼區塊會畫成圖（可放大、可匯出 PNG）；語法錯誤時顯示原始碼與錯誤訊息
  - 變更：需要 Node.js 22.12 以上
  - 「內部」類別：新增依賴 `mermaid`、fixture

### 5. 規格回填

`docs/notecraft-mermaid.md` §14 之後新增「實作記錄」：與規格不同之處、驗證結果（含 `node_modules` 增加量、chunk 大小、Q7 實測結論、預留高度係數）、已知限制；文件狀態改成「已實作」。

## 驗收

- [ ] `node scripts/fixtures/mermaid-sample.mjs --build` 通過
- [ ] V9：viewer 三模式都能畫圖
- [ ] V11：`npm run check:wb`、`npm run check:upd`、`npm run check-plugins` 通過
- [ ] `npm pack --dry-run` 含 `CHANGELOG.md`、`src/lib/mermaid-render.ts`，不含 `plugins/`
- [ ] `npx tsc --noEmit && npx astro build` 通過，tsc 錯誤數不增加
