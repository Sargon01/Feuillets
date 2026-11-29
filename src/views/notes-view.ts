import { closeDocumentDatePopoversIn, createDocumentDateEditor } from "../ui/document-date-editor.js";
import { mountRewriteHistoryEntries, rewriteHistorySummary } from "../ui/rewrite-history-section.js";
import { isRewriteHistoryPath } from "../services/rewrite-history-store.js";
import type { RewriteHistory } from "../services/rewrite-history.js";
import { shortTitleFor } from "../services/frontmatter.js";
import { MarkdownView, Menu, TFile, TFolder, normalizePath, setIcon, type App, type Editor, type WorkspaceLeaf } from "obsidian";

import { VIEW_NOTES } from "../constants.js";
import { BaseFeuilletsView } from "./base-feuillets-view.js";
import { foldAccents } from "../utils/core.js";
import { latestStateBefore } from "../utils/entity-states.js";
import { isEditing, openFileActivating, openFileAndSelectRange } from "../utils/dom.js";
import {
  loadAnnotations,
  deleteAnnotation,
  resolveAnnotation,
  toManuscriptRelativePath,
  type Annotation,
  type AnnotationsStore,
} from "../services/annotations.js";
import { ProjectPropertiesModal, ProjectTagsModal } from "../ui/project-properties-modals.js";
import { FRONT_PAGE_TYPES, getOrderedChildren } from "../services/folder-structure.js";
import { t } from "../i18n/index.js";
import { toValue } from "../utils/scene-fields.js";
import { humanAnnotationTargetLabel } from "../utils/annotation-target-label.js";
import { buildContextIndex, type ContextDocument, type ContextSource } from "../services/context-index.js";
import { matchContext } from "../services/context-matcher.js";
import { extractContextWindow } from "../services/context-window.js";
import { matchContent, type ContentCandidate, type ContentMatch } from "../services/context-content-matcher.js";
import {
  refreshContentCache,
  type ContentCacheEntry,
  type ContentCacheableFile,
  type ContentSourceKind,
} from "../services/context-content-cache.js";
import { workspacePlanningField } from "../services/folder-workspaces.js";
import { addWorkNote, deleteWorkNote, loadWorkNotes } from "../services/work-notes.js";

/** Délai de latence avant de recalculer la section « Contexte » après un
 * déplacement du curseur ou une frappe dans l'éditeur suivi — voir
 * scheduleContextWindowRefresh(). */
const CONTEXT_WINDOW_DEBOUNCE_MS = 300;


type NotesPropertyType = "text" | "list" | "number" | "checkbox" | "date" | "datetime";
type EntityKind = "personnage" | "lieu" | "evenement" | "codex";
type NotesSectionKey = "synopsis" | "summary" | "notes";
type NotesFrontmatter = Record<string, unknown> & {
  aliases?: string | string[];
  birth?: unknown;
  date?: unknown;
  death?: unknown;
  synopsis?: unknown;
  type?: unknown;
};
type StoryDate = { sort: number; display: string; y: number; mo: number; d: number };
type Footnote = { label: string; text: string };
export interface CursorParagraph {
  text: string;
  startLine: number;
  endLine: number;
  startOffset: number;
  endOffset: number;
  identity: string;
}

/** Page actuellement affichée dans le panneau Feuillet — état PUREMENT en
 * mémoire, jamais persisté dans settings (voir `notesPage`) : "home" est la
 * vue principale du Feuillet, les trois autres sont des pages secondaires
 * qui remplacent tout le reste du panneau (comme l'ancien
 * `workingNotesOpen`, désormais généralisé à Propriétés et Notes de bas de
 * page). "annotations" (chantier annotations, lot 4) suit exactement le
 * même patron : ligne d'accès compacte dans la vue principale, page
 * secondaire dédiée, retour à "home" au changement de fichier actif. */
type NotesPage = "history" | "home" | "properties" | "footnotes" | "notes-and-annotations";
/** Trois portées — Feuillet (défaut), Dossier ou Projet. */
type AnnotationScope = "sheet" | "folder" | "project";
type BaseNotesViewPlugin = ConstructorParameters<typeof BaseFeuilletsView>[1];
type NotesSettings = FeuilletsSettings & {
  collapsed: Record<string, boolean>;
  notesSectionOrder: string[];
  notesShowEntities: boolean;
  notesShowFootnotes: boolean;
  notesShowNotes: boolean;
  notesShowResume: boolean;
  notesShowSynopsis: boolean;
  notesPinned: Record<string, string[]>;
};
type NotesViewPlugin = Omit<BaseNotesViewPlugin, "parseStoryDate" | "settings"> & {
  settings: NotesSettings;
  getFeuilletWritingFile?(): TFile | null;
  parseStoryDate(raw: unknown, file?: TFile | null): StoryDate | null;
  openAnnotationEditor(id: string, onChange?: () => void): Promise<void>;
  refreshAnnotationHighlights(): Promise<void>;
  createAnnotationFromSelection(): Promise<void>;
  openWorkNoteEditor(file: TFile, id: string | null, text: string, onChange: () => void, legacy?: boolean, anchor?: HTMLElement): Promise<void>;
  _preloadAnnotationsCacheFor(file: TFile): Promise<void>;
  _invalidateAnnotationsCache(): void;
  annotationAtCursorFromCache(editor: unknown, file: TFile): unknown;
  annotationAtEditorCursor(editor: unknown, file: TFile): Promise<unknown>;
};

function binderOrderedAnnotationPaths(app: App, settings: FeuilletsSettings, root: TFolder | null, paths: Iterable<string>): string[] {
  const wanted = new Set(paths);
  if (!root) return [...wanted];
  const ordered: string[] = [];
  const visit = (folder: TFolder): void => {
    let children: Array<TFile | TFolder>;
    try { children = getOrderedChildren(app, settings, folder); }
    catch { children = folder.children.filter((child): child is TFile | TFolder => child instanceof TFile || child instanceof TFolder); }
    for (const child of children) {
      if (child instanceof TFolder) visit(child);
      else if (child instanceof TFile) {
        const relative = child.path.slice(root.path.length + 1);
        if (wanted.delete(relative)) ordered.push(relative);
      }
    }
  };
  visit(root);
  // Fichiers supprimés restent visibles, après le Binder, dans un ordre stable.
  for (const path of paths) if (wanted.delete(path)) ordered.push(path);
  return ordered;
}

const SECTION_ICONS: Partial<Record<NotesSectionKey, string>> = {
  synopsis: "align-left",
  summary: "file-text",
  notes: "sticky-note",
};

function getNotesSectionIcon(key: NotesSectionKey): string {
  return SECTION_ICONS[key] || "info";
}

/** Icônes par type de propriété, même esprit que le panneau natif
 * Propriétés d'Obsidian — repris de l'ancien onglet Propriétés
 * (properties-view.js), fusionné ici (voir renderFilePropertiesSection). */
const TYPE_ICONS: Record<NotesPropertyType, string> = {
  text: "text",
  list: "list",
  number: "hash",
  checkbox: "check-square",
  date: "calendar",
  datetime: "calendar-clock",
};

/* Priorités des sources de contexte réellement produites par
 * contextSourcesFor() — utilisées uniquement pour dédupliquer un chemin de
 * source apparu deux fois (voir contextSourcesFor). Valeurs alignées sur
 * les priorités par défaut de context-index.ts (feuillet < chapitre <
 * recherche du projet), dupliquées ici à dessein : ce fichier ne doit pas
 * modifier context-index.ts pour ce correctif. */
const CONTEXT_SOURCE_PRIORITY: Record<"feuillet" | "chapter" | "project-research", number> = {
  "feuillet": 0,
  "chapter": 10,
  "project-research": 20,
};

function inferPropertyType(value: unknown): NotesPropertyType {
  if (typeof value === "boolean") return "checkbox";
  if (Array.isArray(value)) return "list";
  if (typeof value === "number") return "number";
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return "datetime";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "date";
  }
  return "text";
}

/** Retire, en tête d'un extrait « Documents associés » (Lot 5), la
 * répétition du TITRE de la fiche quand il correspond au premier titre
 * Markdown du document — Lot 6, RENDU UNIQUEMENT : l'extrait mémorisé par
 * matchContent() (context-content-matcher.ts) n'est jamais réécrit, ce
 * n'est qu'un ajustement d'affichage appliqué à une COPIE.
 *
 * Heuristique délibérément simple et déterministe : cleanMarkdownBody()
 * retire déjà les `#` des titres Markdown en ne laissant que leur texte, et
 * buildExcerpt() ne préfixe l'extrait d'un « … » QUE si la correspondance
 * n'est pas au tout début du document nettoyé — donc un extrait SANS « … »
 * en tête dont le texte commence par le titre (insensible à la casse) est,
 * par construction, un extrait qui reprend le premier titre Markdown du
 * document. Un extrait commençant par « … » n'est jamais touché : la
 * correspondance n'est alors pas au début du document, le titre n'y est
 * donc pas répété par construction. */
export function stripLeadingTitleFromExcerpt(excerpt: string, title: string): string {
  if (!excerpt || !title) return excerpt;
  if (excerpt.startsWith("…")) return excerpt;

  const normTitle = title.trim().toLowerCase();
  if (!normTitle) return excerpt;

  const trimmedExcerpt = excerpt.trimStart();
  if (!trimmedExcerpt.toLowerCase().startsWith(normTitle)) return excerpt;

  const rest = trimmedExcerpt
    .slice(title.trim().length)
    .replace(/^[\s:.\-–—]+/, "");
  return rest || excerpt;
}

/** Détection des notes de bas de page (`[^label]: texte`) définies dans le
 * corps d'un feuillet — extraite en helper pour être partagée entre le
 * compteur de la ligne d'accès de la vue principale et le rendu complet de
 * la page secondaire, sans dupliquer l'algorithme. Détection INCHANGÉE
 * (même expression régulière qu'avant ce chantier) : seul le contenu vit
 * dans le corps du texte, jamais dans le frontmatter. */
function extractFootnotes(body: string): Footnote[] {
  const footnotes: Footnote[] = [];
  const re = /^\[\^([^\]]+)\]:[ \t]*(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    footnotes.push({ label: m[1], text: m[2].trim() });
  }
  return footnotes;
}

export class NotesView extends BaseFeuilletsView {
  declare plugin: NotesViewPlugin;
  declare targetContainer?: HTMLElement;
  viewedFile: TFile | null;
  currentPath: string | null;
  /** Page secondaire actuellement affichée à la place de la vue principale
   * du Feuillet — purement en mémoire, jamais persisté (voir onOpen :
   * réinitialisé à "home" à chaque changement de fichier actif) et
   * indépendant de `viewedFile` : ouvrir une page secondaire depuis une
   * note de dossier laisse `viewedFile` inchangé, pour que le Retour de
   * CE panneau revienne à la note de dossier, et le Retour de la note de
   * dossier ramène ensuite au feuillet. */
  notesPage: NotesPage;
  private annotationScope: AnnotationScope = "sheet";

  /* ===== Fenêtre de contexte autour du curseur (section « Contexte ») =====
     Élément DOM actuellement écouté (keyup/mouseup) pour détecter un
     déplacement du curseur ou une frappe dans l'éditeur Markdown du
     feuillet affiché — et sa fonction de nettoyage, exactement le même
     schéma que PreviewView.bindSourcePane/syncScrollerCleanup (rebranchement
     idempotent, écouteurs posés/retirés à la main car la cible change au
     fil des feuillets, ce que `registerDomEvent` seul ne permettrait pas de
     réévaluer). */
  private cursorTrackedEl: HTMLElement | null = null;
  private cursorTrackedCleanup: (() => void) | null = null;
  private contextWindowTimer: number | null = null;
  /** Dernière fenêtre de contexte (ou corps complet de repli) effectivement
   * envoyée à matchContext() — permet de ne PAS redéclencher un rendu quand
   * le curseur bouge sans changer de paragraphe (règle 5 du chantier). */
  private lastCursorContextText: string | null = null;
  /** Tracked paragraph identity (position and content) for cursor-based Related documents. */
  private lastCursorParagraphIdentity: string | null = null;
  private closed = false;

  /** Cache Lot 5 (recherche dans le contenu des documents associés) — voir
   * context-content-cache.ts. Volontairement SÉPARÉ de `_searchCache`
   * (base-feuillets-view.ts) qui appartient à la Recherche générale du
   * projet : jamais partagé, jamais alimenté par elle. Une instance par vue,
   * comme `_searchCache`. */
  private _contentCache: Map<string, ContentCacheEntry> = new Map();

  /** Sections « afficher davantage » actuellement dépliées au-delà de la
   * limite par défaut (5) — Lot 6. Clé = `${chemin du feuillet}:${section}`,
   * état PUREMENT en mémoire (jamais persisté, jamais lu par render()) :
   * cliquer « Afficher davantage » ne relance ni recherche ni rendu complet,
   * seule la visibilité DOM des lignes déjà construites cette passe change
   * (voir renderLimitedSection). Perdu à la fermeture de la vue, ce qui est
   * acceptable — rien dans la mission n'exige de le faire survivre à un
   * redémarrage. */
  private expandedSections: Set<string> = new Set();

  constructor(leaf: WorkspaceLeaf, plugin: BaseNotesViewPlugin) {
    super(leaf, plugin);
    this.viewedFile = null; // note de dossier consultée
    this.currentPath = null;
    this.notesPage = "home";
  }

  getViewType(): string {
    return VIEW_NOTES;
  }
  getDisplayText(): string {
    return t("notes.displayText");
  }
  getIcon(): string {
    return "sticky-note";
  }

