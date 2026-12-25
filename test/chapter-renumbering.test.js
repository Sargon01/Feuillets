import assert from "node:assert/strict";
import test from "node:test";
import { TFile, TFolder, normalizePath } from "obsidian";
import FeuilletsPlugin, * as mainExports from "../src/main.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { effectiveComposition } from "../src/services/ouvrage-composition.js";
import {
  RenameMaintenanceQueue,
  executeChapterRenumbering,
  preserveCaseTargetName,
  remapMoveHistoryPaths,
} from "../src/services/chapter-renumbering.js";

function cloneJson(value) {
  return value === null || value === undefined ? value : JSON.parse(JSON.stringify(value));
}

/**
 * Case-insensitive in-memory Vault simulator (models APFS/Windows case-insensitivity
 * while keeping Obsidian's case-sensitive `getAbstractFileByPath` cache behavior).
 */
function createCaseInsensitiveVaultHarness(options = {}) {
  const byPath = new Map();
  const contentByPath = new Map();
  const renameListeners = [];
  const notices = [];
  let failOnRename = options.failOnRename ?? null;

  function findCaseInsensitive(targetPath, ignoreNode = null) {
    const lower = normalizePath(targetPath).toLowerCase();
    for (const [p, node] of byPath.entries()) {
      if (node === ignoreNode) continue;
      if (p.toLowerCase() === lower) return node;
    }
    return null;
  }

  function addFolder(path) {
    const norm = normalizePath(path);
    if (byPath.has(norm)) return byPath.get(norm);
    const folder = new TFolder(norm, []);
    byPath.set(norm, folder);
    const slash = norm.lastIndexOf("/");
    if (slash > 0) {
      const parent = addFolder(norm.slice(0, slash));
      folder.parent = parent;
      if (!parent.children.includes(folder)) parent.children.push(folder);
    }
    return folder;
  }

  function addFile(path, content = "") {
    const norm = normalizePath(path);
    const slash = norm.lastIndexOf("/");
    const parent = slash > 0 ? addFolder(norm.slice(0, slash)) : null;
    const file = new TFile(norm);
    file.parent = parent;
    if (parent && !parent.children.includes(file)) parent.children.push(file);
    byPath.set(norm, file);
    contentByPath.set(norm, content);
    return file;
  }

  function rekeySubtree(node, oldPrefix, newPrefix) {
    const oldNodePath = node.path;
    const nextNodePath = oldNodePath === oldPrefix
      ? newPrefix
      : `${newPrefix}${oldNodePath.slice(oldPrefix.length)}`;
    byPath.delete(oldNodePath);
    node.path = nextNodePath;
    const slash = nextNodePath.lastIndexOf("/");
    node.name = slash >= 0 ? nextNodePath.slice(slash + 1) : nextNodePath;
    if (node instanceof TFile) {
      const dot = node.name.lastIndexOf(".");
      node.basename = dot > 0 ? node.name.slice(0, dot) : node.name;
      node.extension = dot > 0 ? node.name.slice(dot + 1) : "";
      if (contentByPath.has(oldNodePath)) {
        contentByPath.set(nextNodePath, contentByPath.get(oldNodePath));
        contentByPath.delete(oldNodePath);
      }
    }
    byPath.set(nextNodePath, node);
    if (node instanceof TFolder) {
      for (const child of node.children) {
        rekeySubtree(child, oldPrefix, newPrefix);
      }
    }
  }

  const vault = {
    getAbstractFileByPath: (p) => byPath.get(normalizePath(p)) ?? null,
    getRoot: () => ({ path: "", children: [] }),
    read: async (file) => contentByPath.get(file.path) ?? "",
    modify: async (file, next) => { contentByPath.set(file.path, next); },
    process: async (file, fn) => {
      const next = fn(contentByPath.get(file.path) ?? "");
      contentByPath.set(file.path, next);
      return next;
    },
    on: (event, cb) => {
      if (event === "rename") renameListeners.push(cb);
      return { event, cb };
    },
    adapter: {
      exists: async (p) => Boolean(findCaseInsensitive(p)),
      mkdir: async () => {},
      write: async () => {},
      read: async () => "",
      list: async () => ({ files: [], folders: [] }),
    },
  };

  const fileManager = {
    renameFile: async (node, newPath) => {
      const normNew = normalizePath(newPath);
      const oldPath = node.path;
      if (failOnRename) {
        const err = failOnRename(node, oldPath, normNew);
        if (err) throw err;
      }
      // APFS / Windows case-insensitive collision check:
      // renaming "Chapitre 1" -> "chapitre 1" directly throws "Destination file already exists"!
      const colliding = findCaseInsensitive(normNew);
      if (colliding) {
        throw new Error(`Destination file already exists: ${normNew}`);
      }
      const oldParent = node.parent;
      const newSlash = normNew.lastIndexOf("/");
      const newParent = newSlash > 0 ? byPath.get(normNew.slice(0, newSlash)) : null;
      rekeySubtree(node, oldPath, normNew);
      if (oldParent && oldParent !== newParent) {
        oldParent.children = oldParent.children.filter((c) => c !== node);
        if (newParent instanceof TFolder && !newParent.children.includes(node)) {
          newParent.children.push(node);
        }
        node.parent = newParent;
      }
      for (const listener of renameListeners) {
        listener(node, oldPath);
      }
    },
    processFrontMatter: async (file, mutate) => {
      const content = contentByPath.get(file.path) ?? "";
      const fm = {};
      const titleMatch = content.match(/^title:\s*(.+)$/m);
      if (titleMatch) fm.title = titleMatch[1].trim().replace(/^["']|["']$/g, "");
      const orderMatch = content.match(/^order:\s*(\d+)$/m);
      if (orderMatch) fm.order = Number(orderMatch[1]);
      mutate(fm);
      const lines = ["---"];
      if (fm.title !== undefined) lines.push(`title: ${fm.title}`);
      if (fm.order !== undefined) lines.push(`order: ${fm.order}`);
      lines.push("---", "");
      const body = content.replace(/^---[\s\S]*?---\n?/, "");
      contentByPath.set(file.path, `${lines.join("\n")}${body}`);
    },
  };

  const metadataCache = {
    getFileCache: (file) => {
      const content = contentByPath.get(file.path) ?? "";
      const fm = {};
      const titleMatch = content.match(/^title:\s*(.+)$/m);
      if (titleMatch) fm.title = titleMatch[1].trim().replace(/^["']|["']$/g, "");
      const orderMatch = content.match(/^order:\s*(\d+)$/m);
      if (orderMatch) fm.order = Number(orderMatch[1]);
      return { frontmatter: fm };
    },
  };

  let disk = null;
  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.manifest = { id: "feuillets", name: "Feuillets", version: "4.6.1", dir: ".obsidian/plugins/feuillets" };
  plugin.app = {
    vault,
    fileManager,
    metadataCache,
    workspace: { getLeavesOfType: () => [], getActiveFile: () => null },
  };
  plugin.settings = {
    ...cloneJson(DEFAULT_SETTINGS),
    projectTypeMigrationVersion: 1,
    projectFolder: "Roman/Manuscrit",
    projects: ["Roman/Manuscrit"],
    level1Role: "chapitres",
    chapterNumbering: "continu",
    renamePrefix: "chapitre",
    autoRename: true,
    orders: {},
    folderPositions: {},
    projectMeta: {
      "Roman/Manuscrit": { type: "fiction", level1Role: "chapitres" },
    },
    ...(options.settings ?? {}),
  };
  plugin.loadData = async () => cloneJson(disk);
  plugin.saveData = async (data) => { disk = cloneJson(data); };
  plugin.trimStats = () => {};
  plugin.renderAllViews = () => {};
  plugin.applyIndentClass = () => {};
  plugin.applyLiveTypoClasses = () => {};
  plugin.applyLeanInterfaceClasses = () => {};
  plugin.applyWritingColors = () => {};
  plugin.refreshRibbonIcons = () => {};
  plugin.updateStatusBar = async () => {};
  plugin.refreshJournalViews = () => {};
  plugin._notifySettingsWarning = (msg) => { notices.push(msg); };

  return {
    plugin,
    byPath,
    contentByPath,
    notices,
    addFolder,
    addFile,
    setFailOnRename: (fn) => { failOnRename = fn; },
    getDisk: () => cloneJson(disk),
    setDisk: (d) => { disk = cloneJson(d); },
  };
}

test("autoRename defaults to false on fresh installs while preserving explicit and legacy preferences", async () => {
  assert.equal(DEFAULT_SETTINGS.autoRename, false, "DEFAULT_SETTINGS.autoRename must be false for new installs");

  // 1. Fresh install (missing data.json) -> autoRename: false
  const hNew = createCaseInsensitiveVaultHarness();
  const rootNew = hNew.addFolder("Roman/Manuscrit");
  hNew.setDisk(null);
  await hNew.plugin.loadSettings();
  assert.equal(hNew.plugin.settings.autoRename, false);
  assert.equal(effectiveComposition(hNew.plugin.settings, rootNew, rootNew).autoRename, false);

  // 2. Existing data.json with explicit autoRename: true -> preserved as true
  const hExplicitTrue = createCaseInsensitiveVaultHarness();
  const rootTrue = hExplicitTrue.addFolder("Roman/Manuscrit");
  hExplicitTrue.setDisk({ projectFolder: "Roman/Manuscrit", projects: ["Roman/Manuscrit"], autoRename: true });
  await hExplicitTrue.plugin.loadSettings();
  assert.equal(hExplicitTrue.plugin.settings.autoRename, true);
  assert.equal(effectiveComposition(hExplicitTrue.plugin.settings, rootTrue, rootTrue).autoRename, true);

  // 3. Existing data.json with explicit autoRename: false -> preserved as false
  const hExplicitFalse = createCaseInsensitiveVaultHarness();
  hExplicitFalse.setDisk({ projectFolder: "Roman/Manuscrit", projects: ["Roman/Manuscrit"], autoRename: false });
  await hExplicitFalse.plugin.loadSettings();
  assert.equal(hExplicitFalse.plugin.settings.autoRename, false);

  // 4. Legacy non-empty data.json missing autoRename property -> preserved as true (no involuntary migration)
  const hLegacy = createCaseInsensitiveVaultHarness();
  hLegacy.setDisk({ projectFolder: "Roman/Manuscrit", projects: ["Roman/Manuscrit"], sessionGoal: 600 });
  await hLegacy.plugin.loadSettings();
  assert.equal(hLegacy.plugin.settings.autoRename, true, "legacy data.json without autoRename must keep previous implicit true");
});

test("renumberTitles preserves user casing/spacing and handles APFS case-insensitive swap and rotation", async () => {
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\norder: 1\n---\nUn\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\norder: 1\n---\nDeux\n");
  h.addFile("Roman/Manuscrit/Chapitre 3/Scene-3.md", "---\ntitle: S3\norder: 1\n---\nTrois\n");

  // Swap Chapitre 3 to first position: [Chapitre 3, Chapitre 1, Chapitre 2]
  h.plugin.settings.orders[root.path] = ["Chapitre 3", "Chapitre 1", "Chapitre 2"];
  h.plugin.settings.folderPositions = {
    "Roman/Manuscrit/Chapitre 3": 1,
    "Roman/Manuscrit/Chapitre 1": 2,
    "Roman/Manuscrit/Chapitre 2": 3,
  };

  const changed = await h.plugin.renumberTitles(root);
  assert.equal(changed, 3, "all three rotated chapters must be renumbered");

  // User casing "Chapitre N" must be preserved (NOT lowercased to "chapitre N"),
  // and contents must follow their rotated folders!
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 1/Scene-3.md"), "former Chapitre 3 must now be Chapitre 1");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-1.md"), "former Chapitre 1 must now be Chapitre 2");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 3/Scene-2.md"), "former Chapitre 2 must now be Chapitre 3");
  assert.deepEqual(h.plugin.settings.orders[root.path], ["Chapitre 1", "Chapitre 2", "Chapitre 3"]);
});

test("renumberTitles excludes Front matter and aligns numbering with buildNumbering()", async () => {
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Front/Titre.md", "---\ntitle: Titre\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-A.md", "---\ntitle: A\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-B.md", "---\ntitle: B\n---\n");

  h.plugin.settings.orders[root.path] = ["Front", "Chapitre 2", "Chapitre 1"];
  await h.plugin.renumberTitles(root);

  assert.ok(h.byPath.has("Roman/Manuscrit/Front/Titre.md"), "Front must remain untouched");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 1/Scene-A.md"), "first chapter after Front must be Chapitre 1 (not Chapitre 2)");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-B.md"), "second chapter after Front must be Chapitre 2 (not Chapitre 3)");

  const numbering = h.plugin.buildNumbering(root);
  assert.equal(numbering.get("Roman/Manuscrit/Front"), "");
  assert.equal(numbering.get("Roman/Manuscrit/Chapitre 1"), "1.");
  assert.equal(numbering.get("Roman/Manuscrit/Chapitre 2"), "2.");
});

