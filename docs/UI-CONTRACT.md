# Contrat d’interface — Feuillets

Ce document formalise et sanctuarise la grammaire visuelle, structurelle et ergonomique actuelle de Feuillets. Son objectif n’est pas d’introduire une nouvelle identité visuelle ni un framework graphique, mais de préserver la cohérence existante, réduire la complexité et éviter les microcorrections en chaîne lors des évolutions futures.

Toute modification d’interface doit respecter ce contrat. Les particularités fonctionnellement justifiées sont explicitement encadrées à la [section 8](#8-exceptions-fonctionnelles-documentées).

---

## 1. Principes visuels fondamentaux

1. **Intégration native Obsidian.** Feuillets s’appuie sur les variables CSS natives d’Obsidian (`--background-*`, `--text-*`, `--interactive-accent`, `--font-interface`, `--font-ui-*`, `--size-4-*`, `--radius-*`). Aucune couleur de chrome d’interface ne doit être codée en dur (hex/rgb/rgba) hors exceptions documentées.
2. **Sobriété sans surcharge visuelle.** Les panneaux latéraux reposent sur le fond du panneau (`--background-secondary` / `--background-secondary-alt`, ou `transparent` lorsque `body.feuillets-transparent-panels` est actif). Ne pas enfermer une sous-page latérale dans un bloc opaque `--background-primary` ni empiler des bordures ou cartes superflues.
3. **Lisibilité permanente en thèmes clair et sombre.** Ne pas écrire de règles spécifiques `.theme-light` / `.theme-dark` sauf besoin de contraste démontré. Les barres d’actions permanentes doivent rester lisibles au repos dans les deux thèmes : **ne pas estomper les barres d’actions permanentes à `opacity: 0.25`** (utiliser `color: var(--text-muted)` au repos et `var(--text-normal)` au survol). Le bouton principal **Exporter** conserve un vrai style `.mod-cta`.
4. **Cloisonnement CSS strict.** Toute règle CSS de Feuillets doit être scopée sous une classe `.feuillets-*` (ou `body.feuillets-*` / `.cm-*` pour les extensions éditeur). Ne jamais cibler un sélecteur Obsidian global nu (`.modal button`, `.setting-item`, `.clickable-icon`).
5. **Réutilisation avant création.** Aucune nouvelle dépendance, aucun framework graphique supplémentaire. Toute nouvelle interface réutilise les composants et classes de référence ci-dessous.

---

## 2. Typographie, casse et tokens

### Police et échelle typographique

| Rôle | Variable CSS | Graisse / casse | Couleur |
|---|---|---|---|
| Police d’interface (tous panneaux, barres, modales) | `var(--font-interface)` | — | `var(--text-normal)` |
| Titre de sous-page / titre de modale | `var(--font-ui-medium)` | `var(--font-semibold)`, casse phrase | `var(--text-normal)` |
| **Titre de section** (panneaux latéraux et groupes) | `var(--font-ui-small)` | `var(--font-semibold)`, **`text-transform: uppercase`**, `letter-spacing: 0.05em` | `var(--text-muted)` |
| **Ligne de navigation** (tous niveaux) | `var(--font-ui-small)` | `var(--font-normal)` (actif : `var(--font-semibold)`), **casse phrase** | `var(--text-normal)` |
| Libellé de contrôle, champ, élément d’arborescence | `var(--font-ui-small)` | `var(--font-normal)` (sélectionné : `var(--font-semibold)`) | `var(--text-normal)` / `var(--text-muted)` |
| Sous-titre, compteur, statut secondaire, bouton Retour | `var(--font-ui-smaller)` | `var(--font-normal)`, casse phrase | `var(--text-muted)` / `var(--text-faint)` |

**Règle de casse sanctuarisée :**
- Les **majuscules (`uppercase`)** sont réservées **exclusivement aux titres de section** (et intitulés de groupes structurants).
- Les **lignes de navigation** (accueil d’onglet, sommaires de sous-pages, entrées secondaires) utilisent la **casse phrase** (première lettre en majuscule, sans forçage `uppercase`).

*Ne pas introduire de tailles arbitraires en `px` ou `em` (`10.5px`, `12px`, `0.82em`) pour le chrome UI.*

### Espacements et rayons

- **Espacements :** utiliser l’échelle native Obsidian `var(--size-4-1)` (4 px), `var(--size-4-2)` (8 px), `var(--size-4-3)` (12 px), `var(--size-4-4)` (16 px). L’espacement `2px` est toléré uniquement entre deux lignes denses consécutives.
- **Rayons :** `var(--radius-s)` pour boutons, champs, lignes et badges ; `var(--radius-m)` pour cartes, panneaux flottants et popovers ; `var(--radius-l)` réservé aux sélections pilules du Classeur.

---

## 3. Contraintes dimensionnelles

Les dimensions ci-dessous préservent la densité de Feuillets tout en respectant l’accessibilité (cibles cliquables confortables, lecture claire) et les traductions :

| Élément | Contrainte dimensionnelle | Référence CSS |
|---|---|---|
| Barre d’en-tête principale (`Classeur`, `Tableau`, `Onglets latéraux`) | Hauteur `40px` fixe (`padding: 0 10px`, onglets latéraux `0 6px`) | `.feuillets-header`, `.feuillets-board-bar`, `.feuillets-sidebar-tab-bar` |
| Bouton-icône de barre d’actions | `28 × 28px`, `padding: 0`, icône SVG `16 × 16px` (`26px` toléré dans la barre du Classeur pour maintenir les 7 icônes sur une ligne à 250 px) | `styles.css` (barres unifiées) |
| Bouton-icône secondaire dans une ligne | `24–26px`, icône SVG `14 × 14px` | `.clickable-icon` en ligne |
| Icône de ligne de propriété / métadonnée dense | `13 × 13px` | `.feuillets-properties-row > .feuillets-cell-icon svg` |
| Chevron (arborescence, navigation, section repliable) | `12–14px` (Lucide `chevron-right` / `chevron-down`) | `--feuillets-binder-chevron-w: 14px`, `.feuillets-rewrite-chevron` |
| Ligne de navigation latérale | Hauteur `28–32px`, `padding: var(--size-4-1) var(--size-4-2)`, `gap: var(--size-4-2)` | Ligne de navigation unifiée |
| Réglage `new Setting()` compacté (Édition, Carnets) | `padding: var(--size-4-1) 0` (3–4 px verticaux), `min-height: 0`, fond transparent, séparateur discret | `.feuillets-layout-inspector .setting-item`, `.feuillets-setting-compact` |
| Ligne de propriété YAML (Feuillet) | `min-height: 22–24px`, `padding: 2px 0`, `gap: 6px` | `.feuillets-properties-row` |
| Contrôle de saisie compact (`input`, `select`) | Hauteur `24–28px` (`20–24px` dans `.feuillets-properties-row`) | `.feuillets-properties-row`, `.feuillets-layout-toolbar select` |
| Largeur de modale | Définie sur `modalEl` avec `max-width: 92vw` (jamais `min-width` rigide sans borne `max-width` sur `contentEl`) | `.feuillets-feuil-import-modal`, `.feuillets-compile-selection-modal` |

---

## 4. Composants canoniques et classes de référence

| Famille | Référence validée | Règles d’implémentation et classes à réutiliser |
|---|---|---|
| **Barre d’en-tête principale** | **Classeur** (`.feuillets-header`) + **Barre d’onglets latérale** (`.feuillets-sidebar-tab-bar`) | Hauteur `40px`, sans bordure ni ombre, icônes `16px`, boutons `28 × 28px`, lisibles au repos (sans `opacity: 0.25`). Séparateur interne : `.feuillets-bar-sep`. |
| **Barre d’actions contextuelle** | Barre d’Édition (`.feuillets-sidebar-edition-actions` + `ExportPanel.renderQuickBar()`) | Boutons-icônes de largeur identique (`28 × 28px`, `flex: 0 0 28px`), lisibles au repos ; action principale **Exporter** en `.mod-cta` réel (`flex: 0 0 auto; white-space: nowrap`). |
| **Bouton-icône** | Modèle `EditionDocsContent.iconBtn` (`src/ui/edition-docs-content.ts`) → à unifier dans `iconBtn()` (`src/utils/dom.ts`) | Toujours `<button type="button" class="clickable-icon">`, `setIcon()`, `setTooltip()` et `aria-label`. **Ne jamais poser `title` en doublon de `setTooltip()`.** Utiliser `"more-horizontal"` pour tous les boutons « Plus d’actions » (jamais `"ellipsis"`). |
| **Ligne de navigation latérale** | **Accueil Relecture** (`SidebarFeuilletsView.renderHomeRow`) + accessibilité **Feuillet → Historique** (`NotesView.renderHistoryRow`) | Casse phrase ; icône optionnelle `14px` à gauche ; libellé (`min-width: 0`) ; statut/compteur discret optionnel ; **chevron `chevron-right` aligné à droite par CSS (`margin-inline-start: auto`)**. Élément focusable (`<button type="button">` ou `role="button" tabindex="0"` + Entrée/Espace), **sans `<button>` enfant imbriqué**. |
| **Barre de retour** | **`SidebarFeuilletsView.renderBackBar`** (`.feuillets-notes-back-bar` > `button.feuillets-back-btn` > `span.feuillets-back-icon`) | Toujours l’icône Lucide **`arrow-left`** suivie d’un **libellé court** (nom du parent nu : « Édition », « Composition », « Mise en page », « Relecture », « Feuillet », « Statistiques », etc. — jamais `chevron-left`, jamais « Retour à … »). **Une seule barre de retour visible à la fois** : quand un enfant affiche son propre retour, le parent retire le sien du DOM. |
| **Section repliable** | **`createCarnetSection`** (`src/ui/carnet-section.ts`) couplé à `settings.collapsed` (`renderCollapsibleHead`) | En-tête en `<button type="button">` avec `aria-expanded` et `aria-controls`, titre en majuscules (`.feuillets-notes-section-title`), **chevron `chevron-right`/`chevron-down` aligné à droite**. Ne jamais appliquer `cursor: pointer` ni `.feuillets-notes-section-head` à un titre non interactif. |
| **Réglages d’Édition et de Carnets** | **`new Setting()` compacté** (`.feuillets-layout-inspector .setting-item` / `.feuillets-setting-compact`) | Grammaire unique dans Édition (mode projet, mode document éditorial, Composition, Première page, Mise en page) et dans Carnets, en préservant la densité visuelle de Feuillets (`padding: 3–4px 0`, fond transparent, séparateurs légers). Ne pas mélanger cases à cocher `.feuillets-edition-row` et interrupteurs `new Setting().addToggle()` sur un même écran. Un champ vide doit rester visuellement perceptible (placeholder ou bordure discrète). |
| **Propriétés YAML (Feuillet)** | `.feuillets-properties-row` (`styles.css`) | Conservée pour l’édition compacte des métadonnées YAML du feuillet (icône `13px`, clé `34%`, valeur inline sans boîte au repos, action suppression au survol). |
| **Arborescence** | **Classeur unifié** (`--feuillets-binder-depth`, colonnes fixes chevron/icône) + accessibilité d’`ExternalResearchPanel` | **Chevron à gauche** (`chevron-right` / `chevron-down`). Indentation pilotée par variable CSS (`--feuillets-binder-depth` ou `--feuillets-tree-depth`), plus par `style.paddingLeft` inline. Navigation clavier et `aria-expanded` sur les dossiers. |
| **Modale de formulaire** | **`NewProjectModal` / `FeuilProjectImportModal`** (`styles.css`, section `.feuillets-feuil-import-modal`) | Largeur sur `modalEl` avec `max-width: 92vw`. Titre via `this.setTitle()` (ou unique `h3`). Pied `.feuillets-modal-buttons` avec `gap: var(--size-4-2)` : **Annuler à gauche, action principale (`.mod-cta` ou `.mod-warning`) à droite**. `onClose()` vide toujours `contentEl`. |
| **Menu contextuel** | `new Menu()` natif Obsidian | `setIcon()` sur les actions, `setChecked()` (sans icône) sur les filtres/choix, `setIsLabel(true)` pour les titres de section, `setWarning(true)` pour les actions destructrices, `addSeparator()` entre groupes. Sous-menus protégés par `!Platform.isMobile && typeof item.setSubmenu === "function"`. |
| **Popover flottant** | **`AnnotationPopover`** (`src/ui/annotation-popover.ts`) + `src/utils/floating-position.ts` | Borné au viewport avec bascule verticale haut/bas, fermeture par `Escape` et clic extérieur, respect d’`ownerDocument`. |

### Positionnement des chevrons (règle transversale)

- **À gauche du libellé :** arborescences hiérarchiques (Classeur, groupes et sous-dossiers Recherche, arbres Plan et modales d’arborescence).
- **À droite du libellé (`margin-inline-start: auto` en CSS) :** lignes de navigation latérales et sections repliables de panneau.
- Toujours rendus par `setIcon(..., "chevron-right" | "chevron-down")` — jamais par glyphe Unicode (`▸`, `▾`, `‹`, `›`).

### États interactifs canoniques

- **Survol :** `background: var(--background-modifier-hover)`, texte `var(--text-normal)`.
- **Actif / sélectionné en liste :** `background: color-mix(in srgb, var(--interactive-accent) 18%–20%, transparent)`, `color: var(--text-normal)`, `font-weight: var(--font-semibold)`.
- **Onglet actif :** `color: var(--interactive-accent)` + filet inférieur `2px solid var(--interactive-accent)`.
- **Bouton mode actif :** `.feuillets-mode-active`.
- **Désactivé :** `:disabled` avec `opacity: var(--icon-opacity-inactive)` (ou `0.35–0.4`), `cursor: default`.
- **Focus clavier :** `:focus-visible` visible (`outline: 2px solid var(--background-modifier-border-focus); outline-offset: 1px`).
- **Classes d’état à privilégier :** `.is-active`, `.is-selected`, `.is-collapsed`, `.feuillets-mode-active` (ne pas introduire de synonymes locaux tels que `.mod-active` ou `.feuillets-multiselected`).

---

## 5. Règles de navigation et stabilité fonctionnelle

1. **Profondeur maîtrisée :** viser **2 niveaux** dans un panneau latéral (3 niveaux maximum pour un inspecteur spécialisé).
2. **Une page à la fois :** les sous-pages remplacent leur page parente dans le même conteneur, avec une unique barre de retour vers le parent immédiat.
3. **Géographie stabilisée :** les évolutions UI ne déplacent pas de fonction majeure (cf. `docs/NOTE-DE-MAINTENANCE.md`). En particulier, **le Dossier éditorial appartient au Classeur et ne doit pas être réintroduit dans Édition**.
4. **Préservation du contexte :** un rafraîchissement provoqué par une sauvegarde ou une mise à jour d’Aperçu ne doit ni fermer la sous-page active, ni réinitialiser le scroll, ni faire perdre le focus.

---

## 6. Adaptation aux panneaux étroits, traductions et comportements contextuels

Tout panneau latéral (Classeur et barre latérale Feuillets) doit rester exploitable sans débordement horizontal involontaire à **250 px, 300 px et 400 px**, en **français** et en **anglais** (et résister à l’expansion des 6 locales maintenues, notamment l’allemand) :

1. **Container queries privilégiées (`@container`)** plutôt que `@media`, car la largeur d’un panneau latéral est indépendante de la fenêtre :
   - `≤ 280px` : masquer les résumés/statuts secondaires non indispensables et resserrer les paddings ;
   - `≤ 360px` : autoriser le passage sur deux lignes des paires libellé/champ longues (`Setting` ou propriété).
2. **Protection contre la troncature brutale :** tout conteneur flex contenant un libellé, un `<select>` ou un `<input>` porte `min-width: 0`. Les libellés longs s’ellipsent proprement (`overflow: hidden; text-overflow: ellipsis`) avec infobulle complète plutôt que de pousser le chevron ou de déborder.
3. **Bilinguisme et multilinguisme :** zéro texte visible en dur ; toute chaîne passe par `t("...")` et est ajoutée dans `src/i18n/fr.ts`, `src/i18n/en.ts` et les locales maintenues. Prévoir ~30 % de marge de longueur sur les boutons et libellés courts.
4. **États contextuels :** lorsqu’un panneau s’adapte au fichier actif (ex. Édition en mode document éditorial, Recherche scopée à un espace), afficher un repère contextuel sobre et retirer les contrôles non applicables sans déséquilibrer la barre d’actions.

---

## 7. Accessibilité

- Tout élément cliquable est un vrai `<button type="button">`, `<a href>`, `<input>`, `<select>`, ou porte `role="button" tabindex="0"` avec gestion de `Enter` et `Space` — jamais un `<span>`/`<div>` muet.
- **Aucun élément interactif imbriqué** (interdit de placer un `<button>` à l’intérieur d’un `div[role="button"]`).
- Chaque bouton-icône porte un `aria-label` traduit ; chaque icône purement décorative porte `aria-hidden="true"`.
- Les barres d’onglets utilisent `role="tablist"`, `role="tab"`, `aria-selected`, `tabindex` tournant et navigation clavier fléchée.
- Les champs et sélecteurs disposent d’un libellé accessible (`aria-label` ou association directe).

---

## 8. Exceptions fonctionnelles documentées

Les écarts ci-dessous sont **intentionnels et autorisés** ; toute nouvelle exception doit être justifiée dans ce document ou en commentaire court au point d’usage :

| Exception | Justification |
|---|---|
| Fond papier blanc fixe (`#ffffff` / `#111111`) sur l’Aperçu paginé et `TitlePageMiniature`, et couleurs fixes des rôles sémantiques en Présentation | Représentent une page imprimée ou une diapositive projetée, indépendantes du thème clair/sombre de l’interface. |
| Styles inline calculés dynamiquement (coordonnées de popover, largeur du split `--feuillets-tree-w`, échelle de miniature, pourcentage de barres, hauteur d’auto-resize textarea, couleurs de statut/label utilisateur, rails narratifs) | Valeurs issues de la géométrie temps réel ou des données utilisateur, non exprimables par une classe statique. |
| Barre d’Aperçu auto-masquée au repos (`.feuillets-preview-toolbar` `opacity: 0` → `:hover`/`:focus-within`) | Lecture immersive du document composé sans chrome permanent. |
| Contrôles de page de titre injectés dans l’iframe de `PreviewView` via `<style>` embarqué | Isolation DOM stricte de l’iframe d’aperçu. |
| Isolation d’événements et positionnement Canvas dans `appearance-toolbar.ts` et `canvas-binder-plan-outliner.ts` | Coexistence obligatoire avec le moteur pan/zoom/sélection natif d’Obsidian Canvas. |
| Réglage explicite `gridTemplateColumns` / `zoom` dans Tableau Cartes et défilement horizontal intentionnel du tableau Plan / Couloirs | Ergonomie spécifique aux grandes grilles tabulaires et à la taille personnalisable des cartes. |
| Absence de bouton de création sur les dossiers externes dans Recherche (`ExternalResearchPanel`) | Contrat produit : les dossiers externes associés sont en navigation seule. |
| Absence d’icône sur les entrées cochables (`.setChecked()`) des menus de filtres et choix | Évite la surcharge visuelle avec la coche native Obsidian. |

---

## 9. Pratiques interdites

1. `setAttr("style", ...)`, `attr: { style: ... }` ou `.style.*` pour une propriété CSS statique (utiliser `styles.css`).
2. Sélecteur CSS global non préfixé affectant Obsidian hors Feuillets (`.modal button`, `.setting-item`, `.clickable-icon` nus).
3. Duplication d’un sélecteur déjà défini dans `styles.css` : modifier ou factoriser la règle source au lieu d’empiler une surcharge en fin de fichier.
4. Contournement d’une règle Feuillets par sélecteur d’ID (`#feuillets-sidebar-panel`) ou `!important` : corriger la règle fautive à la source.
5. Glyphes Unicode (`▸`, `▾`, `‹`, `›`, `↑`, `↓`, `⋮⋮`) à la place d’icônes Lucide (`setIcon`).
6. Doublon `setTooltip()` + attribut HTML `title` sur un même élément.
7. Estompage à faible opacité (`opacity: 0.25`) sur une barre d’actions permanente.
8. Ajout d’un nouveau framework graphique, d’une nouvelle dépendance UI ou de rapports/captures de recette dans le dépôt (ne pas recréer `docs/validation`).
9. Suppression d’un composant historique sur la seule absence d’import statique sans avoir vérifié les imports dynamiques (`import(...)`), les anciens types de vue/workspace persistés, les commandes et la compatibilité ascendante.

---

## 10. Validation visuelle et ordre de maintenance

### Procédure de validation avant clôture d’un chantier UI

1. Exécuter les vérifications automatisées du dépôt : `npm test`, `npm run build`, `npm run lint`, `npm run lint:obsidian`.
2. Pour tout changement visible non trivial, effectuer une recette dans une **instance isolée d’Obsidian** avec profil et coffre jetables hors dépôt (`/tmp`, jamais le coffre personnel) couvrant :
   - largeurs de panneau : **250 px, 300 px, 400 px** ;
   - thèmes **clair** et **sombre** ;
   - interfaces **française** et **anglaise** ;
   - états **ordinaires** et **contextuels** (manuscrit vs Dossier éditorial, survol, focus clavier, actif, vide).
3. Conserver les rapports et captures de recette **hors du dépôt** (ne pas recréer `docs/validation`).
4. Distinguer explicitement ce qui relève d’une analyse statique, d’un test automatisé et d’une observation visuelle réelle dans Obsidian.

### Ordre de maintenance retenu

1. Contrat d’interface (`docs/UI-CONTRACT.md` et `AGENTS.md`).
2. Garde-fous automatisés avec baseline décroissante (sans nouvelle dépendance).
3. Assainissement CSS (suppression des fuites globales, doublons, conflits et classes mortes).
4. Mutualisation des composants partagés (`iconBtn`, `renderBackBar`, `renderNavRow`, section repliable).
5. Simplification du panneau Édition.
6. Suppression vérifiée du code historique inutilisé (après contrôle des usages dynamiques et de la compatibilité ascendante).
