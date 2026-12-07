import { parser, Table } from "@lezer/markdown";
import type { SyntaxNode } from "@lezer/common";
import { pandocImageAttributeEnd, trailingHeadingAttributeStart, parseMarkdownImageNode, unescapeImageCaption } from "./image-markdown.js";
import { normalizePandocNonBreakingSpaces } from "../utils/compile-text.js";
import { splitFrontmatter } from "./frontmatter.js";
import type { HeadingOutlineInput } from "./heading-outline.js";
import { createSourceAnchor } from "./source-anchor.js";
import {
  isCrossReferenceSourceFile,
  type CrossReferenceCleanupEdit,
  type CrossReferenceTargetType,
  type DetectedCrossReferenceTarget,
} from "./cross-reference-model.js";

const markdownParser = parser.configure([Table]);

const PANDOC_ATTR_TOKEN = /(?:[#.][^{}\s"]+|[\p{L}\p{N}_:.-]+=(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|'(?:[^'\\\r\n]|\\[^\r\n])*'|(?:[^{}"'\\\s]|\\[^\r\n])+)|-)(?=[ \t}])/gu;
const STANDALONE_SEC_LABEL_AFTER_HEADING = /(\r?\n[ \t]*\\label\{sec:([A-Za-z0-9_.:-]+)\}[ \t]*)(?=\r?\n|$)/y;

interface ParsedPandocAttributeId {
  externalId: string;
  cleanup: CrossReferenceCleanupEdit;
}

/**
 * Extracts a `#fig:<id>` or `#sec:<id>` token from a Pandoc attribute suffix
 * (e.g. ` {#fig:virchow width=50%}`) and computes a cleanup edit that removes
 * ONLY that identifier while preserving all other attributes verbatim.
 */
function extractPandocAttributeId(
  rawSuffix: string,
  baseStart: number,
  expectedPrefix: "fig" | "sec",
): ParsedPandocAttributeId | null {
  const openBrace = rawSuffix.indexOf("{");
  const closeBrace = rawSuffix.lastIndexOf("}");
  if (openBrace < 0 || closeBrace <= openBrace) return null;
  const leadingSpace = rawSuffix.slice(0, openBrace);
  const inner = rawSuffix.slice(openBrace + 1, closeBrace);
  const tokens: string[] = [];
  let matchedId: string | null = null;
  const scan = `${inner}}`;
  PANDOC_ATTR_TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PANDOC_ATTR_TOKEN.exec(scan)) !== null) {
    const token = match[0];
    const idMatch = new RegExp(`^#(${expectedPrefix}):([A-Za-z0-9_.:-]+)$`, "i").exec(token);
    if (idMatch && matchedId === null) {
      matchedId = `${expectedPrefix}:${idMatch[2]}`;
      continue;
    }
    tokens.push(token);
  }
  if (!matchedId) return null;
  const replacement = tokens.length > 0 ? `${leadingSpace}{${tokens.join(" ")}}` : "";
  return {
    externalId: matchedId,
    cleanup: { start: baseStart, end: baseStart + rawSuffix.length, replacement },
  };
}

export interface CrossReferenceDetectionContext {
  fileOrder?: number;
  /** Supplied by the existing editorial appendix-file resolver. */
  appendixTitle?: string;
}

