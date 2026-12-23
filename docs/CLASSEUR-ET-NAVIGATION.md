# Classeur et navigation

> **Français** · [English](BINDER-AND-NAVIGATION.md) · [Index](README.md)

Le **Classeur** est la structure de travail du manuscrit. Il sert à trouver un texte, déplacer un feuillet, ouvrir un dossier en Continu ou prendre du recul sur la hiérarchie sans transformer le coffre Obsidian en base de données parallèle.

## Structure Markdown d’un feuillet

Depuis le Classeur, vous pouvez afficher ou masquer la structure Markdown d’un feuillet. Les titres H1 à H6 apparaissent alors sous le feuillet comme une vue de sa structure réelle. Lorsque la structure est masquée, l’aperçu du feuillet reste régi par le réglage d’aperçu habituel.

Un clic sur un titre ouvre directement sa position dans l’éditeur. Les branches peuvent être repliées, et le Classeur indique discrètement le titre courant ou, s’il est masqué dans une branche repliée, son ancêtre visible le plus proche, sans déplier la branche. Glisser un titre verticalement entre des titres de même niveau dans le même fichier déplace sa section avec tous ses descendants. Les actions **Promouvoir** et **Rétrograder**, disponibles depuis le titre ou par glisser horizontal, changent aussi le niveau de toute sa sous-arborescence. Les opérations impossibles aux limites H1/H6 sont refusées. Les titres ATX et Setext sont pris en charge.

## Vue simple et double vue

Feuillets propose deux présentations du même Classeur.

### Vue simple

La vue simple affiche le Classeur sur toute la largeur. Toutes les interactions habituelles y restent disponibles : dossiers, feuillets, sélection multiple, recherche, filtres, isolation, glisser-déposer et ouverture en Continu.

### Double vue

La **double vue** ajoute un volet de navigation à gauche ; le volet de droite reste le Classeur de travail et reflète l’espace actif.

Le volet gauche contient les couches de navigation du projet :

- **Manuscrit** — uniquement les dossiers du projet, dans l’ordre réel du Classeur ;
- **Recherche** — la Recherche physique commune du projet ;
- **Espaces** — les racines Recherche associées aux dossiers du Binder, regroupées virtuellement ;
- **Coffre** — un accès léger aux autres dossiers et fichiers du vault.

**Recherche** et **Espaces** ne fusionnent aucun dossier. Un dossier Recherche peut être physiquement sous la Recherche du projet tout en étant présenté sous **Espaces** lorsqu’il est associé à un dossier du Binder. Le groupe **Espaces** ne crée aucun dossier dans le vault.

Le séparateur peut être redimensionné. Revenir à la vue simple rend toute la largeur au Classeur.

## Manuscrit : voir la structure d’un coup d’œil

La zone **Manuscrit** affiche les dossiers et sous-dossiers, sans répéter les fichiers Markdown. Elle est conçue pour lire rapidement une structure telle que :

```text
Front
Partie 1
  Chapitre 1
  Chapitre 2
Partie 2
  Chapitre 3
```

Un clic sur une ligne de dossier le sélectionne comme racine d’affichage et, s’il possède des sous-dossiers, bascule entre repli et dépliage. Les dossiers sans sous-dossier ne peuvent que être sélectionnés. Un clic ne déclenche pas automatiquement l’isolation du dossier et n’ouvre pas Continu. Les actions de travail restent dans le Classeur de droite.

## Coffre : consulter sans quitter Feuillets

La zone **Coffre** permet de parcourir les documents du vault sans basculer vers l’Explorateur de fichiers d’Obsidian.

Elle reste volontairement limitée à la navigation. Selon le fichier, vous pouvez :

- l’ouvrir ;
- l’ouvrir dans un nouvel onglet ;
- l’ouvrir côte à côte.

Cette zone ne sert pas à administrer le coffre : pas de création, renommage, suppression, déplacement ou glisser-déposer. Ouvrir un document depuis **Coffre** ne l’ajoute pas au manuscrit, à la compilation, à la sélection du Classeur ou au mode Continu.

## Isoler un dossier

**Isoler ce dossier** réduit temporairement le contexte du Classeur à une branche du manuscrit et définit l’espace de travail actif. Plusieurs surfaces Feuillets peuvent suivre cette même portée : le Classeur, le Tableau dans ses modes Cartes, Plan, Chemin de fer et Chronologie, la Recherche et le Carnet du dossier lorsqu’il existe.

L’isolation est une portée interne au projet : elle ne change pas le dossier projet, ne crée pas de sous-projet et ne déplace aucun fichier. Vous pouvez ensuite revenir au parent ou au projet complet.

La double vue ne change pas ce mécanisme : le volet gauche sert à naviguer, l’isolation reste une action explicite du Classeur. Voir [Un projet, plusieurs espaces de travail](ESPACES-DE-TRAVAIL.md).

## Ouvrir en Continu

Un dossier du manuscrit peut être ouvert en **Continu** pour travailler sur plusieurs feuillets dans un seul éditeur. La composition reste fondée sur les fichiers Markdown réels et leur ordre dans le Classeur.

Voir [Mode Continu](MODE-CONTINU.md).

## Sélection multiple

Le Classeur permet de sélectionner plusieurs feuillets ou dossiers pour les opérations qui acceptent une portée multiple. Cette sélection appartient au Classeur de droite ; parcourir **Manuscrit** ou **Coffre** dans le volet gauche ne la remplace pas silencieusement.

