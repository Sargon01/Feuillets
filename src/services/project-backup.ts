import { TFile, TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";
import JSZip from "jszip";
import { ensureFolder } from "./project-files.js";
import { feuilletsAuxiliaryPath, isStructuredManuscriptRoot } from "./folder-structure.js";
import { normalizeOutlineSort, readOutlineProperties, type OutlineProperties, type OutlineSort } from "../utils/outline-columns.js";
import { normalizeDateDisplayFormat } from "../utils/document-date.js";
import { normalizeSheetFilters, readSheetFilterState } from "./sheet-filters.js";
import { normalizeContinuOrder } from "./scrivenings-view-state.js";
import { isFolderWorkspaceConfigEmpty, workspaceScopeToFolderPath } from "./folder-workspaces.js";
import { bindPortableSheetCarnets, getSheetCarnetRegistration, portableSheetCarnets, readPortableSheetCarnets, sheetCarnetOwner, type SheetCarnetRegistry } from "../carnet/core/sheet-carnets.js";
import { relativeScopeToFolderPath } from "../carnet/core/folder-carnets.js";
import { archiveCovers, buildFeuilProjectManifestSnapshot, type ExternalResearchReference } from "./feuil-project-export.js";
import { validateFeuilProjectManifest, type FeuilProjectManifest } from "./feuil-project-package.js";
import { coverImageFile, coverSettingsOwners, isFullPageCover } from "./full-page-cover.js";

/** Dossier des sauvegardes .zip automatiques d'un projet — même convention
 * que _Recherche/_Versions/_Snapshots (voisin du dossier manuscrit s'il y
 * en a un, sinon enfant du dossier projet). */
type BackupSettings = Partial<FeuilletsSettings> & {
  backupEnabled?: boolean;
  backupIntervalMinutes?: number;
  backupKeepCount?: number;
  projectMeta?: Record<string, ProjectMeta>;
};
const DEFAULT_BACKUP_KEEP_COUNT = 5;
const BACKUP_READ_CONCURRENCY = 4;
const FILTERS_ENTRY = "feuillets-project-filters.json";
const OUTLINE_ENTRY = "feuillets-outline-columns.json";
const SHEET_CARNETS_ENTRY = "feuillets-sheet-carnets.json";
export const BACKUP_MANIFEST_ENTRY = "feuillets-backup-manifest.json";
export const BACKUP_SIDECAR_ENTRIES: ReadonlySet<string> = new Set([
  BACKUP_MANIFEST_ENTRY,
  FILTERS_ENTRY,
  OUTLINE_ENTRY,
  SHEET_CARNETS_ENTRY,
]);

export type BackupManifestMetadata = {
  version: 1;
  sourceProjectRoot: string;
  externalResearchReferences: ExternalResearchReference[];
};

export type BackupManifestEnvelope = FeuilProjectManifest & {
  backup: BackupManifestMetadata;
};

export type BackupMode = "auto" | "manual";

export type BackupRunResult =
  | { status: "created"; path: string; fingerprint: string; mutatedDuringBackup: boolean; degraded: boolean }
  | { status: "skipped-disabled" }
  | { status: "skipped-interval" }
  | { status: "skipped-unchanged" }
  | { status: "skipped-busy" };

export type ProjectBackupStateEntry = {
  fingerprint: string | null;
  lastBackupAt: number;
  lastArchivePath: string;
};

type BackupStateStore = {
  version: 1;
  projects: Record<string, ProjectBackupStateEntry>;
};

export type CreateProjectBackupOptions = {
  now?: Date;
  reservedPaths?: ReadonlySet<string>;
  skipRotation?: boolean;
  createdByVersion?: string;
};

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Synchronous, zero-dependency SHA-256 hex digest (desktop + mobile safe). */
function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0; let b = h1; let c = h2; let d = h3;
    let e = h4; let f = h5; let g = h6; let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

/** Restore associations after extraction. A replacement at the same path
 * only qualifies if its Markdown bytes match the backed-up owner. */
export async function restoreBackupSheetCarnets(app: App, root: TFolder, meta: ProjectMeta | undefined, data: ArrayBuffer): Promise<SheetCarnetRegistry | null> {
  const zip = await JSZip.loadAsync(data);
  const entry = zip.file(SHEET_CARNETS_ENTRY);
  if (!entry) return null;
  const payload = JSON.parse(await entry.async("text")) as { version?: unknown; manuscriptPath?: unknown; entries?: unknown } | null;
  if (payload?.version !== 1 || typeof payload.manuscriptPath !== "string") return null;
  const portable = readPortableSheetCarnets(payload.entries);
  const verified = new Set<string>();
  for (const entry of Object.values(portable)) {
    if (!entry.attached) continue;
    const original = relativeScopeToFolderPath(payload.manuscriptPath, entry.path);
    const path = relativeScopeToFolderPath(root.path, entry.path);
    const file = path && app.vault.getAbstractFileByPath(path);
    const archived = original && zip.file(original);
    if (!path || !(file instanceof TFile) || !archived) continue;
    const expected = await archived.async("uint8array");
    const actual = new Uint8Array(await app.vault.readBinary(file));
    if (expected.length === actual.length && expected.every((byte, index) => byte === actual[index])) verified.add(path);
  }

  const restored = bindPortableSheetCarnets(app.vault, root, portable, (path) => verified.has(path));
  const existing = meta?.sheetCarnets;
  const registry = { ...existing };
  const occupied = new Set<string>();
  for (const id of Object.keys(registry)) {
    const current = getSheetCarnetRegistration(existing, id);
    if (current && sheetCarnetOwner(app.vault, root.path, current)) occupied.add(current.path);
  }
  for (const [id, incoming] of Object.entries(restored)) {
    const current = getSheetCarnetRegistration(existing, id);
    if (current && (current.movedPath || current.path !== incoming.path || occupied.has(current.path) || incoming.ownerCreatedAt === null)) continue;
    if (occupied.has(incoming.path)) incoming.ownerCreatedAt = null;
    registry[id] = incoming;
    if (incoming.ownerCreatedAt !== null) occupied.add(incoming.path);
  }
  return registry;
}

export type BackupContinuPreferences = {
  order: ContinuOrder;
  workspaces: Record<string, { order?: ContinuOrder; filter?: SheetFilterCriteria }>;
};

type BackupOutlineColumnOrder = {
  project: string[];
  workspaces: Record<string, string[]>;
  sort?: { project: OutlineSort; workspaces: Record<string, OutlineSort> };
  dateFormat?: { project: DateDisplayFormat; workspaces: Record<string, DateDisplayFormat> };
  properties?: { project: OutlineProperties; workspaces: Record<string, OutlineProperties> };
};

function isColumnOrder(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === "string");
}

