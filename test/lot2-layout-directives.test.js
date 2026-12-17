import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import { build } from "esbuild";
import { chromium } from "playwright";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { createSourceAnchor } from "../src/services/source-anchor.js";
import {
  DOCUMENT_LAYOUT_EXPORT_CSS,
  applyPandocDocumentLayoutMarkers,
  documentLayoutBlocks,
  imageLayoutPropertiesOf,
  injectDocumentLayoutMarkers,
  stripDocumentLayoutMarkers,
} from "../src/services/document-layout.js";
import {
  duplicateLayoutForFile,
  emptyLayoutStore,
  loadLayoutStore,
  mergeLayoutForFiles,
  remapLayoutAfterRename,
  saveLayoutStore,
  splitLayoutForFiles,
  validateLayoutStore,
} from "../src/services/layout-store.js";
import {
  applyImageLayoutChange,
  documentLayoutValuesForTarget,
  resetBlockLayoutOverrides,
  toggleDocumentLayoutKeepWithNext,
  updateImageLayoutOverride,
} from "../src/services/document-layout-actions.js";
import { fitDocxImage } from "../src/services/docx-page-layout.js";
import { blockToParagraphs } from "../src/services/docx-blocks.js";
import { domToOdtContent, paragraphLayoutStyleXml } from "../src/services/export-odt.js";
import { templateV2ToEpubCss } from "../src/services/export-template-v2-css.js";
import { resolveExportTemplateV2 } from "../src/services/export-templates-custom.js";
import { EXPORT_TEMPLATES } from "../src/utils/export-templates.js";
import { extractSectionsByRoles } from "../src/services/content-section-extraction.js";
import { renderContentCollectionMarkdown } from "../src/services/content-collection-render.js";
import { applyContentVariant } from "../src/services/content-variant-render.js";
import { exportPandocPackageWithScope } from "../src/services/compile-export.js";

