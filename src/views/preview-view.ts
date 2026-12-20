import { editorialTemplate, resolveEditorialDocument } from "../services/editorial-document.js";
import { manuscriptPathIsProtected } from "../services/folder-structure.js";
import { legacyFieldsFromV2 } from "../services/export-templates-custom.js";
import { previewEditorScrollEffect, showEditorCorrespondence, type CursorEditorView, type EditorCursorChange } from "../services/editor-cursor-tracking.js";
import { lineColToOffset, offsetToLineCol } from "../utils/scrivenings-editor-adapter.js";
import { parseFootnotes } from "../utils/footnotes.js";
import {
  compileScopesEqual,
  createProjectScope,
  createFileScope,
  createFolderScope,
  resolveCompileScopeFiles,
  type CompileScope,
} from "../services/compile-scope.js";
import { ItemView, MarkdownView, Menu, Notice, TFile, TFolder, normalizePath, setIcon, setTooltip, type App, type WorkspaceLeaf } from "obsidian";
import { VIEW_PREVIEW } from "../constants.js";
import type { ScriveningsScrollAnchor } from "../utils/cm-scrivenings-scroll.js";
import { resolveExportTemplate, updateTemplateTitlePage } from "../services/export-templates-custom.js";
import { paginateManuscript, paginateManuscriptCooperatively } from "../services/export-pdf.js";
import { fullPageCoverFor, resolveCoverImage } from "../services/full-page-cover.js";
import { shouldGenerateGenericTitlePage } from "../services/export-template-v2.js";
import { composeDocumentMedia, renderManuscriptHtml, renderManuscriptHtmlWithFrontPages, FRONT_PAGE_CSS } from "../services/export-render.js";
import type { ExportRenderSegment } from "../services/export-render.js";
import { documentLayoutBlocks, DOCUMENT_LAYOUT_EXPORT_CSS, hasRemainingDocumentLayoutMarker } from "../services/document-layout.js";
import { loadLayoutStore, layoutOverridesForFile, relativeLayoutFilePath } from "../services/layout-store.js";
import { applyPandocCitationPreview } from "../services/pandoc-citation-preview.js";
import type { CslCitationHost } from "../services/csl-citation-host.js";
import {
  applyNativeCslToStaticRender,
  createStaticDocumentId,
  CITATION_RENDER_CSS,
  type StaticCslSource,
} from "../services/pandoc-citation-static-csl.js";
import { resolveWorkspaceCitationResources } from "../services/workspace-citations.js";
import { resolveDocumentCitationStyle } from "../services/document-citation-style.js";
import { templateToCss, titleRoleCss } from "../utils/export-templates.js";
import { activePresetConfig, compile, effectiveComposition, joinCompiledSegments, resolvedFileTitleMarkdown } from "../services/compile-export.js";
import { footnotePrefixFor, renamespaceCompiledFootnotes, renumberCompiledFootnotes } from "../utils/compile-text.js";
import { selectedContentVariant, type ContentVariant } from "../services/content-variants.js";
import {
  currentExportDerivation,
  resolvePublicationSelection,
  runExportWorkflow,
  type ExportWorkflowPlugin,
} from "../services/export-workflow.js";
import { depthOf, flattenFiles, getOrderedChildren, isFrontMatter, roleOfFile, roleOfFolder } from "../services/folder-structure.js";
import { editFrontmatter, compiledTitleFor, fmOf, shortTitleFor, splitFrontmatter, stripFrontmatter } from "../services/frontmatter.js";
import { readTitleRoleValue, setTitleRoleValue } from "../utils/title-roles.js";
import { countWords } from "../utils/core.js";
import { promptText } from "../ui/basic-modals.js";
import { buildLayoutDirectiveMenu, promptCustomImageWidthPct } from "../ui/layout-directive-menu.js";
import { LayoutDirectiveModal } from "../ui/layout-directive-modal.js";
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
  type DocumentLayoutValues,
} from "../services/document-layout-actions.js";
import { getLocale, t } from "../i18n/index.js";
import { compositionCrossReferencePlan, applySourceCrossReferenceReplacements, type CrossReferenceCompositionSource } from "../services/cross-reference-composition.js";
import { createCrossReferenceDetectionSession, crossReferenceBoundaryScope } from "../services/cross-reference-context.js";
import { hasPandocCrossReferenceSyntax } from "../services/cross-reference-pandoc.js";
import type { CrossReferenceReplacement } from "../services/cross-reference-render.js";
import { mountTemplatePreview } from "../ui/template-preview.js";
import { frontTitleCandidates } from "../ui/first-page-panel.js";
import {
  applyBlockSourceMarkers,
  applyPreviewFootnotePositions,
  applySingleFileBlockSourceMarkers,
  applySourceMarkers,
  collectPreviewFootnotePositions,
  markManuscript,
  markSegments,
  previewLayoutBlockElement,
  resolvePreviewLayoutTarget,
  SOURCE_BLOCK_PATH_ATTR,
  SOURCE_END_COL_ATTR,
  SOURCE_END_LINE_ATTR,
  SOURCE_PATH_ATTR,
  SOURCE_START_COL_ATTR,
  SOURCE_START_LINE_ATTR,
  type SourceBlockMap,
  type SourceBlockPosition,
} from "./preview-source-map.js";
import { compareTextPositions, indexPreviewText, previewWordAt, showPreviewTextHighlight, type TextPosition } from "./preview-text-sync.js";
import {
  findSourceScroller,
  progressWithinSection,
  scrollableAmount,
  scrollProgress,
  scrollTopForProgress,
  scrollTopWithinSection,
  SCROLL_SYNC_EPSILON_PX,
  SCROLL_SYNC_SUSPEND_MS,
  type ScrollSection,
} from "./preview-scroll-sync.js";

type PreviewCompileSegment = ExportRenderSegment & {
  path: string | null;
  crossReferenceReplacements?: readonly CrossReferenceReplacement[];
  sourceContent?: string;
  /** Nombre de blocs de TITRE ARTIFICIEL (titre de scène, éventuel
   * sous-titre) que PreviewView a insérés en tête de `text`, avant le corps
   * réel du feuillet — jamais deviné : c'est PreviewView qui les a générés
   * (voir sceneTitleMarkdown/partFileTitleMarkdown), donc lui seul le sait
   * avec certitude. Sert au repérage de bloc pour le clic Aperçu → éditeur
   * (voir preview-source-map.ts, applyBlockSourceMarkers). Absent (ou
   * recalculé via titleLeadingSkipFor) pour les segments issus de compile(),
   * qui ne portent pas cette information. */
  titleBlockCount?: number;
};

type PreviewCompileResult = {
  outPath: string;
  manuscript: string;
  segments: PreviewCompileSegment[];
};

/** Taille visée de la première passe d'un aperçu de portée longue. */
const PROGRESSIVE_PREVIEW_WORD_TARGET = 35_000;

type PreviewViewSettings = FeuilletsSettings & {
  exportTemplate: string;
  compileFileName?: string;
  activePreset?: number;
  compilePresets?: unknown[];
  manuscriptTitle?: string;
  manuscriptAuthor?: string;
};

/** `updateHeader` : API interne non déclarée dans obsidian.d.ts — même
 * patron que `LeafWithHeaderUpdate` (main.ts) : voir `PreviewView.refreshTabHeader`. */
type PreviewLeafWithHeaderUpdate = WorkspaceLeaf & { updateHeader?: () => void };

/** LOT 3 — surface MINIMALE de Continu (ScriveningsView) réellement
 * consommée par PreviewView, jamais importée comme dépendance runtime
 * (`import type` uniquement, voir cm-scrivenings-scroll.js pour le même
 * patron). `getMemberPaths()` renvoie `readonly string[]` : c'est le type
 * réel exposé par ScriveningsView, une composition affichée ne se modifie
 * jamais depuis l'extérieur. */
export type ContinuSourceView = {
  compileScope: CompileScope | null;
  getMemberPaths(): readonly string[];
  getLiveBody(path: string): string | null;
  getScrollElement(): HTMLElement | null;
  getScrollAnchor(): ScriveningsScrollAnchor | null;
  getSourcePosition?(): { path: string; line: number; ch: number } | null;
  scrollToAnchor(path: string, progress: number, block?: ScriveningsScrollAnchor["block"]): void | Promise<void>;
  openSingleMember(path: string): Promise<boolean>;
  /** Place the caret at an original Markdown source position, reveal it if
   * needed, and focus Continu without changing its document or scope. */
  focusSourcePosition(path: string, position: { line: number; ch: number }, isCurrent?: () => boolean): Promise<boolean>;
};

export type PreviewViewPlugin = {
  settings: PreviewViewSettings;
  getProjectFolder(): TFolder | null;
  getWorkspaceFolder?(): TFolder | null;
  refreshDocumentLayoutPageBreaks?(file: TFile): Promise<void>;
  refreshEditionContext?(): Promise<void>;
  updatePreviewStatusBar?(): void;
  cslCitationHost?: CslCitationHost | null;
  /** Mêmes résolveurs que le Binder : pas de seconde logique de titre. */
  shortTitleFor?(file: TFile): string;
  projectDisplayName?(path: string): string;
  getLeafForOpeningFile?(): WorkspaceLeaf;
  /* Optionnel : la vue reste utilisable avec un plugin minimal (tests),
     mais mémorise ses réglages dès que le vrai plugin est fourni. */
  saveSettings?(): Promise<void>;
  /** Portée d'export de session, partagée avec le Binder et Édition — voir
   * services/export-workflow.ts. */
  activeExportScope?: CompileScope | null;
  activeExportDerivation?: ExportWorkflowPlugin["activeExportDerivation"];
  /** LOT 3 — Continu CENTRAL de travail (main.ts#getCentralContinuView),
   * l'UNIQUE définition réutilisée par PreviewView.linkedContinuView() —
   * jamais une seconde résolution ici. */
  getCentralContinuView?(): ContinuSourceView | null;
  /** LOT 4 — mêmes résolveurs que le Binder (main.ts#compileScopeForFolder/
   * compileScopeForFile) : un dossier/feuillet DANS un ouvrage imbriqué
   * obtient une portée dont projectRoot est cet ouvrage, jamais la racine
   * globale — voir scopeBreadcrumbLevels(), seul consommateur ici. Aucune
   * reconstruction locale de portée avec la racine globale. */
  compileScopeForFolder?(folder: TFolder): CompileScope | null;
  compileScopeForFile?(file: TFile): CompileScope | null;
};

export type ZoomMode = "fit-width" | "fit-page" | "manual";

/** Les QUATRE usages de l'aperçu, avec un rôle strict chacun — aucun ne
 * doit empiéter sur le suivant.
 *
 * `scene` — ÉCRITURE. Le feuillet actif, et rien d'autre : pas de
 *   couverture, pas de page de titre, pas de dédicace, pas de sommaire,
 *   pas de métadonnées, pas de YAML. Le premier bloc rendu est le premier
 *   bloc du fichier, ce qui rend la synchronisation naturelle dès la
 *   première ligne. NE COMPILE PAS : lecture directe puis rendu — seul
 *   mode à s'actualiser tout seul.
 * `chapter` — LECTURE CONTINUE d'un chapitre : toutes ses scènes dans
 *   l'ordre du Binder, titres et séparateurs du gabarit, aucune page
 *   liminaire globale, aucun YAML. Ne compile pas.
 * `part` — LECTURE d'une partie : ses chapitres et leurs scènes, mêmes
 *   règles que `chapter`. Même code d'assemblage, seul le dossier de départ
 *   change. Ne compile pas.
 * `manuscript` — CONTRÔLE ÉDITORIAL : le livre entier via `compile()`,
 *   pages liminaires comprises (couverture, titre, dédicace…), pagination
 *   réelle. Coûteux : actualisation différée et regroupée. C'est le SEUL
 *   mode où l'alignement exact avec une scène est secondaire. */
export type PreviewMode = "scene" | "chapter" | "part" | "manuscript";

type ScrollAnchor = {
  pageIndex: number;
  pageProgress: number;
  scrollTop: number;
  source: ScriveningsScrollAnchor | null;
  block: { path: string; line: number; col: number; progress: number } | null;
};

/** API Obsidian et accès optionnel à CodeMirror pour les décorations. */
type PreviewEditorLike = {
  cm?: CursorEditorView;
  setCursor(pos: TextPosition): void;
  getCursor?(): TextPosition;
  scrollIntoView(range: { from: TextPosition; to: TextPosition }, center?: boolean): void;
  getValue(): string;
};
type PreviewSourceSelection = { path: string; from: TextPosition; to: TextPosition; head: TextPosition };

/** Contenu prêt à paginer, quel que soit le mode qui l'a produit. */
type PreviewSource = {
  fullPageCover?: FullPageCover;
  editorialDocument?: TFile;
  markdown: string;
  segments: PreviewCompileSegment[] | null;
  sourceContent?: string;
  /** Chemin de FICHIER servant de contexte à Obsidian pour résoudre les
   * embeds (`![[image.png]]`) — jamais un chemin de dossier. */
  sourcePath: string;
  title: string;
  /** Sous-titre affiché dans l'en-tête de l'onglet (chemin du feuillet). */
  subtitle: string;
  citationScopeFolderPath: string | null;
  projectRootPath: string;
  crossReferenceTargetScope?: CompileScope;
  contentVariant?: ContentVariant | null;
  hasContentDerivation?: boolean;
  titleBlockCount?: number;
};

/** Actualisation automatique du mode Scène : assez long pour ne pas rendre
 * à chaque frappe, assez court pour suivre l'écriture de près. Ce délai ne
 * déclenche JAMAIS de compilation — seulement le rendu d'un seul fichier. */
const REFRESH_DELAY_MS: Record<PreviewMode, number> = { scene: 400, chapter: 850, part: 850, manuscript: 1500 };

/** LOT 3 — délai de coalescence du rafraîchissement Preview déclenché par
 * une frappe dans Continu (voir PreviewView.onContinuDocumentChanged). Ne
 * déclenche jamais de compilation par frappe : seul le timer est réarmé,
 * `refreshPreview()` réutilise le pipeline EXISTANT à échéance. */
const CONTINU_PREVIEW_REFRESH_MS = 850;

/** État affiché discrètement dans la barre d'outils. */
export type PreviewStatus = "fresh" | "stale" | "rendering" | "error";

const AUTO_OPEN_VISIBLE_DELAY_MS = 300;

/** Paliers proposés par le menu de zoom — assez pour couvrir l'usage, assez
 * peu pour tenir dans un menu qu'on lit d'un coup d'œil. Le zoom continu
 * reste disponible au trackpad (Cmd/Ctrl + molette). */
const ZOOM_STEPS = [75, 100, 125, 150];

/** Éléments à ne JAMAIS détourner d'un clic bloc → éditeur (voir
 * bindPreviewBlockClicks) : liens, contrôles de formulaire, contenu
 * éditable, et toutes les poignées propres à Feuillets (page de titre à
 * rôles) qui gèrent déjà leur propre clic. Sélecteurs simples uniquement
 * (pas de combinateur) — c'est tout ce que `Element.closest` a besoin de
 * comprendre ici. */
const PROTECTED_PREVIEW_CLICK_SELECTOR = [
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "[contenteditable]",
  ".feuillets-preview-title-editable",
  ".feuillets-preview-title-controls",
  ".feuillets-preview-title-page-controls",
  "[data-fp-role]",
  "[data-title-controls]",
].join(", ");

/** Niveau de titre Markdown pour un nœud du Binder, à l'identique de
 * `compile()` : la profondeur du nœud, bornée à [1, 6]. */
function headingLevelOf(depth: number): number {
  return Math.min(Math.max(depth, 1), 6);
}

export function previewZoomModeLabel(mode: ZoomMode): string {
  if (mode === "fit-width") return t("preview.zoom.fitWidth");
  if (mode === "fit-page") return t("preview.zoom.fitPage");
  return t("preview.zoom.manual");
}

// Preview iframe documents do not inherit Obsidian's DOM helpers.
function createFrameElement<K extends keyof HTMLElementTagNameMap>(
  doc: Pick<Document, "createElement">,
  tag: K
): HTMLElementTagNameMap[K] {
  return doc.createElement(tag);
}

/** Surface visuelle de premier niveau dans la pile paginée : une `.pdf-page`
 * en mode normal, ou une feuille physique `.feuillets-sheet` en imposition
 * 2-up. Les `.pdf-page` éventuellement imbriquées ne sont jamais mesurées. */
export function previewNaturalSurface(pages: { firstElementChild: Element | null } | null): HTMLElement | null {
  return pages?.firstElementChild as HTMLElement | null;
}

/** Sous-ensemble de Menu réellement utilisé ici. */
type MenuLike = {
  addItem(cb: (item: MenuItemLike) => void): unknown;
  addSeparator?(): unknown;
  showAtMouseEvent?(e: MouseEvent): unknown;
  showAtPosition?(pos: { x: number; y: number }): unknown;
  hide?(): unknown;
};
export function previewModeLabel(mode: PreviewMode): string {
  return t(`preview.mode.${mode}`);
}

const MODE_ORDER: PreviewMode[] = ["scene", "chapter", "part", "manuscript"];

/** Champs de la première page — définis dans ui/first-page-panel.ts (Phase 3
 * : composant qui les affiche et les édite désormais, monté par Édition →
 * Composition de l'ouvrage) et réexportés ici pour compatibilité de l'API
 * publique de ce module. */
export { previewFirstPageFields } from "../ui/first-page-panel.js";

/** Libellé de statut dépendant du mode : « à actualiser » n'a de sens que
 * là où l'actualisation est manuelle. */
