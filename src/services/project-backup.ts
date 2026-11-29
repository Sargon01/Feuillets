import { TFile, TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";
import JSZip from "jszip";
import { ensureFolder } from "./project-files.js";
import { feuilletsAuxiliaryPath, isStructuredManuscriptRoot } from "./folder-structure.js";
import { normalizeOutlineSort, type OutlineSort } from "../utils/outline-columns.js";
import { readSheetFilterState } from "./sheet-filters.js";
import { isFolderWorkspaceConfigEmpty, workspaceScopeToFolderPath } from "./folder-workspaces.js";

/** Dossier des sauvegardes .zip automatiques d'un projet — même convention
 * que _Recherche/_Versions/_Snapshots (voisin du dossier manuscrit s'il y
 * en a un, sinon enfant du dossier projet). */
type BackupSettings = { backupKeepCount?: number; projectMeta?: Record<string, ProjectMeta> };
const FILTERS_ENTRY = "feuillets-project-filters.json";
const OUTLINE_ENTRY = "feuillets-outline-columns.json";

type BackupOutlineColumnOrder = {
  project: string[];
  workspaces: Record<string, string[]>;
  sort?: { project: OutlineSort; workspaces: Record<string, OutlineSort> };
};

function isColumnOrder(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === "string");
}

export async function readBackupOutlineColumnOrder(data: ArrayBuffer): Promise<BackupOutlineColumnOrder | null> {
  const zip = await JSZip.loadAsync(data);
  const json = await zip.file(OUTLINE_ENTRY)?.async("text");
  if (!json) return null;
  const payload = JSON.parse(json) as { version?: unknown; project?: unknown; workspaces?: unknown; sort?: BackupOutlineColumnOrder["sort"] } | null;
  if (payload?.version !== 1 || !isColumnOrder(payload.project)) return null;
  const { workspaces } = payload;
  if (!workspaces || typeof workspaces !== "object" || Array.isArray(workspaces)) return null;
  const sort = payload.sort;
  return {
    project: payload.project,
    workspaces: Object.fromEntries(Object.entries(workspaces).filter(([, order]) => isColumnOrder(order))),
    ...(sort && typeof sort === "object" && sort.workspaces && typeof sort.workspaces === "object" && !Array.isArray(sort.workspaces)
      ? { sort: {
        project: normalizeOutlineSort(sort.project),
        workspaces: Object.fromEntries(Object.entries(sort.workspaces).map(([scope, value]) => [scope, normalizeOutlineSort(value)])),
      } } : {}),
  };
}

export function applyBackupOutlineColumnOrder(app: App, root: TFolder, meta: ProjectMeta, order: BackupOutlineColumnOrder): void {
  meta.outlineColumnOrder = [...order.project];
  const workspaces = new Map(Object.entries(meta.folderWorkspaces ?? {}));
  for (const [scope, config] of workspaces) {
    if (!config || (config.outlineColumnOrder === undefined && (!order.sort || config.outlineSort === undefined))) continue;
    delete config.outlineColumnOrder;
    if (order.sort) delete config.outlineSort;
    if (isFolderWorkspaceConfigEmpty(config)) workspaces.delete(scope);
  }
  const localSorts = new Map(Object.entries(order.sort?.workspaces ?? {}));
  if (order.sort) meta.outlineSort = order.sort.project;
  for (const scope of new Set([...Object.keys(order.workspaces), ...localSorts.keys()])) {
    const path = workspaceScopeToFolderPath(root.path, scope);
    if (!path || !(app.vault.getAbstractFileByPath(path) instanceof TFolder)) continue;
    const config = workspaces.get(scope) ?? { version: 1 };
    if (Object.prototype.hasOwnProperty.call(order.workspaces, scope)) config.outlineColumnOrder = [...order.workspaces[scope]];
    const sort = localSorts.get(scope);
    if (sort !== undefined) config.outlineSort = sort;
    workspaces.set(scope, config);
  }
  if (workspaces.size) meta.folderWorkspaces = Object.fromEntries(workspaces);
  else delete meta.folderWorkspaces;
}

