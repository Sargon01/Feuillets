import { FuzzySuggestModal, TFile, TFolder, setIcon, setTooltip, type App, type WorkspaceLeaf } from "obsidian";
import { FRONT_FOLDER_NAME, getOrderedChildren } from "../services/folder-structure.js";
import { editFrontmatter, fmOf } from "../services/frontmatter.js";
import { reportPropertyWrite } from "./property-value-editor.js";
import { t } from "../i18n/index.js";
import { fullPageCoverFor, isCoverImageFile, resolveCoverImage, setFullPageCover } from "../services/full-page-cover.js";
import type { CentralPreviewRefresher } from "../services/ouvrage-composition.js";

class CoverImagePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly choose: (file: TFile) => void) {
    super(app);
    this.setPlaceholder(t("frontMatter.cover.choose"));
  }

  getItems(): TFile[] {
    return this.app.vault.getFiles().filter(isCoverImageFile);
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile): void {
    this.choose(file);
  }
}

/** Sous-ensemble de plugin réellement utilisé par ce composant — même
 * contrat que FirstPagePanelPlugin (ui/first-page-panel.ts) : ni PreviewView
 * ni ExportPanel ne sont importés. */
export type FrontMatterPanelPlugin = {
  settings: FeuilletsSettings;
  getProjectFolder(): TFolder | null;
  getLeafForOpeningFile?(): WorkspaceLeaf;
  getCentralPreviewView?(): CentralPreviewRefresher | null;
  saveSettings?(): Promise<void>;
};

export type FrontMatterPanelCallbacks = {
  /** Appelé après toute inclusion/exclusion — facultatif, comme
   * FirstPagePanel : le composant fonctionne parfaitement sans lui, y
   * compris lorsqu'aucune PreviewView n'existe. */
  onPresentationChanged?: () => Promise<void> | void;
};

/** Dossier Front d'une racine — même emplacement que celui que lisent
 * isFrontMatter()/FirstPagePanel (services/folder-structure.ts).
 * `editorialRoot` absent = comportement historique (racine globale). */
function frontFolder(app: App, plugin: FrontMatterPanelPlugin, editorialRoot?: TFolder | null): TFolder | null {
  const root = editorialRoot ?? plugin.getProjectFolder();
  if (!root) return null;
  const path = `${root.path}/${FRONT_FOLDER_NAME}`;
  const folder = app.vault.getAbstractFileByPath(path);
  return folder instanceof TFolder ? folder : null;
}

/** Pages liminaires : tous les feuillets Markdown du dossier Front DE
 * `editorialRoot` (WARPI ou un ouvrage — absent = racine globale,
 * comportement historique inchangé), DANS L'ORDRE DU PROJET —
 * `getOrderedChildren()` (services/folder-structure.ts), le même service
 * que le Binder et la compilation, aucun second système d'ordre — à
 * l'exclusion du feuillet `type: titre`, déjà géré par FirstPagePanel
 * (Première page). LOT 5B : le Front d'un ouvrage lui reste PROPRE, jamais
 * copié dans OuvrageConfig — seule sa RACINE DE RECHERCHE change ici.
 *
 * Fonction libre, pas une méthode : comme `frontTitleCandidates`
 * (ui/first-page-panel.ts), un futur appelant qui n'a pas besoin de
 * monter le panneau (ex. compilation, décompte) peut l'utiliser sans
 * instancier FrontMatterPanel. */
export function frontMatterPages(app: App, plugin: FrontMatterPanelPlugin, editorialRoot?: TFolder | null): TFile[] {
  const folder = frontFolder(app, plugin, editorialRoot);
  if (!folder) return [];
  const out: TFile[] = [];
  for (const child of getOrderedChildren(app, plugin.settings, folder)) {
    if (!(child instanceof TFile) || child.extension !== "md") continue;
    const type = fmOf(app, child).type;
    if (typeof type === "string" && type.trim().toLowerCase() === "titre") continue;
    out.push(child);
  }
  return out;
}

/** Titre affiché d'une page liminaire : le `title` du frontmatter s'il
 * existe, sinon le nom de fichier — jamais un second champ de titre
 * propre à ce composant. */
function displayTitle(app: App, file: TFile): string {
  const title = fmOf(app, file).title;
  return typeof title === "string" && title.trim() ? title.trim() : file.basename;
}

