import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { TFile, TFolder, normalizePath } from "obsidian";
import JSZip from "jszip";
import * as backupModule from "../src/services/project-backup.js";
import { getOrderedChildren, flattenFiles } from "../src/services/folder-structure.js";
import { effectiveComposition } from "../src/services/ouvrage-composition.js";
import { parseCrossReferenceStore } from "../src/services/cross-reference-model.js";
import { loadCitationRegistry } from "../src/services/citation-registry.js";
import { loadAnnotations } from "../src/services/annotations.js";
import { normalizeSheetFilters } from "../src/services/sheet-filters.js";

function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function createRestoreVault(initialNowMs = Date.UTC(2026, 11, 25, 10, 0, 0)) {
  let nowMs = initialNowMs;
  const byPath = new Map();
  const binaryByPath = new Map();
  const trashed = [];
  let failWriteMatch = null;
  let failTrashMatch = null;

  const rootFolder = new TFolder("");
  rootFolder.name = "";
  rootFolder.children = [];
  byPath.set("", rootFolder);

  function ensureParent(path) {
    const parts = path.split("/");
    let cur = "";
    for (let i = 0; i < parts.length - 1; i += 1) {
      const next = cur ? `${cur}/${parts[i]}` : parts[i];
      if (!byPath.has(next)) {
        const folder = new TFolder(next);
        folder.children = [];
        const parent = byPath.get(cur);
        folder.parent = parent;
        parent.children.push(folder);
        byPath.set(next, folder);
      }
      cur = next;
    }
    return byPath.get(cur);
  }

  function addFolder(rawPath) {
    const path = normalizePath(rawPath);
    if (byPath.has(path)) return byPath.get(path);
    const parent = ensureParent(path);
    const folder = new TFolder(path);
    folder.children = [];
    folder.parent = parent;
    parent.children.push(folder);
    byPath.set(path, folder);
    return folder;
  }

  function addFile(rawPath, content, mtime = nowMs) {
    const path = normalizePath(rawPath);
    const bytes = typeof content === "string"
      ? new TextEncoder().encode(content)
      : content instanceof Uint8Array
        ? new Uint8Array(content)
        : new Uint8Array(content);
    const existing = byPath.get(path);
    if (existing instanceof TFile) {
      binaryByPath.set(path, bytes);
      existing.stat = { ctime: existing.stat?.ctime ?? mtime, mtime, size: bytes.byteLength };
      return existing;
    }
    const parent = ensureParent(path);
    const file = new TFile(path);
    file.parent = parent;
    file.stat = { ctime: mtime, mtime, size: bytes.byteLength };
    parent.children.push(file);
    byPath.set(path, file);
    binaryByPath.set(path, bytes);
    return file;
  }

  function removeEntryRecursive(entry) {
    if (entry instanceof TFolder) {
      for (const child of [...entry.children]) removeEntryRecursive(child);
    }
    if (entry.parent) {
      entry.parent.children = entry.parent.children.filter((c) => c !== entry);
    }
    byPath.delete(entry.path);
    binaryByPath.delete(entry.path);
  }

  function parseFrontmatter(text) {
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    if (!match) return undefined;
    const fm = {};
    for (const line of match[1].split(/\r?\n/)) {
      const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line.trim());
      if (!m) continue;
      const key = m[1];
      const rawVal = m[2].trim();
      if (rawVal === "true") fm[key] = true;
      else if (rawVal === "false") fm[key] = false;
      else if (/^-?\d+$/.test(rawVal)) fm[key] = Number(rawVal);
      else fm[key] = rawVal.replace(/^["']|["']$/g, "");
    }
    return fm;
  }

  const vault = {
    getAbstractFileByPath: (p) => byPath.get(normalizePath(p)) ?? null,
    getFiles: () => [...byPath.values()].filter((x) => x instanceof TFile),
    createFolder: async (rawPath) => {
      const path = normalizePath(rawPath);
      if (failWriteMatch && failWriteMatch(path)) throw new Error(`Simulated folder write failure: ${path}`);
      if (byPath.has(path)) throw new Error(`Folder already exists: ${path}`);
      return addFolder(path);
    },
    create: async (rawPath, content) => {
      const path = normalizePath(rawPath);
      if (failWriteMatch && failWriteMatch(path)) throw new Error(`Simulated write failure: ${path}`);
      if (byPath.has(path)) throw new Error(`File already exists: ${path}`);
      return addFile(path, content);
    },
    createBinary: async (rawPath, data) => {
      const path = normalizePath(rawPath);
      if (failWriteMatch && failWriteMatch(path)) throw new Error(`Simulated binary write failure: ${path}`);
      if (byPath.has(path)) throw new Error(`File already exists: ${path}`);
      return addFile(path, new Uint8Array(data));
    },
    read: async (file) => new TextDecoder().decode(binaryByPath.get(file.path) ?? new Uint8Array()),
    readBinary: async (file) => {
      const bytes = binaryByPath.get(file.path) ?? new Uint8Array();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return copy.buffer;
    },
    modify: async (file, content) => {
      if (failWriteMatch && failWriteMatch(file.path)) throw new Error(`Simulated modify failure: ${file.path}`);
      addFile(file.path, content);
    },
    process: async (file, fn) => {
      const current = new TextDecoder().decode(binaryByPath.get(file.path) ?? new Uint8Array());
      const next = fn(current);
      addFile(file.path, next);
      return next;
    },
  };

  const metadataCache = {
    getFileCache: (file) => {
      const bytes = binaryByPath.get(file.path);
      if (!bytes || file.extension !== "md") return null;
      const fm = parseFrontmatter(new TextDecoder().decode(bytes));
      return fm ? { frontmatter: fm } : {};
    },
  };

  const fileManager = {
    trashFile: async (entry) => {
      if (failTrashMatch && failTrashMatch(entry.path)) throw new Error(`Simulated trash failure: ${entry.path}`);
      trashed.push(entry.path);
      removeEntryRecursive(entry);
    },
  };

  return {
    app: { vault, metadataCache, fileManager },
    byPath,
    binaryByPath,
    trashed,
    addFolder,
    addFile,
    setFailWriteMatch: (fn) => { failWriteMatch = fn; },
    setFailTrashMatch: (fn) => { failTrashMatch = fn; },
  };
}

function buildComplexProjectFixture(v) {
  const manuscript = v.addFolder("Roman/Manuscrit");
  v.addFolder("Roman/Manuscrit/Front");
  v.addFolder("Roman/Manuscrit/Partie 1");
  v.addFolder("Roman/Manuscrit/Partie 1/Chapitre A");
  v.addFolder("Roman/Manuscrit/Partie 1/Chapitre B");
  v.addFolder("Roman/Manuscrit/Partie 2");
  v.addFolder("Roman/Manuscrit/Partie 2/Dossier Vide");

  // Front matter
  v.addFile("Roman/Manuscrit/Front/Dédicace.md", "---\ntitle: Dédicace\norder: 1\n---\nPour tous les lecteurs.\n");

  // Interleaved standalone sheet + folder notes + scenes with path-qualified internal links
  v.addFile("Roman/Manuscrit/Prologue.md", "---\ntitle: Prologue\norder: 1\nstatus: draft\n---\nVoir [[Roman/Manuscrit/Partie 1/Chapitre A/Scène 1|la première scène]].\n");
  v.addFile("Roman/Manuscrit/Partie 1/Partie 1.md", "---\ntitle: Partie 1\nsynopsis: Note de dossier Partie 1\n---\nPrésentation.\n");
  v.addFile(
    "Roman/Manuscrit/Partie 1/Chapitre A/Scène 1.md",
    "---\ntitle: Scène 1\norder: 1\nstatus: revised\n---\n# Section Alpha\n\nTexte avec référence et image ![Schéma](Roman/_Feuillets/Ressources/Images/schema.png) et [[Roman/Manuscrit/Partie 1/Chapitre B/Scène 2]].\n",
  );
  v.addFile(
    "Roman/Manuscrit/Partie 1/Chapitre B/Scène 2.md",
    "---\ntitle: Scène 2\norder: 2\n---\nSuite citant la source et renvoyant à Section Alpha.\n",
  );
  v.addFile(
    "Roman/Manuscrit/Partie 2/Chapitre C.md",
    "---\ntitle: Chapitre C\norder: 1\n---\nContenu du second ouvrage.\n",
  );

  // Images, PDFs, internal research, external research (NOT inside Roman/)
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 37, 37, 69, 79, 70]);
  v.addFile("Roman/_Feuillets/Ressources/Images/schema.png", pngBytes);
  v.addFile("Roman/_Feuillets/Ressources/doc.pdf", pdfBytes);
  v.addFile("Roman/Recherche/Sources/Archive.md", "---\ntitle: Archive interne\nauthor: Dupont\n---\nNotes internes.\n");
  v.addFile("BibliothequeExterne/ReferenceExterne.md", "---\ntitle: Référence externe\n---\nNe doit pas être copiée dans le ZIP.\n");

  // Annotations (manuscript-relative), work-notes, citations (vault sourcePath!), cross-references (vault sourceFile!)
  const internalRes = "Roman/_Feuillets/Ressources/Ressources internes";
  v.addFile(`${internalRes}/annotations.json`, JSON.stringify({
    version: 1,
    annotations: [{
      id: "ann-1",
      file: "Partie 1/Chapitre A/Scène 1.md",
      start: 18,
      end: 23,
      quote: "Texte",
      prefix: "Alpha\n\n",
      suffix: " avec",
      text: "Vérifier le rythme",
      color: "yellow",
    }],
  }, null, 2));

  v.addFile(`${internalRes}/citations.json`, JSON.stringify({
    version: 1,
    citations: [
      {
        id: "cit-internal",
        file: "Partie 1/Chapitre B/Scène 2.md",
        sourcePath: "Roman/Recherche/Sources/Archive.md",
        start: 0,
        end: 5,
        quote: "Suite",
        prefix: "",
        suffix: " citant",
      },
      {
        id: "cit-external",
        file: "Partie 1/Chapitre B/Scène 2.md",
        sourcePath: "BibliothequeExterne/ReferenceExterne.md",
        start: 6,
        end: 12,
        quote: "citant",
        prefix: "Suite ",
        suffix: " la",
      },
    ],
  }, null, 2));

  const targetAnchorText = "# Section Alpha";
  const scene1Text = new TextDecoder().decode(v.binaryByPath.get("Roman/Manuscrit/Partie 1/Chapitre A/Scène 1.md"));
  const targetStart = scene1Text.indexOf(targetAnchorText);
  const scene2Text = new TextDecoder().decode(v.binaryByPath.get("Roman/Manuscrit/Partie 1/Chapitre B/Scène 2.md"));
  const occQuote = "Section Alpha";
  const occStart = scene2Text.indexOf(occQuote);

  v.addFile(`${internalRes}/cross-references.json`, JSON.stringify({
    version: 1,
    targets: [{
      id: "xr_target1",
      type: "section",
      sourceFile: "Roman/Manuscrit/Partie 1/Chapitre A/Scène 1.md",
      anchor: {
        start: targetStart,
        end: targetStart + targetAnchorText.length,
        quote: targetAnchorText,
        prefix: scene1Text.slice(Math.max(0, targetStart - 20), targetStart),
        suffix: scene1Text.slice(targetStart + targetAnchorText.length, targetStart + targetAnchorText.length + 20),
      },
      titleOrCaption: "Section Alpha",
    }],
    occurrences: [{
      id: "xr_occ1",
      targetId: "xr_target1",
      sourceFile: "Roman/Manuscrit/Partie 1/Chapitre B/Scène 2.md",
      anchor: {
        start: occStart,
        end: occStart + occQuote.length,
        quote: occQuote,
        prefix: scene2Text.slice(Math.max(0, occStart - 20), occStart),
        suffix: scene2Text.slice(occStart + occQuote.length, occStart + occQuote.length + 20),
      },
      displayMode: "title",
    }],
  }, null, 2));

  // Carnets: project carnet + folder carnet + sheet carnet
  const folderCarnetId = "11111111-1111-4111-8111-111111111111";
  const sheetCarnetId = "22222222-2222-4222-8222-222222222222";
  v.addFile("Roman/_Feuillets/Ressources/Carnet.canvas", JSON.stringify({
    nodes: [
      { id: "n1", type: "file", file: "Roman/Manuscrit/Prologue.md", x: 0, y: 0, width: 200, height: 100 },
      { id: "n2", type: "file", file: "BibliothequeExterne/ReferenceExterne.md", x: 250, y: 0, width: 200, height: 100 },
    ],
    edges: [],
  }));
  v.addFile(`Roman/_Feuillets/Ressources/Visuels/Carnets/${folderCarnetId}.canvas`, JSON.stringify({
    nodes: [
      { id: "fn1", type: "file", file: "Roman/Manuscrit/Partie 1/Chapitre A/Scène 1.md", x: 0, y: 0, width: 200, height: 100 },
      { id: "fg1", type: "group", background: "Roman/_Feuillets/Ressources/Images/schema.png", x: 0, y: 0, width: 400, height: 300 },
    ],
    edges: [],
  }));
  v.addFile(`Roman/_Feuillets/Ressources/Visuels/Carnets/${sheetCarnetId}.canvas`, JSON.stringify({
    nodes: [
      { id: "sn1", type: "file", file: "Roman/Manuscrit/Partie 1/Chapitre B/Scène 2.md", x: 0, y: 0, width: 200, height: 100 },
    ],
    edges: [],
  }));

  // RewriteHistory preserved byte-for-byte
  v.addFile("Roman/_Feuillets/RewriteHistory/index.json", '{"version":1,"sheets":[]}');

  // Unrelated second project in vault to prove total isolation
  v.addFolder("AutreProjet/Manuscrit");
  v.addFile("AutreProjet/Manuscrit/Note.md", "Autre projet intact");

  const scene1File = v.byPath.get("Roman/Manuscrit/Partie 1/Chapitre A/Scène 1.md");
  const settings = {
    projectFolder: "Roman/Manuscrit",
    projects: ["Roman/Manuscrit", "AutreProjet/Manuscrit"],
    backupEnabled: true,
    backupIntervalMinutes: 30,
    backupKeepCount: 5,
    // Global composition settings inherited by Roman (NOT copied onto projectMeta)
    level1Role: "parties",
    chapterNumbering: "parPartie",
    sceneNumbering: "continue",
    autoRename: false,
    renamePrefix: "Chapitre",
    compileFileName: "Roman-Complet",
    insertFolderTitles: true,
    insertTitles: true,
    insertSceneTitles: false,
    separator: "* * *",
    footnoteRenumberOnCompile: true,
    compileSummary: true,
    compileTables: false,
    compileToc: true,
    compileBibliography: true,
    compileAnnexes: false,
    orders: {
      // Custom order + interleaving: Partie 2 BEFORE Prologue BEFORE Partie 1!
      "Roman/Manuscrit": ["Partie 2", "Prologue.md", "Partie 1", "Front"],
      "Roman/Manuscrit/Partie 1": ["Chapitre B", "Chapitre A"],
      "AutreProjet/Manuscrit": ["Note.md"],
    },
    folderPositions: {
      "Roman/Manuscrit/Partie 2": 1,
      "Roman/Manuscrit/Partie 1": 3,
      "Roman/Manuscrit/Partie 1/Chapitre B": 1,
      "Roman/Manuscrit/Partie 1/Chapitre A": 2,
    },
    folderGoals: {
      "Roman/Manuscrit/Partie 1": 15000,
    },
    projectMeta: {
      "Roman/Manuscrit": {
        name: "Mon Grand Roman",
        type: "fiction",
        author: "A. Auteur",
        outlineCols: { status: true, words: true, synopsis: true },
        outlineColumnOrder: ["title", "status", "words"],
        outlineSort: { column: "words", direction: "desc" },
        sheetFilters: {
          board: { active: normalizeSheetFilters("board", { status: "draft" }), saved: [] },
        },
        continuOrder: "date-asc",
        folderCarnets: {
          "Partie 1": { id: folderCarnetId, version: 1 },
        },
        sheetCarnets: {
          [sheetCarnetId]: {
            version: 1,
            path: "Partie 1/Chapitre A/Scène 1.md",
            ownerCreatedAt: scene1File.stat.ctime,
          },
        },
        researchFolderLinks: {
          "Roman/Manuscrit": "Roman/Recherche",
          "Roman/Manuscrit/Partie 1": "BibliothequeExterne",
        },
        folderWorkspaces: {
          "Partie 2": {
            version: 1,
            ouvrage: {
              version: 1,
              composition: {
                fileName: "Tome-2",
                level1Role: "chapitres",
                chapterNumbering: "continu",
                sceneNumbering: "aucune",
                autoRename: false,
                renamePrefix: "Chapitre",
                folderTitles: false,
                chapterTitles: true,
                sceneTitles: false,
                separator: "---",
                footnoteRenumberOnCompile: false,
                summary: false,
                tables: false,
                toc: false,
                bibliography: false,
                annexes: false,
              },
            },
          },
        },
      },
      "AutreProjet/Manuscrit": {
        name: "Autre Projet",
        type: "nonfiction",
      },
    },
  };

  return { manuscript, settings, pngBytes, pdfBytes, folderCarnetId, sheetCarnetId };
}

