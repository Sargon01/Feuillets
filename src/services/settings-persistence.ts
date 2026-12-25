import { normalizePath } from "obsidian";
import { normalizeCarnetDefaultStyles } from "../carnet/core/default-styles.js";
import { DEFAULT_SETTINGS, type DefaultSettings } from "../default-settings.js";
import { detectLocale, type Locale } from "../i18n/index.js";
import { migrateLegacyProjectTypes, migrateLegacyTaxonomyEntries } from "./project-settings.js";
import { migrateLegacySheetFilters } from "./sheet-filters.js";
import type { TaxonomyEntry } from "./project-taxonomy.js";

export type SettingsRecord = Record<string, unknown>;

export type SettingsReadResult =
  | { kind: "ok"; record: SettingsRecord }
  | { kind: "missing" }
  | { kind: "invalid"; reason: string; error?: unknown }
  | { kind: "unavailable"; error: unknown };

export type SettingsSaveAbortReason =
  | "disk-invalid"
  | "disk-unavailable"
  | "disk-missing"
  | "conflict-snapshot-failed";

export type SettingsSaveResult =
  | { status: "saved" }
  | { status: "aborted"; reason: SettingsSaveAbortReason };

export type SettingsConflictTarget =
  | { kind: "order"; parentPath: string }
  | { kind: "projectMeta"; projectPath: string }
  | { kind: "projectOutline"; projectPath: string }
  | { kind: "projectMapKey"; projectPath: string; mapKey: string; entryKey: string }
  | { kind: "projectKey"; projectPath: string; key: string }
  | { kind: "globalSlice"; keys: readonly string[] }
  | { kind: "globalMapKey"; mapKey: string; entryKey: string }
  | { kind: "globalKey"; key: string };

export type SettingsConflictEntry = {
  unit: string;
  structural: boolean;
  target: SettingsConflictTarget;
  localValue: unknown;
  externalValue: unknown;
};

export type SettingsConflictSnapshot = {
  version: 1;
  createdAt: string;
  conflicts: SettingsConflictEntry[];
};

export type SettingsReconciliationResult = {
  merged: FeuilletsSettings;
  conflicts: SettingsConflictEntry[];
  structuralConflicts: SettingsConflictEntry[];
  changedFromLocal: boolean;
  changedFromExternal: boolean;
};

export type SettingsNormalizeOptions = {
  resolveLabels: () => readonly TaxonomyEntry[];
};

export type NormalizedSettingsResult = {
  settings: FeuilletsSettings;
  needsProjectTypeSave: boolean;
  needsSecondaryMigrationSave: boolean;
};

export type WritingColorSettings = Pick<
  DefaultSettings,
  | "writingBackgroundColor"
  | "writingTextColor"
  | "writingLightBackgroundColor"
  | "writingLightTextColor"
  | "writingDarkBackgroundColor"
  | "writingDarkTextColor"
>;

export function isSettingsRecord(value: unknown): value is SettingsRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function cloneJsonValue<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return items.map((item) => cloneJsonValue(item)) as unknown as T;
  }
  const out: SettingsRecord = {};
  for (const [key, item] of Object.entries(value as SettingsRecord)) {
    if (item !== undefined) out[key] = cloneJsonValue(item);
  }
  return out as T;
}

export function createFreshDefaultSettings(locale?: Locale): FeuilletsSettings {
  const resolved = locale ?? detectLocale();
  const fresh = cloneJsonValue(DEFAULT_SETTINGS) as unknown as FeuilletsSettings;
  const isFrench = resolved === "fr";
  fresh.liveGuillemets = isFrench;
  fresh.exportFrenchTypography = isFrench;
  fresh.epubLanguage = resolved;
  return fresh;
}

function createBaselineDefaultSettings(): FeuilletsSettings {
  const fresh = createFreshDefaultSettings();
  fresh.projectTypeMigrationVersion = 1;
  return fresh;
}