export function previewStatusLabel(status: PreviewStatus, mode: PreviewMode): string {
  if (status === "rendering") return t("preview.status.rendering");
  if (status === "error") return t("preview.status.error");
  if (status === "stale") return t("preview.status.stale", { mode: previewModeLabel(mode) });
  return t("preview.status.fresh", { mode: previewModeLabel(mode) });
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.0;
/** Sensibilité du zoom à la molette/au pincement : `deltaY` est converti en
 * facteur multiplicatif (exponentiel, donc symétrique — un aller-retour
 * revient exactement au point de départ). Réglée pour qu'un cran de molette
 * classique (~100) fasse environ 4 %. */
const ZOOM_WHEEL_SENSITIVITY = 0.0004;
/* Marge de sécurité (px) retranchée à la largeur/hauteur disponibles avant
 * de calculer un zoom "ajuster à la largeur/page" — évite qu'une page
 * pile-poil à la largeur du viewport touche ses bords, et absorbe l'arrondi
 * au centième du facteur de zoom. */
const VIEWPORT_SAFETY_MARGIN = 8;
/** Au-delà de cette fraction du viewport, une cible est jugée « déjà
 * visible » et le suivi ne bouge pas (évite un sautillement permanent). */
const ALREADY_VISIBLE_RATIO = 0.6;
const SCROLL_TARGET_MARGIN_PX = 24;

/** Arrondi au centième INFÉRIEUR — utilisé pour les modes automatiques :
 * `setZoom` arrondit au plus proche, ce qui peut arrondir vers le haut et
 * rendre la page 1 px plus large que l'espace disponible, donc faire
 * apparaître une barre de défilement horizontale que ces modes doivent
 * justement garantir absente. */
function floorToCent(value: number): number {
  return Math.floor(value * 100) / 100;
}

/** Somme des paddings horizontaux réels d'un élément, en px. Retourne 0 si
 * l'environnement n'expose pas getComputedStyle (tests hors navigateur). */
function horizontalPaddingOf(el: HTMLElement): number {
  if (typeof getComputedStyle !== "function") return 0;
  const style = getComputedStyle(el);
  const left = parseFloat(style.paddingLeft || "0");
  const right = parseFloat(style.paddingRight || "0");
  return (Number.isFinite(left) ? left : 0) + (Number.isFinite(right) ? right : 0);
}

/** Somme des paddings verticaux réels d'un élément, en px (voir ci-dessus). */
function verticalPaddingOf(el: HTMLElement): number {
  if (typeof getComputedStyle !== "function") return 0;
  const style = getComputedStyle(el);
  const top = parseFloat(style.paddingTop || "0");
  const bottom = parseFloat(style.paddingBottom || "0");
  return (Number.isFinite(top) ? top : 0) + (Number.isFinite(bottom) ? bottom : 0);
}

/** CSS de gabarit de l'aperçu : UNE seule assemblée, utilisée par les TROIS
 * modes. Extrait en helper nommé précisément pour qu'un mode ne puisse pas
 * recevoir un style différent d'un autre — police, taille, interligne,
 * retrait, espacement, titres, citations et séparateur de scène viennent
 * tous de `templateToCss()`, le générateur partagé avec les exports PDF et
 * EPUB (jamais réécrit à la main ici).
 *
 * La géométrie de la zone de texte est calculée par `paginateManuscript()` :
 * l'aperçu lui transmet les marges du gabarit actif, comme pour ses colonnes.
 * La taille de page reste issue des réglages PDF historiques. */
export function previewTemplateCss(tpl: ResolvedExportTemplate): string {
  return templateToCss(tpl) + FRONT_PAGE_CSS + DOCUMENT_LAYOUT_EXPORT_CSS + "\n" + titleRoleCss(tpl) + "\n" + CITATION_RENDER_CSS;
}


/** Un élément encore présent dans le document ? Répond « oui » quand
 * l'environnement n'expose pas `isConnected` (tests hors navigateur) : mieux
 * vaut conserver une écoute que la perdre à tort. */
function isStillAttached(el: HTMLElement): boolean {
  return typeof el.isConnected === "boolean" ? el.isConnected : true;
}

/** Échappe les guillemets d'un chemin inséré dans un sélecteur d'attribut. */
function escapeAttr(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

/**
 * Vue onglet d'aperçu, en trois usages : Scène, Chapitre, Manuscrit.
 *
 * Structure DOM (voir aussi styles.css) :
 *   contentEl
 *     .feuillets-preview-view (colonne flex)
 *       .feuillets-preview-toolbar
 *       .feuillets-preview-viewport (scrollable — SEULE source de largeur
 *                                     pour les calculs de zoom automatique)
 *         .feuillets-preview-scaled-container (centre l'iframe)
 *           iframe.feuillets-preview-frame (dimensionnée en px par JS)
 *
 * Le zoom est piloté par une SEULE variable CSS
 * (`--feuillets-preview-scale`) posée sur `iframe.contentDocument.documentElement`,
 * appliquée à un UNIQUE wrapper `.feuillets-preview-pages` dans le document
 * de l'iframe (voir ui/template-preview.ts).
 *
 * AUCUN réglage de compilation ne vit ici : format, gabarit, sélection de
 * contenu, pages de titre et notes restent la propriété exclusive du
 * onglet Export des paramètres Feuillets — l'action « Réglages du manuscrit »
 * ne fait que l'ouvrir. Une seule source de vérité.
 */
export class PreviewView extends ItemView {
  plugin: PreviewViewPlugin;

  zoomMode: ZoomMode = "fit-width";
  zoomScale = 1;

  naturalPageWidth: number | null = null;
  naturalPageHeight: number | null = null;
  naturalPagesHeight: number | null = null;

  previewFrame: HTMLIFrameElement | null = null;
  private readonly crossReferenceDetect = createCrossReferenceDetectionSession();
  private watchedCrossReferenceScope?: CompileScope;
  previewViewport: HTMLElement | null = null;
  scaledContainer: HTMLElement | null = null;
  viewEl: HTMLElement | null = null;
  /** Barre volontairement réduite au fil d'Ariane et à quatre commandes
   * (Ouvrir ce feuillet, Actualiser, zoom, Export) — pas de bouton Réglages. */
  breadcrumbEl: HTMLElement | null = null;
  /** Groupe de DROITE : conteneur DOM réel qui englobe Ouvrir ce feuillet,
   * Actualiser, zoom et Export — pour que styles.css puisse leur donner un fond commun
   * (une vraie « capsule ») sans deviner une largeur en CSS. */
  toolbarControlsEl: HTMLElement | null = null;
  zoomLabelEl: HTMLElement | null = null;
  openVisibleEl: HTMLElement | null = null;
  exportBtnEl: HTMLElement | null = null;
  btnBarToggle: HTMLElement | null = null;
  /** Panneau Export : composant extrait (voir ui/export-panel.ts), qui ne
   * connaît ni n'importe PreviewView — seuls des callbacks lui sont
   * transmis. PreviewView continue de décider portée, actualisation et
   * export réel. */
  statusEl: HTMLElement | null = null;
  followedEl: HTMLElement | null = null;
  /** Dernier menu ouvert — pour le refermer sur un double-clic de zoom. */
  private openMenu: MenuLike | null = null;

  /* --- Synchronisation de défilement ---------------------------------
     `syncScroller` est le VRAI élément défilable du panneau source (jamais
     la fenêtre) ; il change avec la feuille active, d'où un écouteur posé
     et retiré à la main plutôt que `registerDomEvent`. */
  syncScroller: HTMLElement | null = null;
  /** Fichier réellement suivi — affiché dans la barre du bas. */
  syncSourcePath: string | null = null;
  /** LOT 3 : "scrivenings" (ancienne recherche DOM dans BoardView, jamais le
   * nouveau Continu CodeMirror) a laissé place à "continu" — voir
   * linkedContinuView() et bindSourcePane(), seule source de cette valeur. */
  private syncKind: "markdown" | "continu" | null = null;
  private syncScrollerCleanup: (() => void) | null = null;
  /** Feuillet explicitement ouvert depuis une portée de lecture. Cette
   * sélection déclenche le suivi sans transformer la portée du rendu. */
  private synchronizedFeuilletPath: string | null = null;
  /* Deux drapeaux DISTINCTS : un défilement que nous provoquons produit un
     événement `scroll` dans le panneau visé ; sans drapeau propre à chaque
     sens, cet écho relancerait immédiatement une correction en retour. */
  private syncingFromEditor = false;
  private syncingFromPreview = false;
  private sourceScrollTop: number | null = null;
  private lastSourceScrollAt = 0;
  private lastPreviewScrollAt = 0;
  private lastEditorCursorRevealAt = 0;
  private textIndex: ReturnType<typeof indexPreviewText> | null = null;
  private displayedSourceBlocks = new Map<string, SourceBlockMap>();
  private verifiedEditorText = new WeakMap<CursorEditorView, { doc: CursorEditorView["state"]["doc"]; raw: string; matches: boolean }>();
  private previewPoint: PreviewSourceSelection | null = null;
  private correspondencePath: string | null = null;
  private correspondenceEditor: CursorEditorView | null = null;
  private correspondenceHandle: { id: number; kind: "frame" | "timeout" } | null = null;
  private revealCorrespondence = false;
  private markdownContextPath: string | null = null;
  private liveEditorPath: string | null = null;
  /** Vrai tant qu'un rendu emprunte `vault.cachedRead` (voir compileForPreview). */
  private cachedReadPatched = false;
  private syncJob: (() => void) | null = null;
  private syncHandle: { id: number; kind: "frame" | "timeout" } | null = null;
  private releaseHandles: Array<{ id: number; kind: "frame" | "timeout" }> = [];
  visibleFeuilletPath: string | null = null;
  private visibleFeuilletHandle: { id: number; kind: "frame" | "timeout" } | null = null;
  private autoOpenVisibleTimer: number | null = null;
  private openVisibleRequestId = 0;
  /** Reçoit l'identifiant de l'ouverture automatique qui initialise
   * l'éditeur. Son premier scroll (toujours vers le haut) ne doit surtout
   * pas être renvoyé vers l'aperçu. */
  private preservingPreviewScrollRequestId: number | null = null;
  /** LOT 3 : ancre reçue par followCompileScope(), appliquée par
   * onFrameLoad() une fois le nouveau rendu réellement chargé — `await
   * setCompileScope()` ne garantit PAS que l'iframe ait fini de charger
   * (l'événement `load` est asynchrone, voir mountTemplatePreview), donc
   * jamais appliquée directement depuis followCompileScope(). */
  private pendingContinuAnchor: ScriveningsScrollAnchor | null = null;

  /** Micro-correctif « lien Continu ↔ Preview » — LIEN EXPLICITE
   * transitoire posé par `openScopeWithPreviewBesideLeaf()` (preview-view.ts)
   * au moment même où cette Preview est ouverte/réutilisée À CÔTÉ d'une
   * leaf de travail Continu précise. État de SESSION uniquement : jamais
   * persisté dans les réglages, jamais un ID de leaf enregistré, ne crée
   * jamais de vue. Ne suffit PAS à lui seul à lier Preview à Continu — voir
   * `linkedContinuView()`, seule décision, qui exige en plus l'égalité
   * structurelle des deux CompileScope. */
  private explicitContinuSource: ContinuSourceView | null = null;

  status: PreviewStatus = "fresh";
  /** Feuillet réellement affiché (modes Scène/Chapitre) — sert d'en-tête
   * d'onglet et évite de re-rendre à l'identique. */
  displayedPath: string | null = null;

  private frameLoaded = false;
  private pendingZoom: { scale: number; mode: ZoomMode } | null = null;
  private resizeObserver: ResizeObserver | null = null;

  /** Micro-correctif « message Preview résiduel » — référence directe au
   * message affiché par `showMessage()` (ex. « Aucun feuillet du projet
   * n'est ouvert »), jamais retrouvée par `querySelector` à chaque rendu.
   * `mountTemplatePreview()` AJOUTE la nouvelle iframe dans
   * `scaledContainer` sans jamais vider ce dernier (seul `showMessage()` le
   * fait) : un message posé par un rendu SANS scope (avant que
   * `setCompileScope()` soit posé) survivait donc, intact, à côté de
   * l'iframe montée par le rendu réussi suivant. Voir `clearPreviewMessage`
   * et son unique site d'appel dans `refreshPreview()`. */
  private previewMessageEl: HTMLElement | null = null;

  private _compileScope: CompileScope | null = null;

  /** LOT 3 — lecture publique du scope actif, nécessaire à
   * main.ts#syncExistingPreviewScope (qui doit repérer le Preview du bon
   * projet SANS passer par cette instance) — même patron que
   * ScriveningsView.compileScope. Écriture toujours privée : voir
   * `_compileScope` ci-dessus, jamais assigné hors de cette classe. */
  get compileScope(): CompileScope | null {
    return this._compileScope;
  }

  /* Dernier chemin CONCRET (dossier ou feuillet) explicitement ouvert dans
     l'Aperçu via setCompileScope(). Repère de NAVIGATION uniquement : il ne
     pilote jamais le contenu, le titre ni l'export, dont CompileScope reste
     l'unique source de vérité. En portée Projet, il permet de réafficher
     « Projet › Dossier › Feuillet » avec Projet actif — sans jamais être
     re-synchronisé sur le fichier actif d'Obsidian. `null` tant qu'aucun
     dossier/feuillet n'a été explicitement ouvert. */
  private lastScopedNav: { type: "file" | "folder"; projectRoot: string; path: string } | null = null;

  /* Jeton de génération : seul le rendu le plus récent a le droit
     d'aboutir — un résultat obsolète ne remplace jamais l'affichage. */
  private refreshGeneration = 0;
  private refreshInFlight = false;
  private rerunRequested = false;
  private renderingImagePaths = new Set<string>();
  private displayedImagePaths = new Set<string>();
  private pendingFrame: HTMLIFrameElement | null = null;
  private refreshTimer: number | null = null;
  /** La passe complète est volontairement différée jusqu'après le `load` de
   * l'iframe provisoire, afin que le navigateur puisse réellement la peindre. */
  private progressivePreviewTimer: number | null = null;
  private closed = false;

  constructor(leaf: WorkspaceLeaf, plugin: PreviewViewPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  async setCompileScope(scope: CompileScope): Promise<void> {
    const preservePosition = this.compileScope !== null && compileScopesEqual(this.compileScope, scope);
    if (!preservePosition) this.clearMarkdownCorrespondence();
    this.openVisibleRequestId++;
    this.preservingPreviewScrollRequestId = null;
    if (this.autoOpenVisibleTimer !== null) {
      window.clearTimeout(this.autoOpenVisibleTimer);
      this.autoOpenVisibleTimer = null;
    }
    /* Une portée nouvellement choisie rend toute passe provisoire ou complète
       en cours caduque immédiatement : son iframe ne peut plus devenir le
       rendu visible de cette Preview. */
    if (this.refreshInFlight || this.progressivePreviewTimer !== null) {
      this.refreshGeneration++;
      this.refreshInFlight = false;
      this.rerunRequested = false;
      this.cancelProgressivePreview();
    }
    this.rememberScopedNavigation(scope);
    this._compileScope = scope;
    this.refreshTabHeader();
    this.updateUI();
    await this.plugin.refreshEditionContext?.();
    await this.refreshPreview(preservePosition);
  }

  /** `updateHeader` : API interne non déclarée dans obsidian.d.ts — même
   * patron (type local + essai silencieux) que `LeafWithHeaderUpdate` /
   * `refreshTabHeaderFor` (main.ts) : un changement de scope change le
   * titre que renvoie `getDisplayText()`, mais Obsidian ne relit ce titre
   * que si l'en-tête de la leaf est explicitement invalidé. Appelée
   * UNIQUEMENT après un changement RÉEL de `_compileScope` (voir
   * `setCompileScope`) — jamais pendant le scroll, une frappe ou un
   * rafraîchissement live sans changement de scope. */
  private refreshTabHeader(): void {
    (this.leaf as PreviewLeafWithHeaderUpdate).updateHeader?.();
  }

  /** Micro-correctif « lien Continu ↔ Preview » — pose (ou retire, `null`)
   * le LIEN EXPLICITE transitoire vers l'instance Continu qui vient
   * d'ouvrir/réutiliser CETTE Preview à côté d'elle (voir
   * `openScopeWithPreviewBesideLeaf`). État de session uniquement — voir
   * `explicitContinuSource`.
   *
   * Cas important couvert ici (§4 du micro-correctif) : la Preview peut
   * déjà afficher exactement le bon scope (donc déjà chargée, `frameLoaded`
   * vrai) au moment où ce lien est posé — sans action supplémentaire, le
   * scroll resterait débranché jusqu'au prochain événement fortuit. On
   * réutilise donc ICI le mécanisme EXISTANT (`bindSourcePane` +
   * `applySourceToPreview`), jamais un rerendu, jamais une recompilation,
   * jamais un nouveau timer. */
  setContinuSource(source: ContinuSourceView | null): void {
    this.explicitContinuSource = source;
    if (this.closed) return;
    if (source) this.clearMarkdownCorrespondence();
    // Réutilise le mécanisme EXISTANT de branchement/détachement — jamais
    // un second cleanup : bindSourcePane() recalcule kind/scroller à partir
    // de linkedContinuView(), qui consulte désormais explicitContinuSource
    // en priorité (voir linkedContinuView ci-dessous).
    this.bindSourcePane();
    if (source && this.frameLoaded && this.syncScrollEnabled && this.linkedContinuView()) {
      this.applySourceToPreview();
    }
  }


  /** LOT 3 — pont Continu → Preview : pose EXACTEMENT le même CompileScope
   * que Continu vient de résoudre (via setCompileScope() EXISTANT, aucun
   * second chemin de compilation), puis, une fois le nouveau rendu
   * RÉELLEMENT chargé (voir onFrameLoad, qui consomme `pendingContinuAnchor`
   * — `await setCompileScope()` seul ne garantit pas que l'iframe ait fini
   * de charger, son événement `load` étant asynchrone), applique `anchor`
   * si fourni. Ne prend jamais le focus, ne déplace jamais la leaf. */
  async followCompileScope(scope: CompileScope, anchor?: ScriveningsScrollAnchor | null): Promise<void> {
    this.pendingContinuAnchor = anchor ?? null;
    await this.setCompileScope(scope);
  }

  /** LOT 3 — pont Continu → Preview : signalée par
   * main.ts#notifyContinuDocumentChanged après une frappe ACCEPTÉE dans
   * Continu. N'attend ni le disque, ni la sauvegarde différée, ne déclenche
   * aucun rendu immédiat — coalesce simplement le timer de rafraîchissement
   * EXISTANT (schedulePreviewRefresh) à ~850 ms, réutilisé tel quel. */
  onContinuDocumentChanged(paths: readonly string[]): void {
    if (this.closed) return;
    const continu = this.linkedContinuView();
    if (!continu) return;
    const members = new Set(continu.getMemberPaths());
    const touched = paths.some((path) => members.has(path));
    if (!touched) return;
    this.setStatus("stale");
    this.schedulePreviewRefresh(CONTINU_PREVIEW_REFRESH_MS);
  }

  /**
   * Mémorise un chemin CONCRET (dossier ou feuillet) explicitement ouvert dans
   * l'Aperçu — repère de NAVIGATION uniquement, jamais une source pour le
   * contenu, le titre ni l'export, dont CompileScope reste l'unique source de
   * vérité. Quand la portée repasse au niveau Projet, ce chemin permet de
   * réafficher « Projet › Dossier › Feuillet » avec Projet actif.
   *
   * Règles :
   *  - scope file  : mémorise le feuillet (projectRoot, chemin, dossier parent).
   *  - scope folder : mémorise le dossier ; il CONSERVE le dernier feuillet
   *    mémorisé si celui-ci appartient réellement à ce dossier, sinon il
   *    remplace la mémoire par le dossier seul.
   *  - scope project / selection : NE TOUCHE RIEN — le passage au Projet garde
   *    le dernier dossier et feuillet affichés ; une sélection n'invente rien.
   */
  private rememberScopedNavigation(scope: CompileScope): void {
    if (scope.type !== "file" && scope.type !== "folder") return;
    if (scope.type === "file") {
      this.lastScopedNav = { type: "file", projectRoot: scope.projectRoot, path: scope.path };
      return;
    }
    // scope folder
    const prev = this.lastScopedNav;
    const keptInFolder =
      prev && prev.type === "file" && prev.projectRoot === scope.projectRoot && prev.path.startsWith(`${scope.path}/`);
    if (keptInFolder) {
      return;
    }
    this.lastScopedNav = { type: "folder", projectRoot: scope.projectRoot, path: scope.path };
  }

  getViewType(): string {
    return VIEW_PREVIEW;
  }

  /** Micro-correctif « titre d'onglet Preview » — quand un CompileScope
   * explicite est posé (folder/project/selection/file, via « Ouvrir avec
   * aperçu »), IL a priorité sur `this.mode` pour le titre : sans cela,
   * l'onglet restait affiché « Aperçu — feuillet » (mode "scene" par
   * défaut) même pour un dossier ou le projet entier, alors que le CONTENU
   * suivait déjà correctement le scope. Pure représentation UI : ne
   * modifie ni `previewMode`, ni le contenu rendu, ni `displayedPath` (qui
   * reste au service de ses mécanismes historiques). */
  getDisplayText(): string {

    // Mode document normal
    const scope = this.compileScope;
    if (scope) {
      if (scope.type === "project") {
        const globalRoot = this.plugin?.getProjectFolder();
        if (globalRoot && scope.projectRoot !== globalRoot.path) {
          const folder = this.app.vault.getAbstractFileByPath(scope.projectRoot);
          const name = folder instanceof TFolder ? folder.name : this.lastPathSegment(scope.projectRoot);
          return t("preview.display.named", { name });
        }
        return t("preview.display.manuscript");
      }
      if (scope.type === "selection") return t("preview.display.selection");
      if (scope.type === "folder") {
        const folder = this.app.vault.getAbstractFileByPath(scope.path);
        const name = folder instanceof TFolder ? folder.name : this.lastPathSegment(scope.path);
        return t("preview.display.named", { name });
      }
      if (scope.type === "file") {
        const file = this.app.vault.getAbstractFileByPath(scope.path);
        const name = file instanceof TFile ? file.basename : this.lastPathSegment(scope.path).replace(/\.md$/i, "");
        return t("preview.display.named", { name });
      }
    }

    if (this.mode === "manuscript") return t("preview.display.manuscript");
    const name = this.displayedPath ? this.displayedPath.split("/").pop() : null;
    return name
      ? t("preview.display.named", { name: name.replace(/\.md$/i, "") })
      : t("preview.display.mode", { mode: previewModeLabel(this.mode).toLowerCase() });
  }

  /** Dernier segment d'un chemin — repli quand le dossier/fichier d'un
   * CompileScope n'est plus résolvable dans le coffre (voir
   * `getDisplayText`). */
  private lastPathSegment(path: string): string {
    return path.split("/").pop() || path;
  }

  getIcon(): string {
    return "eye";
  }

  /* ============================ Mode ================================ */

  get mode(): PreviewMode {
    const mode = this.plugin?.settings?.previewMode;
    return MODE_ORDER.includes(mode as PreviewMode) ? (mode as PreviewMode) : "scene";
  }

  async setMode(mode: PreviewMode): Promise<void> {
    /* Un changement de mode historique ne détruit JAMAIS une portée
       CompileScope déjà établie : la portée est la source de vérité, le mode
       ne sert de repli que lorsqu'aucune portée explicite n'est posée. */
    if (this.mode === mode) return;
    this.clearMarkdownCorrespondence();
    this.openVisibleRequestId++;
    this.preservingPreviewScrollRequestId = null;
    if (this.autoOpenVisibleTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.autoOpenVisibleTimer);
      this.autoOpenVisibleTimer = null;
    }
    const wasSheetMode = this.mode === "scene";
    this.plugin.settings.previewMode = mode;
    await this.plugin.saveSettings?.();
    if (wasSheetMode && mode !== "scene") this.stopContinuousSync(true);
    if (!wasSheetMode && mode !== "scene") this.stopContinuousSync(true);
    if (!wasSheetMode && mode === "scene") this.bindSourcePane();
    this.cancelSceneRefresh();
    this.updateUI();
    await this.refreshPreview(this.compileScope !== null);
  }

  /** Le suivi est actif soit pour la compatibilité de l'ancien mode
   * Feuillet, soit après « Ouvrir ce feuillet » depuis une portée longue.
   *
   * Quand une portée CompileScope est posée, c'est ELLE qui décide, jamais
   * `previewMode` (qui peut valoir n'importe quoi, y compris "scene", pendant
   * qu'un dossier ou le projet est affiché) :
   *  - Dossier/Projet : rendu long — le suivi continu ne démarre qu'après un
   *    « Ouvrir ce feuillet » explicite, exactement comme Chapitre/Partie/
   *    Manuscrit historiques.
   *  - Feuillet : comportement d'un feuillet unique, suivi continu.
   *  - Sélection : inchangé dans ce chantier — repli sur `previewMode`. */
  get syncScrollEnabled(): boolean {
    if (this.linkedContinuView()) return true;
    const scope = this.compileScope;
    if (scope) {
      if (scope.type === "folder" || scope.type === "project") return this.synchronizedFeuilletPath !== null;
      if (scope.type === "file") return true;
    }
    return this.mode === "scene" || this.synchronizedFeuilletPath !== null;
  }

  /** Vrai quand l'aperçu affiche un contenu à défilement long où plusieurs
   * feuillets se succèdent — sert à détecter le feuillet visible pendant le
   * scroll. Une portée CompileScope, quand elle existe, prime sur
   * `previewMode` : Dossier et Projet s'y comportent à l'identique (règle 3),
   * une Sélection ou un Feuillet n'y entrent jamais. Sans portée, comportement
   * historique inchangé (Chapitre/Partie/Manuscrit). */
  private get isLongFormPreview(): boolean {
    const scope = this.compileScope;
    if (scope) return scope.type === "folder" || scope.type === "project";
    return this.mode === "chapter" || this.mode === "part" || this.mode === "manuscript";
  }

  /** Sous-ensemble de `isLongFormPreview` qui déclenche en plus l'ouverture
   * automatique du feuillet visible après l'arrêt du scroll. Historiquement
   * réservé à Partie/Manuscrit (Chapitre ne l'a jamais fait) ; les portées
   * Dossier/Projet en héritent intégralement (règles 2 et 3). */
  private get isAutoOpenPreview(): boolean {
    const scope = this.compileScope;
    if (scope) return scope.type === "folder" || scope.type === "project";
    return this.mode === "part" || this.mode === "manuscript";
  }

  /* ----------------------- Barre masquable --------------------------- */

  get barCollapsed(): boolean {
    return this.plugin?.settings?.previewBarCollapsed === true;
  }

  /**
   * Replie ou déplie la barre. Le mode, le zoom, la synchronisation et — le
   * plus visible — la POSITION DE LECTURE sont conservés : masquer la barre
   * change la hauteur du viewport, ce qui suffirait à faire glisser le
   * texte sous les yeux. On mémorise donc le `scrollTop` et on le repose.
   * Rien n'est re-rendu ni recompilé : c'est un simple changement de classe.
   */
  async toggleBar(): Promise<void> {
    const viewport = this.previewViewport;
    const keptScrollTop = viewport ? viewport.scrollTop : 0;

    this.plugin.settings.previewBarCollapsed = !this.barCollapsed;
    await this.plugin.saveSettings?.();
    this.updateUI();

    if (viewport) viewport.scrollTop = keptScrollTop;
    // Un mode de zoom automatique doit tenir compte de la hauteur gagnée.
    if (this.zoomMode !== "manual") this.recalculateAutoZoom();
    if (viewport) viewport.scrollTop = keptScrollTop;
  }

  /* ============================ Ouverture ============================ */

  async onOpen(): Promise<void> {
    const container = this.contentEl;
    container.empty();

    const view = container.createDiv({ cls: "feuillets-preview-view" });
    this.viewEl = view;

    /* Barre de contexte, réduite à quatre éléments : fil d'Ariane, puis un
       groupe de DROITE — « Ouvrir ce feuillet », « Actualiser », zoom, Export — regroupé
       dans un vrai conteneur DOM (this.toolbarControlsEl) pour que
       styles.css puisse lui donner un fond commun sans largeur devinée.
       Aucun menu « ⋯ », aucun bouton Réglages : ce qui n'est pas du
       contexte de lecture vit dans le panneau Export ou dans l'onglet
       Export des paramètres Feuillets. */
    const toolbar = view.createDiv({ cls: "feuillets-preview-toolbar" });
    this.breadcrumbEl = toolbar.createSpan({ cls: "feuillets-preview-breadcrumb" });

    this.toolbarControlsEl = toolbar.createDiv({ cls: "feuillets-preview-toolbar-controls" });
    this.openVisibleEl = this.iconBtn(this.toolbarControlsEl, "file-edit", t("preview.openVisibleSheet"), () => void this.openVisibleFeuillet());
    this.openVisibleEl.addClass("feuillets-preview-open-visible");
    this.iconBtn(this.toolbarControlsEl, "refresh-cw", t("preview.refreshPreview"), () => void this.refreshPreview());

    /* UN SEUL contrôle de zoom : le pourcentage lui-même. Clic = menu,
       double-clic = retour à 100 %, Cmd/Ctrl + molette dans l'aperçu. */
    this.zoomLabelEl = this.chipBtn(this.toolbarControlsEl, `${Math.round(this.zoomScale * 100)} %`, t("preview.zoom.tooltip"), (e) => this.openZoomMenu(e));
    this.zoomLabelEl.addClass("feuillets-preview-zoom-val");
    this.zoomLabelEl.addEventListener("dblclick", () => this.resetZoom());

    /* Bouton Exporter : APRÈS le zoom, un simple `clickable-icon` — jamais le
       panneau Export (`.feuillets-preview-export` n'existe pas ici). Clic =
       UNIQUEMENT `runExportWorkflow(app, plugin, scope)` avec la portée de CE
       que l'aperçu affiche (compileScope explicite, sinon le mode courant).
       Infobulle = clé i18n d'export existante, pas une nouvelle chaîne. */
    this.exportBtnEl = this.iconBtn(this.toolbarControlsEl, "download", t("project.compilation.exportBtn"), () => void this.exportPreview());

    this.previewViewport = view.createDiv({ cls: "feuillets-preview-viewport" });
    this.scaledContainer = this.previewViewport.createDiv({ cls: "feuillets-preview-scaled-container" });

    /* Écoutes. AUCUNE ne peut déclencher une compilation du manuscrit
       complet : les modes Chapitre/Partie assemblent directement leur
       sous-arbre et le mode Manuscrit reste manuel. */
    this.registerEvent(this.app.workspace.on("editor-change", () => this.onEditorChange()));
    this.registerEvent(this.app.workspace.on("file-open", () => void this.onActiveFileChanged()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => void this.onActiveFileChanged()));

    /* Défilement et zoom : posés sur le VIEWPORT et sur lui seul — rien
       n'est écouté au niveau du document, donc rien ne peut affecter le
       reste d'Obsidian. `passive: false` est indispensable pour pouvoir
       empêcher le zoom global de l'application au Cmd/Ctrl + molette. */
    this.registerDomEvent(this.previewViewport, "scroll", () => this.onPreviewScroll());
    this.registerDomEvent(this.previewViewport, "wheel", (e: WheelEvent) => this.onViewportWheel(e), { passive: false });

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.zoomMode !== "manual") this.recalculateAutoZoom();
      });
      this.resizeObserver.observe(this.previewViewport);
    }

    this.bindSourcePane();
    this.updateUI();
    await this.refreshPreview();
  }

  /* ====================== Politique d'actualisation ==================== */

  private onEditorChange(): void {
    if (this.closed) return;
    const file = this.activeMarkdownView()?.file ?? this.app.workspace.getActiveFile();
    if (!this.isPreviewableFile(file)) return;
    // Une frappe rend de nouveau le tampon vivant plus à jour que le cache.
    this.markdownContextPath = file.path;
    this.liveEditorPath = file.path;
    this.setStatus("stale");
    this.schedulePreviewRefresh();
  }

  private inWatchedCrossReferenceScope(path: string, folder = false): boolean {
    const scope = this.watchedCrossReferenceScope;
    if (!scope) return false;
    const root = this.app.vault.getAbstractFileByPath(scope.projectRoot);
    if (!(root instanceof TFolder) || manuscriptPathIsProtected(root, path)) return false;
    const boundary = scope.type === "folder" ? scope.path : scope.projectRoot;
    return path.startsWith(`${boundary}/`) ||
      (folder && (boundary === path || boundary.startsWith(`${path}/`)));
  }

  onPreviewResourceChanged(path: string, folder: boolean): void {
    if (this.closed) return;
    const matches = (paths: Set<string>): boolean => paths.has(path)
      || (folder && Array.from(paths).some((resource) => resource.startsWith(`${path}/`)));
    if (!matches(this.displayedImagePaths) && !matches(this.renderingImagePaths)) return;
    this.setStatus("stale");
    if (this.refreshInFlight) this.rerunRequested = true;
    else this.schedulePreviewRefresh();
  }

  onCrossReferenceFileChanged(file: TFile | TFolder, oldPath?: string): void {
    if (this.closed) return;
    const folder = file instanceof TFolder;
    if (!folder && file.extension !== "md" && !oldPath?.endsWith(".md")) return;
    if (oldPath) this.crossReferenceDetect.forget(oldPath, folder);
    if (!this.inWatchedCrossReferenceScope(file.path, folder) &&
        !(oldPath && this.inWatchedCrossReferenceScope(oldPath, folder))) return;
    this.setStatus("stale");
    this.schedulePreviewRefresh();
  }

  /** En Feuillet, l'éditeur pilote l'aperçu. En Chapitre/Partie, l'aperçu
   * reste la référence : seul un changement de portée déclenche un rendu. */
  private async onActiveFileChanged(): Promise<void> {
    if (this.closed) return;
    const markdownPath = this.activeMarkdownView()?.file?.path;
    if (markdownPath && markdownPath !== this.markdownContextPath) {
      // Obsidian can report the new path before CodeMirror replaces the document.
      this.markdownContextPath = markdownPath;
      this.liveEditorPath = null;
    }
    /* La feuille suivie change AVANT toute décision de rendu : même si rien
       n'est re-rendu (Chapitre/Manuscrit), le défilement doit désormais
       suivre le bon éditeur. */
    this.bindSourcePane();
    this.updateUI();
    if (markdownPath && markdownPath !== this.correspondencePath) {
      this.clearMarkdownCorrespondence();
      this.correspondencePath = markdownPath;
    }
    this.scheduleMarkdownCorrespondence();

    const scope = this.compileScope;
    if (scope) {
      /* Portée FEUILLET : l'aperçu suit le feuillet actif, exactement comme le
         mode Scène dont elle est l'équivalent explicite (voir syncScrollEnabled,
         « Feuillet : comportement d'un feuillet unique »). Sans cela, une
         portée posée une fois par « Ouvrir avec aperçu » figeait l'aperçu pour
         de bon : cliquer un autre feuillet dans le Binder n'ouvre que le
         fichier, sans jamais reposer de portée, et l'aperçu restait sur le
         feuillet précédent.

         Les portées DOSSIER, PROJET et SÉLECTION ne suivent JAMAIS le fichier
         actif : leur contenu est une étendue explicitement choisie, et y ouvrir
         un feuillet ne doit pas déplacer la lecture en cours (règle 3). */
      if (scope.type === "file") {
        const active = this.app.workspace.getActiveFile();
        if (this.isPreviewableFile(active) && active.path !== scope.path) {
          await this.setCompileScope(this.plugin.compileScopeForFile?.(active) ?? createFileScope(scope.projectRoot, active.path));
        }
      }
      return;
    }

    if (this.mode === "scene") {
      const file = this.app.workspace.getActiveFile();
      const path = file instanceof TFile ? file.path : null;
      if (path === this.displayedPath) return;
      await this.refreshPreview(false);
      return;
    }
    if (this.mode === "chapter" || this.mode === "part") {
      const active = this.app.workspace.getActiveFile();
      const scope = this.scopeForMode(this.mode, active);
      if (scope && scope.path !== this.displayedPath) {
        await this.refreshPreview(false);
        return;
      }
    }
    // Même portée : ouvrir le fichier ne déplace pas la lecture en cours.
  }

  /** LOT 3 : `delay` optionnel — sans argument, comportement historique
   * EXACT (délai selon `this.mode`). Avec un délai explicite (Continu,
   * ~850 ms), le MÊME délai est réutilisé si le scroll suspend
   * temporairement le déclenchement — jamais recalculé depuis `this.mode`
   * dans ce cas, un SEUL timer de refresh réutilisé (`this.refreshTimer`,
   * `cancelSceneRefresh` ci-dessous). */
  private schedulePreviewRefresh(delay?: number): void {
    if (this.closed || typeof window === "undefined") return;
    const effectiveDelay = delay ?? REFRESH_DELAY_MS[this.mode];
    this.cancelSceneRefresh();
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      if (Date.now() - this.lastPreviewScrollAt < SCROLL_SYNC_SUSPEND_MS) {
        this.schedulePreviewRefresh(delay);
        return;
      }
      void this.refreshPreview();
    }, effectiveDelay);
  }

  private cancelSceneRefresh(): void {
    if (this.refreshTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  /* ====================== Sélection du contenu ======================== */

  private isPreviewableFile(file: unknown): file is TFile {
    if (!(file instanceof TFile) || file.extension !== "md") return false;
    const root = this.plugin?.getProjectFolder();
    if (!root) return false;
    if (resolveEditorialDocument(this.app, this.plugin.settings, file.path)) return true;
    return file.path.startsWith(`${root.path}/`) && !manuscriptPathIsProtected(root, file.path);
  }

  /** Dossier Chapitre réel du Binder. Ne transforme jamais un dossier Partie
   * en chapitre par défaut : son absence est une information de hiérarchie. */
  chapterFolderOf(file: unknown): TFolder | null {
    if (!(file instanceof TFile)) return null;
    const settings = this.plugin.settings;
    const root = this.plugin.getProjectFolder();
    if (!root) return null;

    const part = this.partFolderOf(file);
    const boundary = part || root;

    let folder: TFolder | null = file.parent;
    let directChildOfBoundary: TFolder | null = null;
    while (folder && folder.path !== boundary.path) {
      directChildOfBoundary = folder;
      folder = folder.parent;
    }
    if (!folder || folder.path !== boundary.path || !directChildOfBoundary) return null;
    if (isFrontMatter(this.app, settings, directChildOfBoundary)) return null;
    return roleOfFolder(this.app, settings, directChildOfBoundary) === "chapitre"
      ? directChildOfBoundary
      : null;
  }

  /** Portée à afficher : un Chapitre peut être un dossier ou un feuillet
   * unique ; une Partie est nécessairement un dossier Binder. */
  private scopeForMode(mode: "chapter" | "part", file: unknown): TFolder | TFile | null {
    if (!(file instanceof TFile)) return null;
    if (mode === "part") return this.partFolderOf(file);
    return this.chapterFolderOf(file) || (roleOfFile(this.app, this.plugin.settings, file) === "chapitre" ? file : null);
  }

  /* =========== Contenu à jour : tampon vivant plutôt que le disque ========
   * `vault.cachedRead()`/`vault.read()` reflètent le fichier tel qu'Obsidian
   * l'a écrit en cache — avec le retard propre à SON cycle interne
   * d'enregistrement (pas le nôtre : aucun debounce ajouté ici). C'est
   * précisément ce retard qui rendait l'Aperçu « en retard d'une frappe » :
   * la dernière frappe existe déjà dans `MarkdownView.editor.getValue()`
   * avant d'exister dans le cache disque. Quand le feuillet à lire est
   * ACTUELLEMENT ouvert dans un éditeur, on lit donc ce tampon — jamais une
   * écriture, jamais `editor.cm`, jamais d'API privée. Les autres feuillets
   * (non ouverts) gardent `cachedRead()`, inchangé. */

  /** Éditeur Markdown ouvert sur CE fichier précis, s'il en existe un —
   * n'importe lequel des panneaux ouverts, pas seulement le panneau actif :
   * en portée Dossier/Projet, le feuillet en cours d'écriture n'est pas
   * forcément la feuille au focus au moment du rafraîchissement. */
  private editorForFile(file: TFile): PreviewEditorLike | null {
    const active = this.activeMarkdownView();
    if (active?.file === file && active.editor) return active.editor;
    const workspace = this.app.workspace as unknown as {
      getLeavesOfType?(type: string): Array<{ view?: { file?: unknown; editor?: PreviewEditorLike } }>;
    };
    for (const leaf of workspace.getLeavesOfType?.("markdown") || []) {
      const view = leaf?.view;
      if (view?.file instanceof TFile && view.file.path === file.path && typeof view.editor?.getValue === "function") {
        return view.editor;
      }
    }
    return null;
  }

  /** Contenu à utiliser pour LE RENDU de l'Aperçu — trois priorités :
   * 1. LOT 3 — Continu LIÉ (voir linkedContinuView()) : le corps VIVANT de
   *    `file` dans Continu (getLiveBody), recomposé avec le frontmatter
   *    DISQUE courant (splitFrontmatter) — jamais une écriture, jamais un
   *    changement de langue/template/pagination : seule la string Markdown
   *    fournie au pipeline EXISTANT change (voir §9 du lot, barrière
   *    hyphenation).
   * 2. le tampon vivant d'un MarkdownView, quand il est digne de confiance
   *    (liveEditorPath), conservé lorsque le focus passe dans l’Aperçu.
   * 3. `cachedRead()` — repli disque historique inchangé. */
  private async readFileForPreview(
    file: TFile,
    fallbackRead: (file: TFile) => Promise<string> = (f) => this.app.vault.cachedRead(f)
  ): Promise<string> {
    const continu = this.linkedContinuView();
    if (continu) {
      const liveBody = continu.getLiveBody(file.path);
      if (typeof liveBody === "string") {
        const raw = await fallbackRead(file);
        const { frontmatter } = splitFrontmatter(raw);
        return frontmatter + liveBody;
      }
    }
    if (this.liveEditorPath === file.path) {
      const editor = this.editorForFile(file);
      if (editor) return editor.getValue();
    }
    return fallbackRead(file);
  }

  /** Exécute `run` (un appel à `compile()`) avec `vault.cachedRead` posé sur
   * `readFileForPreview` le temps de l'appel, puis restaure IMMÉDIATEMENT la
   * méthode d'origine — `try/finally`, jamais laissée en place. `compile()`
   * (services/compile-export.ts) n'est pas modifié : c'est le SEUL point
   * d'entrée qu'il expose vers le disque (`readBody` n'appelle que
   * `vault.cachedRead`), donc le seul endroit où brancher un tampon vivant
   * sans dupliquer sa pipeline de transformation (typographie, notes,
   * wikiliens) — la dupliquer aurait été la vraie « devinette » interdite.
   * N'affecte JAMAIS un export réel : `exportWithScope`/`exportFile`
   * appellent `compile()` par un chemin totalement séparé, jamais à travers
   * ce wrapper. Ne délégüe à `readFileForPreview` QUE pour un feuillet
   * réellement ouvert dans un éditeur (voir `editorForFile`) — pour tout
   * autre fichier, le comportement de `cachedRead` reste EXACTEMENT le
   * même : aucun effet de bord visible pour un appelant tiers pendant cette
   * fenêtre. */
  private async compileForPreview<T>(run: () => Promise<T>): Promise<T> {
    const vault = this.app.vault;
    /* Réentrance : si un rendu est déjà en train d'emprunter `cachedRead`, ne
       PAS reposer un second patch par-dessus. Le `finally` du plus interne
       restaurerait sinon le wrapper de l'externe au lieu de la méthode
       d'origine, laissant `vault.cachedRead` définitivement enveloppé — une
       fuite qui survit à la fermeture de l'aperçu. */
    if (this.cachedReadPatched) return run();
    const original: (file: TFile) => Promise<string> = vault.cachedRead.bind(vault);
    this.cachedReadPatched = true;
    // `original` explicitement en repli : `vault.cachedRead` DÉSIGNE la
    // version posée ici tant que le patch est en place — s'appuyer sur
    // `this.app.vault.cachedRead` dans le repli rappellerait cette même
    // fonction et boucle indéfiniment sur elle-même (repli implicite = auto-référence).
    vault.cachedRead = (file: TFile) => this.readFileForPreview(file, original);
    try {
      return await run();
    } finally {
      vault.cachedRead = original;
      this.cachedReadPatched = false;
    }
  }

  private previewIsObsolete(generation: number): boolean {
    return this.closed || generation !== this.refreshGeneration || this.rerunRequested;
  }

  /** Assemble le contenu à afficher selon le mode. Renvoie `null` avec un
   * message affiché si le mode ne peut rien montrer. */
  private async collectSource(
    generation: number,
    effectiveScope: CompileScope | null = this.compileScope,
    keepCurrentFrame = false
  ): Promise<PreviewSource | null> {
    const settings = this.plugin.settings;
    const root = this.plugin.getProjectFolder();
    if (!root) {
      if (!keepCurrentFrame) this.showMessage("feuillets-preview-error", t("modal.pdfStyle.selectActiveProject"));
      return null;
    }

    /* Portée CAPTURÉE une seule fois pour toute la durée de ce rendu. La
       relire à chaque étape était une course : `collectSource` traverse
       plusieurs `await`, et un changement de feuillet survenu entre-temps
       (chaque `file-open` en déclenche désormais un) faisait résoudre la
       liste de fichiers avec une portée et compiler avec une AUTRE. */
    const file = this.app.workspace.getActiveFile();
    const implicitDocument = !effectiveScope && this.mode === "scene" && file
      ? resolveEditorialDocument(this.app, settings, file.path) : null;
    const activeScope = effectiveScope ?? (implicitDocument ? createFileScope(root.path, implicitDocument.path) : null);
    const editorialDocument = activeScope?.type === "file"
      ? resolveEditorialDocument(this.app, settings, activeScope.path) : null;
    if (activeScope) {
      const files = resolveCompileScopeFiles(this.app, settings, activeScope);
      if (!files.length) {
        if (!keepCurrentFrame) this.showMessage("feuillets-preview-empty", t("preview.message.emptyScope"));
        return null;
      }
      /* MÊME génération de contenu que l'export : on passe par compile()
         avec la portée CompileScope et { writeOutput: false } — aucun
         fichier n'est posé dans _Sortie, et la page de titre (et les pages
         Front en général) est rendue comme une VRAIE page Front grâce aux
         segments, au lieu d'arriver en texte Markdown brut. Le corps
         réassemblé à la main ici avait ce défaut. */
      let citationScopeFolderPath: string | null = null;
      if (activeScope.type === "file") {
        const file = this.app.vault.getAbstractFileByPath(activeScope.path);
        if (file instanceof TFile && file.parent) {
          citationScopeFolderPath = file.parent.path;
        } else {
          const slashIdx = activeScope.path.lastIndexOf("/");
          citationScopeFolderPath = slashIdx > 0 ? activeScope.path.slice(0, slashIdx) : null;
        }
      } else if (activeScope.type === "folder") {
        citationScopeFolderPath = activeScope.path;
      } else {
        citationScopeFolderPath = null;
      }
      const editorialRootCandidate = this.app.vault.getAbstractFileByPath(activeScope.projectRoot);
      const effectiveEditorialRoot = editorialRootCandidate instanceof TFolder ? editorialRootCandidate : root;
      const publication = editorialDocument
        ? { ok: true as const, contentVariant: null, contentExtraction: null, contentCollection: null }
        : await resolvePublicationSelection(this.app, this.plugin, effectiveEditorialRoot);
      if (this.previewIsObsolete(generation)) return null;
      if (!publication.ok) {
        this.showMessage("feuillets-preview-error", publication.message);
        return null;
      }
      const hasContentDerivation = Boolean(publication.contentExtraction || publication.contentCollection);
      const targetScope = activeScope.type !== "project" && !editorialDocument
        ? this.crossReferenceTargetScopeFor(files[0]?.path ?? null, activeScope.projectRoot) : undefined;
      let result: PreviewCompileResult | null = null;
      result = await this.compileForPreview(() =>
        compile(this.app, settings, null, activeScope, undefined, {
          writeOutput: false,
          crossReferenceDetect: this.crossReferenceDetect,
          crossReferenceTargetScope: targetScope,
          ...(hasContentDerivation
            ? { contentExtraction: publication.contentExtraction, contentCollection: publication.contentCollection }
            : {}),
          ...(!editorialDocument && resolveDocumentCitationStyle(settings, activeScope.projectRoot, citationScopeFolderPath ?? activeScope.projectRoot) === "csl" ? { bibliographyMode: "csl" } : {}),
        })
      );
      if (this.previewIsObsolete(generation)) return null;
      if (!result) {
        if (!keepCurrentFrame) this.showMessage("feuillets-preview-error", t("preview.message.emptyCompilation"));
        return null;
      }
      const firstScene = result.segments?.find((s) => s.path)?.path;
      const source: PreviewSource = {
        markdown: result.manuscript,
        segments: result.segments,
        sourcePath: firstScene || root.path,
        title: editorialDocument?.basename ?? (settings.manuscriptTitle || root.name),
        ...(editorialDocument ? { editorialDocument } : {}),
        subtitle: editorialDocument?.path ?? t("preview.subtitle.scope", { scope: activeScope.type }),
        citationScopeFolderPath,
        projectRootPath: activeScope.projectRoot,
        contentVariant: publication.contentVariant,
        hasContentDerivation,
        ...(activeScope.type === "project" && editorialRootCandidate instanceof TFolder && !hasContentDerivation
          ? { fullPageCover: fullPageCoverFor(settings, root, editorialRootCandidate) }
          : {}),
        crossReferenceTargetScope: targetScope && result.segments.some((segment) =>
          this.usesCrossReferenceContext(segment.sourceContent ?? segment.text)) ? targetScope : undefined,
      };
      return source;
    }

    if (this.mode === "manuscript") {
      const publication = await resolvePublicationSelection(this.app, this.plugin, root);
      if (this.previewIsObsolete(generation)) return null;
      if (!publication.ok) {
        this.showMessage("feuillets-preview-error", publication.message);
        return null;
      }
      const hasContentDerivation = Boolean(publication.contentExtraction || publication.contentCollection);
      let result: PreviewCompileResult | null = null;
      /* L'Aperçu ne doit JAMAIS écrire dans _Sortie : seul le bouton d'export
         explicite a le droit de poser les fichiers de sortie. On compile donc
         en mémoire ({ writeOutput: false }) — le moteur est le même que
         l'export, seuls les effets de bord diffèrent. */
      result = await this.compileForPreview(() =>
        compile(this.app, settings, null, null, undefined, {
          writeOutput: false,
          ...(hasContentDerivation
            ? { contentExtraction: publication.contentExtraction, contentCollection: publication.contentCollection }
            : {}),
          ...(resolveDocumentCitationStyle(settings, root.path) === "csl" ? { bibliographyMode: "csl" } : {}),
        })
      );
      if (this.previewIsObsolete(generation)) return null;
      if (!result) {
        this.showMessage("feuillets-preview-error", t("preview.message.emptyCompilation"));
        return null;
      }
      const firstScene = result.segments?.find((s) => s.path)?.path;
      const source: PreviewSource = {
        markdown: result.manuscript,
        segments: result.segments,
        sourcePath: firstScene || root.path,
        title: settings.manuscriptTitle || root.name,
        subtitle: t("preview.subtitle.completeManuscript"),
        citationScopeFolderPath: null,
        projectRootPath: root.path,
        contentVariant: publication.contentVariant,
        hasContentDerivation,
        ...(!hasContentDerivation ? { fullPageCover: fullPageCoverFor(settings, root) } : {}),
      };
      return source;
    }

    const active = this.app.workspace.getActiveFile();
    if (!this.isPreviewableFile(active)) {
      this.showMessage(
        "feuillets-preview-empty",
        t("preview.message.noOpenSheet")
      );
      return null;
    }

    if (this.mode === "scene") {
      const resolvedScope = typeof this.plugin.compileScopeForFile === "function" ? this.plugin.compileScopeForFile(active) : null;
      const projectRootPath = resolvedScope?.projectRoot ?? root.path;
      const effectiveEditorialCandidate = this.app.vault.getAbstractFileByPath(projectRootPath);
      const effectiveEditorialRoot = effectiveEditorialCandidate instanceof TFolder ? effectiveEditorialCandidate : root;
      const publication = await resolvePublicationSelection(this.app, this.plugin, effectiveEditorialRoot);
      if (this.previewIsObsolete(generation)) return null;
      if (!publication.ok) {
        this.showMessage("feuillets-preview-error", publication.message);
        return null;
      }
      if (publication.contentExtraction || publication.contentCollection) {
        const fileScope = createFileScope(projectRootPath, active.path);
        const result = await this.compileForPreview(() =>
          compile(this.app, settings, null, fileScope, undefined, {
            writeOutput: false,
            contentExtraction: publication.contentExtraction,
            contentCollection: publication.contentCollection,
            ...(resolveDocumentCitationStyle(settings, projectRootPath, active.parent?.path ?? projectRootPath) === "csl" ? { bibliographyMode: "csl" } : {}),
          })
        );
        if (this.previewIsObsolete(generation)) return null;
        if (!result) {
          this.showMessage("feuillets-preview-empty", t("preview.message.emptyCompilation"));
          return null;
        }
        return {
          markdown: result.manuscript,
          segments: result.segments,
          sourcePath: active.path,
          title: this.binderFileTitle(active),
          subtitle: active.path,
          citationScopeFolderPath: active.parent ? active.parent.path : null,
          projectRootPath,
          contentVariant: publication.contentVariant,
          hasContentDerivation: true,
        };
      }
      /* ÉCRITURE : le corps du feuillet, et rien d'autre.
         `stripFrontmatter` est le helper CENTRAL, celui-là même qu'utilise
         la compilation — sans lui, le YAML n'était pas seulement « visible »
         : rendu en Markdown, `---\ntitle: X\n---` produit un <hr> suivi d'un
         TITRE setext <h2>, et `paginateManuscript` force un saut de page
         avant tout h1/h2. Le premier mot du feuillet se retrouvait donc
         page 2 alors que l'éditeur était ligne 1 : c'était LA cause du
         décalage constaté, pas une page de titre. */
      const sourceContent = await this.readFileForPreview(active);
      if (this.previewIsObsolete(generation)) return null;
      const body = stripFrontmatter(sourceContent).trim();
      const title = this.sceneTitleMarkdown(active, 1);
      const source: PreviewSource = {
        markdown: title ? `${title}\n\n${body}` : body,
        /* PAS de segment ici, volontairement : le mode Scène rend le texte
           directement (`renderManuscriptHtml`, branche `else` ci-dessous),
           sans passer par `markManuscript`/`applySourceMarkers` — un test de
           régression (« mode Scène — le feuillet SEUL ») vérifie que le
           Markdown transmis au moteur de rendu est EXACTEMENT `markdown`
           ci-dessus, rien d'ajouté. Conséquence assumée : le clic bloc →
           éditeur (preview-source-map.ts) ne fonctionne pas encore en mode
           Scène — limite explicite de cette première version (voir rapport).
           Sans grand enjeu pratique : en Scène, l'aperçu EST déjà le
           feuillet actif dans l'éditeur. */
        segments: null,
        sourceContent,
        sourcePath: active.path,
        title: this.binderFileTitle(active),
        subtitle: active.path,
        citationScopeFolderPath: active.parent ? active.parent.path : null,
        projectRootPath,
        contentVariant: publication.contentVariant,
        titleBlockCount: title ? title.split("\n\n").length : 0,
      };
      return this.resolveLocalCrossReferences(source, sourceContent);
    }

    // --- Modes Chapitre et Partie ----------------------------------------
    const scope = this.scopeForMode(this.mode, active);
    if (!scope) {
      this.showMessage(
        "feuillets-preview-empty",
        this.mode === "part"
          ? t("preview.message.noPart")
          : t("preview.message.noChapter")
      );
      return null;
    }

    if (scope instanceof TFile) {
      const resolvedScope = typeof this.plugin.compileScopeForFile === "function" ? this.plugin.compileScopeForFile(scope) : null;
      const projectRootPath = resolvedScope?.projectRoot ?? root.path;
      const effectiveEditorialCandidate = this.app.vault.getAbstractFileByPath(projectRootPath);
      const effectiveEditorialRoot = effectiveEditorialCandidate instanceof TFolder ? effectiveEditorialCandidate : root;
      const publication = await resolvePublicationSelection(this.app, this.plugin, effectiveEditorialRoot);
      if (this.previewIsObsolete(generation)) return null;
      if (!publication.ok) {
        this.showMessage("feuillets-preview-error", publication.message);
        return null;
      }
      if (publication.contentExtraction || publication.contentCollection) {
        const result = await this.compileForPreview(() =>
          compile(this.app, settings, null, createFileScope(projectRootPath, scope.path), undefined, {
            writeOutput: false,
            contentExtraction: publication.contentExtraction,
            contentCollection: publication.contentCollection,
            ...(resolveDocumentCitationStyle(settings, projectRootPath, scope.parent?.path ?? projectRootPath) === "csl" ? { bibliographyMode: "csl" } : {}),
          })
        );
        if (this.previewIsObsolete(generation)) return null;
        if (!result) {
          this.showMessage("feuillets-preview-empty", t("preview.message.emptyCompilation"));
          return null;
        }
        return {
          markdown: result.manuscript,
          segments: result.segments,
          sourcePath: scope.path,
          title: this.binderFileTitle(scope),
          subtitle: scope.path,
          citationScopeFolderPath: scope.parent ? scope.parent.path : null,
          projectRootPath,
          contentVariant: publication.contentVariant,
          hasContentDerivation: true,
        };
      }
      const singleSource = await this.collectSingleFileSource(scope);
      singleSource.contentVariant = publication.contentVariant;
      return singleSource;
    }

    const resolvedScope = typeof this.plugin.compileScopeForFolder === "function" ? this.plugin.compileScopeForFolder(scope) : null;
    const projectRootPath = resolvedScope?.projectRoot ?? root.path;
    const effectiveEditorialCandidate = this.app.vault.getAbstractFileByPath(projectRootPath);
    const effectiveEditorialRoot = effectiveEditorialCandidate instanceof TFolder ? effectiveEditorialCandidate : root;
    const publication = await resolvePublicationSelection(this.app, this.plugin, effectiveEditorialRoot);
    if (this.previewIsObsolete(generation)) return null;
    if (!publication.ok) {
      this.showMessage("feuillets-preview-error", publication.message);
      return null;
    }
    if (publication.contentExtraction || publication.contentCollection) {
      const result = await this.compileForPreview(() =>
        compile(this.app, settings, null, createFolderScope(projectRootPath, scope.path), undefined, {
          writeOutput: false,
          contentExtraction: publication.contentExtraction,
          contentCollection: publication.contentCollection,
          ...(resolveDocumentCitationStyle(settings, projectRootPath, scope.path) === "csl" ? { bibliographyMode: "csl" } : {}),
        })
      );
      if (this.previewIsObsolete(generation)) return null;
      if (!result) {
        this.showMessage("feuillets-preview-empty", t("preview.message.emptyCompilation"));
        return null;
      }
      const firstScene = result.segments?.find((seg) => seg.path)?.path;
      return {
        markdown: result.manuscript,
        segments: result.segments,
        sourcePath: firstScene || scope.path,
        title: scope.name,
        subtitle: scope.path,
        citationScopeFolderPath: scope.path,
        projectRootPath,
        contentVariant: publication.contentVariant,
        hasContentDerivation: true,
      };
    }

    const segments = await this.assembleFolder(scope, generation);
    if (this.previewIsObsolete(generation)) return null;
    if (!segments.length) {
      this.showMessage("feuillets-preview-empty", t("preview.message.emptyFolder", { name: scope.name }));
      return null;
    }
    const separator = activePresetConfig(settings).separator || "\n\n";
    const firstScene = segments.find((seg) => seg.path)?.path;
    const source: PreviewSource = {
      markdown: joinCompiledSegments(segments, separator),
      segments,
      sourcePath: firstScene || scope.path,
      title: scope.name,
      subtitle: scope.path,
      citationScopeFolderPath: scope.path,
      projectRootPath,
      contentVariant: publication.contentVariant,
    };
    return this.resolveLocalCrossReferences(source);
  }

  /** Un chapitre peut être stocké dans un seul feuillet : il reste une
   * portée Chapitre valide, sans inventer de scènes enfants. */
  private async collectSingleFileSource(file: TFile): Promise<PreviewSource> {
    const sourceContent = await this.readFileForPreview(file);
    const body = stripFrontmatter(sourceContent).trim();
    const title = this.sceneTitleMarkdown(file, 1);
    const text = title ? `${title}\n\n${body}` : body;
    const resolvedScope = typeof this.plugin.compileScopeForFile === "function" ? this.plugin.compileScopeForFile(file) : null;
    const root = this.plugin.getProjectFolder();
    const projectRootPath = resolvedScope?.projectRoot ?? (root ? root.path : (file.parent ? file.parent.path : file.path));
    const source: PreviewSource = {
      markdown: text,
      segments: [{ path: file.path, text, sourceContent, frontType: null, titleBlockCount: title ? 1 : 0 }],
      sourcePath: file.path,
      title: this.binderFileTitle(file),
      subtitle: file.path,
      citationScopeFolderPath: file.parent ? file.parent.path : null,
      projectRootPath,
    };
    return this.resolveLocalCrossReferences(source);
  }

  private crossReferenceTargetScopeFor(anchorFilePath: string | null, projectRootPath: string): CompileScope {
    const anchorFile = anchorFilePath ? this.app.vault.getAbstractFileByPath(anchorFilePath) : null;
    const isolation = typeof this.plugin.getWorkspaceFolder === "function" ? this.plugin.getWorkspaceFolder() : null;
    const boundaryScope = anchorFile instanceof TFile
      ? crossReferenceBoundaryScope(this.app, this.plugin.settings, anchorFile, isolation)
      : null;
    return boundaryScope ?? createProjectScope(projectRootPath);
  }

  private usesCrossReferenceContext(markdown: string): boolean {
    return markdown.includes("![") || hasPandocCrossReferenceSyntax(markdown);
  }

  /** Local preview modes share compilation resolution while resolving targets
   * in the project/ouvrage boundary context (distinct from partial exports). */
  private async resolveLocalCrossReferences(source: PreviewSource, singleContent?: string): Promise<PreviewSource> {
    const paths = source.segments ? source.segments.flatMap((segment) => segment.path ? [segment.path] : []) : [source.sourcePath];
    const sources: CrossReferenceCompositionSource[] = source.segments
      ? source.segments.flatMap((segment) => segment.path && segment.sourceContent !== undefined ? [{ path: segment.path, content: segment.sourceContent }] : [])
      : singleContent !== undefined ? [{ path: source.sourcePath, content: singleContent }] : [];
    const targetScope = this.crossReferenceTargetScopeFor(paths[0] ?? source.sourcePath, source.projectRootPath);
    if (sources.some(({ content }) => this.usesCrossReferenceContext(content))) source.crossReferenceTargetScope = targetScope;
    const plan = await compositionCrossReferencePlan(
      this.app,
      this.plugin.settings,
      { type: "selection", projectRoot: source.projectRootPath, paths },
      sources,
      getLocale(),
      (file) => this.readFileForPreview(file),
      { targetScope, detect: this.crossReferenceDetect },
    );
    const replacements = plan.replacements;
    if (plan.diagnostics.length) {
      console.warn("Feuillets local preview cross-reference diagnostics", plan.diagnostics);
    }
    for (const snapshot of sources) {
      const fileReplacements = replacements.filter((entry) => entry.sourceFile === snapshot.path);
      if (!fileReplacements.length) continue;
      const body = stripFrontmatter(snapshot.content).trim();
      const renderedBody = stripFrontmatter(applySourceCrossReferenceReplacements(snapshot.content, snapshot.path, fileReplacements)).trim();
      if (source.segments) {
        for (const segment of source.segments) {
          if (segment.path !== snapshot.path || !segment.text.endsWith(body)) continue;
          segment.text = segment.text.slice(0, segment.text.length - body.length) + renderedBody;
          segment.crossReferenceReplacements = fileReplacements;
        }
      } else if (source.markdown.endsWith(body)) {
        source.markdown = source.markdown.slice(0, source.markdown.length - body.length) + renderedBody;
      }
    }
    if (source.segments) {
      if (sources.length > 1) {
        for (const segment of source.segments) {
          if (segment.path) segment.text = renamespaceCompiledFootnotes(segment.text, footnotePrefixFor(segment.path));
        }
        const root = this.plugin.getProjectFolder();
        const editorial = this.app.vault.getAbstractFileByPath(source.projectRootPath);
        if (root && editorial instanceof TFolder && effectiveComposition(this.plugin.settings, root, editorial).footnoteRenumberOnCompile) {
          const texts = renumberCompiledFootnotes(source.segments.map((segment) => segment.text));
          source.segments.forEach((segment, index) => { segment.text = texts[index]; });
        }
      }
      source.markdown = joinCompiledSegments(source.segments, activePresetConfig(this.plugin.settings).separator || "\n\n");
    }
    return source;
  }

  /** Titre d'un feuillet tel que la COMPILATION l'insérerait — donc rien du
   * tout si le preset ne demande pas de titre (`insertSceneTitles`, faux par
   * défaut) ou si le feuillet n'en déclare pas. L'aperçu n'invente jamais un
   * titre que l'export n'aurait pas. */
  private sceneTitleMarkdown(file: TFile, level: number): string | null {
    if (!activePresetConfig(this.plugin.settings).sceneTitles) return null;
    const title = compiledTitleFor(this.app, file);
    return title ? `${"#".repeat(Math.min(level, 6))} ${title}` : null;
  }

  /** Résolution des titres de feuillet en mode Partie. Elle reprend la
   * hiérarchie de la compilation : Markdown déjà écrit, puis YAML, puis
   * Binder pour le titre seul. Les niveaux Markdown font appliquer le CSS
   * du gabarit actif, comme dans le Manuscrit. */
  private partFileTitleMarkdown(file: TFile, body: string, level: number): string | null {
    const preset = activePresetConfig(this.plugin.settings);
    const role = roleOfFile(this.app, this.plugin.settings, file);
    return resolvedFileTitleMarkdown(
      this.app, file, body, role === "scene" ? preset.sceneTitles : preset.chapterTitles, level, this.binderFileTitle(file)
    );
  }

  /**
   * Assemble un dossier du Binder (chapitre OU partie) en segments prêts à
   * rendre. UN SEUL code pour les deux modes : seul le dossier de départ
   * change, jamais les règles.
   *
   * Applique les mêmes règles de présentation que `compile()` (ordre du
   * Binder, titres de dossier selon le preset, feuillets `compile: false`
   * ignorés), restreintes à un sous-arbre — mais SANS rien compiler ni
   * écrire, et sans aucune page liminaire globale : le dossier Front
   * (couverture, page de titre, dédicace, épigraphe) est explicitement
   * exclu, il n'appartient à aucun chapitre ni à aucune partie.
   */
  private async assembleFolder(folder: TFolder, generation = this.refreshGeneration): Promise<PreviewCompileSegment[]> {
    const settings = this.plugin.settings;
    const preset = activePresetConfig(settings);
    const segments: PreviewCompileSegment[] = [];

    if (roleOfFolder(this.app, settings, folder) === "chapitre") {
      let previousWasScene = false;
      const chapterDepth = depthOf(this.app, settings, folder);
      const level = headingLevelOf(chapterDepth + 1);
      for (const file of flattenFiles(this.app, settings, folder)) {
        if (isFrontMatter(this.app, settings, file)) continue;
        if (fmOf(this.app, file).compile === false) continue;
        const sourceContent = await this.readFileForPreview(file);
        if (this.previewIsObsolete(generation)) return [];
        const body = stripFrontmatter(sourceContent).trim();
        if (!body) continue;
        const title = this.sceneTitleMarkdown(file, level);
        segments.push({
          text: title ? `${title}\n\n${body}` : body,
          path: file.path,
          sourceContent,
          frontType: null,
          titleBlockCount: title ? title.split("\n\n").length : 0,
          sceneBreakBefore: previousWasScene,
        });
        previousWasScene = true;
      }
      return segments;
    }

    let previousWasScene = false;
    for (const child of getOrderedChildren(this.app, settings, folder)) {
      if (child instanceof TFolder) {
        if (isFrontMatter(this.app, settings, child)) continue;
        if (roleOfFolder(this.app, settings, child) === "chapitre") {
          if (preset.chapterTitles) {
            segments.push({
              text: `${"#".repeat(headingLevelOf(depthOf(this.app, settings, child)))} ${child.name}`,
              path: null,
              frontType: null,
            });
          }
          let previousWasSceneInChapter = false;
          const chapterDepth = depthOf(this.app, settings, child);
          const level = headingLevelOf(chapterDepth + 1);
          for (const file of flattenFiles(this.app, settings, child)) {
            if (isFrontMatter(this.app, settings, file)) continue;
            if (fmOf(this.app, file).compile === false) continue;
            const sourceContent = await this.readFileForPreview(file);
            if (this.previewIsObsolete(generation)) return [];
            const body = stripFrontmatter(sourceContent).trim();
            if (!body) continue;
            const title = this.partFileTitleMarkdown(file, body, level);
            segments.push({
              text: title ? `${title}\n\n${body}` : body,
              path: file.path,
              sourceContent,
              frontType: null,
              titleBlockCount: title ? title.split("\n\n").length : 0,
              sceneBreakBefore: previousWasSceneInChapter,
            });
            previousWasSceneInChapter = true;
          }
          previousWasScene = false;
        }
      } else if (child instanceof TFile && child.extension === "md") {
        if (isFrontMatter(this.app, settings, child)) continue;
        if (fmOf(this.app, child).compile === false) continue;
        const sourceContent = await this.readFileForPreview(child);
        if (this.previewIsObsolete(generation)) return [];
        const body = stripFrontmatter(sourceContent).trim();
        if (!body) continue;
        const level = headingLevelOf(depthOf(this.app, settings, child));
        const title = this.partFileTitleMarkdown(child, body, level);
        segments.push({
          text: title ? `${title}\n\n${body}` : body,
          path: child.path,
          sourceContent,
          frontType: null,
          titleBlockCount: title ? title.split("\n\n").length : 0,
          sceneBreakBefore: previousWasScene,
        });
        previousWasScene = true;
      }
    }
    return segments;
  }

  /* =================== Repérage de bloc (clic Aperçu → éditeur) ==========
   * Voir preview-source-map.ts (applyBlockSourceMarkers) pour l'explication
   * d'ensemble. Ce qui suit ne fait QUE rassembler, pour renderPreviewSource,
   * les deux informations qu'applyBlockSourceMarkers ne peut pas deviner
   * elle-même : les positions RÉELLES (MetadataCache) et le nombre de blocs
   * de titre artificiels insérés devant chaque feuillet. */

  private static readonly NON_RENDERED_SECTION_TYPES = new Set([
    "yaml",
    "footnoteDefinition",
    "comment",
    "definition",
    "text",
    "element",
  ]);

  private isNonRenderedBlockSlice(slice: string): boolean {
    if (!/\S/u.test(slice)) return true;
    return /^\s{0,3}\[\^[^\]]+\]:/u.test(slice)
      || /^\s*%%[\s\S]*%%\s*$/u.test(slice)
      || /^\s{0,3}\[[^\]^][^\]]*\]:\s*\S/u.test(slice);
  }

  /** Sections réelles d'un feuillet, dans l'ordre du fichier, frontmatter
   * YAML exclu — jamais recalculées depuis le texte rendu. `null` si le
   * cache n'a rien à offrir (fichier non indexé, par exemple juste créé). */
  private realSectionsFor(file: TFile): SourceBlockPosition[] {
    const sections = this.app.metadataCache.getFileCache(file)?.sections;
    if (!sections || !sections.length) return [];
    return sections
      .filter((section) => !PreviewView.NON_RENDERED_SECTION_TYPES.has(section.type))
      .map((section) => ({
        start: { line: section.position.start.line, col: section.position.start.col },
        end: { line: section.position.end.line, col: section.position.end.col },
      }));
  }

  private sectionsFromLiveMarkdown(raw: string): SourceBlockPosition[] {
    const lines = raw.split(/\r?\n/);
    return documentLayoutBlocks(raw).map((block) => ({
      start: { line: block.startLine, col: 0 },
      end: { line: block.endLine, col: (lines[block.endLine] ?? "").length },
    }));
  }

  private cachedSectionsStaleForRaw(raw: string, sections: readonly SourceBlockPosition[]): boolean {
    const lines = raw.split(/\r?\n/);
    const coveredLines = new Set<number>();
    for (const section of sections) {
      if (section.start.line < 0 || section.end.line >= lines.length || section.end.line < section.start.line) {
        return true;
      }
      const startLineText = lines[section.start.line] ?? "";
      const endLineText = lines[section.end.line] ?? "";
      if (section.start.col < 0 || section.start.col > startLineText.length) return true;
      if (section.end.col < 0 || section.end.col > endLineText.length) return true;
      if (/\S/u.test(endLineText.slice(section.end.col))) return true;
      const start = lineColToOffset(raw, { line: section.start.line, ch: section.start.col });
      const end = lineColToOffset(raw, { line: section.end.line, ch: section.end.col });
      if (end <= start || !/\S/u.test(raw.slice(start, end))) return true;
      for (let line = section.start.line; line <= section.end.line; line++) coveredLines.add(line);
    }
    for (const block of documentLayoutBlocks(raw)) {
      const slice = raw.slice(block.startOffset, block.endOffset);
      if (this.isNonRenderedBlockSlice(slice)) continue;
      let covered = false;
      for (let line = block.startLine; line <= block.endLine; line++) {
        if (coveredLines.has(line)) { covered = true; break; }
      }
      if (!covered) return true;
    }
    return false;
  }

  /** Nombre de blocs de titre artificiel qu'un feuillet issu de `compile()`
   * (portée `compileScope`, ou mode Manuscrit) a reçus — recalculé avec
   * EXACTEMENT les mêmes entrées que `compile-export.ts` (`pushFile`) :
   * même sélecteur de rôle, même profondeur, même `resolvedFileTitleMarkdown`.
   * Les transformations de compilation (typographie, notes, wikiliens)
   * n'ajoutent ni ne retirent de ligne de titre : elles ne changent donc
   * jamais ce décompte, seul le texte affiché. Pour les segments que
   * PreviewView construit lui-même (Scène/Chapitre/Partie), ce recalcul
   * n'est jamais utilisé : `titleBlockCount` est déjà connu avec certitude
   * (voir assembleFolder/collectSingleFileSource/collectSource). */
  private titleLeadingSkipFor(file: TFile, raw: string): number {
    const settings = this.plugin.settings;
    const preset = activePresetConfig(settings);
    const role = roleOfFile(this.app, settings, file);
    const wantTitle = role === "scene" ? preset.sceneTitles : preset.chapterTitles;
    const chapter = this.chapterFolderOf(file);
    const baseFolder = chapter ?? file.parent;
    const depth = baseFolder ? depthOf(this.app, settings, baseFolder) : depthOf(this.app, settings, file);
    const body = stripFrontmatter(raw).trim();
    const title = resolvedFileTitleMarkdown(this.app, file, body, wantTitle, depth + 1);
    return title ? title.split("\n\n").length : 0;
  }

  /** Repères de bloc par feuillet, prêts pour `applyBlockSourceMarkers`. Les
   * pages Front (`frontType` non nul — page de titre, dédicace…) sont
   * exclues : elles ont leur propre édition dédiée dans l'aperçu (rôles
   * `:::rôle:`), pas un clic bloc-par-bloc sur du texte ordinaire. */
  private async buildBlocksByPath(
    segments: PreviewCompileSegment[] | null,
    checkCurrent?: () => void,
  ): Promise<Map<string, SourceBlockMap>> {
    const map = new Map<string, SourceBlockMap>();
    if (!segments) return map;
    for (const seg of segments) {
      if (!seg.path || seg.frontType) continue;
      if (map.has(seg.path)) continue; // un feuillet n'apparaît qu'une fois
      const file = this.app.vault.getAbstractFileByPath(seg.path);
      if (!(file instanceof TFile)) continue;
      let sourceSections = this.realSectionsFor(file);
      const raw = seg.sourceContent ?? await this.readFileForPreview(file);
      checkCurrent?.();
      const isLiveSource = (this.liveEditorPath === file.path && !!this.editorForFile(file))
        || this.linkedContinuView()?.getLiveBody(file.path) != null;
      if (isLiveSource && (!sourceSections.length || this.cachedSectionsStaleForRaw(raw, sourceSections))) {
        sourceSections = this.sectionsFromLiveMarkdown(raw);
      }
      if (!sourceSections.length) continue;
      const blocks: { section: SourceBlockPosition; start: number; end: number }[] = [];
      for (const section of sourceSections) {
        const start = lineColToOffset(raw, { line: section.start.line, ch: section.start.col });
        const end = lineColToOffset(raw, { line: section.end.line, ch: section.end.col });
        const slice = raw.slice(start, end);
        // Footnote definitions, link definitions and standalone Obsidian comments emit 0 inline top-level DOM blocks.
        if (this.isNonRenderedBlockSlice(slice)) continue;
        const previous = blocks[blocks.length - 1];
        // A replacement spanning the entire separator merges the rendered source blocks.
        if (previous && seg.crossReferenceReplacements?.some((entry) => entry.from <= previous.end && entry.to >= start)) {
          previous.section.end = section.end;
          previous.end = end;
        } else blocks.push({ section, start, end });
      }
      for (const { section, start, end } of blocks) {
        section.text = raw.slice(start, end);
        section.replacements = seg.crossReferenceReplacements
          ?.filter((entry) => entry.from >= start && entry.to <= end)
          .map((entry) => ({ from: entry.from - start, to: entry.to - start, text: entry.text }));
      }
      const leadingSkip = typeof seg.titleBlockCount === "number"
        ? seg.titleBlockCount
        : this.titleLeadingSkipFor(file, raw);
      const footnotes = this.previewFootnoteDefinitions(file, raw, isLiveSource);
      map.set(seg.path, { leadingSkip, sections: blocks.map((block) => block.section), raw, footnotes });
    }
    return map;
  }

  private previewFootnoteDefinitions(file: TFile, raw: string, live: boolean): Map<string, SourceBlockPosition> {
    const footnotes = new Map<string, SourceBlockPosition>();
    if (!raw.includes("[^")) return footnotes;
    const definitions = live ? parseFootnotes(raw).definitions : (this.app.metadataCache.getFileCache(file)?.footnotes ?? [])
      .map(({ id, position: { start, end } }) => ({
        id,
        start: lineColToOffset(raw, { line: start.line, ch: start.col }),
        end: lineColToOffset(raw, { line: end.line, ch: end.col }),
      }));
    for (const definition of definitions) {
      const { id, start, end } = definition;
      const text = raw.slice(start, end);
      const prefix = /^ {0,3}\[\^([^\]]+)\]:[ \t]*/u.exec(text);
      if (prefix?.[1] !== id || footnotes.has(id)) continue;
      const from = offsetToLineCol(raw, start + prefix[0].length);
      const to = offsetToLineCol(raw, end);
      footnotes.set(id, { start: { line: from.line, col: from.ch }, end: { line: to.line, col: to.ch },
        text: text.slice(prefix[0].length) });
    }
    return footnotes;
  }

  /** Dossier-PARTIE auquel appartient un feuillet : l'ancêtre de rôle
   * « partie » le plus proche de la racine du projet (une partie contient
   * des chapitres, jamais l'inverse). `null` quand le projet n'a pas de
   * niveau Partie — c'est le cas dès que `level1Role` vaut « chapitres » :
   * on le dit alors clairement plutôt que d'afficher un chapitre en se
   * faisant passer pour une partie. */
  partFolderOf(file: unknown): TFolder | null {
    if (!(file instanceof TFile)) return null;
    const settings = this.plugin.settings;
    const root = this.plugin.getProjectFolder();
    if (!root) return null;

    let found: TFolder | null = null;
    let folder: TFolder | null = file.parent;
    while (folder && folder.path !== root.path) {
      if (roleOfFolder(this.app, settings, folder) === "partie") found = folder;
      folder = folder.parent;
    }
    return found;
  }

  /** Feuillets d'un chapitre, dans l'ordre du Binder, sous-dossiers
   * compris. `flattenFiles` est la primitive partagée avec le Binder,
   * le Tableau et `compile()` — diverger d'elle serait un bug. */
  orderedScenesOf(chapter: TFolder): TFile[] {
    return flattenFiles(this.app, this.plugin.settings, chapter);
  }

  /* ========================= Rendu commun ============================= */

  /** Produit l'aperçu du mode courant. Ne vide JAMAIS la zone défilable au
   * préalable : la nouvelle iframe est chargée en coulisse pendant que
   * l'ancienne reste affichée, puis échangée d'un coup — le `scrollTop`
   * n'est donc jamais borné à 0 par le navigateur et la position est
   * restaurée après l'échange. */
  /** Seul point d'entrée utilisé par le workspace « Mise en page — Manuscrit
   * éditeur » (chantier mise en page centrale) après une sauvegarde de
   * gabarit réussie — enveloppe `refreshPreview()` SANS toucher à son corps :
   * aucune nouvelle logique de rendu, pagination ou césure ici. */
  async refreshForLayoutChange(): Promise<void> {
    await this.refreshPreview();
  }

  /**
   * Lit uniquement le début d'une portée explicite et retourne une sélection
   * de feuillets entiers dès que la cible est atteinte. Le premier fichier
   * restant suffit à établir que le manuscrit est long : il est donc
   * important de ne pas lire le reste de la portée pour prendre cette
   * décision.
   */
  private async progressivePreviewScope(scope: CompileScope | null, generation = this.refreshGeneration): Promise<CompileScope | null> {
    if (!scope || scope.type === "file") return null;
    if (scope.type !== "project" && scope.type !== "folder" && scope.type !== "selection") return null;
    if (currentExportDerivation(this.plugin, scope.projectRoot).kind !== "full") return null;

    const files = resolveCompileScopeFiles(this.app, this.plugin.settings, scope);
    const paths: string[] = [];
    let words = 0;
    const fallbackRead: (file: TFile) => Promise<string> = this.app.vault.cachedRead.bind(this.app.vault);

    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      const content = await this.readFileForPreview(file, fallbackRead);
      if (this.previewIsObsolete(generation)) return null;
      words += countWords(stripFrontmatter(content));
      paths.push(file.path);

      if (words >= PROGRESSIVE_PREVIEW_WORD_TARGET && index < files.length - 1) {
        return { type: "selection", projectRoot: scope.projectRoot, paths };
      }
    }
    return null;
  }

  private cancelProgressivePreview(): void {
    if (this.progressivePreviewTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.progressivePreviewTimer);
      this.progressivePreviewTimer = null;
    }
  }

  async refreshPreview(preservePosition = true): Promise<void> {
    if (this.closed || !this.scaledContainer) return;

    // Coalesce data refreshes; navigation invalidates the render already in flight.
    if (this.refreshInFlight && preservePosition) {
      this.rerunRequested = true;
      return;
    }

    this.rerunRequested = false;
    const generation = ++this.refreshGeneration;
    this.cancelProgressivePreview();
    this.refreshInFlight = true;
    this.cancelSceneRefresh();
    const anchor = preservePosition ? this.captureScrollAnchor() : null;
    this.setStatus("rendering");

    const finish = (status: PreviewStatus) => {
      if (generation !== this.refreshGeneration) return;
      this.refreshInFlight = false;
      this.setStatus(status);
      if (this.rerunRequested && !this.closed) {
        this.rerunRequested = false;
        void this.refreshPreview();
      }
    };

    /* Toute la suite (résolution du gabarit, rendu Markdown, pagination,
       montage de l'iframe) était auparavant HORS de tout try/catch : une
       exception à n'importe laquelle de ces étapes (gabarit personnalisé
       invalide, image cassée, note de bas de page malformée…) sortait de
       refreshPreview() sans jamais appeler finish() — refreshInFlight
       restait bloqué à true pour de bon. Conséquence observée : le bouton
       Actualiser (et tout rafraîchissement automatique) ne faisait plus
       rien du tout jusqu'à fermer puis rouvrir l'onglet, la seule façon de
       réinitialiser une nouvelle instance de la vue. Ce bloc englobant
       garantit que finish() est TOUJOURS appelé, quoi qu'il arrive. */
    try {
      const originalScope = this.compileScope;
      const provisionalScope = await this.progressivePreviewScope(originalScope, generation);
      if (generation !== this.refreshGeneration) return;

      if (this.rerunRequested) { finish("stale"); return; }

      let source: PreviewSource | null = null;
      try {
        source = await this.collectSource(generation, provisionalScope ?? originalScope);
      } catch (e: unknown) {
        if (generation !== this.refreshGeneration) return;
        if (this.rerunRequested) { finish("stale"); return; }
        const msg = e instanceof Error ? e.message : String(e);
        this.showMessage("feuillets-preview-error", t("preview.message.renderError", { message: msg }));
        finish("error");
        return;
      }

      if (generation !== this.refreshGeneration) return;
      if (this.rerunRequested) { finish("stale"); return; }
      this.watchedCrossReferenceScope = source?.crossReferenceTargetScope;
      if (!source) {
        finish("error");
        return;
      }

      // Rendu réussi qui va réellement être monté : le message éventuel
      // d'un rendu précédent SANS source (ex. premier rendu automatique
      // avant que `setCompileScope()` soit posé) n'a plus lieu d'être —
      // voir `clearPreviewMessage`. Un rendu qui échouerait après ce point
      // repose son propre message via `showMessage()` (catch englobant),
      // jamais silencieusement masqué.
      this.clearPreviewMessage();
      if (provisionalScope && originalScope) {
        await this.renderPreviewSource(source, generation, anchor, finish, () => {
          // Let an available provisional frame paint before starting the full pass.
          finish("rendering");
          if (this.closed || generation !== this.refreshGeneration) return;
          this.progressivePreviewTimer = window.setTimeout(() => {
            this.progressivePreviewTimer = null;
            void this.refreshProgressivePreview(generation, originalScope);
          }, 0);
        });
      } else {
        await this.renderPreviewSource(source, generation, anchor, finish);
      }
    } catch (e: unknown) {
      if (generation !== this.refreshGeneration) return;
      if (this.rerunRequested) { finish("stale"); return; }
      const msg = e instanceof Error ? e.message : String(e);
      console.error("Feuillets : échec du rendu de l'aperçu", e);
      this.showMessage("feuillets-preview-error", t("preview.message.renderError", { message: msg }));
      finish("error");
    }
  }

  /** Deuxième passe d'une Preview progressive. Elle conserve le même jeton
   * de génération, mais recapture l'ancre visible dans l'aperçu provisoire
   * juste avant de construire son remplacement définitif. */
  private async refreshProgressivePreview(generation: number, originalScope: CompileScope): Promise<void> {
    if (this.closed || generation !== this.refreshGeneration || !this.scaledContainer) return;
    this.refreshInFlight = true;
    const anchor = this.captureScrollAnchor();
    const finish = (status: PreviewStatus) => {
      if (generation !== this.refreshGeneration) return;
      this.refreshInFlight = false;
      this.setStatus(status);
      if (this.rerunRequested && !this.closed) {
        this.rerunRequested = false;
        void this.refreshPreview();
      }
    };

    try {
      const source = await this.collectSource(generation, originalScope, true);
      if (generation !== this.refreshGeneration) return;
      if (this.rerunRequested) { finish("stale"); return; }
      this.watchedCrossReferenceScope = source?.crossReferenceTargetScope;
      if (!source) {
        finish("error");
        return;
      }
      await this.renderPreviewSource(source, generation, anchor, finish, undefined, true);
    } catch (e: unknown) {
      if (generation !== this.refreshGeneration) return;
      if (this.rerunRequested) { finish("stale"); return; }
      console.error("Feuillets : échec du rendu complet de l'aperçu", e);
      /* L'iframe provisoire reste en place : seul un iframe final chargé la
         remplace dans onFrameLoad(). */
      finish("error");
    }
  }

  /** Cœur du rendu, isolé pour que `refreshPreview()` puisse l'englober
   * entièrement dans un seul try/catch (voir son commentaire) — aucune
   * étape d'ici, si elle échoue, ne doit pouvoir laisser refreshInFlight
   * bloqué. `finish("fresh")` reste appelé depuis le callback `onLoad` de
   * l'iframe, pas ici : le rendu n'est vraiment terminé qu'une fois l'iframe
   * chargée. */
  private async renderPreviewSource(
    source: PreviewSource,
    generation: number,
    anchor: ScrollAnchor | null,
    finish: (status: PreviewStatus) => void,
    onLoaded?: () => void,
    cooperatively = false
  ): Promise<void> {

    const obsolete = () => this.previewIsObsolete(generation);
    const checkCurrent = (): void => {
      if (obsolete()) throw new DOMException("Preview superseded", "AbortError");
    };
    checkCurrent();
    const imagePaths = new Set<string>();
    this.renderingImagePaths = imagePaths;

    const settings = this.plugin.settings;
    const author = source.editorialDocument ? "" : settings.manuscriptAuthor || "";
    const tpl = source.editorialDocument
      ? legacyFieldsFromV2(editorialTemplate(settings, source.editorialDocument), "editorialDocument", "")
      : await resolveExportTemplate(this.app, settings, settings.exportTemplate);

    checkCurrent();

    // Get project settings for Pandoc citation preview
    const projectRootCandidate = source.projectRootPath
      ? this.app.vault.getAbstractFileByPath(source.projectRootPath)
      : null;
    const projectRoot = projectRootCandidate instanceof TFolder
      ? projectRootCandidate
      : source.projectRootPath ? null : this.plugin?.getProjectFolder();
    let projectPath: string | null = null;
    if (projectRoot) {
      projectPath = projectRoot.path;
    } else if (source.projectRootPath) {
      projectPath = source.projectRootPath;
    }
    const pandocPreviewStyle = projectPath && !source.editorialDocument ? resolveDocumentCitationStyle(settings, projectPath, source.citationScopeFolderPath ?? projectPath) : "off";
    let pandocBibliographyPath = "";
    if (projectRoot) {
      let workspaceFolder: TFolder | null = null;
      let shouldResolve = true;
      if (source.citationScopeFolderPath !== null) {
        const candidate = this.app.vault.getAbstractFileByPath(source.citationScopeFolderPath);
        if (candidate instanceof TFolder) {
          workspaceFolder = candidate;
        } else {
          shouldResolve = false;
        }
      }
      if (shouldResolve) {
        const resolution = resolveWorkspaceCitationResources(this.app, settings, projectRoot, workspaceFolder);
        pandocBibliographyPath = resolution.bibliography.file ? resolution.bibliography.file.path : "";
      }
    }

    let displayedSourceBlocks = new Map<string, SourceBlockMap>();
    let footnotePositions: ReturnType<typeof collectPreviewFootnotePositions> = new Map();
    // Create afterVariant callback that chains applySourceMarkers and citation rendering
    const createAfterVariantCallback = (hasSourceMarkers: boolean) => async (container: HTMLElement) => {
      if (hasSourceMarkers) {
        applySourceMarkers(container);
      }
      if (pandocPreviewStyle === "csl") {
        if (projectRoot) {
          const staticSources: StaticCslSource[] = source.segments
            ? source.segments
                .filter((seg): seg is PreviewCompileSegment & { path: string } => typeof seg.path === "string" && seg.path.length > 0)
                .map((seg) => ({
                  path: seg.path,
                  text: seg.text,
                  renderText: seg.renderText,
                }))
            : (source.sourcePath ? [{ path: source.sourcePath, text: source.markdown, renderText: source.markdown }] : []);
          await applyNativeCslToStaticRender({
            app: this.app,
            settings: this.plugin.settings,
            host: this.plugin.cslCitationHost,
            projectRoot,
            container,
            sources: staticSources,
            documentId: createStaticDocumentId("preview-static", projectRoot.path),
          });
        }
      } else {
        await applyPandocCitationPreview(this.app, container, pandocPreviewStyle, pandocBibliographyPath);
      }
      footnotePositions = collectPreviewFootnotePositions(container, displayedSourceBlocks);
    };

    // Même CSS de gabarit pour Scène, Chapitre et Manuscrit (voir helper).
    const css = previewTemplateCss(tpl) + (this.mode === "manuscript" ? `
.feuillets-preview-title-editable {
  cursor: pointer;
  border-radius: 3px;
  transition: outline-color 120ms ease;
}
.feuillets-preview-title-editable:hover,
.feuillets-preview-title-editable:focus-visible,
.feuillets-preview-title-editable.is-title-selected {
  outline: 1px dashed color-mix(in srgb, currentColor 35%, transparent);
  outline-offset: 4px;
}
.feuillets-preview-title-controls {
  position: absolute;
  z-index: 4;
  display: none;
  gap: 2px;
  opacity: .82;
}
.feuillets-preview-title-editable.is-title-selected + .feuillets-preview-title-controls,
.feuillets-preview-title-controls:hover,
.feuillets-preview-title-controls:focus-within { display: inline-flex; }
.feuillets-preview-title-controls button,
.feuillets-preview-title-controls button:hover,
.feuillets-preview-title-controls button:focus {
  width: 22px; height: 22px; padding: 3px;
  color: inherit; background: transparent; border: 0; box-shadow: none;
}
.feuillets-preview-title-controls .is-dragging { cursor: grabbing; }
.feuillets-preview-title-page-controls {
  position: absolute; top: 10px; right: 10px; z-index: 3;
  display: flex; gap: 3px; opacity: 0;
  transition: opacity 120ms ease;
}
.feuillets-frontpage-titre { position: relative; }
.feuillets-frontpage-titre:hover .feuillets-preview-title-page-controls,
.feuillets-preview-title-page-controls:focus-within { opacity: .72; }
.feuillets-preview-title-page-controls button,
.feuillets-preview-title-page-controls button:hover,
.feuillets-preview-title-page-controls button:focus {
  width: 24px; height: 24px; padding: 3px;
  color: inherit; background: transparent; border: 0; box-shadow: none;
}
` : "");

    /* Repères de source (voir preview-source-map.ts) : utiles seulement là
       où plusieurs feuillets coexistent dans le rendu — en mode Scène il
       n'y a rien à retrouver, l'aperçu EST le feuillet actif. */
    let containerEl: HTMLElement;
    let footnotes: Array<{ id: string; html: string; text: string }>;
    const images = new Map<HTMLImageElement, { width: number; height: number }>();
    const resources = {
      checkCurrent,
      dimensions: images,
      imageUrl: (file: TFile) => {
        imagePaths.add(file.path);
        return this.app.vault.getResourcePath(file);
      },
    };
    const contentVariant = source.editorialDocument
      ? null
      : source.contentVariant !== undefined
        ? source.contentVariant
        : await selectedContentVariant(this.app, settings, projectRoot);
    checkCurrent();
    if (source.segments && source.segments.length) {
      const separator = activePresetConfig(settings).separator || "\n\n";
      /* Le rendu du manuscrit doit combiner les marqueurs de source et le
         texte de présentation éventuel (layout.json). On passe donc des
         segments déjà préparés, sans le champ renderText : le renderer
         conserve ainsi les marqueurs injectés dans `text`, y compris pour
         les pages Front. */
      const previewSegments = source.segments.map(({ renderText: _renderText, ...segment }) => ({
        ...segment,
        text: _renderText ?? segment.text,
      }));
      if (!source.hasContentDerivation) displayedSourceBlocks = await this.buildBlocksByPath(source.segments, checkCurrent);
      checkCurrent();
      const rendered = await renderManuscriptHtmlWithFrontPages(
        this.app,
        markManuscript(previewSegments, separator),
        markSegments(previewSegments),
        source.sourcePath,
        contentVariant,
        (container) => {
          applyBlockSourceMarkers(container, displayedSourceBlocks);
        },
        createAfterVariantCallback(true),
        separator,
        tpl.dropCap?.enabled,
        resources,
      );
      containerEl = rendered.containerEl;
      footnotes = rendered.footnotes;
      checkCurrent();
    } else {
      const layoutStore = await loadLayoutStore(this.app, settings);
      checkCurrent();
      const root = this.plugin?.getProjectFolder();
      const relative = root ? relativeLayoutFilePath(root.path, source.sourcePath) : null;
      if (!source.hasContentDerivation && source.sourcePath) {
        displayedSourceBlocks = await this.buildBlocksByPath([{
          path: source.sourcePath, text: source.markdown, sourceContent: source.sourceContent,
          frontType: null, titleBlockCount: source.titleBlockCount ?? 0,
        }], checkCurrent);
      }
      const singleBlocks = displayedSourceBlocks.get(source.sourcePath);
      checkCurrent();
      const rendered = await renderManuscriptHtml(
        this.app,
        source.markdown,
        source.sourcePath,
        relative ? layoutOverridesForFile(layoutStore, relative) : [],
        contentVariant,
        singleBlocks ? (container) => { applySingleFileBlockSourceMarkers(container, source.sourcePath, singleBlocks); } : undefined,
        createAfterVariantCallback(false),
        undefined,
        resources,
      );
      containerEl = rendered.containerEl;
      footnotes = rendered.footnotes;
      checkCurrent();
    }

    if (hasRemainingDocumentLayoutMarker(containerEl)) throw new Error("Residual document layout marker in DOM.");
    composeDocumentMedia(containerEl, images, tpl.profile !== "document");

    /* Page de titre générique : seulement pour le manuscrit complet, et
       seulement si l'autrice n'a pas composé la sienne. Une scène ou un
       chapitre n'ont pas à recevoir le titre du livre. */
    if (this.mode === "manuscript" && !source.hasContentDerivation) {
      const hasAuthoredTitlePage = !!source.segments?.some((s) => s.frontType === "titre");
      /* Une page de titre EXCLUE ne doit pas être remplacée par une page
         générée : l'exclusion serait sans effet visible. Le repli générique
         ne sert donc qu'aux projets qui n'ont aucun feuillet Front de titre. */
      if (shouldGenerateGenericTitlePage(tpl.profile, hasAuthoredTitlePage) && !this.frontTitleCandidates().length) {
        const titlePage = createDiv({ cls: "feuillets-frontpage feuillets-frontpage-titre feuillets-frontpage-generated" });
        const titleEl = titlePage.createEl("h1", { text: source.title });
        titleEl.setAttribute("data-fp-role", "titre");
        if (author) {
          const authorEl = titlePage.createEl("p", { cls: "pdf-author-title", text: author });
          authorEl.setAttribute("data-fp-role", "auteur");
        }
        containerEl.prepend(titlePage);
      }
    }

    const cover = source.fullPageCover?.enabled ? await resolveCoverImage(this.app, source.fullPageCover) : undefined;
    checkCurrent();
    const paginationOptions = {
      cover,
      hyphenationOverride: false,
      marginsOverrideCm: tpl.marginsCm,
    };
    const pagination = cooperatively
      ? await paginateManuscriptCooperatively(
        containerEl,
        footnotes,
        settings,
        tpl,
        source.title,
        author,
        paginationOptions,
        {
          shouldAbort: obsolete,
        }
      )
      : paginateManuscript(containerEl, footnotes, settings, tpl, source.title, author, paginationOptions);
    checkCurrent();
    if (!pagination) return;
    const { pagesHtml } = pagination;

    this.displayedPath = this.mode === "manuscript" ? null : source.subtitle;
    this.updateUI();

    // `this.scaledContainer` peut en théorie devenir null entre-temps (fermeture
    // de l'onglet pendant un rendu en vol) — la vérification faite au tout début
    // de refreshPreview() ne se propage plus ici, méthode séparée oblige.
    checkCurrent();
    if (!this.scaledContainer) return;
    this.pendingFrame?.remove();
    const frame = mountTemplatePreview(
      this.scaledContainer,
      css,
      pagesHtml,
      this.zoomScale,
      this.mode,
      (loadedFrame) => {
        if (loadedFrame.contentDocument && footnotePositions.size) applyPreviewFootnotePositions(loadedFrame.contentDocument, footnotePositions);
        this.onFrameLoad(generation, loadedFrame, anchor, !!onLoaded, displayedSourceBlocks);
        if (this.closed || generation !== this.refreshGeneration) return;
        if (this.previewFrame === loadedFrame) this.displayedImagePaths = imagePaths;
        if (onLoaded) onLoaded();
        else finish("fresh");
      }
    );
    // Masquée le temps du chargement UNIQUEMENT s'il y a déjà une iframe
    // affichée à ne pas perturber (classe plutôt que style en dur —
    // règle obsidianmd/no-static-styles-assignment).
    if (this.previewFrame) frame.addClass("is-preview-frame-loading");
    this.pendingFrame = frame;
  }

  /** Iframe lifecycle for the Document preview. */

  private onFrameLoad(
    generation: number, frame: HTMLIFrameElement, anchor: ScrollAnchor | null, provisional = false,
    sourceBlocks = new Map<string, SourceBlockMap>(),
  ): void {
    if (generation !== this.refreshGeneration) {
      frame.remove();
      if (this.pendingFrame === frame) this.pendingFrame = null;
      return;
    }
    // Keep a gesture made during rendering, without recapturing an anchor after a zoom change alone.
    if (anchor && this.previewViewport && this.previewViewport.scrollTop !== anchor.scrollTop) {
      anchor = this.captureScrollAnchor();
    }
    const path = anchor?.block?.path || anchor?.source?.path;
    if (provisional && anchor && this.previewFrame && (
      path
        ? !Array.from(frame.contentDocument?.querySelectorAll(`[${SOURCE_BLOCK_PATH_ATTR}], [${SOURCE_PATH_ATTR}]`) || [])
          .some((element) => element.getAttribute(SOURCE_BLOCK_PATH_ATTR) === path || element.getAttribute(SOURCE_PATH_ATTR) === path)
        : anchor.pageIndex >= (frame.contentDocument?.querySelectorAll(".pdf-page").length || 0)
    )) {
      frame.remove();
      if (this.pendingFrame === frame) this.pendingFrame = null;
      return;
    }
    this.bindSourcePane();
    if (anchor) this.syncingFromEditor = true;
    const previousFrame = this.previewFrame;
    const previewHadFocus = previousFrame?.contentDocument?.hasFocus?.();
    const followed = previousFrame?.contentDocument?.querySelector<HTMLElement>(".feuillets-preview-followed-block");
    frame.removeClass("is-preview-frame-loading");
    this.previewFrame = frame;
    this.textIndex = frame.contentDocument ? indexPreviewText(frame.contentDocument) : null;
    const pointPath = this.previewPoint?.path;
    if (pointPath && sourceBlocks.get(pointPath)?.raw !== this.displayedSourceBlocks.get(pointPath)?.raw) this.previewPoint = null;
    this.displayedSourceBlocks = sourceBlocks;
    this.pendingFrame = null;
    this.frameLoaded = true;

    this.measureNaturalDimensions();

    if (this.pendingZoom) {
      const { scale, mode } = this.pendingZoom;
      this.pendingZoom = null;
      this.zoomMode = mode;
      this.zoomScale = scale;
      this.applyZoomToFrame(scale);
      this.updateUI();
    } else if (this.zoomMode === "manual") {
      this.applyZoomToFrame(this.zoomScale);
      this.updateUI();
    } else {
      this.recalculateAutoZoom();
    }

    if (previousFrame && previousFrame !== frame) previousFrame.remove();
    const restored = this.restoreScrollAnchor(anchor);
    this.bindInteractiveTitlePage();
    this.bindPreviewBlockClicks(frame);
    if (followed) this.markFollowedBlock(this.fragmentsForAnchor({ path: followed.getAttribute(SOURCE_BLOCK_PATH_ATTR) || "", progress: 0,
      block: { line: Number(followed.getAttribute(SOURCE_START_LINE_ATTR)), col: Number(followed.getAttribute(SOURCE_START_COL_ATTR)), progress: 0, viewportRatio: 0 } }));
    const cursor = this.linkedContinuView()?.getSourcePosition?.();
    if (cursor) this.markSourcePosition(cursor.path, cursor);
    else this.scheduleMarkdownCorrespondence(!previewHadFocus && !!this.liveEditorPath);
    if (this.syncScrollEnabled && !restored) {
      this.applySourceToPreview();
    }
    this.updateVisibleFeuillet();

    // LOT 3 — pont Continu → Preview (followCompileScope) : l'ancre reçue
    // ne peut être appliquée qu'ICI, une fois l'iframe RÉELLEMENT chargée
    // (son événement `load` est asynchrone — voir mountTemplatePreview).
    // A le dernier mot sur la position, après le rebranchement ci-dessus.
    if (this.pendingContinuAnchor) {
      const continuAnchor = this.pendingContinuAnchor;
      this.pendingContinuAnchor = null;
      this.scrollPreviewToAnchor(continuAnchor);
    }
    if (anchor) this.releaseAfterFrame(() => { this.syncingFromEditor = false; });
  }

  /* =================== Navigation et sélection dans l'Aperçu ===================== */

  /** Installe le gestionnaire de clic délégué. Sans effet si l'iframe n'a
   * pas de `contentDocument` exploitable (sandbox trop strict, iframe déjà
   * détachée). */
  private bindPreviewBlockClicks(frame: HTMLIFrameElement): void {
    const doc = frame.contentDocument;
    if (!doc || typeof doc.addEventListener !== "function") return;
    doc.addEventListener("click", (event: MouseEvent) => {
      if (frame === this.previewFrame && (event.detail <= 1 || this.linkedContinuView())) this.onPreviewBlockClick(event);
    });
    doc.addEventListener("selectionchange", () => {
      if (frame === this.previewFrame) this.scheduleMarkdownCorrespondence();
    });
    doc.defaultView?.addEventListener("blur", () => {
      if (frame === this.previewFrame) this.scheduleMarkdownCorrespondence();
    });
    doc.addEventListener("contextmenu", (event: MouseEvent) => { void this.onPreviewBlockContextMenu(frame, event); });
    for (const event of ["wheel", "pointerdown", "keydown"]) doc.addEventListener(event, () => this.onPreviewInteraction(), { passive: true, capture: true });
  }

  private previewLayoutHeaderTitle(resolved: NonNullable<ReturnType<typeof resolvePreviewLayoutTarget>>): string {
    if (resolved.isImage || resolved.isNestedImage) return t("preview.layout.header.image");
    if (resolved.questionIndex !== null) return t("preview.layout.header.question");
    if (resolved.isQuestionsBlock) return t("preview.layout.header.questions");
    if (resolved.isParagraph) return t("preview.layout.header.paragraph");
    return t("preview.layout.header.block");
  }

  private async onPreviewBlockContextMenu(
    frame: HTMLIFrameElement,
    event: { target: unknown; clientX: number; clientY: number; preventDefault(): void },
    showContainer = false,
  ): Promise<void> {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== "function") return;
    if (target.closest(PROTECTED_PREVIEW_CLICK_SELECTOR)) return;

    const blockEl = previewLayoutBlockElement(target);
    if (!blockEl) return;
    if (blockEl.closest(".feuillets-frontpage, .pdf-page-footnote-content")) return;

    const path = blockEl.getAttribute(SOURCE_BLOCK_PATH_ATTR);
    if (!path) return;
    const root = this.plugin.getProjectFolder();
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!root || !(file instanceof TFile) || file.extension !== "md" || !relativeLayoutFilePath(root.path, file.path)) return;

    event.preventDefault();
    this.onPreviewInteraction();
    const verifyTarget = async (): Promise<{ resolved: NonNullable<ReturnType<typeof resolvePreviewLayoutTarget>>; content: string } | null> => {
      if (this.plugin.getProjectFolder()?.path !== root.path || this.app.vault.getAbstractFileByPath(path) !== file) return null;
      const diskContent = await this.app.vault.read(file);
      const liveContent = await this.readFileForPreview(file, () => Promise.resolve(diskContent));
      const clicked = resolvePreviewLayoutTarget(target, liveContent, diskContent);
      if (showContainer && !clicked?.isNestedImage) return null;
      const resolved = showContainer ? resolvePreviewLayoutTarget(blockEl, liveContent, diskContent) : clicked;
      return resolved ? { resolved, content: liveContent } : null;
    };

    const initial = await verifyTarget();
    if (!initial) {
      new Notice(t("preview.layout.uncertainTarget"));
      return;
    }

    const { resolved, content } = initial;
    this.markFollowedBlock(this.fragmentsForAnchor({
      path: resolved.path,
      progress: 0,
      block: { line: resolved.startLine, col: resolved.startCol, progress: 0, viewportRatio: 0 },
    }));

    let state: DocumentLayoutValues;
    try {
      state = await documentLayoutValuesForTarget(this.app, this.plugin.settings, root.path, file, content, resolved.target);
    } catch (error: unknown) {
      new Notice(error instanceof Error ? error.message : String(error));
      return;
    }

    const refreshAfterMutation = async (): Promise<void> => {
      await this.plugin.refreshDocumentLayoutPageBreaks?.(file);
      await this.refreshPreview(true);
      this.app.workspace.getLeavesOfType(VIEW_PREVIEW).forEach((leaf) => {
        if (leaf.view instanceof PreviewView && leaf.view !== this) void leaf.view.refreshPreview(true);
      });
    };

    const applyMutation = async (
      mutate: (verified: NonNullable<Awaited<ReturnType<typeof verifyTarget>>>) => Promise<boolean>,
    ): Promise<void> => {
      try {
        const verified = await verifyTarget();
        if (!verified) {
          new Notice(t("preview.layout.uncertainTarget"));
          return;
        }
        if (!(await mutate(verified))) return;
        await refreshAfterMutation();
      } catch (error: unknown) {
        new Notice(error instanceof Error ? error.message : String(error));
      }
    };

    const openBlockAnswersModal = (initialMode: "lines" | "space"): void => {
      const currentBlock = state.blockAnswers;
      const modalValues = {
        question: {
          mode: initialMode,
          lines: initialMode === "lines" ? (currentBlock?.mode === "lines" ? currentBlock.lines : 2) : undefined,
          amount: initialMode === "space" ? (currentBlock?.mode === "space" ? currentBlock.amount : 3) : undefined,
          unit: (currentBlock?.mode === "space" ? currentBlock.unit : undefined) ?? "lh",
        },
        pagination: false,
      };
      const modalContext = {
        ...resolved.context,
        question: { anchor: { start: resolved.context.block.start, end: resolved.context.block.start, startOffset: resolved.context.block.startOffset, endOffset: resolved.context.block.endOffset } },
        pagination: false,
      };
      new LayoutDirectiveModal(this.app, modalContext, modalValues, async (next) => {
        const nextQ = next.question;
        if (!nextQ) return;
        let value: BlockAnswerValue;
        if (nextQ.mode === "default") {
          value = { mode: "default" };
        } else if (nextQ.mode === "lines") {
          if (nextQ.lines === undefined || !Number.isInteger(nextQ.lines) || nextQ.lines < 0) {
            new Notice(t("modal.layoutDirective.linesPositiveInteger"));
            return;
          }
          value = nextQ.lines === 0 ? { mode: "none" } : { mode: "lines", lines: nextQ.lines };
        } else {
          if (nextQ.amount === undefined || !Number.isInteger(nextQ.amount) || nextQ.amount <= 0 || !nextQ.unit) {
            new Notice(t("modal.layoutDirective.spacePositiveValue"));
            return;
          }
          value = { mode: "space", amount: nextQ.amount, unit: nextQ.unit };
        }
        await applyMutation(({ resolved: current, content: currentContent }) =>
          current.target.blockAnswerAnchor
            ? applyBlockAnswerChanges(this.app, this.plugin.settings, root.path, file, currentContent, current.target.blockAnswerAnchor, value)
            : Promise.resolve(false));
      }, t("editorMenu.layout.blockAnswersOfBlock")).open();
    };

    const menu = new Menu();
    buildLayoutDirectiveMenu(menu, resolved.questionIndex !== null, {
      pageBreak: () => applyMutation(({ resolved: current, content: currentContent }) =>
        toggleDocumentLayoutPageBreak(this.app, this.plugin.settings, root.path, file, currentContent, current.context.block.anchor)),
      keepWithNext: () => applyMutation(({ resolved: current, content: currentContent }) =>
        toggleDocumentLayoutKeepWithNext(this.app, this.plugin.settings, root.path, file, currentContent, current.context.block.anchor)),
      pairWithNext: () => applyMutation(({ resolved: current, content: currentContent }) =>
        current.target.pairPartnerAnchor && resolved.target.pairPartnerAnchor
          ? toggleDocumentLayoutPairWithNext(this.app, this.plugin.settings, root.path, file, currentContent, current.context.block.anchor, resolved.target.pairPartnerAnchor)
          : Promise.resolve(false)),
      blockFrame: (frame) => applyMutation(({ resolved: current, content: currentContent }) =>
        applyBlockFrameChange(this.app, this.plugin.settings, root.path, file, currentContent, current.context.block.anchor, frame)),
      property: (patch) => applyMutation(({ resolved: current, content: currentContent }) =>
        applyParagraphLayoutChange(this.app, this.plugin.settings, root.path, file, currentContent, current.context.block.anchor, patch)),
      image: (patch) => applyMutation(({ resolved: current, content: currentContent }) => {
        const anchor = current.target.nestedImageAnchor ?? current.target.imageAnchor;
        return anchor ? applyImageLayoutChange(this.app, this.plugin.settings, root.path, file, currentContent, anchor, patch) : Promise.resolve(false);
      }),
      customImageWidth: (currentWidth) => {
        void promptCustomImageWidthPct(this.app, currentWidth).then((widthPct) => {
          if (widthPct === null) return;
          return applyMutation(({ resolved: current, content: currentContent }) => {
            const anchor = current.target.nestedImageAnchor ?? current.target.imageAnchor;
            return anchor ? applyImageLayoutChange(this.app, this.plugin.settings, root.path, file, currentContent, anchor, { widthPct }) : Promise.resolve(false);
          });
        });
      },
      answer: () => {
        new LayoutDirectiveModal(this.app, resolved.context, state, async (next) => {
          const lines = next.question?.mode === "lines" ? next.question.lines : undefined;
          const amount = next.question?.mode === "space" ? next.question.amount : undefined;
          const unit = next.question?.mode === "space" ? next.question.unit : undefined;
          if (next.question?.mode === "lines" && (lines === undefined || !Number.isInteger(lines) || lines < 0)) {
            new Notice(t("modal.layoutDirective.linesPositiveInteger"));
            return;
          }
          if (next.question?.mode === "space" && (amount === undefined || !Number.isInteger(amount) || amount <= 0 || !unit)) {
            new Notice(t("modal.layoutDirective.spacePositiveValue"));
            return;
          }
          await applyMutation(async ({ resolved: current, content: currentContent }) => {
            await applyDocumentLayoutChanges(this.app, this.plugin.settings, root.path, file, currentContent, {
              questionAnchor: current.target.questionAnchor,
              paginationAnchor: current.target.paginationAnchor,
            }, next);
            return true;
          });
        }).open();
      },
      blockAnswers: (value) => applyMutation(({ resolved: current, content: currentContent }) =>
        current.target.blockAnswerAnchor
          ? applyBlockAnswerChanges(this.app, this.plugin.settings, root.path, file, currentContent, current.target.blockAnswerAnchor, value)
          : Promise.resolve(false)),
      blockAnswersCustom: (mode) => { openBlockAnswersModal(mode); },
      resetQuestion: () => applyMutation(({ resolved: current, content: currentContent }) =>
        current.target.questionAnchor
          ? resetBlockLayoutOverrides(this.app, this.plugin.settings, root.path, file, currentContent, { questionAnchor: current.target.questionAnchor })
          : Promise.resolve(false)),
      reset: () => applyMutation(({ resolved: current, content: currentContent }) =>
        resetBlockLayoutOverrides(
          this.app,
          this.plugin.settings,
          root.path,
          file,
          currentContent,
          current.isNestedImage
            ? { nestedImageAnchor: current.target.nestedImageAnchor }
            : {
              paginationAnchor: current.target.paginationAnchor,
              paragraphAnchor: current.target.paragraphAnchor,
              imageAnchor: current.target.imageAnchor,
              blockAnswerAnchor: current.target.blockAnswerAnchor,
            },
        )),
    }, {
      paragraph: resolved.isParagraph,
      image: resolved.isImage,
      nestedImage: resolved.isNestedImage,
      questionsBlock: !showContainer && resolved.isQuestionsBlock && Boolean(resolved.target.blockAnswerAnchor),
      pairWithNext: Boolean(resolved.target.pairPartnerAnchor),
      semanticRole: !resolved.isNestedImage && Boolean(resolved.context.block.role),
      wrapped: false,
      headerTitle: showContainer ? t("preview.layout.containerBlock") : this.previewLayoutHeaderTitle(resolved),
      initialState: state,
    });

    if (resolved.isNestedImage) {
      menu.addSeparator();
      menu.addItem((item) => item.setTitle(t("preview.layout.containerBlock")).setIcon("square")
        .onClick(() => this.onPreviewBlockContextMenu(frame, event, true)));
    }

    const rect = typeof frame.getBoundingClientRect === "function" ? frame.getBoundingClientRect() : { left: 0, top: 0 };
    menu.showAtPosition({ x: Math.round(rect.left + event.clientX), y: Math.round(rect.top + event.clientY) });
  }

  private onPreviewBlockClick(event: { target: unknown; clientX?: number; clientY?: number; preventDefault(): void }): void {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== "function") return;

    // Liens, boutons, champs, contrôles Feuillets : jamais détournés — ils
    // gèrent déjà leur propre clic (ou n'en ont volontairement aucun).
    if (target.closest(PROTECTED_PREVIEW_CLICK_SELECTOR)) return;

    const block = target.closest(`[${SOURCE_START_LINE_ATTR}]`);
    if (!block) return; // aucun repère source exploitable : rien à faire

    // Attribut PROPRE au repérage par bloc : `SOURCE_PATH_ATTR` reste réservé
    // au premier bloc de chaque feuillet, dont dépend le défilement synchronisé.
    const path = block.getAttribute(SOURCE_BLOCK_PATH_ATTR);
    const startLine = Number(block.getAttribute(SOURCE_START_LINE_ATTR));
    const startCol = Number(block.getAttribute(SOURCE_START_COL_ATTR));
    const endLine = Number(block.getAttribute(SOURCE_END_LINE_ATTR));
    const endCol = Number(block.getAttribute(SOURCE_END_COL_ATTR));
    if (
      !path ||
      !Number.isFinite(startLine) || !Number.isFinite(startCol) ||
      !Number.isFinite(endLine) || !Number.isFinite(endCol)
    ) {
      return;
    }

    const continu = this.linkedContinuView();
    const doc = this.previewFrame?.contentDocument;
    const selection = doc?.getSelection?.();
    if (!continu && selection && !selection.isCollapsed) return;
    this.onPreviewInteraction();
    this.markFollowedBlock(this.fragmentsForAnchor({ path, progress: 0,
      block: { line: startLine, col: startCol, progress: 0, viewportRatio: 0 } }));

    // A linked Continu keeps its editor; only explicit sheet opening switches to Markdown.
    const position = this.sourcePositionAtClick(block, event);
    if (continu) {
      event.preventDefault();
      this.markSourcePosition(path, position);
      void this.focusContinuFromPreviewClick(continu, path, position);
      return;
    }

    this.lastPreviewScrollAt = 0;
    void this.openPreviewBlockInEditor(path, position);
  }

  /** Keep the latest navigation valid through CodeMirror measurement and
   * record its final position to ignore delayed source scroll echoes. */
  private async focusContinuFromPreviewClick(
    continu: ContinuSourceView,
    path: string,
    position: { line: number; ch: number }
  ): Promise<void> {
    const requestId = ++this.openVisibleRequestId;
    this.syncingFromPreview = true;
    try {
      await continu.focusSourcePosition(path, position, () => !this.closed && requestId === this.openVisibleRequestId && this.linkedContinuView() === continu);
    } finally {
      if (requestId === this.openVisibleRequestId && this.linkedContinuView() === continu) {
        this.sourceScrollTop = this.syncScroller?.scrollTop ?? null;
        this.releaseAfterFrame(() => {
          if (requestId === this.openVisibleRequestId) this.syncingFromPreview = false;
        });
      }
    }
  }

  /** Navigue sur un clic simple. Une sélection native est conservée et
   * reçoit seulement une indication de correspondance dans l'éditeur. */
  private async openPreviewBlockInEditor(path: string, position: TextPosition): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    type SourceLeaf = {
      view?: { file?: unknown; contentEl?: HTMLElement; editor?: PreviewEditorLike };
    };

    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType?.("markdown").find((entry) => (entry as SourceLeaf).view?.file === file);
    const leaf = existing || this.plugin.getLeafForOpeningFile?.() || workspace.getLeaf(false);
    if (!leaf) return;
    this.cancelAutoOpenVisible();
    const requestId = ++this.openVisibleRequestId;
    this.preservingPreviewScrollRequestId = requestId;

    try {
      if (!existing) await leaf.openFile(file, { active: false });
      if (this.closed || requestId !== this.openVisibleRequestId) return;
      const view = (leaf as SourceLeaf).view;
      const editor = view?.editor;
      if (!editor || view?.file !== file || !this.editorMatchesPreview(path, editor)) return;

      this.synchronizedFeuilletPath = path;
      this.correspondencePath = path;
      this.previewPoint = { path, from: position, to: position, head: position };
      this.bindSourcePane({ file, contentEl: view.contentEl || null });
      const cm = editor.cm;
      if (cm) {
        const offset = this.editorOffset(cm, position);
        if (offset === null) return;
        const singleCaret = cm.state.selection.ranges.length === 1 && cm.state.selection.main.empty;
        cm.dispatch({
          selection: singleCaret && cm.state.selection.main.head !== offset ? { anchor: offset } : undefined,
          effects: previewEditorScrollEffect(cm, offset),
        });
      } else {
        editor.setCursor(position);
        editor.scrollIntoView({ from: position, to: position });
      }
      this.markSourcePosition(path, position);
      this.scheduleMarkdownCorrespondence();
    } finally {
      this.releaseAfterFrame(() => {
        if (this.preservingPreviewScrollRequestId !== requestId) return;
        this.sourceScrollTop = this.syncScroller?.scrollTop ?? null;
        this.preservingPreviewScrollRequestId = null;
      });
    }
  }

  /** Rend les champs déjà présents sur la page de titre cliquables. Le DOM
   * ne sert que de déclencheur : la valeur affichée n'est jamais modifiée
   * directement ; elle est écrite dans le fichier Front puis rerendue. */
  private bindInteractiveTitlePage(): void {
    if (this.mode !== "manuscript") return;
    const doc = this.previewFrame?.contentDocument;
    if (!doc) return;
    const titlePage = doc.querySelector<HTMLElement>(".feuillets-frontpage-titre");
    if (titlePage) {
      const source = titlePage.querySelector<HTMLElement>(`[${SOURCE_PATH_ATTR}]`);
      const path = titlePage.getAttribute(SOURCE_PATH_ATTR)
        || source?.getAttribute(SOURCE_PATH_ATTR)
        || null;
      const roleElements = Array.from(titlePage.querySelectorAll<HTMLElement>("[data-fp-role]"));
      for (const element of roleElements) {
        const role = element.getAttribute("data-fp-role");
        if (!role) continue;
        if (path) {
          this.makeTitleElementEditable(element, role, path);
        } else if (role === "titre") {
          this.makeFallbackTitleElementEditable(element, "manuscriptTitle", t("preview.firstPageField.title"), role);
        } else if (role === "auteur") {
          this.makeFallbackTitleElementEditable(element, "manuscriptAuthor", t("preview.firstPageField.author"), role);
        }
      }
      this.addTitlePageControls(titlePage);
      if (roleElements.length) return;
    }

    // Repli des anciens projets sans feuillet Front à rôles : les deux
    // champs génériques existants restent éditables via leurs clés historiques.
    const title = doc.querySelector<HTMLElement>(".feuillets-preview-pages h1");
    const author = doc.querySelector<HTMLElement>(".pdf-author-title");
    if (title) this.makeFallbackTitleElementEditable(title, "manuscriptTitle", t("preview.firstPageField.title"), "titre");
    if (author) this.makeFallbackTitleElementEditable(author, "manuscriptAuthor", t("preview.firstPageField.author"), "auteur");
  }

  private makeTitleElementEditable(element: HTMLElement, role: string, path: string): void {
    element.classList.add("feuillets-preview-title-editable");
    element.setAttribute("tabindex", "0");
    element.setAttribute("title", t("preview.titleControl.editRole", { role }));
    element.setAttribute("aria-label", t("preview.titleControl.editRole", { role }));
    element.addEventListener("click", () => this.selectTitleElement(element));
    element.addEventListener("dblclick", () => void this.editTitleRole(path, role));
    element.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (event.key === "Enter") void this.editTitleRole(path, role);
      else this.selectTitleElement(element);
    });
    this.addTitleRoleControls(element, role, path);
  }

  private selectTitleElement(element: HTMLElement): void {
    const doc = element.ownerDocument;
    for (const selected of Array.from(doc?.querySelectorAll<HTMLElement>(".is-title-selected") || [])) {
      selected.classList.remove("is-title-selected");
    }
    element.classList.add("is-title-selected");
    const controls = element.nextElementSibling as HTMLElement | null;
    if (controls?.classList.contains("feuillets-preview-title-controls")) {
      controls.style.top = `${Number(element.offsetTop) || 0}px`;
      controls.style.left = `${(Number(element.offsetLeft) || 0) + (Number(element.offsetWidth) || 0) + 8}px`;
    }
  }

  /** Petite poignée contextuelle, injectée seulement dans l'iframe affichée.
   * Elle ne modifie jamais le HTML rendu : chaque action persiste d'abord
   * dans le feuillet Front ou dans le gabarit, puis déclenche un nouveau rendu.
   */
  private addTitleRoleControls(element: HTMLElement, role: string, path: string): void {
    const controls = createFrameElement(element.ownerDocument, "span");
    controls.className = "feuillets-preview-title-controls";
    controls.setAttribute("data-title-controls", role);
    const action = (icon: string, label: string, run: () => void): void => {
      const button = createFrameElement(controls.ownerDocument, "button");
      button.className = "clickable-icon";
      button.type = "button";
      controls.appendChild(button);
      setIcon(button, icon);
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      });
    };
    action("pencil", t("preview.titleControl.editRole", { role }), () => void this.editTitleRole(path, role));
    const drag = createFrameElement(controls.ownerDocument, "button");
    drag.className = "clickable-icon";
    drag.type = "button";
    setIcon(drag, "grip-vertical");
    drag.setAttribute("aria-label", t("preview.titleControl.moveVertically"));
    drag.setAttribute("title", t("preview.titleControl.moveVertically"));
    drag.addEventListener("pointerdown", (event: PointerEvent) => this.startTitleRoleDrag(event, element, role, drag));
    controls.appendChild(drag);
    action("arrow-up", t("preview.titleControl.moveUp"), () => void this.moveTitleRole(path, role, -1));
    action("arrow-down", t("preview.titleControl.moveDown"), () => void this.moveTitleRole(path, role, 1));
    action("minus", t("preview.titleControl.reduceSpaceBefore"), () => void this.adjustTitleRoleSpacing(role, -6));
    action("plus", t("preview.titleControl.increaseSpaceBefore"), () => void this.adjustTitleRoleSpacing(role, 6));
    action("align-center", t("preview.titleControl.changeAlignment"), () => void this.cycleTitleRoleAlignment(role));
    element.after(controls);
  }

  private startTitleRoleDrag(event: PointerEvent, element: HTMLElement, role: string, handle: HTMLElement): void {
    event.preventDefault();
    event.stopPropagation();
    const doc = element.ownerDocument;
    const startY = event.clientY;
    handle.classList.add("is-dragging");
    const move = (next: PointerEvent): void => {
      const delta = (next.clientY - startY) / Math.max(this.zoomScale, 0.1);
      element.style.transform = `translateY(${delta}px)`;
    };
    const up = (next: PointerEvent): void => {
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
      handle.classList.remove("is-dragging");
      element.style.removeProperty("transform");
      const deltaPt = Math.round(((next.clientY - startY) / Math.max(this.zoomScale, 0.1)) * 0.75);
      if (deltaPt) void this.adjustTitleRoleSpacing(role, deltaPt);
    };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
  }

  /** Commandes globales placées DANS la page : déplacement de la composition
   * et marges internes, sans panneau permanent ni réglage parallèle. */
  private addTitlePageControls(titlePage: HTMLElement): void {
    const controls = createFrameElement(titlePage.ownerDocument, "span");
    controls.className = "feuillets-preview-title-page-controls";
    const action = (icon: string, label: string, run: () => void): void => {
      const button = createFrameElement(controls.ownerDocument, "button");
      button.className = "clickable-icon";
      button.type = "button";
      controls.appendChild(button);
      setIcon(button, icon);
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      });
    };
    action("move-up", t("preview.titleControl.moveCompositionUp"), () => void this.adjustTitlePageVertical(-12));
    action("move-down", t("preview.titleControl.moveCompositionDown"), () => void this.adjustTitlePageVertical(12));
    action("shrink", t("preview.titleControl.reduceInnerMargins"), () => void this.adjustTitlePageHorizontalMargins(-6));
    action("expand", t("preview.titleControl.increaseInnerMargins"), () => void this.adjustTitlePageHorizontalMargins(6));
    titlePage.appendChild(controls);
  }

  private async adjustTitlePageVertical(delta: number): Promise<void> {
    await this.updateTitlePageStyles((styles) => {
      const first = Object.keys(styles)[0];
      if (!first) return;
      styles[first].marginTopPt = Math.max(0, (styles[first].marginTopPt || 0) + delta);
    });
  }

  private async adjustTitlePageHorizontalMargins(delta: number): Promise<void> {
    await this.updateTitlePageStyles((styles) => {
      for (const style of Object.values(styles)) {
        style.marginLeftPt = Math.max(0, (style.marginLeftPt || 0) + delta);
        style.marginRightPt = Math.max(0, (style.marginRightPt || 0) + delta);
      }
    });
  }

  private async adjustTitleRoleSpacing(role: string, delta: number): Promise<void> {
    await this.updateTitlePageStyles((styles) => {
      const style = styles[role] || (styles[role] = {});
      style.marginTopPt = Math.max(0, (style.marginTopPt || 0) + delta);
    });
  }

  private async cycleTitleRoleAlignment(role: string): Promise<void> {
    await this.updateTitlePageStyles((styles) => {
      const style = styles[role] || (styles[role] = {});
      const order = ["left", "center", "right"];
      style.align = order[(order.indexOf(style.align || "center") + 1) % order.length];
    });
  }

  private async moveTitleRole(path: string, role: string, direction: -1 | 1): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const lines = (await this.app.vault.cachedRead(file)).split(/\r?\n/);
    const roleLines = lines.map((line, index) => ({
      index,
      role: line.trim().match(/^:::\s*(.+?)\s*:\s?(.*)$/)?.[1]?.trim().toLocaleLowerCase("fr") || null,
    })).filter((entry) => entry.role !== null);
    const current = roleLines.findIndex((entry) => entry.role === role.trim().toLocaleLowerCase("fr"));
    const target = current + direction;
    if (current < 0 || target < 0 || target >= roleLines.length) return;
    const a = roleLines[current].index;
    const b = roleLines[target].index;
    [lines[a], lines[b]] = [lines[b], lines[a]];
    await this.app.vault.modify(file, lines.join("\n"));
    await this.refreshPreview();
  }

  private makeFallbackTitleElementEditable(
    element: HTMLElement,
    key: "manuscriptTitle" | "manuscriptAuthor",
    label: string,
    role: string
  ): void {
    element.classList.add("feuillets-preview-title-editable");
    element.setAttribute("tabindex", "0");
    element.setAttribute("title", t("preview.titleControl.editRole", { role: label.toLowerCase() }));
    const edit = (): void => {
      const current = String(this.plugin.settings[key] || element.textContent || "");
      void promptText(this.app, label, current).then((next) => {
        if (next === null) return;
        this.plugin.settings[key] = next.trim();
        void this.plugin.saveSettings?.().then(() => this.refreshPreview());
      });
    };
    element.addEventListener("click", () => this.selectTitleElement(element));
    element.addEventListener("dblclick", edit);
    element.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (event.key === "Enter") edit();
      else this.selectTitleElement(element);
    });
    this.addGeneratedTitleRoleControls(element, role, edit);
  }

  private addGeneratedTitleRoleControls(element: HTMLElement, role: string, edit: () => void): void {
    const controls = createFrameElement(element.ownerDocument, "span");
    controls.className = "feuillets-preview-title-controls";
    const action = (icon: string, label: string, run: () => void): HTMLElement => {
      const button = createFrameElement(controls.ownerDocument, "button");
      button.className = "clickable-icon";
      button.type = "button";
      controls.appendChild(button);
      setIcon(button, icon);
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      });
      return button;
    };
    action("pencil", t("preview.titleControl.editRole", { role }), edit);
    const drag = action("grip-vertical", t("preview.titleControl.moveVertically"), () => undefined);
    drag.addEventListener("pointerdown", (event: PointerEvent) => this.startTitleRoleDrag(event, element, role, drag));
    action("minus", t("preview.titleControl.reduceSpaceBefore"), () => void this.adjustTitleRoleSpacing(role, -6));
    action("plus", t("preview.titleControl.increaseSpaceBefore"), () => void this.adjustTitleRoleSpacing(role, 6));
    action("align-center", t("preview.titleControl.changeAlignment"), () => void this.cycleTitleRoleAlignment(role));
    element.after(controls);
  }

  private async editTitleRole(path: string, role: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const content = await this.app.vault.cachedRead(file);
    const normalizedRole = role.trim().toLocaleLowerCase("fr");
    const current = readTitleRoleValue(content, role);
    const next = await promptText(this.app, t("preview.titleControl.editRole", { role }), current);
    if (next === null) return;
    await this.app.vault.modify(file, setTitleRoleValue(content, role, next));

    if (normalizedRole === "titre") {
      try {
        await editFrontmatter(this.app, file, (data) => { data.title = next.trim(); });
      } catch (error) {
        console.error(`Feuillets: ${file.path}`, error);
        new Notice(t("notes.properties.saveFailed", { key: "title" }));
        await this.refreshPreview();
        return;
      }
      this.plugin.settings.manuscriptTitle = next.trim();
    } else if (normalizedRole === "auteur") {
      this.plugin.settings.manuscriptAuthor = next.trim();
    }
    await this.plugin.saveSettings?.();
    await this.refreshPreview();
  }

  /** Remplace le contenu par un message — seul cas où la zone défilable est
   * légitimement vidée. */
  private showMessage(cls: string, text: string): void {
    if (!this.scaledContainer) return;
    this.previewFrame = null;
    this.pendingFrame = null;
    this.frameLoaded = false;
    this.displayedPath = null;
    this.scaledContainer.empty();
    this.previewMessageEl = this.scaledContainer.createDiv({ cls, text });
  }

  /** Micro-correctif « message Preview résiduel » — retire le message posé
   * par `showMessage()`, et lui SEUL : `mountTemplatePreview()` ajoute la
   * nouvelle iframe à côté de lui plutôt que de le remplacer (voir
   * `previewMessageEl`). N'est appelée qu'au point où `refreshPreview()`
   * sait déjà qu'un rendu RÉUSSI va être monté — jamais quand le nouveau
   * rendu échoue ou n'a toujours aucune source, pour ne jamais masquer un
   * message légitime. */
  private clearPreviewMessage(): void {
    if (!this.previewMessageEl) return;
    this.previewMessageEl.remove();
    this.previewMessageEl = null;
  }

  private setStatus(status: PreviewStatus): void {
    this.status = status;
    this.plugin.updatePreviewStatusBar?.();
  }

  getReadingPosition(): string | null {
    const viewport = this.previewViewport;
    const pages = Array.from(this.previewFrame?.contentDocument?.querySelectorAll<HTMLElement>(".pdf-page") || []);
    if (this.closed || !viewport || viewport.clientHeight <= 0 || !pages.length) return null;
    const position = viewport.scrollTop + viewport.clientHeight / 3;
    let index = pages.findIndex((page) => this.frameTopWithinScroll() + (page.offsetTop + page.offsetHeight) * this.zoomScale >= position);
    if (index < 0) index = pages.length - 1;
    const path = this.captureBlockAnchor(position)?.path;
    const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
    return t("preview.status.position", { sheet: file instanceof TFile ? this.binderFileTitle(file) : this.getDisplayText(), page: String(index + 1), total: String(pages.length) });
  }

  /* ==================== Suivi de la scène active ======================
     Volontairement limité au CHANGEMENT DE FEUILLET, en modes Chapitre et
     Manuscrit. Le suivi au curseur qui existait ici s'auto-suspendait :
     il traitait les défilements programmatiques comme manuels (les
     événements `scroll` étant asynchrones, le drapeau se désynchronisait),
     et `selectionchange` le relançait en continu. Un déclencheur unique et
     déterministe vaut mieux qu'un suivi fin qui ne marche pas. */

  syncToActiveScene(force = false): void {
    if (this.closed) return;
    if (this.mode === "scene") return; // l'aperçu EST déjà la scène active

    const file = this.app.workspace.getActiveFile();
    if (!(file instanceof TFile)) return;

    const viewport = this.previewViewport;
    const doc = this.previewFrame?.contentDocument;
    if (!viewport || !doc) return;

    /* Chemins normalisés DES DEUX CÔTÉS avant comparaison : l'attribut est
       posé depuis `segment.path`, la recherche part de `file.path`. Les deux
       viennent d'Obsidian, mais un séparateur dupliqué ou un préfixe « ./ »
       suffirait à faire échouer une comparaison littérale — et l'échec
       serait silencieux (on ne bouge simplement pas). */
    const wanted = normalizePath(file.path);
    const target =
      doc.querySelector<HTMLElement>(`[${SOURCE_PATH_ATTR}="${escapeAttr(wanted)}"]`) ||
      Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_PATH_ATTR}]`)).find(
        (el) => normalizePath(el.getAttribute(SOURCE_PATH_ATTR) || "") === wanted
      );
    if (!target) return; // feuillet absent du rendu courant : ne rien bouger

    const targetTop = this.sectionForPath(file.path)?.top
      ?? this.frameTopWithinScroll() + target.offsetTop * this.zoomScale;
    const relative = targetTop - viewport.scrollTop;
    if (!force && relative >= 0 && relative <= viewport.clientHeight * ALREADY_VISIBLE_RATIO) return;

    viewport.scrollTop = Math.max(0, targetTop - SCROLL_TARGET_MARGIN_PX);
  }

  /* ========================== Menu de la barre ========================
     Le zoom est le SEUL menu restant. La portée se choisit au fil d'Ariane. */

  /** UN seul contrôle de zoom : ce menu remplace les cinq boutons séparés
   * (−, +, largeur, page entière, 100 %) qui encombraient la barre. */
  openZoomMenu(e: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((item) => {
      item.setTitle(t("preview.zoom.adjustToWidth"));
      item.setIcon("move-horizontal");
      item.setChecked?.(this.zoomMode === "fit-width");
      item.onClick(() => this.activateAutoMode("fit-width"));
    });
    menu.addItem((item) => {
      item.setTitle(t("preview.zoom.showFullPage"));
      item.setIcon("maximize");
      item.setChecked?.(this.zoomMode === "fit-page");
      item.onClick(() => this.activateAutoMode("fit-page"));
    });
    menu.addSeparator?.();
    for (const percent of ZOOM_STEPS) {
      menu.addItem((item) => {
        item.setTitle(`${percent} %`);
        item.setChecked?.(this.zoomMode === "manual" && Math.round(this.zoomScale * 100) === percent);
        item.onClick(() => this.setZoom(percent / 100, "manual"));
      });
    }
    this.showMenu(menu, e);
  }

  private showMenu(menu: MenuLike, e: MouseEvent): void {
    this.openMenu = menu;
    if (e && typeof menu.showAtMouseEvent === "function") menu.showAtMouseEvent(e);
    else menu.showAtPosition?.({ x: 0, y: 0 });
  }

  /* ==================== Sélection de la source suivie ==================
     PreviewView ne suit qu'UNE feuille à la fois : la feuille Markdown qui
     a réellement le focus, et seulement si son fichier appartient au
     projet. Les vues non Markdown sont ignorées, à une exception près : une
     vue Scrivening (plusieurs feuillets dans un seul panneau), qui expose
     ses propres repères de scène. */

  private activeMarkdownView(): { file: TFile | null; contentEl: HTMLElement | null; editor?: PreviewEditorLike } | null {
    const workspace = this.app.workspace as unknown as {
      getActiveViewOfType?<T>(type: unknown): T | null;
      getLeavesOfType?(type: string): Array<{ view?: { file?: unknown; contentEl?: HTMLElement; editor?: PreviewEditorLike } }>;
      getActiveFile?(): unknown;
    };
    const view = workspace.getActiveViewOfType?.<{ file?: unknown; contentEl?: HTMLElement; editor?: PreviewEditorLike }>(MarkdownView);
    if (view) return { file: view.file instanceof TFile ? view.file : null, contentEl: view.contentEl || null, editor: view.editor };

    /* Repli (et seul chemin dans les tests) : la feuille Markdown dont le
       fichier EST le fichier actif. Sans repère de focus disponible, c'est
       la meilleure approximation — jamais « la première feuille venue ». */
    const active = workspace.getActiveFile?.();
    if (!(active instanceof TFile)) return null;
    for (const leaf of workspace.getLeavesOfType?.("markdown") || []) {
      const candidate = leaf?.view;
      if (candidate?.file instanceof TFile && candidate.file.path === active.path) {
        return { file: candidate.file, contentEl: candidate.contentEl || null, editor: candidate.editor };
      }
    }
    return null;
  }

  /** (Re)branche l'écoute de défilement sur le panneau source pertinent.
   * Idempotent : rebrancher sur le même élément ne pose pas un second
   * écouteur (fuite classique quand la feuille active change souvent).
   *
   * LOT 3, ordre de priorité : 1. Continu LIÉ (linkedContinuView()) —
   * TOUJOURS vérifié en premier, y compris quand `preferredMarkdown` est
   * fourni : un clic dans le Binder ne doit jamais déconnecter Continu ;
   * 2. MarkdownView historique ; 3. aucune source. */
  bindSourcePane(preferredMarkdown?: { file: TFile | null; contentEl: HTMLElement | null }): void {
    if (this.closed) return;
    if (!this.syncScrollEnabled) {
      this.stopContinuousSync();
      return;
    }

    let kind: "markdown" | "continu" | null = null;
    let scroller: HTMLElement | null = null;
    let path: string | null = null;

    const continu = this.linkedContinuView();
    if (continu) {
      kind = "continu";
      scroller = continu.getScrollElement();
      path = continu.getScrollAnchor()?.path ?? null;
    } else {
      const markdown = preferredMarkdown || this.activeMarkdownView();
      if (markdown && this.isPreviewableFile(markdown.file)) {
        if (this.synchronizedFeuilletPath && markdown.file?.path !== this.synchronizedFeuilletPath) {
          // Le changement de focus ne doit jamais substituer une autre scène
          // à celle que l'utilisatrice vient explicitement d'ouvrir.
          this.stopContinuousSync();
          return;
        }
        kind = "markdown";
        path = markdown.file?.path ?? null;
        scroller = findSourceScroller(markdown.contentEl) as HTMLElement | null;
      }
    }

    /* Aucun candidat trouvé alors qu'une feuille était déjà suivie : on la
       GARDE tant qu'elle existe encore.
       C'est indispensable, et pas une commodité : dès que l'utilisatrice
       clique (ou défile) dans l'aperçu, c'est LUI qui devient la feuille
       active — il n'y a alors plus aucune vue Markdown active, et débrancher
       ici tuerait la synchronisation aperçu → éditeur au moment précis où
       elle sert. Même chose pour un fichier hors projet ouvert à côté :
       « ignorer » veut dire ne pas le suivre, pas oublier le feuillet
       qu'on suivait. Une feuille réellement fermée, elle, est détachée du
       document et libère donc bien son écouteur. */
    if (!scroller && this.syncScroller && isStillAttached(this.syncScroller)) {
      return;
    }


    if (scroller !== this.syncScroller) {
      this.syncScrollerCleanup?.();
      this.syncScrollerCleanup = null;
      this.syncScroller = scroller;
      this.sourceScrollTop = scroller?.scrollTop ?? null;
      this.syncingFromPreview = false;
      if (scroller && typeof scroller.addEventListener === "function") {
        const handler = (): void => this.onSourceScroll();
        const interact = (event: Event): void => {
          this.openVisibleRequestId++;
          this.preservingPreviewScrollRequestId = null;
          this.syncingFromPreview = false;
          this.lastPreviewScrollAt = 0;
          if (event.type === "wheel" || event.type === "pointerdown") {
            this.lastEditorCursorRevealAt = 0;
          }
        };
        scroller.addEventListener("scroll", handler);
        for (const event of ["wheel", "pointerdown", "keydown"]) scroller.addEventListener(event, interact, { passive: true, capture: true });
        this.syncScrollerCleanup = () => {
          scroller.removeEventListener("scroll", handler);
          for (const event of ["wheel", "pointerdown", "keydown"]) scroller.removeEventListener(event, interact, true);
        };
      }
    }
    this.syncKind = kind;
    this.syncSourcePath = path;
    if (this.followedEl) this.followedEl.textContent = path || t("preview.noEditorFollowed");
  }

  /** Détache l'écoute sans forcément oublier le feuillet choisi : un focus
   * temporaire sur l'aperçu ne doit pas casser le suivi contextuel. */
  private stopContinuousSync(clearSynchronizedFeuillet = false): void {
    this.syncScrollerCleanup?.();
    this.syncScrollerCleanup = null;
    this.syncScroller = null;
    this.syncKind = null;
    this.sourceScrollTop = null;
    this.syncSourcePath = null;
    this.syncingFromEditor = false;
    this.syncingFromPreview = false;
    this.lastSourceScrollAt = 0;
    this.lastPreviewScrollAt = 0;
    this.lastEditorCursorRevealAt = 0;
    this.cancelFrame(this.syncHandle);
    this.syncHandle = null;
    this.syncJob = null;
    if (clearSynchronizedFeuillet) this.synchronizedFeuilletPath = null;
    for (const handle of this.releaseHandles) this.cancelFrame(handle);
    this.releaseHandles = [];
  }

  /* ==================== Synchronisation du défilement ==================
     Deux sens, un seul interrupteur. Aucune de ces routines ne rend ni ne
     compile quoi que ce soit : elles ne font que déplacer un `scrollTop`. */

  private onSourceScroll(): void {
    if (this.closed || !this.syncScrollEnabled) return;
    if (this.syncScroller) {
      const top = this.syncScroller.scrollTop;
      if (top === this.sourceScrollTop) return;
      this.sourceScrollTop = top;
    }
    if (this.preservingPreviewScrollRequestId !== null) return;
    // Écho de NOTRE propre correction : surtout ne pas le prendre pour un
    // geste de l'utilisatrice, sinon les deux panneaux se poursuivent.
    if (this.syncingFromPreview) return;
    if (this.syncKind === "continu") this.lastPreviewScrollAt = 0;
    this.lastSourceScrollAt = Date.now();
    this.scheduleSync(() => this.applySourceToPreview());
  }

  private cancelAutoOpenVisible(): void {
    if (this.autoOpenVisibleTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.autoOpenVisibleTimer);
      this.autoOpenVisibleTimer = null;
    }
  }

  private onPreviewInteraction(): void {
    this.cancelAutoOpenVisible();
    this.openVisibleRequestId++;
    this.preservingPreviewScrollRequestId = null;
    this.syncingFromEditor = false;
    this.syncingFromPreview = false;
    this.lastSourceScrollAt = 0;
    this.lastEditorCursorRevealAt = 0;
    this.lastPreviewScrollAt = Date.now();
    this.cancelFrame(this.syncHandle);
    this.syncHandle = null;
    this.syncJob = null;
    this.markFollowedBlock([]);
  }

  private onPreviewScroll(): void {
    if (this.closed) return;
    // Un scroll que nous venons de produire pour la synchronisation ne doit
    // pas être pris pour une lecture manuelle, sinon il bloquerait la mise à
    // jour source → aperçu qui vient justement de le provoquer.
    const programmatic = this.syncingFromEditor;
    if (!programmatic) {
      this.markFollowedBlock([]);
      this.lastPreviewScrollAt = Date.now();
      if (this.syncKind === "continu") {
        this.openVisibleRequestId++;
        this.syncingFromPreview = false;
        this.lastSourceScrollAt = 0;
      }
    }
    if (this.isLongFormPreview) this.scheduleVisibleFeuilletUpdate();
    else this.updateVisibleFeuillet();
    if (!programmatic && this.isAutoOpenPreview) this.scheduleAutoOpenVisibleFeuillet();
    if (!this.syncScrollEnabled) return;
    if (programmatic) return;
    this.scheduleSync(() => this.applyPreviewToSource());
  }

  /** Au plus UN recalcul par frame, quel que soit le nombre d'événements
   * `scroll` reçus entre-temps — c'est le dernier état qui compte. */
  private scheduleSync(job: () => void): void {
    this.syncJob = job;
    if (this.syncHandle) return;
    this.syncHandle = this.requestFrame(() => {
      this.syncHandle = null;
      const pending = this.syncJob;
      this.syncJob = null;
      if (!this.closed) pending?.();
    });
  }

  private requestFrame(cb: () => void): { id: number; kind: "frame" | "timeout" } | null {
    if (typeof window === "undefined") return null;
    if (typeof window.requestAnimationFrame === "function") {
      return { id: window.requestAnimationFrame(() => cb()), kind: "frame" };
    }
    return { id: window.setTimeout(cb, 0), kind: "timeout" };
  }

  private cancelFrame(handle: { id: number; kind: "frame" | "timeout" } | null): void {
    if (!handle || typeof window === "undefined") return;
    if (handle.kind === "frame" && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(handle.id);
    else if (handle.kind === "timeout") window.clearTimeout(handle.id);
  }

  private scheduleVisibleFeuilletUpdate(): void {
    if (this.visibleFeuilletHandle) return;
    this.visibleFeuilletHandle = this.requestFrame(() => {
      this.visibleFeuilletHandle = null;
      this.updateVisibleFeuillet();
    });
  }

  /** Après l'arrêt du geste, ouvre uniquement le dernier feuillet atteint.
   * Le délai évite de faire défiler l'éditeur à travers toutes les scènes
   * croisées pendant une inertie de trackpad. */
  private scheduleAutoOpenVisibleFeuillet(): void {
    if (typeof window === "undefined") return;
    // LOT 3, §19 : un scroll Preview lié à Continu déplace Continu, jamais
    // openFile() — l'ouverture automatique historique ne doit jamais
    // remplacer Continu par un Markdown ni créer de leaf.
    if (this.linkedContinuView()) return;
    if (this.autoOpenVisibleTimer !== null) window.clearTimeout(this.autoOpenVisibleTimer);
    this.autoOpenVisibleTimer = window.setTimeout(() => {
      this.autoOpenVisibleTimer = null;
      if (this.closed || !this.isAutoOpenPreview || this.linkedContinuView()) return;
      const path = this.visibleFeuilletPathAtViewport();
      if (!path || path === this.synchronizedFeuilletPath) return;
      void this.openVisibleFeuillet({ focusEditor: false, alignFromPreview: true, origin: "auto" });
    }, AUTO_OPEN_VISIBLE_DELAY_MS);
  }

  /** Détermine le feuillet lu au tiers supérieur du viewport, sans rendu. */
  private updateVisibleFeuillet(): void {
    this.setStatus(this.status);
    if (!this.isLongFormPreview) return;
    const path = this.visibleFeuilletPathAtViewport();
    if (path === this.visibleFeuilletPath) return;
    this.visibleFeuilletPath = path;
    this.updateUI();
  }

  /** Lit la cible dans le DOM actuellement affiché. Cette méthode est aussi
   * appelée au clic : une frame de scroll encore en attente ne peut donc
   * jamais ouvrir le feuillet précédemment visible. */
  private visibleFeuilletPathAtViewport(): string | null {
    const viewport = this.previewViewport;
    const doc = this.previewFrame?.contentDocument;
    if (!viewport || !doc) return null;
    const marks = Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_PATH_ATTR}]`));
    if (!marks.length) return null;
    const stackTop = this.frameTopWithinScroll();
    const reference = viewport.scrollTop + (viewport.clientHeight || 0) / 3;
    /* Après pagination, chaque section peut vivre dans son propre
       `.pdf-page-content` : son `offsetTop` est alors local à la page (et
       plusieurs sections valent 0). La coordonnée de layout de l'iframe est
       la seule position commune fiable. Le repli offsetTop garde les DOM
       minimaux et les moteurs ne fournissant pas de rectangle. */
    const rectTops = marks.map((el) => el.getBoundingClientRect?.().top);
    const useLayoutCoordinates = rectTops.some((top) => Number.isFinite(top) && top !== 0);
    const tops = marks.map((el, index) => {
      const rectTop = rectTops[index];
      /* getBoundingClientRect() inclut déjà `transform: scale(...)` de la
         pile de pages. Le multiplier une seconde fois éloignait le titre
         de son contenu dès que le zoom n'était pas 100 %. */
      if (useLayoutCoordinates && Number.isFinite(rectTop)) return { top: rectTop, scaled: true };
      return { top: Number(el.offsetTop) || 0, scaled: false };
    });
    const candidates = marks.map((el, index) => {
      const top = stackTop + tops[index].top * (tops[index].scaled ? 1 : this.zoomScale);
      const nextTop = tops[index + 1];
      const bottom = index + 1 < tops.length
        ? stackTop + nextTop.top * (nextTop.scaled ? 1 : this.zoomScale)
        : stackTop + (this.naturalPagesHeight || 0) * this.zoomScale;
      const visible = Math.max(0, Math.min(bottom, viewport.scrollTop + viewport.clientHeight) - Math.max(top, viewport.scrollTop));
      return { path: el.getAttribute(SOURCE_PATH_ATTR), distance: Math.abs(top - reference), visible };
    }).filter((item): item is { path: string; distance: number; visible: number } => !!item.path);
    candidates.sort((a, b) => a.distance - b.distance || b.visible - a.visible);
    return candidates[0]?.path || null;
  }

  /** Relâche un drapeau seulement à la frame SUIVANTE : l'événement
   * `scroll` provoqué par une écriture de `scrollTop` est asynchrone, le
   * relâcher immédiatement le laisserait passer pour un geste manuel. */
  private releaseAfterFrame(release: () => void): void {
    const handle = this.requestFrame(() => {
      if (handle) {
        const i = this.releaseHandles.indexOf(handle);
        if (i >= 0) this.releaseHandles.splice(i, 1);
      }
      release();
    });
    if (handle) this.releaseHandles.push(handle);
    else release();
  }

  /** Intervalle occupé, dans le défilement de l'aperçu, par le feuillet
   * `path`. `null` dès qu'aucun repère n'existe (mode Scène : l'aperçu EST
   * le feuillet, la progression globale suffit et est exacte). */
  private sectionForPath(path: string | null): ScrollSection | null {
    if (!path) return null;
    const doc = this.previewFrame?.contentDocument;
    if (!doc) return null;
    const marks = Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_PATH_ATTR}]`));
    if (!marks.length) return null;

    const wanted = normalizePath(path);
    const index = marks.findIndex((el) => normalizePath(el.getAttribute(SOURCE_PATH_ATTR) || "") === wanted);
    if (index < 0) return null;

    const stackTop = this.frameTopWithinScroll();
    /* Même référentiel que la détection du feuillet visible. Après
       pagination, `offsetTop` est local à `.pdf-page-content` et vaut
       souvent 0 pour plusieurs scènes. Les rectangles sont, eux, exprimés
       dans un référentiel commun et incluent déjà le zoom CSS. */
    const rectTops = marks.map((el) => el.getBoundingClientRect?.().top);
    const useLayoutCoordinates = rectTops.some((value) => Number.isFinite(value) && value !== 0);
    const positions = marks.map((el, markIndex) => {
      const rectTop = rectTops[markIndex];
      if (useLayoutCoordinates && Number.isFinite(rectTop)) return stackTop + rectTop;
      return stackTop + (Number(el.offsetTop) || 0) * this.zoomScale;
    });
    const top = positions[index];
    const end =
      index + 1 < marks.length
        ? positions[index + 1]
        : stackTop + (this.naturalPagesHeight ?? 0) * this.zoomScale;
    return { top, height: Math.max(0, end - top) };
  }

  /** Position visée dans l'aperçu pour l'état actuel du panneau source.
   * LOT 3 : seulement atteint pour `syncKind === "markdown"` — la branche
   * "continu" est traitée en amont par applySourceToPreview() via
   * scrollPreviewToAnchor(), jamais ici (voir linkedContinuView()). */
  private previewTarget(): number | null {
    const viewport = this.previewViewport;
    const scroller = this.syncScroller;
    if (!viewport || !scroller) return null;

    const globalProgress = scrollProgress(scroller);
    const path = this.syncSourcePath;
    const progress = globalProgress;

    const section = this.sectionForPath(path);
    // Aucun repère : progression relative pure (repli historique).
    if (!section) return scrollTopForProgress(viewport, globalProgress);

    /* Correctif STRICTEMENT limité à l'aperçu MONO-feuillet. Là, une section
       dégénérée (plus courte que le cadre) fige `scrollTopWithinSection` sur
       `section.top` quelle que soit la progression — panne mesurée en
       conditions réelles — et la progression globale est le repli exact,
       puisque la section EST le document.

       En MULTI-feuillets (Dossier, Projet, Chapitre, Partie), une section
       plus courte que le cadre est au contraire le cas NORMAL : le feuillet
       est rendu et paginé, il occupe bien moins de hauteur que dans
       l'éditeur. Y appliquer un repli quel qu'il soit désactive la
       synchronisation là où elle sert le plus. Comportement historique donc
       inchangé ici. */
    /* Aperçu MONO-feuillet dont la section n'a aucune amplitude : la section
       EST le document, la progression globale est alors exacte. Seul repli
       conservé — les sections des aperçus multi-feuillets sont de nouveau
       mesurées correctement depuis que le repérage par bloc a son propre
       attribut (voir SOURCE_BLOCK_PATH_ATTR). */
    if (!this.isLongFormPreview && !this.sectionHasUsableRange(section)) {
      return scrollTopForProgress(viewport, globalProgress);
    }
    return scrollTopWithinSection(section, viewport.clientHeight || 0, progress);
  }

  /** Une section ne peut porter une progression que si elle est PLUS HAUTE
   * que le cadre qui l'affiche. Sinon `section.height - clientHeight` est nul
   * ou négatif, et les deux conversions de preview-scroll-sync.ts s'effondrent
   * en constantes : `scrollTopWithinSection` renvoie `section.top` pour
   * n'importe quelle progression, et `progressWithinSection` renvoie 0 pour
   * n'importe quelle position. Les DEUX sens de la synchronisation se figent
   * alors en même temps — c'est la panne observée, mesurée en conditions
   * réelles (cible constante à 10⁻¹⁴ près pendant que la source défilait).
   * Dans ce cas la progression GLOBALE est le repli déjà prévu par la
   * hiérarchie documentée du module, et elle est même exacte quand l'aperçu
   * ne contient qu'un seul feuillet. */
  private sectionHasUsableRange(section: ScrollSection): boolean {
    return section.height - (this.previewViewport?.clientHeight || 0) > 0;
  }

  /* ========================= LOT 3 — pont Continu ======================
   * Continu fournit une ENTRÉE différente au pipeline Preview EXISTANT ;
   * une fois cette entrée fournie, le pipeline (Markdown → HTML, pagination,
   * hyphenation, templates) reste identique — voir readFileForPreview et
   * la barrière du lot. Rien ci-dessous ne touche au rendu. */

  /** Continu réellement LIÉ à CET aperçu — l'UNIQUE définition. Ordre de
   * résolution (micro-correctif « lien Continu ↔ Preview ») :
   *
   *  1. le LIEN EXPLICITE (`explicitContinuSource`, posé par
   *     `openScopeWithPreviewBesideLeaf` au moment de l'ouverture côte à
   *     côte) — retenu SEULEMENT si les deux CompileScope (Preview et cette
   *     source) restent structurellement égaux (compileScopesEqual, jamais
   *     une comparaison par référence) : le simple fait d'avoir une
   *     référence explicite ne suffit jamais seul, une navigation manuelle
   *     du fil d'Ariane de l'Aperçu sur un autre scope détache donc
   *     naturellement ce lien ;
   *  2. à défaut, repli EXACT sur le Continu central de travail
   *     (`plugin.getCentralContinuView?.()`), avec le même contrôle
   *     `compileScopesEqual()` ;
   *  3. sinon `null` — par exemple après un clic manuel dans le fil
   *     d'Ariane de l'Aperçu (§22 du lot 3) : Preview cesse alors de suivre
   *     Continu jusqu'à la prochaine action Binder/Continu qui les réaligne,
   *     jamais l'inverse. */
  private linkedContinuView(): ContinuSourceView | null {
    const explicit = this.explicitContinuSource;
    if (
      explicit &&
      this.compileScope &&
      explicit.compileScope &&
      compileScopesEqual(this.compileScope, explicit.compileScope)
    ) {
      return explicit;
    }

    const continu = this.plugin.getCentralContinuView?.();
    if (!continu) return null;
    if (!this.compileScope || !continu.compileScope) return null;
    if (!compileScopesEqual(this.compileScope, continu.compileScope)) return null;
    return continu;
  }

  /** Ancre { path, progress } du feuillet réellement visible dans l'Aperçu,
   * au sens des mêmes repères `data-source-path` que le reste de la
   * synchronisation — jamais un ratio scrollTop global. `null` si le
   * viewport, le feuillet visible ou sa section sont indisponibles. */
  private previewAnchorAtViewport(): ScriveningsScrollAnchor | null {
    const viewport = this.previewViewport;
    if (!viewport) return null;
    const block = this.captureBlockAnchor();
    const path = block?.path || this.visibleFeuilletPathAtViewport();
    if (!path) return null;
    const section = this.sectionForPath(path);
    if (!section) return null;
    const anchor: ScriveningsScrollAnchor = { path, progress: progressWithinSection(viewport.scrollTop, section, viewport.clientHeight || 0) };
    if (block) {
      const fragments = this.fragmentsForAnchor({ ...anchor, block: { ...block, viewportRatio: 0 } });
      const height = fragments.reduce((total, fragment) => total + fragment.getBoundingClientRect().height, 0);
      if (height > 0) {
        const position = viewport.scrollTop - this.frameTopWithinScroll();
        const elapsed = fragments.reduce((total, fragment) => {
          const rect = fragment.getBoundingClientRect();
          return total + Math.min(rect.height, Math.max(0, position - rect.top));
        }, 0);
        anchor.block = { line: block.line, col: block.col, progress: elapsed / height, viewportRatio: 0 };
      }
    }
    return anchor;
  }

  private fragmentsForAnchor(anchor: ScriveningsScrollAnchor): HTMLElement[] {
    const block = anchor.block;
    const doc = this.previewFrame?.contentDocument;
    if (!block || !doc) return [];
    const elements = Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_BLOCK_PATH_ATTR}]`));
    const first = elements.find((element) => element.getAttribute(SOURCE_BLOCK_PATH_ATTR) === anchor.path
      && Number(element.getAttribute(SOURCE_START_LINE_ATTR)) <= block.line
      && Number(element.getAttribute(SOURCE_END_LINE_ATTR)) >= block.line);
    if (!first) return [];
    return elements.filter((element) => element.getAttribute(SOURCE_BLOCK_PATH_ATTR) === anchor.path
      && element.getAttribute(SOURCE_START_LINE_ATTR) === first.getAttribute(SOURCE_START_LINE_ATTR)
      && element.getAttribute(SOURCE_START_COL_ATTR) === first.getAttribute(SOURCE_START_COL_ATTR)
      && element.getBoundingClientRect().height > 0);
  }

  private getPreviewTextIndex(): ReturnType<typeof indexPreviewText> | null {
    if (!this.textIndex && this.previewFrame?.contentDocument) {
      this.textIndex = indexPreviewText(this.previewFrame.contentDocument);
    }
    return this.textIndex;
  }

  private textBlockAt(path: string, position: TextPosition) {
    return this.getPreviewTextIndex()?.paths.get(path)?.find((block) =>
      compareTextPositions(block.start, position) <= 0 && compareTextPositions(position, block.end) <= 0);
  }

  private markSourcePosition(path: string, position: TextPosition): HTMLElement | null {
    const doc = this.previewFrame?.contentDocument;
    if (!doc?.body) return null;
    doc.querySelector(".feuillets-preview-caret-marker")?.remove();
    const block = this.textBlockAt(path, position);
    const blocks = this.getPreviewTextIndex()?.paths.get(path);
    const fallback = block ?? blocks?.find((candidate) => candidate.start.line >= position.line) ?? blocks?.[blocks.length - 1];
    const fragment = fallback?.fragments.find((candidate) => candidate.getBoundingClientRect().height > 0);
    if (!fragment) return null;
    const range = block?.caretAt(position);
    const lineRect = range?.getBoundingClientRect();
    const precise = !!lineRect && lineRect.height > 0;
    const rect = precise ? lineRect : fragment.getBoundingClientRect();
    const marker = createFrameElement(doc, "span");
    marker.classList.add("feuillets-preview-caret-marker");
    marker.classList.toggle("is-block-fallback", !precise);
    marker.setAttribute("aria-hidden", "true");
    marker.dataset.path = path;
    marker.dataset.line = String(position.line);
    marker.dataset.ch = String(position.ch);
    marker.dataset.precision = precise ? "line" : "block";
    const bounds = range?.startContainer.parentElement?.closest(`[${SOURCE_BLOCK_PATH_ATTR}]`)?.getBoundingClientRect() || fragment.getBoundingClientRect();
    marker.style.left = `${Math.max(0, bounds.left - 6)}px`;
    marker.style.top = `${rect.top}px`;
    marker.style.height = `${precise ? rect.height : Math.min(12, rect.height)}px`;
    doc.body.appendChild(marker);
    return marker;
  }

  private revealCaretMarker(marker: HTMLElement | null, fromFocusedMarkdown = false): boolean {
    const viewport = this.previewViewport;
    if (!marker || !viewport || this.syncingFromPreview || this.preservingPreviewScrollRequestId !== null) return false;
    if (!fromFocusedMarkdown && Date.now() - this.lastPreviewScrollAt < SCROLL_SYNC_SUSPEND_MS) return false;
    const rect = marker.getBoundingClientRect();
    const top = this.frameTopWithinScroll() + rect.top - viewport.scrollTop;
    const bottom = top + rect.height;
    if (top >= 0 && bottom <= viewport.clientHeight) return false;
    const delta = top + rect.height / 2 - viewport.clientHeight / 2;
    const target = Math.max(0, Math.min(scrollableAmount(viewport), viewport.scrollTop + delta));
    if (Math.abs(target - viewport.scrollTop) < 1) return false;
    this.syncingFromEditor = true;
    viewport.scrollTop = target;
    this.releaseAfterFrame(() => { this.syncingFromEditor = false; });
    return true;
  }

  private editorMatchesPreview(path: string, editor: PreviewEditorLike): boolean {
    const raw = this.displayedSourceBlocks.get(path)?.raw;
    if (raw === undefined) return !this.textIndex;
    const cm = editor.cm;
    if (!cm) return editor.getValue() === raw;
    const doc = cm.state.doc;
    const cache = this.verifiedEditorText.get(cm);
    if (cache?.doc === doc && cache.raw === raw) return cache.matches;
    const matches = doc.toString() === raw.replace(/\r\n/g, "\n");
    this.verifiedEditorText.set(cm, { doc, raw, matches });
    return matches;
  }

  private editorOffset(cm: CursorEditorView, position: TextPosition): number | null {
    if (position.line < 0 || position.line >= cm.state.doc.lines) return null;
    const line = cm.state.doc.line(position.line + 1);
    return position.ch >= 0 && position.ch <= line.length ? line.from + position.ch : null;
  }

  private editorPosition(cm: CursorEditorView, offset: number): TextPosition {
    const line = cm.state.doc.lineAt(offset);
    return { line: line.number - 1, ch: offset - line.from };
  }

  private clearMarkdownCorrespondence(): void {
    this.cancelFrame(this.correspondenceHandle);
    this.correspondenceHandle = null;
    this.revealCorrespondence = false;
    this.previewPoint = null;
    this.correspondencePath = null;
    const doc = this.previewFrame?.contentDocument;
    doc?.querySelector(".feuillets-preview-caret-marker")?.remove();
    showPreviewTextHighlight(doc);
    if (this.correspondenceEditor) showEditorCorrespondence(this.correspondenceEditor, null);
    this.correspondenceEditor = null;
  }

  private scheduleMarkdownCorrespondence(reveal = false): void {
    if (this.closed || this.linkedContinuView() || typeof this.previewFrame?.contentDocument?.getSelection !== "function") return;
    this.revealCorrespondence ||= reveal;
    if (this.correspondenceHandle) return;
    this.correspondenceHandle = this.requestFrame(() => {
      this.correspondenceHandle = null;
      const reveal = this.revealCorrespondence;
      this.revealCorrespondence = false;
      this.updateMarkdownCorrespondence(reveal);
    });
  }

  private readPreviewSelection(doc: Document): PreviewSourceSelection | null {
    const selection = doc.getSelection();
    if (!doc.hasFocus() || !selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const point = (node: Node, offset: number, previous: boolean) => {
      const element = node.parentElement?.closest(`[${SOURCE_BLOCK_PATH_ATTR}]`);
      return element ? this.textIndex?.elements.get(element)?.pointAt(node, offset, previous) : null;
    };
    const from = point(range.startContainer, range.startOffset, false);
    const to = point(range.endContainer, range.endOffset, true);
    if (!from || !to || from.path !== to.path || compareTextPositions(from, to) >= 0) return null;
    const backwards = selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset;
    return { path: from.path, from, to, head: backwards ? from : to };
  }

  private showMarkdownCorrespondence(cm: CursorEditorView, source: PreviewSourceSelection, nativeSelection: boolean): void {
    if (this.correspondenceEditor && this.correspondenceEditor !== cm) {
      showEditorCorrespondence(this.correspondenceEditor, null);
    }
    this.correspondenceEditor = cm;
    if (cm.hasFocus) {
      showEditorCorrespondence(cm, null);
      return;
    }
    const offset = this.editorOffset(cm, source.head);
    const from = this.editorOffset(cm, source.from);
    const to = this.editorOffset(cm, source.to);
    if (offset === null || from === null || to === null) {
      showEditorCorrespondence(cm, null);
      return;
    }
    if (nativeSelection) {
      showEditorCorrespondence(cm, { path: source.path, from, to });
      if (this.previewFrame?.contentDocument?.hasFocus()) {
        const reveal = previewEditorScrollEffect(cm, offset);
        if (reveal) {
          this.syncingFromPreview = true;
          cm.dispatch({ effects: reveal });
          this.releaseAfterFrame(() => { this.syncingFromPreview = false; });
        }
      }
    } else {
      const line = cm.state.doc.lineAt(offset);
      const word = previewWordAt(line.text, offset - line.from);
      showEditorCorrespondence(cm, {
        path: source.path, caret: offset, from: word ? line.from + word.from : offset, to: word ? line.from + word.to : offset,
      });
    }
  }

  private updateMarkdownCorrespondence(reveal: boolean): void {
    const doc = this.previewFrame?.contentDocument;
    if (this.closed || this.linkedContinuView() || !doc) return;
    const active = this.activeMarkdownView();
    const activePath = active?.file?.path;
    const previewSelection = this.readPreviewSelection(doc);
    const path = previewSelection?.path ?? this.previewPoint?.path ?? activePath ?? this.correspondencePath ?? this.syncSourcePath;
    const file = path && this.app.vault.getAbstractFileByPath(path);
    const editor = file instanceof TFile ? activePath === path && active?.editor ? active.editor : this.editorForFile(file) : null;
    if (!path || !editor || !this.getPreviewTextIndex()?.paths.has(path) || !this.editorMatchesPreview(path, editor)) {
      this.clearMarkdownCorrespondence();
      return;
    }
    this.correspondencePath = path;
    const cm = editor.cm;
    if (cm?.hasFocus) this.previewPoint = null;
    const cursor = editor.getCursor?.();
    const main = cm?.state.selection.main;
    const head = main && cm ? this.editorPosition(cm, main.head) : cursor;
    if (!head) return;
    const from = main && cm ? this.editorPosition(cm, main.from) : head;
    const to = main && cm ? this.editorPosition(cm, main.to) : head;
    const source = previewSelection ?? this.previewPoint ?? { path, from, to, head };
    const marker = this.markSourcePosition(path, source.head);
    if (cm) this.showMarkdownCorrespondence(cm, source, !!previewSelection || (!this.previewPoint && !main?.empty));

    if (previewSelection || this.previewPoint || doc.hasFocus()) {
      showPreviewTextHighlight(doc);
    } else if (main && !main.empty) {
      const ranges = this.textIndex?.paths.get(path)?.flatMap((block) => block.selectionBetween(from, to)) ?? [];
      showPreviewTextHighlight(doc, "selection", ranges);
    } else {
      showPreviewTextHighlight(doc, "word", this.textBlockAt(path, head)?.wordAt(head));
    }
    if (reveal && !doc.hasFocus() && !this.previewPoint && this.revealCaretMarker(marker, true)) {
      this.lastEditorCursorRevealAt = Date.now();
    }
  }

  onEditorCursorChanged(change: EditorCursorChange): void {
    if (this.closed || this.linkedContinuView()) return;
    const active = this.activeMarkdownView();
    if (active?.file && active.file.path !== change.filePath) return;
    if (active?.editor?.cm && change.view && active.editor.cm !== change.view) return;
    if (!active && this.correspondencePath !== change.filePath && this.syncSourcePath !== change.filePath) return;
    if (change.docChanged || change.view?.hasFocus) this.previewPoint = null;
    this.scheduleMarkdownCorrespondence(!change.focusChanged && change.selectionSet !== false);
  }

  onContinuSelectionChanged(source: ContinuSourceView): void {
    if (this.closed || this.linkedContinuView() !== source) return;
    const position = source.getSourcePosition?.();
    if (!position) return;
    const marker = this.markSourcePosition(position.path, position);
    this.revealCaretMarker(marker);
  }

  private sourcePositionAtClick(block: Element, event: { clientX?: number; clientY?: number }): TextPosition {
    const line = Number(block.getAttribute(SOURCE_START_LINE_ATTR));
    const ch = Number(block.getAttribute(SOURCE_START_COL_ATTR));
    if (event.clientX === undefined || event.clientY === undefined) return { line, ch };
    const doc = this.previewFrame?.contentDocument;
    const caret = doc?.caretPositionFromPoint?.(event.clientX, event.clientY);
    // Older mobile WebKit only provides the Range variant of this API.
    const legacyDoc: { caretRangeFromPoint?(x: number, y: number): Range | null } | null | undefined = doc;
    const legacy = typeof doc?.caretPositionFromPoint !== "function" ? legacyDoc?.caretRangeFromPoint?.(event.clientX, event.clientY) : null;
    const node = caret?.offsetNode ?? legacy?.startContainer;
    if (!node) return { line, ch };
    const point = this.getPreviewTextIndex()?.elements.get(block)?.pointAt(node, caret?.offset ?? legacy?.startOffset ?? 0);
    return point ? { line: point.line, ch: point.ch } : { line, ch };
  }

  private markFollowedBlock(fragments: HTMLElement[]): void {
    const doc = this.previewFrame?.contentDocument;
    if (!doc) return;
    for (const element of Array.from(doc.querySelectorAll<HTMLElement>(".feuillets-preview-followed-block"))) element.classList.remove("feuillets-preview-followed-block");
    for (const element of fragments) element.classList.add("feuillets-preview-followed-block");
  }

  /** Replace le viewport de l'Aperçu sur `anchor` — même repérage de
   * section que le reste de la synchronisation (sectionForPath), jamais un
   * ratio global. Sans effet si `anchor.path` n'a aucune section dans le
   * rendu courant, ou si la cible est à moins d'1 px de la position
   * actuelle (aucune écriture inutile de scrollTop). Met à jour le feuillet
   * visible via le mécanisme EXISTANT après déplacement — aucun breadcrumb
   * propre à Continu. */
  private scrollPreviewToAnchor(anchor: ScriveningsScrollAnchor): void {
    const viewport = this.previewViewport;
    if (!viewport) return;
    const section = this.sectionForPath(anchor.path);
    if (!section) return;
    const fragments = this.fragmentsForAnchor(anchor);
    let raw = scrollTopWithinSection(section, viewport.clientHeight || 0, anchor.progress);
    if (anchor.block && fragments.length) {
      const start = Number(fragments[0].getAttribute(SOURCE_START_LINE_ATTR));
      const end = Number(fragments[0].getAttribute(SOURCE_END_LINE_ATTR));
      const progress = Math.min(1, Math.max(0, (anchor.block.line - start + anchor.block.progress) / (end - start + 1)));
      let remaining = fragments.reduce((height, fragment) => height + fragment.getBoundingClientRect().height, 0) * progress;
      for (let index = 0; index < fragments.length; index++) {
        const rect = fragments[index].getBoundingClientRect();
        if (remaining <= rect.height || index === fragments.length - 1) {
          raw = this.frameTopWithinScroll() + rect.top + remaining - anchor.block.viewportRatio * viewport.clientHeight;
          break;
        }
        remaining -= rect.height;
      }
    }
    this.markFollowedBlock(fragments);
    const cursor = this.linkedContinuView()?.getSourcePosition?.();
    if (cursor) this.markSourcePosition(cursor.path, cursor);
    const maxScrollTop = Math.max(0, scrollableAmount(viewport));
    const target = Math.max(0, Math.min(raw, maxScrollTop));
    if (Math.abs(target - viewport.scrollTop) < 1) return;
    viewport.scrollTop = target;
    this.updateVisibleFeuillet();
  }

  applySourceToPreview(): void {
    if (this.closed || !this.syncScrollEnabled) return;
    const viewport = this.previewViewport;
    if (!viewport || !this.syncScroller) return;
    // L'utilisatrice défile l'aperçu en ce moment : on ne lui reprend pas
    // la main (reprise automatique après une courte inactivité).
    if (Date.now() - this.lastPreviewScrollAt < SCROLL_SYNC_SUSPEND_MS) return;

    // LOT 3 — Continu → Preview : l'ancre EXACTE de Continu, jamais un ratio
    // de progression globale (voir scrollPreviewToAnchor, seule écriture de
    // scrollTop pour cette branche — ses propres garde-fous de seuil/bornage
    // remplacent SCROLL_SYNC_EPSILON_PX pour ce cas).
    if (this.syncKind === "continu") {
      const continu = this.linkedContinuView();
      if (!continu) return;
      const anchor = continu.getScrollAnchor();
      if (!anchor) return;
      this.syncingFromEditor = true;
      this.scrollPreviewToAnchor(anchor);
      this.releaseAfterFrame(() => { this.syncingFromEditor = false; });
      return;
    }

    if (Date.now() - this.lastEditorCursorRevealAt < SCROLL_SYNC_SUSPEND_MS) return;

    const target = this.previewTarget();
    if (target == null) return;
    const clamped = Math.max(0, Math.min(target, scrollableAmount(viewport)));
    if (Math.abs(clamped - viewport.scrollTop) < SCROLL_SYNC_EPSILON_PX) return;

    this.syncingFromEditor = true;
    viewport.scrollTop = clamped;
    this.releaseAfterFrame(() => { this.syncingFromEditor = false; });
  }

  applyPreviewToSource(): void {
    if (this.closed || !this.syncScrollEnabled) return;
    const viewport = this.previewViewport;
    const scroller = this.syncScroller;
    if (!viewport || !scroller) return;
    if (Date.now() - this.lastSourceScrollAt < SCROLL_SYNC_SUSPEND_MS) return;

    // LOT 3 — Preview → Continu : ancre EXACTE lue dans le DOM rendu, jamais
    // un ratio scrollTop global transféré au scroller de Continu.
    if (this.syncKind === "continu") {
      const continu = this.linkedContinuView();
      if (!continu) return;
      const anchor = this.previewAnchorAtViewport();
      if (!anchor) return;
      const current = continu.getScrollAnchor();
      if (current && current.path === anchor.path && (anchor.block && current.block
        ? current.block.line === anchor.block.line && current.block.col === anchor.block.col
          && Math.abs(current.block.progress - anchor.block.progress) < 0.01
          && Math.abs(current.block.viewportRatio - anchor.block.viewportRatio) < 0.01
        : Math.abs(current.progress - anchor.progress) < 0.01)) return;
      const requestId = ++this.openVisibleRequestId;
      this.syncingFromPreview = true;
      const scroll = continu.scrollToAnchor(anchor.path, anchor.progress, anchor.block);
      this.sourceScrollTop = scroller.scrollTop;
      void Promise.resolve(scroll).finally(() => {
        if (this.closed || this.linkedContinuView() !== continu || this.syncScroller !== scroller) return;
        // A newer Preview gesture still owns this source adjustment; source input clears this timestamp.
        if (requestId === this.openVisibleRequestId || this.lastPreviewScrollAt > 0) this.sourceScrollTop = scroller.scrollTop;
        if (requestId !== this.openVisibleRequestId) return;
        this.releaseAfterFrame(() => {
          if (requestId === this.openVisibleRequestId) this.syncingFromPreview = false;
        });
      });
      return;
    }

    /* Sens retour : seule la source Markdown est traitée finement. */
    /* Strictement inverse de previewTarget : même conversion, même repli. */
    const found = this.syncKind === "markdown" ? this.sectionForPath(this.syncSourcePath) : null;
    const section = found && (this.isLongFormPreview || this.sectionHasUsableRange(found)) ? found : null;
    const progress = section
      ? progressWithinSection(viewport.scrollTop, section, viewport.clientHeight || 0)
      : scrollProgress(viewport);

    const target = scrollTopForProgress(scroller, progress);
    if (Math.abs(target - (Number(scroller.scrollTop) || 0)) < SCROLL_SYNC_EPSILON_PX) return;

    this.syncingFromPreview = true;
    scroller.scrollTop = target;
    this.releaseAfterFrame(() => { this.syncingFromPreview = false; });
  }

  /** Délégation vers la fonction libre du composant Première page (Phase 3,
   * voir ui/first-page-panel.ts) : PreviewView a un vrai besoin d'exécution
   * (décider si une page de titre générique doit être ajoutée au rendu, voir
   * plus haut) indépendant de toute instance FirstPagePanel — plus aucune ne
   * vit dans PreviewView, la sous-section ayant quitté l’interface pour
   * Édition → Composition de l'ouvrage. */
  frontTitleCandidates(): TFile[] {
    return frontTitleCandidates(this.app, this.plugin);
  }

  private async updateTitlePageStyles(change: (styles: Record<string, TitlePageStyle>) => void): Promise<void> {
    const tpl = await resolveExportTemplate(this.app, this.plugin.settings, this.plugin.settings.exportTemplate);
    const styles = JSON.parse(JSON.stringify(tpl.titlePage?.styles || {})) as Record<string, TitlePageStyle>;
    change(styles);
    await updateTemplateTitlePage(this.app, this.plugin.settings, this.plugin.settings.exportTemplate, styles);
    await this.refreshPreview();
  }

  /* ========================== Barre d'outils ========================== */

  /** Bouton-icône, calqué sur BaseFeuilletsView.iconBtn : même classe
   * `clickable-icon`, mêmes icônes Lucide. Le style (taille, couleur,
   * survol, arrondi) vient du THÈME — styles.css ne fait qu'aligner et
   * gérer l'opacité, comme pour les autres barres du plugin. */
  iconBtn(parent: HTMLElement, icon: string, label: string, onClick?: (e: MouseEvent) => void): HTMLElement {
    const btn = parent.createEl("button", { cls: "clickable-icon" });
    setIcon(btn, icon);
    setTooltip(btn, label);
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    if (onClick) btn.addEventListener("click", (e) => onClick(e));
    return btn;
  }

  /** Bouton TEXTE du zoom : il affiche un état et ouvre un menu. Volontairement pas un
   * `clickable-icon` — ce n'est pas une icône — mais soumis aux mêmes
   * règles de transparence absolue (voir styles.css). */
  chipBtn(parent: HTMLElement, text: string, label: string, onClick: (e: MouseEvent) => void): HTMLElement {
    const btn = parent.createEl("button", { cls: "feuillets-preview-chip", text });
    setTooltip(btn, label);
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    btn.setAttribute("aria-haspopup", "menu");
    btn.addEventListener("click", (e) => onClick(e));
    return btn;
  }

  /** Portée d'export du bouton Exporter : EXACTEMENT ce que l'aperçu affiche
   * en ce moment (même résolution que `collectSource`) — une portée
   * CompileScope explicite d'abord, sinon le mode courant :
   *   - Manuscrit → projet entier ;
   *   - Feuillet → le feuillet actif (uniquement s'il est prévisualisable) ;
   *   - Chapitre/Partie → le dossier/feuillet résolu par `scopeForMode`.
   * Retourne `null` quand il n'y a rien à exporter (rien d'ouvert, pas de
   * chapitre) — dans ce cas le bouton ne fait rien plutôt que d'exporter un
   * périmètre involontaire. */
  private exportScopeForPreview(): CompileScope | null {
    const root = this.plugin.getProjectFolder();
    if (!root) return null;
    const explicit = this.compileScope;
    if (explicit) return explicit;
    if (this.mode === "manuscript") return createProjectScope(root.path);
    const active = this.app.workspace.getActiveFile();
    if (this.mode === "scene") {
      if (!this.isPreviewableFile(active)) return null;
      return createFileScope(root.path, active.path);
    }
    const scope = this.scopeForMode(this.mode, active);
    if (!scope) return null;
    return scope instanceof TFile
      ? createFileScope(root.path, scope.path)
      : createFolderScope(root.path, scope.path);
  }

  /** Clic du bouton Exporter : UNIQUEMENT `runExportWorkflow(app, plugin,
   * scope)` — le workflow commun (mémorisation de portée, flush Continu,
   * exportWithScope). Jamais ExportPanel, jamais une compilation ad hoc. */
  private async exportPreview(): Promise<void> {
    const scope = this.exportScopeForPreview();
    if (!scope) return;
    await runExportWorkflow(this.app, this.plugin, scope);
  }

  /** Marque l'état d'un bouton SANS aucun fond : la classe d'état ne sert
   * qu'à la couleur/opacité (voir styles.css, où tout arrière-plan est
   * neutralisé pour ces deux barres), et `aria-pressed` porte l'état réel —
   * lisible par un lecteur d'écran comme par un test. */
  private setPressed(btn: HTMLElement | null | undefined, pressed: boolean): void {
    if (!btn) return;
    btn.toggleClass("feuillets-mode-active", pressed);
    btn.setAttribute("aria-pressed", pressed ? "true" : "false");
  }

  private updateUI(): void {
    // Le zoom courant EST le contrôle de zoom : une seule valeur affichée.
    if (this.zoomLabelEl) {
      this.zoomLabelEl.textContent = `${Math.round(this.zoomScale * 100)} %`;
      const label = `${t("preview.zoom.tooltip")} — ${previewZoomModeLabel(this.zoomMode)}`;
      setTooltip(this.zoomLabelEl, label);
      this.zoomLabelEl.setAttribute("aria-label", label);
      this.zoomLabelEl.setAttribute("title", label);
    }
    const canOpenVisible = this.isLongFormPreview && !!this.visibleFeuilletPath;
    this.openVisibleEl?.toggleClass("is-hidden", !canOpenVisible);
    this.openVisibleEl?.setAttribute("aria-hidden", canOpenVisible ? "false" : "true");
    this.renderBreadcrumb();
    const collapsed = this.barCollapsed;
    this.viewEl?.toggleClass("is-bar-collapsed", collapsed);
    if (this.btnBarToggle) {
      const label = collapsed ? t("preview.expandBar") : t("preview.collapseBar");
      setIcon(this.btnBarToggle, collapsed ? "chevron-down" : "chevron-up");
      setTooltip(this.btnBarToggle, label);
      this.btnBarToggle.setAttribute("aria-label", label);
      this.btnBarToggle.setAttribute("title", label);
      this.btnBarToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }

    this.setStatus(this.status);
  }

  private binderFileTitle(file: TFile): string {
    return this.plugin.shortTitleFor?.(file) || shortTitleFor(this.app, file) || file.basename;
  }

  /** Ouvre le feuillet actuellement lu sans changer ni l'étendue, ni la
   * position, ni le zoom de l'aperçu. Le Binder suit le dossier parent et
   * son écoute de `file-open` sélectionne ensuite le fichier actif.
   *
   * LOT 3, §20 — `origin` distingue l'action EXPLICITE (bouton « Ouvrir ce
   * feuillet ») de l'ouverture AUTOMATIQUE historique (fin de scroll en
   * portée Partie/Manuscrit/Dossier/Projet) : seule l'action explicite
   * délègue à Continu quand il est lié — l'automatique n'atteint de toute
   * façon jamais cette méthode dans ce cas (voir
   * scheduleAutoOpenVisibleFeuillet, §19). */
  private async openVisibleFeuillet(
    { focusEditor = true, alignFromPreview = false, origin = "explicit" }:
      { focusEditor?: boolean; alignFromPreview?: boolean; origin?: "explicit" | "auto" } = {}
  ): Promise<void> {
    if (!this.isLongFormPreview) return;
    // Ne jamais réemployer l'état affiché : la cible est relue depuis la
    // section `data-source-path` effectivement sous les yeux au clic.
    const path = this.visibleFeuilletPathAtViewport();
    if (!path) return;
    if (path !== this.visibleFeuilletPath) {
      this.visibleFeuilletPath = path;
      this.updateUI();
    }

    if (origin === "explicit") {
      const continu = this.linkedContinuView();
      if (continu) {
        // Laisse ScriveningsView gérer intégralement : flush, conflit,
        // transition dans la MÊME work leaf, vrai Markdown, et son propre
        // pont vers un fileScope Preview mono-fichier (voir
        // ScriveningsView.performOpenSingleMember). Aucun nouvel onglet.
        await continu.openSingleMember(path);
        return;
      }
    }

    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const requestId = ++this.openVisibleRequestId;
    // Toute nouvelle demande annule la protection transitoire de la
    // précédente : une ancienne ouverture ne peut pas bloquer le suivi.
    this.preservingPreviewScrollRequestId = null;
    if (alignFromPreview) {
      this.preservingPreviewScrollRequestId = requestId;
      // Le temps que l'éditeur monte son nouveau document, tout scroll
      // source tardif reste sans effet sur la lecture en cours dans l'aperçu.
      this.lastPreviewScrollAt = Date.now();
    }
    const leaf = this.plugin.getLeafForOpeningFile?.() || this.app.workspace.getLeaf(false);
    if (!leaf) {
      if (this.preservingPreviewScrollRequestId === requestId) this.preservingPreviewScrollRequestId = null;
      return;
    }
    await leaf.openFile(file, { active: focusEditor });
    /* Une ouverture peut encore être en vol lorsque le scroll atteint un
       autre feuillet ou qu'un clic explicite choisit une nouvelle cible.
       Seule la requête la plus récente a le droit d'établir le contexte de
       synchronisation : une ancienne promesse ne peut ainsi jamais remettre
       en place le feuillet qu'elle avait capturé. */
    if (this.closed || requestId !== this.openVisibleRequestId) return;
    if (file.parent) this.plugin.settings.binderSelectedPath = file.parent.path;
    // La portée affichée ne change PAS : seul ce feuillet devient la source
    // de synchronisation avec sa section déjà rendue dans l'aperçu.
    this.synchronizedFeuilletPath = file.path;
    await this.plugin.saveSettings?.();
    if (this.closed || requestId !== this.openVisibleRequestId) return;
    if (focusEditor) this.app.workspace.setActiveLeaf(leaf, { focus: true });
    const openedView = (leaf as unknown as { view?: { file?: unknown; contentEl?: HTMLElement } }).view;
    this.bindSourcePane({
      file: openedView?.file instanceof TFile ? openedView.file : file,
      contentEl: openedView?.contentEl || null,
    });
    if (!alignFromPreview) {
      this.applySourceToPreview();
      return;
    }

    this.applyPreviewToSource();
    this.releaseAfterFrame(() => {
      if (this.preservingPreviewScrollRequestId !== requestId) return;
      this.sourceScrollTop = this.syncScroller?.scrollTop ?? null;
      this.preservingPreviewScrollRequestId = null;
    });
  }

  private binderProjectTitle(root: TFolder): string {
    return this.plugin.projectDisplayName?.(root.path) || root.name;
  }

  private breadcrumbLevels(): Array<{ title: string; mode: PreviewMode }> {
    const active = this.app.workspace.getActiveFile();
    const visible = (this.mode === "chapter" || this.mode === "part" || this.mode === "manuscript") && this.visibleFeuilletPath
      ? this.app.vault.getAbstractFileByPath(this.visibleFeuilletPath)
      : null;
    const contextFile = visible instanceof TFile ? visible : active;
    const root = this.plugin.getProjectFolder();
    if (!(contextFile instanceof TFile) || !root || !this.isPreviewableFile(contextFile)) return [];
    const part = this.partFolderOf(contextFile);
    const chapter = this.scopeForMode("chapter", contextFile);
    const levels: Array<{ title: string; mode: PreviewMode }> = [{ title: this.binderProjectTitle(root), mode: "manuscript" }];
    if (part) levels.push({ title: part.name, mode: "part" });
    if (chapter) levels.push({ title: chapter instanceof TFile ? this.binderFileTitle(chapter) : chapter.name, mode: "chapter" });
    /* Si le chapitre EST le feuillet, il ne paraît qu'une fois. */
    if (!(chapter instanceof TFile && chapter.path === contextFile.path)) {
      levels.push({ title: this.binderFileTitle(contextFile), mode: "scene" });
    }
    return levels;
  }

  /** Fil d'Ariane dérivé de la portée CompileScope active — LA source de
   * vérité de l'Aperçu. Construit la chaîne project → dossiers → fichier à
   * partir de `compileScope`, jamais à partir du fichier actif ni d'un mode
   * parallèle. Retourne `null` quand aucune portée explicite n'est posée
   * (repli hérité sur le fichier actif, voir breadcrumbLevels()). */
  private scopeBreadcrumbLevels(): Array<{ title: string; scope: CompileScope }> | null {
    const root = this.plugin.getProjectFolder();
    const scope = this.compileScope;
    if (!root || !scope) return null;

    const editorialFolder = this.app.vault.getAbstractFileByPath(scope.projectRoot);
    const scopeRootFolder = editorialFolder instanceof TFolder ? editorialFolder : root;
    /* LOT 4 — CORRECTIF FINAL : le niveau racine, comme chaque niveau
       dossier/feuillet déroulé plus bas, passe par les résolveurs du plugin
       (mêmes que le Binder) plutôt que de reconstruire la portée à la main.
       Un ouvrage IMBRIQUÉ (NEFES/SousOuvrage) n'a de sens que détecté par
       `editorialRootFor()` — jamais par la seule position du segment dans le
       chemin — d'où l'obligation de repasser par `compileScopeForFolder()`
       ici plutôt que par un `createProjectScope(scope.projectRoot)` local. */
    const rootScope = typeof this.plugin.compileScopeForFolder === "function"
      ? this.plugin.compileScopeForFolder(scopeRootFolder)
      : null;
    const levels: Array<{ title: string; scope: CompileScope }> = [
      { title: this.binderProjectTitle(scopeRootFolder), scope: rootScope ?? createProjectScope(scope.projectRoot) },
    ];

    if (scope.type === "selection") {
      /* Une sélection ne correspond à AUCUN emplacement unique : on ne doit
         pas inventer de faux dossier ni de faux feuillet dans le fil d'Ariane. */
      return levels;
    }

    /* Un chemin concret à dérouler sous la racine : le DERNIER dossier ou
       feuillet explicitement ouvert dans l'Aperçu (rememberScopedNavigation).
       Toute ouverture réelle file/folder remplit cette mémoire, et le passage
       au niveau Projet ne la vide pas — d'où « Projet › Dossier › Feuillet »
       avec Projet actif. En portée file/folder active, elle déplie volontairement
       la même mémoire : déplier uniquement le chemin réellement possédé, jamais le
       fichier actif d'Obsidian ni un mode parallèle. Le repère n'est réutilisé
       que s'il appartient au SAME projectRoot que la portée active : changer de
       projet ne réaffiche jamais les dossiers/feuillets du projet précédent. */
    let navPath: string | null = null;
    if (this.lastScopedNav && this.lastScopedNav.projectRoot === scope.projectRoot) {
      navPath = this.lastScopedNav.path;
    } else if (scope.type === "file" || scope.type === "folder") {
      /* Sécurité : une portée file/folder explicitement posée fournit toujours
         son propre chemin si la mémoire est absente ou d'un autre projet. */
      navPath = scope.path;
    }

    if (!navPath) {
      /* Ouverture directe au niveau Projet sans historique : uniquement la
         racine. */
      return levels;
    }

    const rootParts = scope.projectRoot.split("/");
    const rel = navPath.split("/").slice(rootParts.length).filter(Boolean);
    const acc: string[] = [];
    rel.forEach((segment, index) => {
      acc.push(segment);
      const nodePath = `${scope.projectRoot}/${acc.join("/")}`;
      const node = this.app.vault.getAbstractFileByPath(nodePath);
      const isLeaf = index === rel.length - 1;
      const fileLeaf = isLeaf && node instanceof TFile;
      let itemScope: CompileScope;
      if (fileLeaf) {
        itemScope = (typeof this.plugin.compileScopeForFile === "function" ? this.plugin.compileScopeForFile(node) : null)
          ?? createFileScope(scope.projectRoot, nodePath);
      } else if (node instanceof TFolder) {
        itemScope = (typeof this.plugin.compileScopeForFolder === "function" ? this.plugin.compileScopeForFolder(node) : null)
          ?? createFolderScope(scope.projectRoot, nodePath);
      } else {
        itemScope = createFolderScope(scope.projectRoot, nodePath);
      }
      const title = fileLeaf ? this.binderFileTitle(node) : node instanceof TFolder ? node.name : segment;
      levels.push({ title, scope: itemScope });
    });
    return levels;
  }

  private isCurrentBreadcrumbScope(scope: CompileScope): boolean {
    const current = this.compileScope;
    if (!current) return false;
    if (scope.type !== current.type) return false;
    if (scope.type === "project") return scope.projectRoot === current.projectRoot;
    if (scope.type === "file" || scope.type === "folder") {
      return (scope as { path: string }).path === (current as { path: string }).path;
    }
    return false;
  }

  private renderBreadcrumb(): void {
    const host = this.breadcrumbEl;
    if (!host) return;
    host.empty();

    const scopeLevels = this.scopeBreadcrumbLevels();
    const levels = scopeLevels || [];

    if (!levels.length) {
      const fallbackLevels = this.breadcrumbLevels();
      if (!fallbackLevels.length) {
        host.setText(t("preview.mode.scene"));
        return;
      }
      fallbackLevels.forEach((level, index) => {
        if (index > 0) {
          host.createSpan({ cls: "feuillets-preview-breadcrumb-separator", text: "›" });
        }
        const button = host.createEl("button", { cls: "feuillets-preview-breadcrumb-item", text: level.title });
        const active = this.mode === level.mode;
        button.setAttribute("title", level.title);
        button.setAttribute("aria-label", t("preview.breadcrumb.show", { title: level.title }));
        if (active) {
          button.addClass("is-current");
          button.setAttribute("aria-current", "page");
        } else {
          button.removeClass("is-current");
          button.setAttribute("aria-current", "false");
          if (typeof button.removeAttribute === "function") {
            button.removeAttribute("aria-current");
          }
        }
        button.addEventListener("click", () => {
          if (index === 0) {
            const projectRoot = this.plugin.getProjectFolder();
            if (projectRoot) void this.setCompileScope(createProjectScope(projectRoot.path));
          } else {
            void this.setMode(level.mode);
          }
        });
      });
      return;
    }

    levels.forEach((level, index) => {
      if (index > 0) {
        host.createSpan({ cls: "feuillets-preview-breadcrumb-separator", text: "›" });
      }

      const button = host.createEl("button", {
        cls: "feuillets-preview-breadcrumb-item",
        text: level.title,
      });

      const isCurrent = this.isCurrentBreadcrumbScope(level.scope);

      button.setAttribute("title", level.title);
      button.setAttribute("aria-label", t("preview.breadcrumb.show", { title: level.title }));

      if (isCurrent) {
        button.addClass("is-current");
        button.setAttribute("aria-current", "page");
      } else {
        button.removeClass("is-current");
        button.setAttribute("aria-current", "false");
        if (typeof button.removeAttribute === "function") {
          button.removeAttribute("aria-current");
        }
      }

      button.addEventListener("click", () => {
        void this.setCompileScope(level.scope);
      });
      button.addEventListener("keydown", (event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        void this.setCompileScope(level.scope);
      });
    });
  }

  /* ===================== Zoom à la molette / au trackpad ===============
     Cmd (macOS) ou Ctrl (Windows/Linux) + molette. Le pincement trackpad
     est remonté par Electron comme un `wheel` avec `ctrlKey` : il est donc
     pris en charge par le même chemin, sans code spécifique.

     `preventDefault()` n'est appelé QUE dans ce cas et QUE sur le viewport
     de l'aperçu : le zoom global d'Obsidian reste intact partout ailleurs,
     et le défilement vertical sans modificateur n'est jamais intercepté. */

  private onViewportWheel(e: WheelEvent): void {
    this.onPreviewInteraction();
    if (!e || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault?.();

    const delta = Number(e.deltaY) || 0;
    if (!delta) return;
    let next = this.zoomScale * Math.exp(-delta * ZOOM_WHEEL_SENSITIVITY);
    /* Un pincement trackpad envoie de très petits deltas : sans ce pas
       minimal, l'arrondi au centième les avalerait tous et le geste
       paraîtrait mort. */
    if (Math.round(next * 100) === Math.round(this.zoomScale * 100)) {
      next = this.zoomScale + (delta < 0 ? 0.01 : -0.01);
    }
    this.zoomAroundPointer(next, e);
  }

  /** Zoom en conservant, autant que la géométrie le permet, le point du
   * document qui se trouve sous le pointeur. */
  private zoomAroundPointer(scale: number, e: { clientX?: number; clientY?: number }): void {
    const viewport = this.previewViewport;
    if (!viewport) {
      this.setZoom(scale, "manual");
      return;
    }
    const rect = typeof viewport.getBoundingClientRect === "function" ? viewport.getBoundingClientRect() : null;
    const pointerX = rect ? (Number(e.clientX) || 0) - rect.left : 0;
    const pointerY = rect ? (Number(e.clientY) || 0) - rect.top : 0;

    const beforeWidth = Number(viewport.scrollWidth) || 0;
    const beforeHeight = Number(viewport.scrollHeight) || 0;
    const fx = beforeWidth > 0 ? ((Number(viewport.scrollLeft) || 0) + pointerX) / beforeWidth : 0;
    const fy = beforeHeight > 0 ? (viewport.scrollTop + pointerY) / beforeHeight : 0;

    this.setZoom(scale, "manual");

    const afterWidth = Number(viewport.scrollWidth) || 0;
    const afterHeight = Number(viewport.scrollHeight) || 0;
    if (beforeWidth > 0 && afterWidth > 0) viewport.scrollLeft = Math.max(0, fx * afterWidth - pointerX);
    if (beforeHeight > 0 && afterHeight > 0) viewport.scrollTop = Math.max(0, fy * afterHeight - pointerY);
  }

  /* ===================== Zoom, géométrie, position ==================== */

  private frameTopWithinScroll(): number {
    const viewport = this.previewViewport;
    const frame = this.previewFrame;
    if (!viewport || !frame) return 0;
    if (typeof frame.getBoundingClientRect !== "function" || typeof viewport.getBoundingClientRect !== "function") {
      return 0;
    }
    return frame.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;
  }

  private sectionForBlock(block: { path: string; line: number; col: number }): ScrollSection | null {
    const doc = this.previewFrame?.contentDocument;
    if (!doc) return null;
    const fragments = Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_BLOCK_PATH_ATTR}]`))
      .filter((element) => element.getAttribute(SOURCE_BLOCK_PATH_ATTR) === block.path
        && Number(element.getAttribute(SOURCE_START_LINE_ATTR)) === block.line
        && Number(element.getAttribute(SOURCE_START_COL_ATTR)) === block.col)
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.height > 0);
    if (!fragments.length) return null;
    const top = Math.min(...fragments.map((rect) => rect.top));
    const bottom = Math.max(...fragments.map((rect) => rect.bottom));
    return { top: this.frameTopWithinScroll() + top, height: bottom - top };
  }

  private captureBlockAnchor(position = this.previewViewport?.scrollTop ?? 0): ScrollAnchor["block"] {
    const viewport = this.previewViewport;
    const doc = this.previewFrame?.contentDocument;
    if (!viewport || !doc) return null;
    const stackTop = this.frameTopWithinScroll();
    let block: ScrollAnchor["block"] = null;
    let blockTop = -Infinity;
    for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${SOURCE_BLOCK_PATH_ATTR}]`))) {
      if (element.classList?.contains("pdf-page-footnote-content")) continue;
      const rect = element.getBoundingClientRect();
      const top = stackTop + rect.top;
      if (rect.height <= 0 || top > position || top < blockTop) continue;
      const path = element.getAttribute(SOURCE_BLOCK_PATH_ATTR);
      const line = Number(element.getAttribute(SOURCE_START_LINE_ATTR));
      const col = Number(element.getAttribute(SOURCE_START_COL_ATTR));
      if (!path || !Number.isFinite(line) || !Number.isFinite(col)) continue;
      blockTop = top;
      block = { path, line, col, progress: 0 };
    }
    const section = block && this.sectionForBlock(block);
    if (block && section) block.progress = (position - section.top) / section.height;
    return block;
  }

  private captureScrollAnchor(): ScrollAnchor | null {
    const viewport = this.previewViewport;
    const doc = this.previewFrame?.contentDocument;
    if (!viewport || !doc) return null;

    const pages = Array.from(doc.querySelectorAll<HTMLElement>(".pdf-page"));
    if (!pages.length) return null;

    const scrollTop = viewport.scrollTop;
    const stackTop = this.frameTopWithinScroll();
    const scale = this.zoomScale;
    const block = this.captureBlockAnchor();
    const source = this.previewAnchorAtViewport();
    const sourceSection = source && this.sectionForPath(source.path);

    for (let i = pages.length - 1; i >= 0; i--) {
      const pageTop = stackTop + pages[i].offsetTop * scale;
      if (scrollTop >= pageTop || i === 0) {
        const pageHeight = pages[i].offsetHeight * scale;
        const progress = pageHeight > 0 ? (scrollTop - pageTop) / pageHeight : 0;
        return { pageIndex: i, pageProgress: progress, scrollTop, block,
          source: sourceSection && sourceSection.top <= scrollTop && this.sectionHasUsableRange(sourceSection) ? source : null };
      }
    }
    return null;
  }

  private restoreScrollAnchor(anchor: ScrollAnchor | null): boolean {
    if (!anchor) return false;
    const viewport = this.previewViewport;
    const doc = this.previewFrame?.contentDocument;
    if (!viewport || !doc) return false;

    const pages = Array.from(doc.querySelectorAll<HTMLElement>(".pdf-page"));
    if (!pages.length) return false;

    const index = Math.max(0, Math.min(anchor.pageIndex, pages.length - 1));
    const page = pages[index];
    const scale = this.zoomScale;
    const pageTop = this.frameTopWithinScroll() + page.offsetTop * scale;
    const blockSection = anchor.block && this.sectionForBlock(anchor.block);
    const sourceSection = anchor.source && this.sectionForPath(anchor.source.path);
    const target = blockSection && anchor.block
      ? blockSection.top + anchor.block.progress * blockSection.height
      : sourceSection && anchor.source
        ? scrollTopWithinSection(sourceSection, viewport.clientHeight || 0, anchor.source.progress)
        : pageTop + anchor.pageProgress * page.offsetHeight * scale;
    const clamped = Math.max(0, target);
    if (Math.abs(clamped - viewport.scrollTop) >= 1) viewport.scrollTop = clamped;
    return true;
  }

  /** Mesure la taille naturelle (NON transformée) — via offsetWidth/Height,
   * qui ignorent `transform`. Mesure `.feuillets-preview-pages` (l'élément
   * réellement transformé) et non son wrapper : voir le contrat de
   * géométrie dans ui/template-preview.ts. */
  private measureNaturalDimensions(): void {
    if (!this.previewFrame) return;
    const doc = this.previewFrame.contentDocument;
    if (!doc) return;

    const pages = doc.querySelector<HTMLElement>(".feuillets-preview-pages");
    if (pages) this.naturalPagesHeight = pages.offsetHeight;

    const surface = previewNaturalSurface(pages);
    if (surface) {
      this.naturalPageWidth = surface.offsetWidth;
      this.naturalPageHeight = surface.offsetHeight;
    }
  }

  setZoom(scale: number, mode: ZoomMode): void {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(scale * 100) / 100));
    this.zoomScale = clamped;
    this.zoomMode = mode;

    if (!this.frameLoaded) {
      this.pendingZoom = { scale: clamped, mode };
      this.updateUI();
      return;
    }

    this.applyZoomToFrame(clamped);
    this.updateUI();
  }

  private applyZoomToFrame(scale: number): void {
    const frame = this.previewFrame;
    if (!frame) return;
    const doc = frame.contentDocument;
    if (!doc || !doc.documentElement) return;

    doc.documentElement.style.setProperty("--feuillets-preview-scale", String(scale));

    if (this.naturalPageWidth != null) {
      frame.style.width = `${Math.round(this.naturalPageWidth * scale)}px`;
    }
    if (this.naturalPagesHeight != null) {
      frame.style.height = `${Math.round(this.naturalPagesHeight * scale)}px`;
    }

    const caret = doc.querySelector<HTMLElement>(".feuillets-preview-caret-marker");
    if (caret) this.markSourcePosition(caret.dataset.path || "", { line: Number(caret.dataset.line), ch: Number(caret.dataset.ch) });
    this.updateOverflowMode();
  }

  private updateOverflowMode(): void {
    this.previewViewport?.toggleClass("is-manual-zoom", this.zoomMode === "manual");
    this.scaledContainer?.toggleClass("is-fit-page", this.zoomMode === "fit-page");
  }

  /** Double-clic sur le pourcentage : retour à 100 %. Le menu que le
   * premier clic vient d'ouvrir est refermé — sinon il resterait affiché
   * au-dessus d'un zoom déjà remis à sa valeur. */
  resetZoom(): void {
    this.openMenu?.hide?.();
    this.openMenu = null;
    this.setZoom(1, "manual");
  }

  private activateAutoMode(mode: "fit-width" | "fit-page"): void {
    this.zoomMode = mode;
    this.recalculateAutoZoom();
  }

  /** Calcule le zoom automatique à partir de la largeur RÉELLE de
   * `.feuillets-preview-viewport` — jamais `window.innerWidth` ni la
   * largeur globale de l'espace de travail. */
  private recalculateAutoZoom(): void {
    if (this.zoomMode === "manual") return;
    const viewport = this.contentEl.querySelector<HTMLElement>(".feuillets-preview-viewport");
    if (!viewport || this.naturalPageWidth == null || this.naturalPageHeight == null) return;

    const availableWidth = Math.max(
      100,
      viewport.clientWidth - horizontalPaddingOf(viewport) - VIEWPORT_SAFETY_MARGIN
    );

    if (this.zoomMode === "fit-page") {
      const availableHeight = Math.max(
        100,
        viewport.clientHeight - verticalPaddingOf(viewport) - VIEWPORT_SAFETY_MARGIN
      );
      const scale = Math.min(availableWidth / this.naturalPageWidth, availableHeight / this.naturalPageHeight);
      this.setZoom(floorToCent(scale), "fit-page");
    } else {
      this.setZoom(floorToCent(availableWidth / this.naturalPageWidth), "fit-width");
    }
  }

  async onClose(): Promise<void> {
    this.closed = true;
    this.clearMarkdownCorrespondence();
    this.textIndex = null;
    this.displayedSourceBlocks.clear();
    this.watchedCrossReferenceScope = undefined;
    this.renderingImagePaths.clear();
    this.displayedImagePaths.clear();
    this.crossReferenceDetect.clear();
    this.cancelProgressivePreview();
    this.openVisibleRequestId++;
    this.rerunRequested = false;
    if (this.autoOpenVisibleTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.autoOpenVisibleTimer);
      this.autoOpenVisibleTimer = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.cancelSceneRefresh();
    this.syncScrollerCleanup?.();
    this.syncScrollerCleanup = null;
    this.syncScroller = null;
    this.cancelFrame(this.syncHandle);
    this.syncHandle = null;
    this.syncJob = null;
    for (const handle of this.releaseHandles) this.cancelFrame(handle);
    this.releaseHandles = [];
    this.refreshGeneration++;
    this.refreshInFlight = false;
    this.pendingFrame = null;
    this.previewFrame = null;
    this.previewViewport = null;
    this.scaledContainer = null;
    this.zoomLabelEl = null;
    this.statusEl = null;
    this.viewEl = null;
    this.breadcrumbEl = null;
    this.toolbarControlsEl = null;
    this._compileScope = null;
    this.pendingContinuAnchor = null;
    this.lastScopedNav = null;
    this.openVisibleEl = null;
    this.btnBarToggle = null;
    this.openMenu = null;
    this.previewMessageEl = null;
    this.explicitContinuSource = null;
    this.contentEl.empty();
    this.plugin.updatePreviewStatusBar?.();
  }
}

