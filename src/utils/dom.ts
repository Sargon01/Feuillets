import { setIcon, MarkdownView } from "obsidian";
import type { App, TFile, WorkspaceLeaf } from "obsidian";
import { t } from "../i18n/index.js";
import type { FeuilletsEditorSurface } from "./scrivenings-editor-adapter.js";

type ObsidianElement = HTMLElement & {
  createDiv(options: { cls: string }): ObsidianElement;
  createSpan(options: { cls: string }): ObsidianElement;
  createEl(tag: string, options: { cls: string }): ObsidianElement;
  setText(text: string): void;
  setAttr(name: string, value: string): void;
  addEventListener(type: string, callback: (event: MouseEvent) => void | Promise<void>): void;
  querySelectorAll(selector: string): NodeListOf<ObsidianElement>;
  removeClass(name: string): void;
  addClass(name: string): void;
  scrollIntoView(options: ScrollIntoViewOptions): void;
};

type CollapsibleSettings = { collapsed: Record<string, boolean> };

/** Construit l'en-tête d'une section repliable (div section + head + chevron
 * + titre + icône/bouton optionnels + clic qui bascule l'état replié) et la
 * retourne pour que l'appelant y ajoute son propre contenu. `collapsed` et la
 * logique de calcul du repli restent à la charge de l'appelant (ex. la vue
 * Recherche force l'ouverture des sections pendant une recherche active). */
export function renderCollapsibleHead(container: ObsidianElement, {
  classes,
  title,
  icon,
  chevron = false,
  collapsed,
  collapseKey,
  settings,
  onToggle,
  manageCollapse = true,
  onCreate,
}: {
  classes: { section: string; head: string; icon: string; title: string; chevron?: string };
  title: string;
  icon?: string;
  chevron?: boolean;
  collapsed: boolean;
  collapseKey: string;
  settings: CollapsibleSettings;
  onToggle: () => void | Promise<void>;
  manageCollapse?: boolean;
  onCreate?: (event: MouseEvent) => void;
}) {
  const section = container.createDiv({ cls: classes.section });
  const head = section.createDiv({ cls: classes.head });

  if (chevron) {
    const chevronSpan = head.createSpan({ cls: classes.chevron || "feuillets-research-group-chevron" });
    setIcon(chevronSpan, collapsed ? "chevron-right" : "chevron-down");
  }

  if (icon) {
    const iconSpan = head.createSpan({ cls: classes.icon });
    setIcon(iconSpan, icon);
  }

  const titleEl = head.createSpan({ cls: classes.title });
  titleEl.setText(title);

  if (onCreate) {
    const addBtn = head.createEl("button", { cls: "clickable-icon" });
    setIcon(addBtn, "plus");
    addBtn.setAttr("aria-label", t("shared.createEntry", { title: title.toLowerCase() }));
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onCreate(e);
    });
  }

  head.addEventListener("click", () => {
    void (async () => {
      if (manageCollapse) {
        if (collapsed) delete settings.collapsed[collapseKey];
        else settings.collapsed[collapseKey] = true;
      }
      await onToggle();
    })();
  });

  return { section, head, titleEl };
}

export function iconBtn(parent: ObsidianElement, icon: string, tooltip: string, onClick?: (event: MouseEvent) => void) {
  const btn = parent.createEl("button", { cls: "clickable-icon" });
  setIcon(btn, icon);
  btn.setAttr("aria-label", tooltip);
  btn.setAttr("title", tooltip);
  if (onClick) btn.addEventListener("click", onClick);
  return btn;
}

export type HighlightActiveOptions = {
  /** Whether to reveal the newly active row in the Binder's own scroll
   * container. Defaults to `true` — the historical behavior for every
   * caller (internal link, command palette, next/previous sheet…). Pass
   * `false` only when the caller already knows the Binder's own scroll
   * position must stay untouched (see FeuilletsView.navigateToHeading: a
   * heading click already scrolled the EDITOR to the right place, and must
   * never also nudge the Binder's own scroll). */
  scroll?: boolean;
};

export function highlightActive(
  rootEl: ObsidianElement | null,
  activePath: string | null | undefined,
  options: HighlightActiveOptions = {}
) {
  if (!rootEl) return;
  rootEl
    .querySelectorAll(".is-active, .feuillets-dragover, .feuillets-dragging")
    .forEach((el) => {
      el.removeClass("is-active");
      el.removeClass("feuillets-dragover");
      el.removeClass("feuillets-dragging");
    });
  if (!activePath) return;
  rootEl
    .querySelectorAll(`[data-path="${CSS.escape(activePath)}"]`)
    .forEach((el) => {
      el.addClass("is-active");
      if (options.scroll === false) return;
      /* Révèle la scène active dans le Binder quand on y arrive par un
         lien interne, la palette de commandes ou "Feuillet suivant/
         précédent" — pas seulement par un clic direct dans la liste,
         qui la montre déjà forcément. "nearest" : ne bouge rien si déjà
         visible, pas de scroll parasite à chaque changement de fichier. */
      el.scrollIntoView({ block: "nearest" });
    });
}

export function isEditing(rootEl: ObsidianElement) {
  const a = document.activeElement;
  return a && rootEl.contains(a) && ["TEXTAREA", "INPUT"].includes(a.tagName);
}

