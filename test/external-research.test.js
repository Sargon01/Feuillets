import assert from "node:assert/strict";
import test from "node:test";
import { Modal, Platform, TFile, TFolder, parseYaml } from "obsidian";
import {
  associateExternal, canonicalExternalUrl, detachExternal, ExternalResearch,
  externalAssociations, externalContextPaths, externalFileUrl, externalPathMatches,
  listExternalRootAssociations, normalizeExternalPath, parseDropPathCandidate,
  pathFromExternalUrl, referenceForRoot, removeExternalOwners,
  removeExternalRootAssociations, resolvePathAgainstRoots,
} from "../src/services/external-research.js";
import {
  createExternalSourceSheet, externalSheetContent, externalSheetUrls, externalSourcesDestination, findExternalSourceSheets,
} from "../src/services/external-research-sheets.js";
import { remapFeuilletsPathReferences } from "../src/carnet/core/path-reference-maintenance.js";

import FeuilletsPlugin from "../src/main.js";
import { ExternalResearchPanel } from "../src/views/external-research-panel.js";

const project = "Projet/Manuscrit";
const scope = `${project}/Réunion`;
const sheet = `${scope}/Ordre du jour.md`;
const folder = { rootId: "bibliothèque", rootName: "Dossiers", parts: [], kind: "directory" };
const document = { ...folder, parts: ["Annexes", "budget.docx"], kind: "file" };

test("external associations inherit only through the current project and Binder branch", () => {
  const meta = {};
  assert.equal(associateExternal(meta, project, folder), true);
  assert.equal(associateExternal(meta, scope, document), true);
  assert.equal(associateExternal(meta, sheet, folder), true);
  assert.equal(associateExternal(meta, sheet, folder), false);
  assert.deepEqual(externalContextPaths(project, sheet), [sheet, scope, project]);
  assert.deepEqual(externalAssociations(meta, project, sheet), [
    { owner: sheet, reference: folder },
    { owner: scope, reference: document },
  ]);
  assert.deepEqual(externalAssociations(meta, project, `${project}/Autre/Note.md`), [
    { owner: project, reference: folder },
  ]);
  assert.deepEqual(externalAssociations(meta, project, "Autre/Manuscrit/Note.md"), []);
  detachExternal(meta, sheet, folder);
  assert.deepEqual(externalAssociations(meta, project, sheet).map(({ owner }) => owner), [scope, project]);
});

test("linked resources retain each owner when a direct and an inherited association share a row", () => {
  const meta = {};
  associateExternal(meta, project, document);
  associateExternal(meta, sheet, document);
  const otherSheet = `${scope}/Autre.md`;
  associateExternal(meta, otherSheet, folder);
  assert.deepEqual(externalAssociations(meta, project, sheet, [otherSheet], false).map(({ owner }) => owner),
    [sheet, project, otherSheet]);
  detachExternal(meta, project, document);
  assert.deepEqual(externalAssociations(meta, project, sheet, [otherSheet], false).map(({ owner }) => owner),
    [sheet, otherSheet]);
});

test("same-named external resources from different roots remain distinct after JSON round trip", () => {
  const meta = {};
  associateExternal(meta, sheet, document);
  associateExternal(meta, sheet, { ...document, rootId: "autre" });
  const restored = JSON.parse(JSON.stringify(meta));
  assert.equal(externalAssociations(restored, project, sheet).length, 2);
  assert.equal("handle" in restored.externalResearch[sheet][0], false);
});

test("internal moves remap owners without altering the external path components", () => {
  const meta = {};
  associateExternal(meta, sheet, { ...document, parts: ["Projet", "Manuscrit", "budget.docx"] });
  const settings = { projectFolder: project, projects: [project], projectMeta: { [project]: meta } };
  const result = remapFeuilletsPathReferences(settings, "Projet", "Nouveau projet");
  const renamed = "Nouveau projet/Manuscrit";
  assert.equal(result.changed, true);
  const target = `${renamed}/Réunion/Ordre du jour.md`;
  assert.deepEqual(settings.projectMeta[renamed].externalResearch[target][0].parts, ["Projet", "Manuscrit", "budget.docx"]);
  assert.equal(Object.keys(settings.projectMeta[renamed].externalResearch).length, 1);
});

