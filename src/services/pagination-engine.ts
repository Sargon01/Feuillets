import {
  DROP_CAP_CLASS, OPENING_END_ATTR, createDropCapSelector, dropCapTextRange,
  markOpening, measureOpeningLines, needsOpeningMeasurement, openingTreatment,
} from "./export-drop-caps.js";

/**
 * Pagination based on the browser's own layout.  This module deliberately
 * knows nothing about PDF printing or PreviewView: it composes clones in a
 * page-sized DOM box and asks that box whether it overflows.
 */


export type PaginationReservedBottomAreaProvider =
  (bodyNodes: readonly Element[]) => Element | null;

export type PaginationGeometry = {
  widthPx: number;
  heightPx: number;
  fontFamily: string;
  fontSizePt: number;
  lineHeight: number;
  textAlign?: string;
  hyphens?: boolean;
  css?: string;
  columnCount?: number;
  columnGapPt?: number;
  dropCap?: TemplateDropCap;
  /** Politique explicite par niveau ; l'absence conserve le comportement legacy. */
  headingPageBreaks?: Partial<Record<"h1" | "h2" | "h3" | "h4" | "h5" | "h6", boolean>>;
  reservedBottomAreaProvider?: PaginationReservedBottomAreaProvider;
};

export type PaginationPage = {
  bodyNodes: Element[];
  footnoteNodes: Element[];
};

export type CooperativePaginationOptions = {
  shouldAbort?: () => boolean;
  /** Injection réservée aux tests : la production rend la main avec timer 0. */
  yieldToBrowser?: () => Promise<void>;
};

const COOPERATIVE_PAGINATION_BUDGET_MS = 8;

export const FRAGMENT_START_CLASS = "feuillets-pagination-fragment-start";
export const FRAGMENT_CONTINUATION_CLASS = "feuillets-pagination-fragment-continuation";
export const FRAGMENT_CONTINUES_CLASS = "feuillets-pagination-fragment-continues";
export const CONTINUATION_STYLE = { "text-indent": "0", "margin-top": "0" };
export const CONTINUES_JUSTIFY_STYLE = { "text-align-last": "justify" };
export const DOCUMENT_MEDIA_MIN_SCALE = 0.8;
const DOCUMENT_MEDIA_SCALE_PROPERTY = "--feuillets-doc-media-scale";
export const OVERSIZED_IMAGE_MIN_HEIGHT_PX = 96;
const OVERSIZED_IMAGE_SCALE_ITERATIONS = 8;

/** Recherche dichotomique déterministe de la plus grande échelle dans
 * `[minScale, 1]` qui tient dans la boîte de composition. */
export function largestFittingScale(
  fits: (scale: number) => boolean,
  minScale: number,
  iterations = 6
): number | null {
  if (fits(1)) return 1;
  const clampedMin = Math.min(1, Math.max(0, minScale));
  if (!fits(clampedMin)) return null;
  let low = clampedMin;
  let high = 1;
  for (let index = 0; index < iterations; index++) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/** Recherche déterministe de la plus grande échelle qui tient, sans jamais
 * descendre sous la borne documentaire de 80 %. */
export function largestFittingDocumentMediaScale(
  fits: (scale: number) => boolean,
  iterations = 6
): number | null {
  return largestFittingScale(fits, DOCUMENT_MEDIA_MIN_SCALE, iterations);
}

type CompositionPage = {
  content: HTMLElement;
  nodes: Element[];
};

function applyCss(element: HTMLElement, props: Record<string, string>) {
  if (typeof element.setCssProps === "function") {
    element.setCssProps(props);
    return;
  }
  element.setAttribute("style", Object.entries(props).map(([key, value]) => `${key}:${value}`).join(";"));
}

function textNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  const visit = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) nodes.push(child as Text);
      else visit(child);
    }
  };
  visit(root);
  return nodes;
}

function textLength(root: Node): number {
  return textNodes(root).reduce((length, node) => length + (node.nodeValue || "").length, 0);
}

function rangeForTextOffsets(source: Element, start: number, end: number): Range | null {
  const nodes = textNodes(source);
  let cursor = 0;
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;

  for (const node of nodes) {
    const length = (node.nodeValue || "").length;
    if (!startNode && start >= cursor && start <= cursor + length) {
      startNode = node;
      startOffset = start - cursor;
    }
    if (!endNode && end >= cursor && end <= cursor + length) {
      endNode = node;
      endOffset = end - cursor;
      break;
    }
    cursor += length;
  }
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

/** Returns a rich clone of a slice of an element's text, retaining inline DOM. */
export function cloneTextFragment(source: Element, start: number, end: number): Element | null {
  if (end <= start) return null;
  const range = rangeForTextOffsets(source, start, end);
  if (!range) return null;
  const fragment = source.cloneNode(false) as Element;
  let contents: Node;
  if (source.hasAttribute(OPENING_END_ATTR) || source.classList.contains(DROP_CAP_CLASS)) {
    const nodes = textNodes(source);
    const first = range.startContainer as Text;
    const last = nodes[nodes.length - 1];
    if (start === 0) range.setStart(source, 0);
    else if (range.startOffset === first.length) {
      const next = nodes.slice(nodes.indexOf(first) + 1).find((node) => node.length > 0);
      if (next) range.setStart(next, 0);
    }
    if (range.endContainer === last && range.endOffset === last.length) range.setEnd(source, source.childNodes.length);
    contents = range.cloneContents();
    // Range omits the common ancestor itself, for example the <em> around
    // an entire paragraph. Retain its inline context on interior fragments.
    let parent = range.commonAncestorContainer;
    if (parent.nodeType === Node.TEXT_NODE) parent = parent.parentNode!;
    while (parent !== source) {
      const wrapper = parent.cloneNode(false);
      wrapper.appendChild(contents);
      contents = wrapper;
      parent = parent.parentNode!;
    }
    if (start > 0) {
      fragment.classList.remove(DROP_CAP_CLASS);
      fragment.removeAttribute(OPENING_END_ATTR);
    }
  } else contents = range.cloneContents();
  if (start > 0) fragment.removeAttribute("data-source-path");
  fragment.appendChild(contents);
  return fragment;
}

/** Word ranges are the only legal paragraph break candidates for pagination. */
export function wordBoundaries(text: string): Array<{ start: number; end: number }> {
  const boundaries: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(/\S+/gu)) {
    boundaries.push({ start: match.index, end: match.index + match[0].length });
  }
  return boundaries;
}

