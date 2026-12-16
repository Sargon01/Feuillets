import { acceptExportDestination } from "./helpers/export-interactions.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Menu, TFile, TFolder } from "obsidian";
import { ExportPanel } from "../src/ui/export-panel.js";
import { createFakeVault } from "./helpers/fake-vault.js";
import { t } from "../src/i18n/index.js";
import { contentExtractionsFilePath } from "../src/services/content-extractions.js";
import { contentCollectionsFilePath } from "../src/services/content-collections.js";
import { currentExportDerivation, rememberExportDerivation, rememberExportScope } from "../src/services/export-workflow.js";
import { createFileScope, createFolderScope, createProjectScope } from "../src/services/compile-scope.js";

/* Même petit DOM factice que test/preview-view.test.js (convention du
 * dépôt : dupliqué, pas partagé), réduit à ce qu'ExportPanel utilise
 * réellement — pas de scroll, pas de rect, pas d'iframe. */
class FakeElement {
  constructor(tagName, text = "") {
    this.tagName = tagName.toUpperCase();
    this._text = text;
    this.children = [];
    this.parentNode = null;
    this.classes = new Set();
    this._attributes = new Map();
    this._eventListeners = new Map();
  }
  addEventListener(type, listener) {
    if (!this._eventListeners.has(type)) this._eventListeners.set(type, []);
    this._eventListeners.get(type).push(listener);
  }
  dispatch(type, event) {
    const list = this._eventListeners.get(type);
    if (list) [...list].forEach((fn) => fn(event || { target: this }));
  }
  click() { this.dispatch("click"); }
  focus() { FakeElement.activeElement = this; }
  toggleClass(cls, val) {
    if (val === undefined) { if (this.classes.has(cls)) this.classes.delete(cls); else this.classes.add(cls); }
    else if (val) this.classes.add(cls);
    else this.classes.delete(cls);
  }
  hasClass(cls) { return this.classes.has(cls); }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text; }
  set textContent(value) { this.children = []; this._text = value; }
  get className() { return [...this.classes].join(" "); }
  set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
  addClass(name) { this.classes.add(name); }
  setText(value) { this.textContent = value; }
  empty() { for (const child of [...this.children]) child.remove(); }
  setAttribute(name, value) { this._attributes.set(name, String(value)); }
  setAttr(name, value) { this.setAttribute(name, value); }
  getAttribute(name) { return this._attributes.get(name) ?? null; }
  createEl(tag, options = {}) {
    const child = new FakeElement(tag, options.text || "");
    if (options.cls) child.className = options.cls;
    if (options.value !== undefined) child.value = options.value;
    if (options.type !== undefined) child.type = options.type;
    if (options.attr) for (const [k, v] of Object.entries(options.attr)) child.setAttribute(k, v);
    return this.appendChild(child);
  }
  createDiv(options = {}) { return this.createEl("div", options); }
  createSpan(options = {}) { return this.createEl("span", options); }
  appendChild(child) { child.remove(); child.parentNode = this; this.children.push(child); return child; }
  remove() { if (this.parentNode) { const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); this.parentNode = null; } }
  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matches(child, selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
FakeElement.activeElement = null;

function matches(node, selector) {
  const attr = selector.match(/^\[([^=\]]+)="?([^"\]]*)"?\]$/);
  if (attr) return node.getAttribute(attr[1]) === attr[2];
  if (selector.startsWith(".")) return node.classes.has(selector.slice(1));
  return node.tagName === selector.toUpperCase();
}

function installDom() {
  const previous = { createEl: globalThis.createEl, createDiv: globalThis.createDiv, createSpan: globalThis.createSpan };
  globalThis.createEl = (tag, options = {}) => { const el = new FakeElement(tag, options.text || ""); if (options.cls) el.className = options.cls; return el; };
  globalThis.createDiv = (options = {}) => globalThis.createEl("div", options);
  globalThis.createSpan = (options = {}) => globalThis.createEl("span", options);
  return () => {
    globalThis.createEl = previous.createEl;
    globalThis.createDiv = previous.createDiv;
    globalThis.createSpan = previous.createSpan;
  };
}

/** Projet minimal, plugin minimal — juste assez pour que le panneau se
 * rende (currentExportScope, listExportTemplates, frontTitleCandidates). */
function buildFixture() {
  const project = new TFolder("Projet");
  const manuscript = new TFolder("Projet/Manuscrit");
  const scene = new TFile("Projet/Manuscrit/Scène 1.md", "---\ntitle: Départ\n---\nTexte A.");
  const secondScene = new TFile("Projet/Manuscrit/Scène 2.md", "---\ntitle: Arrivée\n---\nTexte B.");
  manuscript.children = [scene, secondScene];
  project.children = [manuscript];
  manuscript.parent = project;
  scene.parent = manuscript;
  secondScene.parent = manuscript;
  let activeFile = scene;
  const { vault, fileManager, files } = createFakeVault([project, manuscript, scene, secondScene]);
  vault.cachedRead = vault.read;
  vault.files = files;
  const frontmatter = new Map([
    [scene.path, { title: "Départ", compile: true }],
    [secondScene.path, { title: "Arrivée", compile: true }],
  ]);
  const app = {
    vault,
    fileManager,
    workspace: { getActiveFile: () => activeFile },
    metadataCache: { getFileCache: (f) => ({ frontmatter: frontmatter.get(f.path) || {} }) },
  };
  const settings = {
    projectFolder: manuscript.path,
    exportTemplate: "classique",
    exportFormat: "docx",
    compileFileName: "Manuscrit.md",
    activePreset: -1,
    compilePresets: [],
    collapsed: {},
    projectMeta: {},
    orders: {},
    folderPositions: {},
    folderGoals: {},
    manuscriptTitle: "",
    manuscriptAuthor: "",
  };
  const plugin = {
    exportInteractions: acceptExportDestination,
    settings,
    activeExportScope: null,
    getProjectFolder: () => app.vault.getAbstractFileByPath(manuscript.path),
    saveSettings: async () => {},
  };
  return { app, settings, plugin, manuscript, scene, secondScene, setActiveFile: (file) => { activeFile = file; } };
}

