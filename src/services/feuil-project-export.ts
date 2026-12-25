import { isRewriteHistoryPath } from "./rewrite-history-store.js";
import { TFile, TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";
import { flattenFiles, getManuscriptRoot, getProjectRoot, isFrontMatter, isStructuredManuscriptRoot, resourcesFolderPath } from "./folder-structure.js";
import { coverImageFile, coverSettingsOwners, isFullPageCover } from "./full-page-cover.js";
import { fmOf } from "./frontmatter.js";
import { getBackupsRoot } from "./project-backup.js";
import { validateFeuilProjectManifest } from "./feuil-project-package.js";
import type { FeuilEditorialSettings, FeuilProjectLinkedResearch, FeuilProjectManifest } from "./feuil-project-package.js";
import { filsOf } from "../utils/arc-fields.js";
import { effectiveComposition } from "./ouvrage-composition.js";
import { getResearchRootForProject } from "./research.js";
import { citationRelativePath, isValidCitationRelativePath, resolveWorkspaceCitationResearchFolder } from "./workspace-citations.js";

export type FeuilProjectExportPlan = {
  manifest: FeuilProjectManifest;
  files: Record<string, Uint8Array>;
  directories: string[];
};

export type ExternalResearchSource = {
  id: string;
  sourcePath: string;
};

export type ExternalResearchReference = {
  binderPath: string;
  targetPath: string;
  name: string;
};

type LinkedResearchResolution = {
  linkedResearch: FeuilProjectLinkedResearch[];
  externalSources: ExternalResearchSource[];
  externalLinks: ExternalResearchReference[];
};

export type FeuilProjectManifestSnapshot = {
  manifest: FeuilProjectManifest;
  manuscriptRoot: TFolder;
  projectRoot: TFolder;
  externalSources: ExternalResearchSource[];
  externalLinks: ExternalResearchReference[];
};

export class FeuilProjectExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeuilProjectExportError";
  }
}

function fail(message: string): never {
  throw new FeuilProjectExportError(message);
}

function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function relativePath(path: string, root: string): string {
  return path === root ? "." : path.slice(root.length + 1);
}

function cloneMeta(
  app: App,
  settings: FeuilletsSettings,
  manuscriptRoot: TFolder,
  meta: ProjectMeta | undefined,
): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(meta || {})) as Record<string, unknown>;
  delete clone.researchFolderLinks;
  delete clone.level1Role;
  delete clone.narrativeState;
  delete clone.projectComposition;
  delete clone.pandocBibliographyPath;
  /* Données d'activité LOCALES (statistiques quotidiennes du Journal),
   * jamais des métadonnées éditoriales transportables — voir
   * ProjectMeta.journalStats (types.d.ts) et le chantier « stats par
   * projet » (utils/journal-stats.ts / main.ts). */
  delete clone.journalStats;

  if (clone.citekeyBibliographyPath === undefined && meta?.pandocBibliographyPath) {
    const rawLegacy = meta.pandocBibliographyPath.trim();
    if (rawLegacy !== "" && isValidCitationRelativePath(rawLegacy)) {
      let projectResearch = resolveWorkspaceCitationResearchFolder(app, settings, manuscriptRoot, null);
      if (!projectResearch && manuscriptRoot.parent && manuscriptRoot.parent.path !== "" && manuscriptRoot.parent.path !== "/") {
        for (const name of ["_Research", "Research", "_Recherche", "Recherche"]) {
          const candidate = app.vault.getAbstractFileByPath(normalizePath(`${manuscriptRoot.parent.path}/${name}`));
          if (candidate instanceof TFolder) {
            projectResearch = candidate;
            break;
          }
        }
      }
      if (projectResearch) {
        let legacyFile: TFile | null = null;
        const targetPath = normalizePath(`${projectResearch.path}/${normalizePath(rawLegacy)}`);
        const candidate = app.vault.getAbstractFileByPath(targetPath);
        if (candidate instanceof TFile && candidate.extension.toLowerCase() === "bib") {
          legacyFile = candidate;
        }
        if (!legacyFile) {
          const candidateRoot = app.vault.getAbstractFileByPath(normalizePath(rawLegacy));
          if (candidateRoot instanceof TFile && candidateRoot.extension.toLowerCase() === "bib") {
            legacyFile = candidateRoot;
          }
        }
        if (legacyFile) {
          const rel = citationRelativePath(projectResearch, legacyFile);
          if (rel !== null) {
            clone.citekeyBibliographyPath = rel;
          }
        }
      }
    }
  }

  return clone;
}