export function wordPrefixEnds(text: string): number[] {
  return wordBoundaries(text).slice(1).map((word) => word.start);
}

/**
 * A paragraph is splittable text-by-text ONLY when it actually is flowing
 * prose — never when it contains an `<img>` (bare, or wrapped in a
 * `<figure>` alongside a `<figcaption>`, which is exactly what a captioned
 * image renders as — see export-render.ts's `inlineImages()`).
 *
 * `cloneTextFragment()` (below) addresses content purely by character
 * offsets across this node's TEXT NODES (`textLength()`/`rangeForTextOffsets()`).
 * An `<img>` has none of its own: when a captioned image's paragraph didn't
 * fit on the current page and this predicate wrongly allowed it to be
 * text-split, the resulting `Range` was computed entirely from the
 * `<figcaption>`'s text node — the ONLY text node in the whole subtree —
 * and `Range.cloneContents()` never included the sibling `<img>`, which
 * sits outside any character-addressed boundary. The visible symptom: the
 * image silently vanished from the page while its caption text survived as
 * a lone, disconnected line of prose. An uncaptioned embed was never
 * affected (a bare `<img>` has zero text length, so `textLength(node) > 0`
 * was already false and the block was already treated as atomic) — nor was
 * an explicitly-sized wikilink embed, for the same reason (its numeric
 * alias is a size, never a caption — see export-render.ts's `realCaption`).
 *
 * This was never a CSS/template issue: `figure`/`figure img`/`figcaption`
 * rules are byte-identical across every built-in template (see
 * `templateToCss()`, utils/export-templates.ts) — only the Document
 * profile happened to sidestep this bug, by rewrapping the image's block
 * from a `<p>` into a `<div class="feuillets-doc-media-block">`
 * (`composeDocumentMedia()`) before pagination ever saw it, which no longer
 * satisfies `tagName === "p"` below — an accidental side effect, not a
 * deliberate fix. The check here fixes the actual, shared mechanism instead,
 * for every template.
 */
export function canSplit(node: Element): boolean {
  return node.tagName.toLowerCase() === "p" && textLength(node) > 0 && !node.querySelector("img");
}

export function applyFragmentPresentation(
  fragment: Element,
  continuation: boolean,
  continues: boolean,
  textAlign?: string
) {
  const local = /(?:^|\s)feuillets-paragraph-(?:alignment|indent|before|after)-/u.test(fragment.getAttribute?.("class") || "");
  const style = (properties: Record<string, string>): void => {
    if (local) {
      // Preserve local geometry even when the host has no setCssProps helper.
      for (const [key, value] of Object.entries(properties)) (fragment as HTMLElement).style.setProperty(key, value);
    } else applyCss(fragment as HTMLElement, properties);
  };
  fragment.classList.add(continuation ? FRAGMENT_CONTINUATION_CLASS : FRAGMENT_START_CLASS);
  if (continuation) style(CONTINUATION_STYLE);
  if (continues) {
    fragment.classList.add(FRAGMENT_CONTINUES_CLASS);
    if (textAlign === "justify") style(CONTINUES_JUSTIFY_STYLE);
  }
}

function isForcedPage(node: Element, geometry: PaginationGeometry): boolean {
  const tag = node.tagName.toLowerCase();
  if (node.classList.contains("feuillets-frontpage")) return true;
  if (tag < "h1" || tag > "h6") return false;
  const policy = geometry.headingPageBreaks?.[tag as "h1" | "h2" | "h3" | "h4" | "h5" | "h6"];
  return policy ?? (tag === "h1" || tag === "h2");
}

function isFrontPage(node: Element): boolean {
  return node.classList.contains("feuillets-frontpage");
}

function isManualPageBreak(node: Element): boolean {
  return node.classList.contains("feuillets-page-break-before");
}

function isKeepWithNext(node: Element): boolean {
  return node.classList.contains("feuillets-keep-with-next");
}

const MAX_KEEP_WITH_NEXT_CHAIN = 10;

export function keepWithNextGroup(source: Element, following: Element[], geometry: PaginationGeometry): Element[] | null {
  if (!isKeepWithNext(source)) return null;
  const group: Element[] = [source];
  for (let i = 0; i < following.length && group.length < MAX_KEEP_WITH_NEXT_CHAIN; i++) {
    const candidate = following[i];
    if (isManualPageBreak(candidate) || isFrontPage(candidate) || isForcedPage(candidate, geometry)) break;
    group.push(candidate);
    if (!isKeepWithNext(candidate)) break;
  }
  return group.length > 1 ? group : null;
}

function isHeading(node: Element): boolean {
  return /^h[1-6]$/.test(node.tagName.toLowerCase());
}

function isDocumentMediaBlock(node: Element): boolean {
  return node.classList.contains("feuillets-doc-media-block")
    || node.classList.contains("feuillets-document-media-role-pair")
    || node.classList.contains("feuillets-semantic-block-pair");
}

