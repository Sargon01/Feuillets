import { footnoteCallId, isFootnoteCall } from "./footnote-dom.js";
import JSZip from "jszip";
import { Notice, type App, type TFolder } from "obsidian";
import { IMAGE_MIME_BY_EXTENSION, renderManuscriptHtmlWithFrontPages, type RenderedFootnote } from "./export-render.js";
import { t } from "../i18n/index.js";
import { applyPandocCitationPreview, type ExportCitationSettings } from "./pandoc-citation-preview.js";
import type { CslCitationHost } from "./csl-citation-host.js";
import {
  applyNativeCslToStaticRender,
  createStaticDocumentId,
  type StaticCslSource,
} from "./pandoc-citation-static-csl.js";
import { resolveExportTemplateV2 } from "./export-templates-custom.js";
import { shouldGenerateGenericTitlePage } from "./export-template-v2.js";
import { escapeXml } from "../utils/xml.js";
import type { ContentVariant } from "./content-variants.js";
import type { BibliographyLayout } from "../api/citation-contract.js";
import { CSL_BIBLIOGRAPHY_ANCHOR_ATTR } from "./csl-bibliography-anchor.js";
import { readCslBibliographyLayout, cslBibliographyTabPositionPt } from "./csl-bibliography-layout.js";
import { effectiveBlockFrameOf, imageLayoutPropertiesOf, paragraphLayoutPropertiesOf, semanticRoleClassOf } from "./document-layout.js";
import { isSemanticFrameMonochrome, semanticFrameColors } from "../utils/semantic-roles.js";
import { hasParagraphLayoutProperties, type ParagraphLayoutProperties } from "./layout-store.js";

/** Premier nom de la liste `fontFamily` CSS du modèle (ex. "'Times New
 * Roman', Times, serif" -> "Times New Roman") : ODF ne connaît pas les
 * listes de repli, un seul `fo:font-name` par style. */
