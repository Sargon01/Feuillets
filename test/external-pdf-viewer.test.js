import assert from "node:assert/strict";
import test from "node:test";
import { FuzzySuggestModal, MarkdownView, Menu, Modal, TFile, TFolder } from "obsidian";
import { VIEW_EXTERNAL_PDF } from "../src/constants.js";
import {
  ExternalResearch,
  createExternalPdfBlobUrl,
  isExternalPdfName,
  isHiddenExternalSystemFile,
  validExternalPdfPage,
} from "../src/services/external-research.js";
import {
  ExternalPdfSurface,
  ExternalPdfView,
  addExternalPdfLinkMenuItems,
  closeExternalPdfPreview,
  disposeAllExternalPdfResources,
  extractExternalPdfLinkAtOffset,
  extractExternalPdfLinkFromUrl,
  openExternalPdfActiveReading,
  openExternalPdfSideBySide,
  toggleExternalPdfPreview,
} from "../src/views/external-pdf-viewer.js";
import { ExternalResearchPanel } from "../src/views/external-research-panel.js";

class FakeElement {
  constructor(tag = "div", ownerDocument = null) {
    this.tag = tag;
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.classes = new Set();
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.text = "";
    this.listeners = new Map();
    this.parent = null;
    this.isConnected = true;
    this.scrollTop = 0;
  }
  get textContent() { return this.text; }
  set textContent(v) { this.text = String(v ?? ""); }
  createEl(tag, opts = {}) {
    const child = new FakeElement(tag, this.ownerDocument);
    if (opts.cls) for (const c of String(opts.cls).split(/\s+/).filter(Boolean)) child.classes.add(c);
    if (opts.text !== undefined) child.text = String(opts.text);
    if (opts.attr) child.setAttrs(opts.attr);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  createDiv(opts) { return this.createEl("div", opts); }
  createSpan(opts) { return this.createEl("span", opts); }
  addClass(...cls) { for (const c of cls) this.classes.add(c); return this; }
  removeClass(...cls) { for (const c of cls) this.classes.delete(c); return this; }
  toggleClass(c, on) { if (on) this.classes.add(c); else this.classes.delete(c); }
  hasClass(c) { return this.classes.has(c); }
  setText(text) { this.text = String(text ?? ""); }
  setAttr(name, value) {
    this.attrs[name] = String(value);
    if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[key] = String(value);
    }
  }
  setAttrs(attrs) { for (const [k, v] of Object.entries(attrs)) this.setAttr(k, v); }
  removeAttribute(name) { delete this.attrs[name]; }
  setCssProps(props) { Object.assign(this.style, props); }
  empty() { this.children = []; this.text = ""; }
  remove() {
    this.isConnected = false;
    if (this.parent) {
      this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    }
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((f) => f !== fn));
  }
  dispatch(type, event = {}) {
    const ev = { stopPropagation() {}, preventDefault() {}, target: this, ...event };
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev);
  }
  querySelectorAll(selector) {
    const cls = selector.startsWith(".") ? selector.slice(1) : null;
    const attr = selector.startsWith("[") && selector.endsWith("]") ? selector.slice(1, -1) : null;
    const out = [];
    const walk = (el) => {
      for (const child of el.children) {
        if ((cls && child.classes.has(cls)) || (attr && attr in child.attrs) || (!cls && !attr && child.tag === selector)) {
          out.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  closest() { return null; }
  getBoundingClientRect() { return { left: 900, right: 924, top: 200, bottom: 224, width: 24, height: 24 }; }
  focus() {}
}

function makeFakeDocument() {
  const doc = {
    body: null,
    activeElement: null,
    listeners: new Map(),
    defaultView: { innerWidth: 1400, innerHeight: 900 },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch(type, event = {}) {
      for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event);
    },
  };
  doc.body = new FakeElement("body", doc);
  doc.activeElement = doc.body;
  return doc;
}

function stubBlobUrls(ctx) {
  const created = [];
  const revoked = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = (blob) => {
    const url = `blob:feuillets-test/${++seq}`;
    created.push({ url, blob });
    return url;
  };
  URL.revokeObjectURL = (url) => {
    revoked.push(url);
  };
  ctx.after(() => {
    disposeAllExternalPdfResources();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });
  return { created, revoked };
}

test("isHiddenExternalSystemFile hides OS metadata files without touching normal documents", () => {
  assert.equal(isHiddenExternalSystemFile(".DS_Store"), true);
  assert.equal(isHiddenExternalSystemFile(".ds_store"), true);
  assert.equal(isHiddenExternalSystemFile("Thumbs.db"), true);
  assert.equal(isHiddenExternalSystemFile("THUMBS.DB"), true);
  assert.equal(isHiddenExternalSystemFile("desktop.ini"), true);
  assert.equal(isHiddenExternalSystemFile("._Rapport.pdf"), true);
  assert.equal(isHiddenExternalSystemFile("Rapport.pdf"), false);
  assert.equal(isHiddenExternalSystemFile("notes.md"), false);
});

test("isExternalPdfName recognizes PDF files case-insensitively", () => {
  assert.equal(isExternalPdfName("Article.pdf"), true);
  assert.equal(isExternalPdfName("SCAN.PDF"), true);
  assert.equal(isExternalPdfName("notes.md"), false);
  assert.equal(isExternalPdfName("article.pdf.txt"), false);
  assert.equal(isExternalPdfName("dossier"), false);
});

test("ExternalResearch.read hides .DS_Store/Thumbs.db and never calls getFile() during enumeration", async () => {
  let getFileCalls = 0;
  const pdfHandle = {
    kind: "file",
    name: "Cours.pdf",
    getFile: async () => { getFileCalls++; return new Blob(["%PDF-1.7"], { type: "application/pdf" }); },
  };
  const dsStoreHandle = { kind: "file", name: ".DS_Store", getFile: async () => { getFileCalls++; return new Blob(["x"]); } };
  const thumbsHandle = { kind: "file", name: "Thumbs.db", getFile: async () => { getFileCalls++; return new Blob(["x"]); } };
  const appleDoubleHandle = { kind: "file", name: "._Cours.pdf", getFile: async () => { getFileCalls++; return new Blob(["x"]); } };
  const dirHandle = {
    kind: "directory",
    name: "Archives",
    queryPermission: async () => "granted",
    requestPermission: async () => "granted",
    async *values() {
      yield dsStoreHandle;
      yield thumbsHandle;
      yield appleDoubleHandle;
      yield pdfHandle;
    },
    getFileHandle: async (name) => {
      if (name === "Cours.pdf") return pdfHandle;
      throw new globalThis.DOMException("Missing", "NotFoundError");
    },
  };
  const root = { id: "r1", path: "/Users/Test/Archives", handle: dirHandle };
  const service = new ExternalResearch({}, "Coffre");
  const read = await service.read(root, { rootId: "r1", rootName: "Archives", kind: "directory", parts: [] });
  assert.equal(read.state, "ready");
  assert.deepEqual(read.entries?.map((e) => e.parts[0]), ["Cours.pdf"]);
  assert.equal(getFileCalls, 0, "Enumeration must never read PDF file bytes");

  const resolved = await service.resolveFileHandle(root, { rootId: "r1", rootName: "Archives", kind: "file", parts: ["Cours.pdf"] });
  assert.equal(resolved.state, "ready");
  assert.equal(resolved.handle, pdfHandle);
  assert.equal(getFileCalls, 0, "Resolving handle alone does not read bytes until explicit Blob creation");
  service.dispose();
});

test("ExternalResearch.resolveFileHandle requests access on explicit user action and reports denied/permission cleanly", async () => {
  let permissionState = "prompt";
  let requestCalls = 0;
  const fileHandle = {
    kind: "file",
    name: "Source.pdf",
    queryPermission: async () => permissionState,
    requestPermission: async () => { requestCalls++; permissionState = "granted"; return "granted"; },
  };
  const root = { id: "f1", path: "/Users/Test/Source.pdf", handle: fileHandle };
  const service = new ExternalResearch({}, "Coffre");
  const ref = { rootId: "f1", rootName: "Source.pdf", kind: "file", parts: [] };

  const withoutRequest = await service.resolveFileHandle(root, ref, false);
  assert.equal(withoutRequest.state, "permission");
  assert.equal(requestCalls, 0);

  const withRequest = await service.resolveFileHandle(root, ref, true);
  assert.equal(withRequest.state, "ready");
  assert.equal(requestCalls, 1);

  permissionState = "denied";
  const denied = await service.resolveFileHandle(root, ref, true);
  assert.equal(denied.state, "denied");
  service.dispose();
});

test("createExternalPdfBlobUrl creates an application/pdf Blob URL and rejects empty PDFs", async (ctx) => {
  const { created } = stubBlobUrls(ctx);
  const res = await createExternalPdfBlobUrl({
    getFile: async () => new Blob(["%PDF-1.7 test"], { type: "" }),
  });
  assert.equal(res.url, "blob:feuillets-test/1");
  assert.equal(res.size, 13);
  assert.equal(created[0].blob.type, "application/pdf");

  await assert.rejects(
    () => createExternalPdfBlobUrl({ getFile: async () => new Blob([]) }),
    /EMPTY_PDF/,
  );
});

test("ExternalPdfSurface mounts <embed type=application/pdf>, revokes on dispose, and revokes stale in-flight loads", async (ctx) => {
  const { revoked } = stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const container = new FakeElement("div", doc);
  const surface = new ExternalPdfSurface(container);

  let releaseFirst;
  const firstPending = new Promise((resolve) => { releaseFirst = resolve; });
  const firstMount = surface.mount("premier.pdf", () => firstPending);

  // Switch rapidly to a second document before the first finishes loading.
  await surface.mount("second.pdf", async () => ({ status: "ready", url: "blob:feuillets-test/second", size: 42 }));
  releaseFirst({ status: "ready", url: "blob:feuillets-test/first", size: 20 });
  await firstMount;

  assert.deepEqual(revoked, ["blob:feuillets-test/first"], "Stale in-flight Blob URL must be revoked immediately");
  const embeds = container.querySelectorAll("embed");
  assert.equal(embeds.length, 1);
  assert.equal(embeds[0].attrs.type, "application/pdf");
  assert.equal(embeds[0].attrs.src, "blob:feuillets-test/second");
  assert.equal(embeds[0].attrs.title, "second.pdf");

  surface.dispose();
  assert.deepEqual(revoked, ["blob:feuillets-test/first", "blob:feuillets-test/second"]);
  assert.equal(container.children.length, 0);
});

test("toggleExternalPdfPreview opens floating popover, toggles/closes on Escape, and revokes Blob URLs", async (ctx) => {
  const { revoked } = stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const anchorA = doc.body.createEl("button");
  const anchorB = doc.body.createEl("button");

  const flush = () => new Promise((r) => setTimeout(r, 0));
  const pop1 = toggleExternalPdfPreview(anchorA, "k1", "A.pdf", async () => ({ status: "ready", url: "blob:feuillets-test/a", size: 10 }));
  assert.ok(pop1);
  await flush();
  assert.equal(doc.body.querySelectorAll(".feuillets-external-pdf-popover").length, 1);

  // Opening a second preview closes and revokes the first.
  const pop2 = toggleExternalPdfPreview(anchorB, "k2", "B.pdf", async () => ({ status: "ready", url: "blob:feuillets-test/b", size: 20 }));
  assert.ok(pop2);
  await flush();
  assert.deepEqual(revoked, ["blob:feuillets-test/a"]);
  assert.equal(doc.body.querySelectorAll(".feuillets-external-pdf-popover").length, 1);

  // Pressing Escape closes the active preview and revokes its Blob URL.
  doc.dispatch("keydown", { key: "Escape" });
  assert.deepEqual(revoked, ["blob:feuillets-test/a", "blob:feuillets-test/b"]);
  assert.equal(doc.body.querySelectorAll(".feuillets-external-pdf-popover").length, 0);

  // Toggling the same anchor twice opens then closes cleanly.
  toggleExternalPdfPreview(anchorA, "k1", "A.pdf", async () => ({ status: "ready", url: "blob:feuillets-test/a2", size: 10 }));
  await flush();
  const toggledOff = toggleExternalPdfPreview(anchorA, "k1", "A.pdf", async () => ({ status: "ready", url: "blob:feuillets-test/never", size: 10 }));
  assert.equal(toggledOff, null);
  assert.deepEqual(revoked, ["blob:feuillets-test/a", "blob:feuillets-test/b", "blob:feuillets-test/a2"]);
  closeExternalPdfPreview();
});

test("openExternalPdfSideBySide opens an adjacent vertical split view with real PDF title and cleans up on close/unload", async (ctx) => {
  const { revoked } = stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  let splitArgs = null;
  let viewStateSet = null;
  let detached = false;
  const leaf = {
    view: null,
    detach() { detached = true; },
    async setViewState(vs) {
      viewStateSet = vs;
      const view = new ExternalPdfView(leaf);
      view.contentEl = new FakeElement("div", doc);
      await view.setState(vs.state, {});
      leaf.view = view;
    },
  };
  const app = {
    workspace: {
      getLeaf(type, direction) {
        splitArgs = [type, direction];
        return leaf;
      },
    },
  };

  const view = await openExternalPdfSideBySide(app, "Chapitre 1.pdf", async () => ({
    status: "ready",
    url: "blob:feuillets-test/split",
    size: 100,
  }));
  assert.deepEqual(splitArgs, ["split", "vertical"]);
  assert.equal(viewStateSet.type, VIEW_EXTERNAL_PDF);
  assert.equal(view.getViewType(), VIEW_EXTERNAL_PDF);
  assert.equal(view.getDisplayText(), "Chapitre 1.pdf");
  assert.equal(detached, false);
  assert.equal(view.contentEl.querySelectorAll("embed").length, 1);

  // disposeAllExternalPdfResources revokes active Blob URLs (e.g. plugin onunload).
  disposeAllExternalPdfResources();
  assert.deepEqual(revoked, ["blob:feuillets-test/split"]);
  assert.equal(detached, false, "Plugin unload must not detach leaves");
});

test("ExternalResearchPanel renders eye button and side-by-side menu action for external PDFs only", async (ctx) => {
  stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const project = new TFolder("Projet");
  const root = {
    id: "r1",
    path: "/Users/Test/Docs",
    handle: { kind: "directory", name: "Docs", queryPermission: async () => "granted" },
  };
  const pdfRef = { rootId: "r1", rootName: "Docs", kind: "file", parts: ["Livre.pdf"] };
  const docxRef = { rootId: "r1", rootName: "Docs", kind: "file", parts: ["Notes.docx"] };
  const settings = {
    collapsed: {},
    researchSearch: "",
    projectMeta: {
      Projet: {
        externalResearch: { Projet: [pdfRef, docxRef] },
      },
    },
  };
  const service = {
    listRoots: async () => [root],
    documentState: async () => "ready",
    resolveFileHandle: async () => ({
      state: "ready",
      handle: { getFile: async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }) },
    }),
  };
  const menuItemsByRow = [];
  const origShowAtPosition = Menu.prototype.showAtPosition;
  Menu.prototype.showAtPosition = function () {
    menuItemsByRow.push(this.items.map((item) => item.title));
  };
  ctx.after(() => { Menu.prototype.showAtPosition = origShowAtPosition; });

  const panel = new ExternalResearchPanel({
    app: { vault: { getAbstractFileByPath: () => null }, workspace: { getActiveFile: () => null } },
    settings,
    getReferenceCitationTarget: () => null,
  }, service);
  const body = new FakeElement("div", doc);
  await new Promise((resolve) => panel.mount(body, { project, target: project }, () => true, resolve));

  const rows = body.querySelectorAll(".feuillets-external-document");
  assert.equal(rows.length, 2);
  const pdfEyes = rows[0].querySelectorAll(".feuillets-research-item-eye");
  const docxEyes = rows[1].querySelectorAll(".feuillets-research-item-eye");
  assert.equal(pdfEyes.length, 1, "External PDF row must have the eye preview button");
  assert.equal(docxEyes.length, 0, "Non-PDF external row must not have the eye preview button");

  // Open context menu for both rows and verify "Ouvrir côte à côte" and "Ouvrir avec sa fiche de lecture" are PDF-only.
  rows[0].querySelectorAll(".feuillets-research-item-menu-btn")[0].dispatch("click");
  rows[1].querySelectorAll(".feuillets-research-item-menu-btn")[0].dispatch("click");
  assert.equal(menuItemsByRow[0].some((title) => /côte à côte|side by side/i.test(title)), true);
  assert.equal(menuItemsByRow[1].some((title) => /côte à côte|side by side/i.test(title)), false);
  assert.equal(menuItemsByRow[0].some((title) => /fiche de lecture|reading sheet/i.test(title)), true);
  assert.equal(menuItemsByRow[1].some((title) => /fiche de lecture|reading sheet/i.test(title)), false);
});

