import { TFile, TFolder, normalizePath, type App } from "obsidian";
import JSZip from "jszip";
import {
  FEUIL_PROJECT_PACKAGE_LIMITS,
  FeuilProjectPackageError,
  archiveSize,
  hasOnlySafeKeys,
  isPortableSegment,
  validateEntryTopology,
  validateFeuilProjectManifest,
  validateRelativePath,
  type FeuilProjectManifest,
} from "./feuil-project-package.js";
import type { FeuilProjectImportPlan, FeuilProjectImportedTree } from "./feuil-project-import-plan.js";
import { materializeFeuilProjectImport } from "./feuil-project-import.js";
import { applyFeuilProjectImportSettings } from "./feuil-project-import-settings.js";
import type { ExternalResearchReference } from "./feuil-project-export.js";
import {
  BACKUP_MANIFEST_ENTRY,
  BACKUP_SIDECAR_ENTRIES,
  applyBackupContinuPreferences,
  applyBackupOutlineColumnOrder,
  readBackupFilterPreferences,
  readBackupOutlineColumnOrder,
  restoreBackupSheetCarnets,
  type BackupManifestEnvelope,
} from "./project-backup.js";
import { isRewriteHistoryPath } from "./rewrite-history-store.js";
import {
  crossReferenceStorePath,
  remapCrossReferenceStore,
} from "./cross-reference-store.js";
import {
  CrossReferenceStoreCorruptedError,
  parseCrossReferenceStore,
  serializeCrossReferenceStore,
} from "./cross-reference-model.js";
import {
  CitationRegistryCorruptedError,
  citationRegistryPath,
  loadCitationRegistry,
  saveCitationRegistry,
} from "./citation-registry.js";
import type { CanvasData } from "../carnet/canvas/types.js";
import { relativeScopeToFolderPath } from "../carnet/core/folder-carnets.js";
import { t } from "../i18n/index.js";

const STRUCTURED_MANUSCRIPT_NAMES = new Set([
  "manuscrit",
  "manuscript",
  "manuskript",
  "manuscrito",
  "taslak",
]);

export type BackupRestoreErrorCode =
  | "corrupt-archive"
  | "invalid-path"
  | "invalid-manifest"
  | "case-collision"
  | "archive-too-large"
  | "too-many-entries"
  | "ambiguous-root"
  | "invalid-destination"
  | "destination-exists"
  | "parent-missing"
  | "write-failed"
  | "cleanup-failed"
  | "settings-save-failed";

export class BackupRestoreError extends Error {
  readonly code: BackupRestoreErrorCode;
  readonly originalError?: unknown;
  readonly limitBytes?: number;
  readonly actualBytes?: number;

  constructor(
    code: BackupRestoreErrorCode,
    message: string,
    details?: { originalError?: unknown; limitBytes?: number; actualBytes?: number },
  ) {
    super(message);
    this.name = "BackupRestoreError";
    this.code = code;
    this.originalError = details?.originalError;
    this.limitBytes = details?.limitBytes;
    this.actualBytes = details?.actualBytes;
  }
}

export type BackupMissingMetadata =
  | "order"
  | "composition"
  | "project-meta"
  | "research-links"
  | "outline"
  | "filters"
  | "sheet-carnets";

export type BackupInspectOptions = {
  maxEntries?: number;
  maxManifestBytes?: number;
  maxDecompressedBytes?: number;
};

export type BackupArchiveInspection = {
  kind: "complete" | "legacy";
  projectName: string;
  sourceProjectRoot: string;
  rootKind: "structured" | "adopted";
  manuscriptRelativePath: string;
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
  missingMetadata: BackupMissingMetadata[];
  referencedExternalResearch: ExternalResearchReference[];
  hasLegacyFilters: boolean;
  hasLegacyOutline: boolean;
  hasLegacySheetCarnets: boolean;
};

export type RestoredExternalResearchStatus = ExternalResearchReference & {
  existsInVault: boolean;
};

export type BackupRestoreResult = {
  kind: "complete" | "legacy";
  projectRootPath: string;
  manuscriptRootPath: string;
  warnings: string[];
  missingMetadata: BackupMissingMetadata[];
  archivedFileCount: number;
  referencedExternalResearch: RestoredExternalResearchStatus[];
};

export type BackupRestoreOptions = BackupInspectOptions & {
  persistSettings: () => Promise<{ status: "saved" | "aborted"; reason?: string }>;
};

type ParsedBackupArchive = {
  inspection: BackupArchiveInspection;
  plan: FeuilProjectImportPlan | null;
  legacyTree: FeuilProjectImportedTree | null;
  rawArchiveBuffer: ArrayBuffer;
};

