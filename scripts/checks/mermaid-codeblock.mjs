// mermaid 圍欄的 build 期 DOM 與瀏覽器端純函式斷言（Task 161、162，規格 docs/notecraft-mermaid.md §4、§8）。
// 以假的 mdast 直接跑 codeblock transformer，不經過 unified。由 check:wb 與 scripts/check-plugins.mjs 串接執行。

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import remarkNotecraftCodeblock, { mermaidKind, mermaidHeight, parseCollapsed } from "../../src/lib/remark-notecraft-codeblock.ts";
import { MMD_ERR_MAX, MMD_TOKENS, mermaidErrorLine } from "../../src/lib/mermaid-render.ts";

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
console.log("mermaid-codeblock");

const run = (children) => {
  const tree = { type: "root", children };
  remarkNotecraftCodeblock()(tree);
  return tree;
};
const code = (lang, value, meta = null) => ({ type: "code", lang, meta, value });
/** hast 子樹裡找第一個符合條件的元素 */
const find = (nodes, pred) => {
  for (const n of nodes ?? []) {
    if (n.type === "element" && pred(n)) return n;
    const hit = n.children && find(n.children, pred);
    if (hit) return hit;
  }
  return null;
};
const cls = (n) => n.properties?.className ?? [];
const textOf = (n) => (n.type === "text" ? n.value : (n.children ?? []).map(textOf).join(""));

const SRC = "flowchart LR\n  A[送出請假] --> B[主管審核]\n  B --> C{超過 3 天？}";

check("figure 結構：class、data 屬性、序號依序", () => {
  const t = run([code("mermaid", SRC), code("mermaid", "sequenceDiagram\n  A->>B: hi")]);
  const [a, b] = t.children;
  for (const n of [a, b]) {
    assert.equal(n.data.hName, "figure");
    assert.deepEqual(n.data.hProperties.className, ["nc-viz", "nc-mmd"]);
    assert.equal(n.data.hProperties["data-nc-mermaid"], "");
    assert.equal(n.data.hProperties["data-pagefind-ignore"], "");
  }
  assert.equal(a.data.hProperties["data-nc-mmd-n"], "0");
  assert.equal(b.data.hProperties["data-nc-mmd-n"], "1");
  // transformer 每次執行重新計數
  assert.equal(run([code("mermaid", SRC)]).children[0].data.hProperties["data-nc-mmd-n"], "0");
});

check("標題列：圖種、複製鈕（data-code＝原始碼、沿用 nc-cb__copy）、放大掛載點", () => {
  const [fig] = run([code("mermaid", SRC)]).children;
  const head = fig.data.hChildren[0];
  assert.ok(textOf(head).includes("Mermaid"));
  assert.equal(textOf(find([head], (n) => cls(n).includes("nc-viz__ty"))), "· flowchart");
  const btn = find([head], (n) => n.tagName === "button" && cls(n).includes("nc-mmd__copy"));
  assert.ok(cls(btn).includes("nc-cb__copy") && cls(btn).includes("nc-viz__btn"));
  assert.equal(btn.properties["data-code"], SRC);
  assert.equal(find([btn], (n) => cls(n).includes("nc-cb__copy-label")).properties["data-copy"], "複製原始碼");
  assert.ok(find([head], (n) => "data-nc-mmd-zoom" in n.properties));
});

check("內容：stage 有預留高度、錯誤列與備援程式碼塊預設 hidden", () => {
  const [fig] = run([code("mermaid", SRC)]).children;
  const body = find(fig.data.hChildren, (n) => "data-nc-viz-body" in n.properties);
  assert.ok(body, "data-nc-viz-body 不可拿掉（VizZoom 的搬移目標）");
  const stage = find([body], (n) => cls(n).includes("nc-mmd__stage"));
  assert.equal(stage.properties.style, `--mmd-h: ${mermaidHeight(SRC)}px`);
  assert.equal(stage.properties["aria-busy"], "true");
  assert.equal(find([body], (n) => cls(n).includes("nc-mmd__err")).properties.hidden, true);
  const fb = find([body], (n) => cls(n).includes("nc-cb"));
  assert.equal(fb.properties.hidden, true);
  assert.equal(fb.properties["data-lang"], "mermaid");
  assert.equal(find([fb], (n) => cls(n).includes("nc-cb__copy")).properties["data-code"], SRC);
});

