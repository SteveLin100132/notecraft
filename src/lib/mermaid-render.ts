// 筆記內文 mermaid 圍欄的瀏覽器端渲染（docs/notecraft-mermaid.md §5–§7；Task 162）。
//
// build 期由 remark-notecraft-codeblock.ts 輸出 `figure[data-nc-mermaid]`（外框＋骨架＋隱藏的備援程式碼塊），
// 這裡負責：捲到附近才 lazy 載入 mermaid → 畫進 `.nc-mmd__stage` → 成功後交給呼叫端掛放大檢視；失敗退回程式碼塊。
// app 的筆記頁與官網 site/src/lib/nc-enhance.ts 共用本檔。
//
// 規則：
// - 模組頂層不碰 window／document（SSR 安全；scripts/checks/mermaid-codeblock.mjs 以文字檢查斷言）
// - 頁面上沒有 mermaid 就不 import 任何東西；mermaid 只在函式內以 import() 載入，Vite 拆成獨立 chunk
// - 本檔不 import `@/…`（官網沒有這個 alias）：放大檢視由呼叫端以 `mountZoom` 注入（app 用 mermaid-zoom.ts）

type MermaidApi = typeof import("mermaid").default;

/** mermaid themeVariables → `--wb-*` token（§6）。值在初始化時由 computed style 讀出（mermaid 要實際色值，不能寫 var()） */
export const MMD_TOKENS: Record<string, string> = {
  background: "--wb-panel",
  mainBkg: "--wb-dv-blue-softer",
  primaryColor: "--wb-dv-blue-softer",
  primaryBorderColor: "--wb-blue-l",
  primaryTextColor: "--wb-ink",
  nodeBorder: "--wb-blue-l",
  secondaryColor: "--wb-bg",
  secondaryBorderColor: "--wb-line",
  secondaryTextColor: "--wb-ink-2",
  tertiaryColor: "--wb-panel",
  tertiaryBorderColor: "--wb-line",
  tertiaryTextColor: "--wb-ink-2",
  clusterBkg: "--wb-bg",
  clusterBorder: "--wb-line",
  lineColor: "--wb-ink-3",
  textColor: "--wb-ink",
  titleColor: "--wb-ink",
  edgeLabelBackground: "--wb-panel",
  noteBkgColor: "--wb-dv-gold-soft",
  noteBorderColor: "--wb-gold",
  noteTextColor: "--wb-ink",
  actorBkg: "--wb-dv-blue-softer",
  actorBorder: "--wb-blue-l",
  actorTextColor: "--wb-ink",
  actorLineColor: "--wb-ink-3",
  signalColor: "--wb-ink-3",
  signalTextColor: "--wb-ink",
  labelBoxBkgColor: "--wb-bg",
  labelBoxBorderColor: "--wb-line",
  labelTextColor: "--wb-ink",
  sectionBkgColor: "--wb-dv-blue-softer",
  altSectionBkgColor: "--wb-panel",
  taskBkgColor: "--wb-dv-blue-soft",
  taskBorderColor: "--wb-blue-l",
  taskTextColor: "--wb-ink",
  activeTaskBkgColor: "--wb-dv-gold-soft",
  activeTaskBorderColor: "--wb-gold",
  doneTaskBkgColor: "--wb-bg",
  doneTaskBorderColor: "--wb-line",
  critBkgColor: "--wb-a-danger-12",
  critBorderColor: "--wb-danger",
  todayLineColor: "--wb-gold",
  gridColor: "--wb-line",
  errorBkgColor: "--wb-panel",
  errorTextColor: "--wb-danger-ink",
};

/** 錯誤訊息的最大長度（§7.1）；完整訊息放 title */
export const MMD_ERR_MAX = 160;

/**
 * mermaid 的 parse error 是多行（「Parse error on line 3:」＋程式碼片段＋^ 指示＋「Expecting …, got 'X'」），
 * 整理成一行中文，截到 MMD_ERR_MAX。純函式，check 會斷言。
 */
