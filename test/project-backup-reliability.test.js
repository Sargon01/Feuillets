import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { TFile, TFolder, normalizePath } from "obsidian";
import JSZip from "jszip";
import * as backupModule from "../src/services/project-backup.js";
import { createProjectBackup } from "../src/services/project-backup.js";

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Strict in-memory Vault for backup reliability tests:
 * - Throws `File already exists` on duplicate `createBinary` (case-insensitive, like APFS/Obsidian).
 * - Tracks `stat.size`, `stat.mtime`, trashed files, and `vault.adapter` for sidecar state.
 */
function createStrictBackupVault(options = {}) {
  const byPath = new Map();
  const binaryByPath = new Map();
  const adapterFiles = new Map();
  const trashed = [];
  let nowMs = options.initialNowMs ?? new Date("2026-12-25T10:30:00.000Z").getTime();
  let failCreateBinary = null;
  let onReadBinary = null;
  let overrideWrittenStatSize = null;

  function findCaseInsensitive(targetPath) {
    const lower = normalizePath(targetPath).toLowerCase();
    for (const [p, node] of byPath.entries()) {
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

  function addFile(path, data, mtime = nowMs) {
    const norm = normalizePath(path);
    const slash = norm.lastIndexOf("/");
    const parent = slash > 0 ? addFolder(norm.slice(0, slash)) : null;
    const bytes = data instanceof Uint8Array
      ? data
      : data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new TextEncoder().encode(String(data));
    const existing = byPath.get(norm);
    if (existing instanceof TFile) {
      binaryByPath.set(norm, bytes);
      existing.stat = { ctime: existing.stat?.ctime ?? mtime, mtime, size: bytes.byteLength };
      return existing;
    }
    const file = new TFile(norm);
    file.parent = parent;
    file.stat = { ctime: mtime, mtime, size: bytes.byteLength };
    if (parent && !parent.children.includes(file)) parent.children.push(file);
    byPath.set(norm, file);
    binaryByPath.set(norm, bytes);
    return file;
  }

  const vault = {
    getAbstractFileByPath: (p) => byPath.get(normalizePath(p)) ?? null,
    createFolder: async (p) => addFolder(p),
    readBinary: async (file) => {
      if (onReadBinary) await onReadBinary(file);
      const bytes = binaryByPath.get(file.path) ?? new Uint8Array(0);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    createBinary: async (p, data) => {
      const norm = normalizePath(p);
      if (failCreateBinary) {
        const err = failCreateBinary(norm, data);
        if (err) throw err;
      }
      if (findCaseInsensitive(norm)) {
        throw new Error(`File already exists: ${norm}`);
      }
      const bytes = new Uint8Array(data);
      const file = addFile(norm, bytes, nowMs);
      if (typeof overrideWrittenStatSize === "number") {
        file.stat = { ...file.stat, size: overrideWrittenStatSize };
      }
      return file;
    },
    adapter: {
      exists: async (p) => adapterFiles.has(normalizePath(p)),
      mkdir: async () => {},
      read: async (p) => {
        const norm = normalizePath(p);
        if (!adapterFiles.has(norm)) throw new Error(`ENOENT: ${norm}`);
        return adapterFiles.get(norm);
      },
      write: async (p, content) => {
        adapterFiles.set(normalizePath(p), content);
      },
    },
  };

  const fileManager = {
    trashFile: async (file) => {
      trashed.push(file.path);
      byPath.delete(file.path);
      binaryByPath.delete(file.path);
      if (file.parent?.children) {
        file.parent.children = file.parent.children.filter((c) => c !== file);
      }
    },
  };

  const app = { vault, fileManager };
  return {
    app,
    byPath,
    binaryByPath,
    adapterFiles,
    trashed,
    addFolder,
    addFile,
    getNow: () => nowMs,
    advanceMs: (delta) => { nowMs += delta; },
    setFailCreateBinary: (fn) => { failCreateBinary = fn; },
    setOnReadBinary: (fn) => { onReadBinary = fn; },
    setOverrideWrittenStatSize: (sz) => { overrideWrittenStatSize = sz; },
  };
}

async function unzippedEntryHashes(v, zipPath) {
  const bytes = v.binaryByPath.get(zipPath);
  assert.ok(bytes, `ZIP not found: ${zipPath}`);
  const zip = await JSZip.loadAsync(bytes);
  const hashes = {};
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const content = await entry.async("uint8array");
    hashes[name] = sha256(content);
  }
  return hashes;
}

test("two backups created in the exact same minute never collide", async () => {
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Chapitre 1/Scene.md", "---\ntitle: S1\n---\nTexte.\n");

  const path1 = await createProjectBackup(v.app, root, { backupKeepCount: 5 });
  const path2 = await createProjectBackup(v.app, root, { backupKeepCount: 5 });

  assert.notEqual(path1, path2, "two backups in the same minute must receive distinct unique paths");
  assert.ok(v.byPath.has(path1));
  assert.ok(v.byPath.has(path2));
});

test("auto backups skip unchanged cycles and preserve distinct historical states under Option R1", async () => {
  assert.equal(typeof backupModule.ProjectBackupCoordinator, "function", "ProjectBackupCoordinator must exist");
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Chapitre 1/Scene.md", "---\ntitle: S1\n---\nVersion 1\n");
  const settings = {
    backupEnabled: true,
    backupIntervalMinutes: 30,
    backupKeepCount: 2,
    projectMeta: { "Roman/Manuscrit": { outlineColumnOrder: ["synopsis", "status"] } },
  };

  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });

  // State 1 backup
  const r1 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r1.status, "created");
  const state1Hashes = await unzippedEntryHashes(v, r1.path);

  // Modify manuscript to State 2 and advance past interval
  v.advanceMs(31 * 60 * 1000);
  v.addFile("Roman/Manuscrit/Chapitre 1/Scene.md", "---\ntitle: S1\n---\nVersion 2 enrichie\n");
  const r2 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r2.status, "created");
  const state2Hashes = await unzippedEntryHashes(v, r2.path);
  assert.notEqual(
    state1Hashes["Roman/Manuscrit/Chapitre 1/Scene.md"],
    state2Hashes["Roman/Manuscrit/Chapitre 1/Scene.md"],
  );

  // Run 6 consecutive auto cycles with ZERO changes (keepCount = 2):
  // NO duplicate archive may be created and State 1 must NOT be evicted!
  for (let i = 0; i < 6; i += 1) {
    v.advanceMs(31 * 60 * 1000);
    const idle = await coordinator.runBackup(root, settings, { mode: "auto" });
    assert.equal(idle.status, "skipped-unchanged", `idle cycle ${i + 1} must skip without creating a duplicate archive`);
  }

  assert.equal(v.trashed.length, 0, "idle cycles must never evict distinct historical backups");
  assert.ok(v.byPath.has(r1.path), "State 1 archive must still exist");
  assert.ok(v.byPath.has(r2.path), "State 2 archive must still exist");

  // Manual backup MUST remain unconditional even with zero changes!
  const manual = await coordinator.runBackup(root, settings, { mode: "manual" });
  assert.equal(manual.status, "created", "manual backup must always create an archive");
});