function comparePath(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === Object.prototype || proto === null;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function toExactArrayBuffer(data: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy.buffer;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function entryExpectedCrc32(entry: JSZip.JSZipObject): number | undefined {
  const data = (entry as unknown as { _data?: { crc32?: unknown } })._data;
  const crc = data?.crc32;
  return typeof crc === "number" && Number.isFinite(crc) ? (crc >>> 0) : undefined;
}

async function readVerifiedEntryBytes(
  entry: JSZip.JSZipObject,
  entryPath: string,
  runningTotalBytes: number,
  maxDecompressedBytes: number,
): Promise<{ bytes: Uint8Array; nextTotalBytes: number }> {
  let bytes: Uint8Array;
  try {
    bytes = await entry.async("uint8array");
  } catch (error) {
    throw new BackupRestoreError(
      "corrupt-archive",
      `Failed to decompress archive entry: ${entryPath}`,
      { originalError: error },
    );
  }
  const nextTotalBytes = runningTotalBytes + bytes.byteLength;
  if (nextTotalBytes > maxDecompressedBytes) {
    throw new BackupRestoreError(
      "archive-too-large",
      `Backup archive exceeds the ${formatMiB(maxDecompressedBytes)} automatic restore safety limit.`,
      { limitBytes: maxDecompressedBytes, actualBytes: nextTotalBytes },
    );
  }
  const expectedCrc = entryExpectedCrc32(entry);
  if (expectedCrc !== undefined && computeCrc32(bytes) !== expectedCrc) {
    throw new BackupRestoreError(
      "corrupt-archive",
      `CRC32 integrity mismatch for archive entry: ${entryPath}`,
    );
  }
  return { bytes, nextTotalBytes };
}

function formatMiB(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MiB`;
}

function validateBackupEnvelope(parsed: unknown): BackupManifestEnvelope {
  if (!isPlainObject(parsed) || !hasOnlySafeKeys(parsed)) {
    throw new BackupRestoreError("invalid-manifest", "Backup manifest is malformed or contains forbidden keys.");
  }
  const rawBackup = parsed.backup;
  if (!isPlainObject(rawBackup) || rawBackup.version !== 1) {
    throw new BackupRestoreError("invalid-manifest", "Backup manifest metadata header is invalid.");
  }
  if (!validateRelativePath(rawBackup.sourceProjectRoot, false)) {
    throw new BackupRestoreError("invalid-manifest", "Backup manifest sourceProjectRoot is invalid.");
  }
  if (!Array.isArray(rawBackup.externalResearchReferences)) {
    throw new BackupRestoreError("invalid-manifest", "Backup manifest externalResearchReferences must be an array.");
  }
  for (const item of rawBackup.externalResearchReferences) {
    if (
      !isPlainObject(item)
      || !validateRelativePath(item.binderPath, true)
      || !validateRelativePath(item.targetPath, false)
      || typeof item.name !== "string"
      || item.name.trim().length === 0
      || hasControlChar(item.name)
    ) {
      throw new BackupRestoreError("invalid-manifest", "Backup manifest external research reference is invalid.");
    }
  }
  let manifest: FeuilProjectManifest;
  try {
    manifest = validateFeuilProjectManifest(parsed);
  } catch (error) {
    throw new BackupRestoreError(
      "invalid-manifest",
      error instanceof Error ? error.message : "Invalid backup manifest.",
      { originalError: error },
    );
  }
  if (manifest.project.linkedResearch.some((item) => item.target.kind !== "project")) {
    throw new BackupRestoreError(
      "invalid-manifest",
      "Backup manifest must not declare archived external research entries.",
    );
  }
  return parsed as BackupManifestEnvelope;
}

function collectAncestorDirectories(paths: readonly string[]): string[] {
  const dirs = new Set<string>();
  for (const p of paths) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      dirs.add(parts.slice(0, i).join("/"));
    }
  }
  return [...dirs];
}

function isAncestorDirectory(dirPath: string, targetPath: string): boolean {
  return targetPath.startsWith(`${dirPath}/`);
}

function detectLegacySourceRoot(
  projectFilePaths: readonly string[],
  projectDirPaths: readonly string[],
  sheetCarnetsManuscriptPath: string | null,
): { sourceProjectRoot: string; rootKind: "structured" | "adopted"; manuscriptRelativePath: string } {
  const leafDirPaths = projectDirPaths.filter(
    (dir) => !projectFilePaths.some((file) => isAncestorDirectory(dir, file))
      && !projectDirPaths.some((other) => other !== dir && isAncestorDirectory(dir, other)),
  );
  const allPaths = [...projectFilePaths, ...leafDirPaths];
  if (projectFilePaths.length === 0) {
    throw new BackupRestoreError("ambiguous-root", "Backup archive contains no project files.");
  }
  const topSegments = new Set(allPaths.map((p) => p.split("/", 1)[0]));
  if (topSegments.size !== 1) {
    throw new BackupRestoreError("ambiguous-root", "Backup archive does not have a single project root folder.");
  }

  // Find deepest shared directory prefix of all files and directories.
  const tokenized = allPaths.map((p) => p.split("/"));
  const minDepth = Math.min(...tokenized.map((parts) => parts.length));
  const common: string[] = [];
  for (let i = 0; i < minDepth; i += 1) {
    const candidate = tokenized[0][i];
    if (tokenized.every((parts) => parts[i] === candidate)) {
      common.push(candidate);
    } else {
      break;
    }
  }
  // Ensure common prefix is a directory (never a single file path).
  const fileSet = new Set(projectFilePaths);
  while (common.length > 0 && fileSet.has(common.join("/"))) {
    common.pop();
  }
  if (common.length === 0) {
    throw new BackupRestoreError("ambiguous-root", "Could not determine project root folder in legacy archive.");
  }

  let sourceProjectRoot = common.join("/");
  if (sheetCarnetsManuscriptPath && validateRelativePath(sheetCarnetsManuscriptPath, false)) {
    const parts = sheetCarnetsManuscriptPath.split("/");
    const last = parts[parts.length - 1];
    if (parts.length >= 2 && STRUCTURED_MANUSCRIPT_NAMES.has(last.toLowerCase())) {
      const parent = parts.slice(0, -1).join("/");
      if (allPaths.every((p) => p === parent || p.startsWith(`${parent}/`))) {
        return { sourceProjectRoot: parent, rootKind: "structured", manuscriptRelativePath: last };
      }
    }
    if (allPaths.every((p) => p === sheetCarnetsManuscriptPath || p.startsWith(`${sheetCarnetsManuscriptPath}/`))) {
      return { sourceProjectRoot: sheetCarnetsManuscriptPath, rootKind: "adopted", manuscriptRelativePath: "." };
    }
  }

  // If all archived entries live inside `<Project>/Manuscrit/...` (e.g. a single-chapter legacy backup),
  // anchor the project root right above the structured manuscript folder.
  const structuredIndex = common.findIndex((seg, idx) => idx >= 1 && STRUCTURED_MANUSCRIPT_NAMES.has(seg.toLowerCase()));
  if (structuredIndex >= 1) {
    sourceProjectRoot = common.slice(0, structuredIndex).join("/");
    return {
      sourceProjectRoot,
      rootKind: "structured",
      manuscriptRelativePath: common[structuredIndex],
    };
  }

  // Otherwise check whether a direct child folder under sourceProjectRoot is a structured manuscript folder.
  const prefix = `${sourceProjectRoot}/`;
  const directSubfolders = new Set<string>();
  for (const p of [...projectDirPaths, ...collectAncestorDirectories(projectFilePaths)]) {
    if (!p.startsWith(prefix)) continue;
    const rel = p.slice(prefix.length);
    const first = rel.split("/", 1)[0];
    if (first) directSubfolders.add(first);
  }
  for (const child of [...directSubfolders].sort(comparePath)) {
    if (STRUCTURED_MANUSCRIPT_NAMES.has(child.toLowerCase())) {
      return { sourceProjectRoot, rootKind: "structured", manuscriptRelativePath: child };
    }
  }
  return { sourceProjectRoot, rootKind: "adopted", manuscriptRelativePath: "." };
}

async function parseBackupArchive(
  data: ArrayBuffer | Uint8Array,
  options: BackupInspectOptions = {},
  extractFiles = false,
): Promise<ParsedBackupArchive> {
  const maxEntries = options.maxEntries ?? FEUIL_PROJECT_PACKAGE_LIMITS.maxEntries;
  const maxManifestBytes = options.maxManifestBytes ?? FEUIL_PROJECT_PACKAGE_LIMITS.maxManifestBytes;
  const maxDecompressedBytes = options.maxDecompressedBytes ?? FEUIL_PROJECT_PACKAGE_LIMITS.maxDecompressedBytes;
  const rawArchiveBuffer = toExactArrayBuffer(data);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(rawArchiveBuffer, { createFolders: false });
  } catch (error) {
    throw new BackupRestoreError("corrupt-archive", "Backup archive is corrupted or unreadable.", { originalError: error });
  }

  const allEntries = Object.entries(zip.files);
  if (allEntries.length > maxEntries) {
    throw new BackupRestoreError("too-many-entries", `Backup archive exceeds maximum entry limit (${maxEntries}).`);
  }

  let declaredTotalBytes = 0;
  const projectFileEntries: Array<{ path: string; entry: JSZip.JSZipObject }> = [];
  const projectDirPaths: string[] = [];
  const seenLowerFiles = new Map<string, string>();
  const seenLowerDirs = new Map<string, string>();

  let manifestEntry: JSZip.JSZipObject | null = null;
  let hasLegacyFilters = false;
  let hasLegacyOutline = false;
  let hasLegacySheetCarnets = false;
  let sheetCarnetsEntry: JSZip.JSZipObject | null = null;
  const legacySidecarEntries: Array<{ path: string; entry: JSZip.JSZipObject }> = [];

  for (const [key, entry] of allEntries) {
    const rawPath = entry.unsafeOriginalName ?? key;
    const isDir = entry.dir;
    if (isDir && !rawPath.endsWith("/")) {
      throw new BackupRestoreError("invalid-path", `Invalid directory entry in archive: ${rawPath}`);
    }
    const normalizedPath = isDir ? rawPath.slice(0, -1) : rawPath;
    if (!validateRelativePath(normalizedPath, false)) {
      throw new BackupRestoreError("invalid-path", `Forbidden or invalid archive path: ${rawPath}`);
    }

    const declaredSize = archiveSize(entry);
    if (declaredSize !== undefined) {
      declaredTotalBytes += declaredSize;
      if (declaredTotalBytes > maxDecompressedBytes) {
        throw new BackupRestoreError(
          "archive-too-large",
          `Backup archive exceeds the ${formatMiB(maxDecompressedBytes)} automatic restore safety limit.`,
          { limitBytes: maxDecompressedBytes, actualBytes: declaredTotalBytes },
        );
      }
    }

    if (!isDir && BACKUP_SIDECAR_ENTRIES.has(normalizedPath)) {
      if (normalizedPath === BACKUP_MANIFEST_ENTRY) manifestEntry = entry;
      else {
        legacySidecarEntries.push({ path: normalizedPath, entry });
        if (normalizedPath === "feuillets-project-filters.json") hasLegacyFilters = true;
        else if (normalizedPath === "feuillets-outline-columns.json") hasLegacyOutline = true;
        else if (normalizedPath === "feuillets-sheet-carnets.json") {
          hasLegacySheetCarnets = true;
          sheetCarnetsEntry = entry;
        }
      }
      continue;
    }

    const lower = normalizedPath.toLowerCase();
    if (isDir) {
      const prevDir = seenLowerDirs.get(lower);
      if (prevDir && prevDir !== normalizedPath) {
        throw new BackupRestoreError("case-collision", `Case-insensitive directory collision in archive: ${prevDir} / ${normalizedPath}`);
      }
      if (seenLowerFiles.has(lower)) {
        throw new BackupRestoreError("case-collision", `Case-insensitive file/folder collision in archive: ${normalizedPath}`);
      }
      seenLowerDirs.set(lower, normalizedPath);
      projectDirPaths.push(normalizedPath);
    } else {
      const prevFile = seenLowerFiles.get(lower);
      if (prevFile && prevFile !== normalizedPath) {
        throw new BackupRestoreError("case-collision", `Case-insensitive file collision in archive: ${prevFile} / ${normalizedPath}`);
      }
      if (seenLowerDirs.has(lower)) {
        throw new BackupRestoreError("case-collision", `Case-insensitive file/folder collision in archive: ${normalizedPath}`);
      }
      seenLowerFiles.set(lower, normalizedPath);
      projectFileEntries.push({ path: normalizedPath, entry });
    }
  }

  const projectFilePaths = projectFileEntries.map((item) => item.path);
  try {
    validateEntryTopology(projectFilePaths, projectDirPaths);
  } catch (error) {
    throw new BackupRestoreError(
      "invalid-path",
      error instanceof FeuilProjectPackageError ? error.message : "Invalid archive file/folder topology.",
      { originalError: error },
    );
  }

  if (manifestEntry) {
    const declaredManifestSize = archiveSize(manifestEntry);
    if (declaredManifestSize !== undefined && declaredManifestSize > maxManifestBytes) {
      throw new BackupRestoreError("invalid-manifest", "Backup manifest exceeds maximum allowed size.");
    }
    const { bytes: manifestBytes, nextTotalBytes: bytesAfterManifest } = await readVerifiedEntryBytes(
      manifestEntry,
      BACKUP_MANIFEST_ENTRY,
      0,
      maxDecompressedBytes,
    );
    if (manifestBytes.byteLength > maxManifestBytes) {
      throw new BackupRestoreError("invalid-manifest", "Backup manifest exceeds maximum allowed size.");
    }
    let envelope: BackupManifestEnvelope;
    try {
      const rawText = new TextDecoder().decode(manifestBytes);
      envelope = validateBackupEnvelope(JSON.parse(rawText));
    } catch (error) {
      if (error instanceof BackupRestoreError) throw error;
      throw new BackupRestoreError("invalid-manifest", "Backup manifest JSON is invalid.", { originalError: error });
    }

    const sourceProjectRoot = envelope.backup.sourceProjectRoot;
    const rootPrefix = `${sourceProjectRoot}/`;
    const relativeDirs = new Set<string>();

    for (const dirPath of projectDirPaths) {
      if (dirPath === sourceProjectRoot || isAncestorDirectory(dirPath, sourceProjectRoot)) continue;
      if (!dirPath.startsWith(rootPrefix)) {
        throw new BackupRestoreError("invalid-path", `Archive entry escapes declared source root: ${dirPath}`);
      }
      relativeDirs.add(dirPath.slice(rootPrefix.length));
    }
    for (const { path } of projectFileEntries) {
      if (!path.startsWith(rootPrefix)) {
        throw new BackupRestoreError("invalid-path", `Archive entry escapes declared source root: ${path}`);
      }
    }

    let totalBytes = bytesAfterManifest;
    for (const sidecar of legacySidecarEntries) {
      const verified = await readVerifiedEntryBytes(sidecar.entry, sidecar.path, totalBytes, maxDecompressedBytes);
      totalBytes = verified.nextTotalBytes;
    }

    const relativeFiles: Record<string, Uint8Array> = {};
    for (const { path, entry } of projectFileEntries) {
      const rel = path.slice(rootPrefix.length);
      for (const ancestor of collectAncestorDirectories([rel])) relativeDirs.add(ancestor);
      const verified = await readVerifiedEntryBytes(entry, path, totalBytes, maxDecompressedBytes);
      totalBytes = verified.nextTotalBytes;
      if (extractFiles) {
        relativeFiles[rel] = verified.bytes;
      }
    }

    const sortedRelativeDirs = [...relativeDirs].sort(comparePath);
    const manuscriptPath = envelope.project.manuscriptPath;
    if (envelope.project.rootKind === "structured" && !relativeDirs.has(manuscriptPath)) {
      throw new BackupRestoreError("invalid-manifest", `Declared manuscript folder not found in archive: ${manuscriptPath}`);
    }
    for (const linked of envelope.project.linkedResearch) {
      if (linked.target.kind === "project" && linked.target.path !== "." && !relativeDirs.has(linked.target.path)) {
        throw new BackupRestoreError("invalid-manifest", `Declared internal research folder not found in archive: ${linked.target.path}`);
      }
    }

    const inspection: BackupArchiveInspection = {
      kind: "complete",
      projectName: envelope.project.name,
      sourceProjectRoot,
      rootKind: envelope.project.rootKind,
      manuscriptRelativePath: manuscriptPath,
      fileCount: projectFileEntries.length,
      directoryCount: sortedRelativeDirs.length,
      totalBytes,
      missingMetadata: [],
      referencedExternalResearch: envelope.backup.externalResearchReferences.map((ref) => ({ ...ref })),
      hasLegacyFilters,
      hasLegacyOutline,
      hasLegacySheetCarnets,
    };

    const plan: FeuilProjectImportPlan | null = extractFiles
      ? {
        manifest: envelope,
        project: { files: relativeFiles, directories: sortedRelativeDirs },
        externalResearch: [],
      }
      : null;

    return { inspection, plan, legacyTree: null, rawArchiveBuffer };
  }

  // Legacy backup archive without `feuillets-backup-manifest.json`
  let totalBytes = 0;
  let sheetCarnetsManuscriptPath: string | null = null;
  for (const sidecar of legacySidecarEntries) {
    const verified = await readVerifiedEntryBytes(sidecar.entry, sidecar.path, totalBytes, maxDecompressedBytes);
    totalBytes = verified.nextTotalBytes;
    if (sidecar.entry === sheetCarnetsEntry) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(verified.bytes)) as { manuscriptPath?: unknown };
        if (typeof parsed?.manuscriptPath === "string") {
          sheetCarnetsManuscriptPath = parsed.manuscriptPath;
        }
      } catch {
        // Ignore unreadable optional hint; restore will still proceed and warn if needed.
      }
    }
  }

  const detected = detectLegacySourceRoot(projectFilePaths, projectDirPaths, sheetCarnetsManuscriptPath);
  const rootPrefix = `${detected.sourceProjectRoot}/`;
  const relativeDirs = new Set<string>();
  for (const dirPath of projectDirPaths) {
    if (dirPath === detected.sourceProjectRoot || isAncestorDirectory(dirPath, detected.sourceProjectRoot)) continue;
    if (!dirPath.startsWith(rootPrefix)) {
      throw new BackupRestoreError("invalid-path", `Archive entry escapes detected root: ${dirPath}`);
    }
    relativeDirs.add(dirPath.slice(rootPrefix.length));
  }

  const relativeFiles: Record<string, Uint8Array> = {};
  for (const { path, entry } of projectFileEntries) {
    if (!path.startsWith(rootPrefix)) {
      throw new BackupRestoreError("invalid-path", `Archive entry escapes detected root: ${path}`);
    }
    const rel = path.slice(rootPrefix.length);
    for (const ancestor of collectAncestorDirectories([rel])) relativeDirs.add(ancestor);
    const verified = await readVerifiedEntryBytes(entry, path, totalBytes, maxDecompressedBytes);
    totalBytes = verified.nextTotalBytes;
    if (extractFiles) {
      relativeFiles[rel] = verified.bytes;
    }
  }

  const sortedRelativeDirs = [...relativeDirs].sort(comparePath);
  const missingMetadata: BackupMissingMetadata[] = ["order", "composition", "project-meta", "research-links"];
  if (!hasLegacyOutline) missingMetadata.push("outline");
  if (!hasLegacyFilters) missingMetadata.push("filters");
  if (!hasLegacySheetCarnets) missingMetadata.push("sheet-carnets");

  const rootSegments = detected.sourceProjectRoot.split("/");
  const inspection: BackupArchiveInspection = {
    kind: "legacy",
    projectName: rootSegments[rootSegments.length - 1] || detected.sourceProjectRoot,
    sourceProjectRoot: detected.sourceProjectRoot,
    rootKind: detected.rootKind,
    manuscriptRelativePath: detected.manuscriptRelativePath,
    fileCount: projectFileEntries.length,
    directoryCount: sortedRelativeDirs.length,
    totalBytes,
    missingMetadata,
    referencedExternalResearch: [],
    hasLegacyFilters,
    hasLegacyOutline,
    hasLegacySheetCarnets,
  };

  return {
    inspection,
    plan: null,
    legacyTree: extractFiles ? { files: relativeFiles, directories: sortedRelativeDirs } : null,
    rawArchiveBuffer,
  };
}

export async function inspectProjectBackupArchive(
  data: ArrayBuffer | Uint8Array,
  options: BackupInspectOptions = {},
): Promise<BackupArchiveInspection> {
  const parsed = await parseBackupArchive(data, options, false);
  return parsed.inspection;
}

function assertConfined(targetPath: string, destinationRootPath: string): void {
  const normTarget = normalizePath(targetPath);
  const normDest = normalizePath(destinationRootPath);
  if (normTarget !== normDest && !normTarget.startsWith(`${normDest}/`)) {
    throw new BackupRestoreError("invalid-path", `Write target escaped restore destination: ${normTarget}`);
  }
}

function validateDestinationPath(app: App, destinationRootPath: string): string {
  const normalized = normalizePath(destinationRootPath.trim());
  if (!normalized || normalized === "." || normalized === "/" || !validateRelativePath(normalized, false)) {
    throw new BackupRestoreError("invalid-destination", `Invalid restore destination path: ${destinationRootPath}`);
  }
  const slash = normalized.lastIndexOf("/");
  const parentPath = slash > 0 ? normalized.slice(0, slash) : "";
  const targetNameLower = (slash > 0 ? normalized.slice(slash + 1) : normalized).toLowerCase();

  if (parentPath) {
    const parent = app.vault.getAbstractFileByPath(parentPath);
    if (!(parent instanceof TFolder)) {
      throw new BackupRestoreError("parent-missing", `Restore parent folder does not exist: ${parentPath}`);
    }
    if (parent.children.some((child) => child.name.toLowerCase() === targetNameLower)) {
      throw new BackupRestoreError("destination-exists", `Restore destination already exists: ${normalized}`);
    }
  } else {
    const rootFolder = app.vault.getAbstractFileByPath("");
    if (rootFolder instanceof TFolder && rootFolder.children.some((child) => child.name.toLowerCase() === targetNameLower)) {
      throw new BackupRestoreError("destination-exists", `Restore destination already exists: ${normalized}`);
    }
    if (typeof app.vault.getFiles === "function") {
      for (const file of app.vault.getFiles()) {
        const firstSeg = file.path.split("/", 1)[0];
        if (firstSeg.toLowerCase() === targetNameLower) {
          throw new BackupRestoreError("destination-exists", `Restore destination already exists: ${normalized}`);
        }
      }
    }
  }

  if (app.vault.getAbstractFileByPath(normalized)) {
    throw new BackupRestoreError("destination-exists", `Restore destination already exists: ${normalized}`);
  }
  return normalized;
}

function replacePathPrefix(rawPath: string, sourceRoot: string, destRoot: string): string | null {
  const norm = normalizePath(rawPath);
  if (norm === sourceRoot) return destRoot;
  if (norm.startsWith(`${sourceRoot}/`)) {
    return `${destRoot}${norm.slice(sourceRoot.length)}`;
  }
  return null;
}

function targetExistsInRestoredVault(app: App, destRoot: string, candidate: string): boolean {
  if (candidate !== destRoot && !candidate.startsWith(`${destRoot}/`)) return false;
  if (app.vault.getAbstractFileByPath(candidate) instanceof TFile) return true;
  if (!candidate.toLowerCase().endsWith(".md") && app.vault.getAbstractFileByPath(`${candidate}.md`) instanceof TFile) {
    return true;
  }
  return false;
}

function rewriteMarkdownSegment(
  segment: string,
  sourceRoot: string,
  destRoot: string,
  app: App,
): string {
  // 1. Wikilinks and wiki embeds: [[target#subpath|alias]] / ![[target|size]]
  let updated = segment.replace(/(!?\[\[)([^\]\r\n]+)(\]\])/g, (full, open: string, inner: string, close: string) => {
    const pipeIdx = inner.indexOf("|");
    const targetAndSub = pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner;
    const aliasPart = pipeIdx >= 0 ? inner.slice(pipeIdx) : "";
    const hashIdx = targetAndSub.indexOf("#");
    const rawTarget = (hashIdx >= 0 ? targetAndSub.slice(0, hashIdx) : targetAndSub).trim();
    const subPart = hashIdx >= 0 ? targetAndSub.slice(hashIdx) : "";
    const remapped = replacePathPrefix(rawTarget, sourceRoot, destRoot);
    if (!remapped || !targetExistsInRestoredVault(app, destRoot, remapped)) return full;
    return `${open}${remapped}${subPart}${aliasPart}${close}`;
  });

  // 2. Markdown links and image embeds: [label](dest) / ![alt](<dest> "title")
  updated = updated.replace(
    /(!?\[[^\]\r\n]*\]\()(<[^>\r\n]+>|[^)\r\n]+)(\))/g,
    (full, open: string, destAndTitle: string, close: string) => {
      const trimmed = destAndTitle.trim();
      let rawDest = trimmed;
      let trailing = "";
      let angleBracketed = false;
      if (trimmed.startsWith("<")) {
        const endAngle = trimmed.indexOf(">");
        if (endAngle <= 1) return full;
        angleBracketed = true;
        rawDest = trimmed.slice(1, endAngle);
        trailing = trimmed.slice(endAngle + 1);
      } else {
        const titleMatch = /^(.*?)(\s+["'][^"']*["'])\s*$/.exec(trimmed);
        if (titleMatch) {
          rawDest = titleMatch[1];
          trailing = titleMatch[2];
        }
      }
      const hashIdx = rawDest.indexOf("#");
      const pathPart = hashIdx >= 0 ? rawDest.slice(0, hashIdx) : rawDest;
      const fragPart = hashIdx >= 0 ? rawDest.slice(hashIdx) : "";
      const wasEncoded = /%[0-9A-Fa-f]{2}/.test(pathPart);
      let decodedPath = pathPart;
      if (wasEncoded) {
        try { decodedPath = decodeURIComponent(pathPart); } catch { return full; }
      }
      const remapped = replacePathPrefix(decodedPath, sourceRoot, destRoot);
      if (!remapped || !targetExistsInRestoredVault(app, destRoot, remapped)) return full;
      const formattedPath = wasEncoded
        ? remapped.split("/").map((seg) => encodeURIComponent(seg)).join("/")
        : remapped;
      const nextDest = angleBracketed ? `<${formattedPath}${fragPart}>${trailing}` : `${formattedPath}${fragPart}${trailing}`;
      return `${open}${nextDest}${close}`;
    },
  );

  return updated;
}

/**
 * Rewrites path-qualified internal Markdown links (`[[SourceRoot/...]]`, `[...](SourceRoot/...)`)
 * inside restored sheets so they point to the restored project instead of the original manuscript,
 * while skipping fenced code blocks and inline code spans.
 */
export function rebaseMarkdownInternalLinks(
  content: string,
  sourceRoot: string,
  destRoot: string,
  app: App,
): string {
  if (!sourceRoot || !destRoot || sourceRoot === destRoot) return content;
  const encodedPrefix = sourceRoot.split("/").map((seg) => encodeURIComponent(seg)).join("/");
  if (!content.includes(`${sourceRoot}/`) && !content.includes(`${encodedPrefix}/`)) return content;

  const lines = content.split(/(\r?\n)/);
  let activeFence: string | null = null;
  let changed = false;

  for (let i = 0; i < lines.length; i += 2) {
    const line = lines[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!activeFence) activeFence = marker;
      else if (activeFence === marker) activeFence = null;
      continue;
    }
    if (activeFence) continue;
    if (!line.includes(`${sourceRoot}/`) && !line.includes(`${encodedPrefix}/`)) continue;

    // Split inline code spans so backticked paths are never modified.
    const parts = line.split(/(`+[^`]*`+)/);
    for (let j = 0; j < parts.length; j += 2) {
      const next = rewriteMarkdownSegment(parts[j], sourceRoot, destRoot, app);
      if (next !== parts[j]) {
        parts[j] = next;
        changed = true;
      }
    }
    lines[i] = parts.join("");
  }

  return changed ? lines.join("") : content;
}

