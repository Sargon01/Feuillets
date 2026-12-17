import { Notice, Platform, type App, type TFolder } from "obsidian";
import { t, getLocale } from "../i18n/index.js";
import { composeDocumentMedia, renderManuscriptHtmlWithFrontPages, FRONT_PAGE_CSS, type ExportRenderSegment } from "./export-render.js";
import { applyPandocCitationPreview, type ExportCitationSettings } from "./pandoc-citation-preview.js";
import type { CslCitationHost } from "./csl-citation-host.js";
import {
  applyNativeCslToStaticRender,
  createStaticDocumentId,
  CITATION_RENDER_CSS,
  type StaticCslSource,
} from "./pandoc-citation-static-csl.js";
import { DOCUMENT_LAYOUT_EXPORT_CSS } from "./document-layout.js";
import { templateToCss, titleRoleCss } from "../utils/export-templates.js";
import { legacyFieldsFromV2, resolveExportTemplate } from "./export-templates-custom.js";
import { DROP_CAP_EXCLUDED_CLASS } from "./export-drop-caps.js";
import { paginateDom, paginateDomCooperatively, type CooperativePaginationOptions, type PaginationGeometry, type PaginationPage, type PaginationReservedBottomAreaProvider } from "./pagination-engine.js";
import { resolvePageGeometry, type PageGeometry } from "./page-geometry.js";
import { resolveCoverImage, type CoverImage } from "./full-page-cover.js";
import { shouldGenerateGenericTitlePage } from "./export-template-v2.js";
import { PRESENTATION_MEDIA_TIMEOUT_MS } from "../utils/presentation-media.js";
import type { ContentVariant } from "./content-variants.js";
import { populatePaginationFootnoteNodes, markRepeatedPaginationFootnoteReferences, cloneBodyNodesWithoutRepeatedPaginationFootnoteReferences, clearRepeatedPaginationFootnoteReferenceMarks, normalizePaginationFootnoteReferenceMarkers, paginationFootnoteDisplayMarker, type PaginationFootnoteDefinition, type PaginationFootnoteCall } from "./pagination-footnotes.js";

type PdfFootnote = PaginationFootnoteDefinition;

type PdfExportSegment = ExportRenderSegment & { path?: string | null };

export const PACKET_HEADER_TOP_MM = 4.5;
export const PACKET_HEADER_MIN_MARGIN_MM = 14;
export const PACKET_HEADER_TYPE = "font:8pt/1.2 Georgia,serif;color:#555;text-align:center;overflow-wrap:anywhere";

export type PdfExportInput = {
  fullPageCover?: FullPageCover;
  packetHeader?: string;
  template?: ExportTemplateV2;
  markdown: string;
  title: string;
  author: string;
  sourcePath: string;
  segments?: PdfExportSegment[];
  contentVariant?: ContentVariant | null;
  separator?: string;
  citationSettings?: ExportCitationSettings;
  cslHost?: CslCitationHost | null;
  projectRoot?: TFolder;
};

type PaginationResult = {
  pagesHtml: string;
  totalPages: number;
  oversizedPages?: number[];
};

type PreparedManuscriptPagination = {
  elements: Element[];
  geometry: PaginationGeometry;
};

export type PdfOutputLayout = "single" | "two-up-successive" | "two-up-duplicate";

export function outputLayoutFor(
  settings: Pick<FeuilletsSettings, "pdfOutputLayout">,
  tpl?: Pick<ResolvedExportTemplate, "pdfOutputLayout">,
): PdfOutputLayout {
  const value = tpl?.pdfOutputLayout ?? settings.pdfOutputLayout;
  return value === "two-up-successive" || value === "two-up-duplicate" ? value : "single";
}

function logicalTemplateFor(tpl: ResolvedExportTemplate, settings: FeuilletsSettings): ResolvedExportTemplate {
  return outputLayoutFor(settings, tpl) === "single"
    ? tpl
    : { ...tpl, pageSize: "A5", pageOrientation: "portrait" };
}

function physicalPageGeometry(tpl: ResolvedExportTemplate, settings: FeuilletsSettings) {
  return outputLayoutFor(settings, tpl) === "single"
    ? resolvePageGeometry(tpl, settings)
    : resolvePageGeometry({ ...tpl, pageSize: "A4", pageOrientation: "landscape" }, settings);
}

export function logicalPageGeometryFor(
  tpl: ResolvedExportTemplate,
  settings: FeuilletsSettings,
  cover?: PaginationOptions["cover"],
): PageGeometry {
  const geometry = resolvePageGeometry(logicalTemplateFor(tpl, settings), settings);
  if (!cover || geometry.size.trim().toLowerCase() !== "letter") return geometry;
  // Full-bleed Letter uses the physical sheet for both measurement and
  // rendering. The legacy 216 mm landscape height overflows the print page.
  return geometry.orientation === "landscape"
    ? { ...geometry, widthMm: 279.4, heightMm: 215.9 }
    : { ...geometry, widthMm: 215.9, heightMm: 279.4 };
}

export function physicalPageGeometryFor(tpl: ResolvedExportTemplate, settings: FeuilletsSettings) {
  return physicalPageGeometry(tpl, settings);
}

