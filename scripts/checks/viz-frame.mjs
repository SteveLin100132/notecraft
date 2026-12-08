// 視覺化外框純函式的斷言（Task 165，規格 docs/notecraft-viz-frame.md §11.1）。
// 由 check:wb 串接執行。

import assert from "node:assert/strict";
import {
  VIZ_FOLD_HINT,
  VIZ_NARROW,
  VIZ_SUMMARY_MAX,
  toVizDefault,
  vizInitialFold,
  vizSummary,
  zoomInitialMode,
  zoomRect,
  zoomTitle,
} from "../../src/lib/viz-frame.ts";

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
console.log("viz-frame");

check("常數", () => {
  assert.equal(VIZ_NARROW, 860);
  assert.equal(VIZ_SUMMARY_MAX, 80);
  assert.equal(VIZ_FOLD_HINT, "已收合，點標題左側展開");
});

check("vizSummary：一句、兩句、沒有句號", () => {
  assert.equal(vizSummary("從提出申請到同步的六個步驟。"), "從提出申請到同步的六個步驟。");
  assert.equal(vizSummary("第一句。第二句。"), "第一句。");
  assert.equal(vizSummary("沒有句號的說明"), "沒有句號的說明");
  assert.equal(vizSummary("  前後空白。  "), "前後空白。");
  assert.equal(vizSummary("　全形空白開頭。後面"), "全形空白開頭。");
});

check("vizSummary：80 字邊界", () => {
  const s80 = "字".repeat(80);
  assert.equal(vizSummary(s80), s80);
  assert.equal(vizSummary("字".repeat(81)), "字".repeat(80) + "…");
  assert.equal(vizSummary("字".repeat(79) + "。"), "字".repeat(79) + "。");
});

check("vizSummary：空值回 null", () => {
  assert.equal(vizSummary(undefined), null);
  assert.equal(vizSummary(null), null);
  assert.equal(vizSummary(""), null);
  assert.equal(vizSummary("   "), null);
});

check("zoomTitle：三層退回", () => {
  assert.equal(zoomTitle({ title: "特休申請流程", caption: "說明。", kind: "示意圖", id: "a" }), "特休申請流程");
  assert.equal(zoomTitle({ title: "  ", caption: "六個步驟。其他", kind: "示意圖", id: "a" }), "六個步驟");
  assert.equal(zoomTitle({ kind: "示意圖", id: "leave-flow" }), "示意圖 · leave-flow");
  assert.equal(zoomTitle({ kind: "Mermaid" }), "Mermaid");
  assert.equal(zoomTitle({}), "視覺化");
});

check("vizInitialFold：3 × 2 對照表", () => {
  const table = [
    ["author", false, false],
    ["author", true, true],
    ["expanded", false, false],
    ["expanded", true, false],
    ["collapsed", false, true],
    ["collapsed", true, true],
  ];
  for (const [pref, author, want] of table) assert.equal(vizInitialFold(author, pref), want, `${pref}/${author}`);
});

check("toVizDefault：夾值", () => {
  assert.equal(toVizDefault("expanded"), "expanded");
  assert.equal(toVizDefault("collapsed"), "collapsed");
  assert.equal(toVizDefault("author"), "author");
  assert.equal(toVizDefault("fold"), "author");
  assert.equal(toVizDefault(undefined), "author");
  assert.equal(toVizDefault(1), "author");
});

check("zoomInitialMode：859／860／861／1100", () => {
  assert.equal(zoomInitialMode(859), "free");
  assert.equal(zoomInitialMode(860), "free");
  assert.equal(zoomInitialMode(861), "fit");
  assert.equal(zoomInitialMode(1100), "fit");
});

check("zoomRect：扣掉頁籤列", () => {
  const main = { top: 0, left: 292, width: 1148, height: 900 };
  assert.deepEqual(zoomRect(main, { top: 0, left: 292, width: 1148, height: 34 }), { top: 34, left: 292, width: 1148, height: 866 });
  assert.deepEqual(zoomRect(main, null), main);
  assert.deepEqual(zoomRect(main, { top: 0, left: 0, width: 0, height: 0 }), main);
});

if (failed) {
  console.error(`viz-frame：${failed} 項失敗`);
  process.exit(1);
}
