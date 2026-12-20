import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { ItemView, MarkdownView, Menu, Notice, Platform, TFile, TFolder, normalizePath, setIcon, type App, type MenuItem, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { VIEW_SCRIVENINGS } from "../constants.js";
import {
  createCitekeyTriggerExtension,
  type CitekeyEditorView,
  type CitekeyTriggerRange,
  type CitekeyTriggerType,
} from "../utils/cm-citekey-trigger.js";
import { compileScopesEqual, createSelectionScope, createFileScope, createProjectScope, type CompileScope } from "../services/compile-scope.js";
import {
  applyCompositeChanges,
  compositeOffsetToLocation,
  loadScriveningsDocument,
  locationToCompositeOffset,
  resolveScriveningsWrite,
  segmentAt,
  type ScriveningsChange,
  type ScriveningsDocument,
  type ScriveningsEditResult,
  type ScriveningsSegment,
} from "../services/scrivenings-document.js";
import { MarkdownWriteError, writeMarkdown } from "../services/markdown-write.js";
import { fmOf, shortTitleFor, splitFrontmatter } from "../services/frontmatter.js";
import { getProjectFolder, roleOfFile } from "../services/folder-structure.js";
import { ensureDraftsFolder, nextAvailableDraftPath } from "../services/project-drafts.js";
import { buildScriveningsRangeClipboardText } from "../services/scrivenings-clipboard-source.js";
import { createScriveningsCopyExtension, createScriveningsEnterTypographyExtension, createScriveningsExtensions, scriveningsBoundariesField, scriveningsChangeListener, setScriveningsDecorations } from "../utils/cm-scrivenings.js";
import { scriveningsParagraphEndLookup, type ScriveningsImageResolver } from "../utils/cm-scrivenings-markdown.js";
import type { RewriteHistoryController } from "../services/rewrite-history-controller.js";
import type { FormattingMarksController } from "../utils/cm-formatting-marks.js";
import { createLiveTypographyExtension, typographySegmentContext } from "../utils/cm-live-typography.js";
import { createScriveningsCitationExtension } from "../utils/cm-scrivenings-citations.js";
import type { CslCitationHost } from "../services/csl-citation-host.js";
import {
  getScriveningsScrollAnchor,
  scrollScriveningsToAnchor,
  scriveningsViewportTop,
  scriveningsSegmentProgress,
  type ScriveningsBlockInfo,
  type ScriveningsScrollAnchor,
} from "../utils/cm-scrivenings-scroll.js";
import {
  computeScriveningsWordCounts,
  countScriveningsSelectionWords,
  scriveningsStatsFromCounts,
  updateScriveningsWordCounts,
  type ScriveningsStats,
  type ScriveningsWordCounts,
} from "../utils/scrivenings-stats.js";
import {
  annotationHighlightField,
  annotationDoubleClickExtension,
  applyAnnotationHighlights,
  type AnnotationHighlightInput,
  type AnnotationDecorationTarget,
  type AnchorRect,
} from "../utils/cm-annotation-highlighter.js";
import { loadAnnotations, annotationsForFile, resolveAnnotation, toManuscriptRelativePath } from "../services/annotations.js";
import { getLocale, t } from "../i18n/index.js";
import type { TextAnalysisProvider } from "../api/text-analysis.js";
import { ScriveningsGrammarChecker } from "../utils/cm-scrivenings-grammar.js";
import { ScriveningsSegmentEditorAdapter, offsetToLineCol } from "../utils/scrivenings-editor-adapter.js";
import { createCrossReferenceExtension, notifyCrossReferenceEditors, CROSS_REFERENCE_DEBOUNCE_MS } from "../utils/cm-cross-references.js";
import {
  formatContinuFilterSummary,
  hasActiveContinuFilter,
  readContinuPreferences,
  resolveContinuDisplayFiles,
  restoreContinuScope,
  type ContinuPreferences,
  writeContinuFilter,
  writeContinuOrder,
  writeContinuSavedFilters,
  type ResolvedContinuDisplay,
} from "../services/scrivenings-view-state.js";
import {
  addDateFilterMenu,
  addFilterCategory,
  addFilterValues,
  addSheetFilterActions,
  addSheetFilterMenu,
  filterValues,
  progressFilterValues,
} from "../ui/sheet-filter-menu.js";
import { normalizeSheetFilters, projectSheetFilterState, projectSheetStatusValue, sameSheetFilters } from "../services/sheet-filters.js";
import {
  canonicalStatusValue,
  displayStatusValue,
  labelFilterOptions,
  statusFilterOptions,
} from "../services/project-taxonomy.js";
import { workspaceLabels, workspaceStatuses } from "../services/folder-workspaces.js";
import { toValue } from "../utils/scene-fields.js";
import { povOf } from "../utils/arc-fields.js";
import { TextPromptModal } from "../ui/basic-modals.js";
import { isRelativeSheetDate } from "../services/sheet-date-filter.js";

/**
 * ScriveningsView — LOT 1 (cœur technique uniquement).
 *
 * Un seul `EditorView` CodeMirror pour tout un scope de compilation (voir
 * `CompileScope`, services/compile-scope.ts) : chaque vrai fichier Markdown
 * reste l'unique source de vérité, jamais un fichier composite sur disque.
 * Le texte affiché est construit par services/scrivenings-document.ts
 * (corps seuls, jamais le frontmatter) ; les frontières entre fichiers sont
 * des décorations CodeMirror non éditables (utils/cm-scrivenings.ts).
 *
 * La logique de sauvegarde différée par fichier (`ScriveningsSession`,
 * ci-dessous) est délibérément SÉPARÉE de la classe `ItemView`/CodeMirror :
 * aucune dépendance à un `EditorView` réel, donc testable directement (voir
 * test/scrivenings-session.test.js) sans le CodeMirror que seul Obsidian
 * fournit réellement à l'exécution.
 *
 * HORS PÉRIMÈTRE de ce lot, volontairement : intégration Binder, synchro
 * Preview, annotations, relecture, comparaison, recherche composite.
 */

/** Délai de sauvegarde différée après la dernière frappe dans un segment. */
const SAVE_DEBOUNCE_MS = 800;

/**
 * Cible de restauration de la position de lecture après une recomposition
 * (§5 du lot 2B.2) — fonction PURE, testable sans CodeMirror ni Vault :
 *
 * - aucune ancre précédente (aucun scope chargé avant) → `null` ;
 * - le feuillet précédemment visible existe toujours dans la nouvelle
 *   composition → RESTE dessus, à EXACTEMENT la même progression (couvre
 *   aussi bien un retrait d'un AUTRE feuillet qu'un ajout, où que ce soit
 *   dans l'ordre, y compris avant la position courante) ;
 * - retiré → cherche dans l'ANCIEN ordre, à partir de sa position, le
 *   prochain feuillet encore présent dans la nouvelle composition, sinon le
 *   précédent, sinon aucune cible (`null`) — restaurée avec `progress = 0`
 *   dans les deux premiers cas : ce n'est plus le même texte, y répéter
 *   l'ancienne progression n'aurait aucun sens.
 */
export function nextScrollAnchorAfterRecomposition(
  previousAnchor: ScriveningsScrollAnchor | null,
  previousOrder: readonly string[],
  newMemberPaths: readonly string[]
): ScriveningsScrollAnchor | null {
  if (!previousAnchor) return null;
  if (newMemberPaths.includes(previousAnchor.path)) return previousAnchor;

  const idx = previousOrder.indexOf(previousAnchor.path);
  if (idx === -1) return null;

  for (let i = idx + 1; i < previousOrder.length; i++) {
    if (newMemberPaths.includes(previousOrder[i])) return { path: previousOrder[i], progress: 0 };
  }
  for (let i = idx - 1; i >= 0; i--) {
    if (newMemberPaths.includes(previousOrder[i])) return { path: previousOrder[i], progress: 0 };
  }
  return null;
}

export type ScriveningsViewPlugin = {
  rewriteHistory?: RewriteHistoryController;
  formattingMarks?: FormattingMarksController;
  app: App;
  settings: FeuilletsSettings;
  getAnalysisProvider(providerId?: string): TextAnalysisProvider | null;
  titleFor(file: TFile): string;
  analyzeActiveFile(): Promise<void>;
  activeEditorAnywhere(): import("obsidian").Editor | null;
  cslCitationHost?: CslCitationHost | null;
  /** Rafraîchit la status bar de l'écriture (main.ts) — appelé après une
   * modification du document Continu ou une recomposition du groupe (§8 du
   * lot 2B.2). Optionnel : les tests peuvent passer un plugin minimal sans
   * cette méthode, `openScope`/`handleEditorChanges` l'appellent alors
   * simplement en no-op via l'accès optionnel ci-dessous. */
  updateStatusBar?: () => void | Promise<void>;
  /** Réapplique les classes body qui pilotent la typographie live
   * (justification, interligne, largeur de texte…) — main.ts#applyLiveTypoClasses.
   * Optionnel, même patron que `updateStatusBar` ci-dessus : appelé par
   * `ScriveningsView.refreshHostTypography()` (voir plus bas), jamais depuis
   * ce module directement. Aucune règle CSS ni valeur typographique ici,
   * seulement le point d'injection. */
  applyLiveTypoClasses?: () => void;
  /** Idem pour la classe `feuillets-indent` — main.ts#applyIndentClass. */
  applyIndentClass?: () => void;
  /** LOT 3 — pont Continu → Preview (main.ts#syncExistingPreviewScope) :
   * transmet un scope déjà résolu par Continu au SEUL Preview déjà ouvert
   * sur ce même projet, sans jamais en créer, activer ni déplacer un —
   * Continu ne doit JAMAIS ouvrir Preview automatiquement. Optionnel, même
   * patron que les hooks ci-dessus : les tests peuvent passer un plugin
   * minimal sans lui. */
  syncExistingPreviewScope?: (scope: CompileScope, anchor?: ScriveningsScrollAnchor | null) => Promise<void>;
  /** LOT 3 — pont Continu → Preview (main.ts#notifyContinuDocumentChanged) :
   * signale une frappe ACCEPTÉE (jamais rejetée par le boundary guard) à un
   * Preview déjà chargé du même projet, pour son rafraîchissement différé
   * (~850 ms, voir PreviewView.onContinuDocumentChanged). Ne sauvegarde
   * rien, ne compile rien ici. */
  notifyContinuDocumentChanged?: (paths: readonly string[]) => void;
  notifyReferenceContextChanged?(): void;
  notifyContinuSelectionChanged?(source: ScriveningsView): void;
  updateSelectionStatusBar?(): void;
  /** LOT 1.4 — menu contextuel Continu (main.ts#showScriveningsContextMenu) :
   * construit et affiche le `Menu` Obsidian propre à Continu (Couper/Copier/
   * Coller, Note de bas de page, Annotation, Noter une idée, Réorganiser le
   * texte) à la place du menu natif Electron/macOS. Optionnel, même patron
   * que les hooks ci-dessus : sans lui, le listener `contextmenu` de
   * ScriveningsView ne fait rien (voir installContextMenuListener). */
  showScriveningsContextMenu?: (view: ScriveningsView, event: MouseEvent) => void;
  /** LOT 1.4 — double-clic sur une annotation DANS Continu (main.ts#openScriveningsAnnotation) :
   * ouvre le MÊME AnnotationPopover que dans un MarkdownView (openAnnotationEditor),
   * jamais un second popover. Optionnel, même patron que les hooks ci-dessus. */
  openScriveningsAnnotation?: (
    view: ScriveningsView,
    id: string,
    anchor: AnchorRect | AnnotationDecorationTarget
  ) => void;
  /** Workspace and citekey insertion delegation for the active continuous editor. */
  getWorkspaceFolder?: () => TFolder | null;
  openCitekeyPicker?: (
    view: CitekeyEditorView,
    range: CitekeyTriggerRange,
    file: TFile,
    workspaceFolder: TFolder | null,
    triggerType?: CitekeyTriggerType,
  ) => Promise<void>;
  readCrossReferenceContent?: (file: TFile) => Promise<string>;
  saveSettings?: () => Promise<void>;
  fmOf?: (file: TFile) => SceneFrontmatter;
  labelsOf?: (file: TFile) => string[];
  tagsOf?: (file: TFile) => string[];
};

/** LOT 1.4 (§7) : contexte résolu d'un clic droit dans Continu — le segment
 * concerné et les trois systèmes de coordonnées équivalents (composite,
 * body local, fichier réel frontmatter compris). Jamais un second calcul de
 * segment ailleurs : `ScriveningsView.resolveEditorContext` est l'unique
 * point de résolution. */
export interface ScriveningsEditorContext {
  file: TFile;
  segment: ScriveningsSegment;
  compositeOffset: number;
  bodyOffset: number;
  fileOffset: number;
}

export interface ScriveningsSessionDeps {
  app: App;
  debounceMs?: number;
  observeRewrite?: (file: TFile, before: string, after: string) => void;
  /** Points d'injection pour les tests — par défaut `window.set/clearTimeout`. */
  scheduleTimeout?: (cb: () => void, ms: number) => number;
  cancelTimeout?: (id: number) => void;
  /** Par défaut : `new Notice(message)`. */
  notify?: (message: string) => void;
  /** Appelé lorsqu'un flush() termine avec 0 fichier dirty restant. */
  onFlushed?: () => void;
}

/**
 * Gère, pour UN scope ouvert, le document composite en mémoire et la
 * redistribution des éditions vers les vrais fichiers — sans jamais toucher
 * CodeMirror. Instanciée et pilotée par `ScriveningsView`, qui lui
 * transmet les changements convertis par `scriveningsChangeListener`
 * (utils/cm-scrivenings.ts).
 */
export class ScriveningsSession {
  document: ScriveningsDocument | null = null;

  private readonly app: App;
  private readonly observeRewrite?: ScriveningsSessionDeps["observeRewrite"];
  private readonly debounceMs: number;
  private readonly scheduleTimeout: (cb: () => void, ms: number) => number;
  private readonly cancelTimeout: (id: number) => void;
  private readonly notify: (message: string) => void;
  private readonly onFlushed?: () => void;

  /** Dernier corps connu ACTUELLEMENT sur disque pour chaque chemin — la
   * référence contre laquelle `resolveScriveningsWrite` détecte une
   * modification externe. Mise à jour au chargement et après chaque
   * écriture réussie ; JAMAIS après une simple frappe locale. */
  private readonly savedBodies = new Map<string, string>();
  private readonly dirtyPaths = new Set<string>();
  private saveTimer: number | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(deps: ScriveningsSessionDeps) {
    this.app = deps.app;
    this.observeRewrite = deps.observeRewrite;
    this.debounceMs = deps.debounceMs ?? SAVE_DEBOUNCE_MS;
    this.scheduleTimeout = deps.scheduleTimeout ?? ((cb, ms) => window.setTimeout(cb, ms));
    this.cancelTimeout = deps.cancelTimeout ?? ((id) => window.clearTimeout(id));
    this.notify = deps.notify ?? ((message) => new Notice(message));
    this.onFlushed = deps.onFlushed;
  }

  get dirtyCount(): number {
    return this.dirtyPaths.size;
  }

  isDirty(path: string): boolean {
    return this.dirtyPaths.has(path);
  }

  /** Charge un nouveau document composite — remet la référence de
   * sauvegarde à zéro sur le corps tel que lu à l'instant. N'écrit jamais :
   * c'est à l'appelant d'avoir flush() la session précédente avant. */
  load(document: ScriveningsDocument): void {
    this.cancelScheduledSave();
    this.document = document;
    this.savedBodies.clear();
    for (const segment of document.segments) this.savedBodies.set(segment.path, segment.body);
    this.dirtyPaths.clear();
  }

  /**
   * Applique un lot de changements composites (coordonnées avant édition,
   * voir `scriveningsChangesFromTransaction`) au document en mémoire, marque
   * les fichiers réellement touchés comme modifiés, et programme leur
   * sauvegarde différée. Retourne `null` si le lot a été rejeté (frontière
   * franchie) — ne devrait normalement jamais arriver : `scriveningsBoundaryGuard`
   * a déjà dû bloquer la transaction CodeMirror correspondante.
   */
  handleChanges(changes: readonly ScriveningsChange[]): ScriveningsEditResult | null {
    if (!this.document) return null;
    const result = applyCompositeChanges(this.document, changes);
    if (!result) return null;

    for (const path of result.touchedPaths) {
      const before = this.document.segments.find((segment) => segment.path === path);
      const after = result.document.segments.find((segment) => segment.path === path);
      if (before && after) {
        try { this.observeRewrite?.(before.file, before.frontmatter + before.body, after.frontmatter + after.body); }
        catch (error) { console.error("Feuillets: rewrite history observer failed", error); this.notify(t("rewriteHistory.error")); }
      }
    }
    this.document = result.document;
    if (result.touchedPaths.length > 0) {
      for (const path of result.touchedPaths) this.dirtyPaths.add(path);
      this.scheduleSave();
    }
    return result;
  }

  private scheduleSave(): void {
    this.cancelScheduledSave();
    this.saveTimer = this.scheduleTimeout(() => {
      this.saveTimer = null;
      void this.flush().catch((error: unknown) => console.error("Feuillets: Continu autosave failed", error));
    }, this.debounceMs);
  }

  private cancelScheduledSave(): void {
    if (this.saveTimer !== null) {
      this.cancelTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  /**
   * Écrit immédiatement tous les segments actuellement marqués comme
   * modifiés — jamais un fichier non touché. À appeler à la fermeture de la
   * vue et avant tout changement de scope, en plus du minuteur différé.
   *
   * Un chemin n'est retiré de `dirtyPaths` QUE si son écriture a réellement
   * réussi (voir `saveSegment`) : un conflit externe ou une erreur de
   * `Vault.process()` le laisse dirty, pour qu'un flush ultérieur (minuteur,
   * fermeture, changement de scope) retente — jamais de modification locale
   * non sauvegardée qui deviendrait silencieusement « clean ».
   */
  flush(): Promise<void> {
    this.cancelScheduledSave();
    const run = this.writeQueue.then(() => this.flushDirtyPaths());
    this.writeQueue = run.catch(() => {});
    return run;
  }

  private async flushDirtyPaths(): Promise<void> {
    if (!this.document || this.dirtyPaths.size === 0) return;

    // Copie du lot à traiter : un segment ré-édité PENDANT ce flush (donc
    // remis dirty après coup, ex. par un handleChanges() concurrent) ne doit
    // pas être retiré par erreur si sa propre écriture réussit ici — voir
    // saveSegment(), qui ne supprime que le chemin qu'il vient d'écrire.
    const paths = [...this.dirtyPaths];

    for (const path of paths) {
      const segment = this.document.segments.find((s) => s.path === path);
      if (!segment) {
        this.dirtyPaths.delete(path);
        continue;
      }
      await this.saveSegment(segment);
    }
    if (this.dirtyPaths.size === 0) {
      this.onFlushed?.();
    }
  }

  /** Écrit UN segment. Ne retire `segment.path` de `dirtyPaths` qu'en cas de
   * succès effectif — jamais avant, jamais en cas de conflit ou d'erreur
   * d'écriture (voir la note de flush() ci-dessus). */
  private async saveSegment(segment: ScriveningsSegment): Promise<void> {
    const knownBody = this.savedBodies.get(segment.path) ?? "";
    try {
      if (segment.file.path !== segment.path) throw new MarkdownWriteError("identity", segment.path);
      await writeMarkdown(this.app, segment.file, (current) => {
        const result = resolveScriveningsWrite(current, knownBody, segment.body);
        if (result.conflict) throw new MarkdownWriteError("changed", segment.path, segment.body);
        return result.content;
      });
    } catch (error) {
      if (error instanceof MarkdownWriteError && error.reason !== "unconfirmed") {
        this.notify(t("scrivenings.saveConflict", { name: segment.file.basename }));
      } else {
        console.error("Feuillets : échec d'écriture Scrivenings", error);
        this.notify(t("scrivenings.saveError", { name: segment.file.basename }));
      }
      return;
    }

    this.savedBodies.set(segment.path, segment.body);
    if (this.document?.segments.find((item) => item.path === segment.path)?.body === segment.body) {
      this.dirtyPaths.delete(segment.path);
    }
  }

  /** Annule tout minuteur en attente, sans écrire — utilisé quand la vue se
   * ferme APRÈS avoir déjà flush() explicitement. */
  destroy(): void {
    this.cancelScheduledSave();
  }
}

/* --- Typage local de la surface CodeMirror réellement utilisée ---------- */

interface EditorStateInstance {
  readonly doc: { length: number; toString(): string; sliceString(from: number, to?: number): string };
  /* Surface PUBLIQUE CodeMirror utilisée par le contexte de clic (LOT 1.4,
     §9) et par ScriveningsSegmentEditorAdapter — jamais un second système de
     sélection : `main` est le SEUL curseur/plage réellement pertinent, une
     multi-sélection composite n'existe pas dans Continu. */
  readonly selection: { readonly main: { readonly from: number; readonly to: number; readonly empty: boolean; readonly anchor?: number; readonly head?: number } };
  /* API PUBLIQUE CodeMirror — lit un StateField, ici uniquement
     `paragraphReorderModeField` (main.ts#showScriveningsContextMenu, pour
     cocher l'entrée « Réorganiser le texte » selon l'état déjà actif). */
  field(field: unknown, required: false): unknown;
}
interface EditorStateStatic {
  create(config: { doc: string; extensions: unknown[] }): EditorStateInstance;
}
interface EditorViewInstance {
  readonly state: EditorStateInstance;
  readonly visibleRanges: readonly { from: number; to: number }[];
  readonly hasFocus?: boolean;
  /* `selection` : LOT « clic Preview → Continu » (focusSourcePosition) —
     un simple `{ anchor, head? }` reste une `TransactionSpec.selection`
     valide en CodeMirror 6 réel, sans jamais construire d'`EditorSelection`
     ici (surface locale minimale, même patron que le reste de ce typage). */
  dispatch(spec: { effects?: unknown; changes?: unknown; selection?: { anchor: number; head?: number } }): void;
  destroy(): void;
  focus(): void;
  requestMeasure(request: { read(): null; write(): void }): void;
  /* Surface de géométrie PUBLIQUE CodeMirror utilisée par
     utils/cm-scrivenings-scroll.ts (LOT 2B.1) — voir ce module pour le
     détail des quatre membres autorisés. Ajoutée ici seulement, jamais
     dans codemirror-runtime.d.ts : ce ne sont pas de nouveaux membres du
     module `@codemirror/view` (déjà déclaré `unknown` là-bas), seulement
     la forme locale, manuelle, qu'on prête à CE cast. */
  readonly scrollDOM: HTMLElement;
  readonly documentTop: number;
  readonly contentHeight: number;
  elementAtHeight(height: number): ScriveningsBlockInfo;
  lineBlockAt(pos: number): ScriveningsBlockInfo;
  /* LOT 1.4 (§6, §9) : DOM racine de l'EditorView — c'est SUR CET ÉLÉMENT
     qu'est installé l'UNIQUE listener `contextmenu` de Continu (jamais sur
     `contentEl`/`scrollDOM` : `dom` couvre toute la zone d'édition réelle,
     y compris les marges internes de CodeMirror). API PUBLIQUE CodeMirror,
     même patron que `scrollDOM` ci-dessus. */
  readonly dom: HTMLElement;
  /* API PUBLIQUE CodeMirror — résout la position composite sous un point
     écran (clic droit), utilisée UNIQUEMENT par `resolveEditorContext`. */
  posAtCoords(coords: { x: number; y: number }): number | null;
}
interface EditorViewCtor {
  new (config: { state: EditorStateInstance; parent: HTMLElement }): EditorViewInstance;
  updateListener: { of(callback: (update: { selectionSet: boolean; docChanged: boolean }) => void): unknown };
  scrollIntoView(pos: number, options?: { y?: "nearest"; yMargin?: number; xMargin?: number }): unknown;
  scrollHandler: { of(handler: (view: EditorViewInstance, range: { head: number }) => boolean): unknown };
}

const EditorStateTyped = EditorState as EditorStateStatic;
const EditorViewCtorTyped = EditorView as EditorViewCtor;

/** Position `{ line, ch }` (0-based, coordonnées du FICHIER MARKDOWN
 * ORIGINAL — même contrat que `SourceBlockPosition`, preview-source-map.ts)
 * → offset dans `text`. Pure, jamais liée à CodeMirror : `text` n'est ici
 * qu'une chaîne JS ordinaire (voir `ScriveningsView.focusSourcePosition`,
 * qui l'appelle sur une source virtuelle jamais écrite). Borne toute
 * position hors limites plutôt que de lever — un repère de source
 * légèrement périmé (édition externe entre-temps) ne doit jamais faire
 * échouer la navigation, seulement l'approcher au plus près. CRLF : `\r`
 * éventuel reste porté par la ligne qui le précède, exactement comme le
 * compte Obsidian lui-même (`SectionCache.position`) — aucun traitement
 * spécial requis au-delà du simple découpage sur `\n`. */
function offsetForLineCol(text: string, line: number, ch: number): number {
  const lines = text.split("\n");
  const clampedLine = Math.max(0, Math.min(line, lines.length - 1));
  let offset = 0;
  for (let i = 0; i < clampedLine; i++) offset += lines[i].length + 1;
  const lineText = lines[clampedLine] ?? "";
  const clampedCh = Math.max(0, Math.min(ch, lineText.length));
  return offset + clampedCh;
}

/** Resolves the continuous document segment enclosing the citekey trigger range without crossing segment boundaries. */
export function resolveCitekeySegment(
  document: ScriveningsDocument,
  range: CitekeyTriggerRange,
): ScriveningsSegment | null {
  if (range.from < 0 || range.to < range.from) return null;
  const segment = segmentAt(document, range.from);
  if (!segment) return null;
  if (range.from < segment.from || range.to > segment.to) {
    return null;
  }
  return segment;
}

interface ContinuDisplayChange {
  order?: ContinuOrder;
  criteria?: Partial<SheetFilterCriteria>;
  replaceCriteria?: boolean;
}

export class ScriveningsView extends ItemView {
  private readonly plugin: ScriveningsViewPlugin;
  private readonly session: ScriveningsSession;
  private readonly grammarChecker?: ScriveningsGrammarChecker;
  private _compileScope: CompileScope | null = null;
  private cm: EditorViewInstance | null = null;
  private focusRequestId = 0;
  private focusScroll: { position: number; state: EditorStateInstance; isCurrent(): boolean } | null = null;
  private referenceEditor: { view: EditorViewInstance; path: string; editor: ScriveningsSegmentEditorAdapter } | null = null;
  /** Comptes de mots par fichier — recalcul complet au chargement/à la
   * recomposition (`computeScriveningsWordCounts`), incrémental à chaque
   * édition (`updateScriveningsWordCounts`, voir handleEditorChanges) : voir
   * utils/scrivenings-stats.ts, §6 du lot 2B.2. */
  private wordCounts: ScriveningsWordCounts = new Map();
  /** Sérialise les mutations de composition (toggleMember) : deux clics
   * rapides doivent produire l'état correspondant aux DEUX opérations, dans
   * leur ordre d'arrivée — jamais de course entre plusieurs openScope()
   * concurrents (§4 du lot 2B.2). */
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private filterActionEl: HTMLElement | null = null;
  private orderActionEl: HTMLElement | null = null;
  private lastDisplay: ResolvedContinuDisplay | null = null;
  private pendingMetadataRefresh = false;
  private metadataRefreshQueued = false;
  private metadataRevision = 0;
  private closing = false;

  constructor(leaf: WorkspaceLeaf, plugin: ScriveningsViewPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.session = new ScriveningsSession({
      app: plugin.app,
      observeRewrite: (file, before, after) => plugin.rewriteHistory?.observe(file, before, after, "continu"),
      onFlushed: () => this.handleSessionFlushed(),
    });
    this.grammarChecker = new ScriveningsGrammarChecker({
      host: plugin,
      getEditor: () => this.cm,
      getDocument: () => this.session.document,
    });
  }

  /** Scope de compilation actuellement affiché, ou `null` avant tout
   * `openScope()`. Lu par `FeuilletsPlugin.isActiveFileInProject()` : une
   * vue Scrivenings avec un scope valide EST un contexte projet, quel que
   * soit le dernier vrai fichier Markdown actif — voir main.ts. */
  get compileScope(): CompileScope | null {
    return this._compileScope;
  }

  /** L'unique EditorView CodeMirror de ce Continu, ou `null` avant tout
   * `openScope()` (ou après `onClose()`) — accès public réservé aux
   * commandes qui doivent piloter directement CodeMirror (ex. le mode
   * « Réorganiser le texte », voir main.ts `toggleParagraphReorderMode`) :
   * `ScriveningsView` n'est pas un `MarkdownView` Obsidian, elle n'a donc
   * pas d'`Editor` — jamais de second accès non typé à `cm` en dehors de ce
   * module. */
  get editorView(): EditorViewInstance | null {
    return this.cm;
  }

  getSourcePosition(): { path: string; line: number; ch: number } | null {
    const document = this.session.document;
    const selection = this.cm?.state.selection.main;
    if (!document || !selection) return null;
    const location = compositeOffsetToLocation(document, selection.head ?? selection.from);
    if (!location) return null;
    const text = location.segment.frontmatter + location.segment.body;
    return { path: location.segment.path, ...offsetToLineCol(text, location.segment.frontmatter.length + location.offset) };
  }

  /** Reads the actual cursor segment without changing selection or document content. */
  getReferenceFile(): TFile | null {
    const selection = this.cm?.state.selection.main;
    const document = this.session?.document;
    return selection && document ? segmentAt(document, selection.head ?? selection.from)?.file ?? null : null;
  }

  /** Pair the real cursor file with a stable adapter, including sidebar focus. */
  getReferenceCitationTarget(): { file: TFile; editor: ScriveningsSegmentEditorAdapter } | null {
    const file = this.getReferenceFile();
    const cm = this.cm;
    const segment = file ? this.getSegmentByPath(file.path) : null;
    const selection = cm?.state.selection.main;
    if (!cm || !file || !segment || !selection || selection.from < segment.from || selection.to > segment.to) return null;
    if (this.referenceEditor?.view !== cm || this.referenceEditor.path !== file.path) {
      this.referenceEditor = { view: cm, path: file.path,
        editor: new ScriveningsSegmentEditorAdapter(cm, file.path, (path) =>
          this.cm === cm ? this.getSegmentByPath(path) : null) };
    }
    return { file, editor: this.referenceEditor.editor };
  }

  requestGrammarCheck(paths?: readonly string[]): void {
    if (paths) this.grammarChecker?.requestTouched(paths);
    else this.grammarChecker?.refreshLive();
  }

  getViewType(): string {
    return VIEW_SCRIVENINGS;
  }

  getDisplayText(): string {
    return t("scrivenings.display.title");
  }

  getIcon(): string {
    return "layers";
  }

  async onOpen(): Promise<void> {
    this.contentEl?.empty();
    this.contentEl?.addClass("feuillets-scrivenings-container");
    if (typeof this.addAction === "function") {
      this.filterActionEl = this.addAction("list-filter", t("scrivenings.filter.tooltip"), (event) => this.openFilterMenu(event));
      this.orderActionEl = this.addAction("arrow-up-down", t("scrivenings.order.tooltip"), (event) => this.openOrderMenu(event));
      this.updateHeaderActions();
    }
    if (typeof this.registerEvent === "function" && typeof this.app?.metadataCache?.on === "function") {
      this.registerEvent(this.app.metadataCache.on("changed", (file) => this.handleMetadataChanged(file)));
      this.registerEvent(this.app.metadataCache.on("deleted", (file) => this.handleMetadataChanged(file)));
      this.registerEvent(this.app.metadataCache.on("resolved", () => {
        this.metadataRevision++;
        if (this.lastDisplay?.filterActive || this.lastDisplay?.orderActive) this.scheduleMetadataRefresh();
      }));
    }
  }

  getState(): Record<string, unknown> {
    return { scope: this._compileScope };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const scope = restoreContinuScope(this.plugin.app, this.plugin.settings, state);
    if (scope) {
      await this.openScope(scope).catch((error: unknown) => this.reportCompositionError(error));
      return;
    }
    // Les dispositions antérieures ne stockaient aucun périmètre.
    if (state && typeof state === "object" && "scope" in state) {
      if (state.scope !== null) new Notice(t("scrivenings.displayError"));
      return;
    }
    const project = getProjectFolder(this.plugin.app, this.plugin.settings);
    if (project && !this._compileScope) {
      await this.openScope(createProjectScope(project.path)).catch((error: unknown) => this.reportCompositionError(error));
    }
  }

  async onClose(): Promise<void> {
    this.closing = true;
    this.pendingMetadataRefresh = false;
    try {
      await this.session.flush();
      if (this.session.dirtyCount) await this.recoverClosingEdits();
      for (const segment of this.session.document?.segments ?? []) await this.plugin.rewriteHistory?.close(segment.file);
    } catch (error) {
      this.reportCompositionError(error);
    } finally {
      this.session.destroy();
      this.destroyEditor();
    }
  }

  private async recoverClosingEdits(): Promise<void> {
    const app = this.plugin.app;
    const root = this._compileScope && app.vault.getAbstractFileByPath(this._compileScope.projectRoot);
    if (!(root instanceof TFolder)) throw new Error("Continu recovery project is unavailable");
    // Obsidian can force the view to close. Preserve the local body in the
    // project's existing drafts folder while leaving the conflicting source alone.
    const folder = await ensureDraftsFolder(app, root);
    for (const segment of this.session.document?.segments ?? []) {
      if (!this.session.isDirty(segment.path)) continue;
      const name = t("scrivenings.recoveredDraftName", { name: segment.file.basename });
      const path = nextAvailableDraftPath(app, folder, name);
      await app.vault.create(path, segment.frontmatter + segment.body);
      new Notice(t("scrivenings.recoveredDraft", { path }));
    }
  }

  onPaneMenu(menu: Menu, source: string): void {
    const parentOnPaneMenu = (ItemView.prototype as { onPaneMenu?: (m: Menu, s: string) => void }).onPaneMenu;
    if (typeof parentOnPaneMenu === "function") parentOnPaneMenu.call(this, menu, source);
    if (!this._compileScope) return;
    menu.addSeparator();
    this.addDisplayMenuItems(menu);
  }

  /**
   * Vide les écritures en attente de CETTE vue Continu : appelle le
   * `flush()` EXISTANT de `ScriveningsSession` — jamais une seconde logique
   * de sauvegarde — puis retourne `true` si plus aucun fichier n'est dirty,
   * `false` s'il en reste (conflit externe ou erreur `Vault.process()`, la
   * notice a déjà été émise par `saveSegment()` pendant `flush()`). Ne ferme
   * JAMAIS la vue, ne change JAMAIS le scope affiché : un simple vidage.
   * Utilisé par `FeuilletsPlugin.flushContinuWritesForProject()` avant
   * l'export (services/export-workflow.ts).
   */
  async flushPendingWrites(): Promise<boolean> {
    await this.session.flush();
    return this.session.dirtyCount === 0;
  }

  get displayState(): ResolvedContinuDisplay | null {
    return this.lastDisplay;
  }

  /* ============================ Chargement =========================== */

  private captureCursorLocation(): { path: string; anchorOffset: number; headOffset: number } | null {
    const cm = this.cm;
    const document = this.session.document;
    if (!cm || !document) return null;
    const selection = cm.state.selection.main;
    const headPos = selection.head ?? selection.from;
    const anchorPos = selection.anchor ?? selection.from;
    const head = compositeOffsetToLocation(document, headPos);
    if (!head) return null;
    const anchor = compositeOffsetToLocation(document, anchorPos);
    if (anchor && anchor.segment.path === head.segment.path) {
      return { path: head.segment.path, anchorOffset: anchor.offset, headOffset: head.offset };
    }
    return { path: head.segment.path, anchorOffset: head.offset, headOffset: head.offset };
  }

  private restoreCursorLocation(
    saved: { path: string; anchorOffset: number; headOffset: number } | null,
    hadFocus: boolean,
  ): void {
    const cm = this.cm;
    const document = this.session.document;
    if (!cm || !document) return;
    if (saved) {
      const segment = document.segments.find((item) => item.path === saved.path);
      if (segment) {
        const clampedAnchor = Math.max(0, Math.min(segment.body.length, saved.anchorOffset));
        const clampedHead = Math.max(0, Math.min(segment.body.length, saved.headOffset));
        const anchor = locationToCompositeOffset(document, saved.path, clampedAnchor);
        const head = locationToCompositeOffset(document, saved.path, clampedHead);
        if (anchor !== null && head !== null) {
          cm.dispatch({ selection: { anchor, head } });
        }
      }
    }
    if (hadFocus) cm.focus();
  }

  /**
   * Ouvre un scope de compilation dans cette vue. Sauvegarde d'abord tout
   * ce qui restait en attente pour le scope précédemment affiché — jamais
   * de perte silencieuse en changeant de scope.
   *
   * SÉCURITÉ (§3 du lot 2B.2) : après `flush()`, si des fichiers restent
   * dirty (conflit externe pendant l'écriture, erreur `Vault.process()`),
   * la reconstruction est ABANDONNÉE — l'`EditorView` vivant, la session, le
   * document en mémoire et `_compileScope` restent strictement inchangés,
   * jamais de texte local perdu. Retourne `false` dans ce cas, `true` sinon.
   * S'applique à TOUT changement de scope (menu Binder, `toggleMember`…),
   * pas seulement à une recomposition manuelle — un seul chemin de code.
   *
   * POSITION DE LECTURE (§5) : l'ancre de défilement et l'ordre des anciens
   * membres sont capturés juste avant de remplacer l'éditeur, puis restaurés après
   * montage — voir `nextScrollAnchorAfterRecomposition` ci-dessous. Aucune
   * transaction document n'est jamais produite pour cette restauration
   * (`scrollToAnchor`, utils/cm-scrivenings-scroll.ts).
   */
  openScope(scope: CompileScope, display?: ContinuDisplayChange): Promise<boolean> {
    return this.enqueueMutation(() => this.recomposeScope(scope, display));
  }

  private enqueueMutation(run: () => Promise<boolean>): Promise<boolean> {
    const next = this.mutationQueue.then(() => this.closing ? false : run());
    this.mutationQueue = next.catch(() => {});
    return next;
  }

  private reportCompositionError(error: unknown): false {
    console.error("Feuillets: Continu", error);
    new Notice(t("scrivenings.displayError"));
    return false;
  }

  private async recomposeScope(scope: CompileScope, change?: ContinuDisplayChange, metadataOnly = false): Promise<boolean> {
    if (!(await this.flushPendingWrites()) || this.closing) return false;

    const { app, settings } = this.plugin;
    const prefs = readContinuPreferences(app, settings, scope);
    const order = change?.order ?? prefs.order;
    const criteria = change?.criteria
      ? normalizeSheetFilters("continu", change.replaceCriteria ? change.criteria : { ...prefs.criteria, ...change.criteria })
      : prefs.criteria;
    const metadataRevision = this.metadataRevision;
    const display = await this.resolveDisplay(scope, { order, criteria });
    if (this.closing || this.session.dirtyCount > 0) return false;

    const previous = this.lastDisplay;
    if (metadataOnly && previous && previous.order === display.order
      && sameSheetFilters("continu", previous.criteria, display.criteria)
      && previous.files.length === display.files.length
      && this.session.document?.segments.every((segment, index) => segment.path === display.files[index]?.path)
      && previous.baseFiles.length === display.baseFiles.length
      && previous.baseFiles.every((file, index) => file.path === display.baseFiles[index]?.path)) {
      this.lastDisplay = display;
      return true;
    }

    const document = await loadScriveningsDocument(app, display.files);
    if (this.closing || this.session.dirtyCount > 0) return false;
    const previousSegments = this.session.document?.segments ?? [];
    const nextPaths = new Set(display.files.map((file) => file.path));
    for (const segment of previousSegments) {
      if (!nextPaths.has(segment.path)) await this.plugin.rewriteHistory?.close(segment.file);
    }
    if (this.closing || this.session.dirtyCount > 0) return false;

    // Au début du document, un changement de tri doit montrer le nouveau premier feuillet.
    const keepDocumentStart = change?.order !== undefined && order !== previous?.order
      && this.cm?.scrollDOM?.scrollTop === 0;
    const previousAnchor = keepDocumentStart ? null : this.getScrollAnchor();
    const previousCursor = this.captureCursorLocation();
    const hadFocus = Boolean(this.cm?.hasFocus);
    const scopeChanged = !this._compileScope || !compileScopesEqual(this._compileScope, scope);
    this.destroyEditor();
    this._compileScope = scope;
    this.lastDisplay = display;
    this.session.load(document);
    this.wordCounts = computeScriveningsWordCounts(document);
    this.updateHeaderActions();
    this.mountEditor();
    this.restoreCursorLocation(previousCursor, hadFocus);
    if (metadataRevision !== this.metadataRevision && (display.filterActive || display.orderActive)) this.scheduleMetadataRefresh();

    if (scopeChanged) app.workspace?.requestSaveLayout?.();
    if (change?.order !== undefined) writeContinuOrder(app, settings, scope, order);
    if (change?.criteria) writeContinuFilter(app, settings, scope, criteria, true);
    if (change) await this.plugin.saveSettings?.();

    const restoreTarget = nextScrollAnchorAfterRecomposition(
      previousAnchor, previousSegments.map((segment) => segment.path), this.getMemberPaths(),
    );
    if (restoreTarget && !this.closing) {
      const editor = this.cm;
      const apply = () => restoreTarget.block
        ? this.scrollToAnchor(restoreTarget.path, restoreTarget.progress, restoreTarget.block)
        : this.scrollToAnchor(restoreTarget.path, restoreTarget.progress);
      await apply();
      (this.contentEl?.ownerDocument?.defaultView ?? window).requestAnimationFrame(() => {
        if (this.closing || this.cm !== editor || this.session.document !== document) return;
        void apply().catch((error: unknown) => console.error("Failed to restore Continu scroll position", error));
      });
    }

    void Promise.resolve(this.plugin.updateStatusBar?.()).catch((error: unknown) => console.error("Feuillets: Continu status", error));
    this.plugin.notifyReferenceContextChanged?.();
    // Le pont Aperçu et la compilation utilisent le périmètre de base.
    if (scopeChanged || (!change && !metadataOnly)) {
      void this.plugin.syncExistingPreviewScope?.(scope, restoreTarget)
        .catch((error: unknown) => console.error("Feuillets: Continu preview", error));
    }
    void this.refreshAnnotationHighlights().catch((error: unknown) => console.error("Feuillets: Continu annotations", error));
    return true;
  }

  private resolveDisplay(scope: CompileScope, prefs: Pick<ContinuPreferences, "order" | "criteria">) {
    const { app, settings } = this.plugin;
    const activeRoot = settings.projectFolder;
    const useActiveProject = activeRoot && (scope.projectRoot === activeRoot || scope.projectRoot.startsWith(activeRoot + "/"));
    const scopedSettings = useActiveProject ? settings : { ...settings, projectFolder: scope.projectRoot };
    return resolveContinuDisplayFiles(app, scopedSettings, scope, prefs, {
      fmOf: useActiveProject ? this.plugin.fmOf?.bind(this.plugin) : undefined,
      labelsOf: useActiveProject ? this.plugin.labelsOf?.bind(this.plugin) : undefined,
      tagsOf: useActiveProject ? this.plugin.tagsOf?.bind(this.plugin) : undefined,
    });
  }

  /* ================= Filtres & ordre chronologique ==================== */

  private updateHeaderActions(): void {
    const filterActive = Boolean(this.lastDisplay?.filterActive);
    const orderActive = Boolean(this.lastDisplay?.orderActive);
    this.filterActionEl?.toggleClass("feuillets-continu-action-active", filterActive);
    this.orderActionEl?.toggleClass("feuillets-continu-action-active", orderActive);
  }

  private changeDisplay(change: ContinuDisplayChange): Promise<boolean> {
    const scope = this._compileScope;
    if (!scope) return Promise.resolve(false);
    return this.enqueueMutation(async () => {
      if (this._compileScope !== scope) return false;
      const applied = await this.recomposeScope(scope, change);
      if (!applied) new Notice(t("scrivenings.compositionBlocked"));
      return applied;
    }).catch((error: unknown) => this.reportCompositionError(error));
  }

  setDisplayOrder(order: ContinuOrder): Promise<boolean> {
    return this.changeDisplay({ order });
  }

  applyFilterCriteria(criteria: Partial<SheetFilterCriteria>, replaceCriteria = false): Promise<boolean> {
    return this.changeDisplay({ criteria, replaceCriteria });
  }

  resetDisplayControls(): Promise<boolean> {
    return this.applyFilterCriteria({}, true);
  }

  private fallbackMenuPosition(): { x: number; y: number } {
    const rect = this.contentEl?.getBoundingClientRect?.();
    if (rect && Number.isFinite(rect.left) && Number.isFinite(rect.top)) {
      return { x: Math.round(rect.left + 24), y: Math.round(rect.top + 24) };
    }
    return { x: 24, y: 24 };
  }

  private resolveMenuMouseEvent(event?: MouseEvent): MouseEvent {
    if (event && typeof event.clientX === "number" && typeof event.clientY === "number") return event;
    const pos = this.fallbackMenuPosition();
    if (typeof MouseEvent === "function") {
      return new MouseEvent("click", { clientX: pos.x, clientY: pos.y });
    }
    return { clientX: pos.x, clientY: pos.y } as MouseEvent;
  }

  private showMenuAt(menu: Menu, event?: MouseEvent): void {
    if (event && typeof event.clientX === "number" && typeof event.clientY === "number" && typeof menu.showAtMouseEvent === "function") {
      menu.showAtMouseEvent(event);
      return;
    }
    if (typeof menu.showAtPosition === "function") {
      menu.showAtPosition(this.fallbackMenuPosition(), this.contentEl?.ownerDocument);
      return;
    }
    menu.showAtMouseEvent(this.resolveMenuMouseEvent(event));
  }

  private populateOrderMenu(menu: Menu, currentOrder: ContinuOrder, includeHeader: boolean): void {
    if (includeHeader) {
      menu.addItem((item) => item.setTitle(t("scrivenings.order.header")).setDisabled(true));
    }
    const options: Array<{ order: ContinuOrder; titleKey: string; icon: string }> = [
      { order: "binder", titleKey: "scrivenings.order.binder", icon: "list-ordered" },
      { order: "date-asc", titleKey: "scrivenings.order.dateAsc", icon: "arrow-up-narrow-wide" },
      { order: "date-desc", titleKey: "scrivenings.order.dateDesc", icon: "arrow-down-wide-narrow" },
    ];
    for (const option of options) {
      menu.addItem((item) =>
        item
          .setTitle(t(option.titleKey))
          .setIcon(option.icon)
          .setChecked(currentOrder === option.order)
          .onClick(() => {
            if (currentOrder !== option.order) void this.setDisplayOrder(option.order);
          }),
      );
    }
  }

  /**
   * Ajoute les deux commandes d'affichage Continu (« Filtrer les feuillets »
   * et « Ordre d'affichage ») au menu contextuel du Continu et au menu natif
   * de l'onglet (`onPaneMenu`), afin qu'elles restent toujours accessibles
   * même lorsque l'en-tête natif d'Obsidian (`showViewHeader`) est masqué.
   */
  addDisplayMenuItems(menu: Menu, origin?: MouseEvent): void {
    if (!this._compileScope) return;
    const prefs = readContinuPreferences(
      this.plugin.app,
      this.plugin.settings,
      this._compileScope,
    );
    const filterActive = hasActiveContinuFilter(prefs.criteria);
    const filterSummary = filterActive
      ? formatContinuFilterSummary(
        prefs.criteria,
        prefs.saved,
        (value) => projectSheetStatusValue(this.plugin.settings, prefs.projectRoot, value),
      )
      : "";
    const filterTitle = filterSummary
      ? `${t("scrivenings.filter.tooltip")} · ${filterSummary}`
      : t("scrivenings.filter.tooltip");

    menu.addItem((item) => {
      item.setTitle(filterTitle).setIcon("list-filter");
      if (filterActive) item.setChecked(true);
      item.onClick((clickEvent) => {
        const anchor = typeof MouseEvent === "function" && clickEvent instanceof MouseEvent ? clickEvent : origin;
        this.openFilterMenu(anchor);
      });
    });

    const orderBadge = prefs.order === "date-asc"
      ? t("scrivenings.order.badgeAsc")
      : prefs.order === "date-desc"
        ? t("scrivenings.order.badgeDesc")
        : "";
    const orderTitle = orderBadge
      ? `${t("scrivenings.order.tooltip")} · ${orderBadge}`
      : t("scrivenings.order.tooltip");

    menu.addItem((item) => {
      item.setTitle(orderTitle).setIcon("arrow-up-down");
      const submenu = item as MenuItem & { setSubmenu?: () => Menu };
      if (!Platform.isMobile && typeof submenu.setSubmenu === "function") {
        this.populateOrderMenu(submenu.setSubmenu(), prefs.order, false);
        return;
      }
      if (prefs.order !== "binder") item.setChecked(true);
      item.onClick((clickEvent) => {
        const anchor = typeof MouseEvent === "function" && clickEvent instanceof MouseEvent ? clickEvent : origin;
        this.openOrderMenu(anchor);
      });
    });
  }

  openOrderMenu(event?: MouseEvent): void {
    if (!this._compileScope) return;
    const prefs = readContinuPreferences(
      this.plugin.app,
      this.plugin.settings,
      this._compileScope,
    );
    const menu = new Menu();
    this.populateOrderMenu(menu, prefs.order, true);
    this.showMenuAt(menu, event);
  }

  private collectScopeFilterOptions(baseFiles: readonly TFile[], workflowFolder: TFolder | null) {
    const statuses = new Set<string>();
    const labels = new Set<string>();
    const povs = new Set<string>();
    const tags = new Map<string, string>();
    const readFm = (file: TFile) => this.plugin.fmOf?.(file) ?? fmOf(this.plugin.app, file, this.plugin.settings);
    for (const file of baseFiles) {
      const fm = readFm(file);
      const status = toValue(fm.status).trim();
      if (status) statuses.add(canonicalStatusValue(status, workspaceStatuses(this.plugin.app, this.plugin.settings, file.parent)));
      const fileLabels = this.plugin.labelsOf
        ? this.plugin.labelsOf(file)
        : (Array.isArray(fm.labels) ? fm.labels : fm.label ? [fm.label] : []).map((value) => toValue(value).trim()).filter(Boolean);
      for (const label of fileLabels) labels.add(label);
      const pov = povOf(fm);
      if (pov) povs.add(pov);
      const fileTags = this.plugin.tagsOf
        ? this.plugin.tagsOf(file)
        : (Array.isArray(fm.tags) ? fm.tags : typeof fm.tags === "string" ? [fm.tags] : [])
          .map((value) => toValue(value).replace(/^#/, "").trim())
          .filter(Boolean);
      for (const tag of fileTags) tags.set(tag.toLowerCase(), tag);
    }
    const sortedOptions = (values: Iterable<string>) =>
      new Map([...values].sort((a, b) => a.localeCompare(b, getLocale())).map((value) => [value, value]));
    return {
      statusOptions: statusFilterOptions(workspaceStatuses(this.plugin.app, this.plugin.settings, workflowFolder), statuses),
      labelOptions: labelFilterOptions(workspaceLabels(this.plugin.app, this.plugin.settings, workflowFolder), labels),
      povOptions: sortedOptions(povs),
      tags,
      progress: progressFilterValues(),
    };
  }

  openFilterMenu(event?: MouseEvent): void {
    if (!this._compileScope) return;
    const origin = this.resolveMenuMouseEvent(event);
    const scope = this._compileScope;
    const readPrefs = () => readContinuPreferences(this.plugin.app, this.plugin.settings, scope);
    const apply = async (criteria: Partial<SheetFilterCriteria>, replace = false): Promise<void> => {
      if (this._compileScope === scope) await this.applyFilterCriteria(criteria, replace);
    };
    const prefs = readPrefs();
    const active = prefs.criteria;
    const baseFiles = this.lastDisplay?.baseFiles ?? [];
    const workspaceRes = this.resolveContinuousWorkspaceFolder();
    const workflowFolder = prefs.workspaceFolder ?? (workspaceRes.ok ? workspaceRes.folder : null);
    const { statusOptions, labelOptions, povOptions, tags, progress } = this.collectScopeFilterOptions(baseFiles, workflowFolder);
    const statusValue = (value: string) => projectSheetStatusValue(this.plugin.settings, prefs.projectRoot, value);
    const context = {
      app: this.plugin.app,
      scope: "continu" as SheetFilterScope,
      options: { status: statusOptions, label: labelOptions, pov: povOptions, tag: tags, progress },
      read: () => ({ active: readPrefs().criteria, saved: projectSheetFilterState(this.plugin.settings, prefs.projectRoot, "continu").saved }),
      presets: () => readPrefs().saved,
      save: async (saved: SavedSheetFilter[]) => {
        writeContinuSavedFilters(this.plugin.settings, prefs.projectRoot, saved);
        await this.plugin.saveSettings?.().catch((error: unknown) => this.reportCompositionError(error));
      },
      apply: (criteria: SheetFilterCriteria) => apply(criteria, true),
      statusValue,
    };

    const menu = new Menu();
    addSheetFilterMenu(menu, origin, context);
    menu.addSeparator();

    const selectedStatus = statusValue(active.status);
    const statusChoices = filterValues(statusOptions, "binder.filter.noStatus");
    if (!statusChoices.has(selectedStatus)) statusChoices.set(selectedStatus, displayStatusValue(selectedStatus));
    addFilterValues(menu, origin, t("board.col.status"), statusChoices, selectedStatus, async (status) => {
      await apply({ status });
    });
    addFilterValues(menu, origin, t("board.col.label"), filterValues(labelOptions, "binder.filter.noLabel"), active.label, async (label) => {
      await apply({ label });
    });
    addFilterValues(menu, origin, t("board.col.pov"), filterValues(povOptions, "board.filter.noPov"), active.pov, async (pov) => {
      await apply({ pov });
    });
    addFilterValues(menu, origin, t("sheetFilters.progress"), progress, active.progress, async (nextProgress) => {
      await apply({ progress: nextProgress });
    });
    addFilterCategory(menu, origin, t("board.col.tags"), active.tag ? `#${active.tag}` : undefined, (choices) => {
      choices.addItem((item) => item.setTitle(t("sheetFilters.allTags")).setChecked(!active.tag).onClick(() => {
        void apply({ tag: "" });
      }));
      for (const [tag, label] of [...tags].sort(([, a], [, b]) => a.localeCompare(b, getLocale()))) {
        choices.addItem((item) => item.setTitle(`#${label}`).setChecked(active.tag === tag).onClick(() => {
          void apply({ tag });
        }));
      }
      choices.addItem((item) => item.setTitle(t("board.filter.tagPrompt")).onClick(() => {
        new TextPromptModal(this.plugin.app, t("board.filter.tagPrompt"), active.tag ? `#${active.tag}` : "", (value) => {
          if (value === null) return;
          void apply({ tag: value.trim().replace(/^#+/, "").toLowerCase() });
        }).open();
      }));
    });
    addDateFilterMenu(menu, this.plugin.app, origin, active.date, async (date) => {
      await apply({ date });
    });

    menu.addSeparator();
    addSheetFilterActions(menu, context);
    menu.addItem((item) =>
      item
        .setTitle(t("binder.filter.reset"))
        .setIcon("filter-x")
        .setDisabled(!hasActiveContinuFilter(active))
        .onClick(() => {
          void apply(normalizeSheetFilters("continu"), true);
        }),
    );
    this.showMenuAt(menu, event);
  }

  private handleMetadataChanged(file: TFile): void {
    this.metadataRevision++;
    if (!this._compileScope || (!this.lastDisplay?.filterActive && !this.lastDisplay?.orderActive)) return;
    if (file.path.startsWith(this._compileScope.projectRoot + "/")) this.scheduleMetadataRefresh();
  }

  private handleSessionFlushed(): void {
    if (this.pendingMetadataRefresh) this.scheduleMetadataRefresh();
  }

  refreshRelativeDateFilter(): void {
    if (isRelativeSheetDate(this.lastDisplay?.criteria.date)) this.scheduleMetadataRefresh();
  }

  scheduleMetadataRefresh(): void {
    if (!this._compileScope || this.closing) return;
    this.pendingMetadataRefresh = true;
    if (this.session.dirtyCount || this.metadataRefreshQueued) return;

    this.metadataRefreshQueued = true;
    void this.enqueueMutation(async () => {
      if (!this._compileScope || this.session.dirtyCount) return false;
      this.pendingMetadataRefresh = false;
      const applied = await this.recomposeScope(this._compileScope, undefined, true);
      if (!applied && this.session.dirtyCount) this.pendingMetadataRefresh = true;
      return applied;
    }).catch((error: unknown) => this.reportCompositionError(error)).finally(() => {
      this.metadataRefreshQueued = false;
      if (this.pendingMetadataRefresh && !this.session.dirtyCount) this.scheduleMetadataRefresh();
    });
  }

  private renderContinuStatusBar(): void {
    const display = this.lastDisplay;
    if (!display || (!display.filterActive && !display.orderActive) || !this.contentEl) return;

    const bar = this.contentEl.createDiv({ cls: "feuillets-continu-bar" });
    const left = bar.createDiv({ cls: "feuillets-continu-bar-left" });

    if (display.orderActive) {
      const orderBtn = left.createEl("button", {
        type: "button",
        cls: "feuillets-continu-pill feuillets-continu-pill-order",
        attr: { "aria-label": t("scrivenings.order.tooltip") },
      });
      const iconEl = orderBtn.createSpan({ cls: "feuillets-continu-pill-icon" });
      setIcon(iconEl, "calendar");
      orderBtn.createSpan({
        text: t(display.order === "date-asc" ? "scrivenings.order.badgeAsc" : "scrivenings.order.badgeDesc"),
      });
      orderBtn.addEventListener("click", (event) => this.openOrderMenu(event));
    }

    if (display.filterActive) {
      const prefs = readContinuPreferences(
        this.plugin.app,
        this.plugin.settings,
        this._compileScope,
      );
      const summary = formatContinuFilterSummary(
        display.criteria,
        prefs.saved,
        (value) => projectSheetStatusValue(this.plugin.settings, prefs.projectRoot, value),
      );
      const filterBtn = left.createEl("button", {
        type: "button",
        cls: "feuillets-continu-pill feuillets-continu-pill-filter",
        attr: { "aria-label": t("scrivenings.filter.tooltip") },
      });
      const iconEl = filterBtn.createSpan({ cls: "feuillets-continu-pill-icon" });
      setIcon(iconEl, "list-filter");
      filterBtn.createSpan({ text: summary || t("scrivenings.filter.tooltip") });
      filterBtn.addEventListener("click", (event) => this.openFilterMenu(event));
    }

    const right = bar.createDiv({ cls: "feuillets-continu-bar-right" });
    right.createSpan({
      cls: "feuillets-continu-count",
      text: t("scrivenings.filter.count", {
        shown: String(display.files.length),
        total: String(display.baseFiles.length),
      }),
    });
    if (!display.filterActive) return;
    const resetBtn = right.createEl("button", {
      type: "button",
      cls: "feuillets-continu-reset",
      text: t("binder.filter.reset"),
    });
    resetBtn.addEventListener("click", () => {
      void this.resetDisplayControls();
    });
  }

  private renderFilteredEmptyState(): void {
    const display = this.lastDisplay;
    if (!display || !this.contentEl) return;
    const empty = this.contentEl.createDiv({ cls: "feuillets-continu-empty" });
    empty.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const menu = new Menu();
      this.addDisplayMenuItems(menu, event);
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle(t("binder.filter.reset"))
          .setIcon("filter-x")
          .onClick(() => {
            void this.resetDisplayControls();
          }),
      );
      this.showMenuAt(menu, event);
    });
    const iconEl = empty.createDiv({ cls: "feuillets-continu-empty-icon" });
    setIcon(iconEl, "list-filter");
    empty.createEl("h3", { cls: "feuillets-continu-empty-title", text: t("scrivenings.filter.emptyTitle") });
    empty.createEl("p", { cls: "feuillets-continu-empty-hint", text: t("scrivenings.filter.emptyHint") });
    const actions = empty.createDiv({ cls: "feuillets-continu-empty-actions" });
    const modifyBtn = actions.createEl("button", {
      type: "button",
      text: t("scrivenings.filter.modify"),
    });
    modifyBtn.addEventListener("click", (event) => this.openFilterMenu(event));
    const resetBtn = actions.createEl("button", {
      type: "button",
      cls: "mod-cta",
      text: t("binder.filter.reset"),
    });
    resetBtn.addEventListener("click", () => {
      void this.resetDisplayControls();
    });
  }

  private resolveContinuousWorkspaceFolder(): { ok: true; folder: TFolder | null } | { ok: false } {
    if (!this._compileScope) return { ok: false };

    const projectRootPath = normalizePath(this._compileScope.projectRoot);
    const projectRoot = this.app.vault.getAbstractFileByPath(projectRootPath);
    if (!(projectRoot instanceof TFolder)) return { ok: false };

    if (this._compileScope.type === "folder") {
      const folderPath = normalizePath(this._compileScope.path);
      const targetFolder = this.app.vault.getAbstractFileByPath(folderPath);
      if (!(targetFolder instanceof TFolder)) return { ok: false };

      const inProject = folderPath === projectRootPath || folderPath.startsWith(`${projectRootPath}/`);
      if (!inProject) return { ok: false };

      return { ok: true, folder: targetFolder };
    }

    if (this._compileScope.type === "project") {
      return { ok: true, folder: projectRoot };
    }

    if (this._compileScope.type === "file" || this._compileScope.type === "selection") {
      const binderWorkspace = typeof this.plugin.getWorkspaceFolder === "function"
        ? this.plugin.getWorkspaceFolder()
        : null;
      return { ok: true, folder: binderWorkspace };
    }

    return { ok: false };
  }

  private mountEditor(): void {
    const document = this.session.document;
    if (!document || !this.contentEl) return;

    this.contentEl.empty();
    const hasBar = Boolean(this.lastDisplay && (this.lastDisplay.filterActive || this.lastDisplay.orderActive));
    if (typeof this.contentEl.toggleClass === "function") this.contentEl.toggleClass("feuillets-continu-has-bar", hasBar);
    else this.contentEl.classList?.toggle("feuillets-continu-has-bar", hasBar);
    this.renderContinuStatusBar();
    if (this.lastDisplay?.filterActive && this.lastDisplay.files.length === 0) {
      this.renderFilteredEmptyState();
      return;
    }

    const host = this.contentEl.createDiv({ cls: "markdown-source-view mod-cm6 feuillets-scrivenings-view" });

    const imageExtensions = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "bmp"]);
    const imageResolver: ScriveningsImageResolver = (target, _kind, compositeOffset) => {
      if (target.length === 0 || /^https?:\/\//i.test(target)) return /^https?:\/\//i.test(target) ? target : null;
      const segment = segmentAt(document, compositeOffset);
      if (!segment) return null;
      const candidates = [target];
      try {
        const decoded = decodeURIComponent(target);
        if (decoded !== target) candidates.push(decoded);
      } catch {
        return null;
      }
      for (const candidate of candidates) {
        const imageFile = this.plugin.app.metadataCache.getFirstLinkpathDest(candidate, segment.file.path);
        if (!(imageFile instanceof TFile) || !imageExtensions.has(imageFile.extension.toLowerCase())) continue;
        return this.plugin.app.vault.getResourcePath(imageFile);
      }
      return null;
    };

    let projectFolder: TFolder | null = null;
    if (this._compileScope?.projectRoot) {
      const root = this.plugin.app.vault.getAbstractFileByPath(normalizePath(this._compileScope.projectRoot));
      if (root instanceof TFolder) {
        projectFolder = root;
      }
    }

    const citationFiles = document.segments.map((segment) => segment.file);

    let referencePath: string | null = document.segments[0]?.path ?? null;
    const extensions = [
      EditorViewCtorTyped.scrollHandler.of((_view, range) => this.handleFocusScroll(range.head)),
      createCrossReferenceExtension(this.plugin.app, () => this.plugin.settings,
        (file) => this.plugin.readCrossReferenceContent?.(file) ?? this.plugin.app.vault.read(file),
        () => this._compileScope && this.session.document ? { scope: this._compileScope, document: this.session.document,
          isDirty: (path) => this.isCrossReferenceFileDirty(path) } : null,
        () => this.plugin.getWorkspaceFolder?.() ?? null),
      createScriveningsCitationExtension(
        scriveningsBoundariesField,
        this.plugin.app,
        () => this.plugin.settings,
        citationFiles,
        projectFolder
          ? {
              document,
              projectRoot: projectFolder,
              getHost: () => this.plugin.cslCitationHost ?? null,
            }
          : undefined
      ),
      ...createScriveningsExtensions(imageResolver, (offset) => {
        const segment = segmentAt(this.session.document ?? document, offset);
        return segment ? { app: this.plugin.app, sourcePath: segment.file.path } : null;
      }),
      ...(this.plugin.formattingMarks?.extension({
        boundaries: (state) => (state.field(scriveningsBoundariesField, false) as number[] | undefined) ?? [],
        paragraphEndLookup: (view) => {
          const boundaries = (view.state.field(scriveningsBoundariesField, false) as number[] | undefined) ?? [];
          return scriveningsParagraphEndLookup(view.state.doc, boundaries, view.visibleRanges);
        },
      }) ?? []),
      ...createScriveningsEnterTypographyExtension(this.plugin.settings),
      ...createLiveTypographyExtension(() => this.plugin.settings, (state, from, to) => {
        const boundaries = (state.field(scriveningsBoundariesField, false) as number[] | undefined) ?? [];
        return typographySegmentContext(state, boundaries, from, to);
      }),
      scriveningsChangeListener((changes) => this.handleEditorChanges(changes)),
      EditorViewCtorTyped.updateListener.of((update) => {
        if (!update.selectionSet && !update.docChanged) return;
        if (update.selectionSet) this.plugin.notifyContinuSelectionChanged?.(this);
        else this.plugin.updateSelectionStatusBar?.();
        const path = this.getReferenceFile()?.path ?? null;
        if (path === referencePath) return;
        referencePath = path;
        this.plugin.notifyReferenceContextChanged?.();
      }),
      createScriveningsCopyExtension((from, to) => this.clipboardTextForRange(from, to)),
      ...(this.grammarChecker?.extensions() ?? []),
      // LOT 1.4 (§33) : Continu possède son propre EditorState — jamais
      // `registerEditorExtension()` — ces deux extensions sont donc montées
      // ICI, pas dans `scriveningsExtensions` (cm-scrivenings.ts), qui reste
      // partagée sans callback propre à une instance. Même moteur de
      // décoration/double-clic que le MarkdownView natif (cm-annotation-
      // highlighter.ts) : jamais un second système d'annotation.
      annotationHighlightField,
      annotationDoubleClickExtension((id, target) => this.plugin.openScriveningsAnnotation?.(this, id, target)),
      createCitekeyTriggerExtension((view, range, triggerType) => {
        const doc = this.session.document;
        if (!doc) return;

        const segment = resolveCitekeySegment(doc, range);
        if (!segment) return;

        const wsResolution = this.resolveContinuousWorkspaceFolder();
        if (!wsResolution.ok) return;

        void this.plugin.openCitekeyPicker?.(
          view,
          range,
          segment.file,
          wsResolution.folder,
          triggerType,
        );
      }),
    ];

    const state = EditorStateTyped.create({ doc: document.text, extensions });
    this.cm = new EditorViewCtorTyped({ state, parent: host });
    this.installContextMenuListener();
    this.grammarChecker?.reset();
    this.grammarChecker?.request();

    setScriveningsDecorations(
      this.cm,
      document,
      (file) => shortTitleFor(this.plugin.app, file) || file.basename,
      // §11 du micro-chantier finition Continu : rôle déjà connu de
      // Feuillets (`roleOfFile`, services/folder-structure.ts) — jamais un
      // second système de rôles, jamais déduit du nom de fichier ici.
      (file) => roleOfFile(this.plugin.app, this.plugin.settings, file)
    );
  }

  /** Clipboard text for the composite range `[from, to)`: the selection plus
   * the Markdown title of each segment it reaches (see
   * services/scrivenings-clipboard.ts). Shared by the context menu and the
   * `copy` event so both produce the same text. Titles come from
   * `createScriveningsClipboardRules` (services/scrivenings-clipboard-source.ts),
   * shared with the Binder "Copy contents" action. */
  clipboardTextForRange(from: number, to: number): string | null {
    const document = this.session.document;
    if (!document) return null;
    return buildScriveningsRangeClipboardText(this.plugin.app, this.plugin.settings, this._compileScope, document, from, to);
  }

  /** Référence STABLE du listener effectivement enregistré — jamais
   * `.bind(this)` inline (une nouvelle fonction à chaque appel empêcherait
   * `removeEventListener` de jamais retrouver le même listener). `null`
   * tant qu'aucun listener n'est installé. */
  private boundContextMenuHandler: ((event: MouseEvent) => void) | null = null;

  /** LOT 1.4 (§3, §6) : le clic droit dans Continu doit ouvrir le Menu
   * Obsidian construit par Feuillets — jamais le menu natif Electron/macOS,
   * jamais une tentative de modifier ce dernier. Sans hook plugin
   * (`showScriveningsContextMenu` absent, ex. tests avec un plugin minimal),
   * ce listener ne fait STRICTEMENT rien : le comportement natif Electron
   * reste intercepté nulle part, exactement comme avant ce lot. */
  private handleContextMenuEvent(event: MouseEvent): void {
    if (!this.plugin.showScriveningsContextMenu) return;
    event.preventDefault();
    event.stopPropagation();
    this.plugin.showScriveningsContextMenu(this, event);
  }

  private installContextMenuListener(): void {
    this.boundContextMenuHandler = (event: MouseEvent) => this.handleContextMenuEvent(event);
    this.cm?.dom.addEventListener("contextmenu", this.boundContextMenuHandler);
  }

  private destroyEditor(): void {
    this.focusRequestId++;
    this.focusScroll = null;
    this.grammarChecker?.destroy();
    // Un seul listener à la fois (§6) : toujours retiré AVANT destroy(),
    // qu'il ait ou non été effectivement appelé depuis le montage — jamais
    // deux instances vivantes en même temps lors d'une recomposition
    // (destroyEditor()/mountEditor() s'enchaînent dans openScope()).
    if (this.boundContextMenuHandler) {
      this.cm?.dom.removeEventListener("contextmenu", this.boundContextMenuHandler);
      this.boundContextMenuHandler = null;
    }
    this.cm?.destroy();
    this.cm = null;
    this.plugin.updateSelectionStatusBar?.();
  }

  /** Reçoit les changements composites convertis par `scriveningsChangeListener`
   * (frappe, Undo/Redo — même extension `history()` — voir cm-scrivenings.ts) :
   * les redistribue à la session (sauvegarde différée par fichier), puis ne
   * recalcule que le compte des segments RÉELLEMENT touchés (§6/§7 du lot
   * 2B.2, PERFORMANCE) avant de rafraîchir la barre d'état Feuillets — les
   * statistiques du groupe n'ont plus AUCUN affichage local sous l'éditeur
   * (§8, décision produit définitive) : `getGroupStats()` reste la seule
   * source, lue par main.ts#updateStatusBar(). Jamais `workspace.editor-change`
   * ici : ce custom EditorView n'est pas un Editor Obsidian, cet événement
   * ne se déclenche jamais pour lui — seul ce callback direct informe la
   * status bar (§7 du lot). */
  private handleEditorChanges(changes: readonly ScriveningsChange[]): void {
    const result = this.session.handleChanges(changes);
    if (!result || result.touchedPaths.length === 0) return;
    notifyCrossReferenceEditors(this.plugin.app, CROSS_REFERENCE_DEBOUNCE_MS, result.touchedPaths);

    this.wordCounts = updateScriveningsWordCounts(result.document, result.touchedPaths, this.wordCounts);
    void this.plugin.updateStatusBar?.();
    // LOT 3 — pont Continu → Preview : uniquement pour une modification
    // ACCEPTÉE (le boundary guard a déjà rejeté toute frappe illégitime en
    // amont, avant même d'atteindre ce callback — voir handleChanges() et
    // scriveningsBoundaryGuard, utils/cm-scrivenings.ts). N'attend ni le
    // disque, ni la sauvegarde différée, ne déclenche aucun rendu ici.
    this.plugin.notifyContinuDocumentChanged?.(result.touchedPaths);
    this.grammarChecker?.requestTouched(result.touchedPaths);
  }

  /* ========================= Composition (§2 et §4) ===================
   * La composition affichée par Continu N'EST RIEN d'autre que les segments
   * réellement chargés dans `session.document` — jamais un modèle « dossier
   * moins fichier X » mémorisé à part. Toute modification manuelle
   * reconstruit un scope `selection` de fichiers concrets à partir des
   * chemins ACTUELLEMENT affichés, puis laisse `resolveCompileScopeFiles()`
   * (via `openScope`) remettre les fichiers dans l'ordre canonique du
   * Binder — jamais de duplication d'ordre ici. */

  /** Chemins réels actuellement chargés, dans l'ordre du document composite
   * — vide tant qu'aucun scope n'est chargé (Continu peut rester ouvert
   * avec 0 feuillet, voir toggleMember). */
  getMemberPaths(): readonly string[] {
    return this.session.document ? this.session.document.segments.map((s) => s.path) : [];
  }

  hasMember(path: string): boolean {
    return this.getMemberPaths().includes(path);
  }

  /** LOT 3 — pont Continu → Preview : le corps VIVANT actuellement affiché
   * pour `path` dans Continu (voir PreviewView.readFileForPreview, qui
   * recompose `frontmatter disque + ce corps`). Jamais le frontmatter,
   * jamais une mutation, jamais un flush, jamais de changement de dirty
   * state — une simple lecture de `session.document.segments`. `null` si
   * aucun scope n'est chargé ou si `path` n'appartient pas à la composition
   * actuelle. */
  getLiveBody(path: string): string | null {
    const segment = this.session.document?.segments.find((s) => s.path === path);
    return segment ? segment.body : null;
  }

  /**
   * Ajoute/retire `path` de la composition affichée. Sérialisé via
   * `mutationQueue` (§4) : deux appels rapides s'exécutent STRICTEMENT dans
   * leur ordre d'arrivée, jamais en course — chacun part de la composition
   * REVUE APRÈS résolution du précédent, jamais d'un instantané capturé
   * avant. Retourne `false` sans rien changer si aucun scope n'est encore
   * ouvert, ou si `openScope()` a été bloqué par la sécurité anti-perte du
   * §3 (dirty restant après flush) — dans ce dernier cas, une notice a déjà
   * été émise par la session ; on complète avec un message dédié à la
   * composition.
   */
  toggleMember(path: string): Promise<boolean> {
    return this.enqueueMutation(() => this.performToggleMember(path)).catch((error: unknown) => this.reportCompositionError(error));
  }

  private async performToggleMember(path: string): Promise<boolean> {
    if (!this._compileScope) return false;

    const current = this.getMemberPaths();
    const next = current.includes(path) ? current.filter((p) => p !== path) : [...current, path];
    // Aucun doublon possible : `current` vient de segments déjà uniques
    // (un fichier composite par chemin), et `path` n'est ajouté que s'il
    // n'y figurait pas déjà.
    const scope = createSelectionScope(this._compileScope.projectRoot, next);

    const applied = await this.recomposeScope(scope);
    if (!applied) new Notice(t("scrivenings.compositionBlocked"));
    return applied;
  }

  /**
   * Ajoute EN LOT une plage de chemins à la composition affichée, sans
   * jamais retirer un membre déjà présent — micro-correctif "typographie
   * après toggle + Maj+clic en Continu" (§5) : Maj+clic dans un Continu
   * existant doit ajouter toute une plage Binder en UNE SEULE recomposition,
   * jamais un `toggleMember()` par fichier (qui retirerait à tort les
   * chemins déjà membres croisés par la plage). Sérialisé via la MÊME
   * `mutationQueue` que `toggleMember`/`collapseToSingleMember` : jamais de
   * course entre ces trois opérations.
   */
  addMembers(paths: readonly string[]): Promise<boolean> {
    return this.enqueueMutation(() => this.performAddMembers(paths)).catch((error: unknown) => this.reportCompositionError(error));
  }

  private async performAddMembers(paths: readonly string[]): Promise<boolean> {
    if (!this._compileScope) return false;

    const current = this.getMemberPaths();
    const currentSet = new Set(current);
    // Dédoublonne ET ignore les chemins déjà membres — `next` ne retire
    // jamais rien : seuls des chemins ABSENTS de `current` peuvent y
    // apparaître en plus.
    const additions: string[] = [];
    const seen = new Set<string>();
    for (const path of paths) {
      if (currentSet.has(path) || seen.has(path)) continue;
      seen.add(path);
      additions.push(path);
    }
    if (additions.length === 0) return true;

    const next = [...current, ...additions];
    const scope = createSelectionScope(this._compileScope.projectRoot, next);

    const applied = await this.recomposeScope(scope);
    if (!applied) new Notice(t("scrivenings.compositionBlocked"));
    return applied;
  }

  /**
   * Cas spécial "2 membres → 1" (§9-10 du micro-lot delta "bascule Markdown
   * ↔ Continu") : retirer `removingPath` d'un Continu qui n'en contient que
   * DEUX ferait tomber la composition à un seul segment — un Continu à un
   * seul feuillet n'a plus de sens, la MÊME leaf redevient alors le
   * MarkdownView de l'unique fichier restant. Jamais un `toggleMember()`
   * suivi d'un Continu reconstruit à 1 segment intermédiaire, jamais une
   * autre leaf. Sérialisé via `mutationQueue`, la même file que
   * `toggleMember` : jamais de course entre les deux.
   *
   * Retourne `false` sans RIEN changer (leaf, session, document, scope
   * conservés à l'identique, aucune frappe locale perdue) si :
   * - le document n'a pas exactement ces deux membres ;
   * - `session.flush()` laisse un fichier dirty (conflit externe ou erreur
   *   d'écriture — même sécurité anti-perte que `openScope`, §3 du lot 2B.2).
   */
  collapseToSingleMember(removingPath: string): Promise<boolean> {
    return this.enqueueMutation(() => this.performCollapseToSingleMember(removingPath)).catch((error: unknown) => this.reportCompositionError(error));
  }

  private async performCollapseToSingleMember(removingPath: string): Promise<boolean> {
    const document = this.session.document;
    if (!document) return false;

    const members = this.getMemberPaths();
    if (members.length !== 2 || !members.includes(removingPath)) return false;

    const remainingPath = members.find((p) => p !== removingPath);
    const remainingSegment = remainingPath ? document.segments.find((s) => s.path === remainingPath) : undefined;
    if (!remainingSegment) return false;

    await this.session.flush();
    if (this.session.dirtyCount > 0) return false;

    // L'ouverture d'un vrai fichier sur CETTE leaf fait basculer Obsidian
    // vers le MarkdownView correspondant (setViewState interne) — cette
    // instance de ScriveningsView devient obsolète, son onClose() (déjà
    // défini plus haut : flush + destroy session/éditeur) est appelé par
    // Obsidian lui-même pendant ce changement de vue, jamais besoin de le
    // dupliquer ici.
    await this.leaf.openFile(remainingSegment.file, { active: true });
    this.plugin.app.workspace.setActiveLeaf(this.leaf, { focus: true });
    return true;
  }

  /**
   * LOT FINAL Binder ↔ Continu, §4 : ouvre `path` SEUL, dans CETTE MÊME
   * leaf — jamais une nouvelle leaf, jamais un Continu reconstruit à 1
   * segment. Contrairement à `collapseToSingleMember` (réservée au cas
   * précis "2 membres → 1"), `openSingleMember` ne regarde PAS la
   * composition actuelle : c'est l'unique chemin du clic simple sur une
   * ligne fichier du Binder pendant que Continu est actif (§3 du lot),
   * quelle que soit la taille du groupe (2 comme 20) et que `path` en soit
   * membre ou non — l'invariant du lot est "1 fichier sélectionné →
   * MarkdownView", jamais conditionné à l'appartenance préalable.
   * Sérialisée via `mutationQueue`, la même file que les autres mutations
   * de composition : jamais de course avec un Maj+clic ou un Cmd/Ctrl+clic
   * concurrent.
   */
  openSingleMember(path: string): Promise<boolean> {
    return this.enqueueMutation(() => this.performOpenSingleMember(path)).catch((error: unknown) => this.reportCompositionError(error));
  }

  /** Cœur PRIVÉ, appelé aussi bien par `openSingleMember` (public, mis en
   * file) que par `performSetMembers` ci-dessous quand une résolution à un
   * seul chemin doit rouvrir ce même fichier — jamais depuis
   * `performSetMembers` via la méthode PUBLIQUE `openSingleMember`, ce qui
   * chaînerait une seconde entrée sur `mutationQueue` en attente de la
   * première déjà en cours d'exécution (interblocage). */
  private async performOpenSingleMember(path: string): Promise<boolean> {
    const file = this.plugin.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;

    await this.session.flush();
    if (this.session.dirtyCount > 0) {
      // Conflit/erreur d'écriture : la notice a déjà été émise par
      // ScriveningsSession.saveSegment() pendant flush() — même sécurité
      // anti-perte que openScope/collapseToSingleMember, aucune notice
      // supplémentaire ici.
      return false;
    }

    // Capturé AVANT la transition : cette instance de ScriveningsView
    // devient obsolète dès `leaf.openFile()` (voir plus bas), mais ses
    // champs restent lisibles — capturer explicitement évite toute
    // dépendance à cet artefact.
    const projectRoot = this._compileScope?.projectRoot;

    // Même mécanisme que collapseToSingleMember : ouvrir un vrai fichier
    // sur CETTE leaf fait basculer Obsidian vers le MarkdownView
    // correspondant, cette instance devient obsolète (onClose() déjà géré
    // par Obsidian lui-même), jamais besoin de le dupliquer ici.
    await this.leaf.openFile(file, { active: true });
    this.plugin.app.workspace.setActiveLeaf(this.leaf, { focus: true });

    // LOT 3 — pont Continu → Preview : 2+ fichiers → 1 fichier donne le
    // MÊME Preview, reposé sur un fileScope mono-fichier — createFileScope,
    // jamais un second résolveur de scope ici.
    if (projectRoot) {
      void this.plugin.syncExistingPreviewScope?.(createFileScope(projectRoot, path), null);
    }
    return true;
  }

  /**
   * LOT FINAL, §6 : remplace la composition affichée par EXACTEMENT les
   * chemins fournis — jamais un ajout (`addMembers`) ni un toggle unitaire
   * (`toggleMember`) répétés : Maj+clic (plage pouvant s'agrandir ET se
   * réduire, §5/§7) et Cmd/Ctrl+clic (toggle individuel, §8) passent tous
   * les deux par cette seule méthode désormais, en UNE seule recomposition.
   * Sérialisée via `mutationQueue`, la même file que les autres mutations.
   *
   * Résolution (§6) :
   * - dédoublonnée, l'ordre final vient de `resolveCompileScopeFiles` (via
   *   `openScope`), jamais de l'ordre reçu ici ;
   * - 0 chemin résolu → refuse, conserve la composition actuelle
   *   (jamais de Continu vide construit depuis cette méthode) ;
   * - 1 chemin → ouvre CE fichier seul dans la même leaf, chemin sécurisé
   *   partagé avec `openSingleMember` (jamais un Continu à 1 segment) ;
   * - 2+ chemins → `openScope()` d'un scope `selection`, avec la même
   *   protection anti-perte dirty/conflit que toutes les autres mutations.
   */
  setMembers(paths: readonly string[]): Promise<boolean> {
    return this.enqueueMutation(() => this.performSetMembers(paths)).catch((error: unknown) => this.reportCompositionError(error));
  }

  private async performSetMembers(paths: readonly string[]): Promise<boolean> {
    if (!this._compileScope) return false;

    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const path of paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      deduped.push(path);
    }
    if (deduped.length === 0) return false;

    if (deduped.length === 1) {
      return this.performOpenSingleMember(deduped[0]);
    }

    const scope = createSelectionScope(this._compileScope.projectRoot, deduped);
    const applied = await this.recomposeScope(scope);
    if (!applied) new Notice(t("scrivenings.compositionBlocked"));
    return applied;
  }

  /* ============================ Statistiques (§6) ===================== */

  getGroupStats(): ScriveningsStats {
    if (!this.session.document) return { fileCount: 0, wordCount: 0 };
    return scriveningsStatsFromCounts(this.session.document, this.wordCounts);
  }

  /** Reads the live selection and unsaved bodies without touching group statistics. */
  getSelectedWordCount(): number | null {
    const selection = this.cm?.state.selection.main;
    const document = this.session.document;
    if (!document || !selection || selection.from === selection.to) return null;
    return countScriveningsSelectionWords(document, selection.from, selection.to);
  }

  /* ====================== Ancre de défilement (LOT 2B.1) ==================
   * Simples adaptateurs autour de utils/cm-scrivenings-scroll.ts : toute la
   * géométrie (position document, segment visible, progression, position
   * cible) vit dans ce module pur et testable — rien n'est recalculé ici.
   * Aucun listener de scroll pour l'instant : voir le lot 2B.2. */

  /** Élément DOM réellement défilé de Continu, ou `null` si aucun scope
   * n'est chargé (CodeMirror pas encore monté). */
  getScrollElement(): HTMLElement | null {
    return this.cm?.scrollDOM ?? null;
  }

  /** Feuillet actuellement visible et progression verticale dans ce
   * feuillet — `null` si aucun scope n'est chargé. */
  getScrollAnchor(): ScriveningsScrollAnchor | null {
    if (!this.cm || !this.session.document) return null;
    const cm = this.cm;
    const document = this.session.document;
    const anchor = getScriveningsScrollAnchor(cm, document);
    const top = scriveningsViewportTop(cm);
    if (cm.scrollDOM.clientHeight <= 0) return anchor;
    const reference = top + cm.scrollDOM.clientHeight / 3;
    const block = cm.elementAtHeight(reference);
    const location = compositeOffsetToLocation(document, block.from);
    if (!location || !(block.bottom > block.top)) return anchor;
    const prefix = (location.segment.frontmatter + location.segment.body.slice(0, location.offset)).split("\n");
    const visibleStart = block.top >= top;
    return {
      path: location.segment.path,
      progress: scriveningsSegmentProgress(cm, location.segment, top),
      block: {
        line: prefix.length - 1,
        col: prefix[prefix.length - 1].length,
        progress: visibleStart ? 0 : Math.min(1, Math.max(0, (reference - block.top) / (block.bottom - block.top))),
        viewportRatio: visibleStart ? (block.top - top) / cm.scrollDOM.clientHeight : 1 / 3,
      },
    };
  }

  /** Replace le viewport de Continu sur `path` à `progress` (borné) — jamais
   * de curseur déplacé, jamais de transaction document, jamais de dirty
   * state. Sans effet si `path` n'appartient pas au scope actuellement
   * chargé, ou si aucun scope n'est chargé. */
  async scrollToAnchor(path: string, progress: number, block?: ScriveningsScrollAnchor["block"]): Promise<void> {
    if (!this.cm || !this.session.document) return;
    const cm = this.cm;
    const document = this.session.document;
    const segment = document.segments.find((item) => item.path === path);
    if (block && segment) {
      const offset = offsetForLineCol(segment.frontmatter + segment.body, block.line, block.col) - segment.frontmatter.length;
      const position = locationToCompositeOffset(document, path, Math.max(0, Math.min(segment.body.length, offset)));
      if (position === null) return;
      const line = cm.lineBlockAt(position);
      const height = line.top + block.progress * (line.bottom - line.top) - block.viewportRatio * cm.scrollDOM.clientHeight;
      const target = Math.max(0, Math.min(cm.scrollDOM.scrollHeight - cm.scrollDOM.clientHeight,
        cm.scrollDOM.scrollTop + height - scriveningsViewportTop(cm)));
      if (Math.abs(cm.scrollDOM.scrollTop - target) >= 1) cm.scrollDOM.scrollTop = target;
    } else {
      scrollScriveningsToAnchor(cm, document, path, progress);
    }
    await new Promise<void>((resolve) => cm.requestMeasure({ read: () => null, write: () => resolve() }));
  }

  /* ================ LOT « clic Preview → Continu » (§10-16) ==============
   * Navigation SEULEMENT : ne modifie jamais le texte, ne change jamais le
   * scope, ne sauvegarde rien, ne marque rien dirty, ne crée aucune leaf,
   * ne déplace aucun fichier. */

  /** Place the caret using the live composite body and the file's current
   * frontmatter. Native nearest-edge scrolling reveals it only if needed. */
  async focusSourcePosition(path: string, position: { line: number; ch: number }, isCurrent?: () => boolean): Promise<boolean> {
    const requestId = ++this.focusRequestId;
    const cm = this.cm;
    const document = this.session.document;
    const file = document?.segments.find((segment) => segment.path === path)?.file;
    if (!document || !cm || !file) return false;

    const raw = await this.app.vault.cachedRead(file);
    if (requestId !== this.focusRequestId || cm !== this.cm || document !== this.session.document || isCurrent?.() === false) return false;
    const segment = document.segments.find((item) => item.path === path);
    if (!segment) return false;
    const { frontmatter } = splitFrontmatter(raw);
    // Source virtuelle JAMAIS écrite : sert uniquement à convertir une
    // position exprimée dans les coordonnées du FICHIER COMPLET (frontmatter
    // inclus, voir realSectionsFor/preview-view.ts) vers un offset dans le
    // corps composite.
    const virtualSource = frontmatter + segment.body;
    const fullOffset = offsetForLineCol(virtualSource, position.line, position.ch);
    const bodyOffset = Math.max(0, Math.min(fullOffset - frontmatter.length, segment.body.length));

    // Réutilise les offsets déjà stockés dans ScriveningsSegment (via
    // locationToCompositeOffset, services/scrivenings-document.ts) — jamais
    // une recomposition manuelle en concaténant les fichiers.
    const compositeOffset = locationToCompositeOffset(document, path, bodyOffset);
    if (compositeOffset === null) return false;

    // Le curseur SEUL : jamais de sélection du paragraphe entier — même
    // grammaire que le clic historique Preview → Markdown
    // (openPreviewBlockInEditor, preview-view.ts).
    cm.dispatch({
      selection: { anchor: compositeOffset, head: compositeOffset },
      effects: EditorViewCtorTyped.scrollIntoView(compositeOffset, { y: "nearest", yMargin: 0, xMargin: 0 }),
    });
    this.focusScroll = { position: compositeOffset, state: cm.state,
      isCurrent: () => requestId === this.focusRequestId && cm === this.cm && document === this.session.document && isCurrent?.() !== false };
    cm.focus();
    // CodeMirror applies the scroll effect during measurement, after dispatch returns.
    await new Promise<void>((resolve) => cm.requestMeasure({ read: () => null, write: () => resolve() }));
    return true;
  }

  private handleFocusScroll(position: number): boolean {
    const scroll = this.focusScroll;
    if (!scroll) return false;
    this.focusScroll = null;
    // A subsequent editor transaction owns its own scroll effect.
    if (scroll.position !== position || scroll.state !== this.cm?.state) return false;
    return !scroll.isCurrent();
  }

  /* ===================== Typographie de l'hôte (§7) ===================
   * Réapplique explicitement les classes body pilotées par main.ts, APRÈS
   * qu'une transition Markdown → Continu ait activé cette leaf — sans
   * dépendre du fait que `active-leaf-change` se soit déclenché avec un
   * contexte déjà reconnu (voir openScopeInContinuOnLeaf ci-dessous : le
   * scope existe désormais AVANT l'activation, mais un rappel explicite
   * reste le moyen le plus direct de garantir la réapplication). Aucune
   * règle CSS ni valeur typographique ici — seulement un relais vers les
   * hooks optionnels du plugin hôte. */
  refreshHostTypography(): void {
    this.plugin.applyLiveTypoClasses?.();
    this.plugin.applyIndentClass?.();
  }

  /* ==================== Menu contextuel Continu (LOT 1.4) ================= */

  /** Segment ACTUELLEMENT chargé pour `path`, ou `null` — lecture fraîche à
   * chaque appel (jamais une copie figée) : c'est exactement la fonction
   * attendue par `ScriveningsSegmentEditorAdapter` (voir main.ts
   * #showScriveningsContextMenu) pour rester à jour après ses propres
   * dispatches. */
  getSegmentByPath(path: string): ScriveningsSegment | null {
    return this.session.document?.segments.find((s) => s.path === path) ?? null;
  }

  isCrossReferenceFileDirty(path: string): boolean {
    return this.session.isDirty(path);
  }

  /** Resolves the current selection through the existing composite source map. */
  resolveCursorEditorContext(): ScriveningsEditorContext | null {
    const document = this.session.document;
    if (!this.cm || !document) return null;
    const main = this.cm.state.selection.main;
    const location = compositeOffsetToLocation(document, main.from);
    const end = compositeOffsetToLocation(document, main.to);
    if (!location || !end || location.segment.path !== end.segment.path) return null;
    return { file: location.segment.file, segment: location.segment, compositeOffset: main.from,
      bodyOffset: location.offset, fileOffset: location.segment.frontmatter.length + location.offset };
  }

  /**
   * Résout le contexte d'un clic droit (§7-9 du contrat) : le segment visé,
   * les trois systèmes de coordonnées équivalents, et — AVANT tout —
   * applique la règle de curseur/sélection attendue : une sélection non vide
   * qui CONTIENT le point cliqué est conservée telle quelle ; sinon le caret
   * est placé à la position du clic AVANT de construire les actions du menu
   * (§9 — jamais de sélection effondrée simplement parce que le menu s'ouvre
   * dessus). Réutilise `compositeOffsetToLocation` (services/scrivenings-
   * document.ts) : aucun calcul DOM de segment ici.
   *
   * `null` si CodeMirror n'est pas monté, si aucun document n'est chargé, ou
   * si le clic ne résout à aucune position valide.
   */
  resolveEditorContext(clientX: number, clientY: number): ScriveningsEditorContext | null {
    const document = this.session.document;
    if (!this.cm || !document) return null;

    const pos = this.cm.posAtCoords({ x: clientX, y: clientY });
    if (pos === null) return null;

    const main = this.cm.state.selection.main;
    const from = Math.min(main.from, main.to);
    const to = Math.max(main.from, main.to);
    const withinSelection = !main.empty && pos >= from && pos <= to;
    if (!withinSelection) {
      this.cm.dispatch({ selection: { anchor: pos, head: pos } });
    }

    const location = compositeOffsetToLocation(document, pos);
    if (!location) return null;

    return {
      file: location.segment.file,
      segment: location.segment,
      compositeOffset: pos,
      bodyOffset: location.offset,
      fileOffset: location.segment.frontmatter.length + location.offset,
    };
  }

  /* ==================== Annotations dans Continu (LOT 1.4) ================= */

  /**
   * Recharge et projette les décorations d'annotation sur le composite
   * (§32-36 du contrat) — même moteur que le MarkdownView natif
   * (`applyAnnotationHighlights`, cm-annotation-highlighter.ts), jamais un
   * second système. Pour CHAQUE segment du scope actuel : ses annotations
   * sont résolues (`resolveAnnotation`) contre son contenu ACTUEL
   * (frontmatter + body VIVANT de CodeMirror, jamais relu depuis le disque —
   * §35), puis converties en offsets composites :
   *
   *   bodyStart/bodyEnd = resolved.start/end - segment.frontmatter.length
   *   compositeStart/compositeEnd = segment.from + bodyStart/bodyEnd
   *
   * Une annotation non résolue, ou dont la plage résolue tombe dans le
   * frontmatter ou dépasse le body, n'est JAMAIS dessinée (§34).
   */
  async refreshAnnotationHighlights(): Promise<void> {
    const document = this.session.document;
    const editor = this.cm;
    if (!editor || !document) return;

    let store: Awaited<ReturnType<typeof loadAnnotations>>;
    try {
      store = await loadAnnotations(this.plugin.app, this.plugin.settings);
    } catch {
      if (this.cm === editor) applyAnnotationHighlights(editor, []);
      return;
    }

    if (this.cm !== editor || this.session.document !== document) return;
    const inputs: AnnotationHighlightInput[] = [];
    for (const segment of document.segments) {
      const relPath = toManuscriptRelativePath(this.plugin.app, this.plugin.settings, segment.file);
      if (relPath === null) continue;
      const list = annotationsForFile(store, relPath);
      if (list.length === 0) continue;

      const fullContent = segment.frontmatter + segment.body;
      for (const annotation of list) {
        const resolved = resolveAnnotation(annotation, fullContent);
        if (!resolved) continue; // non résolue : jamais devinée (§34)

        const bodyStart = resolved.start - segment.frontmatter.length;
        const bodyEnd = resolved.end - segment.frontmatter.length;
        if (bodyStart < 0 || bodyEnd > segment.body.length || bodyEnd <= bodyStart) continue; // jamais le YAML, jamais hors segment

        inputs.push({
          id: annotation.id,
          color: annotation.color,
          style: annotation.style ?? "highlight",
          range: { start: segment.from + bodyStart, end: segment.from + bodyEnd },
        });
      }
    }

    applyAnnotationHighlights(editor, inputs);
  }
}

/**
 * Ouvre ou révèle l'onglet Continu. Une ScriveningsView déjà ouverte est
 * réutilisée plutôt que dupliquée — même patron que `activatePreviewView`
 * (preview-view.ts). Une leaf révélée peut rester DIFFÉRÉE (Obsidian ≥ 1.7) :
 * son `.view` est alors un simple placeholder tant que `loadIfDeferred()`
 * n'a pas été appelé.
 */
export async function activateScriveningsView(app: App): Promise<WorkspaceLeaf | null> {
  const { workspace } = app;
  let leaf: WorkspaceLeaf | null = null;
  const leaves = workspace.getLeavesOfType(VIEW_SCRIVENINGS);

  if (leaves.length > 0) {
    leaf = leaves[0];
  } else {
    leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_SCRIVENINGS, active: true, state: { scope: null } });
  }

  if (leaf?.isDeferred) await leaf.loadIfDeferred();
  if (leaf) void workspace.revealLeaf(leaf);
  return leaf;
}

interface OpenScopeView {
  openScope(scope: CompileScope, display?: ContinuDisplayChange): Promise<boolean>;
  /** Voir ScriveningsView.refreshHostTypography — optionnel : les tests
   * peuvent passer une fausse vue sans cette méthode. */
  refreshHostTypography?: () => void;
}

/** Garde de type sans `instanceof` — même patron que `isScopeableView`
 * (preview-view.ts) : reconnaît la vraie vue par sa surface publique plutôt
 * que par sa classe, ce qui la rend testable avec un faux `WorkspaceLeaf`
 * sans monter un vrai CodeMirror. */
function isOpenScopeView(view: unknown): view is OpenScopeView {
  return (
    typeof view === "object" &&
    view !== null &&
    "openScope" in view &&
    typeof view.openScope === "function"
  );
}

/**
 * Helper unique pour récupérer ou créer Continu, lui transmettre une portée
 * CompileScope explicite, révéler sa leaf et lui rendre le focus. N'écrit et
 * ne crée jamais de fichier composite : `openScope()` ne fait que recharger
 * le document en mémoire (voir ScriveningsView.openScope ci-dessus).
 */
export async function openScopeInContinu(app: App, scope: CompileScope, display?: ContinuDisplayChange): Promise<WorkspaceLeaf | null> {
  const leaf = await activateScriveningsView(app);
  const view = leaf?.view;
  if (isOpenScopeView(view)) {
    try {
      if (await view.openScope(scope, display) === false) return null;
    } catch (error) {
      console.error("Feuillets: Continu", error);
      new Notice(t("scrivenings.displayError"));
      return null;
    }
  }
  if (leaf) app.workspace.setActiveLeaf(leaf, { focus: true });
  // §7-8 du micro-correctif "focus binder + 2→1 + typographie same-leaf" :
  // même réapplication explicite des classes body typographiques que le
  // chemin same-leaf ci-dessous, après activation — jamais avant qu'elle
  // ait eu lieu.
  if (isOpenScopeView(view)) view.refreshHostTypography?.();
  return leaf;
}

/** Bug fix "open folder in Continu with no note open": a leaf's built-in
 * empty view (Obsidian's own placeholder, `getViewType() === "empty"`) is
 * just as safely replaceable as a MarkdownView — it holds no file, no
 * unsaved state, nothing a promotion to Continu could ever clobber. Every
 * other view (Board, Preview, Recherche, Canvas, PDF, another plugin's
 * view…) stays strictly off-limits: a folder click in the Binder must never
 * overwrite a view that could be showing something the user cares about.
 * No `instanceof` for the empty case — Obsidian exposes no public
 * `EmptyView` class to import — only the same public `getViewType()`
 * surface already used by `isOpenScopeView` below. */
function canReplaceWithContinu(view: WorkspaceLeaf["view"]): boolean {
  if (view instanceof MarkdownView) return true;
  return view !== null && "getViewType" in view && view.getViewType() === "empty";
}

/**
 * Transforme EN PLACE une leaf centrale remplaçable en Continu — jamais une
 * nouvelle leaf (jamais `getLeaf("tab")`/`getLeaf("split")`). Distinct de
 * `openScopeInContinu` ci-dessus (onglet Continu UNIQUE du plugin, révélé ou
 * créé) : utilisé par la promotion automatique Maj+clic du micro-lot delta
 * "bascule Markdown ↔ Continu" ET par le clic sur un dossier du Binder
 * lorsque la leaf centrale ne contient aucune note ouverte (bug confirmé :
 * une leaf vide n'est pas un `MarkdownView` et était rejetée avant même
 * `setViewState`), qui ciblent tous deux la MÊME leaf de travail choisie par
 * l'appelant (voir feuillets-view.ts). Revérifie strictement, via
 * `canReplaceWithContinu`, que `leaf.view` est bien remplaçable — Markdown
 * OU vue vide Obsidian, jamais autre chose — avant toute transformation :
 * l'appelant l'a peut-être déjà vérifié, mais ce helper ne fait jamais
 * confiance à distance : rien n'est modifié si ce n'est pas le cas.
 *
 * `setViewState` reste le SEUL mécanisme employé pour changer la vue —
 * jamais de copie manuelle du texte du MarkdownView vers le Vault : le
 * fichier reste sur disque tel quel (déjà sauvegardé par Obsidian comme
 * n'importe quel MarkdownView), `openScope()` reconstruit le texte affiché
 * à partir des vrais fichiers (voir ScriveningsView.openScope), jamais
 * depuis l'éditeur qui disparaît (une leaf vide n'a de toute façon aucun
 * texte à préserver).
 */
export async function openScopeInContinuOnLeaf(app: App, leaf: WorkspaceLeaf, scope: CompileScope): Promise<boolean> {
  if (!canReplaceWithContinu(leaf.view)) return false;

  // §6 du micro-correctif "focus binder + 2→1 + typographie same-leaf" :
  // `active: false` ici, et non `true` — monter la vue comme active AVANT
  // que son scope existe peut déclencher "active-leaf-change" pendant que
  // `compileScope` vaut encore `null` (isActiveFileInProject() ne reconnaît
  // pas encore ce contexte), ce qui retire à tort les classes body
  // typographiques (feuillets-justify-live, feuillets-line-height,
  // feuillets-text-width, feuillets-indent). L'activation finale n'a lieu
  // qu'après un scope RÉELLEMENT chargé, voir setActiveLeaf plus bas.
  await leaf.setViewState({ type: VIEW_SCRIVENINGS, active: false, state: { scope: null } });
  if (leaf.isDeferred) await leaf.loadIfDeferred();

  const view = leaf.view;
  if (!isOpenScopeView(view)) return false;
  const applied = await view.openScope(scope);
  if (!applied) return false;

  app.workspace.setActiveLeaf(leaf, { focus: true });
  // §7-8 : même réapplication explicite des classes body typographiques que
  // le chemin historique `openScopeInContinu` ci-dessus — après activation,
  // jamais avant.
  view.refreshHostTypography?.();
  void app.workspace.revealLeaf(leaf);
  return true;
}
