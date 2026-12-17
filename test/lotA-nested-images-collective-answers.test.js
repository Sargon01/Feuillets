import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { builtinModules } from "node:module";
import { build } from "esbuild";
import { chromium } from "playwright";
import JSZip from "jszip";
import { Document, Packer } from "docx";
import { MarkdownView, Menu, TFile, TFolder } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { PreviewView } from "../src/views/preview-view.js";
import {
  applyPandocDocumentLayoutMarkers,
  documentLayoutBlocks,
  injectDocumentLayoutMarkers,
  nestedImageLineRanges,
  questionsHeaderLineRange,
  resolveNestedImageTarget,
  resolveQuestionItemTarget,
  resolveQuestionsBlockTarget,
  stripDocumentLayoutMarkers,
} from "../src/services/document-layout.js";
import {
  applyBlockAnswerChanges,
  applyDocumentLayoutChanges,
  applyImageLayoutChange,
  documentLayoutValuesForTarget,
  resetBlockLayoutOverrides,
  toggleDocumentLayoutKeepWithNext,
  toggleDocumentLayoutPageBreak,
} from "../src/services/document-layout-actions.js";
import {
  duplicateLayoutForFile,
  loadLayoutStore,
  mergeLayoutForFiles,
  splitLayoutForFiles,
} from "../src/services/layout-store.js";
import { createSourceAnchor } from "../src/services/source-anchor.js";
import {
  resolvePreviewLayoutTarget,
  SOURCE_BLOCK_PATH_ATTR,
  SOURCE_END_COL_ATTR,
  SOURCE_END_LINE_ATTR,
  SOURCE_IMAGE_INDEX_ATTR,
  SOURCE_QUESTION_INDEX_ATTR,
  SOURCE_START_COL_ATTR,
  SOURCE_START_LINE_ATTR,
  SOURCE_TEXT_ATTR,
} from "../src/views/preview-source-map.js";
import { blockToParagraphs } from "../src/services/docx-blocks.js";
import { domToOdtContent } from "../src/services/export-odt.js";
import { createFakeVault } from "./helpers/fake-vault.js";
import { t } from "../src/i18n/index.js";
import { fr } from "../src/i18n/fr.js";
import { en } from "../src/i18n/en.js";
import { de } from "../src/i18n/de.js";
import { es } from "../src/i18n/es.js";
import { ptBR } from "../src/i18n/pt-br.js";
import { tr } from "../src/i18n/tr.js";

function makeVaultProject(source) {
  const volume = new TFolder("Projet");
  const manuscript = new TFolder("Projet/Manuscrit");
  const file = new TFile(`${manuscript.path}/Evaluation.md`, source);
  volume.children = [manuscript]; manuscript.parent = volume;
  manuscript.children = [file]; file.parent = manuscript;
  const { vault } = createFakeVault([volume, manuscript, file]);
  const app = { vault };
  const settings = { projectFolder: manuscript.path };
  return { app, settings, manuscript, file };
}

