import type { RenderedFootnote } from "./export-render.js";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  Footer,
  Header,
  PageNumber,
  BookmarkStart,
  BookmarkEnd,
  bookmarkUniqueNumericIdGen,
  SectionType,
  SimpleField,
  PageBreak,
  TableOfContents,
  VerticalAlignSection,
  LineRuleType,
} from "docx";
import type { App, TFolder } from "obsidian";
import { Notice } from "obsidian";
import type { IParagraphStyleOptions, ISectionOptions, IStylesOptions } from "docx";
import { composeDocumentMedia, renderManuscriptHtml } from "./export-render.js";
import { applyPandocCitationPreview, type ExportCitationSettings } from "./pandoc-citation-preview.js";
import type { CslCitationHost } from "./csl-citation-host.js";
import { CSL_BIBLIOGRAPHY_ANCHOR_ATTR } from "./csl-bibliography-anchor.js";
import { createScopedElement } from "./citation-render-nodes.js";
import {
  applyNativeCslToStaticRender,
  createStaticDocumentId,
  type StaticCslSource,
} from "./pandoc-citation-static-csl.js";

import { legacyFieldsFromV2, resolveExportTemplate, resolveExportTemplateV2 } from "./export-templates-custom.js";
import { normalizeV2Template, shouldGenerateGenericTitlePage } from "./export-template-v2.js";
import { resolveHeadingFontFamily } from "../utils/export-templates.js";
import { markedMarkdownFor, bookmarkMarkerInfoOf, bookmarkIdFor } from "../utils/docx-bookmarks.js";
import {
  FRONT_PAGE_LINE_SPACING,
  alignmentFor,
  wordLocale,
  titleRoleOf,
} from "./export-docx-style.js";
import { inlineChildren, blockToParagraphs, headingPageBreakBefore, measureWordBodyLineTwips, type DocxBlock } from "./docx-blocks.js";
import { resolvePageGeometry } from "./page-geometry.js";
import { docxFrontImageLayout, docxImageLayout, docxPageDimensions } from "./docx-page-layout.js";
import { docxCoverSection } from "./docx-cover.js";
import { resolveCoverImage, wordCoverMedia } from "./full-page-cover.js";
import { containsDocxMath, keepDocxMathAttribute, prepareDocxMath } from "./docx-math.js";
import { t } from "../i18n/index.js";
import { applyDocxListNumbers } from "./docx-list-numbering.js";
import { createDropCapSelector } from "./export-drop-caps.js";
import { generatedContentsDescriptor, type GeneratedContentsKind } from "./generated-contents.js";
import type { ContentVariant } from "./content-variants.js";

type ExportSegment = {
  path?: string | null;
  text: string;
  renderText?: string;
  frontType?: string;
  generatedType?: GeneratedContentsKind;
  dropCapExcluded?: boolean;
  sourceTitle?: string | null;
  sourceSubtitle?: string | null;
  startsWithGeneratedTitle?: boolean;
  structuralType?: "part";
};

const FOOTNOTE_BLOCK_TAGS = /^(?:BLOCKQUOTE|DIV|FIGURE|H[1-6]|HR|OL|P|PRE|TABLE|UL)$/;

/** Obsidian may place text, links and uncaptioned images directly in the
 * same note as figures. Keep the inline siblings in order around the blocks. */
function illustratedFootnoteBlocks(note: HTMLElement): Element[] {
  const blocks: Element[] = [];
  let paragraph: HTMLParagraphElement | undefined;
  for (const child of Array.from(note.childNodes)) {
    if (child.nodeType === 1 && FOOTNOTE_BLOCK_TAGS.test((child as Element).tagName)) {
      blocks.push(child as Element);
      paragraph = undefined;
    } else if (child.nodeType === 1 || (child.nodeType === 3 && (paragraph || child.textContent?.trim()))) {
      if (!paragraph) {
        paragraph = createScopedElement(note.ownerDocument, "p");
        blocks.push(paragraph);
      }
      paragraph.appendChild(child);
    }
  }
  return blocks;
}

