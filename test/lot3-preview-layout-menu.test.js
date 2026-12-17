import { test } from "node:test";
import assert from "node:assert/strict";
import { Menu, Notice, TFile, TFolder } from "obsidian";
import { PreviewView } from "../src/views/preview-view.js";
import {
  resolvePreviewLayoutTarget,
  SOURCE_BLOCK_PATH_ATTR,
  SOURCE_END_COL_ATTR,
  SOURCE_END_LINE_ATTR,
  SOURCE_QUESTION_INDEX_ATTR,
  SOURCE_START_COL_ATTR,
  SOURCE_START_LINE_ATTR,
  SOURCE_TEXT_ATTR,
} from "../src/views/preview-source-map.js";
import { buildLayoutDirectiveMenu } from "../src/ui/layout-directive-menu.js";
import { loadLayoutStore } from "../src/services/layout-store.js";
import { injectDocumentLayoutMarkers } from "../src/services/document-layout.js";
import { t } from "../src/i18n/index.js";
import { createFakeVault } from "./helpers/fake-vault.js";
import { fr } from "../src/i18n/fr.js";
import { en } from "../src/i18n/en.js";
import { de } from "../src/i18n/de.js";
import { es } from "../src/i18n/es.js";
import { ptBR } from "../src/i18n/pt-br.js";
import { tr } from "../src/i18n/tr.js";

