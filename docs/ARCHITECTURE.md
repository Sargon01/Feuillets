# Architecture technique — Feuillets

> Document de maintenance. Cette page décrit l’architecture fonctionnelle actuelle ; les noms de fichiers sont ceux du code.

## Principe général

Feuillets reste un plugin Obsidian TypeScript. Le manuscrit n’est pas stocké dans un format propriétaire : les fichiers Markdown et les dossiers du coffre restent la source de vérité.

`src/main.ts` orchestre l’instance du plugin, les vues, commandes, migrations de réglages, événements du coffre et façades utilisées par les composants. Les règles métier testables sont déplacées dans `src/services/`, `src/utils/` et les composants DOM de `src/ui/` lorsque possible.

L’usage optionnel de `MenuItem.setSubmenu()` est protégé par détection de capacité ; s’il est absent, les actions de note de bas de page restent accessibles à plat.

## Surfaces principales

### Classeur — `views/feuillets-view.ts`

Le Classeur gère la navigation du manuscrit : ordre, dossiers, feuillets, sélection multiple, recherche, filtres, drag/drop, isolation et intégration avec Continu.

Le Classeur propose un mode simple et une double vue :

- à gauche, une navigation **Manuscrit**, **Recherche**, **Espaces** et **Coffre** ;
- à droite, le Classeur de travail qui reflète l’espace actif.

Les réglages historiques `binderLayout`, `binderSelectedPath`, `binderTreeWidth`, `binderTreeCollapsed`, `binderListCollapsed` et `binderSplitRecursive` restent la base de compatibilité du layout. Le volet Coffre ne modifie ni la portée du projet, ni l’isolation, ni la sélection, ni Continu.

### Tableau — `views/board-view.ts`

Le Tableau est l’un des environnements de structure du plugin et projette les mêmes fichiers sous quatre modes : **Cartes**, **Plan**, **Chemin de fer** et **Chronologie**. Les modules de portée, de plan et de chronologie sont notamment séparés dans `views/board-scope.ts`, `views/board-outline.ts` et `views/board-timeline.ts`.

Le **Plan** est la représentation structurelle tabulaire du manuscrit. Il ne doit pas être confondu avec `Composition → Structure`, qui configure des règles de numérotation/compilation.

### Carnet — `src/carnet/`

Le Carnet repose sur le **Canvas natif d’Obsidian**. Le Carnet global conserve le flux historique de `services/canvas-board.ts`; les Carnets attachés aux dossiers sont gérés par `src/carnet/core/folder-carnets.ts`.

Une registration de Carnet de dossier associe une portée relative à un UUID stable. Le fichier Canvas correspondant vit dans l’espace Ressources Feuillets sous `Carnets/<uuid>.canvas` : le nom ou le chemin courant du dossier n’est donc pas l’identité du Canvas. `path-reference-maintenance.ts` et le lifecycle du Carnet assurent la maintenance lors des changements de chemins et suppressions.

Lorsqu’un dossier Recherche est explicitement associé à un dossier Binder et que l’association est non ambiguë, `folder-carnets.ts` résout un **propriétaire canonique** : les deux points d’entrée peuvent ouvrir le même Carnet logique sans déplacer le dossier Recherche.

`src/carnet/canvas/adapter.ts` isole les opérations Canvas nécessaires au noyau. Le drag/drop Feuillets → Carnet crée de vrais FileNodes et ne modifie jamais le fichier Markdown source. Les Canvas ordinaires qui ne sont pas reconnus comme Carnets Feuillets ne sont pas interceptés.

Les blocs stables documentés pour le Carnet sont :

- **Mindmap** — `src/carnet/blocks/mindmap/` : modèle parent/enfant, layout déterministe, reparentage protégé contre les cycles, repli persistant, orientations horizontale/verticale ; les opérations restent scopées au bloc et ne touchent pas les cartes/edges libres voisines ;
- **Plan du Binder** — `src/carnet/blocks/plan/` + `src/ui/canvas-binder-plan-outliner.ts` : état du Plan stocké dans un TextNode Canvas, UI d’outliner et état `dirty` distinct du Binder réel ;
- **pont Plan → Binder** — `src/carnet/bridges/binder.ts` : lecture canonique via `getOrderedChildren()`, preflight complet avant écriture, application par les primitives Binder existantes, puis réconciliation du Plan.