test("ExportPanel : se construit et se rend sans aucun callback — getScope et onPresentationChanged sont facultatifs", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();
    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();
    // Aucune exception : le panneau ne dépend plus d'aucun callback Preview.
    assert.ok(container.querySelector('[aria-label="Portée de l’export"]'));
  } finally {
    restore();
  }
});

test("ExportPanel : sans getScope, la portée vient de currentExportScope(plugin) — Projet par défaut", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript } = buildFixture();
    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();

    const label = container.querySelector('[aria-label="Portée de l’export"]');
    assert.equal(label.textContent, "Projet");
    assert.deepEqual(plugin.activeExportScope, { type: "project", projectRoot: manuscript.path });
  } finally {
    restore();
  }
});

async function writeDerivationStores(app, settings, extractions = [], collections = []) {
  await app.vault.create(contentExtractionsFilePath(app, settings), JSON.stringify({ version: 1, extractions }));
  await app.vault.create(contentCollectionsFilePath(app, settings), JSON.stringify({ version: 1, collections }));
}

test("ExportPanel : un seul sélecteur de dérivation regroupe extractions et collections", async () => {
  const restore = installDom();
  try {
    const { app, plugin, settings } = buildFixture();
    await writeDerivationStores(app, settings,
      [{ id: "same", name: "Glossaire", triggerRoles: ["definition"] }],
      [{ id: "other", name: "Glossaire", roles: ["source"] }]);
    const container = new FakeElement("div");
    await new ExportPanel(app, plugin, container).render();
    const derivation = container.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "extraction:same"));
    assert.ok(derivation);
    assert.equal(container.querySelectorAll("select").length, 2, "dérivation + format, jamais deux sélecteurs de dérivation");
    const values = derivation.querySelectorAll("option").map((option) => option.value);
    assert.deepEqual(values, ["full", "extraction:same", "collection:other"]);
  } finally {
    restore();
  }
});

test("ExportPanel : quickbar et panneau complet partagent la sélection discriminée", async () => {
  const restore = installDom();
  try {
    const { app, plugin, settings } = buildFixture();
    await writeDerivationStores(app, settings, [], [{ id: "collection-b", name: "B", roles: ["source"] }]);
    const panelContainer = new FakeElement("div");
    await new ExportPanel(app, plugin, panelContainer).render();
    const panelSelect = panelContainer.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "collection:collection-b"));
    panelSelect.value = "collection:collection-b";
    panelSelect.dispatch("change");
    assert.deepEqual(currentExportDerivation(plugin), { kind: "collection", id: "collection-b" });
    const quickbar = new FakeElement("div");
    new ExportPanel(app, plugin, quickbar).renderQuickBar(quickbar);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(quickbar.querySelectorAll("select").length, 0);
    assert.equal(quickbar.querySelector(".feuillets-edition-quickexport-content").getAttribute("aria-label"), "Collection : B");
    assert.deepEqual(currentExportDerivation(plugin), { kind: "collection", id: "collection-b" });
  } finally {
    restore();
  }
});

test("ExportPanel : store collections corrompu conserve la sélection active indisponible", async () => {
  const restore = installDom();
  try {
    const { app, plugin, settings } = buildFixture();
    await app.vault.create(contentCollectionsFilePath(app, settings), "{ invalide");
    plugin.activeExportDerivation = { projectRoot: "Projet/Manuscrit", selection: { kind: "collection", id: "gone" } };
    const container = new FakeElement("div");
    await new ExportPanel(app, plugin, container).render();
    const derivation = container.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "collection:gone"));
    assert.ok(derivation);
    assert.equal(derivation.value, "collection:gone");
    assert.equal(derivation.querySelectorAll("option").at(-1).textContent, "Collection : Collection indisponible");
  } finally {
    restore();
  }
});

async function derivationSelectFor(app, plugin, settings, extractions, collections) {
  await writeDerivationStores(app, settings, extractions, collections);
  const container = new FakeElement("div");
  await new ExportPanel(app, plugin, container).render();
  return container.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value !== "full"));
}

test("ExportPanel : aucune dérivation, extraction seule et collection seule exposent le bon sélecteur", async () => {
  const restore = installDom();
  try {
    const first = buildFixture();
    const empty = new FakeElement("div");
    await new ExportPanel(first.app, first.plugin, empty).render();
    assert.equal(empty.querySelectorAll("select").length, 1, "sans stores, seul le format est sélectionnable");

    const extraction = buildFixture();
    const extractionSelect = await derivationSelectFor(extraction.app, extraction.plugin, extraction.settings,
      [{ id: "questions", name: "Questions", triggerRoles: ["questions"] }], []);
    assert.deepEqual(extractionSelect.querySelectorAll("option").map((option) => option.value), ["full", "extraction:questions"]);

    const collection = buildFixture();
    const collectionSelect = await derivationSelectFor(collection.app, collection.plugin, collection.settings, [],
      [{ id: "sources", name: "Sources", roles: ["source"] }]);
    assert.deepEqual(collectionSelect.querySelectorAll("option").map((option) => option.value), ["full", "collection:sources"]);
  } finally {
    restore();
  }
});

