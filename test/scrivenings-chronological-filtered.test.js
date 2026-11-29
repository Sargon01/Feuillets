import test from "node:test";
import assert from "node:assert/strict";
import { Menu, TFile, TFolder } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { t } from "../src/i18n/index.js";
import { createFakeVault } from "./helpers/fake-vault.js";
import {
  createFolderScope,
  createProjectScope,
  createSelectionScope,
  resolveCompileScopeFiles,
} from "../src/services/compile-scope.js";
import {
  formatContinuFilterSummary,
  hasActiveContinuFilter,
  mergedContinuSavedFilters,
  readContinuPreferences,
  resolveContinuDisplayFiles,
  writeContinuFilter,
  writeContinuOrder,
  writeContinuSavedFilters,
} from "../src/services/scrivenings-view-state.js";
import { normalizeSheetFilters } from "../src/services/sheet-filters.js";
import { ScriveningsView } from "../src/views/scrivenings-view.js";
import { BoardView } from "../src/views/board-view.js";
import { buildFeuilProjectExportPlan } from "../src/services/feuil-project-export.js";
import { createFeuilProjectPackage } from "../src/services/feuil-project-package.js";
import { buildFeuilProjectImportPlan } from "../src/services/feuil-project-import-plan.js";
import { applyFeuilProjectImportSettings } from "../src/services/feuil-project-import-settings.js";

let nextTimerId = 1;
const scheduledTimers = new Map();
globalThis.window = {
  requestAnimationFrame: () => 0,
  setTimeout: (fn) => {
    const id = nextTimerId++;
    scheduledTimers.set(id, fn);
    return id;
  },
  clearTimeout: (id) => {
    scheduledTimers.delete(id);
  },
};

function makeNode(path, content, fm = {}, tags = []) {
  const file = new TFile(path, content);
  file._fm = fm;
  file._tags = tags;
  return file;
}

function createProjectHarness() {
  const root = new TFolder("Projet/Manuscrit");
  const wsA = new TFolder("Projet/Manuscrit/DossierA");
  const wsB = new TFolder("Projet/Manuscrit/DossierB");

  const s1 = makeNode(
    "Projet/Manuscrit/DossierA/01-intro.md",
    "---\ndate: 2026-09-15\nstatus: draft\nlabel: blue\npov: Alice\ntags: [reunion]\ngoal: 10\n---\nUn deux trois quatre cinq[^1] [@dupont2024].\n\n[^1]: Note intro.",
    { date: "2026-09-15", status: "draft", label: "blue", pov: "Alice", tags: ["reunion"], goal: 10 },
    ["reunion"],
  );
  const s2 = makeNode(
    "Projet/Manuscrit/DossierA/02-antiquite.md",
    "---\ndate: 44 BC\nstatus: revised\nlabel: red\npov: Marc\ntags: [histoire]\ngoal: 5\n---\nIdes de Mars à Rome.",
    { date: "44 BC", status: "revised", label: "red", pov: "Marc", tags: ["histoire"], goal: 5 },
    ["histoire"],
  );
  const s3 = makeNode(
    "Projet/Manuscrit/DossierA/03-matin.md",
    "---\ndate: 2026-09-15T08:30\nstatus: draft\nlabel: blue\npov: Alice\ntags: [reunion, urgent]\ngoal: 4\n---\nRéunion matinale très importante.",
    { date: "2026-09-15T08:30", status: "draft", label: "blue", pov: "Alice", tags: ["reunion", "urgent"], goal: 4 },
    ["reunion", "urgent"],
  );
  const s4 = makeNode(
    "Projet/Manuscrit/DossierB/04-partielle.md",
    "---\ndate: 2026-09\nstatus: draft\nlabel: green\npov: Alice\n---\nDate partielle en septembre.",
    { date: "2026-09", status: "draft", label: "green", pov: "Alice" },
  );
  const s5 = makeNode(
    "Projet/Manuscrit/DossierB/05-sans-date.md",
    "---\nstatus: draft\n---\nFeuillet sans date.",
    { status: "draft" },
  );
  const s6 = makeNode(
    "Projet/Manuscrit/DossierB/06-invalide.md",
    "---\ndate: pas-une-date\nstatus: final\n---\nFeuillet à date invalide.",
    { date: "pas-une-date", status: "final" },
  );

  wsA.children = [s1, s2, s3];
  s1.parent = wsA;
  s2.parent = wsA;
  s3.parent = wsA;

  wsB.children = [s4, s5, s6];
  s4.parent = wsB;
  s5.parent = wsB;
  s6.parent = wsB;

  root.children = [wsA, wsB];
  wsA.parent = root;
  wsB.parent = root;

  const otherRoot = new TFolder("AutreProjet/Manuscrit");
  const otherFile = makeNode(
    "AutreProjet/Manuscrit/01.md",
    "---\ndate: 2026-09-10\nstatus: draft\n---\nAutre projet.",
    { date: "2026-09-10", status: "draft" },
  );
  otherRoot.children = [otherFile];
  otherFile.parent = otherRoot;

  const allNodes = [root, wsA, wsB, s1, s2, s3, s4, s5, s6, otherRoot, otherFile];
  const { vault } = createFakeVault(allNodes);

  const listeners = new Map();
  const metadataCache = {
    getFileCache: (file) => ({
      frontmatter: file._fm ?? {},
      tags: (file._tags ?? []).map((tag) => ({ tag: `#${tag}` })),
    }),
    on: (event, cb) => {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(cb);
      return { event, cb };
    },
    trigger: (event, ...args) => {
      for (const cb of listeners.get(event) ?? []) cb(...args);
    },
  };

  const app = {
    vault,
    metadataCache,
    workspace: { setActiveLeaf: () => {}, getLeavesOfType: () => [], getLeaf: () => null, revealLeaf: async () => {} },
  };

  const settings = {
    projectFolder: root.path,
    tolerance: 0,
    wordGoal: 0,
    orders: {
      [root.path]: [wsA.name, wsB.name],
      [wsA.path]: [s1.basename, s2.basename, s3.basename],
      [wsB.path]: [s4.basename, s5.basename, s6.basename],
    },
    folderPositions: {},
    compileFileName: "Manuscrit.md",
    projectMeta: {
      [root.path]: {
        folderWorkspaces: {
          DossierA: { version: 1, workspaceRoot: true },
          DossierB: { version: 1, workspaceRoot: true },
        },
      },
      [otherRoot.path]: {},
    },
  };

  return { root, wsA, wsB, s1, s2, s3, s4, s5, s6, otherRoot, otherFile, app, settings, vault, metadataCache };
}