export function mermaidErrorLine(message: string): string {
  const lines = String(message || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^[-\s^.]*\^?$/.test(l));
  if (!lines.length) return "無法解析";
  const first = lines[0];
  const last = lines[lines.length - 1];
  // 「Parse error on line 3:」＋「Expecting 'A', 'B', …, got 'PS'」→「第 3 行無法解析（遇到 'PS'）」：期望的 token 清單很長、對作者沒有幫助
  const line = /^Parse error on line (\d+)/i.exec(first)?.[1];
  const got = /\bgot '([^']*)'/.exec(last)?.[1];
  let out: string;
  if (line) out = got ? `第 ${line} 行無法解析（遇到 '${got}'）` : `第 ${line} 行無法解析`;
  else out = first === last || !/:$/.test(first) ? first : `${first} ${last}`;
  return out.length > MMD_ERR_MAX ? `${out.slice(0, MMD_ERR_MAX - 1)}…` : out;
}

export interface MermaidZoomProps {
  /** PNG 檔名：`<slug>-mermaid-<n>` */
  id: string;
  /** 圖種（flowchart、sequenceDiagram…），可能為空 */
  type?: string;
  caption?: string;
}

export interface EnhanceMermaidOptions {
  /** IntersectionObserver 的捲動容器；app 是 #nc-scroll，官網是 null（視窗） */
  root?: Element | null;
  /** PNG 檔名前綴（筆記 slug）；沒有就用 "note" */
  slug?: string;
  /** 渲染成功後掛放大檢視；回傳卸載函式。不給就不掛（官網，Q8） */
  mountZoom?: (slot: HTMLElement, props: MermaidZoomProps) => Promise<() => void>;
}

let mermaidP: Promise<MermaidApi> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

function readTheme(el: Element): Record<string, string> {
  const cs = getComputedStyle(el);
  const vars: Record<string, string> = {};
  for (const [k, tok] of Object.entries(MMD_TOKENS)) {
    const v = cs.getPropertyValue(tok).trim();
    if (v) vars[k] = v; // 讀不到的 token 不傳（空字串會讓 mermaid 的色彩計算出錯）
  }
  const font = cs.getPropertyValue("--font-sans").trim();
  if (font) vars.fontFamily = font;
  return vars;
}

function loadMermaid(themeFrom: Element): Promise<MermaidApi> {
  if (!mermaidP) {
    mermaidP = (async () => {
      // 中文字型沒載完，mermaid 量出來的文字寬度會錯、文字被裁
      try {
        await document.fonts?.ready;
      } catch {
        /* 不支援就略過 */
      }
      const { default: mermaid } = await import("mermaid");
      const themeVariables = readTheme(themeFrom);
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        themeVariables,
        fontFamily: themeVariables.fontFamily,
        // Q7：SVG 文字（放大、匯出 PNG 都穩定）；需要換行就在標籤寫 <br>
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });
      return mermaid;
    })();
    mermaidP.catch(() => {
      mermaidP = null; // chunk 載入失敗時下次重試
    });
  }
  return mermaidP;
}

/** mermaid.render 不保證可並行：一次只畫一張 */
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const p = queue.then(job, job);
  queue = p.catch(() => undefined);
  return p;
}

function sourceOf(fig: Element): string {
  return fig.querySelector<HTMLElement>(".nc-cb .nc-cb__copy")?.getAttribute("data-code") ?? "";
}

