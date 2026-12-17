import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { acceptExportDestination } from "./helpers/export-interactions.js";
import { PreviewView } from "../src/views/preview-view.js";
import { prepareNativeExport } from "../src/services/compile-export.js";
import {
  rememberExportDerivation,
  resolveEditorialRootForScope,
  resolvePublicationSelection,
  runExportWorkflow,
} from "../src/services/export-workflow.js";
import {
  createFileScope,
  createFolderScope,
  createProjectScope,
  createSelectionScope,
} from "../src/services/compile-scope.js";
import { contentVariantsFilePath } from "../src/services/content-variants.js";
import { contentExtractionsFilePath } from "../src/services/content-extractions.js";
import { contentCollectionsFilePath } from "../src/services/content-collections.js";
import { registerOuvrage } from "../src/services/editorial-roots.js";

function buildParityFixture() {
  const project = new TFolder("Projet");
  const root = new TFolder("Projet/Manuscrit");
  const chapter1 = new TFolder("Projet/Manuscrit/Chapitre 1");
  const scene1 = new TFile(
    "Projet/Manuscrit/Chapitre 1/Scène 1.md",
    "---\ntitle: Scène 1\ncompile: true\n---\n# Section A\n\n> [!definition]\n> Définition racine.\n\n> [!preuve]\n> Preuve racine.\n\n> [!questions]\n> Question racine.\n",
  );
  const scene2 = new TFile(
    "Projet/Manuscrit/Chapitre 1/Scène 2.md",
    "---\ntitle: Scène 2\ncompile: true\n---\n# Section B\n\n> [!source]\n> Source racine.\n",
  );
  const ouvrage = new TFolder("Projet/Manuscrit/Tome 1");
  const ouvrageChapter = new TFolder("Projet/Manuscrit/Tome 1/Chapitre 1");
  const ouvrageScene = new TFile(
    "Projet/Manuscrit/Tome 1/Chapitre 1/Scène O1.md",
    "---\ntitle: Scène O1\ncompile: true\n---\n# Chapitre Tome 1\n\n> [!definition]\n> Définition tome 1.\n\n> [!preuve]\n> Preuve tome 1.\n\n> [!source]\n> Source tome 1.\n",
  );

  project.children = [root];
  root.parent = project;
  root.children = [chapter1, ouvrage];
  chapter1.parent = root;
  chapter1.children = [scene1, scene2];
  scene1.parent = chapter1;
  scene2.parent = chapter1;
  ouvrage.parent = root;
  ouvrage.children = [ouvrageChapter];
  ouvrageChapter.parent = ouvrage;
  ouvrageChapter.children = [ouvrageScene];
  ouvrageScene.parent = ouvrageChapter;

  const { vault, fileManager } = createFakeVault([project, root, chapter1, scene1, scene2, ouvrage, ouvrageChapter, ouvrageScene]);
  vault.cachedRead = vault.read;
  const frontmatter = new Map([
    [scene1.path, { title: "Scène 1", compile: true }],
    [scene2.path, { title: "Scène 2", compile: true }],
    [ouvrageScene.path, { title: "Scène O1", compile: true }],
  ]);

  const app = {
    vault,
    fileManager,
    workspace: { getActiveFile: () => scene1 },
    metadataCache: { getFileCache: (file) => ({ frontmatter: frontmatter.get(file.path) || {} }) },
  };
  const settings = {
    projectFolder: root.path,
    level1Role: "chapitres",
    orders: {
      [root.path]: [chapter1.name, ouvrage.name],
      [chapter1.path]: [scene1.name, scene2.name],
      [ouvrage.path]: [ouvrageChapter.name],
      [ouvrageChapter.path]: [ouvrageScene.name],
    },
    compileFileName: "Manuscrit.md",
    insertFolderTitles: false,
    insertTitles: true,
    insertSceneTitles: false,
    separator: "\n\n",
    activePreset: -1,
    compilePresets: [],
    exportFrenchTypography: false,
    exportTemplate: "classique",
    projectMeta: {},
    manuscriptTitle: "Projet",
    manuscriptAuthor: "",
  };
  registerOuvrage(settings, root, ouvrage);

  const plugin = {
    exportInteractions: acceptExportDestination,
    settings,
    activeExportScope: null,
    activeExportDerivation: null,
    getProjectFolder: () => root,
    saveSettings: async () => {},
  };

  return { app, settings, plugin, root, chapter1, scene1, scene2, ouvrage, ouvrageChapter, ouvrageScene };
}

