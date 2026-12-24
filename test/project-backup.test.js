import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import JSZip from "jszip";
import { createFakeVault } from "./helpers/fake-vault.js";
import { applyBackupContinuPreferences, applyBackupOutlineColumnOrder, createProjectBackup, getBackupsRoot, readBackupFilterPreferences, readBackupOutlineColumnOrder, readBackupSheetFilters } from "../src/services/project-backup.js";
import { normalizeSheetFilters } from "../src/services/sheet-filters.js";

async function archiveEntries(vault, path) {
  const backup = vault.getAbstractFileByPath(path);
  const zip = await JSZip.loadAsync(backup.content);
  return Object.keys(zip.files);
}

test("project backup : un projet classique sauvegarde son parent et applique la rotation", async () => {
  const project = new TFolder("Projet");
  const manuscript = new TFolder("Projet/Manuscrit");
  const backups = new TFolder("Projet/_Backups");
  const scene = new TFile("Projet/Manuscrit/Scène.md", "Texte du manuscrit");
  const oldBackup = new TFile("Projet/_Backups/ancien.zip", "ancienne archive");
  project.children = [manuscript, backups];
  manuscript.parent = project;
  backups.parent = project;
  manuscript.children = [scene];
  scene.parent = manuscript;
  oldBackup.parent = backups;
  oldBackup.stat = { mtime: 1 };
  backups.children = [oldBackup];
  const { vault, fileManager } = createFakeVault([project, manuscript, backups, scene, oldBackup]);
  const app = { vault, fileManager };

  const path = await createProjectBackup(app, manuscript, { backupKeepCount: 1, backupKeepHistory: false });

  assert.equal(getBackupsRoot(app, manuscript), backups);
  assert.ok(path.startsWith("Projet/_Backups/Projet "));
  assert.ok(vault.getAbstractFileByPath(path));
  assert.equal(vault.getAbstractFileByPath(oldBackup.path), null);
  assert.deepEqual(await archiveEntries(vault, path), ["Projet/", "Projet/Manuscrit/", "Projet/Manuscrit/Scène.md", "feuillets-backup.json"]);
});

test("project backup : un dossier imbriqué utilisé tel quel ne sauvegarde pas son parent", async () => {
  const documents = new TFolder("Documents");
  const article = new TFolder("Documents/Article");
  const otherFolder = new TFolder("Documents/AutreDossier");
  const articleFile = new TFile("Documents/Article/Texte.md", "Article");
  const privateFile = new TFile("Documents/AutreDossier/Privé.md", "Privé");
  documents.children = [article, otherFolder];
  article.parent = documents;
  otherFolder.parent = documents;
  article.children = [articleFile];
  otherFolder.children = [privateFile];
  articleFile.parent = article;
  privateFile.parent = otherFolder;
  const { vault, fileManager } = createFakeVault([documents, article, otherFolder, articleFile, privateFile]);
  const app = { vault, fileManager };

  const path = await createProjectBackup(app, article, {});

  assert.equal(getBackupsRoot(app, article)?.path, "Documents/Article/_Feuillets/Backups");
  assert.ok(path.startsWith("Documents/Article/_Feuillets/Backups/Article "));
  const entries = await archiveEntries(vault, path);
  assert.ok(entries.includes("Documents/Article/Texte.md"));
  assert.ok(!entries.some((entry) => entry.startsWith("Documents/AutreDossier/")));
  assert.ok(!entries.some((entry) => entry.startsWith("Documents/Article/_Feuillets/Backups/")));
});

test("le ZIP restitue octet pour octet le gabarit V2 et ses réglages de lettrines", async () => {
  const project = new TFolder("Roman");
  const manuscript = new TFolder("Roman/Manuscrit");
  const resources = new TFolder("Roman/Resources");
  const layouts = new TFolder("Roman/Resources/Layouts");
  const yaml = "---\nversion: 2\nbody:\n  dropCap: {enabled: true, kind: raised, shortParagraphs: none, dialogue: small-caps}\n---\n";
  const layout = new TFile("Roman/Resources/Layouts/roman.md", yaml);
  project.children = [manuscript, resources];
  manuscript.parent = project;
  resources.children = [layouts];
  layouts.children = [layout];
  const { vault, fileManager } = createFakeVault([project, manuscript, resources, layouts, layout]);
  const path = await createProjectBackup({ vault, fileManager }, manuscript, {});
  const zip = await JSZip.loadAsync(await vault.readBinary(vault.getAbstractFileByPath(path)));
  assert.equal(await zip.file(layout.path)?.async("string"), yaml);
});

