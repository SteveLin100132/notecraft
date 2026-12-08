/**
 * NoteCraft 自訂 remark transform — 把 MDX 圍欄程式碼（mdast `code` 節點）渲染成
 * 設計定稿（design_handoff_mdx_codeblock）的「白底程式碼塊」DOM：
 *   外框 → 標題列（語言標籤 + 複製鈕）→ 固定行號欄 + 可橫捲程式碼 + 整行高亮。
 *
 * 採 build-time 自寫 tokenizer，於建構階段產出靜態 HTML，無客戶端高亮 JS。色彩全部走
 * design-system CSS class → token（見 global.css 的 .nc-cb*），不硬編色碼。
 *
 * **tokenizer 本身住在 `code-tokenize.ts`**（Task 38 抽出）—— 它只吐中性的 `CodePart[]`，
 * 本檔負責映射成 hast；deck 的 `<Code>` 原子共用同一支、映射成 JSX。語法規則因此只有一份。
 *
 * 圍欄 meta 支援整行高亮：```ts {2}、```ts {1,3-5}（1-indexed），以及選填檔名 title="path/file"
 * （與語言標籤並存於標題列，可與 {行號} 並用）。
 * 程式碼中的 `(n)!` sentinel 會轉為註解標記（.nc-anno-marker），與 `:::annotate` 容器（見
 * remark-notecraft-directives 的 buildAnnotate）配對互動。
 *
 * 須掛在 remark-directive / remark-notecraft-directives 之後：buildAnnotate 需在 code 仍為原始
 * `code` 節點時讀取其值；本 transform 再把 code 節點改寫為自訂 DOM。
 */

import { parseHighlights, tokenizeLine as tokenizeLineParts } from "./code-tokenize.ts";
import { VIZ_FOLD_HINT, vizSummary } from "./viz-frame.ts";

// ── hast 最小型別與工具 ──
interface HastText {
  type: "text";
  value: string;
}
interface HastElement {
  type: "element";
  tagName: string;
  properties: Record<string, unknown>;
  children: HastNode[];
}
type HastNode = HastText | HastElement;

function h(tagName: string, properties: Record<string, unknown>, children: HastNode[] = []): HastElement {
  return { type: "element", tagName, properties, children };
}
function t(value: string): HastText {
  return { type: "text", value };
}

// mdast（鬆散）
interface MdNode {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown>; hChildren?: HastNode[] };
}

