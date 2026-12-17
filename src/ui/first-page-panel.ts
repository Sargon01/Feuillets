import { Notice, Setting, TFile, TFolder, getFrontMatterInfo, parseYaml, setIcon, setTooltip, type App, type ToggleComponent, type WorkspaceLeaf } from "obsidian";
import { isFrontMatter } from "../services/folder-structure.js";
import { fmOf } from "../services/frontmatter.js";
import { formatTitleRoleForDisplay, mergeTitleRoleValue, readTitleRoleValue, setTitleRoleValue } from "../utils/title-roles.js";
import { t } from "../i18n/index.js";

/** Champs de la première page réellement pris en charge, dans l'ordre où ils
 * apparaissent sur la page. Chacun est un RÔLE du feuillet Front (voir
 * utils/title-roles.ts) : aucun champ n'a de stockage propre à ce panneau.
 * Déplacé depuis ui/export-panel.ts (Phase 3) : Première page n'appartient
 * plus au panneau Export. */
export function previewFirstPageFields(): Array<{ label: string; role: string }> {
  return [
    { label: t("preview.firstPageField.title"), role: "titre" },
    { label: t("preview.firstPageField.subtitle"), role: "sous-titre" },
    { label: t("preview.firstPageField.author"), role: "auteur" },
    { label: t("preview.firstPageField.additionalMention"), role: "mots" },
    { label: t("preview.firstPageField.imageOrLogo"), role: "image" },
  ];
}

type FirstPagePanelSettings = FeuilletsSettings & {
  manuscriptTitle?: string;
  manuscriptAuthor?: string;
};

/** Sous-ensemble de plugin réellement utilisé par ce composant : ni
 * PreviewView ni ExportPanel ne sont importés — Composition de l'ouvrage
 * (Édition) et l'Aperçu peuvent tous deux le monter sans dépendre l'un de
 * l'autre. */
export type FirstPagePanelPlugin = {
  settings: FirstPagePanelSettings;
  getProjectFolder(): TFolder | null;
  getLeafForOpeningFile?(): WorkspaceLeaf;
  saveSettings?(): Promise<void>;
};

export type FirstPagePanelCallbacks = {
  /** Appelé après tout changement susceptible d'influencer une PRÉSENTATION
   * déjà affichée ailleurs (gabarit, champs de première page, LayoutModal…)
   * — facultatif : le composant fonctionne parfaitement sans lui, y compris
   * lorsqu'aucune PreviewView n'existe (Composition, dans Édition). */
  onPresentationChanged?: () => Promise<void> | void;
};

/** Feuillets Front pouvant servir de première page : les pages Front de type
 * « titre ». `compile: false` n'exclut pas de cette liste — un feuillet
 * exclu reste choisissable, c'est justement l'intérêt.
 *
 * Fonction libre (pas une méthode) : PreviewView en a un vrai besoin
 * d'exécution (décider si une page de titre générique doit être ajoutée au
 * rendu, voir preview-view.ts) indépendant de tout FirstPagePanel monté —
 * elle l'appelle directement plutôt que de dépendre d'une instance. */
export function frontTitleCandidates(app: App, plugin: FirstPagePanelPlugin, editorialRoot?: TFolder | null): TFile[] {
  const root = editorialRoot ?? plugin.getProjectFolder();
  if (!root) return [];
  const out: TFile[] = [];
  const walk = (folder: TFolder): void => {
    for (const child of folder.children || []) {
      if (child instanceof TFolder) walk(child);
      else if (child instanceof TFile && child.extension === "md" && isFrontMatter(app, plugin.settings, child, root)) {
        const type = fmOf(app, child).type;
        if (typeof type === "string" && type.trim().toLowerCase() === "titre") out.push(child);
      }
    }
  };
  walk(root);
  return out;
}

/**
 * Sous-section « Première page » (Phase 3) : CONTENU et INCLUSION de la
 * page de titre, jamais sa mise en page fine — marges, distances,
 * typographie, en-têtes et pieds appartiennent au modal « Mise en page
 * visuelle » (et à l'onglet Export des paramètres), qui écrit dans le
 * gabarit et les réglages centraux lus à l'identique par l'aperçu et les
 * exports.
 *
 * Source de vérité unique : le feuillet Front lui-même. Les champs
 * ci-dessous LISENT ce fichier et y RÉÉCRIVENT — aucune copie locale, donc
 * aucun état concurrent possible entre l'Édition, l'aperçu et l'export.
 *
 * Extrait mécaniquement de ExportPanel (Phase 3) : même DOM (à l'exception
 * du wrapper, renommé hors du vocabulaire « preview-export », voir
 * styles.css), mêmes classes de contrôle, même comportement — seul
 * l'emplacement du code change. Monté aussi bien par EditionCompositionContent
 * (Édition → Composition de l'ouvrage, sans callback) que par tout futur
 * consommateur qui voudrait informer une présentation déjà affichée
 * (callback facultatif).
 */
