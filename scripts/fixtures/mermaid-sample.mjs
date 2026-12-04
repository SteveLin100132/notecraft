// ```mermaid 圍欄的驗收 fixture（Task 164，規格 docs/notecraft-mermaid.md §11.1）。
//
// 工作區三篇筆記：
// - diagrams.mdx：flowchart（中文、長標籤、title= 圖說）、sequence（含 note）、gantt、class、state、一個語法錯誤、
//   code-group 第二個分頁、收合的 details、以及 ::::define 裡的一張圖
// - embed.mdx：::include 嵌入上面那個定義、:ref 引用它（預覽卡只顯示佔位）
// - plain.mdx：沒有 mermaid 的對照筆記（不可下載 mermaid chunk）
//
// 用法：
//   node scripts/fixtures/mermaid-sample.mjs [--out tmp/mermaid-ws]   只寫工作區，印出以 viewer 開啟的指令
//   node scripts/fixtures/mermaid-sample.mjs --build [--keep]         以 npm pack 的套件 build 並斷言產物
//
// 不放 scripts/checks/：要跑一次完整 build。

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const argv = process.argv.slice(2);
const doBuild = argv.includes("--build");
const keep = argv.includes("--keep");

const fm = (title, description) =>
  `---\ntitle: "${title}"\ndescription: "${description}"\ntags: ["mermaid"]\ncreatedAt: "2026-12-01"\nupdatedAt: "2026-12-04"\n---\n\n`;
const F = "```";

export const NOTES = {
  "diagrams.mdx":
    fm("Mermaid 各種圖", "流程、時序、甘特、類別、狀態圖，加上語法錯誤與隱藏容器裡的圖。") +
    `這篇放各種 mermaid 圖。

## 流程圖

${F}mermaid title="圖 1　請假簽核流程"
flowchart LR
  A[送出請假] --> B[主管審核]
  B --> C{超過 3 天？}
  C -->|是| D[人資覆核]
  C -->|否| E[核准]
  D --> E
  B --> F[這是一個比較長的中文標籤，用來測試換行與文字寬度是否被裁切]
${F}

## 時序圖

${F}mermaid
sequenceDiagram
  participant 員工
  participant 系統
  participant 主管
  員工->>系統: 送出請假單
  系統->>主管: 通知審核
  Note over 主管: 三個工作天內回覆
  主管-->>系統: 核准
  系統-->>員工: 通知結果
${F}

## 甘特圖

${F}mermaid
gantt
  title 導入時程
  dateFormat YYYY-MM-DD
  section 規劃
  需求訪談 :done, a1, 2026-01-05, 10d
  規格書   :active, a2, after a1, 8d
  section 開發
  實作     :a3, after a2, 20d
  驗收     :crit, a4, after a3, 5d
${F}

## 類別圖

${F}mermaid
classDiagram
  class 請假單 {
    +String 員工
    +Date 開始
    +int 天數
    +送出()
  }
  class 審核紀錄
  請假單 "1" --> "*" 審核紀錄
${F}

## 狀態圖

${F}mermaid
stateDiagram-v2
  [*] --> 草稿
  草稿 --> 待審: 送出
  待審 --> 已核准: 核准
  待審 --> 草稿: 退回
  已核准 --> [*]
${F}

## 語法錯誤

${F}mermaid
flowchart LR
  A[送出請假] --> B[主管審核]
  B --> C{超過 3 天？(
  C -->|是| D[人資覆核]
${F}

## 分頁與收合

:::code-group
${F}ts title="leave.ts"
export const minUnit = "hour";
${F}
${F}mermaid title="流程"
flowchart TD
  X[分頁裡的圖] --> Y[第二步]
${F}
:::

:::details[展開看圖]
${F}mermaid
flowchart LR
  P[收合裡的圖] --> Q[完成]
${F}
:::

## 定義

::::define{id="mmd.approval" label="簽核流程圖"}
簽核分兩層：

${F}mermaid
flowchart LR
  主管 --> 人資
${F}
::::
`,

  "embed.mdx":
    fm("嵌入與引用", "以 include 嵌入含 mermaid 的定義，並以 ref 引用它。") +
    `行內引用 :ref[簽核流程圖]{id="mmd.approval"}：預覽卡只顯示佔位。

下面整段嵌入，照常畫圖：

::include{id="mmd.approval"}
`,

  "plain.mdx":
    fm("沒有圖的筆記", "對照組：沒有 mermaid，不下載 mermaid。") +
    `## 一般程式碼

${F}ts
const x = 1;
${F}

這篇沒有 mermaid。
`,
};

