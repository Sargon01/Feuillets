import { TFile, TFolder, type App } from "obsidian";
import type { Locale } from "../i18n/index.js";
import type { CompileScope } from "./compile-scope.js";
import { createCrossReferenceContext, contextualizeCrossReferenceTarget, crossReferenceProjectSettings, createCrossReferenceDetectionSession, type CrossReferenceContext, type NumberedCrossReferenceTarget } from "./cross-reference-context.js";
import { detectCrossReferenceTargetsForScope, loadCrossReferenceStore, resolveCrossReferenceStore, type CrossReferenceTargetDetector } from "./cross-reference-store.js";
import { crossReferenceReplacements, type CrossReferenceReplacement } from "./cross-reference-render.js";
import type { DetectedCrossReferenceTarget } from "./cross-reference-model.js";
import {
  hasPandocCrossReferenceSyntax,
  maskPandocCrossReferenceContexts,
  type PandocInteractivePlan,
  type PandocCrossReferenceOccurrence,
  resolvePandocCrossReferences,
  scanPandocCrossReferenceOccurrences,
  type PandocBibliographyState,
  type PandocCrossReferenceDiagnostic,
} from "./cross-reference-pandoc.js";
import { resolveCompositeCslResources } from "./composite-csl-resources.js";
import { collectMarkdownReferenceKeys } from "../utils/compile-text.js";
import { parsePandocCitationDocument } from "./pandoc-citation-parser.js";
import { getCachedBibtexCatalog } from "./bibtex-catalog.js";

export interface CompositionSourceRange { start: number; end: number }

export interface CrossReferenceCompositionSource {
  path: string;
  content: string;
  /** Original source ranges retained by an extraction or collection. */
  includedRanges?: readonly CompositionSourceRange[];
}

export interface CompositionCrossReferencePlan {
  replacements: CrossReferenceReplacement[];
  diagnostics: PandocCrossReferenceDiagnostic[];
  hasNumberedFigures: boolean;
  interactive?: PandocInteractivePlan;
  nativeTargets?: Map<CrossReferenceReplacement, NumberedCrossReferenceTarget>;
}

export interface CompositionCrossReferenceOptions {
  /**
   * Optional scope used to detect and number cross-reference targets.
   * When omitted (exports, partial exports, extractions, collections), only
   * targets contained in the retained `sources` are numbered and external
   * targets remain explicitly `out-of-scope`.
   * Local Preview supplies the project/ouvrage boundary scope so inter-sheet
   * references and numbering stay consistent with the full project while
   * rendering only the requested local `sources`.
   */
  targetScope?: CompileScope;
  /** Optional persistent detection session reused across refreshes to avoid
   * re-parsing unchanged sibling files on every keystroke. */
  detect?: CrossReferenceTargetDetector;
  interactive?: boolean;
  scan?: ReturnType<typeof createCrossReferenceScanSession>;
  /** A mounted, clean Continu segment can lag a remote editor or the vault. */
  readLatestTarget?: (path: string) => boolean;
  nativeTargetScope?: CompileScope;
}

interface ScannedCompositionSource extends CrossReferenceCompositionSource {
  parsed: ReturnType<typeof parsePandocCitationDocument>;
  occurrences: PandocCrossReferenceOccurrence[];
}

export function createCrossReferenceScanSession() {
  const cache = new Map<string, { content: string; referenceKeys: string; scan: Omit<ScannedCompositionSource, keyof CrossReferenceCompositionSource> }>();
  const keys = new Map<string, { content: string; references: ReadonlySet<string> }>();
  return {
    referenceKeys(sources: readonly CrossReferenceCompositionSource[]): ReadonlySet<string> {
      const shared = new Set<string>();
      for (const { path, content } of sources) {
        let cached = keys.get(path);
        if (cached?.content !== content) {
          cached = { content, references: collectMarkdownReferenceKeys([content]) };
          keys.set(path, cached);
        }
        for (const key of cached.references) shared.add(key);
      }
      return shared;
    },
    scan(source: CrossReferenceCompositionSource, references: ReadonlySet<string> | undefined, referenceKeys: string) {
      const current = cache.get(source.path);
      if (current?.content === source.content && current.referenceKeys === referenceKeys) return current.scan;
      const masked = references ? maskPandocCrossReferenceContexts(source.content, references) : "";
      const scan = {
        occurrences: scanPandocCrossReferenceOccurrences(source.content, masked),
        parsed: references ? parsePandocCitationDocument(source.content, masked) : { occurrences: [], clusters: [] },
      };
      cache.set(source.path, { content: source.content, referenceKeys, scan });
      return scan;
    },
    forget(path: string) {
      for (const candidate of cache.keys()) {
        if (candidate === path || candidate.startsWith(`${path}/`)) cache.delete(candidate);
      }
      for (const candidate of keys.keys()) {
        if (candidate === path || candidate.startsWith(`${path}/`)) keys.delete(candidate);
      }
    },
    clear() { cache.clear(); keys.clear(); },
  };
}

