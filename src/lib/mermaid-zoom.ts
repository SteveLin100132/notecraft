// mermaid 圖的放大檢視（docs/notecraft-mermaid.md §5.5）：圖畫好後，在外框標題列的空 slot 以 createRoot 掛 VizZoom。
// slot 在 SSR 是空的，這裡是 createRoot 不是 hydrate，不會有 hydration mismatch。
// React、VizZoom 都在函式內動態載入：有 mermaid 的頁面才下載。只有 app 的筆記頁用（官網不放大，Q8）。

import type { MermaidZoomProps } from "./mermaid-render.ts";

export async function mountMermaidZoom(slot: HTMLElement, p: MermaidZoomProps): Promise<() => void> {
  const [{ createElement }, { createRoot }, { default: VizZoom }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("@/components/islands/VizZoom"),
  ]);
  const root = createRoot(slot);
  root.render(createElement(VizZoom, { id: p.id, kind: "Mermaid", type: p.type, caption: p.caption, codeLabel: "mermaid", icon: "diagram" }));
  return () => root.unmount();
}
