import { getGenuineSourcesRoots } from "./workspace-research-context.js";
import { TFolder, parseYaml, type App, type TFile } from "obsidian";
import { getLocale } from "../i18n/index.js";
import { RESEARCH_FOLDERS, researchFolderNames, researchFolderNewName } from "../utils/project-modes.js";
import {
  CITABLE_ATTACHMENT_EXTENSIONS, applySourceSheetTitle, buildSourceSheetContent, collectCitationFiles,
  getCompatibilityAttachments, getFileBaseName, isTechnicalResearchPath, parseAttachmentLinks, resolveAttachmentLink,
} from "./citation-candidates.js";
import { uniqueFileName } from "./canvas-bridge.js";
import { externalContextPaths, canonicalExternalUrl, externalMarkdownLink } from "./external-research.js";
import { getResearchTemplate } from "./research-templates.js";
import { getResearchRootForProject, researchCategoryPath, researchFolderPath } from "./research.js";

export function externalSheetUrls(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).flatMap((entry: unknown) => {
    const url = canonicalExternalUrl(entry);
    return url ? [url] : [];
  });
}

/** Edit the one root property and leave the rest of the user’s template verbatim. */
export function externalSheetContent(template: string, name: string, url: string, title?: string): string {
  const documentUrl = canonicalExternalUrl(url);
  if (!documentUrl) throw new Error("Invalid external document URL");
  const match = template.match(/^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m);
  const hasFrontmatter = match?.index === 0;
  let frontmatter = hasFrontmatter ? match[1] : "";
  let body = hasFrontmatter ? template.slice(match[0].length) : template;
  if (title) frontmatter = applySourceSheetTitle(frontmatter.trimEnd(), title, title);
  const property = /^(?:external_documents|"external_documents"|'external_documents'):[^\r\n]*(?:\r?\n(?:[ \t]+\S[^\r\n]*|-[ \t]+[^\r\n]*))*/gm;
  const existing = new Set<string>();
  for (const [block] of frontmatter.matchAll(property)) {
    const data = parseYaml(block) as Record<string, unknown> | null;
    for (const link of externalSheetUrls(data?.external_documents)) existing.add(link);
  }
  existing.add(documentUrl);
  const field = ["external_documents:", ...[...existing].map((link) => `  - ${JSON.stringify(link)}`)].join("\n");
  let first = true;
  frontmatter = frontmatter.replace(property, () => {
    if (!first) return "";
    first = false;
    return field;
  });
  if (first) frontmatter = `${frontmatter.trimEnd()}\n${field}`;
  const link = externalMarkdownLink(name, documentUrl);
  if (!body.split(/\r?\n/).some((line) => line === link)) body = `${body.trimEnd()}\n\n${link}\n`;
  return `---\n${frontmatter.trim()}\n---\n${body}`;
}

export function externalSourceFolders(app: App, settings: FeuilletsSettings): TFolder[] {
  const projects = new Set([...Object.keys(settings.projectMeta ?? {}), ...(settings.projects ?? [])]);
  if (settings.projectFolder) projects.add(settings.projectFolder);
  const roots = new Map<string, TFolder>();
  for (const project of projects) {
    const linked = Object.values(settings.projectMeta?.[project]?.researchFolderLinks ?? {}).flatMap((path) => {
      const folder = app.vault.getAbstractFileByPath(path);
      return folder instanceof TFolder ? [{ folder }] : [];
    });
    for (const folder of getGenuineSourcesRoots(app, { ...settings, projectFolder: project }, linked)) roots.set(folder.path, folder);
  }
  return [...roots.values()].filter((folder) => folder.path !== app.vault.configDir && !folder.path.startsWith(`${app.vault.configDir}/`));
}

/** Resolve genuine Sources folders scoped to a specific project and optional active workspace. */
export function vaultSourceFoldersForContext(
  app: App,
  settings: FeuilletsSettings,
  project: TFolder,
  linkedFolders: readonly { folder: TFolder }[] = [],
  activeWorkspace?: TFolder | null,
): TFolder[] {
  const roots = getGenuineSourcesRoots(
    app,
    { ...settings, projectFolder: project.path },
    linkedFolders,
    activeWorkspace,
  );
  return roots.filter((folder) => folder.path !== app.vault.configDir && !folder.path.startsWith(`${app.vault.configDir}/`));
}

