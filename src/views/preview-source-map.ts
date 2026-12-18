/* Repères de source pour l'aperçu (PreviewView) — et pour lui SEUL.
 *
 * Objectif : savoir, dans le DOM rendu, quel feuillet source a produit quel
 * bloc, pour pouvoir faire défiler l'aperçu jusqu'à la scène où se trouve le
 * curseur (synchronisation éditeur → aperçu), sans jamais recompiler.
 *
 * Pourquoi ce module existe plutôt qu'un ajout dans export-render.ts :
 *
 * 1. `compile()` produit bien des `segments` portant chacun son `path`
 *    (voir CompileSegment, services/compile-export.ts), mais le rendu
 *    concatène tous les segments et appelle `MarkdownRenderer` UNE fois :
 *    le DOM résultant ne conserve aucune frontière de segment.
 * 2. `stripObsidianCruft()` (export-render.ts) supprime tous les attributs
 *    `data-*` sauf `data-footnote-id`. Un attribut posé pendant le rendu
 *    serait donc effacé.
 * 3. export-render.ts est partagé par les QUATRE exporteurs : y ajouter un
 *    mode « annoté » ferait porter à l'export un besoin propre à l'aperçu.
 *
 * D'où la même technique que les pages Front (marqueurs textuels injectés
 * avant rendu, puis retirés du DOM après coup — voir FEUILLETS-FRONT dans
 * export-render.ts), mais appliquée en AVAL du pipeline commun : le
 * marquage est injecté dans le markdown que l'aperçu passe au rendu, et
 * converti en attributs APRÈS le retour de `renderManuscriptHtml*` — donc
 * après `stripObsidianCruft`, hors de sa portée.
 */

import { frenchTypography } from "../utils/core.js";
import { GFM, parser } from "@lezer/markdown";
import { decodeXmlEntities } from "../utils/xml.js";
import { footnoteCallId, footnoteCallsInOrder } from "../services/footnote-dom.js";
import { joinCompiledSegments } from "../services/compile-segments.js";
import {
  documentLayoutBlocks,
  isOrdinaryLayoutParagraph,
  isNestedImageLine,
  nestedImageLineRanges,
  pairPartnerBlockFor,
  questionsHeaderLineRange,
  resolveNestedImageTarget,
  resolvePairWithNextTarget,
  resolveQuestionItemTarget,
  resolveQuestionsBlockTarget,
} from "../services/document-layout.js";
import { createSourceAnchor, resolveParagraphSourceAnchor, resolveSourceAnchor, type SourceAnchor } from "../services/source-anchor.js";
import type { DocumentLayoutTarget } from "../services/document-layout-actions.js";
import type { LayoutDirectiveContext } from "../utils/editor-layout-directives.js";
import { lineColToOffset } from "../utils/scrivenings-editor-adapter.js";

export type SourceSegment = {
  path: string | null;
  text: string;
  frontType?: string | null;
  sceneBreakBefore?: boolean;
};

/** Préfixe volontairement improbable dans un manuscrit, et sur une ligne
 * seule pour que Markdown en fasse un paragraphe distinct — donc un élément
 * DOM identifiable, jamais fondu dans le texte voisin. */
export const SOURCE_MARKER_PREFIX = "FEUILLETS-SRC:";

/** Attribut posé sur le premier bloc rendu de chaque feuillet source. */
export const SOURCE_PATH_ATTR = "data-source-path";

/** Injecte un marqueur de source devant chaque segment ayant un chemin.
 * Les segments sans chemin (titres de partie/chapitre générés, qui n'ont
 * pas de fiche propre) sont laissés tels quels : ils appartiennent
 * visuellement à la scène qui suit. */
export function markSegments(segments: SourceSegment[]): SourceSegment[] {
  return segments.map((seg) =>
    seg.path ? { ...seg, text: `${SOURCE_MARKER_PREFIX}${seg.path}\n\n${seg.text}` } : seg
  );
}

/** Même marquage, appliqué au markdown concaténé — nécessaire car
 * `renderManuscriptHtmlWithFrontPages` n'utilise les segments que lorsqu'au
 * moins l'un d'eux est une page Front ; sinon il rend le markdown reçu. Le
 * séparateur doit être celui utilisé par `compile()` pour joindre les
 * segments, faute de quoi les deux chemins de rendu divergeraient. */
export function markManuscript(segments: SourceSegment[], separator: string): string {
  return joinCompiledSegments(markSegments(segments), separator);
}

type MarkerHost = {
  querySelectorAll(selector: string): ArrayLike<Element>;
};

function isSourceMarkerElement(el: Element | null): boolean {
  return !!el && el.tagName?.toLowerCase() === "p" && (el.textContent || "").trim().startsWith(SOURCE_MARKER_PREFIX);
}

