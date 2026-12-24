// @ts-check
import { builtinStatusDefaults, builtinLabelDefaults } from "./services/project-taxonomy.js";

/** Type exhaustif pour DEFAULT_SETTINGS — source de vérité unique pour les réglages. */
export type DefaultSettings = {
  language: "auto" | "fr" | "en" | "es" | "de" | "pt-br" | "tr";
  insertFolderTitles: boolean;
  insertTitles: boolean;
  insertSceneTitles: boolean;
  /** Renumérote 1, 2, 3… en continu les notes de bas de page dans le
   *  manuscrit COMPILÉ (jamais les fichiers sources) — voir compile-export.ts
   *  et utils/footnotes.ts, renumberFootnotesAcrossTexts(). */
  footnoteRenumberOnCompile: boolean;
  separator: string;
  orders: Record<string, string[]>;
  folderPositions: Record<string, number>;
  folderGoals: Record<string, number>;
  collapsed: Record<string, boolean>;
  researchOrder: Record<string, string[]>;
  boardMode: "board" | "outline" | "arcs" | "timeline";
  boardWholeManuscript: boolean;
  statusFilter: string;
  statuses: Label[];
  tagFilter: string;
  autoRename: boolean;
  renamePrefix: string;
  level1Role: "parties" | "chapitres";
  tileSize: number;
  columns: number;
  showTags: boolean;
  showProgress: boolean;
  fontSize: number;
  liveJustify: boolean;
  readingMatchLive: boolean;
  roleEditorDisplay: "callouts" | "compact";
  presentationTheme: "classic" | "course" | "ivory" | "slate";
  presentationThemes: import("./services/presentation-theme.js").PresentationThemeCustomizations;
  readingFontSize: number;
  lineHeight: number;
  textWidth: number;
  binderLayout: "split" | "tree";
  binderMode?: "binder" | "editorial";
  binderSelectedPath: string;
  binderTreeWidth: number;
  binderTreeCollapsed: boolean;
  binderListCollapsed: boolean;
  binderCompact: boolean;
  binderSplitRecursive: boolean;
  swipeGesturesEnabled: boolean;
  uiScale: number;
  autoAnalyzeInRelecture: boolean;
  sessionGoal: number;
  projectWordGoal: number;
  deadlineDate: string;
  stats: Record<string, { start: number; latest: number }>;
  cardContent: "extrait" | "synopsis" | "summary";
  indentParagraphs: boolean;
  outlineCols: Record<string, boolean>;
  outlineWidths: Record<string, number>;
  /** Plan : retour à la ligne des colonnes de texte long (Synopsis,
   *  Résumé long) au lieu d'une ligne tronquée. Réglage global uniquement
   *  (comme outlineWidths) — pas de surcharge par projet. OFF par défaut :
   *  comportement historique inchangé. */
  outlineWrapLongText: boolean;
  /* Chemin de fer : lignes d'information affichées sous le titre de chaque
     feuillet (Synopsis, pov, Personnages, Fil). Pure présentation — masquer
     une entrée ne modifie ni les données, ni les filtres, ni les rails. */
  arcsShowSynopsis: boolean;
  arcsShowPov: boolean;
  arcsShowCharacters: boolean;
  arcsShowThreads: boolean;
  showCardTags: boolean;
  projects: string[];
  projectTypeMigrationVersion: number;
  manuscriptTitle: string;
  manuscriptAuthor: string;
  epubLanguage: string;
  exportTemplate: "classique" | "moderne" | "tapuscrit";
  exportFormat: "docx" | "epub" | "pdf";
  /* Aperçu (PreviewView) : quoi afficher. "scene" (défaut) n'affiche que
     le feuillet actif et ne compile jamais ; "chapter" assemble le
     chapitre courant ; "manuscript" passe par compile() et ne
     s'actualise qu'à la demande. */
  previewMode: "scene" | "chapter" | "part" | "manuscript";
  /* Modes Chapitre/Manuscrit : faire défiler l'aperçu jusqu'au feuillet
     qui devient actif. Sans effet en mode Scène (l'aperçu EST déjà le
     feuillet actif) et ne recompile jamais. */
  previewFollowScene: boolean;
  /* Défilement synchronisé entre la feuille Markdown active et l'aperçu,
     dans les DEUX sens. Purement visuel : ne rend rien, ne compile rien. */
  previewSyncScroll: boolean;
  /* Barre de PreviewView repliée : l'aperçu occupe alors toute la place.
     Purement visuel, mémorisé d'une session à l'autre. */
  previewBarCollapsed: boolean;
  /* `trace` (LOT 6) — trace structurée minimale d'une décision APPLIQUÉE
     avec succès (voir docx-review-view.ts#ReviewApplyTrace pour la doc
     complète) : optionnelle, jamais de contenu de fichier stocké ici,
     seulement des chemins et l'horodatage déjà produit par snapshotFile.
     Une entrée ancienne sans `trace` reste valide (rétrocompatible). */
  docxReviewResolved: Record<string, Record<string, {
    applied: boolean;
    dismissed: boolean;
    trace?: {
      decidedAt: string;
      affectedFiles: Array<{ path: string; snapshotStamp?: string }>;
      fromPath?: string;
      toPath?: string;
      footnotes?: { count: number; renamedCount: number };
    };
  }>>;
  exportFrenchTypography: boolean;
  pdfPageSize: string;
  pdfOrientation: "portrait" | "landscape";
  pdfMarginTop: number;
  pdfMarginBottom: number;
  pdfMarginLeft: number;
  pdfMarginRight: number;
  pdfMirrorMargins: boolean;
  pdfDiffHeaders: boolean;
  pdfEnableHeaders: boolean;
  pdfEnableFooters: boolean;
  pdfHeaderLeft: string;
  pdfHeaderCenter: string;
  pdfHeaderRight: string;
  pdfFooterLeft: string;
  pdfFooterCenter: string;
  pdfFooterRight: string;
  pdfHeaderDistanceCm: number;
  pdfFooterDistanceCm: number;
  pdfHeaderBodyGapPt: number;
  pdfFooterBodyGapPt: number;
  pdfPageNumberPosition: "right" | "center" | "left";
  pdfHideFirstPageHeader: boolean;
  pdfOrphans: number;
  pdfWidows: number;
  pdfPreventHeadingOrphans: boolean;
  liveApostrophe: boolean;
  liveEllipsis: boolean;
  liveGuillemets: boolean;
  liveDashes: boolean;
  liveEmptyLines: "normal" | "reduit" | "invisible";
  liveHyphenation: boolean;
  liveTwoEnters: boolean;
  automaticRewriteHistory: boolean;
  rewriteHistoryInactivityMinutes: number;
  showFormattingMarks: boolean;
  concentrationWidth: number;
  dimOpacity: number;
  concentrationUnit: "line" | "paragraph";
  concentrationTypewriter: boolean;
  concentrationCounter: boolean;
  uiTransparentPanels: boolean;
  uiTransparentTabBar: boolean;
  uiHideVaultSwitcher: boolean;
  uiDimTabActions: boolean;
  writingColorsEnabled: boolean;
  writingBackgroundColor: string;
  writingTextColor: string;
  writingLightBackgroundColor: string;
  writingLightTextColor: string;
  writingDarkBackgroundColor: string;
  writingDarkTextColor: string;
  projectMeta: Record<string, ProjectMeta>;
  autoOpenBinder: boolean;
  autoOpenInspector: boolean;
  binderShowLabels: boolean;
  binderShowTags: boolean;
  binderShowStatus: boolean;
  binderShowProgress: boolean;
  binderShowWords: boolean;
  sceneNumbering: "hier" | "continue" | "aucune";
  timelineOrder: "chrono" | "narratif";
  readScope: string;
  readSelection: string[];
  timelineTagFilter: string;
  timelineScale: "siecle" | "annee" | "mois" | "jour" | "aucune";
  chronoFolder: string;
  journalFolder: string;
  /** Suffixe facultatif des fichiers quotidiens du journal, déjà normalisé
   *  avant enregistrement — voir services/journal.ts normalizeJournalSuffix. */
  journalFileSuffix: string;
  liveDoubleEnter: boolean;
  chapterNumbering: "continu" | "parPartie" | "aucune";
  binderSearch: string;
  binderSearchContent: boolean;
  researchSearch: string;
  researchTagFilter: string;
  binderStatusFilter: string;
  binderLabelFilter: string;
  /* A stored filter sentinel: the stable id ("all"/"hit"/"under"/"over",
     see services/project-taxonomy.ts) or a legacy persisted value from an
     existing data.json, normalized at read time via normalizeFilterSentinel
     — never migrated, both forms remain valid indefinitely. Typed as a
     plain string (like binderStatusFilter/binderLabelFilter/labelFilter
     above) rather than a literal union, so no historical value has to be
     spelled out in the type. */
  binderProgressFilter: string;
  labels: Label[];
  labelFilter: string;
  progressFilter: string;
  compilePresets: unknown[];
  activePreset: number;
  statsRetention: number;
  splitStatus: string;
  copyCompilerOnSplit: boolean;
  resetSynopsisOnSplit: boolean;
  resetResumeOnSplit: boolean;
  resetNotesOnSplit: boolean;
  mergeNotesSeparator: string;
  mergeModeDefault: "heading" | "comment" | "continuous";
  mergeKeepSeparatorDefault: boolean;
  mergeYamlPreset: string;
  notesShowEntities: boolean;
  notesShowFootnotes: boolean;
  notesShowSynopsis: boolean;
  notesShowResume: boolean;
  notesShowNotes: boolean;
  notesSectionOrder: string[];
  /** Fiches épinglées dans la section « Épinglées » du panneau Contexte
   *  (Lot 6) — { cheminDuFeuillet: [cheminsDesFichesÉpinglées] }, jamais
   *  global : un épinglage ne vaut que pour le feuillet depuis lequel il a
   *  été posé (voir NotesView.pinnedPathsFor/togglePinned). */
  notesPinned: Record<string, string[]>;
  structureSectionOrder: string[];
  hiddenBoardModes: string[];
  hiddenPanels: string[];
  carnetShowFloatingToolbar: boolean;
  carnetFontFamily: string;
  carnetDefaultStyles: import("./carnet/core/default-styles.js").CarnetDefaultStyles;
  filPlaceholders: NarrativeThreadState["filPlaceholders"];
  filOrigins: NarrativeThreadState["filOrigins"];
  filResolved: NarrativeThreadState["filResolved"];
  backupEnabled: boolean;
  backupIntervalMinutes: number;
  backupKeepCount: number;
  backupKeepHistory: boolean;
  [key: string]: unknown;
};

