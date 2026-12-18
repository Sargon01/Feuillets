import { lineColToOffset, offsetToLineCol } from "../utils/scrivenings-editor-adapter.js";
import {
  blockSourceReplacements,
  createSourceTextOffsets,
  SOURCE_BLOCK_PATH_ATTR,
  SOURCE_END_COL_ATTR,
  SOURCE_END_LINE_ATTR,
  SOURCE_START_COL_ATTR,
  SOURCE_START_LINE_ATTR,
  SOURCE_TEXT_ATTR,
} from "./preview-source-map.js";

export type TextPosition = { line: number; ch: number };
type SourcePoint = TextPosition & { path: string };

export function compareTextPositions(first: TextPosition, second: TextPosition): number {
  return first.line - second.line || first.ch - second.ch;
}

export function previewWordAt(text: string, offset: number): { from: number; to: number } | null {
  for (const word of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’\u2011-][\p{L}\p{M}\p{N}]+)*/gu)) {
    const from = word.index ?? 0;
    const to = from + word[0].length;
    if (offset >= from && offset <= to) return { from, to };
    if (from > offset) break;
  }
  return null;
}

type MappedText = {
  nodes: Map<Text, number>;
  fragmentEnds: number[];
  text: string;
  source: string;
  offsets: NonNullable<ReturnType<typeof createSourceTextOffsets>>;
};

export class PreviewTextBlock {
  readonly fragments: HTMLElement[] = [];
  private mapped?: MappedText | null;

  constructor(readonly path: string, readonly start: TextPosition, readonly end: TextPosition) {}

  private textMap(): MappedText | null {
    if (this.mapped !== undefined) return this.mapped;
    const element = this.fragments[0];
    const source = element.getAttribute(SOURCE_TEXT_ATTR);
    if (source == null) return this.mapped = null;
    const nodes = new Map<Text, number>();
    const parts: string[] = [];
    const fragmentEnds: number[] = [];
    let offset = 0;
    for (const fragment of this.fragments) {
      const walker = fragment.ownerDocument.createTreeWalker(fragment, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => node.parentElement?.closest(".footnote-ref, .footnote-backref")
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      });
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text;
        if (!text.length) continue;
        nodes.set(text, offset);
        parts.push(text.data);
        offset += text.length;
      }
      fragmentEnds.push(offset);
    }
    const text = parts.join("");
    const offsets = createSourceTextOffsets(source, text, blockSourceReplacements(element));
    return this.mapped = offsets && nodes.size ? { nodes, fragmentEnds, text, source, offsets } : null;
  }

  private sourceOffset(source: string, position: TextPosition): number {
    return lineColToOffset(source, {
      line: position.line - this.start.line,
      ch: position.ch - (position.line === this.start.line ? this.start.ch : 0),
    });
  }

  pointAt(node: Node, offset: number, previous = false): SourcePoint | null {
    const map = this.textMap();
    const start = map?.nodes.get(node as Text);
    if (!map || start === undefined) return null;
    const renderedOffset = start + offset;
    const sourceOffset = map.offsets.toSource(previous ? renderedOffset - 1 : renderedOffset);
    if (sourceOffset == null) return null;
    const pos = offsetToLineCol(map.source, sourceOffset + (previous ? 1 : 0));
    return { path: this.path, line: this.start.line + pos.line, ch: pos.ch + (pos.line === 0 ? this.start.ch : 0) };
  }

  private rangeAt(map: MappedText, from: number, to: number): Range | null {
    const range = this.fragments[0].ownerDocument.createRange();
    let started = false;
    for (const [node, start] of map.nodes) {
      const end = start + node.length;
      if (!started && from < end) {
        range.setStart(node, Math.max(0, from - start));
        started = true;
      }
      if (started && to <= end) {
        range.setEnd(node, to - start);
        return range;
      }
    }
    return null;
  }

  private rangesAt(map: MappedText, from: number, to: number): Range[] {
    const ranges: Range[] = [];
    for (const end of map.fragmentEnds) {
      if (end <= from) continue;
      const last = Math.min(end, to);
      const range = this.rangeAt(map, from, last);
      if (range) ranges.push(range);
      if (last === to) break;
      from = last;
    }
    return ranges;
  }

  caretAt(position: TextPosition): Range | null {
    const map = this.textMap();
    if (!map) return null;
    const offset = map.offsets.toRendered(this.sourceOffset(map.source, position));
    if (offset === null) return null;
    const start = Math.min(offset, map.text.length - 1);
    return this.rangeAt(map, start, start + 1);
  }

  wordAt(position: TextPosition): Range[] {
    const map = this.textMap();
    if (!map) return [];
    const offset = map.offsets.toRendered(this.sourceOffset(map.source, position));
    const word = offset === null ? null : previewWordAt(map.text, offset);
    return word ? this.rangesAt(map, word.from, word.to) : [];
  }

  selectionBetween(from: TextPosition, to: TextPosition): Range[] {
    if (compareTextPositions(to, this.start) <= 0 || compareTextPositions(from, this.end) >= 0) return [];
    const map = this.textMap();
    if (!map) return [];
    const first = compareTextPositions(from, this.start) <= 0 ? 0 : this.sourceOffset(map.source, from);
    const last = compareTextPositions(to, this.end) >= 0 ? map.source.length : this.sourceOffset(map.source, to);
    let start = first;
    let end = last - 1;
    while (start < last && map.offsets.toRendered(start) === null) start++;
    while (end >= start && map.offsets.toRendered(end) === null) end--;
    if (start > end) return [];
    const renderedStart = map.offsets.toRendered(start);
    const renderedEnd = map.offsets.toRendered(end);
    if (renderedStart === null || renderedEnd === null || renderedStart >= map.text.length) return [];
    const finalSource = map.offsets.toSource(renderedEnd);
    let exclusiveEnd = finalSource !== null && finalSource >= last ? renderedEnd : renderedEnd + 1;
    // A single Markdown entity can emit more than one UTF-16 code unit.
    while (exclusiveEnd > renderedEnd && exclusiveEnd < map.text.length && map.offsets.toSource(exclusiveEnd) === finalSource) exclusiveEnd++;
    return renderedStart < exclusiveEnd ? this.rangesAt(map, renderedStart, Math.min(map.text.length, exclusiveEnd)) : [];
  }
}

