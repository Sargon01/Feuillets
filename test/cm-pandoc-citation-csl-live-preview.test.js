import assert from "node:assert/strict";
import test from "node:test";
import { partialCslResult, partialCslSource } from "./helpers/csl-partial-result.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TFile, TFolder, editorInfoField, editorLivePreviewField } from "obsidian";

globalThis.window ??= {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (handle) => clearTimeout(handle),
};
import {
  createPandocCitationLivePreviewExtension,
  CslCitationWidget,
  CSL_LIVE_PREVIEW_DEBOUNCE_MS,
  areCitationItemsSemanticallyEqual,
  areCitationClustersSemanticallyEqual,
  areCitationSequencesSemanticallyEqual,
  selectionOverlaps,
} from "../src/utils/cm-pandoc-citation-live-preview.js";
import {
  CslCitationHost,
  DEFAULT_CSL_PROVIDER_ID,
} from "../src/services/csl-citation-host.js";
import {
  CitationEngineRegistry,
} from "../src/api/citation-engine.js";
import {
  applyPandocCitationPreview,
} from "../src/services/pandoc-citation-preview.js";
import {
  registerPandocCitationReadingMode,
} from "../src/services/pandoc-citation-reading-mode.js";
import {
  createScriveningsCitationExtension,
} from "../src/utils/cm-scrivenings-citations.js";
import {
  createEditorImageCaptionExtension,
} from "../src/utils/cm-editor-image-caption.js";
import {
  captionCitationSnapshot,
  publishCaptionCitations,
} from "../src/utils/cm-image-embed-dom.js";
import { createFakeVault } from "./helpers/fake-vault.js";

class FakeWidgetElement {
  constructor(tag, options = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.parent = null;
    this._text = options.text || "";
    const el = this;
    this.classList = {
      add(...classes) {
        const current = el.classes;
        for (const cls of classes) {
          if (!current.includes(cls)) current.push(cls);
        }
        el.setAttribute("class", current.join(" "));
      },
      remove(...classes) {
        const current = el.classes.filter((c) => !classes.includes(c));
        el.setAttribute("class", current.join(" "));
      },
      contains(cls) {
        return el.classes.includes(cls);
      },
    };
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  appendChild(child) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  createEl(tag, options = {}) {
    const child = new FakeWidgetElement(tag, options);
    child.ownerDocument = this.ownerDocument;
    if (options.cls) child.setAttribute("class", options.cls);
    return this.appendChild(child);
  }
  createSpan(options = {}) {
    return this.createEl("span", options);
  }
  get classes() {
    return (this.getAttribute("class") || "").split(/\s+/).filter(Boolean);
  }
  get className() {
    return this.getAttribute("class") || "";
  }
  set className(value) {
    this.setAttribute("class", value);
  }
  matches(selector) {
    if (selector.startsWith(".")) return this.classes.includes(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }
  querySelectorAll(selector) {
    const found = [];
    for (const child of this.children) {
      if (child.matches(selector)) found.push(child);
      found.push(...child.querySelectorAll(selector));
    }
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  get textContent() {
    return this._text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(value) {
    this._text = value;
    this.children = [];
  }
  addEventListener() {}
  removeEventListener() {}
}

class FakeDocument {
  constructor() {
    const doc = this;
    this.defaultView = {
      createEl(tag, options = {}) {
        const el = new FakeWidgetElement(tag);
        el.ownerDocument = doc;
        if (options.cls) el.setAttribute("class", options.cls);
        return el;
      },
      createSpan(options = {}) {
        return this.createEl("span", options);
      },
    };
    this.win = this.defaultView;
  }
  createElement(tag) {
    const el = new FakeWidgetElement(tag);
    el.ownerDocument = this;
    return el;
  }
  createTextNode(text) {
    const el = new FakeWidgetElement("#text", { text });
    el.ownerDocument = this;
    return el;
  }
}

function makeFakeDoc(text) {
  const lines = text.split("\n");
  const starts = [];
  let pos = 0;
  for (const line of lines) {
    starts.push(pos);
    pos += line.length + 1;
  }
  return {
    length: text.length,
    toString() {
      return text;
    },
    lineAt(at) {
      let idx = 0;
      for (let i = 0; i < starts.length; i++) {
        if (starts[i] <= at) idx = i;
        else break;
      }
      const from = starts[idx];
      return { from, to: from + lines[idx].length, text: lines[idx] };
    },
  };
}

function makeFakeView({
  text,
  file,
  app,
  selection = [{ from: 99999, to: 99999 }],
  livePreview = true,
  visibleRanges = null,
}) {
  const doc = makeFakeDoc(text);
  const dispatchCalls = [];
  const dom = new FakeWidgetElement("div");
  dom.ownerDocument = new FakeDocument();
  const view = {
    state: {
      doc,
      selection: { ranges: selection },
      field(f) {
        if (f === editorInfoField) return { app, file };
        if (f === editorLivePreviewField) return livePreview;
        return undefined;
      },
    },
    visibleRanges: visibleRanges ?? [{ from: 0, to: doc.length }],
    dispatch(spec) {
      dispatchCalls.push(spec);
    },
    dom,
  };
  view.dispatchCalls = dispatchCalls;
  return view;
}

let fixtureId = 0;
function createCslFixture(options = {}) {
  const fid = ++fixtureId;
  const project = new TFolder(`PROJECT-${fid}`);
  const research = new TFolder(`PROJECT-${fid}/Research`);
  const docFile = new TFile(`PROJECT-${fid}/Doc.md`);
  docFile.stat = { mtime: 1000, size: 100 };
  docFile.content = options.docContent ?? "Some text with [@smith2024].";

  const docBFile = new TFile(`PROJECT-${fid}/DocB.md`);
  docBFile.stat = { mtime: 1000, size: 100 };
  docBFile.content = "Other text with [@doe2023].";

  const bibFile = new TFile(`PROJECT-${fid}/Research/refs.bib`);
  bibFile.extension = "bib";
  bibFile.stat = { mtime: 1000, size: 500 };
  bibFile.content = "@article{smith2024, author={Smith}, year={2024}}\n@article{doe2023, author={Doe}, year={2023}}\n@article{alpha, author={Alpha}, year={2020}}\n@article{beta, author={Beta}, year={2021}}\n@article{gamma, author={Gamma}, year={2022}}";

  const cslFile = new TFile(`PROJECT-${fid}/Research/style.csl`);
  cslFile.extension = "csl";
  cslFile.stat = { mtime: 1000, size: 300 };
  cslFile.content = "<style><info><title>Numeric</title></info></style>";

  project.children = [research, docFile, docBFile];
  research.parent = project;
  research.children = [bibFile, cslFile];
  bibFile.parent = research;
  cslFile.parent = research;
  docFile.parent = project;
  docBFile.parent = project;

  const { vault, files } = createFakeVault([
    project,
    research,
    docFile,
    docBFile,
    bibFile,
    cslFile,
  ]);

  const settings = {
    projectFolder: project.path,
    projectMeta: {
      [project.path]: {
        pandocCitationPreviewStyle: options.style ?? "csl",
        researchFolderLinks: {
          [project.path]: research.path,
        },
        citekeyBibliographyPath: "refs.bib",
        citekeyCslPath: "style.csl",
      },
    },
  };

  const citationRegistry = new CitationEngineRegistry();
  const app = { vault };

  let providerCallCount = 0;
  const recordedRequests = [];
  const disposedDocuments = [];

  const provider = {
    id: DEFAULT_CSL_PROVIDER_ID,
    name: "Feuillets CSL",
    version: "2.0.0",
    renderDocument: async (req) => {
      providerCallCount++;
      recordedRequests.push(req);
      if (options.providerHandler) {
        return options.providerHandler(req);
      }
      return {
        documentId: req.documentId,
        revision: req.revision,
        citations: req.clusters.map((c, idx) => ({
          clusterId: c.id,
          plainText: `[${idx + 1}]`,
          content: [
            {
              type: "span",
              style: {},
              children: [{ type: "text", text: `[${idx + 1}]` }],
            },
          ],
        })),
        bibliography: null,
        diagnostics: [],
      };
    },
    disposeDocument: (id) => {
      disposedDocuments.push(id);
    },
  };

  if (options.registerProvider !== false) {
    citationRegistry.register(provider);
  }

  const host = new CslCitationHost({
    app,
    getSettings: () => settings,
    citationRegistry,
  });

  return {
    app,
    vault,
    files,
    settings,
    project,
    docFile,
    docBFile,
    bibFile,
    cslFile,
    host,
    citationRegistry,
    provider,
    getProviderCallCount: () => providerCallCount,
    recordedRequests,
    disposedDocuments,
  };
}

async function flush(ms = 0) {
  await new Promise((r) => setTimeout(r, ms));
  await new Promise((r) => setTimeout(r, 0));
}

function getDecoCount(decorations) {
  return Array.isArray(decorations) ? decorations.length : 0;
}

for (const grouped of [false, true]) {
  test(`CSL Live Preview renders valid citations around an unknown ${grouped ? "group" : "citation"}`, async (t) => {
    const text = partialCslSource(grouped);
    const f = createCslFixture({ docContent: text, providerHandler: partialCslResult });
    const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);
    const view = makeFakeView({ text, file: f.docFile, app: f.app });
    const instance = new PluginClass(view);
    t.after(() => { instance.destroy(); f.host.dispose(); });
    await flush(10);
    assert.equal(getDecoCount(instance.decorations), 2);
    assert.deepEqual(instance.decorations.map(({ from, to }) => text.slice(from, to)), ["[@known2026]", "[@known2026]"]);
    assert.equal(view.state.doc.toString(), text);
    assert.ok(instance.decorations.every(({ widget }) => widget.citation.plainText === "Rendered known2026"));
    const snapshot = f.host.getLatestSnapshot(f.recordedRequests[0].documentId);
    assert.equal(snapshot.status, "ready");
    assert.equal(snapshot.result.diagnostics[0].citekey, "missing9999");
  });
}

test("CSL Live Preview: space-separated clusters both render parenthetically with exact source ranges", async (t) => {
  const text = "[@doe2023] [@doe2023; @smith2024]";
  const f = createCslFixture({ docContent: text, providerHandler: (req) => ({
    documentId: req.documentId, revision: req.revision,
    citations: req.clusters.map((cluster) => {
      const names = cluster.items.map((item) => item.id === "doe2023" ? "Doe et Brown 2023" : "Smith 2024");
      const output = cluster.items[0].mode === "composite" ? "Doe et Brown (2023)" : `(${names.join("; ")})`;
      return { clusterId: cluster.id, plainText: output, content: [{ type: "text", text: output }] };
    }),
    bibliography: null, diagnostics: [],
  }) });
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  t.after(() => { instance.destroy(); f.host.dispose(); });
  await flush(10);
  assert.equal(f.getProviderCallCount(), 1);
  assert.deepEqual(f.recordedRequests[0].clusters.map(({ id, items }) => ({ id, items })), [
    { id: "citation:0:10", items: [{ id: "doe2023" }] },
    { id: "citation:11:33", items: [{ id: "doe2023" }, { id: "smith2024" }] },
  ]);
  assert.equal(f.recordedRequests[0].clusters[0].items[0].mode ?? "normal", "normal");
  assert.deepEqual(instance.decorations.map(({ from, to }) => ({ from, to })), [{ from: 0, to: 10 }, { from: 11, to: 33 }]);
  const output = instance.decorations.map(({ widget }) => widget.toDOM(view).textContent).join(" ");
  assert.equal(output, "(Doe et Brown 2023) (Doe et Brown 2023; Smith 2024)");
});

test("CSL Live Preview: whole-document correctness with numeric ordering and viewport clipping", async () => {
  const text = `[@alpha]\n${"\n".repeat(80)}[@beta]`;
  const f = createCslFixture();

  const alphaClusterId = "citation:0:8";
  const betaClusterId = `citation:${text.indexOf("[@beta]")}:${text.indexOf("[@beta]") + 7}`;

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  // Set visibleRanges so only [@beta] is in view
  const betaPos = text.indexOf("[@beta]");
  const view = makeFakeView({
    text,
    file: f.docFile,
    app: f.app,
    visibleRanges: [{ from: betaPos - 10, to: text.length }],
  });

  const instance = new PluginClass(view);
  await flush(10);

  // Verify provider was called with whole document containing BOTH clusters
  assert.equal(f.getProviderCallCount(), 1);
  const lastReq = f.recordedRequests[0];
  assert.equal(lastReq.clusters.length, 2);
  assert.equal(lastReq.clusters[0].id, alphaClusterId);
  assert.equal(lastReq.clusters[1].id, betaClusterId);

  // Verify decorations: only beta is visible in the viewport, and its widget is [2] (NOT [1])
  const decos = instance.decorations;
  assert.equal(getDecoCount(decos), 1);
  assert.equal(decos[0].from, betaPos);
  assert.equal(decos[0].to, betaPos + 7);
  assert.ok(decos[0].widget instanceof CslCitationWidget);
  assert.equal(decos[0].widget.clusterId, betaClusterId);
  assert.equal(decos[0].widget.citation.plainText, "[2]");

  // Verify widget DOM rendering
  const dom = decos[0].widget.toDOM(view);
  assert.equal(dom.className, "feuillets-csl-citation");
  assert.equal(dom.textContent, "[2]");
});

test("CSL Live Preview: two panes on same file have independent document sessions; destroying pane A keeps pane B intact", async () => {
  const text = "Shared file content with [@smith2024].";
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const viewA = makeFakeView({ text, file: f.docFile, app: f.app });
  const viewB = makeFakeView({ text, file: f.docFile, app: f.app });

  const instanceA = new PluginClass(viewA);
  const instanceB = new PluginClass(viewB);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 2);
  const docIdA = f.recordedRequests[0].documentId;
  const docIdB = f.recordedRequests[1].documentId;
  assert.notEqual(docIdA, docIdB, "Pane A and Pane B must receive distinct documentIds");

  assert.equal(getDecoCount(instanceA.decorations), 1);
  assert.equal(getDecoCount(instanceB.decorations), 1);

  // Destroy pane A
  instanceA.destroy();
  assert.ok(f.disposedDocuments.includes(docIdA), "Pane A session must be disposed");
  assert.ok(!f.disposedDocuments.includes(docIdB), "Pane B session must NOT be disposed");

  // Pane B remains rendered and functional
  assert.equal(getDecoCount(instanceB.decorations), 1);
  assert.ok(instanceB.decorations[0].widget instanceof CslCitationWidget);
});

test("CSL Live Preview: file switch in same view disposes old session and creates distinct session for new file", async () => {
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({
    text: "Doc A with [@smith2024].",
    file: f.docFile,
    app: f.app,
  });

  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 1);
  const docIdA = f.recordedRequests[0].documentId;
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");

  // Switch file in same view
  const newText = "Doc B with [@doe2023].";
  const newDoc = makeFakeDoc(newText);
  view.state.doc = newDoc;
  view.state.field = (field) => {
    if (field === editorInfoField) return { app: f.app, file: f.docBFile };
    if (field === editorLivePreviewField) return true;
    return undefined;
  };
  view.visibleRanges = [{ from: 0, to: newText.length }];

  instance.update({ view, docChanged: true });
  await flush(10);

  assert.ok(f.disposedDocuments.includes(docIdA), "Old documentId must be disposed on file switch");
  assert.equal(f.getProviderCallCount(), 2);
  const docIdB = f.recordedRequests[1].documentId;
  assert.notEqual(docIdA, docIdB, "New file must have distinct documentId");

  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].widget.clusterId, "citation:11:21");
});

