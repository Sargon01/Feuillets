import assert from "node:assert/strict";
import { builtinModules } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import JSZip from "jszip";

// From the repository root: node scripts/pagination-drop-caps-test.mjs
// Requires the Playwright Chromium browser. DOCX checks read OpenXML in memory.
const repository = fileURLToPath(new URL("../", import.meta.url));
const { outputFiles } = await build({
  stdin: {
    contents: `
      export { paginateManuscript, paginateManuscriptCooperatively } from "./src/services/export-pdf.ts";
      export { measureOpeningLines } from "./src/services/export-drop-caps.ts";
      export { paginateDom } from "./src/services/pagination-engine.ts";
      export { templateToCss } from "./src/utils/export-templates.ts";
      export { exportDocx } from "./src/services/export-docx.ts";
      export { createDefaultExportTemplateV2 } from "./src/services/export-template-v2.ts";
      export { compile } from "./src/services/compile-export.ts";
      export { renderManuscriptHtmlWithFrontPages } from "./src/services/export-render.ts";
      export { writeGeneratedIncluded } from "./src/services/book-composition.ts";
      export { markManuscript, markSegments, applyBlockSourceMarkers, applySourceMarkers,
        renderedOffsetToSourceOffset, sourceOffsetToRenderedOffset } from "./src/views/preview-source-map.ts";
      export { createFakeVault } from "./test/helpers/fake-vault.ts";
      export { MarkdownRenderer, TFile, TFolder } from "obsidian";
      export { Packer } from "docx";
    `,
    resolveDir: repository,
  },
  platform: "browser",
  alias: { obsidian: resolve(repository, "test/obsidian-runtime-stub.mjs") },
  external: ["electron", ...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
  format: "iife",
  globalName: "DropCapTests",
  bundle: true,
  write: false,
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const create = (tag, options) => {
      const el = document.createElement(tag);
      if (options?.cls) el.className = options.cls;
      if (options?.text) el.textContent = options.text;
      return el;
    };
    globalThis.createDiv = (options) => create("div", options);
    globalThis.createSpan = (options) => create("span", options);
    globalThis.createEl = create;
    Element.prototype.setCssProps = function (props) {
      for (const [key, value] of Object.entries(props)) this.style.setProperty(key, value);
    };
    Element.prototype.setCssStyles = function (styles) { Object.assign(this.style, styles); };
    Element.prototype.createEl = function (tag, options) {
      const el = create(tag, options);
      this.appendChild(el);
      return el;
    };
    Element.prototype.createDiv = function (options) { return this.createEl("div", options); };
    Element.prototype.createSpan = function (options) { return this.createEl("span", options); };
    const parse = (html) => new DOMParser().parseFromString(html, "text/html").body;
    const long = "Une phrase observe la rive, les arbres et leurs reflets sur la rivière. ".repeat(65);
    const input = parse(`
      <div class="feuillets-frontpage"><h1>Liminaire</h1><p>Pas de lettrine.</p></div>
      <p id="before">Avant les titres.</p><h1>Chapitre</h1><h3>Sous-titre</h3><p>&nbsp;</p>
      <ul><li><p>Liste.</p></li></ul><table><tr><td><p>Tableau.</p></td></tr></table>
      <blockquote><p>Citation.</p></blockquote><pre>Code</pre>
      <figure><figcaption>Légende.</figcaption></figure>
      <p class="feuillets-test-long" data-source-start-line="5">« <strong><em>Écoute <a href="https://example.org">la rive</a> <span class="feuillets-csl-citation">(Martin, 2025)</span><sup class="footnote-ref"><a href="#fn1">[1]</a></sup>. ${long}</em></strong>»</p>
      <h2>Chapitre court</h2><p id="short">Œil.</p><p id="after">Paragraphe suivant.</p>
      <h1>Séparateur</h1><hr><p id="after-rule">Suite.</p>
      <h1>Saut manuel</h1><p id="after-break" class="feuillets-page-break-before">Page suivante.</p>
      <h1>Ponctuation seule</h1><p>— …</p><p id="after-punctuation">Après.</p>
      <h1>RTL</h1><p dir="rtl">مرحبا بالعالم</p>
      <h1>Bibliographie</h1><div class="feuillets-csl-bibliography"><p id="bib">Bibliographie.</p></div>
      <p id="after-bib">Fin.</p>`);
    const container = document.createElement("div");
    container.append(...input.children);
    const tpl = {
      key: "test", label: "", pageSize: "A5", mirrorMargins: true,
      marginsCm: { top: 2.5, bottom: 2.5, right: 1.5, left: 2.5 },
      columns: { count: 2, gutterPt: 14 }, fontFamily: "Georgia", fontSizePt: 12, lineHeight: 1.3,
      indent: true, indentPt: 12, align: "left", header: { enabled: false }, footer: { enabled: false },
      headings: { h1: {}, h2: {}, h3: {} },
      dropCap: { enabled: true, afterH1: true, afterH2: true, lines: 5, spacingPt: 7, colorHex: "#722733", fontFamily: "Didot" },
    };
    const footnotes = [{ id: "fn1", html: "<p>Note conservée.</p>" }];
    const api = globalThis.DropCapTests;
    const original = container.innerHTML;
    const sync = api.paginateManuscript(container, footnotes, {}, tpl);
    const coop = await api.paginateManuscriptCooperatively(container, footnotes, {}, tpl, "", "", {}, { budgetMs: 2 });
    const composed = parse(sync.pagesHtml);
    const parts = [...composed.querySelectorAll(".feuillets-test-long")];
    const withoutCaps = { ...tpl, dropCap: undefined };
    const disabled = api.paginateManuscript(container, footnotes, {}, { ...tpl, dropCap: { ...tpl.dropCap, enabled: false } });
    const absent = api.paginateManuscript(container, footnotes, {}, withoutCaps);
    const capsWithLevels = [true, false].map((afterH1) => {
      const result = api.paginateManuscript(container, footnotes, {}, { ...tpl, dropCap: { ...tpl.dropCap, afterH1, afterH2: !afterH1 } });
      return [...parse(result.pagesHtml).querySelectorAll(".feuillets-drop-cap")]
        .map((block) => block.id || "long");
    });
    const edgeTpl = { ...tpl, dropCap: { ...tpl.dropCap, lines: 3 } };
    const paginateEdge = (heightPx) => {
      const blocks = document.createElement("div");
      blocks.append(...parse('<div style="height:60px"></div><h1 style="font-size:12px;line-height:12px;margin:0">Titre</h1><p>« <em>À</em> l’aube. »</p>').children);
      return api.paginateDom(Array.from(blocks.children), {
        widthPx: 160, heightPx, fontFamily: "Georgia", fontSizePt: 12, lineHeight: 1.3, css: api.templateToCss(edgeTpl), dropCap: edgeTpl.dropCap,
      }).map((page) => page.bodyNodes.find((el) => el.tagName === "P")).filter(Boolean);
    };
    const nearBottom = paginateEdge(94);
    const tinyPage = paginateEdge(35);
    const stylesheet = document.createElement("style");
    stylesheet.textContent = api.templateToCss(tpl);
    document.head.appendChild(stylesheet);
    document.body.append(...composed.children);
    const overflow = [...document.querySelectorAll(".pdf-page-content, .pdf-page-body-columns")].some((el) =>
      el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    const short = document.querySelector("#short");
    const after = document.querySelector("#after");
    return {
      equal: sync.pagesHtml === coop?.pagesHtml,
      disabled: disabled.pagesHtml === absent.pagesHtml && api.templateToCss(withoutCaps) === api.templateToCss({ ...tpl, dropCap: { ...tpl.dropCap, enabled: false } }),
      unchanged: original === container.innerHTML,
      text: parts.map((el) => el.textContent).join("") === container.querySelector(".feuillets-test-long").textContent.replace("[1]", "1"),
      caps: document.querySelectorAll(".feuillets-drop-cap").length,
      fragments: parts.length,
      continued: parts.slice(1).every((el) => el.matches(".feuillets-pagination-fragment-continuation") && !el.matches(".feuillets-drop-cap") && el.querySelector("strong em")),
      glyph: parts[0]?.querySelector(".feuillets-drop-cap-glyph strong em")?.textContent,
      link: parts[0]?.querySelector('a[href="https://example.org"]')?.textContent,
      citation: parts[0]?.querySelector(".feuillets-csl-citation")?.textContent,
      noteCall: parts.reduce((count, part) => count + part.querySelectorAll("sup.footnote-ref").length, 0),
      notes: document.body.textContent.split("Note conservée.").length - 1,
      sources: parts.every((el) => el.getAttribute("data-source-start-line") === "5"),
      overflow,
      shortCleared: short.offsetTop + short.offsetHeight <= after.offsetTop || after.offsetLeft !== short.offsetLeft,
      shortIndent: getComputedStyle(short).textIndent,
      afterIndent: getComputedStyle(after).textIndent,
      capsWithLevels,
      nextPageCap: nearBottom[0]?.querySelector(".feuillets-drop-cap-raised-glyph")?.textContent,
      tinyPagePlain: tinyPage.length === 1 && !tinyPage[0].matches(".feuillets-drop-cap") && tinyPage[0].textContent === "« À l’aube. »",
    };
  });
  console.log(result);
  assert.equal(result.equal, true, "synchronous and cooperative output");
  assert.equal(result.disabled, true, "no extra CSS or pagination when disabled");
  assert.equal(result.unchanged, true, "original DOM integrity");
  assert.equal(result.text, true, "fragmented rich text integrity");
  assert.equal(result.caps, 2, "only the two eligible openings");
  assert.ok(result.fragments > 2, "paragraph spans multiple pages");
  assert.equal(result.continued, true);
  assert.equal(result.glyph, "É");
  assert.equal(result.link, "la rive");
  assert.equal(result.citation, "(Martin, 2025)");
  assert.equal(result.noteCall, 1);
  assert.equal(result.notes, 1);
  assert.equal(result.sources, true);
  assert.equal(result.overflow, false);
  assert.equal(result.shortCleared, true);
  assert.equal(result.shortIndent, "0px");
  assert.equal(result.afterIndent, "16px");
  assert.deepEqual(result.capsWithLevels, [["long"], ["short"]]);
  assert.equal(result.nextPageCap, "À");
  assert.equal(result.tinyPagePlain, true);

  const compiledPreview = await page.evaluate(async () => {
    const api = globalThis.DropCapTests;
    const project = new api.TFolder("Book");
    const manuscript = new api.TFolder("Book/Manuscript");
    const research = new api.TFolder("Book/_Recherche");
    const bibliography = new api.TFolder("Book/_Recherche/Bibliographie");
    const prose = "Écoute la rive. " + "Le jour se lève sur les arbres et le fleuve. ".repeat(100).trimEnd();
    const source = new api.TFile("Book/Manuscript/Chapter.md", `# Chapitre\n\n${prose}`);
    const reference = new api.TFile("Book/_Recherche/Bibliographie/Reference.md", "---\ntitle: River\nauthor: Martin\n---\n");
    for (const [parent, children] of [[project, [manuscript, research]], [research, [bibliography]], [bibliography, [reference]], [manuscript, [source]]]) {
      parent.children = children;
      for (const child of children) child.parent = parent;
    }
    const { vault } = api.createFakeVault([project, manuscript, research, bibliography, source, reference]);
    vault.cachedRead = vault.read;
    const app = { vault, metadataCache: { getFileCache: (file) => ({ frontmatter: file === reference ? { author: "Martin", title: "River" } : {} }) } };
    const meta = {};
    api.writeGeneratedIncluded(meta, "bibliography", true);
    const settings = { projectFolder: manuscript.path, level1Role: "chapitres", orders: {}, separator: "\n\n",
      activePreset: -1, compilePresets: [], exportFrenchTypography: false, projectMeta: { [manuscript.path]: meta } };
    const compiled = await api.compile(app, settings, null, { type: "project", projectRoot: manuscript.path }, null, { writeOutput: false });
    const segments = compiled.segments.map(({ renderText, ...segment }) => ({ ...segment, text: renderText ?? segment.text }));
    const position = (line, text) => ({ start: { line, col: 0 }, end: { line, col: text.length }, text });
    const byPath = new Map([[source.path, { leadingSkip: 0, sections: [position(0, "# Chapitre"), position(2, prose)] }]]);
    // Only Obsidian's Markdown renderer is simulated. Compilation, removal
    // of generated-segment markers, pagination and offset mapping are real.
    api.MarkdownRenderer.render = async (_app, markdown, container) => {
      for (const block of markdown.trim().split(/\n\n+/u)) {
        const heading = /^(#{1,6}) (.+)$/u.exec(block);
        container.createEl(heading ? `h${heading[1].length}` : "p", { text: heading ? heading[2] : block });
      }
    };
    const tpl = { key: "test", label: "Test", pageSize: "A5", fontFamily: "Georgia", fontSizePt: 12, lineHeight: 1.5,
      headings: { h1: {} }, dropCap: { enabled: true, kind: "raised", afterH1: true, afterH2: false, lines: 3, spacingPt: 4 } };
    const render = async (input) => {
      const { containerEl, footnotes } = await api.renderManuscriptHtmlWithFrontPages(app,
        api.markManuscript(input, settings.separator), api.markSegments(input), source.path, null,
        (dom) => api.applyBlockSourceMarkers(dom, byPath), undefined, settings.separator, true);
      api.applySourceMarkers(containerEl);
      const composed = await api.paginateManuscriptCooperatively(containerEl, footnotes, settings, tpl);
      return new DOMParser().parseFromString(composed.pagesHtml, "text/html");
    };
    const preview = await render(segments);
    // Negative control: the same compiled reference qualifies as an opening
    // when its exclusion flag is deliberately removed.
    const control = await render(segments.map((segment) => ({ ...segment, dropCapExcluded: false })));
    const fragments = [...preview.querySelectorAll('p[data-source-start-line="2"]')];
    const rendered = fragments.map((p) => p.textContent).join("");
    const offsets = [0, fragments[0].textContent.length + 1, prose.length - 1];
    const referenceParagraph = (doc) => [...doc.querySelectorAll("p")].find((p) => p.textContent.includes("Martin"));
    const excluded = referenceParagraph(preview);
    return {
      excludedByCompiler: segments.some((segment) => segment.dropCapExcluded && segment.text.includes("Martin")),
      excludedByPreview: excluded?.matches(".feuillets-drop-cap-excluded") && !excluded.matches(".feuillets-drop-cap, [data-source-block-path]"),
      qualifiesWithoutExclusion: referenceParagraph(control)?.matches(".feuillets-drop-cap"),
      markersRemoved: !/FEUILLETS-(?:SRC|DROP-CAP-EXCLUSION)/u.test(preview.body.textContent),
      fragments: fragments.length,
      styledFragments: fragments.filter((p) => p.matches(".feuillets-drop-cap")).length,
      sources: fragments.every((p) => p.getAttribute("data-source-block-path") === source.path && p.getAttribute("data-source-text") === prose),
      textPreserved: rendered === prose && await vault.read(source) === `# Chapitre\n\n${prose}`,
      offsets: offsets.map((offset) => [offset, api.sourceOffsetToRenderedOffset(prose, rendered, offset), api.renderedOffsetToSourceOffset(prose, rendered, offset)]),
    };
  });
  assert.equal(compiledPreview.excludedByCompiler, true);
  assert.equal(compiledPreview.excludedByPreview, true);
  assert.equal(compiledPreview.qualifiesWithoutExclusion, true);
  assert.equal(compiledPreview.markersRemoved, true);
  assert.ok(compiledPreview.fragments > 1);
  assert.equal(compiledPreview.styledFragments, 1);
  assert.equal(compiledPreview.sources, true);
  assert.equal(compiledPreview.textPreserved, true);
  for (const [expected, rendered, source] of compiledPreview.offsets) {
    assert.equal(rendered, expected);
    assert.equal(source, expected);
  }
  console.log("Compiled bibliography exclusion and bidirectional preview source offsets verified");

  const adaptive = await page.evaluate(() => {
    const { paginateDom, templateToCss } = globalThis.DropCapTests;
    const dropCap = { enabled: true, afterH1: true, afterH2: true, lines: 3, spacingPt: 4 };
    const template = { fontFamily: "Georgia", fontSizePt: 12, lineHeight: 1.5, align: "left", indent: true, indentPt: 18 };
    const render = (html, widthPx, choices = {}, body = {}) => {
      const tpl = { ...template, ...body, dropCap: { ...dropCap, ...choices } };
      const content = document.createElement("div");
      content.innerHTML = `<h2>Ouverture</h2>${html}`;
      const geometry = { widthPx, heightPx: 1400, ...tpl, css: templateToCss(tpl) };
      const result = paginateDom(Array.from(content.children), geometry).flatMap((part) => part.bodyNodes);
      const host = document.createElement("div");
      document.body.append(host);
      const root = host.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(geometry.css);
      root.adoptedStyleSheets = [sheet];
      const bodyEl = document.createElement("body");
      bodyEl.style.width = `${widthPx}px`;
      bodyEl.append(...result);
      root.append(bodyEl);
      const [opening, following] = bodyEl.querySelectorAll("p");
      const cap = opening.querySelector(".feuillets-drop-cap-raised-glyph");
      const type = opening.getAttribute("data-feuillets-drop-lines") ?? (cap ? "raised"
        : opening.querySelector(".feuillets-opening-small-caps") ? "small-caps" : "none");
      const range = document.createRange();
      range.selectNodeContents(opening.lastChild);
      const textLineX = Array.from(range.getClientRects()).filter((rect) => rect.width).map((rect) => rect.left);
      const info = {
        type, text: opening.textContent,
        small: [...opening.querySelectorAll(".feuillets-opening-small-caps")].map((el) => el.textContent).join(""),
        bold: opening.querySelector("strong .feuillets-opening-small-caps")?.textContent,
        italic: opening.querySelector("em .feuillets-opening-small-caps")?.textContent,
        link: opening.querySelector("a .feuillets-opening-small-caps")?.textContent,
        indent: getComputedStyle(opening).textIndent,
        followingIndent: following ? getComputedStyle(following).textIndent : null,
        capSize: cap && getComputedStyle(cap).fontSize,
        headingClear: !cap || cap.getBoundingClientRect().top >= bodyEl.querySelector("h2").getBoundingClientRect().bottom,
        nextLinesFlush: textLineX.length > 1 && textLineX.slice(1).every((left) => Math.abs(left - opening.getBoundingClientRect().left) < 1),
      };
      host.remove();
      return info;
    };
    const breakable = "Éloignez doucement les volets pendant que la rivière reflète les arbres.";
    const long = Array(8).fill(breakable).join(" ");
    const ragged = "<p>Voici le premier jour de pluie.<br>La rivière entrait dans son lit.<br>Un.</p>";
    return {
      widths: [180, 290, 620].map((width) => render(`<p>${breakable}</p>`, width).type),
      height: [2, 3, 5].map((lines) => render(`<p>${long}</p>`, 300, { lines }).type),
      ragged: ["auto", "none"].map((shortParagraphs) => render(ragged, 465, { shortParagraphs }).type),
      raised: render(`<p><em>Ê</em>${long.slice(1)}</p><p>Suite.</p>`, 235, { kind: "raised" }, { fontFamily: "Times New Roman", lineHeight: 2 }),
      quote: render("<p>« <em>À</em> l’aube. »</p>", 240),
      one: render("<p>Œil.</p>", 215, {}, { fontFamily: "Arial", lineHeight: 1 }),
      short: ["raised", "small-caps", "none"].map((shortParagraphs) =>
        render("<p>Élan sans fin.</p><p>Suite.</p>", 350, { shortParagraphs })),
      dialogues: ["—", "–"].map((dash) => render(`<p>${dash} <strong>Qu’</strong><em>es-tu</em> <a href="https://example.org">toi-même</a> à l’aube ?</p><p>Suite.</p>`, 360)),
      ignored: render("<p>— Écoute les oiseaux.</p><p>Suite.</p>", 350, { dialogue: "none", kind: "raised" }),
      inlineInitialLetterSupport: CSS.supports("initial-letter", "2 1"),
    };
  });
  console.log(adaptive);
  assert.deepEqual(adaptive.widths, ["3", "2", "raised"]);
  assert.deepEqual(adaptive.height, ["2", "3", "5"]);
  assert.deepEqual(adaptive.ragged, ["2", "3"], "automatic adaptation leaves the very short last line below the cap");
  assert.equal(adaptive.quote.type, "raised");
  assert.equal(adaptive.quote.text, "« À l’aube. »");
  assert.equal(adaptive.one.type, "raised");
  assert.equal(adaptive.one.text, "Œil.");
  assert.equal(adaptive.raised.type, "raised");
  assert.equal(adaptive.raised.capSize, "48px");
  assert.equal(adaptive.raised.headingClear, true);
  assert.equal(adaptive.raised.nextLinesFlush, true);
  assert.equal(adaptive.raised.followingIndent, "24px");
  assert.deepEqual(adaptive.short.map(({ type, indent, followingIndent }) => [type, indent, followingIndent]),
    [["raised", "0px", "24px"], ["small-caps", "0px", "24px"], ["none", "24px", "24px"]]);
  for (const [index, item] of adaptive.dialogues.entries()) {
    assert.equal(item.type, "small-caps");
    assert.equal(item.text, `${["—", "–"][index]} Qu’es-tu toi-même à l’aube ?`);
    assert.equal(item.small, "u’es-tu toi-même à");
    assert.equal(item.bold, "u’");
    assert.equal(item.italic, "es-tu");
    assert.equal(item.link, "toi-même");
    assert.equal(item.indent, "0px");
    assert.equal(item.followingIndent, "24px");
  }
  assert.equal(adaptive.ignored.type, "none");
  assert.equal(adaptive.ignored.indent, "24px");

  const { documents, wrappingCases, adaptiveCases, raisedSpacingCases } = await page.evaluate(async () => {
    const { createDefaultExportTemplateV2, exportDocx, MarkdownRenderer, Packer } = globalThis.DropCapTests;
    Packer.toBuffer = (doc) => Packer.toArrayBuffer(doc);
    MarkdownRenderer.render = async (_app, _markdown, container) => {
      const fixture = new DOMParser().parseFromString(`
        <p>FEUILLETS-SCENE:reset</p><h1>Titre de compilation</h1>
        <p>FEUILLETS-SCENE:fsx</p><h2>Sous-titre</h2>
        <p>« <em><strong>É</strong>coute</em> <a href="https://example.org">les mots</a> <span class="feuillets-csl-font-italic">(A, 2026)</span><sup class="footnote-ref"><a href="#fn1">1</a></sup>. ${"La rivière traverse doucement les prés et les arbres. ".repeat(30)}</p>
        <h2>Second</h2><p>Autre paragraphe.</p>
        <section class="footnotes"><ol><li id="fn1"><p>Note <em>intacte</em>.</p></li></ol></section>
      `, "text/html");
      container.append(...fixture.body.children);
    };
    const template = createDefaultExportTemplateV2();
    template.body.firstLineIndentPt = 12;
    template.body.dropCap = { enabled: true, afterH1: true, afterH2: false, lines: 4, spacingPt: 7, colorHex: "#722733", fontFamily: "Didot" };
    template.headings.h1.fontFamily = "Avenir Next";
    template.headings.h2.fontFamily = "Helvetica Neue";
    template.headings.h3.fontFamily = "Georgia";
    template.headings.h4.fontFamily = "Courier New";
    template.headings.h5.fontFamily = "Didot";
    template.headings.h6.fontFamily = "Palatino";
    const input = { markdown: "", title: "Drop caps", author: "", sourcePath: "", template };
    const enabled = await exportDocx({}, {}, input);
    template.body.dropCap.enabled = false;
    const disabled = await exportDocx({}, {}, input);
    const bytes = (doc) => Array.from(new Uint8Array(doc));

    MarkdownRenderer.render = async (_app, markdown, container) => {
      const blocks = [
        ["h1", "Chapitre"],
        ["p", markdown + "coute la rivière et le vent qui traverse le village. " + "Il observe la rivière. ".repeat(25).trim()],
        ["p", "Le paragraphe suivant conserve son alinéa."],
      ];
      for (const [tag, text] of blocks) {
        const block = document.createElement(tag);
        block.textContent = text;
        container.appendChild(block);
      }
    };
    const wrappingCases = [];
    const letters = ["É", "È", "Ê", "À", "Ç", "E"];
    const fonts = ["Times New Roman", "Georgia", "Arial"];
    for (const [group, lines] of [2, 3, 5].entries()) {
      for (const lineHeight of [1, 1.5, 2]) {
        for (const firstLineIndentPt of [0, 18]) {
          const reproduction = lines === 3 && lineHeight === 2 && firstLineIndentPt === 18;
          const initial = reproduction ? "É" : letters[wrappingCases.length % letters.length];
          const font = reproduction ? fonts[0] : fonts[group];
          Object.assign(template.body, {
            fontFamily: "Times New Roman", fontSizePt: 12, lineHeight, firstLineIndentPt,
            dropCap: { enabled: true, afterH1: true, afterH2: false, lines, spacingPt: 4, fontFamily: font },
          });
          const doc = bytes(await exportDocx({}, {}, { ...input, markdown: initial }));
          wrappingCases.push({ lines, lineHeight, firstLineIndentPt, initial, font, doc });
        }
      }
    }
    MarkdownRenderer.render = async (_app, markdown, container) => {
      const fixture = new DOMParser().parseFromString(`<h1>Chapitre</h1><p>${markdown}</p><p>Suite ordinaire.</p>`, "text/html");
      container.append(...fixture.body.children);
    };
    const adaptiveCases = [];
    const cases = [
      { name: "auto one word", html: "Œil." },
      { name: "auto two lines", html: "Écoute la rivière dans le silence. Le soleil se reflète sous les arbres de la rive. Il faisait encore frais, ce matin-là." },
      { name: "raised", kind: "raised", html: '« <strong><em>Ç</em></strong>a commence près du <a href="https://example.org">pont</a>. ' + "Le jour blanchit déjà au loin. ".repeat(20) + " »" },
      { name: "short small caps", shortParagraphs: "small-caps", html: '<strong>Élan</strong> vers le <em>fleuve</em>.' },
      { name: "dialogue", html: '— <strong>Qu’</strong><em>es-tu</em> <a href="https://example.org">toi-même</a> à l’aube ?' },
      { name: "en dash", html: "– À demain." },
      { name: "untreated dialogue", dialogue: "none", html: "— Êtes-vous ici ?" },
      { name: "untreated opening", shortParagraphs: "none", html: "À l’aube." },
    ];
    for (const { name, html, ...choices } of cases) {
      Object.assign(template.body, {
        fontFamily: "Times New Roman", lineHeight: 2, firstLineIndentPt: 18,
        dropCap: { enabled: true, afterH1: true, afterH2: false, lines: 3, spacingPt: 4, fontFamily: "Georgia", colorHex: "#73253d", ...choices },
      });
      const withOpening = await exportDocx({}, {}, { ...input, markdown: html });
      template.body.dropCap.enabled = false;
      const plain = await exportDocx({}, {}, { ...input, markdown: html });
      adaptiveCases.push({ name, doc: bytes(withOpening), plain: bytes(plain) });
    }
    const raisedSpacingCases = [];
    for (const lineHeight of [1, 1.5, 2]) {
      for (const [initial, font] of [["É", "Times New Roman"], ["É", "Arial"], ["Ç", "Didot"]]) {
        Object.assign(template.body, {
          fontFamily: "Times New Roman", lineHeight, paragraphSpacingBeforePt: 4, paragraphSpacingAfterPt: 6,
          dropCap: { enabled: true, kind: "raised", afterH1: true, afterH2: false, lines: 3, fontFamily: font, spacingPt: 4 },
        });
        const doc = await exportDocx({}, {}, { ...input, markdown: `<em>${initial}</em>cho.` });
        raisedSpacingCases.push({ lineHeight, initial, font, doc: bytes(doc) });
      }
    }
    return { documents: [bytes(enabled), bytes(disabled)], wrappingCases, adaptiveCases, raisedSpacingCases };
  });
  const [enabledZip, disabledZip] = await Promise.all(documents.map((bytes) => JSZip.loadAsync(Uint8Array.from(bytes))));
  const [enabledXml, disabledXml, styles, notes, relationships] = await Promise.all([
    enabledZip.file("word/document.xml").async("string"),
    disabledZip.file("word/document.xml").async("string"),
    enabledZip.file("word/styles.xml").async("string"),
    enabledZip.file("word/footnotes.xml").async("string"),
    enabledZip.file("word/_rels/document.xml.rels").async("string"),
  ]);
  const frame = enabledXml.split("</w:p>").find((paragraph) => paragraph.includes("<w:framePr"));
  assert.ok(frame);
  assert.equal(enabledXml.match(/<w:framePr /gu).length, 1);
  assert.match(frame, /<w:framePr[^>]*w:dropCap="drop"[^>]*w:hSpace="140"[^>]*w:lines="4"/u);
  assert.match(frame, /<w:rFonts[^>]*w:ascii="Didot"[^>]*\/>[^]*<w:b\/>[^]*<w:i\/>[^]*<w:color w:val="722733"\/>[^]*<w:sz w:val="\d+"\/>[^]*É/u);
  assert.match(enabledXml, /<w:ind w:firstLine="0"\//u);
  assert.match(enabledXml, /<w:footnoteReference w:id="1"\//u);
  assert.match(enabledXml, /<w:hyperlink[^>]*>[^]*les mots[^]*<\/w:hyperlink>/u);
  assert.match(relationships, /Target="https:\/\/example\.org"/u);
  assert.match(notes, /Note [^]*<w:i\/>[^]*intacte/u);
  for (const [index, font] of ["Avenir Next", "Helvetica Neue", "Georgia", "Courier New", "Didot", "Palatino"].entries()) {
    const heading = styles.split("</w:style>").find(style => style.includes(`w:styleId="Heading${index + 1}"`));
    assert.match(heading ?? "", new RegExp(`w:ascii="${font}"`, "u"));
  }
  assert.doesNotMatch(disabledXml, /w:framePr/u);
  const textRuns = (xml) => [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu)].map((match) => match[1]).join("");
  assert.equal(textRuns(enabledXml), textRuns(disabledXml));
  console.log("DOCX: native frame, runs, footnote, links and heading fonts verified");

  let shiftedGlyphs = 0;
  let tallerFrames = 0;
  for (const { lines, lineHeight, firstLineIndentPt, initial, font, doc } of wrappingCases) {
    const zip = await JSZip.loadAsync(Uint8Array.from(doc));
    const xml = await zip.file("word/document.xml").async("string");
    const styleXml = await zip.file("word/styles.xml").async("string");
    const [, cap, opening, following] = xml.match(/<w:p>[\s\S]*?<\/w:p>/gu);
    const frame = cap.match(/<w:framePr\b[^>]*\/>/u)?.[0];
    assert.ok(frame);
    assert.match(frame, /w:dropCap="drop"[^>]*w:hSpace="80"[^>]*w:wrap="around"/u);
    assert.match(frame, new RegExp(`w:lines="${lines}"`, "u"));
    assert.doesNotMatch(frame, /w:hRule=|w:h="[1-9]/u);
    const capLine = cap.match(/<w:spacing w:after="0" w:before="0" w:line="(\d+)" w:lineRule="exact"\/>/u);
    assert.ok(capLine);
    assert.match(frame, /w:y="0"/u);
    const headroom = Number(opening.match(/<w:spacing[^>]*w:before="(\d+)"/u)?.[1] ?? 0);
    assert.equal(Number(capLine[1]) - headroom, 12 * lineHeight * lines * 20, "ink room preserves the wrap height beside the body text");
    assert.equal(textRuns(cap), initial);
    assert.match(cap, new RegExp(`w:ascii="${font}"`, "u"));
    assert.match(cap, new RegExp(`w:sz w:val="${Math.round(2 * (12 + (lines - 1) * 12 * lineHeight / 0.72))}"`, "u"));
    assert.match(opening, /<w:ind w:firstLine="0"\/>/u);
    assert.doesNotMatch(opening, /w:lineRule=|w:left=|w:hanging=/u);
    assert.match(styleXml, new RegExp(`<w:pPrDefault><w:pPr><w:spacing w:line="${lineHeight * 240}"/>`, "u"));
    if (firstLineIndentPt) assert.match(following, /<w:ind w:firstLine="18pt"\/>/u);
    else assert.doesNotMatch(following, /<w:ind\b/u);
    if (cap.includes("<w:position ")) shiftedGlyphs++;
    if (headroom > 0) tallerFrames++;
  }
  assert.ok(shiftedGlyphs > 0, "cases exercise baseline positioning");
  assert.ok(tallerFrames > 0, "cases exercise extra ink room");
  console.log(`DOCX: cap ink room, unchanged body spacing and indents verified in ${wrappingCases.length} configurations`);

  const documentXml = async (bytes) => (await JSZip.loadAsync(Uint8Array.from(bytes))).file("word/document.xml").async("string");
  for (const { name, doc, plain } of adaptiveCases) {
    const xml = await documentXml(doc);
    const plainXml = await documentXml(plain);
    assert.equal(textRuns(xml), textRuns(plainXml), name);
    assert.match(xml, /<w:ind w:firstLine="18pt"\/>[^]*Suite ordinaire\./u, name);
    if (name.startsWith("untreated")) {
      assert.equal(xml, plainXml, name);
      continue;
    }
    assert.match(xml, /<w:ind w:firstLine="0"\/>/u, name);
    if (name === "auto two lines") {
      assert.match(xml, /w:framePr[^>]+w:dropCap="drop"[^>]+w:lines="2"/u);
      continue;
    }
    assert.doesNotMatch(xml, /w:framePr|w:position/u, name);
    if (name === "raised" || name === "auto one word") {
      assert.equal(xml.match(/w:lineRule="atLeast"/gu)?.length, 1, name);
      const spacing = xml.match(/<w:spacing w:after="(\d+)" w:line="(\d+)" w:lineRule="atLeast"\/>/u);
      assert.ok(spacing, name);
      const [after, line] = spacing.slice(1).map(Number);
      if (name === "raised") assert.equal(after, line / 2, "the last line of a long opening keeps the regular leading");
      else assert.ok(after < line / 2, "a single-line opening already provides some descent");
      const initial = xml.match(/<w:r>(?:(?!<\/w:r>)[\s\S])*?<w:t xml:space="preserve">[ŒÇ]<\/w:t><\/w:r>/u)?.[0] ?? "";
      assert.match(initial, /<w:rFonts[^>]+w:ascii="Georgia"[^>]*\/>[^]*<w:spacing w:val="80"\/>[^]*<w:sz w:val="72"\/>/u, name);
      if (name === "raised") assert.match(initial, /<w:b\/>[^]*<w:i\/>/u);
      continue;
    }
    assert.doesNotMatch(xml, /w:lineRule=/u, name);
    const smallCaps = [...xml.matchAll(/<w:r>(?:(?!<\/w:r>)[\s\S])*?<w:smallCaps\/>[\s\S]*?<\/w:r>/gu)]
      .map(([run]) => textRuns(run)).join("");
    assert.equal(smallCaps, {
      "short small caps": "lan vers le", dialogue: "u’es-tu toi-même à", "en dash": " demain",
    }[name], name);
    if (name === "dialogue") {
      assert.match(xml, /<w:hyperlink\b[^>]*><w:r><w:rPr><w:smallCaps\/>/u);
      assert.match(xml, /<w:rPr><w:i\/><w:iCs\/><w:smallCaps\/><\/w:rPr><w:t[^>]+>es-tu/u);
    }
  }
  console.log(`DOCX: ${adaptiveCases.length} adaptive opening cases and all six heading fonts verified`);

  const bodyLineByLeading = new Map();
  for (const { lineHeight, initial, font, doc } of raisedSpacingCases) {
    const zip = await JSZip.loadAsync(Uint8Array.from(doc));
    const xml = await zip.file("word/document.xml").async("string");
    const styleXml = await zip.file("word/styles.xml").async("string");
    const [, opening, following] = xml.match(/<w:p>[\s\S]*?<\/w:p>/gu);
    const spacing = opening.match(/<w:spacing w:after="(\d+)" w:before="80" w:line="(\d+)" w:lineRule="atLeast"\/>/u);
    assert.ok(spacing, "only the opening replaces the automatic multiplier with a minimum");
    const trailing = Number(spacing[1]);
    const twips = Number(spacing[2]);
    assert.ok(twips >= 12 * lineHeight * 20 && twips < 16 * lineHeight * 20, "minimum scales with the body font");
    if (!bodyLineByLeading.has(lineHeight)) bodyLineByLeading.set(lineHeight, twips);
    assert.equal(twips, bodyLineByLeading.get(lineHeight), "the enlarged font cannot increase the minimum");
    const ordinaryLeading = twips - bodyLineByLeading.get(1);
    assert.ok(trailing >= 120, "the configured spacing after is preserved");
    if (lineHeight === 1) assert.equal(trailing, 120);
    else assert.ok(trailing < 120 + ordinaryLeading, "the cap's descent is already counted in the last line");
    assert.match(opening, new RegExp(`w:ascii="${font}"[^]*<w:i/>[^]*<w:sz w:val="${24 * (1 + lineHeight)}"`, "u"));
    assert.equal(textRuns(opening), `${initial}cho.`);
    assert.doesNotMatch(opening, /w:framePr|w:position|w:vertAlign/u);
    assert.match(opening, /w:ind w:firstLine="0"/u);
    assert.match(following, /<w:spacing w:after="120" w:before="80"\/><w:ind w:firstLine="18pt"\/>/u);
    assert.match(styleXml, new RegExp(`<w:pPrDefault><w:pPr><w:spacing w:line="${lineHeight * 240}"/>`, "u"));
  }
  for (const [leading, twips] of bodyLineByLeading) {
    assert.ok(Math.abs(twips - leading * bodyLineByLeading.get(1)) <= 1, "body leading stays proportional within twip rounding");
  }
  console.log(`DOCX: raised cap baseline, minimum line height, accents and paragraph spacing verified in ${raisedSpacingCases.length} configurations`);
} finally {
  await browser.close();
}