/**
 * Ouvre ou révèle l'onglet d'aperçu. Une PreviewView déjà ouverte est
 * réutilisée plutôt que dupliquée.
 */
export async function activatePreviewView(app: App): Promise<WorkspaceLeaf | null> {
  const { workspace } = app;
  let leaf: WorkspaceLeaf | null = null;
  const leaves = workspace.getLeavesOfType(VIEW_PREVIEW);

  if (leaves.length > 0) {
    leaf = leaves[0];
  } else {
    leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_PREVIEW, active: true });
  }

  if (leaf) void workspace.revealLeaf(leaf);
  return leaf;
}

interface ScopeableView {
  setCompileScope(scope: CompileScope): Promise<void>;
  /** Optionnel : présent seulement sur la VRAIE PreviewView (voir
   * `PreviewView.setSourceMode`) — jamais requis, pour ne rien casser d'un
   * faux objet de test qui ne l'exposerait pas. Tout chemin d'ouverture
   * NORMAL (non « Support papier ») doit l'appeler avec `"document"` AVANT
   * de considérer l'ouverture terminée, pour qu'une PreviewView réutilisée
   * qui affichait le Support papier n'y reste jamais accrochée — voir
   * `openScopeWithPreview`, `openScopeWithPreviewBesideLeaf`,
   * `openWithPreview`. `setSourceMode` garantit déjà le no-op quand le mode
   * est inchangé : aucun second garde-fou n'est posé ici. */
}

