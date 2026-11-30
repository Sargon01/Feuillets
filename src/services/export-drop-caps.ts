import { CSL_BIBLIOGRAPHY_ANCHOR_ATTR } from "./csl-bibliography-anchor.js";

export const DROP_CAP_CLASS = "feuillets-drop-cap";
export const DROP_CAP_EXCLUDED_CLASS = "feuillets-drop-cap-excluded";
const NATIVE_CAP_CLASS = "feuillets-drop-cap-native";
const FLOAT_CAP_CLASS = "feuillets-drop-cap-float";
const GLYPH_CLASS = "feuillets-drop-cap-glyph";
export const RAISED_GLYPH_CLASS = "feuillets-drop-cap-raised-glyph";
export const RAISED_GLYPH_END_CLASS = "feuillets-drop-cap-raised-glyph-end";
export const SMALL_CAPS_CLASS = "feuillets-opening-small-caps";
export const OPENING_END_ATTR = "data-feuillets-opening-end";
const DROP_LINES_ATTR = "data-feuillets-drop-lines";
const TECHNICAL_INLINE = "br, wbr, code, kbd, samp, sub, sup, .footnote-ref, .feuillets-csl-citation, [dir=rtl i]";

export type DropCapOpening = { start: number; end: number };
export type OpeningTreatment = { kind: "drop"; lines: number } | { kind: "raised" } | { kind: "small-caps" };

/** Offsets are UTF-16, as in DOM Range and the pagination source map. */
export function dropCapOpening(text: string): DropCapOpening | null {
  const match = /^\s*(?:\p{P}\s*)*(\p{L}\p{M}*)/u.exec(text);
  if (!match || !/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(match[1])) return null;
  return { start: match[0].length - match[1].length, end: match[0].length };
}

/** A run of titles (including subtitles) can arm one opening paragraph.
 * Empty paragraphs and intervening non-prose are transparent. Breaks,
 * front matter and generated bibliographies end the run. */
export function createDropCapSelector(config: TemplateDropCap) {
  let pending = false;
  return (block: Element | null): DropCapOpening | null => {
    if (!block || block.matches(`hr, .feuillets-frontpage, .feuillets-csl-bibliography, [${CSL_BIBLIOGRAPHY_ANCHOR_ATTR}], .${DROP_CAP_EXCLUDED_CLASS}`)) {
      pending = false;
      return null;
    }
    if (block.classList.contains("feuillets-page-break-before")) pending = false;
    const tag = block.tagName.toUpperCase();
    if (tag === "H1" || tag === "H2") {
      pending ||= tag === "H1" ? config.afterH1 : config.afterH2;
      return null;
    }
    if (!pending || tag !== "P" || block.matches(
      ".pdf-author-title, [data-fp-role], .feuillets-csl-bibliography-entry, .feuillets-answer-line, .feuillets-answer-space",
    ) || block.querySelector("img, svg, figure, video, audio, math, .math, .internal-embed")) return null;
    const text = block.textContent ?? "";
    if (!text.trim()) return null;
    pending = false;
    if (block.closest('[dir="rtl" i]')) return null;
    return dropCapOpening(text);
  };
}

/** Locate the opening before any inline object with its own text semantics.
 * The prefix can cross spans, but cannot cross a reference, code or a break. */
export function dropCapTextRange(block: Element, opening: DropCapOpening): Range | null {
  const doc = block.ownerDocument;
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE && (node as Element).matches(TECHNICAL_INLINE)) return null;
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const text = node as Text;
    const end = offset + text.length;
    if (opening.start >= offset && opening.start < end) range.setStart(text, opening.start - offset);
    if (opening.end <= end) {
      range.setEnd(text, opening.end - offset);
      return range;
    }
    offset = end;
  }
  return null;
}

/** Split a rendered copy at the opening, retaining the inline ancestors on
 * each side. The letter's live Range tracks the first extraction. */
