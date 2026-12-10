import { ChangeSet } from "@codemirror/state";
import { splitFrontmatter } from "../services/frontmatter.js";
import { splitTechnicalMarkdown } from "./compile-text.js";
import { frenchTypography, type FrenchTypographyEdit } from "./core.js";

interface SourceRange { from: number; to: number }

function typographyView(source: string): string {
  const { frontmatter, body } = splitFrontmatter(source, true);
  const mask = (text: string) => text.replace(/[^\r\n]+/g, (line) => "\0".repeat(line.length));
  return mask(frontmatter) + splitTechnicalMarkdown(body, undefined, "source").map(({ text, technical }) => {
    if (!technical) return text;
    // Inside a link or image label, a quote can open right after the bracket.
    if (text === "[" || text === "![") return text.length === 2 ? "\0(" : "(";
    return mask(text);
  }).join("");
}

function selectedRanges(ranges: readonly SourceRange[]): SourceRange[] {
  const merged: SourceRange[] = [];
  for (const range of ranges.filter(({ from, to }) => from < to).sort((a, b) => a.from - b.from)) {
    const last = merged[merged.length - 1];
    if (last && last.to > range.from) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return merged;
}

function contains(ranges: readonly SourceRange[], { from, to }: SourceRange): boolean {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ranges[middle].to <= from) low = middle + 1;
    else high = middle;
  }
  const range = ranges[low];
  return !!range && range.from <= from && to <= range.to;
}

/** Plan in original UTF-16 coordinates. The temporary view keeps protected
 * characters the same width so the typography rules can see across spans.
 * A pair of guillemets is applied only when both editable ends are selected. */
export function planManualTypography(source: string, selections: readonly SourceRange[] = []): FrenchTypographyEdit[] {
  let ranges = selectedRanges(selections);
  let composed = ChangeSet.of([], source.length);
  frenchTypography(typographyView(source), false, (text, pattern, editsFor) => {
    const edits: FrenchTypographyEdit[] = [];
    for (const match of text.matchAll(pattern)) {
      const group = editsFor(match[0], ...match.slice(1)).map(({ from, to, insert }) => ({
        from: match.index + from, to: match.index + to, insert,
      }));
      // Keep runs such as ?! together. Otherwise the historical
      // pairwise spacing rule could add more spaces on a second invocation.
      if (group[0].from === group[0].to && /[;:!?]/.test(text[group[0].from - 1] ?? "")) continue;
      if (!ranges.length || group.every((edit) => contains(ranges, edit))) edits.push(...group);
    }
    if (!edits.length) return text;

    composed = composed.compose(ChangeSet.of(edits, text.length));
    let index = 0;
    let delta = 0;
    ranges = ranges.map(({ from, to }) => {
      const start = from + delta;
      while (index < edits.length && edits[index].from < to) {
        const edit = edits[index++];
        delta += edit.insert.length - (edit.to - edit.from);
      }
      return { from: start, to: to + delta };
    });

    const parts: string[] = [];
    let position = 0;
    for (const { from, to, insert } of edits) {
      parts.push(text.slice(position, from), insert);
      position = to;
    }
    parts.push(text.slice(position));
    return parts.join("");
  });
  const edits: FrenchTypographyEdit[] = [];
  composed.iterChanges((from, to, _newFrom, _newTo, insert) => {
    edits.push({ from, to, insert: insert.toString() });
  }, true);
  return edits;
}