function isScopeableView(view: unknown): view is ScopeableView {
  return (
    typeof view === "object" &&
    view !== null &&
    "setCompileScope" in view &&
    typeof view.setCompileScope === "function"
  );
}

/** Même garde que `isScopeableView`, étendue à la lecture de `compileScope`
 * — nécessaire à `openScopeWithPreviewBesideLeaf` pour éviter de reposer un
 * scope déjà en place (§6 du micro-correctif « ouvrir avec aperçu »).
 * `setContinuSource` optionnel : présent seulement sur la VRAIE PreviewView
 * (voir micro-correctif « lien Continu ↔ Preview ») — jamais requis, pour
 * ne rien casser d'un faux objet de test qui ne l'exposerait pas. */
interface ScopeableViewWithState extends ScopeableView {
  compileScope: CompileScope | null;
  setContinuSource?(source: ContinuSourceView | null): void;
}

function isScopeableViewWithState(view: unknown): view is ScopeableViewWithState {
  return isScopeableView(view) && "compileScope" in view;
}

/** Garde structurelle SANS `instanceof` (jamais `ScriveningsView` importée
 * en runtime ici) reconnaissant une vraie vue Continu par sa surface
 * publique complète — même patron que `isOpenScopeView`
 * (scrivenings-view.ts) et `isContinuWorkView` (base-feuillets-view.ts).
 * Utilisée par `openScopeWithPreviewBesideLeaf` pour poser (ou retirer) le
 * lien explicite Preview → Continu (micro-correctif « lien Continu ↔
 * Preview »). */