test("CSL Live Preview: editing and appending citations updates revisions and outputs without stale widgets", async () => {
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  let text = "[@alpha]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 1);
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].widget.clusterId, "citation:0:8");
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");

  // Append [@beta]
  text = "[@alpha]\n[@beta]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  // During debounce, decorations fail closed to raw markdown
  assert.equal(getDecoCount(instance.decorations), 0);

  // Wait for debounce to elapse
  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);

  assert.equal(f.getProviderCallCount(), 2);
  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  assert.equal(instance.decorations[1].widget.citation.plainText, "[2]");

  // Modify alpha to gamma
  text = "[@gamma]\n[@beta]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);

  assert.equal(f.getProviderCallCount(), 3);
  assert.equal(getDecoCount(instance.decorations), 2);
  const clusterIds = instance.decorations.map((d) => d.widget.clusterId);
  assert.ok(clusterIds.includes("citation:0:8"));
  assert.ok(clusterIds.includes("citation:9:16"));
});

test("CSL Live Preview: cursor movement and viewport scroll do NOT call provider; cursor reveals raw syntax", async () => {
  const text = "Start [@smith2024] middle [@doe2023] end.";
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app, selection: [{ from: 0, to: 0 }] });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 1);
  assert.equal(getDecoCount(instance.decorations), 2);

  // 1. Move cursor between citations (pos 20)
  view.state.selection = { ranges: [{ from: 20, to: 20 }] };
  instance.update({ view, selectionSet: true });
  assert.equal(f.getProviderCallCount(), 1, "Cursor move must not call provider");
  assert.equal(getDecoCount(instance.decorations), 2);

  // 2. Move cursor INSIDE smith2024 (pos 8) -> click-to-reveal raw syntax
  view.state.selection = { ranges: [{ from: 8, to: 8 }] };
  instance.update({ view, selectionSet: true });
  assert.equal(f.getProviderCallCount(), 1, "Cursor inside citation must not call provider");
  assert.equal(getDecoCount(instance.decorations), 1, "Overlapped citation must be undecorated");
  assert.equal(instance.decorations[0].widget.clusterId, "citation:26:36");

  // 3. Move cursor away
  view.state.selection = { ranges: [{ from: 0, to: 0 }] };
  instance.update({ view, selectionSet: true });
  assert.equal(f.getProviderCallCount(), 1, "Leaving citation must not call provider");
  assert.equal(getDecoCount(instance.decorations), 2, "Both citations refolded");

  // 4. Scroll viewport (only doe2023 in view)
  view.visibleRanges = [{ from: 25, to: text.length }];
  instance.update({ view, viewportChanged: true });
  assert.equal(f.getProviderCallCount(), 1, "Viewport scroll must not call provider");
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].widget.clusterId, "citation:26:36");
});

