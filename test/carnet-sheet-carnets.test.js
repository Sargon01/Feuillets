import test from "node:test";
import assert from "node:assert/strict";
import { TFile } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { registeredCarnetCanvasPath } from "../src/carnet/core/folder-carnets.js";
import {
  createSheetCarnet, resolveSheetCarnet, sheetCarnetForCanvas, sheetCarnetLabel, sheetCarnetOwner, sheetCarnetScope,
} from "../src/carnet/core/sheet-carnets.js";
import { isPathInsideScope } from "../src/carnet/core/scope.js";
import { listCarnetWorkspaceEntries } from "../src/carnet/core/workspace-entries.js";
import { remapFeuilletsPathReferences } from "../src/carnet/core/path-reference-maintenance.js";
import { buildFeuilProjectArchive } from "../src/services/feuil-project-archive.js";
import { buildFeuilProjectImportPlan } from "../src/services/feuil-project-import-plan.js";
import { materializeFeuilProjectImport } from "../src/services/feuil-project-import.js";
import { applyFeuilProjectImportSettings } from "../src/services/feuil-project-import-settings.js";
import { createProjectBackup, restoreBackupSheetCarnets } from "../src/services/project-backup.js";
import { duplicateProjectFolder } from "../src/services/project-files.js";

const first = "123e4567-e89b-12d3-a456-426614174001";
const second = "123e4567-e89b-12d3-a456-426614174002";
const originalContent = "# Feuillet\n\nSans frontmatter.\n";
const asBuffer = (content) => new TextEncoder().encode(content).buffer;

async function fixture(structured = true) {
  const app = createFakeVault();
  const { vault, files } = app;
  const base = await vault.createFolder("Roman");
  const root = structured ? await vault.createFolder("Roman/Manuscrit") : base;
  const chapter = await vault.createFolder(root.path + "/Premier");
  const sheet = await vault.create(chapter.path + "/Feuillet.md", originalContent);
  sheet.stat.ctime = 1;
  const settings = { projectFolder: root.path, projects: [root.path], projectMeta: { [root.path]: {} }, orders: {}, folderPositions: {}, folderGoals: {}, level1Role: "parties" };
  const read = vault.read.bind(vault), create = vault.create.bind(vault);
  let time = 20;
  vault.readBinary = async (file) => file.bytes ?? asBuffer(await read(file));
  vault.createBinary = async (path, bytes) => {
    const file = await create(path, new TextDecoder().decode(bytes));
    file.bytes = bytes;
    file.stat.ctime = time++;
    return file;
  };
  vault.getFiles = () => { throw Error("No global scan"); };
  const meta = settings.projectMeta[root.path];
  const scope = (file = sheet) => sheetCarnetScope(base, root, file);
  const lookup = (file = sheet) => resolveSheetCarnet(vault, root, meta, scope(file), file);
  async function register(id = first, file = sheet) {
    const path = registeredCarnetCanvasPath(root, id);
    const segments = path.split("/").slice(0, -1);
    for (let i = 1; i <= segments.length; i++) {
      const dir = segments.slice(0, i).join("/");
      if (!files.has(dir)) await vault.createFolder(dir);
    }
    const canvas = await vault.create(path, JSON.stringify({ nodes:[{id:"file",type:"file",file:file.path}], edges:[] }));
    (meta.sheetCarnets ??= {})[id] = { version: 1, path:file.path.slice(root.path.length + 1), ownerCreatedAt: file.stat.ctime };
    return canvas;
  }
  async function move(file, path) {
    const previous = file.path;
    await app.fileManager.renameFile(file, path);
    return remapFeuilletsPathReferences(settings, previous, path, vault);
  }
  return { ...app, app, base, root, chapter, sheet, settings, meta, scope, lookup, register, move };
}