test("ExportPanel : renommage et suppression d'une dérivation active suivent le store valide", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const collectionPath = contentCollectionsFilePath(fixture.app, fixture.settings);
    await fixture.app.vault.create(collectionPath, JSON.stringify({ version: 1, collections: [{ id: "sources", name: "Ancien", roles: ["source"] }] }));
    rememberExportDerivation(fixture.plugin, { kind: "collection", id: "sources" });
    const renamed = new FakeElement("div");
    await new ExportPanel(fixture.app, fixture.plugin, renamed).render();
    const renamedSelect = renamed.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "collection:sources"));
    assert.equal(renamedSelect.value, "collection:sources");
    assert.equal(renamedSelect.querySelectorAll("option").find((option) => option.value === "collection:sources").textContent, "Collection : Ancien");

    await fixture.app.vault.modify(fixture.app.vault.getAbstractFileByPath(collectionPath), JSON.stringify({ version: 1, collections: [{ id: "sources", name: "Nouveau", roles: ["source"] }] }));
    const updated = new FakeElement("div");
    await new ExportPanel(fixture.app, fixture.plugin, updated).render();
    const updatedSelect = updated.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "collection:sources"));
    assert.equal(updatedSelect.value, "collection:sources");
    assert.equal(updatedSelect.querySelectorAll("option").find((option) => option.value === "collection:sources").textContent, "Collection : Nouveau");

    await fixture.app.vault.delete(fixture.app.vault.getAbstractFileByPath(collectionPath));
    const deleted = new FakeElement("div");
    await new ExportPanel(fixture.app, fixture.plugin, deleted).render();
    assert.deepEqual(currentExportDerivation(fixture.plugin), { kind: "collection", id: "sources" });
    const unavailableSelect = deleted.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "collection:sources"));
    assert.ok(unavailableSelect, "une collection devenue indisponible reste visible sans repli silencieux");
    assert.equal(unavailableSelect.value, "collection:sources");
  } finally {
    restore();
  }
});

test("ExportPanel : suppressions et corruption d'un store n'effacent pas l'autre dérivation", async () => {
  const restore = installDom();
  try {
    const extraction = buildFixture();
    const extractionPath = contentExtractionsFilePath(extraction.app, extraction.settings);
    await extraction.app.vault.create(extractionPath, JSON.stringify({ version: 1, extractions: [{ id: "questions", name: "Questions", triggerRoles: ["questions"] }] }));
    rememberExportDerivation(extraction.plugin, { kind: "extraction", id: "questions" });
    await extraction.app.vault.delete(extraction.app.vault.getAbstractFileByPath(extractionPath));
    const extractionContainer = new FakeElement("div");
    await new ExportPanel(extraction.app, extraction.plugin, extractionContainer).render();
    assert.deepEqual(currentExportDerivation(extraction.plugin), { kind: "extraction", id: "questions" });

    const collection = buildFixture();
    await collection.app.vault.create(contentCollectionsFilePath(collection.app, collection.settings), JSON.stringify({ version: 1, collections: [{ id: "sources", name: "Sources", roles: ["source"] }] }));
    await collection.app.vault.create(contentExtractionsFilePath(collection.app, collection.settings), "{ invalide");
    const collectionContainer = new FakeElement("div");
    await new ExportPanel(collection.app, collection.plugin, collectionContainer).render();
    const derivation = collectionContainer.querySelectorAll("select").find((select) => select.querySelectorAll("option").some((option) => option.value === "collection:sources"));
    const values = derivation.querySelectorAll("option").map((option) => option.value);
    assert.deepEqual(values, ["full", "collection:sources"]);
  } finally {
    restore();
  }
});

test("ExportPanel : avec getScope, le libellé suit exactement le CompileScope fourni", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript } = buildFixture();
    const container = new FakeElement("div");
    const scope = { type: "folder", projectRoot: manuscript.path, path: `${manuscript.path}/Chapitre 1` };
    const panel = new ExportPanel(app, plugin, container, { getScope: () => scope });
    await panel.render();

    const label = container.querySelector('[aria-label="Portée de l’export"]');
    assert.equal(label.textContent, "Dossier");
  } finally {
    restore();
  }
});

test("ExportPanel : le bouton Exporter appelle le workflow commun, jamais un callback onExport", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();
    plugin.settings.exportFormat = "md";
    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();

    const launch = container.querySelectorAll("button").find((el) => el.textContent === "Exporter");
    assert.ok(launch, "le bouton Exporter doit exister");
    launch.click();
    // launchExport() est lancé en tir-et-oublie par le bouton (comme dans
    // l'Aperçu réel) : on laisse sa chaîne de promesses (compile → écriture)
    // se dérouler avant de vérifier le résultat.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Le workflow commun écrit réellement via compile() en Markdown — on
    // vérifie l'écriture plutôt qu'un espion sur une méthode PreviewView,
    // puisqu'aucune n'existe plus.
    const written = [...app.vault.files.values()].some((f) => f.path?.endsWith(".md") && f.path.includes("Sortie"));
    assert.ok(written, "l'export doit avoir réellement écrit un fichier compilé");
  } finally {
    restore();
  }
});

test("ExportPanel : onPresentationChanged est facultatif — changer de format sans callback ne lève pas", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();
    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();

    const format = container.querySelectorAll("select")[0];
    format.value = "pdf";
    await assert.doesNotReject(async () => { format.dispatch("change"); await Promise.resolve(); });
    assert.equal(plugin.settings.exportFormat, "pdf");
  } finally {
    restore();
  }
});

/* Dernier lot UX avant 2.5, §1 : le mode `embedded` a disparu — Édition
 * n'appelle plus jamais `.render()` sur ExportPanel, elle monte
 * `renderQuickBar()` à la place (voir edition-workspace-content.test.js).
 * ExportPanel n'a donc plus qu'un seul mode : le panneau repliable de
 * l'Aperçu, testé ci-dessous. */
