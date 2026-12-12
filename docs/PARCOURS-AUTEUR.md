# Le parcours d’un auteur, du premier mot à l’export

> **Français** · [English](AUTHOR-WORKFLOW.md) · [Index](README.md)

Ce guide suit un projet dans son ordre naturel. Chaque étape reste facultative : Feuillets propose un environnement autour des mêmes fichiers Markdown, pas une méthode obligatoire.

## Penser

Essayez les deux premiers chapitres de [Candide](DECOUVRIR.md) ou commencez par trois scènes Markdown dans un projet Fiction. Pour une trilogie, donnez un dossier à chaque tome. Dans le [Carnet](HOW-TO-CARNET.md), réunissez une question sur une scène, le feuillet correspondant et une fiche de Recherche. Explorez les branches d’un arbre d’idées ou d’une mindmap, puis passez une idée choisie au manuscrit.

Avant d’écrire, un auteur peut garder les idées à l’échelle du projet ou d’un dossier avec le **Carnet**. Le Canvas reste libre ; il peut accueillir un **Plan du Binder**, des fichiers, des liens ou des **mindmaps**. Une idée peut ensuite devenir un feuillet ou une note Recherche lorsque cela est utile.

Un Carnet global convient à la vue d’ensemble ; un Carnet attaché à un dossier concentre la réflexion sur une partie du manuscrit. Un dossier Recherche associé peut partager le même Carnet logique. Voir [Le Carnet — des idées au manuscrit](HOW-TO-CARNET.md).

Capturez les idées, habillez ou empilez les notes libres et reliez leurs dépendances. L’onglet **Carnets** réunit les contextes, l’inspecteur et les valeurs de création. Une pile dynamique garde une relation ; un empilement ponctuel ne fait que ranger. Le Plan Binder du projet prépare le manuscrit complet dans le Carnet global ; les conversions vers le manuscrit ou la Recherche restent des décisions explicites.

## Organiser

Sélectionnez le premier tome dans le Classeur. Comparez les synopsis dans **Cartes**, puis vérifiez les dates et statuts des mêmes feuillets dans **Plan**. Déclarez le tome comme ouvrage s’il demande une composition indépendante. Utilisez un espace de travail pour les réglages d’écriture ou les ressources locales et vérifiez les valeurs héritées. [Espaces de travail](ESPACES-DE-TRAVAIL.md) · [Du texte court à la série](DU-TEXTE-COURT-A-LA-SERIE.md)

Le **Classeur** donne une structure de travail au manuscrit : créer, renommer, déplacer, rechercher, filtrer et sélectionner les feuillets. Un dossier peut être isolé pour travailler localement, puis l’auteur peut revenir au parent ou au projet complet ; cela ne déplace ni ne copie les fichiers.

Le **Tableau** relit cette même structure selon plusieurs modes : **Cartes**, **Plan**, **Chemin de fer** et **Chronologie**. Le Chemin de fer peut suivre des fils narratifs, des personnages ou POV, des arcs, des statuts et des labels selon les propriétés prises en charge. Un fil peut relier plusieurs feuillets pour suivre un objet, une promesse, un conflit ou un motif sans créer un système documentaire séparé. Sa première et sa dernière occurrence peuvent naturellement servir d’ouverture et de résolution, tandis que les occurrences intermédiaires en montrent le développement ; Feuillets n’attribue pas automatiquement ces rôles.

Dans **Gérer les projets…**, les objectifs, statuts, labels, tags favoris et le remappage des propriétés YAML peuvent être adaptés au coffre existant. La double vue ajoute une navigation à gauche sans remplacer le Classeur de travail.

## Documenter

Préparez une fiche de personnage avec un nom, un alias et deux états datés. Datez la scène où il apparaît. Utilisez la **Chronologie** pour comparer ordre narratif et ordre des événements, **Apparitions** pour consulter les occurrences par chapitre et le **Chemin de fer → Couloirs** pour suivre un fil. Renseignez ce fil dans un autre feuillet admissible pour observer l’évolution de son marqueur. [Chronologie et cohérence](CHRONOLOGIE-ET-COHERENCE.md)