test("backup ZIP includes validated manifest, preserves empty directories and RewriteHistory, and does not copy external research folders", async () => {
  const v = createRestoreVault();
  const { manuscript, settings } = buildComplexProjectFixture(v);

  const archivePath = await backupModule.createProjectBackup(v.app, manuscript, settings, {
    createdByVersion: "4.6.2",
  });
  const zip = await JSZip.loadAsync(v.binaryByPath.get(archivePath));

  // Manifest must exist and carry structural metadata + external research references
  const manifestEntry = zip.file("feuillets-backup-manifest.json");
  assert.ok(manifestEntry, "backup ZIP must embed feuillets-backup-manifest.json");
  const payload = JSON.parse(await manifestEntry.async("text"));
  assert.equal(payload.backup?.version, 1);
  assert.equal(payload.backup?.sourceProjectRoot, "Roman");
  assert.deepEqual(payload.project.pathSettings.orders["Manuscrit"], ["Partie 2", "Prologue.md", "Partie 1", "Front"]);
  assert.equal(payload.project.composition.chapterNumbering, "parPartie");

  // Empty directory & RewriteHistory preserved
  assert.ok(zip.files["Roman/Manuscrit/Partie 2/Dossier Vide/"], "empty directories must be preserved in backup ZIP");
  assert.ok(zip.file("Roman/_Feuillets/RewriteHistory/index.json"), "RewriteHistory must remain archived in backup ZIP");

  // External research folder must NOT be silently copied into the backup ZIP, only referenced!
  const allEntries = Object.keys(zip.files);
  assert.equal(
    allEntries.some((entry) => entry.includes("BibliothequeExterne") || entry.includes("ReferenceExterne.md")),
    false,
    "external documentary folders must NOT be silently copied into backup ZIP",
  );
  assert.deepEqual(payload.backup.externalResearchReferences, [
    { binderPath: "Partie 1", targetPath: "BibliothequeExterne", name: "BibliothequeExterne" },
  ]);
});