export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalStringify(item))).join(",")}]`;
  }
  const keys = Object.keys(value as SettingsRecord)
    .filter((key) => (value as SettingsRecord)[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalStringify((value as SettingsRecord)[key])}`).join(",")}}`;
}

export function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!deepEqual(left[i], right[i])) return false;
    }
    return true;
  }
  const a = left as SettingsRecord;
  const b = right as SettingsRecord;
  const aKeys = Object.keys(a).filter((k) => a[k] !== undefined);
  const bKeys = Object.keys(b).filter((k) => b[k] !== undefined);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || b[key] === undefined) return false;
    if (!deepEqual(a[key], b[key])) return false;
  }
  return true;
}

export function migrateWritingColorSettings(
  settings: WritingColorSettings,
  savedSettings: Readonly<SettingsRecord>,
): boolean {
  const fields: ReadonlyArray<readonly [
    "writingLightBackgroundColor" | "writingLightTextColor" | "writingDarkBackgroundColor" | "writingDarkTextColor",
    "writingBackgroundColor" | "writingTextColor",
  ]> = [
    ["writingLightBackgroundColor", "writingBackgroundColor"],
    ["writingLightTextColor", "writingTextColor"],
    ["writingDarkBackgroundColor", "writingBackgroundColor"],
    ["writingDarkTextColor", "writingTextColor"],
  ];
  let changed = false;
  for (const [destination, legacy] of fields) {
    if (Object.prototype.hasOwnProperty.call(savedSettings, destination)) continue;
    settings[destination] = settings[legacy];
    changed = true;
  }
  return changed;
}

/**
 * Pure normalization reproducing every historical `loadSettings()` migration
 * without touching disk or aliasing `DEFAULT_SETTINGS`.
 */
export function normalizeLoadedSettings(
  rawData: Readonly<SettingsRecord>,
  options: SettingsNormalizeOptions,
): NormalizedSettingsResult {
  const data: SettingsRecord = cloneJsonValue(rawData as SettingsRecord);
  const legacyAutoOpenPanels: Array<[string, "notes" | "research" | "journal" | "project" | "relecture"]> = [
    ["autoOpenNotes", "notes"],
    ["autoOpenResearch", "research"],
    ["autoOpenJournal", "journal"],
    ["autoOpenProject", "project"],
    ["autoOpenDocxReview", "relecture"],
    ["autoOpenProperties", "notes"],
  ];
  const hasOwn = (key: string): boolean => Object.getOwnPropertyDescriptor(data, key) !== undefined;
  const hasAutoOpenInspector = hasOwn("autoOpenInspector");
  const hasActiveRightPanelTab = hasOwn("activeRightPanelTab");
  const directLegacyPanels = legacyAutoOpenPanels
    .filter(([key]) => hasOwn(key))
    .map(([key, tab]) => [asBoolean(data[key]) === true, tab] as const);
  const historicalPanels: Array<[boolean, "notes" | "research" | "journal" | "project" | "relecture"]> = [];
  if (directLegacyPanels.length === 0) {
    if (hasOwn("autoOpenHub")) {
      const hubTab = asString(data.hubActiveTab) || "properties";
      historicalPanels.push([
        asBoolean(data.autoOpenHub) === true,
        hubTab === "research" ? "research" :
        hubTab === "progression" || hubTab === "journal" ? "journal" :
        hubTab === "project" || hubTab === "export" ? "project" : "notes",
      ]);
    }
    if (hasOwn("autoOpenProgression")) {
      historicalPanels.push([asBoolean(data.autoOpenProgression) === true, "journal"]);
    }
    if (hasOwn("autoOpenExport")) {
      historicalPanels.push([asBoolean(data.autoOpenExport) === true, "project"]);
    }
  }
  for (const [key] of legacyAutoOpenPanels) delete data[key];

  const locale = detectLocale(typeof data.language === "string" ? { language: data.language } : undefined);
  const settings: FeuilletsSettings = Object.assign(createFreshDefaultSettings(locale), data);
  // Preserve legacy pre-4.6.2 data.json files that omitted `autoRename` (whose
  // historical default was `true`), while fresh installs keep `DEFAULT_SETTINGS.autoRename = false`.
  if (Object.keys(data).length > 0 && !hasOwn("autoRename")) {
    settings.autoRename = true;
  }
  settings.showFormattingMarks = data.showFormattingMarks === true;
  settings.automaticRewriteHistory = data.automaticRewriteHistory === true;
  const historyMinutes = data.rewriteHistoryInactivityMinutes;
  settings.rewriteHistoryInactivityMinutes = typeof historyMinutes === "number" && Number.isFinite(historyMinutes)
    && historyMinutes >= 1 && historyMinutes <= 1440 ? historyMinutes : 10;
  settings.carnetDefaultStyles = normalizeCarnetDefaultStyles(settings.carnetDefaultStyles);
  settings.carnetShowFloatingToolbar = settings.carnetShowFloatingToolbar !== false;
  const writingColorsMigrated = migrateWritingColorSettings(settings, data);

  if (!hasAutoOpenInspector) {
    const migratedPanels = directLegacyPanels.length > 0 ? directLegacyPanels : historicalPanels;
    if (migratedPanels.length > 0) {
      settings.autoOpenInspector = migratedPanels.some(([enabled]) => enabled);
      if (!hasActiveRightPanelTab) {
        const activePanel = migratedPanels.find(([enabled]) => enabled);
        if (activePanel) settings.activeRightPanelTab = activePanel[1];
      }
    }
  }

  if (Array.isArray(data.customStatuses) && data.customStatuses.length) {
    const existingNames = new Set(settings.statuses.map((s) => s.name));
    for (const name of data.customStatuses) {
      const clean = typeof name === "string" ? name.trim() : "";
      if (clean && !existingNames.has(clean)) {
        settings.statuses.push({ name: clean, color: "#888888" });
        existingNames.add(clean);
      }
    }
  }
  delete settings.customStatuses;

  if (isSettingsRecord(data.outlineCols)) {
    const cols = data.outlineCols;
    const resume = asBoolean(cols.resume);
    if (resume !== undefined && cols.summary === undefined) {
      settings.outlineCols.summary = resume;
    }
    const compiler = asBoolean(cols.compiler);
    if (compiler !== undefined && cols.compile === undefined) {
      settings.outlineCols.compile = compiler;
    }
  }
  if (isSettingsRecord(data.outlineWidths)) {
    const widths = data.outlineWidths;
    const resume = asNumber(widths.resume);
    if (resume !== undefined && widths.summary === undefined) {
      settings.outlineWidths.summary = resume;
    }
    const compiler = asNumber(widths.compiler);
    if (compiler !== undefined && widths.compile === undefined) {
      settings.outlineWidths.compile = compiler;
    }
  }

  if (settings.cardContent === "resume") settings.cardContent = "summary";
  if (settings.listPanePreviewField === "resume") settings.listPanePreviewField = "summary";

  let needsProjectTypeSave = false;
  if (settings.projectTypeMigrationVersion < 1) {
    migrateLegacyProjectTypes(settings);
    settings.projectTypeMigrationVersion = 1;
    needsProjectTypeSave = true;
  }

  const taxonomyMigrated = migrateLegacyTaxonomyEntries(settings);
  const filtersMigrated = migrateLegacySheetFilters(
    settings,
    normalizePath(settings.projectFolder ?? ""),
    options.resolveLabels,
  );
  const needsSecondaryMigrationSave = taxonomyMigrated || filtersMigrated || writingColorsMigrated;

  return { settings, needsProjectTypeSave, needsSecondaryMigrationSave };
}

/**
 * Classifies one `loadData()` call without reading twice.
 * A previously persisted file that suddenly becomes `{}` (empty object) is
 * treated as suspicious/incomplete to avoid resetting projects and orders.
 */
export async function readPersistedSettings(
  loadData: () => Promise<unknown>,
  expectExistingData: boolean,
): Promise<SettingsReadResult> {
  let raw: unknown;
  try {
    raw = await loadData();
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { kind: "invalid", reason: "syntax-error", error };
    }
    return { kind: "unavailable", error };
  }
  if (raw === null || raw === undefined) {
    return { kind: "missing" };
  }
  if (!isSettingsRecord(raw)) {
    return { kind: "invalid", reason: "non-object" };
  }
  if (expectExistingData && Object.keys(raw).length === 0) {
    return { kind: "invalid", reason: "empty-object" };
  }
  return { kind: "ok", record: raw };
}

/** Direct parent folder path for grouping `folderPositions` with `orders`. */
export function parentFolderPath(path: string): string {
  const normalized = normalizePath(path);
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}

type OrderUnit = {
  order: string[] | undefined;
  positions: Record<string, number>;
};

function extractOrderUnit(settings: Readonly<SettingsRecord>, parentPath: string): OrderUnit {
  const orders = isSettingsRecord(settings.orders) ? settings.orders : {};
  const rawOrder = orders[parentPath];
  const order = Array.isArray(rawOrder)
    ? rawOrder.filter((entry): entry is string => typeof entry === "string")
    : undefined;
  const positions: Record<string, number> = {};
  const rawPositions = isSettingsRecord(settings.folderPositions) ? settings.folderPositions : {};
  for (const [childPath, pos] of Object.entries(rawPositions)) {
    if (typeof pos === "number" && parentFolderPath(childPath) === parentPath) {
      positions[childPath] = pos;
    }
  }
  return { order, positions };
}

function collectOrderParents(settings: Readonly<SettingsRecord>, target: Set<string>): void {
  if (isSettingsRecord(settings.orders)) {
    for (const parentPath of Object.keys(settings.orders)) target.add(parentPath);
  }
  if (isSettingsRecord(settings.folderPositions)) {
    for (const childPath of Object.keys(settings.folderPositions)) target.add(parentFolderPath(childPath));
  }
}

function pickThreeWay<T>(
  baseVal: T,
  localVal: T,
  extVal: T,
  unit: string,
  target: SettingsConflictTarget,
  structural: boolean,
  conflicts: SettingsConflictEntry[],
): T {
  if (deepEqual(localVal, extVal)) return cloneJsonValue(localVal);
  if (deepEqual(localVal, baseVal)) return cloneJsonValue(extVal);
  if (deepEqual(extVal, baseVal)) return cloneJsonValue(localVal);
  conflicts.push({
    unit,
    structural,
    target,
    localValue: cloneJsonValue(localVal),
    externalValue: cloneJsonValue(extVal),
  });
  return cloneJsonValue(extVal);
}

function reconcileAtomicMap(
  baseMap: Readonly<SettingsRecord> | undefined,
  localMap: Readonly<SettingsRecord> | undefined,
  extMap: Readonly<SettingsRecord> | undefined,
  unitPrefix: string,
  targetForKey: (entryKey: string) => SettingsConflictTarget,
  fallbackTarget: SettingsConflictTarget,
  structural: boolean,
  conflicts: SettingsConflictEntry[],
): SettingsRecord | undefined {
  const keys = new Set<string>([
    ...Object.keys(baseMap ?? {}),
    ...Object.keys(localMap ?? {}),
    ...Object.keys(extMap ?? {}),
  ]);
  if (keys.size === 0) {
    return pickThreeWay(baseMap, localMap, extMap, unitPrefix, fallbackTarget, structural, conflicts);
  }
  const merged: SettingsRecord = {};
  for (const key of keys) {
    const chosen = pickThreeWay(
      baseMap?.[key],
      localMap?.[key],
      extMap?.[key],
      `${unitPrefix}:${key}`,
      targetForKey(key),
      structural,
      conflicts,
    );
    if (chosen !== undefined) merged[key] = chosen;
  }
  return merged;
}

const PROJECT_OUTLINE_UNIT_KEYS = [
  "outlineCols",
  "outlineColumnOrder",
  "outlineProperties",
  "outlineSort",
  "dateDisplayFormat",
  "hiddenBoardModes",
] as const;

const PROJECT_STRUCTURAL_KEYS = new Set<string>([
  "type",
  "level1Role",
  "planningField",
  "newSheetIncludeSources",
  "propertyMap",
  "projectComposition",
  "narrativeState",
  "statuses",
  "labels",
  "name",
  "author",
  "fullPageCover",
  "citekeyBibliographyPath",
  "citekeyCslPath",
  "pandocBibliographyPath",
  "citationStyle",
  "citationLocale",
]);

function extractKeysSlice(record: Readonly<SettingsRecord> | undefined, keys: readonly string[]): SettingsRecord {
  const out: SettingsRecord = {};
  if (!record) return out;
  for (const key of keys) {
    if (record[key] !== undefined) out[key] = cloneJsonValue(record[key]);
  }
  return out;
}

function reconcileSingleProjectMeta(
  projectPath: string,
  baseMeta: Readonly<SettingsRecord> | undefined,
  localMeta: Readonly<SettingsRecord> | undefined,
  extMeta: Readonly<SettingsRecord> | undefined,
  conflicts: SettingsConflictEntry[],
): SettingsRecord | undefined {
  if (deepEqual(localMeta, extMeta)) return cloneJsonValue(localMeta);
  if (deepEqual(localMeta, baseMeta)) return cloneJsonValue(extMeta);
  if (deepEqual(extMeta, baseMeta)) return cloneJsonValue(localMeta);
  if (!localMeta || !extMeta) {
    // One side deleted the entire project entry while the other modified it.
    conflicts.push({
      unit: `projectMeta:${projectPath}`,
      structural: true,
      target: { kind: "projectMeta", projectPath },
      localValue: cloneJsonValue(localMeta),
      externalValue: cloneJsonValue(extMeta),
    });
    return cloneJsonValue(extMeta);
  }

  const merged: SettingsRecord = {};

  // 1. Project outline + board modes unit (coherent column visibility/order/properties/sort/date)
  const chosenOutline = pickThreeWay(
    extractKeysSlice(baseMeta, PROJECT_OUTLINE_UNIT_KEYS),
    extractKeysSlice(localMeta, PROJECT_OUTLINE_UNIT_KEYS),
    extractKeysSlice(extMeta, PROJECT_OUTLINE_UNIT_KEYS),
    `projectMeta:${projectPath}:outline`,
    { kind: "projectOutline", projectPath },
    true,
    conflicts,
  );
  for (const key of PROJECT_OUTLINE_UNIT_KEYS) {
    if (chosenOutline[key] !== undefined) merged[key] = chosenOutline[key];
  }

  // 2. Folder workspaces & ouvrage roots (atomic per relative folder scope)
  const workspaces = reconcileAtomicMap(
    isSettingsRecord(baseMeta?.folderWorkspaces) ? baseMeta.folderWorkspaces : undefined,
    isSettingsRecord(localMeta.folderWorkspaces) ? localMeta.folderWorkspaces : undefined,
    isSettingsRecord(extMeta.folderWorkspaces) ? extMeta.folderWorkspaces : undefined,
    `projectMeta:${projectPath}:folderWorkspaces`,
    (entryKey) => ({ kind: "projectMapKey", projectPath, mapKey: "folderWorkspaces", entryKey }),
    { kind: "projectKey", projectPath, key: "folderWorkspaces" },
    true,
    conflicts,
  );
  if (workspaces && Object.keys(workspaces).length > 0) merged.folderWorkspaces = workspaces;

  // 3. Carnet associations (atomic per registration id/key)
  for (const carnetKey of ["folderCarnets", "sheetCarnets"] as const) {
    const reconciled = reconcileAtomicMap(
      isSettingsRecord(baseMeta?.[carnetKey]) ? baseMeta[carnetKey] : undefined,
      isSettingsRecord(localMeta[carnetKey]) ? localMeta[carnetKey] : undefined,
      isSettingsRecord(extMeta[carnetKey]) ? extMeta[carnetKey] : undefined,
      `projectMeta:${projectPath}:${carnetKey}`,
      (entryKey) => ({ kind: "projectMapKey", projectPath, mapKey: carnetKey, entryKey }),
      { kind: "projectKey", projectPath, key: carnetKey },
      true,
      conflicts,
    );
    if (reconciled && Object.keys(reconciled).length > 0) merged[carnetKey] = reconciled;
  }

  // 4. Sheet filters (atomic per scope: binder/board/arcs/continu)
  const sheetFilters = reconcileAtomicMap(
    isSettingsRecord(baseMeta?.sheetFilters) ? baseMeta.sheetFilters : undefined,
    isSettingsRecord(localMeta.sheetFilters) ? localMeta.sheetFilters : undefined,
    isSettingsRecord(extMeta.sheetFilters) ? extMeta.sheetFilters : undefined,
    `projectMeta:${projectPath}:sheetFilters`,
    (entryKey) => ({ kind: "projectMapKey", projectPath, mapKey: "sheetFilters", entryKey }),
    { kind: "projectKey", projectPath, key: "sheetFilters" },
    false,
    conflicts,
  );
  if (sheetFilters && Object.keys(sheetFilters).length > 0) merged.sheetFilters = sheetFilters;

  // 5. Research links & external research (atomic per folder/key)
  for (const resKey of ["researchFolderLinks", "externalResearch"] as const) {
    const reconciled = reconcileAtomicMap(
      isSettingsRecord(baseMeta?.[resKey]) ? baseMeta[resKey] : undefined,
      isSettingsRecord(localMeta[resKey]) ? localMeta[resKey] : undefined,
      isSettingsRecord(extMeta[resKey]) ? extMeta[resKey] : undefined,
      `projectMeta:${projectPath}:${resKey}`,
      (entryKey) => ({ kind: "projectMapKey", projectPath, mapKey: resKey, entryKey }),
      { kind: "projectKey", projectPath, key: resKey },
      true,
      conflicts,
    );
    if (reconciled && Object.keys(reconciled).length > 0) merged[resKey] = reconciled;
  }

  // 6. Journal daily stats (atomic per calendar date; no heuristic merge of {start, latest})
  const journalStats = reconcileAtomicMap(
    isSettingsRecord(baseMeta?.journalStats) ? baseMeta.journalStats : undefined,
    isSettingsRecord(localMeta.journalStats) ? localMeta.journalStats : undefined,
    isSettingsRecord(extMeta.journalStats) ? extMeta.journalStats : undefined,
    `projectMeta:${projectPath}:journalStats`,
    (entryKey) => ({ kind: "projectMapKey", projectPath, mapKey: "journalStats", entryKey }),
    { kind: "projectKey", projectPath, key: "journalStats" },
    false,
    conflicts,
  );
  if (journalStats && Object.keys(journalStats).length > 0) merged.journalStats = journalStats;

  // 7. Remaining scalar/atomic keys inside ProjectMeta
  const handled = new Set<string>([
    ...PROJECT_OUTLINE_UNIT_KEYS,
    "folderWorkspaces",
    "folderCarnets",
    "sheetCarnets",
    "sheetFilters",
    "researchFolderLinks",
    "externalResearch",
    "journalStats",
  ]);
  const otherKeys = new Set<string>([
    ...Object.keys(baseMeta ?? {}),
    ...Object.keys(localMeta),
    ...Object.keys(extMeta),
  ]);
  for (const key of otherKeys) {
    if (handled.has(key)) continue;
    const chosen = pickThreeWay(
      baseMeta?.[key],
      localMeta[key],
      extMeta[key],
      `projectMeta:${projectPath}:${key}`,
      { kind: "projectKey", projectPath, key },
      PROJECT_STRUCTURAL_KEYS.has(key),
      conflicts,
    );
    if (chosen !== undefined) merged[key] = chosen;
  }

  return merged;
}

const GLOBAL_OUTLINE_UNIT_KEYS = ["outlineCols", "outlineWidths"] as const;
const GLOBAL_NARRATIVE_UNIT_KEYS = ["filPlaceholders", "filOrigins", "filResolved"] as const;

const GLOBAL_STRUCTURAL_KEYS = new Set<string>([
  "projects",
  "projectFolder",
  "level1Role",
  "chapterNumbering",
  "sceneNumbering",
  "autoRename",
  "renamePrefix",
  "insertFolderTitles",
  "insertTitles",
  "insertSceneTitles",
  "separator",
  "footnoteRenumberOnCompile",
  "compilePresets",
  "activePreset",
  "statuses",
  "labels",
  "editorialPackets",
  "manuscriptTitle",
  "manuscriptAuthor",
  "epubLanguage",
  "exportTemplate",
  "exportTemplatesCustom",
]);

const GLOBAL_PER_KEY_MAPS: ReadonlyArray<{ key: string; structural: boolean }> = [
  { key: "folderGoals", structural: true },
  { key: "researchOrder", structural: true },
  { key: "editorialDocuments", structural: true },
  { key: "presentationThemes", structural: true },
  { key: "carnetDefaultStyles", structural: true },
  { key: "collapsed", structural: false },
  { key: "notesPinned", structural: false },
  { key: "docxReviewResolved", structural: false },
  { key: "stats", structural: false },
];

/**
 * Semantic 3-way reconciliation between `baseline` (last state known to match
 * disk), `local` (in-memory state), and `external` (current disk state).
 */
export function reconcileSettings(
  baseline: FeuilletsSettings,
  local: FeuilletsSettings,
  external: FeuilletsSettings,
): SettingsReconciliationResult {
  const conflicts: SettingsConflictEntry[] = [];
  const mergedRecord: SettingsRecord = {};

  const baseRec = baseline as unknown as SettingsRecord;
  const localRec = local as unknown as SettingsRecord;
  const extRec = external as unknown as SettingsRecord;

  // 1. Coherent Order + FolderPositions units grouped by direct parent folder
  const orderParents = new Set<string>();
  collectOrderParents(baseline, orderParents);
  collectOrderParents(local, orderParents);
  collectOrderParents(external, orderParents);

  const mergedOrders: Record<string, string[]> = {};
  const mergedPositions: Record<string, number> = {};
  for (const parentPath of orderParents) {
    const chosen = pickThreeWay(
      extractOrderUnit(baseline, parentPath),
      extractOrderUnit(local, parentPath),
      extractOrderUnit(external, parentPath),
      `orders:${parentPath}`,
      { kind: "order", parentPath },
      true,
      conflicts,
    );
    if (chosen.order !== undefined) mergedOrders[parentPath] = chosen.order;
    for (const [childPath, pos] of Object.entries(chosen.positions)) {
      mergedPositions[childPath] = pos;
    }
  }
  mergedRecord.orders = mergedOrders;
  mergedRecord.folderPositions = mergedPositions;

  // 2. Per-project metadata reconciled by semantic groups
  const baseProjects = isSettingsRecord(baseRec.projectMeta) ? baseRec.projectMeta : {};
  const localProjects = isSettingsRecord(localRec.projectMeta) ? localRec.projectMeta : {};
  const extProjects = isSettingsRecord(extRec.projectMeta) ? extRec.projectMeta : {};
  const projectPaths = new Set<string>([
    ...Object.keys(baseProjects),
    ...Object.keys(localProjects),
    ...Object.keys(extProjects),
  ]);
  const mergedProjectMeta: SettingsRecord = {};
  for (const projectPath of projectPaths) {
    const chosen = reconcileSingleProjectMeta(
      projectPath,
      isSettingsRecord(baseProjects[projectPath]) ? baseProjects[projectPath] : undefined,
      isSettingsRecord(localProjects[projectPath]) ? localProjects[projectPath] : undefined,
      isSettingsRecord(extProjects[projectPath]) ? extProjects[projectPath] : undefined,
      conflicts,
    );
    if (chosen !== undefined) mergedProjectMeta[projectPath] = chosen;
  }
  mergedRecord.projectMeta = mergedProjectMeta;

  // 3. Global outline columns + widths unit
  const chosenGlobalOutline = pickThreeWay(
    extractKeysSlice(baseRec, GLOBAL_OUTLINE_UNIT_KEYS),
    extractKeysSlice(localRec, GLOBAL_OUTLINE_UNIT_KEYS),
    extractKeysSlice(extRec, GLOBAL_OUTLINE_UNIT_KEYS),
    "global:outline",
    { kind: "globalSlice", keys: GLOBAL_OUTLINE_UNIT_KEYS },
    true,
    conflicts,
  );
  for (const key of GLOBAL_OUTLINE_UNIT_KEYS) {
    if (chosenGlobalOutline[key] !== undefined) mergedRecord[key] = chosenGlobalOutline[key];
  }

  // 4. Global narrative threads unit
  const chosenGlobalNarrative = pickThreeWay(
    extractKeysSlice(baseRec, GLOBAL_NARRATIVE_UNIT_KEYS),
    extractKeysSlice(localRec, GLOBAL_NARRATIVE_UNIT_KEYS),
    extractKeysSlice(extRec, GLOBAL_NARRATIVE_UNIT_KEYS),
    "global:narrative",
    { kind: "globalSlice", keys: GLOBAL_NARRATIVE_UNIT_KEYS },
    true,
    conflicts,
  );
  for (const key of GLOBAL_NARRATIVE_UNIT_KEYS) {
    if (chosenGlobalNarrative[key] !== undefined) mergedRecord[key] = chosenGlobalNarrative[key];
  }

  // 5. Explicit per-key maps
  const handledTopKeys = new Set<string>([
    "orders",
    "folderPositions",
    "projectMeta",
    ...GLOBAL_OUTLINE_UNIT_KEYS,
    ...GLOBAL_NARRATIVE_UNIT_KEYS,
  ]);
  for (const { key, structural } of GLOBAL_PER_KEY_MAPS) {
    handledTopKeys.add(key);
    const reconciled = reconcileAtomicMap(
      isSettingsRecord(baseRec[key]) ? baseRec[key] : undefined,
      isSettingsRecord(localRec[key]) ? localRec[key] : undefined,
      isSettingsRecord(extRec[key]) ? extRec[key] : undefined,
      key,
      (entryKey) => ({ kind: "globalMapKey", mapKey: key, entryKey }),
      { kind: "globalKey", key },
      structural,
      conflicts,
    );
    mergedRecord[key] = reconciled ?? {};
  }

  // 6. All remaining top-level keys (atomic)
  const topKeys = new Set<string>([
    ...Object.keys(baseRec),
    ...Object.keys(localRec),
    ...Object.keys(extRec),
  ]);
  for (const key of topKeys) {
    if (handledTopKeys.has(key)) continue;
    const chosen = pickThreeWay(
      baseRec[key],
      localRec[key],
      extRec[key],
      key,
      { kind: "globalKey", key },
      GLOBAL_STRUCTURAL_KEYS.has(key),
      conflicts,
    );
    if (chosen !== undefined) mergedRecord[key] = chosen;
  }

  const merged = mergedRecord as unknown as FeuilletsSettings;
  const structuralConflicts = conflicts.filter((entry) => entry.structural);
  return {
    merged,
    conflicts,
    structuralConflicts,
    changedFromLocal: !deepEqual(merged, local),
    changedFromExternal: !deepEqual(merged, external),
  };
}

/**
 * Updates `target` in place so views, closures, and extensions holding the root
 * `plugin.settings` object (or top-level container references) never detach.
 */
export function syncRecordInPlace(target: SettingsRecord, next: Readonly<SettingsRecord>): void {
  for (const key of Object.keys(target)) {
    if (!Object.prototype.hasOwnProperty.call(next, key) || next[key] === undefined) {
      delete target[key];
    }
  }
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) continue;
    const existing = target[key];
    if (isSettingsRecord(existing) && isSettingsRecord(value)) {
      syncRecordInPlace(existing, value);
    } else {
      target[key] = cloneJsonValue(value);
    }
  }
}

const PROJECT_ATOMIC_MAP_KEYS = [
  "folderWorkspaces",
  "folderCarnets",
  "sheetCarnets",
  "sheetFilters",
  "researchFolderLinks",
  "externalResearch",
  "journalStats",
] as const;

function applyOrderUnitInPlace(live: SettingsRecord, parentPath: string, nextUnit: OrderUnit): void {
  const orders = ensureNestedRecord(live, "orders");
  const positions = ensureNestedRecord(live, "folderPositions");
  if (nextUnit.order === undefined) {
    delete orders[parentPath];
  } else {
    orders[parentPath] = cloneJsonValue(nextUnit.order);
  }
  for (const childPath of Object.keys(positions)) {
    if (parentFolderPath(childPath) === parentPath) delete positions[childPath];
  }
  for (const [childPath, pos] of Object.entries(nextUnit.positions)) {
    positions[childPath] = pos;
  }
}

function applyKeysSliceInPlace(
  live: SettingsRecord,
  snap: Readonly<SettingsRecord>,
  next: Readonly<SettingsRecord>,
  keys: readonly string[],
): void {
  const liveSlice = extractKeysSlice(live, keys);
  const snapSlice = extractKeysSlice(snap, keys);
  const nextSlice = extractKeysSlice(next, keys);
  if (deepEqual(snapSlice, nextSlice)) return;
  if (!deepEqual(liveSlice, snapSlice)) return;
  for (const key of keys) {
    const nextVal = nextSlice[key];
    if (nextVal === undefined) delete live[key];
    else live[key] = cloneJsonValue(nextVal);
  }
}

function applyAtomicMapUpdatesInPlace(
  liveMap: SettingsRecord,
  snapMap: Readonly<SettingsRecord>,
  nextMap: Readonly<SettingsRecord>,
): void {
  const allKeys = new Set<string>([
    ...Object.keys(liveMap),
    ...Object.keys(snapMap),
    ...Object.keys(nextMap),
  ]);
  for (const key of allKeys) {
    const liveVal = liveMap[key];
    const snapVal = snapMap[key];
    const nextVal = nextMap[key];
    if (deepEqual(snapVal, nextVal)) continue;
    if (!deepEqual(liveVal, snapVal)) continue;
    if (nextVal === undefined) delete liveMap[key];
    else liveMap[key] = cloneJsonValue(nextVal);
  }
}

function applyProjectMetaUpdatesInPlace(
  liveMeta: SettingsRecord,
  snapMeta: Readonly<SettingsRecord>,
  nextMeta: Readonly<SettingsRecord>,
): void {
  applyKeysSliceInPlace(liveMeta, snapMeta, nextMeta, PROJECT_OUTLINE_UNIT_KEYS);

  const handled = new Set<string>([...PROJECT_OUTLINE_UNIT_KEYS, ...PROJECT_ATOMIC_MAP_KEYS]);
  for (const mapKey of PROJECT_ATOMIC_MAP_KEYS) {
    const liveVal = liveMeta[mapKey];
    const snapVal = snapMeta[mapKey];
    const nextVal = nextMeta[mapKey];
    if (deepEqual(snapVal, nextVal)) continue;
    if (isSettingsRecord(liveVal) && isSettingsRecord(snapVal) && isSettingsRecord(nextVal)) {
      applyAtomicMapUpdatesInPlace(liveVal, snapVal, nextVal);
    } else if (deepEqual(liveVal, snapVal)) {
      if (nextVal === undefined) delete liveMeta[mapKey];
      else liveMeta[mapKey] = cloneJsonValue(nextVal);
    }
  }

  const otherKeys = new Set<string>([
    ...Object.keys(liveMeta),
    ...Object.keys(snapMeta),
    ...Object.keys(nextMeta),
  ]);
  for (const key of otherKeys) {
    if (handled.has(key)) continue;
    const liveVal = liveMeta[key];
    const snapVal = snapMeta[key];
    const nextVal = nextMeta[key];
    if (deepEqual(snapVal, nextVal)) continue;
    if (!deepEqual(liveVal, snapVal)) continue;
    if (nextVal === undefined) delete liveMeta[key];
    else liveMeta[key] = cloneJsonValue(nextVal);
  }
}

/**
 * Applies reconciled changes from `next` onto `live` ONLY for semantic units
 * that were NOT concurrently mutated in `live` since `snapshotBeforeAwait`.
 * Preserves atomic units (e.g., `orders[parent]` + its `folderPositions`,
 * outline slices, narrative slices, per-key map entries) without tearing.
 */
export function applyNonOverlappingUpdatesInPlace(
  live: SettingsRecord,
  snapshotBeforeAwait: Readonly<SettingsRecord>,
  next: Readonly<SettingsRecord>,
): void {
  // 1. Atomic Order + FolderPositions units grouped by direct parent folder
  const orderParents = new Set<string>();
  collectOrderParents(live, orderParents);
  collectOrderParents(snapshotBeforeAwait, orderParents);
  collectOrderParents(next, orderParents);
  for (const parentPath of orderParents) {
    const liveUnit = extractOrderUnit(live, parentPath);
    const snapUnit = extractOrderUnit(snapshotBeforeAwait, parentPath);
    const nextUnit = extractOrderUnit(next, parentPath);
    if (deepEqual(snapUnit, nextUnit)) continue;
    if (deepEqual(liveUnit, snapUnit)) {
      applyOrderUnitInPlace(live, parentPath, nextUnit);
    }
  }

  // 2. Per-project metadata reconciled by the same semantic units
  const liveProjects = live.projectMeta;
  const snapProjects = snapshotBeforeAwait.projectMeta;
  const nextProjects = next.projectMeta;
  if (!deepEqual(snapProjects, nextProjects)) {
    if (isSettingsRecord(liveProjects) && isSettingsRecord(snapProjects) && isSettingsRecord(nextProjects)) {
      const projectPaths = new Set<string>([
        ...Object.keys(liveProjects),
        ...Object.keys(snapProjects),
        ...Object.keys(nextProjects),
      ]);
      for (const projectPath of projectPaths) {
        const liveMeta = liveProjects[projectPath];
        const snapMeta = snapProjects[projectPath];
        const nextMeta = nextProjects[projectPath];
        if (deepEqual(snapMeta, nextMeta)) continue;
        if (isSettingsRecord(liveMeta) && isSettingsRecord(snapMeta) && isSettingsRecord(nextMeta)) {
          applyProjectMetaUpdatesInPlace(liveMeta, snapMeta, nextMeta);
        } else if (deepEqual(liveMeta, snapMeta)) {
          if (nextMeta === undefined) delete liveProjects[projectPath];
          else liveProjects[projectPath] = cloneJsonValue(nextMeta);
        }
      }
    } else if (deepEqual(liveProjects, snapProjects)) {
      if (nextProjects === undefined) delete live.projectMeta;
      else live.projectMeta = cloneJsonValue(nextProjects);
    }
  }

  // 3. Global outline and narrative atomic slices
  applyKeysSliceInPlace(live, snapshotBeforeAwait, next, GLOBAL_OUTLINE_UNIT_KEYS);
  applyKeysSliceInPlace(live, snapshotBeforeAwait, next, GLOBAL_NARRATIVE_UNIT_KEYS);

  // 4. Global per-key maps (atomic per entry key)
  const handledTopKeys = new Set<string>([
    "orders",
    "folderPositions",
    "projectMeta",
    ...GLOBAL_OUTLINE_UNIT_KEYS,
    ...GLOBAL_NARRATIVE_UNIT_KEYS,
  ]);
  for (const { key } of GLOBAL_PER_KEY_MAPS) {
    handledTopKeys.add(key);
    const liveVal = live[key];
    const snapVal = snapshotBeforeAwait[key];
    const nextVal = next[key];
    if (deepEqual(snapVal, nextVal)) continue;
    if (isSettingsRecord(liveVal) && isSettingsRecord(snapVal) && isSettingsRecord(nextVal)) {
      applyAtomicMapUpdatesInPlace(liveVal, snapVal, nextVal);
    } else if (deepEqual(liveVal, snapVal)) {
      if (nextVal === undefined) delete live[key];
      else live[key] = cloneJsonValue(nextVal);
    }
  }

  // 5. All remaining top-level keys (atomic per key)
  const allKeys = new Set<string>([
    ...Object.keys(live),
    ...Object.keys(snapshotBeforeAwait),
    ...Object.keys(next),
  ]);
  for (const key of allKeys) {
    if (handledTopKeys.has(key)) continue;
    const liveVal = live[key];
    const snapVal = snapshotBeforeAwait[key];
    const nextVal = next[key];
    if (deepEqual(snapVal, nextVal)) continue;
    if (!deepEqual(liveVal, snapVal)) continue;
    if (nextVal === undefined) delete live[key];
    else live[key] = cloneJsonValue(nextVal);
  }
}

const refreshingExternalPlugins = new WeakSet<object>();

export function isRefreshingExternalSettings(plugin: object | null | undefined): boolean {
  return Boolean(plugin && refreshingExternalPlugins.has(plugin));
}

export function runWithExternalSettingsRefresh<T>(plugin: object, fn: () => T): T {
  refreshingExternalPlugins.add(plugin);
  try {
    return fn();
  } finally {
    refreshingExternalPlugins.delete(plugin);
  }
}

export function buildConflictSnapshotFilename(date: Date, suffix: string): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}h${p(date.getMinutes())}m${p(date.getSeconds())}s`;
  return `settings-conflict-${stamp}-${suffix}.json`;
}