function collectFilesInFolder(folder: TFolder, out: TFile[]): void {
  for (const child of folder.children) {
    if (child instanceof TFolder) collectFilesInFolder(child, out);
    else if (child instanceof TFile) out.push(child);
  }
}

async function remapRestoredInternalReferences(
  app: App,
  settings: FeuilletsSettings,
  sourceProjectRoot: string,
  destinationRootPath: string,
  manuscriptRootPath: string,
  warnings: string[],
): Promise<void> {
  if (!sourceProjectRoot || sourceProjectRoot === destinationRootPath) return;

  const destFolder = app.vault.getAbstractFileByPath(destinationRootPath);
  if (!(destFolder instanceof TFolder)) return;

  const scopedSettings: FeuilletsSettings = { ...settings, projectFolder: manuscriptRootPath };

  // 1. Cross-references sidecar (`cross-references.json`)
  const xrefPath = crossReferenceStorePath(app, scopedSettings);
  if (xrefPath) {
    const xrefFile = app.vault.getAbstractFileByPath(xrefPath);
    if (xrefFile instanceof TFile) {
      assertConfined(xrefFile.path, destinationRootPath);
      try {
        const raw = await app.vault.read(xrefFile);
        const store = parseCrossReferenceStore(raw, xrefFile.path);
        const remapped = remapCrossReferenceStore(store, sourceProjectRoot, destinationRootPath);
        const serialized = serializeCrossReferenceStore(remapped);
        if (serialized !== serializeCrossReferenceStore(store)) {
          await app.vault.modify(xrefFile, serialized);
        }
      } catch (error) {
        if (error instanceof CrossReferenceStoreCorruptedError) {
          warnings.push(t("backup.restore.warning.corruptedCrossReferences"));
        } else {
          throw error;
        }
      }
    }
  }

  // 2. Citations sidecar (`citations.json`) — rebase internal sourcePath only, preserve external vault paths
  const citPath = citationRegistryPath(app, scopedSettings);
  if (citPath) {
    const citFile = app.vault.getAbstractFileByPath(citPath);
    if (citFile instanceof TFile) {
      assertConfined(citFile.path, destinationRootPath);
      try {
        const registry = await loadCitationRegistry(app, scopedSettings);
        let changed = false;
        for (const occurrence of registry.citations) {
          const remapped = replacePathPrefix(occurrence.sourcePath, sourceProjectRoot, destinationRootPath);
          if (remapped && remapped !== occurrence.sourcePath) {
            occurrence.sourcePath = remapped;
            changed = true;
          }
        }
        if (changed) await saveCitationRegistry(app, scopedSettings, registry);
      } catch (error) {
        if (error instanceof CitationRegistryCorruptedError) {
          warnings.push(t("backup.restore.warning.corruptedCitations"));
        } else {
          throw error;
        }
      }
    }
  }

  // 3. All Canvas files (project Carnet, folder Carnets, sheet Carnets) and path-qualified Markdown links
  const files: TFile[] = [];
  collectFilesInFolder(destFolder, files);
  for (const file of files) {
    if (isRewriteHistoryPath(file.path)) continue;
    assertConfined(file.path, destinationRootPath);

    if (file.extension.toLowerCase() === "canvas") {
      const raw = await app.vault.read(file);
      let canvas: CanvasData;
      try { canvas = JSON.parse(raw) as CanvasData; } catch { continue; }
      if (!Array.isArray(canvas?.nodes)) continue;
      let changed = false;
      for (const node of canvas.nodes) {
        const prop = node?.type === "file" ? "file" : node?.type === "group" ? "background" : null;
        const val = prop && node[prop];
        if (!prop || typeof val !== "string") continue;
        const remapped = replacePathPrefix(val, sourceProjectRoot, destinationRootPath);
        if (!remapped) continue;
        const verified = relativeScopeToFolderPath(destinationRootPath, remapped.slice(destinationRootPath.length + 1));
        if (verified && app.vault.getAbstractFileByPath(verified) instanceof TFile) {
          node[prop] = verified;
          changed = true;
        }
      }
      if (changed) await app.vault.modify(file, JSON.stringify(canvas, null, "\t"));
    } else if (file.extension.toLowerCase() === "md") {
      const raw = await app.vault.read(file);
      const next = rebaseMarkdownInternalLinks(raw, sourceProjectRoot, destinationRootPath, app);
      if (next !== raw) await app.vault.modify(file, next);
    }
  }
}