test("complete backup restore into a new folder preserves exact compilation order, properties, composition, internal link remapping, and isolates other projects", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  const { manuscript, settings, pngBytes, pdfBytes, folderCarnetId, sheetCarnetId } = buildComplexProjectFixture(v);

  const archivePath = await backupModule.createProjectBackup(v.app, manuscript, settings, {
    createdByVersion: "4.6.2",
  });
  const archiveData = await v.app.vault.readBinary(v.byPath.get(archivePath));

  // Mutate global settings AFTER backup to verify inherited composition is preserved independently!
  settings.chapterNumbering = "aucune";
  settings.separator = "###";
  const otherProjectBefore = JSON.stringify({
    orders: settings.orders["AutreProjet/Manuscrit"],
    meta: settings.projectMeta["AutreProjet/Manuscrit"],
  });

  const inspection = await restoreModule.inspectProjectBackupArchive(archiveData);
  assert.equal(inspection.kind, "complete");
  assert.equal(inspection.projectName, "Roman");
  assert.equal(inspection.rootKind, "structured");
  assert.equal(inspection.manuscriptRelativePath, "Manuscrit");
  assert.equal(inspection.missingMetadata.length, 0);
  assert.equal(inspection.referencedExternalResearch.length, 1);
  assert.equal(inspection.referencedExternalResearch[0].targetPath, "BibliothequeExterne");

  let persisted = 0;
  const result = await restoreModule.restoreProjectFromBackup(
    v.app,
    settings,
    archiveData,
    "Roman (Restauré)",
    {
      persistSettings: async () => {
        persisted += 1;
        return { status: "saved" };
      },
    },
  );

  assert.equal(persisted, 1);
  assert.equal(result.projectRootPath, "Roman (Restauré)");
  assert.equal(result.manuscriptRootPath, "Roman (Restauré)/Manuscrit");
  assert.equal(result.warnings.length, 0);
  assert.deepEqual(result.referencedExternalResearch, [
    { binderPath: "Partie 1", targetPath: "BibliothequeExterne", name: "BibliothequeExterne", existsInVault: true },
  ]);

  // 1. Exact compilation order & interleaving match source
  const sourceOrder = flattenFiles(v.app, settings, manuscript).map((f) => f.path.slice("Roman/Manuscrit/".length));
  const restoredManuscript = v.byPath.get("Roman (Restauré)/Manuscrit");
  assert.ok(restoredManuscript instanceof TFolder);
  const restoredOrder = flattenFiles(v.app, settings, restoredManuscript).map((f) => f.path.slice("Roman (Restauré)/Manuscrit/".length));
  assert.deepEqual(restoredOrder, sourceOrder);

  // Interleaved top-level children order in Binder
  const topChildren = getOrderedChildren(v.app, settings, restoredManuscript).map((c) => c.name);
  assert.deepEqual(topChildren, ["Partie 2", "Prologue.md", "Partie 1", "Front"]);

  // 2. Empty directory, binary images, PDFs, folder notes, RewriteHistory intact byte-for-byte
  assert.ok(v.byPath.get("Roman (Restauré)/Manuscrit/Partie 2/Dossier Vide") instanceof TFolder);
  assert.equal(sha256(v.binaryByPath.get("Roman (Restauré)/_Feuillets/Ressources/Images/schema.png")), sha256(pngBytes));
  assert.equal(sha256(v.binaryByPath.get("Roman (Restauré)/_Feuillets/Ressources/doc.pdf")), sha256(pdfBytes));
  assert.ok(v.byPath.get("Roman (Restauré)/Manuscrit/Partie 1/Partie 1.md") instanceof TFile);
  assert.ok(v.byPath.get("Roman (Restauré)/_Feuillets/RewriteHistory/index.json") instanceof TFile);

  // 3. Inherited composition & nested ouvrage composition preserved despite global settings change
  const restoredComp = effectiveComposition(settings, restoredManuscript, restoredManuscript);
  assert.equal(restoredComp.chapterNumbering, "parPartie");
  assert.equal(restoredComp.separator, "* * *");
  const restoredOuvrage = v.byPath.get("Roman (Restauré)/Manuscrit/Partie 2");
  const restoredOuvrageComp = effectiveComposition(settings, restoredManuscript, restoredOuvrage);
  assert.equal(restoredOuvrageComp.fileName, "Tome-2");

  // 4. Internal Markdown links, cross-references, citations, and Canvas files rebased away from original manuscript!
  const restoredPrologue = await v.app.vault.read(v.byPath.get("Roman (Restauré)/Manuscrit/Prologue.md"));
  assert.ok(restoredPrologue.includes("[[Roman (Restauré)/Manuscrit/Partie 1/Chapitre A/Scène 1|la première scène]]"));
  assert.equal(restoredPrologue.includes("[[Roman/Manuscrit/"), false, "restored Markdown links must not point back to original manuscript");

  const restoredScene1 = await v.app.vault.read(v.byPath.get("Roman (Restauré)/Manuscrit/Partie 1/Chapitre A/Scène 1.md"));
  assert.ok(restoredScene1.includes("![Schéma](Roman (Restauré)/_Feuillets/Ressources/Images/schema.png)"));
  assert.ok(restoredScene1.includes("[[Roman (Restauré)/Manuscrit/Partie 1/Chapitre B/Scène 2]]"));

  const restoredXrefsRaw = await v.app.vault.read(v.byPath.get("Roman (Restauré)/_Feuillets/Ressources/Ressources internes/cross-references.json"));
  const restoredXrefs = parseCrossReferenceStore(restoredXrefsRaw);
  assert.equal(restoredXrefs.targets[0].sourceFile, "Roman (Restauré)/Manuscrit/Partie 1/Chapitre A/Scène 1.md");
  assert.equal(restoredXrefs.occurrences[0].sourceFile, "Roman (Restauré)/Manuscrit/Partie 1/Chapitre B/Scène 2.md");

  const scopedRestoredSettings = { ...settings, projectFolder: "Roman (Restauré)/Manuscrit" };
  const restoredCitations = await loadCitationRegistry(v.app, scopedRestoredSettings);
  assert.equal(restoredCitations.citations.find((c) => c.id === "cit-internal").sourcePath, "Roman (Restauré)/Recherche/Sources/Archive.md");
  assert.equal(restoredCitations.citations.find((c) => c.id === "cit-external").sourcePath, "BibliothequeExterne/ReferenceExterne.md");

  const restoredAnnotations = await loadAnnotations(v.app, scopedRestoredSettings);
  assert.equal(restoredAnnotations.annotations.length, 1);
  assert.equal(restoredAnnotations.annotations[0].file, "Partie 1/Chapitre A/Scène 1.md");

  const restoredMainCanvas = JSON.parse(await v.app.vault.read(v.byPath.get("Roman (Restauré)/_Feuillets/Ressources/Carnet.canvas")));
  assert.equal(restoredMainCanvas.nodes[0].file, "Roman (Restauré)/Manuscrit/Prologue.md");
  assert.equal(restoredMainCanvas.nodes[1].file, "BibliothequeExterne/ReferenceExterne.md");

  const restoredFolderCanvas = JSON.parse(await v.app.vault.read(v.byPath.get(`Roman (Restauré)/_Feuillets/Ressources/Visuels/Carnets/${folderCarnetId}.canvas`)));
  assert.equal(restoredFolderCanvas.nodes[0].file, "Roman (Restauré)/Manuscrit/Partie 1/Chapitre A/Scène 1.md");
  assert.equal(restoredFolderCanvas.nodes[1].background, "Roman (Restauré)/_Feuillets/Ressources/Images/schema.png");

  const restoredSheetCanvas = JSON.parse(await v.app.vault.read(v.byPath.get(`Roman (Restauré)/_Feuillets/Ressources/Visuels/Carnets/${sheetCarnetId}.canvas`)));
  assert.equal(restoredSheetCanvas.nodes[0].file, "Roman (Restauré)/Manuscrit/Partie 1/Chapitre B/Scène 2.md");

  // 5. Research links: internal remapped, external preserved by reference
  const restoredMeta = settings.projectMeta["Roman (Restauré)/Manuscrit"];
  assert.deepEqual(restoredMeta.researchFolderLinks, {
    "Roman (Restauré)/Manuscrit": "Roman (Restauré)/Recherche",
    "Roman (Restauré)/Manuscrit/Partie 1": "BibliothequeExterne",
  });
  assert.deepEqual(restoredMeta.outlineColumnOrder, ["title", "status", "words"]);
  assert.equal(restoredMeta.continuOrder, "date-asc");

  // 6. Original project & other projects completely untouched
  assert.equal(
    JSON.stringify({ orders: settings.orders["AutreProjet/Manuscrit"], meta: settings.projectMeta["AutreProjet/Manuscrit"] }),
    otherProjectBefore,
  );
  assert.deepEqual(settings.orders["Roman/Manuscrit"], ["Partie 2", "Prologue.md", "Partie 1", "Front"]);
  assert.equal(settings.chapterNumbering, "aucune");
});

