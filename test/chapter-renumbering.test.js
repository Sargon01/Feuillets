import assert from "node:assert/strict";
import test from "node:test";
import { TFile, TFolder } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { renumberedName } from "../src/services/chapter-folder-renumbering.js";

/* Coffre minimal dont renameFile met à jour les chemins et émet « rename »
   vers le vrai gestionnaire du plugin, comme le fait Obsidian. */
function fixture(chapterNames, extra = []) {
  const map = new Map();
  const handlers = new Map();
  const on = (event, callback) => { handlers.set(event, callback); return {}; };
  const attach = (node, parent) => {
    node.parent = parent;
    map.set(node.path, node);
    parent?.children.push(node);
    return node;
  };
  const folder = (path, parent) => {
    const node = new TFolder(path);
    node.path = path; node.name = path.split("/").pop(); node.children = [];
    return attach(node, parent);
  };
  const file = (path, parent) => {
    const node = new TFile(path);
    node.path = path; node.name = path.split("/").pop();
    node.extension = "md"; node.basename = node.name.replace(/\.md$/, "");
    node.stat = { mtime: 1, ctime: 1, size: 1 };
    return attach(node, parent);
  };
  const root = folder("Roman/Manuscrit", null);
  const chapters = chapterNames.map((name) => {
    const chapter = folder(`${root.path}/${name}`, root);
    file(`${chapter.path}/Scene de ${name}.md`, chapter);
    file(`${chapter.path}/${name}.md`, chapter); // note de dossier
    return chapter;
  });
  extra.forEach((name) => folder(`${root.path}/${name}`, root));
  const repath = (node, path) => {
    map.delete(node.path);
    node.path = path; node.name = path.split("/").pop();
    if (node instanceof TFile) node.basename = node.name.replace(/\.md$/, "");
    map.set(path, node);
    for (const child of node.children ?? []) repath(child, `${path}/${child.name}`);
  };
  const app = {
    vault: { on, getAbstractFileByPath: (path) => map.get(path) ?? null, getFiles: () => [], adapter: { exists: async () => false } },
    metadataCache: { on, getFileCache: () => ({ frontmatter: {} }) },
    workspace: { on, getLeavesOfType: () => [], iterateAllLeaves: () => {} },
    fileManager: {
      renameFile: async (node, to) => {
        assert.ok(!map.has(to), `écrasement de ${to}`);
        const from = node.path;
        repath(node, to);
        handlers.get("rename")(node, from);
      },
    },
  };
  const plugin = Object.create(FeuilletsPlugin.prototype);
  const meta = { type: "fiction", level1Role: "chapitres" };
  Object.assign(plugin, {
    app,
    settings: { ...structuredClone(DEFAULT_SETTINGS), projectFolder: root.path, level1Role: "chapitres", projectMeta: { [root.path]: meta } },
    registerEvent() {}, registerMarkdownCodeBlockProcessor() {}, registerMarkdownPostProcessor() {},
    refreshView() {}, scheduleJournalStatsUpdate() {}, isLayoutReady: false,
    async saveSettings() {}, async maybeAutoInitializeResearchFile() {},
  });
  plugin.registerVaultEvents();
  const order = () => plugin.getOrderedChildren(root).map((child) => child.name);
  const scenes = () => plugin.getOrderedChildren(root).map((child) => child.children?.map((c) => c.name) ?? []);
  return { plugin, root, chapters, order, scenes, map };
}

test("renumberedName conserve la casse et l'espacement de l'auteur", () => {
  const pattern = /^chapitre\s*\d+$/i;
  assert.equal(renumberedName("Chapitre 3", pattern, 1), "Chapitre 1");
  assert.equal(renumberedName("CHAPITRE7", pattern, 2), "CHAPITRE2");
  assert.equal(renumberedName("Prologue", pattern, 2), null);
});

for (const names of [["Chapitre 1", "Chapitre 2", "Chapitre 3"], ["chapitre 1", "chapitre 2", "chapitre 3"]]) {
  test(`réordonner des dossiers « ${names[0]} » échange les numéros, sans changer la casse ni perdre la note de dossier`, async () => {
    const x = fixture(names);
    const [first, second, third] = x.chapters;
    await x.plugin.applySiblingOrder(x.root, [second, first, third]);
    assert.deepEqual(x.order(), names);
    assert.equal(second.name, names[0]);
    assert.equal(first.name, names[1]);
    assert.ok(x.map.has(`${x.root.path}/${names[0]}/Scene de ${names[1]}.md`), "le contenu suit son dossier");
    assert.ok(x.map.has(`${x.root.path}/${names[0]}/${names[0]}.md`), "la note de dossier suit le nom");
    assert.equal(x.plugin.settings.folderPositions[second.path], 1);
    assert.equal(x.plugin.settings.folderPositions[first.path], 2);
    assert.deepEqual(x.plugin.settings.orders[x.root.path], names);
  });
}

test("annuler après renumérotation rend à chaque chapitre son numéro", async () => {
  const x = fixture(["Chapitre 1", "Chapitre 2"]);
  const [first, second] = x.chapters;
  await x.plugin.applySiblingOrder(x.root, [second, first]);
  const snapshot = x.plugin.moveStack.pop();
  await x.plugin.applySiblingOrder(x.root, x.plugin.orderFromSnapshot(x.root, snapshot.order), false);
  assert.equal(first.name, "Chapitre 1");
  assert.equal(second.name, "Chapitre 2");
});

test("un nom visé tenu par un élément immobile est laissé en place, sans écrasement", async () => {
  const x = fixture(["Chapitre 2"], []);
  const other = x.plugin.app.vault.getAbstractFileByPath(x.root.path);
  const note = new TFile(`${x.root.path}/Chapitre 1`);
  note.name = "chapitre 1"; note.path = `${x.root.path}/chapitre 1`; note.extension = ""; note.basename = note.name; note.parent = other;
  other.children.push(note);
  await x.plugin.applySiblingOrder(x.root, [x.chapters[0]]);
  assert.equal(x.chapters[0].name, "Chapitre 2");
});

test("renumérotation : Front, Prologue et Interlude ne prennent pas de numéro", async () => {
  const f = fixture(["chapitre 2", "Interlude", "chapitre 1", "chapitre 3"], ["Front", "Prologue"]);
  const [two, interlude, one, three] = f.chapters;
  const [front, prologue] = ["Front", "Prologue"].map((name) => f.map.get(`${f.root.path}/${name}`));
  await f.plugin.writeOrder(f.root, [front, prologue, two, interlude, one, three]);

  await f.plugin.renumberTitles(f.root);

  assert.deepEqual(f.order(), ["Front", "Prologue", "chapitre 1", "Interlude", "chapitre 2", "chapitre 3"]);
});

test("renumérotation : un chapitre sous-titré garde son numéro réservé", async () => {
  const f = fixture(["Chapitre 5 - La tempête", "Chapitre 1"]);
  await f.plugin.writeOrder(f.root, f.chapters);

  await f.plugin.renumberTitles(f.root);

  assert.deepEqual(f.order(), ["Chapitre 5 - La tempête", "Chapitre 2"]);
});