/** Convertit les paragraphes-marqueurs du DOM rendu en attributs
 * `data-source-path` posés sur le bloc SUIVANT, puis retire les marqueurs.
 * À appeler après `renderManuscriptHtml*`, jamais avant.
 *
 * @returns la liste ordonnée des chemins effectivement repérés.
 */
export function applySourceMarkers(containerEl: MarkerHost): string[] {
  const found: string[] = [];
  const candidates = Array.from(containerEl.querySelectorAll("p"));

  for (const marker of candidates) {
    const text = (marker.textContent || "").trim();
    if (!text.startsWith(SOURCE_MARKER_PREFIX)) continue;

    const path = text.slice(SOURCE_MARKER_PREFIX.length).trim();
    if (!path) {
      marker.remove();
      continue;
    }

    /* Le repère reste sur le VRAI premier bloc exporté. Aucun titre ni
       conteneur propre à PreviewView ne doit entrer dans le flux paginé :
       l'aperçu doit reproduire strictement le modèle d'export. Si une variante
       a vidé tout le feuillet, ne jamais transférer le repère sur le marqueur
       du feuillet suivant. */
    const next = nextElement(marker);
    const target = (next && !isSourceMarkerElement(next)) ? next : (next ? null : marker.parentElement);
    if (target && typeof target.setAttribute === "function") {
      target.setAttribute(SOURCE_PATH_ATTR, path);
      found.push(path);
    }
    marker.remove();
  }
  return found;
}

function nextElement(el: Element): Element | null {
  const next = el.nextElementSibling;
  return next && next !== el ? next : null;
}

/* ================= Repères de BLOC (clic Aperçu → éditeur) =================
 *
 * Ce qui précède (SOURCE_PATH_ATTR) situe un FEUILLET ; ce qui suit situe un
 * BLOC Markdown à l'intérieur de ce feuillet (paragraphe, titre, liste,
 * citation, code, tableau…), pour que PreviewView puisse, au clic, placer le
 * curseur au bon endroit dans l'éditeur — sans jamais comparer de texte.
 *
 * La seule source de position acceptée est `MetadataCache.getFileCache(file)
 * .sections` : les couples ligne/colonne du FICHIER MARKDOWN ORIGINAL,
 * jamais recalculés depuis le rendu. Reste alors à savoir QUEL bloc rendu
 * correspond à QUELLE SectionCache, dans l'ordre — sans marqueur par bloc
 * (voir preview-scroll-sync.ts, même audit : un marqueur par bloc casserait
 * les listes et les blocs de code qu'il traverse).
 *
 * La solution retenue s'appuie sur le marqueur EXISTANT (un seul par
 * feuillet, déjà posé par `markSegments`) : les blocs qui suivent ce
 * marqueur, dans l'ordre, sont soit un ou deux titres ARTIFICIELS insérés
 * par Feuillets (titre de scène, éventuel sous-titre — jamais plus, jamais
 * fondés sur une SectionCache), soit le corps réel du feuillet, un bloc par
 * SectionCache, dans le même ordre. Le nombre de titres artificiels
 * (`leadingSkip`, 0/1/2) est fourni par l'appelant : PreviewView le connaît
 * exactement (c'est lui qui les a générés), il n'est jamais deviné ici.
 *
 * `applyBlockSourceMarkers` avance donc, pour chaque marqueur reconnu,
 * EXACTEMENT `leadingSkip + sections.length` éléments à partir du marqueur —
 * jamais « jusqu'au marqueur suivant », qui engloberait à tort un titre de
 * dossier/chapitre généré (segment SANS chemin, donc sans marqueur) placé
 * juste après ce feuillet dans le flux. Si le conteneur ne fournit pas assez
 * d'éléments réels pour ce quota, CE feuillet n'est pas repéré au niveau
 * bloc : mieux vaut renoncer que repérer au mauvais endroit.
 *
 * Doit être appelée AVANT `applySourceMarkers` (qui retire les marqueurs) —
 * cette fonction-ci ne les retire jamais elle-même, elle ne fait que lire
 * leur position dans le DOM. */

export type SourceLineCol = { line: number; col: number };

/** Position d'un bloc dans le fichier Markdown ORIGINAL — copie directe de
 * `SectionCache.position`, jamais une position recalculée. */
export type SourceTextReplacement = { from: number; to: number; text: string };

export type SourceBlockPosition = { start: SourceLineCol; end: SourceLineCol; text?: string; replacements?: readonly SourceTextReplacement[] };

/** Repères d'un feuillet : ses sections réelles, dans l'ordre du fichier
 * (frontmatter déjà exclu), et le nombre de blocs de titre ARTIFICIELS que
 * PreviewView a insérés devant elles dans le rendu. */