const REPO = resolve(process.cwd());
const ONE_PX_PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
);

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
  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }
  setAttribute(name, value) {
    this._attrs.set(name, String(value));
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
      if (sel.includes(".")) return sel.split(".").filter(Boolean).every((cls) => el.classList.contains(cls));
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

function fakeEl(tag, opts = {}) {
  const attrs = { ...(opts.attrs || {}) };
  if (opts.classes?.length) attrs.class = opts.classes.join(" ");
  const node = new FakeNode(tag, opts.text || "", attrs);
  for (const child of opts.children || []) node.appendChild(child);
  return node;
}

/* ========================= 1. Store validation, reversibility & lifecycle ========================= */
test("Lot 2: image-layout and keep-with-next validate strictly, reverse cleanly, and survive file lifecycle", async () => {
  const md = "![[bastille.png]]\n\nParagraphe d'analyse.\n\n> [!source]\n> Texte source.\n\n> [!questions]\n> 1. Question ?";
  const blocks = documentLayoutBlocks(md);
  const imgBlock = blocks[0];
  const srcBlock = blocks[2];
  assert.equal(imgBlock.kind, "image");
  const imgAnchor = createSourceAnchor(md, imgBlock.startOffset, imgBlock.endOffset);
  const srcAnchor = createSourceAnchor(md, srcBlock.startOffset, srcBlock.endOffset);
  assert.ok(imgAnchor && srcAnchor);

  // Rejects invalid image-layout properties (out-of-bounds widthPct, deprecated/redundant "plain", empty)
  for (const bad of [
    { widthPct: 5 },
    { widthPct: 105 },
    { widthPct: 50.5 },
    { alignment: "justify" },
    { placement: "plain" },
    {},
  ]) {
    assert.equal(
      validateLayoutStore({ version: 2, overrides: [{ id: "bad", file: "Cours.md", kind: "image-layout", anchor: imgAnchor, ...bad }] }),
      false,
      JSON.stringify(bad),
    );
  }
  // Rejects image-layout applied to non-image block
  assert.equal(updateImageLayoutOverride(emptyLayoutStore(), "Cours.md", md, srcAnchor, { widthPct: 50 }), null);

  // Accepts valid image-layout & keep-with-next
  const volume = new TFolder("Projet");
  const root = new TFolder("Projet/Manuscrit");
  const file = new TFile("Projet/Manuscrit/Cours.md", md);
  volume.children = [root]; root.parent = volume; root.children = [file]; file.parent = root;
  const { vault } = createFakeVault([volume, root, file]);
  const app = { vault };
  const settings = { ...DEFAULT_SETTINGS, projectFolder: root.path };

  assert.equal(await applyImageLayoutChange(app, settings, root.path, file, md, imgAnchor, { widthPct: 60, alignment: "left", placement: "side-left" }), true);
  assert.equal(await toggleDocumentLayoutKeepWithNext(app, settings, root.path, file, md, srcAnchor), true);

  const valuesImg = await documentLayoutValuesForTarget(app, settings, root.path, file, md, { imageAnchor: imgAnchor, paginationAnchor: imgAnchor });
  assert.deepEqual(valuesImg.image, { widthPct: 60, alignment: "left", placement: "side-left" });
  const valuesSrc = await documentLayoutValuesForTarget(app, settings, root.path, file, md, { paginationAnchor: srcAnchor });
  assert.equal(valuesSrc.keepWithNext, true);

  // Lifecycle: duplicate, split, merge, rename preserve both new override kinds
  const store = await loadLayoutStore(app, settings);
  const dup = duplicateLayoutForFile(store, "Cours.md", "Copie.md", md);
  assert.equal(dup.overrides.filter((o) => o.file === "Copie.md").length, 2);
  const partA = "![[bastille.png]]\n\nParagraphe d'analyse.";
  const partB = "> [!source]\n> Texte source.\n\n> [!questions]\n> 1. Question ?";
  const split = splitLayoutForFiles(store, "Cours.md", "A.md", partA, "B.md", partB);
  assert.equal(split.overrides.find((o) => o.kind === "image-layout")?.file, "A.md");
  assert.equal(split.overrides.find((o) => o.kind === "keep-with-next")?.file, "B.md");
  const merged = mergeLayoutForFiles(split, ["A.md", "B.md"], "Merged.md", md);
  assert.equal(merged.overrides.length, 2);
  await saveLayoutStore(app, settings, store);
  await remapLayoutAfterRename(app, settings, `${root.path}/Cours.md`, `${root.path}/Dossier/Cours.md`);
  assert.equal((await loadLayoutStore(app, settings)).overrides.every((o) => o.file === "Dossier/Cours.md"), true);

  // Reversibility: resetBlockLayoutOverrides removes every directive cleanly -> byte-identical Markdown
  const renamedFile = new TFile(`${root.path}/Dossier/Cours.md`, md);
  assert.equal(await resetBlockLayoutOverrides(app, settings, root.path, renamedFile, md, { imageAnchor: imgAnchor, paginationAnchor: imgAnchor }), true);
  assert.equal(await resetBlockLayoutOverrides(app, settings, root.path, renamedFile, md, { paginationAnchor: srcAnchor }), true);
  const afterReset = await loadLayoutStore(app, settings);
  assert.equal(afterReset.overrides.length, 0);
  assert.equal(injectDocumentLayoutMarkers(md, afterReset.overrides), md);
  assert.equal(await app.vault.read(file), md);
});

/* ========================= 2. Variants, extractions and collections ========================= */
test("Lot 2: image-layout and keep-with-next markers survive variants, extractions and collections", () => {
  const md = "# Intro\n\nTexte.\n\n## Activité 1\n\n![[estampe.png]]\n\n> [!source]\n> Texte source.\n\n> [!questions]\n> 1. Expliquez.";
  const hStart = md.indexOf("## Activité 1");
  const imgStart = md.indexOf("![[estampe.png]]");
  const srcStart = md.indexOf("> [!source]");
  const srcEnd = md.indexOf("\n\n> [!questions]");
  const injected = injectDocumentLayoutMarkers(md, [
    { id: "k1", file: "a.md", kind: "keep-with-next", anchor: createSourceAnchor(md, hStart, hStart + "## Activité 1".length) },
    { id: "i1", file: "a.md", kind: "image-layout", anchor: createSourceAnchor(md, imgStart, imgStart + "![[estampe.png]]".length), widthPct: 50, placement: "stacked" },
    { id: "k2", file: "a.md", kind: "keep-with-next", anchor: createSourceAnchor(md, srcStart, srcEnd) },
  ]);

  const extracted = extractSectionsByRoles(injected, ["questions"]);
  assert.equal(extracted.length, 1);
  assert.match(extracted[0].markdown, /^FEUILLETS_LAYOUT_KEEP_WITH_NEXT\n\n## Activité 1/);
  assert.match(extracted[0].markdown, /FEUILLETS_LAYOUT_IMAGE_WIDTH_50PCT/);
  assert.match(extracted[0].markdown, /FEUILLETS_LAYOUT_IMAGE_PLACEMENT_STACKED/);
  assert.match(extracted[0].markdown, /FEUILLETS_LAYOUT_KEEP_WITH_NEXT\n\n> \[!source\]/);

  const collected = renderContentCollectionMarkdown(injected, { id: "c", name: "Sources", roles: ["source"] });
  assert.ok(collected);
  assert.match(collected, /FEUILLETS_LAYOUT_KEEP_WITH_NEXT\n\n> \[!source\]/);

  const dom = fakeEl("div", {
    children: [
      fakeEl("div", { classes: ["callout", "feuillets-semantic-role", "feuillets-role-solution"], text: "Secret" }),
      fakeEl("div", { classes: ["callout", "feuillets-semantic-role", "feuillets-role-source", "feuillets-keep-with-next"], text: "Source" }),
    ],
  });
  applyContentVariant(dom, { id: "v", name: "Élève", excludedRoles: ["solution"], questionAnswerSpace: "keep" });
  assert.equal(dom.children.length, 1);
  assert.equal(dom.children[0].classList.contains("feuillets-keep-with-next"), true);
});

/* ========================= 3. DOCX parity (widthPct, alignment, keep-with-next, side-left/side-right table) ========================= */
test("Lot 2: DOCX honors widthPct without 500px cap, image alignment, keep-with-next, and borderless 2-col side tables", async () => {
  const layout = { widthTwips: 9638, heightTwips: 14000 }; // ~642px A4 text width
  const placement = { layout, indentTwips: 0, spacingTwips: 0, lineMultiple: 1.4, bodyFontPt: 11 };

  // Without widthPct: historical cap at 500px
  const autoSize = fitDocxImage({ width: 1200, height: 600 }, placement);
  assert.equal(autoSize.width, 500);
  // With widthPct=100: reaches full content width (~642px)
  const fullSize = fitDocxImage({ width: 1200, height: 600 }, placement, "", 100);
  assert.ok(fullSize.width > 600 && fullSize.width <= 643, `expected >600px, got ${fullSize.width}`);
  // With widthPct=50: ~321px
  const halfSize = fitDocxImage({ width: 1200, height: 600 }, placement, "", 50);
  assert.ok(Math.abs(halfSize.width - 321) <= 2);

  // Standalone image with widthPct=50, alignment=right, keep-with-next + caption
  const imgEl = fakeEl("img", { attrs: { src: "data:image/png;base64,x", alt: "Légende droite" } });
  const figCap = fakeEl("figcaption", { text: "Légende droite" });
  const figureEl = fakeEl("figure", { children: [imgEl, figCap] });
  const imgBlock = fakeEl("p", {
    classes: ["feuillets-image-has-width", "feuillets-image-width-50", "feuillets-image-align-right", "feuillets-keep-with-next"],
    children: [figureEl],
  });
  const images = new Map([[imgEl, { bytes: ONE_PX_PNG, ext: "png", width: 800, height: 400, caption: "Légende droite" }]]);

  const figBlocks = blockToParagraphs(imgBlock, new Map(), EXPORT_TEMPLATES.documentSimple, {}, images, null, 0, undefined, layout);
  const figZip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: figBlocks }] })));
  const figXml = await figZip.file("word/document.xml").async("string");
  const figParas = figXml.match(/<w:p>[\s\S]*?<\/w:p>/g) || [];
  assert.equal(figParas.length, 2);
  // Both image and caption aligned right + both carry keepNext
  assert.match(figParas[0], /w:jc w:val="right"/);
  assert.match(figParas[0], /<w:keepNext\/>/);
  assert.match(figParas[1], /w:jc w:val="right"/);
  assert.match(figParas[1], /<w:keepNext\/>/);

  // Side-right 2-column borderless Word table: [contentCell, figureCell] with cantSplit & non-double-scaled image
  const sideImg = fakeEl("img", { attrs: { src: "data:image/png;base64,x", alt: "" } });
  const sideMap = new Map([[sideImg, { bytes: ONE_PX_PNG, ext: "png", width: 800, height: 400, caption: "" }]]);
  const sideWrap = fakeEl("div", {
    classes: ["feuillets-doc-media-block", "feuillets-doc-media-side-right", "feuillets-image-has-width", "feuillets-image-width-40"],
    children: [
      fakeEl("div", { classes: ["feuillets-doc-media-content"], children: [fakeEl("p", { text: "Analyse à gauche." })] }),
      fakeEl("div", { classes: ["feuillets-doc-media-figure"], children: [fakeEl("p", { classes: ["feuillets-image-width-40"], children: [sideImg] })] }),
    ],
  });
  const sideBlocks = blockToParagraphs(sideWrap, new Map(), EXPORT_TEMPLATES.documentSimple, {}, sideMap, null, 0, undefined, layout);
  const sideZip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: sideBlocks }] })));
  const sideXml = await sideZip.file("word/document.xml").async("string");
  assert.match(sideXml, /<w:tbl>/);
  assert.match(sideXml, /<w:cantSplit\/>/);
  assert.match(sideXml, /w:val="none"/);
  // Text cell precedes drawing cell (side-right)
  assert.ok(sideXml.indexOf("Analyse à gauche.") < sideXml.indexOf("<w:drawing>"));
  // Image width in EMU (~40% of 642px ≈ 241px * 9525 ≈ 2.29M EMU, NOT 40%*40% ≈ 0.9M EMU)
  const cxMatch = /wp:extent cx="(\d+)"/.exec(sideXml);
  assert.ok(cxMatch && Number(cxMatch[1]) > 1_800_000, `expected non-double-scaled cx > 1.8M EMU, got ${cxMatch?.[1]}`);

  // keep-with-next on semantic role callout propagates to its paragraphs
  const srcCallout = fakeEl("div", {
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-source", "feuillets-keep-with-next"],
    children: [fakeEl("div", { classes: ["callout-content"], children: [fakeEl("p", { text: "Document 1" })] })],
  });
  const srcBlocks = blockToParagraphs(srcCallout, new Map(), EXPORT_TEMPLATES.documentSimple, {}, new Map());
  const srcZip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: srcBlocks }] })));
  assert.match(await srcZip.file("word/document.xml").async("string"), /<w:keepNext\/>/);
});

