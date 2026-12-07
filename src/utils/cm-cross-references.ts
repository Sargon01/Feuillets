import { Decoration, ViewPlugin, WidgetType, EditorView } from "@codemirror/view";
import { StateEffect, StateField } from "@codemirror/state";
import { editorInfoField, editorLivePreviewField, TFile, type App, type TFolder } from "obsidian";
import { getLocale, translate } from "../i18n/index.js";
import { createCrossReferenceDetectionSession, crossReferenceBoundaryScope, crossReferenceProjectSettings } from "../services/cross-reference-context.js";
import { crossReferenceStorePath, type CrossReferenceContentReader } from "../services/cross-reference-store.js";
import { type CrossReferenceReplacement } from "../services/cross-reference-render.js";
import { compileScopesEqual, type CompileScope } from "../services/compile-scope.js";
import { compositionCrossReferencePlan, createCrossReferenceScanSession } from "../services/cross-reference-composition.js";
import { hasPandocCrossReferenceSyntax, type PandocCitationClaim } from "../services/cross-reference-pandoc.js";
import { editorImageCaptionOwns, publishCaptionCrossReferences } from "./cm-image-embed-dom.js";
import { pendingCrossReferenceClaims, registerEditorCrossReferenceClaims } from "./cm-cross-reference-plan.js";
import type { DetectedCrossReferenceTarget } from "../services/cross-reference-model.js";
import { normalizePandocNonBreakingSpaces } from "./compile-text.js";
import type { ScriveningsDocument } from "../services/scrivenings-document.js";
import { selectionOverlaps, type CrossEditorSelection } from "./cm-selection-overlap.js";
import { createCrossReferencePreviewElement, disposePandocCitationElement } from "../services/pandoc-citation-preview.js";

type CrossReferenceTooltip = readonly string[];
type EditorReplacement = CrossReferenceReplacement & {
  tooltip?: CrossReferenceTooltip;
  diagnostic?: string;
  caption?: boolean;
  kind?: "reference" | "anchor" | "caption-prefix";
};

interface CrossReferenceEditorView {
  state: {
    doc: { toString(): string; length: number; lineAt?(position: number): { text: string; from: number; to: number } };
    selection: CrossEditorSelection;
    field<T>(field: unknown, required?: boolean): T | undefined;
  };
  dom: HTMLElement;
  dispatch(spec: Record<string, unknown>): void;
}
interface CrossReferenceUpdate { view: CrossReferenceEditorView; docChanged?: boolean; selectionSet?: boolean }
interface DecorationStatic {
  none: unknown;
  replace(spec: { widget: WidgetType; inclusive: boolean }): { range(from: number, to: number): unknown };
  mark(spec: { class: string; attributes?: Record<string, string> }): { range(from: number, to: number): unknown };
  set(ranges: unknown[], sort: boolean): unknown;
}
interface PluginStatic {
  fromClass<T>(cls: new (view: CrossReferenceEditorView) => T, spec: {
    decorations?(value: T): unknown;
  }): unknown;
}
const decorations = Decoration as DecorationStatic;
const plugins = ViewPlugin as PluginStatic;
const listeners = new WeakMap<App, Set<(delay: number, paths?: readonly string[], exclude?: object) => void>>();
export const CROSS_REFERENCE_DEBOUNCE_MS = 350;

export function notifyCrossReferenceEditors(app: App, delay = 0, paths?: readonly string[], exclude?: object): void {
  for (const listener of listeners.get(app) ?? []) listener(delay, paths, exclude);
}

export class CrossReferenceWidget extends WidgetType {
  constructor(readonly text: string, readonly tooltip?: CrossReferenceTooltip) { super(); }
  eq(other: WidgetType): boolean {
    return other instanceof CrossReferenceWidget && other.text === this.text
      && this.tooltip?.every((line, index) => line === other.tooltip?.[index]) !== false
      && this.tooltip?.length === other.tooltip?.length;
  }
  toDOM(view?: { dom: HTMLElement }): HTMLElement {
    const owner = view?.dom.ownerDocument ?? document;
    return createCrossReferencePreviewElement(owner, this.text, this.tooltip);
  }
  destroy(dom: HTMLElement): void { disposePandocCitationElement(dom); }
  ignoreEvent(): boolean { return false; }
}

