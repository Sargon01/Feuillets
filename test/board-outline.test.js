import test from "node:test";
import assert from "node:assert/strict";
import { Menu, TFile, TFolder } from "obsidian";
import { normalizeOutlineSort, reorderOutlineColumns, visibleOutlineColumns } from "../src/utils/outline-columns.js";
import { reservedFrontmatterKeys } from "../src/services/frontmatter.js";
import { renderBoardOutline } from "../src/views/board-outline.js";

globalThis.window ??= {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (handle) => clearTimeout(handle),
  cancelAnimationFrame: () => {},
};

class FakeElement {
  constructor(tag = "div", options = {}) {
    this.tag = tag;
    this.children = [];
    this.classes = new Set((options.cls || "").split(" ").filter(Boolean));
    this.attributes = {};
    this.style = { setProperty: (key, value) => { this.style[key] = value; } };
    this.events = new Map();
    this.text = options.text || "";
    this.parentNode = null;
  }
  createEl(tag, options = {}) { const child = new FakeElement(tag, options); child.parentNode = this; this.children.push(child); return child; }
  createDiv(options = {}) { return this.createEl("div", options); }
  createSpan(options = {}) { return this.createEl("span", options); }
  addClass(value) { value.split(" ").forEach((name) => this.classes.add(name)); }
  setAttr(key, value) { this.attributes[key] = value; }
  setText(value) { this.text = String(value); return this; }
  addEventListener(type, callback) { this.events.set(type, callback); }
  async trigger(type, event = {}) { await this.events.get(type)?.({ preventDefault: () => {}, stopPropagation: () => {}, ...event }); }
}

function all(element, predicate) {
  return element.children.flatMap((child) => [ ...(predicate(child) ? [child] : []), ...all(child, predicate) ]);
}

function makeContext(root, settings = {}) {
  return {
    settings: { outlineCols: { title: true }, outlineWidths: {}, collapsed: {}, ...settings },
    outlineColumns: { title: true },
    outlineSortColumn: null,
    outlineSortDirection: null,
    saveColumnOrder: () => {},
    wcMap: new Map(),
    generation: 1,
    isCurrentGeneration: () => true,
    getOrderedChildren: (folder) => folder.children,
    isFrontMatter: () => false,
    passesFilter: (file) => !file.filtered,
    fm: (file) => file.__fm || {},
    shortTitleFor: (file) => file.basename,
    labelOf: () => "",
    tagsOf: () => [],
    saveSettings: async () => {},
    rerender: () => {},
    onFocusFolder: () => {},
    cycleSort: () => {},
    attachColumnResize: () => {},
    isMultiSelected: () => false,
    isEditableContextTarget: () => false,
    showFileContextMenu: () => {},
    showFolderContextMenu: () => {},
    attachDragHandlers: () => {},
    handleMultiSelectClick: () => false,
    beginInlineShortTitleEdit: () => {},
    openFile: () => {},
    makeClickToEditFmArea: (parent, file, key, placeholder) => parent.createDiv({ cls: `feuillets-cell-${key}`, text: placeholder }),
    makeClickToEditFmList: (parent, file, key) => parent.createDiv({ cls: `feuillets-cell-${key}` }),
    makeTagsEditor: () => {},
    makeLabelSelect: () => {},
    makeStatusSelect: () => {},
    makeGoalInput: (parent) => parent.createEl("input"),
    root,
  };
}

async function render(root, scopeFolder = root, contextSettings = {}) {
  const container = new FakeElement();
  await renderBoardOutline(container, scopeFolder, makeContext(root, contextSettings), () => {});
  return container;
}

function folder(path, children = []) { const value = new TFolder(path); value.children = children; return value; }
function file(path) { return new TFile(path); }
function names(container) { return all(container, (element) => element.classes.has("feuillets-title-text") || element.classes.has("feuillets-folder-name")).map((element) => element.text); }

