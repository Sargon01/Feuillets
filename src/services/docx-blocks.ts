// @ts-check
/** Conversion du DOM rendu (sortie de export-render.js) en paragraphes `docx`.
 * C'est le cœur du moteur .docx : ce qui décide qu'un `<p>` devient un
 * paragraphe justifié avec alinéa, qu'un `<h2>` démarre une page, qu'un
 * `<blockquote>` est indenté et en italique.
 *
 * Séparé de services/export-docx.js, qui charge export-render.js et donc
 * Obsidian : ici rien de tel, les nœuds arrivent en paramètre. Le module est
 * ainsi importable et testable sous Node avec de simples objets littéraux
 * imitant l'interface DOM réellement utilisée — `nodeType`, `tagName`,
 * `nodeValue`, `childNodes`, `children`, `textContent`, `getAttribute`,
 * `classList.contains`, `querySelector`.
 *
 * @typedef {{ bytes?: Uint8Array, ext?: string, width?: number, height?: number,
 *             caption?: string }} ExportImage
 *   Une image déjà extraite du coffre par inlineImages (export-render.js).
 * @typedef {Map<any, ExportImage>} ExportImages
 *   Indexée par le nœud `<img>` lui-même — c'est export-render.js qui la
 *   construit ainsi, en remplaçant au passage le `src` par un data: URI.
 * @typedef {{ bold?: boolean, italics?: boolean, color?: string, size?: number, font?: string }} InlineMarks
 */

import {
  Paragraph,
  TextRun,
  ImageRun,
  HeadingLevel,
  AlignmentType,
  FootnoteReferenceRun,
  BorderStyle,
  ShadingType,
  TabStopType,
  LineRuleType,
  Tab,
  Table,
  TableBorders,
  TableRow,
  TableCell,
  VerticalAlign,
  WidthType,
  DropCapType,
  FrameAnchorType,
  FrameWrap,
  ExternalHyperlink,
  InternalHyperlink,
} from "docx";
import type { IFrameOptions, IParagraphOptions, ParagraphChild } from "docx";
import {
  RAISED_GLYPH_CLASS, RAISED_GLYPH_END_CLASS, SMALL_CAPS_CLASS,
  dropCapTextRange, extractDropCap, markOpening, measureOpeningLines,
  needsOpeningMeasurement, openingTreatment, raisedCapSizePt, type DropCapOpening,
} from "./export-drop-caps.js";
import { readCslBibliographyLayout, cslBibliographyTabPositionPt } from "./csl-bibliography-layout.js";
import { normalizeFootnoteFragment } from "./footnote-dom.js";
import { CSL_BIBLIOGRAPHY_ANCHOR_ATTR } from "./csl-bibliography-anchor.js";
import {
  effectiveBlockFrameOf,
  imageLayoutPropertiesOf,
  paragraphLayoutPropertiesOf,
  semanticRoleClassOf,
} from "./document-layout.js";
import { isSemanticFrameMonochrome, semanticFrameColors } from "../utils/semantic-roles.js";
import { docxMathOf } from "./docx-math.js";
import {
  DOCX_CAPTION_FONT_PT, DOCX_CAPTION_SPACING, fitDocxImage, isLongDocxCaption,
  type DocxImageLayout, type DocxImagePlacement,
} from "./docx-page-layout.js";
import {
  FRONT_PAGE_LINE_SPACING,
  alignmentFor,
  frontInlineMarks,
  frontSpacing,
  frontAlignment,
} from "./export-docx-style.js";

type ExportImage = {
  bytes?: Uint8Array;
  ext?: string;
  width?: number;
  height?: number;
  caption?: string;
};

type ExportImages = Map<unknown, ExportImage>;
export type DocxBlock = Paragraph | Table;

type InlineMarks = {
  bold?: boolean;
  allCaps?: boolean;
  italics?: boolean;
  color?: string;
  size?: number;
  position?: `${number}pt`;
  font?: string;
  underline?: Record<string, never>;
  smallCaps?: boolean;
  superScript?: boolean;
  subScript?: boolean;
  strike?: boolean;
  characterSpacing?: number;
};

type ExportDomNode = {
  nodeType: number;
  nodeValue?: string | null;
};

type ExportDomElement = ExportDomNode & {
  tagName: string;
  childNodes: ArrayLike<ExportDomNode | ExportDomElement>;
  children: ArrayLike<ExportDomElement>;
  textContent?: string | null;
  getAttribute(name: string): string | null;
  classList: { contains(name: string): boolean };
  querySelector(selector: string): ExportDomElement | null;
};

/* Valeurs figées par la spécification DOM. En dur plutôt que via la globale
   `Node`, qui n'existe pas sous Node.js : sans ça, tout ce module reste
   intestable, alors qu'il ne dépend de rien d'autre. */
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

function isExportDomElement(node: ExportDomNode | ExportDomElement): node is ExportDomElement {
  return node.nodeType === ELEMENT_NODE;
}

const HEADING_MAP: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  H1: HeadingLevel.HEADING_1,
  H2: HeadingLevel.HEADING_2,
  H3: HeadingLevel.HEADING_3,
  H4: HeadingLevel.HEADING_4,
  H5: HeadingLevel.HEADING_5,
  H6: HeadingLevel.HEADING_6,
};

export function headingPageBreakBefore(
  tag: string,
  headings: Record<string, HeadingStyle | undefined>,
): boolean {
  const configured = headings[tag.toLowerCase()];
  if (configured) return !!configured.pageBreakBefore;
  if (Object.keys(headings).length > 0) return false;
  return tag === "H1" || tag === "H2";
}

/* Formats que `docx` sait empaqueter. Le `type` est OBLIGATOIRE : sans lui, la
   bibliothèque écrit la ressource sous `word/media/<hash>.undefined`, que Word
   n'ouvre pas — l'image est alors silencieusement absente du manuscrit livré.
   Un format hors de cette liste (webp, avif…) est ignoré plutôt qu'empaqueté
   sous une extension fausse : mieux vaut une image manquante et un
   avertissement en console qu'un .docx corrompu. `svg` en est exclu aussi,
   `docx` exigeant pour lui une image de repli qu'on n'a pas ici. */
const DOCX_IMAGE_TYPES: Record<string, "jpg" | "png" | "gif" | "bmp"> = { jpg: "jpg", jpeg: "jpg", png: "png", gif: "gif", bmp: "bmp" };

/** @param {string|undefined} ext @returns {"jpg"|"png"|"gif"|"bmp"|null} */
function docxImageType(ext: string | undefined): "jpg" | "png" | "gif" | "bmp" | null {
  return DOCX_IMAGE_TYPES[String(ext || "").toLowerCase()] || null;
}

type FigureCaption = {
  element: ExportDomElement | null;
  text: string;
};

function captionTextOf(node: ExportDomElement | ExportDomNode): string {
  if (node.nodeType === TEXT_NODE) return (node.nodeValue ?? "").replace(/\s+/gu, " ");
  if (!isExportDomElement(node)) return "";
  if (node.tagName === "BR") return "\n";
  return node.childNodes.length ? Array.from(node.childNodes, captionTextOf).join("") : node.textContent ?? "";
}

function imageCaption(img: ExportDomElement, images: ExportImages, element: ExportDomElement | null): FigureCaption | null {
  const text = (element ? captionTextOf(element) : images.get(img)?.caption || img.getAttribute("alt") || "").trim();
  return text ? { element, text } : null;
}

