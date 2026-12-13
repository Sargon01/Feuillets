import assert from "node:assert/strict";
import test from "node:test";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { ResearchView } from "../src/views/research-view.js";
import { researchGroupCollapseKey } from "../src/views/base-feuillets-view.js";
import { remapFeuilletsPathReferences } from "../src/carnet/core/path-reference-maintenance.js";
import { PROJECT_MODES } from "../src/utils/project-modes.js";

class FakeElement {
  constructor(options = {}) {
    this.parent = null;
    this.children = [];
    this.classes = new Set();
    this.text = options.text ?? "";
    this.value = "";
    this.attrs = new Map();
    this.style = {};
    this.scrollTop = 0;
    this.selectionStart = null;
    this.selectionEnd = null;
    this.hidden = false;
    this.events = new Map();
  }
  addClass(cls) {
    for (const part of String(cls).split(/\s+/)) if (part) this.classes.add(part);
  }
  removeClass(cls) {
    for (const part of String(cls).split(/\s+/)) if (part) this.classes.delete(part);
  }
  createDiv(options = {}) {
    const child = new FakeElement(options);
    child.parent = this;
    if (options.cls) child.addClass(options.cls);
    this.children.push(child);
    return child;
  }
  createEl(tag, options = {}) {
    const child = new FakeElement(options);
    child.parent = this;
    child.tag = tag;
    if (options.cls) child.addClass(options.cls);
    this.children.push(child);
    return child;
  }
  createSpan(options = {}) { return this.createEl("span", options); }
  find(selector) {
    const cls = selector.startsWith(".") ? selector.slice(1) : "";
    for (const child of this.children) {
      if (cls && child.classes.has(cls)) return child;
      const nested = child.find(selector);
      if (nested) return nested;
    }
    return null;
  }
  querySelector(selector) { return this.find(selector); }
  querySelectorAll(selector) {
    const out = [];
    const match = (el) => {
      if (selector.startsWith(".")) return el.classes.has(selector.slice(1));
      if (selector.startsWith("[") && selector.endsWith("]")) {
        const expr = selector.slice(1, -1);
        if (expr.includes("=")) {
          const [k, raw] = expr.split("=");
          return el.attrs.get(k) === raw.replace(/^["']|["']$/g, "");
        }
        return el.attrs.has(expr);
      }
      return false;
    };
    const walk = (el) => {
      for (const child of el.children) {
        if (match(child)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  focus() {}
  setSelectionRange() {}
  addEventListener(type, cb) { this.events.set(type, cb); }
  setText(text) { this.text = String(text); }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.get(name); }
  setAttr(name, value) { this.setAttribute(name, value); }
  getAttr(name) { return this.getAttribute(name); }
  hide() { this.hidden = true; }
  show() { this.hidden = false; }
  empty() { this.children = []; }
  contains() { return false; }
  setCssStyles() {}
}

function makeLibreFixture() {
  const project = new TFolder("Libre");
  const spaceEns = new TFolder("Libre/Espace Enseignement");
  const coursFile = new TFile("Libre/Espace Enseignement/Cours.md", "");
  const spaceRech = new TFolder("Libre/Espace Recherche");
  const articleFile = new TFile("Libre/Espace Recherche/Article.md", "");
  const spaceBeta = new TFolder("Libre/Espace Bêta");
  const betaFile = new TFile("Libre/Espace Bêta/Note Bêta.md", "");

  const researchRoot = new TFolder("Libre/_Recherche");
  const sources = new TFolder("Libre/_Recherche/Sources");
  const commonSource = new TFile("Libre/_Recherche/Sources/Source commune.md", "");
  const documentation = new TFolder("Libre/_Recherche/Documentation");
  const docGuide = new TFile("Libre/_Recherche/Documentation/Guide.md", "");
  const docEns = new TFolder("Libre/_Recherche/Documentation/Enseignement");
  const docEnsSources = new TFolder("Libre/_Recherche/Documentation/Enseignement/Sources");
  const docEnsFiche = new TFile("Libre/_Recherche/Documentation/Enseignement/Sources/Fiche Enseignement.md", "");
  const directBeta = new TFolder("Libre/_Recherche/Recherche Bêta");
  const directBetaNote = new TFile("Libre/_Recherche/Recherche Bêta/Secret.md", "");

  // Distinct folder with identical name "Enseignement" outside Documentation
  const otherDoc = new TFolder("HorsProjet");
  const homonymEns = new TFolder("HorsProjet/Enseignement");
  const homonymFiche = new TFile("HorsProjet/Enseignement/Fiche Homonyme.md", "");

  // Second project for cross-project collapse isolation
  const project2 = new TFolder("Second");
  const research2 = new TFolder("Second/_Recherche");
  const sources2 = new TFolder("Second/_Recherche/Sources");

  project.children = [spaceEns, spaceRech, spaceBeta, researchRoot];
  spaceEns.parent = project; spaceEns.children = [coursFile]; coursFile.parent = spaceEns;
  spaceRech.parent = project; spaceRech.children = [articleFile]; articleFile.parent = spaceRech;
  spaceBeta.parent = project; spaceBeta.children = [betaFile]; betaFile.parent = spaceBeta;

  researchRoot.parent = project;
  researchRoot.children = [sources, documentation, directBeta];
  sources.parent = researchRoot; sources.children = [commonSource]; commonSource.parent = sources;
  documentation.parent = researchRoot; documentation.children = [docGuide, docEns];
  docGuide.parent = documentation;
  docEns.parent = documentation; docEns.children = [docEnsSources];
  docEnsSources.parent = docEns; docEnsSources.children = [docEnsFiche]; docEnsFiche.parent = docEnsSources;
  directBeta.parent = researchRoot; directBeta.children = [directBetaNote]; directBetaNote.parent = directBeta;

  otherDoc.children = [homonymEns]; homonymEns.parent = otherDoc;
  homonymEns.children = [homonymFiche]; homonymFiche.parent = homonymEns;

  project2.children = [research2];
  research2.parent = project2; research2.children = [sources2]; sources2.parent = research2;

  const { vault } = createFakeVault([
    project, spaceEns, coursFile, spaceRech, articleFile, spaceBeta, betaFile,
    researchRoot, sources, commonSource, documentation, docGuide, docEns, docEnsSources, docEnsFiche,
    directBeta, directBetaNote, otherDoc, homonymEns, homonymFiche,
    project2, research2, sources2,
  ]);

  const settings = {
    projectFolder: project.path,
    projects: [project.path, project2.path],
    researchSearch: "",
    researchTagFilter: "",
    collapsed: {},
    orders: {},
    folderPositions: {},
    researchOrder: {},
    projectMeta: {
      [project.path]: {
        mode: PROJECT_MODES.free,
        researchFolderLinks: {
          [spaceEns.path]: docEns.path,
          [spaceRech.path]: homonymEns.path,
          [spaceBeta.path]: directBeta.path,
        },
      },
      [project2.path]: {
        mode: PROJECT_MODES.free,
        researchFolderLinks: {},
      },
    },
    labels: [],
  };

  return {
    vault, settings, project, project2, researchRoot, research2,
    spaceEns, coursFile, spaceRech, articleFile, spaceBeta, betaFile,
    sources, documentation, docEns, docEnsSources, docEnsFiche,
    directBeta, homonymEns, homonymFiche, sources2,
  };
}

function makeView(fixture, { project = fixture.project, researchRoot = fixture.researchRoot, workspace = null, activeFile = null } = {}) {
  const contentEl = new FakeElement();
  let currentProject = project;
  let currentResearchRoot = researchRoot;
  let currentWorkspace = workspace;
  let currentActiveFile = activeFile;
  fixture.vault.cachedRead = async (f) => f.content || "";
  const leaf = {
    app: {
      vault: fixture.vault,
      workspace: { getActiveFile: () => currentActiveFile },
      metadataCache: { getFileCache: () => ({ frontmatter: {} }) },
    },
    contentEl,
  };
  const plugin = {
    settings: fixture.settings,
    app: leaf.app,
    getProjectFolder: () => currentProject,
    getWorkspaceFolder: () => currentWorkspace,
    getResearchRoot: () => currentResearchRoot,
    getChronoFolder: () => null,
    buildNumbering: () => new Map(),
    async ensureFolder() {},
    projectMode: () => PROJECT_MODES.free,
    async migrateBibliographieIntoSources() {},
    async saveSettings() {},
    tagsOf: () => [],
    titleFor: (f) => f.basename?.replace(/\.md$/, "") ?? f.name,
    fmOf: () => ({}),
    labelOf: () => "",
    labelColor: () => null,
    newFolder() {},
    flattenFiles: (folder) => {
      const out = [];
      const walk = (f) => {
        for (const c of f.children || []) {
          if (c instanceof TFile) out.push(c);
          else if (c instanceof TFolder) walk(c);
        }
      };
      walk(folder);
      return out;
    },
    getLinkedResearchFolders: () => {
      const links = fixture.settings.projectMeta[currentProject.path]?.researchFolderLinks ?? {};
      const byFolder = new Map();
      for (const [ownerPath, targetPath] of Object.entries(links)) {
        const folder = fixture.vault.getAbstractFileByPath(targetPath);
        const owner = fixture.vault.getAbstractFileByPath(ownerPath);
        if (!(folder instanceof TFolder) || !owner) continue;
        if (!byFolder.has(folder.path)) byFolder.set(folder.path, { folder, binderNodes: [] });
        byFolder.get(folder.path).binderNodes.push(owner);
      }
      return [...byFolder.values()];
    },
  };
  const view = new ResearchView(leaf, plugin);
  view.iconBtn = (parent, _icon, tooltip, onClick) => {
    const btn = parent.createEl("button", { cls: "clickable-icon" });
    btn.tooltip = tooltip;
    if (onClick) btn.addEventListener("click", onClick);
    return btn;
  };
  view.attachResearchDropTarget = () => {};
  view.attachResearchDragSource = () => {};
  view.addPreviewBtn = () => new FakeElement();
  view.showResearchFolderContextMenu = () => {};
  view.showResearchFileContextMenu = () => {};
  view.filterEntities = () => {};
  return {
    view, contentEl,
    setContext(next) {
      if ("project" in next) currentProject = next.project;
      if ("researchRoot" in next) currentResearchRoot = next.researchRoot;
      if ("workspace" in next) currentWorkspace = next.workspace;
      if ("activeFile" in next) currentActiveFile = next.activeFile;
    },
  };
}

async function renderView(view) {
  const prevDoc = globalThis.document;
  globalThis.document = { activeElement: null };
  try {
    await view.render(true);
  } finally {
    globalThis.document = prevDoc;
  }
}

/* =========================================================================
   1. Repli des grandes rubriques Recherche
   ========================================================================= */

test("Recherche du projet, Recherche de l'espace et Recherches liées sont repliables indépendamment par projet, espace et portée", async () => {
  const fixture = makeLibreFixture();
  const { view, contentEl, setContext } = makeView(fixture);

  // 1. Project root: collapse Recherche du projet; Recherches liées stays open
  await renderView(view);
  const primaryHead = contentEl.querySelectorAll('[data-research-group="primary"]')[0];
  const linkedHead = contentEl.querySelectorAll('[data-research-group="spaces"]')[0];
  assert.ok(primaryHead && linkedHead);
  assert.equal(primaryHead.getAttr("aria-expanded"), "true");
  assert.equal(linkedHead.getAttr("aria-expanded"), "true");

  primaryHead.events.get("click")({});
  await renderView(view);
  const rootPrimaryKey = researchGroupCollapseKey("primary", fixture.project.path, "", "project");
  assert.equal(fixture.settings.collapsed[rootPrimaryKey], true);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation"]').length, 0, "primary folders hidden when collapsed");
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Recherche Bêta"]').length, 1, "Recherches liées stays visible");

  // 2. Collapse Recherches liées at project root
  contentEl.querySelectorAll('[data-research-group="spaces"]')[0].events.get("click")({});
  await renderView(view);
  const rootLinkedKey = researchGroupCollapseKey("linked", fixture.project.path, "", "project");
  assert.equal(fixture.settings.collapsed[rootLinkedKey], true);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Recherche Bêta"]').length, 0);

  // 3. Isolate Espace Enseignement (workspace scope): completely independent from project root
  setContext({ workspace: fixture.spaceEns, activeFile: fixture.coursFile });
  view.researchScopeMode = "workspace";
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-group="primary"]')[0].getAttr("aria-expanded"), "true");
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation/Enseignement"]').length, 1);

  // Collapse Recherche de l'espace in Espace Enseignement
  contentEl.querySelectorAll('[data-research-group="primary"]')[0].events.get("click")({});
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation/Enseignement"]').length, 0);

  // 4. Switch to sibling space Espace Bêta: independent state (expanded!)
  setContext({ workspace: fixture.spaceBeta, activeFile: fixture.betaFile });
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-group="primary"]')[0].getAttr("aria-expanded"), "true");
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Recherche Bêta"]').length, 1);

  // 5. While in Espace Enseignement, switch scope selector to "project": independent from workspace mode AND from root
  setContext({ workspace: fixture.spaceEns, activeFile: fixture.coursFile });
  view.researchScopeMode = "project";
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-group="primary"]')[0].getAttr("aria-expanded"), "true");
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation"]').length, 1);

  // 6. Switch to Second project: independent from Libre
  setContext({ project: fixture.project2, researchRoot: fixture.research2, workspace: null, activeFile: null });
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-group="primary"]')[0].getAttr("aria-expanded"), "true");
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Second/_Recherche/Sources"]').length, 1);
});

test("une recherche ou un filtrage actif déplie temporairement les rubriques repliées sans écraser l'état mémorisé", async () => {
  const fixture = makeLibreFixture();
  const rootPrimaryKey = researchGroupCollapseKey("primary", fixture.project.path, "", "project");
  const rootLinkedKey = researchGroupCollapseKey("linked", fixture.project.path, "", "project");
  fixture.settings.collapsed[rootPrimaryKey] = true;
  fixture.settings.collapsed[rootLinkedKey] = true;

  const { view, contentEl } = makeView(fixture);
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation"]').length, 0);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Recherche Bêta"]').length, 0);

  // Active search forces both groups open while preserving persisted collapse flags
  fixture.settings.researchSearch = "Guide";
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation"]').length, 1);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Recherche Bêta"]').length, 1);
  assert.equal(fixture.settings.collapsed[rootPrimaryKey], true);
  assert.equal(fixture.settings.collapsed[rootLinkedKey], true);

