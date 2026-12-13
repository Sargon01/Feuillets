import { resolveDocumentCitationLocale } from "./document-citation-style.js";
/**
 * Static CSL Citation Rendering Service.
 *
 * Provides native CSL citation rendering for static surfaces:
 * Paginated Preview, native PDF, EPUB, DOCX, and ODT exports.
 *
 * Invariants:
 * - Collects citation occurrences from the final DOM after ContentVariant filtering.
 * - Monotonic synthetic offsets assign stable cluster IDs in DOM order.
 * - Multi-bibliography resolution delegates to resolveCompositeCslResources.
 * - Single citeproc request per static document via CslCitationHost.renderPreparedDocument().
 * - Prepare all substitutions before mutation; unresolved whole clusters remain raw.
 * - Structural inconsistencies and preparation errors abort before any DOM write.
 * - Ephemeral Host session always disposed in finally.
 * - Pure DOM operations: zero innerHTML, zero outerHTML, zero DOMParser.
 * - Respects textNode.ownerDocument for all created elements and spans.
 */

import { normalizePath, TFile, type App, type TFolder } from "obsidian";
import { isUsableCslSnapshot, type CslCitationHost } from "./csl-citation-host.js";
import type { CitationClusterInput } from "../api/citation-contract.js";
import {
  extractPandocCitekey,
  parsePandocCitationDocument,
  maskProtectedContexts,
  type ParsedPandocCitationDocument,
  type ParsedPandocCitationOccurrence,
} from "./pandoc-citation-parser.js";
import {
  resolveCompositeCslResources,
  type CompositeCslSource,
} from "./composite-csl-resources.js";
import { renderCitationNodes } from "./citation-render-nodes.js";
import { createPandocCitationSpan } from "./pandoc-citation-preview.js";
import { CSL_BIBLIOGRAPHY_ANCHOR_ATTR } from "./csl-bibliography-anchor.js";
import { applyCslBibliographyLayout, createCslBibliographyElement } from "./csl-bibliography-layout.js";
import { isFootnoteCall, isFootnoteSection, pairDomFootnotes } from "./footnote-dom.js";
import { ILLUSTRATION_TABLE_CLASS } from "./tables-generator.js";
import { maskPandocCrossReferenceContexts, PANDOC_XREF_RAW_CLASS } from "./cross-reference-pandoc.js";
import { t } from "../i18n/index.js";

export const STATIC_RENDER_ATTR = "data-feuillets-static-render";
export const STATIC_RENDER_ATTR_VALUE = "true";

/** Protect citation keys from inline emphasis in Obsidian's Markdown renderer. */
export function protectCitationKeysForStaticMarkdown(markdown: string): string {
  if (!markdown.includes("@") || !markdown.includes("_")) return markdown;
  const syntax = maskPandocCrossReferenceContexts(markdown);
  let result = "";
  let offset = 0;
  for (const { index } of syntax.matchAll(/@/g)) {
    if (index < offset || /[\w\\]/.test(markdown[index - 1] ?? "")) continue;
    const key = extractPandocCitekey(syntax, index);
    if (!key?.key.includes("_")) continue;
    result += markdown.slice(offset, index) + markdown.slice(index, key.keyEnd).replace(/_/g, "\\_");
    offset = key.keyEnd;
  }
  return result + markdown.slice(offset);
}