test("moving an owner between projects follows the owner and deleting it removes only its associations", () => {
  const original = {};
  associateExternal(original, project, folder);
  associateExternal(original, sheet, document);
  const targetProject = "Autre/Manuscrit";
  const target = `${targetProject}/Ordre du jour.md`;
  const settings = { projects: [project, targetProject], projectMeta: { [project]: original } };
  remapFeuilletsPathReferences(settings, sheet, target);
  assert.deepEqual(externalAssociations(settings.projectMeta[targetProject], targetProject, target), [
    { owner: target, reference: document },
  ]);
  assert.deepEqual(Object.keys(original.externalResearch), [project]);
  assert.equal(removeExternalOwners(settings, target), true);
  assert.equal(externalAssociations(settings.projectMeta[targetProject], targetProject, target).length, 0);
  assert.equal(externalAssociations(original, project, project).length, 1);
});

test("mobile never touches desktop browser APIs and desktop capability detection is conditional", (ctx) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  ctx.after(() => {
    Platform.isMobile = false;
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  });
  const receiver = { app: { vault: { getName: () => "Coffre" } } };
  Object.defineProperty(globalThis, "window", {
    configurable: true, get: () => assert.fail("Mobile may not access the window API for external resources"),
  });
  Platform.isMobile = true;
  assert.equal(FeuilletsPlugin.prototype.getExternalResearch.call(receiver), undefined);
  Platform.isMobile = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  assert.equal(FeuilletsPlugin.prototype.getExternalResearch.call(receiver), undefined);
});

test("file URLs round trip accented, Unicode and punctuation-heavy local names", () => {
  const path = "/Users/Test/Éditions/Plan d'action (1) #10% 📝.pdf";
  const expected = "file:///Users/Test/%C3%89ditions/Plan%20d%27action%20%281%29%20%2310%25%20%F0%9F%93%9D.pdf";
  assert.equal(externalFileUrl(path), expected);
  assert.equal(canonicalExternalUrl(expected), expected);
  assert.equal(pathFromExternalUrl(expected), path);
  assert.equal(externalFileUrl("c:\\Réunion", ["Budget #1.xlsx"]), "file:///C:/R%C3%A9union/Budget%20%231.xlsx");
  assert.equal(pathFromExternalUrl("file:///C:/R%C3%A9union/Budget%20%231.xlsx"), "C:/Réunion/Budget #1.xlsx");
  assert.equal(externalPathMatches("/Users/Test/E\u0301ditions", "Éditions"), true);
  assert.equal(externalPathMatches("/Users/Test/Éditions", "Autre"), false);
});

test("normalizes Finder paste, preserves literal separators and avoids encoding a file URI twice", () => {
  const pasted = String.raw`/Users/Test/Cloud\~com\~example\~app/Documents/01\ ARCHIVES/Histoire/Article`;
  const path = "/Users/Test/Cloud~com~example~app/Documents/01 ARCHIVES/Histoire/Article";
  assert.equal(normalizeExternalPath(pasted, "Article"), path);
  assert.equal(externalFileUrl(pasted), externalFileUrl(path));
  assert.equal(externalFileUrl(externalFileUrl(path)), externalFileUrl(path));
  assert.equal(externalFileUrl(String.raw`C:\Users\Test\Plan #1.txt`), "file:///C:/Users/Test/Plan%20%231.txt");
  assert.equal(normalizeExternalPath("file:///Volumes/a%5C%20b"), String.raw`/Volumes/a\ b`);
  assert.equal(externalFileUrl(String.raw`/Volumes/a\q.txt`), "file:///Volumes/a%5Cq.txt");
  assert.equal(externalPathMatches(String.raw`/Volumes/a\ b`, String.raw`a\ b`), true);
});