/**
 * Sous-section « Pages liminaires » (Phase 5) : liste les feuillets Front
 * autres que la page de titre, dans l'ordre du projet. `compile` dans le
 * frontmatter de chaque feuillet reste la source de vérité pour son
 * inclusion/exclusion — exactement l'indicateur que lisent déjà `compile()`
 * et « Éléments inclus » (ExportPanel). L'image de couverture se règle
 * dans le même panneau, au niveau du projet ou de l'ouvrage affiché.
 *
 * Même contrat que FirstPagePanel : callback `onPresentationChanged`
 * facultatif, fonctionne parfaitement sans PreviewView.
 */
export class FrontMatterPanel {
  private expanded = false;

  constructor(
    private app: App,
    private plugin: FrontMatterPanelPlugin,
    private container: HTMLElement,
    private callbacks: FrontMatterPanelCallbacks = {},
    /** Racine éditoriale dont le Front est affiché — absente = racine
     *  globale, comportement historique inchangé. Transmise par
     *  edition-composition-content.ts depuis la portée réellement
     *  affichée (LOT 5B). */
    private editorialRoot?: TFolder | null
  ) {}

  pages(): TFile[] {
    return frontMatterPages(this.app, this.plugin, this.editorialRoot);
  }

  async render(): Promise<void> {
    const container = this.container;
    container.empty();

    const head = container.createDiv({ cls: "feuillets-project-row feuillets-edition-action-row" });
    head.setAttribute("role", "button");
    head.setAttribute("tabindex", "0");
    head.setAttribute("aria-expanded", String(this.expanded));
    head.createSpan({ cls: "feuillets-project-row-label", text: t("frontMatter.sectionTitle") });
    const actions = head.createDiv({ cls: "feuillets-project-row-actions" });
    const toggleExpanded = async () => { this.expanded = !this.expanded; await this.render(); };
    head.addEventListener("click", () => void toggleExpanded());
    head.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void toggleExpanded(); }
    });
    const toggle = this.iconButton(actions, this.expanded ? "chevron-down" : "chevron-right", t("frontMatter.sectionTitle"));
    toggle.setAttribute("aria-expanded", String(this.expanded));
    toggle.addEventListener("click", (event) => { event.stopPropagation?.(); void toggleExpanded(); });

    const body = container.createDiv({ cls: "feuillets-front-matter-body" });
    if (this.expanded) this.renderList(body);
  }

  /** Rendu direct de la liste, SANS la ligne-résumé ni son chevron —
   * utilisé par une sous-page dédiée qui affiche déjà son propre titre
   * (Composition → Pages liminaires, §6 du dernier lot UX avant 2.5) : même
   * contrat que FirstPagePanel.renderExpandedFields(). */
  async renderExpandedList(container: HTMLElement): Promise<void> {
    this.expanded = true;
    this.renderList(container);
  }

  private renderList(body: HTMLElement): void {
    body.empty();
    const root = this.plugin.getProjectFolder();
    if (root) this.renderCover(body.createDiv({ cls: "feuillets-full-page-cover-settings" }), root, this.editorialRoot ?? root);
    const pages = this.pages();

    if (!pages.length) {
      body.createDiv({ cls: "feuillets-edition-empty", text: t("frontMatter.empty") });
      return;
    }

    for (const file of pages) {
      const title = displayTitle(this.app, file);
      const row = body.createDiv({ cls: "feuillets-properties-row feuillets-edition-row" });
      row.createSpan({ cls: "feuillets-properties-key", text: title });
      const control = row.createDiv({ cls: "feuillets-edition-row-control" });
      const includeInput = control.createEl("input", { type: "checkbox" });
      includeInput.checked = fmOf(this.app, file).compile !== false;
      includeInput.setAttribute("aria-label", t("frontMatter.includePage", { title }));
      includeInput.addEventListener("change", () => {
        const included = includeInput.checked;
        void this.setIncluded(file, included).catch((error: unknown) => {
          if (includeInput.checked === included) includeInput.checked = !included;
          reportPropertyWrite(error, "compile");
        });
      });
      const open = this.iconButton(control, "pencil", t("frontMatter.openFile", { title }));
      open.addEventListener("click", () => void this.openFile(file));
    }
  }

  private renderCover(host: HTMLElement, root: TFolder, editorialRoot: TFolder): void {
    host.empty();
    const settings = this.plugin.settings;
    const cover = fullPageCoverFor(settings, root, editorialRoot);
    const update = async (next?: FullPageCover) => {
      setFullPageCover(settings, root, editorialRoot, next);
      this.renderCover(host, root, editorialRoot);
      await this.plugin.saveSettings?.();
      const preview = this.plugin.getCentralPreviewView?.();
      if (preview?.compileScope?.type === "project" && preview.compileScope.projectRoot === editorialRoot.path) {
        await preview.refreshPreview();
      }
      await this.callbacks.onPresentationChanged?.();
    };
    const row = () => host.createDiv({ cls: "feuillets-properties-row feuillets-edition-row" });
    const toggleRow = row();
    toggleRow.createSpan({ cls: "feuillets-properties-key", text: t("frontMatter.cover.enabled") });
    const enabled = toggleRow.createDiv({ cls: "feuillets-edition-row-control" }).createEl("input", { type: "checkbox" });
    enabled.checked = cover?.enabled ?? false;
    enabled.disabled = !cover;
    enabled.setAttribute("aria-label", t("frontMatter.cover.enabled"));
    if (cover) enabled.addEventListener("change", () => void update({ ...cover, enabled: enabled.checked }));

    const imageRow = row();
    const filename = imageRow.createSpan({ cls: "feuillets-properties-key", text: cover?.path.split("/").pop() ?? t("frontMatter.cover.image") });
    if (cover) setTooltip(filename, cover.path);
    const actions = imageRow.createDiv({ cls: "feuillets-edition-row-control" });
    actions.createEl("button", { text: t(cover ? "frontMatter.cover.replace" : "frontMatter.cover.choose") })
      .addEventListener("click", () => new CoverImagePicker(this.app, (file) =>
        void update({ path: file.path, enabled: cover?.enabled ?? true, fit: cover?.fit ?? "fill" })).open());
    if (!cover) return;
    this.iconButton(actions, "trash-2", t("frontMatter.cover.remove"))
      .addEventListener("click", () => void update());
    const status = host.createDiv({ cls: "feuillets-edition-empty", attr: { role: "status" } });
    status.hidden = true;
    void resolveCoverImage(this.app, cover).then(image => {
      if (image) return;
      status.textContent = t("frontMatter.cover.unavailable", { path: cover.path });
      status.hidden = false;
    });
    if (!cover.enabled) return;
    const fitRow = row();
    fitRow.createSpan({ cls: "feuillets-properties-key", text: t("frontMatter.cover.fit") });
    const fit = fitRow.createDiv({ cls: "feuillets-edition-row-control" }).createEl("select", {
      attr: { "aria-label": t("frontMatter.cover.fit") },
    });
    fit.createEl("option", { value: "fill", text: t("frontMatter.cover.fill") });
    fit.createEl("option", { value: "fit", text: t("frontMatter.cover.contain") });
    fit.value = cover.fit;
    fit.addEventListener("change", () => void update({ ...cover, fit: fit.value === "fit" ? "fit" : "fill" }));
  }

  /** Bascule `compile` dans le frontmatter du feuillet — même mécanisme que
   * `compile()` et « Éléments inclus » : rien d'autre dans le fichier ne
   * change. */
  private async setIncluded(file: TFile, included: boolean): Promise<void> {
    await editFrontmatter(this.app, file, (data) => {
      data.compile = included;
    });
    await this.callbacks.onPresentationChanged?.();
  }

  /** Ouvre le feuillet dans l'éditeur, comme n'importe quel feuillet du
   * Binder — et le sélectionne au passage dans le Binder (même geste que
   * FirstPagePanel.openFrontFile). */
  private async openFile(file: TFile): Promise<void> {
    const leaf = this.plugin.getLeafForOpeningFile?.() || this.app.workspace.getLeaf(false);
    if (!leaf) return;
    await leaf.openFile(file, { active: true });
    if (file.parent) this.plugin.settings.binderSelectedPath = file.parent.path;
    await this.plugin.saveSettings?.();
  }

  private iconButton(parent: HTMLElement, icon: string, label: string): HTMLButtonElement {
    const button = parent.createEl("button", { cls: "clickable-icon" });
    setIcon(button, icon);
    setTooltip(button, label);
    button.setAttribute("aria-label", label);
    return button;
  }

}