export function buildConflictSnapshot(
  conflicts: readonly SettingsConflictEntry[],
  createdAt = new Date().toISOString(),
): SettingsConflictSnapshot {
  return {
    version: 1,
    createdAt,
    conflicts: conflicts.map((entry) => cloneJsonValue(entry)),
  };
}

function isConflictTarget(value: unknown): value is SettingsConflictTarget {
  if (!isSettingsRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "order":
      return typeof value.parentPath === "string";
    case "projectMeta":
    case "projectOutline":
      return typeof value.projectPath === "string";
    case "projectMapKey":
      return typeof value.projectPath === "string" && typeof value.mapKey === "string" && typeof value.entryKey === "string";
    case "projectKey":
      return typeof value.projectPath === "string" && typeof value.key === "string";
    case "globalSlice":
      return Array.isArray(value.keys) && value.keys.every((k) => typeof k === "string");
    case "globalMapKey":
      return typeof value.mapKey === "string" && typeof value.entryKey === "string";
    case "globalKey":
      return typeof value.key === "string";
    default:
      return false;
  }
}

export function parseConflictSnapshot(raw: unknown): SettingsConflictSnapshot | null {
  if (!isSettingsRecord(raw) || raw.version !== 1 || typeof raw.createdAt !== "string" || !Array.isArray(raw.conflicts)) {
    return null;
  }
  const entries: SettingsConflictEntry[] = [];
  for (const item of raw.conflicts) {
    if (
      !isSettingsRecord(item) ||
      typeof item.unit !== "string" ||
      typeof item.structural !== "boolean" ||
      !isConflictTarget(item.target)
    ) {
      return null;
    }
    entries.push({
      unit: item.unit,
      structural: item.structural,
      target: cloneJsonValue(item.target),
      localValue: cloneJsonValue(item.localValue),
      externalValue: cloneJsonValue(item.externalValue),
    });
  }
  return { version: 1, createdAt: raw.createdAt, conflicts: entries };
}

