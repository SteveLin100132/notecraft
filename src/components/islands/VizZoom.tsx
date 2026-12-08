// 視覺化外框的「放大檢視」—— 標題列的觸發鈕＋蓋住主區的放大層。
//
// 規格：docs/notecraft-viz-frame.md §5–§7（取代舊的 design_handoff_viz_zoom 全螢幕畫布）。
//
// 兩種模式（§5.1）：
//   - 適合寬度（預設）：外框 <figure> 本身加 .nc-vz，改成 position: fixed 蓋住主區（頁籤列以下），
//     **不搬 DOM**，元件以主區的真實寬度重新排版，state、iframe、焦點全部保留
//   - 自由縮放：把 [data-nc-viz-body] 節點搬進 CanvasViewport（skin="workbench"），可拖曳、滾輪縮放；
//     切回適合寬度時節點回到外框裡
// 主區 ≤ 860 時直接進自由縮放（zoomInitialMode，Q11）。
//
// 外觀是工作台的一頁（§6，方案 1「頁面化」）：Header（麵包屑、標題、pill、動作）＋ 40px Toolbar，
// 以 portal 掛在外框最前面的 .nc-vz-chrome，直接用 .wb-hd／.wb-tb／.wb-seg 等既有 class。
//
// 行為約束：
//   - 原位插一塊等高的 .nc-viz-parked（文件高度不變，關閉後捲動位置不動）
//   - #nc-scroll 開著時 overflow: hidden；放大層自己的捲動 overscroll-behavior: contain
//   - Escape 走 lib/wb-escape.ts 的堆疊（ER 內嵌的逐層退會先 preventDefault）；不設 aria-modal、不困住焦點（Q6）
//   - 不改網址、不寫歷史（Q7）
//   - 開關時在 window 派發 nc-vizzoom（detail.open），Toc 據此暫停捲動高亮

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Clipboard, ExternalLink, Hand, Image as ImageIcon, Loader2, Maximize2, Minus, MoreHorizontal, Plus, Scan, StretchHorizontal } from "lucide-react";
import CanvasViewport from "@/components/deck/CanvasViewport";
import type { CanvasViewportHandle } from "@/components/deck/CanvasViewport";
import { pushEscape } from "@/lib/wb-escape";
import { COPY_FAILED_MSG, writeClipboard } from "@/lib/clipboard";
import { zoomInitialMode, zoomRect, zoomTitle } from "@/lib/viz-frame";
import type { Rect, ZoomMode } from "@/lib/viz-frame";

/** 自由縮放的紙張寬度上下限（沿用舊版：窄視窗不比以前糟、超寬螢幕不攤成過長行寬） */
const PAPER_MIN = 880;
const PAPER_MAX = 1600;
/** CanvasViewport 的紙張內距（INSET）—— 紙張左右各一次、fit 的呼吸左右各一次，共四次 */
const CANVAS_INSET = 24;
/** 匯出 PNG 的離屏副本寬度：固定值，同一張圖在任何螢幕匯出結果都一樣 */
const SHOT_W = 1600;
const SHOT_PAD = 24;
/** 開啟動畫（§6.4）：clip-path 由原位矩形展開到主區 */
const OPEN_MS = 220;
const OPEN_FADE_MS = 120;
const EASE = "cubic-bezier(.22,.7,.3,1)"; // = --wb-np-ease（WAAPI 不吃 CSS 變數）

const ncToast = (msg: string, icon: "check" | "x") =>
  window.dispatchEvent(new CustomEvent("nc-toast", { detail: { msg, icon } }));

export interface VizZoomProps {
  /** 標記 id，同時是元件檔名與 PNG 檔名 */
  id: string;
  /** 元件類型的中文標籤（與圖框標題列同一份） */
  kind: string;
  /** @ai-visualize 的 type 欄位 */
  type?: string;
  caption?: string;
  /** 放大檢視的標題（GeneratedFrame／PluginView 的 title）；沒有就退回 caption 第一句（viz-frame.ts 的 zoomTitle） */
  title?: string;
  /** 自由縮放的紙張內容寬度。指定時原樣採用；未指定時依畫布可用寬度計算 */
  natural?: number;
  /** 檔名 pill 的覆寫。預設是 `generated/<id>.tsx`；資料檔傳 .json 路徑、mermaid 傳 "mermaid" */
  codeLabel?: string;
  /** 舊版標題列的 icon 語意；新外觀改用外框自己的類型標籤，保留 prop 讓呼叫端不必改 */
  icon?: "sparkle" | "database" | "diagram";
}