test("renumberTitles renames folder notes in lockstep and aborts entire batch on internal folder-note collision", async () => {
  // 1. Clean folder-note rename during adjacent swap
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Chapitre 1/Chapitre 1.md", "---\ntitle: Chapitre 1\n---\nNote ch1\n");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Chapitre 2.md", "---\ntitle: Chapitre 2\n---\nNote ch2\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");

  h.plugin.settings.orders[root.path] = ["Chapitre 2", "Chapitre 1"];
  const changed = await h.plugin.renumberTitles(root);
  assert.equal(changed, 2);
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 1/Chapitre 1.md"), "folder note must be renamed with its folder");
  assert.match(h.contentByPath.get("Roman/Manuscrit/Chapitre 1/Chapitre 1.md"), /Note ch2/);
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 2/Chapitre 2.md"), "folder note must be renamed with its folder");
  assert.match(h.contentByPath.get("Roman/Manuscrit/Chapitre 2/Chapitre 2.md"), /Note ch1/);
  assert.equal(h.byPath.has("Roman/Manuscrit/Chapitre 1/Chapitre 2.md"), false, "no orphaned folder note left behind");

  // 2. Internal folder-note collision: Chapitre 1 has folder note Chapitre 1.md AND scene "chapitre 2.md"
  const hCol = createCaseInsensitiveVaultHarness();
  const rootCol = hCol.addFolder("Roman/Manuscrit");
  hCol.addFile("Roman/Manuscrit/Chapitre 1/Chapitre 1.md", "---\ntitle: Chapitre 1\n---\nNote 1\n");
  hCol.addFile("Roman/Manuscrit/Chapitre 1/chapitre 2.md", "---\ntitle: Colliding scene\n---\nScene\n");
  hCol.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");

  hCol.plugin.settings.orders[rootCol.path] = ["Chapitre 2", "Chapitre 1"];
  const colChanged = await hCol.plugin.renumberTitles(rootCol);
  assert.equal(colChanged, 0, "blocking internal folder-note collision must cancel the entire batch before any mutation");
  assert.ok(hCol.byPath.has("Roman/Manuscrit/Chapitre 1/Chapitre 1.md"), "no partial rename may occur");
  assert.ok(hCol.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-2.md"), "no partial rename may occur");
});

