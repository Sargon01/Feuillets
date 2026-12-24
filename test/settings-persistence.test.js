import assert from "node:assert/strict";
import test from "node:test";
import { TFile, TFolder } from "obsidian";
import FeuilletsPlugin, { recoverConflictSnapshot } from "../src/main.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import {
  SettingsPersistenceCoordinator,
  applyConflictSnapshotToSettings,
  applyNonOverlappingUpdatesInPlace,
  isRefreshingExternalSettings,
  parseConflictSnapshot,
} from "../src/services/settings-persistence.js";
import { buildFeuilProjectExportPlan } from "../src/services/feuil-project-export.js";

function cloneJson(value) {
  return value === null || value === undefined ? value : JSON.parse(JSON.stringify(value));
}

function createHarness(initialDisk = undefined, options = {}) {
  let disk = initialDisk === undefined ? null : cloneJson(initialDisk);
  let loadCount = 0;
  let saveCount = 0;
  let renderCount = 0;
  const conflictFiles = new Map();
  const conflictDirs = new Set();
  const createdFiles = [];
  const vaultCreatedFiles = [];
  const warnings = [];

  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.manifest = { id: "feuillets", name: "Feuillets", version: "4.6.1", dir: ".obsidian/plugins/feuillets" };
  plugin.app = {
    vault: {
      getAbstractFileByPath: () => null,
      getRoot: () => ({ path: "", children: [] }),
      create: async (path, content) => {
        vaultCreatedFiles.push({ path, content });
        return { path };
      },
      adapter: {
        exists: async (path) => conflictDirs.has(path) || conflictFiles.has(path),
        mkdir: async (path) => {
          if (options.failConflictWrite) throw new Error("Disk full");
          conflictDirs.add(path);
        },
        write: async (path, content) => {
          if (options.failConflictWrite) throw new Error("Disk full");
          conflictFiles.set(path, content);
          createdFiles.push(path);
        },
        read: async (path) => {
          if (!conflictFiles.has(path)) throw new Error(`ENOENT: ${path}`);
          return conflictFiles.get(path);
        },
        list: async (dir) => ({
          files: Array.from(conflictFiles.keys()).filter((p) => p.startsWith(`${dir}/`)),
          folders: [],
        }),
      },
    },
    workspace: {
      getLeavesOfType: () => [],
      getActiveFile: () => null,
    },
  };

  plugin.loadData = async () => {
    loadCount += 1;
    if (options.onLoad) return await options.onLoad(disk, loadCount);
    return cloneJson(disk);
  };
  plugin.saveData = async (data) => {
    saveCount += 1;
    const copy = cloneJson(data);
    if (options.onSave) await options.onSave(copy, saveCount);
    disk = copy;
  };
  plugin.trimStats = () => {};
  plugin.renderAllViews = () => { renderCount += 1; };
  plugin.applyIndentClass = () => {};
  plugin.applyLiveTypoClasses = () => {};
  plugin.applyLeanInterfaceClasses = () => {};
  plugin.applyWritingColors = () => {};
  plugin.refreshRibbonIcons = () => {};
  plugin.updateStatusBar = async () => {};
  plugin.refreshJournalViews = () => {};
  plugin.formattingMarks = { refresh: () => {} };
  plugin.carnetLifecycle = { refresh: () => {} };
  plugin.getProjectFolder = () => null;
  plugin._notifySettingsWarning = (message) => { warnings.push(message); };

  return {
    plugin,
    getDisk: () => cloneJson(disk),
    setDisk: (next) => { disk = next === undefined ? null : cloneJson(next); },
    getLoadCount: () => loadCount,
    getSaveCount: () => saveCount,
    getRenderCount: () => renderCount,
    conflictFiles,
    createdFiles,
    vaultCreatedFiles,
    warnings,
  };
}

function basePersistedSettings(overrides = {}) {
  return {
    ...cloneJson(DEFAULT_SETTINGS),
    projectTypeMigrationVersion: 1,
    projectFolder: "Novel/Manuscript",
    projects: ["Novel/Manuscript"],
    orders: {
      "Novel/Manuscript": ["Chapter A", "Chapter B", "Chapter C"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter A": 1,
      "Novel/Manuscript/Chapter B": 2,
      "Novel/Manuscript/Chapter C": 3,
    },
    projectMeta: {
      "Novel/Manuscript": {
        type: "fiction",
        level1Role: "chapitres",
        journalStats: {
          "2026-12-23": { start: 100, latest: 250 },
        },
      },
    },
    sessionGoal: 500,
    binderCompact: false,
    ...overrides,
  };
}

test("onExternalSettingsChange reloads external changes in place with a single read and zero write-back", async () => {
  const h = createHarness(basePersistedSettings());
  await h.plugin.loadSettings();
  const initialRef = h.plugin.settings;
  const loadsBefore = h.getLoadCount();
  const savesBefore = h.getSaveCount();

  const external = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter A", "Chapter B"],
      "Novel/Manuscript/Chapter A": ["Scene-2.md", "Scene-1.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter C": 1,
      "Novel/Manuscript/Chapter A": 2,
      "Novel/Manuscript/Chapter B": 3,
    },
    sessionGoal: 1200,
  });
  h.setDisk(external);

  assert.equal(typeof h.plugin.onExternalSettingsChange, "function");
  await h.plugin.onExternalSettingsChange();

  assert.equal(h.plugin.settings, initialRef, "root settings object reference must be preserved in place");
  assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript"], ["Chapter C", "Chapter A", "Chapter B"]);
  assert.equal(h.plugin.settings.folderPositions["Novel/Manuscript/Chapter C"], 1);
  assert.equal(h.plugin.settings.sessionGoal, 1200);
  assert.equal(h.getLoadCount() - loadsBefore, 1, "external reload must perform exactly one read");
  assert.equal(h.getSaveCount(), savesBefore, "external reload must never write back to disk");
});

test("saveSettings merges independent external order changes instead of overwriting them on Journal or UI save", async () => {
  const h = createHarness(basePersistedSettings());
  await h.plugin.loadSettings();

  // Instance A changes orders, folderPositions, and sessionGoal on disk before B reloads.
  const external = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter B", "Chapter A"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter C": 1,
      "Novel/Manuscript/Chapter B": 2,
      "Novel/Manuscript/Chapter A": 3,
    },
    sessionGoal: 999,
  });
  h.setDisk(external);

  // Instance B performs unrelated changes (Journal stats + binderCompact) and saves.
  h.plugin.settings.projectMeta["Novel/Manuscript"].journalStats["2026-12-24"] = { start: 250, latest: 420 };
  h.plugin.settings.binderCompact = true;
  await h.plugin.saveSettings();

  const disk = h.getDisk();
  assert.deepEqual(disk.orders["Novel/Manuscript"], ["Chapter C", "Chapter B", "Chapter A"]);
  assert.equal(disk.folderPositions["Novel/Manuscript/Chapter C"], 1);
  assert.equal(disk.sessionGoal, 999);
  assert.equal(disk.binderCompact, true);
  assert.deepEqual(disk.projectMeta["Novel/Manuscript"].journalStats["2026-12-24"], { start: 250, latest: 420 });
  assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript"], ["Chapter C", "Chapter B", "Chapter A"]);
});

