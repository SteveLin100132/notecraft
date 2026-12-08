// 工作台偏好（client-safe）。localStorage["nc-workbench-prefs-v1"]，形狀 { defaultView, groupBy, tocDefault, noteTheme, noteFontScale, vizDefault }。
// 讀不到或值無效時一律回預設。設定頁寫、/notes 讀；在 Toolbar 切分組時也會回寫 groupBy；筆記頁的目錄讀 tocDefault。
export type WbView = "list" | "board" | "table" | "timeline" | "graph";
export type WbGroupBy = "folder" | "series" | "tag" | "month";
/** 筆記目錄剛載入時子項目的狀態 */
export type WbTocDefault = "collapsed" | "expanded";

export const WB_VIEWS: readonly WbView[] = ["list", "board", "table", "timeline", "graph"];
export const WB_GROUPS: readonly WbGroupBy[] = ["folder", "series", "tag", "month"];
export const VIEW_LABEL: Record<WbView, string> = { list: "List", board: "Board", table: "Table", timeline: "Timeline", graph: "Graph" };
export const GROUP_LABEL: Record<WbGroupBy, string> = { folder: "資料夾", series: "系列", tag: "標籤", month: "月份" };
export const WB_TOC_DEFAULTS: readonly WbTocDefault[] = ["collapsed", "expanded"];
export const TOC_DEFAULT_LABEL: Record<WbTocDefault, string> = { collapsed: "全部收合", expanded: "全部展開" };

/** 筆記頁主題（docs/notecraft-workbench-note-page.md §4）：品牌（新）／經典（舊） */
export type NoteTheme = "brand" | "classic";
export const NOTE_THEMES: readonly NoteTheme[] = ["brand", "classic"];
export const NOTE_THEME_LABEL: Record<NoteTheme, string> = { brand: "品牌（新）", classic: "經典（舊）" };
/** 筆記字級倍率只接受這 5 段（Q10）；note-theme-prepaint.ts 有同一份清單 */
export const NOTE_FONT_SCALES: readonly number[] = [0.9, 1, 1.1, 1.2, 1.25];

/** 視覺化外框剛載入時的狀態（docs/notecraft-viz-frame.md §4.2，Q3）；note-theme-prepaint.ts 有同一份清單 */
export type WbVizDefault = "author" | "expanded" | "collapsed";
export const WB_VIZ_DEFAULTS: readonly WbVizDefault[] = ["author", "expanded", "collapsed"];
export const VIZ_DEFAULT_LABEL: Record<WbVizDefault, string> = { author: "依作者設定", expanded: "全部展開", collapsed: "全部收合" };

export interface WbPrefs {
  defaultView: WbView;
  groupBy: WbGroupBy;
  tocDefault: WbTocDefault;
  noteTheme: NoteTheme;
  noteFontScale: number;
  vizDefault: WbVizDefault;
}

export const PREFS_KEY = "nc-workbench-prefs-v1";
export const PREFS_EVENT = "nc-prefs-changed";
export const DEFAULT_PREFS: WbPrefs = { defaultView: "list", groupBy: "folder", tocDefault: "collapsed", noteTheme: "brand", noteFontScale: 1, vizDefault: "author" };

export function isView(v: unknown): v is WbView {
  return typeof v === "string" && (WB_VIEWS as readonly string[]).includes(v);
}
export function isGroupBy(v: unknown): v is WbGroupBy {
  return typeof v === "string" && (WB_GROUPS as readonly string[]).includes(v);
}

export function isTocDefault(v: unknown): v is WbTocDefault {
  return typeof v === "string" && (WB_TOC_DEFAULTS as readonly string[]).includes(v);
}

export function isVizDefault(v: unknown): v is WbVizDefault {
  return typeof v === "string" && (WB_VIZ_DEFAULTS as readonly string[]).includes(v);
}

export function readPrefs(): WbPrefs {
  if (typeof localStorage === "undefined") return { ...DEFAULT_PREFS };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    return {
      defaultView: isView(o.defaultView) ? o.defaultView : DEFAULT_PREFS.defaultView,
      groupBy: isGroupBy(o.groupBy) ? o.groupBy : DEFAULT_PREFS.groupBy,
      tocDefault: isTocDefault(o.tocDefault) ? o.tocDefault : DEFAULT_PREFS.tocDefault,
      noteTheme: o.noteTheme === "classic" ? "classic" : "brand",
      noteFontScale:
        typeof o.noteFontScale === "number" && NOTE_FONT_SCALES.includes(o.noteFontScale) ? o.noteFontScale : DEFAULT_PREFS.noteFontScale,
      vizDefault: isVizDefault(o.vizDefault) ? o.vizDefault : DEFAULT_PREFS.vizDefault,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writePrefs(patch: Partial<WbPrefs>): WbPrefs {
  const next = { ...readPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* localStorage 不可用時只在當下有效 */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PREFS_EVENT));
  return next;
}