function primaryFontName(fontFamily: string): string {
  return (fontFamily.split(",")[0] || "").trim().replace(/^['"]|['"]$/g, "") || "Times New Roman";
}

/** Les trois formats de page déjà reconnus par les réglages d'export. Les
 * marges miroir et la première page demanderaient des pages maîtres ODT
 * distinctes : elles restent volontairement hors du moteur actuel. */
function pageSize(size: string, orientation: "portrait" | "landscape"): { width: string; height: string } {
  const portrait = size === "A5" ? { width: "14.8cm", height: "21cm" }
    : size === "letter" ? { width: "21.6cm", height: "27.9cm" }
      : { width: "21cm", height: "29.7cm" };
  return orientation === "landscape" ? { width: portrait.height, height: portrait.width } : portrait;
}

/** Style de titre V2 (h1 à h6) — reprend les mêmes valeurs que
 * PDF/EPUB/DOCX (taille, graisse, italique, alignement, marges, saut de
 * page), avec un repli sensé (18/15/13pt, gras) quand le modèle ne définit
 * aucun style de titre pour ce niveau (ex. "Classique (manuscrit)" pour h1). */
function headingStyleXml(name: string, h: HeadingStyle | undefined, fallbackPt: number): string {
  const fontSizePt = h?.fontSizePt ?? fallbackPt;
  const bold = h?.bold !== false;
  const align = h?.align || "left";
  const props = [`fo:text-align="${align}"`];
  if (h?.pageBreakBefore) props.push('fo:break-before="page"');
  if (h?.marginTopPt != null) props.push(`fo:margin-top="${h.marginTopPt}pt"`);
  if (h?.marginBottomPt != null) props.push(`fo:margin-bottom="${h.marginBottomPt}pt"`);
  const color = h?.colorHex ? ` fo:color="${h.colorHex}"` : "";
  return `<style:style style:name="${name}" style:family="paragraph">
      <style:paragraph-properties ${props.join(" ")}/>
      <style:text-properties fo:font-size="${fontSizePt}pt" fo:font-weight="${bold ? "bold" : "normal"}" fo:font-style="${h?.italic ? "italic" : "normal"}"${color}/>
    </style:style>`;
}

type ExportSegment = {
  path?: string | null;
  text: string;
  renderText?: string;
  frontType?: string;
};

type ExportInput = {
  template?: ExportTemplateV2;
  markdown: string;
  title: string;
  author: string;
  sourcePath: string;
  segments?: ExportSegment[];
  contentVariant?: ContentVariant | null;
  separator?: string;
  citationSettings?: ExportCitationSettings;
  cslHost?: CslCitationHost | null;
  projectRoot?: TFolder;
};

type OdtOptions = {
  frontStyle?: string;
  sceneDivider?: string;
  bibliographyStyles?: Map<string, BibliographyLayout>;
  bibliographyAlignment?: boolean;
  footnotes?: ReadonlyMap<string, RenderedFootnote>;
  emittedFootnotes?: Map<string, number>;
  paragraphStyles?: Map<string, OdtParagraphLayoutStyle>;
  answerStyles?: Map<string, { ruled: boolean; heightPt: number }>;
  bodyFontSizePt?: number;
  bodyLineHeight?: number;
  pendingBreak?: boolean;
  pendingKeepWithNext?: boolean;
  images?: ReadonlyMap<Element, OdtImage>;
  imageSources?: ReadonlyMap<string, OdtImage>;
  unavailableImages?: Map<string, string>;
  inParagraph?: boolean;
  cellStyle?: string;
  tables?: Map<Element, string>;
  frameStyles?: Map<string, { borderHex: string; fillHex?: string }>;
  semanticRoleFrames?: Partial<Record<string, "border" | "tinted">>;
  monochromeFrames?: boolean;
};

type OdtImage = { path: string; bytes: Uint8Array; mime: string; widthCm: number; heightCm: number };

export interface OdtParagraphLayoutStyle { parent: string; properties: ParagraphLayoutProperties; pageBreak: boolean; keepWithNext?: boolean; }

export function paragraphLayoutStyleXml(name: string, style: OdtParagraphLayoutStyle): string {
  const local = style.properties;
  const front = style.parent === "FrontPage" || style.parent === "FrontPageFirst";
  const first = style.parent === "FrontPageFirst";
  const rules = [
    local.alignment !== undefined ? `fo:text-align="${local.alignment}"` : front ? 'fo:text-align="center"' : "",
    local.firstLineIndentPt !== undefined ? `fo:text-indent="${local.firstLineIndentPt}pt"` : "",
    local.spacingBeforePt !== undefined ? `fo:margin-top="${local.spacingBeforePt}pt"` : first ? 'fo:margin-top="4cm"' : "",
    local.spacingAfterPt !== undefined ? `fo:margin-bottom="${local.spacingAfterPt}pt"` : "",
    style.pageBreak || first ? 'fo:break-before="page"' : "",
    style.keepWithNext ? 'fo:keep-with-next="always"' : "",
  ].filter(Boolean).join(" ");
  return `<style:style style:name="${escapeXml(name)}" style:family="paragraph" style:parent-style-name="${escapeXml(style.parent)}"><style:paragraph-properties ${rules}/></style:style>`;
}

function registerParagraphStyle(opts: OdtOptions, parent: string, properties: ParagraphLayoutProperties, pageBreak: boolean, keepWithNext = false): string {
  if (!opts.paragraphStyles || (!hasParagraphLayoutProperties(properties) && !pageBreak && !keepWithNext)) return parent;
  const style: OdtParagraphLayoutStyle = { parent, properties, pageBreak, ...(keepWithNext ? { keepWithNext: true } : {}) };
  const existing = [...opts.paragraphStyles].find(([, value]) => JSON.stringify(value) === JSON.stringify(style));
  const name = existing?.[0] ?? `FeuilletsParagraph${opts.paragraphStyles.size + 1}`;
  if (!existing) opts.paragraphStyles.set(name, style);
  return name;
}

function answerParagraphStyleXml(name: string, spec: { ruled: boolean; heightPt: number }): string {
  const props = [
    'fo:text-indent="0pt"',
    'fo:margin-top="0pt"',
    `fo:margin-bottom="${spec.ruled ? "8pt" : "0pt"}"`,
    `fo:line-height="${Math.round(spec.heightPt)}pt"`,
    ...(spec.ruled ? ['fo:border-bottom="0.75pt dotted #808080"'] : []),
  ].join(" ");
  return `<style:style style:name="${escapeXml(name)}" style:family="paragraph"><style:paragraph-properties ${props}/></style:style>`;
}

function renderOdtAnswerBlock(element: Element, opts: OdtOptions): string {
  const ruled = element.classList.contains("feuillets-answer-line");
  const fontSizePt = opts.bodyFontSizePt ?? 12;
  const lineHeight = opts.bodyLineHeight ?? 1.5;
  const custom = /height:\s*(\d+(?:\.\d+)?)(mm|lh)/u.exec(element.getAttribute("style") ?? "");
  const heightPt = custom ? Number(custom[1]) * (custom[2] === "mm" ? 72 / 25.4 : fontSizePt * lineHeight) : fontSizePt * 1.55;
  const spec = { ruled, heightPt: Number(heightPt.toFixed(2)) };
  let styleName = ruled ? "FeuilletsAnswerLine" : "FeuilletsAnswerSpace";
  if (opts.answerStyles) {
    const existing = [...opts.answerStyles].find(([, value]) => value.ruled === spec.ruled && value.heightPt === spec.heightPt);
    styleName = existing?.[0] ?? `FeuilletsAnswer${opts.answerStyles.size + 1}`;
    if (!existing) opts.answerStyles.set(styleName, spec);
  }
  return `<text:p text:style-name="${styleName}">&#160;</text:p>`;
}

export function cslBibliographyStyleXml(name: string, layout: BibliographyLayout, fontSizePt = 12): string {
  const indentPt = layout.secondFieldAlign ? cslBibliographyTabPositionPt(layout, fontSizePt) : layout.hangingIndent ? 2 * fontSizePt : 0;
  const leftPt = layout.secondFieldAlign === "margin" ? 0 : indentPt;
  const tabs = layout.secondFieldAlign
    ? `<style:tab-stops><style:tab-stop style:type="left" style:position="${leftPt}pt"/></style:tab-stops>` : "";
  return `<style:style style:name="${escapeXml(name)}" style:family="paragraph"><style:paragraph-properties fo:text-align="left" fo:margin-left="${leftPt}pt" fo:text-indent="${-indentPt}pt" fo:margin-top="0pt" fo:margin-bottom="${layout.entrySpacing * layout.lineSpacing * fontSizePt}pt" fo:line-height="${layout.lineSpacing * 100}%">${tabs}</style:paragraph-properties></style:style>`;
}

/** opts.frontStyle : nom du style de paragraphe à utiliser pour un <p>/
 * <blockquote> à l'intérieur d'une page Front (titre/dédicace/épigraphe,
 * voir export-render.js) — "FrontPageFirst" pour le tout premier bloc de la
 * page (celui qui porte le saut de page, fo:break-before="page" défini dans
 * les styles automatiques plus bas), "FrontPage" pour les suivants (centrés,
 * mais sans resaut de page). undefined en dehors d'une page Front. */
const DOM_TEXT_NODE = 3;
const DOM_ELEMENT_NODE = 1;

export function domToOdtContent(node: Node, opts: OdtOptions = {}): string {
  if (node.nodeType === DOM_TEXT_NODE) {
    return escapeXml(node.textContent);
  }
  if (node.nodeType !== DOM_ELEMENT_NODE) return "";

  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (element.getAttribute(CSL_BIBLIOGRAPHY_ANCHOR_ATTR) !== null) return "";

  if (tag === "img") {
    const source = element.getAttribute("src") ?? "";
    const image = opts.images?.get(element) ?? opts.imageSources?.get(source);
    let content: string;
    if (image) {
      content = `<draw:frame draw:name="${escapeXml(image.path)}" text:anchor-type="as-char" svg:width="${image.widthCm}cm" svg:height="${image.heightCm}cm"><draw:image xlink:href="${escapeXml(image.path)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`;
    } else {
      const label = element.getAttribute("alt") || (source.startsWith("data:") ? source.slice(0, source.indexOf(",")) : source);
      opts.unavailableImages?.set(source, label);
      content = escapeXml(label);
    }
    return opts.inParagraph ? content : `<text:p text:style-name="FeuilletsImage">${content}</text:p>`;
  }

  const manualBreak = Boolean(opts.pendingBreak || element.classList?.contains("feuillets-page-break-before"));
  const keepWithNext = Boolean(opts.pendingKeepWithNext || element.classList?.contains("feuillets-keep-with-next"));
  if (element.classList?.contains("feuillets-answer-line") || element.classList?.contains("feuillets-answer-space")) {
    return opts.inParagraph ? "" : renderOdtAnswerBlock(element, opts);
  }
  if (tag === "table") {
    const rows = Array.from(element.children).flatMap((child) => child.tagName === "TR" ? [child]
      : ["THEAD", "TBODY", "TFOOT"].includes(child.tagName) ? Array.from(child.children).filter((row) => row.tagName === "TR") : []);
    const cells = rows.map((row) => Array.from(row.children).filter((cell) => cell.tagName === "TH" || cell.tagName === "TD"));
    const columns = Math.max(0, ...cells.map((row) => row.length));
    if (!columns) return "";
    const name = `Table${(opts.tables?.size ?? 0) + 1}`;
    opts.tables?.set(element, name);
    const rowXml = cells.map((row) => `<table:table-row>${row.map((cell) => {
      const align = (cell.getAttribute("align") ?? /text-align\s*:\s*(left|center|right)/i.exec(cell.getAttribute("style") ?? "")?.[1] ?? "left").toLowerCase();
      const cellStyle = `FeuilletsTable${cell.tagName === "TH" ? "Header" : "Cell"}${align === "right" ? "Right" : align === "center" ? "Center" : "Left"}`;
      const hasBlocks = Array.from(cell.children).some((child) => ["P", "UL", "OL", "BLOCKQUOTE"].includes(child.tagName));
      const content = Array.from(cell.childNodes).map((child) => domToOdtContent(child, { ...opts, pendingBreak: false, cellStyle, inParagraph: !hasBlocks })).join("");
      return `<table:table-cell table:style-name="FeuilletsTableCell" office:value-type="string">${hasBlocks ? content : `<text:p text:style-name="${cellStyle}">${content}</text:p>`}</table:table-cell>`;
    }).join("")}</table:table-row>`);
    let headers = 0;
    while (headers < cells.length && cells[headers].length > 0 && cells[headers].every((cell) => cell.tagName === "TH")) headers++;
    const tableStyle = manualBreak ? "FeuilletsTableBreak" : "FeuilletsTable";
    return `<table:table table:name="${name}" table:style-name="${tableStyle}"><table:table-column table:style-name="FeuilletsTableColumn" table:number-columns-repeated="${columns}"/>${headers ? `<table:table-header-rows>${rowXml.slice(0, headers).join("")}</table:table-header-rows>` : ""}${rowXml.slice(headers).join("")}</table:table>`;
  }

  if (isFootnoteCall(element) && opts.footnotes && opts.emittedFootnotes) {
    const id = footnoteCallId(element);
    const note = id ? opts.footnotes.get(id) : undefined;
    if (!id || !note) return "";
    const previous = opts.emittedFootnotes.get(id);
    if (previous !== undefined) {
      return `<text:note-ref text:ref-name="Footnote${previous}" text:reference-format="text">${previous}</text:note-ref>`;
    }
    const index = opts.emittedFootnotes.size + 1;
    opts.emittedFootnotes.set(id, index);
    const content = note.contentElement;
    const hasBlocks = Array.from(content.children).some((child) => ["p", "ul", "ol", "blockquote"].includes(child.tagName.toLowerCase()));
    const converted = Array.from(content.childNodes).map((child) => domToOdtContent(child, { ...opts, frontStyle: undefined })).join("");
    const body = hasBlocks ? converted : `<text:p>${converted}</text:p>`;
    return `<text:note text:id="Footnote${index}" text:note-class="footnote"><text:note-citation>${index}</text:note-citation><text:note-body>${body}</text:note-body></text:note>`;
  }

  if (element.classList?.contains("feuillets-csl-bibliography-entry")) {
    const layout = readCslBibliographyLayout(element);
    const styles = opts.bibliographyStyles;
    let name = "CSLBibliography";
    if (styles) {
      const existing = [...styles].find(([, value]) => JSON.stringify(value) === JSON.stringify(layout));
      name = existing?.[0] ?? `CSLBibliography${styles.size + 1}`;
      if (!existing) styles.set(name, layout);
    }
    const content = Array.from(element.childNodes).map((child) => domToOdtContent(child, { ...opts, bibliographyAlignment: Boolean(layout.secondFieldAlign) })).join("");
    return `<text:p text:style-name="${name}">${content}</text:p>`;
  }

  if (tag === "div" && element.classList && element.classList.contains("feuillets-frontpage")) {
    return Array.from(element.children)
      .map((child, i) => domToOdtContent(child, { ...opts, frontStyle: i === 0 ? "FrontPageFirst" : "FrontPage" }))
      .join("\n");
  }
  if (tag === "div" && element.classList?.contains("feuillets-semantic-role")) {
    const frame = effectiveBlockFrameOf(element, opts.semanticRoleFrames);
    if (frame !== "none") {
      const role = semanticRoleClassOf(element);
      const colors = semanticFrameColors(role, Boolean(opts.monochromeFrames));
      const spec = { borderHex: colors.borderHex, ...(frame === "tinted" ? { fillHex: colors.fillHex } : {}) };
      let cellStyleName = "FeuilletsTableCell";
      if (opts.frameStyles) {
        const existing = [...opts.frameStyles].find(([, v]) => v.borderHex === spec.borderHex && v.fillHex === spec.fillHex);
        cellStyleName = existing?.[0] ?? `FeuilletsFrameCell${opts.frameStyles.size + 1}`;
        if (!existing) opts.frameStyles.set(cellStyleName, spec);
      }
      const tableName = `FeuilletsFrame${(opts.tables?.size ?? 0) + 1}`;
      opts.tables?.set(element, tableName);
      const innerXml = Array.from(element.childNodes).map((child) => domToOdtContent(child, { ...opts, pendingBreak: false, pendingKeepWithNext: false })).join("");
      const tableStyle = manualBreak ? "FeuilletsTableBreak" : "FeuilletsTable";
      return `<table:table table:name="${tableName}" table:style-name="${tableStyle}"><table:table-column table:style-name="FeuilletsTableColumn"/><table:table-row><table:table-cell table:style-name="${cellStyleName}" office:value-type="string">${innerXml || '<text:p/>'}</table:table-cell></table:table-row></table:table>`;
    }
  }

  const inParagraph = opts.inParagraph || ["p", "blockquote", "li", "h1", "h2", "h3", "h4", "h5", "h6"].includes(tag);
  if (tag === "li") {
    const answerNodes: Element[] = [];
    const inlineNodes: Node[] = [];
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === DOM_ELEMENT_NODE && ((child as Element).classList?.contains("feuillets-answer-line") || (child as Element).classList?.contains("feuillets-answer-space"))) {
        answerNodes.push(child as Element);
      } else {
        inlineNodes.push(child);
      }
    }
    const inlineXml = inlineNodes.map((n) => domToOdtContent(n, { ...opts, pendingBreak: false, pendingKeepWithNext: false, inParagraph: true })).join("");
    const itemStyle = registerParagraphStyle(opts, "P1", {}, manualBreak, keepWithNext);
    const answersXml = answerNodes.map((n) => renderOdtAnswerBlock(n, opts)).join("");
    return `<text:list-item><text:p text:style-name="${itemStyle}">${inlineXml}</text:p>${answersXml}</text:list-item>`;
  }
  if (tag === "ul" || tag === "ol") {
    let pending = manualBreak;
    const listChildren = Array.from(element.childNodes).map((n) => {
      const rendered = domToOdtContent(n, { ...opts, pendingBreak: pending, pendingKeepWithNext: keepWithNext, inParagraph: false });
      if (rendered.trim()) pending = false;
      return rendered;
    }).join("");
    return `<text:list xml:id="list1" text:style-name="L1">${listChildren}</text:list>`;
  }
  const isContainerBlock = !inParagraph && !["strong", "b", "em", "i", "code", "figcaption", "a", "hr", "span"].includes(tag);
  let childrenXml: string;
  if (isContainerBlock && (manualBreak || keepWithNext)) {
    let pending = manualBreak;
    childrenXml = Array.from(element.childNodes).map((n) => {
      const rendered = domToOdtContent(n, { ...opts, pendingBreak: pending, pendingKeepWithNext: keepWithNext, inParagraph });
      if (rendered.trim()) pending = false;
      return rendered;
    }).join("");
  } else {
    childrenXml = Array.from(element.childNodes).map((n) => domToOdtContent(n, { ...opts, pendingBreak: false, pendingKeepWithNext: false, inParagraph })).join("");
  }

  let styledChildren = childrenXml;
  if (element.classList) {
    if (element.classList.contains("feuillets-csl-font-italic")) {
      styledChildren = `<text:span text:style-name="Italic">${styledChildren}</text:span>`;
    } else if (element.classList.contains("feuillets-csl-font-oblique")) {
      styledChildren = `<text:span text:style-name="Oblique">${styledChildren}</text:span>`;
    }
    if (element.classList.contains("feuillets-csl-weight-bold")) {
      styledChildren = `<text:span text:style-name="Bold">${styledChildren}</text:span>`;
    } else if (element.classList.contains("feuillets-csl-weight-light")) {
      styledChildren = `<text:span text:style-name="Light">${styledChildren}</text:span>`;
    }
    if (element.classList.contains("feuillets-csl-decoration-underline")) {
      styledChildren = `<text:span text:style-name="Underline">${styledChildren}</text:span>`;
    }
    if (element.classList.contains("feuillets-csl-variant-small-caps")) {
      styledChildren = `<text:span text:style-name="SmallCaps">${styledChildren}</text:span>`;
    }
    if (element.classList.contains("feuillets-csl-valign-sup")) {
      styledChildren = `<text:span text:style-name="Superscript">${styledChildren}</text:span>`;
    } else if (element.classList.contains("feuillets-csl-valign-sub")) {
      styledChildren = `<text:span text:style-name="Subscript">${styledChildren}</text:span>`;
    }
  }

  if (tag === "strong" || tag === "b") {
    return `<text:span text:style-name="Bold">${styledChildren}</text:span>`;
  }
  if (tag === "em" || tag === "i") {
    return `<text:span text:style-name="Italic">${styledChildren}</text:span>`;
  }
  if (tag === "code") {
    return `<text:span text:style-name="Source_20_Text">${styledChildren}</text:span>`;
  }
  if (tag === "figcaption") {
    return opts.inParagraph ? `<text:line-break/><text:span text:style-name="Italic">${styledChildren}</text:span>`
      : `<text:p text:style-name="FeuilletsCaption">${styledChildren}</text:p>`;
  }
  if (tag === "a") {
    const href = element.getAttribute("href") || "#";
    return `<text:a xlink:type="simple" xlink:href="${escapeXml(href)}">${styledChildren}</text:a>`;
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = tag.slice(1);
    const styleName = registerParagraphStyle(opts, `Heading_20_${level}`, {}, manualBreak, keepWithNext);
    return `<text:h text:style-name="${styleName}" text:outline-level="${level}">${styledChildren}</text:h>`;
  }
  if (tag === "figure") {
    const imgProps = imageLayoutPropertiesOf(element);
    const imgParent = imgProps.alignment === "left" ? "FeuilletsImageLeft" : imgProps.alignment === "right" ? "FeuilletsImageRight" : "FeuilletsImage";
    const imgEl = element.querySelector("img");
    const capEl = element.querySelector("figcaption");
    const imgStyle = registerParagraphStyle(opts, imgParent, {}, manualBreak, Boolean(capEl) || keepWithNext);
    const imgXml = imgEl ? `<text:p text:style-name="${imgStyle}">${domToOdtContent(imgEl, { ...opts, inParagraph: true, pendingBreak: false, pendingKeepWithNext: false })}</text:p>` : "";
    const capStyle = capEl ? registerParagraphStyle(opts, "FeuilletsCaption", imgProps.alignment ? { alignment: imgProps.alignment } : {}, false, keepWithNext) : "";
    const capXml = capEl ? `<text:p text:style-name="${capStyle}">${Array.from(capEl.childNodes).map((n) => domToOdtContent(n, { ...opts, inParagraph: true, pendingBreak: false, pendingKeepWithNext: false })).join("")}</text:p>` : "";
    return imgXml + capXml;
  }
  if (tag === "p") {
    const hasImg = Boolean(element.querySelector("img"));
    const imgProps = hasImg ? imageLayoutPropertiesOf(element) : {};
    const imgParent = imgProps.alignment === "left" ? "FeuilletsImageLeft" : imgProps.alignment === "right" ? "FeuilletsImageRight" : "FeuilletsImage";
    const parent = opts.cellStyle || opts.frontStyle || (hasImg ? imgParent : "Standard");
    const properties = paragraphLayoutPropertiesOf(element);
    const styleName = registerParagraphStyle(opts, parent, properties, manualBreak, keepWithNext);
    return `<text:p text:style-name="${styleName}">${styledChildren}</text:p>`;
  }
  if (tag === "blockquote") {
    const styleName = registerParagraphStyle(opts, opts.frontStyle || "Quotations", {}, manualBreak, keepWithNext);
    return `<text:p text:style-name="${styleName}">${styledChildren}</text:p>`;
  }
  if (tag === "hr") {
    const styleName = registerParagraphStyle(opts, "Horizontal_20_Line", {}, manualBreak, keepWithNext);
    return `<text:p text:style-name="${styleName}">${escapeXml(opts.sceneDivider || "* * *")}</text:p>`;
  }

  return styledChildren + (opts.bibliographyAlignment && element.classList?.contains("feuillets-csl-left-margin") ? "<text:tab/>" : "");
}