interface Session {
  fig: HTMLElement;
  body: HTMLElement;
  mount: HTMLElement;
  park: HTMLElement;
  bodyWasInert: boolean;
  scrollEl: HTMLElement | null;
  scrollOverflow: string;
  crumbNote: string;
  crumbH2: string;
  kindLabel: string;
  prompt: string | null;
  openHref: string | null;
}

const prefersReduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 主區（#nc-main）扣掉頁籤列：.nc-main-pane 以上的部分就是頁籤列（手機隱藏時高度 0） */
function measureRect(): Rect | null {
  const main = document.getElementById("nc-main") ?? document.querySelector<HTMLElement>(".wb-main");
  if (!main) return null;
  const m = main.getBoundingClientRect();
  const pane = main.querySelector<HTMLElement>(".nc-main-pane")?.getBoundingClientRect();
  const tab = pane ? { top: m.top, left: m.left, width: m.width, height: Math.max(0, pane.top - m.top) } : null;
  return zoomRect({ top: m.top, left: m.left, width: m.width, height: m.height }, tab);
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

export default function VizZoom({ id, kind, caption, title, natural, codeLabel }: VizZoomProps) {
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [ses, setSes] = useState<Session | null>(null);
  const [mode, setMode] = useState<ZoomMode>("fit");
  const [rect, setRect] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pct, setPct] = useState(100);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);

  const titleRef = useRef<HTMLDivElement | null>(null);
  const canvasBox = useRef<HTMLDivElement | null>(null);
  const shot = useRef<HTMLDivElement | null>(null);
  const cv = useRef<CanvasViewportHandle | null>(null);
  const sesRef = useRef<Session | null>(null);
  sesRef.current = ses;

  const heading = zoomTitle({ title, caption, kind, id });
  const fileLabel = codeLabel ?? `generated/${id}.tsx`;

  const close = useCallback(() => {
    if (!sesRef.current) return;
    // 先讓自由縮放把節點還回外框（AdoptedNode 卸載），再由下面的 layout effect 拆外框的放大狀態
    setSes(null);
    setMode("fit");
  }, []);
  const closeRef = useRef(close);
  closeRef.current = close;

  const open = () => {
    if (sesRef.current) return;
    const fig = anchor.current?.closest<HTMLElement>("figure.nc-viz") ?? anchor.current?.closest<HTMLElement>("figure");
    const body = fig?.querySelector<HTMLElement>("[data-nc-viz-body]");
    if (!fig || !body) return; // 找不到內容就不開空的放大層
    const r = measureRect();
    if (!r) return;

    // 原位佔位（§5.3）：與外框等高，文件高度不變
    const from = fig.getBoundingClientRect();
    const park = document.createElement("div");
    park.className = "nc-viz-parked";
    park.setAttribute("data-nc-viz-parked", "");
    park.setAttribute("data-pagefind-ignore", "");
    park.style.height = `${fig.offsetHeight}px`;
    const msg = document.createElement("span");
    msg.textContent = "已在放大檢視開啟";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "wb-btn-ghost";
    back.textContent = "回到這裡";
    back.addEventListener("click", () => closeRef.current());
    park.append(msg, back);
    fig.before(park);

    // 放大層的 Header／Toolbar 掛載點：外框最前面
    const mount = document.createElement("div");
    mount.className = "nc-vz-chrome";
    fig.prepend(mount);

    // 收合中的外框：放大時內容一律可見，關閉後還原 inert
    const bodyWrap = fig.querySelector<HTMLElement>(":scope > .nc-viz__b");
    const bodyWasInert = !!bodyWrap?.inert;
    if (bodyWrap) bodyWrap.inert = false;

    const scrollEl = document.getElementById("nc-scroll");
    const scrollOverflow = scrollEl?.style.overflow ?? "";
    if (scrollEl) scrollEl.style.overflow = "hidden";

    // 麵包屑：筆記標題 › 外框之前最近的 H2（外框裡的不算）› 放大檢視
    const h2s = Array.from(document.querySelectorAll<HTMLElement>(".nc-prose h2")).filter(
      (h) => !h.closest(".nc-viz") && !!(h.compareDocumentPosition(fig) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
    const h2 = h2s[h2s.length - 1];
    const promptNode = fig.querySelector(":scope > .nc-viz__h [data-nc-prompt]");
    let prompt: string | null = null;
    if (promptNode) {
      try {
        prompt = JSON.parse(promptNode.textContent || '""') || null;
      } catch {
        prompt = promptNode.textContent || null;
      }
    }

    fig.classList.add("nc-vz");
    fig.setAttribute("role", "dialog");
    fig.setAttribute("aria-label", `${heading}：放大檢視`);

    setMode(zoomInitialMode(r.width));
    setRect(r);
    setMenu(false);
    setSes({
      fig,
      body,
      mount,
      park,
      bodyWasInert,
      scrollEl,
      scrollOverflow,
      crumbNote: clean(document.getElementById("nc-note-title")?.textContent),
      crumbH2: h2 ? clean(h2.textContent).replace(/^#\s*/, "") : "",
      kindLabel: clean(fig.querySelector(":scope > .nc-viz__h .nc-viz__k")?.textContent) || kind,
      prompt,
      openHref: fig.querySelector<HTMLAnchorElement>(":scope > .nc-viz__h a.nc-viz__open")?.href ?? null,
    });

    // 開啟動畫（§6.4）：從原位矩形展開；reduced-motion 改淡入
    if (prefersReduced()) fig.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_FADE_MS, easing: "ease-out" });
    else
      fig.animate(
        [
          {
            clipPath: `inset(${Math.max(0, from.top - r.top)}px ${Math.max(0, r.left + r.width - from.right)}px ${Math.max(0, r.top + r.height - from.bottom)}px ${Math.max(0, from.left - r.left)}px round 10px)`,
          },
          { clipPath: "inset(0px 0px 0px 0px round 0px)" },
        ],
        { duration: OPEN_MS, easing: EASE },
      );
    window.dispatchEvent(new CustomEvent("nc-vizzoom", { detail: { open: true } }));
  };

  // 收尾：ses 從有變成沒有時還原 DOM（AdoptedNode 的歸還在 mutation 階段，早於這裡）
  const prevSes = useRef<Session | null>(null);
  useLayoutEffect(() => {
    const was = prevSes.current;
    prevSes.current = ses;
    if (!was || ses) return;
    const { fig, mount, park, scrollEl, scrollOverflow, bodyWasInert } = was;
    fig.classList.remove("nc-vz", "is-fit", "is-free");
    fig.removeAttribute("role");
    fig.removeAttribute("aria-label");
    for (const k of ["top", "left", "width", "height", "--nc-vz-h"]) fig.style.removeProperty(k);
    mount.remove();
    park.remove();
    const bodyWrap = fig.querySelector<HTMLElement>(":scope > .nc-viz__b");
    if (bodyWrap) bodyWrap.inert = bodyWasInert;
    if (scrollEl) scrollEl.style.overflow = scrollOverflow;
    anchor.current?.querySelector("button")?.focus({ preventScroll: true });
    window.dispatchEvent(new CustomEvent("nc-vizzoom", { detail: { open: false } }));
  }, [ses]);

  // 卸載時若還開著，也要還原
  useEffect(
    () => () => {
      const s = sesRef.current;
      if (!s) return;
      s.fig.classList.remove("nc-vz", "is-fit", "is-free");
      s.mount.remove();
      s.park.remove();
      if (s.scrollEl) s.scrollEl.style.overflow = s.scrollOverflow;
    },
    [],
  );

  // 位置與模式寫到外框上
  useLayoutEffect(() => {
    if (!ses || !rect) return;
    const { fig } = ses;
    fig.classList.toggle("is-fit", mode === "fit");
    fig.classList.toggle("is-free", mode === "free");
    fig.style.top = `${rect.top}px`;
    fig.style.left = `${rect.left}px`;
    fig.style.width = `${rect.width}px`;
    fig.style.height = `${rect.height}px`;
    fig.style.setProperty("--nc-vz-h", `${rect.height}px`);
  }, [ses, rect, mode]);

  // Escape（§5.5）、主區尺寸變動、開啟時焦點移到標題
  useEffect(() => {
    if (!ses) return;
    const off = pushEscape(close);
    const sync = () => {
      const r = measureRect();
      if (r) setRect(r);
    };
    window.addEventListener("resize", sync);
    const main = document.getElementById("nc-main");
    const ro = typeof ResizeObserver !== "undefined" && main ? new ResizeObserver(sync) : null;
    if (main) ro?.observe(main);
    titleRef.current?.focus({ preventScroll: true });
    return () => {
      off();
      window.removeEventListener("resize", sync);
      ro?.disconnect();
    };
  }, [ses, close]);

  // 自由縮放的畫布尺寸
  useEffect(() => {
    if (!ses || mode !== "free") {
      setArea(null);
      return;
    }
    const el = canvasBox.current;
    if (!el) return;
    const sync = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [ses, mode]);

  // 「⋯」選單：點外面收起
  useEffect(() => {
    if (!menu) return;
    const off = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(".nc-vz-more")) setMenu(false);
    };
    window.addEventListener("pointerdown", off);
    return () => window.removeEventListener("pointerdown", off);
  }, [menu]);

  // content 的 element identity 必須跨 re-render 穩定：CanvasViewport 依它重新 fit
  const content = useMemo(() => (ses && mode === "free" ? <AdoptedNode node={ses.body} /> : null), [ses, mode]);
  const paperW = natural ?? (area ? Math.min(PAPER_MAX, Math.max(PAPER_MIN, area.w - CANVAS_INSET * 4)) : PAPER_MIN);

  // PNG 匯出：離屏乾淨副本、固定 1600 寬、白底，與模式無關（§7.2）
  const exportPng = async () => {
    const host = shot.current;
    if (busy || !ses || !host) return;
    setBusy(true);
    setMenu(false);
    try {
      const { toPng } = await import("html-to-image");
      host.replaceChildren(ses.body.cloneNode(true));
      const url = await toPng(host, { pixelRatio: 2, backgroundColor: "#ffffff" });
      const a = document.createElement("a");
      a.href = url;
      a.download = `${id}.png`;
      a.click();
      ncToast("已匯出 PNG", "check");
    } catch {
      ncToast("PNG 匯出失敗，請稍後再試", "x");
    } finally {
      host.replaceChildren();
      setBusy(false);
    }
  };

  const copyPrompt = () => {
    setMenu(false);
    if (!ses?.prompt) return;
    void writeClipboard(ses.prompt).then((ok) => ncToast(ok ? "已複製提示詞" : COPY_FAILED_MSG, ok ? "check" : "x"));
  };

  const chrome = ses && (
    <>
      <div className="wb-hd nc-vz-hd">
        <div className="wb-hd-top">
          <div className="nc-vz-hd-l">
            <div className="wb-crumb">
              {ses.crumbNote && <span>{ses.crumbNote} › </span>}
              {ses.crumbH2 && <span>{ses.crumbH2} › </span>}
              <span>放大檢視</span>
            </div>
            <div className="wb-hd-title-row">
              <div className="wb-hd-title" role="heading" aria-level={2} tabIndex={-1} ref={titleRef}>
                {heading}
              </div>
              <span className="wb-pill nc-vz-sec">{ses.kindLabel}</span>
              <span className="wb-pill muted nc-vz-sec nc-vz-file">{fileLabel}</span>
            </div>
          </div>
          <div className="wb-hd-actions">
            <button type="button" className="wb-btn-ghost nc-vz-sec" onClick={exportPng} disabled={busy} title="匯出 PNG（1600 寬、白底）">
              {busy ? <Loader2 size={14} className="nc-vz-spin" /> : <ImageIcon size={14} />}
              {busy ? "匯出中…" : "匯出 PNG"}
            </button>
            {ses.prompt && (
              <button type="button" className="wb-btn-ghost nc-vz-sec" onClick={copyPrompt} title="複製生成此元件的提示詞">
                <Clipboard size={14} />
                複製提示詞
              </button>
            )}
            {ses.openHref && (
              <a className="wb-btn-ghost nc-vz-sec" href={ses.openHref}>
                <ExternalLink size={14} />
                開啟檢視頁
              </a>
            )}
            <span className="nc-vz-more">
              <button type="button" className="wb-btn-ghost" aria-label="更多動作" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((v) => !v)}>
                <MoreHorizontal size={16} />
              </button>
              {menu && (
                <div className="wb-menu" role="menu">
                  <button type="button" role="menuitem" className="wb-menu-item" onClick={exportPng} disabled={busy}>
                    <ImageIcon size={14} />
                    匯出 PNG
                  </button>
                  {ses.prompt && (
                    <button type="button" role="menuitem" className="wb-menu-item" onClick={copyPrompt}>
                      <Clipboard size={14} />
                      複製提示詞
                    </button>
                  )}
                  {ses.openHref && (
                    <a role="menuitem" className="wb-menu-item" href={ses.openHref}>
                      <ExternalLink size={14} />
                      開啟檢視頁
                    </a>
                  )}
                </div>
              )}
            </span>
            <button type="button" className="wb-btn-solid" onClick={close} title="回到本文（Esc）">
              <ArrowLeft size={14} />
              回到本文
              <kbd className="nc-vz-kbd">Esc</kbd>
            </button>
          </div>
        </div>
      </div>
      <div className="wb-tb nc-vz-tb" role="toolbar" aria-label="放大檢視">
        <div className="wb-tb-group" role="group" aria-label="檢視">
          <span className="wb-tb-lbl">檢視</span>
          <button type="button" className={`wb-seg${mode === "fit" ? " on" : ""}`} aria-pressed={mode === "fit"} onClick={() => setMode("fit")}>
            <StretchHorizontal size={13} />
            適合寬度
          </button>
          <button type="button" className={`wb-seg${mode === "free" ? " on" : ""}`} aria-pressed={mode === "free"} onClick={() => setMode("free")}>
            <Hand size={13} />
            自由縮放
          </button>
        </div>
        {mode === "free" && (
          <>
            <span className="wb-tb-div" />
            <div className="wb-tb-group" role="group" aria-label="縮放">
              <span className="wb-tb-lbl">縮放</span>
              <button type="button" className="wb-seg" aria-label="縮小" onClick={() => cv.current?.zoomOut()}>
                <Minus size={13} />
              </button>
              <span className="nc-vz-pct" aria-live="polite">
                {pct}%
              </span>
              <button type="button" className="wb-seg" aria-label="放大" onClick={() => cv.current?.zoomIn()}>
                <Plus size={13} />
              </button>
              <button type="button" className="wb-seg" onClick={() => cv.current?.fit()}>
                <Scan size={13} />
                符合畫面
              </button>
            </div>
          </>
        )}
      </div>
      {mode === "free" && (
        <div className="nc-vz-canvas" ref={canvasBox}>
          {area && content && (
            <CanvasViewport
              ref={cv}
              content={content}
              natural={paperW}
              w={area.w}
              h={area.h}
              mode="play"
              dark={false}
              skin="workbench"
              controls="external"
              onScaleChange={(z) => setPct(Math.round(z * 100))}
            />
          )}
        </div>
      )}
      {/* 離屏乾淨副本的容器：匯出當下才塞入節點複本，PNG 一律是 100% 原尺寸 */}
      <div aria-hidden="true" className="nc-vz-shot">
        {/* content-box：Tailwind preflight 全域是 border-box，會把 padding 吃進寬度裡 */}
        <div ref={shot} style={{ boxSizing: "content-box", width: SHOT_W, padding: SHOT_PAD, background: "#ffffff" }} />
      </div>
    </>
  );

  return (
    <span ref={anchor} style={{ display: "inline-flex", marginLeft: 12 }}>
      <ZoomButton onClick={open} />
      {ses && createPortal(chrome, ses.mount)}
    </span>
  );
}