export function imposePagesHtml(logicalPages: string[], mode: PdfOutputLayout, sheetHeader = ""): string[] {
  if (mode === "single") return logicalPages;
  const sheets: string[] = [];
  const panel = (html: string, side: "left" | "right") => {
    const panelPage = html
      .replace('class="pdf-page ', 'class="pdf-page feuillets-sheet-panel-page ')
      .replace(/page-break-after: always;/gu, "page-break-after: auto;")
      .replace(/break-after: page;/gu, "break-after: auto;");
    return `<div class="feuillets-sheet-panel feuillets-sheet-panel-${side}">${panelPage}</div>`;
  };
  const sheet = (left: string, right: string) => `<div class="feuillets-sheet feuillets-sheet-a4-landscape feuillets-sheet-two-up"${sheetHeader ? ' style="position:relative"' : ""}>${panel(left, "left")}${panel(right, "right")}${sheetHeader}</div>`;
  if (mode === "two-up-duplicate") {
    logicalPages.forEach((page) => sheets.push(sheet(page, page)));
    return sheets;
  }
  for (let index = 0; index < logicalPages.length; index += 2) sheets.push(sheet(logicalPages[index], logicalPages[index + 1] || ""));
  return sheets;
}

export type PaginationOptions = {
  cover?: Pick<CoverImage, "url" | "fit">;
  packetHeader?: string;
  /** Consumer-level override; Preview can opt out without changing templates. */
  hyphenationOverride?: boolean;
  /** Consumer-level page geometry; Preview uses the active template margins. */
  marginsOverrideCm?: Margins;
};

function coverPageHtml(cover: NonNullable<PaginationOptions["cover"]>, geometry: PageGeometry): string {
  const page = createDiv({ cls: "pdf-page page-odd feuillets-full-page-cover" });
  page.setCssStyles({
    width: `${geometry.widthMm}mm`, height: `${geometry.heightMm}mm`, padding: "0", boxSizing: "border-box",
    position: "relative", overflow: "hidden", background: "#ffffff", breakAfter: "page", pageBreakAfter: "always",
  });
  const image = page.createEl("img", { attr: { src: cover.url, alt: t("frontMatter.cover.image") } });
  image.setCssStyles({
    display: "block", position: "absolute", inset: "0", width: "100%", height: "100%",
    maxWidth: "none", maxHeight: "none", margin: "0", padding: "0", border: "0", borderRadius: "0",
    objectFit: cover.fit === "fit" ? "contain" : "cover", objectPosition: "center",
  });
  return page.outerHTML;
}

export function effectiveHyphenation(tpl: ResolvedExportTemplate, options: PaginationOptions = {}): boolean {
  return options.hyphenationOverride ?? !!tpl.hyphenation;
}

/** Politique de pagination : un niveau déclaré par le gabarit prévaut sur
 * les sauts H1/H2 historiques. */
export function headingPageBreakPolicy(tpl: ResolvedExportTemplate): NonNullable<PaginationGeometry["headingPageBreaks"]> {
  const policy: NonNullable<PaginationGeometry["headingPageBreaks"]> = {};
  for (const level of ["h1", "h2", "h3", "h4", "h5", "h6"] as const) {
    const style = tpl.headings?.[level];
    policy[level] = style === undefined ? (level === "h1" || level === "h2") : !!style.pageBreakBefore;
  }
  return policy;
}

type PdfPageNumberPosition = "left" | "center" | "right";

/** Zone de composition exacte de la page finale, sans arrondi intermédiaire. */
export function pageContentGeometry(
  pageWmm: number,
  pageHmm: number,
  mTopCm: number,
  mBottomCm: number,
  mLeftCm: number,
  mRightCm: number
): { widthPx: number; heightPx: number } {
  const mmToPx = 3.7795;
  const contentWidthMm = pageWmm - (mLeftCm + mRightCm) * 10;
  const contentHeightMm = pageHmm - (mTopCm + mBottomCm) * 10;
  return {
    widthPx: contentWidthMm * mmToPx,
    heightPx: contentHeightMm * mmToPx,
  };
}

function isPrintableIframe(iframe: HTMLIFrameElement): iframe is HTMLIFrameElement & { contentDocument: Document; contentWindow: Window } {
  return iframe.contentDocument !== null && iframe.contentWindow !== null;
}

/**
 * Create a footnote area element for measurement or rendering.
 * If positioned=true, adds absolute positioning for final rendering.
 * If positioned=false, creates a measuring version without positioning.
 */
function createPaginationFootnoteArea(
  footnoteNodes: readonly Element[],
  fontFamily: string,
  positioned: boolean
): HTMLElement | null {
  if (footnoteNodes.length === 0) return null;

  const area = createDiv({ cls: "pdf-page-footnotes" });
  area.setCssStyles({
    fontFamily,
    fontSize: "0.8em",
    lineHeight: "1.2",
    columnCount: "1",
    columnSpan: "all",
    ...(positioned ? { position: "absolute", left: "0", right: "0", bottom: "0" } : {}),
  });

  const separator = area.createDiv({ cls: "pdf-page-footnotes-separator" });
  separator.setCssStyles({
    width: "25%",
    borderTop: "0.5pt solid currentColor",
    marginBottom: "4pt",
  });

  const ol = area.createEl("ol");
  ol.setCssStyles({
    margin: "0",
    padding: "0",
    listStyle: "none",
  });
  footnoteNodes.forEach((node) => {
    ol.appendChild(node.cloneNode(true));
  });

  return area;
}

/**
 * Create a footnote list item with marker and content (Lot 3 structure).
 * Used both for measurement and final rendering.
 */
function createPaginationFootnoteNode(
  footnote: PdfFootnote,
  call: PaginationFootnoteCall
): Element {
  const li = createEl("li", { attr: { id: footnote.id } });
  li.setCssStyles({
    listStyle: "none",
    display: "grid",
    gridTemplateColumns: "auto 1fr",
    columnGap: "0.35em",
    alignItems: "start",
    margin: "0",
    padding: "0",
  });

  const markerSpan = li.createSpan({ cls: "pdf-page-footnote-marker" });
  markerSpan.setCssStyles({ fontVariantNumeric: "tabular-nums" });
  markerSpan.textContent = paginationFootnoteDisplayMarker(call.markerText);

  const contentDiv = li.createDiv({ cls: "pdf-page-footnote-content" });
  contentDiv.setCssStyles({ minWidth: "0" });
  const parsed = new DOMParser().parseFromString(footnote.html, "text/html");
  parsed.body.querySelectorAll("a.footnote-backref, .footnote-backref").forEach((a) => a.remove());
  while (parsed.body.firstChild) contentDiv.appendChild(parsed.body.firstChild);
  contentDiv.querySelectorAll("p").forEach((p) => {
    p.setCssStyles({ marginTop: "0", marginBottom: "0" });
  });

  return li;
}