test("legacy backup ZIP without manifest restores files and legacy sidecars with explicit missingMetadata warnings", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  const settings = { projectFolder: "", projects: [], orders: {}, folderPositions: {}, folderGoals: {}, projectMeta: {} };

  const zip = new JSZip();
  zip.file("AncienRoman/Manuscrit/Chapitre 1/Scène.md", "---\ntitle: Scène\norder: 1\n---\nTexte historique\n");
  zip.file("AncienRoman/_Feuillets/Ressources/doc.pdf", new Uint8Array([37, 80, 68, 70]));
  zip.file("feuillets-outline-columns.json", JSON.stringify({
    version: 1,
    project: ["title", "status"],
    workspaces: {},
  }));
  const bytes = await zip.generateAsync({ type: "arraybuffer" });

  const inspection = await restoreModule.inspectProjectBackupArchive(bytes);
  assert.equal(inspection.kind, "legacy");
  assert.equal(inspection.rootKind, "structured");
  assert.equal(inspection.manuscriptRelativePath, "Manuscrit");
  assert.ok(inspection.missingMetadata.includes("order"), "must explicitly report missing folder order");
  assert.ok(inspection.missingMetadata.includes("composition"), "must explicitly report missing composition");
  assert.ok(inspection.missingMetadata.includes("filters"), "must report missing filters sidecar");
  assert.equal(inspection.missingMetadata.includes("outline"), false, "outline sidecar IS present");

  const result = await restoreModule.restoreProjectFromBackup(v.app, settings, bytes, "AncienRoman (Restauré)", {
    persistSettings: async () => ({ status: "saved" }),
  });
  assert.equal(result.kind, "legacy");
  assert.equal(result.manuscriptRootPath, "AncienRoman (Restauré)/Manuscrit");
  assert.ok(result.warnings.length > 0, "legacy restore must return explicit warnings");
  assert.ok(v.byPath.get("AncienRoman (Restauré)/Manuscrit/Chapitre 1/Scène.md") instanceof TFile);
  assert.deepEqual(settings.projectMeta["AncienRoman (Restauré)/Manuscrit"].outlineColumnOrder, ["title", "status"]);
});