/** 圖框標題列的常駐觸發鈕。文字要自行覆蓋標題列可能繼承的 uppercase / tracking。 */
function ZoomButton({ onClick }: { onClick: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title="放大檢視"
      aria-label="放大檢視"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        height: 26,
        padding: "0 10px 0 8px",
        borderRadius: "var(--radius-pill)",
        border: `1px solid ${hover ? "var(--blue-300)" : "var(--neutral-200)"}`,
        background: hover ? "var(--blue-50)" : "var(--neutral-0)",
        color: hover ? "var(--blue-700)" : "var(--neutral-600)",
        fontFamily: "var(--font-sans)",
        fontSize: 11.5,
        fontWeight: 700,
        letterSpacing: 0,
        textTransform: "none",
        whiteSpace: "nowrap",
        cursor: "pointer",
        transition: "background 140ms var(--ease-out), color 140ms var(--ease-out), border-color 140ms var(--ease-out)",
      }}
    >
      <Maximize2 size={13} strokeWidth={2.1} />
      放大檢視
    </button>
  );
}

/**
 * 自由縮放：把外框裡的元件節點搬進畫布，卸載時歸還原位。
 * 原位留一塊等高佔位（外框在放大層裡、這塊被隱藏，只是讓切回適合寬度時節點回到同一處）。
 */
function AdoptedNode({ node }: { node: HTMLElement }) {
  const slot = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const host = slot.current;
    if (!host) return;
    const park = document.createElement("div");
    park.setAttribute("data-nc-viz-adopted", "");
    park.style.height = `${node.offsetHeight}px`;
    node.replaceWith(park);
    host.appendChild(node);
    return () => park.replaceWith(node);
  }, [node]);
  return <div ref={slot} />;
}