/**
 * Create a provider for reserved bottom area based on footnotes.
 * Returns a callback that measures footnotes for the current page's body content,
 * or undefined if there are no footnotes.
 */
function createFootnoteReservedBottomAreaProvider(
  footnotes: readonly PdfFootnote[] | null | undefined,
  fontFamily: string
): PaginationReservedBottomAreaProvider | undefined {
  if (!footnotes || footnotes.length === 0) {
    return undefined;
  }

  return (bodyNodes: readonly Element[]): Element | null => {
    // Filter out repeated footnote references (only measurement, not final output)
    const filteredNodes = cloneBodyNodesWithoutRepeatedPaginationFootnoteReferences(
      Array.from(bodyNodes)
    );

    // Create temporary page with filtered nodes
    const tempPage: PaginationPage = {
      bodyNodes: filteredNodes,
      footnoteNodes: [],
    };

    // Populate footnotes for this page using the centralized helper
    populatePaginationFootnoteNodes(
      [tempPage],
      footnotes,
      createPaginationFootnoteNode
    );

    if (tempPage.footnoteNodes.length === 0) {
      return null;
    }

    return createPaginationFootnoteArea(tempPage.footnoteNodes, fontFamily, false);
  };
}

/**
 * Promote standalone `<p><figure>…</figure></p>` to `<figure>` in the cloned
 * pagination tree so HTML5 reparsing never splits `<p><figure>` into phantom
 * empty `<p></p>` siblings. Preserves source markers, classes, styles, and
 * leaves mixed text+figure `<p>` blocks untouched.
 */
export function normalizeStandaloneFiguresForPagination(elements: Element[]): Element[] {
  const unwrap = (el: Element): Element => {
    const tag = el.tagName.toLowerCase();
    if (tag === "p") {
      const meaningful = Array.from(el.childNodes ?? []).filter(
        (node) => node.nodeType !== 3 || (node.nodeValue ?? "").trim().length > 0
      );
      if (
        meaningful.length === 1 &&
        meaningful[0].nodeType === 1 &&
        (meaningful[0] as Element).tagName.toLowerCase() === "figure"
      ) {
        const figure = meaningful[0] as Element;
        for (const attr of Array.from(el.attributes ?? [])) {
          if (attr.name === "class") {
            const merged = `${figure.getAttribute("class") ?? ""} ${attr.value}`.trim();
            if (merged) figure.setAttribute("class", merged);
          } else if (attr.name === "style") {
            const existing = figure.getAttribute("style");
            figure.setAttribute("style", existing ? `${attr.value}; ${existing}` : attr.value);
          } else if (!figure.hasAttribute(attr.name)) {
            figure.setAttribute(attr.name, attr.value);
          }
        }
        return figure;
      }
    }
    if (tag === "ul" || tag === "ol" || tag === "li" || tag === "div") {
      for (const child of Array.from(el.children ?? [])) {
        const normalized = unwrap(child);
        if (normalized !== child && typeof child.replaceWith === "function") {
          child.replaceWith(normalized);
        }
      }
    }
    return el;
  };
  return elements.map(unwrap);
}

/** Préparation commune aux consommateurs synchrone et coopératif. */
function prepareManuscriptPagination(
  containerEl: HTMLElement,
  footnotes: PdfFootnote[] | null | undefined,
  settings: FeuilletsSettings,
  tpl: ResolvedExportTemplate,
  options: PaginationOptions,
  cooperative = false,
): PreparedManuscriptPagination {
  const logicalTpl = logicalTemplateFor(tpl, settings);
  const pageGeometry = logicalPageGeometryFor(tpl, settings, options.cover);
  const templateMargins = tpl.marginsCm;
  const configuredTop = options.marginsOverrideCm?.top ?? templateMargins?.top ?? settings.pdfMarginTop ?? 2.5;
  const mTop = options.packetHeader ? Math.max(configuredTop, PACKET_HEADER_MIN_MARGIN_MM / 10) : configuredTop;
  const mBottom = options.marginsOverrideCm?.bottom ?? templateMargins?.bottom ?? settings.pdfMarginBottom ?? 2.5;
  const mLeft = options.marginsOverrideCm?.left ?? templateMargins?.left ?? settings.pdfMarginLeft ?? 2.5;
  const mRight = options.marginsOverrideCm?.right ?? templateMargins?.right ?? settings.pdfMarginRight ?? 2.5;
  const contentGeometry = pageContentGeometry(pageGeometry.widthMm, pageGeometry.heightMm, mTop, mBottom, mLeft, mRight);
  const columnCount = Math.max(1, Math.round(tpl.columns?.count ?? 1));
  const columnGapPt = Math.max(0, tpl.columns?.gutterPt ?? 0);
  const elements = normalizeStandaloneFiguresForPagination(
    Array.from(containerEl.children)
      .map((el) => el.cloneNode(true))
      .filter((node): node is Element => "tagName" in node && "classList" in node)
  );

  // Normalize display markers in footnote references (Finition typographique)
  if (footnotes && footnotes.length > 0) {
    normalizePaginationFootnoteReferenceMarkers(elements);
    // Mark repeated footnote references for measurement filtering (Lot 5)
    markRepeatedPaginationFootnoteReferences(elements);
  }

  return {
    elements,
    geometry: {
      widthPx: contentGeometry.widthPx,
      heightPx: contentGeometry.heightPx,
      fontFamily: logicalTpl.fontFamily,
      fontSizePt: logicalTpl.fontSizePt,
      lineHeight: logicalTpl.lineHeight,
      textAlign: logicalTpl.align,
      hyphens: effectiveHyphenation(logicalTpl, options),
      columnCount,
      columnGapPt,
      dropCap: logicalTpl.dropCap,
      headingPageBreaks: headingPageBreakPolicy(logicalTpl),
      // Keep historical cooperative measurement for templates without caps.
      css: templateToCss(logicalTpl) + FRONT_PAGE_CSS + DOCUMENT_LAYOUT_EXPORT_CSS + "\n" + titleRoleCss(logicalTpl)
        + (!cooperative || logicalTpl.dropCap?.enabled ? "\n" + CITATION_RENDER_CSS : ""),
      reservedBottomAreaProvider: createFootnoteReservedBottomAreaProvider(footnotes, logicalTpl.fontFamily),
    },
  };
}