function ensureNestedRecord(parent: SettingsRecord, key: string): SettingsRecord {
  const existing = parent[key];
  if (isSettingsRecord(existing)) return existing;
  const created: SettingsRecord = {};
  parent[key] = created;
  return created;
}

/**
 * Selectively restores ONLY the conflicted units recorded in `snapshot` onto
 * `settings` in place, leaving all newer non-conflicting settings untouched.
 */
export function applyConflictSnapshotToSettings(
  settings: FeuilletsSettings,
  snapshot: Readonly<SettingsConflictSnapshot>,
  side: "local" | "external" = "local",
): number {
  const rec: SettingsRecord = settings;
  let applied = 0;

  for (const entry of snapshot.conflicts) {
    const value = cloneJsonValue(side === "local" ? entry.localValue : entry.externalValue);
    const target = entry.target;
    switch (target.kind) {
      case "order": {
        const orders = ensureNestedRecord(rec, "orders");
        const positions = ensureNestedRecord(rec, "folderPositions");
        for (const childPath of Object.keys(positions)) {
          if (parentFolderPath(childPath) === target.parentPath) delete positions[childPath];
        }
        if (isSettingsRecord(value)) {
          if (Array.isArray(value.order)) {
            orders[target.parentPath] = value.order.filter((name): name is string => typeof name === "string");
          } else {
            delete orders[target.parentPath];
          }
          if (isSettingsRecord(value.positions)) {
            for (const [childPath, pos] of Object.entries(value.positions)) {
              if (typeof pos === "number") positions[childPath] = pos;
            }
          }
        }
        applied += 1;
        break;
      }
      case "projectMeta": {
        const projectMeta = ensureNestedRecord(rec, "projectMeta");
        if (value === undefined) delete projectMeta[target.projectPath];
        else projectMeta[target.projectPath] = value;
        applied += 1;
        break;
      }
      case "projectOutline": {
        const meta = ensureNestedRecord(ensureNestedRecord(rec, "projectMeta"), target.projectPath);
        const slice = isSettingsRecord(value) ? value : {};
        for (const key of PROJECT_OUTLINE_UNIT_KEYS) {
          if (slice[key] === undefined) delete meta[key];
          else meta[key] = slice[key];
        }
        applied += 1;
        break;
      }
      case "projectMapKey": {
        const meta = ensureNestedRecord(ensureNestedRecord(rec, "projectMeta"), target.projectPath);
        const map = ensureNestedRecord(meta, target.mapKey);
        if (value === undefined) delete map[target.entryKey];
        else map[target.entryKey] = value;
        applied += 1;
        break;
      }
      case "projectKey": {
        const meta = ensureNestedRecord(ensureNestedRecord(rec, "projectMeta"), target.projectPath);
        if (value === undefined) delete meta[target.key];
        else meta[target.key] = value;
        applied += 1;
        break;
      }
      case "globalSlice": {
        const slice = isSettingsRecord(value) ? value : {};
        for (const key of target.keys) {
          if (slice[key] === undefined) delete rec[key];
          else rec[key] = slice[key];
        }
        applied += 1;
        break;
      }
      case "globalMapKey": {
        const map = ensureNestedRecord(rec, target.mapKey);
        if (value === undefined) delete map[target.entryKey];
        else map[target.entryKey] = value;
        applied += 1;
        break;
      }
      case "globalKey": {
        if (value === undefined) delete rec[target.key];
        else rec[target.key] = value;
        applied += 1;
        break;
      }
    }
  }
  return applied;
}

