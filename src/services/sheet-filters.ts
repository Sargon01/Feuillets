import { povOf } from "../utils/arc-fields.js";
import { toValue } from "../utils/scene-fields.js";
import { normalizeSheetDateFilter, sheetDateMatcher } from "./sheet-date-filter.js";
import { canonicalLabelValue, canonicalStatusValue, normalizeFilterSentinel, type TaxonomyEntry } from "./project-taxonomy.js";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function selection(value: unknown): string {
  return normalizeFilterSentinel(text(value).trim()) || "all";
}

export function normalizeSheetFilters(scope: SheetFilterScope, input: Partial<SheetFilterCriteria> = {}): SheetFilterCriteria {
  const binder = scope === "binder";
  const boardLike = scope === "board" || scope === "continu";
  const arcs = scope === "arcs";
  const date = normalizeSheetDateFilter(input.date);
  return {
    status: arcs ? "all" : selection(input.status),
    label: arcs ? "all" : selection(input.label),
    progress: arcs ? "all" : selection(input.progress),
    search: binder ? text(input.search) : "",
    searchContent: binder && input.searchContent !== false,
    pov: boardLike ? selection(input.pov) : "all",
    tag: boardLike ? text(input.tag).trim().replace(/^#/, "").toLowerCase() : "",
    arcLabel: arcs ? text(input.arcLabel) : "",
    arcCharacter: arcs ? text(input.arcCharacter) : "",
    arcThread: arcs ? text(input.arcThread) : "",
    arcPov: arcs ? text(input.arcPov) : "",
    ...(date ? { date } : {}),
  };
}

export function filterNameKey(name: string): string {
  return name.trim().normalize("NFC").toLowerCase();
}

export function readSheetFilterState(scope: SheetFilterScope, state?: SheetFilterState): SheetFilterState {
  const saved = new Map<string, SavedSheetFilter>();
  if (Array.isArray(state?.saved)) {
    for (const entry of state.saved) {
      const name = text(entry?.name).trim();
      if (!name || !entry.criteria || typeof entry.criteria !== "object") continue;
      const key = filterNameKey(name);
      if (!saved.has(key)) saved.set(key, { name, criteria: normalizeSheetFilters(scope, entry.criteria) });
    }
  }
  return { active: normalizeSheetFilters(scope, state?.active ?? {}), saved: [...saved.values()] };
}

export function projectSheetFilterState(settings: FeuilletsSettings, path: string, scope: SheetFilterScope): SheetFilterState {
  return readSheetFilterState(scope, settings.projectMeta?.[path]?.sheetFilters?.[scope]);
}

export function writeProjectSheetFilterState(settings: FeuilletsSettings, path: string, scope: SheetFilterScope, state: SheetFilterState): void {
  if (!path) return;
  settings.projectMeta ??= {};
  const meta = settings.projectMeta[path] ??= {};
  if (!meta.sheetFilters || typeof meta.sheetFilters !== "object" || Array.isArray(meta.sheetFilters)) meta.sheetFilters = {};
  meta.sheetFilters[scope] = readSheetFilterState(scope, state);
}

export function activeSheetFilters(settings: FeuilletsSettings, path: string, scope: SheetFilterScope): SheetFilterCriteria {
  return normalizeSheetFilters(scope, settings.projectMeta?.[path]?.sheetFilters?.[scope]?.active ?? {});
}

export function bindProjectSheetFilters(settings: FeuilletsSettings, path: () => string, scope: SheetFilterScope, persist: () => Promise<void>) {
  const read = () => projectSheetFilterState(settings, path(), scope);
  return {
    read,
    update: async (criteria: Partial<SheetFilterCriteria>): Promise<void> => {
      const state = read();
      writeProjectSheetFilterState(settings, path(), scope, { ...state, active: { ...state.active, ...criteria } });
      await persist();
    },
    save: async (saved: SavedSheetFilter[]): Promise<void> => {
      writeProjectSheetFilterState(settings, path(), scope, { ...read(), saved });
      await persist();
    },
  };
}

function comparisonFilters(scope: SheetFilterScope, criteria: SheetFilterCriteria): SheetFilterCriteria {
  const normalized = normalizeSheetFilters(scope, criteria);
  normalized.search = normalized.search.trim();
  if (!normalized.search) normalized.searchContent = false;
  return normalized;
}

export function sameSheetFilters(scope: SheetFilterScope, a: SheetFilterCriteria, b: SheetFilterCriteria): boolean {
  return JSON.stringify(comparisonFilters(scope, a)) === JSON.stringify(comparisonFilters(scope, b));
}

/** A configured custom status keeps its literal filter value across workspaces. */
export function projectSheetStatusValue(settings: FeuilletsSettings, path: string, value: string): string {
  const builtin = canonicalStatusValue(value, []);
  if (builtin === value) return value;
  const meta = settings.projectMeta?.[path];
  if (canonicalStatusValue(value, meta?.statuses ?? settings.statuses ?? []) === value) return value;
  for (const workspace of Object.values(meta?.folderWorkspaces ?? {})) {
    if (workspace?.statuses && canonicalStatusValue(value, workspace.statuses) === value) return value;
  }
  return builtin;
}

export function matchesSheetStatus(raw: string, status: string, palette: readonly TaxonomyEntry[]): boolean {
  return status === "all" || (status === "none" ? !raw : canonicalStatusValue(raw, palette) === status);
}

export function matchesSheetLabel(values: readonly string[], label: string): boolean {
  return label === "all" || (label === "none" ? values.length === 0 : values.includes(label));
}

/** Matching used by the Plan, cards and Continu. Resolvers are lazy so unused
 * criteria do not read frontmatter or taxonomy for every file. */
export function createSheetMetadataMatcher(
  active: SheetFilterCriteria,
  expectedStatus: string,
  language: string,
  now?: Date,
) {
  const dateMatch = active.date ? sheetDateMatcher(active.date, language, now) : null;
  return (fm: SceneFrontmatter, values: {
    statuses(): readonly TaxonomyEntry[];
    labels(): readonly string[];
    tags(): readonly string[];
  }): boolean => {
    if (dateMatch && !dateMatch(fm.date)) return false;
    if (expectedStatus !== "all" && !matchesSheetStatus(toValue(fm.status).trim(), expectedStatus, values.statuses())) return false;
    if (active.label !== "all" && !matchesSheetLabel(values.labels(), active.label)) return false;
    if (active.pov !== "all" && povOf(fm) !== (active.pov === "none" ? "" : active.pov)) return false;
    return !active.tag || values.tags().some((tag) => tag.toLowerCase().includes(active.tag));
  };
}

export function sheetProgressState(wc: number, goal: number, tolerance: number): "none" | "hit" | "over" | "under" {
  if (goal <= 0) return "none";
  if (wc >= goal - tolerance && wc <= goal + tolerance) return "hit";
  if (wc > goal + tolerance) return "over";
  return "under";
}

export type SheetFilterOptions = Partial<Record<keyof SheetFilterCriteria, ReadonlyMap<string, string>>>;

export function missingSheetFilterValues(criteria: SheetFilterCriteria, options: SheetFilterOptions): string[] {
  const missing = new Set<string>();
  for (const [field, values] of Object.entries(options)) {
    const value = criteria[field as keyof SheetFilterCriteria];
    if (typeof value !== "string" || !value) continue;
    if (["status", "label", "pov", "progress"].includes(field) && (value === "all" || value === "none")) continue;
    const available = field === "tag" ? Array.from(values.keys()).some((tag) => tag.includes(value))
      : values.has(value) || (field === "status" && values.has(canonicalStatusValue(value, [])));
    if (!available) {
      missing.add(value);
    }
  }
  return [...missing];
}

/** Seed the project selected in older installations from their global filters. */
export function migrateLegacySheetFilters(settings: FeuilletsSettings, path: string, palette: () => readonly TaxonomyEntry[]): boolean {
  if (!path || path === "/" || path === ".") return false;
  const binder = normalizeSheetFilters("binder", {
    status: settings.binderStatusFilter, label: settings.binderLabelFilter,
    progress: settings.binderProgressFilter, search: settings.binderSearch, searchContent: settings.binderSearchContent,
  });
  const board = normalizeSheetFilters("board", {
    status: settings.statusFilter, label: settings.labelFilter,
    progress: settings.progressFilter, pov: settings.povFilter, tag: settings.tagFilter,
  });
  const changed = !binder.searchContent || !sameSheetFilters("binder", binder, normalizeSheetFilters("binder"))
    || !sameSheetFilters("board", board, normalizeSheetFilters("board"));
  if (!changed) return false;
  const labels = palette();
  for (const [scope, active] of [["binder", binder], ["board", board]] as const) {
    if (!settings.projectMeta?.[path]?.sheetFilters?.[scope]) {
      active.label = canonicalLabelValue(active.label, labels);
      writeProjectSheetFilterState(settings, path, scope, { active, saved: [] });
    }
  }
  settings.binderStatusFilter = settings.binderLabelFilter = settings.binderProgressFilter = "all";
  settings.binderSearch = "";
  settings.binderSearchContent = true;
  settings.statusFilter = settings.labelFilter = settings.progressFilter = settings.povFilter = "all";
  settings.tagFilter = "";
  return true;
}