test("security & failure guards: corrupted ZIP, invalid manifest, prototype pollution, zip-slip, case collision, 1 GiB limit, destination collision, interrupted write, and aborted settings save", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  v.addFolder("Existant");
  const settings = { projectFolder: "", projects: [], orders: {}, folderPositions: {}, folderGoals: {}, projectMeta: {} };

  // 1. Corrupted ZIP
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(new Uint8Array([1, 2, 3, 4]).buffer),
    (err) => err.name === "BackupRestoreError" && err.code === "corrupt-archive",
  );

  // 2. Zip-slip traversal
  const slipZip = new JSZip();
  slipZip.file("Projet/../evasion.md", "boom");
  const slipBytes = await slipZip.generateAsync({ type: "arraybuffer" });
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(slipBytes),
    (err) => err.name === "BackupRestoreError" && err.code === "invalid-path",
  );

  // 3. Invalid manifest / prototype pollution
  const badManifestZip = new JSZip();
  badManifestZip.file("Projet/Manuscrit/A.md", "hi");
  badManifestZip.file("feuillets-backup-manifest.json", '{"backup":{"version":1,"sourceProjectRoot":"Projet"},"format":"feuil","version":1,"__proto__":{"polluted":true}}');
  const badManifestBytes = await badManifestZip.generateAsync({ type: "arraybuffer" });
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(badManifestBytes),
    (err) => err.name === "BackupRestoreError" && err.code === "invalid-manifest",
  );

  // 4. Case-insensitive collision inside ZIP
  const caseZip = new JSZip();
  caseZip.file("Projet/Manuscrit/Scene.md", "a");
  caseZip.file("Projet/Manuscrit/scene.md", "b");
  const caseBytes = await caseZip.generateAsync({ type: "arraybuffer" });
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(caseBytes),
    (err) => err.name === "BackupRestoreError" && err.code === "case-collision",
  );

  // 5. Explicit 1 GiB restore limit error (configurable maxDecompressedBytes for fast test)
  const validZip = new JSZip();
  validZip.file("Projet/Manuscrit/A.md", "0123456789ABCDEF");
  const validBytes = await validZip.generateAsync({ type: "arraybuffer" });
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(validBytes, { maxDecompressedBytes: 8 }),
    (err) => err.name === "BackupRestoreError" && err.code === "archive-too-large",
  );

  // 6. Destination collision (exact AND case-insensitive) — never overwrites
  await assert.rejects(
    () => restoreModule.restoreProjectFromBackup(v.app, settings, validBytes, "Existant", {
      persistSettings: async () => ({ status: "saved" }),
    }),
    (err) => err.name === "BackupRestoreError" && err.code === "destination-exists",
  );
  await assert.rejects(
    () => restoreModule.restoreProjectFromBackup(v.app, settings, validBytes, "existant", {
      persistSettings: async () => ({ status: "saved" }),
    }),
    (err) => err.name === "BackupRestoreError" && err.code === "destination-exists",
  );

  // 7. Interrupted write rolls back created folder cleanly and leaves settings untouched
  v.setFailWriteMatch((p) => p.endsWith("A.md"));
  await assert.rejects(
    () => restoreModule.restoreProjectFromBackup(v.app, settings, validBytes, "Interrompu", {
      persistSettings: async () => ({ status: "saved" }),
    }),
  );
  v.setFailWriteMatch(null);
  assert.equal(v.byPath.has("Interrompu"), false, "interrupted restore must clean up partial destination folder");
  assert.equal(settings.projects.length, 0);

  // 8. Aborted settings persistence (Chantier 1) rolls back disk & memory settings cleanly
  await assert.rejects(
    () => restoreModule.restoreProjectFromBackup(v.app, settings, validBytes, "PersistanceRefusee", {
      persistSettings: async () => ({ status: "aborted", reason: "conflict" }),
    }),
    (err) => err.name === "BackupRestoreError" && err.code === "settings-save-failed",
  );
  assert.equal(v.byPath.has("PersistanceRefusee"), false, "aborted settings persistence must roll back restored folder");
  assert.equal(settings.projects.length, 0);
  assert.equal(Object.keys(settings.projectMeta).length, 0);
});

