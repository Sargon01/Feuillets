import test from "node:test";
import assert from "node:assert/strict";
import { Menu, TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { setLocale, t } from "../src/i18n/index.js";
import {
  compareDocumentDates,
  displayDocumentDate,
  normalizeDateDisplayFormat,
  readDocumentDate,
} from "../src/utils/document-date.js";
import { formatDocumentDate, parseFlexibleDate } from "../src/utils/natural-date.js";
import { workspaceDateDisplayFormat, writeDateDisplayFormat } from "../src/services/folder-workspaces.js";
import { BoardView } from "../src/views/board-view.js";
import { renderOutlineHeaders } from "../src/views/board-outline-headers.js";
import { renderBoardTimeline } from "../src/views/board-timeline.js";
import {
  applyBackupOutlineColumnOrder,
  createProjectBackup,
  readBackupOutlineColumnOrder,
} from "../src/services/project-backup.js";
import { buildFeuilProjectExportPlan } from "../src/services/feuil-project-export.js";
import { createFeuilProjectPackage } from "../src/services/feuil-project-package.js";
import { buildFeuilProjectImportPlan } from "../src/services/feuil-project-import-plan.js";
import { applyFeuilProjectImportSettings } from "../src/services/feuil-project-import-settings.js";

class FakeEl {
  constructor(tag = "div", options = {}) {
    this.tag = tag;
    this.children = [];
    this.classes = new Set();
    this.events = new Map();
    this.attributes = { ...(options.attr ?? {}) };
    this.value = options.value ?? "";
    this.text = options.text ?? "";
    this.title = "";
    this.style = { setProperty() {}, removeProperty() {} };
    if (options.cls) this.addClass(options.cls);
  }
  addClass(cls) { for (const c of String(cls).split(/\s+/).filter(Boolean)) this.classes.add(c); }
  removeClass(cls) { for (const c of String(cls).split(/\s+/).filter(Boolean)) this.classes.delete(c); }
  toggleClass(cls, force) { if (force) this.addClass(cls); else this.removeClass(cls); }
  setAttr(name, value) { this.attributes[name] = String(value); }
  setText(value) { this.text = String(value); }
  createEl(tag, options = {}) { const el = new FakeEl(tag, options); this.children.push(el); return el; }
  createDiv(options = {}) { return this.createEl("div", options); }
  createSpan(options = {}) { return this.createEl("span", options); }
  addEventListener(name, cb) {
    if (!this.events.has(name)) this.events.set(name, []);
    this.events.get(name).push(cb);
  }
  trigger(name, event = {}) {
    const payload = { preventDefault() {}, stopPropagation() {}, ...event };
    for (const cb of this.events.get(name) ?? []) cb(payload);
  }
}

function findAll(root, predicate, out = []) {
  if (predicate(root)) out.push(root);
  for (const child of root.children ?? []) findAll(child, predicate, out);
  return out;
}

/* ============ 1. Formats Long, Court et ISO selon les langues/régions ============ */

test("formats Long, Court et ISO en français, anglais britannique et anglais américain", () => {
  const d = readDocumentDate("2026-08-28");

  assert.equal(normalizeDateDisplayFormat(undefined), "long");
  assert.equal(normalizeDateDisplayFormat("inconnu"), "long");
  assert.equal(normalizeDateDisplayFormat("short"), "short");
  assert.equal(normalizeDateDisplayFormat("iso"), "iso");

  // Long (par défaut)
  assert.equal(displayDocumentDate(d, "fr-FR"), "28 août 2026");
  assert.equal(displayDocumentDate(d, "fr-FR", "long"), "28 août 2026");
  assert.equal(displayDocumentDate(d, "en-GB", "long"), "28 August 2026");
  assert.equal(displayDocumentDate(d, "en-US", "long"), "August 28, 2026");

  // Court
  assert.equal(displayDocumentDate(d, "fr-FR", "short"), "28/08/26");
  assert.equal(displayDocumentDate(d, "en-GB", "short"), "28/08/26");
  assert.equal(displayDocumentDate(d, "en-US", "short"), "08/28/26");

  // ISO
  assert.equal(displayDocumentDate(d, "fr-FR", "iso"), "2026-08-28");
  assert.equal(displayDocumentDate(d, "en-GB", "iso"), "2026-08-28");
  assert.equal(displayDocumentDate(d, "en-US", "iso"), "2026-08-28");
});

/* ============ 2. Heures facultatives ============ */

test("les heures facultatives sont restituées dans les trois formats et selon la région", () => {
  const afternoon = readDocumentDate("2026-08-28 14:30");
  const midnight = readDocumentDate("2026-08-28 00:00");

  assert.equal(displayDocumentDate(afternoon, "fr-FR", "long"), "28 août 2026 à 14 h 30");
  assert.equal(displayDocumentDate(afternoon, "fr-FR", "short"), "28/08/26 14:30");
  assert.equal(displayDocumentDate(afternoon, "fr-FR", "iso"), "2026-08-28 14:30");

  assert.equal(displayDocumentDate(afternoon, "en-GB", "short"), "28/08/26 14:30");
  assert.equal(displayDocumentDate(afternoon, "en-US", "short"), "08/28/26 2:30 PM");

  // Minuit explicite reste affiché et distinct d'une date sans heure
  assert.equal(displayDocumentDate(midnight, "fr-FR", "short"), "28/08/26 00:00");
  assert.equal(displayDocumentDate(midnight, "en-US", "short"), "08/28/26 12:00 AM");
  assert.equal(displayDocumentDate(midnight, "fr-FR", "iso"), "2026-08-28 00:00");
});

/* ============ 3. Dates partielles, historiques et approximatives ============ */

test("dates partielles, historiques et approximatives préservent leur précision sans ambiguïté", () => {
  // Historiques : années hors 1950–2049 ou avec ère ne sont JAMAIS raccourcies sur 2 chiffres
  const bastille = readDocumentDate("1789-07-14");
  assert.equal(displayDocumentDate(bastille, "fr-FR", "short"), "14/07/1789");
  assert.equal(displayDocumentDate(bastille, "en-US", "short"), "07/14/1789");
  assert.equal(displayDocumentDate(bastille, "fr-FR", "iso"), "1789-07-14");

  const ww1 = readDocumentDate("1914-08-03");
  assert.equal(displayDocumentDate(ww1, "fr-FR", "short"), "03/08/1914");

  const future = readDocumentDate("2150-05-01");
  assert.equal(displayDocumentDate(future, "fr-FR", "short"), "01/05/2150");

  // Année récente dans la fenêtre 1950–2049 : raccourcie sans ambiguïté
  const fallOfWall = readDocumentDate("1989-11-09");
  assert.equal(displayDocumentDate(fallOfWall, "fr-FR", "short"), "09/11/89");

  // Avant J.-C. / BC et ère explicite AD
  const ides = readDocumentDate("15 mars 44 av. J.-C.");
  assert.equal(displayDocumentDate(ides, "fr-FR", "short"), "15/03/44 av. J.-C.");
  assert.equal(displayDocumentDate(ides, "en-US", "short"), "03/15/44 BC");
  assert.equal(displayDocumentDate(ides, "fr-FR", "iso"), "-0044-03-15");

  const nicaea = readDocumentDate("325 apr. J.-C.");
  assert.equal(displayDocumentDate(nicaea, "fr-FR", "short"), "325 apr. J.-C.");
  assert.equal(displayDocumentDate(nicaea, "en-GB", "short"), "325 AD");
  assert.equal(displayDocumentDate(nicaea, "fr-FR", "iso"), "0325");

  // Dates partielles : jamais de faux jour ni d'année isolée raccourcie
  const yearOnly = readDocumentDate("2026");
  assert.equal(displayDocumentDate(yearOnly, "fr-FR", "short"), "2026");
  assert.equal(displayDocumentDate(yearOnly, "fr-FR", "iso"), "2026");

  const monthOnly = readDocumentDate("2026-08");
  assert.equal(displayDocumentDate(monthOnly, "fr-FR", "short"), "08/2026");
  assert.equal(displayDocumentDate(monthOnly, "en-US", "short"), "08/2026");
  assert.equal(displayDocumentDate(monthOnly, "fr-FR", "iso"), "2026-08");

  // Dates approximatives
  const approxRecent = readDocumentDate("vers 28 août 2026");
  assert.equal(displayDocumentDate(approxRecent, "fr-FR", "short"), "vers 28/08/26");
  assert.equal(displayDocumentDate(approxRecent, "en-US", "short"), "c. 08/28/26");
  assert.equal(displayDocumentDate(approxRecent, "fr-FR", "iso"), "~2026-08-28");

  const approxHistoric = readDocumentDate("circa March 44 BC");
  assert.equal(displayDocumentDate(approxHistoric, "fr-FR", "short"), "vers 03/44 av. J.-C.");
  assert.equal(displayDocumentDate(approxHistoric, "en-GB", "short"), "c. 03/44 BC");
  assert.equal(displayDocumentDate(approxHistoric, "fr-FR", "iso"), "~-0044-03");

  // Absente ou invalide : intactes
  assert.equal(displayDocumentDate(readDocumentDate(""), "fr-FR", "short"), "");
  assert.equal(displayDocumentDate(readDocumentDate("demain peut-être"), "fr-FR", "iso"), "demain peut-être");

  // Le comparateur chronologique est totalement indépendant du format visuel
  assert.ok(compareDocumentDates(ides, bastille) < 0);
  assert.ok(compareDocumentDates(bastille, fallOfWall) < 0);
  assert.equal(formatDocumentDate(parseFlexibleDate("2026-08-28"), "fr-FR", "short"), "28/08/26");
});

/* ============ 4. Persistance par projet et espace de travail ============ */

test("persistance indépendante par projet et par espace de travail, long par défaut", () => {
  const rootA = new TFolder("ProjetA/Manuscrit");
  const ws1 = new TFolder("ProjetA/Manuscrit/Acte1");
  const ws2 = new TFolder("ProjetA/Manuscrit/Acte2");
  rootA.children = [ws1, ws2];
  ws1.parent = rootA;
  ws2.parent = rootA;

  const rootB = new TFolder("ProjetB/Manuscrit");
  const { vault } = createFakeVault([rootA, ws1, ws2, rootB]);
  const app = { vault };
  const settings = { projectFolder: rootA.path, projectMeta: {} };

  assert.equal(workspaceDateDisplayFormat(app, settings, null, rootA), "long");
  assert.equal(workspaceDateDisplayFormat(app, settings, ws1, rootA), "long");

  writeDateDisplayFormat(settings, rootA, null, "short");
  assert.equal(workspaceDateDisplayFormat(app, settings, null, rootA), "short");
  assert.equal(workspaceDateDisplayFormat(app, settings, ws1, rootA), "short", "un espace sans surcharge hérite du projet");
  assert.equal(workspaceDateDisplayFormat(app, settings, null, rootB), "long", "ProjetB reste indépendant");

  writeDateDisplayFormat(settings, rootA, ws1, "iso");
  assert.equal(workspaceDateDisplayFormat(app, settings, ws1, rootA), "iso");
  assert.equal(workspaceDateDisplayFormat(app, settings, ws2, rootA), "short");

  // Revenir à la valeur du projet nettoie la surcharge workspace
  writeDateDisplayFormat(settings, rootA, ws1, "short");
  assert.equal(settings.projectMeta[rootA.path].folderWorkspaces, undefined);

  // Revenir à "long" nettoie la propriété projet
  writeDateDisplayFormat(settings, rootA, null, "long");
  assert.equal(settings.projectMeta[rootA.path].dateDisplayFormat, undefined);
});

/* ============ 5. Menus d'options Tableau / Plan / Chronologie + en-tête Date du Plan ============ */

test("menus d'options Tableau, Plan et Chronologie exposent Format des dates et actualisent immédiatement", async () => {
  setLocale("fr");
  const root = new TFolder("Projet/Manuscrit");
  const settings = { projectFolder: root.path, projectMeta: { [root.path]: {} }, outlineCols: {}, outlineWidths: {}, collapsed: {} };
  const app = { vault: { getAbstractFileByPath: (p) => (p === root.path ? root : null) }, workspace: {} };

  let saves = 0;
  let renders = 0;
  const view = new BoardView({ app, contentEl: new FakeEl() }, {
    settings,
    saveSettings: async () => { saves += 1; },
    tagsOf: () => [],
    flattenFiles: () => [],
  });
  view.render = async () => { renders += 1; };

  for (const [mode, targetFormat] of [["board", "short"], ["outline", "iso"], ["timeline", "long"]]) {
    const menu = new Menu();
    view.buildModeOptionsMenu(menu, mode, {
      S: settings,
      meta: settings.projectMeta[root.path],
      manuscriptRoot: root,
      displayedFolder: root,
      wholeManuscript: false,
      planningField: "synopsis",
      workspaceFolder: null,
      filterActive: false,
      outlineColumns: { date: true },
      timelineResearchFolders: [],
    });

    const formatItem = menu.items.find((item) => !item.separator && item.title.startsWith(t("documentDate.format.menu")));
    assert.ok(formatItem, `Format des dates attendu dans le menu du mode ${mode}`);
    assert.ok(formatItem.submenu, `sous-menu natif attendu en mode ${mode}`);
    assert.equal(formatItem.submenu.items.length, 3);

    const choice = formatItem.submenu.items.find((item) => item.title.startsWith(t(`documentDate.format.${targetFormat}`)));
    assert.ok(choice);
    await choice.callback();
    assert.equal(workspaceDateDisplayFormat(app, settings, null, root), targetFormat);
  }
  assert.equal(saves, 3);
  assert.equal(renders, 3);
});

test("menu contextuel de l'en-tête Date du Plan expose les 3 formats (jamais sur les autres colonnes)", () => {
  setLocale("fr");
  const outline = new FakeEl();
  const applied = [];
  const sorted = [];
  const columns = [
    { id: "title", label: "Titre", defaultWidth: 200, minWidth: 100 },
    { id: "date", label: "Date", defaultWidth: 120, minWidth: 80 },
  ];
  renderOutlineHeaders(outline, columns, {
    order: [],
    sortColumn: null,
    sortDirection: null,
    sort: (id) => sorted.push(id),
    addColumnOptions: (menu) => menu.addItem((item) => item.setTitle("Colonnes affichées")),
    resize: () => {},
    saveOrder: () => {},
    dateDisplayFormat: "short",
    saveDateDisplayFormat: (fmt) => applied.push(fmt),
  });

  const headerCells = findAll(outline, (el) => el.classes.has("feuillets-col-head-cell"));
  const titleHead = headerCells.find((el) => el.attributes["data-column"] === "title");
  const dateHead = headerCells.find((el) => el.attributes["data-column"] === "date");

  // Colonne Titre : pas de format de date
  titleHead.trigger("contextmenu", { clientX: 10, clientY: 10 });
  assert.equal(Menu.lastShown.items.some((i) => i.title === t("documentDate.format.menu")), false);

  // Colonne Date : header + 3 formats avec état coché
  dateHead.trigger("contextmenu", { clientX: 50, clientY: 10 });
  const dateMenu = Menu.lastShown;
  assert.ok(dateMenu.items.some((i) => i.title === "Colonnes affichées"));
  assert.deepEqual(sorted, []);
  dateHead.trigger("click", { target: dateHead });
  assert.deepEqual(sorted, ["date"]);
  assert.ok(dateMenu.items.some((i) => i.title === t("documentDate.format.menu") && i.disabled));
  const shortItem = dateMenu.items.find((i) => !i.separator && i.title.startsWith("Court ("));
  const isoItem = dateMenu.items.find((i) => !i.separator && i.title.startsWith("ISO ("));
  assert.equal(shortItem.checked, true);
  assert.equal(isoItem.checked, false);
  isoItem.callback();
  assert.deepEqual(applied, ["iso"]);
});

/* ============ 6. Rendu effectif Plan et Chronologie sans modifier le YAML ============ */

test("Plan et Chronologie affichent les dates dans le format choisi sans modifier le YAML source", async () => {
  setLocale("fr");
  const root = new TFolder("Projet/Manuscrit");
  const scene = new TFile("Projet/Manuscrit/01.md");
  scene.__fm = { date: "2026-08-28 14:30" };
  const hist = new TFile("Projet/Manuscrit/02.md");
  hist.__fm = { date: "1789-07-14" };
  root.children = [scene, hist];
  scene.parent = root;
  hist.parent = root;

  const chronoFolder = new TFolder("Projet/Chronologie");
  const chronoFile = new TFile("Projet/Chronologie/Chronologie.md");
  chronoFolder.children = [chronoFile];
  chronoFile.parent = chronoFolder;

  const settings = {
    projectFolder: root.path,
    projectMeta: { [root.path]: { dateDisplayFormat: "short" } },
    collapsed: {},
    outlineWidths: {},
    outlineCols: { date: true },
    timelineOrder: "chrono",
    timelineTagFilter: "",
    timelineScale: "annee",
  };
  const { vault } = createFakeVault([root, scene, hist, chronoFolder, chronoFile]);
  const app = { vault, workspace: {} };

  const view = new BoardView({ app, contentEl: new FakeEl() }, {
    settings,
    getOrderedChildren: (folder) => folder.children,
    isFrontMatter: () => false,
    fmOf: (file) => file.__fm ?? {},
    shortTitleFor: (file) => file.basename,
    saveSettings: async () => {},
    flattenFiles: () => [scene, hist],
    tagsOf: () => [],
  });
  view.outlineColumns = { synopsis: false, pov: false, label: false, status: false, tags: false, date: true, words: false, goal: false };
  view._renderGen = 1;

  // Plan en format Court
  const planContainer = new FakeEl();
  await view.renderOutline(planContainer, root, () => {}, 1, { project: root, workspace: null });
  const planInputs = findAll(planContainer, (el) => el.classes.has("feuillets-document-date-input"));
  assert.deepEqual(planInputs.map((i) => i.value), ["28/08/26 14:30", "14/07/1789"]);

  // Passage en ISO : rendu immédiat sans altérer le YAML
  writeDateDisplayFormat(settings, root, null, "iso");
  const planIso = new FakeEl();
  await view.renderOutline(planIso, root, () => {}, 1, { project: root, workspace: null });
  const isoInputs = findAll(planIso, (el) => el.classes.has("feuillets-document-date-input"));
  assert.deepEqual(isoInputs.map((i) => i.value), ["2026-08-28 14:30", "1789-07-14"]);
  assert.equal(scene.__fm.date, "2026-08-28 14:30", "le YAML reste inchangé");

  // Chronologie (feuillets + entrées virtuelles de Chronologie.md) en format Court
  const timelineContainer = new FakeEl();
  await renderBoardTimeline(timelineContainer, root, {
    settings,
    dateDisplayFormat: "short",
    flattenFiles: () => [scene, hist],
    passesFilter: () => true,
    isFrontMatter: () => false,
    fm: (file) => file.__fm ?? {},
    getChronoFolders: () => [chronoFolder],
    tagsOf: () => [],
    readFile: async () => "<!-- feuillets:chronology-projection v1 -->\n## 2026-08-28 — Sommet\nTexte.\n",
    openFileRange: async () => {},
    shortTitleFor: (file) => file.basename,
    setFm: async () => {},
    rerenderAfterDateEdit: async () => {},
    makeClickToEditFmArea: () => new FakeEl(),
    openFile: () => {},
  });
  const timelineDates = [
    ...findAll(timelineContainer, (el) => el.classes.has("feuillets-document-date-input")).map((el) => el.value),
    ...findAll(timelineContainer, (el) => el.classes.has("feuillets-timeline-date-display") && el.tag === "div").map((el) => el.text),
  ];
  assert.ok(timelineDates.includes("14/07/1789"));
  assert.ok(timelineDates.includes("28/08/26 14:30"));
  assert.ok(timelineDates.includes("28/08/26"));

  // Aucune icône calendrier permanente dans la Chronologie (même contrat que le Plan)
  assert.equal(findAll(timelineContainer, (el) => el.classes.has("feuillets-document-date-trigger")).length, 0);
  const timelineInputs = findAll(timelineContainer, (el) => el.classes.has("feuillets-document-date-input"));
  assert.equal(timelineInputs.length, 2);
  for (const input of timelineInputs) {
    assert.equal(input.attributes["aria-haspopup"], "dialog");
    assert.equal(input.attributes["aria-expanded"], "false");
  }
  assert.equal(findAll(timelineContainer, (el) => el.classes.has("feuillets-timeline-dot")).length, 3);
});

/* ============ 7. Portabilité ZIP et .feuil ============ */

test("sauvegarde ZIP et paquet .feuil préservent dateDisplayFormat (projet + espaces de travail)", async () => {
  // 1) ZIP sous un projet renommé
  const source = new TFolder("Source");
  const target = new TFolder("Projet Copie");
  const ws = new TFolder("Projet Copie/Partie");
  const { vault, fileManager } = createFakeVault([source, target, ws]);
  const app = { vault, fileManager };
  const archivePath = await createProjectBackup(app, source, {
    projectMeta: {
      Source: {
        dateDisplayFormat: "short",
        folderWorkspaces: {
          Partie: { version: 1, dateDisplayFormat: "iso" },
          Absente: { version: 1, dateDisplayFormat: "short" },
        },
      },
    },
  });
  const bytes = await vault.readBinary(vault.getAbstractFileByPath(archivePath));
  const restored = await readBackupOutlineColumnOrder(bytes);
  assert.equal(restored.dateFormat.project, "short");
  assert.deepEqual(restored.dateFormat.workspaces, { Partie: "iso", Absente: "short" });

  const meta = { folderWorkspaces: { Partie: { version: 1, wordGoal: 1200 }, Obsolete: { version: 1, dateDisplayFormat: "iso" } } };
  applyBackupOutlineColumnOrder(app, target, meta, restored);
  assert.equal(meta.dateDisplayFormat, "short");
  assert.deepEqual(meta.folderWorkspaces, {
    Partie: { version: 1, wordGoal: 1200, dateDisplayFormat: "iso" },
  });

  // 2) Export / import .feuil
  const fProject = new TFolder("Roman");
  const fManuscript = new TFolder("Roman/Manuscrit");
  const fWs = new TFolder("Roman/Manuscrit/Partie");
  const fNote = new TFile("Roman/Manuscrit/Partie/01.md");
  fNote.bytes = new Uint8Array([65, 66]);
  fWs.children = [fNote];
  fNote.parent = fWs;
  fManuscript.children = [fWs];
  fWs.parent = fManuscript;
  fProject.children = [fManuscript];
  fManuscript.parent = fProject;
  const map = new Map([fProject, fManuscript, fWs, fNote].map((n) => [n.path, n]));

  const feuilSettings = {
    projectFolder: fManuscript.path,
    level1Role: "chapitres",
    orders: { Roman: ["Manuscrit"], "Roman/Manuscrit": ["Partie"] },
    folderPositions: {},
    folderGoals: {},
    projectMeta: {
      [fManuscript.path]: {
        title: "Roman",
        dateDisplayFormat: "iso",
        folderWorkspaces: {
          Partie: { version: 1, workspaceRoot: true, dateDisplayFormat: "short" },
        },
      },
    },
  };
  const feuilApp = {
    vault: {
      getAbstractFileByPath: (p) => map.get(p) ?? null,
      readBinary: async (item) => item.bytes.buffer.slice(0),
    },
    metadataCache: { getFileCache: () => ({ frontmatter: {} }) },
  };
  const exported = await buildFeuilProjectExportPlan(feuilApp, feuilSettings, "3.9.0", "p", "2026-11-29T12:00:00Z");
  const pkgBytes = await createFeuilProjectPackage(exported.manifest, exported.files, exported.directories);
  const importPlan = await buildFeuilProjectImportPlan(pkgBytes);

  const importedSettings = { projectFolder: "Autre/Manuscrit", projects: [], projectMeta: {}, orders: {}, folderPositions: {}, folderGoals: {} };
  applyFeuilProjectImportSettings(importedSettings, {
    projectRootPath: "RomanImport",
    manuscriptRootPath: "RomanImport/Manuscrit",
    externalResearchPaths: {},
    settingsPatch: {
      projectRootPath: "RomanImport",
      manuscriptRootPath: "RomanImport/Manuscrit",
      projectMeta: importPlan.manifest.project.meta,
      pathSettings: { orders: {}, folderPositions: {}, folderGoals: {} },
      narrativeState: { placeholders: {}, origins: {}, resolved: [] },
      structure: importPlan.manifest.project.structure,
    },
  });
  const importedMeta = importedSettings.projectMeta["RomanImport/Manuscrit"];
  assert.equal(importedMeta.dateDisplayFormat, "iso");
  assert.equal(importedMeta.folderWorkspaces.Partie.dateDisplayFormat, "short");
});