export const CITATION_RENDER_CSS = `
.feuillets-csl-font-normal {
  font-style: normal;
}
.feuillets-csl-font-italic {
  font-style: italic;
}
.feuillets-csl-font-oblique {
  font-style: oblique;
}
.feuillets-csl-weight-normal {
  font-weight: normal;
}
.feuillets-csl-weight-bold {
  font-weight: bold;
}
.feuillets-csl-weight-light {
  font-weight: 300;
}
.feuillets-csl-variant-normal {
  font-variant: normal;
}
.feuillets-csl-variant-small-caps {
  font-variant: small-caps;
}
.feuillets-csl-decoration-none {
  text-decoration: none;
}
.feuillets-csl-decoration-underline {
  text-decoration: underline;
}
.feuillets-csl-valign-baseline {
  vertical-align: baseline;
}
.feuillets-csl-valign-sup {
  vertical-align: super;
  font-size: 0.8em;
  line-height: 0;
}
.feuillets-csl-valign-sub {
  vertical-align: sub;
  font-size: 0.8em;
  line-height: 0;
}
.feuillets-csl-block {
  display: block;
}
.feuillets-csl-left-margin {
  display: inline-block;
  margin-right: 1em;
}
.feuillets-csl-right-inline {
  display: inline;
}
.feuillets-csl-indent {
  display: block;
  padding-left: 2em;
}
.feuillets-csl-link {
  text-decoration: underline;
  cursor: pointer;
}
.feuillets-csl-link-disabled {
  color: inherit;
  text-decoration: none;
  cursor: default;
}
.feuillets-csl-citation {
  display: inline;
}
[${CSL_BIBLIOGRAPHY_ANCHOR_ATTR}] { display: none; }
.feuillets-csl-bibliography-entry {
  line-height: var(--csl-line-spacing, 1);
  margin-bottom: var(--csl-entry-spacing, 0em);
  break-inside: avoid;
}
.feuillets-csl-bibliography-entry[data-csl-hanging-indent="true"] {
  padding-left: 2em;
  text-indent: -2em;
}
.feuillets-csl-bibliography-entry[data-csl-second-field-align] {
  display: grid;
  grid-template-columns: var(--csl-label-width, 3ch) minmax(0, 1fr);
  column-gap: 1em;
  padding-left: 0;
  text-indent: 0;
}
.feuillets-csl-bibliography-entry > .feuillets-csl-left-margin {
  grid-column: 1;
  margin-right: 0;
}
.feuillets-csl-bibliography-entry[data-csl-second-field-align="margin"] {
  margin-left: calc(-1 * (var(--csl-label-width, 3ch) + 1em));
}
.feuillets-csl-bibliography-entry > .feuillets-csl-right-inline {
  grid-column: 2;
}
`;

let staticSessionCounter = 0;

/**
 * Creates a unique ephemeral document ID for a static CSL render session.
 */
export function createStaticDocumentId(prefix: string, scopePath: string): string {
  return `${prefix}:${++staticSessionCounter}:${normalizePath(scopePath)}`;
}

export type StaticCslSource = {
  readonly path: string;
  readonly text?: string;
  readonly renderText?: string;
  readonly file?: TFile | null;
};

export type StaticCslRenderOptions = {
  readonly app: App;
  readonly settings: FeuilletsSettings;
  readonly host: CslCitationHost | null | undefined;
  readonly projectRoot: TFolder;
  readonly container: HTMLElement;
  readonly sources: readonly StaticCslSource[];
  readonly documentId: string;
};

const PROTECTED_TAGS = new Set(["CODE", "PRE", "SCRIPT", "STYLE", "A", "MJX-CONTAINER"]);

function isProtectedElement(element: Element): boolean {
  if (PROTECTED_TAGS.has(element.tagName) || element.classList?.contains(ILLUSTRATION_TABLE_CLASS)) return true;
  if (element.classList && element.classList.contains("feuillets-csl-citation")) return true;
  if (element.classList && element.classList.contains("feuillets-csl-bibliography")) return true;
  if (element.classList && element.classList.contains(PANDOC_XREF_RAW_CLASS)) return true;
  if (element.classList?.contains("math")) return true;
  return false;
}

const DOM_TEXT_NODE = 3;
const DOM_ELEMENT_NODE = 1;

type DomTextPart = { node: Node; text: string; code?: boolean };
type DomTextRun = {
  parent: Node;
  parts: DomTextPart[];
  text: string;
  noteIndex: number | undefined;
  occurrences: readonly ParsedPandocCitationOccurrence[];
};
type RegionOccurrence = { from: number; to: number; occurrence: ParsedPandocCitationOccurrence };
type CitationRegion = { text: string; syntax: string; occurrences: RegionOccurrence[]; links: number[] };

function isPlainBreak(node: Node | undefined): boolean {
  return node?.nodeType === DOM_ELEMENT_NODE
    && (node as Element).tagName === "BR"
    && (node as Element).attributes.length === 0
    && node.childNodes.length === 0;
}