function writeWorkspace(notesDir) {
  for (const [rel, src] of Object.entries(NOTES)) {
    const abs = path.join(notesDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, src, "utf-8");
  }
}

if (!doBuild) {
  const outArg = argv.indexOf("--out");
  const out = path.resolve(outArg >= 0 && argv[outArg + 1] ? argv[outArg + 1] : path.join(root, "tmp", "mermaid-ws"));
  fs.rmSync(out, { recursive: true, force: true });
  writeWorkspace(out);
  console.log(`已寫到 ${path.relative(process.cwd(), out) || out}`);
  console.log(`以 viewer 開啟：npx notecraftapp view ${path.relative(process.cwd(), out) || out}`);
  console.log(`或 dev：NOTECRAFT_NOTES_DIR=${out} npx astro dev`);
  process.exit(0);
}

// ── 打包並解開（同 note-page-sample.mjs），以 npm 實際發佈的樣子 build ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "notecraft-mermaid-"));
const npmCli = process.env.npm_execpath;
const pack = npmCli
  ? spawnSync(process.execPath, [npmCli, "pack", "--pack-destination", tmp, "--ignore-scripts", "--json"], { cwd: root, encoding: "utf-8" })
  : spawnSync("npm", ["pack", "--pack-destination", tmp, "--ignore-scripts", "--json"], { cwd: root, encoding: "utf-8", shell: process.platform === "win32" });
const tgz = JSON.parse(pack.stdout)[0].filename;
const appDir = path.join(tmp, "package");
spawnSync("tar", ["xzf", path.basename(tgz)], { cwd: tmp });
for (const f of ["src/lib/mermaid-render.ts", "src/lib/mermaid-zoom.ts", "src/lib/remark-notecraft-codeblock.ts", "CHANGELOG.md"]) {
  assert.ok(fs.existsSync(path.join(appDir, f)), `打包內容沒有 ${f}`);
}
assert.ok(!fs.existsSync(path.join(appDir, "plugins")), "打包內容不可含官方 plugins/");
fs.symlinkSync(path.join(root, "node_modules"), path.join(appDir, "node_modules"), process.platform === "win32" ? "junction" : "dir");
const cli = path.join(appDir, "bin", "notecraftapp.mjs");
const ws = path.join(tmp, "ws");
writeWorkspace(path.join(ws, "notes"));