function packetPageHeader(value: string, sideMarginCm: number): string {
  const text = value.replace(/[&<>]/gu, character => `&#${character.charCodeAt(0)};`);
  return `<div class="feuillets-packet-page-header" style="position:absolute;top:${PACKET_HEADER_TOP_MM}mm;left:${sideMarginCm}cm;right:${sideMarginCm}cm;${PACKET_HEADER_TYPE}">${text}</div>`;
}

/** Pagine le contenu HTML en boîtes de pages réelles (.pdf-page) pour l'impression PDF et l'aperçu WYSIWYG.
 * Gère les en-têtes et pieds de page différenciés (paires/impaires), les sauts de page sur titres (H1/H2),
 * la position des numéros de page (droite, centré, gauche) et la couleur adoucie des en-têtes (#aaaaaa). */
export function paginateManuscript(
  containerEl: HTMLElement,
  footnotes: PdfFootnote[] | null | undefined,
  settings: FeuilletsSettings,
  tpl: ResolvedExportTemplate,
  title = "",
  author = "",
  options: PaginationOptions = {},
  rawPagesOverride?: PaginationPage[]
): PaginationResult {
  /* §24-§26 : la géométrie vient du HELPER UNIQUE (services/page-geometry.ts)
     — gabarit résolu d'abord, anciens réglages PDF en repli. Rien d'autre ne
     change ici : le découpage en pages, les veuves/orphelines, la césure et le
     calcul des blocs (pagination-engine.ts) restent strictement intacts, seule
     l'ENTRÉE géométrique est corrigée. */
  const geometry = logicalPageGeometryFor(tpl, settings, options.cover);
  const pageWmm = geometry.widthMm;
  const pageHmm = geometry.heightMm;

  /* Marges : l'override explicite de l'appelant d'abord (Preview), puis celles
     du gabarit résolu — un gabarit V2 les exprime toujours —, puis les anciens
     réglages. Preview et export PDF reçoivent ainsi la MÊME géométrie sans que
     l'un des deux ait à la recalculer. */
  const templateMargins = tpl.marginsCm;
  const configuredTop = options.marginsOverrideCm?.top ?? templateMargins?.top ?? settings.pdfMarginTop ?? 2.5;
  const mTop = options.packetHeader ? Math.max(configuredTop, PACKET_HEADER_MIN_MARGIN_MM / 10) : configuredTop;
  const mBottom = options.marginsOverrideCm?.bottom ?? templateMargins?.bottom ?? settings.pdfMarginBottom ?? 2.5;
  const mLeft = options.marginsOverrideCm?.left ?? templateMargins?.left ?? settings.pdfMarginLeft ?? 2.5;
  const mRight = options.marginsOverrideCm?.right ?? templateMargins?.right ?? settings.pdfMarginRight ?? 2.5;
  const outputLayout = outputLayoutFor(settings, tpl);
  const packetHeader = options.packetHeader ? packetPageHeader(options.packetHeader, Math.max(mLeft, mRight)) : "";

  const mirror = tpl.mirrorMargins ?? !!settings.pdfMirrorMargins;
  const diffHeaders = tpl.header?.differentOddEven ?? !!settings.pdfDiffHeaders;
  const hideFirst = tpl.firstPage?.hideHeader ?? settings.pdfHideFirstPageHeader ?? true;
  const pageNumPos: PdfPageNumberPosition = tpl.firstPage?.pageNumberPosition ?? settings.pdfPageNumberPosition ?? "right";

  const columnCount = Math.max(1, Math.round(tpl.columns?.count ?? 1));
  const columnGapPt = Math.max(0, tpl.columns?.gutterPt ?? 0);

  const prepared = rawPagesOverride ? null : prepareManuscriptPagination(containerEl, footnotes, settings, tpl, options);
  const rawPages = prepared ? paginateDom(prepared.elements, prepared.geometry) : rawPagesOverride!;

  // Associate footnotes to pages (Lot 3: populate footnoteNodes with visible rendering)
  // Uses the centralized createPaginationFootnoteNode helper
  populatePaginationFootnoteNodes(rawPages, footnotes ?? [], createPaginationFootnoteNode);

  // Clean up internal repeat markers before final HTML serialization (Lot 5)
  if (footnotes && footnotes.length > 0) {
    for (const page of rawPages) {
      clearRepeatedPaginationFootnoteReferenceMarks(page.bodyNodes);
    }
  }

  /* Bandes en-tête/pied : même règle que la géométrie — le gabarit résolu
     prime quand il les exprime (c'est le cas d'un gabarit V2, jamais d'un
     gabarit intégré), sinon les anciens réglages, inchangés. */
  const headerLeft = tpl.header?.left ?? settings.pdfHeaderLeft ?? "{title}";
  const headerCenter = tpl.header?.center ?? settings.pdfHeaderCenter ?? "";
  const headerRight = tpl.header?.right ?? settings.pdfHeaderRight ?? "{author}";
  const footerLeft = tpl.footer?.left ?? settings.pdfFooterLeft ?? "";
  const footerCenter = tpl.footer?.center ?? settings.pdfFooterCenter ?? "";
  const footerRight = tpl.footer?.right ?? settings.pdfFooterRight ?? "Page {page} sur {pages}";
  const headersEnabled = tpl.header?.enabled ?? settings.pdfEnableHeaders !== false;
  const footersEnabled = tpl.footer?.enabled ?? settings.pdfEnableFooters !== false;
  const headerDistanceCm = tpl.header?.distanceCm ?? settings.pdfHeaderDistanceCm ?? 0.75;
  const headerBodyGapPt = tpl.header?.bodyGapPt ?? settings.pdfHeaderBodyGapPt ?? 3;
  const footerDistanceCm = tpl.footer?.distanceCm ?? settings.pdfFooterDistanceCm ?? 0.75;
  const footerBodyGapPt = tpl.footer?.bodyGapPt ?? settings.pdfFooterBodyGapPt ?? 3;

  const coverPageCount = options.cover ? 1 : 0;
  const totalPages = Math.max(1, rawPages.length + coverPageCount);
  const replaceBandVars = (value: string, pageNum: number, part: string, chapter: string): string => value
    .replace(/\{title\}/gi, title)
    .replace(/\{author\}/gi, author)
    .replace(/\{part\}/gi, part)
    .replace(/\{chapter\}/gi, chapter)
    .replace(/\{page\}/gi, String(pageNum))
    .replace(/\{pages\}/gi, String(totalPages));

  // Assemblage final des pages avec en-têtes/pieds et numérotation
  let currentPart = "";
  let currentChapter = "";
  const logicalPagesHtml = rawPages.map((page, idx) => {
    const nodes = page.bodyNodes;
    const pageNum = idx + 1 + coverPageCount;
    const isEven = pageNum % 2 === 0;
    const isFirst = idx === 0;

    const currentLeftM = mirror ? (isEven ? mRight : mLeft) : mLeft;
    const currentRightM = mirror ? (isEven ? mLeft : mRight) : mRight;
    for (const node of nodes) {
      const tag = node.tagName?.toLowerCase();
      if (tag === "h1") currentPart = node.textContent?.trim() || currentPart;
      if (tag === "h2") currentChapter = node.textContent?.trim() || currentChapter;
    }

    let hLeftText = replaceBandVars(headerLeft, pageNum, currentPart, currentChapter);
    const hCenterText = replaceBandVars(headerCenter, pageNum, currentPart, currentChapter);
    let hRightText = replaceBandVars(headerRight, pageNum, currentPart, currentChapter);

    let fLeftText = replaceBandVars(footerLeft, pageNum, currentPart, currentChapter);
    let fCenterText = replaceBandVars(footerCenter, pageNum, currentPart, currentChapter);
    let fRightText = replaceBandVars(footerRight, pageNum, currentPart, currentChapter);

    // Migration transparente : les anciens projets stockaient toujours le
    // modèle de numéro dans `pdfFooterRight` et sa position séparément.
    if (!footerCenter && !footerLeft && pageNumPos !== "right") {
      if (pageNumPos === "center") fCenterText = fRightText;
      else fLeftText = fRightText;
      fRightText = "";
    }

    if (diffHeaders && isEven) {
      // Inversion pour les pages paires (gauches)
      [hLeftText, hRightText] = [hRightText, hLeftText];
      if (pageNumPos === "right") {
        [fLeftText, fRightText] = [fRightText, fLeftText];
      } else if (pageNumPos === "left") {
        [fLeftText, fRightText] = [fRightText, fLeftText];
      }
    }

    const showHeader = headersEnabled && !(isFirst && hideFirst);
    const showFooter = footersEnabled && !(isFirst && hideFirst);
    const nodesHtml = nodes.map((n) => n.outerHTML).join("\n");
    const isFrontPage = nodes.some((node) => node.classList?.contains("feuillets-frontpage"));
    const columnsStyle = !isFrontPage && columnCount > 1
      ? ` column-count: ${columnCount}; column-gap: ${columnGapPt}pt; column-fill: auto;`
      : "";

    // Render footnotes at bottom if page has any
    const hasPageFootnotes = page.footnoteNodes.length > 0;
    const isMulticolumnWithFootnotes = hasPageFootnotes && columnCount > 1;

    // For multicolumn pages with footnotes: use normal-flow footer (positioned=false)
    // For all other cases: use positioned footer (positioned=true) — maintains Lot 3/4 behavior
    const footnotesArea = createPaginationFootnoteArea(
      page.footnoteNodes,
      tpl.fontFamily,
      !isMulticolumnWithFootnotes // positioned=true unless multicolumn with footnotes
    );
    const pageFootnotesHtml = footnotesArea?.outerHTML ?? "";

    // pdf-page-content layout depends on whether multicolumn with footnotes
    let contentStyle: string;
    if (isMulticolumnWithFootnotes) {
      // Multicolumn + footnotes: use flex layout with body wrapper
      contentStyle = `display: flex; flex-direction: column; height: 100%; overflow: hidden;`;
    } else {
      // All other cases: historical layout (position:relative if footnotes, else plain)
      contentStyle = hasPageFootnotes
        ? `position: relative; height: 100%; overflow: hidden;${columnsStyle}`
        : `height: 100%; overflow: hidden;${columnsStyle}`;
    }

    return `
      <div class="pdf-page ${isEven ? "page-even" : "page-odd"}" style="
        width: ${pageWmm}mm;
        height: ${pageHmm}mm;
        padding-top: ${mTop}cm;
        padding-bottom: ${mBottom}cm;
        padding-left: ${currentLeftM}cm;
        padding-right: ${currentRightM}cm;
        box-sizing: border-box;
        page-break-after: always;
        break-after: page;
        position: relative;
        background: #ffffff;
        color: #111111;
      ">
        ${
          packetHeader
            ? outputLayout === "single" ? packetHeader : ""
            : showHeader
            ? `
          <div class="pdf-page-header" style="
            position: absolute;
            top: ${headerDistanceCm}cm;
            left: ${currentLeftM}cm;
            right: ${currentRightM}cm;
            display: grid;
            grid-template-columns: 1fr auto 1fr;
            font-size: 8pt;
            color: #aaaaaa;
            border-bottom: 0.5pt solid #f0f0f0;
            padding-bottom: ${headerBodyGapPt}pt;
            font-family: ${tpl.fontFamily};
          ">
            <span style="text-align: left;">${hLeftText}</span>
            <span style="text-align: center;">${hCenterText}</span>
            <span style="text-align: right;">${hRightText}</span>
          </div>
        `
            : ""
        }
        <div class="pdf-page-content" style="${contentStyle}">
          ${
            isMulticolumnWithFootnotes
              ? `
          <div class="pdf-page-body-columns" style="
            flex: 1 1 auto;
            min-height: 0;
            column-count: ${columnCount};
            column-gap: ${columnGapPt}pt;
            column-fill: auto;
            overflow: hidden;
          ">
            ${nodesHtml}
          </div>
          ${pageFootnotesHtml}
        `
              : `
          ${nodesHtml}
          ${pageFootnotesHtml}
        `
          }
        </div>
        ${
          showFooter
            ? `
          <div class="pdf-page-footer" style="
            position: absolute;
            bottom: ${footerDistanceCm}cm;
            left: ${currentLeftM}cm;
            right: ${currentRightM}cm;
            display: grid;
            grid-template-columns: 1fr auto 1fr;
            align-items: center;
            font-size: 8pt;
            color: #aaaaaa;
            border-top: 0.5pt solid #f0f0f0;
            padding-top: ${footerBodyGapPt}pt;
            font-family: ${tpl.fontFamily};
          ">
            <div style="text-align: left;">${fLeftText}</div>
            <div style="text-align: center;">${fCenterText}</div>
            <div style="text-align: right;">${fRightText}</div>
          </div>
        `
            : ""
        }
      </div>
    `;
  });

  if (options.cover) logicalPagesHtml.unshift(coverPageHtml(options.cover, geometry));
  const pagesHtml = imposePagesHtml(logicalPagesHtml, outputLayout, packetHeader);
  const oversizedPages = rawPages
    .map((page, index) => (page.bodyNodes.some((node) => node.getAttribute("data-pagination-oversized") === "true") ? index + 1 : 0))
    .filter((pageNum) => pageNum > 0);
  if (oversizedPages.length > 0) {
    console.warn(`Feuillets pagination: ${oversizedPages.length} oversized block(s) exceed available page height on page(s) ${oversizedPages.join(", ")}`);
  }
  return { pagesHtml: pagesHtml.join("\n"), totalPages, ...(oversizedPages.length > 0 ? { oversizedPages } : {}) };
}

