// 視覺化外框收合與放大檢視的驗收 fixture（Task 168，規格 docs/notecraft-viz-frame.md §11.3）。
//
// 工作區一篇筆記 frames.mdx：
// - 寬流程（GeneratedFrame，含 title）、寬表格（GeneratedFrame，collapsed）
// - Mermaid（```mermaid collapsed）、ER 內嵌（PluginView collapsed）、OpenAPI 內嵌
// - 一個指向收合外框裡元素的錨點連結（#vf-hidden-anchor）
// 生成元件在 viewer 工作區不存在，外框裡直接放 JSX（外框的行為與裡面是什麼元件無關）。
//
// 用法：
//   node scripts/fixtures/viz-frame-sample.mjs [--out tmp/viz-frame-ws]   只寫工作區，印出以 viewer 開啟的指令
//   node scripts/fixtures/viz-frame-sample.mjs --build [--keep]           以 npm pack 的套件 build 並斷言產物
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
const ER = "er-diagram-renderer";
const OAR = "openapi-renderer";
const F = "```";

const cells = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
const NOTE = `---
title: "外框收合與放大檢視"
description: "寬流程、寬表格、Mermaid、ER 與 OpenAPI 內嵌，各自展開或收合。"
tags: ["viz-frame"]
createdAt: "2026-12-08"
updatedAt: "2026-12-08"
---

import GeneratedFrame from "@/components/GeneratedFrame.astro";
import PluginView from "@/components/PluginView.astro";

先看[收合外框裡的段落](#vf-hidden-anchor)：連結會把那個外框展開。

## 一、寬流程

<GeneratedFrame id="vf-wide-flow" type="diagram" title="請假簽核的八個步驟" caption="從送出到歸檔的八個步驟。主區越寬，步驟排得越開。">
  <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
${cells(8, (i) => `    <div style={{ flex: "1 1 120px", padding: "16px", border: "1px solid var(--wb-line)", borderRadius: "8px" }}>步驟 ${i + 1}</div>\n`)}  </div>
</GeneratedFrame>

## 二、寬表格（預設收合）

<GeneratedFrame id="vf-wide-table" type="table" collapsed caption="十二個月的請假時數。預設收合，展開或放大才看得到。">
  <div style={{ overflowX: "auto" }}>
    <table>
      <thead><tr><th>部門</th>${cells(12, (i) => `<th>${i + 1} 月</th>`)}</tr></thead>
      <tbody>
        <tr><td>業務部</td>${cells(12, (i) => `<td>${(i * 7) % 23}</td>`)}</tr>
        <tr><td>研發部</td>${cells(12, (i) => `<td>${(i * 5) % 19}</td>`)}</tr>
      </tbody>
    </table>
    <p id="vf-hidden-anchor">這段在收合的外框裡，網址 hash 指到這裡時外框會自動展開。</p>
  </div>
</GeneratedFrame>

## 三、Mermaid（預設收合）

${F}mermaid collapsed title="請假流程。收合中的圖展開後才畫。"
flowchart LR
  A[送出請假] --> B[主管審核]
  B --> C{超過 3 天？}
  C -->|是| D[人資覆核]
  C -->|否| E[核准]
${F}

## 四、ER 內嵌（預設收合）

<PluginView src="data/leave.er.json" collapsed title="請假系統資料表" />

## 五、OpenAPI 內嵌

<PluginView src="data/orders.openapi.json" caption="訂單 API。外框的放大檢視與 ER 的展開全寬並存。" />
`;

function writeWorkspace(notesDir, configDir) {
  fs.mkdirSync(notesDir, { recursive: true });
  fs.writeFileSync(path.join(notesDir, "frames.mdx"), NOTE, "utf-8");
  const data = path.join(notesDir, "data");
  fs.mkdirSync(data, { recursive: true });
  const er = JSON.parse(fs.readFileSync(path.join(root, "plugins", ER, "example", "schema.json"), "utf-8"));
  fs.writeFileSync(path.join(data, "leave.er.json"), JSON.stringify({ ...er, meta: { ...(er.meta ?? {}), title: "請假系統 ER 圖", backTo: "/notes/frames" } }, null, 2) + "\n");
  fs.copyFileSync(path.join(root, "plugins", OAR, "example", "orders.openapi.json"), path.join(data, "orders.openapi.json"));
  fs.mkdirSync(path.join(configDir, "plugins"), { recursive: true });
  const rules = [
    { plugin: ER, files: ["**/*.er.json"] },
    { plugin: OAR, files: ["**/*.openapi.json"] },
  ];
  fs.writeFileSync(path.join(configDir, "plugins.json"), JSON.stringify({ plugins: rules }, null, 2) + "\n", "utf-8");
  for (const id of [ER, OAR]) {
    const dest = path.join(configDir, "plugins", id);
    fs.cpSync(path.join(root, "plugins", id), dest, { recursive: true });
    fs.writeFileSync(path.join(dest, ".installed.json"), JSON.stringify({ id, origin: `local:${id}`, commit: "local" }, null, 2) + "\n");
  }
}

