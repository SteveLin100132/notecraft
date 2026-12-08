# Task 168 — 作者端、fixture、文件與發佈：1.18.0

> 規格 [notecraft-viz-frame.md](../notecraft-viz-frame.md) §9、§11.3、§13；Q4、Q10 定案（§15.2）、§15.3。
> 依賴 [Task 165](task-165-viz-frame-pure-canvas.md)–[Task 167](task-167-viz-frame-zoom.md)。

## 範圍

### 1. Skill 與 Subagent（`.claude/`）

- `.claude/skills/content-visualize/SKILL.md`
  - `@ai-visualize` 標記規格加兩個選填欄位：`collapsed: true`（預設收合）、`title:`（放大檢視的標題），與 `caption` 並列說明
  - 寫回範本（`<GeneratedFrame …>`）加 `collapsed`、`title="…"`（沒有就省略整個屬性）
  - 元件規範新增一條：**量容器尺寸一律用 `ResizeObserver`**，不可只在掛載時量一次（外框收合再展開、放大檢視的「適合寬度」都會改變容器寬度）
- `.claude/agents/mdx-writer.md`
  - 寫出 `collapsed`／`title`
  - `status: locked` 的例外（Q10）：不重新生成元件、不改 `status`，但可以只更新 `GeneratedFrame` 的 `collapsed`／`title`
- `.claude/agents/note-scanner.md`（§9）
  - 認得選填欄位 `collapsed`、`title`（與 `caption`、`merged-into` 一樣），不因新欄位標成格式錯誤
  - `collapsed` 只接受 `true`／`false`，其他值標錯誤但繼續處理
  - 回報表格加 `frame` 欄，列出 `collapsed`／`title`；`locked` 分組也列
- `npm run sync-skill` 重新產生 `skill-template/`（產物，不手改）；升 `scripts/sync-skill-template.mjs` 的 `VERSION`，確認 `init-skill --check` 會判定舊版過期

### 2. fixture `scripts/fixtures/viz-frame-sample.mjs [--build] [--out <dir>]`（§11.3）

產生一篇筆記：寬流程圖（生成元件，含 `title`）、寬表格（生成元件，`collapsed`）、Mermaid（` ```mermaid collapsed `）、ER 內嵌、OpenAPI 內嵌、一個指向收合外框內元素的錨點連結。

不帶 `--build` 時只產生資料夾並印出 `npx notecraftapp view <dir>`；`--build` 時 build 一次並斷言：`data-nc-fold` 出現在兩個外框、Mermaid 外框有收合鈕、產物不含本機絕對路徑。放 `scripts/fixtures/`，**不放 `scripts/checks/`**。

### 3. viewer 驗證

`npm pack`＋`NOTECRAFTAPP_DEV=1`，以 fixture 工作區跑 `view`／`serve`／`build`，確認收合、設定頁偏好、放大檢視兩種模式都正常。

### 4. 文件

- `CLAUDE.md`
  - 「AI 標記區塊」的範例加 `collapsed`、`title`（選填）
  - 「處理規則」：`status: locked` 永不覆寫元件，例外是外框屬性 `collapsed`／`title`
  - 筆記閱讀頁段落：外框收合（`data-nc-fold`、`data-viz-default` 由 `note-theme-prepaint` 預繪、手動狀態不記）、放大檢視（只蓋主區、適合寬度不搬 DOM、自由縮放才搬、`pushEscape`、z-index 900、祖先不可建立 containing block 由 `check:wb` 鎖住）；VizZoom 的舊描述（「全螢幕畫布」）更新
- `docs/notecraft-workbench-note-page.md`：外框（§7）段落指向本規格
- 官網 `/docs`：筆記語法或視覺化頁補「預設收合」「設定頁的視覺化預設狀態」；Mermaid 頁補 `collapsed` meta
- `docs/tasks/README.md`：本批標示已完成

### 5. CHANGELOG 與版號

- `package.json`、`package-lock.json` 版號 1.18.0
- `CHANGELOG.md` 新增 `## [1.18.0] - YYYY-MM-DD`（`check:upd` 斷言格式）：
  - 新增：視覺化外框可以收合，作者可設預設收合；設定頁新增「視覺化預設狀態」
  - 變更：放大檢視改成蓋住主區、元件以實際寬度重新排版，可切換「自由縮放」；外觀改成與工作台一致
  - 「內部」類別：`viz-frame.ts`／`viz-fold.ts`、`CanvasViewport` 的 `skin`／`controls`、fixture、Skill 版本

### 6. 規格回填

`docs/notecraft-viz-frame.md` 新增 §16「實作記錄」：與規格不同之處、驗證結果、已知限制；文件狀態改成「已實作」。

## 驗收

- [ ] `node scripts/fixtures/viz-frame-sample.mjs --build` 通過
- [ ] viewer 三模式驗證通過
- [ ] `npm run check:wb`、`npm run check:upd`、`npm run check-plugins` 通過
- [ ] `npm run sync-skill` 後 `skill-template/` 有對應變更、`VERSION` 已升
- [ ] `npx tsc --noEmit && npx astro build` 通過，tsc 錯誤數不增加