function isContinuSourceView(view: unknown): view is ContinuSourceView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return (
    "compileScope" in v &&
    typeof v.getMemberPaths === "function" &&
    typeof v.getLiveBody === "function" &&
    typeof v.getScrollElement === "function" &&
    typeof v.getScrollAnchor === "function" &&
    typeof v.scrollToAnchor === "function" &&
    typeof v.openSingleMember === "function" &&
    typeof v.focusSourcePosition === "function"
  );
}

/**
 * Helper unique pour récupérer ou créer la vue Preview, l'activer et lui transmettre une portée explicite CompileScope.
 */
export async function openScopeWithPreview(app: App, scope: CompileScope): Promise<void> {
  const leaf = await activatePreviewView(app);
  /* Une feuille révélée peut rester une vue DIFFÉRÉE (Obsidian ≥ 1.7) : son
     `.view` est alors un simple placeholder sans `setCompileScope`, et l'appel
     ci-dessous échouerait silencieusement (garde de type). Il faut forcer le
     chargement de la vraie instance avant d'y accéder — même schéma que
     `FeuilletsPlugin.loadDeferredViews()`. */
  if (leaf?.isDeferred) await leaf.loadIfDeferred();
  const view = leaf?.view;
  if (isScopeableView(view)) {    await view.setCompileScope(scope);
  }
}

