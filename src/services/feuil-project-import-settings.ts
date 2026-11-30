import { normalizePath } from "obsidian";
import type { FeuilProjectImportResult } from "./feuil-project-import.js";
import { knownProjectType } from "../utils/project-modes.js";

function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function removeProjectKeys<T>(record: Record<string, T>, root: string): void {
  for (const path of Object.keys(record)) if (isInside(path, root)) delete record[path];
}

export function applyFeuilProjectImportSettings(settings: FeuilletsSettings, result: FeuilProjectImportResult): void {
  const manuscriptPath = result.manuscriptRootPath;
  if (settings.projectFolder && !settings.projects.includes(settings.projectFolder)) settings.projects.push(settings.projectFolder);
  if (!settings.projects.includes(manuscriptPath)) settings.projects.push(manuscriptPath);

  removeProjectKeys(settings.orders, result.projectRootPath);
  removeProjectKeys(settings.folderPositions, result.projectRootPath);
  removeProjectKeys(settings.folderGoals, result.projectRootPath);
  for (const [path, value] of Object.entries(result.settingsPatch.pathSettings.orders)) settings.orders[path] = [...value];
  for (const [path, value] of Object.entries(result.settingsPatch.pathSettings.folderPositions)) settings.folderPositions[path] = value;
  for (const [path, value] of Object.entries(result.settingsPatch.pathSettings.folderGoals)) settings.folderGoals[path] = value;

  const editorial = result.settingsPatch.editorial;
  if (editorial) {
    const remap = (path: string) => path === "." ? result.projectRootPath : normalizePath(`${result.projectRootPath}/${path}`);
    const documents = settings.editorialDocuments ??= {};
    removeProjectKeys(documents, result.projectRootPath);
    for (const [path, document] of Object.entries(editorial.documents)) documents[remap(path)] = structuredClone(document);
    settings.editorialPackets = [
      ...(settings.editorialPackets ?? []).filter(packet => !isInside(packet.projectRoot, result.projectRootPath)),
      ...editorial.packets.map(packet => ({
        ...packet,
        projectRoot: remap(packet.projectRoot),
        sources: packet.sources.map(remap),
        ...(packet.letterSource ? { letterSource: remap(packet.letterSource) } : {}),
        ...(packet.excerpt ? { excerpt: remap(packet.excerpt) } : {}),
      })),
    ];
  }

  const projectMeta = JSON.parse(JSON.stringify(result.settingsPatch.projectMeta)) as ProjectMeta;
  const previousSheetCarnets = settings.projectMeta[manuscriptPath]?.sheetCarnets;
  if (previousSheetCarnets) {
    const registry = { ...previousSheetCarnets };
    for (const [id, entry] of Object.entries(projectMeta.sheetCarnets ?? {})) {
      const previous = registry[id];
      // A newly materialized project may reuse the path of a removed one.
      // A matching UUID and owner path allow an explicit restore to rebind.
      if (!previous || (previous.path === entry.path && !previous.movedPath && entry.ownerCreatedAt !== null)) registry[id] = entry;
    }
    projectMeta.sheetCarnets = registry;
  }
  if (knownProjectType(projectMeta.type) === null) projectMeta.type = "fiction";
  const compositionPatch = result.settingsPatch.composition;
  settings.projectMeta[manuscriptPath] = {
    ...projectMeta,
    researchFolderLinks: { ...(projectMeta.researchFolderLinks || {}) },
    level1Role: result.settingsPatch.structure.level1Role,
    narrativeState: {
      placeholders: { ...result.settingsPatch.narrativeState.placeholders },
      origins: { ...result.settingsPatch.narrativeState.origins },
      resolved: [...result.settingsPatch.narrativeState.resolved],
    },
    ...(compositionPatch ? { projectComposition: { ...compositionPatch } } : {}),
  };
}
