import { attachPdfTestFrame, pdfTestWindow } from "./helpers/pdf-print-dom.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { MarkdownRenderer, Notice, Platform } from "obsidian";
import { disposePdfExports, effectiveHyphenation, enablePdfExports, exportPdf, headingPageBreakPolicy, imposePagesHtml, logicalPageGeometryFor, outputLayoutFor, pageContentGeometry, paginateManuscript, physicalPageGeometryFor } from "../src/services/export-pdf.js";
import { EXPORT_TEMPLATES, templateToCss } from "../src/utils/export-templates.js";

test("headingPageBreakPolicy : les titres définis par le gabarit priment sur le fallback legacy", () => {
  assert.deepEqual(headingPageBreakPolicy({ headings: { h1: { pageBreakBefore: false }, h2: {}, h3: { pageBreakBefore: true } } }), {
    h1: false, h2: false, h3: true, h4: false, h5: false, h6: false,
  });
  assert.deepEqual(headingPageBreakPolicy({}), { h1: true, h2: true, h3: false, h4: false, h5: false, h6: false });
});

test("imposition 2-up : pages successives et duplication conservent l'ordre logique", () => {
  const pages = ["P1", "P2", "P3", "P4", "P5"];
  const successive = imposePagesHtml(pages, "two-up-successive");
  assert.equal(successive.length, 3); assert.match(successive[0], /P1[\s\S]*P2/); assert.match(successive[1], /P3[\s\S]*P4/); assert.match(successive[2], /P5/); assert.equal((successive[2].match(/P5/g) || []).length, 1);
  const duplicate = imposePagesHtml(["P1", "P2", "P3"], "two-up-duplicate");
  assert.equal(duplicate.length, 3); assert.equal((duplicate[0].match(/P1/g) || []).length, 2); assert.equal((duplicate[2].match(/P3/g) || []).length, 2);
});

test("outputLayoutFor : repli single et deux modes two-up", () => {
  assert.equal(outputLayoutFor({}), "single");
  assert.equal(outputLayoutFor({ pdfOutputLayout: "two-up-successive" }), "two-up-successive");
  assert.equal(outputLayoutFor({ pdfOutputLayout: "two-up-duplicate" }), "two-up-duplicate");
});

test("two-up : pagination logique A5 puis feuille physique A4 paysage", () => {
  const tpl = { ...template, pageSize: "A4", pageOrientation: "portrait" };
  const settings = { pdfOutputLayout: "two-up-successive" };
  assert.deepEqual(logicalPageGeometryFor(tpl, settings), { size: "A5", orientation: "portrait", widthMm: 148, heightMm: 210 });
  assert.deepEqual(physicalPageGeometryFor(tpl, settings), { size: "A4", orientation: "landscape", widthMm: 297, heightMm: 210 });
});

test("full-page Letter cover and manuscript use the physical print geometry", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("p", "Manuscript"));
    const tpl = { ...template, pageSize: "Letter", pageOrientation: "landscape" };
    const cover = { url: "app://local/cover.png", fit: "fill" };
    assert.deepEqual(pageBox(paginateManuscript(container, [], {}, tpl).pagesHtml), {
      widthMm: 279, heightMm: 216,
    });
    const result = paginateManuscript(container, [], {}, tpl, "", "", { cover });
    assert.deepEqual(pageBox(result.pagesHtml), { widthMm: 279.4, heightMm: 215.9 });
    assert.equal(result.totalPages, 2);
  } finally { dom.restore(); }
});

test("two-up : paginateManuscript compose réellement la page logique en A5 avant la feuille", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("h1", "Titre long", 40));
    container.appendChild(element("p", "Questions longues", 120));
    const settings = { pdfOutputLayout: "two-up-successive", pdfMarginLeft: 1, pdfMarginRight: 1, pdfMarginTop: 1, pdfMarginBottom: 1 };
    const result = paginateManuscript(container, [], settings, { ...template, pageSize: "A4", pageOrientation: "landscape" });
    assert.deepEqual(pageBox(result.pagesHtml), { widthMm: 148, heightMm: 210 });
    assert.match(result.pagesHtml, /feuillets-sheet-a4-landscape/);
    assert.match(result.pagesHtml, /width: 148mm;/);
    assert.doesNotMatch(result.pagesHtml, /transform:\s*scale|zoom:/);
    assert.deepEqual(pageContentGeometry(148, 210, 1, 1, 1, 1), { widthPx: 483.776, heightPx: 718.105 });
  } finally { dom.restore(); }
});

test("templateToCss : le flux portrait documentaire flotte et se termine avant le bloc suivant", () => {
  const documentCss = templateToCss({ ...EXPORT_TEMPLATES.romanSimple, profile: "document" });
  assert.match(documentCss, /\.feuillets-doc-media-portrait-flow \{ display: block; float: left; width: 300px; max-width: 100%; margin: 0 18pt 1em 0; \}/);
  assert.match(documentCss, /\.feuillets-doc-media-portrait-flow-clear \{ clear: both; \}/);
  assert.doesNotMatch(documentCss, /feuillets-doc-quote-split-(?:start|continuation)/);

  const manuscriptCss = templateToCss(EXPORT_TEMPLATES.romanSimple);
  assert.doesNotMatch(manuscriptCss, /feuillets-doc-media-portrait-flow/);
});

let activeFrames = null;

class FakeElement {
  constructor(tagName, text = "") {
    this.tagName = tagName.toUpperCase();
    this._text = text;
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.classes = new Set();
    this.offsetHeight = 30;
    this.classList = { contains: (name) => this.classes.has(name) };
    this._attributes = new Map();
    // Une <iframe> (créée via document.createElement OU document.body.createEl,
    // voir export-pdf.js) porte son propre document/window isolés, comme dans
    // un vrai navigateur.
    if (this.tagName === "IFRAME") {
      attachPdfTestFrame(this, createFakeIframeDocument());
      if (activeFrames) activeFrames.push(this);
    }
  }