function createViewHarness(h) {
  let savedCount = 0;
  const closedRewrites = [];
  const plugin = {
    app: h.app,
    settings: h.settings,
    saveSettings: async () => { savedCount++; },
    updateStatusBar: () => {},
    rewriteHistory: {
      observe: () => {},
      close: async (file) => { closedRewrites.push(file.path); },
    },
  };
  const leaf = { app: h.app, contentEl: null, openFile: async () => {} };
  const view = new ScriveningsView(leaf, plugin);
  const mounts = { mount: 0, destroy: 0 };
  view.mountEditor = () => { mounts.mount++; };
  view.destroyEditor = () => { mounts.destroy++; };
  return { view, plugin, mounts, closedRewrites, getSavedCount: () => savedCount };
}

/* ============ 1. Fonctionnement historique sans filtre ni tri ============ */

test("Continu sans filtre ni tri chronologique conserve exactement l'ordre du Classeur", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);

  const ok = await view.openScope(scope);

  assert.equal(ok, true);
  assert.deepEqual(view.getMemberPaths(), [
    h.s1.path, h.s2.path, h.s3.path, h.s4.path, h.s5.path, h.s6.path,
  ]);
  assert.equal(view.displayState.filterActive, false);
  assert.equal(view.displayState.orderActive, false);
  assert.equal(view.displayState.order, "binder");
});

/* ============ 2. Les trois ordres d'affichage + intégrité Classeur/Export ============ */

test("ordres chronologiques croissant et décroissant réutilisent le comparateur partagé (partielles, heures, historiques, absentes/invalides)", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  const binderBefore = resolveCompileScopeFiles(h.app, h.settings, scope).map((f) => f.path);
  const ordersSnapshotBefore = JSON.stringify(h.settings.orders);

  await view.openScope(scope);

  // Croissant : 44 BC -> 2026-09 (partielle) -> 2026-09-15 (sans heure) -> 2026-09-15T08:30 -> sans date -> invalide (ordre Classeur en fin)
  await view.setDisplayOrder("date-asc");
  assert.deepEqual(view.getMemberPaths(), [
    h.s2.path, h.s4.path, h.s1.path, h.s3.path, h.s5.path, h.s6.path,
  ]);
  assert.equal(view.displayState.orderActive, true);
  assert.equal(view.displayState.order, "date-asc");

  // Décroissant : 2026-09-15T08:30 -> 2026-09-15 -> 2026-09 -> 44 BC -> sans date -> invalide (toujours en fin, ordre Classeur)
  await view.setDisplayOrder("date-desc");
  assert.deepEqual(view.getMemberPaths(), [
    h.s3.path, h.s1.path, h.s4.path, h.s2.path, h.s5.path, h.s6.path,
  ]);

  // Retour ordre du Classeur
  await view.setDisplayOrder("binder");
  assert.deepEqual(view.getMemberPaths(), binderBefore);
  assert.equal(view.displayState.orderActive, false);

  // Intégrité absolue du Classeur et des exports (compile-scope)
  assert.deepEqual(resolveCompileScopeFiles(h.app, h.settings, scope).map((f) => f.path), binderBefore);
  assert.equal(JSON.stringify(h.settings.orders), ordersSnapshotBefore);
});