test("creates the native Canvas only on request, outside the structured manuscript", async () => {
  const f = await fixture();
  assert.equal(f.lookup(), null);
  assert.equal(f.meta.sheetCarnets, undefined);
  const scope = f.scope();
  assert.equal(scope.type, "sheet");
  assert.equal(isPathInsideScope(f.sheet.path, scope), true);
  assert.equal(isPathInsideScope(f.chapter.path, scope), false);
  assert.equal(isPathInsideScope(f.sheet.path + "/Other.md", scope), false);
  const canvas = await createSheetCarnet(f.app, f.root, f.meta, f.sheet, f.scope, "fr");
  assert.match(canvas.path, /^Roman\/_Feuillets\/Ressources\/.*\/Carnets\//);
  assert.deepEqual(JSON.parse(await f.vault.read(canvas)), { nodes:[], edges:[] });
  assert.equal(await f.vault.read(f.sheet), originalContent);
  assert.equal(f.lookup(), canvas);
  canvas.basename = canvas.name.replace(/\.canvas$/, "");
  assert.ok(sheetCarnetForCanvas(f.vault, f.root, f.meta, canvas));
  assert.equal(sheetCarnetForCanvas(f.vault, f.root, f.meta, new TFile("Autre/Carnets/" + canvas.name)), null);
});

test("an adopted project lists registered sheets and the current sheet, with minimal labels", async () => {
  const f = await fixture(false);
  const canvas = await f.register();
  const subtree = await f.vault.createFolder(f.root.path + "/Second");
  const homonym = await f.vault.create(subtree.path + "/Feuillet.md", "Other");
  const blank = await f.vault.create(subtree.path + "/Autre.md", "Other");
  const entries = listCarnetWorkspaceEntries(f.app, f.settings, f.root, null, homonym);
  assert.equal(entries.find(e => e.sheet === f.sheet).file, canvas);
  assert.match(entries.find(e => e.sheet === f.sheet).label, /Premier\/Feuillet/);
  assert.match(entries.find(e => e.sheet === homonym).label, /Second\/Feuillet/);
  assert.equal(entries.some(e => e.sheet === blank), false);
  assert.equal(sheetCarnetLabel("A/X/Texte.md", ["A/X/Texte.md","B/X/Texte.md","Y/Texte.md"]), "A/X/Texte");
  assert.equal(sheetCarnetLabel("Y/Texte.md", ["A/X/Texte.md","B/X/Texte.md","Y/Texte.md"]), "Y/Texte");
  assert.equal(f.scope(await f.vault.create(f.chapter.path + "/Premier.md", "Folder note")), null);
  const hidden = await f.vault.createFolder(f.root.path + "/_Feuillets/Snapshots");
  assert.equal(f.scope(await f.vault.create(hidden.path + "/Feuillet.md", originalContent)), null);
});

test("rename and move preserve UUID through a stale path collision and a round trip outside the project", async () => {
  const f = await fixture();
  const canvas = await f.register();
  const existing = await f.vault.create(f.chapter.path + "/Réemploi.md", "Older");
  existing.stat.ctime = 2;
  await f.register(second, existing);
  await f.vault.delete(existing);
  await f.move(f.sheet, existing.path);
  assert.equal(f.lookup(), canvas);
  assert.equal(f.meta.sheetCarnets[first].path, "Premier/Réemploi.md");
  assert.equal(f.meta.sheetCarnets[second].ownerCreatedAt, 2);
  await f.vault.createFolder("Externe");
  await f.move(f.sheet, "Externe/Réemploi.md");
  assert.equal(f.meta.sheetCarnets[first].movedPath, "Externe/Réemploi.md");
  assert.equal(sheetCarnetOwner(f.vault, f.root.path, f.meta.sheetCarnets[first]), null);
  await f.move(f.sheet, f.chapter.path + "/Retour.md");
  assert.equal(f.meta.sheetCarnets[first].movedPath, undefined);
  assert.equal(f.lookup(), canvas);
});

test("owner removal preserves the Canvas, a replacement gets its own UUID, and a restored original finds its Canvas", async () => {
  const f = await fixture();
  const canvas = await f.register();
  await f.vault.delete(f.sheet);
  const replacement = await f.vault.create(f.sheet.path, "Replacement");
  replacement.stat.ctime = 2;
  assert.equal(f.lookup(replacement), null);
  const newCanvas = await createSheetCarnet(f.app, f.root, f.meta, replacement, () => f.scope(replacement), "en");
  assert.notEqual(canvas.path, newCanvas.path);
  await f.vault.delete(replacement);
  f.files.set(f.sheet.path, f.sheet);
  assert.equal(f.lookup(), canvas);
  await f.vault.delete(canvas);
  assert.equal(f.lookup(), null);
  const recreated = await createSheetCarnet(f.app, f.root, f.meta, f.sheet, f.scope, "fr");
  assert.notEqual(recreated.path, canvas.path);
  f.files.set(canvas.path, canvas);
  assert.equal(f.lookup(), recreated);
  assert.equal(f.meta.sheetCarnets[first].ownerCreatedAt, null);
});

test("structured and adopted .feuil imports rebind the sheet and copy native file cards under the new project name", async () => {
  for (const structured of [true,false]) {
    const f = await fixture(structured);
    const canvas = await f.register();
    const original = await f.vault.read(canvas);
    const archive = await buildFeuilProjectArchive(f.app, f.settings, { createdByVersion:"3.9.0", packageId:"package-test", createdAt:"2026-11-30T00:00:00.000Z" });
    const plan = await buildFeuilProjectImportPlan(archive.data);
    const result = await materializeFeuilProjectImport(f.app, plan, "Roman bis");
    applyFeuilProjectImportSettings(f.settings, result);
    const imported = f.settings.projectMeta[result.manuscriptRootPath].sheetCarnets[first];
    assert.equal(imported.path, f.meta.sheetCarnets[first].path);
    assert.notEqual(imported.ownerCreatedAt, f.sheet.stat.ctime);
    const destCanvas = f.files.get(canvas.path.replace("Roman/", "Roman bis/"));
    const copyData = JSON.parse(await f.vault.read(destCanvas));
    assert.equal(copyData.nodes[0].file, f.sheet.path.replace("Roman/", "Roman bis/"));
    assert.equal(await f.vault.read(canvas), original);
  }
});

test("a .feuil copy preserves a detached Canvas without associating it with a replacement at the same path", async () => {
  const f = await fixture();
  const canvas = await f.register();
  await f.vault.delete(f.sheet);
  const replacement = await f.vault.create(f.sheet.path, "Replacement");
  replacement.stat.ctime = 2;
  const archive = await buildFeuilProjectArchive(f.app, f.settings, { createdByVersion:"3.9.0", packageId:"package-detached", createdAt:"2026-11-30T00:00:00.000Z" });
  const plan = await buildFeuilProjectImportPlan(archive.data);
  const result = await materializeFeuilProjectImport(f.app, plan, "Copie");
  assert.equal(result.settingsPatch.projectMeta.sheetCarnets[first].ownerCreatedAt, null);
  assert.ok(f.files.has(canvas.path.replace("Roman/", "Copie/")));
});

test("importing into a previously removed project preserves conflicting registry entries", () => {
  const previous = { version: 1, path:"Autre feuillet.md", ownerCreatedAt:5 };
  const restored = { version: 1, path:"Feuillet.md", ownerCreatedAt:9 };
  const settings = { projectFolder:"", projects:[], orders:{}, folderPositions:{}, folderGoals:{},
    projectMeta: { Roman:{ sheetCarnets:{ [first]:previous, [second]:{ ...restored, ownerCreatedAt:6 } } } } };
  const result = {
    projectRootPath:"Roman", manuscriptRootPath:"Roman", settingsPatch:{
      projectMeta:{ sheetCarnets:{ [first]:restored, [second]:restored } },
      pathSettings:{ orders:{}, folderPositions:{}, folderGoals:{} },
      narrativeState:{ placeholders:{}, origins:{}, resolved:[] },
      structure:{ level1Role:"parties" },
    },
  };
  applyFeuilProjectImportSettings(settings, result);
  assert.deepEqual(settings.projectMeta.Roman.sheetCarnets, { [first]:previous, [second]:restored });
});

test("ZIP attaches restored Markdown only when its bytes match, and retains an existing association", async () => {
  const f = await fixture();
  const canvas = await f.register();
  const backupPath = await createProjectBackup(f.app, f.root, f.settings);
  const archive = await f.vault.readBinary(f.files.get(backupPath));
  await f.vault.delete(f.sheet);
  const replacement = await f.vault.create(f.sheet.path, "Other contents");
  replacement.stat.ctime = 3;
  let restored = await restoreBackupSheetCarnets(f.app, f.root, undefined, archive);
  assert.equal(restored[first].ownerCreatedAt, null);
  await f.vault.modify(replacement, originalContent);
  restored = await restoreBackupSheetCarnets(f.app, f.root, { sheetCarnets: restored }, archive);
  assert.equal(restored[first].ownerCreatedAt, 3);
  await f.register(second, replacement);
  const existing = { sheetCarnets: { [second]: f.meta.sheetCarnets[second] } };
  restored = await restoreBackupSheetCarnets(f.app, f.root, existing, archive);
  assert.equal(restored[first].ownerCreatedAt, null);
  assert.deepEqual(restored[second], existing.sheetCarnets[second]);
  assert.equal(f.files.has(canvas.path), true);
});

test("an adopted manuscript version copies its sheets without copying the auxiliary tree or the sheet registry", async () => {
  const f = await fixture(false);
  await f.register();
  const version = await duplicateProjectFolder(f.app, f.root, "Premier jet", f.settings);
  assert.ok(f.files.has(version + "/Premier/Feuillet.md"));
  assert.equal(f.files.has(version + "/_Feuillets"), false);
  assert.equal(f.settings.projectMeta[version], undefined);
});