/** Preview seul : compose avec le même moteur puis réutilise l'assemblage final. */
export async function paginateManuscriptCooperatively(
  containerEl: HTMLElement,
  footnotes: PdfFootnote[] | null | undefined,
  settings: FeuilletsSettings,
  tpl: ResolvedExportTemplate,
  title = "",
  author = "",
  options: PaginationOptions = {},
  cooperativeOptions: CooperativePaginationOptions = {}
): Promise<PaginationResult | null> {
  const prepared = prepareManuscriptPagination(containerEl, footnotes, settings, tpl, options, true);
  const rawPages = await paginateDomCooperatively(prepared.elements, prepared.geometry, cooperativeOptions);
  if (!rawPages) return null;
  return paginateManuscript(containerEl, footnotes, settings, tpl, title, author, options, rawPages);
}

/** PDF via la boîte de dialogue d'impression du système */
export async function preparePdfPrintDocument(app: App, settings: FeuilletsSettings, {
  markdown, title, author, sourcePath, segments, contentVariant, separator = "\n\n",
  citationSettings, cslHost, projectRoot, template, packetHeader, fullPageCover,
}: PdfExportInput) {
  const tpl = template
    ? legacyFieldsFromV2(template, "editorialDocument", "")
    : await resolveExportTemplate(app, settings, settings.exportTemplate);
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
              documentId: createStaticDocumentId("export-static:pdf", projectRoot.path),
            });
          }
        } else if (citationSettings.bibliographyPath) {
          await applyPandocCitationPreview(app, container, citationSettings.style, citationSettings.bibliographyPath);
        }
      }
    : undefined;
  const { containerEl, footnotes, images } = await renderManuscriptHtmlWithFrontPages(app, markdown, segments, sourcePath, contentVariant ?? null, undefined, afterVariant, separator, tpl.dropCap?.enabled);
  composeDocumentMedia(containerEl, images, tpl.profile !== "document");

  /* Pas de page de titre générique si l'autrice a déjà composé sa propre
     page Front de type "titre" — voir même choix dans export-docx.js. */
  const hasAuthoredTitlePage = !!(segments && segments.some((s) => s.frontType === "titre"));
  if (shouldGenerateGenericTitlePage(tpl.profile, hasAuthoredTitlePage)) {
    // Titre et auteur au sommet du document — éléments du document principal
    // Obsidian, créés détachés puis repositionnés (prepend/after) dans
    // containerEl plutôt qu'ajoutés en fin d'arbre par createEl.
    const titleEl = createEl("h1", { text: title });
    if (tpl.dropCap?.enabled) titleEl.classList.add(DROP_CAP_EXCLUDED_CLASS);
    containerEl.prepend(titleEl);
    if (author) {
      const authorEl = createEl("p", { cls: "pdf-author-title", text: author });
      titleEl.after(authorEl);
    }
  }

  const cover = fullPageCover?.enabled ? await resolveCoverImage(app, fullPageCover) : undefined;
  if (fullPageCover?.enabled && !cover) new Notice(t("frontMatter.cover.unavailable", { path: fullPageCover.path }));
  const { pagesHtml, totalPages, oversizedPages } = paginateManuscript(containerEl, footnotes, settings, tpl, title, author, { packetHeader, cover });
  const css = templateToCss(tpl) + FRONT_PAGE_CSS + DOCUMENT_LAYOUT_EXPORT_CSS + "\n" + titleRoleCss(tpl) + "\n" + CITATION_RENDER_CSS;
  return { pagesHtml, totalPages, ...(oversizedPages?.length ? { oversizedPages } : {}), css, geometry: physicalPageGeometry(tpl, settings) };
}

