import { TFile, TFolder, normalizePath, type App } from "obsidian";
import { compareDocumentDates, readDocumentDate, type DocumentDate } from "../utils/document-date.js";
import { countWords } from "../utils/core.js";
import { getLocale, t } from "../i18n/index.js";
import { resolveCompileScopeFiles, type CompileScope } from "./compile-scope.js";
import { fmOf, labelsOf, tagsOf } from "./frontmatter.js";
import { resolveEditorialDocument } from "./editorial-document.js";
import {
  folderPathToWorkspaceScope,
  resolveDeclaredWorkspaceRoot,
  resolveFolderWorkspaceValue,
  workspaceLabels,
  workspaceStatuses,
  workspaceTolerance,
  workspaceWordGoalDefault,
} from "./folder-workspaces.js";
import { canonicalLabelValue, displayLabelValue, displayStatusValue } from "./project-taxonomy.js";
import {
  filterNameKey,
  createSheetMetadataMatcher,
  sheetProgressState,
  normalizeSheetFilters,
  projectSheetFilterState,
  projectSheetStatusValue,
  sameSheetFilters,
  writeProjectSheetFilterState,
} from "./sheet-filters.js";

export function restoreContinuScope(app: App, settings: FeuilletsSettings, state: unknown): CompileScope | null {
  if (!state || typeof state !== "object" || !("scope" in state)) return null;
  const scope = state.scope;
  if (!scope || typeof scope !== "object" || !("projectRoot" in scope) || !("type" in scope)
    || typeof scope.projectRoot !== "string" || !scope.projectRoot
    || !(app.vault.getAbstractFileByPath(scope.projectRoot) instanceof TFolder)) return null;

  const { projectRoot, type } = scope;
  const withinProject = (path: unknown): path is string =>
    typeof path === "string" && normalizePath(path) === path
    && (path === projectRoot || path.startsWith(projectRoot + "/"));
  if (type === "project") return { type, projectRoot };
  if (type === "file" && "path" in scope && typeof scope.path === "string"
    && (withinProject(scope.path) || resolveEditorialDocument(app, { ...settings, projectFolder: projectRoot }, scope.path))) {
    return { type, projectRoot, path: scope.path };
  }
  if (type === "folder" && "path" in scope && withinProject(scope.path)) {
    return { type, projectRoot, path: scope.path };
  }
  if (type === "selection" && "paths" in scope && Array.isArray(scope.paths) && scope.paths.every(withinProject)) {
    return { type, projectRoot, paths: [...scope.paths] };
  }
  return null;
}

export function normalizeContinuOrder(value: unknown): ContinuOrder {
  return value === "date-asc" || value === "date-desc" ? value : "binder";
}

export function hasActiveContinuFilter(criteria: Partial<SheetFilterCriteria> | undefined): boolean {
  const normalized = normalizeSheetFilters("continu", criteria ?? {});
  return normalized.status !== "all"
    || normalized.label !== "all"
    || normalized.progress !== "all"
    || normalized.pov !== "all"
    || Boolean(normalized.tag)
    || Boolean(normalized.date);
}

/**
 * Resolves the declared workspace root governing `scope`, when any.
 * Returns `null` when Continu operates at project root level (so preferences
 * stay strictly isolated between projects AND between declared workspaces).
 */
export function resolveContinuPreferenceWorkspace(
  app: App,
  settings: FeuilletsSettings,
  scope: CompileScope | null,
): TFolder | null {
  if (!scope) return null;
  const projectRootPath = normalizePath(scope.projectRoot);
  const projectRoot = app.vault.getAbstractFileByPath(projectRootPath);
  if (!(projectRoot instanceof TFolder)) return null;

  if (scope.type === "project") return null;
  if (scope.type === "folder" || scope.type === "file") {
    const node = app.vault.getAbstractFileByPath(normalizePath(scope.path));
    if (node instanceof TFile || node instanceof TFolder) {
      return resolveDeclaredWorkspaceRoot(app, settings, projectRoot, node);
    }
    return null;
  }
  if (scope.type === "selection") {
    let common: TFolder | null | undefined;
    for (const path of scope.paths) {
      const node = app.vault.getAbstractFileByPath(normalizePath(path));
      if (!(node instanceof TFile || node instanceof TFolder)) continue;
      const ws = resolveDeclaredWorkspaceRoot(app, settings, projectRoot, node);
      if (common === undefined) common = ws;
      else if (common?.path !== ws?.path) return null;
    }
    return common ?? null;
  }
  return null;
}

