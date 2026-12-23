import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder, parseYaml, stringifyYaml } from "obsidian";
import { BoardView } from "../src/views/board-view.js";
import { folderNoteFor, getOrCreateFolderNote } from "../src/services/folder-notes.js";
import { fmOf, labelOf, rawFrontmatterOf, splitFrontmatter, tagsOf } from "../src/services/frontmatter.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { resolveBoardOutlineColumns } from "../src/utils/project-modes.js";

globalThis.window ??= {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (handle) => clearTimeout(handle),
  cancelAnimationFrame: () => {},
};

class FakeElement {
  constructor(tag = "div", options = {}) {
    this.tag = tag;
    this.children = [];
    this.classes = new Set();
    this.events = new Map();
    this.value = options.value ?? "";
    this.text = options.text ?? "";
    this.type = options.type ?? "";
    this.placeholder = options.attr?.placeholder ?? "";
    this.attributes = { ...(options.attr ?? {}) };
    this.style = {
      _props: {},
      setProperty(name, value) { this._props[name] = value; },
      removeProperty(name) { delete this._props[name]; },
    };
    this.validity = { valid: true };
    this.parentNode = null;
    this.ownerDocument = { activeElement: null };
    if (options.cls) this.addClass(options.cls);
  }
  createEl(tag, options = {}) {
    const child = new FakeElement(tag, options);
    child.parentNode = this;
    child.ownerDocument = this.ownerDocument;
    this.children.push(child);
    return child;
  }
  createDiv(options = {}) { return this.createEl("div", options); }
  createSpan(options = {}) { return this.createEl("span", options); }
  addClass(classNames) { for (const c of String(classNames).split(/\s+/)) if (c) this.classes.add(c); }
  removeClass(className) { this.classes.delete(className); }
  hide() { this.hidden = true; }
  show() { this.hidden = false; }
  setText(text) { this.text = String(text); return this; }
  setAttr(name, value) { this.attributes[name] = value; }
  getAttr(name) { return this.attributes[name] ?? null; }
  addEventListener(type, callback) {
    if (!this.events.has(type)) this.events.set(type, []);
    this.events.get(type).push(callback);
  }
  async trigger(type, event = {}) {
    const evt = { preventDefault: () => {}, stopPropagation: () => {}, ...event };
    for (const cb of this.events.get(type) ?? []) await cb(evt);
  }
  querySelectorAll(selector) {
    const cls = selector.startsWith(".") ? selector.slice(1) : null;
    return findAll(this, (el) => (cls ? el.classes.has(cls) : el.tag === selector));
  }
  focus() {}
  blur() {}
  remove() {
    if (this.parentNode && Array.isArray(this.parentNode.children)) {
      const idx = this.parentNode.children.indexOf(this);
      if (idx !== -1) this.parentNode.children.splice(idx, 1);
    }
    this.parentNode = null;
  }
}

function findAll(el, predicate) {
  const out = [];
  for (const child of el.children) {
    if (predicate(child)) out.push(child);
    out.push(...findAll(child, predicate));
  }
  return out;
}

function findFirst(el, predicate) {
  return findAll(el, predicate)[0];
}

function flushMicrotasks() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