export function indexPreviewText(doc: Document) {
  const paths = new Map<string, PreviewTextBlock[]>();
  const elements = new WeakMap<Element, PreviewTextBlock>();
  const startsByPath = new Map<string, Map<string, PreviewTextBlock>>();
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_BLOCK_PATH_ATTR}]`))) {
    const path = element.getAttribute(SOURCE_BLOCK_PATH_ATTR);
    if (!path) continue;
    const start = { line: Number(element.getAttribute(SOURCE_START_LINE_ATTR)), ch: Number(element.getAttribute(SOURCE_START_COL_ATTR)) };
    const key = `${start.line}:${start.ch}`;
    let starts = startsByPath.get(path);
    if (!starts) {
      starts = new Map();
      startsByPath.set(path, starts);
      paths.set(path, []);
    }
    let block = starts.get(key);
    if (!block) {
      const end = { line: Number(element.getAttribute(SOURCE_END_LINE_ATTR)), ch: Number(element.getAttribute(SOURCE_END_COL_ATTR)) };
      block = new PreviewTextBlock(path, start, end);
      starts.set(key, block);
      paths.get(path)?.push(block);
    }
    block.fragments.push(element);
    elements.set(element, block);
  }
  for (const blocks of paths.values()) blocks.sort((a, b) => compareTextPositions(a.start, b.start));
  return { paths, elements };
}

export function showPreviewTextHighlight(doc: Document | null | undefined, kind?: "word" | "selection", ranges: Range[] = []): void {
  const win = doc?.defaultView;
  const highlights = win?.CSS?.highlights as Map<string, Highlight> | undefined;
  if (!highlights || !win?.Highlight) return;
  const active = kind ? `feuillets-preview-${kind}` : null;
  for (const key of ["feuillets-preview-word", "feuillets-preview-selection"]) {
    if (key === active && ranges.length) highlights.set(key, new win.Highlight(...ranges));
    else highlights.delete(key);
  }
}