export interface ContinuPreferences {
  projectRoot: string;
  workspaceFolder: TFolder | null;
  order: ContinuOrder;
  criteria: SheetFilterCriteria;
  saved: SavedSheetFilter[];
}

/**
 * Surfaces Continu's own saved filters plus existing project saved filters from
 * Plan/Board (compatible criteria) without duplicating names or mutating Board.
 */
export function mergedContinuSavedFilters(settings: FeuilletsSettings, projectRoot: string): SavedSheetFilter[] {
  const continuSaved = projectSheetFilterState(settings, projectRoot, "continu").saved;
  const boardSaved = projectSheetFilterState(settings, projectRoot, "board").saved;
  const byKey = new Map<string, SavedSheetFilter>();
  for (const entry of continuSaved) {
    byKey.set(filterNameKey(entry.name), { name: entry.name, criteria: normalizeSheetFilters("continu", entry.criteria) });
  }
  for (const entry of boardSaved) {
    const key = filterNameKey(entry.name);
    if (!byKey.has(key)) {
      byKey.set(key, { name: entry.name, criteria: normalizeSheetFilters("continu", entry.criteria) });
    }
  }
  return [...byKey.values()];
}

export function readContinuPreferences(
  app: App,
  settings: FeuilletsSettings,
  scope: CompileScope | null,
): ContinuPreferences {
  const projectRoot = scope?.projectRoot ?? settings.projectFolder ?? "";
  const workspaceFolder = resolveContinuPreferenceWorkspace(app, settings, scope);
  const meta = projectRoot ? settings.projectMeta?.[projectRoot] : undefined;
  const projectState = projectSheetFilterState(settings, projectRoot, "continu");
  const projectOrder = normalizeContinuOrder(meta?.continuOrder);

  if (workspaceFolder && projectRoot) {
    const resolvedOrder = resolveFolderWorkspaceValue(meta, projectRoot, workspaceFolder.path, "continuOrder", projectOrder).value;
    const resolvedFilter = resolveFolderWorkspaceValue(meta, projectRoot, workspaceFolder.path, "continuFilter", projectState.active).value;
    return {
      projectRoot,
      workspaceFolder,
      order: normalizeContinuOrder(resolvedOrder),
      criteria: normalizeSheetFilters("continu", resolvedFilter ?? {}),
      saved: mergedContinuSavedFilters(settings, projectRoot),
    };
  }

  return {
    projectRoot,
    workspaceFolder: null,
    order: projectOrder,
    criteria: projectState.active,
    saved: mergedContinuSavedFilters(settings, projectRoot),
  };
}

function ensureWorkspaceEntry(settings: FeuilletsSettings, projectRoot: string, workspaceFolder: TFolder): FolderWorkspaceConfig | null {
  const scopeKey = folderPathToWorkspaceScope(projectRoot, workspaceFolder.path);
  if (!scopeKey) return null;
  const meta = (settings.projectMeta ??= {})[projectRoot] ??= {};
  return (meta.folderWorkspaces ??= {})[scopeKey] ??= { version: 1 };
}

export function writeContinuOrder(
  app: App,
  settings: FeuilletsSettings,
  scope: CompileScope | null,
  order: ContinuOrder,
): void {
  const projectRoot = scope?.projectRoot ?? settings.projectFolder ?? "";
  if (!projectRoot) return;
  const normalized = normalizeContinuOrder(order);
  const workspaceFolder = resolveContinuPreferenceWorkspace(app, settings, scope);
  if (workspaceFolder) {
    const target = ensureWorkspaceEntry(settings, projectRoot, workspaceFolder);
    if (!target) return;
    target.continuOrder = normalized;
    return;
  }
  settings.projectMeta ??= {};
  const meta = settings.projectMeta[projectRoot] ??= {};
  if (normalized === "binder") delete meta.continuOrder;
  else meta.continuOrder = normalized;
}