test("renumberTitles rolls back completely on mid-batch failure and leaves zero temporary folders", async () => {
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 3/Scene-3.md", "---\ntitle: S3\n---\n");
  h.plugin.settings.orders[root.path] = ["Chapitre 3", "Chapitre 1", "Chapitre 2"];

  let renameCount = 0;
  h.setFailOnRename((_node, _oldPath, newPath) => {
    renameCount += 1;
    // Fail on the 4th rename (mid Phase 2)
    if (renameCount === 4) return new Error(`Simulated EACCES on ${newPath}`);
    return null;
  });

  const changed = await h.plugin.renumberTitles(root);
  assert.equal(changed, 0, "failed batch must roll back completely and report 0 applied");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 1/Scene-1.md"), "Chapitre 1 must be restored");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-2.md"), "Chapitre 2 must be restored");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 3/Scene-3.md"), "Chapitre 3 must be restored");
  const tmpPaths = [...h.byPath.keys()].filter((p) => p.includes("tmp") || p.includes("renumber"));
  assert.deepEqual(tmpPaths, [], "zero temporary folders may be abandoned");
});

test("renumberTitles respects custom chapter names, multiple parts (parPartie), and independent ouvrages", async () => {
  const h = createCaseInsensitiveVaultHarness({
    settings: {
      level1Role: "parties",
      chapterNumbering: "parPartie",
      projectMeta: {
        "Roman/Manuscrit": {
          type: "fiction",
          level1Role: "parties",
          folderWorkspaces: {
            "Tome 2": { version: 1, workspaceRoot: true, ouvrage: true },
          },
        },
      },
    },
  });
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Partie 1/Prologue/Intro.md", "---\ntitle: Intro\n---\n");
  h.addFile("Roman/Manuscrit/Partie 1/Chapitre 5/S1.md", "---\ntitle: S1\n---\n");
  h.addFile("Roman/Manuscrit/Partie 1/Chapitre 1/S2.md", "---\ntitle: S2\n---\n");
  h.addFile("Roman/Manuscrit/Partie 2/Chapitre 9/S3.md", "---\ntitle: S3\n---\n");
  h.addFile("Roman/Manuscrit/Tome 2/Chapitre 7/T2S1.md", "---\ntitle: T2S1\n---\n");

  h.plugin.settings.orders[root.path] = ["Partie 1", "Partie 2", "Tome 2"];
  h.plugin.settings.orders["Roman/Manuscrit/Partie 1"] = ["Prologue", "Chapitre 5", "Chapitre 1"];
  h.plugin.settings.orders["Roman/Manuscrit/Partie 2"] = ["Chapitre 9"];

  await h.plugin.renumberTitles(root);

  // Prologue is custom (untouched) and occupies rank 1 -> Chapitre 5 becomes Chapitre 2, Chapitre 1 becomes Chapitre 3.
  assert.ok(h.byPath.has("Roman/Manuscrit/Partie 1/Prologue/Intro.md"));
  assert.ok(h.byPath.has("Roman/Manuscrit/Partie 1/Chapitre 2/S1.md"));
  assert.ok(h.byPath.has("Roman/Manuscrit/Partie 1/Chapitre 3/S2.md"));
  // Partie 2 resets n=0 under parPartie -> Chapitre 9 becomes Chapitre 1.
  assert.ok(h.byPath.has("Roman/Manuscrit/Partie 2/Chapitre 1/S3.md"));
  // Independent ouvrage Tome 2 must NOT be touched when renumbering the global root!
  assert.ok(h.byPath.has("Roman/Manuscrit/Tome 2/Chapitre 7/T2S1.md"));
});