test("Board outline — racine affiche toutes les branches", async () => {
  const root = folder("Projet/Manuscrit", [folder("Projet/Manuscrit/Partie A"), folder("Projet/Manuscrit/Partie B")]);
  assert.deepEqual(names(await render(root)), ["Partie A", "Partie B"]);
});

test("Board outline — scope local exclut les frères", async () => {
  const partA = folder("Projet/Manuscrit/Partie A", [file("Projet/Manuscrit/Partie A/A1.md"), file("Projet/Manuscrit/Partie A/A2.md")]);
  const partB = folder("Projet/Manuscrit/Partie B", [file("Projet/Manuscrit/Partie B/B1.md")]);
  const root = folder("Projet/Manuscrit", [partA, partB]);
  assert.deepEqual(names(await render(root, partA)), ["A1", "A2"]);
});

test("L’inventaire du Plan reçoit uniquement les feuillets rendus dans le dossier, hors filtres et replis", async () => {
  const excluded = file("Projet/Partie/Exclu.md");
  excluded.filtered = true;
  const closed = folder("Projet/Partie/Fermé", [file("Projet/Partie/Fermé/Masqué.md")]);
  const shown = file("Projet/Partie/Visible.md");
  const scope = folder("Projet/Partie", [excluded, closed, shown]);
  const root = folder("Projet", [scope, file("Projet/Ailleurs.md")]);
  const ctx = makeContext(root, { collapsed: { [closed.path]: true } });
  const files = [];
  ctx.onFileRendered = (entry) => files.push(entry);
  await renderBoardOutline(new FakeElement(), scope, ctx, () => {});
  assert.deepEqual(files, [shown]);
});

test("Board outline — scope imbriqué exclut les parents et frères", async () => {
  const chapterA1 = folder("Projet/Manuscrit/Partie A/Chapitre A1", [file("Projet/Manuscrit/Partie A/Chapitre A1/Scene.md")]);
  const partA = folder("Projet/Manuscrit/Partie A", [chapterA1, folder("Projet/Manuscrit/Partie A/Chapitre A2", [file("Projet/Manuscrit/Partie A/Chapitre A2/Other.md")])]);
  const root = folder("Projet/Manuscrit", [partA]);
  assert.deepEqual(names(await render(root, chapterA1)), ["Scene"]);
});

test("Board outline — tri actif reste limité au scope", async () => {
  const partA = folder("Projet/Manuscrit/Partie A", [file("Projet/Manuscrit/Partie A/Z.md"), file("Projet/Manuscrit/Partie A/A.md")]);
  const root = folder("Projet/Manuscrit", [partA, file("Projet/Manuscrit/B.md")]);
  const context = makeContext(root);
  context.outlineSortColumn = "title";
  context.outlineSortDirection = "asc";
  const container = new FakeElement();
  await renderBoardOutline(container, partA, context, () => {});
  assert.deepEqual(names(container), ["A", "Z"]);
});

test("Board outline — le tri Characters normalise les listes et ignore les objets", async () => {
  const multi = file("Projet/Manuscrit/Partie A/multi.md");
  multi.__fm = { characters: ["Kemal", "Arif"] };
  const zed = file("Projet/Manuscrit/Partie A/zed.md");
  zed.__fm = { characters: "Zed" };
  const objectValue = file("Projet/Manuscrit/Partie A/object.md");
  objectValue.__fm = { characters: { name: "Objet" } };
  const root = folder("Projet/Manuscrit", [folder("Projet/Manuscrit/Partie A", [multi, zed, objectValue])]);
  const context = makeContext(root);
  context.outlineColumns = { title: true, characters: true };
  context.outlineSortColumn = "characters";
  context.outlineSortDirection = "asc";
  const container = new FakeElement();
  await renderBoardOutline(container, root.children[0], context, () => {});
  assert.deepEqual(names(container), ["multi", "zed", "object"]);
  assert.equal(names(container).includes("[object Object]"), false);
});

