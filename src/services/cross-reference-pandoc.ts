/**
 * Pandoc-crossref compatibility layer built directly on Feuillets' unified
 * cross-reference context and numbering model.
 *
 * Pure TypeScript (zero Obsidian runtime dependencies):
 * - Scans `@fig:id` and `@sec:id` occurrences (bare, parenthesized, bracketed,
 *   and mixed clusters) while reusing Pandoc citation context protections.
 * - Disambiguates against active bibliography keys and explicit availability
 *   states (never treating an unavailable bibliography as empty).
 * - Formats figure and section references without duplicating surrounding
 *   type words, reusing displayed heading numbers when present or clean
 *   section titles otherwise.
 * - Produces standard `CrossReferenceReplacement[]` edits (references, anchor
 *   cleanups, and optional figure caption prefixes) on in-memory composed copies
 *   without ever modifying Markdown files on disk.
 */

import type { CitationItemInput } from "../api/citation-contract.js";
import type { Locale } from "../i18n/index.js";
import type { CrossReferenceContext, NumberedCrossReferenceTarget } from "./cross-reference-context.js";
import type { DetectedCrossReferenceTarget } from "./cross-reference-model.js";
import type { CrossReferenceReplacement } from "./cross-reference-render.js";
import { extractPandocCitekey, parseCitationItem } from "./pandoc-citation-parser.js";
import { maskTechnicalMarkdownForCitations, normalizePandocNonBreakingSpaces } from "../utils/compile-text.js";
import { splitFrontmatter } from "./frontmatter.js";

export const PANDOC_XREF_RAW_CLASS = "feuillets-xref-raw";

export type PandocCrossReferenceKind = "fig" | "sec";

export type PandocCrossReferenceForm =
  | "bare"
  | "parens"
  | "brackets"
  | "multi-brackets"
  | "mixed-brackets";

export interface PandocCrossReferenceItem {
  /** Normalized key with lowercase prefix (`fig:id` or `sec:id`). */
  id: string;
  /** Exact key spelling as written in the source (for case-sensitive BibTeX lookup). */
  rawKey: string;
  kind: PandocCrossReferenceKind;
}

export interface PandocCrossReferenceOccurrence {
  form: PandocCrossReferenceForm;
  from: number;
  to: number;
  raw: string;
  items: PandocCrossReferenceItem[];
  chunks?: { raw: string; masked: string; from: number }[];
}

export type PandocBibliographyState =
  | { status: "none" }
  | { status: "available"; keys: ReadonlySet<string> }
  | { status: "unavailable"; reason?: string };

export type PandocUnresolvedStatus =
  | "collision"
  | "duplicate"
  | "out-of-scope"
  | "mixed-cluster"
  | "bibliography-unavailable"
  | "figure-number-conflict";

export interface PandocCrossReferenceDiagnostic {
  sourceFile: string;
  from: number;
  to: number;
  raw: string;
  status: PandocUnresolvedStatus;
  keys: string[];
}

export interface PandocCrossReferenceSourceInput {
  path: string;
  content: string;
  includedRanges?: ReadonlyArray<{ start: number; end: number }>;
  bibliography: PandocBibliographyState;
  occurrences?: readonly PandocCrossReferenceOccurrence[];
}

export interface PandocCitationProjection {
  from: number;
  to: number;
  items: CitationItemInput[];
}

export interface PandocCitationClaim {
  from: number;
  to: number;
  citations: readonly PandocCitationProjection[];
}

export type PandocCrossReferenceEdit = CrossReferenceReplacement & (
  | { kind: "reference"; targets: readonly NumberedCrossReferenceTarget[] }
  | { kind: "anchor" }
  | { kind: "caption-prefix" }
);

export interface PandocInteractivePlan {
  edits: PandocCrossReferenceEdit[];
  claims: (PandocCitationClaim & { sourceFile: string })[];
}

export interface PandocCrossReferenceResolutionResult {
  replacements: CrossReferenceReplacement[];
  diagnostics: PandocCrossReferenceDiagnostic[];
  hasNumberedFigures: boolean;
  interactive?: PandocInteractivePlan;
}