test("preserveCaseTargetName preserves lowercase, uppercase, and custom spacing while ignoring custom names", () => {
  assert.equal(preserveCaseTargetName("Chapitre 3", "chapitre", 1), "Chapitre 1");
  assert.equal(preserveCaseTargetName("chapitre 3", "chapitre", 1), "chapitre 1");
  assert.equal(preserveCaseTargetName("CHAPITRE  04", "chapitre", 2), "CHAPITRE  2");
  assert.equal(preserveCaseTargetName("chapitre5", "chapitre", 1), "chapitre1");
  assert.equal(preserveCaseTargetName("Prologue", "chapitre", 1), null);
  assert.equal(preserveCaseTargetName("Chapitre 1 — L'arrivée", "chapitre", 2), null);
});

test("RenameMaintenanceQueue handles re-entrant rename events without deadlock and surfaces failures", async () => {
  const queue = new RenameMaintenanceQueue();
  const order = [];

  queue.enqueue("A", "tmp", [
    {
      step: "imageMirror",
      run: async () => {
        order.push("start:A->tmp");
        // Re-entrant enqueue simulating syncImageResourceFolderAfterRename calling fileManager.renameFile()
        queue.enqueue("Images/A", "Images/tmp", [
          {
            step: "nested",
            run: async () => {
              await Promise.resolve();
              order.push("done:Images/A->Images/tmp");
            },
          },
        ]);
        await Promise.resolve();
        order.push("end:A->tmp");
      },
    },
  ]);

  const flush1 = await queue.flush();
  assert.equal(flush1.ok, true);
  assert.deepEqual(order, ["start:A->tmp", "end:A->tmp", "done:Images/A->Images/tmp"]);

  // Failed maintenance step must NEVER be reported as ok.
  queue.enqueue("tmp", "B", [
    {
      step: "annotations",
      run: async () => { throw new Error("Simulated JSON write failure"); },
    },
  ]);
  const flush2 = await queue.flush();
  assert.equal(flush2.ok, false);
  assert.equal(flush2.errors.length, 1);
  assert.equal(flush2.errors[0].step, "annotations");
  assert.equal(flush2.errors[0].oldPath, "tmp");
  assert.equal(flush2.errors[0].newPath, "B");
});