async function loadBibliographyStatesForSources(
  app: App,
  settings: FeuilletsSettings,
  rootPath: string,
  sources: readonly ScannedCompositionSource[],
  targetIds: ReadonlySet<string>,
): Promise<Map<string, PandocBibliographyState>> {
  const states = new Map<string, PandocBibliographyState>();
  const root = app.vault.getAbstractFileByPath(rootPath);
  if (!(root instanceof TFolder) || !sources.some((source) => source.occurrences.length)) return states;

  const candidates = sources.map((source) => {
    const file = app.vault.getAbstractFileByPath(source.path);
    const definite = source.parsed.occurrences.some((occ) =>
      (!source.includedRanges || source.includedRanges.some((range) => range.start <= occ.from && range.end >= occ.to))
      && occ.cluster.items.some(({ id }) => !targetIds.has(id.replace(/^(fig|sec):/i, (prefix) => prefix.toLowerCase()))),
    );
    return {
      path: source.path, file: file instanceof TFile ? file : null,
      citing: definite || source.occurrences.length > 0, definite,
    };
  });

  // Ask the CSL resolver about potential citing sources, then about the
  // sources whose citations actually survive crossref processing.
  const probed = resolveCompositeCslResources(app, settings, root, candidates);
  const effective = resolveCompositeCslResources(
    app, settings, root, candidates.map((source) => ({ ...source, citing: source.definite })), probed.sourceResources,
  );
  const catalogs = new Map<string, Promise<ReadonlySet<string>>>();
  const readKeys = (file: TFile): Promise<ReadonlySet<string>> => {
    let keys = catalogs.get(file.path);
    if (!keys) {
      keys = getCachedBibtexCatalog(app, file).then((entries) => new Set(entries.map(({ key }) => key)));
      catalogs.set(file.path, keys);
    }
    return keys;
  };
  const sharedKeys = new Set<string>();
  let failure: string | undefined;
  try {
    if (effective.status === "ready") {
      for (const keys of await Promise.all(effective.bibliographyFiles.map(readKeys))) {
        for (const key of keys) sharedKeys.add(key);
      }
    } else if (effective.status === "incompatible-style" || (
      effective.status === "unavailable" && effective.resourceStatus !== "not_configured" && effective.resourceStatus !== "disabled"
    )) {
      failure = effective.reason;
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : "bibliography_read_failed";
  }

  await Promise.all(sources.map(async (source) => {
    if (!source.occurrences.length) return;
    const bib = probed.sourceResources.get(source.path)?.bibliography;
    if (failure) {
      states.set(source.path, { status: "unavailable", reason: failure });
    } else if (bib?.status === "valid" && bib.file) {
      try {
        // Keep local collision detection even when all of the source's
        // candidates would otherwise be consumed as cross-references.
        const local = await readKeys(bib.file);
        const keys = new Set<string>();
        for (const occurrence of source.occurrences) {
          for (const { rawKey, id } of occurrence.items) {
            for (const key of [rawKey, id]) {
              if (sharedKeys.has(key) || local.has(key)) keys.add(key);
            }
          }
        }
        states.set(source.path, { status: "available", keys });
      } catch (error) {
        states.set(source.path, { status: "unavailable", reason: error instanceof Error ? error.message : "bibliography_read_failed" });
      }
    } else if (bib && bib.status !== "not_configured" && bib.status !== "disabled") {
      states.set(source.path, { status: "unavailable", reason: bib.status });
    } else if (sharedKeys.size) {
      states.set(source.path, { status: "available", keys: sharedKeys });
    }
  }));
  return states;
}

/** Resolves native and Pandoc cross-references once against the snapshots and
 * order actually retained by the composer (or against `options.targetScope`
 * when Local Preview resolves inter-sheet references in project context). */
export async function compositionCrossReferencePlan(
  app: App, settings: FeuilletsSettings, scope: CompileScope,
  sources: readonly CrossReferenceCompositionSource[], locale: Locale,
  readContent: (file: TFile) => Promise<string> = (file) =>
    typeof app.vault.cachedRead === "function" ? app.vault.cachedRead(file) : app.vault.read(file),
  options: CompositionCrossReferenceOptions = {},
): Promise<CompositionCrossReferencePlan> {
  if (!sources.length) return { replacements: [], diagnostics: [], hasNumberedFigures: false };
  const projectSettings = crossReferenceProjectSettings(app, settings, scope.projectRoot);
  const store = await loadCrossReferenceStore(app, projectSettings);
  const hasNative = store.occurrences.length > 0;
  const hasPandoc = sources.some((source) => hasPandocCrossReferenceSyntax(source.content));
  const hasLocalImages = options.targetScope && sources.some((source) => source.content.includes("!["));
  if (!hasNative && !hasPandoc && !hasLocalImages) {
    return { replacements: [], diagnostics: [], hasNumberedFigures: false };
  }
  const snapshots = new Map(sources.map((source, index) => [source.path, { ...source, index }]));
  const contents = new Map<string, Promise<string>>();
  const read = (file: TFile): Promise<string> => {
    const source = snapshots.get(file.path);
    if (source && !options.readLatestTarget?.(file.path)) return Promise.resolve(source.content);
    let content = contents.get(file.path);
    if (!content) { content = readContent(file); contents.set(file.path, content); }
    return content;
  };
  const included = (path: string, start: number, end: number): boolean => {
    const source = snapshots.get(path);
    return !!source && (!source.includedRanges || source.includedRanges.some((range) => range.start <= start && range.end >= end));
  };
  const detect = options.detect ?? createCrossReferenceDetectionSession();
  const targetScope = options.targetScope;
  let context: CrossReferenceContext;
  if (targetScope) {
    const targetSettings = crossReferenceProjectSettings(app, settings, targetScope.projectRoot);
    const detected = await detectCrossReferenceTargetsForScope(app, targetSettings, targetScope, read, detect);
    context = createCrossReferenceContext(
      targetScope,
      detected.filter((target) => !snapshots.has(target.sourceFile) || included(target.sourceFile, target.anchor.start, target.anchor.end)),
    );
  } else {
    const detected = await detectCrossReferenceTargetsForScope(app, projectSettings,
      { type: "selection", projectRoot: scope.projectRoot, paths: sources.map((source) => source.path) }, read, detect);
    context = createCrossReferenceContext(scope, detected
      .filter((target) => included(target.sourceFile, target.anchor.start, target.anchor.end))
      .map((target) => ({ ...target, sourceOrder: { ...target.sourceOrder, fileOrder: snapshots.get(target.sourceFile)?.index ?? 0 } })));
  }

  let nativeReplacements: CrossReferenceReplacement[] = [];
  const nativeTargets = new Map<CrossReferenceReplacement, NumberedCrossReferenceTarget>();
  if (hasNative) {
    const nativeContext = options.nativeTargetScope
      ? createCrossReferenceContext(options.nativeTargetScope, await detectCrossReferenceTargetsForScope(
        app, projectSettings, options.nativeTargetScope, read, detect,
      ))
      : context;
    const global = await resolveCrossReferenceStore(app, store, read, detect);
    const targets = new Map([...global.targets].map(([id, target]) => [id, contextualizeCrossReferenceTarget(target, nativeContext)]));
    nativeReplacements = crossReferenceReplacements(store, {
      context: nativeContext,
      targets,
      occurrences: global.occurrences,
    }, locale).filter((replacement) => included(replacement.sourceFile, replacement.from, replacement.to));
    if (options.interactive) {
      const entries = new Map(nativeReplacements.map((replacement) => [
        JSON.stringify([replacement.sourceFile, replacement.from, replacement.to]), replacement,
      ]));
      for (const occurrence of store.occurrences) {
        const attached = global.occurrences.get(occurrence.id);
        const target = targets.get(occurrence.targetId);
        if (attached?.status !== "attached" || target?.status !== "resolved") continue;
        const replacement = entries.get(JSON.stringify([occurrence.sourceFile, attached.range.start, attached.range.end]));
        if (replacement) nativeTargets.set(replacement, target);
      }
    }
  }

  if (!hasPandoc && !context.targets.some(({ detectedTarget }) => detectedTarget.externalId)) {
    return { replacements: nativeReplacements, diagnostics: [], hasNumberedFigures: false, ...(options.interactive ? { nativeTargets } : {}) };
  }

  // Only scan the wider project scope when an occurrence cannot be matched in-scope
  // so partial compositions or isolated boundaries distinguish `out-of-scope` from truly missing IDs.
  const effectiveScope = targetScope ?? scope;
  const inScopeIds = new Set(context.targets.flatMap((entry) => entry.detectedTarget.externalId ? [entry.detectedTarget.externalId] : []));
  const checkReferences = sources.some(({ content }) => /@(?:fig|sec):/i.test(content));
  const scanner = options.scan ?? createCrossReferenceScanSession();
  const references = checkReferences ? scanner.referenceKeys(sources) : undefined;
  const referenceKeys = JSON.stringify([...(references ?? [])].sort());
  const scans: ScannedCompositionSource[] = sources.map((source) => {
    const scan = scanner.scan(source, references, referenceKeys);
    return { ...source, ...scan, occurrences: scan.occurrences.filter((occ) => included(source.path, occ.from, occ.to)) };
  });
  const needsProjectOutOfScopeCheck = scans.some((source) =>
    source.occurrences.some((occ) => occ.items.some((item) => !inScopeIds.has(item.id))),
  );
  let projectTargets: DetectedCrossReferenceTarget[] = [];
  if (needsProjectOutOfScopeCheck && effectiveScope.type !== "project") {
    projectTargets = await detectCrossReferenceTargetsForScope(
      app, projectSettings, { type: "project", projectRoot: scope.projectRoot }, read, detect,
    );
  }

  for (const target of projectTargets) {
    if (target.externalId) inScopeIds.add(target.externalId);
  }
  const bibStates = await loadBibliographyStatesForSources(app, projectSettings, scope.projectRoot, scans, inScopeIds);
  const pandoc = resolvePandocCrossReferences(
    context,
    scans.map((source) => ({
      ...source,
      bibliography: bibStates.get(source.path) ?? { status: "none" },
    })),
    locale,
    projectTargets,
    nativeReplacements,
    options.interactive ? "interactive" : "composition",
  );
  if (options.interactive) {
    return { replacements: nativeReplacements, nativeTargets, diagnostics: pandoc.diagnostics,
      interactive: pandoc.interactive, hasNumberedFigures: pandoc.hasNumberedFigures };
  }

  const byFile = new Map<string, CrossReferenceReplacement[]>();
  for (const edit of [...nativeReplacements, ...pandoc.replacements]) {
    const list = byFile.get(edit.sourceFile);
    if (list) list.push(edit);
    else byFile.set(edit.sourceFile, [edit]);
  }
  return {
    replacements: sources.flatMap(({ path, content }) => validateSourceEdits(content, byFile.get(path) ?? []) ?? []),
    diagnostics: pandoc.diagnostics,
    hasNumberedFigures: pandoc.hasNumberedFigures,
  };
}

/** Resolves once against the snapshots and order actually retained by the composer. */
export async function compositionCrossReferenceReplacements(
  app: App, settings: FeuilletsSettings, scope: CompileScope,
  sources: readonly CrossReferenceCompositionSource[], locale: Locale,
  readContent: (file: TFile) => Promise<string> = (file) =>
    typeof app.vault.cachedRead === "function" ? app.vault.cachedRead(file) : app.vault.read(file),
  options: CompositionCrossReferenceOptions = {},
): Promise<CrossReferenceReplacement[]> {
  return (await compositionCrossReferencePlan(app, settings, scope, sources, locale, readContent, options)).replacements;
}

/** Sort once by source coordinates, merging a caption insertion with an edit
 * at the same offset. A malformed plan is never partially written. */
function validateSourceEdits(
  content: string, edits: CrossReferenceReplacement[],
): CrossReferenceReplacement[] | null {
  edits.sort((a, b) => a.from - b.from || a.to - b.to);
  const verified: CrossReferenceReplacement[] = [];
  let cursor = 0;
  for (const edit of edits) {
    if (!Number.isInteger(edit.from) || !Number.isInteger(edit.to) ||
        edit.from < cursor || edit.to < edit.from || edit.to > content.length) return null;
    const previous = verified[verified.length - 1];
    if (previous?.from === edit.from && previous.to === edit.from) {
      verified[verified.length - 1] = { ...edit, text: previous.text + edit.text };
    } else {
      verified.push(edit);
    }
    cursor = edit.to;
  }
  return verified;
}

/** Applies verified source offsets before layout, typography or footnote transforms. */
export function applySourceCrossReferenceReplacements(
  content: string, path: string, replacements: readonly CrossReferenceReplacement[],
): string {
  const edits = validateSourceEdits(content, replacements.filter((entry) => entry.sourceFile === path));
  if (!edits?.length) return content;
  const parts: string[] = [];
  let from = 0;
  for (const edit of edits) {
    parts.push(content.slice(from, edit.from), edit.text);
    from = edit.to;
  }
  parts.push(content.slice(from));
  return parts.join("");
}
