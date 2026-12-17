import type { App, TFile } from "obsidian";
import {
  layoutOverridesForFile,
  isNestedImageOverride,
  loadLayoutStore,
  newLayoutOverrideId,
  relativeLayoutFilePath,
  resolveLayoutOverride,
  saveLayoutStore,
  hasImageLayoutProperties,
  hasParagraphLayoutProperties,
  validImageLayoutProperties,
  validParagraphLayoutProperties,
  type BlockFrameMode,
  type BlockFrameOverride,
  type ImageLayoutOverride,
  type ImageLayoutProperties,
  type LayoutStore,
  type PairWithNextOverride,
  type ParagraphLayoutProperties,
  type ParagraphLayoutOverride,
  type LayoutOverride,
  type NewLayoutInput,
} from "./layout-store.js";
import { createSourceAnchor, resolveParagraphSourceAnchor, resolveSourceAnchor, type SourceAnchor } from "./source-anchor.js";
import {
  documentLayoutBlocks,
  isOrdinaryLayoutParagraph,
  resolveNestedImageTarget,
  resolvePairWithNextTarget,
  resolveQuestionItemTarget,
  resolveQuestionsBlockTarget,
} from "./document-layout.js";

/** UI-neutral structural target shared by every Document layout entry point. */
export interface DocumentLayoutTarget {
  questionAnchor?: SourceAnchor;
  blockAnswerAnchor?: SourceAnchor;
  paginationAnchor?: SourceAnchor;
  pairPartnerAnchor?: SourceAnchor;
  paragraphAnchor?: SourceAnchor;
  imageAnchor?: SourceAnchor;
  nestedImageAnchor?: SourceAnchor;
}

export interface BlockAnswerValue {
  mode: "default" | "none" | "lines" | "space";
  lines?: number;
  amount?: number;
  unit?: "lh" | "mm";
}

export interface DocumentLayoutValues {
  question: { mode: "default" | "lines" | "space"; lines?: number; amount?: number; unit?: "lh" | "mm" } | null;
  blockAnswers?: BlockAnswerValue | null;
  pagination: boolean;
  keepWithNext?: boolean;
  pairWithNext?: boolean;
  canPairWithNext?: boolean;
  blockFrame?: BlockFrameMode;
  paragraph?: ParagraphLayoutProperties;
  image?: ImageLayoutProperties;
}

function sameAnchor(override: LayoutOverride, anchor: SourceAnchor | undefined, content: string): boolean {
  if (!anchor) return false;
  const resolved = resolveLayoutOverride(override, content);
  const target = { kind: override.kind, file: override.file, id: override.id, anchor } as LayoutOverride;
  const targetResolved = resolveLayoutOverride(target, content);
  return !!resolved && !!targetResolved && !("first" in resolved) && !("first" in targetResolved) && resolved.start === targetResolved.start && resolved.end === targetResolved.end;
}

function sameQuestionsBlockAnswer(override: LayoutOverride, blockAnswerAnchor: SourceAnchor | undefined, content: string): boolean {
  if (!blockAnswerAnchor || (override.kind !== "answer-lines" && override.kind !== "answer-space")) return false;
  const a = resolveQuestionsBlockTarget(override.anchor, content);
  const b = resolveQuestionsBlockTarget(blockAnswerAnchor, content);
  return !!a && !!b && a.block.startOffset === b.block.startOffset;
}

function sameIndividualQuestionAnswer(override: LayoutOverride, questionAnchor: SourceAnchor | undefined, content: string): boolean {
  if (!questionAnchor || (override.kind !== "answer-lines" && override.kind !== "answer-space")) return false;
  // Never match a collective block answer override on the header line.
  if (resolveQuestionsBlockTarget(override.anchor, content)) return false;
  const a = resolveQuestionItemTarget(override.anchor, content);
  const b = resolveQuestionItemTarget(questionAnchor, content);
  if (a && b) return a.start === b.start && a.end === b.end;
  return sameAnchor(override, questionAnchor, content);
}