let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.message.split("\n").slice(0, 30).join("\n    ")}`);
  }
};
const t0 = Date.now();
const r = spawnSync(process.execPath, [cli, "build", "--rebuild", "./notes"], { cwd: ws, env: { ...process.env, NOTECRAFTAPP_DEV: "1" }, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
const log = `${r.stdout}\n${r.stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
const m = log.match(/dist:\s*:\s*(\S+)/);
let dist = "";
check(`build（${((Date.now() - t0) / 1000).toFixed(1)}s）`, () => {
  assert.equal(r.status, 0, `build 失敗：\n${log.split("\n").slice(-20).join("\n")}`);
  assert.ok(m, "build log 找不到 dist 路徑");
  dist = m[1];
});

if (dist) {
  const page = (slug) => fs.readFileSync(path.join(dist, "notes", ...slug.split("/"), "index.html"), "utf-8");
  const diagrams = page("diagrams");
  const embed = page("embed");
  const plain = page("plain");
  const figs = (h) => h.match(/<figure[^>]*data-nc-mermaid[^>]*>/g) ?? [];
  /** 去掉預覽卡模板那一段，剩下的才是頁面內文 */
  const [embedBody, embedTpl = ""] = embed.split(/data-nc-def-templates/);

  check("各種圖都輸出成 figure：9 張（含錯誤、分頁、收合、定義裡的），序號依序", () => {
    const f = figs(diagrams);
    assert.equal(f.length, 9);
    f.forEach((tag, i) => assert.match(tag, new RegExp(`data-nc-mmd-n="${i}"`)));
  });
  check("每張圖都帶 data-pagefind-ignore、data-nc-viz-body、預留高度與隱藏的備援程式碼塊", () => {
    for (const tag of figs(diagrams)) assert.match(tag, /data-pagefind-ignore/);
    assert.equal((diagrams.match(/data-nc-viz-body/g) ?? []).length, 9);
    assert.equal((diagrams.match(/class="nc-mmd__stage" style="--mmd-h: ?\d+px"/g) ?? []).length, 9);
    assert.match(diagrams, /<figcaption class="nc-viz__c">圖 1　請假簽核流程<\/figcaption>/);
  });
  check("圖種顯示在標題列", () => {
    for (const k of ["flowchart", "sequenceDiagram", "gantt", "classDiagram", "stateDiagram-v2"]) assert.ok(diagrams.includes(`· ${k}`), `缺 ${k}`);
  });
  check("include 嵌入的定義照常畫圖", () => {
    assert.equal(figs(embedBody).length, 1);
  });
  check("預覽卡模板裡沒有 data-nc-mermaid，改成連回原文的佔位", () => {
    assert.ok(embedTpl, "embed 頁沒有預覽卡模板");
    assert.ok(!embedTpl.includes("data-nc-mermaid"));
    assert.match(embedTpl, /class="nc-inc-ph"/);
    assert.match(embedTpl, /此處有 Mermaid 圖/);
  });
  check("對照筆記沒有 mermaid 圖、也不預載 mermaid chunk", () => {
    assert.equal(figs(plain).length, 0);
    assert.ok(!/modulepreload[^>]*mermaid/.test(plain), "plain 頁 modulepreload 了 mermaid");
    assert.ok(!/<script[^>]*src="[^"]*mermaid\.core/.test(plain), "plain 頁直接載入 mermaid.core");
  });
  check("mermaid 拆成獨立 chunk，頁面 script 只以 import() 載入", () => {
    const astroDir = path.join(dist, "_astro");
    const files = fs.readdirSync(astroDir);
    const core = files.find((f) => /^mermaid\.core\..*\.js$/.test(f));
    assert.ok(core, "_astro 沒有 mermaid.core chunk");
    // 頁面的 hoisted script（mermaid 自己的圖種 chunk 會靜態 import core，它們本身也只被動態載入，不算）
    const scripts = files.filter((n) => n.includes("astro_type_script") && n.endsWith(".js"));
    assert.ok(scripts.length, "找不到頁面 script");
    const esc = core.replace(/\./g, "\\.");
    let dynamic = false;
    for (const f of scripts) {
      const src = fs.readFileSync(path.join(astroDir, f), "utf-8");
      assert.ok(!new RegExp(`(from|import)\\s*"\\./${esc}"`).test(src), `${f} 靜態 import 了 ${core}`);
      if (new RegExp(`import\\(\\s*"\\./${esc}"`).test(src)) dynamic = true;
    }
    assert.ok(dynamic, "沒有頁面 script 以 import() 載入 mermaid");
  });
  check("產物不含本機路徑", () => {
    for (const h of [diagrams, embed, plain]) assert.ok(!h.includes(root) && !h.includes(tmp), "HTML 含本機路徑");
  });
  console.log(`\ndist：${dist}`);
}

if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
else console.log(`暫存目錄：${tmp}`);
if (failed) {
  console.error(`\n${failed} 項失敗`);
  process.exit(1);
}
console.log("\nmermaid-sample：全部通過");