test("adopted project restore distinguishes projectRoot === manuscriptRoot, warns on missing external research, preserves code spans, and order change updates backup fingerprint", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  const adopted = v.addFolder("EssaiLibre");
  v.addFile(
    "EssaiLibre/B.md",
    "---\ntitle: B\n---\nLien encodé [A](EssaiLibre/A%201.md) et exemple code `[[EssaiLibre/A 1]]`.\n\n```\n[[EssaiLibre/A 1]]\n```\n",
  );
  v.addFile("EssaiLibre/A 1.md", "---\ntitle: A 1\n---\nContenu A.\n");
  const extDir = v.addFolder("SourcesExternes");
  v.addFile("SourcesExternes/Doc.md", "Externe");

  const settings = {
    projectFolder: "EssaiLibre",
    projects: ["EssaiLibre"],
    level1Role: "chapitres",
    chapterNumbering: "continu",
    sceneNumbering: "aucune",
    autoRename: false,
    renamePrefix: "Chapitre",
    separator: "",
    orders: { EssaiLibre: ["B.md", "A 1.md"] },
    folderPositions: {},
    folderGoals: {},
    projectMeta: {
      EssaiLibre: {
        name: "Essai Libre",
        type: "nonfiction",
        researchFolderLinks: { EssaiLibre: "SourcesExternes" },
      },
    },
  };

  // Order change MUST change fingerprint (zero binary reads)
  const fp1 = backupModule.computeProjectBackupFingerprint(v.app, adopted, settings);
  settings.orders.EssaiLibre = ["A 1.md", "B.md"];
  const fp2 = backupModule.computeProjectBackupFingerprint(v.app, adopted, settings);
  assert.notEqual(fp1, fp2, "changing settings.orders must update backup fingerprint");
  settings.orders.EssaiLibre = ["B.md", "A 1.md"];

  const archivePath = await backupModule.createProjectBackup(v.app, adopted, settings, { createdByVersion: "4.6.2" });
  const archiveBytes = await v.app.vault.readBinary(v.byPath.get(archivePath));

  // Remove external research folder before restore to verify honest warning
  await v.app.fileManager.trashFile(extDir);

  const result = await restoreModule.restoreProjectFromBackup(v.app, settings, archiveBytes, "EssaiLibre (Restauré)", {
    persistSettings: async () => ({ status: "saved" }),
  });

  assert.equal(result.kind, "complete");
  assert.equal(result.projectRootPath, "EssaiLibre (Restauré)");
  assert.equal(result.manuscriptRootPath, "EssaiLibre (Restauré)");
  assert.deepEqual(settings.orders["EssaiLibre (Restauré)"], ["B.md", "A 1.md"]);
  assert.equal(result.referencedExternalResearch.length, 1);
  assert.equal(result.referencedExternalResearch[0].existsInVault, false);
  assert.equal(result.warnings.length, 1, "missing referenced external research folder must emit a clear warning");

  const restoredB = await v.app.vault.read(v.byPath.get("EssaiLibre (Restauré)/B.md"));
  assert.ok(restoredB.includes("[A](EssaiLibre%20(Restaur%C3%A9)/A%201.md)"));
  assert.ok(restoredB.includes("`[[EssaiLibre/A 1]]`"), "inline code span must not be rewritten");
  assert.ok(restoredB.includes("```\n[[EssaiLibre/A 1]]\n```"), "fenced code block must not be rewritten");
});