export function extractDropCap(block: Element, letter: Range) {
  const prefix = letter.cloneRange();
  prefix.setStart(block, 0);
  prefix.setEnd(letter.startContainer, letter.startOffset);
  const leading = prefix.extractContents();
  const glyph = letter.cloneRange();
  glyph.setStart(block, 0);
  return { leading, glyph: glyph.extractContents() };
}

function isDialogue(block: Element): boolean {
  return /^\s*[—–]/u.test(block.textContent ?? "");
}

export function needsOpeningMeasurement(block: Element, config: TemplateDropCap): boolean {
  return config.kind !== "raised" && !isDialogue(block);
}

export function openingTreatment(block: Element, config: TemplateDropCap, lineCount: number): OpeningTreatment | null {
  if (isDialogue(block)) return config.dialogue === "none" ? null : { kind: "small-caps" };
  if (config.kind === "raised") return { kind: "raised" };
  if (lineCount >= config.lines) return { kind: "drop", lines: config.lines };
  switch (config.shortParagraphs) {
    case "none": return null;
    case "small-caps": return { kind: "small-caps" };
    case "raised": return { kind: "raised" };
    default: return lineCount < 2 ? { kind: "raised" } : { kind: "drop", lines: lineCount };
  }
}

function openingTextNodes(block: Element) {
  const nodes: { text: Text; start: number; ordinary: boolean }[] = [];
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let start = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    nodes.push({ text, start, ordinary: !text.parentElement?.closest(TECHNICAL_INLINE) });
    start += text.length;
  }
  return nodes;
}

function wrapOpeningText(nodes: ReturnType<typeof openingTextNodes>, start: number, end: number, cls: string) {
  let last: HTMLSpanElement | undefined;
  for (const { text, start: offset, ordinary } of nodes) {
    const from = Math.max(0, start - offset);
    const to = Math.min(text.length, end - offset);
    if (!ordinary || from >= to) continue;
    if (to < text.length) text.splitText(to);
    const part = from ? text.splitText(from) : text;
    const span = createSpan({ cls });
    part.replaceWith(span);
    span.appendChild(part);
    last = span;
  }
  return last;
}

/** Operates on a rendered copy. Text offsets remain valid for source mapping. */
export function markOpening(block: Element, opening: DropCapOpening, treatment: OpeningTreatment): boolean {
  const letter = dropCapTextRange(block, opening);
  if (!letter) return false;
  block.classList.add(DROP_CAP_CLASS);
  block.setAttribute(OPENING_END_ATTR, String(opening.end));

  if (treatment.kind === "small-caps") {
    const nodes = openingTextNodes(block);
    const prose = nodes.map(({ text, ordinary }) => ordinary ? text.data : " ".repeat(text.length)).join("");
    // Apostrophes and hyphens inside a word are part of that word; an
    // introductory dash and technical references are outside the count.
    const words = prose.slice(opening.start).matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’\-‐‑][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu);
    let end = opening.end;
    let count = 0;
    for (const word of words) {
      end = opening.start + word.index + word[0].length;
      if (++count === 3) break;
    }
    wrapOpeningText(nodes, opening.end, end, SMALL_CAPS_CLASS);
    block.setAttribute(OPENING_END_ATTR, String(end));
    return true;
  }
  if (treatment.kind === "raised") {
    wrapOpeningText(openingTextNodes(block), opening.start, opening.end, RAISED_GLYPH_CLASS)?.classList.add(RAISED_GLYPH_END_CLASS);
    return true;
  }

  block.setAttribute(DROP_LINES_ATTR, String(treatment.lines));
  const text = block.textContent ?? "";
  if (block.ownerDocument.defaultView?.CSS.supports("initial-letter", "2") && opening.start === 0
    && letter.startContainer === block.firstChild && !/^\p{P}/u.test(text.slice(opening.end))) {
    block.classList.add(NATIVE_CAP_CLASS);
    return true;
  }

  const openingParts = extractDropCap(block, letter);
  const cap = createSpan({ cls: FLOAT_CAP_CLASS });
  if (openingParts.leading.textContent) {
    const leading = createSpan();
    leading.appendChild(openingParts.leading);
    cap.appendChild(leading);
  }
  const glyph = createSpan({ cls: GLYPH_CLASS });
  glyph.appendChild(openingParts.glyph);
  cap.appendChild(glyph);
  block.prepend(cap);
  return true;
}