function makeFakeDomEl(tag, { attrs = {}, classes = [], text = "", children = [], parent = null } = {}) {
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    attributes: new Map(Object.entries(attrs)),
    classList: {
      set: new Set(classes),
      contains(c) { return this.set.has(c); },
      add(...cs) { cs.forEach((c) => this.set.add(c)); },
    },
    parentElement: parent,
    children: [],
    childNodes: [],
    textContent: text,
    getAttribute(name) {
      if (name === "class") return [...this.classList.set].join(" ");
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (sel === "img" && child.tagName === "IMG") out.push(child);
          else if (sel === "figcaption" && child.tagName === "FIGCAPTION") out.push(child);
          else if (sel.startsWith("[") && sel.endsWith("]") && child.attributes.has(sel.slice(1, -1))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (selector.startsWith("[") && selector.endsWith("]")) {
          if (cur.attributes.has(selector.slice(1, -1))) return cur;
        } else if (selector.startsWith(".")) {
          if (cur.classList.contains(selector.slice(1))) return cur;
        } else if (selector.split(",").some((part) => {
          const s = part.trim();
          if (s.startsWith(".")) return cur.classList.contains(s.slice(1));
          if (s.startsWith("[") && s.endsWith("]")) return cur.attributes.has(s.slice(1, -1));
          return cur.tagName.toLowerCase() === s.toLowerCase();
        })) {
          return cur;
        }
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
  for (const child of children) {
    child.parentElement = el;
    el.children.push(child);
    el.childNodes.push(child);
  }
  if (text && children.length === 0) {
    el.childNodes.push({ nodeType: 3, nodeValue: text, textContent: text });
  }
  return el;
}

function blockAttrs(path, content, startLine, endLine) {
  const lines = content.split("\n");
  const text = lines.slice(startLine, endLine + 1).join("\n");
  return {
    [SOURCE_BLOCK_PATH_ATTR]: path,
    [SOURCE_START_LINE_ATTR]: String(startLine),
    [SOURCE_START_COL_ATTR]: "0",
    [SOURCE_END_LINE_ATTR]: String(endLine),
    [SOURCE_END_COL_ATTR]: String(lines[endLine].length),
    [SOURCE_TEXT_ATTR]: text,
  };
}

test("Lot A: nested images in semantic callouts anchor strictly, survive edits/lifecycle, fail closed on duplicate ambiguity, and stay isolated from parent block", async () => {
  const source = [
    "> [!source] **Document 1**",
    ">",
    "> ![Serment du Jeu de paume](Ressources/serment.png)",
    ">",
    "> Texte intermédiaire entre deux illustrations.",
    ">",
    "> ![Serment du Jeu de paume](Ressources/serment.png)",
    "",
    "Paragraphe de liaison.",
  ].join("\n");

  const { app, settings, manuscript, file } = makeVaultProject(source);
  const blocks = documentLayoutBlocks(source);
  assert.equal(blocks[0].kind, "blockquote");
  assert.equal(blocks[0].role, "source");

  const imgRanges = nestedImageLineRanges(source, blocks[0]);
  assert.equal(imgRanges.length, 2, "both nested images must be detected");
  const img1Anchor = createSourceAnchor(source, imgRanges[0].start, imgRanges[0].end);
  const img2Anchor = createSourceAnchor(source, imgRanges[1].start, imgRanges[1].end);
  const parentAnchor = createSourceAnchor(source, blocks[0].startOffset, blocks[0].endOffset);
  assert.ok(img1Anchor && img2Anchor && parentAnchor);

  // Strict non-collision: parent block vs two identical nested images
  assert.ok(await toggleDocumentLayoutPageBreak(app, settings, manuscript.path, file, source, parentAnchor));
  assert.ok(await toggleDocumentLayoutKeepWithNext(app, settings, manuscript.path, file, source, parentAnchor));
  assert.ok(await applyImageLayoutChange(app, settings, manuscript.path, file, source, img1Anchor, { widthPct: 50, alignment: "left", placement: "side-left" }));
  assert.ok(await applyImageLayoutChange(app, settings, manuscript.path, file, source, img2Anchor, { widthPct: 75, alignment: "right" }));

  const store = await loadLayoutStore(app, settings);
  assert.equal(store.overrides.length, 4);
  const img1Saved = store.overrides.find((o) => o.kind === "image-layout" && o.widthPct === 50);
  assert.equal(img1Saved.placement, undefined, "placement must be stripped for nested images");

  // Inserting a heading ABOVE the callout shifts offsets: both identical images still resolve uniquely by context!
  const shifted = "# Nouveau titre\n\n" + source;
  const shiftedRes1 = resolveNestedImageTarget(img1Anchor, shifted);
  const shiftedRes2 = resolveNestedImageTarget(img2Anchor, shifted);
  assert.ok(shiftedRes1 && shiftedRes2);
  assert.ok(shiftedRes1.start < shiftedRes2.start, "identical nested images preserve exact distinct identities after shift");

  // Duplicating img1 verbatim right next to itself breaks unique context -> fail-closed (null, never wrong target!)
  const duplicated = source.replace(
    "> ![Serment du Jeu de paume](Ressources/serment.png)\n>\n> Texte intermédiaire",
    "> ![Serment du Jeu de paume](Ressources/serment.png)\n>\n> ![Serment du Jeu de paume](Ressources/serment.png)\n>\n> Texte intermédiaire",
  );
  assert.equal(resolveNestedImageTarget(img1Anchor, duplicated), null, "ambiguous duplicate must fail closed");

  // Moving a unique nested image still resolves cleanly
  const uniqueSource = "> [!source] **Doc**\n>\n> ![Unique](u.png)\n\nFin.";
  const uBlock = documentLayoutBlocks(uniqueSource)[0];
  const uRange = nestedImageLineRanges(uniqueSource, uBlock)[0];
  const uAnchor = createSourceAnchor(uniqueSource, uRange.start, uRange.end);
  const movedUnique = "Intro.\n\n> [!source] **Doc**\n>\n> Paragraphe avant.\n>\n> ![Unique](u.png)\n\nFin.";
  const movedRes = resolveNestedImageTarget(uAnchor, movedUnique);
  assert.ok(movedRes);
  assert.equal(movedUnique.slice(movedRes.start, movedRes.end), "> ![Unique](u.png)");

  // Scoped resets: resetting img1 preserves parent block & img2; resetting parent block preserves img2!
  assert.ok(await resetBlockLayoutOverrides(app, settings, manuscript.path, file, source, { nestedImageAnchor: img1Anchor }));
  let afterResetImg1 = await loadLayoutStore(app, settings);
  assert.equal(afterResetImg1.overrides.length, 3);
  assert.ok(afterResetImg1.overrides.some((o) => o.kind === "page-break-before"));
  assert.ok(afterResetImg1.overrides.some((o) => o.kind === "image-layout" && o.widthPct === 75));

  assert.ok(await resetBlockLayoutOverrides(app, settings, manuscript.path, file, source, { paginationAnchor: parentAnchor }));
  let afterResetBlock = await loadLayoutStore(app, settings);
  assert.equal(afterResetBlock.overrides.length, 1, "resetting parent block must never erase nested image overrides");
  assert.equal(afterResetBlock.overrides[0].kind, "image-layout");
  assert.equal(afterResetBlock.overrides[0].widthPct, 75);

  // File lifecycle (duplicate / split / merge)
  const dupStore = duplicateLayoutForFile(afterResetBlock, "Evaluation.md", "Evaluation-copie.md", source);
  assert.equal(dupStore.overrides.filter((o) => o.file === "Evaluation-copie.md").length, 1);
  const splitStore = splitLayoutForFiles(afterResetBlock, "Evaluation.md", "PartA.md", source, "PartB.md", "Autre contenu.");
  assert.equal(splitStore.overrides.filter((o) => o.file === "PartA.md").length, 1);
  const mergedStore = mergeLayoutForFiles(splitStore, ["PartA.md"], "Merged.md", "# Fusion\n\n" + source);
  assert.equal(mergedStore.overrides.filter((o) => o.file === "Merged.md").length, 1);

  // Pandoc translates nested image width to {width=N%} and strips all markers without leak
  const injected = injectDocumentLayoutMarkers(source, store.overrides);
  const pandocOut = applyPandocDocumentLayoutMarkers(injected);
  assert.match(pandocOut, /^> !\[Serment du Jeu de paume\]\(Ressources\/serment\.png\)\{width=50%\}$/mu);
  assert.match(pandocOut, /^> !\[Serment du Jeu de paume\]\(Ressources\/serment\.png\)\{width=75%\}$/mu);
  assert.doesNotMatch(pandocOut, /FEUILLETS_LAYOUT_/u);
  assert.equal(await app.vault.read(file), source, "Markdown source remains untouched");
});

test("Lot A: collective [!questions] anchors are disjoint from individual questions, survive adding new questions in multi-block files, and never erase individual overrides", async () => {
  const source = [
    "## Activité 1",
    "",
    "> [!questions]",
    "> 1. Première question ?",
    "> 2. Deuxième question ?",
    "",
    "## Activité 2",
    "",
    "> [!questions]",
    "> 1. Question de l'activité 2 ?",
  ].join("\n");

  const { app, settings, manuscript, file } = makeVaultProject(source);
  const blocks = documentLayoutBlocks(source);
  const qBlock1 = blocks.find((b) => b.role === "questions");
  const qBlock2 = blocks.filter((b) => b.role === "questions")[1];
  const header1 = questionsHeaderLineRange(source, qBlock1);
  const block1AnswerAnchor = createSourceAnchor(source, header1.start, header1.end);
  const block1FullAnchor = createSourceAnchor(source, qBlock1.startOffset, qBlock1.endOffset);

  const q2Start = source.indexOf("> 2. Deuxième question ?");
  const q2Anchor = createSourceAnchor(source, q2Start, q2Start + "> 2. Deuxième question ?".length);

  // Set individual Q2 = 25mm space, block1 page-break, AND collective block1 = None (lines: 0)
  await applyDocumentLayoutChanges(app, settings, manuscript.path, file, source, { questionAnchor: q2Anchor, paginationAnchor: block1FullAnchor }, {
    question: { mode: "space", amount: 25, unit: "mm" },
    pagination: true,
  });
  assert.ok(await applyBlockAnswerChanges(app, settings, manuscript.path, file, source, block1AnswerAnchor, { mode: "none" }));

  // Verify ALL 3 overrides coexist cleanly with ZERO collision!
  const values = await documentLayoutValuesForTarget(app, settings, manuscript.path, file, source, {
    questionAnchor: q2Anchor,
    blockAnswerAnchor: block1AnswerAnchor,
    paginationAnchor: block1FullAnchor,
  });
  assert.deepEqual(values.question, { mode: "space", amount: 25, unit: "mm" });
  assert.deepEqual(values.blockAnswers, { mode: "none" });
  assert.equal(values.pagination, true);

  // Adding Q3 to Activity 1 while Activity 2 also has `> [!questions]`: collective anchor STILL resolves to Activity 1 ONLY!
  const withNewQuestion = source.replace(
    "> 2. Deuxième question ?",
    "> 2. Deuxième question ?\n> 3. Nouvelle question ajoutée ?",
  );
  const resolved1 = resolveQuestionsBlockTarget(block1AnswerAnchor, withNewQuestion);
  assert.ok(resolved1);
  assert.equal(resolved1.block.startOffset, qBlock1.startOffset);
  assert.notEqual(resolved1.block.startOffset, qBlock2.startOffset);

  // Resetting collective to "default" (or resetting the block) preserves individual Q2 = 25mm!
  assert.ok(await applyBlockAnswerChanges(app, settings, manuscript.path, file, source, block1AnswerAnchor, { mode: "default" }));
  const afterCollectiveReset = await documentLayoutValuesForTarget(app, settings, manuscript.path, file, source, {
    questionAnchor: q2Anchor,
    blockAnswerAnchor: block1AnswerAnchor,
    paginationAnchor: block1FullAnchor,
  });
  assert.deepEqual(afterCollectiveReset.blockAnswers, { mode: "default" });
  assert.deepEqual(afterCollectiveReset.question, { mode: "space", amount: 25, unit: "mm" }, "individual override must survive collective reset");
  assert.equal(afterCollectiveReset.pagination, true);

  // Duplicating a question verbatim fails closed on individual resolution
  const dupQ = "> [!questions]\n> 1. Identique ?\n> 2. Identique ?";
  const qStart = dupQ.indexOf("> 1. Identique ?");
  const q1a = createSourceAnchor(dupQ, qStart, qStart + "> 1. Identique ?".length);
  const shiftedDupQ = "> [!questions]\n> 1. Identique ?\n> 1. Identique ?\n> 2. Identique ?";
  assert.equal(resolveQuestionItemTarget(q1a, shiftedDupQ), null, "duplicated identical question fails closed");

  // Stripping markers removes BLOCK_ANSWER_* cleanly with zero leak
  const store = await loadLayoutStore(app, settings);
  await applyBlockAnswerChanges(app, settings, manuscript.path, file, source, block1AnswerAnchor, { mode: "lines", lines: 4 });
  const storeWithBlock = await loadLayoutStore(app, settings);
  const injected = injectDocumentLayoutMarkers(source, storeWithBlock.overrides);
  assert.match(injected, /FEUILLETS_LAYOUT_BLOCK_ANSWER_LINES_4/);
  assert.equal(stripDocumentLayoutMarkers(injected), source);
  void store;
});

test("Lot A (Chromium): full 5-level answer-space priority matrix + nested image CSS & caption preservation", async (ctx) => {
  const bundle = await build({
    stdin: {
      contents: `
        export { injectDocumentLayoutMarkers, applyDocumentLayoutMarkers, DOCUMENT_LAYOUT_EXPORT_CSS } from "./services/document-layout.ts";
        export { applyContentVariant } from "./services/content-variant-render.ts";
        export { createSourceAnchor } from "./services/source-anchor.ts";
      `,
      resolveDir: resolve("src"),
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "LotATest",
    external: ["electron", ...builtinModules, ...builtinModules.map((n) => `node:${n}`)],
    plugins: [{
      name: "obsidian-stub",
      setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: resolve("test/obsidian-runtime-stub.mjs") }));
      },
    }],
  });

  const browser = await chromium.launch({ headless: true });
  ctx.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const res = await page.evaluate(() => {
    const api = window.LotATest;
    window.createSpan = ({ cls = "" } = {}) => {
      const s = document.createElement("span");
      if (cls) s.className = cls;
      return s;
    };
    const style = document.createElement("style");
    style.textContent = `.callout { width: 500px; } figure { margin: 1em auto; } ${api.DOCUMENT_LAYOUT_EXPORT_CSS}`;
    document.head.appendChild(style);

    // Helper rendering minimal callout Markdown into DOM exactly like Obsidian
    function renderMarkedCallout(marked) {
      const root = document.createElement("div");
      const sections = marked.split(/\n\n(?=(?:FEUILLETS_LAYOUT_|> \[!))/u);
      for (const sec of sections) {
        const trimmed = sec.trim();
        if (!trimmed) continue;
        if (!trimmed.startsWith(">")) {
          const p = document.createElement("p");
          p.textContent = trimmed;
          root.appendChild(p);
          continue;
        }
        const lines = trimmed.split("\n").map((l) => l.replace(/^>\s?/u, ""));
        const header = lines[0].match(/^\[!(\w+)\]\s*(.*)$/u);
        const role = header ? header[1].toLowerCase() : "source";
        const callout = document.createElement("div");
        callout.className = `callout feuillets-semantic-role feuillets-role-${role}`;
        callout.setAttribute("data-callout", role);
        const content = document.createElement("div");
        content.className = "callout-content";
        if (role === "questions") {
          const ol = document.createElement("ol");
          for (const line of lines.slice(1)) {
            const m = line.match(/^\d+\.\s+(.*)$/u);
            if (!m) continue;
            const li = document.createElement("li");
            li.textContent = m[1];
            ol.appendChild(li);
          }
          content.appendChild(ol);
        } else {
          for (const line of lines.slice(1)) {
            if (!line.trim()) continue;
            if (/^!\[.*\]\(.*\)$/u.test(line.trim())) {
              const fig = document.createElement("figure");
              const img = document.createElement("img");
              img.setAttribute("src", "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
              img.setAttribute("width", "400");
              img.setAttribute("height", "200");
              const cap = document.createElement("figcaption");
              cap.textContent = line.match(/^!\[([^\]]*)\]/u)?.[1] || "";
              fig.appendChild(img);
              fig.appendChild(cap);
              content.appendChild(fig);
            } else {
              const p = document.createElement("p");
              p.textContent = line;
              content.appendChild(p);
            }
          }
        }
        callout.appendChild(content);
        root.appendChild(callout);
      }
      document.body.appendChild(root);
      api.applyDocumentLayoutMarkers(root);
      return root;
    }

    // 1. Nested image width (50%) + alignment (left) inside [!source]
    const imgMd = "> [!source] **Document 1**\n>\n> ![Légende doc 1](img.png)";
    const imgStart = imgMd.indexOf("> ![Légende doc 1](img.png)");
    const imgAnchor = api.createSourceAnchor(imgMd, imgStart, imgMd.length);
    const imgMarked = api.injectDocumentLayoutMarkers(imgMd, [
      { id: "n1", file: "f.md", kind: "image-layout", anchor: imgAnchor, widthPct: 50, alignment: "left" },
    ]);
    const imgRoot = renderMarkedCallout(imgMarked);
    const fig = imgRoot.querySelector("figure");
    const imgEl = fig.querySelector("img");
    const nestedImgResult = {
      widthPx: Math.round(imgEl.getBoundingClientRect().width),
      align: getComputedStyle(fig).textAlign,
      caption: fig.querySelector("figcaption")?.textContent,
      residual: imgRoot.textContent.includes("FEUILLETS_LAYOUT_"),
    };
    imgRoot.remove();

    // 2. Five-level answer-space priority matrix (with Q3 newly added!)
    const baseQ = "> [!questions]\n> 1. Q1 ?\n> 2. Q2 ?";
    const headerAnchor = api.createSourceAnchor(baseQ, 0, "> [!questions]".length);
    const q2Idx = baseQ.indexOf("> 2. Q2 ?");
    const q2Anchor = api.createSourceAnchor(baseQ, q2Idx, q2Idx + "> 2. Q2 ?".length);
    const grownQ = baseQ + "\n> 3. Q3 ajoutée ?";

    const measure = (overrides, variant = null) => {
      const marked = api.injectDocumentLayoutMarkers(grownQ, overrides);
      const root = renderMarkedCallout(marked);
      if (variant) api.applyContentVariant(root, variant);
      const items = Array.from(root.querySelectorAll("li")).map((li) => ({
        lines: li.querySelectorAll(".feuillets-answer-line").length,
        spaces: Array.from(li.querySelectorAll(".feuillets-answer-space")).map((s) => s.getAttribute("style")),
      }));
      const residual = root.textContent.includes("FEUILLETS_LAYOUT_");
      root.remove();
      return { items, residual };
    };

    const individualQ2 = { id: "q2", file: "f.md", kind: "answer-space", anchor: q2Anchor, amount: 25, unit: "mm" };
    const collectiveNone = { id: "c0", file: "f.md", kind: "answer-lines", anchor: headerAnchor, lines: 0 };
    const collective4 = { id: "c4", file: "f.md", kind: "answer-lines", anchor: headerAnchor, lines: 4 };
    const corrigeVariant = { id: "corrige", name: "Corrigé", excludedRoles: [], questionAnswerSpace: "hide" };
    const eleveVariant = { id: "eleve", name: "Élève", excludedRoles: [], questionAnswerSpace: "keep" };

    return {
      nestedImgResult,
      p1_corrige: measure([collective4, individualQ2], corrigeVariant),
      p2_collectiveNone: measure([collectiveNone, individualQ2], eleveVariant),
      p3_p4_uniformPlusIndividual: measure([collective4, individualQ2], eleveVariant),
      p5_autoRestoresIndividual: measure([individualQ2], eleveVariant),
      p5_pureAuto: measure([], eleveVariant),
    };
  });

  assert.equal(res.nestedImgResult.widthPx, 250, "50% of 500px callout width");
  assert.equal(res.nestedImgResult.align, "left");
  assert.equal(res.nestedImgResult.caption, "Légende doc 1");
  assert.equal(res.nestedImgResult.residual, false);

  // Priority 1: Corrigé hides ALL answer areas
  assert.deepEqual(res.p1_corrige.items, [{ lines: 0, spaces: [] }, { lines: 0, spaces: [] }, { lines: 0, spaces: [] }]);
  // Priority 2: Collective "None" hides ALL including Q2 individual override (without erasing it from store)
  assert.deepEqual(res.p2_collectiveNone.items, [{ lines: 0, spaces: [] }, { lines: 0, spaces: [] }, { lines: 0, spaces: [] }]);
  // Priority 3 & 4: Uniform 4 lines applies to Q1 AND newly added Q3, while Q2 keeps its 25mm space!
  assert.deepEqual(res.p3_p4_uniformPlusIndividual.items, [
    { lines: 4, spaces: [] },
    { lines: 0, spaces: ["height: 25mm;"] },
    { lines: 4, spaces: [] },
  ]);
  // Priority 5: Reverting collective to auto restores Q2=25mm and default 2 lines on Q1/Q3
  assert.deepEqual(res.p5_autoRestoresIndividual.items, [
    { lines: 2, spaces: [] },
    { lines: 0, spaces: ["height: 25mm;"] },
    { lines: 2, spaces: [] },
  ]);
  assert.deepEqual(res.p5_pureAuto.items, [
    { lines: 2, spaces: [] },
    { lines: 2, spaces: [] },
    { lines: 2, spaces: [] },
  ]);
});