Le Plan n’écrit jamais dans le Vault depuis son renderer. Toute mutation réelle passe par le bridge Binder et l’action utilisateur **Appliquer au Binder**. Un changement concurrent du Binder invalide l’empreinte de base et force un Actualiser avant application.

`src/integrations/advanced-canvas.ts` reste une intégration optionnelle. Le clavier du Plan et le modèle Mindmap ne dépendent pas d’Advanced Canvas ; l’absence du plugin ne doit pas rendre un Carnet inutilisable.

L’atelier libre est porté par `canvas/note-style.ts`, `note-size.ts`, `text-style.ts`, `text-anchors.ts`, `edge-style.ts` et `map-routing.ts`. `drop-links.ts` convertit certains glissements natifs entre notes libres en relations, sans réordonner le Binder. `stack-notes.ts` réalise un placement ponctuel ; `dynamic-stack.ts` stocke l’appartenance persistante et réajuste les hauteurs.

`ui/carnets-content.ts` et `ui/carnet-default-styles.ts` exposent le panneau Carnets. `core/workspace-context.ts` conserve l’identité de la vue ciblée pendant les interactions latérales ; `canvas/workspace-binding.ts` applique les valeurs de création aux nouveaux éléments admissibles, sans restyler les imports, les éléments existants ou les blocs structurés.

Le point d’entrée `main.ts::openVisualOutline()` reconstruit le Plan dans le **Carnet global**, depuis le manuscrit complet. La capacité du modèle à reconnaître un Plan de dossier ne doit pas devenir une promesse de portée locale pour cette commande.

### Continu — `views/scrivenings-view.ts` + `services/scrivenings-document.ts`

Continu assemble une `CompileScope` dans un seul `EditorView` CodeMirror. Les séparations entre fichiers sont protégées ; les modifications sont redistribuées vers les fichiers sources.

Il n’existe aucun fichier manuscrit composite persistant. Le modèle continu est un document de travail reconstruit depuis les sources et la portée courante.

### Réorganisation du texte — `src/utils/paragraph-reorder-core.ts` + `src/utils/text-fragment-reorder-core.ts`

Le cœur de réorganisation est pur et séparé du DOM et du Vault. `src/utils/cm-paragraph-reorder.ts` l’adapte à CodeMirror ; `src/utils/cm-scrivenings.ts` permet d’utiliser la même extension dans l’éditeur Markdown et dans Continu.

Un paragraphe de premier niveau est l’unité de déplacement. Un fragment valide reste contenu dans un seul paragraphe. Chaque déplacement produit un seul changement CodeMirror ; Continu interdit les déplacements entre segments.

### Aperçu — `views/preview-view.ts`

Aperçu rend le document composé/paginé, peut suivre la portée de travail et se synchroniser avec l’éditeur/Continu. La pagination et la géométrie partagée s’appuient notamment sur `services/pagination-engine.ts`, `services/page-geometry.ts` et `services/export-render.ts`.

Pour les grandes portées, une première passe partielle peut précéder une seconde passe complète. La pagination complète est coopérative côté Aperçu ; la portée officielle n’est jamais remplacée par la portée provisoire. Une génération ou la fermeture annule le travail en cours. `MarkdownRenderer` reste monolithique pour le rendu complet : aucun rendu Markdown n’est batché feuillet par feuillet. Le pipeline de pagination de l’export PDF historique reste synchrone.

### Panneau Feuillets — `views/sidebar-feuillets-view.ts`

Les sept onglets publics sont :

```text
notes       → Feuillet
research    → Recherche
journal     → Journal
project     → Édition
stats       → Statistiques
relecture   → Relecture
carnets     → Carnets
```

Les anciens identifiants persistés sont migrés/redirigés pour compatibilité ; ils ne doivent pas réintroduire l’ancienne organisation publique.