test("ExportPanel : panneau Aperçu — Actualiser/fermer présents, replié par défaut", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();
    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();

    assert.equal(container.hasClass("is-hidden"), true, "replié par défaut, comme dans l'Aperçu");
    assert.ok(container.querySelector('[aria-label="Actualiser l’aperçu"]'), "bouton Actualiser présent");
    assert.ok(container.querySelector('[aria-label="Replier le panneau Export"]'), "bouton fermer présent");
    assert.ok(container.hasClass("feuillets-preview-export"));
  } finally {
    restore();
  }
});

test("ExportPanel : Gabarit n'existe plus dans le panneau (Phase 11 : déplacé dans Édition → Mise en page)", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();

    const previewContainer = new FakeElement("div");
    await new ExportPanel(app, plugin, previewContainer).render();
    assert.equal(previewContainer.querySelector('[aria-label="Gabarit d’export"]'), null);
    assert.equal(previewContainer.querySelectorAll("select").length, 1, "seul le select Format subsiste");
  } finally {
    restore();
  }
});

test("ExportPanel : Première page n'existe plus dans le panneau (Phase 3 : déplacée dans Édition → Composition de l'ouvrage)", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();

    const previewContainer = new FakeElement("div");
    await new ExportPanel(app, plugin, previewContainer).render();
    assert.equal(previewContainer.querySelectorAll(".feuillets-preview-export-summary").length, 0, "aucune sous-section repliable");
    assert.equal(previewContainer.querySelectorAll("details").length, 0);

    // Portée / Format / Nom / Exporter restent présents : le contenu appartient
    // désormais à Composition de l’ouvrage.
    assert.ok(previewContainer.querySelector('[aria-label="Portée de l’export"]'));
    assert.equal(previewContainer.querySelector('[aria-label="Choisir les éléments inclus"]'), null);
    assert.ok(previewContainer.querySelector('[aria-label="Format de sortie"]'));
    assert.equal(previewContainer.querySelector('[aria-label="Nom du fichier exporté"]'), null, "the shared save dialog owns naming");
    assert.ok(previewContainer.querySelectorAll("button").some((el) => el.textContent === "Exporter"));
  } finally {
    restore();
  }
});

test("ExportPanel : le bouton final Exporter garde la classe Preview", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();

    const previewContainer = new FakeElement("div");
    await new ExportPanel(app, plugin, previewContainer).render();
    assert.ok(previewContainer.querySelector(".feuillets-preview-export-launch"));
  } finally {
    restore();
  }
});

test("ExportPanel : « Éléments inclus » n’est jamais affiché", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();

    const previewContainer = new FakeElement("div");
    await new ExportPanel(app, plugin, previewContainer).render();
    assert.equal(previewContainer.querySelector('[aria-label="Choisir les éléments inclus"]'), null);
  } finally {
    restore();
  }
});

/* La barre d'export compacte d'Édition (renderQuickBar) est testée en
 * détail dans edition-workspace-content.test.js, montée dans son vrai
 * contexte d'hôte — ici, une vérification directe minimale : mêmes
 * méthodes réutilisées (resolveScope/exportFormat/launchExport), aucune
 * étiquette "Portée"/"Format", pas de champ nom de fichier. */