async function materializeLegacyTree(
  app: App,
  destinationRootPath: string,
  tree: FeuilProjectImportedTree,
  onDestinationCreated: () => void,
): Promise<void> {
  const dirs = new Set<string>(tree.directories);
  for (const filePath of Object.keys(tree.files)) {
    for (const ancestor of collectAncestorDirectories([filePath])) dirs.add(ancestor);
  }
  const orderedDirs = [...dirs].sort(
    (left, right) => left.split("/").length - right.split("/").length || comparePath(left, right),
  );
  await app.vault.createFolder(destinationRootPath);
  onDestinationCreated();
  for (const dir of orderedDirs) {
    const target = normalizePath(`${destinationRootPath}/${dir}`);
    assertConfined(target, destinationRootPath);
    if (!app.vault.getAbstractFileByPath(target)) {
      await app.vault.createFolder(target);
    }
  }
  for (const [relPath, bytes] of Object.entries(tree.files).sort(([a], [b]) => comparePath(a, b))) {
    const target = normalizePath(`${destinationRootPath}/${relPath}`);
    assertConfined(target, destinationRootPath);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await app.vault.createBinary(target, copy.buffer);
  }
}

type EditorialPacketItem = NonNullable<FeuilletsSettings["editorialPackets"]>[number];

type SettingsRollbackJournal = {
  mutated: boolean;
  addedProjectFolder: string | null;
  addedManuscriptProject: boolean;
  hasMeta: boolean;
  preMeta: ProjectMeta | undefined;
  preOrders: Map<string, string[]>;
  preFolderPositions: Map<string, number>;
  preFolderGoals: Map<string, number>;
  hadEditorialDocumentsObject: boolean;
  preEditorialDocuments: Map<string, EditorialDocumentSettings>;
  hadEditorialPacketsArray: boolean;
  preDestEditorialPackets: EditorialPacketItem[];
  writtenOrderKeys: Set<string>;
  writtenPositionKeys: Set<string>;
  writtenGoalKeys: Set<string>;
  writtenEditorialDocKeys: Set<string>;
  editorialPacketsMutated: boolean;
  addedEditorialPackets: Set<EditorialPacketItem>;
};