export interface SettingsPersistenceHost {
  getSettings(): FeuilletsSettings;
  setSettingsRoot(settings: FeuilletsSettings): void;
  loadData?: () => Promise<unknown>;
  saveData(data: FeuilletsSettings): Promise<void>;
  trimStats(): void;
  resolveLabels(): readonly TaxonomyEntry[];
  isUnloaded(): boolean;
  preserveConflictSnapshot(snapshot: SettingsConflictSnapshot): Promise<string | null>;
  onExternalReloadApplied(previousLanguage: string, nextLanguage: string): void;
  onPostSave(): void;
  notifyConflictPreserved(path: string, conflicts: readonly SettingsConflictEntry[]): void;
  notifyConflictAborted(conflicts: readonly SettingsConflictEntry[]): void;
  notifyDiskProtected(reason: string): void;
}

type SaveBatch = {
  promise: Promise<SettingsSaveResult>;
  voidPromise?: Promise<void>;
  resolve: (result: SettingsSaveResult) => void;
  reject: (error: unknown) => void;
};

/**
 * Serializes all settings reads, external reloads, replacements, and saves in a
 * single FIFO queue.
 *
 * Residual concurrency note: Obsidian's official Plugin API only exposes
 * `loadData()` / `saveData()` without conditional compare-and-swap (CAS) or
 * cross-device locking. Pre-write reconciliation shrinks the stale-write window
 * from an entire open session down to the local read-to-write millisecond gap,
 * while `onExternalSettingsChange()` detects any subsequent external write.
 */