test("restart respects persisted last backup timestamp and disk fallback without immediate backup", async () => {
  assert.equal(typeof backupModule.ProjectBackupCoordinator, "function");
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Scene.md", "Initial");
  const settings = { backupEnabled: true, backupIntervalMinutes: 30, backupKeepCount: 5, projectMeta: {} };

  const c1 = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });
  const first = await c1.runBackup(root, settings, { mode: "auto" });
  assert.equal(first.status, "created");

  // Simulate Obsidian restart 5 minutes later (new coordinator instance, even after a file edit):
  // interval (30 min) has NOT elapsed yet -> must skip!
  v.advanceMs(5 * 60 * 1000);
  v.addFile("Roman/Manuscrit/Scene.md", "Modified 5 min after backup");
  const c2 = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });
  const afterRestartTooSoon = await c2.runBackup(root, settings, { mode: "auto" });
  assert.equal(afterRestartTooSoon.status, "skipped-interval", "restart within interval must not create an immediate backup");

  // Even if backup-state.json is corrupted/missing, fallback to latest .zip mtime still respects interval!
  v.adapterFiles.set(".obsidian/plugins/feuillets/backup-state.json", "{corrupt");
  const c3 = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });
  const afterCorruptStateTooSoon = await c3.runBackup(root, settings, { mode: "auto" });
  assert.equal(afterCorruptStateTooSoon.status, "skipped-interval", "fallback to latest ZIP mtime must prevent immediate backup on restart");

  // Once interval elapses, the changed file triggers a new backup!
  v.advanceMs(26 * 60 * 1000);
  const afterInterval = await c3.runBackup(root, settings, { mode: "auto" });
  assert.equal(afterInterval.status, "created");
});

