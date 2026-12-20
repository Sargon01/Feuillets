/** Formes de données majeures de Feuillets, déclarées une seule fois pour
 * tout le plugin. Fichier de déclaration global (aucun import/export au
 * niveau racine) : ces types sont visibles depuis n'importe quel fichier
 * sans rien importer — on écrit simplement `@param {SceneFrontmatter} fm`.
 *
 * Le code reste en JavaScript, la vérification est OPT-IN fichier par
 * fichier via `// @ts-check` en tête (tsconfig garde `checkJs: false`).
 * Ajouter la directive à un fichier le fait entrer dans le `tsc -noEmit`
 * du build — ne l'ajouter qu'après avoir vérifié qu'il passe.
 *
 * Règle : ne déclarer que des champs VÉRIFIÉS dans le code. Un type qui
 * ment est pire que pas de type — il fait passer une faute de frappe pour
 * un accès légitime. */

/** Frontmatter YAML d'un feuillet. Tout est optionnel : le frontmatter est
 * écrit à la main par l'auteur, rien ne garantit qu'une clé existe ni
 * qu'elle a le bon type — d'où les `typeof x === "string"` défensifs de
 * services/frontmatter.js. La signature d'index autorise les clés libres :
 * un projet peut définir ses propres champs. */
declare type SceneFrontmatter = {
  /** Titre affiché et compilé ; `title` est le repli anglophone. */
  titre?: string;
  title?: string;
  /** Sous-titre, compilé un niveau sous `titre` (compiledSubtitleFor). */
  sous_titre?: string;
  /** Titre court des vues denses. `titre_binder`/`titre_court` sont les
   *  anciennes clés, conservées pour les fiches antérieures au renommage
   *  et reportées sur `short_title` par withLegacyFieldAliases. */
  short_title?: string;
  titre_binder?: string;
  titre_court?: string;
  /** Fiches personnage du panneau Recherche : replis du titre (titleFor). */
  nom?: string;
  "prénom"?: string;

  /** Rang dans la fratrie, écrit par writeOrder(). 1-indexé. */
  ordre?: string | number;
  /** L'une des valeurs de STATUSES (src/constants.js). */
  statut?: string;
  /** Liste YAML, ou chaîne séparée par virgules/espaces (tagsOf). */
  tags?: string | string[];
  /** Un feuillet peut porter plusieurs labels (labelsOf). `labels` est un
   *  alias au pluriel lu en repli quand `label` est absent. */
  label?: string | string[];
  labels?: string | string[];
  /** Inclusion à la compilation ; `compile` est l'ancienne clé. */
  compiler?: boolean;
  compile?: boolean;

  synopsis?: string;
  resume?: string;
  notes?: string;
  objectif?: number;
  date?: string;
  type?: string;

  /** Fils narratifs — voir services/narrative-threads.js. */
  fil?: string | string[];
  arc?: string | string[];
  arcs?: string | string[];
  arc_secondaire?: string | string[];
  personnages?: string | string[];
  rythme?: string;

  /** Fiches de chronologie / bibliographie. */
  annee?: string | number;
  naissance?: string;
  mort?: string;
  birth?: string;
  death?: string;
  auteur?: string;
  editeur?: string;
  edition?: string;
  cite_count?: number;

  [key: string]: unknown;
};

/** A color label, as stored in settings.labels / ProjectMeta.labels.
 * `name` stays REQUIRED (type unchanged so nothing else breaks): a
 * LEGACY/custom entry carries real user data there, displayed and stored
 * exactly as typed, never translated or rewritten. A BUILT-IN entry
 * (introduced by services/project-taxonomy.ts) ADDITIONALLY carries `id`,
 * its stable identity — display text and stored value both resolve
 * through that module, never through `name`, which remains only as an
 * English compatibility fallback for a surface that still reads `.name`
 * directly (see project-taxonomy.ts builtinLabelDefaults). */
declare type Label = {
  name: string;
  id?: string;
  color: string;
};

/** A customizable status, as stored in settings.statuses /
 * ProjectMeta.statuses — see constants.ts getProjectStatuses/getStatusColor
 * and services/project-taxonomy.ts. Same contract as `Label` above:
 * `name` for a legacy/custom entry, `id` for a stable built-in entry
 * (`name` then just a compatibility fallback, never the source of truth
 * for display). */
declare type ProjectStatusEntry = {
  name?: string;
  id?: string;
  color: string;
};

/** Réglages de composition d'un ouvrage — objet normalisé UNIQUE consommé
 * par la compilation (services/compile-export.ts effectiveComposition) pour
 * tous les réglages de la section Composition (Édition → Composition) :
 * avant le manuscrit (sommaire, tables), le manuscrit lui-même (titres,
 * séparateur), après le manuscrit (table des matières, bibliographie,
 * annexes) et les notes de bas de page. Extrait du type déjà utilisé par
 * activePresetConfig() — PresetConfig en reprend un sous-ensemble par
 * `Pick` plutôt que de redéclarer séparément les mêmes champs (voir plus
 * bas). Ne couvre JAMAIS Mise en page, dossier de sortie, métadonnées
 * générales de projet ni catalogue de presets : ces réglages restent
 * toujours globaux, jamais propres à un ouvrage — voir
 * services/ouvrage-composition.ts. */