/* ========================= 4. ODT, EPUB and Pandoc parity ========================= */
test("Lot 2: ODT, EPUB and Pandoc translate image-layout and keep-with-next consistently without marker leaks", async () => {
  // ODT: alignment left/right + keep-with-next automatic style
  const paragraphStyles = new Map();
  const opts = { paragraphStyles };
  const pLeft = fakeEl("p", {
    classes: ["feuillets-image-align-left", "feuillets-keep-with-next"],
    children: [fakeEl("img", { attrs: { src: "a.png", alt: "A" } })],
  });
  const xmlLeft = domToOdtContent(pLeft, opts);
  const styleName = /text:style-name="([^"]+)"/.exec(xmlLeft)?.[1];
  assert.ok(styleName && paragraphStyles.has(styleName));
  const styleXml = paragraphLayoutStyleXml(styleName, paragraphStyles.get(styleName));
  assert.match(styleXml, /style:parent-style-name="FeuilletsImageLeft"/);
  assert.match(styleXml, /fo:keep-with-next="always"/);

  const h3Keep = fakeEl("h3", { classes: ["feuillets-keep-with-next"], text: "Titre maintenu" });
  const h3Xml = domToOdtContent(h3Keep, opts);
  const h3Style = /text:style-name="([^"]+)"/.exec(h3Xml)?.[1];
  assert.match(paragraphLayoutStyleXml(h3Style, paragraphStyles.get(h3Style)), /fo:keep-with-next="always"/);

  // EPUB: CSS contains keep-with-next, image width/alignment, and zero fixed px
  const v2 = await resolveExportTemplateV2({}, { exportTemplate: "classique" }, "classique");
  const epubCss = templateV2ToEpubCss(v2) + DOCUMENT_LAYOUT_EXPORT_CSS;
  assert.match(epubCss, /\.feuillets-keep-with-next \{[^}]*break-after: avoid/);
  assert.match(epubCss, /\.feuillets-image-has-width img \{[^}]*width: var\(--feuillets-img-width\)/);
  assert.match(epubCss, /\.feuillets-image-align-right/);
  assert.doesNotMatch(DOCUMENT_LAYOUT_EXPORT_CSS, /:\s*\d+px/);

  // Pandoc: widthPct -> {width=N%} (and merges existing attributes) + strips all other markers
  const pandocSimple = applyPandocDocumentLayoutMarkers(
    "FEUILLETS_LAYOUT_KEEP_WITH_NEXT\n\nFEUILLETS_LAYOUT_IMAGE_WIDTH_60PCT\n\nFEUILLETS_LAYOUT_IMAGE_ALIGN_CENTER\n\n![Estampe](media/estampe.png)\n\nSuite.",
  );
  assert.equal(pandocSimple, "![Estampe](media/estampe.png){width=60%}\n\nSuite.");
  assert.doesNotMatch(pandocSimple, /FEUILLETS_LAYOUT_/);

  const pandocMerged = applyPandocDocumentLayoutMarkers(
    "FEUILLETS_LAYOUT_IMAGE_WIDTH_45PCT\n\n![Estampe](media/estampe.png){#fig:estampe}",
  );
  assert.equal(pandocMerged, "![Estampe](media/estampe.png){#fig:estampe width=45%}");

  // End-to-end Pandoc ZIP with image-layout + keep-with-next in layout.json
  const md = "![[estampe.png]]\n\nParagraphe lié.";
  const imgAnchor = createSourceAnchor(md, 0, "![[estampe.png]]".length);
  const volume = new TFolder("Projet");
  const root = new TFolder("Projet/Manuscrit");
  const scene = new TFile("Projet/Manuscrit/Cours.md", md);
  const imgFile = new TFile("Projet/Manuscrit/estampe.png", ONE_PX_PNG);
  volume.children = [root]; root.parent = volume; root.children = [scene, imgFile]; scene.parent = root; imgFile.parent = root;
  const { vault } = createFakeVault([volume, root, scene, imgFile]);
  vault.cachedRead = vault.read;
  vault.readBinary = async () => ONE_PX_PNG.buffer;
  vault.modifyBinary = async (f, buf) => { f.content = buf; };
  const origCreateBinary = vault.createBinary.bind(vault);
  vault.createBinary = async (p, buf) => { const f = await origCreateBinary(p, ""); f.content = buf; return f; };
  const app = {
    vault,
    metadataCache: {
      getFileCache: () => ({ frontmatter: {} }),
      getFirstLinkpathDest: (link) => (link === "estampe.png" ? imgFile : null),
    },
  };
  const settings = { ...DEFAULT_SETTINGS, projectFolder: root.path };
  await saveLayoutStore(app, settings, {
    version: 2,
    overrides: [
      { id: "i1", file: "Cours.md", kind: "image-layout", anchor: imgAnchor, widthPct: 60, placement: "side-right" },
      { id: "k1", file: "Cours.md", kind: "keep-with-next", anchor: imgAnchor },
    ],
  });
  const writtenPath = await exportPandocPackageWithScope(app, settings, { type: "project", projectRoot: root.path }, "Cours");
  assert.ok(writtenPath);
  const zip = await JSZip.loadAsync(vault.getAbstractFileByPath(writtenPath).content);
  const manuscriptMd = await zip.file("manuscript.md").async("string");
  assert.match(manuscriptMd, /!\[\]\(media\/estampe\.png\)\{width=60%\}/);
  assert.doesNotMatch(manuscriptMd, /FEUILLETS_LAYOUT_/);

  // imageLayoutPropertiesOf + stripDocumentLayoutMarkers sanity
  assert.deepEqual(
    imageLayoutPropertiesOf({ getAttribute: () => "feuillets-image-width-75 feuillets-image-align-left feuillets-image-placement-side-left" }),
    { widthPct: 75, alignment: "left", placement: "side-left" },
  );
  assert.equal(stripDocumentLayoutMarkers("FEUILLETS_LAYOUT_KEEP_WITH_NEXT\n\nTexte."), "Texte.");
});