test("structural conflict on the same folder order preserves disk, saves durable local conflict snapshot, and keeps disjoint edits", async () => {
  const h = createHarness(basePersistedSettings());
  await h.plugin.loadSettings();

  // Instance A changes Chapter order to [C, A, B].
  const external = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter A", "Chapter B"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter C": 1,
      "Novel/Manuscript/Chapter A": 2,
      "Novel/Manuscript/Chapter B": 3,
    },
  });
  h.setDisk(external);

  // Instance B concurrently changes the SAME folder order to [B, C, A] AND an unrelated setting.
  h.plugin.settings.orders["Novel/Manuscript"] = ["Chapter B", "Chapter C", "Chapter A"];
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter B"] = 1;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter C"] = 2;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter A"] = 3;
  h.plugin.settings.binderCompact = true;

  await h.plugin.saveSettings();

  const disk = h.getDisk();
  assert.deepEqual(disk.orders["Novel/Manuscript"], ["Chapter C", "Chapter A", "Chapter B"], "external order must not be silently overwritten");
  assert.equal(disk.folderPositions["Novel/Manuscript/Chapter C"], 1, "folderPositions must stay coherent with orders");
  assert.equal(disk.binderCompact, true, "disjoint local change must still be preserved");
  assert.equal(h.createdFiles.length, 1, "discarded local state must be durably persisted");
  assert.equal(h.vaultCreatedFiles.length, 0, "conflict snapshot must never be written into vault or project folders");
  const snapshotPath = h.createdFiles[0];
  assert.match(snapshotPath, /^\.obsidian\/plugins\/feuillets\/conflicts\/settings-conflict-.*\.json$/);
  const parsedSnapshot = parseConflictSnapshot(JSON.parse(h.conflictFiles.get(snapshotPath)));
  assert.ok(parsedSnapshot, "conflict snapshot must parse cleanly as version 1 structured snapshot");
  assert.equal(parsedSnapshot.conflicts.length, 1);
  assert.equal(parsedSnapshot.conflicts[0].unit, "orders:Novel/Manuscript");
  assert.deepEqual(parsedSnapshot.conflicts[0].localValue.order, ["Chapter B", "Chapter C", "Chapter A"]);
  assert.deepEqual(parsedSnapshot.conflicts[0].externalValue.order, ["Chapter C", "Chapter A", "Chapter B"]);
});

test("structural conflict aborts write when durable conflict preservation fails", async () => {
  const h = createHarness(basePersistedSettings(), { failConflictWrite: true });
  await h.plugin.loadSettings();

  const external = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter A", "Chapter B"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter C": 1,
      "Novel/Manuscript/Chapter A": 2,
      "Novel/Manuscript/Chapter B": 3,
    },
  });
  h.setDisk(external);

  h.plugin.settings.orders["Novel/Manuscript"] = ["Chapter B", "Chapter A", "Chapter C"];
  const savesBefore = h.getSaveCount();
  await h.plugin.saveSettings();

  assert.equal(h.getSaveCount(), savesBefore, "conflicting write must be aborted when snapshot preservation fails");
  assert.deepEqual(h.getDisk().orders["Novel/Manuscript"], ["Chapter C", "Chapter A", "Chapter B"]);
  assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript"], ["Chapter B", "Chapter A", "Chapter C"], "local state remains untouched in memory");
});

test("local mutations during in-flight loadData and saveData are never lost and coalesced promises resolve only after persistence", async () => {
  let releaseFirstSave;
  let firstSaveStarted;
  const firstSaveReady = new Promise((resolve) => { firstSaveStarted = resolve; });
  const firstSaveGate = new Promise((resolve) => { releaseFirstSave = resolve; });

  const h = createHarness(basePersistedSettings(), {
    onSave: async (_copy, count) => {
      if (count === 1) {
        firstSaveStarted();
        await firstSaveGate;
      }
    },
  });
  await h.plugin.loadSettings();

  // First save starts and blocks inside saveData.
  h.plugin.settings.binderCompact = true;
  const p1 = h.plugin.saveSettings();
  await firstSaveReady;

  // Nested mutations arrive WHILE saveData #1 is in flight!
  h.plugin.settings.orders["Novel/Manuscript"] = ["Chapter B", "Chapter A", "Chapter C"];
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter B"] = 1;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter A"] = 2;
  h.plugin.settings.projectMeta["Novel/Manuscript"].name = "Updated During Save";
  const p2 = h.plugin.saveSettings();

  let p2Resolved = false;
  void p2.then(() => { p2Resolved = true; });
  await Promise.resolve();
  assert.equal(p2Resolved, false, "p2 must not resolve before its mutations are written");

  releaseFirstSave();
  await p1;
  await p2;

  assert.equal(p2Resolved, true);
  assert.equal(h.getSaveCount(), 2, "follow-up save pass must persist mutations made during save #1");
  const disk = h.getDisk();
  assert.equal(disk.binderCompact, true);
  assert.deepEqual(disk.orders["Novel/Manuscript"], ["Chapter B", "Chapter A", "Chapter C"]);
  assert.equal(disk.folderPositions["Novel/Manuscript/Chapter B"], 1);
  assert.equal(disk.projectMeta["Novel/Manuscript"].name, "Updated During Save");
});

test("invalid, incomplete, or transiently missing data.json protects live settings and never overwrites disk", async () => {
  let mode = "ok";
  const h = createHarness(basePersistedSettings(), {
    onLoad: async (disk) => {
      if (mode === "syntax") throw new SyntaxError("Unexpected end of JSON input");
      if (mode === "empty") return {};
      if (mode === "missing") return null;
      if (mode === "array") return ["corrupt"];
      return cloneJson(disk);
    },
  });
  await h.plugin.loadSettings();
  const savesBefore = h.getSaveCount();

  for (const nextMode of ["syntax", "empty", "missing", "array"]) {
    mode = nextMode;
    await h.plugin.onExternalSettingsChange();
    assert.deepEqual(
      h.plugin.settings.orders["Novel/Manuscript"],
      ["Chapter A", "Chapter B", "Chapter C"],
      `live orders must survive ${nextMode} external payload`,
    );
    assert.equal(h.getSaveCount(), savesBefore, `reload must not write on ${nextMode}`);

    await h.plugin.saveSettings();
    assert.equal(h.getSaveCount(), savesBefore, `saveSettings must not overwrite disk on ${nextMode}`);
  }
});