test("in-flight project mutation during ZIP creation is never marked as already backed up", async () => {
  assert.equal(typeof backupModule.ProjectBackupCoordinator, "function");
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Scene.md", "State before zip");
  const settings = { backupEnabled: true, backupIntervalMinutes: 30, backupKeepCount: 5, projectMeta: {} };

  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });

  let releaseRead;
  let readStarted;
  const readReady = new Promise((resolve) => { readStarted = resolve; });
  const readGate = new Promise((resolve) => { releaseRead = resolve; });
  let blockedOnce = false;
  v.setOnReadBinary(async () => {
    if (!blockedOnce) {
      blockedOnce = true;
      readStarted();
      await readGate;
    }
  });

  const p1 = coordinator.runBackup(root, settings, { mode: "auto" });
  await readReady;

  // Concurrent auto tick while p1 is in flight must skip without running in parallel!
  const concurrentAuto = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(concurrentAuto.status, "skipped-busy");

  // User edits the manuscript WHILE p1 is still building the ZIP!
  v.advanceMs(1000);
  v.addFile("Roman/Manuscrit/Scene.md", "State mutated DURING zip creation");
  coordinator.markProjectDirty(root);

  releaseRead();
  const r1 = await p1;
  assert.equal(r1.status, "created");

  // Next interval cycle with NO further edits MUST still create a backup to capture the in-flight edit!
  v.advanceMs(31 * 60 * 1000);
  const r2 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r2.status, "created", "in-flight modification during ZIP creation must trigger the next auto backup");
  const hashes2 = await unzippedEntryHashes(v, r2.path);
  assert.equal(
    hashes2["Roman/Manuscrit/Scene.md"],
    sha256(new TextEncoder().encode("State mutated DURING zip creation")),
  );
});

test("write failure or truncated archive never deletes existing backups or updates fingerprint", async () => {
  assert.equal(typeof backupModule.ProjectBackupCoordinator, "function");
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Scene.md", "V1");
  const settings = { backupEnabled: true, backupIntervalMinutes: 30, backupKeepCount: 1, projectMeta: {} };

  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });

  const r1 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r1.status, "created");

  // Modify file and simulate ENOSPC during createBinary
  v.advanceMs(31 * 60 * 1000);
  v.addFile("Roman/Manuscrit/Scene.md", "V2");
  v.setFailCreateBinary(() => new Error("ENOSPC: no space left on device"));

  await assert.rejects(() => coordinator.runBackup(root, settings, { mode: "auto" }), /ENOSPC/);
  assert.ok(v.byPath.has(r1.path), "existing archive must NEVER be deleted when replacement write fails");
  assert.equal(v.trashed.length, 0);

  // Now clear error and confirm V2 is still detected as unsaved (fingerprint was NOT updated on failure)
  v.setFailCreateBinary(null);
  const r2 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r2.status, "created", "failed backup must not have updated the persisted fingerprint");
  assert.equal(v.trashed.length, 1, "rotation runs only after replacement archive is validated");
  assert.equal(v.trashed[0], r1.path);
  assert.ok(v.byPath.has(r2.path));
});

test("structural metadata included in fingerprint is archived and triggers auto backup when changed", async () => {
  assert.equal(typeof backupModule.ProjectBackupCoordinator, "function");
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Scene.md", "---\ntitle: S1\norder: 1\n---\nTexte\n");
  v.addFile("Roman/_Feuillets/Ressources/Images/img.png", new Uint8Array([137, 80, 78, 71, 1, 2, 3]));
  v.addFile("Roman/_Feuillets/Ressources/doc.pdf", new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]));

  const settings = {
    backupEnabled: true,
    backupIntervalMinutes: 30,
    backupKeepCount: 5,
    projectMeta: {
      "Roman/Manuscrit": {
        outlineColumnOrder: ["synopsis", "status"],
        continuOrder: "binder",
      },
    },
  };

  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });

  const r1 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r1.status, "created");

  // Mutate ONLY archived structural metadata (outline columns), ZERO file changes!
  v.advanceMs(31 * 60 * 1000);
  settings.projectMeta["Roman/Manuscrit"].outlineColumnOrder = ["words", "synopsis", "status"];
  const r2 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r2.status, "created", "changing archived structural metadata must trigger auto backup");

  const zip2 = await JSZip.loadAsync(v.binaryByPath.get(r2.path));
  const outlineJson = JSON.parse(await zip2.file("feuillets-outline-columns.json").async("text"));
  assert.deepEqual(outlineJson.project, ["words", "synopsis", "status"]);
  // Verify image & PDF also present byte-for-byte
  assert.deepEqual(
    await zip2.file("Roman/_Feuillets/Ressources/doc.pdf").async("uint8array"),
    new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]),
  );

  // Mutating an image or PDF triggers a new backup!
  v.advanceMs(31 * 60 * 1000);
  v.addFile("Roman/_Feuillets/Ressources/doc.pdf", new Uint8Array([37, 80, 68, 70, 45, 50, 46, 48]));
  const r3 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r3.status, "created", "modifying a PDF must trigger auto backup");
});

