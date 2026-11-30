import { TFile, TFolder, type App } from "obsidian";
import { getProjectRoot } from "../../services/folder-structure.js";
import { canvasPathFor } from "../../services/canvas-board.js";
import { t } from "../../i18n/index.js";
import { findExistingFolderCarnetCanvas, getFolderCarnetDisplayLabel, listCanonicalFolderCarnetOwners, resolveExistingFolderCarnetRegistration, resolveFolderCarnetContext } from "./folder-carnets.js";
import { getSheetCarnetRegistration, sheetCarnetLabel, sheetCarnetOwner, sheetCarnetScope } from "./sheet-carnets.js";

export type CarnetWorkspaceEntry = { key: string; label: string; context: string; file: TFile | null; folder: TFolder | null; sheet?: TFile | null };

/** Only registered owners and the retained sheet and folder are visited. */
export function listCarnetWorkspaceEntries(app: App, settings: FeuilletsSettings, manuscript: TFolder | null, currentFolder?: TFolder | null, currentSheet?: TFile | null): CarnetWorkspaceEntry[] {
  if (!manuscript) return [];
  const project = getProjectRoot(app, settings);
  if (!project) return [];
  const projectFile = app.vault.getAbstractFileByPath(canvasPathFor(app, manuscript));
  const result: CarnetWorkspaceEntry[] = [{ key: manuscript.path, label: t("carnet.workspace.project"), context: manuscript.path,
    file: projectFile instanceof TFile ? projectFile : null, folder: null }];
  const meta = settings.projectMeta[manuscript.path];
  const owners = listCanonicalFolderCarnetOwners(app.vault, project.path, meta);
  if (currentFolder && currentFolder.path.startsWith(`${project.path}/`) && currentFolder !== manuscript) {
    const context = resolveFolderCarnetContext(app.vault, project.path, meta, currentFolder);
    if (context && !owners.some((owner) => owner.path === context.owner.path)) owners.push(context.owner);
  }
  for (const owner of owners) {
    if (!(app.vault.getAbstractFileByPath(owner.path) instanceof TFolder)) continue;
    const context = resolveFolderCarnetContext(app.vault, project.path, meta, owner);
    if (!context) continue;
    const registration = resolveExistingFolderCarnetRegistration(meta, context.ownerRelative, context.linkedRelative);
    result.push({ key: owner.path, label: getFolderCarnetDisplayLabel(owner, owners),
      context: [owner.path, context.linkedResearchFolder?.path].filter(Boolean).join(" · "),
      file: registration ? findExistingFolderCarnetCanvas(app.vault, manuscript, registration.id) : null, folder: owner });
  }
  const sheets = listSheetCarnetEntries(app.vault, manuscript, meta);
  for (const entry of sheets) {
    if (entry.sheet && !sheetCarnetScope(project, manuscript, entry.sheet, settings.compileFileName)) {
      entry.key = entry.file?.path ?? entry.key;
      entry.sheet = null;
    }
  }
  if (currentSheet && sheetCarnetScope(project, manuscript, currentSheet, settings.compileFileName) && !sheets.some((entry) => entry.sheet === currentSheet)) {
    sheets.push({ key: currentSheet.path, relative: currentSheet.path.slice(manuscript.path.length + 1), file: null, sheet: currentSheet });
  }
  const pathsByName = new Map<string, string[]>();
  for (const { relative } of sheets) {
    const name = relative.slice(relative.lastIndexOf("/") + 1);
    const paths = pathsByName.get(name);
    if (paths) paths.push(relative);
    else pathsByName.set(name, [relative]);
  }
  for (const entry of sheets) {
    if (!entry.sheet && !entry.file) continue;
    const name = entry.relative.slice(entry.relative.lastIndexOf("/") + 1);
    const label = sheetCarnetLabel(entry.relative, pathsByName.get(name) ?? []);
    result.push({ key: entry.key, label: t(entry.sheet ? "carnet.title.sheet" : "carnet.title.detachedSheet", { name: label }),
      context: `${manuscript.path}/${entry.relative}`, file: entry.file, folder: null, sheet: entry.sheet });
  }
  return result;
}

function listSheetCarnetEntries(vault: Pick<App["vault"], "getAbstractFileByPath">, manuscript: TFolder, meta: ProjectMeta | undefined): Array<{ key: string; relative: string; file: TFile | null; sheet: TFile | null }> {
  return Object.keys(meta?.sheetCarnets ?? {}).flatMap((id) => {
    const entry = getSheetCarnetRegistration(meta?.sheetCarnets, id);
    if (!entry) return [];
    const file = findExistingFolderCarnetCanvas(vault, manuscript, id);
    const sheet = sheetCarnetOwner(vault, manuscript.path, entry);
    const key = sheet?.path ?? file?.path;
    return key ? [{ key, relative: entry.path, file, sheet }] : [];
  });
}