export async function readBackupOutlineColumnOrder(data: ArrayBuffer): Promise<BackupOutlineColumnOrder | null> {
  const zip = await JSZip.loadAsync(data);
  const json = await zip.file(OUTLINE_ENTRY)?.async("text");
  if (!json) return null;
  const payload = JSON.parse(json) as {
    version?: unknown;
    project?: unknown;
    workspaces?: unknown;
    sort?: BackupOutlineColumnOrder["sort"];
    dateFormat?: BackupOutlineColumnOrder["dateFormat"];
    properties?: BackupOutlineColumnOrder["properties"];
  } | null;
  if (payload?.version !== 1 || !isColumnOrder(payload.project)) return null;
  const { workspaces } = payload;
  if (!workspaces || typeof workspaces !== "object" || Array.isArray(workspaces)) return null;
  const sort = payload.sort;
  const dateFormat = payload.dateFormat;
  const properties = payload.properties;
  return {
    project: payload.project,
    workspaces: Object.fromEntries(Object.entries(workspaces).filter(([, order]) => isColumnOrder(order))),
    ...(sort && typeof sort === "object" && sort.workspaces && typeof sort.workspaces === "object" && !Array.isArray(sort.workspaces)
      ? { sort: {
        project: normalizeOutlineSort(sort.project),
        workspaces: Object.fromEntries(Object.entries(sort.workspaces).map(([scope, value]) => [scope, normalizeOutlineSort(value)])),
      } } : {}),
    ...(dateFormat && typeof dateFormat === "object" && dateFormat.workspaces && typeof dateFormat.workspaces === "object" && !Array.isArray(dateFormat.workspaces)
      ? { dateFormat: {
        project: normalizeDateDisplayFormat(dateFormat.project),
        workspaces: Object.fromEntries(Object.entries(dateFormat.workspaces).map(([scope, value]) => [scope, normalizeDateDisplayFormat(value)])),
      } } : {}),
    ...(properties?.workspaces && typeof properties.workspaces === "object" && !Array.isArray(properties.workspaces)
      ? { properties: {
        project: readOutlineProperties(properties.project),
        workspaces: Object.fromEntries(Object.entries(properties.workspaces).map(([scope, value]) => [scope, readOutlineProperties(value)])),
      } } : {}),
  };
}

export function applyBackupOutlineColumnOrder(app: App, root: TFolder, meta: ProjectMeta, order: BackupOutlineColumnOrder): void {
  meta.outlineColumnOrder = [...order.project];
  const workspaces = new Map(Object.entries(meta.folderWorkspaces ?? {}));
  for (const [scope, config] of workspaces) {
    if (!config || (config.outlineColumnOrder === undefined && (!order.sort || config.outlineSort === undefined)
      && (!order.dateFormat || config.dateDisplayFormat === undefined) && (!order.properties || config.outlineProperties === undefined))) continue;
    delete config.outlineColumnOrder;
    if (order.sort) delete config.outlineSort;
    if (order.dateFormat) delete config.dateDisplayFormat;
    if (order.properties) delete config.outlineProperties;
    if (isFolderWorkspaceConfigEmpty(config)) workspaces.delete(scope);
  }
  const localSorts = new Map(Object.entries(order.sort?.workspaces ?? {}));
  const localDateFormats = new Map(Object.entries(order.dateFormat?.workspaces ?? {}));
  const localProperties = new Map(Object.entries(order.properties?.workspaces ?? {}));
  if (order.properties) {
    if (Object.keys(order.properties.project).length) meta.outlineProperties = order.properties.project;
    else delete meta.outlineProperties;
  }
  if (order.sort) meta.outlineSort = order.sort.project;
  if (order.dateFormat) {
    if (order.dateFormat.project === "long") delete meta.dateDisplayFormat;
    else meta.dateDisplayFormat = order.dateFormat.project;
  }
  for (const scope of new Set([...Object.keys(order.workspaces), ...localSorts.keys(), ...localDateFormats.keys(), ...localProperties.keys()])) {
    const path = workspaceScopeToFolderPath(root.path, scope);
    if (!path || !(app.vault.getAbstractFileByPath(path) instanceof TFolder)) continue;
    const config = workspaces.get(scope) ?? { version: 1 };
    if (Object.prototype.hasOwnProperty.call(order.workspaces, scope)) config.outlineColumnOrder = [...order.workspaces[scope]];
    const sort = localSorts.get(scope);
    if (sort !== undefined) config.outlineSort = sort;
    const dateFormat = localDateFormats.get(scope);
    if (dateFormat !== undefined) config.dateDisplayFormat = dateFormat;
    const properties = localProperties.get(scope);
    if (properties !== undefined) config.outlineProperties = properties;
    workspaces.set(scope, config);
  }
  if (workspaces.size) meta.folderWorkspaces = Object.fromEntries(workspaces);
  else delete meta.folderWorkspaces;
}

