import { Component, editorInfoField, type App } from "obsidian";
import type { RenderedCitation } from "../api/citation-engine.js";
import { createScopedElement, renderCitationNodes } from "../services/citation-render-nodes.js";
import { createCrossReferencePreviewElement, disposePandocCitationElement } from "../services/pandoc-citation-preview.js";
import { renderImageCaptions } from "../services/image-caption-render.js";
import { parseImageMarkdown, unescapeImageCaption } from "../services/image-markdown.js";
import { applyCompileTransforms } from "./compile-text.js";

/**
 * DOM shape shared by every inline image-embed widget in Feuillets: Continu's
 * `ScriveningsImageWidget` (cm-scrivenings-markdown.ts) and the normal
 * editor's captioned-image widget (cm-editor-image-caption.ts) both build
 * their `<img>`/caption element through this one function, so the two
 * surfaces always visually produce the same object — never two independently
 * maintained DOM trees for what is conceptually the same picture.
 *
 * Purely DOM/presentation-oriented: no CodeMirror, no resolution logic, no
 * pointer/click/drag event handling, no knowledge of Markdown syntax. Each
 * widget owns its OWN interaction on top of the plain element this returns
 * (see cm-editor-image-caption.ts's doc comment for why the normal editor
 * and Continu must NOT share interaction semantics, only this visual shape).
 * The element carries no `<a>`, no `href`/`data-href`, and no Obsidian
 * internal-link class — nothing here makes it look, to Obsidian's own native
 * handlers, like a navigable link or embed.
 */

export interface ImageEmbedDomInput {
  /** Already-resolved image source (a vault resource URL, a remote http(s)
   * URL, or any other src a caller has already decided is safe to use). */
  src: string;
  alt: string;
  /** Caption text to display below the image, or absent/blank for none. */
  caption?: string;
  richCaption?: RichImageCaption;
  width?: number;
  height?: number;
  onLoad?: () => void;
}

/** `<span class="cm-scrivenings-image-embed"><img/>[<span class="cm-scrivenings-image-caption">…</span>]</span>`. */
export function buildImageEmbedDom(input: ImageEmbedDomInput): HTMLElement {
  const root = createSpan({ cls: "cm-scrivenings-image-embed" });
  const element = createEl("img");
  element.src = input.src;
  element.alt = input.alt;
  element.loading = "lazy";
  if (input.onLoad) element.addEventListener("load", input.onLoad);
  if (input.width !== undefined) element.width = input.width;
  if (input.height !== undefined) element.height = input.height;
  root.appendChild(element);
  if (input.caption?.trim() || input.richCaption?.crossReferences?.length) {
    const caption = createSpan({ cls: "cm-scrivenings-image-caption" });
    caption.setText(input.caption ?? "");
    root.appendChild(caption);
    if (input.richCaption) renderEditorCaption(root, caption, input.richCaption, input.onLoad);
  }
  return root;
}