test("truncated archive write fails validation, protects existing backups, and concurrent manual backup serializes cleanly", async () => {
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Scene.md", "V1");
  const settings = { backupEnabled: true, backupIntervalMinutes: 30, backupKeepCount: 1, projectMeta: {} };

  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });

  const r1 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r1.status, "created");

  // Simulate truncated write (stat.size = 12 bytes instead of full ZIP byteLength)
  v.advanceMs(31 * 60 * 1000);
  v.addFile("Roman/Manuscrit/Scene.md", "V2");
  v.setOverrideWrittenStatSize(12);
  await assert.rejects(() => coordinator.runBackup(root, settings, { mode: "auto" }), /size mismatch/i);
  assert.ok(v.byPath.has(r1.path), "existing backup must survive a truncated replacement write");

  // Reset override and verify manual backup waits cleanly behind an in-flight auto backup
  v.setOverrideWrittenStatSize(null);
  settings.backupKeepCount = 5;
  let releaseRead;
  let readStarted;
  const readReady = new Promise((resolve) => { readStarted = resolve; });
  const readGate = new Promise((resolve) => { releaseRead = resolve; });
  let blockedOnce = false;
  v.setOnReadBinary(async () => {
    if (!blockedOnce) {
      blockedOnce = true;
      readStarted();
      await readGate;
    }
  });

  const pAuto = coordinator.runBackup(root, settings, { mode: "auto" });
  await readReady;
  const pManual = coordinator.runBackup(root, settings, { mode: "manual" });
  releaseRead();

  const [resAuto, resManual] = await Promise.all([pAuto, pManual]);
  assert.equal(resAuto.status, "created");
  assert.equal(resManual.status, "created");
  assert.notEqual(resAuto.path, resManual.path);
  assert.ok(v.byPath.has(resAuto.path));
  assert.ok(v.byPath.has(resManual.path));
});

test("idle change check on a large project reads zero binaries and rotation respects configured keepCount without mutating settings", async () => {
  const v = createStrictBackupVault();
  const root = v.addFolder("GrosProjet/Manuscrit");
  for (let i = 0; i < 400; i += 1) {
    v.addFile(`GrosProjet/Manuscrit/Ch-${Math.floor(i / 20)}/Scene-${i}.md`, `Scene ${i} text`);
  }
  // Simulate large binary assets (2 MB total in test)
  v.addFile("GrosProjet/_Feuillets/Ressources/big.pdf", new Uint8Array(1024 * 1024));
  v.addFile("GrosProjet/_Feuillets/Ressources/Images/cover.png", new Uint8Array(1024 * 1024));

  const settings = { backupEnabled: true, backupIntervalMinutes: 30, backupKeepCount: 3, projectMeta: {} };
  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
  });

  const first = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(first.status, "created");

  // Count readBinary calls during an unchanged auto cycle: MUST be 0!
  let binaryReadsDuringIdle = 0;
  v.setOnReadBinary(async () => { binaryReadsDuringIdle += 1; });
  v.advanceMs(31 * 60 * 1000);
  const t0 = performance.now();
  const idle = await coordinator.runBackup(root, settings, { mode: "auto" });
  const idleMs = performance.now() - t0;

  assert.equal(idle.status, "skipped-unchanged");
  assert.equal(binaryReadsDuringIdle, 0, "unchanged cycle must read zero files from disk");
  assert.ok(idleMs < 500, `unchanged fingerprint check must be fast (took ${idleMs.toFixed(1)} ms)`);

  // Verify rotation respects keepCount = 3 and never mutates settings.backupKeepCount
  v.setOnReadBinary(null);
  for (let k = 2; k <= 5; k += 1) {
    v.advanceMs(31 * 60 * 1000);
    v.addFile("GrosProjet/Manuscrit/Ch-0/Scene-0.md", `Version ${k}`);
    const r = await coordinator.runBackup(root, settings, { mode: "auto" });
    assert.equal(r.status, "created");
  }
  const backupsFolder = v.byPath.get("GrosProjet/_Feuillets/Backups");
  const remainingZips = backupsFolder.children.filter((c) => c instanceof TFile && c.extension === "zip");
  assert.equal(remainingZips.length, 3, "rotation must strictly honor keepCount = 3");
  assert.equal(settings.backupKeepCount, 3, "user's backupKeepCount setting must never be mutated");
  // State file lives outside the project folder -> zero extra files in Backups!
  assert.equal(backupsFolder.children.length, 3);
});