export function documentMediaGroupAfter(heading: Element, following: Element[]): Element[] | null {
  const children = Array.from(heading.children ?? []);
  const boldTitle = heading.tagName.toLowerCase() === "p" && children.length === 1
    && children[0].tagName.toLowerCase() === "strong"
    && heading.textContent?.trim() === children[0].textContent?.trim();
  if (!isHeading(heading) && !boldTitle) return null;
  const first = following[0];
  if (first && isDocumentMediaBlock(first) && !isManualPageBreak(first)) return [heading, first];
  const second = following[1];
  if (first?.tagName.toLowerCase() === "p" && !isManualPageBreak(first) && second && isDocumentMediaBlock(second) && !isManualPageBreak(second)) return [heading, first, second];
  return null;
}

function semanticHeadingGroupAfter(heading: Element, following: Element[]): Element[] | null {
  const first = following[0];
  return isHeading(heading) && first?.classList.contains("feuillets-semantic-role") && !isManualPageBreak(first)
    ? [heading, first] : null;
}

function isLandscapeContextDocumentMedia(node: Element): boolean {
  return isDocumentMediaBlock(node) && node.classList.contains("feuillets-doc-media-landscape-context");
}

function setDocumentMediaScale(node: Element, scale: number): void {
  const current = node.getAttribute("style");
  const declaration = `${DOCUMENT_MEDIA_SCALE_PROPERTY}: ${scale}`;
  node.setAttribute("style", current ? `${current}; ${declaration}` : declaration);
}

function needsDocumentMediaFallback(node: Element): boolean {
  return node.classList.contains("feuillets-doc-media-portrait")
    || node.classList.contains("feuillets-doc-media-landscape-context")
    || node.classList.contains("feuillets-doc-media-side-left")
    || node.classList.contains("feuillets-doc-media-side-right")
    || node.classList.contains("feuillets-document-media-role-pair")
    || node.classList.contains("feuillets-semantic-block-pair");
}

function addClass(node: Element, name: string): void {
  node.className = `${node.className} ${name}`.trim();
}

function applyDocumentMediaStackedFallback(node: Element): void {
  if (node.classList.contains("feuillets-semantic-block-pair")) {
    node.classList.remove("feuillets-semantic-block-pair-side");
    node.classList.add("feuillets-semantic-block-pair-stacked");
    return;
  }
  if (node.classList.contains("feuillets-document-media-role-pair")) {
    node.classList.remove("feuillets-document-media-role-pair-side");
    node.classList.add("feuillets-document-media-role-pair-stacked");
    return;
  }
  addClass(node, "feuillets-doc-media-stacked");
}

function stackedDocumentMediaChildren(node: Element): Element[] {
  if (node.classList.contains("feuillets-document-media-role-pair") || node.classList.contains("feuillets-semantic-block-pair")) {
    return Array.from(node.children).map((child) => child.cloneNode(true) as Element);
  }
  const figure = node.querySelector(".feuillets-doc-media-figure");
  const content = node.querySelector(".feuillets-doc-media-content");
  return [
    ...(figure ? [figure.cloneNode(true) as Element] : []),
    ...(content ? Array.from(content.children).map((child) => child.cloneNode(true) as Element) : []),
  ];
}

type OversizedImageMetric = {
  img: Element;
  baseWidth: number;
  baseHeight: number;
  baseStyle: string | null;
};

type ListOrdinalInfo = {
  isOrdered: boolean;
  isReversed: boolean;
  ordinals: Array<number | null>;
};