export function isExternalSourceSheet(file: TFile, folders: readonly TFolder[]): boolean {
  return file.extension === "md" && !isTechnicalResearchPath(file.path)
    && folders.some((folder) => file.path.startsWith(`${folder.path}/`));
}

export function isCitableVaultAttachment(file: TFile): boolean {
  return CITABLE_ATTACHMENT_EXTENSIONS.has((file.extension || "").toLowerCase());
}

/**
 * Find all Source sheets associated with a vault attachment (TFile) across the given Sources folders.
 * Uses exact path / relative path matching (never global basename) so homonyms in distinct folders
 * never collide, and works seamlessly when the attachment lives in a linked folder outside Sources.
 */
export function findVaultAttachmentSourceSheets(
  attachmentFile: TFile,
  folders: readonly TFolder[],
  getFrontmatter: (file: TFile) => Record<string, unknown>,
): TFile[] {
  const markdownFiles = collectCitationFiles(folders).markdownFiles.filter((file) => isExternalSourceSheet(file, folders));
  const explicitMatches: TFile[] = [];
  const sheetsWithExplicitKey = new Set<string>();

  for (const sheet of markdownFiles) {
    const fm = getFrontmatter(sheet) || {};
    if ("attachments" in fm && fm.attachments !== undefined) {
      sheetsWithExplicitKey.add(sheet.path);
    }
    const links = parseAttachmentLinks(fm.attachments);
    if (links.some((link) => resolveAttachmentLink(link, sheet, [attachmentFile]) !== null)) {
      explicitMatches.push(sheet);
    }
  }
  if (explicitMatches.length > 0) return explicitMatches;

  // Same compatibility fallback as resolveCitationCandidates: same folder + same base name when unlinked explicitly.
  const compatMatches: TFile[] = [];
  for (const sheet of markdownFiles) {
    if (sheetsWithExplicitKey.has(sheet.path)) continue;
    if (getCompatibilityAttachments(sheet, [attachmentFile]).length > 0) {
      compatMatches.push(sheet);
    }
  }
  return compatMatches;
}

/** Collect all valid Source sheets inside the provided Sources folders (excluding snapshots/backups/technical). */
export function listVaultSourceSheets(folders: readonly TFolder[]): TFile[] {
  return collectCitationFiles(folders).markdownFiles.filter((file) => isExternalSourceSheet(file, folders));
}

function appendVaultAttachmentBodyLink(content: string, attachmentFile: TFile): string {
  const match = content.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
  const head = match ? content.slice(0, match[0].length) : "";
  const body = match ? content.slice(match[0].length) : content;
  const escapedPath = attachmentFile.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const alreadyLinked = new RegExp(`\\[\\[${escapedPath}(?:[|#][^\\]]*)?\\]\\]|\\(${escapedPath}(?:#[^)]*)?\\)`).test(body);
  if (alreadyLinked) return content;
  const wikilink = `[[${attachmentFile.path}|${attachmentFile.name}]]`;
  const trimmedBody = body.trimEnd();
  return `${head}${trimmedBody ? `${trimmedBody}\n\n` : "\n"}${wikilink}\n`;
}

/**
 * Build or update a Source sheet for a vault TFile: keeps the `attachments` YAML property
 * (never `external_documents`), preserves custom templates and comments, and ensures a clickable
 * internal wikilink in the body for bidirectional Active Reading.
 */
export function vaultAttachmentSheetContent(
  templateOrExisting: string,
  defaultName: string,
  baseName: string,
  attachmentFile: TFile,
): string {
  const updated = buildSourceSheetContent(templateOrExisting, defaultName, baseName, attachmentFile.path);
  return appendVaultAttachmentBodyLink(updated, attachmentFile);
}

/**
 * Create a Source sheet for a vault attachment in the canonical Sources destination of the active
 * project or workspace (matching external documents outside the vault).
 * A linked folder named "Sources" (or containing a subfolder named "Sources") is never treated as a
 * legitimate destination purely by name: only a folder strictly inside the canonical Sources
 * destination keeps its local subfolder placement.
 */
