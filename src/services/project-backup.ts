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

/** Dossier des sauvegardes .zip automatiques d'un projet — même convention
 * que _Recherche/_Versions/_Snapshots (voisin du dossier manuscrit s'il y
 * en a un, sinon enfant du dossier projet). */
type BackupSettings = {
  backupKeepCount?: number;
  backupKeepHistory?: boolean;
  projectMeta?: Record<string, ProjectMeta>;
  orders?: Record<string, string[]>;
  folderPositions?: Record<string, number>;
  folderGoals?: Record<string, number>;
};
const FILTERS_ENTRY = "feuillets-project-filters.json";
const OUTLINE_ENTRY = "feuillets-outline-columns.json";
const SHEET_CARNETS_ENTRY = "feuillets-sheet-carnets.json";
export const BACKUP_MANIFEST_ENTRY = "feuillets-backup.json";
export const BACKUP_METADATA_ENTRIES = [FILTERS_ENTRY, OUTLINE_ENTRY, SHEET_CARNETS_ENTRY, BACKUP_MANIFEST_ENTRY];

/** Ce que les fichiers ne disent pas : où était le projet et ses réglages
 * (ordre manuel compris). Lu par la restauration dans un dossier neuf. */
export type BackupManifest = {
  version: 1;
  basePath: string;
  manuscriptPath: string;
  settings: {
    orders: Record<string, string[]>;
    folderPositions: Record<string, number>;
    folderGoals: Record<string, number>;
    projectMeta: Record<string, ProjectMeta>;
  };
};

/** Entrées du projet, en ordre stable pour que deux archives se comparent. */
function entriesWithin<T>(record: Record<string, T> | undefined, base: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record ?? {})
    .filter(([path]) => path === base || path.startsWith(`${base}/`))
    .sort(([a], [b]) => a.localeCompare(b)));
}

function backupManifest(settings: BackupSettings, base: TFolder, root: TFolder): BackupManifest {
  const meta = { ...settings.projectMeta?.[root.path] };
  delete meta.sheetCarnets; // lié aux dates de création : voir SHEET_CARNETS_ENTRY
  return {
    version: 1,
    basePath: base.path,
    manuscriptPath: root.path,
    settings: {
      orders: entriesWithin(settings.orders, base.path),
      folderPositions: entriesWithin(settings.folderPositions, base.path),
      folderGoals: entriesWithin(settings.folderGoals, base.path),
      projectMeta: { [root.path]: meta },
    },
  };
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
  const archive = await prepareProjectBackup(app, root, settings);
  return writeProjectBackup(app, archive, settings);
}

/** Variante du minuteur : n'écrit rien (et ne fait donc tourner aucune
 * archive) si le contenu est identique à celui de la plus récente. */
export async function createAutomaticProjectBackup(app: App, root: TFolder, settings: BackupSettings): Promise<string | null> {
  const archive = await prepareProjectBackup(app, root, settings);
  const latest = listBackups(app, archive.backupsPath)[0];
  if (latest && await hasSameContent(app, archive.zip, latest)) return null;
  return writeProjectBackup(app, archive, settings);
}

type PreparedBackup = { zip: JSZip; baseName: string; backupsPath: string };

