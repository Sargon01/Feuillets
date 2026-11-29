import { t } from "../i18n/index.js";

const COLUMN_LABELS = {
  title: "board.col.title",
  synopsis: "board.col.synopsis",
  pov: "board.col.pov",
  characters: "board.col.characters",
  thread: "board.col.thread",
  summary: "board.col.summary",
  label: "board.col.label",
  status: "board.col.status",
  tags: "board.col.tags",
  date: "board.col.date",
  words: "board.col.words",
  goal: "board.col.goal",
} as const;

export type OutlineColumnKey = keyof typeof COLUMN_LABELS;
export type OutlineColumn = { id: OutlineColumnKey; label: string };

const DEFAULT_ORDER = Object.keys(COLUMN_LABELS) as OutlineColumnKey[];
export const OUTLINE_DEFAULT_WIDTH = 120;
export const OUTLINE_MIN_WIDTH = 60;
const OUTLINE_HANDLE_WIDTH = 22;

export type OutlineSort = { column: OutlineColumnKey; direction: "asc" | "desc" } | null;

export function isOutlineColumnKey(id: unknown): id is OutlineColumnKey {
  return typeof id === "string" && DEFAULT_ORDER.includes(id as OutlineColumnKey);
}

export function normalizeOutlineSort(sort: unknown): OutlineSort {
  if (!sort || typeof sort !== "object") return null;
  const { column, direction } = sort as Partial<NonNullable<OutlineSort>>;
  return isOutlineColumnKey(column) && (direction === "asc" || direction === "desc")
    ? { column, direction }
    : null;
}

export function resolveOutlineColumnOrder(stored: unknown): OutlineColumnKey[] {
  const ids = Array.isArray(stored) ? stored.filter(isOutlineColumnKey) : [];
  return [...new Set([...ids, ...DEFAULT_ORDER])];
}

export function visibleOutlineColumns(visibility: Record<string, boolean>, order: unknown): OutlineColumn[] {
  return resolveOutlineColumnOrder(order)
    .filter((id) => id === "title" || visibility[id])
    .map((id) => ({ id, label: t(COLUMN_LABELS[id]) }));
}

export function outlineColumnsTemplate(columns: readonly OutlineColumn[], widths: Record<string, number>): string {
  const tracks = columns.map(({ id }) => Math.max(OUTLINE_MIN_WIDTH, widths[id] || OUTLINE_DEFAULT_WIDTH));
  return [OUTLINE_HANDLE_WIDTH, ...tracks].map((width) => `${width}px`).join(" ");
}

export function reorderOutlineColumns(
  stored: unknown,
  visible: readonly OutlineColumn[],
  source: OutlineColumnKey,
  insertion: number,
): OutlineColumnKey[] | null {
  const ids = visible.map(({ id }) => id);
  const from = ids.indexOf(source);
  if (from < 0 || insertion < 0 || insertion > ids.length) return null;
  const to = insertion > from ? insertion - 1 : insertion;
  if (to === from) return null;

  const reordered = [...ids];
  reordered.splice(from, 1);
  reordered.splice(to, 0, source);

  // Hidden columns keep their slots in the full order.
  const visibleIds = new Set(ids);
  let index = 0;
  return resolveOutlineColumnOrder(stored).map((id) => visibleIds.has(id) ? reordered[index++] : id);
}