test("Board outline — filtre reste limité au scope", async () => {
  const visible = file("Projet/Manuscrit/Partie A/visible.md");
  const filtered = file("Projet/Manuscrit/Partie A/filtered.md");
  filtered.filtered = true;
  const partA = folder("Projet/Manuscrit/Partie A", [visible, filtered]);
  const root = folder("Projet/Manuscrit", [partA, file("Projet/Manuscrit/Partie B/outside.md")]);
  assert.deepEqual(names(await render(root, partA)), ["visible"]);
});

test("Board outline — DOM principal et self-file restent uniques", async () => {
  const self = file("Projet/Manuscrit/Partie A.md");
  const scope = folder("Projet/Manuscrit/Partie A", [self]);
  const root = folder("Projet/Manuscrit", [scope]);
  const container = await render(root, scope);
  assert.equal(all(container, (element) => element.classes.has("feuillets-outline")).length, 1);
  assert.equal(all(container, (element) => element.classes.has("feuillets-row-head")).length, 1);
  assert.equal(names(container).filter((name) => name === "Partie A").length, 1);
});

test("Board outline — le double-clic du nom demande sa focalisation sans collapse", async () => {
  const child = folder("Projet/Manuscrit/Partie A");
  const root = folder("Projet/Manuscrit", [child]);
  const context = makeContext(root);
  let focused = null;
  let collapsed = false;
  context.onFocusFolder = (value) => { focused = value; };
  context.saveSettings = async () => { collapsed = true; };
  const container = new FakeElement();
  await renderBoardOutline(container, root, context, () => {});
  const folderName = all(container, (element) => element.classes.has("feuillets-folder-name"))[0];
  assert.ok(folderName);
  await folderName.trigger("dblclick");
  assert.equal(focused, child);
  assert.equal(collapsed, false);
});

test("Board outline — le clic simple plie et demande le rerender", async () => {
  const child = folder("Projet/Manuscrit/Partie A");
  const root = folder("Projet/Manuscrit", [child]);
  const context = makeContext(root);
  const calls = [];
  context.saveSettings = async () => { calls.push("save"); };
  context.rerender = () => { calls.push("render"); };
  const container = new FakeElement();
  await renderBoardOutline(container, root, context, () => {});
  const titleCell = all(container, (element) => element.classes.has("feuillets-cell-title"))[0];
  await titleCell.trigger("click");
  assert.equal(context.settings.collapsed[child.path], true);
  assert.deepEqual(calls, ["save", "render"]);
});

test("Board outline — aucune action folder-open dédiée n'est rendue", async () => {
  const child = folder("Projet/Manuscrit/Partie A");
  const root = folder("Projet/Manuscrit", [child]);
  const container = await render(root);
  assert.equal(all(container, (element) => element.attributes["aria-label"] === "folder-open").length, 0);
  assert.equal(all(container, (element) => element.classes.has("clickable-icon")).length, 0);
});

test("Column order tolerates stale IDs and keeps hidden columns in their slots", () => {
  const visibility = { date: true, words: true };
  const old = ["date", "title", "synopsis", "date", "removed", null];
  const visible = visibleOutlineColumns(visibility, old);
  assert.deepEqual(visible.map(({ id }) => id), ["date", "title", "words"]);
  assert.equal(reorderOutlineColumns(old, visible, "title", 2), null);

  const next = reorderOutlineColumns(old, visible, "title", 3);
  const restored = visibleOutlineColumns({ ...visibility, synopsis: true, goal: true }, next);
  assert.deepEqual(restored.map(({ id }) => id), ["date", "words", "synopsis", "title", "goal"]);
  assert.deepEqual(visibleOutlineColumns(visibility, []).map(({ id }) => id), ["title", "date", "words"]);
});

