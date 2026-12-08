// 外框 .nc-viz__b 的 id（aria-controls 用）：同一頁同一個外框 id 出現第二次起加流水號。
// 以 Astro.request 為 key，每頁各自計數，產物不受其他頁的渲染順序影響。

const seen = new WeakMap<object, Map<string, number>>();

export function vizBodyId(page: object, id: string): string {
  let m = seen.get(page);
  if (!m) seen.set(page, (m = new Map()));
  const base = "ncv-" + id.replace(/[^\wÀ-￿-]+/g, "-");
  const n = (m.get(base) ?? 0) + 1;
  m.set(base, n);
  return n === 1 ? base : `${base}-${n}`;
}
