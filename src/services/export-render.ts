import { Component, MarkdownRenderer, Notice, TFile } from "obsidian";
import type { App } from "obsidian";
import { t } from "../i18n/index.js";
import { TITLE_ROLE_MARKER } from "../utils/title-roles.js";
import { applySemanticRoles } from "../utils/semantic-roles.js";
import { applyDocumentLayoutMarkers, imageLayoutPropertiesOf, injectDocumentLayoutMarkers, PAIR_PARTNER_ATTR, PAIR_START_ATTR } from "./document-layout.js";
import type { LayoutOverride } from "./layout-store.js";
import { applyContentVariant } from "./content-variant-render.js";
import type { ContentVariant } from "./content-variants.js";
import { joinCompiledSegments } from "./compile-segments.js";
import { flattenPandocCitationElementsForStaticRender } from "./pandoc-citation-preview.js";
import { protectCitationKeysForStaticMarkdown, STATIC_RENDER_ATTR, STATIC_RENDER_ATTR_VALUE } from "./pandoc-citation-static-csl.js";
import { CSL_BIBLIOGRAPHY_ANCHOR_ATTR } from "./csl-bibliography-anchor.js";
import { DROP_CAP_EXCLUDED_CLASS } from "./export-drop-caps.js";
import { ILLUSTRATION_TABLE_CLASS, ILLUSTRATION_TABLE_MARKER } from "./tables-generator.js";
import { renderImageCaptions } from "./image-caption-render.js";
import { stripPandocXrefRawMarkup } from "./cross-reference-pandoc.js";
import type { GeneratedContentsKind } from "./generated-contents.js";

export type RenderedFootnote = {
  id: string;
  html: string;
  text: string;
  contentElement: HTMLElement;
  images?: Map<HTMLImageElement, RenderedImage>;
};

type RenderedImage = {
  bytes: Uint8Array;
  ext: string;
  width: number;
  height: number;
  caption: string;
};

export type DocumentMediaImage = Pick<RenderedImage, "width" | "height">;

type RenderedManuscript = {
  containerEl: HTMLDivElement;
  footnotes: RenderedFootnote[];
  images: Map<HTMLImageElement, RenderedImage>;
  /** URL/chemin de chaque image référencée dans le texte mais introuvable ou
   *  illisible dans le coffre — jamais silencieux (voir inlineImages). */
  missingResources: string[];
};

export type ExportRenderSegment = {
  text: string;
  renderText?: string;
  frontType?: string | null;
  generatedType?: GeneratedContentsKind;
  dropCapExcluded?: boolean;
  sceneBreakBefore?: boolean;
};

type ImageDimensions = {
  width: number;
  height: number;
};

/** Preview uses vault resource URLs. The exports still own their image bytes. */
export type PreviewRenderResources = {
  checkCurrent(): void;
  imageUrl(file: TFile): string;
  dimensions: Map<HTMLImageElement, DocumentMediaImage>;
};

type ImageMime = "image/jpeg" | "image/png" | "image/gif" | "image/svg+xml" | "image/webp";

export const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, ImageMime>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
};

/** Rend un markdown déjà compilé (sortie de compile()) en HTML propre via
 * le moteur natif d'Obsidian — pas de parseur maison : MarkdownRenderer
 * gère déjà correctement wikiliens, embeds, callouts et notes de bas de
 * page. Le composant jetable ne sert qu'à satisfaire l'API (cycle de vie
 * des enfants rendus) : chargé puis déchargé immédiatement après le
 * rendu, rien ne s'accumule entre deux exports successifs.
 *
 * Retourne { containerEl, footnotes, images } — le DOM nettoyé (prêt à
 * être sérialisé en HTML pour l'EPUB, ou parcouru nœud par nœud pour le
 * DOCX), la liste des notes de bas de page extraites séparément (chaque
 * format cible les traduit dans son propre mécanisme de notes), et une
 * Map<HTMLImageElement, {bytes,ext,width,height,caption}> donnant accès
 * aux octets bruts de chaque image déjà inlinée dans le DOM en data: URI
 * — l'EPUB/PDF utilisent directement le data: URI (HTML, où l'image est
 * aussi enveloppée dans un <figure>/<figcaption> si elle a une légende),
 * le DOCX a besoin des octets bruts pour construire un vrai ImageRun (la
 * légende y est ajoutée comme un paragraphe séparé — voir export-docx.js). */