/** Reads real-file Markdown using the same Lezer grammar as the existing editor. */
export function detectCrossReferenceTargets(
  sourceFile: string,
  content: string,
  context: CrossReferenceDetectionContext = {},
): DetectedCrossReferenceTarget[] {
  if (!isCrossReferenceSourceFile(sourceFile)) throw new Error("Cross-reference source must be a vault Markdown file path");
  const { frontmatter, body } = splitFrontmatter(content);
  const base = frontmatter.length;
  let parsedBody = body;
  let tree = markdownParser.parse(body);
  const excludedNames = new Set(["FencedCode", "CodeBlock", "InlineCode", "HTMLBlock", "Comment", "CommentBlock"]);
  if (body.includes("%%")) {
    const protectedRanges: { start: number; end: number }[] = [];
    tree.iterate({ enter(node) {
      if (!excludedNames.has(node.name)) return;
      protectedRanges.push({ start: node.from, end: node.to });
      return false;
    } });
    let commentStart: number | null = null;
    const comments: { start: number; end: number }[] = [];
    let protectedIndex = 0;
    for (const match of body.matchAll(/%%/g)) {
      const offset = match.index;
      while (protectedRanges[protectedIndex]?.end <= offset) protectedIndex++;
      if (commentStart === null && protectedRanges[protectedIndex]?.start <= offset) continue;
      if (commentStart === null) commentStart = offset;
      else { comments.push({ start: commentStart, end: offset + 2 }); commentStart = null; }
    }
    if (commentStart !== null) comments.push({ start: commentStart, end: body.length });
    if (comments.length) {
      const parts: string[] = [];
      let end = 0;
      for (const range of comments) {
        parts.push(body.slice(end, range.start), body.slice(range.start, range.end).replace(/[^\r\n]/g, " "));
        end = range.end;
      }
      parts.push(body.slice(end));
      parsedBody = parts.join("");
      tree = markdownParser.parse(parsedBody);
    }
  }
  const targets: DetectedCrossReferenceTarget[] = [];
  const excluded: { start: number; end: number }[] = [];
  const images = new Map<number, SyntaxNode>();
  const headings: Array<HeadingOutlineInput & { externalId?: string; externalIdCleanup?: CrossReferenceCleanupEdit }> = [];
  const add = (
    type: CrossReferenceTargetType,
    start: number,
    end: number,
    titleOrCaption: string,
    extra?: {
      externalId?: string;
      externalIdCleanup?: CrossReferenceCleanupEdit;
      captionRange?: { start: number; end: number };
    },
  ): void => {
    const anchor = createSourceAnchor(content, start, end);
    if (anchor) {
      targets.push({
        type,
        sourceFile,
        anchor,
        titleOrCaption,
        sourceOrder: { fileOrder: context.fileOrder ?? 0, offset: start },
        ...(extra?.externalId ? { externalId: extra.externalId } : {}),
        ...(extra?.externalIdCleanup ? { externalIdCleanup: extra.externalIdCleanup } : {}),
        ...(extra?.captionRange ? { captionRange: extra.captionRange } : {}),
      });
    }
  };
  tree.iterate({
    enter(node) {
      if (excludedNames.has(node.name)) {
        excluded.push({ start: node.from, end: node.to });
        return false;
      }
      const heading = /^(ATX|Setext)Heading([1-6])$/.exec(node.name);
      if (heading) {
        const marks: { from: number; to: number }[] = [];
        let child = node.node.firstChild;
        while (child) {
          if (child.name === "HeaderMark") marks.push({ from: child.from, to: child.to });
          child = child.nextSibling;
        }
        const start = heading[1] === "ATX" ? marks[0]?.to ?? node.from : node.from;
        const end = heading[1] === "ATX" ? marks[1]?.from ?? node.to : marks[0]?.from ?? node.to;
        const rawHeadingText = parsedBody.slice(start, end);
        let cleanTitle = rawHeadingText.trim();
        let externalId: string | undefined;
        let externalIdCleanup: CrossReferenceCleanupEdit | undefined;
        const attrStart = trailingHeadingAttributeStart(rawHeadingText);
        if (attrStart >= 0) {
          const suffix = rawHeadingText.slice(attrStart).replace(/[ \t]+$/u, "");
          const parsedAttr = extractPandocAttributeId(suffix, base + start + attrStart, "sec");
          if (parsedAttr) {
            externalId = parsedAttr.externalId;
            externalIdCleanup = parsedAttr.cleanup;
            cleanTitle = rawHeadingText.slice(0, attrStart).trim();
          }
        }
        headings.push({
          text: cleanTitle,
          level: Number(heading[2]),
          startOffset: base + node.from,
          endOffset: base + node.to,
          externalId,
          externalIdCleanup,
        });
      }
      if (node.name === "Image") images.set(node.from, node.node);
      if (node.name === "Table") {
        const header = node.node.getChild("TableHeader");
        add("table", base + node.from, base + node.to, header ? body.slice(header.from, header.to).trim() : "");
        return false;
      }
    },
  });
  let excludedIndex = 0;
  for (const heading of headings) {
    let externalId = heading.externalId;
    let externalIdCleanup = heading.externalIdCleanup;
    if (!externalId) {
      const bodyOffset = heading.endOffset - base;
      STANDALONE_SEC_LABEL_AFTER_HEADING.lastIndex = bodyOffset;
      const labelMatch = STANDALONE_SEC_LABEL_AFTER_HEADING.exec(parsedBody);
      if (labelMatch) {
        const labelStart = bodyOffset;
        const labelEnd = bodyOffset + labelMatch[1].length;
        while (excluded[excludedIndex]?.end <= labelStart) excludedIndex++;
        if (!(excluded[excludedIndex]?.start < labelEnd)) {
          externalId = `sec:${labelMatch[2]}`;
          externalIdCleanup = { start: base + labelStart, end: base + labelEnd, replacement: "" };
        }
      }
    }
    add("section", heading.startOffset, heading.endOffset, heading.text, { externalId, externalIdCleanup });
  }

  let lineStart = 0;
  for (const line of parsedBody.split("\n")) {
    const trimmed = line.trim();
    const start = lineStart + line.indexOf(trimmed);
    const end = start + trimmed.length;
    const node = images.get(start);
    if (node) {
      const attrEnd = node ? pandocImageAttributeEnd(parsedBody, node.to) : -1;
      const image = attrEnd === end ? parseMarkdownImageNode(parsedBody, node, end, true) : null;
      const parsedAttr = node && image?.attributes
        ? extractPandocAttributeId(image.attributes, base + node.to, "fig")
        : null;
      if (node && image && (image.caption?.trim() || parsedAttr)) {
        const open = node.getChildren("LinkMark").find((mark) => parsedBody[mark.from] === "(");
        const captionRange = open ? { start: base + node.from + 2, end: base + open.from - 1 } : undefined;
        add(
          "figure",
          base + start,
          base + end,
          unescapeImageCaption(normalizePandocNonBreakingSpaces(image.caption ?? "")).replace(/^\[(?:Image|Figure) [0-9]+\]\s*/, ""),
          {
            externalId: parsedAttr?.externalId,
            externalIdCleanup: parsedAttr?.cleanup,
            captionRange,
          },
        );
      }
    }
    lineStart += line.length + 1;
  }

  if (context.appendixTitle !== undefined) {
    const firstHeading = headings[0];
    let firstBlock = tree.topNode.firstChild;
    while (firstBlock && excludedNames.has(firstBlock.name)) firstBlock = firstBlock.nextSibling;
    if (firstHeading) add("appendix", firstHeading.startOffset, firstHeading.endOffset, firstHeading.text);
    else if (firstBlock) add("appendix", base + firstBlock.from, base + firstBlock.to, context.appendixTitle);
  }
  return targets.sort((a, b) => a.anchor.start - b.anchor.start || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
}