export function relativeDocumentLayoutPath(manuscriptPath: string, file: TFile): string | null {
  return relativeLayoutFilePath(manuscriptPath, file.path);
}

export async function documentLayoutValuesForTarget(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, target: DocumentLayoutTarget): Promise<DocumentLayoutValues> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  const overrides = relative ? layoutOverridesForFile(await loadLayoutStore(app, settings), relative) : [];
  const answer = overrides.find((entry) => sameIndividualQuestionAnswer(entry, target.questionAnchor, content));
  const blockAnswer = overrides.find((entry) => sameQuestionsBlockAnswer(entry, target.blockAnswerAnchor, content));
  const pagination = overrides.some((entry) => entry.kind === "page-break-before" && sameAnchor(entry, target.paginationAnchor, content));
  const keepWithNext = overrides.some((entry) => entry.kind === "keep-with-next" && sameAnchor(entry, target.paginationAnchor, content));
  let pairWithNext = false;
  let canPairWithNext = false;
  if (target.paginationAnchor && target.pairPartnerAnchor) {
    const blocks = documentLayoutBlocks(content);
    const candidate = resolvePairWithNextTarget(target.paginationAnchor, target.pairPartnerAnchor, content, blocks);
    if (candidate) {
      const activePairs = overrides
        .filter((entry): entry is PairWithNextOverride => entry.kind === "pair-with-next")
        .map((entry) => resolvePairWithNextTarget(entry.anchor, entry.partnerAnchor, content, blocks))
        .filter((pair): pair is NonNullable<typeof pair> => pair !== null);
      pairWithNext = activePairs.some((pair) => pair.first.startOffset === candidate.first.startOffset && pair.second.startOffset === candidate.second.startOffset);
      const blockedByNeighbor = activePairs.some((pair) =>
        pair.second.startOffset === candidate.first.startOffset
        || pair.first.startOffset === candidate.second.startOffset,
      );
      canPairWithNext = pairWithNext || !blockedByNeighbor;
    }
  }
  const blockFrameOverride = overrides.find((entry): entry is BlockFrameOverride => entry.kind === "block-frame" && sameAnchor(entry, target.paginationAnchor, content));
  const paragraph = overrides.find((entry): entry is ParagraphLayoutOverride => entry.kind === "paragraph-layout" && sameAnchor(entry, target.paragraphAnchor, content));
  const activeImageAnchor = target.nestedImageAnchor ?? target.imageAnchor;
  const image = overrides.find((entry): entry is ImageLayoutOverride => entry.kind === "image-layout" && isNestedImageOverride(entry) === Boolean(target.nestedImageAnchor) && sameAnchor(entry, activeImageAnchor, content));
  const blockAnswers: BlockAnswerValue | null = target.blockAnswerAnchor
    ? (blockAnswer?.kind === "answer-lines"
      ? (blockAnswer.lines === 0 ? { mode: "none" } : { mode: "lines", lines: blockAnswer.lines })
      : blockAnswer?.kind === "answer-space"
        ? { mode: "space", amount: blockAnswer.amount, unit: blockAnswer.unit }
        : { mode: "default" })
    : null;
  return {
    question: target.questionAnchor ? (answer?.kind === "answer-lines" ? { mode: "lines", lines: answer.lines } : answer?.kind === "answer-space" ? { mode: "space", amount: answer.amount, unit: answer.unit } : { mode: "default" }) : null,
    blockAnswers,
    pagination,
    keepWithNext,
    pairWithNext,
    canPairWithNext,
    blockFrame: blockFrameOverride?.frame,
    paragraph: paragraph ? { alignment: paragraph.alignment, firstLineIndentPt: paragraph.firstLineIndentPt, spacingBeforePt: paragraph.spacingBeforePt, spacingAfterPt: paragraph.spacingAfterPt } : {},
    image: image ? { widthPct: image.widthPct, alignment: image.alignment, ...(target.nestedImageAnchor ? {} : { placement: image.placement }) } : {},
  };
}