test("first startup without data.json isolates defaults and permits the first legitimate saveSettings", async () => {
  const h = createHarness(null);
  await h.plugin.loadSettings();

  assert.notEqual(h.plugin.settings.orders, DEFAULT_SETTINGS.orders, "orders must not alias DEFAULT_SETTINGS");
  assert.notEqual(h.plugin.settings.projectMeta, DEFAULT_SETTINGS.projectMeta, "projectMeta must not alias DEFAULT_SETTINGS");

  h.plugin.settings.orders["First/Manuscript"] = ["Chapter 1"];
  await h.plugin.saveSettings();

  assert.deepEqual(h.getDisk().orders["First/Manuscript"], ["Chapter 1"]);
  assert.deepEqual(DEFAULT_SETTINGS.orders, {}, "DEFAULT_SETTINGS singleton must never be mutated");
});

test("echo onExternalSettingsChange after our own saveSettings triggers no view re-render and no write loop", async () => {
  const h = createHarness(basePersistedSettings());
  await h.plugin.loadSettings();
  h.plugin.settings.sessionGoal = 777;
  await h.plugin.saveSettings();

  const rendersBefore = h.getRenderCount();
  const savesBefore = h.getSaveCount();
  await h.plugin.onExternalSettingsChange();

  assert.equal(h.getRenderCount(), rendersBefore, "self-write echo must not trigger view re-renders");
  assert.equal(h.getSaveCount(), savesBefore, "self-write echo must not trigger another save");
});

test("semantic units: disjoint parent orders merge cleanly while orders and folderPositions of the same parent stay atomic", async () => {
  const h = createHarness(basePersistedSettings());
  await h.plugin.loadSettings();

  // External changes top-level folder order; local changes inner Chapter A scene order.
  const external = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter B", "Chapter A"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter C": 1,
      "Novel/Manuscript/Chapter B": 2,
      "Novel/Manuscript/Chapter A": 3,
    },
  });
  h.setDisk(external);

  h.plugin.settings.orders["Novel/Manuscript/Chapter A"] = ["Scene-2.md", "Scene-1.md"];
  await h.plugin.saveSettings();

  assert.equal(h.createdFiles.length, 0, "disjoint parent folders must merge with zero conflict");
  assert.deepEqual(h.getDisk().orders["Novel/Manuscript"], ["Chapter C", "Chapter B", "Chapter A"]);
  assert.deepEqual(h.getDisk().orders["Novel/Manuscript/Chapter A"], ["Scene-2.md", "Scene-1.md"]);

  // Now external changes orders["Novel/Manuscript"] while local only edits folderPositions of that same parent.
  const external2 = h.getDisk();
  external2.orders["Novel/Manuscript"] = ["Chapter B", "Chapter C", "Chapter A"];
  external2.folderPositions["Novel/Manuscript/Chapter B"] = 1;
  external2.folderPositions["Novel/Manuscript/Chapter C"] = 2;
  external2.folderPositions["Novel/Manuscript/Chapter A"] = 3;
  h.setDisk(external2);

  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter A"] = 1;
  await h.plugin.saveSettings();

  assert.equal(h.createdFiles.length, 1, "diverging folderPositions under the same parent must be treated as one order unit conflict");
  assert.deepEqual(h.getDisk().orders["Novel/Manuscript"], ["Chapter B", "Chapter C", "Chapter A"]);
  assert.equal(h.getDisk().folderPositions["Novel/Manuscript/Chapter A"], 3);
});

test("semantic units: outline config, folderWorkspaces, carnets, and journalStats reconcile without tearing", async () => {
  const initial = basePersistedSettings({
    projectMeta: {
      "Novel/Manuscript": {
        type: "fiction",
        level1Role: "chapitres",
        outlineCols: { synopsis: true, status: true, words: true },
        outlineColumnOrder: ["synopsis", "status", "words"],
        outlineSort: { column: "binder", direction: "asc" },
        dateDisplayFormat: "long",
        folderWorkspaces: {
          "Chapter A": { version: 1, workspaceRoot: true, wordGoal: 1000 },
          "Chapter B": { version: 1, workspaceRoot: true, wordGoal: 2000 },
        },
        folderCarnets: {
          "Chapter A": { path: "Novel/_Feuillets/Carnets/A.canvas", createdAt: 100 },
        },
        journalStats: {
          "2026-12-23": { start: 100, latest: 200 },
        },
      },
    },
  });
  const h = createHarness(initial);
  await h.plugin.loadSettings();

  // External updates Chapter B workspace, adds a carnet on Chapter B, and updates 2026-12-23 stats.
  const external = cloneJson(initial);
  external.projectMeta["Novel/Manuscript"].folderWorkspaces["Chapter B"].wordGoal = 2500;
  external.projectMeta["Novel/Manuscript"].folderCarnets["Chapter B"] = {
    path: "Novel/_Feuillets/Carnets/B.canvas",
    createdAt: 200,
  };
  external.projectMeta["Novel/Manuscript"].journalStats["2026-12-23"] = { start: 100, latest: 220 };
  h.setDisk(external);

  // Local updates Chapter A workspace, changes outline config, and records 2026-12-24 stats.
  h.plugin.settings.projectMeta["Novel/Manuscript"].folderWorkspaces["Chapter A"].wordGoal = 1500;
  h.plugin.settings.projectMeta["Novel/Manuscript"].outlineColumnOrder = ["words", "synopsis", "status"];
  h.plugin.settings.projectMeta["Novel/Manuscript"].journalStats["2026-12-24"] = { start: 220, latest: 310 };
  await h.plugin.saveSettings();

  assert.equal(h.createdFiles.length, 0, "disjoint semantic units must merge cleanly");
  const meta = h.getDisk().projectMeta["Novel/Manuscript"];
  assert.equal(meta.folderWorkspaces["Chapter A"].wordGoal, 1500);
  assert.equal(meta.folderWorkspaces["Chapter B"].wordGoal, 2500);
  assert.equal(meta.folderCarnets["Chapter A"].path, "Novel/_Feuillets/Carnets/A.canvas");
  assert.equal(meta.folderCarnets["Chapter B"].path, "Novel/_Feuillets/Carnets/B.canvas");
  assert.deepEqual(meta.outlineColumnOrder, ["words", "synopsis", "status"]);
  assert.deepEqual(meta.journalStats["2026-12-23"], { start: 100, latest: 220 });
  assert.deepEqual(meta.journalStats["2026-12-24"], { start: 220, latest: 310 });

  // Same-date journalStats divergence must not invent Math.max and must not create structural conflict files.
  const externalSameDay = h.getDisk();
  externalSameDay.projectMeta["Novel/Manuscript"].journalStats["2026-12-24"] = { start: 220, latest: 180 };
  h.setDisk(externalSameDay);
  h.plugin.settings.projectMeta["Novel/Manuscript"].journalStats["2026-12-24"] = { start: 220, latest: 350 };
  await h.plugin.saveSettings();

  assert.equal(h.createdFiles.length, 0, "same-date journalStats divergence is non-structural telemetry");
  assert.deepEqual(h.getDisk().projectMeta["Novel/Manuscript"].journalStats["2026-12-24"], { start: 220, latest: 180 });
});