function createPreviewProbe(app, plugin) {
  const leaf = { app, containerEl: null };
  const view = new PreviewView(leaf, plugin);
  const messages = [];
  view.showMessage = (cls, text) => { messages.push({ cls, text }); };
  return { view, messages };
}

test("Preview ↔ Export parity across project, folder, file, selection, and nested ouvrage scopes", async () => {
  const { app, settings, plugin, root, chapter1, scene1, scene2, ouvrage, ouvrageScene } = buildParityFixture();

  // Root stores: variant excluding "preuve", extraction on "questions", collection on "definition"
  await app.vault.create(
    contentVariantsFilePath(app, settings, root),
    JSON.stringify({
      version: 1,
      selectedVariantId: "var-root",
      variants: [{ id: "var-root", name: "Sans preuves", excludedRoles: ["preuve"], questionAnswerSpace: "keep" }],
    }),
  );
  await app.vault.create(
    contentExtractionsFilePath(app, settings, root),
    JSON.stringify({
      version: 1,
      extractions: [{ id: "ext-root", name: "Questions", triggerRoles: ["questions"] }],
    }),
  );
  await app.vault.create(
    contentCollectionsFilePath(app, settings, root),
    JSON.stringify({
      version: 1,
      collections: [{ id: "col-root", name: "Définitions", roles: ["definition"] }],
    }),
  );

  // Nested ouvrage stores: its OWN variant & collection
  await app.vault.create(
    contentVariantsFilePath(app, settings, ouvrage),
    JSON.stringify({
      version: 1,
      selectedVariantId: "var-ouvrage",
      variants: [{ id: "var-ouvrage", name: "Sans définitions", excludedRoles: ["definition"], questionAnswerSpace: "keep" }],
    }),
  );
  await app.vault.create(
    contentCollectionsFilePath(app, settings, ouvrage),
    JSON.stringify({
      version: 1,
      collections: [{ id: "col-ouvrage", name: "Sources tome 1", roles: ["source"] }],
    }),
  );

  const rootScopes = [
    createProjectScope(root.path),
    createFolderScope(root.path, chapter1.path),
    createFileScope(root.path, scene1.path),
    createSelectionScope(root.path, [scene1.path, scene2.path]),
  ];

  // 1. Extraction parity on all root scopes
  rememberExportDerivation(plugin, { kind: "extraction", id: "ext-root" }, root.path);
  for (const scope of rootScopes) {
    const { view, messages } = createPreviewProbe(app, plugin);
    const source = await view.collectSource(view.refreshGeneration, scope);
    assert.ok(source, `Preview source must resolve for scope ${scope.type}`);
    assert.equal(messages.length, 0);
    const pub = await resolvePublicationSelection(app, plugin, resolveEditorialRootForScope(app, plugin, scope));
    assert.equal(pub.ok, true);
    const exported = await prepareNativeExport(app, settings, root, null, scope, pub.contentExtraction, pub.contentCollection);
    assert.ok(exported);
    assert.equal(source.markdown, exported.ctx.markdown, `Preview and export markdown must match for extraction on ${scope.type}`);
    assert.equal(source.contentVariant?.id, exported.ctx.contentVariant?.id, `Variant must match on ${scope.type}`);
    assert.match(source.markdown, /Question racine/);
    assert.doesNotMatch(source.markdown, /Source racine/);
    assert.equal(source.fullPageCover, undefined, "Full page cover is suppressed during extraction");
    assert.equal(exported.ctx.fullPageCover, undefined);
  }

  // 2. Collection parity on all root scopes
  rememberExportDerivation(plugin, { kind: "collection", id: "col-root" }, root.path);
  for (const scope of rootScopes) {
    const { view, messages } = createPreviewProbe(app, plugin);
    const source = await view.collectSource(view.refreshGeneration, scope);
    assert.ok(source);
    assert.equal(messages.length, 0);
    const pub = await resolvePublicationSelection(app, plugin, resolveEditorialRootForScope(app, plugin, scope));
    assert.equal(pub.ok, true);
    const exported = await prepareNativeExport(app, settings, root, null, scope, pub.contentExtraction, pub.contentCollection);
    assert.equal(source.markdown, exported.ctx.markdown, `Preview and export markdown must match for collection on ${scope.type}`);
    assert.equal(source.contentVariant?.id, "var-root");
    assert.equal(exported.ctx.contentVariant?.id, "var-root");
    assert.match(source.markdown, /Définition racine/);
    assert.doesNotMatch(source.markdown, /Preuve racine/);
  }

  // 3. Nested ouvrage parity (project scope + file scope inside nested ouvrage)
  rememberExportDerivation(plugin, { kind: "collection", id: "col-ouvrage" }, ouvrage.path);
  for (const scope of [createProjectScope(ouvrage.path), createFileScope(ouvrage.path, ouvrageScene.path)]) {
    const { view, messages } = createPreviewProbe(app, plugin);
    const source = await view.collectSource(view.refreshGeneration, scope);
    assert.ok(source, `Preview must resolve nested ouvrage scope ${scope.type}`);
    assert.equal(messages.length, 0);
    const pub = await resolvePublicationSelection(app, plugin, resolveEditorialRootForScope(app, plugin, scope));
    assert.equal(pub.ok, true);
    const exported = await prepareNativeExport(app, settings, root, null, scope, pub.contentExtraction, pub.contentCollection);
    assert.equal(source.markdown, exported.ctx.markdown, `Nested ouvrage Preview and Export must match for ${scope.type}`);
    assert.equal(source.contentVariant?.id, "var-ouvrage", "Nested ouvrage must use its own variant");
    assert.equal(exported.ctx.contentVariant?.id, "var-ouvrage", "Nested ouvrage export must use its own variant");
    assert.match(source.markdown, /Source tome 1/);
    assert.doesNotMatch(source.markdown, /Preuve tome 1/);
  }
});

