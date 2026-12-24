import { Notice, Setting, setIcon, setTooltip, type App, type TFile, type TFolder } from "obsidian";
import { t, getLocale } from "../i18n/index.js";
import { detectProjectStructureLocale } from "../services/folder-structure.js";
import { projectCreationNames } from "../i18n/project-creation.js";
import {
  currentExportDerivation,
  rememberExportDerivation,
  type ContentDerivationSelection,
  type ExportWorkflowPlugin,
} from "../services/export-workflow.js";
import { FirstPagePanel, type FirstPagePanelPlugin } from "./first-page-panel.js";
import { FrontMatterPanel, type FrontMatterPanelPlugin } from "./front-matter-panel.js";
import { ContentsPanel, type ContentsPanelPlugin } from "./contents-panel.js";
import { TablesPanel, type TablesPanelPlugin } from "./tables-panel.js";
import { BibliographyPanel, type BibliographyPanelPlugin } from "./bibliography-panel.js";
import { AnnexesPanel, type AnnexesPanelPlugin } from "./annexes-panel.js";
import { LayoutEditor, type LayoutEditorPlugin } from "./layout-editor.js";
import { CompileSelectionModal, manuscriptBodyFiles } from "./selection-modals.js";
import { ConfirmModal } from "./basic-modals.js";
import { ContentVariantModal, contentVariantErrorNoticeKey } from "./content-variant-modal.js";
import { ContentExtractionModal, contentExtractionErrorNoticeKey } from "./content-extraction-modal.js";
import { ContentCollectionModal, contentCollectionErrorNoticeKey } from "./content-collection-modal.js";
import {
  ContentVariantsFileCorruptedError,
  createContentVariant,
  deleteContentVariant,
  loadContentVariants,
  selectContentVariant,
  updateContentVariant,
  type ContentVariant,
  type ContentVariantsStore,
} from "../services/content-variants.js";
import {
  ContentExtractionsFileCorruptedError,
  createContentExtraction,
  deleteContentExtraction,
  loadContentExtractions,
  updateContentExtraction,
  type ContentExtraction,
} from "../services/content-extractions.js";
import {
  ContentCollectionsFileCorruptedError,
  createContentCollection,
  deleteContentCollection,
  loadContentCollections,
  updateContentCollection,
  type ContentCollection,
} from "../services/content-collections.js";
import type { DefaultSettings } from "../default-settings.js";
import { SEMANTIC_ROLES, type SemanticRole } from "../utils/semantic-roles.js";
import {
  createCompositionBinding,
  type CentralPreviewRefresher,
  type OuvrageCompositionBinding,
} from "../services/ouvrage-composition.js";

/* Même intersection que FeuilletsSettingTab (settings/feuillets-setting-tab.ts) :
   `FeuilletsSettings` n'expose qu'une partie des clés, DEFAULT_SETTINGS reste la
   référence exhaustive — les réglages déplacés ici (§20) lisent et écrivent
   EXACTEMENT les mêmes propriétés qu'avant, sur le même objet. */
type CompositionSettings = FeuilletsSettings & DefaultSettings;

/** Dernier lot UX avant 2.5, §3 : plus de navigation permanente à quatre
 * colonnes (Contenu/Structure/Notes/Informations) — Composition devient une
 * page-sommaire unique et compacte, avec des SOUS-PAGES pour les entrées qui
 * réclament plusieurs contrôles (même principe que le panneau Projet :
 * sommaire compact → sous-page → retour). "Notes" (une seule case à cocher)
 * et "Informations" (doublon de Première page/métadonnées projet, §4)
 * disparaissent en tant que rubriques séparées.
 * Passe ergonomique finale : trois groupes (AVANT, MANUSCRIT, APRÈS) avec
 * sous-pages respectant l'ordre de compilation réel. */
export type CompositionSection = "summary" | "firstPage" | "frontMatter" | "publication" | "structure";

export type EditionCompositionContentPlugin = FirstPagePanelPlugin
  & FrontMatterPanelPlugin
  & ContentsPanelPlugin
  & TablesPanelPlugin
  & BibliographyPanelPlugin
  & AnnexesPanelPlugin
  & LayoutEditorPlugin
  & {
    /* Volontairement `FeuilletsSettings`, PAS `CompositionSettings` : ce
       type est intersecté dans BoardViewPlugin (board-view.ts), et une
       narrower `settings` ici rétrécirait `boardMode`/`progressFilter`/etc.
       pour TOUT le Tableau. Les accesseurs internes castent ponctuellement
       `as CompositionSettings` (voir plus bas), exactement comme faisait
       l'ancienne EditionCompositionView. */
    settings: FeuilletsSettings;
    getProjectFolder(): TFolder | null;
    saveSettings(): Promise<void>;
    unitLabel(): string;
    unitLabelPlural(): string;
    /** Rafraîchit UNIQUEMENT le Binder — jamais la surface Composition
     * elle-même (§9 : bug de perte de focus dans Structure, voir main.ts). */
    refreshBinderViews(): void;
    fmOf(file: TFile): { compile?: boolean };
    shortTitleFor(file: TFile): string;
    renderAllViews(force: boolean): void;
    /** LOT 5B — racine éditoriale de la portée RÉELLEMENT AFFICHÉE (WARPI ou
     * un ouvrage) : source unique du binding de composition transmis aux
     * six panneaux — voir main.ts editorialRootForComposition(). */
    editorialRootForComposition(): TFolder | null;
    getCentralPreviewView?(): CentralPreviewRefresher | null;
    activeExportDerivation?: ExportWorkflowPlugin["activeExportDerivation"];
  };

export type EditionCompositionContentOptions = {
  /** Notifié après chaque sauvegarde réussie de l'un des panneaux montés
   * (Première page, Pages liminaires, Sommaire/Table des matières, Tables,
   * Bibliographie, Annexes) — transmis tel quel au `onPresentationChanged`
   * de chacun (même contrat qu'ExportPanel). Permet à l'espace central
   * Édition de rafraîchir le Preview lié sans dupliquer la logique de
   * sauvegarde de chaque panneau. */
  onChange?: () => void | Promise<void>;
  /** Sidebar embedded uniquement — notifié à chaque changement de section :
   * `isRoot` ne vaut true que sur le sommaire principal ("summary"). Le
   * parent (SidebarFeuilletsView) ne retient QUE cette racine pour décider
   * d'afficher ou non son « Retour à Édition » : aucun état partagé, aucune
   * donnée, aucun déclenchement de leaf. */
  onNavigationRootChange?: (isRoot: boolean) => void;
  /** Section initiale facultative (ex. ouverture directe sur « Publication »). */
  initialSection?: CompositionSection;
};

/** Sous-section "Composition de l'ouvrage" de l'espace central Édition —
 * micro-correctif « ne plus embarquer d'ItemView dans BoardView » : composant
 * DOM PUR, sans View ni ItemView ni WorkspaceLeaf, monté directement dans la
 * surface centrale d'EditionWorkspaceContent (elle-même déjà montée dans la
 * leaf du Tableau). Réutilise exactement les panneaux déjà partagés :
 * FirstPagePanel, FrontMatterPanel, ContentsPanel, TablesPanel,
 * BibliographyPanel, AnnexesPanel, et — pour la présentation de la première
 * page — LayoutEditor.renderStandaloneFirstPage() (même gabarit
 * ExportTemplateV2, même TitlePageMiniature que Mise en page) : aucun
 * nouveau moteur, aucune seconde source de vérité, seul l'emplacement du
 * code (et sa présentation en sommaire + sous-pages) change. */