test("ExportPanel.renderQuickBar : portée + format + Exporter, sans étiquette ni champ nom de fichier", async () => {
  const restore = installDom();
  try {
    const { app, plugin } = buildFixture();
    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scope = bar.querySelector(".feuillets-edition-quickexport-scope");
    const content = bar.querySelector(".feuillets-edition-quickexport-content");
    const format = bar.querySelector(".feuillets-edition-quickexport-format");
    assert.ok(scope, "bouton de portée présent");
    assert.ok(content, "bouton de contenu présent");
    assert.ok(format, "bouton de format présent");
    assert.equal(bar.querySelectorAll("select").length, 0, "aucun select dans la quickbar");
    assert.equal(bar.querySelector(".feuillets-edition-quickexport-derivation-indicator"), null, "aucun indicateur si document complet");
    assert.equal(format.getAttribute("aria-label"), "Format : DOCX");
    assert.equal(scope.getAttribute("aria-label"), "Portée : Projet");
    assert.equal(content.getAttribute("aria-label"), "Contenu : Tout le document");
    assert.ok(bar.querySelectorAll("button").some((el) => el.textContent === t("project.compilation.exportBtn")));
    assert.equal(bar.querySelector('[aria-label="Nom du fichier exporté"]'), null, "pas de champ nom de fichier (§1)");
    assert.equal(bar.querySelectorAll("span").filter((el) => el.textContent === t("preview.export.scope")).length, 0, "aucune étiquette « Portée »");

    format.click();
    const epub = Menu.lastShown.items.find((item) => item.title === "EPUB");
    epub.callback();
    Menu.lastShown.hide();
    assert.equal(plugin.settings.exportFormat, "epub");
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : une portée file exporte le feuillet actif au clic", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript, scene, secondScene, setActiveFile, settings } = buildFixture();
    settings.exportFormat = "md";
    rememberExportScope(plugin, createFileScope(manuscript.path, scene.path));
    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);
    setActiveFile(secondScene);

    bar.querySelector(".feuillets-edition-quickexport-cta").click();
    await new Promise((resolve) => setTimeout(resolve, 100));

    const output = app.vault.getFiles().find((file) => file.path.includes("/_Feuillets/Sortie/") && file.extension === "md");
    assert.ok(output);
    assert.match(output.content, /Texte B/);
    assert.doesNotMatch(output.content, /Texte A/);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : un brouillon actif est exportable par portée file", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript, scene, setActiveFile, settings } = buildFixture();
    settings.exportFormat = "md";
    await app.vault.createFolder("Projet/_Feuillets");
    await app.vault.createFolder("Projet/_Feuillets/Drafts");
    const draft = await app.vault.create("Projet/_Feuillets/Drafts/Sans titre.md", "---\nstatus: Brouillon\n---\nTexte du brouillon.");
    rememberExportScope(plugin, createFileScope(manuscript.path, scene.path));
    setActiveFile(draft);
    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);

    bar.querySelector(".feuillets-edition-quickexport-cta").click();
    await new Promise((resolve) => setTimeout(resolve, 100));

    const output = app.vault.getFiles().find((file) => file.path.includes("/_Feuillets/Sortie/") && file.extension === "md");
    assert.ok(output);
    assert.match(output.content, /Texte du brouillon/);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : les trois menus restaurent le focus sur leur bouton sans rerender", async () => {
  const restore = installDom();
  try {
    const { app, plugin, settings } = buildFixture();
    await writeDerivationStores(app, settings,
      [{ id: "questions", name: "Questions", triggerRoles: ["questions"] }],
      [{ id: "sources", name: "Sources", roles: ["source"] }]);
    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);
    const scope = bar.querySelector(".feuillets-edition-quickexport-scope");
    const content = bar.querySelector(".feuillets-edition-quickexport-content");
    const format = bar.querySelector(".feuillets-edition-quickexport-format");

    scope.focus();
    scope.click();
    const scopeMenu = Menu.lastShown;
    scopeMenu.items.find((item) => item.title === "Projet").callback();
    scopeMenu.hide();
    assert.equal(FakeElement.activeElement, scope);

    await panel.showQuickContentMenu({ type: "click" }, content);
    const cancelledContentMenu = Menu.lastShown;
    cancelledContentMenu.hide();
    assert.equal(FakeElement.activeElement, content);
    assert.deepEqual(currentExportDerivation(plugin), { kind: "full" }, "fermer le menu ne change pas la dérivation");
    await panel.showQuickContentMenu({ type: "click" }, content);
    const contentMenu = Menu.lastShown;
    contentMenu.items.find((item) => item.title === "Sources").callback();
    contentMenu.hide();
    assert.equal(FakeElement.activeElement, content);
    assert.deepEqual(currentExportDerivation(plugin), { kind: "collection", id: "sources" });

    format.focus();
    format.click();
    const formatMenu = Menu.lastShown;
    formatMenu.items.find((item) => item.title === "PDF").callback();
    formatMenu.hide();
    assert.equal(FakeElement.activeElement, format);
    assert.equal(plugin.settings.exportFormat, "pdf");
    assert.equal(bar.querySelector(".feuillets-edition-quickexport-scope"), scope, "la quickbar n’a pas été reconstruite");
    assert.ok(bar.querySelector(".feuillets-edition-quickexport-cta"), "Exporter reste présent");
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : une collection active utilise un indicateur compact, sans select de dérivation", async () => {
  const restore = installDom();
  try {
    const { app, plugin, settings } = buildFixture();
    await writeDerivationStores(app, settings, [], [{ id: "sources", name: "Sources longues", roles: ["source"] }]);
    rememberExportDerivation(plugin, { kind: "collection", id: "sources" });
    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(bar.querySelectorAll("select").length, 0);
    const content = bar.querySelector(".feuillets-edition-quickexport-content");
    assert.ok(content);
    assert.equal(content.getAttribute("aria-label"), "Collection : Sources longues");
    assert.equal(content.hasClass("feuillets-mode-active"), true);
  } finally {
    restore();
  }
});

/* ===================== Portée de la barre d’export (Quickbar) ===================== */

