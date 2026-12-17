import { createSourceAnchor, type SourceAnchor } from "../services/source-anchor.js";
import {
  documentLayoutBlocks,
  nestedImageLineRanges,
  pairPartnerBlockFor,
  questionsHeaderLineRange,
  resolveNestedImageTarget,
  resolvePairWithNextTarget,
  resolveQuestionsBlockTarget,
  type DocumentLayoutBlock,
} from "../services/document-layout.js";
import type { SemanticRole } from "./semantic-roles.js";
import type { Editor } from "obsidian";
import { offsetAtCoords, type EditorViewInstance } from "./cm-annotation-highlighter.js";

export interface LayoutLineRange { start: number; end: number; startOffset: number; endOffset: number; }
export interface LayoutBlockInfo extends LayoutLineRange { kind: DocumentLayoutBlock["kind"]; role?: SemanticRole | null; anchor: SourceAnchor; }
export interface LayoutQuestionState { anchor: LayoutLineRange; }
export interface LayoutNestedImageState { anchor: SourceAnchor; range: LayoutLineRange; }
export interface LayoutDirectiveContext {
  block: LayoutBlockInfo;
  question: LayoutQuestionState | null;
  blockAnswerAnchor?: SourceAnchor;
  pairPartnerAnchor?: SourceAnchor;
  nestedImage?: LayoutNestedImageState | null;
  pagination: boolean;
}

function info(markdown: string, block: DocumentLayoutBlock): LayoutBlockInfo | null {
  const anchor = createSourceAnchor(markdown, block.startOffset, block.endOffset);
  return anchor ? { kind: block.kind, start: block.startLine, end: block.endLine, startOffset: block.startOffset, endOffset: block.endOffset, role: block.role || null, anchor } : null;
}
function lineAt(markdown: string, offset: number): LayoutLineRange {
  const before = markdown.slice(0, offset);
  const startOffset = before.lastIndexOf("\n") + 1;
  const endOffset = markdown.indexOf("\n", offset) === -1 ? markdown.length : markdown.indexOf("\n", offset);
  return { start: before.split("\n").length - 1, end: before.split("\n").length - 1, startOffset, endOffset };
}

/** The questions callout is one Markdown block, but each top-level numbered
 * item owns a separate persisted response override. */
function questionAtCursor(markdown: string, block: DocumentLayoutBlock, cursorLine: number): LayoutLineRange | null {
  if (block.role !== "questions") return null;
  const lines = markdown.split("\n");
  const mains: number[] = [];
  for (let line = block.startLine + 1; line <= block.endLine; line++) {
    if (/^\s*>\s*\d+[.)]\s+/u.test(lines[line])) mains.push(line);
  }
  const line = mains.find((start, index) => cursorLine >= start && cursorLine < (mains[index + 1] ?? block.endLine + 1));
  if (line === undefined) return null;
  let offset = 0;
  for (let index = 0; index < line; index++) offset += lines[index].length + 1;
  return lineAt(markdown, offset);
}

function nestedImageAtCursor(markdown: string, block: DocumentLayoutBlock, cursorLine: number, blocks: DocumentLayoutBlock[]): LayoutNestedImageState | null {
  if (block.kind !== "blockquote") return null;
  const hit = nestedImageLineRanges(markdown, block).find((entry) => entry.line === cursorLine);
  if (!hit) return null;
  const anchor = createSourceAnchor(markdown, hit.start, hit.end);
  const verified = anchor ? resolveNestedImageTarget(anchor, markdown, blocks) : null;
  if (!anchor || !verified || verified.start !== hit.start || verified.end !== hit.end) return null;
  return { anchor, range: { start: hit.line, end: hit.line, startOffset: hit.start, endOffset: hit.end } };
}

export function resolveLayoutDirectiveContext(markdown: string, cursorLine: number): LayoutDirectiveContext | null {
  const blocks = documentLayoutBlocks(markdown);
  const index = blocks.findIndex((block) => cursorLine >= block.startLine && cursorLine <= block.endLine);
  if (index < 0) return null;
  const cursorBlock = blocks[index];
  const current = info(markdown, cursorBlock);
  if (!current) return null;
  const nestedImage = nestedImageAtCursor(markdown, cursorBlock, cursorLine, blocks);
  if (nestedImage) {
    return { block: current, question: null, nestedImage, pagination: false };
  }
  const questionAnchor = questionAtCursor(markdown, cursorBlock, cursorLine);
  const question = questionAnchor ? { anchor: questionAnchor } : null;
  let blockAnswerAnchor: SourceAnchor | undefined;
  if (cursorBlock.role === "questions") {
    const header = questionsHeaderLineRange(markdown, cursorBlock);
    const candidate = header ? createSourceAnchor(markdown, header.start, header.end) : null;
    const verified = candidate ? resolveQuestionsBlockTarget(candidate, markdown, blocks) : null;
    if (candidate && verified && verified.block.startOffset === cursorBlock.startOffset) {
      blockAnswerAnchor = candidate;
    }
  }
  let pairPartnerAnchor: SourceAnchor | undefined;
  const partnerBlock = pairPartnerBlockFor(index, blocks);
  if (partnerBlock) {
    const candidate = createSourceAnchor(markdown, partnerBlock.startOffset, partnerBlock.endOffset);
    const verified = candidate ? resolvePairWithNextTarget(current.anchor, candidate, markdown, blocks) : null;
    if (candidate && verified && verified.first.startOffset === cursorBlock.startOffset && verified.second.startOffset === partnerBlock.startOffset) {
      pairPartnerAnchor = candidate;
    }
  }
  return { block: current, question, blockAnswerAnchor, pairPartnerAnchor, nestedImage: null, pagination: true };
}

/** A right click need not move the native editor cursor. Reuse the captured
 * pointer position, with the selection start as the keyboard/API fallback. */
export function lineAtEditorContext(editor: Pick<Editor, "getCursor"> & Partial<Pick<Editor, "getValue">>, coords?: { x: number; y: number } | null): number {
  if (typeof editor.getValue === "function") {
    const content = editor.getValue();
    const cm = (editor as typeof editor & { cm?: EditorViewInstance }).cm;
    const offset = offsetAtCoords(cm, coords);
    if (offset !== null && offset >= 0 && offset <= content.length) {
      return content.slice(0, offset).split("\n").length - 1;
    }
  }
  return editor.getCursor("from").line;
}

export function resolveLayoutDirectiveEditorContext(editor: Pick<Editor, "getValue" | "getCursor">, coords?: { x: number; y: number } | null): LayoutDirectiveContext | null {
  return resolveLayoutDirectiveContext(editor.getValue(), lineAtEditorContext(editor, coords));
}