check("title= 變成 figcaption；沒有就不輸出", () => {
  const [a, b] = run([code("mermaid", SRC, 'title="圖 1　請假流程"'), code("mermaid", SRC)]).children;
  const cap = a.data.hChildren.find((n) => n.tagName === "figcaption");
  assert.equal(textOf(cap), "圖 1　請假流程");
  assert.ok(!b.data.hChildren.some((n) => n.tagName === "figcaption"));
});

check("收合（viz-frame §4.1）：收合鈕、摘要列、.nc-viz__bi 包層、預設展開", () => {
  const [fig] = run([code("mermaid", SRC, 'title="請假流程。第二句"')]).children;
  const head = fig.data.hChildren[0];
  const fold = find([head], (n) => cls(n).includes("nc-viz__fold"));
  assert.equal(fold.tagName, "button");
  assert.equal(fold.properties["aria-expanded"], "true");
  assert.equal(fold.properties["aria-controls"], "ncv-mmd-0");
  assert.ok(find([fold], (n) => cls(n).includes("nc-viz__k")), "類型標籤在收合鈕裡");
  assert.ok(!find([fold], (n) => cls(n).includes("nc-mmd__copy")), "複製鈕不可包進收合鈕");
  const sum = fig.data.hChildren.find((n) => cls(n).includes("nc-viz__sum"));
  assert.equal(textOf(sum), "請假流程。");
  const b = fig.data.hChildren.find((n) => cls(n).includes("nc-viz__b"));
  assert.equal(b.properties.id, "ncv-mmd-0");
  assert.ok(!("inert" in b.properties));
  assert.ok(cls(b.children[0]).includes("nc-viz__bi"));
  assert.ok("data-nc-viz-body" in b.children[0].children[0].properties);
  assert.ok(!("data-nc-fold" in fig.data.hProperties));
});

check("收合：collapsed 旗標 → data-nc-fold、aria-expanded=false、inert；沒有 title 用固定提示", () => {
  const [fig] = run([code("mermaid", SRC, "collapsed")]).children;
  assert.equal(fig.data.hProperties["data-nc-fold"], "");
  assert.equal(find(fig.data.hChildren, (n) => cls(n).includes("nc-viz__fold")).properties["aria-expanded"], "false");
  assert.equal(fig.data.hChildren.find((n) => cls(n).includes("nc-viz__b")).properties.inert, true);
  assert.equal(textOf(fig.data.hChildren.find((n) => cls(n).includes("nc-viz__sum"))), "已收合，點標題左側展開");
});

check("parseCollapsed", () => {
  assert.equal(parseCollapsed("collapsed"), true);
  assert.equal(parseCollapsed('collapsed title="a b"'), true);
  assert.equal(parseCollapsed('title="a b" collapsed'), true);
  assert.equal(parseCollapsed("collapsed=true"), true);
  assert.equal(parseCollapsed("collapsed=false"), false);
  assert.equal(parseCollapsed('title="collapsed"'), false);
  assert.equal(parseCollapsed("notcollapsed"), false);
  assert.equal(parseCollapsed(null), false);
  assert.equal(parseCollapsed(""), false);
});

check("mermaidKind", () => {
  assert.equal(mermaidKind("flowchart LR\nA-->B"), "flowchart");
  assert.equal(mermaidKind("graph TD"), "graph");
  assert.equal(mermaidKind("%%{init: {'theme':'base'}}%%\n\n  sequenceDiagram\n"), "sequenceDiagram");
  assert.equal(mermaidKind("stateDiagram-v2\n[*] --> A"), "stateDiagram-v2");
  assert.equal(mermaidKind(""), "");
  assert.equal(mermaidKind("%% 只有註解"), "");
});

check("mermaidHeight：圖種係數、方向、空行與註解不算、上下限", () => {
  const lines = (head, n) => [head, ...Array.from({ length: n - 1 }, (_, i) => `  A${i} --> B${i}`)].join("\n");
  assert.equal(mermaidHeight(lines("flowchart LR", 10)), 280); // 橫向 28/行
  assert.equal(mermaidHeight(lines("graph TD", 10)), 480); // 直向 48/行
  assert.equal(mermaidHeight("flowchart LR\n\n%% 註解\nA-->B"), 160); // 2 行 → 下限
  assert.equal(mermaidHeight(lines("sequenceDiagram", 8)), 400);
  assert.equal(mermaidHeight(lines("flowchart TD", 100)), 520); // 上限
  assert.equal(mermaidHeight(lines("journey", 10)), 360); // 未列出的圖種用預設係數
});