function makeElement(tag, { attrs = {}, classes = [], parent = null, children = [] } = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    attributes: new Map(Object.entries(attrs)),
    classList: new Set(classes),
    parentElement: parent,
    children: [],
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (selector.startsWith("[") && selector.endsWith("]")) {
          const attr = selector.slice(1, -1);
          if (cur.attributes.has(attr)) return cur;
        } else if (selector.startsWith(".")) {
          if (cur.classList.has(selector.slice(1))) return cur;
        } else if (selector.split(",").some((part) => {
          const s = part.trim();
          if (s.startsWith(".")) return cur.classList.has(s.slice(1));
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
    querySelectorAll(selector) {
      const results = [];
      const attr = selector.startsWith("[") && selector.endsWith("]") ? selector.slice(1, -1) : null;
      const walk = (node) => {
        for (const child of node.children) {
          if (attr && child.attributes.has(attr)) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    },
  };
  for (const child of children) {
    child.parentElement = el;
    el.children.push(child);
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

function createPreviewHarness(source, { liveOverride = null } = {}) {
  const volume = new TFolder("Projet");
  const manuscript = new TFolder("Projet/Manuscrit");
  const file = new TFile(`${manuscript.path}/Cours.md`, source);
  volume.children = [manuscript]; manuscript.parent = volume;
  manuscript.children = [file]; file.parent = manuscript;
  const { vault, files } = createFakeVault([volume, manuscript, file]);

  const view = Object.create(PreviewView.prototype);
  const refreshes = [];
  const pageBreakRefreshes = [];
  const followedCalls = [];
  const notices = [];
  let shownMenu = null;
  let shownPos = null;

  const origShowAtPosition = Menu.prototype.showAtPosition;
  Menu.prototype.showAtPosition = function (pos) {
    shownMenu = this;
    shownPos = pos;
    return origShowAtPosition ? origShowAtPosition.call(this, pos) : this;
  };
  const origNoticeOnCreate = Notice.onCreate;
  Notice.onCreate = (msg) => { notices.push(String(msg)); };

  view.app = {
    vault,
    workspace: {
      getLeavesOfType: () => [{ view }],
    },
  };
  view.plugin = {
    settings: { projectFolder: manuscript.path },
    getProjectFolder: () => manuscript,
    refreshDocumentLayoutPageBreaks: async (f) => { pageBreakRefreshes.push(f.path); },
  };
  view.onPreviewInteraction = () => {};
  view.fragmentsForAnchor = (anchor) => [anchor];
  view.markFollowedBlock = (frags) => { followedCalls.push(frags); };
  view.readFileForPreview = async (f, fallback) => (liveOverride !== null ? liveOverride : fallback(f));
  view.refreshPreview = async (preservePosition) => { refreshes.push(preservePosition); };

  const frame = {
    getBoundingClientRect: () => ({ left: 100, top: 50 }),
    contentDocument: {
      listeners: {},
      addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); },
    },
  };
  view.bindPreviewBlockClicks(frame);

  const rightClick = async (target, x = 20, y = 30) => {
    shownMenu = null;
    shownPos = null;
    let prevented = false;
    await view.onPreviewBlockContextMenu(frame, {
      target,
      clientX: x,
      clientY: y,
      preventDefault: () => { prevented = true; },
    });
    return { menu: shownMenu, pos: shownPos, prevented, notices: [...notices] };
  };

  const cleanup = () => {
    Menu.prototype.showAtPosition = origShowAtPosition;
    Notice.onCreate = origNoticeOnCreate;
  };

  return { view, file, files, refreshes, pageBreakRefreshes, followedCalls, notices, rightClick, cleanup };
}

test("Lot 3: Preview context menu filters commands per block type, uses exact image labels, persists across reload, preserves scroll, and resets cleanly", async (ctx) => {
  const source = [
    "# La Révolution française",
    "",
    "![[serment.png|Serment du Jeu de paume]]",
    "",
    "Le 20 juin 1789, les députés du tiers état prêtent serment.",
    "",
    "> [!source] Extrait",
    "> Les hommes naissent et demeurent libres et égaux en droits.",
    "",
    "> [!questions]",
    "> 1. Quelle est la date de cet événement ?",
    "> 2. Qui prête serment ?",
  ].join("\n");

  const h = createPreviewHarness(source);
  ctx.after(() => h.cleanup());

  // 1. IMAGE BLOCK — click on <img> inside <p> inside .feuillets-doc-media-figure
  const imgEl = makeElement("img");
  const imgBlock = makeElement("p", { attrs: blockAttrs(h.file.path, source, 2, 2), children: [imgEl] });
  const figureWrapper = makeElement("div", { classes: ["feuillets-doc-media-figure"], children: [imgBlock] });

  const imgMenuRes = await h.rightClick(imgEl, 40, 60);
  assert.equal(imgMenuRes.prevented, true);
  assert.deepEqual(imgMenuRes.pos, { x: 140, y: 110 }, "iframe coordinates must be translated to host viewport");
  assert.ok(imgMenuRes.menu, "context menu must open on image");
  assert.equal(h.followedCalls.length, 1, "targeted block must be highlighted");

  const imgTitles = imgMenuRes.menu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.equal(imgTitles[0], t("preview.layout.header.image"));
  assert.ok(imgTitles.includes(t("editorMenu.layout.imageWidth")));
  assert.ok(imgTitles.includes(t("editorMenu.layout.alignment")));
  assert.ok(imgTitles.includes(t("editorMenu.layout.imagePlacement")));
  assert.ok(imgTitles.includes(t("modal.layoutDirective.pageBreakBefore")));
  assert.ok(imgTitles.includes(t("editorMenu.layout.keepWithNext")));
  assert.ok(!imgTitles.includes(t("editorMenu.layout.indent")), "image must not show paragraph indent");
  assert.ok(!imgTitles.includes(t("editorMenu.layout.spacing")), "image must not show paragraph spacing");
  assert.ok(!imgTitles.includes(t("editorMenu.layout.reset")), "reset is omitted when no directive is active");

  // Exact French image placement labels
  const placementGroup = imgMenuRes.menu.items.find((i) => i.title === t("editorMenu.layout.imagePlacement"));
  assert.deepEqual(
    placementGroup.submenu.items.map((i) => i.title),
    ["Automatique", "Image seule", "Image à gauche", "Image à droite"],
  );
  assert.equal(placementGroup.submenu.items[0].checked, true, "Automatique must be checked initially");

  // Apply Width 50% + Image à gauche + Keep with next
  const widthGroup = imgMenuRes.menu.items.find((i) => i.title === t("editorMenu.layout.imageWidth"));
  await widthGroup.submenu.items.find((i) => i.title === "50 %").click();
  await placementGroup.submenu.items.find((i) => i.title === "Image à gauche").click();
  await imgMenuRes.menu.items.find((i) => i.title === t("editorMenu.layout.keepWithNext")).click();

  assert.deepEqual(h.refreshes, [true, true, true], "every mutation must call refreshPreview(true) to preserve scroll");
  assert.equal(h.pageBreakRefreshes.length, 3);

  // Verify persistence in layout.json (simulating Obsidian reopen) & active indicators on reopened menu
  const persisted = await loadLayoutStore(h.view.app, h.view.plugin.settings);
  assert.equal(persisted.overrides.length, 2);
  const imgOverride = persisted.overrides.find((o) => o.kind === "image-layout");
  assert.equal(imgOverride.widthPct, 50);
  assert.equal(imgOverride.placement, "side-left");
  assert.ok(persisted.overrides.some((o) => o.kind === "keep-with-next"));

  // Reopen menu on figure wrapper padding itself (outside <p>): must still target the image!
  const reopenedImg = await h.rightClick(figureWrapper);
  const reopenedImgTitles = reopenedImg.menu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.ok(!reopenedImgTitles.includes(t("editorMenu.layout.alignment")), "alignment omitted when image is side-left");
  assert.ok(reopenedImgTitles.includes(t("editorMenu.layout.reset")), "reset appears once overrides are active");
  const reopenedPlacement = reopenedImg.menu.items.find((i) => i.title === t("editorMenu.layout.imagePlacement"));
  assert.equal(reopenedPlacement.submenu.items[2].checked, true, "Image à gauche must be checked");
  const reopenedReset = reopenedImg.menu.items.find((i) => i.title === t("editorMenu.layout.reset"));
  assert.equal(reopenedReset.warning, true);

  // Reset restores exact automatic state & untouched Markdown
  await reopenedReset.click();
  assert.deepEqual((await loadLayoutStore(h.view.app, h.view.plugin.settings)).overrides, []);
  assert.equal(injectDocumentLayoutMarkers(source, []), source);
  assert.equal(await h.view.app.vault.read(h.file), source, "Markdown must remain byte-identical");

  // 2. ORDINARY PARAGRAPH
  const paraEl = makeElement("p", { attrs: blockAttrs(h.file.path, source, 4, 4) });
  const paraMenuRes = await h.rightClick(paraEl);
  const paraTitles = paraMenuRes.menu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.equal(paraTitles[0], t("preview.layout.header.paragraph"));
  assert.ok(paraTitles.includes(t("editorMenu.layout.alignment")));
  assert.ok(paraTitles.includes(t("editorMenu.layout.indent")));
  assert.ok(paraTitles.includes(t("editorMenu.layout.spacing")));
  assert.ok(paraTitles.includes(t("modal.layoutDirective.pageBreakBefore")));
  assert.ok(paraTitles.includes(t("editorMenu.layout.keepWithNext")));
  assert.ok(!paraTitles.includes(t("editorMenu.layout.imageWidth")));

  // 3. SEMANTIC CALLOUT [!source] — only pagination + keepWithNext
  const sourceBlockEl = makeElement("div", {
    attrs: blockAttrs(h.file.path, source, 6, 7),
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-source"],
  });
  const sourceMenuRes = await h.rightClick(sourceBlockEl);
  const sourceTitles = sourceMenuRes.menu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.deepEqual(sourceTitles, [
    t("preview.layout.header.block"),
    t("modal.layoutDirective.pageBreakBefore"),
    t("editorMenu.layout.keepWithNext"),
    t("editorMenu.layout.blockFrame"),
  ]);

  // 4. QUESTION #2 inside [!questions] — clicking on child .feuillets-answer-line
  const answerLine = makeElement("span", { classes: ["feuillets-answer-line"] });
  const li2 = makeElement("li", { attrs: { [SOURCE_QUESTION_INDEX_ATTR]: "1" }, children: [answerLine] });
  const ol = makeElement("ol", { children: [li2] });
  const qBlock = makeElement("div", {
    attrs: blockAttrs(h.file.path, source, 9, 11),
    classes: ["callout", "feuillets-semantic-role", "feuillets-role-questions"],
    children: [ol],
  });
  assert.ok(qBlock);
  const resolvedQ = resolvePreviewLayoutTarget(answerLine, source, source);
  assert.ok(resolvedQ);
  assert.equal(resolvedQ.questionIndex, 1);
  assert.equal(
    source.slice(resolvedQ.context.question.anchor.startOffset, resolvedQ.context.question.anchor.endOffset),
    "> 2. Qui prête serment ?",
  );
  const qMenuRes = await h.rightClick(answerLine);
  const qTitles = qMenuRes.menu.items.filter((i) => !i.separator).map((i) => i.title);
  assert.equal(qTitles[0], t("preview.layout.header.question"));
  assert.ok(qTitles.includes(t("editorMenu.layout.answerArea")));
  assert.ok(qTitles.includes(t("modal.layoutDirective.pageBreakBefore")));
  assert.ok(qTitles.includes(t("editorMenu.layout.keepWithNext")));
});

test("Lot 3: fail-closed security refuses uncertain, stale, divergent, frontpage, or unmapped targets without writing", async (ctx) => {
  const source = "Premier paragraphe.\n\nSecond paragraphe.";
  const h = createPreviewHarness(source);
  ctx.after(() => h.cleanup());

  // 1. Unmapped element (e.g. extraction / collection without source markers)
  const unmapped = makeElement("p");
  const unmappedRes = await h.rightClick(unmapped);
  assert.equal(unmappedRes.menu, null);
  assert.equal(unmappedRes.prevented, false);

  // 2. Front page block
  const fpChild = makeElement("p", { attrs: blockAttrs(h.file.path, source, 0, 0) });
  makeElement("div", { classes: ["feuillets-frontpage"], children: [fpChild] });
  const fpRes = await h.rightClick(fpChild);
  assert.equal(fpRes.menu, null);

  // 3. Stale DOM (source text changed on disk since render)
  const staleEl = makeElement("p", { attrs: blockAttrs(h.file.path, source, 2, 2) });
  await h.view.app.vault.modify(h.file, "Premier paragraphe.\n\nParagraphe modifié.");
  const staleRes = await h.rightClick(staleEl);
  assert.equal(staleRes.menu, null, "stale block must never open mutation menu");
  assert.ok(staleRes.notices.some((msg) => msg.includes(t("preview.layout.uncertainTarget"))));

  // 4. Divergent unsaved live buffer (disk unchanged, live buffer shifted)
  await h.view.app.vault.modify(h.file, source);
  const hDiv = createPreviewHarness(source, { liveOverride: "Ligne insérée.\n\n" + source });
  ctx.after(() => hDiv.cleanup());
  const blockEl = makeElement("p", { attrs: blockAttrs(hDiv.file.path, source, 2, 2) });
  const divRes = await hDiv.rightClick(blockEl);
  assert.equal(divRes.menu, null, "divergent live buffer must refuse mutation");

  // 5. File edited WHILE menu is open: clicking item must abort before writing
  const hMid = createPreviewHarness(source);
  ctx.after(() => hMid.cleanup());
  const validEl = makeElement("p", { attrs: blockAttrs(hMid.file.path, source, 2, 2) });
  const openRes = await hMid.rightClick(validEl);
  assert.ok(openRes.menu);
  await hMid.view.app.vault.modify(hMid.file, "Texte entièrement remplacé.");
  await openRes.menu.items.find((i) => i.title === t("modal.layoutDirective.pageBreakBefore")).click();
  assert.deepEqual((await loadLayoutStore(hMid.view.app, hMid.view.plugin.settings)).overrides, []);
});

test("Lot 3: flat fallback menu (mobile / no setSubmenu) renders image and reset actions cleanly", () => {
  class FlatMenu extends Menu {
    addItem(cb) { return super.addItem((item) => { delete item.setSubmenu; cb(item); }); }
  }
  const menu = new FlatMenu();
  let resetCalled = 0;
  buildLayoutDirectiveMenu(menu, false, {
    pageBreak: async () => {},
    keepWithNext: async () => {},
    answer: () => {},
    image: async () => {},
    reset: async () => { resetCalled++; },
  }, {
    image: true,
    wrapped: false,
    headerTitle: t("preview.layout.header.image"),
    initialState: { pagination: true, image: { widthPct: 50, placement: "stacked" } },
  });
  assert.ok(menu.items.some((i) => i.title?.endsWith("Image seule") && i.checked === true));
  const resetItem = menu.items.find((i) => i.title === t("editorMenu.layout.reset"));
  assert.ok(resetItem && resetItem.warning === true && resetItem.disabled === false);
  resetItem.click();
  assert.equal(resetCalled, 1);
});

test("Lot 3: all 6 maintained i18n locales define every new layout and PDF oversized key", () => {
  const requiredKeys = [
    "editorMenu.layout.keepWithNext",
    "editorMenu.layout.reset",
    "editorMenu.layout.imageWidth",
    "editorMenu.layout.imageWidthAuto",
    "editorMenu.layout.imageWidthCustom",
    "editorMenu.layout.imageWidthCustomValue",
    "editorMenu.layout.imageWidthCustomPrompt",
    "editorMenu.layout.imageWidthInvalid",
    "editorMenu.layout.imagePlacement",
    "editorMenu.layout.imagePlacementAuto",
    "editorMenu.layout.imagePlacementStacked",
    "editorMenu.layout.imagePlacementSideLeft",
    "editorMenu.layout.imagePlacementSideRight",
    "editorMenu.layout.answerAreaNone",
    "editorMenu.layout.answerAreaLines",
    "editorMenu.layout.answerAreaSpace",
    "preview.layout.header.paragraph",
    "preview.layout.header.image",
    "preview.layout.header.question",
    "preview.layout.header.block",
    "preview.layout.uncertainTarget",
    "export.pdf.oversizedWarning",
  ];
  for (const [localeName, dict] of [["fr", fr], ["en", en], ["de", de], ["es", es], ["pt-br", ptBR], ["tr", tr]]) {
    for (const key of requiredKeys) {
      assert.equal(typeof dict[key], "string", `${localeName} missing key ${key}`);
      assert.ok(dict[key].trim().length > 0, `${localeName} empty key ${key}`);
    }
  }
});