La **Recherche** accepte des notes Markdown libres : personnage, lieu, événement, objet, institution, notion, source ou toute autre documentation utile. Les propriétés structurées sont facultatives. Un dossier existant peut être associé depuis le Classeur sans être déplacé.

Le **Contexte** examine le passage autour du curseur et rapproche les fiches Recherche pertinentes à partir d’indices locaux, lexicaux et déterministes : titres, alias, tags, contenu documentaire et informations chronologiques reconnues. Il ne se limite pas aux personnages. Une fiche Personnage peut par exemple contenir des événements datés ; dans un passage daté qui le mentionne, sa chronologie peut aider à vérifier une présence, un décès ou un événement déjà survenu.

Les espaces de travail permettent de conserver cette documentation à l’échelle pertinente d’une partie du projet sans créer de sous-projet. Voir [Un projet, plusieurs espaces de travail](ESPACES-DE-TRAVAIL.md).

Les **citations** relient les sources Recherche au manuscrit. Le chemin BibTeX/Pandoc propose **Clés brutes**, **Auteur-date** simplifié ou **CSL natif** via le compagnon facultatif [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL). Le CSL natif prend en charge les citations et bibliographies selon le style dans les sorties composées et natives, tandis que le manuscrit et le Markdown compilé conservent la syntaxe Pandoc. Le chemin historique des fiches Source reste distinct. Lors d’une compilation, Feuillets peut limiter la bibliographie simple aux sources réellement citées dans la portée compilée. Voir [Citations BibTeX et paquet Pandoc](CITATIONS-BIBTEX-ET-PANDOC.md).

## Écrire

Ouvrez deux scènes en Continu, modifiez un passage puis rouvrez le feuillet individuel pour vérifier la modification. Activez **Réorganiser le texte** pour déplacer un paragraphe ou un fragment sélectionné dans son feuillet. Placez le curseur près de l’alias pour retrouver la fiche et l’état daté dans [Contexte](How-to-Contexte-Feuillets.md).

Écrivez dans l’éditeur Markdown natif : les fichiers restent de vrais fichiers Markdown. La largeur de texte, la typographie, l’interligne, les alinéas, la Concentration, la recherche/remplacement, les notes de bas de page et les citations adaptent la surface de travail sans retirer la souplesse du format.

**Réorganiser le texte** permet de déplacer par glisser-déposer un paragraphe, ou une sélection contenue dans un seul paragraphe. Le point d’insertion est visible, **Échap** quitte ce mode local et chaque déplacement reste une étape Annuler qui conserve le Markdown exact.

Lorsque le découpage en fichiers devient gênant pour l’écriture, ouvrez un fichier, un dossier ou une sélection en **Continu**. Les feuillets restent séparés, leurs frontières sont protégées et les modifications repartent vers les fichiers correspondants : aucun fichier composite permanent n’est créé sur disque. Voir [Mode Continu](MODE-CONTINU.md).

Pour un renvoi interne comme « voir image 2 », utilisez [Référence croisée…](CROSS-REFERENCES.md), au curseur ou sur un passage sélectionné. Ce mécanisme ne remplace pas les citations de sources CSL. Pour renommer un terme sur plusieurs feuillets, suivez la prévisualisation et l’annulation décrites dans [Écrire et corriger](ECRIRE-ET-CORRIGER.md).

## Relire

Ouvrez Statistiques et vérifiez une répétition rapprochée, la longueur du chapitre dans le manuscrit ou le rythme renseigné pour vos scènes. Consignez une décision de réécriture dans le Journal. Les mesures situent les passages que vous souhaitez relire.