export class SettingsPersistenceCoordinator {
  private baseline: FeuilletsSettings | null = null;
  private hasDiskFile = false;
  private diskStartedEmptyObject = false;
  private lastPersistedSerialized: string | null = null;
  private lastSaveResult: SettingsSaveResult | null = null;
  private queueTail: Promise<void> = Promise.resolve();
  private pendingSaveBatch: SaveBatch | null = null;
  private lastWarningSignature = "";

  constructor(private readonly host: SettingsPersistenceHost) {}

  getLastSaveResult(): SettingsSaveResult | null {
    return this.lastSaveResult;
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queueTail.then(task, task);
    this.queueTail = run.then(() => undefined, () => undefined);
    return run;
  }

  private warnOnce(signature: string, notify: () => void): void {
    if (this.lastWarningSignature === signature) return;
    this.lastWarningSignature = signature;
    notify();
  }

  private clearWarning(): void {
    this.lastWarningSignature = "";
  }

  private normalize(record: Readonly<SettingsRecord>): NormalizedSettingsResult {
    return normalizeLoadedSettings(record, { resolveLabels: () => this.host.resolveLabels() });
  }

  /** Initial load during `onload()`. Runs historical migrations once on valid persisted data. */
  async loadInitial(): Promise<void> {
    return this.enqueue(async () => {
      const read = this.host.loadData
        ? await readPersistedSettings(this.host.loadData, false)
        : ({ kind: "missing" } as const);
      if (read.kind === "missing") {
        const fresh = createBaselineDefaultSettings();
        // Keep new installs cleanly marked at current migration version in memory
        // without creating an unnecessary empty data.json on first startup.
        this.host.setSettingsRoot(fresh);
        this.baseline = cloneJsonValue(fresh);
        this.hasDiskFile = false;
        this.lastPersistedSerialized = null;
        this.clearWarning();
        return;
      }

      if (read.kind === "invalid" || read.kind === "unavailable") {
        const fresh = createBaselineDefaultSettings();
        this.host.setSettingsRoot(fresh);
        // Protect disk and retain defaults as reconciliation baseline so if disk
        // becomes readable again before onExternalSettingsChange(), a local save
        // reconciles against recovered data instead of overwriting it with defaults.
        this.baseline = cloneJsonValue(fresh);
        this.hasDiskFile = true;
        this.lastPersistedSerialized = null;
        console.warn("Feuillets: unreadable settings file on startup", read);
        this.warnOnce(`startup:${read.kind}`, () => this.host.notifyDiskProtected(read.kind));
        return;
      }

      const normalized = this.normalize(read.record);
      this.host.setSettingsRoot(normalized.settings);
      this.hasDiskFile = true;
      this.diskStartedEmptyObject = Object.keys(read.record).length === 0;
      this.clearWarning();

      if (normalized.needsProjectTypeSave || normalized.needsSecondaryMigrationSave) {
        const toWrite = cloneJsonValue(normalized.settings);
        await this.host.saveData(toWrite);
        this.baseline = cloneJsonValue(toWrite);
        this.lastPersistedSerialized = canonicalStringify(toWrite);
      } else {
        this.baseline = cloneJsonValue(normalized.settings);
        this.lastPersistedSerialized = canonicalStringify(normalized.settings);
      }
    });
  }