export const DEFAULT_SETTINGS: DefaultSettings = {
  language: "auto",
  insertFolderTitles: true,
  insertTitles: true,
  insertSceneTitles: false,
  footnoteRenumberOnCompile: true,
  separator: "\n\n",
  orders: {},
  folderPositions: {},
  folderGoals: {},
  collapsed: {},
  researchOrder: {},
  boardMode: "board",
  boardWholeManuscript: false,
  statusFilter: "all",
  /* Stable built-in ids (idea/draft/in_progress/revised/complete), never a
     hardcoded display string — see services/project-taxonomy.ts. Only new
     installs ever read this default: an existing data.json's own
     `statuses` array (whatever shape it already has) always overrides it
     on load, so no existing project's statuses are ever touched. */
  statuses: builtinStatusDefaults(),
  tagFilter: "",
  autoRename: true,
  renamePrefix: "chapitre",
  level1Role: "parties",
  tileSize: 240,
  columns: 0,
  showTags: true,
  showProgress: false,
  fontSize: 14,
  liveJustify: false,
  readingMatchLive: true,
  roleEditorDisplay: "callouts",
  presentationTheme: "classic",
  presentationThemes: {},
  readingFontSize: 0,
  lineHeight: 0,
  textWidth: 0,
  /* "tree" (vue simple, Binder 2.5 actuel) : jusqu'ici cette clé valait
     "split" par défaut sans jamais être lue pour choisir un mode de rendu
     (voir renderSplitBody/renderHierarchyBody, feuillets-view.ts) — elle
     pilote maintenant réellement le rendu, la vue simple reste donc le
     comportement par défaut inchangé pour tous les vaults existants. */
  binderLayout: "tree",
  binderMode: "binder",
  binderSelectedPath: "",
  binderTreeWidth: 170,
  binderTreeCollapsed: false,
  binderListCollapsed: false,
  binderCompact: false,
  binderSplitRecursive: true,
  swipeGesturesEnabled: true,
  uiScale: 100,
  autoAnalyzeInRelecture: true,
  sessionGoal: 0,
  projectWordGoal: 0,
  deadlineDate: "",
  stats: {},
  cardContent: "extrait",
  indentParagraphs: true,
  outlineCols: {
    synopsis: true, summary: false, notes: false, tags: false, label: false,
    status: true, date: false, compile: false, filename: false,
    words: true, goal: true, progress: true,
  },
  outlineWidths: {
    title: 260, synopsis: 320, summary: 340, notes: 300, tags: 150, label: 110,
    status: 105, date: 160, compile: 80, filename: 200, words: 85, goal: 85, progress: 90,
    pov: 110,
  },
  outlineWrapLongText: false,
  arcsShowSynopsis: true,
  arcsShowPov: true,
  arcsShowCharacters: true,
  arcsShowThreads: true,
  showCardTags: false,
  projects: [],
  projectTypeMigrationVersion: 0,
  manuscriptTitle: "",
  manuscriptAuthor: "",
  epubLanguage: "fr",
  exportTemplate: "classique",
  exportFormat: "docx",
  previewMode: "scene",
  previewFollowScene: true,
  previewSyncScroll: true,
  previewBarCollapsed: false,
  docxReviewResolved: {},
  exportFrenchTypography: true,
  pdfPageSize: "A4",
  pdfOrientation: "portrait",
  pdfMarginTop: 2.5,
  pdfMarginBottom: 2.5,
  pdfMarginLeft: 2.5,
  pdfMarginRight: 2.5,
  pdfMirrorMargins: true,
  pdfDiffHeaders: true,
  pdfEnableHeaders: true,
  pdfEnableFooters: true,
  pdfHeaderLeft: "{title}",
  pdfHeaderCenter: "",
  pdfHeaderRight: "{author}",
  pdfFooterLeft: "",
  pdfFooterCenter: "",
  pdfFooterRight: "Page {page} sur {pages}",
  pdfHeaderDistanceCm: 0.75,
  pdfFooterDistanceCm: 0.75,
  pdfHeaderBodyGapPt: 3,
  pdfFooterBodyGapPt: 3,
  pdfPageNumberPosition: "right",
  pdfHideFirstPageHeader: true,
  pdfOrphans: 2,
  pdfWidows: 2,
  pdfPreventHeadingOrphans: true,
  liveApostrophe: true,
  liveEllipsis: true,
  liveGuillemets: true,
  liveDashes: true,
  liveEmptyLines: "normal",
  liveHyphenation: false,
  liveTwoEnters: false,
  automaticRewriteHistory: false,
  rewriteHistoryInactivityMinutes: 10,
  showFormattingMarks: false,
  concentrationWidth: 720,
  dimOpacity: 35,
  concentrationUnit: "line",
  concentrationTypewriter: true,
  concentrationCounter: true,
  uiTransparentPanels: false,
  uiTransparentTabBar: false,
  uiHideVaultSwitcher: false,
  uiDimTabActions: false,
  writingColorsEnabled: false,
  writingBackgroundColor: "#292d25",
  writingTextColor: "#c4b49b",
  writingLightBackgroundColor: "#F7F4ED",
  writingLightTextColor: "#2E2B26",
  writingDarkBackgroundColor: "#282B24",
  writingDarkTextColor: "#C2B49A",
  projectMeta: {},
  autoOpenBinder: true,
  autoOpenInspector: true,
  binderShowLabels: false,
  binderShowTags: false,
  binderShowStatus: false,
  binderShowProgress: false,
  binderShowWords: false,
  sceneNumbering: "hier",
  timelineOrder: "chrono",
  readScope: "",
  readSelection: [],
  timelineTagFilter: "",
  timelineScale: "annee",
  chronoFolder: "Recherche/Chronologie",
  journalFolder: "Journal",
  journalFileSuffix: "",
  liveDoubleEnter: true,
  chapterNumbering: "continu",
  binderSearch: "",
  binderSearchContent: true,
  researchSearch: "",
  researchTagFilter: "",
  binderStatusFilter: "all",
  binderLabelFilter: "all",
  binderProgressFilter: "all",
  /* Stable built-in ids (red/orange/yellow/green/blue/purple), never a
     hardcoded display string — see services/project-taxonomy.ts. Only new
     installs ever read this default: an existing data.json's own
     `labels` array always overrides it on load. */
  labels: builtinLabelDefaults(),
  labelFilter: "all",
  progressFilter: "all",
  compilePresets: [],
  activePreset: -1,
  statsRetention: 120,
  splitStatus: "brouillon",
  copyCompilerOnSplit: true,
  resetSynopsisOnSplit: true,
  resetResumeOnSplit: true,
  resetNotesOnSplit: true,
  mergeNotesSeparator: "\n\n---\n\n",
  mergeModeDefault: "heading",
  mergeKeepSeparatorDefault: true,
  mergeYamlPreset: "roman",
  notesShowEntities: true,
  notesShowFootnotes: true,
  notesShowSynopsis: true,
  notesShowResume: true,
  notesShowNotes: true,
  notesSectionOrder: ["Synopsis", "Résumé", "Notes"],
  notesPinned: {},
  structureSectionOrder: ["Progression", "Compteurs"],
  hiddenBoardModes: [],
  hiddenPanels: [],
  carnetShowFloatingToolbar: true,
  carnetFontFamily: "",
  carnetDefaultStyles: {},
  filPlaceholders: {},
  filOrigins: {},
  filResolved: [],
  backupEnabled: true,
  backupIntervalMinutes: 30,
  backupKeepCount: 5,
  backupKeepHistory: true,
};