/** Updating one property retains all other exceptions and page breaks. */
export function updateParagraphLayoutOverride(store: LayoutStore, file: string, content: string, anchor: SourceAnchor, patch: ParagraphLayoutProperties): LayoutStore | null {
  if (!validParagraphLayoutProperties(patch)) return null;
  const range = resolveParagraphSourceAnchor(anchor, content);
  const block = range && documentLayoutBlocks(content).find((entry) => entry.startOffset === range.start && entry.endOffset === range.end);
  if (!block || !isOrdinaryLayoutParagraph(content, block)) return null;
  const matches = store.overrides.filter((entry): entry is ParagraphLayoutOverride => entry.kind === "paragraph-layout" && entry.file === file && sameAnchor(entry, anchor, content));
  const existing = matches[0];
  const properties: ParagraphLayoutProperties = {
    ...(existing ? { alignment: existing.alignment, firstLineIndentPt: existing.firstLineIndentPt, spacingBeforePt: existing.spacingBeforePt, spacingAfterPt: existing.spacingAfterPt } : {}),
    ...patch,
  };
  for (const key of ["alignment", "firstLineIndentPt", "spacingBeforePt", "spacingAfterPt"] as const) if (properties[key] === undefined) delete properties[key];
  const overrides = store.overrides.filter((entry) => !matches.some((candidate) => candidate === entry));
  const refreshed = createSourceAnchor(content, block.startOffset, block.endOffset);
  if (hasParagraphLayoutProperties(properties) && refreshed) overrides.push({ id: existing?.id ?? newLayoutOverrideId(), file, kind: "paragraph-layout", anchor: refreshed, ...properties });
  return { ...store, overrides };
}

export async function applyParagraphLayoutChange(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, anchor: SourceAnchor, patch: ParagraphLayoutProperties): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const next = updateParagraphLayoutOverride(await loadLayoutStore(app, settings), relative, content, anchor, patch);
  if (!next) return false;
  await saveLayoutStore(app, settings, next);
  return true;
}

/** Updating one image-layout property retains sibling properties and breaks;
 * supports both standalone top-level images and images nested inside a
 * blockquote/semantic callout (where `placement` is disallowed). Clearing every
 * property deletes the override to restore exact auto/Markdown behavior. */
export function updateImageLayoutOverride(store: LayoutStore, file: string, content: string, anchor: SourceAnchor, patch: ImageLayoutProperties): LayoutStore | null {
  if (!validImageLayoutProperties(patch)) return null;
  const blocks = documentLayoutBlocks(content);
  const strictRange = resolveParagraphSourceAnchor(anchor, content);
  const topBlock = strictRange && blocks.find((entry) => entry.kind === "image" && entry.startOffset === strictRange.start && entry.endOffset === strictRange.end);
  const nested = topBlock ? null : resolveNestedImageTarget(anchor, content, blocks);
  if (!topBlock && !nested) return null;
  const targetStart = topBlock ? topBlock.startOffset : nested!.start;
  const targetEnd = topBlock ? topBlock.endOffset : nested!.end;
  const effectivePatch: ImageLayoutProperties = nested ? { ...patch, placement: undefined } : patch;
  const matches = store.overrides.filter((entry): entry is ImageLayoutOverride => entry.kind === "image-layout" && entry.file === file && isNestedImageOverride(entry) === Boolean(nested) && sameAnchor(entry, anchor, content));
  const existing = matches[0];
  const properties: ImageLayoutProperties = {
    ...(existing ? { widthPct: existing.widthPct, alignment: existing.alignment, ...(nested ? {} : { placement: existing.placement }) } : {}),
    ...effectivePatch,
  };
  for (const key of ["widthPct", "alignment", "placement"] as const) if (properties[key] === undefined) delete properties[key];
  const overrides = store.overrides.filter((entry) => !matches.some((candidate) => candidate === entry));
  const refreshed = createSourceAnchor(content, targetStart, targetEnd);
  if (hasImageLayoutProperties(properties) && refreshed) overrides.push({ id: existing?.id ?? newLayoutOverrideId(), file, kind: "image-layout", anchor: refreshed, ...(nested ? { nested: true } : {}), ...properties });
  return { ...store, overrides };
}