export type SourceBlockMap = {
  leadingSkip: number;
  sections: SourceBlockPosition[];
  raw?: string;
  footnotes?: Map<string, SourceBlockPosition>;
};

/** Chemin du feuillet porté par un BLOC repéré ligne à ligne.
 *
 * Volontairement DISTINCT de `SOURCE_PATH_ATTR`. Ce dernier a une sémantique
 * que toute la synchronisation de défilement tient pour acquise : « posé sur
 * le PREMIER bloc rendu de chaque feuillet », donc exactement une occurrence
 * par feuillet. `sectionForPath` (preview-view.ts) borne la section d'un
 * feuillet par le repère SUIVANT dans le document ; réutiliser le même
 * attribut ici ferait de chaque paragraphe un repère, et la « section » d'un
 * feuillet se réduirait à la hauteur d'un seul paragraphe — plus courte que
 * le cadre, donc d'amplitude nulle, ce qui fige les DEUX sens de la
 * synchronisation (régression constatée et mesurée en conditions réelles :
 * cible constante à 10⁻¹³ près pendant que la source défilait). */
export const SOURCE_BLOCK_PATH_ATTR = "data-source-block-path";

export const SOURCE_START_LINE_ATTR = "data-source-start-line";
export const SOURCE_START_COL_ATTR = "data-source-start-col";
export const SOURCE_END_LINE_ATTR = "data-source-end-line";
export const SOURCE_END_COL_ATTR = "data-source-end-col";
export const SOURCE_TEXT_ATTR = "data-source-text";
export const SOURCE_QUESTION_INDEX_ATTR = "data-source-question-index";
export const SOURCE_IMAGE_INDEX_ATTR = "data-source-image-index";
const SOURCE_REPLACEMENTS_ATTR = "data-source-replacements";

export function blockSourceReplacements(element: Pick<Element, "getAttribute">): SourceTextReplacement[] {
  const json = element.getAttribute(SOURCE_REPLACEMENTS_ATTR);
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.filter((entry: unknown): entry is SourceTextReplacement => {
      if (!entry || typeof entry !== "object") return false;
      return "from" in entry && typeof entry.from === "number" && Number.isInteger(entry.from) && entry.from >= 0
        && "to" in entry && typeof entry.to === "number" && Number.isInteger(entry.to) && entry.to > entry.from
        && "text" in entry && typeof entry.text === "string";
    });
  } catch { return []; }
}

function markQuestionItems(block: Element): void {
  if (!block.classList?.contains("feuillets-role-questions") && block.getAttribute?.("data-callout") !== "questions") return;
  let index = 0;
  const visit = (node: Element, inListItem: boolean): void => {
    for (const child of Array.from(node.children ?? [])) {
      const tag = child.tagName?.toUpperCase();
      if (tag === "LI" && !inListItem && node.tagName?.toUpperCase() === "OL") {
        child.setAttribute(SOURCE_QUESTION_INDEX_ATTR, String(index++));
        visit(child, true);
      } else {
        visit(child, inListItem || tag === "LI");
      }
    }
  };
  visit(block, false);
}

function countImgsInElement(el: Element): number {
  let count = 0;
  for (const child of Array.from(el.children ?? [])) {
    if (child.tagName?.toUpperCase() === "IMG") count++;
    else count += countImgsInElement(child);
  }
  return count;
}

function markNestedImages(block: Element, source: string | undefined): void {
  const isBlockquoteOrCallout = block.tagName?.toUpperCase() === "BLOCKQUOTE"
    || Boolean(block.classList?.contains("feuillets-semantic-role"))
    || Boolean(block.classList?.contains("callout"))
    || Boolean(block.getAttribute?.("data-callout"));
  if (!isBlockquoteOrCallout || !source) return;
  const candidates: Element[] = [];
  const visit = (node: Element): void => {
    for (const child of Array.from(node.children ?? [])) {
      const tag = child.tagName?.toUpperCase();
      if (tag === "BLOCKQUOTE" || tag === "TABLE" || tag === "OL" || tag === "UL" || tag === "LI") continue;
      if (child.classList?.contains("callout-title")) continue;
      if ((tag === "P" || tag === "FIGURE") && countImgsInElement(child) === 1 && (child.textContent || "").trim() === "") {
        candidates.push(child);
        continue;
      }
      visit(child);
    }
  };
  visit(block);
  if (!candidates.length) return;
  const sourceImages = source.split("\n").slice(1).filter(isNestedImageLine);
  if (sourceImages.length !== candidates.length) return;
  candidates.forEach((element, index) => element.setAttribute(SOURCE_IMAGE_INDEX_ATTR, String(index)));
}