// ── icons（Lucide 風格，移植自 prototype/icons.jsx）──
type IconPart = string | { rect: Record<string, number> };
function icon(parts: IconPart[], size: number, strokeWidth: number, extraClass: string): HastElement {
  const children = parts.map((p) =>
    typeof p === "string"
      ? h("path", { d: p }, [])
      : h("rect", { ...p.rect }, []),
  );
  return h(
    "svg",
    {
      className: ["nc-cb__ico", extraClass],
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": strokeWidth,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    },
    children,
  );
}
const copyIcon = () =>
  icon([{ rect: { x: 9, y: 9, width: 11, height: 11, rx: 2 } }, "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"], 14, 1.9, "nc-cb__ico--copy");
const checkIcon = () => icon(["M20 6 9 17l-5-5"], 14, 2.6, "nc-cb__ico--check");

// ── CodePart[] → hast 映射（tokenizer 規則見 code-tokenize.ts）──

function tok(text: string, cat: string): HastElement {
  return h("span", { className: ["nc-cb__t", `nc-cb__t--${cat}`] }, [t(text)]);
}

// 註解標記前面補上該語言的行尾註解符號（note-page §5.4）：讓 `(1)!` 看起來是一則註解，而不是程式碼的一部分。
// 標記之前已經有註解 token（作者自己寫了 `// (1)!`）就不重複；不知道註解符號的語言（json、text…）不補
const LINE_COMMENT: Record<string, string> = {
  js: "//", jsx: "//", ts: "//", tsx: "//", mjs: "//", cjs: "//", javascript: "//", typescript: "//",
  java: "//", kotlin: "//", swift: "//", go: "//", rust: "//", rs: "//", c: "//", cpp: "//", cs: "//", csharp: "//",
  php: "//", scss: "//", less: "//", dart: "//", scala: "//", groovy: "//", jsonc: "//", astro: "//",
  sh: "#", bash: "#", zsh: "#", shell: "#", console: "#", powershell: "#", ps1: "#", py: "#", python: "#",
  rb: "#", ruby: "#", yaml: "#", yml: "#", toml: "#", ini: "#", dockerfile: "#", docker: "#", r: "#", perl: "#", makefile: "#",
  sql: "--", lua: "--", haskell: "--", hs: "--",
};

function tokenizeLine(line: string, lang = ""): HastNode[] {
  const parts = tokenizeLineParts(line);
  const prefix = LINE_COMMENT[lang.toLowerCase()];
  const out: HastNode[] = [];
  let sawComment = false;
  parts.forEach((p, i) => {
    if (p.kind === "tok") {
      if (p.cat === "comment") sawComment = true;
      out.push(tok(p.text, p.cat));
    } else if (p.kind === "space") {
      out.push(t(p.text));
    } else {
      if (!sawComment && prefix) {
        const prev = parts[i - 1];
        const needSpace = i > 0 && !(prev?.kind === "space" && /\s$/.test(prev.text));
        out.push(tok(`${needSpace ? " " : ""}${prefix} `, "comment"));
        sawComment = true;
      }
      out.push(markerSpan(p.n));
    }
  });
  return out;
}

/** diff 區塊：```diff 或 meta 帶 `diff`（例：```ts diff）。每行第一個字元 + / - / 空白決定類型 */
function diffKind(line: string): "add" | "del" | "" {
  return line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "";
}

// 複製鈕要給出「可直接執行」的原始碼，故把 `(n)!` sentinel（連同其前方空白）剔除；
// 否則貼進終端機會多出 `(1)!`，且無法用 `\` 換行的長指令標註參數（註解不能放在續行內）。
const ANNO_SENTINEL_RE = /[ \t]*\(\d+\)!/g;

// ── annotation 標記：`(n)!` sentinel → 可互動的註解標記節點 ──
function markerSpan(n: string): HastElement {
  return h(
    "span",
    {
      className: ["nc-anno-marker"],
      "data-anno": n,
      role: "button",
      tabindex: "0",
      "aria-label": `註解 ${n}`,
    },
    [t(n)],
  );
}
// ── 圍欄 meta 的檔名標題：title="src/lib/auth.ts"（單雙引號或不含空白的裸值）──
function parseTitle(meta: string | null | undefined): string {
  const m = /\btitle=(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(meta || "");
  if (!m) return "";
  return (m[1] ?? m[2] ?? m[3] ?? "").trim();
}

/**
 * mermaid 圍欄 meta 的預設收合旗標（docs/notecraft-viz-frame.md §9）：```mermaid collapsed title="…"。
 * 引號裡的字不算；`collapsed=true` 也接受，`collapsed=false` 視同沒寫。
 */
export function parseCollapsed(meta: string | null | undefined): boolean {
  const bare = (meta || "").replace(/"[^"]*"|'[^']*'/g, " ");
  const m = /(?:^|\s)collapsed(?:=(\S*))?(?=\s|$)/.exec(bare);
  if (!m) return false;
  return m[1] === undefined || m[1] === "" || m[1] === "true";
}

// 圍欄 meta 的整行高亮（`{2}`、`{1,3-5}`）解析在 code-tokenize.ts，與 deck 共用同一套語意。

function buildCodeBlock(node: MdNode): void {
  const raw = String(node.value ?? "");
  const rawLang = (node.lang || "").trim();
  const isDiff = rawLang.toLowerCase() === "diff" || /(^|\s)diff(\s|$)/.test(node.meta || "");
  // diff 的內容語言：```ts diff 取 ts；```diff 可用 lang=ts 指定
  const lang = rawLang.toLowerCase() === "diff" ? (/\blang=(\S+)/.exec(node.meta || "")?.[1] ?? "") : rawLang;
  const allLines = raw.split("\n");
  const kinds = allLines.map((ln) => (isDiff ? diffKind(ln) : ""));
  const lines = isDiff ? allLines.map((ln) => (/^[+\- ]/.test(ln) ? ln.slice(1) : ln)) : allLines;
  const label = (isDiff && !lang ? "diff" : lang || "text").toUpperCase();
  const title = parseTitle(node.meta);
  const hl = parseHighlights(node.meta);
  const copyText = (isDiff ? lines.join("\n") : raw).replace(ANNO_SENTINEL_RE, "");

  // 標題列（note-page §5.3）：檔名 → 語言 → 複製。經典主題以 CSS order 把語言移到最前面
  const headerLeft: HastNode[] = [];
  if (title) headerLeft.push(h("span", { className: ["nc-cb__file"] }, [t(title)]));
  headerLeft.push(h("span", { className: ["nc-cb__lang"] }, [h("span", { className: ["nc-cb__lang-text"] }, [t(label)])]));
  const header = h("div", { className: ["nc-cb__header"] }, [
    ...headerLeft,
    h(
      "button",
      {
        type: "button",
        className: ["nc-cb__copy"],
        "data-code": copyText,
        "aria-label": "複製程式碼",
      },
      [
        copyIcon(),
        checkIcon(),
        h("span", { className: ["nc-cb__copy-label"], "data-copy": "複製", "data-copied": "已複製" }, [t("複製")]),
      ],
    ),
  ]);

  // 行號欄
  const rowClass = (base: string, i: number) => [base, ...(hl.has(i + 1) ? ["is-hl"] : []), ...(kinds[i] ? [`is-${kinds[i]}`] : [])];
  const gutter = h(
    "div",
    { className: ["nc-cb__gutter"], "aria-hidden": "true" },
    lines.map((_, i) =>
      h("div", { className: rowClass("nc-cb__ln", i) }, [
        t(isDiff ? (kinds[i] === "add" ? "+" : kinds[i] === "del" ? "−" : "\u00a0") : String(i + 1)),
      ]),
    ),
  );

  // 程式碼欄
  const code = h(
    "code",
    { className: ["nc-cb__code"] },
    lines.map((ln, i) =>
      h("div", { className: rowClass("nc-cb__line", i) }, tokenizeLine(ln, lang)),
    ),
  );
  const pre = h("pre", { className: ["nc-cb__pre"] }, [code]);

  const body = h("div", { className: ["nc-cb__body"] }, [gutter, pre]);

  // 改 type 為未知節點，避免 mdast-util-to-hast 內建的 `code` handler 仍包一層 <pre>；
  // 未知 type + data.hName/hChildren → to-hast 直接以 data 建構元素（同 directive 機制）。
  node.type = "ncCodeBlock";
  node.data = node.data || {};
  node.data.hName = "div";
  node.data.hProperties = { className: isDiff ? ["nc-cb", "nc-cb--diff"] : ["nc-cb"], "data-lang": isDiff ? "diff" : lang || "text" };
  node.data.hChildren = [header, body];
}

// ── mermaid（docs/notecraft-mermaid.md §4）──
// build 期只輸出 .nc-viz 外框＋骨架＋隱藏的備援程式碼塊；圖由瀏覽器端的 src/lib/mermaid-render.ts 畫。

/** 圖種：第一個非空、非 `%%` 開頭的行的第一個字（flowchart、graph、sequenceDiagram…）；取不到回傳空字串 */
export function mermaidKind(src: string): string {
  for (const raw of src.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    return /^[A-Za-z][\w-]*/.exec(line)?.[0] ?? "";
  }
  return "";
}

/**
 * 骨架預留高度（px）：依「原始碼行數 × 圖種係數」估算，夾在上下限之間（§5.4）。
 * 係數是 Task 162 以範例圖在內文欄寬實測校正的：橫向流程圖每行最矮、時序圖與狀態圖每行最高。
 * 估得準，骨架換成圖時版面幾乎不跳（捲動還原在圖畫好之前就做完了）。
 */
export const MMD_H_MIN = 160;
export const MMD_H_MAX = 520;
export const MMD_H_PER_LINE: Record<string, number> = {
  "flowchart-lr": 28,
  flowchart: 48,
  sequenceDiagram: 50,
  classDiagram: 44,
  stateDiagram: 72,
  "stateDiagram-v2": 72,
  erDiagram: 44,
  gantt: 22,
  pie: 40,
  "": 36,
};
/** 圖種＋方向 → 係數的鍵（flowchart／graph 的 LR、RL 視為橫向） */
function heightKey(src: string): string {
  const kind = mermaidKind(src);
  if (kind === "flowchart" || kind === "graph") {
    const head = src.split("\n").find((l) => l.trim() && !l.trim().startsWith("%%")) ?? "";
    return /\b(LR|RL)\b/.test(head) ? "flowchart-lr" : "flowchart";
  }
  return kind in MMD_H_PER_LINE ? kind : "";
}
export function mermaidHeight(src: string): number {
  const lines = src.split("\n").filter((l) => l.trim() && !l.trim().startsWith("%%")).length;
  const per = MMD_H_PER_LINE[heightKey(src)];
  return Math.round(Math.min(MMD_H_MAX, Math.max(MMD_H_MIN, lines * per)));
}

// lucide「workflow」（與 VizZoom 的 icon="diagram" 同一個圖示）
const workflowIcon = (): HastElement =>
  h(
    "svg",
    {
      width: 13,
      height: 13,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    },
    [
      h("rect", { width: 8, height: 8, x: 3, y: 3, rx: 2 }),
      h("path", { d: "M7 11v4a2 2 0 0 0 2 2h4" }),
      h("rect", { width: 8, height: 8, x: 13, y: 13, rx: 2 }),
    ],
  );
const chevronIcon = (): HastElement =>
  h(
    "svg",
    {
      width: 12,
      height: 12,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2.2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    },
    [h("path", { d: "m9 6 6 6-6 6" })],
  );
const boxIcon = (): HastElement =>
  h(
    "svg",
    {
      width: 14,
      height: 14,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      className: ["nc-inc-ph-ic"],
    },
    ["M21 8 12 3 3 8v8l9 5 9-5Z", "m3 8 9 5 9-5", "M12 13v8"].map((d) => h("path", { d })),
  );

interface WalkCtx {
  /** 同一份文件第 n 個 mermaid（0 起算）；transformer 每次執行重新計數 */
  n: number;
}

/** 預覽卡模板（defs 核心的 [data-nc-def-templates]）裡的 mermaid：輸出與元件相同的佔位，連到原文（§8） */
function buildMermaidPlaceholder(node: MdNode, href: string): void {
  node.type = "ncCodeBlock";
  node.data = node.data || {};
  node.data.hName = "div";
  node.data.hProperties = { className: ["nc-inc-ph"] };
  node.data.hChildren = [
    boxIcon(),
    h("span", { className: ["nc-inc-ph-t"] }, [t("此處有 Mermaid 圖，請至原文檢視")]),
    ...(href ? [h("a", { className: ["nc-inc-ph-go"], href }, [t("前往原文 ↗")])] : []),
  ];
}

function buildMermaid(node: MdNode, ctx: WalkCtx): void {
  const src = String(node.value ?? "");
  const kind = mermaidKind(src);
  const title = parseTitle(node.meta);
  const collapsed = parseCollapsed(node.meta);
  const n = ctx.n++;
  const bodyId = `ncv-mmd-${n}`;

  // 備援程式碼塊：既有的 .nc-cb（行號＋複製鈕），語法錯誤時才顯示（§7）
  const fallback: MdNode = { type: "code", lang: "mermaid", meta: null, value: src };
  buildCodeBlock(fallback);
  const fbProps = { ...(fallback.data?.hProperties ?? {}), hidden: true };
  const fallbackEl = h("div", fbProps, fallback.data?.hChildren ?? []);

  // 收合鈕（docs/notecraft-viz-frame.md §4.1）：與 GeneratedFrame 同一組 DOM，事件由 lib/viz-fold.ts 委派
  const header = h("div", { className: ["nc-viz__h"] }, [
    h(
      "button",
      { type: "button", className: ["nc-viz__fold"], "aria-expanded": collapsed ? "false" : "true", "aria-controls": bodyId, title: "收合／展開" },
      [
        h("span", { className: ["nc-viz__cv"], "aria-hidden": "true" }, [chevronIcon()]),
        h("span", { className: ["nc-viz__k"] }, [
          h("span", { className: ["nc-viz__ic"] }, [workflowIcon()]),
          t(" Mermaid"),
          ...(kind ? [t(" "), h("span", { className: ["nc-viz__ty"] }, [t(`· ${kind}`)])] : []),
        ]),
      ],
    ),
    // 同時帶 nc-cb__copy：沿用筆記頁與官網既有的複製鈕處理（data-code、標籤的 data-copy／data-copied）
    h(
      "button",
      { type: "button", className: ["nc-viz__btn", "nc-cb__copy", "nc-mmd__copy"], "data-code": src, "aria-label": "複製 Mermaid 原始碼" },
      [
        copyIcon(),
        checkIcon(),
        h("span", { className: ["nc-cb__copy-label"], "data-copy": "複製原始碼", "data-copied": "已複製" }, [t("複製原始碼")]),
      ],
    ),
    h("span", { className: ["nc-mmd__zoom"], "data-nc-mmd-zoom": "" }),
  ]);

  const body = h("div", { className: ["nc-viz__b"], id: bodyId, ...(collapsed ? { inert: true } : {}) }, [
    h("div", { className: ["nc-viz__bi"] }, [
      h("div", { "data-nc-viz-body": "" }, [
        h("div", { className: ["nc-mmd__stage"], style: `--mmd-h: ${mermaidHeight(src)}px`, "aria-busy": "true" }),
        h("p", { className: ["nc-mmd__err"], role: "alert", hidden: true }),
        fallbackEl,
      ]),
    ]),
  ]);
  const summary = h("div", { className: ["nc-viz__sum"] }, [t(vizSummary(title) ?? VIZ_FOLD_HINT)]);

  node.type = "ncCodeBlock";
  node.data = node.data || {};
  node.data.hName = "figure";
  node.data.hProperties = {
    className: ["nc-viz", "nc-mmd"],
    "data-nc-mermaid": "",
    "data-nc-mmd-n": String(n),
    "data-pagefind-ignore": "",
    ...(collapsed ? { "data-nc-fold": "" } : {}),
  };
  node.data.hChildren = [header, summary, body, ...(title ? [h("figcaption", { className: ["nc-viz__c"] }, [t(title)])] : [])];
}

const isMermaid = (node: MdNode) => (node.lang || "").trim().toLowerCase() === "mermaid";

export default function remarkNotecraftCodeblock() {
  return (tree: MdNode) => {
    const ctx: WalkCtx = { n: 0 };
    // inTemplates：在預覽卡模板容器裡；href：最近一層模板節點的 data-href（已是 withBase 過的值）
    const walk = (parent: MdNode, inTemplates: boolean, href: string): void => {
      const children = parent.children;
      if (!children) return;
      for (const child of children) {
        if (child.type === "code") {
          if (isMermaid(child)) {
            if (inTemplates) buildMermaidPlaceholder(child, href);
            else buildMermaid(child, ctx);
          } else buildCodeBlock(child);
          continue;
        }
        const props = child.data?.hProperties;
        const nextIn = inTemplates || (!!props && "data-nc-def-templates" in props);
        const ownHref = props && typeof props["data-href"] === "string" ? (props["data-href"] as string) : "";
        walk(child, nextIn, ownHref || href);
      }
    };
    walk(tree, false, "");
  };
}