const activePdfExports = new WeakMap<App, AbortController>();
const unloadedPdfHosts = new WeakSet<App>();

export function enablePdfExports(app: App): void {
  unloadedPdfHosts.delete(app);
}

export function disposePdfExports(app: App): void {
  unloadedPdfHosts.add(app);
  activePdfExports.get(app)?.abort();
  activePdfExports.delete(app);
}

/** Attend une condition du document avec un seul délai et libère ses ressources au déchargement. */
function waitForPdfPreparation(
  signal: AbortSignal,
  timeoutMs: number,
  subscribe: (finish: () => void) => () => void,
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      unsubscribe();
      resolve();
    };
    const unsubscribe = subscribe(finish);
    signal.addEventListener("abort", finish, { once: true });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

function waitForNoticePaint(signal: AbortSignal): Promise<void> {
  // Deux frames donnent à Obsidian le temps de peindre la Notice. Une
  // fenêtre cachée peut suspendre les frames.
  return waitForPdfPreparation(signal, 100, finish => {
    let frame = window.requestAnimationFrame(() => { frame = window.requestAnimationFrame(finish); });
    return () => window.cancelAnimationFrame(frame);
  });
}

function waitForPrintResources(doc: Document, signal: AbortSignal): Promise<void> {
  // Déclenche le layout pour que fonts.ready voie les polices utilisées par
  // les pages. Comme pour Présentation, la borne est commune à toutes les ressources.
  doc.body.getBoundingClientRect();
  return waitForPdfPreparation(signal, PRESENTATION_MEDIA_TIMEOUT_MS, finish => {
    const images = Array.from(doc.images, image => image.decode());
    let onReady: (() => void) | undefined = finish;
    void Promise.allSettled([doc.fonts.ready, ...images]).then(() => onReady?.());
    return () => { onReady = undefined; };
  });
}