function stampBlockSourceAttributes(el: Element, path: string, pos: SourceBlockPosition): void {
  if (typeof el.setAttribute !== "function") return;
  el.setAttribute(SOURCE_BLOCK_PATH_ATTR, path);
  el.setAttribute(SOURCE_START_LINE_ATTR, String(pos.start.line));
  el.setAttribute(SOURCE_START_COL_ATTR, String(pos.start.col));
  el.setAttribute(SOURCE_END_LINE_ATTR, String(pos.end.line));
  el.setAttribute(SOURCE_END_COL_ATTR, String(pos.end.col));
  if (pos.text !== undefined) el.setAttribute(SOURCE_TEXT_ATTR, pos.text);
  if (pos.replacements?.length) el.setAttribute(SOURCE_REPLACEMENTS_ATTR, JSON.stringify(pos.replacements));
  markQuestionItems(el);
  markNestedImages(el, pos.text);
}

function isNonBodyBlockElement(el: Element): boolean {
  const tag = el.tagName?.toLowerCase();
  if (el.classList?.contains("footnotes")) return true;
  // Obsidian renders both standalone comments and lines containing only NBSP
  // as paragraphs. They can stay in the page layout without consuming a source block.
  if (tag === "p" && !el.children.length && !(el.textContent || "").trim()) return true;
  return false;
}

/** Repérage fail-closed pour un feuillet rendu seul (sans marqueur textuel
 * `FEUILLETS-SRC:`, ex. mode Scène). Abandonne dès que le nombre d'éléments
 * DOM réels ne correspond pas exactement à `leadingSkip + sections.length`. */
export function applySingleFileBlockSourceMarkers(
  containerEl: { children: ArrayLike<Element> },
  path: string,
  info: SourceBlockMap | null | undefined,
): void {
  if (!path || !info || !info.sections.length) return;
  const children = Array.from(containerEl.children).filter((el) => !isNonBodyBlockElement(el));
  const need = info.leadingSkip + info.sections.length;
  if (children.length !== need) return;
  children.slice(info.leadingSkip).forEach((el, i) => stampBlockSourceAttributes(el, path, info.sections[i]));
}

export function applyBlockSourceMarkers(
  containerEl: MarkerHost,
  blocksByPath: ReadonlyMap<string, SourceBlockMap>
): void {
  const markers = Array.from(containerEl.querySelectorAll("p")).filter(isSourceMarkerElement);

  for (const marker of markers) {
    const path = (marker.textContent || "").trim().slice(SOURCE_MARKER_PREFIX.length).trim();
    if (!path) continue;
    const info = blocksByPath.get(path);
    if (!info || !info.sections.length) continue;

    const need = info.leadingSkip + info.sections.length;
    const collected: Element[] = [];
    let node: Element | null = marker.nextElementSibling;
    while (node && !isSourceMarkerElement(node) && collected.length < need) {
      if (!isNonBodyBlockElement(node)) collected.push(node);
      node = node.nextElementSibling;
    }
    if (collected.length < need) continue; // pas assez de blocs avant le feuillet suivant : abandon fail-closed

    const bodyBlocks = collected.slice(info.leadingSkip);
    bodyBlocks.forEach((el, i) => stampBlockSourceAttributes(el, path, info.sections[i]));
  }
}


type TextOffsets = { source: Array<number | null>; rendered: Array<number | null> };
const textOffsetParser = parser.configure(GFM);
const markdownDelimiters = new Set([
  "EmphasisMark", "StrikethroughMark", "HeaderMark", "QuoteMark", "ListMark",
  "CodeMark", "CodeInfo", "TableDelimiter", "HardBreak", "HTMLTag",
]);

type PreviewFootnote = { path: string; position: SourceBlockPosition };

/** Reuses the rendered call's ID so that namespaced and renumbered notes
 * retain the coordinates of their original definition after pagination. */