check("大寫 MERMAID 也命中；空白 lang 不命中", () => {
  assert.equal(run([code("MERMAID", SRC)]).children[0].data.hName, "figure");
  assert.equal(run([code(" mermaid ", SRC)]).children[0].data.hName, "figure");
  assert.equal(run([code("text", SRC)]).children[0].data.hName, "div");
});

check("非 mermaid 圍欄的輸出與改動前逐字相同（快照雜湊）", () => {
  // 快照取自 Task 161 改動前的 codeblock 外掛（同一組輸入）；改了一般程式碼塊的輸出才需要更新這個值
  const t = run([
    code("ts", "const a = 1; // (1)!\nfunction f() { return 'x' }", 'title="a.ts" {2}'),
    code("diff", "+const a = 1\n-const b = 2\n c", "lang=ts"),
    code(null, "plain text"),
  ]);
  const out = JSON.stringify(t.children.map((n) => [n.type, n.data]));
  assert.equal(createHash("sha256").update(out).digest("hex"), "3ebddf2e118b27e7ade7668229252b11343d94a867d57b4429c2372db69f79e4");
});

check("預覽卡模板裡：改輸出 .nc-inc-ph 佔位，連到模板的 data-href、沒有 data-nc-mermaid", () => {
  const tpl = {
    type: "ncElement",
    data: { hName: "div", hProperties: { hidden: true, "data-nc-def-templates": "" } },
    children: [
      {
        type: "ncElement",
        data: { hName: "div", hProperties: { "data-nc-def": "a", "data-href": "/base/notes/x#def-a" } },
        children: [code("mermaid", SRC)],
      },
    ],
  };
  const t = run([code("mermaid", SRC), tpl]);
  const ph = t.children[1].children[0].children[0];
  assert.deepEqual(ph.data.hProperties, { className: ["nc-inc-ph"] });
  const a = find(ph.data.hChildren, (n) => n.tagName === "a");
  assert.equal(a.properties.href, "/base/notes/x#def-a");
  assert.ok(!JSON.stringify(t.children[1]).includes("data-nc-mermaid"));
  // 頁面上的 mermaid 不受影響、模板裡的不佔序號
  assert.equal(t.children[0].data.hProperties["data-nc-mmd-n"], "0");
});

check("MMD_TOKENS 引用的 token 都在 workbench.css 的 :root 定義", () => {
  const css = readFileSync(new URL("../../src/styles/workbench.css", import.meta.url), "utf8");
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  for (const tok of new Set(Object.values(MMD_TOKENS))) {
    assert.ok(new RegExp(`${tok}\\s*:`).test(root), `${tok} 不在 :root`);
  }
});

check("mermaid-render.ts 模組頂層不碰 window／document", () => {
  const src = readFileSync(new URL("../../src/lib/mermaid-render.ts", import.meta.url), "utf8");
  // 只看沒有縮排的行（頂層宣告）；函式內一律有縮排
  const top = src.split("\n").filter((l) => /^\S/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l));
  for (const l of top) assert.ok(!/\b(window|document)\b/.test(l), `頂層出現 window／document：${l}`);
});

check("mermaidErrorLine：多行 parse error 取頭尾、截斷、空訊息", () => {
  const msg = "Parse error on line 3:\n...C{超過 3 天？(\n-----------------^\nExpecting 'SQE', got 'PS'";
  assert.equal(mermaidErrorLine(msg), "第 3 行無法解析（遇到 'PS'）");
  assert.equal(mermaidErrorLine("Parse error on line 7:\nfoo"), "第 7 行無法解析");
  assert.equal(mermaidErrorLine("Lexical error:\nUnrecognized text"), "Lexical error: Unrecognized text");
  assert.equal(mermaidErrorLine("No diagram type detected matching given configuration for text: foo"), "No diagram type detected matching given configuration for text: foo");
  assert.equal(mermaidErrorLine(""), "無法解析");
  const long = mermaidErrorLine("x".repeat(500));
  assert.equal(long.length, MMD_ERR_MAX);
  assert.ok(long.endsWith("…"));
});

if (failed) {
  console.error(`\n${failed} 項失敗`);
  process.exit(1);
}
