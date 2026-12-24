import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import FeuilletsPlugin from "../src/main.js";

/* Deux appareils : chacun a ses réglages en mémoire, les deux lisent et
   écrivent le même data.json (celui que la synchronisation transporte). */
function fixture() {
  const a = new TFolder("Projet/A");
  const b = new TFolder("Projet/B");
  const project = new TFolder("Projet");
  project.children = [a, b];
  a.parent = b.parent = project;
  a.children = [];
  b.children = [];
  const { vault, fileManager } = createFakeVault([project, a, b]);
  const app = { vault, fileManager, metadataCache: { getFileCache: () => null } };
  const disk = { json: JSON.stringify({ projectFolder: "Projet", projects: ["Projet"], orders: {}, folderPositions: {} }) };

  const device = async () => {
    const plugin = Object.create(FeuilletsPlugin.prototype);
    Object.assign(plugin, {
      app,
      loadData: async () => disk.json === null ? null : JSON.parse(disk.json),
      saveData: async (data) => { disk.json = JSON.stringify(data); },
      renderAllViews() {},
      refreshCitationRendering() {},
      formattingMarks: { refresh() {} },
    });
    await plugin.loadSettings();
    return plugin;
  };
  const names = (plugin) => plugin.getOrderedChildren(project).map((child) => child.name);
  return { project, a, b, disk, device, names };
}

/** Ce qu'Obsidian fait quand la synchro a réécrit data.json. */
const sync = (plugin) => plugin.onExternalSettingsChange?.();

test("synchro : un réordonnancement fait ailleurs apparaît sans redémarrage", async () => {
  const f = fixture();
  const desktop = await f.device();
  const tablet = await f.device();

  await desktop.writeOrder(f.project, [f.b, f.a]);
  await sync(tablet);

  assert.deepEqual(f.names(tablet), ["B", "A"]);
});

test("synchro : l'appareil resté ouvert n'écrase plus l'ordre reçu", async () => {
  const f = fixture();
  const desktop = await f.device();
  const tablet = await f.device();

  await desktop.writeOrder(f.project, [f.b, f.a]);
  await sync(tablet);
  await tablet.saveSettings(); // n'importe quelle action qui enregistre

  assert.deepEqual(JSON.parse(f.disk.json).orders.Projet, ["B", "A"]);
});

test("synchro : un data.json absent ou à moitié écrit ne remet pas les réglages à zéro", async () => {
  const f = fixture();
  const desktop = await f.device();
  await desktop.writeOrder(f.project, [f.b, f.a]);

  for (const json of [null, "{\"orders\":"]) {
    f.disk.json = json;
    await sync(desktop);
    assert.deepEqual(f.names(desktop), ["B", "A"]);
  }
});