test("save triggered before, during, and after external reload preserves both external and local edits", async () => {
  let releaseReloadRead;
  let reloadReadStarted;
  const reloadReadReady = new Promise((resolve) => { reloadReadStarted = resolve; });
  const reloadReadGate = new Promise((resolve) => { releaseReloadRead = resolve; });
  let blockNextLoad = false;

  const h = createHarness(basePersistedSettings(), {
    onLoad: async (disk) => {
      if (blockNextLoad) {
        blockNextLoad = false;
        reloadReadStarted();
        await reloadReadGate;
      }
      return cloneJson(disk);
    },
  });
  await h.plugin.loadSettings();

  // Save BEFORE reload
  h.plugin.settings.fontSize = 16;
  await h.plugin.saveSettings();
  assert.equal(h.getDisk().fontSize, 16);

  // External change arrives on disk while reload blocks inside loadData
  const external = h.getDisk();
  external.orders["Novel/Manuscript"] = ["Chapter C", "Chapter A", "Chapter B"];
  external.folderPositions["Novel/Manuscript/Chapter C"] = 1;
  external.folderPositions["Novel/Manuscript/Chapter A"] = 2;
  external.folderPositions["Novel/Manuscript/Chapter B"] = 3;
  h.setDisk(external);

  blockNextLoad = true;
  const reloadPromise = h.plugin.onExternalSettingsChange();
  await reloadReadReady;

  // Local mutation + save DURING in-flight reload
  h.plugin.settings.binderCompact = true;
  h.plugin.settings.projectMeta["Novel/Manuscript"].description = "Edited during reload";
  const saveDuringReload = h.plugin.saveSettings();

  releaseReloadRead();
  await reloadPromise;
  await saveDuringReload;

  // Save AFTER reload
  h.plugin.settings.sessionGoal = 888;
  await h.plugin.saveSettings();

  const finalDisk = h.getDisk();
  assert.equal(finalDisk.fontSize, 16);
  assert.deepEqual(finalDisk.orders["Novel/Manuscript"], ["Chapter C", "Chapter A", "Chapter B"]);
  assert.equal(finalDisk.binderCompact, true);
  assert.equal(finalDisk.projectMeta["Novel/Manuscript"].description, "Edited during reload");
  assert.equal(finalDisk.sessionGoal, 888);
});

test("coalesced callers arriving during an in-flight saveData wait for the next pass and persist all nested edits", async () => {
  let releaseFirstSave;
  let firstSaveStarted;
  const firstSaveReady = new Promise((resolve) => { firstSaveStarted = resolve; });
  const firstSaveGate = new Promise((resolve) => { releaseFirstSave = resolve; });

  const h = createHarness(basePersistedSettings(), {
    onSave: async (_copy, count) => {
      if (count === 1) {
        firstSaveStarted();
        await firstSaveGate;
      }
    },
  });
  await h.plugin.loadSettings();

  h.plugin.settings.fontSize = 15;
  const p1 = h.plugin.saveSettings();
  await firstSaveReady;

  // Two distinct callers mutate nested fields during save #1 and both call saveSettings().
  h.plugin.settings.projectMeta["Novel/Manuscript"].author = "Author Two";
  const p2 = h.plugin.saveSettings();
  h.plugin.settings.orders["Novel/Manuscript/Chapter A"] = ["Scene-2.md", "Scene-1.md"];
  const p3 = h.plugin.saveSettings();

  assert.equal(p2, p3, "callers queued before the next snapshot share one coalesced save pass");

  let p2Done = false;
  let p3Done = false;
  void p2.then(() => { p2Done = true; });
  void p3.then(() => { p3Done = true; });
  await Promise.resolve();
  assert.equal(p2Done, false);
  assert.equal(p3Done, false);

  releaseFirstSave();
  await Promise.all([p1, p2, p3]);

  assert.equal(p2Done, true);
  assert.equal(p3Done, true);
  assert.equal(h.getSaveCount(), 2);
  assert.equal(h.getDisk().fontSize, 15);
  assert.equal(h.getDisk().projectMeta["Novel/Manuscript"].author, "Author Two");
  assert.deepEqual(h.getDisk().orders["Novel/Manuscript/Chapter A"], ["Scene-2.md", "Scene-1.md"]);
});

test("isRefreshingExternalSettings is true only during external view refresh, preventing write-back loops", async () => {
  const h = createHarness(basePersistedSettings());
  await h.plugin.loadSettings();

  let sawFlagDuringRender = false;
  h.plugin.renderAllViews = () => {
    sawFlagDuringRender = isRefreshingExternalSettings(h.plugin);
  };

  const external = basePersistedSettings({ sessionGoal: 750 });
  h.setDisk(external);
  await h.plugin.onExternalSettingsChange();

  assert.equal(sawFlagDuringRender, true, "refresh flag must be active while views render external changes");
  assert.equal(isRefreshingExternalSettings(h.plugin), false, "refresh flag must reset immediately after refresh");
});