export class FirstPagePanel {
  private expanded = false;
  private includeToggle: ToggleComponent | null = null;
  private includeChecked = false;
  private includeDisabled = true;
  private frontPicker: HTMLSelectElement | null = null;
  private fieldInputs = new Map<string, HTMLInputElement>();
  private fieldsGeneration = 0;
  private displayedPath: string | null = null;
  private selectionPromise: Promise<string | null> = Promise.resolve(null);

  constructor(
    private app: App,
    private plugin: FirstPagePanelPlugin,
    private container: HTMLElement,
    private callbacks: FirstPagePanelCallbacks = {},
    private editorialRoot?: TFolder | null
  ) {}

  frontTitleCandidates(): TFile[] {
    return frontTitleCandidates(this.app, this.plugin, this.editorialRoot);
  }

  /** État de la première page, lu à chaque rendu : le feuillet retenu par la
   * compilation est le premier Front « titre » non exclu — exactement la
   * règle qu'applique `compile()`. */
  private frontTitleState(): { files: TFile[]; selected: TFile | null; included: boolean } {
    const files = this.frontTitleCandidates();
    const included = files.find((file) => fmOf(this.app, file).compile !== false) || null;
    return { files, selected: included || files[0] || null, included: !!included };
  }

  private setIncludeState(checked: boolean, disabled: boolean): void {
    this.includeChecked = checked;
    this.includeDisabled = disabled;
    this.includeToggle?.setValue(checked);
    this.includeToggle?.setDisabled(disabled);
  }