  // Clearing search restores collapsed state
  fixture.settings.researchSearch = "";
  await renderView(view);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Documentation"]').length, 0);
  assert.equal(contentEl.querySelectorAll('[data-research-folder-path="Libre/_Recherche/Recherche Bêta"]').length, 0);
});

test("le renommage d'un projet ou d'un espace met à jour les clés de repli research-group", () => {
  const settings = {
    collapsed: {
      [researchGroupCollapseKey("primary", "Libre", "Libre/Espace A", "workspace")]: true,
      [researchGroupCollapseKey("linked", "Libre", "", "project")]: true,
    },
  };
  const res = remapFeuilletsPathReferences(settings, "Libre", "Libre Renommé");
  assert.equal(res.changed, true);
  assert.equal(settings.collapsed[researchGroupCollapseKey("primary", "Libre Renommé", "Libre Renommé/Espace A", "workspace")], true);
  assert.equal(settings.collapsed[researchGroupCollapseKey("linked", "Libre Renommé", "", "project")], true);
});

/* =========================================================================
   2. Redondance visuelle à la racine des projets Libres
   ========================================================================= */

test("à la racine d'un projet Libre, Documentation → Enseignement n'est pas dupliqué dans Recherches liées et les homonymes restent distincts", async () => {
  const fixture = makeLibreFixture();
  const linksBefore = JSON.stringify(fixture.settings.projectMeta[fixture.project.path].researchFolderLinks);
  const { view, contentEl, setContext } = makeView(fixture);

  await renderView(view);

  // Documentation/Enseignement appears ONCE (under Documentation), NOT in Recherches liées
  const docEnsNodes = contentEl.querySelectorAll(`[data-research-folder-path="${fixture.docEns.path}"]`);
  assert.equal(docEnsNodes.length, 1, "Documentation/Enseignement must appear exactly once");
  assert.equal(
    contentEl.querySelectorAll(`[data-research-folder-path="${fixture.docEnsSources.path}"]`).length,
    1,
    "Documentation/Enseignement/Sources must appear exactly once",
  );
  // Ensure it is NOT inside Recherches liées
  const linkedGroup = contentEl.querySelectorAll('[data-research-group="spaces"]')[0].parent;
  assert.equal(
    linkedGroup.querySelectorAll(`[data-research-folder-path="${fixture.docEns.path}"]`).length,
    0,
    "Documentation/Enseignement must not be repeated inside Recherches liées",
  );

  // Distinct folder with the SAME name ("HorsProjet/Enseignement") IS NOT treated as identical
  assert.equal(
    linkedGroup.querySelectorAll(`[data-research-folder-path="${fixture.homonymEns.path}"]`).length,
    1,
    "Homonym folder at a different path must remain visible in Recherches liées",
  );
  // Direct linked child of _Recherche ("Recherche Bêta") stays in Recherches liées
  assert.equal(
    linkedGroup.querySelectorAll(`[data-research-folder-path="${fixture.directBeta.path}"]`).length,
    1,
  );

  // Associations themselves are untouched
  assert.equal(JSON.stringify(fixture.settings.projectMeta[fixture.project.path].researchFolderLinks), linksBefore);

  // Isolating Espace Enseignement preserves full visibility of Documentation/Enseignement
  setContext({ workspace: fixture.spaceEns, activeFile: fixture.coursFile });
  view.researchScopeMode = "workspace";
  await renderView(view);
  assert.equal(contentEl.querySelectorAll(`[data-research-folder-path="${fixture.docEns.path}"]`).length, 1);
  assert.equal(contentEl.querySelectorAll(`[data-research-folder-path="${fixture.docEnsSources.path}"]`).length, 1);
});