test("conflict snapshots stay inside plugin config dir and never leak into .feuil project exports", async () => {
  const h = createHarness(basePersistedSettings({
    projects: ["Novel/Manuscript", "PrivateBook/Manuscript"],
    projectMeta: {
      "Novel/Manuscript": { type: "fiction", level1Role: "chapitres", name: "Public Novel" },
      "PrivateBook/Manuscript": { type: "fiction", level1Role: "chapitres", name: "Confidential Draft" },
    },
  }));
  await h.plugin.loadSettings();

  // Trigger a structural conflict on Novel/Manuscript order.
  const external = h.getDisk();
  external.orders["Novel/Manuscript"] = ["Chapter C", "Chapter A", "Chapter B"];
  external.folderPositions["Novel/Manuscript/Chapter C"] = 1;
  external.folderPositions["Novel/Manuscript/Chapter A"] = 2;
  external.folderPositions["Novel/Manuscript/Chapter B"] = 3;
  h.setDisk(external);

  h.plugin.settings.orders["Novel/Manuscript"] = ["Chapter B", "Chapter C", "Chapter A"];
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter B"] = 1;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter C"] = 2;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter A"] = 3;
  await h.plugin.saveSettings();

  assert.equal(h.createdFiles.length, 1);
  assert.equal(h.vaultCreatedFiles.length, 0, "no file may be created inside the project folder");
  const snapshotPath = h.createdFiles[0];
  assert.ok(snapshotPath.startsWith(".obsidian/plugins/feuillets/conflicts/"));

  // Snapshot payload itself must contain ONLY the conflicted unit, never unrelated projects' metadata.
  const rawSnapshot = h.conflictFiles.get(snapshotPath);
  assert.equal(rawSnapshot.includes("Confidential Draft"), false, "conflict snapshot must not leak unrelated project metadata");

  // Exporting Novel/Manuscript as a .feuil archive must contain zero conflict files.
  const projectRoot = new TFolder("Novel", []);
  const manuscriptRoot = new TFolder("Novel/Manuscript", []);
  const chapterA = new TFolder("Novel/Manuscript/Chapter A", []);
  const scene1 = new TFile("Novel/Manuscript/Chapter A/Scene-1.md");
  scene1.parent = chapterA;
  chapterA.parent = manuscriptRoot;
  chapterA.children = [scene1];
  manuscriptRoot.parent = projectRoot;
  manuscriptRoot.children = [chapterA];
  projectRoot.children = [manuscriptRoot];
  const byPath = new Map([
    [projectRoot.path, projectRoot],
    [manuscriptRoot.path, manuscriptRoot],
    [chapterA.path, chapterA],
    [scene1.path, scene1],
  ]);
  const exportApp = {
    vault: {
      getAbstractFileByPath: (p) => byPath.get(p) ?? null,
      readBinary: async () => new TextEncoder().encode("# Scene 1\n").buffer,
    },
    metadataCache: {
      getFileCache: () => ({ frontmatter: { title: "Scene 1", order: 1 } }),
    },
  };
  const plan = await buildFeuilProjectExportPlan(
    exportApp,
    h.plugin.settings,
    "4.6.1",
    "pkg-conflict-isolation-test",
    "2026-12-24T12:00:00Z",
  );
  const archivePaths = [...Object.keys(plan.files), ...plan.directories];
  assert.ok(archivePaths.includes("project/Manuscript/Chapter A/Scene-1.md"));
  assert.equal(
    archivePaths.some((entry) => entry.includes("conflict") || entry.includes("conflit") || entry.includes(".obsidian")),
    false,
    ".feuil archive plan must never include conflict snapshots or plugin config files",
  );
  assert.equal(
    JSON.stringify(plan.manifest).includes("Confidential Draft"),
    false,
    ".feuil manifest must never leak unrelated project metadata",
  );
});

test("selective conflict recovery restores only conflicted units without overwriting newer settings", async () => {
  const h = createHarness(basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter A", "Chapter B", "Chapter C"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md", "Scene-3.md"],
    },
    projectMeta: {
      "Novel/Manuscript": { type: "fiction", level1Role: "chapitres", name: "Initial Title" },
      "Other/Manuscript": { type: "essais", name: "Other Project" },
    },
  }));
  await h.plugin.loadSettings();

  // Concurrent scene reorder of the SAME chapter + structural metadata conflict.
  const external = h.getDisk();
  external.orders["Novel/Manuscript/Chapter A"] = ["Scene-3.md", "Scene-2.md", "Scene-1.md"];
  external.projectMeta["Novel/Manuscript"].name = "External Title";
  h.setDisk(external);

  h.plugin.settings.orders["Novel/Manuscript/Chapter A"] = ["Scene-2.md", "Scene-3.md", "Scene-1.md"];
  h.plugin.settings.projectMeta["Novel/Manuscript"].name = "Local Title";
  await h.plugin.saveSettings();

  assert.equal(h.createdFiles.length, 1);
  assert.deepEqual(h.getDisk().orders["Novel/Manuscript/Chapter A"], ["Scene-3.md", "Scene-2.md", "Scene-1.md"]);
  assert.equal(h.getDisk().projectMeta["Novel/Manuscript"].name, "External Title");

  // User later changes unrelated newer settings (sessionGoal, fontSize, another folder order, another project).
  h.plugin.settings.sessionGoal = 2222;
  h.plugin.settings.fontSize = 19;
  h.plugin.settings.orders["Novel/Manuscript"] = ["Chapter B", "Chapter A", "Chapter C"];
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter B"] = 1;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter A"] = 2;
  h.plugin.settings.folderPositions["Novel/Manuscript/Chapter C"] = 3;
  h.plugin.settings.projectMeta["Other/Manuscript"].name = "Newer Other Project";
  await h.plugin.saveSettings();

  // Now recover ONLY the conflicted units from the saved conflict snapshot.
  const snapshot = parseConflictSnapshot(JSON.parse(h.conflictFiles.get(h.createdFiles[0])));
  assert.ok(snapshot);
  const appliedCount = applyConflictSnapshotToSettings(h.plugin.settings, snapshot, "local");
  assert.equal(appliedCount, 2, "both conflicted units (scene order + project title) must be applied");
  await h.plugin.saveSettings();

  const finalDisk = h.getDisk();
  // Conflicted units are restored to local values:
  assert.deepEqual(finalDisk.orders["Novel/Manuscript/Chapter A"], ["Scene-2.md", "Scene-3.md", "Scene-1.md"]);
  assert.equal(finalDisk.projectMeta["Novel/Manuscript"].name, "Local Title");
  // All newer non-conflicting settings remain completely untouched:
  assert.equal(finalDisk.sessionGoal, 2222);
  assert.equal(finalDisk.fontSize, 19);
  assert.deepEqual(finalDisk.orders["Novel/Manuscript"], ["Chapter B", "Chapter A", "Chapter C"]);
  assert.equal(finalDisk.folderPositions["Novel/Manuscript/Chapter B"], 1);
  assert.equal(finalDisk.projectMeta["Other/Manuscript"].name, "Newer Other Project");
});

