#!/usr/bin/env node
// NoteCraftApp CLI（P6 / 三命令版）
// - view <dir>：spawn astro dev，HMR、新增/編輯/刪除筆記即時反映
// - build <dir>：astro build → ~/.notecraft/cache/<hash>/dist/（給 CI 或 serve 用）
// - serve <dir>：Node HTTP 服務快取的 dist；純靜態、唯讀；本機連線的 /notes-assets/* 仍從筆記資料夾即時送出
//
// 「能寫」與否天然對齊 astro 的 dev/build 兩態，不再需要額外旗標。

import { defineCommand, runMain } from "citty";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { promises as fs, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import chokidar from "chokidar";
import { localhostOnly, resetHandlersIgnore, tryHandleAssetsRequest } from "../src/dev-api/handlers.mjs";
import { createNotesIgnore, IGNORE_FILE, loadNotesIgnore, toNotesRel, walkNotesAsync } from "../src/lib/notes-ignore.mjs";
import { installPlugin, listStore, removePlugin } from "./install-plugin.mjs";
import { RUN_ROOT_LAYOUT, acquireLock, ensureRunRoot, formatLockMessage } from "./run-root.mjs";

// ── .notecraft/ignore.json（docs/notecraft-ignore-config.md §5.4）────────────────
// 快取失效判斷與 serve 的 watcher 都只看沒被排除的檔：被排除的檔改了不觸發 rebuild、不計入檔數。
// notecraftDir 與 astro 子行程同一套（子行程收到 NOTECRAFT_USER_CWD，見 src/lib/notes-ignore.mjs 的 resolveNotecraftDir）。
// ignore.json 壞掉時這裡退回只套內建排除：它的 mtime 一變就會 rebuild，由 build 以清楚的訊息失敗（Q4）。

function cliNotecraftDir(notesDir, userCwd) {
  return path.join(userCwd || notesDir, ".notecraft");
}

function cliIgnore(notesDir, userCwd) {
  try {
    return loadNotesIgnore(cliNotecraftDir(notesDir, userCwd));
  } catch {
    return createNotesIgnore([]);
  }
}

const MDX_RE = /\.mdx?$/;
const JSON_RE = /\.json$/;

/** notesDir 底下沒被排除的檔；ext 為副檔名正規式。回傳 { count, latest: { mtime, path } }。 */
async function scanNotes(notesDir, ig, ext) {
  let count = 0;
  let latest = { mtime: 0, path: "" };
  await walkNotesAsync(notesDir, ig, ({ rel, abs }) => {
    if (!ext.test(rel)) return;
    count += 1;
    const m = statSync(abs).mtimeMs;
    if (m > latest.mtime) latest = { mtime: m, path: abs };
  });
  return { count, latest };
}

const __filename = fileURLToPath(import.meta.url);
const packageRoot = path.resolve(path.dirname(__filename), "..");
const pkgJson = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf-8"));

// ── P8：首次執行時把套件複製到 ~/.notecraft/app-<version>/ ────────────────────────
// 目的：不污染 npm/pnpm cache 目錄；在使用者家目錄有穩定執行位置。
//
// 三種情境：
// - dev 源碼（packageRoot 有 .git 或 NOTECRAFTAPP_DEV=1）→ 直接跑，不複製
// - 已在 ~/.notecraft/app-<v>/ → 直接跑
// - 其他（npm cache、npx cache、global install）→ 複製過去、npm install、重新 exec
//
// 這段在頂層執行、且會 process.exit()，所以下面的 CLI 主流程只有「已就位」的情況才走到。

const stableAppRoot = path.join(os.homedir(), ".notecraft", `app-${pkgJson.version}`);

function isDevSource() {
  if (process.env.NOTECRAFTAPP_DEV === "1") return true;
  return existsSync(path.join(packageRoot, ".git"));
}

async function copyDirExcluding(src, dest, excludes) {
  await fs.mkdir(dest, { recursive: true });
  const ents = await fs.readdir(src, { withFileTypes: true });
  for (const e of ents) {
    if (excludes.has(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) {
      await copyDirExcluding(s, d, excludes);
    } else if (e.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

async function ensureInstalled() {
  if (isDevSource()) return; // dev 源碼直接跑
  if (packageRoot === stableAppRoot) return; // 已在穩定位置

  if (!existsSync(stableAppRoot)) {
    console.log(`[notecraftapp] 首次執行：複製套件到 ${stableAppRoot}`);
    // 排除 node_modules（下面會 npm install）與快取
    const excludes = new Set(["node_modules", ".git", ".astro", "dist", "tmp"]);
    await copyDirExcluding(packageRoot, stableAppRoot, excludes);

    console.log(`[notecraftapp] 安裝相依（npm install）…`);
    // Windows 的 npm 是 npm.cmd，不經 shell 會 ENOENT（status 為 null）
    const install = spawnSync("npm", ["install", "--omit=dev", "--no-audit", "--no-fund"], {
      cwd: stableAppRoot,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (install.status !== 0) {
      // 移除半成品，否則下次執行看到目錄存在就跳過安裝、直接帶著缺相依的 app 跑
      await fs.rm(stableAppRoot, { recursive: true, force: true }).catch(() => {});
      console.error("[notecraftapp] npm install 失敗");
      if (install.error) console.error(install.error.message);
      process.exit(install.status ?? 1);
    }
  }

  // 從穩定位置 re-exec，把後續行為交給新的 process
  const proc = spawn(process.execPath, [path.join(stableAppRoot, "bin", "notecraftapp.mjs"), ...process.argv.slice(2)], {
    cwd: process.cwd(),
    stdio: "inherit",
    env: { ...process.env, NOTECRAFTAPP_INSTALLED: "1" },
  });
  proc.on("exit", (code) => process.exit(code ?? 0));
  // 讓下方的 runMain 不要執行
  await new Promise(() => {});
}

await ensureInstalled();

const STATIC_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function cacheDirFor(absNotesDir) {
  const hash = crypto.createHash("sha1").update(absNotesDir).digest("hex").slice(0, 12);
  return path.join(os.homedir(), ".notecraft", "cache", hash);
}

function log(...args) {
  console.log("[notecraftapp]", ...args);
}

// ── 執行目錄與鎖（docs/notecraft-multi-instance.md §5–§7）─────────────────────
// Astro 的 content layer 狀態（.astro/data-store.json、node_modules/.astro/）放在 root 底下、不分筆記資料夾；
// 所有筆記資料夾共用 app 根當 root 時，同時執行的 view／serve 會互相覆寫內容。viewer 改在每個筆記資料夾
// 一份的執行目錄（~/.notecraft/cache/<hash>/app/）跑 astro，node_modules 以連結共用。
// 主 repo（packageRoot 有 .git）不用：作者在改 src，要改了就 HMR（Q5）。

function usesRunRoot() {
  return !existsSync(path.join(packageRoot, ".git"));
}

// 給 astro 子行程的環境變數：astro.config.mjs 看到 NOTECRAFT_RUN_ROOT=1 才把 cacheDir／vite.cacheDir 指到
// 執行目錄自己的 .nc-state/（預設的 node_modules/.astro、node_modules/.vite 會穿過連結落回共用的 app）。
function astroEnv(cwd) {
  return { NOTECRAFT_RUN_ROOT: cwd !== packageRoot ? "1" : "" };
}

function displayUrl(host, port) {
  return `http://${host === "0.0.0.0" ? "localhost" : host}:${port}/`;
}

// 取得這個筆記資料夾的鎖、準備執行目錄，回傳 astro 的 cwd。
// 鎖要先拿：重建執行目錄會整個刪掉 app/，不能刪到正在執行的那一份（同一個筆記資料夾重複啟動，Q3／Q4）。
function prepareRoot(notesDir, command, url) {
  if (!usesRunRoot()) {
    log("主 repo 模式：不支援多個筆記資料夾同時執行（docs/notecraft-multi-instance.md §7）");
    return packageRoot;
  }
  const cacheDir = cacheDirFor(notesDir);
  const lock = acquireLock(cacheDir, { command, url });
  if (!lock.ok) {
    console.error(`[notecraftapp] ${formatLockMessage(lock.lock)}`);
    process.exit(1);
  }
  process.on("exit", lock.release);
  const runRoot = ensureRunRoot({
    appRoot: packageRoot,
    cacheDir,
    appVersion: pkgJson.version,
    devPackage: process.env.NOTECRAFTAPP_DEV === "1",
    log,
  });
  log(`run root   : ${runRoot}`);
  return runRoot;
}

function resolveNotesDirArg(dirArg) {
  const notesDir = path.resolve(process.cwd(), dirArg || ".");
  if (!existsSync(notesDir)) {
    console.error(`notes 資料夾不存在：${notesDir}`);
    process.exit(1);
  }
  return notesDir;
}

// ── build 指紋：筆記以外、也會改變 build 產物的輸入 ────────────────────
// - tool：notecraftapp 版本。升級後沿用舊快取會看不到新版的修正與功能。
//   dev 源碼（isDevSource）再附 git HEAD：改程式碼不會動版號，commit 後就失效；
//   未 commit 的改動不納入（每次算整個 repo 的雜湊太貴），要看效果仍用 --rebuild。
// - base：NOTECRAFT_BASE 會改寫站內所有連結與資產路徑。
// - userCwd：.notecraft/（plugins.json、系列、元件）從這裡讀；快取 key 只看 notesDir，
//   從不同資料夾執行同一個 notesDir 會拿到另一份設定。
let devHeadMemo;
function devGitHead() {
  if (devHeadMemo !== undefined) return devHeadMemo;
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: packageRoot, encoding: "utf-8" });
  devHeadMemo = r.status === 0 ? r.stdout.trim() : "";
  return devHeadMemo;
}

function buildFingerprint(userCwd) {
  const head = isDevSource() ? devGitHead() : "";
  return {
    tool: `notecraftapp@${pkgJson.version}${head ? `+${head}` : ""}`,
    base: process.env.NOTECRAFT_BASE || "",
    userCwd: userCwd ? path.resolve(userCwd) : "",
    // 執行目錄配置（docs/notecraft-multi-instance.md §8，Q7）：1.16.0 以前多開時可能被另一個筆記資料夾污染的
    // 快取，靠這一項全部重建一次；日後執行目錄的配置再變也會重建
    runRootLayout: RUN_ROOT_LAYOUT,
  };
}

// ── 快取失效偵測（§8.1、P7）────────────────────────────────────────
// 0) build 指紋（版本、NOTECRAFT_BASE、userCwd）與上次不同
// 1) md/mdx 內容變動：遞迴掃 notesDir、跳過 . 開頭子資料夾、取最大 mtime + 檔案數
// 2) .notecraft/*.json 設定變動：series.json 之類的東西，series 用來 build 系列頁
// 3) 檔案數量變動：新增/刪除筆記（mtime 不見得會變）
async function shouldRebuild(cacheDir, notesDir, force, userCwd) {
  if (force) return { should: true, why: "--rebuild flag" };
  const distDir = path.join(cacheDir, "dist");
  const metaPath = path.join(cacheDir, "meta.json");
  const stalePath = path.join(cacheDir, ".stale");
  if (!existsSync(distDir)) return { should: true, why: "dist 不存在" };
  if (existsSync(stalePath)) return { should: true, why: ".stale 標記" };
  if (!existsSync(metaPath)) return { should: true, why: "meta.json 不存在" };
  let meta;
  try {
    meta = JSON.parse(readFileSync(metaPath, "utf-8"));
  } catch {
    return { should: true, why: "meta.json 壞掉" };
  }
  // Pass 0：build 指紋。缺欄位的是更舊版本寫的 meta，一律重建
  const fp = buildFingerprint(userCwd);
  if (meta.tool !== fp.tool) {
    return {
      should: true,
      why: meta.tool ? `notecraftapp 版本從 ${meta.tool} 變成 ${fp.tool}` : `快取由舊版 notecraftapp 建立（現在是 ${fp.tool}）`,
    };
  }
  if (meta.base === undefined || meta.base !== fp.base) {
    const show = (b) => (b ? ` ${b} ` : "（未設定）");
    return { should: true, why: `NOTECRAFT_BASE 從${show(meta.base)}變成${show(fp.base)}`.trimEnd() };
  }
  if (meta.userCwd === undefined || meta.userCwd !== fp.userCwd) {
    return { should: true, why: `執行資料夾從 ${meta.userCwd || "（未記錄）"} 變成 ${fp.userCwd}（.notecraft/ 設定從這裡讀）` };
  }
  if (meta.runRootLayout !== fp.runRootLayout) {
    return { should: true, why: `執行目錄配置從 ${meta.runRootLayout ?? "（無）"} 變成 ${fp.runRootLayout}（每個筆記資料夾一份執行目錄）` };
  }
  const lastBuildMs = new Date(meta.lastBuildAt).getTime();

  // Pass 1：md/mdx 內容檔（被 ignore.json 與內建排除的不算）
  const ig = cliIgnore(notesDir, userCwd);
  const { count: mdxCount, latest: latestMdx } = await scanNotes(notesDir, ig, MDX_RE);

  // Pass 1.5（Task 56）：被 plugin 渲染的資料檔。
  // 與 md/mdx 同一趟走訪會更省，但這支函式的結構是一 pass 一件事，
  // 維持一致比省幾毫秒重要。
  const { count: jsonCount, latest: latestJson } = await scanNotes(notesDir, ig, JSON_RE);

  // Pass 1.6（Task 56）：已安裝的 plugin 套件
  let pluginFileCount = 0;
  let latestPlugin = { mtime: 0, path: "" };
  async function walkPlugins(dir) {
    let ents;
    try {
      ents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walkPlugins(p);
      } else if (/\.(tsx|ts|json)$/.test(e.name)) {
        pluginFileCount += 1;
        const st = statSync(p);
        if (st.mtimeMs > latestPlugin.mtime) latestPlugin = { mtime: st.mtimeMs, path: p };
      }
    }
  }
  for (const base of [userCwd, notesDir].filter(Boolean)) {
    await walkPlugins(path.join(base, ".notecraft", "plugins"));
  }

  // Pass 2：.notecraft/*.json 設定檔（可能在 notes 資料夾或使用者 cwd）
  let latestConfig = { mtime: 0, path: "" };
  const configDirs = [path.join(notesDir, ".notecraft")];
  if (userCwd && path.resolve(userCwd) !== path.resolve(notesDir)) {
    configDirs.push(path.join(userCwd, ".notecraft"));
  }
  for (const configDir of configDirs) {
    try {
      const ents = await fs.readdir(configDir, { withFileTypes: true });
      for (const e of ents) {
        if (!e.isFile() || !e.name.endsWith(".json")) continue;
        const p = path.join(configDir, e.name);
        const s = statSync(p);
        if (s.mtimeMs > latestConfig.mtime) latestConfig = { mtime: s.mtimeMs, path: p };
      }
    } catch {
      // 沒 .notecraft 資料夾就跳過
    }
  }

  if (latestMdx.mtime > lastBuildMs) {
    const rel = path.relative(notesDir, latestMdx.path);
    return { should: true, why: `md/mdx 有變動（最新：${rel}）` };
  }
  if (latestConfig.mtime > lastBuildMs) {
    return { should: true, why: `設定檔有變動（最新：${latestConfig.path}）` };
  }
  if (mdxCount !== meta.fileCount) {
    return { should: true, why: `md/mdx 數量從 ${meta.fileCount} 變成 ${mdxCount}` };
  }
  if (latestJson.mtime > lastBuildMs) {
    return { should: true, why: `資料檔有變動（最新：${path.relative(notesDir, latestJson.path)}）` };
  }
  if (meta.jsonCount !== undefined && jsonCount !== meta.jsonCount) {
    return { should: true, why: `資料檔數量從 ${meta.jsonCount} 變成 ${jsonCount}` };
  }
  if (latestPlugin.mtime > lastBuildMs) {
    return { should: true, why: `plugin 有變動（最新：${latestPlugin.path}）` };
  }
  if (meta.pluginFileCount !== undefined && pluginFileCount !== meta.pluginFileCount) {
    return { should: true, why: `plugin 檔案數量從 ${meta.pluginFileCount} 變成 ${pluginFileCount}` };
  }
  // Pass 4：上次複製進 dist/notes-assets/ 的附件，來源改過或刪了就重 build（只改圖片時 md/mdx 的 mtime 不會動）。
  // 新引用的附件一定伴隨 md/mdx 變動，上面已經會重 build。
  const assetsDir = path.join(distDir, "notes-assets");
  let staleAsset = null;
  async function walkAssets(dir) {
    let ents;
    try {
      ents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (staleAsset) return;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walkAssets(p);
        continue;
      }
      const rel = path.relative(assetsDir, p);
      try {
        if (statSync(path.join(notesDir, rel)).mtimeMs > lastBuildMs) staleAsset = rel;
      } catch {
        staleAsset = rel;
      }
    }
  }
  await walkAssets(assetsDir);
  if (staleAsset) {
    return { should: true, why: `筆記附件有變動（${staleAsset.split(path.sep).join("/")}）` };
  }
  return { should: false, meta: { fileCount: mdxCount, jsonCount, pluginFileCount } };
}

async function writeMeta(cacheDir, notesDir, userCwd, fileCount, extra = {}) {
  const metaPath = path.join(cacheDir, "meta.json");
  const meta = {
    notesDir,
    lastBuildAt: new Date().toISOString(),
    fileCount,
    ...extra,
    ...buildFingerprint(userCwd),
  };
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf-8");
  const stalePath = path.join(cacheDir, ".stale");
  if (existsSync(stalePath)) await fs.unlink(stalePath);
}

// Task 56：快取失效要比對的兩個新計數 —— 資料檔與 plugin 檔案。
// 與 shouldRebuild 的規則保持一致（資料檔經 scanNotes 套用 ignore.json 與內建排除）。
async function countPluginInputs(notesDir, userCwd) {
  const { count: jsonCount } = await scanNotes(notesDir, cliIgnore(notesDir, userCwd), JSON_RE);
  let pluginFileCount = 0;
  async function walkPlugins(dir) {
    let ents;
    try {
      ents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (e.isDirectory()) await walkPlugins(path.join(dir, e.name));
      else if (/\.(tsx|ts|json)$/.test(e.name)) pluginFileCount += 1;
    }
  }
  for (const base of [userCwd, notesDir].filter(Boolean)) {
    await walkPlugins(path.join(base, ".notecraft", "plugins"));
  }
  return { jsonCount, pluginFileCount };
}

async function countMdx(notesDir, userCwd) {
  return (await scanNotes(notesDir, cliIgnore(notesDir, userCwd), MDX_RE)).count;
}

// outDir 必須在 astro 的 cwd（執行目錄；主 repo 是 app 根）底下。Astro 5 的 static build 遇到 cwd 外的 outDir 時，SSR 中間產物改寫到
// <cwd>/.astro/，最後整包 cp 進 outDir 再刪掉（core/build/common.js 的 getOutDirWithinCwd）；
// 但 <cwd>/.astro/ 同時是 content layer 的 dotAstroDir，data-store.json（每篇筆記的原文與本機路徑）、
// content-assets.mjs、content-modules.mjs、collections/ 會跟著進產物（1.10.1 修正）。
// 所以先 build 到 buildStageDir()，再由 moveDir() 搬到快取。
async function runAstroBuild(cwd, notesDir, outDir, userCwd) {
  const rel = path.relative(cwd, outDir);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`outDir 必須在 astro 的 cwd（${cwd}）底下，否則 Astro 會把 .astro/ 的內部檔帶進產物：${outDir}`);
  }
  return new Promise((resolve, reject) => {
    const astroBin = path.join(cwd, "node_modules", "astro", "astro.js");
    const proc = spawn(process.execPath, [astroBin, "build", "--outDir", outDir], {
      cwd,
      env: { ...process.env, ...astroEnv(cwd), NOTECRAFT_NOTES_DIR: notesDir, NOTECRAFT_USER_CWD: userCwd },
      stdio: "inherit",
    });
    proc.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`astro build exited with code ${code}`))));
    proc.on("error", reject);
  });
}