  get textContent() { return this.children.length ? this.children.map((child) => child.textContent).join("") : this._text; }
  set textContent(value) { this.children = []; this._text = value; }
  get className() { return [...this.classes].join(" "); }
  set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get innerHTML() { return this._rawHtml !== undefined ? this._rawHtml : (this.children.length ? this.children.map((child) => child.outerHTML).join("") : this._text); }
  set innerHTML(value) { this._rawHtml = value; this.children = []; }
  get outerHTML() {
    const classAttr = this.classes.size ? ` class="${this.className}"` : "";
    return `<${this.tagName.toLowerCase()}${classAttr}>${this.innerHTML}</${this.tagName.toLowerCase()}>`;
  }
  getBoundingClientRect() { return {}; }
  get firstChild() { return this.children[0] || null; }
  addClass(name) { this.classes.add(name); }
  setAttribute(name, value) { this._attributes.set(name, String(value)); }
  getAttribute(name) { return this._attributes.get(name) ?? null; }
  setCssStyles(styles) { Object.assign(this.style, styles); }
  createEl(tag, options = {}) { const child = new FakeElement(tag, options.text || ""); if (options.cls) child.className = options.cls; return this.appendChild(child); }
  createDiv(options = {}) { return this.createEl("div", options); }
  createSpan(options = {}) { return this.createEl("span", options); }
  appendChild(child) { child.remove(); child.parentNode = this; this.children.push(child); return child; }
  prepend(child) { child.remove(); child.parentNode = this; this.children.unshift(child); }
  after(child) { const parent = this.parentNode; const index = parent.children.indexOf(this); child.remove(); child.parentNode = parent; parent.children.splice(index + 1, 0, child); }
  removeChild(child) { const index = this.children.indexOf(child); if (index >= 0) { this.children.splice(index, 1); child.parentNode = null; } return child; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  cloneNode(deep) { const clone = new FakeElement(this.tagName, this._text); clone.className = this.className; clone.offsetHeight = this.offsetHeight; if (deep) for (const child of this.children) clone.appendChild(child.cloneNode(true)); return clone; }
  // Sélecteur minimal (nom de balise simple) : suffisant pour retrouver
  // head/body/title/style dans le squelette construit par DOMParser côté
  // export-pdf.js — pas un vrai moteur de sélecteurs CSS.
  querySelector(selector) {
    if (/^[a-z]+$/i.test(selector)) {
      const tag = selector.toUpperCase();
      for (const child of this.children) {
        if (child.tagName === tag) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
    }
    return null;
  }
  querySelectorAll() { return []; }
}

// Document isolé de l'iframe d'impression. Reflète le VRAI comportement du
// navigateur : doc.open() vide le document sans reconstruire de squelette
// <html>/<head>/<body> (ça, c'était le rôle du parseur HTML déclenché par
// document.write, qu'on ne fait plus) — documentElement/head/body valent
// donc null tant qu'on n'a rien inséré. Une version antérieure de ce fake
// pré-remplissait ces trois champs, masquant le crash réel d'Obsidian
// (« Cannot read properties of null (reading 'setAttribute') »).
function createFakeIframeDocument() {
  return {
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => new FakeElement(tag),
    // Transfert d'un nœud entre documents : dans ce fake, un simple realm
    // JS unique suffit — pas besoin de vraiment recopier l'arbre, l'original
    // (le squelette DOMParser) n'est de toute façon plus relu ensuite.
    importNode(node) { return node; },
    open() {
      this.documentElement = null;
      this.head = null;
      this.body = null;
    },
    close() {},
    replaceChildren(htmlEl) {
      this.documentElement = htmlEl;
      this.head = htmlEl.children.find((child) => child.tagName === "HEAD") || null;
      this.body = htmlEl.children.find((child) => child.tagName === "BODY") || null;
    },
  };
}

class RawNode extends FakeElement {
  constructor(html) { super("span"); this.html = html; }
  get outerHTML() { return this.html; }
  cloneNode() { return new RawNode(this.html); }
}

function installDom() {
  const previousDocument = globalThis.document;
  const previousParser = globalThis.DOMParser;
  const previousWindow = globalThis.window;
  const previousCreateEl = globalThis.createEl;
  const previousCreateDiv = globalThis.createDiv;
  const previousCreateSpan = globalThis.createSpan;
  const body = new FakeElement("body");
  body.contains = (node) => body.children.includes(node);
  const frames = [];
  activeFrames = frames;
  const document = {
    body,
    hasFocus: () => true,
    createElement(tag) { return new FakeElement(tag); },
  };
  globalThis.document = document;
  // Deux usages du DOMParser réel dans export-pdf.js : parser le squelette
  // HTML statique <html><head>...</head><body></body></html> (a besoin d'un
  // vrai documentElement/head/body/title/style) et parser pagesHtml (a
  // seulement besoin de .body, contenu préservé tel quel via RawNode).
  globalThis.DOMParser = class {
    parseFromString(html) {
      if (/^<html>/.test(html)) {
        const htmlEl = new FakeElement("html");
        const headEl = new FakeElement("head");
        const bodyEl = new FakeElement("body");
        htmlEl.appendChild(headEl);
        htmlEl.appendChild(bodyEl);
        const metaEl = new FakeElement("meta");
        metaEl.setAttribute("charset", "utf-8");
        headEl.appendChild(metaEl);
        headEl.appendChild(new FakeElement("title"));
        headEl.appendChild(new FakeElement("style"));
        return { documentElement: htmlEl, body: bodyEl };
      }
      const bodyEl = new FakeElement("body");
      bodyEl.appendChild(new RawNode(html));
      return { body: bodyEl };
    }
  };
  globalThis.window = pdfTestWindow();
  // Fonctions globales autonomes createEl/createDiv/createSpan d'Obsidian
  // (nœud détaché, non ajouté à un parent) — voir export-pdf.js.
  globalThis.createEl = (tag, options = {}) => { const el = new FakeElement(tag, options.text || ""); if (options.cls) el.className = options.cls; return el; };
  globalThis.createDiv = (options = {}) => globalThis.createEl("div", options);
  globalThis.createSpan = (options = {}) => globalThis.createEl("span", options);
  return {
    body,
    frames,
    restore() {
      globalThis.document = previousDocument;
      globalThis.DOMParser = previousParser;
      globalThis.window = previousWindow;
      globalThis.createEl = previousCreateEl;
      globalThis.createDiv = previousCreateDiv;
      globalThis.createSpan = previousCreateSpan;
      activeFrames = null;
    },
  };
}

function element(tag, text, height = 30) { const el = new FakeElement(tag, text); el.offsetHeight = height; return el; }

const template = { fontFamily: "Serif", fontSizePt: 12, lineHeight: 1.5, pageOrientation: "portrait", key: "classique", label: "Classique" };

test("full-page cover adds one unadorned page outside manuscript pagination", () => {
  const dom = installDom();
  try {
    const body = element("div");
    body.appendChild(element("p", "Manuscript content"));
    const settings = { pdfHideFirstPageHeader: false, pdfFooterRight: "Page {page} / {pages}" };
    const ordinary = paginateManuscript(body, [], settings, template, "Manuscript title");
    const composed = paginateManuscript(body, [], settings, template, "Manuscript title", "", {
      cover: { url: "app://local/cover.png", fit: "fill" },
    });
    assert.equal(composed.totalPages, ordinary.totalPages + 1);
    const [cover, manuscript] = composed.pagesHtml.split(/(?=<div class="pdf-page page-even")/u);
    assert.match(cover, /feuillets-full-page-cover.*<img>/u);
    assert.doesNotMatch(cover, /pdf-page-(content|header|footer)/u);
    assert.match(manuscript, /Manuscript content/u);
    assert.match(manuscript, /padding-left: 2\.5cm/u);
    assert.match(manuscript, /Page 2 \/ 2/u);
  } finally { dom.restore(); }
});

test("exportPdf : ne fournit pas la surcharge de césure propre à l’aperçu", async () => {
  const source = await readFile(new URL("../src/services/export-pdf.js", import.meta.url), "utf8");
  assert.match(source, /paginateManuscript\(containerEl, footnotes, settings, tpl, title, author, \{ packetHeader, cover \}\)/);
  assert.doesNotMatch(source, /paginateManuscript\(containerEl, footnotes, settings, tpl, title, author, \{[\s\S]*hyphenationOverride/);
});

test("PDF : sans override, la pagination utilise la césure définie par le gabarit", () => {
  const withHyphenation = { ...template, hyphenation: true };
  const withoutHyphenation = { ...template, hyphenation: false };

  assert.equal(effectiveHyphenation(withHyphenation), true);
  assert.equal(effectiveHyphenation(withoutHyphenation), false);
  assert.equal(effectiveHyphenation(withHyphenation, { hyphenationOverride: false }), false);
  assert.equal(effectiveHyphenation(withoutHyphenation, { hyphenationOverride: true }), true);
});

test("paginateManuscript : isole titres et pages Front, nettoie la mesure et rend options de page", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("p", "Avant", 100));
    container.appendChild(element("h2", "Chapitre", 100));
    const front = element("div", "Dédicace", 100); front.addClass("feuillets-frontpage"); container.appendChild(front);
    container.appendChild(element("p", "Après", 100));
    const settings = { pdfMirrorMargins: true, pdfMarginLeft: 1, pdfMarginRight: 3, pdfDiffHeaders: true, pdfHideFirstPageHeader: false, pdfPageNumberPosition: "center", pdfHeaderLeft: "{title}", pdfHeaderRight: "{author}", pdfFooterRight: "Page {page}/{pages}" };
    const result = paginateManuscript(container, [{ id: "note-1", html: "<p>Note exportée</p>" }], settings, template, "Titre", "Auteur");
    assert.equal(result.totalPages, 4);
    assert.equal(dom.body.children.length, 0);
    assert.match(result.pagesHtml, /pdf-page page-odd/);
    assert.match(result.pagesHtml, /pdf-page page-even/);
    assert.match(result.pagesHtml, /padding-left: 1cm/);
    assert.match(result.pagesHtml, /padding-left: 3cm/);
    assert.match(result.pagesHtml, /Titre/);
    assert.match(result.pagesHtml, /Auteur/);
    assert.match(result.pagesHtml, /Page 2\/4/);
    // Footnote only appears if called from body (Lot 3)
    assert.doesNotMatch(result.pagesHtml, /Note exportée/);
  } finally { dom.restore(); }
});

test("paginateManuscript : conserve une page minimale sans contenu", () => {
  const dom = installDom();
  try {
    const result = paginateManuscript(element("div"), [], {}, template);
    assert.equal(result.totalPages, 1);
    assert.equal(result.pagesHtml, "");
    assert.equal(dom.body.children.length, 0);
  } finally { dom.restore(); }
});

test("paginateManuscript : mêmes réglages centraux pour zones centrales, distances et activation", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("p", "Corps", 100));
    const settings = {
      pdfHideFirstPageHeader: false,
      pdfEnableHeaders: true,
      pdfEnableFooters: false,
      pdfHeaderLeft: "Gauche",
      pdfHeaderCenter: "{title}",
      pdfHeaderRight: "{author}",
      pdfHeaderDistanceCm: 1.1,
      pdfHeaderBodyGapPt: 7,
      pdfFooterRight: "Page {page}",
    };
    const result = paginateManuscript(container, [], settings, template, "Roman", "Autrice");
    assert.match(result.pagesHtml, /text-align: center;">Roman/);
    assert.match(result.pagesHtml, /top: 1.1cm/);
    assert.match(result.pagesHtml, /padding-bottom: 7pt/);
    assert.doesNotMatch(result.pagesHtml, /pdf-page-footer/);
  } finally { dom.restore(); }
});