- **Feuillet** : synopsis/résumé, notes, propriétés, notes de bas de page, Contexte, annotations ;
- **Recherche** : catégories documentaires, Sources/Bibliographie et dossiers associés ;
- **Journal** : journal d’écriture ;
- **Édition** : Composition, Mise en page et documents éditoriaux ;
- **Statistiques** : statistiques du feuillet, de la sélection et du projet ;
- **Relecture** : analyse de texte, relecture collaborative, Révision DOCX et comparaison.

Le nom interne `project` est conservé pour la compatibilité des identifiants persistés et des commandes ; il ne correspond pas à un onglet public nommé Projet.

## Espaces de travail — `src/services/folder-workspaces.ts`

Les espaces de travail ajoutent une portée locale à un dossier du Binder sans déplacer ni dupliquer le manuscrit. La configuration locale ne stocke que les overrides nécessaires. La résolution suit l’ordre dossier exact → ancêtre → projet → réglages globaux.

La portée active est volatile et liée à la session ; `workspaceFolderPath` est la référence interne du dossier actif lorsqu’elle est disponible. Les familles actuellement prises en charge localement comprennent notamment le workflow, les objectifs, la typographie, certaines options du Tableau et les réglages de planning. Les valeurs absentes continuent d’être héritées ; les fichiers Markdown et les dossiers du coffre restent la source de vérité.

## Presets de projet

Fiction, Non-fiction et Libre sont des presets d’initialisation. Ils proposent des valeurs de départ et peuvent migrer certains anciens types, mais ils ne constituent pas des barrières de capacités à l’exécution : les fonctions du plugin restent disponibles indépendamment du preset.

## Édition dans le panneau Feuillets

L’onglet public **Édition** possède une page d’accueil avec trois entrées : **Composition**, **Mise en page** et **Dossier éditorial**.

`ui/edition-workspace-content.ts` porte les deux modes `composition` et `layout`. Le Dossier éditorial est monté séparément via `ui/edition-docs-content.ts` sur la page interne `documents`.

- `composition`
- `layout`

La valeur historique `export` peut rester acceptée en interne pour compatibilité de commandes, mais elle est normalisée vers Composition. Export n’est plus un troisième onglet : `ExportPanel.renderQuickBar()` fournit la barre persistante de portée/format/export/rafraîchissement.

### Composition — `ui/edition-composition-content.ts`

Composition est une page-sommaire avec sous-pages internes :

- contenu du manuscrit ;
- Première page ;
- pages liminaires/front matter ;
- éléments générés ;
- bibliographie/annexes ;
- structure et règles de compilation.

`FirstPagePanel`, `FrontMatterPanel`, `ContentsPanel`, `TablesPanel`, `BibliographyPanel` et `AnnexesPanel` restent les sources de comportement. La présentation de Première page réutilise `LayoutEditor`/`TitlePageMiniature` au lieu d’introduire un second modèle.

### Mise en page — `ui/layout-editor.ts`

La navigation publique est :

```text
Page
Corps de texte / Body text
Titres / Headings
Citation / Blockquote
```

Les gabarits V2 sont partagés entre Aperçu et exports via `services/export-template-v2.ts`, `services/export-template-v2-css.ts` et `services/export-templates-custom.ts`.

## Portées : `services/compile-scope.ts`

Les opérations de lecture/composition/export utilisent une `CompileScope` explicite :

```ts
{ type: "project", ... }
{ type: "file", ... }
{ type: "folder", ... }
{ type: "selection", ... }
```

Le service résout les descendants admissibles, déduplique et conserve l’ordre canonique. Une vue ne doit pas réimplémenter son propre parcours d’export.

## Export

`services/compile-export.ts` assemble le contenu puis délègue aux moteurs :

- `export-docx.ts`
- `export-epub.ts`
- `export-odt.ts`
- `export-pdf.ts`
- `export-render.ts`

`services/export-workflow.ts` centralise le workflow utilisateur.

Avant l’export, les écritures Continu en attente sont sécurisées dans les fichiers sources ; sinon le workflow s’arrête avant de produire une sortie.

