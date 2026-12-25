import { ExternalResearch, removeExternalOwners, type ExternalWindow } from "./services/external-research.js";
import {
  externalSourceFolders, externalSourcesDestination, isExternalSourceSheet, vaultAttachmentSheetContent,
} from "./services/external-research-sheets.js";
import { preparePacketOutputs, readPacketLetter, type EditorialPacketApi } from "./services/editorial-packet.js";
import { EditorialPacketPreview } from "./ui/editorial-packet-preview.js";
import { resolveEditorialDocument } from "./services/editorial-document.js";
import { manuscriptPathIsProtected } from "./services/folder-structure.js";
import { isRewriteHistoryPath } from "./services/rewrite-history-store.js";
import { disposePdfExports, enablePdfExports } from "./services/export-pdf.js";
import { runExportWorkflow } from "./services/export-workflow.js";
/* Feuillets 2.0 — écriture longue façon Scrivener/Ulysses pour Obsidian.
 *
 * Structure : PARTIES (dossiers racine) → CHAPITRES (sous-dossiers)
 *             → SCÈNES (fichiers .md). Niveaux 1 et 3 facultatifs :
 *             fichiers à la racine ou dans une partie = chapitres simples.
 *
 * Compilation : Manuscrit.md = parties, chapitres, textes des scènes.
 * Les noms techniques des fichiers ne sont JAMAIS repris à la compilation :
 * seuls les noms de dossiers et la clé `titre` du frontmatter sont utilisés.
 *
 * Frontmatter par scène : titre, ordre, synopsis, statut, objectif, tags.
 * Objectif des chapitres (dossiers) : stocké dans les réglages du plugin.
 */

import { type CompileScope, compileScopesEqual, createProjectScope, createFolderScope, createFileScope, createSelectionScope } from "./services/compile-scope.js";
import type { ScriveningsScrollAnchor } from "./utils/cm-scrivenings-scroll.js";
import { VIEW_SIDEBAR, VIEW_BOARD, VIEW_NOTES, VIEW_PROPERTIES, VIEW_RESEARCH, VIEW_JOURNAL, VIEW_PROJECT, VIEW_DOCX_REVIEW, VIEW_SIDEBAR_FEUILLETS, VIEW_PREVIEW, VIEW_SCRIVENINGS, VIEW_PRESENTATION_PREVIEW, VIEW_EXTERNAL_PDF, HIDEABLE_PANELS } from "./constants.js";
import {
  RenameMaintenanceQueue,
  executeChapterRenumbering,
  remapMoveHistoryPaths,
  type ChapterRenumberHost,
} from "./services/chapter-renumbering.js";
import {
  SettingsPersistenceCoordinator,
  applyConflictSnapshotToSettings,
  buildConflictSnapshotFilename,
  cloneJsonValue,
  isSettingsRecord,
  migrateWritingColorSettings,
  parseConflictSnapshot,
  runWithExternalSettingsRefresh,
  syncRecordInPlace,
  type SettingsConflictEntry,
  type SettingsConflictSnapshot,
  type SettingsSaveAbortReason,
} from "./services/settings-persistence.js";
import { refreshReferenceCitationSettings } from "./ui/reference-citation-settings.js";
import { countWords, escapeRegExp, todayKey, parseStoryDate, compactLineBreaks, isValidHexColor } from "./utils/core.js";
import { createLiveTypographyExtension } from "./utils/cm-live-typography.js";
import { applyManualTypography } from "./services/manual-typography-editor.js";
import { isEligibleTypographyTarget } from "./services/typography-scope.js";
import { dateKey, statsForDay, resolveProjectStats, validateStatsTable, recordDailyTotal, mergeLegacyStats, trimStatsTable, dailyWordDelta } from "./utils/journal-stats.js";
import { stripWritingNoise, countSentences, countParagraphs, formatNumber } from "./utils/text-metrics.js";
import {
  nextFootnoteNumber,
  renumberFootnotes,
  validateFootnotes,
  referenceIdAtOffset,
  definitionIdAtOffset,
  findDefinition,
  findReferences,
} from "./utils/footnotes.js";
import { openFileActivating, openFileActivatingWithCursor, selectRange } from "./utils/dom.js";
import { createQuickDraftFile, isProjectDraft, moveDraftToProjectFolder, nextAvailablePromotedDraftPath, ProjectDraftAutoRenamer } from "./services/project-drafts.js";
import type { FeuilletsEditorSurface } from "./utils/scrivenings-editor-adapter.js";
import { ScriveningsSegmentEditorAdapter } from "./utils/scrivenings-editor-adapter.js";
import { applyCitationInsertion, prepareCitationInsertion, type CitationInsertionEditor } from "./services/citation-insertion.js";
import { NotesView } from "./views/notes-view.js";
import { PropertiesView } from "./views/properties-view.js";
import { ResearchView } from "./views/research-view.js";
import { JournalView } from "./views/journal-view.js";
import { ProjectView } from "./views/project-view.js";
import { PreviewView, openWithPreview } from "./views/preview-view.js";
import { ScriveningsView, type ScriveningsEditorContext } from "./views/scrivenings-view.js";
import { PresentationPreviewView, openPresentationPreview } from "./views/presentation-preview-view.js";
import {
  ExternalPdfView, addExternalPdfLinkMenuItems, addInternalPdfLinkMenuItem, disposeAllExternalPdfResources,
  extractExternalPdfLinkAtOffset, extractExternalPdfLinkFromUrl, extractInternalPdfLinkAtOffset, resolveInternalPdfLink,
} from "./views/external-pdf-viewer.js";
import { resolvePresentationMarkdownContext, ensurePresentationMarkdownLeaf } from "./utils/presentation-command-context.js";
import { exportPresentationPdf, exportPresentationPlanPdf, exportPresentationHandoutPdf } from "./services/presentation-pdf-export.js";
import { PresentationPdfExportModal } from "./ui/presentation-pdf-export-modal.js";
import type { ScriveningsAdapterEditorView } from "./utils/scrivenings-editor-adapter.js";
import { formatScriveningsStats } from "./utils/scrivenings-stats.js";
import { rewriteComparisonWritingLeaf, activeComparisonContext, closeFeuilletsComparison, HistoryComparisonView, VIEW_HISTORY_COMPARISON } from "./views/comparison-view.js";
import { CitationSourceModal, CitationAmbiguousSheetModal, promptForPage } from "./ui/citation-modal.js";
import {
  resolveCitationCandidates,
  resolveAttachmentCandidate,
  getFileBaseName,
  CITABLE_ATTACHMENT_EXTENSIONS,
} from "./services/citation-candidates.js";
import { uniqueFileName } from "./services/canvas-bridge.js";
import { handleEditorImagePaste, hasPastedImageItems, isEligiblePasteTarget, syncImageResourceFolderAfterRename, syncImageResourceFileAfterMove } from "./services/image-resources.js";
import { addImageCaption, editImageCaption, imageCaptionLineContext, removeImageCaption } from "./services/image-caption-actions.js";
import { formatCitation } from "./services/citations.js";
import {
  bibliographyEntriesForFiles,
  generateBibliography,
  resolveBibliographySource,
  resolveBibliographySourceInResearchRoot,
  type ResearchBibliographyGenerationInput,
} from "./services/bibliography-generator.js";
import { resolveWorkspaceResearchContext } from "./services/workspace-research-context.js";
import { getResearchTemplate } from "./services/research-templates.js";
import {
  createCitekeyTriggerExtension,
  insertCitation,
  type CitekeyEditorView,
  type CitekeyTriggerRange,
  type CitekeyTriggerType,
} from "./utils/cm-citekey-trigger.js";
import { getCachedBibtexCatalog, isValidCitekey } from "./services/bibtex-catalog.js";
import { resolveWorkspaceCitationResources } from "./services/workspace-citations.js";
import { resolveBibliographyMetadataFromFrontmatter } from "./services/source-bibliography-resolver.js";
import { CitekeyModal } from "./ui/citekey-modal.js";
import {
  createPandocCitationLivePreviewExtension,
  notifyPandocCitationBibliographyChanged,
} from "./utils/cm-pandoc-citation-live-preview.js";
import { wakeAllPandocCitationCatalogViews } from "./services/pandoc-citation-preview.js";
import { createEditorImageCaptionExtension } from "./utils/cm-editor-image-caption.js";
import { createEditorCursorTrackingExtension, editorCorrespondenceExtension, type EditorCursorChange, type EditorCursorListener } from "./services/editor-cursor-tracking.js";
import {
  registerPandocCitationReadingMode,
  refreshPandocCitationReadingModeViews,
} from "./services/pandoc-citation-reading-mode.js";
import { Prec } from "@codemirror/state";
type PrecStatic = { highest(extension: unknown): unknown };
const PrecTyped = Prec as PrecStatic;

import { FeuilletsView } from "./views/feuillets-view.js";
import { BoardView, type BoardModeKey } from "./views/board-view.js";
import { SidebarFeuilletsView, type EditionPage } from "./views/sidebar-feuillets-view.js";
import { FeuilletsSettingTab } from "./settings/feuillets-setting-tab.js";
import { initScenesEditor, type ScenesEditorPlugin } from "./scenes-editor.js";
import { folderNoteFor, getOrCreateFolderNote } from "./services/folder-notes.js";
import { editFrontmatter, fmOf, rawFrontmatterOf, titleFor, shortTitleFor, compiledTitleFor, tagsOf, labelsOf, folderGoal } from "./services/frontmatter.js";
import { canonicalLabelValue } from "./services/project-taxonomy.js";
import { isRelativeSheetDate } from "./services/sheet-date-filter.js";
import { localCalendarDate } from "./utils/document-date.js";
import { getProjectFolder, getProjectRoot, projectDisplayName, depthOf, isFrontMatter, roleOfFolder, roleOfFile, getOrderedChildren, flattenFiles, chapterCount, getChapters, detectProjectStructureLocale } from "./services/folder-structure.js";
import { resolveEditorialRoot, isOuvrageRoot } from "./services/editorial-roots.js";
import { resolveReferenceContextRoot, resolveReferenceTarget } from "./services/research-reference-search.js";
import { effectiveComposition } from "./services/ouvrage-composition.js";
import { getCourrierApi, prepareSubmission, resolveCourrierPacketLetter } from "./services/courrier-integration.js";
import { getProjectMode, getProjectType } from "./services/project-mode.js";
import { workspaceIndentParagraphs, workspaceLabelColor, workspaceLabels, workspaceLineHeight, workspaceLiveEmptyLines, workspaceLiveHyphenation, workspaceLiveJustify, workspaceReadingFontSize, workspaceStatusColor, workspaceTextWidth, workspaceTolerance, workspaceWordGoalDefault } from "./services/folder-workspaces.js";
import { chronologyFolderPath, getChronoFolder, getResearchRoot, researchFolderPath, migrateLegacyResearchEntries, maybeRenameResearchFile, entityMatchTags, entityMatchNames, findAppearances } from "./services/research.js";
import { parseChronologyImport } from "./services/chronology-import.js";
import { buildNumbering } from "./services/numbering.js";
import { orderFromSnapshot } from "./utils/sibling-order.js";
import { handleFilChanged } from "./services/narrative-threads.js";
import { applyFeuilProjectImportSettings } from "./services/feuil-project-import-settings.js";
import type { FeuilProjectImportResult } from "./services/feuil-project-import.js";
import type { FeuilProjectImportPlan } from "./services/feuil-project-import-plan.js";
import { buildFeuilProjectImportPlan } from "./services/feuil-project-import-plan.js";
import { buildFeuilProjectArchive } from "./services/feuil-project-archive.js";
import { materializeFeuilProjectImport } from "./services/feuil-project-import.js";
import { downloadFeuilArchive, feuilDownloadName } from "./utils/feuil-file-io.js";
import { createDemoProject } from "./services/demo-project.js";
import {
  addFileNodeToNotebook,
  addFileNodesToNotebook,
  addTextNodeToNotebook,
  canvasPathFor,
  generateCanvasBoard,
  type CanvasData,
} from "./services/canvas-board.js";
import { resolveCanvasSession, type CanvasSession } from "./carnet/canvas/adapter.js";
import { createFolderCarnet, folderCarnetCanvasPath, getFolderCarnetDisplayLabel, getFolderCarnetRegistration, isFolderCarnetCanvasFile, listCanonicalFolderCarnetOwners, canonicalizeFolderCarnetRegistration, removeFolderCarnetRegistrationsForDeletedFile, resolveExistingFolderCarnetRegistration, resolveFolderCarnet, resolveFolderCarnetContext as resolveFolderCarnetContextCore, resolveFolderCarnetTitleContext, type FolderCarnetContext } from "./carnet/core/folder-carnets.js";
import { createSheetCarnet, getSheetCarnetRegistration, resolveSheetCarnet, sheetCarnetForCanvas, sheetCarnetLabel, sheetCarnetOwner, sheetCarnetScope } from "./carnet/core/sheet-carnets.js";
import type { SheetCarnetScope } from "./carnet/core/scope.js";
import { remapFeuilletsPathReferences } from "./carnet/core/path-reference-maintenance.js";
import { remapWorkspaceCitationResourcePaths } from "./services/workspace-citations.js";
import { registerCarnetNoteStyleMenu } from "./carnet/canvas/note-style.js";
import { registerCarnetEdgeStyleMenu } from "./carnet/canvas/edge-style.js";
import { registerCarnetArrangementMenu } from "./carnet/canvas/arrangement-menu.js";
import { createCarnetLifecycle, type CarnetLifecycle } from "./carnet/core/lifecycle.js";
import {
  createMindmapBlock,
  applyMindmapLayout,
  toggleMindmapNodeCollapsed,
  toggleMindmapOrientation,
  convertIdeaTreeBranchToMindmap,
} from "./carnet/blocks/mindmap/mindmap.js";
import { findMindmapChildren, findMindmapGroup, isMindmapMemberNode } from "./carnet/blocks/mindmap/model.js";
import { computeMindmapVisibility } from "./carnet/blocks/mindmap/interactions.js";
import { renderGenealogyMarkdown } from "./markdown/genealogy/renderer.js";
import { removeGroupBlockToolbar } from "./carnet/blocks/shared/native-group-block.js";
import {
  createPlanNode,
  findPlanNode,
  readPlanState,
  writePlanState,
  markPlanDirty,
  reconcilePlanAfterApply,
  type PlanState,
} from "./carnet/blocks/plan/plan.js";
import { flattenPlan, type PlanItem } from "./carnet/blocks/plan/model.js";
import {
  readBinderSnapshot,
  binderFingerprint,
  planFromBinderSnapshot,
  buildBinderMutationPlan,
  applyBinderMutationPlan,
  type BinderReader,
  type BinderWriter,
  type PreflightIssue,
  type ApplyOutcome,
} from "./carnet/bridges/binder.js";
import { renderBinderPlanOutliner } from "./ui/canvas-binder-plan-outliner.js";
import type { MinimalRuntimeCanvas, MinimalRuntimeEdge as MindmapRuntimeEdge } from "./services/canvas-runtime.js";
import { isIdeaTreeNode } from "./services/canvas-idea-tree.js";
import { CaptureIdeaModal } from "./ui/capture-idea-modal.js";
import { CanvasBridgeModal } from "./ui/canvas-bridge-modal.js";
import { CanvasChapterModal } from "./ui/canvas-chapter-modal.js";
import type { BridgeMode } from "./services/canvas-bridge.js";
import { registerAdvancedCanvasIntegration, runMindmapBranchAction } from "./integrations/advanced-canvas.js";
import { ensureFolder, snapshotFile, listSnapshotFiles, initProjectStructure, newFolder, newSheet, createSheetFile, duplicateProjectFolder, getVersionsRoot, sheetFrontmatter, type NewSheetOptions } from "./services/project-files.js";
import {
  ProjectBackupCoordinator,
  applyBackupContinuPreferences,
  applyBackupOutlineColumnOrder,
  getBackupsRoot,
  restoreBackupSheetCarnets,
  readBackupOutlineColumnOrder,
  readBackupFilterPreferences,
} from "./services/project-backup.js";
import {
  BackupRestoreError,
  restoreProjectFromBackup,
  type BackupRestoreResult,
} from "./services/backup-restore.js";
import { BackupFilterModal } from "./ui/backup-filter-modal.js";
import { BackupRestoreModal } from "./ui/backup-restore-modal.js";
import { exportBuiltInTemplates } from "./services/export-templates-custom.js";
import { activePresetConfig, getOutputFolder, compile, projectMetaFor, listCompiledFilePaths } from "./services/compile-export.js";
import { ensureDayEntry, compileJournal } from "./services/journal.js";
import { RESEARCH_FOLDERS, matchesResearchLabel } from "./utils/project-modes.js";
import { setLocale, detectLocale, getLocale, t, type Locale } from "./i18n/index.js";
import { projectCreationNames } from "./i18n/project-creation.js";
import { ImportOutlineModal } from "./ui/import-outline-modal.js";
import { ManageProjectsModal, NewProjectModal, DuplicateVersionModal } from "./ui/project-modals.js";
import { ProjectPropertiesModal, ProjectTagsModal } from "./ui/project-properties-modals.js";
import { ScrivenerImportModal } from "./ui/scrivener-import-modal.js";
import { DocxReviewView } from "./views/docx-review-view.js";
import { NewSheetModal, ConfirmModal, promptText } from "./ui/basic-modals.js";
import { FootnoteCheckModal } from "./ui/footnote-modals.js";
import { FileStatsModal } from "./ui/stats-modal.js";
import { AnnotationPopover } from "./ui/annotation-popover.js";
import { LayoutDirectiveModal, type LayoutDirectiveValues } from "./ui/layout-directive-modal.js";
import { lineAtEditorContext, resolveLayoutDirectiveContext, resolveLayoutDirectiveEditorContext } from "./utils/editor-layout-directives.js";
import {
  toManuscriptRelativePath,
  remapAnnotationsAfterRename,
  type AnnotationColor,
  type AnnotationStyle,
} from "./services/annotations.js";
import { addWorkNote, deleteWorkNote, updateWorkNote, remapWorkNotesAfterRename } from "./services/work-notes.js";
import { remapLayoutAfterRename, removeLayoutAfterDelete, LayoutFileCorruptedError } from "./services/layout-store.js";
import { createSourceAnchor } from "./services/source-anchor.js";
import { addCitationOccurrence, remapCitationRegistryAfterRename } from "./services/citation-registry.js";
import {
  applyBlockAnswerChanges,
  applyBlockFrameChange,
  applyDocumentLayoutChanges,
  applyImageLayoutChange,
  applyParagraphLayoutChange,
  documentLayoutValuesForTarget,
  resetBlockLayoutOverrides,
  toggleDocumentLayoutKeepWithNext,
  toggleDocumentLayoutPageBreak,
  toggleDocumentLayoutPairWithNext,
  type BlockAnswerValue,
  type DocumentLayoutTarget,
} from "./services/document-layout-actions.js";
import { buildLayoutDirectiveMenu, promptCustomImageWidthPct, waitForLayoutMenuState } from "./ui/layout-directive-menu.js";
import { isOrdinaryLayoutParagraph } from "./services/document-layout.js";
import { remapCrossReferencesAfterRename } from "./services/cross-reference-store.js";
import { CrossReferenceEditorController } from "./services/cross-reference-editor-controller.js";
import { crossReferenceBoundaryScope } from "./services/cross-reference-context.js";
import { chooseCrossReferenceTarget, chooseCrossReferenceMode } from "./ui/cross-reference-modal.js";
import { createCrossReferenceExtension, notifyCrossReferenceEditors, CROSS_REFERENCE_DEBOUNCE_MS } from "./utils/cm-cross-references.js";
import { pageBreakAnchorsForFile } from "./services/document-layout-actions.js";
import { documentLayoutPageBreakPlugin, setDocumentLayoutPageBreakAnchors } from "./utils/cm-document-layout.js";
import {
  AnnotationEditorController,
  DEFAULT_ANNOTATION_ANCHOR,
  type AnnotationChangeCallback,
} from "./services/annotation-editor-controller.js";

import { SearchReplaceBar } from "./views/search-replace-bar.js";
import { GlobalSearchReplace } from "./services/global-search-replace.js";
import { globalReplaceErrorMessage } from "./ui/search-replace-confirm-modal.js";
import { searchHighlightField } from "./utils/cm-search-highlighter.js";
import {
  annotationHighlightField,
  annotationDoubleClickExtension,
  coordsAtOffset,
  type AnnotationDecorationTarget,
  type AnchorRect,
} from "./utils/cm-annotation-highlighter.js";
import { emptyLinesPlugin } from "./utils/cm-empty-lines.js";
import { RewriteHistoryController } from "./services/rewrite-history-controller.js";
import { FormattingMarksController } from "./utils/cm-formatting-marks.js";
import { nativeReviewThreadHighlightField, nativeReviewThreadDoubleClickExtension, applyNativeReviewThreadHighlights, clearNativeReviewThreadHighlights } from "./utils/cm-native-review-highlighter.js";
import { comparisonDecorationField, comparisonReadOnlyField, comparisonClickExtension } from "./utils/cm-comparison-decorations.js";
import { listNativeReviewSessions } from "./services/native-review-exchange.js";
import { currentReviewRound, nativeReviewWorkingContext } from "./services/native-review-session.js";
import { loadNativeReviewThreads, addNativeReviewThread, setNativeReviewThreadResolved } from "./services/native-review-threads.js";
import { NativeReviewThreadPopover } from "./ui/native-review-thread-popover.js";
import { reviewSessionPaths, reviewerReviewStorageLocation, type NativeReviewStorageLocation } from "./services/native-review-storage.js";
import { paragraphIndentPlugin } from "./utils/cm-paragraph-indent.js";
import {
  createParagraphReorderExtension,
  toggleParagraphReorderMode,
  paragraphReorderModeField,
  type ParagraphReorderViewLike,
} from "./utils/cm-paragraph-reorder.js";
import {
  createGrammarCheckerExtension,
  type GrammarEditorFile,
  requestGrammarCheck,
  applyGrammarHighlights,
} from "./utils/cm-grammar-highlighter.js";
import {
  TextAnalysisRegistry,
  createPublicApi,
  type FeuilletsPublicApi,
  type TextAnalysisProvider,
} from "./api/text-analysis.js";
import { CitationEngineRegistry } from "./api/citation-engine.js";
import { CslCitationHost } from "./services/csl-citation-host.js";
import { runAnalysis, type AnalysisRun } from "./services/text-analysis.js";

import {
  Plugin,
  TFile,
  TFolder,
  Notice,
  normalizePath,
  Menu,
  MarkdownView,
  editorInfoField,
  Platform,
  setTooltip,
  type App,
  type View,
  type WorkspaceLeaf,
  type Vault,
  type TAbstractFile,
  type Editor,
  type WorkspaceSidedock,
  type WorkspaceMobileDrawer,
  type MenuItem,
} from "obsidian";

const RIGHT_SIDEBAR_WIDTH = 280;
const sheetCarnetOpens = new WeakMap<TFolder, WeakMap<TFile, Promise<void>>>();

export function isFileInsideProject(file: TFile | null, root: TFolder | null): boolean {
  return !!file && !!root && (file.path === root.path || file.path.startsWith(`${root.path}/`));
}

/** Bug fix "writing colors vanish when switching projects with the file
 * still open": a MarkdownView must stay eligible for the writing-surface
 * colors as long as its file belongs to ANY known, switchable Feuillets
 * project — not just the currently active one (`.feuillets-project-editor`,
 * whose contract stays strictly "the active project only", untouched here).
 * Known projects = `settings.projectFolder` + `settings.projects`
 * (switchProject() already pushes the outgoing active project there before
 * switching — the exact same source of truth, never projectMeta alone and
 * never a "Manuscrit" name heuristic). A path is only considered if it
 * actually resolves to a real `TFolder` right now — a stale entry for a
 * deleted/moved folder is silently ignored, never matched by a loose
 * `startsWith` without the `/` boundary (same rule as isFileInsideProject). */
export function isFileInsideKnownProject(app: App, settings: FeuilletsSettings, file: TFile | null): boolean {
  if (!file) return false;
  const candidates = new Set<string>();
  if (settings.projectFolder) candidates.add(settings.projectFolder);
  for (const p of settings.projects || []) candidates.add(p);
  for (const path of candidates) {
    const root = app.vault.getAbstractFileByPath(path);
    if (root instanceof TFolder && isFileInsideProject(file, root)) return true;
  }
  return false;
}

/** Un Preview déjà ouvert doit accepter un scope résolu pour un OUVRAGE
 * IMBRIQUÉ qu'il contient — l'égalité stricte des `projectRoot` ne suffit
 * plus dès qu'il existe des racines éditoriales imbriquées (WARPI/NEFES) :
 * un Preview WARPI (project) doit suivre un feuillet de NEFES, tandis qu'un
 * Preview NEFES (project) refuse un feuillet de WARPI ou d'un dossier
 * frère. Un Preview non-project (folder/file/selection déjà précis) garde
 * la règle historique d'égalité stricte — sa portée n'a pas de notion de
 * sous-arbre à englober. Fonction libre (jamais une méthode de
 * FeuilletsPlugin) : la classe ne déclare aucun membre `private`, une
 * contrainte structurelle dont dépendent DocxReviewPlugin/NotesViewPlugin
 * (Omit<ConstructorParameters<...>, …> perd le "brand" nominal des membres
 * privés et casse leur assignabilité à FeuilletsPlugin). */
function previewScopeAccepts(current: CompileScope | null | undefined, incoming: CompileScope): boolean {
  if (!current) return false;
  if (current.projectRoot === incoming.projectRoot) return true;
  if (current.type !== "project") return false;
  return incoming.projectRoot.startsWith(`${current.projectRoot}/`);
}

export function syncMarkdownViewProjectEditorClass(
  view: MarkdownView,
  root: TFolder | null,
  roleEditorDisplay: "callouts" | "compact" = "callouts",
): void {
  const inProject = isFileInsideProject(view.file, root);
  if (inProject) view.contentEl.addClass("feuillets-project-editor");
  else view.contentEl.removeClass("feuillets-project-editor");

  if (inProject && roleEditorDisplay === "compact") {
    view.contentEl.addClass("feuillets-role-display-compact");
  } else {
    view.contentEl.removeClass("feuillets-role-display-compact");
  }
}

/** Capacité interne Obsidian, absente du contrat public typé. */
type MenuItemWithOptionalSubmenu = MenuItem & {
  setSubmenu?: () => Menu;
};

type ProjectNode = TFile | TFolder;

type MoveHistoryEntry =
  | { type: "reorder"; parentPath: string; order: string[] }
  | {
      type: "move";
      nodeName: string;
      srcParentPath: string;
      destFolderPath: string;
      srcOrder: string[];
      destOrder: string[];
    };

/** Contrat minimal du panneau droit Édition utilisé par les commandes
 * historiques pour ouvrir directement une sous-page sans dépendre de son
 * implémentation concrète. */
interface EditionSidebarPageView {
  openEditionPage(page: EditionPage): Promise<void>;
}

function isEditionSidebarPageView(view: unknown): view is EditionSidebarPageView {
  return (
    typeof view === "object" &&
    view !== null &&
    "openEditionPage" in view &&
    typeof (view as { openEditionPage?: unknown }).openEditionPage === "function"
  );
}

/** Vue générique manipulée par les méthodes de rendu global (renderAllViews,
 * renderStaleViews…) : elles s'appliquent à plusieurs classes de vues
 * différentes (Binder, Board, Notes…) via la même convention `render` /
 * `renderAllSubViews` / `_stale`, jamais déclarée sur la classe `View`
 * d'Obsidian elle-même. */
type StaleableView = View & {
  _stale?: boolean;
  render?: (force?: boolean) => void | Promise<void>;
  renderAllSubViews?: (force?: boolean) => void | Promise<void>;
  refreshData?: () => void | Promise<void>;
};

/** `getConfig`/`setConfig` : API interne non déclarée dans obsidian.d.ts,
 * voir commentaire de getVaultConfig/setVaultConfig plus bas. */
type VaultWithConfig = Vault & {
  getConfig?: (key: string) => unknown;
  setConfig?: (key: string, value: unknown) => void;
};

/** `pinned` : API interne non déclarée dans obsidian.d.ts (voir
 * getLeafForOpeningFile). */
type LeafWithPinned = WorkspaceLeaf & { pinned?: boolean };

/** `updateHeader` : API interne non déclarée dans obsidian.d.ts (voir
 * patchTabTitles / refreshTabHeaderFor / refreshAllTabHeaders). */
type LeafWithHeaderUpdate = WorkspaceLeaf & { updateHeader?: () => void };

type MarkdownDisplayTextMethod = (this: MarkdownView) => string;

function markdownDisplayTextMethod(): MarkdownDisplayTextMethod {
  const prototype: { getDisplayText: MarkdownDisplayTextMethod } = MarkdownView.prototype;
  return prototype.getDisplayText;
}

/** `setSize` : API interne non déclarée dans obsidian.d.ts (voir
 * safeSetSize/adjustSidebarWidth). */
type SplitWithSetSize = (WorkspaceSidedock | WorkspaceMobileDrawer) & {
  setSize?: (width: number) => void;
};

/** `.cm` : instance CodeMirror 6 brute, non déclarée dans l'API `Editor`
 * publique d'Obsidian (voir updateParagraphFocus). */
type EditorWithCM = Editor & {
  cm?: {
    dom?: HTMLElement;
    domAtPos?: (offset: number) => { node: Node } | null;
  };
};

export { migrateWritingColorSettings };

const settingsPersistenceByPlugin = new WeakMap<FeuilletsPlugin, SettingsPersistenceCoordinator>();
const unloadedPlugins = new WeakSet<FeuilletsPlugin>();
const renameMaintenanceByPlugin = new WeakMap<FeuilletsPlugin, RenameMaintenanceQueue>();
const renumberQueueByPlugin = new WeakMap<FeuilletsPlugin, Promise<void>>();
const vaultRenameSeqByPlugin = new WeakMap<FeuilletsPlugin, number>();

export type RenumberOutcome = {
  status: "ok" | "blocked" | "rolled-back" | "rollback-partial" | "settings-aborted" | "settings-error";
  changed: number;
  reason?: string;
};

const lastRenumberOutcomeByPlugin = new WeakMap<FeuilletsPlugin, RenumberOutcome>();
const backupCoordinatorByPlugin = new WeakMap<FeuilletsPlugin, ProjectBackupCoordinator>();

function getBackupCoordinator(plugin: FeuilletsPlugin): ProjectBackupCoordinator {
  let coordinator = backupCoordinatorByPlugin.get(plugin);
  if (!coordinator) {
    const dir = plugin.manifest?.dir;
    const stateFilePath = typeof dir === "string" && dir.trim()
      ? normalizePath(`${dir}/backup-state.json`)
      : null;
    coordinator = new ProjectBackupCoordinator({
      app: plugin.app,
      stateFilePath,
      createdByVersion: plugin.manifest?.version,
      onStateDegraded: () => {
        emitSettingsWarning(plugin, t("main.notice.backupStateDegraded"));
      },
    });
    backupCoordinatorByPlugin.set(plugin, coordinator);
  }
  return coordinator;
}

function markBackupDirtyIfActiveProject(plugin: FeuilletsPlugin, path: string): void {
  const root = typeof plugin.getProjectFolder === "function" ? plugin.getProjectFolder() : null;
  if (!root) return;
  getBackupCoordinator(plugin).markPathChangedIfRelevant(root, path);
}

export function getLastRenumberOutcome(plugin: FeuilletsPlugin): RenumberOutcome | null {
  return lastRenumberOutcomeByPlugin.get(plugin) ?? null;
}

function getRenameMaintenanceQueue(plugin: FeuilletsPlugin): RenameMaintenanceQueue {
  let queue = renameMaintenanceByPlugin.get(plugin);
  if (!queue) {
    queue = new RenameMaintenanceQueue();
    renameMaintenanceByPlugin.set(plugin, queue);
  }
  return queue;
}

function enqueueRenumber<T>(plugin: FeuilletsPlugin, task: () => Promise<T>): Promise<T> {
  const prev = renumberQueueByPlugin.get(plugin) ?? Promise.resolve();
  const run = prev.then(task, task);
  renumberQueueByPlugin.set(plugin, run.then(() => undefined, () => undefined));
  return run;
}

function emitSettingsWarning(plugin: FeuilletsPlugin, message: string): void {
  if (typeof plugin._notifySettingsWarning === "function") {
    plugin._notifySettingsWarning(message);
    return;
  }
  if (typeof Notice === "function") {
    new Notice(message, 10000);
  }
}

function applyExternalSettingsRefresh(plugin: FeuilletsPlugin, previousLanguage: string, nextLanguage: string): void {
  if (unloadedPlugins.has(plugin)) return;
  if (nextLanguage !== previousLanguage) {
    setLocale(detectLocale(plugin.settings as { language?: string }));
  }
  if (!plugin.app) return;
  runWithExternalSettingsRefresh(plugin, () => {
    plugin.applyIndentClass?.();
    plugin.applyLiveTypoClasses?.();
    plugin.applyLeanInterfaceClasses?.();
    plugin.applyWritingColors?.();
    plugin.formattingMarks?.refresh();
    plugin.carnetLifecycle?.refresh();
    plugin.refreshRibbonIcons?.();
    void plugin.updateStatusBar?.();
    plugin.renderAllViews?.(true);
    plugin.refreshJournalViews?.();
    if (plugin.app) notifyCrossReferenceEditors(plugin.app, CROSS_REFERENCE_DEBOUNCE_MS);
    refreshReferenceCitationSettings(plugin);
  });
}

function settingsConflictDir(plugin: FeuilletsPlugin): string | null {
  const dir = plugin.manifest?.dir;
  if (typeof dir !== "string" || !dir.trim()) return null;
  return normalizePath(`${dir}/conflicts`);
}

export type ConflictRecoveryResult =
  | { status: "recovered"; applied: number }
  | { status: "aborted"; applied: number; reason: SettingsSaveAbortReason };

export async function recoverConflictSnapshot(
  plugin: FeuilletsPlugin,
  snapshot: Readonly<SettingsConflictSnapshot>,
  side: "local" | "external" = "local",
): Promise<ConflictRecoveryResult> {
  const remaining: SettingsConflictEntry[] = [];
  let applied = 0;

  for (const entry of snapshot.conflicts) {
    if (entry.target.kind === "order") {
      const value = side === "local" ? entry.localValue : entry.externalValue;
      const parent = plugin.app?.vault?.getAbstractFileByPath(entry.target.parentPath);
      const savedOrder = isSettingsRecord(value) && Array.isArray(value.order)
        ? value.order.filter((name): name is string => typeof name === "string")
        : null;
      if (parent instanceof TFolder && savedOrder) {
        // Reuse writeOrder() directly (never applySiblingOrder / renumberTitles)
        // so YAML `order` frontmatter, settings.orders, and folderPositions stay aligned
        // without triggering any physical file or folder rename.
        const ordered = plugin.orderFromSnapshot(parent, savedOrder);
        await plugin.writeOrder(parent, ordered);
        const lastSave = getSettingsPersistence(plugin).getLastSaveResult();
        if (lastSave && lastSave.status === "aborted") {
          return { status: "aborted", applied, reason: lastSave.reason };
        }
        applied += 1;
        continue;
      }
      if (!(parent instanceof TFolder)) {
        continue;
      }
    }
    remaining.push(entry);
  }

  if (remaining.length > 0) {
    const previousSettings = cloneJsonValue(plugin.settings);
    const nonOrderCount = applyConflictSnapshotToSettings(
      plugin.settings,
      { ...snapshot, conflicts: remaining },
      side,
    );
    try {
      const saveResult = await getSettingsPersistence(plugin).saveSettingsWithStatus();
      if (saveResult.status === "aborted") {
        syncRecordInPlace(plugin.settings, previousSettings);
        return { status: "aborted", applied, reason: saveResult.reason };
      }
      applied += nonOrderCount;
    } catch (error) {
      syncRecordInPlace(plugin.settings, previousSettings);
      throw error;
    }
  }

  return { status: "recovered", applied };
}

function getSettingsPersistence(plugin: FeuilletsPlugin): SettingsPersistenceCoordinator {
  let coordinator = settingsPersistenceByPlugin.get(plugin);
  if (!coordinator) {
    coordinator = new SettingsPersistenceCoordinator({
      getSettings: () => plugin.settings,
      setSettingsRoot: (next) => { plugin.settings = next; },
      loadData: typeof plugin.loadData === "function" ? () => plugin.loadData() : undefined,
      saveData: (data) => plugin.saveData(data),
      trimStats: () => { plugin.trimStats(); },
      resolveLabels: () => (plugin.app ? workspaceLabels(plugin.app, plugin.settings, plugin.getProjectFolder()) : plugin.settings.labels),
      isUnloaded: () => unloadedPlugins.has(plugin),
      preserveConflictSnapshot: async (snapshot: SettingsConflictSnapshot) => {
        const adapter = plugin.app?.vault?.adapter;
        const conflictDir = settingsConflictDir(plugin);
        if (!adapter || !conflictDir || typeof adapter.write !== "function") return null;
        if (typeof adapter.mkdir === "function") {
          const alreadyExists = typeof adapter.exists === "function" ? await adapter.exists(conflictDir) : false;
          if (!alreadyExists) await adapter.mkdir(conflictDir);
        }
        const suffix = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().slice(0, 8)
          : Math.random().toString(36).slice(2, 10);
        const fileName = buildConflictSnapshotFilename(new Date(), suffix);
        const path = normalizePath(`${conflictDir}/${fileName}`);
        await adapter.write(path, JSON.stringify(snapshot, null, 2));
        return path;
      },
      onExternalReloadApplied: (previousLanguage, nextLanguage) => {
        applyExternalSettingsRefresh(plugin, previousLanguage, nextLanguage);
      },
      onPostSave: () => {
        if (plugin.app) notifyCrossReferenceEditors(plugin.app, CROSS_REFERENCE_DEBOUNCE_MS);
      },
      notifyConflictPreserved: (path, conflicts) => {
        console.warn("Feuillets: external settings conflict preserved", {
          path,
          units: conflicts.map((entry) => entry.unit),
        });
        emitSettingsWarning(plugin, t("main.notice.settingsSyncConflict", { path }));
      },
      notifyConflictAborted: (conflicts) => {
        console.error("Feuillets: external settings conflict save aborted", {
          units: conflicts.map((entry) => entry.unit),
        });
        emitSettingsWarning(plugin, t("main.notice.settingsSyncConflictAborted"));
      },
      notifyDiskProtected: () => {
        emitSettingsWarning(plugin, t("main.notice.settingsDiskProtected"));
      },
    });
    settingsPersistenceByPlugin.set(plugin, coordinator);
  }
  return coordinator;
}

/* CORRECTIF (désengorger main.ts) : la logique « annotations dans un
 * éditeur » — création/modification/suppression, menu contextuel unique
 * « Annotation… », rafraîchissement des surlignages, préférences de session
 * — vit désormais dans services/annotation-editor-controller.ts
 * (AnnotationEditorController). ANNOTATION_CONTEXT_LENGTH, les types
 * AnnotationChangeCallback/AnnotationContext et reanchorAnnotationPatch (qui
 * vivaient tous ici) y ont été déplacés avec elle — jamais dupliqués. */

const nativeReviewWorkingTitles = new Map<string, string>();
/** Titres d'onglet pour la colonne comparée d'une Comparison ouverte (voir
 * comparison-view.ts#setComparisonDisplayTitle) — jamais mélangés à
 * `nativeReviewWorkingTitles`, dont le cycle de vie (vidée puis repeuplée à
 * chaque rafraîchissement des sessions) effacerait ces entrées sans le
 * savoir. Posée à l'ouverture d'une comparaison, retirée à sa fermeture. */
const comparisonDisplayTitles = new Map<string, string>();

/** Canvas runtime natif (avec OU sans Advanced Canvas — §10) étendu des
 * membres JSON déjà utilisés ailleurs (`getData`/`setData`/`requestSave`,
 * voir integrations/advanced-canvas.ts) : les commandes Mindmap ci-dessous
 * en ont besoin en plus de la couche instances (`nodes`/`selection`) de
 * `MinimalRuntimeCanvas`. */
/** `MinimalRuntimeCanvas` (canvas-runtime.ts) couvre déjà `requestSave`,
 * `nodes`, `edges`, `selection`, `posFromEvt`, `handleSelectionDrag` — ce
 * type local n'ajoute QUE la couche JSON (`getData`/`setData`), délibérément
 * séparée de la couche instances dans canvas-runtime.ts (voir son en-tête). */
type MindmapRuntimeCanvas = MinimalRuntimeCanvas & { getData?: () => CanvasData; setData?: (data: CanvasData) => void };

/** Classe du petit contrôle repli/dépli (§3/§4 du correctif drag/collapse) —
 * un seul élément par node, jamais dupliqué : `ensureMindmapCollapseControl`
 * réutilise l'élément déjà présent s'il existe (repéré par cette classe)
 * plutôt que d'en créer un second à chaque refresh du lifecycle. */
const MINDMAP_COLLAPSE_CONTROL_CLASS = "feuillets-mindmap-collapse-control";

/** Borne stricte de la replanification de décoration Mindmap (~1 s à 60 fps) —
 * voir `scheduleMindmapDecorationRetry`. */
const MINDMAP_DECORATION_MAX_RETRIES = 60;

/** Pose/actualise le contrôle ⊕/⊖ sur `nodeEl` — idempotent : un refresh
 * répété retrouve le MÊME élément DOM et se contente d'actualiser son texte
 * et son gestionnaire de clic (`onclick =`, jamais `addEventListener`,
 * remplace donc toujours l'ancien sans jamais l'empiler). Le clic est
 * strictement local au contrôle (`stopPropagation`/`preventDefault`) : il
 * ne déclenche jamais la sélection, le drag ou l'édition du node lui-même,
 * qui restent entièrement disponibles sur le reste de la carte. */
function ensureMindmapCollapseControl(nodeEl: HTMLElement, collapsed: boolean, onToggle: () => void): void {
  let control = nodeEl.querySelector<HTMLElement>(`.${MINDMAP_COLLAPSE_CONTROL_CLASS}`);
  if (!control) {
    control = nodeEl.createDiv({ cls: MINDMAP_COLLAPSE_CONTROL_CLASS });
    control.setAttr("role", "button");
    control.setAttr("aria-label", t("mindmap.action.toggleCollapse"));
    control.setAttr("tabindex", "-1");
  }
  control.textContent = collapsed ? "⊕" : "⊖";
  control.toggleClass("is-collapsed", collapsed);
  control.onclick = (evt) => {
    evt.preventDefault();
    evt.stopPropagation();
    onToggle();
  };
  control.onpointerdown = (evt) => evt.stopPropagation();
}

/** Retire le contrôle repli/dépli — un node qui n'a plus d'enfant (dernier
 * enfant reparenté ailleurs, par exemple) ne doit plus en montrer un. */
function removeMindmapCollapseControl(nodeEl: HTMLElement): void {
  nodeEl.querySelector(`.${MINDMAP_COLLAPSE_CONTROL_CLASS}`)?.remove();
}

/** Classe de masquage repli/dépli — nodes ET edges (§3 du correctif
 * « collapse edges »), jamais une suppression : au dépliage, la même classe
 * est simplement retirée des mêmes éléments. */
const MINDMAP_HIDDEN_CLASS = "feuillets-mindmap-hidden";

/** Bascule `MINDMAP_HIDDEN_CLASS` sur TOUS les éléments DOM réels d'une edge
 * runtime (ligne, groupes, embouts, étiquette, tracé d'affichage/interaction
 * — voir `MinimalRuntimeEdge`, canvas-runtime.ts) — chaque membre est
 * optionnel et vérifié avant usage : une edge dont l'implémentation Canvas
 * n'expose pas tel élément voit simplement cet élément ignoré, jamais une
 * erreur. Seules les edges dont l'id est dans `hidden` sont concernées ;
 * une edge Canvas libre n'est jamais lue au-delà de son id. */
function applyMindmapEdgeVisibility(edge: MindmapRuntimeEdge, id: string, hidden: Set<string>): void {
  const shouldHide = hidden.has(id);
  const elements = [
    edge.lineGroupEl,
    edge.lineEndGroupEl,
    edge.fromLineEnd?.el,
    edge.toLineEnd?.el,
    edge.labelElement?.wrapperEl,
    edge.path?.display,
    edge.path?.interaction,
  ];
  for (const el of elements) el?.classList.toggle(MINDMAP_HIDDEN_CLASS, shouldHide);
}

class FeuilletsPlugin extends Plugin {
  rewriteHistory?: RewriteHistoryController;
  readonly formattingMarks = new FormattingMarksController(() => this.settings.showFormattingMarks === true);
  private formattingMarksSettingTab?: FeuilletsSettingTab;
  /**
   * Déclaré explicitement sur la sous-classe, comme le demande la doc
   * d'Obsidian (« Declare a concrete type on your subclass to type it »)
   * depuis qu'`Plugin.settings?: unknown` existe dans l'API (1.13.0).
   * Sans cette déclaration, l'ESLint officiel d'Obsidian résout chaque
   * `this.settings` vers ce membre marqué `@since 1.13.0` et signale ~140
   * fois « requires Obsidian v1.13.0 » — alors qu'affecter `this.settings`
   * est justement l'usage documenté et fonctionne depuis toujours (simple
   * propriété d'instance sur les versions antérieures).
   */
  settings!: FeuilletsSettings;
  carnetLifecycle?: CarnetLifecycle;
  nativeReviewEditorContext: { reviewId: string; location: NativeReviewStorageLocation; documentId?: string } | null = null;
  activeNativeReviewThreadPopover: NativeReviewThreadPopover | null = null;

  /** Portée d'export courante, mémorisée pour la SEULE durée de la session
   * (Binder, Aperçu et Édition la partagent via services/export-workflow.ts).
   * Volontairement absente de settings/data.json : perdue au redémarrage,
   * ce qui est normal — voir export-workflow.ts. */
  activeExportScope: CompileScope | null = null;

  /** Scope de travail partagé entre le Binder et le Board, limité à la
   * session courante et jamais persisté dans les réglages. */
  workspaceFolderPath?: string;

  moveStack?: MoveHistoryEntry[];
  _ribbonDefs?: Array<{ key: string; icon: string; labelKey: string; action: () => void; hideable?: boolean }>;
  _ribbonEls?: Record<string, HTMLElement>;

  /* ---- Analyse linguistique déléguée (voir src/api/text-analysis.ts) ----
     Feuillets n'embarque aucun moteur : un greffon compagnon enregistre un
     fournisseur via `plugin.api`, Feuillets se charge du texte, des offsets,
     de l'affichage et de la navigation. Sans compagnon, tout ceci reste
     inerte — aucune commande ne plante, le panneau explique simplement
     qu'il manque un module. */
  analysisRegistry = new TextAnalysisRegistry();
  citationRegistry = new CitationEngineRegistry();
  cslCitationHost: CslCitationHost | null = null;
  /** Surface publique lue par les greffons compagnons. Nommée `api` par
   *  convention Obsidian (`app.plugins.plugins["feuillets"].api`). */
  api: FeuilletsPublicApi & { editorialPacket: EditorialPacketApi } = {
    ...createPublicApi(this.analysisRegistry, this.citationRegistry),
    editorialPacket: {
      open: async (plan, options) => {
        const courrier = getCourrierApi(this.app);
        const outputs = preparePacketOutputs(this.app, this.settings, plan, options.letter, this.cslCitationHost,
          path => resolveCourrierPacketLetter(this.app, path, courrier), options.expected);
        new EditorialPacketPreview(this.app, plan.name, outputs, options).open();
      },
      readLetterSource: plan => readPacketLetter(this.app, this.settings, plan, path => resolveCourrierPacketLetter(this.app, path)),
    },
  };

  /** Dernière analyse effectuée, affichée par l'onglet Relecture. */
  analysisRun: AnalysisRun | null = null;
  analysisRunning = false;


  isLayoutReady?: boolean;
  concentrationActive?: boolean;
  _concTimer?: number;
  _dragInProgress?: boolean;
  _dragRetryCount?: number;
  statusEl?: HTMLElement;
  statusStatsEl?: HTMLElement;
  statusSelectionEl?: HTMLElement;
  statusPreviewEl?: HTMLElement;
  _statusTimer?: number;
  _paraEls?: HTMLElement[] | null;
  _concCounterEl?: HTMLElement | null;
  _savedLeft?: boolean;
  _savedRight?: boolean;
  _escHandler?: (e: KeyboardEvent) => void;
  _originalGetDisplayText?: ((this: MarkdownView) => string) | null;
  _patchedGetDisplayText?: ((this: MarkdownView) => string) | null;
  _refreshTimer?: number;
  /** Timer DÉDIÉ à l'actualisation debouncée des statistiques quotidiennes
   *  du Journal (voir scheduleJournalStatsUpdate) — indépendant de
   *  _refreshTimer (Board/Binder) et jamais recalculé sur editor-change. */
  _journalStatsTimer?: number;
  /** File « single flight » des statistiques du Journal — Promise du
   *  passage en cours (`null`/absent = aucun passage en cours), voir
   *  updateJournalStatsForActiveProject/runJournalStatsPasses. */
  _journalStatsRun?: Promise<void> | null;
  /** Un passage supplémentaire est nécessaire dès la fin du passage en
   *  cours — plusieurs demandes rapprochées se regroupent en une seule
   *  relance (jamais une file, un simple booléen). */
  _journalStatsRerunNeeded?: boolean;
  /** Déchargement du plugin (stopJournalStatsForUnload) : plus aucun
   *  nouveau passage, et tout calcul déjà en cours ignore son résultat sans
   *  écrire ni rafraîchir l'interface. */
  _journalStatsUnloaded?: boolean;
  _lastMarkdownLeaf?: WorkspaceLeaf;
  _lastCitedSourceByFile?: Map<string, string>;
  _pendingParagraphBreak?: { editor: Editor; cursor: { line: number; ch: number } };
  _wcCache?: Map<
    string,
    { mtime: number; wc: number; chars: number; charsNoSpaces: number; sentences: number; paragraphs: number }
  >;
  _searchReplaceBar?: SearchReplaceBar;
  private globalSearchReplace?: GlobalSearchReplace;
  _lastBackupAt?: number;
  _isSyncingPanels?: boolean;
  _lastFeuilletsActive?: boolean;
  _notifySettingsWarning?: (message: string) => void;
  _activeCitekeyViews = new WeakSet<CitekeyEditorView>();
  _editorCursorListeners = new Set<EditorCursorListener>();

  registerEditorCursorListener(listener: EditorCursorListener): () => void {
    this._editorCursorListeners.add(listener);
    return () => this._editorCursorListeners.delete(listener);
  }

  notifyEditorCursorChanged(change: EditorCursorChange): void {
    if (change.selectionSet !== false) {
      this.updateSelectionStatusBar();
      for (const listener of this._editorCursorListeners) listener(change);
    }
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PREVIEW)) {
      if (leaf.isDeferred) continue;
      if (leaf.view instanceof PreviewView) leaf.view.onEditorCursorChanged(change);
    }
  }

  /* Attachées dynamiquement par initScenesEditor (scenes-editor.js), pas
     déclarées ici en tant que méthodes de classe — voir scenes-editor.ts,
     ScenesEditorPlugin (surface exacte requise, réutilisée par accès indexé
     pour rester synchronisée avec ce module sans dupliquer les signatures). */
  declare isSceneFile: ScenesEditorPlugin["isSceneFile"];
  declare openSceneMenu: ScenesEditorPlugin["openSceneMenu"];
  declare splitActiveScene: ScenesEditorPlugin["splitActiveScene"];
  declare duplicateActiveScene: ScenesEditorPlugin["duplicateActiveScene"];
  declare moveActiveScene: ScenesEditorPlugin["moveActiveScene"];
  declare getActiveFile: ScenesEditorPlugin["getActiveFile"];
  declare splitSceneFile: ScenesEditorPlugin["splitSceneFile"];
  declare duplicateSceneFile: ScenesEditorPlugin["duplicateSceneFile"];
  declare moveSceneFile: ScenesEditorPlugin["moveSceneFile"];
  declare duplicateManyScenes: ScenesEditorPlugin["duplicateManyScenes"];
  declare openMoveManyModal: ScenesEditorPlugin["openMoveManyModal"];
  declare getDefaultRule: ScenesEditorPlugin["getDefaultRule"];
  declare applyRule: ScenesEditorPlugin["applyRule"];
  declare buildMergeYaml: ScenesEditorPlugin["buildMergeYaml"];
  declare buildMergePlan: ScenesEditorPlugin["buildMergePlan"];
  declare openMergeModal: ScenesEditorPlugin["openMergeModal"];
  declare openYamlOptions: ScenesEditorPlugin["openYamlOptions"];
  declare openMergeSelectModal: ScenesEditorPlugin["openMergeSelectModal"];
  declare applyPreset: ScenesEditorPlugin["applyPreset"];
  declare mergeManyScenes: ScenesEditorPlugin["mergeManyScenes"];

  /** CORRECTIF (désengorger main.ts) : propriétaire réel de la logique
   * « annotations dans un éditeur » — voir services/annotation-editor-controller.ts.
   * Getter privé à instanciation PARESSEUSE (une seule instance, jamais un
   * singleton module-level) plutôt qu'une construction explicite dans
   * `onload()` : de nombreux tests exercent `FeuilletsPlugin` via
   * `Object.create(FeuilletsPlugin.prototype)` (le stub Obsidian de test
   * n'exporte pas `Plugin`, une instanciation réelle échouerait), qui
   * court-circuite le constructeur/`onload()` — la paresse garantit que
   * `this.app`/`this.settings` (déjà posés par ces harnais avant tout appel)
   * sont bien disponibles au moment de la construction, sans rien exiger de
   * plus des tests existants. */
  /** Volontairement PUBLIC (comme `annotationMenuStyle`/`_binderMultiSelect`
   * ci-dessus) : un membre `private` sur cette classe n'est pas préservé
   * correctement par les types `Omit<FeuilletsPlugin, …>` des contrats de
   * vue (notes-view.ts/docx-review-view.ts), qui rendent alors `plugin`
   * incompatible avec `FeuilletsPlugin` (TS2416 — « Property … is missing »)
   * dès qu'un membre `private` y est ajouté. */
  _annotationEditor?: AnnotationEditorController;
  getAnnotationEditor(): AnnotationEditorController {
    if (!this._annotationEditor) {
      this._annotationEditor = new AnnotationEditorController({
        app: this.app,
        getSettings: () => this.settings,
        getActiveEditor: () => this.activeEditorAnywhere(),
        getActiveFile: () => this.app.workspace.getActiveFile(),
      });
    }
    return this._annotationEditor;
  }

  /** Préférence de session NON persistée du menu contextuel « Annotation… »
   *  — propriétée réellement par `AnnotationEditorController`, exposée ici
   *  en accesseurs pour compatibilité (contrats de vue en Omit
   *  notes-view/docx-review-view, tests ciblés qui les affectent
   *  directement sur le plugin — voir annotation-context-menu-dedup.test.js). */
  get annotationMenuStyle(): AnnotationStyle {
    return this.getAnnotationEditor().annotationMenuStyle;
  }
  set annotationMenuStyle(value: AnnotationStyle) {
    this.getAnnotationEditor().annotationMenuStyle = value;
  }
  get annotationMenuColor(): AnnotationColor {
    return this.getAnnotationEditor().annotationMenuColor;
  }
  set annotationMenuColor(value: AnnotationColor) {
    this.getAnnotationEditor().annotationMenuColor = value;
  }

  /* Attachés dynamiquement par base-feuillets-view.ts (Binder, sélection
     multiple, glisser-déposer, recherche). openTagsModal : requis par
     BoardViewPlugin (board-view.ts) mais n'existe nulle part dans le code
     actuel — bouton mort au clic déjà présent avant cette migration, non
     corrigé ici (voir commentaire dans board-view.ts). */
  _binderMultiSelect?: Set<string>;
  _binderMultiSelectAnchor?: { parentPath: string; index: number };
  _researchDragPath?: string | null;
  /** Drag state for Research space/folder REORDERING (Monter/Descendre's
   *  drag-and-drop counterpart) — deliberately separate from
   *  `_researchDragPath` (the existing internal file/folder MOVE mechanism)
   *  so a reorder drag is never misread as a move, and vice versa. See
   *  services/research-order.ts. */
  _researchOrderDrag?: { parentKey: string; key: string } | null;
  dragState?: {
    parentPath: string;
    multi?: boolean;
    items?: { path: string; index: number }[];
    index?: number;
    path?: string | null;
  } | null;
  declare openTagsModal: (file: TFile) => void;

  /** Service interne : public pour rester compatible avec les contrats de
   * plugin partiels utilisés par NotesView et DocxReviewView. */
  projectDraftAutoRenamer: ProjectDraftAutoRenamer | null = null;

  async onload() {
    enablePdfExports(this.app);
    await this.loadSettings();
    setLocale(detectLocale(this.settings as { language?: string }));
    this.initializeProjectDraftAutoRenamer();

    this.registerViews();
    this.registerHoverLinkSource("feuillets", { display: "Feuillets", defaultMod: false });
    this.registerRibbonIcons();
    this.registerCoreCommands();
    this.rewriteHistory = new RewriteHistoryController(this);
    this.rewriteHistory.install();
    this.registerLastEditorTracking();
    this.registerProjectEditorScope();

    /* `this.settings` (FeuilletsSettings, volontairement partiel — voir
       types.d.ts) est réellement un sur-ensemble de DefaultSettings à
       l'exécution (loadSettings() fait Object.assign({}, DEFAULT_SETTINGS,
       data)), mais élargir le TYPE de la classe casserait la covariance de
       `declare plugin` des vues qui déclarent un contrat plus étroit
       (NotesView, DocxReviewView…) — d'où ces casts locaux plutôt qu'un
       élargissement global. */
    this.formattingMarksSettingTab = new FeuilletsSettingTab(this.app, this as unknown as ConstructorParameters<typeof FeuilletsSettingTab>[1]);
    this.addSettingTab(this.formattingMarksSettingTab);

    this.applyIndentClass();
    this.applyLeanInterfaceClasses();
    this.applyWritingColors();
    this.registerEvent(this.app.workspace.on("css-change", () => this.applyWritingColors()));

    this.registerAutoOpenPanels();
    this.registerConcentrationTracking();
    this.registerDragSafetyNet();
    this.registerLiveTypography();
    this.registerEditorExtension(this.formattingMarks.extension({
      eligible: (state) => {
        const info = state.field(editorInfoField, false) as { file?: TFile | null } | undefined;
        return info?.file?.extension === "md" && isFileInsideKnownProject(this.app, this.settings, info.file);
      },
    }));
    this.registerEditorExtension(createLiveTypographyExtension(
      () => this.settings,
      (state) => {
        const info = state.field(editorInfoField, false) as { file?: TFile | null } | undefined;
        return isEligibleTypographyTarget(this.getProjectFolder(), info?.file)
          ? { from: 0, to: state.doc.length }
          : null;
      },
    ));
    this.registerStatusBar();
    this.registerTextEditingCommands();
    this.registerFootnoteContextMenu();
    this.registerLayoutDirectiveContextMenu();
    this.registerDocumentLayoutPageBreakSync();
    this.registerAnnotationCommands();
    this.registerCrossReferenceCommand();
    this.registerAnnotationContextMenu();
    this.registerExternalPdfLinkContextMenus();
    this.registerParagraphReorderCommand();
    this.registerParagraphReorderContextMenu();
    this.registerFormattingMarksContextMenu();
    this.registerAnnotationHighlightSync();
    this.registerNativeReviewHighlightSync();
    this.registerNativeReviewContextMenu();
    this.registerPastedImageHandling();
    this.registerImageCaptionContextMenu();
    this.registerVaultEvents();
    this.carnetLifecycle = createCarnetLifecycle(
      this.app,
      (file) => this.isFeuilletsCarnetFile(file),
      (file) => this.resolveCarnetTitleForFile(file),
      (view, options) => {
        this.decorateMindmapCanvasView(view, options);
        this.decoratePlanCanvasView(view, options);
        this.removeRelationsCanvasToolbar(view);
      },
      () => ({ showFloatingToolbar: this.settings.carnetShowFloatingToolbar, font: this.settings.carnetFontFamily, defaultStyles: this.settings.carnetDefaultStyles })
    );
    this.carnetLifecycle.refresh();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS)) {
      const view = leaf.view as SidebarFeuilletsView;
      if (view.activeTab === "carnets") void view.refreshData();
    }
    registerCarnetNoteStyleMenu(this, (file) => this.isFeuilletsCarnetFile(file), () => this.carnetLifecycle?.refresh());
    registerCarnetEdgeStyleMenu(this, (file) => this.isFeuilletsCarnetFile(file));
    registerCarnetArrangementMenu(this, (file) => this.isFeuilletsCarnetFile(file));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.carnetLifecycle?.refresh()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => { this.carnetLifecycle?.context.activate(leaf?.view); this.carnetLifecycle?.refresh(); }));
    this.registerMindmapCommands();
    this.registerPlanCommands();
    this.patchTabTitles();
    this.registerSwipeGestures();
    this.registerAutoBackup();
    this.registerSheetDateRefresh();
    this.registerEditorExtension(searchHighlightField);
    this.registerEvent(this.app.workspace.on("editor-change", () => {
      if (this._searchReplaceBar?.containerEl) this._searchReplaceBar.scheduleSearch(false);
    }));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this._searchReplaceBar?.handleActiveViewChange()));
    this.registerEvent(this.app.workspace.on("file-open", () => this._searchReplaceBar?.handleActiveViewChange()));
    this.registerEditorExtension(createCrossReferenceExtension(this.app, () => this.settings, (file) => this.readCrossReferenceContent(file),
      undefined, () => this.getWorkspaceFolder()));
    this.registerEditorExtension(createGrammarCheckerExtension(this));
    this.registerEditorExtension([
      annotationHighlightField,
      annotationDoubleClickExtension((id, target) => void this.openAnnotationEditor(id, undefined, target)),
    ]);
    this.registerEditorExtension([nativeReviewThreadHighlightField, nativeReviewThreadDoubleClickExtension((id, target) => void this.openNativeReviewThread(id, target))]);
    this.registerEditorExtension([comparisonDecorationField, comparisonReadOnlyField, comparisonClickExtension()]);
    this.registerEditorExtension(emptyLinesPlugin);
    this.registerEditorExtension(documentLayoutPageBreakPlugin);
    const initialLayoutFile = this.app.workspace.getActiveFile();
    if (initialLayoutFile) void this.refreshDocumentLayoutPageBreaks(initialLayoutFile);
    this.registerEditorExtension(paragraphIndentPlugin);
    this.registerEditorExtension(createParagraphReorderExtension());
    this.registerEditorExtension(
      createCitekeyTriggerExtension((view, range, triggerType) => {
        const target = this.getReferenceCitationTarget();
        const file = target && (target.editor as CitationInsertionEditor & { cm?: CitekeyEditorView }).cm === view ? target.file : null;
        if (!file) return;
        void this.openCitekeyPicker(view, range, file, undefined, triggerType);
      })
    );
    this.cslCitationHost = new CslCitationHost({
      app: this.app,
      getSettings: () => this.settings,
      citationRegistry: this.citationRegistry,
    });
    const pandocCitationExtension = createPandocCitationLivePreviewExtension(
      () => this.settings,
      () => this.cslCitationHost
    );
    this.registerEditorExtension(
      typeof PrecTyped?.highest === "function"
        ? PrecTyped.highest(pandocCitationExtension)
        : pandocCitationExtension
    );
    this.registerEditorExtension(createEditorImageCaptionExtension(() => this.settings));
    this.registerEditorExtension([editorCorrespondenceExtension,
      createEditorCursorTrackingExtension((change) => this.notifyEditorCursorChanged(change)),
    ]);
    registerPandocCitationReadingMode(this);
    const notifyPreviewFileChange = (file: TAbstractFile, oldPath?: string, created = false) => {
      if (!(file instanceof TFile) && !(file instanceof TFolder)) return;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PREVIEW)) {
        if (leaf.isDeferred || !(leaf.view instanceof PreviewView)) continue;
        if (!created) leaf.view.onPreviewResourceChanged(oldPath ?? file.path, file instanceof TFolder);
        if (file instanceof TFolder || file.extension === "md" || oldPath?.endsWith(".md")) {
          leaf.view.onCrossReferenceFileChanged(file, oldPath);
        }
      }
    };
    this.registerEvent(this.app.vault.on("modify", (file) => {
      notifyPreviewFileChange(file);
      if (!(file instanceof TFile)) return;
      const ext = file.extension.toLowerCase();
      if (ext === "bib" || ext === "csl") notifyCrossReferenceEditors(this.app);
      if (ext === "bib") {
        notifyPandocCitationBibliographyChanged(file);
        this.cslCitationHost?.invalidateResource(file.path);
        refreshPandocCitationReadingModeViews(this, file);
      } else if (ext === "csl") {
        this.cslCitationHost?.invalidateResource(file.path);
        refreshPandocCitationReadingModeViews(this, file);
      }
    }));
    this.registerEvent(this.app.vault.on("create", (file) => {
      if (file instanceof TFile && file.extension === "md") notifyPreviewFileChange(file, undefined, true);
      if (!(file instanceof TFile)) return;
      const ext = file.extension.toLowerCase();
      if (ext === "bib" || ext === "csl") {
        this.refreshCitationRendering();
      }
    }));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      notifyPreviewFileChange(file, file.path);
      if (!(file instanceof TFile)) return;
      const ext = file.extension.toLowerCase();
      if (ext === "bib" || ext === "csl") {
        this.refreshCitationRendering();
      }
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      notifyPreviewFileChange(file, oldPath);
      if (!(file instanceof TFile)) return;
      const ext = file.extension.toLowerCase();
      const oldExt = oldPath.split(".").pop()?.toLowerCase();
      if (ext === "bib" || ext === "csl" || oldExt === "bib" || oldExt === "csl") {
        this.refreshCitationRendering();
      }
    }));
    this.registerMarkdownCodeBlockProcessor("genealogy", (source, el) => {
      renderGenealogyMarkdown(source, el);
    });

    this.registerMarkdownPostProcessor((element) => {
      const paragraphs = element.matches("p")
        ? [element]
        : Array.from(element.querySelectorAll<HTMLParagraphElement>("p"));

      for (const p of paragraphs) {
        if (p.children.length === 1 && p.firstElementChild?.tagName === "BR" && p.textContent?.trim() === "") {
          p.classList.add("feuillets-empty-paragraph");
        }
      }
    });

    /* Un compagnon peut s'enregistrer/se retirer à tout moment (installation,
       rechargement du greffon) : le panneau ouvert doit suivre. `register()`
       coupe l'abonnement au déchargement de Feuillets — pas de référence
       retenue vers une vue morte. */
    this.register(this.analysisRegistry.onChange(() => {
      this.refreshAnalysisPanel();
      this.refreshGrammarChecks();
    }));

    /* Intégration Advanced Canvas : purement optionnelle, sans effet si le
       plugin compagnon n'est pas installé (voir integrations/advanced-
       canvas.ts — l'événement personnalisé qu'elle écoute n'est alors
       simplement jamais émis). */
    registerAdvancedCanvasIntegration(this);

    initScenesEditor(this as unknown as ScenesEditorPlugin);
  }

  registerViews() {
    this.registerView(VIEW_SIDEBAR, (leaf) => new FeuilletsView(leaf, this));
    this.registerView(VIEW_BOARD, (leaf) => new BoardView(leaf, this));
    this.registerView(VIEW_NOTES, (leaf) => new NotesView(leaf, this));
    this.registerView(VIEW_PROPERTIES, (leaf) => new PropertiesView(leaf, this));
    this.registerView(VIEW_RESEARCH, (leaf) => new ResearchView(leaf, this));
    this.registerView(VIEW_JOURNAL, (leaf) => new JournalView(leaf, this));
    this.registerView(VIEW_PROJECT, (leaf) => new ProjectView(leaf, this));
    this.registerView(VIEW_DOCX_REVIEW, (leaf) => new DocxReviewView(leaf, this));
    this.registerView(VIEW_SIDEBAR_FEUILLETS, (leaf) => new SidebarFeuilletsView(leaf, this));
    this.registerView(VIEW_PREVIEW, (leaf) => new PreviewView(leaf, this));
    // LOT 1 — cœur technique uniquement : pas encore d'entrée Binder/commande
    // pour ouvrir cette vue (voir views/scrivenings-view.ts).
    this.registerView(VIEW_SCRIVENINGS, (leaf) => new ScriveningsView(leaf, this));
    this.registerView(VIEW_PRESENTATION_PREVIEW, (leaf) => new PresentationPreviewView(leaf, this));
    this.registerView(VIEW_EXTERNAL_PDF, (leaf) => new ExternalPdfView(leaf));
    this.registerView(VIEW_HISTORY_COMPARISON, (leaf) => new HistoryComparisonView(leaf));
    this.app.workspace.onLayoutReady(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_HISTORY_COMPARISON)) {
        if (leaf.view instanceof HistoryComparisonView && !leaf.view.statePath) leaf.detach();
      }
    });
  }

  registerRibbonIcons() {
    this._ribbonDefs = [
      { key: "sidebar", icon: "files", labelKey: "main.ribbon.binder", action: () => { void this.activateSidebar(); } },
      { key: "board", icon: "layout-grid", labelKey: "main.ribbon.board", action: () => { void this.activateBoard(); } },
      { key: "concentration", icon: "focus", labelKey: "settings.section.focusMode", action: () => this.toggleConcentration() },
    ];
    this._ribbonEls = {};
    this.refreshRibbonIcons();
  }

  refreshRibbonIcons() {
    const hidden = new Set(this.settings.hiddenPanels || []);
    for (const def of this._ribbonDefs!) {
      const shouldShow = !def.hideable || !hidden.has(def.key);
      const existing = this._ribbonEls![def.key];
      if (shouldShow && !existing) {
        this._ribbonEls![def.key] = this.addRibbonIcon(def.icon, t(def.labelKey), def.action);
      } else if (!shouldShow && existing) {
        existing.remove();
        delete this._ribbonEls![def.key];
      } else if (shouldShow && existing) {
        // Langue changée entre-temps : la tooltip existante doit suivre.
        setTooltip(existing, t(def.labelKey));
      }
    }
  }

  isPanelHidden(key: string): boolean {
    return (this.settings.hiddenPanels || []).includes(key);
  }

  async hidePanel(key: string): Promise<void> {
    const set = new Set(this.settings.hiddenPanels || []);
    set.add(key);
    this.settings.hiddenPanels = [...set];
    await this.saveSettings();
    this.refreshRibbonIcons();
    const def = HIDEABLE_PANELS.find((p) => p.key === key);
    if (def) {
      this.app.workspace.getLeavesOfType(def.view).forEach((l) => l.detach());
    }
  }

  registerCoreCommands() {
    this.addCommand({
      id: "toggle-formatting-marks",
      name: t("commands.toggleFormattingMarks"),
      callback: async () => {
        await this.setShowFormattingMarks(!this.settings.showFormattingMarks);
        this.formattingMarksSettingTab?.update();
      },
    });
    /* Les commandes Présentation partagent la MÊME résolution de contexte
       (src/utils/presentation-command-context.ts) : jamais de logique de
       résolution dupliquée entre elles. Cela évite en particulier que la
       commande disparaisse de Cmd+P simplement parce que le focus est passé
       dans un panneau Feuillets ou une autre vue non-Markdown — voir
       resolvePresentationMarkdownContext, qui retombe sur
       workspace.getActiveFile() quand aucune MarkdownView n'est active.

       La projection n'a PAS de commande propre : elle se lance depuis
       l'aperçu (bouton « Lancer la présentation », voir
       views/presentation-preview-view.ts). Deux commandes « Présentation… »
       ouvrant deux onglets quasi identiques faisaient doublon ; l'aperçu est
       le point d'entrée unique, la projection ce qu'on lance depuis lui. */
    /* Aperçu présentation lié — côte à côte avec l'éditeur Markdown actif
       (voir views/presentation-preview-view.ts). Obtient une vraie leaf
       Markdown publique via ensurePresentationMarkdownLeaf (ouvre un nouvel
       onglet si le fichier actif n'a aucune leaf Markdown déjà ouverte). */
    this.addCommand({
      id: "present-current-file-preview",
      name: t("presentation.preview.command"),
      checkCallback: (checking) => {
        const context = resolvePresentationMarkdownContext(this.app);
        if (!context) return false;
        if (!checking) {
          void (async () => {
            const workLeaf = await ensurePresentationMarkdownLeaf(this.app, context);
            await openPresentationPreview(this.app, workLeaf, context.file);
          })();
        }
        return true;
      },
    });
    this.addCommand({
      id: "presentation-export-pdf",
      name: t("presentation.export.pdf.command"),
      checkCallback: (checking) => {
        const context = resolvePresentationMarkdownContext(this.app);
        if (!context) return false;
        if (!checking) {
          new PresentationPdfExportModal(this.app, (choice) => {
            if (choice.kind === "presentation") void exportPresentationPdf({ app: this.app, component: this, file: context.file, settings: this.settings, pageFormat: choice.pageFormat });
            else if (choice.kind === "handout") void exportPresentationHandoutPdf({ app: this.app, component: this, file: context.file, settings: this.settings, slidesPerPage: choice.slidesPerPage });
            else void exportPresentationPlanPdf({ app: this.app, component: this, file: context.file, settings: this.settings, scope: choice.scope });
          }).open();
        }
        return true;
      },
    });
    /* « Ouvrir avec aperçu » : le feuillet à gauche, l'aperçu de la scène
       à droite. Réutilise une PreviewView déjà ouverte plutôt que d'en
       empiler une seconde, et ne force aucune largeur — l'utilisatrice
       reste libre de déplacer les feuilles ensuite. */
    this.addCommand({
      id: "open-with-preview",
      name: t("main.cmd.openWithPreview"),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!(file instanceof TFile) || file.extension !== "md") return false;
        const root = this.getProjectFolder();
        if (root && manuscriptPathIsProtected(root, file.path) && !resolveEditorialDocument(this.app, this.settings, file.path)) return false;
        if (!checking) void openWithPreview(this.app, this, file);
        return true;
      },
    });
    this.addCommand({
      id: "open-binder",
      name: t("main.cmd.openBinder"),
      callback: () => this.activateSidebar(),
    });
    this.addCommand({
      id: "create-quick-draft",
      name: t("main.cmd.createQuickDraft"),
      checkCallback: (checking) => {
        if (!this.getProjectFolder()) return false;
        if (!checking) void this.createQuickDraft();
        return true;
      },
    });
    this.addCommand({
      id: "open-board",
      name: t("main.cmd.openBoard"),
      callback: () => this.activateBoard(),
    });
    this.addCommand({
      id: "open-progression",
      name: t("main.cmd.openStatsPanel"),
      callback: () => { void this.activateJournal(); },
    });
    this.addCommand({
      id: "open-journal",
      name: t("main.cmd.openJournal"),
      callback: () => { void this.activateJournal(); },
    });
    this.addCommand({
      id: "retry-rewrite-history",
      name: t("rewriteHistory.retry"),
      callback: () => { void this.rewriteHistory?.retry(); },
    });
    this.addCommand({
      id: "open-project",
      name: t("main.cmd.openProjectPanel"),
      callback: () => { void this.activateEditionPage("home"); },
    });
    this.addCommand({
      id: "open-export",
      name: t("main.cmd.openCompileExportPanel"),
      /* La barre Portée / Format / Exporter est globale dans l'onglet
         Édition du panneau droit : ouvrir son accueil suffit, sans toucher
         au Board ni créer de Preview. */
      callback: () => { void this.activateEditionPage("home"); },
    });
    /* Intégration Courrier (Lot 14B) : n'apparaît utilisable que si un
       projet d'écriture est ouvert (même garde que les autres commandes
       de cette section) — Courrier lui-même reste facultatif, absent ou
       désactivé donne juste une notice claire (voir prepareSubmission). */
    this.addCommand({
      id: "prepare-submission",
      name: t("main.cmd.prepareSubmission"),
      checkCallback: (checking) => {
        const root = getProjectFolder(this.app, this.settings);
        if (!root) return false;
        if (!checking) void prepareSubmission(this);
        return true;
      },
    });
    this.addCommand({
      id: "open-properties",
      name: t("main.cmd.projectProperties"),
      // Panneau retiré (fusionné dans l'onglet Notes) — ouvre directement
      // la fenêtre flottante, comme les icônes de la section "Propriétés
      // du fichier" (voir notes-view.js).
      callback: () => new ProjectPropertiesModal(this.app, this).open(),
    });
    this.addCommand({
      id: "open-project-tags",
      name: t("main.cmd.projectTags"),
      callback: () => new ProjectTagsModal(this.app, this).open(),
    });
    /* Commandes génériques d'analyse linguistique : toujours présentes, même
       sans module compagnon installé (elles le disent alors, sans échouer).
       C'est Feuillets qui les porte, pour que le compagnon n'ait pas à
       redéclarer les mêmes entrées dans la palette. */
    this.addCommand({
      id: "analyze-active-file",
      name: t("main.cmd.analyzeActiveFile"),
      callback: () => { void this.analyzeActiveFile(); },
    });
    this.addCommand({
      id: "analyze-selection",
      name: t("main.cmd.analyzeSelection"),
      callback: () => { void this.analyzeSelection(); },
    });
    this.addCommand({
      id: "open-analysis-results",
      name: t("main.cmd.openAnalysisResults"),
      callback: () => { void this.activateSidebarView("relecture"); },
    });
    this.addCommand({
      id: "compile-manuscript",
      name: t("main.cmd.compileManuscript"),
      callback: () => this.compile(),
    });
    this.addCommand({
      id: "compile-journal",
      name: t("main.cmd.compileJournal"),
      callback: () => this.compileJournal(),
    });
    this.addCommand({
      id: "export-docx",
      name: t("main.cmd.exportDocx"),
      callback: () => this.exportFile("docx"),
    });
    this.addCommand({
      id: "export-epub",
      name: t("main.cmd.exportEpub"),
      callback: () => this.exportFile("epub"),
    });
    this.addCommand({
      id: "export-pdf",
      name: t("main.cmd.exportPdf"),
      callback: () => this.exportFile("pdf"),
    });
    this.addCommand({
      id: "import-outline",
      name: t("main.cmd.importOutline"),
      callback: () => new ImportOutlineModal(this.app, this).open(),
    });
    this.addCommand({
      id: "undo-move",
      name: t("main.cmd.undoMove"),
      callback: async () => {
        if (!this.moveStack || this.moveStack.length === 0) {
          new Notice(t("main.notice.nothingToUndo"));
          return;
        }
        const snap = this.moveStack.pop();
        if (!snap) return;

        if (snap.type === "move") {
          const srcParent = this.app.vault.getAbstractFileByPath(snap.srcParentPath);
          const destFolder = this.app.vault.getAbstractFileByPath(snap.destFolderPath);
          const node = this.app.vault.getAbstractFileByPath(normalizePath(`${snap.destFolderPath}/${snap.nodeName}`));
          if (!(srcParent instanceof TFolder) || !(destFolder instanceof TFolder) || !node) {
            new Notice(t("main.notice.undoImpossibleChanged"));
            return;
          }
          const backPath = normalizePath(`${snap.srcParentPath}/${snap.nodeName}`);
          if (this.app.vault.getAbstractFileByPath(backPath)) {
            new Notice(t("main.notice.undoImpossibleNameTaken"));
            return;
          }
          await this.app.fileManager.renameFile(node, backPath);
          await this.writeOrder(srcParent, this.orderFromSnapshot(srcParent, snap.srcOrder));
          await this.writeOrder(destFolder, this.orderFromSnapshot(destFolder, snap.destOrder));
          /* LOT 5B — confinement à l'ouvrage : la renumérotation ne part
             jamais de la racine globale mais de la racine éditoriale de
             `destFolder`, et son déclenchement (`autoRename`) comme son
             préfixe/mode suivent la composition de CETTE racine — jamais
             une renumérotation qui déborderait sur un ouvrage voisin. */
          {
            const editorialRoot = this.editorialRootFor(destFolder);
            const globalRoot = this.getProjectFolder();
            const autoRename = globalRoot && editorialRoot
              ? effectiveComposition(this.settings, globalRoot, editorialRoot).autoRename
              : this.settings.autoRename;
            if (autoRename && editorialRoot) await this.renumberTitles(editorialRoot);
          }
          this.renderAllViews(true);
          new Notice(t("main.notice.crossFolderMoveUndone"));
          return;
        }

        const parent = this.app.vault.getAbstractFileByPath(snap.parentPath);
        if (!(parent instanceof TFolder)) {
          new Notice(t("main.notice.moveFolderGone"));
          return;
        }
        await this.applySiblingOrder(parent, this.orderFromSnapshot(parent, snap.order), false);
        this.renderAllViews(true);
        new Notice(t("main.notice.reorderUndone"));
      },
    });
    this.addCommand({
      id: "toggle-concentration",
      name: t("main.cmd.toggleConcentration"),
      callback: () => this.toggleConcentration(),
    });
    this.addCommand({
      id: "create-project",
      name: t("main.cmd.createProject"),
      callback: () => new NewProjectModal(this.app, this).open(),
    });
    this.addCommand({
      id: "create-demo-project",
      name: t("main.cmd.createDemoProject"),
      callback: () => this.createDemoProject(),
    });
    this.addCommand({
      id: "import-scrivener",
      name: t("main.cmd.importScrivener"),
      callback: () => {
        if (Platform.isMobile) {
          new Notice(t("main.notice.scrivenerDesktopOnly"));
          return;
        }
        new ScrivenerImportModal(this.app, this).open();
      },
    });
    this.addCommand({
      id: "open-docx-review",
      name: t("main.cmd.openDocxReview"),
      callback: () => {
        /* §12A du dernier lot UX avant 2.5 : activateDocxReview() ouvre
           désormais l'onglet "relecture" du panneau latéral unifié (voir
           sidebar-feuillets-view.ts, activeTabFor()) — la clé masquée
           vérifiée ici doit donc être la MÊME que celle qui masque cet
           onglet (settings.hiddenPanels, filtré dans SidebarFeuilletsView),
           pas l'ancienne clé "docxReview" (VIEW_DOCX_REVIEW autonome,
           devenue obsolète dans ce chemin depuis la fusion dans le panneau
           latéral). */
        if (this.isPanelHidden("relecture")) {
          new Notice(t("main.notice.reviewPanelHidden"));
          return;
        }
        void this.activateDocxReview();
      },
    });
    this.addCommand({
      id: "generate-canvas-board",
      name: t("main.cmd.generateCanvasBoard"),
      callback: () => this.generateCanvasBoard(),
    });
    this.addCommand({
      id: "canvas-bridge-to-manuscript",
      name: t("main.cmd.canvasBridgeToManuscript"),
      checkCallback: (checking) => {
        if (this.currentSheetCarnetFile()) return false;
        if (!checking) void this.openCanvasBridge("manuscript");
        return true;
      },
    });
    this.addCommand({
      id: "canvas-bridge-to-research",
      name: t("main.cmd.canvasBridgeToResearch"),
      checkCallback: (checking) => {
        if (this.currentSheetCarnetFile()) return false;
        if (!checking) void this.openCanvasBridge("research");
        return true;
      },
    });
    this.addCommand({
      id: "canvas-chapter-create",
      name: t("main.cmd.canvasChapterCreate"),
      checkCallback: (checking) => {
        if (this.currentSheetCarnetFile()) return false;
        if (!checking) void this.openCanvasChapterModal();
        return true;
      },
    });
    /* Lot 6 — disponible dès qu'un projet Feuillets actif existe (avant/
       pendant l'écriture d'un feuillet, ou depuis toute autre vue) ; la
       modale ne fait jamais rien d'autre qu'ajouter un TextNode libre,
       jamais ouvrir le Carnet ni changer le fichier actif. */
    this.addCommand({
      id: "notebook-capture-idea",
      name: t("main.cmd.notebookCaptureIdea"),
      checkCallback: (checking) => {
        if (!this.getProjectFolder()) return false;
        const file = this.currentSheetCarnetFile();
        if (file && !this.isExistingCarnetTarget(file)) return false;
        if (!checking) {
          this.openCaptureIdeaModal(file ?? undefined);
        }
        return true;
      },
    });
    /* Lot 6 — n'apparaît que pour un feuillet du manuscrit réellement actif
       (prédicat métier existant `isSceneFile`, jamais une détection par
       chemin réinventée ici : exclut Recherche et tout .md hors manuscrit).
       Appelle directement `addFileToNotebook`, jamais dupliquée. */
    this.addCommand({
      id: "notebook-add-current-sheet",
      name: t("main.cmd.notebookAddCurrentSheet"),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!(file instanceof TFile) || !this.isSceneFile(file)) return false;
        if (!checking) void this.addFileToNotebook(file);
        return true;
      },
    });
    this.addCommand({
      id: "manage-projects",
      name: t("main.cmd.manageProjects"),
      callback: () => new ManageProjectsModal(this.app, this).open(),
    });
    this.addCommand({
      id: "switch-project",
      name: t("main.cmd.switchProject"),
      callback: () => {
        const all = [
          this.settings.projectFolder,
          ...this.settings.projects,
        ].filter((p, i, a): p is string => !!p && a.indexOf(p) === i);
        if (all.length < 2) {
          new Notice(t("main.notice.addOtherProjects"));
          return;
        }
        const menu = new Menu();
        for (const p of all) {
          menu.addItem((item) =>
            item
              .setTitle(p)
              .setChecked(p === this.settings.projectFolder)
              .onClick(async () => {
                // MÊME chemin unique que le sélecteur de projet du Binder et
                // que le gestionnaire de projets : `switchProject`.
                const ok = await this.switchProject(p);
                if (!ok) new Notice(t("modal.manageProjects.folderGone", { path: p }));
              })
          );
        }
        menu.showAtPosition({ x: window.innerWidth / 2, y: 80 });
      },
    });
    this.addCommand({
      id: "duplicate-project",
      name: t("main.cmd.duplicateProject"),
      callback: () => {
        const root = this.getProjectFolder();
        if (!root) {
          new Notice(t("analysis.dashboard.noActiveProject"));
          return;
        }
        new DuplicateVersionModal(this.app, this.projectDisplayName(root.path), (label) => {
          void this.duplicateProject(root.path, label);
        }).open();
      },
    });
    this.addCommand({
      id: "duplicate-complete-project",
      name: t("modal.duplicateProject.command"),
      checkCallback: (checking) => {
        const root = this.getProjectFolder();
        if (!root) return false;
        if (!checking) new DuplicateVersionModal(this.app, this.projectDisplayName(root.path), (label) => {
          void this.duplicateCompleteProject(root.path, label);
        }, "project").open();
        return true;
      },
    });
    this.addCommand({
      id: "backup-project-now",
      name: t("main.cmd.backupProjectNow"),
      callback: () => this.backupProjectNow(),
    });
    this.addCommand({
      id: "restore-project-from-backup",
      name: t("main.cmd.restoreProjectFromBackup"),
      callback: () => this.openBackupRestoreModal(),
    });
    this.addCommand({
      id: "restore-sheet-filters-from-backup",
      name: t("sheetFilters.restoreCommand"),
      checkCallback: (checking) => {
        const root = this.getProjectFolder();
        if (!root) return false;
        if (!checking) new BackupFilterModal(this.app, (file) => this.restoreSheetFilters(file, root)).open();
        return true;
      },
    });
    this.addCommand({
      id: "restore-outline-columns-from-backup",
      name: t("board.outline.restoreColumnsCommand"),
      checkCallback: (checking) => {
        const root = this.getProjectFolder();
        if (!root) return false;
        if (!checking) new BackupFilterModal(this.app, (file) => this.restoreOutlineColumnOrder(file, root)).open();
        return true;
      },
    });
    this.addCommand({
      id: "next-sheet",
      name: t("main.cmd.nextSheet"),
      callback: () => this.openNeighbor(1),
    });
    this.addCommand({
      id: "previous-sheet",
      name: t("main.cmd.previousSheet"),
      callback: () => this.openNeighbor(-1),
    });
    this.addCommand({
      id: "snapshot-file",
      name: t("main.cmd.snapshotFile"),
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        const root = this.getProjectFolder();
        if (!file || !root || !file.path.startsWith(root.path + "/")) {
          new Notice(t("main.notice.noActiveProjectSheet"));
          return;
        }
        const n = await this.snapshotFile(file, root);
        new Notice(t("main.notice.snapshotCreated", { name: n }));
      },
    });
    this.addCommand({
      id: "snapshot-project",
      name: t("main.cmd.snapshotProject"),
      callback: async () => {
        const root = this.getProjectFolder();
        if (!root) {
          new Notice(t("main.notice.projectFolderNotFound"));
          return;
        }
        const files = this.flattenFiles(root);
        for (const f of files) await this.snapshotFile(f, root);
        new Notice(t("main.notice.projectSnapshotDone", { count: String(files.length) }));
      },
    });
    this.addCommand({
      id: "pdf-style-modal",
      /* Id conservé pour la compatibilité des raccourcis existants ; la
         commande ouvre désormais Édition → Mise en page dans le panneau
         droit, jamais une surface du Board. */
      name: t("main.cmd.openProjectExportPanel"),
      callback: () => { void this.activateEditionPage("layout"); },
    });
    this.addCommand({
      id: "restore-snapshot",
      name: t("main.cmd.restoreSnapshot"),
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        const root = this.getProjectFolder();
        if (!file || !root || !file.path.startsWith(root.path + "/")) {
          new Notice(t("main.notice.noActiveProjectSheet"));
          return;
        }
        const snaps = listSnapshotFiles(this.app, file, root);
        if (snaps.length === 0) {
          new Notice(t("main.notice.noSnapshotForSheet"));
          return;
        }
        const menu = new Menu();
        for (const snap of snaps.slice(0, 15)) {
          menu.addItem((item) =>
            item.setTitle(snap.basename).onClick(async () => {
              await this.snapshotFile(file, root);
              const content = await this.app.vault.read(snap);
              await this.app.vault.modify(file, content);
              new Notice(t("main.notice.restored", { name: snap.basename }));
            })
          );
        }
        menu.showAtPosition({ x: window.innerWidth / 2, y: 120 });
      },
    });
    this.addCommand({
      id: "export-settings",
      name: t("main.cmd.exportSettings"),
      callback: async () => {
        const root = this.getProjectFolder();
        const dir = root ? root.path : "";
        const d = new Date();
        const p = (n) => String(n).padStart(2, "0");
        const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        const path = normalizePath(`${dir ? dir + "/" : ""}feuillets-reglages-${stamp}.json`);
        const payload = JSON.stringify(this.settings, null, 2);
        const existing = this.app.vault.getAbstractFileByPath(path);
        if (existing instanceof TFile) {
          await this.app.vault.modify(existing, payload);
        } else {
          await this.app.vault.create(path, payload);
        }
        new Notice(t("main.notice.settingsSaved", { path }));
      },
    });
    this.addCommand({
      id: "import-settings",
      name: t("main.cmd.importSettings"),
      callback: async () => {
        const targetFolderPaths = new Set<string>();
        targetFolderPaths.add("");
        const activeProject = this.getProjectFolder();
        if (activeProject) targetFolderPaths.add(activeProject.path);
        if (this.settings.projectFolder) targetFolderPaths.add(this.settings.projectFolder);
        if (Array.isArray(this.settings.projects)) {
          for (const p of this.settings.projects) {
            if (typeof p === "string" && p) targetFolderPaths.add(p);
          }
        }

        const fileMap = new Map<string, TFile>();
        for (const pathStr of targetFolderPaths) {
          const target = pathStr === "" ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(pathStr);
          if (target instanceof TFolder) {
            for (const child of target.children) {
              if (child instanceof TFile && child.extension === "json" && child.name.startsWith("feuillets-reglages")) {
                fileMap.set(child.path, child);
              }
            }
          }
        }

        const files = Array.from(fileMap.values());
        if (files.length === 0) {
          new Notice(t("main.notice.noSettingsBackupFound"));
          return;
        }
        const menu = new Menu();
        for (const f of files.sort((a, b) => b.name.localeCompare(a.name))) {
          menu.addItem((item) =>
            item.setTitle(f.name).onClick(async () => {
              try {
                const raw = await this.app.vault.read(f);
                const parsed: unknown = JSON.parse(raw);
                if (!isSettingsRecord(parsed)) throw new Error("format");
                await getSettingsPersistence(this).replaceAndSave(parsed);
                this.applyIndentClass();
                this.applyLiveTypoClasses();
                this.renderAllViews(true);
                new Notice(t("main.notice.settingsRestored", { name: f.name }));
              } catch (e) {
                console.error("Feuillets : import des réglages", e);
                new Notice(t("main.notice.settingsFileUnreadable"));
              }
            })
          );
        }
        menu.showAtPosition({ x: window.innerWidth / 2, y: 120 });
      },
    });
    this.addCommand({
      id: "recover-settings-conflict",
      name: t("main.cmd.recoverSettingsConflict"),
      callback: async () => {
        const adapter = this.app.vault.adapter;
        const conflictDir = settingsConflictDir(this);
        if (!conflictDir || typeof adapter.list !== "function" || typeof adapter.read !== "function") {
          new Notice(t("main.notice.noSettingsConflictFound"));
          return;
        }
        let files: string[] = [];
        try {
          const listed = await adapter.list(conflictDir);
          files = listed.files
            .filter((filePath) => filePath.endsWith(".json"))
            .sort((a, b) => b.localeCompare(a));
        } catch {
          files = [];
        }
        if (!files.length) {
          new Notice(t("main.notice.noSettingsConflictFound"));
          return;
        }
        const menu = new Menu();
        for (const filePath of files) {
          const fileName = filePath.split("/").pop() || filePath;
          menu.addItem((item) =>
            item.setTitle(fileName).onClick(async () => {
              let snapshot: SettingsConflictSnapshot | null = null;
              try {
                const raw = await adapter.read(filePath);
                const parsed: unknown = JSON.parse(raw);
                snapshot = parseConflictSnapshot(parsed);
              } catch (e) {
                console.error("Feuillets: recover settings conflict (read)", e);
                new Notice(t("main.notice.settingsFileUnreadable"));
                return;
              }
              if (!snapshot || snapshot.conflicts.length === 0) {
                new Notice(t("main.notice.settingsFileUnreadable"));
                return;
              }
              try {
                const result = await recoverConflictSnapshot(this, snapshot, "local");
                if (result.status !== "recovered") return;
                this.applyIndentClass();
                this.applyLiveTypoClasses();
                this.applyLeanInterfaceClasses();
                this.applyWritingColors();
                this.renderAllViews(true);
                new Notice(t("main.notice.settingsConflictRecovered", { name: fileName }));
              } catch (e) {
                console.error("Feuillets: recover settings conflict (apply)", e);
              }
            })
          );
        }
        menu.showAtPosition({ x: window.innerWidth / 2, y: 120 });
      },
    });
    this.addCommand({
      id: "migrate-research",
      name: t("main.cmd.migrateResearch"),
      callback: async () => {
        const opLocale = getLocale();
        const root = this.getProjectFolder();
        if (!root) {
          new Notice(t("main.notice.projectFolderNotFound"));
          return;
        }
        const destinationRoot = researchFolderPath(this.app, this.settings, root, opLocale);
        if (!destinationRoot) return;
        await this.ensureFolder(destinationRoot);
        const result = await migrateLegacyResearchEntries(this.app, root, destinationRoot);
        for (const { from, to } of result.collisions) {
          new Notice(t("main.notice.migrateAlreadyExists", { to, from }));
        }
        new Notice(
          result.moved > 0
            ? t("main.notice.migrateDone", { count: String(result.moved) })
            : t("main.notice.nothingToMigrate")
        );
        this.renderAllViews(true);
      },
    });
    this.addCommand({
      id: "init-project",
      name: t("main.cmd.initProject"),
      callback: () => this.initProjectStructure(),
    });
    this.addCommand({
      id: "export-builtin-templates",
      name: t("main.cmd.exportBuiltinTemplates"),
      callback: async () => {
        const opLocale = getLocale();
        const n = await exportBuiltInTemplates(this.app, this.settings, opLocale);
        new Notice(
          n > 0
            ? t("main.notice.templatesExported", { count: String(n) })
            : t("main.notice.templatesAlreadyPresent")
        );
      },
    });
    this.addCommand({
      id: "renumber-chapters",
      name: t("main.cmd.renumberChapters"),
      callback: async () => {
        const folder = this.getProjectFolder();
        if (!folder) {
          new Notice(t("main.notice.projectFolderNotFound"));
          return;
        }
        const n = await this.renumberTitles(folder);
        if (getLastRenumberOutcome(this)?.status === "ok") {
          new Notice(t("main.notice.titlesUpdated", { count: String(n) }));
        }
      },
    });
    this.addCommand({
      id: "open-search-replace-bar",
      name: t("main.cmd.openSearchReplaceBar"),
      callback: () => this.toggleSearchReplaceBar(),
    });
    this.addCommand({
      id: "undo-last-global-replacement",
      name: t("searchReplace.undoCommand"),
      callback: async () => {
        try {
          const count = await this.getGlobalSearchReplace().undoLast();
          new Notice(t("searchReplace.undoSuccess", { files: String(count), s: count > 1 ? "s" : "" }));
          await this._searchReplaceBar?.runSearch(false);
        } catch (error) { new Notice(globalReplaceErrorMessage(error)); }
        finally { await this._searchReplaceBar?.refreshUndoState(); }
      },
    });
  }

  registerAutoOpenPanels() {
    this.app.workspace.onLayoutReady(async () => {
      this.isLayoutReady = true;

      for (const type of [VIEW_NOTES, VIEW_PROPERTIES, VIEW_RESEARCH, VIEW_JOURNAL, VIEW_PROJECT, VIEW_DOCX_REVIEW]) {
        const leaves = this.app.workspace.getLeavesOfType(type);
        for (const leaf of leaves) leaf.detach();
      }
      for (const type of [VIEW_SIDEBAR, VIEW_SIDEBAR_FEUILLETS]) {
        const leaves = this.app.workspace.getLeavesOfType(type);
        for (let i = 1; i < leaves.length; i++) leaves[i].detach();
      }

      // Restauration du dernier projet valide ouvert s'il n'y a pas de projet actif
      if (!this.getProjectFolder() && Array.isArray(this.settings.projects) && this.settings.projects.length > 0) {
        const lastValid = this.settings.projects.slice().reverse().find((p) => {
          const af = this.app.vault.getAbstractFileByPath(p);
          return af instanceof TFolder && af.path !== "" && af.path !== "/";
        });
        if (lastValid) {
          this.settings.projectFolder = lastValid;
          await this.saveSettings();
        }
      }

      const hasProject = !!this.getProjectFolder();

      // Si un projet est actif, ouvrir les panneaux demandés s'ils n'existent pas déjà.
      if (hasProject) {
        if (
          this.settings.autoOpenBinder &&
          this.app.workspace.getLeavesOfType(VIEW_SIDEBAR).length === 0
        ) {
          const leaf = this.app.workspace.getLeftLeaf(false);
          if (leaf) await leaf.setViewState({ type: VIEW_SIDEBAR, active: false });
        }

        if (
          this.settings.autoOpenInspector &&
          this.app.workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS).length === 0
        ) {
          const leaf = this.app.workspace.getRightLeaf(false);
          if (leaf) await leaf.setViewState({ type: VIEW_SIDEBAR_FEUILLETS, active: false });
        }
      } else {
        // Si VRAIMENT AUCUN projet n'existe (nouvelle installation), ouvrir le volet binder avec le gestionnaire de projet
        if (this.app.workspace.getLeavesOfType(VIEW_SIDEBAR).length === 0) {
          const leaf = this.app.workspace.getLeftLeaf(false);
          if (leaf) await leaf.setViewState({ type: VIEW_SIDEBAR, active: true });
        }
      }

      /* Déclenchement direct (pas scheduleJournalStatsUpdate) : ce point de
         démarrage est unique, rien à regrouper avec un autre événement à cet
         instant précis — le debounce dédié sert les rafales d'événements
         Vault rapprochés (create/delete/rename/modify), pas ce déclencheur
         isolé. */
      if (hasProject) void this.updateJournalStatsForActiveProject();

      this.adjustSidebarWidth();
      await this.loadDeferredViews();
    });
    this.registerEvent(
      this.app.workspace.on("file-open", () => this.loadDeferredViews())
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.loadDeferredViews())
    );
  }

  /**
   * Les directives de composition doivent rester locales à chaque vue Markdown :
   * deux feuilles peuvent afficher simultanément un projet Feuillets et une note
   * ordinaire du coffre. Cette classe ne porte donc jamais sur `body`.
   */
  syncProjectEditorScope(): void {
    this.formattingMarks?.refresh();
    const root = this.getProjectFolder();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView) {
        syncMarkdownViewProjectEditorClass(
          leaf.view,
          root,
          this.settings.roleEditorDisplay as "callouts" | "compact" | undefined,
        );
        /* Bug fix "writing colors vanish on project switch while the file
           stays open": `.feuillets-project-editor` above keeps its
           historical, strict "active project only" contract — every other
           behavior it drives (composition directives, semantic roles,
           callouts, compact display…) must never widen. The writing-surface
           colors alone need a broader, independent eligibility: any KNOWN
           switchable Feuillets project, not just the active one. */
        leaf.view.contentEl.toggleClass(
          "feuillets-writing-editor",
          isFileInsideKnownProject(this.app, this.settings, leaf.view.file),
        );
      }
    }
  }

  async refreshPresentationRoleDisplay(): Promise<void> {
    await this.refreshPresentationAppearance();
  }

  async refreshPresentationAppearance(): Promise<void> {
    const refreshes: Promise<void>[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PRESENTATION_PREVIEW)) {
      if (leaf.view instanceof PresentationPreviewView) refreshes.push(leaf.view.refreshRoleDisplay());
    }
    await Promise.all(refreshes);
  }

  async refreshPresentationLayoutsForFile(path: string): Promise<void> {
    const refreshes: Promise<void>[] = [];
    const refreshable = (view: unknown): view is { refreshPresentationLayout(filePath: string): Promise<void> } =>
      typeof view === "object" && view !== null && "refreshPresentationLayout" in view && typeof (view as { refreshPresentationLayout?: unknown }).refreshPresentationLayout === "function";
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PRESENTATION_PREVIEW)) {
      if (refreshable(leaf.view)) refreshes.push(leaf.view.refreshPresentationLayout(path));
    }
    await Promise.all(refreshes);
  }

  registerProjectEditorScope(): void {
    const sync = () => this.syncProjectEditorScope();
    this.app.workspace.onLayoutReady(sync);
    this.registerEvent(this.app.workspace.on("file-open", sync));
    this.registerEvent(this.app.workspace.on("active-leaf-change", sync));
    this.registerEvent(this.app.workspace.on("layout-change", sync));
    this.register(() => {
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        if (leaf.view instanceof MarkdownView) {
          leaf.view.contentEl.removeClass("feuillets-project-editor");
          leaf.view.contentEl.removeClass("feuillets-role-display-compact");
          leaf.view.contentEl.removeClass("feuillets-writing-editor");
        }
      }
    });
  }

  initializeProjectDraftAutoRenamer(): void {
    const renamer = new ProjectDraftAutoRenamer(this.app, () => this.getProjectFolder());
    this.projectDraftAutoRenamer = renamer;
    this.register(() => {
      renamer.dispose();
      if (this.projectDraftAutoRenamer === renamer) {
        this.projectDraftAutoRenamer = null;
      }
    });
  }

  registerVaultEvents() {
    // Folder moves may emit child events before the project root is remapped.
    // The explicit delete listener handles removing the active project.
    const refresh = () => {
      if (this.isLayoutReady) this.refreshView();
    };
    const knownProjectContexts = (): FeuilletsSettings[] => {
      const paths = new Set<string>();
      if (this.settings.projectFolder) paths.add(this.settings.projectFolder);
      for (const path of this.settings.projects || []) paths.add(path);
      return [...paths]
        .map((projectFolder) => ({ ...this.settings, projectFolder }))
        .filter((settings) => getProjectFolder(this.app, settings) !== null);
    };
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFile)) return;
      this.addSheetCarnetMenuItem(menu, file);
      if (file.extension.toLowerCase() === "zip") {
        menu.addItem((item) => item.setTitle(t("backup.restore.menuItem")).setIcon("archive-restore")
          .onClick(() => { this.openBackupRestoreModal(file); }));
      }
      const manuscript = file.extension === "zip" && this.getProjectFolder();
      if (manuscript) menu.addItem((item) => item.setTitle(t("carnet.backup.restore")).setIcon("notebook-tabs")
        .onClick(() => { if (this.getProjectFolder() === manuscript) void this.restoreSheetCarnetsFromBackup(file, manuscript); }));
    }));

    this.registerEvent(this.app.vault.on("create", (file) => {
      if (isRewriteHistoryPath(file.path)) return;
      if (file instanceof TFile && (file.extension === "md" || file.name === "cross-references.json")) notifyCrossReferenceEditors(this.app, CROSS_REFERENCE_DEBOUNCE_MS, [file.path]);
      if (this.isLayoutReady) {
        refresh();
        this.scheduleJournalStatsUpdate();
      }
      markBackupDirtyIfActiveProject(this, file.path);
      void this.maybeAutoInitializeResearchFile(file);
    }));

    this.registerEvent(this.app.vault.on("delete", (file) => {
      if (isRewriteHistoryPath(file.path)) return;
      markBackupDirtyIfActiveProject(this, file.path);
      notifyCrossReferenceEditors(this.app, CROSS_REFERENCE_DEBOUNCE_MS, [file.path]);
      let referencesChanged = removeExternalOwners(this.settings, file.path);
      const documents = this.settings.editorialDocuments;
      if (documents) {
        const deleted = Object.keys(documents).filter(path => path === file.path || path.startsWith(file.path + "/"));
        for (const path of deleted) delete documents[path];
        referencesChanged ||= deleted.length > 0;
      }
      if (referencesChanged) void this.saveSettings();
      if (file instanceof TFile) this.projectDraftAutoRenamer?.cancel(file);
      if (this.isLayoutReady) {
        if (this.settings.projectFolder && (file.path === this.settings.projectFolder || this.settings.projectFolder.startsWith(file.path + "/"))) {
          this.settings.projectFolder = "";
          void this.saveSettings();
          void this.updateStatusBar();
        }
        this.refreshView();
        this.scheduleJournalStatsUpdate();
      }
      for (const settings of knownProjectContexts()) {
        void removeLayoutAfterDelete(this.app, settings, file.path).catch((error: unknown) => {
          if (error instanceof LayoutFileCorruptedError) console.warn("Feuillets layout.json delete maintenance", file.path, error);
        });
      }
      /* Correctif « suppression/recréation d'un Carnet de dossier » : la
         suppression du DOSSIER propriétaire ne doit jamais toucher au
         registre (voir removeLayoutAfterDelete ci-dessus pour cette seule
         maintenance-là) — uniquement la suppression du FICHIER `.canvas`
         lui-même rend sa registration périmée, dans TOUS les projets connus
         (jamais seulement le projet actif), afin que « Créer le Carnet »
         redevienne immédiatement possible sans attendre un changement de
         projet. */
      if (file instanceof TFile && file.extension === "canvas") {
        let anyRemoved = false;
        for (const [manuscriptPath, meta] of Object.entries(this.settings.projectMeta)) {
          if (!meta?.folderCarnets) continue;
          const manuscriptRoot = this.app.vault.getAbstractFileByPath(manuscriptPath);
          if (!(manuscriptRoot instanceof TFolder)) continue;
          if (removeFolderCarnetRegistrationsForDeletedFile(meta, manuscriptRoot, file.path).length > 0) anyRemoved = true;
        }
        if (anyRemoved) {
          void this.saveSettings();
          this.carnetLifecycle?.refresh();
        }
      }
    }));

    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (isRewriteHistoryPath(oldPath) && isRewriteHistoryPath(file.path)) return;
      notifyCrossReferenceEditors(this.app, CROSS_REFERENCE_DEBOUNCE_MS, [oldPath, file.path]);
      if (file instanceof TFile) this.projectDraftAutoRenamer?.handleRename(file, oldPath);
      void this.maybeAutoInitializeResearchFile(file);
      /* Un renommage/déplacement dans le coffre rend obsolètes les chemins
         mémorisés des associations Binder→Recherche : on les remappe pour
         suivre le dossier déplacé, sans toucher aux chemins voisins. */
      const capturedOldPath = oldPath;
      const capturedNewPath = file.path;
      markBackupDirtyIfActiveProject(this, capturedOldPath);
      markBackupDirtyIfActiveProject(this, capturedNewPath);
      if (capturedOldPath && capturedNewPath && capturedOldPath !== capturedNewPath) {
        let settingsChanged = false;
        /* Le statut d'ouvrage vit désormais dans folderWorkspaces[relatif]
           .ouvrage (services/editorial-roots.ts) : son déplacement suit le
           mécanisme existant de remappage des folderWorkspaces, ci-dessous,
           sans traitement séparé. */
        const remapped = remapFeuilletsPathReferences(this.settings, capturedOldPath, capturedNewPath, this.app.vault);
        vaultRenameSeqByPlugin.set(this, (vaultRenameSeqByPlugin.get(this) ?? 0) + 1);
        if (remapped.changed) settingsChanged = true;
        const citationsChanged = remapWorkspaceCitationResourcePaths(this.app, this.settings, capturedOldPath, capturedNewPath);
        if (citationsChanged) {
          settingsChanged = true;
          this.refreshCitationRendering();
        }
        if (settingsChanged) void this.saveSettings();
        const contexts = knownProjectContexts();
        getRenameMaintenanceQueue(this).enqueue(capturedOldPath, capturedNewPath, [
          {
            step: "annotations",
            run: async () => {
              await remapAnnotationsAfterRename(this.app, this.settings, capturedOldPath, capturedNewPath);
            },
          },
          {
            step: "workNotes",
            run: async () => {
              await remapWorkNotesAfterRename(this.app, this.settings, capturedOldPath, capturedNewPath);
            },
          },
          {
            step: "citationRegistry",
            run: async () => {
              await remapCitationRegistryAfterRename(this.app, this.settings, capturedOldPath, capturedNewPath);
            },
          },
          {
            step: "crossReferences",
            run: async () => {
              for (const ctx of contexts) {
                await remapCrossReferencesAfterRename(this.app, ctx, capturedOldPath, capturedNewPath);
              }
            },
          },
          {
            step: "layout",
            run: async () => {
              for (const ctx of contexts) {
                try {
                  await remapLayoutAfterRename(this.app, ctx, capturedOldPath, capturedNewPath);
                } catch (error: unknown) {
                  if (error instanceof LayoutFileCorruptedError) {
                    console.warn("Feuillets layout.json rename maintenance", capturedOldPath, capturedNewPath, error);
                  } else {
                    throw error;
                  }
                }
              }
            },
          },
          {
            step: "imageResourceFolder",
            run: async () => {
              await syncImageResourceFolderAfterRename(this.app, contexts, capturedOldPath, capturedNewPath);
            },
          },
          {
            step: "imageResourceFile",
            run: async () => {
              await syncImageResourceFileAfterMove(this.app, contexts, capturedOldPath, capturedNewPath);
            },
          },
        ]);
        /* §17/§18 : un dossier renommé/déplacé peut être le propriétaire
           canonique d'un Carnet (nouveau scope, nouveau titre) ou un dossier
           Recherche lié (linkedResearchFolderPath change) — jamais un nouveau
           Canvas créé ici, seul le refresh du lifecycle existant recalcule. */
        this.carnetLifecycle?.refresh();
      }
      // The previous path no longer resolves when Obsidian emits rename.
      // Remap it before refresh can clear the active project.
      if (this.isLayoutReady) {
        refresh();
        this.scheduleJournalStatsUpdate();
      }
    }));
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (isRewriteHistoryPath(file.path)) return;
      markBackupDirtyIfActiveProject(this, file.path);
      if (file instanceof TFile && (file.extension === "md" || file.name === "cross-references.json")) notifyCrossReferenceEditors(this.app, CROSS_REFERENCE_DEBOUNCE_MS, [file.path]);
      if (file instanceof TFile) this.projectDraftAutoRenamer?.schedule(file);
      this.refreshView(2500);
      if (this.isLayoutReady && file instanceof TFile && file.extension === "md") {
        const root = this.getProjectFolder();
        if (root && file.path.startsWith(`${root.path}/`)) this.scheduleJournalStatsUpdate();
      }
    }));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => { if (!isRewriteHistoryPath(file.path)) void this.maybeRenameResearchFile(file); }));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => !isRewriteHistoryPath(file.path) && this.handleFilChanged(file)));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      this.renderStaleViews();
      void this.syncProjectPanelsVisibility();
    }));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => {
      void this.syncProjectPanelsVisibility();
    }));

  }

  refreshGrammarChecks(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const editor = (leaf.view as unknown as { editor?: unknown }).editor;
      const cm = (editor as Record<string, unknown> | undefined)?.cm as { dispatch(spec: { effects?: unknown }): void } | undefined;
      if (cm) requestGrammarCheck(cm);
    }
    // Continu invalidates provider caches and refreshes only its debounced
    // visible working window; registration must never start a manuscript scan.
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SCRIVENINGS)) {
      if (leaf.view instanceof ScriveningsView) leaf.view.requestGrammarCheck();
    }
  }

  grammarEditorFile(editorView: { dom?: Node }): GrammarEditorFile | null {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!(leaf.view instanceof MarkdownView) || !leaf.view.file) continue;
      const editor = leaf.view.editor as EditorWithCM;
      if (editor.cm === editorView || (editorView.dom instanceof Node && leaf.view.contentEl.contains(editorView.dom))) {
        return leaf.view.file;
      }
    }
    return null;
  }

  /** Bug fix "writing colors/project-editor class missing until the first
   * click": at `layout-ready`, a restored Markdown leaf can still be
   * `isDeferred` — `syncProjectEditorScope()` (registerProjectEditorScope,
   * called on the same `layout-ready`) then sees `leaf.view` as a
   * placeholder, never a real `MarkdownView`, and skips it. Nothing
   * resynchronizes `.feuillets-project-editor` again until the user's first
   * `file-open`/`active-leaf-change` (a click). Once THIS function has
   * actually turned a deferred placeholder into its real view, immediately
   * resyncing here closes that gap without waiting for any user
   * interaction. `applyWritingColors()` itself is untouched on purpose: its
   * class/custom properties live on `document.body` and never depend on
   * which leaf/view is loaded. */
  async loadDeferredViews() {
    const pending: Promise<void>[] = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.isDeferred) {
        pending.push(leaf.loadIfDeferred().catch(() => {}));
      }
    });
    if (pending.length > 0) {
      await Promise.all(pending);
      this.syncProjectEditorScope();
    }
  }

  registerConcentrationTracking() {
    this.registerEvent(
      this.app.workspace.on("editor-change", (editor) => {
        if (!this.concentrationActive) return;
        this.updateParagraphFocus(editor);
        if (this.settings.concentrationTypewriter && editor) {
          const cur = editor.getCursor();
          editor.scrollIntoView({ from: cur, to: cur }, true);
        }
        window.clearTimeout(this._concTimer);
        this._concTimer = window.setTimeout(
          () => { void this.updateConcentrationCounter(editor); },
          250
        );
      })
    );
    this.registerDomEvent(document, "selectionchange", () => {
      if (!this.concentrationActive) return;
      const editor = this.app.workspace.activeEditor?.editor;
      if (editor) this.updateParagraphFocus(editor);
    });
  }

  registerDragSafetyNet() {
    const clearDragLeftovers = () => {
      this._dragInProgress = false;
      document
        .querySelectorAll(".feuillets-dragover, .feuillets-dragging")
        .forEach((el) => {
          el.removeClass("feuillets-dragover");
          el.removeClass("feuillets-dragging");
        });
    };
    this.registerDomEvent(document, "dragend", clearDragLeftovers);
    this.registerDomEvent(document, "drop", clearDragLeftovers);
  }

  registerLiveTypography() {
    this.registerDomEvent(
      document,
      "keydown",
      (event) => {
        const k = event.key;
        if (k !== "Enter") this._pendingParagraphBreak = undefined;
        if (k !== '"' && k !== "Enter" && k !== " ") return;
        if (event.defaultPrevented || event.isComposing) return;
        const S = this.settings;
        if (
          !S.liveGuillemets &&
          !S.liveDashes &&
          !S.liveTwoEnters &&
          !S.liveDoubleEnter
        )
          return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target as HTMLElement | null;
        if (!target || !target.closest || !target.closest(".cm-editor")) return;
        if (target.closest(".feuillets-scrivenings-view")) return;
        if ((this.app.vault as VaultWithConfig).getConfig?.("vimMode")) return;
        const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!mdView || mdView.getMode() !== "source") return;
        const file = mdView.file;
        const root = this.getProjectFolder();
        if (!file || !root) return;
        if (root.path !== "" && !file.path.startsWith(root.path + "/")) return;

        const editor = mdView.editor;
        const cursor = editor.getCursor();

        if (event.key === "Enter" && this._pendingParagraphBreak) {
          const pending = this._pendingParagraphBreak;
          this._pendingParagraphBreak = undefined;
          if (
            S.liveDoubleEnter &&
            pending.editor === editor &&
            !editor.somethingSelected() &&
            cursor.line === pending.cursor.line &&
            cursor.ch === pending.cursor.ch
          ) {
            event.preventDefault();
            event.stopPropagation();
            editor.replaceRange("\u00A0\n\n", cursor);
            editor.setCursor({ line: cursor.line + 2, ch: 0 });
            return;
          }
        }

        if (event.key === '"' && S.liveGuillemets) {
          event.preventDefault();
          const before = cursor.ch > 0
            ? editor.getRange({ line: cursor.line, ch: cursor.ch - 1 }, cursor)
            : "";
          const opening = before === "" || /[\s([«—–-]/.test(before);
          if (opening) {
            editor.replaceRange("\u00AB\u00A0", cursor);
          } else {
            editor.replaceRange("\u00A0\u00BB", cursor);
          }
          editor.setCursor({ line: cursor.line, ch: cursor.ch + 2 });
        } else if (
          event.key === "Enter" &&
          (S.liveTwoEnters || S.liveDoubleEnter) &&
          !editor.somethingSelected()
        ) {
          if (event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            editor.replaceRange("  \n", cursor);
            editor.setCursor({ line: cursor.line + 1, ch: 0 });
          } else {
            const lineText = editor.getLine(cursor.line);
            if (/^(\s*([-*+]|\d+\.)\s|#{1,6}\s|>|```|---)/.test(lineText)) {
              /* structure : Entrée normale */
            } else if (S.liveTwoEnters) {
              event.preventDefault();
              event.stopPropagation();
              editor.replaceRange("\n\n", cursor);
              const nextCursor = { line: cursor.line + 2, ch: 0 };
              editor.setCursor(nextCursor);
              if (S.liveDoubleEnter) this._pendingParagraphBreak = { editor, cursor: nextCursor };
            }
          }
        } else if (event.key === " " && S.liveDashes) {
          const back3 = cursor.ch >= 3
            ? editor.getRange({ line: cursor.line, ch: cursor.ch - 3 }, cursor)
            : "";
          const back2 = cursor.ch >= 2
            ? editor.getRange({ line: cursor.line, ch: cursor.ch - 2 }, cursor)
            : "";
          if (back3 === "---") {
            event.preventDefault();
            editor.replaceRange("\u2014\u00A0", { line: cursor.line, ch: cursor.ch - 3 }, cursor);
          } else if (back2 === "--") {
            event.preventDefault();
            editor.replaceRange("\u2013\u00A0", { line: cursor.line, ch: cursor.ch - 2 }, cursor);
          }
        }
      },
      true
    );
    this.applyLiveTypoClasses();

    const reapply = () => {
      this.applyLiveTypoClasses();
      this.applyIndentClass();
    };
    this.registerEvent(this.app.workspace.on("file-open", reapply));
    this.registerEvent(this.app.workspace.on("active-leaf-change", reapply));
  }

  insertParagraphSpace(editor: Editor): boolean {
    if (editor.somethingSelected()) return false;
    const cursor = editor.getCursor();
    const lineText = editor.getLine(cursor.line);
    const documentText = editor.getValue();
    const lines = documentText.split("\n");
    const previousLine = cursor.line > 0 ? lines[cursor.line - 1] : "";
    const nextLine = cursor.line + 1 < lines.length ? lines[cursor.line + 1] : "";
    const structuralLine = /^(\s*([-*+]|\d+\.)\s|#{1,6}\s|>|```|---)/;
    const tableLine = /^\s*\|.*\|\s*$|^\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+$|.*\|.*/;
    if (
      structuralLine.test(lineText) ||
      (lineText.trim() === "" && structuralLine.test(previousLine)) ||
      tableLine.test(lineText) ||
      (lineText.trim() === "" && (tableLine.test(previousLine) || tableLine.test(nextLine)))
    ) return false;

    const frontmatter = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(documentText);
    const cursorOffset = lines.slice(0, cursor.line).reduce((offset, line) => offset + line.length + 1, 0) + cursor.ch;
    if (frontmatter && cursorOffset < frontmatter[0].length) return false;
    const fenceCount = lines.slice(0, cursor.line + 1).filter((line) => /^\s*```/.test(line)).length;
    if (fenceCount % 2 === 1) return false;

    const hasFollowingLine = cursor.line < editor.lineCount() - 1;
    if (lineText.trim() === "") {
      const followsEmptyLine = previousLine.trim() === "";
      const insert = followsEmptyLine
        ? "\u00A0\n\n"
        : hasFollowingLine ? "\n\u00A0\n" : "\n\u00A0\n\n";
      editor.replaceRange(insert, { line: cursor.line, ch: 0 }, { line: cursor.line, ch: lineText.length });
      editor.setCursor({ line: cursor.line + (followsEmptyLine ? 2 : 3), ch: 0 });
    } else {
      const insert = cursor.ch < lineText.length || !hasFollowingLine ? "\n\n\u00A0\n\n" : "\n\n\u00A0\n";
      editor.replaceRange(insert, cursor);
      editor.setCursor({ line: cursor.line + 4, ch: 0 });
    }
    return true;
  }

  registerStatusBar() {
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("feuillets-status-bar");
    this.statusEl.addClass("feuillets-status-bar-clickable");
    this.statusStatsEl = this.statusEl.createSpan({ cls: "feuillets-status-stats" });
    this.statusSelectionEl = this.statusEl.createSpan({ cls: "feuillets-status-selection" });
    this.statusSelectionEl.hidden = true;
    this.statusPreviewEl = this.statusEl.createSpan({ cls: "feuillets-status-preview" });
    this.statusPreviewEl.hidden = true;
    setTooltip(this.statusEl, t("main.statusBarTooltip"));
    this.statusEl.addEventListener("click", () => {
      // Continu (§8, lot 2B.2) : la status bar affiche le total du GROUPE,
      // pas un feuillet précis — un clic ne doit jamais rouvrir
      // FileStatsModal sur un ancien feuillet actif, jamais utilisé ici.
      if (this.app.workspace.getActiveViewOfType(ScriveningsView)?.compileScope) return;
      const file = this.app.workspace.getActiveFile();
      this.openFileStats(file);
    });
    const updateStatus = () => {
      this.updateSelectionStatusBar();
      this.updatePreviewStatusBar();
      window.clearTimeout(this._statusTimer);
      this._statusTimer = window.setTimeout(() => { void this.updateStatusBar(); }, 300);
    };
    this.registerEvent(this.app.workspace.on("file-open", updateStatus));
    this.registerEvent(this.app.workspace.on("editor-change", updateStatus));
    this.registerEvent(this.app.workspace.on("active-leaf-change", updateStatus));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      this.updateSelectionStatusBar();
      this.updatePreviewStatusBar();
    }));
    updateStatus();
  }

  registerTextEditingCommands() {
    this.addCommand({
      id: "insert-paragraph-space",
      name: t("main.cmd.insertParagraphSpace"),
      editorCallback: (editor) => { this.insertParagraphSpace(editor); },
    });
    this.addCommand({
      id: "split-chronology",
      name: t("main.cmd.splitChronology"),
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") {
          new Notice(t("main.notice.openChronologyDocFirst"));
          return;
        }
        const raw = await this.app.vault.read(file);
        const body = raw.replace(/^---\n[\s\S]*?\n---\n?/, "");
        // Moteur pur (services/chronology-import.ts, testable sous Node) :
        // essaie d'abord "## titre" + "### date" (nouveau format), retombe
        // ENTIÈREMENT sur l'ancien format à un seul niveau
        // ("## AAAA[-MM[-JJ]] - Titre") si le document en porte la
        // signature, jamais mélangé. Jamais de propriété `type` déduite ou
        // ajoutée dans les deux cas. Un document mal formé (bloc sans date,
        // ou date non reconnue) fait échouer l'import ENTIER — jamais de
        // création partielle.
        const result = parseChronologyImport(body);
        if (!result.ok) {
          const key = result.error.reason === "missing-date"
            ? "main.notice.chronologyImportMissingDate"
            : "main.notice.chronologyImportInvalidDate";
          new Notice(t(key, { title: result.error.title }));
          return;
        }
        const blocks = result.blocks;
        if (blocks.length === 0) {
          new Notice(t("main.notice.noDatedTitleFound"));
          return;
        }
        const root = this.getProjectFolder();
        const chronologyPath = chronologyFolderPath(this.app, this.settings, root);
        if (!chronologyPath) {
          new Notice(t("main.notice.projectFolderNotFound"));
          return;
        }
        const chronoFolder = this.getChronoFolder() || await this.ensureFolder(chronologyPath);

        let created = 0;
        let skipped = 0;
        for (const b of blocks) {
          const safeTitle = b.title.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80);
          const safeDate = b.date.replace(/[\\/:*?"<>|]/g, "-");
          const fileName = `${safeDate} - ${safeTitle || t("main.untitled")}`;
          const path = normalizePath(`${chronoFolder.path}/${fileName}.md`);
          if (this.app.vault.getAbstractFileByPath(path)) {
            skipped++;
            continue;
          }
          const synopsis = b.text.replace(/\n+/g, " ").slice(0, 160).trim();
          // Tag historique automatique — ajouté par l'importateur lui-même,
          // jamais demandé à l'auteur, et ce n'est pas une propriété `type` :
          // même résultat homogène pour l'ancien et le nouveau format.
          const content = [
            "---",
            `title: "${(b.title || b.date).replace(/"/g, "'")}"`,
            `date: "${b.date.replace(/"/g, "'")}"`,
            `synopsis: "${synopsis.replace(/"/g, "'")}"`,
            "tags:",
            "  - evenement",
            "---",
            "",
            b.text,
            "",
          ].join("\n");
          await this.app.vault.create(path, content);
          created++;
        }
        new Notice(
          t("main.notice.chronologySplit", { count: String(created) }) +
            (skipped > 0 ? t("main.notice.chronologySplitSkipped", { count: String(skipped) }) : ".")
        );
        this.renderAllViews(true);
      },
    });
    this.addCommand({
      id: "open-research",
      name: t("main.cmd.openResearchPanel"),
      callback: () => { void this.activateResearch(); },
    });
    this.addCommand({
      id: "open-notes",
      name: t("main.cmd.openNotesPanel"),
      callback: () => { void this.activateNotes(); },
    });
    this.addCommand({
      id: "fix-escaped-scene-breaks",
      name: t("main.cmd.fixEscapedSceneBreaks"),
      editorCallback: (editor) => {
        const hasSel = editor.somethingSelected();
        const src = hasSel ? editor.getSelection() : editor.getValue();
        const out = src.replace(/^[ \t]*\\?\*\\?\*\\?\*[ \t]*$/gm, "***");
        if (out === src) {
          new Notice(t("main.notice.nothingToFix"));
          return;
        }
        if (hasSel) editor.replaceSelection(out);
        else editor.setValue(out);
        new Notice(t("main.notice.sceneBreaksFixed"));
      },
    });
    this.addCommand({
      id: "compact-line-breaks",
      name: t("main.cmd.compactLineBreaks"),
      editorCallback: (editor) => {
        const hasSel = editor.somethingSelected();
        const src = hasSel ? editor.getSelection() : editor.getValue();
        const out = this.compactLineBreaks(src);
        if (out === src) {
          new Notice(t("main.notice.nothingToCompact"));
          return;
        }
        if (hasSel) editor.replaceSelection(out);
        else editor.setValue(out);
        new Notice(hasSel ? t("main.notice.selectionCompacted") : t("main.notice.documentCompacted"));
      },
    });
    this.addCommand({
      id: "insert-scene-separator",
      name: t("main.cmd.insertSceneSeparator"),
      editorCallback: (editor) => {
        editor.replaceSelection("\n***\n\n");
      },
    });
    this.addCommand({
      id: "french-typography",
      name: t("main.cmd.frenchTypography"),
      editorCallback: (editor) => {
        const file = this.app.workspace.getActiveFile();
        const root = this.getProjectFolder();
        if (!file || !root || (root.path !== "" && !file.path.startsWith(root.path + "/"))) {
          new Notice(t("main.notice.manuscriptFilesOnly"));
          return;
        }
        if (!applyManualTypography(editor)) {
          new Notice(t("main.notice.nothingToFixShort"));
          return;
        }
        new Notice(t("main.notice.frenchTypographyApplied"));
      },
    });
    this.addCommand({
      id: "insert-footnote",
      name: t("main.cmd.insertFootnote"),
      editorCallback: (editor) => this.insertFootnote(editor),
    });
    this.addCommand({
      id: "insert-citation",
      name: t("main.cmd.insertCitation"),
      editorCallback: (editor) => this.openInsertCitation(editor),
    });
    this.addCommand({
      id: "renumber-footnotes",
      name: t("main.cmd.renumberFootnotes"),
      editorCallback: (editor) => this.renumberFootnotesInEditor(editor),
    });
    this.addCommand({
      id: "goto-footnote-definition",
      name: t("main.cmd.gotoFootnoteDefinition"),
      editorCallback: (editor) => this.gotoFootnoteDefinition(editor),
    });
    this.addCommand({
      id: "goto-footnote-reference",
      name: t("main.cmd.gotoFootnoteReference"),
      editorCallback: (editor) => this.gotoFootnoteReference(editor),
    });
    this.addCommand({
      id: "check-footnotes",
      name: t("main.cmd.checkFootnotes"),
      editorCallback: (editor) => this.checkFootnotesInEditor(editor),
    });
  }

  /** Menu contextuel de l'éditeur pour les notes de bas de page : n'affiche
   * chaque action que si elle est pertinente à la position du curseur — pas
   * de « Aller à la note » si le curseur n'est sur aucun appel, pas de
   * « Revenir à l'appel » hors d'une définition (voir le chantier notes de
   * bas de page, section Interface). L'insertion, elle, reste toujours
   * proposée : jamais hors contexte sur un feuillet Markdown. */
  /** Le bloc Feuillets du menu contextuel de l'éditeur groupe désormais ses
   *  notes dans UN SEUL sous-menu natif « Note de bas de page » (plus
   *  d'entrée plate au niveau racine). Tous les libellés proviennent des
   *  mécanismes existants ; « Aller à la note »/« Retourner à l'appel »
   *  n'apparaissent que dans un contexte de note, comme avant. */
  registerFootnoteContextMenu() {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!(view instanceof MarkdownView) || !view.file || view.file.extension !== "md") return;
        menu.addSeparator();
        this.buildFootnoteEditorSubmenu(menu, editor);
      })
    );
  }

  /** LOT 1.4 (§23) : construction PURE du sous-menu « Note de bas de page »,
   * extraite de `registerFootnoteContextMenu` (MarkdownView, `editor-menu`
   * natif) pour être réutilisée TELLE QUELLE par le menu contextuel Continu
   * (`showScriveningsContextMenu`, avec un `ScriveningsSegmentEditorAdapter`
   * en lieu et place de l'`Editor` réel) — jamais un second moteur de notes
   * de bas de page. Grammaire strictement inchangée : Insérer, [Aller à la
   * note | Retourner à l'appel] contextuel au curseur, séparateur, Vérifier,
   * Renuméroter. */
  buildFootnoteEditorSubmenu(menu: Menu, editor: FeuilletsEditorSurface): void {
    const content = editor.getValue();
    const offset = editor.posToOffset(editor.getCursor());
    const refId = referenceIdAtOffset(content, offset);
    const defId = definitionIdAtOffset(content, offset);

    const actions: Array<{ title: string; icon?: string; separatorBefore?: boolean; onClick: () => void }> = [
      {
        title: t("editorMenu.footnote.insert"),
        icon: "list-plus",
        onClick: () => this.insertFootnote(editor),
      },
    ];
    if (refId) {
      actions.push({
        title: t("editorMenu.footnote.gotoDefinition"),
        icon: "arrow-down-to-line",
        onClick: () => this.gotoFootnoteDefinition(editor),
      });
    }
    if (defId) {
      actions.push({
        title: t("editorMenu.footnote.gotoReference"),
        icon: "arrow-up-to-line",
        onClick: () => this.gotoFootnoteReference(editor),
      });
    }
    actions.push(
      {
        title: t("editorMenu.footnote.check"),
        separatorBefore: true,
        onClick: () => this.checkFootnotesInEditor(editor),
      },
      {
        title: t("editorMenu.footnote.renumber"),
        onClick: () => this.renumberFootnotesInEditor(editor),
      }
    );

    const addActions = (target: Menu, entries: typeof actions, flat = false): void => {
      entries.forEach((action) => {
        if (action.separatorBefore) target.addSeparator();
        target.addItem((entry) => {
          entry.setTitle(flat ? `${t("editorMenu.footnote")} : ${action.title}` : action.title);
          if (action.icon) entry.setIcon(action.icon);
          entry.onClick(action.onClick);
        });
      });
    };

    let hasSubmenu = false;
    menu.addItem((item) => {
      const submenuItem = item as MenuItemWithOptionalSubmenu;
      if (typeof submenuItem.setSubmenu === "function") {
        hasSubmenu = true;
        item.setTitle(t("editorMenu.footnote")).setIcon("list-plus");
        addActions(submenuItem.setSubmenu(), actions);
        return;
      }
      const first = actions[0];
      item.setTitle(`${t("editorMenu.footnote")} : ${first.title}`).setIcon(first.icon || "list-plus").onClick(first.onClick);
    });

    if (!hasSubmenu) addActions(menu, actions.slice(1), true);
  }

  private layoutDirectiveUpdate?: Promise<void>;

  /** Editorial composition in the native project Markdown editor only.
   * Continu keeps its existing context menu and editor behavior. */
  registerLayoutDirectiveContextMenu(): void {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!(view instanceof MarkdownView) || !view.file || view.file.extension !== "md") return;
        if (!isFileInsideProject(view.file, this.getProjectFolder())) return;
        const context = resolveLayoutDirectiveEditorContext(editor, this._lastContextMenuCoords);
        if (!context) return;
        const file = view.file;
        const root = this.getProjectFolder();
        if (!root) return;
        const text = editor.getValue();
        const nestedImage = Boolean(context.nestedImage);
        const paragraph = !nestedImage && isOrdinaryLayoutParagraph(text, context.block);
        const image = !nestedImage && context.block.kind === "image";
        const questionsBlock = !nestedImage && context.block.role === "questions" && Boolean(context.blockAnswerAnchor);
        const questionAnchor = context.question
          ? createSourceAnchor(text, context.question.anchor.startOffset, context.question.anchor.endOffset) || undefined
          : undefined;
        const target: DocumentLayoutTarget = nestedImage
          ? { nestedImageAnchor: context.nestedImage!.anchor }
          : {
            paginationAnchor: context.block.anchor,
            pairPartnerAnchor: context.pairPartnerAnchor,
            paragraphAnchor: paragraph ? context.block.anchor : undefined,
            imageAnchor: image ? context.block.anchor : undefined,
            blockAnswerAnchor: context.blockAnswerAnchor,
            questionAnchor,
          };
        const imageTargetAnchor = target.nestedImageAnchor ?? target.imageAnchor;
        const apply = (mutation: () => Promise<boolean>): Promise<void> => {
          this.layoutDirectiveUpdate = (this.layoutDirectiveUpdate ?? Promise.resolve()).then(async () => {
            if (this.getProjectFolder()?.path !== root.path || !(await mutation())) return;
            await this.refreshDocumentLayoutPageBreaks(file);
            this.app.workspace.getLeavesOfType(VIEW_PREVIEW).forEach((leaf) => { if (leaf.view instanceof PreviewView) void leaf.view.refreshPreview(true); });
            update(await documentLayoutValuesForTarget(this.app, this.settings, root.path, file, editor.getValue(), target));
          }).catch((error: unknown) => { new Notice(error instanceof Error ? error.message : String(error)); });
          return this.layoutDirectiveUpdate;
        };
        const update = buildLayoutDirectiveMenu(menu, !!context.question, {
          pageBreak: () => apply(() => toggleDocumentLayoutPageBreak(this.app, this.settings, root.path, file, editor.getValue(), context.block.anchor)),
          keepWithNext: () => apply(() => toggleDocumentLayoutKeepWithNext(this.app, this.settings, root.path, file, editor.getValue(), context.block.anchor)),
          pairWithNext: () => apply(() => context.pairPartnerAnchor
            ? toggleDocumentLayoutPairWithNext(this.app, this.settings, root.path, file, editor.getValue(), context.block.anchor, context.pairPartnerAnchor)
            : Promise.resolve(false)),
          blockFrame: (frame) => apply(() => applyBlockFrameChange(this.app, this.settings, root.path, file, editor.getValue(), context.block.anchor, frame)),
          property: (patch) => apply(() => applyParagraphLayoutChange(this.app, this.settings, root.path, file, editor.getValue(), context.block.anchor, patch)),
          image: (patch) => apply(() => imageTargetAnchor ? applyImageLayoutChange(this.app, this.settings, root.path, file, editor.getValue(), imageTargetAnchor, patch) : Promise.resolve(false)),
          customImageWidth: (currentWidth) => {
            void promptCustomImageWidthPct(this.app, currentWidth).then((widthPct) => {
              if (widthPct !== null && imageTargetAnchor) void apply(() => applyImageLayoutChange(this.app, this.settings, root.path, file, editor.getValue(), imageTargetAnchor, { widthPct }));
            });
          },
          answer: () => { void this.openLayoutDirectiveModal(editor, file, context); },
          blockAnswers: (value) => apply(() => context.blockAnswerAnchor
            ? applyBlockAnswerChanges(this.app, this.settings, root.path, file, editor.getValue(), context.blockAnswerAnchor, value)
            : Promise.resolve(false)),
          blockAnswersCustom: (mode) => {
            if (!context.blockAnswerAnchor) return;
            void this.openBlockAnswersModal(editor, file, context, mode);
          },
          resetQuestion: () => apply(() => questionAnchor
            ? resetBlockLayoutOverrides(this.app, this.settings, root.path, file, editor.getValue(), { questionAnchor })
            : Promise.resolve(false)),
          reset: () => apply(() => resetBlockLayoutOverrides(
            this.app,
            this.settings,
            root.path,
            file,
            editor.getValue(),
            nestedImage
              ? { nestedImageAnchor: target.nestedImageAnchor }
              : {
                paginationAnchor: target.paginationAnchor,
                paragraphAnchor: target.paragraphAnchor,
                imageAnchor: target.imageAnchor,
                blockAnswerAnchor: target.blockAnswerAnchor,
              },
          )),
        }, { paragraph, image, nestedImage, questionsBlock, pairWithNext: Boolean(!nestedImage && context.pairPartnerAnchor), semanticRole: !nestedImage && Boolean(context.block.role) });
        const ready = documentLayoutValuesForTarget(this.app, this.settings, root.path, file, text, target).then(update).catch((error: unknown) => {
          new Notice(error instanceof Error ? error.message : String(error));
        });
        waitForLayoutMenuState(menu, ready);
      })
    );
  }

  async openLayoutDirectiveModal(editor: { getValue(): string }, file: TFile, context: ReturnType<typeof resolveLayoutDirectiveContext>): Promise<void> {
    if (!context) return;
    const root = this.getProjectFolder();
    if (!root) return;
    const text = editor.getValue();
    const target: DocumentLayoutTarget = {
      questionAnchor: context.question ? createSourceAnchor(text, context.question.anchor.startOffset, context.question.anchor.endOffset) || undefined : undefined,
      paginationAnchor: context.pagination ? context.block.anchor : undefined,
    };
    const values: LayoutDirectiveValues = await documentLayoutValuesForTarget(this.app, this.settings, root.path, file, text, target);
    new LayoutDirectiveModal(this.app, context, values, async (next) => {
      const lines = next.question?.mode === "lines" ? next.question.lines : undefined;
      const amount = next.question?.mode === "space" ? next.question.amount : undefined;
      const unit = next.question?.mode === "space" ? next.question.unit : undefined;
      if (next.question?.mode === "lines" && (lines === undefined || !Number.isInteger(lines) || lines < 0)) { new Notice(t("modal.layoutDirective.linesPositiveInteger")); return; }
      if (next.question?.mode === "space" && (amount === undefined || !Number.isInteger(amount) || amount <= 0 || !unit)) { new Notice(t("modal.layoutDirective.spacePositiveValue")); return; }
      await applyDocumentLayoutChanges(this.app, this.settings, root.path, file, editor.getValue(), target, next);
      await this.refreshDocumentLayoutPageBreaks(file);
      this.app.workspace.getLeavesOfType(VIEW_PREVIEW).forEach((leaf) => { if (leaf.view instanceof PreviewView) void leaf.view.refreshPreview(); });
    }).open();
  }

  async openBlockAnswersModal(
    editor: { getValue(): string },
    file: TFile,
    context: NonNullable<ReturnType<typeof resolveLayoutDirectiveContext>>,
    initialMode: "lines" | "space",
  ): Promise<void> {
    if (!context.blockAnswerAnchor) return;
    const root = this.getProjectFolder();
    if (!root) return;
    const text = editor.getValue();
    const values = await documentLayoutValuesForTarget(this.app, this.settings, root.path, file, text, { blockAnswerAnchor: context.blockAnswerAnchor });
    const current = values.blockAnswers;
    const modalValues: LayoutDirectiveValues = {
      question: {
        mode: initialMode,
        lines: initialMode === "lines" ? (current?.mode === "lines" ? current.lines : 2) : undefined,
        amount: initialMode === "space" ? (current?.mode === "space" ? current.amount : 3) : undefined,
        unit: (current?.mode === "space" ? current.unit : undefined) ?? "lh",
      },
      pagination: false,
    };
    const modalContext = {
      ...context,
      question: { anchor: { start: context.block.start, end: context.block.start, startOffset: context.block.startOffset, endOffset: context.block.endOffset } },
      pagination: false,
    };
    new LayoutDirectiveModal(this.app, modalContext, modalValues, async (next) => {
      const nextQ = next.question;
      if (!nextQ) return;
      let nextValue: BlockAnswerValue;
      if (nextQ.mode === "default") nextValue = { mode: "default" };
      else if (nextQ.mode === "lines") {
        if (nextQ.lines === undefined || !Number.isInteger(nextQ.lines) || nextQ.lines < 0) { new Notice(t("modal.layoutDirective.linesPositiveInteger")); return; }
        nextValue = nextQ.lines === 0 ? { mode: "none" } : { mode: "lines", lines: nextQ.lines };
      } else {
        if (nextQ.amount === undefined || !Number.isInteger(nextQ.amount) || nextQ.amount <= 0 || !nextQ.unit) { new Notice(t("modal.layoutDirective.spacePositiveValue")); return; }
        nextValue = { mode: "space", amount: nextQ.amount, unit: nextQ.unit };
      }
      await applyBlockAnswerChanges(this.app, this.settings, root.path, file, editor.getValue(), context.blockAnswerAnchor!, nextValue);
      await this.refreshDocumentLayoutPageBreaks(file);
      this.app.workspace.getLeavesOfType(VIEW_PREVIEW).forEach((leaf) => { if (leaf.view instanceof PreviewView) void leaf.view.refreshPreview(true); });
    }, t("editorMenu.layout.blockAnswersOfBlock")).open();
  }

  async refreshDocumentLayoutPageBreaks(file: TFile): Promise<void> {
    const root = this.getProjectFolder();
    if (!root) return;
    setDocumentLayoutPageBreakAnchors(file.path, await pageBreakAnchorsForFile(this.app, this.settings, root.path, file));
  }

  registerDocumentLayoutPageBreakSync(): void {
    const refresh = (file: TFile | null): void => { if (file) void this.refreshDocumentLayoutPageBreaks(file); };
    this.registerEvent(this.app.workspace.on("file-open", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => {
      const file = this.app.workspace.getActiveFile();
      refresh(file);
    }));
  }

  /* ---------- Annotations de relecture (surlignage éditeur, lot 3) ----------
     Stockage/ancrage : services/annotations.ts (lot 1). Décorations
     CodeMirror : utils/cm-annotation-highlighter.ts (lot 2). Logique métier
     (création/modification/suppression, résolution du contexte du menu,
     rafraîchissement) : services/annotation-editor-controller.ts
     (AnnotationEditorController, voir le getter `annotationEditor`
     ci-dessus) — main.ts ne garde ici que le CÂBLAGE Obsidian : commande
     palette, événement `editor-menu`, wrappers de compatibilité pour les
     contrats de vue existants (NotesView, DocxReviewView) et les tests
     ciblés. Jamais une seconde implémentation métier ici. */

  /** Wrapper mince — voir `AnnotationEditorController#annotationCmView`.
   * Conservé sur le plugin : utilisé directement par
   * `createNativeReviewThread` (relecture native, hors périmètre de ce
   * contrôleur) et par des tests ciblés. */
  annotationCmView(editor: FeuilletsEditorSurface | null) {
    return this.getAnnotationEditor().annotationCmView(editor);
  }

  /** Wrapper mince — voir `AnnotationEditorController#canAnnotateSelection`. */
  canAnnotateSelection(): boolean {
    return this.getAnnotationEditor().canAnnotateSelection();
  }

  registerAnnotationCommands(): void {
    this.addCommand({
      id: "add-annotation",
      name: t("main.cmd.addAnnotation"),
      checkCallback: (checking) => {
        if (!this.canAnnotateSelection()) return false;
        if (!checking) void this.createAnnotationFromSelection();
        return true;
      },
    });
  }

  async readCrossReferenceContent(file: TFile): Promise<string> {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active?.file?.path === file.path && active.getMode() === "source") return active.editor.getValue();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path && leaf.view.getMode() === "source") return leaf.view.editor.getValue();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SCRIVENINGS)) {
      if (!(leaf.view instanceof ScriveningsView)) continue;
      const segment = leaf.view.getSegmentByPath(file.path);
      if (segment && leaf.view.isCrossReferenceFileDirty(file.path)) return segment.frontmatter + segment.body;
    }
    return this.app.vault.read(file);
  }

  registerCrossReferenceCommand(): void {
    this.addCommand({
      id: "cross-reference",
      name: t("xref.command"),
      checkCallback: (checking) => {
        const continuous = this.app.workspace.getActiveViewOfType(ScriveningsView);
        const context = continuous?.resolveCursorEditorContext();
        const continuousEditor = continuous?.editorView;
        const native = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!continuous && native?.getMode() !== "source") return false;
        const file = context?.file ?? native?.file;
        const scope = continuous ? continuous.compileScope : file ? crossReferenceBoundaryScope(this.app, this.settings, file, this.getWorkspaceFolder?.() ?? null) : null;
        if (!file || !scope || (continuous && !context)) return false;
        if (!checking) {
          const editor = continuousEditor && context
            ? new ScriveningsSegmentEditorAdapter(continuousEditor, file.path, (path) =>
              continuous?.editorView === continuousEditor ? continuous.getSegmentByPath(path) : null)
            : native?.editor;
          if (!editor) return false;
          const controller = new CrossReferenceEditorController({
            app: this.app, getSettings: () => this.settings, getLocale,
            getWorkspaceFolder: () => this.getWorkspaceFolder?.() ?? null,
            chooseTarget: (targets) => chooseCrossReferenceTarget(this.app, targets),
            chooseMode: (modes) => chooseCrossReferenceMode(this.app, modes),
            notify: (message) => { new Notice(message); },
            changed: () => notifyCrossReferenceEditors(this.app),
          });
          void controller.insert(editor, file, scope, async (target) => {
            const segment = continuous?.getSegmentByPath(target.path);
            return segment && continuous?.isCrossReferenceFileDirty(target.path)
              ? segment.frontmatter + segment.body : this.readCrossReferenceContent(target);
          }, () => continuous ? this.app.workspace.getActiveViewOfType(ScriveningsView) === continuous
            && continuous.editorView === continuousEditor && continuous.compileScope !== null && compileScopesEqual(scope, continuous.compileScope)
            && continuous.resolveCursorEditorContext()?.file === file
            : this.app.workspace.getActiveViewOfType(MarkdownView) === native && native?.file === file && native.editor === editor && native.getMode() === "source");
        }
        return true;
      },
    });
  }

  /** Le bloc Feuillets du menu contextuel de l'éditeur : sous-menu
   *  « Annotation » (style/couleur/commentaire, actions désactivées sans
   *  sélection, jamais d'annotation vide) puis « Noter une idée » (même flux
   *  que la commande Carnet existante). Le sous-menu n'apparaît que dans un
   *  feuillet du Manuscrit ; « Noter une idée » dès qu'un projet existe. */
  /** Dernier point ÉCRAN d'un clic droit, capturé en phase CAPTURE sur le
   * document — donc TOUJOURS avant que l'événement `editor-menu` d'Obsidian
   * ne serve à construire le menu. Nécessaire parce qu'un clic droit ne
   * déplace pas le curseur de l'éditeur et qu'`editor-menu` ne transporte
   * aucun événement souris : sans cela, « Ajouter une note de présentation »
   * décrirait l'ancienne position du curseur, et non le titre/l'image/le
   * callout réellement visé (voir AnnotationEditorController). */
  _lastContextMenuCoords: { x: number; y: number } | null = null;
  _lastContextMenuTarget: EventTarget | null = null;

  registerAnnotationContextMenu(): void {
    this.registerDomEvent(document, "contextmenu", (event: MouseEvent) => {
      this._lastContextMenuCoords = { x: event.clientX, y: event.clientY };
      this._lastContextMenuTarget = event.target;
    }, true);
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!(view instanceof MarkdownView) || !view.file) return;
        if (toManuscriptRelativePath(this.app, this.settings, view.file) !== null) {
          // CORRECTIF (StateField comme source de vérité) : le contrôleur
          // résout lui-même le contexte (existing/selection/none) à partir
          // du `annotationHighlightField` déjà monté — jamais recalculé au
          // clic, jamais annotations.json, jamais de cache miroir.
          this.getAnnotationEditor().addContextMenuItem(menu, editor, view.file, {
            pointerCoordinates: this._lastContextMenuCoords,
          });
        }
        if (this.getProjectFolder()) {
          menu.addItem((item) =>
            item.setTitle(t("editorMenu.captureIdea")).setIcon("pen-line").onClick(() => this.openCaptureIdeaModal())
          );
        }
      })
    );
  }

  /** Context menu items for external and internal PDF links inside Source sheets
   * (standard Markdown editor via `editor-menu`, rendered external links via `url-menu`,
   * and rendered internal links via `file-menu`). */
  registerExternalPdfLinkContextMenus(): void {
    const externalLinkFromTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return null;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      const href = anchor?.getAttribute("href");
      return href ? extractExternalPdfLinkFromUrl(href) : null;
    };
    const internalLinkFromTarget = (target: EventTarget | null, sourcePath: string) => {
      if (!(target instanceof HTMLElement)) return null;
      const anchor = target.closest<HTMLElement>("a.internal-link, a[data-href]");
      const href = anchor?.getAttribute("data-href") ?? anchor?.getAttribute("href");
      return href ? resolveInternalPdfLink(this.app, href, sourcePath) : null;
    };
    this.registerEvent(
      this.app.workspace.on("url-menu", (menu, url) => {
        const service = this.getExternalResearch();
        if (!service) return;
        const link = extractExternalPdfLinkFromUrl(url);
        if (!link) return;
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        const file = activeView?.file;
        if (!file || !isExternalSourceSheet(file, externalSourceFolders(this.app, this.settings))) return;
        addExternalPdfLinkMenuItems(menu, this.app, service, link, {
          sheet: file,
          sheetLeaf: activeView.leaf,
          anchorEl: activeView.contentEl,
          anchorPoint: this._lastContextMenuCoords,
        });
      })
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, targetFile) => {
        if (!(targetFile instanceof TFile) || targetFile.extension.toLowerCase() !== "pdf") return;
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        const sheet = activeView?.file;
        if (!sheet || !isExternalSourceSheet(sheet, externalSourceFolders(this.app, this.settings))) return;
        const targetNode = this._lastContextMenuTarget;
        if (!(targetNode instanceof Node) || !activeView.contentEl.contains(targetNode)) return;
        const domMatch = internalLinkFromTarget(targetNode, sheet.path);
        const subpath = domMatch && domMatch.file.path === targetFile.path ? domMatch.subpath : "";
        addInternalPdfLinkMenuItem(menu, this.app, { file: targetFile, subpath }, {
          sheet,
          sheetLeaf: activeView.leaf,
        });
      })
    );
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        const file = info.file;
        if (!file || !isExternalSourceSheet(file, externalSourceFolders(this.app, this.settings))) return;
        const cursor = editor.getCursor();
        const lineText = editor.getLine(cursor.line);
        const mdView = info instanceof MarkdownView ? info : this.app.workspace.getActiveViewOfType(MarkdownView);
        const sheetLeaf = mdView?.file?.path === file.path ? mdView.leaf : undefined;

        const service = this.getExternalResearch();
        if (service) {
          const extLink = externalLinkFromTarget(this._lastContextMenuTarget)
            ?? extractExternalPdfLinkAtOffset(lineText, cursor.ch);
          if (extLink) {
            addExternalPdfLinkMenuItems(menu, this.app, service, extLink, {
              sheet: file,
              sheetLeaf,
              anchorEl: mdView?.contentEl ?? null,
              anchorPoint: this._lastContextMenuCoords,
            });
            return;
          }
        }

        const internalLink = internalLinkFromTarget(this._lastContextMenuTarget, file.path)
          ?? extractInternalPdfLinkAtOffset(this.app, lineText, cursor.ch, file.path);
        if (internalLink) {
          addInternalPdfLinkMenuItem(menu, this.app, internalLink, { sheet: file, sheetLeaf });
        }
      })
    );
  }

  /** Automatic storage of images pasted into a normal Markdown sheet of the
   * active project — registration/wiring only, the actual resolution and
   * write logic lives in services/image-resources.ts. Native `editor-paste`
   * event (never a global DOM listener): `preventDefault()` is called only
   * once eligibility (project file, not under `_Feuillets/`) and at least
   * one clipboard image item are both confirmed synchronously — a text-only
   * or out-of-project paste always falls through to Obsidian's own
   * handling untouched. Scrivenings/Continu never fires this event (it owns
   * its own CodeMirror `EditorView`, not an Obsidian `Editor`), so its
   * clipboard handling (scriveningsCopy/Cut/Paste) is unaffected. */
  registerPastedImageHandling(): void {
    this.registerEvent(
      this.app.workspace.on("editor-paste", (evt, editor, info) => {
        if (evt.defaultPrevented) return; // another handler already processed this paste
        const file = info.file;
        if (!isEligiblePasteTarget(this.app, this.settings, file) || !hasPastedImageItems(evt.clipboardData)) return;
        evt.preventDefault();
        void handleEditorImagePaste(this.app, this.settings, evt.clipboardData, editor, file);
      })
    );
  }

  /** Add/edit/remove-caption commands on a standalone local image embed
   * under the cursor, in a normal Feuillets Markdown sheet — registration/
   * wiring only, eligibility and text generation both live in
   * services/image-caption-actions.ts. Native `editor-menu`, same pattern
   * as `registerFootnoteContextMenu`; the three items are entirely absent
   * (not just disabled) unless the current line is a lone local image
   * embed belonging to the active project. */
  registerImageCaptionContextMenu(): void {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        const file = info.file;
        if (!file || file.extension !== "md") return;
        const line = lineAtEditorContext(editor, this._lastContextMenuCoords);
        const context = imageCaptionLineContext(this.app, this.settings, file, editor.getLine(line));
        if (!context) return;
        menu.addSeparator();
        if (!context.hasCaption) {
          menu.addItem((item) =>
            item.setTitle(t("editorMenu.addImageCaption")).setIcon("image-plus").onClick(async () => {
              const caption = await promptText(this.app, t("modal.imageCaption.addTitle"), "");
              if (caption === null || !caption.trim()) return;
              const result = addImageCaption(context.parsed, caption.trim());
              if (!result.ok) {
                new Notice(t("main.notice.imageCaptionWouldLoseSize"));
                return;
              }
              editor.setLine(line, result.markdown);
            })
          );
        } else {
          menu.addItem((item) =>
            item.setTitle(t("editorMenu.editImageCaption")).setIcon("image-plus").onClick(async () => {
              const caption = await promptText(this.app, t("modal.imageCaption.editTitle"), context.parsed.caption || "");
              if (caption === null || !caption.trim()) return;
              editor.setLine(line, editImageCaption(context.parsed, caption.trim()));
            })
          );
          menu.addItem((item) =>
            item.setTitle(t("editorMenu.removeImageCaption")).setIcon("image-minus").onClick(() => {
              editor.setLine(line, removeImageCaption(context.parsed));
            })
          );
        }
      })
    );
  }

  /* ---------- Réorganisation des paragraphes (LOT 1) ----------
     src/utils/paragraph-reorder-core.ts porte le moteur pur (résolution
     des blocs Markdown, plan de déplacement) ; src/utils/cm-paragraph-
     reorder.ts porte le StateField de mode et le ViewPlugin (Pointer
     Events, décorations, dispatch) — réutilisé tel quel par Continu (voir
     cm-scrivenings.ts, scriveningsExtensions). Ici : uniquement la
     résolution de l'EditorView cible et le toggle de mode — jamais une
     seconde logique de déplacement. */

  /** L'EditorView CodeMirror compatible avec le mode « Réorganiser le
   * texte », ou `null` si aucune vue pertinente n'est active : un
   * MarkdownView dont le fichier appartient au Manuscrit du projet actif,
   * sinon le Continu CENTRAL (`getCentralContinuView`) s'il est ouvert.
   * Jamais un Markdown hors du projet Feuillets (§33 du contrat). */
  paragraphReorderTargetView(): ParagraphReorderViewLike | null {
    const markdownView = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (markdownView?.file && toManuscriptRelativePath(this.app, this.settings, markdownView.file) !== null) {
      const cm = (markdownView.editor as unknown as Record<string, unknown>).cm;
      if (cm) return cm as ParagraphReorderViewLike;
    }
    const continu = this.getCentralContinuView();
    if (continu?.editorView) return continu.editorView as unknown as ParagraphReorderViewLike;
    return null;
  }

  /** Commande palette « Réorganiser le texte » : bascule le mode
   * TEMPORAIRE de l'EditorView cible — sans cible valide, la commande est
   * proprement absente de la palette (checkCallback), aucune Notice. */
  registerParagraphReorderCommand(): void {
    this.addCommand({
      id: "toggle-paragraph-reorder",
      name: t("main.cmd.toggleParagraphReorder"),
      checkCallback: (checking) => {
        const view = this.paragraphReorderTargetView();
        if (!view) return false;
        if (!checking) toggleParagraphReorderMode(view);
        return true;
      },
    });
  }

  /** Menu contextuel de l'éditeur : ajoute « Réorganiser le texte » — même
   * architecture `editor-menu` que les autres blocs Feuillets (§23),
   * jamais un second système de menu. N'apparaît que dans un MarkdownView
   * du Manuscrit ; le Continu n'a pas de `editor-menu` natif ici — la
   * commande palette reste son point d'entrée. */
  registerParagraphReorderContextMenu(): void {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!(view instanceof MarkdownView) || !view.file) return;
        if (toManuscriptRelativePath(this.app, this.settings, view.file) === null) return;
        menu.addItem((item) =>
          item
            .setTitle(t("editorMenu.reorderParagraphs"))
            .setIcon("move-vertical")
            .onClick(() => {
              const cm = (editor as unknown as Record<string, unknown>).cm;
              if (cm) toggleParagraphReorderMode(cm as ParagraphReorderViewLike);
            })
        );
      })
    );
  }

  registerFormattingMarksContextMenu(): void {
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, view) => {
      if (!(view instanceof MarkdownView) || view.getMode() !== "source" || view.file?.extension !== "md") return;
      if (!isFileInsideKnownProject(this.app, this.settings, view.file)) return;
      this.addFormattingMarksMenuItem(menu, () => editor.focus());
    }));
  }

  addFormattingMarksMenuItem(menu: Menu, focus: () => void): void {
    menu.addItem((item) => item
      .setTitle(t(this.settings.showFormattingMarks ? "editorMenu.hideFormattingMarks" : "editorMenu.showFormattingMarks"))
      .setIcon("pilcrow")
      .onClick(async () => {
        focus();
        await this.setShowFormattingMarks(!this.settings.showFormattingMarks);
        this.formattingMarksSettingTab?.update();
      }));
  }

  /** Wrapper mince — voir `AnnotationEditorController#createAnnotationFromSelection`
   * (verrou anti-doublon §16-17 y compris). Conservé sur le plugin :
   * commande palette (`registerAnnotationCommands`) et tests ciblés. Le
   * repli explicite sur `this.refreshAnnotationHighlights()` (plutôt que de
   * laisser le contrôleur appliquer son propre repli interne) préserve le
   * comportement MarkdownView historique : cette méthode PLUGIN reste
   * remplaçable/espionnable par les tests existants. */
  createAnnotationFromSelection(
    editorOverride?: FeuilletsEditorSurface,
    fileOverride?: TFile,
    initial?: { style?: AnnotationStyle; color?: AnnotationColor },
    onAnnotationChange: AnnotationChangeCallback = () => this.refreshAnnotationHighlights()
  ): Promise<void> {
    return this.getAnnotationEditor().createAnnotationFromSelection(editorOverride, fileOverride, initial, onAnnotationChange);
  }

  /** Wrapper mince — voir `AnnotationEditorController#applyAnnotationOrUpdate`.
   * Le menu contextuel ne l'appelle plus (voir `registerAnnotationContextMenu`/
   * `showScriveningsContextMenu`) : conservé pour compatibilité (tests ciblés).
   * Même repli explicite que `createAnnotationFromSelection` ci-dessus. */
  applyAnnotationOrUpdate(
    editor: FeuilletsEditorSurface,
    file: TFile,
    style: AnnotationStyle,
    color: AnnotationColor,
    onAnnotationChange: AnnotationChangeCallback = () => this.refreshAnnotationHighlights()
  ): Promise<boolean> {
    return this.getAnnotationEditor().applyAnnotationOrUpdate(editor, file, style, color, onAnnotationChange);
  }

  /** Wrapper mince — voir `AnnotationEditorController#openAnnotationCommentForContext`.
   * Conservé pour compatibilité (§8 du correctif précédent) : le menu
   * contextuel route directement via `addContextMenuItem`, jamais via elle.
   * Même repli explicite que `createAnnotationFromSelection` ci-dessus. */
  openAnnotationCommentForContext(
    editor: FeuilletsEditorSurface,
    file: TFile,
    style: AnnotationStyle,
    color: AnnotationColor,
    onAnnotationChange: AnnotationChangeCallback = () => this.refreshAnnotationHighlights()
  ): Promise<void> {
    return this.getAnnotationEditor().openAnnotationCommentForContext(editor, file, style, color, onAnnotationChange);
  }

  /** Wrapper mince — voir `AnnotationEditorController#openAnnotationEditor`.
   * Conservé sur le plugin : requis par le contrat de vue `NotesView`
   * (NotesViewPlugin, notes-view.ts), le double-clic sur une décoration
   * (`annotationDoubleClickExtension` ci-dessous) et des tests ciblés. */
  openAnnotationEditor(id: string, onChange?: () => void, anchor?: AnchorRect | AnnotationDecorationTarget): Promise<void> {
    return this.getAnnotationEditor().openAnnotationEditor(id, onChange, anchor);
  }

  async openWorkNoteEditor(file: TFile, id: string | null, initialText: string, onChange: () => void, legacy = false, sidebarAnchor?: HTMLElement): Promise<void> {
    const anchor = sidebarAnchor ?? DEFAULT_ANNOTATION_ANCHOR;
    new AnnotationPopover({ parentEl: document.body, anchor, text: initialText, color: "yellow", showColors: false, showStyles: false,
      onSave: async (text) => {
        if (legacy) {
          try {
            await editFrontmatter(this.app, file, (frontmatter) => { frontmatter.notes = text; });
          } catch (error) {
            console.error(`Feuillets: ${file.path}`, error);
            new Notice(`${t("notes.properties.saveFailed", { key: "notes" })}\n${text}`, 0);
            return;
          }
        }
        else if (id) await updateWorkNote(this.app, this.settings, id, text);
        else { const relative = toManuscriptRelativePath(this.app, this.settings, file); if (relative !== null) await addWorkNote(this.app, this.settings, relative, text); }
        onChange();
      },
      onDelete: legacy ? undefined : async () => { if (id) await deleteWorkNote(this.app, this.settings, id); onChange(); },
    }).open();
  }

  /** Wrapper mince — voir `AnnotationEditorController#refreshActiveHighlights`.
   * Conservé sous ce nom : requis par le contrat de vue `NotesView`
   * (NotesViewPlugin, notes-view.ts) et par des tests ciblés. */
  refreshAnnotationHighlights(): Promise<void> {
    return this.getAnnotationEditor().refreshActiveHighlights();
  }

  /** Événements Workspace déjà utilisés ailleurs dans main.ts pour ce genre
   * de resynchronisation (voir registerStatusBar, registerLiveTypography) —
   * pas d'écoute "editor-change" ici : ce serait un scan à chaque frappe,
   * inutile puisque CodeMirror mappe déjà les décorations existantes. La
   * gestion de plusieurs panneaux ouverts simultanément reste au lot 5.
   * CORRECTIF (suppression du cache) : plus de préchargement — le
   * contrôleur lit directement le StateField déjà monté, jamais un cache
   * miroir susceptible de désynchroniser du refresh qui suit. */
  registerAnnotationHighlightSync(): void {
    const refresh = () => void this.refreshAnnotationHighlights();
    this.registerEvent(this.app.workspace.on("file-open", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
  }

  /** Titre d'onglet propre pour la colonne comparée d'une Comparison — jamais
   * un renommage du fichier réel, seulement l'en-tête affiché (même
   * mécanisme que `nativeReviewWorkingTitles`, voir `patchTabTitles`).
   * `title: null` efface l'entrée : appelé à la fermeture de la comparaison. */
  setComparisonDisplayTitle(path: string, title: string | null): void {
    if (title) comparisonDisplayTitles.set(path, title); else comparisonDisplayTitles.delete(path);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) this.refreshTabHeaderFor(file);
  }

  /** Synchronise les propositions reçues dans chaque working ouvert. Les widgets
   * CodeMirror ne sont jamais écrits dans le Markdown et le reviewer ne voit
   * pas ses propres modifications comme un faux diff. */
  async refreshNativeReviewDecorations(): Promise<void> {
    let sessions: Awaited<ReturnType<typeof listNativeReviewSessions>>;
    try { sessions = await listNativeReviewSessions(this.app, this.settings); } catch { return; }
    nativeReviewWorkingTitles.clear(); for (const entry of sessions) for (const document of entry.session?.documents ?? []) if (document.localSourcePath) nativeReviewWorkingTitles.set(document.localSourcePath, document.title);
    this.refreshAllTabHeaders();
    const context = this.nativeReviewEditorContext;
    const entry = context ? sessions.find((item) => item.session?.reviewId === context.reviewId && item.location.sessionsRootPath === context.location.sessionsRootPath) : null;
    const session = entry?.session;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as MarkdownView;
      const path = view.file?.path;
      const cm = this.annotationCmView(view.editor);
      if (!path || !cm) continue;
      const reviewDocument = session?.documents.find((document) => document.localSourcePath === path);
      if (!session || !reviewDocument || session.status === "completed") { clearNativeReviewThreadHighlights(cm); continue; }
      try { const threads = (await loadNativeReviewThreads(this.app, session.reviewId, entry.location)).threads.filter((thread) => thread.documentId === reviewDocument.documentId && thread.status === "open"); applyNativeReviewThreadHighlights(cm, threads.map((thread) => ({ ...thread, reviewId: session.reviewId })), view.editor.getValue()); } catch { clearNativeReviewThreadHighlights(cm); }
    }
  }

  registerNativeReviewHighlightSync(): void {
    const refresh = () => { this.closeNativeReviewThreadPopover(); void this.refreshNativeReviewDecorations(); };
    this.registerEvent(this.app.workspace.on("file-open", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
    this.registerEvent(this.app.vault.on("modify", (file) => { if (!isRewriteHistoryPath(file.path)) refresh(); }));
  }

  registerNativeReviewContextMenu(): void {
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, view) => {
      if (!(view instanceof MarkdownView) || !view.file || !editor.somethingSelected()) return;
      void listNativeReviewSessions(this.app, this.settings).then((sessions) => {
        const session = sessions.map((item) => item.session).find((candidate) => candidate?.localRole === "reviewer" && candidate.status === "active" && !currentReviewRound(candidate).sent && currentReviewRound(candidate).received && candidate.documents.some((document) => document.localSourcePath === view.file?.path));
        if (!session) return;
        menu.addItem((item) => item.setTitle(t("nativeReview.editorMenu.comment")).setIcon("highlighter").onClick(() => void this.createNativeReviewThread(session.reviewId, view, editor)));
      }).catch(() => undefined);
    }));
  }

  async createNativeReviewThread(reviewId: string, view: MarkdownView, editor: Editor): Promise<void> {
    const sessions = await listNativeReviewSessions(this.app, this.settings); const entry = sessions.find((item) => item.session?.reviewId === reviewId); const session = entry?.session;
    const documentInfo = session?.documents.find((document) => document.localSourcePath === view.file?.path); if (!session || !documentInfo) return;
    const start = editor.posToOffset(editor.getCursor("from")); const end = editor.posToOffset(editor.getCursor("to")); if (start === end) return;
    const anchor = this.annotationCmView(editor) && coordsAtOffset(this.annotationCmView(editor), end) || DEFAULT_ANNOTATION_ANCHOR;
    new AnnotationPopover({ parentEl: document.body, anchor, text: "", color: "yellow", onSave: async (text, color, style) => { await addNativeReviewThread(this.app, reviewId, documentInfo.documentId, start, end, text, { color, style }, entry?.location); await this.refreshNativeReviewDecorations(); } }).open();
  }

  setNativeReviewEditorContext(context: { reviewId: string; location: NativeReviewStorageLocation; documentId?: string } | null): void {
    this.closeNativeReviewThreadPopover(); this.nativeReviewEditorContext = context; void this.refreshNativeReviewDecorations();
  }
  clearNativeReviewEditorContext(): void { this.setNativeReviewEditorContext(null); }
  closeNativeReviewThreadPopover(): void { this.activeNativeReviewThreadPopover?.close(); this.activeNativeReviewThreadPopover = null; document.querySelectorAll(".cm-native-review-thread-active").forEach((element) => element.removeClass("cm-native-review-thread-active")); }

  async openNativeReviewThread(threadId: string, target: { getBoundingClientRect?(): AnchorRect; getAttribute(name: string): string | null }): Promise<void> {
    const context = this.nativeReviewEditorContext; if (!context) return;
    const sessions = await listNativeReviewSessions(this.app, this.settings);
    for (const entry of sessions) { const session = entry.session; if (!session || session.reviewId !== context.reviewId || entry.location.sessionsRootPath !== context.location.sessionsRootPath) continue; const threads = await loadNativeReviewThreads(this.app, session.reviewId, entry.location); const thread = threads.threads.find((candidate) => candidate.threadId === threadId); if (!thread) continue; const names = new Map(session.participants.map((person) => [person.id, person.name])); this.closeNativeReviewThreadPopover(); document.querySelectorAll(`[data-native-review-thread-id="${CSS.escape(threadId)}"]`).forEach((element) => element.addClass("cm-native-review-thread-active")); const popover = new NativeReviewThreadPopover({ parentEl: document.body, anchor: target, thread, names, readOnly: session.localRole !== "author" || session.status !== "active", onHandled: async () => { await setNativeReviewThreadResolved(this.app, session.reviewId, threadId, true, entry.location); this.closeNativeReviewThreadPopover(); await this.refreshNativeReviewDecorations(); } }); this.activeNativeReviewThreadPopover = popover; popover.open(); return; }
  }

  async maybeAutoInitializeResearchFile(file) {
    if (!(file instanceof TFile) || file.extension !== "md" || file.stat.size > 0) return;
    const researchRoot = this.getResearchRoot();
    if (!researchRoot) return;
    if (!file.path.startsWith(researchRoot.path + "/")) return;
    const rf = RESEARCH_FOLDERS;
    const parentName = file.parent ? file.parent.name : "";
    let sectionKey = "";
    if (matchesResearchLabel(rf, "sources", parentName)) sectionKey = "sources";
    else if (matchesResearchLabel(rf, "bibliographie", parentName)) sectionKey = "bibliographie";
    else if (matchesResearchLabel(rf, "personnages", parentName)) sectionKey = "personnages";
    else if (matchesResearchLabel(rf, "lieux", parentName)) sectionKey = "lieux";
    else if (matchesResearchLabel(rf, "codex", parentName)) sectionKey = "codex";
    else if (matchesResearchLabel(rf, "glossaire", parentName)) sectionKey = "glossaire";
    else if (matchesResearchLabel(rf, "evenements", parentName)) sectionKey = "evenements";
    if (!sectionKey) return;
    const opLocale = getLocale();
    const template = await getResearchTemplate(this.app, this.settings, sectionKey, file.basename, opLocale);
    if (template) {
      try {
        await this.app.vault.modify(file, template);
      } catch (err) {
        console.error("Feuillets: Failed to auto-initialize file:", err);
      }
    }
  }

  private externalResearch?: ExternalResearch;

  getExternalResearch(): ExternalResearch | undefined {
    if (Platform.isMobile || typeof window === "undefined") return undefined;
    const host = window as ExternalWindow;
    if (!host.showDirectoryPicker || !host.indexedDB) return undefined;
    return this.externalResearch ??= new ExternalResearch(host.indexedDB, this.app.vault.getName());
  }

  onunload() {
    unloadedPlugins.add(this);
    disposeAllExternalPdfResources();
    this.externalResearch?.dispose();
    disposePdfExports(this.app);
    void this.rewriteHistory?.dispose();
    this._searchReplaceBar?.close();
    this.globalSearchReplace?.invalidateContext();
    if (this._mindmapDecorationFrame !== undefined) {
      window.cancelAnimationFrame(this._mindmapDecorationFrame);
      this._mindmapDecorationFrame = undefined;
    }
    if (this._groupDecorationFrame !== undefined) {
      window.cancelAnimationFrame(this._groupDecorationFrame);
      this._groupDecorationFrame = undefined;
    }
    this.carnetLifecycle?.cleanup();
    // Une comparaison ouverte tient des décorations et un verrou de lecture
    // seule sur deux vrais éditeurs : ils doivent redevenir ordinaires même
    // si le plugin part sans passer par la fermeture normale.
    void closeFeuilletsComparison();
    comparisonDisplayTitles.clear();
    window.clearTimeout(this._refreshTimer);
    window.clearTimeout(this._statusTimer);
    window.clearTimeout(this._concTimer);
    this.stopJournalStatsForUnload();
    document.body.removeClass("feuillets-indent");
    document.body.removeClass("feuillets-concentration");
    this.removeConcentrationCounter();
    if (this._escHandler) document.removeEventListener("keydown", this._escHandler);
    document.body.removeClass("feuillets-lignesvides-invisible");
    document.body.removeClass("feuillets-lignesvides-reduit");
    document.body.removeClass("feuillets-cesure");
    document.body.removeClass("feuillets-writing-colors");
    document.body.style.removeProperty("--feuillets-writing-background");
    document.body.style.removeProperty("--feuillets-writing-text");
    if (this._originalGetDisplayText) {
      /* Ne restaurer QUE si le prototype porte encore notre patch. Un autre
         plugin ayant patché après nous a enveloppé le nôtre : écraser avec
         notre « original » supprimerait le sien au passage. Dans ce cas on
         laisse la chaîne en place — notre patch reste appelé mais retombe
         toujours sur l'original, donc inoffensif. */
      if (MarkdownView.prototype.getDisplayText === this._patchedGetDisplayText) {
        MarkdownView.prototype.getDisplayText = this._originalGetDisplayText;
        this._originalGetDisplayText = null;
        this._patchedGetDisplayText = null;
      }
      /* Si on n'a PAS pu se retirer, on garde `_originalGetDisplayText` :
         notre patch est encore appelable via la chaîne du plugin qui nous
         enveloppe, et il s'en sert comme repli. */
    }
    if (this.cslCitationHost) {
      this.cslCitationHost.dispose();
      this.cslCitationHost = null;
    }
    this.refreshAllTabHeaders();
  }

  refreshCitationRendering(): void {
    notifyCrossReferenceEditors(this.app);
    this.cslCitationHost?.invalidateAllResources();
    wakeAllPandocCitationCatalogViews();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PREVIEW)) {
      if (leaf.view instanceof PreviewView) void leaf.view.refreshPreview();
    }
  }

  patchTabTitles() {
    const getPlugin = (): FeuilletsPlugin => this;
    /* Garde contre un double appel : sans elle, le second capturerait NOTRE
       patch comme « original », et l'appel de repli en fin de fonction
       bouclerait indéfiniment. */
    if (this._originalGetDisplayText) return;
    /* Référence à une méthode non liée, volontaire : on mémorise
       l'implémentation d'origine pour la restaurer dans onunload et pour
       l'appeler en repli — elle sera toujours invoquée via .call(this).
       getDisplayText() utilise réellement `this` (this.file côté vue) : lui
       annoter `this: void` mentirait sur son comportement. Ni flèche (on
       n'écrit pas cette fonction, on récupère celle du prototype) ni bind()
       (il n'y a pas encore d'instance de vue précise à laquelle s'attacher
       ici) ne s'appliquent sans changer le comportement. */
    this._originalGetDisplayText = markdownDisplayTextMethod();
    this._patchedGetDisplayText = function (this: MarkdownView): string {
      try {
        if (this.file) {
          const comparisonTitle = comparisonDisplayTitles.get(this.file.path);
          if (comparisonTitle) return comparisonTitle;
          const reviewTitle = nativeReviewWorkingTitles.get(this.file.path);
          if (reviewTitle) return reviewTitle;
          const fm = getPlugin().fmOf(this.file);
          const raw = fm && fm.short_title;
          const short = raw ? String(raw).trim() : "";
          if (short) {
            const versionLabel = getPlugin().versionLabelForFile(this.file);
            return versionLabel ? `${versionLabel}-${short}` : short;
          }
        }
      } catch {
        /* Silence délibéré, contrairement aux catches métier : on est sur le
           rendu d'en-tête d'onglet, appelé à chaque affichage. Y logger
           inonderait la console, et le repli ci-dessous est déjà le
           comportement correct (titre Obsidian par défaut). */
      }
      const fallback: MarkdownDisplayTextMethod = getPlugin()._originalGetDisplayText ?? markdownDisplayTextMethod();
      const displayText: unknown = fallback.call(this);
      return typeof displayText === "string" ? displayText : "";
    };
    MarkdownView.prototype.getDisplayText = this._patchedGetDisplayText;
    this.registerEvent(this.app.metadataCache.on("changed", (file) => this.refreshTabHeaderFor(file)));
    this.app.workspace.onLayoutReady(() => this.refreshAllTabHeaders());
  }

  refreshTabHeaderFor(file: TFile): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as MarkdownView;
      const leafWithHeader = leaf as LeafWithHeaderUpdate;
      if (view?.file?.path === file.path && typeof leafWithHeader.updateHeader === "function") {
        try { leafWithHeader.updateHeader(); } catch { /* leaf.updateHeader() est une API interne non documentee : si elle disparait, l'onglet garde son titre par defaut */ }
      }
    }
  }

  refreshAllTabHeaders(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const leafWithHeader = leaf as LeafWithHeaderUpdate;
      if (typeof leafWithHeader.updateHeader === "function") {
        try { leafWithHeader.updateHeader(); } catch { /* idem : rafraichir l'en-tete d'onglet est cosmetique, jamais bloquant */ }
      }
    }
  }

  updateParagraphFocus(editor: Editor): void {
    if (!this.concentrationActive || this.settings.concentrationUnit === "line") return;
    const cm = (editor as EditorWithCM).cm;
    if (!cm || !cm.dom || typeof cm.domAtPos !== "function") return;
    const cur = editor.getCursor().line;
    let start = cur;
    let end = cur;
    while (start > 0 && editor.getLine(start - 1).trim() !== "") start--;
    const last = editor.lastLine();
    while (end < last && editor.getLine(end + 1).trim() !== "") end++;
    if (this._paraEls) {
      for (const el of this._paraEls) el.classList.remove("feuillets-para-active");
    }
    this._paraEls = [];
    for (let ln = start; ln <= end; ln++) {
      try {
        const offset = editor.posToOffset({ line: ln, ch: 0 });
        const result = cm.domAtPos(offset);
        if (!result) continue;
        let node: Node | null = result.node;
        while (node && node.nodeType === 3) node = node.parentNode;
        const lineEl = node instanceof Element ? node.closest(".cm-line") : null;
        if (lineEl instanceof HTMLElement) {
          lineEl.classList.add("feuillets-para-active");
          this._paraEls.push(lineEl);
        }
      } catch { /* on parcourt le DOM interne de CodeMirror : un changement de structure ne doit pas casser le mode concentration */ }
    }
  }

  async updateConcentrationCounter(editor: Editor | undefined): Promise<void> {
    if (!this.concentrationActive || !this.settings.concentrationCounter) return;
    const file = this.app.workspace.getActiveFile();
    if (!file) return;
    if (!this._concCounterEl) {
      this._concCounterEl = document.body.createDiv({ cls: "feuillets-conc-counter" });
    }
    const text = editor ? editor.getValue() : await this.app.vault.cachedRead(file);
    const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "");
    const wc = countWords(body);
    const fm = this.fmOf(file);
    const g = parseInt(String(fm.goal), 10);
    const goal = isNaN(g) ? workspaceWordGoalDefault(this.app, this.settings, file.parent) : g;
    this._concCounterEl.setText(goal > 0 ? `${wc} / ${goal}` : String(wc));
    const tol = workspaceTolerance(this.app, this.settings, file.parent);
    this._concCounterEl.removeClass("feuillets-status-hit");
    this._concCounterEl.removeClass("feuillets-status-over");
    if (goal > 0) {
      if (wc >= goal - tol && wc <= goal + tol) this._concCounterEl.addClass("feuillets-status-hit");
      else if (wc > goal + tol) this._concCounterEl.addClass("feuillets-status-over");
    }
  }

  removeConcentrationCounter() {
    if (this._concCounterEl) {
      this._concCounterEl.remove();
      this._concCounterEl = null;
    }
  }

  toggleConcentration() {
    try {
      this.concentrationActive = !this.concentrationActive;
      if (this.concentrationActive) {
        try {
          this._savedLeft = this.app.workspace.leftSplit.collapsed;
          this._savedRight = this.app.workspace.rightSplit.collapsed;
          this.app.workspace.leftSplit.collapse();
          this.app.workspace.rightSplit.collapse();
        } catch { /* leftSplit/rightSplit absents sur mobile : la concentration s'active quand meme, sans replier de panneau */ }
        const S = this.settings;
        document.body.style.setProperty("--feuillets-dim-opacity", `${(S.dimOpacity || 35) / 100}`);
        document.body.style.setProperty("--feuillets-concentration-width", `${S.concentrationWidth || 720}px`);
        document.body.toggleClass("feuillets-focus-paragraph", S.concentrationUnit === "paragraph");
        document.body.toggleClass("feuillets-focus-line", S.concentrationUnit !== "paragraph");
        document.body.addClass("feuillets-concentration");
        const editor = this.app.workspace.activeEditor?.editor;
        if (editor) this.updateParagraphFocus(editor);
        if (!this._escHandler) {
          this._escHandler = (e) => {
            if (e.key === "Escape" && this.concentrationActive) this.toggleConcentration();
          };
          document.addEventListener("keydown", this._escHandler);
        }
        const ed = this.app.workspace.activeEditor?.editor;
        void this.updateConcentrationCounter(ed);
        new Notice(t("main.notice.concentrationModeOn"));
      } else {
        document.body.removeClass("feuillets-concentration");
        this.removeConcentrationCounter();
        window.clearTimeout(this._concTimer);
        if (this._paraEls) {
          for (const el of this._paraEls) el.classList.remove("feuillets-para-active");
          this._paraEls = null;
        }
        try {
          if (!this._savedLeft) this.app.workspace.leftSplit.expand();
          if (!this._savedRight) this.app.workspace.rightSplit.expand();
        } catch { /* idem au retour : si les panneaux n'existent pas, il n'y a rien a redeployer */ }
      }
    } catch (e) {
      console.error("Feuillets : mode concentration", e);
      new Notice(t("main.notice.concentrationModeError"));
    }
  }

  /** Résout Continu comme contexte de travail CENTRAL — la dernière leaf du
   * `rootSplit`, jamais la "vue globalement active" — micro-correctif
   * "typographie après toggle + Maj+clic en Continu". Même patron que
   * `FeuilletsView.activeContinuMembershipView` (feuillets-view.ts) : un
   * clic dans le Binder (sidebar) donne le focus global à la sidebar sans
   * faire perdre Continu comme leaf de travail affichée au centre —
   * `getActiveViewOfType(ScriveningsView)` y retournait donc `null` à tort.
   * Résolution UNIQUE, réutilisée par `isActiveFileInProject()` et
   * `updateStatusBar()` — jamais une seconde logique de résolution.
   * Jamais `getActiveFile()`, jamais `getActiveViewOfType`, jamais le
   * premier résultat de `getLeavesOfType`, jamais un Continu ouvert dans un
   * AUTRE onglet central ou sur un AUTRE projet. */
  getCentralContinuView(): ScriveningsView | null {
    const root = this.getProjectFolder();
    if (!root) return null;
    const workspace = this.app.workspace;
    // Défensif : de nombreux faux `workspace` de tests ne déclarent pas
    // `getMostRecentLeaf` — jamais absent en Obsidian réel.
    if (typeof workspace.getMostRecentLeaf !== "function") return null;
    const leaf = workspace.getMostRecentLeaf(workspace.rootSplit);
    if (!leaf) return null;
    if (typeof leaf.getRoot === "function" && leaf.getRoot() !== workspace.rootSplit) return null;
    const view = leaf.view;
    if (!(view instanceof ScriveningsView)) return null;
    if (!view.compileScope) return null;
    if (!this.isValidEditorialRootPath(view.compileScope.projectRoot)) return null;
    return view;
  }

  /** LOT 4 — panneau Export (barre latérale) : source de vérité pour la
   * portée affichée/exportée quand un Aperçu (Preview) est ouvert — même
   * principe que getCentralContinuView() (Preview lui reste la référence,
   * jamais une seconde copie de portée dans le panneau), mais Preview n'est
   * pas la surface d'édition centrale : n'importe quelle leaf Preview du
   * projet actif convient, pas seulement la plus récemment active. Au
   * maximum le PREMIER Preview dont la portée porte sur ce projet (racine
   * globale ou ouvrage valide) est retourné ; une leaf différée n'est
   * jamais chargée pour cette seule vérification. */
  getCentralPreviewView(): PreviewView | null {
    const root = this.getProjectFolder();
    if (!root) return null;
    const workspace = this.app.workspace;
    if (typeof workspace.getLeavesOfType !== "function") return null;
    for (const leaf of workspace.getLeavesOfType(VIEW_PREVIEW)) {
      if (leaf.isDeferred) continue;
      const view = leaf.view;
      if (!(view instanceof PreviewView)) continue;
      if (!view.compileScope) continue;
      if (!this.isValidEditorialRootPath(view.compileScope.projectRoot)) continue;
      return view;
    }
    return null;
  }

  /**
   * Vide les écritures en attente de TOUTES les vues Continu réellement
   * ouvertes sur `projectRoot` (le scope AFFICHÉ — jamais le scope d'un autre
   * projet, jamais une vue fermée), AVANT l'export. Appelle le
   * `flushPendingWrites()` de chaque vue concernée — qui lui-même appelle le
   * `flush()` EXISTANT de sa session : aucune seconde logique de sauvegarde.
   * Retourne `true` si aucun Continu n'est ouvert sur ce projet ou si tous
   * ont fini sans fichier dirty, `false` dès qu'une vue a échoué à vider son
   * lot (conflit externe ou erreur `Vault.process()` — l'export est alors
   * ABANDONNÉ : des textes locaux non écrits ne doivent jamais être
   * compilés). Ne ferme JAMAIS une vue, ne change JAMAIS de scope ni de
   * projet — un simple vidage. Point d'entrée du hook optionnel
   * `ExportWorkflowPlugin.flushContinuWritesForProject` (export-workflow.ts).
   */
  async flushContinuWritesForProject(projectRoot: string): Promise<boolean> {
    const workspace = this.app.workspace;
    // Défensif : les faux `workspace` de tests ne déclarent pas toujours
    // `getLeavesOfType` — jamais absent en Obsidian réel.
    if (typeof workspace.getLeavesOfType !== "function") return true;
    const leaves = workspace.getLeavesOfType(VIEW_SCRIVENINGS);
    if (leaves.length === 0) return true;
    let allClean = true;
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!(view instanceof ScriveningsView)) continue;
      if (view.compileScope?.projectRoot !== projectRoot) continue;
      if (!(await view.flushPendingWrites())) allClean = false;
    }
    return allClean;
  }

  /** LOT 3 — pont Continu → Preview : transmet un CompileScope déjà résolu
   * par Continu au SEUL Preview déjà ouvert sur ce même projet — jamais de
   * création, activation, révélation ni déplacement de leaf Preview.
   * Continu ne doit JAMAIS ouvrir automatiquement Preview : sans Preview du
   * même projet déjà ouvert, cette méthode ne fait rigoureusement rien.
   * Au maximum le PREMIER Preview pertinent (même racine éditoriale, ou
   * ouvrage descendant — voir previewScopeAccepts) est touché ; tous les
   * autres restent strictement inchangés. */
  async syncExistingPreviewScope(
    scope: CompileScope,
    anchor?: ScriveningsScrollAnchor | null
  ): Promise<void> {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_PREVIEW);
    if (leaves.length === 0) return;

    let target: WorkspaceLeaf | null = null;
    for (const leaf of leaves) {
      const view = leaf.view;
      if (view instanceof PreviewView && previewScopeAccepts(view.compileScope, scope)) {
        target = leaf;
        break;
      }
    }
    if (!target) return;

    if (target.isDeferred) await target.loadIfDeferred();
    const view = target.view;
    if (!(view instanceof PreviewView)) return;
    await view.followCompileScope(scope, anchor);
  }

  /** LOT 3 — pont Continu → Preview : signale à un Preview déjà CHARGÉ du
   * même projet qu'une frappe ACCEPTÉE dans Continu a touché ces chemins —
   * jamais pendant qu'une leaf Preview est encore différée (`loadIfDeferred`
   * n'est JAMAIS appelé ici : forcer le chargement d'une vue pendant la
   * frappe serait le genre de coût que ce pont doit précisément éviter).
   * Résolution du Continu via `getCentralContinuView()`, l'UNIQUE définition
   * du Continu de travail — jamais `getActiveViewOfType`. */
  notifyContinuSelectionChanged(source: ScriveningsView): void {
    if (this.getCentralContinuView() === source) this.updateSelectionStatusBar();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PREVIEW)) {
      if (leaf.isDeferred) continue;
      if (leaf.view instanceof PreviewView) leaf.view.onContinuSelectionChanged(source);
    }
  }

  notifyContinuDocumentChanged(paths: readonly string[]): void {
    const continu = this.getCentralContinuView();
    if (!continu || !continu.compileScope) return;

    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PREVIEW)) {
      if (leaf.isDeferred) continue;
      const view = leaf.view;
      if (view instanceof PreviewView && view.compileScope?.projectRoot === continu.compileScope.projectRoot) {
        view.onContinuDocumentChanged(paths);
        return;
      }
    }
  }

  /* ==================== LOT 1.4 — Menu contextuel Continu =================
   * Dans Continu, l'EditorView est créé directement par Feuillets : le clic
   * droit ne reçoit jamais le `editor-menu` natif d'Obsidian (réservé aux
   * MarkdownView) — sans ce hook, c'est le menu natif Electron/macOS qui
   * apparaît (Look up/Cut/Copy/Paste…). `ScriveningsView#installContextMenuListener`
   * installe un UNIQUE listener `contextmenu` qui, ce hook présent, appelle
   * CETTE méthode — jamais de tentative de modifier le menu natif lui-même
   * (§3, §48). Grammaire EXACTE (§2, §46) : Couper/Copier/Coller, puis Note
   * de bas de page / Annotation / Noter une idée, puis Réorganiser le texte
   * puis la bascule des caractères invisibles. Aucune action structurelle
   * ou de gestion Binder : Continu reste un espace d'ÉCRITURE. */
  showScriveningsContextMenu(view: ScriveningsView, event: MouseEvent): void {
    const context = view.resolveEditorContext(event.clientX, event.clientY);
    const editorView = view.editorView;
    if (!context || !editorView) return;

    const adapter = new ScriveningsSegmentEditorAdapter(editorView, context.segment.path, (path) => view.getSegmentByPath(path));

    const menu = new Menu();
    this.buildScriveningsClipboardMenu(menu, view, context, adapter);
    menu.addSeparator();
    this.buildFootnoteEditorSubmenu(menu, adapter);
    // CORRECTIF (StateField comme source de vérité, coordonnées composites) :
    // le contrôleur lit `annotationHighlightField` directement sur
    // `editorView` (composite) — jamais annotations.json, jamais de cache,
    // jamais l'espace de coordonnées FICHIER de `adapter` (§13 du contrat) :
    // curseur = context.compositeOffset ; sélection = la sélection composite
    // SEULEMENT si entièrement contenue dans ce segment (même définition que
    // Couper/Coller ci-dessus, scriveningsSelectionWithinSegment).
    const editorViewForSelection = editorView as unknown as ScriveningsAdapterEditorView;
    const main = editorViewForSelection.state.selection.main;
    const withinSegment = this.scriveningsSelectionWithinSegment(editorViewForSelection, context.segment);
    // Micro-correctif (« annotation créée non visible immédiatement en
    // Continu ») : le callback de refresh explicite de CETTE vue — jamais
    // this.refreshAnnotationHighlights() (méthode « fichier actif », qui ne
    // reconnaît jamais Continu comme tel).
    this.getAnnotationEditor().addContextMenuItem(menu, adapter, context.segment.file, {
      onAnnotationChange: () => view.refreshAnnotationHighlights(),
      pointerCoordinates: { x: event.clientX, y: event.clientY },
      visualCoordinates: {
        editorView,
        cursorOffset: context.compositeOffset,
        selection: withinSegment ? { from: main.from, to: main.to } : undefined,
      },
    });
    if (this.getProjectFolder()) {
      menu.addItem((item) =>
        item.setTitle(t("editorMenu.captureIdea")).setIcon("pen-line").onClick(() => this.openCaptureIdeaModal())
      );
    }
    if (isExternalSourceSheet(context.segment.file, externalSourceFolders(this.app, this.settings))) {
      const targetAnchor = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("a[href], a[data-href]") : null;
      const fullText = editorView.state.doc.toString();
      const lineStart = fullText.lastIndexOf("\n", Math.max(0, context.compositeOffset - 1)) + 1;
      const rawEnd = fullText.indexOf("\n", context.compositeOffset);
      const lineText = fullText.slice(lineStart, rawEnd === -1 ? fullText.length : rawEnd);
      const lineOffset = context.compositeOffset - lineStart;
      const href = targetAnchor?.getAttribute("href");
      const extService = this.getExternalResearch();
      const pdfLink = extService
        ? ((href ? extractExternalPdfLinkFromUrl(href) : null) ?? extractExternalPdfLinkAtOffset(lineText, lineOffset))
        : null;
      if (extService && pdfLink) {
        addExternalPdfLinkMenuItems(menu, this.app, extService, pdfLink, {
          sheet: context.segment.file,
          sheetLeaf: view.leaf,
          anchorEl: view.contentEl,
          anchorPoint: { x: event.clientX, y: event.clientY },
        });
      } else {
        const dataHref = targetAnchor?.getAttribute("data-href") ?? href;
        const internalLink = (dataHref ? resolveInternalPdfLink(this.app, dataHref, context.segment.file.path) : null)
          ?? extractInternalPdfLinkAtOffset(this.app, lineText, lineOffset, context.segment.file.path);
        if (internalLink) {
          addInternalPdfLinkMenuItem(menu, this.app, internalLink, {
            sheet: context.segment.file,
            sheetLeaf: view.leaf,
          });
        }
      }
    }
    menu.addSeparator();
    menu.addItem((item) => {
      const active = !!editorView.state.field(paragraphReorderModeField, false);
      item.setTitle(t("editorMenu.reorderParagraphs")).setIcon("move-vertical");
      item.setChecked(active);
      item.onClick(() => toggleParagraphReorderMode(editorView as unknown as ParagraphReorderViewLike));
    });
    this.addFormattingMarksMenuItem(menu, () => editorView.focus());
    if (typeof view.addDisplayMenuItems === "function" && view.compileScope) {
      menu.addSeparator();
      view.addDisplayMenuItems(menu, event);
    }

    menu.showAtMouseEvent(event);
  }

  /** Vrai seulement si la sélection composite courante est non vide ET
   * entièrement contenue dans `segment` — même définition que
   * `ScriveningsSegmentEditorAdapter#somethingSelected`, dupliquée ici en une
   * ligne plutôt que dépendre d'un accès privé de l'adaptateur : c'est ce qui
   * décide, au niveau du MENU (pas de l'adaptateur), quelles actions
   * Couper/Coller sont activées (§15, §17-19). */
  scriveningsSelectionWithinSegment(editorView: ScriveningsAdapterEditorView, segment: ScriveningsEditorContext["segment"]): boolean {
    const main = editorView.state.selection.main;
    return !main.empty && main.from >= segment.from && main.to <= segment.to;
  }

  /** §16-20 : Couper / Copier / Coller — jamais `document.execCommand`, jamais
   * un second système de presse-papiers maison. Copier peut traverser
   * plusieurs feuillets (ne modifie rien) ; Couper et Coller-sur-sélection
   * sont désactivés dès que la sélection déborde du segment sous le clic. */
  buildScriveningsClipboardMenu(
    menu: Menu,
    view: ScriveningsView,
    context: ScriveningsEditorContext,
    adapter: ScriveningsSegmentEditorAdapter
  ): void {
    const editorView = view.editorView as unknown as ScriveningsAdapterEditorView | null;
    if (!editorView) return;
    const main = editorView.state.selection.main;
    const hasSelection = !main.empty;
    const withinSegment = this.scriveningsSelectionWithinSegment(editorView, context.segment);

    menu.addItem((item) => {
      item.setTitle(t("editorMenu.cut")).setIcon("scissors");
      item.setDisabled(!withinSegment);
      item.onClick(() => void this.scriveningsCut(editorView, context, adapter));
    });
    menu.addItem((item) => {
      item.setTitle(t("editorMenu.copy")).setIcon("copy");
      item.setDisabled(!hasSelection);
      item.onClick(() => void this.scriveningsCopy(editorView, view));
    });
    menu.addItem((item) => {
      item.setTitle(t("editorMenu.paste")).setIcon("clipboard");
      item.setDisabled(hasSelection && !withinSegment);
      item.onClick(() => void this.scriveningsPaste(editorView, context, adapter));
    });
  }

  /** §17 : le texte EXACT de la sélection est copié dans le presse-papiers
   * AVANT toute suppression ; la suppression (une seule transaction, via
   * l'adaptateur) n'a lieu QUE si cette écriture réussit. Un échec clipboard
   * ne supprime jamais le texte (§20). */
  async scriveningsCut(
    editorView: ScriveningsAdapterEditorView,
    context: ScriveningsEditorContext,
    adapter: ScriveningsSegmentEditorAdapter
  ): Promise<void> {
    if (!this.scriveningsSelectionWithinSegment(editorView, context.segment)) return;
    const text = adapter.getSelection();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return; // §20 : échec clipboard, jamais de suppression
    }
    adapter.replaceSelection("");
  }

  /** §18 : peut traverser plusieurs segments (ne modifie jamais rien) — lit
   * directement le composite CodeMirror, jamais via un adaptateur borné à un
   * seul segment. */
  async scriveningsCopy(
    editorView: ScriveningsAdapterEditorView,
    view?: Pick<ScriveningsView, "clipboardTextForRange">
  ): Promise<void> {
    const main = editorView.state.selection.main;
    if (main.empty) return;
    const from = Math.min(main.from, main.to);
    const to = Math.max(main.from, main.to);
    // Same text as the `copy` event handler (cm-scrivenings.ts): titles of the
    // segments reached by a cross-segment selection, else the plain slice.
    const text = view?.clipboardTextForRange(from, to) ?? editorView.state.doc.sliceString(from, to);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // §20 : échec clipboard, no-op propre — jamais casser le menu
    }
  }

  /** §19-20 : sélection vide → insertion au caret ; sélection dans le même
   * segment → remplacement ; sélection cross-segment → no-op (déjà désactivé
   * au niveau du menu, revérifié ici en défense). Une seule transaction
   * CodeMirror, jamais d'écriture Vault directe. */
  async scriveningsPaste(
    editorView: ScriveningsAdapterEditorView,
    context: ScriveningsEditorContext,
    adapter: ScriveningsSegmentEditorAdapter
  ): Promise<void> {
    const main = editorView.state.selection.main;
    if (main.from < context.segment.from || main.to > context.segment.to) return;
    const state = editorView.state;
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return; // §20 : échec clipboard, no-op propre
    }
    if (!text || editorView.state !== state) return;
    if (!main.empty) adapter.replaceSelection(text, "input.paste");
    else adapter.replaceRange(text, adapter.getCursor(), undefined, "input.paste");
  }

  /** §37 : double-clic sur une annotation DANS Continu — même
   * `AnnotationPopover` que dans un MarkdownView, jamais un second popover :
   * délègue entièrement à `openAnnotationEditor`, avec pour seul callback de
   * rafraîchissement `view.refreshAnnotationHighlights()` (jamais
   * `this.refreshAnnotationHighlights()`, qui ne connaît que le fichier actif
   * au sens Obsidian — Continu n'en est jamais un). */
  openScriveningsAnnotation(view: ScriveningsView, id: string, anchor: AnchorRect | AnnotationDecorationTarget): void {
    void this.openAnnotationEditor(id, () => void view.refreshAnnotationHighlights(), anchor);
  }

  isActiveFileInProject() {
    const file = this.app.workspace.getActiveFile();
    // Un working/*.md de relecture reçoit la même grammaire d'édition qu'un
    // feuillet normal le temps que sa session existe — sans dépendre d'un
    // projet actif : un relecteur pur peut n'en avoir aucun. Reconnaissance
    // dynamique via la session déjà écrite par Feuillets, jamais via le
    // fichier lui-même (voir isActiveReviewWorkingFile).
    if (this.isActiveReviewWorkingFile(file)) return true;

    const root = this.getProjectFolder();
    if (!root) return false;

    // Les vues Feuillets (dont la vue Scrivenings) n'affichent jamais que du
    // contenu projet, mais ne deviennent pas le "fichier actif" au sens
    // d'Obsidian : sans ce cas particulier, applyLiveTypoClasses() se base sur
    // le dernier vrai fichier actif (potentiellement hors projet ou nul) et
    // désactive à tort les réglages de lecture (lignes vides, justification...).
    if (this.app.workspace.getActiveViewOfType(BoardView)) return true;

    // Idem pour Scrivenings : sa vue n'affiche que du contenu projet (voir
    // resolveCompileScopeFiles), mais n'est jamais non plus le "fichier
    // actif" au sens Obsidian. Reconnue dès que sa leaf de travail CENTRALE
    // porte un scope déjà chargé (openScope() passé) — jamais via le dernier
    // vrai fichier Markdown actif (potentiellement hors projet ou nul), et
    // jamais via `getActiveViewOfType` : un clic dans le Binder ne doit pas
    // faire perdre ce contexte (voir getCentralContinuView ci-dessus).
    if (this.getCentralContinuView()) return true;

    // Les deux colonnes d'une Comparaison sont de vraies feuilles Markdown,
    // mais celle de droite est un document interne (retour du relecteur ou
    // snapshot) qui n'appartient pas au Manuscrit. Elle hérite donc du
    // contexte du feuillet de GAUCHE : sans cela, les deux textes ne se
    // composeraient pas pareil dès que le focus passe à droite — exactement
    // l'écart de composition que la comparaison doit rendre impossible.
    const comparison = activeComparisonContext();
    const target = comparison && file?.path === comparison.comparedPath ? this.app.vault.getAbstractFileByPath(comparison.sourcePath) : file;
    if (!(target instanceof TFile)) return false;
    if (root.path === "") return true;
    return target.path.startsWith(root.path + "/");
  }

  /** Un working/*.md n'est reconnu que si sa session de relecture existe
   * encore sur disque : dès qu'elle est supprimée, ce même fichier (s'il
   * survit ailleurs) redevient un Markdown ordinaire sans aucune trace
   * laissée dessus — la reconnaissance ne repose que sur ce test, jamais sur
   * un marqueur écrit dans le fichier. */
  isActiveReviewWorkingFile(file: TFile | null): boolean {
    if (!file) return false;
    const context = nativeReviewWorkingContext(file.path);
    if (!context) return false;
    const sessionFile = reviewSessionPaths(reviewerReviewStorageLocation(), context.reviewId).sessionFile;
    return this.app.vault.getAbstractFileByPath(sessionFile) instanceof TFile;
  }

  applyLiveTypoClasses(): void {
    const S = this.settings;
    const inProject = this.isActiveFileInProject();
    const activeFile = this.app.workspace.getActiveFile();
    const inContinu = !!this.getCentralContinuView();
    const folder = inContinu
      ? this.getWorkspaceFolder() || this.getProjectFolder()
      : activeFile?.parent || this.getWorkspaceFolder() || this.getProjectFolder();
    const liveEmptyLines = workspaceLiveEmptyLines(this.app, S, folder);
    const liveHyphenation = workspaceLiveHyphenation(this.app, S, folder);
    const liveJustify = workspaceLiveJustify(this.app, S, folder);
    document.body.toggleClass("feuillets-lignesvides-invisible", inProject && liveEmptyLines === "invisible");
    document.body.toggleClass("feuillets-lignesvides-reduit", inProject && liveEmptyLines === "reduit");
    document.body.toggleClass("feuillets-cesure", inProject && liveHyphenation);
    document.body.toggleClass("feuillets-justify-live", inProject && liveJustify);
    document.body.toggleClass("feuillets-lecture-comme-live", inProject && S.readingMatchLive !== false);
    if (inProject && liveHyphenation && !document.body.getAttr("lang")) {
      document.body.setAttr("lang", "fr");
    }
    const rfs = inProject ? workspaceReadingFontSize(this.app, S, folder) : 0;
    document.body.toggleClass("feuillets-reading-fs", rfs > 0);
    if (rfs > 0) {
      document.body.style.setProperty("--feuillets-reading-fs", `${rfs}px`);
    } else {
      document.body.style.removeProperty("--feuillets-reading-fs");
    }
    const lh = inProject ? workspaceLineHeight(this.app, S, folder) : 0;
    document.body.toggleClass("feuillets-line-height", lh > 0);
    if (lh > 0) {
      document.body.style.setProperty("--feuillets-line-height", `${lh}`);
    } else {
      document.body.style.removeProperty("--feuillets-line-height");
    }
    const tw = inProject ? workspaceTextWidth(this.app, S, folder) : 0;
    document.body.toggleClass("feuillets-text-width", tw > 0);
    if (tw > 0) {
      document.body.style.setProperty("--feuillets-text-width", `${tw}px`);
    } else {
      document.body.style.removeProperty("--feuillets-text-width");
    }
  }

  applyIndentClass() {
    const file = this.app.workspace.getActiveFile();
    const folder = this.getCentralContinuView()
      ? this.getWorkspaceFolder() || this.getProjectFolder()
      : file?.parent || this.getWorkspaceFolder() || this.getProjectFolder();
    document.body.toggleClass("feuillets-indent", !!(this.isActiveFileInProject() && workspaceIndentParagraphs(this.app, this.settings, folder)));
  }

  applyLeanInterfaceClasses() {
    document.body.toggleClass("feuillets-transparent-panels", !!this.settings.uiTransparentPanels);
    document.body.toggleClass("feuillets-transparent-tabbar", !!this.settings.uiTransparentTabBar);
    document.body.toggleClass("feuillets-dim-tab-actions", !!this.settings.uiDimTabActions);
  }

  /** Custom writing-surface colors (Feuillets project editors + Continu
   * only — see the `.feuillets-writing-colors` overrides in styles.css,
   * scoped to `.feuillets-project-editor` and
   * `[data-type="feuillets-scrivenings"]`, never a global theme change and
   * never anything touching Minimal Theme or Style Settings). Off by
   * default: `writingColorsEnabled` starts `false`, so an existing
   * installation sees no visual change at all. Disabling the toggle never
   * "restores" a remembered theme color — it simply removes the class and
   * the two custom properties, so whatever the active theme currently
   * renders (Minimal or otherwise, even if changed in the meantime) shows
   * immediately. A hand-edited data.json with an invalid color value fails
   * closed: the class is never added with a bad value on either side. */
  applyWritingColors(): void {
    const darkTheme = document.body.classList.contains("theme-dark");
    const background = darkTheme ? this.settings.writingDarkBackgroundColor : this.settings.writingLightBackgroundColor;
    const text = darkTheme ? this.settings.writingDarkTextColor : this.settings.writingLightTextColor;
    const enabled =
      !!this.settings.writingColorsEnabled &&
      isValidHexColor(background) &&
      isValidHexColor(text);
    document.body.toggleClass("feuillets-writing-colors", enabled);
    if (enabled) {
      document.body.style.setProperty("--feuillets-writing-background", background);
      document.body.style.setProperty("--feuillets-writing-text", text);
    } else {
      document.body.style.removeProperty("--feuillets-writing-background");
      document.body.style.removeProperty("--feuillets-writing-text");
    }
  }

  /** Série de jours consécutifs avec un delta positif — PROPRE au projet
   *  actif (jamais l'ancien historique global settings.stats, voir §1/§2 du
   *  chantier « stats par projet »). Aucun projet actif -> aucune série. */
  currentStreak(): number {
    const root = this.getProjectFolder();
    if (!root) return 0;
    const stats = resolveProjectStats(this.settings.projectMeta[root.path]);
    let streak = 0;
    const d = new Date();
    for (;;) {
      const delta = statsForDay(stats, dateKey(d)).delta;
      if (delta <= 0) break;
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return streak;
  }

  /** `focusEditor: false` (Binder, navigation clavier flèches) : charge le
   * feuillet suivant/précédent dans son volet SANS y déplacer le focus
   * clavier — sinon la 2e pression de flèche irait déplacer le curseur de
   * texte dans l'éditeur au lieu de continuer à naviguer dans le Binder. */
  async openNeighbor(
    delta: number,
    { focusEditor = true, fromFile }: { focusEditor?: boolean; fromFile?: TFile } = {}
  ): Promise<TFile | null> {
    const root = this.getProjectFolder();
    const current = fromFile ?? this.app.workspace.getActiveFile();
    if (!root || !current) return null;
    const files = this.flattenFiles(root);
    const idx = files.findIndex((f) => f.path === current.path);
    if (idx === -1) {
      new Notice(t("main.notice.activeFileNotInProject"));
      return null;
    }
    const next = files[idx + delta];
    if (!next) {
      new Notice(delta > 0 ? t("main.notice.lastSheet") : t("main.notice.firstSheet"));
      return null;
    }
    const leaf = this.getLeafForOpeningFile();
    if (focusEditor) {
      void openFileActivating(this.app, leaf, next);
      void this.app.workspace.revealLeaf(leaf);
    } else {
      // Attendu ici (contrairement au cas focusEditor) : l'appelant clavier
      // du Binder (feuillets-view.js) a besoin du fichier réellement ouvert
      // pour resynchroniser le dossier sélectionné avant de rendre la main.
      await leaf.openFile(next, { active: true });
    }
    return next;
  }

  /** Selection signals update this span independently of document and project totals. */
  updateSelectionStatusBar(): void {
    if (!this.statusSelectionEl) return;
    let count: number | null = null;
    const continu = this.getCentralContinuView();
    if (continu) {
      count = continu.getSelectedWordCount();
    } else {
      const workspace = this.app.workspace;
      const view = workspace.getActiveViewOfType(MarkdownView);
      const central = workspace.getMostRecentLeaf?.(workspace.rootSplit);
      if (view instanceof MarkdownView && (!central || central.view === view)
        && view.getMode() === "source" && isFileInsideProject(view.file, this.getProjectFolder())) {
        const selected = view.editor.getSelection();
        if (selected) count = countWords(selected);
      }
    }
    const key = count === 1 ? "main.statusBar.selectedWords.one" : "main.statusBar.selectedWords.other";
    this.statusSelectionEl.textContent = count === null ? "" : ` · ${t(key, { count: formatNumber(count) })}`;
    this.statusSelectionEl.hidden = count === null;
  }

  updatePreviewStatusBar(): void {
    if (!this.statusPreviewEl) return;
    const active = this.app.workspace.getActiveViewOfType(PreviewView);
    const preview = active?.compileScope && this.isValidEditorialRootPath(active.compileScope.projectRoot)
      ? active : this.getCentralPreviewView();
    let label = preview?.getReadingPosition() || "";
    if (!label) {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_PREVIEW)) {
        const view = leaf.view;
        if (leaf.isDeferred || !(view instanceof PreviewView) || !view.compileScope
          || !this.isValidEditorialRootPath(view.compileScope.projectRoot)) continue;
        label = view.getReadingPosition() || "";
        if (label) break;
      }
    }
    this.statusPreviewEl.textContent = label ? `${this.statusStatsEl?.textContent || this.statusSelectionEl?.textContent ? " · " : ""}${label}` : "";
    this.statusPreviewEl.hidden = !label;
  }

  async updateStatusBar() {
    if (!this.statusEl) return;
    this.updateSelectionStatusBar();

    // Continu (§8, lot 2B.2) : jamais les statistiques du dernier TFile actif
    // — le total du GROUPE affiché par la vue, tant qu'un scope y est chargé.
    // Un MarkdownView normal actif retombe intégralement sur le comportement
    // ci-dessous, strictement inchangé. Résolution via la leaf CENTRALE de
    // travail (getCentralContinuView, même helper que
    // isActiveFileInProject) — jamais `getActiveViewOfType` : un clic dans
    // le Binder ne doit pas vider la status bar du groupe Continu affiché.
    const scrivenings = this.getCentralContinuView();
    if (scrivenings?.compileScope) {
      (this.statusStatsEl ?? this.statusEl).setText(formatScriveningsStats(scrivenings.getGroupStats()));
      this.updatePreviewStatusBar();
      this.statusEl.removeClass("feuillets-status-hit");
      this.statusEl.removeClass("feuillets-status-over");
      return;
    }

    const file = this.app.workspace.getActiveFile();
    const root = this.getProjectFolder();
    if (!file || !root || !file.path.startsWith(root.path + "/")) {
      (this.statusStatsEl ?? this.statusEl).setText("");
      this.updatePreviewStatusBar();
      return;
    }
    const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
    const content =
      mdView && mdView.file === file && mdView.editor
        ? mdView.editor.getValue()
        : await this.app.vault.cachedRead(file);
    const wc = countWords(content);
    const chars = stripWritingNoise(content).length;
    const g = parseInt(String(this.fmOf(file).goal), 10);
    const goal = isNaN(g) ? workspaceWordGoalDefault(this.app, this.settings, file.parent) : g;
    let txt = goal > 0 ? t("main.statusBar.wordsWithGoal", { wc: String(wc), goal: String(goal) }) : t("main.statusBar.words", { wc: String(wc) });
    txt += ` · ${t("main.statusBar.chars", { count: formatNumber(chars) })}`;
    const key = todayKey();
    const st = resolveProjectStats(this.settings.projectMeta[root.path])[key];
    if (st) {
      const total = await this.wordCountOfFolder(root);
      const delta = dailyWordDelta(st.start, total);
      txt += ` · ${t("main.statusBar.todayDelta", { sign: delta >= 0 ? "+" : "", delta: String(delta) })}`;
    }
    (this.statusStatsEl ?? this.statusEl).setText(txt);
    this.updatePreviewStatusBar();
    this.statusEl.removeClass("feuillets-status-hit");
    this.statusEl.removeClass("feuillets-status-over");
    const tol = workspaceTolerance(this.app, this.settings, file.parent);
    if (goal > 0) {
      if (wc >= goal - tol && wc <= goal + tol) this.statusEl.addClass("feuillets-status-hit");
      else if (wc > goal + tol) this.statusEl.addClass("feuillets-status-over");
    }
  }

  compactLineBreaks(text: string): string { return compactLineBreaks(text); }

  loadSettings(): Promise<void> {
    return getSettingsPersistence(this).loadInitial();
  }

  onExternalSettingsChange(): Promise<void> {
    return getSettingsPersistence(this).reloadExternal();
  }

  async setShowFormattingMarks(value: boolean): Promise<void> {
    this.settings.showFormattingMarks = value;
    this.formattingMarks.refresh();
    await this.saveSettings();
  }

  saveSettings(): Promise<void> {
    return getSettingsPersistence(this).saveSettings();
  }

  /** `statsRetention` s'applique séparément à CHAQUE journalStats de projet
   *  (§8 chantier « stats par projet »), plus l'ancien historique global
   *  settings.stats tant qu'il n'a pas encore été migré. */
  trimStats(): void {
    const keep = Number(this.settings.statsRetention);
    if (!keep || keep <= 0) return;
    for (const meta of Object.values(this.settings.projectMeta)) {
      if (meta?.journalStats) meta.journalStats = trimStatsTable(meta.journalStats, keep);
    }
    if (this.settings.stats) this.settings.stats = trimStatsTable(this.settings.stats, keep);
  }

  refreshView(delay = 800) {
    window.clearTimeout(this._refreshTimer);
    this._refreshTimer = window.setTimeout(() => {
      if (this._dragInProgress) {
        this._dragRetryCount = (this._dragRetryCount || 0) + 1;
        if (this._dragRetryCount < 10) {
          this.refreshView(delay);
          return;
        }
        this._dragInProgress = false;
      }
      this._dragRetryCount = 0;
      this.renderAllViews();
    }, delay);
  }

  leafVisible(leaf: WorkspaceLeaf): boolean {
    const el = leaf && leaf.view && leaf.view.containerEl;
    if (!el) return false;
    if (typeof el.isShown === "function") return el.isShown();
    return el.offsetParent !== null;
  }

  renderStaleViews(): void {
    for (const type of [VIEW_SIDEBAR, VIEW_BOARD, VIEW_NOTES, VIEW_PROPERTIES, VIEW_RESEARCH, VIEW_JOURNAL, VIEW_PROJECT, VIEW_SIDEBAR_FEUILLETS]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const v = leaf.view as StaleableView;
        if (v && v._stale && typeof v.render === "function" && this.leafVisible(leaf)) {
          v._stale = false;
          if (typeof v.refreshData === "function") void v.refreshData();
          else void v.render();
        }
      }
    }
  }

  renderAllViews(force = false): void {
    for (const type of [VIEW_SIDEBAR, VIEW_BOARD, VIEW_NOTES, VIEW_PROPERTIES, VIEW_RESEARCH, VIEW_JOURNAL, VIEW_PROJECT, VIEW_DOCX_REVIEW, VIEW_SIDEBAR_FEUILLETS]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const view = leaf.view as StaleableView;
        if (view) {
          if (!force && !this.leafVisible(leaf)) {
            view._stale = true;
            continue;
          }
          view._stale = false;
          if (!force && typeof view.refreshData === "function") {
            void view.refreshData();
          } else if (typeof view.renderAllSubViews === "function") {
            void view.renderAllSubViews(force);
          } else if (typeof view.render === "function") {
            void view.render(force);
          }
        }
      }
    }
    this.adjustSidebarWidth();
  }

  /** Binder-only settings must not refresh the other panels. */
  refreshBinderViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SIDEBAR)) {
      const view = leaf.view as StaleableView;
      if (!view) continue;
      if (!this.leafVisible(leaf)) { view._stale = true; continue; }
      view._stale = false;
      if (typeof view.renderAllSubViews === "function") void view.renderAllSubViews(false);
      else if (typeof view.render === "function") void view.render(false);
    }
  }

  safeSetSize(split: SplitWithSetSize | null | undefined, width: number): void {
    if (!split || typeof split.setSize !== "function") return;
    try { split.setSize(width); } catch { /* setSize peut refuser une largeur : l'ajustement de la barre laterale est cosmetique */ }
  }

  /* vault.getConfig/setConfig : API interne non documentée (comme
     WorkspaceSplit.setSize ci-dessus) mais stable — c'est le même stockage
     que les réglages natifs "Éditeur"/"Apparence" d'Obsidian
     (app.json/appearance.json). Pas de valeur par défaut Feuillets pour ces
     clés : les réglages lisent la valeur réelle courante à chaque rendu, on
     ne fait qu'exposer un raccourci vers un réglage Obsidian existant,
     jamais une préférence stockée en double côté plugin. */
  getVaultConfig(key: string): unknown {
    const vault = this.app.vault as VaultWithConfig;
    try {
      return typeof vault.getConfig === "function" ? vault.getConfig(key) : undefined;
    } catch {
      return undefined;
    }
  }

  setVaultConfig(key: string, value: unknown): void {
    const vault = this.app.vault as VaultWithConfig;
    try {
      if (typeof vault.setConfig === "function") vault.setConfig(key, value);
      this.app.workspace.updateOptions();
    } catch { /* vault.setConfig et workspace.updateOptions sont des API internes d'Obsidian, absentes selon la version */ }
  }

  adjustSidebarWidth() {
    if (Platform.isMobile) return;
    const leftSplit = this.app.workspace.leftSplit;
    if (leftSplit && !leftSplit.collapsed) {
      const activeSidebarLeaf = this.app.workspace.getLeavesOfType(VIEW_SIDEBAR)[0];
      if (activeSidebarLeaf) {
        const width = this.settings.binderLayout === "split" ? 380 : 250;
        this.safeSetSize(leftSplit, width);
      }
    }
    const rightSplit = this.app.workspace.rightSplit;
    if (rightSplit && !rightSplit.collapsed) {
      this.safeSetSize(rightSplit, RIGHT_SIDEBAR_WIDTH);
    }
  }

  getProjectFolder() { return getProjectFolder(this.app, this.settings); }
  projectMode() { return getProjectMode(this.app, this.settings); }

  getWorkspaceFolder(): TFolder | null {
    const projectRoot = this.getProjectFolder();
    if (!projectRoot || !this.workspaceFolderPath) return null;
    const folder = this.app.vault.getAbstractFileByPath(this.workspaceFolderPath);
    const inProject =
      folder instanceof TFolder &&
      (folder.path === projectRoot.path || folder.path.startsWith(`${projectRoot.path}/`));
    if (!inProject) {
      this.workspaceFolderPath = undefined;
      return null;
    }
    return folder;
  }

  setWorkspaceFolder(folder: TFolder): void {
    const previous = this.workspaceFolderPath;
    const projectRoot = this.getProjectFolder();
    const inProject =
      projectRoot &&
      (folder.path === projectRoot.path || folder.path.startsWith(`${projectRoot.path}/`));
    this.workspaceFolderPath = inProject ? folder.path : undefined;
    if (previous !== this.workspaceFolderPath) notifyCrossReferenceEditors(this.app);
    this.renderAllViews(true);
  }

  clearWorkspaceFolder(): void {
    const previous = this.workspaceFolderPath;
    this.workspaceFolderPath = undefined;
    if (previous !== undefined) notifyCrossReferenceEditors(this.app);
    this.renderAllViews(true);
  }

  /**
   * Change de projet actif — UNIQUE point de passage, utilisé par la commande
   * `switch-project`, par le gestionnaire de projets du Binder et par le
   * sélecteur de projet de l'en-tête Binder (jamais une logique dupliquée).
   * Valide le chemin (un dossier RÉEL du coffre — jamais un chemin orphelin),
   * ignore le no-op si c'est déjà le projet actif, préserve l'ancien projet
   * dans `settings.projects` (règle historique, voir l'ancienne commande),
   * puis enchaîne EXACTEMENT la même séquence que les chemins d'avant :
   * `settings.projectFolder = path`, `saveSettings()`, `renderAllViews(true)`,
   * `updateStatusBar()`. Retourne `false` si le chemin n'est pas un dossier
   * valide, `true` sinon (y compris pour un no-op). Ne ferme jamais une vue,
   * ne touche jamais à l'état d'édition.
   */
  async switchProject(path: string): Promise<boolean> {
    const S = this.settings;
    const target = this.app.vault.getAbstractFileByPath(path);
    if (!(target instanceof TFolder)) return false;
    if (path === S.projectFolder) return true;
    await this.rewriteHistory?.close();
    this.globalSearchReplace?.invalidateContext();
    if (S.projectFolder && !S.projects.includes(S.projectFolder)) S.projects.push(S.projectFolder);
    this.workspaceFolderPath = undefined;
    S.projectFolder = path;
    await this.rewriteHistory?.refresh();
    this.updateSelectionStatusBar?.();
    await this.saveSettings();
    this.renderAllViews(true);
    /* Same deferred-leaf gap as registerAutoOpenPanels()/loadDeferredViews():
       a leaf can still be `isDeferred` if switchProject() runs before
       layout-ready's own loadDeferredViews() has settled (e.g. a very early
       command-palette switch). Reusing loadDeferredViews() (a no-op when
       nothing is deferred, the common case) loads any such leaf and already
       resyncs the project-editor scope for it; the unconditional
       syncProjectEditorScope() right after still runs every time, exactly as
       before — every already-loaded leaf's project membership must be
       re-evaluated on every project switch, deferred or not. */
    await this.loadDeferredViews();
    this.syncProjectEditorScope();
    void this.updateStatusBar();
    this.carnetLifecycle?.refresh();
    this.scheduleJournalStatsUpdate();
    return true;
  }

  async finalizeFeuilProjectImport(result: FeuilProjectImportResult): Promise<boolean> {
    const manuscript = this.app.vault.getAbstractFileByPath(result.manuscriptRootPath);
    if (!(manuscript instanceof TFolder)) return false;
    const alreadyActive = this.settings.projectFolder === result.manuscriptRootPath;
    applyFeuilProjectImportSettings(this.settings, result);
    if (alreadyActive) {
      await this.saveSettings();
      this.renderAllViews(true);
      await this.updateStatusBar();
      return true;
    }
    return this.switchProject(result.manuscriptRootPath);
  }

  async exportFeuilProject(path: string): Promise<boolean> {
    const target = this.app.vault.getAbstractFileByPath(path);
    if (!(target instanceof TFolder)) { new Notice(t("feuil.export.invalidProject")); return false; }
    if (!(await this.flushContinuWritesForProject(target.path))) { new Notice(t("feuil.export.flushFailed")); return false; }
    try {
      const scopedSettings: FeuilletsSettings = { ...this.settings, projectFolder: path };
      const packageId = typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `feuil-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const archive = await buildFeuilProjectArchive(this.app, scopedSettings, { createdByVersion: this.manifest.version, packageId, createdAt: new Date().toISOString() });
      downloadFeuilArchive(archive.data, feuilDownloadName(this.projectDisplayName(path)));
      new Notice(t("feuil.export.success"));
      return true;
    } catch (error) {
      new Notice(t("feuil.export.failed", { message: error instanceof Error ? error.message : "" }));
      return false;
    }
  }

  async importFeuilProject(plan: FeuilProjectImportPlan, destinationRootPath: string): Promise<boolean> {
    try {
      return await this.finalizeFeuilProjectImport(await materializeFeuilProjectImport(this.app, plan, destinationRootPath));
    } catch (error) {
      new Notice(t("feuil.import.failed", { message: error instanceof Error ? error.message : "" }));
      return false;
    }
  }

  citationStyleFor(): "footnote" | "parenthetical" {
    const root = this.getProjectFolder();
    const meta = root ? this.settings.projectMeta[root.path] : null;
    return meta?.citationStyle === "parenthetical" ? "parenthetical" : "footnote";
  }

  registerLastEditorTracking() {
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view instanceof MarkdownView && !isRewriteHistoryPath(leaf.view.file?.path ?? "")) {
          this._lastMarkdownLeaf = leaf;
        }
      })
    );
  }

  activeEditorAnywhere(): Editor | null {
    const activeEditor = this.app.workspace.activeEditor;
    const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
    const recentLeaf = this.app.workspace.getMostRecentLeaf();
    const recentView = recentLeaf && recentLeaf.view instanceof MarkdownView ? recentLeaf.view : null;
    return (
      (activeEditor && activeEditor.editor) ||
      (activeView && activeView.editor) ||
      (recentView && recentView.editor) ||
      (this._lastMarkdownLeaf && this._lastMarkdownLeaf.view instanceof MarkdownView
        ? this._lastMarkdownLeaf.view.editor
        : null)
    ) ?? null;
  }

  /** Keeps editor and file paired when citation actions are invoked from a sidebar. */
  getReferenceCitationTarget(): { editor: CitationInsertionEditor; file: TFile } | null {
    const continu = this.getCentralContinuView?.();
    if (continu) return continu.getReferenceCitationTarget();
    const workspace = this.app.workspace;
    const leaves = workspace.getLeavesOfType?.("markdown");
    const isAvailable = (editor: Editor, file: TFile) =>
      (!leaves || leaves.some((leaf) => leaf.view instanceof MarkdownView && leaf.view.editor === editor && leaf.view.file === file))
      && (!this.app.vault?.getAbstractFileByPath || this.app.vault.getAbstractFileByPath(file.path) === file);
    const active = workspace.activeEditor;
    if (active?.editor && active.file?.extension === "md" && isAvailable(active.editor, active.file)) return { editor: active.editor, file: active.file };
    const activeView = workspace.getActiveViewOfType?.(MarkdownView);
    const recent = workspace.getMostRecentLeaf?.()?.view;
    const last = this._lastMarkdownLeaf?.view;
    for (const view of [activeView, recent, last]) {
      if (view instanceof MarkdownView && view.file?.extension === "md" && isAvailable(view.editor, view.file)) return { editor: view.editor, file: view.file };
    }
    return null;
  }

  getFeuilletWritingFile(): TFile | null {
    const workspace = this.app.workspace;
    const recent = workspace.getMostRecentLeaf?.(workspace.rootSplit);
    const writing = rewriteComparisonWritingLeaf(recent);
    if (writing !== recent && writing?.view instanceof ScriveningsView) return writing.view.getReferenceFile();
    if (writing === recent) {
      const continu = this.getCentralContinuView();
      if (continu) return continu.getReferenceFile();
      if (writing?.view instanceof ScriveningsView) return null;
    }
    const file = writing?.view instanceof MarkdownView ? writing.view.file : !writing ? workspace.getActiveFile() : null;
    return file && !isRewriteHistoryPath(file.path) && this.app.vault.getAbstractFileByPath(file.path) === file ? file : null;
  }

  /** Keep reference and sheet context in sync when the continuous cursor changes sheets. */
  notifyReferenceContextChanged(): void {
    for (const type of [VIEW_NOTES, VIEW_SIDEBAR_FEUILLETS]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const view = leaf.view;
        if (view instanceof NotesView || view instanceof SidebarFeuilletsView) void view.refreshSheetContext();
      }
    }
    for (const type of [VIEW_RESEARCH, VIEW_SIDEBAR_FEUILLETS]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        if (leaf.view instanceof ResearchView || leaf.view instanceof SidebarFeuilletsView) {
          void leaf.view.refreshReferencesOnActiveDocumentChange();
        }
      }
    }
  }

  /** Dossier(s) proposés par « Insérer une citation ». Réutilise
   * `resolveBibliographySource`
   * (services/bibliography-generator.ts) : Sources canonique si présent,
   * sinon repli Bibliographie/Bibliography legacy, jamais les deux à la
   * fois — même règle que la bibliographie générée. */
  getCitationFolders(): TFolder[] {
    const projectRoot = getProjectFolder(this.app, this.settings);
    const target = projectRoot
      ? resolveReferenceTarget(this.app, projectRoot, this.getReferenceCitationTarget?.()?.file ?? null,
        this.getCentralContinuView?.()?.compileScope ?? null, this.getCentralContinuView?.()?.getReferenceFile?.() ?? null).target : null;
    const isolation = this.getWorkspaceFolder();
    const contextRoot = projectRoot && target
      ? resolveReferenceContextRoot(this.app, this.settings, projectRoot, target, isolation) : isolation;
    const workspace = contextRoot?.path === projectRoot?.path ? null : contextRoot;
    if (!workspace) {
      const resolved = resolveBibliographySource(this.app, this.settings);
      return resolved ? [resolved.folder] : [];
    }
    const folders: TFolder[] = [];
    const seen = new Set<string>();
    for (const root of resolveWorkspaceResearchContext(this.app, this.settings, workspace)) {
      const resolved = resolveBibliographySourceInResearchRoot(this.app, root.folder);
      if (!resolved || seen.has(resolved.folder.path)) continue;
      seen.add(resolved.folder.path);
      folders.push(resolved.folder);
    }
    return folders;
  }

  async createSourceSheetForAttachment(attachmentFile: TFile): Promise<void> {
    const parent = attachmentFile.parent;
    if (!parent) return;

    const projectRoot = getProjectFolder(this.app, this.settings);
    const workspace = this.getWorkspaceFolder();
    const projectResearchRoot = projectRoot ? getResearchRoot(this.app, this.settings) : null;
    const linkedPaths = Object.values(
      projectRoot ? (this.settings.projectMeta?.[projectRoot.path]?.researchFolderLinks ?? {}) : {},
    ).map((p) => normalizePath(p));
    const isInLinkedFolder = linkedPaths.some(
      (lp) => parent.path === lp || parent.path.startsWith(`${lp}/`),
    );
    const sourceTarget = !workspace ? projectResearchRoot?.path : undefined;
    const canonicalDestination = projectRoot
      ? externalSourcesDestination(this.app, this.settings, projectRoot, workspace?.path ?? projectRoot.path, sourceTarget)
      : null;
    const insideCanonicalSources = !!canonicalDestination && !isInLinkedFolder && (
      parent.path === canonicalDestination || parent.path.startsWith(`${canonicalDestination}/`)
    );
    let destinationPath = parent.path;
    if (!insideCanonicalSources && canonicalDestination) {
      const hasProjectResearch = !!projectRoot && (
        isInLinkedFolder
        || this.app.vault.getAbstractFileByPath(canonicalDestination) instanceof TFolder
        || projectResearchRoot !== null
      );
      if (hasProjectResearch) {
        destinationPath = canonicalDestination;
        await ensureFolder(this.app, destinationPath);
      }
    }

    const baseName = getFileBaseName(attachmentFile);
    const destPath = uniqueFileName(
      (p) => !!this.app.vault.getAbstractFileByPath(p),
      destinationPath,
      baseName,
      "md"
    );

    const opLocale = getLocale();
    const finalBaseName = destPath.split("/").pop()?.replace(/\.md$/, "") || baseName;
    const template = await getResearchTemplate(this.app, this.settings, "sources", finalBaseName, opLocale);
    const content = vaultAttachmentSheetContent(template, finalBaseName, finalBaseName, attachmentFile);

    const file = await this.app.vault.create(destPath, content);
    void openFileActivating(this.app, this.app.workspace.getLeaf(false), file);
    new Notice(t("modal.citation.sourceSheetCreatedNotice"));
  }

  openInsertCitation(editor?: Editor | null, targetFolder?: TFolder | null): void {
    const resolvedEditor = editor || this.activeEditorAnywhere();
    if (!resolvedEditor) {
      new Notice(t("main.notice.openSceneBeforeCitation"));
      return;
    }
    const folders = targetFolder ? [targetFolder] : this.getCitationFolders();
    if (folders.length === 0) {
      new Notice(t("main.notice.nonfictionOnly"));
      return;
    }
    const candidates = resolveCitationCandidates(folders, (file) => this.fmOf(file));
    if (candidates.length === 0) {
      new Notice(t("main.notice.noSourceOrBibliographySheet"));
      return;
    }
    const targetFile = this.app.workspace.getActiveFile();
    new CitationSourceModal(
      this.app,
      this,
      candidates,
      (file, page) => this.insertCitationFor(file, page, resolvedEditor, targetFile),
      (attachmentFile) => this.createSourceSheetForAttachment(attachmentFile)
    ).open();
  }

  quickCiteSource(sourceFile: TFile, target?: { editor: CitationInsertionEditor; file: TFile }): void {
    if (sourceFile.extension.toLowerCase() !== "md") {
      this.quickCiteAttachment(sourceFile);
      return;
    }
    const editor = target?.editor || this.activeEditorAnywhere();
    if (!editor) {
      new Notice(t("main.notice.openSceneBeforeCitation"));
      return;
    }
    const targetFile = target?.file || this.app.workspace.getActiveFile();
    const content = editor.getValue();
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    promptForPage(this.app, this, sourceFile, (file, page) => {
      if (editor.getValue() !== content || editor.posToOffset(editor.getCursor("from")) !== from
        || editor.posToOffset(editor.getCursor("to")) !== to
        || target && (this.getReferenceCitationTarget()?.editor !== editor
          || this.getReferenceCitationTarget()?.file !== target.file)) {
        new Notice(t("main.notice.citationInsertionRefused"));
        return;
      }
      this.insertCitationFor(file, page, editor, targetFile);
    });
  }

  quickCiteAttachment(attachmentFile: TFile): void {
    const ext = attachmentFile.extension.toLowerCase();
    if (!CITABLE_ATTACHMENT_EXTENSIONS.has(ext)) {
      new Notice(t("main.notice.cannotCiteDirectlyBinary"));
      return;
    }
    const folders = this.getCitationFolders();
    if (
      attachmentFile.parent &&
      !folders.some((f) => f.path === attachmentFile.parent?.path || attachmentFile.path.startsWith(`${f.path}/`))
    ) {
      folders.push(attachmentFile.parent);
    }
    const candidates = resolveCitationCandidates(folders, (file) => this.fmOf(file));
    const resolution = resolveAttachmentCandidate(candidates, attachmentFile);

    if (resolution.kind === "linked") {
      const editor = this.activeEditorAnywhere();
      if (!editor) {
        new Notice(t("main.notice.openSceneBeforeCitation"));
        return;
      }
      const targetFile = this.app.workspace.getActiveFile();
      promptForPage(this.app, this, resolution.sourceFile, (file, page) =>
        this.insertCitationFor(file, page, editor, targetFile)
      );
      return;
    }

    if (resolution.kind === "ambiguous") {
      new CitationAmbiguousSheetModal(
        this.app,
        this,
        attachmentFile,
        resolution.sourceFiles,
        (chosenSheet) => {
          const editor = this.activeEditorAnywhere();
          if (!editor) {
            new Notice(t("main.notice.openSceneBeforeCitation"));
            return;
          }
          const targetFile = this.app.workspace.getActiveFile();
          promptForPage(this.app, this, chosenSheet, (file, page) =>
            this.insertCitationFor(file, page, editor, targetFile)
          );
        }
      ).open();
      return;
    }

    new ConfirmModal(
      this.app,
      t("modal.citation.createSheetConfirmTitle"),
      t("modal.citation.createSheetConfirmMessage", {
        name: attachmentFile.name,
        folder: attachmentFile.parent?.name || "",
      }),
      t("modal.citation.createSheetConfirmButton"),
      async () => {
        await this.createSourceSheetForAttachment(attachmentFile);
      },
      "mod-cta"
    ).open();
  }

  renumberActiveFootnotes(): void {
    const editor = this.activeEditorAnywhere();
    if (!editor) {
      new Notice(t("main.notice.openSheetBeforeRenumbering"));
      return;
    }
    const src = editor.getValue();
    const out = renumberFootnotes(src);
    if (out === src) {
      new Notice(t("main.notice.nothingToRenumber"));
      return;
    }
    new ConfirmModal(
      this.app,
      t("main.cmd.renumberFootnotes"),
      t("main.notice.renumberFootnotesConfirm"),
      t("main.cmd.renumberFootnotes"),
      () => {
        const cursor = editor.getCursor();
        editor.setValue(out);
        editor.setCursor(cursor);
        new Notice(t("main.notice.footnotesRenumbered"));
      }
    ).open();
  }

  /** Insère un appel de note à la position du curseur (après la sélection
   * si une sélection existe — `getCursor("to")` renvoie déjà la borne de
   * fin) et ajoute sa définition en fin de fichier. Le curseur reste DANS
   * le texte courant, immédiatement après l'appel `[^n]` — l'éditeur ne
   * descend jamais vers la définition (« Aller à la note » est le chemin
   * explicite pour la rejoindre). Partagé par la commande, le menu
   * contextuel de l'éditeur et le sous-menu Note de bas de page. */
  insertFootnote(editor: FeuilletsEditorSurface): void {
    const n = nextFootnoteNumber(editor.getValue());
    const marker = `[^${n}]`;
    const at = editor.getCursor("to");
    editor.replaceRange(marker, at, at);
    const afterCall = { line: at.line, ch: at.ch + marker.length };
    const lastLine = editor.lastLine();
    const end = { line: lastLine, ch: editor.getLine(lastLine).length };
    const defLine = `\n\n[^${n}]: `;
    editor.replaceRange(defLine, end, end);
    editor.setCursor(afterCall);
    editor.focus();
    new Notice(t("main.notice.footnoteInserted", { n: String(n) }));
  }

  /** Depuis un appel `[^id]` (curseur dessus ou à proximité), sélectionne sa
   * définition. Partagé par la commande et le menu contextuel. */
  gotoFootnoteDefinition(editor: FeuilletsEditorSurface): void {
    const content = editor.getValue();
    const id = referenceIdAtOffset(content, editor.posToOffset(editor.getCursor()));
    if (!id) {
      new Notice(t("main.notice.noFootnoteRefHere"));
      return;
    }
    const def = findDefinition(content, id);
    if (!def) {
      new Notice(t("main.notice.footnoteDefMissing", { id }));
      return;
    }
    selectRange(editor, def.start, def.end);
  }

  /** Depuis une définition (curseur dans son texte), sélectionne son premier
   * appel dans le document. Partagé par la commande et le menu contextuel. */
  gotoFootnoteReference(editor: FeuilletsEditorSurface): void {
    const content = editor.getValue();
    const id = definitionIdAtOffset(content, editor.posToOffset(editor.getCursor()));
    if (!id) {
      new Notice(t("main.notice.notInFootnoteDefinition"));
      return;
    }
    const refs = findReferences(content, id);
    if (refs.length === 0) {
      new Notice(t("main.notice.footnoteRefMissing", { id }));
      return;
    }
    selectRange(editor, refs[0].start, refs[0].end);
  }

  /** Renumérote les notes du fichier édité — même corps EXACT que la commande
   *  Cmd+P « Renuméroter les notes de bas de page ». Facteur commun entre la
   *  commande et l'action permanente « Renumérotation » de la Barre : UN SEUL
   *  chemin de transformation (validation, association, notification), jamais
   *  deux copies. */
  renumberFootnotesInEditor(editor: FeuilletsEditorSurface): void {
    const src = editor.getValue();
    const out = renumberFootnotes(src);
    if (out === src) {
      new Notice(t("main.notice.nothingToRenumber"));
      return;
    }
    /* Renuméroter est une transformation qui touche tout le fichier :
       demande confirmation avant d'y toucher (voir le chantier notes de
       bas de page), contrairement à l'insertion d'une seule note. */
    new ConfirmModal(
      this.app,
      t("main.cmd.renumberFootnotes"),
      t("main.notice.renumberFootnotesConfirm"),
      t("main.cmd.renumberFootnotes"),
      () => {
        const cursor = editor.getCursor();
        editor.setValue(out);
        editor.setCursor(cursor);
        new Notice(t("main.notice.footnotesRenumbered"));
      }
    ).open();
  }

  /** Vérifie les notes du fichier édité — même corps EXACT que la commande
   *  Cmd+P « Vérifier les notes de bas de page ». Facteur commun avec
   *  l'action permanente « Vérification » de la Barre. */
  checkFootnotesInEditor(editor: FeuilletsEditorSurface): void {
    const result = validateFootnotes(editor.getValue());
    new FootnoteCheckModal(this.app, editor, result).open();
  }

  insertCitationFor(sourceFile: TFile, page: string, editor: CitationInsertionEditor, targetFile?: TFile | null): void {
    if (sourceFile.extension.toLowerCase() !== "md") {
      new Notice(t("main.notice.cannotCiteDirectlyBinary"));
      return;
    }
    const logicalFrontmatter = this.fmOf(sourceFile);
    const bib = resolveBibliographyMetadataFromFrontmatter(logicalFrontmatter);
    const fm = {
      author: bib.author,
      title: bib.title || this.titleFor(sourceFile),
      date: bib.date,
      publisher: bib.publisher,
      url: bib.url,
    };
    const style = this.citationStyleFor();
    const citationTarget = targetFile || this.app.workspace.getActiveFile();
    if (!this._lastCitedSourceByFile) this._lastCitedSourceByFile = new Map();
    const isRepeat = !!citationTarget && this._lastCitedSourceByFile.get(citationTarget.path) === sourceFile.path;
    const text = formatCitation(fm, page, style, isRepeat);
    if (!text) {
      new Notice(t("main.notice.emptySourceSheet"));
      return;
    }
    const content = editor.getValue();
    const at = editor.posToOffset(editor.getCursor("to"));
    const plan = prepareCitationInsertion(content, at, at, text, style);
    if (!plan || !applyCitationInsertion(editor, content, plan)) {
      new Notice(t("main.notice.citationInsertionRefused"));
      return;
    }
    if (citationTarget) this._lastCitedSourceByFile.set(citationTarget.path, sourceFile.path);
    this.recordCitationOccurrence(citationTarget, sourceFile, editor.getValue(), plan.contentStart, plan.contentStart + text.length);
    this.markSourceCited(sourceFile);
    new Notice(plan.noteNumber !== undefined
      ? (isRepeat ? t("main.notice.ibidInsertedNote", { n: String(plan.noteNumber) }) : t("main.notice.citationInsertedNote", { n: String(plan.noteNumber) }))
      : (isRepeat ? t("main.notice.ibidInserted") : t("main.notice.citationInserted")));
  }

  insertBibtexCitation(key: string, target: { editor: CitationInsertionEditor; file: TFile }): boolean {
    if (!isValidCitekey(key)) return false;
    const current = this.getReferenceCitationTarget();
    if (current?.editor !== target.editor || current.file !== target.file) return false;
    const content = target.editor.getValue();
    const at = target.editor.posToOffset(target.editor.getCursor("to"));
    const plan = prepareCitationInsertion(content, at, at, `[@${key}]`, this.citationStyleFor());
    const applied = Boolean(plan && applyCitationInsertion(target.editor, content, plan));
    if (!applied) new Notice(t("main.notice.citationInsertionRefused"));
    return applied;
  }

  async openCitekeyPicker(
    view: CitekeyEditorView,
    range: CitekeyTriggerRange,
    file: TFile,
    explicitWorkspaceFolder?: TFolder | null,
    triggerType: CitekeyTriggerType = "open_group",
  ): Promise<void> {
    if (this._activeCitekeyViews.has(view)) {
      return;
    }
    this._activeCitekeyViews.add(view);

    const releaseLock = () => {
      this._activeCitekeyViews.delete(view);
    };

    const initialDocument = view.state.doc;
    const initialContent = initialDocument.sliceString(0, initialDocument.length);
    const selectionKey = () => {
      const selection = view.state.selection?.main;
      return selection ? `${selection.anchor}:${selection.head}:${selection.empty}` : "";
    };
    const initialSelection = selectionKey();
    const resolveInsertionContext = () => {
      const continu = this.getCentralContinuView?.();
      if (continu) {
        if (continu.editorView !== view) return null;
        const segment = continu.getSegmentByPath(file.path);
        const target = continu.getReferenceCitationTarget();
        if (!segment || target?.file !== file || range.from < segment.from || range.to > segment.to) return null;
        return { from: segment.from, to: segment.to, frontmatter: segment.frontmatter };
      }
      const workspace = this.app.workspace;
      const active = workspace?.activeEditor;
      const leaves = workspace?.getLeavesOfType?.("markdown") ?? [];
      const editors = [active, ...leaves.map((leaf) => leaf.view instanceof MarkdownView ? leaf.view : null)];
      const owner = editors.find((entry) => entry?.file === file
        && (entry.editor as Editor & { cm?: CitekeyEditorView }).cm === view);
      const target = this.getReferenceCitationTarget();
      return owner && target?.file === file
        && (target.editor as CitationInsertionEditor & { cm?: CitekeyEditorView }).cm === view
        ? { from: 0, to: view.state.doc.length, frontmatter: "" } : null;
    };
    const initialContext = resolveInsertionContext();
    const contextIsCurrent = () => initialContext !== null && view.state.doc === initialDocument
      && view.state.doc.sliceString(0, view.state.doc.length) === initialContent
      && selectionKey() === initialSelection
      && this.app.vault.getAbstractFileByPath(file.path) === file
      && JSON.stringify(resolveInsertionContext()) === JSON.stringify(initialContext);

    try {
      if (!contextIsCurrent()) { releaseLock(); return; }
      if (!(file instanceof TFile) || file.extension.toLowerCase() !== "md") {
        releaseLock();
        return;
      }

      const expectedLength = triggerType === "open_group" ? 2 : 1;
      const expectedText = triggerType === "open_group" ? "[@" : "@";

      if (
        range.from < 0 ||
        range.to > view.state.doc.length ||
        range.to - range.from !== expectedLength ||
        view.state.doc.sliceString(range.from, range.to) !== expectedText
      ) {
        releaseLock();
        return;
      }

      const projectRoot = this.getProjectFolder();
      if (!projectRoot || !(projectRoot instanceof TFolder)) {
        releaseLock();
        return;
      }

      const isolationFolder =
        explicitWorkspaceFolder !== undefined
          ? explicitWorkspaceFolder
          : this.getWorkspaceFolder();

      const projectPath = normalizePath(projectRoot.path);
      const filePath = normalizePath(file.path);

      if (isolationFolder) {
        const isoPath = normalizePath(isolationFolder.path);
        const isoInProject = isoPath === projectPath || isoPath.startsWith(`${projectPath}/`);
        if (!isoInProject) {
          releaseLock();
          return;
        }

        if (isoPath === projectPath) {
          if (filePath !== projectPath && !filePath.startsWith(`${projectPath}/`)) {
            releaseLock();
            return;
          }
        } else if (filePath !== isoPath && !filePath.startsWith(`${isoPath}/`)) {
          releaseLock();
          return;
        }
      } else {
        if (filePath !== projectPath && !filePath.startsWith(`${projectPath}/`)) {
          releaseLock();
          return;
        }
      }

      const resolution = resolveWorkspaceCitationResources(
        this.app,
        this.settings,
        projectRoot,
        file,
      );

      if (
        resolution.bibliography.status !== "valid" ||
        !resolution.bibliography.file ||
        !(resolution.bibliography.file instanceof TFile)
      ) {
        releaseLock();
        return;
      }

      const bibliographyFile = resolution.bibliography.file;
      const bibliographyRevision = `${bibliographyFile.stat.mtime}:${bibliographyFile.stat.size}`;
      const isolationPath = this.getWorkspaceFolder()?.path;
      const entries = await getCachedBibtexCatalog(this.app, bibliographyFile);
      if (!entries || entries.length === 0 || !contextIsCurrent()) {
        releaseLock();
        return;
      }

      if (
        range.from < 0 ||
        range.to > view.state.doc.length ||
        range.to - range.from !== expectedLength ||
        view.state.doc.sliceString(range.from, range.to) !== expectedText
      ) {
        releaseLock();
        return;
      }

      const modal = new CitekeyModal(
        this.app,
        entries,
        (selectedItems) => {
          const currentResources = resolveWorkspaceCitationResources(this.app, this.settings, projectRoot, file);
          if (!contextIsCurrent() || this.getProjectFolder()?.path !== projectPath
            || this.getWorkspaceFolder()?.path !== isolationPath
            || currentResources.bibliography.file !== bibliographyFile
            || `${bibliographyFile.stat.mtime}:${bibliographyFile.stat.size}` !== bibliographyRevision
            || selectedItems.some((item) => !entries.some((entry) => entry.key === item.key))
            || !initialContext
            || !insertCitation(view, range, selectedItems, triggerType, { ...initialContext, mode: this.citationStyleFor() })) {
            new Notice(t("main.notice.citationInsertionRefused"));
          }
          releaseLock();
        },
        () => {
          releaseLock();
        },
      );

      modal.open();
    } catch {
      releaseLock();
    }
  }

  recordCitationOccurrence(
    targetFile: TFile | null | undefined,
    sourceFile: TFile,
    content: string,
    start: number,
    end: number
  ): void {
    if (!targetFile) return;
    void addCitationOccurrence(this.app, this.settings, targetFile, sourceFile, content, start, end).catch((error: unknown) => {
      console.error("Feuillets citation registry write", error);
      new Notice(t("main.notice.citationInsertedButNotIndexed"));
    });
  }

  /* A failure here never interrupts the citation insertion itself (already
     written to the text at this point), but it must not go unnoticed:
     generateBibliographyFile() no longer reads cite_count — it now receives
     the snapshot already displayed by the Research view — but this counter
     is still consumed by bibliographyEntriesForEditorialRoot()'s historical
     fallback and by Composition's Bibliography panel, for paths that don't
     yet have indexed registry occurrences. A silent failure here still
     surfaces eventually, but only on those historical paths. */
  markSourceCited(sourceFile: TFile): void {
    void editFrontmatter(this.app, sourceFile, (fm: SceneFrontmatter) => {
      fm.cite_count = (fm.cite_count || 0) + 1;
    }).catch((e: unknown) => {
      console.error(`Feuillets: compteur de citations non mis à jour (${sourceFile.path})`, e);
      new Notice(t("main.notice.citationInsertedButNotMarked"));
    });
  }

  /** Writes `Bibliographie.md` from the snapshot already computed and
   * displayed by the Research view (renderBibliographySection(),
   * views/base-feuillets-view.ts): neither the document scope nor the
   * BibTeX entries are recomputed here, only combined and formatted —
   * `bibliographyEntriesForFiles()` + `generateBibliography()`
   * (services/bibliography-generator.ts), no second engine here. What this
   * adds on top of the received snapshot: writing the file, the Notice and
   * error handling. */
  async generateBibliographyFile(input: ResearchBibliographyGenerationInput): Promise<void> {
    const sourceEntries = bibliographyEntriesForFiles(this.app, input.sourceFiles);
    const combined = [...sourceEntries, ...input.bibtexEntries];

    const content = generateBibliography(combined);
    if (!content) {
      new Notice(t("main.notice.noSourceCitedYet"));
      return;
    }
    try {
      const opLocale = getLocale();
      const outputFolder = await getOutputFolder(this.app, this.settings, opLocale);
      const outBase = outputFolder ? outputFolder.path : input.projectRoot.path;
      const projectLocale = detectProjectStructureLocale(this.app, input.projectRoot, opLocale);
      const bibliographyBasename = projectCreationNames(projectLocale).researchSections.bibliography;
      /* A legacy file in the other language's basename, already present at
         this exact output location, is reused in place rather than
         duplicated — a UI-language change alone must never spawn a second
         bibliography file next to the existing one. */
      const preferredPath = normalizePath(`${outBase}/${bibliographyBasename}.md`);
      const candidates = (["fr", "en", "es", "de", "pt-br", "tr"] as const)
        .map((locale) => normalizePath(`${outBase}/${projectCreationNames(locale).researchSections.bibliography}.md`));
      const path = candidates.find((candidate) =>
        this.app.vault.getAbstractFileByPath(candidate) instanceof TFile
      ) ?? preferredPath;
      const existing = this.app.vault.getAbstractFileByPath(path);
      if (existing instanceof TFile) await this.app.vault.modify(existing, content);
      else await this.app.vault.create(path, content);
      new Notice(t("main.notice.bibliographyGenerated", { path }));
    } catch (e) {
      /* Action déclenchée par un clic explicite : sans ce retour, l'échec se
         traduit par « rien ne se passe », indiscernable d'un bouton inerte. */
      console.error("Feuillets: génération de la bibliographie impossible", e);
      new Notice(t("main.notice.bibliographyNotGenerated"));
    }
  }

  unitLabel() { return t(getProjectType(this.app, this.settings) === "fiction" ? "unit.scene" : "unit.section"); }
  unitLabelPlural() { return t(getProjectType(this.app, this.settings) === "fiction" ? "unit.scenes" : "unit.sections"); }
  // Nom personnalisé (S.projectMeta[path].name, réglable dans
  // ManageProjectsModal) en priorité, sinon déduit du dossier (voir
  // folder-structure.js — gère la convention <Projet>/Manuscrit/).
  projectDisplayName(path: string): string {
    const custom = (this.settings.projectMeta[path] || {}).name;
    return custom && custom.trim() ? custom.trim() : projectDisplayName(path);
  }
  fmOf(file: TFile | null | undefined): SceneFrontmatter { return fmOf(this.app, file, this.settings); }
  titleFor(file: TFile): string { return titleFor(this.app, file); }
  shortTitleFor(file: TFile): string { return shortTitleFor(this.app, file); }
  compiledTitleFor(file: TFile): string | null { return compiledTitleFor(this.app, file); }
  folderNoteFor(folder: TFolder): TFile | null { return folderNoteFor(this.app, folder); }
  async getOrCreateFolderNote(folder: TFolder): Promise<TFile> { return getOrCreateFolderNote(this.app, folder); }
  tagsOf(file: TFile): string[] { return tagsOf(this.app, file); }
  labelOf(file: TFile): string { return this.labelsOf(file)[0] || ""; }
  labelsOf(file: TFile): string[] {
    const values = labelsOf(this.app, file);
    if (!values.length) return values;
    const palette = workspaceLabels(this.app, this.settings, file.parent);
    return [...new Set(values.map((value) => canonicalLabelValue(value, palette)))];
  }
  labelColor(name: string, folder?: TFolder | null): string | null {
    const context = folder === undefined ? this.getWorkspaceFolder() || this.getProjectFolder() : folder;
    return workspaceLabelColor(this.app, this.settings, context, name);
  }
  getStatusColor(name: string, folder?: TFolder | null): string | null {
    const context = folder === undefined ? this.getWorkspaceFolder() || this.getProjectFolder() : folder;
    return workspaceStatusColor(this.app, this.settings, context, name);
  }
  folderGoal(folder: TFolder): number { return folderGoal(this.settings, folder); }
  editorialRootFor(node: ProjectNode): TFolder | null {
    const root = this.getProjectFolder();
    if (!root) return null;
    return resolveEditorialRoot(this.app, this.settings, root, node);
  }

  /** LOT 5B — racine éditoriale de la portée RÉELLEMENT AFFICHÉE par
   * Édition → Composition : même source de vérité que le panneau Export
   * (CORRECTIF FINAL LOT 4, §2) — l'Aperçu central déjà ouvert sur ce
   * projet prime (`getCentralPreviewView()`), sinon la portée de session
   * (`activeExportScope`), sinon le projet global entier. Ne renvoie jamais
   * null tant qu'un projet est configuré ; jamais une seconde résolution de
   * portée indépendante ailleurs dans l'UI. */
  editorialRootForComposition(): TFolder | null {
    const globalRoot = this.getProjectFolder();
    if (!globalRoot) return null;
    const previewScope = this.getCentralPreviewView()?.compileScope;
    const scope = previewScope?.type === "file" && resolveEditorialDocument(this.app, this.settings, previewScope.path)
      ? this.activeExportScope : previewScope ?? this.activeExportScope;
    if (!scope) return globalRoot;
    const resolved = this.app.vault.getAbstractFileByPath(normalizePath(scope.projectRoot));
    return resolved instanceof TFolder ? resolved : globalRoot;
  }

  async refreshEditionContext(): Promise<void> {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS)) {
      const view = leaf.view;
      if (view instanceof SidebarFeuilletsView && view.activeTab === "project") {
        await view.refreshData();
      }
    }
  }

  /** Portée d'un dossier du Binder, rattachée à son ouvrage : la racine
   * éditoriale elle-même (racine globale ou ouvrage déclaré) devient une
   * portée project ; tout autre dossier, une portée folder dont projectRoot
   * est l'ouvrage qui le contient (la racine globale hors ouvrage). */
  compileScopeForFolder(folder: TFolder): CompileScope | null {
    const editorialRoot = this.editorialRootFor(folder);
    if (!editorialRoot) return null;
    if (folder.path === editorialRoot.path) return createProjectScope(editorialRoot.path);
    return createFolderScope(editorialRoot.path, folder.path);
  }

  /** Portée d'un feuillet du Binder, rattachée à son ouvrage (racine globale
   * hors ouvrage) — même règle que compileScopeForFolder. */
  getActiveEditorialScope(): CompileScope | null {
    const root = this.getProjectFolder();
    if (!root) return null;
    const view = this.app.workspace.getMostRecentLeaf?.(this.app.workspace.rootSplit)?.view;
    const previewScope = view instanceof PreviewView ? view.compileScope : null;
    const path = previewScope?.type === "file" ? previewScope.path
      : view instanceof MarkdownView ? view.file?.path : undefined;
    return path && resolveEditorialDocument(this.app, this.settings, path) ? createFileScope(root.path, path) : null;
  }

  compileScopeForFile(file: TFile): CompileScope | null {
    const root = this.getProjectFolder();
    if (root && manuscriptPathIsProtected(root, file.path)) {
      return resolveEditorialDocument(this.app, this.settings, file.path) ? createFileScope(root.path, file.path) : null;
    }
    const editorialRoot = this.editorialRootFor(file);
    if (!editorialRoot) return null;
    return createFileScope(editorialRoot.path, file.path);
  }

  /** Portée d'une multi-sélection du Binder : `editorialRootFor()` est
   * résolu pour CHAQUE chemin sélectionné. Si tous appartiennent à la même
   * racine éditoriale (tous dans le même ouvrage, ou tous hors ouvrage), la
   * portée selection prend CETTE racine comme projectRoot — une sélection
   * entièrement dans NEFES obtient donc `projectRoot: WARPI/NEFES`. Dès que
   * la sélection mélange plusieurs racines éditoriales (un fichier de NEFES
   * et un fichier hors ouvrage, par exemple), on retombe sur la racine
   * globale, comportement historique. Un chemin introuvable compte comme
   * racine globale — jamais une exception ici. */
  compileScopeForSelection(paths: string[]): CompileScope | null {
    const globalRoot = this.getProjectFolder();
    if (!globalRoot) return null;
    let commonRoot: TFolder | null = null;
    for (const path of paths) {
      const node = this.app.vault.getAbstractFileByPath(path);
      const nodeRoot = ((node instanceof TFile || node instanceof TFolder) && this.editorialRootFor(node)) || globalRoot;
      if (commonRoot === null) {
        commonRoot = nodeRoot;
      } else if (commonRoot.path !== nodeRoot.path) {
        commonRoot = globalRoot;
        break;
      }
    }
    return createSelectionScope((commonRoot || globalRoot).path, paths);
  }

  isValidEditorialRootPath(path: string): boolean {
    if (!path || typeof path !== "string") return false;
    const globalRoot = this.getProjectFolder();
    if (!globalRoot) return false;
    const cleanTargetPath = normalizePath(path.trim()).replace(/\/+$/, "");
    const cleanGlobalPath = normalizePath(globalRoot.path.trim()).replace(/\/+$/, "");
    if (cleanTargetPath === cleanGlobalPath) return true;
    const folder = this.app.vault.getAbstractFileByPath(cleanTargetPath);
    if (!(folder instanceof TFolder)) return false;
    return isOuvrageRoot(this.app, this.settings, globalRoot, folder);
  }
  depthOf(node: ProjectNode): number { return depthOf(this.app, this.settings, node, this.editorialRootFor(node)); }
  isFrontMatter(node: ProjectNode): boolean { return isFrontMatter(this.app, this.settings, node, this.editorialRootFor(node)); }
  /** Rôle du dossier — LOT 5B : le niveau 1 (parties/chapitres) suit
   *  désormais `effectiveComposition(...).level1Role` de sa racine
   *  éditoriale, la MÊME source que compile-export.ts, jamais un second
   *  calcul : un ouvrage (NEFES) avec son propre `level1Role` affiche donc
   *  dans le Binder exactement les rôles qu'il compile. */
  roleOfFolder(folder: TFolder): "chapitre" | "partie" {
    const editorialRoot = this.editorialRootFor(folder);
    const globalRoot = this.getProjectFolder();
    const level1RoleOverride = globalRoot && editorialRoot
      ? effectiveComposition(this.settings, globalRoot, editorialRoot).level1Role
      : undefined;
    return roleOfFolder(this.app, this.settings, folder, editorialRoot, level1RoleOverride);
  }
  /** Même principe que roleOfFolder() ci-dessus. */
  roleOfFile(file: TFile): "chapitre" | "scene" {
    const editorialRoot = this.editorialRootFor(file);
    const globalRoot = this.getProjectFolder();
    const level1RoleOverride = globalRoot && editorialRoot
      ? effectiveComposition(this.settings, globalRoot, editorialRoot).level1Role
      : undefined;
    return roleOfFile(this.app, this.settings, file, editorialRoot, level1RoleOverride);
  }
  getOrderedChildren(folder: TFolder | null | undefined, includeHidden = false): ProjectNode[] {
    return getOrderedChildren(this.app, this.settings, folder, includeHidden);
  }
  flattenFiles(folder: TFolder | null | undefined): TFile[] { return flattenFiles(this.app, this.settings, folder); }
  getManuscriptFiles(): TFile[] {
    const root = this.getProjectFolder();
    if (!root) return [];
    return this.flattenFiles(root);
  }
  chapterCount(root: TFolder | null | undefined): number { return chapterCount(this.app, this.settings, root); }
  getChapters(root: TFolder | null | undefined): ProjectNode[] { return getChapters(this.app, this.settings, root); }

  async maybeRenameResearchFile(file: TFile): Promise<void> { return maybeRenameResearchFile(this.app, this.settings, file); }
  async handleFilChanged(file: TFile): Promise<void> {
    try { await handleFilChanged(this.app, this.settings, this, file); } catch { /* gestionnaire d'evenement sur changement de fichier : une erreur ici ne doit jamais remonter a l'autrice en pleine ecriture */ }
  }

  entityMatchTags(entityFile: TFile) { return entityMatchTags(this.app, entityFile); }
  entityMatchNames(entityFile: TFile) { return entityMatchNames(this.app, entityFile); }
  async findAppearances(entityFile: TFile) { return findAppearances(this.app, this.settings, entityFile); }
  getResearchRoot() { return getResearchRoot(this.app, this.settings); }
  getChronoFolder(): TFolder | null { return getChronoFolder(this.app, this.settings); }

  /* ---- Association Binder ↔ Recherche ----
     Stockée par projet dans S.projectMeta[racine].researchFolderLinks :
     clé = chemin du dossier Binder (manuscrit), valeur = chemin du dossier
     Recherche associé. Le stockage est une simple map de chaînes ; aucun
     dossier physique n'est créé ni supprimé par ces méthodes. */

  /** Dossier Recherche associé à un dossier Binder du projet actif, s'il
   * existe toujours sur le disque. */
  getLinkedResearchFolder(binderNode: TAbstractFile): TFolder | null {
    const root = this.getProjectFolder();
    if (!root) return null;
    const meta = this.settings.projectMeta[root.path];
    const linked = meta && meta.researchFolderLinks
      ? meta.researchFolderLinks[binderNode.path]
      : null;
    if (!linked) return null;
    const f = this.app.vault.getAbstractFileByPath(linked);
    return f instanceof TFolder ? f : null;
  }

  /** Associe (ou remplace) le dossier Recherche d'un nœud Binder
   * (dossier ou fichier Markdown). */
  async setLinkedResearchFolder(
    binderNode: TAbstractFile,
    researchFolder: TFolder
  ): Promise<void> {
    const root = this.getProjectFolder();
    if (!root) return;
    const S = this.settings;
    if (!S.projectMeta[root.path]) S.projectMeta[root.path] = {};
    const meta = S.projectMeta[root.path];
    if (!meta.researchFolderLinks) meta.researchFolderLinks = {};
    meta.researchFolderLinks[binderNode.path] = researchFolder.path;
    await this.saveSettings();
    // §10/§17 : un lien (re)créé peut faire apparaître une paire canonique —
    // jamais de Canvas recréé ici, seul le refresh recalcule titres/menus.
    this.carnetLifecycle?.refresh();
  }

  /** Détache le dossier Recherche associé : supprime SEULEMENT l'entrée de
   * la map — aucun dossier physique n'est supprimé ni déplacé. */
  async removeLinkedResearchFolder(binderNode: TAbstractFile): Promise<void> {
    const root = this.getProjectFolder();
    if (!root) return;
    const meta = this.settings.projectMeta[root.path];
    if (!meta || !meta.researchFolderLinks) return;
    if (delete meta.researchFolderLinks[binderNode.path]) {
      await this.saveSettings();
      // §10/§17 : le dossier Recherche détaché redevient autonome, le Carnet
      // Binder est conservé tel quel — jamais de suppression, seul le
      // refresh recalcule titres/menus vers ce nouvel état.
      this.carnetLifecycle?.refresh();
    }
  }

  /** Dossiers Recherche associés depuis le Binder du projet actif,
   * regroupés par dossier réel (un même dossier de recherche peut être
   * associé à plusieurs nœuds du Binder — dossier ou fichier Markdown).
   * Ignore silencieusement toute association orpheline : dossier
   * Recherche disparu du disque, ou nœud Binder qui n'existe plus (aucune
   * entrée n'est modifiée ni supprimée des settings pour autant — voir
   * remapResearchFolderLinks pour le seul mécanisme de nettoyage). */
  getLinkedResearchFolders(): { folder: TFolder; binderNodes: TAbstractFile[] }[] {
    const root = this.getProjectFolder();
    if (!root) return [];
    const meta = this.settings.projectMeta?.[root.path];
    const links = meta && meta.researchFolderLinks ? meta.researchFolderLinks : null;
    if (!links) return [];
    const byPath = new Map<string, { folder: TFolder; binderNodes: TAbstractFile[] }>();
    for (const [binderPath, folderPath] of Object.entries(links)) {
      const folder = this.app.vault.getAbstractFileByPath(folderPath);
      if (!(folder instanceof TFolder)) continue;
      const binderNode = this.app.vault.getAbstractFileByPath(binderPath);
      if (!binderNode) continue;
      const entry = byPath.get(folder.path);
      if (entry) entry.binderNodes.push(binderNode);
      else byPath.set(folder.path, { folder, binderNodes: [binderNode] });
    }
    return [...byPath.values()];
  }

  /** Remappe les liens Binder→Recherche de TOUS les projets connus (pas
   * seulement le projet actif) après un renommage/déplacement. */
  remapResearchFolderLinks(oldPath: string, newPath: string): void {
    const result = remapFeuilletsPathReferences(this.settings, oldPath, newPath);
    if (result.changed) void this.saveSettings();
  }
  listCompiledFilePaths() { return listCompiledFilePaths(this.app, this.settings); }
  parseStoryDate(raw: unknown, file: TFile | null = null) { return parseStoryDate(raw, file); }

  /** LOT 5B — `root` est la racine ACTUELLEMENT AFFICHÉE par le Binder
   * (projet global, ou le dossier isolé) : sa composition effective fournit
   * `chapterNumbering`/`sceneNumbering`, jamais les réglages globaux bruts
   * — un ouvrage isolé (NEFES) affiche donc sa propre numérotation. Les
   * rôles (helpers.roleOfFolder) restent this.roleOfFolder(), déjà
   * editorial-root-aware pour CHAQUE nœud (voir plus haut). */
  buildNumbering(root: TFolder): Map<string, string> {
    const globalRoot = this.getProjectFolder();
    const composition = globalRoot ? effectiveComposition(this.settings, globalRoot, root) : null;
    const rawChapter = this.settings.chapterNumbering;
    const rawScene = this.settings.sceneNumbering;
    const fallbackChapter = typeof rawChapter === "string" ? rawChapter : "";
    const fallbackScene = typeof rawScene === "string" ? rawScene : "";
    const numberingSettings: { chapterNumbering?: string; sceneNumbering?: string } = {
      chapterNumbering: composition?.chapterNumbering ?? fallbackChapter,
      sceneNumbering: composition?.sceneNumbering ?? fallbackScene,
    };
    /* numbering.ts est volontairement pur (testable sans coffre) : son
       NumberingNode est une forme générique, pas TFile/TFolder — d'où les
       casts, seul point de jonction entre les deux mondes. */
    const helpers = {
      getOrderedChildren: (f: TFolder) => this.getOrderedChildren(f),
      roleOfFolder: (f: TFolder) => this.roleOfFolder(f),
      isFrontMatter: (node: ProjectNode) => this.isFrontMatter(node),
      isFolder: (node: unknown) => node instanceof TFolder,
    };
    return buildNumbering(
      numberingSettings,
      root as unknown as Parameters<typeof buildNumbering>[1],
      helpers as unknown as Parameters<typeof buildNumbering>[2]
    );
  }

  async getWordCounts(files: TFile[]): Promise<
    Map<string, { mtime: number; wc: number; chars: number; charsNoSpaces: number; sentences: number; paragraphs: number }>
  > {
    if (!this._wcCache) this._wcCache = new Map();
    const cache = this._wcCache;
    let misses: TFile[] | null = null;
    for (const f of files) {
      const hit = cache.get(f.path);
      if (!hit || hit.mtime !== f.stat.mtime) (misses || (misses = [])).push(f);
    }
    if (misses) {
      await Promise.all(
        misses.map(async (f) => {
          const content = await this.app.vault.cachedRead(f);
          const clean = stripWritingNoise(content);
          cache.set(f.path, {
            mtime: f.stat.mtime,
            wc: countWords(content),
            chars: clean.length,
            charsNoSpaces: clean.replace(/\s/g, "").length,
            sentences: countSentences(clean),
            paragraphs: countParagraphs(clean),
          });
        })
      );
    }
    if (cache.size > files.length) {
      const alive = new Set(files.map((f) => f.path));
      for (const key of cache.keys()) if (!alive.has(key)) cache.delete(key);
    }
    return cache;
  }

  async wordCountOfFolder(folder: TFolder | null | undefined): Promise<number> {
    const files = this.flattenFiles(folder);
    const counts = await this.getWordCounts(files);
    let total = 0;
    for (const f of files) total += counts.get(f.path)?.wc || 0;
    return total;
  }

  /* ---- Statistiques quotidiennes du Journal, par projet ----
     Chantier « stats par projet » : main.ts est l'unique propriétaire de
     l'actualisation (plus aucune dépendance au rendu du Board, voir
     views/board-view.ts). Les méthodes suivantes couvrent le cycle de vie
     complet : migration ponctuelle de l'historique legacy, file « single
     flight » (aucun wordCountOfFolder()/saveSettings() concurrent issus de
     ce mécanisme, voir Correctif « concurrence »), debounce dédié,
     rafraîchissement ciblé et arrêt propre au déchargement. */

  /** Migre l'historique global legacy `settings.stats` vers
   *  `projectMeta[projet actif].journalStats`. Un projet actif valide est
   *  requis pour agir DU TOUT (sinon migration différée, rien supprimé,
   *  §13). Trois cas ensuite :
   *  - `settings.stats` réellement vide -> aucun changement (`false`) ;
   *  - au moins une entrée VALIDE -> fusion (mergeLegacyStats, les dates
   *    déjà propres au projet priment) puis `settings.stats` vidé (`true`) ;
   *  - entrées présentes mais TOUTES invalides -> rien à fusionner, mais
   *    `settings.stats` est quand même vidé : cette purge compte comme une
   *    modification à sauvegarder (`true`), jamais un faux `false` qui
   *    laisserait des déchets illisibles en place indéfiniment (Correctif
   *    « legacy invalide »).
   *  Ne sauvegarde jamais elle-même — l'appelant décide du moment de
   *  saveSettings(), une seule fois. */
  migrateLegacyJournalStats(): boolean {
    const rawStats = this.settings.stats;
    const hasLegacyEntries = typeof rawStats === "object" && rawStats !== null && Object.keys(rawStats).length > 0;
    if (!hasLegacyEntries) return false;
    const root = this.getProjectFolder();
    if (!root) return false;
    const legacy = validateStatsTable(rawStats);
    if (Object.keys(legacy).length > 0) {
      if (!this.settings.projectMeta[root.path]) this.settings.projectMeta[root.path] = {};
      const meta = this.settings.projectMeta[root.path];
      meta.journalStats = mergeLegacyStats(validateStatsTable(meta.journalStats), legacy);
    }
    this.settings.stats = {};
    return true;
  }

  /** Point d'entrée PUBLIC unique du mécanisme — file « single flight » : si
   *  un passage est déjà en cours, cet appel ne lance JAMAIS un second
   *  wordCountOfFolder()/saveSettings() concurrent, il mémorise qu'un
   *  passage supplémentaire est nécessaire (`_journalStatsRerunNeeded`, un
   *  simple booléen — plusieurs demandes rapprochées pendant le même
   *  passage ne provoquent jamais plus d'UN seul passage supplémentaire) et
   *  retourne la MÊME Promise que le passage en cours : tous les appelants
   *  concurrents attendent ainsi la même opération, qui ne se résout
   *  qu'après le passage le plus récent — jamais un résultat périmé. Ne
   *  démarre aucun passage après déchargement (§10). */
  async updateJournalStatsForActiveProject(): Promise<void> {
    if (this._journalStatsUnloaded) return;
    if (this._journalStatsRun) {
      this._journalStatsRerunNeeded = true;
      return this._journalStatsRun;
    }
    this._journalStatsRun = this.runJournalStatsPasses();
    return this._journalStatsRun;
  }

  /** Boucle du « single flight » : un passage, puis — SEULEMENT si une
   *  nouvelle demande a été enregistrée pendant ce passage — un unique
   *  passage supplémentaire avec l'état le plus récent. Jamais de délai
   *  artificiel ni de boucle d'attente active : chaque itération n'est
   *  qu'une continuation directe de la Promise du passage précédent. */
  async runJournalStatsPasses(): Promise<void> {
    try {
      do {
        this._journalStatsRerunNeeded = false;
        await this.runJournalStatsPass();
      } while (this._journalStatsRerunNeeded && !this._journalStatsUnloaded);
    } finally {
      this._journalStatsRun = null;
    }
  }

  /** UN passage : migre le legacy si nécessaire, capture le chemin et la
   *  racine du projet actif AVANT le calcul asynchrone (wordCountOfFolder),
   *  puis revérifie le projet actif ET l'état de déchargement APRÈS (§6) —
   *  un résultat périmé (projet changé, ou plugin déchargé pendant le
   *  calcul) n'écrit jamais rien et ne rafraîchit jamais l'interface ;
   *  la Promise de lecture elle-même n'est jamais annulée, son résultat est
   *  simplement ignoré (§10). Si le total n'a pas changé (et qu'aucune
   *  migration n'a eu lieu), aucune sauvegarde ni rafraîchissement. */
  async runJournalStatsPass(): Promise<void> {
    const migrated = this.migrateLegacyJournalStats();
    const projectPath = this.settings.projectFolder;
    const root = this.getProjectFolder();
    if (!projectPath || !root) {
      if (migrated) await this.saveSettings();
      return;
    }
    const total = await this.wordCountOfFolder(root);
    if (this._journalStatsUnloaded) return;
    if (this.settings.projectFolder !== projectPath) {
      if (migrated) await this.saveSettings();
      return;
    }
    if (!this.settings.projectMeta[projectPath]) this.settings.projectMeta[projectPath] = {};
    const meta = this.settings.projectMeta[projectPath];
    const { table, changed } = recordDailyTotal(validateStatsTable(meta.journalStats), todayKey(), total);
    if (!changed && !migrated) return;
    meta.journalStats = table;
    await this.saveSettings();
    if (this._journalStatsUnloaded) return;
    void this.updateStatusBar();
    this.refreshJournalViews();
  }

  /** Programme une actualisation DEBOUNCÉE des statistiques quotidiennes du
   *  projet actif — timer DÉDIÉ (_journalStatsTimer), indépendant de
   *  refreshView()/_refreshTimer (Board/Binder) : des événements rapprochés
   *  (plusieurs fichiers créés/modifiés d'affilée) se regroupent en UN seul
   *  calcul (le « single flight » ci-dessus regroupe en plus tout
   *  chevauchement de calculs déjà lancés). Jamais appelée depuis
   *  editor-change — les statistiques portent sur l'état PERSISTÉ du Vault,
   *  pas une valeur transitoire de l'éditeur. Aucun nouveau timer après
   *  déchargement (§10). */
  scheduleJournalStatsUpdate(delay = 1500): void {
    if (this._journalStatsUnloaded) return;
    window.clearTimeout(this._journalStatsTimer);
    this._journalStatsTimer = window.setTimeout(() => {
      void this.updateJournalStatsForActiveProject();
    }, delay);
  }

  /** Partie du déchargement propre aux statistiques du Journal (§10) :
   *  annule le timer programmé, empêche tout nouveau passage d'être lancé
   *  (scheduleJournalStatsUpdate/updateJournalStatsForActiveProject
   *  deviennent des no-op) et fait ignorer par un passage déjà en cours son
   *  résultat — sans rien écrire ni rafraîchir l'interface après ce point
   *  (voir runJournalStatsPass). La Promise wordCountOfFolder en cours
   *  n'est jamais annulée : son résultat est simplement ignoré. */
  stopJournalStatsForUnload(): void {
    this._journalStatsUnloaded = true;
    window.clearTimeout(this._journalStatsTimer);
  }

  /** Rafraîchit UNIQUEMENT les vues Journal effectivement ouvertes (§7) —
   *  jamais renderAllViews() : Board/Binder/etc. n'ont rien à voir avec une
   *  actualisation des statistiques quotidiennes. Couvre l'ancien type de
   *  vue autonome VIEW_JOURNAL (compat) et le panneau latéral unifié,
   *  seulement quand son onglet Journal est effectivement affiché. */
  refreshJournalViews(): void {
    for (const type of [VIEW_JOURNAL, VIEW_SIDEBAR_FEUILLETS]) {
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof JournalView || view instanceof SidebarFeuilletsView) void view.refreshJournalData();
      }
    }
  }

  refreshRewriteHistoryViews(root?: TFolder): void {
    if (root && root !== this.getProjectFolder()) return;
    for (const type of [VIEW_JOURNAL, VIEW_NOTES, VIEW_SIDEBAR_FEUILLETS]) {
      for (const { view } of this.app.workspace.getLeavesOfType(type)) {
        if (view instanceof JournalView || view instanceof NotesView || view instanceof SidebarFeuilletsView) void view.refreshRewriteHistory();
      }
    }
  }

  pushHistory(entry: MoveHistoryEntry): void {
    if (!this.moveStack) this.moveStack = [];
    this.moveStack.push(entry);
    if (this.moveStack.length > 30) this.moveStack.shift();
  }

  /* Enfants de `parent` réordonnés selon un instantané de noms pris avant un
     déplacement (voir pushHistory), pour la commande « Annuler le dernier
     déplacement » — dont les deux branches écrivent ensuite le résultat
     différemment (writeOrder / applySiblingOrder). */
  orderFromSnapshot(parent: TFolder, names: string[]): ProjectNode[] {
    return orderFromSnapshot(this.getOrderedChildren(parent), names);
  }

  async writeOrder(parent: TFolder, orderedChildren: ProjectNode[]): Promise<void> {
    const previousOrder = Array.isArray(this.settings.orders[parent.path])
      ? [...this.settings.orders[parent.path]]
      : undefined;
    const previousFolderPositions = new Map<string, number | undefined>();
    for (const child of orderedChildren) {
      if (child instanceof TFolder) {
        previousFolderPositions.set(child.path, this.settings.folderPositions[child.path]);
      }
    }
    const changedFiles: Array<{ file: TFile; previousOrder: unknown }> = [];
    const rollbackOrder = async (): Promise<void> => {
      if (previousOrder === undefined) delete this.settings.orders[parent.path];
      else this.settings.orders[parent.path] = previousOrder;
      for (const [childPath, prevPos] of previousFolderPositions) {
        if (prevPos === undefined) delete this.settings.folderPositions[childPath];
        else this.settings.folderPositions[childPath] = prevPos;
      }
      for (const { file, previousOrder: prevYamlOrder } of changedFiles) {
        try {
          await editFrontmatter(this.app, file, (fm) => {
            if (prevYamlOrder === undefined) delete fm.order;
            else fm.order = prevYamlOrder;
          });
        } catch (rollbackError) {
          console.error("Feuillets: failed to roll back YAML order after failed save", file.path, rollbackError);
        }
      }
    };

    for (let i = 0; i < orderedChildren.length; i++) {
      const child = orderedChildren[i];
      if (child instanceof TFile) {
        const currentOrder = this.fmOf(child).order;
        if (parseInt(String(currentOrder), 10) !== i + 1) {
          try {
            await editFrontmatter(this.app, child, (fm) => { fm.order = i + 1; });
            changedFiles.push({ file: child, previousOrder: currentOrder });
          } catch (error) {
            await rollbackOrder();
            new Notice(`${t("notes.properties.saveFailed", { key: "order" })}\n${child.path}`);
            throw error;
          }
        }
      }
    }
    this.settings.orders[parent.path] = orderedChildren.map((child) => child.name);
    orderedChildren.forEach((child, index) => {
      if (child instanceof TFolder) this.settings.folderPositions[child.path] = index + 1;
    });

    const usesDefaultSave = this.saveSettings === FeuilletsPlugin.prototype.saveSettings;
    let saveResult: { status: "saved" } | { status: "aborted" };
    try {
      saveResult = usesDefaultSave
        ? await getSettingsPersistence(this).saveSettingsWithStatus()
        : (await this.saveSettings(), { status: "saved" } as const);
    } catch (error) {
      await rollbackOrder();
      throw error;
    }

    if (saveResult.status === "aborted") {
      await rollbackOrder();
    }
  }

  async applySiblingOrder(parent: TFolder, orderedChildren: ProjectNode[], recordHistory = true): Promise<void> {
    if (recordHistory) {
      this.pushHistory({
        type: "reorder",
        parentPath: parent.path,
        order: this.getOrderedChildren(parent).map((c) => c.name),
      });
    }
    await this.writeOrder(parent, orderedChildren);
    if (
      this.saveSettings === FeuilletsPlugin.prototype.saveSettings &&
      getSettingsPersistence(this).getLastSaveResult()?.status === "aborted"
    ) {
      return;
    }
    /* LOT 5B — confinement à l'ouvrage : voir moveNode() plus bas. */
    {
      const editorialRoot = this.editorialRootFor(parent);
      const globalRoot = this.getProjectFolder();
      const autoRename = globalRoot && editorialRoot
        ? effectiveComposition(this.settings, globalRoot, editorialRoot).autoRename
        : this.settings.autoRename;
      if (autoRename && editorialRoot) await this.renumberTitles(editorialRoot);
    }
  }

  async moveNode(node: ProjectNode, srcParent: TFolder, destFolder: TFolder, insertIndex: number): Promise<void> {
    if (node.path === destFolder.path) return;
    if (node instanceof TFolder && (destFolder.path === node.path || destFolder.path.startsWith(node.path + "/"))) {
      new Notice(t("main.notice.cannotMoveFolderIntoItself"));
      return;
    }
    const projectRoot = this.getProjectFolder();
    const movingProjectDraft = node instanceof TFile && projectRoot !== null && isProjectDraft(projectRoot, node);
    const destPath = movingProjectDraft && node.basename === destFolder.name && srcParent.path !== destFolder.path
      ? nextAvailablePromotedDraftPath(this.app, destFolder, node)
      : normalizePath(`${destFolder.path}/${node.name}`);
    if (this.app.vault.getAbstractFileByPath(destPath)) {
      new Notice(t("main.notice.alreadyExistsIn", { name: node.name, folder: destFolder.name }));
      return;
    }
    this.pushHistory({
      type: "move",
      nodeName: node.name,
      srcParentPath: srcParent.path,
      destFolderPath: destFolder.path,
      srcOrder: this.getOrderedChildren(srcParent).map((c) => c.name),
      destOrder: this.getOrderedChildren(destFolder).map((c) => c.name),
    });
    const srcRemaining = this.getOrderedChildren(srcParent).filter((c) => c.path !== node.path);
    await this.app.fileManager.renameFile(node, destPath);
    const movedNow = this.app.vault.getAbstractFileByPath(destPath);
    const destChildren = this.getOrderedChildren(destFolder).filter((c) => c.path !== destPath);
    const at = Math.min(insertIndex, destChildren.length);
    destChildren.splice(at, 0, movedNow as ProjectNode);
    await this.writeOrder(destFolder, destChildren);
    await this.writeOrder(srcParent, srcRemaining);
    /* LOT 5B — confinement à l'ouvrage : la renumérotation part de la
       racine éditoriale de LA DESTINATION (où le nœud déplacé vit
       désormais), avec le déclenchement (`autoRename`), le mode et le
       préfixe de CETTE racine — jamais de la racine globale, jamais celle
       d'un ouvrage voisin. */
    {
      const editorialRoot = this.editorialRootFor(destFolder);
      const globalRoot = this.getProjectFolder();
      const autoRename = globalRoot && editorialRoot
        ? effectiveComposition(this.settings, globalRoot, editorialRoot).autoRename
        : this.settings.autoRename;
      if (autoRename && editorialRoot) await this.renumberTitles(editorialRoot);
    }
    /* Un fichier qui porte EXACTEMENT le nom de son nouveau dossier parent
       devient sa "note de dossier" (synopsis/description, convention
       partagée avec getOrderedChildren dans folder-structure.js) au lieu
       d'une scène normale — donc invisible dans toutes les vues (Binder,
       Cartes, Plan…) sans le moindre signe. Sans cet avertissement,
       glisser par erreur « Postface.md » dans un dossier « Postface » fait
       "disparaître" le fichier sans explication. */
    if (movedNow instanceof TFile && movedNow.basename === destFolder.name) {
      new Notice(
        t("main.notice.becameFolderNote", { name: node.name, folder: destFolder.name }),
        10000
      );
      return;
    }
    const movedName = movedNow instanceof TFile ? this.titleFor(movedNow) : "";
    new Notice(t("main.notice.moved", { name: movedName || node.name }));
  }

  /** « Déplacer vers un projet… » (menu contextuel d'un brouillon) —
   * opération dédiée à racines source/cible EXPLICITES (voir
   * moveDraftToProjectFolder, services/project-drafts.ts), jamais moveNode
   * ci-dessus qui suppose toujours le projet ACTIF des deux côtés. Le
   * brouillon quitte `_Feuillets/Drafts` : sa racine éditoriale change, il
   * devient un feuillet ordinaire du projet cible (compilable normalement,
   * plus jamais projeté comme brouillon). Contenu, frontmatter et statut du
   * brouillon restent strictement inchangés — voir
   * moveDraftToProjectFolder, qui ne touche jamais `fm.order` ni aucune
   * autre propriété YAML. */
  async moveDraftToProject(file: TFile, destProjectRootPath: string, destFolderPath: string): Promise<boolean> {
    const moved = await moveDraftToProjectFolder(this.app, this.settings, file, destFolderPath);
    if (!moved) {
      new Notice(t("main.notice.draftMoveDestinationGone"));
      return false;
    }
    await this.saveSettings();
    /* `destFolder` vient d'être résolu avec succès par
       moveDraftToProjectFolder : sa racine de projet existe donc forcément
       aussi (un dossier n'existe jamais sans ses ancêtres) — switchProject
       ne peut échouer ici que si le projet disparaît entre les deux appels,
       cas extrême sans notice dédiée, comme ailleurs dans le plugin. */
    await this.switchProject(destProjectRootPath);
    const leaf = this.getLeafForOpeningFile();
    void openFileActivating(this.app, leaf, moved);
    this.renderAllViews(true);
    new Notice(
      t("main.notice.draftMovedToProject", {
        name: this.titleFor(moved) || moved.basename,
        project: this.projectDisplayName(destProjectRootPath),
      })
    );
    return true;
  }

  chapterPattern(): RegExp {
    const prefix = escapeRegExp(String(this.settings.renamePrefix || "chapitre"));
    return new RegExp(`^${prefix}\\s*\\d+$`, "i");
  }

  /** LOT 5B — `root` est la racine ÉDITORIALE à renuméroter (racine
   * globale ou ouvrage, voir applySiblingOrder()/moveNode() ci-dessus) :
   * mode, préfixe ET rôles (via this.roleOfFolder/roleOfFile, déjà
   * editorial-root-aware) suivent tous la composition effective de CETTE
   * racine — jamais celle d'un ouvrage voisin ni de la racine globale par
   * défaut. Comportement historique strictement inchangé quand `root` est
   * la racine globale elle-même (composition globale = réglages bruts). */
  renumberTitles(root: TFolder): Promise<number> {
    return enqueueRenumber(this, async () => {
      const globalRoot = this.getProjectFolder();
      const composition = globalRoot ? effectiveComposition(this.settings, globalRoot, root) : null;
      const chapMode = composition?.chapterNumbering || "continu";
      const prefix = composition?.renamePrefix || "chapitre";

      const host: ChapterRenumberHost = {
        getOrderedChildren: (folder) => this.getOrderedChildren(folder),
        roleOfFolder: (folder) => this.roleOfFolder(folder),
        roleOfFile: (file) => this.roleOfFile(file),
        isFrontMatter: (node) => this.isFrontMatter(node),
        isOuvrageRoot: (folder) => Boolean(globalRoot && isOuvrageRoot(this.app, this.settings, globalRoot, folder)),
        folderNoteFor: (folder) => folderNoteFor(this.app, folder),
        readFrontmatterTitle: (file) => {
          const raw = this.fmOf(file).title;
          return typeof raw === "string" ? raw.trim() : "";
        },
        titleFor: (file) => this.titleFor(file),
        renameNode: (node, newPath) => this.app.fileManager.renameFile(node, newPath),
        editFileTitle: async (file, nextTitle) => {
          await editFrontmatter(this.app, file, (fm) => {
            if (nextTitle === undefined) delete fm.title;
            else fm.title = nextTitle;
          });
        },
        findExistingCaseInsensitive: (targetPath, ignoreNode) => {
          const norm = normalizePath(targetPath);
          const slash = norm.lastIndexOf("/");
          const parentPath = slash > 0 ? norm.slice(0, slash) : "";
          const targetLower = (slash > 0 ? norm.slice(slash + 1) : norm).toLowerCase();
          const parent = parentPath ? this.app.vault.getAbstractFileByPath(parentPath) : this.app.vault.getRoot();
          if (parent instanceof TFolder) {
            for (const child of parent.children) {
              if (child !== ignoreNode && child.name.toLowerCase() === targetLower) return child;
            }
          }
          const direct = this.app.vault.getAbstractFileByPath(norm);
          return direct && direct !== ignoreNode ? direct : null;
        },
        flushRenameMaintenance: () => getRenameMaintenanceQueue(this).flush(),
      };

      const renameSeqBefore = vaultRenameSeqByPlugin.get(this) ?? 0;
      const result = await executeChapterRenumbering(host, root, {
        chapterNumbering: chapMode,
        renamePrefix: prefix,
      });

      if (result.status === "blocked") {
        lastRenumberOutcomeByPlugin.set(this, { status: "blocked", changed: 0 });
        const paths = result.collisions.map((c) => `${c.path} → ${c.targetPath}`).join(", ");
        emitSettingsWarning(this, t("main.notice.renumberBlocked", { paths: paths || root.path }));
        return 0;
      }
      if (result.status === "rolled-back") {
        lastRenumberOutcomeByPlugin.set(this, { status: "rolled-back", changed: 0 });
        emitSettingsWarning(this, t("main.notice.renumberRolledBack"));
        return 0;
      }
      if (result.status === "rollback-partial") {
        lastRenumberOutcomeByPlugin.set(this, { status: "rollback-partial", changed: 0 });
        const paths = result.rollbackFailures.map((f) => `${f.currentPath} → ${f.targetPath}`).join(", ");
        emitSettingsWarning(this, t("main.notice.renumberRollbackPartial", { paths }));
        return 0;
      }

      // Simultaneously synchronize settings.orders and folderPositions only when
      // vault.on("rename") did not already remap them during execution.
      const vaultRenameAlreadyRemapped = (vaultRenameSeqByPlugin.get(this) ?? 0) !== renameSeqBefore;
      if (result.folderRenames.size > 0) {
        if (!vaultRenameAlreadyRemapped) {
          const nextPositions: Record<string, number> = {};
          for (const [path, pos] of Object.entries(this.settings.folderPositions)) {
            const mapped = result.folderRenames.get(path);
            if (mapped !== undefined) {
              nextPositions[mapped] = pos;
            } else if (!(path in nextPositions)) {
              nextPositions[path] = pos;
            }
          }
          this.settings.folderPositions = nextPositions;

          const nameMapByParent = new Map<string, Map<string, string>>();
          for (const [oldPath, newPath] of result.folderRenames) {
            const slash = oldPath.lastIndexOf("/");
            const parentPath = slash > 0 ? oldPath.slice(0, slash) : "";
            const oldName = slash > 0 ? oldPath.slice(slash + 1) : oldPath;
            const newSlash = newPath.lastIndexOf("/");
            const newName = newSlash > 0 ? newPath.slice(newSlash + 1) : newPath;
            let map = nameMapByParent.get(parentPath);
            if (!map) {
              map = new Map<string, string>();
              nameMapByParent.set(parentPath, map);
            }
            map.set(oldName, newName);
          }
          for (const [parentPath, renameMap] of nameMapByParent) {
            const savedOrder = this.settings.orders[parentPath];
            if (Array.isArray(savedOrder)) {
              this.settings.orders[parentPath] = savedOrder.map((name) => renameMap.get(name) ?? name);
            }
          }
        }

        if (this.moveStack) {
          remapMoveHistoryPaths(this.moveStack, result.folderRenames);
        }
      }

      if (result.failedFiles.length) {
        new Notice([t("notes.properties.saveFailed", { key: "title" }), ...result.failedFiles].join("\n"));
      }
      if (result.changed > 0) {
        const usesDefaultSave = this.saveSettings === FeuilletsPlugin.prototype.saveSettings;
        try {
          if (usesDefaultSave) {
            const saveResult = await getSettingsPersistence(this).saveSettingsWithStatus();
            if (saveResult.status === "aborted") {
              console.warn("Feuillets: renumberTitles settings persistence aborted", saveResult.reason);
              lastRenumberOutcomeByPlugin.set(this, {
                status: "settings-aborted",
                changed: result.changed,
                reason: saveResult.reason,
              });
              emitSettingsWarning(this, t("main.notice.renumberSettingsNotSaved"));
              return result.changed;
            }
          } else {
            await this.saveSettings();
          }
        } catch (error) {
          console.error("Feuillets: renumberTitles failed to persist settings", error);
          lastRenumberOutcomeByPlugin.set(this, {
            status: "settings-error",
            changed: result.changed,
            reason: error instanceof Error ? error.message : String(error),
          });
          emitSettingsWarning(this, t("main.notice.renumberSettingsNotSaved"));
          return result.changed;
        }
      }
      lastRenumberOutcomeByPlugin.set(this, { status: "ok", changed: result.changed });
      return result.changed;
    });
  }

  async ensureFolder(path: string): Promise<TAbstractFile> { return ensureFolder(this.app, path); }
  async snapshotFile(file: TFile, root: TFolder): Promise<string> { return snapshotFile(this.app, file, root); }
  async initProjectStructure(identity?: { title?: string; author?: string }): Promise<void> { return initProjectStructure(this.app, this.settings, identity, getLocale()); }

  /** Duplique le dossier manuscrit d'un projet existant (identifié par son
   * chemin) en dossier de référence figé — volontairement PAS ajouté à
   * settings.projects : ce n'est pas un projet basculable, juste une copie
   * qu'on consulte au besoin depuis l'explorateur de fichiers d'Obsidian.
   * Le projet actif ne change pas. */
  async duplicateProject(path: string, label: string): Promise<string | null> {
    const folder = this.app.vault.getAbstractFileByPath(path);
    if (!(folder instanceof TFolder)) {
      new Notice(t("main.notice.folderNotFound"));
      return null;
    }
    let destPath: string;
    try {
      destPath = await duplicateProjectFolder(this.app, folder, label, this.settings);
    } catch (e) {
      new Notice((e instanceof Error ? e.message : "") || t("main.notice.duplicationImpossible"));
      return null;
    }
    await this.saveSettings();
    new Notice(t("main.notice.versionDuplicated", { path: destPath }), 8000);
    this.renderAllViews(true);
    return destPath;
  }

  async duplicateCompleteProject(path: string, label: string): Promise<string | null> {
    const scopedSettings = { ...this.settings, projectFolder: path };
    const project = getProjectRoot(this.app, scopedSettings);
    const safeLabel = label.trim().replace(/[\\/:*?"<>|]/g, "-");
    if (!project || !safeLabel) return null;
    const folder = `${project.name} (${safeLabel})`;
    const parent = project.parent?.path;
    const destination = parent && parent !== "/" ? normalizePath(`${parent}/${folder}`) : folder;
    if (!(await this.flushContinuWritesForProject(path))) {
      new Notice(t("feuil.export.flushFailed"));
      return null;
    }
    try {
      const archive = await buildFeuilProjectArchive(this.app, scopedSettings, {
        createdByVersion: this.manifest.version, packageId: crypto.randomUUID(), createdAt: new Date().toISOString(),
      });
      const result = await materializeFeuilProjectImport(this.app, await buildFeuilProjectImportPlan(archive.data), destination);
      applyFeuilProjectImportSettings(this.settings, result);
      await this.saveSettings();
      this.renderAllViews(true);
      new Notice(t("modal.duplicateProject.success", { path: destination }));
      return destination;
    } catch (error) {
      new Notice(t("modal.duplicateProject.failed", { message: error instanceof Error ? error.message : "" }));
      return null;
    }
  }

  /** Enregistre un dossier existant (n'importe quel dossier du vault) comme
   * projet Feuillets, sans le déplacer ni le modifier. Le dossier est ajouté
   * à la liste des projets — il peut ensuite être ouvert normalement. Refuse
   * un dossier déjà enregistré pour éviter les doublons. */
  async registerExistingProjectFolder(path: string): Promise<void> {
    const folder = this.app.vault.getAbstractFileByPath(path);
    if (!(folder instanceof TFolder)) {
      new Notice(t("main.notice.folderNotFound"));
      return;
    }

    // Vérifier que le dossier n'est pas déjà un projet
    if (this.settings.projects.includes(path)) {
      new Notice(t("main.notice.alreadyAProject", { name: folder.name }));
      return;
    }

    // Afficher la modale de sélection du mode
    const { TransformToProjectModal } = await import("./ui/project-modals.js");
    new TransformToProjectModal(this.app, this, path).open();
  }

  getVersionsRoot(): TFolder | null { return getVersionsRoot(this.app, this.getProjectFolder()); }

  /** Étiquette de version ("v1", "Premier jet"…) si le fichier vit dans
   * _Versions/<manuscrit> (<étiquette>)/… — sert à préfixer le titre
   * d'onglet, sans quoi une scène ouverte depuis une version archivée
   * affiche exactement le même titre que la scène active du manuscrit
   * (même `titre_binder`, copié tel quel à la duplication). */
  versionLabelForFile(file: TFile): string | null {
    const marker = "/_Versions/";
    const idx = file.path.indexOf(marker);
    if (idx === -1) return null;
    const versionFolderName = file.path.slice(idx + marker.length).split("/")[0];
    const m = versionFolderName.match(/\(([^)]*)\)\s*$/);
    return (m ? m[1] : versionFolderName).trim() || null;
  }
  async createDemoProject(): Promise<void> {
    const opLocale = getLocale();
    return createDemoProject(this.app, this.settings, this, opLocale);
  }

  async generateCanvasBoard(): Promise<void> {
    const opLocale = getLocale();
    const result = await generateCanvasBoard(this.app, this.settings, opLocale);
    if (!result) return;
    const existing = this.app.workspace.getLeavesOfType("canvas").find(
      (leaf) => (leaf.view as unknown as { file?: TFile }).file?.path === result.file.path
    );
    if (existing) {
      void this.app.workspace.revealLeaf(existing);
      return;
    }
    void openFileActivating(this.app, this.app.workspace.getLeaf(true), result.file);
  }

  canUseFolderCarnet(folder: TFolder): boolean {
    const projectRoot = getProjectRoot(this.app, this.settings);
    return !!projectRoot && folder.path.startsWith(`${projectRoot.path}/`);
  }

  /** Résout le contexte canonique Binder↔Recherche (§2 du correctif « Carnet
   * logique unique ») pour ce dossier — jamais dupliqué dans les vues, ce
   * résolveur central reste l'unique source de vérité pour hasFolderCarnet/
   * openFolderCarnet/le titre d'onglet. */
  resolveFolderCarnetContext(folder: TFolder): { manuscript: TFolder; projectRoot: TFolder; meta: ProjectMeta; context: FolderCarnetContext } | null {
    const manuscript = this.getProjectFolder();
    const projectRoot = getProjectRoot(this.app, this.settings);
    if (!manuscript || !projectRoot || !this.canUseFolderCarnet(folder)) return null;
    if (!this.settings.projectMeta[manuscript.path]) this.settings.projectMeta[manuscript.path] = {};
    const meta = this.settings.projectMeta[manuscript.path];
    const context = resolveFolderCarnetContextCore(this.app.vault, projectRoot.path, meta, folder);
    if (!context) return null;
    return { manuscript, projectRoot, meta, context };
  }

  /** §2 du correctif « suppression/recréation » : une registration dont le
   * fichier `.canvas` n'existe plus réellement sur le disque ne doit JAMAIS
   * faire croire qu'un Carnet existe déjà — sinon « Créer le Carnet »
   * resterait bloqué indéfiniment après une suppression manuelle du
   * fichier. La registration elle-même n'est PAS retirée ici (lecture
   * seule) : c'est le handler vault.on("delete") (nettoyage immédiat) ou
   * openFolderCarnet (recréation à la demande) qui s'en chargent. */
  hasFolderCarnet(folder: TFolder): boolean {
    const resolved = this.resolveFolderCarnetContext(folder);
    if (!resolved) return false;
    const registration = resolveExistingFolderCarnetRegistration(resolved.meta, resolved.context.ownerRelative, resolved.context.linkedRelative);
    if (!registration) return false;
    const path = folderCarnetCanvasPath(resolved.manuscript, registration.id);
    return !!path && this.app.vault.getAbstractFileByPath(path) instanceof TFile;
  }

  sheetCarnetContext(sheet: TFile, manuscript = this.getProjectFolder()) {
    if (sheet.extension !== "md" || !manuscript || this.app.vault.getAbstractFileByPath(sheet.path) !== sheet ||
      this.app.vault.getAbstractFileByPath(manuscript.path) !== manuscript) return null;
    const project = getProjectRoot(this.app, { ...this.settings, projectFolder: manuscript.path });
    const scope = project && sheetCarnetScope(project, manuscript, sheet, this.settings.compileFileName);
    return scope ? { manuscript, scope } : null;
  }

  canUseSheetCarnet(sheet: TFile): boolean {
    return this.sheetCarnetContext(sheet) !== null;
  }

  addSheetCarnetMenuItem(menu: Menu, sheet: TFile): void {
    const context = this.sheetCarnetContext(sheet);
    if (!context) return;
    const { manuscript, scope } = context;
    const file = resolveSheetCarnet(this.app.vault, manuscript, this.settings.projectMeta[manuscript.path], scope, sheet);
    menu.addItem((item) => item.setTitle(t(file ? "carnet.folder.open" : "carnet.folder.create"))
      .setIcon("notebook-tabs").onClick(() => { if (this.getProjectFolder() === manuscript) void this.openSheetCarnet(sheet); }));
  }

  openSheetCarnet(sheet: TFile): Promise<void> {
    const context = this.sheetCarnetContext(sheet);
    if (!context) return Promise.resolve();
    let projectOpens = sheetCarnetOpens.get(context.manuscript);
    if (!projectOpens) {
      projectOpens = new WeakMap();
      sheetCarnetOpens.set(context.manuscript, projectOpens);
    }
    const running = projectOpens.get(sheet);
    if (running) return running;
    const operation = this.openSheetCarnetForProject(sheet, context.manuscript, context.scope)
      .catch(() => { new Notice(t("carnet.workspace.unavailable")); })
      .finally(() => { projectOpens.delete(sheet); });
    projectOpens.set(sheet, operation);
    return operation;
  }

  async openSheetCarnetForProject(sheet: TFile, manuscript: TFolder, scope: SheetCarnetScope): Promise<void> {
    let file = resolveSheetCarnet(this.app.vault, manuscript, this.settings.projectMeta[manuscript.path], scope, sheet);
    if (!file) {
      const meta = this.settings.projectMeta[manuscript.path] ??= {};
      file = await createSheetCarnet(this.app, manuscript, meta, sheet, () =>
        this.settings.projectMeta[manuscript.path] === meta ? this.sheetCarnetContext(sheet, manuscript)?.scope ?? null : null, getLocale());
      if (!file) return;
      await this.saveSettings();
    }
    if (this.getProjectFolder() !== manuscript || !this.isSheetCarnetFile(file)) return;
    const existing = this.app.workspace.getLeavesOfType("canvas").find((leaf) => (leaf.view as unknown as { file?: TFile }).file === file);
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      this.app.workspace.setActiveLeaf(existing, { focus: true });
    } else {
      await openFileActivating(this.app, this.app.workspace.getLeaf(true), file);
    }
    this.carnetLifecycle?.refresh();
  }

  isSheetCarnetFile(file: TFile | null | undefined): boolean {
    const manuscript = this.getProjectFolder();
    return !!manuscript && !!sheetCarnetForCanvas(this.app.vault, manuscript, this.settings.projectMeta[manuscript.path], file);
  }

  sheetCarnetTitleContext(file: TFile | null | undefined) {
    if (file?.extension !== "canvas" || !file.path.includes("/Carnets/")) return null;
    for (const [path, meta] of Object.entries(this.settings.projectMeta)) {
      if (!meta?.sheetCarnets?.[file.basename]) continue;
      const manuscript = this.app.vault.getAbstractFileByPath(path);
      if (!(manuscript instanceof TFolder)) continue;
      const entry = sheetCarnetForCanvas(this.app.vault, manuscript, meta, file);
      if (entry) return { manuscript, meta, entry };
    }
    return null;
  }

  currentSheetCarnetFile(): TFile | null {
    const file = this.activeCanvasView()?.file ?? this.carnetLifecycle?.context.current()?.file;
    return file && this.sheetCarnetTitleContext(file) ? file : null;
  }

  isExistingCarnetTarget(file: TFile): boolean {
    const retained = this.carnetLifecycle?.context.current();
    return this.app.vault.getAbstractFileByPath(file.path) === file && this.isFeuilletsCarnetFile(file) &&
      !(retained?.file === file && retained.canvas.readonly);
  }

  resolveCarnetToolSession(file: TFile): Promise<CanvasSession> {
    const retained = this.carnetLifecycle?.context.current();
    return resolveCanvasSession(this.app, file, retained?.file === file ? retained.view : undefined);
  }

  carnetSessionValidator(file: TFile, session: CanvasSession): () => boolean {
    const snapshot = JSON.stringify(session.data), canvas = session.view?.canvas;
    return () => this.isExistingCarnetTarget(file) && (!session.view || (
      session.view.file === file && session.view.canvas === canvas &&
      this.app.workspace.getLeavesOfType("canvas").some((leaf) => leaf.view as unknown === session.view) &&
      JSON.stringify(canvas?.getData?.()) === snapshot
    ));
  }

  isGlobalCarnetFile(file: TFile | null | undefined): boolean {
    const root = this.getProjectFolder();
    return !!file && !!root && file.path === canvasPathFor(this.app, root);
  }

  isFeuilletsCarnetFile(file: TFile | null | undefined): boolean {
    const manuscript = this.getProjectFolder();
    return this.isGlobalCarnetFile(file) || (!!manuscript && (
      !!sheetCarnetForCanvas(this.app.vault, manuscript, this.settings.projectMeta[manuscript.path], file) ||
      isFolderCarnetCanvasFile(manuscript, this.settings.projectMeta[manuscript.path], file)
    ));
  }

  /** Titre d'onglet issu du projet ou du propriétaire enregistré. Le dossier
   * Binder et sa Recherche liée partagent le titre du Carnet canonique. */
  resolveCarnetTitleForFile(file: TFile | null | undefined): string | null {
    if (!file) return null;
    const sheet = this.sheetCarnetTitleContext(file);
    if (sheet) {
      const { manuscript, meta, entry } = sheet;
      const paths = Object.keys(meta.sheetCarnets ?? {}).flatMap((id) => {
        const candidate = getSheetCarnetRegistration(meta.sheetCarnets, id);
        return candidate ? [candidate.path] : [];
      });
      const owner = sheetCarnetOwner(this.app.vault, manuscript.path, entry);
      return t(owner && this.sheetCarnetContext(owner, manuscript) ? "carnet.title.sheet" : "carnet.title.detachedSheet", { name: sheetCarnetLabel(entry.path, paths) });
    }
    if (this.isGlobalCarnetFile(file)) return t("carnet.title.global");
    const manuscript = this.getProjectFolder();
    const projectRoot = getProjectRoot(this.app, this.settings);
    if (!manuscript || !projectRoot) return null;
    const meta = this.settings.projectMeta[manuscript.path];
    if (!isFolderCarnetCanvasFile(manuscript, meta, file)) return null;
    const titleContext = resolveFolderCarnetTitleContext(this.app.vault, manuscript, projectRoot.path, meta, file);
    if (!titleContext) return null;
    const allOwners = listCanonicalFolderCarnetOwners(this.app.vault, projectRoot.path, meta);
    const label = getFolderCarnetDisplayLabel(titleContext.owner, allOwners);
    return t("carnet.title.folder", { name: label });
  }

  /** Notice ponctuelle (§7, CAS C) : deux UUID distincts existent pour une
   * paire Binder↔Recherche — l'UUID Binder reste canonique, celui de
   * Recherche n'est ni fusionné ni supprimé. Affichée UNE fois par session
   * et par propriétaire pour ne jamais spammer un menu ré-ouvert plusieurs
   * fois (le Set en mémoire n'est pas persisté, volontairement). */
  _folderCarnetAliasConflictNoticed?: Set<string>;
  noticeFolderCarnetAliasConflictOnce(ownerRelative: string): void {
    if (!this._folderCarnetAliasConflictNoticed) this._folderCarnetAliasConflictNoticed = new Set();
    if (this._folderCarnetAliasConflictNoticed.has(ownerRelative)) return;
    this._folderCarnetAliasConflictNoticed.add(ownerRelative);
    new Notice(t("carnet.notice.researchAliasKept"));
  }

  async openFolderCarnet(folder: TFolder): Promise<void> {
    const resolved = this.resolveFolderCarnetContext(folder);
    if (!resolved) return;
    const { manuscript, projectRoot, meta, context } = resolved;
    const canon = canonicalizeFolderCarnetRegistration(meta, context.ownerRelative, context.linkedRelative);
    if (canon.changed) await this.saveSettings();
    if (canon.conflict) this.noticeFolderCarnetAliasConflictOnce(context.ownerRelative);
    let file = resolveFolderCarnet(this.app, manuscript, meta, projectRoot.path, context.owner);
    if (!file) {
      /* §3 du correctif « suppression/recréation » : une registration dont
         le Canvas est absent au moment d'une demande EXPLICITE (clic sur
         « Ouvrir/Créer le Carnet ») est périmée — retirée puis recréée
         avec un NOUVEL UUID, jamais l'ancien UUID absent réutilisé. */
      if (getFolderCarnetRegistration(meta, context.ownerRelative) && meta.folderCarnets) {
        delete meta.folderCarnets[context.ownerRelative];
      }
      const opLocale = getLocale();
      const created = await createFolderCarnet(this.app, manuscript, meta, projectRoot.path, context.owner, opLocale);
      if (!created) return;
      file = created.file;
      await this.saveSettings();
    }
    this.carnetLifecycle?.refresh();
    const existing = this.app.workspace.getLeavesOfType("canvas").find((leaf) => (leaf.view as unknown as { file?: TFile }).file?.path === file.path);
    if (existing) { await this.app.workspace.revealLeaf(existing); return; }
    void openFileActivating(this.app, this.app.workspace.getLeaf(true), file);
  }

  /* ---------- Mindmap (Prompt 2/5) ----------
   * Câblage vivant du bloc pur src/carnet/blocks/mindmap/* — jamais d'accès
   * runtime Canvas DEPUIS ce bloc lui-même (model/layout/interactions/
   * mindmap.ts ne connaissent que CanvasData). Ici, comme pour l'Arbre
   * d'idées existant (integrations/advanced-canvas.ts), `view.canvas` et
   * `.getData()/.setData()/.requestSave()/.nodes/.selection` sont l'API
   * NATIVE du Canvas d'Obsidian (présente avec ou sans Advanced Canvas
   * installé, voir le commentaire de tête de ce fichier) — les commandes
   * ci-dessous fonctionnent donc identiquement les deux cas (§10). */

  /** La leaf Canvas actuellement active, si `this.app.workspace.activeLeaf`
   * en est une — jamais une hypothèse sur LAQUELLE (Carnet global, de
   * dossier, ou tout autre .canvas du coffre : les commandes Mindmap
   * agissent sur n'importe quel Canvas actif, comme Tab/Entrée pour l'Arbre
   * d'idées). */
  activeCanvasView(): { file?: TFile | null; canvas?: MindmapRuntimeCanvas } | null {
    const workspace = this.app.workspace as unknown as { activeLeaf?: unknown; getLeavesOfType(type: "canvas"): Array<{ view: { file?: TFile | null; canvas?: MindmapRuntimeCanvas } }> };
    const leaves = workspace.getLeavesOfType("canvas");
    const active = leaves.find((leaf) => leaf === workspace.activeLeaf);
    return active?.view || null;
  }

  /** Le node runtime unique actuellement sélectionné dans `canvas` — même
   * garde que l'Arbre d'idées (Lot 5) : jamais d'action sur une sélection
   * vide/multiple. */
  activeMindmapSelection(canvas: MindmapRuntimeCanvas): { id: string } | null {
    const selection = canvas.selection;
    if (!selection || selection.size !== 1) return null;
    const [only] = selection;
    return only || null;
  }

  /** Compteur et handle de la replanification décrite dans
   * `decorateMindmapCanvasView` — bornés et annulables (voir `onunload`). */
  _mindmapDecorationRetries = 0;
  _mindmapDecorationFrame?: number;
  _groupDecorationRetries = 0;
  _groupDecorationFrame?: number;

  /** Replanifie un passage de décoration à la frame suivante, tant que le
   * runtime Canvas n'a pas fini de matérialiser ses nodes. Borné à
   * MINDMAP_DECORATION_MAX_RETRIES frames (~1 s) : au-delà, on abandonne
   * silencieusement plutôt que de boucler. Un seul frame en vol à la fois. */
  scheduleMindmapDecorationRetry(): void {
    if (this._mindmapDecorationFrame !== undefined) return;
    if (this._mindmapDecorationRetries >= MINDMAP_DECORATION_MAX_RETRIES) return;
    this._mindmapDecorationRetries += 1;
    this._mindmapDecorationFrame = window.requestAnimationFrame(() => {
      this._mindmapDecorationFrame = undefined;
      this.carnetLifecycle?.refresh();
    });
  }

  scheduleGroupDecorationRetry(): void {
    if (this._groupDecorationFrame !== undefined) return;
    if (this._groupDecorationRetries >= MINDMAP_DECORATION_MAX_RETRIES) return;
    this._groupDecorationRetries += 1;
    this._groupDecorationFrame = window.requestAnimationFrame(() => {
      this._groupDecorationFrame = undefined;
      this.carnetLifecycle?.refresh();
    });
  }

  /** Décoration Mindmap (§7/§12, complétée par le correctif « collapse
   * edges ») appliquée à CHAQUE passage du lifecycle Carnet existant —
   * jamais un second observer. Pour chaque groupe Mindmap présent dans ce
   * Canvas, bascule la classe de masquage sur les `nodeEl` ET les éléments
   * DOM réels des edges structurelles réellement masqués par un repli
   * (jamais de suppression de données, jamais de mutation ici — uniquement
   * des classes CSS). `options.forceVisible` (appelé par le `cleanup()` du
   * lifecycle) ignore l'état replié réel et retire toutes les classes. */
  decorateMindmapCanvasView(view: { file?: TFile | null; canvas?: unknown }, options?: { forceVisible?: boolean }): void {
    const canvas = view.canvas as MindmapRuntimeCanvas | undefined;
    if (!canvas?.nodes || !canvas.getData) return;
    let data: CanvasData;
    try {
      data = canvas.getData();
    } catch {
      return;
    }
    /* RESTAURATION À LA RÉOUVERTURE — défaut corrigé ici.
       `layout-change`/`active-leaf-change` se déclenchent au moment où la
       leaf Canvas apparaît, c'est-à-dire AVANT que la vue ait fini de
       matérialiser ses instances runtime (le chargement du fichier est
       asynchrone). À cet instant `canvas.nodes` est encore vide alors que
       `getData()` renvoie déjà les nodes du JSON — on décorait donc zéro
       node, et AUCUN autre événement ne venait ensuite reposer les classes :
       une branche repliée persistée sur disque se rouvrait visuellement
       dépliée. On replanifie donc tant que le runtime n'a pas rattrapé la
       donnée, sur requestAnimationFrame (jamais de MutationObserver, jamais
       de listener global), avec une borne stricte pour ne jamais boucler
       indéfiniment sur un Canvas réellement vide ou cassé. */
    if (!options?.forceVisible && data.nodes.length > 0 && canvas.nodes.size === 0) {
      this.scheduleMindmapDecorationRetry();
      return;
    }
    this._mindmapDecorationRetries = 0;
    const groups = data.nodes.filter((node) => node.type === "group" && node.feuillets_block === "mindmap" && typeof node.feuillets_block_id === "string");
    const hiddenNodes = new Set<string>();
    const hiddenEdges = new Set<string>();
    const collapsedByBlock = new Map<string, string[]>();
    if (!options?.forceVisible) {
      for (const group of groups) {
        const blockId = group.feuillets_block_id as string;
        collapsedByBlock.set(blockId, group.mindmapCollapsed || []);
        const visibility = computeMindmapVisibility(data, blockId, group.mindmapCollapsed);
        for (const id of visibility.hiddenNodeIds) hiddenNodes.add(id);
        for (const id of visibility.hiddenEdgeIds) hiddenEdges.add(id);
      }
    }
    const byId = new Map(data.nodes.map((node) => [node.id, node]));
    for (const [id, runtimeNode] of canvas.nodes) {
      runtimeNode.nodeEl?.classList.toggle(MINDMAP_HIDDEN_CLASS, hiddenNodes.has(id));
      if (!runtimeNode.nodeEl) continue;
      const node = byId.get(id);
      const blockId = node && typeof node.feuillets_block_id === "string" && isMindmapMemberNode(node, node.feuillets_block_id) ? node.feuillets_block_id : null;
      if (!blockId || findMindmapChildren(data, blockId, id).length === 0) {
        removeMindmapCollapseControl(runtimeNode.nodeEl);
        continue;
      }
      const collapsed = (collapsedByBlock.get(blockId) || []).includes(id);
      const nodeEl = runtimeNode.nodeEl;
      ensureMindmapCollapseControl(nodeEl, collapsed, () => {
        // Toujours relire l'état le plus frais du Canvas au clic (jamais la
        // capture `data` figée de ce passage de refresh) : le contrôle peut
        // rester monté entre deux refreshes du lifecycle.
        const fresh = canvas.getData?.();
        if (!fresh) return;
        toggleMindmapNodeCollapsed(fresh, blockId, id);
        canvas.setData?.(fresh);
        canvas.requestSave?.();
        this.carnetLifecycle?.refresh();
      });
    }
    if (canvas.edges) {
      for (const [id, runtimeEdge] of canvas.edges) applyMindmapEdgeVisibility(runtimeEdge, id, hiddenEdges);
    }
  }

  /** Relations reste lisible pour les anciens fichiers, mais sa toolbar et
   * ses commandes ne sont plus actives. */
  removeRelationsCanvasToolbar(view: { canvas?: unknown }): void {
    const canvas = view.canvas as MindmapRuntimeCanvas | undefined;
    if (!canvas?.nodes || !canvas.getData) return;
    let data: CanvasData;
    try { data = canvas.getData(); } catch { return; }
    for (const group of data.nodes.filter((node) => node.type === "group" && node.feuillets_block === "relations")) {
      const nodeEl = canvas.nodes.get(group.id)?.nodeEl;
      if (nodeEl) removeGroupBlockToolbar(nodeEl);
    }
  }

  /* ---------- Plan du Binder (Prompt 3/5) ----------
   * Le Plan est un BROUILLON : rien n'est écrit dans le Binder tant que
   * l'autrice n'appuie pas sur Appliquer, et jamais sans un preflight
   * complet (§9). Le renderer ne touche jamais au vault : tout passe par
   * `BinderBridge` (carnet/bridges/binder.ts). */

  /** Périmètre du Plan pour un Carnet (§2) : le manuscrit entier pour le
   * Carnet global ; le sous-arbre du propriétaire canonique pour un Carnet
   * de dossier, à condition qu'il soit DANS le manuscrit ; `null` sinon
   * (Carnet Recherche autonome, dossier hors manuscrit) — l'action Plan est
   * alors indisponible, jamais silencieusement rabattue sur autre chose. */
  resolvePlanScope(file: TFile | null | undefined): TFolder | null {
    const manuscript = this.getProjectFolder();
    if (!file || !manuscript || this.isSheetCarnetFile(file)) return null;
    if (this.isGlobalCarnetFile(file)) return manuscript;
    const projectRoot = getProjectRoot(this.app, this.settings);
    const meta = this.settings.projectMeta[manuscript.path];
    if (!projectRoot || !meta) return null;
    const context = resolveFolderCarnetTitleContext(this.app.vault, manuscript, projectRoot.path, meta, file);
    const owner = context?.owner;
    if (!owner) return null;
    const inManuscript = owner.path === manuscript.path || owner.path.startsWith(`${manuscript.path}/`);
    return inManuscript ? owner : null;
  }

  /** Lecture du Binder dans l'ordre canonique Feuillets — jamais
   * `folder.children` brut (§4). */
  planBinderReader(): BinderReader {
    return {
      getOrderedChildren: (folder) => this.getOrderedChildren(folder),
      shortTitleFor: (file) => this.shortTitleFor(file),
      shortTitleRawFor: (file) => {
        const value = rawFrontmatterOf(this.app, file).short_title;
        return typeof value === "string" ? value : undefined;
      },
    };
  }

  /** Primitives d'écriture du pont — TOUTES déléguées aux mécanismes déjà
   * existants du plugin (§7) : jamais une réimplémentation. */
  planBinderWriter(): BinderWriter {
    const folderAt = (path: string): TFolder => {
      const node = this.app.vault.getAbstractFileByPath(normalizePath(path));
      if (!(node instanceof TFolder)) throw new Error(`Folder not found: ${path}`);
      return node;
    };
    return {
      createFolder: async (path) => { await this.app.vault.createFolder(normalizePath(path)); },
      createSheet: async (parentPath, fileName, title, position) => {
        const file = await createSheetFile(this.app, this.settings, folderAt(parentPath), fileName, title, position);
        return file.path;
      },
      renameFolder: async (from, to) => {
        const node = this.app.vault.getAbstractFileByPath(normalizePath(from));
        if (!(node instanceof TFolder)) throw new Error(`Folder not found: ${from}`);
        await this.app.fileManager.renameFile(node, normalizePath(to));
      },
      move: async (fromPath, toParentPath) => {
        const node = this.app.vault.getAbstractFileByPath(normalizePath(fromPath));
        if (!node) throw new Error(`Item not found: ${fromPath}`);
        const destination = folderAt(toParentPath);
        await this.app.fileManager.renameFile(node, normalizePath(`${destination.path}/${node.name}`));
      },
      setShortTitle: async (path, title) => {
        const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
        if (!(file instanceof TFile)) throw new Error(`Sheet not found: ${path}`);
        await editFrontmatter(this.app, file, (fm) => { fm.short_title = title; });
      },
      restoreShortTitle: async (path, previousTitle) => {
        const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
        if (!(file instanceof TFile)) throw new Error(`Sheet not found: ${path}`);
        await editFrontmatter(this.app, file, (fm) => {
          if (previousTitle === undefined) delete fm.short_title;
          else fm.short_title = previousTitle;
        });
      },
      writeOrder: async (parentPath, names) => {
        const parent = folderAt(parentPath);
        await this.writeOrder(parent, orderFromSnapshot(this.getOrderedChildren(parent), names));
      },
      /* Réservé au SEUL rollback d'un élément que CE lot vient de créer
         (§10) — jamais une suppression demandée par le Plan (§11). */
      deleteCreated: async (path) => {
        const node = this.app.vault.getAbstractFileByPath(normalizePath(path));
        if (node) await this.app.fileManager.trashFile(node);
      },
    };
  }

  /** Traduit un motif de refus du preflight en message lisible (§9). */
  planIssueMessage(issue: PreflightIssue): string {
    switch (issue.code) {
      case "binder-changed": return t("plan.notice.conflict");
      case "implicit-delete": return t("plan.notice.implicitDelete", { path: issue.path });
      case "collision": return t("plan.notice.collision", { path: issue.path });
      case "invalid-name": return t("plan.notice.invalidName", { title: issue.title });
      case "empty-title": return t("plan.notice.emptyTitle");
      case "missing-item": return t("plan.notice.missingItem", { path: issue.path });
      case "out-of-scope": return t("plan.notice.outOfScope", { path: issue.path });
      case "file-with-children": return t("plan.notice.fileWithChildren", { title: issue.title });
    }
  }

  /** Persiste l'état du Plan sur son node Canvas. */
  writePlanToCanvas(canvas: MindmapRuntimeCanvas, state: PlanState): void {
    const data = canvas.getData?.();
    if (!data) return;
    const node = findPlanNode(data);
    if (!node || node === "conflict") return;
    writePlanState(node, state);
    canvas.setData?.(data);
    canvas.requestSave?.();
  }

  /** Actualiser depuis le Binder (§8). Un Plan SALE n'est jamais écrasé
   * silencieusement : confirmation explicite d'abord. */
  async refreshPlanFromBinder(canvas: MindmapRuntimeCanvas, scope: TFolder, state: PlanState): Promise<void> {
    if (state.dirty) {
      /* `ConfirmModal.onConfirm` ne se déclenche QUE sur confirmation :
         fermer ou annuler ne rappelle rien. Sans le `onClose` ci-dessous,
         un abandon laisserait cette promesse en suspens pour toujours. */
      const confirmed = await new Promise<boolean>((resolve) => {
        let accepted = false;
        const modal = new ConfirmModal(
          this.app,
          t("plan.confirm.discardTitle"),
          t("plan.confirm.discard"),
          t("plan.action.refresh"),
          () => { accepted = true; resolve(true); }
        );
        modal.onClose = () => {
          ConfirmModal.prototype.onClose.call(modal);
          window.setTimeout(() => {
            if (!accepted) resolve(false);
          }, 0);
        };
        modal.open();
      });
      if (!confirmed) return;
    }
    const snapshot = readBinderSnapshot(this.planBinderReader(), scope);
    this.writePlanToCanvas(canvas, {
      rootPath: scope.path,
      items: planFromBinderSnapshot(snapshot, state.items),
      baseFingerprint: binderFingerprint(snapshot),
      dirty: false,
    });
    this.carnetLifecycle?.refresh();
  }

  /** Appliquer au Binder (§9/§10) : preflight COMPLET d'abord ; au moindre
   * refus, aucune écriture. Les rafraîchissements provoqués par nos propres
   * create/rename sont neutralisés le temps du lot (§10). */
  async applyPlanToBinder(canvas: MindmapRuntimeCanvas, scope: TFolder, state: PlanState): Promise<void> {
    const snapshot = readBinderSnapshot(this.planBinderReader(), scope);
    const preflight = buildBinderMutationPlan(state.items, snapshot, state.baseFingerprint);
    if (!preflight.ok) {
      new Notice(this.planIssueMessage(preflight.issues[0]));
      return;
    }
    const mutations = preflight.plan.operations.filter((operation) => operation.op !== "order");
    const reorders = preflight.plan.operations.filter((operation) => operation.op === "order");
    if (mutations.length === 0 && reorders.length === 0) {
      new Notice(t("plan.notice.nothingToApply"));
      return;
    }

    this._planApplyInProgress = true;
    let outcome: ApplyOutcome;
    try {
      outcome = await applyBinderMutationPlan(preflight.plan, this.planBinderWriter());
    } finally {
      this._planApplyInProgress = false;
    }

    if (!outcome.ok) {
      const params = { op: outcome.failedAt.op, error: outcome.error };
      new Notice(t(outcome.rolledBack ? "plan.notice.applyFailed" : "plan.notice.rollbackIncomplete", params));
      return;
    }

    const after = readBinderSnapshot(this.planBinderReader(), scope);
    this.writePlanToCanvas(canvas, reconcilePlanAfterApply(state.items, after, binderFingerprint(after), scope.path));
    new Notice(t("plan.notice.applied", { count: String(preflight.plan.operations.length) }));
    this.renderAllViews(true);
    this.carnetLifecycle?.refresh();
  }

  /** État d'interface volatile du node Plan — jamais écrit dans le Canvas. */
  _planActiveRowId?: string;
  _planEditRowId?: string;

  /** Vrai pendant un Apply : les événements vault create/rename que NOUS
   * provoquons ne doivent pas relancer un rafraîchissement du Plan (§10). */
  _planApplyInProgress = false;

  /** Monte le Plan dans la carte Canvas correspondante — depuis le
   * lifecycle Carnet NATIF (§12), jamais depuis un événement Advanced
   * Canvas. Si le renderer ne peut pas se monter, le TextNode conserve son
   * repli texte, déjà écrit par `writePlanState`. */
  decoratePlanCanvasView(view: { file?: TFile | null; canvas?: unknown }, options?: { forceVisible?: boolean }): void {
    const canvas = view.canvas as MindmapRuntimeCanvas | undefined;
    if (!canvas?.nodes || !canvas.getData) return;
    let data: CanvasData;
    try { data = canvas.getData(); } catch { return; }
    const planNode = findPlanNode(data);
    if (!planNode || planNode === "conflict") return;
    const runtime = canvas.nodes.get(planNode.id);
    /* Monter dans la ZONE DE CONTENU du node, jamais sur `nodeEl` : un
       calque posé sur le node entier recouvre sa bordure et ses poignées,
       rendant la carte impossible à redimensionner, et intercepte le
       pointerdown dont le Canvas a besoin pour la déplacer. */
    const nodeEl = runtime?.nodeEl;
    const contentEl = runtime?.contentEl;
    if (!nodeEl || !contentEl) {
      nodeEl?.removeClass("feuillets-plan-mounted");
      return;
    }

    if (options?.forceVisible || this.isSheetCarnetFile(view.file)) {
      contentEl.querySelector(".feuillets-plan-interactive-layer")?.remove();
      nodeEl.removeClass("feuillets-plan-mounted");
      return;
    }

    const state = readPlanState(planNode);
    const scope = this.resolvePlanScope(view.file);
    /* Le rendu Markdown natif du TextNode est masqué par CSS seulement une
       fois le calque monté. Sans cela Canvas
       affichait le texte de repli ET notre UI par-dessus : deux plans
       superposés, dont l'un interceptait les clics. Le texte reste dans les
       données (repli §12) — il n'est que caché. */
    contentEl.querySelector(".feuillets-plan-interactive-layer")?.remove();
    const layer = contentEl.createDiv({ cls: "feuillets-plan-interactive-layer" });
    const requestedEditRowId = this._planEditRowId;
    const editRowId = requestedEditRowId && flattenPlan(state.items).some((item) => item.id === requestedEditRowId)
      ? requestedEditRowId
      : undefined;
    this._planEditRowId = undefined;
    try {
      renderBinderPlanOutliner({
        host: layer,
      items: state.items,
      dirty: state.dirty,
      editable: !!scope,
      activeRowId: this._planActiveRowId,
      editRowId,
      onUiStateChange: (activeRowId, nextEditRowId) => {
        this._planActiveRowId = activeRowId;
        this._planEditRowId = nextEditRowId;
      },
      onChange: (items: PlanItem[], editRowId?: string) => {
        /* Seule une création explicite passe un editRowId ; les autres
           mutations conservent activeRowId sans rouvrir l'input. */
        if (editRowId) {
          this._planActiveRowId = editRowId;
          this._planEditRowId = editRowId;
        }
        this.writePlanToCanvas(canvas, markPlanDirty(state, items));
        this.carnetLifecycle?.refresh();
      },
      onRefresh: () => { if (scope) void this.refreshPlanFromBinder(canvas, scope, state); },
      onApply: () => { if (scope) void this.applyPlanToBinder(canvas, scope, state); },
      });
      nodeEl.addClass("feuillets-plan-mounted");
    } catch {
      layer.remove();
      nodeEl.removeClass("feuillets-plan-mounted");
      return;
    }
  }

  /** Commande « Créer le Plan du Binder » — refusée hors périmètre (§2). */
  registerPlanCommands(): void {
    this.addCommand({
      id: "plan-create",
      name: t("plan.action.create"),
      checkCallback: (checking) => {
        const view = this.activeCanvasView();
        const canvas = view?.canvas;
        if (!canvas?.getData || !canvas.requestSave || this.sheetCarnetTitleContext(view?.file)) return false;
        if (checking) return true;
        const scope = this.resolvePlanScope(view?.file);
        if (!scope) { new Notice(t("plan.notice.unavailable")); return true; }
        const data = canvas.getData();
        const existing = findPlanNode(data);
        if (existing === "conflict") { new Notice(t("plan.notice.conflictNodes")); return true; }
        const snapshot = readBinderSnapshot(this.planBinderReader(), scope);
        const state: PlanState = {
          rootPath: scope.path,
          items: planFromBinderSnapshot(snapshot, existing ? readPlanState(existing).items : []),
          baseFingerprint: binderFingerprint(snapshot),
          dirty: false,
        };
        if (existing) writePlanState(existing, state);
        else data.nodes.push(createPlanNode(data, crypto.randomUUID().replace(/-/g, "").slice(0, 16), state));
        canvas.setData?.(data);
        canvas.requestSave?.();
        this.carnetLifecycle?.refresh();
        return true;
      },
    });
  }

  /** Actions Mindmap (§5/§7/§8/§11) exposées via la palette de commandes —
   * fonctionnent identiquement avec ou sans Advanced Canvas (§10), agissent
   * TOUJOURS sur le Canvas actif + sa sélection unique, jamais une hypothèse
   * sur quel Carnet est ouvert. */
  carnetMindmapActions = new Map<string, (checking: boolean, target?: { file?: TFile | null; canvas?: MindmapRuntimeCanvas }) => boolean>();

  runCarnetMindmapAction(id: string, checking: boolean, target: { file?: TFile | null; canvas?: unknown }): boolean {
    const retained = this.carnetLifecycle?.context.snapshot();
    if (!retained || retained.target.view !== target || !this.isFeuilletsCarnetFile(retained.target.file) ||
      this.app.vault.getAbstractFileByPath(retained.target.file.path) !== retained.target.file) return false;
    const branch = id === "mindmap-add-child" ? "child" : id === "mindmap-add-sibling" ? "sibling" : id === "mindmap-outdent" ? "outdent" : null;
    if (branch) return runMindmapBranchAction(retained.target.canvas as MindmapRuntimeCanvas, branch, checking);
    return this.carnetMindmapActions.get(id)?.(checking, target as { file?: TFile | null; canvas?: MindmapRuntimeCanvas }) ?? false;
  }

  registerMindmapCommands(): void {
    const register = (command: { id: string; name: string; checkCallback: (checking: boolean, target?: { file?: TFile | null; canvas?: MindmapRuntimeCanvas }) => boolean }): void => {
      this.carnetMindmapActions.set(command.id, command.checkCallback);
      this.addCommand({ ...command, checkCallback: (checking) => command.checkCallback(checking) });
    };
    register({
      id: "mindmap-create",
      name: t("mindmap.action.create"),
      checkCallback: (checking, target) => {
        const view = target ?? this.activeCanvasView();
        if (!view?.canvas?.getData || !view.canvas.requestSave) return false;
        if (checking) return true;
        void (async () => {
          const canvas = view.canvas!;
          const data = canvas.getData!();
          const bottom = data.nodes.reduce((max, node) => Math.max(max, (Number(node.y) || 0) + (Number(node.height) || 0)), 0);
          const centerY = data.nodes.length > 0 ? bottom + 200 : 0;
          const blockId = crypto.randomUUID();
          createMindmapBlock(data, { blockId, centerX: 0, centerY, rootText: t("mindmap.root.initialText") });
          applyMindmapLayout(data, blockId);
          canvas.setData?.(data);
          canvas.requestSave?.();
          this.carnetLifecycle?.refresh();
        })();
        return true;
      },
    });

    register({
      id: "mindmap-reorganize",
      name: t("mindmap.action.reorganize"),
      checkCallback: (checking, target) => {
        const view = target ?? this.activeCanvasView();
        const canvas = view?.canvas;
        if (!canvas?.getData || !canvas.requestSave) return false;
        const selected = this.activeMindmapSelection(canvas);
        if (!selected) return false;
        let data: CanvasData;
        try { data = canvas.getData(); } catch { return false; }
        const node = data.nodes.find((candidate) => candidate.id === selected.id);
        if (!node || typeof node.feuillets_block_id !== "string" || !findMindmapGroup(data, node.feuillets_block_id)) return false;
        if (checking) return true;
        applyMindmapLayout(data, node.feuillets_block_id);
        canvas.setData?.(data);
        canvas.requestSave?.();
        return true;
      },
    });

    register({
      id: "mindmap-toggle-collapse",
      name: t("mindmap.action.toggleCollapse"),
      checkCallback: (checking, target) => {
        const view = target ?? this.activeCanvasView();
        const canvas = view?.canvas;
        if (!canvas?.getData || !canvas.requestSave) return false;
        const selected = this.activeMindmapSelection(canvas);
        if (!selected) return false;
        let data: CanvasData;
        try { data = canvas.getData(); } catch { return false; }
        const node = data.nodes.find((candidate) => candidate.id === selected.id);
        if (!node || typeof node.feuillets_block_id !== "string" || !isMindmapMemberNode(node, node.feuillets_block_id)) return false;
        if (findMindmapChildren(data, node.feuillets_block_id, node.id).length === 0) return false;
        if (checking) return true;
        toggleMindmapNodeCollapsed(data, node.feuillets_block_id, node.id);
        canvas.setData?.(data);
        canvas.requestSave?.();
        this.carnetLifecycle?.refresh();
        return true;
      },
    });

    register({
      id: "mindmap-convert-idea-tree",
      name: t("mindmap.action.convertIdeaTree"),
      checkCallback: (checking, target) => {
        const view = target ?? this.activeCanvasView();
        const canvas = view?.canvas;
        if (!canvas?.getData || !canvas.requestSave) return false;
        const selected = this.activeMindmapSelection(canvas);
        if (!selected) return false;
        let data: CanvasData;
        try { data = canvas.getData(); } catch { return false; }
        if (!isIdeaTreeNode(data, selected.id)) return false;
        if (checking) return true;
        const result = convertIdeaTreeBranchToMindmap(data, selected.id, crypto.randomUUID());
        if (!result.ok) {
          new Notice(t(result.reason === "cycle-detected" ? "mindmap.notice.conversionCycle" : "mindmap.notice.conversionEmpty"));
          return true;
        }
        canvas.setData?.(data);
        canvas.requestSave?.();
        this.carnetLifecycle?.refresh();
        return true;
      },
    });

    register({
      id: "mindmap-toggle-orientation",
      name: t("mindmap.action.toggleOrientation"),
      checkCallback: (checking, target) => {
        const view = target ?? this.activeCanvasView();
        const canvas = view?.canvas;
        if (!canvas?.getData || !canvas.requestSave) return false;
        const selected = this.activeMindmapSelection(canvas);
        if (!selected) return false;
        let data: CanvasData;
        try { data = canvas.getData(); } catch { return false; }
        const node = data.nodes.find((candidate) => candidate.id === selected.id);
        if (!node || typeof node.feuillets_block_id !== "string" || !findMindmapGroup(data, node.feuillets_block_id)) return false;
        if (checking) return true;
        const blockId = node.feuillets_block_id;
        const next = toggleMindmapOrientation(data, blockId);
        if (next) applyMindmapLayout(data, blockId);
        canvas.setData?.(data);
        canvas.requestSave?.();
        this.carnetLifecycle?.refresh();
        return true;
      },
    });
  }

  /** Commande historique « Plan visuel » — réécrite pour produire le
   * NOUVEAU modèle de Plan (items à UUID stables) plutôt que l'ancien
   * (§3/§13) : sans cela, deux points d'entrée auraient écrit deux modèles
   * concurrents dans le même node. Le Plan visé est toujours celui du
   * Carnet GLOBAL, donc le manuscrit entier (§2). */
  async openVisualOutline(): Promise<void> {
    const root = this.getProjectFolder(); if (!root) return;
    const opLocale = getLocale();
    const board = await generateCanvasBoard(this.app, this.settings, opLocale); if (!board) return;
    let session: CanvasSession; try { session = await resolveCanvasSession(this.app, board.file); } catch { return; }
    const data = session.data;
    const existing = findPlanNode(data);
    if (existing === "conflict") { new Notice(t("plan.notice.conflictNodes")); return; }
    const snapshot = readBinderSnapshot(this.planBinderReader(), root);
    const state: PlanState = {
      rootPath: root.path,
      items: planFromBinderSnapshot(snapshot, existing ? readPlanState(existing).items : []),
      baseFingerprint: binderFingerprint(snapshot),
      dirty: false,
    };
    if (existing) writePlanState(existing, state);
    else data.nodes.push(createPlanNode(data, crypto.randomUUID().replace(/-/g, "").slice(0, 16), state));
    await session.persist(data);
    void openFileActivating(this.app, this.app.workspace.getLeaf(true), board.file);
    this.carnetLifecycle?.refresh();
  }

  /** Ajoute explicitement un feuillet au Carnet sans modifier le Binder. */
  async addFileToNotebook(file: TFile, target?: TFile): Promise<void> {
    if (file.extension !== "md") return;
    const root = this.getProjectFolder();
    if (!root || !file.path.startsWith(`${root.path}/`)) return;
    const opLocale = getLocale();
    if (target && !this.isExistingCarnetTarget(target)) return;
    const result = target ? { file: target } : await generateCanvasBoard(this.app, this.settings, opLocale);
    if (!result) return;
    const session = await this.resolveCarnetToolSession(result.file);
    const outcome = await addFileNodeToNotebook(this.app, result.file, file.path, session.view);
    if (outcome === "duplicate") {
      new Notice(t("main.notice.sheetAlreadyInNotebook"));
    }
  }

  /** Lot 7 (« Ajouter la sélection au Carnet ») — équivalent BATCH de
   * `addFileToNotebook` ci-dessus, jamais une boucle d'appels à celle-ci
   * (une seule transaction Canvas, voir `addFileNodesToNotebook`,
   * services/canvas-board.ts). `files` est déjà dans l'ORDRE BINDER
   * CANONIQUE — reçu tel quel, jamais retrié ici (voir l'appelant,
   * views/base-feuillets-view.ts `showFileContextMenu`, qui construit cet
   * ordre via `flattenFiles`, jamais depuis l'ordre d'un `Set` de
   * sélection). N'ouvre jamais le Carnet, ne touche jamais à la sélection
   * Binder ni au fichier actif — `addFileToNotebook` reste intact,
   * non modifiée au-delà de ce commentaire de tête. */
  async addFilesToNotebook(files: TFile[]): Promise<void> {
    if (files.length === 0) return;
    const root = this.getProjectFolder();
    if (!root) return;
    const opLocale = getLocale();
    const result = await generateCanvasBoard(this.app, this.settings, opLocale);
    if (!result) return;
    const session = await resolveCanvasSession(this.app, result.file);
    const outcome = await addFileNodesToNotebook(this.app, result.file, files.map((f) => f.path), session.view);
    if (outcome === "invalid") return;
    const { added, duplicates } = outcome;
    if (added === 0) {
      new Notice(t("main.notice.notebookBatchAllDuplicates"));
    } else if (duplicates === 0) {
      new Notice(added === 1
        ? t("main.notice.notebookBatchAddedOne")
        : t("main.notice.notebookBatchAddedMany", { count: String(added) }));
    } else if (added === 1 && duplicates === 1) {
      new Notice(t("main.notice.notebookBatchMixedOneOne"));
    } else if (added === 1) {
      new Notice(t("main.notice.notebookBatchMixedOneMany", { duplicates: String(duplicates) }));
    } else if (duplicates === 1) {
      new Notice(t("main.notice.notebookBatchMixedManyOne", { added: String(added) }));
    } else {
      new Notice(t("main.notice.notebookBatchMixedManyMany", { added: String(added), duplicates: String(duplicates) }));
    }
  }

  /** « Noter une idée » — facteur commun : la commande Cmd+P ET le menu
   *  contextuel de l'éditeur appellent CETTE même méthode, jamais l'une
   *  dupliquée pour l'autre. */
  openCaptureIdeaModal(target?: TFile): void {
    if (target && !this.isExistingCarnetTarget(target)) return;
    new CaptureIdeaModal(this.app, (text) => void this.captureIdeaToNotebook(text, target)).open();
  }

  /** Lot 6 (« Carnet : noter une idée ») — ajoute un TextNode LIBRE au
   * Carnet sans jamais l'ouvrir, changer de feuille active, ou toucher au
   * zoom/viewport : `generateCanvasBoard` garantit seulement que le fichier
   * .canvas existe (jamais d'ouverture de vue), et `addTextNodeToNotebook`
   * (services/canvas-board.ts) respecte l'état live d'un Carnet déjà ouvert
   * exactement comme `addFileToNotebook` ci-dessus (invariant du Lot 4).
   * Aucune association au feuillet en cours d'écriture — voir tête de
   * fichier `addTextNodeToCanvas`. */
  async captureIdeaToNotebook(rawText: string, target?: TFile): Promise<void> {
    const root = this.getProjectFolder();
    if (!root) return;
    const opLocale = getLocale();
    if (target && !this.isExistingCarnetTarget(target)) return;
    const result = target ? { file: target } : await generateCanvasBoard(this.app, this.settings, opLocale);
    if (!result) return;
    const session = await this.resolveCarnetToolSession(result.file);
    await addTextNodeToNotebook(this.app, result.file, rawText, session.view, this.settings.carnetDefaultStyles?.note);
  }

  /** Ouvre le pont Canvas → manuscrit/recherche (repli universel, sans
   * Advanced Canvas) : lit le Tableau brainstorming.canvas du projet actif,
   * et laisse la modale choisir/ordonner les idées à convertir. N'agit que
   * sur CE tableau précis — jamais un autre .canvas du coffre. */
  async openCanvasBridge(mode: BridgeMode, target?: TFile): Promise<void> {
    if (target ? this.isSheetCarnetFile(target) : this.currentSheetCarnetFile()) return;
    const root = this.getProjectFolder();
    if (!root) {
      new Notice(t("main.notice.projectFolderNotFound"));
      return;
    }
    const path = canvasPathFor(this.app, root);
    if (target && !this.isExistingCarnetTarget(target)) return;
    const file = target ?? this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      new Notice(t("main.notice.canvasBoardMissing"));
      return;
    }
    let session: CanvasSession;
    try {
      session = await this.resolveCarnetToolSession(file);
    } catch {
      new Notice(t("main.notice.canvasUnreadable"));
      return;
    }
    new CanvasBridgeModal(this.app, this.settings, file, session.data, mode, { persist: session.persist, runtimeCanvas: session.runtimeCanvas,
      validate: target ? this.carnetSessionValidator(file, session) : undefined }).open();
  }

  /** Commande palette « Carnet : créer un chapitre… » (section 4) — repli
   * universel, sans dépendance à Advanced Canvas : ouvre la modale sur le
   * Carnet du projet actif, l'auteur choisit un groupe existant ou coche
   * manuellement des éléments admissibles (voir CanvasChapterModal,
   * contexte "command"). */
  async openCanvasChapterModal(target?: TFile): Promise<void> {
    if (target ? this.isSheetCarnetFile(target) : this.currentSheetCarnetFile()) return;
    const root = this.getProjectFolder();
    if (!root) {
      new Notice(t("main.notice.projectFolderNotFound"));
      return;
    }
    const path = canvasPathFor(this.app, root);
    if (target && !this.isExistingCarnetTarget(target)) return;
    const file = target ?? this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      new Notice(t("main.notice.canvasBoardMissing"));
      return;
    }
    let session: CanvasSession;
    try {
      session = await this.resolveCarnetToolSession(file);
    } catch {
      new Notice(t("main.notice.canvasUnreadable"));
      return;
    }
    new CanvasChapterModal(this.app, this.settings, session.data, { source: "command" }, {
      validate: target ? this.carnetSessionValidator(file, session) : undefined,
      persist: session.persist,
      saveSettings: () => this.saveSettings(),
      runtimeCanvas: session.runtimeCanvas,
    }).open();
  }


  toggleSearchReplaceBar() {
    if (!this._searchReplaceBar) {
      this._searchReplaceBar = new SearchReplaceBar(this.app, this);
    }
    this._searchReplaceBar.toggle();
  }

  getGlobalSearchReplace(): GlobalSearchReplace {
    return this.globalSearchReplace ??= new GlobalSearchReplace(this.app, this);
  }

  getSearchReplaceView(): MarkdownView | null {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active) return active;
    const leaf = this._lastMarkdownLeaf;
    return leaf && leaf.view instanceof MarkdownView && this.app.workspace.getLeavesOfType("markdown").includes(leaf) ? leaf.view : null;
  }

  newFolder(parent: TFolder): void { return newFolder(this.app, parent, () => this.renderAllViews(true)); }
  newSheet(folder: TFolder, options?: NewSheetOptions): void {
    return newSheet(this.app, this.settings, folder, {
      ...options,
      onDone: () => {
        options?.onDone?.();
        this.renderAllViews(true);
      },
    });
  }

  newSheetAt(folder: TFolder, insertIndex: number): void {
    new NewSheetModal(this.app, folder.name, async (fileName, chapTitle) => {
      const path = normalizePath(`${folder.path}/${fileName}.md`);
      if (this.app.vault.getAbstractFileByPath(path)) {
        new Notice(t("main.notice.sheetNameExists"));
        return;
      }
      const content = sheetFrontmatter(this.app, this.settings, chapTitle || "", 0, folder);
      const file = await this.app.vault.create(path, content);
      const others = this.getOrderedChildren(folder).filter((c) => c.path !== file.path);
      const at = Math.max(0, Math.min(insertIndex, others.length));
      others.splice(at, 0, file);
      await this.applySiblingOrder(folder, others, false);
      this.renderAllViews(true);
      const leaf = this.getLeafForOpeningFile();
      void openFileActivating(this.app, leaf, file);
      void this.app.workspace.revealLeaf(leaf);
    }).open();
  }

  async activateSidebar() {
    const workspace = this.app.workspace;
    const existing = workspace.getLeavesOfType(VIEW_SIDEBAR);
    
    if (existing.length > 0) {
      void workspace.revealLeaf(existing[0]);
    } else {
      const leftLeaf = workspace.getLeftLeaf(false);
      if (leftLeaf) {
        await leftLeaf.setViewState({ type: VIEW_SIDEBAR, active: true });
        void workspace.revealLeaf(leftLeaf);
      }
    }
    await this.activateProjectPanels();
    if (!this.isPanelHidden("journal")) await this.activateJournal();
  }

  /** Statistiques d'un feuillet de projet — même garde que le clic de la
   *  status bar (appartenance au projet actif, sinon no-op strict). Seul
   *  point d'entrée de FileStatsModal pour la Barre ET la status bar. */
  openFileStats(file: TFile | null): void {
    const root = this.getProjectFolder();
    if (!file || !root || !file.path.startsWith(root.path + "/")) return;
    new FileStatsModal(this.app, this, file).open();
  }

  openingBoardTabs = new Map<BoardModeKey | undefined, Promise<WorkspaceLeaf>>();

  findBoardTab(mode?: BoardModeKey): WorkspaceLeaf | undefined {
    const tabs = this.app.workspace.getLeavesOfType(VIEW_BOARD);
    if (mode === undefined) return tabs[0];
    const requested = (leaf: WorkspaceLeaf): unknown => leaf.getViewState().state?.mode;
    const displayed = (leaf: WorkspaceLeaf): unknown =>
      leaf.view instanceof BoardView ? leaf.view.getDisplayedBoardMode() ?? requested(leaf) : requested(leaf);
    return tabs.find((leaf) => requested(leaf) === mode && displayed(leaf) === mode)
      ?? tabs.find((leaf) => displayed(leaf) === mode);
  }

  createBoardTab(mode?: BoardModeKey): Promise<WorkspaceLeaf> {
    const pending = this.openingBoardTabs.get(mode);
    if (pending) return pending;
    const open = Promise.resolve().then(async () => {
      const leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_BOARD, active: true, ...(mode ? { state: { mode } } : {}) });
      return leaf;
    }).finally(() => this.openingBoardTabs.delete(mode));
    this.openingBoardTabs.set(mode, open);
    return open;
  }

  async activateBoard(mode?: BoardModeKey): Promise<void> {
    const leaf = this.findBoardTab(mode)
      ?? this.app.workspace.getLeavesOfType(VIEW_BOARD).find((tab) => tab.getViewState().state?.mode === mode)
      ?? await this.createBoardTab(mode);
    await this.app.workspace.revealLeaf(leaf);
  }

  /** Le menu du Classeur ouvre un mode en conservant l'onglet de travail au premier plan. */
  async openBoardModeInBackground(mode: BoardModeKey): Promise<void> {
    if (this.findBoardTab(mode) || this.app.workspace.getLeavesOfType(VIEW_BOARD).some((tab) => tab.getViewState().state?.mode === mode)) return;
    const workspace = this.app.workspace;
    const rootSplit = workspace.rootSplit;
    const anchor = workspace.getMostRecentLeaf(rootSplit);
    const leaf = await this.createBoardTab(mode);
    void workspace.revealLeaf(leaf);
    if (anchor && anchor !== leaf && typeof anchor.getRoot === "function" && anchor.getRoot() === rootSplit) {
      void workspace.revealLeaf(anchor);
    }
  }

  getLeafForOpeningFile() {
    const markdownLeaves = this.app.workspace.getLeavesOfType("markdown");
    const unpinned = markdownLeaves.filter(l => {
      const inSidebar = l.getRoot() === this.app.workspace.leftSplit || l.getRoot() === this.app.workspace.rightSplit;
      const pinned = (l as LeafWithPinned).pinned || (l.getViewState && l.getViewState().pinned);
      return !inSidebar && !pinned;
    });
    if (unpinned.length > 0) {
      const recent = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit);
      if (recent && unpinned.includes(recent)) return recent;
      return unpinned[0];
    }
    const emptyLeaves = this.app.workspace.getLeavesOfType("empty");
    const unpinnedEmpty = emptyLeaves.filter(l => {
      const inSidebar = l.getRoot() === this.app.workspace.leftSplit || l.getRoot() === this.app.workspace.rightSplit;
      const pinned = (l as LeafWithPinned).pinned || (l.getViewState && l.getViewState().pinned);
      return !inSidebar && !pinned;
    });
    if (unpinnedEmpty.length > 0) return unpinnedEmpty[0];
    return this.app.workspace.getLeaf(false);
  }

  async createQuickDraft(): Promise<TFile | null> {
    const root = this.getProjectFolder();
    if (!root) {
      new Notice(t("main.notice.projectFolderNotFound"));
      return null;
    }
    try {
      const fallbackLocale = getLocale();
      const projectLocale = detectProjectStructureLocale(this.app, root, fallbackLocale);
      const file = await createQuickDraftFile(this.app, root, projectCreationNames(projectLocale), fallbackLocale);
      const leaf = this.getLeafForOpeningFile();
      await openFileActivatingWithCursor(this.app, leaf, file);
      return file;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(t("main.notice.quickDraftCreateFailed", { message }));
      return null;
    }
  }

  async activateSidebarView(tabId = "project"): Promise<void> {
    if (
      (tabId === "notes" || tabId === "research" || tabId === "journal" ||
        tabId === "project" || tabId === "analyse" || tabId === "relecture" || tabId === "carnets") &&
      this.isPanelHidden(tabId)
    ) {
      new Notice(t("sidebar.notice.tabHidden"));
      return;
    }
    const workspace = this.app.workspace;
    const leaves = workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS);
    let leaf = leaves.length > 0 ? leaves[0] : null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({ type: VIEW_SIDEBAR_FEUILLETS, active: true });
      }
    }
    if (leaf) {
      void workspace.revealLeaf(leaf);
      const view = leaf.view as View & { activeTab?: string; render?: () => Promise<void> };
      if (view && tabId) {
        view.activeTab = tabId;
        if (typeof view.render === "function") {
          await view.render();
        }
      }
    }
  }

  /* ---------- Analyse linguistique (déléguée à un compagnon) ---------- */

  getAnalysisProvider(providerId?: string): TextAnalysisProvider | null {
    return this.analysisRegistry.get(providerId);
  }

  /** Analyse le feuillet actif ; si une sélection existe dans l'éditeur, ne
   *  porte que sur cette sélection (les offsets restent ceux du fichier). */
  async analyzeActiveFile(): Promise<void> {
    return this.runAnalysisCommand(this.currentSelectionRange());
  }

  /** Analyse explicitement la sélection : sans sélection, refuse plutôt que
   *  d'analyser tout le document à l'insu de l'utilisatrice — la commande
   *  « analyser le document courant » est là pour ça. */
  async analyzeSelection(): Promise<void> {
    const selection = this.currentSelectionRange();
    if (!selection) {
      new Notice(t("analysisResults.notice.noSelection"));
      return;
    }
    return this.runAnalysisCommand(selection);
  }

  currentSelectionRange(editorOverride?: FeuilletsEditorSurface): { start: number; end: number } | null {
    const editor = editorOverride ?? this.activeEditorAnywhere();
    if (!editor || !editor.somethingSelected()) return null;
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    return to > from ? { start: from, end: to } : null;
  }

  async runAnalysisCommand(selection: { start: number; end: number } | null): Promise<void> {
    if (!this.getAnalysisProvider()) {
      new Notice(t("analysisResults.notice.noProvider"));
      void this.activateSidebarView("relecture");
      return;
    }
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice(t("analysisResults.notice.openSheet"));
      return;
    }

    this.analysisRunning = true;
    await this.activateSidebarView("relecture");
    try {
      this.analysisRun = await runAnalysis(this.app, this.analysisRegistry, file, {
        selection,
        fileTitle: this.titleFor(file),
      });
      const activeEd = this.activeEditorAnywhere();
      if (activeEd) {
        const cm = (activeEd as unknown as Record<string, unknown>).cm as { dispatch(spec: { effects?: unknown }): void } | undefined;
        if (cm) applyGrammarHighlights(
          cm,
          this.analysisRun ? this.analysisRun.issues : [],
          this,
          file.path,
          this.analysisRun ? this.getAnalysisProvider(this.analysisRun.providerId) ?? undefined : undefined
        );
      }
    } catch (error) {
      this.analysisRun = null;
      const message = error instanceof Error ? error.message : String(error);
      new Notice(
        message === "NO_PROVIDER"
          ? t("analysisResults.notice.noProvider")
          : t("analysisResults.notice.failed", { error: message })
      );
    } finally {
      this.analysisRunning = false;
      this.refreshAnalysisPanel();
    }
  }

  /** Redessine l'onglet Relecture s'il est ouvert et affiché. Appelé après
   *  une analyse et à chaque (dés)enregistrement de fournisseur, pour que
   *  l'installation ou le retrait du compagnon se voie sans rouvrir le
   *  panneau. */
  refreshAnalysisPanel(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS)) {
      const view = leaf.view as View & { activeTab?: string; render?: () => Promise<void> };
      if (view && view.activeTab === "relecture" && typeof view.render === "function") {
        void view.render();
      }
    }
  }

  isRelectureViewActive(): boolean {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS)) {
      const view = leaf.view as View & { activeTab?: string };
      if (view && view.activeTab === "relecture") {
        return true;
      }
    }
    return false;
  }

  async activateNotes() { return this.activateSidebarView("notes"); }
  async activateResearch() { return this.activateSidebarView("research"); }
  /* §12A du dernier lot UX avant 2.5 : "docx" mène désormais à l'onglet
   * "relecture" (voir activeTabFor(), sidebar-feuillets-view.ts) — plus à
   * "project", contrairement à ce que documentait ce commentaire avant une
   * fusion ultérieure qui a reséparé les deux onglets. */
  async activateDocxReview() { return this.activateSidebarView("relecture"); }
  async activateJournal() { return this.activateSidebarView("journal"); }
  async activateProject() { return this.activateSidebarView("project"); }
  /** Ouvre une page précise d'Édition dans le panneau droit unifié.
   * `activateSidebarView("project")` reste l'unique chemin de création/
   * révélation de la sidebar ; ce second temps ne fait que choisir la page
   * interne demandée. Aucun Board ni Preview n'est créé. */
  async activateEditionPage(page: EditionPage): Promise<void> {
    if (this.isPanelHidden("project")) {
      await this.activateSidebarView("project");
      return;
    }
    await this.activateSidebarView("project");
    const leaf = this.app.workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS)[0];
    if (!leaf) return;
    if (leaf.isDeferred) await leaf.loadIfDeferred();
    const view = leaf.view;
    if (isEditionSidebarPageView(view)) await view.openEditionPage(page);
  }

  async ensureJournalEntry(date: Date): Promise<TFile | null> {
    return ensureDayEntry(this.app, this.settings, date);
  }
  async compileJournal() { return compileJournal(this.app, this.settings); }
  activePresetConfig(): PresetConfig { return activePresetConfig(this.settings); }
  async getOutputFolder(fallbackLocale?: Locale) { return getOutputFolder(this.app, this.settings, fallbackLocale ?? getLocale()); }
  async compile() { return compile(this.app, this.settings); }
  async exportFile(format = "docx") {
    const root = this.getProjectFolder();
    const scope = this.getActiveEditorialScope();
    const file = this.app.workspace.getActiveFile?.();
    if (!scope && root && file && manuscriptPathIsProtected(root, file.path)) {
      new Notice(t("editionDocs.submissionDocument"));
      return;
    }
    return runExportWorkflow(this.app, this, scope ?? (root ? createProjectScope(root.path) : null), format);
  }
  projectMetaFor(folder: TFolder): ProjectMeta { return projectMetaFor(this.settings, folder); }

  insertIntoActiveEditor(text: string): void {
    const editor = this.activeEditorAnywhere();
    if (!editor) {
      new Notice(t("main.notice.noMarkdownEditor"));
      return;
    }
    const hasSelection = typeof editor.getSelection === "function" && !!editor.getSelection();
    if (hasSelection) {
      editor.replaceSelection(text);
    } else {
      const cursor = editor.getCursor();
      editor.replaceRange(text, cursor);
      editor.setCursor({ line: cursor.line, ch: cursor.ch + text.length });
    }
    new Notice(t("main.notice.contentInserted"));
  }

  registerSheetDateRefresh(): void {
    let day = localCalendarDate(new Date());
    let timer: number | undefined;
    const refresh = (): void => {
      window.clearTimeout(timer);
      const now = new Date();
      const currentDay = localCalendarDate(now);
      if (currentDay !== day) {
        day = currentDay;
        const meta = this.settings.projectMeta?.[this.settings.projectFolder ?? ""];
        const filters = meta?.sheetFilters;
        if (isRelativeSheetDate(filters?.binder?.active?.date)) this.refreshBinderViews();
        if (isRelativeSheetDate(filters?.board?.active?.date) || isRelativeSheetDate(filters?.arcs?.active?.date)) {
          for (const leaf of this.app.workspace.getLeavesOfType(VIEW_BOARD)) {
            const view = leaf.view as StaleableView;
            if (!this.leafVisible(leaf)) view._stale = true;
            else if (typeof view.render === "function") void view.render();
          }
        }
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SCRIVENINGS)) {
          if (leaf.view instanceof ScriveningsView) leaf.view.refreshRelativeDateFilter();
        }
      }
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime() + 50);
    };
    this.registerDomEvent(window, "focus", refresh);
    this.registerDomEvent(document, "visibilitychange", refresh);
    this.register(() => window.clearTimeout(timer));
    refresh();
  }

  /** Sauvegarde automatique périodique (.zip de tout le projet actif dans
   * _Backups) — filet de sécurité en plus des _Versions manuelles, sans
   * dépendre d'un événement de fermeture d'Obsidian (pas fiable pour de
   * l'I/O asynchrone) : un simple minuteur pendant que le coffre est
   * ouvert, comme la sauvegarde périodique de Scrivener. */
  registerAutoBackup() {
    const runTick = async () => {
      if (!this.settings.backupEnabled) return;
      const root = this.getProjectFolder();
      if (!root) return;
      try {
        const result = await getBackupCoordinator(this).runBackup(root, this.settings, { mode: "auto" });
        if (result.status === "created") {
          this._lastBackupAt = Date.now();
        }
      } catch (e) {
        console.error("Feuillets : sauvegarde automatique", e);
      }
    };
    /* `tick` reste une fonction synchrone (void this.settings) passée par
       référence à setInterval — surtout pas `() => runTick()` ni
       `() => { void runTick(); }` en ligne : la règle obsidianmd/no-sample-code
       de l'ESLint officiel d'Obsidian plante (TypeError) sur
       `window.setInterval(() => f(), …)` — elle déréférence
       `callback.body.callee?.property.type` sans `?.` sur `property`, qui
       est undefined quand l'appel vise un identifiant simple. Ce plantage
       faisait échouer toute la revue « Source code » du tableau de bord. */
    const tick = () => { void runTick(); };
    // Vérifié toutes les minutes ; la vraie cadence des sauvegardes est
    // imposée par backupIntervalMinutes (comparaison de date persistée dans ProjectBackupCoordinator).
    this.registerInterval(window.setInterval(tick, 60 * 1000));
  }

  async backupProjectNow() {
    const root = this.getProjectFolder();
    if (!root) {
      new Notice(t("analysis.dashboard.noActiveProject"));
      return;
    }
    new Notice(t("main.notice.backupInProgress"));
    try {
      const result = await getBackupCoordinator(this).runBackup(root, this.settings, { mode: "manual" });
      if (result.status === "created") {
        this._lastBackupAt = Date.now();
        new Notice(t("main.notice.backupCreated", { path: result.path }), 8000);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      new Notice(t("main.notice.backupFailed", { error: message.slice(0, 200) }));
    }
  }

  getActiveBackupFolderPath(): string | null {
    return getBackupsRoot(this.app, this.getProjectFolder())?.path ?? null;
  }

  openBackupRestoreModal(initialFile: TFile | null = null): void {
    new BackupRestoreModal(this.app, this, initialFile).open();
  }

  async restoreProjectFromBackupFile(file: TFile, destinationRootPath: string): Promise<BackupRestoreResult | null> {
    try {
      const data = await this.app.vault.readBinary(file);
      const usesDefaultSave = this.saveSettings === FeuilletsPlugin.prototype.saveSettings;
      const result = await restoreProjectFromBackup(this.app, this.settings, data, destinationRootPath, {
        persistSettings: async () => (
          usesDefaultSave
            ? getSettingsPersistence(this).saveSettingsWithStatus()
            : (await this.saveSettings(), { status: "saved" } as const)
        ),
      });
      await this.switchProject(result.manuscriptRootPath);
      if (result.warnings.length > 0) {
        new Notice(
          t("backup.restore.successPartial", {
            path: result.projectRootPath,
            details: result.warnings.join(" • "),
          }),
          12000,
        );
      } else {
        new Notice(t("backup.restore.success", { path: result.projectRootPath }), 8000);
      }
      return result;
    } catch (error) {
      if (error instanceof BackupRestoreError) {
        if (error.code === "archive-too-large") {
          new Notice(t("backup.restore.archiveTooLarge"), 10000);
        } else if (error.code === "destination-exists") {
          new Notice(t("backup.restore.destinationExists"), 8000);
        } else {
          new Notice(t("backup.restore.failed", { message: error.message.slice(0, 220) }), 10000);
        }
      } else {
        const message = error instanceof Error ? error.message : String(error);
        new Notice(t("backup.restore.failed", { message: message.slice(0, 220) }), 10000);
      }
      return null;
    }
  }

  async restoreOutlineColumnOrder(file: TFile, project: TFolder): Promise<void> {
    try {
      const order = await readBackupOutlineColumnOrder(await this.app.vault.readBinary(file));
      if (!order) {
        new Notice(t("board.outline.noBackupColumns"));
        return;
      }
      new ConfirmModal(this.app, t("board.outline.restoreColumnsCommand"),
        t("board.outline.restoreColumnsMessage", { project: this.projectDisplayName(project.path) }),
        t("board.outline.restoreColumns"), async () => {
          if (this.app.vault.getAbstractFileByPath(project.path) !== project) return;
          const meta = this.settings.projectMeta[project.path] ??= {};
          applyBackupOutlineColumnOrder(this.app, project, meta, order);
          await this.saveSettings();
          this.renderAllViews(true);
          new Notice(t("board.outline.columnsRestored"));
        }).open();
    } catch {
      new Notice(t("board.outline.backupColumnsUnreadable"));
    }
  }

  async restoreSheetCarnetsFromBackup(file: TFile, project: TFolder): Promise<void> {
    try {
      const data = await this.app.vault.readBinary(file);
      const meta = this.settings.projectMeta[project.path];
      const before = JSON.stringify(meta?.sheetCarnets ?? {});
      const registry = await restoreBackupSheetCarnets(this.app, project, meta, data);
      if (this.getProjectFolder() !== project || JSON.stringify(this.settings.projectMeta[project.path]?.sheetCarnets ?? {}) !== before) return;
      if (!registry || JSON.stringify(registry) === JSON.stringify(meta?.sheetCarnets ?? {})) {
        new Notice(t("carnet.backup.noAssociations"));
        return;
      }
      const projectMeta = this.settings.projectMeta[project.path] ??= {};
      projectMeta.sheetCarnets = registry;
      await this.saveSettings();
      this.carnetLifecycle?.refresh();
      this.renderAllViews(true);
      new Notice(t("carnet.backup.restored"));
    } catch {
      new Notice(t("carnet.backup.unreadable"));
    }
  }

  async restoreSheetFilters(file: TFile, project: TFolder): Promise<void> {
    try {
      const backup = await readBackupFilterPreferences(await this.app.vault.readBinary(file));
      if (!backup) {
        new Notice(t("sheetFilters.noBackupFilters"));
        return;
      }
      new ConfirmModal(this.app, t("sheetFilters.restoreCommand"),
        t("sheetFilters.restoreMessage", { project: this.projectDisplayName(project.path) }),
        t("sheetFilters.restore"), async () => {
          if (this.app.vault.getAbstractFileByPath(project.path) !== project) return;
          const meta = this.settings.projectMeta[project.path] ??= {};
          meta.sheetFilters = { ...meta.sheetFilters, ...backup.filters };
          if (backup.continu) applyBackupContinuPreferences(this.app, project, meta, backup.continu);
          await this.saveSettings();
          this.renderAllViews(true);
          for (const leaf of this.app.workspace.getLeavesOfType(VIEW_SCRIVENINGS)) {
            if (leaf.view instanceof ScriveningsView && leaf.view.compileScope?.projectRoot === project.path) {
              leaf.view.scheduleMetadataRefresh();
            }
          }
          new Notice(t("sheetFilters.restored"));
        }).open();
    } catch {
      new Notice(t("sheetFilters.backupUnreadable"));
    }
  }

  registerSwipeGestures() {
    /* Lus à CHAQUE geste, jamais capturés une fois pour toutes : cette
       méthode est appelée depuis onload(), bien avant que la mise en page
       d'Obsidian soit restaurée (onLayoutReady arrive beaucoup plus tard)
       — leftSplit/rightSplit valaient encore undefined à ce moment-là, et
       une capture figée dans des `const` les gardait undefined pour
       toujours, rendant tout le geste silencieusement inopérant. */
    const getLeftSplit = () => this.app.workspace.leftSplit;
    const getRightSplit = () => this.app.workspace.rightSplit;
    const isFichesView = () => !!this.settings.binderTreeCollapsed;

    const toggleFichesViewLight = (collapsed: boolean): boolean => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_SIDEBAR)[0];
      const view = leaf && (leaf.view as View & { toggleTreeCollapsedClasses?: (collapsed: boolean) => void });
      if (view && typeof view.toggleTreeCollapsedClasses === "function") {
        view.toggleTreeCollapsedClasses(collapsed);
        return true;
      }
      return false;
    };

    const showFichesView = () => {
      this.settings.binderTreeCollapsed = true;
      void this.saveSettings();
      if (!toggleFichesViewLight(true)) this.renderAllViews(true);
    };

    const showDossiersView = () => {
      this.settings.binderTreeCollapsed = false;
      void this.saveSettings();
      if (!toggleFichesViewLight(false)) this.renderAllViews(true);
    };

    /* Volet GAUCHE (Binder) : 3 états cycliques (replié → fiches seules →
       dossiers+fiches). `reveal` : true = déployer davantage, false =
       replier davantage — c'est l'appelant (tactile ou trackpad) qui
       traduit un sens de balayage en reveal/replier, jamais l'inverse ici. */
    const executeLeftPanel = (reveal: boolean) => {
      const leftSplit = getLeftSplit();
      const rightSplit = getRightSplit();
      if (!this.settings.swipeGesturesEnabled) return;
      if (!leftSplit || !rightSplit) return;
      try {
        if (reveal) {
          if (leftSplit.collapsed) {
            leftSplit.expand();
            showFichesView();
          } else if (isFichesView()) {
            showDossiersView();
          }
        } else if (!leftSplit.collapsed) {
          if (!isFichesView()) showFichesView();
          else leftSplit.collapse();
        }
      } catch { /* geste tactile sur un split absent ou deja replie : sans effet, sans consequence */ }
    };

    /* Volet DROIT (panneau Feuillets — Inspecteur, ou tout autre panneau
       qui y est ancré) : simple bascule replié/déplié, pas de cycle à 3
       états comme à gauche — rien d'équivalent au mode "fiches seules". */
    const executeRightPanel = (reveal: boolean) => {
      const rightSplit = getRightSplit();
      if (!this.settings.swipeGesturesEnabled || !rightSplit) return;
      try {
        if (reveal) {
          if (rightSplit.collapsed) rightSplit.expand();
        } else if (!rightSplit.collapsed) {
          rightSplit.collapse();
        }
      } catch { /* idem pour le panneau droit */ }
    };

    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target!.closest(".cm-editor")) return;
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      touchStartTime = Date.now();
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!this.settings.swipeGesturesEnabled || touchStartTime === 0 || e.changedTouches.length !== 1) return;
      const touch = e.changedTouches[0];
      const deltaX = touch.clientX - touchStartX;
      const deltaY = touch.clientY - touchStartY;
      const duration = Date.now() - touchStartTime;
      touchStartTime = 0;
      if (Math.abs(deltaX) > 80 && Math.abs(deltaY) < 50 && duration < 300) {
        if (touchStartX < window.innerWidth * 0.37) {
          // Près du bord gauche : geste sur le volet gauche.
          executeLeftPanel(deltaX > 0);
        } else if (touchStartX > window.innerWidth * 0.63) {
          // Près du bord droit : geste sur le volet droit, sens inversé
          // (on "tire" le panneau depuis le bord droit vers l'intérieur).
          executeRightPanel(deltaX < 0);
        }
      }
    };

    this.registerDomEvent(window, "touchstart", onTouchStart, { passive: true });
    this.registerDomEvent(window, "touchend", onTouchEnd, { passive: true });

    /* Balayage 2 doigts au trackpad (macOS/Windows precision trackpad) : ne
       déclenche AUCUN événement tactile (touchstart/touchend ci-dessus,
       écrans tactiles uniquement) — un trackpad envoie des événements
       "wheel" avec deltaX/deltaY, jamais des Touch. Le réglage annonçait
       "trackpad / tactile" mais seul le tactile était câblé ; ceci comble
       le trou. On regroupe les événements "wheel" rapprochés en une seule
       "rafale" (comme un seul balayage tactile) pour ne déclencher qu'une
       fois par geste, même si le trackpad envoie des dizaines d'événements
       pendant une seule glissade des doigts. */
    let wheelAccumX = 0;
    let wheelAccumY = 0;
    let wheelLastTime = 0;
    let wheelTriggered = false;
    let wheelStartClientX = 0;

    const onWheel = (e: WheelEvent) => {
      if (!this.settings.swipeGesturesEnabled) return;
      if (e.ctrlKey) return; // pincer-zoomer envoie aussi des événements wheel
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target!.closest(".cm-editor")) return;

      const now = Date.now();
      if (now - wheelLastTime > 200) {
        // Doigts reposés puis relevés depuis > 200ms : nouvelle rafale.
        wheelAccumX = 0;
        wheelAccumY = 0;
        wheelTriggered = false;
        wheelStartClientX = e.clientX;
      }
      wheelLastTime = now;
      wheelAccumX += e.deltaX;
      wheelAccumY += e.deltaY;

      if (wheelTriggered) return;
      /* Pas de zone morte comme au tactile (le curseur traîne souvent côté
         éditeur pendant qu'on écrit) — mais avec DEUX volets possibles, il
         faut malgré tout décider LEQUEL cibler : la moitié de fenêtre où le
         geste démarre tranche, sur toute la largeur, sans zone ignorée. */
      const targetsLeft = wheelStartClientX < window.innerWidth / 2;
      if (targetsLeft ? !getLeftSplit() : !getRightSplit()) return;
      // Dominante horizontale franche, sinon un simple défilement vertical
      // (deltaY) déclencherait le geste par erreur. Seuil abaissé (40, au
      // lieu de 70) : le geste se déclenche avec moins de distance.
      if (Math.abs(wheelAccumX) < 40 || Math.abs(wheelAccumX) < Math.abs(wheelAccumY) * 1.2) return;

      wheelTriggered = true;
      /* Sens du signe deltaX volontairement inversé par rapport à
         l'intuition : confirmé par test (retour utilisateur) que le sens
         "naturel" attendu était inversé sur ce trackpad. */
      if (targetsLeft) executeLeftPanel(wheelAccumX < 0);
      else executeRightPanel(wheelAccumX > 0);
    };

    /* capture:true — indispensable avec des plugins comme Notebook
       Navigator : React attache son propre gestionnaire délégué pour
       "wheel"/"touchstart"/"touchmove" en PHASE DE CAPTURE sur son
       conteneur racine (confirmé dans son bundle : addEventListener(type,
       handler, {capture:true, passive}) pour ces trois types précisément).
       Un écouteur posé en phase de bulles sur `window`, comme avant, arrive
       après coup et peut ne jamais recevoir l'événement si ce gestionnaire
       react stoppe la propagation en chemin. En capture sur `window`, on
       est les tout premiers servis, quoi que fasse un plugin plus bas dans
       l'arbre ensuite. */
    this.registerDomEvent(window, "wheel", onWheel, { passive: true, capture: true });
  }

  // --- GESTION DYNAMIQUE DES PANNEAUX SECONDAIRES ---

  isFeuilletsSidebarActive() {
    const workspace = this.app.workspace;
    const inspectorLeaves = workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS);
    if (inspectorLeaves.some((leaf) =>
      leaf.getRoot() === workspace.rightSplit && this.leafVisible(leaf)
    )) {
      return true;
    }

    if (workspace.leftSplit.collapsed) return false;
    
    const leaves = workspace.getLeavesOfType(VIEW_SIDEBAR);
    if (leaves.length === 0) return false;

    return leaves.some(leaf => {
      return leaf.getRoot() === workspace.leftSplit && this.leafVisible(leaf);
    });
  }

  async syncProjectPanelsVisibility() {
    if (this._isSyncingPanels) return;
    
    const isActive = this.isFeuilletsSidebarActive();

    if (this._lastFeuilletsActive === isActive) return;
    this._isSyncingPanels = true;
    this._lastFeuilletsActive = isActive;

    try {
      if (isActive) {
        await this.activateProjectPanels();
      } else {
        this.deactivateProjectPanels();
      }
    } finally {
      this._isSyncingPanels = false;
    }
  }

  async activateProjectPanels() {
    const workspace = this.app.workspace;
    const oldRightViews = [VIEW_RESEARCH, VIEW_NOTES, VIEW_PROPERTIES, VIEW_JOURNAL, VIEW_PROJECT, VIEW_DOCX_REVIEW];
    for (const viewType of oldRightViews) {
      workspace.getLeavesOfType(viewType).forEach((leaf) => leaf.detach());
    }

    if (workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS).length === 0) {
      const rightLeaf = workspace.getRightLeaf(false);
      if (rightLeaf) {
        await rightLeaf.setViewState({ type: VIEW_SIDEBAR_FEUILLETS, active: false });
      }
    }
  }

  deactivateProjectPanels() {
    const workspace = this.app.workspace;
    workspace.getLeavesOfType(VIEW_SIDEBAR_FEUILLETS).forEach((leaf) => leaf.detach());
    const oldRightViews = [VIEW_RESEARCH, VIEW_NOTES, VIEW_PROPERTIES, VIEW_JOURNAL, VIEW_PROJECT, VIEW_DOCX_REVIEW];
    for (const viewType of oldRightViews) {
      workspace.getLeavesOfType(viewType).forEach((leaf) => leaf.detach());
    }
  }
}

export default FeuilletsPlugin;