function isPathInsideRoot(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function capturePreRecordEntries<T>(
  record: Record<string, T> | undefined,
  projectRootPath: string,
): Map<string, T> {
  const captured = new Map<string, T>();
  if (!record) return captured;
  for (const [key, value] of Object.entries(record)) {
    if (isPathInsideRoot(key, projectRootPath)) {
      captured.set(key, structuredClone(value));
    }
  }
  return captured;
}

function captureSettingsRollbackJournal(
  settings: FeuilletsSettings,
  projectRootPath: string,
  manuscriptRootPath: string,
): SettingsRollbackJournal {
  return {
    mutated: false,
    addedProjectFolder: null,
    addedManuscriptProject: false,
    hasMeta: Boolean(settings.projectMeta && Object.prototype.hasOwnProperty.call(settings.projectMeta, manuscriptRootPath)),
    preMeta: settings.projectMeta?.[manuscriptRootPath] ? structuredClone(settings.projectMeta[manuscriptRootPath]) : undefined,
    preOrders: capturePreRecordEntries(settings.orders, projectRootPath),
    preFolderPositions: capturePreRecordEntries(settings.folderPositions, projectRootPath),
    preFolderGoals: capturePreRecordEntries(settings.folderGoals, projectRootPath),
    hadEditorialDocumentsObject: settings.editorialDocuments !== undefined,
    preEditorialDocuments: capturePreRecordEntries(settings.editorialDocuments, projectRootPath),
    hadEditorialPacketsArray: Array.isArray(settings.editorialPackets),
    preDestEditorialPackets: (settings.editorialPackets ?? [])
      .filter((packet) => isPathInsideRoot(packet.projectRoot, projectRootPath))
      .map((packet) => structuredClone(packet)),
    writtenOrderKeys: new Set<string>(),
    writtenPositionKeys: new Set<string>(),
    writtenGoalKeys: new Set<string>(),
    writtenEditorialDocKeys: new Set<string>(),
    editorialPacketsMutated: false,
    addedEditorialPackets: new Set<EditorialPacketItem>(),
  };
}

function recordWrittenRecordKeys<T>(
  record: Record<string, T> | undefined,
  projectRootPath: string,
  targetSet: Set<string>,
): void {
  if (!record) return;
  for (const key of Object.keys(record)) {
    if (isPathInsideRoot(key, projectRootPath)) targetSet.add(key);
  }
}

function restoreScopedRecord<T>(
  record: Record<string, T> | undefined,
  writtenKeys: ReadonlySet<string>,
  preEntries: ReadonlyMap<string, T>,
): void {
  if (!record) return;
  for (const key of writtenKeys) {
    if (!preEntries.has(key)) {
      delete record[key];
    }
  }
  for (const [key, value] of preEntries) {
    record[key] = structuredClone(value);
  }
}

function rollbackSettingsJournal(
  settings: FeuilletsSettings,
  journal: SettingsRollbackJournal,
  manuscriptRootPath: string,
): void {
  if (!journal.mutated) return;

  if (Array.isArray(settings.projects)) {
    if (journal.addedManuscriptProject) {
      const idx = settings.projects.indexOf(manuscriptRootPath);
      if (idx !== -1) settings.projects.splice(idx, 1);
    }
    if (journal.addedProjectFolder) {
      const idx = settings.projects.indexOf(journal.addedProjectFolder);
      if (idx !== -1) settings.projects.splice(idx, 1);
    }
  }

  restoreScopedRecord(settings.orders, journal.writtenOrderKeys, journal.preOrders);
  restoreScopedRecord(settings.folderPositions, journal.writtenPositionKeys, journal.preFolderPositions);
  restoreScopedRecord(settings.folderGoals, journal.writtenGoalKeys, journal.preFolderGoals);
  restoreScopedRecord(settings.editorialDocuments, journal.writtenEditorialDocKeys, journal.preEditorialDocuments);
  if (!journal.hadEditorialDocumentsObject && settings.editorialDocuments && Object.keys(settings.editorialDocuments).length === 0) {
    delete settings.editorialDocuments;
  }

  if (journal.editorialPacketsMutated && Array.isArray(settings.editorialPackets)) {
    const preserved = settings.editorialPackets.filter((packet) => !journal.addedEditorialPackets.has(packet));
    for (const prev of journal.preDestEditorialPackets) {
      preserved.push(structuredClone(prev));
    }
    settings.editorialPackets = preserved;
    if (!journal.hadEditorialPacketsArray && settings.editorialPackets.length === 0) {
      delete settings.editorialPackets;
    }
  }

  if (settings.projectMeta) {
    if (journal.hasMeta && journal.preMeta !== undefined) {
      settings.projectMeta[manuscriptRootPath] = structuredClone(journal.preMeta);
    } else {
      delete settings.projectMeta[manuscriptRootPath];
    }
  }
}

async function cleanupDestinationFolder(app: App, destinationRootPath: string, originalError: unknown): Promise<void> {
  const folder = app.vault.getAbstractFileByPath(destinationRootPath);
  if (!(folder instanceof TFolder)) return;
  try {
    await app.fileManager.trashFile(folder);
  } catch (cleanupError) {
    throw new BackupRestoreError(
      "cleanup-failed",
      `Restore failed and automatic cleanup of "${destinationRootPath}" also failed.`,
      { originalError: cleanupError ?? originalError },
    );
  }
}

function buildLegacyMissingWarnings(missing: readonly BackupMissingMetadata[]): string[] {
  const labels: Record<BackupMissingMetadata, string> = {
    order: t("backup.restore.missing.order"),
    composition: t("backup.restore.missing.composition"),
    "project-meta": t("backup.restore.missing.projectMeta"),
    "research-links": t("backup.restore.missing.researchLinks"),
    outline: t("backup.restore.missing.outline"),
    filters: t("backup.restore.missing.filters"),
    "sheet-carnets": t("backup.restore.missing.sheetCarnets"),
  };
  return missing.map((item) => labels[item]);
}

/**
 * Single complete restore operation for a Feuillets backup ZIP into a brand-new folder.
 * - Never overwrites existing files or folders.
 * - Reuses `.feuil` materialization & settings application for modern manifest backups.
 * - Supports historical ZIP archives with explicit warnings about missing metadata.
 * - Rewrites internal references strictly inside the restored folder.
 * - Preserves external documentary research folders by reference without modifying them.
 * - Rolls back both disk and settings cleanly on interrupted restore or failed persistence.
 */
export async function restoreProjectFromBackup(
  app: App,
  settings: FeuilletsSettings,
  data: ArrayBuffer | Uint8Array,
  destinationRootPath: string,
  options: BackupRestoreOptions,
): Promise<BackupRestoreResult> {
  const normalizedDest = validateDestinationPath(app, destinationRootPath);
  const parsed = await parseBackupArchive(data, options, true);
  const { inspection, plan, legacyTree, rawArchiveBuffer } = parsed;

  const manuscriptRootPath = inspection.manuscriptRelativePath === "."
    ? normalizedDest
    : normalizePath(`${normalizedDest}/${inspection.manuscriptRelativePath}`);
  assertConfined(manuscriptRootPath, normalizedDest);

  let settingsJournal: SettingsRollbackJournal | null = null;
  const warnings: string[] = [];
  const referencedExternalResearch: RestoredExternalResearchStatus[] = [];
  let folderMaterialized = false;

  try {
    if (inspection.kind === "complete" && plan) {
      const importResult = await materializeFeuilProjectImport(app, plan, normalizedDest);
      folderMaterialized = true;

      // Capture pre-existing scoped state immediately before mutating settings.
      settingsJournal = captureSettingsRollbackJournal(settings, normalizedDest, manuscriptRootPath);
      const hadActiveFolder = Boolean(settings.projectFolder && settings.projects.includes(settings.projectFolder));
      const hadManuscript = settings.projects.includes(manuscriptRootPath);
      const prePacketRefs = new Set<EditorialPacketItem>(settings.editorialPackets ?? []);
      settingsJournal.mutated = true;

      // Apply isolated settings for the restored project only.
      applyFeuilProjectImportSettings(settings, importResult);

      if (settings.projectFolder && !hadActiveFolder && settings.projects.includes(settings.projectFolder)) {
        settingsJournal.addedProjectFolder = settings.projectFolder;
      }
      if (!hadManuscript && settings.projects.includes(manuscriptRootPath)) {
        settingsJournal.addedManuscriptProject = true;
      }
      recordWrittenRecordKeys(settings.orders, normalizedDest, settingsJournal.writtenOrderKeys);
      recordWrittenRecordKeys(settings.folderPositions, normalizedDest, settingsJournal.writtenPositionKeys);
      recordWrittenRecordKeys(settings.folderGoals, normalizedDest, settingsJournal.writtenGoalKeys);
      recordWrittenRecordKeys(settings.editorialDocuments, normalizedDest, settingsJournal.writtenEditorialDocKeys);
      if (importResult.settingsPatch.editorial) {
        settingsJournal.editorialPacketsMutated = true;
        for (const packet of settings.editorialPackets ?? []) {
          if (!prePacketRefs.has(packet)) settingsJournal.addedEditorialPackets.add(packet);
        }
      }

      // Re-attach external documentary research references without touching external folders.
      const meta = settings.projectMeta[manuscriptRootPath] ??= {};
      const links = meta.researchFolderLinks ??= {};
      for (const ref of inspection.referencedExternalResearch) {
        const binderKey = ref.binderPath === "."
          ? manuscriptRootPath
          : normalizePath(`${manuscriptRootPath}/${ref.binderPath}`);
        links[binderKey] = ref.targetPath;
        const existsInVault = app.vault.getAbstractFileByPath(ref.targetPath) instanceof TFolder;
        referencedExternalResearch.push({ ...ref, existsInVault });
        if (!existsInVault) {
          warnings.push(t("backup.restore.warning.missingExternalResearch", { path: ref.targetPath }));
        }
      }
    } else if (legacyTree) {
      await materializeLegacyTree(app, normalizedDest, legacyTree, () => {
        folderMaterialized = true;
      });

      settingsJournal = captureSettingsRollbackJournal(settings, normalizedDest, manuscriptRootPath);
      settingsJournal.mutated = true;
      if (settings.projectFolder && !settings.projects.includes(settings.projectFolder)) {
        settings.projects.push(settings.projectFolder);
        settingsJournal.addedProjectFolder = settings.projectFolder;
      }
      if (!settings.projects.includes(manuscriptRootPath)) {
        settings.projects.push(manuscriptRootPath);
        settingsJournal.addedManuscriptProject = true;
      }
      const manuscriptFolder = app.vault.getAbstractFileByPath(manuscriptRootPath);
      if (manuscriptFolder instanceof TFolder) {
        const meta = settings.projectMeta[manuscriptRootPath] ??= {};
        if (inspection.hasLegacyOutline) {
          const outlineOrder = await readBackupOutlineColumnOrder(rawArchiveBuffer).catch(() => null);
          if (outlineOrder) applyBackupOutlineColumnOrder(app, manuscriptFolder, meta, outlineOrder);
        }
        if (inspection.hasLegacyFilters) {
          const filterPrefs = await readBackupFilterPreferences(rawArchiveBuffer).catch(() => null);
          if (filterPrefs) {
            meta.sheetFilters = { ...meta.sheetFilters, ...filterPrefs.filters };
            if (filterPrefs.continu) {
              applyBackupContinuPreferences(app, manuscriptFolder, meta, filterPrefs.continu);
            }
          }
        }
        if (inspection.hasLegacySheetCarnets) {
          const registry = await restoreBackupSheetCarnets(app, manuscriptFolder, meta, rawArchiveBuffer).catch(() => null);
          if (registry && Object.keys(registry).length > 0) {
            meta.sheetCarnets = registry;
          }
        }
      }
      warnings.push(...buildLegacyMissingWarnings(inspection.missingMetadata));
    } else {
      throw new BackupRestoreError("corrupt-archive", "Backup archive could not be prepared for restoration.");
    }

    await remapRestoredInternalReferences(
      app,
      settings,
      inspection.sourceProjectRoot,
      normalizedDest,
      manuscriptRootPath,
      warnings,
    );

    const saveStatus = await options.persistSettings();
    if (saveStatus.status !== "saved") {
      throw new BackupRestoreError(
        "settings-save-failed",
        `Could not persist settings for restored project (${saveStatus.reason ?? "aborted"}).`,
      );
    }

    return {
      kind: inspection.kind,
      projectRootPath: normalizedDest,
      manuscriptRootPath,
      warnings,
      missingMetadata: [...inspection.missingMetadata],
      archivedFileCount: inspection.fileCount,
      referencedExternalResearch,
    };
  } catch (error) {
    if (settingsJournal) {
      rollbackSettingsJournal(settings, settingsJournal, manuscriptRootPath);
    }
    if (folderMaterialized) {
      await cleanupDestinationFolder(app, normalizedDest, error);
    }
    if (error instanceof BackupRestoreError) throw error;
    throw new BackupRestoreError(
      "write-failed",
      error instanceof Error ? error.message : "Backup restoration failed.",
      { originalError: error },
    );
  }
}

export function suggestUniqueRestoreFolderName(app: App, parentPath: string, baseName: string): string {
  const cleanBase = baseName.trim() || "Projet";
  const safeBase = cleanBase
    .split("")
    .map((ch) => (/[<>:"/\\|?*]/.test(ch) ? "-" : ch))
    .join("")
    .replace(/[. ]+$/, "") || "Projet";
  const suffix = t("backup.restore.defaultFolderSuffix");
  const normParent = normalizePath(parentPath.trim());

  const exists = (candidateName: string): boolean => {
    if (!isPortableSegment(candidateName)) return true;
    const candidatePath = normParent ? normalizePath(`${normParent}/${candidateName}`) : candidateName;
    if (app.vault.getAbstractFileByPath(candidatePath)) return true;
    const lower = candidateName.toLowerCase();
    const parentFolder = normParent ? app.vault.getAbstractFileByPath(normParent) : app.vault.getAbstractFileByPath("");
    if (parentFolder instanceof TFolder && parentFolder.children.some((c) => c.name.toLowerCase() === lower)) {
      return true;
    }
    return false;
  };

  const first = `${safeBase} (${suffix})`;
  if (!exists(first)) return first;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${safeBase} (${suffix} ${i})`;
    if (!exists(candidate)) return candidate;
  }
  return `${safeBase} (${suffix} ${Date.now()})`;
}