if (!doBuild) {
  const outArg = argv.indexOf("--out");
  const out = path.resolve(outArg >= 0 && argv[outArg + 1] ? argv[outArg + 1] : path.join(root, "tmp", "viz-frame-ws"));
  fs.rmSync(out, { recursive: true, force: true });
  writeWorkspace(out, path.join(out, ".notecraft"));
  const rel = path.relative(process.cwd(), out) || out;
  console.log(`已寫到 ${rel}`);
  console.log(`以 viewer 開啟：npx notecraftapp view ${rel}`);
  process.exit(0);
}

// ── 打包並解開（同 mermaid-sample.mjs），以 npm 實際發佈的樣子 build ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "notecraft-vizframe-"));
const npmCli = process.env.npm_execpath;
const pack = npmCli
  ? spawnSync(process.execPath, [npmCli, "pack", "--pack-destination", tmp, "--ignore-scripts", "--json"], { cwd: root, encoding: "utf-8" })
  : spawnSync("npm", ["pack", "--pack-destination", tmp, "--ignore-scripts", "--json"], { cwd: root, encoding: "utf-8", shell: process.platform === "win32" });
const tgz = JSON.parse(pack.stdout)[0].filename;
const appDir = path.join(tmp, "package");
spawnSync("tar", ["xzf", path.basename(tgz)], { cwd: tmp });
for (const f of ["src/lib/viz-frame.ts", "src/lib/viz-fold.ts", "src/lib/viz-frame-ids.ts", "src/components/islands/VizZoom.tsx"]) {
  assert.ok(fs.existsSync(path.join(appDir, f)), `打包內容沒有 ${f}`);
}
fs.symlinkSync(path.join(root, "node_modules"), path.join(appDir, "node_modules"), process.platform === "win32" ? "junction" : "dir");
const cli = path.join(appDir, "bin", "notecraftapp.mjs");
const ws = path.join(tmp, "ws");
writeWorkspace(path.join(ws, "notes"), path.join(ws, ".notecraft"));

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
  const html = fs.readFileSync(path.join(dist, "notes", "frames", "index.html"), "utf-8");
  const figs = html.match(/<figure[^>]*class="nc-viz[^"]*"[^>]*>/g) ?? [];

  check("五個外框，每個都有收合鈕、摘要列與 .nc-viz__bi 包層", () => {
    assert.equal(figs.length, 5);
    assert.equal((html.match(/class="nc-viz__fold"/g) ?? []).length, 5);
    assert.equal((html.match(/class="nc-viz__sum"/g) ?? []).length, 5);
    assert.equal((html.match(/class="nc-viz__bi"/g) ?? []).length, 5);
    assert.equal((html.match(/data-nc-viz-body/g) ?? []).length, 5);
  });
  check("data-nc-fold 出現在三個外框（寬表格、Mermaid、ER），且都帶 aria-expanded=false 與 inert", () => {
    assert.equal(figs.filter((t) => /data-nc-fold/.test(t)).length, 3);
    const folds = html.match(/<button[^>]*class="nc-viz__fold"[^>]*>/g) ?? [];
    assert.equal(folds.filter((t) => /aria-expanded="false"/.test(t)).length, 3);
    assert.equal((html.match(/class="nc-viz__b"[^>]*\binert\b/g) ?? []).length, 3);
  });
  check("Mermaid 外框有收合鈕且 aria-controls 對到 .nc-viz__b 的 id", () => {
    const mmd = html.slice(html.indexOf("data-nc-mermaid"));
    assert.match(mmd, /aria-controls="ncv-mmd-0"/);
    assert.match(mmd, /class="nc-viz__b" id="ncv-mmd-0"/);
  });
  check("摘要列取 caption 第一句", () => {
    assert.match(html, /class="nc-viz__sum"[^>]*>十二個月的請假時數。</);
    assert.match(html, /class="nc-viz__sum"[^>]*>請假流程。</);
  });
  check("title 傳到放大檢視（island props）", () => {
    assert.ok(html.includes("請假簽核的八個步驟"), "GeneratedFrame 的 title");
    assert.ok(html.includes("請假系統資料表"), "PluginView 的 title");
  });
  check("錨點目標在收合的外框裡（hash 自動展開的對象）", () => {
    const at = html.indexOf('id="vf-hidden-anchor"');
    assert.ok(at > 0);
    const fig = html.lastIndexOf("<figure", at);
    assert.match(html.slice(fig, html.indexOf(">", fig)), /data-nc-fold/);
  });
  check("產物不含本機路徑", () => {
    assert.ok(!html.includes(root) && !html.includes(tmp), "HTML 含本機路徑");
  });
  console.log(`\ndist：${dist}`);
}

if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
else console.log(`暫存目錄：${tmp}`);
if (failed) {
  console.error(`\n${failed} 項失敗`);
  process.exit(1);
}
console.log("\nviz-frame-sample：全部通過");