function buildVaultHarness({ planningField = "synopsis", projectType = "fiction", customProperties = {} } = {}) {
  const root = new TFolder("Projet/Manuscrit");
  const partWithNote = new TFolder("Projet/Manuscrit/Partie I");
  const chapNested = new TFolder("Projet/Manuscrit/Partie I/Chapitre 1");
  const chapWithoutNote = new TFolder("Projet/Manuscrit/Partie II");
  const emptyFolder = new TFolder("Projet/Manuscrit/Annexe");

  const scene1 = new TFile("Projet/Manuscrit/Partie I/Chapitre 1/Scene 1.md");
  const scene2 = new TFile("Projet/Manuscrit/Partie I/Chapitre 1/Scene 2.md");
  const existingNote = new TFile("Projet/Manuscrit/Partie I/Partie I.md");

  partWithNote.parent = root;
  chapNested.parent = partWithNote;
  chapWithoutNote.parent = root;
  emptyFolder.parent = root;
  scene1.parent = chapNested;
  scene2.parent = chapNested;
  existingNote.parent = partWithNote;

  chapNested.children = [scene1, scene2];
  partWithNote.children = [existingNote, chapNested];
  chapWithoutNote.children = [];
  emptyFolder.children = [];
  root.children = [partWithNote, chapWithoutNote, emptyFolder];

  const filesByPath = new Map([
    [root.path, root],
    [partWithNote.path, partWithNote],
    [chapNested.path, chapNested],
    [chapWithoutNote.path, chapWithoutNote],
    [emptyFolder.path, emptyFolder],
    [scene1.path, scene1],
    [scene2.path, scene2],
    [existingNote.path, existingNote],
  ]);

  const diskContent = new Map([
    [scene1.path, "---\ntitle: Scene 1\n---\nTexte un"],
    [scene2.path, "---\ntitle: Scene 2\n---\nTexte deux"],
    [existingNote.path, "---\ntitle: Partie I\nsynopsis: Synopsis initial\nsummary: Résumé initial\nstatus: draft\nlabel: red\ntags:\n  - acte1\nPriorité: 2\n---\n"],
  ]);

  const cacheByPath = new Map([
    [existingNote.path, {
      frontmatter: {
        title: "Partie I",
        synopsis: "Synopsis initial",
        summary: "Résumé initial",
        status: "draft",
        label: "red",
        tags: ["acte1"],
        Priorité: 2,
      },
    }],
  ]);

  const stats = { createdPaths: [], readCalls: 0, processFrontMatterCalls: [] };

  const app = {
    vault: {
      getAbstractFileByPath: (path) => filesByPath.get(path) ?? null,
      create: async (path, content) => {
        stats.createdPaths.push(path);
        const created = new TFile(path);
        const parentPath = path.slice(0, path.lastIndexOf("/"));
        const parent = filesByPath.get(parentPath);
        if (parent instanceof TFolder) {
          created.parent = parent;
          parent.children.push(created);
        }
        filesByPath.set(path, created);
        diskContent.set(path, content);
        // Simule le délai réel d'Obsidian : metadataCache n'est PAS encore indexé.
        return created;
      },
      read: async (file) => {
        stats.readCalls += 1;
        return diskContent.get(file.path) ?? "";
      },
      cachedRead: async (file) => {
        stats.readCalls += 1;
        return diskContent.get(file.path) ?? "";
      },
      process: async (file, fn) => {
        const next = fn(diskContent.get(file.path) ?? "");
        diskContent.set(file.path, next);
        return next;
      },
    },
    fileManager: {
      processFrontMatter: async (file, fn) => {
        stats.processFrontMatterCalls.push(file.path);
        const raw = diskContent.get(file.path) ?? "";
        const { frontmatter, body } = splitFrontmatter(raw);
        const yamlText = frontmatter ? frontmatter.replace(/^---[ \t]*\r?\n/, "").replace(/\r?\n---[ \t]*(?:\r?\n)?$/, "") : "";
        const parsed = yamlText.trim() ? parseYaml(yamlText) : {};
        const obj = parsed && typeof parsed === "object" ? { ...parsed } : {};
        fn(obj);
        const serialized = stringifyYaml(obj);
        diskContent.set(file.path, `---\n${serialized.endsWith("\n") ? serialized : `${serialized}\n`}---\n${body}`);
      },
    },
    metadataCache: {
      getFileCache: (file) => cacheByPath.get(file.path) ?? null,
    },
    workspace: {
      getLeavesOfType: () => [],
    },
  };

  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.projectFolder = root.path;
  settings.showTags = true;
  settings.labels = [
    { id: "red", name: "Rouge", color: "#c0392b" },
    { id: "blue", name: "Bleu", color: "#2980b9" },
  ];
  settings.projectMeta = {
    [root.path]: {
      type: projectType,
      planningField,
      outlineProperties: customProperties,
    },
  };

  const plugin = {
    settings,
    folderNoteFor: (folder) => folderNoteFor(app, folder),
    getOrCreateFolderNote: (folder) => getOrCreateFolderNote(app, folder),
    fmOf: (file) => fmOf(app, file, settings),
    labelOf: (file) => labelOf(app, file),
    labelColor: (name) => settings.labels.find((entry) => entry.id === name || entry.name === name)?.color ?? null,
    tagsOf: (file) => tagsOf(app, file),
    shortTitleFor: (file) => file.basename,
    getOrderedChildren: (folder) => folder.children.filter((c) => !(c instanceof TFile && c.basename === folder.name)),
    isFrontMatter: () => false,
    saveSettings: async () => {},
    getProjectFolder: () => root,
  };

  const contentEl = new FakeElement();
  const view = new BoardView({ app, contentEl }, plugin);
  view.wcMap = new Map([
    [scene1.path, 140],
    [scene2.path, 60],
    [existingNote.path, 500],
  ]);
  view.outlineColumns = resolveBoardOutlineColumns(projectType, {
    synopsis: true,
    summary: true,
    label: true,
    status: true,
    tags: true,
    words: true,
  }, planningField);
  view.runtimePlanningField = planningField;
  view.filterActive = () => false;
  view.passesFilter = () => true;
  view.attachDragHandlers = () => {};
  view._renderGen = 1;

  return {
    app,
    plugin,
    view,
    root,
    partWithNote,
    chapNested,
    chapWithoutNote,
    emptyFolder,
    scene1,
    scene2,
    existingNote,
    diskContent,
    stats,
  };
}

