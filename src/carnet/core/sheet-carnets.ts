import { TFile, type App, type TFolder } from "obsidian";
import { manuscriptPathIsProtected } from "../../services/folder-structure.js";
import type { Locale } from "../../i18n/index.js";
import type { CanvasData } from "../canvas/types.js";
import { createEmptyCarnetCanvas, ensureCarnetCanvasFolder, findRegisteredCarnetCanvas, folderPathToRelativeScope, isCarnetId, registeredCarnetCanvasPath, relativeScopeToFolderPath } from "./folder-carnets.js";
import { createSheetCarnetScope, type SheetCarnetScope } from "./scope.js";

/** UUID keys keep a detached Carnet even when a different sheet reuses its path.
 * Paths are relative to the manuscript. The filesystem birth time identifies
 * the original sheet across edits, renames and moves within the project. */
export type SheetCarnetRegistration = { version: 1; path: string; ownerCreatedAt: number | null; movedPath?: string };
export type SheetCarnetRegistry = Record<string, SheetCarnetRegistration>;
export type PortableSheetCarnets = Record<string, { version: 1; path: string; attached: boolean }>;
type VaultLookup = Pick<App["vault"], "getAbstractFileByPath">;

export function sheetCarnetScope(project: TFolder, manuscript: TFolder, sheet: TFile, compileFileName?: unknown): SheetCarnetScope | null {
  const scope = createSheetCarnetScope(project.path, manuscript.path, sheet.path);
  if (!scope || sheet.extension !== "md" || sheet.basename === sheet.parent?.name || sheet.name === compileFileName) return null;
  const relative = sheet.path.slice(manuscript.path.length + 1);
  if (relative.split("/").slice(0, -1).some((name) => name.startsWith("_") || name.startsWith(".")) || manuscriptPathIsProtected(manuscript, sheet.path)) return null;
  return scope;
}

function readRegistration(value: unknown): value is { version: 1; path: string } {
  if (!value || typeof value !== "object") return false;
  const { version, path } = value as Partial<SheetCarnetRegistration>;
  return version === 1 && typeof path === "string" && path.endsWith(".md") && relativeScopeToFolderPath("manuscript", path) !== null;
}

function validCreationTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function getSheetCarnetRegistration(registry: SheetCarnetRegistry | undefined, id: string): SheetCarnetRegistration | null {
  const entry = registry?.[id];
  if (!isCarnetId(id) || !readRegistration(entry) || (entry.ownerCreatedAt !== null && !validCreationTime(entry.ownerCreatedAt))) return null;
  if (entry.movedPath !== undefined && (typeof entry.movedPath !== "string" || !relativeScopeToFolderPath("vault", entry.movedPath))) return null;
  return entry;
}

export function sheetCarnetOwner(vault: VaultLookup, manuscriptPath: string, entry: SheetCarnetRegistration): TFile | null {
  if (entry.movedPath) return null;
  const path = relativeScopeToFolderPath(manuscriptPath, entry.path);
  const file = path ? vault.getAbstractFileByPath(path) : null;
  return file instanceof TFile && file.extension === "md" && file.stat.ctime === entry.ownerCreatedAt ? file : null;
}

function findSheetRegistrationId(registry: SheetCarnetRegistry | undefined, scope: SheetCarnetScope, sheet: TFile): string | null {
  const relative = folderPathToRelativeScope(scope.manuscriptRootPath, scope.sheetPath);
  return Object.keys(registry ?? {}).find((id) => {
    const entry = getSheetCarnetRegistration(registry, id);
    return entry?.path === relative && !entry.movedPath && entry.ownerCreatedAt === sheet.stat.ctime;
  }) ?? null;
}

export function resolveSheetCarnet(vault: VaultLookup, manuscript: TFolder, meta: ProjectMeta | undefined, scope: SheetCarnetScope, sheet: TFile): TFile | null {
  const id = findSheetRegistrationId(meta?.sheetCarnets, scope, sheet);
  return id ? findRegisteredCarnetCanvas(vault, manuscript, id) : null;
}

export function sheetCarnetForCanvas(vault: VaultLookup, manuscript: TFolder, meta: ProjectMeta | undefined, file: TFile | null | undefined): SheetCarnetRegistration | null {
  if (file?.extension !== "canvas") return null;
  const entry = getSheetCarnetRegistration(meta?.sheetCarnets, file.basename);
  return entry && findRegisteredCarnetCanvas(vault, manuscript, file.basename) === file ? entry : null;
}

export function sheetCarnetLabel(path: string, otherPaths: readonly string[]): string {
  const parts = path.replace(/\.md$/, "").split("/");
  const name = parts[parts.length - 1];
  const homonyms = otherPaths.filter((other) => other !== path && other.slice(other.lastIndexOf("/") + 1) === `${name}.md`);
  for (let depth = 1; depth < parts.length; depth++) {
    const label = parts.slice(-depth).join("/");
    if (homonyms.every((other) => other.replace(/\.md$/, "").split("/").slice(-depth).join("/") !== label)) return label;
  }
  return parts.join("/");
}