  private writingFile?: TFile | null;
  private writingRoot?: TFolder | null;
  private historyPage?: { file: TFile; history: RewriteHistory };
  private historyMount?: {
    file: TFile;
    history: RewriteHistory;
    host: HTMLElement;
    contextual?: boolean;
    update: (entries: Awaited<ReturnType<RewriteHistory["list"]>>) => void;
  };

  private resolveWritingFile(): TFile | null {
    if (this.plugin.getFeuilletWritingFile) return this.plugin.getFeuilletWritingFile();
    const continu = this.plugin.getCentralContinuView?.();
    const file = continu ? continu.getReferenceFile() : this.app.workspace.getActiveFile();
    return file && !isRewriteHistoryPath(file.path) ? file : null;
  }

  async refreshSheetContext(): Promise<void> {
    if (this.writingFile !== this.resolveWritingFile() || this.writingRoot !== this.plugin.getProjectFolder()) await this.render(true);
  }

  async refreshRewriteHistory(): Promise<void> {
    const mount = this.historyMount;
    if (!mount?.host.isConnected) return;
    const entries = await mount.history.list(mount.file);
    if (this.historyMount !== mount || !mount.host.isConnected) return;
    if (this.app.vault.getAbstractFileByPath(mount.file.path) !== mount.file) {
      await this.render(true);
      return;
    }
    const scroll = mount.host.closest(".feuillets-notes-container");
    const top = scroll?.scrollTop;
    mount.update(entries);
    if (scroll && top !== undefined) scroll.scrollTop = top;
  }