/* ========================= 5. Chromium headless: priority, stacked, side-left/right, keep-with-next, oversized signaling ========================= */
test("Lot 2 (Chromium): priority order, stacked neutralization, side-left/right, keep-with-next and oversized signaling", async () => {
  const entry = `
    export { applyDocumentLayoutMarkers, DOCUMENT_LAYOUT_EXPORT_CSS } from "${REPO}/src/services/document-layout.ts";
    export { composeDocumentMedia } from "${REPO}/src/services/export-render.ts";
    export { paginateDom } from "${REPO}/src/services/pagination-engine.ts";
    export { paginateManuscript } from "${REPO}/src/services/export-pdf.ts";
    export { templateToCss, EXPORT_TEMPLATES } from "${REPO}/src/utils/export-templates.ts";
  `;
  const bundle = await build({
    stdin: { contents: entry, resolveDir: REPO, loader: "ts" },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Lot2",
    platform: "browser",
    alias: { obsidian: resolve(REPO, "test/obsidian-runtime-stub.mjs") },
  });

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
    await page.setContent("<!doctype html><html><head></head><body></body></html>");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    const out = await page.evaluate(() => {
      const L = globalThis.Lot2;
      window.createDiv = (opts) => { const el = document.createElement("div"); if (opts?.cls) el.className = opts.cls; return el; };
      window.createSpan = (opts) => { const el = document.createElement("span"); if (opts?.cls) el.className = opts.cls; return el; };
      window.createEl = (tag) => document.createElement(tag);
      const svg = (w, h) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#64748b"/></svg>`)}`;
      const docCss = L.templateToCss(L.EXPORT_TEMPLATES.documentSimple) + "\n" + L.DOCUMENT_LAYOUT_EXPORT_CSS;
      const classicCss = L.templateToCss(L.EXPORT_TEMPLATES.classique) + "\n" + L.DOCUMENT_LAYOUT_EXPORT_CSS;
      const a4 = { widthPx: 642, heightPx: 933, fontFamily: "Arial", fontSizePt: 11, lineHeight: 1.4, textAlign: "left" };

      // A. Priority: local widthPct (50% = 321px) overrides Markdown width="180"; removing it restores 180px
      const measureWidth = (html, css, compose = true) => {
        const host = document.createElement("div");
        host.style.width = "642px";
        const style = document.createElement("style");
        style.textContent = css;
        const body = document.createElement("div");
        body.innerHTML = html;
        L.applyDocumentLayoutMarkers(body);
        if (compose) L.composeDocumentMedia(body, new Map([[body.querySelector("img"), { width: 800, height: 400 }]]));
        host.append(style, body);
        document.body.append(host);
        const rect = body.querySelector("img").getBoundingClientRect();
        host.remove();
        return Math.round(rect.width);
      };
      const priorityMdOnly = measureWidth(`<p><img src="${svg(800, 400)}" width="180"></p>`, docCss);
      const priorityLocalOverride = measureWidth(`<p>FEUILLETS_LAYOUT_IMAGE_WIDTH_50PCT</p><p><img src="${svg(800, 400)}" width="180"></p>`, docCss);

      // B. placement="stacked" neutralizes portrait absorption AND media-role pairing
      const stackedRoot = document.createElement("div");
      stackedRoot.innerHTML = `<p>FEUILLETS_LAYOUT_IMAGE_PLACEMENT_STACKED</p><p><img src="${svg(300, 450)}"></p><p>Texte dessous.</p><div class="callout feuillets-semantic-role feuillets-role-source"><p>Source</p></div>`;
      L.applyDocumentLayoutMarkers(stackedRoot);
      L.composeDocumentMedia(stackedRoot, new Map([[stackedRoot.querySelector("img"), { width: 300, height: 450 }]]));
      const stackedTopCount = stackedRoot.children.length;
      const stackedWrapped = Boolean(stackedRoot.querySelector(".feuillets-doc-media-block, .feuillets-document-media-role-pair"));

      // C. side-left & side-right geometry in non-document profile (explicitOnly=true)
      const measureSide = (placementMarker) => {
        const host = document.createElement("div");
        host.style.width = "642px";
        const style = document.createElement("style");
        style.textContent = classicCss;
        const body = document.createElement("div");
        body.innerHTML = `<p>FEUILLETS_LAYOUT_IMAGE_WIDTH_40PCT</p><p>${placementMarker}</p><p><img src="${svg(600, 400)}"></p><p id="txt">Texte analytique à côté de la figure.</p>`;
        L.applyDocumentLayoutMarkers(body);
        L.composeDocumentMedia(body, new Map([[body.querySelector("img"), { width: 600, height: 400 }]]), true);
        host.append(style, body);
        document.body.append(host);
        const imgRect = body.querySelector("img").getBoundingClientRect();
        const txtRect = body.querySelector("#txt").getBoundingClientRect();
        host.remove();
        return { imgLeft: Math.round(imgRect.left), imgWidth: Math.round(imgRect.width), txtLeft: Math.round(txtRect.left), sameRow: Math.abs(imgRect.top - txtRect.top) < 20 };
      };
      const sideLeft = measureSide("FEUILLETS_LAYOUT_IMAGE_PLACEMENT_SIDE_LEFT");
      const sideRight = measureSide("FEUILLETS_LAYOUT_IMAGE_PLACEMENT_SIDE_RIGHT");

      // D. keep-with-next keeps two semantic blocks together when they fit on an empty page
      const keepFitsRoot = document.createElement("div");
      keepFitsRoot.innerHTML = `
        <p style="height: 700px">Contenu précédent.</p>
        <p>FEUILLETS_LAYOUT_KEEP_WITH_NEXT</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><p>Source 1789</p></div>
        <div class="callout feuillets-semantic-role feuillets-role-questions"><div class="callout-content"><ol><li>Q1<span class="feuillets-answer-line"></span><span class="feuillets-answer-line"></span></li><li>Q2<span class="feuillets-answer-line"></span><span class="feuillets-answer-line"></span></li></ol></div></div>
      `;
      L.applyDocumentLayoutMarkers(keepFitsRoot);
      const keepFitsPages = L.paginateDom(Array.from(keepFitsRoot.children), { ...a4, css: docCss })
        .map((p) => p.bodyNodes.map((n) => n.className || n.tagName));

      // E. keep-with-next exceeding 1 full page falls back to normal flow (no blank page, no clipping)
      const keepOverflowRoot = document.createElement("div");
      keepOverflowRoot.innerHTML = `
        <p style="height: 200px">Début.</p>
        <p>FEUILLETS_LAYOUT_KEEP_WITH_NEXT</p>
        <div class="callout feuillets-semantic-role feuillets-role-source" style="height: 550px"><p>Longue source</p></div>
        <div class="callout feuillets-semantic-role feuillets-role-questions" style="height: 550px"><p>Longues questions</p></div>
      `;
      L.applyDocumentLayoutMarkers(keepOverflowRoot);
      const keepOverflowPages = L.paginateDom(Array.from(keepOverflowRoot.children), { ...a4, css: docCss });
      const keepOverflowSummary = keepOverflowPages.map((p) => ({
        count: p.bodyNodes.length,
        oversized: p.bodyNodes.some((n) => n.getAttribute("data-pagination-oversized") === "true"),
      }));

      // F. Residual truncation signaling via paginateManuscript().oversizedPages
      const oversizedContainer = document.createElement("div");
      oversizedContainer.innerHTML = `<div style="height: 1500px">Bloc indivisible géant</div>`;
      const originalWarn = console.warn;
      const warnings = [];
      console.warn = (...args) => warnings.push(args.join(" "));
      let paginated;
      try {
        paginated = L.paginateManuscript(
          oversizedContainer,
          [],
          { pdfMarginTop: 2.5, pdfMarginBottom: 2.5, pdfMarginLeft: 2.5, pdfMarginRight: 2.5 },
          L.EXPORT_TEMPLATES.documentSimple,
          "Test",
          "",
        );
      } finally {
        console.warn = originalWarn;
      }

      return {
        priorityMdOnly,
        priorityLocalOverride,
        stackedTopCount,
        stackedWrapped,
        sideLeft,
        sideRight,
        keepFitsPages,
        keepOverflowSummary,
        oversizedPages: paginated.oversizedPages,
        warned: warnings.some((w) => w.includes("oversized")),
      };
    });

    assert.equal(out.priorityMdOnly, 180);
    assert.ok(Math.abs(out.priorityLocalOverride - 321) <= 2, `expected ~321px, got ${out.priorityLocalOverride}`);
    assert.equal(out.stackedTopCount, 3);
    assert.equal(out.stackedWrapped, false);
    assert.equal(out.sideLeft.sameRow, true);
    assert.ok(out.sideLeft.imgLeft < out.sideLeft.txtLeft);
    assert.ok(Math.abs(out.sideLeft.imgWidth - 257) <= 5, `expected ~40% of 642px, got ${out.sideLeft.imgWidth}`);
    assert.equal(out.sideRight.sameRow, true);
    assert.ok(out.sideRight.imgLeft > out.sideRight.txtLeft);
    // Page 1 has only prior <p>; Page 2 has BOTH [!source] and [!questions] together!
    assert.equal(out.keepFitsPages.length, 2);
    assert.equal(out.keepFitsPages[0].length, 1);
    assert.equal(out.keepFitsPages[1].length, 2);
    // Combined group > 1 page: keeps Source on Page 1 with Début (no blank page!) and puts Questions on Page 2, zero oversized!
    assert.equal(out.keepOverflowSummary.length, 2);
    assert.equal(out.keepOverflowSummary[0].count, 2);
    assert.equal(out.keepOverflowSummary[1].count, 1);
    assert.equal(out.keepOverflowSummary.every((p) => !p.oversized), true);
    // Residual truncation explicitly signaled
    assert.deepEqual(out.oversizedPages, [1]);
    assert.equal(out.warned, true);
  } finally {
    await browser.close();
  }
});
