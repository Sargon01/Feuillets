# How-to — Utiliser le Contexte de Feuillets

<a name="how-to--utiliser-le-contexte-intelligent-de-feuillets"></a>

> **Français** · [English](HOW-TO-CONTEXT.md) · [Index](README.md)

La section **Contexte** de l’onglet **Feuillet** affiche automatiquement les informations utiles autour du passage en cours d’écriture.

Elle peut retrouver :

- des personnages, lieux, événements ou notions cités dans le passage ;
- des fiches Recherche liées au feuillet ou à son dossier ;
- des informations chronologiques correspondant à la date du feuillet ;
- des incohérences de date ou d’état ;
- des documents associés par recoupement lexical ;
- des références épinglées pour le feuillet actif.

Tout reste local dans le coffre Obsidian. Le Contexte n’utilise pas un service d’IA en ligne.

## 1. Préparer la Recherche

Créez vos fiches dans **Recherche** ou associez au manuscrit un dossier documentaire déjà présent dans le coffre.

Une fiche peut être retrouvée grâce à son titre, ses alias, ses tags ou son contenu. Un dossier associé peut rester totalement hors du projet : Feuillets mémorise le lien sans le déplacer.

Voir [Recherche et dossiers associés](RECHERCHE-ET-DOSSIERS-ASSOCIES.md).

Les fiches Recherche ne sont pas limitées à des catégories imposées comme Personnage, Lieu ou Événement. Tout fichier documentaire pertinent peut participer au Contexte grâce à son titre, ses alias, ses tags, son contenu ou les informations structurées que Feuillets sait reconnaître. La reconnaissance reste locale, lexicale et déterministe : Feuillets ne comprend pas automatiquement n’importe quel texte ni toutes les relations sémantiques.

## 2. Associer de la documentation au manuscrit

Feuillets peut utiliser plusieurs niveaux :

- Recherche associée directement au feuillet ;
- Recherche effective de son dossier ou espace ;
- Recherche générale du projet lorsque la portée documentaire le rend pertinente.

L’héritage d’un dossier suit ses ancêtres et ne traverse jamais vers un dossier frère. Voir [Un projet, plusieurs espaces de travail](ESPACES-DE-TRAVAIL.md).

Les résultats proches du texte sont prioritaires. La recherche dans le **contenu intégral** des fiches reste volontairement limitée aux dossiers associés au feuillet ou à son contexte structurel afin d’éviter que tout le projet documentaire remonte à chaque paragraphe.

## 3. Écrire normalement

Aucune commande spéciale n’est nécessaire. Feuillets examine principalement le passage autour du curseur et actualise les résultats lorsque vous vous déplacez dans le texte.

Le but n’est pas d’analyser en permanence le feuillet entier, mais de faire revenir l’information pertinente au moment où elle peut aider.

## Les sections de Contexte

### Épinglées

Une fiche épinglée reste visible pour le feuillet actif même lorsque vous changez de paragraphe. Elle n’est pas répétée dans les autres sections.

### Références du passage

Une fiche peut être reconnue grâce à son titre, un alias, un tag ou une référence explicite présente dans le texte.

### Documents associés

Feuillets peut rapprocher le passage de fiches appartenant aux dossiers Recherche associés. Le rapprochement reste lexical et prévisible : plusieurs termes significatifs ou une expression distinctive sont nécessaires ; un mot générique isolé ne suffit pas.

Feuillets ne prétend pas qu’`étoffe` et `tissu`, ou `bateau` et `navire`, sont automatiquement synonymes. Utilisez des alias ou des formulations réellement présentes dans vos fiches lorsque vous voulez une correspondance déterministe.

## Contexte chronologique

Datez le feuillet et renseignez des faits datés dans Recherche. Contexte peut indiquer un événement voisin, l’âge d’un personnage ou son dernier état à l’année de la scène. Essayez `**1890** : Première traversée` puis `**1895** : Retour au village` dans une fiche. Datez la scène de 1893 et placez le curseur près du nom ou de l’alias.

Les alertes signalent un personnage pas encore né ou déjà mort, une propriété `anachronisme` explicite et une mention avant la date renseignée dans `validFrom` ou un alias reconnu. Le panneau ne contrôle pas `validTo`. Ces règles exploitent les faits fournis par l’auteur et laissent le manuscrit tel qu’il est écrit.

Utilisez [Apparitions et Chronologie](CHRONOLOGIE-ET-COHERENCE.md) pour retrouver le passage ou vérifier sa cohérence à l’échelle de plusieurs chapitres.

![Le panneau Contexte montre Iris encore apprentie à la date de la scène.](media/4.1.1/fr/dated-context.png)

## Ouvrir une fiche sans perdre le texte

Les résultats de Contexte peuvent être prévisualisés ou ouverts selon leur type. Dans le panneau Recherche, y compris pour un **dossier externe associé**, une fiche Markdown peut aussi être ouverte dans un nouvel onglet ou **côte à côte**.

Le dossier externe reste cependant non administré par Feuillets : l’association ne lui donne pas automatiquement des actions de renommage, suppression ou déplacement.

## Pourquoi une fiche n’apparaît-elle pas ?

Vérifiez notamment :

- que le curseur est dans le passage concerné ;
- que le titre, un alias, un tag ou plusieurs termes significatifs correspondent ;
- que le dossier est associé lorsque vous attendez une correspondance par contenu ;
- que la date du feuillet et les dates de la fiche sont reconnues ;
- que la fiche n’est pas déjà dans **Épinglées**.

## Conseils

- Donnez des titres précis aux fiches.
- Utilisez des alias réellement utiles.
- Ajoutez quelques tags descriptifs plutôt qu’une longue liste de mots-clés.
- Écrivez l’information importante dans le corps de la fiche : le moteur de documents associés lit le contenu réel.
- Associez un dossier existant plutôt que de déplacer toute votre documentation si votre coffre est déjà organisé.

## Ce que fait réellement Feuillets

Contexte lit localement le Markdown et les propriétés du projet. Il combine références explicites, alias, tags, dossiers associés, recoupement lexical, dates et épinglages. Il ne réécrit pas le manuscrit et n’invente pas de relations sémantiques absentes de vos données.

> **Le passage appelle sa documentation ; l’auteur décide ce qui lui est réellement utile.**