/** Read the filter payload once, with the Continu section optional for old archives. */
export async function readBackupFilterPreferences(data: ArrayBuffer): Promise<{
  filters: ProjectSheetFilters;
  continu: BackupContinuPreferences | null;
} | null> {
  const zip = await JSZip.loadAsync(data);
  const json = await zip.file(FILTERS_ENTRY)?.async("text");
  if (!json) return null;
  const payload = JSON.parse(json) as {
    version?: unknown;
    filters?: ProjectSheetFilters;
    continu?: { order?: unknown; workspaces?: unknown };
  };
  if (payload?.version !== 1 || !payload.filters || typeof payload.filters !== "object" || Array.isArray(payload.filters)) return null;
  const { binder, board, arcs, continu } = payload.filters;
  const filters: ProjectSheetFilters = {
    binder: readSheetFilterState("binder", binder),
    board: readSheetFilterState("board", board),
    arcs: readSheetFilterState("arcs", arcs),
  };
  if (continu !== undefined || payload.continu) filters.continu = readSheetFilterState("continu", continu);
  return { filters, continu: parseBackupContinuPreferences(payload.continu) };
}

export async function readBackupSheetFilters(data: ArrayBuffer): Promise<ProjectSheetFilters | null> {
  return (await readBackupFilterPreferences(data))?.filters ?? null;
}

function parseBackupContinuPreferences(value: unknown): BackupContinuPreferences | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as { order?: unknown; workspaces?: unknown };
  const rawWorkspaces = payload.workspaces;
  const workspaces = new Map<string, BackupContinuPreferences["workspaces"][string]>();
  if (rawWorkspaces && typeof rawWorkspaces === "object" && !Array.isArray(rawWorkspaces)) {
    for (const [scope, entry] of Object.entries(rawWorkspaces)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const record = entry as { order?: unknown; filter?: unknown };
      const next: { order?: ContinuOrder; filter?: SheetFilterCriteria } = {};
      if (record.order !== undefined) next.order = normalizeContinuOrder(record.order);
      if (record.filter !== undefined && typeof record.filter === "object" && record.filter !== null && !Array.isArray(record.filter)) {
        next.filter = normalizeSheetFilters("continu", record.filter);
      }
      if (next.order !== undefined || next.filter !== undefined) workspaces.set(scope, next);
    }
  }
  return {
    order: normalizeContinuOrder(payload.order),
    workspaces: Object.fromEntries(workspaces),
  };
}

export function applyBackupContinuPreferences(
  app: App,
  root: TFolder,
  meta: ProjectMeta,
  prefs: BackupContinuPreferences,
): void {
  if (prefs.order === "binder") delete meta.continuOrder;
  else meta.continuOrder = prefs.order;

  const workspaces = new Map(Object.entries(meta.folderWorkspaces ?? {}));
  for (const [scope, config] of workspaces) {
    if (!config || (config.continuOrder === undefined && config.continuFilter === undefined)) continue;
    delete config.continuOrder;
    delete config.continuFilter;
    if (isFolderWorkspaceConfigEmpty(config)) workspaces.delete(scope);
  }
  for (const [scope, entry] of Object.entries(prefs.workspaces)) {
    const path = workspaceScopeToFolderPath(root.path, scope);
    if (!path || !(app.vault.getAbstractFileByPath(path) instanceof TFolder)) continue;
    const config = workspaces.get(scope) ?? { version: 1 };
    if (entry.order !== undefined) config.continuOrder = entry.order;
    if (entry.filter !== undefined) config.continuFilter = entry.filter;
    workspaces.set(scope, config);
  }
  if (workspaces.size) meta.folderWorkspaces = Object.fromEntries(workspaces);
  else delete meta.folderWorkspaces;
}

/** Racine couverte par une sauvegarde. Seul le dossier Manuscrit d'un
 * projet Feuillets structuré remonte à son parent ; un dossier choisi tel
 * quel reste toujours sa propre racine. La racine du coffre est exclue. */
function getBackupSourceRoot(root: TFolder): TFolder {
  const parent = root.parent;
  return isStructuredManuscriptRoot(root)
    && parent instanceof TFolder
    && parent.path !== ""
    && parent.path !== "/"
    ? parent
    : root;
}

export function getBackupsRoot(app: App, root: TFolder | null | undefined): TFolder | null {
  if (!root) return null;
  const canonical = app.vault.getAbstractFileByPath(feuilletsAuxiliaryPath(root, "backups"));
  if (canonical instanceof TFolder) return canonical;
  const base = getBackupSourceRoot(root).path;
  const f = app.vault.getAbstractFileByPath(normalizePath(`${base}/_Backups`));
  return f instanceof TFolder ? f : null;
}

function isBackupOnlyFolder(folder: TFolder, skipPath: string): boolean {
  if (folder.path === skipPath) return true;
  if (!skipPath.startsWith(`${folder.path}/`)) return false;
  return folder.children.every((child) => (
    child instanceof TFolder && isBackupOnlyFolder(child, skipPath)
  ));
}

function collectBackupEntries(
  folder: TFolder,
  skipPath: string,
  files: TFile[],
  directories: TFolder[],
): void {
  for (const child of folder.children) {
    if (child.path === skipPath) continue;
    if (child instanceof TFolder) {
      if (isBackupOnlyFolder(child, skipPath)) continue;
      directories.push(child);
      collectBackupEntries(child, skipPath, files, directories);
    } else if (child instanceof TFile) {
      files.push(child);
    }
  }
}