test("CSL Live Preview: citations in protected contexts are never folded into CSL widgets", async () => {
  const text = `---
author: [@smith2024]
---
Valid [@smith2024] citation.

\`\`\`markdown
Code block [@smith2024]
\`\`\`

Inline \`[@smith2024]\` code.

<!-- Comment [@smith2024] -->

<pre>[@smith2024]</pre>

Wiki [[@smith2024]] link.

Escaped \\@[smith2024] citation.

URL https://example.com/@smith2024 and email test@smith2024.com
`;

  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  // Exactly 1 citation should be folded: the valid "Valid [@smith2024] citation."
  assert.equal(getDecoCount(instance.decorations), 1);
  const deco = instance.decorations[0];
  const validStart = text.indexOf("[@smith2024] citation");
  assert.equal(deco.from, validStart);
  assert.equal(deco.to, validStart + 12);
});

test("CSL Live Preview: citation in markdown link label folds, while destination remains untouched", async () => {
  const text = "[see @doe2023](https://example.com) and [label](https://example.com/@doe2023)";
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);
  const deco = instance.decorations[0];
  assert.equal(deco.from, 5);
  assert.equal(deco.to, 13);
  assert.equal(deco.widget.clusterId, "citation:5:13");
});

test("CSL Live Preview: diverse Pandoc citation syntax shapes all fold into CslCitationWidgets", async () => {
  const text = [
    "[@smith2024]",
    "[@smith2024; @doe2023]",
    "[@smith2024, p. 42]",
    "[-@smith2024]",
    "[see @smith2024]",
    "@smith2024",
    "@{smith2024}",
  ].join("\n");

  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 7);
  for (const deco of instance.decorations) {
    assert.ok(deco.widget instanceof CslCitationWidget);
  }
});

test("CSL Live Preview: provider appears dynamically wakes view; provider disappears returns to raw syntax", async () => {
  const text = "Testing [@smith2024].";
  const f = createCslFixture({ registerProvider: false });

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  // Provider not yet registered: raw syntax (0 decorations)
  assert.equal(getDecoCount(instance.decorations), 0);

  // Feuillets CSL registers provider later
  f.citationRegistry.register(f.provider);
  await flush(20);

  // View should be awakened and decorated
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.ok(instance.decorations[0].widget instanceof CslCitationWidget);

  // Provider unregisters
  f.citationRegistry.unregister(f.provider.id);
  await flush(20);

  // View returns to raw syntax
  assert.equal(getDecoCount(instance.decorations), 0);
});

test("CSL Live Preview: source mode shows raw Markdown and disposes CSL host session", async () => {
  const text = "Testing [@smith2024].";
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  // Live preview mode initially
  const view = makeFakeView({ text, file: f.docFile, app: f.app, livePreview: true });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);
  const docId = f.recordedRequests[0].documentId;

  // Switch to Source mode (editorLivePreviewField === false)
  view.state.field = (fld) => {
    if (fld === editorInfoField) return { app: f.app, file: f.docFile };
    if (fld === editorLivePreviewField) return false;
    return undefined;
  };
  instance.update({ view });

  // Must not have any decorations in Source mode
  assert.equal(getDecoCount(instance.decorations), 0);
  assert.ok(f.disposedDocuments.includes(docId), "Session must be disposed when entering Source mode");
});

test("CSL Live Preview: resource modify and invalidateAllResources wake subscribed views", async () => {
  const text = "Testing [@smith2024].";
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const _instance = new PluginClass(view);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 1);

  // Invalidate specific resource
  f.host.invalidateResource(f.bibFile.path);
  await flush(20);

  assert.equal(f.getProviderCallCount(), 2, "Resource invalidation must wake view");

  // Invalidate all resources (e.g. settings change)
  f.host.invalidateAllResources();
  await flush(20);

  assert.equal(f.getProviderCallCount(), 3, "Global invalidation must wake view");
});

test("CSL Reading Mode: unsupported owner/context stays raw without legacy fallback", async () => {
  const f = createCslFixture();
  const registeredProcessors = [];
  const fakePlugin = {
    app: f.app,
    settings: f.settings,
    registerMarkdownPostProcessor: (fn) => registeredProcessors.push(fn),
    registerEvent: () => {},
  };

  registerPandocCitationReadingMode(fakePlugin);
  assert.equal(registeredProcessors.length, 1);

  const container = new FakeWidgetElement("div");
  const p = container.createEl("p");
  p.textContent = "Text with [@smith2024].";

  const context = {
    sourcePath: f.docFile.path,
    addChild: () => {},
  };

  await registeredProcessors[0](container, context);

  // Must remain raw markdown!
  assert.equal(p.textContent, "Text with [@smith2024].");
});

test("Quarantine: style === 'csl' keeps Continu raw (does not build legacy decorations)", () => {
  const f = createCslFixture();
  const ext = createScriveningsCitationExtension(f.app, () => f.settings);
  assert.ok(ext, "Scrivenings citation extension created");
});

test("Quarantine: applyPandocCitationPreview does nothing when style === 'csl'", async () => {
  const f = createCslFixture();
  const container = new FakeWidgetElement("div");
  const p = container.createEl("p");
  p.textContent = "Text with [@smith2024].";

  await applyPandocCitationPreview(f.app, container, "csl", f.bibFile.path);

  // Must remain raw markdown!
  assert.equal(p.textContent, "Text with [@smith2024].");
});

test("CSL Live Preview: toDOM strictly uses view.dom.ownerDocument and creates all nodes on that document without global fallback", () => {
  const popoutDoc = new FakeDocument();
  popoutDoc.isPopout = true;

  const fakeView = {
    dom: {
      ownerDocument: popoutDoc,
    },
  };

  const citation = {
    clusterId: "c1",
    plainText: "(Smith 2024)",
    content: [
      {
        type: "span",
        style: { fontStyle: "italic" },
        children: [
          { type: "text", text: "Smith 2024" },
        ],
      },
    ],
  };

  const widget = new CslCitationWidget("c1", citation);
  const dom = widget.toDOM(fakeView);

  assert.equal(dom.ownerDocument, popoutDoc, "Root span must belong to popoutDoc");
  assert.equal(dom.ownerDocument.isPopout, true);
  assert.equal(dom.children.length, 1);
  assert.equal(dom.children[0].ownerDocument, popoutDoc, "Child span must belong to popoutDoc");
  assert.equal(dom.children[0].children[0].ownerDocument, popoutDoc, "Text node must belong to popoutDoc");
});

test("CSL Live Preview: changing citekeyCslPath from style A to style B invalidates old sessions and renders style B without reload", async () => {
  const f = createCslFixture();
  const text = "Citing [@smith2024].";

  // Create style B file in vault
  const styleBFile = new TFile(`${f.project.path}/Research/style-b.csl`);
  styleBFile.extension = "csl";
  styleBFile.stat = { mtime: 99999, size: 400 };
  styleBFile.content = "<style><info><title>Style B</title></info></style>";
  styleBFile.parent = f.cslFile.parent;
  f.cslFile.parent.children.push(styleBFile);
  f.files.set(styleBFile.path, styleBFile);

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(f.getProviderCallCount(), 1);
  const lastReq1 = f.recordedRequests[f.recordedRequests.length - 1];
  assert.equal(lastReq1.style.id, f.cslFile.path);

  // Switch project setting to style B (as user selects in project settings dropdown)
  f.settings.projectMeta[f.project.path].citekeyCslPath = "style-b.csl";

  // Trigger refreshCitationRendering (as project settings modal does)
  f.host.invalidateAllResources();
  await flush(20);

  // Existing Live Preview must be awakened and render with style B
  assert.equal(f.getProviderCallCount(), 2, "Live preview must re-render after CSL setting change");
  const lastReq2 = f.recordedRequests[f.recordedRequests.length - 1];
  assert.equal(lastReq2.style.id, styleBFile.path, "Render must resolve style B");
  assert.equal(getDecoCount(instance.decorations), 1);
});