Le nom de sortie est résolu de manière commune et les écritures tiennent compte des collisions de casse de fichiers déjà présents, notamment sur les systèmes macOS insensibles à la casse. Le fichier réellement existant est modifié plutôt qu’un second nom concurrent créé.

PDF reste un flux desktop vers l’impression système ; DOCX/EPUB/ODT sont générés localement.

## Ordre du manuscrit

L’ordre explicite enregistré reste prioritaire. Le tri naturel n’intervient qu’en repli lorsqu’aucun ordre n’est disponible.

Les imports de plan et Scrivener persistent explicitement l’ordre de la source. `ui/import-outline-modal.ts` et le flux Scrivener utilisent le mécanisme canonique `writeOrder()`/`getOrderedChildren()` au lieu de dépendre de `folder.children` ou d’un tri alphabétique.

## Frontmatter et mapping YAML

`services/frontmatter.ts` centralise lecture logique et écriture des champs. La gestion des projets peut définir un mapping par projet pour :

```text
synopsis
summary
status
pov
label
goal
thread
characters
date
```

La résolution privilégie le mapping explicite, puis les formes canoniques/legacy reconnues. L’écriture passe par `fileManager.processFrontMatter()` et ne migre pas en masse les fichiers lorsqu’un mapping change.

`services/project-settings.ts` résout également les réglages propres au projet avec repli sur les valeurs globales historiques.

## Recherche

`services/research.ts` résout la racine canonique et les variantes legacy. Les nouvelles écritures suivent la langue de structure du projet (`_Feuillets/Recherche` ou `_Feuillets/Research`) lorsqu’aucune racine reconnue n’existe. Changer la langue d’interface ne renomme pas les dossiers existants.

`researchFolderLinks` permet d’associer un nœud du Classeur à un dossier existant n’importe où dans le coffre. Le panneau Recherche projette ces dossiers liés sans les déplacer. Les dossiers externes restent navigation-only : leurs fichiers peuvent être ouverts, y compris côte à côte, mais Feuillets n’y expose pas les opérations d’administration du dossier Recherche interne.

La double vue du Classeur comporte aussi un mini-navigateur Coffre ; il est indépendant de `researchFolderLinks` et ne crée aucune association automatiquement.

## Recherche contextuelle des espaces

`services/workspace-research.ts` résout une Recherche effective selon l’ordre exact → ancêtre → projet → none. Les associations de dossiers peuvent être héritées par les descendants ; les associations directes portées par un feuillet restent locales à ce feuillet. `services/workspace-research-context.ts` construit ensuite les racines contextuelles avec leur provenance Projet, Espace ou fichier, sans agréger les branches sœurs.

Dans le Binder, le groupe virtuel **Espaces** est une vue dérivée des associations Recherche. Il ne correspond pas à un dossier physique et ne déplace aucune donnée.

## Chronologie contextuelle

`views/board-timeline.ts` reçoit une sélection de sources correspondant à la portée de la Timeline. Elle peut combiner la Chronologie globale du projet, la Recherche exacte ou héritée de l’espace et les associations directes pertinentes des feuillets de cet espace. Les sources des espaces frères ne sont pas ajoutées.

## Citations et registre de provenance

`services/citation-registry.ts` conserve les citations dans le sidecar interne `citations.json`, sous les Ressources internes. Une occurrence relie un feuillet relatif au Manuscrit à la fiche Source physique et à une ancre textuelle. Les ancres sont résolues prudemment dans le contenu courant ; les chemins sont remappés lors des renommages centraux. Un registre absent est vide en mémoire ; un registre invalide ou corrompu est signalé et n’est pas écrasé silencieusement.

## Bibliographie contextuelle

Lors d’une compilation, les fichiers de la `CompileScope` fournissent les feuillets à examiner. Les occurrences modernes applicables sont résolues par leur ancre, les Sources physiques valides sont dédupliquées par chemin, puis le moteur bibliographique existant les formate. Lorsqu’au moins un enregistrement moderne est applicable à la portée, il fait autorité, même si certaines occurrences ne sont plus résolubles. Le repli historique fondé sur `cite_count` n’est utilisé que lorsqu’aucune occurrence moderne applicable n’existe.

