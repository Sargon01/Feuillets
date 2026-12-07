import { crossReferenceProjectSettings } from "../services/cross-reference-context.js";
import { editorCrossReferenceClaims, editorCrossReferencePending } from "./cm-cross-reference-plan.js";
import type { PandocCitationClaim } from "../services/cross-reference-pandoc.js";
import {
  captionCitationSnapshot,
  editorImageCaptionOwns,
  publishCaptionCitations,
  registerCaptionCitationSync,
  unregisterCaptionCitationSync,
  type CaptionCitation,
} from "./cm-image-embed-dom.js";
import { buildNoteAwarePandocCitationDocument } from "../services/pandoc-citation-notes.js";
import { selectionOverlaps } from "./cm-selection-overlap.js";
export { selectionOverlaps } from "./cm-selection-overlap.js";
import { Decoration, ViewPlugin, WidgetType } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { editorInfoField, editorLivePreviewField, normalizePath, TFile, type App } from "obsidian";
import {
  buildCitationNoticeLines,
  buildPandocCitationElement,
  createPandocCitationSpan,
  disposePandocCitationElement,
  getSyncPandocCitationCatalog,
  registerPandocCitationCatalogView,
  resolvePandocCitationPreviewForFile,
  splitPandocCitationSegments,
  formatLegacyCitationProjection,
  unregisterPandocCitationCatalogView,
  type PandocCitationCatalog,
} from "../services/pandoc-citation-preview.js";
import type { BibtexCatalogEntry } from "../services/bibtex-catalog.js";
import { isUsableCslSnapshot } from "../services/csl-citation-host.js";
import { getProjectFolder } from "../services/folder-structure.js";
import type {
  CslCitationHost,
  CslHostInvalidation,
  CslHostReadySnapshot,
  CslHostSnapshot,
} from "../services/csl-citation-host.js";
import type {
  CitationClusterInput,
  CitationItemInput,
  RenderedCitation,
} from "../api/citation-contract.js";
import { renderCitationNodes } from "../services/citation-render-nodes.js";
import {
  type ParsedPandocCitationDocument,
} from "../services/pandoc-citation-parser.js";

/** Re-exported for existing callers (main.ts, tests): the synchronous cache
 * and view registry this module registers into now live in
 * pandoc-citation-preview.ts, shared with Continu's own citation extension
 * (cm-scrivenings-citations.ts) — see that module's doc comment. */
export { notifyPandocCitationBibliographyChanged } from "../services/pandoc-citation-preview.js";

/** Debounce time for whole-document CSL rendering on typing. */
export const CSL_LIVE_PREVIEW_DEBOUNCE_MS = 150;

/**
 * Live Preview folding of Pandoc citekeys:
 * - Legacy author-date: [@smith2024] → (Smith, 2024) via PandocCitationWidget
 * - Native CSL: whole-document citation processing through CslCitationHost,
 *   decorating visible citations via CslCitationWidget without touching Markdown source on disk.
 *
 * File and scope resolution never assume a single globally active file: the
 * editor this ViewPlugin instance belongs to is read from `editorInfoField`
 * (Obsidian's own per-editor StateField), and that file — not any other pane's
 * file — is what resolves citations. Two panes open on siblings or the same file
 * maintain independent session state.
 *
 * Source mode (editorLivePreviewField === false) never folds anything: raw
 * citekeys stay visible there, exactly like the Markdown source on disk.
 *
 * Cursor-reveal: a citation whose source range overlaps any selection range is
 * left undecorated for that redraw, so the raw syntax becomes visible and editable
 * the moment the cursor enters it, and refolds when the cursor leaves.
 */

type DecorationRange = { from: number; to: number };
type DecorationSet = unknown;
interface ReplaceSpec {
  widget: unknown;
  inclusive?: boolean;
}
interface DecorationStatic {
  none: DecorationSet;
  replace(spec: ReplaceSpec): { range(from: number, to: number): DecorationRange };
  set(ranges: DecorationRange[], sort?: boolean): DecorationSet;
}

const DecorationTyped = Decoration as DecorationStatic;