export async function renderManuscriptHtml(
  app: App,
  markdown: string,
  sourcePath: string,
  overrides: LayoutOverride[] = [],
  variant: ContentVariant | null = null,
  beforeVariant?: (container: HTMLElement) => void | Promise<void>,
  afterVariant?: (container: HTMLElement) => void | Promise<void>,
  keepAttribute?: (element: Element, name: string) => boolean,
  preview?: PreviewRenderResources,
): Promise<RenderedManuscript> {
  /* Créé via l'helper Obsidian createDiv() : l'élément appartient au
     document principal Obsidian mais reste détaché du début à la fin de
     tout le pipeline export (EPUB/DOCX/PDF) — jamais affiché, seulement
     rendu par MarkdownRenderer puis sérialisé/parcouru nœud par nœud. */
  const container = createDiv();
  container.setAttribute(STATIC_RENDER_ATTR, STATIC_RENDER_ATTR_VALUE);
  const component = new Component();
  component.load();
  let media: Awaited<ReturnType<typeof inlineImages>>;
  try {
    const renderMarkdown = overrides.length ? injectDocumentLayoutMarkers(markdown, overrides) : markdown;
    await MarkdownRenderer.render(app, protectCitationKeysForStaticMarkdown(renderMarkdown), container, sourcePath, component);
    preview?.checkCurrent();
    applySemanticRoles(container);
    applyDocumentLayoutMarkers(container);
    // MarkdownRenderer.render() runs every registered markdown post-processor,
    // including the Reading Mode citation one (registerPandocCitationReadingMode(),
    // pandoc-citation-reading-mode.ts) — appropriate for an actual Reading Mode
    // pane, not for this shared static render path. Flatten before
    // stripObsidianCruft() and before applyContentVariant()/afterVariant()
    // (where applyPandocCitationPreview() still handles any raw citekey left
    // over) so no interactive citation notice ever reaches pagination/export.
    flattenPandocCitationElementsForStaticRender(container);
    stripObsidianCruft(container, keepAttribute);
    if (renderMarkdown.includes(ILLUSTRATION_TABLE_MARKER)) {
      const blocks = Array.from(container.children);
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (block.tagName !== "P" || block.textContent?.trim() !== ILLUSTRATION_TABLE_MARKER) continue;
        if (blocks[i + 1]?.tagName === "H1" && blocks[i + 2]?.tagName === "UL") {
          blocks[i + 2].classList.add(ILLUSTRATION_TABLE_CLASS);
        }
        block.remove();
      }
    }
    await beforeVariant?.(container);
    preview?.checkCurrent();
    applyContentVariant(container, variant);
    media = await inlineImages(app, container, sourcePath, preview);
    preview?.checkCurrent();
    const captions = media.captions.filter((el) => /[*_`$\\[<&]/.test(el.textContent ?? ""));
    const renderedCaptions = await renderImageCaptions(app, captions.map((el) => el.textContent ?? ""), sourcePath, component, container.ownerDocument);
    preview?.checkCurrent();
    for (const [index, caption] of renderedCaptions) captions[index].replaceChildren(...Array.from(caption.childNodes));
    await afterVariant?.(container);
  } finally {
    component.unload();
  }

  preview?.checkCurrent();
  const { images, missingResources } = media;
  const footnotes = extractFootnotes(container, images);

  /* Signalé ici, au point unique partagé par les 4 exporteurs natifs
     (EPUB/DOCX/ODT/PDF appellent tous renderManuscriptHtml*) — plutôt que
     de faire remonter `missingResources` à travers chaque signature de
     retour spécifique au format (Uint8Array, Buffer, void…). Une ressource
     manquante ne doit jamais rester visible seulement dans la console. */
  if (missingResources.length > 0) {
    const list = missingResources.slice(0, 5).join(", ");
    const more = missingResources.length > 5 ? ` (+${missingResources.length - 5})` : "";
    new Notice(t("export.render.missingImages", { count: String(missingResources.length), list, more }));
  }

  return { containerEl: container, footnotes, images, missingResources };
}

const DOCUMENT_MEDIA_BLOCK = "feuillets-doc-media-block";
const DOCUMENT_MEDIA_PORTRAIT = "feuillets-doc-media-portrait";
const DOCUMENT_MEDIA_PORTRAIT_FLOW = "feuillets-doc-media-portrait-flow";
const DOCUMENT_MEDIA_PORTRAIT_FLOW_CLEAR = "feuillets-doc-media-portrait-flow-clear";
const DOCUMENT_MEDIA_LANDSCAPE = "feuillets-doc-media-landscape";
const DOCUMENT_MEDIA_LANDSCAPE_CONTEXT = "feuillets-doc-media-landscape-context";
const DOCUMENT_MEDIA_SIDE_LEFT = "feuillets-doc-media-side-left";
const DOCUMENT_MEDIA_SIDE_RIGHT = "feuillets-doc-media-side-right";

function hasKeepWithNext(block: Element | null | undefined): boolean {
  return !!block && block.classList.contains("feuillets-keep-with-next");
}

function transferBlockLayoutHints(source: HTMLElement, target: HTMLElement): void {
  if (hasManualPageBreak(source)) {
    source.classList.remove("feuillets-page-break-before");
    target.classList.add("feuillets-page-break-before");
  }
  if (hasKeepWithNext(source)) {
    source.classList.remove("feuillets-keep-with-next");
    target.classList.add("feuillets-keep-with-next");
  }
  const props = imageLayoutPropertiesOf(source);
  if (props.widthPct !== undefined) {
    target.classList.add("feuillets-image-has-width", `feuillets-image-width-${props.widthPct}`);
    target.style.setProperty("--feuillets-img-width", `${props.widthPct}%`);
  }
  if (props.alignment !== undefined) {
    target.classList.add(`feuillets-image-align-${props.alignment}`);
  }
  if (props.placement !== undefined) {
    target.classList.add(`feuillets-image-placement-${props.placement}`);
  }
}

function directBlockForImage(container: HTMLElement, image: HTMLImageElement): HTMLElement | null {
  let block = image.parentElement;
  while (block && block !== container) {
    const tag = block.tagName;
    if (tag === "OL" || tag === "UL" || tag === "LI" || tag === "BLOCKQUOTE" || tag === "TABLE" || /^H[1-6]$/.test(tag)) return null;
    if ((tag === "P" || tag === "FIGURE") && block.parentElement === container) {
      return block.querySelectorAll("img").length === 1 ? block : null;
    }
    block = block.parentElement;
  }
  return null;
}

function hasManualPageBreak(block: Element | null | undefined): boolean {
  return !!block && block.classList.contains("feuillets-page-break-before");
}

function isSimpleTextBlock(block: Element): boolean {
  return (block.tagName === "P" || block.tagName === "OL" || block.tagName === "UL" || block.tagName === "BLOCKQUOTE")
    && !block.querySelector("img");
}

function isPortraitLike(dimensions: DocumentMediaImage, next: Element | null): boolean {
  if (dimensions.height > dimensions.width) return true;
  const ratio = dimensions.width / dimensions.height;
  return ratio >= 0.9 && ratio <= 1.1 && !!next && isSimpleTextBlock(next) && !hasManualPageBreak(next);
}

function listStart(list: Element): number {
  const value = Number.parseInt(list.getAttribute("start") || "1", 10);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function portraitFlowQuoteAfter(media: Element): Element | null {
  const first = media.nextElementSibling;
  if (!first || hasManualPageBreak(first)) return null;
  if (first.tagName === "BLOCKQUOTE") return first;
  const second = first.tagName === "P" ? first.nextElementSibling : null;
  return second?.tagName === "BLOCKQUOTE" && !hasManualPageBreak(second) ? second : null;
}

function composeLandscapeContext(wrapper: HTMLElement, figure: HTMLElement): void {
  const description = wrapper.nextElementSibling;
  const list = description?.nextElementSibling;
  if (
    !description || description.tagName !== "P" || hasManualPageBreak(description)
    || !list || (list.tagName !== "OL" && list.tagName !== "UL") || hasManualPageBreak(list)
    || !list.children[0]
  ) return;

  const content = createDiv({ cls: "feuillets-doc-media-content" });
  const firstItem = list.children[0];
  const miniList = list.tagName === "OL" ? createEl("ol") : createEl("ul");
  for (const attr of Array.from(list.attributes ?? [])) {
    if (attr.name.startsWith("data-source-")) miniList.setAttribute(attr.name, attr.value);
  }
  if (list.tagName === "OL") miniList.setAttribute("start", String(listStart(list)));
  miniList.appendChild(firstItem);
  description.remove();
  content.appendChild(description);
  content.appendChild(miniList);
  if (list.tagName === "OL") list.setAttribute("start", String(listStart(list) + 1));
  if (!list.children.length) list.remove();

  figure.remove();
  wrapper.className = `${wrapper.className} ${DOCUMENT_MEDIA_LANDSCAPE_CONTEXT}`;
  wrapper.appendChild(content);
  wrapper.appendChild(figure);
}

function isSemanticRoleBlock(node: Element | null): node is HTMLElement {
  return !!node && node.classList.contains("feuillets-semantic-role");
}

function isPairableRoleElement(node: Element | null): node is HTMLElement {
  return isSemanticRoleBlock(node) && !node.classList.contains("feuillets-role-questions");
}

/** Composes explicit `pair-with-next` semantic block pairs AFTER variant
 * filtering. Requires matching globally unique start/partner tokens on two
 * immediately consecutive non-questions semantic blocks and respects manual
 * page breaks on the second block; never chains 3+ blocks. */
export function composeExplicitBlockPairs(container: HTMLElement): void {
  for (const el of Array.from(container.children)) {
    const pairId = el.getAttribute(PAIR_START_ATTR);
    if (!pairId || !isPairableRoleElement(el)) continue;
    const next = el.nextElementSibling;
    if (
      !next
      || next.getAttribute(PAIR_PARTNER_ATTR) !== pairId
      || !isPairableRoleElement(next)
      || hasManualPageBreak(next)
    ) continue;
    const pair = createDiv({ cls: "feuillets-semantic-block-pair feuillets-semantic-block-pair-side" });
    if (hasManualPageBreak(el)) {
      el.classList.remove("feuillets-page-break-before");
      pair.classList.add("feuillets-page-break-before");
    }
    if (hasKeepWithNext(next)) {
      next.classList.remove("feuillets-keep-with-next");
      pair.classList.add("feuillets-keep-with-next");
    }
    container.insertBefore(pair, el);
    pair.appendChild(el);
    pair.appendChild(next);
  }
  for (const node of Array.from(container.querySelectorAll(`[${PAIR_START_ATTR}], [${PAIR_PARTNER_ATTR}]`))) {
    node.removeAttribute(PAIR_START_ATTR);
    node.removeAttribute(PAIR_PARTNER_ATTR);
  }
}

function composeDocumentMediaRoles(container: HTMLElement): void {
  const children = () => Array.from(container.children);
  for (const media of children()) {
    if (
      !media.classList.contains(DOCUMENT_MEDIA_BLOCK)
      || media.classList.contains("feuillets-document-media-role-pair")
      || media.classList.contains(DOCUMENT_MEDIA_SIDE_LEFT)
      || media.classList.contains(DOCUMENT_MEDIA_SIDE_RIGHT)
    ) continue;
    // Never nest an already 2-column portrait+text block inside another 2-column pair.
    if (media.classList.contains(DOCUMENT_MEDIA_PORTRAIT) && media.querySelector(".feuillets-doc-media-content")) continue;
    const role = media.nextElementSibling;
    if (!isSemanticRoleBlock(role) || hasManualPageBreak(role)) continue;
    const pair = createDiv({ cls: "feuillets-document-media-role-pair" });
    pair.classList.add("feuillets-document-media-role-pair-side");
    if (hasManualPageBreak(media)) {
      media.classList.remove("feuillets-page-break-before");
      pair.classList.add("feuillets-page-break-before");
    }
    if (hasKeepWithNext(role)) {
      role.classList.remove("feuillets-keep-with-next");
      pair.classList.add("feuillets-keep-with-next");
    }
    container.insertBefore(pair, media);
    pair.appendChild(media);
    pair.appendChild(role);
  }
  container.querySelectorAll(".feuillets-directive, .feuillets-directive-dessous").forEach((marker) => marker.remove());
}

function collectExplicitSideSiblings(block: HTMLElement): Element[] {
  const first = block.nextElementSibling;
  if (!first || hasManualPageBreak(first)) return [];
  if (isSemanticRoleBlock(first)) return [first];
  if (!isSimpleTextBlock(first)) return [];
  const collected: Element[] = [];
  let sibling: Element | null = first;
  while (sibling && isSimpleTextBlock(sibling) && !hasManualPageBreak(sibling)) {
    collected.push(sibling);
    sibling = sibling.nextElementSibling;
  }
  return collected;
}

/** Transforme le DOM déjà rendu en blocs média stables. Les dimensions viennent
 * exclusivement de l'image effectivement résolue et inlinée par Feuillets.
 * En mode `explicitOnly`, seules les images portant une directive locale
 * explicite `side-left` ou `side-right` sont composées en 2 colonnes. */
export function composeDocumentMedia(
  container: HTMLElement,
  images: Map<HTMLImageElement, DocumentMediaImage>,
  explicitOnly = false,
): void {
  composeExplicitBlockPairs(container);
  for (const [image, dimensions] of images) {
    const block = directBlockForImage(container, image);
    if (!block || block.className.includes(DOCUMENT_MEDIA_BLOCK)) continue;
    const layout = imageLayoutPropertiesOf(block);

    // Explicit "stacked" neutralizes all automatic document composition on this image.
    if (layout.placement === "stacked") continue;

    if (layout.placement === "side-left" || layout.placement === "side-right") {
      const companions = collectExplicitSideSiblings(block);
      if (companions.length === 0) continue;
      const sideClass = layout.placement === "side-right" ? DOCUMENT_MEDIA_SIDE_RIGHT : DOCUMENT_MEDIA_SIDE_LEFT;
      const wrapper = createDiv({ cls: `${DOCUMENT_MEDIA_BLOCK} ${sideClass}` });
      transferBlockLayoutHints(block, wrapper);
      const lastCompanion = companions[companions.length - 1];
      if (hasKeepWithNext(lastCompanion)) {
        lastCompanion.classList.remove("feuillets-keep-with-next");
        wrapper.classList.add("feuillets-keep-with-next");
      }
      const figure = createDiv({ cls: "feuillets-doc-media-figure" });
      const content = createDiv({ cls: "feuillets-doc-media-content" });
      container.insertBefore(wrapper, block);
      figure.appendChild(block);
      companions.forEach((companion) => content.appendChild(companion));
      if (layout.placement === "side-right") {
        wrapper.appendChild(content);
        wrapper.appendChild(figure);
      } else {
        wrapper.appendChild(figure);
        wrapper.appendChild(content);
      }
      continue;
    }

    if (explicitOnly) continue;

    const portrait = isPortraitLike(dimensions, block.nextElementSibling);
    const wrapper = createDiv({ cls: `${DOCUMENT_MEDIA_BLOCK} ${portrait ? DOCUMENT_MEDIA_PORTRAIT : DOCUMENT_MEDIA_LANDSCAPE}` });
    transferBlockLayoutHints(block, wrapper);
    const figure = createDiv({ cls: "feuillets-doc-media-figure" });
    container.insertBefore(wrapper, block);
    figure.appendChild(block);
    wrapper.appendChild(figure);

    if (!portrait) {
      composeLandscapeContext(wrapper, figure);
      continue;
    }
    const quote = portraitFlowQuoteAfter(wrapper);
    if (quote) {
      wrapper.className = `${wrapper.className} ${DOCUMENT_MEDIA_PORTRAIT_FLOW}`;
      const following = quote.nextElementSibling;
      if (following) following.className = `${following.className} ${DOCUMENT_MEDIA_PORTRAIT_FLOW_CLEAR}`.trim();
      continue;
    }
    const content = createDiv({ cls: "feuillets-doc-media-content" });
    let sibling = wrapper.nextElementSibling;
    while (sibling && isSimpleTextBlock(sibling) && !hasManualPageBreak(sibling)) {
      const next = sibling.nextElementSibling;
      content.appendChild(sibling);
      sibling = next;
    }
    if (content.children.length > 0) {
      const last = content.children[content.children.length - 1];
      if (hasKeepWithNext(last)) {
        last.classList.remove("feuillets-keep-with-next");
        wrapper.classList.add("feuillets-keep-with-next");
      }
      wrapper.appendChild(content);
    }
  }
  if (!explicitOnly) composeDocumentMediaRoles(container);
}

/** CSS pour les pages Front (titre/dédicace/épigraphe) une fois isolées par
 * renderManuscriptHtmlWithFrontPages — réutilisée telle quelle par l'EPUB et
 * le PDF (tous deux du CSS de navigateur réel) ; l'ODT n'a pas de CSS en
 * cascade et reçoit son propre traitement dédié dans export-odt.js. */
export const FRONT_PAGE_CSS = `
.feuillets-frontpage {
  page-break-before: always;
  break-before: page;
  text-align: center;
  line-height: 1;
}
.feuillets-frontpage p {
  text-indent: 0 !important;
}
`;

const FRONT_START_RE = /^FEUILLETS-FRONT:(titre|dedicace|epigraphe)$/;
const FRONT_END = "FEUILLETS-FRONT-END";
const DROP_CAP_EXCLUSION_START = "FEUILLETS-DROP-CAP-EXCLUSION-START";
const DROP_CAP_EXCLUSION_END = "FEUILLETS-DROP-CAP-EXCLUSION-END";

/* Page de titre à rôles : mécanisme pur (parsing, marqueur) dans
   utils/title-roles.js ; ici seule la partie DOM (retrait des marqueurs,
   étiquetage data-fp-role). */
const TITLE_ROLE_MARKER_RE = new RegExp(`^${TITLE_ROLE_MARKER}(.+)$`);

/** Après isolement des pages Front dans le DOM (wrapFrontPagesInDom), retire
 * les paragraphes-marqueurs `FEUILLETS-FPROLE:rôle` et pose `data-fp-role` sur
 * le paragraphe de contenu qui suit — c'est cet attribut que l'export PDF/
 * HTML cible ensuite en CSS pour appliquer le style du rôle. */
function tagTitleRolesInDom(containerEl: HTMLElement): void {
  containerEl.querySelectorAll(".feuillets-frontpage").forEach((fp) => {
    const kids = Array.from(fp.children);
    for (let i = 0; i < kids.length; i++) {
      const m = (kids[i].textContent || "").trim().match(TITLE_ROLE_MARKER_RE);
      if (!m) continue;
      const role = m[1].trim().toLowerCase();
      const content = kids[i + 1];
      if (content) content.setAttribute("data-fp-role", role);
      kids[i].remove();
    }
  });
}

/** Une page Front (titre/dédicace/épigraphe) n'a pas de mise en page
 * figée (voir FRONT_PAGE_TYPES) : l'autrice compose sa page à la main et son
 * espacement est WYSIWYG — CHAQUE ligne vide qu'elle tape devient une ligne
 * blanche réelle à l'export (une ligne vide = un espace, trois lignes vides =
 * trois espaces). Problème : Markdown fusionne toute suite de lignes vides en
 * un seul saut de paragraphe, et ce saut, entre deux paragraphes collés en
 * interligne simple (voir FRONT_PAGE_LINE_SPACING dans export-docx.js), ne
 * produit AUCUN espace visible — d'où des éléments qui se touchent. On
 * matérialise donc chaque ligne vide par son propre paragraphe rempli d'une
 * espace insécable, sans exception : pas de "première ligne vide consommée
 * comme séparateur", puisque ce séparateur-là ne se voit pas. */
export function preserveBlankLinesForFrontPage(text: string): string {
  const BLANK_LINE_MARKER = "\u00A0";
  const lines = text.split("\n");
  const paragraphs: string[] = [];
  let current: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim() !== "") {
      current.push(lines[i]);
      i++;
      continue;
    }
    if (current.length) {
      paragraphs.push(current.join("\n"));
      current = [];
    }
    while (i < lines.length && lines[i].trim() === "") {
      paragraphs.push(BLANK_LINE_MARKER);
      i++;
    }
  }
  if (current.length) paragraphs.push(current.join("\n"));
  return paragraphs.join("\n\n");
}

/** Variante de renderManuscriptHtml qui isole en plus les pages Front
 * spéciales (titre/dédicace/épigraphe, voir folder-structure.js) dans leur
 * propre <div class="feuillets-frontpage feuillets-frontpage-{type}">,
 * pour que l'EPUB/ODT/PDF puissent leur appliquer une mise en page dédiée
 * (saut de page, centrage) — même principe que le marqueur textuel utilisé
 * par l'export .docx natif (voir export-docx.js), mais restructuré en DOM
 * plutôt qu'en bookmarks Word, puisque ces trois formats travaillent
 * directement sur le HTML rendu. Sans `segments` (aucun
 * feuillet Front dans ce projet), se comporte exactement comme
 * renderManuscriptHtml. */
export async function renderManuscriptHtmlWithFrontPages(
  app: App,
  markdown: string,
  segments: ExportRenderSegment[] | null | undefined,
  sourcePath: string,
  variant: ContentVariant | null = null,
  beforeVariant?: (container: HTMLElement) => void | Promise<void>,
  afterVariant?: (container: HTMLElement) => void | Promise<void>,
  separator = "\n\n",
  dropCaps = false,
  preview?: PreviewRenderResources,
): Promise<RenderedManuscript> {
  const excludesDropCaps = (segment: ExportRenderSegment) => dropCaps && (segment.dropCapExcluded || segment.generatedType);
  if (!segments?.some((s) => s.frontType || s.renderText !== undefined || excludesDropCaps(s))) {
    return renderManuscriptHtml(app, markdown, sourcePath, [], variant, beforeVariant, afterVariant, undefined, preview);
  }
  const markedMarkdown = joinCompiledSegments(segments.map((seg) => ({
    ...seg,
    text: seg.frontType ? `FEUILLETS-FRONT:${seg.frontType}\n\n${seg.renderText ?? seg.text}\n\n${FRONT_END}`
      : excludesDropCaps(seg) ? `${DROP_CAP_EXCLUSION_START}\n\n${seg.renderText ?? seg.text}\n\n${DROP_CAP_EXCLUSION_END}`
        : (seg.renderText ?? seg.text),
  })), separator);
  const result = await renderManuscriptHtml(app, markedMarkdown, sourcePath, [], variant, beforeVariant, afterVariant, undefined, preview);
  preview?.checkCurrent();
  if (dropCaps) {
    let excluded = false;
    for (const block of Array.from(result.containerEl.children)) {
      const text = block.tagName === "P" ? block.textContent?.trim() : "";
      if (text === DROP_CAP_EXCLUSION_START || text === DROP_CAP_EXCLUSION_END) {
        excluded = text === DROP_CAP_EXCLUSION_START;
        block.remove();
      } else if (excluded) block.classList.add(DROP_CAP_EXCLUDED_CLASS);
    }
  }
  wrapFrontPagesInDom(result.containerEl);
  tagTitleRolesInDom(result.containerEl);
  return result;
}

function wrapFrontPagesInDom(containerEl: HTMLElement): void {
  const children = Array.from(containerEl.children);
  let i = 0;
  while (i < children.length) {
    const el = children[i];
    const text = (el.textContent || "").trim();
    const m = text.match(FRONT_START_RE);
    if (!m) {
      i++;
      continue;
    }
    // Créé via createDiv() : containerEl (voir renderManuscriptHtml
    // ci-dessus) reste détaché du document Obsidian, wrapper en fait partie.
    const wrapper = createDiv();
    wrapper.className = `feuillets-frontpage feuillets-frontpage-${m[1]}`;
    el.remove();
    i++;
    while (i < children.length) {
      const inner = children[i];
      i++;
      if ((inner.textContent || "").trim() === FRONT_END) {
        inner.remove();
        break;
      }
      wrapper.appendChild(inner);
    }
    containerEl.insertBefore(wrapper, children[i] || null);
  }
}

/** Notes de bas de page : Obsidian rend les références inline en
 * `sup.footnote-ref` et regroupe le texte des notes dans une
 * `section.footnotes` en fin de document. Best-effort — si la structure
 * diffère (version d'Obsidian différente), on renvoie une liste vide
 * plutôt que d'échouer ; les notes restent alors simplement des liens
 * internes non traduits dans l'export, dégradation acceptable plutôt
 * qu'un export qui plante. */
function isHtmlElement(node: Node): node is HTMLElement & { textContent: string } {
  return "innerHTML" in node && "querySelectorAll" in node && typeof node.textContent === "string";
}

function extractFootnotes(
  container: HTMLElement, images: ReadonlyMap<HTMLImageElement, RenderedImage>,
): RenderedFootnote[] {
  const footnotes: RenderedFootnote[] = [];
  try {
    const section = container.querySelector("section.footnotes, .footnotes");
    if (!section) return footnotes;
    const items = section.querySelectorAll("li[id]");
    items.forEach((li) => {
      const id = li.getAttribute("id") || "";
      const clone = li.cloneNode(true);
      if (!isHtmlElement(clone)) return;

      // HTML keeps backlinks; structured exports use a detached clone without them.
      const textOnlyClone = clone.cloneNode(true);
      if (!isHtmlElement(textOnlyClone)) return;
      const sourceImages = li.querySelectorAll("img");
      const noteImages = new Map<HTMLImageElement, RenderedImage>();
      // DOCX looks up bytes and dimensions by node identity. Preserve each
      // occurrence, including repeated sources with different authored sizes.
      textOnlyClone.querySelectorAll("img").forEach((img, index) => {
        const resource = images.get(sourceImages[index]);
        if (resource) noteImages.set(img, resource);
      });
      textOnlyClone.querySelectorAll("a.footnote-backref, .footnote-backref").forEach((a) => a.remove());

      let html = clone.innerHTML.trim();
      let text = textOnlyClone.textContent.trim();

      /* Le caractère de la flèche "↩" (U+21A9) porte ses propres sélecteurs
         de variante de présentation textuelle/emoji U+FE0E/U+FE0F — jamais
         de plage plus large : une classe de caractères mal formée ici a déjà
         fait disparaître des chiffres et de la ponctuation ordinaires du
         contenu d'une note (ex. "note 1" -> "note"), un bug distinct de la
         présence du lien lui-même. */
      text = text
        .replace(/(?:\u21A9|\uFE0E|\uFE0F)/g, "")
        .replace(/[\s/\\]+$/, "")
        .trim();

      html = html
        .replace(/<a[^>]*class=["']internal-link["'][^>]*>.*?<\/a>/gi, "")
        // Débris (slash/espace/&nbsp;) laissé juste avant une fermeture de
        // paragraphe — PAS ancré en fin de chaîne : le lien de retour, lui,
        // reste après `</p>` désormais (voir plus haut), donc "la fin de la
        // note" n'est plus "la fin de la chaîne html".
        .replace(/(?:&nbsp;|\s)*[/\\]+\s*(<\/p>)/gi, "$1")
        .trim();

      footnotes.push({ id, html, text, contentElement: textOnlyClone, ...(noteImages.size ? { images: noteImages } : {}) });
    });
    section.remove();
  } catch (e) {
    console.error("Feuillets export: extraction des notes de bas de page échouée", e);
  }
  return footnotes;
}

/** Une légende réelle (texte alternatif `![légende](fichier.png)`) se
 * distingue du texte alternatif par défaut qu'Obsidian met sur un embed
 * `![[fichier.png]]` sans alias (le nom du fichier lui-même) ou d'un
 * indice de taille façon `![[fichier.png|300]]` (juste un nombre) — ni
 * l'un ni l'autre n'est une vraie légende à afficher. */
export function realCaption(alt: string | null, file: TFile): string {
  const a = (alt || "").trim();
  if (!a) return "";
  const lower = a.toLowerCase();
  if (lower === file.basename.toLowerCase() || lower === file.name.toLowerCase()) return "";
  if (/^\d+(x\d+)?$/.test(a)) return "";
  return a;
}

/** Garde centralisée : une source d'image DISTANTE (http/https) n'est
 * JAMAIS résolue via les méthodes de fichiers locaux d'Obsidian
 * (metadataCache.getFirstLinkpathDest, vault.getFiles…) et ne doit jamais
 * compter parmi les images « introuvables dans le coffre » — elle n'a
 * simplement rien à y faire. Un seul point de vérité pour les deux endroits
 * qui examinent une source d'image (le src de l'<img> et celui de son
 * wrapper .internal-embed, voir resolveImageFile ci-dessous) : un embed
 * externe `![[https://…]]` peut porter l'URL d'origine sur le wrapper sans
 * que l'<img> rendu la reprenne à l'identique. trim() absorbe un espace
 * parasite éventuel (copier-coller), `i` la casse du schéma. */
function isRemoteImageSource(source: string): boolean {
  return /^https?:\/\//i.test(source.trim());
}

/** Résout l'image réellement visée par un `<img>` rendu par Obsidian.
 * Méthode fiable en priorité : Obsidian pose le chemin ORIGINAL du lien
 * (tel qu'écrit dans le markdown — donc correct même dans un sous-
 * dossier, ambigu ou non) sur l'élément `.internal-embed` qui enveloppe
 * l'image ; on le passe à l'API officielle de résolution de liens
 * d'Obsidian (metadataCache.getFirstLinkpathDest), qui applique les mêmes
 * règles qu'Obsidian lui-même. En repli seulement (structure DOM
 * inattendue) : reconstitution approximative du chemin depuis l'URL
 * app:// rendue, en dernier recours un simple appariement par nom de
 * fichier — moins fiable en cas d'homonymes dans des dossiers différents,
 * mais mieux que rien. */
function resolveImageFile(app: App, img: HTMLImageElement, src: string, sourcePath?: string): TFile | null {
  const embedEl = img.closest(".internal-embed");
  const linkpath = embedEl?.getAttribute("src") || "";
  if (linkpath && !isRemoteImageSource(linkpath)) {
    const file = app.metadataCache.getFirstLinkpathDest(decodeURIComponent(linkpath), sourcePath || "");
    if (file) return file;
  }

  const rawSrc = img.getAttribute("src") || "";
  if (rawSrc && !isRemoteImageSource(rawSrc) && !rawSrc.startsWith("data:") && !rawSrc.startsWith("app://")) {
    const decoded = decodeURIComponent(rawSrc);
    const file = app.metadataCache.getFirstLinkpathDest(decoded, sourcePath || "");
    if (file) return file;
    if (app.vault.getAbstractFileByPath) {
      const direct = app.vault.getAbstractFileByPath(decoded);
      if (direct instanceof TFile) return direct;
    }
  }

  const path = decodeURIComponent(src.replace(/^app:\/\/[^/]+\//, "").split("?")[0]).replace(/^\/+/, "");
  if (path) {
    if (app.vault.getAbstractFileByPath) {
      const directFile = app.vault.getAbstractFileByPath(path);
      if (directFile instanceof TFile) return directFile;
    }

    const fileFromPath = app.metadataCache.getFirstLinkpathDest(path, sourcePath || "");
    if (fileFromPath) return fileFromPath;
  }

  return null;
}

/** Images internes au coffre (embeds `![[fichier.png]]` ou `![alt](fichier.png)`)
 * : Obsidian les rend en `<img src="app://…">`, une URL qui n'a de sens
 * qu'à l'intérieur de l'app — inlinée en data: URI pour que l'export
 * survive une fois sorti du coffre. Les images DISTANTES (http/https, voir
 * isRemoteImageSource) ou déjà en data: sont laissées telles quelles —
 * jamais résolues via les chemins du coffre, jamais comptées parmi les
 * ressources introuvables. Best-effort : une image locale non résolue reste
 * avec son URL d'origine plutôt que de faire échouer tout l'export. Retourne
 * une Map<img, {bytes,ext,width,height,caption}> — le DOCX en a besoin pour
 * construire un vrai ImageRun + un paragraphe de légende (voir
 * export-docx.js) ; l'EPUB/PDF reçoivent directement un <figure>/<figcaption>
 * dans le DOM. */
async function inlineImages(
  app: App,
  container: HTMLElement,
  sourcePath?: string,
  preview?: PreviewRenderResources,
): Promise<{ images: Map<HTMLImageElement, RenderedImage>; missingResources: string[]; captions: HTMLElement[] }> {
  const captions: HTMLElement[] = [];
  const images = new Map<HTMLImageElement, RenderedImage>();
  // Set plutôt que tableau : la même image (locale manquante ou distante mal
  // formée) peut apparaître dans plusieurs scènes/segments du manuscrit —
  // un seul avertissement par source, jamais un doublon par occurrence.
  const missingResources = new Set<string>();
  const naturalSizes = new Map<string, ImageDimensions>();
  const imgs = Array.from(container.querySelectorAll("img"));
  for (const img of imgs) {
    preview?.checkCurrent();
    const alt = img.getAttribute("alt");
    const plainAlt = stripPandocXrefRawMarkup(alt ?? "");
    if (alt !== null && alt !== plainAlt) img.setAttribute("alt", plainAlt);
    const src = img.getAttribute("src") || "";
    if (!src || src.startsWith("data:")) continue;
    // Une image distante (http/https) n'est JAMAIS résolue via les chemins
    // du coffre : ni comptée parmi les « introuvables », ni passée aux API
    // locales (getFirstLinkpathDest, vault.getFiles…). Le wrapper
    // .internal-embed d'un embed externe `![[https://…]]` peut porter l'URL
    // d'origine même quand l'<img> rendu ne la reprend pas telle quelle —
    // les deux sources sont donc examinées, pas seulement celle de l'<img>.
    const embedSrc = img.closest(".internal-embed")?.getAttribute("src") || "";
    const remoteSource = isRemoteImageSource(src)
      ? src.trim()
      : (embedSrc && isRemoteImageSource(embedSrc) ? embedSrc.trim() : null);
    if (remoteSource) {
      // Conserve l'URL réelle dans le HTML/export — jamais inlinée en
      // data:, jamais réécrite en placeholder local.
      if (src !== remoteSource) img.setAttribute("src", remoteSource);
      continue;
    }
    try {
      const file = resolveImageFile(app, img, src, sourcePath);
      if (!file) {
        // Une image introuvable dans le coffre n'était auparavant signalée
        // nulle part : ni Notice, ni même console.error — invisible pour
        // l'utilisatrice. Voir renderManuscriptHtml, qui remonte cette
        // liste jusqu'à exportViaNative pour un avertissement explicite.
        missingResources.add(src);
        continue;
      }
      const ext = (file.extension || "png").toLowerCase();
      const buf = preview ? null : await app.vault.readBinary(file);
      const url = buf
        ? `data:${IMAGE_MIME_BY_EXTENSION[ext] || "image/png"};base64,${arrayBufferToBase64(buf)}`
        : preview!.imageUrl(file);
      img.setAttribute("src", url);
      const natural = naturalSizes.get(url) ?? await naturalSizeOf(url);
      preview?.checkCurrent();
      if (preview) naturalSizes.set(url, natural);
      const requested = requestedImageSize(img, natural);
      const { width, height } = requested;
      const caption = realCaption(alt, file);
      if (caption && !img.closest("figure")?.querySelector("figcaption")) {
        // Créés via createEl() : img appartient à container (voir
        // renderManuscriptHtml ci-dessus), détaché du document Obsidian.
        // En HTML5, un <figure> imbriqué dans <p> force la fermeture de <p> à
        // la sérialisation/relecture, séparant les attributs de source et de
        // disposition de l'image. Quand le <p> ne contient que cette image, on
        // promeut donc directement <figure> à sa place en transférant ses attributs.
        const figure = createEl("figure");
        const soloHost = soloImageParagraphOf(img);
        if (soloHost) {
          for (const attr of Array.from(soloHost.attributes ?? [])) {
            figure.setAttribute(attr.name, attr.value);
          }
          soloHost.replaceWith(figure);
        } else {
          img.replaceWith(figure);
        }
        figure.appendChild(img);
        const figcaption = createEl("figcaption");
        figcaption.textContent = caption;
        figure.appendChild(figcaption);
        captions.push(figcaption);
      }
      if (buf) images.set(img, { bytes: new Uint8Array(buf), ext, width, height, caption: stripPandocXrefRawMarkup(caption) });
      else preview?.dimensions.set(img, { width, height });
    } catch (e) {
      preview?.checkCurrent();
      console.error("Feuillets export: image non inlinée", src, e);
      missingResources.add(src);
    }
  }
  return { images, missingResources: Array.from(missingResources), captions };
}

function soloImageParagraphOf(img: HTMLImageElement): HTMLElement | null {
  let host = img.parentElement;
  while (host && host.tagName !== "P") {
    if (host.classList?.contains("internal-embed") || host.tagName === "SPAN") host = host.parentElement;
    else return null;
  }
  if (!host || host.tagName !== "P") return null;
  if (host.querySelectorAll("img").length !== 1) return null;
  return (host.textContent || "").trim() === "" ? host : null;
}

function positiveNumber(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value.replace(/px$/i, "").trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function inlineStyleValue(img: HTMLImageElement, property: string): number | null {
  const style = img.getAttribute("style") || "";
  const match = style.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, "i"));
  return match ? positiveNumber(match[1]) : null;
}

function requestedImageSize(img: HTMLImageElement, natural: ImageDimensions): ImageDimensions {
  const width = positiveNumber(img.getAttribute("width")) ?? inlineStyleValue(img, "width");
  const height = positiveNumber(img.getAttribute("height")) ?? inlineStyleValue(img, "height");
  if (width && height) return { width, height };
  if (width) return { width, height: width * natural.height / natural.width };
  if (height) return { width: height * natural.width / natural.height, height };
  return natural;
}

/** Dimensions réelles d'une image déjà encodée en data: URI — nécessaire
 * pour dimensionner un ImageRun docx sans le déformer. Repli sur une
 * taille raisonnable si le décodage échoue plutôt que de faire échouer
 * tout l'export pour une seule image récalcitrante. */
function naturalSizeOf(dataUri: string): Promise<ImageDimensions> {
  return new Promise((resolve) => {
    const el = new Image();
    el.onload = () => resolve({ width: el.naturalWidth || 400, height: el.naturalHeight || 300 });
    el.onerror = () => resolve({ width: 400, height: 300 });
    el.src = dataUri;
  });
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Retire ce qui n'a de sens que dans l'app (boutons de copie de bloc de
 * code, attributs data-* internes) — le contenu sémantique (titres,
 * paragraphes, gras/italique, listes, citations, références de notes)
 * reste intact. */
function stripObsidianCruft(container: HTMLElement, keepAttribute?: (element: Element, name: string) => boolean): void {
  container
    .querySelectorAll("button, .copy-code-button, .edit-block-button, .callout-icon, .collapse-indicator")
    .forEach((el) => el.remove());
  container.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("data-") && attr.name !== "data-footnote-id"
        && attr.name !== CSL_BIBLIOGRAPHY_ANCHOR_ATTR
        && attr.name !== PAIR_START_ATTR && attr.name !== PAIR_PARTNER_ATTR
        && !keepAttribute?.(el, attr.name)) {
        el.removeAttribute(attr.name);
      }
    }
  });
}