/* ============ 3. Combinaisons de critères & filtres temporels dynamiques ============ */

test("combinaisons de critères (statut + label + pov + tag + progression + date personnalisée)", async () => {
  const h = createProjectHarness();
  const scope = createProjectScope(h.root.path);

  // status=draft + label=blue + pov=Alice + tag=urgent => seul s3
  const combined = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "binder", criteria: normalizeSheetFilters("continu", { status: "draft", label: "blue", pov: "Alice", tag: "urgent" }) },
  );
  assert.deepEqual(combined.files.map((f) => f.path), [h.s3.path]);
  assert.equal(combined.baseFiles.length, 6);

  // progression : s1 a 8 mots pour objectif 10 (under), s3 a 4 mots pour objectif 4 (hit)
  const hitOnly = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "binder", criteria: normalizeSheetFilters("continu", { status: "draft", progress: "hit" }) },
  );
  assert.deepEqual(hitOnly.files.map((f) => f.path), [h.s3.path]);

  // filtre temporel personnalisé (plage incluant 44 BC)
  const customDate = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "date-asc", criteria: normalizeSheetFilters("continu", { date: { kind: "custom", from: "50 BC", to: "1 BC" } }) },
  );
  assert.deepEqual(customDate.files.map((f) => f.path), [h.s2.path]);
});

test("filtres temporels dynamiques (today, past, missing, invalid)", async () => {
  const h = createProjectHarness();
  const scope = createProjectScope(h.root.path);
  const now = new Date(2026, 8, 15, 12, 0, 0); // 15 septembre 2026

  const today = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "date-asc", criteria: normalizeSheetFilters("continu", { date: { kind: "today" } }) },
    { now },
  );
  assert.deepEqual(today.files.map((f) => f.path), [h.s1.path, h.s3.path]);

  const past = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "date-asc", criteria: normalizeSheetFilters("continu", { date: { kind: "past" } }) },
    { now },
  );
  assert.deepEqual(past.files.map((f) => f.path), [h.s2.path]);

  const missing = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "binder", criteria: normalizeSheetFilters("continu", { date: { kind: "missing" } }) },
    { now },
  );
  assert.deepEqual(missing.files.map((f) => f.path), [h.s5.path]);

  const invalid = await resolveContinuDisplayFiles(
    h.app,
    h.settings,
    scope,
    { order: "binder", criteria: normalizeSheetFilters("continu", { date: { kind: "invalid" } }) },
    { now },
  );
  assert.deepEqual(invalid.files.map((f) => f.path), [h.s6.path]);
});

/* ============ 4. Filtres enregistrés (Continu + Plan partagés) ============ */

test("les filtres enregistrés du Plan sont disponibles dans le Continu sans muter le Plan et nomment le résumé", () => {
  const h = createProjectHarness();
  const boardCriteria = normalizeSheetFilters("board", { status: "draft", pov: "Alice" });
  h.settings.projectMeta[h.root.path].sheetFilters = {
    board: { active: normalizeSheetFilters("board"), saved: [{ name: "Scènes d'Alice", criteria: boardCriteria }] },
  };

  const merged = mergedContinuSavedFilters(h.settings, h.root.path);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, "Scènes d'Alice");
  assert.equal(formatContinuFilterSummary(boardCriteria, merged), "Scènes d'Alice");

  // Enregistrer un filtre propre au Continu ne modifie pas board.saved
  const continuCriteria = normalizeSheetFilters("continu", { date: { kind: "today" } });
  writeContinuSavedFilters(h.settings, h.root.path, [{ name: "Aujourd'hui", criteria: continuCriteria }]);
  assert.equal(h.settings.projectMeta[h.root.path].sheetFilters.board.saved.length, 1);
  assert.equal(mergedContinuSavedFilters(h.settings, h.root.path).length, 2);
});

/* ============ 5. Changement de filtre/tri en cours d'écriture + sécurité ============ */

