## Imported Claude Cowork project instructions

## Contrat d’interface et discipline UI (Feuillets)

Avant toute modification touchant `styles.css`, `src/views/`, `src/ui/`, `src/settings/` ou `src/carnet/`, lire `docs/UI-CONTRACT.md` et respecter le contrat d’interface, y compris ses exceptions documentées.

Le contrat et les règles ci-dessous s’appliquent aux nouvelles modifications. Celles-ci ne doivent ni introduire de nouveaux écarts ni aggraver les écarts existants. La mise en conformité du code historique peut s’effectuer progressivement, en résorbant les écarts recensés dans la baseline selon l’ordre de maintenance ci-dessous.

1. **Préserver l’identité existante sans ajout d’outillage.** Aucun redesign, aucune nouvelle dépendance, aucun framework graphique supplémentaire et aucun enrichissement fonctionnel hors périmètre. Réutiliser les variables natives Obsidian (`--size-4-*`, `--font-ui-*`, `--radius-*`, `--text-*`, `--background-*`, `--interactive-accent`, `--font-interface`) et les composants de référence documentés dans `docs/UI-CONTRACT.md`.
2. **Grammaires unifiées et arbitrages verrouillés.**
   - **Réglages d’Édition et de Carnets :** utiliser `new Setting()` compacté en préservant la densité visuelle de Feuillets (ne pas mélanger cases à cocher `.feuillets-edition-row` et toggles `new Setting()` sur un même écran).
   - **Barres d’actions permanentes :** jamais d’`opacity: 0.25` au repos ; conserver un contraste lisible en clair comme en sombre (`--text-muted` → `--text-normal` au survol) et un vrai style `.mod-cta` pour le bouton **Exporter**.
   - **Barres de retour :** icône Lucide `arrow-left` + libellé court (nom du parent nu : « Édition », « Composition », etc.) via `.feuillets-notes-back-bar` / `.feuillets-back-btn` ; une seule barre de retour visible par niveau.
   - **Casse :** majuscules (`uppercase`) réservées aux titres de section ; casse phrase pour toutes les lignes de navigation.
   - **Chevrons :** Lucide `chevron-right` / `chevron-down` uniquement (jamais `▸`, `▾`, `‹`, `›`) ; **à gauche** dans les arborescences, **à droite** (`margin-inline-start: auto` en CSS) dans les lignes de navigation et sections repliables.
   - **Modales :** largeur bornée sur `modalEl` (`max-width: 92vw`), `onClose()` vidant `contentEl`, pied `.feuillets-modal-buttons` (`gap: var(--size-4-2)`) avec **Annuler à gauche** et **action principale (`.mod-cta` / `.mod-warning`) à droite**.
   - **Menus contextuels :** `new Menu()` natif, `setIsLabel(true)` pour les titres de section, `setWarning(true)` pour les actions destructrices, sous-menus gardés par `!Platform.isMobile && typeof item.setSubmenu === "function"`.
3. **Zéro CSS toxique, zéro style statique inline.**
   - Interdiction de `setAttr("style", ...)`, `attr: { style: ... }` ou `.style.*` pour du CSS statique (seuls les styles dynamiques calculés documentés dans `docs/UI-CONTRACT.md` sont autorisés).
   - Scoper toute règle CSS sous `.feuillets-*` (jamais `.modal button`, `.setting-item` ou `.clickable-icon` nus).
   - Ne jamais dupliquer un sélecteur dans `styles.css` ni contourner une règle existante par `#id` ou `!important` : corriger la règle source.
4. **Accessibilité, icônes et géographie stable.**
   - Boutons-icônes en `<button type="button" class="clickable-icon">` avec `setIcon()`, `setTooltip()` et `aria-label` — jamais `title` en doublon de `setTooltip()`.
   - Tout élément interactif est accessible au clavier (`Enter`/`Space`, `:focus-visible`) sans élément interactif imbriqué (`<button>` dans `role="button"` interdit).
   - Respecter la géographie stabilisée (`docs/NOTE-DE-MAINTENANCE.md`) : le Dossier éditorial reste dans le Classeur et ne doit pas être réintroduit dans Édition.
5. **Panneaux étroits et traductions.** Tout panneau latéral doit fonctionner sans débordement horizontal involontaire à **250 px, 300 px et 400 px**, en **clair et sombre**, en **français et anglais** (et supporter les 6 locales maintenues via `t("...")`). Privilégier `@container` et `min-width: 0`.
6. **Suppression sécurisée du code historique.** Ne jamais considérer un composant ou fichier comme supprimable sur la seule absence d’import statique : vérifier impérativement les imports dynamiques (`import(...)`), les anciens types de vue/workspace persistés, les migrations de réglages, les commandes et la compatibilité ascendante.
7. **Validation et propreté du dépôt.**
   - Exécuter `npm test`, `npm run build`, `npm run lint` et `npm run lint:obsidian`.
   - Ne jamais créer ni recréer `docs/validation` : les rapports, profils isolés et captures de recette visuelle restent **hors du dépôt** (`/tmp`) et ne touchent jamais au coffre personnel.
   - Ne jamais présenter une analyse statique ou un test stub comme une validation visuelle réelle dans Obsidian.
8. **Ordre de maintenance UI.** Respecter la séquence : (1) Contrat d’interface → (2) Garde-fous automatisés à baseline décroissante → (3) Assainissement CSS → (4) Mutualisation des composants → (5) Simplification du panneau Édition → (6) Suppression vérifiée du code historique inutilisé.