function readingIdbFixture() {
  const stores = { roots: new Map(), readingPositions: new Map() };
  const storage = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          objectStoreNames: { contains: () => true },
          close() {},
          transaction(storeName) {
            const map = stores[storeName] ?? stores.roots;
            const tx = {
              objectStore() {
                return {
                  get(key) {
                    const result = map.get(JSON.stringify(key));
                    queueMicrotask(() => tx.oncomplete());
                    return { result };
                  },
                  put(value, key) {
                    map.set(JSON.stringify(key), value);
                    queueMicrotask(() => tx.oncomplete());
                    return { result: key };
                  },
                  delete(key) {
                    map.delete(JSON.stringify(key));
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
  return { storage, stores };
}

test("validExternalPdfPage accepts positive integers only and reading positions persist per document across restarts", async () => {
  assert.equal(validExternalPdfPage(1), 1);
  assert.equal(validExternalPdfPage("42"), 42);
  assert.equal(validExternalPdfPage(0), null);
  assert.equal(validExternalPdfPage(-3), null);
  assert.equal(validExternalPdfPage("3.5"), null);
  assert.equal(validExternalPdfPage("abc"), null);

  const fixture = readingIdbFixture();
  const firstSession = new ExternalResearch(fixture.storage, "Coffre");
  await firstSession.saveReadingPage("file:///Users/Test/A/Chapitre.pdf", 12, "r1");
  await firstSession.saveReadingPage("file:///Users/Test/B/Chapitre.pdf", 37, "r2");
  firstSession.dispose();

  // Simulated restart with a fresh ExternalResearch instance on the same IndexedDB.
  const secondSession = new ExternalResearch(fixture.storage, "Coffre");
  assert.equal(await secondSession.getReadingPage("file:///Users/Test/A/Chapitre.pdf"), 12);
  assert.equal(await secondSession.getReadingPage("file:///Users/Test/B/Chapitre.pdf"), 37);
  assert.equal(await secondSession.getReadingPage("file:///Users/Test/C/Chapitre.pdf"), null);
  secondSession.dispose();
});

test("ExternalPdfSurface automatically restores saved reading page via #page=N", async (ctx) => {
  stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const container = new FakeElement("div", doc);
  const surface = new ExternalPdfSurface(container);
  await surface.mount(
    "Eco.pdf",
    async () => ({ status: "ready", url: "blob:feuillets-test/eco", size: 256 }),
    { getPage: async () => 14, savePage: async (p) => p },
  );
  const embeds = container.querySelectorAll("embed");
  assert.equal(embeds.length, 1);
  assert.equal(embeds[0].attrs.src, "blob:feuillets-test/eco#page=14");
  assert.equal(surface.getSavedPage(), 14);
  surface.dispose();
});

test("openExternalPdfActiveReading opens PDF left + Source sheet right, focuses Source sheet, and reuses existing panes", async (ctx) => {
  stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const sheet = new TFile("Projet/Recherche/Sources/Eco.md");
  const makeLeaf = (initialView = null) => {
    const leaf = {
      view: initialView,
      openedFile: null,
      openState: null,
      detached: false,
      detach() { this.detached = true; },
      async setViewState(vs) {
        if (vs.type === VIEW_EXTERNAL_PDF) {
          const view = new ExternalPdfView(leaf);
          view.contentEl = new FakeElement("div", doc);
          await view.setState(vs.state, {});
          leaf.view = view;
        }
      },
      async openFile(file, state) {
        leaf.openedFile = file;
        leaf.openState = state;
        const mv = new MarkdownView(leaf);
        mv.file = file;
        mv.editor = { focused: false, focus() { this.focused = true; } };
        leaf.view = mv;
      },
    };
    return leaf;
  };

  // Case 1: Neither pane open -> opens PDF in new tab (preserving unrelated active editor) and splits right for sheet.
  const leaves = [];
  const splits = [];
  let activeLeaf = null;
  const app = {
    workspace: {
      getLeavesOfType(type) {
        if (type === VIEW_EXTERNAL_PDF) return leaves.filter((l) => l.view instanceof ExternalPdfView);
        if (type === "markdown") return leaves.filter((l) => l.view instanceof MarkdownView);
        return [];
      },
      getLeaf() {
        const l = makeLeaf();
        leaves.push(l);
        return l;
      },
      createLeafBySplit(base, direction, before) {
        splits.push({ base, direction, before });
        const l = makeLeaf();
        leaves.push(l);
        return l;
      },
      setActiveLeaf(l) { activeLeaf = l; },
    },
  };

  const res1 = await openExternalPdfActiveReading(app, {
    name: "Eco.pdf",
    documentKey: "file:///Users/Test/Eco.pdf",
    load: async () => ({ status: "ready", url: "blob:feuillets-test/eco-1", size: 50 }),
    readingMemory: { getPage: async () => 7, savePage: async (p) => p },
    sheet,
  });
  assert.equal(splits.length, 1);
  assert.equal(splits[0].direction, "vertical");
  assert.equal(splits[0].before, false, "Sheet must open to the right of PDF");
  assert.equal(activeLeaf, res1.sheetLeaf);
  assert.equal(res1.sheetLeaf.view.editor.focused, true);
  assert.equal(res1.pdfLeaf.view.contentEl.querySelectorAll("embed")[0].attrs.src, "blob:feuillets-test/eco-1#page=7");

  // Case 2: Both panes already open -> reuses both without creating any new split.
  const res2 = await openExternalPdfActiveReading(app, {
    name: "Eco.pdf",
    documentKey: "file:///Users/Test/Eco.pdf",
    load: async () => ({ status: "ready", url: "blob:feuillets-test/unused", size: 50 }),
    sheet,
  });
  assert.equal(splits.length, 1, "Must reuse existing PDF and Source sheet panes");
  assert.equal(res2.pdfLeaf, res1.pdfLeaf);
  assert.equal(res2.sheetLeaf, res1.sheetLeaf);
  assert.equal(activeLeaf, res1.sheetLeaf);

  // Case 3: Only Source sheet is open -> splits to the LEFT (before = true) for PDF, keeps focus in Source sheet.
  leaves.splice(leaves.indexOf(res1.pdfLeaf), 1);
  const res3 = await openExternalPdfActiveReading(app, {
    name: "Eco.pdf",
    documentKey: "file:///Users/Test/Eco.pdf",
    load: async () => ({ status: "ready", url: "blob:feuillets-test/eco-3", size: 50 }),
    sheet,
  });
  assert.equal(splits.length, 2);
  assert.equal(splits[1].base, res1.sheetLeaf);
  assert.equal(splits[1].before, true, "PDF must open to the left of existing Source sheet");
  assert.equal(res3.sheetLeaf, res1.sheetLeaf);
  assert.equal(activeLeaf, res1.sheetLeaf);
});

test("ExternalResearchPanel Active Reading handles 0, 1, and multiple associated Source sheets", async (ctx) => {
  stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const project = new TFolder("Projet");
  const sourcesFolder = new TFolder("Projet/_Feuillets/Recherche/Sources");
  const sheetA = new TFile("Projet/_Feuillets/Recherche/Sources/Eco A.md");
  const sheetB = new TFile("Projet/_Feuillets/Recherche/Sources/Eco B.md");
  const url = "file:///Users/Test/Docs/Eco.pdf";

  const root = {
    id: "r1",
    path: "/Users/Test/Docs",
    handle: { kind: "directory", name: "Docs", queryPermission: async () => "granted" },
  };
  const pdfRef = { rootId: "r1", rootName: "Docs", kind: "file", parts: ["Eco.pdf"] };
  const settings = {
    collapsed: {},
    researchSearch: "",
    projectMeta: {
      Projet: { externalResearch: { Projet: [pdfRef] } },
    },
  };
  const service = {
    listRoots: async () => [root],
    documentState: async () => "ready",
    getReadingPage: async () => null,
    saveReadingPage: async (k, p) => p,
    resolveFileHandle: async () => ({
      state: "ready",
      handle: { getFile: async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }) },
    }),
  };

  let openedConfirm = 0;
  let openedFuzzy = 0;
  const origModalOpen = Modal.prototype.open;
  const origFuzzyOpen = FuzzySuggestModal.prototype.open;
  Modal.prototype.open = function () { openedConfirm++; };
  FuzzySuggestModal.prototype.open = function () { openedFuzzy++; };
  ctx.after(() => {
    Modal.prototype.open = origModalOpen;
    FuzzySuggestModal.prototype.open = origFuzzyOpen;
  });

  const makePanel = (children) => {
    sourcesFolder.children = children;
    const byPath = new Map([
      [project.path, project],
      ["Projet/_Feuillets/Recherche", new TFolder("Projet/_Feuillets/Recherche")],
      [sourcesFolder.path, sourcesFolder],
    ]);
    byPath.get("Projet/_Feuillets/Recherche").children = [sourcesFolder];
    const app = {
      vault: { getAbstractFileByPath: (p) => byPath.get(p) ?? null },
      metadataCache: { getFileCache: () => ({ frontmatter: { external_documents: [url] } }) },
      workspace: {
        getActiveFile: () => null,
        getLeavesOfType: () => [],
        getLeaf: () => ({ view: null, detach() {}, async setViewState() {}, async openFile() {} }),
        createLeafBySplit: () => ({ view: null, detach() {}, async setViewState() {}, async openFile() {} }),
        setActiveLeaf() {},
      },
    };
    return new ExternalResearchPanel({
      app,
      settings,
      titleFor: (f) => f.basename,
      getReferenceCitationTarget: () => null,
    }, service);
  };

  let lastMenuItems = [];
  const origShowAtPosition = Menu.prototype.showAtPosition;
  const origAddItem = Menu.prototype.addItem;
  Menu.prototype.addItem = function (cb) {
    return origAddItem.call(this, (item) => {
      if (typeof item.setIsLabel !== "function") item.setIsLabel = () => item;
      cb(item);
    });
  };
  Menu.prototype.showAtPosition = function () { lastMenuItems = this.items; };
  ctx.after(() => {
    Menu.prototype.showAtPosition = origShowAtPosition;
    Menu.prototype.addItem = origAddItem;
  });

  const triggerActiveReading = async (children) => {
    const panel = makePanel(children);
    const body = new FakeElement("div", doc);
    await new Promise((resolve) => panel.mount(body, { project, target: project }, () => true, resolve));
    body.querySelectorAll(".feuillets-research-item-menu-btn")[0].dispatch("click");
    const activeItem = lastMenuItems.find((item) => /fiche de lecture|reading sheet/i.test(item.title));
    assert.ok(activeItem, "Active reading menu item must exist");
    activeItem.callback();
    await new Promise((r) => setTimeout(r, 10));
  };

  // Scenario 0 sheets -> proposes ConfirmModal creation with Sources template.
  await triggerActiveReading([]);
  assert.equal(openedConfirm, 1);
  assert.equal(openedFuzzy, 0);

  // Scenario >1 sheets -> opens FuzzySuggestModal picker.
  await triggerActiveReading([sheetA, sheetB]);
  assert.equal(openedFuzzy, 1);
});

test("extractExternalPdfLinkFromUrl and extractExternalPdfLinkAtOffset parse local external PDF links only", () => {
  const fromUrl = extractExternalPdfLinkFromUrl("file:///Users/Test/%C3%89ditions/Livre%201.PDF");
  assert.deepEqual(fromUrl, {
    url: "file:///Users/Test/%C3%89ditions/Livre%201.PDF",
    name: "Livre 1.PDF",
    markdown: "[Livre 1.PDF](file:///Users/Test/%C3%89ditions/Livre%201.PDF)",
  });
  assert.equal(extractExternalPdfLinkFromUrl("file:///Users/Test/Notes.docx"), null);
  assert.equal(extractExternalPdfLinkFromUrl("https://example.test/doc.pdf"), null);

  const line = "Voir [Umberto Eco](file:///Users/Test/Eco.pdf) pour la méthode.";
  const inside = extractExternalPdfLinkAtOffset(line, 12);
  assert.equal(inside?.name, "Eco.pdf");
  assert.equal(inside?.url, "file:///Users/Test/Eco.pdf");
  assert.equal(extractExternalPdfLinkAtOffset(line, 2), null);
  assert.equal(extractExternalPdfLinkAtOffset(line, line.length - 1), null);
  assert.equal(extractExternalPdfLinkAtOffset("Lien [Doc](file:///Users/Test/Doc.docx)", 10), null);
});

test("addExternalPdfLinkMenuItems adds the 4 actions without duplicating, preserves native menu, and opens PDF left of Source sheet at saved page", async (ctx) => {
  const { revoked } = stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const sheet = new TFile("Projet/_Feuillets/Recherche/Sources/Eco.md");
  const sheetLeaf = {
    view: new MarkdownView(),
    detached: false,
    detach() { this.detached = true; },
  };
  sheetLeaf.view.file = sheet;
  sheetLeaf.view.editor = { focused: false, focus() { this.focused = true; } };

  const leaves = [sheetLeaf];
  const splits = [];
  let activeLeaf = null;
  const app = {
    workspace: {
      getLeavesOfType(type) {
        if (type === VIEW_EXTERNAL_PDF) return leaves.filter((l) => l.view instanceof ExternalPdfView);
        if (type === "markdown") return leaves.filter((l) => l.view instanceof MarkdownView);
        return [];
      },
      createLeafBySplit(base, direction, before) {
        splits.push({ base, direction, before });
        const leaf = {
          view: null,
          detached: false,
          detach() { this.detached = true; },
          async setViewState(vs) {
            const view = new ExternalPdfView(leaf);
            view.contentEl = new FakeElement("div", doc);
            await view.setState(vs.state, {});
            leaf.view = view;
          },
        };
        leaves.push(leaf);
        return leaf;
      },
      setActiveLeaf(l) { activeLeaf = l; },
    },
  };

  let requestedAccess = false;
  const service = {
    matchPath: async () => ({ rootId: "r1", rootName: "Docs", kind: "file", parts: ["Eco.pdf"] }),
    getRoot: async () => ({ id: "r1", path: "/Users/Test/Docs", handle: { kind: "directory", name: "Docs" } }),
    resolveFileHandle: async (_root, _ref, req) => {
      requestedAccess = !!req;
      return {
        state: "ready",
        handle: { getFile: async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }) },
      };
    },
    getReadingPage: async () => 19,
    saveReadingPage: async (_k, p) => p,
  };

  const link = extractExternalPdfLinkFromUrl("file:///Users/Test/Docs/Eco.pdf");
  const menu = new Menu();
  // Simulate an existing native Obsidian menu item.
  menu.addItem((item) => item.setTitle("Native item").onClick(() => {}));

  const addedFirst = addExternalPdfLinkMenuItems(menu, app, service, link, {
    sheet,
    sheetLeaf,
    anchorEl: doc.body,
    anchorPoint: { x: 400, y: 300 },
  });
  const addedSecond = addExternalPdfLinkMenuItems(menu, app, service, link, { sheet, sheetLeaf });
  assert.equal(addedFirst, true);
  assert.equal(addedSecond, false, "Must never duplicate items on the same Menu instance");

  const titles = menu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.equal(titles[0], "Native item", "Native menu items must be preserved");
  assert.equal(titles.length, 5);

  // Trigger "Ouvrir côte à côte" -> PDF opens on the LEFT of sheetLeaf at page 19, focus stays on sheetLeaf.
  const splitItem = menu.items.find((i) => /côte à côte|side by side/i.test(i.title));
  splitItem.callback();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(requestedAccess, true, "Must pass requestAccess=true for permission recovery");
  assert.equal(splits.length, 1);
  assert.equal(splits[0].base, sheetLeaf);
  assert.equal(splits[0].before, true, "PDF must open on the left of the current Source sheet");
  assert.equal(activeLeaf, sheetLeaf);
  assert.equal(sheetLeaf.view.editor.focused, true);
  const pdfLeaf = leaves.find((l) => l.view instanceof ExternalPdfView);
  assert.equal(pdfLeaf.view.contentEl.querySelectorAll("embed")[0].attrs.src, "blob:feuillets-test/1#page=19");

  // Trigger "Ouvrir côte à côte" a second time -> reuses existing PDF leaf without creating another split.
  splitItem.callback();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(splits.length, 1);

  // Trigger "Aperçu" -> opens floating preview at page 19, closes on click inside anchorEl (Source sheet), and revokes Blob URL.
  const previewItem = menu.items.find((i) => /aperçu|preview/i.test(i.title));
  previewItem.callback();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(doc.body.querySelectorAll(".feuillets-external-pdf-popover").length, 1);
  const outsideClickTarget = doc.body.createDiv();
  doc.dispatch("mousedown", { target: outsideClickTarget });
  assert.equal(doc.body.querySelectorAll(".feuillets-external-pdf-popover").length, 0, "Clicking inside Source sheet must close context-menu preview");
  assert.equal(revoked.includes("blob:feuillets-test/2"), true);
});

test("openExternalPdfActiveReading reloads a restored empty ExternalPdfView tab and supports angle-bracket/special-char links", async (ctx) => {
  stubBlobUrls(ctx);
  const doc = makeFakeDocument();
  const sheet = new TFile("Projet/_Feuillets/Recherche/Sources/Spécial.md");
  const specialLine = "Voir [L'été (2025) #1](<file:///Users/Test/L%27%C3%A9t%C3%A9%20%282025%29%20%231.pdf>)";
  const parsed = extractExternalPdfLinkAtOffset(specialLine, 10);
  assert.equal(parsed?.name, "L'été (2025) #1.pdf");
  assert.equal(parsed?.url, "file:///Users/Test/L%27%C3%A9t%C3%A9%20%282025%29%20%231.pdf");

  // Simulate a tab restored after Obsidian restart: same documentKey, no live surface/embed yet.
  const restoredLeaf = { view: null, detach() {} };
  const restoredView = new ExternalPdfView(restoredLeaf);
  restoredView.contentEl = new FakeElement("div", doc);
  await restoredView.setState({ name: "L'été (2025) #1.pdf", documentKey: parsed.url }, {});
  restoredLeaf.view = restoredView;
  assert.equal(restoredView.hasLoadedDocument(), false);

  const sheetLeaf = { view: new MarkdownView(), detach() {} };
  sheetLeaf.view.file = sheet;
  sheetLeaf.view.editor = { focused: false, focus() { this.focused = true; } };

  const app = {
    workspace: {
      getLeavesOfType(type) {
        if (type === VIEW_EXTERNAL_PDF) return [restoredLeaf];
        if (type === "markdown") return [sheetLeaf];
        return [];
      },
      setActiveLeaf() {},
    },
  };

  await openExternalPdfActiveReading(app, {
    name: parsed.name,
    documentKey: parsed.url,
    load: async () => ({ status: "ready", url: "blob:feuillets-test/restored", size: 99 }),
    readingMemory: { getPage: async () => 5, savePage: async (p) => p },
    sheet,
    sheetLeaf,
  });
  assert.equal(restoredView.hasLoadedDocument(), true, "Restored empty tab must reload the PDF when reused");
  assert.equal(restoredView.contentEl.querySelectorAll("embed")[0].attrs.src, "blob:feuillets-test/restored#page=5");
});