test("ExportPanel.renderQuickBar : Continu sur dossier → menu exactement Projet/Dossier", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript } = buildFixture();
    const chapter = new TFolder("Projet/Manuscrit/Chapitre 1");
    chapter.parent = manuscript;
    chapter.children = [];
    app.vault.files.set(chapter.path, chapter);

    plugin.getCentralContinuView = () => ({
      compileScope: createFolderScope(manuscript.path, chapter.path),
    });

    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const titles = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titles, ["Projet", "Dossier"]);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : clic Dossier → portée exacte du dossier", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript } = buildFixture();
    const chapter = new TFolder("Projet/Manuscrit/Chapitre 1");
    chapter.parent = manuscript;
    chapter.children = [];
    app.vault.files.set(chapter.path, chapter);

    plugin.getCentralContinuView = () => ({
      compileScope: createFolderScope(manuscript.path, chapter.path),
    });

    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const dossierItem = Menu.lastShown.items.find((i) => i.title === "Dossier");
    assert.ok(dossierItem, "L’option Dossier doit être présente dans le menu");
    dossierItem.callback();

    assert.deepEqual(plugin.activeExportScope, {
      type: "folder",
      projectRoot: manuscript.path,
      path: chapter.path,
    });
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : export → contenu du dossier courant, pas d’un ancien fichier", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript, scene, setActiveFile, settings } = buildFixture();
    settings.exportFormat = "md";
    setActiveFile(scene); // Fichier actif obsolète contenant Texte A

    const chapter = new TFolder("Projet/Manuscrit/Chapitre 1");
    const chapterScene = new TFile("Projet/Manuscrit/Chapitre 1/Scène C.md", "---\ntitle: Scène C\ncompile: true\n---\nTexte du dossier courant.");
    chapter.children = [chapterScene];
    chapter.parent = manuscript;
    chapterScene.parent = chapter;
    manuscript.children.push(chapter);
    app.vault.files.set(chapter.path, chapter);
    app.vault.files.set(chapterScene.path, chapterScene);

    plugin.getCentralContinuView = () => ({
      compileScope: createFolderScope(manuscript.path, chapter.path),
    });
    rememberExportScope(plugin, createFolderScope(manuscript.path, chapter.path));

    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);

    bar.querySelector(".feuillets-edition-quickexport-cta").click();
    await new Promise((resolve) => setTimeout(resolve, 100));

    const output = app.vault.getFiles().find((file) => file.path.includes("/_Feuillets/Sortie/") && file.extension === "md");
    assert.ok(output, "Un fichier compilé doit être écrit");
    assert.match(output.content, /Texte du dossier courant/);
    assert.doesNotMatch(output.content, /Texte A/);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : Continu sur fichier → Projet/Dossier/Feuillet", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript } = buildFixture();
    const chapter = new TFolder("Projet/Manuscrit/Chapitre 1");
    const sceneInChapter = new TFile("Projet/Manuscrit/Chapitre 1/Scène 1.md", "Texte");
    chapter.children = [sceneInChapter];
    chapter.parent = manuscript;
    sceneInChapter.parent = chapter;
    app.vault.files.set(chapter.path, chapter);
    app.vault.files.set(sceneInChapter.path, sceneInChapter);

    plugin.getCentralContinuView = () => ({
      compileScope: createFileScope(manuscript.path, sceneInChapter.path),
    });

    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const titles = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titles, ["Projet", "Dossier", "Feuillet"]);

    // Au clic sur Dossier en contexte fichier : mémoriser son dossier parent
    const dossierItem = Menu.lastShown.items.find((i) => i.title === "Dossier");
    assert.ok(dossierItem);
    dossierItem.callback();
    assert.deepEqual(plugin.activeExportScope, {
      type: "folder",
      projectRoot: manuscript.path,
      path: chapter.path,
    });
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : contexte projet → Projet seulement", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript, setActiveFile } = buildFixture();
    setActiveFile(null);
    plugin.getCentralContinuView = () => null;

    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const titles = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titles, ["Projet"]);

    // Continu sur la racine du projet -> son chemin est exactement la racine -> Projet seulement
    plugin.getCentralContinuView = () => ({
      compileScope: createFolderScope(manuscript.path, manuscript.path),
    });
    scopeBtn.click();
    const titlesRoot = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titlesRoot, ["Projet"]);

    // Fichier actif à la racine du projet -> son dossier est la racine -> pas de Dossier séparé
    plugin.getCentralContinuView = () => null;
    const rootFile = new TFile("Projet/Manuscrit/Scène Racine.md", "Texte");
    rootFile.parent = manuscript;
    app.vault.files.set(rootFile.path, rootFile);
    setActiveFile(rootFile);
    scopeBtn.click();
    const titlesRootFile = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titlesRootFile, ["Projet", "Feuillet"]);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : fichier actif obsolète + Continu dossier → aucun Feuillet proposé", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript, scene, setActiveFile } = buildFixture();
    setActiveFile(scene); // Fichier actif obsolète présent

    const chapter = new TFolder("Projet/Manuscrit/Chapitre 1");
    chapter.parent = manuscript;
    chapter.children = [];
    app.vault.files.set(chapter.path, chapter);

    plugin.getCentralContinuView = () => ({
      compileScope: createFolderScope(manuscript.path, chapter.path),
    });

    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const titles = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titles, ["Projet", "Dossier"]);
    assert.equal(titles.includes("Feuillet"), false);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : si la cible attendue n’existe plus, annuler proprement", async () => {
  const restore = installDom();
  try {
    const { app, plugin, manuscript, settings } = buildFixture();
    settings.exportFormat = "md";
    const chapterPath = `${manuscript.path}/Chapitre Supprimé`;
    plugin.getCentralContinuView = () => ({
      compileScope: createFolderScope(manuscript.path, chapterPath),
    });
    rememberExportScope(plugin, createFolderScope(manuscript.path, chapterPath));

    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);

    await assert.doesNotReject(async () => {
      bar.querySelector(".feuillets-edition-quickexport-cta").click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const output = app.vault.getFiles().find((file) => file.path.includes("/_Feuillets/Sortie/") && file.extension === "md");
    assert.equal(output, undefined, "Aucun export ne doit être produit pour une cible manquante");
  } finally {
    restore();
  }
});

/* ===================== Phase 2 — garde CSS ===================== */

