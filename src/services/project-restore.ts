import { TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";
import JSZip from "jszip";
import { ensureFolder } from "./project-files.js";
import { isStructuredManuscriptRoot } from "./folder-structure.js";
import {
  applyBackupContinuPreferences, applyBackupOutlineColumnOrder, readBackupFilterPreferences,
  readBackupOutlineColumnOrder, restoreBackupSheetCarnets, BACKUP_METADATA_ENTRIES,
  BACKUP_MANIFEST_ENTRY, type BackupManifest,
} from "./project-backup.js";
import { remapFeuilletsPathReferences } from "../carnet/core/path-reference-maintenance.js";
import { remapWorkspaceCitationResourcePaths } from "./workspace-citations.js";
import { remapCrossReferencesAfterRename } from "./cross-reference-store.js";
import { remapCitationRegistryAfterRename } from "./citation-registry.js";

export interface RestoredProject {
  path: string;
  manuscriptPath: string;
  files: number;
  skipped: number;
  /** false pour les archives antérieures au manifeste : seul le
   * frontmatter `order` des fichiers est alors disponible. */
  orderRestored: boolean;
}

const isSafeRelativePath = (path: string): boolean =>
  !path.includes("\\") && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** Archives sans manifeste : le nom du ZIP donne le nom du dossier
 * sauvegardé ; à défaut, le plus long préfixe commun. */
function guessBasePath(names: string[], zipName: string): string {
  const folders = names.map((name) => name.split("/").slice(0, -1));
  let common = folders[0] ?? [];
  for (const parts of folders) {
    let i = 0;
    while (i < common.length && common[i] === parts[i]) i++;
    common = common.slice(0, i);
  }
  const project = / \d{4}-\d{2}-\d{2} \d{2}h\d{2}\.zip$/.test(zipName)
    ? zipName.replace(/ \d{4}-\d{2}-\d{2} \d{2}h\d{2}\.zip$/, "") : null;
  const at = project === null ? -1 : common.lastIndexOf(project);
  return (at >= 0 ? common.slice(0, at + 1) : common).join("/");
}

async function readManifest(zip: JSZip): Promise<BackupManifest | null> {
  const json = await zip.file(BACKUP_MANIFEST_ENTRY)?.async("text");
  if (!json) return null;
  const manifest = JSON.parse(json) as BackupManifest | null;
  return manifest?.version === 1 && typeof manifest.basePath === "string"
    && typeof manifest.manuscriptPath === "string" && manifest.settings ? manifest : null;
}

function freeFolderPath(app: App, parent: string, name: string): string {
  for (let i = 1; ; i++) {
    const path = normalizePath(`${parent ? `${parent}/` : ""}${name}${i > 1 ? ` ${i}` : ""}`);
    if (!app.vault.getAbstractFileByPath(path)) return path;
  }
}

/** N'ajoute que des clés absentes : rien d'existant n'est remplacé. */
function addMissing<T>(target: Record<string, T>, source: Record<string, T> | undefined): void {
  for (const [key, value] of Object.entries(source ?? {})) if (!(key in target)) target[key] = value;
}

/** Restaure une archive dans un dossier NEUF. Aucun fichier ni réglage
 * existant n'est modifié, et le projet actif ne change pas. */
export async function restoreProjectBackup(
  app: App,
  settings: FeuilletsSettings,
  data: ArrayBuffer,
  zipName: string,
  label: string,
): Promise<RestoredProject> {
  const zip = await JSZip.loadAsync(data);
  const manifest = await readManifest(zip);
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir && !BACKUP_METADATA_ENTRIES.includes(name));
  const basePath = manifest?.basePath ?? guessBasePath(names, zipName);
  const prefix = basePath ? `${basePath}/` : "";
  const entries = names.filter((name) => name.startsWith(prefix) && isSafeRelativePath(name.slice(prefix.length)));
  if (!entries.length) throw new Error("empty backup");

  const originalName = basePath.split("/").pop() || zipName.replace(/\.zip$/, "");
  const originalParent = parentOf(basePath);
  const parent = app.vault.getAbstractFileByPath(originalParent) instanceof TFolder ? originalParent : "";
  const destination = freeFolderPath(app, parent, `${originalName} (${label})`);
  await ensureFolder(app, destination);
  for (const name of entries) {
    const path = normalizePath(`${destination}/${name.slice(prefix.length)}`);
    await ensureFolder(app, parentOf(path));
    await app.vault.createBinary(path, await zip.files[name].async("arraybuffer"));
  }

  let manuscriptPath = destination;
  if (manifest && manifest.manuscriptPath.startsWith(prefix)) {
    manuscriptPath = normalizePath(`${destination}/${manifest.manuscriptPath.slice(prefix.length)}`);
    await ensureFolder(app, manuscriptPath);
  } else if (!manifest) {
    const folder = app.vault.getAbstractFileByPath(destination);
    const child = folder instanceof TFolder
      ? folder.children.find((c): c is TFolder => c instanceof TFolder && isStructuredManuscriptRoot(c)) : undefined;
    if (child) manuscriptPath = child.path;
  }
  const root = app.vault.getAbstractFileByPath(manuscriptPath);
  if (!(root instanceof TFolder)) throw new Error("manuscript folder missing");

  settings.projectMeta ??= {};
  if (manifest) {
    const copy = structuredClone(manifest.settings) as unknown as FeuilletsSettings;
    remapWorkspaceCitationResourcePaths(app, copy, basePath, destination);
    remapFeuilletsPathReferences(copy, basePath, destination);
    addMissing(settings.orders, copy.orders);
    addMissing(settings.folderPositions, copy.folderPositions);
    addMissing(settings.folderGoals ??= {}, copy.folderGoals);
    addMissing(settings.projectMeta, copy.projectMeta);
  }
  const meta = settings.projectMeta[manuscriptPath] ??= {};
  if (!manifest) {
    const preferences = await readBackupFilterPreferences(data);
    if (preferences) {
      meta.sheetFilters = preferences.filters;
      if (preferences.continu) applyBackupContinuPreferences(app, root, meta, preferences.continu);
    }
    const outline = await readBackupOutlineColumnOrder(data);
    if (outline) applyBackupOutlineColumnOrder(app, root, meta, outline);
  }
  const sheetCarnets = await restoreBackupSheetCarnets(app, root, meta, data);
  if (sheetCarnets) meta.sheetCarnets = sheetCarnets;
  if (!settings.projects.includes(manuscriptPath)) settings.projects.push(manuscriptPath);

  /* Seuls ces deux stockages gardent des chemins complets ; les autres sont
     relatifs au manuscrit. Ils sont réécrits dans la copie restaurée. */
  if (basePath) {
    const restored = { ...settings, projectFolder: manuscriptPath };
    for (const remap of [remapCrossReferencesAfterRename, remapCitationRegistryAfterRename]) {
      await remap(app, restored, basePath, destination).catch((error: unknown) => {
        console.error("Feuillets : références de la copie restaurée", destination, error);
      });
    }
  }

  return { path: destination, manuscriptPath, files: entries.length, skipped: names.length - entries.length, orderRestored: !!manifest };
}