L’**Aperçu** lit une portée — feuillet, dossier, sélection ou projet — comme un document composé et paginé. Il permet de contrôler les titres, images, tableaux, typographie, modèles et notes de bas de page placées dans la composition. L’éditeur sert à travailler le texte, Continu à travailler plusieurs feuillets comme un texte, et l’Aperçu à lire le résultat ; aucune de ces étapes ne remplace les fichiers sources.

Le **Carnet**, le panneau **Feuillet** et le panneau **Recherche** restent disponibles autour du texte lorsque l’auteur doit revenir à ses notes, propriétés, annotations ou sources.

## Réviser

Avant une réécriture importante, prenez un instantané ou activez l’[historique automatique](REWRITE-HISTORY.md#historique-automatique-des-réécritures) pour la prochaine séance. Une fois l’intervention clôturée, rouvrez-la depuis le Journal et comparez à l’actuel. Choisissez un passage, puis échangez une [relecture .feuillets](RELECTURE-COLLABORATIVE.md) ou examinez un [retour Word](HOW-TO-REVISION-DOCX.md).

La révision peut suivre plusieurs niveaux :

1. annoter un passage ou garder une note de travail ;
2. prendre un **instantané** avant une réécriture importante ;
3. utiliser **Comparer une version** pour distinguer ajouts, suppressions, remplacements et déplacements ;
4. recevoir des retours avec la **Relecture collaborative** ;
5. traiter un document Word avec **Révision DOCX** et ses commentaires ou modifications suivies ;
6. décider, puis restaurer un passage précis ou appliquer les changements.

Les annotations de travail restent hors du Markdown. Ces outils ont des formats et des usages distincts, même s’ils participent au même travail de révision. Voir [Réécriture, sauvegardes et versions](VERSIONNAGE-ET-SECURITE.md).

**Comparer une version** possède les modes **Changements** et **Versions** : les ajouts, suppressions, remplacements et déplacements sont distingués, le défilement synchronisé est optionnel et un passage précis peut être restauré sans restaurer tout le fichier.

**Relecture** comprend également l’**Analyse de texte**. La **Relecture collaborative** compare le texte envoyé, le retour du relecteur et le manuscrit actuel avant décision ; **Révision DOCX** permet de traiter les commentaires et modifications suivies de Word tout en gardant Markdown comme source.

## Mettre en forme

Dans **Édition**, **Composition** choisit le contenu, la Première page, les pages liminaires, les éléments générés, la bibliographie, les annexes et la structure. **Mise en page** règle Page, Corps de texte, Titres et Citation. Les rôles sémantiques facultatifs peuvent produire variantes, extractions et collections sans dupliquer le manuscrit.

L’Édition travaille à côté du vrai Aperçu et partage ses gabarits avec les exports. La **Présentation 16:9** peut également réutiliser le même Markdown lorsque ce format est pertinent.

## Publier

Composez le tome, vérifiez page de titre et notes dans [l’Aperçu](COMPOSITION-ET-EXPORT.md), exportez puis ouvrez le résultat dans le lecteur de destination. Suivez le [parcours de soumission](SOUMISSIONS-EDITORIALES.md) pour joindre extrait, pitch et note d’intention. Vous obtenez un tome ou un extrait composé et gardez le projet éditable en Markdown.

L’export produit les formats pris en charge — Markdown compilé, DOCX, EPUB, ODT et PDF desktop — depuis la portée choisie. L’Aperçu aide à contrôler le document mais n’est pas obligatoire pour exporter.

Un projet peut commencer par un dossier existant, un nouveau projet Fiction, Non-fiction ou Libre, ou un import Scrivener. Il reste un ensemble de fichiers Markdown et de dossiers ordinaires ; les sauvegardes ZIP, instantanés, comparaison et versions se complètent sans remplacer une sauvegarde globale du coffre.

Un projet peut aussi être exporté ou importé comme archive portable `.feuil` sans convertir le manuscrit hors Markdown.