test("Corrupted or unavailable publication config NEVER silently falls back to full document in Preview or Export", async () => {
  const { app, settings, plugin, root } = buildParityFixture();
  const scope = createProjectScope(root.path);

  // Case 1: Corrupted content-variants.json
  const varPath = contentVariantsFilePath(app, settings, root);
  await app.vault.create(varPath, "{ corrupted");
  const probe1 = createPreviewProbe(app, plugin);
  assert.equal(await probe1.view.collectSource(probe1.view.refreshGeneration, scope), null);
  assert.equal(probe1.messages[0]?.cls, "feuillets-preview-error");
  assert.equal(await runExportWorkflow(app, plugin, scope, "md", "ShouldAbort"), undefined);

  // Repair variants file
  await app.vault.modify(app.vault.getAbstractFileByPath(varPath), JSON.stringify({ version: 1, selectedVariantId: null, variants: [] }));

  // Case 2: Active extraction ID unavailable (missing from store)
  rememberExportDerivation(plugin, { kind: "extraction", id: "missing-ext" }, root.path);
  const probe2 = createPreviewProbe(app, plugin);
  assert.equal(await probe2.view.collectSource(probe2.view.refreshGeneration, scope), null);
  assert.equal(probe2.messages[0]?.cls, "feuillets-preview-error");
  assert.equal(await runExportWorkflow(app, plugin, scope, "md", "ShouldAbortExt"), undefined);

  // Case 3: Active collection store corrupted
  await app.vault.create(contentCollectionsFilePath(app, settings, root), "{ corrupted");
  rememberExportDerivation(plugin, { kind: "collection", id: "missing-col" }, root.path);
  const probe3 = createPreviewProbe(app, plugin);
  assert.equal(await probe3.view.collectSource(probe3.view.refreshGeneration, scope), null);
  assert.equal(probe3.messages[0]?.cls, "feuillets-preview-error");
  assert.equal(await runExportWorkflow(app, plugin, scope, "md", "ShouldAbortCol"), undefined);
});