export function collectPreviewFootnotePositions(
  container: HTMLElement, sources: ReadonlyMap<string, SourceBlockMap>,
): Map<string, PreviewFootnote> {
  const positions = new Map<string, PreviewFootnote>();
  const ambiguous = new Set<string>();
  const blocks = new Set(Array.from(container.querySelectorAll("sup.footnote-ref"),
    (call) => call.closest(`[${SOURCE_BLOCK_PATH_ATTR}]`)));
  for (const block of blocks) {
    if (!block) continue;
    const path = block.getAttribute(SOURCE_BLOCK_PATH_ATTR);
    if (!path) continue;
    const definitions = sources.get(path)?.footnotes;
    if (!definitions?.size) continue;
    const text = block.getAttribute(SOURCE_TEXT_ATTR) ?? "";
    const labels: Array<string | null> = [];
    textOffsetParser.parse(text).iterate({
      enter(node) {
        if (node.name !== "Link") return;
        if (text[node.from - 1] === "^") labels.push(null);
        else if (text.startsWith("[^", node.from)) labels.push(text.slice(node.from + 2, node.to - 1));
      },
    });
    const calls = footnoteCallsInOrder(block);
    if (calls.length !== labels.length) continue;
    calls.forEach((call, index) => {
      const id = footnoteCallId(call);
      const label = labels[index];
      if (!id || ambiguous.has(id) || !label) return;
      const position = definitions.get(label);
      if (!position) return;
      const previous = positions.get(id);
      if (previous && previous.position !== position) {
        ambiguous.add(id);
        positions.delete(id);
      } else positions.set(id, { path, position });
    });
  }
  return positions;
}

export function applyPreviewFootnotePositions(doc: Document, positions: ReadonlyMap<string, PreviewFootnote>): void {
  for (const content of Array.from(doc.querySelectorAll(".pdf-page-footnote-content"))) {
    const position = positions.get(content.parentElement?.id ?? "");
    if (position) stampBlockSourceAttributes(content, position.path, position.position);
  }
}

/** Checks the actual typography output before mapping its visible characters. */
function verifiedTextOffsets(source: string, rendered: string): TextOffsets | null {
  for (const text of [source, frenchTypography(source, false)]) {
    const spans: Array<{ from: number; to: number }> = [];
    let index = 0;
    for (let target = 0; target < text.length; target++) {
      const from = index;
      if (source[index] === text[target]) index++;
      else if (source.slice(index, index + 3) === "..." && text[target] === "…") index += 3;
      else if ((source[index] === "'" && text[target] === "’")
        || (source[index] === '"' && (text[target] === "«" || text[target] === "»"))) index++;
      else if (text[target] === "\u202f") {
        while (source[index] === " " || source[index] === "\t") index++;
      } else break;
      spans.push({ from, to: index });
    }
    if (index !== source.length || spans.length !== text.length) continue;
    const hidden = new Uint8Array(text.length);
    const hide = (from: number, to: number): void => { hidden.fill(1, from, to); };
    const entities = new Map<number, { to: number; value: string }>();
    textOffsetParser.parse(text).iterate({
      enter(node) {
        if (node.name === "Image") {
          hide(node.from, node.to);
          return false;
        }
        if (markdownDelimiters.has(node.name)) hide(node.from, node.to);
        if (node.name === "Escape") hide(node.from, node.from + 1);
        if (node.name === "Entity") {
          const entity = text.slice(node.from, node.to);
          entities.set(node.from, { to: node.to, value: entity === "&nbsp;" ? "\u00a0" : decodeXmlEntities(entity) });
        }
        if (node.name === "Link") {
          if (text.startsWith("[^", node.from) || text[node.from - 1] === "^") {
            hide(text[node.from - 1] === "^" ? node.from - 1 : node.from, node.to);
            return false;
          }
          if (text[node.from - 1] === "[" && text[node.to] === "]") {
            const pipe = text.indexOf("|", node.from + 1);
            hide(node.from - 1, pipe >= 0 && pipe < node.to ? pipe + 1 : node.from + 1);
            hide(node.to - 1, node.to + 1);
            return false;
          }
          const marks = node.node.getChildren("LinkMark");
          if (marks.length >= 2 && text.slice(marks[1].from, marks[1].to) === "]") {
            hide(marks[0].from, marks[0].to);
            hide(marks[1].from, node.to);
          }
        }
      },
    });
    const characters: Array<{ value: string; from: number; to: number }> = [];
    for (let offset = 0; offset < text.length; offset++) {
      if (hidden[offset]) continue;
      const entity = entities.get(offset);
      if (entity) {
        characters.push({ value: entity.value, from: spans[offset].from, to: spans[entity.to - 1].to });
        offset = entity.to - 1;
      } else {
        characters.push({ value: text[offset], ...spans[offset] });
      }
    }
    const offsets: TextOffsets = {
      source: Array<number | null>(source.length + 1).fill(null),
      rendered: Array<number | null>(rendered.length + 1).fill(null),
    };
    const map = (first: number, last: number, start: number, end: number): void => {
      for (let offset = first; offset < last; offset++) {
        const span = characters[offset];
        for (let raw = span.from; raw < span.to; raw++) offsets.source[raw] = start;
      }
      for (let offset = start; offset < end; offset++) offsets.rendered[offset] = characters[first].from;
    };
    const whitespace = (char: string): boolean => char === " " || char === "\n" || char === "\r" || char === "\t";
    let from = 0;
    let to = 0;
    while (from < characters.length && to < rendered.length) {
      const first = from;
      const start = to;
      const value = characters[from].value;
      if (rendered.startsWith(value, to)) {
        from++;
        to += value.length;
      } else if (whitespace(value)) {
        while (from < characters.length && whitespace(characters[from].value)) from++;
        while (to < rendered.length && whitespace(rendered[to])) to++;
      } else if (whitespace(rendered[to])) {
        to++;
        continue;
      } else {
        break;
      }
      map(first, from, start, to);
    }
    while (from < characters.length && whitespace(characters[from].value)) {
      map(from, from + 1, to, to);
      from++;
    }
    while (to < rendered.length && whitespace(rendered[to])) to++;
    if (from !== characters.length || to !== rendered.length) continue;
    offsets.source[source.length] = rendered.length;
    offsets.rendered[rendered.length] = source.length;
    return offsets;
  }
  return null;
}