// v2: 走 atomicRebuild、回傳結果物件而非 throw。
// 兩點好處：
// 1) 快取失效重 build 時走 dist.next → rename，途中失敗保留舊 dist（v1 直接寫入 distDir 有 corrupt 風險）
// 2) 呼叫端可選擇如何反應（build 命令 exit 1、serve 命令降級成 fallback 頁）
async function ensureBuild(cwd, notesDir, cacheDir, force, userCwd) {
  const check = await shouldRebuild(cacheDir, notesDir, force, userCwd);
  if (!check.should) {
    log(`快取有效，跳過 build（${check.meta.fileCount} 篇筆記）`);
    return { ok: true };
  }
  log(`重 build：${check.why}`);
  await fs.mkdir(cacheDir, { recursive: true });
  try {
    await atomicRebuild(cwd, notesDir, cacheDir, userCwd);
    return { ok: true };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

// ── serve 用的靜態檔案伺服 ────────────────────────────────────────
// v2: 當 injectHtml 有值時，讀到 .html 內容就 inline 注入 SSE client script。
// 不獨立成 public 檔（見 v2 doc §7.5：少一個 round-trip、且 build 子命令不會夾帶）。
async function serveStatic(distDir, req, res, injectHtml) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  let pathname = decodeURIComponent(url.pathname);
  // 只擋「..」這個路徑段：Astro 產出的檔名會含連續的點（`_...slug_.astro_astro_type_script_….js`），以子字串比對會把筆記頁的 script 擋成 400
  if (pathname.includes("\0") || pathname.split(/[\\/]/).includes("..")) {
    res.statusCode = 400;
    res.end("bad url");
    return;
  }
  let candidate = path.join(distDir, pathname);
  if (candidate === distDir || pathname === "/") {
    candidate = path.join(distDir, "index.html");
  } else {
    try {
      const s = await fs.stat(candidate);
      if (s.isDirectory()) candidate = path.join(candidate, "index.html");
    } catch {
      if (!path.extname(candidate)) candidate = path.join(candidate, "index.html");
    }
  }
  const rel = path.relative(distDir, candidate);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.statusCode = 400;
    res.end("bad url");
    return;
  }
  try {
    const data = await fs.readFile(candidate);
    const ext = path.extname(candidate).toLowerCase();
    const type = STATIC_MIME[ext] ?? "application/octet-stream";
    res.setHeader("content-type", type);
    res.setHeader("cache-control", "no-cache");
    if (injectHtml && ext === ".html") {
      res.end(injectHtml(data.toString("utf-8")));
    } else {
      res.end(data);
    }
  } catch {
    const notFound = path.join(distDir, "404.html");
    try {
      const data = await fs.readFile(notFound);
      res.statusCode = 404;
      res.setHeader("content-type", "text/html; charset=utf-8");
      if (injectHtml) {
        res.end(injectHtml(data.toString("utf-8")));
      } else {
        res.end(data);
      }
    } catch {
      res.statusCode = 404;
      res.end("not found");
    }
  }
}