type EffectiveNarrativeState = {
  placeholders: Record<string, string>;
  origins: Record<string, string>;
  resolved: string[];
};

function narrativeStateOf(meta: ProjectMeta | undefined, settings: FeuilletsSettings): EffectiveNarrativeState {
  const state = meta?.narrativeState;
  if (state && state.placeholders && state.origins && Array.isArray(state.resolved)) return state;
  return { placeholders: settings.filPlaceholders || {}, origins: settings.filOrigins || {}, resolved: settings.filResolved || [] };
}

function exportPathRecord(record: Record<string, string> | undefined, root: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, path] of Object.entries(record || {})) {
    if (isInside(path, root)) result[key] = relativePath(path, root);
  }
  return result;
}

function exportSettings<T>(record: Record<string, T> | undefined, root: string, copy: (value: T) => T): Record<string, T> {
  const result: Record<string, T> = {};
  for (const [path, value] of Object.entries(record || {})) {
    if (isInside(path, root)) result[relativePath(path, root)] = copy(value);
  }
  return result;
}

function projectThreadNames(app: App, settings: FeuilletsSettings, manuscriptRoot: TFolder): Set<string> {
  const names = new Set<string>();
  if (!app.metadataCache) return names;
  for (const file of flattenFiles(app, settings, manuscriptRoot)) {
    if (isFrontMatter(app, settings, file)) continue;
    for (const name of filsOf(fmOf(app, file, settings))) if (name) names.add(name);
  }
  return names;
}

function level1RoleOf(meta: ProjectMeta | undefined, settings: FeuilletsSettings): "parties" | "chapitres" {
  if (meta?.level1Role === "parties" || meta?.level1Role === "chapitres") return meta.level1Role;
  if (settings.level1Role === "parties" || settings.level1Role === "chapitres") return settings.level1Role;
  return fail("level1Role invalide.");
}

function linkedResearch(
  app: App,
  settings: FeuilletsSettings,
  meta: ProjectMeta | undefined,
  manuscriptRoot: TFolder,
  projectRoot: TFolder,
): LinkedResearchResolution {
  const links: Record<string, string> = { ...(meta?.researchFolderLinks || {}) };
  if (Object.keys(links).length === 0) {
    let historical = getResearchRootForProject(app, settings, manuscriptRoot);
    if (!historical && manuscriptRoot.parent && manuscriptRoot.parent.path !== "" && manuscriptRoot.parent.path !== "/") {
      for (const name of ["_Research", "Research", "_Recherche", "Recherche"]) {
        const candidate = app.vault.getAbstractFileByPath(normalizePath(`${manuscriptRoot.parent.path}/${name}`));
        if (candidate instanceof TFolder) {
          historical = candidate;
          break;
        }
      }
    }
    if (historical && !isInside(historical.path, projectRoot.path)) {
      links[manuscriptRoot.path] = historical.path;
    }
  }
  const compare = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0;
  const candidates = Object.entries(links);
  for (const [binderPath] of candidates) if (!isInside(binderPath, manuscriptRoot.path)) fail("Lien Recherche hors manuscrit.");
  const externalIds = new Map(Object.values(links).filter((path) => !isInside(path, projectRoot.path)).sort(compare).filter((path, index, paths) => index === 0 || path !== paths[index - 1]).map((path, index) => [path, `research-${String(index + 1).padStart(3, "0")}`]));
  candidates.sort(([leftBinder, leftTarget], [rightBinder, rightTarget]) => compare(leftTarget, rightTarget) || compare(leftBinder, rightBinder));
  const result: FeuilProjectLinkedResearch[] = [];
  const externalLinks: ExternalResearchReference[] = [];
  for (const [binderPath, researchPath] of candidates) {
    const binderRelative = relativePath(binderPath, manuscriptRoot.path);
    if (isInside(researchPath, projectRoot.path)) {
      result.push({ binderPath: binderRelative, target: { kind: "project", path: relativePath(researchPath, projectRoot.path) } });
    } else {
      const segments = researchPath.split("/").filter(Boolean);
      const name = segments[segments.length - 1] || "Recherche";
      result.push({ binderPath: binderRelative, target: { kind: "external", id: externalIds.get(researchPath) || fail("ID Research externe introuvable."), name } });
      externalLinks.push({ binderPath: binderRelative, targetPath: normalizePath(researchPath), name });
    }
  }
  return {
    linkedResearch: result,
    externalSources: [...externalIds.entries()]
      .map(([sourcePath, id]) => ({ id, sourcePath }))
      .sort((left, right) => compare(left.id, right.id)),
    externalLinks,
  };
}

