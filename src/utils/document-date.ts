import {
  dateLocale, daysInMonth, formatDocumentDate, normalizeDateDisplayFormat, normalizeDateInput, normalizeDocumentDateInput, parseFlexibleDate,
  type DateDisplayFormat, type NaturalDate,
} from "./natural-date.js";

export { normalizeDateDisplayFormat, normalizeDocumentDateInput, type DateDisplayFormat };

export type DocumentDate =
  | { kind: "valid"; value: NaturalDate; raw: string }
  | { kind: "missing" | "invalid"; raw: string };

export function readDocumentDate(input: unknown, locale?: string): DocumentDate {
  const normalized = normalizeDateInput(input);
  if (normalized) {
    const value = parseFlexibleDate(normalized, locale);
    return value ? { kind: "valid", value, raw: normalized } : { kind: "invalid", raw: normalized };
  }
  if (input == null || typeof input === "string") return { kind: "missing", raw: "" };
  try {
    return { kind: "invalid", raw: JSON.stringify(input) ?? "" };
  } catch {
    return { kind: "invalid", raw: "" };
  }
}

export function displayDocumentDate(
  date: DocumentDate,
  language: string,
  format: DateDisplayFormat = "long",
): string {
  return date.kind === "valid"
    ? formatDocumentDate(date.value, dateLocale(language), normalizeDateDisplayFormat(format)) ?? date.raw
    : date.raw;
}

export function calendarDayKey(year: number, month: number, day: number): number {
  return year * 10000 + month * 100 + day;
}

export function datePrecisionKey(value: NaturalDate): number {
  return calendarDayKey(value.year, value.precision === "year" ? 0 : value.month, value.precision === "day" ? value.day : 0);
}

export function compareDocumentDates(a: DocumentDate, b: DocumentDate, direction: "asc" | "desc" = "asc"): number {
  // Keep both undated groups after valid dates in either direction.
  const rank = { valid: 0, missing: 1, invalid: 2 };
  if (a.kind !== "valid" || b.kind !== "valid") return rank[a.kind] - rank[b.kind];
  const left = a.value;
  const right = b.value;
  const difference = datePrecisionKey(left) - datePrecisionKey(right)
    || (left.hour ?? -1) - (right.hour ?? -1)
    || (left.minute ?? 0) - (right.minute ?? 0);
  return direction === "asc" ? difference : -difference;
}

export function datePrecisionBounds(value: NaturalDate): [number, number] {
  const firstMonth = value.precision === "year" ? 1 : value.month;
  const lastMonth = value.precision === "year" ? 12 : value.month;
  const firstDay = value.precision === "day" ? value.day : 1;
  const lastDay = value.precision === "day" ? value.day : daysInMonth(value.year, lastMonth);
  return [calendarDayKey(value.year, firstMonth, firstDay), calendarDayKey(value.year, lastMonth, lastDay)];
}

/** Civil dates selected through native inputs are local and have no timezone. */
export function localCalendarDate(now: Date): string {
  return [
    String(now.getFullYear()).padStart(4, "0"),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}
