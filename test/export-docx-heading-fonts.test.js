import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { MarkdownRenderer, TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { exportDocx } from "../src/services/export-docx.js";
import { createDefaultExportTemplateV2, normalizeLegacyTemplate } from "../src/services/export-template-v2.js";
import { editorialTemplate } from "../src/services/editorial-document.js";
import { EXPORT_TEMPLATES, templateToCss } from "../src/utils/export-templates.js";

class FakeElement {
  constructor(tagName, text = "") {
    this.tagName = tagName.toUpperCase();
    this._text = text;
    this.parentElement = null;
    this.children = [];
    this._attributes = new Map();
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text;
  }
  set textContent(value) {
    this.children = [];
    this._text = value;
  }
  get childNodes() {
    if (this.children.length) return this.children;
    if (this._text) return [{ nodeType: 3, nodeValue: this._text, textContent: this._text }];
    return [];
  }
  get nodeType() {
    return 1;
  }
  get attributes() {
    return Array.from(this._attributes, ([name, value]) => ({ name, value }));
  }
  get className() {
    return this.getAttribute("class") || "";
  }
  get classList() {
    const self = this;
    return {
      contains: (name) => (self.getAttribute("class") || "").split(/\s+/).includes(name),
      add: (...names) => self.setAttribute("class", [...new Set(`${self.getAttribute("class") || ""} ${names.join(" ")}`.trim().split(/\s+/))].join(" ")),
      remove: (...names) => self.setAttribute("class", (self.getAttribute("class") || "").split(/\s+/).filter((name) => !names.includes(name)).join(" ")),
    };
  }
  setAttribute(name, value) { this._attributes.set(name, String(value)); }
  removeAttribute(name) { this._attributes.delete(name); }
  getAttribute(name) { return this._attributes.get(name) ?? null; }
  appendChild(child) {
    child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx !== -1) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function matchesSelector(node, selector) {
  return selector.split(",").some((part) => {
    const trimmed = part.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith(".")) return node.classList.contains(trimmed.slice(1));
    if (trimmed.startsWith("[")) {
      const attr = trimmed.slice(1, -1);
      return node.getAttribute(attr) !== null;
    }
    return node.tagName.toLowerCase() === trimmed.toLowerCase();
  });
}

function el(tag, text = "") { return new FakeElement(tag, text); }

function installDom() {
  const prevDoc = globalThis.document;
  const prevCreateDiv = globalThis.createDiv;
  globalThis.document = { createElement: (tag) => new FakeElement(tag) };
  globalThis.createDiv = () => new FakeElement("div");
  return () => {
    globalThis.document = prevDoc;
    globalThis.createDiv = prevCreateDiv;
  };
}

function installMarkdownRenderer() {
  const prev = MarkdownRenderer.render;
  MarkdownRenderer.render = async (_app, markdown, container) => {
    const lines = String(markdown).split(/\r?\n/);
    let quoteLines = [];
    const flushQuote = () => {
      if (!quoteLines.length) return;
      const bq = el("blockquote");
      for (const line of quoteLines) bq.appendChild(el("p", line));
      container.appendChild(bq);
      quoteLines = [];
    };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) { flushQuote(); continue; }
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      if (heading) {
        flushQuote();
        container.appendChild(el(`h${heading[1].length}`, heading[2]));
        continue;
      }
      if (line.startsWith("> ")) {
        quoteLines.push(line.slice(2));
        continue;
      }
      flushQuote();
      container.appendChild(el("p", line));
    }
    flushQuote();
  };
  return () => { MarkdownRenderer.render = prev; };
}

function styleBlock(stylesXml, styleId) {
  const re = new RegExp(`<w:style\\b[^>]*w:styleId="${styleId}"[^>]*>[\\s\\S]*?</w:style>`);
  return stylesXml.match(re)?.[0] ?? "";
}

function paragraphContaining(documentXml, text) {
  const paragraphs = documentXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  return paragraphs.find((p) => p.includes(text)) ?? "";
}

function sixHeadingFontsTemplate() {
  const tpl = createDefaultExportTemplateV2();
  tpl.profile = "manuscript";
  tpl.body.fontFamily = "'Georgia', serif";
  tpl.body.fontSizePt = 11;
  tpl.headings = {
    h1: { fontFamily: "'Playfair Display', serif", fontSizePt: 22, bold: true, align: "center", pageBreakBefore: true },
    h2: { fontFamily: "'Montserrat', sans-serif", fontSizePt: 17, bold: true, pageBreakBefore: false },
    h3: { fontFamily: "'Lora', serif", fontSizePt: 14, bold: true, italic: true, pageBreakBefore: false },
    h4: { fontFamily: "'Fira Sans', sans-serif", fontSizePt: 12, bold: true, pageBreakBefore: false },
    h5: { fontFamily: "'Merriweather', serif", fontSizePt: 11, italic: true, pageBreakBefore: false },
    h6: { fontFamily: "'Source Code Pro', monospace", fontSizePt: 10, bold: true, pageBreakBefore: false },
  };
  tpl.blockquote = { fontFamily: "'Palatino', serif", italic: true };
  tpl.titlePage = { styles: { titre: { fontSizePt: 24, bold: true, align: "center" } } };
  return tpl;
}