async function prepareProjectBackup(app: App, root: TFolder, settings: BackupSettings): Promise<PreparedBackup> {
  const base = getBackupSourceRoot(root);
  const existing = getBackupsRoot(app, root);
  const backupsPath = existing?.path ?? feuilletsAuxiliaryPath(root, "backups");
  await ensureFolder(app, backupsPath);

  const zip = new JSZip();
  await addFolderToZip(app, zip, base, backupsPath);
  if (settings.projectMeta) {
    const meta = settings.projectMeta[root.path];
    if (meta?.sheetCarnets && Object.keys(meta.sheetCarnets).length) {
      zip.file(SHEET_CARNETS_ENTRY, JSON.stringify({
        version: 1,
        manuscriptPath: root.path,
        entries: portableSheetCarnets(app.vault, root, meta.sheetCarnets),
      }));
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
    zip.file(FILTERS_ENTRY, JSON.stringify({ version: 1, filters, continu }));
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
    zip.file(OUTLINE_ENTRY, JSON.stringify({ version: 1, project, workspaces, sort, dateFormat, properties }));
  }
  zip.file(BACKUP_MANIFEST_ENTRY, JSON.stringify(backupManifest(settings, base, root)));
  return { zip, baseName: base.name, backupsPath };
}

async function writeProjectBackup(app: App, { zip, baseName, backupsPath }: PreparedBackup, settings: BackupSettings): Promise<string> {
  const data = await zip.generateAsync({ type: "arraybuffer" });

  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}h${p(d.getMinutes())}`;
  const destPath = normalizePath(`${backupsPath}/${baseName} ${stamp}.zip`);
  await app.vault.createBinary(destPath, data);

  await rotateBackups(app, backupsPath, settings, destPath);
  return destPath;
}

const DAILY_BACKUPS_KEPT = 7;
const WEEKLY_BACKUPS_KEPT = 4;

/** Date d'une archive : l'horodatage de son nom, car la synchronisation
 * entre appareils peut réécrire mtime ; mtime pour les autres ZIP. */
function backupDate(file: TFile): Date {
  const m = / (\d{4})-(\d{2})-(\d{2}) (\d{2})h(\d{2})\.zip$/.exec(file.path);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : new Date(new Date(file.stat.mtime).setSeconds(0, 0));
}

/** Archives du dossier, la plus récente d'abord. */
function listBackups(app: App, backupsPath: string): TFile[] {
  const folder = app.vault.getAbstractFileByPath(backupsPath);
  if (!(folder instanceof TFolder)) return [];
  return folder.children
    .filter((c): c is TFile => c instanceof TFile && c.extension === "zip")
    .sort((a, b) => backupDate(b).getTime() - backupDate(a).getTime() || b.stat.mtime - a.stat.mtime);
}

/** Une archive illisible compte comme différente : on en écrit une neuve. */
async function hasSameContent(app: App, zip: JSZip, previous: TFile): Promise<boolean> {
  try {
    const other = await JSZip.loadAsync(await app.vault.readBinary(previous));
    const names = (z: JSZip) => Object.keys(z.files).filter((name) => !z.files[name].dir).sort();
    const current = names(zip);
    const before = names(other);
    if (current.length !== before.length || current.some((name, i) => name !== before[i])) return false;
    for (const name of current) {
      const a = await zip.files[name].async("uint8array");
      const b = await other.files[name].async("uint8array");
      if (a.length !== b.length || a.some((byte, i) => byte !== b[i])) return false;
    }
    return true;
  } catch (e) {
    console.error("Feuillets : sauvegarde précédente illisible", previous.path, e);
    return false;
  }
}

/** Indices à conserver parmi des dates classées de la plus récente à la plus
 * ancienne : les keepCount dernières puis, avec l'historique, la dernière de
 * chacun des 7 derniers jours sauvegardés et celle de chacune des 4 semaines
 * sauvegardées précédentes. Les jours sans sauvegarde ne comptent pas : une
 * longue pause ne vide pas l'historique. */
export function selectBackupsToKeep(dates: Date[], keepCount: number, keepHistory: boolean): Set<number> {
  const keep = new Set<number>();
  for (let i = 0; i < Math.min(dates.length, Math.max(1, keepCount)); i++) keep.add(i);
  if (!keepHistory) return keep;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const week = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
  const days = new Set<number>();
  const coveredWeeks = new Set<number>();
  const olderWeeks = new Set<number>();
  dates.forEach((date, i) => {
    if (days.has(day(date))) return;
    if (days.size < DAILY_BACKUPS_KEPT) {
      days.add(day(date));
      coveredWeeks.add(week(date));
      keep.add(i);
    } else if (!coveredWeeks.has(week(date)) && !olderWeeks.has(week(date)) && olderWeeks.size < WEEKLY_BACKUPS_KEPT) {
      olderWeeks.add(week(date));
      keep.add(i);
    }
  });
  return keep;
}

async function rotateBackups(app: App, backupsPath: string, settings: BackupSettings, written: string): Promise<void> {
  const zips = listBackups(app, backupsPath);
  const keep = selectBackupsToKeep(zips.map(backupDate), settings.backupKeepCount || 1, settings.backupKeepHistory !== false);
  for (const [i, old] of zips.entries()) {
    /* L'archive qui vient d'être écrite reste, même si un autre appareil
       en a daté dans le futur. */
    if (!keep.has(i) && old.path !== written) await app.fileManager.trashFile(old);
  }
}