export async function applyImageLayoutChange(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, anchor: SourceAnchor, patch: ImageLayoutProperties): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const next = updateImageLayoutOverride(await loadLayoutStore(app, settings), relative, content, anchor, patch);
  if (!next) return false;
  await saveLayoutStore(app, settings, next);
  return true;
}

/** Updates ONLY the collective answer-space setting anchored on the `[!questions]`
 * header line. Never touches or deletes individual question overrides. */
export function updateBlockAnswerOverride(store: LayoutStore, file: string, content: string, blockAnswerAnchor: SourceAnchor, value: BlockAnswerValue): LayoutStore | null {
  const resolved = resolveQuestionsBlockTarget(blockAnswerAnchor, content);
  if (!resolved) return null;
  const refreshed = createSourceAnchor(content, resolved.start, resolved.end);
  if (!refreshed) return null;
  const overrides = store.overrides.filter((entry) => !(entry.file === file && sameQuestionsBlockAnswer(entry, blockAnswerAnchor, content)));
  if (value.mode === "none") {
    overrides.push({ id: newLayoutOverrideId(), file, kind: "answer-lines", anchor: refreshed, lines: 0 });
  } else if (value.mode === "lines" && value.lines !== undefined && Number.isInteger(value.lines) && value.lines >= 0) {
    overrides.push({ id: newLayoutOverrideId(), file, kind: "answer-lines", anchor: refreshed, lines: value.lines });
  } else if (value.mode === "space" && value.amount !== undefined && Number.isInteger(value.amount) && value.amount > 0 && (value.unit === "lh" || value.unit === "mm")) {
    overrides.push({ id: newLayoutOverrideId(), file, kind: "answer-space", anchor: refreshed, amount: value.amount, unit: value.unit });
  } else if (value.mode !== "default") {
    return null;
  }
  return { ...store, overrides };
}

export async function applyBlockAnswerChanges(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, blockAnswerAnchor: SourceAnchor, value: BlockAnswerValue): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const next = updateBlockAnswerOverride(await loadLayoutStore(app, settings), relative, content, blockAnswerAnchor, value);
  if (!next) return false;
  await saveLayoutStore(app, settings, next);
  return true;
}

export function toggleKeepWithNextOverride(store: LayoutStore, file: string, content: string, anchor: SourceAnchor): LayoutStore | null {
  const range = resolveSourceAnchor(anchor, content);
  const block = range && documentLayoutBlocks(content).find((entry) => entry.startOffset === range.start && entry.endOffset === range.end);
  if (!block) return null;
  const matches = store.overrides.filter((entry) => entry.kind === "keep-with-next" && entry.file === file && sameAnchor(entry, anchor, content));
  const overrides = store.overrides.filter((entry) => !matches.some((candidate) => candidate === entry));
  if (matches.length === 0) {
    const refreshed = createSourceAnchor(content, block.startOffset, block.endOffset);
    if (!refreshed) return null;
    overrides.push({ id: newLayoutOverrideId(), file, kind: "keep-with-next", anchor: refreshed });
  }
  return { ...store, overrides };
}

export async function toggleDocumentLayoutKeepWithNext(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, anchor: SourceAnchor): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const next = toggleKeepWithNextOverride(await loadLayoutStore(app, settings), relative, content, anchor);
  if (!next) return false;
  await saveLayoutStore(app, settings, next);
  return true;
}