declare type EditorialDocumentSettings = {
  template?: ExportTemplateV2;
  automaticTitle?: boolean;
  frenchTypography?: boolean;
};

declare type OuvrageCompositionConfig = {
  /** Nom de fichier de sortie — seul champ de composition qu'un ouvrage
   *  peut vouloir distinct sans que cela relève du "dossier de sortie"
   *  (son EMPLACEMENT, lui, reste toujours global). */
  fileName: string;
  /** Rôle du premier niveau de dossiers sous la racine éditoriale
   *  ("Structure" — edition-composition-content.ts renderStructureSection,
   *  settings.level1Role / ProjectMeta.level1Role). */
  level1Role: "parties" | "chapitres";
  /** Numérotation des chapitres (settings.chapterNumbering). */
  chapterNumbering: "continu" | "parPartie" | "aucune";
  /** Numérotation des sections/scènes (settings.sceneNumbering). */
  sceneNumbering: "hier" | "continue" | "aucune";
  /** Renumérotation automatique des titres au renommage (settings.autoRename). */
  autoRename: boolean;
  /** Préfixe utilisé par cette renumérotation (settings.renamePrefix). */
  renamePrefix: string;
  folderTitles: boolean;
  chapterTitles: boolean;
  sceneTitles: boolean;
  separator: string;
  footnoteRenumberOnCompile: boolean;
  summary: boolean;
  tables: boolean;
  toc: boolean;
  bibliography: boolean;
  annexes: boolean;
};

declare type OuvrageConfig = {
  version: 1;
  fullPageCover?: FullPageCover;
  /** Composition propre à CET ouvrage — absente = héritage intégral de la
   *  composition effective du projet global (resolveOuvrageComposition).
   *  Toujours une copie COMPLÈTE une fois posée (materializeOuvrageComposition
   *  puis mise à jour), jamais un delta partiel — voir
   *  services/ouvrage-composition.ts, seul lecteur/écrivain légitime. */
  composition?: OuvrageCompositionConfig;
};

declare type FullPageCover = {
  path: string;
  enabled: boolean;
  fit: "fill" | "fit";
};

declare type FolderWorkspacePreset = "free" | "fiction" | "nonfiction";

declare type FolderWorkspaceConfig = {
  version: 1;
  /** Persistent workspace identity, independent of editorial identity and session isolation. */
  workspaceRoot?: true;
  /** Statut d'ouvrage (racine éditoriale imbriquée) de CE dossier — voir
   *  services/editorial-roots.ts isOuvrageRoot/registerOuvrage/
   *  unregisterOuvrage, seuls lecteurs/écrivains légitimes de ce champ. */
  ouvrage?: OuvrageConfig;
  preset?: FolderWorkspacePreset;
  statuses?: ProjectStatusEntry[];
  labels?: Label[];
  favoriteTags?: string[];
  wordGoal?: number;
  tolerance?: number;
  projectWordGoal?: number;
  deadlineDate?: string;
  sessionGoal?: number;
  planningField?: "synopsis" | "summary";
  newSheetIncludeSources?: boolean;
  cardContent?: string;
  hiddenBoardModes?: string[];
  outlineCols?: Record<string, boolean>;
  outlineColumnOrder?: string[];
  outlineProperties?: import("./utils/outline-columns.js").OutlineProperties;
  outlineSort?: import("./utils/outline-columns.js").OutlineSort;
  dateDisplayFormat?: DateDisplayFormat;
  continuOrder?: ContinuOrder;
  continuFilter?: SheetFilterCriteria;
  indentParagraphs?: boolean;
  liveJustify?: boolean;
  liveEmptyLines?: "normal" | "reduit" | "invisible";
  liveHyphenation?: boolean;
  readingFontSize?: number;
  lineHeight?: number;
  textWidth?: number;
  pandocCitationPreviewStyle?: PandocCitationPreviewStyle;
  citekeyBibliographyPath?: string;
  citekeyCslPath?: string;
  citationLocale?: string;
};

/** Champs frontmatter dont la clé YAML réelle peut être remappée par projet
 * — voir ProjectMeta.propertyMap et services/frontmatter.ts. Liste fermée
 * volontairement (chantier « mapping des propriétés » V1) : `title`, `tags`,
 * `order`, `compile`, `type` et les propriétés techniques/export restent
 * TOUJOURS les clés canoniques, jamais mappables. */
declare type MappableFrontmatterField =
  | "synopsis"
  | "summary"
  | "status"
  | "pov"
  | "label"
  | "goal"
  | "thread"
  | "characters"
  | "date";

/** Style de rendu des citations Pandoc/Zotero en Aperçu. */
declare type PandocCitationPreviewStyle = "off" | "author-date" | "csl";