interface SyntaxTreeIteratableNode {
  name: string;
}
interface SyntaxTreeResolvedNode {
  name: string;
  parent: SyntaxTreeResolvedNode | null;
}
interface IteratableSyntaxTree {
  iterate(spec: { from: number; to: number; enter(node: SyntaxTreeIteratableNode): boolean | void }): void;
  resolveInner?(pos: number, side?: number): SyntaxTreeResolvedNode | null;
}
const syntaxTreeTyped = syntaxTree as unknown as (state: unknown) => IteratableSyntaxTree | null;

/** True when `[from, to)` overlaps a node whose name contains "code". */
function isRangeInsideCode(state: unknown, from: number, to: number): boolean {
  const tree = typeof syntaxTreeTyped === "function" ? syntaxTreeTyped(state) : null;
  if (!tree) return false;

  let excluded = false;
  if (typeof tree.iterate === "function") {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name.toLowerCase().includes("code")) {
          excluded = true;
          return false;
        }
      },
    });
  }
  if (!excluded && typeof tree.resolveInner === "function") {
    let curr = tree.resolveInner(from, 1);
    while (curr) {
      if (curr.name.toLowerCase().includes("code")) {
        excluded = true;
        break;
      }
      curr = curr.parent;
    }
  }
  return excluded;
}

interface WidgetTypeInstance {
  eq(other: unknown): boolean;
  toDOM(view: EditorViewInstance): HTMLElement;
  ignoreEvent(event?: Event): boolean;
  destroy?(dom: HTMLElement): void;
}
interface WidgetTypeStatic {
  new (...args: unknown[]): WidgetTypeInstance;
}
const WidgetTypeTyped = WidgetType as unknown as WidgetTypeStatic;

interface EditorSelectionRange {
  from: number;
  to: number;
}
interface EditorSelectionLike {
  ranges: readonly EditorSelectionRange[];
}
interface EditorLineLike {
  from: number;
  to: number;
  text: string;
}
interface EditorDocLike {
  lineAt(pos: number): EditorLineLike;
  toString?(): string;
  length?: number;
}
interface EditorStateLike {
  doc: EditorDocLike;
  selection: EditorSelectionLike;
  field<T>(field: unknown, required?: boolean): T | undefined;
}
interface EditorInfoLike {
  app: App;
  file: TFile | null;
}
interface EditorViewInstance {
  state: EditorStateLike;
  visibleRanges?: ReadonlyArray<{ from: number; to: number }>;
  viewport?: { from: number; to: number };
  dispatch(spec: Record<string, unknown>): void;
  dom: HTMLElement;
}
interface ViewUpdateLike {
  view: EditorViewInstance;
  docChanged?: boolean;
  selectionSet?: boolean;
  viewportChanged?: boolean;
}
interface ViewPluginStatic {
  fromClass<T>(
    cls: new (view: EditorViewInstance) => T,
    spec?: { decorations?: (value: T) => unknown }
  ): unknown;
}
const ViewPluginTyped = ViewPlugin as ViewPluginStatic;

function noticeSignatureFor(
  citekeys: readonly string[],
  records: ReadonlyMap<string, BibtexCatalogEntry>
): string {
  return citekeys
    .map((key) => {
      const entry = records.get(key);
      return entry ? buildCitationNoticeLines(entry).join("\n") : "";
    })
    .join("\n\u0000\n");
}

/** Legacy author-date preview widget carrying a fully built citation element (label + notice). */
export class PandocCitationWidget extends WidgetTypeTyped {
  private readonly noticeSignature: string;

  constructor(
    readonly text: string,
    readonly citekeys: readonly string[],
    readonly records: ReadonlyMap<string, BibtexCatalogEntry>
  ) {
    super();
    this.noticeSignature = noticeSignatureFor(citekeys, records);
  }

  eq(other: PandocCitationWidget): boolean {
    return (
      other instanceof PandocCitationWidget &&
      this.text === other.text &&
      this.citekeys.join(",") === other.citekeys.join(",") &&
      this.noticeSignature === other.noticeSignature
    );
  }

  toDOM(view: EditorViewInstance): HTMLElement {
    return buildPandocCitationElement(this.text, this.citekeys, this.records, view.dom.ownerDocument);
  }

  ignoreEvent(): boolean {
    return false;
  }

  destroy(dom: HTMLElement): void {
    disposePandocCitationElement(dom);
  }
}

/** CSL Live Preview widget rendering CitationRenderNode AST. */
export class CslCitationWidget extends WidgetTypeTyped {
  private readonly signature: string;