test("changer de filtre ou d'ordre en cours d'écriture sauvegarde les modifications, conserve le curseur et ferme l'historique des segments exclus", async () => {
  const h = createProjectHarness();
  const { view, closedRewrites } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);

  // Modification non enregistrée dans s1 (avec note de bas de page et citation)
  const s1Seg = view.session.document.segments.find((seg) => seg.path === h.s1.path);
  view.session.handleChanges([
    { from: s1Seg.from, to: s1Seg.to, insert: "Texte révisé[^1] [@dupont2024].\n\n[^1]: Note intro." },
  ]);
  assert.equal(view.session.dirtyCount, 1);

  // Simuler un éditeur CodeMirror avec focus et curseur dans s3 (03-matin.md), aligné sur le document vivant
  const s3Seg = view.session.document.segments.find((seg) => seg.path === h.s3.path);
  const dispatched = [];
  let focusCalls = 0;
  view.getScrollAnchor = () => null;
  view.cm = {
    hasFocus: true,
    state: { selection: { main: { from: s3Seg.from + 3, to: s3Seg.from + 8, anchor: s3Seg.from + 3, head: s3Seg.from + 8, empty: false } } },
    dispatch: (spec) => dispatched.push(spec),
    focus: () => { focusCalls++; },
    destroy: () => {},
  };
  view.mountEditor = () => {
    // Recrée un faux cm minimal après recomposition pour recevoir la restauration du curseur
    view.cm = {
      hasFocus: false,
      state: { selection: { main: { from: 0, to: 0, anchor: 0, head: 0, empty: true } } },
      dispatch: (spec) => dispatched.push(spec),
      focus: () => { focusCalls++; },
      destroy: () => {},
    };
  };

  // Filtrer pour garder uniquement s1 et s3 (status=draft, label=blue) en ordre décroissant
  const ok = await view.applyFilterCriteria({ status: "draft", label: "blue" });
  assert.equal(ok, true);
  assert.equal(view.session.dirtyCount, 0);

  // Vérifier que le contenu modifié + YAML + note de bas de page + citation sont bien écrits sur disque
  const savedS1 = await h.vault.read(h.s1);
  assert.ok(savedS1.startsWith("---\ndate: 2026-09-15\n"), "le frontmatter YAML est préservé");
  assert.ok(savedS1.includes("Texte révisé[^1] [@dupont2024]."));
  assert.ok(savedS1.includes("[^1]: Note intro."));

  // Vérifier que les segments exclus ont fermé leur rewriteHistory, mais PAS s1 ni s3
  assert.ok(closedRewrites.includes(h.s2.path));
  assert.ok(closedRewrites.includes(h.s4.path));
  assert.ok(!closedRewrites.includes(h.s1.path));
  assert.ok(!closedRewrites.includes(h.s3.path));

  // Vérifier la restauration du curseur dans s3 et du focus
  const s3After = view.session.document.segments.find((seg) => seg.path === h.s3.path);
  const selectionDispatch = dispatched.find((spec) => spec && spec.selection);
  assert.deepEqual(selectionDispatch, { selection: { anchor: s3After.from + 3, head: s3After.from + 8 } });
  assert.equal(focusCalls, 1);
});

test("sécurité : un conflit externe bloque le changement de filtre ou d'ordre sans perte ni modification des préférences", async () => {
  const h = createProjectHarness();
  const { view, mounts } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);
  const mountsBefore = mounts.mount;

  const doc = view.session.document;
  view.session.handleChanges([{ from: 0, to: doc.segments[0].to, insert: "Texte local précieux" }]);
  h.s1.content = "Conflit externe disque";

  const okOrder = await view.setDisplayOrder("date-asc");
  assert.equal(okOrder, false);
  assert.equal(view.session.document.segments[0].body, "Texte local précieux");
  assert.equal(h.settings.projectMeta[h.root.path].continuOrder, undefined, "la préférence d'ordre n'a pas été mutée");
  assert.equal(mounts.mount, mountsBefore);

  const okFilter = await view.applyFilterCriteria({ status: "revised" });
  assert.equal(okFilter, false);
  assert.equal(hasActiveContinuFilter(readContinuPreferences(h.app, h.settings, scope).criteria), false);
});

/* ============ 6. Actualisation différée sur changement de métadonnées ============ */

test("actualisation différée : attend la fin des modifications locales non enregistrées avant de réévaluer le filtre", async () => {
  const h = createProjectHarness();
  const { view, mounts } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);
  await view.applyFilterCriteria({ status: "draft" });
  assert.deepEqual(view.getMemberPaths(), [h.s1.path, h.s3.path, h.s4.path, h.s5.path]);
  const mountsAfterFilter = mounts.mount;

  // Simuler une modification locale en cours dans s1
  const seg = view.session.document.segments[0];
  view.session.handleChanges([{ from: seg.from, to: seg.to, insert: "Édition avant changement de statut" }]);
  assert.equal(view.session.dirtyCount, 1);

  // Le statut de s1 change en "final" dans les métadonnées (l'exclurait du filtre "draft")
  h.s1._fm = { ...h.s1._fm, status: "final" };
  view.scheduleMetadataRefresh();

  // Tant que dirtyCount > 0, aucune recomposition ne doit se produire
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(mounts.mount, mountsAfterFilter, "aucune recomposition pendant qu'un segment est dirty");
  assert.ok(view.hasMember(h.s1.path), "s1 reste présent jusqu'à la sauvegarde");

  // Une fois flush() terminé, l'édition est écrite sur disque et la sélection s'actualise automatiquement
  await view.flushPendingWrites();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await h.vault.read(h.s1)).includes("Édition avant changement de statut"), true);
  assert.deepEqual(view.getMemberPaths(), [h.s3.path, h.s4.path, h.s5.path]);
});