test("Moved title and metadata align with every row and keep their width and handlers", async () => {
  const late = file("Projet/Partie/Late.md");
  late.__fm = { date: "1912-05-17" };
  const early = file("Projet/Partie/Early.md");
  early.__fm = { date: "1912-05-14" };
  const root = folder("Projet", [folder("Projet/Partie", [late, early])]);
  const ctx = makeContext(root, { outlineWidths: { title: 240, date: 110, words: 72 } });
  ctx.outlineColumns = { date: true, words: true };
  ctx.outlineColumnOrder = ["date", "words", "title"];
  const draggedFiles = [];
  ctx.attachDragHandlers = (_handle, row) => draggedFiles.push(row.attributes["data-path"]);
  let edited = null;
  ctx.beginInlineShortTitleEdit = (_cell, _title, file) => { edited = file.path; };
  let resizedGrid;
  ctx.attachColumnResize = (_resizer, id, updateGrid) => {
    if (id === "date") resizedGrid = updateGrid;
  };
  const container = new FakeElement();
  await renderBoardOutline(container, root, ctx, () => {});
  const outline = container.children[0];
  const [headers, folderRow, firstRow, secondRow] = outline.children;
  assert.equal(outline.style["--feuillets-cols"], "22px 110px 72px 240px");
  assert.deepEqual(headers.children.slice(1).map((cell) => cell.attributes["data-column"]), ctx.outlineColumnOrder);
  for (const row of [folderRow, firstRow, secondRow]) {
    assert.ok(row.children[0].classes.has("feuillets-col-handle"));
    assert.deepEqual(row.children.slice(1).map((cell) => [...cell.classes][1]), [
      "feuillets-cell-date", "feuillets-cell-words", "feuillets-cell-title",
    ]);
  }
  assert.equal(folderRow.children[3].children[0].text, "▾");
  assert.equal(firstRow.children[3].style.paddingLeft, "16px");
  assert.ok(firstRow.children[1].children.length);
  await firstRow.children[3].children[0].trigger("dblclick");
  assert.equal(edited, late.path);
  assert.deepEqual(draggedFiles, [undefined, late.path, early.path]);
  resizedGrid({ ...ctx.settings.outlineWidths, date: 145 });
  assert.equal(outline.style["--feuillets-cols"], "22px 145px 72px 240px");

  ctx.outlineSortColumn = "date";
  ctx.outlineSortDirection = "asc";
  const sorted = new FakeElement();
  await renderBoardOutline(sorted, root, ctx, () => {});
  assert.deepEqual(names(sorted), ["Early", "Late"]);
  assert.equal(sorted.children[0].children[0].children[1].children[1].icon, "arrow-up");
  assert.equal(sorted.children[0].children[1].children[3].children[0].text, "Early");
  assert.equal(draggedFiles.length, 3);
});

test("custom outline columns use physical keys, sort typed values and retain hidden slots", async () => {
  const count = "property:Nombre de pistes";
  const hidden = "property:Remarque";
  const two = file("Plan/Two.md");
  const ten = file("Plan/Ten.md");
  const missing = file("Plan/Missing.md");
  const empty = file("Plan/Empty.md");
  const hiddenByFilter = file("Plan/Hidden.md");
  hiddenByFilter.filtered = true;
  const root = folder("Plan", [ten, missing, hiddenByFilter, two, empty]);
  const context = makeContext(root);
  const values = new Map([[two, 2], [ten, 10], [empty, ""], [hiddenByFilter, 0]]);
  const displayed = [];
  const edited = [];
  context.rawFm = (note) => ({ "Nombre de pistes": values.get(note) });
  context.onFileRendered = (note) => displayed.push(note.basename);
  context.makePropertyEditor = (_cell, note, id, key, value) => edited.push([note.basename, id, key, value]);
  context.outlineColumns = { [count]: true, [hidden]: false };
  context.outlineColumnOrder = ["title", hidden, count];
  context.outlineSortColumn = count;
  context.outlineSortDirection = "asc";
  const container = new FakeElement();
  await renderBoardOutline(container, root, context, () => {});
  assert.deepEqual(names(container), ["Two", "Ten", "Empty", "Missing"]);
  assert.deepEqual(displayed, ["Two", "Ten", "Empty", "Missing"]);
  assert.deepEqual(edited, [
    ["Two", count, "Nombre de pistes", 2],
    ["Ten", count, "Nombre de pistes", 10],
    ["Empty", count, "Nombre de pistes", ""],
    ["Missing", count, "Nombre de pistes", undefined],
  ]);
  assert.deepEqual(normalizeOutlineSort({ column: count, direction: "desc" }), { column: count, direction: "desc" });
  const visible = visibleOutlineColumns(context.outlineColumns, context.outlineColumnOrder);
  assert.deepEqual(visible.map(({ id }) => id), ["title", count]);
  assert.deepEqual(reorderOutlineColumns(context.outlineColumnOrder, visible, count, 0).slice(0, 3), [count, hidden, "title"]);
});