  constructor(
    readonly clusterId: string,
    readonly citation: RenderedCitation
  ) {
    super();
    this.signature = `${citation.plainText}\u0000${JSON.stringify(citation.content)}`;
  }

  eq(other: unknown): boolean {
    return (
      other instanceof CslCitationWidget &&
      this.clusterId === other.clusterId &&
      this.signature === other.signature
    );
  }

  toDOM(view: EditorViewInstance): HTMLElement {
    const ownerDoc = view.dom.ownerDocument;
    const span = createPandocCitationSpan(ownerDoc, "feuillets-csl-citation");
    renderCitationNodes(this.citation.content, span, ownerDoc);
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** Safely extracts text source from EditorDocLike. */
function getDocumentSource(doc: EditorDocLike): string {
  if (typeof doc?.toString === "function") {
    const str = doc.toString();
    if (str !== "[object Object]") {
      return str;
    }
  }
  return "";
}

/** Recognizes and decorates citations on one line for legacy author-date preview. */
export function appendLineDecorations(
  line: EditorLineLike,
  state: EditorStateLike,
  catalog: PandocCitationCatalog,
  decos: DecorationRange[],
  isProtected?: (absFrom: number, absTo: number) => boolean,
  claims: readonly PandocCitationClaim[] = [],
  sourceOffset = 0,
  captions?: CaptionCitation[],
): void {
  const publish = (text: string, keys: string[], from: number, to: number, revealFrom = from, revealTo = to) => {
    if (from >= to || isProtected?.(from, to)) return;
    if (captions && editorImageCaptionOwns(line, from, to)) {
      captions.push({ from, to, citation: { text } });
      return;
    }
    if (selectionOverlaps(state.selection, revealFrom, revealTo)) return;
    decos.push(DecorationTyped.replace({
      widget: new PandocCitationWidget(text, keys, catalog.records), inclusive: false,
    }).range(from, to));
  };
  const relevant = claims.filter((claim) => claim.from + sourceOffset < line.to && claim.to + sourceOffset > line.from);
  const segments = splitPandocCitationSegments(line.text, catalog.entries, { narrative: true, pandocKeys: true });
  for (const segment of segments) {
    if (segment.kind !== "citation") continue;
    const from = line.from + segment.start;
    const to = line.from + segment.end;
    if (relevant.some((claim) => claim.from + sourceOffset < to && claim.to + sourceOffset > from)) continue;
    publish(segment.text, segment.citekeys, from, to);
  }
  for (const claim of relevant) {
    for (const citation of claim.citations) {
      const from = citation.from + sourceOffset;
      const to = citation.to + sourceOffset;
      if (from < line.from || to > line.to) continue;
      const raw = line.text.slice(from - line.from, to - line.from);
      const rendered = formatLegacyCitationProjection(citation.items, raw, catalog.entries);
      if (rendered) publish(rendered, citation.items.map(({ id }) => id), from, to, claim.from + sourceOffset, claim.to + sourceOffset);
    }
  }
}

type BuildResult = { decorations: DecorationSet; bibliographyPath: string | null };

/** Legacy author-date decoration builder. */
function buildLegacyDecorations(view: EditorViewInstance, getSettings: () => FeuilletsSettings): BuildResult {
  if (typeof DecorationTyped?.set !== "function" || !view.visibleRanges || !view.state?.doc) {
    return { decorations: DecorationTyped?.none ?? [], bibliographyPath: null };
  }

  const livePreview = view.state.field<boolean>(editorLivePreviewField, false);
  if (livePreview === false) return { decorations: DecorationTyped.none, bibliographyPath: null };

  const info = view.state.field<EditorInfoLike>(editorInfoField, false);
  const file = info?.file ?? null;
  if (!info || !file) return { decorations: DecorationTyped.none, bibliographyPath: null };

  const { style, bibliographyPath } = resolvePandocCitationPreviewForFile(info.app, crossReferenceProjectSettings(info.app, getSettings(), file.path), file);
  if (style !== "author-date" || !bibliographyPath) return { decorations: DecorationTyped.none, bibliographyPath: null };
  const normalizedPath = normalizePath(bibliographyPath);

  const catalog = getSyncPandocCitationCatalog(info.app, style, bibliographyPath);
  if (!catalog) return { decorations: DecorationTyped.none, bibliographyPath: normalizedPath };

  const isProtected = (rangeFrom: number, rangeTo: number): boolean => isRangeInsideCode(view.state, rangeFrom, rangeTo);

  const decos: DecorationRange[] = [];
  const captions: CaptionCitation[] = [];
  const claims = editorCrossReferenceClaims(view, file.path, getDocumentSource(view.state.doc));
  const viewport = view.viewport;
  const ranges = viewport ? [viewport] : view.visibleRanges;
  for (const { from, to } of ranges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      appendLineDecorations(line, view.state, catalog, decos, isProtected, claims, 0, captions);
      pos = line.to + 1;
    }
  }

  publishCaptionCitations(view, captions);
  return { decorations: DecorationTyped.set(decos, true), bibliographyPath: normalizedPath };
}

/**
 * Compares two CitationItemInputs for semantic equality (ignoring source positions).
 */
export function areCitationItemsSemanticallyEqual(
  a: CitationItemInput,
  b: CitationItemInput
): boolean {
  if (a.id !== b.id) return false;
  if ((a.prefix ?? "") !== (b.prefix ?? "")) return false;
  if ((a.suffix ?? "") !== (b.suffix ?? "")) return false;
  if ((a.locator ?? "") !== (b.locator ?? "")) return false;
  if ((a.label ?? "") !== (b.label ?? "")) return false;
  const aMode = a.mode ?? "normal";
  const bMode = b.mode ?? "normal";
  if (aMode !== bMode) return false;
  return true;
}

/**
 * Compares two CitationClusterInputs for semantic equality (ignoring cluster IDs).
 */
export function areCitationClustersSemanticallyEqual(
  a: CitationClusterInput,
  b: CitationClusterInput
): boolean {
  if (a.noteIndex !== b.noteIndex) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    if (!areCitationItemsSemanticallyEqual(a.items[i], b.items[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Compares two sequences of CitationClusterInputs for semantic equality (same count, same order, same items).
 */
export function areCitationSequencesSemanticallyEqual(
  a: readonly CitationClusterInput[],
  b: readonly CitationClusterInput[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!areCitationClustersSemanticallyEqual(a[i], b[i])) {
      return false;
    }
  }
  return true;
}

let nextLivePreviewViewSeq = 1;

/**
 * Builds the Live Preview extension.
 * Supports legacy author-date preview and native CSL preview through CslCitationHost.
 */
export function createPandocCitationLivePreviewExtension(
  getSettings: () => FeuilletsSettings,
  getCslHost?: () => CslCitationHost | null
): unknown {
  if (typeof ViewPluginTyped?.fromClass !== "function") return [];

  return ViewPluginTyped.fromClass(
    class {
      decorations: DecorationSet;
      private view: EditorViewInstance;
      private registeredPath: string | null = null;

      // Per-view CSL state
      private readonly viewSeq = nextLivePreviewViewSeq++;
      private currentDocumentId: string | null = null;
      private currentFilePath: string | null = null;
      private readySnapshot: CslHostReadySnapshot | null = null;
      private currentDocSource: string | null = null;
      private currentClaims: readonly PandocCitationClaim[] | undefined;
      private currentParsed: ParsedPandocCitationDocument | null = null;
      private requestGeneration = 0;
      private waitingForCrossReferences = false;
      private debounceTimer: number | null = null;
      private unsubscribeHostInvalidation: (() => void) | null = null;
      private destroyed = false;
      private readonly handledUpdates = new WeakSet<object>();
      private readonly syncFromUpdate = (update: unknown): void => {
        if (update && typeof update === "object") this.applyUpdate(update as ViewUpdateLike);
      };

      constructor(view: EditorViewInstance) {
        this.view = view;
        this.decorations = DecorationTyped?.none ?? [];
        registerCaptionCitationSync(view, this.syncFromUpdate);
        this.ensureHostSubscription();
        this.rebuild();
      }

      update(update: ViewUpdateLike): void {
        this.applyUpdate(update);
      }

      private applyUpdate(update: ViewUpdateLike): void {
        if (this.destroyed || this.handledUpdates.has(update)) return;
        this.handledUpdates.add(update);
        this.view = update.view;
        const livePreview = this.view.state.field<boolean>(editorLivePreviewField, false);
        const info = this.view.state.field<EditorInfoLike>(editorInfoField, false);
        const file = info?.file ?? null;

        if (livePreview === false || !info || !file) {
          this.rebuild();
          return;
        }

        const settings = getSettings();
        const { style } = resolvePandocCitationPreviewForFile(info.app, crossReferenceProjectSettings(info.app, settings, file.path), file);
        if (style === "csl") {
          const previous = this.currentParsed;
          const parsed = this.parseCurrent(file);
          const crossReferencesReady = this.waitingForCrossReferences && !editorCrossReferencePending(this.view);
          if (previous !== parsed || update.docChanged || crossReferencesReady) {
            const canReuseSnapshot = this.readySnapshot !== null
              && areCitationSequencesSemanticallyEqual(parsed.clusters, this.readySnapshot.parsedDocument.clusters);
            if (canReuseSnapshot) {
              this.waitingForCrossReferences = false;
              this.requestGeneration++;
              if (this.debounceTimer !== null) {
                window.clearTimeout(this.debounceTimer);
                this.debounceTimer = null;
              }
            } else {
              this.scheduleCslRender(CSL_LIVE_PREVIEW_DEBOUNCE_MS);
            }
          }
          this.rebuild();
        } else {
          this.rebuild();
        }
      }

      destroy(): void {
        this.destroyed = true;
        unregisterCaptionCitationSync(this.view, this.syncFromUpdate);
        publishCaptionCitations(this.view, []);
        if (this.debounceTimer !== null) {
          window.clearTimeout(this.debounceTimer);
          this.debounceTimer = null;
        }
        if (this.unsubscribeHostInvalidation) {
          this.unsubscribeHostInvalidation();
          this.unsubscribeHostInvalidation = null;
        }
        if (this.registeredPath) {
          unregisterPandocCitationCatalogView(this.registeredPath, this.view);
          this.registeredPath = null;
        }
        if (this.currentDocumentId) {
          const host = getCslHost?.();
          if (host) {
            host.disposeDocument(this.currentDocumentId);
          }
          this.currentDocumentId = null;
        }
        this.currentFilePath = null;
        this.readySnapshot = null;
        this.currentDocSource = null;
        this.currentClaims = undefined;
        this.currentParsed = null;
      }

      private ensureHostSubscription(): CslCitationHost | null {
        const host = getCslHost?.() ?? null;
        if (host && !this.unsubscribeHostInvalidation) {
          this.unsubscribeHostInvalidation = host.onInvalidation((invalidation) => {
            this.handleHostInvalidation(invalidation);
          });
        }
        return host;
      }

      private handleHostInvalidation(invalidation: CslHostInvalidation): void {
        if (this.destroyed) return;
        if (
          invalidation.documentIds === null ||
          (this.currentDocumentId && invalidation.documentIds.has(this.currentDocumentId)) ||
          this.readySnapshot === null
        ) {
          this.readySnapshot = null;
          this.currentDocSource = null;
          this.currentParsed = null;
          publishCaptionCitations(this.view, []);
          this.scheduleCslRender(0);
        }
      }

      private cleanupCslSession(): void {
        this.requestGeneration++;
        this.waitingForCrossReferences = false;
        publishCaptionCitations(this.view, []);
        if (this.debounceTimer !== null) {
          window.clearTimeout(this.debounceTimer);
          this.debounceTimer = null;
        }
        if (this.currentDocumentId) {
          const host = getCslHost?.();
          if (host) {
            host.disposeDocument(this.currentDocumentId);
          }
          this.currentDocumentId = null;
        }
        this.currentFilePath = null;
        this.readySnapshot = null;
        this.currentDocSource = null;
        this.currentClaims = undefined;
        this.currentParsed = null;
      }

      private parseCurrent(file: TFile): ParsedPandocCitationDocument {
        const source = getDocumentSource(this.view.state.doc);
        const claims = editorCrossReferenceClaims(this.view, file.path, source);
        if (!this.currentParsed || source !== this.currentDocSource || claims !== this.currentClaims) {
          this.currentDocSource = source;
          this.currentClaims = claims;
          this.currentParsed = buildNoteAwarePandocCitationDocument(source, claims).document;
        }
        return this.currentParsed;
      }

      private scheduleCslRender(delayMs: number): void {
        if (this.destroyed) return;
        const generation = ++this.requestGeneration;
        if (this.debounceTimer !== null) {
          window.clearTimeout(this.debounceTimer);
          this.debounceTimer = null;
        }

        const run = async (): Promise<void> => {
          this.debounceTimer = null;
          if (this.destroyed) return;

          const host = this.ensureHostSubscription();
          if (!host) {
            this.clearCslStateAndDispatch();
            return;
          }

          const info = this.view.state.field<EditorInfoLike>(editorInfoField, false);
          const file = info?.file ?? null;
          if (!info || !file) {
            if (this.hasActiveCslPresentation()) this.clearCslStateAndDispatch();
            return;
          }

          const projectRoot = getProjectFolder(info.app, crossReferenceProjectSettings(info.app, getSettings(), file.path));
          if (!projectRoot) {
            this.clearCslStateAndDispatch();
            return;
          }

          const documentId = this.currentDocumentId;
          if (!documentId) {
            if (this.hasActiveCslPresentation()) this.clearCslStateAndDispatch();
            return;
          }

          const source = getDocumentSource(this.view.state.doc);
          const doc = this.view.state.doc;
          const parsed = this.parseCurrent(file);
          this.waitingForCrossReferences = editorCrossReferencePending(this.view);
          if (this.waitingForCrossReferences) return;
          const isCurrent = () => !this.destroyed && generation === this.requestGeneration
            && this.currentDocumentId === documentId && this.view.state.doc === doc
            && (this.view.state.field<EditorInfoLike>(editorInfoField, false)?.file ?? null) === file
            && this.parseCurrent(file) === parsed;
          let snapshot: CslHostSnapshot;
          try {
            snapshot = await host.renderDocument(documentId, source, projectRoot, file, {
              includeBibliography: false,
              ...(this.currentClaims?.length ? { parsedDocument: parsed } : {}),
            });
          } catch {
            if (isCurrent()) this.clearCslStateAndDispatch();
            return;
          }

          if (!isCurrent()) return;

          if (snapshot.status === "ready" && isUsableCslSnapshot(snapshot)) {
            if (areCitationSequencesSemanticallyEqual(parsed.clusters, snapshot.parsedDocument.clusters)) {
              this.readySnapshot = snapshot;
              this.decorations = this.buildCslDecorations();
              try {
                this.view.dispatch({});
              } catch {
                // Ignore if view was closed
              }
            }
          } else {
            this.clearCslStateAndDispatch();
          }
        };

        if (delayMs <= 0) {
          void run();
        } else {
          this.debounceTimer = window.setTimeout(() => {
            void run();
          }, delayMs);
        }
      }

      private hasActiveCslPresentation(): boolean {
        return (
          this.readySnapshot !== null ||
          this.decorations !== DecorationTyped.none ||
          captionCitationSnapshot(this.view).length > 0
        );
      }

      private clearCslStateAndDispatch(): void {
        this.readySnapshot = null;
        this.decorations = this.clearCaptionCitations(DecorationTyped.none);
        try {
          this.view.dispatch({});
        } catch {
          // Ignore if view was closed
        }
      }

      private clearCaptionCitations(decorations: DecorationSet): DecorationSet {
        publishCaptionCitations(this.view, []);
        return decorations;
      }

      private buildCslDecorations(): DecorationSet {
        if (typeof DecorationTyped?.set !== "function" || !this.view.visibleRanges || !this.view.state?.doc) {
          return this.clearCaptionCitations(DecorationTyped?.none ?? []);
        }

        if (!this.readySnapshot) {
          return this.clearCaptionCitations(DecorationTyped.none);
        }

        const file = this.view.state.field<EditorInfoLike>(editorInfoField, false)?.file;
        if (!file) return this.clearCaptionCitations(DecorationTyped.none);
        const parsed = this.parseCurrent(file);
        if (!areCitationSequencesSemanticallyEqual(parsed.clusters, this.readySnapshot.parsedDocument.clusters)) {
          return this.clearCaptionCitations(DecorationTyped.none);
        }

        const decos: DecorationRange[] = [];
        const captions: CaptionCitation[] = [];
        const visibleRanges = this.view.visibleRanges;
        const selection = this.view.state.selection;
        const occurrences = parsed.occurrences;
        const previousClusterIds = new Map(parsed.clusters.map((cluster, index) =>
          [cluster.id, this.readySnapshot?.parsedDocument.clusters[index]?.id]));
        const citationByClusterId = this.readySnapshot.citationByClusterId;

        for (let i = 0; i < occurrences.length; i++) {
          const occ = occurrences[i];
          if (occ.from >= occ.to) continue;

          let isVisible = false;
          for (const range of visibleRanges) {
            if (occ.from <= range.to && occ.to >= range.from) {
              isVisible = true;
              break;
            }
          }
          // Image widgets hide their Markdown from visibleRanges.
          const viewport = this.view.viewport;
          const inViewport = viewport && occ.from <= viewport.to && occ.to >= viewport.from;
          if (!isVisible && !inViewport) continue;

          // Retrieve the previous result in logical citation order.
          const oldClusterId = previousClusterIds.get(occ.clusterId);
          const oldCitation = oldClusterId ? citationByClusterId.get(oldClusterId) : undefined;
          if (!oldCitation) continue;
          captions.push({ from: occ.from, to: occ.to, citation: oldCitation });
          if (!isVisible || selectionOverlaps(selection, occ.revealFrom ?? occ.from, occ.revealTo ?? occ.to)) continue;
          const line = this.view.state.doc.lineAt(occ.from);
          if (editorImageCaptionOwns(line, occ.from, occ.to)) continue;
          if (occ.to > line.to) continue;

          // Project rendered citation to the current occurrence clusterId
          const projectedCitation: RenderedCitation =
            oldCitation.clusterId === occ.clusterId
              ? oldCitation
              : { ...oldCitation, clusterId: occ.clusterId };

          decos.push(
            DecorationTyped.replace({
              widget: new CslCitationWidget(occ.clusterId, projectedCitation),
              inclusive: false,
            }).range(occ.from, occ.to)
          );
        }

        publishCaptionCitations(this.view, captions);
        return DecorationTyped.set(decos, true);
      }

      private rebuild(): void {
        if (this.destroyed) return;
        if (typeof DecorationTyped?.set !== "function" || !this.view.visibleRanges || !this.view.state?.doc) {
          this.decorations = this.clearCaptionCitations(DecorationTyped?.none ?? []);
          return;
        }

        const livePreview = this.view.state.field<boolean>(editorLivePreviewField, false);
        const info = this.view.state.field<EditorInfoLike>(editorInfoField, false);
        const file = info?.file ?? null;

        if (livePreview === false || !info || !file) {
          this.cleanupCslSession();
          if (this.registeredPath) {
            unregisterPandocCitationCatalogView(this.registeredPath, this.view);
            this.registeredPath = null;
          }
          this.decorations = DecorationTyped.none;
          return;
        }

        const settings = getSettings();
        const { style } = resolvePandocCitationPreviewForFile(info.app, crossReferenceProjectSettings(info.app, settings, file.path), file);

        if (style === "off") {
          this.cleanupCslSession();
          if (this.registeredPath) {
            unregisterPandocCitationCatalogView(this.registeredPath, this.view);
            this.registeredPath = null;
          }
          this.decorations = DecorationTyped.none;
          return;
        }

        if (style === "csl") {
          if (this.registeredPath) {
            unregisterPandocCitationCatalogView(this.registeredPath, this.view);
            this.registeredPath = null;
          }

          this.ensureHostSubscription();

          const normalizedFilePath = normalizePath(file.path);
          if (this.currentFilePath !== normalizedFilePath) {
            this.cleanupCslSession();
            this.currentFilePath = normalizedFilePath;
            this.currentDocumentId = `live-preview:${this.viewSeq}:${normalizedFilePath}`;
            this.scheduleCslRender(0);
          } else if (!this.currentDocumentId) {
            this.currentFilePath = normalizedFilePath;
            this.currentDocumentId = `live-preview:${this.viewSeq}:${normalizedFilePath}`;
            this.scheduleCslRender(0);
          }

          this.parseCurrent(file);
          this.decorations = this.buildCslDecorations();
          return;
        }

        if (this.currentDocumentId) this.cleanupCslSession();
        publishCaptionCitations(this.view, []);
        const result = buildLegacyDecorations(this.view, getSettings);
        this.decorations = result.decorations;
        if (result.bibliographyPath !== this.registeredPath) {
          unregisterPandocCitationCatalogView(this.registeredPath, this.view);
          this.registeredPath = result.bibliographyPath;
          if (this.registeredPath) registerPandocCitationCatalogView(this.registeredPath, this.view);
        }
      }
    },
    {
      decorations: (v: { decorations: DecorationSet }) => v.decorations,
    }
  );
}