export class EditionCompositionContent {
  private firstPagePanel: FirstPagePanel | null = null;
  private frontMatterPanel: FrontMatterPanel | null = null;
  private contentsPanel: ContentsPanel | null = null;
  private tablesPanel: TablesPanel | null = null;
  private bibliographyPanel: BibliographyPanel | null = null;
  private annexesPanel: AnnexesPanel | null = null;
  private layoutEditor: LayoutEditor | null = null;
  private onChangeOpt: (() => void | Promise<void>) | undefined;
  private onNavigationRootChangeOpt: ((isRoot: boolean) => void) | undefined;
  private selectedSection: CompositionSection = "summary";
  private bodyEl: HTMLElement | null = null;
  private presetsEl: HTMLElement | null = null;
  private presetAddButton: HTMLButtonElement | null = null;
  private presetControls = new Map<keyof OuvrageCompositionConfig, HTMLInputElement>();
  /** Rendu de la sous-page/sommaire courant en cours — exposé pour que les
   * tests puissent l'attendre après un `navigateTo()` fire-and-forget (comme
   * un clic réel sur une ligne-résumé), même contrat que
   * EditionWorkspaceContent.modeRenderPromise. Aucun rôle fonctionnel :
   * jamais lu par le reste du plugin. */
  renderPromise: Promise<void> = Promise.resolve();
  /** LOT 5B — SOURCE UNIQUE de la composition affichée, reconstruit au
   * début de chaque renderBody() (une seule fois par rendu, jamais une
   * résolution séparée par champ ni par panneau) — voir refreshBinding(). */
  private binding: OuvrageCompositionBinding | null = null;
  /** Racine éditoriale correspondant à `binding` — nécessaire aux panneaux
   * qui résolvent un DOSSIER (Pages liminaires, Annexes), pas seulement une
   * valeur de composition. */
  private editorialRoot: TFolder | null = null;
  /** RECTIFICATION UI LOT 5B — bloc de contexte unique (Projet/Ouvrage +
   * portée héritée ou personnalisée), posé une seule fois par render() en
   * dehors de `bodyEl` : reste visible dans toutes les sous-pages sans
   * jamais être recopié dans un panneau, et se recontente à chaque
   * renderBody() (voir renderContextBlock()), jamais par sous-page. */
  private contextEl: HTMLElement | null = null;

  constructor(
    private app: App,
    private plugin: EditionCompositionContentPlugin,
    private container: HTMLElement,
    opts: EditionCompositionContentOptions = {},
  ) {
    this.onChangeOpt = opts.onChange;
    this.onNavigationRootChangeOpt = opts.onNavigationRootChange;
    this.selectedSection = opts.initialSection ?? "summary";
  }

  /** Réattache le composant à un nouveau conteneur — l'hôte reconstruit son
   * DOM à chaque rendu, l'instance et la sous-page courante survivent. */
  attach(container: HTMLElement): void {
    this.container = container;
  }

  async render(): Promise<void> {
    const container = this.container;
    container.empty();
    container.addClass("feuillets-edition-composition-container");
    this.contextEl = container.createDiv({ cls: "feuillets-composition-context" });
    this.bodyEl = container.createDiv({ cls: "feuillets-composition-body" });
    await this.renderBody();
  }

  /** Reconstruit UNIQUEMENT le corps (sommaire ou sous-page) — jamais tout
   * `render()` : conserve la classe/le conteneur posés une fois par
   * render(), pour que les rafraîchissements internes (navigation entre
   * sommaire et sous-page, sauvegarde d'un champ) ne fassent jamais
   * reconstruire l'hôte (EditionWorkspaceContent) qui, lui, ne reconstruit
   * ce composant qu'au changement d'onglet Édition. */
  /** Reconstruit le binding depuis la portée RÉELLEMENT AFFICHÉE — appelé
   * une seule fois au début de chaque renderBody(), jamais recalculé
   * séparément par les 16 contrôles ni par les six panneaux. */
  private refreshBinding(): void {
    const globalRoot = this.plugin.getProjectFolder();
    this.editorialRoot = globalRoot ? (this.plugin.editorialRootForComposition() ?? globalRoot) : null;
    this.binding = globalRoot && this.editorialRoot
      ? createCompositionBinding(this.plugin, globalRoot, this.editorialRoot)
      : null;
  }

  /** RECTIFICATION UI LOT 5B — un unique bloc de contexte, hors de `body`
   * (jamais vidé par les sous-pages), reconstruit à chaque renderBody()
   * depuis `this.binding` : rend toujours visible si la Composition
   * affichée est celle du projet global ou d'un ouvrage, et si l'ouvrage
   * hérite encore du projet. Aucun panneau ne recopie ce bloc — voir
   * refreshBinding() ci-dessus pour la source unique du binding. */
  private renderContextBlock(): void {
    const contextEl = this.contextEl;
    if (!contextEl) return;
    const globalRoot = this.plugin.getProjectFolder();
    const binding = this.binding;
    const editorialRoot = this.editorialRoot;
    const context = JSON.stringify([globalRoot?.path, editorialRoot?.path, binding?.isInherited, getLocale()]);
    if (contextEl.getAttribute("data-composition-context") === context) return;
    contextEl.setAttribute("data-composition-context", context);
    contextEl.empty();
    if (!globalRoot || !binding || !editorialRoot) return;

    const row = contextEl.createDiv({ cls: "feuillets-properties-row feuillets-edition-row" });
    row.createSpan({
      cls: "feuillets-properties-key",
      text: binding.isOuvrage
        ? t("compositionSummary.contextOuvrage", { name: editorialRoot.name })
        : t("compositionSummary.contextProject", { name: globalRoot.name }),
    });
    row.createSpan({
      cls: "feuillets-edition-count",
      text: !binding.isOuvrage
        ? t("compositionSummary.contextProjectSettings")
        : binding.isInherited
          ? t("compositionSummary.contextInherited", { name: globalRoot.name })
          : t("compositionSummary.contextCustom"),
    });

    /* CAS 3 uniquement : un ouvrage avec composition locale — jamais WARPI,
       jamais un ouvrage déjà hérité (rien à réinitialiser). Même bouton
       que l'ancien emplacement (renderSummary) : simplement déplacé ici
       pour rester visible depuis n'importe quelle sous-page. */
    if (binding.isOuvrage && !binding.isInherited) {
      const reset = contextEl.createDiv({ cls: "feuillets-properties-row feuillets-edition-row" });
      const button = reset.createEl("button", { text: t("compositionSummary.useProjectSettings") });
      button.addEventListener("click", () => this.resetCompositionToProject());
    }
  }

  private async renderBody(): Promise<void> {
    this.refreshBinding();
    this.renderContextBlock();
    const body = this.bodyEl;
    if (!body) return;
    body.empty();
    this.presetsEl = null;
    this.presetAddButton = null;
    this.presetControls.clear();

    if (this.selectedSection !== "summary") {
      this.renderSubpageHeader(body, this.subpageTitle(this.selectedSection));
    }

    const renderPromise =
      this.selectedSection === "summary" ? this.renderSummary(body)
      : this.selectedSection === "publication" ? this.renderPublicationSubpage(body)
      : this.selectedSection === "firstPage" ? this.renderFirstPageSubpage(body)
      : this.selectedSection === "frontMatter" ? this.renderFrontMatterSubpage(body)
      : this.renderStructureSubpage(body);

    /* Le parent (sidebar embedded) ne veut savoir QUE si le composant est
       sur sa page racine (sommaire) — « Édition » n'est rendu que
       dans ce cas seul (voir SidebarFeuilletsView). */
    if (this.onNavigationRootChangeOpt) this.onNavigationRootChangeOpt(this.selectedSection === "summary");

    return renderPromise;
  }

