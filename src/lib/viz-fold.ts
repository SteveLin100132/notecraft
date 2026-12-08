// 視覺化外框的收合（docs/notecraft-viz-frame.md §4、§8）。
//
// 初始狀態完全由 CSS 決定（figure 的 data-nc-fold、#nc-scroll 的 data-viz-default，見 global.css），這裡只：
// - 載入時依計算後的狀態同步 aria-expanded 與 .nc-viz__b 的 inert（只改屬性、不改版面，不影響捲動還原）
// - 事件委派：點收合鈕切換 figure 的 is-fold／is-open（優先於 data-nc-fold 與 data-viz-default）
// - 網址 hash 指到收合中的外框裡時自動展開
// 不記任何狀態（Q1）。app 的筆記頁與官網的 nc-enhance.ts 都用：模組頂層不碰 window／document、不 import `@/…`。

import { toVizDefault, vizInitialFold } from "./viz-frame.ts";

/** 外框開合時在 figure 上派發（bubbles）；mermaid-render 等收合中的圖展開後才畫 */
export const VIZ_TOGGLE_EVENT = "nc-viz-toggle";
export interface VizToggleDetail {
  open: boolean;
}

const FIG = ".nc-viz";

function bodyOf(fig: Element): HTMLElement | null {
  return fig.querySelector<HTMLElement>(":scope > .nc-viz__b");
}
function foldBtnOf(fig: Element): HTMLElement | null {
  return fig.querySelector<HTMLElement>(":scope > .nc-viz__h .nc-viz__fold");
}

/** 外框目前是否收合（與 global.css 的規則一致：手動 > 讀者偏好 > 作者設定） */
export function isVizFolded(fig: Element): boolean {
  if (fig.classList.contains("is-fold")) return true;
  if (fig.classList.contains("is-open")) return false;
  const pref = fig.closest("[data-viz-default]")?.getAttribute("data-viz-default");
  return vizInitialFold(fig.hasAttribute("data-nc-fold"), toVizDefault(pref));
}

function sync(fig: Element): boolean {
  const folded = isVizFolded(fig);
  foldBtnOf(fig)?.setAttribute("aria-expanded", folded ? "false" : "true");
  const b = bodyOf(fig);
  if (b) b.inert = folded;
  return folded;
}

/** 手動切換一個外框（放大檢視開著的外框不收合） */
export function setVizFold(fig: Element, fold: boolean): void {
  if (fold && fig.classList.contains("is-zoom")) return;
  if (isVizFolded(fig) === fold) return;
  fig.classList.toggle("is-fold", fold);
  fig.classList.toggle("is-open", !fold);
  sync(fig);
  fig.dispatchEvent(new CustomEvent<VizToggleDetail>(VIZ_TOGGLE_EVENT, { bubbles: true, detail: { open: !fold } }));
}

/** hash 指到的元素若在收合中的外框裡，展開它並在展開後重新捲到該處 */
function revealHash(doc: Document): void {
  const raw = doc.location?.hash?.slice(1);
  if (!raw) return;
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    /* 不是合法的百分比編碼：照原字串找 */
  }
  const target = doc.getElementById(id);
  if (!target) return;
  let opened = false;
  for (let fig = target.closest(FIG); fig; fig = fig.parentElement?.closest(FIG) ?? null) {
    if (isVizFolded(fig)) {
      setVizFold(fig, false);
      opened = true;
    }
  }
  if (opened) {
    const win = doc.defaultView;
    win?.setTimeout(() => target.scrollIntoView({ block: "start" }), 280);
  }
}

/**
 * 掛上收合的行為：同步範圍內所有外框的 aria／inert、委派點擊、處理 hash。回傳清除函式。
 * root 是 document（app）或示範框（官網）；hash 一律看整份文件。
 */
export function enhanceVizFold(root: Document | HTMLElement): () => void {
  root.querySelectorAll(FIG).forEach((fig) => {
    if (foldBtnOf(fig)) sync(fig);
  });
  const onClick = (e: Event) => {
    const btn = (e.target as Element | null)?.closest?.(".nc-viz__fold");
    if (!btn) return;
    const fig = btn.closest(FIG);
    if (!fig || !root.contains(fig)) return;
    setVizFold(fig, !isVizFolded(fig));
  };
  root.addEventListener("click", onClick);
  const doc = root.ownerDocument ?? (root as Document);
  const win = doc.defaultView;
  const onHash = () => revealHash(doc);
  revealHash(doc);
  win?.addEventListener("hashchange", onHash);
  return () => {
    root.removeEventListener("click", onClick);
    win?.removeEventListener("hashchange", onHash);
  };
}