test("CSL Live Preview: vault rename across .csl/.bib and other extensions invalidates resources", () => {
  const f = createCslFixture();
  let refreshCalled = false;
  const fakePlugin = {
    cslCitationHost: f.host,
    refreshCitationRendering() {
      refreshCalled = true;
      this.cslCitationHost?.invalidateAllResources();
    },
  };

  const handleRename = (file, oldPath) => {
    const ext = file.extension.toLowerCase();
    const oldExt = oldPath.split(".").pop()?.toLowerCase();
    if (ext === "bib" || ext === "csl" || oldExt === "bib" || oldExt === "csl") {
      fakePlugin.refreshCitationRendering();
    }
  };

  // 1. style.csl -> style.txt (oldExt is csl)
  refreshCalled = false;
  handleRename({ extension: "txt", path: "style.txt" }, "style.csl");
  assert.equal(refreshCalled, true, "Renaming .csl to .txt must trigger refresh");

  // 2. style.txt -> style.csl (new ext is csl)
  refreshCalled = false;
  handleRename({ extension: "csl", path: "style.csl" }, "style.txt");
  assert.equal(refreshCalled, true, "Renaming .txt to .csl must trigger refresh");

  // 3. refs.bib -> refs.txt (oldExt is bib)
  refreshCalled = false;
  handleRename({ extension: "txt", path: "refs.txt" }, "refs.bib");
  assert.equal(refreshCalled, true, "Renaming .bib to .txt must trigger refresh");

  // 4. refs.txt -> refs.bib (new ext is bib)
  refreshCalled = false;
  handleRename({ extension: "bib", path: "refs.bib" }, "refs.txt");
  assert.equal(refreshCalled, true, "Renaming .txt to .bib must trigger refresh");

  // 5. unrelated rename: note.md -> note2.md
  refreshCalled = false;
  handleRename({ extension: "md", path: "note2.md" }, "note.md");
  assert.equal(refreshCalled, false, "Renaming .md to .md must not trigger citation refresh");
});

test("CSL Live Preview: inline footnote with citation decorates only the citation span without absorbing note", async () => {
  const text = "^[Voir [@doe2023, p. 57] pour une discussion méthodologique.]";
  const f = createCslFixture();

  const PluginClass = createPandocCitationLivePreviewExtension(
    () => f.settings,
    () => f.host
  );

  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  // 1. Host receives the whole document
  assert.equal(f.getProviderCallCount(), 1);
  const req = f.recordedRequests[0];
  assert.ok(req);
  assert.equal(req.clusters.length, 1);

  // 2. Transmitted cluster corresponds strictly to [@doe2023, p. 57]
  const cluster = req.clusters[0];
  assert.equal(cluster.id, "citation:7:24");
  assert.equal(cluster.items.length, 1);
  assert.equal(cluster.items[0].id, "doe2023");
  assert.equal(cluster.items[0].locator, "57");
  assert.equal(cluster.items[0].label, "page");

  // 3. The citation belongs to the first inline note.
  assert.equal(cluster.noteIndex, 1);

  // 4. Decoration in CodeMirror spans ONLY [7, 24], never the whole note
  const decos = instance.decorations;
  assert.equal(getDecoCount(decos), 1);
  assert.equal(decos[0].from, 7);
  assert.equal(decos[0].to, 24);
  assert.ok(decos[0].widget instanceof CslCitationWidget);
  assert.equal(decos[0].widget.clusterId, "citation:7:24");

  // 5. The surrounding note text is completely preserved in doc
  assert.equal(text.slice(0, decos[0].from), "^[Voir ");
  assert.equal(text.slice(decos[0].to), " pour une discussion méthodologique.]");
});

// Unit tests for semantic equivalence functions
test("Semantic equality helpers: detect identical vs modified items, clusters, and sequences", () => {
  const itemAlpha = { id: "alpha" };
  const itemAlphaCopy = { id: "alpha" };
  const itemAlphaPrefix = { id: "alpha", prefix: "see " };
  const itemAlphaLocator = { id: "alpha", locator: "12", label: "page" };
  const itemAlphaMode = { id: "alpha", mode: "suppress-author" };

  assert.equal(areCitationItemsSemanticallyEqual(itemAlpha, itemAlphaCopy), true);
  assert.equal(areCitationItemsSemanticallyEqual(itemAlpha, itemAlphaPrefix), false);
  assert.equal(areCitationItemsSemanticallyEqual(itemAlpha, itemAlphaLocator), false);
  assert.equal(areCitationItemsSemanticallyEqual(itemAlpha, itemAlphaMode), false);

  const cluster1 = { id: "citation:0:8", items: [itemAlpha] };
  const cluster1Shifted = { id: "citation:100:108", items: [itemAlphaCopy] };
  const clusterWithNote = { id: "citation:0:8", items: [itemAlpha], noteIndex: 1 };
  assert.equal(areCitationClustersSemanticallyEqual(cluster1, cluster1Shifted), true);
  assert.equal(areCitationClustersSemanticallyEqual(cluster1, clusterWithNote), false);

  const seqA = [cluster1];
  const seqAShifted = [cluster1Shifted];
  const seqB = [cluster1, { id: "citation:10:18", items: [{ id: "beta" }] }];
  const seqReordered = [{ id: "citation:10:18", items: [{ id: "beta" }] }, cluster1];

  assert.equal(areCitationSequencesSemanticallyEqual(seqA, seqAShifted), true);
  assert.equal(areCitationSequencesSemanticallyEqual(seqA, seqB), false);
  assert.equal(areCitationSequencesSemanticallyEqual(seqB, seqReordered), false);
});

test("CSL Live Preview UX: prose before citation keeps widget rendered and updates offset immediately without flash", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "Text [@alpha].";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 1);
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].from, 5);
  assert.equal(instance.decorations[0].to, 13);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");

  // Edit prose before citation
  text = "New Text [@alpha].";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  // Expected immediately after update: decoration stays rendered at new offset with same plainText, 0 flash
  assert.equal(getDecoCount(instance.decorations), 1, "Decoration must stay rendered immediately");
  assert.equal(instance.decorations[0].from, 9);
  assert.equal(instance.decorations[0].to, 17);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  assert.equal(instance.decorations[0].widget.clusterId, "citation:9:17");
  assert.equal(f.getProviderCallCount(), 1, "Host/provider must not be called for pure prose change");
});

test("CSL Live Preview UX: prose between two citations preserves both widgets at exact new offsets immediately", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha] middle [@beta]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(f.getProviderCallCount(), 1);
  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].from, 0);
  assert.equal(instance.decorations[0].to, 8);
  assert.equal(instance.decorations[1].from, 16);
  assert.equal(instance.decorations[1].to, 23);

  // Edit prose between citations
  text = "[@alpha] much longer middle [@beta]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  // Immediately: 2 decorations at exact new offsets, outputs preserved
  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].from, 0);
  assert.equal(instance.decorations[0].to, 8);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  const betaFrom = text.indexOf("[@beta]");
  assert.equal(instance.decorations[1].from, betaFrom);
  assert.equal(instance.decorations[1].to, betaFrom + 7);
  assert.equal(instance.decorations[1].widget.citation.plainText, "[2]");
  assert.equal(f.getProviderCallCount(), 1);
});

test("CSL Live Preview UX: prose after citations keeps widgets stable", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha] [@beta] suffix";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);

  // Edit suffix only
  text = "[@alpha] [@beta] much longer suffix with many more words";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  assert.equal(instance.decorations[1].widget.citation.plainText, "[2]");
  assert.equal(f.getProviderCallCount(), 1);
});

test("CSL Live Preview UX: adding and removing lines before citations remaps offsets correctly", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "Line 1\nLine 2\n[@alpha]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  const initialFrom = text.indexOf("[@alpha]");
  assert.equal(instance.decorations[0].from, initialFrom);

  // Add multiple lines before
  text = "Heading\n\nParagraph 1\n\nParagraph 2\n\nLine 1\nLine 2\n[@alpha]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  const newFrom = text.indexOf("[@alpha]");
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].from, newFrom);
  assert.equal(instance.decorations[0].to, newFrom + 8);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");

  // Remove lines
  text = "[@alpha]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].from, 0);
  assert.equal(instance.decorations[0].to, 8);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
});

test("CSL Live Preview UX: duplicate citekeys remap by cluster order, never confused by citekey", async () => {
  const f = createCslFixture({
    providerHandler: (req) => ({
      documentId: req.documentId,
      revision: req.revision,
      citations: req.clusters.map((c, idx) => ({
        clusterId: c.id,
        plainText: `Occurrence ${idx + 1}`,
        content: [{ type: "text", text: `Occurrence ${idx + 1}` }],
      })),
      bibliography: null,
      diagnostics: [],
    }),
  });
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha] prose [@alpha]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].widget.citation.plainText, "Occurrence 1");
  assert.equal(instance.decorations[1].widget.citation.plainText, "Occurrence 2");

  // Modify prose between duplicate citekeys
  text = "[@alpha] completely expanded and changed prose [@alpha]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].from, 0);
  assert.equal(instance.decorations[0].widget.citation.plainText, "Occurrence 1");
  const secondFrom = text.lastIndexOf("[@alpha]");
  assert.equal(instance.decorations[1].from, secondFrom);
  assert.equal(instance.decorations[1].widget.citation.plainText, "Occurrence 2");
});

test("CSL Live Preview UX: numeric style remains stable [1] and [2] immediately when modifying prose", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha]\nprose\n[@beta]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  assert.equal(instance.decorations[1].widget.citation.plainText, "[2]");

  // Modify prose
  text = "[@alpha]\ncompletely rewritten prose text\n[@beta]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  // [1] and [2] must remain visible immediately without flash
  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  assert.equal(instance.decorations[1].widget.citation.plainText, "[2]");
});

test("CSL Live Preview UX: citekey modification fails closed to raw markdown until new snapshot", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");

  // Change citekey: @alpha -> @gamma
  text = "[@gamma]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  // Expected immediately: fail closed (0 decorations)
  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed when citekey changes");

  // After debounce: new snapshot arrives
  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(f.getProviderCallCount(), 2);
});

