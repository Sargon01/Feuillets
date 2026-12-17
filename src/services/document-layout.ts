import { parser, Table } from "@lezer/markdown";
import {
  IMAGE_WIDTH_PCT_MAX,
  IMAGE_WIDTH_PCT_MIN,
  resolveLayoutOverride,
  type ImageLayoutProperties,
  type LayoutOverride,
  type ParagraphLayoutProperties,
} from "./layout-store.js";
import { SEMANTIC_ROLE_ALIASES, type SemanticRole } from "../utils/semantic-roles.js";

export const DOCUMENT_LAYOUT_EXPORT_CSS = `
.feuillets-page-break-before {
  break-before: page;
  page-break-before: always;
}
.feuillets-keep-with-next {
  break-after: avoid;
  page-break-after: avoid;
}
.feuillets-answer-line {
  display: block;
  height: 1.55em;
  border-bottom: 0.75pt dotted;
  width: 100%;
  margin-top: 0.25em;
  margin-bottom: 0.70em;
}
.feuillets-answer-space {
  display: block;
  width: 100%;
}
.feuillets-image-has-width img {
  display: block;
  width: var(--feuillets-img-width);
  max-width: 100%;
  height: auto;
  margin-left: auto;
  margin-right: auto;
}
.feuillets-image-align-left { text-align: left; }
.feuillets-image-align-left img { display: block; margin-left: 0; margin-right: auto; }
.feuillets-image-align-center { text-align: center; }
.feuillets-image-align-center img { display: block; margin-left: auto; margin-right: auto; }
.feuillets-image-align-right { text-align: right; }
.feuillets-image-align-right img { display: block; margin-left: auto; margin-right: 0; }
.feuillets-doc-media-side-left {
  display: grid;
  grid-template-columns: minmax(0, var(--feuillets-img-width, 45%)) minmax(0, 1fr);
  gap: 18pt;
  align-items: start;
}
.feuillets-doc-media-side-right {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, var(--feuillets-img-width, 45%));
  gap: 18pt;
  align-items: start;
}
.feuillets-doc-media-side-left .feuillets-doc-media-figure img,
.feuillets-doc-media-side-right .feuillets-doc-media-figure img {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
}
.feuillets-doc-media-side-left.feuillets-doc-media-stacked,
.feuillets-doc-media-side-right.feuillets-doc-media-stacked { display: block; }
.feuillets-doc-media-side-left.feuillets-doc-media-stacked .feuillets-doc-media-figure,
.feuillets-doc-media-side-right.feuillets-doc-media-stacked .feuillets-doc-media-figure { margin-bottom: 1em; }
.feuillets-doc-media-side-left.feuillets-doc-media-stacked .feuillets-doc-media-figure img,
.feuillets-doc-media-side-right.feuillets-doc-media-stacked .feuillets-doc-media-figure img {
  width: var(--feuillets-img-width, 100%);
  margin-left: auto;
  margin-right: auto;
}` + ["left", "center", "right", "justify"].map((alignment) => `
p.feuillets-paragraph-alignment-${alignment} { text-align: ${alignment}; }`).join("")
  + [0, 6, 12, 18].map((amount) => `
p.feuillets-paragraph-indent-${amount} { text-indent: ${amount}pt; }
p.feuillets-paragraph-before-${amount} { margin-top: ${amount}pt; }
p.feuillets-paragraph-after-${amount} { margin-bottom: ${amount}pt; }`).join("");

const PREFIX = "FEUILLETS_LAYOUT_";
const BLOCK_KINDS = new Set(["heading", "hr", "table", "image", "list", "blockquote", "paragraph", "code"]);
const PARAGRAPH_PARSER = parser.configure([Table]);
type BlockKind = "heading" | "hr" | "table" | "image" | "list" | "blockquote" | "paragraph" | "code";
export interface DocumentLayoutBlock { kind: BlockKind; startOffset: number; endOffset: number; startLine: number; endLine: number; role?: SemanticRole | null; questionLineOffset?: number; }