/** Métadonnées par dossier projet : `settings.projectMeta[cheminDossier]`.
 * À la fois fiche d'identité (nom, icône, type, description) et réglages
 * propres à CE projet, qui priment sur les réglages globaux du même nom.
 * Écrit champ par champ par ui/project-modals.ts — TOUT est optionnel,
 * `{}` est un état normal (voir `S.projectMeta[path] = {}`). */
declare type ProjectMeta = {
  externalResearch?: Record<string, import("./services/external-research.js").ExternalReference[]>;
  fullPageCover?: FullPageCover;
  folderCarnets?: Record<string, import("./carnet/core/folder-carnets.js").FolderCarnetRegistration>;
  sheetCarnets?: import("./carnet/core/sheet-carnets.js").SheetCarnetRegistry;
  /** Préférences locales par dossier, indexées par chemin relatif au manuscrit.
   *  Porte aussi, depuis la fusion avec les anciennes racines d'ouvrage, le
   *  statut d'ouvrage de chaque dossier (FolderWorkspaceConfig.ouvrage). */
  folderWorkspaces?: Record<string, FolderWorkspaceConfig>;
  /** LOT UNIQUE .feuil — composition effective du projet au moment de l'export.
   *  Créé UNIQUEMENT par l'import .feuil, jamais par une simple lecture ni par
   *  les projets existants. */
  projectComposition?: OuvrageCompositionConfig;
  /** Nom d'affichage personnalisé ; sinon le nom du dossier. */
  name?: string;
  /** Emoji ou nom d'icône Lucide. */
  icon?: string;
  /** Clé de PROJECT_MODES (utils/project-modes.js) : "fiction", "nonfiction"… */
  type?: string;
  description?: string;
  presentationTheme?: import("./services/presentation-theme.js").PresentationThemeId;
  author?: string;
  /** Palette propre au projet ; sinon repli sur settings.labels (labelColor). */
  labels?: Label[];
  /** Style bibliographique — services/citations.js. */
  citationStyle?: string;
  /** Mode d'aperçu des citations Pandoc/Zotero en Aperçu ; "off" par défaut. */
  pandocCitationPreviewStyle?: PandocCitationPreviewStyle;
  /** Chemin relatif au fichier .bib / Pandoc bibliography (ex. "Bibliographie/references.bib"). */
  pandocBibliographyPath?: string;
  citekeyBibliographyPath?: string;
  citekeyCslPath?: string;
  citationLocale?: string;
  /** Filtres Recherche sauvegardés — ui/entity-modals.ts ManageSavedFiltersModal. */
  savedResearchFilters?: SavedResearchFilter[];
  sheetFilters?: ProjectSheetFilters;
  /** Association dossier Binder (clé : chemin du dossier manuscrit) → dossier
   *  Recherche (valeur : chemin du dossier de recherche associé). Persistée par
   *  projet dans ProjectMeta ; maintenue par main.ts
   *  (get/set/removeLinkedResearchFolder, remapResearchFolderLinks). */
  researchFolderLinks?: Record<string, string>;
  level1Role?: "parties" | "chapitres";
  narrativeState?: {
    placeholders: Record<string, string>;
    origins: Record<string, string>;
    resolved: string[];
  };

  /* Réglages globaux surchargés par projet. */
  boardMode?: string;
  boardWholeManuscript?: boolean;
  /** Préférence runtime propre au projet ; absente sur les projets legacy,
   * avec repli compatible ; une lecture simple ne l'écrit jamais. */
  planningField?: "synopsis" | "summary";
  /** Préférence runtime propre au projet ; absente sur les projets legacy,
   * avec repli compatible ; une lecture simple ne l'écrit jamais. */
  newSheetIncludeSources?: boolean;
  cardContent?: string;
  hiddenBoardModes?: string[];
  /** Colonnes du Plan propres au projet. Absentes sur les projets legacy. */
  outlineCols?: Record<string, boolean>;
  outlineColumnOrder?: string[];
  outlineProperties?: import("./utils/outline-columns.js").OutlineProperties;
  outlineSort?: import("./utils/outline-columns.js").OutlineSort;
  dateDisplayFormat?: DateDisplayFormat;
  continuOrder?: ContinuOrder;

  /* Réglages globaux surchargeables par projet. Repli sur le réglage global
   * du même nom quand absent — voir services/project-settings.ts, seul
   * point de résolution. Aucun de ces champs n'est créé par une simple
   * lecture/ouverture du panneau : uniquement au premier réglage MODIFIÉ
   * depuis le panneau Projet (clone-on-first-edit), jamais en repli
   * silencieux d'une valeur globale copiée. */
  /** Statuts propres au projet ; sinon repli sur settings.statuses. */
  statuses?: ProjectStatusEntry[];
  /** Tags favoris proposés par Feuillets pour CE projet ; sinon repli sur
   *  settings.favoriteTags. Les tags eux-mêmes restent la propriété
   *  Obsidian standard `tags:` — ceci n'administre qu'une liste de
   *  suggestions, pas un système de tags parallèle. */
  favoriteTags?: string[];
  /** Objectif de mots par défaut d'un feuillet ; sinon settings.wordGoal. */
  wordGoal?: number;
  /** Tolérance (mots) autour de l'objectif pour l'état « atteint » de
   *  l'anneau de progression ; sinon settings.tolerance. */
  tolerance?: number;
  /** Objectif total de mots du manuscrit ; sinon settings.projectWordGoal. */
  projectWordGoal?: number;
  /** Date limite (AAAA-MM-JJ) ; sinon settings.deadlineDate. */
  deadlineDate?: string;
  /** Objectif de mots par session d'écriture ; sinon settings.sessionGoal. */
  sessionGoal?: number;
  /** Correspondance des propriétés frontmatter mappables → clé YAML réelle
   *  utilisée dans CE projet (ex. `{ status: "State" }`). Absent ou vide =
   *  aucun mapping, résolution par défaut (clé canonique Feuillets, repli
   *  sur les alias hérités) — voir services/frontmatter.ts fmOf(). */
  propertyMap?: Partial<Record<MappableFrontmatterField, string>>;
  /** Statistiques quotidiennes du Journal PROPRES à ce projet — source
   *  canonique unique, voir utils/journal-stats.ts (fonctions pures :
   *  validateStatsTable, resolveProjectStats, recordDailyTotal…) et
   *  main.ts (updateJournalStatsForActiveProject, migrateLegacyJournalStats,
   *  trimStats). `settings.stats` (plus bas) n'est plus qu'un stockage
   *  historique migré une seule fois vers le projet actif au premier
   *  chargement valide — jamais recopié vers plusieurs projets. Données
   *  d'activité locales, non éditoriales : exclues du manifeste `.feuil`
   *  (services/feuil-project-export.ts, cloneMeta). */
  journalStats?: Record<string, { start: number; latest: number }>;

  [key: string]: unknown;
};