export async function createSheetCarnet(
  app: App,
  manuscript: TFolder,
  meta: ProjectMeta,
  sheet: TFile,
  resolveScope: () => SheetCarnetScope | null,
  locale: Locale,
): Promise<TFile | null> {
  const initial = resolveScope();
  const ctime = sheet.stat.ctime;
  if (!initial || !validCreationTime(ctime)) return null;

  const id = crypto.randomUUID();
  const path = registeredCarnetCanvasPath(manuscript, id, locale);
  if (!path || meta.sheetCarnets?.[id] || findRegisteredCarnetCanvas(app.vault, manuscript, id)) return null;
  await ensureCarnetCanvasFolder(app, path);

  const scope = resolveScope();
  if (!scope || registeredCarnetCanvasPath(manuscript, id, locale) !== path) return null;
  const existing = resolveSheetCarnet(app.vault, manuscript, meta, scope, sheet);
  if (existing) return existing;
  const relative = folderPathToRelativeScope(scope.manuscriptRootPath, scope.sheetPath);
  if (!relative) return null;

  const file = await createEmptyCarnetCanvas(app, path);
  const current = resolveScope();
  const ownerPath = current ? folderPathToRelativeScope(current.manuscriptRootPath, current.sheetPath) : null;
  const retiredId = current ? findSheetRegistrationId(meta.sheetCarnets, current, sheet) : null;
  const registry = meta.sheetCarnets ??= {};
  if (retiredId) {
    const restored = findRegisteredCarnetCanvas(app.vault, manuscript, retiredId);
    if (restored) {
      registry[id] = { version: 1, path: ownerPath ?? relative, ownerCreatedAt: null };
      return restored;
    }
    registry[retiredId] = { ...registry[retiredId], ownerCreatedAt: null };
  }
  registry[id] = { version: 1, path: ownerPath ?? relative, ownerCreatedAt: ownerPath ? ctime : null };
  return file;
}

/** Portable copies rebind only owners verified in the source project. */
export function portableSheetCarnets(vault: VaultLookup, manuscript: TFolder, registry: SheetCarnetRegistry): PortableSheetCarnets {
  const portable: PortableSheetCarnets = {};
  for (const id of Object.keys(registry)) {
    const entry = getSheetCarnetRegistration(registry, id);
    if (entry) portable[id] = { version: 1, path: entry.path, attached: !!sheetCarnetOwner(vault, manuscript.path, entry) };
  }
  return portable;
}

export function readPortableSheetCarnets(value: unknown): PortableSheetCarnets {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: PortableSheetCarnets = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!isCarnetId(id) || !readRegistration(entry) || !("attached" in entry) || typeof entry.attached !== "boolean") continue;
    result[id] = { version: 1, path: entry.path, attached: entry.attached };
  }
  return result;
}

export function bindPortableSheetCarnets(vault: VaultLookup, manuscript: TFolder, portable: PortableSheetCarnets, verifiedOwner?: (path: string) => boolean): SheetCarnetRegistry {
  const result: SheetCarnetRegistry = {};
  const owners = new Set<string>();
  for (const [id, entry] of Object.entries(portable)) {
    const path = relativeScopeToFolderPath(manuscript.path, entry.path);
    if (!path || !findRegisteredCarnetCanvas(vault, manuscript, id)) continue;
    const owner = entry.attached && !owners.has(path) && (!verifiedOwner || verifiedOwner(path)) ? vault.getAbstractFileByPath(path) : null;
    const ctime = owner instanceof TFile && owner.extension === "md" && validCreationTime(owner.stat.ctime) ? owner.stat.ctime : null;
    result[id] = { version: 1, path: entry.path, ownerCreatedAt: ctime };
    if (ctime !== null) owners.add(path);
  }
  return result;
}

/** Native Canvas file cards and group backgrounds reference vault paths. */
export async function rebaseImportedSheetCarnetLinks(vault: App["vault"], manuscript: TFolder, registry: SheetCarnetRegistry, sourceRoot: string, destinationRoot: string): Promise<void> {
  if (!sourceRoot || sourceRoot === destinationRoot) return;
  for (const id of Object.keys(registry)) {
    const file = findRegisteredCarnetCanvas(vault, manuscript, id);
    if (!file) continue;
    const raw = await vault.read(file);
    let data: CanvasData;
    try { data = JSON.parse(raw) as CanvasData; } catch { continue; }
    if (!Array.isArray(data?.nodes)) continue;
    let changed = false;
    for (const node of data.nodes) {
      const property = node?.type === "file" ? "file" : node?.type === "group" ? "background" : null;
      const path = property && node[property];
      if (typeof path !== "string" || !path.startsWith(`${sourceRoot}/`) || !property) continue;
      const target = relativeScopeToFolderPath(destinationRoot, path.slice(sourceRoot.length + 1));
      if (target && vault.getAbstractFileByPath(target) instanceof TFile) {
        node[property] = target;
        changed = true;
      }
    }
    if (changed) await vault.modify(file, JSON.stringify(data, null, "\t"));
  }
}