function collectNoteAwareTextNodes(container: HTMLElement): DomTextRun[] | null {
  const notes = pairDomFootnotes(container);
  if (!notes) return null;
  const firstCalls = new Map(notes.map((note) => [note.call, note]));
  const runs: DomTextRun[] = [];
  const regions: CitationRegion[] = [];
  const createRegion = () => {
    const region: CitationRegion = { text: "", syntax: "", occurrences: [], links: [] };
    regions.push(region);
    return region;
  };
  const blockTags = new Set(["P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "TD", "TH", "FIGCAPTION"]);
  const inlineCode = (candidate: Node | undefined) => candidate?.nodeType === DOM_ELEMENT_NODE &&
    (candidate as Element).tagName === "CODE" && Boolean(candidate.textContent);
  const textPart = (candidate: Node): DomTextPart => candidate.nodeType === DOM_TEXT_NODE
    ? { node: candidate, text: candidate.nodeValue ?? "" }
    : { node: candidate, text: candidate.textContent ?? "", code: true };
  const visit = (node: Node, noteIndex: number | undefined, region: CitationRegion): void => {
    if (node.nodeType !== DOM_ELEMENT_NODE) return;
    const element = node as Element;
    if (isFootnoteSection(element) || isProtectedElement(element)) {
      if (element.tagName === "A") region.links.push(region.text.length);
      region.text += " ";
      region.syntax += " ";
      return;
    }
    if (isFootnoteCall(element)) {
      region.text += " ";
      region.syntax += " ";
      const note = firstCalls.get(element);
      if (note) visit(note.definition, note.noteIndex, createRegion());
      return;
    }
    const currentRegion = blockTags.has(element.tagName) ? createRegion() : region;
    const children = Array.from(node.childNodes);
    for (let index = 0; index < children.length; index++) {
      const child = children[index];
      if (child.nodeType !== DOM_TEXT_NODE && !inlineCode(child)) {
        visit(child, noteIndex, currentRegion);
        continue;
      }

      const parts: DomTextPart[] = [textPart(child)];
      // A protected inline code span may be literal citation affix text.
      // Keep structural parsing on a parallel mask so its keys and brackets
      // cannot participate. The edit still uses verified sibling boundaries.
      while (index + 1 < children.length) {
        const next = children[index + 1];
        if (next.nodeType === DOM_TEXT_NODE || inlineCode(next)) {
          parts.push(textPart(next));
          index++;
        } else if (isPlainBreak(next) && children[index + 2]?.nodeType === DOM_TEXT_NODE
          && children[index + 2].nodeValue?.startsWith("\n")) {
          parts.push({ node: next, text: "" }, textPart(children[index + 2]));
          index += 2;
        } else break;
      }
      const text = parts.map((part) => part.text).join("");
      const syntax = parts.map((part) => part.code ? "\u0000".repeat(part.text.length) : part.text).join("");
      const occurrences = parsePandocCitationDocument(text, maskProtectedContexts(syntax, true)).occurrences;
      const offset = currentRegion.text.length;
      currentRegion.text += text;
      currentRegion.syntax += syntax;
      for (const occurrence of occurrences) {
        currentRegion.occurrences.push({ from: offset + occurrence.from, to: offset + occurrence.to, occurrence });
      }
      if (occurrences.length) runs.push({ parent: node, parts, text, noteIndex, occurrences });
    }
  };
  visit(container, undefined, createRegion());
  const preserved = new Set<ParsedPandocCitationOccurrence>();
  for (const { text, syntax, occurrences, links } of regions) {
    const combined = parsePandocCitationDocument(text, maskProtectedContexts(syntax, true)).occurrences;
    let localIndex = 0;
    let linkIndex = 0;
    for (const { from, to, raw } of combined) {
      while (linkIndex < links.length && links[linkIndex] < from) linkIndex++;
      // The regional parse can see a bracketed group across a protected link.
      // Keep that entire group intact, including any local narrative fragments.
      if (raw.startsWith("[") && links[linkIndex] < to) {
        while (localIndex < occurrences.length && occurrences[localIndex].from < to) {
          const local = occurrences[localIndex++];
          if (local.from < from || local.to > to) return null;
          preserved.add(local.occurrence);
        }
        continue;
      }
      const local = occurrences[localIndex++];
      if (!local || from !== local.from || to !== local.to || raw !== local.occurrence.raw) return null;
    }
    if (localIndex !== occurrences.length) return null;
  }
  if (!preserved.size) return runs;
  return runs.map((run) => ({
    ...run,
    occurrences: run.occurrences.filter((occurrence) => !preserved.has(occurrence)),
  })).filter((run) => run.occurrences.length > 0);
}

type DomOccurrenceMapping = {
  readonly from: number;
  readonly to: number;
  readonly clusterId: string;
};

type RenderedDomOccurrence = { from: number; to: number; span: HTMLElement };

type PreparedDomReplacement = {
  readonly node: Node;
  readonly parent: Node;
  readonly nodes: Node[];
};

function* domContextNodes(container: Node): Generator<Node> {
  const pending = [container];
  while (pending.length) {
    const node = pending.pop()!;
    yield node;
    const children = node.childNodes;
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
  }
}

function captureDomContext(container: HTMLElement) {
  const { ownerDocument, parentNode } = container;
  const entries = Array.from(domContextNodes(container), (node) => ({
    node,
    parent: node.parentNode,
    value: node.nodeValue,
    attributes: node.nodeType === DOM_ELEMENT_NODE
      ? Array.from((node as Element).attributes, ({ name, value, namespaceURI }) => ({ name, value, namespaceURI }))
      : [],
  }));
  return () => {
    if (container.ownerDocument !== ownerDocument || container.parentNode !== parentNode) return false;
    let index = 0;
    for (const node of domContextNodes(container)) {
      const entry = entries[index++];
      if (!entry || entry.node !== node || entry.parent !== node.parentNode || entry.value !== node.nodeValue) return false;
      if (node.nodeType !== DOM_ELEMENT_NODE) continue;
      const attributes = (node as Element).attributes;
      if (attributes.length !== entry.attributes.length || entry.attributes.some(({ name, value, namespaceURI }, i) => {
        const attribute = attributes[i];
        return attribute.name !== name || attribute.value !== value || attribute.namespaceURI !== namespaceURI;
      })) return false;
    }
    return index === entries.length;
  };
}

/** Prepare edits per node so breaks outside a rendered group retain their identity. */
function prepareRunReplacements(
  run: DomTextRun,
  items: readonly RenderedDomOccurrence[],
  ownerDocument: Document,
  replacements: PreparedDomReplacement[]
): void {
  let index = 0;
  let offset = 0;
  for (const { node, text } of run.parts) {
    const end = offset + text.length;
    const next = items[index];
    if (next && next.from < end) {
      const nodes: Node[] = [];
      let cursor = 0;
      // A zero-width BR is removed only inside a rendered occurrence.
      while (index < items.length && items[index].from < end) {
        const { from, to, span } = items[index];
        const localFrom = from - offset;
        if (localFrom > cursor) nodes.push(ownerDocument.createTextNode(text.slice(cursor, localFrom)));
        if (localFrom >= 0) nodes.push(span);
        cursor = to - offset;
        if (to > end) break;
        index++;
      }
      if (cursor < text.length) nodes.push(ownerDocument.createTextNode(text.slice(cursor)));
      replacements.push({ node, parent: run.parent, nodes });
    }
    offset = end;
  }
}

/**
 * Applies native CSL citations to a static rendered DOM container.
 *
 * Scans the final container DOM for Pandoc citation patterns, resolves
 * multi-bibliography CSL resources, executes a single citeproc request on the Host,
 * validates both snapshots, then applies the prepared DOM edits synchronously.
 */
export async function applyNativeCslToStaticRender(
  options: StaticCslRenderOptions
): Promise<boolean> {
  const { app, settings, host, projectRoot, container, sources, documentId } = options;
  const anchors = Array.from(container.querySelectorAll<HTMLElement>(`[${CSL_BIBLIOGRAPHY_ANCHOR_ATTR}]`));
  if (anchors.length > 1) return false;
  const anchor = anchors[0];

  if (!host) {
    return false;
  }

  const runs = collectNoteAwareTextNodes(container);
  if (!runs?.length) {
    return false;
  }
  // Sibling ranges alone cannot detect moved subtrees, shifted footnote
  // indices, changes to protected contexts, or a relocated anchor.
  const isCurrentDomContext = captureDomContext(container);

  const clusters: CitationClusterInput[] = [];
  const globalOccurrences: ParsedPandocCitationOccurrence[] = [];
  const mappingsByRun = new Map<DomTextRun, DomOccurrenceMapping[]>();

  let syntheticOffset = 0;
  for (const run of runs) {
    const { text, noteIndex, occurrences } = run;
    const mappings: DomOccurrenceMapping[] = [];
    mappingsByRun.set(run, mappings);
    for (const occ of occurrences) {
      const globalFrom = syntheticOffset + occ.from;
      const globalTo = syntheticOffset + occ.to;
      const clusterId = `citation:${globalFrom}:${globalTo}`;

      const cluster: CitationClusterInput = {
        id: clusterId,
        items: occ.cluster.items,
        ...(noteIndex !== undefined ? { noteIndex } : {}),
      };

      clusters.push(cluster);
      globalOccurrences.push({
        ...occ,
        from: globalFrom,
        to: globalTo,
        clusterId,
        cluster,
      });

      mappings.push({ from: occ.from, to: occ.to, clusterId });
    }

    syntheticOffset += text.length + 1;
  }

  const compositeSources: CompositeCslSource[] = [];
  for (const source of sources) {
    let resolvedFile = source.file ?? null;
    if (!resolvedFile && source.path) {
      const candidate = app.vault.getAbstractFileByPath(normalizePath(source.path));
      if (candidate instanceof TFile && candidate.extension === "md") {
        resolvedFile = candidate;
      }
    }

    let sourceContent = source.renderText ?? source.text ?? "";
    if (!sourceContent && resolvedFile) {
      try {
        sourceContent = await app.vault.cachedRead(resolvedFile);
      } catch {
        // Leave the source empty when its file cannot be read.
      }
    }

    const isCiting = sourceContent.length > 0
      ? sourceContent.includes("@") && parsePandocCitationDocument(sourceContent, maskPandocCrossReferenceContexts(sourceContent)).occurrences.length > 0
      : (sources.length === 1 && globalOccurrences.length > 0);

    if (isCiting && !resolvedFile) {
      return false;
    }

    compositeSources.push({
      file: resolvedFile,
      citing: isCiting,
      path: source.path,
    });
  }

  const resourcesResolution = resolveCompositeCslResources(
    app,
    settings,
    projectRoot,
    compositeSources
  );

  if (resourcesResolution.status !== "ready") {
    return false;
  }

  const preparedDoc: ParsedPandocCitationDocument = {
    clusters,
    occurrences: globalOccurrences,
  };

  try {
    const snapshot = await host.renderPreparedDocument(
      documentId,
      preparedDoc,
      resourcesResolution.styleFile,
      resourcesResolution.bibliographyFiles,
      { includeBibliography: Boolean(anchor), locale: resolveDocumentCitationLocale(settings, projectRoot.path, compositeSources.find((source) => source.citing)?.file?.parent?.path) }
    );

    if (snapshot.status !== "ready") {
      return false;
    }

    if (!isUsableCslSnapshot(snapshot, preparedDoc.clusters)) {
      return false;
    }

    let bibliographyElement: HTMLElement | null = null;
    if (anchor) {
      const bibliography = snapshot.result.bibliography;
      if (!bibliography || !anchor.parentNode || anchor.ownerDocument !== container.ownerDocument) return false;
      const ownerDocument = anchor.ownerDocument;
      const section = createCslBibliographyElement(ownerDocument, "section");
      section.className = "feuillets-csl-bibliography";
      applyCslBibliographyLayout(section, bibliography.layout);
      if (bibliography.entries.length) {
        bibliographyElement = section;
        const heading = createCslBibliographyElement(ownerDocument, "h1");
        heading.textContent = t("bibliography.sectionTitle");
        bibliographyElement.appendChild(heading);
        for (const entry of bibliography.entries) {
          const entryElement = createCslBibliographyElement(ownerDocument, "div");
          entryElement.className = "feuillets-csl-bibliography-entry";
          applyCslBibliographyLayout(entryElement, bibliography.layout);
          renderCitationNodes(entry.content, entryElement, ownerDocument);
          bibliographyElement.appendChild(entryElement);
        }
      }
    }

    const preparedReplacements: PreparedDomReplacement[] = [];
    for (const [run, mappings] of mappingsByRun) {
      const ownerDocument = run.parts[0].node.ownerDocument;
      if (!ownerDocument) return false;
      const items: RenderedDomOccurrence[] = [];
      for (const mapping of mappings) {
        const rendered = snapshot.citationByClusterId.get(mapping.clusterId);
        if (!rendered) continue;

        const span = createPandocCitationSpan(ownerDocument, "feuillets-csl-citation");
        span.setAttribute("data-cluster-id", mapping.clusterId);
        span.setAttribute("data-csl-cluster-id", mapping.clusterId);
        renderCitationNodes(rendered.content, span, ownerDocument);
        items.push({ from: mapping.from, to: mapping.to, span });
      }
      if (items.length) prepareRunReplacements(run, items, ownerDocument, preparedReplacements);
    }

    if (!isCurrentDomContext()) return false;

    // No await or element construction after validation. Native edits to this
    // detached DOM normally complete synchronously; there is no rollback if a
    // DOM operation unexpectedly throws after the first write.
    for (const { node, parent, nodes } of preparedReplacements) {
      for (const replacement of nodes) parent.insertBefore(replacement, node);
      parent.removeChild(node);
    }

    if (anchor?.parentNode) {
      if (bibliographyElement) anchor.parentNode.insertBefore(bibliographyElement, anchor);
      anchor.parentNode.removeChild(anchor);
    }

    return true;
  } catch {
    return false;
  } finally {
    host.disposeDocument(documentId);
  }
}