function captionParagraph(
  caption: FigureCaption, images: ExportImages, footnoteIdByHref: Map<string, number>,
  indent: IParagraphOptions["indent"], keepLines: boolean,
  alignment: IParagraphOptions["alignment"] = AlignmentType.CENTER,
  keepNext = false,
) {
  const marks = { italics: true, size: DOCX_CAPTION_FONT_PT * 2, color: "666666" };
  return new Paragraph({
    alignment,
    spacing: DOCX_CAPTION_SPACING,
    indent,
    keepLines,
    ...(keepNext ? { keepNext: true } : {}),
    children: caption.element
      ? inlineChildren(caption.element, footnoteIdByHref, images, marks)
      : [new TextRun({ text: caption.text, ...marks })],
  });
}

export function captionParagraphFor(el: ExportDomElement, images: ExportImages = new Map(), footnoteIdByHref = new Map<string, number>()) {
  if (el?.tagName !== "P") return null;
  const img = el.querySelector("img");
  const caption = img && imageCaption(img, images, el.querySelector("figcaption"));
  return caption ? captionParagraph(caption, images, footnoteIdByHref, undefined, !isLongDocxCaption(caption.text, undefined)) : null;
}

type InlinePart =
  | { kind: "text"; runs: ParagraphChild[] }
  | { kind: "figure"; run?: ImageRun; caption: FigureCaption | null; alignment?: IParagraphOptions["alignment"] }
  | { kind: "block"; node: ExportDomElement };

type InlineLayout = {
  placement?: DocxImagePlacement;
  parts?: InlinePart[];
  widthPct?: number;
};

function isListBlock(el: ExportDomElement): boolean {
  return el.tagName === "UL" || el.tagName === "OL"
    || el.classList.contains("feuillets-answer-line") || el.classList.contains("feuillets-answer-space");
}

function authoredAlignment(el: ExportDomElement): IParagraphOptions["alignment"] {
  const imageAlign = imageLayoutPropertiesOf(el).alignment;
  if (imageAlign !== undefined) return alignmentFor({ align: imageAlign });
  const local = paragraphLayoutPropertiesOf(el).alignment;
  if (local !== undefined) return alignmentFor({ align: local });
  const align = (el.getAttribute("align") ?? /text-align\s*:\s*(left|right|center|justify)\b/iu.exec(el.getAttribute("style") ?? "")?.[1])?.toLowerCase();
  if (align === "left" || align === "right" || align === "center" || align === "justify") return alignmentFor({ align });
  return undefined;
}

/**
 * Contenu inline d'un bloc, à plat : les marques (gras, italique, couleur,
 * taille) s'accumulent en descendant l'arbre, les notes de bas de page et les
 * images deviennent leurs runs dédiés.
 * @param {any} el
 * @param {Map<string, number>} footnoteIdByHref
 * @param {ExportImages} [images]
 * @param {InlineMarks} [defaultMarks] marques héritées du contexte (page Front).
 * @param {boolean} [normalizeAfterBreak] nettoie les blancs techniques des vers de citation.
 * @returns {any[]}
 */