test("file URL validation rejects hosts, alternate schemes, delimiters and traversal", () => {
  for (const candidate of [
    "https://example.test/a", "file://example.test/a", "file:////example.test/a", "FILE:///tmp/a",
    "file:///tmp/../a", "file:///tmp/%2e%2e/a", "file:///tmp/a%2Fb", "file:///C:/tmp/a%5Cb",
    "file:///tmp/a?#", "file:///tmp/a#b", "file:///tmp/a?b", "file:///tmp/%00a", "file:///tmp/%ZZ",
    "file:///tmp/a b", "file:///tmp/",
  ]) assert.equal(canonicalExternalUrl(candidate), null, candidate);
  assert.equal(externalFileUrl("relative/path"), null);
  assert.equal(externalFileUrl("/tmp/local", ["..", "file.pdf"]), null);
});

function localStorageFixture() {
  const values = new Map();
  let connections = 0;
  let closed = 0;
  const storage = {
    open() {
      const request = {};
      queueMicrotask(() => {
        connections++;
        request.result = {
          close: () => { closed++; },
          transaction() {
            const tx = {
              objectStore() {
                return {
                  getAll(range) {
                    const result = [...values.values()].filter((item) => item.key[0] === range[0]).map((item) => item.value);
                    queueMicrotask(() => tx.oncomplete());
                    return { result };
                  },
                  put(value, key) {
                    values.set(JSON.stringify(key), { key, value });
                    queueMicrotask(() => tx.oncomplete());
                    return { result: key };
                  },
                  delete(key) {
                    values.delete(JSON.stringify(key));
                    queueMicrotask(() => tx.oncomplete());
                    return { result: undefined };
                  },
                };
              },
            };
            return tx;
          },
        };
        request.onsuccess();
      });
      return request;
    },
  };
  return { storage, values, counts: () => ({ connections, closed }) };
}

function libraryFixture() {
  let access = "granted";
  let requestResult = "granted";
  let reads = 0;
  let requests = 0;
  let available = true;
  const file = {
    name: "budget.docx", kind: "file",
    getFile: () => { assert.fail("Enumeration may not read originals"); },
  };
  const child = {
    name: "Annexes", kind: "directory",
    async *values() { reads++; yield file; },
    async getFileHandle(name, options) {
      assert.equal(options, undefined);
      if (name !== file.name) throw new globalThis.DOMException("Missing", "NotFoundError");
      return file;
    },
  };
  const handle = {
    name: "Dossiers", kind: "directory",
    isSameEntry: async (other) => handle === other,
    resolve: async (other) => other === child ? ["Annexes"] : other === file ? ["Annexes", file.name] : null,
    queryPermission: async (options) => { assert.deepEqual(options, { mode: "read" }); return access; },
    requestPermission: async (options) => { assert.deepEqual(options, { mode: "read" }); requests++; return access = requestResult; },
    async *values() {
      if (!available) throw new globalThis.DOMException("Missing", "NotFoundError");
      reads++;
      yield child;
    },
    async getDirectoryHandle(name, options) { assert.equal(options, undefined); assert.equal(name, "Annexes"); return child; },
  };
  return {
    handle, file, child, stats: () => ({ reads, requests }),
    setAccess(next) { access = next; },
    setRequestResult(next) { requestResult = next; },
    remove() { available = false; },
  };
}