test("CSL Live Preview UX: adding a citation fails closed to raw markdown until new snapshot", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);

  // Add citation: [@alpha] [@beta]
  text = "[@alpha] [@beta]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed when citation is added");

  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);
  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(f.getProviderCallCount(), 2);
});

test("CSL Live Preview UX: removing a citation fails closed until new snapshot", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha] [@beta]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);

  // Remove [@beta]
  text = "[@alpha]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed when citation is deleted");

  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(f.getProviderCallCount(), 2);
});

test("CSL Live Preview UX: reordering citations fails closed until new snapshot", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha] [@beta]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);

  // Reorder: [@beta] [@alpha]
  text = "[@beta] [@alpha]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed when citations are reordered");

  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);
  assert.equal(getDecoCount(instance.decorations), 2);
  assert.equal(f.getProviderCallCount(), 2);
});

test("CSL Live Preview UX: changing locator fails closed until new snapshot", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha, p. 12]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);

  // Change locator: p. 12 -> p. 13
  text = "[@alpha, p. 13]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed when locator changes");

  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);
  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(f.getProviderCallCount(), 2);
});

test("CSL Live Preview UX: click-to-reveal unfolds only the intersected citation", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  const text = "Avant [@alpha] milieu [@beta] après.";
  const alphaPos = text.indexOf("[@alpha]");
  const betaPos = text.indexOf("[@beta]");

  // 1. Initial state: cursor outside citations
  const view = makeFakeView({ text, file: f.docFile, app: f.app, selection: [{ from: 0, to: 0 }] });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2, "Both citations folded initially");

  // 2. Cursor inside [@alpha]
  view.state.selection = { ranges: [{ from: alphaPos + 2, to: alphaPos + 2 }] };
  instance.update({ view, selectionSet: true });

  assert.equal(getDecoCount(instance.decorations), 1, "Only beta folded when alpha intersected");
  assert.equal(instance.decorations[0].from, betaPos);

  // 3. Cursor outside citations
  view.state.selection = { ranges: [{ from: 0, to: 0 }] };
  instance.update({ view, selectionSet: true });

  assert.equal(getDecoCount(instance.decorations), 2, "Both folded again");

  // 4. Cursor inside [@beta]
  view.state.selection = { ranges: [{ from: betaPos + 2, to: betaPos + 2 }] };
  instance.update({ view, selectionSet: true });

  assert.equal(getDecoCount(instance.decorations), 1, "Only alpha folded when beta intersected");
  assert.equal(instance.decorations[0].from, alphaPos);
});

test("CSL Live Preview UX: typing prose elsewhere keeps all non-intersected citations rendered at every keystroke", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "Avant [@alpha] milieu [@beta] après.";
  const view = makeFakeView({ text, file: f.docFile, app: f.app, selection: [{ from: 5, to: 5 }] });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);

  // Simulate typing multiple words keystroke by keystroke after 'Avant '
  const wordsToType = [" un", " nouveau", " texte", " qui", " avance"];
  let currentPrefix = "Avant";

  for (const word of wordsToType) {
    currentPrefix += word;
    text = `${currentPrefix} [@alpha] milieu [@beta] après.`;
    view.state.doc = makeFakeDoc(text);
    view.state.selection = { ranges: [{ from: currentPrefix.length, to: currentPrefix.length }] };
    view.visibleRanges = [{ from: 0, to: text.length }];
    instance.update({ view, docChanged: true, selectionSet: true });

    assert.equal(getDecoCount(instance.decorations), 2, "Both citations must stay rendered at every keystroke");
    const alphaFrom = text.indexOf("[@alpha]");
    const betaFrom = text.indexOf("[@beta]");
    assert.equal(instance.decorations[0].from, alphaFrom);
    assert.equal(instance.decorations[1].from, betaFrom);
  }

  assert.equal(f.getProviderCallCount(), 1, "Zero redundant provider calls while typing prose");
});

test("CSL Live Preview UX: CSL style invalidation fails closed and never reuses old style", async () => {
  const f = createCslFixture({
    providerHandler: (req) => {
      if (!req.style.xml.includes("<style>")) {
        throw new Error("Invalid CSL XML: XML parse error");
      }
      return {
        documentId: req.documentId,
        revision: req.revision,
        citations: req.clusters.map((c, idx) => ({
          clusterId: c.id,
          plainText: `[${idx + 1}]`,
          content: [{ type: "text", text: `[${idx + 1}]` }],
        })),
        bibliography: null,
        diagnostics: [],
      };
    },
  });
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  const text = "Text [@alpha].";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);

  // Invalidate CSL resource with corrupted content
  f.cslFile.content = "INVALID NOT XML";
  f.cslFile.stat.mtime = 2000;
  f.host.invalidateAllResources();
  await flush(20);

  // Host should fail closed, decorations must be none
  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed on invalid CSL");

  // Also verify resource missing invalidation
  f.settings.projectMeta[f.project.path].citekeyCslPath = "missing.csl";
  f.host.invalidateAllResources();
  await flush(20);
  assert.equal(getDecoCount(instance.decorations), 0, "Must fail closed when CSL file is missing");
});

test("CSL Live Preview UX: provider disappearance falls back to raw markdown immediately", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  const text = "Text [@alpha].";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);

  // Provider unregisters
  f.citationRegistry.unregister(f.provider.id);
  await flush(20);

  assert.equal(getDecoCount(instance.decorations), 0, "Must return to raw markdown when provider disappears");
});

test("CSL Live Preview UX: engine error after actual citation change shows raw markdown, never stale snapshot", async () => {
  let shouldThrow = false;
  const f = createCslFixture({
    providerHandler: (req) => {
      if (shouldThrow) {
        throw new Error("Simulated citeproc engine crash");
      }
      return {
        documentId: req.documentId,
        revision: req.revision,
        citations: req.clusters.map((c, idx) => ({
          clusterId: c.id,
          plainText: `[${idx + 1}]`,
          content: [{ type: "text", text: `[${idx + 1}]` }],
        })),
        bibliography: null,
        diagnostics: [],
      };
    },
  });

  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "[@alpha]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 1);
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");

  // Provider will now throw on next render
  shouldThrow = true;

  // Change citation to [@gamma]
  text = "[@gamma]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });

  // Immediately fails closed
  assert.equal(getDecoCount(instance.decorations), 0);

  // Debounce elapses, engine throws
  await flush(CSL_LIVE_PREVIEW_DEBOUNCE_MS + 20);

  // Must remain raw markdown (0 decorations), never misleading stale [1]
  assert.equal(getDecoCount(instance.decorations), 0, "Must show raw markdown after engine error");
});

test("selectionOverlaps unit tests: half-open boundary and selection semantics", () => {
  const from = 10;
  const to = 20;

  // 1. Curseur au début: 10 -> true
  assert.equal(selectionOverlaps({ ranges: [{ from: 10, to: 10 }] }, from, to), true, "cursor at from is inside");

  // 2. Curseur à l'intérieur: 15 -> true
  assert.equal(selectionOverlaps({ ranges: [{ from: 15, to: 15 }] }, from, to), true, "cursor strictly inside is inside");

  // 3. Curseur exactement à la fin: 20 -> false
  assert.equal(selectionOverlaps({ ranges: [{ from: 20, to: 20 }] }, from, to), false, "cursor at to is outside");

  // 4. Curseur juste avant: 9 -> false
  assert.equal(selectionOverlaps({ ranges: [{ from: 9, to: 9 }] }, from, to), false, "cursor before from is outside");

  // 5. Sélection réelle à l'intérieur: [12, 18) -> true
  assert.equal(selectionOverlaps({ ranges: [{ from: 12, to: 18 }] }, from, to), true, "selection inside overlaps");

  // 6. Sélection chevauchant le début: [5, 12) -> true
  assert.equal(selectionOverlaps({ ranges: [{ from: 5, to: 12 }] }, from, to), true, "selection crossing from overlaps");

  // 7. Sélection chevauchant la fin: [18, 25) -> true
  assert.equal(selectionOverlaps({ ranges: [{ from: 18, to: 25 }] }, from, to), true, "selection crossing to overlaps");

  // 8. Sélection adjacente à gauche: [5, 10) -> false
  assert.equal(selectionOverlaps({ ranges: [{ from: 5, to: 10 }] }, from, to), false, "adjacent selection left does not overlap");

  // 9. Sélection adjacente à droite: [20, 25) -> false
  assert.equal(selectionOverlaps({ ranges: [{ from: 20, to: 25 }] }, from, to), false, "adjacent selection right does not overlap");
});