export function writeContinuFilter(
  app: App,
  settings: FeuilletsSettings,
  scope: CompileScope | null,
  criteria: Partial<SheetFilterCriteria>,
  replace = false,
): void {
  const projectRoot = scope?.projectRoot ?? settings.projectFolder ?? "";
  if (!projectRoot) return;
  const workspaceFolder = resolveContinuPreferenceWorkspace(app, settings, scope);
  const current = replace ? {} : readContinuPreferences(app, settings, scope).criteria;
  const merged = normalizeSheetFilters("continu", { ...current, ...criteria });
  if (workspaceFolder) {
    const target = ensureWorkspaceEntry(settings, projectRoot, workspaceFolder);
    if (!target) return;
    // An explicit empty filter overrides any inherited filter.
    target.continuFilter = merged;
    return;
  }
  const state = projectSheetFilterState(settings, projectRoot, "continu");
  writeProjectSheetFilterState(settings, projectRoot, "continu", { ...state, active: merged });
}

export function writeContinuSavedFilters(
  settings: FeuilletsSettings,
  projectRoot: string,
  saved: SavedSheetFilter[],
): void {
  if (!projectRoot) return;
  const state = projectSheetFilterState(settings, projectRoot, "continu");
  writeProjectSheetFilterState(settings, projectRoot, "continu", { ...state, saved });
}

export interface ContinuFilterDeps {
  app: App;
  settings: FeuilletsSettings;
  projectRoot: string;
  fmOf?: (file: TFile) => SceneFrontmatter;
  labelsOf?: (file: TFile) => string[];
  tagsOf?: (file: TFile) => string[];
  wordCountOf?: (file: TFile) => Promise<number>;
  now?: Date;
  language?: string;
}

/**
 * Filters `files` using the exact shared criteria and matchers used by Plan/Board.
 * Avoids reading file contents unless a `progress` criterion is active.
 */
export async function filterContinuFiles(
  files: readonly TFile[],
  criteria: Partial<SheetFilterCriteria>,
  deps: ContinuFilterDeps,
): Promise<TFile[]> {
  const active = normalizeSheetFilters("continu", criteria);
  if (!hasActiveContinuFilter(active)) return [...files];

  const { app, settings, projectRoot } = deps;
  const language = deps.language ?? getLocale();
  const expectedStatus = active.status !== "all" ? projectSheetStatusValue(settings, projectRoot, active.status) : "all";
  const readFm = (file: TFile): SceneFrontmatter => deps.fmOf ? deps.fmOf(file) : fmOf(app, file, settings);

  const matches = createSheetMetadataMatcher(active, expectedStatus, language, deps.now);
  const result: TFile[] = [];
  for (const file of files) {
    const fm = readFm(file);
    if (!matches(fm, {
      statuses: () => workspaceStatuses(app, settings, file.parent),
      labels: () => deps.labelsOf?.(file) ?? labelsOf(app, file)
        .map((label) => canonicalLabelValue(label, workspaceLabels(app, settings, file.parent))),
      tags: () => deps.tagsOf?.(file) ?? tagsOf(app, file),
    })) continue;
    if (active.progress !== "all") {
      const parsedGoal = parseInt(String(fm.goal), 10);
      const goal = Number.isNaN(parsedGoal) ? workspaceWordGoalDefault(app, settings, file.parent) : parsedGoal;
      if (goal <= 0) continue;
      const wc = deps.wordCountOf
        ? await deps.wordCountOf(file)
        : countWords(typeof app.vault.cachedRead === "function" ? await app.vault.cachedRead(file) : await app.vault.read(file));
      const tol = workspaceTolerance(app, settings, file.parent);
      if (sheetProgressState(wc, goal, tol) !== active.progress) continue;
    }
    result.push(file);
  }
  return result;
}

