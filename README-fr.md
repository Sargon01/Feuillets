# Feuillets

**English version: [README.md](README.md)**

**Site officiel : https://sargon01.github.io/feuillets-site/**

> Documentation de **Feuillets 4.1.0**. [Notes de version](CHANGELOG.md#410)

Composez une [couverture pleine page](docs/COMPOSITION-ET-EXPORT.md#couverture-pleine-page), exportez des [équations modifiables dans Word](docs/COMPOSITION-ET-EXPORT.md#équations-dans-word) et intégrez les [renvois Pandoc aux figures et aux sections](docs/CROSS-REFERENCES.md#renvois-pandoc).

## Écrivez, organisez et publiez vos projets dans Obsidian.

Feuillets part de vos fichiers Markdown. Écrivez un livre, préparez une réunion ou composez un dossier à envoyer en gardant les sources dans votre coffre. Vous pouvez adopter un dossier existant et organiser ses documents à votre manière.

- **Écriture littéraire, universitaire et recherche.** Structurez un manuscrit, écrivez en Continu et documentez vos sources. [Parcours d’auteur](docs/PARCOURS-AUTEUR.md)
- **Projets documentaires et professionnels.** Classez les pièces de travail, préparez vos réunions et retrouvez les comptes rendus par date. [Gestion des réunions](docs/GESTION-DES-REUNIONS.md)
- **Composition, publication et soumissions éditoriales.** Composez un feuillet autonome ou un dossier complet. Avec [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) ou ultérieur, suivez vos soumissions. [Composition et export](docs/COMPOSITION-ET-EXPORT.md)

**Markdown local · Aucun compte · Aucune télémétrie · Aucun verrouillage · GPL-3.0**

| Organiser | Écrire | Finaliser |
|---|---|---|
| **Classeur** | **Continu** | **Aperçu → Édition → Export** |

**Vous découvrez Feuillets ?** Créez le projet de démonstration intégré **Candide** et découvrez le flux principal en quelques minutes — sans configuration et sans toucher à vos propres fichiers. [Commencer ici](docs/DECOUVRIR.md).

> **Le texte avant le système.**

![Organiser un manuscrit avec le Classeur Feuillets](docs/feuillets-classeur.gif)

## Le manuscrit reste du Markdown

Les fichiers Markdown ordinaires restent le manuscrit et la source de vérité. Feuillets ne convertit pas le projet dans un format propriétaire : les mêmes fichiers sont utilisés par les différentes représentations et il n’existe pas de base parallèle contenant une autre version du livre. Un dossier existant peut devenir un projet Feuillets sans migration destructive.

## Un même manuscrit, plusieurs façons de travailler

Le Classeur sert à structurer, le Tableau à regarder autrement la structure, Continu à écrire ou relire plusieurs feuillets comme un seul texte, l’Aperçu à lire le manuscrit comme un document, la Révision à comparer et restaurer, et l’Édition à préparer le document final. Ces vues travaillent autour des mêmes fichiers Markdown.

## Travailler localement sans diviser le projet

Un dossier du Classeur peut devenir l’espace actif sans créer de sous-projet ni de copie. L’auteur garde la continuité du projet tandis que Recherche, Carnet, Tableau et certains réglages pris en charge peuvent suivre une portée locale. Lorsqu’un réglage local est absent, l’héritage pris en charge remonte vers le parent, le projet puis les valeurs globales. **Le projet fournit la continuité ; l’espace fournit le contexte.** Voir [Espaces de travail](docs/ESPACES-DE-TRAVAIL.md).

## Une chaîne de travail d’auteur

**Penser** avec le Carnet et les plans → **organiser** avec le Classeur, les Cartes, le Plan, le Chemin de fer et la Chronologie → **documenter** avec Recherche, citations et Contexte → **écrire** dans l’éditeur Markdown, Continu et le mode Concentration → **relire** avec l’Aperçu → **réviser** avec annotations, versions et comparaison → **mettre en forme** avec Édition → **publier** par les exports natifs ou un paquet Pandoc.

Chaque étape reste facultative : Feuillets s’adapte au projet et à la méthode de l’auteur.

## Aucune méthode d’écriture imposée

Feuillets peut servir à un projet de fiction, un essai, un cours, un travail documentaire, un recueil ou des textes indépendants. L’auteur peut utiliser seulement le Classeur et l’éditeur, commencer par un brouillon rapide, ajouter Recherche, Chronologie, fils narratifs, citations, édition et export, ou organiser une trilogie comme plusieurs ouvrages dans un même projet. Les propriétés et métadonnées restent facultatives et adaptables au projet.

## Du feuillet au manuscrit

Un feuillet peut rester un article, une nouvelle, une chronique ou un chapitre autonome. Plusieurs feuillets peuvent devenir un recueil. Un projet long peut ajouter progressivement :

- un **Classeur** hiérarchique ;
- des **Cartes**, un **Plan**, un **Chemin de fer** et une **Chronologie** ;
- un **Carnet** visuel de projet, de dossier ou de feuillet, avec **mindmaps** et **Plan du Binder** dans les périmètres compatibles ;
- un espace **Recherche** ;
- des **annotations de travail** ;
- le mode **Continu**, pour écrire plusieurs feuillets comme un seul manuscrit ;
- des instantanés, versions, sauvegardes et comparaisons ;
- une **relecture collaborative** native ;
- la révision des retours **DOCX** ;
- l’onglet **Édition** pour la Composition et la Mise en page ;
- des **rôles sémantiques** facultatifs pour produire variantes, extractions et collections sans dupliquer le manuscrit ;
- un rendu **Présentation** 16:9 à partir du même Markdown ;
- des exports Markdown, DOCX, EPUB, ODT et PDF.
- un **paquet Pandoc (.zip)** portable lorsqu’un flux universitaire externe exige un style CSL.

Voir [Du texte court à la série](docs/DU-TEXTE-COURT-A-LA-SERIE.md).

## Commencer avec un dossier existant

N’importe quel dossier déjà présent dans le coffre peut devenir un projet Feuillets **sans déplacer, renommer ni convertir ses fichiers personnels**.

Feuillets peut également créer un projet **Fiction**, **Non-fiction** ou **Libre**. La structure et les dossiers par défaut des nouveaux projets s'adaptent à la langue d'interface active (comme `Manuscrit` et `Recherche` en français, ou `Manuscript` et `Research` en anglais). Les espaces auxiliaires sont regroupés sous `_Feuillets` lorsqu’ils sont nécessaires : Recherche, Ressources, Edition, Journal, Snapshots, Backups et Sortie. Changer la langue d'interface ne renomme aucun dossier existant et ne modifie aucune donnée du projet. Les chemins historiques restent reconnus sans migration destructive.

![Créer un projet Feuillets](docs/creer-premier-projet.gif)

## Écrire

Le feuillet reste ouvert dans l’éditeur Markdown natif d’Obsidian. Feuillets peut ajouter largeur de texte, typographie, alinéas, interligne, aides typographiques, recherche/remplacement, notes de bas de page, citations, défilement machine à écrire et mode **Concentration**.

Utilisez **Réorganiser le texte** pour activer un mode local à l’éditeur : glissez un paragraphe, ou une sélection contenue dans un seul paragraphe, vers un point d’insertion visuellement indiqué. **Échap** quitte le mode ; chaque déplacement forme une étape Annuler et conserve le Markdown exact.

![Écrire avec typographie contrôlée et Mode Concentration](docs/feuillets-concentration.png)

## Organiser avec le Classeur

Le **Classeur** sert d’abord à trouver et déplacer les textes. Il permet notamment de :

- créer, renommer et déplacer dossiers et feuillets ;
- sélectionner plusieurs éléments ;
- rechercher et filtrer ;
- isoler un dossier puis revenir au projet complet ;
- ouvrir un fichier, un dossier ou une sélection dans l’**Aperçu** ;
- ouvrir un dossier ou une portée en **Continu** ;
- associer un dossier Recherche existant, même ailleurs dans le coffre ;
- basculer entre le **Classeur simple** et la **double vue**.
- afficher au besoin la structure Markdown H1 à H6 d’un feuillet, naviguer dans ses titres et déplacer, promouvoir ou rétrograder une section complète avec ses descendants.

En double vue, le volet gauche reflète les couches de navigation actuelles : **Manuscrit**, **Recherche**, **Espaces** et **Coffre**. Le volet droit reste le Classeur de travail et reflète l’espace actif ; il conserve la même grammaire de lignes, menus, sélections et interactions que la vue simple.

Voir [Classeur et navigation](docs/CLASSEUR-ET-NAVIGATION.md).

## Continu : plusieurs fichiers, un seul manuscrit éditable

Le mode **Continu** assemble un fichier, un dossier, une sélection ou un projet dans **un seul éditeur continu**. Les séparations entre feuillets restent visibles et protégées ; chaque modification est redistribuée dans le fichier Markdown source correspondant.

Il peut aussi filtrer la portée courante (statut, étiquette, point de vue, progression, tag, dates relatives ou période personnalisée, filtres enregistrés) et l’afficher selon trois ordres : **Ordre du Classeur** (par défaut), **Chronologique croissant** ou **Chronologique décroissant**. Cet ordre est strictement visuel : il ne modifie jamais le Classeur, les fichiers ni l’ordre des exports. Une sélection filtrée ou triée par date peut également être ouverte en Continu directement depuis le **Plan**.

Il prend aussi en charge **Réorganiser le texte** à l’intérieur de chaque feuillet : paragraphes ou fragments contenus dans un seul paragraphe peuvent être déplacés, jamais à travers une frontière de feuillet.

Aucun manuscrit composite n’est créé sur disque et aucun lot d’onglets Obsidian n’est ouvert. Continu et Aperçu peuvent rester synchronisés sur la même portée.

![Écrire plusieurs fichiers Markdown comme un seul manuscrit éditable en mode Continu](docs/feuillets-continu.gif)

Voir [Mode Continu](docs/MODE-CONTINU.md).

## Plusieurs vues des mêmes fichiers

| Besoin | Vue |
|---|---|
| Naviguer | Classeur |
| Réorganiser visuellement | Cartes |
| Contrôler les informations | Plan |
| Suivre les fils narratifs | Chemin de fer |
| Vérifier l’ordre des événements | Chronologie |
| Écrire plusieurs feuillets ensemble | Continu |
| Lire le document composé | Aperçu |
| Explorer librement ou réfléchir autour d’un dossier | Carnet |

Ces vues ne créent pas de base parallèle : elles montrent les mêmes fichiers sous des angles différents. Dans le **Tableau**, le **Plan** (y compris depuis le menu contextuel de l’en-tête **Date**) et la **Chronologie**, les dates peuvent s’afficher au format **Long** (`28 août 2026`, par défaut), **Court** (`28/08/26`) ou **ISO** (`2026-08-28`), avec heures facultatives et préservation des dates partielles, historiques et approximatives ; ce choix est purement visuel, mémorisé par projet et espace de travail, et conservé dans les sauvegardes `.zip` et les exports `.feuil`. Le **Carnet** est un Canvas libre associé à un projet, un dossier ou un feuillet. Tous accueillent des **mindmaps**. Le **Plan du Binder** est réservé au Carnet du projet et aux Carnets de dossiers du manuscrit.

Voir [Le Carnet — des idées au manuscrit](docs/HOW-TO-CARNET.md).

![Plusieurs vues : Chemin de fer, Plan, Chronologie et Cartes](docs/feuillets-mosaique-narrative.png)

## Le panneau droit

Le panneau Feuillets réunit désormais sept onglets publics :

| Onglet | Rôle |
|---|---|
| **Feuillet** | Synopsis, résumé, notes de travail, propriétés, annotations, notes de bas de page et Contexte |
| **Recherche** | Documentation, personnages, lieux, événements, sources, bibliographie et dossiers associés |
| **Journal** | Journal d’écriture et suivi |
| **Édition** | Composition, Mise en page et documents éditoriaux |
| **Statistiques** | Statistiques du feuillet, de la sélection et du projet |
| **Relecture** | Analyse de texte, relecture collaborative, Révision DOCX et comparaison avec un instantané |
| **Carnets** | Carnets et contextes, inspecteur, outils et styles par défaut |

La configuration du projet s’ouvre depuis **Gérer les projets…** : informations du projet, objectifs, format des citations (fiches Source et BibTeX/Pandoc), propriétés YAML, statuts, labels et tags.

## Recherche adaptée au coffre existant

Feuillets reconnaît ses racines Recherche habituelles, mais vous pouvez aussi **associer n’importe quel dossier existant du coffre** à un dossier ou un feuillet du Classeur. Ces dossiers liés apparaissent dans le panneau Recherche sans être déplacés, copiés ou renommés. Leurs fichiers restent navigables : ils peuvent être ouverts dans un nouvel onglet ou côte à côte, tandis que les opérations d’administration restent désactivées depuis ce point d’entrée.

Voir [Recherche et dossiers associés](docs/RECHERCHE-ET-DOSSIERS-ASSOCIES.md).

## Le Carnet : capturer, relier et préparer le manuscrit

Le Carnet est un atelier visuel dans le Canvas natif : notes sans cadre ou habillées, cartes de fichiers, typographie, connexions droites/courbes/Map, couleurs et flèches. Reliez une note libre à une autre par glissement, ou plusieurs notes à une même destination. L’inspecteur, la barre flottante et les menus proposent les outils adaptés à la sélection.

Alignez, répartissez ou empilez les notes. Un empilement ponctuel les dispose une fois ; un empilement dynamique conserve une relation et suit leurs changements de hauteur. Les styles par défaut concernent les futures cartes et connexions libres, sans transformer les éléments existants ou structurels.

Retrouvez les Carnets du projet, des dossiers et des feuillets dans **Carnets**. Le menu contextuel d’un feuillet permet de créer son Carnet à la demande. Ajoutez des cartes de fichiers, développez une mindmap et reliez vos idées dans le Canvas natif. **Créer ou actualiser le Plan Binder du projet** travaille sur le manuscrit complet dans le Carnet global, avant **Appliquer au Binder**. Advanced Canvas reste facultatif.

[Suivre le parcours du Carnet](docs/HOW-TO-CARNET.md).

## Références croisées et aides d’édition

**Référence croisée…** insère un renvoi ou lie une sélection à une section, image légendée, tableau ou annexe. Live Preview et Continu affichent la valeur contextuelle avec un soulignement discret et une infobulle ; le Markdown garde le texte humain. L’Aperçu et les exports résolvent le renvoi dans la composition retenue. Ces renvois sont distincts des citations bibliographiques CSL et ne nécessitent pas le compagnon CSL.

La recherche/remplacement multifeuillets propose portée, navigation, protections Markdown, prévisualisation et annulation globale dédiée. Les réglages locaux de paragraphes complètent le gabarit ; la correction linguistique en direct peut utiliser Feuillets-Grammalecte.

Voir [Références croisées](docs/CROSS-REFERENCES.md) et [Écrire et corriger](docs/ECRIRE-ET-CORRIGER.md).

## Propriétés YAML adaptées au projet

Dans **Gérer les projets… → Propriétés YAML**, Feuillets peut mapper ses champs logiques vers des propriétés déjà présentes dans votre coffre : synopsis, résumé, statut, POV, label, objectif, fil narratif, personnages et date.

Le mapping n’effectue aucune migration destructive. Feuillets s’adapte aux propriétés existantes plutôt que d’exiger leur renommage.

Voir [Projet et propriétés YAML](docs/PROJET-ET-PROPRIETES-YAML.md).

## Annotations de travail

Une sélection du manuscrit peut recevoir une annotation libre. Le passage est surligné dans l’éditeur, l’annotation peut être relue, modifiée ou supprimée, et une liste permet de retrouver les annotations du projet.

Les annotations restent **hors du Markdown** et ne sont pas exportées.

Voir [Annotations de travail](docs/ANNOTATIONS-DE-TRAVAIL.md).

## Relecture et comparaison

Avant une réécriture importante, prenez un **instantané** du feuillet ou du projet. Réécrivez ensuite normalement, puis utilisez **Comparer une version** pour confronter l’état actuel à cet instantané. Le comparateur permet de comprendre les ajouts, suppressions, remplacements et déplacements, et de restaurer un passage précis sans revenir en arrière sur l’ensemble du texte.

La relecture distingue plusieurs besoins :

- **Analyse de texte** et fournisseurs linguistiques facultatifs ;
- **Relecture collaborative** native par paquets `.feuillets` ;
- **Révision DOCX** pour les commentaires et modifications suivies provenant de Word ;
- **Comparaison** avec un instantané ou une autre version.

Le comparateur distingue ajouts, suppressions, remplacements et déplacements. Les couper/coller peuvent être reconnus comme déplacements. Les modes **Changements** et **Versions** permettent soit de traiter les différences, soit de lire les deux états sans décorations. Le défilement synchronisé est optionnel.

![Vue de comparaison avec détection des changements](docs/feuillets-comparaison.png)

Voir [Réécriture, sauvegardes et versions](docs/VERSIONNAGE-ET-SECURITE.md).

## Relecture collaborative

Feuillets peut créer un paquet `.feuillets` pour un feuillet, un dossier ou le projet. Le relecteur l’importe dans Feuillets, travaille sur une copie locale, ajoute des notes et renvoie son retour. L’auteur importe ce retour, compare les changements avec le texte envoyé **et** avec son manuscrit actuel, puis applique, ignore ou traite manuellement chaque proposition.

Le flux peut se poursuivre sur plusieurs tours sans exposer le reste du coffre.

Voir [Relecture collaborative](docs/RELECTURE-COLLABORATIVE.md).

## Édition : Composition et Mise en page

L’onglet **Édition** contient les surfaces liées à la production du document :

- **Composition** : contenu du manuscrit, Première page, pages liminaires, sommaire/table des matières, tables, bibliographie, annexes et structure ;
- **Mise en page** : Page, Corps de texte, Titres et Citation.

La **Première page** n’existe qu’à un seul endroit : Composition. Sa présentation réutilise le même gabarit que l’Aperçu et les exports.

La barre d’Édition regroupe **Portée**, **Contenu**, **Format** puis **Exporter**, avec l’actualisation de l’Aperçu. Le menu Contenu permet de publier le document complet, une extraction ou une collection. Les notes du **Dossier éditorial** peuvent avoir leurs propres gabarits. Le compositeur réunit les pièces choisies et Courrier peut prendre en charge le suivi des soumissions. [Dossier éditorial et soumissions](docs/COMPOSITION-ET-EXPORT.md#dossier-éditorial-et-soumissions)

![Prévisualiser, composer et exporter un manuscrit avec l’espace Édition de Feuillets](docs/feuillets-edition-apercu.gif)

Voir [Composition et export](docs/COMPOSITION-ET-EXPORT.md).

## Publication sémantique et Présentation

Feuillets peut enrichir ponctuellement le Markdown avec des **rôles sémantiques** : définition, question, solution, preuve, source, synthèse, recommandation, etc. Ils restent entièrement facultatifs — un roman, un essai ou un article peut ne jamais les utiliser.

Ces rôles permettent ensuite de produire sans duplication :

- une **variante** du même document en masquant certains rôles ;
- une **extraction** de sections entières repérées par des rôles ;
- une **collection** des blocs sémantiques eux-mêmes avec leur contexte de titres.

Le même Markdown peut également être rendu en **Présentation 16:9**. Les diapositives sont séparées par `---`, la composition reste automatique autant que possible, et les notes `[!speaker-notes]` ne sont pas projetées.

Voir [Rôles sémantiques](docs/ROLES-SEMANTIQUES.md), [Variantes, extractions et collections](docs/VARIANTES-EXTRACTIONS-COLLECTIONS.md), [Présentation](docs/PRESENTATION.md) et le [tutoriel de publication](docs/TUTORIEL-PUBLICATION-SEMANTIQUE.md).

## Aperçu et export

L’**Aperçu** est le vrai document paginé utilisé pour juger la composition. Il peut représenter un feuillet, un dossier, une sélection ou le projet complet.

### Notes de bas de page paginées

Dans l’Aperçu paginé et le PDF, une note de bas de page est composée au pied de la page où apparaît son premier appel. Sa hauteur est réservée pendant la pagination : le corps de texte se réduit ou se reporte sur la page suivante au lieu de recouvrir la note. Un appel répété ne duplique pas la définition de la note. Avec une mise en page en plusieurs colonnes, les notes restent sur toute la largeur sous les colonnes.

Le Markdown de la note reste un Markdown ordinaire (`[^1]`). La numérotation est simplement lissée dans le document composé. Limitation actuelle : une note individuelle plus haute que la hauteur utile d’une page n’est pas encore fragmentée sur plusieurs pages.

### Citations BibTeX et paquet Pandoc

Ouvrez **Recherche → Références** et utilisez le bouton de réglages pour choisir la bibliographie `.bib` applicable, le style `.csl` et le mode de rendu des citations. **Gérer les projets → Format des citations** expose aussi la bibliographie et le style CSL du projet ; les ressources du projet restent séparées de celles explicitement associées aux espaces enfants. À la racine du projet, ces réglages s’appliquent au projet ; dans un espace, ils peuvent être hérités du projet ou d’un espace parent, ou être remplacés localement. Tapez `[@` dans un feuillet pour choisir références et localisateurs. Les trois modes de rendu sont **Clés brutes**, **Auteur-date** (le moteur léger de Feuillets) et **CSL natif**, qui utilise le compagnon facultatif [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL), exécuté localement dans Obsidian.

Le CSL natif rend les citations dans Live Preview, le mode Lecture, Continu, l’Aperçu paginé et les exports PDF/DOCX/EPUB/ODT. Il prend en charge les styles à notes avec l’état des citations du document et les bibliographies CSL dans l’Aperçu et ces exports. Une citekey inconnue laisse uniquement son cluster entier en syntaxe brute ; les autres citations valides continuent à être rendues. Une erreur globale du moteur ou des ressources conserve la syntaxe brute du document entier. Le manuscrit et le Markdown compilé gardent les citations Pandoc sémantiques. La bibliographie simple de Feuillets et **Paquet Pandoc (.zip)** restent disponibles ; le paquet contient `manuscript.md`, `pandoc.yaml`, les `.bib` requis, le CSL applicable et les médias locaux pour un flux externe indépendant. Feuillets reste utilisable sans le compagnon et n’installe ni ne lance jamais Pandoc. Le compagnon est facultatif pour Feuillets, mais le mode **CSL natif** exige **Feuillets CSL**, installé et activé séparément ; **Auteur-date** ne le nécessite pas. Voir [Citations BibTeX et paquet Pandoc](docs/CITATIONS-BIBTEX-ET-PANDOC.md).

Formats natifs :

- **Markdown compilé** ;
- **DOCX** ;
- **EPUB** ;
- **ODT** ;
- **PDF** via la boîte d’impression système sur ordinateur.
- **Paquet Pandoc (.zip)** pour un traitement Pandoc externe facultatif.

Les gabarits V2 sont partagés entre Aperçu et exports. Ils peuvent être créés, dupliqués, renommés ou importés depuis des styles Ulysses ou des modèles Word lorsque les propriétés sont représentables.

![Aperçu avec pagination et formatage](docs/feuillets-apercu.png)

## Importer depuis Scrivener

Sur ordinateur, Feuillets peut importer un projet Scrivener et récupérer la structure compatible du Binder, les textes, métadonnées utiles, Recherche et ressources. **L’ordre du Binder Scrivener est désormais conservé explicitement**, indépendamment du tri alphabétique du coffre.

![Importer Scrivener avec préservation complète de la structure](docs/feuillets-import-scrivener.png)

Voir [Importer un projet Scrivener](docs/IMPORT-SCRIVENER.md).

## Liberté, confidentialité et sécurité

- Markdown et dossiers ordinaires ;
- fonctionnement local ;
- aucune télémétrie ;
- aucun envoi du manuscrit vers un service Feuillets ;
- aucun Pandoc ni exécutable externe n’est installé, recherché ou exécuté par Feuillets ;
- relecture collaborative transportée par fichiers `.feuillets` explicitement échangés par l’utilisateur ;
- import Scrivener déclenché explicitement sur ordinateur ;
- code GPL-3.0.

Voir [PRIVACY.md](PRIVACY.md) et [SECURITY.md](SECURITY.md).

## Installation

### Galerie des plugins communautaires

1. Ouvrez **Paramètres → Plugins communautaires**.
2. Recherchez **Feuillets**.
3. Cliquez sur **Installer**, puis **Activer**.

Feuillets nécessite Obsidian 1.13.0 ou plus récent.

### Installation manuelle

Téléchargez `main.js`, `manifest.json` et `styles.css` depuis la [dernière version sur GitHub](https://github.com/Sargon01/Feuillets/releases/latest) et placez-les dans :

```
<votre coffre>/.obsidian/plugins/feuillets/
```

Puis activez le plugin dans **Paramètres → Plugins communautaires → Plugins installés**.

## Écosystème

Feuillets fonctionne de manière indépendante et s'associe bien avec :

- **[Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL)** — Moteur natif facultatif Citation Style Language pour les citations BibTeX/Pandoc et les bibliographies CSL.
- **[Feuillets-Grammalecte](https://github.com/Sargon01/Feuillets-Grammalecte)** — Correction orthographique et grammaticale française locale et facultative, directement dans l’éditeur et Continu, avec analyse complémentaire dans Relecture.
- **[Courrier](https://github.com/Sargon01/Courrier)** — Suivi facultatif des soumissions et correspondances éditoriales. L’export et la Révision DOCX de Feuillets n’en dépendent pas.
- **[Advanced Canvas](https://github.com/Sargon01/Advanced-Canvas)** — Fonctionnalités Canvas améliorées pour le Carnet et la visualisation de recherche.

![Écosystème Feuillets](docs/feuillets-ecosysteme.png)

## Interface et langues

Feuillets prend en charge une interface complète en français et en anglais, avec l'anglais comme repli technique standard. Les modèles de projet et dossiers par défaut adoptent la langue d'interface active dans Obsidian, tandis que basculer d'une langue à l'autre ne renomme jamais les dossiers, fichiers ou métadonnées existants du projet.

## Documentation

- **[Nouveautés de Feuillets 3.0.2](docs/VERSION-3.0.2.md)** · [English](docs/RELEASE-3.0.2.md)
- Index complet de la documentation : [docs/README.md](docs/README.md).

> **Feuillets — écrivez d’abord, construisez ensuite.**

### Historique automatique des réécritures

Activez **Historique automatique** dans Apparence pour conserver les interventions par feuillet dans l’éditeur et en Continu (10 minutes d’inactivité par défaut). Le Journal regroupe les interventions par feuillet dans l’ordre du Binder : groupes repliables mémorisés, nombre d’interventions et dernière date. Dépliez un groupe pour les dates, mots avant/après, variations et comparaisons des états conservés. Feuillet ouvre l’historique du document travaillé et permet de comparer avec le texte actuel. Relecture conserve « Comparer une version » pour les snapshots manuels. Cet historique local est exclu du partage `.feuil` ; snapshots manuels et sauvegardes conservent leurs rôles. Voir [le fonctionnement et les limites de récupération](docs/REWRITE-HISTORY.md).

## Historique des réécritures et caractères invisibles

Dans **Réglages → Interface → Apparence**, activez **Historique automatique** (désactivé par défaut), puis écrivez normalement dans Markdown ou Continu. Les changements de chaque feuillet sont regroupés en interventions selon le délai d’inactivité réglable (10 minutes par défaut) ; les états avant et après sont conservés localement. La variation du nombre de mots ne résume pas une reformulation.

Dans **Journal**, ouvrez les groupes repliables classés dans l’ordre du Classeur et affichez les interventions précédentes par pages. Dans **Feuillet**, ouvrez directement l’historique du document courant ; en Continu, il suit le feuillet sous le curseur. Cliquez sur une intervention pour comparer son avant/après, ou sur **Comparer à l’actuel** pour comparer sa fin au texte courant. Les comparaisons sont en lecture seule : vous pouvez sélectionner et copier un passage. Le tampon Markdown non enregistré est utilisé lorsqu’il est disponible ; depuis Continu, la comparaison utilise le dernier état enregistré. Les actualisations préservent la navigation, le focus et le défilement. Désactiver l’option conserve l’historique existant, exclu des exports `.feuil`.

L’historique permet de consulter les étapes successives, sans garantir une sauvegarde ni une restauration automatique. Les **snapshots manuels** créent des points de référence et permettent de restaurer des passages ; les **versions du manuscrit** servent à explorer une autre direction ; les **sauvegardes ZIP** protègent contre la perte de fichiers. Voir le [guide de l’historique](docs/REWRITE-HISTORY.md) pour les limites de récupération.

Dans **Interface → Apparence**, **Afficher les caractères invisibles**, ou la commande **Afficher/masquer les caractères invisibles**, affiche les espaces, tabulations et marques de fin de paragraphe dans Markdown et Continu. Cette option facultative ne modifie ni le texte Markdown ni l’aperçu.