## Contexte

Les services principaux sont :

- `context-index.ts`
- `context-matcher.ts`
- `context-window.ts`
- `context-content-cache.ts`
- `context-content-matcher.ts`

Le rendu public vit dans l’onglet **Feuillet**, pas dans un ancien onglet Notes séparé.

## Annotations de travail

`src/services/annotations.ts` stocke les annotations hors du Markdown et gère leur ancrage/réancrage. `src/utils/cm-annotation-highlighter.ts` porte le `StateField` CodeMirror, source de vérité visuelle ; les marqueurs ne sont jamais insérés dans le texte source.

`src/services/annotation-editor-controller.ts` orchestre l’éditeur et la persistance, tandis que `src/utils/scrivenings-editor-adapter.ts` expose dans Continu les coordonnées du vrai fichier source. `src/ui/annotation-popover.ts` porte l’édition ; le comportement utilisateur reste le même en Markdown et en Continu.

## Comparaison

`services/comparison-model.ts` et `services/comparison-plan.ts` construisent la grammaire de différences utilisée par la vue de comparaison : ajouts, suppressions, remplacements, déplacements, repères de vides, navigation et restauration.

La vue possède des modes **Changements** et **Versions** et un défilement synchronisé optionnel. Une sélection/recentrage synchronise des positions propres à chaque côté ; les deux documents ne partagent pas artificiellement le même offset.

## Relecture collaborative native

La relecture collaborative est séparée des annotations personnelles et de Révision DOCX. Elle s’appuie sur une famille de services dédiée :

- `native-review-package.ts`
- `native-review-exchange.ts`
- `native-review-session.ts`
- `native-review-storage.ts`
- `native-review-author.ts`
- `native-review-author-return.ts`
- `native-review-author-decisions.ts`
- `native-review-reviewer.ts`
- `native-review-reviewer-return.ts`
- `native-review-threads.ts`
- `native-review-change-groups.ts`
- `native-review-work.ts`
- `native-review-local-state.ts`

Le paquet `.feuillets` contient la portée nécessaire au tour de relecture. L’auteur conserve la baseline envoyée afin de comparer le retour du relecteur au texte envoyé et au manuscrit actuel.

## Révision DOCX

`services/docx-review-import.ts`, `docx-blocks.ts` et `docx-review-regenerate.ts` gèrent l’import/rattachement des modifications suivies et commentaires Word. L’entrée publique se trouve sous **Relecture**.

## Projets et dossiers auxiliaires

Pour un projet structuré, `settings.projectFolder` peut pointer vers `Manuscrit` tandis que la racine réelle du projet contient `_Feuillets`. Un dossier existant utilisé tel quel reste lui-même la racine de travail.

Ne jamais supposer que `root.parent` est automatiquement la racine réelle.

Les dossiers auxiliaires canoniques sont sous `_Feuillets` lorsque créés par la génération actuelle : Recherche, Ressources, Edition, Journal, Snapshots, Backups et Sortie. Les emplacements historiques reconnus restent lisibles sans migration destructive.

## Sécurité des accès

Les écritures ordinaires utilisent les API du Vault/`fileManager`. Les workflows d’import qui nécessitent un fichier externe sont déclenchés explicitement par l’utilisateur. Scrivener est desktop-only car son import doit lire le projet choisi hors du Vault.

Aucun moteur de grammaire distant n’est intégré au noyau. L’API de fournisseur linguistique permet à un plugin compagnon distinct d’ajouter des résultats.

## Vérifications de release

```bash
npm test
npm run build
npm run lint
npm run lint:obsidian
```

Les tests doivent couvrir le comportement final, pas seulement la présence du DOM : l’incident d’export `File already exists` a notamment montré qu’un fake Vault trop permissif peut masquer une différence réelle du filesystem.

## Références croisées et composition