function substitutedText(source: string, replacements: readonly SourceTextReplacement[]): string {
  let text = source;
  for (const replacement of [...replacements].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, replacement.from) + replacement.text + text.slice(replacement.to);
  }
  return text;
}

function substitutedOffset(offset: number, replacements: readonly SourceTextReplacement[], reverse = false): number {
  let shift = 0;
  for (const replacement of [...replacements].sort((a, b) => a.from - b.from)) {
    const start = replacement.from + (reverse ? shift : 0);
    const end = reverse ? start + replacement.text.length : replacement.to;
    if (offset < start) break;
    if (offset < end) return reverse ? replacement.from : replacement.from + shift;
    shift += replacement.text.length - (replacement.to - replacement.from);
  }
  return offset + (reverse ? -shift : shift);
}

export function createSourceTextOffsets(source: string, rendered: string, replacements: readonly SourceTextReplacement[] = []) {
  const text = substitutedText(source, replacements);
  const identity = text === rendered;
  const offsets = identity ? null : verifiedTextOffsets(text, rendered);
  if (!identity && !offsets) return null;
  return {
    toRendered(offset: number): number | null {
      const transformed = substitutedOffset(offset, replacements);
      return identity ? transformed : offsets?.source[transformed] ?? null;
    },
    toSource(offset: number): number | null {
      const transformed = identity ? offset : offsets?.rendered[offset];
      return transformed == null ? null : substitutedOffset(transformed, replacements, true);
    },
  };
}

export function sourceOffsetToRenderedOffset(source: string, rendered: string, offset: number, replacements: readonly SourceTextReplacement[] = []): number | null {
  return createSourceTextOffsets(source, rendered, replacements)?.toRendered(offset) ?? null;
}

export function renderedOffsetToSourceOffset(source: string, rendered: string, offset: number, replacements: readonly SourceTextReplacement[] = []): number | null {
  return createSourceTextOffsets(source, rendered, replacements)?.toSource(offset) ?? null;
}

export interface PreviewLayoutBlockTarget {
  path: string;
  blockEl: Element;
  startLine: number;
  startCol: number;
  isParagraph: boolean;
  isImage: boolean;
  isNestedImage: boolean;
  isQuestionsBlock: boolean;
  nestedImageIndex: number | null;
  questionIndex: number | null;
  target: DocumentLayoutTarget;
  context: LayoutDirectiveContext;
}

/** Finds the source-mapped block element for a Preview DOM event target,
 * including padding clicks inside `.feuillets-doc-media-figure`. */
export function previewLayoutBlockElement(targetEl: Element | null): Element | null {
  if (!targetEl || typeof targetEl.closest !== "function") return null;
  const direct = targetEl.closest(`[${SOURCE_START_LINE_ATTR}]`);
  if (direct) return direct;
  const figure = targetEl.closest(".feuillets-doc-media-figure");
  if (!figure) return null;
  const candidates = figure.querySelectorAll(`[${SOURCE_START_LINE_ATTR}]`);
  return candidates.length === 1 ? candidates[0] : null;
}

/** Strict fail-closed resolution of a clicked Preview block back to its exact
 * Markdown source block and optional numbered question item. Returns null if
 * any attribute is missing, if the block belongs to a front page, if the live
 * or disk content no longer matches the rendered source text verbatim at the
 * exact line/column offsets, or if the anchor cannot round-trip unambiguously. */