  async onOpen(): Promise<void> {
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => { void this.refreshSheetContext(); }));
    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      if (!isRewriteHistoryPath(file?.path ?? "")) void this.refreshSheetContext();
    }));
    this.registerEvent(
      this.app.vault.on("modify", (file: TFile) => {
        const targetPath = this.viewedFile ? this.viewedFile.path : this.currentPath;
        if (file.path === targetPath) void this.render();
      })
    );
    this.registerEvent(
      this.app.metadataCache.on("changed", (file: TFile) => {
        const targetPath = this.viewedFile ? this.viewedFile.path : this.currentPath;
        if (file.path === targetPath) void this.render();
      })
    );
    await this.render(true);
  }

  /** Nettoyage à la fermeture — registerEvent()/registerDomEvent() se
   * chargent déjà de tout ce qui passe par eux (voir onOpen), mais le
   * suivi de curseur est rebranché à la main (cible dynamique, voir
   * bindCursorTracking) et doit donc être détaché à la main aussi, comme
   * PreviewView le fait pour syncScrollerCleanup. Un timer de debounce en
   * vol ne doit jamais déclencher un rendu après fermeture de la vue. */
  async onClose(): Promise<void> {
    this.closed = true;
    this.cursorTrackedCleanup?.();
    this.cursorTrackedCleanup = null;
    this.cursorTrackedEl = null;
    if (this.contextWindowTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.contextWindowTimer);
      this.contextWindowTimer = null;
    }
  }

  async render(force = false): Promise<void> {
    const S = this.plugin.settings;
    const container = this.targetContainer || this.contentEl;
    const activeFile = this.resolveWritingFile();
    const root = this.plugin.getProjectFolder();
    const changed = this.writingRoot !== root || this.writingFile !== activeFile;
    if (changed && this.writingFile !== undefined) {
      this.viewedFile = null;
      this.notesPage = "home";
      this.historyPage = undefined;
    }
    this.writingFile = activeFile;
    this.writingRoot = root;
    let file = this.viewedFile || activeFile;
    if (this.viewedFile && this.app.vault.getAbstractFileByPath(this.viewedFile.path) !== this.viewedFile) {
      this.viewedFile = null;
      file = activeFile;
    }
    if (!changed && this.notesPage === "history" && this.historyMount?.contextual && this.historyMount.host.isConnected &&
        this.historyMount.file === file && this.app.vault.getAbstractFileByPath(file.path) === file) {
      await this.refreshRewriteHistory();
      return;
    }
    if (!changed && !force && (
      isEditing(container)
      || container.contains?.(container.ownerDocument?.activeElement)
      || container.querySelector?.(".feuillets-document-date-field.is-popover-open")
    )) return;
    const scroll = !changed && !force ? container.querySelector?.(".feuillets-notes-container")?.scrollTop : undefined;
    closeDocumentDatePopoversIn(container);
    container.empty();
    this.historyMount = undefined;
    const wrapper = container.createDiv({ cls: "feuillets-notes-container" });

    if (!file || !root || !file.path.startsWith(root.path + "/")) {
      wrapper
        .createDiv({ cls: "feuillets-empty" })
        .setText(t("notes.openSheetFirst"));
      this.currentPath = null;
      return;
    }
    this.currentPath = file.path;
    const fm: NotesFrontmatter = this.fm(file);

    // Pages secondaires : chacune remplace tout le reste du panneau (rien
    // d'autre du Feuillet — Propriétés, Contexte, Synopsis/Résumé,
    // Notes de bas de page — ne doit apparaître pendant qu'une page
    // secondaire est ouverte). `viewedFile` reste intact en dessous : le
    // Retour d'ICI ne fait que fermer cette page, jamais quitter la note de
    // dossier consultée.
    const history = this.plugin.rewriteHistory?.rootFor(file) === root ? this.plugin.rewriteHistory?.forRoot(root) : undefined;
    if (this.notesPage === "history") {
      if (history && this.historyPage?.history === history && this.historyPage.file === file) {
        this.renderHistoryPanel(wrapper, file, history);
        await this.refreshRewriteHistory();
        return;
      }
      this.notesPage = "home";
      this.historyPage = undefined;
    }
    if (this.notesPage === "properties") {
      this.renderPropertiesPanel(wrapper, file);
      return;
    }
    if (this.notesPage === "notes-and-annotations") {
      await this.renderNotesAndAnnotationsPanel(wrapper, file, fm);
      return;
    }
    if (this.notesPage === "footnotes" && S.notesShowFootnotes) {
      await this.renderFootnotesPanel(wrapper, file);
      return;
    }
    if (this.notesPage === "footnotes") {
      // Réglage désactivé entre-temps (ou page atteinte alors qu'il l'était
      // déjà) : ni la ligne d'accès ni la page ne doivent apparaître, on
      // retombe silencieusement sur la vue principale.
      this.notesPage = "home";
    }

    // Barre de retour si on consulte une note de dossier
    if (this.viewedFile && activeFile && this.viewedFile.path !== activeFile.path) {
      const backBar = wrapper.createDiv({ cls: "feuillets-notes-back-bar" });
      const backBtn = backBar.createEl("button", {
        cls: "feuillets-back-btn",
        text: ` ${t("notes.backToSheet")}`
      });
      const iconSpan = backBtn.createSpan({ cls: "feuillets-back-icon" });
      setIcon(iconSpan, "arrow-left");
      backBtn.prepend(iconSpan);
      backBtn.addEventListener("click", () => {
        this.viewedFile = null;
        void this.render();
      });
    }

    this.renderFolderNoteLinks(wrapper, file);
    this.renderPropertiesRow(wrapper);
    if (history) this.renderHistoryRow(wrapper, file, history);

    /* plugin.parseStoryDate() normalise directement `fm.date`, quel que soit
       son type reçu du cache Obsidian (string, number ou objet Date — voir
       normalizeDateInput, utils/natural-date.ts) : sans cette normalisation
       interne, une scène datée `date: 1826-06-15` (écrite sans guillemets,
       le cas courant) était silencieusement rejetée et tout l'enrichissement
       personnage/lieu ci-dessous (âge, mort, évolution) disparaissait, alors
       même que la fiche restait normalement affichée. */
    const sceneDate: StoryDate | null = this.plugin.parseStoryDate(fm.date, file);
    const jalons: TFile[] = [];
    if (sceneDate) {
      const chronoFolder = this.plugin.getChronoFolder();
      if (chronoFolder instanceof TFolder) {
        const walk = (cf: TFolder): void => {
          for (const c of cf.children) {
            if (c instanceof TFolder) walk(c);
            else if (c instanceof TFile && c.extension === "md") {
              const d = this.plugin.parseStoryDate(this.fm(c).date, c);
              if (d && d.sort === sceneDate.sort) jalons.push(c);
            }
          }
        };
        walk(chronoFolder);
      }
    }

    /* L'affichage suit la préférence ProjectMeta.planningField, avec son
       fallback legacy déjà centralisé par projectPlanningField(). Les
       réglages notesShowSynopsis/notesShowResume restent respectés en plus,
       pour la compatibilité avec un utilisateur qui aurait désactivé la
       section. */
    const planningField = workspacePlanningField(this.app, this.plugin.settings, file.parent);
    const showSynopsis = planningField === "synopsis";
    const showResume = planningField === "summary";

    // Références du passage (renderCitedEntities, libellé UI « Contexte »)
    // rendu APRÈS toute la boucle Synopsis/Résumé/Notes — pour obtenir
    // l'ordre visuel cible : Propriétés → Synopsis/Résumé → Notes de
    // travail → Contexte → Notes de bas de page. `entitiesRendered` garde
    // ce rendu unique quel que soit l'ordre personnalisé de l'utilisateur
    // (S.notesSectionOrder). Aucun moteur de contexte n'est modifié ici,
    // seul l'emplacement de son appel change.
    //
    // Correctif Sources/Bibliographie (Phase 7) : l'ancienne rubrique
    // « Sources » de ce panneau (champ frontmatter `sources` en simple
    // zone de texte, renderCollapsibleTextarea) est retirée — elle prêtait
    // à confusion depuis que `Recherche/Sources` est devenu la bibliothèque
    // structurée canonique (services/bibliography-generator.ts). Le champ
    // `sources` legacy n'est ni supprimé ni migré : il reste lisible tel
    // quel dans les fiches déjà écrites, simplement plus affiché ici.
    let entitiesRendered = false;
    const renderEntitiesOnce = async (): Promise<void> => {
      if (entitiesRendered || !S.notesShowEntities) return;
      entitiesRendered = true;
      await this.renderCitedEntities(wrapper, file, sceneDate, jalons);
    };

    const order = S.notesSectionOrder || ["Synopsis", "Résumé", "Notes"];
    for (const sectionName of order) {
      if (sectionName === "Synopsis" && S.notesShowSynopsis && showSynopsis) {
        this.renderCollapsibleTextarea(wrapper, t("notes.section.synopsis"), "synopsis", file, fm, t("notes.section.synopsisPlaceholder"), 3);
      } else if (sectionName === "Résumé" && S.notesShowResume && showResume) {
        this.renderCollapsibleTextarea(wrapper, t("notes.section.summary"), "summary", file, fm, t("notes.section.summaryPlaceholder"), 5);
      }
    }
    // Annotations (chantier annotations, lot 4) : après Notes de travail,
    // avant Contexte — même emplacement quel que soit l'ordre personnalisé
    // de Synopsis/Résumé/Notes ci-dessus (S.notesSectionOrder), puisque
    // Contexte lui-même n'en fait jamais partie.
    this.renderNotesAndAnnotationsRow(wrapper);

    // Contexte rendu une fois la boucle Synopsis/Résumé/Notes terminée,
    // avant Notes de bas de page.
    await renderEntitiesOnce();

    if (S.notesShowFootnotes) {
      await this.renderFootnotesRow(wrapper, file);
    }
    if (scroll !== undefined) wrapper.scrollTop = scroll;
  }

  entityKind(ent: TFile): EntityKind | null {
    const tags = this.plugin.tagsOf(ent).map((tag: string) => foldAccents(tag));
    if (tags.includes("personnage")) return "personnage";
    if (tags.includes("lieu")) return "lieu";
    if (tags.includes("evenement")) return "evenement";
    if (tags.includes("codex")) return "codex";
    return null;
  }

  /** Dossier Chapitre réel du Binder contenant `file` — même définition que
   * PreviewView.chapterFolderOf (dupliquée ici à dessein : ce chantier ne
   * doit pas toucher l'Aperçu). Ne transforme jamais un dossier Partie en
   * chapitre par défaut : son absence est une information de hiérarchie,
   * pas une erreur. */
  private chapterFolderOf(file: TFile): TFolder | null {
    const root = this.plugin.getProjectFolder();
    if (!root) return null;

    const ancestors: TFolder[] = [];
    let folder: TFolder | null = file.parent;
    while (folder && folder.path !== root.path) {
      ancestors.push(folder);
      folder = folder.parent;
    }
    if (!ancestors.length) return null;

    for (const candidate of ancestors) {
      if (this.plugin.roleOfFolder(candidate) === "chapitre") return candidate;
    }
    return null;
  }

  /** Sources de contexte autorisées pour `file` — TOUJOURS cumulatives,
   * jamais l'une à la place de l'autre : dossier de recherche associé au
   * feuillet lui-même (priorité "feuillet" = 0), dossier associé à son
   * chapitre s'il existe (priorité "chapter" = 10), PUIS la recherche
   * générale du projet, sous-dossiers compris, TOUJOURS ajoutée si elle
   * existe (priorité "project-research" = 20) — un dossier lié ne retire
   * jamais la Recherche générale de la liste, il s'y ajoute. Aucun retour
   * anticipé : chaque source possible est évaluée indépendamment des
   * autres. Réutilise EXCLUSIVEMENT l'association Binder ↔ Recherche déjà
   * existante (plugin.getLinkedResearchFolder / researchFolderLinks, voir
   * main.ts) — aucun second système.
   *
   * Un même chemin obtenu par deux voies (ex. le dossier lié au feuillet
   * choisi identique à celui du chapitre) est dédupliqué en conservant la
   * priorité la plus forte (la plus précise) — buildContextIndex() fait
   * déjà ce choix par DOCUMENT, cette déduplication porte sur la liste des
   * SOURCES elle-même, avant même de la lui passer. */
  /**
   * Resolves context sources for the active file through its ancestor hierarchy:
   * 1. Research explicitly linked to the current file.
   * 2. Research linked to each parent folder walking upward through the physical
   *    hierarchy until and including plugin.getProjectFolder().
   *
   * Ancestors above the project root are never inspected, and paths are
   * deduplicated while preserving the highest-priority (first) occurrence.
   */
  private contextSourcesFor(file: TFile): ContextSource[] {
    const candidates: Array<{ path: string; kind: keyof typeof CONTEXT_SOURCE_PRIORITY }> = [];

    const linkedToFile = typeof this.plugin.getLinkedResearchFolder === "function"
      ? this.plugin.getLinkedResearchFolder(file)
      : null;
    if (linkedToFile) {
      candidates.push({ path: linkedToFile.path, kind: "feuillet" });
    }

    const projectRoot = typeof this.plugin.getProjectFolder === "function"
      ? this.plugin.getProjectFolder()
      : null;

    if (projectRoot) {
      const configuredLinks = this.plugin?.settings?.projectMeta?.[projectRoot.path]?.researchFolderLinks;
      const isAssociationBased =
        configuredLinks != null &&
        typeof configuredLinks === "object" &&
        Object.keys(configuredLinks).length > 0;

      let currentFolder: TFolder | null = file.parent ?? null;
      if (!currentFolder && file.path.includes("/")) {
        const parentPath = file.path.slice(0, file.path.lastIndexOf("/"));
        const fromVault = this.app?.vault?.getAbstractFileByPath?.(parentPath);
        if (fromVault instanceof TFolder) {
          currentFolder = fromVault;
        }
      }

      while (currentFolder) {
        let linkedToFolder = typeof this.plugin.getLinkedResearchFolder === "function"
          ? this.plugin.getLinkedResearchFolder(currentFolder)
          : null;

        // Fall back to historical research root only in legacy projects without configured associations.
        if (!linkedToFolder && currentFolder.path === projectRoot.path && !isAssociationBased) {
          const researchRoot = typeof this.plugin.getResearchRoot === "function"
            ? this.plugin.getResearchRoot()
            : null;
          if (
            researchRoot &&
            (researchRoot.name === "_Recherche" ||
              researchRoot.name === "_Research" ||
              researchRoot.name === "Recherche" ||
              researchRoot.name === "Research")
          ) {
            linkedToFolder = researchRoot;
          }
        }

        if (linkedToFolder) {
          candidates.push({
            path: linkedToFolder.path,
            kind: currentFolder.path === projectRoot.path ? "project-research" : "chapter",
          });
        }
        if (currentFolder.path === projectRoot.path) {
          break;
        }
        let nextParent: TFolder | null = currentFolder.parent ?? null;
        if (!nextParent && currentFolder.path.includes("/")) {
          const parentPath = currentFolder.path.slice(0, currentFolder.path.lastIndexOf("/"));
          const fromVault = this.app?.vault?.getAbstractFileByPath?.(parentPath);
          if (fromVault instanceof TFolder) {
            nextParent = fromVault;
          }
        }
        currentFolder = nextParent;
      }
    }

    const byPath = new Map<string, { path: string; kind: keyof typeof CONTEXT_SOURCE_PRIORITY }>();
    for (const candidate of candidates) {
      const existing = byPath.get(candidate.path);
      if (!existing || CONTEXT_SOURCE_PRIORITY[candidate.kind] < CONTEXT_SOURCE_PRIORITY[existing.kind]) {
        byPath.set(candidate.path, candidate);
      }
    }
    return Array.from(byPath.values());
  }

  /** Sources autorisées pour le Lot 5 (recherche dans le CONTENU des
   * documents associés) — strict sous-ensemble de contextSourcesFor() :
   * feuillet et chapitre UNIQUEMENT, jamais "project-research". Le moteur
   * fiable (Lot 3/4) ajoute toujours la recherche générale du projet à ses
   * sources ; le Lot 5 ne doit jamais l'hériter telle quelle, sous peine de
   * transformer la section « Documents associés » en recherche plein texte
   * du projet entier — exactement ce que ce chantier interdit. Ordre
   * conservé (feuillet avant chapitre s'il y en a deux) : c'est cet ordre
   * qui fixe la priorité de source et la stabilité du tri dans
   * matchContent(). */
  private contentSourcesFor(file: TFile): ContextSource[] {
    return this.contextSourcesFor(file).filter(
      (s): s is ContextSource & { kind: ContentSourceKind } => s.kind === "feuillet" || s.kind === "chapter"
    );
  }

  /** Documents candidats du Lot 5 pour `sources` (déjà filtrées à
   * feuillet/chapitre par contentSourcesFor) — corps Markdown nettoyé et mis
   * en cache via context-content-cache.ts (relecture disque uniquement pour
   * un fichier nouveau ou dont la mtime a changé). Jamais le corps
   * Markdown brut, jamais ContextDocument (voir context-index.ts,
   * inchangé) : un type et un cache entièrement séparés du moteur fiable. */
  private async collectContentCandidates(sources: ContextSource[]): Promise<ContentCandidate[]> {
    const byPath = new Map<string, TFile>();
    /* Un même fichier peut être atteint par PLUSIEURS sources imbriquées
       (le dossier lié au feuillet est lui-même sous le dossier lié au
       chapitre, ou l'inverse) : ne garder que la source la plus précise
       (priorité la plus basse), départagée par l'ordre des sources —
       exactement la règle déjà appliquée par buildContextIndex() côté
       moteur fiable (context-index.ts, inchangé), reproduite ici pour le
       Lot 5 puisqu'aucun des deux modules Lot 5 n'a la liste des sources
       sous la main pour le faire à sa place. */
    const bestSourceByPath = new Map<
      string,
      { sourceKind: ContentSourceKind; sourcePriority: number; sourceIndex: number }
    >();

    const walk = (
      folder: TFolder,
      sourceKind: ContentSourceKind,
      sourcePriority: number,
      sourceIndex: number
    ): void => {
      for (const child of folder.children) {
        if (child instanceof TFolder) {
          walk(child, sourceKind, sourcePriority, sourceIndex);
        } else if (child instanceof TFile && child.extension === "md") {
          byPath.set(child.path, child);
          const existing = bestSourceByPath.get(child.path);
          if (
            !existing ||
            sourcePriority < existing.sourcePriority ||
            (sourcePriority === existing.sourcePriority && sourceIndex < existing.sourceIndex)
          ) {
            bestSourceByPath.set(child.path, { sourceKind, sourcePriority, sourceIndex });
          }
        }
      }
    };

    sources.forEach((source, sourceIndex) => {
      const kind = source.kind as ContentSourceKind;
      const folder = this.app.vault.getAbstractFileByPath(source.path);
      if (folder instanceof TFolder) {
        walk(folder, kind, source.priority ?? CONTEXT_SOURCE_PRIORITY[kind], sourceIndex);
      }
    });

    const entries: ContentCacheableFile[] = [];
    for (const [path, tf] of byPath) {
      const best = bestSourceByPath.get(path);
      if (!best) continue;
      entries.push({
        path,
        basename: tf.basename,
        title: this.plugin.titleFor(tf),
        sourceKind: best.sourceKind,
        sourcePriority: best.sourcePriority,
        stat: { mtime: tf.stat?.mtime ?? 0 },
      });
    }
    // Ordre stable : priorité de source croissante (feuillet avant
    // chapitre), l'ordre de rencontre départage le reste — repris tel quel
    // par matchContent() pour son propre départage stable.
    entries.sort((a, b) => a.sourcePriority - b.sourcePriority);

    const cached = await refreshContentCache(this._contentCache, entries, async (f) => {
      const tf = byPath.get(f.path);
      if (!(tf instanceof TFile)) return "";
      return this.app.vault.cachedRead(tf);
    });

    return cached.map((e) => ({
      path: e.path,
      title: e.title,
      basename: e.basename,
      cleanedBody: e.cleanedBody,
      sourceKind: e.sourceKind,
      sourcePriority: e.sourcePriority,
    }));
  }

  /** Chemins épinglés pour `file` (Lot 6) — stockés PAR FEUILLET
   * (S.notesPinned[file.path]), jamais globalement : un épinglage posé
   * depuis un feuillet ne doit jamais apparaître sur un autre. Nettoie au
   * passage les chemins devenus invalides (fiche supprimée ou déplacée —
   * un déplacement change le chemin, donc l'ancien devient introuvable au
   * même titre qu'une suppression) : `vault.getAbstractFileByPath` sert de
   * seule source de vérité, aucun second système de suivi. La persistance
   * de ce nettoyage est fire-and-forget (comme togglePinned) — un prochain
   * appel relit de toute façon `S.notesPinned` en premier lieu, jamais un
   * état mémorisé ici. Renvoie les chemins dans leur ORDRE DE STOCKAGE
   * (ordre d'épinglage), jamais retrié. */
  private pinnedPathsFor(file: TFile): string[] {
    const S = this.plugin.settings;
    const stored = S.notesPinned[file.path] || [];
    const valid = stored.filter((p) => this.app.vault.getAbstractFileByPath(p) instanceof TFile);
    if (valid.length !== stored.length) {
      if (valid.length === 0) delete S.notesPinned[file.path];
      else S.notesPinned[file.path] = valid;
      void this.plugin.saveSettings();
    }
    return valid;
  }

  private isPinned(file: TFile, path: string): boolean {
    return (this.plugin.settings.notesPinned[file.path] || []).includes(path);
  }

  /** Épingle/désépingle `path` pour `file` — TOUJOURS un rendu complet
   * (contrairement à « Afficher davantage », voir renderLimitedSection) :
   * épingler ou désépingler change la déduplication entre les trois
   * sections, pas seulement le nombre de lignes visibles. */
  private async togglePinned(file: TFile, path: string): Promise<void> {
    const S = this.plugin.settings;
    const list = S.notesPinned[file.path] ? [...S.notesPinned[file.path]] : [];
    const idx = list.indexOf(path);
    if (idx === -1) list.push(path);
    else list.splice(idx, 1);

    if (list.length === 0) delete S.notesPinned[file.path];
    else S.notesPinned[file.path] = list;

    await this.plugin.saveSettings();
    void this.render(true);
  }

  /** Bouton discret d'épinglage/désépinglage — icône seule (pin/pin-off,
   * même mécanique que les autres icônes du panneau, voir iconBtn), posé à
   * côté du bouton aperçu de chaque ligne de résultat des trois sections du
   * bloc Contexte. */
  private renderPinButton(head: HTMLElement, file: TFile, path: string): void {
    const pinned = this.isPinned(file, path);
    const btn = this.iconBtn(
      head,
      pinned ? "pin-off" : "pin",
      t(pinned ? "notes.context.unpinTooltip" : "notes.context.pinTooltip"),
      () => { void this.togglePinned(file, path); }
    );
    btn.addClass("feuillets-pin-btn");
    if (pinned) btn.addClass("is-active");
  }

  /**
   * Checks whether a candidate file path belongs to one of the given context sources:
   * exact folder path match or candidate path starts with sourceFolderPath + "/".
   * Never performs a bare prefix comparison without a trailing slash.
   */
  private isCandidateInSources(candidatePath: string, sources: ContextSource[]): boolean {
    const cleanCandidate = normalizePath(candidatePath);
    for (const source of sources) {
      const cleanSource = normalizePath(source.path);
      if (!cleanSource) continue;
      if (cleanCandidate === cleanSource || cleanCandidate.startsWith(`${cleanSource}/`)) {
        return true;
      }
    }
    return false;
  }

  /** Provenance affichable d'un chemin (Lot 6) — « Feuillet »/« Chapitre »/
   * « Projet », déterminée en cherchant, parmi les sources déjà résolues
   * par contextSourcesFor() (jamais un second système), celle qui contient
   * `path` avec la priorité la plus précise (même règle que buildContextIndex
   * côté moteur fiable). `null` si `path` n'appartient à aucune source
   * connue (ex. fiche épinglée puis son dossier délié depuis) — la ligne
   * concernée n'affiche alors simplement aucune pastille de provenance,
   * jamais un chemin technique brut. */
  private provenanceLabelFor(sources: ContextSource[], path: string): string | null {
    let best: { kind: string; priority: number } | null = null;
    for (const s of sources) {
      if (path === s.path || path.startsWith(s.path + "/")) {
        const priority = s.priority ?? CONTEXT_SOURCE_PRIORITY[s.kind as keyof typeof CONTEXT_SOURCE_PRIORITY] ?? 100;
        if (!best || priority < best.priority) best = { kind: s.kind, priority };
      }
    }
    if (!best) return null;
    if (best.kind === "feuillet") return t("notes.context.provenanceFeuillet");
    if (best.kind === "chapter") return t("notes.context.provenanceChapitre");
    if (best.kind === "project-research") return t("notes.context.provenanceProjet");
    return null;
  }

  /** Évalue si une entité présente une alerte chronologique (personnage mort,
   * pas encore né, anachronisme ou incohérence de date face au feuillet) —
   * renvoie { isAlert: true, alertText: string } ou null si compatible/neutre. */
  private getChronologicalAlert(
    ent: TFile,
    sceneDate: StoryDate | null
  ): { isAlert: boolean; alertText?: string } | null {
    if (!sceneDate) return null;
    const efm: NotesFrontmatter = this.fm(ent);
    const kind = this.entityKind(ent);

    // 1. Mort d'un personnage
    if (kind === "personnage") {
      const death = this.plugin.parseStoryDate(efm.death);
      if (death && sceneDate.sort > death.sort) {
        const diff = sceneDate.y - death.y;
        const text = diff > 0
          ? t("notes.context.deadSince", { count: String(diff), s: diff > 1 ? "s" : "", year: String(death.y) })
          : t("notes.context.deadIn", { year: String(death.y) });
        return { isAlert: true, alertText: text };
      }

      // 2. Personnage pas encore né
      const birth = this.plugin.parseStoryDate(efm.birth);
      if (birth && sceneDate.sort < birth.sort) {
        const text = t("notes.context.notBornYet", { year: String(birth.y) });
        return { isAlert: true, alertText: text };
      }
    }

    // 3. Anachronismes (champ anachronisme explicite ou date de création / validFrom postérieure à la scène)
    if (efm.anachronisme) {
      const text = typeof efm.anachronisme === "string" && efm.anachronisme.trim()
        ? efm.anachronisme.trim()
        : t("notes.context.anachronismDefault");
      return { isAlert: true, alertText: text };
    }

    const creationRaw = efm.validFrom ?? efm.valid_from ?? efm.date_creation ?? efm.date_anachronisme;
    if (creationRaw) {
      const creationDate = this.plugin.parseStoryDate(creationRaw);
      if (creationDate && sceneDate.sort < creationDate.sort) {
        const text = t("notes.context.anachronismAfterDate");
        return { isAlert: true, alertText: text };
      }
    }

    return null;
  }

  /** Ligne d'une fiche « entité » (personnage/lieu/événement/codex/jalon ou
   * simple fiche épinglée sans tag reconnu) — factorisée pour être partagée
   * TELLE QUELLE entre « Épinglées » et « Références du passage » (Lot 6). */
  private renderEntityRow(
    box: HTMLElement,
    ent: TFile,
    sceneDate: StoryDate | null,
    file: TFile,
    provenanceLabel: string | null,
    historyState: { text: string; year: number } | null
  ): HTMLElement {
    const efm: NotesFrontmatter = this.fm(ent);
    const kind = this.entityKind(ent);
    const alert = this.getChronologicalAlert(ent, sceneDate);

    const row = box.createDiv({ cls: "feuillets-entity-row" + (alert?.isAlert ? " is-alert" : "") });
    if (provenanceLabel) {
      row.setAttr("data-provenance", provenanceLabel);
      row.setAttr("title", provenanceLabel);
    }

    const main = row.createDiv({ cls: "feuillets-entity-main" });
    const head = main.createDiv({ cls: "feuillets-entity-head" });

    if (alert?.isAlert) {
      const alertIcon = head.createSpan({ cls: "feuillets-entity-alert-icon" });
      setIcon(alertIcon, "alert-triangle");
      alertIcon.setAttr("title", t("notes.context.alertTooltip"));
    }

    const nameEl = head.createSpan({ cls: "feuillets-entity-name" });
    nameEl.setText(this.plugin.titleFor(ent));
    nameEl.addEventListener("click", () => {
      void openFileActivating(this.app, this.app.workspace.getLeaf(false), ent);
    });

    if (kind === "personnage" && sceneDate) {
      const death = this.plugin.parseStoryDate(efm.death);
      const birth = this.plugin.parseStoryDate(efm.birth);
      if (death && sceneDate.sort > death.sort) {
        const diff = sceneDate.y - death.y;
        const text = diff > 0
          ? t("notes.context.deadSince", { count: String(diff), s: diff > 1 ? "s" : "", year: String(death.y) })
          : t("notes.context.deadIn", { year: String(death.y) });
        head
          .createSpan({ cls: "feuillets-entity-age" + (alert?.isAlert ? " is-alert" : "") })
          .setText(text);
      } else if (birth) {
        const age = sceneDate.y - birth.y;
        if (age >= 0) {
          head
            .createSpan({ cls: "feuillets-entity-age" })
            .setText(t("notes.context.approxAge", { age: String(age) }));
        }
      }
    }

    const info = main.createDiv({ cls: "feuillets-entity-info" + (alert?.isAlert ? " is-alert" : "") });
    let shown = false;
    if (alert?.isAlert && alert.alertText && !(kind === "personnage" && efm.death)) {
      info.setText(alert.alertText);
      shown = true;
    }
    if (!shown && sceneDate && kind !== "codex" && historyState) {
      info.setText(historyState.text);
      info.setAttr("title", t("notes.context.stateAsOf", { year: String(historyState.year) }));
      if (historyState.year !== sceneDate.y) {
        info
          .createSpan({ cls: "feuillets-entity-since" })
          .setText(t("notes.context.since", { year: String(historyState.year) }));
      }
      shown = true;
    }
    if (!shown && efm.synopsis) {
      info.setText(toValue(efm.synopsis).trim());
    } else if (!shown && !efm.synopsis) {
      info.remove();
    }

    const actions = row.createDiv({ cls: "feuillets-entity-actions" });
    /* Bouton aperçu (popover natif au clic) puis bouton épingle dans la colonne d'actions à droite */
    this.addPreviewBtn(actions, ent);
    this.renderPinButton(actions, file, ent.path);

    return row;
  }

  /** Ligne d'un document associé (Lot 5) — titre + extrait. */
  private renderContentMatchRow(
    box: HTMLElement,
    match: ContentMatch,
    file: TFile,
    provenanceLabel: string | null
  ): HTMLElement {
    const row = box.createDiv({ cls: "feuillets-entity-row" });
    if (provenanceLabel) {
      row.setAttr("data-provenance", provenanceLabel);
      row.setAttr("title", provenanceLabel);
    }

    const main = row.createDiv({ cls: "feuillets-entity-main" });

    const head = main.createDiv({ cls: "feuillets-entity-head" });
    const nameEl = head.createSpan({ cls: "feuillets-entity-name feuillets-related-doc-name" });
    nameEl.setText(match.title);
    nameEl.addEventListener("click", () => {
      const found = this.app.vault.getAbstractFileByPath(match.path);
      if (found instanceof TFile) {
        void openFileActivating(this.app, this.app.workspace.getLeaf(false), found);
      }
    });

    const info = main.createDiv({ cls: "feuillets-entity-info" });
    info.setText(stripLeadingTitleFromExcerpt(match.excerpt, match.title));

    const actions = row.createDiv({ cls: "feuillets-entity-actions" });
    const found = this.app.vault.getAbstractFileByPath(match.path);
    if (found instanceof TFile) {
      this.addPreviewBtn(actions, found);
    }
    this.renderPinButton(actions, file, match.path);

    return row;
  }

  /** Section repliable générique du bloc Contexte (Lot 6) — factorise ce
   * que les trois sections (Épinglées, Correspondances fiables, Documents
   * associés) partagent : en-tête repliable (renderSectionHead, même
   * mécanique que le reste du panneau), disparition si `items` est vide,
   * et — seulement si `limit` est fini — troncature à `limit` résultats
   * avec un lien « Afficher davantage ». Ce lien ne fait JAMAIS que
   * basculer une classe CSS sur des lignes DÉJÀ construites par
   * `renderItem` : aucun nouveau rendu, aucun nouvel appel aux moteurs de
   * correspondance (règle explicite du chantier). `sectionKey` doit être
   * unique par feuillet ET par section (voir son usage dans
   * renderCitedEntities) pour que l'état déplié ne fuie jamais d'un
   * feuillet ou d'une section à l'autre. */
  private renderLimitedSection<T>(
    container: HTMLElement,
    opts: {
      icon: string;
      title: string;
      subtitle?: string;
      collapseKey: string;
      extraClass?: string;
      items: T[];
      limit: number;
      sectionKey: string;
      renderItem: (box: HTMLElement, item: T) => HTMLElement;
    }
  ): void {
    if (opts.items.length === 0) return;

    const section = container.createDiv({
      cls: `feuillets-notes-section${opts.extraClass ? " " + opts.extraClass : ""}`
    });
    const collapsed = this.renderSectionHead(section, opts.icon, opts.title, "notes", opts.collapseKey);
    if (collapsed) return;

    if (opts.subtitle) {
      const dateEl = section.createDiv({ cls: "feuillets-context-date-line" });
      dateEl.setText(opts.subtitle);
    }

    const box = section.createDiv({ cls: "feuillets-notes-entities-body" });
    box.setAttr("style", "margin-top: 6px;");

    const total = opts.items.length;
    const limit = Number.isFinite(opts.limit) ? opts.limit : total;
    const alreadyExpanded = this.expandedSections.has(opts.sectionKey);

    const rowEls: HTMLElement[] = [];
    opts.items.forEach((item, idx) => {
      const rowEl = opts.renderItem(box, item);
      if (idx >= limit && !alreadyExpanded) rowEl.addClass("feuillets-result-hidden");
      rowEls.push(rowEl);
    });

    if (total > limit) {
      const moreBtn = box.createDiv({ cls: "feuillets-show-more" });
      const updateLabel = (): void => {
        const expanded = this.expandedSections.has(opts.sectionKey);
        moreBtn.setText(
          expanded
            ? t("notes.context.showLess")
            : t("notes.context.showMore", { count: String(total - limit) })
        );
      };
      updateLabel();
      moreBtn.addEventListener("click", () => {
        const expandedNow = this.expandedSections.has(opts.sectionKey);
        if (expandedNow) {
          this.expandedSections.delete(opts.sectionKey);
          rowEls.slice(limit).forEach((el) => el.addClass("feuillets-result-hidden"));
        } else {
          this.expandedSections.add(opts.sectionKey);
          rowEls.slice(limit).forEach((el) => el.removeClass("feuillets-result-hidden"));
        }
        updateLabel();
      });
    }
  }

  /** Alias de frontmatter (`aliases`) d'un fichier, déjà disponibles dans le
   * cache de métadonnées d'Obsidian via this.fm() (BaseFeuilletsView.fm →
   * plugin.fmOf → metadataCache.getFileCache) — aucune lecture disque
   * supplémentaire. Entièrement facultatifs : absence de la clé (ou fiche
   * sans frontmatter) donne simplement une liste vide, jamais une erreur.
   * Accepte aussi bien une chaîne unique qu'une liste YAML, comme le reste
   * du frontmatter Obsidian. */
  private aliasesOf(file: TFile): string[] {
    const raw = this.fm(file)?.aliases;
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : [raw];
    return list.map(String).filter(Boolean);
  }

  /** Documents Markdown des sources autorisées, récursivement — path,
   * basename, titre Feuillets existant (repli sur le basename), tags et
   * alias Obsidian, exactement les champs attendus par buildContextIndex().
   * La déduplication d'un même fichier atteint par plusieurs sources est
   * déléguée à buildContextIndex (priorité la plus précise = la plus
   * basse gagne), pas reproduite ici. */
  private collectContextDocuments(sources: ContextSource[]): ContextDocument[] {
    const documents: ContextDocument[] = [];
    const walk = (folder: TFolder): void => {
      for (const child of folder.children) {
        if (child instanceof TFolder) {
          walk(child);
        } else if (child instanceof TFile && child.extension === "md") {
          documents.push({
            path: child.path,
            basename: child.basename,
            title: this.plugin.titleFor(child),
            tags: this.plugin.tagsOf(child),
            aliases: this.aliasesOf(child),
          });
        }
      }
    };
    for (const source of sources) {
      const folder = this.app.vault.getAbstractFileByPath(source.path);
      if (folder instanceof TFolder) walk(folder);
    }
    return documents;
  }

  /** Éditeur Markdown actif correspondant EXACTEMENT à `file` — jamais un
   * éditeur ouvert sur un autre fichier, jamais en mode Lecture. Réutilise
   * getActiveViewOfType(MarkdownView), déjà le mécanisme employé ailleurs
   * dans le plugin (FeuilletsPlugin.activeEditorAnywhere,
   * PreviewView.activeMarkdownView) plutôt qu'un second système de
   * détection. `null` dans tous les cas de repli (pas d'éditeur, autre
   * fichier, mode Lecture, erreur) — à l'appelant de retomber sur le corps
   * complet du feuillet. */
  private activeSourceEditorFor(file: TFile): { editor: Editor; contentEl: HTMLElement } | null {
    try {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view) return null;
      if (!(view.file instanceof TFile) || view.file.path !== file.path) return null;
      if (typeof view.getMode === "function" && view.getMode() !== "source") return null;
      if (!view.editor || !view.contentEl) return null;
      return { editor: view.editor, contentEl: view.contentEl };
    } catch {
      return null;
    }
  }

  /** Fenêtre de contexte (paragraphe précédent/courant/suivant) autour du
   * curseur RÉEL de l'éditeur actif de `file` — `null` dès qu'aucun éditeur
   * utilisable n'est trouvé (repli obligatoire sur le corps complet, voir
   * renderCitedEntities). Le texte ET l'offset viennent tous deux de
   * l'éditeur lui-même (editor.getValue()/getCursor()) : jamais mélangés
   * avec le contenu lu sur disque (vault.cachedRead), qui peut différer
   * d'une frappe non encore sauvegardée. */
  private cursorContextWindow(file: TFile): string | null {
    const source = this.activeSourceEditorFor(file);
    if (!source) return null;
    try {
      const text = source.editor.getValue();
      const offset = source.editor.posToOffset(source.editor.getCursor());
      return extractContextWindow(text, offset);
    } catch {
      return null;
    }
  }

  /**
   * Resolves the current Markdown paragraph containing the real cursor from the
   * active source editor for the exact file. Returns null when no active source
   * editor exists, in Reading mode, when the cursor is on a blank line, when the
   * trimmed paragraph is empty, or if editor access fails.
   */
  private cursorParagraph(file: TFile): CursorParagraph | null {
    const source = this.activeSourceEditorFor(file);
    if (!source) return null;

    try {
      const text = source.editor.getValue();
      if (typeof text !== "string") return null;

      const cursor = source.editor.getCursor();
      const rawOffset = source.editor.posToOffset(cursor);
      if (!Number.isFinite(rawOffset)) return null;

      const lines = text.split(/\r?\n/);
      if (lines.length === 0) return null;

      const lineOffsets: Array<{ start: number; end: number }> = [];
      let cur = 0;
      for (let i = 0; i < lines.length; i++) {
        const len = lines[i].length;
        lineOffsets.push({ start: cur, end: cur + len });
        cur += len + 1;
      }

      const offset = Math.max(0, Math.min(rawOffset, text.length));
      let cursorLine = -1;
      if (typeof cursor?.line === "number" && cursor.line >= 0 && cursor.line < lines.length &&
          offset >= lineOffsets[cursor.line].start && offset <= lineOffsets[cursor.line].end) {
        cursorLine = cursor.line;
      } else {
        for (let i = 0; i < lineOffsets.length; i++) {
          if (offset >= lineOffsets[i].start && offset <= lineOffsets[i].end) {
            cursorLine = i;
            break;
          }
        }
      }
      if (cursorLine === -1) {
        cursorLine = lineOffsets.length - 1;
      }

      // Detect YAML frontmatter header
      let bodyStartLine = 0;
      if (lines[0]?.trim() === "---") {
        for (let i = 1; i < lines.length; i++) {
          if (lines[i].trim() === "---") {
            bodyStartLine = i + 1;
            break;
          }
        }
      }

      if (cursorLine < bodyStartLine) {
        return null;
      }

      // Blank line under cursor returns null
      if (lines[cursorLine].trim().length === 0) {
        return null;
      }

      // Expand upwards and downwards across contiguous non-empty lines
      let startLine = cursorLine;
      while (startLine > bodyStartLine && lines[startLine - 1].trim().length > 0) {
        startLine--;
      }

      let endLine = cursorLine;
      while (endLine < lines.length - 1 && lines[endLine + 1].trim().length > 0) {
        endLine++;
      }

      const paragraphLines = lines.slice(startLine, endLine + 1);
      const textContent = paragraphLines.join("\n").trim();
      if (textContent.length === 0) {
        return null;
      }

      const startOffset = lineOffsets[startLine].start;
      const endOffset = lineOffsets[endLine].end;
      const identity = `${startLine}:${endLine}:${startOffset}:${endOffset}:${textContent}`;

      return {
        text: textContent,
        startLine,
        endLine,
        startOffset,
        endOffset,
        identity,
      };
    } catch {
      return null;
    }
  }

  /** (Ré)accroche l'écoute clavier/souris sur l'éditeur Markdown actif du
   * feuillet affiché — seul moyen de détecter un déplacement du curseur
   * SANS frappe (clic, flèches) : l'API Obsidian n'expose aucun événement
   * dédié au déplacement du curseur (seulement "editor-change", sur le
   * CONTENU) ; "keyup"/"mouseup" sur le conteneur de l'éditeur couvrent à la
   * fois la frappe et le déplacement pur, avec la même conséquence
   * (planifier un rafraîchissement, voir scheduleContextWindowRefresh).
   * Idempotent, sur le même schéma que PreviewView.bindSourcePane :
   * rebrancher sur le même élément ne pose jamais un second écouteur, et le
   * précédent est toujours détaché avant d'en poser un nouveau. */
  private bindCursorTracking(file: TFile): void {
    if (this.closed) return;
    const source = this.activeSourceEditorFor(file);
    const nextEl = source?.contentEl || null;

    if (nextEl === this.cursorTrackedEl) return;

    this.cursorTrackedCleanup?.();
    this.cursorTrackedCleanup = null;
    this.cursorTrackedEl = nextEl;

    if (nextEl) {
      const handler = (): void => this.scheduleContextWindowRefresh(file);
      nextEl.addEventListener("keyup", handler);
      nextEl.addEventListener("mouseup", handler);
      this.cursorTrackedCleanup = () => {
        nextEl.removeEventListener("keyup", handler);
        nextEl.removeEventListener("mouseup", handler);
      };
    }
  }

  /** Débounce (~300 ms) avant de recalculer la section « Contexte » —
   * un rafraîchissement complet (render()) n'est déclenché que si la fenêtre
   * de contexte ou l'identité du paragraphe courant a RÉELLEMENT changé. */
  private scheduleContextWindowRefresh(file: TFile): void {
    if (this.closed || typeof window === "undefined") return;
    if (this.contextWindowTimer !== null) window.clearTimeout(this.contextWindowTimer);
    this.contextWindowTimer = window.setTimeout(() => {
      this.contextWindowTimer = null;
      if (this.closed) return;
      const nextWindowText = this.cursorContextWindow(file);
      const nextParagraph = this.cursorParagraph(file);
      const nextParagraphIdentity = nextParagraph ? nextParagraph.identity : null;

      const windowChanged = nextWindowText !== null && nextWindowText !== this.lastCursorContextText;
      const paragraphChanged = nextParagraphIdentity !== this.lastCursorParagraphIdentity;

      if (!windowChanged && !paragraphChanged) return;
      void this.render();
    }, CONTEXT_WINDOW_DEBOUNCE_MS);
  }

  /** Ligne compacte « Propriétés » de la vue principale — icône + libellé +
   * chevron, un clic ouvre la page secondaire Propriétés (voir
   * renderPropertiesPanel). Même patron que renderWorkingNotesRow : aucun
   * aperçu du contenu ici, seulement la navigation. */
  private renderHistoryRow(container: HTMLElement, file: TFile, history: RewriteHistory): void {
    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head feuillets-clickable", attr: { role: "button", tabindex: "0" } });
    setIcon(head.createSpan({ cls: "feuillets-notes-section-icon" }), "history");
    const label = head.createSpan({ cls: "feuillets-rewrite-group-label" });
    label.createSpan({ cls: "feuillets-notes-section-title", text: t("rewriteHistory.title") });
    const summary = label.createSpan({ cls: "feuillets-tags-count" });
    setIcon(head.createSpan({ cls: "feuillets-notes-section-icon feuillets-rewrite-chevron" }), "chevron-right");
    const open = (): void => {
      this.historyPage = { file, history };
      this.notesPage = "history";
      void this.render(true);
    };
    head.addEventListener("click", open);
    head.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
    });
    this.historyMount = { file, history, host: section, update: (entries) => {
      summary.setText(rewriteHistorySummary(entries.length, entries.reduce((latest, entry) => Math.max(latest, entry.endedAt), 0)));
    } };
    void this.refreshRewriteHistory();
  }

  private renderHistoryPanel(container: HTMLElement, file: TFile, history: RewriteHistory): void {
    this.renderSheetBackBar(container);
    const section = container.createDiv({ cls: "feuillets-notes-section feuillets-rewrite-context" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head" });
    setIcon(head.createSpan({ cls: "feuillets-notes-section-icon" }), "history");
    head.createSpan({ cls: "feuillets-notes-section-title", text: t("rewriteHistory.title") });
    const title = section.createDiv({ cls: "feuillets-notes-sub", text: shortTitleFor(this.app, file) });
    const update = mountRewriteHistoryEntries(section, history, this.plugin, true);
    this.historyMount = {
      file, history, host: section, contextual: true,
      update: (entries) => {
        title.setText(shortTitleFor(this.app, file));
        update(entries);
      },
    };
  }

  renderPropertiesRow(container: HTMLElement): void {
    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head feuillets-clickable" });

    const iconSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(iconSpan, "file-text");

    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.properties.title"));

    const chevronSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    chevronSpan.setAttr("style", "margin-left: auto;");
    setIcon(chevronSpan, "chevron-right");

    head.addEventListener("click", () => {
      this.notesPage = "properties";
      void this.render();
    });
  }

  /** Page secondaire Propriétés — même barre de retour que les autres
   * pages secondaires du panneau (« Retour au feuillet »), suivie de
   * l'éditeur YAML complet (renderFilePropertiesSection, INCHANGÉ). Le
   * Retour ferme seulement CETTE page (`notesPage = "home"`) : si une note
   * de dossier était consultée (`viewedFile`), on y retombe, et son propre
   * bouton Retour ramène ensuite au feuillet — même mécanique que
   * renderWorkingNotesPanel. */
  renderPropertiesPanel(container: HTMLElement, file: TFile): void {
    this.renderSheetBackBar(container);
    this.renderFilePropertiesSection(container, file);
  }

  private renderSheetBackBar(container: HTMLElement): void {
    const backBar = container.createDiv({ cls: "feuillets-notes-back-bar" });
    const backBtn = backBar.createEl("button", {
      cls: "feuillets-back-btn",
      text: ` ${t("notes.backToSheet")}`
    });
    const iconSpan = backBtn.createSpan({ cls: "feuillets-back-icon" });
    setIcon(iconSpan, "arrow-left");
    backBtn.prepend(iconSpan);
    backBtn.addEventListener("click", () => {
      this.notesPage = "home";
      this.historyPage = undefined;
      void this.render(true);
    });

  }


  /** Éditeur YAML complet du fichier ouvert — reprise de l'ancien onglet
   * Propriétés (properties-view.js), désormais rendu UNIQUEMENT dans la
   * page secondaire Propriétés (voir renderPropertiesPanel), toujours
   * ouvert : le corps ci-dessous n'est plus masqué par
   * S.collapsed["notes:proprietes-fichier"] (l'ancien réglage reste dans
   * settings pour compatibilité, simplement plus lu ici pour cacher quoi
   * que ce soit — la page secondaire est déjà ouverte volontairement par
   * l'utilisateur). Les deux icônes ("Propriétés du projet"/"Tags du
   * projet") ouvrent toujours en fenêtre flottante ce qui restait de cet
   * onglet (vue project-wide, navigable jusqu'aux fichiers). */
  renderFilePropertiesSection(wrapper: HTMLElement, file: TFile): void {
    const section = wrapper.createDiv({ cls: "feuillets-notes-section" });
    this.renderSectionHead(
      section,
      "file-text",
      t("notes.properties.title"),
      "notes",
      "proprietes-fichier",
      (actions: HTMLElement) => {
        this.iconBtn(actions, "list-tree", t("notes.properties.projectPropertiesTooltip"), () =>
          new ProjectPropertiesModal(this.app, this.plugin).open()
        );
        this.iconBtn(actions, "tags", t("notes.properties.projectTagsTooltip"), () =>
          new ProjectTagsModal(this.app, this.plugin).open()
        );
      }
    );

    const fm: NotesFrontmatter = this.fm(file);
    const isFront = this.plugin.isFrontMatter(file);
    if (isFront) this.renderFrontPageTypeRow(section, file, fm);

    const list = section.createDiv({ cls: "feuillets-properties-list" });
    for (const key of Object.keys(fm)) {
      if (isFront && key === "type") continue; // remplacé par le sélecteur dédié ci-dessus
      this.renderPropertyRow(list, file, key, fm[key]);
    }

    const addRow = section.createDiv({ cls: "feuillets-properties-add-row" });
    const input = addRow.createEl("input", {
      type: "text",
      attr: { placeholder: t("notes.properties.newPropertyPlaceholder") },
    });
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      void (async () => {
        const key = input.value.trim();
        if (!key) return;
        await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          if (!(key in data)) data[key] = "";
        });
        await this.render(true);
        const added = section.querySelector(
          `.feuillets-properties-row[data-key="${CSS.escape(key)}"] .feuillets-properties-value`
        ) as { focus?: () => void } | null;
        if (added && typeof added.focus === "function") added.focus();
      })();
    });
  }

  /** Sélecteur dédié pour le champ `type` d'une page du dossier Front
   * (titre/dédicace/épigraphe) — évite de faire dépendre la mise en page
   * spéciale à l'export d'une valeur tapée à la main dans l'éditeur de
   * propriétés générique (typo, majuscule, "titlepage" au lieu de "titre"…
   * silencieusement retombé en page normale). Voir FRONT_PAGE_TYPES et
   * isFrontMatter dans folder-structure.js, et la détection dans
   * compile-export.js. */
  renderFrontPageTypeRow(section: HTMLElement, file: TFile, fm: NotesFrontmatter): void {
    const row = section.createDiv({ cls: "feuillets-properties-row" });
    const iconEl = row.createSpan({ cls: "feuillets-cell-icon" });
    setIcon(iconEl, "book-open-text");
    row.createSpan({ cls: "feuillets-properties-key" }).setText(t("notes.properties.frontPageTypeLabel"));

    const select = row.createEl("select", { cls: "feuillets-properties-value" });
    select.createEl("option", { text: t("notes.properties.frontPageTypeNormal"), value: "" });
    const LABELS: Record<string, string> = {
      titre: t("notes.properties.frontPageTypeTitle"),
      dedicace: t("notes.properties.frontPageTypeDedication"),
      epigraphe: t("notes.properties.frontPageTypeEpigraph"),
    };
    for (const t of FRONT_PAGE_TYPES) {
      select.createEl("option", { text: LABELS[t] || t, value: t });
    }
    const current = typeof fm.type === "string" ? fm.type.trim().toLowerCase() : "";
    select.value = FRONT_PAGE_TYPES.includes(current) ? current : "";
    select.addEventListener("change", () => {
      void (async () => {
        await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          if (select.value) data.type = select.value;
          else delete data.type;
        });
        await this.render(true);
      })();
    });
  }

  renderPropertyRow(list: HTMLElement, file: TFile, key: string, value: unknown): void {
    const type = inferPropertyType(value);
    const row = list.createDiv({ cls: "feuillets-properties-row" });
    row.setAttr("data-key", key);
    const iconEl = row.createSpan({ cls: "feuillets-cell-icon" });
    setIcon(iconEl, TYPE_ICONS[key === "date" ? "date" : type] || "text");
    row.createSpan({ cls: "feuillets-properties-key" }).setText(key);

    if (key === "date") {
      createDocumentDateEditor(row, value, (raw) => this.setFm(file, "date", raw), {
        cls: "feuillets-properties-value",
        placeholder: "—",
        onAfterValidate: () => { void this.render(); },
      });
    } else if (type === "checkbox" && typeof value === "boolean") {
      const cb = row.createEl("input", { type: "checkbox" });
      cb.checked = value;
      cb.addEventListener("change", () => {
        void this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          data[key] = cb.checked;
        });
      });
    } else if (type === "list" && Array.isArray(value)) {
      this.renderListEditor(row, file, key, value);
    } else if ((type === "date" || type === "datetime") && typeof value === "string") {
      const input = row.createEl("input", {
        type: type === "date" ? "date" : "datetime-local",
        cls: "feuillets-properties-value",
      });
      input.value = value;
      input.addEventListener("change", () => {
        void this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          if (!input.value) delete data[key];
          else data[key] = input.value;
        });
      });
    } else {
      const input = row.createEl("input", { type: "text", cls: "feuillets-properties-value" });
      input.value = value === undefined || value === null ? "" : toValue(value);
      const save = async () => {
        const raw = input.value;
        await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          if (raw.trim() === "") {
            delete data[key];
            return;
          }
          if (type === "number") {
            const num = Number(raw);
            data[key] = Number.isNaN(num) ? raw : num;
          } else {
            data[key] = raw;
          }
        });
      };
      input.addEventListener("blur", () => { void save(); });
      input.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter") input.blur();
      });
    }

    const delBtn = row.createSpan({ cls: "feuillets-properties-delete" });
    setIcon(delBtn, "x");
    delBtn.setAttr("aria-label", t("notes.properties.deleteAria", { key }));
    delBtn.addEventListener("click", () => {
      void (async () => {
        await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          delete data[key];
        });
        await this.render(true);
      })();
    });
  }

  /** Éditeur à jetons (façon liste de tags) pour une propriété liste —
   * même vocabulaire visuel que l'éditeur de tags natif du plugin. */
  renderListEditor(row: HTMLElement, file: TFile, key: string, values: unknown[]): void {
    const wrap = row.createDiv({ cls: "feuillets-tags feuillets-properties-list-editor" });
    values.forEach((v, idx) => {
      const chip = wrap.createSpan({ cls: "feuillets-tag-chip" });
      chip.setText(toValue(v));
      chip.setAttr("title", t("notes.properties.removeValueTooltip"));
      chip.addEventListener("click", () => {
        void (async () => {
          const next = values.filter((_, i) => i !== idx);
          await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
            if (next.length === 0) delete data[key];
            else data[key] = next;
          });
        })();
      });
    });
    const input = wrap.createEl("input", {
      cls: "feuillets-tags-input",
      type: "text",
      attr: { placeholder: values.length ? "+" : t("notes.properties.newValuePlaceholder") },
    });
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      void (async () => {
        const raw = input.value.trim();
        if (!raw) return;
        const added = raw.split(",").map((s) => s.trim()).filter(Boolean);
        await this.app.fileManager.processFrontMatter(file, (data: Record<string, unknown>) => {
          data[key] = [...values, ...added];
        });
        input.value = "";
        input.blur();
      })();
    });
  }

  /** Fil d'Ariane vers les notes de dossier (Partie/Chapitre) au-dessus du
   * feuillet actif — texte discret séparé par un chevron (Manuscrit ›
   * Partie 1…), pas des pastilles façon tag : la détection/le stockage des
   * notes de dossier et la navigation (viewedFile) sont inchangés, seul le
   * rendu change. Une seule note de dossier = son nom seul, sans chevron.
   * Le conteneur garde `overflow: visible` (styles.css) : c'est cette
   * propriété qui, mise à `hidden`, rendait jadis tout le bloc invisible
   * (coupé à zéro par un ancêtre flex plus haut dans la mise en page) —
   * confirmé par diagnostic direct à l'époque, pas par supposition. Chaque
   * maillon gère sa propre troncature (text-overflow/min-width/flex-shrink)
   * pour les noms longs / panneaux étroits, sans jamais déborder. */
  renderFolderNoteLinks(container: HTMLElement, file: TFile): void {
    const root = this.plugin.getProjectFolder();
    if (!root) return;

    const chain: TFolder[] = [];
    let cur = file.parent;
    while (cur instanceof TFolder && cur.path.startsWith(root.path)) {
      const role = this.plugin.roleOfFolder(cur);
      if (role === "chapitre" || role === "partie") {
        chain.push(cur);
      }
      if (cur.path === root.path) break;
      cur = cur.parent;
    }
    if (chain.length === 0) return;
    chain.reverse(); // partie d'abord, puis chapitre

    const box = container.createDiv({ cls: "feuillets-notes-folder-links" });
    chain.forEach((folder, index) => {
      if (index > 0) box.createSpan({ cls: "feuillets-notes-folder-sep", text: "›" });

      const link = box.createSpan({ cls: "feuillets-notes-folder-link" });
      link.setText(folder.name);
      link.setAttr("title", t("notes.folderNoteTooltip", { name: folder.name }));
      link.addEventListener("click", (e: MouseEvent) => {
        e.preventDefault();
        void (async () => {
          const note = await this.plugin.getOrCreateFolderNote(folder);
          if (note) {
            this.viewedFile = note;
            void this.render();
          }
        })();
      });
    });
  }

  /** Bloc Contexte du panneau Notes — trois sections distinctes et
   * repliables (Lot 6) : Épinglées, Correspondances fiables (Lot 3/4),
   * Documents associés (Lot 5). Les algorithmes des Lots 3/4/5 eux-mêmes
   * (buildContextIndex/matchContext/extractContextWindow/matchContent) ne
   * sont PAS modifiés ici — seules leurs entrées (exclusion des chemins
   * épinglés, limite relevée pour alimenter « Afficher davantage ») et leur
   * mise en forme changent. */
  async renderCitedEntities(container: HTMLElement, file: TFile, sceneDate: StoryDate | null, jalons: TFile[] = []): Promise<void> {
    // Rebranche l'écoute clavier/souris sur l'éditeur actif de CE feuillet
    // (ou la détache s'il n'y en a plus) à chaque rendu — voir
    // bindCursorTracking. Fait AVANT tout retour anticipé plus bas : le
    // suivi doit rester synchrone avec le feuillet réellement affiché même
    // quand aucune section ne produit finalement de résultat.
    this.bindCursorTracking(file);

    // Chemins épinglés pour CE feuillet (Lot 6) — nettoyés au passage des
    // chemins devenus invalides (voir pinnedPathsFor). Calculé AVANT tout
    // retour anticipé : une fiche épinglée doit rester visible même quand
    // aucune source Recherche n'est associée au feuillet (sources vides ne
    // doivent jamais faire disparaître Épinglées).
    const pinnedPaths = this.pinnedPathsFor(file);
    const pinnedPathSet = new Set(pinnedPaths);

    /* Sources autorisées — moteur de contexte indépendant (context-index.js
       / context-matcher.js), branché sur l'association Binder ↔ Recherche
       DÉJÀ existante (plugin.getLinkedResearchFolder), jamais sur un second
       système : feuillet actif → son chapitre → recherche générale du
       projet (sous-dossiers compris), voir contextSourcesFor(). Réutilisée
       aussi pour la pastille de provenance (Lot 6, provenanceLabelFor). */
    const sources = this.contextSourcesFor(file);
    const allowedJalons = jalons.filter((jalon) =>
      this.isCandidateInSources(jalon.path, sources)
    );
    if (sources.length === 0 && allowedJalons.length === 0 && pinnedPaths.length === 0) return;

    const documents = this.collectContextDocuments(sources);
    const index = buildContextIndex(documents, sources);

    /* Fenêtre de contexte autour du curseur RÉEL de l'éditeur actif —
       repli OBLIGATOIRE sur le corps complet du feuillet (comme avant ce
       chantier) dès qu'aucun éditeur utilisable n'est trouvé : autre
       fichier affiché, mode Lecture, aucune vue Markdown, ou toute erreur
       (voir cursorContextWindow/activeSourceEditorFor). Le frontmatter est
       déjà exclu par extractContextWindow() dans le cas fenêtré ; il est
       retiré ici à la main dans le cas de repli, comme précédemment. */
    const cursorWindow = this.cursorContextWindow(file);
    const contextText = cursorWindow !== null
      ? cursorWindow
      : (await this.app.vault.cachedRead(file)).replace(/^---\n[\s\S]*?\n---\n?/, "");

    // Mémorisé pour scheduleContextWindowRefresh (règle 5 : pas de nouveau
    // rendu si la fenêtre de contexte n'a pas changé) — mis à jour à CHAQUE
    // rendu, quel que soit son déclencheur, pour rester une référence fiable.
    this.lastCursorContextText = contextText;

    // Contexte strictement limité au paragraphe sous le curseur réel pour
    // « Documents associés » (Lot 5) — null sans éditeur actif, en mode
    // Lecture ou sur une ligne vide (voir cursorParagraph). Jamais de repli
    // sur le feuillet complet ni sur les paragraphes voisins.
    const currentParagraph = this.cursorParagraph(file);
    const contentContextText = currentParagraph ? currentParagraph.text : null;
    this.lastCursorParagraphIdentity = currentParagraph ? currentParagraph.identity : null;

    // Le texte retenu (fenêtre autour du curseur, ou corps complet en
    // repli) est envoyé tel quel au moteur — buildContextIndex() puis
    // matchContext(), avec filtrage strict des résultats sur les sources autorisées.
    const rawMatches = matchContext(contextText, index);
    const matches = rawMatches.filter((match) =>
      this.isCandidateInSources(match.candidate.path, sources)
    );

    const citedSet = new Set<TFile>();
    for (const jalon of allowedJalons) citedSet.add(jalon);
    for (const match of matches) {
      const found = this.app.vault.getAbstractFileByPath(match.candidate.path);
      if (found instanceof TFile) citedSet.add(found);
    }

    // Une fiche épinglée ne doit JAMAIS être répétée dans « Correspondances
    // fiables » — elle vit désormais exclusivement dans « Épinglées ».
    const entities = [...citedSet].filter((ent) => !pinnedPathSet.has(ent.path));

    /* Lot 5 — second niveau, distinct des correspondances fiables
       ci-dessus : recherche dans le CONTENU des documents associés au
       feuillet/chapitre UNIQUEMENT (contentSourcesFor exclut
       project-research, voir sa documentation), sur le paragraphe sous le
       curseur réel (contentContextText, jamais un retour au feuillet entier).
       Toute fiche déjà remontée par matchContext() ci-dessus OU déjà épinglée est
       exclue par path (excludePaths) : jamais de doublon entre les trois
       sections. Limite relevée à 10 (au lieu de 5) : SEULE adaptation de
       l'appel Lot 5 pour ce chantier, afin d'alimenter un vivier pour
       « Afficher davantage » — l'algorithme de matchContent() lui-même
       (context-content-matcher.ts) n'est pas modifié. */
    const contentSources = this.contentSourcesFor(file);
    let contentMatches: ContentMatch[] = [];
    if (contentContextText && contentContextText.length > 0 && contentSources.length > 0) {
      const excludePaths = new Set(matches.map((m) => m.candidate.path));
      for (const p of pinnedPathSet) excludePaths.add(p);
      const contentCandidates = await this.collectContentCandidates(contentSources);
      const rawContentMatches = matchContent(contentContextText, contentCandidates, {
        limit: 10,
        excludePaths,
      });
      contentMatches = rawContentMatches.filter((match) =>
        this.isCandidateInSources(match.path, sources)
      );
    }

    // Fiches épinglées résolues en TFile, dans leur ORDRE D'ÉPINGLAGE —
    // jamais retrié (contrairement aux deux autres sections).
    const pinnedFiles: TFile[] = [];
    for (const p of pinnedPaths) {
      const found = this.app.vault.getAbstractFileByPath(p);
      if (found instanceof TFile) pinnedFiles.push(found);
    }

    if (pinnedFiles.length === 0 && entities.length === 0 && contentMatches.length === 0) return;

    const jalonSet = new Set(allowedJalons);
    const getRank = (ent: TFile): number => {
      const isJalon = jalonSet.has(ent);
      const kind = this.entityKind(ent);
      const alert = this.getChronologicalAlert(ent, sceneDate);
      if (isJalon || kind === "evenement") return 1;
      if (alert?.isAlert) return 2;
      return 3;
    };

    const ORDER: Array<EntityKind | null> = ["personnage", "lieu", "evenement", "codex", null];
    entities.sort((a, b) => {
      const rA = getRank(a);
      const rB = getRank(b);
      if (rA !== rB) return rA - rB;
      return ORDER.indexOf(this.entityKind(a)) - ORDER.indexOf(this.entityKind(b));
    });

    /* État historique (lieu/événement, système « évolution ») pré-résolu
       AVANT le rendu synchrone des lignes (renderEntityRow) : cachedRead
       est asynchrone, renderLimitedSection/renderItem ne le sont pas (voir
       leur documentation). Même calcul EXACT qu'avant ce chantier
       (latestStateBefore), simplement déplacé en amont — pour Épinglées
       ET Correspondances fiables, les deux utilisant renderEntityRow. */
    const historyStates = new Map<string, { text: string; year: number } | null>();
    if (sceneDate) {
      for (const ent of [...pinnedFiles, ...entities]) {
        if (this.entityKind(ent) === "codex") continue;
        if (historyStates.has(ent.path)) continue;
        const content = await this.app.vault.cachedRead(ent);
        const state = latestStateBefore(content, sceneDate.y);
        historyStates.set(ent.path, state ? { text: state.text, year: state.y } : null);
      }
    }

    // Épinglées — jamais de limite/« Afficher davantage » (liste courte,
    // entièrement composée par l'utilisateur), toujours dans l'ordre
    // d'épinglage.
    this.renderLimitedSection(container, {
      icon: "pin",
      title: t("notes.context.pinnedTitle"),
      collapseKey: "epingles",
      extraClass: "feuillets-pinned-section",
      items: pinnedFiles,
      limit: Infinity,
      sectionKey: `${file.path}:epingles`,
      renderItem: (box, ent) =>
        this.renderEntityRow(box, ent, sceneDate, file, this.provenanceLabelFor(sources, ent.path), historyStates.get(ent.path) ?? null),
    });

    // Références du passage (Lot 3/4) — 5 par défaut, « Afficher
    // 5 autres » jusqu'à matchContext().
    this.renderLimitedSection(container, {
      icon: "book-open",
      title: t("notes.context.title"),
      subtitle: sceneDate ? sceneDate.display : undefined,
      // "field:contexte" (et non "contexte") : reprend EXACTEMENT la clé
      // d'origine ("notes:field:contexte", avant ce chantier) pour ne pas
      // réinitialiser l'état replié/déplié déjà enregistré par un
      // utilisateur existant.
      collapseKey: "field:contexte",
      items: entities,
      limit: 5,
      sectionKey: `${file.path}:fiables`,
      renderItem: (box, ent) =>
        this.renderEntityRow(box, ent, sceneDate, file, this.provenanceLabelFor(sources, ent.path), historyStates.get(ent.path) ?? null),
    });

    // Documents associés (Lot 5) — 5 par défaut, « Afficher davantage »
    // jusqu'au vivier de 10 déjà calculé plus haut.
    this.renderLimitedSection(container, {
      icon: "search",
      title: t("notes.context.relatedDocsTitle"),
      collapseKey: "documents-associes",
      extraClass: "feuillets-related-docs-section",
      items: contentMatches,
      limit: 5,
      sectionKey: `${file.path}:documents`,
      renderItem: (box, match) =>
        this.renderContentMatchRow(box, match, file, this.provenanceLabelFor(sources, match.path)),
    });
  }

  /** Notes de bas de page (`[^label]: texte`) définies dans le corps du
   * feuillet — lecture seule (le contenu vit dans le corps du texte, pas
   * dans le frontmatter, contrairement aux autres rubriques de ce
   * panneau). Détection déléguée à extractFootnotes() (helper de module,
   * INCHANGÉE) pour ne jamais dupliquer l'algorithme entre le compteur de
   * la ligne d'accès et la page secondaire. */
  private async readFootnotes(file: TFile): Promise<Footnote[]> {
    const raw = await this.app.vault.cachedRead(file);
    const body = raw.replace(/^---\n[\s\S]*?\n---\n?/, "");
    return extractFootnotes(body);
  }

  /** Ligne compacte « Notes de bas de page » de la vue principale — icône +
   * libellé + compteur + chevron, un clic ouvre la page secondaire (voir
   * renderFootnotesPanel). N'apparaît pas du tout si le feuillet ne
   * contient aucune définition `[^label]: texte` — le nombre affiché est
   * toujours le compte réel des définitions détectées par
   * extractFootnotes(). Aucune mention « (Relecture) » ici : cette page
   * appartient au panneau Feuillet, pas au panneau Relecture (voir
   * notes.section.footnotes, distinct de shared.footnotes.title). */
  private async renderFootnotesRow(container: HTMLElement, file: TFile): Promise<void> {
    const footnotes = await this.readFootnotes(file);
    if (footnotes.length === 0) return;

    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head feuillets-clickable" });

    const iconSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(iconSpan, "list");

    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.section.footnotes"));

    const countSpan = head.createSpan({ cls: "feuillets-notes-section-count" });
    countSpan.setAttr("style", "margin-left: auto;");
    countSpan.setText(String(footnotes.length));

    const chevronSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(chevronSpan, "chevron-right");

    head.addEventListener("click", () => {
      this.notesPage = "footnotes";
      void this.render();
    });
  }

  /** Page secondaire Notes de bas de page — barre de retour identique aux
   * autres pages secondaires, puis la liste complète des définitions,
   * TOUJOURS ouverte (plus de repli/dépli : la page l'est déjà
   * volontairement par l'utilisateur, voir chantier). Réutilise TEL QUEL
   * le rendu et le comportement de clic d'une entrée (ouvre le feuillet à
   * l'endroit de sa définition) — aucun changement du Markdown ni du
   * moteur de compilation/export des notes. */
  private async renderFootnotesPanel(container: HTMLElement, file: TFile): Promise<void> {
    const backBar = container.createDiv({ cls: "feuillets-notes-back-bar" });
    const backBtn = backBar.createEl("button", {
      cls: "feuillets-back-btn",
      text: ` ${t("notes.backToSheet")}`
    });
    const iconSpan = backBtn.createSpan({ cls: "feuillets-back-icon" });
    setIcon(iconSpan, "arrow-left");
    backBtn.prepend(iconSpan);
    backBtn.addEventListener("click", () => {
      this.notesPage = "home";
      void this.render();
    });

    const footnotes = await this.readFootnotes(file);

    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head" });

    const titleIcon = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(titleIcon, "list");

    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.section.footnotes"));

    const list = section.createDiv({ cls: "feuillets-notes-field-container" });
    for (const fn of footnotes) {
      const row = list.createDiv({ cls: "feuillets-flat-text-cell" });
      row.createSpan({ cls: "feuillets-entity-name" }).setText(`[^${fn.label}] `);
      row.createSpan().setText(fn.text);
      row.addClass("feuillets-clickable");
      row.addEventListener("click", () => {
        void openFileActivating(this.app, this.app.workspace.getLeaf(false), file);
      });
    }
  }

  /* ---------- Annotations de relecture (page centralisée, lot 4) ----------
     Stockage/ancrage : services/annotations.ts (lot 1). Modal + logique de
     modification/suppression/rafraîchissement CodeMirror : main.ts (lot 3,
     openAnnotationEditor) — jamais dupliqués ici, seulement appelés. */

  /** Ligne compacte, même patron que renderFootnotesRow : icône + libellé +
   * compteur + chevron, un clic ouvre la page secondaire Annotations. Le
   * compteur porte sur TOUT le projet (pas seulement le feuillet affiché),
   * et la ligne n'apparaît pas du tout si le projet ne contient aucune
   * annotation — pas de nouveau réglage pour la masquer, contrairement à
   * Notes de bas de page (S.notesShowFootnotes). Un annotations.json
   * corrompu (lot 1, AnnotationsFileCorruptedError) ne doit pas faire
   * planter la vue principale : la ligne est simplement omise, comme s'il
   * n'y avait aucune annotation. */
  private renderNotesAndAnnotationsRow(container: HTMLElement): void {
    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head feuillets-clickable" });

    const iconSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(iconSpan, "sticky-note");

    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.section.notesAndAnnotations"));

    const chevronSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(chevronSpan, "chevron-right");

    head.addEventListener("click", () => {
      this.notesPage = "notes-and-annotations";
      void this.render();
    });
  }

  /** Page secondaire Annotations — même barre de retour que les autres
   * pages secondaires. Liste TOUTES les annotations du projet : celles du
   * feuillet actuellement affiché d'abord, puis les autres regroupées par
   * fichier (un sous-titre par fichier, dans l'ordre alphabétique — pas de
   * catégorie, filtre ni recherche). Chaque fichier concerné n'est lu
   * qu'une seule fois (cachedRead) pour résoudre toutes ses annotations
   * d'un coup avec resolveAnnotation() (lot 1). */
  private async renderNotesAndAnnotationsPanel(container: HTMLElement, file: TFile, fm: NotesFrontmatter): Promise<void> {
    const backBar = container.createDiv({ cls: "feuillets-notes-back-bar" });
    const backBtn = backBar.createEl("button", {
      cls: "feuillets-back-btn",
      text: ` ${t("notes.backToSheet")}`
    });
    const iconSpan = backBtn.createSpan({ cls: "feuillets-back-icon" });
    setIcon(iconSpan, "arrow-left");
    backBtn.prepend(iconSpan);
    backBtn.addEventListener("click", () => {
      this.notesPage = "home";
      void this.render();
    });

    const notesSection = container.createDiv({ cls: "feuillets-notes-section" });
    const notesHead = notesSection.createDiv({ cls: "feuillets-notes-section-head" });
    const notesIcon = notesHead.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(notesIcon, "sticky-note");
    notesHead.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.section.workingNotes"));
    const notesList = notesSection.createDiv({ cls: "feuillets-work-notes-list" });
    const legacy = typeof fm.notes === "string" ? fm.notes : "";
    if (legacy) this.renderWorkNoteText(notesList, file, null, legacy, true);
    try {
      const relative = toManuscriptRelativePath(this.app, this.plugin.settings, file);
      const store = await loadWorkNotes(this.app, this.plugin.settings);
      for (const note of relative === null ? [] : store.notes.filter((n) => n.file === relative)) this.renderWorkNoteText(notesList, file, note.id, note.text, false);
    } catch { notesList.createDiv({ cls: "feuillets-empty" }).setText(t("notes.section.workNotesInvalid")); }
    const addLine = notesList.createEl("button", { cls: "feuillets-work-note-add clickable-icon" });
    setIcon(addLine, "plus"); addLine.setAttr("aria-label", t("notes.section.addNote"));
    addLine.addEventListener("click", () => this.renderInlineWorkNote(addLine, file));

    // Portée (Feuillet / Dossier / Projet) : UN SEUL état partagé
    // (`this.annotationScope`), proposé dans l'en-tête de CHACUNE des deux
    // rubriques qui l'utilisent — jamais deux filtres indépendants.
    const openScopeMenu = (event: MouseEvent): void => {
      event.stopPropagation();
      const menu = new Menu();
      const options: Array<[AnnotationScope, string]> = [["sheet", "notes.annotationScope.sheet"], ["folder", "notes.annotationScope.folder"], ["project", "notes.annotationScope.project"]];
      const currentRelPathForMenu = toManuscriptRelativePath(this.app, this.plugin.settings, file) || "";
      const inRoot = !currentRelPathForMenu.includes("/");
      for (const [scope, key] of options) {
        if (scope === "folder" && inRoot) continue;
        menu.addItem((item) => item.setTitle(t(key)).setChecked(this.annotationScope === scope).onClick(() => { this.annotationScope = scope; void this.render(); }));
      }
      menu.showAtMouseEvent(event);
    };
    const annotationSection = (icon: string, titleKey: string): HTMLElement => {
      const sectionEl = container.createDiv({ cls: "feuillets-notes-section" });
      const headEl = sectionEl.createDiv({ cls: "feuillets-notes-section-head" });
      const iconEl = headEl.createSpan({ cls: "feuillets-notes-section-icon" });
      setIcon(iconEl, icon);
      headEl.createSpan({ cls: "feuillets-notes-section-title" }).setText(t(titleKey));
      const scopeButton = headEl.createEl("button", { cls: "feuillets-notes-inline-action" });
      scopeButton.setText(`${t(`notes.annotationScope.${this.annotationScope}`)} ▾`);
      scopeButton.addEventListener("click", openScopeMenu);
      return sectionEl;
    };

    const section = annotationSection("highlighter", "notes.section.annotations");

    let store: AnnotationsStore;
    try {
      store = await loadAnnotations(this.app, this.plugin.settings);
    } catch {
      section.createDiv({ cls: "feuillets-empty" }).setText(t("annotation.notice.corrupted"));
      await this.renderTextMarks(container, file);
      return;
    }

    const currentRelPath = toManuscriptRelativePath(this.app, this.plugin.settings, file);
    const root = this.plugin.getProjectFolder();
    const folderPrefix = currentRelPath?.includes("/") ? currentRelPath.slice(0, currentRelPath.lastIndexOf("/") + 1) : "";
    const inScope = (annotation: Annotation): boolean => {
      if (this.annotationScope === "sheet") return annotation.file === currentRelPath;
      if (this.annotationScope === "project") return true;
      return annotation.file.startsWith(folderPrefix);
    };
    const scoped = store.annotations.filter(inScope);
    const emptyKey = this.annotationScope === "sheet"
      ? "annotation.panel.emptySheet"
      : this.annotationScope === "folder"
        ? "annotation.panel.emptyFolder"
        : "annotation.panel.emptyProject";

    // Partition de la MÊME liste `scoped` — jamais une seconde structure de
    // donnée, jamais de doublon (les deux prédicats sont l'exact complément
    // l'un de l'autre). Les deux rubriques sont SŒURS de « Notes de
    // travail », jamais imbriquées l'une dans l'autre.
    const normalAnnotations = scoped.filter((a) => a.presentationNote !== true);
    const presentationNotes = scoped.filter((a) => a.presentationNote === true);

    if (normalAnnotations.length === 0) {
      section.createDiv({ cls: "feuillets-empty" }).setText(t(emptyKey));
    } else {
      const annotationsList = section.createDiv({ cls: "feuillets-notes-field-container" });
      await this.renderAnnotationGroup(annotationsList, normalAnnotations, currentRelPath, root);
    }

    if (presentationNotes.length > 0) {
      const presentationSection = annotationSection("presentation", "notes.section.presentationNotes");
      const presentationList = presentationSection.createDiv({ cls: "feuillets-notes-field-container" });
      await this.renderAnnotationGroup(presentationList, presentationNotes, currentRelPath, root);
    }

    await this.renderTextMarks(container, file);
  }

  /** Regroupement par fichier (feuillet courant en tête, puis les autres
   * par ordre du classeur — voir binderOrderedAnnotationPaths) d'un SOUS-
   * ENSEMBLE d'annotations déjà filtré par portée ET par
   * `presentationNote` — factorisé pour être appelé UNE FOIS par groupe
   * (Annotations / Notes de présentation) dans renderNotesAndAnnotationsPanel,
   * jamais dupliqué. */
  private async renderAnnotationGroup(
    list: HTMLElement,
    annotationsInScope: Annotation[],
    currentRelPath: string | null,
    root: TFolder | null,
  ): Promise<void> {
    if (annotationsInScope.length === 0) return;
    const grouped = this.annotationScope === "sheet" ? new Map([[currentRelPath || "", annotationsInScope]]) : new Map<string, Annotation[]>();
    if (this.annotationScope !== "sheet") for (const annotation of annotationsInScope) grouped.set(annotation.file, [...(grouped.get(annotation.file) || []), annotation]);
    const paths = binderOrderedAnnotationPaths(this.app, this.plugin.settings, root, grouped.keys());
    if (this.annotationScope !== "sheet" && currentRelPath && grouped.has(currentRelPath)) { paths.splice(paths.indexOf(currentRelPath), 1); paths.unshift(currentRelPath); }
    for (const relPath of paths) {
      const target = root ? this.app.vault.getAbstractFileByPath(normalizePath(`${root.path}/${relPath}`)) : null;
      const targetFile = target instanceof TFile ? target : null;
      if (this.annotationScope !== "sheet" && relPath !== currentRelPath) list.createDiv({ cls: "feuillets-notes-section-title feuillets-annotation-file-heading" }).setText(targetFile ? this.plugin.titleFor(targetFile) : relPath);
      const content = targetFile ? await this.app.vault.cachedRead(targetFile) : null;
      const annotations = grouped.get(relPath) || [];
      const resolved = annotations.map((annotation, index) => ({ annotation, index, range: content === null ? null : resolveAnnotation(annotation, content) }));
      resolved.sort((a, b) => (a.range?.start ?? Number.MAX_SAFE_INTEGER) - (b.range?.start ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);
      for (const item of resolved) this.renderAnnotationRow(list, item.annotation, targetFile, item.range, content);
    }
  }

  private renderWorkNoteText(container: HTMLElement, file: TFile, id: string | null, text: string, legacy: boolean): void {
    const row = container.createDiv({ cls: "feuillets-work-note" }); row.setText(text);
    row.addEventListener("contextmenu", (event: MouseEvent) => {
      event.preventDefault();
      const menu = new Menu();
      menu.addItem((item) => item.setTitle(t("notes.menu.open")).setIcon("pencil").onClick(() => void this.plugin.openWorkNoteEditor(file, id, text, () => void this.render(), legacy, row)));
      menu.addItem((item) => item.setTitle(t("annotation.popover.delete")).setIcon("trash-2").onClick(() => void this.deleteWorkNote(file, id, legacy)));
      menu.showAtMouseEvent(event);
    });
  }

  private renderInlineWorkNote(addLine: HTMLElement, file: TFile): void {
    const textarea = addLine.parentElement!.createEl("textarea", { cls: "feuillets-work-note-input" });
    addLine.before(textarea); addLine.remove(); textarea.focus();
    let done = false;
    const finish = (): void => { if (done) return; done = true; void (async () => { const relative = toManuscriptRelativePath(this.app, this.plugin.settings, file); if (relative && textarea.value.trim()) await addWorkNote(this.app, this.plugin.settings, relative, textarea.value); void this.render(); })(); };
    textarea.addEventListener("blur", finish); textarea.addEventListener("keydown", (event: KeyboardEvent) => { if (event.key === "Escape") { done = true; void this.render(); } else if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); textarea.blur(); } });
  }

  private async deleteWorkNote(file: TFile, id: string | null, legacy: boolean): Promise<void> {
    if (legacy) await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => { delete frontmatter.notes; });
    else if (id) await deleteWorkNote(this.app, this.plugin.settings, id);
    await this.render();
  }

  private async renderTextMarks(container: HTMLElement, file: TFile): Promise<void> {
    const content = await this.app.vault.cachedRead(file); const bodyStart = content.match(/^---\n[\s\S]*?\n---\n?/)?.[0].length ?? 0;
    const re = /%%([\s\S]*?)%%|==([\s\S]*?)==/g; let match: RegExpExecArray | null;
    const marks: Array<{ text: string; start: number; end: number; comment: boolean }> = [];
    while ((match = re.exec(content))) { if (match.index >= bodyStart) { const text = match[1] ?? match[2] ?? ""; const start = match.index + 2; marks.push({ text, start, end: start + text.length, comment: match[1] !== undefined }); } }
    if (!marks.length) return;
    const section = container.createDiv({ cls: "feuillets-notes-section" }); const head = section.createDiv({ cls: "feuillets-notes-section-head" });
    const icon = head.createSpan({ cls: "feuillets-notes-section-icon" }); setIcon(icon, "message-square");
    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.section.textMarks")); const list = section.createDiv({ cls: "feuillets-notes-field-container" });
    for (const mark of marks) { const row = list.createDiv({ cls: `feuillets-flat-text-cell feuillets-clickable feuillets-text-mark ${mark.comment ? "feuillets-text-mark-comment" : "feuillets-text-mark-highlight"}` }); const markIcon = row.createSpan({ cls: "feuillets-text-mark-icon" }); setIcon(markIcon, mark.comment ? "message-square" : "highlighter"); row.createSpan({ cls: "feuillets-text-mark-content" }).setText(mark.text); row.addEventListener("click", () => void openFileAndSelectRange(this.app, this.app.workspace.getLeaf(false), file, mark.start, mark.end)); }
  }

  /** Une ligne d'annotation : pastille de couleur, texte du commentaire
   * (ou « Sans commentaire » si vide, tronqué visuellement à 2-3 lignes en
   * CSS — voir .feuillets-annotation-text), « Passage introuvable » si le
   * fichier a disparu ou que le passage n'a pas pu être résolu — jamais de
   * navigation dans ce cas, voir resolveAnnotation —, action discrète
   * Modifier. Ne réaffiche plus l'extrait du passage (`quote`) : la pastille
   * de couleur suffit à le localiser en contexte, l'extrait faisait doublon
   * avec le surlignage déjà visible dans le texte. Le clic sur la ligne
   * navigue (openFileAndSelectRange, lot 1 pour la résolution + utils/dom.ts
   * pour la navigation, rien de recréé ici) ; Modifier réutilise TEL QUEL
   * plugin.openAnnotationEditor (lot 3) — ni le modal, ni la persistance, ni
   * le rafraîchissement CodeMirror ne sont dupliqués. Le callback passé en
   * second argument fait juste rerendre CETTE page après une
   * modification/suppression. */
  private renderAnnotationRow(
    container: HTMLElement,
    annotation: Annotation,
    file: TFile | null,
    resolved: { start: number; end: number } | null,
    content: string | null
  ): void {
    const canNavigate = !!file && !!resolved;
    const row = container.createDiv({ cls: "feuillets-flat-text-cell feuillets-annotation-row" });

    // Pas d'icône « note de présentation » par ligne : depuis que les notes
    // de présentation ont leur PROPRE rubrique (sœur de « Annotations »),
    // la répéter sur chaque ligne n'apprend plus rien — l'en-tête de la
    // rubrique porte déjà l'icône.
    row.createSpan({ cls: `feuillets-annotation-dot feuillets-annotation-dot-${annotation.color}` });

    if (annotation.text) {
      row.createDiv({ cls: "feuillets-annotation-text", text: annotation.text });
    } else {
      // §5 du contrat : sans commentaire, une note de présentation affiche
      // sa CIBLE (titre/image/callout) en clair — jamais la syntaxe brute
      // (##, ![[...]], > [!type]) — via l'unique helper humanAnnotationTargetLabel.
      // Annotation normale : comportement inchangé (placeholder générique).
      const targetLabel = annotation.presentationNote === true ? humanAnnotationTargetLabel(annotation) : "";
      if (targetLabel) row.createDiv({ cls: "feuillets-annotation-text feuillets-annotation-text-target", text: targetLabel });
      else row.createDiv({ cls: "feuillets-annotation-text feuillets-annotation-text-empty", text: t("annotation.panel.withoutNote") });
    }
    if (!canNavigate) row.createDiv({ cls: "feuillets-notes-sub", text: t("annotation.panel.notFound") });

    // Toujours cliquable pour modifier — résolue ou non : openAnnotationEditor
    // ne navigue QUE si le passage est retrouvé (voir main.ts), jamais de
    // position inventée. Une annotation non résolue reste ainsi éditable et
    // supprimable, seule la navigation lui est refusée.
    row.addClass("feuillets-clickable");
    row.setAttr("aria-label", t("annotation.panel.edit"));
    row.addEventListener("click", () => {
      void this.plugin.openAnnotationEditor(annotation.id, () => void this.render());
    });

    const deleteBtn = row.createSpan({ cls: "feuillets-annotation-edit feuillets-clickable" });
    setIcon(deleteBtn, "trash-2");
    deleteBtn.setAttr("aria-label", t("annotation.popover.delete"));
    deleteBtn.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation(); // ne pas déclencher la navigation de la ligne
      void (async () => { await deleteAnnotation(this.app, this.plugin.settings, annotation.id); await this.plugin.refreshAnnotationHighlights(); void this.render(); })();
    });
  }

  /** Ligne compacte remplaçant le textarea « Notes » dans la vue
   * principale du Feuillet : icône + libellé + chevron, un clic ouvre la
   * vue secondaire Notes de travail (voir renderWorkingNotesPanel). Ne
   * lit ni n'affiche le contenu de `notes` ici — seul un aperçu de
   * navigation, exactement comme une note de dossier. */
  renderWorkingNotesRow(container: HTMLElement): void {
    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head feuillets-clickable" });

    const iconSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(iconSpan, getNotesSectionIcon("notes"));

    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(t("notes.section.workingNotes"));

    const chevronSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    chevronSpan.setAttr("style", "margin-left: auto;");
    setIcon(chevronSpan, "chevron-right");

    head.addEventListener("click", () => {
      this.notesPage = "notes-and-annotations";
      void this.render();
    });
  }

  /** Vue secondaire Notes de travail — même barre de retour que celle des
   * notes de dossier (`feuillets-notes-back-bar`/`feuillets-back-btn`,
   * même libellé « Retour au feuillet ») et même composant de champ que
   * l'ancien affichage direct (renderCollapsibleTextarea, propriété
   * frontmatter `notes` inchangée). Le Retour ferme seulement CETTE page
   * (`notesPage = "home"`) : si une note de dossier était consultée
   * (`viewedFile`), on y retombe, et son propre bouton Retour ramène
   * ensuite au feuillet. */
  renderWorkingNotesPanel(container: HTMLElement, file: TFile, fm: NotesFrontmatter): void {
    const backBar = container.createDiv({ cls: "feuillets-notes-back-bar" });
    const backBtn = backBar.createEl("button", {
      cls: "feuillets-back-btn",
      text: ` ${t("notes.backToSheet")}`
    });
    const iconSpan = backBtn.createSpan({ cls: "feuillets-back-icon" });
    setIcon(iconSpan, "arrow-left");
    backBtn.prepend(iconSpan);
    backBtn.addEventListener("click", () => {
      this.notesPage = "home";
      void this.render();
    });

    this.renderCollapsibleTextarea(container, t("notes.section.workingNotes"), "notes", file, fm, t("notes.section.notesPlaceholder"), 8);
  }

  renderCollapsibleTextarea(container: HTMLElement, label: string, key: NotesSectionKey, file: TFile, fm: NotesFrontmatter, placeholder: string, rows: number): void {
    const S = this.plugin.settings;
    const collapseKey = `notes:field:${key}`;
    const collapsed = !!S.collapsed[collapseKey];

    const section = container.createDiv({ cls: "feuillets-notes-section" });
    const head = section.createDiv({ cls: "feuillets-notes-section-head" });

    const iconSpan = head.createSpan({ cls: "feuillets-notes-section-icon" });
    setIcon(iconSpan, getNotesSectionIcon(key));

    head.createSpan({ cls: "feuillets-notes-section-title" }).setText(label);

    head.addEventListener("click", () => {
      void (async () => {
        if (collapsed) delete S.collapsed[collapseKey];
        else S.collapsed[collapseKey] = true;
        await this.plugin.saveSettings();
        void this.render();
      })();
    });

    if (collapsed) return;

    const list = section.createDiv({ cls: "feuillets-notes-field-container" });
    const currentVal = typeof fm[key] === "string" ? fm[key] : "";

    const textEl = list.createDiv({
      cls: "feuillets-flat-text-cell" + (currentVal ? "" : " is-empty"),
      text: currentVal || placeholder,
    });
    textEl.setAttr("style", "white-space: pre-wrap; min-height: 24px; cursor: pointer; padding: 4px 8px; border-radius: var(--radius-s);");

    textEl.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation();
      textEl.hide();

      const ta = list.createEl("textarea", {
        cls: "feuillets-flat-textarea feuillets-autosize",
        attr: { placeholder, rows: String(rows) }
      });
      ta.value = currentVal;
      ta.focus();

      ta.style.removeProperty("height");
      ta.style.height = ta.scrollHeight + "px";

      const saveAndExit = async () => {
        if (ta.parentNode) {
          const newVal = ta.value.trim();
          if (newVal !== (fm[key] || "")) {
            await this.app.fileManager.processFrontMatter(file, (x: Record<string, unknown>) => {
              if (newVal) x[key] = newVal;
              else delete x[key];
            });
            textEl.setText(newVal || placeholder);
            if (newVal) textEl.removeClass("is-empty");
            else textEl.addClass("is-empty");
          }
          ta.remove();
          textEl.show();
        }
      };

      ta.addEventListener("blur", () => { void saveAndExit(); });
      ta.addEventListener("keydown", (ev: KeyboardEvent) => {
        if (ev.key === "Escape" || (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey))) {
          ta.blur();
        }
      });
    });
  }
}