test("recoverConflictSnapshot aligns YAML order via writeOrder without triggering physical renumbering", async () => {
  const h = createHarness(basePersistedSettings({
    autoRename: true,
    orders: {
      "Novel/Manuscript": ["Chapter A", "Chapter B", "Chapter C"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md", "Scene-3.md"],
    },
    projectMeta: {
      "Novel/Manuscript": { type: "fiction", level1Role: "chapitres", name: "Initial Title" },
    },
  }));
  await h.plugin.loadSettings();

  const chapterA = new TFolder("Novel/Manuscript/Chapter A", []);
  const scene1 = new TFile("Novel/Manuscript/Chapter A/Scene-1.md");
  const scene2 = new TFile("Novel/Manuscript/Chapter A/Scene-2.md");
  const scene3 = new TFile("Novel/Manuscript/Chapter A/Scene-3.md");
  scene1.parent = chapterA;
  scene2.parent = chapterA;
  scene3.parent = chapterA;
  chapterA.children = [scene1, scene2, scene3];

  const contentByPath = new Map([
    [scene1.path, "---\ntitle: Scene 1\norder: 3\n---\nBody 1\n"],
    [scene2.path, "---\ntitle: Scene 2\norder: 2\n---\nBody 2\n"],
    [scene3.path, "---\ntitle: Scene 3\norder: 1\n---\nBody 3\n"],
  ]);
  const byPath = new Map([
    [chapterA.path, chapterA],
    [scene1.path, scene1],
    [scene2.path, scene2],
    [scene3.path, scene3],
  ]);

  let renumberCalls = 0;
  h.plugin.renumberTitles = async () => { renumberCalls += 1; };
  h.plugin.app.vault.getAbstractFileByPath = (p) => byPath.get(p) ?? null;
  h.plugin.app.vault.read = async (file) => contentByPath.get(file.path) ?? "";
  h.plugin.app.vault.modify = async (file, next) => { contentByPath.set(file.path, next); };
  h.plugin.app.vault.process = async (file, fn) => {
    const next = fn(contentByPath.get(file.path) ?? "");
    contentByPath.set(file.path, next);
    return next;
  };
  h.plugin.app.fileManager = {
    processFrontMatter: async (file, mutate) => {
      const content = contentByPath.get(file.path) ?? "";
      const match = content.match(/^order:\s*(\d+)/m);
      const fm = { order: match ? Number(match[1]) : undefined };
      mutate(fm);
      contentByPath.set(file.path, content.replace(/^order:\s*\d+/m, `order: ${fm.order}`));
    },
  };
  h.plugin.app.metadataCache = {
    getFileCache: (file) => {
      const content = contentByPath.get(file.path) ?? "";
      const match = content.match(/^order:\s*(\d+)/m);
      return { frontmatter: { order: match ? Number(match[1]) : undefined } };
    },
  };

  // Trigger a concurrent conflict on Chapter A scene order + project name.
  const external = h.getDisk();
  external.orders["Novel/Manuscript/Chapter A"] = ["Scene-3.md", "Scene-2.md", "Scene-1.md"];
  external.projectMeta["Novel/Manuscript"].name = "External Title";
  h.setDisk(external);

  h.plugin.settings.orders["Novel/Manuscript/Chapter A"] = ["Scene-2.md", "Scene-3.md", "Scene-1.md"];
  h.plugin.settings.projectMeta["Novel/Manuscript"].name = "Local Title";
  await h.plugin.saveSettings();
  assert.equal(h.createdFiles.length, 1);

  // User makes newer unrelated edits after the conflict.
  h.plugin.settings.sessionGoal = 3333;
  h.plugin.settings.fontSize = 20;
  await h.plugin.saveSettings();

  // Recover via recoverConflictSnapshot: YAML order and settings.orders must match, with zero renumberTitles.
  const snapshot = parseConflictSnapshot(JSON.parse(h.conflictFiles.get(h.createdFiles[0])));
  assert.ok(snapshot);
  const recoveryResult = await recoverConflictSnapshot(h.plugin, snapshot, "local");
  assert.deepEqual(recoveryResult, { status: "recovered", applied: 2 });
  assert.equal(renumberCalls, 0, "conflict recovery must never trigger physical renumbering");

  const finalDisk = h.getDisk();
  assert.deepEqual(finalDisk.orders["Novel/Manuscript/Chapter A"], ["Scene-2.md", "Scene-3.md", "Scene-1.md"]);
  assert.match(contentByPath.get(scene2.path), /^order:\s*1$/m);
  assert.match(contentByPath.get(scene3.path), /^order:\s*2$/m);
  assert.match(contentByPath.get(scene1.path), /^order:\s*3$/m);
  assert.equal(finalDisk.projectMeta["Novel/Manuscript"].name, "Local Title");
  assert.equal(finalDisk.sessionGoal, 3333);
  assert.equal(finalDisk.fontSize, 20);
});

test("review defect 1: startup SyntaxError then recovered valid disk reconciles instead of overwriting with defaults", async () => {
  let corruptStartup = true;
  const recoveredDisk = basePersistedSettings({
    projects: ["Novel/Manuscript", "SecondBook/Manuscript"],
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter A", "Chapter B"],
      "Novel/Manuscript/Chapter A": ["Scene-2.md", "Scene-1.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter C": 1,
      "Novel/Manuscript/Chapter A": 2,
      "Novel/Manuscript/Chapter B": 3,
    },
    sessionGoal: 1500,
  });

  const h = createHarness(recoveredDisk, {
    onLoad: async (disk) => {
      if (corruptStartup) throw new SyntaxError("Unexpected end of JSON input");
      return cloneJson(disk);
    },
  });

  // Startup fails with SyntaxError -> defaults loaded in memory.
  await h.plugin.loadSettings();
  assert.deepEqual(h.plugin.settings.orders, {});

  // Disk becomes valid again BEFORE onExternalSettingsChange() fires, and a local save occurs.
  corruptStartup = false;
  h.plugin.settings.binderCompact = true;
  await h.plugin.saveSettings();

  const diskAfterSave = h.getDisk();
  assert.deepEqual(diskAfterSave.projects, ["Novel/Manuscript", "SecondBook/Manuscript"]);
  assert.deepEqual(diskAfterSave.orders["Novel/Manuscript"], ["Chapter C", "Chapter A", "Chapter B"]);
  assert.equal(diskAfterSave.folderPositions["Novel/Manuscript/Chapter C"], 1);
  assert.equal(diskAfterSave.sessionGoal, 1500);
  assert.equal(diskAfterSave.binderCompact, true, "disjoint local change must still merge");
  assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript"], ["Chapter C", "Chapter A", "Chapter B"]);
});

test("review defect 2: aborted saves report aborted status and recoverConflictSnapshot does not claim success or leave YAML divergent", async () => {
  const h = createHarness(basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter A", "Chapter B", "Chapter C"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md", "Scene-3.md"],
    },
    projectMeta: {
      "Novel/Manuscript": { type: "fiction", level1Role: "chapitres", name: "Initial Title" },
    },
  }));
  await h.plugin.loadSettings();

  const chapterA = new TFolder("Novel/Manuscript/Chapter A", []);
  const scene1 = new TFile("Novel/Manuscript/Chapter A/Scene-1.md");
  const scene2 = new TFile("Novel/Manuscript/Chapter A/Scene-2.md");
  const scene3 = new TFile("Novel/Manuscript/Chapter A/Scene-3.md");
  scene1.parent = chapterA;
  scene2.parent = chapterA;
  scene3.parent = chapterA;
  chapterA.children = [scene1, scene2, scene3];

  const contentByPath = new Map([
    [scene1.path, "---\ntitle: Scene 1\norder: 3\n---\nBody 1\n"],
    [scene2.path, "---\ntitle: Scene 2\norder: 2\n---\nBody 2\n"],
    [scene3.path, "---\ntitle: Scene 3\norder: 1\n---\nBody 3\n"],
  ]);
  const byPath = new Map([
    [chapterA.path, chapterA],
    [scene1.path, scene1],
    [scene2.path, scene2],
    [scene3.path, scene3],
  ]);

  h.plugin.app.vault.getAbstractFileByPath = (p) => byPath.get(p) ?? null;
  h.plugin.app.vault.read = async (file) => contentByPath.get(file.path) ?? "";
  h.plugin.app.vault.modify = async (file, next) => { contentByPath.set(file.path, next); };
  h.plugin.app.vault.process = async (file, fn) => {
    const next = fn(contentByPath.get(file.path) ?? "");
    contentByPath.set(file.path, next);
    return next;
  };
  h.plugin.app.fileManager = {
    processFrontMatter: async (file, mutate) => {
      const content = contentByPath.get(file.path) ?? "";
      const match = content.match(/^order:\s*(\d+)/m);
      const fm = { order: match ? Number(match[1]) : undefined };
      mutate(fm);
      contentByPath.set(file.path, content.replace(/^order:\s*\d+/m, `order: ${fm.order}`));
    },
  };
  h.plugin.app.metadataCache = {
    getFileCache: (file) => {
      const content = contentByPath.get(file.path) ?? "";
      const match = content.match(/^order:\s*(\d+)/m);
      return { frontmatter: { order: match ? Number(match[1]) : undefined } };
    },
  };

  // Trigger a conflict snapshot first.
  const external = h.getDisk();
  external.orders["Novel/Manuscript/Chapter A"] = ["Scene-3.md", "Scene-2.md", "Scene-1.md"];
  external.projectMeta["Novel/Manuscript"].name = "External Title";
  h.setDisk(external);

  h.plugin.settings.orders["Novel/Manuscript/Chapter A"] = ["Scene-2.md", "Scene-3.md", "Scene-1.md"];
  h.plugin.settings.projectMeta["Novel/Manuscript"].name = "Local Title";
  await h.plugin.saveSettings();
  assert.equal(h.createdFiles.length, 1);

  const snapshot = parseConflictSnapshot(JSON.parse(h.conflictFiles.get(h.createdFiles[0])));
  assert.ok(snapshot);

  // Now simulate disk becoming unreadable (SyntaxError) when recovery tries to persist.
  h.plugin.loadData = async () => { throw new SyntaxError("Corrupted during recovery"); };
  const savesBefore = h.getSaveCount();

  const result = await recoverConflictSnapshot(h.plugin, snapshot, "local");
  assert.equal(typeof result, "object", "recoverConflictSnapshot must return an explicit status object");
  assert.equal(result.status, "aborted", "aborted persistence must never report recovered status");
  assert.equal(result.reason, "disk-invalid");
  assert.equal(h.getSaveCount(), savesBefore, "saveData must not be called on unreadable disk");
  // Neither settings.orders nor YAML order may be left divergent from external state on aborted recovery.
  assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript/Chapter A"], ["Scene-3.md", "Scene-2.md", "Scene-1.md"]);
  assert.match(contentByPath.get(scene1.path), /^order:\s*3$/m);
  assert.match(contentByPath.get(scene2.path), /^order:\s*2$/m);
  assert.match(contentByPath.get(scene3.path), /^order:\s*1$/m);
  assert.equal(h.plugin.settings.projectMeta["Novel/Manuscript"].name, "External Title");

  // applySiblingOrder must also skip physical renumbering if writeOrder's save was aborted.
  let renumberCalled = false;
  h.plugin.settings.autoRename = true;
  h.plugin.editorialRootFor = () => chapterA;
  h.plugin.renumberTitles = async () => { renumberCalled = true; };
  await h.plugin.applySiblingOrder(chapterA, [scene1, scene2, scene3], false);
  assert.equal(renumberCalled, false, "applySiblingOrder must not renumber after an aborted order save");
});