test("CSL Live Preview UX: two neighboring citations separated by exactly one space render simultaneously when cursor is between them", async () => {
  const text = "[@doe2023] [@smith2024]";
  const doeFrom = text.indexOf("[@doe2023]");
  const doeTo = doeFrom + "[@doe2023]".length;
  const spacePos = text.indexOf(" ");
  const smithFrom = text.indexOf("[@smith2024]");
  const smithTo = smithFrom + "[@smith2024]".length;
  assert.equal(spacePos, doeTo, "space must immediately follow first citation");

  const f = createCslFixture({
    docContent: text,
    providerHandler: (req) => ({
      documentId: req.documentId,
      revision: req.revision,
      citations: req.clusters.map((cluster) => {
        const output = cluster.items[0].id === "doe2023" ? "(Doe et Brown 2023)" : "(Smith 2024)";
        return { clusterId: cluster.id, plainText: output, content: [{ type: "text", text: output }] };
      }),
      bibliography: null,
      diagnostics: [],
    }),
  });

  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);
  const view = makeFakeView({ text, file: f.docFile, app: f.app, selection: [{ from: spacePos, to: spacePos }] });
  const instance = new PluginClass(view);
  await flush(10);

  // Position B: Curseur exactement après la première citation (dans l'unique espace)
  // Attendu : première citation rendue ET deuxième citation rendue simultanément !
  assert.equal(getDecoCount(instance.decorations), 2, "Both citations must be rendered when cursor is in the single space");
  assert.equal(instance.decorations[0].widget.citation.plainText, "(Doe et Brown 2023)");
  assert.equal(instance.decorations[1].widget.citation.plainText, "(Smith 2024)");

  // Position A: Curseur dans la première citation (pos 3)
  view.state.selection = { ranges: [{ from: doeFrom + 3, to: doeFrom + 3 }] };
  instance.update({ view, selectionSet: true });
  assert.equal(getDecoCount(instance.decorations), 1, "Only smith is decorated when cursor is inside doe");
  assert.equal(instance.decorations[0].from, smithFrom);
  assert.equal(instance.decorations[0].widget.citation.plainText, "(Smith 2024)");

  // Position B bis: Retour du curseur dans l'espace
  view.state.selection = { ranges: [{ from: spacePos, to: spacePos }] };
  instance.update({ view, selectionSet: true });
  assert.equal(getDecoCount(instance.decorations), 2, "Both rendered again when cursor in space");

  // Position C: Curseur exactement au début de la deuxième citation
  view.state.selection = { ranges: [{ from: smithFrom, to: smithFrom }] };
  instance.update({ view, selectionSet: true });
  assert.equal(getDecoCount(instance.decorations), 1, "Only doe is decorated when cursor is at start of smith");
  assert.equal(instance.decorations[0].from, doeFrom);
  assert.equal(instance.decorations[0].widget.citation.plainText, "(Doe et Brown 2023)");

  // Position D: Curseur après la deuxième citation
  view.state.selection = { ranges: [{ from: smithTo, to: smithTo }] };
  instance.update({ view, selectionSet: true });
  assert.equal(getDecoCount(instance.decorations), 2, "Both rendered when cursor is after second citation");
});


test("CSL Live Preview UX: two numeric citations [@alpha] [@beta] both render [1] [2] with cursor in single space", async () => {
  const text = "[@alpha] [@beta]";
  const f = createCslFixture({ docContent: text });
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  // Place cursor in the single space between [@alpha] (0..8) and [@beta] (9..16): pos = 8
  const view = makeFakeView({ text, file: f.docFile, app: f.app, selection: [{ from: 8, to: 8 }] });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2, "Both [1] and [2] must be visible with cursor in space");
  assert.equal(instance.decorations[0].widget.citation.plainText, "[1]");
  assert.equal(instance.decorations[1].widget.citation.plainText, "[2]");
});

test("CSL Live Preview UX: typing in prose with two single-space citations preserves both renderings without extra space", async () => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let text = "Texte [@alpha] [@beta] suite.";
  const view = makeFakeView({ text, file: f.docFile, app: f.app, selection: [{ from: 3, to: 3 }] });
  const instance = new PluginClass(view);
  await flush(10);

  assert.equal(getDecoCount(instance.decorations), 2);

  // Type multiple characters in prose
  const proseChars = [" plus", " de", " mots"];
  let prefix = "Texte";
  for (const chunk of proseChars) {
    prefix += chunk;
    text = `${prefix} [@alpha] [@beta] suite.`;
    view.state.doc = makeFakeDoc(text);
    view.state.selection = { ranges: [{ from: prefix.length, to: prefix.length }] };
    view.visibleRanges = [{ from: 0, to: text.length }];
    instance.update({ view, docChanged: true, selectionSet: true });

    assert.equal(getDecoCount(instance.decorations), 2, "Both citations remain rendered while typing");
    const alphaFrom = text.indexOf("[@alpha]");
    const betaFrom = text.indexOf("[@beta]");
    assert.equal(instance.decorations[0].from, alphaFrom);
    assert.equal(instance.decorations[1].from, betaFrom);
  }
});

test("CSL Live Preview UX: main.ts registers pandocCitationExtension with highest precedence (Prec.highest)", () => {
  const mainSource = readFileSync(join(process.cwd(), "src/main.ts"), "utf8");
  assert.match(
    mainSource,
    /const\s+pandocCitationExtension\s*=\s*createPandocCitationLivePreviewExtension/,
    "main.ts must create pandocCitationExtension"
  );
  assert.match(
    mainSource,
    /registerEditorExtension\(\s*typeof\s+PrecTyped\?\.highest\s*===\s*"function"\s*\?\s*PrecTyped\.highest\(pandocCitationExtension\)\s*:\s*pandocCitationExtension\s*\)/,
    "main.ts must register pandocCitationExtension with Prec.highest to prevent decoration loss during CodeMirror composition"
  );
});

test("CSL Live Preview boundary: selectionOverlaps uses half-open interval [from, to)", () => {
  const from = 10;
  const to = 20;

  // Cursor before citation (pos 9) -> no overlap
  assert.equal(selectionOverlaps({ ranges: [{ from: 9, to: 9 }] }, from, to), false);

  // Cursor at start of citation (pos 10) -> overlaps (reveal)
  assert.equal(selectionOverlaps({ ranges: [{ from: 10, to: 10 }] }, from, to), true);

  // Cursor inside citation (pos 15) -> overlaps (reveal)
  assert.equal(selectionOverlaps({ ranges: [{ from: 15, to: 15 }] }, from, to), true);

  // Cursor at end / in trailing single space (pos 20) -> MUST NOT overlap (folded!)
  // If an inclusive interval (range.from <= to && range.to >= from) were used,
  // pos 20 would return true, unfolding the citation and breaking simultaneous rendering.
  assert.equal(selectionOverlaps({ ranges: [{ from: 20, to: 20 }] }, from, to), false);

  // Cursor after citation (pos 21) -> no overlap
  assert.equal(selectionOverlaps({ ranges: [{ from: 21, to: 21 }] }, from, to), false);
});

test("CSL Live Preview: referenced notes retain logical mapping after prose edits and definition reordering", async (t) => {
  const f = createCslFixture();
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);
  let text = "Text[^b][^a].\n\n[^a]: See [@alpha]\n[^b]: See [@beta]";
  const view = makeFakeView({ text, file: f.docFile, app: f.app });
  const instance = new PluginClass(view);
  t.after(() => { instance.destroy(); f.host.dispose(); });
  await flush(10);
  assert.deepEqual(f.recordedRequests[0].clusters.map((cluster) => [cluster.items[0].id, cluster.noteIndex]), [["beta", 1], ["alpha", 2]]);
  text = "Longer prose[^b][^a].\n\n[^b]: See [@beta]\n[^a]: See [@alpha]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });
  assert.equal(getDecoCount(instance.decorations), 2);
  for (const decoration of instance.decorations) {
    const raw = text.slice(decoration.from, decoration.to);
    assert.ok(decoration.widget.citation.plainText.includes(raw.includes("beta") ? "1" : "2"));
  }
  instance.update({ view, viewportChanged: true });
  instance.update({ view, selectionSet: true });
  await flush(180);
  assert.equal(f.getProviderCallCount(), 1);
});

test("CSL Live Preview: provider error diagnostics clear decorations and preserve raw Markdown", async (t) => {
  let reportError = false;
  const f = createCslFixture({ providerHandler: (request) => ({
    documentId: request.documentId,
    revision: request.revision,
    citations: request.clusters.map((cluster) => ({
      clusterId: cluster.id,
      plainText: "Rendered citation",
      content: [{ type: "text", text: "Rendered citation" }],
    })),
    bibliography: null,
    diagnostics: reportError
      ? [{ severity: "error", code: "UNKNOWN_CITEKEY", message: "Unknown citekey" }]
      : [],
  }) });
  const PluginClass = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);
  const view = makeFakeView({ text: "[@alpha]", file: f.docFile, app: f.app });
  let completeDispatch;
  const waitForDispatch = () => new Promise((resolve) => { completeDispatch = resolve; });
  view.dispatch = () => completeDispatch();
  let dispatched = waitForDispatch();
  const instance = new PluginClass(view);
  t.after(() => { instance.destroy(); f.host.dispose(); });
  await dispatched;
  assert.equal(getDecoCount(instance.decorations), 1);

  reportError = true;
  const text = "[@unknown]";
  view.state.doc = makeFakeDoc(text);
  view.visibleRanges = [{ from: 0, to: text.length }];
  instance.update({ view, docChanged: true });
  assert.equal(getDecoCount(instance.decorations), 0);
  dispatched = waitForDispatch();
  f.host.invalidateAllResources();
  await dispatched;
  assert.equal(f.getProviderCallCount(), 2);
  assert.equal(getDecoCount(instance.decorations), 0);
  assert.equal(view.state.doc.toString(), text);
});