/**
 * Micro-correctif « ouvrir avec aperçu » — ouvre ou réutilise Preview
 * RELATIVEMENT à une leaf de travail déjà déterminée (`workLeaf`, en
 * pratique la leaf qui vient de devenir Continu). Ce helper ne connaît PAS
 * Continu : son seul rôle est de placer/réutiliser Preview, jamais de
 * décider ce qui doit apparaître dans `workLeaf`.
 *
 * - Preview déjà ouverte (n'importe où) → réutilisée SANS être déplacée,
 *   sans split, sans doublon.
 * - Aucune Preview → `workLeaf` est rendue active AVANT la création, puis
 *   `workspace.getLeaf("split")` l'ouvre à côté d'elle (jamais
 *   `getLeaf("tab")`, jamais `activatePreviewView()`).
 *
 * Le focus final revient TOUJOURS à `workLeaf` — cette fonction ne laisse
 * jamais le focus sur Preview.
 */
export async function openScopeWithPreviewBesideLeaf(
  app: App,
  scope: CompileScope,
  workLeaf: WorkspaceLeaf
): Promise<WorkspaceLeaf | null> {
  const { workspace } = app;
  const existing = workspace.getLeavesOfType(VIEW_PREVIEW);

  let leaf: WorkspaceLeaf;
  if (existing.length > 0) {
    // Preview déjà ouverte : réutilisée telle quelle, jamais déplacée.
    leaf = existing[0];
  } else {
    // `workLeaf` doit être la leaf active AVANT la création du split, pour
    // que la nouvelle Preview soit créée à CÔTÉ d'elle.
    workspace.setActiveLeaf(workLeaf, { focus: true });
    leaf = workspace.getLeaf("split");
    await leaf.setViewState({ type: VIEW_PREVIEW, active: false });
  }

  if (leaf.isDeferred) await leaf.loadIfDeferred();

  const view = leaf.view;
  if (isScopeableViewWithState(view)) {
    // Micro-correctif « lien Continu ↔ Preview » — cette Preview connaît
    // ICI la leaf de travail EXACTE : poser (ou retirer) le lien explicite
    // AVANT le scope, pour que `setContinuSource` puisse immédiatement
    // rebrancher le scroll si cette Preview affiche déjà ce scope (cas où
    // `compileScopesEqual` empêche tout appel à `setCompileScope`
    // ci-dessous, voir PreviewView.setContinuSource). `workLeaf.view` est
    // reconnu structurellement, jamais en important ScriveningsView ici :
    // `null` protège intégralement le parcours mono-fichier Markdown.
    const continuSource = isContinuSourceView(workLeaf.view) ? workLeaf.view : null;
    view.setContinuSource?.(continuSource);


    if (!view.compileScope || !compileScopesEqual(view.compileScope, scope)) {
      await view.setCompileScope(scope);
    }
  }

  void workspace.revealLeaf(leaf);
  workspace.setActiveLeaf(workLeaf, { focus: true });

  return leaf;
}