/** Filtre Recherche (texte + tag) sauvegardé sous un nom — voir
 * ProjectMeta.savedResearchFilters et ui/entity-modals.ts. */
declare type SavedResearchFilter = {
  name: string;
  search?: string;
  tag?: string;
};

declare type DateDisplayFormat = "long" | "short" | "iso";
declare type ContinuOrder = "binder" | "date-asc" | "date-desc";
declare type SheetFilterScope = "binder" | "board" | "arcs" | "continu";

declare type SheetFilterCriteria = {
  date?: import("./services/sheet-date-filter.js").SheetDateFilter;
  status: string;
  label: string;
  progress: string;
  search: string;
  searchContent: boolean;
  pov: string;
  tag: string;
  arcLabel: string;
  arcCharacter: string;
  arcThread: string;
  arcPov: string;
};

declare type SavedSheetFilter = { name: string; criteria: SheetFilterCriteria };
declare type SheetFilterState = { active: SheetFilterCriteria; saved: SavedSheetFilter[] };
declare type ProjectSheetFilters = Partial<Record<SheetFilterScope, SheetFilterState>>;

/** Marges en centimètres, forme normalisée renvoyée par marginsFor(). */
declare type Margins = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

/** Style d'un niveau de titre (h1/h2/h3) d'un modèle d'export. Champ absent
 * = repli du moteur concerné ; niveau entièrement absent = repli historique
 * « saut de page systématique, police héritée » (normalizeHeadings). */
declare type HeadingStyle = {
  fontFamily?: string;
  fontSizePt?: number;
  align?: string;
  bold?: boolean;
  italic?: boolean;
  colorHex?: string;
  /** Absent = aucune déclaration `text-decoration` (repli historique) ;
   * `true`/`false` posent explicitement souligné/non souligné (templateToCss). */
  underline?: boolean;
  marginTopPt?: number;
  marginBottomPt?: number;
  pageBreakBefore?: boolean;
};

/** Profil fonctionnel d'un modèle d'export V2. */
declare type TemplateProfile = "manuscript" | "document" | "academic";

/** Formats de page pris en charge par les modèles d'export V2. `letter`
 * est conservé pour les réglages PDF legacy déjà persistés. */
declare type TemplatePageSize = "A4" | "A5" | "Letter" | "letter";

/** Orientation d'une page dans un modèle d'export V2. */
declare type TemplateOrientation = "portrait" | "landscape";
declare type PdfOutputLayout = "single" | "two-up-successive" | "two-up-duplicate";

/** Alignement horizontal pris en charge par les modèles d'export V2. */
declare type TemplateAlign = "left" | "center" | "right" | "justify";

/** Style d'un niveau de titre dans un modèle d'export V2. Il est séparé du
 * type legacy pour permettre à V2 d'exprimer sa police propre. */