test("project backup : un dossier de premier niveau utilisé tel quel ne sauvegarde pas le coffre", async () => {
  const article = new TFolder("Article");
  const unrelated = new TFolder("AutreDossier");
  const articleFile = new TFile("Article/Texte.md", "Article");
  const unrelatedFile = new TFile("AutreDossier/Privé.md", "Privé");
  article.children = [articleFile];
  unrelated.children = [unrelatedFile];
  articleFile.parent = article;
  unrelatedFile.parent = unrelated;
  const { vault, fileManager } = createFakeVault([article, unrelated, articleFile, unrelatedFile]);
  const app = { vault, fileManager };

  const path = await createProjectBackup(app, article, {});

  assert.equal(getBackupsRoot(app, article)?.path, "Article/_Feuillets/Backups");
  assert.ok(path.startsWith("Article/_Feuillets/Backups/Article "));
  assert.deepEqual(await archiveEntries(vault, path), ["Article/", "Article/Texte.md", "feuillets-backup.json"]);
  const bytes = await vault.readBinary(vault.getAbstractFileByPath(path));
  assert.equal(await readBackupSheetFilters(bytes), null);
  assert.equal(await readBackupOutlineColumnOrder(bytes), null);
});

test("le ZIP restitue uniquement les filtres actifs et enregistrés du projet sauvegardé", async () => {
  const root = new TFolder("Roman");
  root.children = [];
  const { vault, fileManager } = createFakeVault([root]);
  const active = normalizeSheetFilters("board", { label: "blue", pov: "Deli", date: { kind: "thisWeek" } });
  const arcs = { active: normalizeSheetFilters("arcs", { arcThread: "Fuite", date: { kind: "custom", from: "March 44 BCE", to: "" } }), saved: [] };
  const board = { active, saved: [{ name: "Deli", criteria: active }] };
  const path = await createProjectBackup({ vault, fileManager }, root, {
    projectMeta: {
      Roman: { sheetFilters: { board, arcs } },
      Autre: { sheetFilters: { board: { active, saved: [{ name: "Autre", criteria: active }] } } },
    },
  });
  const filters = await readBackupSheetFilters(await vault.readBinary(vault.getAbstractFileByPath(path)));
  assert.deepEqual(filters.board, board);
  assert.deepEqual(filters.arcs, arcs);
  assert.deepEqual(filters.binder.saved, []);
});

test("ZIP restores root and relative workspace column orders under a different project name", async () => {
  const source = new TFolder("Source");
  const target = new TFolder("Nouveau projet");
  const local = new TFolder("Nouveau projet/Partie");
  const { vault, fileManager } = createFakeVault([source, target, local]);
  const app = { vault, fileManager };
  const custom = "property:Échéance";
  const properties = { [custom]: { type: "date", visible: true, width: 172 } };
  const localProperties = { [custom]: { type: "date", visible: false } };
  const archivePath = await createProjectBackup(app, source, {
    projectMeta: {
      Source: {
        outlineColumnOrder: ["date", "title", custom],
        outlineSort: { column: custom, direction: "desc" },
        outlineProperties: properties,
        folderWorkspaces: {
          Partie: { version: 1, outlineColumnOrder: [], outlineSort: null, outlineProperties: localProperties },
          Absente: { version: 1, outlineColumnOrder: ["title"] },
        },
      },
    },
  });
  const archive = await vault.readBinary(vault.getAbstractFileByPath(archivePath));
  const order = await readBackupOutlineColumnOrder(archive);
  const sheetFilters = { board: { active: normalizeSheetFilters("board", { label: "blue" }), saved: [] } };
  const meta = {
    sheetFilters,
    outlineColumnOrder: ["words", "title"],
    folderWorkspaces: {
      Partie: { version: 1, wordGoal: 4500 },
      Ancienne: { version: 1, outlineColumnOrder: ["words"], outlineSort: { column: "words", direction: "asc" } },
    },
  };
  applyBackupOutlineColumnOrder(app, target, meta, order);
  assert.deepEqual(meta.outlineColumnOrder, ["date", "title", custom]);
  assert.deepEqual(meta.outlineSort, { column: custom, direction: "desc" });
  assert.deepEqual(meta.folderWorkspaces, { Partie: { version: 1, wordGoal: 4500, outlineColumnOrder: [], outlineSort: null, outlineProperties: localProperties } });
  assert.deepEqual(meta.outlineProperties, properties);
  assert.equal(meta.sheetFilters, sheetFilters);
});

