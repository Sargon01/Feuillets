import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import { build } from "esbuild";
import { chromium } from "playwright";
import { Platform, TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { createSourceAnchor } from "../src/services/source-anchor.js";
import {
  DOCUMENT_LAYOUT_EXPORT_CSS,
  documentLayoutBlocks,
  injectDocumentLayoutMarkers,
  isOrdinaryLayoutParagraph,
  stripDocumentLayoutMarkers,
} from "../src/services/document-layout.js";
import {
  layoutFilePath,
  loadLayoutStore,
  saveLayoutStore,
  validateLayoutStore,
} from "../src/services/layout-store.js";
import { applyDocumentLayoutChanges } from "../src/services/document-layout-actions.js";
import { LayoutDirectiveModal } from "../src/ui/layout-directive-modal.js";
import { buildLayoutDirectiveMenu } from "../src/ui/layout-directive-menu.js";
import { lineAtEditorContext } from "../src/utils/editor-layout-directives.js";
import { documentMediaGroupAfter } from "../src/services/pagination-engine.js";
import { blockToParagraphs } from "../src/services/docx-blocks.js";
import { domToOdtContent, paragraphLayoutStyleXml } from "../src/services/export-odt.js";
import { templateV2ToEpubCss } from "../src/services/export-template-v2-css.js";
import { resolveExportTemplateV2 } from "../src/services/export-templates-custom.js";
import { EXPORT_TEMPLATES } from "../src/utils/export-templates.js";
import { extractSectionsByRoles } from "../src/services/content-section-extraction.js";
import { renderContentCollectionMarkdown } from "../src/services/content-collection-render.js";
import { applyContentVariant } from "../src/services/content-variant-render.js";
import {
  SOURCE_BLOCK_PATH_ATTR,
  SOURCE_PATH_ATTR,
  SOURCE_QUESTION_INDEX_ATTR,
  SOURCE_START_LINE_ATTR,
  applyBlockSourceMarkers,
  applySingleFileBlockSourceMarkers,
  applySourceMarkers,
} from "../src/views/preview-source-map.js";
import { previewTemplateCss } from "../src/views/preview-view.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { exportPandocPackageWithScope } from "../src/services/compile-export.js";

const REPO = resolve(process.cwd());

/* Minimal fake DOM node for Node-only tests (DOCX / ODT / source-map / variant). */
class FakeNode {
  constructor(tagName, text = "", attrs = {}) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this._text = text;
    this.parentElement = null;
    this.children = [];
    this._attrs = new Map(Object.entries(attrs));
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text;
  }
  set textContent(v) {
    this.children = [];
    this._text = String(v);
  }
  get childNodes() {
    if (this.children.length) return this.children;
    return this._text ? [{ nodeType: 3, nodeValue: this._text, textContent: this._text }] : [];
  }
  get className() {
    return this._attrs.get("class") || "";
  }
  set className(v) {
    this._attrs.set("class", v);
  }
  get classList() {
    const tokens = () => (this._attrs.get("class") || "").split(/\s+/).filter(Boolean);
    return {
      contains: (name) => tokens().includes(name),
      add: (...names) => {
        const set = new Set(tokens());
        for (const name of names) set.add(name);
        this._attrs.set("class", [...set].join(" "));
      },
      remove: (...names) => {
        const set = new Set(tokens());
        for (const name of names) set.delete(name);
        this._attrs.set("class", [...set].join(" "));
      },
    };
  }
  get nextElementSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
  }
  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }
  setAttribute(name, value) {
    this._attrs.set(name, String(value));
  }
  removeAttribute(name) {
    this._attrs.delete(name);
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  querySelectorAll(selector) {
    const selectors = selector.split(",").map((s) => s.trim());
    const matchOne = (el, sel) => {
      if (sel.includes(".")) {
        const parts = sel.split(".").filter(Boolean);
        return parts.every((cls) => el.classList.contains(cls));
      }
      return el.tagName.toLowerCase() === sel.toLowerCase();
    };
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (selectors.some((sel) => matchOne(child, sel))) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function makeFakeElement(tag, opts = {}) {
  const attrs = { ...(opts.attrs || {}) };
  if (opts.classes?.length) attrs.class = opts.classes.join(" ");
  const node = new FakeNode(tag, opts.text || "", attrs);
  for (const child of opts.children || []) node.appendChild(child);
  return node;
}

/* ========================= B3: documentMediaGroupAfter ========================= */
test("Lot 1 (B3): documentMediaGroupAfter ignores manual page break boundaries", () => {
  const h2 = makeFakeElement("h2", { text: "Activité" });
  const intro = makeFakeElement("p", { text: "Introduction" });
  const introBreak = makeFakeElement("p", { text: "Introduction", classes: ["feuillets-page-break-before"] });
  const media = makeFakeElement("div", { classes: ["feuillets-doc-media-block"] });
  const mediaBreak = makeFakeElement("div", { classes: ["feuillets-doc-media-block", "feuillets-page-break-before"] });

  assert.ok(documentMediaGroupAfter(h2, [media]));
  assert.equal(documentMediaGroupAfter(h2, [mediaBreak]), null);
  assert.ok(documentMediaGroupAfter(h2, [intro, media]));
  assert.equal(documentMediaGroupAfter(h2, [introBreak, media]), null);
  assert.equal(documentMediaGroupAfter(h2, [intro, mediaBreak]), null);
});

/* ========================= B8: Pandoc zero marker leak ========================= */
test("Lot 1 (B8): stripDocumentLayoutMarkers strips all internal tokens and Pandoc ZIP leaks none", async () => {
  const md = "Intro.\n\n> [!questions]\n> 1. Expliquez.\n\nParagraphe ciblé.";
  const qStart = md.indexOf("> 1. Expliquez.");
  const pStart = md.indexOf("Paragraphe ciblé.");
  const qAnchor = createSourceAnchor(md, qStart, qStart + "> 1. Expliquez.".length);
  const pAnchor = createSourceAnchor(md, pStart, pStart + "Paragraphe ciblé.".length);
  assert.ok(qAnchor && pAnchor);

  const injected = injectDocumentLayoutMarkers(md, [
    { id: "a", file: "Chapitre.md", kind: "answer-lines", anchor: qAnchor, lines: 4 },
    { id: "b", file: "Chapitre.md", kind: "page-break-before", anchor: pAnchor },
    { id: "c", file: "Chapitre.md", kind: "paragraph-layout", anchor: pAnchor, alignment: "center", spacingAfterPt: 12 },
  ]);
  assert.match(injected, /FEUILLETS_LAYOUT_/);
  assert.equal(stripDocumentLayoutMarkers(injected), md);

  // End-to-end Pandoc package export with persisted layout.json overrides
  const volume = new TFolder("Projet");
  const root = new TFolder("Projet/Manuscrit");
  const scene = new TFile("Projet/Manuscrit/Chapitre.md", md);
  volume.children = [root]; root.parent = volume; root.children = [scene]; scene.parent = root;
  const { vault } = createFakeVault([volume, root, scene]);
  vault.cachedRead = vault.read;
  vault.modifyBinary = async (file, buf) => { file.content = buf; };
  const origCreateBinary = vault.createBinary.bind(vault);
  vault.createBinary = async (p, buf) => {
    const f = await origCreateBinary(p, "");
    f.content = buf;
    return f;
  };
  const app = {
    vault,
    metadataCache: {
      getFileCache: () => ({}),
      getFirstLinkpathDest: () => null,
    },
  };
  const settings = { ...DEFAULT_SETTINGS, projectFolder: root.path };
  await saveLayoutStore(app, settings, {
    version: 2,
    overrides: [
      { id: "a", file: "Chapitre.md", kind: "answer-lines", anchor: qAnchor, lines: 4 },
      { id: "b", file: "Chapitre.md", kind: "page-break-before", anchor: pAnchor },
      { id: "c", file: "Chapitre.md", kind: "paragraph-layout", anchor: pAnchor, alignment: "center" },
    ],
  });

  const writtenPath = await exportPandocPackageWithScope(app, settings, { type: "project", projectRoot: root.path }, "Manuscript");
  assert.ok(writtenPath);
  const zipFile = app.vault.getAbstractFileByPath(writtenPath);
  assert.ok(zipFile);
  const zip = await JSZip.loadAsync(zipFile.content);
  const manuscriptMd = await zip.file("manuscript.md").async("string");
  assert.doesNotMatch(manuscriptMd, /FEUILLETS_LAYOUT_/);
  assert.match(manuscriptMd, /Paragraphe ciblé\./);
  assert.match(manuscriptMd, /1\. Expliquez\./);
});

/* ========================= B9: 0 answer lines + LayoutDirectiveModal ========================= */
test("Lot 1 (B9): answer-lines allows 0 and LayoutDirectiveModal initializes space unit to lh", async () => {
  const md = "> [!questions]\n> 1. Première question.\n> 2. Deuxième question.";
  const q1Start = md.indexOf("> 1. Première question.");
  const q1Anchor = createSourceAnchor(md, q1Start, q1Start + "> 1. Première question.".length);
  assert.ok(q1Anchor);

  assert.equal(validateLayoutStore({
    version: 2,
    overrides: [{ id: "z", file: "Cours.md", kind: "answer-lines", anchor: q1Anchor, lines: 0 }],
  }), true);
  assert.equal(validateLayoutStore({
    version: 2,
    overrides: [{ id: "neg", file: "Cours.md", kind: "answer-lines", anchor: q1Anchor, lines: -1 }],
  }), false);

  const volume = new TFolder("Projet");
  const root = new TFolder("Projet/Manuscrit");
  const file = new TFile("Projet/Manuscrit/Cours.md", md);
  volume.children = [root]; root.parent = volume; root.children = [file]; file.parent = root;
  const { vault } = createFakeVault([volume, root, file]);
  const app = { vault };
  const settings = { projectFolder: root.path };

  await applyDocumentLayoutChanges(app, settings, root.path, file, md, { questionAnchor: q1Anchor }, {
    question: { mode: "lines", lines: 0 },
    pagination: false,
  });
  const saved = await loadLayoutStore(app, settings);
  assert.equal(saved.overrides.length, 1);
  assert.equal(saved.overrides[0].kind, "answer-lines");
  assert.equal(saved.overrides[0].lines, 0);
  assert.ok(layoutFilePath(app, settings));

  // Verify LayoutDirectiveModal initializes unit="lh" when switching to "space" and syncs typed values
  let applied = null;
  const modal = new LayoutDirectiveModal(
    app,
    { block: { kind: "blockquote", start: 0, end: 2, startOffset: 0, endOffset: md.length, anchor: q1Anchor }, question: { anchor: { start: 1, end: 1, startOffset: q1Start, endOffset: q1Start + 23 } }, pagination: false },
    { question: { mode: "default" }, pagination: false },
    async (next) => { applied = next; },
  );
  // Minimal modal DOM harness compatible with Obsidian stub Setting
  const dropdownCallbacks = [];
  let textCallback = null;
  let applyClick = null;
  modal.contentEl = {
    createEl: (_tag, opts) => ({
      addEventListener: (_evt, cb) => { if (opts?.cls === "mod-cta") applyClick = cb; },
    }),
    createDiv: () => ({
      createEl: (_tag, opts) => ({
        addEventListener: (_evt, cb) => { if (opts?.cls === "mod-cta") applyClick = cb; },
      }),
    }),
    empty: () => {},
  };
  // Patch questionSection by exercising real Setting callbacks through obsidian stub
  const origSetting = (await import("obsidian")).Setting;
  const origDrop = origSetting.prototype.addDropdown;
  const origText = origSetting.prototype.addText;
  origSetting.prototype.addDropdown = function (cb) {
    const d = { addOption: () => d, setValue: () => d, onChange: (fn) => { dropdownCallbacks.push(fn); return d; } };
    cb(d);
    return this;
  };
  origSetting.prototype.addText = function (cb) {
    const t = { setPlaceholder: () => t, setValue: () => t, onChange: (fn) => { textCallback = fn; return t; } };
    cb(t);
    return this;
  };
  try {
    modal.onOpen();
    // User types "25" first, THEN switches mode to "space" without touching unit dropdown
    textCallback("25");
    dropdownCallbacks[0]("space");
    applyClick();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(applied.question, { mode: "space", amount: 25, unit: "lh" });
    // User switches to "lines" and enters "0"
    dropdownCallbacks[0]("lines");
    textCallback("0");
    applyClick();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(applied.question.mode, "lines");
    assert.equal(applied.question.lines, 0);
  } finally {
    origSetting.prototype.addDropdown = origDrop;
    origSetting.prototype.addText = origText;
  }
});

/* ========================= B11: DOCX callout page break, titles, intra-question keepNext ========================= */
test("Lot 1 (B11): DOCX propagates page-break-before on callouts, renders explicit titles, and keeps answer lines together", async () => {
  const titleInner = makeFakeElement("div", { classes: ["callout-title-inner"], text: "Document 1 — Serment" });
  const titleWrap = makeFakeElement("div", { classes: ["callout-title"], children: [titleInner] });
  const line1 = makeFakeElement("span", { classes: ["feuillets-answer-line"] });
  const line2 = makeFakeElement("span", { classes: ["feuillets-answer-line"] });
  const line3 = makeFakeElement("span", { classes: ["feuillets-answer-line"] });
  const li = makeFakeElement("li", { text: "", children: [] });
  li.childNodes; // exercise getter
  const liObj = {
    nodeType: 1,
    tagName: "LI",
    childNodes: [{ nodeType: 3, nodeValue: "Analysez le texte." }, line1, line2, line3],
    children: [line1, line2, line3],
    textContent: "Analysez le texte.",
    getAttribute: () => null,
    classList: { contains: () => false },
    querySelector: () => null,
  };
  const ol = makeFakeElement("ol", { children: [liObj] });
  const content = makeFakeElement("div", { classes: ["callout-content"], children: [ol] });
  const callout = makeFakeElement("div", {
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions", "feuillets-role-title-explicit", "feuillets-page-break-before"],
    children: [titleWrap, content],
  });

  const blocks = blockToParagraphs(callout, new Map(), EXPORT_TEMPLATES.documentSimple, {}, new Map());
  const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: blocks }] })));
  const xml = await zip.file("word/document.xml").async("string");
  const paragraphs = xml.match(/<w:p>[\s\S]*?<\/w:p>/g) || [];
  // Paragraph 0: explicit title with pageBreakBefore + keepNext
  assert.match(paragraphs[0], /Document 1 — Serment/);
  assert.match(paragraphs[0], /<w:pageBreakBefore\/>/);
  assert.match(paragraphs[0], /<w:keepNext\/>/);
  // Paragraph 1: question text with keepNext
  assert.match(paragraphs[1], /Analysez le texte\./);
  assert.match(paragraphs[1], /<w:keepNext\/>/);
  // Answer lines 1 and 2 have keepNext; last answer line 3 does not
  assert.match(paragraphs[2], /<w:keepNext\/>/);
  assert.match(paragraphs[3], /<w:keepNext\/>/);
  assert.doesNotMatch(paragraphs[4], /<w:keepNext\/>/);

  // Auto-title on questions is skipped while pageBreakBefore still propagates to first list item
  const autoCallout = makeFakeElement("div", {
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions", "feuillets-role-title-auto", "feuillets-page-break-before"],
    children: [
      makeFakeElement("div", { classes: ["callout-title"], children: [makeFakeElement("div", { classes: ["callout-title-inner"], text: "Questions" })] }),
      makeFakeElement("div", { classes: ["callout-content"], children: [makeFakeElement("ol", { children: [liObj] })] }),
    ],
  });
  const autoBlocks = blockToParagraphs(autoCallout, new Map(), EXPORT_TEMPLATES.documentSimple, {}, new Map());
  const autoZip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: autoBlocks }] })));
  const autoXml = await autoZip.file("word/document.xml").async("string");
  assert.doesNotMatch(autoXml, />Questions</);
  assert.match(autoXml, /<w:pageBreakBefore\/>/);
});