  /** Handles Obsidian's `onExternalSettingsChange()` with a single read and zero write-back. */
  async reloadExternal(): Promise<void> {
    return this.enqueue(async () => {
      if (this.host.isUnloaded() || !this.host.loadData) return;
      const read = await readPersistedSettings(this.host.loadData, this.hasDiskFile && !this.diskStartedEmptyObject);
      if (read.kind !== "ok") {
        console.warn("Feuillets: ignoring unreadable or missing external settings change", read);
        this.warnOnce(`external:${read.kind}`, () => this.host.notifyDiskProtected(read.kind));
        return;
      }
      if (Object.keys(read.record).length > 0) this.diskStartedEmptyObject = false;

      const normalized = this.normalize(read.record).settings;
      const serialized = canonicalStringify(normalized);
      if (this.lastPersistedSerialized !== null && serialized === this.lastPersistedSerialized) {
        // Echo of our own write: no re-render, no loop.
        this.clearWarning();
        return;
      }

      const live = this.host.getSettings();
      const previousLanguage = asString(live.language) ?? "auto";
      const localBefore = cloneJsonValue(live);
      const base = this.baseline ?? createBaselineDefaultSettings();
      const reconciliation = reconcileSettings(base, localBefore, normalized);

      if (reconciliation.structuralConflicts.length > 0) {
        const snapshotPath = await this.safePreserveConflict(reconciliation.structuralConflicts);
        if (!snapshotPath) {
          this.host.notifyConflictAborted(reconciliation.structuralConflicts);
          return;
        }
        this.host.notifyConflictPreserved(snapshotPath, reconciliation.structuralConflicts);
      }

      if (this.host.isUnloaded()) return;
      // Preserve any local mutations made during the async conflict snapshot write.
      applyNonOverlappingUpdatesInPlace(live, localBefore, reconciliation.merged);
      this.hasDiskFile = true;
      this.baseline = cloneJsonValue(normalized);
      this.lastPersistedSerialized = serialized;
      this.clearWarning();

      if (reconciliation.changedFromLocal) {
        this.host.onExternalReloadApplied(previousLanguage, asString(live.language) ?? "auto");
      }
    });
  }