test("nested project backup (inside parent vault folders) restores cleanly for both modern and legacy archives while rejecting stray files in ancestor folders", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  const nestedMan = v.addFolder("MesProjets/2026/RomanImbrique/Manuscrit");
  v.addFile("MesProjets/2026/RomanImbrique/Manuscrit/Chapitre 1/Scene.md", "---\ntitle: Scene\norder: 1\n---\nTexte imbriqué.\n");

  const settings = {
    projectFolder: "MesProjets/2026/RomanImbrique/Manuscrit",
    projects: ["MesProjets/2026/RomanImbrique/Manuscrit"],
    level1Role: "chapitres",
    chapterNumbering: "continu",
    sceneNumbering: "aucune",
    autoRename: false,
    renamePrefix: "Chapitre",
    separator: "",
    orders: { "MesProjets/2026/RomanImbrique/Manuscrit": ["Chapitre 1"] },
    folderPositions: {},
    folderGoals: {},
    projectMeta: { "MesProjets/2026/RomanImbrique/Manuscrit": { name: "Roman Imbriqué", type: "fiction" } },
  };

  // Modern nested backup
  const archivePath = await backupModule.createProjectBackup(v.app, nestedMan, settings, { createdByVersion: "4.6.2" });
  const archiveBytes = await v.app.vault.readBinary(v.byPath.get(archivePath));
  const inspection = await restoreModule.inspectProjectBackupArchive(archiveBytes);
  assert.equal(inspection.kind, "complete");
  assert.equal(inspection.sourceProjectRoot, "MesProjets/2026/RomanImbrique");

  const res = await restoreModule.restoreProjectFromBackup(
    v.app,
    settings,
    archiveBytes,
    "MesProjets/2026/RomanImbrique (Restauré)",
    { persistSettings: async () => ({ status: "saved" }) },
  );
  assert.equal(res.projectRootPath, "MesProjets/2026/RomanImbrique (Restauré)");
  assert.equal(res.manuscriptRootPath, "MesProjets/2026/RomanImbrique (Restauré)/Manuscrit");
  assert.ok(v.byPath.get("MesProjets/2026/RomanImbrique (Restauré)/Manuscrit/Chapitre 1/Scene.md") instanceof TFile);

  // Legacy nested backup (single adopted nested folder)
  const legacyNestedZip = new JSZip();
  legacyNestedZip.file("Documents/Article/Texte.md", "Contenu article");
  const legacyNestedBytes = await legacyNestedZip.generateAsync({ type: "arraybuffer" });
  const legacyInsp = await restoreModule.inspectProjectBackupArchive(legacyNestedBytes);
  assert.equal(legacyInsp.kind, "legacy");
  assert.equal(legacyInsp.sourceProjectRoot, "Documents/Article");
  assert.equal(legacyInsp.rootKind, "adopted");

  // Legacy single-chapter structured backup (all files nested under `<Project>/Manuscrit/Chapitre 1/`)
  const legacySingleChapZip = new JSZip();
  legacySingleChapZip.file("AncienLive/Manuscrit/Chapitre 1/Note.md", "Contenu");
  const legacySingleChapBytes = await legacySingleChapZip.generateAsync({ type: "arraybuffer" });
  const legacySingleChapInsp = await restoreModule.inspectProjectBackupArchive(legacySingleChapBytes);
  assert.equal(legacySingleChapInsp.kind, "legacy");
  assert.equal(legacySingleChapInsp.sourceProjectRoot, "AncienLive");
  assert.equal(legacySingleChapInsp.rootKind, "structured");
  assert.equal(legacySingleChapInsp.manuscriptRelativePath, "Manuscrit");

  // Stray FILE in ancestor folder MUST still be rejected!
  const strayZip = await JSZip.loadAsync(archiveBytes);
  strayZip.file("MesProjets/stray.md", "escaped");
  const strayBytes = await strayZip.generateAsync({ type: "arraybuffer" });
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(strayBytes),
    (err) => err.name === "BackupRestoreError" && err.code === "invalid-path",
  );
});

