# Chronologie et cohérence d’un projet

[English](TIMELINE-AND-CONTINUITY.md) · [Documentation](README.md) · Feuillets 4.1.1

Le **Plan**, le **Chemin de fer** et la **Chronologie** consultent les mêmes feuillets que le **Classeur**. Les propriétés renseignées alimentent des vues différentes. Vous interprétez les résultats à partir du texte et des documents de Recherche.

## Mettre les événements en regard du texte

1. Dans un projet Fiction, datez deux scènes dont l’ordre de narration diffère de l’ordre des événements. Dans **Tableau → Chronologie**, passez de l’ordre narratif à l’ordre chronologique. Les jalons de Recherche peuvent apparaître aux côtés des feuillets. Ouvrez un jalon pour consulter sa source.
2. Comparez une date précise, une date partielle telle que `1895` et une date approximative telle que `vers 1895`. Consultez l’affichage et l’ordre dans votre projet. La précision dépend de la valeur saisie. Dans un dossier professionnel, utilisez une date et une heure lorsque plusieurs réunions ont lieu le même jour. Le tri d’affichage de Continu laisse l’ordre du Classeur en place. [Gestion des réunions](GESTION-DES-REUNIONS.md)
3. Les propriétés de date remappées restent utilisables. Un fichier `Chronologie.md` ou `Chronology.md` reconnu dans Recherche peut fournir des jalons selon la structure attendue par l’importateur. Si vous utilisez la commande d’extraction et d’éclatement, vérifiez d’abord les blocs proposés. [Projet et propriétés YAML](PROJET-ET-PROPRIETES-YAML.md)

![La Chronologie affiche les scènes et les jalons documentaires dans l’ordre des dates.](media/4.1.1/fr/timeline-poster.png)

## Suivre des noms, des états et des fils

- Dans une fiche de Recherche, renseignez le nom et les alias. En écrivant une scène datée, placez le curseur près d’un alias pour consulter le panneau **Contexte**. Un état au format `**1890** : Première traversée` peut remonter selon l’année de la scène. Les alertes actives portent sur la naissance et le décès des personnages et sur l’anachronisme explicite ou la mention avant une date de disponibilité. [Utiliser Contexte](How-to-Contexte-Feuillets.md)
- Ouvrez **Apparitions** depuis une fiche compatible. Repérez la densité par chapitre puis ouvrez une occurrence pour vérifier le passage. Le résultat dépend des formes reconnues, dont noms, liens et tags. Une absence dans la liste ne tranche pas l’interprétation du texte.
- Dans **Chemin de fer**, ouvrez les **Couloirs** par **Fil**. Sur un projet d’essai, ajoutez un nouveau fil dans la première de trois scènes. Feuillets peut recopier ce fil en attente dans le dernier feuillet admissible du manuscrit. Lorsque vous renseignez le même fil dans la scène intermédiaire, le marqueur de la dernière scène est retiré. Le mécanisme suit les propriétés. L’auteur décide si la résolution fonctionne à la lecture.

## Bloc Markdown de généalogie

Le bloc avancé `genealogy` se saisit dans une note. Le processeur Markdown de Feuillets détecte les cycles et dessine le graphe SVG dans le rendu Obsidian. Essayez un cas simple en mode Lecture.

````markdown
```genealogy
Iris [1870–1940] + Noé [1868–1932] -> Ada
```
````

Utilisez `+` ou `~` pour une union et `->` ou `=>` pour une filiation biologique ou adoptive. La saisie se fait dans le Markdown. La parité du rendu exporté n’est pas établie. [Compatibilité et limites](COMPATIBILITE-ET-LIMITES.md)