test("changement de métadonnées sans impact sur la liste ni l'ordre ne déclenche aucun rechargement inutile", async () => {
  const h = createProjectHarness();
  const { view, mounts } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);
  await view.setDisplayOrder("date-asc");
  const mountsBefore = mounts.mount;

  // Changement d'un champ neutre (ex. synopsis)
  h.s1._fm = { ...h.s1._fm, synopsis: "Nouveau synopsis" };
  view.scheduleMetadataRefresh();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(mounts.mount, mountsBefore, "aucun remontage inutile");
});

/* ============ 7. Persistance et indépendance projets / espaces de travail ============ */

test("préférences strictement indépendantes entre projets et entre espaces de travail", () => {
  const h = createProjectHarness();
  const projectScope = createProjectScope(h.root.path);
  const wsAScope = createFolderScope(h.root.path, h.wsA.path);
  const wsBScope = createFolderScope(h.root.path, h.wsB.path);
  const otherScope = createProjectScope(h.otherRoot.path);

  writeContinuOrder(h.app, h.settings, projectScope, "date-asc");
  writeContinuFilter(h.app, h.settings, projectScope, { status: "draft" });

  writeContinuOrder(h.app, h.settings, wsAScope, "date-desc");
  writeContinuFilter(h.app, h.settings, wsAScope, { pov: "Alice" });

  writeContinuOrder(h.app, h.settings, wsBScope, "binder");

  assert.equal(readContinuPreferences(h.app, h.settings, projectScope).order, "date-asc");
  assert.equal(readContinuPreferences(h.app, h.settings, projectScope).criteria.status, "draft");

  assert.equal(readContinuPreferences(h.app, h.settings, wsAScope).order, "date-desc");
  assert.equal(readContinuPreferences(h.app, h.settings, wsAScope).criteria.pov, "Alice");

  assert.equal(readContinuPreferences(h.app, h.settings, wsBScope).order, "binder");

  // L'autre projet reste vierge
  assert.equal(readContinuPreferences(h.app, h.settings, otherScope).order, "binder");
  assert.equal(hasActiveContinuFilter(readContinuPreferences(h.app, h.settings, otherScope).criteria), false);
});

/* ============ 8. État vide explicite ============ */

test("un filtre ne correspondant à aucun feuillet expose un état vide explicite et permet la réinitialisation", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);

  await view.applyFilterCriteria({ tag: "inexistant" });
  assert.deepEqual(view.getMemberPaths(), []);
  assert.equal(view.displayState.filterActive, true);
  assert.equal(view.displayState.baseFiles.length, 6);
  assert.equal(view.displayState.files.length, 0);

  await view.resetDisplayControls();
  assert.equal(view.getMemberPaths().length, 6);
  assert.equal(view.displayState.filterActive, false);
  assert.equal(view.displayState.orderActive, false);
});

/* ============ 9. Ouverture depuis le Plan dans le Continu ============ */

test("openPlanInContinu transfère la portée, les filtres actifs et le tri chronologique du Plan vers le Continu", async () => {
  const h = createProjectHarness();
  const { view, plugin, getSavedCount } = createViewHarness(h);
  h.app.workspace.getLeavesOfType = () => [{ view }];

  const board = Object.create(BoardView.prototype);
  board.app = h.app;
  board.plugin = plugin;
  board.outlineSortColumn = "date";
  board.outlineSortDirection = "desc";

  const criteria = normalizeSheetFilters("board", { status: "draft", date: { kind: "thisWeek" } });
  await board.openPlanInContinu(h.root, h.wsA, false, criteria);

  assert.equal(getSavedCount(), 1);
  assert.deepEqual(view.compileScope, createFolderScope(h.root.path, h.wsA.path));
  const prefs = readContinuPreferences(h.app, h.settings, view.compileScope);
  assert.equal(prefs.order, "date-desc");
  assert.equal(prefs.criteria.status, "draft");
  assert.deepEqual(prefs.criteria.date, { kind: "thisWeek" });
});

/* ============ 10. Cohérence .feuil (export / import) ============ */