test("altered byte in archived Markdown fails CRC32 integrity check after size limits and never materializes", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  const settings = { projectFolder: "", projects: [], orders: {}, folderPositions: {}, folderGoals: {}, projectMeta: {} };

  // Build an uncompressed (STORE) ZIP so flipping one payload byte leaves ZIP framing valid
  // while invalidating the entry's CRC32 checksum.
  const marker = "CONTENU_UNIQUE_INTEGRITE_CRC32";
  const zip = new JSZip();
  zip.file("RomanCrc/Manuscrit/Scene.md", `---\ntitle: Scene\n---\n${marker}\n`, { compression: "STORE" });
  const rawBytes = await zip.generateAsync({ type: "uint8array", compression: "STORE" });

  // Flip a single byte inside the stored Markdown payload
  const markerBytes = new TextEncoder().encode(marker);
  let pos = -1;
  for (let i = 0; i <= rawBytes.length - markerBytes.length; i += 1) {
    let match = true;
    for (let j = 0; j < markerBytes.length; j += 1) {
      if (rawBytes[i + j] !== markerBytes[j]) { match = false; break; }
    }
    if (match) { pos = i; break; }
  }
  assert.ok(pos >= 0, "marker must be found in stored ZIP payload");
  const corrupted = new Uint8Array(rawBytes);
  corrupted[pos] ^= 0x01;

  // Size limit check MUST still run BEFORE CRC32 verification
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(corrupted, { maxDecompressedBytes: 8 }),
    (err) => err.name === "BackupRestoreError" && err.code === "archive-too-large",
  );

  // Within size limits, both inspect and restore MUST reject the corrupted CRC32 entry
  await assert.rejects(
    () => restoreModule.inspectProjectBackupArchive(corrupted),
    (err) => err.name === "BackupRestoreError" && err.code === "corrupt-archive",
  );
  await assert.rejects(
    () => restoreModule.restoreProjectFromBackup(v.app, settings, corrupted, "RomanCrc (Restauré)", {
      persistSettings: async () => ({ status: "saved" }),
    }),
    (err) => err.name === "BackupRestoreError" && err.code === "corrupt-archive",
  );
  assert.equal(v.byPath.has("RomanCrc (Restauré)"), false, "corrupted archive must never materialize any folder");
});

test("settings rollback undoes only restore mutations, preserving pre-existing destination keys and concurrent edits to other projects", async () => {
  const restoreModule = await import("../src/services/backup-restore.js");
  const v = createRestoreVault();
  const { manuscript, settings } = buildComplexProjectFixture(v);

  // Add an editorial packet & document to Roman so the backup manifest includes editorial settings
  settings.editorialDocuments = {
    "Roman/Manuscrit/Prologue.md": { automaticTitle: true },
    "CibleRollback/Manuscrit/AncienDoc.md": { automaticTitle: false },
  };
  const otherPacket = {
    name: "Dossier Autre",
    projectRoot: "AutreProjet",
    sources: ["AutreProjet/Manuscrit/Note.md"],
    format: "pdf",
    manuscript: "full",
    manuscriptDocx: false,
    identity: true,
  };
  const preDestPacket = {
    name: "Dossier PreExistant",
    projectRoot: "CibleRollback",
    sources: ["CibleRollback/Manuscrit/AncienDoc.md"],
    format: "pdf",
    manuscript: "none",
    manuscriptDocx: false,
    identity: false,
  };
  const romanPacket = {
    name: "Dossier Roman",
    projectRoot: "Roman",
    sources: ["Roman/Manuscrit/Prologue.md"],
    format: "pdf",
    manuscript: "full",
    manuscriptDocx: false,
    identity: true,
  };
  settings.editorialPackets = [otherPacket, preDestPacket, romanPacket];

  // Pre-existing orphaned keys under the future destination path (e.g. from an earlier removed folder)
  settings.orders["CibleRollback/Manuscrit"] = ["AncienOrdre.md"];
  settings.folderPositions["CibleRollback/Manuscrit/AncienDossier"] = 9;
  settings.folderGoals["CibleRollback/Manuscrit/AncienDossier"] = 4200;

  const archivePath = await backupModule.createProjectBackup(v.app, manuscript, settings, {
    createdByVersion: "4.6.2",
  });
  const archiveBytes = await v.app.vault.readBinary(v.byPath.get(archivePath));

  const concurrentPacket = {
    name: "Dossier Concurrent",
    projectRoot: "ProjetConcurrent",
    sources: ["ProjetConcurrent/Manuscrit/X.md"],
    format: "docx",
    manuscript: "full",
    manuscriptDocx: true,
    identity: true,
  };

  await assert.rejects(
    () => restoreModule.restoreProjectFromBackup(v.app, settings, archiveBytes, "CibleRollback", {
      persistSettings: async () => {
        // Simulate concurrent edits to unrelated projects while persistSettings is awaiting!
        settings.projects.push("ProjetConcurrent/Manuscrit");
        settings.orders["ProjetConcurrent/Manuscrit"] = ["X.md"];
        settings.editorialPackets.push(concurrentPacket);
        return { status: "aborted", reason: "conflict" };
      },
    }),
    (err) => err.name === "BackupRestoreError" && err.code === "settings-save-failed",
  );

  // Restored destination folder rolled back
  assert.equal(v.byPath.has("CibleRollback"), false);

  // Concurrent edits to other projects MUST be preserved!
  assert.ok(settings.projects.includes("ProjetConcurrent/Manuscrit"), "concurrently added project must be preserved");
  assert.equal(settings.projects.includes("CibleRollback/Manuscrit"), false, "restored project entry must be rolled back");
  assert.deepEqual(settings.orders["ProjetConcurrent/Manuscrit"], ["X.md"]);
  assert.ok(settings.editorialPackets.includes(otherPacket), "other project's editorial packet must be preserved");
  assert.ok(settings.editorialPackets.includes(concurrentPacket), "concurrently added editorial packet must be preserved");

  // Pre-existing keys under destination MUST be preserved rather than wiped!
  assert.deepEqual(settings.orders["CibleRollback/Manuscrit"], ["AncienOrdre.md"], "pre-existing orders key under destination must be restored");
  assert.equal(settings.folderPositions["CibleRollback/Manuscrit/AncienDossier"], 9, "pre-existing folderPositions key must be restored");
  assert.equal(settings.folderGoals["CibleRollback/Manuscrit/AncienDossier"], 4200, "pre-existing folderGoals key must be restored");
  assert.deepEqual(settings.editorialDocuments["CibleRollback/Manuscrit/AncienDoc.md"], { automaticTitle: false }, "pre-existing editorialDocuments key must be restored");
  assert.equal(settings.editorialDocuments["CibleRollback/Manuscrit/Prologue.md"], undefined, "newly added editorialDocuments key must be removed");
  assert.ok(
    settings.editorialPackets.some((p) => p.name === "Dossier PreExistant" && p.projectRoot === "CibleRollback"),
    "pre-existing editorial packet under destination must be restored",
  );
  assert.equal(
    settings.editorialPackets.some((p) => p.name === "Dossier Roman" && p.projectRoot === "CibleRollback"),
    false,
    "editorial packet added by the aborted restore must be removed",
  );
});
