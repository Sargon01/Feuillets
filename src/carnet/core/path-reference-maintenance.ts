import { folderPathToRelativeScope, relativeScopeToFolderPath } from "./folder-carnets.js";
import { TFile, type App } from "obsidian";
import { getSheetCarnetRegistration } from "./sheet-carnets.js";
import { associateExternal, type ExternalReference } from "../../services/external-research.js";
import { coverSettingsOwners, isFullPageCover } from "../../services/full-page-cover.js";

export function remapPath(path: string, oldPath: string, newPath: string): string {
  if (path === oldPath) return newPath;
  return path.startsWith(`${oldPath}/`) ? `${newPath}${path.slice(oldPath.length)}` : path;
}

/** Compatibility helper kept as a public pure import for existing callers. */
export function remapResearchFolderLinks(links: Record<string, string> | undefined, oldPath: string, newPath: string): Record<string, string> | undefined {
  if (!links) return links;
  const result: Record<string, string> = {}; let changed = false;
  for (const [key, value] of Object.entries(links)) { const nextKey = remapPath(key, oldPath, newPath); const nextValue = remapPath(value, oldPath, newPath); result[nextKey] = nextValue; if (nextKey !== key || nextValue !== value) changed = true; }
  return changed ? result : links;
}

type Conflict = { kind: string; from: string; to: string };
const remapValue = (value: string | undefined, oldPath: string, newPath: string): string | undefined => value === undefined ? value : remapPath(value, oldPath, newPath);
const rekey = <T>(input: Record<string, T> | undefined, oldPath: string, newPath: string, kind: string, conflicts: Conflict[]): [Record<string, T> | undefined, boolean] => {
  if (!input) return [input, false]; const output: Record<string, T> = {}; let changed = false;
  for (const [key, value] of Object.entries(input)) { const target = remapPath(key, oldPath, newPath); if (target !== key) changed = true; if (target in output && target !== key) { conflicts.push({ kind, from: key, to: target }); output[key] = value; } else output[target] = value; }
  return [changed ? output : input, changed];
};
function remapStringMap(input: Record<string, string> | undefined, oldPath: string, newPath: string, kind: string, conflicts: Conflict[]): [Record<string, string> | undefined, boolean] {
  const [keys, changedKeys] = rekey(input, oldPath, newPath, kind, conflicts); if (!keys) return [keys, changedKeys]; let changed = changedKeys; const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(keys)) { const next = remapPath(value, oldPath, newPath); if (next !== value) changed = true; output[key] = next; }
  return [changed ? output : input, changed];
}
function remapFolderCarnets(meta: ProjectMeta, oldProjectRoot: string, newProjectRoot: string, oldPath: string, newPath: string): boolean {
  if (!meta.folderCarnets) return false; const next: Record<string, import("./folder-carnets.js").FolderCarnetRegistration> = {}; let changed = false;
  for (const [relative, registration] of Object.entries(meta.folderCarnets)) {
    const absolute = relativeScopeToFolderPath(oldProjectRoot, relative); const remapped = absolute ? remapPath(absolute, oldPath, newPath) : null;
    const target = remapped ? folderPathToRelativeScope(newProjectRoot, remapped) : null;
    if (target && !(target in next)) { next[target] = registration; if (target !== relative) changed = true; } else next[relative] = registration;
  }
  if (changed) meta.folderCarnets = next; return changed;
}
function remapFolderWorkspaces(meta: ProjectMeta, oldProjectRoot: string, newProjectRoot: string, oldPath: string, newPath: string, conflicts: Conflict[]): boolean {
  if (!meta.folderWorkspaces) return false;
  const entries = Object.entries(meta.folderWorkspaces).map(([relative, config]) => {
    const absolute = relativeScopeToFolderPath(oldProjectRoot, relative);
    const remapped = absolute ? remapPath(absolute, oldPath, newPath) : null;
    return { relative, config, target: remapped ? folderPathToRelativeScope(newProjectRoot, remapped) : null };
  });
  const unmoved = new Set(entries.filter((entry) => entry.target === entry.relative).map((entry) => entry.relative));
  const next: Record<string, FolderWorkspaceConfig> = {};
  let changed = false;
  for (const entry of entries) {
    const target = entry.target && entry.target !== entry.relative ? entry.target : entry.relative;
    const collision = target !== entry.relative && (unmoved.has(target) || target in next);
    if (collision) {
      conflicts.push({ kind: "folderWorkspaces", from: entry.relative, to: target });
      next[entry.relative] = entry.config;
      continue;
    }
    next[target] = entry.config;
    if (target !== entry.relative) changed = true;
  }
  if (changed) meta.folderWorkspaces = next;
  return changed;
}
function remapSheetCarnets(meta: ProjectMeta, oldManuscript: string, newManuscript: string, oldPath: string, newPath: string, vault: Pick<App["vault"], "getAbstractFileByPath">): boolean {
  const registry = meta.sheetCarnets;
  if (!registry) return false;
  let changed = false;
  for (const id of Object.keys(registry)) {
    const entry = getSheetCarnetRegistration(registry, id);
    if (!entry) continue;
    const previous = entry.movedPath ?? relativeScopeToFolderPath(oldManuscript, entry.path);
    if (!previous) continue;
    const path = remapPath(previous, oldPath, newPath);
    const relative = folderPathToRelativeScope(newManuscript, path);
    if (path === previous || (relative === entry.path && !entry.movedPath)) continue;
    // A stale entry at the old location must never follow a different file.
    const owner = vault.getAbstractFileByPath(path);
    if (!(owner instanceof TFile) || owner.stat.ctime !== entry.ownerCreatedAt) continue;
    if (!relative || !relative.endsWith(".md")) registry[id] = { ...entry, movedPath: path };
    else registry[id] = { version: 1, path: relative, ownerCreatedAt: entry.ownerCreatedAt };
    changed = true;
  }
  return changed;
}