function printFrame(frame: Window, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let started = false;
    let settled = false;
    let fallbackElapsed = false;
    let printReturned = false;
    let printEnded = false;
    let timer: number | undefined;
    const begin = () => { started = true; };
    const cleanup = () => {
      window.clearTimeout(timer);
      frame.removeEventListener("beforeprint", begin);
      frame.removeEventListener("afterprint", end);
      window.removeEventListener("pointerdown", resume, true);
      window.removeEventListener("keydown", resume, true);
      signal.removeEventListener("abort", finish);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const end = () => {
      printEnded = true;
      if (printReturned) finish();
    };
    const resume = (event: Event) => {
      if ((started || fallbackElapsed) && event.isTrusted && document.hasFocus()) finish();
    };
    frame.addEventListener("beforeprint", begin);
    frame.addEventListener("afterprint", end);
    signal.addEventListener("abort", finish, { once: true });
    try {
      frame.focus();
      frame.print();
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    printReturned = true;
    if (printEnded) finish();
    // Electron peut omettre les événements d'une iframe. En l'absence de
    // début observé, on vérifie après le délai historique que l'hôte a le
    // focus et que Chromium ne peut plus différer print() jusqu'au load.
    // Un cycle entamé sans afterprint reste protégé jusqu'à la reprise
    // effective de l'interaction avec la fenêtre Obsidian.
    if (settled) return;
    window.addEventListener("pointerdown", resume, true);
    window.addEventListener("keydown", resume, true);
    timer = window.setTimeout(() => {
      fallbackElapsed = true;
      if (!started && document.hasFocus() && frame.document.readyState === "complete") finish();
    }, 10000);
  });
}