/**
 * Ajoute l'entrée « Ouvrir avec aperçu » à un menu contextuel, si et
 * seulement si `file` est un feuillet Markdown ÉDITABLE du projet.
 *
 * Extrait en fonction autonome parce que le Binder construit son propre
 * `Menu` (BaseFeuilletsView.showFileContextMenu) et ne passe pas par le
 * hook `workspace.on("file-menu")` : l'entrée doit être ajoutable aux deux
 * endroits sans dupliquer ni la condition, ni le comportement.
 *
 * La condition portait auparavant sur `roleOfFile(...) === "scene"`. C'était
 * la cause du défaut confirmé manuellement : dans une structure
 * Partie → feuillets (le cas dès que `level1Role` vaut « parties »),
 * `roleOfFile` classe ces feuillets « chapitre », et l'entrée n'apparaissait
 * donc JAMAIS au clic droit — alors que l'aperçu Scène sait parfaitement
 * afficher n'importe quel feuillet. Le rôle éditorial n'a rien à décider
 * ici : ce qui compte est « ce fichier s'ouvre-t-il dans un éditeur ». Les
 * dossiers (parties, chapitres) passent par `showFolderContextMenu` et
 * n'atteignent jamais cette fonction.
 *
 * @returns true si l'entrée a été ajoutée.
 */