  private subpageTitle(section: CompositionSection): string {
    if (section === "publication") return t("compositionSummary.publicationRow");
    if (section === "firstPage") return t("preview.export.firstPage");
    if (section === "frontMatter") return t("frontMatter.sectionTitle");
    if (section === "structure") return t("compositionSummary.structureRow");
    return "";
  }

  /** En-tête de sous-page — barre de retour canonique (`arrow-left` + libellé
   * court « Composition ») puis titre de sous-page. */
  private renderSubpageHeader(parent: HTMLElement, title: string): void {
    const header = parent.createDiv({ cls: "feuillets-composition-subpage-header" });
    const backBar = header.createDiv({ cls: "feuillets-notes-back-bar" });
    const back = backBar.createEl("button", { type: "button", cls: "feuillets-back-btn feuillets-composition-back" });
    const backIcon = back.createSpan({ cls: "feuillets-back-icon", attr: { "aria-hidden": "true" } });
    setIcon(backIcon, "arrow-left");
    const backText = t("compositionSummary.backToComposition");
    back.createSpan({ text: backText });
    back.setAttribute("aria-label", backText);
    back.addEventListener("click", () => void this.navigateTo("summary"));
    header.createDiv({ cls: "feuillets-composition-subpage-title", text: title });
  }

  private async navigateTo(section: CompositionSection): Promise<void> {
    this.selectedSection = section;
    this.renderPromise = this.renderBody();
    await this.renderPromise;
  }

  /* ============================ Sommaire ================================ */

  /** Sommaire aplati de Composition : les trois groupes Avant le manuscrit,
   * Le manuscrit et Après le manuscrit sont directement accessibles sur la
   * page racine, sans niveau intermédiaire supplémentaire. */
  private async renderSummary(body: HTMLElement): Promise<void> {
    this.groupLabel(body, t("compositionSummary.beforeManuscript"));
    this.renderSummaryRow(body, t("preview.export.firstPage"), this.firstPageStatusLabel(), () => void this.navigateTo("firstPage"));
    this.renderSummaryRow(body, t("frontMatter.sectionTitle"), null, () => void this.navigateTo("frontMatter"));
    if (this.binding) {
      const contentsEl = body.createDiv({ cls: "feuillets-composition-inline-toggle" });
      this.contentsPanel = new ContentsPanel(this.app, this.plugin, contentsEl, this.binding, this.panelCallbacks());
      await this.contentsPanel.renderSummary();

      const tablesEl = body.createDiv({ cls: "feuillets-composition-inline-toggle" });
      this.tablesPanel = new TablesPanel(this.app, this.plugin, tablesEl, this.binding, this.panelCallbacks());
      await this.tablesPanel.render();
    }

    this.groupLabel(body, t("compositionSummary.theManuscript"));
    this.renderManuscriptContentRow(body);
    const publicationStatus = await this.publicationSummaryStatus();
    this.renderSummaryRow(body, t("compositionSummary.publicationRow"), publicationStatus, () => void this.navigateTo("publication"));
    this.renderSummaryRow(body, t("compositionSummary.structureRow"), null, () => void this.navigateTo("structure"));

    this.groupLabel(body, t("compositionSummary.afterManuscript"));
    if (this.binding && this.editorialRoot) {
      const tocEl = body.createDiv({ cls: "feuillets-composition-inline-toggle" });
      this.contentsPanel = new ContentsPanel(this.app, this.plugin, tocEl, this.binding, this.panelCallbacks());
      await this.contentsPanel.renderTableOfContents();

      const bibliographyEl = body.createDiv({ cls: "feuillets-composition-inline-toggle" });
      this.bibliographyPanel = new BibliographyPanel(this.app, this.plugin, bibliographyEl, this.binding, this.panelCallbacks(), this.editorialRoot);
      await this.bibliographyPanel.render();

      const annexesEl = body.createDiv({ cls: "feuillets-composition-inline-toggle" });
      this.annexesPanel = new AnnexesPanel(this.app, this.plugin, annexesEl, this.binding, this.editorialRoot, this.panelCallbacks());
      await this.annexesPanel.render();
    }
  }