declare type HeadingStyleV2 = {
  fontFamily?: string;
  fontSizePt?: number;
  align?: TemplateAlign;
  bold?: boolean;
  italic?: boolean;
  colorHex?: string;
  /** Absent = aucune déclaration `text-decoration` (repli historique) ;
   * `true`/`false` posent explicitement souligné/non souligné (templateToCss). */
  underline?: boolean;
  marginTopPt?: number;
  marginBottomPt?: number;
  pageBreakBefore?: boolean;
};

/** Style d'un rôle de page de titre (titre, sous-titre, mots, auteur,
 * adresse, coordonnées — rôles libres, voir titleRoleCss). */
declare type TitlePageStyle = {
  fontSizePt?: number;
  align?: string;
  bold?: boolean;
  italic?: boolean;
  marginTopPt?: number;
  marginBottomPt?: number;
  marginLeftPt?: number;
  marginRightPt?: number;
};

/** Modèle de mise en page pour l'export natif EPUB/DOCX/PDF — source de
 * vérité unique consommée par les trois formats (utils/export-templates.js).
 *
 * Un modèle personnalisé est un fichier Resources/Layouts/<clé>.md dont le
 * frontmatter est fusionné PAR-DESSUS le modèle « classique »
 * (loadCustomTemplates) : d'où la signature d'index, et d'où le fait que
 * seuls `key` et `label` sont réellement garantis présents. */
declare type TemplateDropCap = {
  enabled: boolean;
  afterH1: boolean;
  afterH2: boolean;
  lines: number;
  fontFamily?: string;
  colorHex?: string;
  spacingPt: number;
  kind?: "drop" | "raised";
  shortParagraphs?: "auto" | "raised" | "small-caps" | "none";
  dialogue?: "small-caps" | "none";
};

declare type ExportTemplate = {
  dropCap?: TemplateDropCap;
  /** Identifiant ET nom de fichier du modèle personnalisé : "classique"… */
  key: string;
  /** Libellé affiché dans le sélecteur d'export. */
  label: string;
  /** Vrai pour un modèle issu de Resources/Layouts, pas un intégré. */
  custom?: boolean;
  /** Profil explicitement projeté depuis un gabarit V2 personnalisé. */
  profile?: TemplateProfile;

  fontFamily?: string;
  /** Police des titres ; repli sur fontFamily si absente (templateToCss). */
  headingFontFamily?: string;
  fontSizePt?: number;
  /** Multiplicateur (2 = double interligne), pas une valeur en points. */
  lineHeight?: number;
  align?: string;
  /** Alinéa de première ligne ; `indentPt` en règle la largeur (défaut 1.5em). */
  indent?: boolean;
  indentPt?: number;
  /** Espacement entre paragraphes : `true` = 1em après. Alternative exclusive,
   *  `paragraphSpacingPt` = espacement explicite AVANT, en points. */
  paragraphSpacing?: boolean;
  paragraphSpacingPt?: number;
  paragraphSpacingAfterPt?: number;
  hyphenation?: boolean;
  blockquote?: { italic?: boolean; colorHex?: string; fontFamily?: string; fontSizePt?: number; lineHeight?: number; align?: TemplateAlign; firstLineIndentPt?: number; marginTopPt?: number; marginBottomPt?: number; marginLeftPt?: number; marginRightPt?: number };
  /** Couleur du corps de texte — projection de `ExportTemplateV2.body.colorHex`
   * (legacyFieldsFromV2). Absent = aucune déclaration `color` sur `body`
   * dans templateToCss (repli historique). N'écrase jamais les couleurs plus
   * spécifiques (repères sémantiques, callouts natifs, citations, liens). */
  colorHex?: string;

  /** Marge uniforme ; `marginsCm` (asymétrique) prime si présent (marginsFor). */
  marginCm?: number;
  marginsCm?: Margins;

  pageNumbers?: boolean;
  /** "footer-right" par défaut ; "header-right" est DOCX uniquement. */
  pageNumberPosition?: string;
  /** Texte affiché à la place d'un `<hr>`, ex. "* * *". */
  sceneDivider?: string;

  /* Supports paginés uniquement (export PDF) : l'EPUB, reflowable par nature,
     ignore volontairement ces deux champs — voir templatePrintCss. */
  /** "landscape" ; posé dans la règle @page par l'appelant, pas ici. */
  pageOrientation?: string;
  pdfOutputLayout?: PdfOutputLayout;
  columns?: { count: number; gutterPt: number };

  /* Géométrie et bandes projetées depuis un gabarit V2 (§24 du chantier
     « espace central », voir legacyFieldsFromV2 dans services/export-
     templates-custom.ts). ABSENTES des gabarits intégrés : c'est précisément
     ce qui fait que les anciens réglages PDF restent le repli exact pour eux,
     sans aucune régression. Quand elles sont présentes, elles PRIMENT. */
  /** Format de page ("A4" | "A5" | "Letter") exprimé par le gabarit. */
  pageSize?: TemplatePageSize;
  mirrorMargins?: boolean;
  header?: ExportTemplateV2["header"];
  footer?: ExportTemplateV2["footer"];
  firstPage?: ExportTemplateV2["firstPage"];

  headings?: { h1?: HeadingStyle; h2?: HeadingStyle; h3?: HeadingStyle; h4?: HeadingStyle; h5?: HeadingStyle; h6?: HeadingStyle; [key: string]: HeadingStyle | undefined };
  /** Ancien champ, H1 uniquement — normalizeHeadings le traduit en headings.h1. */
  chapterTitle?: HeadingStyle;

  titlePage?: { styles?: Record<string, TitlePageStyle> };

  /** Affichage des repères sémantiques Feuillets (rôles pédagogiques) dans
   *  le Preview paginé et le PDF — jamais l'éditeur (Live Preview) ni le
   *  DOCX. Absent = "legacy" (rendu historique inchangé) — voir
   *  templateToCss (utils/export-templates.ts). */
  semanticRoleMarkers?: "legacy" | "show" | "hide";
  /** Encadrement par défaut par rôle sémantique (gabarit). Absent = aucun encadrement. */
  semanticRoleFrames?: Partial<Record<string, "border" | "tinted">>;

  [key: string]: unknown;
};