test("rollback never overwrites an existing file if an original path becomes occupied and reports exact paths", async () => {
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");
  h.plugin.settings.orders[root.path] = ["Chapitre 2", "Chapitre 1"];

  let renames = 0;
  h.setFailOnRename((_node, _oldPath, newPath) => {
    renames += 1;
    if (renames === 3) {
      // Simulate an external intruder occupying "Roman/Manuscrit/Chapitre 1" before rollback runs!
      h.addFile("Roman/Manuscrit/chapitre 1/Intruder.md", "Do not overwrite");
      return new Error(`Simulated failure on ${newPath}`);
    }
    return null;
  });

  const host = {
    getOrderedChildren: (f) => h.plugin.getOrderedChildren(f),
    roleOfFolder: (f) => h.plugin.roleOfFolder(f),
    roleOfFile: (f) => h.plugin.roleOfFile(f),
    isFrontMatter: (n) => h.plugin.isFrontMatter(n),
    isOuvrageRoot: () => false,
    folderNoteFor: () => null,
    readFrontmatterTitle: () => "",
    titleFor: (f) => f.basename,
    renameNode: (n, p) => h.plugin.app.fileManager.renameFile(n, p),
    editFileTitle: async () => {},
    findExistingCaseInsensitive: (targetPath, ignoreNode) => {
      const lower = normalizePath(targetPath).toLowerCase();
      for (const [p, node] of h.byPath.entries()) {
        if (node !== ignoreNode && p.toLowerCase() === lower) return node;
      }
      return null;
    },
    flushRenameMaintenance: async () => ({ ok: true, errors: [] }),
  };

  const result = await executeChapterRenumbering(host, root, {
    chapterNumbering: "continu",
    renamePrefix: "chapitre",
  });
  assert.equal(result.status, "rollback-partial");
  assert.equal(result.rollbackFailures.length, 1);
  assert.equal(result.rollbackFailures[0].targetPath, "Roman/Manuscrit/Chapitre 1");
  assert.equal(result.rollbackFailures[0].reason, "destination-occupied");
  // Existing intruder file must NEVER be overwritten or deleted!
  assert.ok(h.byPath.has("Roman/Manuscrit/chapitre 1/Intruder.md"));
  // The other folder (Chapitre 2) was safely rolled back!
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-2.md"));
});