test("associations multiples sur Documentation/Enseignement : une seule occurrence à la racine, visible dans chaque espace associé", async () => {
  const fixture = makeLibreFixture();
  // Associate Article.md inside Espace Recherche ALSO to Documentation/Enseignement
  fixture.settings.projectMeta[fixture.project.path].researchFolderLinks[fixture.articleFile.path] = fixture.docEns.path;
  const { view, contentEl, setContext } = makeView(fixture);

  // At project root: still rendered exactly once, tooltip references both owners
  await renderView(view);
  const docEnsHeaders = contentEl.querySelectorAll(`[data-research-folder-path="${fixture.docEns.path}"]`);
  assert.equal(docEnsHeaders.length, 1);
  const titleAttr = docEnsHeaders[0].getAttr("title") ?? "";
  assert.ok(titleAttr.includes("Espace Enseignement") && titleAttr.includes("Article"));

  // Isolating Espace Recherche (whose own workspace folder is HorsProjet/Enseignement):
  // Documentation is NOT rendered, so Documentation/Enseignement MUST appear in Recherches liées!
  setContext({ workspace: fixture.spaceRech, activeFile: fixture.articleFile });
  view.researchScopeMode = "workspace";
  await renderView(view);
  assert.equal(contentEl.querySelectorAll(`[data-research-folder-path="${fixture.homonymEns.path}"]`).length, 1);
  const linkedGroup = contentEl.querySelectorAll('[data-research-group="spaces"]')[0].parent;
  assert.equal(linkedGroup.querySelectorAll(`[data-research-folder-path="${fixture.docEns.path}"]`).length, 1);
});