export async function createVaultSourceSheet(
  app: App,
  settings: FeuilletsSettings,
  project: TFolder,
  ownerPath: string,
  attachmentFile: TFile,
  sourceTarget?: string,
  fromLinkedSection = false,
): Promise<TFile> {
  const canonicalDestination = externalSourcesDestination(app, settings, project, ownerPath, sourceTarget);
  if (!canonicalDestination) throw new Error("Missing Sources folder");
  const parentPath = attachmentFile.parent?.path ?? "";
  const insideCanonicalSources = !fromLinkedSection && !!parentPath && (
    parentPath === canonicalDestination || parentPath.startsWith(`${canonicalDestination}/`)
  );
  const destination = insideCanonicalSources ? parentPath : canonicalDestination;
  await ensureFolder(app, destination);
  const locale = getLocale();
  const baseName = getFileBaseName(attachmentFile).replace(/[:<>|?*#"^[\]\\/]/g, "-").trim()
    || researchFolderNewName("sources", locale);
  const path = uniqueFileName((candidate) => !!app.vault.getAbstractFileByPath(candidate), destination, baseName, "md");
  const title = path.slice(path.lastIndexOf("/") + 1, -3);
  const template = await getResearchTemplate(app, { ...settings, projectFolder: project.path }, "sources", title, locale);
  return app.vault.create(path, vaultAttachmentSheetContent(template, title, title, attachmentFile));
}

/** Link a vault attachment to an existing Source sheet without altering its custom title or existing attachments. */
export async function linkVaultAttachmentToSheet(
  app: App,
  sheet: TFile,
  attachmentFile: TFile,
): Promise<void> {
  await app.vault.process(sheet, (content) =>
    vaultAttachmentSheetContent(content, "", sheet.basename, attachmentFile));
}

export function findExternalSourceSheets(app: App, url: string, folders: readonly TFolder[]): TFile[] {
  return collectCitationFiles(folders).markdownFiles.filter((file) => isExternalSourceSheet(file, folders)
    && externalSheetUrls(app.metadataCache.getFileCache(file)?.frontmatter?.external_documents).includes(url));
}

export function externalSourcesDestination(
  app: App, settings: FeuilletsSettings, project: TFolder, ownerPath: string, sourceTarget?: string,
): string | null {
  const locale = getLocale();
  const links = settings.projectMeta?.[project.path]?.researchFolderLinks;
  const contextual = externalContextPaths(project.path, ownerPath)
    .map((path) => links?.[path])
    .filter((path): path is string => !!path)
    .map((path) => app.vault.getAbstractFileByPath(path))
    .find((folder): folder is TFolder => folder instanceof TFolder);
  const displayed = sourceTarget && app.vault.getAbstractFileByPath(sourceTarget);
  const root = sourceTarget ? (displayed instanceof TFolder ? displayed : null) : contextual ?? getResearchRootForProject(app, settings, project);
  const researchPath = sourceTarget ?? root?.path ?? researchFolderPath(app, settings, project, locale);
  if (!researchPath || researchPath === "/" || researchPath === project.path) return null;
  const names = researchFolderNames(RESEARCH_FOLDERS, "sources");
  if (root && names.includes(root.name)) return root.path;
  return researchCategoryPath(app, project, researchPath, RESEARCH_FOLDERS, "sources", locale);
}

async function ensureFolder(app: App, path: string): Promise<void> {
  const entry = app.vault.getAbstractFileByPath(path);
  if (entry instanceof TFolder) return;
  const slash = path.lastIndexOf("/");
  if (slash > 0) await ensureFolder(app, path.slice(0, slash));
  try {
    await app.vault.createFolder(path);
  } catch (error) {
    if (!(app.vault.getAbstractFileByPath(path) instanceof TFolder)) throw error;
  }
}

export async function createExternalSourceSheet(
  app: App, settings: FeuilletsSettings, project: TFolder, ownerPath: string, name: string, url: string, sourceTarget?: string,
): Promise<TFile> {
  const destination = externalSourcesDestination(app, settings, project, ownerPath, sourceTarget);
  if (!destination) throw new Error("Missing Sources folder");
  await ensureFolder(app, destination);
  const locale = getLocale();
  const base = (name.replace(/\.[^.]+$/, "") || name).replace(/[:<>|?*#"^[\]\\/]/g, "-").trim()
    || researchFolderNewName("sources", locale);
  const path = uniqueFileName((candidate) => !!app.vault.getAbstractFileByPath(candidate), destination, base, "md");
  const title = path.slice(path.lastIndexOf("/") + 1, -3);
  const template = await getResearchTemplate(app, { ...settings, projectFolder: project.path }, "sources", title, locale);
  return app.vault.create(path, externalSheetContent(template, name, url, title));
}
