import type { App } from "obsidian";
import { projectStatuses as resolveProjectStatuses } from "./services/project-settings.js";
import { statusStoredValue } from "./services/project-taxonomy.js";

type ProjectStatus = { name?: string; color: string };

export const VIEW_SIDEBAR = "feuillets-view";
export const VIEW_BOARD = "feuillets-board";
export const VIEW_NOTES = "feuillets-notes";
export const VIEW_PROPERTIES = "feuillets-properties";
export const VIEW_RESEARCH = "feuillets-research";
export const VIEW_JOURNAL = "feuillets-journal";
export const VIEW_PROJECT = "feuillets-project";
export const VIEW_DOCX_REVIEW = "feuillets-docx-review";
export const VIEW_SIDEBAR_FEUILLETS = "feuillets-sidebar-view";
export const VIEW_PREVIEW = "feuillets-manuscript-preview";
/** LOT 1 — cœur technique uniquement (voir views/scrivenings-view.ts) : pas
 * encore d'entrée Binder/commande, la vue s'ouvre pour l'instant par
 * `setViewState({ type: VIEW_SCRIVENINGS, ... })`. */
export const VIEW_SCRIVENINGS = "feuillets-scrivenings";
/** UNIQUE vue Présentation — aperçu d'édition côte à côte avec l'éditeur
 * Markdown, ET surface de projection une fois passée en plein écran (voir
 * views/presentation-preview-view.ts). Il exista un temps une seconde vue
 * dédiée à la projection : deux onglets quasi identiques faisaient doublon,
 * et la projection est désormais un MODE de cette vue, pas un autre onglet. */
export const VIEW_PRESENTATION_PREVIEW = "feuillets-presentation-preview";
export const VIEW_EXTERNAL_PDF = "feuillets-external-pdf";

/** Statuts : entièrement personnalisables (nom + couleur), comme les
 * labels — plus de liste figée ni de couleur déterminée par la position.
 * Projet-scoped depuis le chantier « panneau Projet » : `ProjectMeta
 * .statuses` du projet actif si renseigné, sinon repli sur le réglage
 * global historique `settings.statuses` (tableau de `{name, color}`) — voir
 * services/project-settings.ts, seul point de résolution. "" (sans statut)
 * reste implicite, toujours en tête, jamais stocké comme entrée.
 * `app`/`settings` optionnels (repli sur le tableau global brut) pour ne
 * pas casser les rares appelants qui n'ont pas encore d'App sous la main.
 * @param {App} app
 * @param {FeuilletsSettings} settings
 * @returns {string[]}
 */
export function getProjectStatuses(app: App | null | undefined, settings: FeuilletsSettings | null | undefined): string[] {
  const statuses: ProjectStatus[] = app && settings
    ? resolveProjectStatuses(app, settings)
    : (settings && Array.isArray(settings.statuses)) ? settings.statuses : [];
  /* Stored value: the stable id for a built-in entry, the literal `name`
     for a legacy/custom one (services/project-taxonomy.ts) — never a
     translated display string, so this remains the exact value compared
     against frontmatter/filters, unchanged for every existing entry. */
  const values = statuses
    .map((s) => (s ? statusStoredValue(s).trim() : ""))
    .filter(Boolean);
  return ["", ...values];
}

/**
 * @param {App} app
 * @param {FeuilletsSettings} settings
 * @param {string} name
 * @returns {string|null}
 */
export function getStatusColor(app: App | null | undefined, settings: FeuilletsSettings | null | undefined, name: string): string | null {
  const statuses: ProjectStatus[] = app && settings
    ? resolveProjectStatuses(app, settings)
    : (settings && Array.isArray(settings.statuses)) ? settings.statuses : [];
  const found = statuses.find((s) => statusStoredValue(s) === name);
  return found ? found.color : null;
}

export const BOARD_OUTLINE_ICON = "list-tree";

/** Modes du panneau Cartes, dans l'ordre d'affichage — clé + libellé par
 * défaut (le mode "arcs" a un libellé recalculé dynamiquement ailleurs
 * selon le mode du projet, celui-ci n'est qu'un repli). */
export const BOARD_MODES = [
  ["board", "Cartes"],
  ["outline", "Plan"],
  ["arcs", "Chemin de fer"],
  ["timeline", "Chronologie"],
];

/** Panneaux latéraux qu'on peut masquer entièrement (icône du ruban et
 * commande d'ouverture retirées). Le binder et le panneau Cartes restent
 * toujours visibles : ce sont les surfaces de navigation principales. */
export const HIDEABLE_PANELS = [
  { key: "research", label: "Recherche", view: VIEW_RESEARCH },
  { key: "notes", label: "Notes", view: VIEW_NOTES },
  { key: "journal", label: "Journal & statistiques", view: VIEW_JOURNAL },
  { key: "project", label: "Édition", view: VIEW_PROJECT },
  { key: "docxReview", label: "Édition (révisions .docx + documents)", view: VIEW_DOCX_REVIEW },
];