test("styles.css : la cause du CTA sur-appliqué (sélecteurs génériques [class*=\"export\"]) a disparu", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const css = readFileSync(join(process.cwd(), "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /button\[class\*="export"\]/);
  assert.doesNotMatch(css, /button:not\(\[class\*="export"\]\)/);
});

/* ===================== Lot 4 — Ouvrage dans la barre latérale ===================== */

function setupOuvrage(fixture) {
  const { app, plugin, manuscript, settings } = fixture;
  const nefes = new TFolder("Projet/Manuscrit/NEFES");
  nefes.parent = manuscript;
  const nefesScene = new TFile(
    "Projet/Manuscrit/NEFES/Scène 1.md",
    "---\ntitle: NEFES Scène 1\ncompile: true\n---\nTexte de NEFES."
  );
  nefesScene.parent = nefes;
  nefes.children = [nefesScene];
  manuscript.children.push(nefes);
  app.vault.files.set(nefes.path, nefes);
  app.vault.files.set(nefesScene.path, nefesScene);

  settings.projectMeta = {
    [manuscript.path]: {
      folderWorkspaces: {
        "NEFES": { version: 1, ouvrage: { version: 1 } },
      },
    },
  };

  plugin.isValidEditorialRootPath = (path) => {
    if (!path) return false;
    if (path === manuscript.path) return true;
    return path === nefes.path;
  };

  return { nefes, nefesScene };
}

test("ExportPanel.renderQuickBar : affiche Ouvrage quand le Continu central ou la portée active porte sur un ouvrage", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin } = fixture;
    const { nefes } = setupOuvrage(fixture);

    // Cas 1 : Continu central porte sur NEFES
    plugin.getCentralContinuView = () => ({
      compileScope: createProjectScope(nefes.path),
    });
    const bar1 = new FakeElement("div");
    new ExportPanel(app, plugin, bar1).renderQuickBar(bar1);
    const scopeBtn1 = bar1.querySelector(".feuillets-edition-quickexport-scope");
    assert.ok(scopeBtn1);
    assert.equal(scopeBtn1.getAttribute("aria-label"), "Portée : Ouvrage");

    // Cas 2 : Portée active porte sur NEFES (sans Continu central)
    plugin.getCentralContinuView = () => null;
    rememberExportScope(plugin, createProjectScope(nefes.path));
    const bar2 = new FakeElement("div");
    new ExportPanel(app, plugin, bar2).renderQuickBar(bar2);
    const scopeBtn2 = bar2.querySelector(".feuillets-edition-quickexport-scope");
    assert.ok(scopeBtn2);
    assert.equal(scopeBtn2.getAttribute("aria-label"), "Portée : Ouvrage");
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : le menu de portée propose Projet et Ouvrage", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin } = fixture;
    const { nefes } = setupOuvrage(fixture);

    plugin.getCentralContinuView = () => ({
      compileScope: createProjectScope(nefes.path),
    });

    const bar = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, bar);
    panel.renderQuickBar(bar);

    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const titles = Menu.lastShown.items.map((i) => i.title);
    assert.deepEqual(titles, ["Projet", "Ouvrage"]);

    // Vérifie que l'item Ouvrage est coché
    const ouvrageItem = Menu.lastShown.items.find((i) => i.title === "Ouvrage");
    assert.ok(ouvrageItem);
    assert.equal(ouvrageItem.checked, true);

    const projetItem = Menu.lastShown.items.find((i) => i.title === "Projet");
    assert.ok(projetItem);
    assert.equal(projetItem.checked, false);
  } finally {
    restore();
  }
});

test("ExportPanel.renderQuickBar : l'export rapide sur NEFES exporte la portée projet de l'ouvrage sans la remplacer par la racine globale ni par le fichier actif", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin, scene, setActiveFile, settings } = fixture;
    const { nefes } = setupOuvrage(fixture);
    settings.exportFormat = "md";
    setActiveFile(scene); // Fichier actif contenant Texte A, hors de NEFES

    plugin.getCentralContinuView = () => ({
      compileScope: createProjectScope(nefes.path),
    });

    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);

    bar.querySelector(".feuillets-edition-quickexport-cta").click();
    await new Promise((resolve) => setTimeout(resolve, 100));

    // L'export doit contenir le texte de NEFES, pas celui de la scène active 'Texte A'
    const output = app.vault.getFiles().find((file) => file.path.includes("/_Feuillets/Sortie/") && file.extension === "md");
    assert.ok(output, "Un fichier compilé doit être généré");
    assert.match(output.content, /Texte de NEFES/);
    assert.doesNotMatch(output.content, /Texte A/);
    assert.deepEqual(plugin.activeExportScope, { type: "project", projectRoot: nefes.path });
  } finally {
    restore();
  }
});

test("ExportPanel : les portées issues d'autres projets sont refusées et retombent sur le projet actif", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin, manuscript } = fixture;
    setupOuvrage(fixture);

    // Portée d'un autre projet
    plugin.activeExportScope = { type: "project", projectRoot: "AUTRE_PROJET/NEFES" };
    plugin.getCentralContinuView = () => null;

    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();

    // La portée de session d'un autre projet a été refusée et réinitialisée au projet courant
    assert.deepEqual(plugin.activeExportScope, { type: "project", projectRoot: manuscript.path });

    // Continu d'un autre projet est également ignoré
    plugin.getCentralContinuView = () => ({
      compileScope: { type: "project", projectRoot: "AUTRE_PROJET/NEFES" },
    });
    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);
    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    assert.equal(scopeBtn.getAttribute("aria-label"), "Portée : Projet");
  } finally {
    restore();
  }
});

/* ===================== CORRECTIF FINAL LOT 4 — panneau droit synchronisé avec l'Aperçu ===================== */

/** Fausse PreviewView minimale : `compileScope` + `setCompileScope` sont
 * EXACTEMENT le sous-ensemble que le panneau a le droit d'utiliser (voir
 * CentralPreviewView, ui/export-panel.ts) — `setCompileScope` change la
 * portée ET la mémorise, comme le ferait la VRAIE PreviewView. */
function fakeCentralPreview(initialScope) {
  const calls = [];
  const preview = {
    compileScope: initialScope,
    setCompileScope: async (scope) => {
      calls.push(scope);
      preview.compileScope = scope;
    },
  };
  return { preview, calls };
}

test("ExportPanel : un Aperçu central est la source de vérité — choisir Projet lui applique setCompileScope, jamais une copie locale", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin, manuscript } = fixture;
    const { nefes } = setupOuvrage(fixture);
    const { preview, calls } = fakeCentralPreview(createProjectScope(nefes.path));
    plugin.getCentralPreviewView = () => preview;

    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);
    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    assert.equal(scopeBtn.getAttribute("aria-label"), "Portée : Ouvrage", "le libellé suit l'Aperçu central, pas une copie locale");

    scopeBtn.click();
    const projetItem = Menu.lastShown.items.find((i) => i.title === "Projet");
    assert.ok(projetItem);
    projetItem.callback();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(calls.length, 1, "setCompileScope doit avoir été appelé sur l'Aperçu central");
    assert.deepEqual(calls[0], { type: "project", projectRoot: manuscript.path });
    assert.equal(plugin.activeExportScope, null, "aucune seconde copie indépendante de la portée n'est créée");
  } finally {
    restore();
  }
});

