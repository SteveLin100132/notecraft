// 視覺化外框（GeneratedFrame／Mermaid／PluginView）的純函式：收合摘要、放大層標題、初始狀態、位置。
// 規格 docs/notecraft-viz-frame.md §4.2、§4.3、§5.2、§5.6、§6.2。
//
// SSR（.astro、remark）與瀏覽器（viz-fold.ts、VizZoom.tsx）共用，scripts/checks/viz-frame.mjs 以 strip-types 直接載入：
// 只能 import type、無 JSX、不碰 window／document。

/** 主區寬度 ≤ 這個值時，放大檢視直接進自由縮放（同工作台的 860px 斷點）。 */
export const VIZ_NARROW = 860;
/** 收合摘要的最大字數（超過截斷補「…」）。 */
export const VIZ_SUMMARY_MAX = 80;
/** 沒有 caption 時，收合摘要列顯示的固定提示。 */
export const VIZ_FOLD_HINT = "已收合，點標題左側展開";

/** 讀者偏好「視覺化預設狀態」（設定頁，Q3）。 */
export type VizDefault = "author" | "expanded" | "collapsed";
export type ZoomMode = "fit" | "free";
export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** caption 的第一句（到第一個「。」為止，含「。」），最多 VIZ_SUMMARY_MAX 字；沒有內容回 null。 */
export function vizSummary(caption?: string | null): string | null {
  if (typeof caption !== "string") return null;
  const s = caption.replace(/\s+/g, " ").trim();
  if (!s) return null;
  const i = s.indexOf("。");
  const first = (i >= 0 ? s.slice(0, i + 1) : s).trim();
  const chars = Array.from(first);
  if (chars.length <= VIZ_SUMMARY_MAX) return first;
  return chars.slice(0, VIZ_SUMMARY_MAX).join("") + "…";
}

/** 放大層的標題：title → caption 第一句（去掉句尾「。」）→ `<類型> · <id>`。 */
export function zoomTitle(o: { title?: string | null; caption?: string | null; kind?: string | null; id?: string | null }): string {
  const t = typeof o.title === "string" ? o.title.trim() : "";
  if (t) return t;
  const sum = vizSummary(o.caption);
  if (sum) {
    const s = sum.replace(/。$/, "").trim();
    if (s) return s;
  }
  const kind = (o.kind ?? "").trim() || "視覺化";
  const id = (o.id ?? "").trim();
  return id ? `${kind} · ${id}` : kind;
}

/** 外框初始是否收合（規格 §4.2 的對照表）。實際初始狀態由 CSS 決定，這裡只給斷言與 aria 同步用，兩者必須一致。 */
export function vizInitialFold(authorFold: boolean, vizDefault: VizDefault): boolean {
  if (vizDefault === "expanded") return false;
  if (vizDefault === "collapsed") return true;
  return authorFold;
}

/** 讀者偏好的夾值：未知值一律退回 author。 */
export function toVizDefault(v: unknown): VizDefault {
  return v === "expanded" || v === "collapsed" ? v : "author";
}

/** 放大檢視的初始模式：只看主區寬度（Q11）。 */
export function zoomInitialMode(mainWidth: number): ZoomMode {
  return mainWidth <= VIZ_NARROW ? "free" : "fit";
}

/** 放大層要蓋的矩形：主區扣掉頁籤列（頁籤列不存在或高度 0 時從主區頂端開始）。 */
export function zoomRect(main: Rect, tabBar: Rect | null): Rect {
  let top = main.top;
  if (tabBar && tabBar.height > 0) {
    const bottom = tabBar.top + tabBar.height;
    if (bottom > top) top = Math.min(bottom, main.top + main.height);
  }
  return { top, left: main.left, width: main.width, height: Math.max(0, main.top + main.height - top) };
}