test("export et import .feuil préservent l'ordre chronologique, les filtres Continu et les overrides d'espaces de travail", async () => {
  const root = new TFolder("Projet/Manuscrit");
  const ws = new TFolder("Projet/Manuscrit/Chapitres");
  const note = new TFile("Projet/Manuscrit/Chapitres/01.md");
  note.bytes = new Uint8Array([65, 66]);
  ws.children = [note];
  note.parent = ws;
  root.children = [ws];
  ws.parent = root;
  const project = new TFolder("Projet");
  project.children = [root];
  root.parent = project;
  const map = new Map([project, root, ws, note].map((node) => [node.path, node]));

  const continuActive = normalizeSheetFilters("continu", { status: "draft", date: { kind: "thisWeek" } });
  const continuSaved = [{ name: "Semaine en brouillon", criteria: continuActive }];
  const wsFilter = normalizeSheetFilters("continu", { pov: "Alice" });
  const settings = {
    projectFolder: root.path,
    level1Role: "chapitres",
    orders: { Projet: ["Manuscrit"], "Projet/Manuscrit": ["Chapitres"] },
    folderPositions: {},
    folderGoals: {},
    projectMeta: {
      [root.path]: {
        title: "Essai",
        continuOrder: "date-desc",
        sheetFilters: {
          continu: { active: continuActive, saved: continuSaved },
        },
        folderWorkspaces: {
          Chapitres: { version: 1, workspaceRoot: true, continuOrder: "date-asc", continuFilter: wsFilter },
        },
      },
    },
  };
  const app = {
    vault: {
      getAbstractFileByPath: (p) => map.get(p) ?? null,
      readBinary: async (item) => item.bytes.buffer.slice(0),
    },
    metadataCache: { getFileCache: () => ({ frontmatter: {} }) },
  };

  const exportPlan = await buildFeuilProjectExportPlan(app, settings, "2.8.0", "p", "2026-11-29T10:00:00Z");
  const bytes = await createFeuilProjectPackage(exportPlan.manifest, exportPlan.files, exportPlan.directories);
  const importPlan = await buildFeuilProjectImportPlan(bytes);

  assert.equal(importPlan.manifest.project.meta.continuOrder, "date-desc");
  assert.deepEqual(importPlan.manifest.project.meta.sheetFilters.continu.active, continuActive);
  assert.deepEqual(importPlan.manifest.project.meta.sheetFilters.continu.saved, continuSaved);
  assert.equal(importPlan.manifest.project.meta.folderWorkspaces.Chapitres.continuOrder, "date-asc");
  assert.deepEqual(importPlan.manifest.project.meta.folderWorkspaces.Chapitres.continuFilter, wsFilter);

  const importedSettings = { projectFolder: "Autre/Manuscrit", projects: [], projectMeta: {}, orders: {}, folderPositions: {}, folderGoals: {} };
  applyFeuilProjectImportSettings(importedSettings, {
    projectRootPath: "Copie",
    manuscriptRootPath: "Copie/Manuscrit",
    externalResearchPaths: {},
    settingsPatch: {
      projectRootPath: "Copie",
      manuscriptRootPath: "Copie/Manuscrit",
      projectMeta: importPlan.manifest.project.meta,
      pathSettings: { orders: {}, folderPositions: {}, folderGoals: {} },
      narrativeState: { placeholders: {}, origins: {}, resolved: [] },
      structure: importPlan.manifest.project.structure,
    },
  });

  const importedMeta = importedSettings.projectMeta["Copie/Manuscrit"];
  assert.equal(importedMeta.continuOrder, "date-desc");
  assert.deepEqual(importedMeta.sheetFilters.continu.active, continuActive);
  assert.deepEqual(importedMeta.sheetFilters.continu.saved, continuSaved);
  assert.equal(importedMeta.folderWorkspaces.Chapitres.continuOrder, "date-asc");
  assert.deepEqual(importedMeta.folderWorkspaces.Chapitres.continuFilter, wsFilter);
});

/* ============ 11. Accès via menu contextuel Continu et menu d'onglet ============ */