/**
 * Orders `files` purely for display in Continu without touching Binder order,
 * files, or export compilation. Reuses `compareDocumentDates` with Binder index
 * tie-breaking — identical to Plan (`board-outline.ts`) and Timeline.
 */
export function orderContinuFiles(
  files: readonly TFile[],
  order: ContinuOrder,
  readFm: (file: TFile) => SceneFrontmatter,
): TFile[] {
  if (order === "binder" || files.length <= 1) return [...files];
  const direction = order === "date-desc" ? "desc" : "asc";
  const entries = files.map((file, index): { file: TFile; index: number; date: DocumentDate } => ({
    file,
    index,
    date: readDocumentDate(readFm(file).date),
  }));
  entries.sort((a, b) => compareDocumentDates(a.date, b.date, direction) || a.index - b.index);
  return entries.map((entry) => entry.file);
}

export interface ResolvedContinuDisplay {
  baseFiles: TFile[];
  files: TFile[];
  order: ContinuOrder;
  criteria: SheetFilterCriteria;
  filterActive: boolean;
  orderActive: boolean;
}

export async function resolveContinuDisplayFiles(
  app: App,
  settings: FeuilletsSettings,
  scope: CompileScope,
  preferences: Pick<ContinuPreferences, "order" | "criteria">,
  deps: Omit<ContinuFilterDeps, "app" | "settings" | "projectRoot"> = {},
): Promise<ResolvedContinuDisplay> {
  const baseFiles = resolveCompileScopeFiles(app, settings, scope);
  const criteria = normalizeSheetFilters("continu", preferences.criteria);
  const order = normalizeContinuOrder(preferences.order);
  const filterActive = hasActiveContinuFilter(criteria);
  const orderActive = order !== "binder";

  if (!filterActive && !orderActive) {
    return { baseFiles, files: baseFiles, order, criteria, filterActive, orderActive };
  }

  const readFm = (file: TFile): SceneFrontmatter => deps.fmOf ? deps.fmOf(file) : fmOf(app, file, settings);
  const filtered = filterActive
    ? await filterContinuFiles(baseFiles, criteria, { app, settings, projectRoot: scope.projectRoot, ...deps, fmOf: readFm })
    : baseFiles;
  const files = orderActive ? orderContinuFiles(filtered, order, readFm) : filtered;
  return { baseFiles, files, order, criteria, filterActive, orderActive };
}

export function formatContinuFilterSummary(
  criteria: SheetFilterCriteria,
  saved: readonly SavedSheetFilter[],
  statusValue?: (value: string) => string,
): string {
  const comparable = (value: SheetFilterCriteria): SheetFilterCriteria =>
    statusValue ? { ...value, status: statusValue(value.status) } : value;
  const activeComparable = comparable(criteria);
  const matchedPreset = saved.find((entry) => sameSheetFilters("continu", comparable(entry.criteria), activeComparable));
  if (matchedPreset) return matchedPreset.name;

  const parts: string[] = [];
  if (criteria.status !== "all") {
    const resolved = statusValue ? statusValue(criteria.status) : criteria.status;
    parts.push(resolved === "none" ? t("binder.filter.noStatus") : displayStatusValue(resolved));
  }
  if (criteria.label !== "all") {
    parts.push(criteria.label === "none" ? t("binder.filter.noLabel") : displayLabelValue(criteria.label));
  }
  if (criteria.pov !== "all") {
    parts.push(criteria.pov === "none" ? t("board.filter.noPov") : criteria.pov);
  }
  if (criteria.progress !== "all") {
    const key = criteria.progress === "hit"
      ? "binder.filter.progressHit"
      : criteria.progress === "under"
        ? "binder.filter.progressUnder"
        : "binder.filter.progressOver";
    parts.push(t(key));
  }
  if (criteria.tag) parts.push(`#${criteria.tag}`);
  if (criteria.date) {
    parts.push(criteria.date.kind === "custom"
      ? [criteria.date.from || "…", criteria.date.to || "…"].join(" – ")
      : t(`sheetFilters.date.${criteria.date.kind}`));
  }
  return parts.join(" · ");
}