test("paginateManuscript : l’en-tête commun remplace l’en-tête du gabarit, une fois par feuille", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("p", "Corps", 100));
    const settings = { pdfMarginTop: 1, pdfEnableHeaders: true, pdfHideFirstPageHeader: false, pdfHeaderCenter: "Gabarit" };
    const options = { packetHeader: "Ariane Delmas – Sel & sable" };
    const standard = paginateManuscript(container, [], settings, template);
    const packet = paginateManuscript(container, [], settings, template, "", "", options);
    const imposed = paginateManuscript(container, [], { ...settings, pdfOutputLayout: "two-up-duplicate" }, template, "", "", options);
    assert.match(standard.pagesHtml, /Gabarit/);
    assert.match(standard.pagesHtml, /padding-top: 1cm/);
    assert.doesNotMatch(standard.pagesHtml, /feuillets-packet-page-header/);
    for (const { pagesHtml } of [packet, imposed]) {
      assert.match(pagesHtml, /padding-top: 1\.4cm/);
      assert.match(pagesHtml, /Ariane Delmas – Sel &#38; sable/);
      assert.equal(pagesHtml.match(/feuillets-packet-page-header/g)?.length, 1);
      assert.doesNotMatch(pagesHtml, /Gabarit/);
    }
    assert.match(imposed.pagesHtml, /feuillets-sheet-two-up/);
    assert.equal(imposed.pagesHtml.match(/feuillets-sheet-panel-page/g)?.length, 2);
  } finally { dom.restore(); }
});