test("EACCES on backup-state.json retains in-memory fingerprint, protects older archives from eviction, and signals degraded mode", async () => {
  const v = createStrictBackupVault();
  const root = v.addFolder("Roman/Manuscrit");
  v.addFile("Roman/Manuscrit/Scene.md", "Version 1");
  const settings = { backupEnabled: true, backupIntervalMinutes: 30, backupKeepCount: 1, projectMeta: {} };

  const degradedEvents = [];
  let denyStateWrite = true;
  v.app.vault.adapter.write = async (p, content) => {
    if (denyStateWrite) {
      const err = new Error(`EACCES: permission denied, open '${p}'`);
      err.code = "EACCES";
      throw err;
    }
    v.adapterFiles.set(normalizePath(p), content);
  };

  const coordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
    onStateDegraded: (error) => { degradedEvents.push(error); },
  });

  // 1. Initial backup succeeds on ZIP write, but backup-state.json write fails with EACCES.
  const r1 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r1.status, "created");
  assert.equal(r1.degraded, true, "degraded mode must be signaled explicitly when state persistence fails");
  assert.equal(degradedEvents.length, 1, "onStateDegraded callback must fire on state persistence failure");

  // 2. Subsequent idle cycles MUST still skip unchanged (using in-memory state) and create ZERO duplicate ZIPs!
  for (let i = 0; i < 4; i += 1) {
    v.advanceMs(31 * 60 * 1000);
    const idle = await coordinator.runBackup(root, settings, { mode: "auto" });
    assert.equal(idle.status, "skipped-unchanged", `idle cycle ${i + 1} must use in-memory fingerprint under EACCES`);
  }
  assert.equal(v.trashed.length, 0, "no archive may be evicted during idle cycles");

  // 3. Even when content changes while state cannot be persisted (keepCount = 1),
  // older archive r1 MUST NOT be evicted while degraded!
  v.advanceMs(31 * 60 * 1000);
  v.addFile("Roman/Manuscrit/Scene.md", "Version 2");
  const r2 = await coordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r2.status, "created");
  assert.equal(r2.degraded, true);
  assert.ok(v.byPath.has(r1.path), "older archive must be protected from dangerous rotation while state cannot be persisted");
  assert.ok(v.byPath.has(r2.path));
  assert.equal(v.trashed.length, 0);

  // 3b. Even across a restart while EACCES persists, older archives remain protected
  // and subsequent idle cycles on the restarted coordinator still skip unchanged.
  const restartedEvents = [];
  const restartedCoordinator = new backupModule.ProjectBackupCoordinator({
    app: v.app,
    stateFilePath: ".obsidian/plugins/feuillets/backup-state.json",
    now: () => v.getNow(),
    onStateDegraded: (error) => { restartedEvents.push(error); },
  });
  v.advanceMs(31 * 60 * 1000);
  const r2Restarted = await restartedCoordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r2Restarted.status, "created");
  assert.equal(r2Restarted.degraded, true);
  assert.equal(restartedEvents.length, 1);
  assert.ok(v.byPath.has(r1.path), "r1 must still be protected after restart under persistent EACCES");
  assert.ok(v.byPath.has(r2.path), "r2 must still be protected after restart under persistent EACCES");
  assert.equal(v.trashed.length, 0);

  v.advanceMs(31 * 60 * 1000);
  const idleAfterRestart = await restartedCoordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(idleAfterRestart.status, "skipped-unchanged", "restarted coordinator must retain in-memory fingerprint");

  // 4. Once permissions recover, normal rotation resumes and enforces keepCount = 1.
  denyStateWrite = false;
  v.advanceMs(31 * 60 * 1000);
  v.addFile("Roman/Manuscrit/Scene.md", "Version 3");
  const r3 = await restartedCoordinator.runBackup(root, settings, { mode: "auto" });
  assert.equal(r3.status, "created");
  assert.equal(r3.degraded, false, "degraded mode must clear once state persists normally");
  assert.ok(v.byPath.has(r3.path));
  assert.equal(v.byPath.has(r1.path), false, "normal rotation resumes after persistence recovery");
  assert.equal(v.byPath.has(r2.path), false, "normal rotation resumes after persistence recovery");
  assert.equal(v.byPath.has(r2Restarted.path), false, "normal rotation resumes after persistence recovery");
});