/** Modèle après résolution : les trois valeurs de typographie du corps sont
 * garanties par les modèles intégrés ou le repli « classique ». */
declare type ResolvedExportTemplate = ExportTemplate & {
  fontFamily: string;
  fontSizePt: number;
  lineHeight: number;
};

/** Modèle de mise en page V2. Il est indépendant des consommateurs legacy :
 * normalizeLegacyTemplate() le construit sans modifier le modèle source ni
 * les réglages PDF historiques. */
declare type ExportTemplateV2 = {
  version: 2;
  profile: TemplateProfile;
  page: {
    size: TemplatePageSize;
    orientation: TemplateOrientation;
    marginsCm: Margins;
    mirrorMargins: boolean;
    outputLayout?: PdfOutputLayout;
    columns: { count: number; gutterPt: number };
  };
  body: {
    dropCap?: TemplateDropCap;
    fontFamily: string;
    fontSizePt: number;
    lineHeight: number;
    align: TemplateAlign;
    firstLineIndentPt: number;
    paragraphSpacingBeforePt: number;
    paragraphSpacingAfterPt: number;
    hyphenation: boolean;
    /** Couleur du corps de texte. Absent = repli historique (aucune
     * déclaration `color` propre au corps — voir ExportTemplate.colorHex). */
    colorHex?: string;
  };
  headings: { h1: HeadingStyleV2; h2: HeadingStyleV2; h3: HeadingStyleV2; h4: HeadingStyleV2; h5: HeadingStyleV2; h6: HeadingStyleV2 };
  blockquote: { italic?: boolean; colorHex?: string; fontFamily?: string; fontSizePt?: number; lineHeight?: number; align?: TemplateAlign; firstLineIndentPt?: number; marginTopPt?: number; marginBottomPt?: number; marginLeftPt?: number; marginRightPt?: number };
  sceneDivider: string;
  header: {
    enabled: boolean;
    left: string;
    center: string;
    right: string;
    distanceCm: number;
    bodyGapPt: number;
    differentOddEven: boolean;
  };
  footer: {
    enabled: boolean;
    left: string;
    center: string;
    right: string;
    distanceCm: number;
    bodyGapPt: number;
  };
  firstPage: {
    hideHeader: boolean;
    pageNumberPosition: "right" | "center" | "left";
  };
  titlePage: { styles: Record<string, TitlePageStyle> };
  /** Voir ExportTemplate.semanticRoleMarkers — même contrat, toujours
   *  normalisé ("legacy" par défaut) contrairement au champ legacy optionnel. */
  semanticRoleMarkers: "legacy" | "show" | "hide";
  /** Encadrement optionnel par défaut par rôle sémantique (absent = rendu historique sans encadrement). */
  semanticRoleFrames?: Partial<Record<string, "border" | "tinted">>;
};

/** Variante partielle d'un modèle V2, destinée aux entrées qui ne
 * renseignent qu'une partie des blocs avant normalisation. */
declare type ExportTemplateV2Draft = {
  version?: 2;
  profile?: TemplateProfile;
  page?: Partial<ExportTemplateV2["page"]>;
  body?: Partial<ExportTemplateV2["body"]>;
  headings?: Partial<ExportTemplateV2["headings"]>;
  blockquote?: Partial<ExportTemplateV2["blockquote"]>;
  sceneDivider?: string;
  header?: Partial<ExportTemplateV2["header"]>;
  footer?: Partial<ExportTemplateV2["footer"]>;
  firstPage?: Partial<ExportTemplateV2["firstPage"]>;
  titlePage?: Partial<ExportTemplateV2["titlePage"]>;
  semanticRoleMarkers?: ExportTemplateV2["semanticRoleMarkers"];
  semanticRoleFrames?: ExportTemplateV2["semanticRoleFrames"];
};

/** État persistant des fils narratifs. Les clés sont les valeurs de `thread`
 * du frontmatter ; les valeurs sont les chemins du feuillet qui porte le
 * marqueur automatique ou de son origine. Voir services/narrative-threads.js. */