test("DOCX : respecte une police de corps et 6 polices distinctes H1–H6 dans styles.xml sans surcharge TextRun", async () => {
  const restoreDom = installDom();
  const restoreRenderer = installMarkdownRenderer();
  try {
    const template = sixHeadingFontsTemplate();
    const segments = [
      {
        path: "Manuscrit/Front/Titre.md",
        frontType: "titre",
        text: "FEUILLETS-FPROLE:titre\n\nTitre liminaire",
      },
      { generatedType: "summary", text: "" },
      {
        path: "Manuscrit/Partie1/index.md",
        structuralType: "part",
        text: "# Première partie structurelle",
      },
      {
        path: "Manuscrit/Partie1/Chapitre1.md",
        sourceTitle: "Chapitre reconstruit",
        sourceSubtitle: "Sous-titre de feuillet",
        startsWithGeneratedTitle: true,
        text: "## Chapitre reconstruit\n\n### Sous-titre de feuillet\n\nTexte de corps ordinaire.",
      },
      {
        path: "Manuscrit/Partie1/Scene.md",
        text: [
          "# Titre H1 ordinaire",
          "## Titre H2 ordinaire",
          "### Titre H3 ordinaire",
          "#### Titre H4 ordinaire",
          "##### Titre H5 ordinaire",
          "###### Titre H6 ordinaire",
          "> Citation sémantique préservée.",
        ].join("\n\n"),
      },
      { generatedType: "toc", text: "" },
    ];

    const bytes = await exportDocx({}, { exportTemplate: "classique" }, {
      markdown: "",
      title: "Roman de recette",
      author: "Autrice",
      sourcePath: "Manuscrit/Manuscrit.md",
      segments,
      template,
    });

    const zip = await JSZip.loadAsync(bytes);
    const stylesXml = await zip.file("word/styles.xml").async("string");
    const documentXml = await zip.file("word/document.xml").async("string");

    // 1. Police du corps dans docDefaults
    const docDefaults = stylesXml.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? "";
    assert.match(docDefaults, /w:rFonts[^>]*w:ascii="Georgia"/);
    assert.match(docDefaults, /w:rFonts[^>]*w:hAnsi="Georgia"/);

    // 2. Six polices distinctes dans Heading1..Heading6
    const expected = [
      ["Heading1", "Playfair Display"],
      ["Heading2", "Montserrat"],
      ["Heading3", "Lora"],
      ["Heading4", "Fira Sans"],
      ["Heading5", "Merriweather"],
      ["Heading6", "Source Code Pro"],
    ];
    for (const [styleId, font] of expected) {
      const block = styleBlock(stylesXml, styleId);
      assert.ok(block, `${styleId} doit exister dans word/styles.xml`);
      assert.match(block, new RegExp(`w:rFonts[^>]*w:ascii="${font}"`), `${styleId} doit porter w:ascii="${font}"`);
      assert.match(block, new RegExp(`w:rFonts[^>]*w:hAnsi="${font}"`), `${styleId} doit porter w:hAnsi="${font}"`);
      assert.match(block, new RegExp(`w:rFonts[^>]*w:eastAsia="${font}"`), `${styleId} doit porter w:eastAsia="${font}"`);
    }

    // 3. Aucune surcharge directe w:rFonts sur les TextRun des titres (Markdown, structurel, reconstruit + sous-titre)
    for (const headingText of [
      "PREMIÈRE PARTIE STRUCTURELLE",
      "Chapitre reconstruit",
      "Sous-titre de feuillet",
      "Titre H1 ordinaire",
      "Titre H2 ordinaire",
      "Titre H3 ordinaire",
      "Titre H4 ordinaire",
      "Titre H5 ordinaire",
      "Titre H6 ordinaire",
    ]) {
      const para = paragraphContaining(documentXml, headingText);
      assert.ok(para, `Paragraphe attendu pour « ${headingText} »`);
      assert.match(para, /<w:pStyle w:val="Heading[1-6]"\/>/, `« ${headingText} » doit référencer Heading1..6`);
      assert.doesNotMatch(para, /<w:rFonts\b/, `Aucune surcharge directe w:rFonts ne doit neutraliser le style de « ${headingText} »`);
    }

    // 4. Sommaire & Table des matières générés utilisent la police résolue H1 (Playfair Display), pas le corps (Georgia)
    const summaryPara = paragraphContaining(documentXml, "Sommaire");
    assert.ok(summaryPara);
    assert.match(summaryPara, /w:rFonts[^>]*w:ascii="Playfair Display"/);

    const tocPara = paragraphContaining(documentXml, "Table des matières");
    assert.ok(tocPara);
    assert.match(tocPara, /w:rFonts[^>]*w:ascii="Playfair Display"/);

    // 5. Pages liminaires et style Citation préservés
    const frontTitle = paragraphContaining(documentXml, "Titre liminaire");
    assert.ok(frontTitle);
    assert.match(frontTitle, /<w:sz w:val="48"\/>/, "la taille 24pt du rôle titre liminaire est préservée");
    const citationStyle = styleBlock(stylesXml, "FeuilletsCitation");
    assert.match(citationStyle, /w:rFonts[^>]*w:ascii="Palatino"/);
  } finally {
    restoreRenderer();
    restoreDom();
  }
});

