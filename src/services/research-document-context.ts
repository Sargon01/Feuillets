import { TFolder, type App, type TFile } from "obsidian";
import { flattenFiles } from "./folder-structure.js";

export type ResearchDocumentScopeMode = "project" | "workspace";

export type ResearchDocumentContext = {
  mode: ResearchDocumentScopeMode;
  projectRoot: TFolder;
  scopeRoot: TFolder;
  workspaceRoot: TFolder | null;
  files: readonly TFile[];
};

export function researchPathContains(folder: string, path: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/** File links serve the entire displayed scope. Folder links outside its
 * ancestry are relevant to an Espace only along the current writing branch. */
export function researchOwnerFilter(context: ResearchDocumentContext, activePath?: string) {
  const project = context.projectRoot.path;
  const scope = context.scopeRoot.path;
  const files = new Set(context.files.map((file) => file.path));
  const writing = activePath && files.has(activePath) ? activePath : scope;
  return (owner: string, isFile: boolean): boolean => {
    if (!researchPathContains(project, owner)) return false;
    if (context.mode === "project") return true;
    if (isFile) return files.has(owner);
    return researchPathContains(scope, owner) || researchPathContains(owner, writing);
  };
}

function isStrictDescendant(candidate: TFolder, ancestor: TFolder): boolean {
  return candidate.path !== ancestor.path && researchPathContains(ancestor.path, candidate.path);
}

/** Single source of truth for which feuillets belong to the Research scope
 * currently displayed. Purely a function of the given project root, the
 * isolated Binder folder and the requested mode: never reads the active
 * file, the active editor or the active leaf, and never writes settings or
 * the vault. Falls back to the Project scope whenever the requested
 * workspace folder is missing, foreign to the project, or the project root
 * itself. File ordering and exclusion of auxiliary folders are entirely
 * delegated to flattenFiles(). */
export function resolveResearchDocumentContext(
  app: App,
  settings: FeuilletsSettings,
  projectRoot: TFolder,
  workspaceFolder: TFolder | null,
  requestedMode: ResearchDocumentScopeMode,
): ResearchDocumentContext {
  if (
    requestedMode === "workspace" &&
    workspaceFolder instanceof TFolder &&
    isStrictDescendant(workspaceFolder, projectRoot)
  ) {
    return {
      mode: "workspace",
      projectRoot,
      scopeRoot: workspaceFolder,
      workspaceRoot: workspaceFolder,
      files: flattenFiles(app, settings, workspaceFolder),
    };
  }

  return {
    mode: "project",
    projectRoot,
    scopeRoot: projectRoot,
    workspaceRoot: null,
    files: flattenFiles(app, settings, projectRoot),
  };
}