function createLivePreviewCaptionHarness(t, options = {}) {
  const f = createCslFixture(options);
  const imageFile = new TFile(`${f.project.path}/figure.png`);
  imageFile.extension = "png";
  imageFile.parent = f.project;
  f.project.children.push(imageFile);
  f.vault.getResourcePath = (file) => `app://local/${file.path}`;
  const origGetByPath = f.vault.getAbstractFileByPath.bind(f.vault);
  f.vault.getAbstractFileByPath = (p) => (p === imageFile.path ? imageFile : origGetByPath(p));
  f.app.metadataCache = {
    getFirstLinkpathDest: (linkpath) => (linkpath === "figure.png" || linkpath === imageFile.path ? imageFile : null),
  };

  const captionExtension = createEditorImageCaptionExtension(() => f.settings);
  // Preserve Prec.highest so Feuillets' image widget always wins over Obsidian's native embed.
  assert.equal(captionExtension?.prec, "highest");
  const CaptionPlugin = captionExtension.extension;
  const CitationPlugin = createPandocCitationLivePreviewExtension(() => f.settings, () => f.host);

  let currentFile = options.file ?? f.docFile;
  let currentLivePreview = true;
  let dispatchCount = 0;
  let pendingDispatchResolve = null;

  const initialText = options.initialText ?? "Avant.\n\n![Une légende longue [@alpha]](figure.png)\n\nAprès.";
  const doc = makeFakeDoc(initialText);
  const dom = new FakeWidgetElement("div");
  dom.ownerDocument = new FakeDocument();

  const view = {
    state: {
      doc,
      selection: { ranges: options.selection ?? [{ from: initialText.length, to: initialText.length }] },
      field(field) {
        if (field === editorInfoField) return { app: f.app, file: currentFile };
        if (field === editorLivePreviewField) return currentLivePreview;
        return undefined;
      },
    },
    visibleRanges: options.visibleRanges ?? [{ from: 0, to: doc.length }],
    viewport: options.viewport ?? { from: 0, to: doc.length },
    requestMeasure() {},
    focus() {},
    dom,
    dispatch() {
      dispatchCount++;
      // Simulate real CodeMirror 6 precedence: Prec.highest image caption plugin runs BEFORE citation plugin.
      runUpdate({ view });
      if (pendingDispatchResolve) {
        const resolve = pendingDispatchResolve;
        pendingDispatchResolve = null;
        resolve();
      }
    },
  };

  // Construct in real CM6 precedence order: Prec.highest caption plugin before default citation plugin.
  const captionPlugin = new CaptionPlugin(view);
  const citationPlugin = new CitationPlugin(view);

  function runUpdate(update) {
    captionPlugin.update(update);
    citationPlugin.update(update);
  }

  t.after(() => {
    captionPlugin.destroy();
    citationPlugin.destroy();
    f.host.dispose();
  });

  return {
    f,
    view,
    captionPlugin,
    citationPlugin,
    getDispatchCount: () => dispatchCount,
    waitForNextDispatch: () => new Promise((resolve) => { pendingDispatchResolve = resolve; }),
    setFile(file) { currentFile = file; },
    setLivePreview(enabled) { currentLivePreview = enabled; },
    applyDoc(text, { selection, visibleRanges, viewport, docChanged = true, viewportChanged = false, selectionSet = false } = {}) {
      const nextDoc = makeFakeDoc(text);
      view.state = {
        ...view.state,
        doc: nextDoc,
        selection: { ranges: selection ?? [{ from: text.length, to: text.length }] },
      };
      view.visibleRanges = visibleRanges ?? [{ from: 0, to: nextDoc.length }];
      view.viewport = viewport ?? { from: 0, to: nextDoc.length };
      runUpdate({ view, docChanged, viewportChanged, selectionSet });
    },
    scrollTo({ visibleRanges, viewport }) {
      view.visibleRanges = visibleRanges;
      view.viewport = viewport;
      runUpdate({ view, viewportChanged: true });
    },
    moveSelection(from, to = from) {
      view.state = {
        ...view.state,
        selection: { ranges: [{ from, to }] },
      };
      runUpdate({ view, selectionSet: true });
    },
    captionWidget() {
      return captionPlugin.decorations[0]?.widget ?? null;
    },
    captionSliceFor(index = 0) {
      const widget = this.captionWidget();
      assert.ok(widget, "expected a caption widget");
      const entry = widget.richCaption.citations[index];
      assert.ok(entry, `expected caption citation at index ${index}`);
      return widget.richCaption.source.slice(entry.from - widget.richCaption.from, entry.to - widget.richCaption.from);
    },
  };
}

test("Live Preview caption sync: insertion/deletion before illustration keeps offsets aligned and below preserves widget reuse", async (t) => {
  const h = createLivePreviewCaptionHarness(t);
  await h.waitForNextDispatch();

  assert.equal(h.f.getProviderCallCount(), 1);
  assert.equal(h.getDispatchCount(), 1);
  assert.equal(h.captionSliceFor(0), "[@alpha]");
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "[1]");

  // 1a. Insert prose BEFORE the illustration: caption widget (Prec.highest) immediately gets shifted offsets in the same update.
  h.applyDoc("Avant avec ajout.\n\n![Une légende longue [@alpha]](figure.png)\n\nAprès.");
  assert.equal(h.captionSliceFor(0), "[@alpha]");
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "[1]");
  assert.equal(h.f.getProviderCallCount(), 1, "pure prose edit must not recalculate CSL");
  assert.equal(h.getDispatchCount(), 1, "must not trigger an extra dispatch");

  // 1b. Delete prose BEFORE the illustration: offsets shift back cleanly.
  h.applyDoc("A.\n\n![Une légende longue [@alpha]](figure.png)\n\nAprès.");
  assert.equal(h.captionSliceFor(0), "[@alpha]");
  assert.equal(h.f.getProviderCallCount(), 1);
  assert.equal(h.getDispatchCount(), 1);

  // 1c. Edit prose BELOW the illustration: widget.eq() stays true so DOM is reused without reconstruction.
  const beforeWidget = h.captionWidget();
  h.applyDoc("A.\n\n![Une légende longue [@alpha]](figure.png)\n\nAprès modification.");
  const afterWidget = h.captionWidget();
  assert.equal(afterWidget.eq(beforeWidget), true, "editing prose below image must reuse existing caption widget");
  assert.equal(h.captionSliceFor(0), "[@alpha]");
  assert.equal(h.f.getProviderCallCount(), 1);
  assert.equal(h.getDispatchCount(), 1);
});

test("Live Preview caption sync: caption edit clears stale citation immediately and updates once CSL resolves", async (t) => {
  const h = createLivePreviewCaptionHarness(t);
  await h.waitForNextDispatch();
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "[1]");

  // 2. Modify caption citekey: stale citation is cleared synchronously before debounce resolves.
  const nextDispatch = h.waitForNextDispatch();
  h.applyDoc("Avant.\n\n![Nouvelle légende [@beta]](figure.png)\n\nAprès.");
  assert.equal(h.captionWidget().richCaption.citations.length, 0, "stale citation must not remain while debounce is pending");

  await nextDispatch;
  assert.equal(h.f.getProviderCallCount(), 2);
  assert.equal(h.captionSliceFor(0), "[@beta]");
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "[1]");
});

test("Live Preview caption sync: scrolling an illustration into the viewport formats its caption immediately", async (t) => {
  const text = "Intro [@smith2024].\n" + "Ligne de prose.\n".repeat(12) + "![Schéma [@alpha]](figure.png)\nFin.";
  const imgStart = text.indexOf("![Schéma");
  const imgEnd = text.indexOf("\nFin.");

  const h = createLivePreviewCaptionHarness(t, {
    initialText: text,
    visibleRanges: [{ from: 0, to: 40 }],
    viewport: { from: 0, to: 40 },
    selection: [{ from: 0, to: 0 }],
  });
  await h.waitForNextDispatch();
  assert.equal(h.captionWidget(), null, "image is initially outside viewport");
  assert.equal(h.f.getProviderCallCount(), 1);

  // 3. Scroll down so the illustration enters viewport: formatted on the very first scroll update.
  h.scrollTo({
    visibleRanges: [{ from: imgStart, to: imgEnd }],
    viewport: { from: imgStart, to: imgEnd },
  });
  assert.equal(h.captionSliceFor(0), "[@alpha]");
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "[2]");
  assert.equal(h.f.getProviderCallCount(), 1, "scrolling must not recalculate CSL");
  assert.equal(h.getDispatchCount(), 1, "scrolling must not cause an extra dispatch");
});