/** Measure line boxes of rendered text, keeping at most limit lines. An
 * ordinary text run, a link and a superscript can share a single baseline. */
export function measureOpeningLines(block: Element, limit: number, startOffset = 0): number[] {
  const doc = block.ownerDocument;
  const range = doc.createRange();
  const lineHeight = Number.parseFloat(doc.defaultView?.getComputedStyle(block).lineHeight ?? "") || 20;
  const lines: { y: number; left: number; right: number }[] = [];
  outer: for (const { text, start, ordinary } of openingTextNodes(block)) {
    if (!ordinary || start + text.length <= startOffset) continue;
    range.setStart(text, Math.max(0, startOffset - start));
    range.setEnd(text, text.length);
    const rects = range.getClientRects();
    for (let index = 0; index < rects.length; index++) {
      const rect = rects[index];
      if (rect.width <= 0 || rect.height <= 0) continue;
      const y = (rect.top + rect.bottom) / 2;
      const last = lines[lines.length - 1];
      if (last && Math.abs(y - last.y) < lineHeight * 0.5) {
        last.left = Math.min(last.left, rect.left);
        last.right = Math.max(last.right, rect.right);
      } else {
        lines.push({ y, left: rect.left, right: rect.right });
        if (lines.length === limit) break outer;
      }
    }
  }
  return lines.map(({ left, right }) => right - left);
}

export function raisedCapSizePt(fontSizePt: number, lineHeight: number): number {
  return fontSizePt * (1 + lineHeight);
}

export function dropCapCss(tpl: ExportTemplate): string {
  const config = tpl.dropCap;
  if (!config?.enabled) return "";
  const cap = `p.${DROP_CAP_CLASS}`;
  const font = config.fontFamily ? `font-family: ${config.fontFamily};` : "";
  const color = config.colorHex || tpl.colorHex;
  const ink = color ? `color: ${color};` : "";
  const bodySize = tpl.fontSizePt ?? 12;
  const leading = tpl.lineHeight ?? 1.5;
  const lineHeightPt = bodySize * leading;
  return [
    `${cap} { text-indent: 0 !important; }`,
    `${cap}[${DROP_LINES_ATTR}] { display: flow-root; }`,
    `${cap}.${NATIVE_CAP_CLASS}::first-letter { initial-letter: var(--feuillets-drop-lines); margin-inline-end: ${config.spacingPt}pt; ${font} ${ink} }`,
    `${cap} > .${FLOAT_CAP_CLASS} { float: left; display: flex; align-items: flex-start; height: var(--feuillets-drop-height); margin-inline-end: ${config.spacingPt}pt; white-space: nowrap; }`,
    `${cap} > .${FLOAT_CAP_CLASS} > .${GLYPH_CLASS} { font-size: var(--feuillets-drop-size); line-height: 1; ${font} ${ink} }`,
    ...[2, 3, 4, 5].map((lines) => `${cap}[${DROP_LINES_ATTR}="${lines}"] { --feuillets-drop-lines: ${lines}; --feuillets-drop-height: ${lines * lineHeightPt}pt; --feuillets-drop-size: ${(lines - 1) * lineHeightPt + bodySize}pt; }`),
    `${cap} .${RAISED_GLYPH_CLASS} { font-size: ${raisedCapSizePt(bodySize, leading)}pt; line-height: 1; vertical-align: baseline; ${font} ${ink} }`,
    `${cap} .${RAISED_GLYPH_END_CLASS} { margin-inline-end: ${config.spacingPt}pt; }`,
    `${cap} .${SMALL_CAPS_CLASS} { font-variant-caps: small-caps; }`,
  ].join("\n");
}