async function collectProjectTree(
  app: App,
  folder: TFolder,
  projectRoot: TFolder,
  backupsRoot: TFolder | null,
  files: Record<string, Uint8Array>,
  directories: string[],
): Promise<void> {
  if (isRewriteHistoryPath(folder.path)) return;
  if (backupsRoot && isInside(folder.path, backupsRoot.path)) return;
  if (folder.path !== projectRoot.path) directories.push(`project/${relativePath(folder.path, projectRoot.path)}`);
  for (const child of folder.children) {
    if (backupsRoot && isInside(child.path, backupsRoot.path)) continue;
    if (child instanceof TFolder) await collectProjectTree(app, child, projectRoot, backupsRoot, files, directories);
    else if (child instanceof TFile) files[`project/${relativePath(child.path, projectRoot.path)}`] = new Uint8Array(await app.vault.readBinary(child));
  }
}

export async function archiveCovers(
  app: App,
  meta: ProjectMeta,
  manuscript: TFolder,
  root: TFolder,
  files: Record<string, Uint8Array>,
  directories: string[],
  entryPrefix = "project",
): Promise<void> {
  const copied = new Map<string, string | undefined>();
  const occupied = new Set([...Object.keys(files), ...directories].map(path => path.toLowerCase()));
  const resources = `${entryPrefix}/${relativePath(resourcesFolderPath(app, manuscript), root.path)}`;
  const destination = Object.prototype.hasOwnProperty.call(files, resources) ? entryPrefix : resources;
  const prefixWithSlash = `${entryPrefix}/`;
  let index = 0;
  for (const owner of coverSettingsOwners(meta)) {
    const cover = owner.fullPageCover;
    if (!isFullPageCover(cover)) {
      delete owner.fullPageCover;
      continue;
    }
    if (cover.path.startsWith(`${root.path}/`)) {
      owner.fullPageCover = { ...cover, path: relativePath(cover.path, root.path) };
      continue;
    }
    if (!copied.has(cover.path)) {
      const file = coverImageFile(app, cover.path);
      const data = file && await app.vault.readBinary(file).catch(() => undefined);
      let entry: string | undefined;
      if (data) {
        do {
          entry = `${destination}/cover-${++index}.${file.extension.toLowerCase()}`;
        } while (occupied.has(entry.toLowerCase()));
        occupied.add(entry.toLowerCase());
        files[entry] = new Uint8Array(data);
      }
      copied.set(cover.path, entry?.slice(prefixWithSlash.length));
    }
    const path = copied.get(cover.path);
    if (path) owner.fullPageCover = { ...cover, path };
    else delete owner.fullPageCover;
  }
}

async function collectExternalResearchTree(
  app: App,
  folder: TFolder,
  sourceRoot: TFolder,
  id: string,
  files: Record<string, Uint8Array>,
  directories: string[],
): Promise<void> {
  if (isRewriteHistoryPath(folder.path)) return;
  const archiveRoot = `external/research/${id}`;
  directories.push(folder.path === sourceRoot.path ? archiveRoot : `${archiveRoot}/${relativePath(folder.path, sourceRoot.path)}`);
  const children = [...folder.children].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  for (const child of children) {
    if (child instanceof TFolder) await collectExternalResearchTree(app, child, sourceRoot, id, files, directories);
    else if (child instanceof TFile) files[`${archiveRoot}/${relativePath(child.path, sourceRoot.path)}`] = new Uint8Array(await app.vault.readBinary(child));
  }
}