declare type NarrativeThreadState = {
  filPlaceholders: Record<string, string>;
  filOrigins: Record<string, string>;
  filResolved: string[];
};

/** État mémoire minimal utilisé par l'automatisation des fils narratifs.
 * Il reste volontairement séparé de FeuilletsSettings : ces collections ne
 * sont jamais persistées et appartiennent à l'instance du plugin. */
declare type NarrativeThreadsPluginState = {
  _filSuppressed?: Set<string>;
  _filQueues?: Map<string, Promise<void>>;
  saveSettings(): Promise<void>;
};

/** Réglages du plugin. Volontairement PARTIEL : seuls les champs consommés
 * par du code déjà vérifié sont déclarés, la signature d'index couvre le
 * reste. DEFAULT_SETTINGS (src/default-settings.js) reste la référence
 * exhaustive et commentée — ne pas la dupliquer ici. */
declare type FeuilletsSettings = {
  /** Last successful export destination in this vault. */
  lastExportFolder?: string;
  /** Chemin du dossier projet actif. Réellement optionnel : c'est le seul
   *  champ ci-dessous ABSENT de DEFAULT_SETTINGS, donc undefined tant
   *  qu'aucun projet n'a été choisi — d'où le garde de labelColor(). */
  projectFolder?: string;
  presentationTheme: import("./services/presentation-theme.js").PresentationThemeId;
  presentationThemes: import("./services/presentation-theme.js").PresentationThemeCustomizations;
  /** Tags favoris (settings/feuillets-setting-tab.ts), toujours lus avec
   *  un repli `|| []` : absent de DEFAULT_SETTINGS, jamais initialisé. */
  favoriteTags?: string[];

  /* Les champs suivants sont NON optionnels : loadSettings() fait un
     `Object.assign({}, DEFAULT_SETTINGS, data)` (src/main.js), donc toute
     clé de DEFAULT_SETTINGS est toujours présente, même sur un data.json
     ancien ou tronqué. Les déclarer optionnels obligerait à écrire des
     gardes `?.` mensongers dans tout le code. */
  projectMeta: Record<string, ProjectMeta>;
  /** Version de la migration one-shot des types legacy. */
  projectTypeMigrationVersion: number;
  /** Palette globale, repli quand le projet n'a pas la sienne. */
  labels: Label[];
  /** Dossiers projet connus, en plus du projet actuellement actif. */
  projects: string[];
  /** { cheminDossier: objectif en mots }. */
  folderGoals: Record<string, number>;
  /** { cheminDossier: [noms des enfants, dans l'ordre] }. */
  orders: Record<string, string[]>;
  folderPositions: Record<string, number>;
  collapsed: Record<string, boolean>;
  /** Ordre visuel des espaces et dossiers Recherche — jamais le Binder ni
   *  la compilation (voir services/research-order.ts). { clé de parent
   *  (chemin réel de dossier, ou clé virtuelle pour le niveau des espaces) :
   *  [clés des enfants, dans l'ordre affiché] }. */
  researchOrder: Record<string, string[]>;

  /** Valeurs utilisées pour l'initialisation de l'arborescence projet. */
  manuscriptTitle: string;
  epubLanguage: string;
  exportTemplate: string;

  pdfPageSize: string;
  pdfOrientation: "portrait" | "landscape";
  /** Disposition physique PDF/Preview ; absent = page unique historique. */
  pdfOutputLayout?: "single" | "two-up-successive" | "two-up-duplicate";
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

  journalFolder: string;
  /** Suffixe facultatif des fichiers quotidiens du journal ("log" → "AAAA-
   *  MM-JJ-log.md"), déjà normalisé (services/journal.ts normalizeJournalSuffix)
   *  avant d'être enregistré ; "" = comportement historique inchangé. */
  journalFileSuffix: string;
  wordGoal: number;
  chronoFolder: string;

  /** Automatisation des fils narratifs, persistée dans les réglages. */
  filPlaceholders: NarrativeThreadState["filPlaceholders"];
  filOrigins: NarrativeThreadState["filOrigins"];
  filResolved: NarrativeThreadState["filResolved"];

  /** Stable-id built-in statuses (project-taxonomy.ts) or legacy/custom
   *  `{ name, color }` entries — same contract as `ProjectMeta.statuses`
   *  below; this declaration only lagged behind that one. */
  statuses: ProjectStatusEntry[];
  hiddenPanels: string[];
  carnetShowFloatingToolbar: boolean;
  carnetFontFamily: string;
  carnetDefaultStyles: import("./carnet/core/default-styles.js").CarnetDefaultStyles;
  hiddenBoardModes: string[];

  statusFilter: string;
  labelFilter: string;
  progressFilter: string;
  povFilter: string;
  tagFilter: string;

  binderLayout: "split" | "tree";
  binderMode?: "binder" | "editorial";
  editorialDocuments?: Record<string, EditorialDocumentSettings>;
  editorialPackets?: import("./services/editorial-packet.js").EditorialPacket[];
  binderSelectedPath: string;
  binderSearch: string;
  binderSearchContent: boolean;
  binderStatusFilter: string;
  binderLabelFilter: string;
  binderProgressFilter: string;
  researchSearch: string;
  researchTagFilter: string;
  binderTreeWidth: number;
  binderTreeCollapsed: boolean;
  binderListCollapsed: boolean;
  binderCompact: boolean;
  binderSplitRecursive: boolean;
  binderShowLabels: boolean;
  binderShowTags: boolean;
  binderShowStatus: boolean;
  binderShowProgress: boolean;
  binderShowWords: boolean;
  listPanePreviewField: string;
  listPanePreviewLines: number;

  boardMode: string;
  cardContent: string;
  tileSize: number;
  columns: number;
  fontSize: number;
  uiScale: number;
  showCardTags: boolean;
  showProgress: boolean;
  outlineCols: Record<string, boolean>;
  outlineWidths: Record<string, number>;

  readScope: string;
  readSelection: string[];
  timelineTagFilter: string;
  timelineOrder: string;
  timelineScale: string;
  compilePresets: unknown[];

  /** Inspecteur auto-ouvert au démarrage si un projet est actif. */
  autoOpenInspector: boolean;

  /** Préfixe des chapitres auto-renommés (chapterPattern/renumberTitles). */
  renamePrefix: string;
  chapterNumbering: "continu" | "parPartie" | "aucune";

  /** LEGACY — ancien historique quotidien GLOBAL, sans identité de projet.
   * Migré une seule fois vers `projectMeta[projet actif].journalStats` dès
   * qu'un projet actif valide existe (main.ts migrateLegacyJournalStats),
   * puis vidé : ne plus jamais écrire ici. Seuls currentStreak/
   * updateStatusBar/le Journal lisaient ce champ — ils lisent désormais
   * tous projectMeta[…].journalStats via utils/journal-stats.ts. */
  stats: Record<string, { start: number; latest: number }>;
  /** Absent de DEFAULT_SETTINGS (aucune valeur par défaut définie) mais
   * réglable depuis l'onglet réglages et lu tel quel — voir
   * updateStatusBar/updateConcentrationCounter. */
  tolerance?: unknown;

  /** Typographie en direct (registerLiveTypography/applyLiveTypoClasses). */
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
  liveDoubleEnter: boolean;
  liveJustify: boolean;
  readingMatchLive: boolean;
  readingFontSize: number;
  lineHeight: number;
  textWidth: number;
  indentParagraphs: boolean;

  /** Mode concentration (toggleConcentration/updateConcentrationCounter). */
  concentrationWidth: number;
  dimOpacity: number;
  concentrationUnit: "line" | "paragraph";
  concentrationTypewriter: boolean;
  concentrationCounter: boolean;

  /** Interface épurée (applyLeanInterfaceClasses). */
  uiTransparentPanels: boolean;
  uiTransparentTabBar: boolean;
  uiHideVaultSwitcher: boolean;
  uiDimTabActions: boolean;

  /** Custom writing-surface colors (applyWritingColors) — off by default,
   * scoped to Feuillets project editors and Continu only, never a global
   * theme override. See #RRGGBB-6-hex-digit format enforced by
   * isValidHexColor (main.ts) before either value ever reaches the CSS. */
  writingColorsEnabled: boolean;
  writingBackgroundColor: string;
  writingTextColor: string;
  writingLightBackgroundColor: string;
  writingLightTextColor: string;
  writingDarkBackgroundColor: string;
  writingDarkTextColor: string;

  [key: string]: unknown;
};