export function resolvePreviewLayoutTarget(
  targetEl: Element | null,
  currentContent: string,
  diskContent?: string,
): PreviewLayoutBlockTarget | null {
  const blockEl = previewLayoutBlockElement(targetEl);
  if (!blockEl) return null;
  if (typeof blockEl.closest === "function" && blockEl.closest(".feuillets-frontpage")) return null;

  const path = blockEl.getAttribute(SOURCE_BLOCK_PATH_ATTR);
  const startLine = Number(blockEl.getAttribute(SOURCE_START_LINE_ATTR));
  const startCol = Number(blockEl.getAttribute(SOURCE_START_COL_ATTR));
  const endLine = Number(blockEl.getAttribute(SOURCE_END_LINE_ATTR));
  const endCol = Number(blockEl.getAttribute(SOURCE_END_COL_ATTR));
  const expectedText = blockEl.getAttribute(SOURCE_TEXT_ATTR);

  if (
    !path || expectedText === null || expectedText.length === 0
    || !Number.isInteger(startLine) || startLine < 0
    || !Number.isInteger(startCol) || startCol < 0
    || !Number.isInteger(endLine) || endLine < startLine
    || !Number.isInteger(endCol) || endCol < 0
  ) {
    return null;
  }

  const startOffset = lineColToOffset(currentContent, { line: startLine, ch: startCol });
  const endOffset = lineColToOffset(currentContent, { line: endLine, ch: endCol });
  if (endOffset <= startOffset || currentContent.slice(startOffset, endOffset) !== expectedText) return null;

  if (diskContent !== undefined && diskContent !== currentContent) {
    const diskStart = lineColToOffset(diskContent, { line: startLine, ch: startCol });
    const diskEnd = lineColToOffset(diskContent, { line: endLine, ch: endCol });
    if (diskStart !== startOffset || diskEnd !== endOffset || diskContent.slice(diskStart, diskEnd) !== expectedText) {
      return null;
    }
  }

  const blocks = documentLayoutBlocks(currentContent);
  const blockIndex = blocks.findIndex(
    (candidate) => candidate.startOffset === startOffset && candidate.endOffset === endOffset,
  );
  if (blockIndex < 0) return null;
  const block = blocks[blockIndex];

  const blockAnchor = createSourceAnchor(currentContent, block.startOffset, block.endOffset);
  if (!blockAnchor) return null;
  const verifiedBlock = resolveSourceAnchor(blockAnchor, currentContent);
  if (!verifiedBlock || verifiedBlock.start !== block.startOffset || verifiedBlock.end !== block.endOffset) return null;

  // 1. Nested standalone image inside a blockquote / semantic callout (strictly disjoint from parent block).
  if (block.kind === "blockquote" && targetEl && typeof targetEl.closest === "function") {
    const nestedImgEl = targetEl.closest(`[${SOURCE_IMAGE_INDEX_ATTR}]`);
    if (nestedImgEl && nestedImgEl !== blockEl && typeof blockEl.contains === "function" && blockEl.contains(nestedImgEl)) {
      const strictBlock = resolveParagraphSourceAnchor(blockAnchor, currentContent);
      if (!strictBlock || strictBlock.start !== startOffset || strictBlock.end !== endOffset) return null;
      const imageIndex = nestedImgEl.getAttribute(SOURCE_IMAGE_INDEX_ATTR);
      const idx = imageIndex && /^\d+$/u.test(imageIndex) ? Number(imageIndex) : -1;
      const imageRanges = nestedImageLineRanges(currentContent, block);
      if (!Number.isInteger(idx) || idx < 0 || idx >= imageRanges.length) return null;
      const range = imageRanges[idx];
      const nestedAnchor = createSourceAnchor(currentContent, range.start, range.end);
      const verifiedNested = nestedAnchor ? resolveNestedImageTarget(nestedAnchor, currentContent, blocks) : null;
      if (!nestedAnchor || !verifiedNested || verifiedNested.start !== range.start || verifiedNested.end !== range.end) return null;
      if (diskContent !== undefined && diskContent !== currentContent) {
        const diskNested = resolveNestedImageTarget(nestedAnchor, diskContent);
        const diskBlock = resolveParagraphSourceAnchor(blockAnchor, diskContent);
        if (!diskBlock || diskBlock.start !== startOffset || diskBlock.end !== endOffset) return null;
        if (!diskNested || diskNested.start !== range.start || diskNested.end !== range.end
          || diskNested.block.startOffset !== startOffset || diskNested.block.endOffset !== endOffset) return null;
      }
      return {
        path,
        blockEl,
        startLine: range.line,
        startCol: 0,
        isParagraph: false,
        isImage: false,
        isNestedImage: true,
        isQuestionsBlock: false,
        nestedImageIndex: idx,
        questionIndex: null,
        target: { nestedImageAnchor: nestedAnchor },
        context: {
          block: {
            kind: block.kind,
            role: block.role ?? null,
            start: block.startLine,
            end: block.endLine,
            startOffset: block.startOffset,
            endOffset: block.endOffset,
            anchor: blockAnchor,
          },
          nestedImage: { anchor: nestedAnchor, range: { start: range.line, end: range.line, startOffset: range.start, endOffset: range.end } },
          question: null,
          pagination: false,
        },
      };
    }
  }

  // 2. Collective `[!questions]` block header anchor (strictly disjoint from every individual question line).
  let blockAnswerAnchor: SourceAnchor | undefined;
  const isQuestionsBlock = block.role === "questions";
  if (isQuestionsBlock) {
    const header = questionsHeaderLineRange(currentContent, block);
    const headerAnchor = header ? createSourceAnchor(currentContent, header.start, header.end) : null;
    const verifiedHeader = headerAnchor ? resolveQuestionsBlockTarget(headerAnchor, currentContent, blocks) : null;
    if (headerAnchor && verifiedHeader && verifiedHeader.block.startOffset === block.startOffset) {
      blockAnswerAnchor = headerAnchor;
    }
  }

  let questionIndex: number | null = null;
  let questionAnchor: SourceAnchor | undefined;
  let questionRange: { start: number; end: number; startOffset: number; endOffset: number } | null = null;
  if (isQuestionsBlock && targetEl && typeof targetEl.closest === "function") {
    const questionEl = targetEl.closest(`[${SOURCE_QUESTION_INDEX_ATTR}]`);
    if (questionEl && (questionEl === blockEl || (typeof blockEl.contains === "function" && blockEl.contains(questionEl)))) {
      const idx = Number.parseInt(questionEl.getAttribute(SOURCE_QUESTION_INDEX_ATTR) || "", 10);
      if (Number.isInteger(idx) && idx >= 0) {
        const lines = currentContent.split("\n");
        const questionLines: number[] = [];
        for (let line = block.startLine + 1; line <= block.endLine; line++) {
          if (/^\s*>\s*\d+[.)]\s+/u.test(lines[line] ?? "")) questionLines.push(line);
        }
        if (idx >= questionLines.length) return null;
        const qLine = questionLines[idx];
        let qStart = 0;
        for (let i = 0; i < qLine; i++) qStart += lines[i].length + 1;
        const qEnd = qStart + lines[qLine].length;
        const anchor = createSourceAnchor(currentContent, qStart, qEnd);
        const verifiedQ = anchor ? resolveQuestionItemTarget(anchor, currentContent, blocks) : null;
        if (!anchor || !verifiedQ || verifiedQ.start !== qStart || verifiedQ.end !== qEnd) return null;
        questionIndex = idx;
        questionAnchor = anchor;
        questionRange = { start: qLine, end: qLine, startOffset: qStart, endOffset: qEnd };
      }
    }
  }

  const isParagraph = isOrdinaryLayoutParagraph(currentContent, block);
  const isImage = block.kind === "image";

  let pairPartnerAnchor: SourceAnchor | undefined;
  const partnerBlock = pairPartnerBlockFor(blockIndex, blocks);
  if (partnerBlock) {
    const candidatePartner = createSourceAnchor(currentContent, partnerBlock.startOffset, partnerBlock.endOffset);
    const verifiedPair = candidatePartner ? resolvePairWithNextTarget(blockAnchor, candidatePartner, currentContent, blocks) : null;
    if (candidatePartner && verifiedPair && verifiedPair.first.startOffset === block.startOffset && verifiedPair.second.startOffset === partnerBlock.startOffset) {
      let diskOk = true;
      if (diskContent !== undefined && diskContent !== currentContent) {
        const diskPair = resolvePairWithNextTarget(blockAnchor, candidatePartner, diskContent);
        diskOk = Boolean(diskPair && diskPair.first.startOffset === block.startOffset && diskPair.second.startOffset === partnerBlock.startOffset);
      }
      if (diskOk) pairPartnerAnchor = candidatePartner;
    }
  }

  return {
    path,
    blockEl,
    startLine,
    startCol,
    isParagraph,
    isImage,
    isNestedImage: false,
    isQuestionsBlock,
    nestedImageIndex: null,
    questionIndex,
    target: {
      paginationAnchor: blockAnchor,
      pairPartnerAnchor,
      paragraphAnchor: isParagraph ? blockAnchor : undefined,
      imageAnchor: isImage ? blockAnchor : undefined,
      blockAnswerAnchor,
      questionAnchor,
    },
    context: {
      block: {
        kind: block.kind,
        role: block.role ?? null,
        start: block.startLine,
        end: block.endLine,
        startOffset: block.startOffset,
        endOffset: block.endOffset,
        anchor: blockAnchor,
      },
      blockAnswerAnchor,
      pairPartnerAnchor,
      question: questionRange ? { anchor: questionRange } : null,
      pagination: true,
    },
  };
}