function exportEditorialSettings(settings: FeuilletsSettings, root: string): FeuilEditorialSettings | undefined {
  const documents = exportSettings(settings.editorialDocuments, root, value => structuredClone(value));
  const packets = (settings.editorialPackets ?? []).filter(packet => {
    const paths = [packet.projectRoot, ...packet.sources, packet.letterSource, packet.excerpt];
    return paths.every(path => path === undefined || isInside(path, root));
  }).map(packet => ({
    ...packet,
    projectRoot: relativePath(packet.projectRoot, root),
    sources: packet.sources.map(path => relativePath(path, root)),
    ...(packet.letterSource ? { letterSource: relativePath(packet.letterSource, root) } : {}),
    ...(packet.excerpt ? { excerpt: relativePath(packet.excerpt, root) } : {}),
  }));
  return packets.length || Object.keys(documents).length ? { documents, packets } : undefined;
}

/** Pure in-memory manifest builder shared by `.feuil` exports and ZIP backups (zero binary reads). */
export function buildFeuilProjectManifestSnapshot(
  app: App,
  settings: FeuilletsSettings,
  createdByVersion: string,
  packageId: string,
  createdAt: string,
): FeuilProjectManifestSnapshot {
  const manuscriptRoot = getManuscriptRoot(app, settings);
  const projectRoot = getProjectRoot(app, settings);
  if (!manuscriptRoot || !projectRoot) fail("Projet actif introuvable.");
  if (projectRoot.path === "" || projectRoot.path === "/") fail("Racine du coffre interdite.");

  const meta = settings.projectMeta?.[manuscriptRoot.path];
  const isStructured = isStructuredManuscriptRoot(manuscriptRoot) && projectRoot.path !== manuscriptRoot.path;
  const research = linkedResearch(app, settings, meta, manuscriptRoot, projectRoot);
  const threadNames = projectThreadNames(app, settings, manuscriptRoot);
  const narrativeState = narrativeStateOf(meta, settings);
  const editorial = exportEditorialSettings(settings, projectRoot.path);
  const manifest: FeuilProjectManifest = {
    format: "feuil",
    version: 1,
    packageId,
    createdAt,
    createdByVersion,
    project: {
      name: projectRoot.name,
      rootKind: isStructured ? "structured" : "adopted",
      manuscriptPath: isStructured ? relativePath(manuscriptRoot.path, projectRoot.path) : ".",
      structure: { level1Role: level1RoleOf(meta, settings) },
      composition: effectiveComposition(settings, manuscriptRoot, manuscriptRoot),
      ...(editorial ? { editorial } : {}),
      meta: cloneMeta(app, settings, manuscriptRoot, meta),
      pathSettings: {
        orders: exportSettings(settings.orders, projectRoot.path, (value) => [...value]),
        folderPositions: exportSettings(settings.folderPositions, projectRoot.path, (value) => value),
        folderGoals: exportSettings(settings.folderGoals, projectRoot.path, (value) => value),
      },
      narrativeState: {
        placeholders: exportPathRecord(narrativeState.placeholders, projectRoot.path),
        origins: exportPathRecord(narrativeState.origins, projectRoot.path),
        resolved: narrativeState.resolved.filter((name) => threadNames.has(name)),
      },
      linkedResearch: research.linkedResearch,
    },
  };
  return {
    manifest,
    manuscriptRoot,
    projectRoot,
    externalSources: research.externalSources,
    externalLinks: research.externalLinks,
  };
}

export async function buildFeuilProjectExportPlan(
  app: App,
  settings: FeuilletsSettings,
  createdByVersion: string,
  packageId: string,
  createdAt: string,
): Promise<FeuilProjectExportPlan> {
  const snapshot = buildFeuilProjectManifestSnapshot(app, settings, createdByVersion, packageId, createdAt);
  const { manifest, manuscriptRoot, projectRoot, externalSources } = snapshot;
  const meta = settings.projectMeta?.[manuscriptRoot.path];
  const files: Record<string, Uint8Array> = {};
  const directories: string[] = [];
  await collectProjectTree(app, projectRoot, projectRoot, getBackupsRoot(app, manuscriptRoot), files, directories);
  if (meta && coverSettingsOwners(meta).some(owner => owner.fullPageCover)) {
    await archiveCovers(app, manifest.project.meta, manuscriptRoot, projectRoot, files, directories);
  }
  validateFeuilProjectManifest(manifest);
  for (const external of externalSources) {
    const source = app.vault.getAbstractFileByPath(external.sourcePath);
    if (!source || !(source instanceof TFolder) || source.path === "" || source.path === "/") fail(`Research externe introuvable : ${external.sourcePath}`);
    await collectExternalResearchTree(app, source, source, external.id, files, directories);
  }
  return { manifest, files, directories };
}