/** Export ODT (OpenDocument Text pour LibreOffice / OpenOffice) natif sans conversion intermédiaire. */
export async function exportOdt(app: App, settings: FeuilletsSettings, { markdown, title, author, sourcePath, segments, contentVariant, separator = "\n\n", citationSettings, cslHost, projectRoot, template: explicitTemplate }: ExportInput): Promise<Uint8Array> {
  const template = explicitTemplate ?? await resolveExportTemplateV2(app, settings, settings.exportTemplate);
  const afterVariant = citationSettings && citationSettings.style !== "off"
    ? async (container: HTMLElement) => {
        if (citationSettings.style === "csl") {
          if (cslHost && projectRoot) {
            const staticSources: StaticCslSource[] = segments && segments.length
              ? segments.filter((s) => s.path).map((s) => ({
                  path: s.path!,
                  text: s.text,
                  renderText: s.renderText,
                }))
              : [{ path: sourcePath, text: markdown, renderText: markdown }];
            await applyNativeCslToStaticRender({
              app,
              settings,
              host: cslHost,
              projectRoot,
              container,
              sources: staticSources,
              documentId: createStaticDocumentId("export-static:odt", projectRoot.path),
            });
          }
        } else if (citationSettings.bibliographyPath) {
          await applyPandocCitationPreview(app, container, citationSettings.style, citationSettings.bibliographyPath);
        }
      }
    : undefined;
  const { containerEl, footnotes, images, missingResources } = await renderManuscriptHtmlWithFrontPages(app, markdown, segments, sourcePath, contentVariant ?? null, undefined, afterVariant, separator);

  const fontName = primaryFontName(template.body.fontFamily);
  const { body, page, headings } = template;
  const dimensions = pageSize(page.size, page.orientation);
  const columns = Math.max(1, page.columns?.count ?? 1);
  const contentWidthCm = Math.max(1, (parseFloat(dimensions.width) - page.marginsCm.left - page.marginsCm.right
    - (columns - 1) * (page.columns?.gutterPt ?? 0) * 2.54 / 72) / columns);
  const contentHeightCm = Math.max(1, parseFloat(dimensions.height) - page.marginsCm.top - page.marginsCm.bottom - 1);
  const odtImages = new Map<Element, OdtImage>();
  const imageSources = new Map<string, OdtImage>();
  for (const [element, image] of images) {
    const mime = IMAGE_MIME_BY_EXTENSION[image.ext];
    if (!mime || mime === "image/webp") continue;
    let widthPct: number | undefined;
    let ancestor: Element | null = element.parentElement;
    while (ancestor && widthPct === undefined) {
      widthPct = imageLayoutPropertiesOf(ancestor).widthPct;
      if (ancestor.tagName === "P" || ancestor.tagName === "FIGURE") break;
      ancestor = ancestor.parentElement;
    }
    const width = widthPct !== undefined ? contentWidthCm * (widthPct / 100) : image.width * 2.54 / 96;
    const height = widthPct !== undefined ? width * (image.height / Math.max(1, image.width)) : image.height * 2.54 / 96;
    const scale = Math.min(1, contentWidthCm / width, contentHeightCm / height);
    const resource: OdtImage = { path: `Pictures/image${odtImages.size + 1}.${image.ext}`, bytes: image.bytes, mime,
      widthCm: Number((width * scale).toFixed(4)), heightCm: Number((height * scale).toFixed(4)) };
    odtImages.set(element, resource);
    imageSources.set(element.getAttribute("src") ?? "", resource);
  }
  const bodyAlign = body.align;
  const indentRule = `fo:text-indent="${body.firstLineIndentPt}pt"`;
  const paragraphSpacingRule = `fo:margin-top="${body.paragraphSpacingBeforePt}pt" fo:margin-bottom="${body.paragraphSpacingAfterPt}pt"`;
  const quote = template.blockquote || {};
  const blockquoteItalic = quote.italic !== false;
  const blockquoteColor = quote.colorHex || "#000000";
  const blockquoteFont = quote.fontFamily ? primaryFontName(quote.fontFamily) : undefined;
  const blockquoteParagraphRules = [
    `fo:margin-left="${quote.marginLeftPt != null ? `${quote.marginLeftPt}pt` : "1cm"}"`,
    `fo:margin-right="${quote.marginRightPt != null ? `${quote.marginRightPt}pt` : "1cm"}"`,
    quote.firstLineIndentPt != null ? `fo:text-indent="${quote.firstLineIndentPt}pt"` : "",
    quote.lineHeight != null ? `fo:line-height="${Math.round(quote.lineHeight * 100)}%"` : "",
    quote.align ? `fo:text-align="${quote.align}"` : "",
    quote.marginTopPt != null ? `fo:margin-top="${quote.marginTopPt}pt"` : "",
    quote.marginBottomPt != null ? `fo:margin-bottom="${quote.marginBottomPt}pt"` : "",
  ].filter(Boolean).join(" ");
  const blockquoteTextRules = [
    `fo:font-style="${blockquoteItalic ? "italic" : "normal"}"`,
    `fo:color="${blockquoteColor}"`,
    blockquoteFont ? `fo:font-family="${blockquoteFont}"` : "",
    quote.fontSizePt != null ? `fo:font-size="${quote.fontSizePt}pt"` : "",
  ].filter(Boolean).join(" ");

  const bibliographyStyles = new Map<string, BibliographyLayout>();
  const paragraphStyles = new Map<string, OdtParagraphLayoutStyle>();
  const answerStyles = new Map<string, { ruled: boolean; heightPt: number }>();
  const frameStyles = new Map<string, { borderHex: string; fillHex?: string }>();
  const sceneDividerOpts: OdtOptions = { sceneDivider: template.sceneDivider, bibliographyStyles, paragraphStyles, answerStyles, frameStyles,
    semanticRoleFrames: template.semanticRoleFrames,
    monochromeFrames: isSemanticFrameMonochrome(template),
    bodyFontSizePt: body.fontSizePt, bodyLineHeight: body.lineHeight,
    footnotes: new Map(footnotes.map((note) => [note.id, note])), emittedFootnotes: new Map(),
    images: odtImages, imageSources, unavailableImages: new Map(), tables: new Map() };
  const bodyXml =
    Array.from(containerEl.childNodes).map((node) => domToOdtContent(node, sceneDividerOpts)).join("\n");
  const unavailable = [...(sceneDividerOpts.unavailableImages ?? [])].filter(([source]) => !missingResources.includes(source)).map(([, label]) => label);
  if (unavailable.length) new Notice(t("export.odt.unavailableImages", { list: unavailable.slice(0, 5).join(", ") }));
  /* Pas de page de titre générique si l'autrice a déjà composé sa propre
     page Front de type "titre" — voir même choix dans export-docx.js. */
  const hasAuthoredTitlePage = !!(segments && segments.some((s) => s.frontType === "titre"));

  const bandText = (value: string): string => value
    .replace(/\{title\}/gi, title)
    .replace(/\{author\}/gi, author);
  const headerParts = [template.header?.left ?? "{title}", template.header?.center ?? "", template.header?.right ?? "{author}"]
    .map(bandText);
  const footerParts = [template.footer?.left ?? "", template.footer?.center ?? "", template.footer?.right ?? "Page {page} sur {pages}"]
    .map(bandText);
  const odtBand = (parts: string[]): string => parts.map((part) => escapeXml(part)).join("<text:tab/>")
    .replace(/\{page\}/gi, '<text:page-number/>')
    .replace(/\{pages\}/gi, '<text:page-count/>')
    .replace(/\{part\}/gi, '<text:chapter text:display="name"/>')
    .replace(/\{chapter\}/gi, '<text:chapter text:display="name"/>');

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
  ${[...odtImages.values()].map((image) => `<manifest:file-entry manifest:full-path="${escapeXml(image.path)}" manifest:media-type="${image.mime}"/>`).join("\n")}
</manifest:manifest>`;

  const metaXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2">
  <office:meta>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>${escapeXml(author)}</dc:creator>
  </office:meta>
</office:document-meta>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.2">
  <office:styles>
    ${paragraphStyles.size ? '<style:style style:name="Standard" style:family="paragraph"/>' : ""}
    <style:default-style style:family="paragraph">
      <style:paragraph-properties fo:line-height="${Math.round(body.lineHeight * 100)}%" ${indentRule} ${paragraphSpacingRule} fo:text-align="${bodyAlign}"/>
      <style:text-properties fo:font-name="${fontName}" fo:font-size="${body.fontSizePt}pt" fo:color="#000000"/>
    </style:default-style>
  </office:styles>
  <office:automatic-styles>
    <style:page-layout style:name="pm1">
      <style:page-layout-properties fo:page-width="${pageSize(page.size, page.orientation).width}" fo:page-height="${pageSize(page.size, page.orientation).height}" fo:margin-top="${page.marginsCm.top}cm" fo:margin-bottom="${page.marginsCm.bottom}cm" fo:margin-left="${page.marginsCm.left}cm" fo:margin-right="${page.marginsCm.right}cm">
        ${page.columns ? `<style:columns fo:column-count="${page.columns.count}" fo:column-gap="${page.columns.gutterPt}pt"/>` : ""}
      </style:page-layout-properties>
    </style:page-layout>
  </office:automatic-styles>
  <office:master-styles>
    <style:master-page style:name="Standard" style:page-layout-name="pm1">
      ${template.header?.enabled === false ? "" : `<style:header>
        <text:p text:style-name="Header">${odtBand(headerParts)}</text:p>
      </style:header>`}
      ${template.footer?.enabled === false ? "" : `<style:footer>
        <text:p text:style-name="Footer">${odtBand(footerParts)}</text:p>
      </style:footer>`}
    </style:master-page>
  </office:master-styles>
</office:document-styles>`;

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.2">
  <office:font-face-decls>
    <style:font-face style:name="${fontName}" svg:font-family="'${fontName}'"/>
  </office:font-face-decls>
  <office:automatic-styles>
    <style:style style:name="FeuilletsTable" style:family="table"><style:table-properties style:width="${contentWidthCm}cm" table:align="left"/></style:style>
    <style:style style:name="FeuilletsTableBreak" style:family="table"><style:table-properties style:width="${contentWidthCm}cm" table:align="left" fo:break-before="page"/></style:style>
    <style:style style:name="FeuilletsTableColumn" style:family="table-column"><style:table-column-properties style:rel-column-width="1*"/></style:style>
    <style:style style:name="FeuilletsTableCell" style:family="table-cell"><style:table-cell-properties fo:padding="0.08cm" fo:border="0.5pt solid #b0b0b0"/></style:style>
    ${[...frameStyles].map(([name, spec]) => `<style:style style:name="${escapeXml(name)}" style:family="table-cell"><style:table-cell-properties fo:padding="0.25cm" fo:border="0.75pt solid ${escapeXml(spec.borderHex)}"${spec.fillHex ? ` fo:background-color="${escapeXml(spec.fillHex)}"` : ""}/></style:style>`).join("\n")}
    ${["Cell", "Header"].flatMap((kind) => ["Left", "Center", "Right"].map((align) => `<style:style style:name="FeuilletsTable${kind}${align}" style:family="paragraph"><style:paragraph-properties fo:text-align="${align.toLowerCase()}" fo:text-indent="0cm" fo:margin-top="0cm" fo:margin-bottom="0cm"/>${kind === "Header" ? '<style:text-properties fo:font-weight="bold"/>' : ""}</style:style>`)).join("\n")}
    <style:style style:name="FeuilletsImage" style:family="paragraph"><style:paragraph-properties fo:text-align="center" fo:text-indent="0cm" fo:keep-with-next="always"/></style:style>
    <style:style style:name="FeuilletsImageLeft" style:family="paragraph"><style:paragraph-properties fo:text-align="left" fo:text-indent="0cm" fo:keep-with-next="always"/></style:style>
    <style:style style:name="FeuilletsImageRight" style:family="paragraph"><style:paragraph-properties fo:text-align="right" fo:text-indent="0cm" fo:keep-with-next="always"/></style:style>
    <style:style style:name="FeuilletsCaption" style:family="paragraph"><style:paragraph-properties fo:text-align="center" fo:text-indent="0cm"/><style:text-properties fo:font-style="italic"/></style:style>
    ${[...bibliographyStyles].map(([name, layout]) => cslBibliographyStyleXml(name, layout, body.fontSizePt)).join("\n")}
    ${[...answerStyles].map(([name, spec]) => answerParagraphStyleXml(name, spec)).join("\n")}
    <style:style style:name="Bold" style:family="text">
      <style:text-properties fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Italic" style:family="text">
      <style:text-properties fo:font-style="italic"/>
    </style:style>
    <style:style style:name="Oblique" style:family="text">
      <style:text-properties fo:font-style="oblique"/>
    </style:style>
    <style:style style:name="Light" style:family="text">
      <style:text-properties fo:font-weight="300"/>
    </style:style>
    <style:style style:name="Underline" style:family="text">
      <style:text-properties style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"/>
    </style:style>
    <style:style style:name="SmallCaps" style:family="text">
      <style:text-properties fo:font-variant="small-caps"/>
    </style:style>
    <style:style style:name="Superscript" style:family="text">
      <style:text-properties style:text-position="super 58%"/>
    </style:style>
    <style:style style:name="Subscript" style:family="text">
      <style:text-properties style:text-position="sub 58%"/>
    </style:style>
    <style:style style:name="Title" style:family="paragraph">
      <style:paragraph-properties fo:text-align="center" fo:margin-bottom="1cm"/>
      <style:text-properties fo:font-size="${Math.round(body.fontSizePt * 2)}pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Subtitle" style:family="paragraph">
      <style:paragraph-properties fo:text-align="center" fo:margin-bottom="2cm"/>
      <style:text-properties fo:font-size="${Math.round(body.fontSizePt * 1.2)}pt" fo:font-style="italic"/>
    </style:style>
    <!-- Titres V2 (h1 à h6) : taille, graisse, italique, alignement,
         marges et saut de page. -->
    ${headingStyleXml("Heading_20_1", headings.h1, 20)}
    ${headingStyleXml("Heading_20_2", headings.h2, 16)}
    ${headingStyleXml("Heading_20_3", headings.h3, 13)}
    ${headingStyleXml("Heading_20_4", headings.h4, 12)}
    ${headingStyleXml("Heading_20_5", headings.h5, 11)}
    ${headingStyleXml("Heading_20_6", headings.h6, 10)}
    <style:style style:name="Quotations" style:family="paragraph">
      <style:paragraph-properties ${blockquoteParagraphRules}/>
      <style:text-properties ${blockquoteTextRules}/>
    </style:style>
    <style:style style:name="Horizontal_20_Line" style:family="paragraph">
      <style:paragraph-properties fo:text-align="center" fo:margin-top="0.5cm" fo:margin-bottom="0.5cm"/>
    </style:style>
    <!-- Pages Front (titre/dédicace/épigraphe, voir export-render.js) :
         FrontPageFirst porte le saut de page (fo:break-before), FrontPage
         (les blocs suivants du même feuillet) reste centré sans resauter
         de page. -->
    <style:style style:name="FrontPageFirst" style:family="paragraph">
      <style:paragraph-properties fo:text-align="center" fo:break-before="page" fo:margin-top="4cm"/>
    </style:style>
    <style:style style:name="FrontPage" style:family="paragraph">
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>
    ${[...paragraphStyles].map(([name, style]) => paragraphLayoutStyleXml(name, style)).join("\n")}
  </office:automatic-styles>
  <office:body>
    <office:text>
      ${shouldGenerateGenericTitlePage(template.profile, hasAuthoredTitlePage) ? `<text:p text:style-name="Title">${escapeXml(title)}</text:p>\n${author ? `<text:p text:style-name="Subtitle">${escapeXml(author)}</text:p>` : ""}` : ""}
      ${bodyXml}
    </office:text>
  </office:body>
</office:document-content>`;

  const zip = new JSZip();
  zip.file("mimetype", "application/vnd.oasis.opendocument.text", { compression: "STORE" });
  zip.file("META-INF/manifest.xml", manifestXml);
  zip.file("meta.xml", metaXml);
  zip.file("styles.xml", stylesXml);
  zip.file("content.xml", contentXml);
  for (const image of odtImages.values()) zip.file(image.path, image.bytes);

  return await zip.generateAsync({ type: "uint8array" });
}