test("menu contextuel Continu : conserve toutes les commandes existantes et expose Filtrer + Ordre d'affichage", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);

  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.app = h.app;
  plugin.settings = h.settings;
  plugin.getProjectFolder = () => h.root;
  plugin.annotationMenuStyle = "highlight";
  plugin.annotationMenuColor = "yellow";
  plugin.openCaptureIdeaModal = () => {};

  const seg = view.session.document.segments[0];
  const fakeEditorView = {
    state: {
      doc: { length: seg.body.length, sliceString: (f, t2 = seg.body.length) => seg.body.slice(f, t2) },
      selection: { main: { from: 0, to: 0, empty: true } },
      field: () => false,
    },
    dispatch: () => {},
    focus: () => {},
  };
  view.cm = fakeEditorView;
  view.resolveEditorContext = () => ({
    file: seg.file,
    segment: seg,
    compositeOffset: 0,
    bodyOffset: 0,
    fileOffset: seg.frontmatter.length,
  });

  plugin.showScriveningsContextMenu(view, { clientX: 100, clientY: 120 });
  const menu = Menu.lastShown;
  assert.ok(menu);
  const titles = menu.items.map((i) => (i.separator ? "---" : i.title));
  assert.deepEqual(titles, [
    t("editorMenu.cut"),
    t("editorMenu.copy"),
    t("editorMenu.paste"),
    "---",
    t("editorMenu.footnote"),
    t("editorMenu.annotation"),
    t("editorMenu.captureIdea"),
    "---",
    t("editorMenu.reorderParagraphs"),
    t("editorMenu.showFormattingMarks"),
    "---",
    t("scrivenings.filter.tooltip"),
    t("scrivenings.order.tooltip"),
  ]);

  // Le sous-menu Ordre d'affichage expose les 3 ordres et applique le tri choisi
  const orderItem = menu.items.find((i) => i.title === t("scrivenings.order.tooltip"));
  assert.ok(orderItem.submenu, "Ordre d'affichage doit exposer un sous-menu natif sur bureau");
  const subTitles = orderItem.submenu.items.map((i) => i.title);
  assert.deepEqual(subTitles, [
    t("scrivenings.order.binder"),
    t("scrivenings.order.dateAsc"),
    t("scrivenings.order.dateDesc"),
  ]);
  assert.equal(orderItem.submenu.items[0].checked, true);

  // Clic sur Filtrer les feuillets ouvre le menu complet de filtrage par catégories
  const filterItem = menu.items.find((i) => i.title === t("scrivenings.filter.tooltip"));
  filterItem.callback();
  const filterMenu = Menu.lastShown;
  assert.notEqual(filterMenu, menu);
  assert.ok(filterMenu.items.some((i) => i.title === t("board.col.date")));
  assert.ok(filterMenu.items.some((i) => i.title === t("board.col.status")));
});

test("menu natif de l'onglet (onPaneMenu) : expose Filtrer + Ordre d'affichage et reflète l'état actif", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);
  await view.applyFilterCriteria({ pov: "Alice" });
  await view.setDisplayOrder("date-desc");

  const paneMenu = new Menu();
  view.onPaneMenu(paneMenu, "tab-header");

  const filterItem = paneMenu.items.find((i) => !i.separator && i.title.startsWith(t("scrivenings.filter.tooltip")));
  const orderItem = paneMenu.items.find((i) => !i.separator && i.title.startsWith(t("scrivenings.order.tooltip")));
  assert.ok(filterItem, "Filtrer les feuillets présent dans le menu de l'onglet");
  assert.ok(filterItem.title.includes("Alice"), "résumé du filtre actif visible");
  assert.equal(filterItem.checked, true);

  assert.ok(orderItem, "Ordre d'affichage présent dans le menu de l'onglet");
  assert.ok(orderItem.title.includes(t("scrivenings.order.badgeDesc")));
  assert.ok(orderItem.submenu);
  assert.equal(orderItem.submenu.items[2].checked, true);

  // Sans MouseEvent (ex. activation clavier dans onPaneMenu), l'ouverture du menu filtre fonctionne via showAtPosition
  filterItem.callback();
  assert.ok(Menu.lastShown.items.some((i) => i.title === t("board.col.date")));

  // Repli sans sous-menu natif (tactile / mobile)
  Menu.disableSubmenus = true;
  try {
    const mobileMenu = new Menu();
    view.onPaneMenu(mobileMenu, "more-options");
    const mobileOrder = mobileMenu.items.find((i) => !i.separator && i.title.startsWith(t("scrivenings.order.tooltip")));
    assert.ok(mobileOrder);
    assert.equal(mobileOrder.checked, true);
    mobileOrder.callback();
    assert.ok(Menu.lastShown.items.some((i) => i.title === t("scrivenings.order.dateAsc")));
  } finally {
    Menu.disableSubmenus = false;
  }
});

test("les méthodes de métadonnées du vrai plugin gardent leur contexte lors des commandes Continu", async () => {
  const h = createProjectHarness();
  const { view, plugin } = createViewHarness(h);
  for (const name of ["fmOf", "labelsOf", "tagsOf"]) plugin[name] = FeuilletsPlugin.prototype[name];
  await view.openScope(createProjectScope(h.root.path));
  await view.applyFilterCriteria({ status: "draft", label: "blue", tag: "urgent" });
  assert.deepEqual(view.getMemberPaths(), [h.s3.path]);
  await view.applyFilterCriteria({}, true);
  await view.setDisplayOrder("date-desc");
  assert.deepEqual(view.getMemberPaths().slice(0, 2), [h.s3.path, h.s1.path]);
});