  private getOrCreateSaveBatch(): SaveBatch {
    if (this.pendingSaveBatch) {
      return this.pendingSaveBatch;
    }

    let resolve!: (result: SettingsSaveResult) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<SettingsSaveResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const batch: SaveBatch = { promise, resolve, reject };
    this.pendingSaveBatch = batch;

    void this.enqueue(async () => {
      try {
        const result = await this.executeSavePass(batch);
        this.lastSaveResult = result;
        batch.resolve(result);
      } catch (error) {
        this.lastSaveResult = null;
        batch.reject(error);
      }
    });

    return batch;
  }

  /**
   * Serialized, reconciled persistence returning explicit persisted vs aborted status.
   */
  saveSettingsWithStatus(): Promise<SettingsSaveResult> {
    return this.getOrCreateSaveBatch().promise;
  }

  /**
   * Serialized, reconciled persistence for `saveSettings()`.
   * Coalesced callers share a promise that resolves ONLY after a pass that
   * snapshotted their mutations finishes, without creating an unused derived
   * promise when only `saveSettingsWithStatus()` is awaited.
   */
  saveSettings(): Promise<void> {
    const batch = this.getOrCreateSaveBatch();
    if (!batch.voidPromise) {
      batch.voidPromise = batch.promise.then(() => undefined);
    }
    return batch.voidPromise;
  }

  /** Intentional full replacement (e.g. `import-settings` command). */
  replaceAndSave(parsedRecord: Readonly<SettingsRecord>): Promise<void> {
    return this.enqueue(async () => {
      const normalized = this.normalize(parsedRecord).settings;
      const live = this.host.getSettings();
      syncRecordInPlace(live, normalized);
      this.host.trimStats();
      const toWrite = cloneJsonValue(live);
      await this.host.saveData(toWrite);
      this.hasDiskFile = true;
      this.baseline = cloneJsonValue(toWrite);
      this.lastPersistedSerialized = canonicalStringify(toWrite);
      this.lastSaveResult = { status: "saved" };
      this.clearWarning();
      this.host.onPostSave();
    });
  }

  private async executeSavePass(batch: SaveBatch): Promise<SettingsSaveResult> {
    const loadData = this.host.loadData;
    const read = loadData ? await readPersistedSettings(loadData, this.hasDiskFile && !this.diskStartedEmptyObject) : null;
    if (read && read.kind === "ok" && Object.keys(read.record).length > 0) {
      this.diskStartedEmptyObject = false;
    }

    // Detach this batch synchronously right before snapshotting `live`:
    // - mutations arriving before/during `loadData()` are captured in this pass;
    // - mutations arriving during conflict-snapshot write or `saveData()` get a new batch.
    if (this.pendingSaveBatch === batch) {
      this.pendingSaveBatch = null;
    }

    if (read && (read.kind === "invalid" || read.kind === "unavailable")) {
      console.warn("Feuillets: aborted saveSettings because settings file is unreadable", read);
      this.warnOnce(`save:${read.kind}`, () => this.host.notifyDiskProtected(read.kind));
      return { status: "aborted", reason: read.kind === "invalid" ? "disk-invalid" : "disk-unavailable" };
    }

    if (read && read.kind === "missing" && this.hasDiskFile) {
      console.warn("Feuillets: aborted saveSettings because existing settings file is temporarily missing");
      this.warnOnce("save:missing", () => this.host.notifyDiskProtected("missing"));
      return { status: "aborted", reason: "disk-missing" };
    }

    this.host.trimStats();
    const live = this.host.getSettings();
    const previousLanguage = asString(live.language) ?? "auto";
    const localSnapshot = cloneJsonValue(live);

    let toWrite: FeuilletsSettings = localSnapshot;
    let mergedExternal = false;

    if (read && read.kind === "ok") {
      const external = this.normalize(read.record).settings;
      const base = this.baseline ?? createBaselineDefaultSettings();
      if (!deepEqual(external, base)) {
        const reconciliation = reconcileSettings(base, localSnapshot, external);
        if (reconciliation.structuralConflicts.length > 0) {
          const snapshotPath = await this.safePreserveConflict(reconciliation.structuralConflicts);
          if (!snapshotPath) {
            this.host.notifyConflictAborted(reconciliation.structuralConflicts);
            return { status: "aborted", reason: "conflict-snapshot-failed" };
          }
          this.host.notifyConflictPreserved(snapshotPath, reconciliation.structuralConflicts);
        }
        toWrite = reconciliation.merged;
        mergedExternal = reconciliation.changedFromLocal;

        if (mergedExternal) {
          // Only apply external-derived updates onto semantic units not concurrently mutated during async I/O.
          applyNonOverlappingUpdatesInPlace(live, localSnapshot, toWrite);
        }
      }
    }

    await this.host.saveData(cloneJsonValue(toWrite));
    this.hasDiskFile = true;
    this.baseline = cloneJsonValue(toWrite);
    this.lastPersistedSerialized = canonicalStringify(toWrite);
    this.clearWarning();
    this.host.onPostSave();

    if (mergedExternal && !this.host.isUnloaded()) {
      this.host.onExternalReloadApplied(previousLanguage, asString(live.language) ?? "auto");
    }

    return { status: "saved" };
  }

  private async safePreserveConflict(
    conflicts: readonly SettingsConflictEntry[],
  ): Promise<string | null> {
    try {
      return await this.host.preserveConflictSnapshot(buildConflictSnapshot(conflicts));
    } catch (error) {
      console.error("Feuillets: failed to preserve settings conflict snapshot", error);
      return null;
    }
  }
}