test("rapid consecutive reorders serialize and remap moveStack undo history cleanly", async () => {
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 3/Scene-3.md", "---\ntitle: S3\n---\n");

  const moveStack = [
    { type: "reorder", parentPath: root.path, order: ["Chapitre 1", "Chapitre 2", "Chapitre 3"] },
  ];
  h.plugin.moveStack = moveStack;

  // Trigger two rapid renumberTitles calls back-to-back without awaiting the first.
  h.plugin.settings.orders[root.path] = ["Chapitre 2", "Chapitre 1", "Chapitre 3"];
  const p1 = h.plugin.renumberTitles(root);
  const p2 = h.plugin.renumberTitles(root);
  const [c1, c2] = await Promise.all([p1, p2]);

  assert.equal(c1, 2);
  assert.equal(c2, 0, "second queued pass must plan against live already-renumbered state");
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 1/Scene-2.md"));
  assert.ok(h.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-1.md"));
  // moveStack was remapped simultaneously so Undo restores original Chapitre 1 (now Chapitre 2) first!
  assert.deepEqual(moveStack[0].order, ["Chapitre 2", "Chapitre 1", "Chapitre 3"]);

  // Direct unit check on remapMoveHistoryPaths for a 3-way rotation
  const rotStack = [{ type: "reorder", parentPath: "M", order: ["Chapitre 1", "Chapitre 2", "Chapitre 3"] }];
  remapMoveHistoryPaths(rotStack, new Map([
    ["M/Chapitre 3", "M/Chapitre 1"],
    ["M/Chapitre 1", "M/Chapitre 2"],
    ["M/Chapitre 2", "M/Chapitre 3"],
  ]));
  assert.deepEqual(rotStack[0].order, ["Chapitre 2", "Chapitre 3", "Chapitre 1"]);
});

test("review defect 1: RenameMaintenanceQueue flush waits for synchronously re-enqueued task blocked on a controlled promise", async () => {
  const queue = new RenameMaintenanceQueue();
  let releaseSecond;
  const secondGate = new Promise((resolve) => { releaseSecond = resolve; });
  let secondFinished = false;

  queue.enqueue("A", "tmp", [
    {
      step: "first",
      run: async () => {
        // Synchronously enqueue second task BEFORE the first await!
        queue.enqueue("Images/A", "Images/tmp", [
          {
            step: "second",
            run: async () => {
              await secondGate;
              secondFinished = true;
            },
          },
        ]);
        await Promise.resolve();
      },
    },
  ]);

  let flushResolved = false;
  const flushPromise = queue.flush().then((res) => {
    flushResolved = true;
    return res;
  });

  // Yield microtask turns deterministically (no arbitrary setTimeout):
  // flush() MUST remain pending while the synchronously re-enqueued second task awaits secondGate.
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  assert.equal(secondFinished, false);
  assert.equal(flushResolved, false, "flush() must not resolve while synchronously re-enqueued task is still running");

  releaseSecond();
  const result = await flushPromise;
  assert.equal(secondFinished, true);
  assert.equal(flushResolved, true);
  assert.equal(result.ok, true);
});

test("review defect 2: rollback maintenance failure is preserved and yields rollback-partial instead of rolled-back", async () => {
  const h = createCaseInsensitiveVaultHarness();
  const root = h.addFolder("Roman/Manuscrit");
  h.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  h.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");
  h.plugin.settings.orders[root.path] = ["Chapitre 2", "Chapitre 1"];

  let flushCall = 0;
  const host = {
    getOrderedChildren: (f) => h.plugin.getOrderedChildren(f),
    roleOfFolder: (f) => h.plugin.roleOfFolder(f),
    roleOfFile: (f) => h.plugin.roleOfFile(f),
    isFrontMatter: (n) => h.plugin.isFrontMatter(n),
    isOuvrageRoot: () => false,
    folderNoteFor: () => null,
    readFrontmatterTitle: () => "",
    titleFor: (f) => f.basename,
    renameNode: (n, p) => h.plugin.app.fileManager.renameFile(n, p),
    editFileTitle: async () => {},
    findExistingCaseInsensitive: (targetPath, ignoreNode) => {
      const lower = normalizePath(targetPath).toLowerCase();
      for (const [p, node] of h.byPath.entries()) {
        if (node !== ignoreNode && p.toLowerCase() === lower) return node;
      }
      return null;
    },
    flushRenameMaintenance: async () => {
      flushCall += 1;
      if (flushCall === 1) return { ok: true, errors: [] }; // pre-flush
      if (flushCall === 2) {
        return {
          ok: false,
          errors: [{ step: "annotations", oldPath: "Roman/Manuscrit/Chapitre 2", newPath: "tmp-0", error: new Error("phase 1 error") }],
        };
      }
      // Rollback flush ALSO fails!
      return {
        ok: false,
        errors: [{ step: "crossReferences", oldPath: "tmp-0", newPath: "Roman/Manuscrit/Chapitre 2", error: new Error("rollback error") }],
      };
    },
  };

  const result = await executeChapterRenumbering(host, root, {
    chapterNumbering: "continu",
    renamePrefix: "chapitre",
  });

  assert.equal(result.status, "rollback-partial", "rollback with maintenance failure must never report rolled-back");
  assert.equal(result.maintenanceErrors.length, 2, "both initial and rollback maintenance errors must be preserved");
  assert.equal(result.maintenanceErrors[1].step, "crossReferences");
  assert.ok(result.rollbackFailures.length >= 1, "rollback maintenance failure must be surfaced in rollbackFailures");
});

test("review defect 3: renumberTitles handles aborted settings persistence and saveData exceptions without false success or destructive rollback", async () => {
  // 3A. Aborted settings persistence (disk becomes unreadable during renumberTitles save)
  const hAbort = createCaseInsensitiveVaultHarness();
  const rootAbort = hAbort.addFolder("Roman/Manuscrit");
  hAbort.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  hAbort.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");
  hAbort.setDisk(cloneJson(hAbort.plugin.settings));
  await hAbort.plugin.loadSettings();
  hAbort.plugin.settings.autoRename = true;
  hAbort.plugin.settings.orders[rootAbort.path] = ["Chapitre 2", "Chapitre 1"];
  await hAbort.plugin.saveSettings();

  // Disk becomes corrupt before renumberTitles saves updated orders.
  hAbort.plugin.loadData = async () => { throw new SyntaxError("Unexpected end of JSON"); };
  hAbort.notices.length = 0;

  await hAbort.plugin.renumberTitles(rootAbort);
  const abortOutcome = typeof mainExports.getLastRenumberOutcome === "function" ? mainExports.getLastRenumberOutcome(hAbort.plugin) : null;
  assert.ok(abortOutcome, "getLastRenumberOutcome must report the explicit outcome");
  assert.equal(abortOutcome.status, "settings-aborted");
  assert.equal(abortOutcome.reason, "disk-invalid");
  assert.ok(hAbort.notices.length >= 1, "warning notice must be emitted when settings persistence is aborted");
  // Physical renames must NOT be destructively rolled back when disk protection aborts saveData.
  assert.ok(hAbort.byPath.has("Roman/Manuscrit/Chapitre 1/Scene-2.md"));
  assert.ok(hAbort.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-1.md"));

  // 3B. Exception thrown by saveData() (disk full ENOSPC)
  const hErr = createCaseInsensitiveVaultHarness();
  const rootErr = hErr.addFolder("Roman/Manuscrit");
  hErr.addFile("Roman/Manuscrit/Chapitre 1/Scene-1.md", "---\ntitle: S1\n---\n");
  hErr.addFile("Roman/Manuscrit/Chapitre 2/Scene-2.md", "---\ntitle: S2\n---\n");
  hErr.setDisk(cloneJson(hErr.plugin.settings));
  await hErr.plugin.loadSettings();
  hErr.plugin.settings.autoRename = true;
  hErr.plugin.settings.orders[rootErr.path] = ["Chapitre 2", "Chapitre 1"];
  await hErr.plugin.saveSettings();

  hErr.plugin.saveData = async () => { throw new Error("ENOSPC: disk full"); };
  hErr.notices.length = 0;

  await hErr.plugin.renumberTitles(rootErr);
  const errOutcome = typeof mainExports.getLastRenumberOutcome === "function" ? mainExports.getLastRenumberOutcome(hErr.plugin) : null;
  assert.ok(errOutcome, "getLastRenumberOutcome must report persistence error");
  assert.equal(errOutcome.status, "settings-error");
  assert.match(errOutcome.reason, /ENOSPC/);
  assert.ok(hErr.notices.length >= 1, "warning notice must be emitted when saveData throws");
  assert.ok(hErr.byPath.has("Roman/Manuscrit/Chapitre 1/Scene-2.md"));
  assert.ok(hErr.byPath.has("Roman/Manuscrit/Chapitre 2/Scene-1.md"));
});