/** Only top-level Markdown paragraphs can receive typography overrides.
 * The parser excludes lazy list continuations, HTML and indented code, which
 * the existing line classifier deliberately does not fully interpret. */
export function isOrdinaryLayoutParagraph(markdown: string, block: Pick<DocumentLayoutBlock, "kind" | "startOffset" | "endOffset">): boolean {
  if (block.kind !== "paragraph" && block.kind !== "table") return false;
  if (/^\s{0,3}(?:\[\^[^\]]+\]:|\$\$|%%)/u.test(markdown.slice(block.startOffset, block.endOffset))) return false;
  return PARAGRAPH_PARSER.parse(markdown).topNode.getChildren("Paragraph").some((node) =>
    node.from >= block.startOffset && /^ {0,3}$/u.test(markdown.slice(block.startOffset, node.from)) && node.to === block.endOffset
  );
}

function lineRanges(markdown: string): Array<{ text: string; start: number; end: number }> {
  const result: Array<{ text: string; start: number; end: number }> = [];
  let start = 0;
  for (const part of markdown.split("\n")) {
    const end = start + part.length;
    result.push({ text: part, start, end });
    start = end + 1;
  }
  return result;
}

function roleOf(line: string): SemanticRole | null {
  const match = line.match(/^\s*>\s*\[!([A-Za-z0-9_-]+)\]/u);
  return match ? SEMANTIC_ROLE_ALIASES[match[1].toLowerCase()] || null : null;
}

const TABLE_DELIMITER_LINE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/u;

function isTableDelimiterLine(line: string): boolean {
  return line.includes("|") && TABLE_DELIMITER_LINE.test(line);
}

