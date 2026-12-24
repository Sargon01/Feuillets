import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import JSZip from "jszip";
import { createFakeVault } from "./helpers/fake-vault.js";
import { createProjectBackup } from "../src/services/project-backup.js";
import { restoreProjectBackup } from "../src/services/project-restore.js";

function folder(path, children = []) {
  const f = new TFolder(path);
  f.children = children;
  for (const child of children) child.parent = f;
  return f;
}

function fixture() {
  const scene = new TFile("Livres/Projet/Manuscrit/B/Scène.md", "Texte");
  const chapter = folder("Livres/Projet/Manuscrit/B", [scene]);
  const manuscript = folder("Livres/Projet/Manuscrit", [chapter]);
  const project = folder("Livres/Projet", [manuscript]);
  const books = folder("Livres", [project]);
  const { vault, fileManager } = createFakeVault([books, project, manuscript, chapter, scene]);
  const settings = {
    backupKeepCount: 5,
    projects: [manuscript.path],
    projectFolder: manuscript.path,
    orders: { [manuscript.path]: ["B"], "Autre": ["x"] },
    folderPositions: { [chapter.path]: 1 },
    folderGoals: { [chapter.path]: 500 },
    projectMeta: { [manuscript.path]: { author: "A. Auteur" } },
  };
  return { app: { vault, fileManager }, manuscript, scene, settings };
}

async function archiveOf(f) {
  const path = await createProjectBackup(f.app, f.manuscript, f.settings);
  return f.app.vault.getAbstractFileByPath(path).content;
}

const text = async (app, path) => Buffer.from(app.vault.getAbstractFileByPath(path).content).toString();

test("restauration : un dossier neuf, avec l'ordre et les réglages, sans rien modifier", async () => {
  const f = fixture();
  const data = await archiveOf(f);
  await f.app.vault.modify(f.scene, "Version actuelle");

  const result = await restoreProjectBackup(f.app, f.settings, data, "Projet 2026-12-24 10h00.zip", "restauré");

  assert.equal(result.path, "Livres/Projet (restauré)");
  assert.equal(result.manuscriptPath, "Livres/Projet (restauré)/Manuscrit");
  assert.equal(result.orderRestored, true);
  assert.equal(await text(f.app, "Livres/Projet (restauré)/Manuscrit/B/Scène.md"), "Texte");
  assert.equal(f.scene.content, "Version actuelle");
  assert.deepEqual(f.settings.orders[result.manuscriptPath], ["B"]);
  assert.deepEqual(f.settings.orders[f.manuscript.path], ["B"]);
  assert.equal(f.settings.folderPositions[`${result.manuscriptPath}/B`], 1);
  assert.equal(f.settings.folderGoals[`${result.manuscriptPath}/B`], 500);
  assert.equal(f.settings.projectMeta[result.manuscriptPath].author, "A. Auteur");
  assert.equal(f.settings.projectFolder, f.manuscript.path);
  assert.ok(f.settings.projects.includes(result.manuscriptPath));

  const again = await restoreProjectBackup(f.app, f.settings, data, "Projet 2026-12-24 10h00.zip", "restauré");
  assert.equal(again.path, "Livres/Projet (restauré) 2");
});

test("restauration : une ancienne archive sans manifeste reste restaurable", async () => {
  const f = fixture();
  const zip = new JSZip();
  zip.file("Livres/Projet/Manuscrit/B/Scène.md", "Ancien");

  const result = await restoreProjectBackup(f.app, f.settings, await zip.generateAsync({ type: "arraybuffer" }),
    "Projet 2026-01-01 10h00.zip", "restauré");

  assert.equal(result.orderRestored, false);
  assert.equal(await text(f.app, "Livres/Projet (restauré)/Manuscrit/B/Scène.md"), "Ancien");
});

test("restauration : les chemins hors du projet sont ignorés", async () => {
  const f = fixture();
  const zip = new JSZip();
  zip.file("Livres/Projet/ok.md", "ok");
  zip.file("Ailleurs/intrus.md", "non");
  zip.file("feuillets-backup.json", JSON.stringify({ version: 1, basePath: "Livres/Projet", manuscriptPath: "Livres/Projet", settings: {} }));

  const result = await restoreProjectBackup(f.app, f.settings, await zip.generateAsync({ type: "arraybuffer" }), "x.zip", "restauré");

  assert.equal(result.files, 1);
  assert.equal(result.skipped, 1);
  assert.equal(f.app.vault.getAbstractFileByPath("Ailleurs/intrus.md"), null);
});