test("mapped physical keys, reserved fields and legacy aliases remain unavailable as custom columns", () => {
  const keys = reservedFrontmatterKeys({ status: "Writing state" });
  for (const key of ["writing state", "statut", "title", "titre_binder", "compiler", "position", "tags"]) {
    assert.ok(keys.has(key), key);
  }
  assert.ok(!keys.has("nombre de pistes"));
  assert.ok(reservedFrontmatterKeys({ status: 56, date: null, synopsis: "Contenu" }).has("contenu"));
});

test("L’appui long tactile donne accès au menu et ne déclenche pas le tri", async () => {
  const ctx = makeContext(folder("Projet"));
  const container = new FakeElement();
  const sorted = [];
  ctx.cycleSort = (column) => sorted.push(column);
  await renderBoardOutline(container, folder("Projet"), ctx, () => {});
  const head = container.children[0].children[0];
  head.isConnected = true;
  const title = head.children[1];
  const previous = window.setTimeout;
  let longPress;
  window.setTimeout = (callback) => { longPress = callback; return 0; };
  try {
    await title.trigger("pointerdown", { isPrimary: true, button: 0, pointerType: "touch", pointerId: 1 });
    longPress();
    assert.ok(Menu.lastShown.items.some((item) => item.title.includes("Déplacer")));
    await head.trigger("pointerup", { pointerId: 1 });
    await title.trigger("click");
    assert.deepEqual(sorted, []);
  } finally { window.setTimeout = previous; }
});

test("Board outline — colonne Mots des dossiers : récursif, vides, repliés, filtres et exclusion des notes de dossier", async () => {
  const s1 = file("Projet/Partie A/Chapitre 1/S1.md");
  const s2 = file("Projet/Partie A/Chapitre 1/S2.md");
  s2.filtered = true;
  const chap1 = folder("Projet/Partie A/Chapitre 1", [s1, s2]);
  const emptyChap = folder("Projet/Partie A/Chapitre vide", []);
  const intro = file("Projet/Partie A/Intro.md");
  const folderNote = file("Projet/Partie A/Partie A.md");
  const partA = folder("Projet/Partie A", [folderNote, intro, chap1, emptyChap]);
  const frontFile = file("Projet/Front/Dedication.md");
  const front = folder("Projet/Front", [frontFile]);
  const root = folder("Projet", [front, partA]);

  const ctx = makeContext(root, { collapsed: { [chap1.path]: true } });
  ctx.outlineColumns = { title: true, words: true };
  ctx.getOrderedChildren = (f) => f.children.filter((c) => !(c instanceof TFile && c.basename === f.name));
  ctx.isFrontMatter = (node) => node === front || node.path.startsWith("Projet/Front/");
  ctx.folderNoteFor = (f) => (f === partA ? folderNote : null);
  ctx.wcMap = new Map([
    [s1.path, 120],
    [s2.path, 80],
    [intro.path, 50],
    [folderNote.path, 999],
    [frontFile.path, 500],
  ]);

  let bumpedTotal = 0;
  const container = new FakeElement();
  await renderBoardOutline(container, root, ctx, (value = 0) => { bumpedTotal += value; });

  const folderRows = all(container, (el) => el.classes.has("feuillets-row-folder"));
  const folderWordByName = new Map(folderRows.map((row) => [
    all(row, (el) => el.classes.has("feuillets-folder-name"))[0].text,
    all(row, (el) => el.classes.has("feuillets-cell-words"))[0].text,
  ]));

  assert.equal(folderWordByName.get("Partie A"), "250");
  assert.equal(folderWordByName.get("Chapitre 1"), "200");
  assert.equal(folderWordByName.get("Chapitre vide"), "0");
  // Seul Intro.md est rendu (Chapitre 1 est replié) : aucun double comptage par les dossiers.
  assert.equal(bumpedTotal, 50);

  // Même quand Partie A est replié et qu'un filtre est actif, son total reste 250.
  ctx.settings.collapsed[partA.path] = true;
  const collapsedContainer = new FakeElement();
  await renderBoardOutline(collapsedContainer, root, ctx, () => {});
  const collapsedFolderRow = all(collapsedContainer, (el) => el.classes.has("feuillets-row-folder"))[0];
  assert.equal(all(collapsedFolderRow, (el) => el.classes.has("feuillets-cell-words"))[0].text, "250");
});