function tableLineIndices(lines: readonly { text: string }[]): Set<number> {
  const indices = new Set<number>();
  let frontmatter = lines[0]?.text.trim() === "---";
  let fence: "```" | "~~~" | null = null;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text;
    if (frontmatter) { if (text.trim() === "---" && i > 0) frontmatter = false; continue; }
    const fenceMatch = text.match(/^\s*(`{3,}|~{3,})/u);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0] === "`" ? "```" : "~~~";
      else if (fence[0] === fenceMatch[1][0] && fenceMatch[1].length >= 3 && new RegExp(`^\\s*${fence[0]}{3,}\\s*$`).test(text)) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (text.includes("|") && i + 1 < lines.length && isTableDelimiterLine(lines[i + 1].text)) {
      indices.add(i);
      indices.add(i + 1);
      let row = i + 2;
      while (row < lines.length && lines[row].text.trim() !== "" && lines[row].text.includes("|")) {
        indices.add(row);
        row++;
      }
      i = row - 1;
    }
  }
  return indices;
}

function classify(line: string, inFence: boolean, isTableLine: boolean): BlockKind | "blank" | "frontmatter" {
  if (line.trim() === "") return "blank";
  if (inFence) return "code";
  if (/^\s{0,3}#{1,6}(?:\s|$)/u.test(line)) return "heading";
  if (/^\s{0,3}(?:(?:-\s*){3,}|(?:_\s*){3,}|(?:\*\s*){3,})$/u.test(line)) return "hr";
  if (/^\s*[-+*]\s+|^\s*\d+[.)]\s+/u.test(line)) return "list";
  if (/^\s*>/.test(line)) return "blockquote";
  if (/^\s*!\[\[[^\]]+\]\]\s*$/.test(line) || /^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) return "image";
  if (isTableLine) return "table";
  return "paragraph";
}

export function documentLayoutBlocks(markdown: string): DocumentLayoutBlock[] {
  const lines = lineRanges(markdown);
  const tableLines = tableLineIndices(lines);
  const blocks: DocumentLayoutBlock[] = [];
  let frontmatter = lines[0]?.text.trim() === "---";
  let fence: "```" | "~~~" | null = null;
  let current: { kind: BlockKind; start: number; end: number; startLine: number; endLine: number } | null = null;
  const flush = () => { if (current) { blocks.push({ kind: current.kind, startOffset: current.start, endOffset: current.end, startLine: current.startLine, endLine: current.endLine }); current = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (frontmatter) { if (line.text.trim() === "---" && i > 0) frontmatter = false; continue; }
    const fenceMatch = line.text.match(/^\s*(`{3,}|~{3,})/u);
    const insideFence = fence !== null;
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0] === "`" ? "```" : "~~~";
      else if (fence[0] === fenceMatch[1][0] && fenceMatch[1].length >= 3 && new RegExp(`^\\s*${fence[0]}{3,}\\s*$`).test(line.text)) fence = null;
    }
    const kind = classify(line.text, insideFence || fence !== null || !!fenceMatch, tableLines.has(i));
    if (kind === "blank") { flush(); continue; }
    if (!BLOCK_KINDS.has(kind)) { flush(); continue; }
    const structural = kind as BlockKind;
    const canMerge = current && ((structural === current.kind && ["paragraph", "list", "blockquote", "table", "code"].includes(structural)));
    if (!canMerge) { flush(); current = { kind: structural, start: line.start, end: line.end, startLine: i, endLine: i }; }
    else if (current) { current.end = line.end; current.endLine = i; }
  }
  flush();
  for (const block of blocks) {
    if (block.kind === "blockquote") block.role = roleOf(lines[block.startLine].text);
    if (block.role === "questions") {
      for (let i = block.startLine; i <= block.endLine; i++) {
        if (/^\s*>\s*\d+[.)]\s+/u.test(lines[i].text)) { block.questionLineOffset = lines[i].start; break; }
      }
    }
  }
  return blocks;
}

function blockAt(blocks: DocumentLayoutBlock[], start: number, end: number): DocumentLayoutBlock | null {
  return blocks.find((block) => block.startOffset === start && block.endOffset === end) || null;
}

function markerFor(override: LayoutOverride): string | null {
  switch (override.kind) {
    case "answer-lines": return `${PREFIX}ANSWER_LINES_${override.lines}`;
    case "answer-space": return `${PREFIX}ANSWER_SPACE_${override.amount}_${override.unit.toUpperCase()}`;
    case "page-break-before": return `${PREFIX}PAGE_BREAK_BEFORE`;
    case "keep-with-next": return `${PREFIX}KEEP_WITH_NEXT`;
    case "image-layout": return [
      override.widthPct !== undefined ? `${PREFIX}IMAGE_WIDTH_${override.widthPct}PCT` : "",
      override.alignment !== undefined ? `${PREFIX}IMAGE_ALIGN_${override.alignment.toUpperCase()}` : "",
      override.placement !== undefined ? `${PREFIX}IMAGE_PLACEMENT_${override.placement.replace("-", "_").toUpperCase()}` : "",
    ].filter(Boolean).join("\n\n");
    case "paragraph-layout": return [
      override.alignment !== undefined ? `${PREFIX}PARAGRAPH_ALIGNMENT_${override.alignment.toUpperCase()}` : "",
      override.firstLineIndentPt !== undefined ? `${PREFIX}PARAGRAPH_INDENT_${override.firstLineIndentPt}` : "",
      override.spacingBeforePt !== undefined ? `${PREFIX}PARAGRAPH_BEFORE_${override.spacingBeforePt}` : "",
      override.spacingAfterPt !== undefined ? `${PREFIX}PARAGRAPH_AFTER_${override.spacingAfterPt}` : "",
    ].filter(Boolean).join("\n\n");
    default: return null;
  }
}

export function injectDocumentLayoutMarkers(
  markdown: string, overrides: LayoutOverride[], replacements: readonly { from: number; to: number; text: string }[] = [],
): string {
  const blocks = documentLayoutBlocks(markdown);
  const insertions: Array<{ offset: number; end?: number; text: string; order: number }> = [];
  for (const override of overrides) {
    const resolved = resolveLayoutOverride(override, markdown);
    if (!resolved) continue;
    const marker = markerFor(override);
    if (!marker) continue;
    if (override.kind === "answer-lines" || override.kind === "answer-space") {
      const start = resolved.start;
      const lineEnd = markdown.indexOf("\n", start) === -1 ? markdown.length : markdown.indexOf("\n", start);
      insertions.push({ offset: lineEnd, text: ` ${marker}`, order: 3 });
    } else {
      const target = blockAt(blocks, resolved.start, resolved.end);
      if (!target || ((override.kind === "page-break-before" || override.kind === "keep-with-next") && target.kind === "code" && target.startOffset < resolved.start)) continue;
      if (override.kind === "paragraph-layout" && !isOrdinaryLayoutParagraph(markdown, target)) continue;
      if (override.kind === "image-layout" && target.kind !== "image") continue;
      const order = override.kind === "page-break-before" ? 0 : override.kind === "keep-with-next" ? 1 : 2;
      insertions.push({ offset: target.startOffset, text: `${marker}\n\n`, order });
    }
  }
  for (const replacement of replacements) insertions.push({ offset: replacement.from, end: replacement.to, text: replacement.text, order: -1 });
  insertions.sort((a, b) => b.offset - a.offset || a.order - b.order);
  let result = markdown;
  for (const insertion of insertions) result = result.slice(0, insertion.offset) + insertion.text + result.slice(insertion.end ?? insertion.offset);
  return result;
}

/** The complete, deliberately punctuation-free in-memory protocol. */
const DOCUMENT_MARKER = /FEUILLETS_LAYOUT_(?:ANSWER_LINES_\d+|ANSWER_SPACE_\d+_(?:LH|MM)|PAGE_BREAK_BEFORE|KEEP_WITH_NEXT|IMAGE_WIDTH_\d+PCT|IMAGE_ALIGN_(?:LEFT|CENTER|RIGHT)|IMAGE_PLACEMENT_(?:STACKED|SIDE_LEFT|SIDE_RIGHT)|PARAGRAPH_ALIGNMENT_(?:LEFT|CENTER|RIGHT|JUSTIFY)|PARAGRAPH_(?:INDENT|BEFORE|AFTER)_\d+)/gu;

const PARAGRAPH_CLASSES = {
  alignment: "feuillets-paragraph-alignment-",
  firstLineIndentPt: "feuillets-paragraph-indent-",
  spacingBeforePt: "feuillets-paragraph-before-",
  spacingAfterPt: "feuillets-paragraph-after-",
} as const;

const IMAGE_CLASSES = {
  widthPct: "feuillets-image-width-",
  alignment: "feuillets-image-align-",
  placement: "feuillets-image-placement-",
} as const;

export function imageLayoutPropertiesOf(element: { getAttribute(name: string): string | null }): ImageLayoutProperties {
  const result: ImageLayoutProperties = {};
  for (const name of (element.getAttribute("class") || "").split(/\s+/u)) {
    if (name.startsWith(IMAGE_CLASSES.widthPct)) {
      const value = name.slice(IMAGE_CLASSES.widthPct.length);
      const parsed = Number(value);
      if (/^\d+$/u.test(value) && Number.isInteger(parsed) && parsed >= IMAGE_WIDTH_PCT_MIN && parsed <= IMAGE_WIDTH_PCT_MAX) {
        result.widthPct = parsed;
      }
    } else if (name.startsWith(IMAGE_CLASSES.alignment)) {
      const value = name.slice(IMAGE_CLASSES.alignment.length);
      if (value === "left" || value === "center" || value === "right") result.alignment = value;
    } else if (name.startsWith(IMAGE_CLASSES.placement)) {
      const value = name.slice(IMAGE_CLASSES.placement.length);
      if (value === "stacked" || value === "side-left" || value === "side-right") result.placement = value;
    }
  }
  return result;
}

/** Classes survive the common DOM cleanup and serialization into EPUB.
 * Exporters read only the declared local properties, never computed defaults. */
export function paragraphLayoutPropertiesOf(element: { getAttribute(name: string): string | null }): ParagraphLayoutProperties {
  const result: ParagraphLayoutProperties = {};
  for (const name of (element.getAttribute("class") || "").split(/\s+/u)) {
    if (name.startsWith(PARAGRAPH_CLASSES.alignment)) {
      const value = name.slice(PARAGRAPH_CLASSES.alignment.length);
      if (value === "left" || value === "center" || value === "right" || value === "justify") result.alignment = value;
    }
    for (const key of ["firstLineIndentPt", "spacingBeforePt", "spacingAfterPt"] as const) {
      if (!name.startsWith(PARAGRAPH_CLASSES[key])) continue;
      const value = name.slice(PARAGRAPH_CLASSES[key].length);
      const number = Number(value);
      if (/^\d+$/u.test(value) && Number.isSafeInteger(number)) result[key] = number;
    }
  }
  return result;
}

function markerTextNodes(root: Element): Array<{ node: Text; parent: HTMLElement; block: HTMLElement }> {
  const out: Array<{ node: Text; parent: HTMLElement; block: HTMLElement }> = [];
  const walker = root.ownerDocument?.createTreeWalker(root, 4);
  if (!walker) return out;
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    let block = parent;
    while (block?.parentElement && block.parentElement !== root) block = block.parentElement;
    if (parent && block && node.nodeValue && DOCUMENT_MARKER.test(node.nodeValue)) out.push({ node: node as Text, parent, block });
    DOCUMENT_MARKER.lastIndex = 0;
    node = walker.nextNode();
  }
  return out;
}

export function isLayoutMarkerOnlyBlock(block: Element): boolean {
  const tag = block.tagName?.toLowerCase();
  if (tag === "hr" || tag === "img") return false;
  if (block.querySelector("img, video, svg, table, hr, ol, ul, blockquote, h1, h2, h3, h4, h5, h6")) return false;
  DOCUMENT_MARKER.lastIndex = 0;
  return (block.textContent || "").replace(DOCUMENT_MARKER, "").trim() === "";
}

function isRenderableLayoutBlock(candidate: Element): boolean {
  if (isLayoutMarkerOnlyBlock(candidate)) return false;
  if (candidate.textContent?.trim()) return true;
  const tag = candidate.tagName?.toLowerCase();
  return tag === "hr" || tag === "img" || Boolean(candidate.querySelector("img, svg, table, hr"));
}

function followingRealBlocks(root: Element, block: Element): Element[] {
  const children = Array.from(root.children);
  const index = children.indexOf(block);
  return index < 0 ? [] : children.slice(index + 1).filter(isRenderableLayoutBlock);
}

export function nextRealLayoutBlock(root: Element, block: Element): Element | null { return followingRealBlocks(root, block)[0] || null; }

function nextQuestionItem(parent: HTMLElement): HTMLElement | null {
  const li = parent.closest("li");
  if (!li || !li.closest(".feuillets-role-questions, [data-callout='questions']")) return null;
  return li;
}

function applyToken(root: HTMLElement, block: HTMLElement, parent: HTMLElement, marker: string): void {
  const paragraph = marker.match(/^FEUILLETS_LAYOUT_PARAGRAPH_(ALIGNMENT|INDENT|BEFORE|AFTER)_([A-Z]+|\d+)$/u);
  if (paragraph) {
    const target = nextRealLayoutBlock(root, block);
    if (!(target instanceof HTMLElement) || target.tagName !== "P") return;
    const keys = { ALIGNMENT: "alignment", INDENT: "firstLineIndentPt", BEFORE: "spacingBeforePt", AFTER: "spacingAfterPt" } as const;
    const kind = paragraph[1] as keyof typeof keys;
    const value = paragraph[2].toLowerCase();
    target.classList.add(`${PARAGRAPH_CLASSES[keys[kind]]}${value}`);
    const css = { ALIGNMENT: "text-align", INDENT: "text-indent", BEFORE: "margin-top", AFTER: "margin-bottom" } as const;
    target.style.setProperty(css[kind], kind === "ALIGNMENT" ? value : `${value}pt`);
    return;
  }
  if (marker === `${PREFIX}PAGE_BREAK_BEFORE`) {
    nextRealLayoutBlock(root, block)?.classList.add("feuillets-page-break-before");
    return;
  }
  if (marker === `${PREFIX}KEEP_WITH_NEXT`) {
    nextRealLayoutBlock(root, block)?.classList.add("feuillets-keep-with-next");
    return;
  }
  const imageWidth = marker.match(/^FEUILLETS_LAYOUT_IMAGE_WIDTH_(\d+)PCT$/u);
  if (imageWidth) {
    const target = nextRealLayoutBlock(root, block);
    const widthPct = Number(imageWidth[1]);
    if (target instanceof HTMLElement && (target.tagName === "IMG" || Boolean(target.querySelector("img"))) && widthPct >= IMAGE_WIDTH_PCT_MIN && widthPct <= IMAGE_WIDTH_PCT_MAX) {
      target.classList.add("feuillets-image-has-width", `${IMAGE_CLASSES.widthPct}${widthPct}`);
      target.style.setProperty("--feuillets-img-width", `${widthPct}%`);
    }
    return;
  }
  const imageAlign = marker.match(/^FEUILLETS_LAYOUT_IMAGE_ALIGN_(LEFT|CENTER|RIGHT)$/u);
  if (imageAlign) {
    const target = nextRealLayoutBlock(root, block);
    if (target instanceof HTMLElement && (target.tagName === "IMG" || Boolean(target.querySelector("img")))) {
      target.classList.add(`${IMAGE_CLASSES.alignment}${imageAlign[1].toLowerCase()}`);
    }
    return;
  }
  const imagePlacement = marker.match(/^FEUILLETS_LAYOUT_IMAGE_PLACEMENT_(STACKED|SIDE_LEFT|SIDE_RIGHT)$/u);
  if (imagePlacement) {
    const target = nextRealLayoutBlock(root, block);
    if (target instanceof HTMLElement && (target.tagName === "IMG" || Boolean(target.querySelector("img")))) {
      target.classList.add(`${IMAGE_CLASSES.placement}${imagePlacement[1].toLowerCase().replace("_", "-")}`);
    }
    return;
  }
  if (marker.startsWith(`${PREFIX}ANSWER_`)) {
    const li = nextQuestionItem(parent);
    if (li) addAnswer(li, marker);
  }
}

function addAnswer(li: HTMLElement, marker: string): void {
  li.querySelectorAll(":scope > .feuillets-answer-line, :scope > .feuillets-answer-space").forEach((el) => el.remove());
  li.classList.add("feuillets-answer-custom");
  const lines = marker.match(/^FEUILLETS_LAYOUT_ANSWER_LINES_(\d+)$/u);
  if (lines) { for (let i = 0; i < Number(lines[1]); i++) li.appendChild(createSpan({ cls: "feuillets-answer-line" })); return; }
  const space = marker.match(/^FEUILLETS_LAYOUT_ANSWER_SPACE_(\d+)_(LH|MM)$/u);
  if (space) { const el = createSpan({ cls: "feuillets-answer-space" }); el.setAttribute("style", `height: ${space[1]}${space[2].toLowerCase()};`); li.appendChild(el); }
}

function applyDefaultAnswers(root: HTMLElement): void {
  root.querySelectorAll(".feuillets-role-questions, [data-callout='questions']").forEach((role) => {
    role.querySelectorAll("li").forEach((li) => {
      if (li.parentElement?.tagName !== "OL" || li.parentElement.parentElement?.closest("li")) return;
      if (li.classList.contains("feuillets-answer-custom")) return;
      li.classList.add("feuillets-answer-custom");
      for (let i = 0; i < 2; i++) li.appendChild(createSpan({ cls: "feuillets-answer-line" }));
    });
  });
}

export function applyDocumentLayoutMarkers(root: HTMLElement): number {
  const collected = markerTextNodes(root);
  let applied = 0;
  for (const entry of collected) {
    DOCUMENT_MARKER.lastIndex = 0;
    for (const marker of entry.node.nodeValue?.match(DOCUMENT_MARKER) || []) {
      applyToken(root, entry.block, entry.parent, marker);
      applied++;
    }
  }
  for (const entry of collected) {
    DOCUMENT_MARKER.lastIndex = 0;
    entry.node.nodeValue = (entry.node.nodeValue || "").replace(DOCUMENT_MARKER, "");
  }
  const markerBlocks = new Set(collected.map((entry) => entry.block));
  for (const child of markerBlocks) if (isLayoutMarkerOnlyBlock(child)) child.remove();
  applyDefaultAnswers(root);
  return applied;
}

/** Translates `FEUILLETS_LAYOUT_IMAGE_WIDTH_<N>PCT` markers preceding a
 * Markdown image line into Pandoc `{width=N%}` attributes, then strips all
 * remaining internal `FEUILLETS_LAYOUT_*` markers so none leak into Pandoc. */
export function applyPandocDocumentLayoutMarkers(markdown: string): string {
  if (!markdown.includes(PREFIX)) return markdown;
  const translated = markdown.replace(
    /^[ \t]*FEUILLETS_LAYOUT_IMAGE_WIDTH_(\d+)PCT[ \t]*(?:\r?\n)+(?:[ \t]*FEUILLETS_LAYOUT_[A-Z0-9_]+[ \t]*(?:\r?\n)+)*([ \t]*!\[[^\]]*\]\((?:<[^>]+>|[^)\n]+)\))([ \t]*\{[^}\n]*\})?[ \t]*$/gmu,
    (_full, pct: string, imageSyntax: string, existingAttrs?: string) => {
      const value = Number(pct);
      if (!Number.isInteger(value) || value < IMAGE_WIDTH_PCT_MIN || value > IMAGE_WIDTH_PCT_MAX) return `${imageSyntax}${existingAttrs ?? ""}`;
      if (!existingAttrs) return `${imageSyntax}{width=${value}%}`;
      const inner = existingAttrs.trim().slice(1, -1).trim();
      const updated = /\bwidth\s*=\s*\S+/u.test(inner)
        ? inner.replace(/\bwidth\s*=\s*\S+/u, `width=${value}%`)
        : `${inner ? `${inner} ` : ""}width=${value}%`;
      return `${imageSyntax}{${updated}}`;
    },
  );
  return stripDocumentLayoutMarkers(translated);
}

/** Removes any in-memory `FEUILLETS_LAYOUT_*` markers from Markdown text
 * (used by text-based exports such as Pandoc so internal tokens never leak). */
export function stripDocumentLayoutMarkers(markdown: string): string {
  if (!markdown.includes(PREFIX)) return markdown;
  const cleaned = markdown
    .replace(/^[ \t]*FEUILLETS_LAYOUT_(?:PAGE_BREAK_BEFORE|KEEP_WITH_NEXT|IMAGE_WIDTH_\d+PCT|IMAGE_ALIGN_(?:LEFT|CENTER|RIGHT)|IMAGE_PLACEMENT_(?:STACKED|SIDE_LEFT|SIDE_RIGHT)|PARAGRAPH_ALIGNMENT_(?:LEFT|CENTER|RIGHT|JUSTIFY)|PARAGRAPH_(?:INDENT|BEFORE|AFTER)_\d+)[ \t]*(?:\r?\n){1,2}/gmu, "")
    .replace(/[ \t]*FEUILLETS_LAYOUT_(?:ANSWER_LINES_\d+|ANSWER_SPACE_\d+_(?:LH|MM))/gu, "");
  DOCUMENT_MARKER.lastIndex = 0;
  return cleaned.replace(DOCUMENT_MARKER, "");
}

export function hasRemainingDocumentLayoutMarker(root: HTMLElement): boolean { return markerTextNodes(root).length > 0 || root.textContent?.includes(PREFIX) === true; }