test("paginateManuscript : une colonne conserve le contenu PDF historique sans style de colonnes", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("p", "Corps", 100));
    const result = paginateManuscript(container, [], {}, { ...template, columns: { count: 1, gutterPt: 18 } });
    assert.doesNotMatch(result.pagesHtml, /column-count|column-gap|column-fill/);
  } finally { dom.restore(); }
});

test("paginateManuscript : une surcharge de marges adapte la mesure et la page sans changer le PDF par défaut", () => {
  const dom = installDom();
  try {
    const container = element("div");
    container.appendChild(element("p", "Corps", 100));
    const settings = { pdfMarginTop: 1, pdfMarginBottom: 1, pdfMarginLeft: 1, pdfMarginRight: 1 };
    const normal = paginateManuscript(container, [], settings, template);
    const preview = paginateManuscript(container, [], settings, template, "", "", {
      marginsOverrideCm: { top: 3, bottom: 4, left: 5, right: 6 },
    });
    assert.match(normal.pagesHtml, /padding-left: 1cm/);
    assert.match(preview.pagesHtml, /padding-top: 3cm/);
    assert.match(preview.pagesHtml, /padding-bottom: 4cm/);
    assert.match(preview.pagesHtml, /padding-left: 5cm/);
    assert.match(preview.pagesHtml, /padding-right: 6cm/);
  } finally { dom.restore(); }
});

test("paginateManuscript : transmet les deux colonnes et la gouttière à la mesure puis à la page PDF finale", () => {
  const dom = installDom();
  try {
    const create = globalThis.createDiv;
    const measured = [];
    globalThis.createDiv = (...args) => {
      const div = create(...args);
      measured.push(div);
      return div;
    };
    const container = element("div");
    container.appendChild(element("p", "Corps", 100));
    const result = paginateManuscript(container, [], {}, { ...template, columns: { count: 2, gutterPt: 18 } });
    const page = measured.find((div) => div.classList.contains("pagination-engine-page-content"));
    assert.match(page?.getAttribute("style") ?? "", /column-count:2;column-gap:18pt;column-fill:auto/);
    assert.match(result.pagesHtml, /class="pdf-page-content" style="height: 100%; overflow: hidden; column-count: 2; column-gap: 18pt; column-fill: auto;"/);
  } finally { dom.restore(); }
});

test("paginateManuscript : une page Front conserve sa composition à une colonne", () => {
  const dom = installDom();
  try {
    const container = element("div");
    const front = element("div", "Dédicace", 100); front.addClass("feuillets-frontpage");
    container.appendChild(front);
    container.appendChild(element("p", "Corps", 100));
    const result = paginateManuscript(container, [], {}, { ...template, columns: { count: 2, gutterPt: 18 } });
    const pages = result.pagesHtml.split('class="pdf-page-content"');
    assert.doesNotMatch(pages[1], /column-count/, "la page Front reste inchangée");
    assert.match(pages[2], /column-count: 2/, "le corps suivant conserve deux colonnes");
  } finally { dom.restore(); }
});

/* ==================== §27/§42 : géométrie Portrait / Paysage ==============
 * Régression du bug Paysage : `settings.pdfOrientation` valant toujours
 * "portrait" par défaut, un gabarit paysage ne pouvait jamais gagner. Le
 * gabarit RÉSOLU prime désormais ; les réglages legacy restent le repli exact
 * pour un gabarit qui n'exprime pas la donnée (tous les gabarits intégrés). */

/** Dimensions de page réellement écrites dans le HTML paginé. */
function pageBox(pagesHtml) {
  const width = /width: ([\d.]+)mm;/.exec(pagesHtml);
  const height = /height: ([\d.]+)mm;/.exec(pagesHtml);
  return { widthMm: Number(width?.[1]), heightMm: Number(height?.[1]) };
}

function paginateOnce(tpl, settings) {
  const container = element("div");
  container.appendChild(element("p", "Corps", 100));
  return paginateManuscript(container, [], settings, tpl);
}

test("paginateManuscript : A4 portrait — page plus haute que large", () => {
  const dom = installDom();
  try {
    const box = pageBox(paginateOnce({ ...template, pageSize: "A4", pageOrientation: "portrait" }, {}).pagesHtml);
    assert.equal(box.widthMm, 210);
    assert.equal(box.heightMm, 297);
    assert.ok(box.widthMm < box.heightMm);
  } finally { dom.restore(); }
});