export function addOpenWithPreviewItem(
  menu: { addItem(cb: (item: MenuItemLike) => void): unknown },
  app: App,
  plugin: PreviewViewPlugin,
  file: TFile
): boolean {
  if (!(file instanceof TFile) || file.extension !== "md") return false;
  const root = plugin.getProjectFolder();
  if (!root) return false;
  if (file.path !== root.path && !file.path.startsWith(`${root.path}/`)) return false;
  // Le manuscrit compilé est une SORTIE, pas un feuillet à écrire.
  if (file.name === plugin.settings.compileFileName) return false;
  menu.addItem((item) => {
    item.setTitle(t("shared.contextMenu.openWithPreview"));
    item.setIcon("eye");
    item.onClick(() => {
      void openWithPreview(app, plugin, file);
    });
  });
  return true;
}

/** Sous-ensemble de MenuItem réellement utilisé ici. */
type MenuItemLike = {
  setTitle(title: string): unknown;
  setIcon(icon: string): unknown;
  onClick(cb: () => void): unknown;
  /* Optionnel : tous les menus n'affichent pas de coche, et l'entrée
     « Ouvrir avec aperçu » n'en a pas besoin. */
  setChecked?(checked: boolean): unknown;
};

/**
 * « Ouvrir avec aperçu » : le feuillet dans la feuille courante, l'aperçu
 * dans une feuille ADJACENTE (split vertical), en mode Scène.
 *
 * Réutilise une PreviewView déjà ouverte plutôt que d'en empiler une
 * seconde, et ne force aucune largeur : l'utilisatrice reste libre de
 * redimensionner ou déplacer les feuilles ensuite.
 */
export async function openWithPreview(
  app: App,
  plugin: PreviewViewPlugin,
  file: TFile
): Promise<void> {
  const { workspace } = app;

  // 1. Le feuillet, dans la feuille active (ou une nouvelle si aucune).
  const editorLeaf = workspace.getLeaf(false);
  await editorLeaf.openFile(file, { active: true });

  // 2. Résoudre le projectRoot et construire la portée file — rattachée à
  //    l'ouvrage du feuillet (mêmes résolveurs que le Binder), jamais
  //    reconstruite avec la racine globale quand le feuillet appartient à
  //    un ouvrage imbriqué.
  const root = plugin.getProjectFolder();
  const resolvedScope = typeof plugin.compileScopeForFile === "function" ? plugin.compileScopeForFile(file) : null;
  const projectRootPath = root ? root.path : (file.parent ? file.parent.path : file.path);
  const fileScope = resolvedScope ?? createFileScope(projectRootPath, file.path);

  // Conservé temporairement pour compatibilité
  plugin.settings.previewMode = "scene";
  await plugin.saveSettings?.();

  // 3. Une feuille adjacente, sauf si un aperçu est déjà ouvert quelque part.
  const existing = workspace.getLeavesOfType(VIEW_PREVIEW);
  let previewLeaf: WorkspaceLeaf | null = existing[0] || null;
  if (!previewLeaf) {
    previewLeaf = workspace.getLeaf("split");
    await previewLeaf.setViewState({ type: VIEW_PREVIEW, active: false });
  }
  if (previewLeaf) void workspace.revealLeaf(previewLeaf);

  /* Une feuille d'aperçu réutilisée (`existing[0]`, restaurée par la mise en
     page d'Obsidian) peut être une vue DIFFÉRÉE : son `.view` n'est alors
     qu'un placeholder sans `setCompileScope`, et l'étape 4 échouerait sans le
     moindre avertissement. La breadcrumb « Projet › Dossier › Feuillet » se
     réaffichait alors par coïncidence via le repli historique sur le fichier
     actif (breadcrumbLevels()), sans jamais poser la vraie portée ni remplir
     lastScopedNav — d'où l'effondrement au clic sur « Projet » : la toute
     première portée jamais reçue par l'instance réelle. */
  if (previewLeaf?.isDeferred) await previewLeaf.loadIfDeferred();

  // 4. Transmettre la portée file à l'instance réelle de PreviewView.
  const view = previewLeaf?.view as PreviewView | undefined;
  if (view && typeof view.setCompileScope === "function") {
    // Chemin NORMAL : reset AVANT le scope, même raison que
    // `openScopeWithPreview` — une Preview réutilisée en Support papier ne
    // doit jamais y rester accrochée pour un « Ouvrir avec aperçu » normal.
    await view.setCompileScope(fileScope);
  }

  // 5. Le focus reste à l'écriture, pas à l'aperçu.
  workspace.setActiveLeaf(editorLeaf, { focus: true });
}