async function renderOne(fig: HTMLElement, opts: EnhanceMermaidOptions, unmounts: (() => void)[], alive: () => boolean): Promise<void> {
  const stage = fig.querySelector<HTMLElement>(".nc-mmd__stage");
  if (!stage) return;
  const src = sourceOf(fig);
  const n = fig.getAttribute("data-nc-mmd-n") ?? "0";
  const renderId = `nc-mmd-svg-${++seq}`;
  try {
    const mermaid = await loadMermaid(fig);
    // 以 stage 當暫存容器：gantt 等依「容器寬度」排版的圖才會照內文欄寬畫，不會畫成視窗寬再縮小
    const { svg, bindFunctions } = await mermaid.render(renderId, src, stage);
    if (!alive() || !fig.isConnected) return;
    stage.innerHTML = svg;
    bindFunctions?.(stage);
    stage.removeAttribute("aria-busy");
    const svgEl = stage.querySelector("svg");
    if (svgEl) {
      svgEl.setAttribute("role", "img");
      const cap = fig.querySelector("figcaption")?.textContent?.trim();
      svgEl.setAttribute("aria-label", cap || `Mermaid 圖：${fig.querySelector(".nc-viz__ty")?.textContent?.replace(/^·\s*/, "") || "diagram"}`);
    }
    fig.setAttribute("data-state", "ok");

    const slot = fig.querySelector<HTMLElement>("[data-nc-mmd-zoom]");
    if (opts.mountZoom && slot) {
      const slug = (opts.slug || "note").replace(/[\\/]+/g, "-");
      const type = fig.querySelector(".nc-viz__ty")?.textContent?.replace(/^·\s*/, "").trim() || undefined;
      const caption = fig.querySelector("figcaption")?.textContent?.trim() || undefined;
      const off = await opts.mountZoom(slot, { id: `${slug}-mermaid-${n}`, type, caption });
      if (alive()) unmounts.push(off);
      else off();
    }
  } catch (err) {
    // mermaid 失敗時會在 body 留下暫存的容器（d<id>）與錯誤 SVG（<id>）
    document.getElementById(`d${renderId}`)?.remove();
    document.getElementById(renderId)?.remove();
    if (!alive() || !fig.isConnected) return;
    const msg = err instanceof Error ? err.message : String(err);
    const errEl = fig.querySelector<HTMLElement>(".nc-mmd__err");
    if (errEl) {
      errEl.textContent = `Mermaid 語法錯誤：${mermaidErrorLine(msg)}`;
      errEl.hidden = false;
    }
    stage.hidden = true;
    stage.removeAttribute("aria-busy");
    const fb = fig.querySelector<HTMLElement>(".nc-cb");
    if (fb) fb.hidden = false;
    fig.setAttribute("data-state", "error");
    console.warn(`[mermaid] nc-mmd-${n} 渲染失敗：${msg}`);
  }
}

/**
 * 收集範圍內尚未處理的 mermaid 圖，捲到附近才排進佇列渲染。回傳清除函式（斷開 observer、卸載放大檢視）。
 * 隱藏容器（code-group 未選中的分頁、收合的 details）不會觸發 IntersectionObserver，顯示時才畫。
 */
export function enhanceMermaid(scope: ParentNode, opts: EnhanceMermaidOptions = {}): () => void {
  const figs = Array.from(scope.querySelectorAll<HTMLElement>("figure[data-nc-mermaid]:not([data-state])"));
  if (!figs.length) return () => {};
  let live = true;
  const alive = () => live;
  const unmounts: (() => void)[] = [];

  const offs: (() => void)[] = [];
  const start = (fig: HTMLElement) => {
    if (fig.hasAttribute("data-state")) return;
    // 收合中的外框（docs/notecraft-viz-frame.md §4.5）不畫，等 viz-fold.ts 展開時派發 nc-viz-toggle 再畫
    if (fig.querySelector(":scope > .nc-viz__h .nc-viz__fold")?.getAttribute("aria-expanded") === "false") {
      const onToggle = (e: Event) => {
        if (e.target !== fig || !(e as CustomEvent<{ open: boolean }>).detail?.open) return;
        fig.removeEventListener("nc-viz-toggle", onToggle);
        if (live) start(fig);
      };
      fig.addEventListener("nc-viz-toggle", onToggle);
      offs.push(() => fig.removeEventListener("nc-viz-toggle", onToggle));
      return;
    }
    fig.setAttribute("data-state", "loading");
    void enqueue(() => renderOne(fig, opts, unmounts, alive));
  };

  if (typeof IntersectionObserver === "undefined") {
    figs.forEach(start);
    return () => {
      live = false;
      offs.splice(0).forEach((f) => f());
      unmounts.splice(0).forEach((f) => f());
    };
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        start(e.target as HTMLElement);
      }
    },
    { root: opts.root ?? null, rootMargin: "600px 0px" },
  );
  figs.forEach((f) => io.observe(f));
  return () => {
    live = false;
    io.disconnect();
    offs.splice(0).forEach((f) => f());
    unmounts.splice(0).forEach((f) => f());
  };
}
