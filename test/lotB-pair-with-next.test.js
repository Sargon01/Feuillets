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
import {
  duplicateLayoutForFile,
  emptyLayoutStore,
  mergeLayoutForFiles,
  splitLayoutForFiles,
  validateLayoutStore,
} from "../src/services/layout-store.js";
import {
  DOCUMENT_LAYOUT_EXPORT_CSS,
  applyPandocDocumentLayoutMarkers,
  documentLayoutBlocks,
  injectDocumentLayoutMarkers,
  resolvePairWithNextTarget,
  stripDocumentLayoutMarkers,
} from "../src/services/document-layout.js";
import {
  documentLayoutValuesForTarget,
  resetBlockLayoutOverrides,
  togglePairWithNextOverride,
  updateImageLayoutOverride,
} from "../src/services/document-layout-actions.js";
import { resolvePreviewLayoutTarget } from "../src/views/preview-source-map.js";
import { resolveLayoutDirectiveContext } from "../src/utils/editor-layout-directives.js";
import { buildLayoutDirectiveMenu } from "../src/ui/layout-directive-menu.js";
import { blockToParagraphs } from "../src/services/docx-blocks.js";
import { domToOdtContent } from "../src/services/export-odt.js";
import { setLocale, t } from "../src/i18n/index.js";

const SAMPLE_TWO_SOURCES = [
  "# Évaluation — 1789",
  "",
  "> [!source] **Document 1 — Le Serment du Jeu de Paume**",
  ">",
  "> ![Le Serment du Jeu de Paume (20 juin 1789)](Ressources/jeu.png)",
  ">",
  "> Les députés du tiers état jurent de donner une constitution à la France.",
  "",
  "> [!source] **Document 2 — La prise de la Bastille**",
  ">",
  "> ![La prise de la Bastille (14 juillet 1789)](Ressources/bastille.png)",
  ">",
  "> Les Parisiens prennent la forteresse royale.",
  "",
  "> [!questions]",
  "> 1. Quels événements sont représentés ?",
  "> 2. Expliquez leur portée politique.",
].join("\n");