test("paginateManuscript : A4 paysage — page plus large que haute, malgré un réglage legacy portrait", () => {
  const dom = installDom();
  try {
    const box = pageBox(paginateOnce(
      { ...template, pageSize: "A4", pageOrientation: "landscape" },
      { pdfPageSize: "A4", pdfOrientation: "portrait" }
    ).pagesHtml);
    assert.equal(box.widthMm, 297);
    assert.equal(box.heightMm, 210);
    assert.ok(box.widthMm > box.heightMm);
  } finally { dom.restore(); }
});

test("paginateManuscript : Portrait → Paysage → Portrait recalcule réellement, sans valeur en cache", () => {
  const dom = installDom();
  try {
    const legacy = { pdfPageSize: "A4", pdfOrientation: "portrait" };
    const portrait = pageBox(paginateOnce({ ...template, pageSize: "A4", pageOrientation: "portrait" }, legacy).pagesHtml);
    const landscape = pageBox(paginateOnce({ ...template, pageSize: "A4", pageOrientation: "landscape" }, legacy).pagesHtml);
    const back = pageBox(paginateOnce({ ...template, pageSize: "A4", pageOrientation: "portrait" }, legacy).pagesHtml);

    assert.ok(portrait.widthMm < portrait.heightMm);
    assert.ok(landscape.widthMm > landscape.heightMm);
    assert.deepEqual(back, portrait);
  } finally { dom.restore(); }
});

test("paginateManuscript : un gabarit V2 portrait prime sur un ancien réglage paysage", () => {
  const dom = installDom();
  try {
    const box = pageBox(paginateOnce(
      { ...template, pageSize: "A4", pageOrientation: "portrait" },
      { pdfPageSize: "A4", pdfOrientation: "landscape" }
    ).pagesHtml);
    assert.ok(box.widthMm < box.heightMm);
  } finally { dom.restore(); }
});

test("paginateManuscript : le format V2 est respecté (A5), les réglages legacy ne servent que de repli", () => {
  const dom = installDom();
  try {
    const v2 = pageBox(paginateOnce({ ...template, pageSize: "A5" }, { pdfPageSize: "A4" }).pagesHtml);
    assert.equal(v2.widthMm, 148);
    assert.equal(v2.heightMm, 210);

    const legacyOnly = pageBox(paginateOnce({ ...template }, { pdfPageSize: "A5" }).pagesHtml);
    assert.equal(legacyOnly.widthMm, 148, "sans pageSize dans le gabarit, le réglage legacy pilote encore");
  } finally { dom.restore(); }
});

test("paginateManuscript : les marges V2 du gabarit priment sur les anciens réglages de marges", () => {
  const dom = installDom();
  try {
    const tpl = { ...template, marginsCm: { top: 3, bottom: 4, left: 5, right: 6 } };
    const settings = { pdfMarginTop: 1, pdfMarginBottom: 1, pdfMarginLeft: 1, pdfMarginRight: 1 };
    const html = paginateOnce(tpl, settings).pagesHtml;
    assert.match(html, /padding-top: 3cm/);
    assert.match(html, /padding-bottom: 4cm/);
    assert.match(html, /padding-left: 5cm/);
    assert.match(html, /padding-right: 6cm/);
  } finally { dom.restore(); }
});

test("paginateManuscript : sans marges dans le gabarit, les anciens réglages restent la source (aucune régression)", () => {
  const dom = installDom();
  try {
    const html = paginateOnce({ ...template }, { pdfMarginTop: 1.2, pdfMarginBottom: 1.3, pdfMarginLeft: 1.4, pdfMarginRight: 1.5 }).pagesHtml;
    assert.match(html, /padding-top: 1.2cm/);
    assert.match(html, /padding-left: 1.4cm/);
  } finally { dom.restore(); }
});

test("paginateManuscript : Aperçu et export PDF reçoivent la MÊME géométrie pour un même gabarit", () => {
  const dom = installDom();
  try {
    const tpl = { ...template, pageSize: "A4", pageOrientation: "landscape", marginsCm: { top: 2, bottom: 2, left: 3, right: 3 } };
    const settings = { pdfPageSize: "A5", pdfOrientation: "portrait", pdfMarginTop: 1, pdfMarginBottom: 1, pdfMarginLeft: 1, pdfMarginRight: 1 };
    // Aperçu : passe explicitement les marges du gabarit (preview-view.ts).
    const container = element("div");
    container.appendChild(element("p", "Corps", 100));
    const preview = paginateManuscript(container, [], settings, tpl, "", "", { marginsOverrideCm: tpl.marginsCm });
    // Export PDF : aucun override — le gabarit doit suffire.
    const pdf = paginateOnce(tpl, settings);

    assert.deepEqual(pageBox(preview.pagesHtml), pageBox(pdf.pagesHtml));
    for (const html of [preview.pagesHtml, pdf.pagesHtml]) {
      assert.match(html, /padding-top: 2cm/);
      assert.match(html, /padding-left: 3cm/);
    }
  } finally { dom.restore(); }
});

test("paginateManuscript : les bandes V2 du gabarit priment sur les anciens réglages d'en-tête", () => {
  const dom = installDom();
  try {
    const tpl = {
      ...template,
      header: { enabled: true, left: "V2 gauche", center: "", right: "V2 droite", distanceCm: 1.4, bodyGapPt: 9, differentOddEven: false },
      footer: { enabled: true, left: "", center: "", right: "Page {page}", distanceCm: 0.9, bodyGapPt: 4 },
      firstPage: { hideHeader: false, pageNumberPosition: "right" },
    };
    const settings = { pdfHeaderLeft: "Legacy gauche", pdfHeaderRight: "Legacy droite", pdfHeaderDistanceCm: 0.5, pdfHideFirstPageHeader: true };
    const html = paginateOnce(tpl, settings).pagesHtml;
    assert.match(html, /V2 gauche/);
    assert.match(html, /V2 droite/);
    assert.doesNotMatch(html, /Legacy gauche/);
    assert.match(html, /top: 1.4cm/);
  } finally { dom.restore(); }
});

