import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import esbuild from "esbuild";
import { chromium } from "playwright";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import { createSourceAnchor } from "../src/services/source-anchor.js";
import { emptyLayoutStore, validateLayoutStore } from "../src/services/layout-store.js";
import {
  applyPandocDocumentLayoutMarkers,
  documentLayoutBlocks,
  effectiveBlockFrameOf,
  injectDocumentLayoutMarkers,
  stripDocumentLayoutMarkers,
} from "../src/services/document-layout.js";
import {
  resetBlockLayoutOverrides,
  updateBlockFrameOverride,
  updateImageLayoutOverride,
} from "../src/services/document-layout-actions.js";
import { normalizeLegacyTemplate, normalizeV2Template, createDefaultExportTemplateV2 } from "../src/services/export-template-v2.js";
import { templateV2ToEpubCss } from "../src/services/export-template-v2-css.js";
import { isSemanticFrameMonochrome, semanticFrameColors } from "../src/utils/semantic-roles.js";
import { buildLayoutDirectiveMenu } from "../src/ui/layout-directive-menu.js";
import { blockToParagraphs } from "../src/services/docx-blocks.js";
import { domToOdtContent } from "../src/services/export-odt.js";
import { setLocale, t } from "../src/i18n/index.js";

const SAMPLE_MD = [
  "# Séance — La Révolution",
  "",
  "Paragraphe ordinaire introductif.",
  "",
  "> [!competences] **Compétences visées**",
  "> Analyser et confronter des documents historiques.",
  "",
  "> [!definition] **Définition — Constitution**",
  "> Texte fondamental qui organise les pouvoirs politiques d'un État.",
  "",
  "> [!source] **Document 1**",
  ">",
  "> ![Serment](Ressources/jeu.png)",
  ">",
  "> Extrait de source.",
].join("\n");

function fakeElement(tag, { className = "", attrs = {}, children = [], text = "" } = {}) {
  const classes = new Set(className.split(/\s+/).filter(Boolean));
  const map = new Map(Object.entries(attrs));
  const childNodes = text ? [{ nodeType: 3, nodeValue: text, textContent: text }] : children;
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    className,
    classList: {
      contains: (c) => classes.has(c),
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
    },
    children: children.filter((c) => c.nodeType === 1),
    childNodes,
    parentElement: null,
    get textContent() { return text || childNodes.map((c) => c.textContent || c.nodeValue || "").join(""); },
    getAttribute: (name) => (name === "class" ? Array.from(classes).join(" ") : map.get(name) ?? null),
    setAttribute: (name, value) => map.set(name, value),
    removeAttribute: (name) => map.delete(name),
    querySelector(sel) {
      const want = sel.toUpperCase();
      for (const c of this.children) {
        if (c.tagName === want) return c;
        const found = c.querySelector?.(sel);
        if (found) return found;
      }
      return null;
    },
  };
  for (const c of children) c.parentElement = el;
  return el;
}

function fakeMenu() {
  const items = [];
  const makeItem = (list) => {
    const entry = { title: "", checked: false, disabled: false, warning: false, isLabel: false, children: null, run: null };
    list.push(entry);
    const api = {
      setTitle(value) { entry.title = value; return api; },
      setIcon() { return api; },
      setChecked(value) { entry.checked = Boolean(value); return api; },
      setDisabled(value) { entry.disabled = Boolean(value); return api; },
      setWarning(value) { entry.warning = Boolean(value); return api; },
      setIsLabel(value) { entry.isLabel = Boolean(value); return api; },
      onClick(fn) { entry.run = fn; return api; },
      setSubmenu() {
        entry.children = [];
        return makeMenu(entry.children);
      },
    };
    return api;
  };
  const makeMenu = (list) => ({
    addItem(cb) { cb(makeItem(list)); },
    addSeparator() { list.push({ separator: true }); },
  });
  return { menu: makeMenu(items), items };
}