function parseHtmlInteger(raw: string | null): number | null {
  if (raw === null) return null;
  const match = /^[ \t\n\f\r]*([+-]?[0-9]+)/u.exec(raw);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function isOversizedImageList(node: Element): boolean {
  const tag = node.tagName.toLowerCase();
  return (tag === "ul" || tag === "ol") && node.children.length > 1 && Boolean(node.querySelector("img"));
}

type SplittableQuestionsCallout = {
  title: Element | null;
  content: Element;
  list: Element;
  beforeList: Element[];
  afterList: Element[];
};

function splittableQuestionsCallout(node: Element): SplittableQuestionsCallout | null {
  if (!node.classList.contains("feuillets-role-questions")) return null;
  const directChildren = Array.from(node.children);
  const content = directChildren.find((child) => child.classList.contains("callout-content")) ?? null;
  if (!content) return null;
  const contentChildren = Array.from(content.children);
  const listIndex = contentChildren.findIndex((child) => {
    const tag = child.tagName.toLowerCase();
    return (tag === "ol" || tag === "ul") && child.children.length > 1;
  });
  if (listIndex < 0) return null;
  const title = directChildren.find((child) => child.classList.contains("callout-title")) ?? null;
  return {
    title,
    content,
    list: contentChildren[listIndex],
    beforeList: contentChildren.slice(0, listIndex),
    afterList: contentChildren.slice(listIndex + 1),
  };
}

type SplittableSemanticCallout = {
  title: Element | null;
  content: Element;
  children: Element[];
};

/** Generalized split fallback strictly for semantic role callouts whose total
 * height exceeds an entire empty page (framed or unframed). Never runs when
 * the block fits on a page. */
function splittableSemanticCallout(node: Element): SplittableSemanticCallout | null {
  if (!node.classList.contains("feuillets-semantic-role")) return null;
  const directChildren = Array.from(node.children);
  const content = directChildren.find((child) => child.classList.contains("callout-content")) ?? null;
  if (!content || content.children.length <= 1) return null;
  const title = directChildren.find((child) => child.classList.contains("callout-title")) ?? null;
  return { title, content, children: Array.from(content.children) };
}

function cloneSemanticCalloutShell(
  callout: Element,
  info: SplittableSemanticCallout,
  isContinuation: boolean,
): { shell: Element; content: Element } {
  const shell = callout.cloneNode(false) as Element;
  if (isContinuation) {
    shell.classList.remove("feuillets-page-break-before", "feuillets-frame-split-top");
    shell.classList.add("feuillets-frame-split-cont");
    shell.removeAttribute("id");
    shell.removeAttribute("data-source-path");
  } else if (info.title) {
    shell.appendChild(info.title.cloneNode(true));
  }
  const content = info.content.cloneNode(false) as Element;
  shell.appendChild(content);
  return { shell, content };
}

function cloneQuestionsCalloutShell(
  callout: Element,
  info: SplittableQuestionsCallout,
  ordinalInfo: ListOrdinalInfo,
  firstItemIndex: number,
  isContinuation: boolean
): { shell: Element; list: Element; content: Element } {
  const shell = callout.cloneNode(false) as Element;
  if (isContinuation) {
    shell.classList.remove("feuillets-page-break-before", "feuillets-frame-split-top");
    shell.classList.add("feuillets-frame-split-cont");
    shell.removeAttribute("id");
    shell.removeAttribute("data-source-path");
  } else if (info.title) {
    shell.appendChild(info.title.cloneNode(true));
  }
  const content = info.content.cloneNode(false) as Element;
  if (!isContinuation) {
    for (const child of info.beforeList) content.appendChild(child.cloneNode(true));
  }
  const list = cloneListShell(info.list, ordinalInfo, firstItemIndex, isContinuation);
  content.appendChild(list);
  shell.appendChild(content);
  return { shell, list, content };
}

function computeListOrdinals(list: Element, items: readonly Element[]): ListOrdinalInfo {
  const isOrdered = list.tagName.toLowerCase() === "ol";
  if (!isOrdered) {
    return { isOrdered: false, isReversed: false, ordinals: items.map(() => null) };
  }
  const isReversed = list.hasAttribute("reversed");
  const liCount = items.reduce((count, child) => count + (child.tagName.toLowerCase() === "li" ? 1 : 0), 0);
  const parsedStart = parseHtmlInteger(list.getAttribute("start"));
  let current = parsedStart !== null ? parsedStart : (isReversed ? liCount : 1);
  const step = isReversed ? -1 : 1;
  const ordinals: Array<number | null> = [];
  for (const item of items) {
    if (item.tagName.toLowerCase() !== "li") {
      ordinals.push(null);
      continue;
    }
    const explicitValue = parseHtmlInteger(item.getAttribute("value"));
    const ordinal = explicitValue !== null ? explicitValue : current;
    ordinals.push(ordinal);
    current = ordinal + step;
  }
  return { isOrdered: true, isReversed, ordinals };
}

function cloneListShell(
  list: Element,
  ordinalInfo: ListOrdinalInfo,
  firstItemIndex: number,
  isContinuation: boolean
): Element {
  const clone = list.cloneNode(false) as Element;
  if (isContinuation) {
    clone.classList.remove("feuillets-page-break-before");
    clone.removeAttribute("id");
    clone.removeAttribute("data-source-path");
  }
  if (ordinalInfo.isOrdered) {
    let firstOrdinal: number | null = null;
    for (let index = firstItemIndex; index < ordinalInfo.ordinals.length; index++) {
      if (ordinalInfo.ordinals[index] !== null) {
        firstOrdinal = ordinalInfo.ordinals[index];
        break;
      }
    }
    if (firstOrdinal !== null && (isContinuation || ordinalInfo.isReversed)) {
      clone.setAttribute("start", String(firstOrdinal));
    }
  }
  return clone;
}

function formatScaledPx(value: number, maxValue: number): string {
  const clamped = Math.min(maxValue, Math.max(1, Math.floor(value * 100) / 100));
  return `${clamped}px`;
}

function measureOversizedImages(block: Element, content: HTMLElement): OversizedImageMetric[] {
  content.appendChild(block);
  try {
    return Array.from(block.querySelectorAll("img")).map((img) => {
      const el = img as HTMLElement;
      const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      const baseWidth = (rect && rect.width > 0 ? rect.width : 0)
        || el.offsetWidth
        || Number.parseFloat(el.getAttribute("width") || "0")
        || 0;
      const baseHeight = (rect && rect.height > 0 ? rect.height : 0)
        || el.offsetHeight
        || Number.parseFloat(el.getAttribute("height") || "0")
        || 0;
      return {
        img,
        baseWidth,
        baseHeight,
        baseStyle: el.getAttribute("style"),
      };
    });
  } finally {
    content.removeChild(block);
  }
}

function applyOversizedImageScale(
  metrics: readonly OversizedImageMetric[],
  scale: number
): void {
  const clampedScale = Math.min(1, Math.max(0, scale));
  for (const metric of metrics) {
    if (metric.baseHeight <= 0) continue;
    const targetHeight = formatScaledPx(metric.baseHeight * clampedScale, metric.baseHeight);
    const sizing = metric.baseWidth > 0
      ? (() => {
        const targetWidth = formatScaledPx(metric.baseWidth * clampedScale, metric.baseWidth);
        return `box-sizing: border-box; width: ${targetWidth}; height: ${targetHeight}; max-width: ${targetWidth}; max-height: ${targetHeight}`;
      })()
      : `box-sizing: border-box; height: ${targetHeight}; max-width: 100%; max-height: ${targetHeight}`;
    const prefix = metric.baseStyle ? metric.baseStyle.replace(/;\s*$/u, "") : "";
    metric.img.setAttribute("style", prefix ? `${prefix}; ${sizing}` : sizing);
  }
}

function restoreOversizedImageStyles(metrics: readonly OversizedImageMetric[]): void {
  for (const metric of metrics) {
    if (metric.baseStyle === null) metric.img.removeAttribute("style");
    else metric.img.setAttribute("style", metric.baseStyle);
  }
}

function styleComposition(content: HTMLElement, geometry: PaginationGeometry) {
  const columnCount = Math.max(1, Math.round(geometry.columnCount ?? 1));
  const props: Record<string, string> = {
    "box-sizing": "border-box",
    width: `${geometry.widthPx}px`,
    height: `${geometry.heightPx}px`,
    overflow: "hidden",
    "font-family": geometry.fontFamily,
    "font-size": `${geometry.fontSizePt}pt`,
    "line-height": String(geometry.lineHeight),
    "text-align": geometry.textAlign || "initial",
    hyphens: geometry.hyphens ? "auto" : "none",
  };
  if (columnCount > 1) {
    props["column-count"] = String(columnCount);
    props["column-gap"] = `${Math.max(0, geometry.columnGapPt ?? 0)}pt`;
    props["column-fill"] = "auto";
  }
  applyCss(content, props);
}

/** Use the same stylesheet and column width as the pagination. Only opening
 * paragraphs are probed and the cooperative path can yield between probes. */
function* composeOpenings(nodes: Element[], geometry: PaginationGeometry, root: HTMLElement | ShadowRoot, config: TemplateDropCap) {
  const select = createDropCapSelector(config);
  const columnCount = Math.max(1, Math.round(geometry.columnCount ?? 1));
  const gapPx = Math.max(0, geometry.columnGapPt ?? 0) * 4 / 3;
  const widthPx = (geometry.widthPx - (columnCount - 1) * gapPx) / columnCount;
  const probe = createDiv({ cls: "pagination-engine-page-content" });
  styleComposition(probe, { ...geometry, widthPx, columnCount: 1 });
  applyCss(probe, { height: "auto" });
  root.appendChild(probe);
  try {
    for (let index = 0; index < nodes.length; index++) {
      const source = nodes[index];
      const opening = select(source);
      if (!opening || !dropCapTextRange(source, opening)) continue;
      let lineCount = config.lines;
      if (needsOpeningMeasurement(source, config)) {
        const ordinary = source.cloneNode(true) as Element;
        probe.replaceChildren(ordinary);
        lineCount = measureOpeningLines(ordinary, config.lines).length;
        yield;
      }
      let treatment = openingTreatment(source, config, lineCount);
      while (treatment) {
        const candidate = source.cloneNode(true) as Element;
        markOpening(candidate, opening, treatment);
        if (treatment.kind === "drop" && (config.shortParagraphs ?? "auto") === "auto") {
          probe.replaceChildren(candidate);
          const lines = measureOpeningLines(candidate, treatment.lines + 1, opening.end);
          const last = lines[lines.length - 1] ?? 0;
          // Avoid leaving a sliver of text beside the bottom of the cap.
          const balanced = lines.length > treatment.lines ||
            (lines.length === treatment.lines && last >= Math.max(...lines) / 5);
          yield;
          if (!balanced) {
            treatment = openingTreatment(source, config, treatment.lines - 1);
            continue;
          }
        }
        nodes[index] = candidate;
        break;
      }
    }
  } finally {
    probe.remove();
  }
}

function overflows(content: HTMLElement): boolean {
  return content.scrollHeight > content.clientHeight || content.scrollWidth > content.clientWidth;
}

/**
 * Wrapper around overflows() that reserves height for a bottom area if a provider exists.
 * The provider returns an Element representing a zone (e.g., footnotes) that should consume
 * space from the content's available height, or null if no area is needed.
 *
 * If the provider exists and returns an Element, we:
 * 1. Measure the Element's actual height in the browser
 * 2. Temporarily reduce content.style.height to account for this reservation
 * 3. Call overflows() with the reduced height
 * 4. Restore content.style.height (in finally)
 *
 * If the provider doesn't exist or returns null, this function behaves identically to overflows().
 */
function overflowsWithReservedBottomArea(
  content: HTMLElement,
  geometry: PaginationGeometry,
  root: HTMLElement | ShadowRoot
): boolean {
  // If no provider, use historical path unchanged
  if (!geometry.reservedBottomAreaProvider) {
    return overflows(content);
  }

  // Get bodyNodes from current content's children
  const bodyNodes = Array.from(content.children);

  // Ask provider for a bottom area
  const bottomArea = geometry.reservedBottomAreaProvider(bodyNodes);

  // If provider returns null, no reservation needed
  if (!bottomArea) {
    return overflows(content);
  }

  // Measure the bottom area in a temporary container
  const tempContainer = createDiv();
  // Use CSS property names for Obsidian's setCssProps, as in styleComposition.
  applyCss(tempContainer, {
    width: `${geometry.widthPx}px`,
    "box-sizing": "border-box",
    "font-family": geometry.fontFamily,
    "font-size": `${geometry.fontSizePt}pt`,
    "line-height": String(geometry.lineHeight),
    "text-align": geometry.textAlign || "initial",
    hyphens: geometry.hyphens ? "auto" : "none",
    "column-count": "1",
    visibility: "hidden",
  });
  root.appendChild(tempContainer);

  tempContainer.appendChild(bottomArea.cloneNode(true));

  let reservedHeight = 0;
  try {
    reservedHeight = tempContainer.scrollHeight;
  } finally {
    root.removeChild(tempContainer);
  }

  // Calculate available height for body
  const availableBodyHeight = Math.max(0, geometry.heightPx - reservedHeight);

  // Save and temporarily modify content height
  const previousHeight = content.style.height;
  content.style.height = `${availableBodyHeight}px`;

  try {
    return overflows(content);
  } finally {
    content.style.height = previousHeight;
  }
}

/**
 * Paginate top-level manuscript blocks.  Overflow is determined solely by
 * scrollHeight/clientHeight or scrollWidth/clientWidth after each candidate
 * is actually laid out. The horizontal check is essential for page-height
 * multi-column composition, which creates an additional column on overflow.
 */
/** Moteur unique. Chaque `yield` suit une mesure de composition DOM. */
function* paginateDomSteps(nodes: Element[], geometry: PaginationGeometry): Generator<void, PaginationPage[], void> {
  const host = createDiv();
  host.setAttribute("aria-hidden", "true");
  applyCss(host, { position: "fixed", left: "-100000px", top: "0", visibility: "hidden", "pointer-events": "none" });
  document.body.appendChild(host);

  const root: HTMLElement | ShadowRoot = typeof host.attachShadow === "function" ? host.attachShadow({ mode: "open" }) : host;
  if (geometry.css && typeof ShadowRoot !== "undefined" && root instanceof ShadowRoot && "adoptedStyleSheets" in root) {
    const stylesheet = new CSSStyleSheet();
    stylesheet.replaceSync(geometry.css);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, stylesheet];
  }

  const pages: CompositionPage[] = [];
  const createPage = (singleColumn = false): CompositionPage => {
    const content = createDiv();
    content.className = "pagination-engine-page-content";
    styleComposition(content, singleColumn ? { ...geometry, columnCount: 1 } : geometry);
    root.appendChild(content);
    const page = { content, nodes: [] };
    pages.push(page);
    return page;
  };
  let page = createPage();

  const appendIfFits = (candidate: Element): boolean => {
    page.content.appendChild(candidate);
    const fits = !overflowsWithReservedBottomArea(page.content, geometry, root);
    page.content.removeChild(candidate);
    return fits;
  };
  const place = (candidate: Element) => {
    page.content.appendChild(candidate);
    page.nodes.push(candidate);
  };
  const retain = (candidate: Element) => { page.nodes.push(candidate); };
  const nextPage = (singleColumn = false) => { page = createPage(singleColumn); };
  const groupFits = (content: HTMLElement, group: Element[], scale = 1): boolean => {
    const copies = group.map((block) => block.cloneNode(true) as Element);
    const media = copies.find(isLandscapeContextDocumentMedia);
    if (media && scale < 1) setDocumentMediaScale(media, scale);
    copies.forEach((copy) => content.appendChild(copy));
    const fits = !overflowsWithReservedBottomArea(content, geometry, root);
    copies.forEach((copy) => copy.remove());
    return fits;
  };
  const groupFitsOnEmptyPage = (group: Element[], scale = 1): boolean => {
    const content = createDiv();
    styleComposition(content, geometry);
    root.appendChild(content);
    const fits = groupFits(content, group, scale);
    content.remove();
    return fits;
  };

  try {
    const pending = [...nodes];
    if (geometry.dropCap?.enabled) yield* composeOpenings(pending, geometry, root, geometry.dropCap);
    while (pending.length) {
      const original = pending.shift();
      if (!original) break;
      if (original.classList.contains("feuillets-csl-bibliography")) {
        pending.unshift(...Array.from(original.children));
        continue;
      }
      const source = original.cloneNode(true) as Element;
      if (isManualPageBreak(source) && page.nodes.length) nextPage();
      const front = isFrontPage(source);
      if (isForcedPage(source, geometry) && page.nodes.length) nextPage(front);
      else if (front) page = createPage(true);

      /* Garde le bloc avec le(s) suivant(s) si keep-with-next est posé, ou le
         titre avec son premier média documentaire / rôle sémantique. Si le
         groupe dépasse une page entière, il revient au flux normal afin de
         toujours privilégier la conservation du contenu sans page blanche. */
      const explicitKeepGroup = keepWithNextGroup(source, pending, geometry);
      if (explicitKeepGroup && page.nodes.length && !groupFits(page.content, explicitKeepGroup)) {
        if (groupFitsOnEmptyPage(explicitKeepGroup)) nextPage();
      } else {
        const mediaGroup = documentMediaGroupAfter(source, pending) ?? semanticHeadingGroupAfter(source, pending);
        if (mediaGroup && page.nodes.length && !groupFits(page.content, mediaGroup)) {
          const media = mediaGroup.find(isLandscapeContextDocumentMedia);
          const scale = media ? largestFittingDocumentMediaScale((value) => groupFits(page.content, mediaGroup, value)) : null;
          if (media && scale !== null && scale < 1) setDocumentMediaScale(media, scale);
          else if (groupFitsOnEmptyPage(mediaGroup)) nextPage();
        }
      }

      let sourceFits = appendIfFits(source);
      yield;
      if (!sourceFits && isLandscapeContextDocumentMedia(source)) {
        const scale = largestFittingDocumentMediaScale((value) => {
          const candidate = source.cloneNode(true) as Element;
          if (value < 1) setDocumentMediaScale(candidate, value);
          return appendIfFits(candidate);
        });
        if (scale !== null && scale < 1) {
          setDocumentMediaScale(source, scale);
          sourceFits = appendIfFits(source);
          yield;
        }
      }
      if (sourceFits) {
        place(source);
        if (front) nextPage();
        continue;
      }

      if (!canSplit(source)) {
        // First retry an indivisible block on an empty page.  Only a block
        // larger than a complete page is marked oversized.
        if (page.nodes.length) {
          nextPage();
          const retryFits = appendIfFits(source);
          yield;
          if (retryFits) {
            place(source);
            if (front) nextPage();
            continue;
          }
          if (needsDocumentMediaFallback(source)) {
            applyDocumentMediaStackedFallback(source);
            const stackedFits = appendIfFits(source);
            yield;
            if (stackedFits) {
              place(source);
              continue;
            }
            const stackedChildren = stackedDocumentMediaChildren(source);
            if (stackedChildren.length) {
              pending.unshift(...stackedChildren);
              continue;
            }
          }
        } else if (needsDocumentMediaFallback(source)) {
          applyDocumentMediaStackedFallback(source);
          const stackedFits = appendIfFits(source);
          yield;
          if (stackedFits) {
            place(source);
            continue;
          }
          const stackedChildren = stackedDocumentMediaChildren(source);
          if (stackedChildren.length) {
            pending.unshift(...stackedChildren);
            continue;
          }
        }
        const tryFitOversizedImages = (block: Element): boolean => {
          const metrics = measureOversizedImages(block, page.content);
          const scalable = metrics.filter((metric) => metric.baseHeight > 0);
          if (scalable.length === 0) return false;
          const minScale = Math.min(
            1,
            Math.max(...scalable.map((metric) => Math.min(1, OVERSIZED_IMAGE_MIN_HEIGHT_PX / metric.baseHeight)))
          );
          const scale = largestFittingScale((value) => {
            applyOversizedImageScale(metrics, value);
            return appendIfFits(block);
          }, minScale, OVERSIZED_IMAGE_SCALE_ITERATIONS);
          if (scale !== null) {
            applyOversizedImageScale(metrics, scale);
            return true;
          }
          restoreOversizedImageStyles(metrics);
          return false;
        };
        // Fallback strictly isolated to image-bearing blocks that still exceed
        // an empty page: split multi-item lists between <li> elements in one
        // linear pass (reusing existing <li> nodes without suffix cloning) so
        // illustrations keep full size when their own item fits on a page.
        if (isOversizedImageList(source)) {
          const items = Array.from(source.children);
          const ordinalInfo = computeListOrdinals(source, items);
          let cursor = 0;
          let isContinuation = false;
          while (cursor < items.length) {
            const chunk = cloneListShell(source, ordinalInfo, cursor, isContinuation);
            page.content.appendChild(chunk);
            let taken = 0;
            while (cursor + taken < items.length) {
              const item = items[cursor + taken];
              chunk.appendChild(item);
              const itemFits = !overflowsWithReservedBottomArea(page.content, geometry, root);
              yield;
              if (!itemFits) {
                chunk.removeChild(item);
                break;
              }
              taken++;
            }
            if (taken > 0) {
              retain(chunk);
              cursor += taken;
              isContinuation = true;
              if (cursor < items.length) nextPage();
              continue;
            }
            // A single list item exceeds an empty page: move it into the shell
            // and scale its images proportionally before falling back.
            page.content.removeChild(chunk);
            chunk.appendChild(items[cursor]);
            let scaled = false;
            if (chunk.querySelector("img")) {
              scaled = tryFitOversizedImages(chunk);
              yield;
            }
            if (!scaled) chunk.setAttribute("data-pagination-oversized", "true");
            place(chunk);
            cursor += 1;
            isContinuation = true;
            if (cursor < items.length || !scaled) nextPage();
          }
          if (front) nextPage();
          continue;
        }
        // Fallback strictly for oversized [!questions] callouts that exceed an
        // empty page: split between <li> items so no question or answer area is
        // silently clipped, keeping numbering continuous via start="N".
        const questionsInfo = splittableQuestionsCallout(source);
        if (questionsInfo) {
          const items = Array.from(questionsInfo.list.children);
          const ordinalInfo = computeListOrdinals(questionsInfo.list, items);
          let cursor = 0;
          let isContinuation = false;
          while (cursor < items.length) {
            const { shell, list, content } = cloneQuestionsCalloutShell(source, questionsInfo, ordinalInfo, cursor, isContinuation);
            page.content.appendChild(shell);
            let taken = 0;
            while (cursor + taken < items.length) {
              const item = items[cursor + taken];
              list.appendChild(item);
              const itemFits = !overflowsWithReservedBottomArea(page.content, geometry, root);
              yield;
              if (!itemFits) {
                list.removeChild(item);
                break;
              }
              taken++;
            }
            if (taken > 0) {
              cursor += taken;
              if (cursor === items.length && questionsInfo.afterList.length) {
                const trailing = questionsInfo.afterList.map((child) => child.cloneNode(true) as Element);
                trailing.forEach((child) => content.appendChild(child));
                const trailingFits = !overflowsWithReservedBottomArea(page.content, geometry, root);
                yield;
                if (!trailingFits) {
                  trailing.forEach((child) => child.remove());
                  pending.unshift(...trailing);
                }
              }
              if (cursor < items.length) shell.classList.add("feuillets-frame-split-top");
              retain(shell);
              isContinuation = true;
              if (cursor < items.length) nextPage();
              continue;
            }
            page.content.removeChild(shell);
            list.appendChild(items[cursor]);
            let scaled = false;
            if (shell.querySelector("img")) {
              scaled = tryFitOversizedImages(shell);
              yield;
            }
            if (!scaled) shell.setAttribute("data-pagination-oversized", "true");
            if (cursor + 1 < items.length) shell.classList.add("feuillets-frame-split-top");
            place(shell);
            cursor += 1;
            isContinuation = true;
            if (cursor < items.length || !scaled) nextPage();
          }
          if (front) nextPage();
          continue;
        }
        // Fallback strictly for oversized semantic role callouts (framed or
        // unframed) that still exceed a complete empty page: split between
        // child blocks of `.callout-content` with visual frame continuity.
        const semanticInfo = splittableSemanticCallout(source);
        if (semanticInfo) {
          const items = semanticInfo.children;
          let cursor = 0;
          let isContinuation = false;
          while (cursor < items.length) {
            const { shell, content } = cloneSemanticCalloutShell(source, semanticInfo, isContinuation);
            page.content.appendChild(shell);
            let taken = 0;
            while (cursor + taken < items.length) {
              const child = items[cursor + taken];
              content.appendChild(child);
              const childFits = !overflowsWithReservedBottomArea(page.content, geometry, root);
              yield;
              if (!childFits) {
                content.removeChild(child);
                break;
              }
              taken++;
            }
            if (taken > 0) {
              cursor += taken;
              if (cursor < items.length) shell.classList.add("feuillets-frame-split-top");
              retain(shell);
              isContinuation = true;
              if (cursor < items.length) nextPage();
              continue;
            }
            page.content.removeChild(shell);
            content.appendChild(items[cursor]);
            let scaled = false;
            if (shell.querySelector("img")) {
              scaled = tryFitOversizedImages(shell);
              yield;
            }
            if (!scaled) shell.setAttribute("data-pagination-oversized", "true");
            if (cursor + 1 < items.length) shell.classList.add("feuillets-frame-split-top");
            place(shell);
            cursor += 1;
            isContinuation = true;
            if (cursor < items.length || !scaled) nextPage();
          }
          if (front) nextPage();
          continue;
        }
        // Proportionally downscale images inside an oversized block from their
        // actual displayed geometry so image, figcaption, margins and reserved
        // footnotes fit together. Never shrink below OVERSIZED_IMAGE_MIN_HEIGHT_PX
        // or enlarge images; restore initial styles untouched if unsolvable.
        if (source.querySelector("img")) {
          const scaled = tryFitOversizedImages(source);
          yield;
          if (scaled) {
            place(source);
            if (front) nextPage();
            continue;
          }
        }
        source.setAttribute("data-pagination-oversized", "true");
        place(source);
        nextPage();
        continue;
      }

      const total = textLength(source);
      // Only the new local alignment class overrides the historical geometry.
      // Cloned fragments keep this class and their pre-measurement inline style.
      const paragraphAlignment = source.getAttribute("class")?.match(/(?:^|\s)feuillets-paragraph-alignment-(left|center|right|justify)(?:\s|$)/u)?.[1] ?? geometry.textAlign;
      let openingEnd = Number(source.getAttribute(OPENING_END_ATTR));
      let start = 0;
      while (start < total) {
        // The complete remaining paragraph is the first and authoritative
        // candidate. Its real composition box alone decides whether it fits.
        const candidate = cloneTextFragment(source, start, total);
        if (!candidate) break;
        applyFragmentPresentation(candidate, start > 0, false, paragraphAlignment);
        page.content.appendChild(candidate);
        const candidateOverflows = overflowsWithReservedBottomArea(page.content, geometry, root);
        yield;
        if (!candidateOverflows) {
          // Keep the exact DOM element which was measured.
          retain(candidate);
          break;
        }
        page.content.removeChild(candidate);

        let fitting: Element | null = null;
        let fittingEnd = start;
        // A prefix ends at the start of the following word: every word stays
        // intact, including an unbreakable word at the page boundary.
        const prefixEnds = wordPrefixEnds(source.textContent?.slice(start) || "");
        for (let index = prefixEnds.length - 1; index >= 0; index--) {
          const end = start + prefixEnds[index];
          if (end < openingEnd) break;
          const prefix = cloneTextFragment(source, start, end);
          if (!prefix) continue;
          applyFragmentPresentation(prefix, start > 0, true, paragraphAlignment);
          page.content.appendChild(prefix);
          const prefixOverflows = overflowsWithReservedBottomArea(page.content, geometry, root);
          yield;
          if (!prefixOverflows) {
            fitting = prefix;
            fittingEnd = end;
            break;
          }
          page.content.removeChild(prefix);
        }

        if (!fitting) {
          if (page.nodes.length) {
            // No complete word fits in the remaining space: retry unchanged.
            nextPage();
            continue;
          }
          if (start === 0 && openingEnd) {
            // A cap that cannot fit even on a fresh page must not cause
            // clipping in very narrow columns or small custom text areas.
            source.classList.remove(DROP_CAP_CLASS);
            openingEnd = 0;
            continue;
          }
          // Even the first word exceeds an empty page. Keep the remaining
          // paragraph once, rather than splitting a word or looping forever.
          const oversized = cloneTextFragment(source, start, total);
          if (!oversized) break;
          applyFragmentPresentation(oversized, start > 0, false, paragraphAlignment);
          oversized.setAttribute("data-pagination-oversized", "true");
          place(oversized);
          break;
        }

        // `fitting` is still in the composition box and already carries the
        // exact continuation/continues presentation used for its measurement.
        retain(fitting);
        start = fittingEnd;
        nextPage();
      }
    }
  } finally {
    host.remove();
  }

  // Empty composition boxes are an implementation detail, never output pages.
  return pages.filter((item) => item.nodes.length > 0).map((item) => ({
    bodyNodes: item.nodes,
    footnoteNodes: []
  }));
}