const headingLevelForTag: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = { H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3, H4: HeadingLevel.HEADING_4, H5: HeadingLevel.HEADING_5, H6: HeadingLevel.HEADING_6 };
const normalized = (value: string) => value.trim().replace(/\s+/g, " ");
const firstFontFamily = (value?: string) => value?.split(",")[0]?.trim().replace(/^['"]|['"]$/g, "") || undefined;
const containsArabicScript = (value: string): boolean =>
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(value);
const DOCX_COMPLEX_SCRIPT_FONT = "Times New Roman";
type DocxFont = { ascii: string; hAnsi: string; eastAsia: string; cs: string };
const docxFont = (primaryFont: string): DocxFont => ({
  ascii: primaryFont,
  hAnsi: primaryFont,
  eastAsia: primaryFont,
  cs: DOCX_COMPLEX_SCRIPT_FONT,
});
export const FEUILLETS_CITATION_STYLE = "FeuilletsCitation";

/** Style Word stable appliqué aux paragraphes Markdown `>` exportés. */
export function citationParagraphStyle(template: Pick<ExportTemplateV2, "blockquote" | "profile">): IParagraphStyleOptions {
  const quote = template.blockquote || {};
  return {
    id: FEUILLETS_CITATION_STYLE,
    name: "Citation",
    basedOn: "Normal",
    next: "Normal",
    run: {
      font: firstFontFamily(quote.fontFamily),
      size: quote.fontSizePt != null ? `${quote.fontSizePt}pt` : undefined,
      italics: quote.italic,
      color: quote.colorHex?.replace(/^#/, ""),
    },
    paragraph: {
      alignment: quote.align ? alignmentFor({ align: quote.align }) : undefined,
      indent: {
        left: quote.marginLeftPt != null ? quote.marginLeftPt * 20 : undefined,
        right: quote.marginRightPt != null ? quote.marginRightPt * 20 : undefined,
        firstLine: (quote.firstLineIndentPt ?? (template.profile === "document" ? 18 : undefined)) != null
          ? (quote.firstLineIndentPt ?? 18) * 20
          : undefined,
      },
      spacing: quote.lineHeight != null
        ? { line: Math.round(quote.lineHeight * 240), lineRule: LineRuleType.AUTO }
        : undefined,
    },
  };
}

type ExportInput = {
  fullPageCover?: FullPageCover;
  template?: ExportTemplateV2;
  markdown: string;
  title: string;
  author: string;
  literalHeader?: string;
  sourcePath: string;
  segments?: ExportSegment[];
  contentVariant?: ContentVariant | null;
  separator?: string;
  citationSettings?: ExportCitationSettings;
  cslHost?: CslCitationHost | null;
  projectRoot?: TFolder;
};

type RenderedImage = {
  bytes?: Uint8Array;
  ext?: string;
  width?: number;
  height?: number;
  caption?: string;
};

type RenderedManuscript = {
  containerEl: HTMLElement;
  footnotes: RenderedFootnote[];
  images: Map<unknown, RenderedImage>;
};

type FrontOverride = {
  role?: string;
  style?: TitlePageStyle | null;
  isTitleLine?: boolean;
};

type HeadingDefaults = {
  heading1?: NonNullable<IStylesOptions["default"]>["heading1"];
  heading2?: NonNullable<IStylesOptions["default"]>["heading2"];
  heading3?: NonNullable<IStylesOptions["default"]>["heading3"];
  heading4?: NonNullable<IStylesOptions["default"]>["heading4"];
  heading5?: NonNullable<IStylesOptions["default"]>["heading5"];
  heading6?: NonNullable<IStylesOptions["default"]>["heading6"];
};
type HeaderGroup = { default: Header; first?: Header };
type FooterGroup = { default: Footer; first?: Footer };
type ExportDocxSettings = FeuilletsSettings & {
  exportTemplate: string;
  pdfHeaderLeft?: string | null;
  pdfHeaderCenter?: string | null;
  pdfHeaderRight?: string | null;
  pdfFooterLeft?: string | null;
  pdfFooterCenter?: string | null;
  pdfFooterRight?: string | null;
  pdfPageNumberPosition?: string | null;
  pdfHideFirstPageHeader?: boolean | null;
  epubLanguage?: string | null;
};

/* Le format des marqueurs de découpe et leur lecture vivent dans
   utils/docx-bookmarks.js, avec le calcul d'identifiant de signet qu'ils
   transportent — c'est le même contrat d'aller-retour, lu à l'autre bout par
   services/docx-review-import.js. */

/** Génère un fichier Word (.docx) avec gestion des en-têtes/pieds et numérotation des pages */
export async function exportDocx(app: App, settings: FeuilletsSettings, { markdown, title, author, literalHeader, sourcePath, segments, contentVariant, separator = "\n\n", citationSettings, cslHost, projectRoot, template: explicitTemplate, fullPageCover }: ExportInput): Promise<Buffer> {
  /* Ces champs sont fournis par DEFAULT_SETTINGS ; FeuilletsSettings les
     garde ouverts pendant la migration progressive pour les autres services. */
  const docxSettings = settings as ExportDocxSettings;
  const template = explicitTemplate
    ? normalizeV2Template(explicitTemplate)
    : await resolveExportTemplateV2(app, settings, docxSettings.exportTemplate);
  const resolvedLegacyTemplate = explicitTemplate
    ? legacyFieldsFromV2(template, "editorialDocument", "")
    : await resolveExportTemplate(app, settings, docxSettings.exportTemplate);
  const fontFamily = firstFontFamily(template.body.fontFamily) ?? "Times New Roman";
  const dropCap = template.body.dropCap;
  const selectDropCap = dropCap?.enabled ? createDropCapSelector(dropCap) : null;
  const dropCapFont = firstFontFamily(dropCap?.fontFamily) ?? fontFamily;
  let bodyLineTwips: number | undefined;
  const headingFontFor = (level: "h1" | "h2" | "h3" | "h4" | "h5" | "h6"): string =>
    firstFontFamily(resolveHeadingFontFamily(template.headings[level], resolvedLegacyTemplate.headingFontFamily, template.body.fontFamily)) ?? fontFamily;
  const headingLevelKey = (tag: string): "h1" | "h2" | "h3" | "h4" | "h5" | "h6" =>
    tag.toLowerCase() as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  // L'adaptateur ne sert qu'à blockToParagraphs, dont l'API legacy est
  // conservée pendant la migration. Toutes les valeurs viennent de V2.
  const tpl: ExportTemplate = {
    key: "v2", label: "V2",
    fontFamily: template.body.fontFamily,
    fontSizePt: template.body.fontSizePt,
    lineHeight: template.body.lineHeight,
    align: template.body.align,
    indent: template.body.firstLineIndentPt > 0,
    indentPt: template.body.firstLineIndentPt || undefined,
    paragraphSpacing: template.body.paragraphSpacingAfterPt > 0,
    paragraphSpacingPt: template.body.paragraphSpacingBeforePt || undefined,
    paragraphSpacingAfterPt: template.body.paragraphSpacingAfterPt || undefined,
    hyphenation: template.body.hyphenation,
    colorHex: template.body.colorHex,
    dropCap,
    profile: template.profile,
    headings: template.headings,
    blockquote: template.blockquote,
    sceneDivider: template.sceneDivider,
    titlePage: template.titlePage,
  };
  const cm = (value: number): `${number}cm` => `${value}cm`;
  const pageMargin = {
    top: cm(template.page.marginsCm.top), bottom: cm(template.page.marginsCm.bottom),
    left: cm(template.page.marginsCm.left), right: cm(template.page.marginsCm.right),
  };
  const page = docxPageDimensions(resolvePageGeometry(resolvedLegacyTemplate, docxSettings));
  const { left, right } = template.page.marginsCm;
  const columnCount = template.page.columns?.count ?? 1;
  const columnGapPt = template.page.columns?.gutterPt ?? 0;
  const openingWidthPt = (page.widthTwips / 20 - (left + right) * 72 / 2.54 - (columnCount - 1) * columnGapPt) / columnCount;
  const sheet = { widthTwips: page.widthTwips, heightTwips: page.heightTwips };
  const headerFooterLineTwips = Math.ceil(Math.max(9, template.body.fontSizePt) * 20 * template.body.lineHeight * 1.25);
  const frontImageLayout = docxFrontImageLayout(sheet, template.page.marginsCm,
    template.body.fontSizePt, template.body.lineHeight, headerFooterLineTwips);
  const bodyImageLayout = docxImageLayout(sheet, template.page.marginsCm, columnCount, columnGapPt,
    template.header?.enabled !== false ? headerFooterLineTwips : 0,
    template.footer?.enabled !== false ? headerFooterLineTwips : 0);
  // Les choix éditoriaux dédiés suivent le profil V2, y compris pour une
  // copie personnalisée de « Classique ».
  const isManuscriptTemplate = template.profile === "manuscript";
  const allSegments = segments ?? [];
  const renderSegments = allSegments.filter((segment) => segment.generatedType !== "summary" && segment.generatedType !== "toc");
  const renderMarkdown = segments && segments.length ? markedMarkdownFor(renderSegments.map((segment) => ({ ...segment, text: segment.renderText ?? segment.text })), separator) : markdown;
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
              documentId: createStaticDocumentId("export-static:docx", projectRoot.path),
            });
          }
        } else if (citationSettings.bibliographyPath) {
          await applyPandocCitationPreview(app, container, citationSettings.style, citationSettings.bibliographyPath);
        }
      }
    : undefined;
  const beforeVariant = (container: HTMLElement) => applyDocxListNumbers(container, renderMarkdown);
  const rendered = await renderManuscriptHtml(
    app, renderMarkdown, sourcePath, [], contentVariant ?? null, beforeVariant, afterVariant, keepDocxMathAttribute,
  );
  composeDocumentMedia(rendered.containerEl, rendered.images, true);
  const { containerEl, footnotes, images }: RenderedManuscript = rendered;
  const equations = await prepareDocxMath([containerEl, ...footnotes.map(note => note.contentElement)], t("export.docx.mathSourceMissing"));

  const footnoteIdByHref = new Map<string, number>();
  const footnoteMap: Record<string, { children: Paragraph[] }> = {};
  footnotes.forEach((f, i) => {
    const id = i + 1;
    footnoteIdByHref.set(f.id, id);
    const note = f.contentElement;
    const noteImages = f.images ?? images;
    const blocks = f.images ? illustratedFootnoteBlocks(note) : Array.from(note.children);
    const paragraphs = blocks.flatMap((block) => {
      const children = blockToParagraphs(block, new Map(), tpl, {}, noteImages, null, 0, undefined, bodyImageLayout);
      // The library's footnote API accepts paragraphs only; retain text from unsupported blocks.
      return children.every((child): child is Paragraph => child instanceof Paragraph)
        ? children : [new Paragraph({ children: inlineChildren(block, new Map(), noteImages) })];
    });
    footnoteMap[id] = { children: paragraphs.length ? paragraphs : [new Paragraph({ children: inlineChildren(note, new Map(), noteImages) })] };
  });

  const headings = template.headings;

  /* Pas de page de titre générique (titre + auteur + saut de page) si
     l'autrice a déjà composé sa propre page Front de type "titre", ni pour
     un profil document explicitement projeté — le flux doit alors commencer
     directement par le Markdown. */
  const hasAuthoredTitlePage = !!(segments && segments.some((s) => s.frontType === "titre"));
  const generateGenericTitlePage = shouldGenerateGenericTitlePage(resolvedLegacyTemplate.profile, hasAuthoredTitlePage);
  const genericTitleParagraphs: Paragraph[] = [];
  if (generateGenericTitlePage) {
    genericTitleParagraphs.push(new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, children: [new TextRun(title)] }));
  }
  if (generateGenericTitlePage && author) {
    genericTitleParagraphs.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun(author)] }));
  }
  if (generateGenericTitlePage) {
    genericTitleParagraphs.push(new Paragraph({ pageBreakBefore: true, children: [] }));
  }
  const bodyParagraphs: DocxBlock[] = [];
  let bibliographyParagraphIndex: number | null = null;

  /* Chaque page Front (titre/dédicace/épigraphe) devient sa PROPRE section
     Word, centrée verticalement sur la page (voir frontSections plus bas) —
     plutôt que d'empiler ces pages dans le même flux que le manuscrit, ce
     qui empêcherait de leur donner un centrage vertical propre à elles
     (une section Word ne peut avoir qu'un seul réglage de centrage vertical
     pour toutes ses pages). `frontSections` accumule ces sections déjà
     finalisées ; `bodyParagraphs` ne garde que le contenu du manuscrit
     normal (avant ET après les pages Front, le cas échéant). */
  const frontSections: ISectionOptions[] = [];
  if (fullPageCover?.enabled) {
    const cover = await resolveCoverImage(app, fullPageCover);
    if (cover) {
      const media = await wordCoverMedia(app, cover).catch(() => undefined);
      if (media) frontSections.push(docxCoverSection(cover, page, media));
    }
    if (!frontSections.length) new Notice(t("frontMatter.cover.unavailable", { path: fullPageCover.path }));
  }
  let currentFrontBuffer: DocxBlock[] | null = null;
  /* Une page de titre à rôles positionne ses éléments par des marges venues du
     modèle (marginTopPt/marginBottomPt), mesurées depuis le HAUT de la page —
     elle est donc ancrée en haut (verticalAlign TOP), comme le modèle Word de
     référence. Une page Front en composition libre (dédicace/épigraphe, ou
     page de titre sans rôles) reste centrée verticalement, Word répartissant
     lui-même le bloc au milieu. */
  let currentFrontIsRoleTitle = false;
  const flushFrontBuffer = (): void => {
    if (!currentFrontBuffer) return;
    frontSections.push({
      properties: {
        page: { margin: pageMargin, size: page.size },
        verticalAlign: currentFrontIsRoleTitle ? VerticalAlignSection.TOP : VerticalAlignSection.CENTER,
        type: SectionType.NEXT_PAGE,
      },
      headers: { default: new Header({ children: [] }) },
      footers: { default: new Footer({ children: [] }) },
      children: currentFrontBuffer,
    });
    currentFrontBuffer = null;
  };

  const nextBookmarkLinkId = bookmarkUniqueNumericIdGen();
  const sourceSegmentByBookmark = new Map(allSegments.filter((segment) => segment.path).map((segment) => [bookmarkIdFor(segment.path), segment]));
  let currentSourceSegment: ExportSegment | null = null;
  let dropCapExcluded = false;
  let currentStructuralPart = false;
  let markerSegmentIndex = -1;
  let structuralHeadingHandled = false;
  let subtitleHeadingSkipped = false;
  let openBookmarkLinkId: number | null = null;
  let currentFrontType: string | null = null;
  /* Sur une page de titre spécifiquement, l'autrice compose son titre en
     tout premier bloc de contenu (18pt, voir isTitleLine) — le reste (genre,
     nombre de mots, coordonnées…) suit en taille normale.

     On repère ce titre comme la PREMIÈRE ligne non vide de la page, et rien
     de plus : renderManuscriptHtml (utilisé ici pour le .docx) ne conserve
     PAS les lignes vides du markdown sous forme de paragraphes vides — toutes
     les lignes de la page de titre arrivent donc collées, sans blanc entre
     elles. Une détection par « transition ligne-vide → contenu » classait de
     ce fait CHAQUE ligne comme un titre et gonflait toute la page à 18pt. */
  let titleLineEmitted = false;
  /* Page de titre à rôles : chaque contenu est précédé d'un paragraphe-
     marqueur `FEUILLETS-FPROLE:rôle` (voir compile-export.js/export-render.js).
     currentRole retient le rôle en attente jusqu'au paragraphe de contenu qui
     suit, auquel on applique alors le style du modèle. Une page de titre à
     rôles court-circuite la détection titleLineEmitted (repli des pages
     libres). */
  let currentRole: string | null = null;
  for (const child of Array.from(containerEl.children)) {
    if (bibliographyParagraphIndex === null && (child.classList.contains("feuillets-csl-bibliography") || child.getAttribute(CSL_BIBLIOGRAPHY_ANCHOR_ATTR) !== null)) {
      bibliographyParagraphIndex = bodyParagraphs.length;
    }
    const markerInfo = bookmarkMarkerInfoOf(child);
    if (markerInfo != null) {
      if (openBookmarkLinkId != null) {
        (currentFrontBuffer || bodyParagraphs).push(new Paragraph({ children: [new BookmarkEnd(openBookmarkLinkId)] }));
        openBookmarkLinkId = null;
      }
      /* Chaque marqueur correspond à un feuillet distinct : un marqueur
         Front referme systématiquement la section Front précédente (même
         de même type — deux épigraphes restent deux pages séparées) et en
         démarre une nouvelle ; un marqueur normal (scène, ou marqueur de
         réinitialisation — voir RESET_MARKER_ID) referme la section Front
         en cours, s'il y en a une, et on continue d'accumuler dans
         bodyParagraphs. */
      flushFrontBuffer();
      currentFrontIsRoleTitle = false;
      currentFrontType = markerInfo.frontType;
      const markerSegment = renderSegments[++markerSegmentIndex] || null;
      dropCapExcluded = !!(currentFrontType || markerSegment?.dropCapExcluded);
      if (dropCapExcluded) selectDropCap?.(null);
      currentStructuralPart = markerSegment?.structuralType === "part";
      currentSourceSegment = markerInfo.id ? sourceSegmentByBookmark.get(markerInfo.id) || null : null;
      structuralHeadingHandled = false;
      subtitleHeadingSkipped = false;
      if (currentFrontType) currentFrontBuffer = [];
      if (markerInfo.id != null) {
        const linkId = nextBookmarkLinkId();
        /* Le paragraphe d'ancrage du signet ne porte pas de texte : sur une
           page Front, on lui met l'interligne simple pour qu'il n'ajoute pas la
           demi-ligne supplémentaire de l'interligne double du corps en tête de
           page. */
        (currentFrontBuffer || bodyParagraphs).push(
          new Paragraph({
            spacing: currentFrontBuffer ? FRONT_PAGE_LINE_SPACING : undefined,
            children: [new BookmarkStart(markerInfo.id, linkId)],
          })
        );
        openBookmarkLinkId = linkId;
      }
      titleLineEmitted = false;
      currentRole = null;
      continue;
    }
    const role = titleRoleOf(child);
    if (role != null) {
      currentRole = role;
      if (currentFrontType === "titre") currentFrontIsRoleTitle = true;
      continue;
    }
    const tag = (child as HTMLElement).tagName;
    const opening = dropCapExcluded ? null : selectDropCap?.(child);
    const hasMath = /^H[1-6]$/u.test(tag) && containsDocxMath(child);
    if (currentStructuralPart && isManuscriptTemplate && ["H1", "H2", "H3", "H4", "H5", "H6"].includes(tag)) {
      const partText = (child.textContent || "").toLocaleUpperCase("fr");
      const rtlPart = containsArabicScript(partText);
      (currentFrontBuffer || bodyParagraphs).push(new Paragraph({
        heading: headingLevelForTag[tag],
        pageBreakBefore: true,
        alignment: AlignmentType.CENTER,
        children: [
          ...(hasMath ? inlineChildren(child, footnoteIdByHref, images, { bold: true, allCaps: true, size: 32 }) : [new TextRun({
            text: partText,
            bold: true,
            size: 32,
            ...(rtlPart ? { font: docxFont(headingFontFor(headingLevelKey(tag))), rightToLeft: true } : {}),
          })]),
          new PageBreak(),
        ],
      }));
      currentStructuralPart = false;
      continue;
    }
    if (["H1", "H2", "H3", "H4", "H5", "H6"].includes(tag) && currentSourceSegment && !currentFrontType) {
      const sourceTitle = currentSourceSegment.sourceTitle ? normalized(currentSourceSegment.sourceTitle) : "";
      const sourceSubtitle = currentSourceSegment.sourceSubtitle ? normalized(currentSourceSegment.sourceSubtitle) : "";
      const next = child.nextElementSibling;
      const hasMathInSubtitle = sourceSubtitle && next && /^H[1-6]$/u.test(next.tagName) && containsDocxMath(next);
      if (!structuralHeadingHandled && (hasMath || hasMathInSubtitle)) {
        structuralHeadingHandled = true;
        subtitleHeadingSkipped = true;
      }
      if (!structuralHeadingHandled && (sourceTitle || sourceSubtitle)) {
        structuralHeadingHandled = true;
        const content = sourceTitle || sourceSubtitle;
        const rtlTitle = containsArabicScript(content);
        const levelFont = headingFontFor(headingLevelKey(tag));
        const runs = [new TextRun({
          text: content,
          ...(rtlTitle ? { font: docxFont(levelFont), rightToLeft: true } : {}),
        })];
        if (sourceTitle && sourceSubtitle) {
          const rtlSubtitle = containsArabicScript(sourceSubtitle);
          runs.push(
            new TextRun({ break: 1 }),
            new TextRun({
              text: sourceSubtitle,
              ...(rtlSubtitle ? { font: docxFont(levelFont), rightToLeft: true } : {}),
            }),
          );
        }
        (currentFrontBuffer || bodyParagraphs).push(new Paragraph({
          heading: headingLevelForTag[tag],
          pageBreakBefore: child.classList.contains("feuillets-page-break-before") || headingPageBreakBefore(tag, headings),
          ...(child.classList.contains("feuillets-keep-with-next") ? { keepNext: true } : {}),
          children: runs,
        }));
        continue;
      }
      if (structuralHeadingHandled && !hasMath && sourceSubtitle && !subtitleHeadingSkipped && normalized(child.textContent || "") === sourceSubtitle) {
        subtitleHeadingSkipped = true;
        continue;
      }
    }
    let frontOverride: FrontOverride | null = null;
    if (currentFrontType) {
      if (currentRole != null) {
        frontOverride = { role: currentRole, style: template.titlePage?.styles?.[currentRole] || null };
        currentRole = null;
      } else if (isManuscriptTemplate && (currentFrontType === "dedicace" || currentFrontType === "epigraphe")) {
        // Pages Front éditoriales du seul gabarit Manuscrit : la section
        // existante les centre déjà verticalement ; seul l'alignement du
        // bloc est ici spécialisé, sans créer de paragraphes artificiels.
        frontOverride = { style: { align: "right" } };
      } else {
        let isTitleLine = false;
        if (currentFrontType === "titre" && !titleLineEmitted) {
          const isBlank = (child.textContent || "").trim() === "";
          if (!isBlank) {
            isTitleLine = true;
            titleLineEmitted = true;
          }
        }
        frontOverride = { isTitleLine };
      }
    }
    const paras = blockToParagraphs(child, footnoteIdByHref, tpl, headings, images, frontOverride, 0, opening ? {
      opening,
      font: dropCapFont,
      bodyFont: fontFamily,
      widthPt: openingWidthPt,
      bodyLineTwips: () => bodyLineTwips ??= measureWordBodyLineTwips(fontFamily, template.body.fontSizePt),
      resolveBookmark(href) {
        if (href.includes("#")) return undefined;
        const target = app.metadataCache.getFirstLinkpathDest(href, currentSourceSegment?.path ?? sourcePath);
        const id = target && bookmarkIdFor(target.path);
        return id && sourceSegmentByBookmark.has(id) ? id : undefined;
      },
    } : undefined, currentFrontBuffer ? frontImageLayout : bodyImageLayout);
    (currentFrontBuffer || bodyParagraphs).push(...paras);
  }
  if (openBookmarkLinkId != null) {
    (currentFrontBuffer || bodyParagraphs).push(new Paragraph({ children: [new BookmarkEnd(openBookmarkLinkId)] }));
  }
  flushFrontBuffer();

  const headingStyles: HeadingDefaults = {};
  for (const [level, styleKey] of [["h1", "heading1"], ["h2", "heading2"], ["h3", "heading3"], ["h4", "heading4"], ["h5", "heading5"], ["h6", "heading6"]] as const) {
    const h = headings[level] ?? {};
    headingStyles[styleKey] = {
      run: {
        size: h.fontSizePt ? `${h.fontSizePt}pt` : undefined,
        bold: h.bold,
        italics: h.italic,
        font: docxFont(headingFontFor(level)),
        ...(h.colorHex ? { color: h.colorHex.replace(/^#/, "") } : {}),
      },
      paragraph: {
        alignment: h.align ? alignmentFor({ align: h.align }) : undefined,
        spacing: {
          before: h.marginTopPt != null ? h.marginTopPt * 20 : undefined,
          after: h.marginBottomPt != null ? h.marginBottomPt * 20 : undefined,
        },
      },
    };
  }

  // Construction dynamique des en-têtes et pieds de page pour Word (.docx)
  const parseHeaderFooterText = (str: string): Array<TextRun | SimpleField> => {
    if (!str) return [];
    const parts = str.split(/(\{page\}|\{pages\}|\{part\}|\{chapter\})/gi);
    return parts.map((part) => {
      if (part.toLowerCase() === "{page}") {
        return new TextRun({ children: [PageNumber.CURRENT] });
      }
      if (part.toLowerCase() === "{pages}") {
        return new TextRun({ children: [PageNumber.TOTAL_PAGES] });
      }
      if (part.toLowerCase() === "{part}") return new SimpleField('STYLEREF "Heading 1"');
      if (part.toLowerCase() === "{chapter}") return new SimpleField('STYLEREF "Heading 2"');
      const text = part.replace(/\{(?:title|author)\}/gi, token => token.toLowerCase() === "{title}" ? title : author);
      return new TextRun({ text, color: "888888", size: 18 });
    });
  };

  const headerLeftStr = template.header?.left ?? "{title}";
  const headerCenterStr = template.header?.center ?? "";
  const headerRightStr = template.header?.right ?? "{author}";
  const footerLeftStr = template.footer?.left ?? "";
  const footerCenterStr = template.footer?.center ?? "";
  const footerRightStr = template.footer?.right ?? "Page {page} sur {pages}";
  const headerParagraph = new Paragraph({
    alignment: AlignmentType.LEFT,
    tabStops: [{ type: "center", position: 4500 }, { type: "right", position: 9000 }],
    children: [
      ...parseHeaderFooterText(headerLeftStr),
      new TextRun("\t"),
      ...(literalHeader === undefined ? parseHeaderFooterText(headerCenterStr) : [new TextRun({ text: literalHeader, color: "888888", size: 18 })]),
      new TextRun("\t"),
      ...parseHeaderFooterText(headerRightStr),
    ],
  });

  const footerParagraph = new Paragraph({
    alignment: AlignmentType.LEFT,
    tabStops: [{ type: "center", position: 4500 }, { type: "right", position: 9000 }],
    children: [
      ...parseHeaderFooterText(footerLeftStr),
      new TextRun("\t"),
      ...parseHeaderFooterText(footerCenterStr),
      new TextRun("\t"),
      ...parseHeaderFooterText(footerRightStr),
    ],
  });

  const docHeaders: HeaderGroup = { default: new Header({ children: template.header?.enabled === false ? [] : [headerParagraph] }) };
  const docFooters: FooterGroup = { default: new Footer({ children: template.footer?.enabled === false ? [] : [footerParagraph] }) };

  if (template.firstPage?.hideHeader ?? true) {
    docHeaders.first = new Header({ children: [] });
    docFooters.first = new Footer({ children: [] });
  }

  const doc = new Document({
    creator: author || "",
    title,
    footnotes: footnoteMap,
    hyphenation: { autoHyphenation: template.body.hyphenation },
    styles: {
      default: {
        document: {
          run: { font: docxFont(fontFamily), size: `${template.body.fontSizePt}pt`, language: { value: wordLocale(docxSettings.epubLanguage) } },
          paragraph: { spacing: { line: Math.round(template.body.lineHeight * 240) } },
        },
        ...headingStyles,
      },
      paragraphStyles: [citationParagraphStyle(template)],
    },
    /* Les sections Front (voir frontSections plus haut) précèdent toujours
       la section du manuscrit : c'est l'ordre réel dans le coffre (dossier
       Front, compilé avant le reste — voir compile-export.js), et c'est
       aussi la seule position qui a du sens pour une page de titre/
       dédicace/épigraphe. */
    sections: [
      ...frontSections,
      {
        properties: {
          page: {
            margin: pageMargin,
            size: page.size,
          },
          column: template.page.columns ? { count: template.page.columns.count, space: `${template.page.columns.gutterPt}pt` } : undefined,
          titlePage: template.firstPage?.hideHeader ?? true,
        },
        headers: docHeaders,
        footers: docFooters,
        children: [
          ...genericTitleParagraphs,
          ...allSegments.filter((segment) => segment.generatedType === "summary").flatMap((segment) => {
            const descriptor = generatedContentsDescriptor(segment.generatedType as GeneratedContentsKind);
            return [
              new Paragraph({
                children: [new TextRun({ text: descriptor.title, bold: true, size: "20pt", font: docxFont(headingFontFor("h1")) })],
              }),
              new TableOfContents("", { hyperlink: true, headingStyleRange: "1-2" }),
            ];
          }),
          ...(allSegments.some((segment) => segment.generatedType === "summary") && bodyParagraphs.length
            ? [new Paragraph({ pageBreakBefore: true, children: [] })]
            : []),
          ...bodyParagraphs.slice(0, bibliographyParagraphIndex ?? bodyParagraphs.length),
          ...allSegments.filter((segment) => segment.generatedType === "toc").flatMap((segment) => {
            const descriptor = generatedContentsDescriptor(segment.generatedType as GeneratedContentsKind);
            return [
              new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: descriptor.title, bold: true, size: "20pt", font: docxFont(headingFontFor("h1")) })] }),
              new TableOfContents("", { hyperlink: true, headingStyleRange: "1-6" }),
            ];
          }),
          ...bodyParagraphs.slice(bibliographyParagraphIndex ?? bodyParagraphs.length),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const fallbacks = equations.filter(equation => equation.reason !== undefined);
  if (fallbacks.length) {
    const missing = fallbacks.filter(equation => equation.source === undefined).length;
    const reasons = Array.from(new Set(fallbacks.map(equation => equation.reason)));
    console.warn("Feuillets DOCX math", { fallbacks: fallbacks.length, missing, reasons });
    new Notice(t("export.docx.mathFallback", { count: String(fallbacks.length), missing: String(missing) }));
  }
  return buffer;
}
