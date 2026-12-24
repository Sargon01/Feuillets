import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { createAutomaticProjectBackup, createProjectBackup, selectBackupsToKeep } from "../src/services/project-backup.js";

function fixture() {
  const project = new TFolder("Projet");
  const scene = new TFile("Projet/Scène.md", "Texte");
  project.children = [scene];
  scene.parent = project;
  const { vault, fileManager } = createFakeVault([project, scene]);
  return { app: { vault, fileManager }, project, scene };
}

const at = (month, day, hour = 12) => new Date(2026, month - 1, day, hour);
const settings = { backupKeepCount: 3, backupKeepHistory: true };

test("sauvegarde automatique : rien n'est écrit si le contenu n'a pas changé", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(12, 1) });
  const f = fixture();
  assert.ok(await createAutomaticProjectBackup(f.app, f.project, settings));
  t.mock.timers.setTime(at(12, 2).getTime());
  assert.equal(await createAutomaticProjectBackup(f.app, f.project, settings), null);
  await f.app.vault.modify(f.scene, "Texte modifié");
  assert.ok(await createAutomaticProjectBackup(f.app, f.project, settings));
});

test("sauvegarde manuelle : écrite même sans changement", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(12, 1) });
  const f = fixture();
  const first = await createProjectBackup(f.app, f.project, settings);
  t.mock.timers.setTime(at(12, 2).getTime());
  const second = await createProjectBackup(f.app, f.project, settings);
  assert.notEqual(first, second);
  assert.ok(f.app.vault.getAbstractFileByPath(first));
});

test("rétention : les sauvegardes rapprochées n'effacent pas les jours précédents", () => {
  const dates = [at(12, 24, 15), at(12, 24, 14), at(12, 24, 13), at(12, 24, 12), at(12, 23, 18), at(12, 23, 9)];
  assert.deepEqual([...selectBackupsToKeep(dates, 3, true)].sort(), [0, 1, 2, 4]);
  assert.deepEqual([...selectBackupsToKeep(dates, 3, false)].sort(), [0, 1, 2]);
});

test("rétention : 7 jours sauvegardés puis 4 semaines, même après une pause", () => {
  const dates = Array.from({ length: 90 }, (_, i) => new Date(2026, 8, 30 - i, 12));
  const kept = [...selectBackupsToKeep(dates, 1, true)].map((i) => `${dates[i].getMonth() + 1}-${dates[i].getDate()}`);
  assert.deepEqual(kept, ["9-30", "9-29", "9-28", "9-27", "9-26", "9-25", "9-24", "9-20", "9-13", "9-6", "8-30"]);
});