test("Lot A: Preview & Editor menus expose nested-image controls, collective block-answers shortcut on questions, and scoped resets; DOCX/ODT honor nested figure alignment", async () => {
  const source = [
    "> [!source] **Document 1**",
    ">",
    "> ![Légende](img.png)",
    "",
    "> [!questions]",
    "> 1. Première ?",
    "> 2. Deuxième ?",
  ].join("\n");

  const { app, settings, manuscript, file } = makeVaultProject(source);

  // 1. Preview resolution on nested image vs parent block
  const imgEl = makeFakeDomEl("img");
  const figEl = makeFakeDomEl("figure", { attrs: { [SOURCE_IMAGE_INDEX_ATTR]: "0" }, children: [imgEl] });
  const contentEl = makeFakeDomEl("div", { classes: ["callout-content"], children: [figEl] });
  const titleEl = makeFakeDomEl("div", { classes: ["callout-title"], text: "Document 1" });
  const sourceBlockEl = makeFakeDomEl("div", {
    attrs: blockAttrs(file.path, source, 0, 2),
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-source"],
    children: [titleEl, contentEl],
  });
  assert.ok(sourceBlockEl);
  const nestedRes = resolvePreviewLayoutTarget(imgEl, source, source);
  assert.ok(nestedRes && nestedRes.isNestedImage === true && nestedRes.nestedImageIndex === 0);
  assert.ok(nestedRes.target.nestedImageAnchor && !nestedRes.target.paginationAnchor);

  const parentRes = resolvePreviewLayoutTarget(titleEl, source, source);
  assert.ok(parentRes && parentRes.isNestedImage === false && parentRes.target.paginationAnchor);

  // 2. Preview menu on nested image: ONLY Width + Alignment (no Placement, no Page break, no Keep with next)
  const view = Object.create(PreviewView.prototype);
  let shownMenu = null;
  const origShow = Menu.prototype.showAtPosition;
  Menu.prototype.showAtPosition = function () { shownMenu = this; return this; };
  try {
    view.app = { ...app, workspace: { getLeavesOfType: () => [{ view }] } };
    view.plugin = { settings, getProjectFolder: () => manuscript, refreshDocumentLayoutPageBreaks: async () => {} };
    view.onPreviewInteraction = () => {};
    view.fragmentsForAnchor = (a) => [a];
    view.markFollowedBlock = () => {};
    view.readFileForPreview = async (f, fb) => fb(f);
    view.refreshPreview = async () => {};
    const frame = { getBoundingClientRect: () => ({ left: 0, top: 0 }) };

    await view.onPreviewBlockContextMenu(frame, { target: imgEl, clientX: 10, clientY: 10, preventDefault() {} });
    const nestedTitles = shownMenu.items.filter((i) => !i.separator).map((i) => i.title);
    assert.deepEqual(nestedTitles, [
      t("preview.layout.header.image"),
      t("editorMenu.layout.imageWidth"),
      t("editorMenu.layout.alignment"),
      t("preview.layout.containerBlock"),
    ]);

    await shownMenu.items.find((i) => i.title === t("preview.layout.containerBlock")).click();
    assert.ok(shownMenu.items.some((i) => i.title === t("modal.layoutDirective.pageBreakBefore")));
    assert.ok(shownMenu.items.some((i) => i.title === t("editorMenu.layout.blockFrame")));
    assert.ok(!shownMenu.items.some((i) => i.title === t("editorMenu.layout.imageWidth")));
    await view.onPreviewBlockContextMenu(frame, { target: imgEl, clientX: 10, clientY: 10, preventDefault() {} });

    // Click 50 % -> reopen -> "Réinitialiser la disposition de l'image" appears
    await shownMenu.items.find((i) => i.title === t("editorMenu.layout.imageWidth")).submenu.items.find((i) => i.title === "50 %").click();
    await view.onPreviewBlockContextMenu(frame, { target: imgEl, clientX: 10, clientY: 10, preventDefault() {} });
    assert.ok(shownMenu.items.some((i) => i.title === t("editorMenu.layout.resetImage") && i.warning === true));

    // Preview menu on individual question shows BOTH individual "Zone de réponse…" AND collective "Zones de réponse du bloc"
    const li1 = makeFakeDomEl("li", { attrs: { [SOURCE_QUESTION_INDEX_ATTR]: "0" }, text: "Première ?" });
    const ol = makeFakeDomEl("ol", { children: [li1] });
    const qBlockEl = makeFakeDomEl("div", {
      attrs: blockAttrs(file.path, source, 4, 6),
      classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions"],
      children: [ol],
    });
    assert.ok(qBlockEl);
    await view.onPreviewBlockContextMenu(frame, { target: li1, clientX: 10, clientY: 10, preventDefault() {} });
    const qTitles = shownMenu.items.filter((i) => !i.separator).map((i) => i.title);
    assert.equal(qTitles[0], t("preview.layout.header.question"));
    assert.ok(qTitles.includes(t("editorMenu.layout.answerArea")));
    assert.ok(qTitles.includes(t("editorMenu.layout.blockAnswersOfBlock")));
    const collectiveSub = shownMenu.items.find((i) => i.title === t("editorMenu.layout.blockAnswersOfBlock")).submenu.items;
    assert.deepEqual(collectiveSub.map((i) => i.title), [
      t("editorMenu.layout.blockAnswersAuto"),
      t("editorMenu.layout.blockAnswersNone"),
      t("editorMenu.layout.blockAnswersLines"),
      t("editorMenu.layout.blockAnswersSpace"),
    ]);

    // Click "Aucune" -> collective override persisted on header line
    await collectiveSub[1].click();
    const afterNone = await loadLayoutStore(app, settings);
    assert.ok(afterNone.overrides.some((o) => o.kind === "answer-lines" && o.lines === 0 && o.anchor.quote === "> [!questions]"));
  } finally {
    Menu.prototype.showAtPosition = origShow;
  }

  // 3. Editor-menu parity on nested image line
  const handlers = {};
  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.app = { ...app, workspace: { on: (n, cb) => { (handlers[n] ||= []).push(cb); return {}; }, getLeavesOfType: () => [] } };
  plugin.settings = settings;
  plugin.getProjectFolder = () => manuscript;
  plugin.registerEvent = () => {};
  plugin.refreshDocumentLayoutPageBreaks = async () => {};
  plugin.registerLayoutDirectiveContextMenu();
  const editorMenu = new Menu();
  const mdView = new MarkdownView(); mdView.file = file;
  handlers["editor-menu"][0](editorMenu, { getValue: () => source, getCursor: () => ({ line: 2, ch: 0 }) }, mdView);
  const edTitles = editorMenu.items[0].submenu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.ok(edTitles.includes(t("editorMenu.layout.imageWidth")));
  assert.ok(edTitles.includes(t("editorMenu.layout.alignment")));
  assert.ok(!edTitles.includes(t("editorMenu.layout.imagePlacement")));

  // 4. DOCX & ODT honor nested <figure> alignment + widthPct
  const pngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const nestedImg = makeFakeDomEl("img", { attrs: { src: "data:image/png;base64,x" } });
  const nestedCap = makeFakeDomEl("figcaption", { text: "Légende interne" });
  const nestedFig = makeFakeDomEl("figure", {
    classes: ["feuillets-image-has-width", "feuillets-image-width-50", "feuillets-image-align-left"],
    children: [nestedImg, nestedCap],
  });
  const calloutNode = makeFakeDomEl("div", {
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-source"],
    children: [makeFakeDomEl("div", { classes: ["callout-content"], children: [nestedFig] })],
  });
  const imgMap = new Map([[nestedImg, { bytes: new Uint8Array(pngBytes), ext: "png", width: 800, height: 400, caption: "Légende interne" }]]);
  const docxBlocks = blockToParagraphs(calloutNode, new Map(), { fontSizePt: 12, lineHeight: 1.5, align: "left", profile: "document" }, {}, imgMap, null, 0, undefined, { widthTwips: 9000, heightTwips: 13000 });
  const buf = await Packer.toBuffer(new Document({ sections: [{ children: docxBlocks }] }));
  const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");
  assert.match(xml, /<w:jc w:val="left"\/>/u);
  assert.match(xml, /Légende interne/u);

  const odtImages = new Map([[nestedImg, { path: "Pictures/image1.png", bytes: new Uint8Array(pngBytes), mime: "image/png", widthCm: 8, heightCm: 4 }]]);
  const odtParagraphStyles = new Map();
  const odtXml = domToOdtContent(calloutNode, { images: odtImages, paragraphStyles: odtParagraphStyles });
  assert.equal(odtParagraphStyles.get("FeuilletsParagraph1")?.parent, "FeuilletsImageLeft");
  assert.equal(odtParagraphStyles.get("FeuilletsParagraph1")?.keepWithNext, true);
  assert.equal(odtParagraphStyles.get("FeuilletsParagraph2")?.parent, "FeuilletsCaption");
  assert.equal(odtParagraphStyles.get("FeuilletsParagraph2")?.properties?.alignment, "left");
  assert.match(odtXml, /Légende interne/u);

  // 5. All 6 locales define all 11 new Lot A keys
  const keys = [
    "editorMenu.layout.resetImage",
    "editorMenu.layout.resetQuestion",
    "editorMenu.layout.blockAnswers",
    "editorMenu.layout.blockAnswersOfBlock",
    "editorMenu.layout.blockAnswersAuto",
    "editorMenu.layout.blockAnswersNone",
    "editorMenu.layout.blockAnswersLines",
    "editorMenu.layout.blockAnswersLinesValue",
    "editorMenu.layout.blockAnswersSpace",
    "editorMenu.layout.blockAnswersSpaceValue",
    "preview.layout.header.questions",
  ];
  for (const [name, dict] of [["fr", fr], ["en", en], ["de", de], ["es", es], ["pt-br", ptBR], ["tr", tr]]) {
    for (const key of keys) {
      assert.equal(typeof dict[key], "string", `${name} missing ${key}`);
      assert.ok(dict[key].trim().length > 0, `${name} empty ${key}`);
    }
  }
});