test("roots persist locally, reuse child handles and separate permissions from associations", async (ctx) => {
  const fixture = localStorageFixture();
  Object.defineProperty(globalThis, "IDBKeyRange", { configurable: true, value: { bound: (lower) => lower } });
  ctx.after(() => { delete globalThis.IDBKeyRange; });
  const library = libraryFixture();
  const first = new ExternalResearch(fixture.storage, "Coffre");
  const root = { id: folder.rootId, path: "/Users/Test/Dossiers", handle: library.handle };
  await first.saveRoot(root);
  assert.deepEqual(await first.match(library.handle), referenceForRoot(root));
  assert.deepEqual(await first.match(library.file), document);
  assert.equal(await first.match({ name: "budget.docx", kind: "file" }), null);
  const key = ["Coffre", root.id];
  fixture.values.set(JSON.stringify(key), { key, value: { ...root, path: String.raw`/Users/Test/01\ ARCHIVES/Dossiers` } });
  const second = new ExternalResearch(fixture.storage, "Coffre");
  library.setAccess("prompt");
  const restored = await second.getRoot(root.id);
  assert.equal(restored.path, "/Users/Test/01 ARCHIVES/Dossiers");
  assert.equal(restored.handle, root.handle);
  assert.equal(fixture.values.get(JSON.stringify(key)).value.path, restored.path);
  assert.deepEqual(await second.read(restored, folder), { state: "permission" });
  assert.deepEqual(library.stats(), { reads: 0, requests: 0 });
  library.setRequestResult("denied");
  assert.equal(await second.authorize(restored), "denied");
  assert.deepEqual(await second.read(restored, folder), { state: "denied" });
  library.setRequestResult("granted");
  assert.equal(await second.authorize(restored), "ready");
  const [{ entries }, again] = await Promise.all([second.read(restored, folder), second.read(restored, folder)]);
  assert.deepEqual(entries.map((entry) => entry.parts), [["Annexes"]]);
  assert.equal(again.entries, entries);
  assert.deepEqual(library.stats(), { reads: 1, requests: 2 });
  assert.deepEqual((await second.read(restored, entries[0])).entries, [document]);
  assert.equal(await second.documentState(restored, document), "ready");
  assert.equal(await second.documentState(restored, { ...document, parts: ["Annexes", "perdu.txt"] }), "unavailable");
  library.setAccess("denied");
  assert.deepEqual(await second.read(restored, folder), { state: "denied" });
  library.setAccess("granted");
  library.remove();
  assert.deepEqual(await second.read(restored, folder), { state: "unavailable" });
  const replacement = libraryFixture();
  await second.saveRoot({ ...restored, path: "/Volumes/Archives/Dossiers", handle: replacement.handle });
  const relocated = await second.getRoot(root.id);
  assert.equal(externalFileUrl(relocated.path, document.parts), "file:///Volumes/Archives/Dossiers/Annexes/budget.docx");
  assert.equal((await second.read(relocated, folder)).state, "ready");
  const foreign = new ExternalResearch(fixture.storage, "Autre coffre");
  assert.deepEqual(await foreign.listRoots(), []);
  first.dispose();
  second.dispose();
  foreign.dispose();
  await Promise.resolve();
  assert.deepEqual(fixture.counts(), { connections: 3, closed: 3 });
});

test("a directory enumeration resolving after a project switch cannot paint the old context", async () => {
  class Element {
    constructor(text = "") {
      this.text = text;
      this.children = [];
      this.dataset = {};
      this.ownerDocument = { activeElement: null };
      this.scrollTop = 0;
    }
    createDiv(options) { return this.add(options); }
    createSpan(options) { return this.add(options); }
    createEl(_tag, options) { return this.add(options); }
    add(options) {
      const element = new Element(options?.text);
      this.children.push(element);
      return element;
    }
    empty() { this.children = []; }
    contains() { return false; }
    closest() { return null; }
    addEventListener() {}
    setAttr() {}
    setAttrs() {}
    setText(value) { this.text = value; }
    toggleClass() {}
  }
  const first = new TFolder(project);
  const second = new TFolder("Autre/Récit");
  const reference = { ...folder, rootName: "Dossier de la première recherche" };
  const root = { id: reference.rootId, path: "/Dossier de la première recherche", handle: { name: reference.rootName, kind: "directory" } };
  const firstMeta = {};
  associateExternal(firstMeta, first.path, reference);
  const settings = { collapsed: { [`external-research:${JSON.stringify([root.id, [], "directory"])}`]: false }, projectMeta: { [first.path]: firstMeta } };
  let releaseRead;
  let beginRead;
  const started = new Promise((resolve) => { beginRead = resolve; });
  const result = new Promise((resolve) => { releaseRead = resolve; });
  const service = {
    listRoots: async () => [root],
    read: () => { beginRead(); return result; },
  };
  const panel = new ExternalResearchPanel({ app: {}, settings }, service);
  const firstBody = new Element();
  const secondBody = new Element();
  let active = first;
  panel.mount(firstBody, { project: first, target: first }, () => active === first);
  await started;
  active = second;
  const secondDrawn = new Promise((resolve) =>
    panel.mount(secondBody, { project: second, target: second }, () => active === second, resolve));
  // An empty context has no entries to draw and the previous read can finish out of order.
  releaseRead({ state: "ready", entries: [document] });
  await secondDrawn;
  const texts = (el) => [el.text, ...el.children.flatMap(texts)];
  assert.equal(texts(firstBody).includes("budget.docx"), false);
  assert.deepEqual(texts(secondBody), ["", ""]);
});