test("Board outline — mutualise les cellules de métadonnées compatibles sur les lignes de dossier", async () => {
  const existingNote = file("Projet/AvecNote/AvecNote.md");
  const withNote = folder("Projet/AvecNote", []);
  const withoutNote = folder("Projet/SansNote", []);
  const root = folder("Projet", [withNote, withoutNote]);

  const ctx = makeContext(root);
  ctx.outlineColumns = {
    title: true,
    synopsis: true,
    summary: true,
    label: true,
    status: true,
    tags: true,
    "property:Priorité": true,
  };
  ctx.folderNoteFor = (f) => (f === withNote ? existingNote : null);
  const rawReads = [];
  ctx.rawFm = (f) => {
    rawReads.push(f.path);
    return { Priorité: 3 };
  };
  const renderedFiles = [];
  ctx.onFileRendered = (f) => renderedFiles.push(f.path);
  const calls = [];
  ctx.makeClickToEditFmArea = (parent, target, key, placeholder) => {
    calls.push(["area", target.name, key, placeholder]);
    return parent.createDiv({ text: placeholder });
  };
  ctx.makeLabelSelect = (_parent, target) => calls.push(["label", target.name]);
  ctx.makeStatusSelect = (_parent, target) => calls.push(["status", target.name]);
  ctx.makeTagsEditor = (_parent, target) => calls.push(["tags", target.name]);
  ctx.makePropertyEditor = (_cell, target, id, key, value) => calls.push(["prop", target.name, id, key, value]);

  await renderBoardOutline(new FakeElement(), root, ctx, () => {});

  assert.deepEqual(renderedFiles, [existingNote.path]);
  assert.deepEqual(rawReads, [existingNote.path]);
  assert.ok(calls.some((c) => c[0] === "area" && c[1] === "AvecNote" && c[2] === "synopsis"));
  assert.ok(calls.some((c) => c[0] === "area" && c[1] === "SansNote" && c[2] === "summary"));
  assert.ok(calls.some((c) => c[0] === "label" && c[1] === "AvecNote"));
  assert.ok(calls.some((c) => c[0] === "status" && c[1] === "SansNote"));
  assert.ok(calls.some((c) => c[0] === "tags" && c[1] === "SansNote"));
  assert.deepEqual(
    calls.filter((c) => c[0] === "prop"),
    [
      ["prop", "AvecNote", "property:Priorité", "Priorité", 3],
      ["prop", "SansNote", "property:Priorité", "Priorité", undefined],
    ],
  );
});