test("hiérarchie de repli (1. H1–H6 → 2. headingFontFamily → 3. corps) : anciens gabarits, gabarits intégrés et cohérence Aperçu", async () => {
  const restoreDom = installDom();
  const restoreRenderer = installMarkdownRenderer();
  try {
    // 1. Ancien gabarit legacy avec headingFontFamily général + surcharges H1 et H3
    const legacy = {
      key: "ancien-perso",
      label: "Ancien perso",
      fontFamily: "'Georgia', serif",
      headingFontFamily: "'Helvetica Neue', Arial, sans-serif",
      fontSizePt: 12,
      lineHeight: 1.5,
      align: "justify",
      headings: {
        h1: { fontFamily: "'Didot', serif", fontSizePt: 20 },
        h2: { fontSizePt: 16 },
        h3: { fontFamily: "'Garamond', serif", fontSizePt: 14 },
      },
    };
    const migrated = normalizeLegacyTemplate(legacy);
    const previewCss = templateToCss(legacy);

    // Cohérence stricte avec l'Aperçu (templateToCss)
    assert.match(previewCss, /h1 \{ font-family: 'Didot', serif;/);
    assert.match(previewCss, /h2 \{ font-family: 'Helvetica Neue', Arial, sans-serif;/);
    assert.match(previewCss, /h3 \{ font-family: 'Garamond', serif;/);
    assert.match(previewCss, /h4 \{ font-family: 'Helvetica Neue', Arial, sans-serif;/);

    const bytesLegacy = await exportDocx({}, { exportTemplate: "classique" }, {
      markdown: "# Un\n\n## Deux\n\n### Trois\n\n#### Quatre",
      title: "Test",
      author: "",
      sourcePath: "Test.md",
      template: migrated,
    });
    const stylesLegacy = await (await JSZip.loadAsync(bytesLegacy)).file("word/styles.xml").async("string");
    assert.match(styleBlock(stylesLegacy, "Heading1"), /w:ascii="Didot"/);
    assert.match(styleBlock(stylesLegacy, "Heading2"), /w:ascii="Helvetica Neue"/);
    assert.match(styleBlock(stylesLegacy, "Heading3"), /w:ascii="Garamond"/);
    assert.match(styleBlock(stylesLegacy, "Heading4"), /w:ascii="Helvetica Neue"/);
    assert.match(styleBlock(stylesLegacy, "Heading5"), /w:ascii="Helvetica Neue"/);
    assert.match(styleBlock(stylesLegacy, "Heading6"), /w:ascii="Helvetica Neue"/);

    // 2. Gabarit intégré « romanFrancais » (possède headingFontFamily: Helvetica Neue)
    assert.ok(EXPORT_TEMPLATES.romanFrancais.headingFontFamily);
    const bytesRomanFr = await exportDocx({}, { exportTemplate: "romanFrancais" }, {
      markdown: "# Chapitre\n\nParagraphe.",
      title: "Roman français",
      author: "",
      sourcePath: "Roman.md",
    });
    const stylesRomanFr = await (await JSZip.loadAsync(bytesRomanFr)).file("word/styles.xml").async("string");
    assert.match(styleBlock(stylesRomanFr, "Heading1"), /w:ascii="Helvetica Neue"/);
    assert.match(styleBlock(stylesRomanFr, "Heading2"), /w:ascii="Helvetica Neue"/);
    assert.match(stylesRomanFr, /<w:docDefaults>[\s\S]*w:ascii="Garamond"/);

    // 3. Repli au corps de texte quand seuls H1 et H2 ont une police (sans headingFontFamily)
    const partial = createDefaultExportTemplateV2();
    partial.body.fontFamily = "'Baskerville', serif";
    partial.headings.h1 = { fontFamily: "'Optima', sans-serif", fontSizePt: 20 };
    partial.headings.h2 = { fontFamily: "'Futura', sans-serif", fontSizePt: 16 };
    const bytesPartial = await exportDocx({}, { exportTemplate: "classique" }, {
      markdown: "# H1\n\n## H2\n\n### H3\n\n#### H4",
      title: "Partiel",
      author: "",
      sourcePath: "Partiel.md",
      template: partial,
    });
    const stylesPartial = await (await JSZip.loadAsync(bytesPartial)).file("word/styles.xml").async("string");
    assert.match(styleBlock(stylesPartial, "Heading1"), /w:ascii="Optima"/);
    assert.match(styleBlock(stylesPartial, "Heading2"), /w:ascii="Futura"/);
    assert.match(styleBlock(stylesPartial, "Heading3"), /w:ascii="Baskerville"/);
    assert.match(styleBlock(stylesPartial, "Heading4"), /w:ascii="Baskerville"/);
    assert.match(styleBlock(stylesPartial, "Heading5"), /w:ascii="Baskerville"/);
    assert.match(styleBlock(stylesPartial, "Heading6"), /w:ascii="Baskerville"/);
  } finally {
    restoreRenderer();
    restoreDom();
  }
});

test("gabarit personnalisé .md et dossier éditorial indépendant exportent leurs propres polices de titres DOCX", async () => {
  const restoreDom = installDom();
  const restoreRenderer = installMarkdownRenderer();
  try {
    // 1. Gabarit personnalisé legacy (.md dans Resources/Layouts) avec headingFontFamily + H2 spécifique
    const project = new TFolder("Projet");
    const manuscript = new TFolder("Projet/Manuscrit");
    const resources = new TFolder("Projet/Resources");
    const layouts = new TFolder("Projet/Resources/Layouts");
    const customTplFile = new TFile("Projet/Resources/Layouts/perso.md", "---\n---\n");
    layouts.children = [customTplFile];
    customTplFile.parent = layouts;
    resources.children = [layouts];
    layouts.parent = resources;
    project.children = [manuscript, resources];
    manuscript.parent = project;
    resources.parent = project;
    const { vault } = createFakeVault([project, manuscript, resources, layouts, customTplFile]);
    const app = {
      vault,
      metadataCache: {
        getFileCache: (file) => file === customTplFile
          ? {
            frontmatter: {
              label: "Perso Legacy",
              fontFamily: "'Cambria', serif",
              headingFontFamily: "'Trebuchet MS', sans-serif",
              headings: { h2: { fontFamily: "'Verdana', sans-serif", fontSizePt: 15 } },
            },
          }
          : { frontmatter: {} },
      },
    };
    const settings = { projectFolder: manuscript.path, exportTemplate: "perso" };
    const customBytes = await exportDocx(app, settings, {
      markdown: "# Un\n\n## Deux\n\n### Trois",
      title: "Perso",
      author: "",
      sourcePath: "Projet/Manuscrit/01.md",
    });
    const customStyles = await (await JSZip.loadAsync(customBytes)).file("word/styles.xml").async("string");
    assert.match(styleBlock(customStyles, "Heading1"), /w:ascii="Trebuchet MS"/);
    assert.match(styleBlock(customStyles, "Heading2"), /w:ascii="Verdana"/);
    assert.match(styleBlock(customStyles, "Heading3"), /w:ascii="Trebuchet MS"/);

    // 2. Document de dossier éditorial avec son propre gabarit V2 indépendant
    const editorialFile = new TFile("Projet/Edition/Synopsis.md", "# Pitch\n\n## Note");
    const independent = createDefaultExportTemplateV2();
    independent.body.fontFamily = "'Garamond', serif";
    independent.headings.h1 = { fontFamily: "'Avenir Next', sans-serif", fontSizePt: 20 };
    independent.headings.h2 = { fontFamily: "'Gill Sans', sans-serif", fontSizePt: 15 };
    const editorialSettings = {
      projectFolder: manuscript.path,
      exportTemplate: "classique",
      editorialDocuments: { [editorialFile.path]: { template: independent } },
    };
    const resolvedEditorial = editorialTemplate(editorialSettings, editorialFile);
    const edBytes = await exportDocx(app, editorialSettings, {
      markdown: "# Pitch\n\n## Note\n\nTexte.",
      title: "Synopsis",
      author: "",
      sourcePath: editorialFile.path,
      template: resolvedEditorial,
    });
    const edStyles = await (await JSZip.loadAsync(edBytes)).file("word/styles.xml").async("string");
    assert.match(styleBlock(edStyles, "Heading1"), /w:ascii="Avenir Next"/);
    assert.match(styleBlock(edStyles, "Heading2"), /w:ascii="Gill Sans"/);
    assert.match(styleBlock(edStyles, "Heading3"), /w:ascii="Garamond"/);
  } finally {
    restoreRenderer();
    restoreDom();
  }
});
