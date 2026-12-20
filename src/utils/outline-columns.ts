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

type NativeColumnKey = keyof typeof COLUMN_LABELS;
export type PropertyColumnKey = `property:${string}`;
export type OutlineColumnKey = NativeColumnKey | PropertyColumnKey;

export const PROPERTY_TYPES = ["text", "number", "list", "checkbox", "date", "datetime"] as const;
export type PropertyType = typeof PROPERTY_TYPES[number];
export type OutlineProperties = Record<PropertyColumnKey, {
  type: PropertyType;
  visible: boolean;
  width?: number;
}>;

export function isPropertyColumn(id: unknown): id is PropertyColumnKey {
  return typeof id === "string" && id.startsWith("property:") && !!id.slice(9).trim();
}

export function readOutlineProperties(value: unknown): OutlineProperties {
  const result: OutlineProperties = {};
  if (!value || typeof value !== "object") return result;
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!isPropertyColumn(id) || !entry || typeof entry !== "object") continue;
    const { type, visible, width } = entry as Partial<OutlineProperties[PropertyColumnKey]>;
    if (!type || !PROPERTY_TYPES.includes(type) || typeof visible !== "boolean") continue;
    result[id] = { type, visible, ...(typeof width === "number" && Number.isFinite(width) && width >= OUTLINE_MIN_WIDTH ? { width } : {}) };
  }
  return result;
}
export type OutlineColumn = { id: OutlineColumnKey; label: string };

const DEFAULT_ORDER = Object.keys(COLUMN_LABELS) as NativeColumnKey[];
export const OUTLINE_DEFAULT_WIDTH = 120;
export const OUTLINE_MIN_WIDTH = 60;
const OUTLINE_HANDLE_WIDTH = 22;

export type OutlineSort = { column: OutlineColumnKey; direction: "asc" | "desc" } | null;

export function isOutlineColumnKey(id: unknown): id is OutlineColumnKey {
  return isPropertyColumn(id) || DEFAULT_ORDER.includes(id as NativeColumnKey);
}

export function normalizeOutlineSort(sort: unknown): OutlineSort {
  if (!sort || typeof sort !== "object") return null;
  const { column, direction } = sort as Partial<NonNullable<OutlineSort>>;
  return isOutlineColumnKey(column) && (direction === "asc" || direction === "desc")
    ? { column, direction }
    : null;
}

export function resolveOutlineColumnOrder(stored: unknown, extra: readonly OutlineColumnKey[] = []): OutlineColumnKey[] {
  const ids = Array.isArray(stored) ? stored.filter(isOutlineColumnKey) : [];
  return [...new Set([...ids, ...DEFAULT_ORDER, ...extra])];
}

export function visibleOutlineColumns(visibility: Record<string, boolean>, order: unknown): OutlineColumn[] {
  return resolveOutlineColumnOrder(order, Object.keys(visibility).filter(isPropertyColumn))
    .filter((id) => id === "title" || visibility[id])
    .map((id) => ({ id, label: isPropertyColumn(id) ? id.slice(9) : t(COLUMN_LABELS[id]) }));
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
  return resolveOutlineColumnOrder(stored, ids).map((id) => visibleIds.has(id) ? reordered[index++] : id);
}