export function isCaptionedImageLine(text: string): boolean {
  if (!text.trimStart().startsWith("![")) return false;
  const image = parseImageMarkdown(text);
  return image?.syntax === "markdown" && (Boolean(image.caption) || /(?:^|[\s{])#fig:/i.test(image.attributes ?? ""));
}

export function editorImageCaptionOwns(line: { text: string; from: number }, from: number, to: number): boolean {
  const trimmed = line.text.trimStart();
  if (!trimmed.startsWith("![")) return false;
  const image = parseImageMarkdown(trimmed, true);
  if (image?.syntax !== "markdown") return false;
  const start = line.from + line.text.length - trimmed.length + 2;
  return from >= start && to <= start + (image.caption?.length ?? 0);
}

export interface CaptionCitation {
  from: number;
  to: number;
  citation: RenderedCitation | { text: string };
}

interface CaptionCitationEntry {
  readonly doc: unknown;
  readonly file: unknown;
  readonly citations: readonly CaptionCitation[];
}

type CaptionCitationSyncer = (update: unknown) => void;

const noCitations: readonly CaptionCitation[] = [];
const citationsByView = new WeakMap<object, CaptionCitationEntry>();
const syncersByView = new WeakMap<object, CaptionCitationSyncer>();

function viewDocument(view: object): unknown {
  return (view as { state?: { doc?: unknown } }).state?.doc;
}

function viewFile(view: object): unknown {
  const file = (view as { state?: { field?(field: unknown, required: boolean): { file?: { path: string } } | undefined } })
    .state?.field?.(editorInfoField, false)?.file;
  return file?.path;
}

export function sameCaptionCitations(a: readonly CaptionCitation[], b: readonly CaptionCitation[]): boolean {
  return a.length === b.length && a.every((x, i) => x.from === b[i].from && x.to === b[i].to && (x.citation === b[i].citation
    || "text" in x.citation && "text" in b[i].citation && x.citation.text === b[i].citation.text));
}

/** The document's citation extension publishes the same results it decorates,
 * bound to the exact document snapshot whose source offsets they reference. */
export function publishCaptionCitations(view: object, citations: readonly CaptionCitation[]): void {
  const doc = viewDocument(view);
  const file = viewFile(view);
  const current = citationsByView.get(view);
  if (current && sameCaptionCitations(current.citations, citations)) {
    if (current.doc !== doc || current.file !== file) citationsByView.set(view, { doc, file, citations: current.citations });
    return;
  }
  citationsByView.set(view, { doc, file, citations: citations.length ? citations : noCitations });
}

export function registerCaptionCitationSync(view: object, sync: CaptionCitationSyncer): void {
  syncersByView.set(view, sync);
}

export function unregisterCaptionCitationSync(view: object, sync: CaptionCitationSyncer): void {
  if (syncersByView.get(view) === sync) syncersByView.delete(view);
}

/** Pulls the citation plugin's update synchronously when a higher-precedence
 * image widget extension runs before it in the same CodeMirror update cycle. */
export function syncCaptionCitations(view: object, update: unknown): void {
  syncersByView.get(view)?.(update);
}

export function captionCitationSnapshot(view: object): readonly CaptionCitation[] {
  const entry = citationsByView.get(view);
  if (!entry) return noCitations;
  const doc = viewDocument(view);
  return (doc === undefined || entry.doc === doc) && entry.file === viewFile(view) ? entry.citations : noCitations;
}

export function captionCitations(view: object, from: number, to: number): readonly CaptionCitation[] {
  return captionCitationSnapshot(view).filter((entry) => entry.from >= from && entry.to <= to).sort((a, b) => a.from - b.from);
}

export interface CaptionCrossReference {
  from: number;
  to: number;
  text: string;
  tooltip?: readonly string[];
}

const noCrossReferences: readonly CaptionCrossReference[] = [];
const crossReferencesByView = new WeakMap<object, { doc: unknown; file: unknown; edits: readonly CaptionCrossReference[] }>();

export function sameCaptionCrossReferences(a = noCrossReferences, b = noCrossReferences): boolean {
  return a.length === b.length && a.every((edit, index) => {
    const other = b[index];
    return edit.from === other.from && edit.to === other.to && edit.text === other.text
      && (edit.tooltip ?? []).join("\n") === (other.tooltip ?? []).join("\n");
  });
}

export function publishCaptionCrossReferences(view: object, edits: readonly CaptionCrossReference[]): void {
  if (edits.length) crossReferencesByView.set(view, { doc: viewDocument(view), file: viewFile(view), edits });
  else crossReferencesByView.delete(view);
}

export function captionCrossReferenceSnapshot(view: object): readonly CaptionCrossReference[] {
  const snapshot = crossReferencesByView.get(view);
  return snapshot && snapshot.doc === viewDocument(view) && snapshot.file === viewFile(view) ? snapshot.edits : noCrossReferences;
}

export function captionCrossReferences(view: object, from: number, to: number): readonly CaptionCrossReference[] {
  return captionCrossReferenceSnapshot(view).filter((edit) => from <= edit.from && edit.to <= to);
}

export interface RichImageCaption {
  app: App;
  sourcePath: string;
  source: string;
  from: number;
  citations: readonly CaptionCitation[];
  crossReferences?: readonly CaptionCrossReference[];
}

const captionComponents = new WeakMap<HTMLElement, Component>();

export function disposeImageEmbedDom(root: HTMLElement): void {
  const component = captionComponents.get(root);
  captionComponents.delete(root);
  component?.unload();
  root.querySelectorAll?.<HTMLElement>(".feuillets-cross-reference").forEach(disposePandocCitationElement);
}

function renderEditorCaption(root: HTMLElement, caption: HTMLElement, input: RichImageCaption, onLoad?: () => void): void {
  if (!input.citations.length && !input.crossReferences?.length && !/[*_`$\\&]/.test(input.source)) return;
  let prefix = "FEUILLETSCITE";
  while (input.source.includes(prefix)) prefix += "X";
  const edits = [...input.citations, ...(input.crossReferences ?? [])].sort((a, b) => a.from - b.from || a.to - b.to);
  const parts: string[] = [];
  const fallback: string[] = [];
  let from = 0;
  edits.forEach((entry, i) => {
    const unchanged = input.source.slice(from, entry.from - input.from);
    parts.push(unchanged, `${prefix}${i}SLOT`);
    const text = "citation" in entry
      ? "plainText" in entry.citation ? entry.citation.plainText : entry.citation.text
      : entry.text;
    fallback.push(unescapeImageCaption(unchanged), text);
    from = entry.to - input.from;
  });
  const tail = input.source.slice(from);
  parts.push(tail);
  if (edits.length) {
    fallback.push(unescapeImageCaption(tail));
    caption.setText(fallback.join(""));
  }
  const source = applyCompileTransforms(parts.join(""), "", false);
  const component = new Component();
  captionComponents.set(root, component);
  component.load();

  void renderImageCaptions(input.app, [source], input.sourcePath, component, root.ownerDocument).then((captions) => {
    if (captionComponents.get(root) !== component) return;
    const rendered = captions.get(0);
    if (!rendered) return;
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(rendered, 4);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const slots = new RegExp(`${prefix}(\\d+)SLOT`, "g");
    for (const node of nodes) {
      const replacement: (Node | string)[] = [];
      let offset = 0;
      for (const match of node.data.matchAll(slots)) {
        const entry = edits[Number(match[1])];
        if (!entry || match.index === undefined) continue;
        replacement.push(node.data.slice(offset, match.index));
        if ("citation" in entry) {
          const span = createScopedElement(doc, "span");
          span.className = "feuillets-csl-citation";
          if ("content" in entry.citation) renderCitationNodes(entry.citation.content, span, doc);
          else span.textContent = entry.citation.text;
          replacement.push(span);
        } else {
          replacement.push(createCrossReferencePreviewElement(doc, entry.text, entry.tooltip));
        }
        offset = match.index + match[0].length;
      }
      if (!offset) continue;
      replacement.push(node.data.slice(offset));
      node.replaceWith(...replacement);
    }
    caption.replaceChildren(...Array.from(rendered.childNodes));
    onLoad?.();
  }).catch(() => {
    if (captionComponents.get(root) === component) disposeImageEmbedDom(root);
  });
}