/** Toggles `pair-with-next` strictly between two adjacent pairable semantic
 * blocks (hors `[!questions]`), forbidding chaining or overlapping pairs. */
export function togglePairWithNextOverride(
  store: LayoutStore,
  file: string,
  content: string,
  anchor: SourceAnchor,
  partnerAnchor: SourceAnchor,
): LayoutStore | null {
  const blocks = documentLayoutBlocks(content);
  const candidate = resolvePairWithNextTarget(anchor, partnerAnchor, content, blocks);
  if (!candidate) return null;
  const filePairs = store.overrides.filter((entry): entry is PairWithNextOverride => entry.kind === "pair-with-next" && entry.file === file);
  const matches = filePairs.filter((entry) => {
    const resolved = resolvePairWithNextTarget(entry.anchor, entry.partnerAnchor, content, blocks);
    return !!resolved && resolved.first.startOffset === candidate.first.startOffset;
  });
  const overrides = store.overrides.filter((entry) => !matches.some((m) => m === entry));
  if (matches.length === 0) {
    const conflict = filePairs.some((entry) => {
      const resolved = resolvePairWithNextTarget(entry.anchor, entry.partnerAnchor, content, blocks);
      return !!resolved && (
        resolved.second.startOffset === candidate.first.startOffset
        || resolved.first.startOffset === candidate.second.startOffset
      );
    });
    if (conflict) return null;
    const refreshedFirst = createSourceAnchor(content, candidate.first.startOffset, candidate.first.endOffset);
    const refreshedSecond = createSourceAnchor(content, candidate.second.startOffset, candidate.second.endOffset);
    if (!refreshedFirst || !refreshedSecond) return null;
    overrides.push({
      id: newLayoutOverrideId(),
      file,
      kind: "pair-with-next",
      anchor: refreshedFirst,
      partnerAnchor: refreshedSecond,
    });
  }
  return { ...store, overrides };
}

export async function toggleDocumentLayoutPairWithNext(
  app: App,
  settings: FeuilletsSettings,
  manuscriptPath: string,
  file: TFile,
  content: string,
  anchor: SourceAnchor,
  partnerAnchor: SourceAnchor,
): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const next = togglePairWithNextOverride(await loadLayoutStore(app, settings), relative, content, anchor, partnerAnchor);
  if (!next) return false;
  await saveLayoutStore(app, settings, next);
  return true;
}

export function updateBlockFrameOverride(
  store: LayoutStore,
  file: string,
  content: string,
  anchor: SourceAnchor,
  frame: BlockFrameMode | undefined,
): LayoutStore | null {
  if (frame !== undefined && frame !== "none" && frame !== "border" && frame !== "tinted") return null;
  const range = resolveParagraphSourceAnchor(anchor, content);
  const block = range && documentLayoutBlocks(content).find((entry) => entry.startOffset === range.start && entry.endOffset === range.end);
  if (!block || block.kind !== "blockquote" || !block.role) return null;
  const matches = store.overrides.filter((entry): entry is BlockFrameOverride => entry.kind === "block-frame" && entry.file === file && sameAnchor(entry, anchor, content));
  const overrides = store.overrides.filter((entry) => !matches.some((candidate) => candidate === entry));
  if (frame !== undefined) {
    const refreshed = createSourceAnchor(content, block.startOffset, block.endOffset);
    if (!refreshed) return null;
    overrides.push({ id: matches[0]?.id ?? newLayoutOverrideId(), file, kind: "block-frame", anchor: refreshed, frame });
  }
  return { ...store, overrides };
}

export async function applyBlockFrameChange(
  app: App,
  settings: FeuilletsSettings,
  manuscriptPath: string,
  file: TFile,
  content: string,
  anchor: SourceAnchor,
  frame: BlockFrameMode | undefined,
): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const next = updateBlockFrameOverride(await loadLayoutStore(app, settings), relative, content, anchor, frame);
  if (!next) return false;
  await saveLayoutStore(app, settings, next);
  return true;
}

