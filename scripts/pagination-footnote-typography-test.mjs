import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../src/services/pagination-engine.ts", import.meta.url))],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "PaginationEngine",
});

const cases = [
  { label: "Roman · A4 portrait", width: 548, font: "Baskerville, Georgia, serif", size: 14, leading: 12 / 7, repetitions: 7 },
  { label: "A5 portrait · personnalisé", width: 410, font: "Georgia, serif", size: 13, leading: 1.42, repetitions: 5 },
  { label: "A4 paysage · personnalisé", width: 815, font: "Times New Roman, serif", size: 11, leading: 1.55, repetitions: 12 },
];

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent('<style>body {font: 15px Georgia} p {margin: 0}</style>');
  await page.addScriptTag({ content: outputFiles[0].text });
  for (const fixture of cases) {
    const evidence = await page.evaluate(({ width, font, size, leading, repetitions }) => {
      // Model Obsidian's setCssProps path, which uses CSS property names.
      HTMLElement.prototype.setCssProps = function (properties) {
        for (const [name, value] of Object.entries(properties)) this.style.setProperty(name, value);
      };
      globalThis.createDiv = ({ cls } = {}) => {
        const div = document.createElement("div");
        if (cls) div.className = cls;
        return div;
      };
      const paragraph = document.createElement("p");
      paragraph.innerHTML = 'Le texte commence par un appel<sup data-call="1">1</sup>. ';
      paragraph.append("Le manuscrit approche du bas de la page. ".repeat(24).trimEnd());

      const note = document.createElement("div");
      note.style.cssText = "font-size:.8em;line-height:1.2;border-top:1px solid;padding-top:5px";
      note.textContent = "1 " + "Quartier signifie chaque degré de succession des descendants. ".repeat(repetitions).trimEnd();

      const composed = document.createElement("div");
      Object.assign(composed.style, {
        width: width + "px", fontFamily: font, fontSize: size + "pt", lineHeight: String(leading), position: "relative",
      });
      const renderedNote = note.cloneNode(true);
      composed.append(paragraph.cloneNode(true), renderedNote);
      document.body.append(composed);
      const noteHeight = renderedNote.getBoundingClientRect().height;
      const paragraphHeight = composed.firstElementChild.getBoundingClientRect().height;
      const height = Math.floor(paragraphHeight + noteHeight - size * 4 / 3 * leading / 2);
      Object.assign(renderedNote.style, { position: "absolute", bottom: "0", left: "0", right: "0" });
      composed.style.height = height + "px";
      const renderedStyle = getComputedStyle(renderedNote);
      const noteFont = renderedStyle.fontSize;
      const noteFamily = renderedStyle.fontFamily;
      const samples = [];
      const scrollHeight = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight");
      Object.defineProperty(Element.prototype, "scrollHeight", { ...scrollHeight, get() {
        const height = scrollHeight.get.call(this);
        const area = this.firstElementChild;
        if (this.getRootNode() instanceof globalThis.ShadowRoot && area?.hasAttribute("data-test-note")) {
          const style = getComputedStyle(area);
          samples.push({ height, font: style.fontSize, family: style.fontFamily, width: area.getBoundingClientRect().width });
        }
        return height;
      } });
      note.setAttribute("data-test-note", "");
      let pages;
      try {
        pages = globalThis.PaginationEngine.paginateDom([paragraph], {
          widthPx: width, heightPx: height, fontFamily: font, fontSizePt: size, lineHeight: leading,
          css: "p {margin: 0}",
          reservedBottomAreaProvider: (body) => {
            if (!body.some(node => node.querySelector("[data-call]"))) return null;
            return note;
          },
        });
      } finally {
        Object.defineProperty(Element.prototype, "scrollHeight", scrollHeight);
      }
      // The first page carries the call and renders the note.
      const bounds = pages.map((entry, index) => {
        composed.replaceChildren(...entry.bodyNodes.map(node => node.cloneNode(true)));
        const hasCall = Boolean(composed.querySelector("[data-call]"));
        if (!hasCall) return { index, hasCall };
        const range = document.createRange();
        range.selectNodeContents(composed.lastElementChild);
        const bottom = Math.max(...Array.from(range.getClientRects(), rect => rect.bottom));
        composed.append(renderedNote);
        const gap = renderedNote.getBoundingClientRect().top - bottom;
        return { index, hasCall, gap };
      });
      composed.remove();
      return {
        gap: bounds.find(entry => entry.hasCall)?.gap, callPages: bounds.filter(entry => entry.hasCall).map(entry => entry.index),
        pages: pages.length, noteHeight, noteFont, noteFamily, samples,
        source: paragraph.textContent,
        composed: pages.flatMap(entry => entry.bodyNodes.map(node => node.textContent)).join(""),
      };
    }, fixture);
    console.log(fixture.label, { gap: evidence.gap, pages: evidence.pages, noteHeight: evidence.noteHeight, measurement: evidence.samples[0] });
    assert.ok(evidence.gap >= 0, fixture.label + " · le corps ne doit pas recouvrir la zone de note");
    assert.ok(evidence.samples.length > 0);
    for (const sample of evidence.samples) {
      assert.ok(Math.abs(sample.height - evidence.noteHeight) <= 1, "La réserve correspond à la note composée");
      assert.equal(sample.font, evidence.noteFont);
      assert.equal(sample.family, evidence.noteFamily);
      assert.equal(sample.width, fixture.width);
    }
    assert.deepEqual(evidence.callPages, [0]);
    assert.ok(evidence.pages > 1, "Le paragraphe en limite de page doit être fractionné");
    assert.equal(evidence.composed, evidence.source, "Le fractionnement conserve le texte et son ordre");
  }
} finally {
  await browser.close();
}