## Recherche et filtres

La recherche du Classeur peut porter sur les titres et, selon le réglage, le contenu des feuillets. Les filtres peuvent combiner statut, label, progression et date. Chaque catégorie ouvre ses propres choix.

Chaque projet retrouve ses filtres après un changement de projet, la réouverture d’une vue ou le redémarrage d’Obsidian. Les critères du Classeur restent indépendants de ceux du Tableau et du Plan. Le menu du Tableau comprend aussi le point de vue et les tags. La Trame conserve ses propres critères et filtres enregistrés. Les anciennes valeurs YAML des labels de couleur sont reconnues dans les deux langues.

Dans le menu **Filtres**, choisissez **Enregistrer les filtres actuels…** pour nommer la combinaison. La rubrique **Filtres enregistrés** permet de la réappliquer en un clic. Une coche indique que les critères actifs correspondent. Les résultats suivent les métadonnées des feuillets. Quand une valeur n’est plus disponible, le menu le signale et garde la combinaison.

**Gérer les filtres enregistrés…** permet de renommer une combinaison, de la mettre à jour depuis les critères actifs ou de la supprimer. Les remplacements demandent confirmation. La réinitialisation efface les critères actifs, et le Classeur propose aussi une action pour effacer la recherche et les filtres ensemble.

Ces outils concernent le manuscrit. Ils ne transforment pas la zone **Coffre** en moteur de recherche global du vault.

## Classeur, Plan et Continu

Ces trois surfaces répondent à des besoins différents :

| Besoin | Outil |
|---|---|
| Se déplacer, sélectionner, déplacer des fichiers | Classeur |
| Lire la hiérarchie d’un coup d’œil | Double vue → Manuscrit |
| Examiner synopsis, statuts et autres colonnes | Plan |
| Écrire plusieurs feuillets comme un seul texte | Continu |

Le Classeur reste la structure réelle. Le Plan et Continu sont d’autres manières de travailler avec les mêmes fichiers.

![Les chapitres de Candide dans le Plan, avec leur synopsis et leur date.](media/4.1.1/fr/outline.png)

Ouvrez le **Plan** depuis son bouton dans le Classeur. Dans **Options de la vue → Propriétés personnalisées**, affichez une clé YAML existante ou choisissez **Nouvelle propriété…** pour définir le nom et le type d’une colonne. La valeur est enregistrée dans le feuillet quand vous modifiez sa cellule. Vous pouvez ajuster la visibilité, l’ordre et la largeur des colonnes dans le projet ou dans l’espace de travail actif.

Les lignes de dossiers affichent dans la colonne **Mots** le total récursif de leurs feuillets descendants (y compris lorsque les dossiers sont repliés ou filtrés, hors notes de dossier) et exposent les métadonnées de leur note de dossier : **synopsis** ou **résumé** (selon le champ de planification du projet), **statut**, **étiquette**, **tags** et **propriétés personnalisées**. Les modifications sont synchronisées avec **Cartes**, et une note de dossier absente n’est créée que lorsque vous renseignez explicitement une valeur.

## Brouillons rapides

**Nouveau brouillon rapide** ouvre immédiatement un fichier Markdown éditable sous `_Feuillets/Drafts` (ou `_Feuillets/Brouillons` selon la structure du projet). La première ligne non vide du corps fournit automatiquement son nom de fichier. Le brouillon reste hors de la compilation du projet tant qu’il n’a pas été intégré au manuscrit ; il peut néanmoins être prévisualisé ou exporté seul.

L’action dédiée du menu contextuel (ou le glisser-déposer) permet de déplacer facilement un brouillon vers n’importe quel dossier ou chapitre du projet avec un sélecteur guidé et une protection contre les collisions de nom. Le déplacement le transforme en contenu ordinaire du manuscrit sans écraser de fichier existant.

Voir [Du texte court à la série](DU-TEXTE-COURT-A-LA-SERIE.md).

## Ouvrir un dossier existant

Dans **Gérer les projets…**, ouvrez un dossier existant et choisissez de l’utiliser tel quel. Feuillets le prend comme périmètre de travail sans déplacer ni renommer les fichiers présents. L’option d’initialisation peut ajouter des dossiers auxiliaires. Dans le Classeur, développez un fichier pour vérifier ses titres internes, puis ouvrez deux feuillets en [Continu](MODE-CONTINU.md). [Commencer avec vos propres textes](DECOUVRIR.md#commencer-avec-vos-propres-textes)

## Repères de progression et numérotation

Le menu d’affichage du Classeur propose les bandes de label, la pastille de statut et la barre de progression. Les métadonnées plus détaillées restent consultables dans Cartes et Plan : une clé historique de réglage ne signifie pas qu’un indicateur est encore affiché sur chaque ligne.

**Numérotation…** dans ce menu ouvre les réglages de structure de la composition du projet global, même si le Classeur affiche un dossier isolé. Cela ne renumérote pas directement les fichiers sur disque et ne définit pas les compteurs des références croisées.

**Copier le contenu** copie un feuillet sans devoir l’ouvrir pour sélectionner tout son texte. Pour rechercher/remplacer dans son contenu ou dans plusieurs chapitres, utilisez le parcours [Écrire et corriger](ECRIRE-ET-CORRIGER.md). Pour organiser des idées et des cartes de fichiers, ouvrez le [Carnet](HOW-TO-CARNET.md).