export function visibleCrossReferenceReplacements(
  replacements: readonly CrossReferenceReplacement[], selection: CrossEditorSelection, livePreview: boolean,
): CrossReferenceReplacement[] {
  return livePreview ? replacements.filter((range) => !selectionOverlaps(selection, range.from, range.to)) : [];
}

export interface ContinuousCrossReferenceHost { scope: CompileScope; document: ScriveningsDocument; isDirty?(path: string): boolean }

/** A single text widget pipeline for native Markdown editors and continuous compositions. */
export function createCrossReferenceExtension(
  app: App, getSettings: () => FeuilletsSettings,
  readContent: CrossReferenceContentReader = (file) => app.vault.read(file),
  getContinuousHost?: () => ContinuousCrossReferenceHost | null,
  getWorkspaceFolder: () => TFolder | null = () => null,
): unknown {
  if (typeof plugins?.fromClass !== "function") return [];
  const setRows = (StateEffect as { define<T>(): { of(value: T): unknown } }).define<readonly EditorReplacement[]>();
  const build = (rows: readonly EditorReplacement[], state: CrossReferenceEditorView["state"]): unknown => {
    if (!getContinuousHost && state.field<boolean>(editorLivePreviewField, false) === false) return decorations.set([], true);
    return decorations.set(rows.filter((range) => !range.caption && range.from >= 0 && range.from < range.to && range.to <= state.doc.length)
      .map((range) => {
        if (range.diagnostic) return decorations.mark({
          class: "feuillets-cross-reference-source", attributes: { title: range.diagnostic },
        }).range(range.from, range.to);
        const line = range.kind === "anchor" ? state.doc.lineAt?.(range.from) : undefined;
        const standaloneLabel = line?.to === range.to && line.text.trimStart().startsWith("\\label{sec:");
        const atLabelEnd = standaloneLabel && state.selection.ranges.some(({ from, to }) => from === to && from === range.to);
        if (atLabelEnd || selectionOverlaps(state.selection, range.from, range.to)) {
          return decorations.mark({ class: "feuillets-cross-reference-source" }).range(range.from, range.to);
        }
        // Keep the glyph layout used by CodeMirror's vertical navigation.
        if (standaloneLabel) return decorations.mark({ class: "feuillets-cross-reference-anchor" }).range(range.from, range.to);
        return decorations.replace({ widget: new CrossReferenceWidget(range.text, range.tooltip), inclusive: false }).range(range.from, range.to);
      }), true);
  };
  type FieldValue = { rows: readonly EditorReplacement[]; decorations: unknown };
  const field = (StateField as { define<T>(spec: {
    create(): T;
    update(value: T, transaction: { docChanged: boolean; startState?: CrossReferenceEditorView["state"]; state: CrossReferenceEditorView["state"]; effects: readonly { is(type: unknown): boolean; value: readonly EditorReplacement[] }[] }): T;
    provide(field: unknown): unknown;
  }): unknown }).define<FieldValue>({
    create: () => ({ rows: [], decorations: decorations.none }),
    update(value, transaction) {
      const changedFile = transaction.startState && transaction.startState.field<{ file: TFile | null }>(editorInfoField, false)?.file
        !== transaction.state.field<{ file: TFile | null }>(editorInfoField, false)?.file;
      let rows = transaction.docChanged || changedFile ? [] : value.rows;
      for (const effect of transaction.effects) if (effect.is(setRows)) rows = effect.value;
      return { rows, decorations: build(rows, transaction.state) };
    },
    provide: (value) => (EditorView as { decorations: { from(field: unknown, get: (value: FieldValue) => unknown): unknown } }).decorations.from(value, (state) => state.decorations),
  });
  const plugin = plugins.fromClass(class {
    decorations: unknown = decorations.none;
    private replacements: EditorReplacement[] = [];
    private timer: number | null = null;
    private generation = 0;
    private readonly contents = new Map<string, Promise<string>>();
    private readonly detect = createCrossReferenceDetectionSession();
    private readonly scan = createCrossReferenceScanSession();
    private readonly pending = new Map<string, { source: string; claims: readonly PandocCitationClaim[] }>();
    private pendingGeneration = -1;
    private accepted: { doc: CrossReferenceEditorView["state"]["doc"]; generation: number; claims: Map<string, readonly PandocCitationClaim[]> } | null = null;
    private scopeKey: string | null = null;
    private projectRoot: string | null = null;
    private readonly unregisterClaims: () => void;
    private destroyed = false;
    private filePath: string | null = null;
    private livePreview = true;
    private file: TFile | null = null;
    private unsubscribe: () => void;

    constructor(private view: CrossReferenceEditorView) {
      this.file = view.state.field<{ file: TFile | null }>(editorInfoField, false)?.file ?? null;
      this.filePath = this.file?.path ?? null;
      this.livePreview = !!getContinuousHost || view.state.field<boolean>(editorLivePreviewField, false) !== false;
      let registered = listeners.get(app);
      if (!registered) { registered = new Set(); listeners.set(app, registered); }
      const listener = (delay: number, paths?: readonly string[], exclude?: object): void => {
        if (exclude === this.view) return;
        if (paths) {
          const root = this.projectRoot;
          const storePath = root && crossReferenceStorePath(app, crossReferenceProjectSettings(app, getSettings(), root));
          const relevant = paths.filter((path) => !root || path.startsWith(`${root}/`) || root === path
            || root.startsWith(`${path}/`) || path === storePath);
          if (!relevant.length) return;
          for (const path of relevant) {
            this.contents.delete(path);
            if (!app.vault.getAbstractFileByPath(path)) {
              for (const candidate of this.contents.keys()) {
                if (candidate.startsWith(`${path}/`)) this.contents.delete(candidate);
              }
              this.detect.forget(path, false);
              this.detect.forget(path, true);
              this.scan.forget(path);
              for (const candidate of this.pending.keys()) {
                if (candidate === path || candidate.startsWith(`${path}/`)) this.pending.delete(candidate);
              }
            }
          }
        } else {
          this.contents.clear();
        }
        this.schedule(delay);
        if (!this.replacements.some((row) => row.kind || row.diagnostic)) return;
        const generation = this.generation;
        const doc = this.view.state.doc;
        queueMicrotask(() => {
          if (this.destroyed || generation !== this.generation || doc !== this.view.state.doc) return;
          this.replacements = this.replacements.filter((row) => !row.kind && !row.diagnostic);
          publishCaptionCrossReferences(this.view, this.replacements.filter((row) => row.caption));
          this.rebuild();
          this.view.dispatch({ effects: setRows.of(this.replacements) });
        });
      };
      registered.add(listener);
      this.unsubscribe = () => {
        registered.delete(listener);
        if (!registered.size) listeners.delete(app);
      };
      this.unregisterClaims = registerEditorCrossReferenceClaims(view, (path, source) => {
        if (!this.livePreview) return undefined;
        if (this.accepted?.doc === this.view.state.doc && this.accepted.generation === this.generation) {
          return this.accepted.claims.get(path);
        }
        let cached = this.pending.get(path);
        if (cached?.source !== source) {
          cached = { source, claims: hasPandocCrossReferenceSyntax(source) ? pendingCrossReferenceClaims(source) : [] };
          this.pending.set(path, cached);
        }
        if (!cached.claims.length) return undefined;
        this.pendingGeneration = this.generation;
        return cached.claims;
      }, () => this.pendingGeneration === this.generation && this.accepted?.generation !== this.generation);
      this.schedule(0);
    }

    update(update: CrossReferenceUpdate): void {
      this.view = update.view;
      const info = this.view.state.field<{ file: TFile | null }>(editorInfoField, false);
      const path = info?.file?.path ?? null;
      const live = getContinuousHost ? true : this.view.state.field<boolean>(editorLivePreviewField, false) !== false;
      if (update.docChanged || (info?.file ?? null) !== this.file || path !== this.filePath || live !== this.livePreview) {
        this.replacements = [];
        this.file = info?.file ?? null;
        this.filePath = path;
        this.livePreview = live;
        if (update.docChanged && !getContinuousHost) {
          this.schedule(CROSS_REFERENCE_DEBOUNCE_MS);
          notifyCrossReferenceEditors(app, CROSS_REFERENCE_DEBOUNCE_MS, path ? [path] : undefined, this.view);
        } else {
          this.schedule(update.docChanged ? CROSS_REFERENCE_DEBOUNCE_MS : 0);
        }
      }
      this.rebuild();
    }

    destroy(): void {
      this.destroyed = true;
      this.generation++;
      if (this.timer !== null) window.clearTimeout(this.timer);
      this.unsubscribe();
      this.unregisterClaims();
      this.resetCaches();
      publishCaptionCrossReferences(this.view, []);
    }

    private resetCaches(): void {
      this.contents.clear();
      this.detect.clear();
      this.scan.clear();
      this.pending.clear();
      this.accepted = null;
    }

    private rebuild(): void {
      this.decorations = build(this.replacements, this.view.state);
    }

    private schedule(delay: number): void {
      this.generation++;
      if (this.timer !== null) window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => { this.timer = null; void this.refresh(this.generation); }, delay);
    }

    private async refresh(generation: number): Promise<void> {
      if (this.destroyed) return;
      const doc = this.view.state.doc;
      const source = doc.toString();
      const settings = getSettings();
      const host = getContinuousHost?.();
      const file = this.file;
      const scope = getContinuousHost ? host?.scope ?? null : file ? crossReferenceBoundaryScope(app, settings, file, getWorkspaceFolder()) : null;
      const scopeKey = JSON.stringify(scope);
      this.projectRoot = scope?.projectRoot ?? null;
      if (scopeKey !== this.scopeKey) {
        this.resetCaches();
        this.scopeKey = scopeKey;
      }
      let sourcesHaveCandidates = false;
      const accept = (rows: EditorReplacement[], claims: Map<string, readonly PandocCitationClaim[]>, force = false): void => {
        const previous = this.accepted;
        this.accepted = { doc, generation, claims };
        const needsDispatch = force || this.replacements.length || rows.length || previous?.claims.size || claims.size || this.pendingGeneration === generation || sourcesHaveCandidates;
        this.replacements = rows;
        publishCaptionCrossReferences(this.view, rows.filter((row) => row.caption && !row.diagnostic));
        this.rebuild();
        if (needsDispatch) this.view.dispatch({ effects: setRows.of(rows) });
      };
      if (!scope || !this.livePreview) {
        accept([], new Map(), true);
        return;
      }
      if (host && host.document.text !== source) return;

      const segments = new Map(host?.document.segments.map((segment) => [segment.path, segment]));
      const sources = host ? [...segments.values()].map(({ path, frontmatter, body }) => ({ path, content: frontmatter + body }))
        : file ? [{ path: file.path, content: source }] : [];
      sourcesHaveCandidates = sources.some(({ content }) => hasPandocCrossReferenceSyntax(content));
      const selectedFile = scope.type === "file" ? segments.get(scope.path)?.file : undefined;
      // A one-sheet Continu follows Local Preview's Pandoc numbering. Native
      // stored links keep the numbering of their original Continu scope.
      const targetScope = selectedFile && (sourcesHaveCandidates || sources.some(({ content }) => content.includes("![")))
        ? crossReferenceBoundaryScope(app, settings, selectedFile, getWorkspaceFolder()) ?? scope : scope;
      const staleSources = new Set<string>();
      const read: CrossReferenceContentReader = async (target) => {
        const segment = segments.get(target.path);
        let content = this.contents.get(target.path);
        if (!content) {
          content = readContent(target);
          this.contents.set(target.path, content);
          const request = content;
          void request.catch(() => {
            if (this.contents.get(target.path) === request) this.contents.delete(target.path);
          });
        }
        const current = await content;
        if (segment && current !== segment.frontmatter + segment.body) staleSources.add(target.path);
        return current;
      };
      const isCurrent = (): boolean => {
        if (this.destroyed || generation !== this.generation || doc !== this.view.state.doc || this.file !== file) return false;
        if (host) {
          const current = getContinuousHost?.();
          return current?.document === host.document && compileScopesEqual(current.scope, scope);
        }
        const current = file && crossReferenceBoundaryScope(app, getSettings(), file, getWorkspaceFolder());
        return !!current && compileScopesEqual(current, scope);
      };
      try {
        const locale = getLocale();
        const plan = await compositionCrossReferencePlan(app, crossReferenceProjectSettings(app, settings, scope.projectRoot),
          scope, sources, locale, read, {
            targetScope, detect: this.detect, scan: this.scan, interactive: true,
            ...(targetScope !== scope ? { nativeTargetScope: scope } : {}),
            readLatestTarget: (path) => segments.has(path) && host?.isDirty?.(path) === false,
          });
        if (!isCurrent()) return;

        const claims = new Map<string, PandocCitationClaim[]>();
        for (const claim of plan.interactive?.claims ?? []) {
          if (staleSources.has(claim.sourceFile)) continue;
          const list = claims.get(claim.sourceFile) ?? [];
          list.push(claim);
          claims.set(claim.sourceFile, list);
        }
        const rows: EditorReplacement[] = [];
        const add = (replacement: CrossReferenceReplacement, tooltip?: CrossReferenceTooltip, diagnostic?: string, anchor = false) => {
          const { sourceFile, from, to } = replacement;
          if (staleSources.has(sourceFile)) return;
          const segment = segments.get(sourceFile);
          const delta = segment ? segment.from - segment.frontmatter.length : 0;
          if (segment && (from + delta < segment.from || to + delta > segment.to)) return;
          const line = doc.lineAt?.(from + delta);
          const caption = !anchor && !!line && editorImageCaptionOwns(line, from + delta, to + delta);
          rows.push({ ...replacement, from: from + delta, to: to + delta, tooltip, diagnostic, caption });
        };
        const tooltipFor = (number: number, target: DetectedCrossReferenceTarget) => [
          translate(locale, "xref.tooltip", { reference: `${translate(locale, `xref.type.${target.type}`)} ${number}` }),
          normalizePandocNonBreakingSpaces(target.titleOrCaption), target.sourceFile.split("/").pop()?.replace(/\.md$/i, "") ?? target.sourceFile,
        ];
        for (const replacement of plan.replacements) {
          const target = plan.nativeTargets?.get(replacement);
          add(replacement, target && tooltipFor(target.number, target.detectedTarget));
          const list = claims.get(replacement.sourceFile) ?? [];
          list.push({ from: replacement.from, to: replacement.to, citations: [] });
          claims.set(replacement.sourceFile, list);
        }
        for (const edit of plan.interactive?.edits ?? []) {
          const tooltip = edit.kind === "reference" ? edit.targets.flatMap((target) => tooltipFor(target.number, target.detectedTarget)) : undefined;
          add(edit, tooltip, undefined, edit.kind === "anchor");
        }
        for (const diagnostic of plan.diagnostics) {
          if (diagnostic.status === "figure-number-conflict") continue;
          const claim = claims.get(diagnostic.sourceFile)?.find(({ from, to }) => from === diagnostic.from && to === diagnostic.to);
          if (!claim) continue;
          const title = translate(locale, `xref.pandoc.${diagnostic.status}`);
          let from = claim.from;
          for (const citation of claim.citations) {
            if (citation.from > from) add({ ...diagnostic, from, to: citation.from, text: "" }, undefined, title);
            from = citation.to;
          }
          if (from < claim.to) add({ ...diagnostic, from, text: "" }, undefined, title);
        }
        for (const entry of sources) {
          if (staleSources.has(entry.path)) claims.set(entry.path, pendingCrossReferenceClaims(entry.content));
        }
        accept(rows, claims, !!plan.nativeTargets);
      } catch (error: unknown) {
        if (!isCurrent()) return;
        console.error("Feuillets cross-reference rendering", error);
        accept([], new Map(sources.filter(({ content }) => hasPandocCrossReferenceSyntax(content))
          .map(({ path, content }) => [path, pendingCrossReferenceClaims(content)])));
      }
    }
  }, {});
  return [field, plugin];
}