const PANDOC_XREF_FAST_RE = /(?:\{#(?:fig|sec):|\\label\{sec:|@(?:fig|sec):)/i;
const XREF_KEY_RE = /^(fig|sec):(.+)$/i;
const MANUAL_FIGURE_PREFIX_RE = /^(?:\[)?(?:fig(?:ure)?\.?|ill(?:ustration)?\.?|image)\s*([0-9]+(?:\.[0-9]+)*)(?:\])?(?:\s*[:.\-—–]|\s|$)/iu;
const PRECEDING_FIGURE_WORD_RE = /(?:^|[\s([«“"'/])(?:fig(?:ure)?s?\.?)[ \t\u00a0\u202f]*$/iu;
const PRECEDING_SECTION_WORD_RE = /(?:^|[\s([«“"'/’])(?:sec(?:tion)?s?\.?|chap(?:itre|ter)?s?\.?|annexes?|appendix|part(?:ie)?s?)[ \t\u00a0\u202f]*$/iu;
const SENTENCE_START_RE = /(?:^|[\r\n]|[.!?][ \t\u00a0\u202f]+)[ \t\u00a0\u202f]*$/;
const TYPED_HEADING_NUMBER_RE = /^(Section|Chapitre|Chapter|Annexe|Appendix|Partie|Part)[ \t\u00a0\u202f]+([0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)(?:\b|[ \t\u00a0\u202f:—–.-])/iu;
const BARE_HEADING_NUMBER_RE = /^([0-9]+(?:\.[0-9]+)*)\.?[ \t\u00a0\u202f]+\S/u;

/** Fast O(N) guard so documents without Pandoc cross-references incur zero work. */
export function hasPandocCrossReferenceSyntax(content: string): boolean {
  return PANDOC_XREF_FAST_RE.test(content);
}

/** Keep newline and UTF-16 offsets; the sentinel cannot become cluster text. */
const blankSyntax = (text: string): string => text.replace(/[^\r\n]/g, "\u0000");
const RAW_XREF_HTML = /<span class="feuillets-xref-raw"[^>]*>([\s\S]*?)<\/span>/g;
const RAW_XREF_ESCAPED_HTML = /&lt;span class="feuillets-xref-raw"[^&]*&gt;([\s\S]*?)&lt;\/span&gt;/g;

export function maskPandocCrossReferenceContexts(markdown: string, references?: ReadonlySet<string>): string {
  const { frontmatter, body } = splitFrontmatter(markdown);
  const masked = maskTechnicalMarkdownForCitations(
    body.replace(RAW_XREF_HTML, blankSyntax)
      .replace(RAW_XREF_ESCAPED_HTML, blankSyntax),
    references,
  );
  return blankSyntax(frontmatter) + masked
    .replace(/%%[\s\S]*?(?:%%|$)/g, blankSyntax)
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, blankSyntax);
}

function parseXrefKey(rawKey: string): PandocCrossReferenceItem | null {
  const match = XREF_KEY_RE.exec(rawKey);
  if (!match) return null;
  const kind = match[1].toLowerCase() as PandocCrossReferenceKind;
  return { id: `${kind}:${match[2]}`, rawKey, kind };
}

function findClosingBracket(masked: string, openIdx: number): number {
  for (let i = openIdx + 1; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === "\n" || ch === "\r") {
      // Allow single soft line break inside a bracket group, stop at blank line.
      if (masked[i + 1] === "\n" || (ch === "\r" && masked[i + 1] === "\n" && masked[i + 2] === "\r")) return -1;
    } else if (ch === "[") {
      return -1;
    } else if (ch === "]") {
      return i;
    }
  }
  return -1;
}

/**
 * Scans Markdown source for Pandoc-crossref occurrences (`@fig:...`, `@sec:...`)
 * in bare, parenthesized `(@...)`, bracketed `[@...]`, multi-xref `[@a; @b]`,
 * and mixed bracketed `[@fig:a; @smith2020]` forms.
 */
export function scanPandocCrossReferenceOccurrences(
  markdown: string, masked?: string,
): PandocCrossReferenceOccurrence[] {
  if (!markdown || !/@(?:fig|sec):/i.test(markdown)) return [];
  masked ??= maskPandocCrossReferenceContexts(markdown);
  const occurrences: PandocCrossReferenceOccurrence[] = [];
  let pos = 0;

  while (pos < masked.length) {
    const ch = masked[pos];

    // 1. Bracketed group `[...]` (skip image openers `![...]` so inner caption refs are scanned)
    if (ch === "[" && (pos === 0 || markdown[pos - 1] !== "!")) {
      const closeIdx = findClosingBracket(masked, pos);
      if (closeIdx > pos + 1) {
        const inner = masked.slice(pos + 1, closeIdx);
        if (!inner.startsWith("^") && /@(?:fig|sec):/i.test(inner)) {
          let offset = pos + 1;
          const chunks = inner.split(";").flatMap((chunk) => {
            const from = offset;
            const raw = markdown.slice(from, from + chunk.length);
            offset += chunk.length + 1;
            return chunk.trim() ? [{ raw, masked: chunk, from }] : [];
          });
          const xrefItems: PandocCrossReferenceItem[] = [];
          let allBareXref = chunks.length > 0;
          let hasAnyAt = false;

          for (const { masked } of chunks) {
            const chunk = masked.trim();
            if (chunk.includes("@")) hasAnyAt = true;
            if (chunk.startsWith("@")) {
              const extracted = extractPandocCitekey(chunk, 0);
              const parsed = extracted && extracted.keyEnd === chunk.length ? parseXrefKey(extracted.key) : null;
              if (parsed) {
                xrefItems.push(parsed);
                continue;
              }
            }
            allBareXref = false;
            // Still collect any embedded @fig:/@sec: key inside a mixed chunk
            for (const m of chunk.matchAll(/(?<![\w])@((?:fig|sec):[A-Za-z0-9_.:-]+)/gi)) {
              const cleaned = extractPandocCitekey(m[0], 0);
              const parsed = cleaned ? parseXrefKey(cleaned.key) : null;
              if (parsed) xrefItems.push(parsed);
            }
          }

          if (xrefItems.length > 0 && hasAnyAt) {
            const from = pos;
            const to = closeIdx + 1;
            const raw = markdown.slice(from, to);
            const form: PandocCrossReferenceForm = allBareXref
              ? (xrefItems.length === 1 ? "brackets" : "multi-brackets")
              : "mixed-brackets";
            occurrences.push({ form, from, to, raw, items: xrefItems, chunks });
            pos = to;
            continue;
          }
        }
      }
      pos++;
      continue;
    }

    // 2. Parenthesized single reference `(@fig:id)` or `(@sec:id)`
    if (ch === "(" && pos + 1 < masked.length && masked[pos + 1] === "@") {
      const extracted = extractPandocCitekey(masked, pos + 1);
      if (extracted && extracted.keyEnd < masked.length && masked[extracted.keyEnd] === ")") {
        const parsed = parseXrefKey(extracted.key);
        if (parsed) {
          const from = pos;
          const to = extracted.keyEnd + 1;
          occurrences.push({
            form: "parens",
            from,
            to,
            raw: markdown.slice(from, to),
            items: [parsed],
          });
          pos = to;
          continue;
        }
      }
      pos++;
      continue;
    }

    // 3. Bare reference `@fig:id` or `@sec:id`
    if (ch === "@") {
      const prevChar = pos > 0 ? markdown[pos - 1] : "";
      if (!prevChar || !/[\w^]/u.test(prevChar)) {
        const extracted = extractPandocCitekey(masked, pos);
        if (extracted) {
          const parsed = parseXrefKey(extracted.key);
          if (parsed) {
            const from = pos;
            const to = extracted.keyEnd;
            occurrences.push({
              form: "bare",
              from,
              to,
              raw: markdown.slice(from, to),
              items: [parsed],
            });
            pos = to;
            continue;
          }
        }
      }
    }

    pos++;
  }

  return occurrences;
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function wrapUnresolvedOccurrence(raw: string, status: PandocUnresolvedStatus, insideCaption: boolean): string {
  const escaped = escapeHtmlText(raw);
  if (insideCaption) {
    return `&lt;span class="${PANDOC_XREF_RAW_CLASS}" data-feuillets-xref-status="${status}"&gt;${escaped}&lt;/span&gt;`;
  }
  return `<span class="${PANDOC_XREF_RAW_CLASS}" data-feuillets-xref-status="${status}">${escaped}</span>`;
}

/** Strip protective `.feuillets-xref-raw` markup back to plain text (for table copies). */
export function stripPandocXrefRawMarkup(text: string): string {
  return text
    .replace(RAW_XREF_ESCAPED_HTML, "$1")
    .replace(RAW_XREF_HTML, "$1");
}

function isAlreadyQuoted(title: string): boolean {
  const trimmed = title.trim();
  return (trimmed.startsWith("«") && trimmed.endsWith("»"))
    || (trimmed.startsWith("“") && trimmed.endsWith("”"))
    || (trimmed.startsWith('"') && trimmed.endsWith('"'));
}

function quoteSectionTitle(title: string, locale: Locale): string {
  const trimmed = title.trim();
  if (!trimmed) return "";
  if (isAlreadyQuoted(trimmed)) return trimmed;
  return locale === "fr" ? `«\u00a0${trimmed}\u00a0»` : `“${trimmed}”`;
}

/**
 * Formats one resolved Pandoc cross-reference target according to its kind,
 * surrounding text (avoiding duplicated type words without ever deleting
 * surrounding prose), displayed heading numbering, and locale.
 */
export function formatPandocCrossReferenceTarget(
  target: NumberedCrossReferenceTarget,
  kind: PandocCrossReferenceKind,
  precedingText: string,
  insideParens: boolean,
  locale: Locale,
): string {
  if (kind === "fig") {
    const hasPrecedingType = !insideParens && PRECEDING_FIGURE_WORD_RE.test(precedingText);
    return hasPrecedingType ? String(target.number) : `Figure ${target.number}`;
  }

  const title = normalizePandocNonBreakingSpaces(target.detectedTarget.titleOrCaption.trim());
  const hasPrecedingType = !insideParens && PRECEDING_SECTION_WORD_RE.test(precedingText);

  // 1. Reuse an explicit displayed number on the heading when present.
  const typedNum = TYPED_HEADING_NUMBER_RE.exec(title);
  if (typedNum) {
    const label = typedNum[1];
    const num = typedNum[2];
    if (hasPrecedingType) return num;
    return `${label} ${num}`;
  }
  const bareNum = BARE_HEADING_NUMBER_RE.exec(title);
  if (bareNum) {
    const num = bareNum[1];
    return hasPrecedingType ? num : `Section ${num}`;
  }

  // 2. No heading number is displayed: identify the section by its clean title.
  const quoted = quoteSectionTitle(title, locale);
  if (!quoted) {
    return hasPrecedingType ? String(target.number) : `Section ${target.number}`;
  }
  if (hasPrecedingType) return quoted;
  const startsSentence = !insideParens && SENTENCE_START_RE.test(precedingText);
  const label = startsSentence ? "Section" : "section";
  return `${label} ${quoted}`;
}

function isInBib(bib: PandocBibliographyState, item: PandocCrossReferenceItem): boolean {
  if (bib.status !== "available") return false;
  return bib.keys.has(item.rawKey) || bib.keys.has(item.id);
}

type SourceRange = { start: number; end: number };

function appendToFile<T>(map: Map<string, T[]>, file: string, entry: T): void {
  const list = map.get(file);
  if (list) list.push(entry);
  else map.set(file, [entry]);
}

/** Count overlapping ranges without searching the same preceding edits again. */
function rangeIndex(ranges: SourceRange[]) {
  ranges.sort((a, b) => a.start - b.start);
  const maxEnds: number[] = [];
  let maxEnd = 0;
  for (const range of ranges) {
    maxEnd = Math.max(maxEnd, range.end);
    maxEnds.push(maxEnd);
  }
  return (from: number, to: number, contains = false): boolean => {
    let lo = 0;
    let hi = ranges.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (contains ? ranges[mid].start <= from : ranges[mid].start < to) lo = mid + 1;
      else hi = mid;
    }
    return contains ? maxEnds[lo - 1] >= to : maxEnds[lo - 1] > from;
  };
}

interface UnresolvedPart {
  from: number;
  to: number;
  text: string;
  items: CitationItemInput[];
}

/** One partition for both composition and the offset-preserving editor projection. */
function unresolvedParts(
  occ: PandocCrossReferenceOccurrence, bibliography: PandocBibliographyState,
  knownCrossrefs: ReadonlySet<string>,
): UnresolvedPart[] {
  const parts: UnresolvedPart[] = [];
  if (!occ.chunks || occ.chunks.length < 2) return parts;
  let run: UnresolvedPart | undefined;
  for (const chunk of occ.chunks) {
    const citation = parseCitationItem(chunk.raw, chunk.masked);
    const xref = citation && parseXrefKey(citation.id);
    const from = chunk.from + chunk.raw.length - chunk.raw.trimStart().length;
    const to = chunk.from + chunk.raw.trimEnd().length;
    const text = chunk.raw.trim();
    if (citation && (!xref || !knownCrossrefs.has(xref.id) || isInBib(bibliography, xref))) {
      if (run) {
        run.to = to;
        run.text += `; ${text}`;
        run.items.push(citation);
      } else {
        run = { from, to, text, items: [citation] };
        parts.push(run);
      }
    } else {
      run = undefined;
      parts.push({ from, to, text, items: [] });
    }
  }
  return parts.some((part) => part.items.length) ? parts : [];
}

export function resolvePandocCrossReferences(
  context: CrossReferenceContext,
  sources: readonly PandocCrossReferenceSourceInput[],
  locale: Locale,
  projectTargets: readonly DetectedCrossReferenceTarget[] = [],
  existingNativeReplacements: readonly CrossReferenceReplacement[] = [],
  presentation: "composition" | "interactive" = "composition",
): PandocCrossReferenceResolutionResult {
  const inScopeById = new Map<string, NumberedCrossReferenceTarget[]>();
  const captionRanges = new Map<string, SourceRange[]>();
  const targetsByFile = new Map<string, NumberedCrossReferenceTarget[]>();
  let hasNumberedFigures = false;
  for (const entry of context.targets) {
    const target = entry.detectedTarget;
    appendToFile(targetsByFile, target.sourceFile, entry);
    if (target.type === "figure" && target.captionRange) appendToFile(captionRanges, target.sourceFile, target.captionRange);
    if (target.externalId) {
      appendToFile(inScopeById, target.externalId, entry);
      if (target.type === "figure") hasNumberedFigures = true;
    }
  }

  const outOfScopeIds = new Set(projectTargets.flatMap((target) =>
    target.externalId && !inScopeById.has(target.externalId) ? [target.externalId] : []));
  const nativeRanges = new Map<string, SourceRange[]>();
  for (const edit of existingNativeReplacements) {
    appendToFile(nativeRanges, edit.sourceFile, { start: edit.from, end: edit.to });
  }

  const replacements: CrossReferenceReplacement[] = [];
  const interactive: PandocInteractivePlan | undefined = presentation === "interactive" ? { edits: [], claims: [] } : undefined;
  const diagnostics: PandocCrossReferenceDiagnostic[] = [];
  for (const source of sources) {
    const nativeOverlap = rangeIndex(nativeRanges.get(source.path) ?? []);
    const inCaption = rangeIndex(captionRanges.get(source.path) ?? []);
    const retained = source.includedRanges && rangeIndex([...source.includedRanges]);
    const isIncluded = (from: number, to: number) => !retained || retained(from, to, true);
    const occupied: SourceRange[] = [...(nativeRanges.get(source.path) ?? [])];
    const add = (edit: Omit<CrossReferenceReplacement, "sourceFile"> & (
      { kind: "anchor" | "caption-prefix" } | { kind: "reference"; targets: readonly NumberedCrossReferenceTarget[] }
    )) => {
      const { from, to, text } = edit;
      if (interactive) {
        interactive.edits.push({ ...edit, sourceFile: source.path });
      } else {
        replacements.push({ sourceFile: source.path, from, to, text });
      }
    };
    const diagnose = (from: number, to: number, status: PandocUnresolvedStatus, keys: string[]) => {
      diagnostics.push({ sourceFile: source.path, from, to, status, keys, raw: source.content.slice(from, to) });
    };

    for (const { detectedTarget: target, number } of targetsByFile.get(source.path) ?? []) {
      const cleanup = target.externalIdCleanup;
      if (cleanup && isIncluded(cleanup.start, cleanup.end)) {
        occupied.push(cleanup);
        if (!nativeOverlap(cleanup.start, cleanup.end)) {
          let from = cleanup.start;
          // The static cleanup can remove a line break before a LaTeX label.
          // Keep the editor's visual line and its vertical cursor stop.
          if (interactive) {
            const leadingLineBreak = /^(?:[ \t]*\r?\n)+/.exec(source.content.slice(from, cleanup.end));
            from += leadingLineBreak?.[0].length ?? 0;
          }
          add({ from, to: cleanup.end, text: cleanup.replacement, kind: "anchor" });
          interactive?.claims.push({ sourceFile: source.path, from, to: cleanup.end, citations: [] });
        }
      }

      if (!hasNumberedFigures || target.type !== "figure" || !target.captionRange) continue;
      const { start, end } = target.captionRange;
      if (!isIncluded(start, end)) continue;
      const caption = source.content.slice(start, end);
      const trimmed = caption.trimStart();
      const manual = MANUAL_FIGURE_PREFIX_RE.exec(trimmed);
      if (manual) {
        if (manual[1] === String(number)) continue;
        const from = start + caption.length - trimmed.length + manual[0].indexOf(manual[1]);
        const to = from + manual[1].length;
        if (nativeOverlap(from, to) || MANUAL_FIGURE_PREFIX_RE.test(trimmed.slice(manual[0].length).trimStart())) {
          diagnose(start, end, "figure-number-conflict", target.externalId ? [target.externalId] : []);
        } else {
          occupied.push({ start: from, end: to });
          add({ from, to, text: String(number), kind: "caption-prefix" });
        }
      } else if (!nativeOverlap(start, start)) {
        add({ from: start, to: start, text: trimmed.trimEnd() ? `Figure ${number} — ` : `Figure ${number}`, kind: "caption-prefix" });
      }
    }

    const overlaps = rangeIndex(occupied);
    const occurrences = source.occurrences ?? scanPandocCrossReferenceOccurrences(source.content);
    for (const occ of occurrences) {
      if (!isIncluded(occ.from, occ.to) || overlaps(occ.from, occ.to)) continue;

      const classified = occ.items.map((item) => ({
        item,
        matches: inScopeById.get(item.id) ?? [],
        knownOut: outOfScopeIds.has(item.id),
        bibMatch: isInBib(source.bibliography, item),
      }));
      if (classified.every((c) => !c.matches.length && !c.knownOut)) continue;

      let status: PandocUnresolvedStatus | undefined;
      if (source.bibliography.status === "unavailable") status = "bibliography-unavailable";
      else if (occ.form === "mixed-brackets") status = "mixed-cluster";
      else if (classified.some((c) => (c.matches.length || c.knownOut) && c.bibMatch)) status = "collision";
      else if (classified.some((c) => c.matches.length > 1)) status = "duplicate";
      else if (classified.some((c) => c.knownOut)) status = "out-of-scope";
      else if (classified.some((c) => c.matches.length !== 1)) status = "mixed-cluster";

      if (status) {
        diagnose(occ.from, occ.to, status, occ.items.map((item) => item.id));
        const knownCrossrefs = new Set(classified.filter((c) => c.matches.length || c.knownOut).map((c) => c.item.id));
        const parts = unresolvedParts(occ, source.bibliography, knownCrossrefs);
        if (interactive) {
          const citations = parts.filter((part) => part.items.length).map(({ from, to, items }) => ({
            from: parts.length === 1 ? occ.from : from,
            to: parts.length === 1 ? occ.to : to,
            items,
          }));
          interactive.claims.push({ sourceFile: source.path, from: occ.from, to: occ.to, citations });
        } else {
          const inside = inCaption(occ.from, occ.to, true);
          const wrap = (text: string) => wrapUnresolvedOccurrence(text, status, inside);
          const text = parts.length ? parts.map((part) =>
            part.items.length ? `[${part.text}]` : wrap(`[${part.text}]`)).join("; ") : wrap(occ.raw);
          replacements.push({ sourceFile: source.path, from: occ.from, to: occ.to, text });
        }
        continue;
      }

      const preceding = source.content.slice(Math.max(0, occ.from - 32), occ.from);
      const inParens = occ.form === "parens";
      const text = classified.map((c, index) => formatPandocCrossReferenceTarget(
        c.matches[0], c.item.kind, index === 0 && !inParens ? preceding : "", inParens, locale,
      )).join(", ");
      add({ from: occ.from, to: occ.to, text: inParens ? `(${text})` : text,
        kind: "reference", targets: classified.map((c) => c.matches[0]) });
      interactive?.claims.push({ sourceFile: source.path, from: occ.from, to: occ.to, citations: [] });
    }
  }
  return { replacements, diagnostics, hasNumberedFigures, ...(interactive ? { interactive } : {}) };
}