test("review defect 3: applyNonOverlappingUpdatesInPlace preserves orders and folderPositions as an atomic semantic unit", () => {
  const snap = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter B", "Chapter A", "Chapter C"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter A": 2,
      "Novel/Manuscript/Chapter B": 1,
      "Novel/Manuscript/Chapter C": 3,
    },
    sessionGoal: 500,
  });

  const next = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter C", "Chapter A", "Chapter B"],
      "Novel/Manuscript/Chapter A": ["Scene-2.md", "Scene-1.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter A": 2,
      "Novel/Manuscript/Chapter B": 3,
      "Novel/Manuscript/Chapter C": 1,
    },
    sessionGoal: 900,
  });

  // Concurrent local mutation during async wait reordered Novel/Manuscript to [A, B, C] (A=1, B=2, C=3),
  // leaving Chapter A's scene order and sessionGoal untouched locally.
  const live = basePersistedSettings({
    orders: {
      "Novel/Manuscript": ["Chapter A", "Chapter B", "Chapter C"],
      "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md"],
    },
    folderPositions: {
      "Novel/Manuscript/Chapter A": 1,
      "Novel/Manuscript/Chapter B": 2,
      "Novel/Manuscript/Chapter C": 3,
    },
    sessionGoal: 500,
  });

  applyNonOverlappingUpdatesInPlace(live, snap, next);

  // The mutated parent unit (orders + folderPositions) must remain 100% atomic (C must stay 3, never torn to 1).
  assert.deepEqual(live.orders["Novel/Manuscript"], ["Chapter A", "Chapter B", "Chapter C"]);
  assert.equal(live.folderPositions["Novel/Manuscript/Chapter A"], 1);
  assert.equal(live.folderPositions["Novel/Manuscript/Chapter B"], 2);
  assert.equal(live.folderPositions["Novel/Manuscript/Chapter C"], 3);

  // Meanwhile, disjoint non-overlapping units MUST still receive the external update.
  assert.deepEqual(live.orders["Novel/Manuscript/Chapter A"], ["Scene-2.md", "Scene-1.md"]);
  assert.equal(live.sessionGoal, 900);
});