function folderRowByName(container, name) {
  return findAll(container, (el) => el.classes.has("feuillets-row-folder"))
    .find((row) => findFirst(row, (el) => el.classes.has("feuillets-folder-name"))?.text === name);
}

test("Plan — rendu des colonnes dossier sans création de note ni lecture Markdown supplémentaire", async () => {
  const { view, root, stats, partWithNote, chapNested, chapWithoutNote, emptyFolder } = buildVaultHarness({
    planningField: "synopsis",
    customProperties: { "property:Priorité": { type: "number", visible: true } },
  });

  const container = new FakeElement();
  await view.renderOutline(container, root, () => {}, 1, { project: root, workspace: null });

  assert.deepEqual(stats.createdPaths, [], "le rendu ne doit créer aucune note de dossier");
  assert.equal(stats.readCalls, 0, "aucune lecture Markdown supplémentaire lors du rendu");

  const partRow = folderRowByName(container, partWithNote.name);
  const nestedRow = folderRowByName(container, chapNested.name);
  const missingRow = folderRowByName(container, chapWithoutNote.name);
  const emptyRow = folderRowByName(container, emptyFolder.name);

  // Totaux de mots récursifs (note de dossier 500 mots exclue).
  assert.equal(findFirst(partRow, (el) => el.classes.has("feuillets-cell-words")).text, "200");
  assert.equal(findFirst(nestedRow, (el) => el.classes.has("feuillets-cell-words")).text, "200");
  assert.equal(findFirst(missingRow, (el) => el.classes.has("feuillets-cell-words")).text, "0");
  assert.equal(findFirst(emptyRow, (el) => el.classes.has("feuillets-cell-words")).text, "0");

  // Note de dossier existante : synopsis, statut, label, tags, propriété personnalisée affichés.
  assert.equal(findFirst(partRow, (el) => el.classes.has("feuillets-cell-synopsis")).children[0].text, "Synopsis initial");
  assert.equal(findFirst(partRow, (el) => el.classes.has("feuillets-cell-status")).children[0].value, "draft");
  assert.equal(findFirst(partRow, (el) => el.classes.has("feuillets-cell-label")).children[0].value, "red");
  assert.deepEqual(
    findAll(findFirst(partRow, (el) => el.classes.has("feuillets-cell-tags")), (el) => el.classes.has("feuillets-tag-chip")).map((el) => el.text),
    ["#acte1"],
  );
  assert.equal(findFirst(partRow, (el) => el.classes.has("feuillets-cell-property")).children[0].value, "2");

  // Note de dossier absente : clic + blur sans saisie ne crée aucune note.
  const emptySynopsisCell = findFirst(missingRow, (el) => el.classes.has("feuillets-cell-synopsis")).children[0];
  await emptySynopsisCell.trigger("click");
  const area = findFirst(findFirst(missingRow, (el) => el.classes.has("feuillets-cell-synopsis")), (el) => el.tag === "textarea");
  area.value = "   ";
  await area.trigger("blur");
  await flushMicrotasks();

  // Sélection vide sur statut/label ou Enter vide sur tags : aucune note créée.
  const statusSelect = findFirst(missingRow, (el) => el.classes.has("feuillets-cell-status")).children[0];
  statusSelect.value = "";
  await statusSelect.trigger("change");
  const tagsInput = findFirst(findFirst(missingRow, (el) => el.classes.has("feuillets-cell-tags")), (el) => el.tag === "input");
  tagsInput.value = "###";
  await tagsInput.trigger("keydown", { key: "Enter" });
  await flushMicrotasks();

  assert.deepEqual(stats.createdPaths, [], "aucune note créée sans renseignement explicite");
});