test("ExportPanel : un Aperçu central est la source de vérité — choisir Ouvrage lui applique setCompileScope", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin } = fixture;
    const { nefes } = setupOuvrage(fixture);
    const { preview, calls } = fakeCentralPreview(createProjectScope(nefes.path));
    plugin.getCentralPreviewView = () => preview;

    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);
    const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
    scopeBtn.click();
    const ouvrageItem = Menu.lastShown.items.find((i) => i.title === "Ouvrage");
    assert.ok(ouvrageItem);
    assert.equal(ouvrageItem.checked, true);
    ouvrageItem.callback();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { type: "project", projectRoot: nefes.path });
    assert.equal(plugin.activeExportScope, null);
  } finally {
    restore();
  }
});

test("ExportPanel : Dossier et Feuillet, choisis depuis un Aperçu central positionné dans NEFES, obtiennent projectRoot NEFES", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin } = fixture;
    const { nefes, nefesScene } = setupOuvrage(fixture);
    const subFolder = new TFolder(`${nefes.path}/Sous-dossier`);
    subFolder.parent = nefes;
    nefes.children.push(subFolder);
    app.vault.files.set(subFolder.path, subFolder);

    // 1. Dossier : l'Aperçu central est positionné sur un sous-dossier de
    //    NEFES — jamais sur NEFES lui-même (indiscernable d'Ouvrage).
    {
      const { preview, calls } = fakeCentralPreview(createFolderScope(nefes.path, subFolder.path));
      plugin.getCentralPreviewView = () => preview;
      const bar = new FakeElement("div");
      new ExportPanel(app, plugin, bar).renderQuickBar(bar);
      const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
      scopeBtn.click();
      const folderItem = Menu.lastShown.items.find((i) => i.title === "Dossier");
      assert.ok(folderItem, "l'option Dossier doit être proposée");
      folderItem.callback();
      await new Promise((resolve) => setTimeout(resolve, 0));

      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0], { type: "folder", projectRoot: nefes.path, path: subFolder.path });
    }

    // 2. Feuillet : l'Aperçu central est positionné sur un feuillet de NEFES.
    {
      const { preview, calls } = fakeCentralPreview(createFileScope(nefes.path, nefesScene.path));
      plugin.getCentralPreviewView = () => preview;
      const bar = new FakeElement("div");
      new ExportPanel(app, plugin, bar).renderQuickBar(bar);
      const scopeBtn = bar.querySelector(".feuillets-edition-quickexport-scope");
      scopeBtn.click();
      const fileItem = Menu.lastShown.items.find((i) => i.title === "Feuillet");
      assert.ok(fileItem, "l'option Feuillet doit être proposée");
      fileItem.callback();
      await new Promise((resolve) => setTimeout(resolve, 0));

      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0], { type: "file", projectRoot: nefes.path, path: nefesScene.path });
    }
  } finally {
    restore();
  }
});

test("ExportPanel : actualiser le panneau (bouton du panneau) ne rétablit jamais une ancienne portée quand un Aperçu central est actif", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin, manuscript } = fixture;
    const { nefes } = setupOuvrage(fixture);
    const { preview } = fakeCentralPreview(createProjectScope(manuscript.path));
    plugin.getCentralPreviewView = () => preview;

    const container = new FakeElement("div");
    const panel = new ExportPanel(app, plugin, container);
    await panel.render();
    assert.equal(container.querySelector('[aria-label="Portée de l’export"]').textContent, "Projet");

    // La portée change AILLEURS dans l'Aperçu (fil d'Ariane), jamais via ce
    // panneau — setCompileScope() direct, comme un vrai clic de fil d'Ariane.
    await preview.setCompileScope(createProjectScope(nefes.path));

    // Actualiser (bouton du panneau, icône refresh-cw) reconstruit tout le
    // panneau à partir de l'Aperçu — jamais une portée figée avant l'appel.
    const refreshBtn = container.querySelectorAll("button").find((b) => b.getAttribute("aria-label") === "Actualiser l’aperçu");
    assert.ok(refreshBtn);
    refreshBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(container.querySelector('[aria-label="Portée de l’export"]').textContent, "Ouvrage");
  } finally {
    restore();
  }
});

test("ExportPanel : l'export utilise exactement la portée affichée par l'Aperçu central, jamais la racine globale ni le fichier actif", async () => {
  const restore = installDom();
  try {
    const fixture = buildFixture();
    const { app, plugin, scene, setActiveFile, settings } = fixture;
    const { nefes } = setupOuvrage(fixture);
    settings.exportFormat = "md";
    setActiveFile(scene); // Fichier actif hors de NEFES : ne doit influencer aucun export ici.

    const { preview } = fakeCentralPreview(createProjectScope(nefes.path));
    plugin.getCentralPreviewView = () => preview;

    const bar = new FakeElement("div");
    new ExportPanel(app, plugin, bar).renderQuickBar(bar);
    bar.querySelector(".feuillets-edition-quickexport-cta").click();
    await new Promise((resolve) => setTimeout(resolve, 100));

    const output = app.vault.getFiles().find((file) => file.path.includes("/_Feuillets/Sortie/") && file.extension === "md");
    assert.ok(output, "un fichier compilé doit être généré");
    assert.match(output.content, /Texte de NEFES/);
    assert.doesNotMatch(output.content, /Texte A/);
  } finally {
    restore();
  }
});