export function inlineChildren(el: ExportDomElement, footnoteIdByHref: Map<string, number>, images: ExportImages = new Map(), defaultMarks: InlineMarks = {}, normalizeAfterBreak = false, omitNestedLists = false, resolveBookmark?: (href: string) => string | undefined, raised?: InlineMarks, layout?: InlineLayout) {
  const equation = docxMathOf(el);
  if (equation) return [equation.run];
  const runs: ParagraphChild[] = [];
  let afterBreak = false;
  let hasVisibleRuns = false;
  const parts = layout?.parts;
  const flushText = () => {
    const textRuns = runs.splice(0);
    if (hasVisibleRuns) parts?.push({ kind: "text", runs: textRuns });
    hasVisibleRuns = false;
  };
  let figcaption = el.tagName === "FIGURE" ? el.querySelector("figcaption") : null;
  let figureAlignment: IParagraphOptions["alignment"];
  const bibliographyAlignment = el.classList.contains("feuillets-csl-bibliography-entry")
    && Boolean(readCslBibliographyLayout(el).secondFieldAlign);

  /**
   * @param {any} node
   * @param {InlineMarks} marks
   */
  function walk(node: ExportDomNode | ExportDomElement, marks: InlineMarks) {
    if (node.nodeType === TEXT_NODE) {
      const text = node.nodeValue;
      // MarkdownRenderer intercale parfois un nœud "\n" purement décoratif
      // après <br>. Dans Word, ce nœud devient un espace au début du vers.
      // On ne l'ignore qu'à cet endroit précis : les espaces inline restent
      // donc bien du contenu réel.
      if (afterBreak && !text?.trim()) return;
      const visibleText = afterBreak ? text?.replace(/^\s+/, "") : text;
      if (visibleText) {
        if (parts && visibleText.trim()) hasVisibleRuns = true;
        runs.push(
          new TextRun({
            text: visibleText,
            bold: marks.bold,
            allCaps: marks.allCaps,
            italics: marks.italics,
            color: marks.color,
            size: marks.size,
            position: marks.position,
            font: marks.font,
            underline: marks.underline,
            smallCaps: marks.smallCaps,
            superScript: marks.superScript,
            subScript: marks.subScript,
            strike: marks.strike,
            characterSpacing: marks.characterSpacing,
          })
        );
        if (afterBreak) afterBreak = false;
      }
      return;
    }
    if (!isExportDomElement(node)) return;

    const equation = docxMathOf(node);
    if (equation) {
      runs.push(equation.run);
      hasVisibleRuns = true;
      afterBreak = false;
      return;
    }

    const tag = node.tagName.toLowerCase();
    // Block content is emitted separately by the list converter.
    if (isListBlock(node) && (omitNestedLists || (tag !== "ol" && tag !== "ul"))) {
      if (parts) {
        flushText();
        parts.push({ kind: "block", node });
      }
      return;
    }
    if (tag === "br") {
      // Saut de ligne DANS le paragraphe (interligne simple), ex. le « / » d'un
      // bloc de page de titre — pas un nouveau paragraphe.
      runs.push(new TextRun({ break: 1 }));
      afterBreak = normalizeAfterBreak;
      return;
    }
    if (tag === "figcaption") {
      // The caption text is already surfaced as its own dedicated paragraph
      // (captionParagraphFor, below) — walking into it here as well would
      // duplicate it as an inline TextRun right after the image.
      return;
    }
    const nextMarks = { ...marks };
    if (tag === "strong" || tag === "b") nextMarks.bold = true;
    if (tag === "em" || tag === "i") nextMarks.italics = true;
    if (tag === "code" && el.tagName === "FIGCAPTION") nextMarks.font = "Courier New";
    if (resolveBookmark || el.tagName === "FIGCAPTION") {
      if (tag === "u") nextMarks.underline = {};
      if (tag === "s" || tag === "del") nextMarks.strike = true;
      if (tag === "sup") nextMarks.superScript = true;
      if (tag === "sub") nextMarks.subScript = true;
      if (tag === "code") nextMarks.font = "Courier New";
    }

    if (node.classList) {
      if (raised && node.classList.contains(RAISED_GLYPH_CLASS)) {
        Object.assign(nextMarks, raised);
        if (!node.classList.contains(RAISED_GLYPH_END_CLASS)) delete nextMarks.characterSpacing;
      }
      if (resolveBookmark && node.classList.contains(SMALL_CAPS_CLASS)) nextMarks.smallCaps = true;
      if (node.classList.contains("feuillets-csl-font-italic") || node.classList.contains("feuillets-csl-font-oblique")) {
        nextMarks.italics = true;
      }
      if (node.classList.contains("feuillets-csl-font-normal")) {
        nextMarks.italics = false;
      }
      if (node.classList.contains("feuillets-csl-weight-bold")) {
        nextMarks.bold = true;
      }
      if (node.classList.contains("feuillets-csl-weight-normal") || node.classList.contains("feuillets-csl-weight-light")) {
        nextMarks.bold = false;
      }
      if (node.classList.contains("feuillets-csl-decoration-underline")) {
        nextMarks.underline = {};
      }
      if (node.classList.contains("feuillets-csl-decoration-none")) {
        delete nextMarks.underline;
      }
      if (node.classList.contains("feuillets-csl-variant-small-caps")) {
        nextMarks.smallCaps = true;
      }
      if (node.classList.contains("feuillets-csl-variant-normal")) {
        nextMarks.smallCaps = false;
      }
      if (node.classList.contains("feuillets-csl-valign-sup")) {
        nextMarks.superScript = true;
        delete nextMarks.subScript;
      }
      if (node.classList.contains("feuillets-csl-valign-sub")) {
        nextMarks.subScript = true;
        delete nextMarks.superScript;
      }
      if (node.classList.contains("feuillets-csl-valign-baseline")) {
        delete nextMarks.superScript;
        delete nextMarks.subScript;
      }
    }

    if (tag === "img") {
      /* Recherche par le nœud lui-même : c'est la clé de la Map construite
         par inlineImages (export-render.js). L'ancienne version cherchait
         `images.find(i => src.includes(i.path))` — une API de tableau sur une
         Map, donc un TypeError qui faisait échouer tout export .docx d'un
         manuscrit contenant ne serait-ce qu'une image. */
      const match = images.get(node);
      const caption = parts ? imageCaption(node, images, figcaption) : null;
      figcaption = null;
      let run: ImageRun | undefined;
      if (match?.bytes) {
        const type = docxImageType(match.ext);
        if (!type) {
          console.warn(`Feuillets: format d'image non exportable en .docx (${match.ext}) — image ignorée`);
        } else {
          try {
            const size = fitDocxImage({ width: match.width || 400, height: match.height || 300 }, layout?.placement, caption?.text, layout?.widthPct);
            run = new ImageRun({ type, data: match.bytes, transformation: size });
          } catch (e) {
            console.warn("Feuillets: échec insertion image docx", e);
          }
        }
      }
      if (parts && (run || caption)) {
        flushText();
        parts.push({ kind: "figure", run, caption, alignment: authoredAlignment(node) ?? figureAlignment });
      } else if (run) {
        runs.push(run);
      }
      return;
    }

    if (tag === "a") {
      const href = node.getAttribute("href") || "";
      if (href.startsWith("#fn") || node.classList.contains("footnote-ref")) {
        const idStr = href.replace(/^#fn-?/, "").replace(/^#fnref-?/, "");
        const num = footnoteIdByHref.get(normalizeFootnoteFragment(href) ?? "") || footnoteIdByHref.get(idStr) || footnoteIdByHref.get(href.replace(/^#/, ""));
        if (num != null) {
          hasVisibleRuns = true;
          runs.push(new FootnoteReferenceRun(num));
          return;
        }
      }
      const external = /^(?:https?:|mailto:|tel:)/iu.test(href);
      const anchor = external || !href ? undefined : resolveBookmark?.(href);
      if (external || anchor) {
        const start = runs.length;
        for (const child of Array.from(node.childNodes)) walk(child, nextMarks);
        const children = runs.splice(start);
        if (children.length) runs.push(anchor
          ? new InternalHyperlink({ anchor, children })
          : new ExternalHyperlink({ link: href, children }));
        return;
      }
    }

    const previousAlignment = figureAlignment;
    const previousCaption = figcaption;
    if (parts && (tag === "figure" || tag === "p")) figureAlignment = authoredAlignment(node) ?? previousAlignment;
    if (parts && tag === "figure") figcaption = node.querySelector("figcaption");
    for (let index = 0; index < node.childNodes.length; index++) {
      walk(node.childNodes[index], nextMarks);
    }
    figureAlignment = previousAlignment;
    if (parts && tag === "figure") figcaption = previousCaption;
    if (bibliographyAlignment && node.classList.contains("feuillets-csl-left-margin")) {
      runs.push(new TextRun({ children: [new Tab()] }));
    }
  }

  for (let index = 0; index < el.childNodes.length; index++) {
    walk(el.childNodes[index], defaultMarks);
  }
  if (parts) flushText();
  return runs;
}

type DocxDropCap = {
  opening: DropCapOpening;
  font: string;
  bodyFont: string;
  widthPt: number;
  bodyLineTwips: () => number;
  resolveBookmark: (href: string) => string | undefined;
};

/** The normal line box includes the body font's ascent, descent and gap. */
export function measureWordBodyLineTwips(font: string, sizePt: number): number {
  const scale = 10;
  const probe = createDiv({ text: "Hg" });
  const style = {
    position: "fixed", visibility: "hidden", left: "-100000px", top: "0",
    "font-family": JSON.stringify(font), "font-size": `${sizePt * scale}pt`,
    "font-weight": "normal", "font-style": "normal", "line-height": "normal",
  };
  probe.setCssProps(style);
  document.body.appendChild(probe);
  try {
    // Measuring at a larger size reduces the effect of pixel rounding.
    const normalPt = probe.getBoundingClientRect().height * 0.75 / scale || sizePt;
    return Math.round(normalPt * 20);
  } finally {
    probe.remove();
  }
}

function estimateWordOpeningLines(body: Element, dropCap: DocxDropCap, template: ExportTemplate, indentPt: number, limit: number, widthPt = dropCap.widthPt * 1.03) {
  // Word and Chromium use different line breaking and fallback fonts. Leave
  // room at borderline widths so an uncertain line doesn't justify a taller cap.
  if (widthPt <= 0) return 1;
  const host = createDiv();
  const shadow = host.attachShadow({ mode: "open" });
  const stylesheet = new CSSStyleSheet();
  stylesheet.replaceSync(":host { position: fixed; left: -100000px; top: 0; visibility: hidden; white-space: normal; }");
  shadow.adoptedStyleSheets = [stylesheet];
  const probe = createDiv();
  const measureStyles = {
    width: `${widthPt}pt`, "font-family": JSON.stringify(dropCap.bodyFont),
    "font-size": `${template.fontSizePt ?? 12}pt`, "line-height": String(template.lineHeight ?? 1.5),
    "text-indent": `${indentPt}pt`,
  };
  probe.setCssProps(measureStyles);
  probe.appendChild(body);
  shadow.appendChild(probe);
  document.body.appendChild(host);
  try {
    return measureOpeningLines(body, limit).length;
  } finally {
    body.remove();
    host.remove();
  }
}

function raisedLastLineDescent(
  body: Element, letter: Range, dropCap: DocxDropCap, template: ExportTemplate,
  fontSizePt: number, capSizePt: number, spacingPt: number,
): number {
  if (body.querySelector("br") || dropCap.widthPt <= 0) return 0;
  const context = createEl("canvas").getContext("2d");
  if (!context) return 0;
  const inline = letter.startContainer.parentElement;
  const style = inline?.closest("em, i") ? "italic" : "normal";
  const weight = inline?.closest("strong, b") ? "bold" : "normal";
  context.font = `${style} ${weight} ${capSizePt}pt ${JSON.stringify(dropCap.font)}`;
  const cap = context.measureText(letter.toString());
  context.font = `${fontSizePt}pt ${JSON.stringify(dropCap.bodyFont)}`;
  const regular = context.measureText("Hg");
  const descent = cap.fontBoundingBoxDescent - regular.fontBoundingBoxDescent;
  if (!Number.isFinite(descent) || descent <= 0) return 0;
  // Only a single-line opening ends on the enlarged font's descent.
  // Reserve the cap's full width and use a narrower column for this estimate.
  const capWidthPt = cap.width * 0.75 + spacingPt;
  const lines = estimateWordOpeningLines(body, dropCap, template, capWidthPt, 2, dropCap.widthPt * 0.97);
  return lines === 1 ? Math.round(descent * 15) : 0;
}

function dropCapVerticalLayout(letter: HTMLElement, font: string, size: number, wrapHeightPt: number) {
  const canvas = createEl("canvas");
  const context = canvas.getContext("2d");
  const wrapTwips = Math.round(wrapHeightPt * 20);
  if (!context) return { lineTwips: wrapTwips, headroomTwips: 0, positionPt: 0 };

  const style = letter.querySelector("i, em") ? "italic" : "normal";
  const weight = letter.querySelector("b, strong") ? "bold" : "normal";
  context.font = `${style} ${weight} ${size / 2}pt ${JSON.stringify(font)}`;
  const ink = context.measureText(letter.textContent ?? "");
  if (!Number.isFinite(ink.actualBoundingBoxAscent) || !Number.isFinite(ink.actualBoundingBoxDescent)) {
    return { lineTwips: wrapTwips, headroomTwips: 0, positionPt: 0 };
  }
  // Allow for raster rounding and for Word's half-point run positioning.
  const above = Math.max(0, ink.actualBoundingBoxAscent) * 0.75 + 1.25;
  const below = Math.max(0, ink.actualBoundingBoxDescent) * 0.75 + 1.25;
  const lineTwips = Math.max(wrapTwips, Math.ceil((above + below) * 20));
  const headroomTwips = lineTwips - wrapTwips;
  // In Word an exact line starts its baseline near 80% of its height.
  // Shift only as far as needed to fit the actual ink above and below it.
  const linePt = lineTwips / 20;
  const baseline = linePt * 0.8;
  const target = Math.max(above, Math.min(baseline, linePt - below));
  return { lineTwips, headroomTwips, positionPt: Math.round((baseline - target) * 2) / 2 };
}

function dropCapParagraphs(
  source: Element,
  dropCap: DocxDropCap,
  template: ExportTemplate,
  options: IParagraphOptions,
  footnotes: Map<string, number>,
  images: ExportImages,
): Paragraph[] | null {
  const config = template.dropCap;
  if (!config?.enabled) return null;
  const body = source.cloneNode(true) as Element;
  const localIndent = paragraphLayoutPropertiesOf(source).firstLineIndentPt;
  const indentPt = localIndent ?? (template.indent ? template.indentPt ?? (1.25 * 72 / 2.54) : 0);
  const lineCount = needsOpeningMeasurement(body, config)
    ? estimateWordOpeningLines(body, dropCap, template, indentPt, config.lines) : config.lines;
  const treatment = openingTreatment(body, config, lineCount);
  if (!treatment) return null;
  const letter = dropCapTextRange(body, dropCap.opening);
  if (!letter) return null;
  const fontSizePt = template.fontSizePt ?? 12;
  const leadingRatio = template.lineHeight ?? 1.5;
  const ink = (config.colorHex || template.colorHex)?.replace(/^#/, "");
  const color = ink && /^[\da-f]{6}$/iu.test(ink) ? ink : undefined;
  const readRuns = (node: Element, marks: InlineMarks = {}, raised?: InlineMarks) =>
    inlineChildren(node, footnotes, images, marks, false, false, dropCap.resolveBookmark, raised);
  if (treatment.kind !== "drop") {
    const raised = treatment.kind === "raised" ? {
      font: dropCap.font, color, size: Math.round(2 * raisedCapSizePt(fontSizePt, leadingRatio)),
      characterSpacing: Math.round(config.spacingPt * 20),
    } : undefined;
    let spacing = options.spacing;
    if (raised) {
      const singleLine = dropCap.bodyLineTwips();
      const line = Math.round(singleLine * leadingRatio);
      const naturalDescent = line > singleLine
        ? raisedLastLineDescent(body, letter, dropCap, template, fontSizePt, raised.size / 2, config.spacingPt) : 0;
      const trailingLeading = Math.max(0, line - singleLine - naturalDescent);
      // The proportional rule multiplies the enlarged glyph's line box.
      // A minimum lets Word fit its ink. Word consumes that minimum above
      // the last baseline, so retain the body's extra leading after it.
      spacing = {
        ...spacing,
        ...(trailingLeading ? { after: (spacing?.after ?? 0) + trailingLeading } : {}),
        line,
        lineRule: LineRuleType.AT_LEAST,
      };
    }
    markOpening(body, dropCap.opening, treatment);
    return [new Paragraph({
      ...options,
      spacing,
      indent: { ...options.indent, firstLine: 0 },
      children: readRuns(body, {}, raised),
    })];
  }
  const { leading, glyph } = extractDropCap(body, letter);
  if (!body.textContent?.trim()) return null;
  const bodyRuns = readRuns(body);
  if (!bodyRuns.length) return null;

  const holder = createSpan();
  holder.appendChild(leading);
  const leadingRuns = readRuns(holder, { font: dropCap.font });
  holder.replaceChildren(glyph);
  const lineHeightPt = fontSizePt * leadingRatio;
  // Word places the cap relative to the next paragraph. The glyph's size
  // approximates its cap height from the body's baseline interval.
  const size = Math.round(2 * (fontSizePt + (treatment.lines - 1) * lineHeightPt / 0.72));
  const vertical = dropCapVerticalLayout(holder, dropCap.font, size, lineHeightPt * treatment.lines);
  const frame: IFrameOptions = {
    type: "absolute",
    position: { x: 0, y: 0 },
    width: 0,
    height: 0,
    anchor: { horizontal: FrameAnchorType.TEXT, vertical: FrameAnchorType.TEXT },
    wrap: FrameWrap.AROUND,
    dropCap: DropCapType.DROP,
    lines: treatment.lines,
    space: { horizontal: Math.round(config.spacingPt * 20), vertical: 0 },
  };

  return [
    new Paragraph({
      frame,
      keepNext: true,
      // Word lays out the auto-height frame using this paragraph's line box.
      // A proportional rule would apply the body multiplier to the large glyph.
      spacing: { before: 0, after: 0, line: vertical.lineTwips, lineRule: LineRuleType.EXACT },
      indent: { firstLine: 0 },
      children: [...leadingRuns, ...readRuns(holder, {
        font: dropCap.font, color, size,
        position: vertical.positionPt ? `${vertical.positionPt}pt` : undefined,
      })],
    }),
    new Paragraph({
      ...options,
      // Reserve extra ink room before this opening. The frame stays below
      // the heading, and its height beside the body remains unchanged.
      ...(vertical.headroomTwips ? { spacing: {
        ...options.spacing,
        before: (options.spacing?.before ?? 0) + vertical.headroomTwips,
      } } : {}),
      indent: { firstLine: 0 },
      children: bodyRuns,
    }),
  ];
}

/**
 * Converts a rendered block into Word paragraphs or tables, traversing unknown containers.
 * Front-page overrides retain their existing typography; vertical placement belongs to
 * the Word section. A title line without a role uses the title-size fallback.
 */
function imagePlacement(
  layout: DocxImageLayout | undefined, tpl: ExportTemplate, indentTwips: number, spacingTwips = 0,
): DocxImagePlacement | undefined {
  return layout && { layout, indentTwips, spacingTwips, lineMultiple: tpl.lineHeight ?? 1.5, bodyFontPt: tpl.fontSizePt ?? 12 };
}

function figureParagraphs(
  figure: Extract<InlinePart, { kind: "figure" }>,
  options: IParagraphOptions,
  placement: DocxImagePlacement | undefined,
  images: ExportImages,
  footnotes: Map<string, number>,
  prefix?: string,
  captionIndent?: IParagraphOptions["indent"],
): Paragraph[] {
  const { run, caption } = figure;
  const keepLines = !!caption && !isLongDocxCaption(caption.text, placement);
  const paragraphs: Paragraph[] = [];
  const figAlign = figure.alignment ?? options.alignment ?? AlignmentType.CENTER;
  const { keepNext: optionsKeepNext, ...baseOptions } = options;
  const keepFollowing = Boolean(optionsKeepNext);
  if (run || prefix) {
    paragraphs.push(new Paragraph({
      ...baseOptions,
      alignment: figAlign,
      indent: { ...options.indent, firstLine: 0 },
      spacing: { ...options.spacing, ...FRONT_PAGE_LINE_SPACING },
      ...(keepLines || (!caption && keepFollowing) ? { keepNext: true } : {}),
      children: [...(prefix ? [new TextRun(prefix)] : []), ...(run ? [run] : [])],
    }));
  }
  if (caption) {
    paragraphs.push(captionParagraph(caption, images, footnotes, {
      ...(captionIndent ?? options.indent), firstLine: 0,
    }, keepLines, figAlign, keepFollowing));
  }
  return paragraphs;
}

function semanticFrameCellStyle(el: ExportDomElement, tpl: ExportTemplate): {
  borders: { top: { style: typeof BorderStyle.SINGLE; size: number; color: string }; bottom: { style: typeof BorderStyle.SINGLE; size: number; color: string }; left: { style: typeof BorderStyle.SINGLE; size: number; color: string }; right: { style: typeof BorderStyle.SINGLE; size: number; color: string } };
  shading?: { type: typeof ShadingType.CLEAR; fill: string; color: string };
} | null {
  if (!el.classList.contains("feuillets-semantic-role")) return null;
  const mode = effectiveBlockFrameOf(el, tpl.semanticRoleFrames);
  if (mode === "none") return null;
  const role = semanticRoleClassOf(el);
  const colors = semanticFrameColors(role, isSemanticFrameMonochrome(tpl));
  const border = { style: BorderStyle.SINGLE, size: 6, color: colors.borderHex.replace(/^#/u, "") };
  return {
    borders: { top: border, bottom: border, left: border, right: border },
    ...(mode === "tinted" ? { shading: { type: ShadingType.CLEAR, fill: colors.fillHex.replace(/^#/u, ""), color: "auto" } } : {}),
  };
}

function estimateColumnHeightTwips(el: ExportDomElement, images: ExportImages, colWidthTwips: number, tpl: ExportTemplate): number {
  const lineTwips = Math.round((tpl.fontSizePt ?? 12) * (tpl.lineHeight ?? 1.45) * 20);
  let total = 0;
  const walk = (node: ExportDomElement): void => {
    const tag = node.tagName;
    if (tag === "IMG") {
      const info = images.get(node);
      if (info && info.width && info.height) {
        const w = Math.min(colWidthTwips, info.width * 15);
        total += Math.round(w * (info.height / Math.max(1, info.width))) + 240;
      } else {
        total += 2200;
      }
      return;
    }
    if (node.classList.contains("feuillets-answer-line")) { total += lineTwips + 180; return; }
    if (node.classList.contains("feuillets-answer-space")) { total += lineTwips * 2; return; }
    if (tag === "P" || tag === "LI" || node.classList.contains("callout-title-inner")) {
      const chars = (node.textContent || "").trim().length;
      if (chars > 0) total += Math.max(1, Math.ceil(chars / 42)) * lineTwips + 120;
    }
    for (const child of Array.from(node.children ?? [])) walk(child);
  };
  walk(el);
  return total;
}

export function blockToParagraphs(
  el: ExportDomElement,
  footnoteIdByHref: Map<string, number>,
  tpl: ExportTemplate,
  headings: { h1?: HeadingStyle; h2?: HeadingStyle; h3?: HeadingStyle } = {},
  images: ExportImages = new Map(),
  frontOverride: { style?: TitlePageStyle | null; isTitleLine?: boolean; manualPageBreak?: boolean; keepNext?: boolean; imageWidthPctOverride?: number; skipBlockFrame?: boolean } | null = null,
  listDepth = 0,
  dropCap?: DocxDropCap,
  imageLayout?: DocxImageLayout,
): DocxBlock[] {
  if (!el || el.nodeType !== ELEMENT_NODE) return [];
  if (el.getAttribute(CSL_BIBLIOGRAPHY_ANCHOR_ATTR) !== null) return [];
  const tag = el.tagName;
  if (el.classList.contains("feuillets-answer-line") || el.classList.contains("feuillets-answer-space")) {
    const ruled = el.classList.contains("feuillets-answer-line");
    const fontSize = tpl.fontSizePt ?? 12;
    const custom = /height:\s*(\d+(?:\.\d+)?)(mm|lh)/u.exec(el.getAttribute("style") ?? "");
    const heightPt = custom ? Number(custom[1]) * (custom[2] === "mm" ? 72 / 25.4 : fontSize * (tpl.lineHeight ?? 1.5)) : fontSize * 1.55;
    return [new Paragraph({
      indent: { left: listDepth * 360, firstLine: 0 },
      spacing: { before: 0, after: ruled ? fontSize * 20 * 0.7 : 0, line: Math.round(heightPt * 20), lineRule: LineRuleType.AT_LEAST },
      ...(frontOverride?.keepNext ? { keepNext: true } : {}),
      // Distinct borders must not merge across consecutive empty paragraphs.
      ...(ruled ? { border: { bottom: { style: BorderStyle.DOTTED, size: 4, color: "808080" }, between: { style: BorderStyle.DOTTED, size: 4, color: "808080" } } } : {}),
      children: [new TextRun("\u00a0")],
    })];
  }
  const manualPageBreak = !!frontOverride?.manualPageBreak || el.classList.contains("feuillets-page-break-before");
  const keepWithNext = !!frontOverride?.keepNext || el.classList.contains("feuillets-keep-with-next");
  if (el.classList.contains("feuillets-doc-media-side-left") || el.classList.contains("feuillets-doc-media-side-right")) {
    const isRight = el.classList.contains("feuillets-doc-media-side-right");
    const figureEl = Array.from(el.children).find((c) => c.classList.contains("feuillets-doc-media-figure"));
    const contentEl = Array.from(el.children).find((c) => c.classList.contains("feuillets-doc-media-content"));
    if (figureEl && contentEl) {
      const requestedPct = imageLayoutPropertiesOf(el).widthPct ?? 45;
      const imgPct = Math.min(75, Math.max(15, requestedPct));
      const textPct = 100 - imgPct;
      const baseWidth = imageLayout?.widthTwips ?? 9000;
      const baseHeight = imageLayout?.heightTwips ?? 13000;
      const figureLayout: DocxImageLayout = { widthTwips: Math.max(1200, Math.floor(baseWidth * (imgPct / 100)) - 240), heightTwips: baseHeight };
      const contentLayout: DocxImageLayout = { widthTwips: Math.max(1800, Math.floor(baseWidth * (textPct / 100)) - 240), heightTwips: baseHeight };
      const figBlocks = blockToParagraphs(figureEl, footnoteIdByHref, tpl, headings, images, { imageWidthPctOverride: 100 }, listDepth, undefined, figureLayout);
      const textBlocks = blockToParagraphs(contentEl, footnoteIdByHref, tpl, headings, images, null, listDepth, undefined, contentLayout);
      const cellMargins = { top: 0, bottom: 0, left: 100, right: 100 };
      const figWidthTwips = Math.round(baseWidth * (imgPct / 100));
      const textWidthTwips = Math.max(1200, baseWidth - figWidthTwips);
      const figCell = new TableCell({
        width: { size: figWidthTwips, type: WidthType.DXA },
        margins: cellMargins,
        children: figBlocks.length ? figBlocks : [new Paragraph({})],
      });
      const textCell = new TableCell({
        width: { size: textWidthTwips, type: WidthType.DXA },
        margins: cellMargins,
        children: textBlocks.length ? textBlocks : [new Paragraph({})],
      });
      const table = new Table({
        borders: TableBorders.NONE,
        width: { size: baseWidth, type: WidthType.DXA },
        columnWidths: isRight ? [textWidthTwips, figWidthTwips] : [figWidthTwips, textWidthTwips],
        rows: [new TableRow({ cantSplit: true, children: isRight ? [textCell, figCell] : [figCell, textCell] })],
      });
      return manualPageBreak ? [new Paragraph({ pageBreakBefore: true }), table] : [table];
    }
  }
  if (el.classList.contains("feuillets-semantic-block-pair")) {
    const pairChildren = Array.from(el.children);
    if (pairChildren.length === 2) {
      const baseWidth = imageLayout?.widthTwips ?? 9000;
      const baseHeight = imageLayout?.heightTwips ?? 13000;
      const colLayout: DocxImageLayout = {
        widthTwips: Math.max(1200, Math.floor(baseWidth * 0.5) - 240),
        heightTwips: baseHeight,
      };
      const leftFrame = semanticFrameCellStyle(pairChildren[0], tpl);
      const rightFrame = semanticFrameCellStyle(pairChildren[1], tpl);
      const leftBlocks = blockToParagraphs(pairChildren[0], footnoteIdByHref, tpl, headings, images, leftFrame ? { skipBlockFrame: true } : null, listDepth, undefined, colLayout);
      const rightBlocks = blockToParagraphs(pairChildren[1], footnoteIdByHref, tpl, headings, images, rightFrame ? { skipBlockFrame: true } : null, listDepth, undefined, colLayout);
      const estHeight = Math.max(
        estimateColumnHeightTwips(pairChildren[0], images, colLayout.widthTwips, tpl),
        estimateColumnHeightTwips(pairChildren[1], images, colLayout.widthTwips, tpl),
      );
      const fitsOnePage = estHeight <= Math.round(baseHeight * 0.85);
      const halfWidth = Math.floor(baseWidth / 2);
      const rightWidth = baseWidth - halfWidth;
      const cell = (children: DocxBlock[], frameStyle: ReturnType<typeof semanticFrameCellStyle>, widthTwips: number) => new TableCell({
        width: { size: widthTwips, type: WidthType.DXA },
        verticalAlign: VerticalAlign.TOP,
        margins: frameStyle ? { top: 100, bottom: 100, left: 140, right: 140 } : { top: 0, bottom: 0, left: 100, right: 100 },
        borders: frameStyle ? frameStyle.borders : TableBorders.NONE,
        ...(frameStyle?.shading ? { shading: frameStyle.shading } : {}),
        children: children.length ? children : [new Paragraph({})],
      });
      const table = new Table({
        borders: TableBorders.NONE,
        width: { size: baseWidth, type: WidthType.DXA },
        columnWidths: [halfWidth, rightWidth],
        rows: [new TableRow({ ...(fitsOnePage ? { cantSplit: true } : {}), children: [cell(leftBlocks, leftFrame, halfWidth), cell(rightBlocks, rightFrame, rightWidth)] })],
      });
      return manualPageBreak ? [new Paragraph({ pageBreakBefore: true }), table] : [table];
    }
  }
  const standaloneFrame = !frontOverride?.skipBlockFrame ? semanticFrameCellStyle(el, tpl) : null;
  if (standaloneFrame) {
    const baseWidth = imageLayout?.widthTwips ?? 9000;
    const innerLayout = imageLayout
      ? { widthTwips: Math.max(1200, imageLayout.widthTwips - 320), heightTwips: imageLayout.heightTwips }
      : undefined;
    const innerBlocks = blockToParagraphs(el, footnoteIdByHref, tpl, headings, images, { ...(frontOverride ?? {}), manualPageBreak: false, skipBlockFrame: true }, listDepth, undefined, innerLayout);
    const frameTable = new Table({
      borders: standaloneFrame.borders,
      width: { size: baseWidth, type: WidthType.DXA },
      columnWidths: [baseWidth],
      rows: [new TableRow({
        children: [new TableCell({
          width: { size: baseWidth, type: WidthType.DXA },
          margins: { top: 120, bottom: 120, left: 160, right: 160 },
          borders: standaloneFrame.borders,
          ...(standaloneFrame.shading ? { shading: standaloneFrame.shading } : {}),
          children: innerBlocks.length ? innerBlocks : [new Paragraph({})],
        })],
      })],
    });
    return manualPageBreak ? [new Paragraph({ pageBreakBefore: true }), frameTable] : [frameTable];
  }
  if (el.classList.contains("callout-title-inner")) {
    const text = (el.textContent || "").trim();
    if (!text) return [];
    return [new Paragraph({
      pageBreakBefore: manualPageBreak,
      keepNext: true,
      children: inlineChildren(el, footnoteIdByHref, images, { bold: true }),
    })];
  }
  const equation = docxMathOf(el);
  if (equation) {
    return [new Paragraph({
      ...(manualPageBreak ? { pageBreakBefore: true } : {}),
      ...(keepWithNext ? { keepNext: true } : {}),
      ...(equation.display ? { alignment: AlignmentType.CENTER } : {}),
      children: [equation.run],
    })];
  }
  // A manual body break is independent of title-page typography.
  const imageWidthPctOverride = frontOverride?.imageWidthPctOverride;
  if (frontOverride && !("style" in frontOverride || "isTitleLine" in frontOverride)) frontOverride = null;

  if (el.classList.contains("feuillets-csl-bibliography-entry")) {
    const layout = readCslBibliographyLayout(el);
    const fontSizePt = typeof tpl.fontSizePt === "number" ? tpl.fontSizePt : 12;
    const tab = cslBibliographyTabPositionPt(layout, fontSizePt) * 20;
    const indent = layout.secondFieldAlign ? tab : layout.hangingIndent ? 2 * fontSizePt * 20 : 0;
    const left = layout.secondFieldAlign === "margin" ? 0 : indent;
    return [new Paragraph({
      alignment: AlignmentType.LEFT,
      indent: { left, hanging: indent },
      spacing: { before: 0, after: layout.entrySpacing * layout.lineSpacing * fontSizePt * 20, line: layout.lineSpacing * 240, lineRule: LineRuleType.AUTO },
      ...(layout.secondFieldAlign ? { tabStops: [{ type: TabStopType.LEFT, position: left }] } : {}),
      children: inlineChildren(el, footnoteIdByHref, images),
    })];
  }

  if (tag === "TABLE") {
    const rows = Array.from(el.children).flatMap((child) => child.tagName === "TR" ? [child]
      : ["THEAD", "TBODY", "TFOOT"].includes(child.tagName) ? Array.from(child.children).filter((row) => row.tagName === "TR") : []);
    const cells = rows.map((row) => Array.from(row.children).filter((cell) => cell.tagName === "TH" || cell.tagName === "TD"));
    const columns = Math.max(0, ...cells.map((row) => row.length));
    if (!columns) return [];
    const table = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: cells.map((row) => new TableRow({
        tableHeader: row.length > 0 && row.every((cell) => cell.tagName === "TH"),
        children: row.map((cell) => {
          const alignment = (cell.getAttribute("align") ?? /text-align\s*:\s*(left|center|right)/i.exec(cell.getAttribute("style") ?? "")?.[1] ?? "left").toLowerCase();
          return new TableCell({
            width: { size: 100 / columns, type: WidthType.PERCENTAGE },
            children: [new Paragraph({
              alignment: alignment === "right" ? AlignmentType.RIGHT : alignment === "center" ? AlignmentType.CENTER : AlignmentType.LEFT,
              indent: { firstLine: 0 },
              spacing: { before: 0, after: 0 },
              children: inlineChildren(cell, footnoteIdByHref, images, { bold: cell.tagName === "TH" }),
            })],
          });
        }),
      })),
    });
    return manualPageBreak ? [new Paragraph({ pageBreakBefore: true }), table] : [table];
  }

  if (["H1", "H2", "H3", "H4", "H5", "H6"].includes(tag)) {
    const pageBreak = headingPageBreakBefore(tag, headings);
    return [
      new Paragraph({
        heading: HEADING_MAP[tag],
        pageBreakBefore: manualPageBreak || (frontOverride ? false : pageBreak),
        ...(keepWithNext ? { keepNext: true } : {}),
        alignment: frontOverride ? frontAlignment(frontOverride) : undefined,
        spacing: frontOverride ? frontSpacing(frontOverride) : undefined,
        children: inlineChildren(
          el,
          footnoteIdByHref,
          images,
          frontOverride ? frontInlineMarks(frontOverride) : {}
        ),
      }),
    ];
  }
  if (tag === "P" || tag === "FIGURE") {
    const local = paragraphLayoutPropertiesOf(el);
    const imageLocal = imageLayoutPropertiesOf(el);
    const baseSpacing = frontOverride ? frontSpacing(frontOverride)
      : tpl.paragraphSpacingPt != null || tpl.paragraphSpacingAfterPt != null
        ? { before: tpl.paragraphSpacingPt != null ? tpl.paragraphSpacingPt * 20 : undefined, after: tpl.paragraphSpacingAfterPt != null ? tpl.paragraphSpacingAfterPt * 20 : undefined }
        : tpl.paragraphSpacing ? { after: 200 } : undefined;
    const options: IParagraphOptions = {
      pageBreakBefore: manualPageBreak,
      ...(keepWithNext ? { keepNext: true } : {}),
      alignment: local.alignment !== undefined ? alignmentFor({ align: local.alignment }) : frontOverride ? frontAlignment(frontOverride) : alignmentFor(tpl),
      indent: frontOverride
        ? frontOverride.style && (frontOverride.style.marginLeftPt != null || frontOverride.style.marginRightPt != null)
          ? { left: frontOverride.style.marginLeftPt != null ? `${frontOverride.style.marginLeftPt}pt` : undefined, right: frontOverride.style.marginRightPt != null ? `${frontOverride.style.marginRightPt}pt` : undefined }
          : undefined
        : tpl.indent
        ? { firstLine: tpl.indentPt ? `${tpl.indentPt}pt` : "1.25cm" }
        : undefined,
      ...(local.firstLineIndentPt !== undefined ? { indent: {
        ...(frontOverride?.style?.marginLeftPt != null ? { left: `${frontOverride.style.marginLeftPt}pt` } : {}),
        ...(frontOverride?.style?.marginRightPt != null ? { right: `${frontOverride.style.marginRightPt}pt` } : {}),
        firstLine: local.firstLineIndentPt * 20,
      } } : {}),
      spacing: local.spacingBeforePt !== undefined || local.spacingAfterPt !== undefined ? {
        ...baseSpacing,
        ...(local.spacingBeforePt !== undefined ? { before: local.spacingBeforePt * 20 } : {}),
        ...(local.spacingAfterPt !== undefined ? { after: local.spacingAfterPt * 20 } : {}),
      } : baseSpacing,
    };
    const marks = frontOverride ? frontInlineMarks(frontOverride) : {};
    if (el.querySelector("img")) {
      const horizontalIndent = ((frontOverride?.style?.marginLeftPt ?? 0) + (frontOverride?.style?.marginRightPt ?? 0)) * 20;
      const imageIndent = {
        left: options.indent?.left,
        right: options.indent?.right,
      };
      const placement = imagePlacement(imageLayout, tpl, horizontalIndent,
        (Number(options.spacing?.before) || 0) + (Number(options.spacing?.after) || 0));
      const parts: InlinePart[] = [];
      inlineChildren(el, footnoteIdByHref, images, marks, false, false, undefined, undefined, { placement, parts, widthPct: imageWidthPctOverride ?? imageLocal.widthPct });
      if (parts.some((part) => part.kind === "figure")) {
        const { keepNext: _baseKeepNext, ...basePartOptions } = options;
        return parts.flatMap((part, index) => {
          const paragraphOptions: IParagraphOptions = {
            ...basePartOptions,
            pageBreakBefore: index === 0 && manualPageBreak,
            ...(keepWithNext && index === parts.length - 1 ? { keepNext: true } : {}),
          };
          if (part.kind === "text") return [new Paragraph({ ...paragraphOptions, children: part.runs })];
          if (part.kind === "block") return blockToParagraphs(part.node, footnoteIdByHref, tpl, headings, images, frontOverride, listDepth, undefined, imageLayout);
          return figureParagraphs(part, {
            ...paragraphOptions, indent: imageIndent,
            alignment: authoredAlignment(el) ?? (frontOverride ? frontAlignment(frontOverride) : undefined),
          }, placement, images, footnoteIdByHref);
        });
      }
    }
    const capped = dropCap && !frontOverride && !manualPageBreak
      ? dropCapParagraphs(el as Element, dropCap, tpl, options, footnoteIdByHref, images)
      : null;
    return capped ?? [new Paragraph({ ...options, children: inlineChildren(el, footnoteIdByHref, images, marks) })];
  }

  if (tag === "BLOCKQUOTE") {
    const quote = tpl.blockquote;
    const children = Array.from(el.children);
    return children.flatMap((child, index) => [
      new Paragraph({
        pageBreakBefore: index === 0 && manualPageBreak,
        ...(keepWithNext ? { keepNext: true } : {}),
        style: "FeuilletsCitation",
        alignment: frontOverride ? AlignmentType.CENTER : undefined,
        spacing: frontOverride ? FRONT_PAGE_LINE_SPACING : quote && (quote.marginTopPt != null || quote.marginBottomPt != null)
          ? {
            ...(index === 0 && quote.marginTopPt != null ? { before: quote.marginTopPt * 20 } : {}),
            ...(index === children.length - 1 && quote.marginBottomPt != null ? { after: quote.marginBottomPt * 20 } : {}),
          }
          : undefined,
        border: tpl.profile === "document" ? {
          left: { style: BorderStyle.SINGLE, size: 6, color: "A0A0A0" },
          right: { style: BorderStyle.SINGLE, size: 6, color: "A0A0A0" },
          ...(index === 0 ? { top: { style: BorderStyle.SINGLE, size: 6, color: "A0A0A0" } } : {}),
          ...(index === children.length - 1 ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: "A0A0A0" } } : {}),
        } : undefined,
        children: inlineChildren(child, footnoteIdByHref, images, {}, true),
      }),
    ]);
  }
  if (tag === "UL" || tag === "OL") {
    let number = Number(el.getAttribute("start") ?? 1);
    return Array.from(el.children).filter((child) => child.tagName === "LI").flatMap((li, i) => {
      const value = li.getAttribute("value");
      if (value !== null && /^-?\d+$/u.test(value)) number = Number(value);
      const prefix = tag === "UL" ? "• " : `${number++}. `;
      const children = Array.from(li.children);
      const blocks = children.filter(isListBlock);
      const left = listDepth * 360;
      const listOptions = {
        pageBreakBefore: i === 0 && manualPageBreak,
        spacing: frontOverride ? FRONT_PAGE_LINE_SPACING : undefined,
        alignment: frontOverride ? AlignmentType.CENTER : undefined,
        indent: left ? { left } : undefined,
      };
      const isAnswerBlock = (node: ExportDomElement): boolean =>
        node.classList.contains("feuillets-answer-line") || node.classList.contains("feuillets-answer-space");
      const convertBlock = (child: ExportDomElement, keepAnswerNext = false) =>
        blockToParagraphs(
          child,
          footnoteIdByHref,
          tpl,
          headings,
          images,
          keepAnswerNext ? { ...(frontOverride ?? {}), keepNext: true } : frontOverride,
          listDepth + 1,
          undefined,
          imageLayout,
        );
      if (li.querySelector("img")) {
        const continuationIndent = { left: left + 360, firstLine: 0 };
        const markerTwips = Math.max(360, prefix.length * (tpl.fontSizePt ?? 12) * 20 * 0.6);
        const placement = imagePlacement(imageLayout, tpl, left + markerTwips);
        const parts: InlinePart[] = [];
        inlineChildren(li, footnoteIdByHref, images, {}, false, true, undefined, undefined, { placement, parts });
        const paragraphs: DocxBlock[] = [];
        if (parts[0]?.kind === "block") paragraphs.push(new Paragraph({ ...listOptions, children: [new TextRun(prefix)] }));
        parts.forEach((part, index) => {
          const first = paragraphs.length === 0;
          const options = first ? listOptions : { ...listOptions, pageBreakBefore: false, indent: continuationIndent };
          if (part.kind === "block") {
            const nextPart = parts[index + 1];
            const keepAnswerNext = isAnswerBlock(part.node) && nextPart?.kind === "block" && isAnswerBlock(nextPart.node);
            paragraphs.push(...convertBlock(part.node, keepAnswerNext));
          } else if (part.kind === "text") {
            const next = parts[index + 1];
            paragraphs.push(new Paragraph({
              ...options,
              keepNext: next?.kind === "block" && next.node.tagName !== "UL" && next.node.tagName !== "OL",
              children: first ? [new TextRun(prefix), ...part.runs] : part.runs,
            }));
          } else {
            paragraphs.push(...figureParagraphs(part, {
              ...options, alignment: first ? options.alignment ?? AlignmentType.LEFT : options.alignment,
            }, placement, images, footnoteIdByHref, first ? prefix : undefined, continuationIndent));
          }
        });
        if (paragraphs.length) return paragraphs;
      }
      const paragraph = new Paragraph({
        ...listOptions,
        keepNext: keepWithNext || blocks.some((child) => child.tagName !== "UL" && child.tagName !== "OL"),
        children: [new TextRun(prefix), ...inlineChildren(li, footnoteIdByHref, images, {}, false, true)],
      });
      return [
        paragraph,
        ...blocks.flatMap((child, index) => convertBlock(child, keepWithNext || (isAnswerBlock(child) && index + 1 < blocks.length && isAnswerBlock(blocks[index + 1])))),
      ];
    });
  }
  if (tag === "HR") {
    return [new Paragraph({ ...(manualPageBreak ? { pageBreakBefore: true } : {}), ...(keepWithNext ? { keepNext: true } : {}), alignment: AlignmentType.CENTER, children: [new TextRun(tpl.sceneDivider || "* * *")] })];
  }
  if (tag === "PRE" || tag === "CODE") {
    return [new Paragraph({ ...(manualPageBreak ? { pageBreakBefore: true } : {}), ...(keepWithNext ? { keepNext: true } : {}), children: [new TextRun({ text: el.textContent || "", font: "Courier New" })] })];
  }
  const skipAutoTitle = el.classList.contains("feuillets-role-title-auto") && (
    el.classList.contains("feuillets-role-questions")
    || el.classList.contains("feuillets-role-introduction")
    || el.classList.contains("feuillets-role-explication")
    || el.classList.contains("feuillets-role-definition")
  );
  let pendingBreak = manualPageBreak;
  return Array.from(el.children).flatMap((child) => {
    if (skipAutoTitle && child.classList.contains("callout-title")) return [];
    const childOverride = pendingBreak || keepWithNext || imageWidthPctOverride !== undefined
      ? {
        ...(frontOverride ?? {}),
        ...(pendingBreak ? { manualPageBreak: true } : {}),
        ...(keepWithNext ? { keepNext: true } : {}),
        ...(imageWidthPctOverride !== undefined ? { imageWidthPctOverride } : {}),
      }
      : frontOverride;
    const converted = blockToParagraphs(child, footnoteIdByHref, tpl, headings, images, childOverride, listDepth, undefined, imageLayout);
    if (converted.length > 0) pendingBreak = false;
    return converted;
  });
}