test("exportPdf : sur mobile notifie sans rendre ni charger le DOM", async () => {
  const previousMobile = Platform.isMobile;
  const previousNotice = Notice.onCreate;
  const previousRender = MarkdownRenderer.render;
  const notices = [];
  Platform.isMobile = true;
  Notice.onCreate = (message) => notices.push(message);
  MarkdownRenderer.render = async () => { throw new Error("le rendu ne doit pas démarrer"); };
  try {
    await exportPdf({}, {}, { markdown: "Texte", title: "Titre", author: "", sourcePath: "Source.md" });
    assert.equal(notices.length, 1);
    assert.match(notices[0], /desktop/);
  } finally {
    Platform.isMobile = previousMobile;
    Notice.onCreate = previousNotice;
    MarkdownRenderer.render = previousRender;
  }
});

test("exportPdf : injecte la page titre, imprime dans une iframe et la nettoie", async () => {
  const dom = installDom();
  const previousMobile = Platform.isMobile;
  const previousRender = MarkdownRenderer.render;
  Platform.isMobile = false;
  MarkdownRenderer.render = async (_app, _markdown, container) => container.appendChild(element("p", "Corps", 50));
  const app = { vault: { getAbstractFileByPath: () => null } };
  const settings = { exportTemplate: "classique", pdfHideFirstPageHeader: false, pdfPageNumberPosition: "right" };
  try {
    await exportPdf(app, settings, { markdown: "Texte", title: "Mon titre", author: "Une autrice", sourcePath: "Source.md" });
    assert.equal(dom.frames.length, 1);
    const frame = dom.frames[0];
    const printDoc = frame.contentDocument;
    assert.equal(printDoc.documentElement.getAttribute("lang"), "fr");
    const titleTag = printDoc.head.children.find((child) => child.tagName === "TITLE");
    assert.equal(titleTag.textContent, "Mon titre");
    const styleTag = printDoc.head.children.find((child) => child.tagName === "STYLE");
    assert.match(styleTag.textContent, /@media print/);
    // Chantier « Compilation professionnelle — Lot 2 » : une image ne doit
    // jamais déborder de sa page imprimée (voir l'audit du chantier —
    // avant ce lot, aucune contrainte de hauteur n'existait).
    assert.match(styleTag.textContent, /\.pdf-page-content figure img, \.pdf-page-content img \{\s*max-height: 100%;/);
    assert.match(printDoc.body.innerHTML, /<h1>Mon titre<\/h1>/);
    assert.match(printDoc.body.innerHTML, /Une autrice/);
    assert.equal(frame.contentWindow.focused, 1);
    assert.equal(frame.contentWindow.printed, 1);
    assert.equal(dom.body.children.length, 0);
  } finally {
    Platform.isMobile = previousMobile;
    MarkdownRenderer.render = previousRender;
    dom.restore();
  }
});

test("exportPdf : ne plante pas quand documentElement/head/body valent null après open() (régression du crash setAttribute sur null)", async () => {
  // Vérifie d'abord que le fake reproduit bien le vrai comportement du
  // navigateur avant toute construction — c'est justement l'écart que
  // masquait l'ancienne version de ce fake (documentElement/head/body
  // pré-remplis), qui laissait passer un doc.documentElement.setAttribute(...)
  // sans jamais planter en test, alors qu'Obsidian plantait réellement.
  const freshDoc = createFakeIframeDocument();
  freshDoc.open();
  assert.equal(freshDoc.documentElement, null);
  assert.equal(freshDoc.head, null);
  assert.equal(freshDoc.body, null);

  const dom = installDom();
  const previousMobile = Platform.isMobile;
  const previousRender = MarkdownRenderer.render;
  Platform.isMobile = false;
  MarkdownRenderer.render = async (_app, _markdown, container) => container.appendChild(element("p", "Corps", 50));
  const app = { vault: { getAbstractFileByPath: () => null } };
  const settings = { exportTemplate: "classique", pdfHideFirstPageHeader: false, pdfPageNumberPosition: "right" };
  try {
    await assert.doesNotReject(() =>
      exportPdf(app, settings, { markdown: "Texte", title: "Mon titre", author: "Une autrice", sourcePath: "Source.md" })
    );
    assert.equal(dom.frames.length, 1);
    const frame = dom.frames[0];
    const printDoc = frame.contentDocument;
    assert.equal(printDoc.documentElement.getAttribute("lang"), "fr");
    assert.ok(printDoc.head, "head doit être créé");
    const titleTag = printDoc.head.children.find((child) => child.tagName === "TITLE");
    assert.equal(titleTag.textContent, "Mon titre");
    const styleTag = printDoc.head.children.find((child) => child.tagName === "STYLE");
    assert.ok(styleTag, "style doit être créé");
    assert.ok(printDoc.body, "body doit être créé");
    assert.match(printDoc.body.innerHTML, /<h1>Mon titre<\/h1>/);
    assert.match(printDoc.body.innerHTML, /Corps/);
    assert.equal(frame.contentWindow.printed, 1);
  } finally {
    Platform.isMobile = previousMobile;
    MarkdownRenderer.render = previousRender;
    dom.restore();
  }
});

test("exportPdf : ne double pas la page titre lorsqu'un segment Front titre existe", async () => {
  const dom = installDom();
  const previousMobile = Platform.isMobile;
  const previousRender = MarkdownRenderer.render;
  Platform.isMobile = false;
  MarkdownRenderer.render = async (_app, _markdown, container) => container.appendChild(element("p", "Page Front", 50));
  const app = { vault: { getAbstractFileByPath: () => null } };
  const settings = { exportTemplate: "classique", pdfHideFirstPageHeader: false, pdfPageNumberPosition: "right" };
  try {
    await exportPdf(app, settings, {
      markdown: "Texte",
      title: "Mon titre",
      author: "Une autrice",
      sourcePath: "Source.md",
      segments: [{ text: "Page Front", frontType: "titre" }],
    });
    assert.equal(dom.frames.length, 1);
    assert.equal(dom.frames[0].contentDocument.body.innerHTML.includes("<h1>Mon titre</h1>"), false);
  } finally {
    Platform.isMobile = previousMobile;
    MarkdownRenderer.render = previousRender;
    dom.restore();
  }
});

test("exportPdf : documentSimple conserve le contenu écrit et son pied centré dès la première page", async () => {
  const dom = installDom();
  const previousMobile = Platform.isMobile;
  const previousRender = MarkdownRenderer.render;
  Platform.isMobile = false;
  MarkdownRenderer.render = async (_app, _markdown, container) => {
    container.appendChild(element("h1", "Titre saisi"));
    container.appendChild(element("p", "Corps du discours"));
  };
  try {
    await exportPdf({}, { exportTemplate: "documentSimple" }, {
      markdown: "# Titre saisi\n\nCorps du discours",
      title: "Titre automatique interdit",
      author: "Auteur automatique interdit",
      sourcePath: "Source.md",
      segments: [],
    });
    const html = dom.frames[0].contentDocument.body.innerHTML;
    assert.match(html, /Titre saisi/);
    assert.match(html, /Corps du discours/);
    assert.doesNotMatch(html, /Titre automatique interdit|Auteur automatique interdit/);
    assert.doesNotMatch(html, /pdf-page-header/);
    assert.match(html, /pdf-page-footer/);
    assert.match(html, /<div style="text-align: center;">1<\/div>/);
    assert.doesNotMatch(html, /Page|sur/);

    const css = templateToCss(EXPORT_TEMPLATES.documentSimple);
    assert.match(css, /font-family: 'Times New Roman', Times, serif;/);
    assert.match(css, /font-size: 14pt;/);
    assert.match(css, /line-height: 1\.5;/);
    assert.match(css, /text-align: justify;/);
    assert.match(css, /margin: 0pt 0 10pt 0/);
    assert.match(css, /text-indent: 0;/);
    for (const level of ["h1", "h2", "h3", "h4", "h5", "h6"]) assert.match(css, new RegExp(`${level} \\{[^}]*page-break-before: avoid;`));
  } finally {
    Platform.isMobile = previousMobile;
    MarkdownRenderer.render = previousRender;
    dom.restore();
  }
});

const printInput = { markdown: "Texte", title: "Recette", author: "", sourcePath: "Source.md" };

function setupPrintTest(t, configureFrame) {
  const dom = installDom();
  const previous = [Platform.isMobile, MarkdownRenderer.render, Notice.onCreate, Notice.onHide];
  const notifications = [];
  const live = new Set();
  Platform.isMobile = false;
  MarkdownRenderer.render = async (_app, _markdown, container) => container.appendChild(element("p", "Corps", 50));
  Notice.onCreate = (message, duration) => {
    notifications.push([message, duration]);
    live.add(message);
  };
  Notice.onHide = message => live.delete(message);
  const createEl = dom.body.createEl.bind(dom.body);
  dom.body.createEl = (tag, options) => {
    const node = createEl(tag, options);
    if (tag === "iframe") configureFrame?.(node);
    return node;
  };
  const app = { vault: { getAbstractFileByPath: () => null } };
  t.after(() => {
    disposePdfExports(app);
    [Platform.isMobile, MarkdownRenderer.render, Notice.onCreate, Notice.onHide] = previous;
    dom.restore();
  });
  return { app, dom, notifications, live };
}

const nextTask = () => new Promise(resolve => setImmediate(resolve));

test("PDF : la notice précède la compilation, persiste et disparaît sans annonce de sauvegarde", async t => {
  const { app, dom, notifications, live } = setupPrintTest(t);
  const preparing = "Préparation du PDF…";
  let release;
  const exporting = exportPdf(app, {}, () => new Promise(resolve => { release = resolve; }));
  assert.equal(release, undefined);
  assert.deepEqual(notifications, [[preparing, 0]]);
  await nextTask();
  assert.equal(typeof release, "function");
  assert.ok(live.has(preparing));
  assert.equal(dom.frames.length, 0);
  await exportPdf(app, {}, () => assert.fail("La compilation concurrente ne doit pas démarrer"));
  assert.match(notifications[1][0], /déjà en cours/u);
  release(printInput);
  await exporting;
  assert.ok(!live.has(preparing));
  assert.deepEqual(notifications.slice(2), [["Choisis « Enregistrer au format PDF » dans la boîte d'impression.", 6000]]);
  assert.equal(dom.body.children.length, 0);
  assert.equal(window.timers.size, 0);
});

test("PDF : une compilation échouée, abandonnée ou interrompue par le déchargement libère la notice", async t => {
  const { app, dom, live } = setupPrintTest(t);
  await assert.rejects(exportPdf(app, {}, async () => { throw new Error("Compilation impossible"); }), /Compilation impossible/);
  assert.equal(live.size, 0);
  await exportPdf(app, {}, async () => undefined);
  assert.equal(live.size, 0);
  const compiling = Promise.withResolvers();
  const exporting = exportPdf(app, {}, () => compiling.promise);
  await nextTask();
  assert.equal(live.size, 1);
  disposePdfExports(app);
  assert.equal(live.size, 0);
  await exportPdf(app, {}, () => assert.fail("Le plugin est déchargé"));
  enablePdfExports(app);
  await exportPdf(app, {}, printInput);
  compiling.resolve(printInput);
  await exporting;
  assert.equal(dom.frames.length, 1);
  assert.equal(window.timers.size, 0);
});

test("PDF : le load synchrone est capté et les images et polices retardent l’impression", async t => {
  const image = Promise.withResolvers();
  const fonts = Promise.withResolvers();
  const { app, dom, live } = setupPrintTest(t, frame => {
    frame.contentDocument.images = [{ decode: () => image.promise }];
    frame.contentDocument.fonts.ready = fonts.promise;
  });
  const exporting = exportPdf(app, {}, printInput);
  await nextTask();
  assert.equal(dom.frames[0].contentWindow.printed, 0);
  assert.ok(![...window.timers.values()].some(timer => timer.delay === 300), "le load synchrone annule son délai");
  assert.ok(live.has("Préparation du PDF…"));
  image.resolve();
  await nextTask();
  assert.equal(dom.frames[0].contentWindow.printed, 0);
  fonts.resolve();
  await exporting;
  assert.equal(dom.frames[0].contentWindow.printed, 1);
  assert.equal(window.timers.size, 0);
});

test("PDF : une ressource suspendue ne bloque pas indéfiniment la préparation de l’impression", async t => {
  const { app, dom } = setupPrintTest(t, frame => {
    frame.contentDocument.close = () => {};
    frame.contentDocument.fonts.ready = new Promise(() => {});
  });
  const exporting = exportPdf(app, {}, printInput);
  await nextTask();
  assert.equal(dom.frames[0].contentWindow.printed, 0);
  window.elapse(300);
  await nextTask();
  assert.equal(dom.frames[0].contentWindow.printed, 0);
  window.elapse(3000);
  await exporting;
  assert.equal(dom.frames[0].contentWindow.printed, 1);
  assert.equal(window.timers.size, 0);
});

test("PDF : le dialogue prolongé protège l’iframe et le verrou jusqu’à l’annulation", async t => {
  const { app, dom, live } = setupPrintTest(t, frame => {
    frame.contentWindow.print = function () {
      this.printed++;
      this.dispatchEvent(new Event("beforeprint"));
    };
  });
  const exporting = exportPdf(app, {}, printInput);
  await nextTask();
  assert.ok(!live.has("Préparation du PDF…"));
  window.elapse(10000);
  const frame = dom.frames[0];
  assert.equal(frame.parentNode, dom.body);
  await exportPdf(app, {}, () => assert.fail("Le dialogue est encore ouvert"));
  frame.contentWindow.dispatchEvent(new Event("afterprint"));
  await exporting;
  assert.equal(frame.parentNode, null);
  assert.equal(window.timers.size, 0);
  await exportPdf(app, {}, async () => undefined);
});

test("PDF : une exception de print() nettoie le DOM et autorise un nouvel essai", async t => {
  const { app, dom, live } = setupPrintTest(t, frame => {
    frame.contentWindow.print = () => { throw new Error("print inaccessible"); };
  });
  await assert.rejects(exportPdf(app, {}, printInput), /print inaccessible/);
  assert.ok(!live.has("Préparation du PDF…"));
  assert.equal(dom.body.children.length, 0);
  assert.equal(window.timers.size, 0);
  await assert.rejects(exportPdf(app, {}, printInput), /print inaccessible/);
  assert.equal(dom.frames.length, 2);
});

test("PDF : le repli sans événements et le déchargement nettoient l’iframe", async t => {
  const { app, dom } = setupPrintTest(t, frame => { frame.contentWindow.print = () => {}; });
  const first = exportPdf(app, {}, printInput);
  await nextTask();
  window.elapse(10000);
  await first;
  assert.equal(dom.body.children.length, 0);
  const second = exportPdf(app, {}, printInput);
  await nextTask();
  document.hasFocus = () => false;
  window.elapse(10000);
  assert.equal(dom.body.children.length, 1, "aucune suppression sans signal alors que l’hôte est en arrière-plan");
  disposePdfExports(app);
  await second;
  assert.equal(dom.body.children.length, 0);
  assert.equal(window.timers.size, 0);
});

test("PDF : une exception lors de la fermeture du document libère l’écouteur load et son délai", async t => {
  let removedLoad = 0;
  const { app, dom, live } = setupPrintTest(t, frame => {
    frame.contentDocument.close = () => { throw new Error("Document inaccessible"); };
    const removeEventListener = frame.removeEventListener;
    frame.removeEventListener = (name, handler) => {
      if (name === "load") removedLoad++;
      removeEventListener(name, handler);
    };
  });
  await assert.rejects(exportPdf(app, {}, printInput), /Document inaccessible/);
  assert.equal(removedLoad, 1);
  assert.equal(live.size, 0);
  assert.equal(dom.body.children.length, 0);
  assert.equal(window.timers.size, 0);
});

test("PDF : un bloc dépassant la hauteur utile déclenche une notification native Obsidian", async t => {
  const { app, notifications } = setupPrintTest(t);
  const origDescScroll = Object.getOwnPropertyDescriptor(FakeElement.prototype, "scrollHeight");
  const origDescClient = Object.getOwnPropertyDescriptor(FakeElement.prototype, "clientHeight");
  Object.defineProperties(FakeElement.prototype, {
    scrollHeight: { configurable: true, get() { return this.children.reduce((sum, c) => sum + c.offsetHeight, 0) || this.offsetHeight; } },
    clientHeight: { configurable: true, get() { const h = Number.parseFloat(this.style?.height); return Number.isFinite(h) ? h : this.offsetHeight; } },
  });
  t.after(() => {
    if (origDescScroll) Object.defineProperty(FakeElement.prototype, "scrollHeight", origDescScroll);
    else delete FakeElement.prototype.scrollHeight;
    if (origDescClient) Object.defineProperty(FakeElement.prototype, "clientHeight", origDescClient);
    else delete FakeElement.prototype.clientHeight;
  });
  MarkdownRenderer.render = async (_app, _markdown, container) => {
    container.appendChild(element("figure", "Très grande figure indivisible", 2500));
  };
  await exportPdf(app, {}, printInput);
  const warning = notifications.find(([message]) => /dépassent la hauteur utile/u.test(message));
  assert.ok(warning, "une Notice native doit signaler le risque de troncature PDF");
  assert.match(warning[0], /page\(s\) 2/u);
  assert.equal(warning[1], 10000);
});