export async function exportPdf(
  app: App,
  settings: FeuilletsSettings,
  input: PdfExportInput | (() => Promise<PdfExportInput | undefined>),
): Promise<void> {
  if (unloadedPdfHosts.has(app)) return;
  if (Platform.isMobile) {
    new Notice(t("export.pdf.mobileUnavailable"));
    return;
  }
  if (activePdfExports.has(app)) {
    new Notice(t("export.pdf.alreadyActive"));
    return;
  }
  const controller = new AbortController();
  const { signal } = controller;
  activePdfExports.set(app, controller);
  let notice: Notice | undefined;
  let iframe: HTMLIFrameElement | undefined;
  const clearNotice = () => {
    // Obsidian anime hide(). Retire aussi le texte avant que print()
    // puisse bloquer le rafraîchissement de la fenêtre.
    notice?.hide();
    notice?.setMessage("");
    notice = undefined;
  };
  signal.addEventListener("abort", clearNotice, { once: true });
  try {
    notice = new Notice(t("export.pdf.preparing"), 0);
    await waitForNoticePaint(signal);
    if (signal.aborted) return;
    const context = typeof input === "function" ? await input() : input;
    if (!context || signal.aborted) return;
    const prepared = await preparePdfPrintDocument(app, settings, context);
    if (signal.aborted) return;

    iframe = document.body.createEl("iframe", { cls: "feuillets-pdf-print-frame" });
    if (!isPrintableIframe(iframe)) throw new Error(t("export.pdf.windowPrepFailed"));
    const { contentDocument: doc, contentWindow: frame } = iframe;
    const html = buildPrintDocument(doc, settings, context.title, prepared);
    // Poser l'écouteur après open() et avant l'insertion/close() qui peut émettre load.
    const printIframe = iframe;
    const loaded = waitForPdfPreparation(signal, 300, finish => {
      printIframe.addEventListener("load", finish);
      return () => printIframe.removeEventListener("load", finish);
    });
    doc.replaceChildren(html);
    doc.close();
    await loaded;
    if (signal.aborted) return;
    await waitForPrintResources(doc, signal);
    if (signal.aborted) return;
    clearNotice();
    if (prepared.oversizedPages?.length) {
      new Notice(
        t("export.pdf.oversizedWarning", {
          count: String(prepared.oversizedPages.length),
          pages: prepared.oversizedPages.join(", "),
        }),
        10000,
      );
    }
    new Notice(t("export.pdf.printBoxHint"), 6000);
    await waitForNoticePaint(signal);
    if (signal.aborted) return;
    await printFrame(frame, signal);
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    controller.abort();
    iframe?.remove();
    if (activePdfExports.get(app) === controller) activePdfExports.delete(app);
  }
}

function buildPrintDocument(
  doc: Document,
  settings: FeuilletsSettings,
  title: string,
  { pagesHtml, css, geometry: { size: pageSize, orientation } }: Awaited<ReturnType<typeof preparePdfPrintDocument>>,
): HTMLElement {
  /* Construction explicite du document d'impression, sans document.write
     (obsolète, ré-analyse tout le document au fil de l'eau). iframe.contentDocument
     est un DOM détaché du document Obsidian — un realm JS séparé sans les
     prototypes patchés par Obsidian (pas de createEl/createDiv ici, ils
     créeraient des éléments du document principal, pas de ce realm). open()/
     close() encadrent la reconstruction et le chargement du document.

     doc.open() vide le document : il ne recrée PAS de squelette <html>/
     <head>/<body> (c'était le rôle du parseur HTML déclenché par
     document.write, qu'on ne fait plus). doc.documentElement/doc.head/
     doc.body valent donc réellement null juste après — d'où l'ancien crash
     (« Cannot read properties of null (reading 'setAttribute') »). Le
     squelette est donc reconstitué avec DOMParser, à partir d'une chaîne
     HTML statique et constante — jamais d'interpolation de title/css/
     pagesHtml dans cette chaîne — puis importé dans le realm de l'iframe via
     doc.importNode (transfert standard d'un nœud entre documents), avant
     d'être peuplé en travaillant directement sur les éléments importés. */
  doc.open();

  const skeleton = new DOMParser().parseFromString(
    "<html><head><meta charset=\"utf-8\"><title></title><style></style></head><body></body></html>",
    "text/html"
  );
  const htmlEl = doc.importNode(skeleton.documentElement, true);
  const headEl = htmlEl.querySelector("head");
  const bodyEl = htmlEl.querySelector("body");
  const titleTag = htmlEl.querySelector("title");
  const styleEl = htmlEl.querySelector("style");
  if (!headEl || !bodyEl || !titleTag || !styleEl) {
    throw new Error(t("export.pdf.htmlSkeletonIncomplete"));
  }

  htmlEl.setAttribute("lang", settings.epubLanguage || getLocale());
  titleTag.textContent = title;

  styleEl.textContent = `${css}
@page {
  size: ${pageSize}${orientation === "landscape" ? " landscape" : ""};
  margin: 0 !important;
}
@media print {
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
  }
  .pdf-page:not(.feuillets-sheet-panel-page) {
    page-break-after: always !important;
    break-after: page !important;
  }
}
/* Empêche une image trop haute de déborder de sa page imprimée — relatif à
   la hauteur du contenu (.pdf-page-content, déjà limité à 100% de la page
   par paginateManuscript), pas une hauteur fixe : reste correct quel que
   soit le format/l'orientation de page choisi. */
.pdf-page-content figure img, .pdf-page-content img {
  max-height: 100%;
  object-fit: contain;
}`;

  /* pagesHtml est du HTML déjà produit par paginateManuscript à partir du
     rendu Markdown natif d'Obsidian (MarkdownRenderer) — jamais de saisie
     brute non passée par ce pipeline. Même méthode que pour les notes de
     bas de page plus haut (voir DOMParser dans paginateManuscript) : analysé
     dans un document inerte (n'exécute ni script ni gestionnaire
     d'événement), puis ses nœuds sont déplacés dans le corps de la page
     d'impression — pas d'affectation à innerHTML sur un document vivant. */
  const parsedPages = new DOMParser().parseFromString(pagesHtml, "text/html");
  while (parsedPages.body.firstChild) {
    bodyEl.appendChild(parsedPages.body.firstChild);
  }

  // Une iframe hors écran ne déclenche pas le chargement différé par visibilité.
  bodyEl.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach(image => { image.loading = "eager"; });
  return htmlEl;
}