const THREE_SOURCES = [
  "> [!source] **Document A**",
  "> Texte A.",
  "",
  "> [!source] **Document B**",
  "> Texte B.",
  "",
  "> [!source] **Document C**",
  "> Texte C.",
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
    closest(selector) {
      const attrMatch = /^\[([a-z0-9-]+)\]$/iu.exec(selector);
      let cur = this;
      while (cur) {
        if (attrMatch && cur.getAttribute?.(attrMatch[1]) !== null) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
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

test("Lot B — pair-with-next dual-anchor identity, anti-chaining, lifecycle and marker hygiene", () => {
  const blocks = documentLayoutBlocks(SAMPLE_TWO_SOURCES);
  const doc1 = blocks[1];
  const doc2 = blocks[2];
  const questions = blocks[3];
  assert.equal(doc1.role, "source");
  assert.equal(doc2.role, "source");
  assert.equal(questions.role, "questions");

  const a1 = createSourceAnchor(SAMPLE_TWO_SOURCES, doc1.startOffset, doc1.endOffset);
  const a2 = createSourceAnchor(SAMPLE_TWO_SOURCES, doc2.startOffset, doc2.endOffset);
  const aQ = createSourceAnchor(SAMPLE_TWO_SOURCES, questions.startOffset, questions.endOffset);

  // 1. Toggle on and validate store schema.
  let store = togglePairWithNextOverride(emptyLayoutStore(), "Manuscrit/Eval.md", SAMPLE_TWO_SOURCES, a1, a2);
  assert.ok(store);
  assert.equal(store.overrides.length, 1);
  assert.equal(store.overrides[0].kind, "pair-with-next");
  assert.equal(validateLayoutStore(store), true);

  // Reject missing partnerAnchor in store validation.
  assert.equal(validateLayoutStore({
    version: 2,
    overrides: [{ id: "bad", file: "Manuscrit/Eval.md", kind: "pair-with-next", anchor: a1 }],
  }), false);

  // Reject pairing involving [!questions].
  assert.equal(togglePairWithNextOverride(emptyLayoutStore(), "Manuscrit/Eval.md", SAMPLE_TWO_SOURCES, a2, aQ), null);

  // 2. Injects globally unique paired START + PARTNER markers, stripped cleanly by Pandoc/strip.
  const injected = injectDocumentLayoutMarkers(SAMPLE_TWO_SOURCES, store.overrides);
  const startMatch = injected.match(/FEUILLETS_LAYOUT_PAIR_START_([A-Z0-9]+)/u);
  const partnerMatch = injected.match(/FEUILLETS_LAYOUT_PAIR_PARTNER_([A-Z0-9]+)/u);
  assert.ok(startMatch && partnerMatch);
  assert.equal(startMatch[1], partnerMatch[1]);
  assert.equal(stripDocumentLayoutMarkers(injected).includes("FEUILLETS_LAYOUT_"), false);
  assert.equal(applyPandocDocumentLayoutMarkers(injected).includes("FEUILLETS_LAYOUT_"), false);

  // 3. Dual-anchor identity guarantee: deleting Doc 2 or inserting a block between Doc 1 and Doc 2
  // MUST fail closed and NEVER silently pair Doc 1 with another block.
  const withInsertedParagraph = SAMPLE_TWO_SOURCES.replace(
    "\n\n> [!source] **Document 2",
    "\n\nParagraphe intercalé.\n\n> [!source] **Document 2",
  );
  assert.equal(resolvePairWithNextTarget(store.overrides[0].anchor, store.overrides[0].partnerAnchor, withInsertedParagraph), null);
  assert.equal(injectDocumentLayoutMarkers(withInsertedParagraph, store.overrides).includes("PAIR_START_"), false);

  const doc2ReplacedByDoc3 = SAMPLE_TWO_SOURCES.replace(
    /> \[!source\] \*\*Document 2[\s\S]*?royale\./u,
    "> [!source] **Document 3 — Autre document**\n>\n> Tout autre contenu.",
  );
  assert.equal(resolvePairWithNextTarget(store.overrides[0].anchor, store.overrides[0].partnerAnchor, doc2ReplacedByDoc3), null);
  assert.equal(injectDocumentLayoutMarkers(doc2ReplacedByDoc3, store.overrides).includes("PAIR_START_"), false);

  // 4. Anti-chaining on 3 consecutive semantic blocks (A, B, C).
  const b3 = documentLayoutBlocks(THREE_SOURCES);
  const aA = createSourceAnchor(THREE_SOURCES, b3[0].startOffset, b3[0].endOffset);
  const aB = createSourceAnchor(THREE_SOURCES, b3[1].startOffset, b3[1].endOffset);
  const aC = createSourceAnchor(THREE_SOURCES, b3[2].startOffset, b3[2].endOffset);
  const pairedAB = togglePairWithNextOverride(emptyLayoutStore(), "Manuscrit/Trois.md", THREE_SOURCES, aA, aB);
  assert.ok(pairedAB);
  // Attempting to chain B -> C while A -> B is active must be rejected.
  assert.equal(togglePairWithNextOverride(pairedAB, "Manuscrit/Trois.md", THREE_SOURCES, aB, aC), null);
  // Even hand-crafted chained overrides in layout.json must emit ONLY one pair (A+B).
  const craftedChain = [
    { id: "pair1", file: "Manuscrit/Trois.md", kind: "pair-with-next", anchor: aA, partnerAnchor: aB },
    { id: "pair2", file: "Manuscrit/Trois.md", kind: "pair-with-next", anchor: aB, partnerAnchor: aC },
  ];
  const chainInjected = injectDocumentLayoutMarkers(THREE_SOURCES, craftedChain);
  assert.equal((chainInjected.match(/FEUILLETS_LAYOUT_PAIR_START_/gu) || []).length, 1);
  assert.equal((chainInjected.match(/FEUILLETS_LAYOUT_PAIR_PARTNER_/gu) || []).length, 1);

  // 5. Lifecycle: duplicate preserves pair, split between Doc 1 and Doc 2 drops pair, merge preserves it.
  const duplicated = duplicateLayoutForFile(store, "Manuscrit/Eval.md", "Manuscrit/Eval-copie.md", SAMPLE_TWO_SOURCES);
  assert.equal(duplicated.overrides.filter((o) => o.file === "Manuscrit/Eval-copie.md").length, 1);

  const partA = SAMPLE_TWO_SOURCES.slice(0, doc2.startOffset).trimEnd();
  const partB = SAMPLE_TWO_SOURCES.slice(doc2.startOffset);
  const split = splitLayoutForFiles(store, "Manuscrit/Eval.md", "Manuscrit/PartA.md", partA, "Manuscrit/PartB.md", partB);
  assert.equal(split.overrides.length, 0);

  const merged = mergeLayoutForFiles(store, ["Manuscrit/Eval.md"], "Manuscrit/Fusion.md", `# Intro\n\n${SAMPLE_TWO_SOURCES}`);
  assert.equal(merged.overrides.length, 1);
  assert.equal(merged.overrides[0].file, "Manuscrit/Fusion.md");

  // 6. Toggle off restores empty store cleanly.
  const reverted = togglePairWithNextOverride(store, "Manuscrit/Eval.md", SAMPLE_TWO_SOURCES, a1, a2);
  assert.equal(reverted.overrides.length, 0);
});

test("Lot B — Chromium side-by-side columns, column-relative images, variant safety, page breaks and vertical fallback", async (tCtx) => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    tCtx.skip(`Chromium unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  const workDir = await mkdtemp(join(tmpdir(), "feuillets-lotB-browser-"));
  try {
    const bundlePath = join(workDir, "lotB-bundle.mjs");
    await esbuild.build({
      stdin: {
        contents: `
          export { DOCUMENT_LAYOUT_EXPORT_CSS, applyDocumentLayoutMarkers } from "./src/services/document-layout.ts";
          export { composeDocumentMedia, composeExplicitBlockPairs } from "./src/services/export-render.ts";
          export { paginateDom } from "./src/services/pagination-engine.ts";
        `,
        resolveDir: process.cwd(),
        loader: "ts",
      },
      bundle: true,
      format: "iife",
      globalName: "LotB",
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
    await page.setContent(`<!doctype html><html><head><style>
      body { margin: 0; font-family: Georgia, serif; font-size: 12pt; line-height: 1.45; }
      .page-wrap { width: 560px; margin: 0 auto; box-sizing: border-box; }
      figure { margin: 0.6em auto; }
      figcaption { font-style: italic; font-size: 10pt; margin-top: 4px; }
      .feuillets-semantic-role { margin: 10pt 0; }
      ${DOCUMENT_LAYOUT_EXPORT_CSS}
    </style></head><body><div id="stage" class="page-wrap"></div></body></html>`);
    await page.addScriptTag({ content: `
      window.createDiv = (opts) => {
        const d = document.createElement("div");
        if (opts && opts.cls) d.className = opts.cls;
        return d;
      };
      ${bundleCode}
    ` });

    const svgData = (w, h, color) =>
      `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${color}"/></svg>`)}`;

    const result = await page.evaluate(async ({ imgWide, imgTall }) => {
      const { applyDocumentLayoutMarkers, composeDocumentMedia, paginateDom, DOCUMENT_LAYOUT_EXPORT_CSS } = window.LotB;
      const css = `
        body { font-family: Georgia, serif; font-size: 12pt; line-height: 1.45; }
        figure { margin: 0.6em auto; }
        figcaption { font-style: italic; font-size: 10pt; }
        .feuillets-semantic-role { margin: 10pt 0; }
        ${DOCUMENT_LAYOUT_EXPORT_CSS}
      `;

      // Scenario 1: Two [!source] blocks paired side by side + nested image 50% left in Doc 1
      // + large auto image (800px intrinsic) in Doc 2 + [!questions] with collective None below.
      const stage = document.getElementById("stage");
      stage.innerHTML = `
        <p>FEUILLETS_LAYOUT_PAIR_START_PAIR1</p>
        <div class="callout feuillets-semantic-role feuillets-role-source" data-callout="source">
          <div class="callout-title"><div class="callout-title-inner">Document 1 — Serment</div></div>
          <div class="callout-content">
            <p>FEUILLETS_LAYOUT_IMAGE_WIDTH_50PCT</p>
            <p>FEUILLETS_LAYOUT_IMAGE_ALIGN_LEFT</p>
            <figure><img src="${imgWide}" width="800" height="400" /><figcaption>Légende 1</figcaption></figure>
            <p>Court texte document 1.</p>
          </div>
        </div>
        <p>FEUILLETS_LAYOUT_PAIR_PARTNER_PAIR1</p>
        <div class="callout feuillets-semantic-role feuillets-role-source" data-callout="source">
          <div class="callout-title"><div class="callout-title-inner">Document 2 — Bastille</div></div>
          <div class="callout-content">
            <figure><img src="${imgWide}" width="800" height="400" /><figcaption>Légende 2</figcaption></figure>
            <p>Texte beaucoup plus long pour le document 2 afin de vérifier l'alignement par le haut lorsque les deux documents ont des hauteurs très différentes.</p>
            <p>Second paragraphe du document 2.</p>
          </div>
        </div>
        <p>FEUILLETS_LAYOUT_BLOCK_ANSWER_LINES_0</p>
        <div class="callout feuillets-semantic-role feuillets-role-questions" data-callout="questions">
          <div class="callout-title"><div class="callout-title-inner">Questions</div></div>
          <div class="callout-content">
            <ol><li>Question 1 ?</li><li>Question 2 ?</li></ol>
          </div>
        </div>
      `;
      applyDocumentLayoutMarkers(stage);
      composeDocumentMedia(stage, new Map(), true);

      const pair = stage.querySelector(".feuillets-semantic-block-pair");
      const [col1, col2] = pair ? Array.from(pair.children) : [];
      const r1 = col1.getBoundingClientRect();
      const r2 = col2.getBoundingClientRect();
      const img1Rect = col1.querySelector("img").getBoundingClientRect();
      const img2Rect = col2.querySelector("img").getBoundingClientRect();
      const qEl = stage.querySelector(".feuillets-role-questions");
      const qRect = qEl.getBoundingClientRect();
      const s1 = {
        hasPair: Boolean(pair),
        col1W: Math.round(r1.width),
        col2W: Math.round(r2.width),
        topDiff: Math.round(Math.abs(r1.top - r2.top)),
        sideBySide: r1.right < r2.left,
        heightDiff: Math.round(r2.height - r1.height),
        img1W: Math.round(img1Rect.width),
        img2W: Math.round(img2Rect.width),
        questionsBelow: qRect.top >= Math.max(r1.bottom, r2.bottom) - 1,
        answerLinesCount: qEl.querySelectorAll(".feuillets-answer-line").length,
        leakedPairAttrs: stage.querySelectorAll("[data-feuillets-pair-start], [data-feuillets-pair-partner]").length,
      };

      // Scenario 2: Variant removes Doc 2 BEFORE composeDocumentMedia -> Doc 1 must NOT pair with Doc 3!
      stage.innerHTML = `
        <p>FEUILLETS_LAYOUT_PAIR_START_PAIR2</p>
        <div class="callout feuillets-semantic-role feuillets-role-source" id="d1"><p>Doc 1</p></div>
        <p>FEUILLETS_LAYOUT_PAIR_PARTNER_PAIR2</p>
        <div class="callout feuillets-semantic-role feuillets-role-source" id="d2"><p>Doc 2 (masqué par variante)</p></div>
        <div class="callout feuillets-semantic-role feuillets-role-source" id="d3"><p>Doc 3 (autre bloc)</p></div>
      `;
      applyDocumentLayoutMarkers(stage);
      // Simulate applyContentVariant removing Doc 2
      stage.querySelector("#d2").remove();
      composeDocumentMedia(stage, new Map(), true);
      const s2 = {
        pairedUnexpectedly: Boolean(stage.querySelector(".feuillets-semantic-block-pair")),
        leakedPairAttrs: stage.querySelectorAll("[data-feuillets-pair-start], [data-feuillets-pair-partner]").length,
      };

      // Scenario 3: Manual page-break-before on Doc 2 breaks the pair cleanly!
      stage.innerHTML = `
        <p>FEUILLETS_LAYOUT_PAIR_START_PAIR3</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><p>Doc 1</p></div>
        <p>FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE</p>
        <p>FEUILLETS_LAYOUT_PAIR_PARTNER_PAIR3</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><p>Doc 2 après saut</p></div>
      `;
      applyDocumentLayoutMarkers(stage);
      composeDocumentMedia(stage, new Map(), true);
      const s3Pages = paginateDom(Array.from(stage.children), {
        widthPx: 560, heightPx: 400, fontFamily: "Georgia, serif", fontSizePt: 12, lineHeight: 1.45, css,
      });
      const s3 = {
        pairedDespiteBreak: Boolean(stage.querySelector(".feuillets-semantic-block-pair")),
        pageCount: s3Pages.length,
      };

      // Scenario 4: Oversized paired blocks exceed page height -> automatic vertical fallback, ZERO content loss!
      stage.innerHTML = `
        <p>FEUILLETS_LAYOUT_PAIR_START_PAIR4</p>
        <div class="callout feuillets-semantic-role feuillets-role-source">
          <div class="callout-title"><div class="callout-title-inner">Document volumineux 1</div></div>
          <div class="callout-content">
            <figure><img src="${imgTall}" width="300" height="320" /><figcaption>Légende haute 1</figcaption></figure>
            <p>${"Texte dense du document 1. ".repeat(14)}</p>
          </div>
        </div>
        <p>FEUILLETS_LAYOUT_PAIR_PARTNER_PAIR4</p>
        <div class="callout feuillets-semantic-role feuillets-role-source">
          <div class="callout-title"><div class="callout-title-inner">Document volumineux 2</div></div>
          <div class="callout-content">
            <figure><img src="${imgTall}" width="300" height="320" /><figcaption>Légende haute 2</figcaption></figure>
            <p>${"Texte dense du document 2. ".repeat(14)}</p>
          </div>
        </div>
      `;
      applyDocumentLayoutMarkers(stage);
      composeDocumentMedia(stage, new Map(), true);
      const s4Pages = paginateDom(Array.from(stage.children), {
        widthPx: 560, heightPx: 420, fontFamily: "Georgia, serif", fontSizePt: 12, lineHeight: 1.45, css,
      });
      const allText = s4Pages.map((p) => p.bodyNodes.map((n) => n.textContent || "").join(" ")).join("\n");
      const idx1 = allText.indexOf("Document volumineux 1");
      const idx2 = allText.indexOf("Document volumineux 2");
      const s4 = {
        pageCount: s4Pages.length,
        hasDoc1: idx1 >= 0,
        hasDoc2: idx2 >= 0,
        orderPreserved: idx1 >= 0 && idx2 > idx1,
        unwrappedAcrossPages: s4Pages.length >= 2,
      };

      // Scenario 5: Manual page-break-before on Doc 1 moves the entire pair onto a fresh page.
      stage.innerHTML = `
        <p>Introduction sur la page 1.</p>
        <p>FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE</p>
        <p>FEUILLETS_LAYOUT_PAIR_START_PAIR5</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><p>Doc 1 paire</p></div>
        <p>FEUILLETS_LAYOUT_PAIR_PARTNER_PAIR5</p>
        <div class="callout feuillets-semantic-role feuillets-role-source"><p>Doc 2 paire</p></div>
      `;
      applyDocumentLayoutMarkers(stage);
      composeDocumentMedia(stage, new Map(), true);
      const s5Pages = paginateDom(Array.from(stage.children), {
        widthPx: 560, heightPx: 420, fontFamily: "Georgia, serif", fontSizePt: 12, lineHeight: 1.45, css,
      });
      const s5 = {
        pageCount: s5Pages.length,
        pairOnPage2: Boolean(s5Pages[1]?.bodyNodes.some((n) => n.classList.contains("feuillets-semantic-block-pair"))),
      };

      return { s1, s2, s3, s4, s5 };
    }, { imgWide: svgData(800, 400, "#3b5998"), imgTall: svgData(300, 320, "#8b5a2b") });

    // Assertions Scenario 1
    assert.equal(result.s1.hasPair, true);
    assert.ok(Math.abs(result.s1.col1W - result.s1.col2W) <= 2, `equal columns expected, got ${result.s1.col1W} vs ${result.s1.col2W}`);
    assert.ok(result.s1.topDiff <= 2, `top alignment expected, got diff ${result.s1.topDiff}`);
    assert.equal(result.s1.sideBySide, true);
    assert.ok(result.s1.heightDiff > 20, "different heights case verified");
    // Nested image width 50% is computed relative to its column (~135px), NOT full page (280px).
    assert.ok(Math.abs(result.s1.img1W - Math.round(result.s1.col1W * 0.5)) <= 3, `expected ~50% of col (${result.s1.col1W}), got ${result.s1.img1W}`);
    // Auto image with 800px intrinsic width is clamped to its column width.
    assert.ok(result.s1.img2W <= result.s1.col2W + 1, `auto image must fit column (${result.s1.col2W}), got ${result.s1.img2W}`);
    assert.equal(result.s1.questionsBelow, true);
    assert.equal(result.s1.answerLinesCount, 0);
    assert.equal(result.s1.leakedPairAttrs, 0);

    // Assertions Scenario 2 (variant exclusion)
    assert.equal(result.s2.pairedUnexpectedly, false);
    assert.equal(result.s2.leakedPairAttrs, 0);

    // Assertions Scenario 3 (page break on Doc 2)
    assert.equal(result.s3.pairedDespiteBreak, false);
    assert.equal(result.s3.pageCount, 2);

    // Assertions Scenario 4 (oversized fallback without content loss)
    assert.equal(result.s4.hasDoc1, true);
    assert.equal(result.s4.hasDoc2, true);
    assert.equal(result.s4.orderPreserved, true);
    assert.equal(result.s4.unwrappedAcrossPages, true);

    // Assertions Scenario 5 (page break on Doc 1)
    assert.equal(result.s5.pageCount, 2);
    assert.equal(result.s5.pairOnPage2, true);
  } finally {
    await browser.close();
    await rm(workDir, { recursive: true, force: true });
  }
});

test("Lot B — Preview/Editor menus, scoped reset, real DOCX OOXML table, ODT fallback and 6 locales", async () => {
  // 1. Preview & Editor target resolution
  const blocks = documentLayoutBlocks(SAMPLE_TWO_SOURCES);
  const doc1 = blocks[1];
  const doc2 = blocks[2];
  const questions = blocks[3];
  const doc1El = fakeElement("div", {
    attrs: {
      "data-source-block-path": "Projet/Manuscrit/Eval.md",
      "data-source-start-line": String(doc1.startLine),
      "data-source-start-col": "0",
      "data-source-end-line": String(doc1.endLine),
      "data-source-end-col": String(SAMPLE_TWO_SOURCES.split("\n")[doc1.endLine].length),
      "data-source-text": SAMPLE_TWO_SOURCES.slice(doc1.startOffset, doc1.endOffset),
    },
  });
  const doc2El = fakeElement("div", {
    attrs: {
      "data-source-block-path": "Projet/Manuscrit/Eval.md",
      "data-source-start-line": String(doc2.startLine),
      "data-source-start-col": "0",
      "data-source-end-line": String(doc2.endLine),
      "data-source-end-col": String(SAMPLE_TWO_SOURCES.split("\n")[doc2.endLine].length),
      "data-source-text": SAMPLE_TWO_SOURCES.slice(doc2.startOffset, doc2.endOffset),
    },
  });

  const resolved1 = resolvePreviewLayoutTarget(doc1El, SAMPLE_TWO_SOURCES);
  const resolved2 = resolvePreviewLayoutTarget(doc2El, SAMPLE_TWO_SOURCES);
  assert.ok(resolved1?.target.pairPartnerAnchor, "Doc 1 followed by Doc 2 is pairable");
  assert.equal(resolved2?.target.pairPartnerAnchor, undefined, "Doc 2 followed by [!questions] is NOT pairable");

  const editorCtx1 = resolveLayoutDirectiveContext(SAMPLE_TWO_SOURCES, doc1.startLine);
  const editorCtx2 = resolveLayoutDirectiveContext(SAMPLE_TWO_SOURCES, doc2.startLine);
  const editorCtxQ = resolveLayoutDirectiveContext(SAMPLE_TWO_SOURCES, questions.startLine);
  assert.ok(editorCtx1?.pairPartnerAnchor);
  assert.equal(editorCtx2?.pairPartnerAnchor, undefined);
  assert.equal(editorCtxQ?.pairPartnerAnchor, undefined);

  // Menu shows "Placer côte à côte avec le bloc suivant" when pairable, hides when blocked by chaining
  setLocale("fr");
  const { menu: m1, items: items1 } = fakeMenu();
  buildLayoutDirectiveMenu(m1, false, {
    pageBreak: async () => {},
    keepWithNext: async () => {},
    pairWithNext: async () => {},
    answer: () => {},
    reset: async () => {},
  }, {
    wrapped: false,
    pairWithNext: true,
    initialState: { pagination: false, keepWithNext: false, pairWithNext: true, canPairWithNext: true },
  });
  const pairItem = items1.find((it) => it.title === "Placer côte à côte avec le bloc suivant");
  assert.ok(pairItem);
  assert.equal(pairItem.checked, true);
  assert.ok(items1.some((it) => it.title === "Réinitialiser la disposition"));

  const { menu: mBlocked, items: itemsBlocked } = fakeMenu();
  buildLayoutDirectiveMenu(mBlocked, false, {
    pageBreak: async () => {},
    keepWithNext: async () => {},
    pairWithNext: async () => {},
    answer: () => {},
  }, {
    wrapped: false,
    pairWithNext: true,
    initialState: { pagination: false, keepWithNext: false, pairWithNext: false, canPairWithNext: false },
  });
  assert.equal(itemsBlocked.some((it) => it.title === "Placer côte à côte avec le bloc suivant"), false);

  // Scoped reset: resetting a nested image preserves pair-with-next; resetting Doc 1 removes pair-with-next while preserving nested image!
  const imgLine = SAMPLE_TWO_SOURCES.indexOf("> ![Le Serment");
  const imgEnd = SAMPLE_TWO_SOURCES.indexOf("\n", imgLine);
  const nestedImgAnchor = createSourceAnchor(SAMPLE_TWO_SOURCES, imgLine, imgEnd);
  let store = togglePairWithNextOverride(emptyLayoutStore(), "Manuscrit/Eval.md", SAMPLE_TWO_SOURCES, resolved1.target.paginationAnchor, resolved1.target.pairPartnerAnchor);
  store = updateImageLayoutOverride(store, "Manuscrit/Eval.md", SAMPLE_TWO_SOURCES, nestedImgAnchor, { widthPct: 50, alignment: "left" });
  assert.equal(store.overrides.length, 2);

  // Mock vault for documentLayoutValuesForTarget + resetBlockLayoutOverrides
  const layoutPath = "Projet/_Feuillets/Ressources/Ressources internes/layout.json";
  let storedJson = JSON.stringify(store);
  const { TFile, TFolder } = await import("obsidian");
  const rootFolder = new TFolder("Projet");
  const layoutFile = new TFile(layoutPath);
  const evalFile = new TFile("Projet/Manuscrit/Eval.md");
  const fakeApp = {
    vault: {
      getAbstractFileByPath(path) {
        if (path === "Projet") return rootFolder;
        if (path.endsWith("/layout.json")) return layoutFile;
        if (path === evalFile.path) return evalFile;
        return null;
      },
      async read(file) { return file === layoutFile ? storedJson : SAMPLE_TWO_SOURCES; },
      async modify(file, content) { if (file === layoutFile) storedJson = content; },
      async create() {},
    },
  };
  const settings = { projectFolder: "Projet" };
  const vals = await documentLayoutValuesForTarget(fakeApp, settings, "Projet", evalFile, SAMPLE_TWO_SOURCES, resolved1.target);
  assert.equal(vals.pairWithNext, true);
  assert.equal(vals.canPairWithNext, true);

  // Resetting nested image leaves pair-with-next untouched
  const resetImgOk = await resetBlockLayoutOverrides(fakeApp, settings, "Projet", evalFile, SAMPLE_TWO_SOURCES, { nestedImageAnchor: nestedImgAnchor });
  assert.equal(resetImgOk, true);
  assert.equal(JSON.parse(storedJson).overrides.map((o) => o.kind).join(","), "pair-with-next");

  // Re-add nested image, then reset Doc 1 block -> removes pair-with-next, keeps nested image!
  storedJson = JSON.stringify(store);
  const resetDocOk = await resetBlockLayoutOverrides(fakeApp, settings, "Projet", evalFile, SAMPLE_TWO_SOURCES, { paginationAnchor: resolved1.target.paginationAnchor });
  assert.equal(resetDocOk, true);
  assert.equal(JSON.parse(storedJson).overrides.map((o) => o.kind).join(","), "image-layout");

  // 2. Real DOCX binary export (Packer + JSZip OOXML inspection)
  const png1x1 = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const imgNode1 = fakeElement("img", { attrs: { src: "data:image/png;base64,a" } });
  const imgNode2 = fakeElement("img", { attrs: { src: "data:image/png;base64,b" } });
  const docxImages = new Map([
    [imgNode1, { bytes: new Uint8Array(png1x1), ext: "png", width: 800, height: 400, caption: "Légende doc 1" }],
    [imgNode2, { bytes: new Uint8Array(png1x1), ext: "png", width: 800, height: 400, caption: "Légende doc 2" }],
  ]);

  const fig1 = fakeElement("figure", {
    className: "feuillets-image-has-width feuillets-image-width-50 feuillets-image-align-left",
    children: [imgNode1, fakeElement("figcaption", { text: "Légende doc 1" })],
  });
  const fig2 = fakeElement("figure", {
    children: [imgNode2, fakeElement("figcaption", { text: "Légende doc 2" })],
  });
  const callout1 = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-source",
    children: [
      fakeElement("div", { className: "callout-title", children: [fakeElement("div", { className: "callout-title-inner", text: "Document 1" })] }),
      fakeElement("div", { className: "callout-content", children: [fig1, fakeElement("p", { text: "Texte 1" })] }),
    ],
  });
  const callout2 = fakeElement("div", {
    className: "callout feuillets-semantic-role feuillets-role-source",
    children: [
      fakeElement("div", { className: "callout-title", children: [fakeElement("div", { className: "callout-title-inner", text: "Document 2" })] }),
      fakeElement("div", { className: "callout-content", children: [fig2, fakeElement("p", { text: "Texte 2" })] }),
    ],
  });
  const pairNode = fakeElement("div", {
    className: "feuillets-semantic-block-pair feuillets-semantic-block-pair-side",
    children: [callout1, callout2],
  });
  const docxBlocks = blockToParagraphs(pairNode, new Map(), { fontSizePt: 12, lineHeight: 1.4, fontFamily: "Georgia" }, {}, docxImages, null, 0, undefined, { widthTwips: 9000, heightTwips: 13000 });
  const doc = new Document({ sections: [{ children: docxBlocks }] });
  const buffer = await Packer.toBuffer(doc);
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml").async("string");

  assert.match(xml, /<w:tbl>/u, "DOCX must emit native 2-column table");
  assert.match(xml, /<w:cantSplit\/>/u, "DOCX row keeps pair together");
  assert.match(xml, /<w:vAlign w:val="top"\/>/u, "DOCX cells top-aligned");
  const tcWidths = [...xml.matchAll(/<w:tcW\b([^>]+)\/>/gu)].map((m) => m[1]);
  assert.equal(tcWidths.length, 2, `expected 2 table cells, got ${tcWidths.length}`);
  assert.ok(tcWidths.every((attrs) => /w:type="dxa"/u.test(attrs) && /w:w="4500"/u.test(attrs)), `expected two equal 4500 dxa cells, got ${JSON.stringify(tcWidths)}`);
  assert.match(xml, /Document 1/u);
  assert.match(xml, /Document 2/u);
  assert.match(xml, /Légende doc 1/u);
  assert.match(xml, /Légende doc 2/u);
  assert.equal(xml.includes("FEUILLETS_LAYOUT_"), false);

  // Verify the 50% nested image in col 1 has ~half the cx width of the auto full-column image in col 2!
  const extents = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/gu)].map((m) => Number(m[1]));
  assert.equal(extents.length, 2, `expected 2 image extents, got ${extents.length}`);
  assert.ok(extents[0] < extents[1] * 0.6 && extents[0] > extents[1] * 0.4, `expected col1 50% image (${extents[0]}) to be ~half of col2 full image (${extents[1]})`);

  // 3. ODT vertical fallback preserves order & zero leaks
  const odtXml = domToOdtContent(pairNode, {
    paragraphStyles: new Map(),
    images: new Map(),
    imageSources: new Map(),
    footnotes: new Map(),
    emittedFootnotes: new Map(),
    tables: new Map(),
  });
  assert.ok(odtXml.indexOf("Document 1") >= 0 && odtXml.indexOf("Document 2") > odtXml.indexOf("Document 1"));
  assert.equal(odtXml.includes("FEUILLETS_LAYOUT_"), false);

  // 4. All 6 locales define editorMenu.layout.pairWithNext
  for (const locale of ["fr", "en", "de", "es", "pt-br", "tr"]) {
    setLocale(locale);
    const label = t("editorMenu.layout.pairWithNext");
    assert.ok(label && label !== "editorMenu.layout.pairWithNext", `missing translation for ${locale}`);
  }
  setLocale("fr");
});
