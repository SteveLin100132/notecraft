# Task 163 — 官網：示範畫圖、文件頁更新

> 規格 [notecraft-mermaid.md](../notecraft-mermaid.md) §9；Q8 定案（§13.2）。
> 依賴 [Task 161](task-161-mermaid-deps-codeblock.md)、[Task 162](task-162-mermaid-client-render.md)。可與 Task 164 的 fixture 並行。

## 範圍

### 1. 依賴

`site/package.json` 加 `"mermaid": "^12.4.1"`（與 app 同一個範圍）；`site/` 底下 `npm install`。

### 2. `site/src/lib/nc-enhance.ts`

- `enhanceNote(scope)` 裡呼叫 `enhanceMermaid(scope, { zoom: false })`（以相對路徑 import `../../../src/lib/mermaid-render.ts`，與 `nc-render.ts` 取用 app 外掛的方式相同），回傳的清除函式併進既有的 `offs`
- 讀者改原文、重新渲染時：舊的 observer 斷開，新的 DOM 重新收集；同一頁多個示範的 `nc-mmd-<n>` render id 不可相撞（`enhanceMermaid` 的 render id 要加上隨機或遞增的前綴，若 Task 162 沒做就在這裡補，並回頭確認 app 端不受影響）
- token：官網的 token 在 `.ncp` 底下，`themeVariables` 從 scope 元素讀 computed style（Task 162 已是如此，這裡確認）
- 放大鈕的位置留空（Q8）

### 3. 樣式

`site/scripts/sync-nc-prose.mjs` 重新同步，確認 `.nc-mmd*` 規則有抽到（規則必須在 global.css 的 prose 區段內，Task 161 已放好）。

### 4. 文件

- `site/src/content/docs/writing/code-blocks.mdx`：刪掉「mermaid 只會顯示成一般程式碼」那句，改成一節「Mermaid 圖」：寫法、`title=` 當圖說、語法錯誤時的樣子、放大檢視（只在 app 裡）、不進搜尋；加一個可以改原文的示範
- 同一節說明界線：AI 生成（`@ai-visualize`）仍不用 mermaid，要畫手寫 SVG 等級的圖請用 AI 標記
- 以 `grep -rn -i mermaid site/src` 確認沒有其他過時的說法

## 不做

- 官網的放大檢視（Q8）
- 官網文件圖版截圖的重拍（另案）

## 驗收

- [ ] V10：`site/` build 通過；code-blocks 頁的示範畫出圖；改原文後重畫；改成錯誤語法顯示錯誤訊息
- [ ] 官網其他有示範的頁面（沒有 mermaid）不請求 mermaid chunk
- [ ] `npm run check:upd`（官網 `readReleases()` 對照）不受影響