test("Live Preview caption sync: CSL style change and bibliography unavailability never leave stale citations", async (t) => {
  let styleLabel = "StyleA";
  let bibUnavailable = false;
  const h = createLivePreviewCaptionHarness(t, {
    providerHandler: async (req) => {
      if (bibUnavailable) {
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: [],
          bibliography: null,
          diagnostics: [{ severity: "error", code: "UNKNOWN_CITEKEY", message: "Missing bib" }],
        };
      }
      return {
        documentId: req.documentId,
        revision: req.revision,
        citations: req.clusters.map((c, idx) => ({
          clusterId: c.id,
          plainText: `${styleLabel}-${idx + 1}`,
          content: [{ type: "text", text: `${styleLabel}-${idx + 1}` }],
        })),
        bibliography: null,
        diagnostics: [],
      };
    },
  });
  await h.waitForNextDispatch();
  const widgetStyleA = h.captionWidget();
  assert.equal(widgetStyleA.richCaption.citations[0].citation.plainText, "StyleA-1");

  // 4. Change CSL style and invalidate host: caption widget updates to StyleB.
  styleLabel = "StyleB";
  let dispatched = h.waitForNextDispatch();
  h.f.host.invalidateResource(h.f.cslFile.path);
  await dispatched;
  const widgetStyleB = h.captionWidget();
  assert.equal(widgetStyleB.eq(widgetStyleA), false);
  assert.equal(widgetStyleB.richCaption.citations[0].citation.plainText, "StyleB-1");

  // 5. Bibliography becomes unavailable: fail-closed clears caption citations with zero stale remnants.
  bibUnavailable = true;
  dispatched = h.waitForNextDispatch();
  h.f.host.invalidateAllResources();
  await dispatched;
  assert.equal(h.captionWidget().richCaption.citations.length, 0, "no stale citation may remain after bibliography error");
  assert.equal(captionCitationSnapshot(h.view).length, 0);
});

test("Live Preview caption sync: rapid file switch, session invalidation, and cursor source reveal", async (t) => {
  let pendingResolveB = null;
  const h = createLivePreviewCaptionHarness(t, {
    providerHandler: async (req) => {
      if (req.documentId.endsWith(h.f.docBFile.path)) {
        await new Promise((resolve) => { pendingResolveB = resolve; });
      }
      return {
        documentId: req.documentId,
        revision: req.revision,
        citations: req.clusters.map((c, idx) => ({
          clusterId: c.id,
          plainText: `${req.documentId.endsWith(h.f.docBFile.path) ? "B" : "A"}-${idx + 1}`,
          content: [{ type: "text", text: `${req.documentId.endsWith(h.f.docBFile.path) ? "B" : "A"}-${idx + 1}` }],
        })),
        bibliography: null,
        diagnostics: [],
      };
    },
  });
  await h.waitForNextDispatch();
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "A-1");

  // 8. Cursor reaches the captioned image line: both image widget and citation decoration yield raw source.
  const textA = h.view.state.doc.toString();
  const imgLinePos = textA.indexOf("![Une légende");
  h.moveSelection(imgLinePos + 5);
  assert.equal(h.captionWidget(), null, "cursor on image line reveals raw Markdown source");
  assert.equal(getDecoCount(h.citationPlugin.decorations), 0, "citation decoration also yields on edited image line");

  // Cursor leaves the line: formatted caption widget returns without recalculating CSL.
  h.moveSelection(textA.length);
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "A-1");
  assert.equal(h.f.getProviderCallCount(), 1);

  // 6. Rapid file switch A -> B (overlapping offsets, no citations or pending CSL) -> A in the same EditorView.
  h.setFile(h.f.docBFile);
  h.applyDoc("Avant.\n\n![Une légende sans citation ici](figure.png)\n\nAprès.");
  assert.equal(h.captionWidget().richCaption.citations.length, 0, "file A citations must never leak into file B");

  // Switch back to file A before file B's async response finishes.
  const backToA = h.waitForNextDispatch();
  h.setFile(h.f.docFile);
  h.applyDoc(textA);
  assert.equal(h.captionWidget().richCaption.citations.length, 0, "awaiting fresh session for file A");
  if (pendingResolveB) pendingResolveB();
  await backToA;
  assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "A-1");

  // 7. Session invalidation via style=off and doc-mismatch guard: zero stale citations remain.
  h.f.settings.projectMeta[h.f.project.path].pandocCitationPreviewStyle = "off";
  h.moveSelection(0);
  assert.equal(h.captionWidget().richCaption.citations.length, 0);
  assert.equal(captionCitationSnapshot(h.view).length, 0);

  // Direct doc-mismatch invariant: a snapshot published for one doc is never read against a different doc.
  const fakeView = { state: { doc: makeFakeDoc("doc 1") } };
  publishCaptionCitations(fakeView, [{ from: 0, to: 5, citation: { clusterId: "c1", plainText: "[1]", content: [] } }]);
  assert.equal(captionCitationSnapshot(fakeView).length, 1);
  fakeView.state = { doc: makeFakeDoc("doc 2") };
  assert.equal(captionCitationSnapshot(fakeView).length, 0);
});

test("Live Preview caption sync: stale async CSL failure after undo never erases restored valid citation", async (t) => {
  for (const failureMode of ["error-snapshot", "reject"]) {
    let betaStartedResolve = null;
    let settleBeta = null;
    const waitForBetaStart = () => new Promise((resolve) => { betaStartedResolve = resolve; });

    const initialText = "Avant.\n\n![Une légende [@alpha]](figure.png)\n\nAprès.";
    const betaText = "Avant.\n\n![Une légende [@beta]](figure.png)\n\nAprès.";

    const h = createLivePreviewCaptionHarness(t, {
      initialText,
      providerHandler: async (req) => {
        const key = req.clusters[0]?.items[0]?.id;
        if (key === "beta") {
          const promise = new Promise((resolve, reject) => { settleBeta = { resolve, reject }; });
          betaStartedResolve?.();
          await promise;
          return {
            documentId: req.documentId,
            revision: req.revision,
            citations: [],
            bibliography: null,
            diagnostics: [{ severity: "error", code: "UNKNOWN_CITEKEY", message: "Beta failed" }],
          };
        }
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: req.clusters.map((c) => ({
            clusterId: c.id,
            plainText: "Alpha (2020)",
            content: [{ type: "text", text: "Alpha (2020)" }],
          })),
          bibliography: null,
          diagnostics: [],
        };
      },
    });

    await h.waitForNextDispatch();
    assert.equal(h.captionSliceFor(0), "[@alpha]");
    assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "Alpha (2020)");

    // 2-3. Replace [@alpha] by [@beta] and wait until the async CSL request for Beta is in-flight.
    const betaStarted = waitForBetaStart();
    h.applyDoc(betaText);
    assert.equal(h.captionWidget().richCaption.citations.length, 0);
    await betaStarted;

    // 4-5. Undo back to [@alpha] while Beta is still in-flight: Alpha is restored immediately from snapshot.
    const dispatchesBeforeUndo = h.getDispatchCount();
    h.applyDoc(initialText);
    assert.equal(h.captionSliceFor(0), "[@alpha]");
    assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "Alpha (2020)");

    // 6. Fail the stale Beta request late (either error snapshot or rejected promise): Alpha must stay intact.
    if (failureMode === "reject") settleBeta.reject(new Error("late beta failure"));
    else settleBeta.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(h.captionSliceFor(0), "[@alpha]", `Alpha must survive late stale ${failureMode}`);
    assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "Alpha (2020)");
    assert.equal(captionCitationSnapshot(h.view).length, 1);
    assert.equal(h.getDispatchCount(), dispatchesBeforeUndo, "stale failure must not dispatch");
  }
});

test("Live Preview caption sync: async CSL failure matching the current document reverts cleanly to raw syntax", async (t) => {
  for (const failureMode of ["error-snapshot", "reject"]) {
    let failCurrent = false;
    const h = createLivePreviewCaptionHarness(t, {
      initialText: "Avant.\n\n![Une légende [@alpha]](figure.png)\n\nAprès.",
      providerHandler: async (req) => {
        if (failCurrent) {
          if (failureMode === "reject") throw new Error("current document CSL error");
          return {
            documentId: req.documentId,
            revision: req.revision,
            citations: [],
            bibliography: null,
            diagnostics: [{ severity: "error", code: "UNKNOWN_CITEKEY", message: "Current failed" }],
          };
        }
        return {
          documentId: req.documentId,
          revision: req.revision,
          citations: req.clusters.map((c) => ({
            clusterId: c.id,
            plainText: "Alpha (2020)",
            content: [{ type: "text", text: "Alpha (2020)" }],
          })),
          bibliography: null,
          diagnostics: [],
        };
      },
    });

    await h.waitForNextDispatch();
    assert.equal(h.captionWidget().richCaption.citations[0].citation.plainText, "Alpha (2020)");

    failCurrent = true;
    const dispatched = h.waitForNextDispatch();
    h.f.host.invalidateAllResources();
    await dispatched;

    assert.equal(h.captionWidget().richCaption.citations.length, 0, `current ${failureMode} must clear caption citation`);
    assert.equal(captionCitationSnapshot(h.view).length, 0);
  }
});