/** Ouvre un fichier dans `leaf` en la rendant explicitement active pour
 * Obsidian. `leaf.openFile()` seul ne suffit pas : sans activation
 * explicite, l'événement "file-open" — dont dépendent les panneaux Notes
 * et Progression ainsi que le panneau Propriétés natif d'Obsidian — ne se
 * déclenche pas pour une feuille simplement révélée mais pas "active".
 *
 * Retourne le `Promise` réel de `leaf.openFile()` — historiquement
 * abandonné (`void`) ici, ce qui forçait certains appelants (voir le clic
 * simple du Binder, feuillets-view.ts) à deviner la fin de l'ouverture via
 * un délai arbitraire. L'ORDRE historique reste strictement identique
 * (`openFile()` déclenché puis `setActiveLeaf({ focus: true })` immédiatement
 * après, sans attendre) : seul le retour change, pour que les appelants qui
 * en ont besoin puissent désormais enchaîner sur la fin réelle de
 * l'ouverture. Un appelant historique en `void openFileActivating(...)` ou
 * en appel simple, sans `await`, garde exactement le même comportement. */
export function openFileActivating(app: App, leaf: WorkspaceLeaf, file: TFile): Promise<void> {
  const opening = leaf.openFile(file, { active: true });
  app.workspace.setActiveLeaf(leaf, { focus: true });
  return opening;
}

/** Comme openFileActivating, mais attend réellement l'ouverture du fichier
 * pour pouvoir positionner le curseur ensuite — utilisé juste après la
 * création d'un fichier, quand il faut placer l'autrice directement en
 * position d'écrire (voir NewProjectModal). `leaf.view` est le MarkdownView
 * du fichier qu'on vient d'y ouvrir : pas besoin d'une heuristique du genre
 * activeEditorAnywhere(), l'éditeur voulu est forcément celui-là. Place le
 * curseur en toute fin de fichier (après le frontmatter et les lignes vides
 * du corps), pas à la ligne 0 où l'utilisateur retaperait par-dessus
 * `---`. */
export async function openFileActivatingWithCursor(app: App, leaf: WorkspaceLeaf, file: TFile): Promise<void> {
  await leaf.openFile(file, { active: true });
  app.workspace.setActiveLeaf(leaf, { focus: true });
  if (leaf.view instanceof MarkdownView) {
    const editor = leaf.view.editor;
    const lastLine = editor.lastLine();
    editor.setCursor({ line: lastLine, ch: editor.getLine(lastLine).length });
    editor.focus();
  }
}

/** Sélectionne [start, end] dans `editor` et fait défiler jusque-là. Borne
 * sur la longueur réelle du document ouvert : le contenu a pu changer depuis
 * que les offsets ont été calculés (ex. entre un scan et le clic sur un
 * résultat). Utilitaire générique — pas de dépendance à un domaine
 * particulier (notes de bas de page, résultats d'analyse…), pour être
 * réutilisé plutôt que ré-écrit à chaque nouvelle fonctionnalité de
 * navigation par offset. */
export function selectRange(editor: FeuilletsEditorSurface, start: number, end: number): void {
  const max = editor.getValue().length;
  const from = editor.offsetToPos(Math.max(0, Math.min(max, start)));
  const to = editor.offsetToPos(Math.max(0, Math.min(max, end)));
  editor.setSelection(from, to);
  editor.scrollIntoView({ from, to }, true);
  editor.focus();
}

/** Ouvre `file` (dans une feuille existante ou nouvelle), attend
 * l'ouverture, puis sélectionne [start, end] — combine openFileActivating et
 * selectRange pour le cas courant "aller à ce passage d'un AUTRE fichier".
 * L'attente est nécessaire (contrairement à openFileActivating) : sans elle
 * `leaf.view` est encore la vue précédente au moment de chercher l'éditeur. */
export async function openFileAndSelectRange(
  app: App,
  leaf: WorkspaceLeaf,
  file: TFile,
  start: number,
  end: number
): Promise<void> {
  await leaf.openFile(file, { active: true });
  app.workspace.setActiveLeaf(leaf, { focus: true });
  if (leaf.view instanceof MarkdownView) {
    selectRange(leaf.view.editor, start, end);
  }
}

export function getActiveFileSafe(app: App) {
  // 1. Tenter via le fichier actif du workspace (très fiable si un onglet d'écriture est actif)
  const active = app.workspace.getActiveFile();
  if (active) return active;

  /* 2. Tenter via la feuille la plus récemment active (très utile quand le
     focus est dans la barre latérale) — remplace l'ancien recours à
     `workspace.activeLeaf`, déprécié par l'API Obsidian ; getMostRecentLeaf
     couvre le même besoin sans dépendre d'une propriété retirée. */
  const recentLeaf = app.workspace.getMostRecentLeaf();
  const recentFile = recentLeaf && (recentLeaf.view as { file?: TFile }).file;
  if (recentFile) {
    return recentFile;
  }

  // 3. Repli sur le premier onglet Markdown disponible
  const leaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf of leaves) {
    const leafFile = (leaf.view as { file?: TFile }).file;
    if (leafFile) {
      return leafFile;
    }
  }
  return null;
}