/** Removes local layout overrides strictly scoped to the provided target anchors.
 * Resetting a nested image never removes parent-block directives; resetting a
 * block never silently erases nested image or individual question overrides. */
export async function resetBlockLayoutOverrides(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, target: DocumentLayoutTarget): Promise<boolean> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return false;
  const store = await loadLayoutStore(app, settings);
  const before = store.overrides.length;
  store.overrides = store.overrides.filter((override) => {
    if (override.file !== relative) return true;
    if (sameIndividualQuestionAnswer(override, target.questionAnchor, content)) return false;
    if (sameQuestionsBlockAnswer(override, target.blockAnswerAnchor, content)) return false;
    if ((override.kind === "page-break-before" || override.kind === "keep-with-next" || override.kind === "pair-with-next" || override.kind === "block-frame") && sameAnchor(override, target.paginationAnchor, content)) return false;
    if (override.kind === "paragraph-layout" && sameAnchor(override, target.paragraphAnchor, content)) return false;
    if (override.kind === "image-layout" && isNestedImageOverride(override) === Boolean(target.nestedImageAnchor) && sameAnchor(override, target.nestedImageAnchor ?? target.imageAnchor, content)) return false;
    return true;
  });
  if (store.overrides.length === before) return false;
  await saveLayoutStore(app, settings, store);
  return true;
}

export async function toggleDocumentLayoutPageBreak(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, anchor: SourceAnchor): Promise<boolean> {
  const range = resolveSourceAnchor(anchor, content);
  if (!range || !documentLayoutBlocks(content).some((block) => block.startOffset === range.start && block.endOffset === range.end)) return false;
  const target = { paginationAnchor: anchor };
  const values = await documentLayoutValuesForTarget(app, settings, manuscriptPath, file, content, target);
  await applyDocumentLayoutChanges(app, settings, manuscriptPath, file, content, target, { ...values, pagination: !values.pagination });
  return true;
}

export async function applyDocumentLayoutChanges(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile, content: string, target: DocumentLayoutTarget, values: DocumentLayoutValues): Promise<void> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) throw new Error("Le fichier n’appartient pas au Manuscrit actif.");
  const store = await loadLayoutStore(app, settings);
  store.overrides = store.overrides.filter((override) => {
    if (override.file !== relative) return true;
    if (sameIndividualQuestionAnswer(override, target.questionAnchor, content)) return false;
    if (override.kind === "page-break-before" && sameAnchor(override, target.paginationAnchor, content)) return false;
    return true;
  });
  const add = (input: NewLayoutInput): void => { store.overrides.push({ ...input, id: newLayoutOverrideId() }); };
  if (values.question?.mode === "lines" && values.question.lines !== undefined && values.question.lines >= 0 && target.questionAnchor) add({ file: relative, kind: "answer-lines", anchor: target.questionAnchor, lines: values.question.lines });
  if (values.question?.mode === "space" && values.question.amount && values.question.unit && target.questionAnchor) add({ file: relative, kind: "answer-space", anchor: target.questionAnchor, amount: values.question.amount, unit: values.question.unit });
  if (values.pagination && target.paginationAnchor) add({ file: relative, kind: "page-break-before", anchor: target.paginationAnchor });
  await saveLayoutStore(app, settings, store);
}

/** Read-only cache source for the Markdown editor page-break decoration. */
export async function pageBreakAnchorsForFile(app: App, settings: FeuilletsSettings, manuscriptPath: string, file: TFile): Promise<readonly SourceAnchor[]> {
  const relative = relativeDocumentLayoutPath(manuscriptPath, file);
  if (!relative) return [];
  return layoutOverridesForFile(await loadLayoutStore(app, settings), relative)
    .filter((override): override is Extract<LayoutOverride, { kind: "page-break-before" }> => override.kind === "page-break-before")
    .map((override) => override.anchor);
}
