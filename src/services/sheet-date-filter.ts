import { calendarDayKey, datePrecisionBounds, normalizeDocumentDateInput, readDocumentDate } from "../utils/document-date.js";
import { dateLocale, daysInMonth } from "../utils/natural-date.js";

export const RELATIVE_SHEET_DATES = [
  "today", "yesterday", "tomorrow", "thisWeek", "nextWeek", "thisMonth", "past", "upcoming",
] as const;
export const SHEET_DATE_PRESETS = [...RELATIVE_SHEET_DATES, "missing", "invalid"] as const;

export type SheetDateFilter =
  | { kind: typeof SHEET_DATE_PRESETS[number] }
  | { kind: "custom"; from: string; to: string };

export function customSheetDateBounds(from: string, to: string, locale?: string): [number, number] | null {
  if (!from && !to) return null;
  const start = readDocumentDate(from, locale);
  const end = readDocumentDate(to, locale);
  if ((from && start.kind !== "valid") || (to && end.kind !== "valid")) return null;
  const first = start.kind === "valid" ? datePrecisionBounds(start.value)[0] : -Infinity;
  const last = end.kind === "valid" ? datePrecisionBounds(end.value)[1] : Infinity;
  return first <= last ? [first, last] : null;
}

export function normalizeSheetDateFilter(filter: SheetDateFilter | undefined, locale?: string): SheetDateFilter | undefined {
  if (!filter) return undefined;
  if (filter.kind === "custom") {
    const rawFrom = typeof filter.from === "string" ? filter.from.trim() : "";
    const rawTo = typeof filter.to === "string" ? filter.to.trim() : "";
    const from = locale ? normalizeDocumentDateInput(rawFrom, locale) : rawFrom;
    const to = locale ? normalizeDocumentDateInput(rawTo, locale) : rawTo;
    return customSheetDateBounds(from, to) ? { kind: "custom", from, to } : undefined;
  }
  return SHEET_DATE_PRESETS.includes(filter.kind) ? { kind: filter.kind } : undefined;
}

export function isRelativeSheetDate(filter: SheetDateFilter | undefined): boolean {
  return filter != null && RELATIVE_SHEET_DATES.some((kind) => kind === filter.kind);
}

type WeekLocale = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };

function weekStart(language: string): number {
  const locale = new Intl.Locale(dateLocale(language)) as WeekLocale;
  const firstDay = locale.getWeekInfo?.().firstDay ?? locale.weekInfo?.firstDay;
  return (firstDay ?? (locale.region === "US" || locale.region === "CA" ? 7 : 1)) % 7;
}

function localDayKey(now: Date, offset = 0): number {
  const day = new Date(now);
  day.setDate(day.getDate() + offset);
  return calendarDayKey(day.getFullYear(), day.getMonth() + 1, day.getDate());
}

export function sheetDateMatcher(filter: SheetDateFilter | undefined, language: string, now = new Date()): (raw: unknown) => boolean {
  if (!filter) return () => true;
  const { kind } = filter;
  if (kind === "missing" || kind === "invalid") return (raw) => readDocumentDate(raw).kind === kind;

  if (kind === "today" || kind === "yesterday" || kind === "tomorrow") {
    const expected = localDayKey(now, kind === "yesterday" ? -1 : kind === "tomorrow" ? 1 : 0);
    return (raw) => {
      const date = readDocumentDate(raw);
      return date.kind === "valid" && date.value.precision === "day"
        && calendarDayKey(date.value.year, date.value.month, date.value.day) === expected;
    };
  }

  let interval: [number, number] | null;
  if (kind === "custom") {
    interval = customSheetDateBounds(filter.from, filter.to);
  } else if (kind === "past" || kind === "upcoming") {
    const boundary = localDayKey(now, kind === "past" ? -1 : 1);
    return (raw) => {
      const date = readDocumentDate(raw);
      if (date.kind !== "valid") return false;
      const [first, last] = datePrecisionBounds(date.value);
      return kind === "past" ? last <= boundary : first >= boundary;
    };
  } else if (kind === "thisMonth") {
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    interval = [calendarDayKey(y, m, 1), calendarDayKey(y, m, daysInMonth(y, m))];
  } else {
    const elapsed = (now.getDay() - weekStart(language) + 7) % 7;
    const start = (kind === "nextWeek" ? 7 : 0) - elapsed;
    interval = [localDayKey(now, start), localDayKey(now, start + 6)];
  }
  return (raw) => {
    const date = readDocumentDate(raw);
    if (!interval || date.kind !== "valid") return false;
    const [first, last] = datePrecisionBounds(date.value);
    return first <= interval[1] && last >= interval[0];
  };
}