// ── v2: SSE client script（inline 注入）────────────────────────────────
// 極短、無外部依賴；連 rebuild-complete ok=true 就 reload。
// 失敗只 console.warn 避免使用者困惑（詳細錯誤在 terminal）。
const DEV_CLIENT_SCRIPT = `<script>(function(){
  try {
    var es = new EventSource('/__notecraft/events');
    es.addEventListener('message', function(ev){
      try {
        var d = JSON.parse(ev.data);
        if (d.type === 'rebuild-complete') {
          if (d.ok) { location.reload(); }
          else { console.warn('[notecraft] rebuild failed:', d.error); }
        }
      } catch (e) {}
    });
  } catch (e) {}
})();</script>`;

function injectDevScript(html) {
  // 優先塞 </head>；找不到就 </body>；都找不到就原樣返回（不是 HTML shell）
  if (html.includes("</head>")) return html.replace("</head>", DEV_CLIENT_SCRIPT + "</head>");
  if (html.includes("</body>")) return html.replace("</body>", DEV_CLIENT_SCRIPT + "</body>");
  return html;
}

// v2: dist 不存在或首次 build 失敗時，serve 一個帶 SSE script 的等待頁——
// 使用者修好 mdx/tsx 後 watcher 觸發 rebuild 成功 → SSE 廣播 → 頁面自動 reload 到正常狀態。
function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderFallbackPage({ error, notesDir }) {
  const errBlock = error
    ? `<p><strong>錯誤（詳細見 terminal）：</strong></p><pre>${escapeHtml(error)}</pre>`
    : `<p class="dim">尚無 build 產物；等待 watcher 偵測到 md/mdx 或 tsx 變動後自動 build。</p>`;
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<title>NoteCraft — 等待 build</title>
<style>
  body { font: 14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; padding: 40px; max-width: 720px; margin: auto; color: #334155; background: #f8fafc; }
  h1 { font-size: 20px; margin: 0 0 8px; color: #0f172a; }
  .dim { color: #64748b; font-size: 13px; }
  pre { background: #fff; border: 1px solid #e2e8f0; padding: 12px 14px; border-radius: 6px; overflow: auto; font-size: 12.5px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; }
  code { background: #eef2f7; padding: 1px 5px; border-radius: 4px; font-size: 12.5px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px 24px; }
</style>
</head>
<body>
<div class="card">
  <h1>NoteCraft — 等待可用的 dist</h1>
  <p class="dim">Notes: <code>${escapeHtml(notesDir)}</code></p>
  ${errBlock}
  <p class="dim">Watcher 正在監看 <code>*.md</code>／<code>*.mdx</code>／<code>.notecraft/components/*.tsx</code>／<code>.notecraft/*.json</code>。修好後這頁會自動 reload。</p>
</div>
${DEV_CLIENT_SCRIPT}
</body>
</html>`;
}

function hasServableDist(distDir) {
  return existsSync(path.join(distDir, "index.html"));
}

// ── v2: SSE broadcast helpers ────────────────────────────────────
function sseHandshake(res) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.write(`: ok\n\n`); // 開場 comment 幫助部分代理即時 flush
}

function sseSend(res, payload) {
  try {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // client 斷線就吞掉；close handler 會處理清理
  }
}

// ── v2: 原子 rebuild（build 到 dist.next → rename 交換） ─────────────
// 實際的 astro build 輸出在 astro cwd 底下的 staging 目錄（見 runAstroBuild 上方說明）。
// - 執行目錄（viewer）：<runRoot>/.nc-state/build/。不同筆記資料夾能並行，靠的是各自一份執行目錄
//   （Astro 的 .astro/、node_modules/.astro/ 都在 root 底下、不分筆記資料夾；docs/notecraft-multi-instance.md §2）；
//   不放 node_modules/ 底下，因為那是連到共用 app 的連結。
// - 主 repo：放 node_modules/ 裡（git、npm pack、tsc、tailwind 都不會掃到），以快取 hash 命名。
//   主 repo 仍共用一個 root，不支援多個筆記資料夾同時執行（§7，Q5）。
function buildStageDir(cwd, cacheDir) {
  if (cwd !== packageRoot) return path.join(cwd, ".nc-state", "build");
  return path.join(cwd, "node_modules", ".notecraft-build", path.basename(cacheDir));
}

// 同磁碟 rename；app 與快取在不同磁碟（dev 源碼在 D:、家目錄在 C:）時 rename 會 EXDEV，退回複製後刪除
async function moveDir(src, dest) {
  try {
    await fs.rename(src, dest);
  } catch (err) {
    if (err?.code !== "EXDEV") throw err;
    await fs.cp(src, dest, { recursive: true });
    await fs.rm(src, { recursive: true, force: true });
  }
}

async function atomicRebuild(cwd, notesDir, cacheDir, userCwd) {
  const distDir = path.join(cacheDir, "dist");
  const nextDir = path.join(cacheDir, "dist.next");
  const prevDir = path.join(cacheDir, "dist.prev");
  const stageDir = buildStageDir(cwd, cacheDir);

  // 清 staging、next 與 prev 殘留
  await fs.rm(stageDir, { recursive: true, force: true });
  await fs.rm(nextDir, { recursive: true, force: true });
  await fs.rm(prevDir, { recursive: true, force: true });

  // build 到 staging 再搬成 dist.next；失敗直接 throw，caller 保留舊 dist
  try {
    await runAstroBuild(cwd, notesDir, stageDir, userCwd);
  } catch (err) {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
  await moveDir(stageDir, nextDir);

  // 原子交換：舊 dist → prev，next → dist。rename 在同一 filesystem 內原子
  if (existsSync(distDir)) {
    await fs.rename(distDir, prevDir);
  }
  await fs.rename(nextDir, distDir);

  // meta + 背景清理 prev（不 await，失敗也不影響 UX）
  const count = await countMdx(notesDir, userCwd);
  await writeMeta(cacheDir, notesDir, userCwd, count, await countPluginInputs(notesDir, userCwd));
  fs.rm(prevDir, { recursive: true, force: true }).catch(() => {});
}

// startStaticServer 回傳 { server, broadcast, setLastError }。
// - broadcast: watch 模式時把 rebuild 結果推給所有 SSE 訂閱者
// - setLastError: 讓 caller（watcher / serveCmd 初始 build）更新 fallback 頁的錯誤訊息
async function startStaticServer(cwd, notesDir, distDir, port, host, openBrowser, { watch, initialError }) {
  const subscribers = new Set();
  const injectHtml = watch ? injectDevScript : null;
  let lastError = initialError || null;

  const server = createServer(async (req, res) => {
    try {
      // v2: SSE endpoint 優先攔截
      if (watch && req.url === "/__notecraft/events") {
        sseHandshake(res);
        subscribers.add(res);
        req.on("close", () => subscribers.delete(res));
        return;
      }
      // 只掛 assets，不掛寫入 API（serve = 唯讀靜態）。
      // 本機連線走即時送出：改圖或剛加的圖不必等 rebuild（改圖片本身也不會觸發 rebuild）。
      // 其他連線（--host 0.0.0.0 的區網）落到下面的 serveStatic，拿 build 時複製進 dist/notes-assets/ 的那份：
      // 只有被筆記引用的檔、內容停在上次 build，和部署到靜態主機看到的一樣；即時路徑仍維持 localhost-only。
      if (localhostOnly(req)) {
        const handled = await tryHandleAssetsRequest(cwd, notesDir, req, res);
        if (handled) return;
      }

      // v2: dist 無 index.html（首次 build 失敗、或 notesDir 剛建、沒任何 mdx）→ fallback 頁
      if (!hasServableDist(distDir)) {
        const url = new URL(req.url || "/", "http://127.0.0.1");
        const pathname = decodeURIComponent(url.pathname);
        const ext = path.extname(pathname).toLowerCase();
        // 只對 HTML/目錄路由給 fallback；資產類直接 404，避免對 fetch 進來的 css/js 回傳 HTML
        if (!ext || ext === ".html") {
          res.statusCode = 200;
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.setHeader("cache-control", "no-store");
          res.end(renderFallbackPage({ error: lastError, notesDir }));
          return;
        }
        res.statusCode = 404;
        res.end("dist unavailable — check terminal for build errors");
        return;
      }

      await serveStatic(distDir, req, res, injectHtml);
    } catch (e) {
      res.statusCode = 500;
      res.end(e && e.message ? e.message : "internal error");
    }
  });

  server.listen(port, host, () => {
    const url = displayUrl(host, port);
    log("");
    log(`  ➜  Local:   ${url}`);
    log(`  ➜  Mode:    serve${watch ? "（背景 rebuild + auto reload）" : "（純靜態、唯讀）"}`);
    log(`  ➜  Notes:   ${notesDir}`);
    log(`  ➜  Dist:    ${distDir}`);
    log("");
    if (openBrowser) openInBrowser(url);
  });

  function shutdown() {
    for (const res of subscribers) {
      try { res.end(); } catch {}
    }
    subscribers.clear();
    server.close(() => process.exit(0));
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  function broadcast(payload) {
    for (const res of subscribers) sseSend(res, payload);
  }

  function setLastError(err) {
    lastError = err || null;
  }

  return { server, broadcast, setLastError };
}

function openInBrowser(url) {
  // Windows 的 start 是 cmd 內建指令、不是執行檔，要經 cmd /c；空字串 "" 是視窗標題，
  // 否則 start 會把第一個帶引號的參數當標題。
  const [cmd, cmdArgs, extra] =
    process.platform === "darwin" ? ["open", [url], {}] :
    process.platform === "win32" ? ["cmd", ["/c", "start", '""', `"${url}"`], { windowsVerbatimArguments: true }] :
    ["xdg-open", [url], {}];
  try {
    const child = spawn(cmd, cmdArgs, { detached: true, stdio: "ignore", ...extra });
    // spawn 失敗（找不到指令）是非同步 error 事件，不接住會讓整個 serve 崩潰
    child.on("error", () => log(`無法自動開啟瀏覽器，請手動前往 ${url}`));
    child.unref();
  } catch {}
}

// ── 子命令 ────────────────────────────────────────

const viewCmd = defineCommand({
  meta: { name: "view", description: "spawn astro dev：HMR + 可寫入" },
  args: {
    dir: { type: "positional", required: false, description: "notes 資料夾（預設當前目錄）" },
    port: { type: "string", default: "4321", description: "dev server port" },
    host: { type: "string", default: "127.0.0.1", description: "綁定 host" },
  },
  async run({ args }) {
    const notesDir = resolveNotesDirArg(args.dir);
    const userCwd = process.cwd();
    const runRoot = prepareRoot(notesDir, "view", displayUrl(args.host, args.port));
    log(`spawn astro dev`);
    log(`notes dir  : ${notesDir}`);
    log(`user cwd   : ${userCwd}`);
    log(`port       : ${args.port}`);
    const astroBin = path.join(packageRoot, "node_modules", "astro", "astro.js");
    const proc = spawn(process.execPath, [astroBin, "dev", "--port", String(args.port), "--host", args.host], {
      cwd: runRoot,
      env: { ...process.env, ...astroEnv(runRoot), NOTECRAFT_NOTES_DIR: notesDir, NOTECRAFT_USER_CWD: userCwd },
      stdio: "inherit",
    });
    const shutdown = () => proc.kill("SIGTERM");
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    proc.on("exit", (code) => process.exit(code ?? 0));
  },
});

const buildCmd = defineCommand({
  meta: { name: "build", description: "astro build 到 ~/.notecraft/cache/<hash>/dist/" },
  args: {
    dir: { type: "positional", required: false, description: "notes 資料夾（預設當前目錄）" },
    rebuild: { type: "boolean", description: "強制 rebuild，忽略快取" },
  },
  async run({ args }) {
    const notesDir = resolveNotesDirArg(args.dir);
    const cacheDir = cacheDirFor(notesDir);
    log(`notes dir  : ${notesDir}`);
    log(`cache dir  : ${cacheDir}`);
    const runRoot = prepareRoot(notesDir, "build", null);
    const result = await ensureBuild(runRoot, notesDir, cacheDir, args.rebuild, process.cwd());
    if (!result.ok) {
      log(`build failed: ${result.error}`);
      process.exit(1);
    }
    log(`dist:      : ${path.join(cacheDir, "dist")}`);
  },
});

const serveCmd = defineCommand({
  meta: {
    name: "serve",
    description: "Node HTTP 服務 build 過的 dist；預設帶背景 rebuild + auto reload（--no-watch 退出）",
  },
  args: {
    dir: { type: "positional", required: false, description: "notes 資料夾（預設當前目錄）" },
    port: { type: "string", default: "4321", description: "伺服器 port" },
    host: { type: "string", default: "127.0.0.1", description: "綁定 host" },
    // citty 把 `--no-xxx` 解析成 `xxx: false`，所以旗標要宣告成預設 true 的 open / watch；
    // 宣告成 "no-open" 的話 args["no-open"] 永遠是 undefined，--no-open / --no-watch 形同無效。
    open: {
      type: "boolean",
      default: true,
      description: "自動開啟瀏覽器",
      negativeDescription: "不自動開啟瀏覽器",
    },
    rebuild: { type: "boolean", description: "強制首次 rebuild，忽略快取" },
    watch: {
      type: "boolean",
      default: true,
      description: "背景 rebuild + SSE auto reload",
      negativeDescription: "關閉背景 rebuild + SSE（回到純靜態、唯讀行為）",
    },
  },
  async run({ args }) {
    const notesDir = resolveNotesDirArg(args.dir);
    const cacheDir = cacheDirFor(notesDir);
    const userCwd = process.cwd();
    const watch = args.watch;
    // 本行程的 /notes-assets/* 由 handlers.mjs 送出，它以這兩個變數找 notesDir 與 .notecraft/ignore.json
    //（與 astro 子行程收到的值相同；cwd 參數是 packageRoot，不是使用者專案）
    process.env.NOTECRAFT_NOTES_DIR = notesDir;
    process.env.NOTECRAFT_USER_CWD = userCwd;
    log(`notes dir  : ${notesDir}`);
    log(`cache dir  : ${cacheDir}`);
    log(`watch mode : ${watch ? "on（chokidar + SSE + atomic rebuild）" : "off"}`);
    const runRoot = prepareRoot(notesDir, "serve", displayUrl(args.host, args.port));
    const initial = await ensureBuild(runRoot, notesDir, cacheDir, args.rebuild, userCwd);
    if (!initial.ok) {
      log(`⚠ 首次 build 失敗；server 仍上線，watcher 待修好後自動 rebuild`);
      log(`  錯誤：${initial.error}`);
    }
    const { broadcast, setLastError } = await startStaticServer(
      packageRoot,
      notesDir,
      path.join(cacheDir, "dist"),
      Number(args.port),
      args.host,
      args.open,
      { watch, initialError: initial.ok ? null : initial.error },
    );
    if (watch) {
      startBackgroundRebuild({
        cwd: runRoot,
        notesDir,
        cacheDir,
        userCwd,
        broadcast,
        setLastError,
      });
    }
  },
});

// ── v2: chokidar watcher + debounced rebuild queue ───────────────
// 呼叫端：serveCmd。debounce 300ms、rebuild 期間再來事件標記 pending
// 讓下一輪跑一次不合併掉。
//
// chokidar v4/v5 已棄用 glob 語法（`**/*.md` 之類）；watch notesDir 整棵樹、
// 然後在 handler 內以 relPath 判斷是不是我們關心的三類。
//
// v2 修正：.notecraft/ 現在放在 userCwd（見 astro.config.mjs 註解），
// 所以 watcher 要同時看 notesDir（md/mdx）與 userCwd/.notecraft/（tsx / json）。
function isWatchedFile(notesDir, userCwd, filePath, ig) {
  const ncRoot = path.join(userCwd || notesDir, ".notecraft");
  const relToNc = path.relative(ncRoot, filePath);
  if (!relToNc.startsWith("..") && !path.isAbsolute(relToNc)) {
    const parts = relToNc.split(path.sep);
    if (parts.length === 1 && parts[0].endsWith(".json")) return true; // series.json / plugins.json
    if (parts.length === 2 && parts[0] === "components" && parts[1].endsWith(".tsx")) return true;
    // Task 56：plugin 套件整棵子樹（renderer.tsx / manifest / schema）
    if (parts[0] === "plugins" && /\.(tsx|ts|json)$/.test(filePath)) return true;
    return false;
  }
  // 不在 .notecraft/ 內 → notesDir 底下的 md/mdx，或被 plugin 渲染的資料檔（.json）
  const rel = path.relative(notesDir, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;
  const parts = rel.split(path.sep);
  if (parts.some((p) => p.startsWith("."))) return false;
  // 被 .notecraft/ignore.json 排除的檔改了不 rebuild
  if (ig && ig.ignores(parts.join("/"))) return false;
  // 資料檔用副檔名粗篩就好：這裡只決定「要不要重 build」，
  // 真正命中哪些檔是 src/lib/plugins.ts 的事，在這裡重算一次 glob 只會有兩份真相。
  return filePath.endsWith(".md") || filePath.endsWith(".mdx") || filePath.endsWith(".json");
}

function startBackgroundRebuild({ cwd, notesDir, cacheDir, userCwd, broadcast, setLastError }) {
  // 兩條 watch anchor：notesDir 抓 md/mdx；userCwd/.notecraft/ 抓 AI 生成 tsx 與 series.json
  const ncDir = userCwd ? path.join(userCwd, ".notecraft") : null;
  const watchPaths = [notesDir];
  if (ncDir && path.resolve(ncDir) !== path.resolve(path.join(notesDir, ".notecraft"))) {
    // userCwd 與 notesDir 不同層時才多加；否則單一 anchor 就涵蓋
    watchPaths.push(ncDir);
  }
  // ignore.json 的比對器；檔案變動時換新（格式錯誤則保留舊的，讓 rebuild 照常失敗並顯示訊息）
  const ignorePath = path.join(cliNotecraftDir(notesDir, userCwd), IGNORE_FILE);
  let ig = cliIgnore(notesDir, userCwd);
  const watcher = chokidar.watch(watchPaths, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    ignored: (p, stats) => {
      // 相對 notesDir 判斷；userCwd/.notecraft/ 底下的檔會走這條返回 false，pass
      const rel = path.relative(notesDir, p);
      const parts = rel.split(path.sep);
      // 只 skip notesDir 底下 .* 開頭子目錄（.git 等）；`.notecraft` 例外允許
      if (parts.length === 1 && parts[0].startsWith(".") && parts[0] !== ".notecraft") return true;
      // 被排除的資料夾整棵不 watch（大型 vendor 資料夾省下 watch 成本）。
      // 啟動時排除的資料夾之後取消排除，要重開 serve 才會被 watch。
      if (stats?.isDirectory() && rel && !rel.startsWith("..") && !path.isAbsolute(rel) && parts[0] !== ".notecraft") {
        try {
          return ig.ignores(`${parts.join("/")}/`);
        } catch {
          return false;
        }
      }
      return false;
    },
  });

  let debounceTimer = null;
  let rebuilding = false;
  let pending = false;
  let lastChange = "";

  async function runOnce() {
    rebuilding = true;
    log(`rebuild triggered: ${lastChange}`);
    const t0 = Date.now();
    try {
      await atomicRebuild(cwd, notesDir, cacheDir, userCwd);
      const dt = Date.now() - t0;
      log(`rebuild ok (${dt}ms) → broadcast reload`);
      setLastError && setLastError(null);
      broadcast({ type: "rebuild-complete", ok: true, tookMs: dt });
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      log(`rebuild FAILED: ${msg}`);
      setLastError && setLastError(msg);
      broadcast({ type: "rebuild-complete", ok: false, error: msg });
    } finally {
      rebuilding = false;
      if (pending) {
        pending = false;
        runOnce();
      }
    }
  }

  function trigger(reason) {
    lastChange = reason;
    if (rebuilding) {
      pending = true;
      return;
    }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runOnce, 300);
  }

  watcher.on("all", (event, filePath) => {
    if (path.resolve(filePath) === ignorePath) {
      try {
        ig = loadNotesIgnore(path.dirname(ignorePath));
      } catch {
        /* 格式錯誤：保留舊比對器，rebuild 會以 ignore.json 的錯誤訊息失敗 */
      }
      resetHandlersIgnore();
    }
    // 只吃 md/mdx、.notecraft/components/*.tsx、.notecraft/*.json（含 ignore.json）；被 ignore.json 排除的不算
    // 目錄 add/unlink 事件也會來，用 isWatchedFile 過濾
    if (!isWatchedFile(notesDir, userCwd, filePath, ig)) return;
    // 顯示相對路徑取比較短的那個 anchor
    const relN = path.relative(notesDir, filePath);
    const relU = userCwd ? path.relative(userCwd, filePath) : relN;
    const shown = relN.startsWith("..") || relU.length < relN.length ? relU : relN;
    trigger(`${event} ${shown}`);
  });
  watcher.on("error", (err) => log(`watcher error: ${err.message || err}`));
  log(`watching notes: ${notesDir}`);
  if (watchPaths.length > 1) log(`watching .notecraft: ${ncDir}`);
}

// ── v2 Q2: init-skill ────────────────────────────────────────────
// 把套件內 skill-template/.claude/ 整棵樹複製到 <targetRoot>/.claude/，
// 讓使用者在自己專案內開 Claude Code 就能觸發 @ai-visualize 標記處理。
// 詳見 docs/notecraft-npx-viewer-v2.md §4。

const SKILL_TEMPLATE_DIR = path.join(packageRoot, "skill-template");
const VERSION_REL = ".claude/skills/content-visualize/VERSION";

async function readIfExists(p) {
  try { return await fs.readFile(p, "utf-8"); } catch { return null; }
}

// 遞迴掃描來源、對每個檔案分類 new / same / conflict。
async function collectCopyPlan(sourceRoot, targetRoot) {
  const plan = [];
  async function walk(dir) {
    const ents = await fs.readdir(dir, { withFileTypes: true });
    for (const e of ents) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(abs);
      } else if (e.isFile()) {
        const rel = path.relative(sourceRoot, abs);
        const destAbs = path.join(targetRoot, rel);
        const src = await fs.readFile(abs, "utf-8");
        let action;
        if (!existsSync(destAbs)) {
          action = "new";
        } else {
          const dst = await fs.readFile(destAbs, "utf-8");
          action = src === dst ? "same" : "conflict";
        }
        plan.push({ srcAbs: abs, destAbs, rel, action });
      }
    }
  }
  await walk(path.join(sourceRoot, ".claude"));
  return plan;
}

function askOnce(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim().toLowerCase());
    });
  });
}

// 每個衝突檔案問一次，或作者一次選 A（overwrite all）/ S（skip all）。
async function promptConflicts(conflicts, targetRoot) {
  let bulkMode = null; // "overwrite" | "skip" | null
  const decisions = new Map();
  for (const c of conflicts) {
    if (bulkMode) {
      decisions.set(c, bulkMode);
      continue;
    }
    const rel = path.relative(targetRoot, c.destAbs);
    const ans = await askOnce(`衝突: ${rel} — [o]verwrite / [s]kip / [O]verwrite-all / [S]kip-all / [a]bort? `);
    if (ans === "a" || ans === "abort") {
      log("aborted by user");
      process.exit(1);
    }
    if (ans === "o" || ans === "overwrite") { decisions.set(c, "overwrite"); continue; }
    if (ans === "s" || ans === "skip") { decisions.set(c, "skip"); continue; }
    if (ans === "overwrite-all" || ans === "O".toLowerCase() /* readline lowercased */) {
      // readline 已 lowercase，'o' 走上面；只允許使用者打 "overwrite-all"
      bulkMode = "overwrite";
      decisions.set(c, "overwrite");
      continue;
    }
    if (ans === "skip-all") {
      bulkMode = "skip";
      decisions.set(c, "skip");
      continue;
    }
    // 沒答對重問這一個
    log("請輸入 o / s / overwrite-all / skip-all / a");
    conflicts.unshift(c); // 塞回 queue 頭
  }
  return decisions;
}

async function doInitSkillCheck(targetRoot) {
  const packaged = (await readIfExists(path.join(SKILL_TEMPLATE_DIR, VERSION_REL)))?.trim() ?? "unknown";
  const installed = (await readIfExists(path.join(targetRoot, VERSION_REL)))?.trim() ?? null;
  log(`content-visualize skill:`);
  log(`  target   : ${targetRoot}`);
  log(`  packaged : ${packaged}`);
  log(`  installed: ${installed ?? "(not installed)"}`);
  if (installed === null) {
    log(``);
    log(`→ 尚未安裝：跑 \`notecraftapp init-skill\` 安裝到當前目錄`);
  } else if (installed !== packaged) {
    log(``);
    log(`→ 版本落差：跑 \`notecraftapp init-skill\` 升級（會 prompt 每個衝突檔；帶 --force 直接覆蓋）`);
  } else {
    log(``);
    log(`→ up to date`);
  }
}

async function doInitSkill(targetRoot, { force }) {
  if (!existsSync(SKILL_TEMPLATE_DIR)) {
    log(`skill-template 目錄不存在：${SKILL_TEMPLATE_DIR}`);
    log(`（若在 dev 模式跑，先執行 \`npm run sync-skill\` 產生 skill-template）`);
    process.exit(1);
  }

  const plan = await collectCopyPlan(SKILL_TEMPLATE_DIR, targetRoot);
  const news = plan.filter((p) => p.action === "new");
  const sames = plan.filter((p) => p.action === "same");
  const conflicts = plan.filter((p) => p.action === "conflict");

  log(`from   : ${SKILL_TEMPLATE_DIR}`);
  log(`target : ${targetRoot}`);
  log(`plan   : ${news.length} new, ${sames.length} unchanged, ${conflicts.length} conflicts`);

  const skips = new Map();
  if (conflicts.length > 0) {
    if (force) {
      log(`--force：${conflicts.length} 個衝突檔將被覆蓋`);
    } else if (!process.stdin.isTTY) {
      log(``);
      log(`有 ${conflicts.length} 個衝突檔、當前非 TTY 環境；請帶 --force 或於互動 shell 執行`);
      for (const c of conflicts) log(`  conflict: ${c.rel}`);
      process.exit(1);
    } else {
      const decisions = await promptConflicts(conflicts, targetRoot);
      for (const [c, decision] of decisions) {
        if (decision === "skip") skips.set(c, true);
      }
    }
  }

  const written = [];
  for (const item of plan) {
    if (item.action === "same") continue;
    if (skips.has(item)) continue;
    await fs.mkdir(path.dirname(item.destAbs), { recursive: true });
    await fs.copyFile(item.srcAbs, item.destAbs);
    written.push(item.rel);
  }

  log(``);
  if (written.length === 0) {
    log(`nothing written`);
  } else {
    log(`wrote ${written.length} file(s):`);
    for (const rel of written) log(`  ${rel}`);
  }
  log(``);
  log(`✓ 安裝完成；在 ${targetRoot} 底下開 Claude Code 對話即可觸發 @ai-visualize 標記處理`);
}

const initSkillCmd = defineCommand({
  meta: {
    name: "init-skill",
    description: "把 3 個 Skill（content-visualize / content-present / trendlink-design）與 6 個 Subagent 設定安裝到當前專案 .claude/",
  },
  args: {
    force: { type: "boolean", description: "衝突檔直接覆寫、不 prompt" },
    check: { type: "boolean", description: "只印安裝狀態與版本比對、不寫檔" },
    dir: { type: "string", description: "安裝目標 root（預設 cwd）" },
  },
  async run({ args }) {
    const targetRoot = path.resolve(args.dir || process.cwd());
    if (args.check) {
      await doInitSkillCheck(targetRoot);
      return;
    }
    await doInitSkill(targetRoot, { force: !!args.force });
  },
});

// ── Task 54/55: install-plugin ───────────────────────────────────
// 只加一個子命令，列表與移除收在 flag 底下；升級＝重跑 --force，
// 與既有 init-skill --force 的語意一致（詳見 docs/notecraft-plugin-system.md §9）。
const installPluginCmd = defineCommand({
  meta: {
    name: "install-plugin",
    description: "安裝 plugin 到當前專案的 .notecraft/plugins/（不帶參數時列出官方 store）",
  },
  args: {
    source: {
      type: "positional",
      required: false,
      description: "官方 id / owner/repo / owner/repo/子目錄 / owner/repo#tag / 完整網址 / 本地路徑",
    },
    list: { type: "boolean", description: "只列出官方 store，不安裝" },
    remove: { type: "string", description: "移除已安裝的 plugin（給 id）" },
    apply: { type: "string", description: "安裝後把映射寫進 plugins.json（給 glob）" },
    dir: { type: "string", description: "安裝目標 root（預設 cwd）" },
    ref: { type: "string", description: "指定 tag / branch / commit" },
    as: { type: "string", description: "改用別的目錄名安裝" },
    force: { type: "boolean", description: "目標已存在時覆寫，不 prompt" },
    yes: { type: "boolean", description: "略過安裝確認（CI 用）" },
  },
  async run({ args }) {
    const targetRoot = path.resolve(args.dir || process.cwd());
    if (args.list) {
      await listStore();
      return;
    }
    if (args.remove) {
      await removePlugin(targetRoot, args.remove);
      return;
    }
    const source = args.source && args.ref ? `${args.source}#${args.ref}` : args.source;
    await installPlugin(source, {
      targetRoot,
      packageRoot,
      appVersion: pkgJson.version,
      force: !!args.force,
      yes: !!args.yes,
      apply: args.apply || null,
      as: args.as || null,
    });
  },
});

const main = defineCommand({
  meta: { name: pkgJson.name, version: pkgJson.version, description: "NoteCraft viewer CLI" },
  subCommands: {
    view: viewCmd,
    build: buildCmd,
    serve: serveCmd,
    "init-skill": initSkillCmd,
    "install-plugin": installPluginCmd,
  },
});

runMain(main);