test("la disposition Obsidian reconstruit le périmètre et son filtre sur une nouvelle instance", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  const scope = createSelectionScope(h.root.path, [h.s1.path, h.s2.path, h.s3.path]);
  await view.openScope(scope);
  await view.applyFilterCriteria({ status: "draft" });
  await view.setDisplayOrder("date-asc");

  const state = JSON.parse(JSON.stringify(view.getState()));
  const { view: restored } = createViewHarness(h);
  await restored.setState(state, {});
  assert.deepEqual(restored.compileScope, scope);
  assert.deepEqual(restored.getMemberPaths(), [h.s1.path, h.s3.path]);
  assert.match(restored.session.document.text, /Réunion matinale/);
});

test("remplacer ou réinitialiser les critères efface aussi une date précédemment active", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  await view.openScope(createProjectScope(h.root.path));
  await view.applyFilterCriteria({ date: { kind: "missing" } });
  assert.deepEqual(view.getMemberPaths(), [h.s5.path]);
  await view.applyFilterCriteria({ status: "revised" }, true);
  assert.deepEqual(view.getMemberPaths(), [h.s2.path]);
  await view.applyFilterCriteria({ date: { kind: "missing" } });
  await view.resetDisplayControls();
  assert.equal(view.getMemberPaths().length, 6);
});

test("une lecture en échec conserve l'éditeur et les préférences", async () => {
  const h = createProjectHarness();
  const { view, mounts, getSavedCount } = createViewHarness(h);
  const scope = createProjectScope(h.root.path);
  await view.openScope(scope);
  const initial = view.session.document;
  const destroyed = mounts.destroy;
  h.vault.read = async () => { throw new Error("Lecture indisponible"); };
  assert.equal(await view.setDisplayOrder("date-desc"), false);
  assert.equal(view.session.document, initial);
  assert.equal(mounts.destroy, destroyed);
  assert.equal(getSavedCount(), 0);
  assert.equal(readContinuPreferences(h.app, h.settings, scope).order, "binder");
});

test("une fermeture imposée conserve la frappe en conflit dans les brouillons du projet", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  await view.openScope(createProjectScope(h.root.path));
  const segment = view.session.document.segments[0];
  view.session.handleChanges([{ from: segment.from, to: segment.to, insert: "Frappe à récupérer" }]);
  h.s1.content = "Version concurrente";

  await view.onClose();

  assert.equal(await h.vault.read(h.s1), "Version concurrente");
  const recovered = h.vault.getFiles().find(file => file.basename.includes("récupération Continu"));
  assert.ok(recovered);
  assert.match(await h.vault.read(recovered), /Frappe à récupérer/);
});

test("une sélection entre espaces garde les préférences du projet", async () => {
  const h = createProjectHarness();
  const { view, plugin } = createViewHarness(h);
  plugin.getWorkspaceFolder = () => h.wsA;
  await view.openScope(createFolderScope(h.root.path, h.wsA.path));
  await view.applyFilterCriteria({ status: "revised" });
  await view.openScope(createSelectionScope(h.root.path, [h.s1.path, h.s4.path]));
  assert.deepEqual(view.getMemberPaths(), [h.s1.path, h.s4.path]);
});

test("un changement de tri au début du Continu affiche le nouveau premier feuillet", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  view.mountEditor = () => {
    view.cm = {
      scrollDOM: { scrollTop: 0 },
      state: { selection: { main: { from: 0, to: 0 } } },
      dispatch: () => {},
    };
  };
  await view.openScope(createSelectionScope(h.root.path, [h.s1.path, h.s2.path, h.s3.path]));
  view.getScrollAnchor = () => ({ path: h.s1.path, progress: 0 });
  view.scrollToAnchor = async () => { view.cm.scrollDOM.scrollTop = 700; };

  for (const [order, paths] of [
    ["date-asc", [h.s2.path, h.s1.path, h.s3.path]],
    ["date-desc", [h.s3.path, h.s1.path, h.s2.path]],
    ["binder", [h.s1.path, h.s2.path, h.s3.path]],
  ]) {
    assert.equal(await view.setDisplayOrder(order), true);
    assert.deepEqual(view.getMemberPaths(), paths);
    assert.equal(view.cm.scrollDOM.scrollTop, 0, order);
  }
});

test("un changement de tri en cours de lecture restaure l'ancre du feuillet visible", async () => {
  const h = createProjectHarness();
  const { view } = createViewHarness(h);
  await view.openScope(createProjectScope(h.root.path));
  view.cm = {
    scrollDOM: { scrollTop: 120 },
    state: { selection: { main: { from: 0, to: 0 } } },
    dispatch: () => {},
  };
  view.getScrollAnchor = () => ({ path: h.s1.path, progress: 0.4 });
  const restored = [];
  view.scrollToAnchor = async (...args) => { restored.push(args); };

  assert.equal(await view.setDisplayOrder("date-asc"), true);
  assert.deepEqual(restored, [[h.s1.path, 0.4]]);
});