test("Lot C — block-frame schema, template normalization, color/monochrome palette, scoped reset and Pandoc hygiene", async () => {
  const blocks = documentLayoutBlocks(SAMPLE_MD);
  const para = blocks[1];
  const comp = blocks[2];
  const def = blocks[3];
  const src = blocks[4];

  const aPara = createSourceAnchor(SAMPLE_MD, para.startOffset, para.endOffset);
  const aComp = createSourceAnchor(SAMPLE_MD, comp.startOffset, comp.endOffset);
  const aDef = createSourceAnchor(SAMPLE_MD, def.startOffset, def.endOffset);
  const aSrc = createSourceAnchor(SAMPLE_MD, src.startOffset, src.endOffset);

  // Rejects ordinary paragraph
  assert.equal(updateBlockFrameOverride(emptyLayoutStore(), "Manuscrit/Cours.md", SAMPLE_MD, aPara, "border"), null);

  // Accepts semantic role blocks and validates store
  let store = updateBlockFrameOverride(emptyLayoutStore(), "Manuscrit/Cours.md", SAMPLE_MD, aComp, "border");
  store = updateBlockFrameOverride(store, "Manuscrit/Cours.md", SAMPLE_MD, aDef, "tinted");
  assert.ok(store);
  assert.equal(store.overrides.length, 2);
  assert.equal(validateLayoutStore(store), true);

  // Rejects invalid frame mode
  assert.equal(validateLayoutStore({
    version: 2,
    overrides: [{ id: "bad", file: "Manuscrit/Cours.md", kind: "block-frame", anchor: aComp, frame: "shadow" }],
  }), false);

  // Markers injected & cleanly stripped for Pandoc / Markdown
  const injected = injectDocumentLayoutMarkers(SAMPLE_MD, store.overrides);
  assert.match(injected, /FEUILLETS_LAYOUT_BLOCK_FRAME_BORDER/u);
  assert.match(injected, /FEUILLETS_LAYOUT_BLOCK_FRAME_TINTED/u);
  assert.equal(stripDocumentLayoutMarkers(injected).includes("FEUILLETS_LAYOUT_"), false);
  assert.equal(applyPandocDocumentLayoutMarkers(injected).includes("FEUILLETS_LAYOUT_"), false);

  // Inherit (undefined) removes override cleanly
  const inherited = updateBlockFrameOverride(store, "Manuscrit/Cours.md", SAMPLE_MD, aComp, undefined);
  assert.equal(inherited.overrides.length, 1);

  // Template normalization preserves semanticRoleFrames and omits when empty
  const defaultV2 = createDefaultExportTemplateV2();
  assert.equal(defaultV2.semanticRoleFrames, undefined);
  const withFrames = normalizeV2Template({
    ...defaultV2,
    semanticRoleFrames: { competences: "border", definition: "tinted", invalid: "shadow" },
  });
  assert.deepEqual(withFrames.semanticRoleFrames, { competences: "border", definition: "tinted" });
  const fromLegacy = normalizeLegacyTemplate({ key: "doc", profile: "document", semanticRoleFrames: { synthese: "tinted" } });
  assert.deepEqual(fromLegacy.semanticRoleFrames, { synthese: "tinted" });

  // Color vs monochrome palette
  assert.equal(isSemanticFrameMonochrome({ profile: "document", semanticRoleMarkers: "legacy" }), false);
  assert.equal(isSemanticFrameMonochrome({ profile: "document", semanticRoleMarkers: "hide" }), true);
  assert.equal(isSemanticFrameMonochrome({ profile: "manuscript", semanticRoleMarkers: "legacy" }), true);
  assert.equal(isSemanticFrameMonochrome({ profile: "manuscript", semanticRoleMarkers: "show" }), false);
  assert.equal(semanticFrameColors("competences", false).borderHex, "#1F5EA8");
  assert.equal(semanticFrameColors("definition", false).fillHex, "#F5F3FC");
  assert.equal(semanticFrameColors("definition", true).borderHex, "#333333");
  assert.equal(semanticFrameColors("definition", true).fillHex, "#F5F5F5");

  // Priority: local block-frame > template semanticRoleFrames > default (none)
  const elLocalNone = fakeElement("div", { className: "feuillets-semantic-role feuillets-role-competences feuillets-block-frame-none" });
  const elInherited = fakeElement("div", { className: "feuillets-semantic-role feuillets-role-competences" });
  const elLocalTinted = fakeElement("div", { className: "feuillets-semantic-role feuillets-role-competences feuillets-block-frame-tinted" });
  assert.equal(effectiveBlockFrameOf(elLocalNone, { competences: "border" }), "none");
  assert.equal(effectiveBlockFrameOf(elInherited, { competences: "border" }), "border");
  assert.equal(effectiveBlockFrameOf(elInherited, undefined), "none");
  assert.equal(effectiveBlockFrameOf(elLocalTinted, { competences: "border" }), "tinted");

  // Scoped reset: resetting a nested image leaves parent block-frame intact; resetting parent removes block-frame while keeping nested image!
  const imgStart = SAMPLE_MD.indexOf("> ![Serment");
  const imgEnd = SAMPLE_MD.indexOf("\n", imgStart);
  const nestedImgAnchor = createSourceAnchor(SAMPLE_MD, imgStart, imgEnd);
  let srcStore = updateBlockFrameOverride(emptyLayoutStore(), "Manuscrit/Cours.md", SAMPLE_MD, aSrc, "tinted");
  srcStore = updateImageLayoutOverride(srcStore, "Manuscrit/Cours.md", SAMPLE_MD, nestedImgAnchor, { widthPct: 50 });

  const { TFile, TFolder } = await import("obsidian");
  const rootFolder = new TFolder("Projet");
  const layoutFile = new TFile("Projet/_Feuillets/Ressources/Ressources internes/layout.json");
  const coursFile = new TFile("Projet/Manuscrit/Cours.md");
  let stored = JSON.stringify(srcStore);
  const fakeApp = {
    vault: {
      getAbstractFileByPath(p) {
        if (p === "Projet") return rootFolder;
        if (p.endsWith("/layout.json")) return layoutFile;
        if (p === coursFile.path) return coursFile;
        return null;
      },
      async read() { return stored; },
      async modify(_f, content) { stored = content; },
      async create() {},
    },
  };
  const settings = { projectFolder: "Projet" };
  await resetBlockLayoutOverrides(fakeApp, settings, "Projet", coursFile, SAMPLE_MD, { nestedImageAnchor: nestedImgAnchor });
  assert.equal(JSON.parse(stored).overrides.map((o) => o.kind).join(","), "block-frame");

  stored = JSON.stringify(srcStore);
  await resetBlockLayoutOverrides(fakeApp, settings, "Projet", coursFile, SAMPLE_MD, { paginationAnchor: aSrc });
  assert.equal(JSON.parse(stored).overrides.map((o) => o.kind).join(","), "image-layout");
});