test("source notes preserve the template, accept multiple originals and remain reusable", () => {
  const a = "file:///Volumes/Budget%20%231.xlsx";
  const b = "file:///Volumes/Plan%20d%27action.docx";
  const template = '---\ntitle: "New source"\n# Keep this comment\nauthor: Ada\nattachments: ["[[Vault/original.pdf]]"]\ntags:\n  - source\n---\n\n## Notes\n';
  const first = externalSheetContent(template, "Budget #1.xlsx", a, "Budget");
  const second = externalSheetContent(first, "Plan d'action.docx", b);
  assert.equal(externalSheetContent(second, "Plan d'action.docx", b), second);
  assert.match(second, /title: "Budget"\n# Keep this comment\nauthor: Ada/);
  assert.match(second, /attachments: \["\[\[Vault\/original\.pdf\]\]"\]/);
  assert.match(second, /## Notes/);
  assert.match(second, /\[Budget #1\.xlsx\]\(file:\/\/\/Volumes\/Budget%20%231\.xlsx\)/);
  assert.deepEqual(externalSheetUrls(parseYaml(second.split("---")[1]).external_documents), [a, b]);
  const firstNote = new TFile("Sources/Budget.md");
  const secondNote = new TFile("Autre/Sources/Budget.md");
  const sources = new TFolder("Sources");
  const otherSources = new TFolder("Autre/Sources");
  const snapshot = new TFolder("Sources/Snapshots");
  const copy = new TFile("Sources/Snapshots/Budget.md");
  snapshot.children.push(copy);
  sources.children.push(firstNote, snapshot);
  otherSources.children.push(secondNote);
  const app = {
    vault: { getMarkdownFiles: () => assert.fail("Lookup should visit only Sources folders") },
    metadataCache: { getFileCache: (note) => ({ frontmatter: { external_documents: note === firstNote ? [a, b] : [a] } }) },
  };
  assert.deepEqual(new Set(findExternalSourceSheets(app, a, [sources, otherSources])), new Set([firstNote, secondNote]));
  assert.deepEqual(findExternalSourceSheets(app, b, [sources, otherSources]), [firstNote]);
  assert.throws(() => externalSheetContent(template, "Bad", "https://example.test"));
});

test("source creation uses the nearest linked Research folder and resolves note homonyms", async () => {
  const manuscript = new TFolder(project);
  const attached = new TFolder("Contexte lié");
  const files = new Map([[project, manuscript], [attached.path, attached]]);
  const app = {
    vault: {
      getAbstractFileByPath: (path) => files.get(path) ?? null,
      createFolder: async (path) => { files.set(path, new TFolder(path)); },
      create: async (path, content) => {
        const file = new TFile(path);
        files.set(path, file);
        return Object.assign(file, { content });
      },
    },
  };
  const settings = { projectFolder: project, projectMeta: { [project]: { researchFolderLinks: { [scope]: attached.path } } } };
  assert.equal(externalSourcesDestination(app, settings, manuscript, sheet), "Contexte lié/Sources");
  const first = await createExternalSourceSheet(app, settings, manuscript, sheet, "Budget.xlsx", "file:///Budget.xlsx");
  const second = await createExternalSourceSheet(app, settings, manuscript, sheet, "Budget.xlsx", "file:///Budget.xlsx");
  assert.equal(first.path, "Contexte lié/Sources/Budget.md");
  assert.match(second.path, /^Contexte lié\/Sources\/Budget.+\.md$/);
  assert.match(first.content, /external_documents:/);
});

test("drop path candidate parser trims whitespace, accepts localhost file URIs and rejects remote hosts", () => {
  assert.equal(parseDropPathCandidate("  /Users/Test/Archives/Cours.pdf\n"), "/Users/Test/Archives/Cours.pdf");
  assert.equal(parseDropPathCandidate("file://localhost/Users/Test/%C3%89ditions/Plan.pdf\r\n"), "/Users/Test/Éditions/Plan.pdf");
  assert.equal(parseDropPathCandidate("file://example.test/Users/Test/Plan.pdf"), null);
  assert.equal(parseDropPathCandidate("/Users/Test/a.pdf\n/Users/Test/b.pdf"), null);
  assert.equal(parseDropPathCandidate("   "), null);
});

test("resolvePathAgainstRoots matches exact roots and deepest known directory ancestors (including NFD/NFC)", () => {
  const roots = [
    { id: "r1", path: "/Users/Test/Archives", handle: { name: "Archives", kind: "directory" } },
    { id: "r2", path: "/Users/Test/Archives/Éditions", handle: { name: "Éditions", kind: "directory" } },
    { id: "r3", path: "/Users/Test/Seul.pdf", handle: { name: "Seul.pdf", kind: "file" } },
  ];
  assert.deepEqual(resolvePathAgainstRoots(roots, "/Users/Test/Seul.pdf", "file"), {
    rootId: "r3", rootName: "Seul.pdf", kind: "file", parts: [],
  });
  assert.deepEqual(resolvePathAgainstRoots(roots, "/Users/Test/Archives/E\u0301ditions/Cours/Note.pdf", "file"), {
    rootId: "r2", rootName: "Éditions", kind: "file", parts: ["Cours", "Note.pdf"],
  });
  assert.deepEqual(resolvePathAgainstRoots(roots, "/Users/Test/Archives/Autre", "directory"), {
    rootId: "r1", rootName: "Archives", kind: "directory", parts: ["Autre"],
  });
  assert.equal(resolvePathAgainstRoots(roots, "/Users/Test/Archives-2/Note.pdf", "file"), null);
});

test("resolveAncestorPath deduces a dropped parent directory from a memorized child root without prompting", async (ctx) => {
  const fixture = localStorageFixture();
  Object.defineProperty(globalThis, "IDBKeyRange", { configurable: true, value: { bound: (lower) => lower } });
  ctx.after(() => { delete globalThis.IDBKeyRange; });
  const service = new ExternalResearch(fixture.storage, "Coffre");
  const childHandle = {
    name: "Cours", kind: "directory",
    isSameEntry: async () => false,
    resolve: async () => null,
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
  };
  await service.saveRoot({ id: "child-1", path: "/Users/Test/Archives/Cours", handle: childHandle });
  const parentHandle = {
    name: "Archives", kind: "directory",
    isSameEntry: async () => false,
    resolve: async (other) => other === childHandle ? ["Cours"] : null,
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
  };
  assert.equal(await service.resolveAncestorPath(parentHandle), "/Users/Test/Archives");
  const mismatchedParent = { ...parentHandle, name: "AutreNom" };
  assert.equal(await service.resolveAncestorPath(mismatchedParent), null);
  service.dispose();
});

test("deleteRoot forgets a root permanently across restarts and forgetRoot confirms when associations exist", async (ctx) => {
  const fixture = localStorageFixture();
  Object.defineProperty(globalThis, "IDBKeyRange", { configurable: true, value: { bound: (lower) => lower } });
  const openedModals = [];
  const origOpen = Modal.prototype.open;
  Modal.prototype.open = function () {
    openedModals.push(this);
    return origOpen.call(this);
  };
  ctx.after(() => {
    Modal.prototype.open = origOpen;
    delete globalThis.IDBKeyRange;
  });

  const library = libraryFixture();
  const service = new ExternalResearch(fixture.storage, "Coffre");
  const rootDir = { id: "root-dir", path: "/Users/Test/Dossiers", handle: library.handle };
  const orphanFileHandle = {
    name: "Orphelin.pdf", kind: "file",
    isSameEntry: async () => false,
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
  };
  const rootOrphan = { id: "root-orphan", path: "/Users/Test/Orphelin.pdf", handle: orphanFileHandle };
  await service.saveRoot(rootDir);
  await service.saveRoot(rootOrphan);

  const settings = {
    collapsed: { [`external-research:${JSON.stringify([rootDir.id, [], "directory"])}`]: false },
    projectMeta: {
      [project]: {
        externalResearch: {
          [scope]: [{ rootId: rootDir.id, rootName: "Dossiers", parts: [], kind: "directory" }],
          [sheet]: [{ rootId: rootDir.id, rootName: "Dossiers", parts: ["Annexes", "budget.docx"], kind: "file" }],
        },
      },
    },
  };
  let savedCount = 0;
  let refreshedCount = 0;
  const plugin = {
    app: {},
    settings,
    saveSettings: async () => { savedCount++; },
  };
  const panel = new ExternalResearchPanel(plugin, service);
  await panel.refreshRoots();
  assert.equal(panel.getRoots().length, 2);

  // 1. Unassociated file root is forgotten directly without confirmation modal
  await panel.forgetRoot(rootOrphan, () => { refreshedCount++; });
  assert.equal(openedModals.length, 0);
  assert.equal(panel.getRoots().length, 1);
  assert.equal(await service.getRoot(rootOrphan.id), undefined);
  assert.equal(refreshedCount, 1);

  // 2. Associated directory root asks confirmation listing owners; cancel keeps everything intact
  assert.equal(listExternalRootAssociations(settings, rootDir.id).length, 2);
  await panel.forgetRoot(rootDir, () => { refreshedCount++; });
  assert.equal(openedModals.length, 1);
  const modal = openedModals[0];
  assert.ok(modal.message.includes("2"));
  assert.ok(modal.message.includes("Réunion"));
  assert.equal(await service.getRoot(rootDir.id) !== undefined, true, "root remains until confirmed");

  // Confirm forgetting
  await modal.onConfirm();
  assert.equal(await service.getRoot(rootDir.id), undefined);
  assert.equal(listExternalRootAssociations(settings, rootDir.id).length, 0);
  assert.equal(settings.projectMeta[project].externalResearch, undefined);
  assert.equal(Object.keys(settings.collapsed).length, 0);
  assert.equal(savedCount, 1);
  assert.equal(refreshedCount, 2);

  // 3. Reopening service (simulated restart) confirms forgotten roots never reappear
  service.dispose();
  const restarted = new ExternalResearch(fixture.storage, "Coffre");
  assert.deepEqual(await restarted.listRoots(), []);
  restarted.dispose();
});

test("removeExternalRootAssociations removes only the target root across multiple projects", () => {
  const settings = {
    projectMeta: {
      "Projet A": {
        externalResearch: {
          "Projet A/Espace 1": [
            { rootId: "r-del", rootName: "A", parts: [], kind: "directory" },
            { rootId: "r-keep", rootName: "B", parts: [], kind: "directory" },
          ],
        },
      },
      "Projet B": {
        externalResearch: {
          "Projet B/Note.md": [{ rootId: "r-del", rootName: "A", parts: ["x.pdf"], kind: "file" }],
        },
      },
    },
  };
  assert.equal(removeExternalRootAssociations(settings, "r-del"), 2);
  assert.deepEqual(Object.keys(settings.projectMeta["Projet A"].externalResearch), ["Projet A/Espace 1"]);
  assert.equal(settings.projectMeta["Projet A"].externalResearch["Projet A/Espace 1"].length, 1);
  assert.equal(settings.projectMeta["Projet A"].externalResearch["Projet A/Espace 1"][0].rootId, "r-keep");
  assert.equal(settings.projectMeta["Projet B"].externalResearch, undefined);
});