function emptyBackupDirectories(directories: readonly TFolder[], files: readonly TFile[]): TFolder[] {
  const occupied = new Set<string>();
  for (const file of files) {
    let slash = file.path.lastIndexOf("/");
    while (slash > 0) {
      occupied.add(file.path.slice(0, slash));
      slash = file.path.lastIndexOf("/", slash - 1);
    }
  }
  return directories
    .filter((dir) => !occupied.has(dir.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function hasFullBackupManifestSettings(settings: BackupSettings): boolean {
  return Boolean(
    settings.projectMeta
    && (settings.orders !== undefined || settings.level1Role !== undefined || settings.chapterNumbering !== undefined),
  );
}

function scopedManifestSettings(root: TFolder, settings: BackupSettings): FeuilletsSettings {
  const meta = settings.projectMeta?.[root.path];
  const level1Role = meta?.level1Role === "parties" || meta?.level1Role === "chapitres"
    ? meta.level1Role
    : settings.level1Role === "parties" || settings.level1Role === "chapitres"
      ? settings.level1Role
      : "chapitres";
  return {
    ...settings,
    projectFolder: root.path,
    level1Role,
    orders: settings.orders ?? {},
    folderPositions: settings.folderPositions ?? {},
    folderGoals: settings.folderGoals ?? {},
    projectMeta: settings.projectMeta ?? {},
  } as FeuilletsSettings;
}

function newBackupPackageId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `backup-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function buildBackupManifestPayload(
  app: App,
  root: TFolder,
  base: TFolder,
  settings: BackupSettings,
  files: readonly TFile[],
  directories: readonly TFolder[],
  options: {
    now: Date;
    createdByVersion?: string;
    includeExternalCoverBinaries: boolean;
  },
): Promise<{
  envelope: BackupManifestEnvelope;
  deterministicContent: string;
  extraCoverFiles: Record<string, Uint8Array>;
} | null> {
  if (!hasFullBackupManifestSettings(settings)) return null;
  if (base.path === "" || base.path === "/") return null;

  const scoped = scopedManifestSettings(root, settings);
  const snapshot = buildFeuilProjectManifestSnapshot(
    app,
    scoped,
    options.createdByVersion?.trim() || "4.6.2",
    options.includeExternalCoverBinaries ? newBackupPackageId() : "fingerprint",
    options.includeExternalCoverBinaries ? options.now.toISOString() : "1970-01-01T00:00:00.000Z",
  );
  const { manifest, externalLinks } = snapshot;

  // Never silently copy external documentary folders into backup ZIPs:
  // keep internal project links in manifest.project.linkedResearch and record
  // external documentary associations explicitly as references.
  manifest.project.linkedResearch = manifest.project.linkedResearch.filter((item) => item.target.kind === "project");

  const registry = settings.projectMeta?.[root.path]?.sheetCarnets;
  if (registry && Object.keys(registry).length > 0) {
    manifest.project.meta.sheetCarnets = {
      version: 1,
      sourceRoot: base.path,
      entries: portableSheetCarnets(app.vault, root, registry),
    };
  }

  const extraCoverFiles: Record<string, Uint8Array> = {};
  const externalCoverStats: string[] = [];
  if (coverSettingsOwners(manifest.project.meta).some((owner) => owner.fullPageCover !== undefined)) {
    if (options.includeExternalCoverBinaries) {
      const existingFiles: Record<string, Uint8Array> = {};
      for (const file of files) existingFiles[file.path] = new Uint8Array(0);
      const dirPaths = directories.map((dir) => dir.path);
      await archiveCovers(app, manifest.project.meta, root, base, existingFiles, dirPaths, base.path);
      for (const [entryPath, data] of Object.entries(existingFiles)) {
        if (data.byteLength > 0) extraCoverFiles[entryPath] = data;
      }
    } else {
      for (const owner of coverSettingsOwners(manifest.project.meta)) {
        const cover = owner.fullPageCover;
        if (!isFullPageCover(cover)) {
          delete owner.fullPageCover;
          continue;
        }
        if (cover.path.startsWith(`${base.path}/`)) {
          owner.fullPageCover = { ...cover, path: cover.path.slice(base.path.length + 1) };
        } else {
          const coverFile = coverImageFile(app, cover.path);
          const size = typeof coverFile?.stat?.size === "number" ? coverFile.stat.size : -1;
          const mtime = typeof coverFile?.stat?.mtime === "number" ? coverFile.stat.mtime : -1;
          externalCoverStats.push(`${cover.path}\0${size}\0${mtime}`);
        }
      }
    }
  }

  if (options.includeExternalCoverBinaries) {
    validateFeuilProjectManifest(manifest);
  }

  const backup: BackupManifestMetadata = {
    version: 1,
    sourceProjectRoot: base.path,
    externalResearchReferences: externalLinks,
  };
  const envelope: BackupManifestEnvelope = { ...manifest, backup };
  const deterministicContent = JSON.stringify({
    project: manifest.project,
    backup,
    externalCoverStats,
  });
  return { envelope, deterministicContent, extraCoverFiles };
}

async function addFilesToZipBounded(app: App, zip: JSZip, files: readonly TFile[]): Promise<void> {
  let cursor = 0;
  const workerCount = Math.min(BACKUP_READ_CONCURRENCY, files.length);
  const workers: Array<Promise<void>> = [];
  for (let i = 0; i < workerCount; i += 1) {
    workers.push((async () => {
      while (cursor < files.length) {
        const index = cursor;
        cursor += 1;
        const file = files[index];
        const buf = await app.vault.readBinary(file);
        zip.file(file.path, buf);
      }
    })());
  }
  await Promise.all(workers);
}

/**
 * Builds the exact JSON metadata entries written into the ZIP archive.
 * Reused identically by `computeProjectBackupFingerprint()` so every structural
 * metadata field influencing change detection is guaranteed to be archived.
 */
function buildBackupMetadataPayloads(
  app: App,
  root: TFolder,
  settings: BackupSettings,
): Array<{ name: string; content: string }> {
  if (!settings.projectMeta) return [];
  const entries: Array<{ name: string; content: string }> = [];
  const meta = settings.projectMeta[root.path];
  if (meta?.sheetCarnets && Object.keys(meta.sheetCarnets).length) {
    entries.push({
      name: SHEET_CARNETS_ENTRY,
      content: JSON.stringify({
        version: 1,
        manuscriptPath: root.path,
        entries: portableSheetCarnets(app.vault, root, meta.sheetCarnets),
      }),
    });
  }
  const filters = meta?.sheetFilters ?? {};
  const continuWorkspaces = Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) => {
    if (!config) return [];
    const entry: { order?: ContinuOrder; filter?: SheetFilterCriteria } = {};
    if (config.continuOrder !== undefined) entry.order = normalizeContinuOrder(config.continuOrder);
    if (config.continuFilter !== undefined) {
      entry.filter = normalizeSheetFilters("continu", config.continuFilter);
    }
    return entry.order !== undefined || entry.filter !== undefined ? [[scope, entry]] : [];
  }));
  const continu: BackupContinuPreferences = {
    order: normalizeContinuOrder(meta?.continuOrder),
    workspaces: continuWorkspaces,
  };
  entries.push({
    name: FILTERS_ENTRY,
    content: JSON.stringify({ version: 1, filters, continu }),
  });

  const workspaces = Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) =>
    isColumnOrder(config?.outlineColumnOrder) ? [[scope, config.outlineColumnOrder]] : []));
  const project = isColumnOrder(meta?.outlineColumnOrder) ? meta.outlineColumnOrder : [];
  const sort = {
    project: normalizeOutlineSort(meta?.outlineSort),
    workspaces: Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) =>
      config?.outlineSort === undefined ? [] : [[scope, normalizeOutlineSort(config.outlineSort)]])),
  };
  const dateFormat = {
    project: normalizeDateDisplayFormat(meta?.dateDisplayFormat),
    workspaces: Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) =>
      config?.dateDisplayFormat === undefined ? [] : [[scope, normalizeDateDisplayFormat(config.dateDisplayFormat)]])),
  };
  const properties = {
    project: readOutlineProperties(meta?.outlineProperties),
    workspaces: Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) =>
      config?.outlineProperties === undefined ? [] : [[scope, readOutlineProperties(config.outlineProperties)]])),
  };
  entries.push({
    name: OUTLINE_ENTRY,
    content: JSON.stringify({ version: 1, project, workspaces, sort, dateFormat, properties }),
  });
  return entries;
}

/**
 * Lightweight, O(N files) change fingerprint using only in-memory `TFile.stat`
 * metadata (`path`, `size`, `mtime`) plus the exact serialized metadata payloads
 * archived into the ZIP. Performs ZERO binary reads and ZERO ZIP decompression.
 */
export function computeProjectBackupFingerprint(
  app: App,
  root: TFolder,
  settings: BackupSettings,
  backupsPathOverride?: string,
): string {
  const base = getBackupSourceRoot(root);
  const backupsPath = backupsPathOverride ?? getBackupsRoot(app, root)?.path ?? feuilletsAuxiliaryPath(root, "backups");
  const files: TFile[] = [];
  const directories: TFolder[] = [];
  collectBackupEntries(base, backupsPath, files, directories);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  directories.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const parts: string[] = [`root:${root.path}\nbase:${base.path}\n`];
  for (const dir of directories) {
    parts.push(`D\0${dir.path}\n`);
  }
  for (const file of files) {
    const size = typeof file.stat?.size === "number" ? file.stat.size : -1;
    const mtime = typeof file.stat?.mtime === "number" ? file.stat.mtime : -1;
    parts.push(`F\0${file.path}\0${size}\0${mtime}\n`);
  }
  for (const entry of buildBackupMetadataPayloads(app, root, settings)) {
    parts.push(`M\0${entry.name}\0${entry.content}\n`);
  }
  if (hasFullBackupManifestSettings(settings) && base.path !== "" && base.path !== "/") {
    try {
      const scoped = scopedManifestSettings(root, settings);
      const snapshot = buildFeuilProjectManifestSnapshot(app, scoped, "fingerprint", "fingerprint", "1970-01-01T00:00:00.000Z");
      snapshot.manifest.project.linkedResearch = snapshot.manifest.project.linkedResearch.filter((item) => item.target.kind === "project");
      const registry = settings.projectMeta?.[root.path]?.sheetCarnets;
      if (registry && Object.keys(registry).length > 0) {
        snapshot.manifest.project.meta.sheetCarnets = {
          version: 1,
          sourceRoot: base.path,
          entries: portableSheetCarnets(app.vault, root, registry),
        };
      }
      const externalCoverStats: string[] = [];
      for (const owner of coverSettingsOwners(snapshot.manifest.project.meta)) {
        const cover = owner.fullPageCover;
        if (!isFullPageCover(cover)) {
          delete owner.fullPageCover;
          continue;
        }
        if (cover.path.startsWith(`${base.path}/`)) {
          owner.fullPageCover = { ...cover, path: cover.path.slice(base.path.length + 1) };
        } else {
          const coverFile = coverImageFile(app, cover.path);
          const size = typeof coverFile?.stat?.size === "number" ? coverFile.stat.size : -1;
          const mtime = typeof coverFile?.stat?.mtime === "number" ? coverFile.stat.mtime : -1;
          externalCoverStats.push(`${cover.path}\0${size}\0${mtime}`);
        }
      }
      parts.push(`B\0${JSON.stringify({
        project: snapshot.manifest.project,
        sourceProjectRoot: base.path,
        externalResearchReferences: snapshot.externalLinks,
        externalCoverStats,
      })}\n`);
    } catch {
      // Fall back to file + legacy metadata payloads if manifest snapshot cannot be built.
    }
  }
  return sha256Hex(parts.join(""));
}

function isValidZipBuffer(data: ArrayBuffer): boolean {
  if (data.byteLength < 4) return false;
  const header = new Uint8Array(data, 0, 4);
  if (header[0] !== 0x50 || header[1] !== 0x4b) return false;
  return (header[2] === 0x03 && header[3] === 0x04) || (header[2] === 0x05 && header[3] === 0x06);
}

function allocateUniqueBackupPath(
  app: App,
  backupsPath: string,
  baseName: string,
  date: Date,
  reservedPaths?: ReadonlySet<string>,
): string {
  const existingLower = new Set<string>();
  const folder = app.vault.getAbstractFileByPath(backupsPath);
  if (folder instanceof TFolder) {
    for (const child of folder.children) existingLower.add(child.path.toLowerCase());
  }
  if (reservedPaths) {
    for (const p of reservedPaths) existingLower.add(normalizePath(p).toLowerCase());
  }

  const isOccupied = (candidate: string): boolean =>
    existingLower.has(candidate.toLowerCase()) || Boolean(app.vault.getAbstractFileByPath(candidate));

  const p = (n: number): string => String(n).padStart(2, "0");
  const minuteStamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}h${p(date.getMinutes())}`;
  const minuteCandidate = normalizePath(`${backupsPath}/${baseName} ${minuteStamp}.zip`);
  if (!isOccupied(minuteCandidate)) return minuteCandidate;

  const secondStamp = `${minuteStamp}m${p(date.getSeconds())}s`;
  const secondCandidate = normalizePath(`${backupsPath}/${baseName} ${secondStamp}.zip`);
  if (!isOccupied(secondCandidate)) return secondCandidate;

  let suffix = 2;
  while (true) {
    const candidate = normalizePath(`${backupsPath}/${baseName} ${secondStamp}-${suffix}.zip`);
    if (!isOccupied(candidate)) return candidate;
    suffix += 1;
  }
}

function latestBackupMtime(app: App, backupsPath: string): number {
  const folder = app.vault.getAbstractFileByPath(backupsPath);
  if (!(folder instanceof TFolder)) return 0;
  let latest = 0;
  for (const child of folder.children) {
    if (child instanceof TFile && child.extension === "zip") {
      const mtime = typeof child.stat?.mtime === "number" ? child.stat.mtime : 0;
      if (mtime > latest) latest = mtime;
    }
  }
  return latest;
}

/** Copie .zip de tout le projet actif (manuscrit + recherche + versions +
 * snapshots — tout ce qui vit sous le dossier de base du projet), en
 * complément des _Versions manuelles : un filet de sécurité automatique
 * si l'auteur oublie de dupliquer avant une grosse réécriture, comme la
 * sauvegarde de projet de Scrivener à la fermeture. Fait tourner la
 * rotation (settings.backupKeepCount) après écriture validée. Retourne le chemin
 * du .zip créé. */
export async function createProjectBackup(
  app: App,
  root: TFolder,
  settings: BackupSettings,
  options: CreateProjectBackupOptions = {},
): Promise<string> {
  const base = getBackupSourceRoot(root);
  const existing = getBackupsRoot(app, root);
  const backupsPath = existing?.path ?? feuilletsAuxiliaryPath(root, "backups");
  await ensureFolder(app, backupsPath);

  const zip = new JSZip();
  const files: TFile[] = [];
  const directories: TFolder[] = [];
  collectBackupEntries(base, backupsPath, files, directories);
  await addFilesToZipBounded(app, zip, files);
  for (const emptyDir of emptyBackupDirectories(directories, files)) {
    zip.file(`${emptyDir.path}/`, "", { createFolders: false, dir: true });
  }
  for (const entry of buildBackupMetadataPayloads(app, root, settings)) {
    zip.file(entry.name, entry.content);
  }
  const nowDate = options.now ?? new Date();
  const manifestPayload = await buildBackupManifestPayload(app, root, base, settings, files, directories, {
    now: nowDate,
    createdByVersion: options.createdByVersion,
    includeExternalCoverBinaries: true,
  });
  if (manifestPayload) {
    for (const [coverPath, coverData] of Object.entries(manifestPayload.extraCoverFiles)) {
      zip.file(coverPath, coverData);
    }
    zip.file(BACKUP_MANIFEST_ENTRY, JSON.stringify(manifestPayload.envelope));
  }
  const data = await zip.generateAsync({ type: "arraybuffer" });
  if (!isValidZipBuffer(data)) {
    throw new Error("Generated backup archive is empty or invalid");
  }

  const destPath = allocateUniqueBackupPath(app, backupsPath, base.name, nowDate, options.reservedPaths);
  const created = await app.vault.createBinary(destPath, data);

  // Validate the written archive BEFORE rotating or deleting any existing backup.
  const written = created instanceof TFile ? created : app.vault.getAbstractFileByPath(destPath);
  if (!(written instanceof TFile)) {
    throw new Error(`Backup archive could not be verified after write: ${destPath}`);
  }
  if (typeof written.stat?.size === "number" && written.stat.size !== data.byteLength) {
    if (app.fileManager && typeof app.fileManager.trashFile === "function") {
      await app.fileManager.trashFile(written).catch(() => undefined);
    }
    throw new Error(`Backup archive size mismatch after write (${written.stat.size} !== ${data.byteLength})`);
  }

  if (!options.skipRotation) {
    await rotateBackups(app, backupsPath, settings.backupKeepCount, destPath);
  }
  return destPath;
}

async function rotateBackups(
  app: App,
  backupsPath: string,
  keepCount: number | undefined,
  protectedPath?: string,
): Promise<void> {
  const folder = app.vault.getAbstractFileByPath(backupsPath);
  if (!(folder instanceof TFolder)) return;
  const parsed = Number(keepCount);
  const keep = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : DEFAULT_BACKUP_KEEP_COUNT;
  const protectedNorm = protectedPath ? normalizePath(protectedPath) : null;
  const zips = folder.children
    .filter((c): c is TFile => c instanceof TFile && c.extension === "zip")
    .sort((a, b) => {
      if (protectedNorm && a.path === protectedNorm && b.path !== protectedNorm) return -1;
      if (protectedNorm && b.path === protectedNorm && a.path !== protectedNorm) return 1;
      const diff = (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0);
      return diff !== 0 ? diff : b.name.localeCompare(a.name);
    });
  for (const old of zips.slice(keep)) {
    await app.fileManager.trashFile(old);
  }
}

export type ProjectBackupCoordinatorOptions = {
  app: App;
  stateFilePath: string | null;
  now?: () => number;
  onStateDegraded?: (error: unknown) => void;
  createdByVersion?: string;
};

/**
 * Coordinates automatic and manual ZIP backups per project:
 * - Skips unchanged automatic cycles (Option R1) without reading project binaries.
 * - Persists per-project backup state outside the project folder (`backup-state.json`).
 * - Falls back to in-memory state and suspends archive rotation if state persistence fails.
 * - Prevents concurrent overlapping backups per project.
 * - Detects in-flight mutations during ZIP creation so newer edits are never marked backed up.
 * - Keeps manual backups strictly unconditional.
 */
export class ProjectBackupCoordinator {
  private readonly app: App;
  private readonly stateFilePath: string | null;
  private readonly now: () => number;
  private readonly onStateDegraded?: (error: unknown) => void;
  private readonly createdByVersion?: string;
  private readonly inFlightByProject = new Map<string, Promise<BackupRunResult>>();
  private readonly memoryStateByProject = new Map<string, ProjectBackupStateEntry>();
  private readonly dirtyTokenByBasePath = new Map<string, number>();
  private readonly dirtyFlagByBasePath = new Set<string>();
  private readonly reservedPaths = new Set<string>();
  private stateWriteTail: Promise<void> = Promise.resolve();
  private degradedNotified = false;

  constructor(options: ProjectBackupCoordinatorOptions) {
    this.app = options.app;
    this.stateFilePath = options.stateFilePath ? normalizePath(options.stateFilePath) : null;
    this.now = options.now ?? (() => Date.now());
    this.onStateDegraded = options.onStateDegraded;
    this.createdByVersion = options.createdByVersion;
  }

  /** Marks a project as dirty when a non-backup file changes under its base path. */
  markProjectDirty(rootOrBase: TFolder | string): void {
    const basePath = typeof rootOrBase === "string"
      ? normalizePath(rootOrBase)
      : getBackupSourceRoot(rootOrBase).path;
    const next = (this.dirtyTokenByBasePath.get(basePath) ?? 0) + 1;
    this.dirtyTokenByBasePath.set(basePath, next);
    this.dirtyFlagByBasePath.add(basePath);
  }

  /** Marks dirty if `changedPath` lives under `root`'s backup base and outside its backup folder. */
  markPathChangedIfRelevant(root: TFolder | null | undefined, changedPath: string): void {
    if (!root || !changedPath) return;
    const norm = normalizePath(changedPath);
    const base = getBackupSourceRoot(root);
    if (norm !== base.path && !norm.startsWith(`${base.path}/`)) return;
    const backupsPath = getBackupsRoot(this.app, root)?.path ?? feuilletsAuxiliaryPath(root, "backups");
    if (norm === backupsPath || norm.startsWith(`${backupsPath}/`)) return;
    this.markProjectDirty(base.path);
  }

  private async readStateStore(): Promise<BackupStateStore> {
    const empty: BackupStateStore = { version: 1, projects: {} };
    const adapter = this.app.vault?.adapter;
    if (!this.stateFilePath || !adapter || typeof adapter.read !== "function") return empty;
    try {
      if (typeof adapter.exists === "function" && !(await adapter.exists(this.stateFilePath))) {
        return empty;
      }
      const raw = await adapter.read(this.stateFilePath);
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
      const rec = parsed as { version?: unknown; projects?: unknown };
      if (rec.version !== 1 || !rec.projects || typeof rec.projects !== "object" || Array.isArray(rec.projects)) {
        return empty;
      }
      const projects: Record<string, ProjectBackupStateEntry> = {};
      for (const [key, val] of Object.entries(rec.projects as Record<string, unknown>)) {
        if (!val || typeof val !== "object" || Array.isArray(val)) continue;
        const entry = val as { fingerprint?: unknown; lastBackupAt?: unknown; lastArchivePath?: unknown };
        if (
          (entry.fingerprint === null || typeof entry.fingerprint === "string") &&
          typeof entry.lastBackupAt === "number" &&
          Number.isFinite(entry.lastBackupAt) &&
          typeof entry.lastArchivePath === "string"
        ) {
          projects[key] = {
            fingerprint: entry.fingerprint,
            lastBackupAt: entry.lastBackupAt,
            lastArchivePath: entry.lastArchivePath,
          };
        }
      }
      return { version: 1, projects };
    } catch {
      return empty;
    }
  }

  private writeStateEntry(
    projectKey: string,
    entry: ProjectBackupStateEntry,
  ): Promise<{ ok: true } | { ok: false; error: unknown }> {
    if (!this.stateFilePath) {
      return Promise.resolve({ ok: true });
    }
    const adapter = this.app.vault?.adapter;
    if (!adapter || typeof adapter.write !== "function") {
      const error = new Error("Vault adapter does not support writing backup state");
      console.warn("Feuillets: failed to persist backup state", error);
      return Promise.resolve({ ok: false, error });
    }
    const statePath = this.stateFilePath;
    const task = async (): Promise<{ ok: true } | { ok: false; error: unknown }> => {
      try {
        const store = await this.readStateStore();
        store.projects[projectKey] = entry;
        const slash = statePath.lastIndexOf("/");
        if (slash > 0 && typeof adapter.mkdir === "function") {
          const dir = statePath.slice(0, slash);
          const exists = typeof adapter.exists === "function" ? await adapter.exists(dir) : false;
          if (!exists) await adapter.mkdir(dir);
        }
        await adapter.write(statePath, JSON.stringify(store, null, 2));
        return { ok: true };
      } catch (error) {
        console.warn("Feuillets: failed to persist backup state", error);
        return { ok: false, error };
      }
    };
    const next = this.stateWriteTail.then(task, task);
    this.stateWriteTail = next.then(() => undefined, () => undefined);
    return next;
  }

  async runBackup(
    root: TFolder,
    settings: BackupSettings,
    options: { mode: BackupMode },
  ): Promise<BackupRunResult> {
    const projectKey = root.path;
    const existingInFlight = this.inFlightByProject.get(projectKey);
    if (existingInFlight) {
      if (options.mode === "auto") {
        return { status: "skipped-busy" };
      }
      await existingInFlight.catch(() => undefined);
      // Re-check if another manual backup queued ahead of us.
      while (this.inFlightByProject.has(projectKey)) {
        await this.inFlightByProject.get(projectKey)?.catch(() => undefined);
      }
    }

    const promise = this.executeBackup(root, settings, options.mode);
    this.inFlightByProject.set(projectKey, promise);
    try {
      return await promise;
    } finally {
      if (this.inFlightByProject.get(projectKey) === promise) {
        this.inFlightByProject.delete(projectKey);
      }
    }
  }

  private async executeBackup(
    root: TFolder,
    settings: BackupSettings,
    mode: BackupMode,
  ): Promise<BackupRunResult> {
    if (mode === "auto" && settings.backupEnabled === false) {
      return { status: "skipped-disabled" };
    }

    const projectKey = root.path;
    const base = getBackupSourceRoot(root);
    const backupsPath = getBackupsRoot(this.app, root)?.path ?? feuilletsAuxiliaryPath(root, "backups");
    const nowMs = this.now();

    const store = await this.readStateStore();
    const diskEntry = store.projects[projectKey];
    const memEntry = this.memoryStateByProject.get(projectKey);
    const prevEntry = diskEntry && memEntry
      ? (memEntry.lastBackupAt >= diskEntry.lastBackupAt ? memEntry : diskEntry)
      : (memEntry ?? diskEntry);

    if (mode === "auto") {
      const intervalMs = Math.max(1, Number(settings.backupIntervalMinutes) || 30) * 60 * 1000;
      const latestDisk = latestBackupMtime(this.app, backupsPath);
      const effectiveLastAt = Math.max(prevEntry?.lastBackupAt ?? 0, latestDisk);
      if (effectiveLastAt > 0 && nowMs - effectiveLastAt < intervalMs) {
        return { status: "skipped-interval" };
      }
    }

    const dirtyTokenAtStart = this.dirtyTokenByBasePath.get(base.path) ?? 0;
    const wasDirty = this.dirtyFlagByBasePath.has(base.path);
    const snapshotFingerprint = computeProjectBackupFingerprint(this.app, root, settings, backupsPath);

    if (mode === "auto") {
      const lastArchiveExists = Boolean(
        prevEntry?.lastArchivePath && this.app.vault.getAbstractFileByPath(prevEntry.lastArchivePath) instanceof TFile,
      );
      if (prevEntry?.fingerprint && lastArchiveExists && prevEntry.fingerprint === snapshotFingerprint && !wasDirty) {
        return { status: "skipped-unchanged" };
      }
    }

    const archivePath = await createProjectBackup(this.app, root, settings, {
      now: new Date(nowMs),
      reservedPaths: this.reservedPaths,
      skipRotation: true,
      createdByVersion: this.createdByVersion,
    });
    this.reservedPaths.add(archivePath);
    try {
      // Detect any mutation that happened WHILE the ZIP was being built:
      // never mark in-flight changes as already backed up.
      const postFingerprint = computeProjectBackupFingerprint(this.app, root, settings, backupsPath);
      const currentDirtyToken = this.dirtyTokenByBasePath.get(base.path) ?? 0;
      const mutatedDuringBackup = postFingerprint !== snapshotFingerprint || currentDirtyToken !== dirtyTokenAtStart;

      const completedAt = this.now();
      const nextEntry: ProjectBackupStateEntry = {
        fingerprint: mutatedDuringBackup ? null : snapshotFingerprint,
        lastBackupAt: completedAt,
        lastArchivePath: archivePath,
      };
      // Retain the latest successful backup state in memory even if disk persistence fails.
      this.memoryStateByProject.set(projectKey, nextEntry);

      if (!mutatedDuringBackup && (this.dirtyTokenByBasePath.get(base.path) ?? 0) === dirtyTokenAtStart) {
        this.dirtyFlagByBasePath.delete(base.path);
      }

      const stateWrite = await this.writeStateEntry(projectKey, nextEntry);
      if (stateWrite.ok) {
        this.degradedNotified = false;
        await rotateBackups(this.app, backupsPath, settings.backupKeepCount, archivePath);
      } else if (!this.degradedNotified) {
        // State could not be persisted: suspend destructive rotation to protect older archives.
        this.degradedNotified = true;
        this.onStateDegraded?.(stateWrite.error);
      }

      return {
        status: "created",
        path: archivePath,
        fingerprint: snapshotFingerprint,
        mutatedDuringBackup,
        degraded: !stateWrite.ok,
      };
    } finally {
      this.reservedPaths.delete(archivePath);
    }
  }
}