/** Configuration d'un preset de compilation actif (résultat de
 * activePresetConfig). Un preset reste une IDENTITÉ nommée (name) appliquée
 * par-dessus un sous-ensemble de la composition — ses cinq champs partagés
 * avec OuvrageCompositionConfig sont donc repris par `Pick`, jamais
 * redéclarés séparément (voir ce type, plus haut). */
declare type PresetConfig = Pick<OuvrageCompositionConfig, "fileName" | "folderTitles" | "chapterTitles" | "sceneTitles" | "separator"> & {
  name: string;
  [key: string]: unknown;
};

/** Segment d'un manuscrit compilé — utilisé par les exports natifs
 * (signets par feuillet, détection des pages Front). */
declare type CompileSegment = {
  path: string | null;
  text: string;
  frontType: string | null;
  titleBlockCount?: number;
};

/** Résultat de compile() : chemin du fichier écrit, texte complet et
 * segments pour les exports natifs. */
declare type CompileResult = {
  outPath: string;
  manuscript: string;
  segments: CompileSegment[];
  compiledFilePaths: readonly string[];
};

/** Contexte d'export partagé par les moteurs natifs (EPUB, DOCX, ODT, PDF). */
declare type ExportContext = {
  markdown: string;
  title: string;
  author: string;
  sourcePath: string;
  segments?: CompileSegment[];
};