test("Plan — note de dossier absente : création à la demande, écritures coordonnées 4.6.0 et synchronisation Cartes (synopsis)", async () => {
  const { app, view, root, chapWithoutNote, stats } = buildVaultHarness({
    planningField: "synopsis",
    customProperties: { "property:Priorité": { type: "number", visible: true } },
  });

  const container = new FakeElement();
  await view.renderOutline(container, root, () => {}, 1, { project: root, workspace: null });
  const row = folderRowByName(container, chapWithoutNote.name);

  // 1. Saisie explicite du synopsis : crée la note de dossier et écrit sans conflit malgré `synopsis: ` dans le gabarit.
  const synopsisCell = findFirst(row, (el) => el.classes.has("feuillets-cell-synopsis"));
  await synopsisCell.children[0].trigger("click");
  const area = findFirst(synopsisCell, (el) => el.tag === "textarea");
  area.value = "Développement de la partie II";
  await area.trigger("blur");
  await flushMicrotasks();

  assert.deepEqual(stats.createdPaths, ["Projet/Manuscrit/Partie II/Partie II.md"]);
  const createdNote = folderNoteFor(app, chapWithoutNote);
  assert.ok(createdNote);
  assert.equal(fmOf(app, createdNote, view.plugin.settings).synopsis, "Développement de la partie II");

  // 2. Édition du label, statut, tag et propriété personnalisée réutilise la même note sans recréation.
  const labelSelect = findFirst(row, (el) => el.classes.has("feuillets-cell-label")).children[0];
  labelSelect.value = "blue";
  await labelSelect.trigger("change");

  const statusSelect = findFirst(row, (el) => el.classes.has("feuillets-cell-status")).children[0];
  statusSelect.value = "revised";
  await statusSelect.trigger("change");

  const tagsInput = findFirst(findFirst(row, (el) => el.classes.has("feuillets-cell-tags")), (el) => el.tag === "input");
  tagsInput.value = "clé";
  await tagsInput.trigger("keydown", { key: "Enter" });

  const propInput = findFirst(findFirst(row, (el) => el.classes.has("feuillets-cell-property")), (el) => el.tag === "input");
  propInput.value = "5";
  await propInput.trigger("change");
  await flushMicrotasks();

  assert.equal(stats.createdPaths.length, 1, "la note de dossier n'est créée qu'une seule fois");
  assert.ok(stats.processFrontMatterCalls.includes(createdNote.path), "les écritures passent par processFrontMatter coordonné");
  assert.equal(fmOf(app, createdNote, view.plugin.settings).label, "blue");
  assert.equal(fmOf(app, createdNote, view.plugin.settings).status, "revised");
  assert.deepEqual(tagsOf(app, createdNote), ["clé"]);
  assert.equal(rawFrontmatterOf(app, createdNote).Priorité, 5);

  // 3. Synchronisation immédiate avec Cartes (renderFolderCard).
  const cardsContainer = new FakeElement();
  view.renderFolderCard(cardsContainer, root, chapWithoutNote, 1, root.children, new Map(), () => {});
  const card = findFirst(cardsContainer, (el) => el.classes.has("feuillets-card-folder"));
  assert.equal(findFirst(card, (el) => el.classes.has("feuillets-card-excerpt")).text, "Développement de la partie II");
  assert.equal(card.style.borderTop, "3px solid #2980b9");
});

test("Plan — champ de planification summary : édition dossier synchronisée avec Cartes", async () => {
  const { app, view, root, partWithNote, chapWithoutNote, stats } = buildVaultHarness({
    planningField: "summary",
    projectType: "nonfiction",
  });

  const container = new FakeElement();
  await view.renderOutline(container, root, () => {}, 1, { project: root, workspace: null });

  // La colonne synopsis est masquée et la colonne summary est affichée.
  assert.equal(findAll(container, (el) => el.classes.has("feuillets-cell-synopsis")).length, 0);
  const existingRow = folderRowByName(container, partWithNote.name);
  assert.equal(findFirst(existingRow, (el) => el.classes.has("feuillets-cell-summary")).children[0].text, "Résumé initial");

  // Édition du résumé d'un dossier sans note de dossier → création + sync Cartes.
  const missingRow = folderRowByName(container, chapWithoutNote.name);
  const summaryCell = findFirst(missingRow, (el) => el.classes.has("feuillets-cell-summary"));
  await summaryCell.children[0].trigger("click");
  const area = findFirst(summaryCell, (el) => el.tag === "textarea");
  area.value = "Synthèse documentaire";
  await area.trigger("blur");
  await flushMicrotasks();

  assert.deepEqual(stats.createdPaths, ["Projet/Manuscrit/Partie II/Partie II.md"]);
  const createdNote = folderNoteFor(app, chapWithoutNote);
  assert.equal(fmOf(app, createdNote, view.plugin.settings).summary, "Synthèse documentaire");

  const cardsContainer = new FakeElement();
  view.renderFolderCard(cardsContainer, root, chapWithoutNote, 1, root.children, new Map(), () => {});
  const card = findFirst(cardsContainer, (el) => el.classes.has("feuillets-card-folder"));
  assert.equal(findFirst(card, (el) => el.classes.has("feuillets-card-excerpt")).text, "Synthèse documentaire");
});
