import type { App } from "obsidian";
import { buildFeuilProjectExportPlan } from "./feuil-project-export.js";
import { createFeuilProjectPackage } from "./feuil-project-package.js";
import type { FeuilProjectManifest } from "./feuil-project-package.js";
import { getManuscriptRoot, getProjectRoot } from "./folder-structure.js";
import { portableSheetCarnets } from "../carnet/core/sheet-carnets.js";

export type FeuilProjectArchiveOptions = {
  createdByVersion: string;
  packageId: string;
  createdAt: string;
};

export type FeuilProjectArchive = {
  data: Uint8Array;
  manifest: FeuilProjectManifest;
};

export async function buildFeuilProjectArchive(
  app: App,
  settings: FeuilletsSettings,
  options: FeuilProjectArchiveOptions,
): Promise<FeuilProjectArchive> {
  const plan = await buildFeuilProjectExportPlan(
    app,
    settings,
    options.createdByVersion,
    options.packageId,
    options.createdAt,
  );
  const manuscript = getManuscriptRoot(app, settings);
  const project = getProjectRoot(app, settings);
  const registry = manuscript && settings.projectMeta?.[manuscript.path]?.sheetCarnets;
  if (manuscript && project && registry) {
    plan.manifest.project.meta.sheetCarnets = {
      version: 1,
      sourceRoot: project.path,
      entries: portableSheetCarnets(app.vault, manuscript, registry),
    };
  }
  const data = await createFeuilProjectPackage(plan.manifest, plan.files, plan.directories);
  return { data, manifest: plan.manifest };
}
