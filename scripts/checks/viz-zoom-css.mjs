// 視覺化放大檢視的 CSS 護欄（Task 167，規格 docs/notecraft-viz-frame.md §5.2、§11.1）。由 check:wb 串接執行。
//
// 放大層是外框 figure 本身改成 position: fixed（不搬 DOM），所以它的祖先不可建立 fixed 的 containing block：
// transform、filter、backdrop-filter、perspective、will-change: transform／filter、contain: paint／layout／strict／content
// 任何一個出現在祖先上，放大層就只蓋得到外框原位。之後的轉場或效能調整很容易無聲地弄壞它，所以鎖住。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.message.split("\n").join("\n    ")}`);
  }
};
console.log("viz-zoom-css");

const read = (f) => readFileSync(new URL(`../../src/styles/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const files = { "workbench.css": read("workbench.css"), "global.css": read("global.css") };

/** 放大層（外框）的祖先：主區 pane → 捲動容器 → 筆記版面 → 內文欄 */
const ANCESTORS = ["nc-main-pane", "wb-main", "wb-body", "np-scroll", "np-host", "np-page", "md-art", "md-flow", "nc-prose"];
const BAD = [
  /(^|;)\s*transform\s*:(?!\s*none)/,
  /(^|;)\s*filter\s*:(?!\s*none)/,
  /(^|;)\s*backdrop-filter\s*:(?!\s*none)/,
  /(^|;)\s*perspective\s*:(?!\s*none)/,
  /(^|;)\s*will-change\s*:[^;]*\b(transform|filter|perspective)\b/,
  /(^|;)\s*contain\s*:[^;]*\b(paint|layout|strict|content)\b/,
];

/** 選擇器的最後一個 compound 是否直接選中祖先 class（.np-page.has-toc 算、.np-page>.x 不算） */
function targetsAncestor(selector) {
  return selector.split(",").some((sel) => {
    const last = sel.trim().split(/\s*[\s>+~]\s*/).pop() ?? "";
    if (/^#nc-scroll\b/.test(last)) return true;
    const classes = [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    return classes.some((c) => ANCESTORS.includes(c)) && !/::?(before|after|backdrop)/.test(last);
  });
}

check("祖先不可建立 fixed 的 containing block（§5.2）", () => {
  const hits = [];
  for (const [name, css] of Object.entries(files)) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim();
      if (sel.startsWith("@") || !targetsAncestor(sel)) continue;
      const body = m[2].replace(/\s+/g, " ");
      if (BAD.some((re) => re.test(body))) hits.push(`${name}：${sel} { ${body.trim()} }`);
    }
  }
  assert.deepEqual(hits, []);
});

check(".nc-vz 的 z-index 是 900，且放在 860px 媒體規則之前", () => {
  const css = files["workbench.css"];
  const i = css.indexOf(".nc-viz.nc-vz{");
  assert.ok(i >= 0, "找不到 .nc-viz.nc-vz 規則");
  const rule = css.slice(i, css.indexOf("}", i));
  assert.match(rule, /z-index:900\b/);
  const media = css.indexOf("\n@media(max-width:860px){");
  assert.ok(media > i, ".nc-vz 規則必須在 860px 媒體規則之前");
  for (const m of css.matchAll(/\.nc-vz-[\w-]+/g)) assert.ok(m.index < media, `${m[0]} 在 860px 媒體規則之後`);
});

check("nc-vz 規則不出現色碼字面值", () => {
  const css = files["workbench.css"];
  const start = css.indexOf(".nc-main-pane:has(.nc-vz)");
  const end = css.indexOf("\n@media(max-width:860px){");
  const block = css.slice(start, end);
  assert.ok(block.length > 0);
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(block), "請改用 --wb-* token");
});

if (failed) {
  console.error(`\n${failed} 項失敗`);
  process.exit(1);
}