test("Lot C — Chromium framing (color/monochrome/template priority), paired framed columns, and full-page-only callout splitting", async (tCtx) => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    tCtx.skip(`Chromium unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const workDir = await mkdtemp(join(tmpdir(), "feuillets-lotC-browser-"));
  try {
    const bundlePath = join(workDir, "lotC-bundle.mjs");
    await esbuild.build({
      stdin: {
        contents: `
          export { DOCUMENT_LAYOUT_EXPORT_CSS, applyDocumentLayoutMarkers } from "./src/services/document-layout.ts";
          export { composeDocumentMedia } from "./src/services/export-render.ts";
          export { paginateDom } from "./src/services/pagination-engine.ts";
          export { semanticRoleFramesCss } from "./src/utils/export-templates.ts";
        `,
        resolveDir: process.cwd(),
        loader: "ts",
      },
      bundle: true,
      format: "iife",
      globalName: "LotC",
      platform: "browser",
      outfile: bundlePath,
      plugins: [{
        name: "obsidian-browser-shim",
        setup(build) {
          build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "shim" }));
          build.onLoad({ filter: /.*/, namespace: "shim" }, () => ({
            contents: "export class Component {} export class Notice {} export class TFile {} export class TFolder {} export class Modal {} export class Setting {} export class MarkdownView {} export class Menu {} export const parseYaml = () => ({}); export const stringifyYaml = () => ''; export const Platform = { isMobile: false }; export const MarkdownRenderer = {}; export const normalizePath = (p) => p; export const setIcon = () => {}; export const getLanguage = () => 'fr';",
            loader: "js",
          }));
        },
      }],
    });
    const bundleCode = await readFile(bundlePath, "utf8");
    const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
    await page.setContent(`<!doctype html><html><head><style id="dyn"></style></head><body><div id="stage" style="width:560px"></div></body></html>`);
    await page.addScriptTag({ content: `
      window.createDiv = (opts) => {
        const d = document.createElement("div");
        if (opts && opts.cls) d.className = opts.cls;
        return d;
      };
      ${bundleCode}
    ` });

    const res = await page.evaluate(() => {
      const { DOCUMENT_LAYOUT_EXPORT_CSS, applyDocumentLayoutMarkers, composeDocumentMedia, paginateDom, semanticRoleFramesCss } = window.LotC;
      const colorCss = `${DOCUMENT_LAYOUT_EXPORT_CSS}\n${semanticRoleFramesCss({
        profile: "document",
        semanticRoleMarkers: "legacy",
        semanticRoleFrames: { competences: "border", definition: "tinted" },
      })}`;
      const monoCss = `${DOCUMENT_LAYOUT_EXPORT_CSS}\n${semanticRoleFramesCss({
        profile: "document",
        semanticRoleMarkers: "hide",
        semanticRoleFrames: { competences: "border", definition: "tinted" },
      })}`;

      // 1. Color mode + template priority + local override "none"
      document.getElementById("dyn").textContent = colorCss;
      const stage = document.getElementById("stage");
      stage.innerHTML = `
        <div class="callout feuillets-semantic-role feuillets-role-competences" id="c-inherit"><div class="callout-content"><p>Compétence héritée</p></div></div>
        <p>FEUILLETS_LAYOUT_BLOCK_FRAME_NONE</p>
        <div class="callout feuillets-semantic-role feuillets-role-competences" id="c-none"><div class="callout-content"><p>Compétence sans cadre</p></div></div>
        <div class="callout feuillets-semantic-role feuillets-role-definition" id="d-tinted"><div class="callout-content"><p>Définition teintée</p></div></div>
      `;
      applyDocumentLayoutMarkers(stage);
      const csInherit = getComputedStyle(stage.querySelector("#c-inherit"));
      const csNone = getComputedStyle(stage.querySelector("#c-none"));
      const csTinted = getComputedStyle(stage.querySelector("#d-tinted"));
      const s1Color = {
        inheritBorderColor: csInherit.borderTopColor,
        inheritBg: csInherit.backgroundColor,
        noneBorderStyle: csNone.borderTopStyle,
        noneBg: csNone.backgroundColor,
        tintedBorderColor: csTinted.borderTopColor,
        tintedBg: csTinted.backgroundColor,
      };

      // 2. Monochrome mode -> neutral print gray
      document.getElementById("dyn").textContent = monoCss;
      const csMono = getComputedStyle(stage.querySelector("#d-tinted"));
      const s2Mono = {
        borderColor: csMono.borderTopColor,
        bg: csMono.backgroundColor,
      };

      // 3. Combination: framed paired blocks side by side (no overflow with box-sizing: border-box)
      document.getElementById("dyn").textContent = colorCss;
      stage.innerHTML = `
        <p>FEUILLETS_LAYOUT_PAIR_START_P1</p>
        <p>FEUILLETS_LAYOUT_BLOCK_FRAME_BORDER</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><div class="callout-content"><p>Doc 1 encadré</p></div></div>
        <p>FEUILLETS_LAYOUT_PAIR_PARTNER_P1</p>
        <p>FEUILLETS_LAYOUT_BLOCK_FRAME_TINTED</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><div class="callout-content"><p>Doc 2 teinté</p></div></div>
      `;
      applyDocumentLayoutMarkers(stage);
      composeDocumentMedia(stage, new Map(), true);
      const pair = stage.querySelector(".feuillets-semantic-block-pair");
      const [col1, col2] = Array.from(pair.children);
      const r1 = col1.getBoundingClientRect();
      const r2 = col2.getBoundingClientRect();
      const s3Pair = {
        equalCols: Math.abs(r1.width - r2.width) <= 2,
        sideBySide: r1.right < r2.left,
        noOverflow: pair.scrollWidth <= pair.clientWidth + 1,
        col1Border: getComputedStyle(col1).borderTopStyle,
        col2Bg: getComputedStyle(col2).backgroundColor,
      };

      // 4. Full-page-only splitting rule:
      // 4a. Framed block that fits on one page (near bottom of page 1) moves intact to page 2 without splitting!
      stage.innerHTML = `
        <div style="height:260px">Espace haut de page 1</div>
        <p>FEUILLETS_LAYOUT_BLOCK_FRAME_TINTED</p>
        <div class="callout feuillets-semantic-role feuillets-role-synthese">
          <div class="callout-title"><div class="callout-title-inner">Synthèse courte</div></div>
          <div class="callout-content">
            <p>Paragraphe A de synthèse.</p>
            <p>Paragraphe B de synthèse.</p>
            <p>Paragraphe C de synthèse.</p>
          </div>
        </div>
      `;
      applyDocumentLayoutMarkers(stage);
      const pagesShort = paginateDom(Array.from(stage.children), {
        widthPx: 560, heightPx: 340, fontFamily: "Georgia, serif", fontSizePt: 12, lineHeight: 1.45, css: colorCss,
      });
      const s4Short = {
        pageCount: pagesShort.length,
        syntheseOnPage2Only: pagesShort[0].bodyNodes.every((n) => !n.classList.contains("feuillets-role-synthese"))
          && pagesShort[1].bodyNodes.filter((n) => n.classList.contains("feuillets-role-synthese")).length === 1,
      };

      // 4b. Framed block exceeding an ENTIRE empty page splits cleanly across pages with zero truncation!
      const paras = Array.from({ length: 10 }, (_, i) => `<p>Paragraphe ${i + 1} — ${"Contenu pédagogique détaillé de la synthèse encadrée. ".repeat(3)}</p>`).join("");
      stage.innerHTML = `
        <p>FEUILLETS_LAYOUT_BLOCK_FRAME_TINTED</p>
        <div class="callout feuillets-semantic-role feuillets-role-synthese">
          <div class="callout-title"><div class="callout-title-inner">Grande synthèse</div></div>
          <div class="callout-content">${paras}</div>
        </div>
      `;
      applyDocumentLayoutMarkers(stage);
      const pagesLong = paginateDom(Array.from(stage.children), {
        widthPx: 560, heightPx: 360, fontFamily: "Georgia, serif", fontSizePt: 12, lineHeight: 1.45, css: colorCss,
      });
      const combined = pagesLong.map((p) => p.bodyNodes.map((n) => n.textContent || "").join(" ")).join("\n");
      const allTenPresent = Array.from({ length: 10 }, (_, i) => combined.includes(`Paragraphe ${i + 1} —`)).every(Boolean);
      const s4Long = {
        pageCount: pagesLong.length,
        allTenPresent,
        hasSplitTop: Boolean(pagesLong[0].bodyNodes[0]?.classList.contains("feuillets-frame-split-top")),
        hasSplitCont: Boolean(pagesLong[1]?.bodyNodes[0]?.classList.contains("feuillets-frame-split-cont")),
        keepsFrameClassOnCont: Boolean(pagesLong[1]?.bodyNodes[0]?.classList.contains("feuillets-block-frame-tinted")),
        oversizedFlagged: pagesLong.some((p) => p.bodyNodes.some((n) => n.getAttribute("data-pagination-oversized") === "true")),
      };

      return { s1Color, s2Mono, s3Pair, s4Short, s4Long };
    });

    // Assertions 1: Color mode & priority
    assert.equal(res.s1Color.inheritBorderColor, "rgb(31, 94, 168)"); // #1F5EA8
    assert.equal(res.s1Color.inheritBg, "rgba(0, 0, 0, 0)");
    assert.equal(res.s1Color.noneBorderStyle, "none");
    assert.equal(res.s1Color.tintedBorderColor, "rgb(110, 86, 207)"); // #6E56CF
    assert.equal(res.s1Color.tintedBg, "rgb(245, 243, 252)"); // #F5F3FC

    // Assertions 2: Monochrome mode
    assert.equal(res.s2Mono.borderColor, "rgb(51, 51, 51)"); // #333333
    assert.equal(res.s2Mono.bg, "rgb(245, 245, 245)"); // #F5F5F5

    // Assertions 3: Framed pair side by side
    assert.equal(res.s3Pair.equalCols, true);
    assert.equal(res.s3Pair.sideBySide, true);
    assert.equal(res.s3Pair.noOverflow, true);
    assert.equal(res.s3Pair.col1Border, "solid");
    assert.equal(res.s3Pair.col2Bg, "rgb(242, 246, 251)"); // #F2F6FB

    // Assertions 4a & 4b: Split ONLY when exceeding an entire empty page
    assert.equal(res.s4Short.pageCount, 2);
    assert.equal(res.s4Short.syntheseOnPage2Only, true);
    assert.ok(res.s4Long.pageCount >= 2, `expected multi-page split, got ${res.s4Long.pageCount}`);
    assert.equal(res.s4Long.allTenPresent, true);
    assert.equal(res.s4Long.hasSplitTop, true);
    assert.equal(res.s4Long.hasSplitCont, true);
    assert.equal(res.s4Long.keepsFrameClassOnCont, true);
    assert.equal(res.s4Long.oversizedFlagged, false);
  } finally {
    await browser.close();
    await rm(workDir, { recursive: true, force: true });
  }
});

test("Lot C — DOCX native framing (standalone, fused pair, monochrome, tall pair without cantSplit), ODT, EPUB, menu & 6 locales", async () => {
  // 1. Standalone framed callout (tinted) -> 1x1 table WITHOUT cantSplit, exact semantic colors
  const defCallout = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-definition feuillets-block-frame-tinted",
    children: [
      fakeElement("div", { className: "callout-title", children: [fakeElement("div", { className: "callout-title-inner", text: "Définition" })] }),
      fakeElement("div", { className: "callout-content", children: [fakeElement("p", { text: "Une constitution organise les pouvoirs." })] }),
    ],
  });
  const colorTpl = { profile: "document", semanticRoleMarkers: "legacy", fontSizePt: 12, lineHeight: 1.4 };
  const monoTpl = { profile: "document", semanticRoleMarkers: "hide", fontSizePt: 12, lineHeight: 1.4 };

  const colorDoc = new Document({ sections: [{ children: blockToParagraphs(defCallout, new Map(), colorTpl, {}, new Map()) }] });
  const colorXml = await (await JSZip.loadAsync(await Packer.toBuffer(colorDoc))).file("word/document.xml").async("string");
  assert.match(colorXml, /<w:tbl>/u);
  assert.match(colorXml, /w:color="6E56CF"/u);
  assert.match(colorXml, /w:fill="F5F3FC"/u);
  assert.equal(/<w:cantSplit\/>/u.test(colorXml), false, "framed standalone block must NOT set cantSplit so Word splits multi-page blocks");

  const monoDoc = new Document({ sections: [{ children: blockToParagraphs(defCallout, new Map(), monoTpl, {}, new Map()) }] });
  const monoXml = await (await JSZip.loadAsync(await Packer.toBuffer(monoDoc))).file("word/document.xml").async("string");
  assert.match(monoXml, /w:color="333333"/u);
  assert.match(monoXml, /w:fill="F5F5F5"/u);

  // 2. Framed pair -> borders/shading fused onto cells (ONLY 1 <w:tbl>, zero nested table!)
  const p1 = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-source feuillets-block-frame-border",
    children: [fakeElement("div", { className: "callout-content", children: [fakeElement("p", { text: "Source gauche" })] })],
  });
  const p2 = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-source feuillets-block-frame-tinted",
    children: [fakeElement("div", { className: "callout-content", children: [fakeElement("p", { text: "Source droite" })] })],
  });
  const shortPair = fakeElement("div", { className: "feuillets-semantic-block-pair feuillets-semantic-block-pair-side", children: [p1, p2] });
  const pairDoc = new Document({ sections: [{ children: blockToParagraphs(shortPair, new Map(), colorTpl, {}, new Map(), null, 0, undefined, { widthTwips: 9000, heightTwips: 13000 }) }] });
  const pairXml = await (await JSZip.loadAsync(await Packer.toBuffer(pairDoc))).file("word/document.xml").async("string");
  assert.equal((pairXml.match(/<w:tbl>/gu) || []).length, 1, "framed pair must fuse borders into cells without nested tables");
  assert.match(pairXml, /<w:cantSplit\/>/u, "short pair keeps cantSplit");
  assert.match(pairXml, /w:color="1F5EA8"/u);
  assert.match(pairXml, /w:fill="F2F6FB"/u);

  // 3. Tall pair exceeding 1 page height in Word -> omits cantSplit so Word flows cleanly across pages without clipping!
  const longParas = Array.from({ length: 24 }, (_, i) => fakeElement("p", { text: `Paragraphe long ${i + 1} : ${"texte documentaire détaillé ".repeat(6)}` }));
  const tallCol1 = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-source feuillets-block-frame-border",
    children: [fakeElement("div", { className: "callout-content", children: longParas })],
  });
  const tallCol2 = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-source",
    children: [fakeElement("div", { className: "callout-content", children: [fakeElement("p", { text: "Colonne courte" })] })],
  });
  const tallPair = fakeElement("div", { className: "feuillets-semantic-block-pair feuillets-semantic-block-pair-side", children: [tallCol1, tallCol2] });
  const tallDoc = new Document({ sections: [{ children: blockToParagraphs(tallPair, new Map(), colorTpl, {}, new Map(), null, 0, undefined, { widthTwips: 9000, heightTwips: 13000 }) }] });
  const tallXml = await (await JSZip.loadAsync(await Packer.toBuffer(tallDoc))).file("word/document.xml").async("string");
  assert.match(tallXml, /<w:tbl>/u);
  assert.equal(/<w:cantSplit\/>/u.test(tallXml), false, "tall pair exceeding 1 page must omit cantSplit in Word");
  assert.match(tallXml, /Paragraphe long 24/u);

  // 4. ODT native framing
  const frameStyles = new Map();
  const odtXml = domToOdtContent(defCallout, {
    paragraphStyles: new Map(),
    images: new Map(),
    imageSources: new Map(),
    footnotes: new Map(),
    emittedFootnotes: new Map(),
    tables: new Map(),
    frameStyles,
    semanticRoleFrames: undefined,
    monochromeFrames: false,
  });
  assert.match(odtXml, /<table:table[^>]+FeuilletsFrame1/u);
  assert.equal(frameStyles.get("FeuilletsFrameCell1")?.borderHex, "#6E56CF");
  assert.equal(frameStyles.get("FeuilletsFrameCell1")?.fillHex, "#F5F3FC");

  // 5. EPUB CSS includes semanticRoleFramesCss
  const epubCss = templateV2ToEpubCss({ ...createDefaultExportTemplateV2(), semanticRoleFrames: { competences: "border" } });
  assert.match(epubCss, /\.feuillets-role-competences:not\(\.feuillets-block-frame-none\)/u);
  assert.match(epubCss, /\.feuillets-block-frame-tinted/u);

  // 6. Context menu shows Encadrement ONLY on semantic role blocks (not ordinary paragraph or nested image)
  setLocale("fr");
  const { menu: mSem, items: itemsSem } = fakeMenu();
  buildLayoutDirectiveMenu(mSem, false, {
    pageBreak: async () => {},
    keepWithNext: async () => {},
    blockFrame: async () => {},
    answer: () => {},
    reset: async () => {},
  }, {
    wrapped: false,
    semanticRole: true,
    initialState: { pagination: false, keepWithNext: false, blockFrame: "tinted" },
  });
  const frameSub = itemsSem.find((it) => it.title === "Encadrement");
  assert.ok(frameSub && Array.isArray(frameSub.children) && frameSub.children.length === 4);
  assert.equal(frameSub.children.find((c) => c.title === "Encadrement avec fond")?.checked, true);
  assert.ok(itemsSem.some((it) => it.title === "Réinitialiser la disposition"));

  const { menu: mPara, items: itemsPara } = fakeMenu();
  buildLayoutDirectiveMenu(mPara, false, {
    pageBreak: async () => {},
    property: async () => {},
    blockFrame: async () => {},
    answer: () => {},
  }, { wrapped: false, paragraph: true, semanticRole: false });
  assert.equal(itemsPara.some((it) => it.title === "Encadrement"), false);

  // 7. All 6 locales define all 7 new Lot C keys
  const keys = [
    "editorMenu.layout.blockFrame",
    "editorMenu.layout.blockFrameInherit",
    "editorMenu.layout.blockFrameNone",
    "editorMenu.layout.blockFrameBorder",
    "editorMenu.layout.blockFrameTinted",
    "modal.layout.semanticRoleFrames",
    "modal.layout.semanticRoleFramesCount",
  ];
  for (const locale of ["fr", "en", "de", "es", "pt-br", "tr"]) {
    setLocale(locale);
    for (const key of keys) {
      const val = t(key, { count: "2" });
      assert.ok(val && val !== key, `missing ${key} for ${locale}`);
    }
  }
  setLocale("fr");
});