  private async publicationSummaryStatus(): Promise<string | null> {
    const parts: string[] = [];
    try {
      const store = await loadContentVariants(this.app, this.plugin.settings, this.editorialRoot);
      const selected = store.variants.find((variant) => variant.id === store.selectedVariantId);
      if (selected) parts.push(selected.name);
    } catch (error) {
      if (!(error instanceof ContentVariantsFileCorruptedError)) throw error;
      parts.push(t("contentVariants.errorStatus"));
    }

    const derivation = currentExportDerivation(this.plugin, this.editorialRoot?.path);
    if (derivation.kind === "extraction") {
      try {
        const store = await loadContentExtractions(this.app, this.plugin.settings, this.editorialRoot);
        const item = store.extractions.find((entry) => entry.id === derivation.id);
        parts.push(item ? item.name : t("contentVariants.errorStatus"));
      } catch (error) {
        if (!(error instanceof ContentExtractionsFileCorruptedError)) throw error;
        parts.push(t("contentVariants.errorStatus"));
      }
    } else if (derivation.kind === "collection") {
      try {
        const store = await loadContentCollections(this.app, this.plugin.settings, this.editorialRoot);
        const item = store.collections.find((entry) => entry.id === derivation.id);
        parts.push(item ? item.name : t("contentVariants.errorStatus"));
      } catch (error) {
        if (!(error instanceof ContentCollectionsFileCorruptedError)) throw error;
        parts.push(t("contentVariants.errorStatus"));
      }
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }

  /** `this.renderPromise` doit être réassigné de façon SYNCHRONE dès le
   * clic (même contrat que navigateTo()/EditionWorkspaceContent.setMode) —
   * jamais après un premier `await`, sans quoi un appelant qui lit
   * `renderPromise` juste après le clic obtiendrait encore l'ancienne
   * promesse, déjà résolue, et n'attendrait pas le nouveau rendu. */
  private resetCompositionToProject(): void {
    this.renderPromise = this.runResetCompositionToProject();
  }

  private async runResetCompositionToProject(): Promise<void> {
    await this.binding?.resetToProject();
    await this.onChangeOpt?.();
    await this.renderBody();
  }

  /** Statut affiché sur la ligne-résumé "Première page" — recalculé via un
   * FirstPagePanel jetable (`statusLabel()` ne touche jamais le conteneur,
   * aucun DOM n'est donc requis ni monté ici) : même logique que la
   * sous-page, aucune duplication. */
  private firstPageStatusLabel(): string {
    return new FirstPagePanel(this.app, this.plugin, null as unknown as HTMLElement, this.panelCallbacks(), this.editorialRoot).statusLabel();
  }

  /** Ligne-résumé compacte ouvrant une sous-page — GRAMMAIRE « PAGE DE
   * NAVIGATION » : LABEL | STATUS OPTIONNEL | CHEVRON sur UNE SEULE LIGNE
   * (`.feuillets-project-row` est un flex aligné au centre, statut et chevron
   * sont des frères du label — jamais une valeur renvoyée à la ligne) — même
   * grammaire que "Contenu du manuscrit" (`feuillets-project-row`/chevron),
   * jamais d'accordéon ouvert au milieu du sommaire. */
  private renderSummaryRow(parent: HTMLElement, label: string, status: string | null, onActivate: () => void): void {
    const row = parent.createDiv({ cls: "feuillets-project-row feuillets-edition-action-row" });
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.createSpan({ cls: "feuillets-project-row-label", text: label });
    const actions = row.createDiv({ cls: "feuillets-project-row-actions" });
    if (status) actions.createSpan({ cls: "feuillets-edition-count", text: status });
    const chevron = actions.createSpan({ cls: "feuillets-edition-row-chevron", attr: { "aria-hidden": "true" } });
    setIcon(chevron, "chevron-right");
    row.addEventListener("click", onActivate);
    row.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onActivate(); }
    });
  }

  private renderManuscriptContentRow(parent: HTMLElement): void {
    const label = t("compositionSummary.manuscriptContent");
    const root = this.editorialRoot ?? this.plugin.getProjectFolder();
    const files = manuscriptBodyFiles(this.app, this.plugin.settings, root);
    const included = files.filter((file) => this.plugin.fmOf(file).compile !== false).length;
    this.renderSummaryRow(parent, label, `${included}/${files.length}`, () => {
      new CompileSelectionModal(this.app, this.plugin, this.editorialRoot).open();
    });
  }

  /* ============================ Sous-pages =============================== */

  /** Sous-page unifiée « Publication » : regroupe les sélecteurs actifs
   * (variante active + contenu produit) et les trois mécanismes existants
   * (Variantes, Extractions, Collections) sans changer leur modèle de données
   * ni leurs modales. */
  private async renderPublicationSubpage(body: HTMLElement): Promise<void> {
    const variantsResult = await loadContentVariants(this.app, this.plugin.settings, this.editorialRoot)
      .then((store) => ({ store, corrupted: false }))
      .catch((error: unknown) => {
        if (!(error instanceof ContentVariantsFileCorruptedError)) throw error;
        return { store: null, corrupted: true };
      });
    const extractionsResult = await loadContentExtractions(this.app, this.plugin.settings, this.editorialRoot)
      .then((store) => ({ store, corrupted: false }))
      .catch((error: unknown) => {
        if (!(error instanceof ContentExtractionsFileCorruptedError)) throw error;
        return { store: null, corrupted: true };
      });
    const collectionsResult = await loadContentCollections(this.app, this.plugin.settings, this.editorialRoot)
      .then((store) => ({ store, corrupted: false }))
      .catch((error: unknown) => {
        if (!(error instanceof ContentCollectionsFileCorruptedError)) throw error;
        return { store: null, corrupted: true };
      });

    const variantsStore = variantsResult.store;
    const extractions = extractionsResult.store?.extractions || [];
    const collections = collectionsResult.store?.collections || [];
    const activeDerivation = currentExportDerivation(this.plugin, this.editorialRoot?.path);
    const extractionUnavailable = activeDerivation.kind === "extraction"
      && !extractionsResult.corrupted
      && !extractions.some((item) => item.id === activeDerivation.id);
    const collectionUnavailable = activeDerivation.kind === "collection"
      && !collectionsResult.corrupted
      && !collections.some((item) => item.id === activeDerivation.id);

    // 1. Sélecteurs actifs (Variante active + Contenu produit)
    const hasVariantOptions = !variantsResult.corrupted && !!variantsStore && variantsStore.variants.length > 0;
    const hasDerivationOptions = extractions.length > 0 || collections.length > 0
      || (activeDerivation.kind === "extraction" && (extractionsResult.corrupted || extractionUnavailable))
      || (activeDerivation.kind === "collection" && (collectionsResult.corrupted || collectionUnavailable));

    if (hasVariantOptions || hasDerivationOptions) {
      const activeSection = body.createDiv({ cls: "feuillets-publication-active-section" });
      if (hasVariantOptions && variantsStore) {
        new Setting(activeSection)
          .setName(t("publication.activeVariant"))
          .setClass("feuillets-setting-compact")
          .addDropdown((dropdown) => {
            dropdown.addOption("", t("contentVariants.none"));
            for (const variant of variantsStore.variants) dropdown.addOption(variant.id, variant.name);
            dropdown.setValue(variantsStore.selectedVariantId || "");
            dropdown.selectEl?.setAttribute("aria-label", t("publication.activeVariant"));
            dropdown.onChange((value) => {
              this.renderPromise = this.changeSelectedVariant(value || null);
            });
          });
      }
      if (hasDerivationOptions) {
        new Setting(activeSection)
          .setName(t("contentDerivation.select"))
          .setClass("feuillets-setting-compact")
          .addDropdown((dropdown) => {
            dropdown.addOption("full", t("contentDerivation.fullDocument"));
            for (const extraction of extractions) {
              dropdown.addOption(`extraction:${extraction.id}`, `${t("contentDerivation.extractionPrefix")} ${extraction.name}`);
            }
            if (activeDerivation.kind === "extraction" && (extractionsResult.corrupted || extractionUnavailable)) {
              dropdown.addOption(`extraction:${activeDerivation.id}`, `${t("contentDerivation.extractionPrefix")} ${t("contentDerivation.unavailableExtraction")}`);
            }
            for (const collection of collections) {
              dropdown.addOption(`collection:${collection.id}`, `${t("contentDerivation.collectionPrefix")} ${collection.name}`);
            }
            if (activeDerivation.kind === "collection" && (collectionsResult.corrupted || collectionUnavailable)) {
              dropdown.addOption(`collection:${activeDerivation.id}`, `${t("contentDerivation.collectionPrefix")} ${t("contentDerivation.unavailableCollection")}`);
            }
            const currentVal = activeDerivation.kind === "full" ? "full" : `${activeDerivation.kind}:${activeDerivation.id}`;
            dropdown.setValue(currentVal);
            dropdown.selectEl?.setAttribute("aria-label", t("contentDerivation.select"));
            dropdown.onChange((value) => {
              this.renderPromise = this.changeSelectedDerivation(this.derivationFromValue(value));
            });
          });
      }
    }

    // 2. Variantes de contenu
    const variantsSection = body.createDiv({ cls: "feuillets-publication-section" });
    this.groupLabel(variantsSection, t("contentVariants.title"));
    variantsSection.createDiv({ cls: "feuillets-notes-sub feuillets-content-variants-hint", text: t("contentVariants.optionalHint") });
    if (variantsResult.corrupted || !variantsStore) {
      variantsSection.createDiv({ cls: "feuillets-content-variants-error", text: t("contentVariants.invalidFile") });
    } else {
      const list = variantsSection.createDiv({ cls: "feuillets-content-entry-list" });
      this.renderVariantList(list, variantsStore);
      const add = variantsSection.createEl("button", { type: "button", text: t("contentVariants.newVariant"), cls: "feuillets-content-variant-add" });
      add.addEventListener("click", () => this.openVariantModal(null));
    }

    // 3. Extractions de contenu
    const extractionsSection = body.createDiv({ cls: "feuillets-publication-section" });
    this.groupLabel(extractionsSection, t("contentExtractions.title"));
    extractionsSection.createDiv({ cls: "feuillets-notes-sub feuillets-content-extractions-hint", text: t("contentExtractions.optionalHint") });
    if (extractionsResult.corrupted) {
      extractionsSection.createDiv({ cls: "feuillets-content-extractions-error", text: t("contentExtractions.invalidFile") });
    } else {
      const list = extractionsSection.createDiv({ cls: "feuillets-content-entry-list" });
      if (extractions.length === 0) this.renderContentEmptyState(list, t("contentExtractions.empty"), "feuillets-content-extractions-empty");
      const activeExtractionId = activeDerivation.kind === "extraction" ? activeDerivation.id : null;
      for (const extraction of extractions) this.renderExtractionRow(list, extraction, activeExtractionId);
      const add = extractionsSection.createEl("button", { type: "button", text: t("contentExtractions.newExtraction"), cls: "feuillets-content-extraction-add" });
      add.addEventListener("click", () => this.openExtractionModal(null));
    }

    // 4. Collections de contenu
    const collectionsSection = body.createDiv({ cls: "feuillets-publication-section" });
    this.groupLabel(collectionsSection, t("contentCollections.title"));
    collectionsSection.createDiv({ cls: "feuillets-notes-sub feuillets-content-collections-hint", text: t("contentCollections.optionalHint") });
    if (collectionsResult.corrupted) {
      collectionsSection.createDiv({ cls: "feuillets-content-collections-error", text: t("contentCollections.invalidFile") });
    } else {
      const list = collectionsSection.createDiv({ cls: "feuillets-content-entry-list" });
      if (collections.length === 0) this.renderContentEmptyState(list, t("contentCollections.empty"), "feuillets-content-collections-empty");
      const activeCollectionId = activeDerivation.kind === "collection" ? activeDerivation.id : null;
      for (const collection of collections) this.renderCollectionRow(list, collection, activeCollectionId);
      const add = collectionsSection.createEl("button", { type: "button", text: t("contentCollections.newCollection"), cls: "feuillets-content-collection-add" });
      add.addEventListener("click", () => this.openCollectionModal(null));
    }
  }

  private derivationFromValue(value: string): ContentDerivationSelection {
    if (value.startsWith("extraction:")) return { kind: "extraction", id: value.slice("extraction:".length) };
    if (value.startsWith("collection:")) return { kind: "collection", id: value.slice("collection:".length) };
    return { kind: "full" };
  }

  private async changeSelectedDerivation(selection: ContentDerivationSelection): Promise<void> {
    rememberExportDerivation(this.plugin, selection, this.editorialRoot?.path);
    const activeId = selection.kind === "full" ? null : `${selection.kind}:${selection.id}`;
    const rows = this.bodyEl?.querySelectorAll(".feuillets-content-item") || [];
    for (const row of Array.from(rows)) {
      const derivationId = row.getAttribute("data-content-derivation-id");
      if (!derivationId) continue;
      const isSelected = derivationId === activeId;
      row.toggleClass("feuillets-content-item-selected", isSelected);
      const state = row.querySelector(".feuillets-content-entry-state");
      const main = row.querySelector(".feuillets-content-entry-main") || row;
      if (isSelected && !state) main.createSpan({ cls: "feuillets-content-entry-state", text: t("contentVariants.selected") });
      if (!isSelected && state) state.remove();
    }
    await this.notifyPublicationChanged();
  }

  private async notifyPublicationChanged(): Promise<void> {
    await this.plugin.getCentralPreviewView?.()?.refreshPreview();
    await this.onChangeOpt?.();
  }

  private renderContentEmptyState(parent: HTMLElement, text: string, cls = "feuillets-content-empty"): void {
    const empty = parent.createDiv({ cls: `feuillets-content-empty-state ${cls}` });
    empty.createDiv({ cls: "feuillets-content-empty-title", text });
    empty.createDiv({ cls: "feuillets-content-empty-description", text: t("contentDerivation.emptyDescription") });
  }

  private roleSummary(roles: SemanticRole[]): string {
    const labels = roles.map((role) => t(`contentVariants.roles.${role}`));
    if (labels.length <= 3) return labels.join(", ") || t("contentDerivation.noRoles");
    return t("contentDerivation.rolesCount", { count: String(labels.length) });
  }

  private roleNamesSummary(roles: SemanticRole[]): string {
    const labels = roles.map((role) => t(`contentVariants.roles.${role}`));
    if (labels.length <= 3) return labels.join(" · ") || t("contentDerivation.noRoles");
    return `${labels.slice(0, 3).join(" · ")} · +${labels.length - 3}`;
  }

  private renderVariantList(parent: HTMLElement, store: ContentVariantsStore): void {
    parent.empty();
    if (store.variants.length === 0) {
      this.renderContentEmptyState(parent, t("contentVariants.empty"), "feuillets-content-variants-empty");
      return;
    }
    for (const variant of store.variants) this.renderVariantRow(parent, variant, store.selectedVariantId);
  }

  private renderCollectionRow(parent: HTMLElement, collection: ContentCollection, activeCollectionId: string | null): void {
    const isSelected = collection.id === activeCollectionId;
    const row = parent.createDiv({ cls: `feuillets-content-item${isSelected ? " feuillets-content-item-selected" : ""}` });
    row.setAttribute("data-content-derivation-id", `collection:${collection.id}`);
    const content = row.createDiv({ cls: "feuillets-content-entry-main" });
    const name = content.createDiv({ cls: "feuillets-content-item-name", text: collection.name });
    name.setAttribute("title", collection.name);
    content.createDiv({ cls: "feuillets-content-item-summary", text: this.roleNamesSummary(collection.roles) });
    if (isSelected) content.createSpan({ cls: "feuillets-content-entry-state", text: t("contentVariants.selected") });
    const actions = row.createDiv({ cls: "feuillets-content-item-actions" });
    const edit = actions.createEl("button", { type: "button", text: t("contentCollections.edit") });
    edit.addEventListener("click", (event) => { event.stopPropagation(); this.openCollectionModal(collection); });
    const remove = actions.createEl("button", { type: "button", text: t("contentCollections.delete") });
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      new ConfirmModal(this.app, t("contentCollections.deleteTitle"), t("contentCollections.deleteMessage", { name: collection.name }), t("contentCollections.delete"),
        () => this.removeCollection(collection.id)).open();
    });
  }

  private openCollectionModal(collection: ContentCollection | null): void {
    new ContentCollectionModal(this.app, collection, async (draft) => {
      if (collection) await updateContentCollection(this.app, this.plugin.settings, collection.id, draft, this.editorialRoot);
      else await createContentCollection(this.app, this.plugin.settings, draft.name, draft.roles, this.editorialRoot);
      await this.refreshCurrentSection();
      await this.notifyPublicationChanged();
    }).open();
  }

  private async removeCollection(id: string): Promise<void> {
    try {
      await deleteContentCollection(this.app, this.plugin.settings, id, this.editorialRoot);
      const active = currentExportDerivation(this.plugin, this.editorialRoot?.path);
      if (active.kind === "collection" && active.id === id) {
        rememberExportDerivation(this.plugin, { kind: "full" }, this.editorialRoot?.path);
      }
      await this.refreshCurrentSection();
      await this.notifyPublicationChanged();
    } catch (error) {
      new Notice(t(contentCollectionErrorNoticeKey(error)));
    }
  }

  private renderExtractionRow(parent: HTMLElement, extraction: ContentExtraction, activeExtractionId: string | null): void {
    const isSelected = extraction.id === activeExtractionId;
    const row = parent.createDiv({ cls: `feuillets-content-item${isSelected ? " feuillets-content-item-selected" : ""}` });
    row.setAttribute("data-content-derivation-id", `extraction:${extraction.id}`);
    const content = row.createDiv({ cls: "feuillets-content-entry-main" });
    const name = content.createDiv({ cls: "feuillets-content-item-name", text: extraction.name });
    name.setAttribute("title", extraction.name);
    content.createDiv({ cls: "feuillets-content-item-summary", text: this.roleNamesSummary(extraction.triggerRoles) });
    if (isSelected) content.createSpan({ cls: "feuillets-content-entry-state", text: t("contentVariants.selected") });
    const actions = row.createDiv({ cls: "feuillets-content-item-actions" });
    const edit = actions.createEl("button", { type: "button", text: t("contentExtractions.edit") });
    edit.addEventListener("click", (event) => { event.stopPropagation(); this.openExtractionModal(extraction); });
    const remove = actions.createEl("button", { type: "button", text: t("contentExtractions.delete") });
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      new ConfirmModal(this.app, t("contentExtractions.deleteTitle"), t("contentExtractions.deleteMessage", { name: extraction.name }), t("contentExtractions.delete"),
        () => this.removeExtraction(extraction.id)).open();
    });
  }

  private openExtractionModal(extraction: ContentExtraction | null): void {
    new ContentExtractionModal(this.app, extraction, async (draft) => {
      if (extraction) await updateContentExtraction(this.app, this.plugin.settings, extraction.id, draft, this.editorialRoot);
      else await createContentExtraction(this.app, this.plugin.settings, draft.name, draft.triggerRoles, this.editorialRoot);
      await this.refreshCurrentSection();
      await this.notifyPublicationChanged();
    }).open();
  }

  private async removeExtraction(id: string): Promise<void> {
    try {
      await deleteContentExtraction(this.app, this.plugin.settings, id, this.editorialRoot);
      const active = currentExportDerivation(this.plugin, this.editorialRoot?.path);
      if (active.kind === "extraction" && active.id === id) {
        rememberExportDerivation(this.plugin, { kind: "full" }, this.editorialRoot?.path);
      }
      await this.refreshCurrentSection();
      await this.notifyPublicationChanged();
    } catch (error) {
      new Notice(t(contentExtractionErrorNoticeKey(error)));
    }
  }

  private renderVariantRow(parent: HTMLElement, variant: ContentVariant, selectedVariantId: string | null): void {
    const isSelected = variant.id === selectedVariantId;
    const row = parent.createDiv({ cls: `feuillets-content-item${isSelected ? " feuillets-content-item-selected" : ""}` });
    row.setAttribute("data-content-entry-id", variant.id);
    const content = row.createDiv({ cls: "feuillets-content-entry-main" });
    const name = content.createDiv({ cls: "feuillets-content-item-name", text: variant.name });
    name.setAttribute("title", variant.name);
    const includedRoles = SEMANTIC_ROLES.filter((role) => !variant.excludedRoles.includes(role));
    content.createDiv({ cls: "feuillets-content-item-summary", text: this.roleSummary(includedRoles) });
    if (isSelected) content.createSpan({ cls: "feuillets-content-entry-state", text: t("contentVariants.selected") });
    const actions = row.createDiv({ cls: "feuillets-content-item-actions" });
    const edit = actions.createEl("button", { type: "button", text: t("contentVariants.edit") });
    edit.addEventListener("click", (event) => { event.stopPropagation(); this.openVariantModal(variant); });
    const remove = actions.createEl("button", { type: "button", text: t("contentVariants.delete") });
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      new ConfirmModal(this.app, t("contentVariants.deleteTitle"), t("contentVariants.deleteMessage", { name: variant.name }), t("contentVariants.delete"),
        () => this.removeVariant(variant.id)).open();
    });
  }

  private openVariantModal(variant: ContentVariant | null): void {
    new ContentVariantModal(this.app, variant, async (draft) => {
      if (variant) await updateContentVariant(this.app, this.plugin.settings, variant.id, draft, this.editorialRoot);
      else await createContentVariant(this.app, this.plugin.settings, draft.name, draft.excludedRoles, draft.questionAnswerSpace, this.editorialRoot);
      await this.refreshCurrentSection();
      await this.notifyPublicationChanged();
    }).open();
  }

  private async changeSelectedVariant(id: string | null): Promise<void> {
    try {
      await selectContentVariant(this.app, this.plugin.settings, id, this.editorialRoot);
      const selectedRows = this.bodyEl?.querySelectorAll(".feuillets-content-item") || [];
      for (const row of Array.from(selectedRows)) {
        const entryId = row.getAttribute("data-content-entry-id");
        if (!entryId) continue;
        const isSelected = entryId === id;
        row.toggleClass("feuillets-content-item-selected", isSelected);
        const state = row.querySelector(".feuillets-content-entry-state");
        const main = row.querySelector(".feuillets-content-entry-main") || row;
        if (isSelected && !state) main.createSpan({ cls: "feuillets-content-entry-state", text: t("contentVariants.selected") });
        if (!isSelected && state) state.remove();
      }
      await this.notifyPublicationChanged();
    } catch (error) {
      new Notice(t(contentVariantErrorNoticeKey(error)));
    }
  }

  private async removeVariant(id: string): Promise<void> {
    try {
      await deleteContentVariant(this.app, this.plugin.settings, id, this.editorialRoot);
      await this.refreshCurrentSection();
      await this.notifyPublicationChanged();
    } catch (error) {
      new Notice(t(contentVariantErrorNoticeKey(error)));
    }
  }

  private async refreshCurrentSection(): Promise<void> {
    this.renderPromise = this.renderBody();
    await this.renderPromise;
  }

  /** Composition → Première page (§6) : CONTENU (FirstPagePanel, inchangé)
   * puis PRÉSENTATION (LayoutEditor.renderStandaloneFirstPage — même
   * gabarit ExportTemplateV2, même TitlePageMiniature que Mise en page).
   * Seule et unique entrée « Première page » de tout Édition (§6). */
  private async renderFirstPageSubpage(body: HTMLElement): Promise<void> {
    this.groupLabel(body, t("compositionSummary.firstPageContentGroup"));
    const contentHost = body.createDiv({ cls: "feuillets-layout-inspector" });
    this.firstPagePanel = new FirstPagePanel(this.app, this.plugin, contentHost, this.panelCallbacks(true), this.editorialRoot);
    await this.firstPagePanel.renderExpandedFields(contentHost);

    this.groupLabel(body, t("compositionSummary.firstPagePresentationGroup"));
    /* Même classe que l'inspecteur de Mise en page (`feuillets-layout-inspector`)
       — mêmes contrôles ExportTemplateV2, même grammaire visuelle, jamais un
       second style ad hoc pour la même famille de champs. */
    const presentationHost = body.createDiv({ cls: "feuillets-layout-inspector" });
    const S = this.plugin.settings as CompositionSettings;
    this.layoutEditor = new LayoutEditor(this.app, this.plugin, null, S.exportTemplate, {
      mode: "workspace",
      onChange: () => {
        void this.plugin.getCentralPreviewView?.()?.refreshPreview();
        void this.onChangeOpt?.();
      },
    });
    await this.layoutEditor.renderStandaloneFirstPage(presentationHost);
  }

  /** Composition → Pages liminaires (§6) : réutilise FrontMatterPanel tel
   * quel, sans sa propre ligne-résumé (déjà fournie par le sommaire). */
  private async renderFrontMatterSubpage(body: HTMLElement): Promise<void> {
    const host = body.createDiv();
    this.frontMatterPanel = new FrontMatterPanel(this.app, this.plugin, host, this.panelCallbacks(true), this.editorialRoot);
    await this.frontMatterPanel.renderExpandedList(host);
  }

  /** Composition → Structure : mêmes réglages qu'avant (numérotation,
   * presets de compilation), plus — en bas — "Notes de bas de page" (§5 :
   * l'ancienne rubrique "Notes" ne contenait qu'une seule case, elle
   * rejoint donc Structure plutôt que de rester une rubrique à part). */
  private async renderStructureSubpage(body: HTMLElement): Promise<void> {
    this.renderStructureSection(body);
    this.renderCompilationSection(body);
    this.groupLabel(body, t("compositionSummary.footnotesGroup"));
    this.renderNotesSection(body);
  }

  /* ============ Réglages déplacés depuis les Paramètres (§20) ============ */

  private groupLabel(parent: HTMLElement, text: string): void {
    parent.createDiv({ cls: "feuillets-edition-group-label", text });
  }

  private propertyRow(parent: HTMLElement, label: string, extraCls?: string): HTMLElement {
    const cls = extraCls ? `feuillets-properties-row feuillets-edition-row ${extraCls}` : "feuillets-properties-row feuillets-edition-row";
    const row = parent.createDiv({ cls });
    row.createSpan({ cls: "feuillets-properties-key", text: label });
    return row.createDiv({ cls: "feuillets-edition-row-control" });
  }

  private selectRow(
    parent: HTMLElement,
    label: string,
    options: Array<[string, string]>,
    value: string,
    onChange: (value: string) => void | Promise<void>,
  ): void {
    const control = this.propertyRow(parent, label);
    const select = control.createEl("select");
    for (const [key, text] of options) select.createEl("option", { value: key, text });
    select.value = value;
    select.setAttribute("aria-label", label);
    select.addEventListener("change", () => void onChange(select.value));
  }

  private textRow(
    parent: HTMLElement,
    label: string,
    value: string,
    onChange: (value: string) => void | Promise<void>,
    placeholder?: string,
  ): HTMLInputElement {
    const control = this.propertyRow(parent, label);
    const input = control.createEl("input", { type: "text" });
    input.value = value;
    if (placeholder) input.setAttribute("placeholder", placeholder);
    input.setAttribute("aria-label", label);
    input.addEventListener("change", () => void onChange(input.value));
    return input;
  }

  private toggleRow(
    parent: HTMLElement,
    label: string,
    value: boolean,
    onChange: (value: boolean) => void | Promise<void>,
  ): HTMLInputElement {
    const control = this.propertyRow(parent, label, "feuillets-composition-inline-toggle");
    const input = control.createEl("input", { type: "checkbox" });
    input.checked = value;
    input.setAttribute("aria-label", label);
    input.addEventListener("change", () => void onChange(input.checked));
    return input;
  }

  /** LOT 5B — les 16 champs de Composition viennent de `this.binding.value`
   * (portée réellement affichée) et s'écrivent via `binding.update()` —
   * jamais `this.plugin.settings` directement : WARPI ou un ouvrage,
   * l'emplacement réel de l'écriture est décidé par le binding, pas ici. */
  private renderStructureSection(parent: HTMLElement): void {
    const binding = this.binding;
    if (!binding) return;
    const unit = this.plugin.unitLabel();
    const unitPlural = this.plugin.unitLabelPlural();
    const value = binding.value;

    this.selectRow(parent, t("settings.level1Role.name"), [
      ["parties", t("settings.level1Role.parts")],
      ["chapitres", t("settings.level1Role.chapters", { unitPlural })],
    ], value.level1Role, (v) => this.updateBinding({ level1Role: v as OuvrageCompositionConfig["level1Role"] }));

    this.selectRow(parent, t("settings.chapterNumbering.name"), [
      ["continu", t("settings.chapterNumbering.continuous")],
      ["parPartie", t("settings.chapterNumbering.perPart")],
      ["aucune", t("settings.chapterNumbering.none")],
    ], value.chapterNumbering, (v) => this.updateBinding({ chapterNumbering: v as OuvrageCompositionConfig["chapterNumbering"] }));

    this.selectRow(parent, t("settings.sceneNumbering.name", { unitPlural }), [
      ["hier", t("settings.sceneNumbering.hierarchical", { unit })],
      ["continue", t("settings.sceneNumbering.continuous")],
      ["aucune", t("settings.chapterNumbering.none")],
    ], value.sceneNumbering, (v) => this.updateBinding({ sceneNumbering: v as OuvrageCompositionConfig["sceneNumbering"] }));

    this.toggleRow(parent, t("settings.autoRename.name"), value.autoRename,
      (v) => this.updateBinding({ autoRename: v })).title = t("settings.autoRename.desc");
    this.textRow(parent, t("settings.renamePrefix.name"), value.renamePrefix,
      (v) => this.updateBinding({ renamePrefix: v.trim() || "chapitre" }));

    this.presetControls.set("folderTitles", this.toggleRow(parent, t("settings.insertFolderTitles.name"), value.folderTitles,
      (v) => this.updateBinding({ folderTitles: v })));
    this.presetControls.set("chapterTitles", this.toggleRow(parent, t("settings.insertTitles.name"), value.chapterTitles,
      (v) => this.updateBinding({ chapterTitles: v })));
    this.presetControls.set("sceneTitles", this.toggleRow(parent, t("settings.insertSceneTitles.name", { unitPlural }), value.sceneTitles,
      (v) => this.updateBinding({ sceneTitles: v })));
  }

  private renderNotesSection(parent: HTMLElement): void {
    const binding = this.binding;
    if (!binding) return;
    this.toggleRow(parent, t("settings.footnoteRenumberOnCompile.name"), binding.value.footnoteRenumberOnCompile,
      (v) => this.updateBinding({ footnoteRenumberOnCompile: v }));
  }

  /** Locale-aware repli for a compiled manuscript's default file name — the
   * structural language of the project actually being edited, never a
   * hardcoded French literal (see exportBaseName/resolveOutputBaseName,
   * which apply the same rule to the export/compile engines this UI
   * configures). */
  private defaultManuscriptFileName(): string {
    const root = this.editorialRoot ?? this.plugin.getProjectFolder();
    const locale = detectProjectStructureLocale(this.app, root, getLocale());
    return `${projectCreationNames(locale).manuscript}.md`;
  }

  private renderCompilationSection(parent: HTMLElement): void {
    const binding = this.binding;
    if (!binding) return;
    const defaultFileName = this.defaultManuscriptFileName();

    this.presetControls.set("fileName", this.textRow(parent, t("settings.fileName.name"), binding.value.fileName,
      (v) => this.updateBinding({ fileName: v.trim() || defaultFileName }), defaultFileName));
    this.presetControls.set("separator", this.textRow(parent, t("settings.separator.name"), binding.value.separator,
      (v) => this.updateBinding({ separator: v }), "—"));

    this.presetsEl = parent.createDiv();
    this.renderPresets(this.presetsEl);
    const addRow = parent.createDiv({ cls: "feuillets-properties-row feuillets-edition-row feuillets-edition-preset-add-row" });
    const addActions = addRow.createDiv({ cls: "feuillets-edition-row-control" });
    const add = addActions.createEl("button", { text: t("settings.compilePresets.add") });
    this.presetAddButton = add;
    add.addEventListener("click", () => void this.addPreset());
  }

  private renderPresets(parent: HTMLElement): void {
    const S = this.plugin.settings as CompositionSettings;
    const unitPlural = this.plugin.unitLabelPlural();
    parent.empty();
    this.groupLabel(parent, t("settings.compilePresets.groupLabel"));

    const presets = (S.compilePresets as PresetConfig[]) || [];
    presets.forEach((preset, index) => {
      const head = parent.createDiv({ cls: "feuillets-properties-row feuillets-edition-row" });
      const label = head.createSpan({
        cls: "feuillets-properties-key",
        text: preset.name || t("settings.compilePresets.item", { n: String(index + 1) }),
      });
      const headActions = head.createDiv({ cls: "feuillets-edition-row-control" });
      const apply = headActions.createEl("button", { text: t("settings.compilePresets.apply") });
      apply.setAttribute("aria-label", t("settings.compilePresets.applyAria", { name: preset.name || t("settings.compilePresets.item", { n: String(index + 1) }) }));
      apply.addEventListener("click", () => this.applyPreset(index));
      const del = headActions.createEl("button", { type: "button", cls: "clickable-icon" });
      setIcon(del, "x");
      setTooltip(del, t("settings.compilePresets.deleteAria"));
      del.setAttribute("aria-label", t("settings.compilePresets.deleteAria"));
      del.addEventListener("click", () => void this.removePreset(index));

      this.textRow(parent, t("settings.compilePresets.name"), preset.name || "",
        async (v) => {
          preset.name = v.trim();
          const name = preset.name || t("settings.compilePresets.item", { n: String(index + 1) });
          label.setText(name);
          apply.setAttribute("aria-label", t("settings.compilePresets.applyAria", { name }));
          await this.plugin.saveSettings();
        });
      this.textRow(parent, t("settings.compilePresets.outputFile"), preset.fileName || "",
        async (v) => { preset.fileName = v.trim(); await this.plugin.saveSettings(); }, "Sortie.md");
      this.toggleRow(parent, t("settings.insertFolderTitles.name"), preset.folderTitles !== false,
        async (v) => { preset.folderTitles = v; await this.plugin.saveSettings(); });
      this.toggleRow(parent, t("settings.compilePresets.insertChapterTitles"), preset.chapterTitles !== false,
        async (v) => { preset.chapterTitles = v; await this.plugin.saveSettings(); });
      this.toggleRow(parent, t("settings.insertSceneTitles.name", { unitPlural }), preset.sceneTitles === true,
        async (v) => { preset.sceneTitles = v; await this.plugin.saveSettings(); });
    });
  }

  /** PRESETS — « Appliquer » : catalogue global TOUJOURS inchangé.
   * Sur WARPI, active le preset (`settings.activePreset`), comportement
   * historique de la composition globale. Sur un ouvrage, copie son
   * sous-ensemble normalisé de champs (fileName/folderTitles/
   * chapterTitles/sceneTitles/separator) dans SA composition locale via le
   * binding — le preset actif global et la composition de WARPI ne sont
   * JAMAIS modifiés dans ce cas.
   * `this.renderPromise` réassigné de façon SYNCHRONE dès le clic — même
   * contrat que resetCompositionToProject()/navigateTo() ci-dessus. */
  private applyPreset(index: number): void {
    this.renderPromise = this.runApplyPreset(index);
  }

  private async runApplyPreset(index: number): Promise<void> {
    const binding = this.binding;
    if (!binding) return;
    const S = this.plugin.settings as CompositionSettings;
    const preset = (S.compilePresets as PresetConfig[])[index];
    if (!preset) return;
    if (binding.isOuvrage) {
      await binding.update({
        fileName: preset.fileName || this.defaultManuscriptFileName(),
        folderTitles: preset.folderTitles !== false,
        chapterTitles: preset.chapterTitles !== false,
        sceneTitles: preset.sceneTitles === true,
        separator: typeof preset.separator === "string" ? preset.separator : binding.value.separator,
      });
    } else {
      S.activePreset = index;
      await this.plugin.saveSettings();
      this.plugin.refreshBinderViews();
      const preview = this.plugin.getCentralPreviewView?.();
      if (preview) await preview.refreshPreview();
    }
    await this.onChangeOpt?.();
    this.refreshBinding();
    this.renderContextBlock();
    this.refreshPresetControls();
  }

  private refreshPresetControls(previous?: OuvrageCompositionConfig): boolean {
    if (!this.binding) return false;
    let changed = false;
    for (const [key, input] of this.presetControls) {
      const value = this.binding.value[key];
      if (previous?.[key] === value) continue;
      changed = true;
      if (input.type === "checkbox") input.checked = value === true;
      else if (input.value !== String(value)) input.value = String(value);
    }
    return changed;
  }

  private async addPreset(): Promise<void> {
    const S = this.plugin.settings as CompositionSettings;
    (S.compilePresets as PresetConfig[]).push({
      name: t("settings.compilePresets.item", { n: String(S.compilePresets.length + 1) }),
      fileName: "Sortie.md",
      folderTitles: true,
      chapterTitles: true,
      sceneTitles: false,
    } as PresetConfig);
    if (this.presetsEl) this.renderPresets(this.presetsEl);
    await this.plugin.saveSettings();
  }

  private async removePreset(index: number): Promise<void> {
    const S = this.plugin.settings as CompositionSettings;
    const previous = this.binding?.value;
    S.compilePresets.splice(index, 1);
    if (S.activePreset === index) S.activePreset = -1;
    else if (S.activePreset > index) S.activePreset--;
    this.refreshBinding();
    const changed = this.refreshPresetControls(previous);
    if (this.presetsEl) this.renderPresets(this.presetsEl);
    this.presetAddButton?.focus({ preventScroll: true });
    await this.plugin.saveSettings();
    if (changed) {
      this.plugin.refreshBinderViews();
      const preview = this.plugin.getCentralPreviewView?.();
      if (preview) await preview.refreshPreview();
      await this.onChangeOpt?.();
    }
  }

  /** RECTIFICATION UI LOT 5B — met à jour la composition via le binding
   * et rafraîchit localement le bloc de contexte — aucun second
   * enregistrement, aucune reconstruction de la sous-page active
   * (préserve le scroll et le focus). */
  private updateBinding(patch: Partial<OuvrageCompositionConfig>): Promise<void> {
    const p = this.runUpdateBinding(patch);
    this.renderPromise = p;
    return p;
  }

  private async runUpdateBinding(patch: Partial<OuvrageCompositionConfig>): Promise<void> {
    const binding = this.binding;
    if (!binding) return;
    await binding.update(patch);
    this.refreshBinding();
    this.renderContextBlock();
    await this.onChangeOpt?.();
  }

  /** Callback commun transmis aux panneaux — voir
   * EditionCompositionContentOptions.onChange. Un seul objet recréé à chaque
   * mont (pas de coût notable, cohérent avec le reste du composant). */
  private panelCallbacks(refreshCentralPreview = false): { onPresentationChanged: () => void | Promise<void> } {
    return {
      onPresentationChanged: async () => {
        this.refreshBinding();
        this.renderContextBlock();
        if (refreshCentralPreview) await this.plugin.getCentralPreviewView?.()?.refreshPreview();
        await this.onChangeOpt?.();
      },
    };
  }
}