/** Filter metadata is carried by the existing ZIP independently of its
 * internal vault paths so the restored project can have a different name. */
export async function readBackupSheetFilters(data: ArrayBuffer): Promise<ProjectSheetFilters | null> {
  const zip = await JSZip.loadAsync(data);
  const json = await zip.file(FILTERS_ENTRY)?.async("text");
  if (!json) return null;
  const payload = JSON.parse(json) as { version?: unknown; filters?: ProjectSheetFilters };
  if (payload?.version !== 1 || !payload.filters || typeof payload.filters !== "object" || Array.isArray(payload.filters)) return null;
  const { binder, board, arcs } = payload.filters;
  return { binder: readSheetFilterState("binder", binder), board: readSheetFilterState("board", board), arcs: readSheetFilterState("arcs", arcs) };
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

async function addFolderToZip(app: App, zip: JSZip, folder: TFolder, skipPath: string): Promise<void> {
  const jobs: Array<Promise<void>> = [];
  for (const child of folder.children) {
    if (child.path === skipPath) continue;
    if (child instanceof TFolder) {
      jobs.push(addFolderToZip(app, zip, child, skipPath));
    } else if (child instanceof TFile) {
      jobs.push(app.vault.readBinary(child).then((buf) => { zip.file(child.path, buf); }));
    }
  }
  await Promise.all(jobs);
}

/** Copie .zip de tout le projet actif (manuscrit + recherche + versions +
 * snapshots — tout ce qui vit sous le dossier de base du projet), en
 * complément des _Versions manuelles : un filet de sécurité automatique
 * si l'auteur oublie de dupliquer avant une grosse réécriture, comme la
 * sauvegarde de projet de Scrivener à la fermeture. Fait tourner la
 * rotation (settings.backupKeepCount) après écriture. Retourne le chemin
 * du .zip créé. */
export async function createProjectBackup(app: App, root: TFolder, settings: BackupSettings): Promise<string> {
  const base = getBackupSourceRoot(root);
  const existing = getBackupsRoot(app, root);
  const backupsPath = existing?.path ?? feuilletsAuxiliaryPath(root, "backups");
  await ensureFolder(app, backupsPath);

  const zip = new JSZip();
  await addFolderToZip(app, zip, base, backupsPath);
  if (settings.projectMeta) {
    const meta = settings.projectMeta[root.path];
    const filters = meta?.sheetFilters ?? {};
    zip.file(FILTERS_ENTRY, JSON.stringify({ version: 1, filters }));
    const workspaces = Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) =>
      isColumnOrder(config?.outlineColumnOrder) ? [[scope, config.outlineColumnOrder]] : []));
    const project = isColumnOrder(meta?.outlineColumnOrder) ? meta.outlineColumnOrder : [];
    const sort = {
      project: normalizeOutlineSort(meta?.outlineSort),
      workspaces: Object.fromEntries(Object.entries(meta?.folderWorkspaces ?? {}).flatMap(([scope, config]) =>
        config?.outlineSort === undefined ? [] : [[scope, normalizeOutlineSort(config.outlineSort)]])),
    };
    zip.file(OUTLINE_ENTRY, JSON.stringify({ version: 1, project, workspaces, sort }));
  }
  const data = await zip.generateAsync({ type: "arraybuffer" });

  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}h${p(d.getMinutes())}`;
  const destPath = normalizePath(`${backupsPath}/${base.name} ${stamp}.zip`);
  await app.vault.createBinary(destPath, data);

  await rotateBackups(app, backupsPath, settings.backupKeepCount);
  return destPath;
}

async function rotateBackups(app: App, backupsPath: string, keepCount: number | undefined): Promise<void> {
  const folder = app.vault.getAbstractFileByPath(backupsPath);
  if (!(folder instanceof TFolder)) return;
  const keep = Math.max(1, keepCount || 1);
  const zips = folder.children
    .filter((c): c is TFile => c instanceof TFile && c.extension === "zip")
    .sort((a, b) => b.stat.mtime - a.stat.mtime);
  for (const old of zips.slice(keep)) {
    await app.fileManager.trashFile(old);
  }
}