/* ========================= B10 + B12: ODT valid page breaks, parent inheritance, answers & EPUB figure ========================= */
test("Lot 1 (B10 & B12): ODT emits valid automatic page-break styles, preserves parent styles, renders answers; EPUB keeps figure together", async () => {
  const paragraphStyles = new Map();
  const answerStyles = new Map();
  const opts = { paragraphStyles, answerStyles, bodyFontSizePt: 11, bodyLineHeight: 1.4 };

  // Heading with page-break-before: NO invalid fo:break-before on <text:h>
  const h2 = makeFakeElement("h2", { classes: ["feuillets-page-break-before"], text: "Chapitre II" });
  const h2Xml = domToOdtContent(h2, opts);
  assert.doesNotMatch(h2Xml, /<text:h[^>]*fo:break-before/);
  const h2StyleName = /text:style-name="([^"]+)"/.exec(h2Xml)?.[1];
  assert.ok(h2StyleName && paragraphStyles.has(h2StyleName));
  const h2StyleXml = paragraphLayoutStyleXml(h2StyleName, paragraphStyles.get(h2StyleName));
  assert.match(h2StyleXml, /style:parent-style-name="Heading_20_2"/);
  assert.match(h2StyleXml, /fo:break-before="page"/);

  // Image paragraph with page-break-before preserves parent FeuilletsImage
  const imgP = makeFakeElement("p", {
    classes: ["feuillets-page-break-before"],
    children: [makeFakeElement("img", { attrs: { src: "a.png", alt: "A" } })],
  });
  const imgXml = domToOdtContent(imgP, opts);
  const imgStyleName = /text:style-name="([^"]+)"/.exec(imgXml)?.[1];
  const imgStyleXml = paragraphLayoutStyleXml(imgStyleName, paragraphStyles.get(imgStyleName));
  assert.match(imgStyleXml, /style:parent-style-name="FeuilletsImage"/);

  // Callout with page-break-before & answer lines/spaces
  const callout = makeFakeElement("div", {
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions", "feuillets-page-break-before"],
    children: [
      makeFakeElement("div", {
        classes: ["callout-content"],
        children: [
          makeFakeElement("ol", {
            children: [
              makeFakeElement("li", {
                children: [
                  makeFakeElement("span", { text: "Question 1" }),
                  makeFakeElement("span", { classes: ["feuillets-answer-line"] }),
                  makeFakeElement("span", { classes: ["feuillets-answer-space"], attrs: { style: "height: 20mm;" } }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
  const calloutXml = domToOdtContent(callout, opts);
  assert.equal(answerStyles.size, 2);
  assert.match(calloutXml, /FeuilletsAnswer1/);
  assert.match(calloutXml, /FeuilletsAnswer2/);
  // First list item got a break style
  assert.ok([...paragraphStyles.values()].some((s) => s.parent === "P1" && s.pageBreak));

  // EPUB CSS keeps figure atomic and contains zero fixed px in DOCUMENT_LAYOUT_EXPORT_CSS
  const v2 = await resolveExportTemplateV2({}, { exportTemplate: "classique" }, "classique");
  const epubCss = templateV2ToEpubCss(v2) + DOCUMENT_LAYOUT_EXPORT_CSS;
  assert.match(epubCss, /figure \{[^}]*break-inside: avoid/);
  assert.match(epubCss, /\.feuillets-answer-line \{[^}]*display: block/);
  assert.doesNotMatch(DOCUMENT_LAYOUT_EXPORT_CSS, /:\s*\d+px/);
});

/* ========================= B13: Source-map fail-closed & question indexing ========================= */
test("Lot 1 (B13): applyBlockSourceMarkers stops at next FEUILLETS-SRC marker, indexes questions, and single-file mapping fails closed", () => {
  const dom = makeFakeElement("div", {
    children: [
      makeFakeElement("p", { text: "FEUILLETS-SRC:a.md" }),
      makeFakeElement("p", { text: "Bloc extrait A" }),
      makeFakeElement("p", { text: "FEUILLETS-SRC:b.md" }),
      makeFakeElement("div", {
        classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions"],
        children: [
          makeFakeElement("div", {
            classes: ["callout-content"],
            children: [
              makeFakeElement("ol", {
                children: [
                  makeFakeElement("li", { text: "Q1" }),
                  makeFakeElement("li", { text: "Q2" }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
  const blocksByPath = new Map([
    ["a.md", {
      leadingSkip: 0,
      sections: [
        { start: { line: 0, col: 0 }, end: { line: 0, col: 10 } },
        { start: { line: 2, col: 0 }, end: { line: 2, col: 10 } },
      ],
    }],
    ["b.md", {
      leadingSkip: 0,
      sections: [
        { start: { line: 0, col: 0 }, end: { line: 3, col: 10 } },
      ],
    }],
  ]);
  applyBlockSourceMarkers(dom, blocksByPath);
  // Sheet A had fewer DOM blocks than sections -> fail-closed, never bleeds into Sheet B's marker!
  assert.equal(dom.children[1].getAttribute(SOURCE_BLOCK_PATH_ATTR), null);
  assert.equal(dom.children[2].getAttribute(SOURCE_BLOCK_PATH_ATTR), null);
  // Sheet B mapped cleanly + top-level questions indexed
  assert.equal(dom.children[3].getAttribute(SOURCE_BLOCK_PATH_ATTR), "b.md");
  const lis = dom.children[3].querySelectorAll("li");
  assert.equal(lis[0].getAttribute(SOURCE_QUESTION_INDEX_ATTR), "0");
  assert.equal(lis[1].getAttribute(SOURCE_QUESTION_INDEX_ATTR), "1");

  // Variant emptying a sheet: applySourceMarkers never steals the next sheet's FEUILLETS-SRC marker
  const emptied = makeFakeElement("div", {
    children: [
      makeFakeElement("p", { text: "FEUILLETS-SRC:empty.md" }),
      makeFakeElement("p", { text: "FEUILLETS-SRC:next.md" }),
      makeFakeElement("p", { text: "Contenu réel" }),
    ],
  });
  const found = applySourceMarkers(emptied);
  assert.deepEqual(found, ["next.md"]);
  assert.equal(emptied.children.length, 1);
  assert.equal(emptied.children[0].getAttribute(SOURCE_PATH_ATTR), "next.md");

  // Single-file fail-closed mapping
  const single = makeFakeElement("div", {
    children: [makeFakeElement("p", { text: "Un" }), makeFakeElement("p", { text: "Deux" })],
  });
  applySingleFileBlockSourceMarkers(single, "scene.md", {
    leadingSkip: 0,
    sections: [{ start: { line: 0, col: 0 }, end: { line: 0, col: 2 } }],
  });
  assert.equal(single.children[0].getAttribute(SOURCE_BLOCK_PATH_ATTR), null); // count mismatch -> fail-closed
  applySingleFileBlockSourceMarkers(single, "scene.md", {
    leadingSkip: 0,
    sections: [
      { start: { line: 0, col: 0 }, end: { line: 0, col: 2 } },
      { start: { line: 2, col: 0 }, end: { line: 2, col: 4 } },
    ],
  });
  assert.equal(single.children[0].getAttribute(SOURCE_BLOCK_PATH_ATTR), "scene.md");
  assert.equal(single.children[1].getAttribute(SOURCE_START_LINE_ATTR), "2");
});

/* ========================= B14: pipe in paragraph + variants/extractions/collections directives ========================= */
test("Lot 1 (B14): pipe in multi-line paragraph stays ordinary; extractions, collections and variants preserve directives", () => {
  const mdPipe = "Ligne 1.\nLigne 2 avec [[Révolution|la Révolution française]].";
  const blocks = documentLayoutBlocks(mdPipe);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].kind, "paragraph");
  assert.equal(isOrdinaryLayoutParagraph(mdPipe, blocks[0]), true);

  const mdTable = "| A | B |\n| --- | --- |\n| 1 | 2 |";
  const tableBlocks = documentLayoutBlocks(mdTable);
  assert.equal(tableBlocks.length, 1);
  assert.equal(tableBlocks[0].kind, "table");

  // Extraction keeps page-break-before on section heading and does not leak next heading's break
  const mdExtract = "# Intro\n\nTexte.\n\n## Activité 1\n\n> [!questions]\n> 1. Pourquoi ?\n\n## Activité 2\n\nAutre.";
  const h1Start = mdExtract.indexOf("## Activité 1");
  const h2Start = mdExtract.indexOf("## Activité 2");
  const injected = injectDocumentLayoutMarkers(mdExtract, [
    { id: "1", file: "a.md", kind: "page-break-before", anchor: createSourceAnchor(mdExtract, h1Start, h1Start + "## Activité 1".length) },
    { id: "2", file: "a.md", kind: "page-break-before", anchor: createSourceAnchor(mdExtract, h2Start, h2Start + "## Activité 2".length) },
  ]);
  const extracted = extractSectionsByRoles(injected, ["questions"]);
  assert.equal(extracted.length, 1);
  assert.match(extracted[0].markdown, /^FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE\n\n## Activité 1/);
  assert.doesNotMatch(extracted[0].markdown, /## Activité 2/);
  assert.equal((extracted[0].markdown.match(/FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE/g) || []).length, 1);

  // Collection preserves preceding layout markers
  const mdCollect = "## Séance\n\n> [!source]\n> Texte source.\n\n> [!questions]\n> 1. Question ?";
  const srcStart = mdCollect.indexOf("> [!source]");
  const srcEnd = mdCollect.indexOf("\n\n> [!questions]");
  const injectedCollect = injectDocumentLayoutMarkers(mdCollect, [
    { id: "c1", file: "a.md", kind: "page-break-before", anchor: createSourceAnchor(mdCollect, srcStart, srcEnd) },
  ]);
  const collected = renderContentCollectionMarkdown(injectedCollect, { id: "col", name: "Sources", roles: ["source"] });
  assert.ok(collected);
  assert.match(collected, /FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE\n\n> \[!source\]/);

  // Variant preserves page-break-before on surviving blocks while removing excluded roles
  const variantDom = makeFakeElement("div", {
    children: [
      makeFakeElement("div", { classes: ["callout", "feuillets-semantic-role", "feuillets-role-solution"], text: "Corrigé" }),
      makeFakeElement("div", { classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions", "feuillets-page-break-before"], text: "Questions" }),
    ],
  });
  applyContentVariant(variantDom, { id: "eleve", name: "Élève", excludedRoles: ["solution"], questionAnswerSpace: "keep" });
  assert.equal(variantDom.children.length, 1);
  assert.equal(variantDom.children[0].classList.contains("feuillets-page-break-before"), true);
});

/* ========================= B15: previewTemplateCss, Platform.isMobile, lineAtEditorContext ========================= */
test("Lot 1 (B15): previewTemplateCss includes DOCUMENT_LAYOUT_EXPORT_CSS, submenu respects Platform.isMobile, and lineAtEditorContext falls back safely", () => {
  const css = previewTemplateCss(EXPORT_TEMPLATES.classique);
  assert.match(css, /\.feuillets-page-break-before/);
  assert.match(css, /\.feuillets-answer-line/);
  assert.match(css, /p\.feuillets-paragraph-alignment-center/);

  // Mobile platform forces flat menu instead of calling setSubmenu()
  const prevMobile = Platform.isMobile;
  Platform.isMobile = true;
  let submenuCalled = false;
  const titles = [];
  const fakeMenu = {
    addItem(cb) {
      const item = {
        setTitle(t) { titles.push(t); return item; },
        setIcon() { return item; },
        setDisabled() { return item; },
        setChecked() { return item; },
        onClick() { return item; },
        setSubmenu() { submenuCalled = true; return fakeMenu; },
      };
      cb(item);
    },
  };
  try {
    buildLayoutDirectiveMenu(fakeMenu, false, { pageBreak: async () => {}, answer: () => {} }, false);
    assert.equal(submenuCalled, false);
    assert.ok(titles.length >= 1);
  } finally {
    Platform.isMobile = prevMobile;
  }

  // lineAtEditorContext uses cursor fallback when coords/cm absent
  const line = lineAtEditorContext({ getCursor: () => ({ line: 4, ch: 0 }), getValue: () => "a\nb\nc\nd\ne" }, null);
  assert.equal(line, 4);
});

/* ========================= Chromium headless: B1, B2, B4, B5, B6, B7, B10, B15 (cloneTextFragment) ========================= */
test("Lot 1 (Chromium): B1, B2, B4, B5, B6, B7, B10 and B15 pagination geometry verified in real Chromium", async () => {
  const entry = `
    export { applyDocumentLayoutMarkers, DOCUMENT_LAYOUT_EXPORT_CSS } from "${REPO}/src/services/document-layout.ts";
    export { composeDocumentMedia } from "${REPO}/src/services/export-render.ts";
    export { paginateDom, cloneTextFragment } from "${REPO}/src/services/pagination-engine.ts";
    export { templateToCss, EXPORT_TEMPLATES } from "${REPO}/src/utils/export-templates.ts";
  `;
  const bundle = await build({
    stdin: { contents: entry, resolveDir: REPO, loader: "ts" },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Lot1",
    platform: "browser",
    alias: { obsidian: resolve(REPO, "test/obsidian-runtime-stub.mjs") },
  });

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
    await page.setContent("<!doctype html><html><head></head><body></body></html>");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    const out = await page.evaluate(() => {
      const L = globalThis.Lot1;
      window.createDiv = (opts) => { const el = document.createElement("div"); if (opts?.cls) el.className = opts.cls; return el; };
      window.createSpan = (opts) => { const el = document.createElement("span"); if (opts?.cls) el.className = opts.cls; return el; };
      window.createEl = (tag, opts) => { const el = document.createElement(tag); if (opts?.cls) el.className = opts.cls; if (opts?.text) el.textContent = opts.text; return el; };
      const svg = (w, h) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#64748b"/></svg>`)}`;
      const docCss = L.templateToCss(L.EXPORT_TEMPLATES.documentSimple) + "\n" + L.DOCUMENT_LAYOUT_EXPORT_CSS;
      const classicCss = L.templateToCss(L.EXPORT_TEMPLATES.classique) + "\n" + L.DOCUMENT_LAYOUT_EXPORT_CSS;
      const a4 = { widthPx: 642, heightPx: 933, fontFamily: "Arial", fontSizePt: 11, lineHeight: 1.4, textAlign: "left" };

      // B1: page-break-before on image and <hr>
      const b1Root = document.createElement("div");
      b1Root.innerHTML = `<p>Intro</p><p>FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE</p><p><img src="${svg(300, 200)}"></p><p>FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE</p><hr><p>Suite</p>`;
      L.applyDocumentLayoutMarkers(b1Root);
      const b1Classes = Array.from(b1Root.children).map((el) => `${el.tagName}:${el.className}`);

      // B2: composeDocumentMedia respects page-break-before on portrait neighbor, landscape-context, and role pair
      const b2Port = document.createElement("div");
      b2Port.innerHTML = `<p><img src="${svg(300, 450)}"></p><p class="feuillets-page-break-before">Page 2</p>`;
      L.composeDocumentMedia(b2Port, new Map([[b2Port.querySelector("img"), { width: 300, height: 450 }]]));
      const b2PortPages = L.paginateDom(Array.from(b2Port.children), { ...a4, css: docCss }).length;

      const b2Land = document.createElement("div");
      b2Land.innerHTML = `<p><img src="${svg(600, 320)}"></p><p class="feuillets-page-break-before">Page 2</p><ol><li>Un</li><li>Deux</li></ol>`;
      L.composeDocumentMedia(b2Land, new Map([[b2Land.querySelector("img"), { width: 600, height: 320 }]]));
      const b2LandPages = L.paginateDom(Array.from(b2Land.children), { ...a4, css: docCss }).length;

      const b2Pair = document.createElement("div");
      b2Pair.innerHTML = `<p><img src="${svg(600, 320)}"></p><div class="callout feuillets-semantic-role feuillets-role-questions feuillets-page-break-before"><div class="callout-content"><ol><li>Q1</li></ol></div></div>`;
      L.composeDocumentMedia(b2Pair, new Map([[b2Pair.querySelector("img"), { width: 600, height: 320 }]]));
      const b2PairPages = L.paginateDom(Array.from(b2Pair.children), { ...a4, css: docCss }).length;

      // B4: explicit width="180" honored in document profile
      const b4Host = document.createElement("div");
      b4Host.style.width = "642px";
      const b4Style = document.createElement("style");
      b4Style.textContent = docCss;
      const b4Body = document.createElement("div");
      b4Body.innerHTML = `<p><img id="l" src="${svg(800, 400)}" width="180"></p><h3>S</h3><p><img id="p" src="${svg(400, 800)}" width="180"></p><p>Texte</p>`;
      L.composeDocumentMedia(b4Body, new Map([
        [b4Body.querySelector("#l"), { width: 180, height: 90 }],
        [b4Body.querySelector("#p"), { width: 180, height: 360 }],
      ]));
      b4Host.append(b4Style, b4Body);
      document.body.append(b4Host);
      const b4Widths = {
        landscape: Math.round(b4Body.querySelector("#l").getBoundingClientRect().width),
        portrait: Math.round(b4Body.querySelector("#p").getBoundingClientRect().width),
      };
      b4Host.remove();

      // B5 & B7: no nested portrait inside pair, oversized pair falls back, oversized [!questions] splits cleanly
      let qItems = "";
      for (let i = 1; i <= 10; i++) {
        qItems += `<li>Question ${i} sur 1789.<span class="feuillets-answer-line"></span><span class="feuillets-answer-line"></span><span class="feuillets-answer-line"></span></li>`;
      }
      const b5Root = document.createElement("div");
      b5Root.innerHTML = `<h2>Activité</h2><p><img src="${svg(300, 450)}"></p><p>Consigne.</p><div class="callout feuillets-semantic-role feuillets-role-questions"><div class="callout-title"><div class="callout-title-inner">Questions</div></div><div class="callout-content"><ol>${qItems}</ol></div></div>`;
      L.composeDocumentMedia(b5Root, new Map([[b5Root.querySelector("img"), { width: 300, height: 450 }]]));
      const b5Nested = Boolean(b5Root.querySelector(".feuillets-document-media-role-pair .feuillets-doc-media-portrait"));
      const b5Pages = L.paginateDom(Array.from(b5Root.children), { ...a4, css: docCss });
      const b5Oversized = b5Pages.some((p) => p.bodyNodes.some((n) => n.getAttribute("data-pagination-oversized") === "true"));
      const b5Starts = b5Pages.flatMap((p) => p.bodyNodes).flatMap((n) => Array.from(n.querySelectorAll("ol")).map((ol) => ol.getAttribute("start") || "1"));
      const b5TotalLis = b5Pages.flatMap((p) => p.bodyNodes).reduce((sum, n) => sum + n.querySelectorAll("li").length, 0);

      // B5 direct oversized media-role pair (landscape + long [!questions]) falls back and unpacks
      const b5PairRoot = document.createElement("div");
      b5PairRoot.innerHTML = `<p><img src="${svg(600, 350)}"></p><div class="callout feuillets-semantic-role feuillets-role-questions"><div class="callout-content"><ol>${qItems}</ol></div></div>`;
      L.composeDocumentMedia(b5PairRoot, new Map([[b5PairRoot.querySelector("img"), { width: 600, height: 350 }]]));
      const b5PairWasPaired = Boolean(b5PairRoot.querySelector(".feuillets-document-media-role-pair-side"));
      const b5PairPages = L.paginateDom(Array.from(b5PairRoot.children), { ...a4, css: docCss });
      const b5PairOversized = b5PairPages.some((p) => p.bodyNodes.some((n) => n.getAttribute("data-pagination-oversized") === "true"));

      // B6: portrait does not swallow second image
      const b6Root = document.createElement("div");
      b6Root.innerHTML = `<p><img id="i1" src="${svg(300, 450)}"></p><p><img id="i2" src="${svg(600, 320)}"></p>`;
      L.composeDocumentMedia(b6Root, new Map([
        [b6Root.querySelector("#i1"), { width: 300, height: 450 }],
        [b6Root.querySelector("#i2"), { width: 600, height: 320 }],
      ]));
      const b6Swallowed = Boolean(b6Root.querySelector(".feuillets-doc-media-content #i2"));

      // B10: answer lines & spaces render as block on non-document profile
      const b10Host = document.createElement("div");
      b10Host.style.width = "600px";
      const b10Style = document.createElement("style");
      b10Style.textContent = classicCss;
      const b10Body = document.createElement("div");
      b10Body.innerHTML = `<ol><li class="feuillets-answer-custom">Q1<span class="feuillets-answer-line"></span><span class="feuillets-answer-space" style="height: 30mm;"></span></li></ol>`;
      b10Host.append(b10Style, b10Body);
      document.body.append(b10Host);
      const b10 = {
        lineDisplay: getComputedStyle(b10Body.querySelector(".feuillets-answer-line")).display,
        spaceDisplay: getComputedStyle(b10Body.querySelector(".feuillets-answer-space")).display,
        spaceHeight: Math.round(b10Body.querySelector(".feuillets-answer-space").getBoundingClientRect().height),
      };
      b10Host.remove();

      // B15: cloneTextFragment strips data-source-path on continuation fragment while keeping data-source-block-path
      const para = document.createElement("p");
      para.setAttribute("data-source-path", "a.md");
      para.setAttribute("data-source-block-path", "a.md");
      para.textContent = "Bonjour le monde entier";
      const firstFrag = L.cloneTextFragment(para, 0, 10);
      const contFrag = L.cloneTextFragment(para, 10, para.textContent.length);
      const b15Frag = {
        firstHasSourcePath: firstFrag.hasAttribute("data-source-path"),
        contHasSourcePath: contFrag.hasAttribute("data-source-path"),
        contHasBlockPath: contFrag.hasAttribute("data-source-block-path"),
      };

      return { b1Classes, b2PortPages, b2LandPages, b2PairPages, b4Widths, b5Nested, b5Oversized, b5Starts, b5TotalLis, b5PairWasPaired, b5PairOversized, b6Swallowed, b10, b15Frag };
    });

    assert.deepEqual(out.b1Classes, ["P:", "P:feuillets-page-break-before", "HR:feuillets-page-break-before", "P:"]);
    assert.equal(out.b2PortPages, 2);
    assert.equal(out.b2LandPages, 2);
    assert.equal(out.b2PairPages, 2);
    assert.deepEqual(out.b4Widths, { landscape: 180, portrait: 180 });
    assert.equal(out.b5Nested, false);
    assert.equal(out.b5Oversized, false);
    assert.equal(out.b5TotalLis, 10);
    assert.ok(out.b5Starts.length >= 2 && out.b5Starts[0] === "1" && Number(out.b5Starts[1]) > 1);
    assert.equal(out.b5PairWasPaired, true);
    assert.equal(out.b5PairOversized, false);
    assert.equal(out.b6Swallowed, false);
    assert.equal(out.b10.lineDisplay, "block");
    assert.equal(out.b10.spaceDisplay, "block");
    assert.ok(out.b10.spaceHeight >= 110);
    assert.deepEqual(out.b15Frag, { firstHasSourcePath: true, contHasSourcePath: false, contHasBlockPath: true });
  } finally {
    await browser.close();
  }
});