`cross-reference-model.ts`, `source-anchor.ts` et `cross-reference-store.ts` maintiennent les identités et occurrences dans `cross-references.json`. Détection Markdown, résolution prudente et compteurs contextuels sont séparés dans `cross-reference-detection.ts`, `cross-reference-resolution.ts` et `cross-reference-context.ts`. `cross-reference-editor-controller.ts` vérifie le document et la sélection après les sélecteurs asynchrones.

`utils/cm-cross-references.ts` fournit les widgets de valeur résolue, les marques du texte source et les infobulles dans Markdown Live Preview et Continu. Lecture conserve le texte humain. Ce moteur ne dépend pas du fournisseur CSL.

`cross-reference-composition.ts` résout contre les snapshots et plages réellement retenus par la composition avant typographie et mise en page. `preview-source-map.ts` conserve la correspondance vers les offsets source lorsque le remplacement change les longueurs. Les rendus ne sauvegardent pas de nouvelle numérotation dans les sources ou le registre.

## Recherche/remplacement et disposition locale

`global-search-replace.ts` construit une prévisualisation sur une portée éditoriale, revalide les contenus et conserve les originaux dans un enregistrement `SearchReplace`. Les conflits avec Continu, plusieurs vues d’édition ou des fichiers modifiés bloquent l’application/restauration. Une transaction CodeMirror porte les remplacements locaux ; l’annulation globale est une opération dédiée.

Les exceptions de paragraphe sont ancrées et conservées par `layout-store.ts` et `document-layout-actions.ts`. Alignement, alinéa et espacements sont indépendamment réinitialisables. `edition-composition-content.ts` et les panneaux Édition préservent leurs contrôles pendant les rafraîchissements ; il ne faut pas assimiler une mise à jour de l’Aperçu à une réinitialisation du formulaire.

Les tableaux DOCX utilisent les blocs natifs `Table` de `docx-blocks.ts`. L’ODT construit des tableaux ODF et incorpore les médias locaux pris en charge. La préparation des médias utilise le fichier source de chaque segment, sans résoudre toutes les images relativement à un unique chapitre.

## Automatic rewrite history

`services/rewrite-history.ts` groups independent sheet interventions; `rewrite-history-store.ts` owns versioned project identities, event checkpoints and deduplicated Markdown states under canonical RewriteHistory. `rewrite-history-controller.ts` connects project lifecycle and known external baselines. `utils/cm-rewrite-history.ts` captures native pre-transaction content; ScriveningsSession supplies actual changed segments before deferred saves. Journal reconciles grouped history in place. Sheet shares its intervention rows and pagination and queries the writing file with `list(file)`. `ui/rewrite-history-groups.ts` groups metadata by project/sheet identity and orders relevant Binder branches via `getOrderedChildren`; group expansion uses `settings.collapsed`, builds details lazily and paginates within each sheet without reading retained Markdown; Proofreading keeps its existing snapshot entry; retained pairs reuse the existing comparator with both sides locked. `.feuil` excludes only this new subtree. See [durability, identity and recovery boundaries](REWRITE-HISTORY.md).

## Compagnons et contrats

- **Citations.** Feuillets choisit bibliographies, style et portée et transmet des appels structurés à l’API de citations. [Contrat CSL](https://github.com/Sargon01/Feuillets-CSL/blob/main/docs/engine-contract.md) · [API de citations](../src/api/citation-engine.ts)
- **Analyse linguistique.** Le registre de fournisseurs ouvre la correction locale avec Grammalecte. [API d’analyse](../src/api/text-analysis.ts) · [Documentation Grammalecte](https://github.com/Sargon01/Feuillets-Grammalecte)
- **Courrier.** Le compositeur et les documents autonomes restent dans Feuillets. Le pont appelle les opérations de soumission et de suivi de Courrier. [Pont Courrier](../src/services/courrier-integration.ts) · [API Courrier](https://github.com/Sargon01/Courrier/blob/0.2.2/src/api.ts)

[Compagnons et intégrations](COMPAGNONS-ET-INTEGRATIONS.md) · [Compatibilité et limites](COMPATIBILITE-ET-LIMITES.md)