test("ZIP restores Continu filters, chronological order and workspace overrides under a renamed project", async () => {
  const source = new TFolder("Source");
  const target = new TFolder("Projet Renommé");
  const ws = new TFolder("Projet Renommé/Partie");
  const { vault, fileManager } = createFakeVault([source, target, ws]);
  const app = { vault, fileManager };
  const continuActive = normalizeSheetFilters("continu", { status: "draft", date: { kind: "upcoming" } });
  const continuSaved = [{ name: "À venir", criteria: continuActive }];
  const wsFilter = normalizeSheetFilters("continu", { pov: "Alice" });
  const archivePath = await createProjectBackup(app, source, {
    projectMeta: {
      Source: {
        continuOrder: "date-asc",
        sheetFilters: {
          continu: { active: continuActive, saved: continuSaved },
        },
        folderWorkspaces: {
          Partie: { version: 1, continuOrder: "date-desc", continuFilter: wsFilter },
          Absente: { version: 1, continuOrder: "date-asc" },
        },
      },
    },
  });
  const bytes = await vault.readBinary(vault.getAbstractFileByPath(archivePath));
  const filters = await readBackupSheetFilters(bytes);
  const { continu: continuPrefs } = await readBackupFilterPreferences(bytes);
  assert.deepEqual(filters.continu.active, continuActive);
  assert.deepEqual(filters.continu.saved, continuSaved);
  assert.equal(continuPrefs.order, "date-asc");

  const meta = {
    folderWorkspaces: {
      Partie: { version: 1, wordGoal: 2000 },
      Obsolete: { version: 1, continuOrder: "date-asc" },
    },
  };
  applyBackupContinuPreferences(app, target, meta, continuPrefs);
  assert.equal(meta.continuOrder, "date-asc");
  assert.deepEqual(meta.folderWorkspaces, {
    Partie: { version: 1, wordGoal: 2000, continuOrder: "date-desc", continuFilter: wsFilter },
  });
});

test("a ZIP from before Continu has no Continu preference update", async () => {
  const zip = new JSZip();
  zip.file("feuillets-project-filters.json", JSON.stringify({ version: 1, filters: { board: { active: { status: "draft" } } } }));
  const backup = await readBackupFilterPreferences(await zip.generateAsync({ type: "arraybuffer" }));
  assert.equal(backup.continu, null);
  assert.equal(Object.hasOwn(backup.filters, "continu"), false);
  assert.equal(backup.filters.board.active.status, "draft");
});

test("project backup copies both rewrite history formats byte for byte", async () => {
  const root = new TFolder("Projet");
  const { vault } = createFakeVault([root]);
  const history = "Projet/_Feuillets/RewriteHistory";
  for (const folder of ["Projet/_Feuillets", history, history + "/states"]) await vault.createFolder(folder);
  const files = {
    [history + "/states/legacy.md"]: "\uFEFFAvant\r\n",
    [history + "/states/state.json"]: JSON.stringify({ text: "Après\r\n" }),
    [history + "/index.json"]: '{"version":1,"sheets":[]}',
  };
  for (const [path, content] of Object.entries(files)) {
    await vault.createBinary(path, new TextEncoder().encode(content));
  }
  const path = await createProjectBackup({ vault }, root, {});
  const zip = await JSZip.loadAsync(vault.getAbstractFileByPath(path).content);
  for (const [name, content] of Object.entries(files)) {
    assert.deepEqual(await zip.file(name).async("uint8array"), new TextEncoder().encode(content));
  }
});