/** Consommateur historique : le moteur unique est drainé immédiatement. */
export function paginateDom(nodes: Element[], geometry: PaginationGeometry): PaginationPage[] {
  // `paginateDomSteps` effectue chaque mesure `overflows` avant ce drainage.
  const steps = paginateDomSteps(nodes, geometry);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

/** Consommateur Preview : même moteur, avec une restitution régulière du thread. */
export async function paginateDomCooperatively(
  nodes: Element[],
  geometry: PaginationGeometry,
  options: CooperativePaginationOptions = {}
): Promise<PaginationPage[] | null> {
  const steps = paginateDomSteps(nodes, geometry);
  const release = options.yieldToBrowser ?? yieldToBrowser;
  let completed = false;
  let sliceStartedAt = performance.now();
  try {
    for (;;) {
      if (options.shouldAbort?.()) return null;
      const next = steps.next();
      if (next.done) {
        completed = true;
        return next.value;
      }
      if (options.shouldAbort?.()) return null;
      if (performance.now() - sliceStartedAt >= COOPERATIVE_PAGINATION_BUDGET_MS) {
        await release();
        if (options.shouldAbort?.()) return null;
        sliceStartedAt = performance.now();
      }
    }
  } finally {
    if (!completed) steps.return([]);
  }
}