test("saveSettingsWithStatus rejection from saveData never triggers an unhandled rejection on lazy voidPromise", async () => {
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on("unhandledRejection", onUnhandled);

  try {
    let settings = basePersistedSettings();
    const coordinator = new SettingsPersistenceCoordinator({
      getSettings: () => settings,
      setSettingsRoot: (next) => { settings = next; },
      loadData: async () => cloneJson(settings),
      saveData: async () => { throw new Error("ENOSPC: no space left on device"); },
      trimStats: () => {},
      resolveLabels: () => [],
      isUnloaded: () => false,
      preserveConflictSnapshot: async () => null,
      onExternalReloadApplied: () => {},
      onPostSave: () => {},
      notifyConflictPreserved: () => {},
      notifyConflictAborted: () => {},
      notifyDiskProtected: () => {},
    });

    await coordinator.loadInitial();
    settings.sessionGoal = 999;

    await assert.rejects(
      () => coordinator.saveSettingsWithStatus(),
      /ENOSPC/,
      "caller of saveSettingsWithStatus must receive the saveData rejection",
    );

    // Flush microtasks/timers so Node would fire unhandledRejection if a dangling voidPromise existed.
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(unhandled.length, 0, "no unhandled promise rejection may fire on unused voidPromise");
    assert.equal(coordinator.getLastSaveResult(), null, "lastSaveResult must not report saved after an exception");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("writeOrder rolls back settings.orders, folderPositions, and YAML order when saveData throws", async () => {
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on("unhandledRejection", onUnhandled);

  try {
    let failSave = false;
    const h = createHarness(basePersistedSettings({
      orders: {
        "Novel/Manuscript": ["Chapter A", "Chapter B", "Chapter C"],
        "Novel/Manuscript/Chapter A": ["Scene-1.md", "Scene-2.md", "Scene-3.md"],
      },
      folderPositions: {
        "Novel/Manuscript/Chapter A": 1,
        "Novel/Manuscript/Chapter B": 2,
        "Novel/Manuscript/Chapter C": 3,
      },
    }), {
      onSave: async () => {
        if (failSave) throw new Error("ENOSPC: disk full");
      },
    });
    await h.plugin.loadSettings();

    const root = new TFolder("Novel/Manuscript", []);
    const chapterA = new TFolder("Novel/Manuscript/Chapter A", []);
    const chapterB = new TFolder("Novel/Manuscript/Chapter B", []);
    const chapterC = new TFolder("Novel/Manuscript/Chapter C", []);
    const scene1 = new TFile("Novel/Manuscript/Chapter A/Scene-1.md");
    const scene2 = new TFile("Novel/Manuscript/Chapter A/Scene-2.md");
    const scene3 = new TFile("Novel/Manuscript/Chapter A/Scene-3.md");
    chapterA.parent = root;
    chapterB.parent = root;
    chapterC.parent = root;
    root.children = [chapterA, chapterB, chapterC];
    scene1.parent = chapterA;
    scene2.parent = chapterA;
    scene3.parent = chapterA;
    chapterA.children = [scene1, scene2, scene3];

    const contentByPath = new Map([
      [scene1.path, "---\ntitle: Scene 1\norder: 1\n---\nBody 1\n"],
      [scene2.path, "---\ntitle: Scene 2\norder: 2\n---\nBody 2\n"],
      [scene3.path, "---\ntitle: Scene 3\norder: 3\n---\nBody 3\n"],
    ]);
    const byPath = new Map([
      [root.path, root],
      [chapterA.path, chapterA],
      [chapterB.path, chapterB],
      [chapterC.path, chapterC],
      [scene1.path, scene1],
      [scene2.path, scene2],
      [scene3.path, scene3],
    ]);

    h.plugin.app.vault.getAbstractFileByPath = (p) => byPath.get(p) ?? null;
    h.plugin.app.vault.read = async (file) => contentByPath.get(file.path) ?? "";
    h.plugin.app.vault.modify = async (file, next) => { contentByPath.set(file.path, next); };
    h.plugin.app.vault.process = async (file, fn) => {
      const next = fn(contentByPath.get(file.path) ?? "");
      contentByPath.set(file.path, next);
      return next;
    };
    h.plugin.app.fileManager = {
      processFrontMatter: async (file, mutate) => {
        const content = contentByPath.get(file.path) ?? "";
        const match = content.match(/^order:\s*(\d+)/m);
        const fm = { order: match ? Number(match[1]) : undefined };
        mutate(fm);
        contentByPath.set(file.path, content.replace(/^order:\s*\d+/m, `order: ${fm.order}`));
      },
    };
    h.plugin.app.metadataCache = {
      getFileCache: (file) => {
        const content = contentByPath.get(file.path) ?? "";
        const match = content.match(/^order:\s*(\d+)/m);
        return { frontmatter: { order: match ? Number(match[1]) : undefined } };
      },
    };

    failSave = true;

    // 1. Scene reorder fails inside saveData() -> YAML order and settings.orders must roll back.
    await assert.rejects(
      () => h.plugin.writeOrder(chapterA, [scene3, scene2, scene1]),
      /ENOSPC/,
    );
    assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript/Chapter A"], ["Scene-1.md", "Scene-2.md", "Scene-3.md"]);
    assert.match(contentByPath.get(scene1.path), /^order:\s*1$/m);
    assert.match(contentByPath.get(scene2.path), /^order:\s*2$/m);
    assert.match(contentByPath.get(scene3.path), /^order:\s*3$/m);

    // 2. Folder reorder fails inside saveData() -> orders and folderPositions must roll back.
    await assert.rejects(
      () => h.plugin.writeOrder(root, [chapterC, chapterA, chapterB]),
      /ENOSPC/,
    );
    assert.deepEqual(h.plugin.settings.orders["Novel/Manuscript"], ["Chapter A", "Chapter B", "Chapter C"]);
    assert.equal(h.plugin.settings.folderPositions["Novel/Manuscript/Chapter A"], 1);
    assert.equal(h.plugin.settings.folderPositions["Novel/Manuscript/Chapter B"], 2);
    assert.equal(h.plugin.settings.folderPositions["Novel/Manuscript/Chapter C"], 3);

    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(unhandled.length, 0, "no unhandled promise rejection may occur when writeOrder catches/rethrows");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});