  /** Inclut ou exclut la page de titre. Le fichier Front et ses métadonnées
   * restent intacts : seul l'indicateur `compile` du frontmatter change,
   * celui-là même que lisent `compile()` et « Éléments inclus ». */
  private async setFirstPageIncluded(included: boolean): Promise<void> {
    const path = this.displayedPath;
    if (!path || this.frontPicker?.value !== path || this.includeDisabled) return;
    this.includeChecked = included;
    const generation = this.fieldsGeneration;
    this.selectionPromise = this.selectionPromise.then(async (previous) => {
      try {
        if (generation !== this.fieldsGeneration || this.includeChecked !== included) return previous;
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) throw new Error("Front file not found");
        const changed = await this.updateIncluded(file, included, generation);
        if (changed && generation === this.fieldsGeneration) await this.callbacks.onPresentationChanged?.();
      } catch (error) {
        this.selectionError(error, generation);
      }
      return previous;
    });
    await this.selectionPromise;
  }

  /** Choisit un autre feuillet Front. Les autres candidats sont exclus, pas
   * supprimés : revenir en arrière ne coûte qu'un second choix. */
  private async chooseFrontTitleFile(path: string): Promise<void> {
    const picker = this.frontPicker;
    if (!picker) return;
    const generation = ++this.fieldsGeneration;
    if (this.displayedPath !== path) this.displayedPath = null;
    for (const input of this.fieldInputs.values()) {
      if (this.displayedPath === null) input.value = "";
      input.disabled = true;
    }
    this.setIncludeState(this.includeChecked, true);
    this.selectionPromise = this.selectionPromise.then(async (previous) => {
      const confirmed = previous;
      let changed = false;
      try {
        if (generation !== this.fieldsGeneration || this.frontPicker !== picker || picker.value !== path) return confirmed;
        const files = this.frontTitleCandidates();
        if (!files.some((file) => file.path === path)) throw new Error("Front file not found");
        for (const file of files) {
          changed = await this.updateIncluded(file, file.path === path, generation) || changed;
          if (generation !== this.fieldsGeneration) return changed ? null : confirmed;
        }
        if (!await this.reloadFields(path, generation)) return changed ? null : confirmed;
        if (changed || confirmed !== path) await this.callbacks.onPresentationChanged?.();
        return path;
      } catch (error) {
        this.selectionError(error, generation);
        return changed ? null : confirmed;
      }
    });
    await this.selectionPromise;
  }

  private async updateIncluded(file: TFile, included: boolean, generation: number): Promise<boolean> {
    // MetadataCache can still describe the state before our last write.
    const content = await this.app.vault.read(file);
    const parsed: unknown = parseYaml(getFrontMatterInfo(content).frontmatter);
    const data = typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
    const current = (data.compile !== undefined ? data.compile : data.compiler) !== false;
    if (generation !== this.fieldsGeneration || current === included) return false;
    await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
      frontmatter.compile = included;
    });
    return true;
  }

  private selectionError(error: unknown, generation: number): void {
    const message = error instanceof Error ? error.message : String(error);
    new Notice(t("preview.notice.firstPageError", { message }));
    console.error("Feuillets first page operation failed", error);
    if (generation !== this.fieldsGeneration) return;
    this.displayedPath = null;
    if (this.frontPicker) this.frontPicker.value = "";
    this.setIncludeState(false, true);
    for (const input of this.fieldInputs.values()) {
      input.value = "";
      input.disabled = true;
    }
  }

  /** Ouvre le feuillet Front dans l'éditeur, comme n'importe quel feuillet du
   * Binder — et le sélectionne au passage dans le Binder. */
  private async openFrontFile(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const leaf = this.plugin.getLeafForOpeningFile?.() || this.app.workspace.getLeaf(false);
    if (!leaf) return;
    await leaf.openFile(file, { active: true });
    if (file.parent) this.plugin.settings.binderSelectedPath = file.parent.path;
    await this.plugin.saveSettings?.();
  }

  /** Écrit un champ dans le feuillet Front puis avertit l'éventuel appelant.
   * Le HTML rendu n'est jamais retouché à la main : c'est le fichier qui
   * change, et le rendu qui en découle. */
  private async setFirstPageField(path: string, role: string, value: string): Promise<void> {
    if (this.displayedPath !== path || this.frontPicker?.value !== path || this.includeDisabled || this.fieldInputs.get(role)?.disabled) return;
    const generation = this.fieldsGeneration;
    this.selectionPromise = this.selectionPromise.then(async (previous) => {
      try {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) throw new Error("Front file not found");
        const content = await this.app.vault.read(file);
        const existingRaw = readTitleRoleValue(content, role);
        const stored = mergeTitleRoleValue(existingRaw, role, value);
        const next = setTitleRoleValue(content, role, stored);
        if (next !== content) await this.app.vault.modify(file, next);
        if (generation === this.fieldsGeneration && this.displayedPath === path && this.frontPicker?.value === path) {
          const clean = formatTitleRoleForDisplay(stored, role);
          if (role === "titre") this.plugin.settings.manuscriptTitle = clean;
          if (role === "auteur") this.plugin.settings.manuscriptAuthor = clean;
          await this.plugin.saveSettings?.();
          if (generation === this.fieldsGeneration) await this.callbacks.onPresentationChanged?.();
        }
      } catch (error) {
        this.selectionError(error, generation);
      }
      return previous;
    });
    await this.selectionPromise;
  }

  /** Reconstruit tout le composant (les valeurs affichées viennent du
   * fichier). Réservé à un rafraîchissement explicite de l'appelant — jamais
   * déclenché en silence par un simple changement de champ : reconstruire le
   * <details> le refermerait et en chasserait le focus. */
  async render(): Promise<void> {
    const container = this.container;
    container.empty();
    const head = container.createDiv({ cls: "feuillets-project-row feuillets-edition-action-row" });
    head.setAttribute("role", "button");
    head.setAttribute("tabindex", "0");
    head.setAttribute("aria-expanded", String(this.expanded));
    head.createSpan({ cls: "feuillets-project-row-label", text: t("preview.export.firstPage") });
    const actions = head.createDiv({ cls: "feuillets-project-row-actions" });
    const toggleExpanded = async () => { this.expanded = !this.expanded; await this.render(); };
    head.addEventListener("click", () => void toggleExpanded());
    head.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void toggleExpanded(); }
    });
    const toggle = this.iconButton(actions, this.expanded ? "chevron-down" : "chevron-right", t("preview.export.firstPage"));
    toggle.setAttribute("aria-expanded", String(this.expanded));
    toggle.addEventListener("click", (event) => { event.stopPropagation?.(); void toggleExpanded(); });

    const body = container.createDiv({ cls: "feuillets-first-page-body" });
    if (this.expanded) await this.renderFields(body);
  }

  /** Statut bref pour une ligne-résumé externe (Composition → sommaire,
   * §3-§6 du dernier lot UX avant 2.5) : même calcul que le corps du
   * panneau (`frontTitleState`), exposé pour qu'aucun appelant n'ait à
   * réimplémenter cette logique. */
  statusLabel(): string {
    const { files, included } = this.frontTitleState();
    if (!files.length) return t("preview.export.noTitleFrontFile");
    return included ? t("compositionSummary.firstPageIncluded") : t("compositionSummary.firstPageExcluded");
  }

  /** Rendu direct du contenu, SANS la ligne-résumé ni son chevron —
   * utilisé par une sous-page dédiée qui affiche déjà son propre titre
   * (Composition → Première page, §6 du dernier lot UX avant 2.5) : un
   * chevron d'accordéon y serait redondant. Mêmes champs, même état, mêmes
   * callbacks que render() — seule la ligne-résumé disparaît. */
  async renderExpandedFields(container: HTMLElement): Promise<void> {
    this.expanded = true;
    await this.renderFields(container);
  }

  private async reloadFields(path: string, generation: number): Promise<boolean> {
    const picker = this.frontPicker;
    if (!picker || !this.includeToggle || generation !== this.fieldsGeneration || picker.value !== path) return false;
    const selected = this.app.vault.getAbstractFileByPath(path);
    if (!(selected instanceof TFile)) throw new Error("Front file not found");
    if (this.displayedPath !== path) {
      const content = await this.app.vault.cachedRead(selected);
      if (generation !== this.fieldsGeneration || this.frontPicker !== picker || picker.value !== path) return false;
      for (const [role, input] of this.fieldInputs) {
        input.value = formatTitleRoleForDisplay(readTitleRoleValue(content, role), role);
      }
      this.displayedPath = path;
    }
    this.setIncludeState(true, false);
    for (const input of this.fieldInputs.values()) input.disabled = false;
    return true;
  }

  /** Contenu de « Première page », rendu avec le composant canonique
   * `new Setting()` compacté (docs/UI-CONTRACT.md §4). */
  private async renderFields(body: HTMLElement): Promise<void> {
    const generation = ++this.fieldsGeneration;
    this.displayedPath = null;
    this.frontPicker = null;
    this.includeToggle = null;
    this.fieldInputs.clear();
    body.empty();
    body.addClass("feuillets-layout-inspector");
    const { files, selected, included } = this.frontTitleState();

    new Setting(body)
      .setName(t("preview.export.includeTitlePage"))
      .addToggle((toggle) => {
        this.includeToggle = toggle;
        toggle.toggleEl?.setAttribute("aria-label", t("preview.export.includeTitlePage"));
        toggle.onChange((value) => void this.setFirstPageIncluded(value));
      });
    this.setIncludeState(included, true);

    if (selected) {
      let picker: HTMLSelectElement | null = null;
      new Setting(body)
        .setName(t("preview.export.frontFile"))
        .addDropdown((dropdown) => {
          for (const file of files) dropdown.addOption(file.path, file.basename);
          dropdown.setValue(selected.path);
          picker = dropdown.selectEl;
          this.frontPicker = picker;
          picker?.setAttribute("aria-label", t("preview.export.usedFrontFile"));
          dropdown.onChange((value) => void this.chooseFrontTitleFile(value));
        })
        .addButton((button) => {
          button.setIcon("pencil");
          button.setTooltip(t("preview.export.openFrontFile"));
          button.buttonEl.type = "button";
          button.buttonEl.addClass("clickable-icon");
          button.buttonEl.setAttribute("aria-label", t("preview.export.openFrontFile"));
          button.onClick(() => {
            const currentPath = picker?.value || selected.path;
            void this.openFrontFile(currentPath);
          });
        });

      for (const { label, role } of previewFirstPageFields()) {
        new Setting(body)
          .setName(label)
          .addText((text) => {
            const input = text.inputEl;
            this.fieldInputs.set(role, input);
            text.setPlaceholder("—");
            input.disabled = true;
            input.setAttribute("aria-label", label);
            input.addEventListener("change", () => {
              const currentPath = picker?.value || selected.path;
              void this.setFirstPageField(currentPath, role, input.value);
            });
          });
      }
      const content = await this.app.vault.cachedRead(selected);
      if (generation !== this.fieldsGeneration || this.frontPicker !== picker) return;
      this.displayedPath = selected.path;
      for (const [role, input] of this.fieldInputs) {
        input.value = formatTitleRoleForDisplay(readTitleRoleValue(content, role), role);
        input.disabled = false;
      }
      this.setIncludeState(included, false);
      this.selectionPromise = this.selectionPromise.then(() => selected.path);
    } else {
      body.createDiv({
        cls: "feuillets-edition-empty",
        text: t("preview.export.noTitleFrontFile"),
      });
    }
  }

  private iconButton(parent: HTMLElement, icon: string, label: string): HTMLButtonElement {
    const button = parent.createEl("button", { type: "button", cls: "clickable-icon" });
    setIcon(button, icon);
    setTooltip(button, label);
    button.setAttribute("aria-label", label);
    return button;
  }
}