export function remapFeuilletsPathReferences(settings: FeuilletsSettings, oldPath: string, newPath: string, vault?: Pick<App["vault"], "getAbstractFileByPath">): { changed: boolean; conflicts: Conflict[] } {
  const conflicts: Conflict[] = []; let changed = false;
  if (settings.projectFolder) { const next = remapPath(settings.projectFolder, oldPath, newPath); if (next !== settings.projectFolder) { settings.projectFolder = next; changed = true; } }
  if (settings.projects) { const mapped = settings.projects.map((p) => remapPath(p, oldPath, newPath)); const deduped = mapped.filter((p, i) => mapped.indexOf(p) === i); if (deduped.some((p, i) => p !== settings.projects[i]) || deduped.length !== settings.projects.length) { settings.projects = deduped; changed = true; } }
  const oldMeta = settings.projectMeta ?? {}; const nextMeta: Record<string, ProjectMeta> = {};
  const externalMoves: { meta: ProjectMeta; owner: string; references: ExternalReference[] }[] = [];
  for (const [key, meta] of Object.entries(oldMeta)) {
    const target = remapPath(key, oldPath, newPath); if (target !== key && (Object.prototype.hasOwnProperty.call(oldMeta, target) || Object.prototype.hasOwnProperty.call(nextMeta, target))) { conflicts.push({ kind: "projectMeta", from: key, to: target }); nextMeta[key] = meta; continue; }
    nextMeta[target] = meta; if (target !== key) changed = true;
    for (const owner of coverSettingsOwners(meta)) {
      const cover = owner.fullPageCover;
      if (!isFullPageCover(cover)) continue;
      const path = remapPath(cover.path, oldPath, newPath);
      if (path === cover.path) continue;
      owner.fullPageCover = { ...cover, path };
      changed = true;
    }
    const [externalResearch, externalResearchChanged] = rekey(meta.externalResearch, oldPath, newPath, "externalResearch", conflicts);
    if (externalResearchChanged && externalResearch) {
      meta.externalResearch = externalResearch;
      changed = true;
      for (const [owner, references] of Object.entries(externalResearch)) {
        const moved = owner === newPath || owner.startsWith(`${newPath}/`);
        if (moved && owner !== target && !owner.startsWith(`${target}/`)) externalMoves.push({ meta, owner, references });
      }
    }
    const [links, linksChanged] = remapStringMap(meta.researchFolderLinks, oldPath, newPath, "researchFolderLinks", conflicts); if (linksChanged) { meta.researchFolderLinks = links; changed = true; }
    for (const keyName of ["placeholders", "origins"] as const) { const values = meta.narrativeState?.[keyName]; if (values) for (const valueKey of Object.keys(values)) { const value = values[valueKey]; const next = remapPath(value, oldPath, newPath); if (next !== value) { values[valueKey] = next; changed = true; } } }
    if (remapFolderCarnets(meta, key, target, oldPath, newPath)) changed = true;
    if (remapFolderWorkspaces(meta, key, target, oldPath, newPath, conflicts)) changed = true;
    if (vault && remapSheetCarnets(meta, key, target, oldPath, newPath, vault)) changed = true;
  }
  if (externalMoves.length) {
    const projects = [...new Set([...(settings.projects ?? []), ...Object.keys(nextMeta)])].sort((a, b) => b.length - a.length);
    for (const { meta, owner, references } of externalMoves) {
      const project = projects.find((path) => path === owner || owner.startsWith(`${path}/`));
      if (!project || !meta.externalResearch) continue;
      const destination = nextMeta[project] ??= {};
      if (destination === meta) continue;
      for (const reference of references) associateExternal(destination, owner, reference);
      delete meta.externalResearch[owner];
    }
  }
  if (changed) settings.projectMeta = nextMeta;
  for (const field of ["folderPositions", "folderGoals"] as const) { const [next, did] = rekey(settings[field], oldPath, newPath, field, conflicts); if (did && next) { settings[field] = next; changed = true; } }
  const [documents, editorialChanged] = rekey(settings.editorialDocuments, oldPath, newPath, "editorialDocuments", conflicts);
  if (editorialChanged) {
    settings.editorialDocuments = documents;
    changed = true;
  }
  for (const packet of settings.editorialPackets ?? []) {
    const projectRoot = remapPath(packet.projectRoot, oldPath, newPath);
    const letterSource = remapValue(packet.letterSource, oldPath, newPath);
    const excerpt = remapValue(packet.excerpt, oldPath, newPath);
    const sources = packet.sources.map(path => remapPath(path, oldPath, newPath));
    if (projectRoot !== packet.projectRoot || letterSource !== packet.letterSource || excerpt !== packet.excerpt
      || sources.some((path, index) => path !== packet.sources[index])) {
      Object.assign(packet, { projectRoot, letterSource, excerpt, sources });
      changed = true;
    }
  }
  if (settings.orders) {
    const [nextOrders, did] = rekey(settings.orders, oldPath, newPath, "orders", conflicts); if (did && nextOrders) { settings.orders = nextOrders; changed = true; }
    const oldParent = oldPath.slice(0, oldPath.lastIndexOf("/")); const newParent = newPath.slice(0, newPath.lastIndexOf("/")); const oldName = oldPath.slice(oldPath.lastIndexOf("/") + 1); const newName = newPath.slice(newPath.lastIndexOf("/") + 1);
    if (oldParent === newParent && settings.orders[oldParent]) { const list = settings.orders[oldParent]; const i = list.indexOf(oldName); if (i >= 0) { list[i] = newName; changed = true; } }
    if (oldParent !== newParent) { const source = settings.orders[oldParent]; if (source) { const i = source.indexOf(oldName); if (i >= 0) { source.splice(i, 1); changed = true; } } const destination = settings.orders[newParent]; if (destination && !destination.includes(newName)) { destination.push(newName); changed = true; } }
  }
  if (settings.collapsed) {
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(settings.collapsed)) {
      let target = key;
      if (key.startsWith("binder:vault:")) target = `binder:vault:${remapPath(key.slice(13), oldPath, newPath)}`;
      else if (key.startsWith("research-group:primary:") || key.startsWith("research-group:linked:")) {
        const prefixEnd = key.indexOf(":", 15) + 1;
        try {
          const parsed = JSON.parse(key.slice(prefixEnd)) as unknown;
          if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((item) => typeof item === "string")) {
            const [projectPath, workspacePath, scopeMode] = parsed as [string, string, string];
            const nextProject = remapPath(projectPath, oldPath, newPath);
            const nextWorkspace = workspacePath ? remapPath(workspacePath, oldPath, newPath) : "";
            target = `${key.slice(0, prefixEnd)}${JSON.stringify([nextProject, nextWorkspace, scopeMode])}`;
          }
        } catch {
          // Leave malformed keys untouched.
        }
      } else if (!key.includes(":")) target = remapPath(key, oldPath, newPath);
      if (target !== key) changed = true;
      out[target] = value;
    }
    if (changed) settings.collapsed = out;
  }
  { const next = remapValue(settings.binderSelectedPath, oldPath, newPath); if (next !== settings.binderSelectedPath && next !== undefined) { settings.binderSelectedPath = next; changed = true; } }
  for (const entries of [settings.filPlaceholders, settings.filOrigins]) { if (entries) for (const key of Object.keys(entries)) { const value = entries[key]; const next = remapPath(value, oldPath, newPath); if (next !== value) { entries[key] = next; changed = true; } } }
  if (settings.notesPinned) {
    const source = settings.notesPinned as unknown as Record<string, string[]>;
    const output: Record<string, string[]> = {}; let pinnedChanged = false;
    for (const [key, values] of Object.entries(source)) { const target = remapPath(key, oldPath, newPath); const mapped = values.map((value) => remapPath(value, oldPath, newPath)); if (target !== key || mapped.some((value, index) => value !== values[index])) pinnedChanged = true; if (target in output && target !== key) { conflicts.push({ kind: "notesPinned", from: key, to: target }); output[key] = mapped; } else output[target] = mapped; }
    if (pinnedChanged) { settings.notesPinned = output; changed = true; }
  }
  return { changed, conflicts };
}
